/**
 * W-04：SQLite v8（為替の自動取得の列11個）の移行のテスト。設計書 `design/world-data-architecture-2026-12.md` §7-1（列の表＝正本）・
 * §7-4・§7-5・§7-6（M-1〜M-6・M-8）・§7-7・§1-3（INV-03・INV-04）。
 *
 * 本物の `migrateDatabase`（src/db/schema.ts）を、古い版の DB（このファイルの中に**手書きした** v2・v3・v7 の定義。
 * `schema.ts` の定数を借りない）へ node:sqlite の上で掛ける（`openExpoSqliteCompat`）。
 *
 * ここで確かめること：
 *  M-1  v7 → v8：既存の全部の列の値が全行で同じ（保存型つき・REAL は誤差なし）・新しい11列は全行 NULL・INV-03
 *  M-2  v2・v3 → v8（と、何も無い DB → v8 が v7 の手書き＋v8 と同じ形になること）
 *  M-3  v8 → v8 は何も実行しない／新しい版（9 以上）は今までどおり何も実行しない
 *  M-4  途中の失敗（11か所＋版の更新で投げる）→ 戻る・版は 7・列は1つも無い → 包みを外して再実行は成功
 *  M-5  一部の列が既にある v7（11列の全部の部分集合 2048 通り）→ 成功・版 8・既にあった列の値が同じ・冪等
 *  M-6  静的：UPDATE・DELETE・DROP・RENAME・NOT NULL・DEFAULT・CHECK・REFERENCES を含まない
 *  M-8  列の一覧の固定：§7-1 の表の11列・`V8_COLUMNS`・`PRAGMA table_info` が名前・型・順で1対1、notnull = 0・dflt_value = NULL
 *  COMPAT（§7-5 の1・§7-7 の前提）：v8 の DB を、今の branch の（v7 の）コードの SQL が読み書きしても壊れず、v8 の列を変えない
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const S = await import('./schema.ts');
const T = await import('./queries/trips.ts');
const H = await import('./queries/history.ts');
const R = await import('./queries/rates.ts');

const { migrateToV8, V8_COLUMNS } = S;
// HX-1-GUARD: このファイルは v8 の移行そのものを確かめる＝守りを開けて流す（守りが閉じている時の挙動は schema-migration-v8-guard.test.mjs）
const migrateDatabase = (db) => S.migrateDatabase(db, { allowV8: true });

/* ───────────── 設計書 §7-1 の表（列の正本。ここへ手で写した） ───────────── */

const EXPECTED_V8 = [
  // [表, 列, 型]（#1〜#11 の順）
  ['trips', 'rate_mode', 'TEXT'],
  ['trips', 'auto_rate', 'REAL'],
  ['trips', 'auto_rate_local', 'TEXT'],
  ['trips', 'auto_rate_home', 'TEXT'],
  ['trips', 'auto_rate_date', 'TEXT'],
  ['trips', 'auto_rate_provider', 'TEXT'],
  ['trips', 'auto_rate_fetched_at', 'TEXT'],
  ['conversion_history', 'rate_source', 'TEXT'],
  ['conversion_history', 'rate_date', 'TEXT'],
  ['conversion_history', 'rate_provider', 'TEXT'],
  ['conversion_history', 'rate_fetched_at', 'TEXT'],
];
const V8_TRIP_KEYS = EXPECTED_V8.filter((c) => c[0] === 'trips').map((c) => c[1]);
const V8_HISTORY_KEYS = EXPECTED_V8.filter((c) => c[0] === 'conversion_history').map((c) => c[1]);
const V8_KEYS = new Set(EXPECTED_V8.map((c) => c[1]));
const TABLES = ['exchange_rates', 'conversion_history', 'trips'];

/* ───────────── 古い版の DB（手書き。schema.ts の定数を借りない） ───────────── */

const V1_TABLES = `
  CREATE TABLE exchange_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    currency TEXT NOT NULL UNIQUE,
    rate REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE conversion_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    currency TEXT NOT NULL,
    foreign_amount REAL NOT NULL,
    jpy_amount REAL NOT NULL,
    rate_used REAL NOT NULL,
    trip_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;
const V2_TRIPS = `
  CREATE TABLE trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    budget_jpy REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    archived_at TEXT
  );
`;
const V3_TRIPS = `
  CREATE TABLE trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    base_currency TEXT NOT NULL DEFAULT 'USD',
    target_currency TEXT NOT NULL DEFAULT 'JPY',
    manual_rate REAL NOT NULL DEFAULT 0,
    budget_jpy REAL NOT NULL DEFAULT 0,
    started_at TEXT,
    ended_at TEXT,
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    archived_at TEXT
  );
