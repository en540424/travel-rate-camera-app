/**
 * GX-18 G3「金額・レートの表示を地域の区切りへ」の検証（設計書 §4-5・§6-2・INV-GX18-03・D15）。
 *   (A) 公開フラグが偽の今の本番：表示は変更前（5a1a56b）と1文字も変わらない
 *       - `currencies-golden.json`（既存7通貨）と、変更前の実出力の見本（`format-flag-off-golden.json`：33通貨×額×レートから抜き出した1500件弱）
 *       - 表示の区切りを呼ばない時・`setDisplaySeparators(既定)` の時の両方で同じ
 *       - 引数なしの `toLocaleString()` が、金額・レート・軸の書式の関数に無い（端末の既定のロケールに左右されない）
 *   (B) 地域の区切りを当てた時（`SHOW_REGIONAL_FORMATS` の後）：§4-5 の表（既定・ドイツ・スイス独語・フランス）
 *       - 33通貨×額の格子×区切り4種：区切りを既定へ戻すと既定の出力に戻る（数の部分以外が変わっていない）／記号が同じ位置に残る
 *       - 縦軸の幅の見積もり・`isLargeHomeAmount` の結果が区切りで変わらない（M6）
 *   (C) 静的：区切りの変更は `setDisplaySeparators` だけ・表示の関数がどれも表示の区切りを通る
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const F = await import('./format.ts');
const M = await import('./money-core.ts');
const A = await import('./analytics-core.ts');
const C = await import('../constants/currencies.ts');
const R = await import('./region-format-core.ts');

const SRC = join(import.meta.dirname, '..');
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8').replace(/\r\n/g, '\n');
const NBSP = ' ';
const NNBSP = ' ';
const sep = (decimal, grouping) => ({ decimal, grouping });
const DE = sep(',', '.');
const CH = sep('.', '’');
const FR = sep(',', NNBSP);
const SEP4 = [R.DEFAULT_SEPARATORS, DE, CH, R.normalizeSeparators(',', ' ')]; // 4つ目は U+0020 を U+00A0 にした組

/**
 * 区切りを既定（`,` が桁区切り・`.` が小数点）へ戻す。**数字と数字の間にある時だけ**戻す
 * （記号と数の間の改行しない空白が、桁区切りに使う空白と同じ文字になる地域があるため）
 */
function revertBetweenDigits(text, s) {
  const isDigit = (ch) => ch != null && ch >= '0' && ch <= '9';
  const chars = [...text];
  return chars
    .map((ch, i) => (isDigit(chars[i - 1]) && isDigit(chars[i + 1]) ? (ch === s.grouping ? ',' : ch === s.decimal ? '.' : ch) : ch))
    .join('');
}

// テストで区切りを変えたら、終わりに既定へ戻す（他のテストへ漏らさない）
afterEach(() => F.setDisplaySeparators(R.DEFAULT_SEPARATORS));

// ─── (A) フラグが偽：変更前と同じ ────────────────────────────────────────

const golden7 = JSON.parse(read('constants', 'currencies-golden.json'));
const SEVEN = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];

test('(A) currencies-golden.json（既存7通貨）：区切りを呼ばない時も setDisplaySeparators(既定) の時も同じ', () => {
  const amounts = golden7.amounts.map(Number);
  const check = () => {
    for (const code of SEVEN) {
      deepEqual(amounts.map((x) => M.formatMoney(x, code)), golden7.out[`formatMoney:${code}`], code);
      deepEqual(amounts.map((x) => F.formatForeign(x, code)), golden7.out[`formatForeign:${code}`], code);
    }
  };
  check();
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  check();
  F.setDisplaySeparators(sep('.', ','));
  check();
});

const FIX = JSON.parse(read('utils', 'format-flag-off-golden.json')).entries;
const num = (s) => (s === '-0' ? -0 : Number(s));
const UNITS = { undef: undefined, ja: A.JA_AXIS_UNITS, en: { system: 'thousands', small: 'K', medium: 'M' }, ko: { system: 'myriad', small: '만', medium: '억' } };
const home = (s) => (s === 'undefined' ? undefined : s);

