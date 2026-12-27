/**
 * W-05：旅行の作成（C4）・基準通貨の変更（C2）・保存の直前の読み直し（SF4）・列名の許可リスト・既存の利用者の不変。
 * 本物の `migrateDatabase` と `trips.ts`・`history.ts` を node:sqlite の上で実行する（`history-currencies-w03.test.mjs` と同じ方式）。
 * 設計書 `design/world-data-architecture-2026-12.md` §3-1〜§3-4・§1-3（INV-01〜INV-04・INV-13）・gx05 §14-3。
 * v8 の列（`rate_mode`・`auto_*`）：v7 の DB では SQL に書くと「no such column」で落ちる。v8 の branch でも `migrateDatabase` はv8 へ進める守りで版 7 のままだが、守りを外した後の v8 の DB では落ちずに通ってしまう。
 * そこで、実行した SQL を記録して書いていないことと、W-05 の関数のソースに v8 の列が無いことを確かめる（W-04 で対象を絞った）。
 *
 * **HX-1-GUARD（守りを外す merge の時に直す）**：この試験の `newDb()` は `migrateDatabase(db)`（options なし）で DB を作るので、守りの下では**版 7** になる。
 * W-08 の版の見分け（`hasTripV8Columns`。`updateTrip`・C2 が版 7 では今の SQL を流す）はこの前提で「W-05 の SQL は W-08 の前と同じ」を確かめている。
 * 守りを外すと `newDb()` は版 8 の DB になり、`updateTrip`（`base_currency`・`manual_rate` を含む時）と C2 は v8 の SQL を流すので、
 * SQL の文字列・流れた文の一覧を比べる試験はそのまま通らない。手順は設計書 §8-3（「W-08 の版の見分けも同時に外す」）。
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/** ソースを CRLF の checkout（この PC は core.autocrlf=true）でも同じに読む */
const readNorm = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const TC = await import('./trips-core.ts');
const H = await import('./history.ts');
const D = await import('../../lib/home-currency-default-core.ts');
const FXS = await import('../../lib/fx/fx-screen-core.ts');
/** W-10b：trip-edit は `editTrip(id, buildTripEditFields(...))` で列を渡す。手動・自動の両方の列を、実際の関数から求める */
const BUILD_FIELDS_KEYS = [
  ...new Set(
    [true, false].flatMap((auto) =>
      Object.keys(FXS.buildTripEditFields({ auto, name: 'n', budget: 0, currency: 'USD', manualRate: 1, startedAt: null, endedAt: null })),
    ),
  ),
];
const { CURRENCY_CODES } = await import('../../constants/currencies.ts');

async function newDb() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  return db;
}

/** 実行した SQL を記録する（v8 の列・記録の書き換えを書いていないことの確認用） */
function recordSql(db) {
  const log = [];
  const wrap = (name) => {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.push(String(sql));
      return orig(sql, ...rest);
    };
  };
  for (const n of ['runAsync', 'getFirstAsync', 'getAllAsync', 'execAsync']) wrap(n);
  return log;
}

const row = (db, id) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);
const allTrips = (db) => db.getAllAsync('SELECT * FROM trips ORDER BY id');
const allHistory = (db) => db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
const V8 = /rate_mode|auto_rate|auto_/;

async function addRecord(db, tripId, extra = {}) {
  return H.insertHistory(
    db,
    { currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: tripId, ...extra },
    undefined,
    undefined,
    extra.isPurchased,
  );
}

/* ───────────── C4：作成で基準通貨を書く ───────────── */

