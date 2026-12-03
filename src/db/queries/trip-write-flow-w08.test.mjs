/**
 * W-08 検品の指摘（中2・小4）：旅行を書いた後の「書く → 読み直す → store へ入れる」の流れ（`trip-write-flow.ts`）を、偽の store と
 * 本物の DB（node:sqlite・版 8）／偽の localStorage で**実行して**確かめる。hooks の中身を文字列で見るのではなく、hooks が返す関数の本体そのものを動かす。
 *
 * 確かめること：
 * - 読み直すのは**書いた旅行**（別の旅行を読み直して store へ入れない）
 * - store へ入れる直前に store の「今の使用中の旅行」を読む（書き込みの await の間に利用者が別の旅行へ切り替えたら、入れない）
 * - 拒否・0件・行が無い時：保存しない（Web）・store へは**読み直した行**だけ入れる（書こうとした値を入れない）・選択中の通貨を変えない
 * - `setSelectedCurrency` は L を変える操作（`changeAutoTripLocalCurrency`・`base_currency` を書いて成功した `editTrip`）だけ
 * - Web：書いた時だけ保存する（0件・拒否・空の更新では保存しない）・別の旅行の行に書かない
 * - C2 が書かなかった時の理由（`not_found`・`has_records`・`invalid_auto_rate`）
 * 版 8 の DB は `migrateDatabase(db, { allowV8: true })`（HX-1-GUARD）。
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const H = await import('./history.ts');
const A = await import('./trip-auto-rate.ts');
const F = await import('./trip-write-flow.ts');

async function newV8() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  return db;
}

const FETCHED = '2026-12-03T06:10:00.000Z';
const val = (local, home, rate = 152.5, over = {}) => ({ rate, local, home, date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED, ...over });
const row = (db, id) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);
const manualTrip = (db, local = 'USD', home = 'JPY', rate = 150) =>
  T.insertTrip(db, { name: `m-${local}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: rate });
const autoTrip = (db, local = 'USD', home = 'JPY') =>
  T.insertTrip(db, { name: `a-${local}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: 0, autoRate: val(local, home) });

/** 偽の store：`activeTripId()` は呼ぶたびに今の値を返す。`setActiveTrip` は本物の store と同じく使用中の旅行を入れ替える */
function fakeStore(active = null) {
  const s = {
    active,
    applied: [],
    currencies: [],
    activeTripId: () => s.active,
    setActiveTrip(trip) {
      s.applied.push(trip);
      s.active = trip.id;
    },
    setSelectedCurrency: (c) => s.currencies.push(c),
  };
  return s;
}

/** DB の呼び出しの前後に処理を挟む（書き込みの await の間の出来事を再現する）。`after(method, args, result)` */
function hookDb(db, { before, after } = {}) {
  return new Proxy(db, {
    get(target, prop) {
      const v = target[prop];
      if (typeof v !== 'function') return v;
      return async (...args) => {
        before?.(String(prop), args);
        const result = await v.apply(target, args);
        after?.(String(prop), args, result);
        return result;
      };
    },
  });
}
const isUpdateTrips = (m, args) => m === 'runAsync' && /^\s*UPDATE trips/.test(String(args[0]));
/** 旅行を id で読む SELECT の id を集める（読み直す相手が書いた旅行か） */
function spyTripReads(db) {
  const ids = [];
  const hooked = hookDb(db, {
    before: (m, args) => {
      if (m === 'getFirstAsync' && /^SELECT \* FROM trips WHERE id = \?$/.test(String(args[0]))) ids.push(args[1]);
    },
  });
  return { db: hooked, ids };
}

/* ───────────── 流れの部品 ───────────── */

