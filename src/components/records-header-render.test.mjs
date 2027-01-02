/**
 * UX-02 U5：記録タブの上の段（本物の `RecordsHeader`）を、本物の expo-router の入れ子で描いて押す。
 * 13 言語の語・選択の印・面の切り替え（`jumpTo`。開いていた詳細は残る）・読み直しが 1 回。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { afterEach, test } from 'node:test';

import { expoRouter, h, Host, load, React, reactNavigation, require, startApp } from '../../tools/test-helpers/expo-router-app.mjs';
import { currentRoutes, scrollReset } from '../../tools/test-helpers/expo-router-routes.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { translate } = await import('../i18n/i18n-core.ts');

const language = { current: 'ja' };
const rn = require('react-native');
/** 面ごとの区切りの部品（最後に描いた物を、語の順で） */
const drawn = new Map();
const Page = React.createContext('');
function TouchableOpacity(props) {
  const face = React.useContext(Page);
  const list = drawn.get(face) ?? drawn.set(face, new Map()).get(face);
  list.set(props.children.props.children, props);
  return h('v', null, props.children);
}
/** 描いた文字の部品（文ごとに、最後に描いた物） */
const texts = new Map();
function ThemedText(props) {
  texts.set(props.children, props);
  return h('v', null, props.children);
}
/** 題の右の歯車（本物の `SettingsGearButton`。面の区切りとは別に、面ごとに最後に描いた物を残す） */
const gears = new Map();
function GearTouchable(props) {
  gears.set(React.useContext(Page), props);
  return h('v', null, props.children);
}
const gear = load('components/domain/SettingsGearButton.tsx', {
  'expo-router': expoRouter,
  'expo-symbols': { SymbolView: () => null },
  'react-native': { StyleSheet: rn.StyleSheet, TouchableOpacity: GearTouchable },
  '@/i18n': { useT: () => (key) => translate(DICTIONARIES, language.current, key) },
  '@/theme/tokens': load('theme/tokens.ts'),
});
/** 虫眼鏡（本物の `ProPlusSearchButton`）。権利は試験が替える（始めは公開の門が閉＝何も描かない） */
const rights = { current: 'hidden' };
const searches = new Map();
function SearchTouchable(props) {
  searches.set(React.useContext(Page), props);
  return h('v', null, props.children);
}
const search = load('components/domain/ProPlusSearchButton.tsx', {
  'expo-router': expoRouter,
  'expo-symbols': { SymbolView: () => null },
  'react-native': { StyleSheet: rn.StyleSheet, TouchableOpacity: SearchTouchable },
  '@/hooks/use-proplus': { useProPlusAccess: () => rights.current },
  '@/i18n': { useT: () => (key) => translate(DICTIONARIES, language.current, key) },
  '@/lib/proplus/proplus-access-core': load('lib/proplus/proplus-access-core.ts'),
  '@/theme/tokens': load('theme/tokens.ts'),
});
/** 題の右の旅行の札（本物の `TripTag`）。使用中の旅行は試験が替える（始めは無し） */
const trip = { current: null };
/** 描いた札 */
const tags = [];
function TagView(props) {
  tags.push(props);
  return h('v', null, props.children);
}
const tag = load('components/domain/TripTag.tsx', {
  'react-native': { StyleSheet: rn.StyleSheet, View: TagView },
  '@/components/themed-text': { ThemedText }, '@/components/ui/LineIcon': { LineIcon: () => null },
  '@/config/trip-colors': load('config/trip-colors.ts'),
  '@/i18n': { useT: () => (key) => translate(DICTIONARIES, language.current, key) },
  '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip: trip.current }) },
  '@/theme/tokens': load('theme/tokens.ts'),
});
const fontScale = { current: 1 };
const width = { current: 393 };
/** 上の段のいちばん外の View */
const blocks = [];
function HeaderView(props) {
  if (props.style?.gap === 10) blocks.push(props);
  return h(Host, props);
}
const { RecordsHeader } = load('components/domain/RecordsHeader.tsx', {
  '@/components/domain/TripTag': tag,
  '@/components/domain/ProPlusSearchButton': search,
  '@/components/domain/SettingsGearButton': gear,
  'expo-router': expoRouter,
  'expo-router/react-navigation': reactNavigation,
  'react-native': { StyleSheet: rn.StyleSheet, TouchableOpacity, useWindowDimensions: () => ({ width: width.current, height: 640, fontScale: fontScale.current }), View: HeaderView },
  '@/components/themed-text': { ThemedText }, '@/components/ui/LineIcon': { LineIcon: () => null },
  '@/i18n': { useT: () => (key) => translate(DICTIONARIES, language.current, key) },
  '@/theme/tokens': load('theme/tokens.ts'),
  '@/utils/tab-scroll-reset': scrollReset,
});

