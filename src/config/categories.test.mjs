/**
 * `config/categories.ts`の検証（`node --test src/config/categories.test.mjs`）。
 *
 * 最重要の観点は「DBへ保存するのは英字id」であること。日本語ラベルが保存値として
 * 漏れ出すと、ラベルを言い換えた瞬間に既存recordが孤児になる（一方通行の事故）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { ja } from '../i18n/dict/ja.ts';
import {
  CATEGORIES,
  UNCATEGORIZED_LABEL_KEY,
  aggregateByCategory,
  categoryLabelKey,
  isCategoryId,
  normalizeCategoryId,
} from './categories.ts';

// 表示名は辞書（GX-07）。キーが指す ja の値が従来の日本語ラベルと同じであることを、ここで固定する
const jaLabel = (key) => ja[key];

test('CATEGORIES: 想定6カテゴリーを定義順で持つ', () => {
  deepEqual(
    CATEGORIES.map((c) => c.id),
    ['food', 'souvenir', 'clothing', 'transport', 'entertainment', 'other'],
  );
  deepEqual(
    CATEGORIES.map((c) => jaLabel(c.labelKey)),
    ['食事', 'お土産', '衣類', '交通', '娯楽', 'その他'],
  );
  deepEqual(
    CATEGORIES.map((c) => c.labelKey),
    ['category.food', 'category.souvenir', 'category.clothing', 'category.transport', 'category.entertainment', 'category.other'],
  );
});

test('CATEGORIES: 表示名はソースに日本語を持たず、辞書のキーだけを持つ（保存値のidとも別）', () => {
  for (const c of CATEGORIES) {
    ok(!('label' in c), `id "${c.id}" に label（文字列）が残っている`);
    equal(typeof jaLabel(c.labelKey), 'string');
  }
});

test('CATEGORIES: idは全て英字slug（日本語ラベルをidにしない）', () => {
  for (const c of CATEGORIES) {
    ok(/^[a-z]+$/.test(c.id), `id "${c.id}" が英小文字のみではない`);
  }
});

test('CATEGORIES: idが重複していない', () => {
  equal(new Set(CATEGORIES.map((c) => c.id)).size, CATEGORIES.length);
});

test('isCategoryId: 既知のidだけtrue', () => {
  equal(isCategoryId('food'), true);
  equal(isCategoryId('other'), true);
  equal(isCategoryId('unknown'), false);
  equal(isCategoryId('食事'), false); // 日本語ラベルはidではない
  equal(isCategoryId(''), false);
  equal(isCategoryId(null), false);
  equal(isCategoryId(undefined), false);
});

test('normalizeCategoryId: 未知・未設定はnullへ寄せる', () => {
  equal(normalizeCategoryId('souvenir'), 'souvenir');
  equal(normalizeCategoryId('legacy_removed_category'), null);
  equal(normalizeCategoryId(null), null);
  equal(normalizeCategoryId(undefined), null);
  equal(normalizeCategoryId(''), null);
});

test('categoryLabelKey: idを辞書キー経由で日本語ラベルへ変換する', () => {
  equal(jaLabel(categoryLabelKey('food')), '食事');
  equal(jaLabel(categoryLabelKey('souvenir')), 'お土産');
  equal(jaLabel(categoryLabelKey('clothing')), '衣類');
  equal(jaLabel(categoryLabelKey('transport')), '交通');
  equal(jaLabel(categoryLabelKey('entertainment')), '娯楽');
  equal(jaLabel(categoryLabelKey('other')), 'その他');
});

test('categoryLabelKey: 未設定・未知の値は「未分類」（「その他」に寄せない）', () => {
  equal(categoryLabelKey(null), UNCATEGORIZED_LABEL_KEY);
  equal(categoryLabelKey(undefined), UNCATEGORIZED_LABEL_KEY);
  equal(categoryLabelKey('unknown'), UNCATEGORIZED_LABEL_KEY);
  equal(UNCATEGORIZED_LABEL_KEY, 'category.uncategorized');
  equal(jaLabel(UNCATEGORIZED_LABEL_KEY), '未分類');
  // 「その他」は選んだ結果であり、未分類とは別物であることを明示的に固定する
  ok(categoryLabelKey('other') !== categoryLabelKey(null));
  ok(jaLabel(categoryLabelKey('other')) !== jaLabel(categoryLabelKey(null)));
});

test('aggregateByCategory: カテゴリー別に件数と金額合計を出す', () => {
  const rows = aggregateByCategory([
    { category: 'food', jpyAmount: 1000 },
    { category: 'food', jpyAmount: 500 },
    { category: 'souvenir', jpyAmount: 2000 },
  ]);
  deepEqual(
    rows.map((r) => ({ id: r.id, total: r.total, count: r.count })),
    [
      { id: 'souvenir', total: 2000, count: 1 },
      { id: 'food', total: 1500, count: 2 },
    ],
  );
});

test('aggregateByCategory: 金額合計の降順で並ぶ', () => {
  const rows = aggregateByCategory([
    { category: 'food', jpyAmount: 100 },
    { category: 'transport', jpyAmount: 900 },
    { category: 'clothing', jpyAmount: 500 },
  ]);
  deepEqual(rows.map((r) => r.id), ['transport', 'clothing', 'food']);
});

test('aggregateByCategory: 同額はCATEGORIESの定義順で安定する', () => {
  const rows = aggregateByCategory([
    { category: 'entertainment', jpyAmount: 300 },
    { category: 'food', jpyAmount: 300 },
    { category: 'clothing', jpyAmount: 300 },
  ]);
  // 定義順は food(0) → clothing(2) → entertainment(4)
  deepEqual(rows.map((r) => r.id), ['food', 'clothing', 'entertainment']);
});

test('aggregateByCategory: 構成比（share）は金額比で0〜1', () => {
  const rows = aggregateByCategory([
    { category: 'food', jpyAmount: 750 },
    { category: 'souvenir', jpyAmount: 250 },
  ]);
  equal(rows[0].share, 0.75);
  equal(rows[1].share, 0.25);
  equal(rows.reduce((sum, r) => sum + r.share, 0), 1);
});

test('aggregateByCategory: 合計0円でもshareは0（0除算しない）', () => {
  const rows = aggregateByCategory([
    { category: 'food', jpyAmount: 0 },
    { category: 'souvenir', jpyAmount: 0 },
  ]);
  equal(rows.length, 2);
  for (const r of rows) equal(r.share, 0);
});

test('aggregateByCategory: nullは「未分類」として独立集計する（その他と統合しない）', () => {
  const rows = aggregateByCategory([
    { category: null, jpyAmount: 1000 },
    { category: 'other', jpyAmount: 1000 },
  ]);
  equal(rows.length, 2);
  const uncategorized = rows.find((r) => r.id === null);
  const other = rows.find((r) => r.id === 'other');
  equal(uncategorized.labelKey, 'category.uncategorized');
  equal(other.labelKey, 'category.other');
  equal(jaLabel(uncategorized.labelKey), '未分類');
  equal(jaLabel(other.labelKey), 'その他');
  equal(uncategorized.count, 1);
  equal(other.count, 1);
});

test('aggregateByCategory: 未分類は同額でも常に最後に並ぶ', () => {
  const rows = aggregateByCategory([
    { category: null, jpyAmount: 500 },
    { category: 'food', jpyAmount: 500 },
  ]);
  deepEqual(rows.map((r) => r.id), ['food', null]);
});

test('aggregateByCategory: 未知のカテゴリー値は未分類へ寄せる', () => {
  const rows = aggregateByCategory([
    { category: 'legacy_removed', jpyAmount: 100 },
    { category: undefined, jpyAmount: 200 },
  ]);
  equal(rows.length, 1);
  equal(rows[0].id, null);
  equal(rows[0].count, 2);
  equal(rows[0].total, 300);
});

test('aggregateByCategory: 空入力は空配列（0円の行で埋めない）', () => {
  deepEqual(aggregateByCategory([]), []);
});

test('aggregateByCategory: 数値でない金額は0として扱い、集計を壊さない', () => {
  const rows = aggregateByCategory([
    { category: 'food', jpyAmount: Number.NaN },
    { category: 'food', jpyAmount: 100 },
  ]);
  equal(rows.length, 1);
  equal(rows[0].total, 100);
  equal(rows[0].count, 2); // 件数としては数える
});
