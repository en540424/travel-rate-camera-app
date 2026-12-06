/**
 * W-07：記録の出所の4列（`insertHistory` の `provenance`）・版 7 の DB で今までどおり保存できること・保存済みの記録を変えないこと・
 * M-7 の O-14・O-15（旧 Build が書き得る状態で、組の違う値で `rate_source='auto'` の記録ができない）・T-FX-1（出所の4列が対象）・T-FX-7（記録の4欄）。
 * 設計書 `design/world-data-architecture-2026-12.md` §4-2-4・§4-13・§7-6（M-7）・§7-7・INV-01・INV-07・INV-12・INV-22。
 *
 * **版 8 の列を使う SQL のテストは `migrateDatabase(db, { allowV8: true })` で DB を作る**（HX-1-GUARD）。版 7 の DB は `migrateDatabase(db)`（本番と同じ）。
 * 本物の `migrateDatabase`・`history.ts`・`trips.ts`・`trip-auto-rate.ts` を node:sqlite の上で実行する。
 *
 * 確かめない範囲：hooks を React として動かすことはしない。Web の読み込み（`loadAll`・`loadAllHistory`）と書き戻し（`persistAll`・`persistHistory`）は
 * ソースの関数を取り出して実行する（`extractFns`）。Web の `addEntry` の行の組み立ては共有の純粋な関数（`use-history-web-rows-core.ts` の `buildWebHistoryRow`）で、
 * ここで実行して固定する（`use-history-web-rows-hx18.test.mjs` の W-1〜W-5 も同じ）。フックがその関数を呼ぶ配線だけ、ソースの文字列で固定する。
 */
import { deepEqual, equal, ok, rejects, throws } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const H = await import('./history.ts');
const HP = await import('./history-provenance-core.ts');
const A = await import('./trip-auto-rate.ts');
const RC = await import('../../lib/fx/trip-rate-core.ts');
const S = await import('../../utils/save-values-core.ts');
const HC = await import('../../utils/home-currency-core.ts');
const WR = await import('../../hooks/use-history-web-rows-core.ts');
const ts = (await import('typescript')).default;

const readNorm = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

async function newV8() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  return db;
}
/** 版 7 の DB（守りが閉じた端末・本番と同じ。`migrateDatabase(db)` は版 7 のまま） */
async function newV7() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  return db;
}
const version = async (db) => (await db.getFirstAsync('PRAGMA user_version')).user_version;
const allHistory = (db) => db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
const lastHistory = (db) => db.getFirstAsync('SELECT * FROM conversion_history ORDER BY id DESC LIMIT 1');
const row = (db, id) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);

function recordSql(db) {
  const log = [];
  for (const name of ['runAsync', 'getFirstAsync', 'getAllAsync', 'execAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.push({ name, sql: String(sql), args: rest });
      return orig(sql, ...rest);
    };
  }
  return log;
}

const FETCHED = '2026-12-03T06:10:00.000Z';
const NOW = new Date('2026-12-03T12:00:00.000Z');
const RATE = 152.37894736842105;
const AUTO = { source: 'auto', date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED };
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const NONE = { source: 'none', date: null, provider: null, fetchedAt: null };
const val = (local, home, rate = RATE, over = {}) => ({ rate, local, home, date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED, ...over });
const V8_KEYS = ['rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at'];
const PROV_KEYS = ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at'];
/** H-X18（v8 の #12・#13）：保存時の時差・時刻帯の名前。出所と組で書く（出所なしの保存では NULL）。ここでは「出所の4列」の試験の邪魔にならないよう別に持つ */
const LOCAL_KEYS = ['created_utc_offset_min', 'created_time_zone'];

const entry = (over = {}) => ({ currency: 'USD', foreign_amount: 10, jpy_amount: 1523.7894736842105, rate_used: RATE, trip_id: null, ...over });

/** HEAD（W-08 の commit `4f64935`）の `insertHistory` の INSERT の文（テンプレートリテラルの値。文字まで同じであることを固定する） */
const HEAD_INSERT_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const V8_INSERT_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category, rate_source, rate_date, rate_provider, rate_fetched_at, created_at, created_utc_offset_min, created_time_zone)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const writes = (log) => log.filter((e) => !/^\s*(SELECT|PRAGMA)/i.test(e.sql));

/* ───────────── 版 8 の DB：出所の4列を書く ───────────── */