const FACES = ['history', 'calendar', 'analytics'];
const LABEL_KEYS = ['history.title', 'calendar.backTitle', 'analytics.title'];
const front = (face) => `(tabs)/(records)/${face}${face === 'analytics' ? '' : '/index'}`;

let app;
const loads = [];
afterEach(async () => {
  await app?.close();
  app = undefined;
  language.current = 'ja';
  loads.length = 0;
  drawn.clear();
  gears.clear();
  searches.clear();
  rights.current = 'hidden';
  trip.current = null;
  tags.length = 0;
  blocks.length = 0;
  fontScale.current = 1;
  width.current = 393;
  texts.clear();
});

const facePage = (face) =>
  function Face() {
    expoRouter.useFocusEffect(require('react').useCallback(() => void loads.push(face), []));
    return h(Page.Provider, { value: face }, h(RecordsHeader, { face }));
  };

async function start() {
  const routes = currentRoutes();
  for (const face of FACES) routes[`(tabs)/(records)/${face}${face === 'analytics' ? '' : '/index'}`] = facePage(face);
  app = await startApp(routes);
  await app.press('tabs.records');
}
/** `face` の画面の区切り（3 つ） */
const segments = (face) => [...drawn.get(face).values()];
const word = (p) => p.children.props.children;
const selected = (list) => list.map((p) => p.accessibilityState.selected);

test('13 言語とも、3 つの区切りはその言語の語。選んでいる面だけが selected', async () => {
  for (const lang of Object.keys(DICTIONARIES)) {
    language.current = lang;
    await start();
    deepEqual(segments('history').map(word), LABEL_KEYS.map((k) => DICTIONARIES[lang][k]), lang);
    deepEqual(selected(segments('history')), [true, false, false], lang);
    ok(app.text().includes(DICTIONARIES[lang]['tabs.records']), lang);
    await app.close();
    app = undefined;
    drawn.clear();
  }
  equal(Object.keys(DICTIONARIES).length, 13);
});

test('区切りを押すと面が替わる。行き先を先頭へ戻し、読み直しは 1 回。同じ面は先頭へ戻すだけ', async () => {
  await start();
  const reset = [];
  const off = FACES.map((face) => scrollReset.registerTabScrollReset(face, () => reset.push(face)));
  const press = (face, i) => app.act(() => segments(face)[i].onPress());
  loads.length = 0;

  await press('history', 1);
  equal(app.focused(), front('calendar'));
  deepEqual([reset.splice(0), loads.splice(0)], [['calendar'], ['calendar']]);
  deepEqual(selected(segments('calendar')), [false, true, false]);

  await press('calendar', 1);
  equal(app.focused(), front('calendar'));
  deepEqual([reset.splice(0), loads.splice(0)], [['calendar'], []]);

  await press('calendar', 2);
  equal(app.focused(), front('analytics'));
  deepEqual([reset.splice(0), loads.splice(0)], [['analytics'], ['analytics']]);

  await press('analytics', 0);
  equal(app.focused(), front('history'));
  deepEqual([reset.splice(0), loads.splice(0)], [['history'], ['history']]);
  off.forEach((remove) => remove());
});

test('面を替えても、行き先で開いていた詳細は残る（`router.navigate` ではなく `jumpTo`）', async () => {
  await start();
  await app.press('tabs.records');
  await app.act(() => segments('history')[1].onPress());
  await app.router('push', '/calendar/item-detail');
  // 詳細の上には区切りが無いので、外の道で履歴の面へ
  await app.router('navigate', '/history');
  equal(app.focused(), front('history'));
  await app.act(() => segments('history')[1].onPress());
  equal(app.focused(), '(tabs)/(records)/calendar/item-detail');
  equal(app.tabs().length, 1);
});

/** 上の試験の面は代役。本物の面に上の段が在る事は、ここで見る（消えた面からは、ほかの面へ行けなくなる） */
test('本物の面の置き場所：履歴は 2 か所（一覧の見出し・旅行なし）、カレンダーと分析は 1 か所。詳細と編集には置かない', () => {
  const faces = (path) => [...readFileSync(new URL(`../app/(tabs)/(records)/${path}`, import.meta.url), 'utf8').matchAll(/<RecordsHeader face="(\w+)" \/>/g)].map((m) => m[1]);
  deepEqual(faces('history/index.tsx'), ['history', 'history']);
  deepEqual(faces('calendar/index.tsx'), ['calendar']);
  deepEqual(faces('analytics.tsx'), ['analytics']);
  for (const path of ['history/item-detail.tsx', 'history/item-edit.tsx', 'calendar/item-detail.tsx', 'calendar/item-edit.tsx']) deepEqual(faces(path), [], path);
});