/** 見本のキー（`関数|引数…`）から、今の関数で出力を作る */
function evalKey(key) {
  const [fn, ...a] = key.split('|');
  switch (fn) {
    case 'formatJpy': return F.formatJpy(num(a[0]));
    case 'formatForeign': return F.formatForeign(num(a[1]), a[0]);
    case 'formatMoney': return M.formatMoney(num(a[1]), a[0]);
    case 'formatHomeAmount':
      return a[0] === 'junk' ? F.formatHomeAmount(1234.5, 'XXX') + F.formatHomeAmount(1234.5, undefined) + F.formatHomeAmount(1234.5, null) : F.formatHomeAmount(num(a[1]), a[0]);
    case 'isLargeHomeAmount': return String(F.isLargeHomeAmount(num(a[1]), a[0]));
    case 'formatRateNumber': return M.formatRateNumber(num(a[0]));
    case 'formatRate': return F.formatRate(num(a[1]), a[0]);
    case 'formatTripRate': return F.formatTripRate(num(a[2]), a[0], a[1]);
    case 'formatShortRate': return F.formatShortRate(num(a[2]), a[0], a[1]);
    case 'formatManualRate': return F.formatManualRate(num(a[2]), a[0], a[1]);
    case 'describeRate': return JSON.stringify([M.describeRate(a[0], a[1], num(a[2])), M.describeRate(a[0], a[1], num(a[2]), 'local_first')]);
    case 'formatAxisLabels': return JSON.stringify(A.formatAxisLabels(num(a[0]), UNITS[a[1]]));
    case 'formatAxisLabelsForHome': return JSON.stringify(F.formatAxisLabelsForHome(num(a[1]), home(a[0]), UNITS[a[2]]));
    case 'axisWidthForHome': return String(F.axisWidthForHome(F.formatAxisLabelsForHome(num(a[1]), home(a[0]), UNITS[a[2]]), home(a[0])));
    case 'axisMaxForHome': return String(F.axisMaxForHome(num(a[1]), home(a[0])));
    default: throw new Error(`見本の関数が分からない: ${fn}`);
  }
}

test('(A) 変更前（5a1a56b）の実出力の見本：全関数・1500件弱が1文字も変わらない（区切りを呼ばない時／既定を呼んだ時）', (t) => {
  const keys = Object.keys(FIX);
  ok(keys.length > 1400, `${keys.length} 件`);
  const fns = new Set(keys.map((k) => k.split('|')[0]));
  deepEqual([...fns].sort(), ['axisMaxForHome', 'axisWidthForHome', 'describeRate', 'formatAxisLabels', 'formatAxisLabelsForHome', 'formatForeign', 'formatHomeAmount', 'formatJpy', 'formatManualRate', 'formatMoney', 'formatRate', 'formatRateNumber', 'formatShortRate', 'formatTripRate', 'isLargeHomeAmount'].sort());
  // 33通貨が全部入っている
  const codes = new Set(keys.filter((k) => k.startsWith('formatForeign|')).map((k) => k.split('|')[1]));
  equal(codes.size, 33);
  for (const pass of ['そのまま', '既定を呼んだ後']) {
    if (pass === '既定を呼んだ後') F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
    let bad = 0;
    for (const k of keys) {
      const got = evalKey(k);
      if (got !== FIX[k]) {
        bad++;
        if (bad <= 5) deepEqual(got, FIX[k], `${pass}: ${k}`);
      }
    }
    equal(bad, 0, pass);
  }
  t.diagnostic(`ℹ フラグが偽の見本：${keys.length} 件・違い 0`);
});

test('(A) 見本に -0・NaN・Infinity・極小・巨大・負・0桁/2桁の通貨・円・不正な通貨が入っている', () => {
  const keys = Object.keys(FIX).join('\n');
  for (const part of ['|-0', '|NaN', '|Infinity', '|-Infinity', '|5e-324', '|1e+21', '|-1234.5', '|1e-7', '|JPY|', '|KRW|', '|USD|', '|XXX|']) ok(keys.includes(part), part);
});

// ─── (B) 地域の区切り ───────────────────────────────────────────────────

