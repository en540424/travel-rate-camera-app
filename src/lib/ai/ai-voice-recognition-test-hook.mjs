// テスト専用：`ai-voice-recognition.ts`（端末内の認識の入口）を `node --test` で読むための差し替え（Node の解決・読み込みフック）。
// 1. `react-native`（`Platform.OS`）と `modules/on-device-speech`（native の口）を、`globalThis` の値を読む偽の部品に替える（本物の native・マイク・通信は使わない）。
//    読み込む URL に `native=missing` が付いた入口だけは、その読み込みが失敗する（native を持たない Build の再現）。
// 2. 入口の `recognitionClock`（待ち時間の時計。実際のファイルでは実際の `setTimeout`）の宣言を、`globalThis.__px04aClock` を呼び出しの時に読む偽の時計へ替える
//    （入口の読み込み**すべて**で。時間を進める試験のため）。
// 3. 読み込む URL に `?probe=delegate` が付いた時だけ、`onDeviceLocaleProbe`（A2 の差し込み口）の宣言を、
//    `globalThis.__px04aProbeImpl` へ渡す関数に替える（`any-pair-build-test-hook.mjs` と同じ方式。実際のファイルは変えない）。付けない URL は、実際のファイルのまま（偽の native の `canRecognizeOnDevice` に聞く）。
// どの差し替えも、元の宣言の行が**ちょうど1回**ある時だけ当てる（無い・複数なら投げる＝入口を書き換えたのに試験が古いまま通る、を防ぐ）。
// `ts-resolve-hook.mjs` の後に register する（後から register した物が先に呼ばれる）。`ai-voice-recognition.test.mjs` だけが使う。
const NATIVE = '../../../modules/on-device-speech';
const STUBS = {
  'react-native': 'export const Platform = { get OS() { return globalThis.__px04aPlatformOS; } };',
  [NATIVE]: [
    'const n = () => globalThis.__px04aNative;',
    'export const canRecognizeOnDevice = (locale) => n().canRecognizeOnDevice(locale);',
    'export const OnDeviceSpeech = {',
    '  start: (options) => n().start(options),',
    '  stop: () => n().stop(),',
    '  abort: () => n().abort(),',
    '  addListener: (name, handler) => n().addListener(name, handler),',
    '  setAudioSessionActiveIOS: (value, options) => n().setAudioSessionActiveIOS(value, options),',
    '};',
  ].join('\n'),
};
/** native を持たない Build の再現：読み込みの評価で投げる（入口の `import(…).catch(() => null)` が `null` になる） */
const MISSING_NATIVE = "throw new Error('on-device speech is not installed in this build');";

const PROBE_FROM = 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = probeOnDeviceLocale;';
const PROBE_TO = 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = (locale: string) => globalThis.__px04aProbeImpl(locale);';

const CLOCK_FROM = 'const recognitionClock: StrictClock = SYSTEM_STRICT_CLOCK;';
const CLOCK_TO =
  'const recognitionClock: StrictClock = { setTimeout: (callback: () => void, ms: number) => globalThis.__px04aClock.setTimeout(callback, ms), clearTimeout: (handle: unknown) => globalThis.__px04aClock.clearTimeout(handle) };';

const ENTRY_PATH = '/src/lib/ai/ai-voice-recognition.ts';

function replaceOnce(text, from, to, what) {
  if (text.split(from).length !== 2) throw new Error(`${what} declaration not found exactly once: the test swap does not apply`);
  return text.replace(from, () => to);
}

export async function resolve(specifier, context, next) {
  let code = STUBS[specifier];
  if (code !== undefined) {
    if (specifier === NATIVE && typeof context.parentURL === 'string' && context.parentURL.includes('native=missing')) code = MISSING_NATIVE;
    return { url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true };
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  const result = await next(url, context);
  const parsed = new URL(url);
  if (!parsed.pathname.endsWith(ENTRY_PATH)) return result;
  let text = String(result.source);
  text = replaceOnce(text, CLOCK_FROM, CLOCK_TO, 'recognitionClock');
  if (parsed.searchParams.get('probe') === 'delegate') text = replaceOnce(text, PROBE_FROM, PROBE_TO, 'onDeviceLocaleProbe');
  return { ...result, source: text };
}
