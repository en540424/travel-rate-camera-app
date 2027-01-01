/**
 * 旅行の表紙を持つ保存の側（`design/trip-cover-design-2027-01.md` §1）：`setTripCover`・使っている写真の数え方・列の無い DB（版 7）・
 * Web の行の書き換えと往復。本物の `migrateDatabase` と node:sqlite の上で実行する。
 */
import { deepEqual, equal, rejects } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const S = await import('../schema.ts');
const Q = await import('./trip-cover.ts');
const T = await import('./trips.ts');
const F = await import('./trip-write-flow.ts');
const { tripCoverOf } = await import('../../config/trip-cover.ts');

const COVER = { photo: 'trip-cover-1-a.jpg', x: 0.25, y: 0.75, scale: 1.5 };
const COLS = ['cover_photo', 'cover_x', 'cover_y', 'cover_scale'];

async function open({ v8 = true, trips = 3 } = {}) {
  const db = openExpoSqliteCompat(':memory:');
  await S.migrateDatabase(db, { allowV8: v8 });
  for (let i = 1; i <= trips; i++) {
    await db.runAsync(
      "INSERT INTO trips (name, budget_jpy, base_currency, target_currency, manual_rate, created_at, updated_at, archived_at) VALUES (?, 1000.5, 'USD', 'JPY', 150.123456789, '2026-01-01 00:00:00', '2020-01-01 00:00:00', ?)",
      `旅行${i}`, i === 3 ? '2026-02-01 00:00:00' : null,
    );
    await db.runAsync("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES ('USD', 1.1, 165.13, 150.12, ?, ?)", i, `file:///d/photos/r${i}.jpg`);
  }
  return db;
}
/** `skip` 以外の全部の値（値・保存型・quote） */
async function dump(db, skip = []) {
  const out = {};
  for (const table of ['trips', 'conversion_history', 'exchange_rates']) {
    const cols = (await db.getAllAsync(`PRAGMA table_info(${table})`)).map((c) => c.name).filter((c) => !skip.includes(c));
    out[table] = await db.getAllAsync(`SELECT ${cols.map((c) => `quote("${c}") AS "${c}", typeof("${c}") AS "t:${c}"`).join(', ')} FROM ${table} ORDER BY rowid`);
  }
  return out;
}
const coversOf = async (db) => (await db.getAllAsync(`SELECT ${COLS.join(', ')} FROM trips ORDER BY id`)).map((r) => ({ ...r }));
const NONE = { cover_photo: null, cover_x: null, cover_y: null, cover_scale: null };

test('書く・外す：その旅行の 4 列と updated_at だけが変わる（ほかの旅行・記録・レートの値は 1 つも変わらない）', async () => {
  const db = await open();
  const skip = [...COLS, 'updated_at'];
  const before = await dump(db, skip);
  equal(await Q.setTripCover(db, 2, COVER), true);
  deepEqual(await coversOf(db), [NONE, { cover_photo: COVER.photo, cover_x: 0.25, cover_y: 0.75, cover_scale: 1.5 }, NONE]);
  deepEqual(await dump(db, skip), before);
  const stamps = (await db.getAllAsync('SELECT updated_at FROM trips ORDER BY id')).map((r) => r.updated_at);
  deepEqual([stamps[0], stamps[2], stamps[1] > '2026'], ['2020-01-01 00:00:00', '2020-01-01 00:00:00', true]);
  deepEqual(tripCoverOf(await T.getTripById(db, 2)), COVER);
  equal(await Q.getTripCoverPhoto(db, 2), COVER.photo);
  equal(await Q.setTripCover(db, 2, null), true);
  deepEqual(await coversOf(db), [NONE, NONE, NONE]);
  equal(await Q.getTripCoverPhoto(db, 2), null);
  deepEqual(await dump(db, skip), before);
  equal(await Q.setTripCover(db, 99, COVER), false, '無い旅行');
  equal(await Q.getTripCoverPhoto(db, 99), null);
});

test('旅行の更新（`updateTrip`）は表紙を変えない', async () => {
  const db = await open();
  await Q.setTripCover(db, 1, COVER);
  await T.updateTrip(db, 1, { name: '新しい名前', budget_jpy: 5 });
  deepEqual(tripCoverOf(await T.getTripById(db, 1)), COVER);
});

test('使っている写真：全部の記録と、終了した旅行も含む全部の旅行の表紙', async () => {
  const db = await open();
  await Q.setTripCover(db, 1, COVER);
  await Q.setTripCover(db, 2, COVER);
  await Q.setTripCover(db, 3, { ...COVER, photo: 'finished.jpg' });
  deepEqual((await Q.getPhotosInUse(db)).sort(), ['file:///d/photos/r1.jpg', 'file:///d/photos/r2.jpg', 'file:///d/photos/r3.jpg', 'finished.jpg', COVER.photo].sort());
});

test('使っている写真：表紙を読めない時は投げる（「使っていない」にしない）', async () => {
  const db = await open();
  const failing = (pattern) => ({ ...db, getAllAsync: (sql, ...p) => (pattern.test(sql) ? Promise.reject(new Error('locked')) : db.getAllAsync(sql, ...p)) });
  await rejects(() => Q.getPhotosInUse(failing(/PRAGMA table_info/)), /locked/);
  await rejects(() => Q.getPhotosInUse(failing(/cover_photo/)), /locked/);
  await rejects(() => Q.getPhotosInUse(failing(/image_uri/)), /locked/);
  await rejects(() => Q.getTripCoverPhoto(failing(/PRAGMA table_info/), 1), /locked/);
});

