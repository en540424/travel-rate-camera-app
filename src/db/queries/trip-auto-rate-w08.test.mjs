/**
 * W-08：旅行の自動の値を書く関数（`trip-auto-rate.ts`）・`updateTrip` と Web の `editTrip` の自動の行の拒否・C2 の SET の拡張・
 * `insertTrip` の自動・Web の旅行の読み込み2か所・hooks の書いた後の読み直し。
 * 設計書 `design/world-data-architecture-2026-12.md` §3-3・§4-2-2・§4-3・§4-13（T-FX-1〜T-FX-5・T-FX-7・T-FX-8）・§7-6（M-7）・§7-7・INV-01・INV-08・INV-21・INV-22。
 *
 * **版 8 の列を使う SQL のテストは、`migrateDatabase(db, { allowV8: true })` で DB を作る**（HX-1-GUARD：守りの下では `migrateDatabase(db)` は版 7 になる）。
 * 版 7 の DB（`migrateDatabase(db)`）では、今の旅行の関数（一覧・作成・更新・切り替え・アーカイブ・C2）が「no such column」にならないこと、
 * 流れる SQL が今までと同じことを確かめる。本物の `migrateDatabase`・`trips.ts`・`trip-auto-rate.ts`・`history.ts` を node:sqlite の上で実行する。
 *
 * 確かめない範囲：hooks（`use-trips*.ts`）を React として動かすことはしない。Web の読み込み（`loadAll`・`loadAllTrips`）はソースの関数を取り出して
 * 実行し（`extractFns`）、hooks の書く処理は「`reloadTripAfterWrite` を通ること」を静的に見る。記録の出所（`rate_source='auto'` の記録ができない）は W-07 待ち。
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
const TC = await import('./trips-core.ts');
const A = await import('./trip-auto-rate.ts');
const H = await import('./history.ts');
const { fillTripColors } = await import('./trip-color.ts');
const { copyCoverColumns } = await import('../../config/trip-cover.ts');
const R = await import('./rates.ts');
const S = await import('../../lib/fx/fx-snapshot-core.ts');
const RC = await import('../../lib/fx/trip-rate-core.ts');
const ts = (await import('typescript')).default;

const readNorm = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/.*$/gm, '');

/** 版 8 の DB（守りを開けて作る。HX-1-GUARD） */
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

function recordSql(db) {
  const log = [];
  for (const name of ['runAsync', 'getFirstAsync', 'getAllAsync', 'execAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.push(String(sql));
      return orig(sql, ...rest);
    };
  }
  return log;
}

const FETCHED = '2026-12-03T06:10:00.000Z';
const RATE = 152.37894736842105;
const val = (local, home, rate = RATE, over = {}) => ({ rate, local, home, date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED, ...over });
const V8_KEYS = ['rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at'];
const SIX = V8_KEYS.slice(1);
const row = (db, id) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);
const allTrips = (db) => db.getAllAsync('SELECT * FROM trips ORDER BY id');
const allHistory = (db) => db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
const allRates = (db) => db.getAllAsync('SELECT * FROM exchange_rates ORDER BY id');
const V8_NAME = /rate_mode|auto_rate|auto_/;

async function manualTrip(db, local = 'USD', home = 'JPY', rate = 150) {
  return T.insertTrip(db, { name: `m-${local}-${home}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: rate });
}
async function autoTrip(db, local = 'USD', home = 'JPY', v = val(local, home)) {
  return T.insertTrip(db, { name: `a-${local}-${home}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: 0, autoRate: v });
}
async function addRecord(db, tripId, rate = 150) {
  await H.insertHistory(db, { currency: 'USD', foreign_amount: 10, jpy_amount: 10 * rate, rate_used: rate, trip_id: tripId });
}

/* ───────────── 値の検査 ───────────── */

test('assertAutoRateValue：pairFromSnapshot が作る値は通り、形の悪い値は投げる（書く直前の最後の検査）', () => {
  const snap = {
    schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: FETCHED, receivedAt: FETCHED, suspect: [],
    rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' }, KRW: { rate: 1400, date: '2026-12-02' } },
  };
  const pair = S.pairFromSnapshot(snap, 'KRW', 'JPY');
  ok(pair);
  deepEqual(A.assertAutoRateValue(pair), pair);
  const bad = [
    null, undefined, 5, 'x', [],
    { ...pair, rate: 0 }, { ...pair, rate: -1 }, { ...pair, rate: NaN }, { ...pair, rate: Infinity }, { ...pair, rate: '1' }, { ...pair, rate: 1e308 }, { ...pair, rate: 5e-324 },
    { ...pair, local: 'krw' }, { ...pair, local: '' }, { ...pair, home: 'JP' }, { ...pair, local: pair.home }, { ...pair, home: null },
    { ...pair, provider: 'x' }, { ...pair, provider: undefined },
    { ...pair, date: '2026-02-30' }, { ...pair, date: '2026-12-02T00:00:00Z' }, { ...pair, date: undefined },
    { ...pair, fetchedAt: '2026-12-03 06:10:00' }, { ...pair, fetchedAt: '2026-12-03T06:10:00' }, { ...pair, fetchedAt: 'x' }, { ...pair, fetchedAt: undefined },
  ];
  for (const b of bad) throws(() => A.assertAutoRateValue(b), /invalid/, JSON.stringify(b));
});

test('書く関数は、不正な値・不正な引数を SQL を流す前に投げる（行は変わらない・UPDATE が流れない）', async () => {
  const db = await newV8();
  const id = await autoTrip(db);
  const log = recordSql(db);
  const before = await allTrips(db);
  for (const bad of [null, { ...val('USD', 'JPY'), rate: 0 }, { ...val('USD', 'JPY'), fetchedAt: 'x' }, { ...val('USD', 'JPY'), provider: 'x' }]) {
    await rejects(A.setTripAutoRate(db, id, bad), /invalid/);
    await rejects(A.switchTripToAuto(db, id, bad), /invalid/);
    if (bad !== null) await rejects(A.changeAutoTripLocalCurrency(db, id, 'USD', bad), /invalid/); // null は「値なし」で正しい引数
  }
  for (const rate of [0, -1, NaN, Infinity, '150', null, undefined]) await rejects(A.switchTripToManual(db, id, rate), /manual rate/, String(rate));
  await rejects(A.changeAutoTripLocalCurrency(db, id, 'XXX', null), /not a supported currency/);
  await rejects(A.changeAutoTripLocalCurrency(db, id, 'usd', null), /not a supported currency/);
  await rejects(A.changeAutoTripLocalCurrency(db, id, 'KRW', val('EUR', 'JPY')), /does not match the new local/);
  equal(log.filter((q) => !/^SELECT/.test(q)).length, 0, '投げた時は書く SQL を1文も流さない: ' + log.join(' / '));
  deepEqual(await allTrips(db), before);
});

/* ───────────── T-FX-4：setTripAutoRate は組・方式が合う時だけ書く ───────────── */

test('setTripAutoRate：自動の行で組・manual_rate=0 が合えば6列を1文で書く。updated_at・manual_rate・他の行・記録・予備の表は変わらない。値は丸めず時刻の形も保つ', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', val('USD', 'JPY', 150.5, { date: '2026-12-01', fetchedAt: '2026-12-01T00:00:00.000Z' }));
  const other = await manualTrip(db, 'EUR', 'JPY', 175);
  await addRecord(db, id);
  await R.upsertRate(db, 'USD', 151);
  await db.runAsync("UPDATE trips SET updated_at = '2020-01-01 00:00:00' WHERE id = ?", id);
  const log = recordSql(db);
  const beforeHistory = await allHistory(db);
  const beforeRates = await allRates(db);
  const beforeOther = await row(db, other);
  const v = val('USD', 'JPY', RATE);
  equal(await A.setTripAutoRate(db, id, v), true);
  const r = await row(db, id);
  deepEqual(
    [r.rate_mode, r.auto_rate, r.auto_rate_local, r.auto_rate_home, r.auto_rate_date, r.auto_rate_provider, r.auto_rate_fetched_at],
    ['auto', RATE, 'USD', 'JPY', '2026-12-02', 'frankfurter', FETCHED],
  );
  equal(r.manual_rate, 0);
  equal(r.updated_at, '2020-01-01 00:00:00', 'updated_at を変えない（利用者の編集ではない）');
  ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(r.auto_rate_fetched_at), '取得日時は ISO 8601（Z つき）のまま');
  deepEqual(await row(db, other), beforeOther);
  deepEqual(await allHistory(db), beforeHistory);
  deepEqual(await allRates(db), beforeRates);
  const updates = log.filter((s) => /UPDATE/.test(s));
  equal(updates.length, 1, '書き換えは1文');
  ok(!/conversion_history|exchange_rates|manual_rate = /.test(updates[0].replace(/AND manual_rate = 0/, '')), '記録・予備の表・manual_rate を書かない');
});

