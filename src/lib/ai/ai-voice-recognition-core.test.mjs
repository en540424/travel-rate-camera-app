/**
 * PX-04 案B（A1）：厳格な端末内の音声認識の**純粋な判定**（`ai-voice-recognition-core.ts`）と、入口（`ai-voice-recognition.ts`）の構造の固定。
 *
 * 実行: node --test src/lib/ai/ai-voice-recognition-core.test.mjs
 * 守るもの（設計 §2-4「クラウドの認識へのフォールバックを構造で作らない」）：
 *   - `requiresOnDeviceRecognition` が false になる道・引数で変える道が無い／開始のオプションは許可の一覧だけ（音声を保存する・外へ出す物を足さない）
 *   - locale ごとの確認が `true`（真偽値そのもの）の時だけ始める。false・確認できない・例外・拒否・true 以外の値は始めない（`native` に触れない）
 *   - 始める呼び出しは1回だけ・失敗しても繰り返さない（error の後に start しない・別のオプションで始め直さない）
 *   - この入口と core が `openVoice`・`voice-audio`・中継の音声の口・通信・翻訳タブの認識（サーバーへ落とす道）を import しない
 *   - 確認が返らない時は、時間切れで始めない（R-16。偽の時計）
 *   - 依存 `expo-speech-recognition` の前提（56.0.3・端末内に未対応の locale は黙ってサーバーの認識になる Swift の1か所・`abort` が `end` を後から送る）が変わったら落ちる（R-15。A2 の見直しの合図）
 * 範囲：**実機の端末内の認識は検証していない**。自作の native（`modules/on-device-speech`）の作りは `on-device-speech.test.mjs` が見る。
 * 入口を実際に動かす試験は `ai-voice-recognition.test.mjs`（偽の native）。
 * R-15 は `node_modules` の中身を読むので、変異検査（`px04a-mutation-check.mjs`）の対象にならない（依存を書き換えられない）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { findAll, parseSource } from '../ts-source-helpers.mjs';
import { makeFakeClock } from './ai-voice-recognition-test-clock.mjs';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const K = await import('./ai-voice-recognition-core.ts');
const S = await import('../../config/speech-locales.ts');
const C = await import('./ai-translation-core.ts');

const CORE_URL = new URL('./ai-voice-recognition-core.ts', import.meta.url);
const ENTRY_URL = new URL('./ai-voice-recognition.ts', import.meta.url);
const CORE = parseSource(CORE_URL);
const ENTRY = parseSource(ENTRY_URL);

const ALL_LANGUAGES = [...C.AI_RELAY_LANGUAGES];
const IOS = 'ios';

// ─────────────────────────────── 開始のオプション ───────────────────────────────

test('R-1 開始のオプション：13言語すべてで許可の一覧と完全に同じ・requiresOnDeviceRecognition は true・凍結', () => {
  for (const code of ALL_LANGUAGES) {
    const locale = S.resolveConversationSpeechLocale(code);
    const options = K.buildStrictRecognitionOptions(locale);
    assert.deepEqual(
      { ...options },
      { lang: locale, requiresOnDeviceRecognition: true, interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1 },
      code,
    );
    assert.equal(options.requiresOnDeviceRecognition, true);
    assert.deepEqual(Object.keys(options).sort(), ['addsPunctuation', 'continuous', 'interimResults', 'lang', 'maxAlternatives', 'requiresOnDeviceRecognition']);
    assert.ok(Object.isFrozen(options));
    assert.throws(() => {
      options.requiresOnDeviceRecognition = false;
    }, TypeError);
  }
});

test('R-2 開始のオプション：引数で上書きできない・会話の表に無い locale（別の地域を含む）は組み立てない', () => {
  // 余計な引数（上書きのつもり）は無視される：requiresOnDeviceRecognition・音声の保存・音声の取り込み元は付かない
  const hostile = K.buildStrictRecognitionOptions('ja-JP', { requiresOnDeviceRecognition: false, recordingOptions: { persist: true }, audioSource: { uri: 'file:///x' } });
  assert.equal(hostile.requiresOnDeviceRecognition, true);
  assert.equal('recordingOptions' in hostile, false);
  assert.equal('audioSource' in hostile, false);
  assert.equal(K.buildStrictRecognitionOptions.length, 1);
  for (const bad of ['pt-PT', 'pt', 'ja', 'zh-HK', 'en-GB', 'es-MX', '', 'constructor', null, undefined, 1, {}]) {
    assert.throws(() => K.buildStrictRecognitionOptions(bad), RangeError, String(JSON.stringify(bad)));
  }
});

// ─────────────────────────────── 確認の読み方 ───────────────────────────────

test('R-3 確認の戻り値の読み方：true（真偽値そのもの）だけが supported・false は unsupported・他は全部 unverified', () => {
  assert.equal(K.judgeOnDeviceSupport(true), 'supported');
  assert.equal(K.judgeOnDeviceSupport(false), 'unsupported');
  for (const raw of [undefined, null, 'true', 'false', 'yes', 1, 0, -1, NaN, {}, [], [true], { supported: true }, Promise.resolve(true), () => true, Symbol('t')]) {
    assert.equal(K.judgeOnDeviceSupport(raw), 'unverified', String(typeof raw === 'symbol' ? 'symbol' : JSON.stringify(raw) ?? typeof raw));
  }
});

// ─────────────────────────────── ゲート ───────────────────────────────

test('R-4 ゲート：locale ごとの確認が true の時だけ ok（13言語）。確認へ渡すのは表で決めた locale で、1回だけ', async () => {
  for (const code of ALL_LANGUAGES) {
    const calls = [];
    const gate = await K.gateStrictRecognition({ platform: IOS, languageCode: code, probe: (locale) => (calls.push(locale), true) });
    const locale = S.resolveConversationSpeechLocale(code);
    assert.deepEqual(calls, [locale], `${code}: 確認は表の locale で1回`);
    assert.equal(gate.ok, true, code);
    assert.equal(gate.locale, locale);
    assert.deepEqual({ ...gate.options }, { ...K.buildStrictRecognitionOptions(locale) });
    assert.equal(gate.options.requiresOnDeviceRecognition, true);
  }
  // 非同期の確認
  const asyncGate = await K.gateStrictRecognition({ platform: IOS, languageCode: 'pt', probe: async (l) => l === 'pt-BR' });
  assert.equal(asyncGate.ok, true);
  assert.equal(asyncGate.locale, 'pt-BR');
});

test('R-5 ゲート：確認が false・確認できない・投げた・拒否・true 以外の値・確認の手段が無い（null）なら始めない（別の方式へ行かない）', async () => {
  const cases = [
    ['false', () => false, 'on_device_unsupported'],
    ['false（非同期）', async () => false, 'on_device_unsupported'],
    ['undefined', () => undefined, 'on_device_unverified'],
    ['null', () => null, 'on_device_unverified'],
    ["'true'", () => 'true', 'on_device_unverified'],
    ['1', () => 1, 'on_device_unverified'],
    ['{ supported: true }', () => ({ supported: true }), 'on_device_unverified'],
    ['同期で投げる', () => { throw new Error('native error'); }, 'on_device_unverified'],
    ['非同期で拒否', async () => { throw new Error('native error'); }, 'on_device_unverified'],
    ['非同期で undefined', async () => undefined, 'on_device_unverified'],
    ['確認の手段が無い（null）', null, 'on_device_unverified'],
    ['関数でない', 'supportsOnDeviceRecognition', 'on_device_unverified'],
    ['関数でない（真）', true, 'on_device_unverified'],
  ];
  for (const [name, probe, reason] of cases) {
    const gate = await K.gateStrictRecognition({ platform: IOS, languageCode: 'ja', probe });
    assert.deepEqual(gate, { ok: false, reason }, name);
  }
});

test('R-6 ゲート：iOS 以外・会話の表に無い言語は、確認を呼ぶ前に断る（native に触れない）', async () => {
  for (const platform of ['android', 'web', 'windows', 'macos', 'IOS', 'iOS', '', null, undefined, 1]) {
    let called = 0;
    const gate = await K.gateStrictRecognition({ platform, languageCode: 'ja', probe: () => (called += 1, true) });
    assert.deepEqual(gate, { ok: false, reason: 'platform_unsupported' }, String(platform));
    assert.equal(called, 0);
  }
  for (const languageCode of ['xx', 'ar', 'pt-PT', 'zh', 'zh-HK', 'ja-JP', '', null, undefined, '__proto__', 'constructor', 5, {}]) {
    let called = 0;
    const gate = await K.gateStrictRecognition({ platform: IOS, languageCode, probe: () => (called += 1, true) });
    assert.deepEqual(gate, { ok: false, reason: 'language_not_defined' }, String(JSON.stringify(languageCode)));
    assert.equal(called, 0);
  }
  assert.equal(K.isStrictRecognitionPlatform('ios'), true);
  assert.equal(K.isStrictRecognitionPlatform('android'), false);
});

// ─────────────────────────────── 開始（1回だけ） ───────────────────────────────

test('R-7 開始：ゲートを通った時だけ begin をちょうど1回呼ぶ（渡すのはゲートのオプションそのもの）。通らない時は一度も呼ばない', async () => {
  for (const code of ALL_LANGUAGES) {
    const seen = [];
    const result = await K.runStrictRecognitionStart({ platform: IOS, probe: () => true, begin: (options) => (seen.push(options), 'started') }, code);
    assert.deepEqual(result, { ok: true, locale: S.resolveConversationSpeechLocale(code) }, code);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].requiresOnDeviceRecognition, true);
    assert.equal(seen[0].lang, S.resolveConversationSpeechLocale(code));
  }
  const refusals = [
    [{ platform: 'android', probe: () => true }, 'ja', 'platform_unsupported'],
    [{ platform: IOS, probe: () => true }, 'xx', 'language_not_defined'],
    [{ platform: IOS, probe: () => false }, 'ja', 'on_device_unsupported'],
    [{ platform: IOS, probe: () => undefined }, 'ja', 'on_device_unverified'],
    [{ platform: IOS, probe: () => { throw new Error('x'); } }, 'ja', 'on_device_unverified'],
    [{ platform: IOS, probe: async () => { throw new Error('x'); } }, 'ja', 'on_device_unverified'],
    [{ platform: IOS, probe: null }, 'ja', 'on_device_unverified'],
  ];
  for (const [deps, code, reason] of refusals) {
    let begun = 0;
    const result = await K.runStrictRecognitionStart({ ...deps, begin: () => (begun += 1, 'started') }, code);
    assert.deepEqual(result, { ok: false, reason });
    assert.equal(begun, 0, `${reason}: begin を呼ばない`);
  }
});

test('R-8 開始：begin が投げても・開始しなかった結果でも、やり直さない（begin は1回・別のオプションで始め直さない）', async () => {
  const cases = [
    ['同期で投げる', () => { throw new Error('start failed'); }, 'start_failed'],
    ['非同期で拒否', async () => { throw new Error('start failed'); }, 'start_failed'],
    ['cancelled', () => 'cancelled', 'cancelled'],
    ['native_unavailable', async () => 'native_unavailable', 'native_unavailable'],
    ['想定外の値（undefined）', () => undefined, 'start_failed'],
    ['想定外の値（true）', () => true, 'start_failed'],
    ["想定外の値（'Started'）", () => 'Started', 'start_failed'],
  ];
  for (const [name, impl, reason] of cases) {
    const seen = [];
    const result = await K.runStrictRecognitionStart({ platform: IOS, probe: () => true, begin: (options) => (seen.push(options), impl()) }, 'ja');
    assert.deepEqual(result, { ok: false, reason }, name);
    assert.equal(seen.length, 1, `${name}: begin は1回だけ`);
    assert.equal(seen[0].requiresOnDeviceRecognition, true);
  }
});

// ─────────────────────────────── 認識中のエラー ───────────────────────────────

test('R-9 認識中のエラーの正規化：native のコード → 画面向け（未知のコード・文字列でない値は failed）', () => {
  const table = {
    'not-allowed': 'permission_denied',
    'service-not-allowed': 'service_unavailable',
    'language-not-supported': 'language_not_supported',
    'dictation-disabled': 'language_not_supported',
    'no-speech': 'no_speech',
    'speech-timeout': 'no_speech',
    'audio-capture': 'audio_capture',
    interrupted: 'interrupted',
    network: 'network',
    // 翻訳タブの旧い層が「サーバーの認識で再試行する」コード。この入口は再試行しないので、どれも理由として渡すだけ
    client: 'failed',
    'bad-grammar': 'failed',
    unknown: 'failed',
    aborted: 'failed',
    '': 'failed',
  };
  for (const [nativeCode, expected] of Object.entries(table)) assert.equal(K.normalizeStrictRecognitionError(nativeCode), expected, nativeCode);
  for (const bad of [undefined, null, 1, {}, ['network']]) assert.equal(K.normalizeStrictRecognitionError(bad), 'failed');
});

// ─────────────────────────────── 構造の固定（ソースの構文木） ───────────────────────────────

/** import の指定子（静的・動的・require・export from）を全部 */
function importsOf(sourceFile) {
  const out = { static: [], dynamic: [], required: [] };
  for (const node of findAll(sourceFile, () => true)) {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) out.static.push(node.moduleSpecifier.text);
    if (ts.isImportEqualsDeclaration(node)) out.required.push(node.getText());
    if (ts.isCallExpression(node)) {
      const [arg] = node.arguments;
      const argText = arg !== undefined && ts.isStringLiteralLike(arg) ? arg.text : `<${arg?.getText() ?? ''}>`;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) out.dynamic.push(argText);
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require') out.required.push(argText);
    }
    // `typeof import('x')`（型だけの import）も、読み込む相手を数える
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) out.dynamic.push(`type:${node.argument.literal.text}`);
  }
  return out;
}

