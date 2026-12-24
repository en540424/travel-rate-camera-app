/**
 * PX-04 A2：会話の翻訳の「端末の中だけの音声認識」の自作の native（`on-device-speech`）の試験。
 *
 * 1. Swift の文字の検査：サーバーの認識へ行く枝が無い・端末内の指定が必ず付く・確認と開始が同じ認識器の関数を通る・`end` を必ず送る。
 *    それぞれの検査は、Swift を1か所壊した文（下の `BREAKS`）で必ず落ちることも、同じ試験の中で確かめる。
 * 2. JS の口（`index.ts`）を偽の native で動かす：番号の違う通知を捨てる・locale 以外を渡さない。
 *
 * **見ないもの：Swift のコンパイル・実機の動き**（この PC に道具が無い。手順は `on-device-speech/README.md`）。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
// `expo` だけを偽物にする（試験の native を返す）。`?missing` を付けて読んだ口だけは、native の無い Build（null）にする
register(`data:text/javascript,${encodeURIComponent(`
const stub = (body) => 'data:text/javascript,' + encodeURIComponent('export class NativeModule {} export const requireOptionalNativeModule = (name) => ' + body);
export async function resolve(specifier, context, next) {
  const missing = context.parentURL?.endsWith('?missing');
  if (specifier === 'expo') return { url: stub(missing ? 'null' : 'globalThis.__onDeviceSpeech(name)'), shortCircuit: true };
  const found = await next(specifier, context);
  return missing ? { ...found, url: found.url + '?missing' } : found;
}`)}`);

const ROOT = new URL('../../../', import.meta.url);
/** Build に入れる前は `native-drafts/`、入れた後は `modules/`。両方に在ってはいけない（どちらが本物か分からなくなる） */
const HOMES = ['modules/on-device-speech/', 'native-drafts/on-device-speech/'].map((p) => new URL(p, ROOT)).filter((url) => existsSync(url));
assert.equal(HOMES.length, 1, `on-device-speech の置き場は1つ：${HOMES.map(String).join(' ')}`);
const HOME = HOMES[0];
const read = (path) => readFileSync(new URL(path, HOME), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (text) => text.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).filter((l) => l.trim() !== '').join('\n');

const SWIFT_FILES = readdirSync(new URL('ios/', HOME)).filter((n) => n.endsWith('.swift')).sort();
const RECOGNIZER = 'TabirateOnDeviceRecognizer.swift';
const ENGINE = 'TabirateOnDeviceSpeechEngine.swift';
const MODULE = 'TabirateOnDeviceSpeechModule.swift';
const SOURCE = Object.fromEntries(SWIFT_FILES.map((n) => [n, stripComments(read(`ios/${n}`))]));

const count = (text, needle) => text.split(needle).length - 1;
/** `marker` から始まる関数の本体（波かっこの対応で切る） */
function body(text, marker) {
  assert.equal(count(text, marker), 1, `${marker} は1回だけ`);
  const open = text.indexOf('{', text.indexOf(marker) + marker.length);
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') depth -= 1;
    if (depth === 0) return text.slice(open + 1, i);
  }
  return assert.fail(`${marker} の終わりが無い`);
}
/** `parts` が、この順で全部出てくる */
function inOrder(text, parts, message) {
  let at = 0;
  for (const part of parts) {
    const found = text.indexOf(part, at);
    assert.ok(found >= 0, `${message}：「${part}」が無い・順が違う`);
    at = found + part.length;
  }
}