test('C4：insertTrip は基準通貨を書く。省略は JPY（今までと同じ行）。33通貨は通り、表に無い値は投げて行を作らない', async () => {
  const db = await newDb();
  const id1 = await T.insertTrip(db, { name: 'a', budget_jpy: 100, base_currency: 'USD', manual_rate: 150 });
  equal((await row(db, id1)).target_currency, 'JPY');
  const idUsd = await T.insertTrip(db, { name: 'b', budget_jpy: 0, base_currency: 'KRW', target_currency: 'USD', manual_rate: 0.0007 });
  const r = await row(db, idUsd);
  deepEqual([r.base_currency, r.target_currency, r.manual_rate], ['KRW', 'USD', 0.0007]);
  for (const code of CURRENCY_CODES) {
    const id = await T.insertTrip(db, { name: code, budget_jpy: 0, base_currency: 'USD', target_currency: code, manual_rate: 1 });
    equal((await row(db, id)).target_currency, code);
  }
  const before = (await allTrips(db)).length;
  for (const bad of ['usd', 'XXX', '', null, 5, 'toString']) {
    await rejects(
      T.insertTrip(db, { name: 'x', budget_jpy: 0, base_currency: 'USD', target_currency: bad, manual_rate: 1 }),
      (e) => e instanceof Error,
      String(bad),
    );
  }
  equal((await allTrips(db)).length, before, '投げた時は行を作らない');
});

test('C4：基準通貨が JPY の作成は、基準通貨の列を指定しなかった今までの INSERT と同じ行になる（時刻・id 以外の全列）', async () => {
  const db = await newDb();
  const oldId = (await db.runAsync('INSERT INTO trips (name, budget_jpy, base_currency, manual_rate) VALUES (?, ?, ?, ?)', 'n', 60000, 'EUR', 175)).lastInsertRowId;
  const newId = await T.insertTrip(db, { name: 'n', budget_jpy: 60000, base_currency: 'EUR', target_currency: 'JPY', manual_rate: 175 });
  const noTime = ({ id, created_at, updated_at, ...rest }) => rest;
  deepEqual(noTime(await row(db, newId)), noTime(await row(db, oldId)));
});

/* ───────────── updateTrip の列名の許可リスト ───────────── */

test('許可リスト：更新できる列は7つ。許可リストの列は更新され、updated_at が付く', async () => {
  deepEqual([...TC.UPDATABLE_TRIP_COLUMNS], ['name', 'budget_jpy', 'base_currency', 'manual_rate', 'started_at', 'ended_at', 'is_active']);
  const db = await newDb();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', manual_rate: 100 });
  await T.updateTrip(db, id, { name: 'b', budget_jpy: 2, base_currency: 'EUR', manual_rate: 175, started_at: '2026-01-01', ended_at: '2026-01-05', is_active: 1 });
  const r = await row(db, id);
  deepEqual(
    [r.name, r.budget_jpy, r.base_currency, r.manual_rate, r.started_at, r.ended_at, r.is_active],
    ['b', 2, 'EUR', 175, '2026-01-01', '2026-01-05', 1],
  );
  equal(r.target_currency, 'JPY', '基準通貨は updateTrip では変わらない');
});

test('許可リスト：target_currency・rate_mode・auto_* ほか許可リストに無い列は投げ、行は1文字も変わらない（許可リストの列と混ぜても何も書かない）', async () => {
  const db = await newDb();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', manual_rate: 100 });
  const log = recordSql(db);
  const before = await row(db, id);
  const forbidden = [
    'target_currency', 'rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider',
    'auto_rate_fetched_at', 'id', 'created_at', 'updated_at', 'archived_at', 'name = 1, target_currency', 'x; DROP TABLE trips; --',
  ];
  for (const key of forbidden) {
    await rejects(T.updateTrip(db, id, { [key]: 'USD' }), /not updatable/, key);
    await rejects(T.updateTrip(db, id, { name: 'changed', [key]: 'USD' }), /not updatable/, `name と ${key}`);
  }
  deepEqual(await row(db, id), before);
  equal(log.filter((s) => /UPDATE trips/.test(s)).length, 0, '投げた時は UPDATE を1文も流さない');
  // 空は何もしない（今までどおり）
  await T.updateTrip(db, id, {});
  deepEqual(await row(db, id), before);
});

