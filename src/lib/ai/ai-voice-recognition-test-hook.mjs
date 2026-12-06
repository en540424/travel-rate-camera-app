// テスト専用：`ai-voice-recognition.ts`（端末内の認識の入口）を `node --test` で読むための差し替え（Node の解決・読み込みフック）。
// 1. `react-native`（`Platform.OS`）と `expo-speech-recognition`（native）を、`globalThis` の値を読む偽の部品に替える（本物の native・マイク・通信は使わない）。
// 2. 読み込む URL に `?probe=delegate` が付いた時だけ、`onDeviceLocaleProbe`（A2 の差し込み口。実際のファイルでは `null`＝確認できない）の宣言を、
//    `globalThis.__px04aProbeImpl` へ渡す関数に替える（`any-pair-build-test-hook.mjs` と同じ方式。実際のファイルは変えない）。**付けない URL は、実際のファイルのまま（`null`）**。
// `ts-resolve-hook.mjs` の後に register する（後から register した物が先に呼ばれる）。`ai-voice-recognition.test.mjs` だけが使う。
const STUBS = {
  'react-native': 'export const Platform = { get OS() { return globalThis.__px04aPlatformOS; } };',
  'expo-speech-recognition': [
    'const n = () => globalThis.__px04aNative;',
    'export const ExpoSpeechRecognitionModule = {',
    '  start: (options) => n().start(options),',
    '  stop: () => n().stop(),',
    '  abort: () => n().abort(),',
    '  addListener: (name, handler) => n().addListener(name, handler),',
    '  setAudioSessionActiveIOS: (value, options) => n().setAudioSessionActiveIOS(value, options),',
    '};',
  ].join('\n'),
};

const FROM = 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = null;';
const TO = 'export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = (locale: string) => globalThis.__px04aProbeImpl(locale);';

export async function resolve(specifier, context, next) {
  const code = STUBS[specifier];
  if (code !== undefined) return { url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true };
  return next(specifier, context);
}

export async function load(url, context, next) {
  const result = await next(url, context);
  const parsed = new URL(url);
  if (!parsed.pathname.endsWith('/src/lib/ai/ai-voice-recognition.ts') || parsed.searchParams.get('probe') !== 'delegate') return result;
  const text = String(result.source);
  if (text.split(FROM).length !== 2) throw new Error('onDeviceLocaleProbe declaration not found exactly once: the probe swap does not apply');
  return { ...result, source: text.replace(FROM, () => TO) };
}
