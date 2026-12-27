/**
 * PX-04 案B（A1・A3）の変異検査：「クラウドの認識へ黙って行かない」ための規則を1か所ずつ壊し、試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * 対象：`src/lib/ai/ai-voice-recognition-core.ts`（純粋な判定）・`src/lib/ai/ai-voice-recognition.ts`（入口）・`src/config/speech-locales.ts`（会話用の locale の表）。
 * 形は `hx18-mutation-check.mjs` と同じ（`applyEdits`・`--check`・番号の指定）。**gx18 系の共通の道具は使わない**。
 *   node scripts/px04a-mutation-check.mjs            全部
 *   node scripts/px04a-mutation-check.mjs 3 12       番号を指定
 *   node scripts/px04a-mutation-check.mjs --check    from が各ちょうど1回あるか（と、`by` が指す試験の id が試験にあるか）だけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。CRLF のファイルは LF に直して当て、元が CRLF なら戻す
 *   （`speech-locales.ts` は作業木が CRLF）。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた。「時間切れ」「試験が走らなかった」は止まった数に入れず別に数える。
 * - 各変異の第4要素 `by` は、**止めるはずの試験の id**（試験の題の先頭。`R-12`＝`ai-voice-recognition-core.test.mjs` の「R-12 …」。`L-` は `speech-locales-conversation.test.mjs`）。
 *   落ちた試験の題を `by` と照らし合わせて分ける：`stopped`＝`by` の試験が落ちた／`OTHER`＝別の試験で止まった（`by` か試験を見直す。終了コード 4）。
 * - **この表の `by` は、書いた時点では `--check`（from の一意と試験の id の存在）だけを確かめ、全件は流していない**（書いた者が流したのは一部の番号だけ。親が全件を流す）。
 *   初めて流して「別の試験で止まった」（OTHER）が出たら、`by` を実際に落ちた試験へ直す。
 * - 範囲：偽の native で動かす試験（`ai-voice-recognition.test.mjs`）は、自作の native（`modules/on-device-speech`）・実機の端末内の認識を動かさない。
 *   Swift の作りは `on-device-speech.test.mjs` が見る（壊し方の表もそのファイルの中）。
 * - R-15（依存の前提の固定）は `node_modules` の中身を読む試験なので、この表の対象にならない（依存を書き換えて走らせない）。依存が変わった時に落ちる事を、変異では確かめていない。
 * - 入口（`ai-voice-recognition.ts`）の `end` 待ち・停止の見張り・確認の時間切れ（PA64〜PA110）は、偽の時計で動かす試験（R-16・R-27〜R-37）が止める。
 *   試験は1本ごとに時間切れ（8秒）を持つ：`end` を待ったまま固まる変異でも、そのファイルの後の試験を巻き込まず、「止まった」と数えられる。
 * - 重い試験は無い（4本・数秒）。試験は1本ずつ（`--test-concurrency=1`）。環境変数 `PX04A_MUT_CONCURRENCY` で変えられる。動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。
 */
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardCli, pickTargets } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 全部の変異で流す試験（新しい3本と、翻訳タブの locale の表の既存の試験） */
const TESTS = [
  'src/config/speech-locales-conversation.test.mjs',
  'src/config/speech-locales.test.mjs',
  'src/lib/ai/ai-voice-recognition-core.test.mjs',
  'src/lib/ai/ai-voice-recognition.test.mjs',
  // 会話の画面（A6）の変異 PA111 から
  'src/lib/ai/ai-conversation-screen.test.mjs',
  'src/lib/ai/ai-conversation-core.test.mjs',
  'src/lib/ai/ai-conversation-hook.test.mjs',
  'src/lib/ai/ai-auth-client-wait.test.mjs',
  'src/lib/ai/ai-conversation-render.test.mjs',
];
const TIMEOUT_MS = 300_000;

const CORE = 'src/lib/ai/ai-voice-recognition-core.ts';
const ENTRY = 'src/lib/ai/ai-voice-recognition.ts';
const LOC = 'src/config/speech-locales.ts';
const VIEW = 'src/lib/ai/ai-conversation-screen-core.ts';
const CONV = 'src/lib/ai/ai-conversation-core.ts';
const HOOK = 'src/hooks/use-conversation-session.ts';
const SAMPLE = 'src/lib/ai/ai-conversation-dev-recognition.ts';
const AUTH = 'src/lib/ai/ai-auth-client.ts';
const SCREEN = 'src/app/proplus/ai-translate.tsx';
const PANEL = 'src/components/proplus/conversation-panel.tsx';
const J = (...lines) => lines.join('\n');

/**
 * [番号の見出し, ファイル, [[from, to], …], { by: [止めるはずの試験の id…] }]
 * 入れなかった変異（等しい変異・別の層が止める物）：
 *  - `Platform.OS` の判定を入口でも二重に持つ変異：core が止める。入口は `platform: Platform.OS` を渡すだけ（PA61 が固定する）。
 *  - `getSupportedLocales().locales` に無い locale を断る変異：この入口はその一覧を使わない（使うと R-11 が止める）。
 *  - `end` の購読の `isCurrent()` の見張りを外す変異：`finishSession` が自分でも `finished` を見るので、結果は同じ（等しい変異。result・error の見張りは PA90・PA91 が固定する）。
 *  - ゲートの `if (raw === PROBE_TIMED_OUT)` の行を外す変異：`judgeOnDeviceSupport` が未知の値を `unverified` にするので、結果は同じ（二重の守り）。
 *  - `closing = Promise.all([closing, waited])` を `closing = waited` にする変異：新しい `end` 待ちを登録する時、前の待ちは必ず済んでいる（動いているセッションは、前の待ちが済んでから作る）ので、結果は同じ。
 *  - 動作の順の細部（`retire` の中の購読解除と見張りの解除の順など）：外から見える違いが無い。
 */
