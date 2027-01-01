/**
 * H-X18（2026-12-05 Human 決定）：v8 を11列から13列（`conversion_history.created_utc_offset_min` INTEGER・`created_time_zone` TEXT）にしたことと、旅行の色で14列・旅行の表紙で18列（`trips.color` TEXT）にしたことの、
 * **既存の利用者のデータを壊さない**ことの試験（非破壊の移行の確認は必須）。設計書 `hx18-design` §2・§6-1・§6-2。
 * 本物の `migrateDatabase`（`schema.ts`）を、本物の古い版の DB（`migrateDatabase(db)` が作る版 7）と、版 8 の11列の DB（開発用の端末の形。このファイルに手書きした11個の ALTER）へ掛ける。
 * 列の一覧・型・並びの固定（M-8）・失敗の巻き戻し（M-4）・16384通りの部分集合（M-5）は `schema-migration-v8.test.mjs`、版 8 の端末と守りは `schema-migration-v8-guard.test.mjs`・`-interleave.test.mjs`。
 *
 *  T-5  版 8 の14列の DB（表紙を足す前の DEV アプリ）：次の起動で表紙の4列だけが足され、ほかの全部の列の値が同じ
 *  T-4  版 8 の13列の DB（色を足す前の DEV アプリ）：次の起動で `color` と表紙の4列だけが足され、ほかの全部の列の値が同じ
 *  T-1  版 7 の実ファイルの DB（WAL・閉じて開き直す）→ 版 8（移行の後にも閉じて開き直してから比べる）：既存の全部の列が全行で**バイトの単位で同じ**（値・保存型 `typeof`・`quote`）・新しい2列は全行 NULL・
 *       予算の合計（本物の `getBudgetTotalsByTrip`・`getBudgetTotalsForTrip`。小数の基準通貨 EUR の旅行の最小単位の道を通る）・全端末の時刻帯での日付・時刻・CSV のバイトが移行の前後で同じ・新しく保存した行だけに時差が入り、旧い行へ書き戻さない
 *  T-2  版 8 の11列の DB（開発用の端末）：開くと足りない7列（#12〜#18）だけが足され（表の差がちょうど7列）、行を書く文が無く、**為替のスナップショットの全列（auto_rate・出所の4列）・金額・created_at が同じ**。
 *       2回目は何も書かない。守りが閉じている時は何も書かない。移行の前（11列）の保存は今までの INSERT で投げず、移行の後は v8 の INSERT で時差が入る（端末の時刻帯を固定した固定値：東京 +540・ホノルル −600）。
 *       **途中の失敗**（#12・#13・#14・#18 の ALTER・版の更新で投げる）：行・列・版が移行の前と同じ（トランザクションが戻る）→ 包みを外して再実行すると14列・旧い行は NULL
 *  T-3  版 7 のコードの SQL が18列の DB を読み書きしても、2列を変えない
 *
 * 確かめない範囲：実機の SQLite（expo-sqlite）。`node:sqlite` の上の互換層で、`withTransactionAsync` の排他の挙動は `-interleave.test.mjs`。
 */
import { deepEqual, equal, notEqual, ok, rejects } from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const S = await import('./schema.ts');
const H = await import('./queries/history.ts');
const DC = await import('../utils/history-date-core.ts');
const CSV = await import('../lib/csv-export-core.ts');
const { ja } = await import('../i18n/dict/ja.ts');
const { categoryLabelKey } = await import('../config/categories.ts');

/** 旅行の表紙（#15〜#18）。`schema.ts` の定数を借りず手で写す */
const COVER_COLS = ['cover_photo', 'cover_x', 'cover_y', 'cover_scale'];
const COVER_INFO = [['cover_photo', 'TEXT', 0, null, 0], ['cover_x', 'REAL', 0, null, 0], ['cover_y', 'REAL', 0, null, 0], ['cover_scale', 'REAL', 0, null, 0]];
const NEW_COLS = ['created_utc_offset_min', 'created_time_zone'];

/** 端末の時刻帯を一時的に替える（`process.env.TZ` は実行中に替えられる）。終わったら元に戻す */
async function withTz(zone, fn) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };

/** 版 8 の11列（H-X18 の前の形）。開発用の端末にある列。`schema.ts` の定数を借りず手で写す */
const V8_ELEVEN = [
  'ALTER TABLE trips ADD COLUMN rate_mode TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate REAL',
  'ALTER TABLE trips ADD COLUMN auto_rate_local TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_home TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_date TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_provider TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_fetched_at TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_source TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_date TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_provider TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_fetched_at TEXT',
];

const TABLES = ['exchange_rates', 'conversion_history', 'trips'];
const TRIP_COLS = 'id, name, base_currency, target_currency, manual_rate, budget_jpy, started_at, ended_at, is_active, created_at, updated_at, archived_at';
const HIST_COLS = 'id, currency, foreign_amount, jpy_amount, rate_used, trip_id, created_at, is_purchased, purchased_at, updated_at, memo, image_uri, entry_date, category';
const HIST_PROV = ', rate_source, rate_date, rate_provider, rate_fetched_at';
const TRIP_AUTO = ', rate_mode, auto_rate, auto_rate_local, auto_rate_home, auto_rate_date, auto_rate_provider, auto_rate_fetched_at';
const FETCHED = '2026-12-03T06:10:00.000Z';

