/**
 * 翻訳のタブの配色（`design/app-colors-design-2026-12.md`）：本物の画面・`TripTag`・`ColorIcon`・tokens を描く。端末の口と service は代役。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { afterEach, test } from 'node:test';

import { h, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const [textCore, speechLocales, languageNames] = await Promise.all(
  ['../lib/text-translation-core.ts', '../config/speech-locales.ts', '../config/translation-language-names.ts'].map((path) => import(path)),
);
const tokens = load('theme/tokens.ts');
const tripColors = load('config/trip-colors.ts');
const store = load('stores/trip-store.ts');
const { color, featureColor, translationColor, tripPalette } = tokens;
const WHITE = '#FFFFFF';
const strong = featureColor.translation.strong;
const soft = featureColor.translation.soft;

const drawn = [];
const buttons = {};
const world = { trip: null, translated: '', voices: [], speaking: null };
const record = (kind) =>
  function Recorded(props) {
    drawn.push({ kind, props });
    const children = typeof props.children === 'function' ? props.children({ pressed: false }) : props.children;
    return h(kind, null, children);
  };
const all = (kind) => drawn.filter((d) => d.kind === kind).map((d) => d.props);
const flat = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : typeof style === 'function' ? flat(style({ pressed: false })) : style || {};
const empty = () => null;
const i18n = { useT: () => (key, params) => (params ? `${key}:${Object.values(params).join(',')}` : key) };
const reactNative = {
  ActivityIndicator: record('spinner'), Alert: {}, Platform: { OS: 'ios' }, StyleSheet: { create: (s) => s },
  View: record('view'), Pressable: record('pressable'), ScrollView: record('scroll'), TextInput: record('input'),
};
const shared = {
  'react-native': reactNative,
  'expo-symbols': { SymbolView: record('symbol') },
  '@/components/themed-text': { ThemedText: record('text') },
  '@/i18n': i18n,
  '@/theme/tokens': tokens,
  '@/config/trip-colors': tripColors,
  '@/stores/trip-store': store,
};
const screenState = { screen: { decided: true, target: { language: 'ja' }, plan: null }, environment: { osSupported: true, supportedLanguages: ['en', 'ja'] }, reloadSupportedLanguages() {}, localLanguage: null, chooseLocalLanguage() {} };
const Screen = load('app/(tabs)/translation.tsx', {
  ...shared,
  'expo-image-picker': {},
  'expo-router': { router: { push() {}, setParams() {} }, useFocusEffect: (run) => React.useEffect(run, [run]), useLocalSearchParams: () => ({}) },
  'react-native-safe-area-context': { SafeAreaView: record('safe'), useSafeAreaInsets: () => ({ top: 0 }) },
  '@/components/live-text/LiveTextScanner': { isLiveTextPlatformSupported: true },
  '@/components/live-text/LiveTranslationCamera': { LiveTranslationCamera: empty },
  '@/components/live-text/LocalLanguageRow': { LocalLanguageRow: empty },
  '@/components/live-text/PhotoTranslationPanel': { PhotoTranslationPanel: empty },
  '@/components/live-text/PhotoZoomViewer': { PhotoZoomViewer: empty },
  '@/components/translation-host': { isTranslationPlatformSupported: true, TranslationHost: empty },
  '@/components/ui': {
    EmptyState: ({ title }) => h('v', null, title), ErrorMessage: empty, GhostButton: empty, SectionCard: record('section'), Toast: empty,
    PrimaryButton: (props) => ((buttons[props.title] = props), h('primary', null, props.title)),
  },
  '@/components/domain/VoiceSelectSheet': { VoiceSelectSheet: empty },
  '@/components/domain/AiTranslateEntry': { AiTranslateEntry: empty },
  '@/components/domain/ColorIcon': load('components/domain/ColorIcon.tsx', shared),
  '@/components/domain/TripTag': load('components/domain/TripTag.tsx', shared),
  '@/hooks/use-announce': { Announce: empty },
  '@/lib/open-app-settings': {},
  '@/lib/photo-translation-core': { canRetryPhotoTranslation: () => false },
  '@/config/speech-locales': speechLocales,
  '@/config/translation-language-names': languageNames,
  '@/hooks/use-photo-translation': { usePhotoTranslation: () => ({ state: { phase: 'idle' } }) },
  '@/hooks/use-screen-translation': { useScreenTranslation: () => screenState },
  '@/lib/translation-notice-core': { noticeText: () => '', tabFallbackNotice: () => null },
  '@/lib/translation-plan-core': { resolveTabInitialLanguages: () => ({ source: 'en', target: 'ja' }), tabEnvironmentView: (environment) => environment },
  '@/utils/conversion-display-core': { planConversionDisplay: () => null, shownConversion: () => null },
  '@/lib/photo-zoom-core': { openPhotoViewerUri: () => null, shouldReopenPhotoViewer: () => false },
  '@/hooks/use-trips': { useTrips: () => ({ activeTrip: world.trip }) },
  '@/lib/speech-recognition-service': {
    abortRecognition: async () => {}, stopRecognition: async () => {},
    getSpeechRecognitionEnvironment: async () => ({ available: false, supportedLocales: [], supportsOnDevice: false }),
  },
  '@/lib/speech-synthesis-service': {
    getSpeechSynthesisEnvironment: async () => ({ voices: world.voices }),
    speakText: async (_request, callbacks) => (callbacks.onStart(), 'started'),
    stopSpeaking: async () => {},
  },
  '@/lib/text-translation-core': textCore,
  '@/lib/text-translation-service': { translateFreeText: async ({ generation }) => ({ generation, status: 'done', translatedText: world.translated }) },
  '@/lib/tts-voice-preferences': { getVoicePreferences: async () => ({}), setVoicePreference: async () => {} },
  '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
}).default;

const VOICES = [{ identifier: 'ja', language: 'ja-JP', name: 'Kyoko', quality: 'Default' }];
let view;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  drawn.length = 0;
  Object.assign(world, { trip: null, translated: '', voices: [] });
});
async function draw(state = {}) {
  await view?.unmount();
  Object.assign(world, state);
  drawn.length = 0;
  view = await render(h(Screen));
  return view;
}
/** 描き直した分だけを残して、操作する */
const act = (run) => (drawn.splice(0, drawn.length), view.act(run));
async function translated(text, state = {}) {
  await draw({ voices: VOICES, ...state, translated: text });
  await view.act(() => all('input').at(-1).onChangeText('hello'));
  await act(() => buttons['translation.translate'].onPress());
}
const word = (w) => all('text').findLast((p) => [p.children].flat().join('') === w);
const styleOf = (w) => flat(word(w).style);
const press = (label) => all('pressable').findLast((p) => p.accessibilityLabel === label);
const trip = (extra) => ({ id: 1, name: '台北', base_currency: 'TWD', ...extra });
const badge = 'translation.tripBadge:台北,TWD';

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