test('(B) §4-5 の表：既定・ドイツ・スイス独語・フランス', () => {
  const calls = {
    'formatJpy(1980)': () => F.formatJpy(1980),
    "formatForeign(1234.5,'USD')": () => F.formatForeign(1234.5, 'USD'),
    "formatMoney(12.5,'CHF')": () => M.formatMoney(12.5, 'CHF', F.getDisplaySeparators()),
    "formatMoney(1234,'PLN')": () => M.formatMoney(1234, 'PLN', F.getDisplaySeparators()),
    "formatRate(152.5,'USD')": () => F.formatRate(152.5, 'USD'),
    "describeRate('USD','KRW',1370.25)": () => M.describeRate('USD', 'KRW', 1370.25, 'readable', F.getDisplaySeparators()).text,
    "formatShortRate(152.5,'USD','JPY')": () => F.formatShortRate(152.5, 'USD', 'JPY'),
    'formatAxisLabels(150000)': () => F.formatAxisLabelsForHome(150000, 'JPY'),
  };
  const want = {
    'formatJpy(1980)': ['¥1,980', '¥1.980', '¥1’980', `¥1${NNBSP}980`],
    "formatForeign(1234.5,'USD')": ['$1,234.50', '$1.234,50', '$1’234.50', `$1${NNBSP}234,50`],
    "formatMoney(12.5,'CHF')": [`CHF${NBSP}12.50`, `CHF${NBSP}12,50`, `CHF${NBSP}12.50`, `CHF${NBSP}12,50`],
    "formatMoney(1234,'PLN')": [`1,234.00${NBSP}zł`, `1.234,00${NBSP}zł`, `1’234.00${NBSP}zł`, `1${NNBSP}234,00${NBSP}zł`],
    "formatRate(152.5,'USD')": ['1 USD = ¥152.50', '1 USD = ¥152,50', '1 USD = ¥152.50', '1 USD = ¥152,50'],
    "describeRate('USD','KRW',1370.25)": ['1 USD = 1,370.25 KRW', '1 USD = 1.370,25 KRW', '1 USD = 1’370.25 KRW', `1 USD = 1${NNBSP}370,25 KRW`],
    "formatShortRate(152.5,'USD','JPY')": ['¥152.5', '¥152,5', '¥152.5', '¥152,5'],
    'formatAxisLabels(150000)': [
      { top: '¥15万', half: '¥7.5万', zero: '¥0' },
      { top: '¥15万', half: '¥7,5万', zero: '¥0' },
      { top: '¥15万', half: '¥7.5万', zero: '¥0' },
      { top: '¥15万', half: '¥7,5万', zero: '¥0' },
    ],
  };
  [R.DEFAULT_SEPARATORS, DE, CH, FR].forEach((s, i) => {
    F.setDisplaySeparators(s);
    for (const [name, fn] of Object.entries(calls)) deepEqual(fn(), want[name][i], `${name} / ${JSON.stringify(s)}`);
  });
});

test('(B) formatRateNumber の表：1 未満・1 以上 100 未満・100 以上のどの枝にも区切りが当たる（検品：1 未満の枝の当て忘れ）', () => {
  const rows = [
    // [レート, 既定, ドイツ, スイス独語, フランス]
    [0.0068, '0.0068', '0,0068', '0.0068', '0,0068'],
    [0.5, '0.5', '0,5', '0.5', '0,5'],
    [0.006667, '0.006667', '0,006667', '0.006667', '0,006667'],
    [0.99996, '1', '1', '1', '1'],
    [4.8, '4.8', '4,8', '4.8', '4,8'],
    [152.5, '152.5', '152,5', '152.5', '152,5'],
    [1370.25, '1,370.25', '1.370,25', '1’370.25', `1${NNBSP}370,25`],
    [1234567, '1,234,567', '1.234.567', '1’234’567', `1${NNBSP}234${NNBSP}567`],
  ];
  for (const [rate, def, de, ch, fr] of rows) {
    equal(M.formatRateNumber(rate), def, `既定 ${rate}`);
    equal(M.formatRateNumber(rate, R.DEFAULT_SEPARATORS), def, `既定（明示）${rate}`);
    equal(M.formatRateNumber(rate, DE), de, `ドイツ ${rate}`);
    equal(M.formatRateNumber(rate, CH), ch, `スイス ${rate}`);
    equal(M.formatRateNumber(rate, FR), fr, `フランス ${rate}`);
  }
  // 小数点が `,` の組で、1 未満の数に `.` が残らない（当て忘れの検出）
  for (const rate of [0.0068, 0.5, 0.0007299, 0.1, 0.00001]) {
    ok(!M.formatRateNumber(rate, DE).includes('.'), `ドイツ ${rate}`);
    ok(M.formatRateNumber(rate, DE).includes(','), `ドイツ ${rate}`);
  }
  // describeRate・formatRate・formatTripRate も 1 未満の数に区切りを当てる
  equal(M.describeRate('KRW', 'JPY', 0.0068, 'local_first', DE).text, '1 KRW = 0,0068 JPY');
  F.setDisplaySeparators(DE);
  const deText = F.formatRate(0.0034, 'KRW');
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  equal(deText, F.formatRate(0.0034, 'KRW').replace('.', ','));
  ok(deText.includes(','), deText);
});