test('T-FX-4：setTripAutoRate は、組・方式・manual_rate・基準通貨の生の値が合わない時は changes=0 で行が1文字も変わらない', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const snapshot = async () => deepEqual(await row(db, id), base, 'trips の行');
  const base = await row(db, id);
  const v = val('USD', 'JPY', 160);
  // 組が違う（L・H のどちらか）
  equal(await A.setTripAutoRate(db, 99999, v), false, '旅行が無い');
  equal(await A.setTripAutoRate(db, id, val('EUR', 'JPY', 160)), false);
  equal(await A.setTripAutoRate(db, id, val('USD', 'KRW', 160)), false);
  await snapshot();
  // 旅行の L・H が後で変わった（古い組で呼ぶ）
  for (const [col, value] of [['base_currency', 'KRW'], ['target_currency', 'EUR']]) {
    await db.runAsync(`UPDATE trips SET ${col} = ? WHERE id = ?`, value, id);
    const changed = await row(db, id);
    equal(await A.setTripAutoRate(db, id, v), false, col);
    deepEqual(await row(db, id), changed);
    await db.runAsync(`UPDATE trips SET ${col} = ? WHERE id = ?`, base[col], id);
  }
  // 方式：自動でない（NULL・'manual'・知らない値・大文字違い）。6列が埋まっていても書かない
  for (const mode of [null, 'manual', 'foo', 'AUTO', 'Auto', '', ' auto']) {
    await db.runAsync('UPDATE trips SET rate_mode = ? WHERE id = ?', mode, id);
    const changed = await row(db, id);
    equal(await A.setTripAutoRate(db, id, v), false, `rate_mode=${JSON.stringify(mode)}`);
    deepEqual(await row(db, id), changed);
  }
  await db.runAsync("UPDATE trips SET rate_mode = 'auto' WHERE id = ?", id);
  // manual_rate > 0（R3：旧 Build の手入力を黙って上書きしない）
  await db.runAsync('UPDATE trips SET manual_rate = 151 WHERE id = ?', id);
  const r3 = await row(db, id);
  equal(await A.setTripAutoRate(db, id, v), false);
  deepEqual(await row(db, id), r3);
  await db.runAsync('UPDATE trips SET manual_rate = 0 WHERE id = ?', id);
  // 基準通貨が表に無い値の行：書く条件は生の一致だけ（正規化した H では書かない）。表に無い通貨（`XYZ`）の値は、書く値として検査で投げる
  await db.runAsync("UPDATE trips SET target_currency = 'XYZ' WHERE id = ?", id);
  const weird = await row(db, id);
  await rejects(() => A.setTripAutoRate(db, id, val('USD', 'XYZ', 160)), /invalid/, '値の H が通貨の表に無ければ書かない');
  equal(await A.setTripAutoRate(db, id, val('USD', 'JPY', 161)), false, '正規化した H（JPY）では書かない');
  deepEqual(await row(db, id), weird, '拒否した後も行は変わらない');
  await db.runAsync("UPDATE trips SET target_currency = 'JPY' WHERE id = ?", id);
  // 条件を満たせば書ける（上の拒否が行の状態のせいだったこと）
  equal(await A.setTripAutoRate(db, id, v), true);
  equal((await row(db, id)).auto_rate, 160);
});

/* ───────────── switchTripToAuto / switchTripToManual / changeAutoTripLocalCurrency ───────────── */

test('switchTripToAuto：手動→自動を1文で（rate_mode=auto・manual_rate=0・6列）。組が旅行の今の（L・H）と違う・国内は書かない', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 151);
  await addRecord(db, id);
  const beforeHistory = await allHistory(db);
  const log = recordSql(db);
  equal(await A.switchTripToAuto(db, id, val('USD', 'JPY')), true);
  const r = await row(db, id);
  deepEqual([r.rate_mode, r.manual_rate, r.auto_rate, r.auto_rate_local, r.auto_rate_home], ['auto', 0, RATE, 'USD', 'JPY']);
  ok(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.updated_at), 'updated_at は UTC・Z なしの形');
  deepEqual(await allHistory(db), beforeHistory, '記録は1列も変わらない');
  equal(log.filter((s) => /UPDATE/.test(s)).length, 1);
  // 拒否
  const before = await allTrips(db);
  equal(await A.switchTripToAuto(db, id, val('EUR', 'JPY')), false);
  equal(await A.switchTripToAuto(db, id, val('USD', 'KRW')), false);
  equal(await A.switchTripToAuto(db, 99999, val('USD', 'JPY')), false);
  const dom = await manualTrip(db, 'JPY', 'JPY', 0);
  const domBefore = await row(db, dom);
  await rejects(A.switchTripToAuto(db, dom, val('JPY', 'JPY')), /invalid/);
  deepEqual(await row(db, dom), domBefore);
  deepEqual((await allTrips(db)).slice(0, before.length - 1), before.slice(0, before.length - 1));
});

test('switchTripToManual：rate_mode=manual・manual_rate=利用者の値・6列を全部 NULL に。記録・他の行は変わらない', async () => {
  const db = await newV8();
  const id = await autoTrip(db);
  await addRecord(db, id);
  const beforeHistory = await allHistory(db);
  equal(await A.switchTripToManual(db, id, 152.5), true);
  const r = await row(db, id);
  deepEqual([r.rate_mode, r.manual_rate, ...SIX.map((k) => r[k])], ['manual', 152.5, null, null, null, null, null, null]);
  deepEqual(await allHistory(db), beforeHistory);
  equal(await A.switchTripToManual(db, 99999, 1), false);
});

test('changeAutoTripLocalCurrency：値あり＝L と組を同じ1文で。値なし＝6列 NULL（R4）。新しい L が H と同じなら国内で rate_mode も NULL。自動の行・H の一致の時だけ', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const log = recordSql(db);
  equal(await A.changeAutoTripLocalCurrency(db, id, 'KRW', val('KRW', 'JPY', 0.1095)), true);
  equal(log.filter((s) => /UPDATE/.test(s)).length, 1, '1文');
  let r = await row(db, id);
  deepEqual([r.base_currency, r.manual_rate, r.rate_mode, r.auto_rate, r.auto_rate_local, r.auto_rate_home], ['KRW', 0, 'auto', 0.1095, 'KRW', 'JPY']);
  // 値なし（スナップショットに無い）
  equal(await A.changeAutoTripLocalCurrency(db, id, 'EUR', null), true);
  r = await row(db, id);
  deepEqual([r.base_currency, r.manual_rate, r.rate_mode, ...SIX.map((k) => r[k])], ['EUR', 0, 'auto', null, null, null, null, null, null]);
  // 国内になる（新しい L が H と同じ）
  equal(await A.changeAutoTripLocalCurrency(db, id, 'JPY', null), true);
  r = await row(db, id);
  deepEqual([r.base_currency, r.manual_rate, r.rate_mode, ...SIX.map((k) => r[k])], ['JPY', 0, null, null, null, null, null, null, null]);
  // 国内になった行は自動の行でないので、もう書けない
  equal(await A.changeAutoTripLocalCurrency(db, id, 'USD', val('USD', 'JPY')), false);
  // 値の H が旅行の今の H と違う・手動の行・旅行が無い
  const a2 = await autoTrip(db, 'USD', 'JPY');
  const before = await row(db, a2);
  equal(await A.changeAutoTripLocalCurrency(db, a2, 'KRW', val('KRW', 'EUR')), false);
  deepEqual(await row(db, a2), before);
  const m = await manualTrip(db, 'USD', 'JPY', 150);
  const mBefore = await row(db, m);
  equal(await A.changeAutoTripLocalCurrency(db, m, 'KRW', val('KRW', 'JPY')), false);
  equal(await A.changeAutoTripLocalCurrency(db, m, 'KRW', null), false);
  deepEqual(await row(db, m), mBefore);
  equal(await A.changeAutoTripLocalCurrency(db, 99999, 'KRW', null), false);
});

/* ───────────── insertTrip の自動 ───────────── */

test('insertTrip（自動）：同じ1回の INSERT で rate_mode=auto・manual_rate=0（渡した値は使わない）・6列。組が（L・H）と違えば行を作らず投げる', async () => {
  const db = await newV8();
  const log = recordSql(db);
  const id = await T.insertTrip(db, { name: 'a', budget_jpy: 5, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, autoRate: val('USD', 'JPY') });
  equal(log.filter((s) => /INSERT/.test(s)).length, 1);
  const r = await row(db, id);
  deepEqual(
    [r.rate_mode, r.manual_rate, r.auto_rate, r.auto_rate_local, r.auto_rate_home, r.auto_rate_date, r.auto_rate_provider, r.auto_rate_fetched_at, r.base_currency, r.target_currency],
    ['auto', 0, RATE, 'USD', 'JPY', '2026-12-02', 'frankfurter', FETCHED, 'USD', 'JPY'],
  );
  const n = (await allTrips(db)).length;
  for (const [local, home, v] of [['USD', 'JPY', val('EUR', 'JPY')], ['USD', 'JPY', val('USD', 'KRW')], ['USD', 'USD', val('USD', 'USD')], ['USD', 'JPY', { ...val('USD', 'JPY'), rate: 0 }]]) {
    await rejects(T.insertTrip(db, { name: 'x', budget_jpy: 0, base_currency: local, target_currency: home, manual_rate: 0, autoRate: v }), /invalid|does not match/);
  }
  equal((await allTrips(db)).length, n);
});

