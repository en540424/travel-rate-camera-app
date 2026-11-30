/**
 * 全旅行の横断の集計の基準通貨（GX-06 S4・S5・設計書 `design/gx05-home-currency-design.md` §5・§12-2 S5）。
 * `home-currency-core.ts` の `pickPrimaryHomeCurrency`・`homeTotalsByCurrency`・`rowsInHomeCurrency`。
 *   1. 主な基準通貨：記録が無い→fallback、1種類→それ、複数→件数が最多、同数→最新の記録（created_at）の通貨
 *   2. 他の基準通貨の合計：通貨ごとに `budgetTotalsForHome`。違う通貨の額は足さない。記録がすべて円なら空
 */
import { deepEqual, equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./home-currency-core.ts');
const { sumBudgetTotals } = await import('./budget-core.ts');

const r = (home, created_at, jpy_amount = 0, is_purchased = 1) => ({ home_currency: home, created_at, jpy_amount, is_purchased });

test('pickPrimaryHomeCurrency：記録が無い時だけ fallback（正規化する。旅行も無ければ JPY）', () => {
  equal(C.pickPrimaryHomeCurrency([], 'USD'), 'USD');
  equal(C.pickPrimaryHomeCurrency([], undefined), 'JPY');
  equal(C.pickPrimaryHomeCurrency([], ''), 'JPY');
  equal(C.pickPrimaryHomeCurrency([], 'usd'), 'JPY');
  // 記録があれば fallback は使わない
  equal(C.pickPrimaryHomeCurrency([r('JPY', '2026-01-01')], 'USD'), 'JPY');
});

test('pickPrimaryHomeCurrency：1種類ならそれ（7通貨に無い値・空は JPY と読む）', () => {
  equal(C.pickPrimaryHomeCurrency([r('KRW', 'a'), r('KRW', 'b')], 'JPY'), 'KRW');
  equal(C.pickPrimaryHomeCurrency([r('', 'a'), r(undefined, 'b'), r('xyz', 'c'), r('JPY', 'd')], 'USD'), 'JPY');
});

test('pickPrimaryHomeCurrency：複数なら件数が最多', () => {
  const rows = [r('USD', '2026-05-01'), r('JPY', '2026-01-01'), r('JPY', '2026-01-02'), r('USD', '2026-06-01'), r('JPY', '2026-01-03')];
  equal(C.pickPrimaryHomeCurrency(rows, 'USD'), 'JPY');
});

test('pickPrimaryHomeCurrency：同数なら最も新しい記録の通貨（created_at の文字列比較。無い記録は負け）', () => {
  equal(C.pickPrimaryHomeCurrency([r('JPY', '2026-01-01 10:00:00'), r('USD', '2026-01-01 10:00:01')], 'JPY'), 'USD');
  equal(C.pickPrimaryHomeCurrency([r('USD', '2026-01-01 10:00:01'), r('JPY', '2026-01-01 10:00:00')], 'JPY'), 'USD');
  equal(C.pickPrimaryHomeCurrency([r('JPY', '2026-02-01'), r('USD', undefined)], 'USD'), 'JPY');
  equal(C.pickPrimaryHomeCurrency([r('USD', null), r('EUR', '2025-01-01')], 'JPY'), 'EUR');
  // 3通貨・2つが同数で最多
  const rows = [r('EUR', '2026-03-01'), r('EUR', '2026-03-02'), r('USD', '2026-03-05'), r('USD', '2026-01-01'), r('KRW', '2026-12-31')];
  equal(C.pickPrimaryHomeCurrency(rows, 'JPY'), 'USD');
});

test('pickPrimaryHomeCurrency：同数でどれにも created_at が無い・同じ時刻なら通貨コードの小さい方（入力の順に依らない）', () => {
  equal(C.pickPrimaryHomeCurrency([r('USD'), r('EUR')], 'JPY'), 'EUR');
  equal(C.pickPrimaryHomeCurrency([r('EUR'), r('USD')], 'JPY'), 'EUR');
  equal(C.pickPrimaryHomeCurrency([r('USD', 't'), r('KRW', 't')], 'JPY'), 'KRW');
  equal(C.pickPrimaryHomeCurrency([r('KRW', 't'), r('USD', 't')], 'JPY'), 'KRW');
});

test('homeTotalsByCurrency：記録がすべて円で主な通貨が円なら空（画面に何も足さない）', () => {
  deepEqual(C.homeTotalsByCurrency([r('JPY', 'a', 100), r(undefined, 'b', 200, 0)], 'JPY'), []);
  deepEqual(C.homeTotalsByCurrency([], 'JPY'), []);
});

test('homeTotalsByCurrency：通貨ごとに分け、主な通貨を除き、件数の多い順・同数は通貨コード順。違う通貨を足さない', () => {
  const rows = [
    r('JPY', 'a', 1000.5, 1),
    r('USD', 'b', 0.1, 1),
    r('USD', 'c', 0.2, 1),
    r('USD', 'd', 1.005, 0),
    r('KRW', 'e', 1500.5, 1),
    r('EUR', 'f', 2.675, 0),
    r('', 'g', 99.5, 1), // JPY と読む
  ];
  deepEqual(C.homeTotalsByCurrency(rows, 'JPY'), [
    { currency: 'USD', count: 3, totals: { candidateCount: 1, candidateTotalJpy: 1.01, purchasedCount: 2, purchasedTotalJpy: 0.3 } },
    { currency: 'EUR', count: 1, totals: { candidateCount: 1, candidateTotalJpy: 2.68, purchasedCount: 0, purchasedTotalJpy: 0 } },
    { currency: 'KRW', count: 1, totals: { candidateCount: 0, candidateTotalJpy: 0, purchasedCount: 1, purchasedTotalJpy: 1501 } },
  ]);
  // 除かなければ JPY も出る（0桁は今の sumBudgetTotals と同じ値）
  const all = C.homeTotalsByCurrency(rows);
  deepEqual(
    all.map((x) => x.currency),
    ['USD', 'JPY', 'EUR', 'KRW'],
  );
  deepEqual(all[1].totals, sumBudgetTotals([rows[0], rows[6]]));
});

test('rowsInHomeCurrency＋budgetTotalsForHome：記録がすべて円なら今の sumBudgetTotals(rows) と同じ（カレンダーの月合計）', () => {
  const amounts = [0, 0.5, 1.5, 2.5, -0.5, 1980.5, 61.49999999999999, 0.1, 1.005, NaN, Infinity, -Infinity, 123456.789];
  const rows = amounts.flatMap((a, i) => [r(i % 3 === 0 ? undefined : 'JPY', String(i), a, 1), r('JPY', String(i), a, 0)]);
  const home = C.pickPrimaryHomeCurrency(rows, undefined);
  equal(home, 'JPY');
  deepEqual(C.budgetTotalsForHome(C.rowsInHomeCurrency(rows, home), home), sumBudgetTotals(rows));
  equal(C.rowsInHomeCurrency(rows, home).length, rows.length);
});
