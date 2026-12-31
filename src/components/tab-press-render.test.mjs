/**
 * UX-02 U5：本物の `(tabs)/_layout.tsx` を偽の Tabs で描き、`tabPress` を呼ぶ（何を dispatch するかを丸ごと見る）。
 * 本物の道での動きは `src/utils/records-tab-nested.test.mjs`。
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

const { color, shadow } = await import('../theme/tokens.ts');

const POP = { type: 'POP_TO_TOP' };
const log = { alerts: [], resets: [] };
let listeners;
let options;
let screens = [];
function Tabs({ screenListeners, screenOptions, tabBar, children }) {
  screens = [children].flat(Infinity).filter(Boolean).map((c) => c.props);
  listeners = screenListeners;
  options = { screenOptions, tabBar };
  return null;
}
Tabs.Screen = function Screen() {
  return null;
};
const unsaved = { hasUnsavedChanges: false, discardHandler: null, setHasUnsavedChanges: (v) => (unsaved.hasUnsavedChanges = v) };
const labels = [];
const SymbolView = () => null;
const View = () => null;
const loadTabs = (os, text) => load('app/(tabs)/_layout.tsx', {
  // 並びが無い形（下タブを片付ける処理は何もしない。片付けは `utils/tabs-bottom.test.mjs`）
  'expo-router': { Tabs, useNavigation: () => ({ getState: () => undefined }), useNavigationContainerRef: () => ({ getRootState: () => ({ routes: [{ key: 'root', name: '(tabs)', state }] }) }) },
  'expo-router/react-navigation': { CommonActions: {}, Label: (props) => (labels.push(props), null), StackActions: { popToTop: () => ({ ...POP }) } },
  'expo-symbols': { SymbolView },
  'react-native': { Alert: { alert: (title, body, buttons) => log.alerts.push({ title, buttons }) }, Platform: { OS: os }, StyleSheet: { create: (o) => o, hairlineWidth: 1 }, View },
  '@/constants/designTokens': { DT: { colors: {} } },
  '@/i18n': { useT: () => (key) => key },
  '@/theme/tokens': { color, shadow, typography: { overline: { fontSize: 10 } } },
  '@/stores/unsaved-changes-store': { useUnsavedChangesStore: { getState: () => unsaved } },
  '@/lib/discard-confirm': load('lib/discard-confirm.ts', {
    'react-native': { Alert: { alert: (title, body, buttons) => log.alerts.push({ title, buttons }) } },
    '@/i18n': { getT: () => (key) => key },
    '@/stores/unsaved-changes-store': { useUnsavedChangesStore: { getState: () => unsaved } },
  }),
  '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
  '@/utils/tab-scroll-reset': { triggerTabScrollReset: (name) => log.resets.push(name) },
}, text).default;
const TabsLayout = loadTabs('ios');

/** カレンダーの詳細を開いた下タブの state */
const state = {
  routes: [
    { key: 'r', name: '(records)', state: { index: 1, routes: [{ name: 'history' }, { name: 'calendar', state: { type: 'stack', key: 'cal', index: 1, routes: [{ name: 'index' }, { name: 'item-detail' }] } }] } },
  ],
};

async function press({ name = '(records)', focused }) {
  Object.assign(log, { alerts: [], resets: [] });
  const sent = { dispatched: [], navigated: [], prevented: 0 };
  const view = await render(h(TabsLayout));
  const navigation = { isFocused: () => focused, dispatch: (a) => sent.dispatched.push(a), navigate: (to) => sent.navigated.push(to) };
  listeners({ navigation, route: { key: name === '(records)' ? 'r' : name, name } }).tabPress({ preventDefault: () => (sent.prevented += 1) });
  await view.unmount();
  return sent;
}

test('①カレンダーの詳細で「記録」：`popToTop` はカレンダーの Stack へ', async () => {
  const sent = await press({ focused: true });
  deepEqual(sent, { dispatched: [{ ...POP, target: 'cal' }], navigated: [], prevented: 0 });
  deepEqual(log.resets, ['calendar']);
});

test('②別のタブから「記録」：`popToTop` を呼ばない。その面の先頭戻しが 1 回', async () => {
  const sent = await press({ focused: false });
  deepEqual(sent, { dispatched: [], navigated: [], prevented: 0 });
  deepEqual(log.resets, ['calendar']);
});

test('ほかのタブは今のまま（名前で先頭へ戻すだけ）', async () => {
  const sent = await press({ name: 'converter', focused: true });
  deepEqual(sent, { dispatched: [], navigated: [], prevented: 0 });
  deepEqual(log.resets, ['converter']);
});

test('③未保存あり：止めて確認。破棄で `discardHandler` が 1 回・`popToTop` は 0 回', async () => {
  let discarded = 0;
  Object.assign(unsaved, { hasUnsavedChanges: true, discardHandler: () => (discarded += 1) });
  const sent = await press({ focused: true });
  equal(sent.prevented, 1);
  deepEqual([sent.dispatched, sent.navigated, log.resets, discarded], [[], [], [], 0]);
  log.alerts[0].buttons.find((b) => b.style === 'destructive').onPress();
  deepEqual([sent.dispatched, sent.navigated, discarded, unsaved.hasUnsavedChanges], [[], ['(records)'], 1, false]);
});

