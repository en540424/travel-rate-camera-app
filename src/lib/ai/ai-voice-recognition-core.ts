/**
 * PX-04 案B（A1）：AI 音声翻訳の「厳格な端末内の音声認識」の**純粋な判定**。react-native・native・通信を import しない
 * （`node --test` から読める。ネイティブを呼ぶ入口は `ai-voice-recognition.ts`）。設計 `PX04案B_AI音声翻訳とH-X09暫定枠_設計_2026-12-06` §2-3・§2-4・§3・§6-2 A1〜A3。
 *
 * ■ 守ること（H-X03「未承認のクラウド音声認識へ行かない」を、構造で）
 *  1. 認識の開始に `requiresOnDeviceRecognition: true` を**必ず**付ける。`false` になる道・引数で変える道を作らない（`buildStrictRecognitionOptions`）。
 *  2. **選んだ locale ごとに**端末内の対応の確認（A2）が `true` を返した時だけ始める。`false`・確認できない・例外・`true` 以外の値は始めない（`gateStrictRecognition`）。
 *  3. 始められない時に、**別の方式へ黙って行かない**（クラウドの認識・音声の中継・`requiresOnDeviceRecognition: false` でのやり直し）。
 *     始めない理由を返すだけ。始める呼び出しは**1回だけ**で、失敗しても繰り返さない（`runStrictRecognitionStart`）。
 *
 * ■ なぜ locale ごとの確認が要るか（依存 `expo-speech-recognition` 56.0.3 の native の読み〈導入済みのソース〉）
 *  - `ExpoSpeechRecognizer.swift:579-581`：その locale の recognizer が端末内に未対応だと、`requiresOnDeviceRecognition: true` を**黙って付けず**、
 *    サーバーの認識になる。だから `true` を渡すだけでは足りない。
 *  - `supportsOnDeviceRecognition()`・`isRecognitionAvailable()` は引数が無く、**端末の既定の locale** の recognizer（`SFSpeechRecognizer()`）で答える。
 *    選んだ locale の答えではないので、確認に使わない。`getSupportedLocales().installedLocales` も iOS では `locales` と同じ（端末内の印ではない）。
 *  → **今の依存には、locale ごとの端末内の確認が無い**。A2（自作の native。Human の Build が要る別の単位）が入るまで、確認は「できない」を返し、**この入口は始めない**。
 */
import {
  isConversationSpeechLocale,
  resolveConversationSpeechLocale,
  type ConversationSpeechLocale,
} from '@/config/speech-locales';

// MARK: - 開始のオプション（`requiresOnDeviceRecognition` は常に true）

/**
 * `ExpoSpeechRecognitionModule.start()` へ渡す物の**全部**（許可の一覧）。足す時は、端末の外へ出る・音声を保存する物（`recordingOptions`・`audioSource`・
 * `androidRecognitionServicePackage` など）を入れない。型で `requiresOnDeviceRecognition` は `true` だけ。
 */
export type StrictRecognitionOptions = Readonly<{
  lang: ConversationSpeechLocale;
  requiresOnDeviceRecognition: true;
  /** 認識の途中の文字を受ける（画面の補助表示。確定は final だけ） */
  interimResults: true;
  /**
   * 続ける。iOS 18 の「疑似 final」の回避策で `continuous: false` だと話の途中で終わる不具合の対処（`speech-recognition-service.ts` の `invokeStart` の注と同じ原因）。
   * 区切りは、呼び出し側（A5）が final・無音・ボタンで決める
   */
  continuous: true;
  addsPunctuation: true;
  maxAlternatives: 1;
}>;

/**
 * 開始のオプションを組み立てる。**引数は locale だけ**（`requiresOnDeviceRecognition` を変える引数・上書きの展開を持たない）。
 * 会話の表（`CONVERSATION_SPEECH_LOCALES`）に無い locale は `RangeError`（`pt-PT` など別の地域を渡させない）。返す物は凍結する。
 */
export function buildStrictRecognitionOptions(locale: ConversationSpeechLocale): StrictRecognitionOptions {
  if (!isConversationSpeechLocale(locale)) {
    // 画面に出ない内部の例外（日本語の直書きを増やさない）。ゲートを通った locale だけがここへ来る
    throw new RangeError('locale is not in the conversation speech locale table');
  }
  return Object.freeze({
    lang: locale,
    requiresOnDeviceRecognition: true,
    interimResults: true,
    continuous: true,
    addsPunctuation: true,
    maxAlternatives: 1,
  } as const);
}

// MARK: - 時計（待ち時間の上限。試験が偽の時計を差し込める）

/**
 * 待ち時間の上限に使う時計。`handle` の中身は問わない（Node・React Native・試験の偽の時計で型が違うため `unknown`）。
 * 入口の `recognitionClock` が1か所で持ち、ゲートの確認・`end` の待ち・停止の見張りが同じ物を使う（試験は `node --test` で偽の時計へ替える）。
 */
