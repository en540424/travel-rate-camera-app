/**
 * UX-02 U5：本物の `(tabs)/_layout.tsx` を偽の Tabs で描き、`tabPress` を呼ぶ（何を dispatch するかを丸ごと見る）。
 * 本物の道での動きは `src/utils/records-tab-nested.test.mjs`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

const POP = { type: 'POP_TO_TOP' };
const log = { alerts: [], resets: [] };
let listeners;
let options;
function Tabs({ screenListeners, screenOptions, tabBar }) {
  listeners = screenListeners;
  options = { screenOptions, tabBar };
  return null;
}
Tabs.Screen = function Screen() {
  return null;
};
const unsaved = { hasUnsavedChanges: false, discardHandler: null, setHasUnsavedChanges: (v) => (unsaved.hasUnsavedChanges = v) };
const labels = [];
const loadTabs = (os) => load('app/(tabs)/_layout.tsx', {
  // 並びが無い形（下タブを片付ける処理は何もしない。片付けは `utils/tabs-bottom.test.mjs`）
  'expo-router': { Tabs, useNavigation: () => ({ getState: () => undefined }), useNavigationContainerRef: () => ({ getRootState: () => ({ routes: [{ key: 'root', name: '(tabs)', state }] }) }) },
  'expo-router/react-navigation': { CommonActions: {}, Label: (props) => (labels.push(props), null), StackActions: { popToTop: () => ({ ...POP }) } },
  'expo-symbols': { SymbolView: () => null },
  'react-native': { Alert: { alert: (title, body, buttons) => log.alerts.push({ title, buttons }) }, Platform: { OS: os }, StyleSheet: { create: (o) => o, hairlineWidth: 1 } },
  '@/constants/designTokens': { DT: { colors: {} } },
  '@/i18n': { useT: () => (key) => key },
  '@/theme/tokens': { color: {}, typography: { overline: { fontSize: 10 } } },
  '@/stores/unsaved-changes-store': { useUnsavedChangesStore: { getState: () => unsaved } },
  '@/lib/discard-confirm': load('lib/discard-confirm.ts', {
    'react-native': { Alert: { alert: (title, body, buttons) => log.alerts.push({ title, buttons }) } },
    '@/i18n': { getT: () => (key) => key },
    '@/stores/unsaved-changes-store': { useUnsavedChangesStore: { getState: () => unsaved } },
  }),
  '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
  '@/utils/tab-scroll-reset': { triggerTabScrollReset: (name) => log.resets.push(name) },
}).default;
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
  await view.rerender(h(TabLabel, { color: 'tint', children: 'Fotocamera' }));
  const [props] = labels;
  deepEqual(
    [props.children, props.tintColor, props.allowFontScaling, props.adjustsFontSizeToFit, props.minimumFontScale, props.style],
    ['Fotocamera', 'tint', false, true, 0.8, { fontSize: 10, fontWeight: '500', alignSelf: 'stretch' }],
  );
  for (const os of ['android', 'web']) {
    await view.rerender(h(loadTabs(os)));
    equal('tabBarLabel' in options.screenOptions, false, os);
  }
  await view.unmount();
});

test('記録の中の Tabs：下のバーを描かない・見出しを出さない', async () => {
  const RecordsLayout = load('app/(tabs)/(records)/_layout.tsx', { 'expo-router': { Tabs } }).default;
  const view = await render(h(RecordsLayout));
  equal(options.tabBar(), null);
  deepEqual(options.screenOptions, { headerShown: false });
  await view.unmount();
});