test('下タブの字は iPhone だけ差し替える：拡大しない・1 行に縮める・色は受け取った物・10pt medium', async () => {
  labels.length = 0;
  const view = await render(h(TabsLayout));
  const TabLabel = options.screenOptions.tabBarLabel;
  ok(TabLabel, '登録が在る');
  const base = { fontSize: 10, fontWeight: '500', alignSelf: 'stretch' };
  for (const [focused, style] of [[false, base], [true, { ...base, fontWeight: '700' }]]) {
    labels.length = 0;
    await view.rerender(h(TabLabel, { color: 'tint', focused, children: 'Fotocamera' }));
    const [props] = labels;
    deepEqual(
      [props.children, props.tintColor, props.allowFontScaling, props.adjustsFontSizeToFit, props.minimumFontScale, Object.assign({}, ...[props.style].flat().filter(Boolean))],
      ['Fotocamera', 'tint', false, true, 0.8, style],
      `focused=${focused}`,
    );
  }
  for (const os of ['android', 'web']) {
    await view.rerender(h(loadTabs(os)));
    equal('tabBarLabel' in options.screenOptions, false, os);
  }
  await view.unmount();
});

/** 下タブの見た目の守り。`text` は壊した版。外れると投げる */
async function checkLook(layout) {
  const view = await render(h(layout));
  const { screenOptions } = options;
  deepEqual([screenOptions.tabBarActiveTintColor, screenOptions.tabBarInactiveTintColor], [color.primaryDark, color.tabInactive]);
  deepEqual(screenOptions.tabBarStyle, { backgroundColor: color.card, borderTopWidth: 0, ...shadow.tabBar }, '上の線は無く、薄い影');
  deepEqual(screenOptions.tabBarIconStyle, { width: 58, height: 32, marginTop: -3 });
  equal(screenOptions.tabBarLabelStyle.flexShrink, 0, '字の箱を縮めない（下が切れない）');
  equal(screens.length, 5);
  for (const { name, options: o } of screens) {
    equal(o.tabBarActiveTintColor, undefined, `タブごとの色は付けない：${name}`);
    // 今いる時の層：丸の中に太めのアイコン
    const on = o.tabBarIcon({ color: 'tint', focused: true });
    const pill = on.type(on.props);
    equal(pill.type, View, `丸：${name}`);
    deepEqual(pill.props.style, { width: 58, height: 32, borderRadius: 16, backgroundColor: color.tabActivePill, alignItems: 'center', justifyContent: 'center' });
    const bold = pill.props.children;
    deepEqual([bold.type, bold.props.tintColor, bold.props.size, bold.props.weight], [SymbolView, 'tint', 24, 'semibold'], name);
    // ほかの層：丸も太さも無い
    const off = o.tabBarIcon({ color: 'tint', focused: false });
    const plain = off.type(off.props);
    deepEqual([plain.type, plain.props.tintColor, plain.props.size, plain.props.weight], [SymbolView, 'tint', 24, undefined], name);
    deepEqual(plain.props.name, bold.props.name, `記号は同じ（塗りに替えない）：${name}`);
  }
  // 読み上げの名前は「名前, tab, n of m」のまま
  deepEqual(screens.map((s) => s.options.tabBarAccessibilityLabel), ['camera', 'translation', 'converter', 'records', 'trip'].map((n, i) => `tabs.${n}, tab, ${i + 1} of 5`));
  await view.unmount();
}

test('下タブの見た目：丸は今いるタブの層だけ・上の線が無い・読み上げの名前は同じ', async () => {
  await checkLook(TabsLayout);
});

test('下タブの見た目の感度：守りを外した版は落ちる', async () => {
  const LAYOUT = readFileSync(new URL('../app/(tabs)/_layout.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const mutants = [
    ['どの層にも丸', 'if (!focused) return', 'if (false) return'],
    ['上の線を戻す', 'borderTopWidth: 0,', 'borderTopWidth: 1,'],
    ['非選択を薄い色に', 'tabBarInactiveTintColor: color.tabInactive,', 'tabBarInactiveTintColor: color.muted,'],
    ['読み上げの名前を変える', '`${title}, tab, ${position} of ${TAB_COUNT}`', 'title'],
  ];
  for (const [label, from, to] of mutants) {
    equal(LAYOUT.split(from).length, 2, `当て先が 1 つ：${label}`);
    await rejects(checkLook(loadTabs('ios', LAYOUT.replace(from, to))), { name: 'AssertionError' }, label);
  }
});

test('記録の中の Tabs：下のバーを描かない・見出しを出さない', async () => {
  const RecordsLayout = load('app/(tabs)/(records)/_layout.tsx', { 'expo-router': { Tabs } }).default;
  const view = await render(h(RecordsLayout));
  equal(options.tabBar(), null);
  deepEqual(options.screenOptions, { headerShown: false });
  await view.unmount();
});