test('(B) 基準通貨が円以外の関数も、表示の区切りに従う（formatHomeAmount・formatTripRate・formatShortRate・formatManualRate・縦軸）', () => {
  F.setDisplaySeparators(DE);
  equal(F.formatHomeAmount(1234.5, 'USD'), '$1.234,50');
  equal(F.formatHomeAmount(15000, 'KRW'), '₩15.000');
  equal(F.formatHomeAmount(1980, 'JPY'), '¥1.980');
  equal(F.formatTripRate(1370.25, 'USD', 'KRW'), '1 USD = 1.370,25 KRW');
  equal(F.formatTripRate(152.5, 'USD', 'JPY'), '1 USD = ¥152,50');
  equal(F.formatShortRate(1370.25, 'USD', 'KRW'), '1 USD = 1.370,25 KRW');
  equal(F.formatManualRate(152.5, 'USD', 'JPY'), '1 USD = ¥152,5');
  equal(F.formatManualRate(1370.25, 'USD', 'KRW'), '1 USD = 1.370,25 KRW');
  deepEqual(F.formatAxisLabelsForHome(15, 'USD'), { top: '$15', half: '$7,5', zero: '$0' });
  deepEqual(F.formatAxisLabelsForHome(1500000, 'KRW'), { top: '₩1.500.000', half: '₩750.000', zero: '₩0' });
  deepEqual(F.formatAxisLabelsForHome(40000, 'JPY'), { top: '¥40.000', half: '¥20.000', zero: '¥0' });
  // 円の短縮：単位（万・億・K・M）には触れず、数の小数点だけ
  deepEqual(F.formatAxisLabelsForHome(300000000, 'JPY'), { top: '¥3億', half: '¥1,5億', zero: '¥0' });
  deepEqual(F.formatAxisLabelsForHome(150000, 'JPY', { system: 'thousands', small: 'K', medium: 'M' }), { top: '¥150K', half: '¥75K', zero: '¥0' });
  deepEqual(F.formatAxisLabelsForHome(1000000, 'JPY', { system: 'thousands', small: 'K', medium: 'M' }), { top: '¥1.000K', half: '¥500K', zero: '¥0' });
  // 1円未満の端数（有効数字3桁）
  deepEqual(F.formatAxisLabelsForHome(3, 'JPY'), { top: '¥3', half: '¥1,5', zero: '¥0' });
  // レートの小さい値（有効数字）
  equal(F.formatRate(0.0062, 'VND'), '1 VND = ¥0,0062');
  // 負・NaN・Infinity：符号と文字はそのまま
  equal(F.formatJpy(-1234567), '¥-1.234.567');
  equal(F.formatJpy(NaN), '¥NaN');
  equal(M.formatMoney(-1234.5, 'USD', DE), '-$1.234,50');
  equal(M.formatMoney(NaN, 'USD', DE), '$0,00');
});

