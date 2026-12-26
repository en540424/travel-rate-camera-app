/**
 * UX-02 U5：本物の `(tabs)/_layout.tsx` を偽の Tabs で描き、`tabPress` を呼ぶ（何を dispatch するかを丸ごと見る）。
 * 本物の道での動きは `src/utils/records-tab-nested.test.mjs`。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

const POP = { type: 'POP_TO_TOP' };
const log = { alerts: [], resets: [] };
let listeners;
function Tabs({ screenListeners }) {
  listeners = screenListeners;
  return null;
}
Tabs.Screen = function Screen() {
  return null;
};
const unsaved = { hasUnsavedChanges: false, discardHandler: null, setHasUnsavedChanges: (v) => (unsaved.hasUnsavedChanges = v) };
const TabsLayout = load('app/(tabs)/_layout.tsx', {
  'expo-router': { Tabs, useNavigationContainerRef: () => ({ getRootState: () => ({ routes: [{ key: 'root', name: '(tabs)', state }] }) }) },
  'expo-router/react-navigation': { Label: () => null, StackActions: { popToTop: () => ({ ...POP }) } },
  'expo-symbols': { SymbolView: () => null },
  'react-native': { Alert: { alert: (title, body, buttons) => log.alerts.push({ title, buttons }) }, Platform: { OS: 'ios' }, StyleSheet: { create: (o) => o, hairlineWidth: 1 } },
  '@/constants/designTokens': { DT: { colors: {} } },
  '@/i18n': { useT: () => (key) => key },
  '@/theme/tokens': { color: {}, typography: { overline: { fontSize: 10 } } },
  '@/stores/unsaved-changes-store': { useUnsavedChangesStore: { getState: () => unsaved } },
  '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
  '@/utils/tab-scroll-reset': { triggerTabScrollReset: (name) => log.resets.push(name) },
}).default;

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
