/**
 * 旅行の色を持つ保存の側（`design/app-colors-design-2026-12.md` §3）：起動の割り当て・`setTripColor`・旅行を作る 2 経路（native と Web）・
 * Web の読み込みの補い・`db-provider.native.tsx` の呼び出し。本物の `migrateDatabase` と node:sqlite の上で実行する。
 */
import { deepEqual, equal, ok, rejects, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const S = await import('../schema.ts');
const T = await import('./trips.ts');
const C = await import('./trip-color.ts');
const A = await import('./trip-auto-rate.ts');
const F = await import('./trip-write-flow.ts');
const TC = await import('./trips-core.ts');
const Colors = await import('../../config/trip-colors.ts');
const ts = (await import('typescript')).default;

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** .ts／.tsx を 1 本読み、import を `modules` で解決して実行する */
function loadModule(rel, modules) {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', js)(
    (name) => {
      if (!(name in modules)) throw new Error(`${rel}: stub が無い import: ${name}`);
      return modules[name];
    },
    module,
    module.exports,
  );
  return module.exports;
}

async function v8Db() {
  const db = openExpoSqliteCompat(':memory:');
  await S.migrateDatabase(db, { allowV8: true });
  return db;
}
async function v7Db() {
  const db = openExpoSqliteCompat(':memory:');
  await S.migrateDatabase(db);
  return db;
}
function recordWrites(db) {
  const log = { statements: [], transactions: 0 };
  const run = db.runAsync.bind(db);
  db.runAsync = (sql, ...rest) => {
    log.statements.push(String(sql));
    return run(sql, ...rest);
  };
  const tx = db.withTransactionAsync.bind(db);
  db.withTransactionAsync = (fn) => {
    log.transactions += 1;
    return tx(fn);
  };
  return log;
}
async function addTrip(db, { created = '2026-01-01 00:00:00', archived = null, color = null, name = 't' } = {}) {
  const r = await db.runAsync(
    "INSERT INTO trips (name, budget_jpy, base_currency, target_currency, manual_rate, created_at, updated_at, archived_at) VALUES (?, 1000.5, 'USD', 'JPY', 150.123456789, ?, '2020-01-01 00:00:00', ?)",
    name, created, archived,
  );
  if (color !== null) await db.runAsync('UPDATE trips SET color = ? WHERE id = ?', color, r.lastInsertRowId);
  return r.lastInsertRowId;
}
const colors = async (db) => (await db.getAllAsync('SELECT color FROM trips ORDER BY id')).map((r) => r.color);
/** `color` 以外の全部の列の値・保存型・quote */
async function others(db, extra = []) {
  const cols = (await db.getAllAsync('PRAGMA table_info(trips)')).map((c) => c.name).filter((c) => c !== 'color' && !extra.includes(c));
  return db.getAllAsync(`SELECT ${cols.map((c) => `quote("${c}") AS "${c}", typeof("${c}") AS "t:${c}"`).join(', ')} FROM trips ORDER BY id`);
}

/* ───────────── 起動の割り当て ───────────── */

test('割り当て：作った順（created_at → id。終了した旅行も数える）に 6 色。7 件目は 1 色目へ戻る。updated_at とほかの列は同じ', async () => {
  const db = await v8Db();
  // id の順と作った順を変える：id 1 が最後に作った旅行
  await addTrip(db, { created: '2026-09-01 00:00:00' }); // 順位 6
  await addTrip(db, { created: '2026-01-01 00:00:00', archived: '2026-01-09 00:00:00' }); // 0
  await addTrip(db, { created: '2026-02-01 00:00:00' }); // 1（同じ秒の 1 件目）
  await addTrip(db, { created: '2026-02-01 00:00:00' }); // 2（同じ秒の 2 件目）
  await addTrip(db, { created: '2026-03-01 00:00:00', archived: '2026-03-09 00:00:00' }); // 3
  await addTrip(db, { created: '2026-04-01 00:00:00' }); // 4
  await addTrip(db, { created: '2026-05-01 00:00:00' }); // 5
  const before = await others(db);
  await C.assignMissingTripColors(db);
  deepEqual(await colors(db), ['sea', 'sea', 'sunset', 'forest', 'sakura', 'night', 'sand']);
  deepEqual(await others(db), before, 'color 以外は 1 バイトも変わらない');
});