test('(B) 33通貨 × 額の格子 × 区切り4種：区切りを既定へ戻すと既定の出力に戻る（数の部分以外が変わっていない）・記号は同じ位置', (t) => {
  const amounts = [0, 0.004, 0.5, 1, 12.5, 12.99, 999.5, 1234.5, 15000, 152500, 1234567.891, 123456789.123, -1, -1234.5, 1e21, 1e-7, NaN, Infinity, -Infinity];
  const revert = revertBetweenDigits;
  let n = 0;
  for (const code of C.CURRENCY_CODES) {
    const symbol = C.CURRENCIES[code].symbol;
    for (const x of amounts) {
      F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
      const base = [F.formatForeign(x, code), F.formatHomeAmount(x, code), M.formatMoney(x, code)];
      const baseJpy = F.formatJpy(x);
      for (const s of SEP4.slice(1)) {
        F.setDisplaySeparators(s);
        const got = [F.formatForeign(x, code), F.formatHomeAmount(x, code), M.formatMoney(x, code, s)];
        got.forEach((g, i) => {
          equal(revert(g, s), base[i], `${code} ${x} ${JSON.stringify(s)} #${i}`);
          // 記号が同じ位置に残る（記号の文字には桁区切り・小数点の文字が無い）
          equal(g.indexOf(symbol), base[i].indexOf(symbol), `${code} ${x}: 記号の位置`);
          n++;
        });
        equal(revert(F.formatJpy(x), s), baseJpy);
      }
    }
  }
  t.diagnostic(`ℹ 格子：${n} 件（33通貨×${amounts.length}額×区切り3種×3関数）`);
});

test('(B) レートの格子：33通貨×33通貨×レート × 区切り：formatTripRate・formatShortRate・formatManualRate・describeRate も戻すと既定', () => {
  const rates = [0.0062, 0.11, 1, 1.45, 4.825, 11, 152.5, 1370.25, 17250, 123456.789];
  const revert = revertBetweenDigits;
  for (const c of C.CURRENCY_CODES) {
    for (const h of C.CURRENCY_CODES) {
      for (const r of rates) {
        F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
        const base = [F.formatTripRate(r, c, h), F.formatShortRate(r, c, h), F.formatManualRate(r, c, h), F.formatRate(r, c)];
        for (const s of [DE, CH, FR]) {
          F.setDisplaySeparators(s);
          const got = [F.formatTripRate(r, c, h), F.formatShortRate(r, c, h), F.formatManualRate(r, c, h), F.formatRate(r, c)];
          got.forEach((g, i) => equal(revert(g, s), base[i], `${c}→${h} ${r} ${JSON.stringify(s)} #${i}`));
        }
      }
    }
  }
});

