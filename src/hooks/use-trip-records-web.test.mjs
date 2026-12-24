// PP-19：Web 版の `useTripRecords` の読み方（`use-trip-records-web-core.ts`）。native 版（SQL）と同じ並び・上限・`home_currency`
import { deepEqual, equal, match, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { TRIP_RECORDS_LIMIT, webTripRecords } = await import('./use-trip-records-web-core.ts');

const rec = (id, trip_id, created_at, o = {}) => ({ id, trip_id, created_at, currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, ...o });
const trips = JSON.stringify([{ id: 1, target_currency: 'JPY' }, { id: 2, target_currency: 'USD' }]);
const read = (rows, ids, t = trips) => webTripRecords(JSON.stringify(rows), t, ids);

test('指定した旅行の分だけ・渡した旅行の順・旅行の中は新しい順', () => {
  const rows = [rec(1, 1, '2026-12-01 00:00:00'), rec(2, 2, '2026-12-05 00:00:00'), rec(3, 1, '2026-12-03 00:00:00'), rec(4, 3, '2026-12-09 00:00:00'), rec(5, null, '2026-12-09 00:00:00')];
  deepEqual(read(rows, [1, 2]).map((r) => r.id), [3, 1, 2]);
  deepEqual(read(rows, [9]), []);
  deepEqual(read(rows, []), []);
});

test('home_currency は記録の旅行の基準通貨（旅行が読めなければ JPY）・欄の欠けた行は Web の他の読み方と同じ形になる', () => {
  const rows = [rec(1, 1, 'a'), rec(2, 2, 'b', { home_currency: 'EUR' })];
  deepEqual(read(rows, [1, 2]).map((r) => r.home_currency), ['JPY', 'USD']);
  deepEqual(read(rows, [2], null).map((r) => r.home_currency), ['JPY']);
  deepEqual(read(rows, [2], '{broken').map((r) => r.home_currency), ['JPY']);
  const [one] = read([{ id: 7, trip_id: 1 }], [1]);
  deepEqual([one.memo, one.is_purchased, one.rate_source, one.created_utc_offset_min], [null, 0, null, null]);
});

test('上限は旅行ごとに 500 件（native 版と同じ値）・新しい方を残す', () => {
  match(readFileSync(new URL('./use-trip-records.ts', import.meta.url), 'utf8'), /const LIMIT_PER_TRIP = 500;/);
  equal(TRIP_RECORDS_LIMIT, 500);
  const rows = [1, 2].flatMap((trip) => Array.from({ length: 501 }, (_, i) => rec(trip * 1000 + i, trip, String(i).padStart(4, '0'))));
  const got = read(rows, [1, 2]);
  deepEqual([got.length, got[0].id, got[499].id, got[500].id], [1000, 1500, 1001, 2500]);
});

test('記録が無ければ 0 件・読めない記録は 0 件にせず投げる', () => {
  deepEqual(webTripRecords(null, trips, [1]), []);
  throws(() => webTripRecords('{broken', trips, [1]));
  throws(() => webTripRecords('{"a":1}', trips, [1]));
});

test('Web 版の部品は読むだけ（localStorage へ書かない・SQLite を読み込まない）', () => {
  const src = readFileSync(new URL('./use-trip-records.web.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  equal(/setItem|removeItem|\.clear\(|expo-sqlite/.test(src), false);
});