const M = [
  // ── 会話用の locale の表（speech-locales.ts・A3） ──
  ['PA01 pt を pt-PT にする（Apple の端末内の一覧に無い地域）', LOC, [["  pt: 'pt-BR',", "  pt: 'pt-PT',"]], { by: ['L-2', 'L-3', 'L-5'] }],
  ['PA02 zh-Hant を zh-HK にする（別の地域）', LOC, [["  'zh-Hant': 'zh-TW',\n  th: 'th-TH',\n  es: 'es-ES',", "  'zh-Hant': 'zh-HK',\n  th: 'th-TH',\n  es: 'es-ES',"]], { by: ['L-2'] }],
  ['PA03 id を表から外す（13言語が12になる）', LOC, [["  id: 'id-ID',\n  vi: 'vi-VN',", "  vi: 'vi-VN',"]], { by: ['L-1', 'L-2'] }],
  ['PA04 `Object.prototype` の名前を弾く検査を外す（`constructor`・`__proto__` が値を返す）', LOC, [["  if (!Object.prototype.hasOwnProperty.call(CONVERSATION_SPEECH_LOCALES, languageCode)) return null;\n", '']], { by: ['L-4'] }],
  ['PA05 表に無いコードを同じ言語の別の地域へ fallback する（pt-PT → pt-BR・zh-HK → zh-CN）', LOC, [[
    "  if (!Object.prototype.hasOwnProperty.call(CONVERSATION_SPEECH_LOCALES, languageCode)) return null;",
    "  if (!Object.prototype.hasOwnProperty.call(CONVERSATION_SPEECH_LOCALES, languageCode)) return (Object.entries(CONVERSATION_SPEECH_LOCALES).find(([code]) => code.split('-')[0] === languageCode.split('-')[0])?.[1] ?? null) as ConversationSpeechLocale | null;",
  ]], { by: ['L-4'] }],
  ['PA06 前後の空白を許す（` ja` が ja になる）', LOC, [["  if (typeof languageCode !== 'string') return null;\n  if (!Object.prototype.hasOwnProperty.call(CONVERSATION_SPEECH_LOCALES, languageCode)) return null;\n  return CONVERSATION_SPEECH_LOCALES[languageCode as ConversationLanguage];", "  if (typeof languageCode !== 'string') return null;\n  languageCode = languageCode.trim();\n  if (!Object.prototype.hasOwnProperty.call(CONVERSATION_SPEECH_LOCALES, languageCode)) return null;\n  return CONVERSATION_SPEECH_LOCALES[languageCode as ConversationLanguage];"]], { by: ['L-4'] }],
  ['PA07 表を凍結しない（実行中に書き換えられる）', LOC, [["export const CONVERSATION_SPEECH_LOCALES = Object.freeze({", 'export const CONVERSATION_SPEECH_LOCALES = ({']], { by: ['L-6'] }],
  ['PA08 翻訳タブの表（`SPEECH_LOCALE_CANDIDATES`）に pt を足す（「翻訳タブの表は変えない」を破る）', LOC, [["  th: 'th-TH',\n  // Apple Translation側も", "  th: 'th-TH',\n  pt: 'pt-BR',\n  // Apple Translation側も"]], { by: ['L-8'] }],
  ['PA09 `isConversationSpeechLocale` が文字列なら何でも通す（pt-PT を組み立てに通す）', LOC, [["  return typeof value === 'string' && (Object.values(CONVERSATION_SPEECH_LOCALES) as string[]).includes(value);", "  return typeof value === 'string';"]], { by: ['L-7', 'R-2'] }],
  ['PA10 speech-locales.ts に import を足す（import しない規律を破る）', LOC, [["export const CONVERSATION_LANGUAGES = [", "import type { AppLanguage } from '@/i18n';\nexport const CONVERSATION_LANGUAGES = ["]], { by: ['L-9'] }],

  // ── core：開始のオプション ──
  ['PA11 開始のオプションの requiresOnDeviceRecognition を false にする', CORE, [["    requiresOnDeviceRecognition: true,\n    interimResults: true,", "    requiresOnDeviceRecognition: false,\n    interimResults: true,"]], { by: ['R-1', 'R-12'] }],
  ['PA12 開始のオプションから requiresOnDeviceRecognition を外す（native の既定 false＝サーバーの認識）', CORE, [["    requiresOnDeviceRecognition: true,\n    interimResults: true,", "    interimResults: true,"]], { by: ['R-1', 'R-12'] }],
  ['PA13 組み立てが上書き（`...overrides`）を受ける（requiresOnDeviceRecognition・音声の保存を呼び出し側が変えられる）', CORE, [
    ['export function buildStrictRecognitionOptions(locale: ConversationSpeechLocale): StrictRecognitionOptions {', 'export function buildStrictRecognitionOptions(locale: ConversationSpeechLocale, overrides: Record<string, unknown> = {}): StrictRecognitionOptions {'],
    ['    maxAlternatives: 1,\n  } as const);', '    maxAlternatives: 1,\n    ...overrides,\n  } as const);'],
  ], { by: ['R-2', 'R-12'] }],
  ['PA14 開始のオプションに音声の保存（recordingOptions.persist）を足す', CORE, [["    maxAlternatives: 1,\n  } as const);", "    maxAlternatives: 1,\n    recordingOptions: { persist: true },\n  } as const);"]], { by: ['R-1', 'R-11'] }],
  ['PA15 組み立てが会話の表に無い locale を通す（pt-PT・別の地域を渡せる）', CORE, [["  if (!isConversationSpeechLocale(locale)) {\n    // 画面に出ない内部の例外（日本語の直書きを増やさない）。ゲートを通った locale だけがここへ来る\n    throw new RangeError('locale is not in the conversation speech locale table');\n  }\n", '']], { by: ['R-2'] }],
  ['PA16 組み立てた物を凍結しない', CORE, [["  return Object.freeze({\n    lang: locale,", "  return ({\n    lang: locale,"]], { by: ['R-1'] }],

  // ── core：確認の読み方・ゲート ──
  ['PA17 確認が false でも「対応している」と読む', CORE, [["  if (raw === false) return 'unsupported';", "  if (raw === false) return 'supported';"]], { by: ['R-3', 'R-5'] }],
  ['PA18 確認が true 以外の truthy（`\'true\'`・1・オブジェクト）でも「対応している」と読む', CORE, [["  if (raw === true) return 'supported';", "  if (raw) return 'supported';"]], { by: ['R-3', 'R-5'] }],
  ['PA19 確認が `== true`（1 も通す）', CORE, [["  if (raw === true) return 'supported';", "  if (raw == true) return 'supported';"]], { by: ['R-3', 'R-5'] }],
  ['PA20 確認できない値（undefined・null・文字列など）を「対応している」と読む', CORE, [["  return 'unverified';\n}\n\n/** この入口が動く OS", "  return 'supported';\n}\n\n/** この入口が動く OS"]], { by: ['R-3', 'R-5'] }],
  ['PA21 ゲートが OS の検査をしない（iOS 以外でも通る）', CORE, [["  if (!isStrictRecognitionPlatform(input.platform)) return { ok: false, reason: 'platform_unsupported' };\n\n", '']], { by: ['R-6'] }],
  ['PA22 iOS の判定が android も通す', CORE, [["  return platform === 'ios';", "  return platform === 'ios' || platform === 'android';"]], { by: ['R-6'] }],
  ['PA23 ゲートが会話の表に無い言語を断らない', CORE, [["  if (locale === null) return { ok: false, reason: 'language_not_defined' };\n", '']], { by: ['R-6'] }],
  ['PA24 確認の手段が無い（null）のに通す（確認なしで始める）', CORE, [["  if (typeof probe !== 'function') return { ok: false, reason: 'on_device_unverified' };", "  if (typeof probe !== 'function') return { ok: true, locale, options: buildStrictRecognitionOptions(locale) };"]], { by: ['R-5', 'R-7', 'R-20'] }],
  ['PA25 確認が例外・拒否の時に「対応している」とする（例外で始める）', CORE, [["  } catch {\n    return { ok: false, reason: 'on_device_unverified' };\n  } finally {", "  } catch {\n    raw = true;\n  } finally {"]], { by: ['R-5', 'R-22'] }],
  ['PA26 確認が false でも始める（false の断りを外し、確認できない時だけ断る）', CORE, [
    ["  if (judgement === 'unsupported') return { ok: false, reason: 'on_device_unsupported' };\n", ''],
    ["  if (judgement !== 'supported') return { ok: false, reason: 'on_device_unverified' };", "  if (judgement === 'unverified') return { ok: false, reason: 'on_device_unverified' };"],
  ], { by: ['R-5', 'R-22'] }],
  ['PA27 確認できない時（undefined など）でも始める', CORE, [["  if (judgement !== 'supported') return { ok: false, reason: 'on_device_unverified' };\n", '']], { by: ['R-5', 'R-22'] }],
  ['PA28 確認へ表で決めた locale でなく言語コードを渡す（端末の別の物を確かめる）', CORE, [['    const probing = (async () => probe(locale))();', '    const probing = (async () => probe(String(input.languageCode)))();']], { by: ['R-4', 'R-21'] }],
  ['PA29 確認を2回呼ぶ', CORE, [['    const probing = (async () => probe(locale))();', '    const probing = (async () => { await probe(locale); return probe(locale); })();']], { by: ['R-4', 'R-21'] }],
  ['PA30 非同期の確認を待たない（Promise をそのまま読む）', CORE, [['    raw = await Promise.race([probing, timeout]);', '    raw = probing;']], { by: ['R-4', 'R-5'] }],

  // ── core：開始（1回だけ・やり直さない） ──
  ['PA31 ゲートを通らなくても begin を呼ぶ', CORE, [['  if (!gate.ok) return gate;\n', '']], { by: ['R-7', 'R-20'] }],
  ['PA32 begin が投げたら、もう一度 begin を呼ぶ（やり直す）', CORE, [["  } catch {\n    return { ok: false, reason: 'start_failed' };\n  }\n  if (outcome === 'started')", "  } catch {\n    outcome = await deps.begin(gate.options);\n  }\n  if (outcome === 'started')"]], { by: ['R-8', 'R-13'] }],
  ['PA33 begin が失敗した後、requiresOnDeviceRecognition: false の別のオプションで始め直す（サーバーの認識へ落とす）', CORE, [["  } catch {\n    return { ok: false, reason: 'start_failed' };\n  }\n  if (outcome === 'started')", "  } catch {\n    outcome = await deps.begin({ ...gate.options, requiresOnDeviceRecognition: false } as unknown as StrictRecognitionOptions);\n  }\n  if (outcome === 'started')"]], { by: ['R-8', 'R-12', 'R-13'] }],
  ['PA34 想定外の begin の結果を「始まった」とする', CORE, [["  return { ok: false, reason: 'start_failed' };\n}\n\n// MARK: - 認識中のエラー", "  return { ok: true, locale: gate.locale };\n}\n\n// MARK: - 認識中のエラー"]], { by: ['R-8'] }],
  ['PA35 begin の結果の cancelled を始まったとする', CORE, [["  if (outcome === 'cancelled' || outcome === 'native_unavailable') return { ok: false, reason: outcome };", "  if (outcome === 'native_unavailable') return { ok: false, reason: outcome };\n  if (outcome === 'cancelled') return { ok: true, locale: gate.locale };"]], { by: ['R-8'] }],
  ['PA36 言語の断りの理由が確認の理由と混ざる（language-not-supported を failed にする）', CORE, [["    case 'language-not-supported':\n      return 'language_not_supported';", "    case 'language-not-supported':\n      return 'failed';"]], { by: ['R-9'] }],
  ['PA37 core が PCM の音声の道（voice-audio）を import する', CORE, [["import {\n  isConversationSpeechLocale,", "import type {} from './voice-audio';\nimport {\n  isConversationSpeechLocale,"]], { by: ['R-10'] }],

  // ── 入口：import・名前の固定 ──
  ['PA38 入口が翻訳タブの認識（speech-recognition-service。サーバーへ落とす道を持つ）を import する', ENTRY, [["import { Platform } from 'react-native';", "import { Platform } from 'react-native';\nimport type {} from '../speech-recognition-service';"]], { by: ['R-10'] }],
  ['PA39 入口が PCM の音声の道（voice-audio）を import する', ENTRY, [["import { Platform } from 'react-native';", "import { Platform } from 'react-native';\nimport type {} from './voice-audio';"]], { by: ['R-10'] }],
  ['PA40 入口が中継のクライアント（openVoice の置き場）を import する', ENTRY, [["import { Platform } from 'react-native';", "import { Platform } from 'react-native';\nimport type {} from './ai-gateway-client';"]], { by: ['R-10'] }],
  ['PA41 入口が通信（fetch）を使う', ENTRY, [["  if (nativeModulePromise) return nativeModulePromise;", "  if (nativeModulePromise) return nativeModulePromise;\n  void fetch('https://example.invalid');"]], { by: ['R-11'] }],

  // ── 入口：start の呼び方 ──
  ['PA42 start の引数を requiresOnDeviceRecognition: false で上書きする', ENTRY, [['          speech.start(options);', '          speech.start({ ...options, requiresOnDeviceRecognition: false });']], { by: ['R-12', 'R-13', 'R-21'] }],
  ['PA43 start の引数を作り直す（requiresOnDeviceRecognition を渡さない）', ENTRY, [['          speech.start(options);', '          speech.start({ lang: options.lang, interimResults: true } as typeof options);']], { by: ['R-13', 'R-21'] }],
  ['PA44 error の購読の中で、サーバーの認識（requiresOnDeviceRecognition: false）で始め直す（翻訳タブの旧い層と同じ）', ENTRY, [['            callbacks.onError(normalizeStrictRecognitionError(event.error));\n', '            callbacks.onError(normalizeStrictRecognitionError(event.error));\n            speech.start({ ...options, requiresOnDeviceRecognition: false });\n']], { by: ['R-12', 'R-13', 'R-23'] }],
  ['PA45 error の購読の中で、同じオプションで start し直す', ENTRY, [['            callbacks.onError(normalizeStrictRecognitionError(event.error));\n', '            callbacks.onError(normalizeStrictRecognitionError(event.error));\n            speech.start(options);\n']], { by: ['R-13', 'R-23'] }],

  // ── 入口：A2 の差し込み口（確認の代用を作らない） ──
  ['PA46 確認を `supportsOnDeviceRecognition()`（端末の既定 locale の答え）で代用する', ENTRY, [['export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = probeOnDeviceLocale;', 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = async () => (await import(\'expo-speech-recognition\')).ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();']], { by: ['R-10', 'R-11', 'R-14', 'R-20'] }],
  ['PA47 確認を `isRecognitionAvailable()`（端末の既定 locale の答え）で代用する', ENTRY, [['export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = probeOnDeviceLocale;', 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = async () => (await import(\'expo-speech-recognition\')).ExpoSpeechRecognitionModule.isRecognitionAvailable();']], { by: ['R-10', 'R-11', 'R-14', 'R-20'] }],
  ['PA48 確認を `getSupportedLocales().installedLocales`（iOS では対応の一覧と同じ）で代用する', ENTRY, [['export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = probeOnDeviceLocale;', 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = async (locale) => (await (await import(\'expo-speech-recognition\')).ExpoSpeechRecognitionModule.getSupportedLocales({})).installedLocales.includes(locale);']], { by: ['R-10', 'R-11', 'R-14', 'R-20'] }],
  ['PA49 確認を常に true にする（確認なしで始める）', ENTRY, [['export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = probeOnDeviceLocale;', 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = () => true;']], { by: ['R-14', 'R-20'] }],
  ['PA50 開始が OS を固定の iOS で渡す（入口の配線）', ENTRY, [['      platform: Platform.OS,\n      probe: onDeviceLocaleProbe,\n      clock: recognitionClock,\n      begin:', "      platform: 'ios',\n      probe: onDeviceLocaleProbe,\n      clock: recognitionClock,\n      begin:"]], { by: ['R-20'] }],
  ['PA51 可否の確認（画面用）が確認を常に true にする', ENTRY, [['  return gateStrictRecognition({ platform: Platform.OS, languageCode, probe: onDeviceLocaleProbe, clock: recognitionClock });', '  return gateStrictRecognition({ platform: Platform.OS, languageCode, probe: () => true, clock: recognitionClock });']], { by: ['R-14', 'R-20'] }],

  // ── 入口：セッションの後片付け・競合 ──
  ['PA52 前のセッションを畳む前の世代の確認を外す（確認で待たされた古い呼び出しが、後から始まった生きているセッションを abort する）', ENTRY, [["        // 確認（probe）を待つ間に、後の開始・離脱が入っていたら、古いこの呼び出しは何もしない。\n        // 先にこれを確かめないと、次の `abortActiveSession()` が**後から始まった生きているセッション**を壊す\n        if (generationAtEntry !== startGeneration) return 'cancelled';\n        await abortActiveSession();", '        await abortActiveSession();']], { by: ['R-25'] }],
  ['PA53 終わった時に AVAudioSession を解放しない', ENTRY, [['    releaseAudioSession(session.native);\n    session.callbacks.onEnd();', '    session.callbacks.onEnd();']], { by: ['R-23'] }],
  ['PA54 start が投げた時に購読を外さない', ENTRY, [['          retire(session);\n          releaseAudioSession(speech);\n          throw error;', '          releaseAudioSession(speech);\n          throw error;']], { by: ['R-26'] }],
  ['PA55 start が投げたのを握りつぶして「始まった」とする', ENTRY, [['          throw error; // core が `start_failed` にする（やり直さない）', "          return 'started';"]], { by: ['R-26'] }],
  ['PA56 利用者の停止（aborted）を失敗として渡す', ENTRY, [["            if (event.error === 'aborted') return;\n", '']], { by: ['R-23'] }],
  ['PA57 end の購読が何もしない（onEnd・後片付けが走らない）', ENTRY, [['            finishSession(session);\n', '']], { by: ['R-23', 'R-24', 'R-27'] }],
  ['PA58 final が来ないまま終わった時の救済を外す（話した文字が消える）', ENTRY, [["    if (!session.receivedFinal && session.lastInterim.trim() !== '') session.callbacks.onFinal(session.lastInterim);\n", '']], { by: ['R-24'] }],
  ['PA59 二重の開始で前のセッションを破棄しない', ENTRY, [["        await abortActiveSession();\n        // 前のセッションを畳む await の間にも、後の開始・離脱が入りうる\n", '']], { by: ['R-27'] }],
  ['PA60 停止が native の stop を呼ばない', ENTRY, [['  try {\n    session.native.stop();\n  } catch {', '  try {\n  } catch {']], { by: ['R-27'] }],
  ['PA61 破棄（abort）が onEnd を呼ぶ', ENTRY, [['    await closing;\n    releaseAudioSession(session.native);\n    return;\n  }\n  // 別の', '    await closing;\n    releaseAudioSession(session.native);\n    session.callbacks.onEnd();\n    return;\n  }\n  // 別の']], { by: ['R-27'] }],
  ['PA62 確定の文字を断片のまま渡す（累積しない）', ENTRY, [['            callbacks.onFinal(joinTranscript(session.finalAccumulator));', '            callbacks.onFinal(transcript);']], { by: ['R-24'] }],
  ['PA63 前のセッションを畳んだ後の世代の確認を外す（畳む await の間に離脱が入っても、その後に始まる）', ENTRY, [["        // 前のセッションを畳む await の間にも、後の開始・離脱が入りうる\n        if (generationAtEntry !== startGeneration) return 'cancelled';\n", '']], { by: ['R-25'] }],

  // ── core：確認の時間切れ・待ち時間（独立検品の中1・小4の直し） ──
  ['PA64 確認の時間切れを外す（返らない確認を待ち続ける）', CORE, [['    raw = await Promise.race([probing, timeout]);', '    raw = await probing;']], { by: ['R-16', 'R-31'] }],
  ['PA65 確認の時間切れを「対応している」とする', CORE, [['      timer = clock.setTimeout(() => resolve(PROBE_TIMED_OUT), timeoutMs);', '      timer = clock.setTimeout(() => resolve(true as unknown as typeof PROBE_TIMED_OUT), timeoutMs);']], { by: ['R-16', 'R-31'] }],
  ['PA66 確認が返っても時間切れの時計を外さない', CORE, [['  } finally {\n    clock.clearTimeout(timer);\n  }\n', '  }\n']], { by: ['R-16', 'R-21'] }],
  ['PA67 確認の上限の値を10倍にする（待ち時間の値は暫定として試験が固定する）', CORE, [['export const STRICT_PROBE_TIMEOUT_MS = 3000;', 'export const STRICT_PROBE_TIMEOUT_MS = 30000;']], { by: ['R-16'] }],
  ['PA68 abort の end 待ちの上限の値を10倍にする', CORE, [['export const STRICT_END_WAIT_MS = 1000;', 'export const STRICT_END_WAIT_MS = 10000;']], { by: ['R-16'] }],
  ['PA69 stop の見張りの上限の値を10倍にする', CORE, [['export const STRICT_STOP_WATCHDOG_MS = 5000;', 'export const STRICT_STOP_WATCHDOG_MS = 50000;']], { by: ['R-16'] }],
  ['PA70 ゲートが渡された時計を使わない（実際の時計だけ）', CORE, [['  const clock = input.clock ?? SYSTEM_STRICT_CLOCK;', '  const clock = SYSTEM_STRICT_CLOCK;']], { by: ['R-16', 'R-31'] }],
  ['PA71 開始の実行がゲートへ時計を渡さない', CORE, [['probe: deps.probe, clock: deps.clock });', 'probe: deps.probe });']], { by: ['R-16'] }],

  // ── 入口：時計の受け渡し・古い end・断られた開始・停止の見張り・後片付け ──
  ['PA72 開始が確認の時間切れの時計を渡さない', ENTRY, [['      probe: onDeviceLocaleProbe,\n      clock: recognitionClock,\n      begin:', '      probe: onDeviceLocaleProbe,\n      begin:']], { by: ['R-31'] }],
  ['PA73 可否の確認が確認の時間切れの時計を渡さない', ENTRY, [['probe: onDeviceLocaleProbe, clock: recognitionClock });', 'probe: onDeviceLocaleProbe });']], { by: ['R-31'] }],
  ['PA74 abort の後、end（または上限）を待たずに解放して戻る（古い end が新しいセッションを閉じる）', ENTRY, [['    abortNativeAndWaitForEnd(session.native);\n    await closing;\n    releaseAudioSession(session.native);\n    return;', '    abortNativeAndWaitForEnd(session.native);\n    releaseAudioSession(session.native);\n    return;']], { by: ['R-28'] }],
  ['PA75 end が来ない時の上限（STRICT_END_WAIT_MS）を置かない（end が来なければ開始が固まる）', ENTRY, [['    timer = recognitionClock.setTimeout(finish, STRICT_END_WAIT_MS);\n', '']], { by: ['R-28'] }],
  ['PA76 end 待ちの1回きりの購読を外さない（新しいセッションの end でも鳴り続ける）', ENTRY, [['    removeQuietly(oneShot);\n', '']], { by: ['R-27', 'R-28'] }],
  ['PA77 end が来ても end 待ちの上限の時計を外さない', ENTRY, [['    recognitionClock.clearTimeout(timer);\n    removeQuietly(oneShot);', '    removeQuietly(oneShot);']], { by: ['R-27', 'R-28'] }],
  ['PA78 end 待ちの購読を abort を呼んだ後に付ける（abort の呼び出しの中で届く end を取りこぼす）', ENTRY, [[
    "    oneShot = speech.addListener('end', confirmedEnd);\n    timer = recognitionClock.setTimeout(finish, STRICT_END_WAIT_MS);\n    speech.abort();",
    "    speech.abort();\n    oneShot = speech.addListener('end', confirmedEnd);\n    timer = recognitionClock.setTimeout(finish, STRICT_END_WAIT_MS);",
  ]], { by: ['R-28'] }],
  ['PA79 動いているセッションが無い時は、別の破棄の end 待ちを待たない（待っている開始へ別の開始が重なると、古い end が新しいセッションへ届く）', ENTRY, [['    return;\n  }\n  await closing;\n}', '    return;\n  }\n}']], { by: ['R-29'] }],
  ['PA80 end 待ちを約束に登録しない（次の開始が待たない）', ENTRY, [['  closing = Promise.all([closing, waited]).then(() => undefined);\n', '  void waited;\n']], { by: ['R-28', 'R-29'] }],
  ['PA81 断られた開始が、動いている前のセッションを畳まない', ENTRY, [['  if (!result.ok && generationAtEntry === startGeneration) await abortActiveSession();\n', '']], { by: ['R-30'] }],
  ['PA82 断られた古い開始が世代を確かめずに畳む（後から始まった生きているセッションを壊す）', ENTRY, [['  if (!result.ok && generationAtEntry === startGeneration) await abortActiveSession();', '  if (!result.ok) await abortActiveSession();']], { by: ['R-30'] }],
  ['PA83 stop の後の見張りを置かない（end が来なければ畳まれない）', ENTRY, [['  session.stopTimer = recognitionClock.setTimeout(() => {\n    giveUpWaitingForEnd(session).catch(', '  void (() => {\n    giveUpWaitingForEnd(session).catch(']], { by: ['R-27', 'R-32'] }],
  ['PA84 見張りが切れた時に native を abort しない（native が動いたまま解放する）', ENTRY, [['  retire(session);\n  abortNativeAndWaitForEnd(session.native);\n  await closing;\n  if (generationAtGiveUp', '  retire(session);\n  await closing;\n  if (generationAtGiveUp']], { by: ['R-32'] }],
  ['PA85 止めている最中の二重の stop を native へ渡す', ENTRY, [['  if (!session || session.finished || session.stopRequested) return;', '  if (!session || session.finished) return;']], { by: ['R-27'] }],
  ['PA86 stop が投げても畳まない（end が来ず AVAudioSession が active のまま残る）', ENTRY, [['ここで畳まないと AVAudioSession が active のまま残る\n    finishSession(session);\n', 'ここで畳まないと AVAudioSession が active のまま残る\n']], { by: ['R-32'] }],
  ['PA87 畳む時に stop の見張りを外さない（end が来た後も・次の開始の後も見張りが残る）', ENTRY, [['  if (session.stopTimer !== undefined) {\n    recognitionClock.clearTimeout(session.stopTimer);\n    session.stopTimer = undefined;\n  }\n', '']], { by: ['R-27', 'R-32'] }],
  ['PA88 畳む時に購読を外さない（終わった後も native の購読が残る）', ENTRY, [['  for (const subscription of subscriptions) removeQuietly(subscription);\n', '']], { by: ['R-26', 'R-27'] }],
  ['PA89 callback が投げたら解放と onEnd をしない（try/finally を外す）', ENTRY, [
    ["  try {\n    if (!session.receivedFinal", "  {\n    if (!session.receivedFinal"],
    ["  } finally {\n    // 呼び出し側の callback が投げても", "  }\n  {\n    // 呼び出し側の callback が投げても"],
  ], { by: ['R-33'] }],
  ['PA90 result の見張り（isCurrent）を外す（終わった・破棄したセッションへ、外れていない購読から結果が届く）', ENTRY, [["          speech.addListener('result', (event) => {\n            if (!isCurrent()) return;\n", "          speech.addListener('result', (event) => {\n"]], { by: ['R-34'] }],
  ['PA91 error の見張り（isCurrent）を外す', ENTRY, [["          speech.addListener('error', (event) => {\n            if (!isCurrent()) return;\n", "          speech.addListener('error', (event) => {\n"]], { by: ['R-34'] }],
  ['PA92 start が投げた時に AVAudioSession を解放しない', ENTRY, [['          retire(session);\n          releaseAudioSession(speech);\n          throw error;', '          retire(session);\n          throw error;']], { by: ['R-26'] }],
  ['PA93 可否の確認が OS を固定の iOS で渡す', ENTRY, [['  return gateStrictRecognition({ platform: Platform.OS, languageCode, probe: onDeviceLocaleProbe, clock: recognitionClock });', "  return gateStrictRecognition({ platform: 'ios', languageCode, probe: onDeviceLocaleProbe, clock: recognitionClock });"]], { by: ['R-35'] }],
  ['PA94 可否の確認が言語を固定する', ENTRY, [['  return gateStrictRecognition({ platform: Platform.OS, languageCode, probe: onDeviceLocaleProbe, clock: recognitionClock });', "  return gateStrictRecognition({ platform: Platform.OS, languageCode: 'ja', probe: onDeviceLocaleProbe, clock: recognitionClock });"]], { by: ['R-35'] }],
  ['PA95 native が無い時の結果を cancelled にする', ENTRY, [["    if (!native) return 'native_unavailable';", "    if (!native) return 'cancelled';"]], { by: ['R-35'] }],
  ['PA96 native の読み込みの失敗を握りつぶさない（始める時に投げ、start_failed になる）', ENTRY, [["  nativeModulePromise = import('../../../modules/on-device-speech').catch(() => null);", "  nativeModulePromise = import('../../../modules/on-device-speech');"]], { by: ['R-35'] }],
  ['PA97 end が来る前に AVAudioSession を解放する（解放を end 待ちの前へ移す）', ENTRY, [['    abortNativeAndWaitForEnd(session.native);\n    await closing;\n    releaseAudioSession(session.native);\n    return;', '    abortNativeAndWaitForEnd(session.native);\n    releaseAudioSession(session.native);\n    await closing;\n    return;']], { by: ['R-28'] }],
  ['PA98 畳んだセッションを現在のセッションから外さない（自分で終えたセッションを、次の開始が abort する）', ENTRY, [['  if (activeSession?.id === session.id) activeSession = null;\n', '']], { by: ['R-27'] }],
  // ── 入口：stop の見張りの後の end 待ちの間の離脱・次の開始／callback が投げた時の記録／離脱の native の abort（確認の検品の小1〜小3の直し） ──
  ['PA99 見張りが切れた後の end 待ちの間に世代が変わっても、救済の onFinal・onEnd を呼ぶ（離脱の後に確定の文字が届く）', ENTRY, [['  if (generationAtGiveUp !== startGeneration) {\n    releaseAudioSession(session.native);\n    return;\n  }\n', '']], { by: ['R-37'] }],
  ['PA100 世代が変わった時、解放もしない（AVAudioSession が active のまま残る）', ENTRY, [['  if (generationAtGiveUp !== startGeneration) {\n    releaseAudioSession(session.native);\n    return;', '  if (generationAtGiveUp !== startGeneration) {\n    return;']], { by: ['R-37'] }],
  ['PA101 見張りが切れた時の世代を、end 待ちの後に控える（待ちの間の離脱を見逃す）', ENTRY, [['  const generationAtGiveUp = startGeneration;\n  retire(session);\n  abortNativeAndWaitForEnd(session.native);\n  await closing;\n', '  retire(session);\n  abortNativeAndWaitForEnd(session.native);\n  await closing;\n  const generationAtGiveUp = startGeneration;\n']], { by: ['R-37'] }],
  ['PA102 見張りの中で callback が投げたのを、記録せず握りつぶす', ENTRY, [["      console.warn('[StrictRecognition] a callback threw while closing a stopped session', error);\n", '']], { by: ['R-37'] }],
  ['PA103 見張りの中で callback が投げたのを受けない（未処理の拒否になる）', ENTRY, [['    giveUpWaitingForEnd(session).catch((error: unknown) => {', '    void giveUpWaitingForEnd(session); ((error: unknown) => {']], { by: ['R-37'] }],
  ['PA104 離脱の abort が、動いているセッションが無い時に native を止めない', ENTRY, [['  await abortActiveSession(true);', '  await abortActiveSession();']], { by: ['R-36'] }],
  ['PA105 start を出した native を覚えない（離脱の abort が native を探せない）', ENTRY, [['        nativeMayBeRunning = speech;\n', '']], { by: ['R-36'] }],
  ['PA106 abort の end を確かめても、native を「動いているかもしれない」から外さない（離脱の abort が毎回 native を呼ぶ）', ENTRY, [['    if (nativeMayBeRunning === speech) nativeMayBeRunning = null;\n', '']], { by: ['R-36'] }],
  ['PA107 abort の end が来ず上限で畳んだ時も、止まったと確かめたことにする', ENTRY, [['    timer = recognitionClock.setTimeout(finish, STRICT_END_WAIT_MS);\n    speech.abort();', '    timer = recognitionClock.setTimeout(confirmedEnd, STRICT_END_WAIT_MS);\n    speech.abort();']], { by: ['R-36'] }],
  ['PA108 別の abort の end を待っている最中にも、離脱の abort が native へ重ねて出す', ENTRY, [['  const speech = forceNative && abortsInFlight === 0 ? nativeMayBeRunning : null;', '  const speech = forceNative ? nativeMayBeRunning : null;']], { by: ['R-36', 'R-37'] }],
  ['PA109 end 待ちが済んでも、待っている数を減らさない（次の離脱の abort が native を呼べなくなる）', ENTRY, [['    done = true;\n    abortsInFlight -= 1;\n', '    done = true;\n']], { by: ['R-36'] }],
  ['PA110 離脱の abort の後、AVAudioSession を解放しない', ENTRY, [['    abortNativeAndWaitForEnd(speech);\n    await closing;\n    releaseAudioSession(speech);', '    abortNativeAndWaitForEnd(speech);\n    await closing;']], { by: ['R-36'] }],
  // ── 会話の画面（A6）：出し分け・残り・上限の文・見本の認識・始める前の確認・つなぎ直し ──
  ['PA111 片側だけ使えない時に、始められなくする（両方止める）', VIEW, [['availability.self !== null && availability.partner !== null;', 'availability.self !== null || availability.partner !== null;']], { by: ['S-3'] }],
  ['PA112 使えない側の話すボタンを有効にする', VIEW, [["state.link !== 'active' || state.unavailable[side] !== null ||", "state.link !== 'active' ||"]], { by: ['S-3'] }],
  ['PA113 lost の行を失敗と同じ文にする', VIEW, [["    : e.status === 'lost' ? t('aiTranslate.conv.row.lost')", "    : e.status === 'lost' ? errorText('offline', periodEnd, t).message"]], { by: ['S-4'] }],
  ['PA114 接続中にも今月の音声の残りを出す', VIEW, [['  if (!isConversationLive(link)) return formatQuota(quota, t);', '  return formatQuota(quota, t);']], { by: ['S-5'] }],
  ['PA115 両側とも使えないのに始められる', VIEW, [['availability === null || none,', 'availability === null,']], { by: ['S-3'] }],
  ['PA116 見本の認識を release か本物の中継でも使う', SAMPLE, [["env.dev === true && env.gatewayKind === 'mock'", "env.dev === true || env.gatewayKind === 'mock'"]], { by: ['D-1'] }],
  ['PA117 遅れた確認の結果を使う', HOOK, [['      if (!stale) setChecked(', '      setChecked(']], { by: ['H-1'] }],
  ['PA118 つなぎ直しで決まった失敗も試し直す', CONV, [["      if (s.link === 'reconnecting' && RESUME_TEMPORARY.includes(e.code)) {", "      if (s.link === 'reconnecting') {"]], { by: ['C-2'] }],
  ['PA119 つなぎ直しの一時的な失敗ですぐ終わる', CONV, [["['offline', 'busy', 'rate_limited', 'budget_stop', 'provider_error'];", "['offline'];"]], { by: ['C-1'] }],
  ['PA120 公開フラグが偽なのに始められる（画面）', VIEW, [['  if (!ready) {', '  if (ready === undefined) {']], { by: ['S-7'] }],
  ['PA121 公開フラグが偽なのに始められる（hook）', HOOK, [["  const ready = AI_CONVERSATION_READY || gateway.kind === 'mock';", '  const ready = true;']], { by: ['H-3'] }],
  ['PA122 固まったトークンの交換を引き継ぐ（上限を付けない）', AUTH, [['  if (maxWaitMs !== undefined) return within(exchange(base, appUserId, true), maxWaitMs);\n', '']], { by: ['A-2', 'A-3'] }],
  ['PA123 月の上限の文を「使い切った」にする', VIEW, [["  if (code === 'quota_exceeded') return { message: monthLimitText(periodEnd, trial, t), recovery: 'use_device_translation' };\n", '']], { by: ['S-6'] }],
  ['PA124 準備中の段では、表示言語が変わっても終えない', VIEW, [["  if (!isConversationLive(input.link) || input.link === 'draining') return false;", "  if (!isConversationLive(input.link) || input.link === 'draining' || input.link === 'preparing') return false;"]], { by: ['S-9'] }],
  ['PA125 自分で終えた時も失敗の色にする', VIEW, [["state.end?.reason === 'stopped' || state.end?.reason === 'left'", 'false']], { by: ['S-1'] }],
  // ── 独立検品の直し ──
  ['PA126 会話を始めた後も音声の残りを出す', SCREEN, [['const shownQuota = voiceUnknown || !hasVoice ? { ...quota, voiceRemainingMs: null } : quota;', 'const shownQuota = !hasVoice ? { ...quota, voiceRemainingMs: null } : quota;']], { by: ['F-1'] }],
  ['PA127 先に始めた照会の遅い答えも使う', SCREEN, [['if (!r.ok || seq < quotaSeqRef.current.applied) return;', 'if (!r.ok) return;']], { by: ['F-1c'] }],
  ['PA128 終わった後に使えない側を重ねない', VIEW, [['if (fresh || state.link !== \'ended\'', 'if (true || state.link !== \'ended\'']], { by: ['V-6'] }],
  ['PA129 確かめ直した後も重ねたままにする', HOOK, [['checked.endedRun === state.run)', 'false)']], { by: ['F-2'] }],
  ['PA130 前面に戻っても確かめ直さない', HOOK, [['setReturned((n) => n + 1);', 'setReturned((n) => n);']], { by: ['F-2'] }],
  ['PA131 許可の時間切れを通信の文にする', CONV, [['s.step === \'permission\' ? { issue: \'permission_timeout\' } : { code: \'offline\' }', '{ code: \'offline\' }']], { by: ['F-3'] }],
  ['PA132 最後の訳が来ない事を知らせない', CONV, [['waiting ? { issue: \'last_reply_missing\', sendStop: true } : {}', '{}']], { by: ['F-3'] }],
  ['PA133 停止・予算の理由を「準備中」にする', CONV, [['g.reason === undefined || g.reason === \'unconfigured\' ? \'unconfigured\' : \'budget_stop\'', '\'unconfigured\'']], { by: ['F-3'] }],
  ['PA134 通信の断に戻っても前の失敗の理由を残す', CONV, [['    s.resumeError = null;\n    return scheduleRetry(d);', '    return scheduleRetry(d);']], { by: ['F-3b'] }],
  ['PA135 「もう一度」が行を捨てるだけにする', SCREEN, [['else if (conversationView.start && !conversationView.start.disabled) startVoice();', 'else conversation.reset();']], { by: ['F-4'] }],
  ['PA136 新しく始めると前の行を捨てる', CONV, [['        entries: s.entries,\n', '']], { by: ['F-4'] }],
  ['PA137 画面を離れても行を残す', CONV, [['if (d.s.entries.length > 0) d.s.entries = [];', '']], { by: ['F-4'] }],
  ['PA138 本文を読めない 5xx を決まった失敗にする', AUTH, [['return resume && body === null && res.status >= 500', 'return false && resume']], { by: ['A-5'] }],
  ['PA139 遅れて届いた前の交換が上書きする', AUTH, [['if (seq > savedSeq) {', 'if (true) {']], { by: ['A-6'] }],
  ['PA140 中継へ届いた失敗を何回でも試す', CONV, [['>= CONVERSATION_RELAY_FAILURE_MAX) return giveUp(d);', '>= 99) return giveUp(d);']], { by: ['F-8'] }],
  ['PA141 中継へ届いた失敗の後の待ちを延ばさない', CONV, [['const delay = s.resumeError !== null ?', 'const delay = false ?']], { by: ['F-8'] }],
  ['PA142 体験の人にも月の上限の文', VIEW, [['if (trial) return t(\'aiTranslate.conv.limit.trial\');\n', '']], { by: ['V-5'] }],
  ['PA143 話すボタンが無い段でも「もう一度押して」', VIEW, [['(state.link === \'active\' || !TALK_AGAIN_NOTICES.includes(state.notice))', 'true']], { by: ['V-4'] }],
  ['PA144 lost が無くても「届いたか分かりません」', VIEW, [['t(lost ? END_REASON_KEYS.resume_lost : \'aiTranslation.error.resumeRejected\')', 't(END_REASON_KEYS.resume_lost)']], { by: ['V-5'] }],
  ['PA145 聞いている側も押せる', VIEW, [[' || (turn.kind === \'mic\' && turn.side === side),', ',']], { by: ['V-2'] }],
  ['PA146 送った後に知らせない', CONV, [['else if (s.listenStop === \'side_switch\') s.notice = \'sent_before_switch\';', '']], { by: ['F-13'] }],
  ['PA147 確かめられない側を「文字にできません」の知らせ', CONV, [['? \'language_unverified\' : \'language_unavailable\';', '? \'language_unavailable\' : \'language_unavailable\';']], { by: ['F-14'] }],
  ['PA148 権利が無くなっても会話を続ける', SCREEN, [['(!usable || consent === false)) revoke', 'consent === false) revoke']], { by: ['F-16'] }],
  ['PA149 部品：話すボタンの disabled を外す', PANEL, [['              disabled={b.disabled}\n', '']], { by: ['N-2'] }],
  ['PA150 部品：話す側を逆にする', PANEL, [['onPress={() => onTalk(b.side)}', 'onPress={() => onTalk(b.side === \'self\' ? \'partner\' : \'self\')}']], { by: ['N-2'] }],
  ['PA151 部品：終了ボタンの disabled を外す', PANEL, [['onPress={onEnd} disabled={view.end.disabled}', 'onPress={onEnd}']], { by: ['N-3'] }],
  ['PA152 部品：話し終わるを終了につなぐ', PANEL, [['title={view.doneTalking} onPress={onDoneTalking}', 'title={view.doneTalking} onPress={onEnd}']], { by: ['N-2'] }],
  ['PA153 部品：行の状態を描かない', PANEL, [['          {r.status && <ThemedText style={pp.warn}>{r.status}</ThemedText>}\n', '']], { by: ['N-2'] }],
  ['PA154 部品：言語ごとの可否を描かない', PANEL, [['      {view.languages.map((line, i) => <ThemedText key={`${i}-${line}`} style={pp.muted}>{line}</ThemedText>)}\n', '']], { by: ['N-4'] }],
  ['PA155 部品：始めるボタンの disabled を外す', PANEL, [['onPress={onStart} disabled={view.start.disabled}', 'onPress={onStart}']], { by: ['N-1'] }],
  ['PA156 画面：終了で状態を消すだけにする', SCREEN, [['onEnd={conversation.end}', 'onEnd={conversation.reset}']], { by: ['N-3'] }],
  ['PA157 送れなくても「送りました」を残す', CONV, [["if (s.notice === 'sent_before_switch' || s.notice === 'input_trimmed') s.notice = null;", '']], { by: ['F-13'] }],
  ['PA158 「送りました。もう一度押して」を押せない段でも出す', VIEW, [["'interrupted', 'sent_before_switch'];", "'interrupted'];"]], { by: ['V-4'] }],
  ['PA159 画面へ戻った時に取り直さない', SCREEN, [['useFocusEffect(useCallback(() => { onReturn(); }, [onReturn]));', '']], { by: ['G-1'] }],
  ['PA160 前面に戻った時に取り直さない', SCREEN, [['if (returned > 0) onReturn();', '']], { by: ['G-1'] }],
  ['PA161 後の照会が失敗すると先の良い答えも捨てる', SCREEN, [['seq < quotaSeqRef.current.applied', 'seq !== quotaSeqRef.current.sent']], { by: ['G-2'] }],
  ['PA162 後の交換が失敗すると先の良いトークンも捨てる', AUTH, [['if (seq > savedSeq) {', 'if (seq === exchangeSeq) {']], { by: ['A-7'] }],
  ['PA163 使えると分かった側の古い知らせを出す', VIEW, [['if (state.notice && !recovered &&', 'if (state.notice &&']], { by: ['G-3'] }],
  ['PA164 始め直しで使えない側を引き継がない', CONV, [['? s.unavailable : CONVERSATION_IDLE.unavailable', '? CONVERSATION_IDLE.unavailable : CONVERSATION_IDLE.unavailable']], { by: ['G-3b'] }],
  ['PA165 体験の人にも「今月の」残り少ないの文', VIEW, [['state.warnRemainingMs !== null && !quota.trial', 'state.warnRemainingMs !== null']], { by: ['G-4'] }],
  ['PA166 すぐ終わった回の後に取り直さない', SCREEN, [['}, [link, run, end, refreshQuota]);', '}, [link, refreshQuota]);']], { by: ['G-5a'] }],
  ['PA167 会話の間に始めた照会の値を使う', SCREEN, [['const knowsVoice = !live && started', 'const knowsVoice = started']], { by: ['G-5b'] }],
  ['PA168 前の回の見分けの遅い答えを使う', SCREEN, [['if (lossRun !== null && lossRun === runRef.current) setLossCheck', 'if (lossRun !== null) setLossCheck']], { by: ['T48 小1'] }],
  ['PA169 動いている会話に「地域が戻った」の印を付ける', SCREEN, [['if (!conversationRef.current.live) setRegionBackRun', 'setRegionBackRun']], { by: ['T48 小1'] }],
  ['PA170 終わった理由の読み上げを、答えが来るまで待たせる', SCREEN, [[' && lossWaited !== run', '']], { by: ['T48 小1'] }],
];

/** `by` の id（`R-4`・`L-2` など）が試験の題の先頭にあるか（`--check`） */
function testTitleExists(id) {
  const re = new RegExp(`test\\(['\`]${id.replace(/[-]/g, '\\-')}[ 　：]`);
  return TESTS.some((t) => existsSync(join(ROOT, t)) && re.test(readFileSync(join(ROOT, t), 'utf8')));
}

/** 落ちた試験の題が `by` の id で始まるか（`R-4 …`。題は `id` の後に空白か「：」が続く） */
function titleHasId(title, id) {
  return new RegExp(`^${id.replace(/[-]/g, '\\-')}[ 　：]`).test(title);
}

function applyEdits(text, edits, label) {
  let out = text;
  for (const [from, to] of edits) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`「${label}」：from が ${n} 回ある（1回でなければならない）：${from.slice(0, 70)}`);
    out = out.replace(from, () => to);
  }
  return out;
}

function runTests() {
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.PX04A_MUT_CONCURRENCY ?? '1'}`, ...TESTS], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') return { stopped: false, unknown: 'timeout', why: '時間切れ', failed: [] };
  const out = `${r.stdout}\n${r.stderr}`;
  const failed = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const fail = Number((/^ℹ fail (\d+)/m.exec(out) ?? [])[1] ?? NaN);
  if (Number.isNaN(fail)) return { stopped: false, unknown: 'not_run', why: '試験が走らなかった', failed };
  return { stopped: fail > 0 || r.status !== 0, why: fail > 0 ? `${fail}件が落ちた` : '', failed };
}

if (process.argv.includes('--check')) {
  let bad = 0;
  M.forEach(([label, file, edits, opts], i) => {
    try {
      applyEdits(readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n'), edits, label);
    } catch (e) {
      bad += 1;
      console.log(`BROKEN ${i + 1} ${e.message}`);
    }
    for (const id of opts?.by ?? []) {
      if (!testTitleExists(id)) {
        bad += 1;
        console.log(`BROKEN ${i + 1} 「${label}」：by の試験 id「${id}」が試験の題に無い`);
      }
    }
    if (!opts?.by || opts.by.length === 0) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：by（止めるはずの試験）が無い`);
    }
  });
  for (const t of TESTS) {
    if (!existsSync(join(ROOT, t))) {
      bad += 1;
      console.log(`BROKEN 試験が無い：${t}`);
    }
  }
  const ids = M.map(([label]) => label.split(' ')[0]);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  ids.forEach((id, i) => {
    if (id !== 'PA' + String(i + 1).padStart(2, '0')) {
      bad += 1;
      console.log('BROKEN ' + (i + 1) + ' 見出しの番号「' + id + '」が並びの番号と合わない');
    }
  });
  if (dup.length > 0) {
    bad += 1;
    console.log(`BROKEN 変異の番号（見出しの先頭）が重なる：${dup.join('・')}`);
  }
  console.log(`変異 ${M.length} 件の from を確認：壊れている ${bad} 件`);
  process.exit(bad === 0 ? 0 : 1);
}

const targets = pickTargets(M);

// 元の試験が通ることを先に確かめる（通らない状態で変異を回すと全部「止まった」に見える）
const base = runTests();
if (base.stopped || base.unknown) {
  console.error(`元の状態で試験が通らない：${base.why}\n${base.failed.join('\n')}`);
  process.exit(2);
}

const originals = new Map();
const restoreAll = () => {
  for (const [file, buf] of originals) writeFileSync(join(ROOT, file), buf);
};
process.on('exit', restoreAll);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const rows = [];
for (const [n, [label, file, edits, opts]] of targets) {
  const path = join(ROOT, file);
  const buf = readFileSync(path);
  originals.set(file, buf);
  let row;
  try {
    const crlf = buf.includes(Buffer.from('\r\n'));
    const text = buf.toString('utf8').replace(/\r\n/g, '\n');
    const mutated = applyEdits(text, edits, label);
    writeFileSync(path, Buffer.from(crlf ? mutated.replace(/\n/g, '\r\n') : mutated, 'utf8'));
    const r = runTests();
    const expected = opts?.by ?? [];
    // 落ちた試験の題を `by` と照らし合わせる：`by` の試験が落ちていれば狙い通り（hit）・落ちたが `by` の試験は1つも落ちていなければ「別の試験で止まった」
    const hit = r.stopped && r.failed.some((title) => expected.some((id) => titleHasId(title, id)));
    row = { n, label, file, stopped: r.stopped, hit, unknown: r.unknown ?? null, why: r.why, by: r.failed, expected };
  } catch (e) {
    row = { n, label, file, stopped: false, hit: false, why: `検査の失敗：${e.message}`, by: [], broken: true, expected: opts?.by ?? [] };
  } finally {
    writeFileSync(path, buf);
    originals.delete(file);
  }
  rows.push(row);
  const kind = row.broken ? 'BROKEN ' : row.stopped ? (row.hit ? 'stopped' : 'OTHER  ') : row.unknown === 'timeout' ? 'TIMEOUT' : row.unknown === 'not_run' ? 'NOTRUN ' : 'ESCAPED';
  const detail = row.stopped
    ? row.hit
      ? `  ← ${row.by.find((t) => row.expected.some((id) => titleHasId(t, id))) ?? row.by[0]}  [期待: ${row.expected.join('・')}]`
      : `  ← 別の試験で止まった：${row.by.slice(0, 2).join(' ／ ') || row.why}  [期待: ${row.expected.join('・')}（どれも落ちていない）]`
    : `  (${row.why})`;
  console.log(`${kind} ${String(n).padStart(2)} ${label}${detail}`);
}

// 「時間切れ」「試験が走らなかった」は、試験が変異を見張った証拠にならない：「止まった」に入れず別に数える
const timedOut = rows.filter((r) => r.unknown === 'timeout');
const notRun = rows.filter((r) => r.unknown === 'not_run');
const escaped = rows.filter((r) => !r.stopped && !r.unknown);
const other = rows.filter((r) => r.stopped && !r.hit);
console.log(`\n変異 ${rows.length} 件：止まった（狙った試験で）${rows.filter((r) => r.hit).length}・別の試験で止まった ${other.length}・時間切れ ${timedOut.length}・試験が走らなかった ${notRun.length}・すり抜け ${escaped.length}`);
if (timedOut.length + notRun.length > 0) console.log('時間切れ・試験が走らなかった変異は「止まった」に数えていない（個別に確認する）');
if (other.length > 0) console.log('「別の試験で止まった」変異は、`by` の試験が見張っていない（`by` か試験を見直す）：' + other.map((r) => `PA${String(r.n).padStart(2, '0')}`).join('・'));
process.exit(escaped.length > 0 ? 1 : timedOut.length + notRun.length > 0 ? 3 : other.length > 0 ? 4 : 0);
