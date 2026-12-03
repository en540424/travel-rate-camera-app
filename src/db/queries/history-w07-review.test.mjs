/**
 * W-07 の独立検品の直し（小-3・小-4・小-5）：版 7 の保存の SQL の順・列の確認の失敗・出所の項目の読み方。
 *
 *   小-3：列の確認（PRAGMA）を、件数・基準通貨（SF4）の確認の**前**に出した。確認と INSERT の間（SF4 の読み直しの後）の await は
 *         変更前（`4f64935`）と同じ。SQL の発行の順を記録して比べる。出所なしの保存は SQL が増えない
 *   小-4：PRAGMA が失敗しても保存できる（「列なし」として今までの10列の INSERT へ落ちる。出所は書かれない。失敗は覚えない）
 *   小-5：`provenanceColumns` は各項目を1回だけ読み、検査した値の写しを書く
 *
 * 確かめない範囲：`addEntry` 自体を React として動かさない。`addEntry` の中の順番は、本物の `runSaveEntryFlow`・`getHistoryCountForTrip`・
 * `getTripHomeCurrency`・`insertHistory` を `addEntry` と同じ順に組み合わせて実行し、`addEntry` の本文の構文木（await の順と引数）を固定して見る。
 */
import { deepEqual, equal, notEqual, ok, rejects } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const H = await import('./history.ts');
const HP = await import('./history-provenance-core.ts');
const FLOW = await import('../../hooks/use-history-core.ts');
const ts = (await import('typescript')).default;

const FETCHED = '2026-12-03T06:10:00.000Z';
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const AUTO = { source: 'auto', date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED };
const entry = (over = {}) => ({ currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: 1, ...over });
const HEAD_INSERT_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const PRAGMA = 'PRAGMA table_info(conversion_history)';

async function newDb(v8) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, v8 ? { allowV8: true } : undefined);
  await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  return db;
}
function record(db) {
  const log = [];
  for (const name of ['runAsync', 'getFirstAsync', 'getAllAsync', 'execAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.push(String(sql).replace(/\s+/g, ' ').trim());
      return orig(sql, ...rest);
    };
  }
  return log;
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

/** `addEntry`（hooks/use-history.ts）と同じ順の組み合わせ：列の確認 → 件数 → 基準通貨の読み直し → INSERT（出所を渡した時） */
async function saveLikeAddEntry(db, provenance, tripId = 1) {
  const v8Columns = provenance === undefined ? undefined : await H.hasHistoryV8Columns(db);
  return FLOW.runSaveEntryFlow(
    {
      countForTrip: () => H.getHistoryCountForTrip(db, tripId),
      canSave: () => true,
      readTripHome: () => T.getTripHomeCurrency(db, tripId),
      insert: () => H.insertHistory(db, entry({ trip_id: tripId }), 'm', undefined, false, null, provenance, v8Columns),
      onHomeChanged: async () => {},
    },
    { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' },
  );
}

/* ───────────── 小-3 ───────────── */

test('小-3：版 7 の保存の SQL の順：出所なし＝[件数・基準通貨・INSERT]（変更前と同じ）。出所あり＝先頭に PRAGMA が1つ付くだけで、基準通貨の読み直しと INSERT の間に何も入らない', async () => {
  const db = await newDb(false);
  const log = record(db);
  await saveLikeAddEntry(db, undefined);
  const base = [...log];
  equal(base.length, 3, '件数・基準通貨・INSERT の3文');
  ok(/COUNT/i.test(base[0]) && /conversion_history/.test(base[0]), base[0]);
  ok(/target_currency/.test(base[1]) && /trips/.test(base[1]), base[1]);
  equal(base[2], oneLine(HEAD_INSERT_SQL));
  log.length = 0;
  await saveLikeAddEntry(db, MANUAL);
  deepEqual(log, [PRAGMA, ...base], '先頭に PRAGMA が付くだけ');
  // 基準通貨の読み直しの直後が INSERT（間に PRAGMA 等が無い）
  equal(log.indexOf(oneLine(HEAD_INSERT_SQL)) - log.findIndex((s) => /target_currency/.test(s)), 1);
  equal(log.filter((s) => s === PRAGMA).length, 1);
  // 版 7 では出所は書かれない・記録は増える
  equal((await db.getAllAsync('SELECT * FROM conversion_history')).length, 2);
});

test('小-3：版 8 でも順は同じ（PRAGMA が先頭・基準通貨の直後が INSERT）。出所は4列に入る。2回目以降は結果を覚えていて PRAGMA を流さない', async () => {
  const db = await newDb(true);
  const log = record(db);
  await saveLikeAddEntry(db, AUTO);
  equal(log[0], PRAGMA);
  const insertIdx = log.findIndex((s) => s.startsWith('INSERT INTO conversion_history'));
  equal(insertIdx - log.findIndex((s) => /target_currency/.test(s)), 1);
  ok(/rate_source, rate_date, rate_provider, rate_fetched_at/.test(log[insertIdx]));
  const rows = await db.getAllAsync('SELECT rate_source, rate_date, rate_provider, rate_fetched_at FROM conversion_history');
  deepEqual({ ...rows[0] }, { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'frankfurter', rate_fetched_at: FETCHED });
  log.length = 0;
  await saveLikeAddEntry(db, AUTO);
  equal(log.filter((s) => s === PRAGMA).length, 0, '見つかった結果は覚える');
});

test('小-3：insertHistory に v8Columns を渡せば列の確認をしない（false なら版 8 でも10列の INSERT。渡さなければ今までどおり中で確かめる）', async () => {
  const db = await newDb(true);
  const log = record(db);
  await H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, AUTO, false);
  deepEqual(log, [oneLine(HEAD_INSERT_SQL)]);
  log.length = 0;
  await H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, AUTO, true);
  equal(log.length, 1);
  ok(/rate_fetched_at\)/.test(log[0]));
  log.length = 0;
  await H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, AUTO);
  deepEqual(log[0], PRAGMA);
  equal(log.length, 2);
  // 不正な出所は v8Columns に関係なく書く前に投げる
  await rejects(H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, { ...AUTO, date: null }, true), /rate date/);
});

