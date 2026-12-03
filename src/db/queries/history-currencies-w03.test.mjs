/**
 * W-03：追加の26通貨で旅行を作って記録を保存する経路が、既存の DB の関数（変えていない）で通貨の桁どおりに動くこと。
 * 本物の `migrateDatabase` と `trips.ts`・`history.ts` を node:sqlite の上で実行する（`history-home-currency.test.mjs` と同じ方式）。
 *   - 現地通貨が追加の通貨（0桁 IDR・2桁 CHF）の旅行：記録の4つの値が保存した値のまま読み戻せる
 *   - 基準通貨が追加の通貨の旅行：記録の基準通貨はその通貨と読む（0桁は SQL の合計・2桁は最小単位の合計）
 *   - 表に無い基準通貨（XXX・XTS・小文字）は今までどおり JPY と読む
 *   - 保存・DB の経路は `currencyOf`（仮の定義）を使わない（静的テストは `constants/currencies-w03.test.mjs`）
 * 3桁の通貨（KWD）は表に無いので、関数が桁を引数で扱うことだけを純粋関数で確かめる（`constants/currencies-w03.test.mjs`）。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const H = await import('./history.ts');
const T = await import('./trips.ts');
const SV = await import('../../utils/save-values-core.ts');
const HC = await import('../../utils/home-currency-core.ts');
const M = await import('../../utils/money-core.ts');
const { CURRENCY_CODES } = await import('../../constants/currencies.ts');

async function newDb() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  return db;
}

async function makeTrip(db, base, target = 'JPY', rate = 1) {
  const id = await T.insertTrip(db, { name: `${base}->${target}`, budget_jpy: 0, base_currency: base, manual_rate: rate });
  if (target !== 'JPY') await db.runAsync('UPDATE trips SET target_currency = ? WHERE id = ?', target, id);
  return id;
}

test('現地通貨が追加の通貨（基準通貨は円）：保存の4つの値が桁どおりで、読み戻しても同じ（IDR 0桁・CHF 2桁・HUF 0桁・PLN 2桁）', async () => {
  const db = await newDb();
  const cases = [
    { code: 'IDR', rate: 0.0095, typed: 25000 },
    { code: 'CHF', rate: 175, typed: 12.5 },
    { code: 'HUF', rate: 0.42, typed: 1990 },
    { code: 'PLN', rate: 38, typed: 59.99 },
  ];
  for (const c of cases) {
    const tripId = await makeTrip(db, c.code, 'JPY', c.rate);
    const trip = await T.getTripById(db, tripId);
    equal(trip.base_currency, c.code);
    equal(trip.target_currency, 'JPY');
    // ホーム（ネイティブ）の保存の経路：既存の関数をそのまま使う
    const amounts = SV.deriveEntryAmounts({ isJpyMode: HC.isDomesticTrip(trip), rate: trip.manual_rate, inputNum: c.typed, isReverse: false, homeCurrency: HC.tripHomeCurrency(trip) });
    const v = SV.nativeHomeSaveValues({ baseCurrency: trip.base_currency, manualRate: trip.manual_rate, foreignAmount: amounts.foreignAmount, jpyAmount: amounts.jpyAmount, homeCurrency: HC.tripHomeCurrency(trip) });
    deepEqual([v.currency, v.foreignAmount, v.rate], [c.code, c.typed, c.rate], c.code);
    await H.insertHistory(db, { currency: v.currency, foreign_amount: v.foreignAmount, jpy_amount: v.jpyAmount, rate_used: v.rate, trip_id: tripId });
    const rows = await H.getHistoryForTrip(db, tripId);
    equal(rows.length, 1);
    deepEqual([rows[0].currency, rows[0].foreign_amount, rows[0].rate_used, rows[0].home_currency], [c.code, c.typed, c.rate, 'JPY'], c.code);
    // 基準通貨は円なので、円の合計は今までの SQL の経路（行ごとに ROUND して足す）
    const totals = await H.getBudgetTotalsForTrip(db, tripId);
    equal(totals.candidateTotalJpy, Math.round(c.typed * c.rate), c.code);
  }
});

test('基準通貨が追加の通貨：記録の基準通貨はその通貨。0桁（IDR）は SQL の合計・2桁（CHF）は最小単位の合計。丸めはその通貨の桁', async () => {
  const db = await newDb();
  const idrTrip = await makeTrip(db, 'USD', 'IDR', 15000);
  const chfTrip = await makeTrip(db, 'USD', 'CHF', 0.9);
  // 国内（現地通貨＝基準通貨）の入力はその通貨の桁で丸めて保存する
  const idr = SV.deriveEntryAmounts({ isJpyMode: false, rate: 15000, inputNum: 10, isReverse: false, homeCurrency: 'IDR' });
  await H.insertHistory(db, { currency: 'USD', foreign_amount: idr.foreignAmount, jpy_amount: idr.jpyAmount, rate_used: 15000, trip_id: idrTrip });
  for (const x of [0.1, 0.1, 0.1]) await H.insertHistory(db, { currency: 'USD', foreign_amount: 0.11, jpy_amount: x, rate_used: 0.9, trip_id: chfTrip });
  const rows = await H.getHistory(db, 50);
  deepEqual(rows.map((r) => r.home_currency).sort(), ['CHF', 'CHF', 'CHF', 'IDR']);
  // IDR（0桁）：行ごとに ROUND（今の SQL）。CHF（2桁）：0.1 を3回＝0.3（小数の誤差を出さない）
  equal((await H.getBudgetTotalsForTrip(db, idrTrip)).candidateTotalJpy, 150000);
  equal((await H.getBudgetTotalsForTrip(db, chfTrip)).candidateTotalJpy, 0.3);
  const byTrip = await H.getBudgetTotalsByTrip(db);
  equal(byTrip.get(idrTrip).candidateTotalJpy, 150000);
  equal(byTrip.get(chfTrip).candidateTotalJpy, 0.3);
});

test('DB の基準通貨の読み方：33通貨は通し、表に無い値（XXX・XTS・小文字・空）は今までどおり JPY', async () => {
  const db = await newDb();
  const targets = [...CURRENCY_CODES, 'XXX', 'XTS', 'cny', ''];
  const ids = [];
  for (const target of targets) {
    const id = await makeTrip(db, 'USD', 'JPY', 150);
    await db.runAsync('UPDATE trips SET target_currency = ? WHERE id = ?', target, id);
    await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: id });
    ids.push(id);
  }
  for (let i = 0; i < targets.length; i++) {
    const row = (await H.getHistoryForTrip(db, ids[i]))[0];
    const expected = CURRENCY_CODES.includes(targets[i]) ? targets[i] : 'JPY';
    equal(row.home_currency, expected, `target_currency=${JSON.stringify(targets[i])}`);
    // 合計の経路は基準通貨の桁で分かれる（落ちない・値が出る）
    const totals = await H.getBudgetTotalsForTrip(db, ids[i]);
    equal(totals.candidateCount, 1, targets[i]);
    equal(totals.candidateTotalJpy, M.roundMoney(150, expected), targets[i]);
  }
});

test('既存の7通貨の旅行・記録の読み方は変わらない（基準通貨 JPY・保存した値のまま）', async () => {
  const db = await newDb();
  for (const code of ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP']) {
    const id = await makeTrip(db, code, 'JPY', 1.5);
    await H.insertHistory(db, { currency: code, foreign_amount: 10, jpy_amount: 15, rate_used: 1.5, trip_id: id });
    const row = (await H.getHistoryForTrip(db, id))[0];
    deepEqual([row.currency, row.foreign_amount, row.jpy_amount, row.rate_used, row.home_currency], [code, 10, 15, 1.5, 'JPY'], code);
  }
});
