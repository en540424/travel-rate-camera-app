/**
 * HD-02：旅行の完全削除・全データの削除の DB の文（`hard-delete.ts`）。設計書 §3-1・§3-2・§3-6〜3-8・§11 と db-guardian の条件 A-1〜A-4・試験 1〜9。
 * 本物の `migrateDatabase` で作った node:sqlite の DB（版 7 と版 8）で流す。包みは本物の expo-sqlite と同じ形
 * （`withTransactionAsync` は BEGIN も try の中・失敗で ROLLBACK。`isInTransactionAsync` あり）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { migrateDatabase } = await import('../schema.ts');
const HD = await import('./hard-delete.ts');
const T = await import('./trips.ts');

const NO_SLEEP = async () => {};
const WAIT = { waitMs: 1000, sleep: NO_SLEEP };
const DEL = { waitBeforeMs: 1000, waitAfterMs: 1000, sleep: NO_SLEEP };
const INVALID = [NaN, -1, 1.5, null, undefined, '1', Infinity, 2 ** 53, {}, [1]];

const flat = (params) => (params.length === 1 && Array.isArray(params[0]) ? params[0] : params);

/**
 * `hooks.before(sql, raw)`・`hooks.after(sql, raw)` は各文の前後に呼ぶ（投げれば、その文の失敗になる）。
 * `fakeChanges`：`changes` に偽の数を返す。
 */
function wrap(raw) {
  const log = [];
  const hooks = { before: null, after: null, fakeChanges: null };
  const call = async (sql, params, run) => {
    const s = String(sql).trim();
    log.push({ sql: s, params });
    await hooks.before?.(s, raw);
    const out = run();
    await hooks.after?.(s, raw);
    return out;
  };
  const db = {
    raw,
    log,
    hooks,
    execAsync: (sql) => call(sql, [], () => raw.exec(sql)),
    runAsync: (sql, ...p) =>
      call(sql, flat(p), () => {
        const r = raw.prepare(sql).run(...flat(p));
        return { lastInsertRowId: Number(r.lastInsertRowid), changes: hooks.fakeChanges ?? Number(r.changes) };
      }),
    getFirstAsync: (sql, ...p) => call(sql, flat(p), () => raw.prepare(sql).get(...flat(p)) ?? null),
    getAllAsync: (sql, ...p) => call(sql, flat(p), () => raw.prepare(sql).all(...flat(p))),
    isInTransactionAsync: async () => raw.isTransaction,
    async withTransactionAsync(task) {
      try {
        await db.execAsync('BEGIN');
        await task();
        await db.execAsync('COMMIT');
      } catch (e) {
        await db.execAsync('ROLLBACK');
        throw e;
      }
    },
  };
  return db;
}

async function newDb(version) {
  const db = wrap(new DatabaseSync(':memory:'));
  await migrateDatabase(db, { allowV8: version === 8 });
  equal(db.raw.prepare('PRAGMA user_version').get().user_version, version);
  db.log.length = 0;
  return db;
}