function callerFieldSets() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) files.push(full);
    }
  };
  walk(root);
  files.push(fileURLToPath(new URL('../../../tools/store-assets/apps/tabirate/build-fixture-db.mjs', import.meta.url)));
  const found = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    for (const m of src.matchAll(/\b(editTrip|updateTrip)\(\s*(?:db,\s*)?([^,()]+),\s*\{([^{}]*)\}/g)) {
      const keys = [...m[3].matchAll(/(?:^|,)\s*([A-Za-z_]+)\s*(?::|,|$)/g)].map((k) => k[1]);
      found.push({ file: file.replace(root, ''), fn: m[1], keys, empty: m[3].trim() === '' });
    }
    const buildCalls = [...src.matchAll(/\beditTrip\(\s*id,\s*buildTripEditFields\(/g)].length;
    for (let i = 0; i < buildCalls; i += 1) {
      found.push({ file: file.replace(root, ''), fn: 'editTrip(buildTripEditFields)', keys: BUILD_FIELDS_KEYS });
    }
  }
  return found;
}

test('許可リスト：既存の呼び出し元（trip-create・trip-edit・rate-setup・撮影用の DB の作成）が渡している列は全部許可リストの中', () => {
  const sets = callerFieldSets();
  const files = new Set(sets.map((s) => s.file.replace(/\\/g, '/')));
  for (const must of ['app/trip-create.tsx', 'app/trip-edit.tsx', 'app/rate-setup.tsx']) {
    ok([...files].some((f) => f.endsWith(must)), `${must} の呼び出しを見つけられない`);
  }
  ok([...files].some((f) => f.endsWith('build-fixture-db.mjs')), 'build-fixture-db.mjs の呼び出しを見つけられない');
  const allowed = new Set(TC.UPDATABLE_TRIP_COLUMNS);
  const used = new Set();
  // 空の更新（何も書かずに行を読み直す）は、基準通貨の変更が書いた後に投げた時の 1 か所だけ
  deepEqual(sets.filter((s) => s.empty).map((s) => `${s.file.replace(/\\/g, '/')} ${s.fn}`), ['app/trip-edit.tsx editTrip']);
  for (const { file, fn, keys, empty } of sets) {
    ok(keys.length > 0 || empty, `${file} ${fn}: 列を読み取れない`);
    for (const k of keys) {
      used.add(k);
      ok(allowed.has(k), `${file} の ${fn} が許可リストに無い列 ${k} を渡している`);
    }
  }
  // 今の呼び出し元が渡している列の全体（落ちる列が無いことの根拠）
  deepEqual([...used].sort(), ['base_currency', 'budget_jpy', 'ended_at', 'manual_rate', 'name', 'started_at']);
});

test('許可リスト：各呼び出し元と同じ列の組を実際の DB に流すと、全部書ける（trip-create の期間・trip-edit の6列・rate-setup のレート・撮影用の期間）', async () => {
  const db = await newDb();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', manual_rate: 100 });
  await T.updateTrip(db, id, { started_at: '2026-02-01', ended_at: null });
  await T.updateTrip(db, id, { manual_rate: 152.5 });
  await T.updateTrip(db, id, { name: 'z', budget_jpy: 9, base_currency: 'KRW', manual_rate: 0.11, started_at: '2026-03-01', ended_at: '2026-03-09' });
  await T.updateTrip(db, id, { started_at: '2026-04-01' });
  const r = await row(db, id);
  deepEqual([r.name, r.budget_jpy, r.base_currency, r.manual_rate, r.started_at, r.ended_at], ['z', 9, 'KRW', 0.11, '2026-04-01', '2026-03-09']);
});

/* ───────────── C2：記録0件の時だけ基準通貨を変える1文 ───────────── */

test('C2：記録が0件の旅行は1文で基準通貨・レート・予算が変わる。他の旅行・記録は1文字も変わらない', async () => {
  const db = await newDb();
  const target = await T.insertTrip(db, { name: 't', budget_jpy: 60000, base_currency: 'USD', manual_rate: 150 });
  const other = await T.insertTrip(db, { name: 'o', budget_jpy: 5, base_currency: 'EUR', manual_rate: 175 });
  await addRecord(db, other);
  const log = recordSql(db);
  const othersBefore = await row(db, other);
  const historyBefore = await allHistory(db);
  const changed = await T.changeTripHomeCurrency(db, target, { target_currency: 'KRW', manual_rate: 1370, budget_jpy: 800000 });
  equal(changed, true);
  const r = await row(db, target);
  deepEqual([r.target_currency, r.manual_rate, r.budget_jpy, r.base_currency, r.name], ['KRW', 1370, 800000, 'USD', 't']);
  deepEqual(await row(db, other), othersBefore);
  deepEqual(await allHistory(db), historyBefore);
  const updates = log.filter((s) => /UPDATE trips/.test(s));
  equal(updates.length, 1, '書き換えは1文');
  ok(/NOT EXISTS \(SELECT 1 FROM conversion_history WHERE conversion_history\.trip_id = trips\.id\)/.test(updates[0]));
  equal((updates[0].match(/\?/g) ?? []).length, 4, '値3つ＋旅行の id 1つ（id の bind は1か所）');
  for (const s of log) ok(!V8.test(s), `v8 の列を SQL に書いている: ${s}`);
});

test('C2：記録が1件でもあれば（候補でも購入済みでも）何も書かず false。旅行の行の全列・記録が不変（拒否の時にレート・予算も書かれない）', async () => {
  for (const purchased of [false, true]) {
    const db = await newDb();
    const id = await T.insertTrip(db, { name: 't', budget_jpy: 60000, base_currency: 'USD', manual_rate: 150 });
    await addRecord(db, id, { isPurchased: purchased });
    const tripBefore = await row(db, id);
    const historyBefore = await allHistory(db);
    equal(await T.changeTripHomeCurrency(db, id, { target_currency: 'KRW', manual_rate: 1370, budget_jpy: 1 }), false, `購入済み=${purchased}`);
    deepEqual(await row(db, id), tripBefore, 'updated_at を含めて全列が同じ');
    deepEqual(await allHistory(db), historyBefore);
  }
});

test('C2：別の旅行の記録は数えない。存在しない旅行は false。記録を消した後は変えられる（今の記録の数だけで決まる）', async () => {
  const db = await newDb();
  const a = await T.insertTrip(db, { name: 'a', budget_jpy: 0, base_currency: 'USD', manual_rate: 150 });
  const b = await T.insertTrip(db, { name: 'b', budget_jpy: 0, base_currency: 'USD', manual_rate: 150 });
  await addRecord(db, b);
  const recId = (await allHistory(db))[0].id;
  equal(await T.changeTripHomeCurrency(db, a, { target_currency: 'EUR', manual_rate: 0.9, budget_jpy: 0 }), true);
  equal(await T.changeTripHomeCurrency(db, 99999, { target_currency: 'EUR', manual_rate: 0.9, budget_jpy: 0 }), false);
  equal(await T.changeTripHomeCurrency(db, b, { target_currency: 'EUR', manual_rate: 0.9, budget_jpy: 0 }), false);
  await H.deleteHistory(db, recId);
  equal(await T.changeTripHomeCurrency(db, b, { target_currency: 'EUR', manual_rate: 0.9, budget_jpy: 0 }), true);
});

test('C2：不正な値（表に無い通貨・有限でないレート・負の予算）は書く前に投げる。変更後は記録の基準通貨が新しい通貨と読める', async () => {
  const db = await newDb();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', manual_rate: 150 });
  const before = await row(db, id);
  for (const v of [
    { target_currency: 'usd', manual_rate: 1, budget_jpy: 0 },
    { target_currency: 'XXX', manual_rate: 1, budget_jpy: 0 },
    { target_currency: 'KRW', manual_rate: NaN, budget_jpy: 0 },
    { target_currency: 'KRW', manual_rate: -1, budget_jpy: 0 },
    { target_currency: 'KRW', manual_rate: 1, budget_jpy: Infinity },
    { target_currency: 'KRW', manual_rate: 1, budget_jpy: -5 },
    { target_currency: 'KRW', manual_rate: '1', budget_jpy: 0 },
  ]) {
    await rejects(T.changeTripHomeCurrency(db, id, v), /invalid values/, JSON.stringify(v));
  }
  deepEqual(await row(db, id), before);
  await T.changeTripHomeCurrency(db, id, { target_currency: 'KRW', manual_rate: 0.11, budget_jpy: 1 });
  await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 1400, rate_used: 1400, trip_id: id });
  equal((await H.getHistoryForTrip(db, id))[0].home_currency, 'KRW');
});

