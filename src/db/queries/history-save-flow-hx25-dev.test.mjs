/**
 * H-X25 5-B・B5 小8：開発の Build（`__DEV__` が真・「無料版の上限を無視する」`DEV_BYPASS_FREE_LIMITS`）での `saveHistoryEntryToTrip`。
 * このファイルは**別のプロセスで `__DEV__` を true にして読む**（`config/limits-dev-plan.test.mjs` と同じ。本番相当〈`__DEV__=false`〉の試験は `history-save-flow-hx25.test.mjs`）。
 *
 * 起きていた不具合：②の判定（`isTripReadOnly`）は開発の Build の「上限を無視する」を見て Free でも通すのに、⑤の基準通貨の読み直しの選びは `deps.isPro` を直接見ていたため、
 * 開発の Build で Free が終了した旅行へ足すと、②を通った後に⑤が「終了していない行だけ」を読んで `'missing'` で落ちた。選びを②と同じ判定にそろえた（`isTripReadOnly(deps.isPro, tripId, null)`）。
 *
 *   B5-14 開発の Build：Free が終了した旅行・記録対象でない旅行へ足せる（'missing' で落ちない）。上限（10件）も無視。判定の後に旅行が終了しても止まらない（Pro と同じ）
 *   B5-14 DEV 版のプランの切り替えで Free を選んでいる間（上限の解除を止める）は本番の Free と同じ：readOnly で止まり、判定の後に終了すれば 'missing'。戻すのを忘れない
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = true;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const FLOW = await import('./history-save-flow.ts');
const { TripHomeCurrencyChangedError } = await import('./trips-core.ts');
const L = await import('../../config/limits.ts');

const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const PRAGMA = 'PRAGMA table_info(conversion_history)';
const one = (s) => s.replace(/\s+/g, ' ').trim();

/** ended（終了）・live（使用中・記録対象）・other（生きているが記録対象でない） */
async function newWorld(v8) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, v8 ? { allowV8: true } : undefined);
  const mk = (name) => T.insertTrip(db, { name, budget_jpy: 1000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  const w = { db, ended: await mk('ended'), live: await mk('live'), other: await mk('other') };
  await T.setActiveTrip(db, w.live);
  await T.archiveTrip(db, w.ended);
  return w;
}
const tripsSnapshot = (db) => db.getAllAsync('SELECT * FROM trips ORDER BY id').then((rs) => rs.map((r) => ({ ...r })));
const rows = async (db) => (await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id')).map((r) => ({ ...r }));
function makeDeps(db, isPro) {
  const events = [];
  return {
    deps: { db, isPro, canSave: (count) => L.canSaveEntry(isPro, count), saving: { current: false }, reloadAfterWrite: async () => { events.push('reload'); } },
    events,
  };
}
const trip = (id) => ({ id, target_currency: 'JPY' });
const input = (over = {}) => ({ currency: 'USD', foreignAmount: 10.5, jpyAmount: 1600.25, rateUsed: 152.5, memo: 'メモ', isPurchased: true, expectedHome: 'JPY', provenance: MANUAL, ...over });
const endTripNow = (w, id) => w.db._raw.exec(`UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ${id}`);
function beforeSql(w, when, fire) {
  let fired = 0;
  for (const name of ['getAllAsync', 'getFirstAsync', 'runAsync']) {
    const orig = w.db[name].bind(w.db);
    w.db[name] = (sql, ...r) => {
      if (fired === 0 && when(one(String(sql)))) { fired += 1; fire(); }
      return orig(sql, ...r);
    };
  }
  return () => fired;
}
const WINDOWS = [
  ['列の確認（PRAGMA）の直前', (s) => s.startsWith(PRAGMA)],
  ['件数の読み取りの直前', (s) => /COUNT/i.test(s)],
  ['基準通貨の読み直しの直前', (s) => /^SELECT target_currency FROM trips/.test(s)],
];

test("B5-14 開発の Build（__DEV__=true・上限を無視する）：Free が終了した旅行・記録対象でない旅行へ足せて 'missing' で落ちない。上限も無視。旅行の行は変わらない（版 7・版 8）", async () => {
  L.setDevLimitBypassSuspended(false);
  ok(L.canSaveEntry(false, L.FREE_LIMITS.saves), '前提：開発の Build の「上限を無視する」が効いている（__DEV__ が真で読めている）');
  equal(L.isTripReadOnly(false, 2, null), false, '前提：Free でも読むだけの判定は偽');
  for (const v8 of [false, true]) {
    const w = await newWorld(v8);
    const before = await tripsSnapshot(w.db);
    const { deps, events } = makeDeps(w.db, false);
    for (const id of [w.ended, w.other, w.live]) deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(id), input()), { blocked: false }, `v8=${v8} trip=${id}`);
    for (let i = 0; i < L.FREE_LIMITS.saves + 2; i++) deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ provenance: undefined })), { blocked: false });
    const perTrip = Object.fromEntries((await rows(w.db)).reduce((m, r) => m.set(r.trip_id, (m.get(r.trip_id) ?? 0) + 1), new Map()));
    deepEqual(perTrip, { [w.ended]: L.FREE_LIMITS.saves + 3, [w.other]: 1, [w.live]: 1 });
    equal(events.length, 3 + L.FREE_LIMITS.saves + 2);
    equal(deps.saving.current, false);
    deepEqual(await tripsSnapshot(w.db), before, '旅行の行は変わらない（終了も使用中の印も）');
  }
});