test('applyTripToStoreIfActive・reloadTripAfterWrite：入れる直前の今の使用中の旅行と同じ時だけ入れる。別の旅行の行・行が無い時は入れない。選択中の通貨は指定の時だけ', async () => {
  const trip = { id: 5, base_currency: 'KRW' };
  const s = fakeStore(5);
  equal(F.applyTripToStoreIfActive(s, 5, trip, false), true);
  deepEqual([s.applied.length, s.currencies], [1, []]);
  equal(F.applyTripToStoreIfActive(s, 5, trip, true), true);
  deepEqual(s.currencies, ['KRW']);
  s.active = 6;
  equal(F.applyTripToStoreIfActive(s, 5, { id: 5, base_currency: 'KRW' }, true), false, '今の使用中の旅行が違う');
  s.active = null;
  equal(F.applyTripToStoreIfActive(s, 5, { id: 5, base_currency: 'KRW' }, true), false, '使用中の旅行が無い');
  s.active = 5;
  equal(F.applyTripToStoreIfActive(s, 5, { id: 7, base_currency: 'KRW' }, true), false, '読み直した行が書いた旅行でない');
  equal(s.applied.length, 2);
  // reloadTripAfterWrite：読む関数の呼び出しは1回・戻り値は読んだ行・行が無ければ入れない
  let reads = 0;
  const got = await F.reloadTripAfterWrite(async () => (reads++, { id: 5, base_currency: 'EUR' }), s, 5, { syncCurrency: false });
  deepEqual([reads, got.base_currency, s.applied.length], [1, 'EUR', 3]);
  equal(await F.reloadTripAfterWrite(async () => null, s, 5, { syncCurrency: true }), null);
  equal(s.applied.length, 3);
  // 読んでいる間に切り替わったら入れない（入れる直前に読む）
  const got2 = await F.reloadTripAfterWrite(async () => { s.active = 99; return { id: 5, base_currency: 'EUR' }; }, s, 5, { syncCurrency: true });
  equal(got2.id, 5);
  equal(s.applied.length, 3);
});

/* ───────────── DB（ネイティブ）：自動の値を書く4つ ───────────── */

const AUTO_OPS = [
  // [名前, 書く前の旅行の作り方, 呼び方, L を変えるか]
  ['setTripAutoRate', (db) => autoTrip(db, 'USD', 'JPY'), (ops, id) => ops.setTripAutoRate(id, val('USD', 'JPY', 160)), false],
  ['switchTripToAuto', (db) => manualTrip(db, 'USD', 'JPY'), (ops, id) => ops.switchTripToAuto(id, val('USD', 'JPY', 160)), false],
  ['switchTripToManual', (db) => autoTrip(db, 'USD', 'JPY'), (ops, id) => ops.switchTripToManual(id, 149), false],
  ['changeAutoTripLocalCurrency', (db) => autoTrip(db, 'USD', 'JPY'), (ops, id) => ops.changeAutoTripLocalCurrency(id, 'KRW', val('KRW', 'JPY', 0.11)), true],
];

test('DB：書いた旅行が使用中なら、書いた後に読み直した行（DB と同じ）が store へ1回入る。選択中の通貨は L を変える操作だけが揃える', async () => {
  for (const [name, make, call, changesL] of AUTO_OPS) {
    const db = await newV8();
    const other = await manualTrip(db, 'EUR', 'JPY'); // 別の旅行（読み直す相手を取り違えると、これが入る）
    const id = await make(db);
    const store = fakeStore(id);
    const spy = spyTripReads(db);
    const ops = F.createDbTripOps(spy.db, store);
    equal(await call(ops, id), true, name);
    deepEqual(spy.ids, [id], `${name}: 読み直すのは書いた旅行だけ（1回）`);
    equal(store.applied.length, 1, `${name}: store へ入るのは1回`);
    deepEqual(store.applied[0], await row(db, id), `${name}: 入る行は書いた旅行を読み直した行`);
    notEqualId(store.applied[0], other, name);
    deepEqual(store.currencies, changesL ? ['KRW'] : [], `${name}: 選択中の通貨は L を変える操作だけが揃える`);
    equal(store.active, id);
  }
});
function notEqualId(trip, other, name) {
  ok(trip.id !== other, `${name}: 別の旅行の行が入っていない`);
}

test('DB：書いた旅行が使用中でない時は、読み直しても store へ入れない（別の旅行が使用中のまま・選択中の通貨も変えない）', async () => {
  for (const [name, make, call] of AUTO_OPS) {
    const db = await newV8();
    const active = await manualTrip(db, 'EUR', 'JPY');
    const id = await make(db);
    const store = fakeStore(active);
    const spy = spyTripReads(db);
    equal(await call(F.createDbTripOps(spy.db, store), id), true, name);
    deepEqual(spy.ids, [id], `${name}: 使用中でなくても、読み直すのは書いた旅行（使用中の旅行ではない）`);
    deepEqual([store.applied, store.currencies, store.active], [[], [], active], name);
    notEqualId({ id }, active, name);
  }
});

