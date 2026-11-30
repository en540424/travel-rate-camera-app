/**
 * 分析・カレンダーの画面の計算（GX-06 S4・S5。Fable 5.2 の監査 SF1：画面の式をテストできる関数へ移した）。
 *   1. 分析の旅行別（`rowsInPeriod`＋`crossTripHomeTotals`＋`tripPurchasedSummary`）：全記録が円なら、変更前の
 *      `analytics.tsx`（98059d4）の式（`toRecordJpy` で足して purchased の降順の安定ソート）と同じ値・同じ並び
 *   2. 他の基準通貨の旅行は通貨ごとにまとめる（主な通貨 → `homeTotalsByCurrency` の順 → 金額の降順）
 *   3. カレンダーの月合計・日の組：全記録が円なら `sumBudgetTotals` と同じ
 */
import { deepEqual, equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { rowsInPeriod } from './analytics-core.ts';
import { matchesPeriod, rowToDateKey } from './history-date-core.ts';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./home-currency-core.ts');
const { sumBudgetTotals, toRecordJpy } = await import('./budget-core.ts');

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

/** 同額の合計が多く出るように、少ない種類の額から選ぶ */
const AMOUNTS = [100, 100, 200, 300, 0, 0.5, 1.5, 99.5, 61.49999999999999, NaN, Infinity, 150.4];
const HOMES_JPY = ['JPY', undefined, '', 'jpy'];

function makeData(rand, { homes = null } = {}) {
  const tripCount = 1 + Math.floor(rand() * 8);
  const tripMap = new Map();
  for (let id = 1; id <= tripCount; id++) {
    const home = homes ? homes[Math.floor(rand() * homes.length)] : HOMES_JPY[Math.floor(rand() * HOMES_JPY.length)];
    tripMap.set(id, { name: `trip${id}`, base_currency: ['USD', 'KRW', 'JPY'][id % 3], target_currency: home });
  }
  const history = [];
  const n = Math.floor(rand() * 60);
  for (let i = 0; i < n; i++) {
    // 旅行なし・見つからない旅行（id = tripCount + 1）も混ぜる
    const r = rand();
    const tripId = r < 0.1 ? null : r < 0.15 ? tripCount + 1 : 1 + Math.floor(rand() * tripCount);
    const trip = tripId == null ? undefined : tripMap.get(tripId);
    const m = 1 + Math.floor(rand() * 3);
    const d = 1 + Math.floor(rand() * 28);
    history.push({
      id: i + 1,
      trip_id: tripId,
      entry_date: `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      created_at: `2026-0${m}-01 00:00:${String(i % 60).padStart(2, '0')}`,
      is_purchased: rand() < 0.7 ? 1 : 0,
      jpy_amount: AMOUNTS[Math.floor(rand() * AMOUNTS.length)],
      category: null,
      // SQL の COALESCE と同じ：旅行が無い・見つからない記録は 'JPY'
      home_currency: C.normalizeHomeCurrency(trip ? trip.target_currency : 'JPY'),
    });
  }
  return { history, tripMap };
}

/** 98059d4 の `analytics.tsx` の旅行別の式の写し */
function legacyTripSummary(history, tripMap, isIn) {
  const map = new Map();
  for (const row of history) {
    if (row.trip_id === null || row.is_purchased !== 1) continue;
    if (!isIn(rowToDateKey(row))) continue;
    const trip = tripMap.get(row.trip_id);
    if (!trip) continue;
    if (!map.has(row.trip_id)) {
      map.set(row.trip_id, { name: trip.name, currency: trip.base_currency, purchased: 0, count: 0 });
    }
    const entry = map.get(row.trip_id);
    entry.purchased += toRecordJpy(row.jpy_amount);
    entry.count++;
  }
  return Array.from(map.values()).sort((a, b) => b.purchased - a.purchased);
}

/** 今の `analytics.tsx` の組み立て */
function screenTripSummary(history, tripMap, isIn, fallback) {
  const entries = history.map((row) => ({ dateKey: rowToDateKey(row) }));
  const inPeriod = rowsInPeriod(history, entries, isIn);
  const { primary } = C.crossTripHomeTotals(inPeriod, fallback);
  return C.tripPurchasedSummary(inPeriod, tripMap, primary);
}

const PERIODS = [
  (k) => matchesPeriod(k, 'year', 2026, 1, '2026-02-14'),
  (k) => matchesPeriod(k, 'month', 2026, 2, '2026-02-14'),
  (k) => matchesPeriod(k, 'today', 2026, 2, '2026-02-14'),
];

test('分析の旅行別：全記録が円なら、変更前の式と同じ値・同じ並び（同額を多く含む乱数）', () => {
  const rand = rng(98059);
  let tied = 0;
  for (let round = 0; round < 400; round++) {
    const { history, tripMap } = makeData(rand);
    for (const isIn of PERIODS) {
      const want = legacyTripSummary(history, tripMap, isIn);
      const got = screenTripSummary(history, tripMap, isIn, round % 2 ? 'JPY' : undefined);
      deepEqual(
        got.map(({ name, currency, purchased, count }) => ({ name, currency, purchased, count })),
        want,
      );
      equal(got.every((t) => t.home === 'JPY'), true);
      for (let i = 1; i < want.length; i++) if (want[i].purchased === want[i - 1].purchased) tied++;
    }
  }
  // 同額の並び（安定ソート）を実際に確かめていること
  equal(tied > 100, true);
});

test('分析の旅行別：他の基準通貨の旅行は通貨ごとにまとめる（主な通貨 → homeTotalsByCurrency の順 → 金額の降順）', () => {
  const trips = new Map([
    [1, { name: 'jp-a', base_currency: 'USD', target_currency: 'JPY' }],
    [2, { name: 'us-a', base_currency: 'JPY', target_currency: 'USD' }],
    [3, { name: 'jp-b', base_currency: 'KRW', target_currency: 'JPY' }],
    [4, { name: 'kr-a', base_currency: 'USD', target_currency: 'KRW' }],
    [5, { name: 'us-b', base_currency: 'EUR', target_currency: 'USD' }],
  ]);
  const row = (trip_id, jpy_amount, is_purchased = 1) => ({
    trip_id,
    jpy_amount,
    is_purchased,
    created_at: 't',
    home_currency: trips.get(trip_id).target_currency,
  });
  // JPY 4件・USD 3件・KRW 1件 → 主な通貨 JPY、他は USD → KRW
  const rows = [row(1, 100), row(1, 100), row(3, 5000), row(3, 1, 0), row(4, 999999), row(2, 0.1), row(2, 0.2), row(5, 1.005)];
  const primary = C.crossTripHomeTotals(rows, undefined).primary;
  equal(primary, 'JPY');
  deepEqual(
    C.tripPurchasedSummary(rows, trips, primary).map((t) => [t.name, t.home, t.purchased, t.count]),
    [
      ['jp-b', 'JPY', 5000, 1],
      ['jp-a', 'JPY', 200, 2],
      ['us-b', 'USD', 1.01, 1],
      ['us-a', 'USD', 0.3, 2],
      ['kr-a', 'KRW', 999999, 1],
    ],
  );
});

test('カレンダー：全記録が円なら月合計は sumBudgetTotals(monthRows)、他の通貨は空、日の組も sumBudgetTotals(rows)', () => {
  const rand = rng(1130);
  for (let round = 0; round < 300; round++) {
    const { history } = makeData(rand);
    for (const fallback of [undefined, 'JPY', 'USD']) {
      const got = C.crossTripHomeTotals(history, fallback);
      deepEqual(got.totals, sumBudgetTotals(history));
      deepEqual(got.others, []);
      equal(got.units === undefined, got.primary === 'JPY');
      equal(got.primary, history.length === 0 ? C.normalizeHomeCurrency(fallback) : 'JPY');
    }
    const groups = new Map();
    for (const r of history) {
      const key = r.trip_id ?? null;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    for (const rows of groups.values()) {
      const g = C.tripGroupHomeTotals(rows);
      equal(g.home, 'JPY');
      deepEqual(g.totals, sumBudgetTotals(rows));
    }
  }
});

test('カレンダー：通貨が混ざる月は主な通貨の記録だけを足し、他は通貨ごと。日の組は組の通貨の桁で足す', () => {
  const rows = [
    { home_currency: 'USD', created_at: 'a', jpy_amount: 0.1, is_purchased: 1 },
    { home_currency: 'USD', created_at: 'b', jpy_amount: 0.2, is_purchased: 1 },
    { home_currency: 'JPY', created_at: 'c', jpy_amount: 1000.5, is_purchased: 1 },
  ];
  const got = C.crossTripHomeTotals(rows, 'JPY');
  equal(got.primary, 'USD');
  deepEqual(got.totals, { candidateCount: 0, candidateTotalJpy: 0, purchasedCount: 2, purchasedTotalJpy: 0.3 });
  deepEqual(got.others, [
    { currency: 'JPY', count: 1, totals: { candidateCount: 0, candidateTotalJpy: 0, purchasedCount: 1, purchasedTotalJpy: 1001 } },
  ]);
  deepEqual(C.tripGroupHomeTotals(rows.slice(0, 2)), {
    home: 'USD',
    totals: { candidateCount: 0, candidateTotalJpy: 0, purchasedCount: 2, purchasedTotalJpy: 0.3 },
  });
  deepEqual(C.tripGroupHomeTotals([]).home, 'JPY');
});