test('割り当て：NULL の行だけに書く。すでに色がある行・知らない値（後の版の色）はそのまま（順位には数える）。transaction は開かず、2 回目は書く文 0', async () => {
  const db = await v8Db();
  await addTrip(db, { color: 'sand' });
  await addTrip(db);
  await addTrip(db, { color: 'red' });
  await addTrip(db, { color: '' });
  await addTrip(db, { color: 'sea' });
  const before = await others(db);
  const first = recordWrites(db);
  await C.assignMissingTripColors(db);
  equal(first.statements.length, 1, '1 文の UPDATE');
  equal(first.transactions, 0);
  deepEqual(await colors(db), ['sand', 'sunset', 'red', '', 'sea']);
  deepEqual(await others(db), before);
  const log = recordWrites(db);
  await C.assignMissingTripColors(db);
  deepEqual(log, { statements: [], transactions: 0 });
});

test('割り当て：created_at が NULL・空の行があっても落ちない（先に作った扱い）', async () => {
  const db = openExpoSqliteCompat(':memory:');
  await db.execAsync('CREATE TABLE trips (id INTEGER PRIMARY KEY, created_at TEXT, color TEXT)');
  await db.execAsync("INSERT INTO trips (id, created_at) VALUES (1, '2026-01-01 00:00:00'), (2, NULL), (3, '')");
  await C.assignMissingTripColors(db);
  deepEqual(await colors(db), ['forest', 'sea', 'sunset']);
  // NULL と空は同じ扱いで id の順（NULL を先にはしない）
  await db.execAsync("DELETE FROM trips; INSERT INTO trips (id, created_at) VALUES (1, ''), (2, NULL)");
  await C.assignMissingTripColors(db);
  deepEqual(await colors(db), ['sea', 'sunset']);
});

test('割り当て：1 文の UPDATE の結果は、行を作った順に読んで JS で順位を数える形と同じ（無作為の 2000 組。NULL・空・同じ秒・終了した旅行・id の逆順）', async () => {
  let seed = 12345;
  const rand = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const pool = [null, '', '2026-01-01 00:00:00', '2026-01-01 00:00:01', '2026-02-01 00:00:00', '2025-12-31 23:59:59'];
  const db = openExpoSqliteCompat(':memory:');
  await db.execAsync('CREATE TABLE trips (id INTEGER PRIMARY KEY, created_at TEXT, archived_at TEXT, color TEXT)');
  let compared = 0;
  for (let round = 0; round < 2000; round++) {
    await db.execAsync('DELETE FROM trips');
    const size = 1 + rand(20);
    const ids = Array.from({ length: size }, (_, i) => i + 1);
    if (rand(2) === 0) ids.reverse();
    // 0：NULL と空が混ざる。1・2：どちらかが無い組（前の版〈`ORDER BY created_at, id` の順に JS で数える〉とも同じになる）
    const mode = rand(3);
    const values = mode === 0 ? pool : pool.filter((v) => v !== (mode === 1 ? null : ''));
    for (const id of ids) {
      const color = rand(3) === 0 ? ['sea', 'sand', 'red'][rand(3)] : null;
      await db.runAsync('INSERT INTO trips VALUES (?, ?, ?, ?)', id, values[rand(values.length)], rand(3) === 0 ? '2026-03-01 00:00:00' : null, color);
    }
    const rows = await db.getAllAsync('SELECT id, created_at, color FROM trips ORDER BY id');
    const expected = C.fillTripColors(rows).map((r) => r.color);
    if (mode !== 0) {
      const ordered = await db.getAllAsync('SELECT id, color FROM trips ORDER BY created_at, id');
      const byId = new Map(ordered.map((r, order) => [r.id, r.color ?? Colors.tripColorAt(order)]));
      deepEqual(rows.map((r) => byId.get(r.id)), expected, `round ${round}: 前の版と違う`);
      compared++;
    }
    await C.assignMissingTripColors(db);
    deepEqual(await colors(db), expected, `round ${round}`);
  }
  ok(compared > 1000, `前の版と比べた組 ${compared}`);
});