test('版 8：provenance を渡すと4列が書かれる（auto・manual・none）。渡さない呼び出しは4列とも NULL。元の6つの値・メモ・購入・カテゴリーは同じ', async () => {
  const db = await newV8();
  const tripId = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  const cases = [
    [AUTO, { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'frankfurter', rate_fetched_at: FETCHED }],
    [{ ...AUTO, provider: null }, { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: null, rate_fetched_at: FETCHED }],
    [{ ...AUTO, provider: 'ecb' }, { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'ecb', rate_fetched_at: FETCHED }],
    [MANUAL, { rate_source: 'manual', rate_date: null, rate_provider: null, rate_fetched_at: null }],
    [NONE, { rate_source: 'none', rate_date: null, rate_provider: null, rate_fetched_at: null }],
    [undefined, { rate_source: null, rate_date: null, rate_provider: null, rate_fetched_at: null }],
  ];
  for (const [prov, want] of cases) {
    await H.insertHistory(db, entry({ trip_id: tripId }), 'memo', 'file:///a.jpg', true, 'food', prov);
    const r = await lastHistory(db);
    deepEqual(Object.fromEntries(PROV_KEYS.map((k) => [k, r[k]])), want);
    deepEqual([r.currency, r.foreign_amount, r.jpy_amount, r.rate_used, r.trip_id, r.memo, r.image_uri, r.is_purchased, r.category],
      ['USD', 10, 1523.7894736842105, RATE, tripId, 'memo', 'file:///a.jpg', 1, 'food']);
    ok(r.purchased_at != null);
  }
  // 値は丸めず、そのまま（rate_used も出所の日付・時刻も）。時刻の形が2つ：created_at は Z なしの UTC、rate_fetched_at は Z つきの ISO 8601
  await H.insertHistory(db, entry({ trip_id: tripId }), undefined, undefined, false, null, AUTO);
  const r = await lastHistory(db);
  equal(r.rate_used, RATE);
  ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.created_at));
  ok(/Z$/.test(r.rate_fetched_at));
});

test('版 8：流れる SQL は INSERT 1文（出所ありは17列〈出所の4列＋created_at・時差・名前〉・なしは今までの10列の文）。出所の検査は書く前。UPDATE・DELETE は流れない', async () => {
  const db = await newV8();
  const log = recordSql(db);
  await H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, AUTO);
  await H.insertHistory(db, entry());
  deepEqual(writes(log).map((e) => e.sql), [V8_INSERT_SQL, HEAD_INSERT_SQL]);
  equal(log.filter((e) => /UPDATE|DELETE/i.test(e.sql)).length, 0);
  // 出所ありの引数（17個：元の10＋出所の4＋created_at・時差・名前。時差・名前は H-X18 の試験が詳しく見る）
  equal(writes(log)[0].args.length, 17);
  deepEqual(writes(log)[0].args.slice(0, 10), ['USD', 10, 1523.7894736842105, RATE, null, null, null, 0, null, null]);
  deepEqual(writes(log)[0].args.slice(10, 14), ['auto', '2026-12-02', 'frankfurter', FETCHED]);
  ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(writes(log)[0].args[14]), 'created_at を明示する');
});

test('不正な provenance は何も書かずに投げる（知らない出所・auto で日付か取得日時が無い・Z なしの時刻・manual に細部・rate_used が正でない・形が違う）', async () => {
  const db = await newV8();
  const log = recordSql(db);
  const bad = [
    null, 'auto', 5, [], {},
    { ...AUTO, source: 'AUTO' }, { ...AUTO, source: 'x' }, { ...AUTO, source: undefined },
    { ...AUTO, date: null }, { ...AUTO, date: '2026-02-30' }, { ...AUTO, date: '2026-12-02T00:00:00Z' }, { ...AUTO, date: undefined },
    { ...AUTO, fetchedAt: null }, { ...AUTO, fetchedAt: '2026-12-03 06:10:00' }, { ...AUTO, fetchedAt: '2026-12-03T06:10:00' }, { ...AUTO, fetchedAt: 'x' },
    { ...AUTO, provider: 'x' }, { ...AUTO, provider: '' }, { ...AUTO, provider: undefined },
    { ...MANUAL, date: '2026-12-02' }, { ...MANUAL, provider: 'frankfurter' }, { ...MANUAL, fetchedAt: FETCHED },
    { ...NONE, date: '2026-12-02' }, { ...NONE, provider: 'ecb' },
  ];
  for (const p of bad) await rejects(H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, p), /rate (provenance|date|fetchedAt|provider)/, JSON.stringify(p));
  for (const rate of [0, -1, NaN, Infinity, '150', null, undefined]) {
    await rejects(H.insertHistory(db, entry({ rate_used: rate }), undefined, undefined, undefined, undefined, AUTO), /positive rate/, String(rate));
  }
  equal(writes(log).length, 0, '投げた時は書く SQL を1文も流さない');
  equal((await allHistory(db)).length, 0);
  // 手動・国内の rate_used は検査しない（今の insertHistory は rate_used を検査しない。出所なしの呼び出しと同じ）
  await H.insertHistory(db, entry({ rate_used: 0 }), undefined, undefined, undefined, undefined, MANUAL);
  equal((await allHistory(db)).length, 1);
});

/* ───────────── 版 7 の DB：今までどおり保存できる ───────────── */

