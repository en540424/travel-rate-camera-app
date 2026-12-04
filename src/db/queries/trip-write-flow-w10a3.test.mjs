/**
 * W-10a3 小-24：確認の「使う」の**配線**。`trip-write-flow.ts` の `confirmTripAutoRate`（旅行の書き込みの入口）が、
 * 条件つきの関数（DB：`confirmTripAutoRate`・Web：`confirmTripAutoRateInRows`）を呼ぶ事を、本物の DB（node:sqlite・版 8）／偽の localStorage で、
 * **流れの入口（`createDbTripOps` / `createWebTripOps` が返す関数）から**呼んで固定する。
 *
 * 条件の少ない `setTripAutoRate`（アーカイブも新しさも見ない）へ入れ替えると、アーカイブ済み・より新しい値の旅行へ書いてしまう → この試験が落ちる
 * （検品者の変異 D14・D15）。書かなかった時は false・旅行の行は不変・保存しない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const A = await import('./trip-auto-rate.ts');
const F = await import('./trip-write-flow.ts');

async function newV8() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  return db;
}

const NOW = new Date('2026-12-03T06:00:00.000Z');
const OLD = '2026-12-03T05:00:00.000Z';
const NEW = '2026-12-03T05:30:00.000Z';
const val = (rate, fetchedAt, local = 'USD', home = 'JPY') => ({ rate, local, home, date: '2026-12-02', provider: 'frankfurter', fetchedAt });
const row = (db, id) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);
const autoTrip = (db, value) =>
  T.insertTrip(db, { name: 'a', budget_jpy: 1000, base_currency: value.local, target_currency: value.home, manual_rate: 0, autoRate: value });

function fakeStore(active) {
  const s = { active, applied: [], currencies: [], activeTripId: () => s.active, setActiveTrip: (t) => s.applied.push(t), setSelectedCurrency: (c) => s.currencies.push(c) };
  return s;
}

test('小-24（DB）：アーカイブ済みの旅行へは、流れの入口から呼んでも書かない（false・行は不変）', async () => {
  const db = await newV8();
  const id = await autoTrip(db, val(150, OLD));
  await db.runAsync("UPDATE trips SET archived_at = '2026-12-02 00:00:00' WHERE id = ?", id);
  const before = await row(db, id);
  const ops = F.createDbTripOps(db, fakeStore(id));
  equal(await ops.confirmTripAutoRate(id, val(160, NEW), NOW), false);
  deepEqual(await row(db, id), before, 'アーカイブ済みの旅行は変わらない');
});

test('小-24（DB）：旅行の今の値より取得日時が新しくない値（同じ・古い）は、流れの入口から呼んでも書かない。新しければ書く', async () => {
  const db = await newV8();
  const id = await autoTrip(db, val(150, NEW));
  const before = await row(db, id);
  const ops = F.createDbTripOps(db, fakeStore(id));
  equal(await ops.confirmTripAutoRate(id, val(160, OLD), NOW), false, '古い');
  equal(await ops.confirmTripAutoRate(id, val(160, NEW), NOW), false, '同じ');
  deepEqual(await row(db, id), before, '書かれていない');
  equal(await ops.confirmTripAutoRate(id, val(170, '2026-12-03T05:45:00.000Z'), NOW), true, '新しい');
  equal((await row(db, id)).auto_rate, 170);
});

test('小-24（Web）：アーカイブ済み・より新しい値の旅行へは、流れの入口から呼んでも書かない（false・保存しない・行は不変）。新しければ1回保存する', async () => {
  const webRow = (over = {}) => ({
    id: 1, name: 'w', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, budget_jpy: 0, started_at: null, ended_at: null,
    is_active: 1, created_at: '2026-12-01 00:00:00', updated_at: '2026-12-01 00:00:00', archived_at: null,
    rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null,
    ...A.autoTripColumns(val(150, NEW)), ...over,
  });
  const make = (rows) => {
    const io = { rows, persists: [], load: () => io.rows.map((r) => ({ ...r })), persist: (next) => { io.persists.push(next); io.rows = next; }, now: () => '2026-12-03 06:00:00', readHistoryRaw: () => null };
    return io;
  };
  const archived = make([webRow({ archived_at: '2026-12-02 00:00:00' })]);
  const b1 = JSON.stringify(archived.rows);
  equal(await F.createWebTripOps(archived, fakeStore(1)).confirmTripAutoRate(1, val(170, '2026-12-03T05:45:00.000Z'), NOW), false, 'アーカイブ済み');
  equal(archived.persists.length, 0);
  equal(JSON.stringify(archived.rows), b1);
  const fresh = make([webRow()]);
  const b2 = JSON.stringify(fresh.rows);
  const ops = F.createWebTripOps(fresh, fakeStore(1));
  equal(await ops.confirmTripAutoRate(1, val(160, OLD), NOW), false, '古い');
  equal(await ops.confirmTripAutoRate(1, val(160, NEW), NOW), false, '同じ');
  equal(fresh.persists.length, 0);
  equal(JSON.stringify(fresh.rows), b2);
  equal(await ops.confirmTripAutoRate(1, val(170, '2026-12-03T05:45:00.000Z'), NOW), true, '新しい');
  equal(fresh.persists.length, 1);
  ok(fresh.rows[0].auto_rate === 170);
});