test('題の行：翻訳の色の四角と、旅行の色の札（旅行名と通貨）が 1 つ。6 色と予備', async () => {
  for (const [row, id] of [...tripColors.TRIP_COLOR_IDS.map((id) => [trip({ color: id }), id]), [trip({ id: 2, color: null }), 'sunset']]) {
    await draw({ trip: row });
    equal(view.text().split(badge).length - 1, 1, '旅行の札は 1 つ');
    equal(styleOf(badge).color, WHITE);
    ok(all('view').some((p) => flat(p.style).backgroundColor === tripPalette[id].base), id);
    ok(all('view').some((p) => flat(p.style).backgroundColor === strong && flat(p.style).width === 32));
  }
});

test('旅行が無い時：札を出さない。題の四角は出る', async () => {
  await draw();
  ok(!view.text().includes('translation.tripBadge'));
  ok(all('view').some((p) => flat(p.style).backgroundColor === strong && flat(p.style).width === 32));
});

test('言語の欄：翻訳先だけ淡い地と枠。入れ替えは淡い地に濃いアイコンで 44pt', async () => {
  await draw();
  const cards = all('pressable').map((p) => flat(p.style)).filter((s) => s.flex === 1 && s.borderWidth === 1).slice(-2);
  deepEqual(cards.map((s) => [s.backgroundColor, s.borderColor]), [[color.card, color.line], [soft, translationColor.border]]);
  equal(styleOf('translation.lang.target').color, featureColor.translation.onSoft);
  const swap = flat(press('translation.lang.swap').style);
  deepEqual([swap.backgroundColor, swap.width, swap.height], [soft, 44, 44]);
  equal(all('symbol').find((p) => p.name.ios === 'arrow.left.arrow.right').tintColor, strong);
});

test('訳文のカード：淡い地と枠。訳文は濃い藍で大きく、長い文は一段小さく', async () => {
  await translated('こんにちは');
  ok(all('view').some((p) => flat(p.style).backgroundColor === soft && flat(p.style).borderColor === translationColor.border && flat(p.style).minHeight === 140));
  equal(styleOf('translation.result.label').color, featureColor.translation.onSoft);
  const short = styleOf('こんにちは');
  deepEqual([short.color, short.fontSize, short.lineHeight, short.fontWeight], [translationColor.ink, 22, 31, '600']);
  await translated('あ'.repeat(121));
  const long = styleOf('あ'.repeat(121));
  deepEqual([long.color, long.fontSize, long.lineHeight], [translationColor.ink, 18, 28]);
});

test('訳文が無い時の文は、淡い地の上で 4.5:1 以上', async () => {
  await draw();
  const style = styleOf('translation.result.placeholder');
  ok(ratio(style.color, soft) >= 4.5);
  ok(ratio(color.body, soft) >= 4.5);
  equal(style.opacity, undefined);
});

test('読み上げは翻訳の色に白、読み上げ中は濃い藍。コピーと声の設定は白地。「翻訳する」は緑のボタンのまま', async () => {
  await translated('こんにちは');
  const speak = () => flat(press('translation.speak.startLabel').style);
  deepEqual([speak().backgroundColor, speak().borderColor], [strong, strong]);
  ok(speak().minHeight >= 44);
  equal(styleOf('translation.speak.label').color, WHITE);
  const copy = all('pressable').findLast((p) => !p.accessibilityLabel && flat(p.style).flexDirection === 'row' && flat(p.style).minHeight === 44);
  equal(flat(copy.style).backgroundColor, color.card);
  deepEqual([styleOf('translation.copy').color, flat(press('translation.voiceSettings').style).backgroundColor], [color.primaryDark, color.card]);
  ok(buttons['translation.translate']);
  const { onPress } = press('translation.speak.startLabel');
  await act(() => onPress());
  equal(flat(press('translation.speak.stopLabel').style).backgroundColor, translationColor.ink);
  equal(styleOf('translation.stop').color, WHITE);
});

test('読み上げできない言語の声だけの時：無効の見た目（白地と薄い文字）', async () => {
  await translated('こんにちは', { voices: [{ identifier: 'en', language: 'en-US', name: 'S', quality: 'Default' }] });
  const speak = press('translation.speak.startLabel');
  deepEqual([speak.disabled, flat(speak.style).backgroundColor, styleOf('translation.speak.label').color], [true, color.card, color.faint2]);
});