test('割り当て：書き込みが失敗したら 1 行も変わらない。起動の入口は投げず、次の起動で割り当たる', async () => {
  const db = await v8Db();
  await addTrip(db);
  await addTrip(db);
  const run = db.runAsync.bind(db);
  failColorWrite(db);
  await rejects(() => C.assignMissingTripColors(db), /disk I\/O/);
  deepEqual(await colors(db), [null, null]);
  const warn = console.warn;
  const warned = [];
  console.warn = (...a) => warned.push(a);
  try {
    await C.assignTripColorsOnStartup(db);
  } finally {
    console.warn = warn;
  }
  equal(warned.length, 1);
  deepEqual(await colors(db), [null, null]);
  db.runAsync = run;
  await C.assignTripColorsOnStartup(db);
  deepEqual(await colors(db), ['sea', 'sunset']);
});

/* ───────────── 版 7・setTripColor ───────────── */

test('版 7 の DB：割り当ては何も書かない・setTripColor と writeNewTripColor は false。後で版 8 になれば同じ接続で書ける', async () => {
  const db = await v7Db();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 0, base_currency: 'USD', manual_rate: 1 });
  equal(await C.hasTripColorColumn(db), false);
  const before = await db.getAllAsync('SELECT * FROM trips');
  const log = recordWrites(db);
  await C.assignMissingTripColors(db);
  equal(await C.setTripColor(db, id, 'sea'), false);
  equal(await C.writeNewTripColor(db, id), false);
  deepEqual(log, { statements: [], transactions: 0 });
  deepEqual(await db.getAllAsync('SELECT * FROM trips'), before);
  await S.migrateDatabase(db, { allowV8: true });
  equal(await C.setTripColor(db, id, 'sea'), true, '「無い」は覚えない');
});

test('版 8 の 13 列（color だけ無い）は「列が無い」。為替の列の有無（hasTripV8Columns）とは別に確かめる', async () => {
  const db = await v7Db();
  for (const sql of S.V8_COLUMNS.slice(0, 13)) await db.execAsync(sql);
  equal(await A.hasTripV8Columns(db), true);
  equal(await C.hasTripColorColumn(db), false);
});

test('setTripColor：書くのは color と updated_at だけ。知らない id は投げて何も書かない（版 7 でも）。旅行が無ければ false', async () => {
  const db = await v8Db();
  const id = await addTrip(db);
  await addTrip(db);
  const before = await others(db, ['updated_at']);
  equal(await C.setTripColor(db, id, 'night'), true);
  deepEqual(await colors(db), ['night', null]);
  deepEqual(await others(db, ['updated_at']), before);
  const rows = await db.getAllAsync('SELECT updated_at FROM trips ORDER BY id');
  ok(rows[0].updated_at > '2026-01-01', 'updated_at が今になる');
  equal(rows[1].updated_at, '2020-01-01 00:00:00');
  const log = recordWrites(db);
  await rejects(() => C.setTripColor(db, id, 'red'), /unknown trip color/);
  await rejects(async () => C.setTripColor(await v7Db(), id, 'red'), /unknown trip color/);
  equal(log.statements.length, 0);
  equal(await C.setTripColor(db, 999, 'sea'), false);
});

test('updateTrip は color を受け付けない（書くのは trip-color.ts だけ）・insertTrip は color を書かない', async () => {
  const db = await v8Db();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 0, base_currency: 'USD', manual_rate: 1, color: 'sea' });
  deepEqual(await colors(db), [null]);
  await rejects(() => T.updateTrip(db, id, { color: 'sea' }), /not updatable/);
  ok(!TC.UPDATABLE_TRIP_COLUMNS.includes('color'));
});

/* ───────────── 旅行を作る（native） ───────────── */