test('(B) 縦軸の幅の見積もりと isLargeHomeAmount は区切りで変わらない（M6）。例：₩1,500,000 と ₩1 500 000 と ₩1.500.000', () => {
  const axes = [0, 1, 15, 100, 4719, 40000, 150000, 1e6, 1500000, 8e7, 3e8, 1e10];
  const homes = C.CURRENCY_CODES;
  const widthOf = (s, ax, h) => {
    F.setDisplaySeparators(s);
    return F.axisWidthForHome(F.formatAxisLabelsForHome(ax, h), h);
  };
  for (const h of homes) {
    for (const ax of axes) {
      const base = widthOf(R.DEFAULT_SEPARATORS, ax, h);
      for (const s of [DE, CH, FR, sep(',', NBSP), sep(',', ' '), sep('.', "'")]) equal(widthOf(s, ax, h), base, `${h} ${ax} ${JSON.stringify(s)}`);
    }
  }
  // 例（設計書 §6-2）
  const w = (labels) => F.axisWidthForHome(labels, 'KRW');
  equal(w({ top: '₩1,500,000', half: '₩750,000', zero: '₩0' }), w({ top: `₩1${NBSP}500${NBSP}000`, half: `₩750${NBSP}000`, zero: '₩0' }));
  equal(w({ top: '₩1,500,000', half: '₩750,000', zero: '₩0' }), w({ top: '₩1.500.000', half: '₩750.000', zero: '₩0' }));
  equal(w({ top: '₩1,500,000', half: '₩750,000', zero: '₩0' }), w({ top: `₩1${NNBSP}500${NNBSP}000`, half: `₩750${NNBSP}000`, zero: '₩0' }));
  // 既定の書式の幅は変更前の式と同じ：変更前の見積もり（数字 6.2・「,」「.」 3・他 7）を写して全ラベルで比べる
  // （記号と数の間・数と記号の間の改行しない空白＝桁区切りではない物は、今のまま 7）
  const headEstimate = (label) => {
    let width = 0;
    for (const ch of label) width += ch >= '0' && ch <= '9' ? 6.2 : ch === ',' || ch === '.' ? 3 : 7;
    return width;
  };
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  let n = 0;
  for (const h of homes) {
    for (const ax of [0, 0.5, 1, 3, 15, 100, 4719, 12760, 40000, 99999, 150000, 1e6, 1500000, 8e7, 3e8, 1e10, 1.5e12]) {
      const labels = F.formatAxisLabelsForHome(ax, h);
      const want = h === 'JPY' ? F.AXIS_BASE_WIDTH : Math.min(96, Math.max(F.AXIS_BASE_WIDTH, Math.ceil(Math.max(headEstimate(labels.top), headEstimate(labels.half), headEstimate(labels.zero)) + 10)));
      equal(F.axisWidthForHome(labels, h), want, `${h} ${ax} ${JSON.stringify(labels)}`);
      n++;
    }
  }
  ok(n > 500);
  // 桁区切りでない改行しない空白は 7（CHF の記号と数の間・PLN の数と記号の間）
  const chf = { top: `CHF${NBSP}12.50`, half: 'x', zero: 'x' };
  equal(F.axisWidthForHome(chf, 'CHF'), Math.min(96, Math.max(52, Math.ceil(headEstimate(chf.top) + 10))));
  for (const h of homes) {
    for (const x of [0, 1, 99999.99, 100000, 123456.78, 1e9]) {
      F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
      const base = F.isLargeHomeAmount(x, h);
      for (const s of [DE, CH, FR]) {
        F.setDisplaySeparators(s);
        equal(F.isLargeHomeAmount(x, h), base, `${h} ${x}`);
      }
    }
  }
});

test('(B) setDisplaySeparators：不正な値は既定へ。getDisplaySeparators は今の組', () => {
  deepEqual(F.getDisplaySeparators(), R.DEFAULT_SEPARATORS);
  F.setDisplaySeparators(DE);
  deepEqual(F.getDisplaySeparators(), DE);
  F.setDisplaySeparators(sep(',', ' '));
  deepEqual(F.getDisplaySeparators(), sep(',', NBSP));
  for (const bad of [null, undefined, {}, sep('x', ','), sep(',', ','), { decimal: '.', grouping: 5 }]) {
    F.setDisplaySeparators(bad);
    ok(['.', ','].includes(F.getDisplaySeparators().decimal));
    ok(F.getDisplaySeparators().decimal !== F.getDisplaySeparators().grouping);
  }
  F.setDisplaySeparators(null);
  deepEqual(F.getDisplaySeparators(), R.DEFAULT_SEPARATORS);
});

// ─── (C) 静的 ───────────────────────────────────────────────────────────

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('(C) 静的：format.ts・money-core.ts・analytics-core.ts に引数なしの toLocaleString() が無い（端末の既定のロケールに左右されない）', () => {
  for (const f of ['format.ts', 'money-core.ts', 'analytics-core.ts']) {
    const src = code(read('utils', f));
    // 引数なしは、format.ts の formatPlainAmount の「フラグが偽」の分岐（今の式のまま。G3b）の1つだけ
    const argless = src.match(/toLocaleString\(\s*\)/g) ?? [];
    equal(argless.length, f === 'format.ts' ? 1 : 0, `${f}: 引数なしの toLocaleString()`);
    if (f === 'format.ts') ok(src.includes('if (!regionalFormatsEnabled) return n.toLocaleString();'), 'format.ts の引数なしは formatPlainAmount のフラグが偽の分岐');
    ok(!/\bIntl\b/.test(src), `${f}: Intl を使わない（決め D13）`);
    // 他のロケール指定は 'ja-JP'・'en-US'（GROUPING_LOCALE）だけ
    for (const m of src.matchAll(/toLocaleString\(\s*([^,)\s]+)/g)) ok(["'ja-JP'", "'en-US'", 'GROUPING_LOCALE'].includes(m[1]), `${f}: ${m[1]}`);
  }
});