const insertRow = (db, table, cols, row) => db.runAsync(`INSERT INTO ${table} (${cols}) VALUES (${row.map(() => '?').join(', ')})`, ...row);

/** 版 7 の記録・旅行（手動・国内・円以外の基準通貨・読めない通貨・アーカイブ・日付の境目・誤差の出る実数・空文字） */
async function seedV7(db) {
  const trips = [
    [1, '東京 trip', 'USD', 'JPY', 150.123456789, 100000.5, '2026-01-01', '2026-01-10', 1, '2026-01-01 00:00:00', '2026-01-02 00:00:00', null],
    [2, '国内', 'JPY', 'JPY', 0, 50000, null, null, 0, '2026-01-05 00:00:00', '2026-01-05 00:00:00', null],
    [3, 'EU', 'USD', 'EUR', 0.9234567891234567, 200, '2026-03-01', null, 0, '2026-03-01 09:00:00', '2026-03-02 09:00:00', null],
    [4, 'archived', 'KRW', 'JPY', 0.11, 0, null, null, 0, '2026-02-01 00:00:00', '2026-02-03 00:00:00', '2026-02-09 00:00:00'],
  ];
  for (const t of trips) await insertRow(db, 'trips', TRIP_COLS, t);
  const hist = [
    [1, 'USD', 12.5, 1876.5, 150.12, 1, '2026-12-05 14:59:59', 0, null, null, null, null, null, null],
    [2, 'EUR', 1234.5678, 1358.005, 150.0000000001, 1, '2026-12-05 15:00:00', 1, '2026-12-05 15:00:00', '2026-12-05 15:00:00', 'メモ（日本語）', 'file:///photos/a.jpg', '2026-12-05', 'food'],
    [3, 'KRW', 100, 11, 0.11, null, '2026-12-06 03:30:00', 0, null, '2026-12-06 04:00:00', '', null, null, null],
    [4, 'USD', 5, 750, 150, 999, '2026-03-08 07:00:00', 1, '2026-03-08 07:00:00', null, null, 'file:///photos/b.jpg', null, 'souvenir'],
    [5, 'EUR', 0.1 + 0.2, 0.30000000000000004 * 162.5, 162.5, 3, '2026-11-01 06:00:00', 0, null, null, 'x', null, '2026-11-01', null],
    [6, 'USD', 9007199254740991, 1e-7, 1e9, 2, '2026-12-31 23:59:59', 0, null, null, null, null, null, 'other'],
  ];
  for (const h of hist) await insertRow(db, 'conversion_history', HIST_COLS, h);
  await db.runAsync("INSERT INTO exchange_rates (currency, rate, updated_at) VALUES ('USD', 150.5, '2026-01-01 00:00:00')");
}

/** 版 8 の11列の端末の記録・旅行（為替のスナップショットの全列に NULL でない値を入れる） */
async function seedElevenColumns(db) {
  await insertRow(db, 'trips', TRIP_COLS + TRIP_AUTO, [1, 'ハワイ', 'USD', 'JPY', 150, 300000, '2026-12-01', null, 1, '2026-12-01 00:00:00', '2026-12-01 00:00:00', null, 'auto', 150.12345678901234, 'USD', 'JPY', '2026-12-02', 'frankfurter', FETCHED]);
  await insertRow(db, 'trips', TRIP_COLS + TRIP_AUTO, [2, '国内', 'JPY', 'JPY', 0, 50000, null, null, 0, '2026-01-05 00:00:00', '2026-01-05 00:00:00', null, 'manual', null, null, null, null, null, null]);
  // 旅行 3 は基準通貨が EUR（小数の基準通貨）：予算の合計が最小単位で足す道を通る
  await insertRow(db, 'trips', TRIP_COLS + TRIP_AUTO, [3, 'EU', 'USD', 'EUR', 0.9234567891234567, 200, null, null, 0, '2026-03-01 09:00:00', '2026-03-02 09:00:00', null, 'auto', 0.9234567891234567, 'USD', 'EUR', '2026-12-02', 'frankfurter', '2026-12-02T16:00:00.000Z']);
  const cols = HIST_COLS + HIST_PROV;
  const rows = [
    [1, 'USD', 12.5, 1876.5, 150.12345678901234, 1, '2026-12-05 14:59:59', 1, '2026-12-05 14:59:59', null, 'メモ', 'file:///a.jpg', '2026-12-05', 'food', 'auto', '2026-12-02', 'frankfurter', FETCHED],
    [2, 'EUR', 1234.5678, 1358.005, 1 / 3, 1, '2026-12-05 15:00:00', 0, null, null, null, null, null, 'souvenir', 'auto', '2026-12-02', 'frankfurter', '2026-12-02T16:00:00.000Z'],
    [3, 'USD', 10, 1500, 150, 1, '2026-12-06 03:30:00', 0, null, null, '', null, null, null, 'manual', null, null, null],
    [4, 'JPY', 100, 100, 1, 2, '2026-12-06 04:00:00', 1, '2026-12-06 04:00:00', null, null, null, null, null, 'none', null, null, null],
    [5, 'USD', 12.345, 11.4, 0.9234567891234567, 3, '2026-12-07 00:00:00', 0, null, null, null, null, null, null, null, null, null, null],
    [6, 'USD', 9007199254740991, 1e-7, 1e9, 1, '2026-12-31 23:59:59', 0, null, null, null, null, null, 'other', 'auto', '2026-12-31', 'frankfurter', '2026-12-31T00:00:00.000Z'],
  ];
  for (const r of rows) await insertRow(db, 'conversion_history', cols, r);
  await db.runAsync("INSERT INTO exchange_rates (currency, rate, updated_at) VALUES ('USD', 150.5, '2026-01-01 00:00:00')");
}