test('C2：planTripHomeChange は国内になる時にレートを 0 にし、国内でない時のレートが0以下・有限でないものを断る', () => {
  const trip = { base_currency: 'USD' };
  deepEqual(TC.planTripHomeChange(trip, { target_currency: 'USD', manual_rate: 123, budget_jpy: 5 }), {
    ok: true,
    values: { target_currency: 'USD', manual_rate: 0, budget_jpy: 5 },
  });
  deepEqual(TC.planTripHomeChange(trip, { target_currency: 'JPY', manual_rate: 150, budget_jpy: 0 }), {
    ok: true,
    values: { target_currency: 'JPY', manual_rate: 150, budget_jpy: 0 },
  });
  for (const rate of [0, -1, NaN, Infinity]) {
    deepEqual(TC.planTripHomeChange(trip, { target_currency: 'JPY', manual_rate: rate, budget_jpy: 0 }), { ok: false, reason: 'invalid_rate' }, String(rate));
  }
  deepEqual(TC.planTripHomeChange(trip, { target_currency: 'ZZZ', manual_rate: 1, budget_jpy: 0 }), { ok: false, reason: 'invalid_currency' });
  deepEqual(TC.planTripHomeChange(trip, { target_currency: 'JPY', manual_rate: 1, budget_jpy: -1 }), { ok: false, reason: 'invalid_budget' });
});