test('小-3（静的）：addEntry（use-history.ts）の await の順は 列の確認 → 保存の流れ → 再読み込み。insertHistory は provenance と v8Columns を受ける。出所なしの時は列の確認を呼ばない', () => {
  const src = readFileSync(new URL('../../hooks/use-history.ts', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('use-history.ts', src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const printer = ts.createPrinter({ removeComments: true });
  let fn = null;
  const find = (n) => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === 'addEntry') fn = n;
    ts.forEachChild(n, find);
  };
  find(sf);
  ok(fn, 'addEntry が見つからない');
  const awaits = [];
  const visit = (n) => {
    if (ts.isAwaitExpression(n)) {
      const call = n.expression;
      awaits.push(ts.isCallExpression(call) ? call.expression.getText(sf) : call.getText(sf));
      if (ts.isCallExpression(call) && call.expression.getText(sf) === 'runSaveEntryFlow') return; // 流れの中の await は別（上の組み合わせの試験）
    }
    ts.forEachChild(n, visit);
  };
  visit(fn.body);
  deepEqual(awaits, ['hasHistoryV8Columns', 'runSaveEntryFlow', 'reloadAfterWrite']);
  const text = printer.printNode(ts.EmitHint.Unspecified, fn.body, sf).replace(/\s+/g, ' ');
  ok(text.includes('const v8Columns = provenance === undefined ? undefined : await hasHistoryV8Columns(db);'));
  ok(text.indexOf('hasHistoryV8Columns(db)') < text.indexOf('runSaveEntryFlow('));
  ok(/insertHistory\(db, \{[^}]*\}, memo, imageUri, isPurchased, category, provenance, v8Columns\)/.test(text), 'insertHistory の引数');
  // 流れの中の insert は、基準通貨の読み直しの後・INSERT だけ（insertHistory の1回の呼び出し）
  equal((src.match(/insertHistory\(/g) ?? []).length, 1);
});

/* ───────────── 小-4 ───────────── */

/** PRAGMA の時だけ失敗する db（rejected promise／同期の throw の2通り） */
function failingPragma(db, mode, state = { fail: true }) {
  const orig = db.getAllAsync.bind(db);
  db.getAllAsync = (sql, ...r) => {
    if (state.fail && String(sql).startsWith('PRAGMA table_info(conversion_history)')) {
      state.calls = (state.calls ?? 0) + 1;
      if (mode === 'sync') throw new Error('disk I/O error');
      return Promise.reject(new Error('disk I/O error'));
    }
    return orig(sql, ...r);
  };
  return state;
}

test('小-4：PRAGMA が失敗しても1件保存できる（今までの10列の INSERT・出所は書かれない）。版 7・版 8 の両方・失敗の2通り', async () => {
  for (const v8 of [false, true]) {
    for (const mode of ['reject', 'sync']) {
      const db = await newDb(v8);
      const state = failingPragma(db, mode);
      const log = record(db);
      await H.insertHistory(db, entry(), 'm', undefined, false, null, MANUAL);
      const rows = await db.getAllAsync('SELECT * FROM conversion_history');
      equal(rows.length, 1, `v8=${v8}/${mode}`);
      equal(log.filter((s) => s.startsWith('INSERT INTO conversion_history')).map(oneLine).join('|'), oneLine(HEAD_INSERT_SQL));
      if (v8) deepEqual([rows[0].rate_source, rows[0].rate_date, rows[0].rate_provider, rows[0].rate_fetched_at], [null, null, null, null]);
      equal(state.calls, 1);
    }
  }
});

test('小-4：PRAGMA の失敗は覚えない（次の保存でまた確かめる）。直れば版 8 の4列を書く。hasHistoryV8Columns は失敗で false を返し、投げない', async () => {
  const db = await newDb(true);
  const state = failingPragma(db, 'reject');
  equal(await H.hasHistoryV8Columns(db), false);
  await H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, AUTO);
  equal(state.calls, 2, '2回とも確かめた（失敗を覚えない）');
  state.fail = false;
  await H.insertHistory(db, entry(), undefined, undefined, undefined, undefined, AUTO);
  const rows = await db.getAllAsync('SELECT rate_source FROM conversion_history ORDER BY id');
  deepEqual(rows.map((r) => r.rate_source), [null, 'auto']);
  equal(await H.hasHistoryV8Columns(db), true);
  // 見つかった後は覚えているので、また失敗するようになっても true（見つかった結果は変わらない）
  state.fail = true;
  equal(await H.hasHistoryV8Columns(db), true);
});