test('見え方と読み上げ：題は header・区切りは tab で高さを足す・1 行に縮める・選んでいる面だけ見た目が違う', async () => {
  const { color, shadow } = load('theme/tokens.ts');
  const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  await start();
  equal(texts.get(translate(DICTIONARIES, 'ja', 'tabs.records')).accessibilityRole, 'header');
  for (const [i, part] of segments('history').entries()) {
    const active = i === 0;
    equal(part.accessibilityRole, 'tab');
    deepEqual(part.hitSlop, { top: 3, bottom: 3 });
    const box = flat(part.style);
    deepEqual([box.backgroundColor, box.shadowColor], active ? [color.card, shadow.card.shadowColor] : [undefined, undefined]);
    const text = texts.get(word(part));
    deepEqual([text.numberOfLines, text.adjustsFontSizeToFit, text.minimumFontScale], [1, true, 0.8]);
    deepEqual([flat(text.style).color, flat(text.style).fontWeight], active ? [color.text, '700'] : [color.muted, '600']);
  }
});

test('旅行の札：ふつうは題と虫眼鏡の間、文字が大きい時と画面が狭い時は題の下の行（幅を全部使う）。どちらも 1 つだけ', async () => {
  trip.current = { id: 1, name: 'バンコク 2027', color: 'sunset' };
  for (const [screen, scale, maxWidth] of [[393, 1, 160], [360, 1.19, 160], [393, 1.2, '100%'], [393, 2, '100%'], [359, 1, '100%'], [320, 1, '100%'], [320, 2, '100%']]) {
    width.current = screen;
    fontScale.current = scale;
    await start();
    deepEqual([...new Set(tags.map((p) => JSON.stringify([p.accessibilityLabel, p.style[1].maxWidth, p.style[0].alignSelf])))], [JSON.stringify(['現在の旅行 バンコク 2027', maxWidth, 'flex-start'])], `幅 ${screen}・文字 ${scale} 倍`);
    equal(app.text().split('バンコク 2027').length - 1, 1, `幅 ${screen}・文字 ${scale} 倍`);
    await app.close();
    app = undefined;
    tags.length = 0;
  }
});

for (const [name, set] of [['文字が大きい', () => { fontScale.current = 2; }], ['画面が狭い', () => { width.current = 320; }]]) test(`${name}時も、旅行が無ければ題と区切りの間に空の段を残さない（札は包まずに置く）`, async () => {
  set();
  await start();
  const rows = React.Children.toArray(blocks.at(-1).children);
  deepEqual(rows.map((row) => row.type), [HeaderView, tag.TripTag, HeaderView]);
  equal(tags.length, 0);
});

test('UX-02 U7a：3 つの面の題の右に歯車。2 回押しても設定は 1 枚で、戻ると同じ面', async () => {
  await start();
  for (const face of FACES) {
    if (face !== 'history') await app.router('navigate', `/${face}`);
    equal(gears.get(face).accessibilityLabel, DICTIONARIES.ja['settings.title'], face);
    await app.act(() => gears.get(face).onPress());
    await app.act(() => gears.get(face).onPress());
    deepEqual(app.stack(), ['(tabs)', 'settings'], face);
    await app.router('back');
    equal(app.focused(), front(face), face);
  }
});

test('UX-02 U9a：虫眼鏡は、門が閉の間はどの面にも出ない。出る時は 2 回押しても検索は 1 枚で、戻ると同じ面', async () => {
  await start();
  equal(searches.size, 0);
  await app.close();
  app = undefined;
  rights.current = 'full';
  await start();
  for (const face of FACES) {
    if (face !== 'history') await app.router('navigate', `/${face}`);
    equal(searches.get(face).accessibilityLabel, DICTIONARIES.ja['proplus.search.title'], face);
    await app.act(() => searches.get(face).onPress());
    await app.act(() => searches.get(face).onPress());
    deepEqual(app.stack(), ['(tabs)', 'proplus'], face);
    equal(app.route('proplus').state.routes.length, 1, face);
    equal(app.focused(), 'proplus/search', face);
    await app.router('back');
    equal(app.focused(), front(face), face);
  }
});
