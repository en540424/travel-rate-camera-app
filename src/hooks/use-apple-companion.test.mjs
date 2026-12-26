/**
 * ウィジェット・Watch の橋渡しの契機（AW-04・pp12-16 §3-4）。本物の `use-apple-companion.ts` を react で描き、橋は偽物（呼び出しを記録する）。
 * store の配線（`proplus-store.ts` が削除の口を付けるか）も、本物の読み込みで確かめる。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, React, render, require } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const real = {
  '@/config/apple-companion': await import('../config/apple-companion.ts'),
  '@/lib/proplus/proplus-permissions-core': await import('../lib/proplus/proplus-permissions-core.ts'),
  '@/lib/proplus/proplus-projection-core': await import('../lib/proplus/proplus-projection-core.ts'),
  '@/lib/proplus/schedule-nav-core': await import('../lib/proplus/schedule-nav-core.ts'),
  '@/lib/proplus/trip-hub-core': await import('../lib/proplus/trip-hub-core.ts'),
};
const { create } = require('zustand');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const DEBOUNCE = real['@/config/apple-companion'].APPLE_COMPANION_NATIVE.saveDebounceMs;

const TRIP = { id: 1, name: 'Paris', started_at: '2026-12-18', ended_at: null };

async function world(t, { companion = true, ...init } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rights = create(() => ({ access: init.access ?? 'full', expirationDate: null }));
  const purchases = create(() => ({ isInitialized: true, isConfigured: true, customerInfo: {} }));
  const proplus = create(() => ({
    data: EMPTY_PROPLUS_STATE_V2, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false,
    drainWatchOps: async () => ({ drained: false }),
  }));
  const trip = create(() => ({ activeTrip: 'activeTrip' in init ? init.activeTrip : TRIP }));
  const i18n = create(() => ({ language: 'ja' }));
  const appListeners = new Set();
  const calls = { publish: [], drain: [], reads: 0, subscribed: 0, ops: new Set() };
  const trips = { rows: [{ id: 1, name: 'Paris', ended: false }, { id: 2, name: 'Old', ended: true }], fail: false, onRead: null };
  const readAllTrips = async () => {
    calls.reads++;
    trips.onRead?.();
    if (trips.fail) throw new Error('db');
    return trips.rows;
  };
  const bridge = {
    publish: async (_kv, facts) => { calls.publish.push(facts); },
    drainOps: async (deps) => { calls.drain.push(deps); return init.took ?? false; },
    addOpsListener: (cb) => { calls.ops.add(cb); return () => calls.ops.delete(cb); },
  };
  const hook = load('hooks/use-apple-companion.ts', {
    ...real,
    'react-native': { AppState: { currentState: 'active', addEventListener: (_n, cb) => { calls.subscribed++; appListeners.add(cb); return { remove: () => appListeners.delete(cb) }; } } },
    '@/hooks/use-proplus': { useProPlusAccess: () => rights((s) => s.access) },
    '@/hooks/use-purchases': { useProPlanDetails: () => ({ expirationDate: rights((s) => s.expirationDate) }) },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips }) },
    '@/i18n': { useAppLanguage: () => i18n((s) => s.language) },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/lib/proplus/proplus-storage': { proPlusPlatform: { kv: {} } },
    '@/lib/proplus/widget-bridge': { appleCompanion: () => (companion ? bridge : null) },
    '@/stores/proplus-store': { useProPlusStore: proplus },
    '@/lib/rights-settled-core': await import('../lib/rights-settled-core.ts'),
    '@/stores/purchases-store': { usePurchasesStore: purchases },
    '@/stores/trip-store': { useTripStore: trip },
  });
  const view = await render(h(hook.AppleCompanionBoot));
  const tick = (ms = DEBOUNCE) => view.act(() => t.mock.timers.tick(ms));
  const facts = () => calls.publish.at(-1)();
  const app = (state) => view.act(() => appListeners.forEach((l) => l(state)));
  return { view, tick, facts, app, appListeners, calls, trips, rights, purchases, proplus, trip, i18n };
}

test('橋が無い Build：購読しない・読まない・timer で何も起きない', async (t) => {
  const w = await world(t, { companion: false });
  await w.tick(60_000);
  assert.deepEqual([w.calls.publish.length, w.calls.drain.length, w.calls.reads, w.calls.subscribed, w.calls.ops.size], [0, 0, 0, 0, 0]);
  await w.view.unmount();
});

test('起動：取り込みを試し、射影は1秒まとめて1回。保存が続く間は延ばす', async (t) => {
  const w = await world(t);
  assert.equal(w.calls.drain.length, 1);
  assert.equal(w.calls.publish.length, 0);
  await w.tick(DEBOUNCE - 1);
  await w.view.act(() => w.proplus.setState({ data: { ...EMPTY_PROPLUS_STATE_V2 } }));
  await w.tick(DEBOUNCE - 1);
  assert.equal(w.calls.publish.length, 0);
  await w.tick(1);
  assert.equal(w.calls.publish.length, 1);
});

test('契機：保存・言語・使用中の旅行・権利の期限。出せなくなった時は待たずに書く', async (t) => {
  const w = await world(t);
  await w.tick();
  let n = w.calls.publish.length;
  for (const change of [
    () => w.i18n.setState({ language: 'en' }),
    () => w.trip.setState({ activeTrip: { ...TRIP, name: 'Lyon' } }),
    () => w.rights.setState({ expirationDate: '2026-12-30T00:00:00.000Z' }),
    () => w.proplus.setState({ deleteIncomplete: true }),
  ]) {
    await w.view.act(change);
    await w.tick();
    assert.equal(w.calls.publish.length, ++n);
  }
  await w.view.act(() => w.rights.setState({ access: 'read_only' }));
  assert.equal(w.calls.publish.length, n + 1, 'timer を進めなくても書く');
});

test('前面への復帰と ops の知らせ。背景へ移る時は何もしない。外した後は購読が残らない', async (t) => {
  const w = await world(t);
  await w.tick();
  const [p, d] = [w.calls.publish.length, w.calls.drain.length];
  await w.app('background');
  assert.deepEqual([w.calls.publish.length, w.calls.drain.length], [p, d]);
  await w.app('active');
  assert.deepEqual([w.calls.publish.length, w.calls.drain.length], [p + 1, d + 1]);
  await w.view.act(() => w.calls.ops.forEach((cb) => cb()));
  assert.equal(w.calls.drain.length, d + 2);
  await w.view.unmount();
  assert.deepEqual([w.appListeners.size, w.calls.ops.size], [0, 0]);
});

test('取り込んだ後は、データが変わらなくても書き直す（ack を返す）', async (t) => {
  const w = await world(t, { took: true });
  assert.equal(w.calls.publish.length, 1);
});

test('取り込んでよいのは full × ok だけ。削除の途中・保存の結果が分からない間は不可', async (t) => {
  const w = await world(t);
  const can = () => w.calls.drain[0].canDrain();
  assert.equal(can(), true);
  await w.view.act(() => w.proplus.setState({ saveUnknown: true }));
  assert.equal(can(), false);
  await w.view.act(() => w.proplus.setState({ saveUnknown: false, loadStatus: { status: 'empty' } }));
  assert.equal(can(), false);
});

test('材料：旅行・時刻帯・終了した旅行。削除の途中は blocked として渡す', async (t) => {
  const w = await world(t);
  await w.tick();
  const f = await w.facts();
  assert.deepEqual(f.trip, { id: 1, name: 'Paris', startDate: '2026-12-18', endDate: null });
  assert.equal(f.tz, 'Asia/Tokyo');
  assert.deepEqual([...f.endedTripIds], [2]);
  await w.view.act(() => w.proplus.setState({ saveUnknown: true }));
  assert.deepEqual((await w.facts()).loadStatus, { status: 'blocked', reason: 'read_error' });
});

test('材料：権利の確認が終わる前は、full でなければ何も書かない', async (t) => {
  const w = await world(t, { access: 'upsell' });
  await w.view.act(() => w.purchases.setState({ isInitialized: false }));
  assert.equal(await w.facts(), null);
  await w.view.act(() => w.purchases.setState({ isInitialized: true, customerInfo: null }));
  assert.equal(await w.facts(), null, '確認に失敗した時（情報が無い）も書かない');
  await w.view.act(() => w.purchases.setState({ isConfigured: false }));
  assert.equal((await w.facts()).access, 'upsell', '課金の設定が無い Build は確定');
  assert.equal(w.calls.reads, 0, 'locked は DB を読まない');
});

test('材料：旅行の一覧が読めなければ投げる（何も書かない）。使用中の旅行が未定の間は null・旅行が無ければ旅行なし', async (t) => {
  const w = await world(t, { activeTrip: null });
  await w.tick();
  assert.equal(await w.facts(), null);
  w.trips.rows = [{ id: 2, name: 'Old', ended: true }];
  assert.equal((await w.facts()).trip, null);
  await w.view.act(() => w.trip.setState({ activeTrip: { ...TRIP, id: 2 } }));
  assert.equal((await w.facts()).trip, null, '終了した旅行は出さない');
  w.trips.fail = true;
  await assert.rejects(w.facts());
});

test('材料：読んでいる間に権利が失われたら、読んだ後の値を使う', async (t) => {
  const w = await world(t);
  await w.tick();
  w.trips.onRead = () => React.act(() => w.rights.setState({ access: 'read_only' }));
  assert.equal((await w.facts()).access, 'read_only');
});

test('背景へ移る時に、待っている書き込みを1回だけ流す', async (t) => {
  const w = await world(t);
  assert.equal(w.calls.publish.length, 0);
  await w.app('inactive');
  assert.equal(w.calls.publish.length, 0);
  await w.app('background');
  assert.equal(w.calls.publish.length, 1);
  await w.tick(DEBOUNCE * 2);
  await w.app('background');
  assert.equal(w.calls.publish.length, 1, '流した timer は残らず、待ちが無ければ何もしない');
});

test('待ちを捨てた後（すぐ書いた後）は、背景へ移っても流さない', async (t) => {
  const w = await world(t);
  await w.view.act(() => w.rights.setState({ access: 'read_only' }));
  const n = w.calls.publish.length;
  await w.app('background');
  assert.equal(w.calls.publish.length, n);
});

test('権利の期限を材料に入れる', async (t) => {
  const w = await world(t);
  await w.view.act(() => w.rights.setState({ expirationDate: '2026-12-30T00:00:00.000Z' }));
  await w.tick();
  assert.equal((await w.facts()).entitlementExpiresAt, '2026-12-30T00:00:00.000Z');
});

test('権利の確認が終わったら書き直す', async (t) => {
  const w = await world(t, { access: 'upsell' });
  await w.view.act(() => w.purchases.setState({ isInitialized: false }));
  const n = w.calls.publish.length;
  await w.view.act(() => w.purchases.setState({ isInitialized: true }));
  assert.equal(w.calls.publish.length, n + 1);
});

test('材料：時刻帯は旅行の予定の物', async (t) => {
  const w = await world(t);
  const event = { id: 'e1', tripId: 1, tz: 'Europe/Paris', startsLocal: '2026-12-20T10:00', endsLocal: null, allDay: false, deletedAt: null };
  await w.view.act(() => w.proplus.setState({ data: { ...EMPTY_PROPLUS_STATE_V2, events: [event] } }));
  await w.tick();
  assert.equal((await w.facts()).tz, 'Europe/Paris');
});

test('材料：データは旅行の一覧を読んだ後の物', async (t) => {
  const w = await world(t);
  await w.tick();
  const later = { ...EMPTY_PROPLUS_STATE_V2 };
  w.trips.onRead = () => React.act(() => w.proplus.setState({ data: later }));
  assert.equal((await w.facts()).state, later);
});

test('取り込みと書き直しの契機：読み込みの終わり・結果不明の解消・full になった時', async (t) => {
  const w = await world(t, { access: 'upsell' });
  const changes = [
    () => w.rights.setState({ access: 'full' }),
    () => w.proplus.setState({ loadStatus: { status: 'loading' } }),
    () => w.proplus.setState({ loadStatus: { status: 'ok' } }),
    () => w.proplus.setState({ saveUnknown: true }),
    () => w.proplus.setState({ saveUnknown: false }),
  ];
  for (const change of changes) {
    await w.tick();
    const [p, d] = [w.calls.publish.length, w.calls.drain.length];
    await w.view.act(change);
    await w.tick();
    assert.equal(w.calls.drain.length, d + 1, String(change));
    assert.equal(w.calls.publish.length, p + 1, String(change));
  }
});

// ─── store の配線 ─────────────────────────────────────────────────────────────────────

function loadStore(companion) {
  let deps;
  const engine = { subscribe: () => () => {}, getState: () => ({ data: 'DATA' }) };
  load('stores/proplus-store.ts', {
    '@/i18n': { getT: () => () => '' },
    '@/lib/proplus/notification-bridge': { notificationBridge: () => null },
    '@/lib/proplus/proplus-engine-core': { createProPlusEngine: (d) => { deps = d; return engine; }, proPlusOps: {} },
    '@/lib/proplus/proplus-store-actions-core': { makeProPlusActions: () => ({}) },
    '@/lib/proplus/proplus-storage': { proPlusPlatform: {} },
    '@/lib/proplus/record-delete-signal': { onRecordsDeleted: () => () => {} },
    '@/lib/proplus/proplus-store-core': { newLocalId: () => 'id' },
    '@/lib/proplus/widget-bridge': { appleCompanion: () => companion },
    '@/lib/proplus/share-inbox': { shareInbox: () => null },
  });
  return deps;
}

test('store：橋が無ければ削除の口を付けない。在れば、手順の access と今のデータを渡す', async () => {
  assert.equal(loadStore(null).hooks, undefined);
  const calls = [];
  const { hooks } = loadStore({ replaceProjection: async (...a) => calls.push(a), clearWatchData: async () => calls.push('watch') });
  await hooks.replaceProjection({ access: 'upsell' });
  await hooks.clearWatchData();
  assert.deepEqual(calls, [['upsell', 'DATA'], 'watch']);
});