test('DB：書き込みの await の間に利用者が別の旅行へ切り替えたら、古い旅行を store へ戻さない（書いた時の closure ではなく、入れる直前の store で判定）', async () => {
  for (const when of ['write', 'reread']) {
    for (const [name, make, call] of AUTO_OPS) {
      const db = await newV8();
      const id = await make(db);
      const b = await manualTrip(db, 'EUR', 'JPY');
      const store = fakeStore(id); // 呼んだ時の使用中の旅行は、書く旅行
      let fired = false;
      const fire = () => {
        if (!fired) {
          fired = true;
          store.active = b; // 利用者が別の旅行へ切り替えた（画面の store が変わる）
        }
      };
      const hooked = hookDb(db, {
        after: (m, args) => {
          if (when === 'write' && isUpdateTrips(m, args)) fire();
        },
        before: (m, args) => {
          if (when === 'reread' && m === 'getFirstAsync' && /SELECT \* FROM trips WHERE id = \?/.test(String(args[0]))) fire();
        },
      });
      equal(await call(F.createDbTripOps(hooked, store), id), true, `${name}/${when}`);
      ok(fired, `${name}/${when}: 切り替えが起きた`);
      deepEqual(store.applied, [], `${name}/${when}: 切り替えた後に、書いた旅行を store へ戻していない`);
      deepEqual(store.currencies, [], `${name}/${when}: 選択中の通貨も戻していない`);
      equal(store.active, b, `${name}/${when}: 使用中の旅行は切り替えた先のまま`);
    }
  }
});

test('DB：書く関数が 0 件（条件に合わない）でも読み直して、使用中の旅行なら store を最新の行へ揃える（false を返す）', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 150); // 手動の行：setTripAutoRate は書かない
  const store = fakeStore(id);
  const ops = F.createDbTripOps(db, store);
  equal(await ops.setTripAutoRate(id, val('USD', 'JPY', 160)), false);
  deepEqual(store.applied, [await row(db, id)]);
  equal(store.applied[0].rate_mode, null);
  // 組が合わない値で switchTripToAuto も 0 件
  equal(await ops.switchTripToAuto(id, val('EUR', 'JPY', 160)), false);
  deepEqual(store.applied.at(-1), await row(db, id));
  equal(store.applied.length, 2);
  // L を変える操作でも、書けなかった（0件）なら選択中の通貨は触らない
  equal(await ops.changeAutoTripLocalCurrency(id, 'KRW', val('KRW', 'JPY', 0.11)), false);
  deepEqual(store.currencies, []);
  equal(store.applied.length, 3, '読み直しはする');
});

test('DB：不正な値は DB へ流す前に投げ、store へは何も入れない（読み直しもしない）', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const store = fakeStore(id);
  const ops = F.createDbTripOps(db, store);
  await rejects(() => ops.setTripAutoRate(id, val('USD', 'JPY', 0)), /invalid/);
  await rejects(() => ops.switchTripToManual(id, 0), /manual rate/);
  deepEqual([store.applied, store.currencies], [[], []]);
});

/* ───────────── DB（ネイティブ）：editTrip ───────────── */

test('DB editTrip：成功したら読み直した行を store へ入れ、base_currency を書いた時だけ選択中の通貨を揃える', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 150);
  const store = fakeStore(id);
  const ops = F.createDbTripOps(db, store);
  deepEqual(await ops.editTrip(id, { name: 'renamed' }), { ok: true });
  deepEqual(store.applied.at(-1), await row(db, id));
  equal(store.applied.at(-1).name, 'renamed');
  deepEqual(store.currencies, [], '名前だけなら選択中の通貨は変えない');
  deepEqual(await ops.editTrip(id, { base_currency: 'KRW', manual_rate: 0.11 }), { ok: true });
  equal(store.applied.at(-1).base_currency, 'KRW');
  deepEqual(store.currencies, ['KRW']);
});

test('DB editTrip：自動の旅行への base_currency・manual_rate は何も書かずに拒否。store は読み直した行（書こうとした値ではない）へ揃え、選択中の通貨は変えない', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const before = await row(db, id);
  const store = fakeStore(id);
  const ops = F.createDbTripOps(db, store);
  deepEqual(await ops.editTrip(id, { name: 'x', base_currency: 'KRW', manual_rate: 5 }), { ok: false, reason: 'auto_trip_rate_locked' });
  deepEqual(await row(db, id), before, '行は1文字も変わらない（名前も書かない）');
  equal(store.applied.length, 1, '拒否でも store を読み直す（古い store を残さない）');
  deepEqual(store.applied[0], before, '入る行は DB の今の行（書こうとした値ではない）');
  deepEqual(store.currencies, [], '拒否では選択中の通貨を変えない');
  deepEqual(await ops.editTrip(id, { manual_rate: 5 }), { ok: false, reason: 'auto_trip_rate_locked' });
  deepEqual(store.currencies, []);
});