test('小-4：保存の流れ全体（列の確認 → 件数 → 基準通貨 → INSERT）でも、PRAGMA が失敗しても1件保存できる', async () => {
  const db = await newDb(false);
  failingPragma(db, 'reject');
  const r = await saveLikeAddEntry(db, MANUAL);
  equal(r.blocked, false);
  equal((await db.getAllAsync('SELECT * FROM conversion_history')).length, 1);
});

/* ───────────── 小-5 ───────────── */

/** 項目ごとの読み取り回数を数える（2回目以降は別の値を返す＝検査した値と書く値がずれるかを見る） */
function countingProvenance(first, later) {
  const reads = { source: 0, date: 0, provider: 0, fetchedAt: 0 };
  const obj = {};
  for (const k of Object.keys(reads)) {
    Object.defineProperty(obj, k, { enumerable: true, get() { reads[k]++; return reads[k] === 1 ? first[k] : later[k]; } });
  }
  return { obj, reads };
}

test('小-5：provenanceColumns は各項目を1回だけ読み、検査した値の写しを書く（2回目に別の値を返す getter でも、書かれるのは検査した値）', () => {
  // auto
  let { obj, reads } = countingProvenance(AUTO, { source: 'none', date: '2000-01-01', provider: 'ecb', fetchedAt: '2000-01-01T00:00:00.000Z' });
  deepEqual(HP.provenanceColumns(obj, 150), { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'frankfurter', rate_fetched_at: FETCHED });
  deepEqual(reads, { source: 1, date: 1, provider: 1, fetchedAt: 1 });
  // 検査した値が不正なら、2回目が正しくても投げる（検査と書き込みの間で値が直らない）
  ({ obj, reads } = countingProvenance({ ...AUTO, date: 'bad' }, AUTO));
  assert_throws(() => HP.provenanceColumns(obj, 150), /rate date/);
  ok(Object.values(reads).every((n) => n <= 1), JSON.stringify(reads));
  ({ obj, reads } = countingProvenance({ ...AUTO, provider: 'x' }, AUTO));
  assert_throws(() => HP.provenanceColumns(obj, 150), /rate provider/);
  ok(Object.values(reads).every((n) => n <= 1));
  ({ obj, reads } = countingProvenance({ ...AUTO, fetchedAt: '2026-12-03 06:10:00' }, AUTO));
  assert_throws(() => HP.provenanceColumns(obj, 150), /rate fetchedAt/);
  // manual・none：細部は null の検査の1回だけ。2回目に細部が付いても書かれない
  for (const source of ['manual', 'none']) {
    ({ obj, reads } = countingProvenance({ source, date: null, provider: null, fetchedAt: null }, AUTO));
    deepEqual(HP.provenanceColumns(obj, 150), { rate_source: source, rate_date: null, rate_provider: null, rate_fetched_at: null });
    ok(Object.values(reads).every((n) => n <= 1), JSON.stringify(reads));
  }
  // 出所が不明
  ({ obj, reads } = countingProvenance({ ...AUTO, source: 'x' }, AUTO));
  assert_throws(() => HP.provenanceColumns(obj, 150), /source is unknown/);
  equal(reads.source, 1);
});

test('小-5：Proxy で読み取りを数えても、auto の4項目は各1回（列の値は検査した写し）。余分なキーは読まない', () => {
  const log = [];
  const p = new Proxy({ ...AUTO, extra: 'x' }, { get(t, k) { log.push(String(k)); return t[k]; } });
  HP.provenanceColumns(p, 150);
  deepEqual([...log].sort(), ['date', 'fetchedAt', 'provider', 'source']);
  notEqual(log.indexOf('extra'), 0);
});

function assert_throws(fn, re) {
  let err;
  try { fn(); } catch (e) { err = e; }
  ok(err, '投げるはず');
  ok(re.test(err.message), err.message);
}