function addTrip(db, id, { active = 0, archived = null, created = '2026-01-01 00:00:00' } = {}) {
  db.raw
    .prepare('INSERT INTO trips (id, name, is_active, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, `trip${id}`, active, archived, created, '2026-01-01 00:00:00');
}
function addRecord(db, id, tripId, image = null) {
  db.raw
    .prepare(
      `INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri)
       VALUES (?, 'USD', 1, 150, 150, ?, ?)`,
    )
    .run(id, tripId, image);
}
const addRate = (db, currency) =>
  db.raw.prepare('INSERT INTO exchange_rates (currency, rate) VALUES (?, 1)').run(currency);

const rows = (db, table) => db.raw.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map((r) => ({ ...r }));
const ids = (db, table) => rows(db, table).map((r) => r.id);
const activeIds = (db) => rows(db, 'trips').filter((t) => t.is_active === 1).map((t) => t.id);
const snapshot = (db) => ({
  trips: rows(db, 'trips'),
  history: rows(db, 'conversion_history'),
  rates: rows(db, 'exchange_rates'),
});
const seqs = (db) =>
  Object.fromEntries(db.raw.prepare('SELECT name, seq FROM sqlite_sequence').all().map((r) => [r.name, r.seq]));
const shape = (db) => ({
  version: db.raw.prepare('PRAGMA user_version').get().user_version,
  schema: db.raw.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all().map((r) => ({ ...r })),
});
const writes = (db) => db.log.filter((e) => /^(DELETE|UPDATE|INSERT|BEGIN|DROP|ALTER|VACUUM)/i.test(e.sql));

/** 旅行 1（消す・使用中）・2・3 と、その記録・旅行の無い記録 */
async function seeded(version) {
  const db = await newDb(version);
  addTrip(db, 1, { active: 1 });
  addTrip(db, 2);
  addTrip(db, 3, { archived: '2026-02-01 00:00:00' });
  addRecord(db, 1, 1, 'file:///d/photos/a.jpg');
  addRecord(db, 2, 2, 'file:///d/photos/b.jpg');
  addRecord(db, 3, null, 'file:///d/photos/c.jpg');
  addRecord(db, 4, 1, 'file:///d/photos/a.jpg');
  addRecord(db, 5, 1);
  addRecord(db, 6, 3);
  addRate(db, 'USD');
  db.log.length = 0;
  return db;
}

const sweep = (db, tripId, extra = {}) => {
  const kept = [];
  return HD.sweepTripHistory(db, tripId, {
    ...WAIT,
    keepImageUris: async (uris) => {
      kept.push(...uris);
      return true;
    },
    ...extra,
  }).then((result) => ({ result, kept }));
};

const ceilingOf = async (db) => {
  const r = await HD.readIdCeiling(db, WAIT);
  equal(r.kind, 'ok');
  return r.ceiling;
};

/**
 * 上限は (maxTripId 3, maxHistoryId 10)。旅行 4・5 は後から作った物。
 * 残るのは：旅行 4・5 と、その記録・旅行の無い後の記録（`trip_id` が NULL）
 */
const KEEP = { maxTripId: 3, maxHistoryId: 10 };
async function keepScene(version, { oldActive }) {
  const db = await newDb(version);
  addTrip(db, 1, { active: oldActive ? 1 : 0 });
  addTrip(db, 3, { archived: '2026-02-01 00:00:00' });
  addTrip(db, 4, { active: oldActive ? 0 : 1, created: '2026-03-01 00:00:00' });
  addTrip(db, 5, { created: '2026-03-01 00:00:00' });
  addRecord(db, 1, 1, 'p1'); // 前の旅行の古い記録
  addRecord(db, 2, 3); // 前の終了した旅行の古い記録
  addRecord(db, 3, null); // 旅行の無い古い記録
  addRecord(db, 4, 99); // 行の無い旅行の古い記録
  addRecord(db, 11, 1); // 前の旅行へ後から足した記録（旅行と一緒に消える）
  addRecord(db, 12, 4, 'p4'); // 新しい旅行の記録
  addRecord(db, 13, null); // 旅行の無い後の記録
  addRecord(db, 14, 50); // 旅行の無い後の記録（trip_id が上限より大きい）
  addRecord(db, 15, 2); // 旅行の無い後の記録（trip_id が上限以下）
  addRecord(db, 16, 0); // trip_id が 0
  addRecord(db, 17, 5);
  addRate(db, 'USD');
  db.log.length = 0;
  return db;
}

for (const version of [7, 8]) {
  describe(`版 ${version}`, () => {
    /* ───── 入力の検査 ───── */

    test('ROLLBACK が効いたのに投げた後は、もう一度 ROLLBACK しない（直後に始まった他の取引を戻さない）', async () => {
      const db = await seeded(version);
      const ceiling = await ceilingOf(db);
      let rolledBack = false;
      let otherBegun = false;
      const otherBegins = () => {
        if (rolledBack && !otherBegun) {
          otherBegun = true;
          db.raw.exec('BEGIN');
        }
      };
      db.hooks.before = (s) => {
        if (s === 'ROLLBACK') otherBegins();
        if (s === 'DELETE FROM exchange_rates') throw new Error('delete failed');
      };
      db.hooks.after = (s) => {
        if (s === 'ROLLBACK' && !rolledBack) {
          rolledBack = true;
          throw new Error('disk I/O error');
        }
      };
      // 他の処理は、こちらが「もう取引の外」と見た直後に始める
      const inTransaction = db.isInTransactionAsync;
      db.isInTransactionAsync = async () => {
        const value = await inTransaction();
        if (rolledBack && !value) otherBegins();
        return value;
      };
      const result = await HD.deleteAllDbData(db, ceiling, { waitMs: 0, sleep: NO_SLEEP });
      equal(otherBegun, true);
      equal(db.raw.isTransaction, true, '他の取引が残っている');
      equal(result.transactionOpen, undefined);
      equal(db.log.filter((e) => e.sql === 'ROLLBACK').length, 1);
    });

    test('1 回目の DELETE の後に旅行の行が戻ったら trip_present（残りの記録は消さない）', async () => {
      const db = await seeded(version);
      db.hooks.after = (s, raw) => {
        if (!s.startsWith('DELETE FROM conversion_history')) return;
        addRecord(db, 20, 1);
        addTrip(db, 1);
      };
      db.raw.prepare('DELETE FROM trips WHERE id = 1').run();
      equal((await sweep(db, 1)).result.kind, 'trip_present');
      deepEqual(ids(db, 'conversion_history'), [2, 3, 6, 20]);
    });

    test('正しくない tripId・上限・待つ長さは、何も流さず invalid', async () => {
      const db = await seeded(version);
      const before = snapshot(db);
      const ceiling = { maxTripId: 3, maxHistoryId: 6 };
      for (const bad of [...INVALID, 0]) {
        equal((await HD.readTripPresence(db, bad, WAIT)).kind, 'invalid', `presence ${String(bad)}`);
        equal((await HD.deleteTripRow(db, bad, DEL)).kind, 'invalid', `delete ${String(bad)}`);
        equal((await sweep(db, bad)).result.kind, 'invalid', `sweep ${String(bad)}`);
        equal((await HD.readSurvivingHistoryRecords(db, bad, WAIT)).kind, 'invalid', `surviving ${String(bad)}`);
      }
      for (const bad of INVALID) {
        for (const key of ['maxTripId', 'maxHistoryId']) {
          const c = { ...ceiling, [key]: bad };
          equal((await HD.deleteAllDbData(db, c, WAIT)).kind, 'invalid', `all ${key} ${String(bad)}`);
          equal((await HD.checkKeptNewer(db, c, WAIT)).kind, 'invalid');
        }
      }
      for (const bad of [null, undefined, {}, 3]) equal((await HD.deleteAllDbData(db, bad, WAIT)).kind, 'invalid');
      for (const waitMs of [NaN, -1, Infinity, null, '1']) {
        const w = { waitMs, sleep: NO_SLEEP };
        equal((await HD.readTripPresence(db, 1, w)).kind, 'invalid');
        equal((await HD.readIdCeiling(db, w)).kind, 'invalid');
        equal((await HD.readSurvivingHistoryRecords(db, 1, w)).kind, 'invalid');
        equal((await HD.deleteAllDbData(db, ceiling, w)).kind, 'invalid');
        equal((await HD.checkAllTablesEmpty(db, w)).kind, 'invalid');
        equal((await HD.checkKeptNewer(db, ceiling, w)).kind, 'invalid');
        equal((await HD.deleteTripRow(db, 1, { ...DEL, waitBeforeMs: waitMs })).kind, 'invalid');
        equal((await HD.deleteTripRow(db, 1, { ...DEL, waitAfterMs: waitMs })).kind, 'invalid');
        equal((await sweep(db, 1, { waitMs })).result.kind, 'invalid');
      }
      // 引数そのものが無い
      for (const none of [undefined, null]) {
        equal((await HD.readTripPresence(db, 1, none)).kind, 'invalid');
        equal((await HD.readIdCeiling(db, none)).kind, 'invalid');
        equal((await HD.readSurvivingHistoryRecords(db, 1, none)).kind, 'invalid');
        equal((await HD.deleteTripRow(db, 1, none)).kind, 'invalid');
        equal((await HD.sweepTripHistory(db, 1, none)).kind, 'invalid');
        equal((await HD.deleteAllDbData(db, ceiling, none)).kind, 'invalid');
        equal((await HD.checkAllTablesEmpty(db, none)).kind, 'invalid');
        equal((await HD.checkKeptNewer(db, ceiling, none)).kind, 'invalid');
      }
      equal((await HD.sweepTripHistory(db, 1, WAIT)).kind, 'invalid', 'keepImageUris が無い');
      equal(db.log.length, 0, '1 文も流れない');
      deepEqual(snapshot(db), before);
    });

    /* ───── 試験 1：DELETE が別の取引の中に入る ───── */

    for (const [end, expected] of [['COMMIT', 'deleted'], ['ROLLBACK', 'present'], [null, 'unknown']]) {
      test(`試験1：DELETE が取引に混ざる → ${end ?? '終わらない'} → ${expected}`, async () => {
        const db = await seeded(version);
        db.hooks.before = (s, raw) => {
          if (s.startsWith('DELETE FROM trips')) raw.exec('BEGIN');
        };
        let sleeps = 0;
        const sleep = async (ms) => {
          equal(ms, HD.HARD_DELETE_POLL_MS);
          sleeps += 1;
          if (sleeps === 3 && end) db.raw.exec(end);
        };
        const result = await HD.deleteTripRow(db, 1, { ...DEL, sleep });
        equal(result.kind, expected);
        equal(sleeps, end ? 3 : 5, '待つ上限 1000ms は 0.2 秒 × 5 回');
      });
    }

    test('deleteTripRow：取引の中では DELETE を流さない（not_started）・口が無い／投げる時も', async () => {
      const db = await seeded(version);
      db.raw.exec('BEGIN');
      equal((await HD.deleteTripRow(db, 1, DEL)).kind, 'not_started');
      db.raw.exec('ROLLBACK');
      const boom = new Error('boom');
      db.isInTransactionAsync = async () => {
        throw boom;
      };
      deepEqual(await HD.deleteTripRow(db, 1, DEL), { kind: 'not_started', error: boom });
      delete db.isInTransactionAsync;
      equal((await HD.deleteTripRow(db, 1, DEL)).kind, 'not_started');
      equal(writes(db).length, 0);
    });

    test('deleteTripRow：旅行の 1 行だけ。bind で渡す。効いたのに投げる → deleted／効かずに投げる → present と error', async () => {
      const db = await seeded(version);
      const before = snapshot(db);
      deepEqual(await HD.deleteTripRow(db, 1, DEL), { kind: 'deleted' });
      deepEqual(writes(db), [{ sql: 'DELETE FROM trips WHERE id = ?', params: [1] }]);
      deepEqual(snapshot(db), { ...before, trips: before.trips.slice(1) });

      const boom = new Error('boom');
      db.hooks.after = (s) => {
        if (s.startsWith('DELETE')) throw boom;
      };
      deepEqual(await HD.deleteTripRow(db, 2, DEL), { kind: 'deleted' });
      db.hooks.after = null;
      db.hooks.before = (s) => {
        if (s.startsWith('DELETE')) throw boom;
      };
      deepEqual(await HD.deleteTripRow(db, 3, DEL), { kind: 'present', error: boom });
    });

    test('deleteTripRow：読み直しが投げる → unknown', async () => {
      const db = await seeded(version);
      const boom = new Error('boom');
      db.hooks.before = (s) => {
        if (s.startsWith('SELECT is_active')) throw boom;
      };
      deepEqual(await HD.deleteTripRow(db, 1, DEL), { kind: 'unknown', error: boom });
    });

    /* ───── A-4：在るか ───── */

    test('readTripPresence：在る（使用中か）・無い・分からない', async () => {
      const db = await seeded(version);
      deepEqual(await HD.readTripPresence(db, 1, WAIT), { kind: 'present', isActive: true });
      deepEqual(await HD.readTripPresence(db, 2, WAIT), { kind: 'present', isActive: false });
      deepEqual(await HD.readTripPresence(db, 9, WAIT), { kind: 'absent' });
      db.raw.exec('BEGIN');
      equal((await HD.readTripPresence(db, 1, WAIT)).kind, 'unknown');
      db.raw.exec('ROLLBACK');
      delete db.isInTransactionAsync;
      equal((await HD.readTripPresence(db, 9, WAIT)).kind, 'unknown');
    });

    test('読んだ後に取引の中だったら、その値を使わず読み直す（未確定の DELETE を「無い」にしない）', async () => {
      const db = await seeded(version);
      let first = true;
      db.hooks.before = (s, raw) => {
        if (first && s.startsWith('SELECT is_active')) {
          first = false;
          raw.exec('BEGIN');
          raw.exec('DELETE FROM trips WHERE id = 1');
        }
      };
      const sleep = async () => db.raw.exec('ROLLBACK');
      deepEqual(await HD.readTripPresence(db, 1, { waitMs: 1000, sleep }), { kind: 'present', isActive: true });
    });

    test('取引の中では読まない（読んだ直後に ROLLBACK されると、後の確かめだけでは未確定の行を採る）', async () => {
      const db = await seeded(version);
      db.raw.exec('BEGIN');
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      db.hooks.after = (s, raw) => {
        if (s.startsWith('SELECT is_active') && raw.isTransaction) raw.exec('ROLLBACK');
      };
      const sleep = async () => db.raw.exec('ROLLBACK');
      deepEqual(await HD.readTripPresence(db, 1, { waitMs: 1000, sleep }), { kind: 'present', isActive: true });
    });

    /* ───── 試験 2：上限 ───── */

    test('試験2：0 件で 0。読むのは 1 文', async () => {
      const db = await newDb(version);
      deepEqual(await ceilingOf(db), { maxTripId: 0, maxHistoryId: 0 });
      equal(db.log.length, 1);
    });

    test('試験2：取引の中で作って ROLLBACK される旅行・記録は、上限に入らない（番号は再び使われる）', async () => {
      const db = await seeded(version);
      const insert = () => {
        db.raw.exec('BEGIN');
        const t = db.raw.prepare('INSERT INTO trips (name) VALUES (?)').run('tmp');
        addRecord(db, 100, Number(t.lastInsertRowid));
        return Number(t.lastInsertRowid);
      };
      // 読む前から取引の中
      const tmpId = insert();
      const r = await HD.readIdCeiling(db, { waitMs: 1000, sleep: async () => db.raw.exec('ROLLBACK') });
      deepEqual(r, { kind: 'ok', ceiling: { maxTripId: 3, maxHistoryId: 6 } });
      equal(Number(db.raw.prepare('INSERT INTO trips (name) VALUES (?)').run('next').lastInsertRowid), tmpId);
      db.raw.prepare('DELETE FROM trips WHERE id = ?').run(tmpId);
      // 読む直前に取引が始まる（読んだ後の確かめで捨てる）
      let first = true;
      db.hooks.before = (s) => {
        if (first && s.includes('AS maxTripId')) {
          first = false;
          insert();
        }
      };
      const r2 = await HD.readIdCeiling(db, { waitMs: 1000, sleep: async () => db.raw.exec('ROLLBACK') });
      deepEqual(r2, { kind: 'ok', ceiling: { maxTripId: 3, maxHistoryId: 6 } });
      // 終わらなければ分からない
      db.raw.exec('BEGIN');
      equal((await HD.readIdCeiling(db, WAIT)).kind, 'unknown');
    });

    /* ───── 試験 3：残して終える ───── */

    test('試験3：消した旅行が使用中 → 残る行は全列で期待どおり。使用中は getActiveTrips の先頭の 1 件', async () => {
      const db = await keepScene(version, { oldActive: true });
      const before = snapshot(db);
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'cleared' });
      const after = snapshot(db);
      // created_at が同じなら id の大きい方
      deepEqual(
        after.trips,
        before.trips
          .filter((t) => t.id > 3)
          .map((t) => (t.id === 5 ? { ...t, is_active: 1, updated_at: after.trips[1].updated_at } : t)),
      );
      ok(after.trips[1].updated_at > '2026-01-01 00:00:00');
      deepEqual(after.history, before.history.filter((h) => [12, 13, 17].includes(h.id)));
      deepEqual(after.rates, []);
      equal((await T.getActiveTrips(db))[0].id, 5);
      deepEqual(await HD.checkKeptNewer(db, KEEP, WAIT), { kind: 'cleared' });
      deepEqual(await HD.checkAllTablesEmpty(db, WAIT), { kind: 'not_cleared' });
    });

    test('試験3：付け替えの順は getActiveTrips と同じ（created_at が新しい方・終了した旅行は選ばない）', async () => {
      const db = await keepScene(version, { oldActive: true });
      addTrip(db, 6, { created: '2026-02-01 00:00:00' });
      addTrip(db, 7, { created: '2026-09-01 00:00:00', archived: '2026-09-02 00:00:00' });
      db.raw.exec("UPDATE trips SET created_at = '2026-04-01 00:00:00' WHERE id = 4");
      equal((await HD.deleteAllDbData(db, KEEP, WAIT)).kind, 'cleared');
      deepEqual(activeIds(db), [4]);
    });

    test('試験3：消した旅行が使用中でない → 使用中は変えない（全列で同じ）', async () => {
      const db = await keepScene(version, { oldActive: false });
      const before = snapshot(db);
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'cleared' });
      deepEqual(rows(db, 'trips'), before.trips.filter((t) => t.id > 3));
      deepEqual(activeIds(db), [4]);
      equal(writes(db).filter((e) => e.sql.startsWith('UPDATE')).length, 0);
    });

    test('試験3：消した旅行が使用中でなくても、使用中が 0 件なら付ける（I-20）', async () => {
      const db = await keepScene(version, { oldActive: false });
      db.raw.exec('UPDATE trips SET is_active = 0');
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'cleared' });
      deepEqual(activeIds(db), [5]);
    });

    test('I-20：1 回目で旅行だけ消えて使用中が 0 件のまま残っても、やり直しで付く', async () => {
      const db = await keepScene(version, { oldActive: true });
      db.raw.exec('DELETE FROM trips WHERE id <= 3');
      equal((await HD.checkKeptNewer(db, KEEP, WAIT)).kind, 'not_cleared');
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'cleared' });
      deepEqual(activeIds(db), [5]);
    });

    test('終了した旅行の is_active は、使用中に数えない', async () => {
      const db = await keepScene(version, { oldActive: true });
      addTrip(db, 6, { active: 1, archived: '2026-05-01 00:00:00' });
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'cleared' });
      deepEqual(activeIds(db), [5, 6]);
    });

    test('試験3：消した旅行が使用中でも、残る旅行が既に使用中なら書き換えない', async () => {
      const db = await keepScene(version, { oldActive: true });
      db.raw.exec('UPDATE trips SET is_active = 1 WHERE id = 4');
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'cleared' });
      deepEqual(activeIds(db), [4]);
      equal(writes(db).filter((e) => e.sql.startsWith('UPDATE')).length, 0);
    });

    test('付け替えの UPDATE が効かなければ not_cleared（読み直しで決める）', async () => {
      const db = await keepScene(version, { oldActive: true });
      db.raw.exec('CREATE TRIGGER keep BEFORE UPDATE ON trips BEGIN SELECT RAISE(IGNORE); END');
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'not_cleared' });
    });

    test('試験3：生きた旅行が残らなければ使用中は 0 件のまま', async () => {
      const db = await keepScene(version, { oldActive: true });
      db.raw.exec("UPDATE trips SET archived_at = '2026-05-01 00:00:00' WHERE id > 3");
      deepEqual(await HD.deleteAllDbData(db, KEEP, WAIT), { kind: 'cleared' });
      deepEqual(activeIds(db), []);
    });

    test('試験3：新しい旅行が 1 つも無い時も、旅行の無い後の記録は残る', async () => {
      const db = await newDb(version);
      addTrip(db, 1, { active: 1 });
      addRecord(db, 1, 1);
      addRecord(db, 2, null);
      equal((await HD.deleteAllDbData(db, { maxTripId: 1, maxHistoryId: 1 }, WAIT)).kind, 'cleared');
      deepEqual(ids(db, 'conversion_history'), [2]);
    });

    /* ───── 試験 4：すべて削除 ───── */

    test('試験4：3 表が空・sqlite_sequence は下がらず次の id が前より大きい・版と列は同じ', async () => {
      const db = await seeded(version);
      addRecord(db, 40, 77); // 旅行の無い記録
      db.raw.prepare('INSERT INTO trips (id, name) VALUES (9, ?)').run('x');
      db.raw.exec('DELETE FROM trips WHERE id = 9');
      const beforeSeq = seqs(db);
      const beforeShape = shape(db);
      deepEqual(await HD.deleteAllDbData(db, await ceilingOf(db), WAIT), { kind: 'cleared' });
      deepEqual(await HD.checkAllTablesEmpty(db, WAIT), { kind: 'cleared' });
      deepEqual(snapshot(db), { trips: [], history: [], rates: [] });
      deepEqual(seqs(db), beforeSeq);
      deepEqual(shape(db), beforeShape);
      ok(Number(db.raw.prepare('INSERT INTO trips (name) VALUES (?)').run('n').lastInsertRowid) > 9);
      db.raw.exec("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used) VALUES ('USD', 1, 1, 1)");
      ok(db.raw.prepare('SELECT id FROM conversion_history').get().id > 40);
      addRate(db, 'USD');
      ok(db.raw.prepare('SELECT id FROM exchange_rates').get().id > 1);
    });

    test('試験4：空の DB でも cleared（何度流してもよい）', async () => {
      const db = await newDb(version);
      const zero = { maxTripId: 0, maxHistoryId: 0 };
      equal((await HD.deleteAllDbData(db, zero, WAIT)).kind, 'cleared');
      equal((await HD.deleteAllDbData(db, zero, WAIT)).kind, 'cleared');
      equal((await HD.checkAllTablesEmpty(db, WAIT)).kind, 'cleared');
    });

    test('上限より後の旅行と記録は聞かずに消さない（checkAllTablesEmpty が not_cleared）', async () => {
      const db = await seeded(version);
      const ceiling = await ceilingOf(db);
      addTrip(db, 10, { active: 1 });
      addRecord(db, 10, 10);
      deepEqual(await HD.deleteAllDbData(db, ceiling, WAIT), { kind: 'cleared' });
      deepEqual([ids(db, 'trips'), ids(db, 'conversion_history')], [[10], [10]]);
      deepEqual(await HD.checkAllTablesEmpty(db, WAIT), { kind: 'not_cleared' });
    });

    test('確かめ：3 表のどれか 1 行でも残れば not_cleared・② は終了していない旅行が在って使用中 0 件なら not_cleared', async () => {
      const adds = [(db) => addTrip(db, 2, { active: 1 }), (db) => addRecord(db, 2, null), (db) => addRate(db, 'USD')];
      for (const add of adds) {
        const db = await newDb(version);
        add(db);
        equal((await HD.checkAllTablesEmpty(db, WAIT)).kind, 'not_cleared');
        equal((await HD.checkKeptNewer(db, KEEP, WAIT)).kind, 'not_cleared');
      }
      const db = await newDb(version);
      addTrip(db, 6, { active: 1, archived: '2026-02-01 00:00:00' });
      equal((await HD.checkKeptNewer(db, KEEP, WAIT)).kind, 'cleared');
      addTrip(db, 4);
      addTrip(db, 5);
      equal((await HD.checkKeptNewer(db, KEEP, WAIT)).kind, 'not_cleared');
      db.raw.exec('UPDATE trips SET is_active = 1 WHERE id IN (4, 5)');
      equal((await HD.checkKeptNewer(db, KEEP, WAIT)).kind, 'cleared');
    });

    /* ───── 試験 5：全削除の途中の失敗 ───── */

    for (const scene of ['すべて削除', '残して終える']) {
      test(`試験5：${scene}の各文の前後で投げる → 3 表の全行が元のまま（COMMIT の後だけは済み）`, async () => {
        const probe = await keepScene(version, { oldActive: true });
        const ceiling = scene === '残して終える' ? KEEP : await ceilingOf(probe);
        probe.log.length = 0;
        equal((await HD.deleteAllDbData(probe, ceiling, WAIT)).kind, 'cleared');
        const all = probe.log.map((e) => e.sql);
        const inside = all.slice(all.indexOf('BEGIN'), all.indexOf('COMMIT') + 1);
        ok(inside.length >= 6, inside.join(' / '));

        for (let i = 0; i < inside.length; i++) {
          for (const phase of ['before', 'after']) {
            const db = await keepScene(version, { oldActive: true });
            const before = snapshot(db);
            const boom = new Error(`boom ${i} ${phase}`);
            let n = -1;
            let armed = false;
            let current = -1;
            db.hooks.before = (s) => {
              if (s === 'BEGIN') armed = true;
              if (s === 'ROLLBACK') armed = false;
              current = armed ? ++n : -1;
              if (phase === 'before' && current === i) throw boom;
            };
            db.hooks.after = (s) => {
              if (phase === 'after' && current === i && s !== 'ROLLBACK') throw boom;
            };
            const result = await HD.deleteAllDbData(db, ceiling, WAIT);
            if (phase === 'after' && inside[i] === 'COMMIT') {
              equal(result.kind, 'cleared', boom.message);
              continue;
            }
            // BEGIN が投げた時は、誰の取引か分からないので ROLLBACK しない
            if (inside[i] === 'BEGIN') {
              equal(result.kind, 'not_started', boom.message);
              equal(result.error, boom);
              equal(db.log.filter((e) => e.sql === 'ROLLBACK').length, 0);
              deepEqual(snapshot(db), before);
              continue;
            }
            equal(result.kind, 'not_cleared', `${boom.message} ${inside[i]}`);
            deepEqual(snapshot(db), before, `${boom.message} ${inside[i]}`);
            equal(db.raw.isTransaction, false);
            equal(result.error, boom);
          }
        }
      });
    }

    test('全削除：取引の中では始めない（他の処理の取引を ROLLBACK しない）・口が無い時も何も流さない', async () => {
      const db = await seeded(version);
      const ceiling = await ceilingOf(db);
      db.log.length = 0;
      db.raw.exec('BEGIN');
      db.raw.exec("UPDATE trips SET name = 'other' WHERE id = 2");
      equal((await HD.deleteAllDbData(db, ceiling, WAIT)).kind, 'not_started');
      equal(db.raw.isTransaction, true);
      equal(writes(db).length, 0);
      db.raw.exec('ROLLBACK');
      delete db.isInTransactionAsync;
      equal((await HD.deleteAllDbData(db, ceiling, WAIT)).kind, 'not_started');
      equal(writes(db).length, 0);
    });

    for (const lostAt of ['BEGIN', 'DELETE FROM exchange_rates']) {
      test(`全削除：取引が途中で消えたら投げる（${lostAt} の後）`, async () => {
        const db = await seeded(version);
        const ceiling = await ceilingOf(db);
        const before = snapshot(db);
        db.hooks.after = (s, raw) => {
          if (s === lostAt) raw.exec('ROLLBACK');
        };
        const result = await HD.deleteAllDbData(db, ceiling, WAIT);
        equal(result.kind, 'not_cleared');
        ok(/transaction was lost/.test(result.error.message));
        deepEqual(snapshot(db), before);
        if (lostAt === 'BEGIN') equal(writes(db).filter((e) => e.sql.startsWith('DELETE')).length, 0);
      });
    }

    test('全削除：取引が最後の文の後で消えたら、COMMIT の前の確かめで投げる', async () => {
      const db = await keepScene(version, { oldActive: true });
      db.hooks.after = (s, raw) => {
        if (s.startsWith("UPDATE trips SET is_active")) raw.exec('ROLLBACK');
      };
      const result = await HD.deleteAllDbData(db, KEEP, WAIT);
      equal(result.kind, 'not_cleared');
      ok(/transaction was lost/.test(result.error.message));
      equal(db.log.filter((e) => e.sql === 'COMMIT').length, 0);
    });

    test('全削除：確かめの直後に他の処理が取引を始めたら not_started。その取引は戻さない', async () => {
      const db = await seeded(version);
      const ceiling = await ceilingOf(db);
      db.hooks.before = (s, raw) => {
        if (s === 'BEGIN') {
          raw.exec('BEGIN');
          raw.exec("UPDATE trips SET name = 'other' WHERE id = 2");
        }
      };
      const result = await HD.deleteAllDbData(db, ceiling, WAIT);
      equal(result.kind, 'not_started');
      ok(/within a transaction/.test(result.error.message));
      equal(db.raw.isTransaction, true);
      db.raw.exec('COMMIT');
      equal(rows(db, 'trips')[1].name, 'other');
      equal(rows(db, 'trips').length, 3);
      deepEqual(writes(db).map((e) => e.sql), ['BEGIN']);
    });

    test('全削除：他の取引が終わるのを待ってから始める', async () => {
      const db = await seeded(version);
      const ceiling = await ceilingOf(db);
      db.raw.exec('BEGIN');
      const sleep = async () => db.raw.exec('COMMIT');
      deepEqual(await HD.deleteAllDbData(db, ceiling, { waitMs: 1000, sleep }), { kind: 'cleared' });
    });

    for (const [label, lose] of [['ROLLBACK の成功の直後', false], ['取引が消えていて ROLLBACK が投げた直後', true]]) {
      test(`全削除：${label}に他の処理が始めた取引は戻さない（ROLLBACK は 1 回）`, async () => {
        const db = await seeded(version);
        const ceiling = await ceilingOf(db);
        const otherBegins = () => {
          db.raw.exec('BEGIN');
          db.raw.exec("UPDATE trips SET name = 'other' WHERE id = 2");
        };
        db.hooks.before = (s, raw) => {
          if (s === 'DELETE FROM exchange_rates') {
            if (lose) raw.exec('ROLLBACK');
            throw new Error('boom');
          }
        };
        const exec = db.execAsync;
        let rollbacks = 0;
        db.execAsync = async (sql) => {
          if (sql !== 'ROLLBACK') return exec(sql);
          rollbacks += 1;
          try {
            await exec(sql);
          } finally {
            if (rollbacks === 1) otherBegins();
          }
        };
        await HD.deleteAllDbData(db, ceiling, { waitMs: 0, sleep: NO_SLEEP });
        equal(rollbacks, 1);
        equal(db.raw.isTransaction, true);
        db.raw.exec('COMMIT');
        equal(rows(db, 'trips').find((t) => t.id === 2).name, 'other');
      });
    }

    for (const times of [1, 2]) {
      test(`全削除：ROLLBACK が ${times} 回失敗 → ${times === 1 ? '2 回目で戻る' : '取引が開いたまま（transactionOpen）'}`, async () => {
        const db = await seeded(version);
        const ceiling = await ceilingOf(db);
        const before = snapshot(db);
        const boom = new Error('boom');
        let rollbacks = 0;
        db.hooks.before = (s) => {
          if (s === 'DELETE FROM exchange_rates') throw boom;
          if (s === 'ROLLBACK' && rollbacks++ < times) throw new Error('rollback failed');
        };
        const result = await HD.deleteAllDbData(db, ceiling, WAIT);
        equal(rollbacks, 2);
        equal(result.error, boom);
        if (times === 1) {
          equal(result.kind, 'not_cleared');
          equal(db.raw.isTransaction, false);
          deepEqual(snapshot(db), before);
        } else {
          deepEqual(result, { kind: 'unknown', error: boom, transactionOpen: true });
          equal(db.raw.isTransaction, true);
        }
      });
    }

    test('全削除：COMMIT の後の読み直しができなければ unknown', async () => {
      const db = await seeded(version);
      const ceiling = await ceilingOf(db);
      const boom = new Error('boom');
      db.hooks.before = (s) => {
        if (s.startsWith('SELECT (SELECT COUNT')) throw boom;
      };
      deepEqual(await HD.deleteAllDbData(db, ceiling, WAIT), { kind: 'unknown', error: boom });
    });

    /* ───── 試験 6：掃き ───── */

    test('試験6：旅行が在る間は 0 件で終わる', async () => {
      const db = await seeded(version);
      const before = snapshot(db);
      const { result, kept } = await sweep(db, 1);
      deepEqual(result, { kind: 'trip_present' });
      deepEqual(kept, []);
      deepEqual(snapshot(db), before);
      equal(writes(db).length, 0);
    });

    test('試験6：確かめの後に旅行が戻っても、DELETE は 0 件（NOT EXISTS）で no_progress', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      const before = rows(db, 'conversion_history');
      db.hooks.before = (s) => {
        if (s.startsWith('DELETE FROM conversion_history')) addTrip(db, 1);
      };
      let after = false;
      db.hooks.after = (s, raw) => {
        // 次の回の有無の確かめを通すために、DELETE の後でまた消す
        if (s.startsWith('DELETE FROM conversion_history')) {
          raw.exec('DELETE FROM trips WHERE id = 1');
          after = true;
        }
      };
      equal((await sweep(db, 1)).result.kind, 'no_progress');
      ok(after);
      deepEqual(rows(db, 'conversion_history'), before);
    });

    test('試験6：X の記録だけ消える。別の旅行と NULL の記録は不変。写真は消す前に渡る', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      const before = snapshot(db);
      const order = [];
      db.hooks.before = (s) => {
        if (s.startsWith('DELETE')) order.push('delete');
      };
      const got = [];
      const { result } = await sweep(db, 1, {
        keepImageUris: async (uris) => {
          order.push('keep');
          got.push(...uris);
          return true;
        },
      });
      deepEqual(result, { kind: 'done' });
      deepEqual(order, ['keep', 'delete']);
      deepEqual(got, ['file:///d/photos/a.jpg']);
      deepEqual(snapshot(db), { ...before, history: before.history.filter((h) => h.trip_id !== 1) });
      deepEqual((await sweep(db, 1)).result, { kind: 'done' });
    });

    test('試験6：途中で増えた記録も拾う（写真を控えてから消す）', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      let added = false;
      db.hooks.before = (s) => {
        if (!added && s.startsWith('DELETE FROM conversion_history')) {
          added = true;
          addRecord(db, 20, 1, 'late');
        }
      };
      const { result, kept } = await sweep(db, 1);
      deepEqual(result, { kind: 'done' });
      deepEqual(kept, ['file:///d/photos/a.jpg', 'late'], '後から足した写真も控えている');
      deepEqual(ids(db, 'conversion_history'), [2, 3, 6]);
    });

    test('試験6：増え続ければ round_limit（DELETE は 10 回まで）', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      let next = 20;
      db.hooks.after = (s) => {
        if (s.startsWith('DELETE FROM conversion_history')) addRecord(db, next++, 1);
      };
      equal(HD.HARD_DELETE_SWEEP_MAX_ROUNDS, 10);
      equal((await sweep(db, 1)).result.kind, 'round_limit');
      equal(writes(db).filter((e) => e.sql.startsWith('DELETE FROM conversion_history')).length, 10);
    });

    test('試験6：10 回目で 0 件になれば done（増えた回ごとに写真を控えてから消す）', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      let next = 20;
      db.hooks.before = (s) => {
        if (s.startsWith('DELETE FROM conversion_history') && next < 29) addRecord(db, next, 1, `n${next++}`);
      };
      const { result, kept } = await sweep(db, 1);
      deepEqual(result, { kind: 'done' });
      equal(writes(db).filter((e) => e.sql.startsWith('DELETE FROM conversion_history')).length, 10);
      deepEqual(kept.filter((u) => u.startsWith('n')), Array.from({ length: 9 }, (_, i) => `n${20 + i}`));
    });

    test('掃き：2 回目の写真を控えられなければ、2 回目は消さない', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      let added = false;
      db.hooks.before = (s) => {
        if (!added && s.startsWith('DELETE FROM conversion_history')) {
          added = true;
          addRecord(db, 20, 1, 'late');
        }
      };
      let calls = 0;
      const { result } = await sweep(db, 1, { keepImageUris: async () => ++calls === 1 });
      equal(result.kind, 'photos_not_kept');
      deepEqual(ids(db, 'conversion_history'), [2, 3, 6, 20]);
    });

    for (const [label, recordId] of [['差し替わった（最大でない id）', 1], ['差し替わった（最大の id）', 5], ['後から付いた', 5]]) {
      test(`掃き：控えの後で写真が${label}記録は消さず、控えてから消す`, async () => {
        const db = await seeded(version);
        db.raw.exec('DELETE FROM trips WHERE id = 1');
        if (label.startsWith('差し替わった')) db.raw.exec(`UPDATE conversion_history SET image_uri = 'old' WHERE id = ${recordId}`);
        const order = [];
        db.hooks.before = (s) => {
          if (s.startsWith('DELETE FROM conversion_history') && order.length === 1) {
            db.raw.exec(`UPDATE conversion_history SET image_uri = 'NEW' WHERE id = ${recordId}`);
            order.push('changed');
          }
        };
        let remained;
        const { result } = await sweep(db, 1, {
          keepImageUris: async (uris) => {
            if (order.length > 0) remained = ids(db, 'conversion_history');
            order.push(uris.includes('NEW') ? 'keep NEW' : 'keep');
            return true;
          },
        });
        deepEqual(result, { kind: 'done' });
        deepEqual(order, ['keep', 'changed', 'keep NEW']);
        deepEqual(remained, [2, 3, recordId, 6].sort((a, b) => a - b), '変わった記録だけが残っていた');
        deepEqual(ids(db, 'conversion_history'), [2, 3, 6]);
      });
    }

    test('掃き：1 回の DELETE は、読んだ MAX(id) より後の記録に触れない（写真が無くても・控えた名前でも）', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      let remained;
      db.hooks.before = (s) => {
        if (!remained && s.startsWith('DELETE FROM conversion_history')) {
          addRecord(db, 20, 1);
          addRecord(db, 21, 1, 'file:///d/photos/a.jpg');
        }
      };
      db.hooks.after = (s) => {
        if (!remained && s.startsWith('DELETE FROM conversion_history')) remained = ids(db, 'conversion_history');
      };
      deepEqual((await sweep(db, 1)).result, { kind: 'done' });
      deepEqual(remained, [2, 3, 6, 20, 21]);
    });

    test('掃き：旅行の無い記録・行の無い旅行の記録は、写真が無くても控えた名前でも消さない', async () => {
      const db = await newDb(version);
      addRecord(db, 1, null);
      addRecord(db, 2, 99);
      addRecord(db, 3, null, 'a');
      addRecord(db, 4, 1, 'a');
      addRecord(db, 5, 1);
      deepEqual((await sweep(db, 1)).result, { kind: 'done' });
      deepEqual(ids(db, 'conversion_history'), [1, 2, 3]);
    });

    test('掃き：呼び手が渡された配列を書き換えても、DELETE の条件は変わらない', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      const { result } = await sweep(db, 1, {
        keepImageUris: async (uris) => {
          uris.length = 0;
          return true;
        },
      });
      deepEqual(result, { kind: 'done' });
    });

    test('掃き：2 回目に旅行が在れば trip_present（それ以上消さない）', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      db.hooks.after = (s) => {
        if (s.startsWith('DELETE FROM conversion_history')) {
          addTrip(db, 1);
          addRecord(db, 20, 1);
        }
      };
      equal((await sweep(db, 1)).result.kind, 'trip_present');
      deepEqual(ids(db, 'conversion_history'), [2, 3, 6, 20]);
    });

    for (const [label, match] of [['MAX(id)', 'SELECT MAX(id)'], ['写真の名前', 'SELECT DISTINCT image_uri']]) {
      test(`掃き：${label}も取引の外で読む（未確定の値を採らない）`, async () => {
        const db = await seeded(version);
        db.raw.exec('DELETE FROM trips WHERE id = 1');
        let first = true;
        db.hooks.before = (s, raw) => {
          if (first && s.startsWith(match)) {
            first = false;
            raw.exec('BEGIN');
            raw.exec('DELETE FROM conversion_history WHERE trip_id = 1');
          }
        };
        const sleep = async () => db.raw.exec('ROLLBACK');
        const { result, kept } = await sweep(db, 1, { sleep });
        deepEqual(result, { kind: 'done' });
        deepEqual(kept, ['file:///d/photos/a.jpg']);
        deepEqual(ids(db, 'conversion_history'), [2, 3, 6]);
        equal(writes(db).filter((e) => e.sql.startsWith('DELETE FROM conversion_history')).length, 1, '1 回で済む');
      });
    }

    test('掃き：写真を控えられなければ消さない（false・true でない値・例外）', async () => {
      const boom = new Error('boom');
      for (const keep of [async () => false, async () => undefined, async () => Promise.reject(boom)]) {
        const db = await seeded(version);
        db.raw.exec('DELETE FROM trips WHERE id = 1');
        const before = snapshot(db);
        const { result } = await sweep(db, 1, { keepImageUris: keep });
        equal(result.kind, 'photos_not_kept');
        deepEqual(snapshot(db), before);
      }
    });

    test('掃き：DELETE が効かずに投げる → no_progress と error／効いたのに投げる → done', async () => {
      const boom = new Error('boom');
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      db.hooks.before = (s) => {
        if (s.startsWith('DELETE')) throw boom;
      };
      deepEqual((await sweep(db, 1)).result, { kind: 'no_progress', error: boom });
      db.hooks.before = null;
      db.hooks.after = (s) => {
        if (s.startsWith('DELETE')) throw boom;
      };
      deepEqual((await sweep(db, 1)).result, { kind: 'done' });
    });

    test('掃き：DELETE が取引に混ざって戻る → 取引の外で読んで no_progress', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      db.hooks.before = (s, raw) => {
        if (s.startsWith('DELETE FROM conversion_history')) raw.exec('BEGIN');
      };
      const sleep = async () => db.raw.exec('ROLLBACK');
      equal((await sweep(db, 1, { sleep })).result.kind, 'no_progress');
    });

    test('掃き：取引が終わらなければ unknown', async () => {
      const db = await seeded(version);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      db.raw.exec('BEGIN');
      equal((await sweep(db, 1)).result.kind, 'unknown');
      equal(writes(db).length, 0);
    });

    /* ───── 残る記録 ───── */

    test('readSurvivingHistoryRecords：X を除く全件（NULL を含む・X の記録が残っていても同じ）', async () => {
      const db = await seeded(version);
      const expected = {
        kind: 'ok',
        records: [
          { id: 2, trip_id: 2 },
          { id: 3, trip_id: null },
          { id: 6, trip_id: 3 },
        ],
      };
      deepEqual(await HD.readSurvivingHistoryRecords(db, 1, WAIT), expected);
      db.raw.exec('DELETE FROM trips WHERE id = 1');
      deepEqual(await HD.readSurvivingHistoryRecords(db, 1, WAIT), expected);
      await sweep(db, 1);
      deepEqual(await HD.readSurvivingHistoryRecords(db, 1, WAIT), expected);
      db.raw.exec('BEGIN');
      equal((await HD.readSurvivingHistoryRecords(db, 1, WAIT)).kind, 'unknown');
    });

    test('readSurvivingHistoryRecords：旅行の行が無い記録（孤児）の trip_id は null', async () => {
      const db = await seeded(version);
      addRecord(db, 7, 99);
      addRecord(db, 8, 0);
      db.raw.exec('DELETE FROM trips WHERE id = 2');
      const r = await HD.readSurvivingHistoryRecords(db, 1, WAIT);
      deepEqual(r.records, [
        { id: 2, trip_id: null },
        { id: 3, trip_id: null },
        { id: 6, trip_id: 3 },
        { id: 7, trip_id: null },
        { id: 8, trip_id: null },
      ]);
    });

    test('checkAllTablesEmpty も取引の外で読む（未確定の削除を「空」にしない）', async () => {
      const db = await seeded(version);
      db.raw.exec('BEGIN');
      for (const t of ['trips', 'conversion_history', 'exchange_rates']) db.raw.exec(`DELETE FROM ${t}`);
      equal((await HD.checkAllTablesEmpty(db, WAIT)).kind, 'unknown');
      equal((await HD.checkKeptNewer(db, KEEP, WAIT)).kind, 'unknown');
    });

    test('isInTransactionAsync が false 以外を返せば、取引の中として扱う', async () => {
      for (const value of [undefined, null, 0, '']) {
        const db = await seeded(version);
        db.isInTransactionAsync = async () => value;
        equal((await HD.readTripPresence(db, 9, WAIT)).kind, 'unknown', String(value));
        equal((await HD.deleteTripRow(db, 1, DEL)).kind, 'not_started');
        equal(db.log.length, 0);
      }
    });

    test('上限の読み取り：行が無い・数でない結果は unknown', async () => {
      for (const row of [null, {}, { maxTripId: -1, maxHistoryId: 0 }, { maxTripId: 0, maxHistoryId: '3' }]) {
        const db = await seeded(version);
        db.getFirstAsync = async () => row;
        deepEqual(await HD.readIdCeiling(db, WAIT), { kind: 'unknown' });
      }
    });

    /* ───── 試験 7：changes に頼らない ───── */

    for (const fake of [0, 1, 999]) {
      test(`試験7：changes が偽（${fake}）でも同じ`, async () => {
        const db = await seeded(version);
        db.hooks.fakeChanges = fake;
        deepEqual(await HD.deleteTripRow(db, 1, DEL), { kind: 'deleted' });
        deepEqual((await sweep(db, 1)).result, { kind: 'done' });
        deepEqual(ids(db, 'conversion_history'), [2, 3, 6]);
        deepEqual(await HD.deleteAllDbData(db, await ceilingOf(db), WAIT), { kind: 'cleared' });
        // 効かない DELETE
        const db2 = await seeded(version);
        db2.hooks.fakeChanges = fake;
        db2.raw.exec('CREATE TRIGGER keep BEFORE DELETE ON trips BEGIN SELECT RAISE(IGNORE); END');
        deepEqual(await HD.deleteTripRow(db2, 1, DEL), { kind: 'present' });
        deepEqual(await HD.deleteAllDbData(db2, await ceilingOf(db2), WAIT), { kind: 'not_cleared' });
      });
    }
  });
}
