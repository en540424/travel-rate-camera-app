/**
 * U8：旅行 1 件の分類別の合計（`trip-category-totals.ts`）。本物の `migrateDatabase` と node:sqlite。
 * 分析の画面（`analytics.tsx`）と同じ道（読み取り → `SpendEntry` → `crossTripHomeTotals` → `summarizePeriodSpending` → `aggregateByCategory` →
 * `categoryTotalsFromMinor`）をここで別に組んで比べる（ハブは旅行の全部の期間。分析は期間を選ぶので、全部の日付が入る範囲で比べる）
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const Q = await import('./trip-category-totals.ts');
const H = await import('./history.ts');
const T = await import('./trips.ts');
const { aggregateByCategory, CATEGORIES } = await import('../../config/categories.ts');
const A = await import('../../utils/analytics-core.ts');
const HC = await import('../../utils/home-currency-core.ts');
const { rowToDateKey } = await import('../../utils/history-date-core.ts');

let seed = 1;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(rand() * list.length)];

async function newTrip(db, home) {
  return T.insertTrip(db, { name: home, budget_jpy: 1000, base_currency: home === 'USD' ? 'EUR' : 'USD', target_currency: home, manual_rate: 100 });
}

async function addRecord(db, tripId, { amount, purchased, category, entryDate = null }) {
  await db.runAsync(
    'INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, is_purchased, category, entry_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    'USD', 1, amount, 1, tripId, purchased, category, entryDate,
  );
}

async function analyticsWay(db, tripId) {
  const rows = (await H.getHistoryInDateKeyRange(db, { from: '2000-01-01', to: '2100-12-31' })).filter((r) => r.trip_id === tripId);
  const entries = rows.map((r) => ({
    dateKey: rowToDateKey(r), isPurchased: r.is_purchased === 1, jpyAmount: r.jpy_amount, category: r.category,
    homeCurrency: HC.normalizeHomeCurrency(r.home_currency),
  }));
  const home = HC.crossTripHomeTotals(rows, 'JPY');
  const summary = A.summarizePeriodSpending(entries, () => true, 'year', 2026, 1, { homeCurrency: home.primary, units: home.units });
  return { summary, rows: A.categoryTotalsFromMinor(aggregateByCategory(summary.categoryInputs), summary, home.units), home: home.primary, count: rows.length };
}

const CATS = [null, '', 'bogus', ...CATEGORIES.map((c) => c.id)];

test('分類別の合計が分析の画面と同じ（乱数の記録・円と小数の通貨・未分類と知らない分類・候補と購入済み・終了した旅行・500 件超・2 年にまたがる）', async () => {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const homes = ['JPY', 'USD', 'EUR', 'GBP', 'THB', 'KRW', 'TWD'];
  const trips = [];
  for (const home of homes) trips.push({ home, id: await newTrip(db, home) });
  for (const trip of trips) {
    const n = trip.home === 'USD' ? 620 : 40 + Math.floor(rand() * 60);
    for (let i = 0; i < n; i++) {
      await addRecord(db, trip.id, {
        amount: Math.round(rand() * 2_000_000) / pick([10, 100, 1000]),
        purchased: rand() < 0.7 ? 1 : 0,
        category: pick(CATS),
        entryDate: rand() < 0.3 ? pick(['2025-12-31', '2026-01-01', '2027-03-04']) : null,
      });
    }
  }
  await db.runAsync("UPDATE trips SET archived_at = datetime('now') WHERE id = ?", trips[1].id);
  for (const { id, home } of trips) {
    const got = await Q.getTripCategoryTotals(db, id);
    const want = await analyticsWay(db, id);
    assert.equal(got.tripId, id, home);
    assert.equal(got.currency, want.home, home);
    assert.deepEqual(got.rows, want.rows.map(({ id: c, total, count, share }) => ({ id: c, total, count, share })), home);
    assert.equal(got.purchasedTotal, want.summary.purchasedTotal, home);
    assert.equal(got.purchasedCount, want.summary.purchasedCount, home);
    assert.equal(got.uncategorizedCount, want.rows.find((r) => r.id === null)?.count ?? 0, home);
    assert.ok(got.uncategorizedCount > 0 && got.rows.length > 3, home);
    const budget = await H.getBudgetTotalsForTrip(db, id);
    assert.equal(got.purchasedTotal, budget.purchasedTotalJpy, `残り予算の合計と同じ ${home}`);
  }
});

test('小数の通貨は最小単位で足して額へ戻す・候補は数えない・ほかの旅行は混ざらない', async () => {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const usd = await newTrip(db, 'USD');
  const other = await newTrip(db, 'USD');
  await addRecord(db, usd, { amount: 0.1, purchased: 1, category: 'food' });
  await addRecord(db, usd, { amount: 0.2, purchased: 1, category: 'food' });
  await addRecord(db, usd, { amount: 99, purchased: 0, category: null });
  await addRecord(db, other, { amount: 500, purchased: 1, category: 'other' });
  await addRecord(db, null, { amount: 700, purchased: 1, category: 'other' });
  const got = await Q.getTripCategoryTotals(db, usd);
  assert.deepEqual(got.rows, [{ id: 'food', total: 0.3, count: 2, share: 1 }]);
  assert.equal(got.purchasedTotal, 0.3);
  assert.equal(got.uncategorizedCount, 0);
});

test('記録が無い旅行は空・旅行の行が無ければ null・読めなければ投げる', async () => {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const id = await newTrip(db, 'JPY');
  assert.deepEqual(await Q.getTripCategoryTotals(db, id), { tripId: id, currency: 'JPY', rows: [], purchasedTotal: 0, purchasedCount: 0, uncategorizedCount: 0 });
  assert.equal(await Q.getTripCategoryTotals(db, 999), null);
  await db.execAsync('DROP TABLE conversion_history');
  await assert.rejects(Q.getTripCategoryTotals(db, id));
});

test('分析の画面は、同じ部品を同じ順で使っている（画面の数え方が変わったら、こちらも見直す）', () => {
  const src = readFileSync(new URL('../../app/(tabs)/(records)/analytics.tsx', import.meta.url), 'utf8');
  assert.match(src, /categoryTotalsFromMinor\(aggregateByCategory\(summary\.categoryInputs\), summary, primaryUnits\)/);
  assert.match(src, /\{ homeCurrency: primaryHome, units: primaryUnits \}/);
  assert.match(src, /isPurchased: row\.is_purchased === 1/);
  assert.match(src, /SHOW_PRO && isPro/);
});