export type StrictClock = {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

/** 実際の時計（`globalThis` の `setTimeout`・`clearTimeout`）。核（このファイル）は React Native を import しないので、グローバルの物だけを使う */
export const SYSTEM_STRICT_CLOCK: StrictClock = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * locale ごとの確認が返らない時に、始めない（`on_device_unverified`）と決めるまでの時間。**暫定の値（実機で確かめていない）**。
 * 確認は native の同期の呼び出しの想定で、通常は一瞬で返る。返らない確認を待ち続けると、画面が「確認中」のまま固まる。
 */
export const STRICT_PROBE_TIMEOUT_MS = 3000;

/**
 * 古いセッションを `abort` した後、native の `end` を待つ上限。**暫定の値（実機で確かめていない）**。
 * `end` が来る前に次のセッションの購読を付けると、遅れて届く古い `end` が新しいセッションを閉じてしまう。上限は、`end` が来ない時に固まらないための物。
 */
export const STRICT_END_WAIT_MS = 1000;

/**
 * `stop` の後に `end` が来ない時に、見切って畳むまでの時間。**暫定の値（実機で確かめていない）**。
 * `stop` は最後の確定結果を作ってから `end` を送るので、`abort` より長く待つ。
 */
export const STRICT_STOP_WATCHDOG_MS = 5000;

// MARK: - 端末内の対応の確認（A2 の型）と可否の判定

/**
 * locale ごとの端末内の確認（A2・native）の型。**`true` を返した時だけ**「その locale は端末内で認識できる」と読む
 * （`SFSpeechRecognizer(locale: Locale(identifier: locale))?.supportsOnDeviceRecognition`）。同期でも非同期でもよい。投げた・拒否された・
 * `STRICT_PROBE_TIMEOUT_MS` までに返らない時は「確認できない」。今の依存（56.0.3）にこの確認は無い（上の注）。
 */
export type OnDeviceLocaleProbe = (locale: string) => boolean | Promise<boolean>;

export type OnDeviceSupportJudgement = 'supported' | 'unsupported' | 'unverified';

/**
 * 確認の戻り値を読む。**`true`（真偽値そのもの）だけが `supported`**。`false` は `unsupported`。
 * それ以外（`undefined`・`null`・`'true'`・`1`・オブジェクトなど）は `unverified`（確認できない）で、始めない。
 */
export function judgeOnDeviceSupport(raw: unknown): OnDeviceSupportJudgement {
  if (raw === true) return 'supported';
  if (raw === false) return 'unsupported';
  return 'unverified';
}

/** この入口が動く OS。iOS だけ（翻訳タブの音声入力と同じ。Android・Web へ広げない＝端末内の指定の意味と確認の手段が違う） */
export function isStrictRecognitionPlatform(platform: unknown): boolean {
  return platform === 'ios';
}

/** 始めない理由（画面は §3-2 の表の文へ割り当てる。**どれも別の方式への切り替えを意味しない**） */
export type StrictStartRefusal =
  /** iOS 以外 */
  | 'platform_unsupported'
  /** 会話の13言語の表に無い言語コード */
  | 'language_not_defined'
  /** locale ごとの端末内の確認が `false`：この端末では、この言語を端末内で認識できない */
  | 'on_device_unsupported'
  /** 確認できない：確認の関数が無い（今の Build）・投げた・拒否された・`true`/`false` 以外の値 */
  | 'on_device_unverified';

export type StrictGateResult =
  | { ok: true; locale: ConversationSpeechLocale; options: StrictRecognitionOptions }
  | { ok: false; reason: StrictStartRefusal };

/** 確認が時間切れになった印（確認の戻り値と取り違えない固有の値） */
const PROBE_TIMED_OUT = Symbol('probe_timed_out');

/**
 * 始めてよいかを決める（**始める呼び出しはしない**）。順：OS → 言語の表 → locale ごとの端末内の確認。
 * 確認（`probe`）は**表で決めた locale だけ**で呼び、`true` の時だけ `ok: true`（locale とオプションを返す）。`probe` が `null`（確認の手段が無い）なら `on_device_unverified`。
 * 確認が `probeTimeoutMs`（既定 `STRICT_PROBE_TIMEOUT_MS`）までに返らない時も `on_device_unverified`（遅れて `true` が返っても使わない）。
 * `clock` は待ち時間の時計（既定は実際の時計。試験が偽の時計を渡す）。
 */
export async function gateStrictRecognition(input: {
  platform: unknown;
  languageCode: unknown;
  probe: OnDeviceLocaleProbe | null;
  clock?: StrictClock;
  probeTimeoutMs?: number;
}): Promise<StrictGateResult> {
  if (!isStrictRecognitionPlatform(input.platform)) return { ok: false, reason: 'platform_unsupported' };

  const locale = resolveConversationSpeechLocale(input.languageCode);
  if (locale === null) return { ok: false, reason: 'language_not_defined' };

  const probe = input.probe;
  if (typeof probe !== 'function') return { ok: false, reason: 'on_device_unverified' };

  const clock = input.clock ?? SYSTEM_STRICT_CLOCK;
  const timeoutMs = input.probeTimeoutMs ?? STRICT_PROBE_TIMEOUT_MS;
  let raw: unknown;
  let timer: unknown;
  try {
    // 同期で投げる確認も「拒否された確認」と同じに扱う（即時関数の中で呼ぶ）。時間切れの後で拒否されても、race が受け取るので未処理にならない
    const probing = (async () => probe(locale))();
    const timeout = new Promise<typeof PROBE_TIMED_OUT>((resolve) => {
      timer = clock.setTimeout(() => resolve(PROBE_TIMED_OUT), timeoutMs);
    });
    raw = await Promise.race([probing, timeout]);
  } catch {
    return { ok: false, reason: 'on_device_unverified' };
  } finally {
    clock.clearTimeout(timer);
  }
  if (raw === PROBE_TIMED_OUT) return { ok: false, reason: 'on_device_unverified' };

  const judgement = judgeOnDeviceSupport(raw);
  if (judgement === 'unsupported') return { ok: false, reason: 'on_device_unsupported' };
  if (judgement !== 'supported') return { ok: false, reason: 'on_device_unverified' };

  return { ok: true, locale, options: buildStrictRecognitionOptions(locale) };
}

// MARK: - 開始（1回だけ・やり直さない）

/** 入口（`ai-voice-recognition.ts`）の `begin` の結果。`started` 以外は認識が始まっていない */
export type StrictBeginOutcome = 'started' | 'cancelled' | 'native_unavailable';

export type StrictStartFailure = StrictStartRefusal | 'native_unavailable' | 'start_failed' | 'cancelled';

/**
 * 開始の結果。**`ok: true` は「native へ開始を要求した」であって、「認識が始まった」ではない**（`start` の呼び出しは結果を返さない）。
 * マイク・音声認識の権限が無い・native が locale を知らない・端末内のモデルが無い、などは**この後**に `error`（と `end`）で届く。
 * `error` を伴わない `end`（認識が何も始まらないまま終わる）もありうるので、画面は `end` だけで「終わった」と扱える形にしておく。
 */
export type StrictStartResult = { ok: true; locale: ConversationSpeechLocale } | { ok: false; reason: StrictStartFailure };

/**
 * ゲートを通った時だけ `begin` を**ちょうど1回**呼ぶ。`begin` が投げても、`started` 以外を返しても、**呼び直さない**（別のオプションでも）。
 * 戻りは理由つきの失敗（`start_failed`・`cancelled`・`native_unavailable`）。**この関数は、ゲートを通らない限り native に触れない。**
 */
export async function runStrictRecognitionStart(
  deps: {
    platform: unknown;
    probe: OnDeviceLocaleProbe | null;
    /** 待ち時間の時計（ゲートの確認の時間切れに使う。既定は実際の時計） */
    clock?: StrictClock;
    /** 購読を付けて native の `start` を1回呼ぶ唯一の口。渡されたオプションをそのまま使う */
    begin: (options: StrictRecognitionOptions) => StrictBeginOutcome | Promise<StrictBeginOutcome>;
  },
  languageCode: unknown,
): Promise<StrictStartResult> {
  const gate = await gateStrictRecognition({ platform: deps.platform, languageCode, probe: deps.probe, clock: deps.clock });
  if (!gate.ok) return gate;

  let outcome: StrictBeginOutcome;
  try {
    outcome = await deps.begin(gate.options);
  } catch {
    return { ok: false, reason: 'start_failed' };
  }
  if (outcome === 'started') return { ok: true, locale: gate.locale };
  if (outcome === 'cancelled' || outcome === 'native_unavailable') return { ok: false, reason: outcome };
  return { ok: false, reason: 'start_failed' };
}

// MARK: - 認識中のエラー

/** 画面が扱う認識のエラー。**どれも、再び始める・別の方式へ移る理由にしない**（入口は error の後に `start` を呼ばない） */
export type StrictRecognitionErrorCode =
  | 'permission_denied'
  /** `service-not-allowed`：許可は在るが認識を使えない（Siri か音声入力が切・資産が無い・認識器が使えない。`speech-recognition-service.ts` の同じ名前の注） */
  | 'service_unavailable'
  /** native が locale を認識できない（端末内のモデルが無い場合を含む）。設定でのダウンロードの案内だけを出す（自動でサーバーの認識にしない） */
  | 'language_not_supported'
  | 'no_speech'
  | 'audio_capture'
  | 'interrupted'
  /**
   * 端末内の指定では本来出ない。出たら、外へ出る認識の道に入っている疑い（機内モードの実機の確認で見る）
   */
  | 'network'
  | 'failed';

/** native のエラーコード → 画面向け。`aborted`（利用者の停止）は呼び出し側で捨てる（ここへ渡さない） */
export function normalizeStrictRecognitionError(nativeCode: unknown): StrictRecognitionErrorCode {
  switch (nativeCode) {
    case 'not-allowed':
      return 'permission_denied';
    case 'service-not-allowed':
      return 'service_unavailable';
    case 'language-not-supported':
      return 'language_not_supported';
    case 'no-speech':
    case 'speech-timeout':
      return 'no_speech';
    case 'audio-capture':
      return 'audio_capture';
    case 'interrupted':
      return 'interrupted';
    case 'network':
      return 'network';
    default:
      return 'failed';
  }
}