/* ───────────── SF4：保存の直前の読み直し ───────────── */

test('SF4：画面が使った基準通貨と今の行が同じなら ok、C2 で変わった後は changed、旅行が無ければ missing（表に無い値の旅行は JPY として比べ、誤って止めない）', async () => {
  const db = await newDb();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 0, base_currency: 'USD', manual_rate: 150 });
  equal(await T.checkTripHomeBeforeSave(db, id, 'JPY'), 'ok');
  equal(await T.checkTripHomeBeforeSave(db, id, 'USD'), 'changed');
  await T.changeTripHomeCurrency(db, id, { target_currency: 'KRW', manual_rate: 0.11, budget_jpy: 0 });
  equal(await T.checkTripHomeBeforeSave(db, id, 'JPY'), 'changed', '画面が旧い基準通貨のまま');
  equal(await T.checkTripHomeBeforeSave(db, id, 'KRW'), 'ok');
  equal(await T.checkTripHomeBeforeSave(db, 99999, 'JPY'), 'missing');
  // 列は TEXT で CHECK が無い。表に無い値は読み取りで 'JPY'（C3）。画面が 'JPY' なら止めない
  const weird = await T.insertTrip(db, { name: 'w', budget_jpy: 0, base_currency: 'USD', manual_rate: 150 });
  await db.runAsync("UPDATE trips SET target_currency = 'XXX' WHERE id = ?", weird);
  equal(await T.checkTripHomeBeforeSave(db, weird, 'JPY'), 'ok');
  equal(await T.getTripHomeCurrency(db, weird), 'JPY');
});

test('SF4：レート（manual_rate）が画面の表示の後に変わっていても止めない（基準通貨だけを見る）', async () => {
  const db = await newDb();
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 0, base_currency: 'USD', manual_rate: 150 });
  await T.updateTrip(db, id, { manual_rate: 160 });
  equal(await T.checkTripHomeBeforeSave(db, id, 'JPY'), 'ok');
});

