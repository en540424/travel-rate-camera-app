/**
 * UX-02 U1：道の試験の画面の一覧。`currentRoutes` は今の `src/app` のファイルから（`_layout` は本物を読む）、
 * `fiveTabRoutes` は計画の形（5 つのタブ・`(records)`・root の `settings`。試験の中で組む。製品のファイルが在る事を前提にしない）。
 */
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Host, React, expoRouter, h, load, reactNavigation, require, screen } from './expo-router-app.mjs';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/app');
const { Stack, Tabs, useNavigation } = expoRouter;
const pass = ({ children }) => children;
const empty = () => null;

/** 画面ごとの `useNavigation()`（最後に描いた物） */
export const navigations = new Map();
const page = (name, View) =>
  screen(name, function Page() {
    navigations.set(name, useNavigation());
    return View ? h(View) : h('p', null, name);
  });

const rn = () => require('react-native');
const theme = () => ({
  '@/constants/designTokens': load('constants/designTokens.ts', { 'react-native': rn() }),
  '@/theme/tokens': load('theme/tokens.ts'),
});

/** 本物の root の `_layout.tsx`（起動の仕事をする部品は空に）。起動の門を遅らせる試験だけが `HardDeleteGate` を替える */
export const rootLayout = (HardDeleteGate = pass) =>
  load('app/_layout.tsx', {
    '@/i18n/region-format': {},
    'expo-router': expoRouter,
    'expo-router/react-navigation': reactNavigation,
    'react-native': rn(),
    'react-native-gesture-handler': { GestureHandlerRootView: pass },
    '@/components/animated-icon': { AnimatedSplashOverlay: empty },
    '@/components/db-provider': { DbProvider: pass },
    '@/components/hard-delete-gate': { HardDeleteGate },
    '@/hooks/use-apple-companion': { AppleCompanionBoot: empty },
    '@/hooks/use-fx-auto-refresh': { FxAutoRefresh: empty },
    '@/hooks/use-notification-sync': { NotificationSyncBoot: empty },
    '@/hooks/use-proplus': { ProPlusBoot: empty },
    '@/hooks/use-purchases': { usePurchasesInit: () => {} },
    '@/hooks/use-share-inbox': { ShareInboxBoot: empty },
    '@/i18n': { applyDeviceLanguage: () => {}, useT: () => (key) => key },
  });

/** Pro+ の公開の門と権利（`proplus/_layout.tsx` が見る値）。試験が替える。`hidden`＝門が閉 */
export const proPlusGate = { access: 'full' };

/** 本物の転送の部品（`components/navigation/forward-to-tab.tsx`）と、その下の本物の `openTab`。部品が無い版では無し（直す前の版で試験が落ちる事を見るため） */
function forwardModules() {
  if (!existsSync(resolve(APP, '../components/navigation/forward-to-tab.tsx'))) return null;
  const openTab = load('components/navigation/open-tab.ts', { 'expo-router': expoRouter });
  return { '@/components/navigation/forward-to-tab': load('components/navigation/forward-to-tab.tsx', { 'expo-router': expoRouter, '@/components/navigation/open-tab': openTab, '@/stores/unsaved-changes-store': shared.unsaved }) };
}

/** 本物の `proplus/index.tsx`（旅行タブへの転送） */
function proPlusIndex() {
  const modules = forwardModules();
  return page('proplus/index', modules ? load('app/proplus/index.tsx', modules).default : undefined);
}

/** 本物の `proplus/_layout.tsx` */
const proPlusLayout = () =>
  load('app/proplus/_layout.tsx', {
    'expo-router': expoRouter,
    ...forwardModules(),
    '@/components/proplus/proplus-back-button': { ProPlusBackButton: empty },
    '@/components/proplus/proplus-trip-gate': { ProPlusTripGate: pass },
    '@/hooks/use-proplus': { useProPlusAccess: () => proPlusGate.access, useProPlusFeatures: () => ({ hasVoice: false }) },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/proplus/proplus-nav-core': load('lib/proplus/proplus-nav-core.ts'),
  });

/** 1 回の起動の中で、画面・下タブ・`+native-intent` が同じ物を使う（`nativeIntent()` のたびに作り直す） */
export const shared = {};

/** 本物の `+native-intent.tsx`（外の道 `/x/…`）。未保存の確認と store も本物 */
export const nativeIntent = () => {
  shared.unsaved = load('stores/unsaved-changes-store.ts');
  shared.confirm = load('lib/discard-confirm.ts', {
    'react-native': rn(),
    '@/i18n': { getT: () => (key) => key },
    '@/stores/unsaved-changes-store': shared.unsaved,
  });
  shared.intent = load('app/+native-intent.tsx', {
    '@/config/feature-flags': { DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false, SHOW_PRO_PLUS: true },
    '@/lib/deep-link-core': load('lib/deep-link-core.ts', { '@/config/apple-companion': load('config/apple-companion.ts') }),
    '@/lib/discard-confirm': shared.confirm,
  });
  return shared.intent;
};

/** 言語の選択の画面に出る言語（試験が替える） */
export const selectable = { languages: ['th'] };