test('insertTrip（手動・国内）：v8 の列を書かない今の INSERT のまま（autoRate なし・null）。v8 の DB でも版 7 の DB でも同じ行・同じ SQL', async () => {
  for (const make of [newV7, newV8]) {
    const db = await make();
    const log = recordSql(db);
    const id1 = await T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', manual_rate: 150 });
    const id2 = await T.insertTrip(db, { name: 'b', budget_jpy: 1, base_currency: 'KRW', target_currency: 'KRW', manual_rate: 0, autoRate: null });
    const inserts = log.filter((s) => /INSERT/.test(s));
    equal(inserts.length, 2);
    for (const s of inserts) {
      equal(s, 'INSERT INTO trips (name, budget_jpy, base_currency, target_currency, manual_rate) VALUES (?, ?, ?, ?, ?)');
    }
    if ((await version(db)) === 8) {
      for (const id of [id1, id2]) {
        const r = await row(db, id);
        deepEqual(V8_KEYS.map((k) => r[k]), new Array(7).fill(null));
      }
    }
  }
});

test('insertTrip（自動）：版 7 の DB では no such column で投げ、行は作られない（明示に呼んだ時だけ落ちる）', async () => {
  const db = await newV7();
  equal(await version(db), 7);
  await rejects(T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, autoRate: val('USD', 'JPY') }), /no such column|no column named|v8/);
  equal((await allTrips(db)).length, 0);
  await assertThrowsV7(db);
});

async function assertThrowsV7(db) {
  const id = await manualTrip(db, 'USD', 'JPY', 150);
  const before = await row(db, id);
  await rejects(A.setTripAutoRate(db, id, val('USD', 'JPY')), /no such column|no column named/);
  await rejects(A.switchTripToAuto(db, id, val('USD', 'JPY')), /no such column|no column named/);
  await rejects(A.switchTripToManual(db, id, 1), /no such column|no column named/);
  await rejects(A.changeAutoTripLocalCurrency(db, id, 'KRW', null), /no such column|no column named/);
  await rejects(T.changeTripHomeCurrency(db, id, { target_currency: 'KRW', manual_rate: 0, budget_jpy: 0 }, val('USD', 'KRW')), /not available/);
  await rejects(A.assertTripV8Columns(db), /not available/);
  deepEqual(await row(db, id), before, '行は変わらない');
}

/* ───────────── updateTrip：自動の行の拒否 ───────────── */

test('updateTrip：自動の行へ base_currency・manual_rate を書く要求は、他の列を含めて何も書かず changes=0。名前・予算・期間だけなら通る', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const base = await row(db, id);
  for (const fields of [
    { base_currency: 'KRW' }, { manual_rate: 150 }, { manual_rate: 0 }, { base_currency: 'USD' },
    { name: 'changed', base_currency: 'KRW', manual_rate: 1 }, { name: 'changed', manual_rate: 5 }, { budget_jpy: 9, base_currency: 'EUR' },
  ]) {
    equal(await T.updateTrip(db, id, fields), 0, JSON.stringify(fields));
    deepEqual(await row(db, id), base, '行が1文字も変わらない（updated_at も）');
  }
  equal(await T.updateTrip(db, id, { name: 'n', budget_jpy: 7, started_at: '2026-12-10', ended_at: '2026-12-20' }), 1);
  const r = await row(db, id);
  deepEqual([r.name, r.budget_jpy, r.started_at, r.ended_at], ['n', 7, '2026-12-10', '2026-12-20']);
  deepEqual([r.rate_mode, r.manual_rate, ...SIX.map((k) => r[k])], [base.rate_mode, base.manual_rate, ...SIX.map((k) => base[k])]);
  equal(await T.updateTrip(db, id, {}), 0, '空は何もしない');
});

test('updateTrip：rate_mode が NULL・manual・知らない値・大文字違い・空の行は手動と読んで通す（自動は小文字の auto だけ）', async () => {
  const db = await newV8();
  for (const mode of [null, 'manual', 'foo', 'AUTO', 'Auto', '', ' auto', 'auto ']) {
    const id = await manualTrip(db, 'USD', 'JPY', 150);
    await db.runAsync('UPDATE trips SET rate_mode = ? WHERE id = ?', mode, id);
    equal(await T.updateTrip(db, id, { base_currency: 'KRW', manual_rate: 0.11, name: 'x' }), 1, `rate_mode=${JSON.stringify(mode)}`);
    const r = await row(db, id);
    deepEqual([r.base_currency, r.manual_rate, r.name, r.rate_mode], ['KRW', 0.11, 'x', mode]);
  }
});

test('updateTrip：存在しない旅行は 0 件。許可リストの検査は今までどおり（v8 の列は投げる）', async () => {
  const db = await newV8();
  equal(await T.updateTrip(db, 99999, { name: 'x' }), 0);
  equal(await T.updateTrip(db, 99999, { manual_rate: 1 }), 0);
  for (const key of V8_KEYS) await rejects(T.updateTrip(db, 1, { [key]: 'x' }), /not updatable/, key);
});

/* ───────────── C2：基準通貨の変更（SET の拡張） ───────────── */

const C2 = (target, manual, budget = 0) => ({ target_currency: target, manual_rate: manual, budget_jpy: budget });

test('C2（版 8）：自動で続ける時は1文で target_currency・manual_rate=0・budget・rate_mode=auto・6列が新しい組になる。他の旅行・updated_at 以外の列は変わらない', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const other = await autoTrip(db, 'EUR', 'JPY');
  const otherBefore = await row(db, other);
  const log = recordSql(db);
  const v = val('USD', 'KRW', 1370.5);
  equal(await T.changeTripHomeCurrency(db, id, C2('KRW', 0, 800000), v), true);
  const updates = log.filter((s) => /UPDATE/.test(s));
  equal(updates.length, 1, '1文');
  ok(/NOT EXISTS \(SELECT 1 FROM conversion_history WHERE conversion_history\.trip_id = trips\.id\)/.test(updates[0]));
  const r = await row(db, id);
  deepEqual(
    [r.target_currency, r.manual_rate, r.budget_jpy, r.rate_mode, r.auto_rate, r.auto_rate_local, r.auto_rate_home, r.auto_rate_date, r.auto_rate_provider, r.auto_rate_fetched_at, r.base_currency],
    ['KRW', 0, 800000, 'auto', 1370.5, 'USD', 'KRW', '2026-12-02', 'frankfurter', FETCHED, 'USD'],
  );
  deepEqual(await row(db, other), otherBefore);
});

test('C2（版 8）：記録が1件でもあれば何も書かず false（自動で続ける時も手動の時も）。旅行の行の全列・記録が不変', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  await addRecord(db, id);
  const before = await row(db, id);
  const historyBefore = await allHistory(db);
  equal(await T.changeTripHomeCurrency(db, id, C2('KRW', 0, 5), val('USD', 'KRW')), false);
  equal(await T.changeTripHomeCurrency(db, id, C2('KRW', 0.0007, 5)), false);
  equal(await T.changeTripHomeCurrency(db, id, C2('USD', 0, 5)), false);
  deepEqual(await row(db, id), before, 'updated_at を含めて全列が同じ（6列も新しい組にならない）');
  deepEqual(await allHistory(db), historyBefore);
  // 記録を消せば通る
  await H.clearHistory(db);
  equal(await T.changeTripHomeCurrency(db, id, C2('KRW', 0, 5), val('USD', 'KRW')), true);
  equal((await row(db, id)).auto_rate_home, 'KRW');
});

test('C2（版 8）：自動の旅行を手動・国内にする時は rate_mode と6列を同じ1文で直す（旧い基準通貨の自動の値を残さない）。手動の旅行は rate_mode=manual', async () => {
  const db = await newV8();
  // 自動 → 手動（H が変わる）
  const a = await autoTrip(db, 'USD', 'JPY');
  equal(await T.changeTripHomeCurrency(db, a, C2('KRW', 0.0007, 10)), true);
  let r = await row(db, a);
  deepEqual([r.target_currency, r.manual_rate, r.rate_mode, ...SIX.map((k) => r[k])], ['KRW', 0.0007, 'manual', null, null, null, null, null, null]);
  // 自動 → 国内（新しい H が L と同じ）
  const b = await autoTrip(db, 'USD', 'JPY');
  equal(await T.changeTripHomeCurrency(db, b, C2('USD', 0, 10)), true);
  r = await row(db, b);
  deepEqual([r.target_currency, r.manual_rate, r.rate_mode, ...SIX.map((k) => r[k])], ['USD', 0, null, null, null, null, null, null, null]);
  // 手動 → 手動
  const m = await manualTrip(db, 'EUR', 'JPY', 175);
  equal(await T.changeTripHomeCurrency(db, m, C2('USD', 1.1, 0)), true);
  r = await row(db, m);
  deepEqual([r.target_currency, r.manual_rate, r.rate_mode], ['USD', 1.1, 'manual']);
  // 旅行が無い
  equal(await T.changeTripHomeCurrency(db, 99999, C2('USD', 1, 0)), false);
});

test('C2（版 8）：自動で続ける時の値が、旅行の今の L と違う・新しい H と違う・manual_rate が 0 でない時は書かない（組と行の食い違いを書かない）', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const before = await row(db, id);
  // 値の H が新しい基準通貨と違う／manual_rate≠0：投げる
  await rejects(T.changeTripHomeCurrency(db, id, C2('KRW', 0, 0), val('USD', 'EUR')), /does not match the new home/);
  await rejects(T.changeTripHomeCurrency(db, id, C2('KRW', 5, 0), val('USD', 'KRW')), /does not match the new home/);
  // 値の L が行の今の L と違う（画面が読んだ後で L が変わった）：WHERE で 0 件
  equal(await T.changeTripHomeCurrency(db, id, C2('KRW', 0, 0), val('EUR', 'KRW')), false);
  deepEqual(await row(db, id), before);
});