/* ───────────── 既存の利用者（日本・円・既存の旅行あり）は何も変わらない ───────────── */

test('既存の利用者：既存の旅行・記録の全行が、新しい旅行の作成・基準通貨の判定の後も1文字も変わらない。既定の基準通貨は JPY（legacy）で、選ぶ行も出ない', async () => {
  const db = await newDb();
  const trip1 = await T.insertTrip(db, { name: '韓国', budget_jpy: 60000, base_currency: 'KRW', manual_rate: 0.11 });
  const trip2 = await T.insertTrip(db, { name: 'アメリカ', budget_jpy: 100000, base_currency: 'USD', manual_rate: 150 });
  await T.archiveTrip(db, trip1);
  await addRecord(db, trip1, { currency: 'KRW', foreign_amount: 15000, jpy_amount: 1650, rate_used: 0.11 });
  await addRecord(db, trip2);
  equal(await T.hasAnyTripData(db), true);
  const stored = null; // 保存した既定は無い（今までの利用者は書いたことが無い）
  const resolved = D.resolveDefaultHome({ stored, hasExistingData: await T.hasAnyTripData(db), deviceCurrency: 'USD' });
  deepEqual(resolved, { home: 'JPY', source: 'legacy' }, '端末の地域が JPY 以外でも、既存の利用者は JPY');
  equal(D.shouldShowHomeChooser(resolved.source), false);
  equal(D.shouldPersistHome({ source: resolved.source, resolved: resolved.home, chosen: resolved.home }), false, 'JPY を保存しない');
  const tripsBefore = await allTrips(db);
  const historyBefore = await allHistory(db);
  const newId = await T.insertTrip(db, { name: '新', budget_jpy: 0, base_currency: 'EUR', target_currency: resolved.home, manual_rate: 175 });
  equal((await row(db, newId)).target_currency, 'JPY');
  deepEqual(await allTrips(db), [...tripsBefore, await row(db, newId)]);
  deepEqual(await allHistory(db), historyBefore);
  // 既存の旅行は、記録の有無にかかわらず基準通貨が JPY のまま・記録の基準通貨も JPY と読める
  for (const t of await allTrips(db)) equal(t.target_currency, 'JPY');
  for (const r of await H.getHistory(db, 50)) equal(r.home_currency, 'JPY');
  // 記録のある旅行は C2 で変えられない（旧い基準通貨の記録に新しい基準通貨を混ぜない）
  equal(await T.changeTripHomeCurrency(db, trip2, { target_currency: 'USD', manual_rate: 0, budget_jpy: 1 }), false);
  deepEqual(await allHistory(db), historyBefore);
});

test('既存の利用者：JPY の旅行の作成で呼ぶ画面の関数が、今までの円の前提の関数と同じ出力（入力例・記号・金額・予算の記号）', async () => {
  const C = await import('../../constants/currencies.ts');
  const F = await import('../../utils/format.ts');
  for (const code of CURRENCY_CODES) {
    equal(C.getRateInputExampleForHome(code, 'JPY'), C.getRateInputExample(code), code);
  }
  equal(F.homeSymbol('JPY'), '¥');
  for (const amount of [0, 1, 99.5, 1980, 1234567.4, 0.49999999999999994, -5]) {
    equal(F.formatHomeAmount(amount, 'JPY'), F.formatJpy(amount), String(amount));
  }
  // プレビューの丸め：JPY は今の Math.round（画面は JPY のとき roundMoney を通さない）
  const src = readNorm('../../app/trip-create.tsx');
  ok(src.includes("home === 'JPY' ? Math.round(10 * rateNum) : roundMoney(10 * rateNum, home)"));
});

