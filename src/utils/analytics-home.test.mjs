/**
 * 分析の集計を基準通貨ごとに分ける（GX-06 S4・S5・設計書 `design/gx05-home-currency-design.md` §5・§12-2 S4）。
 * `analytics-core.ts` の `summarizePeriodSpending` の `options`（`homeCurrency`・`units`）と `categoryTotalsFromMinor`。
 *   1. 記録がすべて円なら、`{ homeCurrency: 'JPY' }` を渡しても渡さない時と同じ結果（形も値も。.5・NaN・Infinity を含む）
 *   2. 違う基準通貨の記録は足さない（数えない）
 *   3. 小数の基準通貨は最小単位の整数で足す（0.1+0.2 → 0.3、1.005 → 1件 1.01）。購入済み合計＝棒の合計＝カテゴリー別の合計
 */
import { deepEqual, equal, ok, strictEqual } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { aggregateByCategory } from '../config/categories.ts';
import { categoryTotalsFromMinor, summarizePeriodSpending } from './analytics-core.ts';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { budgetUnitsForHome, minorUnitsFor } = await import('./home-currency-core.ts');

/** 再現できる疑似乱数（mulberry32） */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EDGE_AMOUNTS = [0, 0.5, 1.5, 2.5, -0.5, 1980.5, 61.49999999999999, 0.1, 0.2, 1.005, NaN, Infinity, -Infinity, 1e9 + 0.5];
const CATEGORIES = [null, 'food', 'souvenir', 'unknown-category', 'transport', ''];
const YEAR = 2026;

function randomEntries(rand, n, homes) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const m = 1 + Math.floor(rand() * 12);
    const d = 1 + Math.floor(rand() * 28);
    const y = rand() < 0.9 ? YEAR : YEAR - 1;
    const amount =
      rand() < 0.3 ? EDGE_AMOUNTS[Math.floor(rand() * EDGE_AMOUNTS.length)] : Math.round(rand() * 2_000_000) / 100;
    const entry = {
      dateKey: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      isPurchased: rand() < 0.6,
      jpyAmount: amount,
      category: CATEGORIES[Math.floor(rand() * CATEGORIES.length)],
    };
    if (homes) entry.homeCurrency = homes[Math.floor(rand() * homes.length)];
    out.push(entry);
  }
  return out;
}

const PERIODS = [
  { kind: 'year', isIn: (k) => k.startsWith(`${YEAR}-`), month: 1 },
  { kind: 'month', isIn: (k) => k.startsWith(`${YEAR}-03-`), month: 3 },
  { kind: 'none', isIn: (k) => k === `${YEAR}-03-14`, month: 3 },
];

test('記録がすべて円：{ homeCurrency: "JPY" } と units 無しは、options 無しと同じ結果（形も値も）', () => {
  const rand = rng(20261130);
  for (let round = 0; round < 60; round++) {
    // homeCurrency の無い記録（今の呼び出し）と 'JPY' の付いた記録の両方
    const entries = randomEntries(rand, 1 + Math.floor(rand() * 80), round % 2 === 0 ? null : ['JPY']);
    for (const p of PERIODS) {
      const base = summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month);
      deepEqual(summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month, { homeCurrency: 'JPY' }), base);
      deepEqual(
        summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month, {
          homeCurrency: 'JPY',
          units: budgetUnitsForHome('JPY'),
        }),
        base,
      );
      deepEqual(summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month, {}), base);
      ok(!('categoryInputsInMinorUnits' in base));
      // カテゴリー別も同じ配列のまま
      const rows = aggregateByCategory(base.categoryInputs);
      strictEqual(categoryTotalsFromMinor(rows, base, undefined), rows);
    }
  }
});

test('端の額（.5・NaN・Infinity）だけの円の記録でも同じ', () => {
  const entries = EDGE_AMOUNTS.flatMap((a, i) => [
    { dateKey: `${YEAR}-03-${String((i % 28) + 1).padStart(2, '0')}`, isPurchased: true, jpyAmount: a, category: null },
    { dateKey: `${YEAR}-03-14`, isPurchased: false, jpyAmount: a, category: 'food', homeCurrency: 'JPY' },
  ]);
  for (const p of PERIODS) {
    deepEqual(
      summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month, { homeCurrency: 'JPY' }),
      summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month),
    );
  }
});

test('options 無しの時は、homeCurrency の付いた円以外の記録も今までどおり数える（絞り込みは指定した時だけ）', () => {
  const entries = [
    { dateKey: `${YEAR}-03-01`, isPurchased: true, jpyAmount: 100, category: null, homeCurrency: 'USD' },
    { dateKey: `${YEAR}-03-02`, isPurchased: true, jpyAmount: 200, category: null, homeCurrency: 'JPY' },
  ];
  const s = summarizePeriodSpending(entries, () => true, 'month', YEAR, 3);
  equal(s.purchasedTotal, 300);
  equal(s.purchasedCount, 2);
});