/** 本物の言語の選択の画面（対応言語の一覧だけ代役） */
const languageSelect = () =>
  load('app/translation-language-select.tsx', {
    'expo-router': expoRouter,
    'react-native': rn(),
    '@/components/themed-text': { ThemedText: Host }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/config/translation-language-names': {
      getLanguageDisplayName: (code) => code,
      matchesLanguageQuery: () => true,
      sortLanguageCodesByName: (list) => [...list],
    },
    '@/hooks/use-supported-language-list': { useSupportedLanguageList: () => selectable.languages },
    '@/i18n': { useT: () => (key) => key, getSourceT: () => (key) => key, useAppLanguage: () => 'ja' },
    '@/theme/tokens': theme()['@/theme/tokens'],
  }).default;

/** 翻訳タブの代わり：届いた引数を残す */
export const received = { translation: null };
function Translation() {
  const params = expoRouter.useLocalSearchParams();
  React.useEffect(() => {
    received.translation = { ...params };
  });
  return h('p', null, 'translation');
}

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

/** 下タブの「もう一度押し」で先頭へ戻す登録簿（`currentRoutes` の `_layout` が使う本物） */
export const scrollReset = load('utils/tab-scroll-reset.ts');

/** 今の製品の形。画面の名前は `src/app` から。`(tabs)` と Stack の `_layout`・root の `_layout` は本物 */
export function currentRoutes() {
  const routes = { '+native-intent': nativeIntent() };
  for (const path of files(APP)) {
    const file = relative(APP, path).replaceAll('\\', '/');
    if (!file.endsWith('.tsx') || /\.(web|ios|android|native)\.tsx$|\.test\./.test(file) || file.startsWith('+')) continue;
    const key = file.replace(/\.tsx$/, '');
    if (key === '_layout') routes[key] = rootLayout();
    else if (key === 'proplus/_layout') routes[key] = proPlusLayout();
    else if (key.endsWith('(tabs)/_layout'))
      routes[key] = load(`app/${file}`, {
        'expo-router': expoRouter,
        'expo-router/react-navigation': reactNavigation,
        '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
        'expo-symbols': { SymbolView: empty },
        'react-native': rn(),
        '@/i18n': { useT: () => (k) => k },
        ...theme(),
        '@/stores/unsaved-changes-store': shared.unsaved,
        '@/lib/discard-confirm': shared.confirm,
        '@/utils/tab-scroll-reset': scrollReset,
      });
    else if (key.endsWith('_layout')) routes[key] = load(`app/${file}`, { 'expo-router': expoRouter, '@/i18n': { useT: () => (k) => k } });
    else if (key === 'proplus/index') routes[key] = proPlusIndex();
    else routes[key] = page(key);
  }
  routes['(tabs)/translation'] = page('(tabs)/translation', Translation);
  routes['translation-language-select'] = page('translation-language-select', languageSelect());
  return routes;
}

const tab = (name, title = name, extra = {}) => h(Tabs.Screen, { key: name, name, options: { title, ...extra } });

/** 記録タブの中の 3 つの面。本物の `(records)/_layout.tsx` */
const recordsLayout = () => load('app/(tabs)/(records)/_layout.tsx', { 'expo-router': expoRouter });
const faceStack = () => h(Stack, { screenOptions: { headerShown: false } }, ['index', 'item-detail', 'item-edit'].map((name) => h(Stack.Screen, { key: name, name })));
const fiveTabs = () =>
  h(Tabs, { screenOptions: { headerShown: false } }, tab('index', 'tabs.camera'), tab('translation', 'tabs.translation'), tab('converter', 'tabs.converter'), tab('(records)', 'tabs.records'), tab('trip', 'tabs.trip'));

/** 計画の形。`override` で、画面を差し替える */
export function fiveTabRoutes(override = {}) {
  const routes = {
    '+native-intent': nativeIntent(),
    _layout: rootLayout(),
    '(tabs)/_layout': fiveTabs,
    '(tabs)/(records)/_layout': recordsLayout(),
    '(tabs)/(records)/history/_layout': { default: faceStack, unstable_settings: { anchor: 'index' } },
    '(tabs)/(records)/calendar/_layout': { default: faceStack, unstable_settings: { anchor: 'index' } },
    'proplus/_layout': proPlusLayout(),
    'proplus/index': proPlusIndex(),
    'translation-language-select': page('translation-language-select', languageSelect()),
  };
  const names = [
    '(tabs)/index', '(tabs)/converter', '(tabs)/trip', '(tabs)/(records)/analytics',
    ...['history', 'calendar'].flatMap((face) => ['index', 'item-detail', 'item-edit'].map((name) => `(tabs)/(records)/${face}/${name}`)),
    ...['trip-hub', 'map', 'place-edit', 'schedule', 'event-edit', 'import', 'notes', 'notes-edit', 'lists', 'lists-edit', 'lists-copy', 'reminders', 'reminders-edit', 'attachments', 'attachments-add', 'attachments-detail', 'assist', 'search', 'ai-translate', 'plans', 'item-detail', 'item-edit'].map((name) => `proplus/${name}`),
    // 本物の root の `_layout` が名前を挙げている画面と、新しい `settings`
    'settings', 'rate-setup', 'data-management', 'ai-consents', 'trip-csv-export', 'help', 'app-info', 'pro', 'purchase-confirm', 'trip-create', 'pro-features',
    'trip-list', 'trip-edit', 'trip-records', 'trip-record-edit', 'trip-record-add', 'currency-select', 'fx-settings', 'fx-consent', 'trip-created', 'purchase-complete', 'purchase-restore',
  ];
  for (const name of names) routes[name] ??= page(name);
  routes['(tabs)/translation'] = page('(tabs)/translation', Translation);
  return { ...routes, ...override };
}

export { page, reactNavigation };
