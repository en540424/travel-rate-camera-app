/**
 * W-09：旅行への反映の判断（`fx-apply-core.ts`）。設計書 §4-9「成功の後」・§4-7-3・§4-3・合格の線 5・条件④。
 * 表で確かめる：使用中（`is_active === 1`・アーカイブでない）だけ・自動（R4・R5）だけ・国内・手動・R3 は書かない・急変は確認・
 * 取得日時は決まった形に揃える（揃えられなければ書かない）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { A, CUR, FETCHED, NOW, SNAP, autoVal } from './fx-w09-kit.test.mjs';

const AP = await import('./fx-apply-core.ts');
const RESP = await import('./fx-response-core.ts');

const snapshot = (over = {}, rates = {}) => ({
  schema: 1,
  base: 'USD',
  provider: 'frankfurter',
  via: 'relay',
  fetchedAt: '2026-12-03T11:55:00.000Z',
  receivedAt: NOW.toISOString(),
  rates: {
    USD: { rate: 1, date: '2026-12-03' },
    JPY: { rate: 150, date: '2026-12-03' },
    KRW: { rate: 1500, date: '2026-12-02' },
    EUR: { rate: 0.75, date: '2026-12-03' },
    ...rates,
  },
  suspect: [],
  ...over,
});
const trip = (over = {}) => ({
  id: 1, name: 't', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, is_active: 1, archived_at: null,
  rate_mode: 'auto', auto_rate: 149, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-02', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: '2026-12-02T10:00:00.000Z',
  ...over,
});

test('使用中の旅行だけ：is_active === 1 でアーカイブでない最初の1件。無ければ書かない（先頭へ落ちない）', () => {
  equal(AP.findActiveTrip([]), null);
  equal(AP.findActiveTrip([trip({ id: 1, is_active: 0 })]), null, '使用中が無ければ先頭へ落ちない');
  equal(AP.findActiveTrip([trip({ id: 1, is_active: 1, archived_at: '2026-12-01' })]), null);
  equal(AP.findActiveTrip([trip({ id: 1, is_active: 0 }), trip({ id: 2, is_active: 1 })]).id, 2);
  equal(AP.findActiveTrip([trip({ id: 1, is_active: '1' }), trip({ id: 2, is_active: true })]), null, '1 だけ');
  equal(AP.findActiveTrip([null, trip({ id: 3 })]).id, 3);
  deepEqual(AP.planTripAutoApply([], snapshot(), NOW), { action: 'skip', reason: 'no_active_trip', tripId: null });
  deepEqual(AP.planTripAutoApply([trip({ is_active: 0 })], snapshot(), NOW), { action: 'skip', reason: 'no_active_trip', tripId: null });
});

test('書かない旅行：手動・国内・R3（自動に手入力の値）・方式が NULL・方式が AUTO（大文字）', () => {
  const cases = [
    ['手動', trip({ rate_mode: 'manual', manual_rate: 150, auto_rate: null })],
    ['方式 NULL（旧い行）', trip({ rate_mode: null, manual_rate: 150 })],
    ['AUTO（大文字は手動）', trip({ rate_mode: 'AUTO' })],
    ['国内（L＝H）', trip({ base_currency: 'JPY', target_currency: 'JPY', rate_mode: null })],
    ['国内で方式 auto', trip({ base_currency: 'USD', target_currency: 'USD' })],
    ['R3：自動の行に手入力の値', trip({ manual_rate: 140 })],
  ];
  for (const [label, t] of cases) {
    const plan = AP.planTripAutoApply([t], snapshot(), NOW);
    deepEqual(plan, { action: 'skip', reason: 'not_auto', tripId: 1 }, label);
    equal(AP.isActiveTripAuto([t], NOW), false, label);
  }
  equal(AP.isActiveTripAuto([], NOW), false);
  equal(AP.isActiveTripAuto([trip({ is_active: 0 })], NOW), false, '使用中でない自動の旅行');
  equal(AP.isActiveTripAuto([trip()], NOW), true);
  equal(AP.isActiveTripAuto([trip({ auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_fetched_at: null })], NOW), true, 'R4（値なし）も自動');
});

test('書く旅行：自動（R5）・値なし（R4）・組が違う値（R4）。値は pairFromSnapshot の値で、取得日時は決まった形', () => {
  const snap = snapshot();
  const expected = SNAP.pairFromSnapshot(snap, 'USD', 'JPY');
  for (const t of [
    trip(),
    trip({ auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }),
    trip({ auto_rate_local: 'KRW' }), // 組が違う（INV-22）
  ]) {
    const plan = AP.planTripAutoApply([t], snap, NOW);
    equal(plan.action, 'write');
    equal(plan.tripId, 1);
    deepEqual(plan.value, expected);
    ok(A.isStrictFetchedAt(plan.value.fetchedAt));
  }
  // KRW → EUR（円でない基準通貨）
  const k = AP.planTripAutoApply([trip({ base_currency: 'KRW', target_currency: 'EUR', auto_rate_local: 'KRW', auto_rate_home: 'EUR', auto_rate: 0.0005 })], snap, NOW);
  equal(k.action, 'write');
  deepEqual(k.value, SNAP.pairFromSnapshot(snap, 'KRW', 'EUR'));
  equal(k.value.rate, 0.75 / 1500);
  equal(k.value.date, '2026-12-02', '2つの日付の古い方');
});

test('取得日時を決まった形に揃えてから書く（条件④）：+00:00・秒なし・小数なし・小数が長い。揃えられなければ書かない', () => {
  for (const [given, want] of [
    ['2026-12-03T11:55:00+00:00', '2026-12-03T11:55:00.000Z'],
    ['2026-12-03T11:55Z', '2026-12-03T11:55:00.000Z'],
    ['2026-12-03T11:55:00Z', '2026-12-03T11:55:00.000Z'],
    ['2026-12-03T11:55:00.123456Z', '2026-12-03T11:55:00.123Z'],
    ['2026-12-03T20:55:00+09:00', '2026-12-03T11:55:00.000Z'],
    ['2026-12-03T11:55:00.000Z', '2026-12-03T11:55:00.000Z'],
  ]) {
    equal(RESP.normalizeFetchedAt(given), want, given);
    ok(A.isStrictFetchedAt(want));
    const plan = AP.planTripAutoApply([trip()], snapshot({ fetchedAt: given }), NOW);
    equal(plan.action, 'write', given);
    equal(plan.value.fetchedAt, want, given);
  }
  // 読めない値：null。`new Date(null)` は 1970 年になって形の検査を通るので、null を日時にしない
  for (const bad of [null, undefined, '', 'x', 123, '2026-12-03', '2026-12-03T11:55:00', '2026-13-03T11:55:00Z', {}]) equal(RESP.normalizeFetchedAt(bad), null, String(bad));
  equal(AP.planTripAutoApply([trip()], snapshot({ fetchedAt: 'x' }), NOW).action, 'skip');
});

test('取得不可：新しい値の通貨のどちらかがスナップショットに無ければ書かない（旅行の今の値を消さない）', () => {
  const noKrw = snapshot({}, { KRW: undefined });
  deepEqual(AP.planTripAutoApply([trip({ base_currency: 'KRW', auto_rate_local: 'KRW' })], noKrw, NOW), { action: 'skip', reason: 'no_pair', tripId: 1 });
  deepEqual(AP.planTripAutoApply([trip({ target_currency: 'THB', auto_rate_home: 'THB' })], snapshot(), NOW), { action: 'skip', reason: 'no_pair', tripId: 1 });
});

test('急変（§4-7-3）：同じ組の有効な値が 30% を超えて変わると確認（書かない）。ちょうど 30% は書く。別の組の値とは比べず、suspect の時だけ確認', () => {
  // 同じ組：今 100 → 新 150（+50%）は確認・今 120 → 150（+25%）は書く・今 115.384… ちょうど30%（150/1.3）近傍
  const cur = (rate) => trip({ auto_rate: rate });
  const c1 = AP.planTripAutoApply([cur(100)], snapshot(), NOW);
  equal(c1.action, 'confirm');
  equal(c1.previousRate, 100);
  equal(c1.value.rate, 150);
  equal(AP.planTripAutoApply([cur(120)], snapshot(), NOW).action, 'write');
  equal(AP.planTripAutoApply([cur(200)], snapshot({}, { JPY: { rate: 260, date: '2026-12-03' } }), NOW).action, 'write', '200 → 260 はちょうど30%（急変でない）');
  equal(AP.planTripAutoApply([cur(200)], snapshot({}, { JPY: { rate: 261, date: '2026-12-03' } }), NOW).action, 'confirm');
  // 急変でも suspect を理由に、旅行の値との比較が先（急変でなければ suspect でも書く）
  equal(AP.planTripAutoApply([cur(149)], snapshot({ suspect: ['JPY'] }), NOW).action, 'write');
  // 別の組の値（KRW の値）しか無い旅行：値とは比べない。suspect が無ければ書く・L か H が suspect なら確認
  const other = trip({ auto_rate_local: 'KRW', auto_rate: 0.1 });
  equal(AP.planTripAutoApply([other], snapshot(), NOW).action, 'write');
  const o2 = AP.planTripAutoApply([other], snapshot({ suspect: ['USD'] }), NOW);
  equal(o2.action, 'confirm');
  equal(o2.previousRate, null);
  equal(AP.planTripAutoApply([other], snapshot({ suspect: ['JPY'] }), NOW).action, 'confirm');
  equal(AP.planTripAutoApply([other], snapshot({ suspect: ['EUR'] }), NOW).action, 'write', '関係の無い通貨の suspect は見ない');
  // 値なし（R4）：suspect だけで決める
  const none = trip({ auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_fetched_at: null });
  equal(AP.planTripAutoApply([none], snapshot(), NOW).action, 'write');
  equal(AP.planTripAutoApply([none], snapshot({ suspect: ['JPY'] }), NOW).action, 'confirm');
});

test('Web の本番だけ取得の入口を隠す（fxAvailableOnPlatform）', () => {
  equal(AP.fxAvailableOnPlatform('ios', false), true);
  equal(AP.fxAvailableOnPlatform('android', false), true);
  equal(AP.fxAvailableOnPlatform('web', false), false);
  equal(AP.fxAvailableOnPlatform('web', true), true);
  equal(AP.fxAvailableOnPlatform('web', undefined), false);
  void CUR; void FETCHED; void autoVal;
});
