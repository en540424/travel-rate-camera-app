/**
 * PP-09 記録の分類（H-X63・W5）の読み書き。本物の node:sqlite の上で、本物の migration・本物の SQL・本物の決め（`assist-records-core`）を動かす。
 * 書き込みの失敗・途中の失敗・読み直しの失敗は、本物の DB の trigger と、本物の口を包んだ例外で起こす。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { load } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const Q = await import('./history-category-suggest.ts');
const C = await import('../../lib/proplus/assist-records-core.ts');
const { assistRecordTargets, buildAssistContext } = await import('../../lib/proplus/assist-context-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../../lib/proplus/proplus-v2-core.ts');

const NOW = () => new Date('2026-12-28T06:00:00.000Z');
const STAMP = '2026-12-28 06:00:00';

async function setup() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  for (const id of [7, 9]) {
    await db.runAsync("INSERT INTO trips (id, name, budget_jpy, base_currency, target_currency, manual_rate) VALUES (?, 'ひみつの旅行名', 50000, 'EUR', 'JPY', 160)", id);
  }
  const rows = [
    // id, trip, memo, category
    [1, 7, 'クロワッサン\n2行目の秘密', null],
    [2, 7, '地下鉄の切符', ''],
    [3, 7, 'お土産の缶', 'souvenir'],
    [4, 9, '別の旅行のメモ', null],
    [5, 7, null, null],
    [6, 7, '  \n　', null],
  ];
  for (const [id, trip, memo, category] of rows) {
    await db.runAsync(
      `INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, category, image_uri, is_purchased, purchased_at, entry_date, updated_at, created_at)
       VALUES (?, 'EUR', 12.34, 1974, 160, ?, ?, ?, 'file:///photos/x.jpg', 1, '2026-12-27 01:00:00', '2026-12-27', '2026-12-27 02:00:00', ?)`,
      id, trip, memo, category, `2026-12-2${id} 00:00:00`,
    );
  }
  return { db, io: Q.assistRecordIo(db) };
}
const all = (db) => db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
const byId = async (db, id) => db.getFirstAsync('SELECT * FROM conversion_history WHERE id = ?', id);
const without = (rows) => rows.map(({ category, updated_at, ...rest }) => rest);
const item = (id, category = 'food') => ({ id, category });
const statuses = (out) => out.map((o) => o.status);
const write = (io, items, { kind = 'add', trip = 7, may = () => true } = {}) => C.writeRecordCategories(io, kind, trip, items, may, NOW);

test('読む：この旅行の記録の 4 列だけ・新しい順。何も書かない', async () => {
  const { db, io } = await setup();
  const before = await all(db);
  const rows = await io.list(7);
  deepEqual(rows.map((r) => r.id), [6, 5, 3, 2, 1]);
  deepEqual(Object.keys(rows[0]), ['id', 'trip_id', 'memo', 'category']);
  deepEqual(await all(db), before);
});

test('候補はメモの 1 行目が在る未分類だけ。送る本文に、金額・店・日付・旅行名・2 行目が入らない', async () => {
  const { io } = await setup();
  const records = C.assistContextRecords(await io.list(7));
  deepEqual(assistRecordTargets(records, 7).map((x) => x.r.id), [2, 1]);
  const built = buildAssistContext({
    use: 'record_category', lang: 'ja', question: 'ひみつの問い', state: EMPTY_PROPLUS_STATE_V2, tripId: 7, now: NOW(),
    trip: { startDate: '2026-12-28', endDate: '2027-01-03', tz: 'Europe/Paris', currency: 'EUR', regions: ['ひみつの地域'] }, note: null, records,
  });
  equal(built.ok, true);
  deepEqual(built.value.body.records, [{ n: 1, memo: '地下鉄の切符' }, { n: 2, memo: 'クロワッサン' }]);
  const json = JSON.stringify(built.value.body);
  for (const secret of ['秘密', 'ひみつ', '12.34', '1974', '160', '2026', 'EUR', 'photos', 'お土産', '別の旅行']) ok(!json.includes(secret), secret);
  deepEqual(built.value.body.trip, { start: '', end: '', today: '', tz: '', currency: '', regions: [] });
});

test('付ける：空（null・空文字）だけに付き、category と updated_at のほかは 1 文字も変わらない', async () => {
  const { db, io } = await setup();
  const before = await all(db);
  deepEqual(statuses(await write(io, [item(1), item(2, 'transport')])), ['done', 'done']);
  const after = await all(db);
  deepEqual(without(after), without(before));
  deepEqual(after.map((r) => r.category), ['food', 'transport', 'souvenir', null, null, null]);
  deepEqual(after.map((r) => r.updated_at), [STAMP, STAMP, ...before.slice(2).map((r) => r.updated_at)]);
});

const NOT_ADDED = [
  ['もう分類がある', [item(3)], {}, 'already'],
  ['同じ分類がもうある', [item(3, 'souvenir')], {}, 'already'],
  ['別の旅行の記録', [item(4)], {}, 'gone'],
  ['消えた記録', [item(99)], {}, 'gone'],
  ['閲覧のみ・権利が切れた（書く直前の可否が偽）', [item(1)], { may: () => false }, 'blocked'],
  ['分類の一覧に無い値', [item(1, 'zzz')], {}, 'failed'],
  ['空の値', [item(1, '')], {}, 'failed'],
];
for (const [name, items, options, status] of NOT_ADDED) {
  test(`付けない：${name}（1 列も変わらない）`, async () => {
    const { db, io } = await setup();
    const before = await all(db);
    deepEqual(statuses(await write(io, items, options)), [status]);
    deepEqual(await all(db), before);
  });
}

test('1 件ごとに可否を見る：途中で書けなくなったら、残りは書かない', async () => {
  const { db, io } = await setup();
  let asked = 0;
  deepEqual(statuses(await write(io, [item(1), item(2)], { may: () => (asked += 1) === 1 })), ['done', 'blocked']);
  deepEqual([(await byId(db, 1)).category, (await byId(db, 2)).category], ['food', '']);
});

test('本物の書き込みの失敗（trigger）：その 1 件だけ書けず、ほかは入る', async () => {
  const { db, io } = await setup();
  await db.execAsync("CREATE TRIGGER t BEFORE UPDATE ON conversion_history WHEN old.id = 2 BEGIN SELECT RAISE(ABORT, 'disk'); END");
  deepEqual(statuses(await write(io, [item(1), item(2), item(3)])), ['done', 'failed', 'already']);
  deepEqual([(await byId(db, 1)).category, (await byId(db, 2)).category], ['food', '']);
});

const throwsAfterWrite = (io) => ({ ...io, set: async (...a) => { await io.set(...a); throw new Error('after'); }, clear: async (...a) => { await io.clear(...a); throw new Error('after'); } });

test('書いた後に投げた：読み直して「付いた」。戻す時も同じ', async () => {
  const { db, io } = await setup();
  deepEqual(statuses(await write(throwsAfterWrite(io), [item(1)])), ['done']);
  equal((await byId(db, 1)).category, 'food');
  deepEqual(statuses(await write(throwsAfterWrite(io), [item(1)], { kind: 'undo' })), ['done']);
  equal((await byId(db, 1)).category, null);
});

test('投げて書けていない所へ、ほかの所で同じ分類が付いた：この操作で付けたと言わない', async () => {
  const { db, io } = await setup();
  const other = { ...io, set: async () => {
    await db.runAsync("UPDATE conversion_history SET category = 'food', updated_at = '2026-12-28 05:59:59' WHERE id = 1");
    throw new Error('busy');
  } };
  deepEqual(statuses(await write(other, [item(1)])), ['unsure']);
});

test('書き込みも読み直しも投げた：unknown。読めるようになったら決め直す（書かない）', async () => {
  const { db, io } = await setup();
  const broken = { ...throwsAfterWrite(io), read: async () => { throw new Error('read'); } };
  const out = await write(broken, [item(1)]);
  deepEqual(statuses(out), ['unknown']);
  const before = await all(db);
  deepEqual(statuses(await C.settleUnknownRecords(io, 'add', 7, out)), ['done']);
  deepEqual(await all(db), before);
  // 0 行と返った後に読み直せない時は、書けていないと分かっている
  deepEqual(statuses(await write({ ...io, read: async () => { throw new Error('read'); } }, [item(3)])), ['failed']);
});

test('戻す：付けた値のままだけを空へ。直された・消えた・別の旅行へ移った記録は触らない。ほかの列は変わらない', async () => {
  const { db, io } = await setup();
  await write(io, [item(1), item(2)]);
  await db.runAsync("UPDATE conversion_history SET category = 'other' WHERE id = 2");
  const before = await all(db);
  deepEqual(statuses(await write(io, [item(1), item(2), item(4), item(99)], { kind: 'undo' })), ['done', 'changed', 'gone', 'gone']);
  const after = await all(db);
  deepEqual(without(after), without(before));
  deepEqual(after.map((r) => r.category), [null, 'other', 'souvenir', null, null, null]);
  await write(io, [item(1)]);
  await db.runAsync('UPDATE conversion_history SET trip_id = 9 WHERE id = 1');
  deepEqual(statuses(await write(io, [item(1)], { kind: 'undo' })), ['gone']);
  equal((await byId(db, 1)).category, 'food');
  // 戻すのが失敗した時は、残ったまま
  await db.runAsync('UPDATE conversion_history SET trip_id = 7 WHERE id = 1');
  await db.execAsync("CREATE TRIGGER t BEFORE UPDATE ON conversion_history BEGIN SELECT RAISE(ABORT, 'disk'); END");
  deepEqual(statuses(await write(io, [item(1)], { kind: 'undo' })), ['failed']);
});

test('控え：付いた物だけを取り消しの対象にする。戻った・直された物は外れ、戻せなかった物は残る', () => {
  const keys = new Map([['1:food', 'a'], ['2:food', 'b']]);
  const o = (id, status) => ({ id, category: 'food', status, stamp: STAMP });
  let log = C.addRecordSave(C.EMPTY_RECORD_LOG, [o(1, 'done'), o(2, 'already')], keys);
  log = C.addRecordSave(log, [o(2, 'done')], keys);
  deepEqual(C.undoableRecords(log, null), [item(2)]);
  deepEqual(C.undoableRecords(log, [{ id: 1, trip_id: 7, memo: '', category: 'food' }, { id: 2, trip_id: 7, memo: '', category: 'other' }]), [item(1)]);
  deepEqual(C.undoableRecords(C.addRecordUndo(log, [o(2, 'failed')]), null), [item(2)]);
  deepEqual(C.undoableRecords(C.addRecordUndo(log, [o(2, 'done')]), null), [item(1)]);
});

test('Web（localStorage）も同じ条件：空だけに付け、付けた値のままだけを戻す。ほかの欄は元のまま', async () => {
  const stored = [
    { id: 1, trip_id: 7, memo: 'a', category: null, jpy_amount: 10, extra: 'x', created_at: '2026-12-01' },
    { id: 2, trip_id: 7, memo: 'b', category: 'other', created_at: '2026-12-02' },
    { id: 3, trip_id: 9, memo: 'c', created_at: '2026-12-03' },
  ];
  let raw = JSON.stringify(stored);
  globalThis.localStorage = { getItem: () => raw, setItem: (_k, v) => { raw = v; } };
  const web = load('hooks/use-assist-records.web.ts', { '@/hooks/use-assist-records-shared': { useAssistRecordsFrom: (io) => io } });
  const io = web.useAssistRecords(7);
  deepEqual((await io.list(7)).map((r) => r.id), [2, 1]);
  deepEqual(statuses(await write(io, [item(1), item(2), item(3)])), ['done', 'already', 'gone']);
  deepEqual(JSON.parse(raw), [{ ...stored[0], category: 'food', updated_at: STAMP }, stored[1], stored[2]]);
  deepEqual(statuses(await write(io, [item(1), item(2)], { kind: 'undo' })), ['done', 'changed']);
  deepEqual(JSON.parse(raw), [{ ...stored[0], category: null, updated_at: STAMP }, stored[1], stored[2]]);
  raw = '{';
  await io.list(7).then(() => ok(false, '読めないのに読めた'), () => ok(true));
  delete globalThis.localStorage;
});

test('投げた後で時刻が変わっていて、分類だけでは言えない時は unsure。空のまま（付ける）・付けた値のまま（戻す）は failed', async () => {
  const touch = (db, category) => db.runAsync(`UPDATE conversion_history SET memo = '直した', ${category === undefined ? '' : `category = ${category === null ? 'NULL' : `'${category}'`}, `}updated_at = '2027-01-01 00:00:00' WHERE id = 1`);
  for (const [kind, category, expected] of [
    ['add', undefined, 'unsure'], ['add', 'other', 'unsure'], ['add', null, 'failed'],
    ['undo', undefined, 'unsure'], ['undo', 'other', 'unsure'], ['undo', 'food', 'failed'],
  ]) {
    const { db, io } = await setup();
    if (kind === 'undo') await write(io, [item(1)]);
    const broken = { ...throwsAfterWrite(io), read: async () => { throw new Error('read'); } };
    const out = await write(broken, [item(1)], { kind });
    deepEqual(statuses(out), ['unknown']);
    await touch(db, category);
    deepEqual(statuses(await C.settleUnknownRecords(io, kind, 7, out)), [expected], `${kind} ${category}`);
  }
});

test('控え：決め直しで分かった物は、その保存が何か付けていれば同じ 1 回分へ。何も付けていなければ前の保存へ混ぜない。unsure は取り消しに入れない・外す', () => {
  const o = (id, status) => ({ id, category: 'food', status, stamp: STAMP });
  const keys = new Map([1, 2, 9].map((i) => [`${i}:food`, `k${i}`]));
  const base = C.addRecordSave(C.EMPTY_RECORD_LOG, [o(9, 'done')], keys);
  const settle = (first, after) => C.addRecordSettled(C.addRecordSave(base, first, keys), after, keys).batches.map((b) => b.map((x) => x.id));
  deepEqual(settle([o(1, 'done'), o(2, 'unknown')], [o(1, 'done'), o(2, 'done')]), [[9], [1, 2]]);
  deepEqual(settle([o(1, 'already'), o(2, 'unknown')], [o(1, 'already'), o(2, 'done')]), [[9], [2]]);
  deepEqual(settle([o(1, 'unknown')], [o(1, 'unsure')]), [[9]]);
  const added = C.addRecordSave(base, [o(1, 'done'), o(2, 'done')], keys);
  const undoing = C.addRecordUndo(added, [o(1, 'unknown'), o(2, 'failed')]);
  const after = C.addRecordSettled(undoing, [o(1, 'unsure'), o(2, 'failed')], keys);
  deepEqual(after.batches.map((b) => b.map((x) => x.id)), [[9], [2]]);
  equal(C.recordResultUnknown(after), false);
});
