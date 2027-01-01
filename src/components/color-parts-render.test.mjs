/**
 * アプリ全体の配色の共通の部品（`ColorIcon`・`TripTag`・`CategoryTile`・`CategoryBadge`・`StatusBadge`・`TripColorField`）を、
 * 本物のソースと本物の辞書で描く。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { afterEach, test } from 'node:test';

import { h, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { translate } = await import('../i18n/i18n-core.ts');

const language = { current: 'ja' };
const fontScale = { current: 1 };
/** 描いた部品の属性を、種類ごとに順に残す */
const drawn = [];
const record = (kind) =>
  function Recorded(props) {
    drawn.push({ kind, props });
    const children = typeof props.children === 'function' ? props.children({ pressed: false }) : props.children;
    return h(kind, null, children);
  };
const all = (kind) => drawn.filter((d) => d.kind === kind).map((d) => d.props);
const flat = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : typeof style === 'function' ? flat(style({ pressed: false })) : (style || {});

const reactNative = {
  StyleSheet: { create: (s) => s },
  View: record('view'),
  Pressable: record('pressable'),
  useWindowDimensions: () => ({ width: 320, height: 640, fontScale: fontScale.current }),
};
const tokens = load('theme/tokens.ts');
const categories = load('config/categories.ts');
const tripColors = load('config/trip-colors.ts');
const store = load('stores/trip-store.ts');
const i18n = { useT: () => (key, params) => translate(DICTIONARIES, language.current, key, params) };
const stubs = {
  'react-native': reactNative,
  'expo-symbols': { SymbolView: record('symbol') },
  '@/components/themed-text': { ThemedText: record('text') },
  '@/i18n': i18n,
  '@/theme/tokens': tokens,
  '@/config/categories': categories,
  '@/config/trip-colors': tripColors,
  '@/stores/trip-store': store,
};
const icons = load('components/domain/category-icons.ts');
const { ColorIcon } = load('components/domain/ColorIcon.tsx', stubs);
const { TripTag } = load('components/domain/TripTag.tsx', stubs);
const { CategoryTile } = load('components/domain/CategoryTile.tsx', { ...stubs, '@/components/domain/category-icons': icons });
const badge = load('components/domain/CategoryBadge.tsx', { ...stubs, '@/components/domain/category-icons': icons });
const { CategoryBadge } = badge;
const { StatusBadge } = load('components/domain/StatusBadge.tsx', { ...stubs, '@/components/domain/CategoryBadge': badge });
const { TripColorField } = load('components/domain/TripColorField.tsx', stubs);
const featureIcons = load('components/domain/feature-icons.ts');
const { FeatureBand, FeatureCard, FeatureTile } = load('components/domain/FeatureHead.tsx', {
  ...stubs, '@/components/domain/ColorIcon': { ColorIcon }, '@/components/domain/feature-icons': featureIcons,
});
const { CategorySelector } = load('components/domain/CategorySelector.tsx', stubs);

const { tripPalette, categoryColor, color, featureColor } = tokens;
let view;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  drawn.length = 0;
  language.current = 'ja';
  fontScale.current = 1;
  store.useTripStore.setState({ activeTrip: null });
});
async function draw(element) {
  await view?.unmount();
  drawn.length = 0;
  view = await render(element);
  return view;
}
const hidden = (props) => props.accessibilityElementsHidden === true && props.importantForAccessibility === 'no-hide-descendants';

test('ColorIcon：色の地に白いアイコン。角は大きさに比例し、読み上げない', async () => {
  const name = { ios: 'gift', android: 'redeem', web: 'redeem' };
  await draw(h(ColorIcon, { name, background: '#123456' }));
  const [box] = all('view');
  ok(hidden(box));
  deepEqual([flat(box.style).width, flat(box.style).height, flat(box.style).borderRadius, flat(box.style).backgroundColor], [30, 30, 8, '#123456']);
  deepEqual([all('symbol')[0].name, all('symbol')[0].tintColor], [name, color.card]);
  await draw(h(ColorIcon, { name, background: '#123456', size: 60, tint: '#000000' }));
  deepEqual([flat(all('view')[0].style).borderRadius, all('symbol')[0].tintColor], [16, '#000000']);
});