test('(C) 静的：format.ts の金額・レート・縦軸の関数は、数の部分に表示の区切りを当てる', () => {
  const src = code(read('utils', 'format.ts'));
  ok(/let displaySeparators: NumberSeparators = DEFAULT_SEPARATORS;/.test(src), '初期値は既定');
  const body = (name) => {
    const i = src.indexOf(`export function ${name}(`);
    ok(i >= 0, name);
    const j = src.indexOf('\n}\n', i);
    return src.slice(i, j);
  };
  ok(/applySeparators\(rounded\.toLocaleString\('ja-JP'\), displaySeparators\)/.test(body('formatJpy')));
  ok(/applySeparators\(formatted, displaySeparators\)/.test(body('formatForeign')));
  equal((body('formatRate').match(/applySeparators\(ratePerUnit\.toLocaleString\('ja-JP'/g) ?? []).length, 2);
  ok(/formatMoney\(amount, home, displaySeparators\)/.test(body('formatHomeAmount')));
  ok(/describeRate\(local, home, rate, 'readable', displaySeparators\)/.test(body('formatTripRate')));
  ok(/applySeparators\(String\(rate\), displaySeparators\)/.test(body('formatShortRate')));
  ok(/describeRate\(local, home, rate, 'readable', displaySeparators\)/.test(body('formatShortRate')));
  ok(/applySeparators\(String\(rate\), displaySeparators\)/.test(body('formatManualRate')));
  const axis = body('formatAxisLabelsForHome');
  ok(/formatAxisLabels\(axisMax, units, \(numberText\) => applySeparators\(numberText, displaySeparators\)\)/.test(axis));
  ok(/applySeparators\(\s*\(Number\.isFinite\(value\)/.test(axis));
  // 縦軸の幅の見積もり：桁区切りに使う文字（GROUPING_CHARS）を数字の間だけ幅3
  ok(/GROUPING_CHARS\.includes\(ch\) && isDigit\(chars\[i - 1\]\) && isDigit\(chars\[i \+ 1\]\)/.test(src), '桁区切りの文字を数字の間だけ幅3');
});

test('(C) 静的：money-core.ts の formatMoney・formatRateNumber・describeRate は separators を受け、既定は DEFAULT_SEPARATORS', () => {
  const src = code(read('utils', 'money-core.ts'));
  ok(/export function formatMoney\(amount: number, code: CurrencyCode, separators: NumberSeparators = DEFAULT_SEPARATORS\): string/.test(src));
  ok(/export function formatRateNumber\(rate: number, separators: NumberSeparators = DEFAULT_SEPARATORS\): string/.test(src));
  ok(/separators: NumberSeparators = DEFAULT_SEPARATORS,\n\): \{ from/.test(src));
  ok(/formatRateNumber\(value, separators\)/.test(src));
  ok(/applySeparators\(abs, separators\)/.test(src));
});

test('(C) 静的：analytics-core.ts は値の import を持たない規律のまま。縦軸の写しは引数（mapNumber・省略時は恒等）で受ける', () => {
  const src = read('utils', 'analytics-core.ts');
  ok(!/^import\s/m.test(src), 'import を持たない');
  const c = code(src);
  ok(/const identityNumber: AxisNumberMapper = \(numberText\) => numberText;/.test(c));
  ok(/mapNumber: AxisNumberMapper = identityNumber/.test(c));
  // 数の部分だけに当てる：¥・単位（units.small・units.medium）は mapNumber の外
  ok(c.includes("return `¥${mapNumber(`${withThousandsSeparator(Number(int))}${frac ? `.${frac}` : ''}`)}${unit === 'oku' ? units.medium : units.small}`;"));
  ok(c.includes('return `¥${mapNumber(String(Number(amount.toPrecision(3))))}`;'));
  ok(c.includes('return `¥${mapNumber(withThousandsSeparator(Math.round(amount)))}`;'));
});
