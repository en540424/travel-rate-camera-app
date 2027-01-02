/**
 * `utils/tabs-bottom*.test.mjs` の土台。**本物の expo-router** と **本物の root・`(tabs)` の `_layout.tsx`・`+native-intent.tsx`・
 * `trip-created.tsx`・`purchase-complete.tsx`・`purchase-restore.tsx`・`pro.tsx`** で組む。下タブの中の画面は、作られた事と外れた事を記録する代役。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { React, device, expoRouter, h, load, require, startApp, store } from './expo-router-app.mjs';
import { currentRoutes, page, proPlusGate, reactNavigation, rootLayout, scrollReset, shared } from './expo-router-routes.mjs';

const rn = () => require('react-native');
/** 直す前の版 */
export const BEFORE = 'ece85060';
const beforeText = (path) => execFileSync('git', ['show', `${BEFORE}:src/${path}`], { encoding: 'utf8' });

export let log;
export const buttons = new Map();
export const reset = () => {
  log = { mounts: [], unmounts: [], tabsRenders: 0, tabsMounts: 0, tabsUnmounts: 0, resets: 0, states: [], cleanups: [] };
  buttons.clear();
  proPlusGate.access = 'full';
};
reset();

export const historyFilter = {};
const tabPage = (name) =>
  page(name, () => {
    const [filter, setFilter] = React.useState('all');
    historyFilter[name] = { filter, setFilter };
    React.useEffect(() => (log.mounts.push(name), () => void log.unmounts.push(name)), []);
    return null;
  });

/** 書きかけの画面。`tab` は下タブの中の編集、無しは下タブの外の入力（`useDiscardGuard` と同じく、戻る・外す前に聞く） */
function draftPage(name, { tab = false, holding = false } = {}) {
  const { useUnsavedScreen } = load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': shared.unsaved });
  return page(name, () => {
    const navigation = expoRouter.useNavigation();
    const allow = React.useRef(false);
    useUnsavedScreen(!holding, { tab, holding: () => holding, discard: () => (allow.current = true) });
    React.useEffect(
      () =>
        navigation.addListener('beforeRemove', (e) => {
          if (allow.current || holding) return;
          e.preventDefault();
          shared.confirm.confirmDiscard((key) => key, () => navigation.dispatch(e.data.action), { discard: () => (allow.current = true) });
        }),
      [navigation],
    );
    return null;
  });
}

const tabsLayout = (text) => {
  const Tabs = Object.assign(
    (props) => {
      log.tabsRenders += 1;
      React.useEffect(() => ((log.tabsMounts += 1), () => void (log.tabsUnmounts += 1)), []);
      return h(expoRouter.Tabs, props);
    },
    { Screen: expoRouter.Tabs.Screen },
  );
  return load(
    'app/(tabs)/_layout.tsx',
    {
      'expo-router': Object.create(expoRouter, { Tabs: { value: Tabs } }),
      'expo-router/react-navigation': reactNavigation,
      '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
      'expo-symbols': { SymbolView: () => null },
      'react-native': rn(),
      '@/i18n': { useT: () => (k) => k },
      '@/constants/designTokens': load('constants/designTokens.ts', { 'react-native': rn() }),
      '@/theme/tokens': load('theme/tokens.ts'),
      '@/stores/unsaved-changes-store': shared.unsaved,
      '@/lib/discard-confirm': shared.confirm,
      '@/utils/tab-scroll-reset': scrollReset,
    },
    text,
  );
};

const button = ({ title, onPress }) => (buttons.set(title, onPress), null);
const ui = { PrimaryButton: button, SecondaryButton: button, GhostButton: button, LineIcon: () => null };
const t = (key) => key;
const tokens = () => load('theme/tokens.ts');
const openTabModule = () => load('components/navigation/open-tab.ts', { 'expo-router': expoRouter });