test('TripTag：store の旅行の色の地に白い文字。読み上げは「現在の旅行 名前」', async () => {
  store.useTripStore.setState({ activeTrip: { id: 1, name: '台北', color: 'sakura' } });
  await draw(h(TripTag));
  equal(view.text(), '台北');
  const [tag] = all('view');
  deepEqual([tag.accessible, tag.accessibilityLabel], [true, '現在の旅行 台北']);
  deepEqual([flat(tag.style).backgroundColor, flat(tag.style).maxWidth, flat(tag.style).flexShrink], [tripPalette.sakura.base, 160, 1]);
  deepEqual([all('text')[0].numberOfLines, flat(all('text')[0].style).color], [1, '#FFFFFF']);
  equal(tag.onPress, undefined);
});

test('TripTag：props の旅行が store より先。色の無い行は id の色。幅は変えられる', async () => {
  store.useTripStore.setState({ activeTrip: { id: 1, name: '台北', color: 'sakura' } });
  language.current = 'en';
  await draw(h(TripTag, { trip: { id: 2, name: 'Paris', color: null }, maxWidth: 90 }));
  equal(view.text(), 'Paris');
  const [tag] = all('view');
  equal(tag.accessibilityLabel, `${DICTIONARIES.en['settings.currentTrip.label']} Paris`);
  deepEqual([flat(tag.style).backgroundColor, flat(tag.style).maxWidth], [tripPalette.sunset.base, 90]);
});

test('TripTag：wrap の時だけ、長い名前を省略せずに折り返す', async () => {
  const trip = { id: 2, name: 'Un nombre de viaje larguísimo que no cabe en una sola línea', color: 'sea' };
  for (const [wrap, lines, radius] of [[false, 1, tokens.radius.pill], [true, undefined, tokens.radius.chip]]) {
    await draw(h(TripTag, { trip, wrap }));
    deepEqual([all('text')[0].numberOfLines, flat(all('view')[0].style).borderRadius], [lines, radius]);
  }
});

test('TripTag：旅行が無ければ何も描かない（null を渡した時も）', async () => {
  await draw(h(TripTag));
  deepEqual([view.text(), drawn.length], ['', 0]);
  store.useTripStore.setState({ activeTrip: { id: 1, name: '台北' } });
  await draw(h(TripTag, { trip: null }));
  deepEqual([view.text(), drawn.length], ['', 0]);
});

test('CategoryTile：カテゴリーの淡い地と濃いアイコン。知らない値・未設定は未分類。読み上げない', async () => {
  for (const [value, id] of [...categories.CATEGORIES.map((c) => [c.id, c.id]), ['zzz', 'none'], [null, 'none'], [undefined, 'none']]) {
    await draw(h(CategoryTile, { category: value }));
    const [tile] = all('view');
    ok(hidden(tile));
    deepEqual([flat(tile.style).width, flat(tile.style).backgroundColor], [48, categoryColor[id].soft], String(value));
    deepEqual([all('symbol')[0].name, all('symbol')[0].tintColor], [icons.CATEGORY_ICONS[id], categoryColor[id].strong], String(value));
  }
});

test('CategoryBadge：名前を出し、知らない値は「未分類」', async () => {
  for (const [value, id, word] of [['food', 'food', '食事'], ['souvenir', 'souvenir', 'お土産'], ['zzz', 'none', '未分類'], [null, 'none', '未分類']]) {
    await draw(h(CategoryBadge, { category: value }));
    equal(view.text(), word);
    deepEqual([flat(all('view')[0].style).backgroundColor, flat(all('text')[0].style).color], [categoryColor[id].soft, categoryColor[id].onSoft]);
    equal(all('symbol').length, 0);
    await draw(h(CategoryBadge, { category: value, withIcon: true }));
    equal(view.text(), word);
    deepEqual(all('symbol').map((s) => [s.name, s.tintColor]), [[icons.CATEGORY_ICONS[id], categoryColor[id].onSoft]]);
    equal(all('view').filter(hidden).length, 1, 'アイコンは読み上げない');
  }
});

test('StatusBadge：候補は琥珀、購入済みは緑。文は辞書の状態の語', async () => {
  for (const [purchased, word, bg, fg] of [
    [false, '候補', color.candidateSoft, color.candidateTextOnSoft],
    [true, '購入済み', color.primarySoft, color.purchasedText],
  ]) {
    await draw(h(StatusBadge, { purchased }));
    equal(view.text(), word);
    deepEqual([flat(all('view')[0].style).backgroundColor, flat(all('text')[0].style).color], [bg, fg]);
    deepEqual([flat(all('text')[0].style).fontSize, flat(all('text')[0].style).fontWeight], [11, '700']);
  }
});