/** 検査。引数はファイル名 → Swift の文（コメント抜き） */
const CHECKS = {
  '端末内の指定は true の字面で1か所・要求を作るのは makeRequest だけ'(s) {
    const all = Object.values(s).join('\n');
    assert.deepEqual([...all.matchAll(/requiresOnDeviceRecognition\s*=\s*([^=\n]+)/g)].map((m) => m[1].trim()), ['true']);
    assert.deepEqual([...all.matchAll(/SFSpeech\w*Request\(/g)].map((m) => m[0]), ['SFSpeechAudioBufferRecognitionRequest(']);
    assert.match(body(s[RECOGNIZER], 'static func makeRequest()'), /requiresOnDeviceRecognition = true/);
    assert.equal(count(all, 'makeRequest()'), 2, '定義と、始める所の1回');
  },
  '認識器を作るのは make だけ・対応の一覧・作った後の locale・端末内の対応を全部見る'(s) {
    const all = Object.values(s).join('\n');
    assert.equal(count(all, 'SFSpeechRecognizer('), 1);
    const make = body(s[RECOGNIZER], 'static func make(for identifier: String)');
    inOrder(make, [
      'guard SFSpeechRecognizer.supportedLocales().contains(where: { isSame($0, wanted) }),',
      'let recognizer = SFSpeechRecognizer(locale: wanted),',
      'isSame(recognizer.locale, wanted),',
      'recognizer.supportsOnDeviceRecognition\n',
      'else { return nil }',
      'return recognizer',
    ], 'make');
    const same = body(s[RECOGNIZER], 'private static func isSame');
    assert.match(same, /region == b\.region && language == b\.language\.languageCode/);
  },
  '確認と開始が同じ make を通る（それぞれ1回）'(s) {
    assert.match(s[MODULE], /AsyncFunction\("canRecognizeOnDevice"\) \{ \(locale: String\) -> Bool in\s+return TabirateOnDeviceRecognizer\.make\(for: locale\) != nil\s+\}/);
    assert.match(body(s[ENGINE], 'private func begin('), /guard let recognizer = TabirateOnDeviceRecognizer\.make\(for: locale\) else \{ return refuse\(id, "language-not-supported"\) \}/);
    assert.equal(count(Object.values(s).join('\n'), 'TabirateOnDeviceRecognizer.make(for:'), 2);
  },
  '認識の開始は1か所・直前に、使う認識器と要求で端末内かを見る'(s) {
    const all = Object.values(s).join('\n');
    assert.equal(count(all, '.recognitionTask('), 1);
    assert.match(body(s[RECOGNIZER], 'static func startTask('), /^\s*guard staysOnDevice\(recognizer, request\) else \{ return nil \}\s+return recognizer\.recognitionTask\(with: request, resultHandler: handler\)\s*$/);
    assert.match(body(s[RECOGNIZER], 'static func staysOnDevice('), /^\s*return request\.requiresOnDeviceRecognition && recognizer\.supportsOnDeviceRecognition\s*$/);
    inOrder(body(s[ENGINE], 'private func begin('), ['startTask(recognizer, run.request)', 'guard run.task != nil else { throw StartError.notOnDevice }', 'try attachAudio(run)'], 'begin');
  },
  'マイクをつなぐ前と、結果が届くたびに、端末内かを見る・形式が 0 なら断る・音声は要求へ渡すだけ'(s) {
    const attach = body(s[ENGINE], 'private func attachAudio(');
    assert.match(attach, /^\s*guard TabirateOnDeviceRecognizer\.staysOnDevice\(run\.recognizer, run\.request\) else \{ throw StartError\.notOnDevice \}/);
    inOrder(attach, ['guard format.sampleRate > 0, format.channelCount > 0 else { throw StartError.noInput }', 'installTap('], 'attachAudio');
    assert.match(attach, /installTap\(onBus: 0, bufferSize: 1024, format: format\) \{ buffer, _ in\s+request\.append\(buffer\)\s+\}/);
    const all = Object.values(s).join('\n');
    assert.equal(count(all, 'installTap('), 1);
    assert.equal(count(all, '.append('), 1);
    inOrder(body(s[ENGINE], 'private func handle('), ['guard self.run === run else { return }', 'staysOnDevice(run.recognizer, run.request) else {', 'return fail(run, "language-not-supported")', 'if let result {'], 'handle');
  },
  '通信・保存・記録の道具が無い・import は決めた物だけ'(s) {
    const all = Object.values(s).join('\n');
    assert.doesNotMatch(all, /URLSession|URLRequest|NWConnection|WebSocket|SFSpeechURLRecognitionRequest|AVAudioFile|AVAudioRecorder|ExtAudioFile|FileManager|FileHandle|UserDefaults|\.write\(|\bprint\(|NSLog|os_log|Logger\(/);
    assert.deepEqual([...new Set([...all.matchAll(/^import (\w+)$/gm)].map((m) => m[1]))].sort(), ['AVFoundation', 'ExpoModulesCore', 'Foundation', 'Speech']);
  },
  'JS から渡せるのは番号と locale だけ・許可を求めない'(s) {
    assert.deepEqual([...s[MODULE].matchAll(/Function\("(\w+)"\) \{ (\([^)]*\))/g)].map((m) => `${m[1]}${m[2]}`), [
      'canRecognizeOnDevice(locale: String)', 'start(session: Int, locale: String)', 'stop(session: Int)', 'abort(session: Int)', 'releaseAudioSession()',
    ]);
    assert.doesNotMatch(Object.values(s).join('\n'), /requestAuthorization|requestRecordPermission|: Record\b|@Field/);
  },
  '通知の名前は固有の1つだけ（同じ名前を宣言した全部の module へ配られるため）'(s) {
    assert.match(s[MODULE], /private let speechEvent = "onTabirateOnDeviceSpeech"/);
    assert.deepEqual([...s[MODULE].matchAll(/\bEvents\(([^)]*)\)/g)].map((m) => m[1]), ['speechEvent']);
    assert.deepEqual([...Object.values(s).join('\n').matchAll(/sendEvent\(([^,]*),/g)].map((m) => m[1]), ['speechEvent']);
  },
  'end：後片付けの最後と、始められなかった時と、動いていない時の abort'(s) {
    const e = s[ENGINE];
    assert.match(body(e, 'private func close('), /self\.run = nil\s+detachAudio\(run\)[\s\S]*run\.task\?\.cancel\(\)\s+deactivateAudioSession\(\)\s+send\(run\.id, "end"\)\s*$/);
    assert.match(body(e, 'private func refuse('), /send\(id, "error", \["error": code\]\)\s+send\(id, "end"\)\s*$/);
    assert.match(body(e, 'private func fail('), /send\(run\.id, "error"[^\n]*\n\s+close\(run\)\s*$/);
    assert.match(body(e, 'func abort('), /if let running \{ self\.close\(running\) \}\s+if running\?\.id != id \{ self\.send\(id, "end"\) \}/);
    // 始められない道は、必ず refuse か fail を通る（黙って return しない）
    assert.doesNotMatch(body(e, 'private func begin('), /else \{ return \}(?!\s+self\.handle)/);
    assert.match(body(e, 'private func begin('), /catch \{\s+fail\(run, Self\.code\(for: error\), Self\.detail\(of: error\)\)\s+\}\s*$/);
  },
  '失敗しても始め直さない（begin・startTask を呼ぶのは start だけ）'(s) {
    assert.equal(count(s[ENGINE], 'begin(id: id, locale: locale)'), 1);
    assert.match(body(s[ENGINE], 'func start('), /queue\.async \{ self\.begin\(id: id, locale: locale\) \}/);
    assert.equal(count(s[ENGINE], 'startTask('), 1);
  },
  '背面・module の終わり・割り込みで止める'(s) {
    for (const name of ['OnDestroy', 'OnAppEntersBackground']) assert.match(s[MODULE], new RegExp(`${name} \\{\\s+self\\.speech\\.interrupt\\(\\)\\s+\\}`));
    assert.match(body(s[ENGINE], 'func interrupt()'), /self\.fail\(run, "interrupted"\)/);
    inOrder(body(s[ENGINE], 'private func observeInterruption('), ['AVAudioSession.InterruptionType.began.rawValue', 'self?.queue.async', 'self.fail(run, "interrupted")'], 'observeInterruption');
  },
  '失敗の名前：モデルが無い（102）は言語の非対応・network は通信の失敗だけ'(s) {
    const code = body(s[ENGINE], 'private static func code(');
    assert.match(code, /case \("kLSRErrorDomain", 102\), \("kLSRErrorDomain", 201\): return "language-not-supported"/);
    assert.deepEqual(code.split('\n').filter((l) => l.includes('"network"')).map((l) => l.trim()), ['case (NSURLErrorDomain, _): return "network"']);
    assert.doesNotMatch(code, /110[17]/);
  },
};

/** Swift を1か所壊した物。[壊し方, ファイル, 元, 替えた後, 落ちるはずの検査] */
const T = Object.keys(CHECKS);
const BREAKS = [
  ['端末内の指定を外す', RECOGNIZER, 'request.requiresOnDeviceRecognition = true', 'request.requiresOnDeviceRecognition = false', T[0]],
  ['対応している時だけ付ける（依存と同じ黙った切り替え）', RECOGNIZER, 'request.requiresOnDeviceRecognition = true', 'request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition', T[0]],
  ['音声ファイルの認識を足す', ENGINE, 'private var holdsAudioSession = false', 'private var holdsAudioSession = false\n  let other = SFSpeechURLRecognitionRequest(url: file)', T[0]],
  ['端末内の対応を見ない認識器を返す', RECOGNIZER, 'isSame(recognizer.locale, wanted),\n          recognizer.supportsOnDeviceRecognition\n', 'isSame(recognizer.locale, wanted)\n', T[1]],
  ['作った後の locale を見ない（キーボードの言語で代わりを作られる）', RECOGNIZER, '          isSame(recognizer.locale, wanted),\n', '', T[1]],
  ['対応の一覧を見ない', RECOGNIZER, 'guard SFSpeechRecognizer.supportedLocales().contains(where: { isSame($0, wanted) }),\n          let recognizer', 'guard let recognizer', T[1]],
  ['確認を別の認識器で行う', MODULE, 'TabirateOnDeviceRecognizer.make(for: locale) != nil', 'SFSpeechRecognizer()?.supportsOnDeviceRecognition ?? false', T[2]],
  ['開始が自分で認識器を作る', ENGINE, 'guard let recognizer = TabirateOnDeviceRecognizer.make(for: locale) else', 'guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)) else', T[2]],
  ['開始の直前の確かめを外す', RECOGNIZER, 'guard staysOnDevice(recognizer, request) else { return nil }\n', '', T[3]],
  ['端末内かの確かめを OR にする', RECOGNIZER, 'request.requiresOnDeviceRecognition && recognizer', 'request.requiresOnDeviceRecognition || recognizer', T[3]],
  ['始まらなかったのにマイクをつなぐ', ENGINE, '      guard run.task != nil else { throw StartError.notOnDevice }\n', '', T[3]],
  ['マイクをつなぐ前の確かめを外す', ENGINE, 'guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else { throw StartError.notOnDevice }\n', '', T[4]],
  ['形式が 0 の確かめを外す（例外で落ちる）', ENGINE, 'guard format.sampleRate > 0, format.channelCount > 0 else { throw StartError.noInput }\n', '', T[4]],
  ['音声をほかへも渡す', ENGINE, 'request.append(buffer)', 'request.append(buffer)\n      self.keep(buffer)', T[4]],
  ['結果のたびの確かめを外す', ENGINE, 'guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else {\n      return fail(run, "language-not-supported")\n    }\n', '', T[4]],
  ['話した文字をログへ出す', ENGINE, 'let text = result.bestTranscription.formattedString', 'let text = result.bestTranscription.formattedString\n      print(text)', T[5]],
  ['通信の道具を足す', ENGINE, 'import Speech', 'import Speech\nimport Network', T[5]],
  ['JS から端末内の指定を変えられる口', MODULE, '(session: Int, locale: String) -> Void in', '(session: Int, locale: String, onDevice: Bool) -> Void in', T[6]],
  ['native が許可を求める', ENGINE, 'private func begin(id: Int, locale: String) {', 'private func begin(id: Int, locale: String) {\n    SFSpeechRecognizer.requestAuthorization { _ in }', T[6]],
  ['依存と同じ通知の名前', MODULE, '"onTabirateOnDeviceSpeech"', '"end"', T[7]],
  ['通知の名前を足す', MODULE, 'Events(speechEvent)', 'Events(speechEvent, "result")', T[7]],
  ['後片付けで end を送らない', ENGINE, '    deactivateAudioSession()\n    send(run.id, "end")\n', '    deactivateAudioSession()\n', T[8]],
  ['後片付けで認識を捨てない', ENGINE, '    run.task?.cancel()\n', '', T[8]],
  ['動いていない時の abort で end を送らない', ENGINE, '      if running?.id != id { self.send(id, "end") }\n', '', T[8]],
  ['マイクの許可が無い時に黙って終わる', ENGINE, 'else { return refuse(id, "not-allowed") }', 'else { return }', T[8]],
  ['失敗したら始め直す', ENGINE, 'send(run.id, "error", ["error": code, "detail": detail])\n', 'send(run.id, "error", ["error": code, "detail": detail])\n    begin(id: id, locale: locale)\n', T[9]],
  ['背面へ回っても止めない', MODULE, '    OnAppEntersBackground {\n      self.speech.interrupt()\n    }\n', '', T[10]],
  ['電話が来ても止めない', ENGINE, 'guard type == AVAudioSession.InterruptionType.began.rawValue else', 'guard type == AVAudioSession.InterruptionType.ended.rawValue else', T[10]],
  ['モデルが無い時にマイクの許可の文を出す（依存の読み方）', ENGINE, '("kLSRErrorDomain", 201): return "language-not-supported"', '("kLSRErrorDomain", 201): return "service-not-allowed"', T[11]],
  ['端末の中の処理の失敗を network と呼ぶ（依存の読み方）', ENGINE, 'case (NSURLErrorDomain, _): return "network"', 'case ("kAFAssistantErrorDomain", 1101), (NSURLErrorDomain, _): return "network"', T[11]],
];

test('Swift のファイルは決めた3つだけ', () => assert.deepEqual(SWIFT_FILES, [RECOGNIZER, ENGINE, MODULE]));

for (const [name, check] of Object.entries(CHECKS)) {
  test(`Swift：${name}`, () => {
    check(SOURCE);
    const mine = BREAKS.filter((b) => b[4] === name);
    assert.ok(mine.length >= 1, 'この検査を落とす壊し方が無い');
    for (const [how, file, from, to] of mine) {
      assert.equal(count(SOURCE[file], from), 1, `壊す場所が1か所でない：${how}`);
      assert.throws(() => check({ ...SOURCE, [file]: SOURCE[file].replace(from, () => to) }), assert.AssertionError, `壊しても落ちない：${how}`);
    }
  });
}

test('設定と podspec：module の名前・最低の OS・フォルダーの名前が合っている', () => {
  assert.deepEqual(JSON.parse(read('expo-module.config.json')), { platforms: ['apple'], apple: { modules: ['TabirateOnDeviceSpeechModule'] } });
  assert.match(SOURCE[MODULE], /public class TabirateOnDeviceSpeechModule: Module \{/);
  assert.match(SOURCE[MODULE], /\n\s*Name\("TabirateOnDeviceSpeech"\)/);
  assert.match(read('src/TabirateOnDeviceSpeechModule.ts'), /requireOptionalNativeModule<\w+>\('TabirateOnDeviceSpeech'\)/);
  const spec = read('ios/TabirateOnDeviceSpeech.podspec');
  assert.match(spec, /s\.name\s+= 'TabirateOnDeviceSpeech'/);
  assert.match(spec, /:ios => '16\.4'/);
});

test('失敗の名前：Swift が送る名前は、入口が全部読める（知らない名前は「失敗」になる）', async () => {
  const { normalizeStrictRecognitionError } = await import('./ai-voice-recognition-core.ts');
  const sent = new Set([...SOURCE[ENGINE].matchAll(/(?:refuse\(id, |fail\(run, |return (?:startError == \.notOnDevice \? )?|: )"([a-z-]+)"/g)].map((m) => m[1]).filter((c) => c !== 'end'));
  assert.deepEqual(Object.fromEntries([...sent].sort().map((c) => [c, normalizeStrictRecognitionError(c)])), {
    'audio-capture': 'audio_capture',
    interrupted: 'interrupted',
    'language-not-supported': 'language_not_supported',
    network: 'network',
    'no-speech': 'no_speech',
    'not-allowed': 'permission_denied',
    'recognition-failed': 'failed',
    'recognizer-unavailable': 'failed',
  });
});

// ─────────────────────────────── JS の口 ───────────────────────────────

const log = [];
const listeners = new Set();
globalThis.__onDeviceSpeech = (name) => {
  assert.equal(name, 'TabirateOnDeviceSpeech');
  return {
    canRecognizeOnDevice: async (...args) => (log.push(['can', ...args]), true),
    start: (...args) => log.push(['start', ...args]),
    stop: (...args) => log.push(['stop', ...args]),
    abort: (...args) => log.push(['abort', ...args]),
    releaseAudioSession: (...args) => log.push(['release', ...args]),
    addListener(event, handler) {
      assert.equal(event, 'onTabirateOnDeviceSpeech');
      listeners.add(handler);
      return { remove: () => listeners.delete(handler) };
    },
  };
};
const emit = (event) => [...listeners].forEach((l) => l(event));
const { OnDeviceSpeech, canRecognizeOnDevice } = await import(new URL('index.ts', HOME).href);
const OPTIONS = { lang: 'ja-JP', requiresOnDeviceRecognition: true, interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1 };

test('JS の口：native の無い Build でも読み込みは成功し、使った時に失敗する（読み込みで投げると Metro が致命的なエラーにする）', async () => {
  const missing = await import(new URL('index.ts?missing', HOME).href);
  await assert.rejects(missing.canRecognizeOnDevice('ja-JP'), /not in this build/);
  assert.throws(() => missing.OnDeviceSpeech.start(OPTIONS), /not in this build/);
});

test('JS の口：native へ渡すのは番号と locale だけ・番号は始めるたびに変わる・止める口は今の番号', async () => {
  log.length = 0;
  assert.equal(await canRecognizeOnDevice('id-ID'), true);
  OnDeviceSpeech.start(OPTIONS);
  OnDeviceSpeech.stop();
  OnDeviceSpeech.start({ ...OPTIONS, lang: 'en-US' });
  OnDeviceSpeech.abort();
  OnDeviceSpeech.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
  const first = log[1][1];
  assert.deepEqual(log, [['can', 'id-ID'], ['start', first, 'ja-JP'], ['stop', first], ['start', first + 1, 'en-US'], ['abort', first + 1], ['release']]);
});

test('JS の口：通知を入口の形に直す・前の番号の遅れた通知は渡さない・外した後は届かない', () => {
  log.length = 0;
  const seen = [];
  const subs = ['result', 'error', 'end'].map((name) => OnDeviceSpeech.addListener(name, (event) => seen.push([name, event])));
  OnDeviceSpeech.start(OPTIONS);
  const id = log[0][1];
  emit({ session: id, type: 'result', transcript: '駅', isFinal: false });
  emit({ session: id, type: 'error', error: 'no-speech', detail: 'x 1' });
  emit({ session: id, type: 'end' });
  assert.deepEqual(seen, [['result', { isFinal: false, results: [{ transcript: '駅' }] }], ['error', { error: 'no-speech' }], ['end', null]]);

  seen.length = 0;
  OnDeviceSpeech.start(OPTIONS);
  emit({ session: id, type: 'result', transcript: '古い', isFinal: true });
  emit({ session: id, type: 'end' });
  assert.deepEqual(seen, [], '前の認識の遅れた end が、新しい認識を閉じない');
  emit({ session: id + 1, type: 'end' });
  assert.deepEqual(seen, [['end', null]]);

  subs.forEach((s) => s.remove());
  emit({ session: id + 1, type: 'end' });
  assert.equal(seen.length, 1);
  assert.equal(listeners.size, 0);
});
