/**
 * 記録を消した後の、場所との結び付きの片付け（H-X82 ③）。本物の engine・`history.ts` の削除・合図を、偽のファイルと偽の DB で動かす。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { createFakeEnv } from './proplus-fake-io.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const Signal = await import('./record-delete-signal.ts');
const H = await import('../../db/queries/history.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const L = C.makeNativeLayout('file:///d/');
const T = '2026-12-20T00:00:00.000Z';
const place = (id, over = {}) => ({ id, tripId: 1, name: id, memo: '', latitude: null, longitude: null, coordSource: null, createdAt: T, updatedAt: T, deletedAt: null, ...over });

/** 記録の id の集合だけを持つ偽の DB */
function fakeDb(ids) {
  const rows = new Set(ids);
  const db = {
    rows,
    fail: false,
    reads: 0,
    inTx: false,
    async isInTransactionAsync() {
      return db.inTx;
    },
    async runAsync(sql, arg) {
      if (sql.includes('WHERE id = ?')) rows.delete(arg);
      else if (sql.includes('WHERE trip_id = ?')) { for (const id of rows) if (id % 2 === arg % 2) rows.delete(id); }
      else rows.clear();
    },
    async getAllAsync(sql, ...args) {
      db.reads++;
      if (db.fail) throw new Error('db');
      assert.equal(sql.split('?').length - 1, args.length);
      return args.filter((id) => rows.has(id)).map((id) => ({ id }));
    },
  };
  return db;
}

async function world(over = {}) {
  const env = createFakeEnv();
  let n = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: false, now: () => new Date(), newId: () => `id${++n}`, getT: () => createTranslator(DICTIONARIES, 'ja'), ...over,
  });
  engine.setAccess('full');
  await engine.load();
  const places = [place('only'), place('linked', { mapUrl: 'https://maps.google.com/?q=1' }), place('shared'), place('event'), place('manual')];
  const links = [{ historyId: 1, placeId: 'only' }, { historyId: 2, placeId: 'linked' }, { historyId: 3, placeId: 'shared' }, { historyId: 4, placeId: 'shared' }, { historyId: 5, placeId: 'event' }];
  const events = [{ id: 'e1', tripId: 1, kind: 'other', title: 'x', startsLocal: '2026-12-21T10:00', endsLocal: null, tz: 'UTC', allDay: false, placeId: 'event', memo: '', createdAt: T, updatedAt: T, deletedAt: null }];
  const r = await engine.apply((s) => ({ ok: true, state: { ...s, places, links, events }, value: null }));
  assert.equal(r.ok, true);
  const jobs = [];
  const off = Signal.onRecordsDeleted((read) => jobs.push(engine.reconcileAllRecords(read)));
  const done = async () => {
    const out = await Promise.allSettled(jobs.splice(0));
    return out.map((x) => x.status);
  };
  const live = () => engine.getState().data.places.filter((p) => p.deletedAt === null).map((p) => p.id);
  const linked = () => engine.getState().data.links.map((l) => l.historyId);
  return { env, engine, done, live, linked, off };
}

const ALL = ['only', 'linked', 'shared', 'event', 'manual'];

test('1件消す：消した記録の結び付きだけが外れる。場所はどれも残り、中身も変わらない', async (t) => {
  const w = await world();
  t.after(w.off);
  const db = fakeDb([1, 2, 3, 4, 5]);
  const places = structuredClone(w.engine.getState().data.places);
  await H.deleteHistory(db, 3);
  await w.done();
  assert.deepEqual(w.live(), ALL);
  assert.deepEqual(w.linked(), [1, 2, 4, 5]);
  for (const id of [1, 2, 4, 5]) await H.deleteHistory(db, id);
  await w.done();
  assert.deepEqual(w.engine.getState().data.places, places);
  assert.deepEqual(w.linked(), []);
});

test('旅行の分・全部の削除でも片付ける', async (t) => {
  for (const [name, run] of [['trip', (db) => H.clearHistoryForTrip(db, 1)], ['all', (db) => H.clearHistory(db)]]) {
    const w = await world();
    const db = fakeDb([1, 2, 3, 4, 5]);
    await run(db);
    await w.done();
    w.off();
    assert.deepEqual(w.linked(), name === 'trip' ? [2, 4] : [], name);
  }
});

