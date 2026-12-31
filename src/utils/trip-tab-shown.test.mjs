/**
 * UX-02 U7a：「旅行」は下タブの最後に出て、設定は下タブに無い。**本物の expo-router** の下タブの部品で、iPhone・Android・Web の形を見る。
 * Web・Android の形は `(tabs)/_layout.tsx` が読む `Platform.OS` だけを替える（expo-router の中は iPhone の版のまま）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { device, expoRouter, load, mounted, require, startApp } from '../../tools/test-helpers/expo-router-app.mjs';
import { currentRoutes, reactNavigation, scrollReset, shared } from '../../tools/test-helpers/expo-router-routes.mjs';

let app;
afterEach(async () => {
  const closing = app;
  app = undefined;
  await closing?.close();
});

/** `currentRoutes` の下タブの `_layout` を、`Platform.OS` が `os` の形で読み直した物 */
function routesFor(os) {
  const reactNative = require('react-native');
  const routes = currentRoutes();
  routes['(tabs)/_layout'] = load('app/(tabs)/_layout.tsx', {
    'expo-router': expoRouter,
    'expo-router/react-navigation': reactNavigation,
    'expo-symbols': { SymbolView: () => null },
    'react-native': { Alert: reactNative.Alert, StyleSheet: reactNative.StyleSheet, View: reactNative.View, Platform: { OS: os } },
    '@/constants/designTokens': load('constants/designTokens.ts', { 'react-native': reactNative }),
    '@/theme/tokens': load('theme/tokens.ts'),
    '@/i18n': { useT: () => (key) => key },
    '@/stores/unsaved-changes-store': shared.unsaved,
    '@/lib/discard-confirm': shared.confirm,
    '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
    '@/utils/tab-scroll-reset': scrollReset,
  });
  return routes;
}

/** 下タブのボタンの全部（名前の付いていない物も数える）。字は、iPhone は読み上げの名前・Web は題 */
const buttons = () => device.pressables.length;

for (const [os, count] of [['ios', 5], ['android', 4], ['web', 4]]) {
  test(`下タブは ${os} の形で ${count} 個。最後は「旅行」・ふつうに起こすと旅行の画面は作らない`, async () => {
    app = await startApp(routesFor(os));
    equal(buttons(), count, device.pressables.map((p) => p['aria-label']).join(' / '));
    ok(app.text().includes('tabs.trip'), app.text());
    // 名前と順の全部（設定は下タブに無い。翻訳は iPhone だけ）
    deepEqual(device.pressables.map((p) => p['aria-label']?.split(',')[0]), ['camera', ...(os === 'ios' ? ['translation'] : []), 'converter', 'records', 'trip'].map((name) => `tabs.${name}`));
    equal(mounted.get('(tabs)/trip') ?? 0, 0, '起動で旅行の画面を作らない（DB の読みを増やさない）');
  });

  test(`${os} の形：最後のボタンを押すと旅行タブ。アプリの中から /trip へも移れる`, async () => {
    app = await startApp(routesFor(os));
    await app.act(() => device.pressables.at(-1).onPress({ preventDefault() {}, defaultPrevented: false }));
    equal(app.focused(), '(tabs)/trip');
    await app.router('navigate', '/converter');
    await app.router('navigate', '/trip');
    equal(app.focused(), '(tabs)/trip');
    deepEqual(app.stack(), ['(tabs)']);
    equal(buttons(), count);
  });

  test(`${os} の形：閉じた状態から直接のリンク /trip で開ける。下タブはそのまま`, async () => {
    app = await startApp(routesFor(os), { url: 'travelratecameraapp:///trip' });
    equal(app.focused(), '(tabs)/trip');
    deepEqual(app.stack(), ['(tabs)']);
    equal(buttons(), count);
    // 下タブで別の画面へ出られる（行き止まりにしない）。iPhone 以外は読み上げの名前が無いので、並びの順で押す（翻訳が隠れて、換算は 2 番目）
    if (os === 'ios') await app.press('tabs.converter');
    else await app.act(() => device.pressables[1].onPress({ preventDefault() {}, defaultPrevented: false }));
    equal(app.focused(), '(tabs)/converter');
  });
}