test('C2：planTripHomeChangeV8（自動で続ける時は manual_rate を使わず 0・組が合わなければ invalid_auto_rate・手動・国内は今の planTripHomeChange と同じ）', () => {
  const trip = { base_currency: 'USD' };
  deepEqual(A.planTripHomeChangeV8(trip, { target_currency: 'KRW', manual_rate: 999, budget_jpy: 5, autoRate: val('USD', 'KRW') }), {
    ok: true, values: { target_currency: 'KRW', manual_rate: 0, budget_jpy: 5 }, autoRate: val('USD', 'KRW'),
  });
  for (const bad of [val('EUR', 'KRW'), val('USD', 'EUR'), { ...val('USD', 'KRW'), rate: 0 }]) {
    deepEqual(A.planTripHomeChangeV8(trip, { target_currency: 'KRW', manual_rate: 1, budget_jpy: 5, autoRate: bad }), { ok: false, reason: 'invalid_auto_rate' });
  }
  deepEqual(A.planTripHomeChangeV8(trip, { target_currency: 'XXX', manual_rate: 1, budget_jpy: 5, autoRate: val('USD', 'KRW') }), { ok: false, reason: 'invalid_currency' });
  deepEqual(A.planTripHomeChangeV8(trip, { target_currency: 'KRW', manual_rate: 1, budget_jpy: -1, autoRate: val('USD', 'KRW') }), { ok: false, reason: 'invalid_budget' });
  for (const input of [
    { target_currency: 'USD', manual_rate: 123, budget_jpy: 5 }, { target_currency: 'JPY', manual_rate: 150, budget_jpy: 0 },
    { target_currency: 'JPY', manual_rate: 0, budget_jpy: 0 }, { target_currency: 'ZZZ', manual_rate: 1, budget_jpy: 0 }, { target_currency: 'JPY', manual_rate: 1, budget_jpy: -1 },
  ]) {
    const expected = TC.planTripHomeChange(trip, input);
    const got = A.planTripHomeChangeV8(trip, { ...input, autoRate: null });
    deepEqual(expected.ok ? { ok: true, values: got.values } : got, expected.ok ? { ok: true, values: expected.values } : expected);
    if (expected.ok) equal(got.autoRate, null);
  }
});

/* ───────────── 版 7 の DB で今の関数が動く（本番・守りが閉じた端末） ───────────── */

test('版 7 の DB：今の旅行の関数（一覧・作成・更新・切り替え・アーカイブ・復元・C2・読み直し）が no such column にならず、流れた SQL に v8 の列が無い', async () => {
  const db = await newV7();
  equal(await version(db), 7);
  const log = recordSql(db);
  const a = await T.insertTrip(db, { name: 'a', budget_jpy: 1, base_currency: 'USD', manual_rate: 150 });
  const b = await T.insertTrip(db, { name: 'b', budget_jpy: 1, base_currency: 'KRW', target_currency: 'KRW', manual_rate: 0 });
  await T.setActiveTrip(db, a);
  // trip-edit・rate-setup と同じ列の組（base_currency・manual_rate を含む）
  equal(await T.updateTrip(db, a, { name: 'z', budget_jpy: 9, base_currency: 'EUR', manual_rate: 175, started_at: '2026-12-01', ended_at: '2026-12-09' }), 1);
  equal(await T.updateTrip(db, a, { manual_rate: 176 }), 1);
  equal(await T.updateTrip(db, a, { started_at: '2026-12-02' }), 1);
  equal(await T.updateTrip(db, 99999, { manual_rate: 1 }), 0);
  equal(await T.changeTripHomeCurrency(db, a, C2('USD', 1.1, 5)), true);
  equal((await T.getTripById(db, a)).target_currency, 'USD');
  equal(await T.getTripHomeCurrency(db, a), 'USD');
  equal(await T.checkTripHomeBeforeSave(db, a, 'USD'), 'ok');
  equal(await T.hasAnyTripData(db), true);
  deepEqual((await T.getActiveTrips(db)).map((t) => t.id).sort(), [a, b].sort());
  equal((await T.getAllTrips(db)).length, 2);
  await T.archiveTrip(db, b);
  await T.restoreTrip(db, b);
  await addRecord(db, b);
  equal(await T.changeTripHomeCurrency(db, b, C2('USD', 1, 0)), false, '記録があれば拒否（今までどおり）');
  for (const s of log) {
    if (/PRAGMA table_info\(trips\)/.test(s)) continue; // 版の見分け（読み取りだけ）
    ok(!V8_NAME.test(s), `版 7 で流れた SQL に v8 の列がある: ${s}`);
  }
  equal(await version(db), 7);
});

test('版 7 の DB：updateTrip・C2 が流す SQL は、W-08 より前（HEAD ec476eb）と文字まで同じ', async () => {
  const db = await newV7();
  const id = await manualTrip(db, 'USD', 'JPY', 150);
  const log = recordSql(db);
  await T.updateTrip(db, id, { base_currency: 'EUR', manual_rate: 175 });
  await T.updateTrip(db, id, { name: 'n' });
  await T.changeTripHomeCurrency(db, id, C2('KRW', 0.0007, 1));
  const writes = log.filter((s) => /^(UPDATE|INSERT)/.test(s.trim()));
  deepEqual(writes, [
    "UPDATE trips SET base_currency = ?, manual_rate = ?, updated_at = datetime('now') WHERE id = ?",
    "UPDATE trips SET name = ?, updated_at = datetime('now') WHERE id = ?",
    `UPDATE trips
        SET target_currency = ?, manual_rate = ?, budget_jpy = ?, updated_at = datetime('now')
      WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM conversion_history WHERE conversion_history.trip_id = trips.id)`,
  ]);
});

test('版 8 の DB で v8 の列が NULL の旅行：名前・予算だけの updateTrip の SQL は今までと同じ（条件を足さない）。base_currency・manual_rate を含む時だけ自動でない行の条件が付く', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 150);
  const log = recordSql(db);
  await T.updateTrip(db, id, { name: 'n', budget_jpy: 3 });
  await T.updateTrip(db, id, { manual_rate: 151 });
  const writes = log.filter((s) => /^UPDATE/.test(s.trim()));
  deepEqual(writes, [
    "UPDATE trips SET name = ?, budget_jpy = ?, updated_at = datetime('now') WHERE id = ?",
    "UPDATE trips SET manual_rate = ?, updated_at = datetime('now') WHERE id = ? AND (rate_mode IS NULL OR rate_mode <> 'auto')",
  ]);
});

test('版の見分け：hasTripV8Columns は版 7 で false・版 8 で true（列名の大文字小文字を区別しない）。見つかった時だけ覚える', async () => {
  const v7 = await newV7();
  equal(await A.hasTripV8Columns(v7), false);
  equal(await A.hasTripV8Columns(v7), false);
  // 同じ接続を後から v8 にしても、false を覚えていない
  await migrateDatabase(v7, { allowV8: true });
  equal(await A.hasTripV8Columns(v7), true);
  const v8 = await newV8();
  const log = recordSql(v8);
  equal(await A.hasTripV8Columns(v8), true);
  equal(await A.hasTripV8Columns(v8), true);
  equal(log.filter((s) => /PRAGMA/.test(s)).length, 1, '見つかった後は読み直さない');
});

/* ───────────── T-FX-3 / INV-01：記録は1列も変わらない ───────────── */

test('T-FX-3：記録のある旅行・無い旅行・自動・手動・国内で、W-08 の全関数と updateTrip・C2 を（成功も拒否も）流しても、conversion_history の全列・exchange_rates が前後で同じ', async () => {
  const db = await newV8();
  const withRec = await autoTrip(db, 'USD', 'JPY');
  const withRecManual = await manualTrip(db, 'EUR', 'JPY', 175);
  const empty = await autoTrip(db, 'KRW', 'JPY', val('KRW', 'JPY', 0.1));
  const dom = await manualTrip(db, 'JPY', 'JPY', 0);
  await addRecord(db, withRec, 150);
  await addRecord(db, withRecManual, 175);
  await H.insertHistory(db, { currency: 'KRW', foreign_amount: 1, jpy_amount: 1, rate_used: 0.1, trip_id: null });
  await R.upsertRate(db, 'USD', 151);
  const historyBefore = await allHistory(db);
  const ratesBefore = await allRates(db);
  const ids = [withRec, withRecManual, empty, dom, 99999];
  for (const id of ids) {
    await A.setTripAutoRate(db, id, val('USD', 'JPY', 160));
    await A.setTripAutoRate(db, id, val('KRW', 'JPY', 0.2));
    await A.switchTripToAuto(db, id, val('EUR', 'JPY'));
    await A.switchTripToAuto(db, id, val('USD', 'JPY'));
    await A.switchTripToManual(db, id, 155);
    await A.switchTripToAuto(db, id, val('USD', 'JPY'));
    await A.changeAutoTripLocalCurrency(db, id, 'GBP', val('GBP', 'JPY'));
    await A.changeAutoTripLocalCurrency(db, id, 'JPY', null);
    await T.updateTrip(db, id, { base_currency: 'USD', manual_rate: 3, name: 'x' });
    await T.changeTripHomeCurrency(db, id, C2('KRW', 0.5, 1));
    await T.changeTripHomeCurrency(db, id, C2('USD', 0, 1));
    await T.insertTrip(db, { name: 'n', budget_jpy: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, autoRate: val('USD', 'JPY') });
  }
  deepEqual(await allHistory(db), historyBefore, 'conversion_history の全列');
  deepEqual(await allRates(db), ratesBefore, 'exchange_rates の全行');
});