test('B5-14 開発の Build：判定の後に記録対象の旅行が終了しても止まらない（Pro と同じ）。基準通貨の食い違いは今までどおり止まる', async () => {
  L.setDevLimitBypassSuspended(false);
  for (const v8 of [false, true]) {
    for (const [name, when] of WINDOWS) {
      const w = await newWorld(v8);
      const fired = beforeSql(w, when, () => endTripNow(w, w.live));
      const { deps, events } = makeDeps(w.db, false);
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: false }, `${name} v8=${v8}`);
      equal(fired(), 1, `${name}：割り込みが実行された`);
      const all = await rows(w.db);
      equal(all.length, 1);
      equal(all[0].trip_id, w.live);
      deepEqual(events, ['reload']);
    }
    const w = await newWorld(v8);
    const { deps } = makeDeps(w.db, false);
    await rejects(FLOW.saveHistoryEntryToTrip(deps, { id: w.ended, target_currency: 'KRW' }, input({ expectedHome: 'KRW' })), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed');
    equal((await rows(w.db)).length, 0);
  }
});

test("B5-14 DEV 版のプランの切り替えで Free を選んでいる間（上限の解除を止める）は本番の Free と同じ：終了した旅行は readOnly・判定の後に終了すれば 'missing'。終わったら戻す", async () => {
  try {
    L.setDevLimitBypassSuspended(true);
    equal(L.isTripReadOnly(false, 2, null), true, '前提：上限の解除が止まっている');
    for (const v8 of [false, true]) {
      const w = await newWorld(v8);
      const { deps } = makeDeps(w.db, false);
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), { blocked: true, reason: 'readOnly' });
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.other), input()), { blocked: true, reason: 'readOnly' });
      equal((await rows(w.db)).length, 0);
      for (const [name, when] of WINDOWS) {
        const w2 = await newWorld(v8);
        const fired = beforeSql(w2, when, () => endTripNow(w2, w2.live));
        const { deps: d2, events } = makeDeps(w2.db, false);
        await rejects(FLOW.saveHistoryEntryToTrip(d2, trip(w2.live), input()), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing', `${name} v8=${v8}`);
        equal(fired(), 1);
        equal((await rows(w2.db)).length, 0);
        deepEqual(events, []);
      }
    }
    // Pro は上限の解除の有無によらず、終了した旅行へ足せる
    const w = await newWorld(true);
    const { deps } = makeDeps(w.db, true);
    deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), { blocked: false });
  } finally {
    L.setDevLimitBypassSuspended(false);
  }
  equal(L.isTripReadOnly(false, 2, null), false, '終わったら開発の Build の既定（上限を無視する）へ戻っている');
});