test('違う基準通貨の記録は足さない：指定した通貨の記録だけの集計と同じ', () => {
  const rand = rng(7);
  for (let round = 0; round < 40; round++) {
    const entries = randomEntries(rand, 1 + Math.floor(rand() * 60), ['JPY', 'USD', 'KRW', 'EUR']);
    for (const home of ['JPY', 'USD', 'KRW', 'EUR', 'GBP']) {
      const units = budgetUnitsForHome(home);
      const only = entries.filter((e) => e.homeCurrency === home).map(({ homeCurrency: _h, ...e }) => e);
      for (const p of PERIODS) {
        const got = summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month, { homeCurrency: home, units });
        const want = summarizePeriodSpending(only, p.isIn, p.kind, YEAR, p.month, { units });
        deepEqual(got, want, `${home} ${p.kind}`);
        equal(got.totalCount, only.filter((e) => p.isIn(e.dateKey)).length);
      }
    }
  }
});

test('homeCurrency の無い記録は円として扱う（指定が USD なら数えない・JPY なら数える）', () => {
  const entries = [{ dateKey: `${YEAR}-03-01`, isPurchased: true, jpyAmount: 5, category: null }];
  equal(summarizePeriodSpending(entries, () => true, 'none', YEAR, 3, { homeCurrency: 'USD' }).totalCount, 0);
  equal(summarizePeriodSpending(entries, () => true, 'none', YEAR, 3, { homeCurrency: 'JPY' }).totalCount, 1);
});

test('小数の基準通貨：最小単位の整数で足す（0.1+0.2 → 0.3、1.005 は1件 1.01）', () => {
  const units = minorUnitsFor('USD');
  const mk = (day, amount, purchased = true, category = null) => ({
    dateKey: `${YEAR}-03-${String(day).padStart(2, '0')}`,
    isPurchased: purchased,
    jpyAmount: amount,
    category,
    homeCurrency: 'USD',
  });
  const s1 = summarizePeriodSpending([mk(1, 0.1), mk(1, 0.2)], () => true, 'month', YEAR, 3, { homeCurrency: 'USD', units });
  strictEqual(s1.purchasedTotal, 0.3);
  strictEqual(s1.buckets[0].amount, 0.3);
  const s2 = summarizePeriodSpending([mk(2, 1.005), mk(2, 1.005), mk(3, 1.005, false)], () => true, 'month', YEAR, 3, {
    homeCurrency: 'USD',
    units,
  });
  strictEqual(s2.purchasedTotal, 2.02);
  strictEqual(s2.candidateTotal, 1.01);
  strictEqual(s2.buckets[1].amount, 2.02);
  equal(s2.categoryInputsInMinorUnits, true);
  deepEqual(
    s2.categoryInputs.map((c) => c.jpyAmount),
    [101, 101],
  );
  const rows = categoryTotalsFromMinor(aggregateByCategory(s2.categoryInputs), s2, units);
  deepEqual(
    rows.map((r) => [r.id, r.total, r.count, r.share]),
    [[null, 2.02, 2, 1]],
  );
  // NaN・Infinity は 0
  const s3 = summarizePeriodSpending([mk(4, NaN), mk(4, Infinity), mk(4, 0.01)], () => true, 'month', YEAR, 3, {
    homeCurrency: 'USD',
    units,
  });
  strictEqual(s3.purchasedTotal, 0.01);
  equal(s3.purchasedCount, 3);
});

test('小数の基準通貨：購入済み合計＝棒の合計＝カテゴリー別の合計（最小単位で比べる）', () => {
  const rand = rng(424242);
  for (const home of ['USD', 'EUR', 'GBP', 'THB']) {
    const units = minorUnitsFor(home);
    for (let round = 0; round < 30; round++) {
      const entries = randomEntries(rand, 1 + Math.floor(rand() * 80), [home, 'JPY']);
      for (const p of PERIODS.filter((x) => x.kind !== 'none')) {
        const s = summarizePeriodSpending(entries, p.isIn, p.kind, YEAR, p.month, { homeCurrency: home, units });
        const totalMinor = units.toMinor(s.purchasedTotal);
        ok(Number.isInteger(totalMinor));
        // 最小単位の整数を額へ戻した値なので、往復しても同じ整数
        equal(units.fromMinor(totalMinor), s.purchasedTotal);
        // 棒（対象の年・月の外の記録は棒に入らないので、期間＝棒の範囲になる period だけで比べる）
        const bucketMinor = s.buckets.reduce((sum, b) => sum + units.toMinor(b.amount), 0);
        equal(bucketMinor, totalMinor, `${home} buckets`);
        // カテゴリー別：最小単位の整数のまま集計した合計
        const catRows = aggregateByCategory(s.categoryInputs);
        ok(catRows.every((r) => Number.isInteger(r.total)));
        equal(
          catRows.reduce((sum, r) => sum + r.total, 0),
          totalMinor,
          `${home} categories`,
        );
        // 額へ戻した各行も、最小単位へ戻せば同じ整数
        const shown = categoryTotalsFromMinor(catRows, s, units);
        deepEqual(
          shown.map((r) => units.toMinor(r.total)),
          catRows.map((r) => r.total),
        );
        deepEqual(
          shown.map((r) => [r.id, r.count, r.share]),
          catRows.map((r) => [r.id, r.count, r.share]),
        );
      }
    }
  }
});