/** 版 7 の DB（本物の `migrateDatabase` が作る。守りが閉じているので版 7 のまま） */
async function openV7(file) {
  const db = openExpoSqliteCompat(file);
  await S.migrateDatabase(db);
  equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 7);
  return db;
}
/** 版 8 の11列の DB（開発用の端末の形） */
async function openElevenColumns() {
  const db = await openV7(':memory:');
  for (const sql of V8_ELEVEN) await db.runAsync(sql);
  await db.runAsync('PRAGMA user_version = 8');
  return db;
}

/** 実行した「書ける」文を残す（`runAsync`・`execAsync`）。読み取り（`getAllAsync`・`getFirstAsync`）は残さない */
function recordWrites(db) {
  const log = { statements: [], transactions: 0 };
  for (const name of ['runAsync', 'execAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.statements.push(String(sql).replace(/\s+/g, ' ').trim());
      return orig(sql, ...rest);
    };
  }
  const tx = db.withTransactionAsync.bind(db);
  db.withTransactionAsync = (fn) => {
    log.transactions += 1;
    return tx(fn);
  };
  return log;
}
const ROW_WRITES = /^(INSERT|UPDATE|DELETE|DROP|CREATE|REPLACE|VACUUM|REINDEX)\b/i;

/** 全表・全列を、値・保存型（typeof）・quote で取る（`deepEqual` は数を Object.is で比べる＝実数は誤差なし） */
async function fingerprint(db) {
  const out = {};
  for (const t of TABLES) {
    const info = await db.getAllAsync(`PRAGMA table_info(${t})`);
    const cols = info.map((c) => c.name);
    const sel = cols.map((c) => `"${c}" AS "v:${c}", typeof("${c}") AS "t:${c}", quote("${c}") AS "q:${c}"`).join(', ');
    out[t] = { cols, info, rows: await db.getAllAsync(`SELECT ${sel} FROM ${t} ORDER BY id`) };
  }
  out.seq = await db.getAllAsync('SELECT name, seq FROM sqlite_sequence ORDER BY name');
  out.master = await db.getAllAsync('SELECT type, name, tbl_name FROM sqlite_master ORDER BY type, name');
  out.version = (await db.getFirstAsync('PRAGMA user_version')).user_version;
  return out;
}

/** 前の全列が全行でバイトの単位で同じ・足された列は `added` の名前・順で、全行 NULL（typeof null・quote NULL）。表・索引・採番は増えない・変わらない */
function assertOnlyAdded(before, after, added, label = '') {
  for (const t of TABLES) {
    const addedHere = added[t] ?? [];
    deepEqual(after[t].cols, [...before[t].cols, ...addedHere], `${label}${t}: 列は ${addedHere.length} 個だけ末尾に増える`);
    equal(after[t].rows.length, before[t].rows.length, `${label}${t}: 行数`);
    // 既存の列の PRAGMA table_info（型・notnull・既定値・pk）も同じ
    deepEqual(after[t].info.slice(0, before[t].info.length), before[t].info, `${label}${t}: 既存の列の定義`);
    before[t].rows.forEach((row, i) => {
      for (const [k, v] of Object.entries(row)) deepEqual(after[t].rows[i][k], v, `${label}${t}[${i}].${k}`);
      for (const c of addedHere) {
        equal(after[t].rows[i][`v:${c}`], null, `${label}${t}[${i}].${c} は NULL`);
        equal(after[t].rows[i][`t:${c}`], 'null', `${label}${t}[${i}].${c} の保存型`);
        equal(after[t].rows[i][`q:${c}`], 'NULL');
      }
    });
  }
  deepEqual(after.seq, before.seq, `${label}sqlite_sequence`);
  deepEqual(after.master, before.master, `${label}表・索引の一覧`);
}

/** 新しい2列の定義：INTEGER・TEXT・NULL 可・既定値なし・主キーでない */
function assertNewColumnDefinitions(after, label = '') {
  const defs = after.conversion_history.info.filter((c) => NEW_COLS.includes(c.name)).map((c) => [c.name, c.type, c.notnull, c.dflt_value, c.pk]);
  deepEqual(defs, [['created_utc_offset_min', 'INTEGER', 0, null, 0], ['created_time_zone', 'TEXT', 0, null, 0]], `${label}新しい2列の定義`);
}

