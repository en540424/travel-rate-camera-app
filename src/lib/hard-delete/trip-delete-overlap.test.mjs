/**
 * HD-05 の残りの小さい直し ①（設計書 §12）：起動の続きと、利用者の旅行の切り替えが数ミリ秒で重なる組を数千通り流す。
 * 流れは本物の `trip-delete-flow-core.ts`、DB は node:sqlite と本物の文。時刻は仮想の時計（呼び出し 1 回が 1〜4 ミリ秒）で、
 * 種から決まるので何度流しても同じ結果になる。利用者の切り替えは `use-trips.native.ts` の `switchTrip` と同じ順（DB の 2 文 → 読み直し → store）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const { migrateDatabase } = await import('../../db/schema.ts');
const Q = await import('../../db/queries/hard-delete.ts');
const { getActiveTrips, getTripById, setActiveTrip } = await import('../../db/queries/trips.ts');
const M = await import('./marker-core.ts');
const F = await import('./trip-delete-flow-core.ts');

const flat = (p) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p);
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** 種から決まる乱数 */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 仮想の時計 */
function makeClock() {
  let now = 0;
  let seq = 0;
  const waiting = [];
  const at = (ms, fn) => {
    const item = { t: now + ms, seq: seq++, fn };
    waiting.push(item);
    return () => {
      const i = waiting.indexOf(item);
      if (i >= 0) waiting.splice(i, 1);
    };
  };
  return {
    at,
    sleep: (ms) => new Promise((resolve) => at(ms, resolve)),
    async run(done) {
      let finished = false;
      done.then(() => (finished = true), () => (finished = true));
      for (;;) {
        await flush();
        if (finished) return done;
        let best = 0;
        for (let i = 1; i < waiting.length; i++) {
          const a = waiting[i];
          const b = waiting[best];
          if (a.t < b.t || (a.t === b.t && a.seq < b.seq)) best = i;
        }
        const [item] = waiting.splice(best, 1);
        ok(item, 'the clock has nothing to run');
        now = item.t;
        item.fn();
      }
    },
  };
}

const raw = new DatabaseSync(':memory:');
await migrateDatabase({
  execAsync: async (sql) => raw.exec(sql),
  runAsync: async (sql, ...p) => raw.prepare(sql).run(...flat(p)),
  getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...flat(p)) ?? null,
  getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...flat(p)),
  async withTransactionAsync(task) {
    raw.exec('BEGIN');
    await task();
    raw.exec('COMMIT');
  },
}, { allowV8: true });

/** 旅行 1 を消した直後に落ちた形：行は無い・使用中は 0 件・印は `done: false` */
function reset() {
  raw.exec('DELETE FROM trips; DELETE FROM conversion_history; DELETE FROM exchange_rates');
  const insert = raw.prepare('INSERT INTO trips (id, name, base_currency, is_active, archived_at, created_at, updated_at) VALUES (?, ?, ?, 0, NULL, ?, ?)');
  for (const [id, currency] of [[2, 'EUR'], [3, 'KRW'], [4, 'GBP']]) {
    insert.run(id, `trip${id}`, currency, `2026-0${id}-01 00:00:00`, `2026-0${id}-01 00:00:00`);
  }
}