function storeStubs() {
  const state = { activeTrip: null, currency: null };
  const trip = { activeTrip: null, setActiveTrip: (t) => { state.activeTrip = t; } };
  const useTripStore = Object.assign(() => ({ activeTrip: state.activeTrip, setActiveTrip: trip.setActiveTrip }), {
    getState: () => ({ activeTrip: state.activeTrip, setActiveTrip: trip.setActiveTrip }),
  });
  const useSettingsStore = { getState: () => ({ setSelectedCurrency: (c) => { state.currency = c; } }) };
  return { state, useTripStore, useSettingsStore };
}

async function hookModules(stores) {
  return {
    react: { useCallback: (f) => f, useEffect: () => {} },
    '@/config/limits': await import('../../config/limits.ts'),
    '@/config/trip-colors': Colors,
    '@/config/trip-cover': await import('../../config/trip-cover.ts'),
    '@/db/queries/trips': T,
    '@/db/queries/trip-color': C,
    '@/db/queries/trip-auto-rate': A,
    '@/db/queries/trip-write-flow': F,
    '@/db/queries/trips-core': TC,
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/lib/proplus/notification-signal': { requestNotificationSync: () => {} },
    '@/lib/hard-delete/active-after-removal-core': await import('../../lib/hard-delete/active-after-removal-core.ts'),
    '@/stores/settings-store': { useSettingsStore: stores.useSettingsStore },
    '@/stores/trip-store': { useTripStore: stores.useTripStore },
    '@/utils/trip-recording-core': await import('../../utils/trip-recording-core.ts'),
  };
}
async function nativeHook(db) {
  const stores = storeStubs();
  const { useTrips: openTrips } = loadModule('../../hooks/use-trips.native.ts', {
    ...(await hookModules(stores)),
    'expo-sqlite': { useSQLiteContext: () => db },
  });
  return { api: openTrips(), state: stores.state };
}
const MONEY = ['base_currency', 'target_currency', 'manual_rate', 'budget_jpy', 'rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at'];
const pick = (row, keys) => Object.fromEntries(keys.map((k) => [k, row[k]]));
const AUTO = { rate: 150.5, local: 'USD', home: 'JPY', date: '2026-12-02', provider: 'frankfurter', fetchedAt: '2026-12-03T06:10:00.000Z' };

for (const method of ['createTrip', 'endCurrentAndCreateTrip']) {
  test(`native ${method}：指定した色が入り、返す行と store にも出る。省略は作った順の次の色。通貨・レート・予算は今のまま`, async () => {
    const db = await v8Db();
    await addTrip(db, { color: 'forest' });
    const { api, state } = await nativeHook(db);
    const chosen = await api[method]('a', 3000, 'USD', 151.25, 'EUR', null, 'sand');
    equal(chosen.color, 'sand');
    equal(state.activeTrip.color, 'sand');
    deepEqual(pick(chosen, ['base_currency', 'target_currency', 'manual_rate', 'budget_jpy', 'rate_mode']), { base_currency: 'USD', target_currency: 'EUR', manual_rate: 151.25, budget_jpy: 3000, rate_mode: null });
    const omitted = await api[method]('b', 0, 'USD', 1, 'JPY');
    equal(omitted.color, 'sea', 'sand の次（入れたばかりの色の無い行は数えない）');
    const third = await api[method]('c', 0, 'USD', 0, 'JPY', AUTO);
    equal(third.color, 'sunset');
    deepEqual(pick(third, ['manual_rate', 'rate_mode', 'auto_rate']), { manual_rate: 0, rate_mode: 'auto', auto_rate: 150.5 });
    equal(Object.keys(pick(third, MONEY)).length, MONEY.length);
  });

  test(`native ${method}：版 7 の DB では色を書かずに作れる`, async () => {
    const db = await v7Db();
    const { api } = await nativeHook(db);
    const trip = await api[method]('a', 0, 'USD', 1, 'JPY', null, 'sand');
    equal(trip.name, 'a');
    ok(!('color' in trip));
  });

  test(`native ${method}：知らない色は何も書く前に投げる`, async () => {
    const db = await v8Db();
    await addTrip(db, { color: 'sea' });
    const before = await db.getAllAsync('SELECT * FROM trips');
    const { api } = await nativeHook(db);
    await rejects(() => api[method]('a', 0, 'USD', 1, 'JPY', null, 'red'), /unknown trip color/);
    deepEqual(await db.getAllAsync('SELECT * FROM trips'), before);
  });
}