test('DB editTrip：行が無ければ not_found（列が空でも。Web と同じ）・列が空で行があれば何も書かない成功・件数 0 の手動の行は成功にしない（not_applied）', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 150);
  const store = fakeStore(id);
  const ops = F.createDbTripOps(db, store);
  deepEqual(await ops.editTrip(99999, { name: 'x' }), { ok: false, reason: 'not_found' });
  deepEqual(await ops.editTrip(99999, {}), { ok: false, reason: 'not_found' });
  deepEqual(store.applied, []);
  const before = await row(db, id);
  deepEqual(await ops.editTrip(id, {}), { ok: true });
  deepEqual(await row(db, id), before, '空の更新は updated_at も変えない');
  // 競合：UPDATE の時は自動（拒否される）で、読み直す時には手動へ戻っている → 件数 0 の手動の行
  const raced = hookDb(db, {
    before: (m, args) => {
      if (isUpdateTrips(m, args)) db._raw.exec(`UPDATE trips SET rate_mode = 'auto', manual_rate = 0 WHERE id = ${id}`);
    },
    after: (m, args) => {
      if (isUpdateTrips(m, args)) db._raw.exec(`UPDATE trips SET rate_mode = 'manual', manual_rate = 150 WHERE id = ${id}`);
    },
  });
  deepEqual(await F.createDbTripOps(raced, store).editTrip(id, { manual_rate: 7 }), { ok: false, reason: 'not_applied' });
  equal((await row(db, id)).manual_rate, 150, '書かれていない');
});

test('DB editTrip：書き込みの await の間に別の旅行へ切り替わったら、書いた旅行を store へ戻さない（成功でも拒否でも）', async () => {
  for (const mode of ['ok', 'rejected']) {
    const db = await newV8();
    const id = mode === 'ok' ? await manualTrip(db, 'USD', 'JPY') : await autoTrip(db, 'USD', 'JPY');
    const b = await manualTrip(db, 'EUR', 'JPY');
    const store = fakeStore(id);
    const hooked = hookDb(db, { after: (m, args) => { if (isUpdateTrips(m, args)) store.active = b; } });
    const fields = mode === 'ok' ? { name: 'n', base_currency: 'KRW' } : { manual_rate: 3 };
    const outcome = await F.createDbTripOps(hooked, store).editTrip(id, fields);
    equal(outcome.ok, mode === 'ok');
    deepEqual([store.applied, store.currencies, store.active], [[], [], b], mode);
  }
});

/* ───────────── DB：C2 ───────────── */

const C2 = (target, manual, budget = 0) => ({ target_currency: target, manual_rate: manual, budget_jpy: budget });

test('DB C2：書いたら読み直して store へ（使用中なら。選択中の通貨は触らない）。書けなかった理由を not_found・has_records・invalid_auto_rate に分ける', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 150);
  const store = fakeStore(id);
  const ops = F.createDbTripOps(db, store);
  deepEqual(await ops.changeTripHomeCurrency(id, { ...C2('EUR', 0.9, 10), autoRate: null }), { changed: true });
  equal(store.applied.at(-1).target_currency, 'EUR');
  deepEqual(store.applied.at(-1), await row(db, id));
  deepEqual(store.currencies, []);
  // 行が無い
  deepEqual(await ops.changeTripHomeCurrency(99999, C2('EUR', 1)), { changed: false, reason: 'not_found' });
  // 記録がある
  await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 1, rate_used: 1, trip_id: id });
  const appliedBefore = store.applied.length;
  deepEqual(await ops.changeTripHomeCurrency(id, C2('JPY', 150)), { changed: false, reason: 'has_records' });
  equal(store.applied.length, appliedBefore + 1, '書かなかった時も読み直して store を揃える');
  deepEqual(store.applied.at(-1), await row(db, id));
  // 自動で続ける時：値の L が旅行の今の L と違う（読む間に L が変わった競合）→ has_records ではなく invalid_auto_rate
  const id2 = await autoTrip(db, 'USD', 'JPY');
  const raced = hookDb(db, { before: (m, args) => { if (isUpdateTrips(m, args)) db._raw.exec(`UPDATE trips SET base_currency = 'KRW' WHERE id = ${id2}`); } });
  const r = await F.createDbTripOps(raced, store).changeTripHomeCurrency(id2, { ...C2('EUR', 0, 10), autoRate: val('USD', 'EUR', 0.93) });
  deepEqual(r, { changed: false, reason: 'invalid_auto_rate' });
  const after = await row(db, id2);
  deepEqual([after.target_currency, after.base_currency, after.auto_rate_home], ['JPY', 'KRW', 'JPY'], '書かれていない');
  // 記録があって L も違う時は has_records（先に決まる理由）
  await H.insertHistory(db, { currency: 'KRW', foreign_amount: 1, jpy_amount: 1, rate_used: 1, trip_id: id2 });
  deepEqual(await F.createDbTripOps(db, store).changeTripHomeCurrency(id2, { ...C2('EUR', 0, 10), autoRate: val('KRW', 'EUR', 0.93) }), { changed: false, reason: 'has_records' });
});

