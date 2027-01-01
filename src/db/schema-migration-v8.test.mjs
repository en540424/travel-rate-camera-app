/**
 * W-04：SQLite v8（為替の自動取得の列11個＋H-X18 の保存時の時差・時刻帯の名前の2列＋旅行の色の1列＋旅行の表紙の4列＝18列）の移行のテスト。設計書 `design/world-data-architecture-2026-12.md` §7-1（列の表＝正本）・
 * §7-4・§7-5・§7-6（M-1〜M-6・M-8）・§7-7・§1-3（INV-03・INV-04）。
 *
 * 本物の `migrateDatabase`（src/db/schema.ts）を、古い版の DB（このファイルの中に**手書きした** v2・v3・v7 の定義。
 * `schema.ts` の定数を借りない）へ node:sqlite の上で掛ける（`openExpoSqliteCompat`）。
 *
 * ここで確かめること：
 *  M-1  v7 → v8：既存の全部の列の値が全行で同じ（保存型つき・REAL は誤差なし）・新しい18列は全行 NULL・INV-03
 *  M-2  v2・v3 → v8（と、何も無い DB → v8 が v7 の手書き＋v8 と同じ形になること）
 *  M-3  v8 → v8 は何も実行しない／新しい版（9 以上）は今までどおり何も実行しない
 *  M-4  途中の失敗（18か所＋版の更新で投げる）→ 戻る・版は 7・列は1つも無い → 包みを外して再実行は成功
 *  M-5  一部の列が既にある v7（部分集合 `v8ColumnMasks`：#1〜#14 の全部の 16384 通りと、表紙の4列の全部の組）→ 成功・版 8・既にあった列の値が同じ・冪等
 *  M-6  静的：UPDATE・DELETE・DROP・RENAME・NOT NULL・DEFAULT・CHECK・REFERENCES を含まない
 *  M-8  列の一覧の固定：§7-1 の表の18列・`V8_COLUMNS`・`PRAGMA table_info` が名前・型・順で1対1、notnull = 0・dflt_value = NULL
 *  （H-X18 の #12 `created_utc_offset_min` だけが INTEGER。13列・14列・18列にした非破壊の検証〈バイト単位の比べ・版 8 の11列の端末・実ファイル〉は `schema-migration-v8-hx18.test.mjs`）
 *  COMPAT（§7-5 の1・§7-7 の前提）：v8 の DB を、今の branch の（v7 の）コードの SQL が読み書きしても壊れず、v8 の列を変えない
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { V8_MASK_COLUMNS, v8ColumnMasks } = await import('../../tools/test-helpers/v8-column-masks.mjs');
const S = await import('./schema.ts');
const T = await import('./queries/trips.ts');
const H = await import('./queries/history.ts');
const R = await import('./queries/rates.ts');

const { V8_COLUMNS } = S;
// `migrateToV8` は export しない（守りの抜け道を作らない）。参照用の v8 の DB は、`V8_COLUMNS` を手で流して作る
async function referenceV8(db) {
  for (const sql of V8_COLUMNS) await db.execAsync(sql);
  await db.execAsync('PRAGMA user_version = 8');
}
// HX-1-GUARD: このファイルは v8 の移行そのものを確かめる＝守りを開けて流す（守りが閉じている時の挙動は schema-migration-v8-guard.test.mjs）
const migrateDatabase = (db) => S.migrateDatabase(db, { allowV8: true });

/* ───────────── 設計書 §7-1 の表（列の正本。ここへ手で写した） ───────────── */

const EXPECTED_V8 = [
  // [表, 列, 型]（#1〜#18 の順。#12・#13 は H-X18：保存時の時差と時刻帯の名前。#14 は旅行の色。#15〜#18 は旅行の表紙）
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
  ['conversion_history', 'created_utc_offset_min', 'INTEGER'],
  ['conversion_history', 'created_time_zone', 'TEXT'],
  ['trips', 'color', 'TEXT'],
  ['trips', 'cover_photo', 'TEXT'],
  ['trips', 'cover_x', 'REAL'],
  ['trips', 'cover_y', 'REAL'],
  ['trips', 'cover_scale', 'REAL'],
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

/** 小さい種（部分集合の繰り返し用） */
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
  out.sqls = Object.fromEntries((await db.getAllAsync('SELECT name, sql FROM sqlite_master ORDER BY name')).map((r) => [r.name, r.sql]));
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
  assertSqlsAppendOnly(before, after, label);
}