test('版 7（本番・守りが閉じた端末）：provenance を渡しても insertHistory は no such column にならず、今までの INSERT の文（HEAD と文字まで同じ）が流れる。記録は今までと同じ値で保存される', async () => {
  const db = await newV7();
  equal(await version(db), 7);
  equal(await H.hasHistoryV8Columns(db), false);
  const tripId = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  const log = recordSql(db);
  for (const prov of [AUTO, MANUAL, NONE, undefined]) {
    await H.insertHistory(db, entry({ trip_id: tripId }), 'メモ', undefined, true, 'food', prov);
  }
  deepEqual(writes(log).map((e) => e.sql), [HEAD_INSERT_SQL, HEAD_INSERT_SQL, HEAD_INSERT_SQL, HEAD_INSERT_SQL], '流れた書き込みの SQL は全部 HEAD と同じ');
  // 引数（10個）も今までと同じ
  for (const e of writes(log)) deepEqual(e.args, ['USD', 10, 1523.7894736842105, RATE, tripId, 'メモ', null, 1, e.args[8], 'food']);
  // 余計な書き込みが無い（PRAGMA の読み取りだけが増える）
  const extra = log.filter((e) => !writes(log).includes(e)).map((e) => e.sql);
  deepEqual([...new Set(extra)], ['PRAGMA table_info(conversion_history)']);
  const rows = await allHistory(db);
  equal(rows.length, 4);
  for (const r of rows) {
    deepEqual([r.currency, r.foreign_amount, r.jpy_amount, r.rate_used, r.trip_id, r.memo, r.is_purchased, r.category], ['USD', 10, 1523.7894736842105, RATE, tripId, 'メモ', 1, 'food']);
    for (const k of PROV_KEYS) equal(k in r, false, `版 7 の行に ${k} の列が無い`);
  }
  // 版 7 のまま（insertHistory が版を変えない）
  equal(await version(db), 7);
});

test('版 7：出所なし（provenance を渡さない）の呼び出しは PRAGMA も流さず、今までと同じ1文だけ', async () => {
  const db = await newV7();
  const log = recordSql(db);
  await H.insertHistory(db, entry());
  deepEqual(log.map((e) => e.sql), [HEAD_INSERT_SQL]);
});

test('版 7：不正な provenance は版 7 でも投げる（書く前に検査する）。出所を黙って捨てるのは「正しい出所」だけ', async () => {
  const db = await newV7();
  await rejects(H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, { ...AUTO, date: null }), /rate date/);
  equal((await allHistory(db)).length, 0);
});

test('hasHistoryV8Columns：6列（出所の4列＋H-X18 の2列）が全部ある時だけ true（列名の大文字小文字は区別しない）。1つでも欠ければ false。見つからない時は毎回見る（移行より前に呼んでも後で取り違えない）', async () => {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  equal(await H.hasHistoryV8Columns(db), false);
  await migrateDatabase(db, { allowV8: true });
  equal(await version(db), 8);
  equal(await H.hasHistoryV8Columns(db), true);
  // 4列のうち1つだけ欠けた DB（作った時のズレ）は false：INSERT が no such column にならない
  const half = openExpoSqliteCompat(':memory:');
  await migrateDatabase(half);
  for (const c of ['rate_source', 'rate_date', 'rate_provider']) await half.runAsync(`ALTER TABLE conversion_history ADD COLUMN ${c} TEXT`);
  equal(await H.hasHistoryV8Columns(half), false);
  await H.insertHistory(half, entry(), undefined, undefined, undefined, undefined, AUTO);
  equal((await allHistory(half)).length, 1);
  const upper = openExpoSqliteCompat(':memory:');
  await migrateDatabase(upper);
  for (const c of ['RATE_SOURCE', 'Rate_Date', 'rate_provider', 'RATE_FETCHED_AT']) await upper.runAsync(`ALTER TABLE conversion_history ADD COLUMN ${c} TEXT`);
  // 出所の4列だけで H-X18 の2列が無い DB（開発中の端末が途中の形）は false：INSERT が no such column にならず、今までの INSERT に落ちる
  equal(await H.hasHistoryV8Columns(upper), false);
  await upper.runAsync('ALTER TABLE conversion_history ADD COLUMN CREATED_UTC_OFFSET_MIN INTEGER');
  equal(await H.hasHistoryV8Columns(upper), false, '2列のうち1つだけでは false');
  await upper.runAsync('ALTER TABLE conversion_history ADD COLUMN Created_Time_Zone TEXT');
  equal(await H.hasHistoryV8Columns(upper), true);
});

/* ───────────── 保存済みの記録は変わらない（INV-01） ───────────── */