test('DB が読めない時は何も書かない。full でない時も何もしない。結び付きが無ければ DB を読まない。どれでも削除は成功する', async (t) => {
  const w = await world();
  t.after(w.off);
  const db = fakeDb([1, 2, 3, 4, 5]);
  db.fail = true;
  await H.deleteHistory(db, 1);
  assert.deepEqual(await w.done(), ['rejected']);
  assert.deepEqual([w.live(), w.linked()], [ALL, [1, 2, 3, 4, 5]]);
  db.fail = false;
  w.engine.setAccess('read_only');
  const reads = db.reads;
  await H.deleteHistory(db, 2);
  await w.done();
  assert.equal(db.reads, reads);
  assert.deepEqual(w.live(), ALL);
  // full に戻って次に消した時、前に消した分も合わせる
  w.engine.setAccess('full');
  await H.deleteHistory(db, 3);
  await w.done();
  assert.deepEqual([w.live(), w.linked()], [ALL, [4, 5]]);
  await w.engine.apply((s) => ({ ok: true, state: { ...s, links: [] }, value: null }));
  const before = db.reads;
  await H.deleteHistory(db, 4);
  await w.done();
  assert.equal(db.reads, before);
  let asked = 0;
  await w.engine.reconcileAllRecords(async () => (asked++, []));
  assert.equal(asked, 0);
});

