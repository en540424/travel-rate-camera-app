// 試験の部品（試験は持たない。為替の静的な検査が製品のコードと見ないよう、名前を `.test.mjs` にしている）：画面（ai-translate.tsx）・会話の節・hook を React Compiler を通して読み、端末の部品を偽の物に差し替える。偽の部品の状態は `globalThis.__hook`
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const G = 'globalThis.__hook';
const REACT = new URL('../../../node_modules/react/index.js', import.meta.url).href;
const SRC = new URL('../../', import.meta.url).href;
const comp = (n) => `export const ${n} = Object.assign((p) => (typeof p.children === 'function' ? null : (p.children ?? null)), { displayName: '${n}' });`;
const STUBS = {
  'expo-router': `import React from ${JSON.stringify(REACT)}; export const router = { push: (p) => ${G}.log.push('push ' + p) }; export const Redirect = () => null; export const useFocusEffect = (cb) => { const focused = React.useContext(${G}.Focus); React.useEffect(() => (focused ? cb() : undefined), [cb, focused]); };`,
  'react-native': `export const AppState = { get currentState() { return ${G}.app; }, addEventListener: (_t, fn) => { ${G}.appSubs.add(fn); return { remove: () => ${G}.appSubs.delete(fn) }; } }; export const Platform = { OS: 'ios' }; export const Alert = { alert: () => {} }; export const Linking = { openSettings: async () => { ${G}.log.push('settings'); } }; export const Keyboard = { dismiss() {} }; export const StyleSheet = { create: (x) => x }; ${['ScrollView', 'View', 'Pressable', 'Text'].map(comp).join(' ')}`,
  '@/components/proplus/proplus-ui': `${['AccessNotice', 'Chip', 'Notice'].map(comp).join(' ')} export const pp = new Proxy({}, { get: (_t, k) => String(k) }); export const ProPlusError = Object.assign((p) => p.children ?? null, { displayName: 'ThemedText' });`,
  '@/components/themed-text': comp('ThemedText'),
  '@/components/ui/FormInput': comp('FormInput'),
  '@/components/ui/KeyboardDoneBar': comp('KeyboardDoneBar'),
  '@/components/ui/GhostButton': comp('GhostButton'),
  '@/components/ui/PrimaryButton': comp('PrimaryButton'),
  '@/components/ui/SecondaryButton': comp('SecondaryButton'),
  '@/components/ui/SectionCard': comp('SectionCard'),
  '@/config/external-links': "export const EXTERNAL_LINKS = { contact: 'x' };",
  '@/hooks/use-translation-target': `export const useTranslationTarget = () => ({ environment: { osSupported: true } });`,
  '@/hooks/use-proplus': `import React from ${JSON.stringify(REACT)}; export const useRightsState = () => 'settled'; export const useProPlusAccess = () => React.useSyncExternalStore((f) => { ${G}.accessSubs.add(f); return () => ${G}.accessSubs.delete(f); }, () => ${G}.access); export const useProPlusFeatures = () => ({ hasVoice: true, features: [{ key: 'aiText' }] });`,
  '@/hooks/use-announce': "export const Announce = Object.assign(() => null, { displayName: 'Announce' });",
  '@/i18n': `export const useT = () => ${G}.t; export const getT = () => ${G}.t; export const useAppLanguage = () => 'ja';`,
  '@/lib/ai/ai-consent': `export const hasAiConsent = async () => ${G}.consent; export const saveAiConsent = async () => true;`,
  '@/lib/ai/ai-gateway-client': `export const getAiGateway = () => ${G}.gateway;`,
  '@/lib/proplus/device-services': 'export const openExternalUrl = async () => {};',
  '@/lib/proplus/proplus-store-core': "let n = 0; export const newLocalId = () => 'id-' + (++n);",
  '@/lib/ai/ai-voice-recognition': `export const abortStrictRecognition = async () => {}; export const checkStrictRecognitionAvailability = async (l) => ${G}.check(l); export const startStrictRecognition = async (l, cb) => { ${G}.log.push('mic ' + l); ${G}.mic = cb; return { ok: true, locale: l }; }; export const stopStrictRecognition = async () => { ${G}.log.push('mic-stop'); ${G}.mic?.onEnd(); };`,
  '@/lib/speech-synthesis-service': "export const getSpeechSynthesisEnvironment = async () => ({ available: false, voices: [] }); export const speakText = async () => 'failed'; export const stopSpeaking = async () => {};",
  '@/lib/tts-voice-preferences': 'export const getVoicePreferences = async () => ({});',
  'expo-speech-recognition': 'export const ExpoSpeechRecognitionModule = { requestMicrophonePermissionsAsync: async () => ({ granted: globalThis.__hook.micGranted !== false }), getSpeechRecognizerPermissionsAsync: async () => ({ granted: true }), requestSpeechRecognizerPermissionsAsync: async () => ({ granted: true }) };',
};
const COMPILED = ['app/proplus/ai-translate.tsx', 'components/proplus/conversation-panel.tsx', 'hooks/use-conversation-session.ts'];

export async function resolve(specifier, context, next) {
  if (STUBS[specifier] && String(context.parentURL).startsWith(SRC)) return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
  if (specifier === 'react' || specifier === 'react/jsx-runtime' || specifier === 'react/compiler-runtime') return next(specifier, { ...context, parentURL: import.meta.url });
  return next(specifier, context);
}

export async function load(url, context, next) {
  const bare = url.split('?')[0];
  if (!COMPILED.some((f) => bare === SRC + f)) return next(url, context);
  const filename = fileURLToPath(bare);
  const out = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename, babelrc: false, configFile: false, sourceMaps: false,
    parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [
      [require.resolve('babel-plugin-react-compiler'), { panicThreshold: 'none', target: '19' }],
      [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }],
      [require.resolve('@babel/plugin-transform-typescript'), { isTSX: true, allExtensions: true }],
    ],
  });
  return { format: 'module', source: out.code, shortCircuit: true };
}