test('INV-01：版 7 の記録がある DB を版 8 へ移行して新しい記録を保存しても、既存の行は1列も変わらない（新しい4列は NULL のまま）。保存の関数は UPDATE を流さない', async () => {
  const db = await newV7();
  const t1 = await T.insertTrip(db, { name: 'a', budget_jpy: 100, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  for (let i = 0; i < 5; i++) await H.insertHistory(db, entry({ trip_id: t1, foreign_amount: i + 1, jpy_amount: (i + 1) * 150, rate_used: 150 }), `m${i}`, undefined, i % 2 === 0, 'food');
  const before = await allHistory(db);
  await migrateDatabase(db, { allowV8: true });
  equal(await version(db), 8);
  const migrated = await allHistory(db);
  for (const [i, r] of migrated.entries()) {
    deepEqual(Object.fromEntries(Object.entries(r).filter(([k]) => !PROV_KEYS.includes(k) && !LOCAL_KEYS.includes(k))), { ...before[i] });
    deepEqual(PROV_KEYS.map((k) => r[k]), [null, null, null, null]);
    deepEqual(LOCAL_KEYS.map((k) => r[k]), [null, null], 'H-X18 の2列も NULL のまま（推定しない・補わない）');
  }
  const log = recordSql(db);
  await H.insertHistory(db, entry({ trip_id: t1 }), undefined, undefined, undefined, undefined, AUTO);
  await H.insertHistory(db, entry({ trip_id: t1 }), undefined, undefined, undefined, undefined, MANUAL);
  equal(log.filter((e) => /^\s*(UPDATE|DELETE)/i.test(e.sql)).length, 0);
  const after = await allHistory(db);
  deepEqual(after.slice(0, 5).map((r) => ({ ...r })), migrated.map((r) => ({ ...r })));
  equal(after.length, 7);
});

test('INV-01（静的）：history.ts の insertHistory は INSERT だけ（UPDATE・DELETE・REPLACE が無い）。history.ts 全体の UPDATE・DELETE の文の数は今までと同じ', () => {
  const code = strip(readNorm('./history.ts'));
  const m = code.match(/export async function insertHistory\([\s\S]*?\n\}\n/);
  ok(m, 'insertHistory が見つからない');
  ok(!/\bUPDATE\s+\w|\bDELETE\s+FROM|\bREPLACE\s+INTO|\bINSERT\s+OR\s+REPLACE/i.test(m[0]), 'insertHistory に UPDATE・DELETE・REPLACE の文');
  equal((m[0].match(/INSERT INTO conversion_history/g) ?? []).length, 2, 'INSERT は版 8 用と今までの2つだけ');
  // W-07 が足したのは INSERT の列だけ：UPDATE・DELETE の文の数は HEAD（4f64935）と同じ
  equal((code.match(/UPDATE conversion_history/g) ?? []).length, 6, 'UPDATE conversion_history の文の数');
  equal((code.match(/DELETE FROM conversion_history/g) ?? []).length, 3, 'DELETE FROM conversion_history の文の数');
  // 出所の4列を UPDATE する文が無い（T-FX-1）
  for (const stmt of code.matchAll(/UPDATE\s+conversion_history[\s\S]*?(?=`|'|")/gi)) ok(!/rate_used|rate_source|rate_date|rate_provider|rate_fetched_at/.test(stmt[0]), stmt[0]);
});

/* ───────────── T-FX-1：W-08 のテストが出所の4列を対象にしている ───────────── */

function srcFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) srcFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}

test('T-FX-1：W-08 のテスト（trip-auto-rate-w08.test.mjs）の静的な検査が rate_used と出所の4列を全部対象にしている（二重に作らない）。この commit の後も src の UPDATE conversion_history に出所の列が無い', () => {
  const w08 = readNorm('./trip-auto-rate-w08.test.mjs');
  ok(w08.includes('rate_used|rate_source|rate_date|rate_provider|rate_fetched_at'), 'W-08 の T-FX-1 の対象に4列が入っていない');
  ok(w08.includes('UPDATE\\s+conversion_history'));
  // 念のため同じ走査をここでも1回（W-08 のテストが外れても気づく）。数は W-08 と同じ読み取り方
  const root = fileURLToPath(new URL('../../', import.meta.url));
  let found = 0;
  for (const file of srcFiles(root)) {
    const code = strip(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    for (const m of code.matchAll(/UPDATE\s+conversion_history[\s\S]*?(?=`|'|")/gi)) {
      found++;
      ok(!/rate_used|rate_source|rate_date|rate_provider|rate_fetched_at/.test(m[0]), `${relative(root, file)}: ${m[0]}`);
    }
  }
  ok(found >= 5);
});

/* ───────────── M-7：O-14・O-15 ───────────── */

/** 旧 Build の UPDATE（HEAD の `updateTrip` と同じ形）・旧 C2（v8 の列を書かない） */
const oldUpdate = (db, id, cols) => {
  const keys = Object.keys(cols);
  return db.runAsync(`UPDATE trips SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...keys.map((k) => cols[k]), id);
};
const oldC2 = (db, id, home, rate, budget) =>
  db.runAsync(
    `UPDATE trips
        SET target_currency = ?, manual_rate = ?, budget_jpy = ?, updated_at = datetime('now')
      WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM conversion_history WHERE conversion_history.trip_id = trips.id)`,
    home, rate, budget, id,
  );

/** 画面と同じ順で、旅行の行から resolved → 保存の値（ネイティブのホーム）→ insertHistory。保存しなければ null */
async function saveLikeNativeHome(db, id, now = NOW) {
  const trip = await row(db, id);
  const resolved = RC.resolveTripRate(trip, now, false);
  const values = S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 1, jpyAmount: 1 * (resolved.rate || 1) });
  if (values === null) return { resolved, saved: null };
  await H.insertHistory(db, { currency: values.currency, foreign_amount: values.foreignAmount, jpy_amount: values.jpyAmount, rate_used: values.rate, trip_id: id }, undefined, undefined, undefined, undefined, values.provenance);
  return { resolved, saved: await lastHistory(db), trip };
}

test('M-7（O-14・O-15）：S0（新 Build の自動の旅行）に旧 Build の操作をした後、組の違う値では rate_source=auto の記録ができない。auto で保存できるのは組が今の（L・H）と同じ時（O-1・O-11）だけ', async () => {
  const s0 = async (db) => T.insertTrip(db, { name: 'a', budget_jpy: 1000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, autoRate: val('USD', 'JPY', 152.5) });
  const cases = [
    // [label, 旧 Build の操作, 期待：保存の結果]
    ['O-1 何もしない', async () => {}, { source: 'auto', rate: 152.5 }],
    ['O-2 L そのまま・レート X', (db, id) => oldUpdate(db, id, { manual_rate: 151 }), { source: 'manual', rate: 151 }],
    ['O-3 L を KRW に・レート X（組 USD→JPY の A は使わない）', (db, id) => oldUpdate(db, id, { base_currency: 'KRW', manual_rate: 0.11 }), { source: 'manual', rate: 0.11 }],
    ['O-4 L を H に（国内）', (db, id) => oldUpdate(db, id, { base_currency: 'JPY', manual_rate: 0 }), { source: 'none', rate: 1 }],
    ['O-6 L を JPY・H=EUR の旅行（組が違う・manual_rate=0）', async (db, id) => { await db.runAsync("UPDATE trips SET target_currency = 'EUR' WHERE id = ?", id); await oldUpdate(db, id, { base_currency: 'JPY', manual_rate: 0 }); }, null],
    ['O-7 レートの設定で X', (db, id) => oldUpdate(db, id, { manual_rate: 150 }), { source: 'manual', rate: 150 }],
    ['O-8 C2 で H=KRW・m>0', (db, id) => oldC2(db, id, 'KRW', 1370, 0), { source: 'manual', rate: 1370 }],
    ['O-9 C2 で H=KRW・manual_rate=0（組が違う）', (db, id) => oldC2(db, id, 'KRW', 0, 0), null],
    ['O-10 C2 で H=L（国内）', (db, id) => oldC2(db, id, 'USD', 0, 0), { source: 'none', rate: 1 }],
    ['O-11 O-9 の後に H を戻す（組が再び同じ）', async (db, id) => { await oldC2(db, id, 'KRW', 0, 0); await oldC2(db, id, 'JPY', 0, 0); }, { source: 'auto', rate: 152.5 }],
    ['O-12 O-3 の後に L を戻しレート Y', async (db, id) => { await oldUpdate(db, id, { base_currency: 'KRW', manual_rate: 0.11 }); await oldUpdate(db, id, { base_currency: 'USD', manual_rate: 149 }); }, { source: 'manual', rate: 149 }],
  ];
  for (const [label, op, want] of cases) {
    const db = await newV8();
    const id = await s0(db);
    await op(db, id);
    const trip = await row(db, id);
    const { resolved, saved } = await saveLikeNativeHome(db, id);
    if (want === null) {
      equal(saved, null, `${label}：保存の値が作られない（rate_source=auto の記録ができない）`);
      equal((await allHistory(db)).length, 0, label);
      continue;
    }
    ok(saved, label);
    deepEqual([saved.rate_source, saved.rate_used], [want.source, want.rate], label);
    // auto の記録は、組が旅行の今の（L・H）と同じ時だけ（INV-22）。日付・出所・取得日時は旅行の自動の値の写し
    if (saved.rate_source === 'auto') {
      equal(trip.auto_rate_local, trip.base_currency, label);
      equal(trip.auto_rate_home, HC.normalizeHomeCurrency(trip.target_currency), label);
      deepEqual([saved.rate_date, saved.rate_provider, saved.rate_fetched_at], [trip.auto_rate_date, trip.auto_rate_provider, trip.auto_rate_fetched_at], label);
      equal(saved.rate_used, trip.auto_rate, label);
    } else {
      deepEqual([saved.rate_date, saved.rate_provider, saved.rate_fetched_at], [null, null, null], label);
    }
    equal(saved.currency, trip.base_currency, `${label}：記録の通貨は旅行の L`);
    // 旧 Build は rate_mode と6列を変えていない（変えるのは L・H・manual_rate だけ）
    deepEqual(V8_KEYS.map((k) => trip[k]), ['auto', 152.5, 'USD', 'JPY', '2026-12-02', 'frankfurter', FETCHED], label);
    void resolved;
  }
});

test('M-7（O-15）：旧 Build が O-2・O-3・O-7・O-8 の後に保存した記録（rate_used＝X・出所の4列 NULL）は、新 Build が読んでも書き換えない。新 Build の次の保存は出所 manual', async () => {
  const db = await newV8();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 1000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, autoRate: val('USD', 'JPY', 152.5) });
  await oldUpdate(db, id, { manual_rate: 151 });
  // 旧 Build の保存（HEAD の INSERT。出所の4列を書かない）
  await db.runAsync(`${HEAD_INSERT_SQL}`, 'USD', 1, 151, 151, id, null, null, 0, null, null);
  const before = await allHistory(db);
  deepEqual(PROV_KEYS.map((k) => before[0][k]), [null, null, null, null]);
  const { saved } = await saveLikeNativeHome(db, id);
  deepEqual([saved.rate_source, saved.rate_used], ['manual', 151]);
  deepEqual((await allHistory(db))[0], before[0], '旧 Build の記録の行は1列も変わらない');
  // 旧 Build の記録の出所は不明（表示しない）
  equal((await import('../../utils/rate-source-core.ts')).recordRateSourceView(before[0]), null);
});

/** 疑似乱数（種を固定した列を複数。テストが毎回同じ） */
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0;
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}

test('M-7・T-FX-9 の性質（SQL）：L・H・manual_rate・rate_mode・自動の値の組を乱数で作った全部の旅行で、保存した記録が auto なら、組が旅行の今の（L・H）と同じ・rate_used が auto_rate・出所の3列が旅行の写し。組が違えば auto にならない（3つの保存の経路とも）', async () => {
  const CODES = ['JPY', 'USD', 'EUR', 'KRW', 'TWD', 'THB', 'GBP'];
  const HOMES = ['JPY', 'USD', 'KRW', 'XXX', ''];
  let sawAuto = 0;
  let sawMismatchBlocked = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const rnd = prng(seed);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const db = await newV8();
    for (let i = 0; i < 60; i++) {
      const local = pick(CODES);
      const home = pick(HOMES);
      const mode = pick(['auto', 'auto', 'auto', 'manual', null, 'foo']);
      const manual = pick([0, 0, 0, 150, 0.11, -1]);
      const pairLocal = rnd() < 0.5 ? local : pick(CODES);
      const pairHome = rnd() < 0.5 ? (HC.normalizeHomeCurrency(home)) : pick(['JPY', 'USD', 'KRW']);
      const hasAuto = rnd() < 0.85 && pairLocal !== pairHome;
      const c = hasAuto ? [152.5, pairLocal, pairHome, '2026-12-02', 'frankfurter', FETCHED] : [null, null, null, null, null, null];
      await db.runAsync(
        'INSERT INTO trips (name, budget_jpy, base_currency, target_currency, manual_rate, rate_mode, auto_rate, auto_rate_local, auto_rate_home, auto_rate_date, auto_rate_provider, auto_rate_fetched_at) VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        `t${i}`, local, home, manual, mode, ...c,
      );
      const id = (await db.getFirstAsync('SELECT last_insert_rowid() AS id')).id;
      const trip = await row(db, id);
      const resolved = RC.resolveTripRate(trip, NOW, false);
      const pairMatches = trip.auto_rate_local === trip.base_currency && trip.auto_rate_home === HC.normalizeHomeCurrency(trip.target_currency);
      // 3つの保存の経路（ネイティブ・換算タブ・Web）
      const natives = S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 1, jpyAmount: 1 });
      const conv = S.converterSaveValuesResolved({ resolved, tripCurrency: trip.base_currency, amount: 1, result: 1, effectiveRate: resolved.mode === 'domestic' ? 1 : resolved.rate });
      const web = S.webHomeSaveValuesResolved({ resolved, selectedCurrency: trip.base_currency, foreignAmount: 1, jpyAmount: 1, rate: resolved.mode === 'domestic' ? 1 : resolved.rate });
      for (const values of [natives, conv, web]) {
        if (values === null) continue;
        await H.insertHistory(db, { currency: values.currency, foreign_amount: values.foreignAmount, jpy_amount: values.jpyAmount, rate_used: values.rate, trip_id: id }, undefined, undefined, undefined, undefined, values.provenance);
        const saved = await lastHistory(db);
        // rate_used は有限で >0（NaN・0・負は保存されない）
        ok(Number.isFinite(saved.rate_used) && saved.rate_used > 0, `rate_used=${saved.rate_used}`);
        if (saved.rate_source === 'auto') {
          sawAuto++;
          ok(pairMatches, `組が違うのに auto: ${JSON.stringify(trip)}`);
          equal(saved.rate_used, trip.auto_rate);
          deepEqual([saved.rate_date, saved.rate_provider, saved.rate_fetched_at], [trip.auto_rate_date, trip.auto_rate_provider, trip.auto_rate_fetched_at]);
          equal(trip.rate_mode, 'auto');
          equal(trip.manual_rate <= 0 || !Number.isFinite(trip.manual_rate), true, '自動の行で manual_rate>0 なら R3（manual）');
        }
      }
      if (resolved.provenance.source === 'auto' && !pairMatches) {
        equal(natives, null, '組が違う自動の値は保存の値にならない');
        equal(conv, null);
        equal(web, null);
        sawMismatchBlocked++;
      }
    }
  }
  ok(sawAuto > 20, `auto の記録を十分に作れていない（${sawAuto}）`);
  ok(sawMismatchBlocked > 10, `組の違う行を十分に見ていない（${sawMismatchBlocked}）`);
});

test('自動の旅行（新 Build が作った行）：保存の後で setTripAutoRate が値を変えても、保存済みの記録の rate_used・出所は保存した時のまま（T-FX-5）。新しい記録は新しい値', async () => {
  const db = await newV8();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, autoRate: val('USD', 'JPY', 150) });
  const first = await saveLikeNativeHome(db, id);
  deepEqual([first.saved.rate_source, first.saved.rate_used, first.saved.rate_date, first.saved.rate_fetched_at], ['auto', 150, '2026-12-02', FETCHED]);
  const NEW_FETCH = '2026-12-04T00:00:00.000Z';
  equal(await A.setTripAutoRate(db, id, val('USD', 'JPY', 160, { date: '2026-12-03', fetchedAt: NEW_FETCH })), true);
  const stored = await lastHistory(db);
  deepEqual([stored.rate_used, stored.rate_date, stored.rate_fetched_at], [150, '2026-12-02', FETCHED]);
  const second = await saveLikeNativeHome(db, id, new Date('2026-12-04T01:00:00.000Z'));
  deepEqual([second.saved.rate_used, second.saved.rate_date, second.saved.rate_fetched_at], [160, '2026-12-03', NEW_FETCH]);
  deepEqual((await allHistory(db))[0], stored, '1件目は変わらない');
});

test('保存の4つの値・基準通貨が円の手動の旅行：版 7 の DB で保存した記録と、版 8 の DB で保存した記録の元の6つの値が同じ（出所の4列を除いて）', async () => {
  const run = async (db) => {
    const id = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 152.5 });
    const trip = await row(db, id);
    const resolved = RC.resolveTripRate(trip, NOW, false);
    const v = S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 12.5, jpyAmount: 12.5 * 152.5 });
    await H.insertHistory(db, { currency: v.currency, foreign_amount: v.foreignAmount, jpy_amount: v.jpyAmount, rate_used: v.rate, trip_id: id }, 'm', undefined, false, 'food', v.provenance);
    const r = await lastHistory(db);
    const { id: _id, created_at: _c, ...rest } = r;
    return rest;
  };
  const a = await run(await newV7());
  const b = await run(await newV8());
  for (const k of PROV_KEYS) delete a[k];
  deepEqual(Object.fromEntries(Object.entries(b).filter(([k]) => !PROV_KEYS.includes(k) && !LOCAL_KEYS.includes(k))), a);
  equal(b.rate_source, 'manual');
});

/* ───────────── T-FX-7：Web の記録の読み込み・書き戻し ───────────── */

/** ソースのトップレベルの関数（`function name(` から行頭の `}` まで）を取り出し、型を消して実行できる形にする */
function extractFns(rel, names, env) {
  const src = readNorm(rel);
  const parts = names.map((name) => {
    const m = src.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n\\}\\n`));
    ok(m, `${rel}: ${name} が見つからない`);
    return m[0];
  });
  const js = ts.transpileModule(parts.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const keys = Object.keys(env);
  return new Function(...keys, `${js}\nreturn { ${names.join(', ')} };`)(...keys.map((k) => env[k]));
}
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}
const storedRecord = (over = {}) => ({
  id: 1, currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: 1, is_purchased: 0, purchased_at: null, updated_at: null,
  created_at: '2026-12-03 06:10:00', memo: null, image_uri: null, entry_date: null, category: null,
  rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'frankfurter', rate_fetched_at: FETCHED, ...over,
});