function failColorWrite(db) {
  const run = db.runAsync.bind(db);
  db.runAsync = (sql, ...rest) =>
    String(sql).startsWith('UPDATE trips SET color') ? Promise.reject(new Error('disk I/O error')) : run(sql, ...rest);
}

test('native createTrip：色の書き込みだけが失敗しても旅行は出来て使用中になる（色は次の起動で割り当たる）', async () => {
  const db = await v8Db();
  failColorWrite(db);
  const { api, state } = await nativeHook(db);
  const warn = console.warn;
  console.warn = () => {};
  try {
    const trip = await api.createTrip('a', 0, 'USD', 1, 'JPY', null, 'sand');
    equal(trip.color, null);
    equal(trip.is_active, 1);
    equal(state.activeTrip.id, trip.id);
  } finally {
    console.warn = warn;
  }
});

test('native endCurrentAndCreateTrip：色の書き込みが失敗したら transaction ごと戻る（終了もしない・作りもしない）', async () => {
  const db = await v8Db();
  await addTrip(db, { color: 'sea' });
  await db.runAsync('UPDATE trips SET is_active = 1');
  const before = await db.getAllAsync('SELECT * FROM trips');
  failColorWrite(db);
  const { api, state } = await nativeHook(db);
  await rejects(() => api.endCurrentAndCreateTrip('a', 0, 'USD', 1, 'JPY'), /disk I\/O/);
  deepEqual(await db.getAllAsync('SELECT * FROM trips'), before);
  equal(state.activeTrip, null);
});

test('native の setTripColor：書いて読み直し、使用中の旅行なら store をそろえる。選択中の通貨は触らない', async () => {
  const db = await v8Db();
  const { api, state } = await nativeHook(db);
  const first = await api.createTrip('a', 0, 'USD', 1, 'JPY', null, 'sea');
  state.currency = 'KRW';
  equal(await api.setTripColor(first.id, 'night'), true);
  equal(state.activeTrip.color, 'night');
  equal(state.currency, 'KRW');
  const other = await addTrip(db, { color: 'sea' });
  equal(await api.setTripColor(other, 'sand'), true);
  equal(state.activeTrip.id, first.id);
  equal(await api.setTripColor(999, 'sand'), false);
});

test('native の setTripColor：書けた後の読み直しの失敗は、もう一度だけ読む。続けて読めなくても「書けた」を返す', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const failures of [1, 2]) {
      const db = await v8Db();
      const { api, state } = await nativeHook(db);
      const { id } = await api.createTrip('a', 0, 'USD', 1, 'JPY', null, 'sea');
      const read = db.getFirstAsync.bind(db);
      let left = failures;
      db.getFirstAsync = async (...args) => {
        if (left > 0) { left--; throw new Error('disk I/O error'); }
        return read(...args);
      };
      equal(await api.setTripColor(id, 'night'), true);
      equal(left, 0);
      deepEqual(await colors(db), ['night']);
      equal(state.activeTrip.color, failures === 1 ? 'night' : 'sea');
    }
  } finally {
    console.warn = warn;
  }
});

/* ───────────── Web ───────────── */

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
async function webHook(rows) {
  globalThis.localStorage = fakeStorage(rows ? { 'travelrate:trips': JSON.stringify(rows) } : {});
  const stores = storeStubs();
  const { useTrips: openTrips } = loadModule('../../hooks/use-trips.ts', await hookModules(stores));
  return { api: openTrips(), state: stores.state, stored: () => JSON.parse(globalThis.localStorage.getItem('travelrate:trips')) };
}
const legacy = (id, created, over = {}) => ({ id, name: `t${id}`, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, budget_jpy: 0, is_active: 0, created_at: created, updated_at: created, archived_at: null, ...over });
/** 保存の順は新しい物が先。id は作った順と逆 */
const LEGACY_ROWS = [
  legacy(10, '2026-03-01 00:00:00', { is_active: 1 }),
  legacy(20, '2026-02-01 00:00:00'),
  legacy(30, '2026-01-01 00:00:00', { archived_at: '2026-01-09 00:00:00' }),
];