test('T-FX-5：自動の旅行で保存 → setTripAutoRate で別の値へ更新 → 保存済みの記録の rate_used は保存した時の値のまま。新しい記録は新しい値', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', val('USD', 'JPY', 150));
  const rateOf = async () => (await row(db, id)).auto_rate;
  await addRecord(db, id, await rateOf());
  const first = await allHistory(db);
  equal(await A.setTripAutoRate(db, id, val('USD', 'JPY', 160)), true);
  deepEqual(await allHistory(db), first, '既にある記録の行は全列が同じ');
  equal(first[0].rate_used, 150);
  await addRecord(db, id, await rateOf());
  const all = await allHistory(db);
  deepEqual(all.map((r) => r.rate_used), [150, 160]);
  deepEqual(all[0], first[0]);
});

test('T-FX-5：手動へ切り替えても L の変更でも、保存済みの記録の全列は変わらない（switchTripToManual・changeAutoTripLocalCurrency）', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  await addRecord(db, id, RATE);
  const before = await allHistory(db);
  await A.changeAutoTripLocalCurrency(db, id, 'KRW', val('KRW', 'JPY', 0.1));
  await A.switchTripToManual(db, id, 0.11);
  await A.switchTripToAuto(db, id, val('KRW', 'JPY', 0.12));
  deepEqual(await allHistory(db), before);
});

/* ───────────── T-FX-8：新 Build の書き手の不変条件（DB と Web を同じ乱数の列で） ───────────── */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const CODES = ['USD', 'KRW', 'EUR', 'JPY', 'GBP'];
const projection = (r) => ({
  id: r.id, name: r.name, base_currency: r.base_currency, target_currency: r.target_currency, manual_rate: r.manual_rate, budget_jpy: r.budget_jpy,
  started_at: r.started_at ?? null, ended_at: r.ended_at ?? null,
  ...Object.fromEntries(V8_KEYS.map((k) => [k, r[k] ?? null])),
});

/** DB の書き手を、Web の書き手と同じ口（async）に合わせる */
function dbAdapter(db) {
  return {
    async insert(p) {
      return T.insertTrip(db, p);
    },
    async update(id, fields) {
      const changes = await T.updateTrip(db, id, fields);
      return A.classifyTripEdit(await T.getTripById(db, id), fields, changes);
    },
    setAuto: (id, v) => A.setTripAutoRate(db, id, v),
    toAuto: (id, v) => A.switchTripToAuto(db, id, v),
    toManual: (id, rate) => A.switchTripToManual(db, id, rate),
    changeLocal: (id, local, v) => A.changeAutoTripLocalCurrency(db, id, local, v),
    async c2(id, input) {
      const trip = await T.getTripById(db, id);
      if (!trip) return false;
      const plan = A.planTripHomeChangeV8(trip, input);
      if (!plan.ok) return false;
      return T.changeTripHomeCurrency(db, id, plan.values, plan.autoRate);
    },
    addRecord: (id) => addRecord(db, id),
    async rows() {
      return (await allTrips(db)).map(projection);
    },
  };
}

function webAdapter() {
  let rows = [];
  let nextId = 1;
  const history = [];
  const NOW = '2026-12-03 06:10:00';
  return {
    async insert(p) {
      const target = TC.assertNewTripHome(p.target_currency ?? 'JPY');
      const auto = p.autoRate == null ? null : A.assertAutoRateForNewTrip(p.autoRate, p.base_currency, target);
      // hooks の createTrip と同じ行の作り方
      rows = [
        ...rows,
        {
          id: nextId, name: p.name, base_currency: p.base_currency, target_currency: target, manual_rate: auto === null ? p.manual_rate : 0, budget_jpy: p.budget_jpy,
          started_at: null, ended_at: null, is_active: 0, created_at: NOW, updated_at: NOW, archived_at: null,
          ...(auto === null ? {} : A.autoTripColumns(auto)),
        },
      ];
      return nextId++;
    },
    async update(id, fields) {
      const result = A.editTripInRows(rows, id, fields, NOW);
      rows = result.rows;
      return result.outcome;
    },
    async setAuto(id, v) {
      const r = A.setTripAutoRateInRows(rows, id, v);
      rows = r.rows;
      return r.changed;
    },
    async toAuto(id, v) {
      const r = A.switchTripToAutoInRows(rows, id, v, NOW);
      rows = r.rows;
      return r.changed;
    },
    async toManual(id, rate) {
      const r = A.switchTripToManualInRows(rows, id, rate, NOW);
      rows = r.rows;
      return r.changed;
    },
    async changeLocal(id, local, v) {
      const r = A.changeAutoTripLocalCurrencyInRows(rows, id, local, v, NOW);
      rows = r.rows;
      return r.changed;
    },
    async c2(id, input) {
      const trip = rows.find((t) => t.id === id);
      if (!trip) return false;
      const plan = A.planTripHomeChangeV8(trip, input);
      if (!plan.ok) return false;
      const r = A.changeTripHomeInRowsV8(rows, history.map((h) => ({ trip_id: h })), id, plan.values, plan.autoRate, NOW);
      rows = r.trips;
      return r.changed;
    },
    async addRecord(id) {
      history.push(id);
    },
    async rows() {
      return rows.map(projection);
    },
  };
}

function checkInvariants(rows, legacy, where) {
  for (const r of rows) {
    const isAuto = r.rate_mode === 'auto';
    const six = SIX.map((k) => r[k]);
    ok(six.every((x) => x === null) || six.every((x) => x !== null), `②6列は全部値か全部 NULL（${where}）id=${r.id}`);
    if (!isAuto) ok(six.every((x) => x === null), `③自動でない行の6列は NULL（${where}）id=${r.id}`);
    if (isAuto && !legacy.has(r.id)) equal(r.manual_rate, 0, `①自動の行の manual_rate は 0（${where}）id=${r.id}`);
  }
}

async function randomRun(seed, makeA, makeB, steps = 60, stats = {}) {
  const rnd = mulberry32(seed);
  const count = (key) => { stats[key] = (stats[key] ?? 0) + 1; };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const a = await makeA();
  const b = await makeB();
  const legacy = new Set();
  let n = 0;
  const both = async (fn) => {
    const ra = await fn(a);
    const rb = await fn(b);
    deepEqual(rb, ra, `DB と Web の戻り値が同じ（seed=${seed}）`);
    return ra;
  };
  // L≠H の値だけを作る（L＝H の値は assertAutoRateValue が投げる。別途試験済み）。75% は行の今の組と同じ・残りは別の組
  const other = (c) => pick(CODES.filter((x) => x !== c));
  const randomValue = (local, home) => {
    if (rnd() < 0.75 && local !== home) return val(local, home, 1 + rnd() * 200);
    const l = pick(CODES);
    return val(l, other(l), 1 + rnd() * 200);
  };
  for (let step = 0; step < steps; step++) {
    const rows = await a.rows();
    const target = rows.length === 0 || rnd() < 0.1 ? 99999 : pick(rows).id;
    const t = rows.find((r) => r.id === target);
    const local = t?.base_currency ?? pick(CODES);
    const home = t?.target_currency ?? 'JPY';
    const kind = Math.floor(rnd() * 12);
    let label = String(kind);
    if (rows.length < 3 || kind === 0) {
      const l = pick(CODES);
      const h = pick(CODES);
      const mode = Math.floor(rnd() * 3);
      label = `insert${mode}`;
      const p = { name: `t${n++}`, budget_jpy: 10, base_currency: l, target_currency: h, manual_rate: l === h ? 0 : 1 + rnd() };
      if (mode === 0 && l !== h) p.autoRate = rnd() < 0.8 ? val(l, h, 1 + rnd() * 100) : val(l, other(l), 5);
      if (p.autoRate && (p.autoRate.local !== l || p.autoRate.home !== h)) {
        // 組が合わない自動の作成は投げる（行は作られない）
        await rejects(a.insert(p), /does not match/);
        await rejects(b.insert(p), /does not match/);
        continue;
      }
      await a.insert(p);
      await b.insert(p);
    } else if (kind <= 2) {
      label = 'setAuto';
      const v = randomValue(local, home);
      if (await both((x) => x.setAuto(target, v))) count('setAuto:true'); else count('setAuto:false');
    } else if (kind === 3 || kind === 4) {
      label = 'toAuto';
      const v = randomValue(local, home);
      const r = await both((x) => x.toAuto(target, v));
      if (r) { legacy.delete(target); count('toAuto:true'); } else count('toAuto:false');
    } else if (kind === 5) {
      label = 'toManual';
      const rate = 1 + rnd() * 10;
      const r = await both((x) => x.toManual(target, rate));
      if (r) { legacy.delete(target); count('toManual:true'); } else count('toManual:false');
    } else if (kind === 6 || kind === 7) {
      label = 'changeLocal';
      const l = pick(CODES);
      const v = rnd() < 0.4 ? null : rnd() < 0.8 ? val(l, home === l ? other(l) : home, 2 + rnd()) : val(l, other(l), 3);
      let outA;
      let outB;
      try { outA = await a.changeLocal(target, l, v); } catch (e) { outA = e.message; }
      try { outB = await b.changeLocal(target, l, v); } catch (e) { outB = e.message; }
      deepEqual(outB, outA);
      count(`changeLocal:${typeof outA === 'string' ? 'threw' : outA}`);
      if (outA === true) legacy.delete(target);
    } else if (kind === 8 || kind === 9) {
      label = 'c2';
      const h = pick(CODES);
      const input = { target_currency: h, manual_rate: rnd() < 0.2 ? 0 : 1 + rnd(), budget_jpy: 5 };
      if (rnd() < 0.5) input.autoRate = rnd() < 0.85 && local !== h ? val(local, h, 1 + rnd() * 50) : val(other(h), h, 7);
      let outA;
      let outB;
      try { outA = await a.c2(target, input); } catch (e) { outA = e.message; }
      try { outB = await b.c2(target, input); } catch (e) { outB = e.message; }
      deepEqual(outB, outA);
      count(`c2:${typeof outA === 'string' ? 'threw' : outA}${input.autoRate ? ':auto' : ''}`);
      if (outA === true) legacy.delete(target);
    } else if (kind === 10) {
      label = 'update';
      const fields = pick([{ name: 'x' }, { budget_jpy: 3 }, { base_currency: pick(CODES) }, { manual_rate: 1 + rnd() }, { name: 'y', manual_rate: 2 }, { base_currency: 'USD', manual_rate: 3 }]);
      const before = await a.rows();
      const out = await both((x) => x.update(target, fields));
      // ④ 自動の行へ base_currency・manual_rate を送ると拒否され、行は同じ
      const isAuto = t?.rate_mode === 'auto';
      if (isAuto && ('base_currency' in fields || 'manual_rate' in fields)) {
        deepEqual(out, { ok: false, reason: 'auto_trip_rate_locked' });
        deepEqual(await a.rows(), before);
        count('update:locked');
      } else if (out.ok) count('update:ok');
    } else {
      label = 'record';
      if (t) await both((x) => x.addRecord(target));
    }
    const ra = await a.rows();
    const rb = await b.rows();
    deepEqual(rb, ra, `DB と Web の行が同じ（seed=${seed} step=${step} ${label}）`);
    checkInvariants(ra, legacy, `seed=${seed} step=${step} ${label}`);
  }
}

