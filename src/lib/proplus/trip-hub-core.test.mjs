/**
 * PP-01 旅行ハブの値（U1。設計書 pp01-pp09-pp10 §4-2〜§4-4 と、独立検品の第1回の直し）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false; // trip-record-add-core が引く config が読む
const H = await import('./trip-hub-core.ts');
const Events = await import('./trip-events-core.ts');
const Nav = await import('./schedule-nav-core.ts');
const Rem = await import('./reminders-screen-core.ts');
const Projection = await import('./proplus-projection-core.ts');
const ListsScreen = await import('./lists-screen-core.ts');
const Records = await import('../trip-records-entry-core.ts');
const AddRecord = await import('../../utils/trip-record-add-core.ts');
const Home = await import('../../utils/home-currency-core.ts');
const Budget = await import('../../utils/budget-core.ts');
const Analytics = await import('../../utils/analytics-core.ts');
const Rate = await import('../fx/trip-rate-core.ts');
const { V2, deepFreeze, rng } = await import('./proplus-v2-fixtures.mjs');

const NOW = new Date('2026-12-20T12:00:00.000Z'); // Paris 13:00・2026-12-20
const TODAY = { date: '2026-12-20', tz: 'Europe/Paris' };
const STAMP = '2026-11-01T00:00:00.000Z';
const base = (id, tripId) => ({ id, tripId, createdAt: STAMP, updatedAt: STAMP, deletedAt: null });

const ev = (id, startsLocal, endsLocal = null, o = {}) => ({
  ...base(id, 1), kind: 'other', title: id, startsLocal, endsLocal, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', ...o,
});
const item = (id, listKind, tripId, o = {}) => ({
  ...base(id, tripId), listKind, title: id, quantity: null, category: null, phase: null, checked: false, checkedAt: null,
  placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...o,
});
const rem = (id, atLocal, o = {}) => ({
  ...base(id, 1), target: { type: 'none' }, title: id, trigger: { kind: 'absolute', atLocal, tz: 'Europe/Paris' }, enabled: true, doneAt: null, ...o,
});
const note = (id, tripId, o = {}) => ({ ...base(id, tripId), eventId: null, title: id, body: '', pinned: false, sortKey: 1, ...o });
const place = (id, tripId, o = {}) => ({ ...base(id, tripId), name: id, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', ...o });
const att = (id, tripId, kind, o = {}) => ({
  ...base(id, tripId), owner: { type: 'trip' }, kind, title: id, relPath: null, url: null, mime: null, byteSize: null, ...o,
});
const state = (o = {}) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, ...o });

const row = (o = {}) => ({
  id: 1, name: 'trip-1', base_currency: 'EUR', target_currency: 'JPY', manual_rate: 160, budget_jpy: 50000,
  started_at: '2026-12-18', ended_at: '2026-12-25', archived_at: null, ...o,
});
const ready = (r = row()) => ({ status: 'ready', tripId: r.id, row: r });
const totals = (o = {}, tripId = 1) => ({
  status: 'ready', tripId, totals: { candidateCount: 2, candidateTotalJpy: 18192, purchasedCount: 3, purchasedTotalJpy: 33407, ...o },
});
const baseIn = (o = {}) => ({
  tripId: 1, trip: ready(), totals: totals(), activeTripId: 1, recordable: true, today: TODAY.date, now: NOW, staleConfirmed: false, ...o,
});
const hubBase = (o) => H.buildTripHubBase(deepFreeze(baseIn(o)));
const plusIn = (o = {}) => ({
  access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, state: state(), tripId: 1,
  trip: ready(), today: TODAY, now: NOW, endedTripIds: new Set(), ...o,
});
const plus = (o) => H.buildTripHubPlus(deepFreeze(plusIn(o)));
const sections = (s, o = {}) => {
  const r = plus({ state: s, ...o });
  assert.equal(r.kind, 'ready');
  return r.sections;
};
const digest = (s, o = {}) => H.buildDayDigest(deepFreeze({ state: s, tripId: 1, date: TODAY.date, tz: TODAY.tz, endedTripIds: new Set(), ...o }));
const screenRings = (s, o = {}) => Rem.buildNextRingsView({
  state: s, tripId: 1, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds: new Set(), ...o,
});

// ─── 全プランの部分 ───

test('Base：旅行なし・読み込み中・前の旅行の結果・行なし・読めない', () => {
  assert.deepEqual(hubBase({ tripId: null, trip: { status: 'idle' } }), { kind: 'no_trip' });
  assert.deepEqual(hubBase({ tripId: null, trip: { status: 'loading' } }), { kind: 'loading' });
  assert.deepEqual(hubBase({ trip: { status: 'loading' } }), { kind: 'loading' });
  assert.deepEqual(hubBase({ trip: { status: 'idle' } }), { kind: 'loading' });
  // 切り替えた直後：前の旅行の結果（行あり・行なし・失敗）は使わない
  assert.deepEqual(hubBase({ tripId: 2 }), { kind: 'loading' });
  assert.deepEqual(hubBase({ tripId: 2, trip: { status: 'ready', tripId: 1, row: null } }), { kind: 'loading' });
  assert.deepEqual(hubBase({ tripId: 2, trip: { status: 'failed', tripId: 1 } }), { kind: 'loading' });
  assert.deepEqual(hubBase({ trip: { status: 'ready', tripId: 1, row: row({ id: 2 }) } }), { kind: 'loading' });
  assert.deepEqual(hubBase({ trip: { status: 'ready', tripId: 1, row: null } }), { kind: 'missing' });
  assert.deepEqual(hubBase({ trip: { status: 'failed', tripId: 1 } }), { kind: 'missing' });
});

test('Base：旅行の値・使用中でない・記録中でない・国は null', () => {
  const b = hubBase();
  assert.deepEqual(b.trip, { id: 1, name: 'trip-1', startDate: '2026-12-18', endDate: '2026-12-25', ended: false, inUse: true, recordable: true });
  assert.equal(b.phase, 'during');
  assert.equal(b.region, null);
  const other = hubBase({ activeTripId: 9, recordable: false });
  assert.equal(other.trip.inUse, false);
  assert.equal(other.trip.recordable, false);
});

test('Base：時期（境目・開始日だけ・終了日だけ・日付なし・逆順・読めない日付）', () => {
  const phase = (started_at, ended_at, today) => hubBase({ trip: ready(row({ started_at, ended_at })), today }).phase;
  assert.equal(phase('2026-12-18', '2026-12-25', '2026-12-17'), 'before');
  assert.equal(phase('2026-12-18', '2026-12-25', '2026-12-18'), 'during');
  assert.equal(phase('2026-12-18', '2026-12-25', '2026-12-25'), 'during');
  assert.equal(phase('2026-12-18', '2026-12-25', '2026-12-26'), 'after');
  assert.equal(phase('2026-12-18', null, '2026-12-17'), 'before');
  assert.equal(phase('2026-12-18', null, '2026-12-18'), 'during');
  assert.equal(phase('2026-12-18', null, '2027-05-01'), 'during');
  assert.equal(phase(null, '2026-12-25', '2026-12-26'), 'after');
  assert.equal(phase(null, '2026-12-25', '2026-12-25'), 'unknown');
  assert.equal(phase(null, '2026-12-25', '2026-12-20'), 'unknown');
  assert.equal(phase(null, null, '2026-12-20'), 'unknown');
  assert.equal(phase('2026-12-25', '2026-12-18', '2026-12-20'), 'unknown');
  assert.equal(phase('bad', 5, '2026-12-20'), 'unknown');
  const b = hubBase({ trip: ready(row({ started_at: '2026-12-18T09:00:00.000Z', ended_at: 'bad' })) });
  assert.equal(b.trip.startDate, '2026-12-18');
  assert.equal(b.trip.endDate, null);
});

test('Base：残り予算＝予算 − 購入済み・超過は 0・今の画面・分析と同じ値（小数の通貨）', () => {
  assert.deepEqual(hubBase().budget, { state: 'ready', value: { budget: 50000, purchased: 33407, candidate: 18192, remaining: 16593, currency: 'JPY' } });
  assert.equal(hubBase({ totals: totals({ purchasedTotalJpy: 60000 }) }).budget.value.remaining, 0);
  const rows = [
    { jpy_amount: 33.41, is_purchased: 1 }, { jpy_amount: 0.1, is_purchased: 1 }, { jpy_amount: 0.2, is_purchased: 1 }, { jpy_amount: 12.34, is_purchased: 0 },
  ];
  for (const target_currency of ['USD', 'EUR', 'KRW', 'JPY']) {
    const t = Home.budgetTotalsForHome(rows, target_currency);
    const b = hubBase({ trip: ready(row({ target_currency, budget_jpy: 100.1 })), totals: { status: 'ready', tripId: 1, totals: t } }).budget.value;
    const screen = Budget.computeBudgetStatsFromTotals(t, 100.1, Home.budgetUnitsForHome(target_currency));
    assert.equal(b.remaining, screen.remainingBudget, target_currency);
    assert.equal(b.purchased, screen.purchasedTotalJpy);
    assert.equal(b.candidate, screen.candidateTotalJpy);
    assert.equal(b.currency, target_currency);
    const summary = Analytics.summarizePeriodSpending(
      rows.map((r) => ({ dateKey: '2026-12-20', isPurchased: r.is_purchased === 1, jpyAmount: r.jpy_amount, category: null, homeCurrency: target_currency })),
      () => true, 'none', 2026, 12, { homeCurrency: target_currency, units: Home.budgetUnitsForHome(target_currency) },
    );
    assert.equal(b.purchased, summary.purchasedTotal, target_currency);
  }
  const usd = hubBase({
    trip: ready(row({ target_currency: 'USD', budget_jpy: 100.1 })), totals: totals({ purchasedTotalJpy: 33.41 }),
  }).budget.value;
  assert.equal(usd.remaining, 66.69);
});

test('Base：予算が無くても（0 以下・数でない）、記録の件数と金額は返す。残り予算は合計の読み取りに依らず none', () => {
  const records = { purchasedCount: 3, candidateCount: 2, purchasedTotal: 33407, candidateTotal: 18192, currency: 'JPY' };
  assert.deepEqual(hubBase().records, { state: 'ready', value: records });
  for (const budget_jpy of [0, -1, NaN, Infinity, null]) {
    assert.deepEqual(hubBase({ trip: ready(row({ budget_jpy })) }).records, { state: 'ready', value: records });
    for (const t of [totals(), { status: 'loading' }, { status: 'failed', tripId: 1 }]) {
      assert.deepEqual(hubBase({ trip: ready(row({ budget_jpy })), totals: t }).budget, { state: 'none' }, String(budget_jpy));
    }
  }
  assert.equal(hubBase({ trip: ready(row({ target_currency: 'USD' })) }).records.value.currency, 'USD');
  const zero = hubBase({ totals: totals({ candidateCount: 0, candidateTotalJpy: 0, purchasedCount: 0, purchasedTotalJpy: 0 }) });
  assert.deepEqual(zero.records.value, { purchasedCount: 0, candidateCount: 0, purchasedTotal: 0, candidateTotal: 0, currency: 'JPY' });
});

test('Base：合計が読めない・読み込み中・別の旅行の合計は、その部分だけ（0 にしない）', () => {
  for (const [t, expected] of [
    [{ status: 'loading' }, 'loading'],
    [{ status: 'failed', tripId: 1 }, 'failed'],
    [totals({}, 2), 'loading'],
    [{ status: 'failed', tripId: 2 }, 'loading'],
  ]) {
    const b = hubBase({ totals: t });
    assert.deepEqual(b.budget, { state: expected });
    assert.deepEqual(b.records, { state: expected });
    assert.equal(b.rate.state, 'ready');
  }
});

const auto = (fetchedAt, date, o = {}) => row({
  rate_mode: 'auto', manual_rate: 0, auto_rate: 171.5, auto_rate_local: 'EUR', auto_rate_home: 'JPY',
  auto_rate_date: date, auto_rate_provider: 'ecb', auto_rate_fetched_at: fetchedAt, ...o,
});
const rateOf = (r, o = {}) => hubBase({ trip: ready(r), ...o }).rate;

test('Base：レート（手入力は時点なし・国内と未設定は none）', () => {
  assert.deepEqual(rateOf(row()), {
    state: 'ready',
    value: { usable: true, storedRate: 160, local: 'EUR', home: 'JPY', mode: 'manual', date: null, fetchedAt: null, provider: null, staleness: null },
  });
  assert.deepEqual(rateOf(row({ base_currency: 'JPY' })), { state: 'none' });
  assert.deepEqual(rateOf(row({ manual_rate: 0 })), { state: 'none' });
  assert.deepEqual(rateOf(row({ manual_rate: null })), { state: 'none' });
  // 自動の行に手入力の値がある時は手入力（時点なし）
  const manual = rateOf(auto('2026-12-19T12:00:00.000Z', '2026-12-19', { manual_rate: 150 })).value;
  assert.deepEqual([manual.mode, manual.storedRate, manual.date, manual.provider], ['manual', 150, null, null]);
});

test('Base：自動レート。使えるかと保存の値を分ける（7 日超・14 日超・確かめた後）・使えるかは今の関数と同じ', () => {
  const cases = [
    ['2026-12-19T12:00:00.000Z', '2026-12-19', false, true, 'fresh'],
    ['2026-12-17T12:00:00.000Z', '2026-12-17', false, true, 'stale'],
    ['2026-12-10T12:00:00.000Z', '2026-12-10', false, false, 'needs_confirmation'],
    ['2026-12-10T12:00:00.000Z', '2026-12-10', true, true, 'needs_confirmation'],
    ['2026-11-01T12:00:00.000Z', '2026-11-01', false, false, 'unavailable'],
    ['2026-11-01T12:00:00.000Z', '2026-11-01', true, false, 'unavailable'],
  ];
  for (const [fetchedAt, date, staleConfirmed, usable, staleness] of cases) {
    const r = auto(fetchedAt, date);
    const value = rateOf(r, { staleConfirmed }).value;
    assert.deepEqual(value, { usable, storedRate: 171.5, local: 'EUR', home: 'JPY', mode: 'auto', date, fetchedAt, provider: 'ecb', staleness }, `${date} ${staleConfirmed}`);
    assert.equal(value.usable, Rate.resolveTripRate(r, NOW, staleConfirmed).rate > 0);
  }
  // 値が無い・通貨の組が違う・取得日時が読めない
  for (const o of [{ auto_rate: null }, { auto_rate_local: 'USD' }, { auto_rate_home: 'USD' }, { auto_rate_fetched_at: 'x' }]) {
    assert.deepEqual(rateOf(auto('2026-12-19T12:00:00.000Z', '2026-12-19', o)), { state: 'none' }, JSON.stringify(o));
  }
});

test('Base：終了した旅行は、14 日を超えた自動レートも保存の値と時点を出す（古さの印なし。換算には使えない）', () => {
  const r = auto('2026-09-01T12:00:00.000Z', '2026-08-28', { archived_at: '2026-09-10T00:00:00.000Z' });
  const b = hubBase({ trip: ready(r) });
  assert.equal(b.trip.ended, true);
  assert.deepEqual(b.rate, {
    state: 'ready',
    value: { usable: false, storedRate: 171.5, local: 'EUR', home: 'JPY', mode: 'auto', date: '2026-08-28', fetchedAt: '2026-09-01T12:00:00.000Z', provider: 'ecb', staleness: null },
  });
  assert.equal(b.budget.state, 'ready');
  assert.deepEqual(rateOf({ ...r, auto_rate_local: 'USD' }), { state: 'none' });
  // 終了していても、使えるかは今の関数・記録の追加の画面と同じ
  const fresh = auto('2026-12-19T12:00:00.000Z', '2026-12-19', { archived_at: STAMP });
  assert.equal(rateOf(fresh).value.usable, true);
  assert.equal(rateOf(fresh).value.staleness, null);
  for (const trip of [r, fresh]) {
    const resolved = Rate.resolveTripRate(trip, NOW, false);
    assert.equal(rateOf(trip).value.usable, resolved.rate > 0);
    assert.equal(rateOf(trip).value.usable, AddRecord.planAddRate(trip, resolved).kind === 'trip');
  }
});

// ─── Pro+ の状態 ───

test('Plus：状態の順（非公開 → 読み込み中 → 読めない → 削除の途中 → 案内 → 旅行）', () => {
  const loading = { status: 'loading' };
  const blocked = { status: 'blocked', reason: 'invalid' };
  assert.deepEqual(plus({ access: 'hidden', loadStatus: loading }), { kind: 'hidden' });
  for (const access of ['upsell', 'read_only', 'full']) assert.deepEqual(plus({ access, loadStatus: loading }), { kind: 'loading' }, access);
  for (const access of ['upsell', 'read_only', 'full']) {
    assert.deepEqual(plus({ access, loadStatus: blocked, deleteIncomplete: true }), { kind: 'blocked', reason: 'invalid' });
    assert.deepEqual(plus({ access, deleteIncomplete: true }), { kind: 'blocked', reason: 'deleteIncomplete' });
  }
  for (const reason of ['newer_version', 'read_error']) assert.deepEqual(plus({ loadStatus: { status: 'blocked', reason } }), { kind: 'blocked', reason });
  for (const trip of [ready(), { status: 'loading' }]) assert.deepEqual(plus({ access: 'upsell', trip }), { kind: 'upsell' });
  assert.deepEqual(plus({ trip: { status: 'loading' } }), { kind: 'loading' });
  assert.deepEqual(plus({ tripId: 2 }), { kind: 'loading' });
  assert.deepEqual(plus({ trip: { status: 'ready', tripId: 1, row: null } }), { kind: 'missing' });
  assert.deepEqual(plus({ trip: { status: 'failed', tripId: 1 } }), { kind: 'missing' });
});

test('Plus：旅行なしは日常の買い物の未購入だけ', () => {
  const s = state({
    listItems: [
      item('d1', 'shopping', null), item('d2', 'shopping', null, { checked: true }), item('d3', 'shopping', null, { deletedAt: 'x' }),
      item('t1', 'shopping', 1),
    ],
    events: [ev('e', '2026-12-20T10:00')],
  });
  assert.deepEqual(plus({ state: s, tripId: null, trip: { status: 'idle' } }), { kind: 'no_trip', dailyShoppingUnchecked: 1 });
});

test('Plus：契約切れ・保存の結果が分からない・空のデータ', () => {
  const s = state({ reminders: [rem('r', '2026-12-21T09:00')] });
  const full = plus({ state: s });
  assert.equal(full.editable, true);
  assert.equal(full.notice, null);
  assert.deepEqual(full.today, TODAY);
  assert.deepEqual(full.sections.nextReminder, { state: 'ready', value: { id: 'r', fireAt: '2026-12-21T08:00:00.000Z' } });

  const ro = plus({ state: s, access: 'read_only' });
  assert.equal(ro.kind, 'ready');
  assert.equal(ro.editable, false);
  assert.equal(ro.sections.reminders, 1);
  assert.deepEqual(ro.sections.nextReminder, { state: 'ringsOff' });
  assert.equal(screenRings(s, { access: 'read_only' }).ringsOff, true);
  assert.deepEqual(plus({ state: s, access: 'read_only', endedTripIds: null }).sections.nextReminder, { state: 'ringsOff' });

  const unknown = plus({ state: s, saveUnknown: true });
  assert.equal(unknown.editable, false);
  assert.equal(unknown.notice, 'saveUnknown');
  assert.deepEqual(unknown.sections.nextReminder, { state: 'failed' });
  assert.deepEqual(plus({ state: s, saveUnknown: true, endedTripIds: null }).sections.nextReminder, { state: 'failed' });

  const empty = plus({ loadStatus: { status: 'empty' }, endedTripIds: null });
  assert.equal(empty.editable, true);
  assert.deepEqual(empty.sections.nextReminder, { state: 'none' });
});

test('0 件：全部の欄が 0・null・空', () => {
  assert.deepEqual(sections(state()), {
    todayEvents: [], todayAllDay: [], continuing: [], nextEvent: null, overlaps: [], events: 0, reminders: 0, nextReminder: { state: 'none' },
    packing: {
      checked: 0, total: 0,
      byPhase: { before_departure: { checked: 0, total: 0 }, before_return: { checked: 0, total: 0 }, none: { checked: 0, total: 0 } },
    },
    shopping: { trip: { unchecked: 0, total: 0 }, daily: { unchecked: 0, total: 0 } },
    notes: 0, places: 0, attachments: { image: 0, pdf: 0, file: 0, url: 0 },
  });
  assert.deepEqual(digest(state()), { date: TODAY.date, tz: TODAY.tz, events: [], continuing: [], overlaps: [], gaps: [], reminders: [] });
});

test('終了した旅行：今日・今日の予定・続いている予定・次の予定は無し。ほかの値は出す。リマインダーは鳴らない', () => {
  const s = state({
    reminders: [rem('r', '2026-12-20T20:00')],
    events: [ev('e', '2026-12-20T20:00'), ev('all', '2026-12-20', null, { allDay: true }), ev('c', '2026-12-19', '2026-12-21', { allDay: true }),
      ev('e2', '2026-12-20T20:30')],
    notes: [note('n', 1)],
  });
  const archived = ready(row({ archived_at: STAMP }));
  // 一覧の集合・旅行の行のどちらが終了でも同じ
  for (const o of [{ endedTripIds: new Set([1]), trip: archived }, { endedTripIds: new Set([1]) }, { trip: archived }]) {
    const r = plus({ state: s, ...o });
    assert.equal(r.today, null);
    const h = r.sections;
    assert.deepEqual([h.todayEvents, h.todayAllDay, h.continuing, h.nextEvent], [[], [], [], null]);
    assert.equal(h.events, 4);
    assert.equal(h.notes, 1);
    assert.equal(h.reminders, 1);
    assert.deepEqual(h.overlaps, [['e', 'e2']]);
    assert.deepEqual(h.nextReminder, { state: 'ended' });
  }
  assert.deepEqual(sections(s, { endedTripIds: null, trip: archived }).todayEvents, []);
  assert.deepEqual(sections(s, { endedTripIds: null }).nextReminder, { state: 'loading' });
  assert.equal(digest(s, { endedTripIds: null }).reminders, null);
  assert.deepEqual(digest(s, { endedTripIds: new Set([1]) }).reminders, []);
  assert.equal(sections(s, { endedTripIds: new Set([2]) }).nextReminder.value.id, 'r');
});

test('論理削除の行はどこにも数えない', () => {
  const del = { deletedAt: STAMP };
  const s = state({
    events: [ev('e', '2026-12-20T20:00', null, del), ev('c', '2026-12-19T20:00', '2026-12-21T10:00', del)],
    listItems: [item('p', 'packing', 1, del), item('s', 'shopping', 1, del), item('d', 'shopping', null, del)],
    notes: [note('n', 1, del)], places: [place('pl', 1, del)], attachments: [att('a', 1, 'pdf', del)],
    reminders: [rem('r', '2026-12-20T20:00', del)],
  });
  assert.deepEqual(sections(s), sections(state()));
  assert.deepEqual(digest(s), digest(state()));
});

test('持ち物・買い物・メモ・場所・資料の数と、今の画面・ウィジェットとの一致', () => {
  const s = state({
    listItems: [
      item('p1', 'packing', 1, { phase: 'before_departure', checked: true }), item('p2', 'packing', 1, { phase: 'before_departure' }),
      item('p3', 'packing', 1, { phase: 'before_return' }), item('p4', 'packing', 1, { checked: true }),
      item('s1', 'shopping', 1), item('s2', 'shopping', 1, { checked: true }), item('d1', 'shopping', null),
      item('x1', 'shopping', 2), item('x2', 'packing', 2),
    ],
    notes: [note('n1', 1), note('n2', 1), note('n3', 2)],
    places: [place('a', 1), place('b', 2), place('c', null)],
    attachments: [att('i', 1, 'image'), att('p', 1, 'pdf'), att('f', 1, 'file'), att('u', 1, 'url'), att('u2', 1, 'url'), att('o', 2, 'url')],
  });
  const h = sections(s);
  assert.deepEqual(h.packing, {
    checked: 2, total: 4,
    byPhase: { before_departure: { checked: 1, total: 2 }, before_return: { checked: 0, total: 1 }, none: { checked: 1, total: 1 } },
  });
  assert.deepEqual(h.shopping, { trip: { unchecked: 1, total: 2 }, daily: { unchecked: 1, total: 1 } });
  assert.equal(h.notes, 2);
  assert.equal(h.places, 1);
  assert.deepEqual(h.attachments, { image: 1, pdf: 1, file: 1, url: 2 });

  const actions = { add: false, check: false, move: false, copy: false, handoff: false, edit: false, delete: false };
  const listView = (list, tripId) => ListsScreen.buildListsView({ state: s, list, tripId, actions }).progress;
  assert.deepEqual(listView('packing', 1), { checked: h.packing.checked, total: h.packing.total });
  assert.deepEqual(listView('shopping', 1), { checked: h.shopping.trip.total - h.shopping.trip.unchecked, total: h.shopping.trip.total });

  const widget = Projection.buildWidgetSnapshot({
    state: s, access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: { id: 1, name: 'trip-1' }, tz: TODAY.tz, endedTripIds: new Set(),
  }).snapshot;
  assert.equal(widget.shopping.unchecked, h.shopping.trip.unchecked + h.shopping.daily.unchecked);
  assert.equal(widget.shopping.total, h.shopping.trip.total + h.shopping.daily.total);
  assert.equal(widget.packing.total, h.packing.total);
});

// ─── 予定 ───

test('今日の予定・今日の終日・続いている予定（終日・何日も・日またぎ）', () => {
  const s = state({
    events: [
      ev('hotel', '2026-12-18', '2026-12-21', { allDay: true }), ev('over', '2026-12-19T23:00', '2026-12-20T01:00'),
      ev('ended', '2026-12-18', '2026-12-19', { allDay: true }), ev('lastDay', '2026-12-19', '2026-12-20', { allDay: true }),
      ev('noEnd', '2026-12-19T10:00'), ev('single', '2026-12-20', null, { allDay: true }), ev('dinner', '2026-12-20T19:00'),
      ev('tomorrow', '2026-12-21T09:00'),
    ],
  });
  const h = sections(s);
  assert.deepEqual(h.todayEvents, ['single', 'dinner']);
  assert.deepEqual(h.todayAllDay, ['single']);
  assert.deepEqual(h.continuing, ['hotel', 'lastDay', 'over']);
  assert.equal(h.events, 8);
  // 今日に始まる予定は、終わりがあっても「続いている」に入れない
  assert.deepEqual(sections(state({ events: [ev('t', '2026-12-20T09:00', '2026-12-22T10:00')] })).continuing, []);
  const d = digest(s);
  assert.deepEqual(d.events, h.todayEvents);
  assert.deepEqual(d.continuing, h.continuing);
  assert.ok(digest(s, { date: '2026-12-19' }).continuing.includes('hotel'));
  assert.ok(digest(s, { date: '2026-12-21' }).continuing.includes('hotel'));
  assert.ok(!digest(s, { date: '2026-12-22' }).continuing.includes('hotel'));
});

test('予定の画面と同じ：日の予定の並び・重なりの印', () => {
  const s = state({
    events: [
      ev('b', '2026-12-20T10:30', '2026-12-20T11:00'), ev('a', '2026-12-20T10:00', '2026-12-20T12:00'), ev('all', '2026-12-20', null, { allDay: true }),
      ev('late', '2026-12-20T23:00', '2026-12-21T02:00'), ev('early', '2026-12-21T01:00'), ev('other', '2026-12-20T10:00', null, { tripId: 2 }),
    ],
  });
  const days = Events.groupEventsByDay(s.events, 1);
  const view = Nav.buildScheduleView({
    open: true, days, events: s.events, tripId: 1, range: null, rawDate: undefined, rawEvent: undefined, today: TODAY.date, picked: null,
  });
  const screenIds = view.visibleDays.flatMap((d) => d.events.map((e) => e.id));
  const h = sections(s);
  assert.deepEqual(h.todayEvents, screenIds);
  const screenPairs = Events.findOverlaps(days.flatMap((d) => d.events)).map(([a, b]) => [a.id, b.id]);
  assert.deepEqual(h.overlaps, screenPairs);
  assert.deepEqual(h.overlaps, [['a', 'b'], ['late', 'early']]);
  const marked = new Set(screenPairs.flat().filter((id) => screenIds.includes(id)));
  const inDigest = new Set(digest(s).overlaps.flat());
  for (const id of marked) assert.ok(inDigest.has(id), id);
  assert.deepEqual(digest(s, { date: '2026-12-21' }).overlaps, [['late', 'early']]);
  assert.deepEqual(digest(s, { date: '2026-12-19' }).overlaps, []);
});

test('重なり：続いている予定と前の日に終わった予定の組は、今日の要約に出さない', () => {
  const s = state({
    events: [ev('stay', '2026-12-18T15:00', '2026-12-21T11:00'), ev('yesterday', '2026-12-19T19:00', '2026-12-19T20:00')],
  });
  assert.deepEqual(digest(s).overlaps, []);
  assert.deepEqual(sections(s).overlaps, [['stay', 'yesterday']]);
});

test('空き時間：入れ子（9〜17 時・10〜11 時・18 時）は 17〜18 時の 1 つ', () => {
  const d = digest(state({
    events: [ev('long', '2026-12-20T09:00', '2026-12-20T17:00'), ev('in', '2026-12-20T10:00', '2026-12-20T11:00'), ev('last', '2026-12-20T18:00')],
  }));
  assert.deepEqual(d.gaps, [{ afterId: 'long', beforeId: 'last', minutes: 60, endAssumed: false }]);
});

test('空き時間：終わりが仮・0 分・終日は見ない・前の日から続く予定から', () => {
  const d = digest(state({
    events: [
      ev('after', '2026-12-20T19:00'), ev('next', '2026-12-20T20:00'), ev('far', '2026-12-20T22:30'), ev('all', '2026-12-20', null, { allDay: true }),
    ],
  }));
  assert.deepEqual(d.gaps, [
    { afterId: 'after', beforeId: 'next', minutes: 0, endAssumed: true },
    { afterId: 'next', beforeId: 'far', minutes: 90, endAssumed: true },
  ]);
  const overnight = digest(state({ events: [ev('night', '2026-12-19T23:00', '2026-12-20T01:00'), ev('am', '2026-12-20T09:00')] }));
  assert.deepEqual(overnight.gaps, [{ afterId: 'night', beforeId: 'am', minutes: 480, endAssumed: false }]);
});

test('時刻帯の境目：夏時間の日の空きは実際の長さ・日付変更線をまたぐ移動', () => {
  const spring = digest(state({ events: [ev('a', '2027-03-28T00:00', '2027-03-28T01:00'), ev('b', '2027-03-28T04:00')] }), { date: '2027-03-28' });
  assert.equal(spring.gaps[0].minutes, 120);
  const fall = digest(state({ events: [ev('a', '2026-10-25T00:00', '2026-10-25T01:00'), ev('b', '2026-10-25T04:00')] }), { date: '2026-10-25' });
  assert.equal(fall.gaps[0].minutes, 240);
  const line = digest(state({
    events: [
      ev('dep', '2026-12-20T18:00', '2026-12-20T19:00', { tz: 'Asia/Tokyo' }),
      ev('arr', '2026-12-20T09:00', null, { tz: 'Pacific/Honolulu' }),
    ],
  }), { tz: 'Asia/Tokyo' });
  assert.deepEqual(line.events, ['arr', 'dep']);
  assert.deepEqual(line.gaps, [{ afterId: 'dep', beforeId: 'arr', minutes: 540, endAssumed: false }]);
});

test('次の予定：時刻つきで今より後の最初（同じ時刻は id 順・終日と今ちょうどは除く）', () => {
  const s = state({
    events: [
      ev('now', '2026-12-20T13:00'), ev('all', '2026-12-21', null, { allDay: true }), ev('z', '2026-12-20T14:00'), ev('y', '2026-12-20T14:00'),
      ev('tokyo', '2026-12-20T23:00', null, { tz: 'Asia/Tokyo' }), ev('bad', '2026-12-20T13:30', null, { tz: 'No/Where' }),
    ],
  });
  assert.deepEqual(sections(s).nextEvent, { id: 'y', startsAt: '2026-12-20T13:00:00.000Z' });
  assert.deepEqual(sections(s, { now: new Date('2026-12-20T13:00:00.000Z') }).nextEvent, { id: 'tokyo', startsAt: '2026-12-20T14:00:00.000Z' });
  assert.equal(sections(s, { now: new Date('2027-01-01T00:00:00Z') }).nextEvent, null);
  assert.equal(sections(state({ events: [ev('allDay', '2026-12-22', null, { allDay: true })] })).nextEvent, null, '終日だけなら次の予定は無い');
});

test('今日は呼ぶ側の値：同じ瞬間でも時刻帯で日が変わる', () => {
  const s = state({ events: [ev('d20', '2026-12-20T10:00', null, { tz: 'Asia/Tokyo' }), ev('d21', '2026-12-21T10:00', null, { tz: 'Asia/Tokyo' })] });
  const at = Date.parse('2026-12-20T16:00:00Z'); // 東京は 21 日 01:00
  const tz = Nav.tripTimeZone({ events: s.events, tripId: 1, nowMs: at, deviceTz: 'Europe/Paris' });
  const today = { date: Nav.todayInTimeZone(at, tz), tz };
  assert.equal(today.date, '2026-12-21');
  assert.deepEqual(sections(s, { today, now: new Date(at) }).todayEvents, ['d21']);
  assert.equal(hubBase({ today: today.date, trip: ready(row({ started_at: '2026-12-21', ended_at: null })) }).phase, 'during');
});

test('ある日の要約：読めない日付は空・不正な時刻帯は UTC', () => {
  const s = state({ events: [ev('e', '2026-12-20T10:00')], reminders: [rem('r', '2026-12-20T00:30')] });
  assert.deepEqual(digest(s, { date: 'x' }).events, []);
  // 実在しない日付は、何日も続く予定も返さない
  const long = state({ events: [ev('long', '2026-11-01', '2026-12-05', { allDay: true })] });
  assert.deepEqual(digest(long, { date: '2026-11-31' }).continuing, []);
  const d = digest(s, { tz: 'No/Where' });
  assert.equal(d.tz, 'UTC');
  assert.deepEqual(d.reminders, [], 'パリの 00:30 は UTC では前の日');
  assert.equal(digest(s, { tz: 'No/Where', date: '2026-12-19' }).reminders.length, 1);
});

// ─── リマインダー ───

test('リマインダー：鳴る条件と件数・今の画面（次に鳴る・行の数）・ウィジェット（今日）との一致', () => {
  const s = state({
    events: [ev('e', '2026-12-20T20:00')],
    listItems: [item('done', 'packing', 1, { checked: true })],
    reminders: [
      rem('rel', '', { target: { type: 'event', eventId: 'e' }, trigger: { kind: 'relative', offsetMinutes: 60 } }),
      rem('am', '2026-12-20T09:00'), rem('end', '2026-12-20T23:59'), rem('nextDay', '2026-12-21T00:00'),
      rem('off', '2026-12-20T14:00', { enabled: false }), rem('doneAt', '2026-12-20T14:00', { doneAt: STAMP }),
      rem('checked', '2026-12-20T14:00', { target: { type: 'listItem', listItemId: 'done' } }),
      rem('gone', '2026-12-20T14:00', { target: { type: 'event', eventId: 'nothing' } }),
      rem('other', '2026-12-20T14:00', { tripId: 2 }), rem('deleted', '2026-12-20T14:00', { deletedAt: STAMP }),
    ],
  });
  const d = digest(s);
  assert.deepEqual(d.reminders.map((r) => r.id), ['am', 'rel', 'end']);
  const widget = Projection.buildWidgetSnapshot({
    state: s, access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: { id: 1, name: 't' }, tz: TODAY.tz, endedTripIds: new Set(),
  }).snapshot;
  assert.deepEqual(d.reminders, widget.reminders.map((r) => ({ id: r.id, fireAt: r.fireAt })));

  const h = sections(s);
  const screen = screenRings(s);
  assert.deepEqual(h.nextReminder, { state: 'ready', value: { id: screen.next.reminderId, fireAt: screen.next.fire.iso } });
  assert.equal(h.nextReminder.value.id, 'rel');
  assert.equal(h.reminders, Rem.buildRemindersView({ state: s, tripId: 1, actions: { add: false, save: false, delete: false, done: false }, now: NOW }).rows.length);
  assert.equal(h.reminders, 8);
});

test('次に鳴る：28 日後は通知の予約の日数の外なので none（今の画面と同じ）・件数には入る', () => {
  const s = state({ reminders: [rem('far', '2027-01-17T09:00')] });
  assert.equal(screenRings(s).kind, 'none');
  assert.deepEqual(sections(s).nextReminder, { state: 'none' });
  assert.equal(sections(s).reminders, 1);
});

// ─── 混ざり・件数・行き先 ───

function randomState(seed, trips, per) {
  const rand = rng(seed);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const s = { ...V2.EMPTY_PROPLUS_STATE_V2, places: [], links: [], events: [], notes: [], listItems: [], reminders: [], attachments: [] };
  const two = (n) => String(n).padStart(2, '0');
  const local = () => `2026-12-${two(18 + Math.floor(rand() * 5))}T${two(Math.floor(rand() * 24))}:${pick(['00', '30'])}`;
  const tz = () => pick(['Europe/Paris', 'Asia/Tokyo', 'Pacific/Honolulu', 'Pacific/Kiritimati']);
  const del = () => (rand() < 0.15 ? STAMP : null);
  for (let i = 0; i < per * trips; i++) {
    const tripId = 1 + Math.floor(rand() * trips);
    const t = `t${tripId}`;
    const start = local();
    const allDay = rand() < 0.2;
    const end = rand() < 0.5 ? null : `2026-12-23T${two(Math.floor(rand() * 24))}:00`;
    s.events.push(ev(`${t}-e${i}`, allDay ? start.slice(0, 10) : start, end === null ? null : allDay ? end.slice(0, 10) : end,
      { tripId, allDay, tz: tz(), deletedAt: del() }));
    const kind = pick(['packing', 'shopping']);
    s.listItems.push(item(`${t}-l${i}`, kind, kind === 'shopping' && rand() < 0.3 ? null : tripId,
      { checked: rand() < 0.5, phase: pick([null, 'before_departure', 'before_return']), deletedAt: del() }));
    s.notes.push(note(`${t}-n${i}`, tripId, { deletedAt: del() }));
    s.places.push(place(`${t}-p${i}`, tripId, { deletedAt: del() }));
    s.attachments.push(att(`${t}-a${i}`, tripId, pick(['image', 'pdf', 'file', 'url']), { deletedAt: del() }));
    s.reminders.push(rem(`${t}-r${i}`, local(), { tripId, deletedAt: del() }));
  }
  return s;
}

test('旅行の混ざり 0（乱数）：混ぜた状態の値＝その旅行の行だけの状態の値', () => {
  for (let seed = 1; seed <= 25; seed++) {
    // 予約の件数の上限（全部の旅行で分け合う）に届かない件数で比べる
    const s = randomState(seed, 4, 8);
    for (let tripId = 1; tripId <= 4; tripId++) {
      const mine = (rows) => rows.filter((r) => r.tripId === tripId);
      const only = {
        ...s, events: mine(s.events), notes: mine(s.notes), places: mine(s.places), attachments: mine(s.attachments), reminders: mine(s.reminders),
        listItems: s.listItems.filter((i) => i.tripId === tripId || i.tripId === null),
      };
      const o = { tripId, trip: ready(row({ id: tripId })) };
      const mixed = sections(s, o);
      assert.deepEqual(mixed, sections(only, o), `seed ${seed} trip ${tripId}`);
      for (const id of [...mixed.todayEvents, ...mixed.continuing, ...mixed.overlaps.flat(), mixed.nextEvent?.id, mixed.nextReminder.value?.id]) {
        if (id !== undefined) assert.ok(id.startsWith(`t${tripId}-`), id);
      }
      for (const date of ['2026-12-18', '2026-12-20', '2026-12-22']) {
        assert.deepEqual(digest(s, { tripId, date }), digest(only, { tripId, date }), `seed ${seed} trip ${tripId} ${date}`);
      }
    }
  }
});

test('件数が多い（予定 1500・項目 5000）', () => {
  const two = (n) => String(n).padStart(2, '0');
  const events = Array.from({ length: 1500 }, (_, i) => ev(`e${i}`, `2027-${two(1 + Math.floor(i / 140))}-${two(1 + (i % 28))}T10:00`));
  const listItems = Array.from({ length: 5000 }, (_, i) => item(`i${i}`, 'packing', 1, { checked: i % 2 === 0 }));
  const h = sections(state({ events, listItems }));
  assert.equal(h.events, 1500);
  assert.deepEqual([h.packing.checked, h.packing.total], [2500, 5000]);
  assert.equal(h.nextEvent.id, 'e0');
});

test('行き先：正本の全要素に行き先がある・引数の名前・旅行の記録の画面の表と食い違わない・辞書のキーなし', () => {
  const full = H.hubDestinations(7, 'full');
  assert.deepEqual(full.map((d) => d.key), ['edit', 'records', 'notes', 'schedule', 'map', 'lists', 'shopping', 'reminders', 'attachments']);
  const byKey = Object.fromEntries(full.map((d) => [d.key, d.href]));
  // PP-01 の要素 → 行き先（名前・期間・国／地域は旅行の編集）
  const elements = {
    name: 'edit', period: 'edit', region: 'edit', schedule: 'schedule', reminders: 'reminders', notes: 'notes', packing: 'lists',
    attachments: 'attachments', places: 'map', purchases: 'records', shoppingList: 'shopping',
  };
  for (const [element, key] of Object.entries(elements)) assert.ok(byKey[key], element);
  assert.deepEqual(byKey.edit, { pathname: '/trip-edit', params: { id: '7' } });
  assert.deepEqual(byKey.records, { pathname: '/trip-records', params: { id: '7' } });
  for (const [key, kind] of [['lists', 'packing'], ['shopping', 'shopping']]) {
    assert.deepEqual(byKey[key], { pathname: '/proplus/lists', params: { tripId: '7', kind, scope: 'trip' } });
    assert.equal(ListsScreen.parseListKind(byKey[key].params.kind), kind);
    assert.equal(ListsScreen.parseListScope(byKey[key].params.scope), 'trip');
  }
  const table = Records.tripRecordsEntry({ access: 'full', tripId: 7, ended: true, readOnly: false, isPro: true }).proPlusRows;
  assert.deepEqual(full.filter((d) => !['edit', 'records', 'shopping'].includes(d.key)).map((d) => d.key), table.map((r) => r.key));
  for (const r of table) {
    if (r.key !== 'lists') assert.deepEqual(byKey[r.key], r.href);
    else assert.deepEqual([byKey.lists.pathname, byKey.lists.params.tripId], [r.href.pathname, r.href.params.tripId]);
  }
  for (const d of full) assert.deepEqual(Object.keys(d), ['key', 'href']);
  // 行き先の画面が在る
  for (const d of full) {
    const name = d.href.pathname.slice(1);
    assert.ok(fs.existsSync(new URL(`../../app/${name}.tsx`, import.meta.url)), name);
  }
  assert.deepEqual(H.hubDestinations(7, 'hidden').map((d) => d.key), ['edit', 'records']);
  assert.deepEqual(H.hubDestinations(7, 'read_only'), full);
  assert.deepEqual(H.hubDestinations(7, 'upsell'), full);
  for (const id of [0, -1, 1.5, NaN]) assert.deepEqual(H.hubDestinations(id, 'full'), []);
});