test('fillTripColors：欠けた行だけを作った順の順位で補う。並びと入力は変えない', () => {
  const rows = [{ id: 2, created_at: '' }, { id: 1, created_at: '', color: null }, { id: 3, color: 'sand' }, { id: 4, created_at: '2026-01-01', color: 'red' }];
  const snapshot = JSON.stringify(rows);
  deepEqual(C.fillTripColors(rows).map((r) => r.color), ['sunset', 'sea', 'sand', 'red'], '知らない値は残す');
  equal(JSON.stringify(rows), snapshot);
});

test('Web：色の無い旧い行は作った順の色で読み、次の保存で残る。往復しても変わらない', async () => {
  const { api, stored } = await webHook(LEGACY_ROWS);
  deepEqual((await api.loadTrips()).map((t) => [t.id, t.color]), [[10, 'forest'], [20, 'sunset']]);
  ok(stored().every((r) => !('color' in r)), '読むだけでは書かない');
  await api.switchTrip(20);
  deepEqual(stored().map((r) => r.color), ['forest', 'sunset', 'sea']);
  await api.switchTrip(10);
  deepEqual(stored().map((r) => r.color), ['forest', 'sunset', 'sea']);
});

for (const method of ['createTrip', 'endCurrentAndCreateTrip']) {
  test(`Web ${method}：指定した色・省略は次の色。保存して読み直しても残る`, async () => {
    const { api, state, stored } = await webHook(null);
    const first = await api[method]('a', 10, 'USD', 150, 'EUR', null, 'sand');
    equal(first.color, 'sand');
    equal(state.activeTrip.color, 'sand');
    const second = await api[method]('b', 0, 'USD', 1, 'JPY');
    equal(second.color, 'sea');
    deepEqual(stored().map((r) => r.color), ['sea', 'sand']);
    deepEqual(pick(stored()[1], ['base_currency', 'target_currency', 'manual_rate', 'budget_jpy']), { base_currency: 'USD', target_currency: 'EUR', manual_rate: 150, budget_jpy: 10 });
    deepEqual((await api.loadTrips()).map((t) => t.color).sort(), method === 'createTrip' ? ['sand', 'sea'] : ['sea']);
    const before = stored();
    await rejects(() => api[method]('c', 0, 'USD', 1, 'JPY', null, 'red'), /unknown trip color/);
    deepEqual(stored(), before);
  });
}

test('Web の setTripColor：書いて残り、使用中なら store もそろう。旅行が無ければ false・知らない色は投げる', async () => {
  const { api, state, stored } = await webHook(LEGACY_ROWS);
  state.activeTrip = { id: 10 };
  equal(await api.setTripColor(10, 'night'), true);
  equal(stored().find((r) => r.id === 10).color, 'night');
  equal(state.activeTrip.color, 'night');
  equal(state.currency, null);
  const before = stored();
  equal(await api.setTripColor(999, 'sea'), false);
  await rejects(() => api.setTripColor(10, 'red'), /unknown trip color/);
  deepEqual(stored(), before);
  throws(() => C.setTripColorInRows(before, 10, 'red', 'x'), /unknown trip color/);
});

