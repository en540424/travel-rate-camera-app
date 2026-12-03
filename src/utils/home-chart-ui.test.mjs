/**
 * 分析・カレンダーの基準通貨まわりの UI（GX-06 S4・S5 の Fable 監査 SF2・SF3・2026-11-30）と、レート欄の入力例。
 *   1. 縦軸の幅 `axisWidthForHome`・上端 `axisMaxForHome`：円なら今の 52px・今の上端のまま／円以外は長い目盛りで広げる・0桁の半分を整数に
 *   2. 混在時の文言 `otherHomeHasPurchased`・辞書キー（全言語・円だけなら false＝今の文字列）
 *   3. 別の通貨の行の件数（`totals.otherHome.row`）
 *   4. レート欄の入力例 `getRateInputExampleForHome`：基準通貨が円なら `getRateInputExample` と同じ
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const F = await import('./format.ts');
const { niceAxisMax, formatAxisLabels } = await import('./analytics-core.ts');
const H = await import('./home-currency-core.ts');
const { CURRENCY_CODES, getRateInputExample, getRateInputExampleForHome } = await import('../constants/currencies.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { translate, APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const JPY_LIKE = ['JPY', undefined, null, '', 'jpy', 'XXX', 0, {}];
const NON_JPY = CURRENCY_CODES.filter((c) => c !== 'JPY');

// ── 1. 縦軸 ──
test('axisWidthForHome：円（未指定・7通貨に無い値を含む）は、どんな目盛りでも今の 52px', () => {
  equal(F.AXIS_BASE_WIDTH, 52);
  const maxes = [0, 1, 1.5, 4719, 40_000, 80_000, 99_999, 100_000, 150_000, 1_000_000, 80_000_000, 300_000_000, 2.5e12, NaN];
  for (const home of JPY_LIKE) {
    for (const m of maxes) {
      const axisMax = niceAxisMax(m);
      equal(F.axisWidthForHome(formatAxisLabels(axisMax), home), 52, `${String(home)} ${m}`);
    }
  }
});

test('axisWidthForHome：円以外は基準（52）より狭くならず、長い目盛りで広がる（上限あり）', () => {
  const w = (m, home) => F.axisWidthForHome(F.formatAxisLabelsForHome(m, home), home);
  // 既存の6外貨は短い目盛りで 52（前と同じ）。W-03 で足した通貨は、記号が長い（AED・CHF・SEK など：記号＋U+00A0＋数）と
  // 短い目盛りでも 52 を超えて広がってよい（基準より狭くならない・上限 96 を超えない）
  const EXISTING_FOREIGN = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP'];
  for (const home of NON_JPY) {
    for (const m of [0, 3]) {
      const width = w(m, home);
      if (EXISTING_FOREIGN.includes(home)) equal(width, 52, `${home} ${m}`);
      else ok(width >= 52 && width <= 96, `${home} ${m} ${width}`);
    }
    for (const m of [10, 4000, 15_000, 150_000, 1_500_000, 15_000_000, 150_000_000, 1.5e12]) {
      const width = w(m, home);
      ok(width >= 52 && width <= 96, `${home} ${m} ${width}`);
    }
  }
  ok(w(1_500_000, 'KRW') > 52, '₩1,500,000 は 52px に収まらない');
  ok(w(150_000, 'TWD') > 52, 'NT$150,000');
  ok(w(15_000, 'USD') <= 60, '$15,000 は少しの拡大で足りる');
  ok(w(1_500_000, 'KRW') > w(15_000, 'KRW'), '長いほど広い');
  equal(w(1.5e12, 'KRW'), 96, '上限');
});

test('axisWidthForHome：₩1,500,000 は実際の文字の幅（10pt・太さ600で 56px 前後）＋左の余白 6 が収まる 64px 以上', () => {
  ok(F.axisWidthForHome(F.formatAxisLabelsForHome(1_500_000, 'KRW'), 'KRW') >= 64);
});

test('axisMaxForHome：円（未指定・7通貨に無い値を含む）は上端を変えない', () => {
  const maxes = [0, 1, 3, 5, 15, 150, 1500, 15_000, 1.5, 0.5, NaN, Infinity, -1];
  for (const home of JPY_LIKE) {
    for (const m of maxes) {
      ok(Object.is(F.axisMaxForHome(m, home), m), `${String(home)} ${m}`);
    }
  }
});

test('axisMaxForHome：0桁の円以外（KRW・TWD）は奇数の整数を偶数へ切り上げ、半分の目盛りが整数になる', () => {
  for (const home of ['KRW', 'TWD']) {
    equal(F.axisMaxForHome(1, home), 2);
    equal(F.axisMaxForHome(3, home), 4);
    equal(F.axisMaxForHome(5, home), 6);
    equal(F.axisMaxForHome(15, home), 16);
    for (const m of [2, 4, 6, 8, 10, 20, 150, 1500, 15_000, 150_000]) equal(F.axisMaxForHome(m, home), m, `${home} ${m}`);
    // niceAxisMax の全候補（刻み 1・1.5・2・3・4・5・6・8・10）で、半分は整数
    for (let raw = 1; raw <= 3_000_000; raw = Math.ceil(raw * 1.37) + 1) {
      const top = F.axisMaxForHome(niceAxisMax(raw), home);
      ok(top >= niceAxisMax(raw), `${home} ${raw}`);
      ok(Number.isInteger(top / 2), `${home} ${raw} top=${top}`);
    }
  }
  deepEqual(F.formatAxisLabelsForHome(F.axisMaxForHome(15, 'KRW'), 'KRW'), { top: '₩16', half: '₩8', zero: '₩0' });
});

test('axisMaxForHome：小数の通貨（USD・EUR・GBP・THB）と整数でない値は変えない', () => {
  for (const home of ['USD', 'EUR', 'GBP', 'THB']) {
    for (const m of [1, 3, 5, 15, 1.5, 0.3]) equal(F.axisMaxForHome(m, home), m, `${home} ${m}`);
  }
  equal(F.axisMaxForHome(1.5, 'KRW'), 1.5);
  equal(F.axisMaxForHome(0, 'KRW'), 0);
});

// ── 2. 混在時の文言 ──
const totals = (purchasedCount, candidateCount) => ({
  purchasedCount,
  candidateCount,
  purchasedTotalJpy: purchasedCount * 100,
  candidateTotalJpy: candidateCount * 100,
});

test('otherHomeHasPurchased：別の通貨が無ければ false（記録がすべて円なら今の文字列のまま）', () => {
  equal(H.otherHomeHasPurchased([]), false);
  const rows = [
    { home_currency: 'JPY', is_purchased: 1, jpy_amount: 100 },
    { home_currency: 'JPY', is_purchased: 0, jpy_amount: 100 },
  ];
  equal(H.otherHomeHasPurchased(H.crossTripHomeTotals(rows, undefined).others), false);
});

test('otherHomeHasPurchased：別の通貨に購入済みがある時だけ true（候補だけなら false）', () => {
  equal(H.otherHomeHasPurchased([{ currency: 'USD', totals: totals(0, 2), count: 2 }]), false);
  equal(H.otherHomeHasPurchased([{ currency: 'USD', totals: totals(1, 0), count: 1 }]), true);
  equal(
    H.otherHomeHasPurchased([
      { currency: 'USD', totals: totals(0, 2), count: 2 },
      { currency: 'KRW', totals: totals(3, 0), count: 3 },
    ]),
    true,
  );
});

test('otherHomeHasPurchased：主な通貨が候補だけ・別の通貨に購入済みがある実データ（画面と同じ crossTripHomeTotals）', () => {
  const rows = [
    { home_currency: 'JPY', is_purchased: 0, jpy_amount: 1000 },
    { home_currency: 'JPY', is_purchased: 0, jpy_amount: 500 },
    { home_currency: 'USD', is_purchased: 1, jpy_amount: 12.5 },
  ];
  const t = H.crossTripHomeTotals(rows, undefined);
  equal(t.primary, 'JPY');
  equal(t.totals.purchasedCount, 0);
  equal(H.otherHomeHasPurchased(t.others), true);
});

test('totals.noPurchasedInHome：全言語にあり、通貨名・画面の位置に依存しない（ui 審査 S1・S2：円の利用者に「JPY」と出さない）', () => {
  for (const lang of APP_LANGUAGES) {
    const text = translate(DICTIONARIES, lang, 'totals.noPurchasedInHome');
    ok(text.length > 0 && !text.includes('{'), `${lang}: ${text}`);
    ok(!/JPY|KRW|USD|上|下|above|below/.test(text), `${lang}: ${text}`);
  }
});

// ── 3. 別の通貨の行の件数 ──
test('totals.otherHome.row：購入済み・候補の件数が入る（全言語）', () => {
  const params = (lang, pc, cc) => ({
    currency: 'USD',
    purchased: '$12.50',
    candidate: '$3.00',
    purchasedCount: translate(DICTIONARIES, lang, 'count.records', { count: pc }),
    candidateCount: translate(DICTIONARIES, lang, 'count.records', { count: cc }),
  });
  equal(
    translate(DICTIONARIES, 'ja', 'totals.otherHome.row', params('ja', 3, 2)),
    'USD：購入済み $12.50（3件）・候補 $3.00（2件）',
  );
  equal(
    translate(DICTIONARIES, 'en', 'totals.otherHome.row', params('en', 1, 2)),
    'USD: purchased $12.50 (1 record) · candidates $3.00 (2 records)',
  );
  for (const lang of APP_LANGUAGES.filter((l) => l !== 'ja' && l !== 'en')) {
    const text = translate(DICTIONARIES, lang, 'totals.otherHome.row', params(lang, 3, 2));
    ok(text.includes('3') && text.includes('2') && !text.includes('{'), `${lang}: ${text}`);
  }
});

// ── 4. レート欄の入力例 ──
test('getRateInputExampleForHome：基準通貨が円（未指定・7通貨に無い値を含む）なら getRateInputExample と同じ', () => {
  for (const local of CURRENCY_CODES) {
    for (const home of JPY_LIKE) {
      equal(getRateInputExampleForHome(local, home), getRateInputExample(local), `${local} ${String(home)}`);
    }
  }
  equal(getRateInputExampleForHome('USD', 'JPY'), '150');
  equal(getRateInputExampleForHome('KRW', 'JPY'), '0.11');
});

test('getRateInputExampleForHome：円以外は円の例どうしの比（有効数字2桁・指数表記にならない）', () => {
  equal(getRateInputExampleForHome('KRW', 'USD'), '0.00073');
  equal(getRateInputExampleForHome('USD', 'KRW'), '1400');
  equal(getRateInputExampleForHome('USD', 'EUR'), '0.86');
  equal(getRateInputExampleForHome('JPY', 'USD'), '0.0067');
  for (const home of NON_JPY) {
    for (const local of CURRENCY_CODES) {
      if (local === home) continue;
      const ex = getRateInputExampleForHome(local, home);
      ok(Number(ex) > 0 && !/e/i.test(ex), `${local}→${home} ${ex}`);
    }
  }
});