/** 画面・CSV が見る値：端末の時刻帯ごとの日付・時刻（全行）・予算の合計（SQL）・CSV のバイト */
async function derived(db) {
  const rows = await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
  const out = { keys: {}, totals: null, csv: null };
  for (const zone of ['Asia/Tokyo', 'Pacific/Honolulu', 'America/New_York', 'Asia/Kolkata', 'Pacific/Auckland']) {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      out.keys[zone] = rows.map((r) => [DC.rowToDateKey(r), DC.recordClock(r, DC.deviceOffsetMinutesAt)]);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  }
  out.totals = await db.getAllAsync('SELECT trip_id, is_purchased, COUNT(*) AS count, SUM(ROUND(jpy_amount)) AS total FROM conversion_history GROUP BY trip_id, is_purchased ORDER BY trip_id, is_purchased');
  // 本物の集計の関数（基準通貨が EUR の旅行は最小単位で足す道を通る。0桁の旅行は SQL のまま）
  out.totalsByTrip = [...(await H.getBudgetTotalsByTrip(db)).entries()].sort((a, b) => a[0] - b[0]);
  out.totalsForTrip = [];
  for (const t of await db.getAllAsync('SELECT id FROM trips ORDER BY id')) out.totalsForTrip.push([t.id, await H.getBudgetTotalsForTrip(db, t.id)]);
  const labels = CSV.csvLabelsFromTranslator((key) => ja[key]);
  out.csv = CSV.buildHistoryCsv(
    rows.map((row) => ({
      createdAt: row.created_at,
      entryDate: row.entry_date,
      category: row.category,
      memo: row.memo,
      isPurchased: (row.is_purchased ?? 0) === 1,
      currency: row.currency,
      foreignAmount: row.foreign_amount,
      jpyAmount: row.jpy_amount,
      rateUsed: row.rate_used,
      homeCurrency: 'JPY',
      ...DC.savedLocalCsvCells(row),
    })),
    { tripName: 'T', categoryLabelOf: (slug) => ja[categoryLabelKey(slug)], ...labels },
  );
  return out;
}

/* ───────────── T-1 版 7 の実ファイル → 版 8（18列） ───────────── */

