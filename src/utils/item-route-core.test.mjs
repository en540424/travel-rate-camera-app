/**
 * 商品の詳細・編集のroute（`node --test src/utils/item-route-core.test.mjs`）。
 *
 * 2026-10-25 TestFlight 1.0.0 (4)の実機（Human確認）：カレンダーで日付の記録をタップすると商品の詳細が開くが、
 * 左上が「履歴」で、戻ると履歴一覧へ移動していた。原因はカレンダーが履歴タブのStackの`/history/item-detail`へ
 * pushしていたこと（別のタブに属するURLへのpushは下タブを切り替え、戻るとそのタブのStackをpopする。Expo Router公式
 * 「Going back to the tab you came from」）。修正：カレンダータブにもStack（`calendar/_layout.tsx`）を置き、
 * 同じ詳細・編集画面を再exportで登録して、そこへpushする。
 *
 * 画面遷移そのものは実機でしか確かめられない（TEST_CHECKLIST #86）。ここでは
 *   (1) 詳細から開く編集・戻れない時の戻り先が、開いているタブのStackの中で決まること（純粋関数）
 *   (2) ルートの組み方が崩れていないこと（Typed Routesの型生成がこのworktreeには無く、tscではパスの誤りを検出できないため、
 *       ソースを読んで固定する）
 * を確かめる。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { itemEditPathnameFor, itemExitPathFor, itemStackBaseOf } from './item-route-core.ts';

// ─── (1) 純粋関数 ─────────────────────────────────────────────

test('カレンダータブの中なら、編集・戻り先はカレンダーのStack', () => {
  equal(itemStackBaseOf('/calendar/item-detail'), '/calendar');
  equal(itemStackBaseOf('/calendar/item-edit'), '/calendar');
  equal(itemStackBaseOf('/calendar'), '/calendar');
  equal(itemEditPathnameFor('/calendar/item-detail'), '/calendar/item-edit');
});

test('履歴タブの中は従来どおり履歴のStack', () => {
  equal(itemStackBaseOf('/history/item-detail'), '/history');
  equal(itemStackBaseOf('/history/item-edit'), '/history');
  equal(itemEditPathnameFor('/history/item-detail'), '/history/item-edit');
});

test('それ以外・不明なpathnameは従来どおり履歴（壊れた戻り先を作らない）', () => {
  for (const p of ['/trip-record-edit', '/', '', '/calendarx/item-detail', '/history', undefined, null]) {
    equal(itemStackBaseOf(p), '/history', String(p));
    equal(itemEditPathnameFor(p), '/history/item-edit', String(p));
  }
});

test('Pro+ の画面群の中（買い物マップから開いた詳細）なら、編集は Pro+ の Stack・戻れない時は買い物マップ（2026-12-02）', () => {
  equal(itemStackBaseOf('/proplus/item-detail'), '/proplus');
  equal(itemStackBaseOf('/proplus/item-edit'), '/proplus');
  equal(itemEditPathnameFor('/proplus/item-detail'), '/proplus/item-edit');
  equal(itemExitPathFor('/proplus/item-detail'), '/proplus/map');
  equal(itemExitPathFor('/proplus/item-edit'), '/proplus/map');
  // 下タブの戻り先は今までと同じ
  equal(itemExitPathFor('/history/item-detail'), '/history');
  equal(itemExitPathFor('/calendar/item-detail'), '/calendar');
  for (const p of ['/proplus', '/proplusx/item-detail', undefined, null]) equal(itemExitPathFor(p), '/history', String(p));
});

test('詳細・編集の「戻れない時」の行き先は itemExitPathFor（Pro+ の中で Pro+ のホームへ飛ばない）', () => {
  ok(read('history/item-detail.tsx').includes('router.replace(itemExitPathFor(pathname))'));
  ok(read('history/item-edit.tsx').includes('router.replace(itemExitPathFor(pathname))'));
  ok(!read('history/item-detail.tsx').includes('router.replace(itemStackBaseOf(pathname))'));
});

// ─── (2) ルートの組み方 ───────────────────────────────────────

const TABS = fileURLToPath(new URL('../app/(tabs)/', import.meta.url));
/** 記録になる 3 つの面の置き場（UX-02 U2） */
const RECORDS = `${TABS}(records)/`;
const read = (rel) => readFileSync(RECORDS + rel, 'utf8');

test('カレンダーは1つだけ：旧`(tabs)/calendar.tsx`が残っていない（下タブの二重生成を防ぐ）', () => {
  ok(!existsSync(TABS + 'calendar.tsx'));
  ok(!existsSync(RECORDS + 'calendar.tsx'));
  ok(existsSync(RECORDS + 'calendar/index.tsx'));
  ok(existsSync(RECORDS + 'calendar/_layout.tsx'));
});