test('Web のほかの読み方も同じ色を返す（使用中の旅行の読み取り・横断の一覧・旅行ハブ・完全削除の後の付け替え）', async () => {
  const expected = [[10, 'forest'], [20, 'sunset'], [30, 'sea']];
  globalThis.localStorage = fakeStorage({ 'travelrate:trips': JSON.stringify(LEGACY_ROWS) });
  const reader = loadModule('../../hooks/use-active-trip-reader.ts', {
    react: { useCallback: (f) => f },
    '@/config/trip-cover': await import('../../config/trip-cover.ts'),
    '@/db/queries/trip-color': C,
    '@/lib/proplus/active-trip-boot-core': await import('../../lib/proplus/active-trip-boot-core.ts'),
  });
  deepEqual((await reader.useActiveTripReader().readActiveTrips()).map((t) => [t.id, t.color]), expected.slice(0, 2), '終了した旅行も順位に数える');
  const cover = { cover_photo: 'blob:cover', cover_x: 0.2, cover_y: 0.8, cover_scale: 1.5 };
  globalThis.localStorage.setItem('travelrate:trips', JSON.stringify(LEGACY_ROWS.map((r) => (r.id === 10 ? { ...r, ...cover } : r))));
  const read10 = (await reader.useActiveTripReader().readActiveTrips())[0];
  deepEqual(Object.fromEntries(Object.keys(cover).map((k) => [k, read10[k]])), cover, '表紙の欄も落とさない');

  // 3 本とも、本文の呼び出しが「全部の行 → 補う → 絞る」の順（終了した旅行を除いた後で補わない）
  const all = read('../../hooks/use-all-history.web.ts');
  ok(all.includes('return fillTripColors((JSON.parse(raw) as Partial<TripRow>[]).map((t) => ({'));
  ok(all.includes('color: t.color ?? null,'));
  const hub = read('../../hooks/use-trip-hub.ts');
  ok(hub.includes('fillTripColors(storedRows(TRIPS_KEY)).filter((r) => r.id === id)'));
  ok(hub.includes('color: t.color ?? null,'));
  const del = read('../../lib/hard-delete/trip-delete.ts');
  ok(del.includes('fillTripColors(readRows(TRIPS_KEY)).filter(isLive).map(toTrip)'));
  ok(del.includes('fillTripColors(readRows(TRIPS_KEY)).find((t) => t.id === trip.id)'));
  ok(del.includes('writeRows(TRIPS_KEY, fillTripColors(rows).filter((t) => t.id !== tripId))'), '消す前の順位で補って残す');
  ok(read('../../lib/hard-delete/all-delete.ts').includes('fillTripColors(readRows(TRIPS_KEY)).filter((t) => !within(t, ceiling.maxTripId))'));
  ok(read('../../hooks/use-fx-deps.ts').includes('fillTripColors(parsed.filter('));
});

/* ───────────── db-provider.native.tsx ───────────── */

async function onInitOf() {
  const jsx = (type, props) => ({ type, props });
  const { DbProvider } = loadModule('../../components/db-provider.native.tsx', {
    'expo-constants': { default: { expoConfig: { extra: { appVariant: 'dev-isolated' } } }, __esModule: true },
    expo: { requireOptionalNativeModule: () => ({ manifest: { ios: { bundleIdentifier: 'com.estep.travelratecamera.dev' } } }) },
    'expo-sqlite': { SQLiteProvider: 'SQLiteProvider' },
    'react-native': { Platform: { OS: 'ios' } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/db/queries/trip-color': C,
    '@/db/schema': S,
    '@/db/v8-guard-core': await import('../v8-guard-core.ts'),
  });
  return DbProvider({ children: null }).props.onInit;
}

test('起動（onInit）：移行の後に割り当てる。割り当てが失敗しても起動は止まらない', async () => {
  const onInit = await onInitOf();
  const ok1 = await v7Db();
  await T.insertTrip(ok1, { name: 'a', budget_jpy: 0, base_currency: 'USD', manual_rate: 1 });
  await onInit(ok1);
  deepEqual(await colors(ok1), ['sea']);

  const bad = await v7Db();
  await T.insertTrip(bad, { name: 'a', budget_jpy: 0, base_currency: 'USD', manual_rate: 1 });
  failColorWrite(bad);
  const warn = console.warn;
  const warned = [];
  console.warn = (...a) => warned.push(a[0]);
  try {
    await onInit(bad);
  } finally {
    console.warn = warn;
  }
  deepEqual(warned, ['[trip color assign]']);
  deepEqual(await colors(bad), [null]);
});
