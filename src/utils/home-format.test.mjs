/**
 * 基準通貨の表示（GX-06 S2・S3・2026-11-30）。`utils/format.ts` の `formatHomeAmount`・`homeSymbol`・
 * `formatTripRate`・`formatShortRate`・`amountKeyboard`。設計書 `design/gx05-home-currency-design.md` §6・§12-2。
 *   1. 基準通貨が円（'JPY'・未指定・7通貨に無い値）なら、置き換える前の式（`formatJpy`・`formatRate`・`` `¥${rate}` ``・
 *      `isJpyMode ? 'number-pad' : 'decimal-pad'`）と同じ文字列（負・NaN・Infinity・境界の値も）
 *   2. 円以外は `formatMoney`・`describeRate`（円の記号を出さない・通貨の桁で丸める）
 */
import { equal, deepEqual, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const F = await import('./format.ts');
const { formatMoney, describeRate } = await import('./money-core.ts');
const { isDomesticTrip } = await import('./home-currency-core.ts');

const CODES = ['JPY', 'USD', 'EUR', 'GBP', 'KRW', 'TWD', 'THB'];
const JPY_LIKE = ['JPY', undefined, null, '', 'jpy', 'XXX', 0, {}];
const AMOUNTS = [
  0, -0, 1, 1980, 1980.5, 1200.4999, 0.5, -0.5, -100, 61.49999999999999, 1e7 + 0.5, 123456789.987,
  6.666666666666667, 1e21, NaN, Infinity, -Infinity, 0.1 + 0.2,
];
const RATES = [0, -1, NaN, 0.0067, 0.11, 1, 1.5, 9.2, 152.5, 1370.25, 0.000729927];

test('formatHomeAmount：基準通貨が円（未指定・7通貨に無い値を含む）なら formatJpy と同じ文字列', () => {
  for (const home of JPY_LIKE) {
    for (const x of AMOUNTS) equal(F.formatHomeAmount(x, home), F.formatJpy(x), `${String(home)} ${x}`);
  }
});

test('formatHomeAmount：円以外は formatMoney（通貨の記号・桁）', () => {
  for (const code of CODES.filter((c) => c !== 'JPY')) {
    for (const x of AMOUNTS) equal(F.formatHomeAmount(x, code), formatMoney(x, code), `${code} ${x}`);
  }
  equal(F.formatHomeAmount(12.345, 'USD'), '$12.35');
  equal(F.formatHomeAmount(1.005, 'EUR'), '€1.01');
  equal(F.formatHomeAmount(1234.5, 'GBP'), '£1,234.50');
  equal(F.formatHomeAmount(99, 'THB'), '฿99.00');
  equal(F.formatHomeAmount(15000.4, 'KRW'), '₩15,000');
  equal(F.formatHomeAmount(120, 'TWD'), 'NT$120');
  for (const code of CODES.filter((c) => c !== 'JPY')) {
    equal(F.formatHomeAmount(1980, code).includes('¥'), false, `${code} に円の記号を出さない`);
  }
});

test('homeSymbol：円は ¥・他は通貨の記号', () => {
  for (const home of JPY_LIKE) equal(F.homeSymbol(home), '¥');
  deepEqual(
    CODES.map((c) => F.homeSymbol(c)),
    ['¥', '$', '€', '£', '₩', 'NT$', '฿'],
  );
});

test('formatTripRate：基準通貨が円なら formatRate と同じ文字列（全ての現地通貨・レート）', () => {
  for (const home of JPY_LIKE) {
    for (const local of CODES) {
      for (const r of RATES) equal(F.formatTripRate(r, local, home), F.formatRate(r, local), `${local} ${r}`);
    }
  }
});

test('formatTripRate：円以外は国内なら「変換なし」・説明できないレートは「レート未設定」・他は describeRate', () => {
  for (const home of CODES.filter((c) => c !== 'JPY')) {
    for (const local of CODES) {
      for (const r of RATES) {
        const got = F.formatTripRate(r, local, home);
        if (local === home) equal(got, '変換なし');
        else equal(got, describeRate(local, home, r)?.text ?? 'レート未設定', `${local}→${home} ${r}`);
        equal(got.includes('¥'), false);
      }
    }
  }
  equal(F.formatTripRate(0.0067, 'JPY', 'USD'), '1 USD = 149.25 JPY');
  equal(F.formatTripRate(1370.25, 'USD', 'KRW'), '1 USD = 1,370.25 KRW');
  equal(F.formatTripRate(0, 'USD', 'EUR'), 'レート未設定');
});

test('formatShortRate：基準通貨が円なら `¥${rate}` と同じ・円以外は describeRate の文', () => {
  for (const home of JPY_LIKE) {
    for (const local of CODES) for (const r of RATES) equal(F.formatShortRate(r, local, home), `¥${r}`);
  }
  equal(F.formatShortRate(0.11, 'KRW', 'USD'), '1 USD = 9.0909 KRW');
  equal(F.formatShortRate(0, 'KRW', 'USD'), 'レート未設定');
});

test('amountKeyboard：基準通貨が円の旅行も入れる通貨の桁で決める（2026-12-02・小数の桁と同じ通貨）', () => {
  // 国内（円）は今までどおり数字だけ。外貨の旅行の順方向は現地通貨の桁（USD は小数点付き・KRW・TWD は数字だけ）
  for (const base of CODES) {
    const trip = { base_currency: base, target_currency: 'JPY' };
    const domestic = isDomesticTrip(trip);
    const integer = domestic || base === 'KRW' || base === 'TWD';
    deepEqual(F.amountKeyboard(domestic, 'JPY', base), {
      keyboardType: integer ? 'number-pad' : 'decimal-pad',
      inputMode: integer ? 'numeric' : 'decimal',
    });
  }
  // 逆換算（円を入れる）・旅行が無い時（入れる通貨＝円）は数字だけ。以前は「.」が出て、押すと一瞬出て消えた
  deepEqual(F.amountKeyboard(false, 'JPY', 'JPY').keyboardType, 'number-pad');
  deepEqual(F.amountKeyboard(isDomesticTrip(null), 'JPY').keyboardType, 'number-pad');
});

test('amountKeyboard：キーボードの数字だけ ⇔ 小数の桁が0（どの基準通貨・入れる通貨でも一致）', () => {
  for (const home of CODES) {
    for (const input of [undefined, ...CODES, 'XXX']) {
      for (const domestic of [true, false]) {
        equal(
          F.amountKeyboard(domestic, home, input).keyboardType === 'number-pad',
          F.amountInputDecimals(domestic, home, input) === 0,
          `${home} ${String(input)} ${domestic}`,
        );
      }
    }
  }
});

test('amountKeyboard：基準通貨が円以外は入れる通貨の桁（国内・未指定は基準通貨）', () => {
  const integer = (c) => c === 'JPY' || c === 'KRW' || c === 'TWD';
  for (const home of CODES.filter((c) => c !== 'JPY')) {
    equal(F.amountKeyboard(true, home, 'JPY').keyboardType, integer(home) ? 'number-pad' : 'decimal-pad', home);
    equal(F.amountKeyboard(false, home).keyboardType, integer(home) ? 'number-pad' : 'decimal-pad', home);
    equal(F.amountKeyboard(false, home, 'XXX').keyboardType, integer(home) ? 'number-pad' : 'decimal-pad', home);
    for (const input of CODES) {
      equal(F.amountKeyboard(false, home, input).keyboardType, integer(input) ? 'number-pad' : 'decimal-pad', `${home} ${input}`);
    }
  }
  // 訪日客（基準通貨 USD・現地通貨 JPY）の円の値札は数字だけ
  equal(F.amountKeyboard(false, 'USD', 'JPY').keyboardType, 'number-pad');
});

test('formatManualRate：基準通貨が円なら今の `1 ${local} = ¥${rate}`・円以外は formatTripRate', () => {
  for (const home of JPY_LIKE) {
    for (const local of CODES) for (const r of RATES) equal(F.formatManualRate(r, local, home), `1 ${local} = ¥${r}`);
  }
  for (const home of CODES.filter((c) => c !== 'JPY')) {
    for (const local of CODES) for (const r of RATES) equal(F.formatManualRate(r, local, home), F.formatTripRate(r, local, home));
  }
});

test('formatAxisLabelsForHome：基準通貨が円（未指定・7通貨に無い値を含む）なら formatAxisLabels と同じ（GX-06 S4）', async () => {
  const { formatAxisLabels, niceAxisMax } = await import('./analytics-core.ts');
  const maxes = [0, -1, NaN, Infinity, 1, 1.5, 4719, 40_000, 99_999, 100_000, 150_000, 1_000_000, 300_000_000, 2.5e9];
  for (const home of JPY_LIKE) {
    for (const m of maxes) {
      deepEqual(F.formatAxisLabelsForHome(m, home), formatAxisLabels(m), `${String(home)} ${m}`);
      deepEqual(F.formatAxisLabelsForHome(niceAxisMax(m), home), formatAxisLabels(niceAxisMax(m)));
    }
  }
});

test('formatAxisLabelsForHome：円以外は記号＋桁区切り（小数は通貨の桁まで・万億の短縮なし・円の記号を出さない）', () => {
  deepEqual(F.formatAxisLabelsForHome(15, 'USD'), { top: '$15', half: '$7.5', zero: '$0' });
  deepEqual(F.formatAxisLabelsForHome(0.3, 'EUR'), { top: '€0.3', half: '€0.15', zero: '€0' });
  deepEqual(F.formatAxisLabelsForHome(150_000, 'KRW'), { top: '₩150,000', half: '₩75,000', zero: '₩0' });
  deepEqual(F.formatAxisLabelsForHome(0, 'GBP'), { top: '£0', half: '£0', zero: '£0' });
  deepEqual(F.formatAxisLabelsForHome(NaN, 'USD'), { top: '$0', half: '$0', zero: '$0' });
  for (const code of CODES.filter((c) => c !== 'JPY')) {
    const l = F.formatAxisLabelsForHome(1_000_000, code);
    for (const s of Object.values(l)) equal(/[¥万億]/.test(s), false, `${code} ${s}`);
  }
});

test('isLargeHomeAmount：基準通貨が円（未指定・7通貨に無い値を含む）なら置き換える前の式（整数に丸めて6桁以上）と同じ（GX-06 S2）', () => {
  const old = (x) => (x > 0 ? Math.round(x).toString().length : 0) >= 6;
  const xs = [...AMOUNTS, 99999, 99999.49, 99999.5, 100000, 999999.5, 1e20, -1e7];
  for (const home of JPY_LIKE) {
    for (const x of xs) equal(F.isLargeHomeAmount(x, home), old(x), `${String(home)} ${x}`);
  }
});

test('isLargeHomeAmount：円以外は書式化した文字列が8文字以上（¥100,000 と同じ長さ）・0以下と NaN は false', () => {
  equal(F.isLargeHomeAmount(999.99, 'USD'), false); // $999.99
  equal(F.isLargeHomeAmount(1000, 'USD'), true); // $1,000.00
  equal(F.isLargeHomeAmount(99999, 'KRW'), false); // ₩99,999
  equal(F.isLargeHomeAmount(100000, 'KRW'), true); // ₩100,000
  for (const home of CODES.filter((c) => c !== 'JPY')) {
    for (const x of [0, -0, -5, NaN, -Infinity]) equal(F.isLargeHomeAmount(x, home), false, `${home} ${x}`);
    for (const x of [1, 12.5, 1980, 1e7]) equal(F.isLargeHomeAmount(x, home), formatMoney(x, home).length >= 8, `${home} ${x}`);
  }
});

test('isLargeHomeAmount：TWD の境界（NT$999 は false・NT$1,000 は true）', () => {
  equal(F.isLargeHomeAmount(999, 'TWD'), false);
  equal(F.isLargeHomeAmount(1000, 'TWD'), true);
});

test('formatRate：0.005 以上のレートは置き換える前の式と同じ・0.005 未満は 0.00 にしない（H-GX10 の条件8）', () => {
  const old = (r, code) =>
    code === 'JPY' ? '変換なし' : r <= 0 ? 'レート未設定' : `1 ${code} = ¥${r.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const rs = [...RATES, 0.005, 0.00500001, 0.0049999, 0.01, 0.1, 152.5, 1e6, NaN, Infinity];
  for (let i = 0; i < 5000; i++) rs.push(0.005 + Math.random() * 1000);
  for (const code of CODES) {
    for (const r of rs) if (!(r < 0.005) || r <= 0 || Number.isNaN(r)) equal(F.formatRate(r, code), old(r, code), `${code} ${r}`);
  }
  equal(F.formatRate(0.001, 'USD'), '1 USD = ¥0.001');
  equal(F.formatRate(0.000729927, 'USD'), '1 USD = ¥0.00073');
  equal(F.formatRate(0.0049999, 'USD'), '1 USD = ¥0.005');
  for (const r of [1e-9, 0.000001, 0.0001, 0.004]) ok(!/¥0(\.0+)?$/.test(F.formatRate(r, 'KRW')), String(r));
});