test('新しい利用者：端末の地域の通貨が候補（選んだ状態）・表に無ければ候補なし。旅行が無い DB は既存の利用者ではない', async () => {
  const db = await newDb();
  equal(await T.hasAnyTripData(db), false);
  deepEqual(D.resolveDefaultHome({ stored: null, hasExistingData: false, deviceCurrency: 'USD' }), { home: 'USD', source: 'device' });
  deepEqual(D.resolveDefaultHome({ stored: null, hasExistingData: false, deviceCurrency: 'ISK' }), { home: null, source: 'none' });
  // 記録だけが残っている（旅行の行が無い）DB も既存の利用者
  await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: null });
  equal(await T.hasAnyTripData(db), true);
});

test('B3：既存の利用者の判定（native）：全部の旅行をアーカイブした利用者・旅行なしで記録だけある利用者・旅行だけで記録なしの利用者も既存（JPY のまま。端末の地域の通貨にしない）', async () => {
  const verdict = async (db) => D.resolveDefaultHome({ stored: null, hasExistingData: await T.hasAnyTripData(db), deviceCurrency: 'USD' });
  // 全部の旅行をアーカイブした（記録なし）
  const archivedOnly = await newDb();
  const a = await T.insertTrip(archivedOnly, { name: 'a', budget_jpy: 1, base_currency: 'USD', manual_rate: 150 });
  const b = await T.insertTrip(archivedOnly, { name: 'b', budget_jpy: 1, base_currency: 'KRW', manual_rate: 0.1 });
  await T.archiveTrip(archivedOnly, a);
  await T.archiveTrip(archivedOnly, b);
  equal((await archivedOnly.getAllAsync('SELECT id FROM trips WHERE archived_at IS NULL')).length, 0, '前提：使用中の旅行は無い');
  equal(await T.hasAnyTripData(archivedOnly), true);
  deepEqual(await verdict(archivedOnly), { home: 'JPY', source: 'legacy' });
  // 旅行なしで記録だけがある（旅行の行が1件も無い）
  const recordsOnly = await newDb();
  equal((await recordsOnly.getAllAsync('SELECT id FROM trips')).length, 0, '前提：旅行の行が無い');
  await H.insertHistory(recordsOnly, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: null });
  equal(await T.hasAnyTripData(recordsOnly), true);
  deepEqual(await verdict(recordsOnly), { home: 'JPY', source: 'legacy' });
  // 旅行だけで記録なし（アーカイブなし）
  const tripsOnly = await newDb();
  await T.insertTrip(tripsOnly, { name: 'c', budget_jpy: 1, base_currency: 'USD', manual_rate: 150 });
  equal(await T.hasAnyTripData(tripsOnly), true);
  // 何も無い新しい利用者は端末の地域の通貨が候補
  deepEqual(await verdict(await newDb()), { home: 'USD', source: 'device' });
});

/* ───────────── 保護領域に触れていないこと（INV-01・INV-04） ───────────── */

test('INV-01・INV-04：W-05 の SQL は conversion_history を書き換えない・v8 の列を書かない（実際に流した SQL で確認）', async () => {
  const db = await newDb();
  const log = recordSql(db);
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', target_currency: 'EUR', manual_rate: 150 });
  await T.updateTrip(db, id, { name: 'b', manual_rate: 1 });
  await T.getTripHomeCurrency(db, id);
  await T.checkTripHomeBeforeSave(db, id, 'EUR');
  await T.hasAnyTripData(db);
  await T.changeTripHomeCurrency(db, id, { target_currency: 'USD', manual_rate: 0, budget_jpy: 2 });
  ok(log.length >= 6);
  for (const s of log) {
    ok(!V8.test(s), `v8 の列: ${s}`);
    ok(!/(UPDATE|INSERT INTO|DELETE FROM)\s+conversion_history/i.test(s), `記録を書き換える SQL: ${s}`);
    ok(!/\b(ALTER|DROP|CREATE)\b/i.test(s), `スキーマを触る SQL: ${s}`);
  }
});