test('DB C2：書き込みの await の間に別の旅行へ切り替わったら、store へ戻さない', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 150);
  const b = await manualTrip(db, 'EUR', 'JPY');
  const store = fakeStore(id);
  const hooked = hookDb(db, { after: (m, args) => { if (isUpdateTrips(m, args)) store.active = b; } });
  deepEqual(await F.createDbTripOps(hooked, store).changeTripHomeCurrency(id, C2('EUR', 0.9)), { changed: true });
  deepEqual([store.applied, store.active], [[], b]);
});

/* ───────────── Web（localStorage の配列） ───────────── */

const NOW = '2026-12-03 06:00:00';
const webRow = (over = {}) => ({
  id: 1, name: 'w', base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, budget_jpy: 0, started_at: null, ended_at: null,
  is_active: 1, created_at: '2026-12-01 00:00:00', updated_at: '2026-12-01 00:00:00', archived_at: null,
  rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null,
  ...over,
});
const webAuto = (id, local = 'USD', home = 'JPY') =>
  webRow({ id, base_currency: local, target_currency: home, manual_rate: 0, ...A.autoTripColumns(val(local, home)) });

/** 偽の localStorage 相当：`persist` の呼び出しを数える。`onLoad(n)` は n 回目の `load` の前に呼ぶ（書いた後の読み直しの間の出来事を再現する） */
function fakeIo(rows, { history = null, onLoad } = {}) {
  const io = {
    rows,
    persists: [],
    loads: 0,
    load: () => {
      io.loads += 1;
      onLoad?.(io.loads);
      return io.rows.map((r) => ({ ...r }));
    },
    persist: (next) => {
      io.persists.push(next);
      io.rows = next;
    },
    now: () => NOW,
    readHistoryRaw: () => {
      if (history instanceof Error) throw history;
      return history;
    },
  };
  return io;
}

/** [名前, 旅行 id の行（書く前の状態）, 呼び方（旅行 1 を書く）, 書ける, L を変えるか]。どの行も（USD → JPY）の組＝同じ値で別の id の行も書けてしまう形にして、別の旅行へ書く誤りを見つける */
const WEB_AUTO_OPS = [
  ['setTripAutoRate', (id) => webAuto(id), (ops) => ops.setTripAutoRate(1, val('USD', 'JPY', 160)), true, false],
  ['switchTripToAuto', (id) => webRow({ id }), (ops) => ops.switchTripToAuto(1, val('USD', 'JPY', 160)), true, false],
  ['switchTripToManual', (id) => webAuto(id), (ops) => ops.switchTripToManual(1, 149), true, false],
  ['changeAutoTripLocalCurrency', (id) => webAuto(id), (ops) => ops.changeAutoTripLocalCurrency(1, 'KRW', val('KRW', 'JPY', 0.11)), true, true],
];