/** 識別子の名前と、文字列の中身（コメントは構文木に無いので数えない） */
function namesOf(sourceFile) {
  const identifiers = findAll(sourceFile, (n) => ts.isIdentifier(n)).map((n) => n.text);
  const strings = findAll(sourceFile, (n) => ts.isStringLiteralLike(n)).map((n) => n.text);
  return { identifiers, strings };
}

const BANNED_IMPORT = /expo-speech-recognition|voice-audio|use-voice-session|speech-recognition-service|ai-gateway|voice-protocol|voice-pcm|ai-consent|ai-auth|react-native-audio-api|expo-speech$|speech-synthesis/;
/** 入口・core のどちらにも出てはいけない名前（サーバーへ落とす道・PCM の音声の口・通信・端末の既定 locale の確認・音声の保存） */
const BANNED_IDENTIFIERS = [
  'openVoice', 'fetch', 'WebSocket', 'XMLHttpRequest',
  'shouldRetryWithServer', 'retryWithServer', 'startRecognition',
  'supportsOnDeviceRecognition', 'isRecognitionAvailable', 'getSupportedLocales', 'getSupportedLocalesAsync',
  'recordingOptions', 'audioSource', 'androidRecognitionServicePackage', 'iosCategory',
];

test('R-10 import の固定：core は会話の locale の表だけ・入口は react-native・認識の累積・core だけ＋動的に modules/on-device-speech だけ（依存の認識・音声の口・通信・翻訳タブの認識を持ち込まない）', () => {
  const core = importsOf(CORE);
  assert.deepEqual(core, { static: ['@/config/speech-locales'], dynamic: [], required: [] });
  const entry = importsOf(ENTRY);
  assert.deepEqual(entry.static.slice().sort(), ['../speech-transcript-accumulator', './ai-voice-recognition-core', 'react-native']);
  assert.deepEqual(entry.dynamic.slice().sort(), ['../../../modules/on-device-speech', 'type:../../../modules/on-device-speech']);
  assert.deepEqual(entry.required, []);
  for (const specifier of [...core.static, ...entry.static, ...entry.dynamic]) assert.doesNotMatch(specifier, BANNED_IMPORT, specifier);
});