test('削除が失敗したら合図を出さない・聞き手が投げても削除は成功する・store は合図を聞く', async () => {
  let calls = 0;
  const off = Signal.onRecordsDeleted(() => {
    calls++;
    throw new Error('listener');
  });
  await H.deleteHistory(fakeDb([1]), 1);
  assert.equal(calls, 1);
  await assert.rejects(H.deleteHistory({ runAsync: async () => { throw new Error('x'); } }, 1));
  assert.equal(calls, 1);
  off();
  assert.match(readFileSync('src/stores/proplus-store.ts', 'utf8'), /onRecordsDeleted\(\(read\) => useProPlusStore\.getState\(\)\.reconcileAllRecords\(read\)\.catch\(/);
});

test('控え（`.bak`）から読んだ起動では動かさない：DB も読まず、何も書かない（控えが本体にならない）', async () => {
  const w = await world();
  w.off();
  // 2 回目の保存で控えができる。本体を失わせて、控えから読み直す
  await w.engine.apply((s) => ({ ok: true, state: { ...s }, value: null }));
  w.env.files.delete(L.v2.main);
  let n = 0;
  const engine = E.createProPlusEngine({
    io: w.env.io, kv: w.env.kv, layout: L, attachmentsEnabled: false, now: () => new Date(), newId: () => `b${++n}`, getT: () => createTranslator(DICTIONARIES, 'ja'),
  });
  engine.setAccess('full');
  await engine.load();
  assert.equal(engine.getState().source, 'v2_bak');
  assert.equal(engine.getState().data.links.length, 5);
  const before = JSON.stringify([...w.env.files]);
  let reads = 0;
  await engine.reconcileAllRecords(async () => (reads++, []));
  await engine.reconcileAllRecords(new Set());
  assert.deepEqual([reads, engine.getState().source, engine.getState().data.links.length, JSON.stringify([...w.env.files]) === before], [0, 'v2_bak', 5, true]);
});

test('結び付きが 500 件を超えても、区切って全部を読む（生きている記録の結び付きは外れない）', async (t) => {
  const w = await world();
  t.after(w.off);
  const ids = Array.from({ length: 1203 }, (_, i) => i + 1);
  await w.engine.apply((s) => ({ ok: true, state: { ...s, links: ids.map((historyId) => ({ historyId, placeId: 'manual' })) }, value: null }));
  const db = fakeDb(ids);
  await H.deleteHistory(db, 501);
  assert.deepEqual(await w.done(), ['fulfilled']);
  assert.deepEqual(w.linked(), ids.filter((id) => id !== 501));
  assert.equal(db.reads, 3);
});

test('DB が返らない時は時間切れにする（後に続く Pro+ の保存を待たせない・何も外さない）', async (t) => {
  const w = await world({ hookTimeoutMs: 20 });
  t.after(w.off);
  const job = w.engine.reconcileAllRecords(() => new Promise(() => {})).then(() => 'done', () => 'timeout');
  const saved = w.engine.apply((s) => ({ ok: true, state: { ...s }, value: null })).then((r) => r.ok);
  let timer;
  const stuck = new Promise((resolve) => (timer = setTimeout(resolve, 2000, 'stuck')));
  assert.deepEqual(await Promise.race([Promise.all([job, saved]), stuck]), ['timeout', true]);
  clearTimeout(timer);
  assert.equal(w.linked().length, 5);
});

/** 手で離す待ち */
function gate() {
  let release;
  const wait = new Promise((resolve) => (release = resolve));
  return { wait, release };
}
const soon = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

test('ほかの処理の取引の中では読まない：取引が戻されても結び付きは外れない。取引が終わったら読んで外す。削除は待たせない', async (t) => {
  const w = await world();
  t.after(w.off);
  const db = fakeDb([1, 2, 3, 4, 5]);
  // 取引の中の削除。片付けが動き出しても、取引の間は読まない
  db.inTx = true;
  await H.deleteHistory(db, 1);
  await soon();
  assert.equal(db.reads, 0);
  db.rows.add(1); // ROLLBACK
  db.inTx = false;
  assert.deepEqual(await w.done(), ['fulfilled']);
  assert.deepEqual(w.linked(), [1, 2, 3, 4, 5]);
  // 取引が確定した時は、終わった後に読んで外す
  db.inTx = true;
  await H.deleteHistory(db, 2);
  await soon();
  db.inTx = false;
  await w.done();
  assert.deepEqual(w.linked(), [1, 3, 4, 5]);
});

test('読んでいる間に取引が始まっていたら、その値は使わずに読み直す', async (t) => {
  const w = await world();
  t.after(w.off);
  const db = fakeDb([1, 2, 3, 4, 5]);
  const read = db.getAllAsync;
  db.getAllAsync = async (...args) => {
    if (db.reads === 0) {
      db.inTx = true;
      db.rows.delete(3); // 取引の中の未確定の削除
      const out = await read(...args);
      setTimeout(() => { db.rows.add(3); db.inTx = false; }, 30); // ROLLBACK
      return out;
    }
    return read(...args);
  };
  await H.deleteHistory(db, 1);
  assert.deepEqual(await w.done(), ['fulfilled']);
  assert.deepEqual(w.linked(), [2, 3, 4, 5]);
});

test('取引がいつまでも終わらない・確かめる口が無い時は、何も外さず次の機会に任せる（engine の時間の上限より先にやめる）', async () => {
  for (const spoil of [(db) => { db.inTx = true; }, (db) => { delete db.isInTransactionAsync; }]) {
    const w = await world();
    const db = fakeDb([1, 2, 3, 4, 5]);
    spoil(db);
    const before = performance.now();
    await H.deleteHistory(db, 1);
    assert.ok(performance.now() - before < 500, '削除は待たない');
    assert.deepEqual(await w.done(), ['rejected']);
    assert.ok(performance.now() - before < E.PROPLUS_HOOK_TIMEOUT_MS / 2);
    assert.deepEqual([db.reads, w.linked()], [0, [1, 2, 3, 4, 5]]);
    w.off();
  }
});

test('D03：読んでいる間に書けない状態になったら、何も書かない', async () => {
  const w = await world();
  w.off();
  const g = gate();
  const job = w.engine.reconcileAllRecords(async () => { await g.wait; return []; });
  await soon(0);
  w.engine.setAccess('read_only');
  g.release();
  await job;
  assert.deepEqual(w.linked(), [1, 2, 3, 4, 5]);
});

test('D18：片付けは保存の列の中：読んでいる間に足した結び付きは外れない', async () => {
  const w = await world();
  w.off();
  const g = gate();
  const job = w.engine.reconcileAllRecords(async (linked) => { await g.wait; return linked; });
  await soon(0);
  const added = w.engine.apply((s) => ({ ok: true, state: { ...s, links: [...s.links, { historyId: 9, placeId: 'manual' }] }, value: null }));
  await soon(0);
  g.release();
  await Promise.all([job, added]);
  assert.deepEqual(w.linked(), [1, 2, 3, 4, 5, 9]);
});