test('T-FX-8：新 Build の書き手を任意の順で流しても、自動の行の manual_rate は 0・6列は全部値か全部 NULL・自動でない行の6列は NULL。DB と Web が同じ結果（種を固定した複数の列）', async () => {
  const stats = {};
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    await randomRun(seed, async () => dbAdapter(await newV8()), async () => webAdapter(), 80, stats);
  }
  // 乱数の列が空振りでないこと（成功も拒否も何度も起きている）
  for (const key of ['setAuto:true', 'setAuto:false', 'toAuto:true', 'toAuto:false', 'toManual:true', 'changeLocal:true', 'changeLocal:false', 'c2:true', 'c2:true:auto', 'c2:false', 'update:locked', 'update:ok']) {
    ok((stats[key] ?? 0) >= 3, `${key} が ${stats[key] ?? 0} 回しか起きていない: ${JSON.stringify(stats)}`);
  }
});

test('T-FX-8：旧 Build が書いた状態（自動の行に manual_rate>0＝R3）から始める。setTripAutoRate は上書きせず、updateTrip は拒み、利用者の確定の関数だけが直す', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  // 旧 Build の旅行の編集（HEAD の updateTrip と同じ SQL：渡された列だけ SET。v8 の列に触れない）
  await db.runAsync("UPDATE trips SET manual_rate = ?, updated_at = datetime('now') WHERE id = ?", 151, id);
  const r3 = await row(db, id);
  equal(await A.setTripAutoRate(db, id, val('USD', 'JPY', 160)), false);
  equal(await T.updateTrip(db, id, { manual_rate: 5 }), 0);
  deepEqual(await row(db, id), r3);
  equal(await A.switchTripToManual(db, id, 151), true, '「手動のまま使う」');
  deepEqual((await row(db, id)).rate_mode, 'manual');
  // もう一度 R3 にして「自動に戻す」
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 152, auto_rate = ?, auto_rate_local = 'USD', auto_rate_home = 'JPY', auto_rate_date = '2026-12-01', auto_rate_provider = 'ecb', auto_rate_fetched_at = ? WHERE id = ?", 1, FETCHED, id);
  equal(await A.switchTripToAuto(db, id, val('USD', 'JPY', 161)), true);
  const r = await row(db, id);
  deepEqual([r.rate_mode, r.manual_rate, r.auto_rate], ['auto', 0, 161]);
});

/* ───────────── M-7：旧 Build の書き込みの後（旧 Build と同じ SQL を手で書く） ───────────── */

test('M-7：S0（新 Build の自動の旅行）に旧 Build の操作（HEAD の updateTrip・旧 C2・旧 insertTrip と同じ SQL）をした後、rate_mode と6列は同じで、resolveTripRate が §7-7 の読み方と一致する。組の違う値は使われない', async () => {
  const NOW = new Date('2026-12-03T12:00:00.000Z');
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
  const s0 = async (db) => autoTrip(db, 'USD', 'JPY', val('USD', 'JPY', 152.5));
  const cases = [
    // [id, 旧 Build の操作, 期待（mode, rate, source）]
    ['O-1 何もしない', async () => {}, { mode: 'auto', rate: 152.5, source: 'auto' }],
    ['O-2 L そのまま・レート X', (db, id) => oldUpdate(db, id, { manual_rate: 151 }), { mode: 'manual', rate: 151, source: 'manual' }],
    ['O-3 L を KRW に・レート X', (db, id) => oldUpdate(db, id, { base_currency: 'KRW', manual_rate: 0.11 }), { mode: 'manual', rate: 0.11, source: 'manual' }],
    ['O-4 L を H に（国内）', (db, id) => oldUpdate(db, id, { base_currency: 'JPY', manual_rate: 0 }), { mode: 'domestic', rate: 0, source: 'none' }],
    ['O-6 L を JPY・H=EUR の旅行', async (db, id) => { await db.runAsync("UPDATE trips SET target_currency = 'EUR' WHERE id = ?", id); await oldUpdate(db, id, { base_currency: 'JPY', manual_rate: 0 }); }, { mode: 'auto', rate: 0, source: 'auto' }],
    ['O-7 レートの設定で X', (db, id) => oldUpdate(db, id, { manual_rate: 150 }), { mode: 'manual', rate: 150, source: 'manual' }],
    ['O-8 C2 で H=KRW・m>0', (db, id) => oldC2(db, id, 'KRW', 1370, 0), { mode: 'manual', rate: 1370, source: 'manual' }],
    ['O-9 C2 で H=KRW・manual_rate=0', (db, id) => oldC2(db, id, 'KRW', 0, 0), { mode: 'auto', rate: 0, source: 'auto' }],
    ['O-10 C2 で H=L（国内）', (db, id) => oldC2(db, id, 'USD', 0, 0), { mode: 'domestic', rate: 0, source: 'none' }],
    ['O-11 O-9 の後に H を戻す', async (db, id) => { await oldC2(db, id, 'KRW', 0, 0); await oldC2(db, id, 'JPY', 0, 0); }, { mode: 'auto', rate: 152.5, source: 'auto' }],
    ['O-12 O-3 の後に L を戻しレート Y', async (db, id) => { await oldUpdate(db, id, { base_currency: 'KRW', manual_rate: 0.11 }); await oldUpdate(db, id, { base_currency: 'USD', manual_rate: 149 }); }, { mode: 'manual', rate: 149, source: 'manual' }],
  ];
  for (const [label, op, want] of cases) {
    const db = await newV8();
    const id = await s0(db);
    const before = await row(db, id);
    await op(db, id);
    const after = await row(db, id);
    deepEqual(V8_KEYS.map((k) => after[k]), V8_KEYS.map((k) => before[k]), `${label}：旧 Build は rate_mode と6列を変えない`);
    const resolved = RC.resolveTripRate(after, NOW, false);
    deepEqual({ mode: resolved.mode, rate: resolved.rate, source: resolved.provenance.source }, want, label);
    // 組の違う自動の値は使われない（INV-22）
    if (resolved.provenance.source === 'auto' && resolved.rate > 0) {
      equal(after.auto_rate_local, after.base_currency, label);
      equal(after.auto_rate_home, after.target_currency, label);
    }
  }
  // O-13：旧 insertTrip（列を指定した INSERT）は v8 の列を書かない
  const db = await newV8();
  await db.runAsync('INSERT INTO trips (name, budget_jpy, base_currency, target_currency, manual_rate) VALUES (?, ?, ?, ?, ?)', 'old', 1, 'USD', 'JPY', 150);
  const o13 = await row(db, 1);
  deepEqual(V8_KEYS.map((k) => o13[k]), new Array(7).fill(null));
  deepEqual(RC.resolveTripRate(o13, NOW, false).mode, 'manual');
  // O-16・O-17：新 Build が手動にした行・L を変えて組が NULL の自動の行を旧 Build が編集
  const m = await autoTrip(db, 'USD', 'JPY');
  await A.switchTripToManual(db, m, 150);
  await oldUpdate(db, m, { manual_rate: 148 });
  const mRow = await row(db, m);
  equal(mRow.rate_mode, 'manual');
  deepEqual(RC.resolveTripRate(mRow, NOW, false).rate, 148);
  const n = await autoTrip(db, 'USD', 'JPY');
  await A.changeAutoTripLocalCurrency(db, n, 'KRW', null);
  await oldUpdate(db, n, { manual_rate: 0.11 });
  const nRow = await row(db, n);
  deepEqual([nRow.rate_mode, nRow.auto_rate], ['auto', null]);
  const nResolved = RC.resolveTripRate(nRow, NOW, false);
  deepEqual([nResolved.mode, nResolved.rate, nResolved.manualEnteredWhileAuto], ['manual', 0.11, true]);
});

