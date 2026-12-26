// テスト専用：`use-conversation-session.ts` を `node --test` で描くための差し替え（Node の解決フック）。端末の部品は `globalThis.__hook` へ記録するだけの偽物。
// 対象は src/ の中からの読み込みだけ。
const G = 'globalThis.__hook';
const REACT = new URL('../../../node_modules/react/index.js', import.meta.url).href;
const SRC = new URL('../../', import.meta.url).href;
const STUBS = {
  'expo-router': `import React from ${JSON.stringify(REACT)}; export const useFocusEffect = (cb) => { const focused = React.useContext(${G}.Focus); React.useEffect(() => (focused ? cb() : undefined), [cb, focused]); };`,
  'react-native': `export const AppState = { get currentState() { return ${G}.app; }, addEventListener: (_t, fn) => { ${G}.appSubs.add(fn); return { remove: () => ${G}.appSubs.delete(fn) }; } }; export const Platform = { OS: 'ios' };`,
  '@/lib/ai/ai-consent': `export const hasAiConsent = async () => ${G}.consent;`,
  '@/lib/ai/ai-voice-recognition': `export const abortStrictRecognition = async () => { ${G}.log.push('abort'); }; export const checkStrictRecognitionAvailability = async (l) => ${G}.check ? ${G}.check(l) : ({ ok: true, locale: l, options: {} }); export const startStrictRecognition = async (l, cb) => { ${G}.log.push('mic ' + l); ${G}.mic = cb; return { ok: true, locale: l }; }; export const stopStrictRecognition = async () => { ${G}.log.push('mic-stop'); ${G}.mic?.onEnd(); };`,
  '@/lib/speech-synthesis-service': `export const getSpeechSynthesisEnvironment = async () => ({ available: true, voices: [{ identifier: 'v', name: 'v', language: 'en-US', quality: 'Default' }] }); export const speakText = async (p) => { ${G}.log.push('speak ' + p.language); return 'started'; }; export const stopSpeaking = async () => { ${G}.log.push('speech-stop'); };`,
  '@/lib/tts-voice-preferences': 'export const getVoicePreferences = async () => ({});',
  'expo-speech-recognition': `const ask = (name) => async () => { ${G}.asked?.push(name); await ${G}.hold?.[name]; if (${G}.perm?.[name] === 'throw') throw new Error('x'); return { granted: ${G}.perm?.[name] ?? true }; }; export const ExpoSpeechRecognitionModule = { requestMicrophonePermissionsAsync: ask('mic'), getSpeechRecognizerPermissionsAsync: ask('speechState'), requestSpeechRecognizerPermissionsAsync: ask('speech') };`,
};

export async function resolve(specifier, context, next) {
  if (STUBS[specifier] && String(context.parentURL).startsWith(SRC)) return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
  return next(specifier, context);
}