test('記録になる 3 つの面は `(records)/` の下（UX-02 U2）。`(tabs)` の直下には残っていない', () => {
  const tabs = fileURLToPath(new URL('../app/(tabs)/', import.meta.url));
  for (const name of ['history', 'calendar', 'analytics.tsx']) {
    ok(!existsSync(tabs + name), `(tabs)/${name} が残っている`);
    ok(existsSync(`${tabs}(records)/${name}`), `(records)/${name} が無い`);
  }
});

test('下タブの構成（UX-02 U5）：記録の Tabs.Screen は `(records)` の 1 つ（最後の `trip` は U6 の隠した画面）。3 つの面は `(records)/_layout` に 1 つずつ', () => {
  const tabs = readFileSync(TABS + '_layout.tsx', 'utf8');
  const names = [...tabs.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);
  deepEqual(names, ['index', 'translation', 'converter', '(records)', 'settings', 'trip']);
  deepEqual([...read('_layout.tsx').matchAll(/<Tabs\.Screen name="([^"]+)"/g)].map((m) => m[1]), ['history', 'calendar', 'analytics']);
});

test('カレンダーのStack：詳細（戻るは「カレンダー」）・編集を登録し、直接開いてもカレンダー本体が下に入る', () => {
  const layout = read('calendar/_layout.tsx');
  ok(/<Stack\.Screen name="index"/.test(layout));
  // 同じ<Stack.Screen>のoptionsの中だけを見る（隣の画面の戻るタイトルにマッチしないように）
  ok(layout.includes('const t = useT();')); // t が辞書の関数であること
  // 画面の文言は辞書のキー経由（GX-07）。レイアウトがそのキーを使うことと、キーが指す日本語が従来と同じことの両方を固定する
  ok(/name="item-detail"\s*options=\{\{[^}]*headerBackTitle: t\('calendar\.backTitle'\)/.test(layout));
  ok(/name="item-edit"\s*options=\{\{[^}]*headerBackTitle: t\('itemDetail\.title'\)/.test(layout));
  const ja = readFileSync(new URL('../i18n/dict/ja.ts', import.meta.url), 'utf8');
  ok(ja.includes("'calendar.backTitle': 'カレンダー',"));
  ok(ja.includes("'itemDetail.title': '商品の詳細',"));
  ok(/anchor: 'index'/.test(layout));
});

test('カレンダーの詳細・編集は履歴と同じ画面の再export（別実装を持たない）', () => {
  ok(/export \{ default \} from '\.\.\/history\/item-detail';/.test(read('calendar/item-detail.tsx')));
  ok(/export \{ default \} from '\.\.\/history\/item-edit';/.test(read('calendar/item-edit.tsx')));
});

test('カレンダーの記録は自分のタブの詳細へpushし、履歴タブのURLへは行かない', () => {
  const calendar = read('calendar/index.tsx');
  ok(calendar.includes("pathname: '/calendar/item-detail'"));
  ok(!calendar.includes("'/history/item-detail'"));
  ok(!calendar.includes("'/history/item-edit'"));
});

test('詳細画面の「編集する」は、開いているタブのStackの編集画面へ（`/history/item-edit`を直書きしない）', () => {
  const detail = read('history/item-detail.tsx');
  ok(detail.includes('itemEditPathnameFor(pathname)'));
  ok(!detail.includes("pathname: '/history/item-edit'"));
});

test('履歴タブのStackは従来どおり（戻るは「履歴」）', () => {
  const layout = read('history/_layout.tsx');
  ok(layout.includes('const t = useT();')); // t が辞書の関数であること（Fable 5.2 の監査 nit）
  // 画面の文言は辞書のキー経由（GX-07）。レイアウトがそのキーを使うことと、キーが指す日本語が従来と同じことの両方を固定する
  ok(/name="item-detail"\s*options=\{\{[^}]*headerBackTitle: t\('history\.title'\)/.test(layout));
  ok(/name="item-edit"\s*options=\{\{[^}]*headerBackTitle: t\('itemDetail\.title'\)/.test(layout));
  const ja = readFileSync(new URL('../i18n/dict/ja.ts', import.meta.url), 'utf8');
  ok(ja.includes("'history.title': '履歴',"));
  ok(ja.includes("'itemDetail.title': '商品の詳細',"));
  ok(read('history/index.tsx').includes("pathname: '/history/item-detail'"));
});