/* ───────────── Web：editTrip の拒否・書き込み関数 ───────────── */

const webRow = (over = {}) => ({
  id: 1, name: 'w', base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, budget_jpy: 0, started_at: null, ended_at: null,
  is_active: 1, created_at: '2026-12-01 00:00:00', updated_at: '2026-12-01 00:00:00', archived_at: null, ...over,
});

test('Web editTrip（editTripInRows）：自動の行への base_currency・manual_rate は他の列を含めて何も書かず拒否。手動の行・名前だけは通る。許可リストに無い列は投げる', () => {
  const auto = webRow({ rate_mode: 'auto', manual_rate: 0, ...A.autoValueColumns(val('USD', 'JPY')) });
  const rows = [auto, webRow({ id: 2 })];
  const NOW = '2026-12-03 06:00:00';
  for (const fields of [{ base_currency: 'KRW' }, { manual_rate: 5 }, { name: 'n', manual_rate: 5 }, { budget_jpy: 1, base_currency: 'EUR' }]) {
    const r = A.editTripInRows(rows, 1, fields, NOW);
    deepEqual(r.outcome, { ok: false, reason: 'auto_trip_rate_locked' });
    deepEqual(r.rows, rows);
  }
  const ok1 = A.editTripInRows(rows, 1, { name: 'n', budget_jpy: 5 }, NOW);
  deepEqual(ok1.outcome, { ok: true });
  equal(ok1.rows[0].name, 'n');
  equal(ok1.rows[0].updated_at, NOW);
  deepEqual(A.editTripInRows(rows, 2, { base_currency: 'KRW', manual_rate: 0.11 }, NOW).outcome, { ok: true });
  deepEqual(A.editTripInRows(rows, 99, { name: 'x' }, NOW).outcome, { ok: false, reason: 'not_found' });
  for (const mode of [null, undefined, 'manual', 'foo', 'AUTO', '']) {
    deepEqual(A.editTripInRows([webRow({ rate_mode: mode })], 1, { manual_rate: 1 }, NOW).outcome, { ok: true }, `rate_mode=${JSON.stringify(mode)}`);
  }
  for (const key of ['target_currency', ...V8_KEYS, 'id', 'created_at']) throws(() => A.editTripInRows(rows, 1, { [key]: 'x' }, NOW), /not updatable/, key);
});

test('classifyTripEdit：件数 0 ＋ base_currency・manual_rate ＋ 自動の行＝拒否。行が無ければ（列が空でも）not_found。件数があれば ok。件数 0 は成功にしない', () => {
  const auto = { rate_mode: 'auto' };
  deepEqual(A.classifyTripEdit(auto, { manual_rate: 1 }, 0), { ok: false, reason: 'auto_trip_rate_locked' });
  deepEqual(A.classifyTripEdit(auto, { base_currency: 'KRW' }, 0), { ok: false, reason: 'auto_trip_rate_locked' });
  deepEqual(A.classifyTripEdit(auto, { name: 'x' }, 1), { ok: true });
  deepEqual(A.classifyTripEdit(auto, { manual_rate: 1 }, 1), { ok: true });
  deepEqual(A.classifyTripEdit(null, { name: 'x' }, 0), { ok: false, reason: 'not_found' });
  deepEqual(A.classifyTripEdit(null, {}, 0), { ok: false, reason: 'not_found' }, '列が空でも、行が無ければ not_found（Web と同じ）');
  deepEqual(A.classifyTripEdit(auto, {}, 0), { ok: true }, '列が空なら何も書かない成功');
  deepEqual(A.classifyTripEdit({ rate_mode: null }, {}, 0), { ok: true });
  // 件数 0 は成功にしない：行は手動なのに書かれていない（拒否の後で方式が変わった・読む前に行が変わった）→ not_applied
  deepEqual(A.classifyTripEdit({ rate_mode: null }, { manual_rate: 1 }, 0), { ok: false, reason: 'not_applied' });
  deepEqual(A.classifyTripEdit({ rate_mode: 'manual' }, { base_currency: 'KRW' }, 0), { ok: false, reason: 'not_applied' });
  deepEqual(A.classifyTripEdit({}, { manual_rate: 1 }, 0), { ok: false, reason: 'not_applied' }, '版 7 の行（rate_mode の欄が無い）は手動');
  deepEqual(A.classifyTripEdit({ rate_mode: 'manual' }, { name: 'x' }, 0), { ok: false, reason: 'not_applied' }, '名前だけでも、件数 0 なら成功にしない');
  deepEqual(A.classifyTripEdit({ rate_mode: 'AUTO' }, { manual_rate: 1 }, 0), { ok: false, reason: 'not_applied' }, '大文字違いは手動（読む側と同じ）');
});

test('Web の書き込み関数：手動の行・組の違う行を書かず、書く時は条件どおり。updated_at は setTripAutoRate だけ変えない', () => {
  const NOW = '2026-12-03 06:00:00';
  const auto = webRow({ rate_mode: 'auto', manual_rate: 0, ...A.autoValueColumns(val('USD', 'JPY', 150)) });
  const manual = webRow({ id: 2 });
  const rows = [auto, manual];
  let r = A.setTripAutoRateInRows(rows, 1, val('USD', 'JPY', 160));
  equal(r.changed, true);
  equal(r.rows[0].auto_rate, 160);
  equal(r.rows[0].updated_at, auto.updated_at);
  equal(A.setTripAutoRateInRows(rows, 2, val('USD', 'JPY')).changed, false);
  equal(A.setTripAutoRateInRows(rows, 1, val('KRW', 'JPY')).changed, false);
  equal(A.setTripAutoRateInRows([{ ...auto, manual_rate: 3 }], 1, val('USD', 'JPY')).changed, false);
  r = A.switchTripToAutoInRows(rows, 2, val('USD', 'JPY'), NOW);
  equal(r.changed, true);
  deepEqual([r.rows[1].rate_mode, r.rows[1].manual_rate, r.rows[1].updated_at], ['auto', 0, NOW]);
  r = A.switchTripToManualInRows(rows, 1, 155, NOW);
  deepEqual([r.rows[0].rate_mode, r.rows[0].manual_rate, r.rows[0].auto_rate, r.rows[0].auto_rate_fetched_at], ['manual', 155, null, null]);
  throws(() => A.switchTripToManualInRows(rows, 1, 0, NOW), /manual rate/);
});

/* ───────────── T-FX-7：Web の読み込み2か所が v8 の欄を写す ───────────── */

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
const STORED_V8 = {
  rate_mode: 'auto', auto_rate: 152.37894736842105, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-02',
  auto_rate_provider: 'frankfurter', auto_rate_fetched_at: FETCHED,
};
const STORED_COVER = { cover_photo: 'blob:cover', cover_x: 0.2, cover_y: 0.8, cover_scale: 1.5 };
const storedTrip = (over = {}) => ({
  id: 1, name: 'w', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, budget_jpy: 0, started_at: null, ended_at: null,
  is_active: 1, created_at: '2026-12-01 00:00:00', updated_at: '2026-12-01 00:00:00', archived_at: null, ...STORED_V8, color: 'sea', ...STORED_COVER, ...over,
});

test('T-FX-7：use-trips.ts の loadAll → persistAll・use-all-history.web.ts の loadAllTrips が、旅行の7欄を落とさない（v8 の欄あり・無し・手動の行）', () => {
  const rows = [storedTrip(), storedTrip({ id: 2, rate_mode: 'manual', manual_rate: 150, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }), storedTrip({ id: 3, rate_mode: 'foo' })];
  const legacy = { id: 9, name: 'old', base_currency: 'USD', manual_rate: 150 }; // v8 の欄が無い行（旧い保存）
  const nullFields = Object.fromEntries(V8_KEYS.map((k) => [k, null]));

  const ls1 = fakeStorage({ 'travelrate:trips': JSON.stringify([...rows, legacy]) });
  const useTrips = extractFns('../../hooks/use-trips.ts', ['loadAll', 'persistAll'], { localStorage: ls1, STORAGE_KEY: 'travelrate:trips', fillTripColors, copyCoverColumns });
  const loaded = useTrips.loadAll();
  for (const [i, r] of rows.entries()) for (const k of V8_KEYS) equal(loaded[i][k], r[k], `loadAll ${k} id=${r.id}`);
  deepEqual(V8_KEYS.map((k) => loaded[3][k]), V8_KEYS.map(() => null), '欄が無い行は null');
  useTrips.persistAll(loaded);
  const back = JSON.parse(ls1.getItem('travelrate:trips'));
  for (const [i, r] of rows.entries()) for (const k of V8_KEYS) equal(back[i][k], r[k], `書き戻し ${k} id=${r.id}`);
  deepEqual(Object.fromEntries(V8_KEYS.map((k) => [k, back[3][k]])), nullFields);
  for (const k of Object.keys(STORED_COVER)) deepEqual(back.map((t) => t[k]), [...rows.map((t) => t[k]), null], `表紙の ${k}`);

  const ls2 = fakeStorage({ 'travelrate:trips': JSON.stringify(rows) });
  const allHist = extractFns('../../hooks/use-all-history.web.ts', ['loadAllTrips'], { localStorage: ls2, TRIPS_KEY: 'travelrate:trips', fillTripColors, copyCoverColumns });
  const trips = allHist.loadAllTrips();
  for (const [i, r] of rows.entries()) for (const k of V8_KEYS) equal(trips[i][k], r[k], `loadAllTrips ${k} id=${r.id}`);
  for (const k of Object.keys(STORED_COVER)) equal(trips[0][k], STORED_COVER[k], `loadAllTrips 表紙の ${k}`);
});