test('TripColorField：13 言語とも、見出しと 6 色の名前。選んだ色だけ checked・チェック・太字', async () => {
  for (const lang of Object.keys(DICTIONARIES)) {
    language.current = lang;
    await draw(h(TripColorField, { value: 'forest', onChange: () => {} }));
    const names = tripColors.TRIP_COLOR_IDS.map((id) => DICTIONARIES[lang][`trip.color.${id}`]);
    deepEqual(all('text').map((p) => p.children), [DICTIONARIES[lang]['trip.color.label'], ...names], lang);
    const options = all('pressable');
    deepEqual(options.map((p) => p.accessibilityLabel), names, lang);
    deepEqual(options.map((p) => p.accessibilityRole), Array(6).fill('radio'));
    deepEqual(options.map((p) => p.accessibilityState.checked), tripColors.TRIP_COLOR_IDS.map((id) => id === 'forest'));
    deepEqual(all('symbol').map((p) => p.name.ios), ['checkmark']);
    deepEqual(all('text').slice(1).map((p) => flat(p.style).fontWeight), tripColors.TRIP_COLOR_IDS.map((id) => (id === 'forest' ? '800' : '500')));
    ok(options.every((p) => flat(p.style).minHeight >= 44));
  }
  equal(Object.keys(DICTIONARIES).length, 13);
  ok(all('view').some((p) => p.accessibilityRole === 'radiogroup' && !p.accessible));
  const painted = all('view').map((p) => flat(p.style).backgroundColor).filter(Boolean);
  deepEqual(painted, tripColors.TRIP_COLOR_IDS.map((id) => tripPalette[id].base));
});

test('TripColorField：押すと id が渡る。disabled は押せない', async () => {
  const picked = [];
  await draw(h(TripColorField, { value: 'sea', onChange: (id) => picked.push(id) }));
  await view.act(() => all('pressable').forEach((p) => p.onPress()));
  deepEqual(picked, [...tripColors.TRIP_COLOR_IDS]);
  await draw(h(TripColorField, { value: 'sea', onChange: () => {}, disabled: true }));
  ok(all('pressable').every((p) => p.disabled === true && p.accessibilityState.disabled === true));
});

test('TripColorField：ふつうは 3 列。文字が大きい時は 2 列で、名前の行数を絞らない', async () => {
  const rows = () => all('view').filter((p) => flat(p.style).flexDirection === 'row').map((p) => React.Children.count(p.children));
  await draw(h(TripColorField, { value: 'sea', onChange: () => {} }));
  deepEqual([rows(), all('text')[1].numberOfLines], [[3, 3], 2]);
  fontScale.current = 1.35;
  await draw(h(TripColorField, { value: 'sea', onChange: () => {} }));
  deepEqual([rows(), all('text')[1].numberOfLines], [[2, 2, 2], undefined]);
});

test('機能のアイコン：色の在る機能の全部に在り、どれも違う', () => {
  deepEqual(Object.keys(featureIcons.FEATURE_ICONS), Object.keys(featureColor));
  equal(new Set(Object.values(featureIcons.FEATURE_ICONS).map((n) => n.ios)).size, Object.keys(featureColor).length);
});

test('FeatureBand：機能の淡い地・濃い四角・渡した文だけ。旅行の点は渡した時だけで、読み上げる物を増やさない', async () => {
  for (const [feature, tone] of Object.entries(featureColor)) {
    await draw(h(FeatureBand, { feature, text: '台北のメモ' }));
    equal(view.text(), '台北のメモ');
    const boxes = all('view').map((p) => flat(p.style));
    equal(boxes[0].backgroundColor, tone.soft, feature);
    deepEqual([all('symbol')[0].name, all('symbol')[0].tintColor], [featureIcons.FEATURE_ICONS[feature], color.card], feature);
    ok(boxes.some((b) => b.backgroundColor === tone.strong), feature);
    equal(flat(all('text')[0].style).color, tone.onSoft, feature);
    equal(boxes.filter((b) => b.width === 10).length, 0);
  }
  await draw(h(FeatureBand, { feature: 'note', text: '台北のメモ', trip: { id: 2, color: 'forest' } }));
  deepEqual(all('view').map((p) => flat(p.style)).filter((b) => b.width === 10).map((b) => b.backgroundColor), [tripPalette.forest.base]);
  ok(all('view').every((p) => p.accessibilityLabel === undefined && p.accessible === undefined));
  await draw(h(FeatureBand, { feature: 'note', text: '台北のメモ', trip: null }));
  equal(all('view').filter((p) => flat(p.style).width === 10).length, 0);
});