/** 追加してよい列の名前（v8 の18列と、v3 から進む時の v4〜v7 の列） */
const APPENDABLE = new Set([...V8_KEYS, 'memo', 'image_uri', 'entry_date', 'category']);
/**
 * 表・索引の名前が同じで、`sqlite_master.sql`（表・索引の定義）は、trips・conversion_history の「末尾に列の定義が足されただけ」を除いて1文字も同じ。
 * 足された定義は `, <列> TEXT|REAL` と、`, created_utc_offset_min INTEGER`（H-X18 の #12 だけが INTEGER）だけ（NOT NULL・DEFAULT・REFERENCES などが付いていない）。他の表（exchange_rates）・索引は完全に同じ。
 */
function assertSqlsAppendOnly(before, after, label = '') {
  deepEqual(after.master, before.master, `${label}表・索引の名前`);
  deepEqual(Object.keys(after.sqls), Object.keys(before.sqls), `${label}定義の名前`);
  for (const [name, sql] of Object.entries(before.sqls)) {
    const now = after.sqls[name];
    if (now === sql) continue;
    ok(name === 'trips' || name === 'conversion_history', `${label}${name} の定義が変わった`);
    ok(sql.endsWith(')') && now.startsWith(sql.slice(0, -1)), `${label}${name}: 元の定義が先頭に残っていない`);
    const tail = now.slice(sql.length - 1);
    const m = /^((?:, \w+ (?:TEXT|REAL|INTEGER))+)\)$/.exec(tail);
    ok(m, `${label}${name}: 足された定義が「, 列 TEXT|REAL（と #12 の INTEGER）」だけではない: ${tail}`);
    const names = [...m[1].matchAll(/, (\w+) (?:TEXT|REAL|INTEGER)/g)].map((x) => x[1]);
    for (const [n, type] of [...m[1].matchAll(/, (\w+) (TEXT|REAL|INTEGER)/g)].map((x) => [x[1], x[2]])) {
      equal(type === 'INTEGER', n === 'created_utc_offset_min', `${label}${name}.${n}: INTEGER は created_utc_offset_min だけ`);
    }
    equal(new Set(names).size, names.length, `${label}${name}: 同じ列を2回足している`);
    for (const n of names) ok(APPENDABLE.has(n), `${label}${name}: 想定外の列 ${n}`);
  }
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

/** 版 8 の DB で守りが開いている時に流れる SQL：版を読み、18列が揃っているかを `table_info`（読み取り）で確かめるだけ（書く文は無い） */
const VERIFY_ONLY_LOG = ['PRAGMA user_version', 'PRAGMA table_info(trips)', 'PRAGMA table_info(conversion_history)'];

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

test('M-1：v7 → v8：既存の全部の列の値が全行で同じ（保存型つき）・新しい18列は全行 NULL・版 8・表も索引も増えない・INV-03', async () => {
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
  // 新しい列が全部 NULL（assertPreserved が各行で確かめている）。列そのものが18個あることも数える
  const nullCounts = [];
  for (const [t, c] of EXPECTED_V8.map((e) => [e[0], e[1]])) {
    nullCounts.push((await db.getFirstAsync(`SELECT COUNT(*) AS n FROM ${t} WHERE ${c} IS NOT NULL`)).n);
  }
  equal(nullCounts.length, 18);
  deepEqual(nullCounts, new Array(18).fill(0));
});