`;
const V3_HISTORY_ALTERS = [
  'ALTER TABLE conversion_history ADD COLUMN is_purchased INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE conversion_history ADD COLUMN purchased_at TEXT',
  'ALTER TABLE conversion_history ADD COLUMN updated_at TEXT',
];
const V4_TO_V7_ALTERS = [
  'ALTER TABLE conversion_history ADD COLUMN memo TEXT',
  'ALTER TABLE conversion_history ADD COLUMN image_uri TEXT',
  'ALTER TABLE conversion_history ADD COLUMN entry_date TEXT',
  'ALTER TABLE conversion_history ADD COLUMN category TEXT',
];

async function buildV2(db) {
  await db.execAsync(V1_TABLES + V2_TRIPS);
  await db.execAsync('PRAGMA user_version = 2');
}
async function buildV3(db) {
  await db.execAsync(V1_TABLES + V3_TRIPS);
  for (const sql of V3_HISTORY_ALTERS) await db.execAsync(sql);
  await db.execAsync('PRAGMA user_version = 3');
}
async function buildV7(db) {
  await db.execAsync(V1_TABLES + V3_TRIPS);
  for (const sql of [...V3_HISTORY_ALTERS, ...V4_TO_V7_ALTERS]) await db.execAsync(sql);
  await db.execAsync('PRAGMA user_version = 7');
}

const TRIP_COLS = 'id, name, base_currency, target_currency, manual_rate, budget_jpy, started_at, ended_at, is_active, created_at, updated_at, archived_at';
const HIST_COLS =
  'id, currency, foreign_amount, jpy_amount, rate_used, trip_id, created_at, is_purchased, purchased_at, updated_at, memo, image_uri, entry_date, category';

/** v7 の DB に、手動・国内・円以外の基準通貨・読めない通貨・アーカイブ済みの旅行と、全列に値のある記録を入れる（生の INSERT） */
async function seedV7(db) {
  const trips = [
    [1, '東京 trip', 'USD', 'JPY', 150.123456789, 100000.5, '2026-01-01', '2026-01-10', 1, '2026-01-01 00:00:00', '2026-01-02 00:00:00', null],
    [2, '国内', 'JPY', 'JPY', 0, 50000, null, null, 0, '2026-01-05 00:00:00', '2026-01-05 00:00:00', null],
    [3, 'EU', 'USD', 'EUR', 0.9234567891234567, 200, '2026-03-01', null, 0, '2026-03-01 09:00:00', '2026-03-02 09:00:00', null],
    [4, 'archived', 'KRW', 'JPY', 0.11, 0, null, null, 0, '2026-02-01 00:00:00', '2026-02-03 00:00:00', '2026-02-09 00:00:00'],
    [5, 'odd', 'EUR', 'XYZ', 123456789.12345679, 0.1 + 0.2, null, null, 0, '2026-04-01 00:00:00', '2026-04-01 00:00:00', null],
  ];
  for (const t of trips) {
    await db.runAsync(`INSERT INTO trips (${TRIP_COLS}) VALUES (${t.map(() => '?').join(', ')})`, ...t);
  }
  const hist = [
    [1, 'USD', 12.5, 1876.5, 150.12, 1, '2026-01-02 10:00:00', 0, null, null, null, null, null, null],
    [2, 'EUR', 1234.5678, 185185.18518518518, 150.0000000001, 1, '2026-01-03 10:00:00', 1, '2026-01-04 08:00:00', '2026-01-04 08:00:00', 'メモ（日本語）', 'file:///photos/a.jpg', '2026-01-03', 'food'],
    [3, 'KRW', 100, 11, 0.11, null, '2026-02-03 10:00:00', 0, null, '2026-02-04 00:00:00', '', null, null, null],
    [4, 'USD', 5, 750, 150, 999, '2026-03-05 10:00:00', 1, '2026-03-05 10:00:00', null, null, 'file:///photos/b.jpg', null, 'souvenir'],
    [5, 'EUR', 0.1 + 0.2, 0.30000000000000004 * 162.5, 162.5, 3, '2026-03-06 10:00:00', 0, null, null, 'x', null, '2026-03-06', null],
    [6, 'USD', 9007199254740991, 1e-7, 1e9, 5, '2026-04-02 10:00:00', 0, null, null, null, null, null, 'other'],
  ];
  for (const h of hist) {
    await db.runAsync(`INSERT INTO conversion_history (${HIST_COLS}) VALUES (${h.map(() => '?').join(', ')})`, ...h);
  }
  await db.runAsync("INSERT INTO exchange_rates (currency, rate, updated_at) VALUES ('USD', 150.5, '2026-01-01 00:00:00')");
  await db.runAsync("INSERT INTO exchange_rates (currency, rate, updated_at) VALUES ('EUR', 162.25, '2026-01-01 00:00:00')");
}

/** 小さい種（部分集合の 2048 通りの繰り返し用） */
async function seedV7Small(db) {
  await db.runAsync(`INSERT INTO trips (${TRIP_COLS}) VALUES (1, 't1', 'USD', 'EUR', 0.5, 10, NULL, NULL, 1, '2026-01-01 00:00:00', '2026-01-01 00:00:00', NULL)`);
  await db.runAsync(`INSERT INTO trips (${TRIP_COLS}) VALUES (2, 't2', 'JPY', 'JPY', 0, 0, NULL, NULL, 0, '2026-01-02 00:00:00', '2026-01-02 00:00:00', NULL)`);
  await db.runAsync(`INSERT INTO conversion_history (${HIST_COLS}) VALUES (1, 'USD', 1.5, 225, 150, 1, '2026-01-02 00:00:00', 0, NULL, NULL, 'm', NULL, NULL, 'food')`);
  await db.runAsync(`INSERT INTO conversion_history (${HIST_COLS}) VALUES (2, 'EUR', 2.5, 400, 160, NULL, '2026-01-03 00:00:00', 1, '2026-01-03 00:00:00', NULL, NULL, NULL, NULL, NULL)`);
}

/* ───────────── 観測の道具 ───────────── */

const newDb = () => openExpoSqliteCompat(':memory:');
const versionOf = async (db) => (await db.getFirstAsync('PRAGMA user_version')).user_version;
const infoOf = (db, table) => db.getAllAsync(`PRAGMA table_info(${table})`);

/** 全表の全列の値と保存型（typeof）・sqlite_sequence・sqlite_master（表・索引の名前）を取る */
async function snapshot(db) {
  const out = {};
  for (const t of TABLES) {
    const cols = (await infoOf(db, t)).map((c) => c.name);
    const sel = cols.map((c) => `"${c}" AS "${c}", typeof("${c}") AS "type:${c}"`).join(', ');
    out[t] = await db.getAllAsync(`SELECT ${sel} FROM ${t} ORDER BY id`);
  }
  out.seq = await db.getAllAsync('SELECT name, seq FROM sqlite_sequence ORDER BY name');
  out.master = await db.getAllAsync('SELECT type, name, tbl_name FROM sqlite_master ORDER BY type, name');
  return out;
}
async function infos(db) {
  return { trips: await infoOf(db, 'trips'), conversion_history: await infoOf(db, 'conversion_history') };
}

/** 前の全列が全行で同じ（値も保存型も。`deepEqual` は数を Object.is で比べるので REAL は誤差なし）・増えた列は全行 NULL・表も索引も増えない */
function assertPreserved(before, after, label = '') {
  for (const t of TABLES) {
    equal(after[t].length, before[t].length, `${label}${t}: 行数`);
    before[t].forEach((row, i) => {
      for (const [k, v] of Object.entries(row)) deepEqual(after[t][i][k], v, `${label}${t}[${i}].${k}`);
      for (const [k, v] of Object.entries(after[t][i])) {
        if (k in row || k.startsWith('type:')) continue;
        equal(v, null, `${label}${t}[${i}].${k}: 新しい列は NULL`);
      }
    });
  }
  deepEqual(after.seq, before.seq, `${label}sqlite_sequence`);
  deepEqual(after.master, before.master, `${label}表・索引の名前`);
}

/** M-8：増えた列が §7-1 の表の列と名前・型で一致し、notnull = 0・dflt_value = NULL・pk = 0。先頭の v7 までの列は1つも変わらない */
async function assertV8Shape(db, beforeInfo, { ordered = true, label = '' } = {}) {
  equal(await versionOf(db), 8, `${label}版`);
  for (const t of ['trips', 'conversion_history']) {
    const after = await infoOf(db, t);
    const before = beforeInfo[t];
    deepEqual(after.slice(0, before.length), before, `${label}${t}: v7 までの列の定義`);
    const added = after.slice(before.length);
    const expected = EXPECTED_V8.filter((c) => c[0] === t);
    equal(added.length, expected.length, `${label}${t}: 増えた列の数`);
    const byName = new Map(added.map((c) => [c.name, c]));
    for (const [, name, type] of expected) {
      const c = byName.get(name);
      ok(c, `${label}${t}.${name} が無い`);
      equal(c.type, type, `${label}${t}.${name} の型`);
      equal(c.notnull, 0, `${label}${t}.${name} notnull`);
      equal(c.dflt_value, null, `${label}${t}.${name} dflt_value`);
      equal(c.pk, 0, `${label}${t}.${name} pk`);
    }
    if (ordered) {
      deepEqual(added.map((c) => c.name), expected.map((c) => c[1]), `${label}${t}: 列の順`);
      deepEqual(added.map((c) => c.cid), added.map((_, i) => before.length + i), `${label}${t}: cid は v7 の列の後に続く`);
    }
  }
}

/** 呼び出した SQL を記録する包み（BEGIN・COMMIT は `withTransactionAsync` の中の raw なので記録されない） */
function logged(db) {
  const log = [];
  const w = { ...db };
  for (const n of ['runAsync', 'getFirstAsync', 'getAllAsync', 'execAsync']) {
    w[n] = (sql, ...rest) => {
      log.push(String(sql).trim());
      return db[n](sql, ...rest);
    };
  }
  return { db: w, log };
}

/** `failOn(sql)` が真の文で投げる包み（M-4）。互換層の `withTransactionAsync` は失敗で ROLLBACK を出す */
function failing(db, failOn) {
  return {
    ...db,
    async runAsync(sql, ...rest) {
      if (failOn(String(sql).trim())) throw new Error('disk I/O error');
      return db.runAsync(sql, ...rest);
    },
  };
}

let V7_INFO; // 手書きの v7 の PRAGMA table_info
async function v7Info() {
  if (!V7_INFO) {
    const db = newDb();
    await buildV7(db);
    V7_INFO = await infos(db);
  }
  return V7_INFO;
}

/* ───────────── M-1 v7 → v8 ───────────── */

test('M-1：v7 → v8：既存の全部の列の値が全行で同じ（保存型つき）・新しい11列は全行 NULL・版 8・表も索引も増えない・INV-03', async () => {
  const db = newDb();
  await buildV7(db);
  await seedV7(db);
  const before = await snapshot(db);
  const beforeInfo = await infos(db);
  equal(await versionOf(db), 7);
  ok(before.trips.length === 5 && before.conversion_history.length === 6 && before.exchange_rates.length === 2);
  // 種が本当に「全列に値・REAL 型・NULL・円以外の基準通貨」を含む（空の比較にしない）
  ok(before.trips.some((t) => t['type:manual_rate'] === 'real' && t.target_currency === 'EUR'));
  ok(before.conversion_history.some((h) => h['type:memo'] === 'text' && h['type:category'] === 'text' && h['type:entry_date'] === 'text'));
  ok(before.conversion_history.some((h) => h['type:memo'] === 'null'));

  await migrateDatabase(db);

  const after = await snapshot(db);
  assertPreserved(before, after);
  await assertV8Shape(db, beforeInfo);
  // INV-03：移行は target_currency を書かない（全行で移行の前と同じ。読めない値 'XYZ' も同じ）
  deepEqual(after.trips.map((t) => t.target_currency), ['JPY', 'JPY', 'EUR', 'JPY', 'XYZ']);
  // 新しい列が全部 NULL（assertPreserved が各行で確かめている）。列そのものが11個あることも数える
  const nullCounts = [];
  for (const [t, c] of EXPECTED_V8.map((e) => [e[0], e[1]])) {
    nullCounts.push((await db.getFirstAsync(`SELECT COUNT(*) AS n FROM ${t} WHERE ${c} IS NOT NULL`)).n);
  }
  deepEqual(nullCounts, new Array(11).fill(0));
});

test('M-1：`migrateToV8` だけを v7 に流しても、`migrateDatabase` と同じ結果（v8 の関数だけの確認）', async () => {
  const a = newDb();
  await buildV7(a);
  await seedV7(a);
  const before = await snapshot(a);
  await migrateToV8(a);
  const afterA = await snapshot(a);
  assertPreserved(before, afterA);
  await assertV8Shape(a, await v7Info());

  const b = newDb();
  await buildV7(b);
  await seedV7(b);
  await migrateDatabase(b);
  deepEqual(await snapshot(b), afterA);
  deepEqual(await infos(b), await infos(a));
});

test('M-1：v7 → v8 が流す SQL は「版の読み取り・11個の ALTER（V8_COLUMNS の順）・PRAGMA user_version = 8」だけ（行を書き換える文が無い）', async () => {
  const raw = newDb();
  await buildV7(raw);
  await seedV7(raw);
  const { db, log } = logged(raw);
  await migrateDatabase(db);
  deepEqual(log, ['PRAGMA user_version', ...V8_COLUMNS, 'PRAGMA user_version = 8']);
});

test('手書きの v7 の定義が、本物の移行（版 0 → 7）が作る v7 と同じ形（このファイルの前提の確認）', async () => {
  // 本物の移行を、最初の v8 の ALTER で投げさせて止める＝版 7 の DB ができる（M-4 の仕組み）
  const real = newDb();
  const stopAtV8 = failing(real, (sql) => sql === V8_COLUMNS[0]);
  await rejects(() => migrateDatabase(stopAtV8));
  equal(await versionOf(real), 7);
  deepEqual(await infos(real), await v7Info());
  deepEqual(await infoOf(real, 'exchange_rates'), await (async () => {
    const h = newDb();
    await buildV7(h);
    return infoOf(h, 'exchange_rates');
  })());
});

/* ───────────── M-2 v2・v3 → v8・何も無い DB → v8 ───────────── */

test('M-2：v2 → v8：旅行は v3 の作り直しの規則どおり（基準通貨＝旧 currency・target_currency＝JPY・最新の未アーカイブだけ is_active）・記録の値が同じ・新しい列は全行 NULL', async () => {
  const db = newDb();
  await buildV2(db);
  await db.runAsync("INSERT INTO trips (id, name, budget_jpy, currency, created_at, archived_at) VALUES (1, 'Seoul', 1000, 'KRW', '2026-01-01 00:00:00', NULL)");
  await db.runAsync("INSERT INTO trips (id, name, budget_jpy, currency, created_at, archived_at) VALUES (2, 'Paris', 2500.5, 'EUR', '2026-02-01 00:00:00', NULL)");
  await db.runAsync("INSERT INTO trips (id, name, budget_jpy, currency, created_at, archived_at) VALUES (3, 'Old', 0, 'USD', '2026-03-01 00:00:00', '2026-03-09 00:00:00')");
  const hist = [
    [1, 'KRW', 12345.5, 1358.005, 0.11, 1, '2026-01-02 00:00:00'],
    [2, 'EUR', 10, 1625.5, 162.55, 2, '2026-02-02 00:00:00'],
    [3, 'USD', 3, 450, 150, null, '2026-03-02 00:00:00'],
  ];
  for (const h of hist) {
    await db.runAsync('INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ...h);
  }
  await db.runAsync("INSERT INTO exchange_rates (currency, rate, updated_at) VALUES ('USD', 150.5, '2026-01-01 00:00:00')");
  const beforeHistory = (await snapshot(db)).conversion_history;
  const beforeRates = (await snapshot(db)).exchange_rates;
  equal(await versionOf(db), 2);

  await migrateDatabase(db);

  equal(await versionOf(db), 8);
  const trips = await db.getAllAsync('SELECT * FROM trips ORDER BY id');
  const expected = [
    ['Seoul', 'KRW', 1000, '2026-01-01 00:00:00', null, 0],
    ['Paris', 'EUR', 2500.5, '2026-02-01 00:00:00', null, 1],
    ['Old', 'USD', 0, '2026-03-01 00:00:00', '2026-03-09 00:00:00', 0],
  ];
  equal(trips.length, 3);
  trips.forEach((t, i) => {
    const [name, base, budget, created, archived, active] = expected[i];
    equal(t.id, i + 1);
    equal(t.name, name);
    equal(t.base_currency, base);
    equal(t.target_currency, 'JPY'); // INV-03
    equal(t.manual_rate, 0);
    equal(t.budget_jpy, budget);
    equal(t.started_at, null);
    equal(t.ended_at, null);
    equal(t.is_active, active);
    equal(t.created_at, created);
    equal(t.archived_at, archived);
    equal(typeof t.updated_at, 'string');
    for (const k of V8_TRIP_KEYS) equal(t[k], null, `trips.${k}`);
  });
  const afterSnap = await snapshot(db);
  // 記録：v1 の列は全行で同じ・v3 の列は既定値（is_purchased 0）・v4〜v7 と v8 の列は NULL
  afterSnap.conversion_history.forEach((row, i) => {
    for (const [k, v] of Object.entries(beforeHistory[i])) deepEqual(row[k], v, `history[${i}].${k}`);
    equal(row.is_purchased, 0);
    for (const k of ['purchased_at', 'updated_at', 'memo', 'image_uri', 'entry_date', 'category', ...V8_HISTORY_KEYS]) equal(row[k], null, `history[${i}].${k}`);
  });
  deepEqual(afterSnap.exchange_rates, beforeRates);
  // 列の形は、手書きの v7 ＋ v8 と同じ（v7 までの列の順も同じ）
  const ref = newDb();
  await buildV7(ref);
  await migrateToV8(ref);
  deepEqual(await infos(db), await infos(ref));
});

test('M-2：v3 → v8：旅行・記録の全列が全行で同じ（target_currency が EUR の旅行も同じ）・v4〜v8 の列は全行 NULL', async () => {
  const db = newDb();
  await buildV3(db);
  const trips = [
    [1, 'a', 'USD', 'EUR', 0.9, 100, '2026-01-01', null, 1, '2026-01-01 00:00:00', '2026-01-01 00:00:00', null],
    [2, 'b', 'JPY', 'JPY', 0, 5.5, null, null, 0, '2026-01-02 00:00:00', '2026-01-02 00:00:00', '2026-02-01 00:00:00'],
  ];
  for (const t of trips) await db.runAsync(`INSERT INTO trips (${TRIP_COLS}) VALUES (${t.map(() => '?').join(', ')})`, ...t);
  const cols = 'id, currency, foreign_amount, jpy_amount, rate_used, trip_id, created_at, is_purchased, purchased_at, updated_at';
  const hist = [
    [1, 'USD', 1.25, 187.5, 150, 1, '2026-01-02 00:00:00', 1, '2026-01-03 00:00:00', '2026-01-03 00:00:00'],
    [2, 'EUR', 3, 480, 160, null, '2026-01-04 00:00:00', 0, null, null],
  ];
  for (const h of hist) await db.runAsync(`INSERT INTO conversion_history (${cols}) VALUES (${h.map(() => '?').join(', ')})`, ...h);
  const before = await snapshot(db);
  const beforeInfo = await infos(db);
  equal(await versionOf(db), 3);

  await migrateDatabase(db);

  assertPreserved(before, await snapshot(db));
  equal(await versionOf(db), 8);
  const after = await infos(db);
  deepEqual(after.trips.slice(0, beforeInfo.trips.length), beforeInfo.trips);
  deepEqual(
    after.conversion_history.map((c) => c.name),
    [...beforeInfo.conversion_history.map((c) => c.name), 'memo', 'image_uri', 'entry_date', 'category', ...V8_HISTORY_KEYS],
  );
  deepEqual(after.trips.slice(beforeInfo.trips.length).map((c) => c.name), V8_TRIP_KEYS);
});

test('M-2：何も無い DB（版 0）→ v8：手書きの v7 ＋ v8 と同じ形（表・列の順・型・索引の名前）・行は 0', async () => {
  const fresh = newDb();
  await migrateDatabase(fresh);
  const ref = newDb();
  await buildV7(ref);
  await migrateToV8(ref);
  equal(await versionOf(fresh), 8);
  for (const t of TABLES) deepEqual(await infoOf(fresh, t), await infoOf(ref, t), t);
  deepEqual(
    (await fresh.getAllAsync("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")),
    (await ref.getAllAsync("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")),
  );
  await assertV8Shape(fresh, await v7Info());
  for (const t of TABLES) equal((await fresh.getFirstAsync(`SELECT COUNT(*) AS n FROM ${t}`)).n, 0);
});

/* ───────────── M-3 二度目・新しい版 ───────────── */

test('M-3：v8 の DB でもう一度（何度でも）走らせても、何も実行せず、何も変わらず、例外なし', async () => {
  const db = newDb();
  await buildV7(db);
  await seedV7(db);
  await migrateDatabase(db);
  const after1 = await snapshot(db);
  const info1 = await infos(db);
  for (let i = 0; i < 3; i++) {
    const { db: w, log } = logged(db);
    await migrateDatabase(w);
    deepEqual(log, ['PRAGMA user_version'], '版を読むだけ');
  }
  deepEqual(await snapshot(db), after1);
  deepEqual(await infos(db), info1);
  equal(await versionOf(db), 8);
});

test('M-3：新しい版（9 以上）の DB を開いても、今までどおり何も実行せず、何も書かない（版も列も変えない）', async () => {
  for (const v of [9, 10, 100]) {
    // v7 の形のまま版だけ新しい DB（v8 の列は無い）：列を足さず、版を下げもしない
    const old = newDb();
    await buildV7(old);
    await seedV7(old);
    await old.execAsync(`PRAGMA user_version = ${v}`);
    const before = await snapshot(old);
    const beforeInfo = await infos(old);
    const a = logged(old);
    await migrateDatabase(a.db);
    deepEqual(a.log, ['PRAGMA user_version'], `版 ${v}`);
    equal(await versionOf(old), v);
    deepEqual(await snapshot(old), before);
    deepEqual(await infos(old), beforeInfo);

    // v8 の形で版が新しい DB（v9 が足した列がある想定）：同じく何もしない
    const newer = newDb();
    await buildV7(newer);
    await seedV7(newer);
    await migrateToV8(newer);
    await newer.execAsync('ALTER TABLE trips ADD COLUMN future_col TEXT');
    await newer.execAsync(`PRAGMA user_version = ${v}`);
    const before2 = await snapshot(newer);
    const b = logged(newer);
    await migrateDatabase(b.db);
    deepEqual(b.log, ['PRAGMA user_version'], `版 ${v}（v8 の形）`);
    equal(await versionOf(newer), v);
    deepEqual(await snapshot(newer), before2);
  }
});

/* ───────────── M-4 途中の失敗 ───────────── */

test('M-4：12か所（11個の ALTER の各々と、版の更新）のどこで投げても、全部が戻る（版 7・列は1つも無い・既存の値が同じ）。包みを外して再実行すると成功する', async () => {
  const cases = [...V8_COLUMNS.map((sql, i) => [`${i + 1}番目の ALTER`, (s) => s === sql]), ['版の更新', (s) => s === 'PRAGMA user_version = 8']];
  equal(cases.length, 12);
  for (const [label, failOn] of cases) {
    const db = newDb();
    await buildV7(db);
    await seedV7(db);
    const before = await snapshot(db);
    const beforeInfo = await infos(db);

    await rejects(() => migrateDatabase(failing(db, failOn)), /disk I\/O error/, label);

    equal(await versionOf(db), 7, `${label}: 版は 7 のまま`);
    deepEqual(await infos(db), beforeInfo, `${label}: 列は1つも増えない（トランザクションが戻る）`);
    deepEqual(await snapshot(db), before, `${label}: 既存の値が同じ`);

    // もう一度（包みなし）→ 成功して同じ v8
    await migrateDatabase(db);
    assertPreserved(before, await snapshot(db), `${label}・再実行: `);
    await assertV8Shape(db, beforeInfo, { label: `${label}・再実行: ` });
  }
});

test('M-4：重複列「以外」の失敗は握り潰さない（版を進めない）／「duplicate column」だけが無視される', async () => {
  const db = newDb();
  await buildV7(db);
  await seedV7(db);
  const flaky = {
    ...db,
    async runAsync(sql, ...rest) {
      if (String(sql).trim() === V8_COLUMNS[2]) throw new Error('database disk image is malformed');
      return db.runAsync(sql, ...rest);
    },
  };
  await rejects(() => migrateDatabase(flaky), /malformed/);
  equal(await versionOf(db), 7);
  // 重複列の文言は無視される（実際に列が既にある DB で成功する：M-5）
  await db.execAsync(V8_COLUMNS[0]);
  await migrateDatabase(db);
  equal(await versionOf(db), 8);
});

/* ───────────── M-5 一部の列が既にある v7 ───────────── */

const sentinelOf = (type, name) => (type === 'REAL' ? 123.456 : `sentinel-${name}`);

test('M-5：rate_mode だけ既にある v7（既存の値あり）→ 成功・版 8・rate_mode の値が同じ・他の列は NULL', async () => {
  const db = newDb();
  await buildV7(db);
  await seedV7(db);
  await db.execAsync('ALTER TABLE trips ADD COLUMN rate_mode TEXT');
  await db.runAsync("UPDATE trips SET rate_mode = 'auto' WHERE id IN (1, 3)");
  await db.runAsync("UPDATE trips SET rate_mode = 'manual' WHERE id = 2");
  const modes = await db.getAllAsync('SELECT id, rate_mode FROM trips ORDER BY id');
  equal(await versionOf(db), 7);

  await migrateDatabase(db);

  equal(await versionOf(db), 8);
  deepEqual(await db.getAllAsync('SELECT id, rate_mode FROM trips ORDER BY id'), modes);
  await assertV8Shape(db, await v7Info());
  const n = await db.getFirstAsync('SELECT COUNT(*) AS n FROM trips WHERE auto_rate IS NOT NULL OR auto_rate_local IS NOT NULL');
  equal(n.n, 0);
});

test('M-5：先頭から k 個（k = 0〜11）だけ足された v7（版は 7 のまま）→ 全部の k で成功・同じ最終形・列の順も同じ・既存の値が同じ', async () => {
  for (let k = 0; k <= 11; k++) {
    const db = newDb();
    await buildV7(db);
    await seedV7(db);
    const before = await snapshot(db);
    const beforeInfo = await infos(db);
    for (let i = 0; i < k; i++) await db.execAsync(V8_COLUMNS[i]);
    equal(await versionOf(db), 7);

    await migrateDatabase(db);

    assertPreserved(before, await snapshot(db), `k=${k}: `);
    await assertV8Shape(db, beforeInfo, { label: `k=${k}: ` });
    // さらにもう一度
    const { db: w, log } = logged(db);
    await migrateDatabase(w);
    deepEqual(log, ['PRAGMA user_version'], `k=${k}: 二度目は何もしない`);
  }
});

test('M-5：11列の全部の部分集合（2048通り）が既にある v7 → 成功・版 8・既にあった列の値が同じ・他は NULL・最終の列の集合が同じ・既存の列が同じ', async () => {
  const beforeInfo = await v7Info();
  for (let mask = 0; mask < 1 << 11; mask++) {
    const db = newDb();
    await buildV7(db);
    await seedV7Small(db);
    const before = await snapshot(db);
    const preset = [];
    for (let i = 0; i < 11; i++) {
      if (!(mask & (1 << i))) continue;
      await db.execAsync(V8_COLUMNS[i]);
      const [table, name, type] = EXPECTED_V8[i];
      await db.runAsync(`UPDATE ${table} SET ${name} = ?`, sentinelOf(type, name));
      preset.push(i);
    }

    await migrateDatabase(db);

    const label = `mask=${mask}: `;
    equal(await versionOf(db), 8, `${label}版`);
    await assertV8Shape(db, beforeInfo, { ordered: false, label });
    const after = await snapshot(db);
    for (const t of ['trips', 'conversion_history']) {
      after[t].forEach((row, r) => {
        for (const [k, v] of Object.entries(before[t][r])) deepEqual(row[k], v, `${label}${t}[${r}].${k}`);
        EXPECTED_V8.forEach(([tt, name, type], i) => {
          if (tt !== t) return;
          equal(row[name], preset.includes(i) ? sentinelOf(type, name) : null, `${label}${t}[${r}].${name}`);
        });
      });
    }
    deepEqual(after.master, before.master, `${label}表・索引`);
  }
});

/* ───────────── M-6 静的 ───────────── */

const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/.*$/gm, '');
const FORBIDDEN = /\b(UPDATE|DELETE|DROP|RENAME|NOT\s+NULL|DEFAULT|CHECK|REFERENCES|INSERT|CREATE|INDEX|UNIQUE|PRIMARY)\b/i;

test('M-6：`V8_COLUMNS` の11文は「ALTER TABLE <表> ADD COLUMN <列> TEXT|REAL」だけで、禁止の語（UPDATE・DELETE・DROP・RENAME・NOT NULL・DEFAULT・CHECK・REFERENCES ほか）を含まない', () => {
  equal(V8_COLUMNS.length, 11);
  for (const sql of V8_COLUMNS) {
    ok(/^ALTER TABLE (trips|conversion_history) ADD COLUMN [a-z_]+ (TEXT|REAL)$/.test(sql), `形が違う: ${sql}`);
    ok(!FORBIDDEN.test(sql), `禁止の語: ${sql}`);
  }
  equal(new Set(V8_COLUMNS).size, 11);
});

test('M-6：schema.ts の v8 の部分（V8_COLUMNS・migrateToV8・`currentVersion < 8` の枝）のソースに禁止の語が無く、書くのは列の追加と版の更新だけ・v8 の段は最後', () => {
  const code = stripComments(readFileSync(new URL('./schema.ts', import.meta.url), 'utf8'));
  const cols = code.match(/export const V8_COLUMNS = \[[\s\S]*?\] as const;/);
  const fn = code.match(/export async function migrateToV8[\s\S]*?\n\}\n/);
  const branch = code.match(/if \(currentVersion < 8 && options\?\.allowV8 === true\) \{[\s\S]*?\n  \}/);
  ok(cols && fn && branch, 'v8 の部分が見つからない');
  const v8 = [cols[0], fn[0], branch[0]].join('\n');
  ok(!FORBIDDEN.test(v8), `禁止の語: ${v8.match(FORBIDDEN)?.[0]}`);
  ok(!FORBIDDEN.test(String(migrateToV8)), 'migrateToV8 の実体に禁止の語');
  // 実行する文は addColumnIfMissing（重複列だけを無視）と `PRAGMA user_version = 8` だけ
  ok(/addColumnIfMissing\(db, sql\)/.test(fn[0]));
  equal((fn[0].match(/db\.runAsync\(/g) ?? []).length, 1);
  ok(/db\.runAsync\('PRAGMA user_version = 8'\)/.test(fn[0]));
  equal((code.match(/user_version = 8/g) ?? []).length, 1, '`user_version = 8` は1か所だけ');
  // 全部をトランザクションの中に（途中の状態を残さない）
  ok(/withTransactionAsync\(async \(\) => \{[\s\S]*addColumnIfMissing[\s\S]*PRAGMA user_version = 8[\s\S]*\}\);/.test(fn[0]));
  // v8 の段が migrateDatabase の最後の段
  equal(code.lastIndexOf('currentVersion <'), code.indexOf('if (currentVersion < 8 &&') + 'if ('.length);
  // 表の作り直しの定義（v3）は変えていない：v8 の列を書いていない
  const v3 = code.match(/const TRIPS_V3_CREATE_SQL = `[\s\S]*?`;/);
  ok(v3 && !/rate_mode|auto_rate/.test(v3[0]));
});

/* ───────────── M-8 列の一覧の固定 ───────────── */

test('M-8：§7-1 の表の11列・`V8_COLUMNS` の11文・v8 の DB の `PRAGMA table_info` が、名前・型・順で1対1（notnull = 0・dflt_value = NULL・pk = 0）', async () => {
  // V8_COLUMNS ↔ 表
  const parsed = V8_COLUMNS.map((sql) => {
    const m = sql.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+) (\w+)$/);
    return [m[1], m[2], m[3]];
  });
  deepEqual(parsed, EXPECTED_V8);
  // 表 ↔ PRAGMA table_info（v7 から v8 へ移行した DB）
  const db = newDb();
  await buildV7(db);
  await seedV7(db);
  const beforeInfo = await infos(db);
  await migrateDatabase(db);
  await assertV8Shape(db, beforeInfo);
  const added = [
    ...(await infoOf(db, 'trips')).slice(beforeInfo.trips.length).map((c) => ['trips', c.name, c.type]),
    ...(await infoOf(db, 'conversion_history')).slice(beforeInfo.conversion_history.length).map((c) => ['conversion_history', c.name, c.type]),
  ];
  deepEqual(added, EXPECTED_V8);
  deepEqual(added, parsed);
  // v7 より増えた列は、この11個だけ（trips は 12 → 19 列、conversion_history は 14 → 18 列）
  equal(beforeInfo.trips.length, 12);
  equal(beforeInfo.conversion_history.length, 14);
  equal((await infoOf(db, 'trips')).length, 19);
  equal((await infoOf(db, 'conversion_history')).length, 18);
  equal((await infoOf(db, 'exchange_rates')).length, 4);
});

/* ───────────── 前の Build へ戻した時：v8 の DB を v7 のコードが読み書きする（§7-5 の1・§7-7 の前提） ───────────── */

const TIME_KEYS = new Set(['created_at', 'updated_at', 'purchased_at']);
/** v8 の列を除き、`now` から作られる時刻の列の中身を型だけにして比べる（結果の形は同じでも秒が違うため） */
function project(x) {
  if (Array.isArray(x)) return x.map(project);
  if (x instanceof Map) return [...x.entries()].map(([k, v]) => [k, project(v)]);
  if (x && typeof x === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(x)) {
      if (V8_KEYS.has(k)) continue;
      o[k] = TIME_KEYS.has(k) ? (v == null ? v : typeof v) : project(v);
    }
    return o;
  }
  return x;
}
/** 結果の中の v8 のキー（旅行・記録の行の余分な欄）を集める */
function v8KeysIn(x, found = new Set()) {
  if (Array.isArray(x)) x.forEach((e) => v8KeysIn(e, found));
  else if (x instanceof Map) [...x.values()].forEach((e) => v8KeysIn(e, found));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      if (V8_KEYS.has(k)) found.add(k);
      else v8KeysIn(v, found);
    }
  }
  return found;
}

/** 今の branch（v7）のコードの、旅行・記録・レートの読み書きを一通り流す。v8 の列を名前で書く文は無い */
async function oldBuildOperations(db) {
  const r = {};
  r.active0 = await T.getActiveTrips(db);
  r.all0 = await T.getAllTrips(db);
  r.byId = await T.getTripById(db, 1);
  r.missing = await T.getTripById(db, 9999);
  r.hasAny = await T.hasAnyTripData(db);
  r.home3 = await T.getTripHomeCurrency(db, 3);
  r.check = await T.checkTripHomeBeforeSave(db, 3, 'EUR');
  r.newTripId = await T.insertTrip(db, { name: '新しい旅行', budget_jpy: 5, base_currency: 'USD', manual_rate: 150, target_currency: 'EUR' });
  await T.updateTrip(db, 1, { name: 'renamed', budget_jpy: 7, manual_rate: 151.5, started_at: '2026-05-01', ended_at: null });
  await T.updateTrip(db, 3, { base_currency: 'KRW', manual_rate: 3, is_active: 0 });
  r.changed = await T.changeTripHomeCurrency(db, 2, { target_currency: 'USD', manual_rate: 0, budget_jpy: 2 }); // 記録 0 件 → true
  r.blocked = await T.changeTripHomeCurrency(db, 1, { target_currency: 'USD', manual_rate: 1, budget_jpy: 2 }); // 記録あり → false
  await T.setActiveTrip(db, 3);
  await T.archiveTrip(db, 5);
  await T.restoreTrip(db, 4);
  r.trips1 = await T.getAllTrips(db);
  r.active1 = await T.getActiveTrips(db);

  await H.insertHistory(db, { currency: 'USD', foreign_amount: 12.5, jpy_amount: 1875, rate_used: 150, trip_id: 1 }, 'メモ', 'file:///a.jpg', true, 'food');
  r.hist0 = await H.getHistory(db, 100);
  r.histById = await H.getHistoryById(db, 2);
  r.histTrip = await H.getHistoryForTrip(db, 1, 100);
  r.count = await H.getHistoryCount(db);
  r.countTrip = await H.getHistoryCountForTrip(db, 1);
  r.budgets = await H.getBudgetTotalsByTrip(db);
  r.budget1 = await H.getBudgetTotalsForTrip(db, 1);
  r.images = await H.getImageUris(db, null);
  await H.markPurchased(db, 1, true);
  await H.updateAmount(db, 2, 99.5, 14925);
  await H.updateMemo(db, 4, 'new memo');
  await H.updateCategory(db, 5, 'food');
  await H.updateEntryDate(db, 6, '2026-04-03');
  await H.updateImageUri(db, 1, 'file:///c.jpg');
  await H.deleteHistory(db, 3);
  await H.clearHistoryForTrip(db, 3);
  r.hist1 = await H.getHistory(db, 100);

  await R.upsertRate(db, 'USD', 151);
  await R.upsertRates(db, { EUR: 163, GBP: 190 });
  r.rates = await R.getAllRates(db);
  return r;
}

async function seededV7AndV8() {
  const a = newDb();
  await buildV7(a);
  await seedV7(a);
  const b = newDb();
  await buildV7(b);
  await seedV7(b);
  await migrateDatabase(b);
  return { v7: a, v8: b };
}

test('COMPAT：v7 のコード（SELECT *・INSERT・UPDATE・DELETE）が v8 の DB を読み書きしても、結果は v7 の DB と同じ（v8 の列の欄が増えるだけ）で、v8 の列は全行 NULL のまま', async () => {
  const { v7, v8 } = await seededV7AndV8();
  const r7 = await oldBuildOperations(v7);
  const r8 = await oldBuildOperations(v8);
  deepEqual(project(r8), project(r7));
  // 余分な欄は v8 の列だけ・旅行の行は7欄・記録の行は4欄
  ok(r7.hist0.length > 0 && r8.hist0.length === r7.hist0.length);
  deepEqual([...v8KeysIn(r7)], []);
  deepEqual([...v8KeysIn(r8.all0.concat(r8.active0, [r8.byId]))].sort(), [...V8_TRIP_KEYS].sort());
  deepEqual([...v8KeysIn(r8.hist0.concat(r8.hist1, r8.histTrip, [r8.histById]))].sort(), [...V8_HISTORY_KEYS].sort());
  // v7 のコードが作った新しい旅行・記録を含め、v8 の列は全行 NULL
  for (const [t, c] of EXPECTED_V8.map((e) => [e[0], e[1]])) {
    equal((await v8.getFirstAsync(`SELECT COUNT(*) AS n FROM ${t} WHERE ${c} IS NOT NULL`)).n, 0, `${t}.${c}`);
  }
  // 行の数は、v7 の DB と同じ
  for (const t of TABLES) {
    equal((await v8.getFirstAsync(`SELECT COUNT(*) AS n FROM ${t}`)).n, (await v7.getFirstAsync(`SELECT COUNT(*) AS n FROM ${t}`)).n, t);
  }
  ok(r8.newTripId > 5 && r8.changed === true && r8.blocked === false);
});

test('COMPAT：v8 の列に値が入っている行（新 Build が書いた状態）を v7 のコードが更新・移動・削除しても、残る行の v8 の列は1つも変わらない（§7-7：旧 Build は組と rate_mode を変えない）', async () => {
  const { v8 } = await seededV7AndV8();
  // 新 Build が書いたとみなす値（自動の旅行・自動で保存した記録）を、生の UPDATE で入れる
  await v8.runAsync(
    "UPDATE trips SET rate_mode = 'auto', auto_rate = 152.37894736842105, auto_rate_local = base_currency, auto_rate_home = target_currency, auto_rate_date = '2026-12-02', auto_rate_provider = 'frankfurter', auto_rate_fetched_at = '2026-12-03T06:10:00Z' WHERE id IN (1, 3, 4)",
  );
  await v8.runAsync("UPDATE trips SET rate_mode = 'manual' WHERE id = 5");
  await v8.runAsync(
    "UPDATE conversion_history SET rate_source = 'auto', rate_date = '2026-12-02', rate_provider = 'frankfurter', rate_fetched_at = '2026-12-03T06:10:00Z' WHERE id IN (1, 2, 4, 5)",
  );
  await v8.runAsync("UPDATE conversion_history SET rate_source = 'manual' WHERE id = 6");
  const v8Of = async () => ({
    trips: await v8.getAllAsync(`SELECT id, ${V8_TRIP_KEYS.join(', ')} FROM trips ORDER BY id`),
    hist: await v8.getAllAsync(`SELECT id, ${V8_HISTORY_KEYS.join(', ')} FROM conversion_history ORDER BY id`),
  });
  const before = await v8Of();

  await oldBuildOperations(v8);

  const after = await v8Of();
  // 残っている行（旅行は全部・記録は 3・5 が消えた）の v8 の列は同じ。旧 Build が作った新しい行は全部 NULL
  for (const t of before.trips) deepEqual(after.trips.find((x) => x.id === t.id), t, `trips.id=${t.id}`);
  for (const h of before.hist) {
    const now = after.hist.find((x) => x.id === h.id);
    if (h.id === 3 || h.id === 5) equal(now, undefined, `id=${h.id} は旧 Build の操作で消えた（3＝deleteHistory・5＝旅行3の記録の全削除）`);
    else deepEqual(now, h, `conversion_history.id=${h.id}`);
  }
  for (const t of after.trips.filter((x) => !before.trips.some((b) => b.id === x.id))) {
    deepEqual(Object.values({ ...t, id: null }), new Array(8).fill(null), '新しい旅行');
  }
  for (const h of after.hist.filter((x) => !before.hist.some((b) => b.id === x.id))) {
    deepEqual(Object.values({ ...h, id: null }), new Array(5).fill(null), '新しい記録');
  }
  // 旅行の行は旧 Build の許可リスト（updateTrip）で更新できる列だけが変わる：v8 の列を渡すと投げる（W-05 の許可リストのまま）
  await rejects(() => T.updateTrip(v8, 1, { rate_mode: 'manual' }), /not updatable/);
  await rejects(() => T.updateTrip(v8, 1, { auto_rate: 1 }), /not updatable/);
  deepEqual((await v8Of()).trips, after.trips);
});

test('COMPAT：全記録の削除（clearHistory）・旅行の記録の削除でも v8 の DB は壊れない／v8 の DB の `SELECT *` の列の並びは v7 の列の後ろに v8 の列が続く', async () => {
  const { v8 } = await seededV7AndV8();
  await H.clearHistory(v8);
  equal(await H.getHistoryCount(v8), 0);
  equal((await v8.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 5);
  const trip = await T.getTripById(v8, 1);
  deepEqual(Object.keys(trip), [
    'id', 'name', 'base_currency', 'target_currency', 'manual_rate', 'budget_jpy', 'started_at', 'ended_at', 'is_active',
    'created_at', 'updated_at', 'archived_at', ...V8_TRIP_KEYS,
  ]);
  await H.insertHistory(v8, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: 1 });
  const [h] = await H.getHistory(v8, 1);
  deepEqual(Object.keys(h), [
    'id', 'currency', 'foreign_amount', 'jpy_amount', 'rate_used', 'trip_id', 'created_at', 'is_purchased', 'purchased_at', 'updated_at',
    'memo', 'image_uri', 'entry_date', 'category', ...V8_HISTORY_KEYS, 'home_currency',
  ]);
});