/** `initial`：始めに store が出している旅行。`x`：消した旅行／`none`：無し（起動の読み込みが重なる）／`default`：読み込みが選んだ先頭 */
async function combo(initial, seed, late = false) {
  reset();
  const rand = random(seed);
  const clock = makeClock();
  const latency = () => 1 + Math.floor(rand() * 4);
  let activated = () => {};
  const firstActivate = new Promise((resolve) => (activated = resolve));
  const call = async (run) => {
    await clock.sleep(latency());
    return run();
  };
  const db = {
    execAsync: (sql) => call(() => raw.exec(sql)),
    runAsync: (sql, ...p) => call(() => {
      const result = raw.prepare(sql).run(...flat(p));
      if (/^UPDATE trips SET is_active = 1/.test(sql)) activated();
      return result;
    }),
    getFirstAsync: (sql, ...p) => call(() => raw.prepare(sql).get(...flat(p)) ?? null),
    getAllAsync: (sql, ...p) => call(() => raw.prepare(sql).all(...flat(p))),
    isInTransactionAsync: () => call(() => raw.isTransaction),
  };
  const row = (id) => ({ ...raw.prepare('SELECT * FROM trips WHERE id = ?').get(id) });
  let shown = initial === 'x' ? { id: 1, base_currency: 'USD', is_active: 1 } : initial === 'default' ? row(4) : null;
  let currency = shown?.base_currency ?? 'USD';
  const store = {
    activeTripId: () => shown?.id ?? null,
    setActiveTrip: (trip) => (shown = trip),
    setSelectedCurrency: (code) => (currency = code),
  };
  const kv = new Map([[M.TRIP_DELETE_MARKER_KEY, JSON.stringify({ v: 1, tripId: 1, startedAt: '2026-12-23T00:00:00.000Z', wasActive: true, photos: [], done: false })]]);
  const flow = F.createTripDelete({
    kv: { get: (k) => call(() => kv.get(k) ?? null), set: (k, v) => call(() => void kv.set(k, v)), remove: (k) => call(() => void kv.delete(k)) },
    now: () => new Date('2026-12-23T00:00:00Z'),
    schedule: (callback, ms) => clock.at(ms, callback),
    db: {
      presence: (id, waitMs) => Q.readTripPresence(db, id, { waitMs }),
      deleteRow: (id, waits) => Q.deleteTripRow(db, id, waits),
      sweep: (id, options) => Q.sweepTripHistory(db, id, options),
      surviving: (id, waitMs) => Q.readSurvivingHistoryRecords(db, id, { waitMs }),
      imageUris: async () => [],
      coverPhoto: async () => null,
      liveTrips: () => getActiveTrips(db),
      async activateIfNone(trip) {
        await Q.activateTripIfNoneActive(db, trip.id);
        return getTripById(db, trip.id);
      },
      moveActive: (toId, fromIds) => Q.moveActiveTrip(db, toId, fromIds),
    },
    activeStore: store,
    proPlus: {
      load: async () => {},
      view: () => ({ status: 'ready', loadStatus: { status: 'empty' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false }),
      scan: async () => 'clear',
      purge: async () => {
        if (late) await clock.sleep(500);
        return call(() => ({ status: 'done' }));
      },
    },
    files: null,
    localLanguage: { remove: () => call(() => true) },
    tripRegions: { remove: () => call(() => true) },
  }, F.createTripDeleteQueue());

  /** 起動の読み込み（`use-trips` の最初の effect）と同じ */
  const load = async () => {
    if (initial !== 'none') return;
    await clock.sleep(Math.floor(rand() * 40));
    const trips = await getActiveTrips(db);
    const trip = trips.find((t) => t.is_active === 1) ?? trips[0] ?? null;
    if (trip) {
      shown = trip;
      currency = trip.base_currency;
    }
  };
  let chosen = null;
  const user = async () => {
    await clock.sleep(Math.floor(rand() * 90));
    const target = [2, 3, 4][Math.floor(rand() * 3)];
    const live = await getActiveTrips(db);
    if (!live.some((t) => t.id === target)) return;
    chosen = target;
    await setActiveTrip(db, target);
    const trip = await getTripById(db, target);
    shown = trip;
    currency = trip.base_currency;
  };
  /**
   * 利用者の切り替えの 1 文目（全部外す）が、こちらの 1 文より前・2 文目と store が、こちらの比べ直しより後。
   * 直せるのは流れの最後の比べ直しだけ（こちらの 1 文から 75 ミリ秒後＝待ち 50 ミリ秒の読み直しより後、最後の比べ直しより前）
   */
  const lateUser = async () => {
    await firstActivate;
    await clock.sleep(75);
    chosen = 3;
    await db.runAsync("UPDATE trips SET is_active = 1, updated_at = datetime('now') WHERE id = ?", 3);
    shown = await getTripById(db, 3);
    currency = shown.base_currency;
  };
  const resume = async () => {
    await flow.resumeFront();
    await flow.resume();
  };
  await clock.run(Promise.all([resume(), late ? lateUser() : user(), load()]));

  const actives = raw.prepare('SELECT id, base_currency FROM trips WHERE is_active = 1 AND archived_at IS NULL').all();
  const mismatch = actives.length !== 1 || shown?.id !== actives[0].id || currency !== actives[0].base_currency;
  const lost = chosen !== null && (actives.length !== 1 || actives[0].id !== chosen || shown?.id !== chosen);
  return { mismatch, lost, chosen };
}

for (const initial of ['x', 'none', 'default']) {
  test(`起動の続きと利用者の切り替えの重なり 1,200 組（始めの store：${initial}）：食い違い 0・利用者の選んだ方が残る`, async (t) => {
    const mismatch = [];
    const lost = [];
    let switched = 0;
    for (let seed = 1; seed <= 1200; seed++) {
      const r = await combo(initial, seed);
      if (r.mismatch) mismatch.push(seed);
      if (r.lost) lost.push(seed);
      if (r.chosen !== null) switched += 1;
    }
    t.diagnostic(`mismatch ${mismatch.length} / lost ${lost.length} / switched ${switched}`);
    equal(switched, 1200);
    deepEqual([mismatch.length, lost.length, mismatch.slice(0, 5), lost.slice(0, 5)], [0, 0, [], []]);
  });
}

test('利用者の切り替えの後半が、こちらの比べ直しの後に届く：流れの最後の比べ直しが直す', async () => {
  const r = await combo('x', 1, true);
  deepEqual([r.mismatch, r.lost, r.chosen], [false, false, 3]);
});

const activeIds = () => raw.prepare('SELECT id FROM trips WHERE is_active = 1 ORDER BY id').all().map((r) => r.id);
const plain = { runAsync: async (sql, ...p) => raw.prepare(sql).run(...flat(p)) };

test('使用中を付ける 1 文は、使用中が 0 件の時だけ効く', async () => {
  reset();
  raw.exec('UPDATE trips SET is_active = 1 WHERE id = 2');
  await Q.activateTripIfNoneActive(plain, 3);
  deepEqual(activeIds(), [2]);
});

test('使用中を移す 1 文は、移す元が使用中で、移す先が生きている時だけ効く', async () => {
  reset();
  raw.exec('UPDATE trips SET is_active = 1 WHERE id = 4');
  await Q.moveActiveTrip(plain, 3, [2]);
  deepEqual(activeIds(), [4]);
  reset();
  raw.exec("UPDATE trips SET is_active = 1 WHERE id = 2; UPDATE trips SET archived_at = '2026-01-01' WHERE id = 3");
  await Q.moveActiveTrip(plain, 3, [2]);
  deepEqual(activeIds(), [2]);
});