test('M-1：`migrateDatabase` の結果は、`V8_COLUMNS` を手で流して版を 8 にした参照の DB と同じ（値・列の定義・表と索引）', async () => {
  const a = newDb();
  await buildV7(a);
  await seedV7(a);
  const before = await snapshot(a);
  await referenceV8(a);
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

test('M-1：v7 → v8 が流す SQL は「版の読み取り・14個の ALTER（V8_COLUMNS の順）・列の確認（table_info。版の前後）・PRAGMA user_version = 8」だけ（行を書き換える文が無い）', async () => {
  const raw = newDb();
  await buildV7(raw);
  await seedV7(raw);
  const { db, log } = logged(raw);
  await migrateDatabase(db);
  // 版を書く直前と直後に、18列が全部あることを `PRAGMA table_info` で確かめる（同時に走った別の処理の ROLLBACK で列が欠けたまま版 8 にしない）
  deepEqual(log, [
    'PRAGMA user_version',
    ...V8_COLUMNS,
    'PRAGMA table_info(trips)',
    'PRAGMA table_info(conversion_history)',
    'PRAGMA user_version = 8',
    'PRAGMA table_info(trips)', // 書いた後にもう一度
    'PRAGMA table_info(conversion_history)',
  ]);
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
  await referenceV8(ref);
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
  await referenceV8(ref);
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
    deepEqual(log, VERIFY_ONLY_LOG, '版を読み、18列が揃っているかを table_info で読むだけ（書く文が無い）');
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
    await referenceV8(newer);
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

test('M-4：19か所（18個の ALTER の各々と、版の更新）のどこで投げても、全部が戻る（版 7・列は1つも無い・既存の値が同じ）。包みを外して再実行すると成功する', async () => {
  const cases = [...V8_COLUMNS.map((sql, i) => [`${i + 1}番目の ALTER`, (s) => s === sql]), ['版の更新', (s) => s === 'PRAGMA user_version = 8']];
  equal(cases.length, 19);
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

/** `V8_COLUMNS` の列の名前（`ADD COLUMN <名前> ` を正規表現で取る。型の書き方に依らない） */
const V8_COLUMN_NAMES = new Set(V8_COLUMNS.map((sql) => /ADD COLUMN (\w+) /.exec(sql)[1]));
const sentinelOf = (type, name) => (type === 'REAL' ? 123.456 : type === 'INTEGER' ? 345 : `sentinel-${name}`);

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

test('M-5：先頭から k 個（k = 0〜18）だけ足された v7（版は 7 のまま）→ 全部の k で成功・同じ最終形・列の順も同じ・既存の値が同じ', async () => {
  equal(V8_COLUMNS.length, 18);
  for (let k = 0; k <= V8_COLUMNS.length; k++) {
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
    deepEqual(log, VERIFY_ONLY_LOG, `k=${k}: 二度目は読むだけ（書く文が無い）`);
  }
});

test('M-5：18列の部分集合（#1〜#14 の全部の 16384 通りと、表紙の4列の全部の組）が既にある v7 → 成功・版 8・既にあった列の値が同じ・他は NULL・最終の列の集合が同じ・既存の列が同じ', async () => {
  const beforeInfo = await v7Info();
  const N = V8_COLUMNS.length;
  equal(N, V8_MASK_COLUMNS);
  for (const mask of v8ColumnMasks()) {
    const db = newDb();
    await buildV7(db);
    await seedV7Small(db);
    const before = await snapshot(db);
    const preset = [];
    for (let i = 0; i < N; i++) {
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
    assertSqlsAppendOnly(before, after, label);
  }
});

/* ───────────── M-6 静的 ───────────── */

/** ソースを CRLF の checkout（この PC は core.autocrlf=true）でも同じに読む */
const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/.*$/gm, '');
const FORBIDDEN = /\b(UPDATE|DELETE|DROP|RENAME|NOT\s+NULL|DEFAULT|CHECK|REFERENCES|INSERT|CREATE|INDEX|UNIQUE|PRIMARY)\b/i;

test('M-6：`V8_COLUMNS` の18文は「ALTER TABLE <表> ADD COLUMN <列> TEXT|REAL」（と #12 の INTEGER）だけで、禁止の語（UPDATE・DELETE・DROP・RENAME・NOT NULL・DEFAULT・CHECK・REFERENCES ほか）を含まない', () => {
  equal(V8_COLUMNS.length, 18);
  for (const sql of V8_COLUMNS) {
    ok(/^ALTER TABLE (trips|conversion_history) ADD COLUMN [a-z_]+ (TEXT|REAL|INTEGER)$/.test(sql), `形が違う: ${sql}`);
    ok(!FORBIDDEN.test(sql), `禁止の語: ${sql}`);
  }
  equal(new Set(V8_COLUMNS).size, 18);
  // INTEGER は H-X18 の #12 だけ（他は TEXT・REAL のまま。型が変わったら気づく）
  deepEqual(V8_COLUMNS.filter((sql) => sql.endsWith(' INTEGER')), ['ALTER TABLE conversion_history ADD COLUMN created_utc_offset_min INTEGER']);
});

test('M-6：schema.ts の v8 の部分（V8_COLUMNS・列の確認・migrateToV8・`currentVersion < 8` の枝）のソースに禁止の語が無く、書くのは列の追加と版の更新だけ・v8 の段は最後・migrateToV8 は export しない', () => {
  const code = stripComments(readSrc('./schema.ts'));
  const cols = code.match(/export const V8_COLUMNS = \[[\s\S]*?\] as const;/);
  const check = code.match(/async function missingV8Columns[\s\S]*?\n\}\n/);
  const assertFn = code.match(/async function assertV8ColumnsPresent[\s\S]*?\n\}\n/);
  const fn = code.match(/async function migrateToV8[\s\S]*?\n\}\n/);
  const branch = code.match(/if \(currentVersion <= 8 && options\?\.allowV8 === true\) \{[\s\S]*?\n  \}/);
  ok(cols && check && assertFn && fn && branch, 'v8 の部分が見つからない');
  const v8 = [cols[0], check[0], assertFn[0], fn[0], branch[0]].join('\n');
  ok(!FORBIDDEN.test(v8), `禁止の語: ${v8.match(FORBIDDEN)?.[0]}`);
  // 守りの抜け道を作らない：migrateToV8 は export せず、呼ぶのは守りの枝の1か所だけ
  ok(!/export[^\n]*migrateToV8/.test(code), 'migrateToV8 を export している');
  equal(S.migrateToV8, undefined);
  equal((code.match(/migrateToV8\(db, currentVersion\)/g) ?? []).length, 1, 'migrateToV8 を呼ぶ所は1か所');
  equal((code.match(/migrateToV8\(/g) ?? []).length, 2, 'migrateToV8 は定義と守りの中の1か所だけ');
  ok(branch[0].includes('migrateToV8(db, currentVersion)'));
  // 実行する文は addColumnIfMissing（重複列だけを無視）・列の確認（読み取りだけ）・`PRAGMA user_version = 8` だけ
  ok(/addColumnIfMissing\(db, sql\)/.test(fn[0]));
  // 書く文は2つだけ：`PRAGMA user_version = 8` と、書いた後の確認が欠けていた時の戻し `PRAGMA user_version = 7`（行を書く文は無い）
  deepEqual(fn[0].match(/db\.runAsync\([^)]*\)/g), ["db.runAsync('PRAGMA user_version = 8')", "db.runAsync('PRAGMA user_version = 7')"]);
  equal((check[0].match(/db\.\w+/g) ?? []).join(','), 'db.getAllAsync', '列の確認は読み取り（getAllAsync）だけ');
  equal((assertFn[0].match(/db\.\w+/g) ?? []).length, 0, 'assertV8ColumnsPresent は自分では db に触れない（missingV8Columns を呼ぶだけ）');
  ok(/PRAGMA table_info\(\$\{table\}\)/.test(check[0]));
  equal((code.match(/user_version = 8/g) ?? []).length, 1, '`user_version = 8` は1か所だけ');
  // 版 8 でも列を確かめる（N-2）：揃っていれば何も書かずに戻る・欠けていれば同じ手順で足し直す。守りを外した後も残す
  ok(/if \(fromVersion >= 8 && \(await missingV8Columns\(db\)\)\.length === 0\) return;/.test(fn[0]), '版 8 で18列が揃っていれば何も書かずに戻る');
  // 全部をトランザクションの中に・版を書く直前に「transaction の中にいること」「18列が全部あること」を確かめる
  ok(/withTransactionAsync\(async \(\) => \{[\s\S]*addColumnIfMissing[\s\S]*isInTransactionAsync[\s\S]*await assertV8ColumnsPresent\(db\);[\s\S]*PRAGMA user_version = 8[\s\S]*await assertV8ColumnsPresent\(db\);[\s\S]*PRAGMA user_version = 7[\s\S]*\}\);/.test(fn[0]));
  // v8 の段が migrateDatabase の最後の段
  equal(code.lastIndexOf('currentVersion <'), code.indexOf('if (currentVersion <= 8 &&') + 'if ('.length);
  // 表の作り直しの定義（v3）は変えていない：v8 の列を書いていない
  const v3 = code.match(/const TRIPS_V3_CREATE_SQL = `[\s\S]*?`;/);
  ok(v3 && !/rate_mode|auto_rate/.test(v3[0]));
});

/* ───────────── M-8 列の一覧の固定 ───────────── */

test('M-8：§7-1 の表の18列・`V8_COLUMNS` の18文・v8 の DB の `PRAGMA table_info` が、名前・型・順で1対1（notnull = 0・dflt_value = NULL・pk = 0）', async () => {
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
  // 表は #1〜#18 の順（#14〜#18 は trips の列）なので、表ごとに並べ直して比べる
  const byTable = (rows) => ['trips', 'conversion_history'].flatMap((t) => rows.filter((c) => c[0] === t));
  deepEqual(added, byTable(EXPECTED_V8));
  deepEqual(added, byTable(parsed));
  // v7 より増えた列は、この18個だけ（trips は 12 → 24 列、conversion_history は 14 → 20 列）
  equal(beforeInfo.trips.length, 12);
  equal(beforeInfo.conversion_history.length, 14);
  equal((await infoOf(db, 'trips')).length, 24);
  equal((await infoOf(db, 'conversion_history')).length, 20);
  // H-X18 の #12 は INTEGER・NULL 可・既定値なし・主キーでない（M-8）。#13 は TEXT
  const info = await infoOf(db, 'conversion_history');
  const offsetCol = info.find((c) => c.name === 'created_utc_offset_min');
  deepEqual([offsetCol.type, offsetCol.notnull, offsetCol.dflt_value, offsetCol.pk], ['INTEGER', 0, null, 0]);
  const zoneCol = info.find((c) => c.name === 'created_time_zone');
  deepEqual([zoneCol.type, zoneCol.notnull, zoneCol.dflt_value, zoneCol.pk], ['TEXT', 0, null, 0]);
  equal((await infoOf(db, 'exchange_rates')).length, 4);
});

/* ───────────── 前の Build へ戻した時：v8 の DB を v7 のコードが読み書きする（§7-5 の1・§7-7 の前提） ───────────── */

// `now` から作られる時刻の列（旅行の archiveTrip・updateTrip・記録の insert・markPurchased ほか）。秒をまたぐと食い違うので型だけ比べる
const TIME_KEYS = new Set(['created_at', 'updated_at', 'purchased_at', 'archived_at']);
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
  await v8.runAsync("UPDATE trips SET color = 'sea', cover_photo = 'trip-cover-' || id || '.jpg', cover_x = 0.25, cover_y = 0.75, cover_scale = 1.5");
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
    deepEqual(Object.values({ ...t, id: null }), new Array(1 + V8_TRIP_KEYS.length).fill(null), '新しい旅行');
  }
  for (const h of after.hist.filter((x) => !before.hist.some((b) => b.id === x.id))) {
    deepEqual(Object.values({ ...h, id: null }), new Array(1 + V8_HISTORY_KEYS.length).fill(null), '新しい記録（id と v8 の6列）');
  }
  // 旅行の行は旧 Build の許可リスト（updateTrip）で更新できる列だけが変わる：v8 の列を渡すと投げる（W-05 の許可リストのまま）
  await rejects(() => T.updateTrip(v8, 1, { rate_mode: 'manual' }), /not updatable/);
  await rejects(() => T.updateTrip(v8, 1, { auto_rate: 1 }), /not updatable/);
  await rejects(() => T.updateTrip(v8, 1, { cover_photo: null }), /not updatable/);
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

/* ───────────── 同時に2本走る（同じ接続）：版 8 なのに列が欠けた DB を作らない ───────────── */

const flatParams = (params) => (params.length === 1 && Array.isArray(params[0]) ? params[0] : params);
/**
 * 同じ接続（DatabaseSync）の上の、**本物の expo-sqlite と同じ形**の包み（`SQLiteDatabase.ts:140-149`：BEGIN も try の中・失敗で ROLLBACK。
 * `isInTransactionAsync` もある）。repo の互換層（`openExpoSqliteCompat`）は BEGIN が try の外で、本物とは違う。
 * `before(sql)` は各文の直前に呼ばれる（別の移行を割り込ませる点）。
 */
function sharedConnection(raw, before) {
  const db = {
    async execAsync(sql) {
      before?.(String(sql).trim());
      raw.exec(sql);
    },
    async runAsync(sql, ...params) {
      before?.(String(sql).trim());
      const r = raw.prepare(sql).run(...flatParams(params));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getFirstAsync(sql, ...params) {
      before?.(String(sql).trim());
      return raw.prepare(sql).get(...flatParams(params)) ?? null;
    },
    async getAllAsync(sql, ...params) {
      before?.(String(sql).trim());
      return raw.prepare(sql).all(...flatParams(params));
    },
    async isInTransactionAsync() {
      return raw.isTransaction;
    },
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
const missingV8Columns = (raw) =>
  EXPECTED_V8.filter(([t, c]) => !raw.prepare(`PRAGMA table_info(${t})`).all().some((r) => r.name === c)).map((e) => e[1]);

test('同時の呼び出し（同じ db の物）：1本にまとめる（流れる SQL は1本の時と同じ）・終われば外す（次はもう一度走る）・失敗も同じ Promise で、その後は走り直せる', async () => {
  const raw = newDb();
  await buildV7(raw);
  await seedV7(raw);
  const single = newDb();
  await buildV7(single);
  await seedV7(single);
  const one = logged(single);
  await migrateDatabase(one.db);

  const { db, log } = logged(raw);
  const [r1, r2] = await Promise.all([migrateDatabase(db), migrateDatabase(db)]);
  equal(r1, undefined);
  equal(r2, undefined);
  deepEqual(log, one.log, '同時に2本呼んでも、流れる SQL は1本の時と同じ');
  equal(await versionOf(raw), 8);
  // 終われば外れる：もう一度呼ぶと走る（版を読むだけ）
  log.length = 0;
  await migrateDatabase(db);
  deepEqual(log, VERIFY_ONLY_LOG);

  // 失敗：同じ Promise が両方に返り、失敗の後は外れて走り直せる
  const bad = newDb();
  await buildV7(bad);
  let failOnce = true;
  const flaky = {
    ...bad,
    async runAsync(sql, ...rest) {
      if (failOnce && String(sql).trim() === V8_COLUMNS[3]) {
        failOnce = false;
        throw new Error('disk I/O error');
      }
      return bad.runAsync(sql, ...rest);
    },
  };
  const results = await Promise.allSettled([migrateDatabase(flaky), migrateDatabase(flaky)]);
  deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  equal(await versionOf(bad), 7);
  await migrateDatabase(flaky);
  equal(await versionOf(bad), 8);
});

test('同時の呼び出し（別の db の物が同じ接続を共有）：割り込み点を全部試しても、「版 8 なのに列が欠けた DB」は0件・列が欠けたなら版は 7・次の起動で完成する', async () => {
  const kinds = new Map();
  let reproduced = 0;
  for (let k = 0; k <= V8_COLUMNS.length + 13; k++) {
    const raw = newDb();
    await buildV7(raw);
    await seedV7(raw);
    const before = await snapshot(raw);
    const rawDb = raw._raw;
    let n = 0;
    let started = false;
    let bPromise = null;
    const b = sharedConnection(rawDb);
    const a = sharedConnection(rawDb, () => {
      if (n++ === k && !started) {
        started = true;
        bPromise = migrateDatabase(b).catch((e) => e);
      }
    });
    const ra = await migrateDatabase(a).catch((e) => e);
    const rb = await bPromise;
    const v = rawDb.prepare('PRAGMA user_version').get().user_version;
    const missing = missingV8Columns(rawDb);
    equal(v === 8 && missing.length > 0, false, `k=${k}: 版 8 なのに列が欠けている ${JSON.stringify(missing)}（A: ${ra instanceof Error ? ra.message : '成功'} / B: ${rb instanceof Error ? rb.message : '成功'}）`);
    if (missing.length > 0) equal(v, 7, `k=${k}: 列が欠けているなら版は 7`);
    if (ra instanceof Error || rb instanceof Error) reproduced++;
    kinds.set(`版${v}・欠け${missing.length}`, (kinds.get(`版${v}・欠け${missing.length}`) ?? 0) + 1);
    // 次の起動（新しい接続の物）：重複を無視して完成する。既存の値は同じ
    await migrateDatabase(sharedConnection(rawDb));
    const after = await snapshot(raw);
    equal(await versionOf(raw), 8, `k=${k}: 次の起動で版 8`);
    deepEqual(missingV8Columns(rawDb), [], `k=${k}: 次の起動で18列が揃う`);
    assertPreserved(before, after, `k=${k}・次の起動: `);
  }
  // 割り込みで実際に失敗する点がある（本物の形の包みで、割り込みが効いている証拠。効いていなければこのテストは何も確かめていない）
  ok(reproduced > 0, '割り込みが1つも効いていない');
});

/* ───────────── N-4 列の名前は大文字小文字を区別せずに比べる／N-5 取りこぼしやすい所 ───────────── */

test('N-4：列の名前の大文字小文字が違っても「ある」と読む（RATE_MODE が先にある v7 → 成功・版 8・18列が揃う・既存の値が同じ）。全部が大文字の列の v8 も、足し直さず書く文が0', async () => {
  const db = newDb();
  await buildV7(db);
  await seedV7(db);
  const before = await snapshot(db);
  await db.execAsync('ALTER TABLE trips ADD COLUMN RATE_MODE TEXT'); // SQLite の列の名前は大文字小文字を区別しない（`rate_mode` を足すと duplicate）
  await db.runAsync("UPDATE trips SET RATE_MODE = 'auto' WHERE id = 1");
  equal(await versionOf(db), 7);
  await migrateDatabase(db); // 以前は「column is missing」で毎回の起動が落ちた
  equal(await versionOf(db), 8);
  const names = (await db.getAllAsync('PRAGMA table_info(trips)')).map((c) => c.name);
  equal(names.filter((n) => n.toLowerCase() === 'rate_mode').length, 1, '同じ列を2つ足さない');
  ok(names.includes('RATE_MODE'), '先にあった列の名前のまま');
  equal((await db.getFirstAsync('SELECT RATE_MODE FROM trips WHERE id = 1')).RATE_MODE, 'auto');
  const after = await snapshot(db);
  deepEqual(after.exchange_rates, before.exchange_rates);

  // 全部が大文字の列で作られた v8：版 8・列は揃っている → 守りが開いていても書く文は0（読み取りだけ）
  const up = newDb();
  await buildV7(up);
  for (const sql of V8_COLUMNS) await up.execAsync(sql.replace(/ADD COLUMN (\w+)/, (_, c) => `ADD COLUMN ${c.toUpperCase()}`));
  await up.execAsync('PRAGMA user_version = 8');
  const { db: w, log } = logged(up);
  await migrateDatabase(w);
  deepEqual(log, VERIFY_ONLY_LOG);
  equal(await versionOf(up), 8);
});

test('N-5：別の DB の移行は、別の db の移行が走っている間も走る（同じ db の物だけを1本にまとめる。全部の db で共有しない）', async () => {
  const a = newDb();
  const b = newDb();
  await buildV7(a);
  await buildV7(b);
  await seedV7(a);
  const [ra, rb] = await Promise.all([migrateDatabase(a), migrateDatabase(b)]);
  equal(ra, undefined);
  equal(rb, undefined);
  equal(await versionOf(a), 8);
  equal(await versionOf(b), 8, '別の db の移行が、先に始まった db の移行に吸われて走らなかった');
  // 3つの db・同じ db の2本ずつ：db ごとに1本・合わせて3回の移行
  const dbs = [newDb(), newDb(), newDb()];
  for (const d of dbs) await buildV7(d);
  await Promise.all(dbs.flatMap((d) => [migrateDatabase(d), migrateDatabase(d)]));
  for (const d of dbs) equal(await versionOf(d), 8);
});

test('N-5：版を書いた後の確認で18列が欠けていたら、版を 7 へ戻して**投げる**（成功を返さない）。戻す文は「版を書いた後」にだけ流れる', async () => {
  const raw = newDb();
  await buildV7(raw);
  await seedV7(raw);
  const log = [];
  let wrote = false;
  const lying = {
    ...raw,
    async runAsync(sql, ...rest) {
      log.push(String(sql).trim());
      if (String(sql).trim() === 'PRAGMA user_version = 8') wrote = true;
      return raw.runAsync(sql, ...rest);
    },
    // 版を書いた後の `table_info` だけが、v8 の列が見えない（同じ接続の別の処理の ROLLBACK で transaction が消えた状況の代わり）
    async getAllAsync(sql, ...rest) {
      const rows = await raw.getAllAsync(sql, ...rest);
      // 列の名前で見分ける（型は TEXT・REAL・INTEGER のどれでもよい。型の末尾で見分けると INTEGER の #12 が「見える」ままになり、この試験が黙って弱くなる）
      if (wrote && /^PRAGMA table_info\(/.test(String(sql).trim())) return rows.filter((r) => !V8_COLUMN_NAMES.has(r.name));
      return rows;
    },
  };
  await rejects(() => migrateDatabase(lying), /column is missing/);
  const iWrite = log.indexOf('PRAGMA user_version = 8');
  const iBack = log.indexOf('PRAGMA user_version = 7');
  ok(iWrite >= 0 && iBack > iWrite, `版を書いた後に 7 へ戻す: ${JSON.stringify(log.slice(-4))}`);
  equal(log.filter((l) => l === 'PRAGMA user_version = 7').length, 1);
  equal(await versionOf(raw), 7, '成功を返さず、版は 7');
  // 次の起動（正しい接続）で完成する
  await migrateDatabase(raw);
  equal(await versionOf(raw), 8);
  await assertV8Shape(raw, await v7Info());
});

/* ───────────── 守りは全部あるか全部無いか（HX-1-GUARD を半分だけ外した状態を通さない。このテストは守りを外した後も残る） ───────────── */

const TEST_FILE = /\.test\.mjs$/;
const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
function listSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (SOURCE_FILE.test(name) && !TEST_FILE.test(name)) out.push(full);
  }
  return out;
}
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const readAbs = (full) => readFileSync(full, 'utf8').replace(/\r\n/g, '\n');

test('守りは全部あるか全部無いか：schema.ts が options?.allowV8 を読むなら、判定の core・アプリの呼び出し・印が揃っている／読まないなら、どれも残っていない（半分だけ外すと落ちる）', async () => {
  const schema = stripComments(readSrc('./schema.ts'));
  const guardReads = /options\?\.allowV8/.test(schema);
  const core = existsSync(new URL('./v8-guard-core.ts', import.meta.url));
  const provider = stripComments(readSrc('../components/db-provider.native.tsx'));
  const srcFiles = listSources(join(REPO_ROOT, 'src'));
  const marker = 'HX-1-' + 'GUARD';
  const withMarker = srcFiles.filter((f) => readAbs(f).includes(marker)).map((f) => relative(REPO_ROOT, f));
  // 振る舞い：options を渡さずに v7 の DB へ流した時の版（守りがあれば 7・無ければ 8）
  const db = newDb();
  await buildV7(db);
  await S.migrateDatabase(db);
  const version = await versionOf(db);
  if (guardReads) {
    equal(version, 7, '守りの条件があるのに、options なしで v8 へ進んだ');
    ok(core, 'schema.ts の守りだけが残り、判定の core（v8-guard-core.ts）が無い：アプリは永久に v8 へ進めない');
    ok(/isV8Allowed\(SERVER_VARIANT, EMBEDDED_BUNDLE_ID\)/.test(provider) && /allowV8: ALLOW_V8/.test(provider), 'アプリの呼び出し元が守りの値を渡していない：アプリは永久に v8 へ進めない');
    ok(withMarker.length > 0, `守りの印（${marker}）が src に無い：外す時の検品で見つからない`);
  } else {
    equal(version, 8, '守りの条件が無いのに、options なしで v8 へ進まない');
    ok(!core, 'schema.ts の守りが無いのに v8-guard-core.ts が残っている');
    ok(!/allowV8|isV8Allowed|v8-guard-core|isV8VariantMismatch|readEmbeddedBundleId|HX-1 guard/.test(provider), 'schema.ts の守りが無いのに、アプリの呼び出し元に守りが残っている');
    deepEqual(withMarker, [], `守りを外したのに印（${marker}）が src に残っている`);
    const leftovers = [...srcFiles, ...['tools', 'scripts', 'modules'].flatMap((d) => listSources(join(REPO_ROOT, d)))]
      .filter((f) => /\ballowV8\b/.test(stripComments(readAbs(f))))
      .map((f) => relative(REPO_ROOT, f));
    deepEqual(leftovers, [], 'allowV8 が残っている');
  }
});