test('Web：書いた時は1回だけ保存し、保存した行を読み直して（使用中なら）store へ入れる。選択中の通貨は L を変える操作だけが揃える', async () => {
  for (const [name, make, call, , changesL] of WEB_AUTO_OPS) {
    const io = fakeIo([make(1), webRow({ id: 2, name: 'other' })]);
    const store = fakeStore(1);
    const before = io.rows.map((r) => ({ ...r }));
    equal(await call(F.createWebTripOps(io, store)), true, name);
    equal(io.persists.length, 1, `${name}: 保存は1回`);
    deepEqual(io.rows[1], before[1], `${name}: 別の旅行の行は変わらない`);
    notDeepEqual(io.rows[0], before[0], name);
    equal(store.applied.length, 1);
    deepEqual(store.applied[0], io.rows[0], `${name}: store へ入る行は保存した行`);
    deepEqual(store.currencies, changesL ? ['KRW'] : [], name);
  }
});
function notDeepEqual(a, b, name) {
  ok(JSON.stringify(a) !== JSON.stringify(b), `${name}: 行が変わっている`);
}

test('Web：条件に合わず 0 件（手動の行・組の違う値・行が無い）の時は保存しない（false）。store は読み直した行へ揃える', async () => {
  const cases = [
    ['setTripAutoRate/手動の行', [webRow({ id: 1 })], (ops) => ops.setTripAutoRate(1, val('USD', 'JPY'))],
    ['setTripAutoRate/組が違う', [webAuto(1)], (ops) => ops.setTripAutoRate(1, val('EUR', 'JPY'))],
    ['switchTripToAuto/組が違う', [webRow({ id: 1 })], (ops) => ops.switchTripToAuto(1, val('EUR', 'JPY'))],
    ['switchTripToAuto/国内', [webRow({ id: 1, base_currency: 'JPY' })], (ops) => ops.switchTripToAuto(1, val('USD', 'JPY'))],
    ['switchTripToManual/行が無い', [webAuto(2)], (ops) => ops.switchTripToManual(1, 149)],
    ['changeAutoTripLocalCurrency/手動の行', [webRow({ id: 1 })], (ops) => ops.changeAutoTripLocalCurrency(1, 'KRW', val('KRW', 'JPY'))],
  ];
  for (const [name, rows, call] of cases) {
    const io = fakeIo(rows);
    const before = JSON.stringify(io.rows);
    const store = fakeStore(1);
    equal(await call(F.createWebTripOps(io, store)), false, name);
    equal(io.persists.length, 0, `${name}: 0件なら保存しない`);
    equal(JSON.stringify(io.rows), before, name);
    deepEqual(store.currencies, [], name);
    const has1 = rows.some((r) => r.id === 1);
    equal(store.applied.length, has1 ? 1 : 0, `${name}: 行があれば最新の行へ揃える`);
  }
});

test('Web：別の旅行の行には書かない（使用中の旅行・id の違う旅行は変わらない）。書いた旅行が使用中でなければ store へ入れない', async () => {
  for (const [name, make, call] of WEB_AUTO_OPS) {
    // 旅行 2（使用中）にも、旅行 1 に書く値がそのまま書ける行を置く（別の旅行へ書く誤りがあれば、旅行 2 の行が変わる）
    const rows = [make(1), make(2)];
    const io = fakeIo(rows.map((r) => ({ ...r })));
    const store = fakeStore(2);
    equal(await call(F.createWebTripOps(io, store)), true, name);
    notDeepEqual(io.rows[0], rows[0], `${name}: 書いた旅行（1）は変わる`);
    deepEqual(io.rows[1], rows[1], `${name}: 使用中の旅行（別の旅行）の行は変わらない`);
    deepEqual([store.applied, store.currencies, store.active], [[], [], 2], name);
  }
  // 使用中の旅行 1 に書く時も、旅行 2 の行は変わらない
  const io = fakeIo([webAuto(1), webAuto(2, 'EUR', 'JPY')]);
  const store = fakeStore(1);
  await F.createWebTripOps(io, store).switchTripToManual(1, 149);
  deepEqual(io.rows[1], webAuto(2, 'EUR', 'JPY'));
  equal(io.rows[0].rate_mode, 'manual');
  equal(store.applied[0].id, 1);
});

test('Web：保存してから store へ入れる間に別の旅行へ切り替わったら、書いた旅行を store へ戻さない', async () => {
  for (const [name, make, call] of WEB_AUTO_OPS) {
    const store = fakeStore(1);
    // 2回目の load（書いた後の読み直し）の前に、利用者が旅行 2 へ切り替える
    const io = fakeIo([make(1), webRow({ id: 2 })], { onLoad: (n) => { if (n === 2) store.active = 2; } });
    equal(await call(F.createWebTripOps(io, store)), true, name);
    equal(io.persists.length, 1, `${name}: 書いた（保存した）`);
    deepEqual([store.applied, store.currencies, store.active], [[], [], 2], name);
  }
});