/** 本物の完了・復元・プランの画面（部品と hook は代役） */
function realScreens(before) {
  const common = { 'expo-router': expoRouter, 'react-native': rn(), '@/components/themed-text': { ThemedText: () => null }, '@/components/ui/LineIcon': { LineIcon: () => null }, '@/components/ui': ui, '@/i18n': { useT: () => t }, '@/theme/tokens': tokens() };
  return {
    'trip-created': page(
      'trip-created',
      load('app/trip-created.tsx', {
        ...common,
        // レート未設定の外貨の旅行（ボタンが 3 つ出る）
        '@/hooks/use-trips': { useTrips: () => ({ activeTrip: { name: 'x', base_currency: 'USD', budget_jpy: 0, started_at: null, ended_at: null } }) },
        '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
        '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
        '@/utils/format': {},
        '@/utils/home-currency-core': { isDomesticTrip: () => false, tripHomeCurrency: () => 'JPY' },
        '@/utils/rate-source-core': {},
        '@/utils/trip-period-core': { formatTripPeriod: () => null },
      }).default,
    ),
    'purchase-complete': page('purchase-complete', load('app/purchase-complete.tsx', { ...common, '@/components/navigation/open-tab': openTabModule(), '@/config/feature-flags': { SHOW_PRO: true } }).default),
    'purchase-restore': page(
      'purchase-restore',
      load('app/purchase-restore.tsx', {
        ...common,
        '@/config/feature-flags': { SHOW_PRO: true, SHOW_PRO_PLUS: true, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
        '@/hooks/use-purchases': { usePurchases: () => ({ isRestoring: false, restore: async () => ({ status: 'success', hasEntitlement: true, customerInfo: {} }) }) },
        '@/lib/plan-tier': { getPlanTier: () => 'pro' },
      }).default,
    ),
    pro: page(
      'pro',
      load(
        'app/pro.tsx',
        {
          ...common,
          '@/components/domain/DevPlanSection': { DevPlanNotice: () => null },
          '@/components/domain/ColorIcon': { ColorIcon: () => null }, '@/components/domain/feature-icons': {},
          '@/components/navigation/open-tab': openTabModule(),
          '@/components/proplus/proplus-back-button': { ProPlusBackButton: () => null },
          '@/config/external-links': { EXTERNAL_LINKS: {} },
          '@/config/feature-flags': { SHOW_PRO: true, SHOW_PRO_PLUS: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
          '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
          '@/hooks/use-proplus': { useProPlusEntryVisible: () => false },
          '@/hooks/use-purchases': {
            usePlanTier: () => 'free',
            usePurchases: () => ({ isPro: log.isPro === true, isInitialized: true, isLoading: false }),
            useProPlanDetails: () => ({}),
          },
          '@/lib/proplus/proplus-purchase-core': { contractPeriod: () => null },
          '@/utils/history-date-core': {},
          './proplus/plans': { __esModule: true, default: () => null },
        },
        before ? beforeText('app/pro.tsx') : undefined,
      ).default,
    ),
  };
}

export function routes({ before = false, gate, drafts = {} } = {}) {
  const all = currentRoutes();
  if (gate) all._layout = rootLayout(gate);
  all['(tabs)/_layout'] = tabsLayout(before ? beforeText('app/(tabs)/_layout.tsx') : undefined);
  for (const key of Object.keys(all)) if (key.startsWith('(tabs)/') && !key.endsWith('_layout')) all[key] = tabPage(key);
  Object.assign(all, realScreens(before));
  for (const [name, options] of Object.entries(drafts)) all[name] = draftPage(name, options);
  return all;
}

export let app = null;
export const close = async () => {
  const closing = app;
  app = null;
  await closing?.close();
};
export async function start(path, options) {
  await close();
  reset();
  app = await startApp(routes(options), { url: path ? `travelratecameraapp:/${path}` : null });
  const navigation = store.navigationRef.current;
  navigation.addListener('__unsafe_action__', (e) => void (e.data.action.type === 'RESET' && (log.resets += 1)));
  navigation.addListener('state', () => {
    const state = navigation.getRootState().routes[0].state;
    if (state) log.states.push(state);
  });
  return app;
}
export const link = (path) => app.open(`travelratecameraapp:/${path}`);
export const press = (title) => app.act(() => buttons.get(title)());
export const answer = (style) => app.act(() => device.alerts.at(-1).buttons.find((b) => b.style === style).onPress());
export const openTab = (href) => app.act(() => openTabModule().openTab(href));
export const openHistoryList = () =>
  app.act(() =>
    load('components/navigation/open-history-list.ts', {
      'expo-router': expoRouter,
      'expo-router/react-navigation': reactNavigation,
      '@/components/navigation/open-tab': openTabModule(),
      '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
    }).openHistoryList(store.navigationRef.current),
  );
// 起動の門が閉じている間は、root の Stack がまだ無い
export const shape = () => (app.root() ? [app.stack(), app.focused()] : ['門が閉']);

export const CAMERA = '(tabs)/index';
export const HISTORY = '(tabs)/(records)/history/index';
export const DETAIL = '(tabs)/(records)/history/item-detail';
export const TRIP = '(tabs)/trip';
/** 下タブの外の画面を直接開く道 */
export const ROOT_PATHS = ['/x/trip/schedule', '/x/plans', '/settings', '/proplus/import', '/pro', '/trip-records?tripId=1'];
export const MOVES = [
  ['openTab(/)', () => openTab('/'), CAMERA],
  ['openTab(/trip)', () => openTab('/trip'), TRIP],
  ['openTab(/history)', () => openTab('/history'), HISTORY],
  ['openTab(記録の詳細)', () => openTab({ pathname: '/history/item-detail', params: { id: '1' } }), DETAIL],
  ['openHistoryList', openHistoryList, HISTORY],
  ['ForwardToTab（/proplus）', () => app.router('push', '/proplus'), TRIP],
  ['Redirect と同じ replace', () => app.router('replace', '/trip'), TRIP],
  ['navigate(/trip)', () => app.router('navigate', '/trip'), TRIP],
  ['push(/)', () => app.router('push', '/'), CAMERA],
  ['リンク /x/history', () => link('/x/history'), HISTORY],
];

/** `(tabs)` の route の、中身まで含めた形（key と params と中の並び） */
export const snapshot = (route) => JSON.stringify([route.key, route.params ?? null, route.state?.routes.map((r) => [r.key, r.name, r.state?.routes.map((x) => [x.key, x.name])]) ?? null]);

/** 直す前と直した後で同じ手順を流して、同じ並びになる事 */
export async function sameAsBefore(path, steps, label, options = {}) {
  const run = async (before) => {
    await start(path, { ...options, before });
    const seen = [shape()];
    for (const step of steps) {
      await step();
      seen.push([...shape(), device.alerts.length]);
    }
    equal(log.resets, 0, `${label}：片付けが走った`);
    return seen;
  };
  const before = await run(true);
  deepEqual(await run(false), before, label);
}

/** 試験が自分で組んだ並びで起動する（`app` は live binding） */
export const use = async (routes, options) => (app = await startApp(routes, options));