test('FeatureCard：頭だけが機能の淡い色で、中は白い地。見出しは heading の時だけ、四角は外せる', async () => {
  await draw(h(FeatureCard, { feature: 'map', title: '場所', heading: true }, h('v', null, '中身')));
  equal(view.text(), '場所|中身');
  const [card, head] = all('view').map((p) => flat(p.style));
  deepEqual([card.backgroundColor, card.overflow, head.backgroundColor], [color.card, undefined, featureColor.map.soft]);
  deepEqual([all('text')[0].accessibilityRole, flat(all('text')[0].style).color, all('text')[0].numberOfLines], ['header', featureColor.map.onSoft, undefined]);
  equal(all('symbol').length, 1);
  await draw(h(FeatureCard, { feature: 'map', title: '場所', icon: false, padding: 0 }, null));
  deepEqual([all('text')[0].accessibilityRole, all('symbol').length], [undefined, 0]);
  ok(all('view').some((p) => flat(p.style).padding === 0));
});

test('FeatureTile：淡い四角に濃いアイコン。アイコンは替えられ、読み上げない', async () => {
  await draw(h(FeatureTile, { feature: 'attachment' }));
  ok(hidden(all('view')[0]));
  deepEqual([flat(all('view')[0].style).backgroundColor, all('symbol')[0].tintColor, all('symbol')[0].name], [featureColor.attachment.soft, featureColor.attachment.strong, featureIcons.FEATURE_ICONS.attachment]);
  const name = { ios: 'link', android: 'link', web: 'link' };
  await draw(h(FeatureTile, { feature: 'attachment', name }));
  deepEqual(all('symbol')[0].name, name);
});

test('CategorySelector：既定（カメラの画面）は緑のまま。tinted の時だけ、選んだ物がそのカテゴリーの色', async () => {
  const look = () => all('pressable').map((p, i) => [flat(p.style).backgroundColor, flat(p.style).borderColor, flat(all('text')[i].style).color]);
  const plain = [color.card, color.inputBorder, color.muted];
  for (const { id } of categories.CATEGORIES) {
    const want = (on) => categories.CATEGORIES.map((c) => (c.id === id ? on : plain));
    await draw(h(CategorySelector, { value: id, onChange: () => {} }));
    deepEqual(look(), want([color.primaryBorder, color.primary, color.primaryDark]), id);
    await draw(h(CategorySelector, { value: id, onChange: () => {}, tinted: true }));
    deepEqual(look(), want([categoryColor[id].soft, categoryColor[id].strong, categoryColor[id].onSoft]), id);
    deepEqual(all('pressable').map((p) => p.accessibilityState.selected), categories.CATEGORIES.map((c) => c.id === id));
  }
  await draw(h(CategorySelector, { value: null, onChange: () => {}, tinted: true }));
  deepEqual(look(), categories.CATEGORIES.map(() => plain));
});

test('カメラの画面は CategorySelector に tinted を渡さない（緑のまま）', () => {
  const camera = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const uses = camera.match(/<CategorySelector[^>]*>/g);
  ok(uses.length > 0 && uses.every((tag) => !tag.includes('tinted')));
});

test('AI 翻訳：淡い藍の箱の中の補足は濃い文字。藍の読み上げのボタンに緑の影を付けない', () => {
  const source = readFileSync(new URL('../app/proplus/ai-translate.tsx', import.meta.url), 'utf8');
  const box = /<SectionCard style=\{styles\.resultCard\}>([\s\S]*?)<\/SectionCard>/.exec(source)[1];
  const notes = box.match(/style=\{[^}]*pp\.muted[^}]*\}/g);
  ok(notes.length >= 4);
  for (const note of notes) equal(note, 'style={[pp.muted, styles.resultNote]}');
  ok(/resultNote: \{ color: color\.body \}/.test(source));
  for (const name of ['speak', 'speakActive']) ok(new RegExp(`\\b${name}: \\{[^}]*shadowOpacity: 0, elevation: 0 \\}`).test(source), name);
});
