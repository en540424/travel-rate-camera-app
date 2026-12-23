/**
 * PX-07：削除の後の移り先（HD-09）。**本物の navigators（expo-router の core と routers）**に本物の `trip-delete.tsx` を載せ、
 * 終わった後の root の画面の並びを丸ごと比べる。偽物は端末の口と削除の流れ。
 */
import { equal } from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { React, h, host, load, render, require } from '../../tools/test-helpers/mini-render.mjs';

const BUILD = resolve(dirname(fileURLToPath(import.meta.url)), '../../node_modules/expo-router/build/react-navigation');
const core = require(`${BUILD}/core/index.js`);
const routers = require(`${BUILD}/routers/index.js`);
const tick = () => new Promise((r) => setImmediate(r));

const navigator = (router) =>
  core.createNavigatorFactory(function Navigator({ children }) {
    const { state, descriptors, NavigationContent } = core.useNavigationBuilder(router, { children });
    return h(NavigationContent, null, state.routes.map((r) => h('scr', { key: r.key }, descriptors[r.key].render())));
  })();

/** `below`：編集画面の下に積む画面。`first`：編集画面だけで始まる（アプリを閉じた状態からのリンク） */
async function run({ below = ['trip-list'], above = [], first = false, guard = false } = {}) {
  const Stack = navigator(routers.StackRouter);
  const Tabs = navigator(routers.TabRouter);
  const Pro = navigator(routers.StackRouter);
  const ref = core.createNavigationContainerRef();
  const alerts = [];
  let settle;
  let rowPress;
  const { useTripDelete } = load('components/trip-delete.tsx', {
    'expo-router': { useNavigation: core.useNavigation },
    'react-native': {
      Platform: { OS: 'ios' },
      View: host('view'),
      Pressable: ({ onPress }) => {
        rowPress = onPress;
        return h('btn', null, 'ROW');
      },
      ActivityIndicator: () => h('spinner', null, '(覆い)'),
      StyleSheet: { create: (o) => o, absoluteFill: {} },
      Alert: { alert: (title, body, buttons) => alerts.push({ title, buttons }) },
      BackHandler: { addEventListener: () => ({ remove() {} }) },
      Keyboard: { dismiss() {} },
      AccessibilityInfo: { announceForAccessibility() {} },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => ({}) },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/hard-delete/trip-delete': { readTripRecordCount: async () => 0, tripDeleteFor: () => ({ deleteTrip: () => new Promise((r) => (settle = r)) }) },
    '@/lib/hard-delete/trip-delete-screen-core': load('lib/hard-delete/trip-delete-screen-core.ts'),
    '@/lib/trip-csv-export': {},
    '@/stores/deleted-trips-store': load('stores/deleted-trips-store.ts'),
    '@/stores/proplus-store': { useProPlusStore: { getState: () => ({ loadStatus: { status: 'empty' }, data: {} }) } },
    '@/theme/tokens': { color: {}, spacing: {}, typography: { bodyLg: {} } },
  });
  const named = (name) => () => h('x', null, name);
  const Edit = () => {
    const del = useTripDelete({ reload: async () => {} });
    return h('x', null, `EDIT(leaving=${del.leaving})`, del.row({ id: 7, name: 'A', archived_at: null }), del.overlay);
  };
  /** 未保存の確認のように、外される事を止める画面 */
  const Guard = () => {
    const navigation = core.useNavigation();
    React.useEffect(() => navigation.addListener('beforeRemove', (e) => e.preventDefault()), [navigation]);
    return h('x', null, 'guard');
  };
  const TabsNav = () => h(Tabs.Navigator, null, h(Tabs.Screen, { name: 'index', component: named('camera') }), h(Tabs.Screen, { name: 'history', component: named('history') }));
  const ProNav = () => h(Pro.Navigator, null, h(Pro.Screen, { name: 'schedule', component: named('schedule') }), h(Pro.Screen, { name: 'event-edit', component: named('event-edit') }));
  const App = () =>
    h(
      core.BaseNavigationContainer,
      { ref, initialState: first ? { routes: [{ name: 'trip-edit' }] } : undefined },
      h(
        Stack.Navigator,
        null,
        h(Stack.Screen, { name: '(tabs)', component: TabsNav }),
        h(Stack.Screen, { name: 'trip-list', component: named('list') }),
        h(Stack.Screen, { name: 'trip-edit', component: Edit }),
        h(Stack.Screen, { name: 'trip-records', component: named('records') }),
        h(Stack.Screen, { name: 'proplus', component: ProNav }),
        h(Stack.Screen, { name: 'guard', component: Guard }),
      ),
    );
  const view = await render(h(App));
  const go = (action) =>
    view.act(async () => {
      ref.dispatch(action);
      await tick();
    });
  const push = (name, params) => go({ type: 'PUSH', payload: { name, params } });
  if (!first) {
    for (const name of below) await push(name);
    await push('trip-edit');
  }
  await view.act(async () => {
    rowPress();
    await tick();
  });
  await view.act(() => alerts.at(-1).buttons.find((b) => b.text === 'hardDelete.next').onPress());
  await view.act(async () => {
    alerts.at(-1).buttons.find((b) => b.text === 'hardDelete.trip.confirm').onPress();
    await tick();
  });
  if (guard) await push('guard');
  if (above.length > 0) {
    await push('proplus', { screen: above[0] });
    for (const name of above.slice(1)) await push(name);
  }
  /** 消す前から在る、残すはずの画面の key（作り直すと変わる） */
  const kept = () => Object.fromEntries(ref.getRootState().routes.filter((r) => r.name === '(tabs)' || r.name === 'trip-list').map((r) => [r.name, r.key]));
  const before = kept();
  await view.act(async () => {
    settle({ kind: 'done', droppedPhotos: 0, left: [] });
    await tick();
  });
  const show = (s = ref.getRootState()) => s.routes.map((r) => r.name + (r.state && r.name === 'proplus' ? `{${show(r.state)}}` : '')).join(' > ');
  const out = {
    routes: show(),
    edit: view.text().split('|').filter((x) => x.startsWith('EDIT') || x === '(覆い)').join(' '),
    alert: alerts.at(-1).title,
    before,
    after: kept(),
  };
  await view.unmount();
  return out;
}

test('どこから来ても、終わった後は「タブ → 旅行一覧」だけ。消した旅行の編集画面は残らない', async () => {
  for (const [label, options] of [
    ['旅行一覧から', {}],
    ['下に旅行一覧が無い', { below: [] }],
    ['下に消した旅行の記録の画面', { below: ['trip-list', 'trip-records'] }],
    ['アプリを閉じた状態から編集画面', { first: true }],
    ['消している間のリンクで Pro+ の画面が上に積まれた', { above: ['schedule'] }],
    ['その Pro+ の stack にも 2 枚', { above: ['schedule', 'event-edit'] }],
  ]) {
    const out = await run(options);
    equal(out.routes, '(tabs) > trip-list', label);
    for (const [name, key] of Object.entries(out.before)) equal(out.after[name], key, `${label}：${name} を作り直さない`);
    equal(out.edit, '', label);
    equal(out.alert, 'hardDelete.trip.done', label);
  }
});

test('上の画面が外される事を止めた：並びは変わらず、編集画面は覆いを残さない', async () => {
  const out = await run({ guard: true });
  equal(out.routes, '(tabs) > trip-list > trip-edit > guard');
  equal(out.edit, 'EDIT(leaving=false)');
});