test('INV-01・INV-04：ソースにも、記録の書き換え・v8 の列の SQL が無い（trips.ts の W-05 の関数・trips-core.ts・use-trips*.ts。W-08 で、v8 の名前が出てよい所を限って絞り直した）', () => {
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/.*$/gm, '');
  const V8_NAME = /\b(rate_mode|auto_rate\w*|auto_)\b/;
  // W-08（v8 の branch）：v8 の列の名前が出てよい所は、次の3つだけ（trip-auto-rate.ts は v8 専用でこの検査の対象外）。
  //  ①trips.ts の `TripRow` の型 ②trips.ts の `// W-08 SQL:begin 〜 end` の区間（v8 の SQL の定数）
  //  ③use-trips.ts（Web）の `loadAll`（v8 の7欄を `?? null` で写す）
  // それ以外（W-05 の関数・許可リスト・hooks の書く処理）には出ない。版 7 の DB で流れる SQL に v8 の名前が無いことは、上の実行の試験が見る。
  const cutMarked = (raw) => {
    const begin = raw.indexOf('// W-08 SQL:begin');
    const end = raw.indexOf('// W-08 SQL:end');
    ok(begin >= 0 && end > begin, 'W-08 SQL の区間の印が無い');
    return raw.slice(0, begin) + raw.slice(end);
  };
  const cutLoadAll = (raw) => {
    const m = raw.match(/\nfunction loadAll\(\)[\s\S]*?\n\}\n/);
    ok(m, 'loadAll が見つからない');
    ok(V8_NAME.test(strip(m[0])), 'loadAll が v8 の欄を写していない');
    return raw.replace(m[0], '\n');
  };
  for (const rel of ['./trips.ts', './trips-core.ts', '../../hooks/use-trips.ts', '../../hooks/use-trips.native.ts']) {
    let raw = readNorm(rel);
    if (rel === './trips.ts') raw = cutMarked(raw);
    if (rel === '../../hooks/use-trips.ts') raw = cutLoadAll(raw);
    const code = strip(raw);
    ok(!/(UPDATE|INSERT INTO|DELETE FROM)\s+conversion_history/i.test(code), `${rel}: 記録の書き換え`);
    if (rel === './trips.ts') continue; // trips.ts は下で「TripRow の型の外」と「W-05 の関数」を調べる
    ok(!V8_NAME.test(code), `${rel}: v8 の列`);
  }
  const tripsSrc = strip(cutMarked(readNorm('./trips.ts')));
  const typeBlock = tripsSrc.match(/export interface TripRow \{[\s\S]*?\n\}\n/);
  ok(typeBlock, 'TripRow の型が見つからない');
  const withoutType = tripsSrc.replace(typeBlock[0], '');
  ok(!V8_NAME.test(withoutType), 'trips.ts の TripRow の型・W-08 SQL の区間の外（関数・SQL）に v8 の列がある');
  for (const name of ['insertTrip', 'updateTrip', 'changeTripHomeCurrency', 'getTripHomeCurrency', 'checkTripHomeBeforeSave']) {
    const m = withoutType.match(new RegExp(`export async function ${name}\\b[\\s\\S]*?(?=\\nexport |$)`));
    ok(m, `${name} が見つからない`);
    ok(!V8_NAME.test(m[0]), `${name}: v8 の列`);
  }
  // 許可リストにも v8 の列は入っていない
  const core = strip(readNorm('./trips-core.ts'));
  const list = core.match(/UPDATABLE_TRIP_COLUMNS[^=]*=\s*\[([\s\S]*?)\]/);
  ok(list, 'UPDATABLE_TRIP_COLUMNS が見つからない');
  ok(!V8_NAME.test(list[1]), 'UPDATABLE_TRIP_COLUMNS に v8 の列');
});

test('Web の旅行の読み込み・書き戻しが target_currency を保つ（use-trips.ts の loadAll は target_currency を写す）', () => {
  const src = readNorm('../../hooks/use-trips.ts');
  ok(src.includes("target_currency: t.target_currency ?? 'JPY'"));
});