test('Web editTrip：成功したら1回だけ保存して store へ（base_currency を書いた時だけ選択中の通貨を揃える）', async () => {
  const io = fakeIo([webRow({ id: 1 })]);
  const store = fakeStore(1);
  const ops = F.createWebTripOps(io, store);
  deepEqual(await ops.editTrip(1, { name: 'renamed' }), { ok: true });
  equal(io.persists.length, 1);
  equal(io.rows[0].name, 'renamed');
  equal(io.rows[0].updated_at, NOW);
  deepEqual(store.applied.at(-1), io.rows[0]);
  deepEqual(store.currencies, []);
  deepEqual(await ops.editTrip(1, { base_currency: 'KRW' }), { ok: true });
  equal(io.persists.length, 2);
  deepEqual(store.currencies, ['KRW']);
});

test('Web editTrip：自動の旅行への base_currency・manual_rate は保存せずに拒否。store は読み直した行へ揃え（書こうとした値を入れない）、選択中の通貨は変えない', async () => {
  const io = fakeIo([webAuto(1), webRow({ id: 2 })]);
  const before = JSON.stringify(io.rows);
  const store = fakeStore(1);
  const ops = F.createWebTripOps(io, store);
  for (const fields of [{ base_currency: 'KRW' }, { manual_rate: 5 }, { name: 'x', manual_rate: 5 }]) {
    deepEqual(await ops.editTrip(1, fields), { ok: false, reason: 'auto_trip_rate_locked' });
  }
  equal(io.persists.length, 0, '拒否では保存しない');
  equal(JSON.stringify(io.rows), before);
  equal(store.applied.length, 3, '拒否でも store を読み直す');
  for (const a of store.applied) deepEqual(a, io.rows[0], '入る行は保存されている行');
  deepEqual(store.currencies, []);
});

test('Web editTrip：行が無ければ not_found（列が空でも。DB と同じ）・列が空で行があれば何も書かない成功（保存も updated_at の更新もしない）・許可リストに無い列は投げる', async () => {
  const io = fakeIo([webRow({ id: 1 })]);
  const store = fakeStore(1);
  const ops = F.createWebTripOps(io, store);
  deepEqual(await ops.editTrip(99, { name: 'x' }), { ok: false, reason: 'not_found' });
  deepEqual(await ops.editTrip(99, {}), { ok: false, reason: 'not_found' });
  deepEqual(await ops.editTrip(1, {}), { ok: true });
  equal(io.persists.length, 0);
  equal(io.rows[0].updated_at, '2026-12-01 00:00:00');
  await rejects(() => ops.editTrip(1, { target_currency: 'USD' }), /not updatable/);
  equal(io.persists.length, 0);
});

test('Web editTrip：保存してから store へ入れる間に別の旅行へ切り替わったら、書いた旅行を store へ戻さない', async () => {
  const store = fakeStore(1);
  const io = fakeIo([webRow({ id: 1 }), webRow({ id: 2 })], { onLoad: (n) => { if (n === 2) store.active = 2; } });
  deepEqual(await F.createWebTripOps(io, store).editTrip(1, { name: 'n', base_currency: 'KRW' }), { ok: true });
  equal(io.persists.length, 1);
  deepEqual([store.applied, store.currencies, store.active], [[], [], 2]);
});