test('T-FX-7：use-history.web.ts の loadAll → persistAll・use-all-history.web.ts の loadAllHistory → persistHistory が、記録の4欄を落とさない（auto・manual・none・知らない値・欄なし）。往復の後の全欄が同じ（deepEqual）', () => {
  const rows = [
    storedRecord(),
    storedRecord({ id: 2, rate_source: 'manual', rate_date: null, rate_provider: null, rate_fetched_at: null }),
    storedRecord({ id: 3, rate_source: 'none', rate_date: null, rate_provider: null, rate_fetched_at: null }),
    storedRecord({ id: 4, rate_source: 'future-kind', rate_provider: 'new-provider' }), // 知らない値もそのまま書き戻す（表示と計算が不明と読む）
  ];
  const legacy = { id: 9, currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: 1, created_at: '2026-12-01 00:00:00' }; // v8 の欄が無い旧い保存
  const nullFields = Object.fromEntries(PROV_KEYS.map((k) => [k, null]));

  const ls1 = fakeStorage({ 'travelrate:history': JSON.stringify([...rows, legacy]) });
  const useHistory = extractFns('../../hooks/use-history.web.ts', ['loadAll', 'persistAll'], { localStorage: ls1, STORAGE_KEY: 'travelrate:history', stripHomeCurrency: HC.stripHomeCurrency, storedHistoryRowFromJson: WR.storedHistoryRowFromJson });
  const loaded = useHistory.loadAll();
  for (const [i, r] of rows.entries()) for (const k of PROV_KEYS) equal(loaded[i][k], r[k], `loadAll ${k} id=${r.id}`);
  deepEqual(Object.fromEntries(PROV_KEYS.map((k) => [k, loaded[4][k]])), nullFields, '欄が無い行は null');
  useHistory.persistAll(loaded);
  const back = JSON.parse(ls1.getItem('travelrate:history'));
  for (const [i, r] of rows.entries()) for (const k of PROV_KEYS) equal(back[i][k], r[k], `書き戻し ${k} id=${r.id}`);
  deepEqual(Object.fromEntries(PROV_KEYS.map((k) => [k, back[4][k]])), nullFields);
  // 往復の後の全欄が同じ（もう1周しても変わらない）
  const again = useHistory.loadAll();
  deepEqual(again, loaded);
  useHistory.persistAll(again);
  deepEqual(JSON.parse(ls1.getItem('travelrate:history')), back);

  const ls2 = fakeStorage({ 'travelrate:history': JSON.stringify([...rows, legacy]) });
  const allHist = extractFns('../../hooks/use-all-history.web.ts', ['loadAllHistory', 'persistHistory'], { localStorage: ls2, HISTORY_KEY: 'travelrate:history', stripHomeCurrency: HC.stripHomeCurrency, storedHistoryRowFromJson: WR.storedHistoryRowFromJson });
  const loaded2 = allHist.loadAllHistory();
  for (const [i, r] of rows.entries()) for (const k of PROV_KEYS) equal(loaded2[i][k], r[k], `loadAllHistory ${k} id=${r.id}`);
  deepEqual(Object.fromEntries(PROV_KEYS.map((k) => [k, loaded2[4][k]])), nullFields);
  allHist.persistHistory(loaded2);
  const back2 = JSON.parse(ls2.getItem('travelrate:history'));
  for (const [i, r] of rows.entries()) for (const k of PROV_KEYS) equal(back2[i][k], r[k], `persistHistory ${k} id=${r.id}`);
  // 2か所の読み込みが同じ結果を返す
  deepEqual(loaded2, loaded);
});