test('T-FX-7：往復の後の全欄が同じ（deepEqual）。W-08 の Web 関数で書いた行も、読み込み→書き戻しで変わらない', () => {
  const rows = [storedTrip()];
  const ls = fakeStorage({ 'travelrate:trips': JSON.stringify(rows) });
  const fns = extractFns('../../hooks/use-trips.ts', ['loadAll', 'persistAll'], { localStorage: ls, STORAGE_KEY: 'travelrate:trips', fillTripColors, copyCoverColumns });
  fns.persistAll(fns.loadAll());
  deepEqual(JSON.parse(ls.getItem('travelrate:trips')), rows);
  const r = A.changeAutoTripLocalCurrencyInRows(fns.loadAll(), 1, 'KRW', val('KRW', 'JPY', 0.1), '2026-12-03 06:00:00');
  fns.persistAll(r.rows);
  const again = fns.loadAll();
  deepEqual(again, JSON.parse(ls.getItem('travelrate:trips')));
  equal(again[0].auto_rate_local, 'KRW');
});

test('T-FX-7（静的）：2つの読み込みは v8 の7欄を `?? null` で名前ごとに写す', () => {
  for (const rel of ['../../hooks/use-trips.ts', '../../hooks/use-all-history.web.ts']) {
    const src = strip(readNorm(rel));
    for (const k of V8_KEYS) ok(new RegExp(`${k}: t\\.${k} \\?\\? null,`).test(src), `${rel}: ${k}`);
  }
});

/* ───────────── hooks の配線（静的）。書く → 読み直す → store へ の流れそのものは trip-write-flow-w08.test.mjs が実行する ───────────── */

test('hooks の配線（静的）：書く6つの関数は trip-write-flow.ts の流れを通る。store は getState() から作る（描画の closure の activeTrip を渡さない）。C2・作成は自動の値を受ける', () => {
  const native = strip(readNorm('../../hooks/use-trips.native.ts'));
  const web = strip(readNorm('../../hooks/use-trips.ts'));
  const flow = strip(readNorm('./trip-write-flow.ts'));
  const body = (src, header) => {
    const i = src.indexOf(header);
    ok(i >= 0, header);
    return src.slice(i, src.indexOf('\n  }\n', i) + 5);
  };
  const six = ['editTrip', 'changeTripHomeCurrency', 'setTripAutoRate', 'switchTripToAuto', 'switchTripToManual', 'changeAutoTripLocalCurrency'];
  ok(native.includes('createDbTripOps(db, tripStore)'));
  ok(web.includes('createWebTripOps('));
  for (const src of [native, web]) {
    // 使用中の旅行は、入れる直前に store から読む
    ok(src.includes('activeTripId: () => useTripStore.getState().activeTrip?.id ?? null'));
    ok(src.includes('setActiveTrip: (trip) => useTripStore.getState().setActiveTrip(trip)'));
    ok(src.includes('setSelectedCurrency: (code) => useSettingsStore.getState().setSelectedCurrency(code)'));
    for (const name of six) {
      ok(src.includes(`${name}: tripOps.${name},`), `${name}: 流れの関数を返す`);
      ok(!src.includes(`function ${name}(`) && !src.includes(`const ${name} =`), `${name}: hook に書く処理の本体が残っていない`);
    }
  }
  // 流れの中：書いた後の読み直しを通り、store へ入れる直前に今の使用中の旅行を読む
  ok(flow.includes('if (store.activeTripId() !== id) return false;'));
  ok(flow.includes('const trip = await readTrip();'));
  for (const name of six) ok(flow.includes(`async function ${name}(`) || flow.includes(`const ${name} =`), `流れに ${name}`);
  ok(native.includes('createDbTripOps(db, tripStore)') && !/useTripStore\(\)\.activeTrip[^;]*tripOps/.test(native));
  // 作成の2経路（native）
  equal((native.match(/autoRate: auto,/g) ?? []).length, 2, '作成の2経路が自動の値を insertTrip へ渡す');
  equal((native.match(/assertAutoRateForNewTrip\(autoRate, currency, targetCurrency\)/g) ?? []).length, 2);
  equal((native.match(/await assertTripV8Columns\(db\)/g) ?? []).length, 2);
  // 順：createTrip の自動の検査は「全旅行を非アクティブ化」より前
  const create = body(native, 'async function createTrip(');
  ok(create.indexOf('assertAutoRateForNewTrip') < create.indexOf('UPDATE trips SET is_active = 0'));
  ok(create.indexOf('assertTripV8Columns') < create.indexOf('UPDATE trips SET is_active = 0'));
  // Web の作成の2経路
  equal((web.match(/\.\.\.\(auto === null \? \{\} : autoTripColumns\(auto\)\),/g) ?? []).length, 2, 'Web の作成の2経路');
  equal((web.match(/manual_rate: auto === null \? rate : 0,/g) ?? []).length, 2, 'Web の作成の2経路：自動のレートで作る時は manual_rate を 0 にする（INV-21 ①）');
  // Web の流れ：配列の書き換えの関数・C2 の v8 の関数を通る
  for (const call of ['editTripInRows(io.load(), id, fields, io.now())', 'changeTripHomeInRowsV8(trips, historyRows, id, plan.values, plan.autoRate, io.now())', 'planTripHomeChangeV8(trip, input)']) {
    ok(flow.includes(call), call);
  }
  ok(flow.includes('changeTripHomeCurrencyInDb(db, id, plan.values, plan.autoRate)'));
});

/* ───────────── 静的：T-FX-1・T-FX-2 ───────────── */

function srcFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) srcFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}

test('T-FX-1（静的）：src の全 .ts・.tsx で、UPDATE conversion_history を含む SQL に rate_used・rate_source・rate_date・rate_provider・rate_fetched_at が現れない', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  let found = 0;
  for (const file of srcFiles(root)) {
    const code = strip(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    for (const m of code.matchAll(/UPDATE\s+conversion_history[\s\S]*?(?=`|'|")/gi)) {
      found++;
      ok(!/rate_used|rate_source|rate_date|rate_provider|rate_fetched_at/.test(m[0]), `${relative(root, file)}: ${m[0]}`);
    }
  }
  ok(found >= 5, `UPDATE conversion_history の文を読み取れていない（${found}）`);
});

test('T-FX-2（静的）：trip-auto-rate.ts は history を import せず、conversion_history・exchange_rates を書く文を持たない。manual_rate を書くのは確定の関数と 0 だけ', () => {
  const raw = readNorm('./trip-auto-rate.ts');
  const code = strip(raw);
  ok(!/from ['"][^'"]*\/history['"]/.test(code), 'history を import している');
  ok(!/(UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+(conversion_history|exchange_rates)/i.test(code), '記録・予備の表を書く文');
  ok(!/conversion_history|exchange_rates/.test(code), '記録・予備の表に触れる');
  const sets = [...code.matchAll(/manual_rate\s*=\s*([^,\n]+)/g)].map((m) => m[1].trim());
  for (const s of sets) ok(/^(0|\?)$/.test(s) || /^0\b/.test(s) || /^\? *$/.test(s) || s === '0', `manual_rate に書く値が 0 でも確定の ? でもない: ${s}`);
  // lib/fx は history を import しない
  const root = fileURLToPath(new URL('../../lib/fx/', import.meta.url));
  for (const file of srcFiles(root)) {
    ok(!/db\/queries\/history/.test(strip(readFileSync(file, 'utf8'))), `${file}: history を import している`);
  }
});

test('保護領域：W-08 の SQL は ALTER・DROP・CREATE・DELETE を含まない。UPDATE の対象は trips だけ。INSERT は trips だけ', () => {
  for (const rel of ['./trip-auto-rate.ts', './trips.ts']) {
    const code = strip(readNorm(rel));
    ok(!/\b(ALTER|DROP|CREATE)\s+(TABLE|INDEX)/i.test(code), rel);
    ok(!/DELETE\s+FROM/i.test(code), rel);
    for (const m of code.matchAll(/UPDATE\s+(\w+)/gi)) equal(m[1], 'trips', `${rel}: UPDATE ${m[1]}`);
    for (const m of code.matchAll(/INSERT\s+INTO\s+(\w+)/gi)) equal(m[1], 'trips', `${rel}: INSERT INTO ${m[1]}`);
  }
});