test('版 7 の DB（列が無い）：書かずに false・表紙なし・使っている写真は記録だけ。移行の後は同じ接続で書ける', async () => {
  const db = await open({ v8: false });
  const before = await dump(db);
  equal(await Q.hasTripCoverColumns(db), false);
  equal(await Q.setTripCover(db, 1, COVER), false);
  equal(await Q.getTripCoverPhoto(db, 1), null);
  deepEqual((await Q.getPhotosInUse(db)).length, 3);
  deepEqual(await dump(db), before);
  await S.migrateDatabase(db, { allowV8: true });
  equal(await Q.hasTripCoverColumns(db), true);
  equal(await Q.setTripCover(db, 1, COVER), true);
});

test('4 列の一部だけがある DB：書かないが、名前の列が在れば「使っている」に数える', async () => {
  const db = await open({ v8: false });
  await db.runAsync('ALTER TABLE trips ADD COLUMN cover_photo TEXT');
  await db.runAsync("UPDATE trips SET cover_photo = 'half.jpg' WHERE id = 1");
  equal(await Q.hasTripCoverColumns(db), false);
  equal(await Q.setTripCover(db, 1, COVER), false);
  equal(await Q.getTripCoverPhoto(db, 1), 'half.jpg');
  equal((await Q.getPhotosInUse(db)).includes('half.jpg'), true);
});

/** 使用中の旅行の store の代わり */
function storeFor(activeId) {
  const s = { trip: null, currencies: [] };
  s.deps = { activeTripId: () => activeId, setActiveTrip: (t) => void (s.trip = t), setSelectedCurrency: (c) => void s.currencies.push(c) };
  return s;
}

test('native の入口：書ける・使用中の旅行へ映る（通貨は触らない）・前の名前が読める・版 7 では「使えない」', async () => {
  const db = await open();
  const store = storeFor(1);
  const ops = F.createDbTripOps(db, store.deps);
  deepEqual([await ops.tripCoverSupported(), await ops.setTripCover(1, COVER), await ops.readTripCoverPhoto(1)], [true, true, COVER.photo]);
  deepEqual([tripCoverOf(store.trip), store.currencies], [COVER, []]);
  const old = F.createDbTripOps(await open({ v8: false }), storeFor(1).deps);
  deepEqual([await old.tripCoverSupported(), await old.setTripCover(1, COVER), await old.readTripCoverPhoto(1)], [false, false, null]);
});

test('native の入口：書けた後に投げた時も読み直して、今の表紙の名前を持つ（呼び手へは投げる）', async () => {
  const db = await open();
  const store = storeFor(1);
  const broken = new Proxy(db, {
    get(target, key) {
      if (key !== 'runAsync') return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
      return async (...args) => { await target.runAsync(...args); throw new Error('boom'); };
    },
  });
  await rejects(() => F.createDbTripOps(broken, store.deps).setTripCover(1, COVER), /boom/);
  deepEqual(tripCoverOf(store.trip), COVER);
});

test('Web の入口：localStorage の行へ書き、読み直すと同じ・外すと消える', async () => {
  let saved = [{ id: 1, name: 'a', is_active: 1, base_currency: 'USD', color: 'sea', archived_at: null }, { id: 2, name: 'b', is_active: 0, base_currency: 'KRW', color: 'sand', archived_at: null }];
  const io = { load: () => saved.map((t) => ({ ...t })), persist: (rows) => void (saved = JSON.parse(JSON.stringify(rows))), now: () => 'now', readHistoryRaw: () => null };
  const ops = F.createWebTripOps(io, storeFor(1).deps);
  deepEqual([await ops.tripCoverSupported(), await ops.readTripCoverPhoto(2), await ops.setTripCover(2, COVER), await ops.readTripCoverPhoto(2)], [true, null, true, COVER.photo]);
  deepEqual([tripCoverOf(saved[1]), tripCoverOf(saved[0]), saved[1].name], [COVER, null, 'b']);
  equal(await ops.setTripCover(2, null), true);
  equal(tripCoverOf(saved[1]), null);
  equal(await ops.setTripCover(9, COVER), false);
});

test('Web：その旅行の行だけを書き換え、ほかの行は同じ物のまま・無い旅行は何も変えない', () => {
  const rows = [{ id: 1, name: 'a', updated_at: 'x' }, { id: 2, name: 'b', updated_at: 'x', ...NONE }];
  const r = Q.setTripCoverInRows(rows, 2, COVER, 'now');
  equal(r.changed, true);
  equal(r.rows[0], rows[0]);
  deepEqual(r.rows[1], { id: 2, name: 'b', updated_at: 'now', cover_photo: COVER.photo, cover_x: 0.25, cover_y: 0.75, cover_scale: 1.5 });
  deepEqual(Q.setTripCoverInRows(r.rows, 2, null, 'later').rows[1], { id: 2, name: 'b', updated_at: 'later', ...NONE });
  deepEqual(Q.setTripCoverInRows(rows, 9, COVER, 'now'), { changed: false, rows });
});