test('Web C2：書いたら1回保存して store へ。書けなかった理由を not_found・has_records・invalid_auto_rate に分け、保存しない。記録を読めなければ変えない', async () => {
  const io = fakeIo([webRow({ id: 1 }), webAuto(2)], { history: '[]' });
  const store = fakeStore(1);
  const ops = F.createWebTripOps(io, store);
  deepEqual(await ops.changeTripHomeCurrency(1, { ...C2('EUR', 0.9, 10), autoRate: null }), { changed: true });
  equal(io.persists.length, 1);
  equal(io.rows[0].target_currency, 'EUR');
  deepEqual(store.applied.at(-1), io.rows[0]);
  deepEqual(store.currencies, []);
  deepEqual(await ops.changeTripHomeCurrency(99, C2('EUR', 1)), { changed: false, reason: 'not_found' });
  // 記録がある・記録を読めない
  const withHistory = fakeIo([webRow({ id: 1 })], { history: JSON.stringify([{ trip_id: 1 }]) });
  deepEqual(await F.createWebTripOps(withHistory, fakeStore(1)).changeTripHomeCurrency(1, C2('EUR', 1)), { changed: false, reason: 'has_records' });
  const broken = fakeIo([webRow({ id: 1 })], { history: '{broken' });
  deepEqual(await F.createWebTripOps(broken, fakeStore(1)).changeTripHomeCurrency(1, C2('EUR', 1)), { changed: false, reason: 'has_records' });
  const throwing = fakeIo([webRow({ id: 1 })], { history: new Error('quota') });
  deepEqual(await F.createWebTripOps(throwing, fakeStore(1)).changeTripHomeCurrency(1, C2('EUR', 1)), { changed: false, reason: 'has_records' });
  for (const x of [withHistory, broken, throwing]) equal(x.persists.length, 0);
  // 自動で続ける時の値の L が、旅行の今の L と違う（plan を通った後で行が変わった競合は、純粋な関数で再現する）
  const trips = [webAuto(3)];
  const res = A.changeTripHomeInRowsV8(trips, [], 3, { target_currency: 'EUR', manual_rate: 0, budget_jpy: 1 }, val('KRW', 'EUR', 0.001), NOW);
  deepEqual([res.changed, res.reason], [false, 'invalid_auto_rate']);
  deepEqual(res.trips, trips);
  const res2 = A.changeTripHomeInRowsV8(trips, [{ trip_id: 3 }], 3, { target_currency: 'EUR', manual_rate: 0, budget_jpy: 1 }, val('KRW', 'EUR', 0.001), NOW);
  deepEqual([res2.changed, res2.reason], [false, 'has_records'], '記録があれば has_records が先');
  const res3 = A.changeTripHomeInRowsV8(trips, null, 3, { target_currency: 'EUR', manual_rate: 0, budget_jpy: 1 }, val('KRW', 'EUR', 0.001), NOW);
  deepEqual([res3.changed, res3.reason], [false, 'has_records'], '記録を読めなかった時（null）は、記録があるかもしれないので has_records が先');
  deepEqual(res3.trips, trips);
  equal(A.changeTripHomeInRowsV8(trips, [], 9, { target_currency: 'EUR', manual_rate: 0, budget_jpy: 1 }, null, NOW).reason, 'not_found');
});

test('Web C2：保存してから store へ入れる間に別の旅行へ切り替わったら、store へ戻さない', async () => {
  const store = fakeStore(1);
  const io = fakeIo([webRow({ id: 1 }), webRow({ id: 2 })], { history: '[]', onLoad: (n) => { if (n === 2) store.active = 2; } });
  deepEqual(await F.createWebTripOps(io, store).changeTripHomeCurrency(1, C2('EUR', 0.9)), { changed: true });
  deepEqual([store.applied, store.active], [[], 2]);
});

/* ───────────── C2 が書かなかった理由（純粋な関数・DB の読み取り） ───────────── */

test('homeChangeFailureReason・diagnoseHomeChangeFailure：行が無い→not_found・記録がある→has_records・自動の値の L が行の L と違う→invalid_auto_rate（優先はこの順）', async () => {
  const R = A.homeChangeFailureReason;
  equal(R(null, true, 'USD'), 'not_found');
  equal(R({ base_currency: 'USD' }, true, 'KRW'), 'has_records');
  equal(R({ base_currency: 'USD' }, false, 'KRW'), 'invalid_auto_rate');
  equal(R({ base_currency: 'USD' }, false, 'USD'), 'has_records', '説明できない 0 件（読む間に記録が消えた）は has_records');
  equal(R({ base_currency: 'USD' }, false, null), 'has_records', '手動・国内は L の食い違いを理由にしない');
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  equal(await T.diagnoseHomeChangeFailure(db, 99999, 'USD'), 'not_found');
  equal(await T.diagnoseHomeChangeFailure(db, id, 'KRW'), 'invalid_auto_rate');
  equal(await T.diagnoseHomeChangeFailure(db, id, null), 'has_records');
  await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 1, rate_used: 1, trip_id: id });
  equal(await T.diagnoseHomeChangeFailure(db, id, 'KRW'), 'has_records');
  // 読み取りだけ：行・記録は変わらない
  const before = await row(db, id);
  await T.diagnoseHomeChangeFailure(db, id, 'KRW');
  deepEqual(await row(db, id), before);
});