test('T-1 版 7 の実ファイルの DB（WAL・閉じて開き直す）→ 版 8：既存の全列がバイトの単位で同じ・新しい列は全行 NULL・画面・予算・CSV の値が移行の前後で同じ', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hx18-mig-'));
  const file = join(dir, 'travelrate.db');
  let db = null;
  try {
    db = await openV7(file);
    equal((await db.getFirstAsync('PRAGMA journal_mode')).journal_mode, 'wal', '実ファイルの DB は WAL');
    await seedV7(db);
    const before = await fingerprint(db);
    const derivedBefore = await derived(db);
    equal(before.version, 7);
    equal(before.conversion_history.cols.length, 14);
    await db.closeAsync();
    db = null;

    // 開き直して移行（利用者がアプリを更新して開いた時）
    db = openExpoSqliteCompat(file);
    const log = recordWrites(db);
    await S.migrateDatabase(db, { allowV8: true });
    // 移行した接続の中の見え方ではなく、閉じて開き直した後のファイルの中身を比べる（コミットされて残っていること）
    await db.closeAsync();
    db = openExpoSqliteCompat(file);
    const after = await fingerprint(db);
    equal(after.version, 8);
    assertOnlyAdded(before, after, {
      trips: ['rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at', 'color', ...COVER_COLS],
      conversion_history: ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at', ...NEW_COLS],
    });
    assertNewColumnDefinitions(after);
    equal(after.conversion_history.cols.length, 20, '14＋6');
    // 書いた文は ALTER（V8_COLUMNS）と版の更新だけ。行を書く文が無い
    ok(log.statements.every((s) => /^ALTER TABLE (trips|conversion_history) ADD COLUMN \w+ (TEXT|REAL|INTEGER)$/.test(s) || s === 'PRAGMA user_version = 8'), log.statements.join('\n'));
    ok(!log.statements.some((s) => ROW_WRITES.test(s)));
    equal(log.statements.filter((s) => s.startsWith('ALTER')).length, S.V8_COLUMNS.length);
    equal(S.V8_COLUMNS.length, 18);

    // 画面・予算・CSV が見る値は移行の前後で同じ（時差が NULL の行は今の規則）
    const derivedAfter = await derived(db);
    deepEqual(derivedAfter.keys, derivedBefore.keys);
    deepEqual(derivedAfter.totals, derivedBefore.totals);
    deepEqual(derivedAfter.totalsByTrip, derivedBefore.totalsByTrip, '本物の getBudgetTotalsByTrip の値が同じ');
    deepEqual(derivedAfter.totalsForTrip, derivedBefore.totalsForTrip, '本物の getBudgetTotalsForTrip の値が同じ');
    // 小数の基準通貨 EUR の旅行（3）は、記録の jpy_amount（48.750000000000007）を最小単位で足した値 48.75（0桁の道〈SQL の ROUND〉なら 49 になる）：この道を通った証拠
    equal(derivedBefore.totalsByTrip.find(([id]) => id === 3)?.[1].candidateTotalJpy, 48.75, '最小単位の道（getBudgetTotalsByTrip）');
    equal(derivedBefore.totalsForTrip.find(([id]) => id === 3)?.[1].candidateTotalJpy, 48.75, '最小単位の道（getBudgetTotalsForTrip）');
    equal(derivedAfter.csv, derivedBefore.csv, 'CSV は全部 NULL の行ならバイトが同じ（2列を足さない・見出しも同じ）');
    ok(derivedAfter.csv.startsWith(`${ja['csv.header.savedAt']},`), '見出しの先頭は今まで通りの「保存日時」');
    notEqual(derivedAfter.keys['Asia/Tokyo'].join('|'), derivedAfter.keys['Pacific/Honolulu'].join('|'), '端末が変われば NULL の行の日付は変わる（今まで通り）');

    // 移行の後の保存：新しい行だけに時差が入り、旧い行へは書き戻さない
    await H.insertHistory(db, { currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: 1 }, 'new', undefined, true, null, MANUAL);
    const rows = await db.getAllAsync('SELECT id, created_utc_offset_min, created_time_zone, typeof(created_utc_offset_min) AS t FROM conversion_history ORDER BY id');
    equal(rows.length, 7);
    equal(rows.filter((r) => r.created_utc_offset_min !== null).length, 1, '時差が入るのは新しく保存した1件だけ（旧い行を補わない）');
    equal(rows[6].t, 'integer');
    for (const r of rows.slice(0, 6)) equal(r.created_time_zone, null);
    // 2回目の起動：何も書かない
    const second = recordWrites(db);
    await S.migrateDatabase(db, { allowV8: true });
    deepEqual(second.statements, []);
    equal(second.transactions, 0);
  } finally {
    if (db) await db.closeAsync();
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ───────────── T-2 版 8 の11列の端末 ───────────── */

test('T-2 版 8 の11列の DB（開発用の端末）：開くと足りない7列（時差・名前・色・表紙の4列）だけが足され、行は1バイトも変わらない（為替のスナップショット・金額・created_at）。版は 8 のまま', async () => {
  const db = await openElevenColumns();
  await seedElevenColumns(db);
  const before = await fingerprint(db);
  const derivedBefore = await derived(db);
  equal(before.version, 8);
  equal(before.conversion_history.cols.length, 18, '14＋出所の4列');
  deepEqual(before.trips.cols.slice(-7), ['rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at']);
  // 種が「全列に NULL でない値」を持つこと（持たないとバイト比較が空になる）
  const auto = before.conversion_history.rows[0];
  for (const c of ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at', 'jpy_amount', 'rate_used', 'created_at', 'memo', 'entry_date']) notEqual(auto[`t:${c}`], 'null', c);
  equal(before.trips.rows[0]['t:auto_rate'], 'real');

  const log = recordWrites(db);
  await S.migrateDatabase(db, { allowV8: true });
  const after = await fingerprint(db);
  equal(after.version, 8, '版は 8 のまま');
  assertOnlyAdded(before, after, { conversion_history: NEW_COLS, trips: ['color', ...COVER_COLS] });
  assertNewColumnDefinitions(after);
  equal(after.conversion_history.cols.length, 20);
  // 為替のスナップショットの全列（trips の7列・記録の出所の4列）と、金額・created_at が同じ（assertOnlyAdded が全列を比べた上で、名指しでも）
  after.trips.rows.forEach((row, i) => {
    for (const c of ['rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at']) {
      deepEqual([row[`v:${c}`], row[`t:${c}`], row[`q:${c}`]], [before.trips.rows[i][`v:${c}`], before.trips.rows[i][`t:${c}`], before.trips.rows[i][`q:${c}`]], `trips[${i}].${c}`);
    }
  });
  after.conversion_history.rows.forEach((row, i) => {
    for (const c of ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at', 'foreign_amount', 'jpy_amount', 'rate_used', 'created_at', 'purchased_at', 'entry_date']) {
      deepEqual([row[`v:${c}`], row[`t:${c}`], row[`q:${c}`]], [before.conversion_history.rows[i][`v:${c}`], before.conversion_history.rows[i][`t:${c}`], before.conversion_history.rows[i][`q:${c}`]], `conversion_history[${i}].${c}`);
    }
  });
  equal(after.trips.rows[0]['v:auto_rate'], 150.12345678901234);
  equal(after.conversion_history.rows[1]['v:jpy_amount'], 1358.005);
  equal(after.conversion_history.rows[1]['v:created_at'], '2026-12-05 15:00:00');

  // 実際に流れた文：行を書く文は無い。足したのは7列（表の差がちょうど7列）。ALTER はすべて V8_COLUMNS の文（重複列は無視される）
  ok(!log.statements.some((s) => ROW_WRITES.test(s)), log.statements.join('\n'));
  for (const s of log.statements) ok(s === 'PRAGMA user_version = 8' || S.V8_COLUMNS.includes(s), s);
  equal(log.transactions, 1);
  deepEqual(
    after.conversion_history.cols.filter((c) => !before.conversion_history.cols.includes(c)),
    NEW_COLS,
  );
  deepEqual(after.trips.cols, [...before.trips.cols, 'color', ...COVER_COLS], 'trips は色の1列と表紙の4列だけ');

  // 画面・予算・CSV の値も同じ
  const derivedAfter = await derived(db);
  deepEqual(derivedAfter, derivedBefore);
  // 小数の基準通貨 EUR の旅行（3）は記録の 11.4 を最小単位で足した値（0桁の道〈SQL の ROUND〉なら 11 になる）：この道を通った証拠
  equal(derivedBefore.totalsByTrip.find(([id]) => id === 3)?.[1].candidateTotalJpy, 11.4, '最小単位の道（getBudgetTotalsByTrip）');
  equal(derivedBefore.totalsForTrip.find(([id]) => id === 3)?.[1].candidateTotalJpy, 11.4, '最小単位の道（getBudgetTotalsForTrip）');

  // 2回目の起動：何も書かない（transaction も開かない。読み取りだけ）
  const second = recordWrites(db);
  await S.migrateDatabase(db, { allowV8: true });
  deepEqual(second.statements, [], '2回目は ALTER も版の更新も実行しない');
  equal(second.transactions, 0);
  deepEqual(await fingerprint(db), after);
  await db.closeAsync();
});

test('T-2 版 8 の11列の DB：守りが閉じている時は何も書かない（2列は足されない・版 8 のまま）', async () => {
  const db = await openElevenColumns();
  await seedElevenColumns(db);
  const before = await fingerprint(db);
  const log = recordWrites(db);
  await S.migrateDatabase(db); // 守りが閉じている（allowV8 を渡さない）
  deepEqual(log.statements, []);
  equal(log.transactions, 0);
  deepEqual(await fingerprint(db), before);
  await db.closeAsync();
});

test('T-2 版 8 の11列の DB への書き込み：移行の前は今までの INSERT（2列が無くても投げない）・移行の後は v8 の INSERT で時差が入る。旧い行は NULL のまま', async () => {
  const db = await openElevenColumns();
  await seedElevenColumns(db);
  const entry = { currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: 1 };
  // 移行の前（11列）：2列が無いので v8 の INSERT は使わず、今までの 10 列の INSERT（出所の列も書かない）。投げない
  equal(await H.hasHistoryV8Columns(db), false, '11列では v8 の列がそろっていない扱い');
  await H.insertHistory(db, entry, 'before', undefined, true, null, MANUAL);
  const pre = await db.getFirstAsync('SELECT * FROM conversion_history ORDER BY id DESC LIMIT 1');
  equal(pre.memo, 'before');
  equal(pre.rate_source, null, '11列の DB では出所を書かない（今までの INSERT）');
  ok(!('created_utc_offset_min' in pre));
  equal(pre.id, 7);
  // 移行
  await S.migrateDatabase(db, { allowV8: true });
  equal(await H.hasHistoryV8Columns(db), true);
  const migrated = await db.getFirstAsync('SELECT * FROM conversion_history WHERE id = 7');
  equal(migrated.created_utc_offset_min, null, '移行の前に保存した行は NULL のまま（補わない）');
  equal(migrated.created_time_zone, null);
  // 移行の後：v8 の INSERT（時差が入る）。端末の時刻帯を固定した固定値で比べる（実装と同じ式を期待値に使わない）：東京 +540・ホノルル −600（どちらも夏時間が無い）
  await withTz('Asia/Tokyo', () => H.insertHistory(db, entry, 'after', undefined, true, null, MANUAL));
  const post = await db.getFirstAsync('SELECT *, typeof(created_utc_offset_min) AS t FROM conversion_history ORDER BY id DESC LIMIT 1');
  equal(post.memo, 'after');
  equal(post.rate_source, 'manual');
  equal(post.t, 'integer');
  equal(post.created_utc_offset_min, 540, '東京の端末で保存した行の時差');
  ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(post.created_at), post.created_at);
  await withTz('Pacific/Honolulu', () => H.insertHistory(db, entry, 'after2', undefined, true, null, MANUAL));
  const post2 = await db.getFirstAsync('SELECT * FROM conversion_history ORDER BY id DESC LIMIT 1');
  equal(post2.memo, 'after2');
  equal(post2.created_utc_offset_min, -600, 'ホノルルの端末で保存した行の時差');
  const withOffset = await db.getAllAsync('SELECT id FROM conversion_history WHERE created_utc_offset_min IS NOT NULL');
  deepEqual(withOffset.map((r) => r.id), [8, 9], '時差が入るのは移行の後に保存した2件だけ');
  await db.closeAsync();
});

test('T-2 版 8 の11列の DB への移行の途中で投げる（#12・#13・#14・#18 の ALTER・版の更新）：行・列・版が移行の前と同じ（トランザクションが戻る）→ 包みを外して再実行すると14列・旧い行は NULL', async () => {
  const cases = [
    ['#12 の ALTER（created_utc_offset_min）', (s) => /^ALTER TABLE conversion_history ADD COLUMN created_utc_offset_min\b/.test(s)],
    ['#13 の ALTER（created_time_zone）', (s) => /^ALTER TABLE conversion_history ADD COLUMN created_time_zone\b/.test(s)],
    ['#14 の ALTER（color）', (s) => /^ALTER TABLE trips ADD COLUMN color\b/.test(s)],
    ['#18 の ALTER（cover_scale）', (s) => /^ALTER TABLE trips ADD COLUMN cover_scale\b/.test(s)],
    ['版の更新（PRAGMA user_version = 8）', (s) => s === 'PRAGMA user_version = 8'],
  ];
  for (const [label, failOn] of cases) {
    const db = await openElevenColumns();
    await seedElevenColumns(db);
    const before = await fingerprint(db);
    const derivedBefore = await derived(db);
    equal(before.version, 8);
    equal(before.conversion_history.cols.length, 18);
    let hit = 0;
    const flaky = {
      ...db,
      async runAsync(sql, ...rest) {
        if (failOn(String(sql).trim())) {
          hit += 1;
          throw new Error('disk I/O error');
        }
        return db.runAsync(sql, ...rest);
      },
    };
    await rejects(() => S.migrateDatabase(flaky, { allowV8: true }), /disk I\/O error/, label);
    equal(hit, 1, `${label}: 狙った文で1回だけ投げた`);
    // 行・列・版・採番・表の一覧が移行の前と同じ（途中まで足した列も戻る）
    deepEqual(await fingerprint(db), before, `${label}: 失敗の後は移行の前と同じ`);
    equal(await H.hasHistoryV8Columns(db), false, `${label}: 6列がそろっていない扱いのまま`);

    // 包みを外して再実行 → 18列・旧い行は全部 NULL・既存の値は同じ
    await S.migrateDatabase(db, { allowV8: true });
    const after = await fingerprint(db);
    equal(after.version, 8);
    assertOnlyAdded(before, after, { conversion_history: NEW_COLS, trips: ['color', ...COVER_COLS] }, `${label}・再実行: `);
    assertNewColumnDefinitions(after, `${label}・再実行: `);
    equal(after.conversion_history.cols.length, 20);
    deepEqual(await derived(db), derivedBefore, `${label}・再実行: 画面・予算・CSV の値が同じ`);
    await db.closeAsync();
  }
});

/* ───────────── T-4 版 8 の13列の端末（色を足す前の DEV アプリ） ───────────── */

/** #12・#13（色を足す前の版 8 の最後の2列）。`schema.ts` の定数を借りず手で写す */
const V8_TWELVE_THIRTEEN = [
  'ALTER TABLE conversion_history ADD COLUMN created_utc_offset_min INTEGER',
  'ALTER TABLE conversion_history ADD COLUMN created_time_zone TEXT',
];

/** 13列の全部に NULL でない値がある DB */
async function openThirteenColumns() {
  const db = await openElevenColumns();
  for (const sql of V8_TWELVE_THIRTEEN) await db.runAsync(sql);
  await seedElevenColumns(db);
  await db.runAsync("UPDATE conversion_history SET created_utc_offset_min = 540, created_time_zone = 'Asia/Tokyo' WHERE id <= 3");
  await db.runAsync("UPDATE conversion_history SET created_utc_offset_min = -600, created_time_zone = 'Pacific/Honolulu' WHERE id > 3");
  return db;
}

test('T-4 版 8 の13列の DB（今の DEV アプリ）→ 次の起動で color と表紙の4列だけが足され、ほかの全部の列の値がバイトの単位で同じ・版は 8 のまま・2回目は何も書かない', async () => {
  const db = await openThirteenColumns();
  const before = await fingerprint(db);
  const derivedBefore = await derived(db);
  equal(before.version, 8);
  equal(before.conversion_history.cols.length, 20);
  equal(before.trips.cols.length, 19);

  const log = recordWrites(db);
  await S.migrateDatabase(db, { allowV8: true });
  const after = await fingerprint(db);
  equal(after.version, 8);
  assertOnlyAdded(before, after, { trips: ['color', ...COVER_COLS] });
  deepEqual(after.trips.info.slice(-5).map((c) => [c.name, c.type, c.notnull, c.dflt_value, c.pk]), [['color', 'TEXT', 0, null, 0], ...COVER_INFO]);
  ok(!log.statements.some((s) => ROW_WRITES.test(s)), log.statements.join('\n'));
  equal(log.transactions, 1);
  deepEqual(await derived(db), derivedBefore);

  const second = recordWrites(db);
  await S.migrateDatabase(db, { allowV8: true });
  deepEqual(second.statements, []);
  equal(second.transactions, 0);
  await db.closeAsync();
});

test('T-4 版 8 の13列の DB：守りが閉じていれば足さない。#14 の ALTER で投げると移行の前と同じで、次の起動で足される', async () => {
  const db = await openThirteenColumns();
  const before = await fingerprint(db);
  await S.migrateDatabase(db);
  deepEqual(await fingerprint(db), before, '守りが閉じている時');
  const flaky = {
    ...db,
    async runAsync(sql, ...rest) {
      if (String(sql).trim() === 'ALTER TABLE trips ADD COLUMN color TEXT') throw new Error('disk I/O error');
      return db.runAsync(sql, ...rest);
    },
  };
  await rejects(() => S.migrateDatabase(flaky, { allowV8: true }), /disk I\/O error/);
  deepEqual(await fingerprint(db), before, '失敗の後');
  await S.migrateDatabase(db, { allowV8: true });
  assertOnlyAdded(before, await fingerprint(db), { trips: ['color', ...COVER_COLS] });
  await db.closeAsync();
});

/* ───────────── T-5 版 8 の14列の端末（表紙を足す前の DEV アプリ） ───────────── */

/** 14列の全部に NULL でない値がある DB（表紙を足す前の版） */
async function openFourteenColumns() {
  const db = await openThirteenColumns();
  await db.runAsync('ALTER TABLE trips ADD COLUMN color TEXT');
  await db.runAsync("UPDATE trips SET color = CASE id % 2 WHEN 0 THEN 'sand' ELSE 'forest' END");
  return db;
}

test('T-5 版 8 の14列の DB（今の DEV アプリ）→ 次の起動で表紙の4列だけが足され、ほかの全部の列の値がバイトの単位で同じ・版は 8 のまま・旅行は表紙なし・2回目は何も書かない', async () => {
  const db = await openFourteenColumns();
  const before = await fingerprint(db);
  const derivedBefore = await derived(db);
  equal(before.trips.cols.length, 20);

  // 守りが閉じていれば足さない
  await S.migrateDatabase(db);
  deepEqual(await fingerprint(db), before, '守りが閉じている時');
  // 4列の途中で止まったら移行の前と同じ
  for (const name of COVER_COLS) {
    const flaky = {
      ...db,
      async runAsync(sql, ...rest) {
        if (String(sql).startsWith(`ALTER TABLE trips ADD COLUMN ${name} `)) throw new Error('disk I/O error');
        return db.runAsync(sql, ...rest);
      },
    };
    await rejects(() => S.migrateDatabase(flaky, { allowV8: true }), /disk I\/O error/);
    deepEqual(await fingerprint(db), before, `${name} の失敗の後`);
  }

  const log = recordWrites(db);
  await S.migrateDatabase(db, { allowV8: true });
  const after = await fingerprint(db);
  equal(after.version, 8);
  assertOnlyAdded(before, after, { trips: COVER_COLS });
  deepEqual(after.trips.info.slice(-4).map((c) => [c.name, c.type, c.notnull, c.dflt_value, c.pk]), COVER_INFO);
  ok(!log.statements.some((s) => ROW_WRITES.test(s)), log.statements.join('\n'));
  equal(log.transactions, 1);
  deepEqual(await derived(db), derivedBefore);
  const covers = await db.getAllAsync('SELECT cover_photo, cover_x, cover_y, cover_scale FROM trips');
  ok(covers.length > 0 && covers.every((r) => Object.values(r).every((v) => v === null)));

  const second = recordWrites(db);
  await S.migrateDatabase(db, { allowV8: true });
  deepEqual(second.statements, []);
  equal(second.transactions, 0);
  await db.closeAsync();
});

/* ───────────── T-3 版 7 のコードの SQL が18列の DB を読み書きしても ───────────── */

test('T-3 版 7 のコード（10列の INSERT・UPDATE・SELECT *）が18列の DB を読み書きしても、2列を変えない・投げない', async () => {
  const db = await openElevenColumns();
  await seedElevenColumns(db);
  await S.migrateDatabase(db, { allowV8: true });
  // 時差のある行を1件（v8 の INSERT）
  await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: 1 }, 'v8', undefined, false, null, MANUAL);
  const saved = await db.getFirstAsync('SELECT * FROM conversion_history ORDER BY id DESC LIMIT 1');
  notEqual(saved.created_utc_offset_min, null);
  // 版 7 のコードの 10 列の INSERT・購入の切り替えの UPDATE・SELECT *
  await db.runAsync(
    `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'USD', 1, 150, 150, 1, 'v7', null, 0, null, null,
  );
  const legacy = await db.getFirstAsync('SELECT * FROM conversion_history ORDER BY id DESC LIMIT 1');
  equal(legacy.created_utc_offset_min, null);
  equal(legacy.created_time_zone, null);
  await H.markPurchased(db, saved.id, true);
  const afterToggle = await db.getFirstAsync('SELECT * FROM conversion_history WHERE id = ?', saved.id);
  equal(afterToggle.created_utc_offset_min, saved.created_utc_offset_min, '購入の切り替えは時差を変えない');
  equal(afterToggle.created_time_zone, saved.created_time_zone);
  equal(afterToggle.created_at, saved.created_at);
  await db.closeAsync();
});