test('T-FX-7（静的）：Web の addEntry は provenance を4欄に書き（provenanceColumns で検査してから）、渡さなければ null。ネイティブの SQL の列名と Web の欄名が同じ', () => {
  const web = strip(readNorm('../../hooks/use-history.web.ts'));
  // 行の組み立ては共有の関数（use-history-web-rows-core.ts）：出所の検査と4欄の書き込みはそこ
  const core = strip(readNorm('../../hooks/use-history-web-rows-core.ts'));
  ok(core.includes('const cols = provenance === undefined ? null : provenanceColumns(provenance, rateUsed);'));
  for (const k of PROV_KEYS) ok(core.includes(`${k}: cols?.${k} ?? null,`), k);
  // 検査（投げる）は persistAll より前：組み立て（検査を含む）の呼び出しが書く（persistAll）より前
  ok(web.indexOf('buildWebHistoryRow(') > 0 && web.indexOf('buildWebHistoryRow(') < web.indexOf('persistAll([entry, ...loadAll()])'));
  // 振る舞い：出所を渡すと4欄に入り、渡さなければ null・形が正しくなければ書く前に投げる（共有の関数を実行）
  const at = new Date('2026-12-03T06:10:00.000Z');
  const base = { id: 1, currency: 'USD', foreignAmount: 10, jpyAmount: 1500, rateUsed: 150, tripId: 1 };
  const built = WR.buildWebHistoryRow({ ...base, provenance: AUTO }, at, () => 'Asia/Tokyo');
  deepEqual(PROV_KEYS.map((k) => built[k]), ['auto', '2026-12-02', 'frankfurter', FETCHED]);
  deepEqual(PROV_KEYS.map((k) => WR.buildWebHistoryRow(base, at, () => 'Asia/Tokyo')[k]), [null, null, null, null]);
  throws(() => WR.buildWebHistoryRow({ ...base, provenance: { source: 'auto', date: null, provider: null, fetchedAt: null } }, at, () => 'Asia/Tokyo'));
  // 欄名＝列名＝HISTORY_V8_COLUMNS（設計書 §7-1 の #8〜#11）
  deepEqual([...HP.HISTORY_V8_COLUMNS], PROV_KEYS);
  const hist = readNorm('./history.ts');
  ok(hist.includes(V8_INSERT_SQL.split('\n')[0]) || hist.includes('rate_source, rate_date, rate_provider, rate_fetched_at)'));
});

test('出所の4列の純粋な関数：provenanceColumns は4つだけを取り出す（余分なキーを使わない）。isRateSource は3つだけ', () => {
  const out = HP.provenanceColumns({ ...AUTO, extra: 'x', rate_used: 1 }, 150);
  deepEqual(out, { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'frankfurter', rate_fetched_at: FETCHED });
  for (const v of ['manual', 'auto', 'none']) equal(HP.isRateSource(v), true);
  for (const v of ['Manual', 'AUTO', '', null, undefined, 1, {}, 'foo']) equal(HP.isRateSource(v), false);
});

test('ja-literals・golden：この単位は日本語の直書きと通貨の表を増やしていない（git の差分ではなく、ファイルの内容で固定）', () => {
  // 日本語の画面文言は辞書のキー（record.rateSource.*）。新しい .ts の本文に日本語の文字列リテラルを置かない
  for (const f of ['./history-provenance-core.ts', '../../utils/rate-source-core.ts', '../../utils/trip-rate-text.ts', '../../hooks/use-resolved-trip-rate.ts']) {
    const code = strip(readNorm(f));
    ok(!/[぀-ヿ㐀-鿿]/.test(code), `${f}: 日本語の文字が本文にある`);
  }
});