test('R-11 名前の固定：入口と core に、サーバーへ落とす道・PCM の音声の口・通信・端末の既定 locale の確認・音声の保存の名前が出てこない', () => {
  for (const [label, source] of [['core', CORE], ['入口', ENTRY]]) {
    const { identifiers, strings } = namesOf(source);
    for (const name of BANNED_IDENTIFIERS) assert.ok(!identifiers.includes(name), `${label}：識別子 ${name}`);
    for (const text of strings) assert.doesNotMatch(text, /v1\/voice|v1\/conversation|voice-audio|openVoice|supportsOnDeviceRecognition/, `${label}：文字列 ${text}`);
  }
});

test('R-12 requiresOnDeviceRecognition：core では型もオプションも true だけ（false・変数・展開・代入が無い）／入口のコードには出てこない', () => {
  const named = findAll(CORE, (n) => ts.isIdentifier(n) && n.text === 'requiresOnDeviceRecognition');
  assert.equal(named.length, 2, '型の宣言とオプションの組み立ての2か所だけ');
  for (const id of named) {
    const parent = id.parent;
    if (ts.isPropertyAssignment(parent) && parent.name === id) assert.equal(parent.initializer.kind, ts.SyntaxKind.TrueKeyword, '値は true の字面');
    else if (ts.isPropertySignature(parent) && parent.name === id) assert.ok(ts.isLiteralTypeNode(parent.type) && parent.type.literal.kind === ts.SyntaxKind.TrueKeyword, '型は true だけ');
    else assert.fail(`想定外の使い方：${parent.getText()}`);
  }
  // 組み立ての関数：引数は1つ・オブジェクトの展開が無い・false の字面が無い
  const builder = findAll(CORE, (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'buildStrictRecognitionOptions');
  assert.equal(builder.length, 1);
  assert.equal(builder[0].parameters.length, 1);
  assert.equal(findAll(builder[0], (n) => ts.isSpreadAssignment(n) || ts.isSpreadElement(n)).length, 0);
  assert.equal(findAll(builder[0], (n) => n.kind === ts.SyntaxKind.FalseKeyword).length, 0);
  // 入口は端末内の指定のプロパティ名を、コードに持たない（core が渡した物をそのまま渡す）
  assert.equal(findAll(ENTRY, (n) => ts.isIdentifier(n) && n.text === 'requiresOnDeviceRecognition').length, 0);
  assert.equal(findAll(ENTRY, (n) => ts.isStringLiteralLike(n) && n.text === 'requiresOnDeviceRecognition').length, 0);
});

test('R-13 start は入口に1か所だけ：ゲートの options をそのまま渡す・購読（addListener）の中では呼ばない（error の後に始め直さない）', () => {
  const startCalls = findAll(ENTRY, (n) => {
    if (!ts.isCallExpression(n)) return false;
    const callee = n.expression;
    if (ts.isPropertyAccessExpression(callee)) return callee.name.text === 'start';
    if (ts.isElementAccessExpression(callee)) return ts.isStringLiteralLike(callee.argumentExpression) && callee.argumentExpression.text === 'start';
    return false;
  });
  assert.equal(startCalls.length, 1);
  assert.equal(startCalls[0].arguments.length, 1);
  assert.ok(ts.isIdentifier(startCalls[0].arguments[0]) && startCalls[0].arguments[0].text === 'options');
  const insideListener = (node) => {
    for (let p = node.parent; p; p = p.parent) {
      if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && p.expression.name.text === 'addListener' && p.arguments.some((a) => a === node || (node.pos >= a.pos && node.end <= a.end))) return true;
    }
    return false;
  };
  assert.equal(insideListener(startCalls[0]), false);
  // 購読の中から、開始・ゲート・開始の実行を呼ぶ呼び出しが無い
  const RESTART = new Set(['start', 'startStrictRecognition', 'runStrictRecognitionStart', 'gateStrictRecognition', 'begin', 'checkStrictRecognitionAvailability']);
  for (const call of findAll(ENTRY, (n) => ts.isCallExpression(n))) {
    const callee = ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : '';
    if (RESTART.has(callee)) assert.equal(insideListener(call), false, `購読の中で ${callee} を呼ぶ`);
  }
  // core の begin：1回・try の本体の中・繰り返し（ループ・再帰）が無い
  const beginCalls = findAll(CORE, (n) => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'begin');
  assert.equal(beginCalls.length, 1);
  const tryStatement = (() => {
    for (let p = beginCalls[0].parent; p; p = p.parent) if (ts.isTryStatement(p)) return p;
    return null;
  })();
  assert.ok(tryStatement !== null && beginCalls[0].pos >= tryStatement.tryBlock.pos && beginCalls[0].end <= tryStatement.tryBlock.end, 'begin は try の本体の中（catch・finally の中で呼び直さない）');
  const runner = findAll(CORE, (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'runStrictRecognitionStart')[0];
  assert.equal(findAll(runner, (n) => ts.isForStatement(n) || ts.isForInStatement(n) || ts.isForOfStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n)).length, 0);
  assert.equal(findAll(runner, (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'runStrictRecognitionStart').length, 0);
});

test('R-14 A2 の差し込み口：native の canRecognizeOnDevice の答えだけ（native が無ければ投げる＝確認できない）。入口が確認の代わりに使う物が無い', () => {
  const decls = findAll(ENTRY, (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === 'onDeviceLocaleProbe');
  assert.equal(decls.length, 1);
  assert.equal(decls[0].initializer?.getText(), 'probeOnDeviceLocale');
  const probe = findAll(ENTRY, (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'probeOnDeviceLocale');
  assert.equal(probe.length, 1);
  assert.deepEqual(findAll(probe[0], (n) => ts.isReturnStatement(n)).map((n) => n.getText()), ['return native.canRecognizeOnDevice(locale);']);
  assert.equal(findAll(probe[0], (n) => ts.isIfStatement(n) && n.expression.getText() === '!native' && ts.isThrowStatement(n.thenStatement)).length, 1);
  // ゲートへ渡す確認は、この差し込み口だけ（入口の中で probe を別に作らない）
  const probeUses = findAll(ENTRY, (n) => ts.isPropertyAssignment(n) && n.name.getText() === 'probe');
  assert.ok(probeUses.length >= 1);
  for (const use of probeUses) assert.equal(use.initializer.getText(), 'onDeviceLocaleProbe');
});

// ─────────────────────────────── 確認の時間切れ・依存の前提 ───────────────────────────────

const settle = () => new Promise((resolve) => setImmediate(resolve));
const settleTimes = async (times) => {
  for (let i = 0; i < times; i += 1) await settle();
};
function track(promise) {
  const state = { done: false, value: undefined };
  promise.then((value) => {
    state.done = true;
    state.value = value;
  });
  return state;
}

test('R-16 確認が返らない：時間切れで on_device_unverified（手前では待つ・時計は外れる・遅れて返った true や拒否は使わない）／待ち時間の値と実際の時計', async () => {
  const unverified = { ok: false, reason: 'on_device_unverified' };
  // 返らない確認
  const clock = makeFakeClock();
  const gate = track(K.gateStrictRecognition({ platform: IOS, languageCode: 'ja', probe: () => new Promise(() => {}), clock }));
  await settleTimes(3);
  assert.equal(gate.done, false);
  assert.equal(clock.pending, 1);
  clock.advance(K.STRICT_PROBE_TIMEOUT_MS - 1);
  await settleTimes(3);
  assert.equal(gate.done, false, '上限の手前では待つ');
  clock.advance(1);
  await settleTimes(3);
  assert.deepEqual(gate.value, unverified);
  assert.equal(clock.pending, 0);
  // 遅れて true が返っても・遅れて拒否されても、結果は変わらない（未処理の拒否も出ない）
  let resolveLate;
  let rejectLate;
  const lateClock = makeFakeClock();
  const lateTrue = track(K.gateStrictRecognition({ platform: IOS, languageCode: 'ja', probe: () => new Promise((resolve) => { resolveLate = resolve; }), clock: lateClock }));
  const lateReject = track(K.gateStrictRecognition({ platform: IOS, languageCode: 'ja', probe: () => new Promise((_, reject) => { rejectLate = reject; }), clock: lateClock }));
  await settleTimes(2);
  lateClock.advance(K.STRICT_PROBE_TIMEOUT_MS);
  await settleTimes(3);
  assert.deepEqual(lateTrue.value, unverified);
  assert.deepEqual(lateReject.value, unverified);
  resolveLate(true);
  rejectLate(new Error('late'));
  await settleTimes(3);
  assert.deepEqual(lateTrue.value, unverified);
  // 確認が返ったら、どの結果でも時計を外す
  for (const [name, probe, expected] of [
    ['true', () => true, true],
    ['false', async () => false, false],
    ['同期で投げる', () => { throw new Error('x'); }, false],
    ['非同期で拒否', async () => { throw new Error('x'); }, false],
  ]) {
    const c = makeFakeClock();
    const result = await K.gateStrictRecognition({ platform: IOS, languageCode: 'ja', probe, clock: c });
    assert.equal(result.ok, expected, name);
    assert.equal(c.pending, 0, `${name}: 時間切れの時計が残らない`);
  }
  // 上限は引数で変えられる（既定は STRICT_PROBE_TIMEOUT_MS）
  const short = makeFakeClock();
  const shortGate = track(K.gateStrictRecognition({ platform: IOS, languageCode: 'ja', probe: () => new Promise(() => {}), clock: short, probeTimeoutMs: 50 }));
  await settleTimes(2);
  short.advance(49);
  await settleTimes(2);
  assert.equal(shortGate.done, false);
  short.advance(1);
  await settleTimes(2);
  assert.deepEqual(shortGate.value, unverified);
  // 開始の実行も、時間切れなら begin を呼ばない
  const runClock = makeFakeClock();
  let begun = 0;
  const run = track(K.runStrictRecognitionStart({ platform: IOS, probe: () => new Promise(() => {}), clock: runClock, begin: () => (begun += 1, 'started') }, 'ja'));
  await settleTimes(2);
  runClock.advance(K.STRICT_PROBE_TIMEOUT_MS);
  await settleTimes(3);
  assert.deepEqual(run.value, unverified);
  assert.equal(begun, 0);
  // 待ち時間の値（暫定。実機で確かめるまで変えない）
  assert.deepEqual([K.STRICT_PROBE_TIMEOUT_MS, K.STRICT_END_WAIT_MS, K.STRICT_STOP_WATCHDOG_MS], [3000, 1000, 5000]);
  // 実際の時計：鳴る・外せる
  let fired = 0;
  const handle = K.SYSTEM_STRICT_CLOCK.setTimeout(() => (fired += 1), 1);
  const cancelled = K.SYSTEM_STRICT_CLOCK.setTimeout(() => (fired += 10), 1);
  K.SYSTEM_STRICT_CLOCK.clearTimeout(cancelled);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(fired, 1);
  K.SYSTEM_STRICT_CLOCK.clearTimeout(handle);
});

/** 依存のファイルを読む。読めない（`node_modules` が無い・置き場所が違う）時も、見直しの文で落ちる（ENOENT の生の例外にしない） */
function readDependencyFile(root, relative, review) {
  try {
    return readFileSync(join(root, relative), 'utf8').replace(/\r\n/g, '\n');
  } catch (error) {
    return assert.fail(`${review}（依存のファイルを読めない：${relative}。node_modules が無い・置き場所が違う場合も、ここへ来る。${String(error?.code ?? error)}）`);
  }
}

test('R-15 依存の前提（A2 への引き継ぎ）：expo-speech-recognition は 56.0.3・端末内に未対応の locale は黙ってサーバーの認識になる Swift の1か所・abort が後から end を送る形が、今のまま', () => {
  const root = fileURLToPath(new URL('../../../node_modules/expo-speech-recognition/', import.meta.url));
  const review =
    '依存 expo-speech-recognition の前提が変わった。A2（locale ごとの端末内の確認の native）を見直す：入口（ai-voice-recognition.ts）の差し込み口 onDeviceLocaleProbe・' +
    'core の冒頭の注（なぜ locale ごとの確認が要るか）・`abort` の end 待ち（closing）の前提を、新しい版のソースで読み直す。' +
    '読みが外れたまま進めると、requiresOnDeviceRecognition: true が黙って無視され、サーバーの認識になりうる';
  const read = (relative) => readDependencyFile(root, relative, review);

  // 依存が読めない時は、見直しの文で落ちる（node_modules が無い・置き場所が違う場合の確かめ）
  assert.throws(
    () => readDependencyFile(join(root, 'no-such-directory'), 'package.json', review),
    (error) => error.name === 'AssertionError' && error.message.includes('A2') && error.message.includes('ENOENT'),
  );

  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'expo-speech-recognition');
  assert.equal(pkg.version, '56.0.3', review);

  // 端末内に未対応の locale では、`requiresOnDeviceRecognition` を黙って付けない（ExpoSpeechRecognizer.swift の579〜581行）
  const recognizer = read('ios/ExpoSpeechRecognizer.swift').split('\n');
  assert.deepEqual(
    recognizer.slice(578, 581),
    ['    if recognizer.supportsOnDeviceRecognition {', '      request.requiresOnDeviceRecognition = options.requiresOnDeviceRecognition', '    }'],
    review,
  );

  // `supportsOnDeviceRecognition()`・`isRecognitionAvailable()` は引数が無い（端末の既定の locale の答え。locale を渡せる確認は無い）
  const types = read('build/ExpoSpeechRecognitionModule.types.d.ts');
  assert.match(types, /\n\s*supportsOnDeviceRecognition\(\): boolean;/, review);
  assert.match(types, /\n\s*isRecognitionAvailable\(\): boolean;/, review);

  // `abort` は `error: aborted` を送ってから recognizer の abort（`end` を後から送る）を呼ぶ。入口は、その `end` を待ってから次の購読を付ける
  const nativeModule = read('ios/ExpoSpeechRecognitionModule.swift');
  // `start` が認識器を作り直すのは、まだ無い時と locale が変わった時だけ（同じ locale なら使い回す＝端末内の指定の判断は、その認識器の `supportsOnDeviceRecognition` で決まる。入口の差し込み口の注）
  assert.match(nativeModule, /if self\.speechRecognizer == nil \|\| currentLocale != options\.lang \{/, review);
  assert.match(nativeModule, /Function\("abort"\)[\s\S]{0,200}?sendEvent\("error", \["error": "aborted"[\s\S]{0,200}?await recognizer\.abort\(\)/, review);
});
