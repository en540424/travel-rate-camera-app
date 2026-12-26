/**
 * UX-02 U9b：`/proplus`（旅行タブへの転送）と、公開の門が閉の時の `/proplus/*`（カメラへの転送）。**本物の expo-router** で、画面の並びを数える。
 * `proplus/_layout.tsx`・`proplus/index.tsx`・転送の部品・`openTab`・root の `_layout`・`(tabs)/_layout` は本物。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { afterEach, test } from 'node:test';

import { device, expoRouter, load, mounted, startApp } from '../../../tools/test-helpers/expo-router-app.mjs';
import { currentRoutes, page, proPlusGate, reactNavigation, shared } from '../../../tools/test-helpers/expo-router-routes.mjs';

let app;
const start = async (routes = currentRoutes(), options) => (app = await startApp(routes, options));
const close = async () => {
  const closing = app;
  app = undefined;
  await closing?.close();
};
afterEach(async () => {
  proPlusGate.access = 'full';
  await close();
});

const TABS = [
  ['tabs.camera', '(tabs)/index'],
  ['tabs.converter', '(tabs)/converter'],
  ['tabs.records', '(tabs)/(records)/history/index'],
  ['tabs.trip', '(tabs)/trip'],
];
/** `app/proplus/` の画面の道（全部） */
const PATHS = readdirSync(new URL('../../app/proplus/', import.meta.url))
  .filter((f) => f.endsWith('.tsx') && f !== '_layout.tsx')
  .map((f) => (f === 'index.tsx' ? '/proplus' : `/proplus/${f.replace(/\.tsx$/, '')}`));
const link = (path) => `travelratecameraapp://${path}`;

/** `(tabs)` は 1 枚・前の画面・始めの `(tabs)` を作り直していない・カメラは 1 つまで・root に `proplus` が残らない */
function expect(front, key, label) {
  equal(app.tabs().length, 1, `(tabs) は 1 枚：${label}（${app.stack().join(' > ')}）`);
  if (key) equal(app.tabs()[0].key, key, `(tabs) を作り直さない：${label}`);
  equal(app.focused(), front, label);
  ok((mounted.get('(tabs)/index') ?? 0) <= 1, `カメラは 1 つまで：${label}`);
  deepEqual(app.stack(), ['(tabs)'], label);
}

test('門が開：4 つの下タブから `/proplus`（押す・起動中のリンク）→ 旅行タブ。戻っても `/proplus` は出ない', async () => {
  for (const [tab] of TABS) {
    for (const [way, go] of [['push', () => app.router('push', '/proplus')], ['リンク', () => app.open(link('/proplus'))]]) {
      await start();
      const key = app.tabs()[0].key;
      await app.press(tab);
      await go();
      expect('(tabs)/trip', key, `${tab}・${way}`);
      // 下タブの既定の戻る（カメラへ）だけで、`/proplus` へは戻らない
      await app.router('back');
      expect('(tabs)/index', key, `${tab}・${way}・戻る`);
      await close();
    }
  }
});

test('門が開：深い所（設定 → プラン → Pro+ のプラン）や、Pro+ の画面の中から `replace` で来ても、旅行タブで終わる（輪にならない）', async () => {
  for (const below of [['/settings', '/pro', '/proplus/plans'], ['/proplus/schedule', '/proplus/lists'], ['/trip-list', '/proplus/assist']]) {
    await start();
    const key = app.tabs()[0].key;
    await app.press('tabs.converter');
    for (const path of below) await app.router('push', path);
    await app.router('replace', '/proplus');
    expect('(tabs)/trip', key, below.join(' > '));
    await app.router('back');
    expect('(tabs)/index', key, `${below.join(' > ')}・戻る`);
    await close();
  }
});

test('門が開：閉じた状態から `/proplus` だけで開く → `(tabs)` が 1 枚で旅行タブ', async () => {
  await start(currentRoutes(), { url: link('/proplus') });
  expect('(tabs)/trip', undefined, '起動');
});

test('門が閉：4 つの下タブ × `/proplus/*` の道 × 起動中（押す・リンク）→ `(tabs)` は 1 枚でカメラ', async () => {
  proPlusGate.access = 'hidden';
  ok(PATHS.length >= 20, '道が集まっていない');
  for (const [way, go] of [['push', (p) => app.router('push', p)], ['リンク', (p) => app.open(link(p))]]) {
    for (const [tab] of TABS) {
      await start();
      const key = app.tabs()[0].key;
      for (const path of PATHS) {
        await app.press(tab);
        await go(path);
        expect('(tabs)/index', key, `${tab}・${way}・${path}`);
      }
      await close();
    }
  }
});

test('門が閉：root の画面（設定）の上へ開いても、設定を閉じてカメラ。`(tabs)` は 1 枚', async () => {
  proPlusGate.access = 'hidden';
  await start();
  const key = app.tabs()[0].key;
  await app.press('tabs.trip');
  await app.router('push', '/settings');
  await app.router('push', '/proplus/schedule');
  expect('(tabs)/index', key, '設定の上');
});

test('門が閉：閉じた状態から `/proplus/*` で開く → 今までどおり `(tabs)` が 1 枚でカメラ', async () => {
  proPlusGate.access = 'hidden';
  for (const path of PATHS) {
    await start(currentRoutes(), { url: link(path) });
    expect('(tabs)/index', undefined, path);
    await close();
  }
});

/** 本物の `useUnsavedScreen`（下タブの外の入力の画面が使う登録）と、戻る時の確認を持つ画面を `trip-record-add` に置く */
function withDraft() {
  const routes = currentRoutes();
  const { useUnsavedScreen } = load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': shared.unsaved });
  const { useDiscardGuard } = load('hooks/use-discard-guard.ts', {
    'expo-router': expoRouter,
    'expo-router/react-navigation': reactNavigation,
    '@/hooks/use-unsaved-screen': { useUnsavedScreen },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/discard-confirm': shared.confirm,
    '@/stores/record-name-handoff': { recordNameDropper: () => () => {} },
  });
  routes['trip-record-add'] = page('trip-record-add', () => (useDiscardGuard(true, { title: 'a', body: 'b' }), null));
  return routes;
}

test('下に未保存の入力の画面が在る時：閉じない・聞かない・空の画面を残さず、入力の画面へ返す', async () => {
  for (const [access, path] of [['hidden', '/proplus/schedule'], ['full', '/proplus']]) {
    proPlusGate.access = access;
    await start(withDraft());
    await app.router('push', '/trip-record-add');
    await app.router('push', path);
    deepEqual(app.stack(), ['(tabs)', 'trip-record-add'], access);
    equal(app.focused(), 'trip-record-add', access);
    equal(mounted.get('trip-record-add'), 1, access);
    equal(device.alerts.length, 0, access);
    await close();
  }
});

test('下タブの中の未保存（記録の編集）は、移っても閉じないので数えない（行き先へ移る）', async () => {
  for (const [access, result] of [['hidden', '(tabs)/index'], ['full', '(tabs)/trip']]) {
    proPlusGate.access = access;
    await start();
    await app.press('tabs.records');
    await app.router('push', '/history/item-edit');
    shared.unsaved.useUnsavedChangesStore.getState().setScreen(app, { dirty: true, tab: true });
    await app.press('tabs.trip');
    await app.router('push', '/settings');
    await app.router('push', access === 'hidden' ? '/proplus/schedule' : '/proplus');
    expect(result, undefined, access);
    await close();
  }
});
