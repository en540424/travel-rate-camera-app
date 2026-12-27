/**
 * GX-19 単位 1：追加通貨（AUD・CAD・NZD・SGD・HKD・MXN・IDR・VND）の値札の読み取り（設計 `design/gx19-price-reading-design-2026-12.md` §5）。
 * 見本は各国の値札の表記の規則から作った物で、実際の写真の OCR の出力ではない。
 *
 * 実行: node --test src/utils/price-reading-spec.test.mjs
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const E = await import('./extract-prices.ts');
const S = await import('./price-reading-spec.ts');
// HKD は門を閉じている（設計 §9）。表の規則と見本は、門を通さず核を直接呼んで確かめる
const closed = (currency) => currency === 'HKD';
const readings = (text, currency, options) => (closed(currency) ? S.readSpecPrices(text, currency, options) : E.extractPriceReadings(text, currency, options));
const X = {
  ...E,
  extractPriceReadings: readings,
  extractPriceCandidates: (text, currency) => readings(text, currency).map((r) => r.value),
  extractConfidentPriceCandidates: (text, currency, options) => readings(text, currency, options).filter((r) => !r.uncertain).map((r) => r.value),
};
const C = await import('../constants/currencies.ts');
const L = await import('../lib/live-text-core.ts');
const P = await import('../lib/translation-plan-core.ts');
const U = await import('./price-unit-note.ts');

const DECIMAL = ['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN'];
const INTEGER = ['IDR', 'VND'];
const ADDED = [...DECIMAL, ...INTEGER];
/** 単位 2 で表に入れた通貨（門は MYR・PHP だけ開いた。見本と条件の試験は price-reading-unit2.test.mjs） */
const UNIT2 = ['MYR', 'PHP', 'CNY', 'INR', 'ILS'];
const UNIT3 = ['TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'CZK', 'PLN', 'HUF'];
// 単位 4（ZAR だけ控えめな形で開けた。ほかは門は閉じたまま）
const UNIT4 = ['CHF', 'ZAR', 'AED', 'SAR', 'EGP'];
const OPEN = [...ADDED.filter((c) => !closed(c)), 'MYR', 'PHP', 'TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'PLN', 'ZAR'];
const SEVEN = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];
const YUAN = String.fromCharCode(0x5143);

/** 読み取りの結果。確かでない値には `?` */
const read = (text, currency) => X.extractPriceReadings(text, currency).map((r) => r.value + (r.uncertain ? '?' : ''));
const confident = (text, currency) => X.extractConfidentPriceCandidates(text, currency);
/** [見本, 期待] を通貨ごとに確かめる */
const table = (currencies, rows) => {
  for (const currency of currencies) {
    for (const [text, expected] of rows) deepEqual(read(text, currency), expected, `${currency} ${JSON.stringify(text)}`);
  }
};

// ── 1. 7 通貨は前と同じ ───────────────────────────────────────────────
test('7 通貨：変更前の結果（要約値）と同じ。メモの候補も、通貨を渡さない時・7 通貨を渡した時で同じ', () => {
  const golden = JSON.parse(fs.readFileSync(new URL('./price-reading-seven-golden.json', import.meta.url), 'utf8'));
  const { corpus, block, expected } = golden;
  ok(corpus.length >= 2500, String(corpus.length));
  const hash = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
  const blocks = (fn) => {
    const out = [];
    for (let i = 0; i < corpus.length; i += block) out.push(hash(corpus.slice(i, i + block).map(fn)));
    return out;
  };
  deepEqual(blocks((s) => X.extractMemoLines(s)), expected.memo, 'memo');
  for (const c of SEVEN) {
    deepEqual(blocks((s) => X.extractPriceReadings(s, c)), expected[c], c);
    deepEqual(blocks((s) => X.extractMemoLines(s, c)), expected.memo, `memo ${c}`);
  }
});

// ── 2. 表の全部の行 ───────────────────────────────────────────────────
test('小数の形（6 通貨）：まとまりの読み方と確かさ', () => {
  table(DECIMAL, [
    ['$12', ['12.00']], ['$12.5', ['12.50']], ['$12.50', ['12.50']], ['$12,50', ['12.50']],
    ['$1,250', ['1250.00']], ['$1,250.00', ['1250.00']], ['$1.250,00', ['1250.00']], ['$999,999.99', ['999999.99']],
    ['$12.000', ['12000.00']], ['$3.999', ['3.99?']], ['$1,250,00', ['1250.00?']], ['$0.250', ['0.25?']],
    ['$12800', ['12800.00']], ['$123456', []], ['$1,250,000', []], ['$0', []], ['$2026.10.24', []], ['2026.10.24', []], ['10.24.2026', []],
    ['$5.-', ['5.00']], ['$5.–', ['5.00']], ['$5,-', ['5.00']],
  ]);
});

test('小数の形：通貨ごとの前の印・後ろの印（大文字小文字を区別しない）', () => {
  const marks = {
    AUD: [['A$', 'AU$', '$', 'AUD'], ['AUD', '$']],
    CAD: [['CA$', 'C$', '$', 'CAD'], ['$', 'CAD', '$ CAD']],
    NZD: [['NZ$', '$', 'NZD'], ['NZD', '$']],
    SGD: [['S$', '$', 'SGD'], ['SGD', '$']],
    HKD: [['HK$', '$', 'HKD'], ['HKD', '$', YUAN]],
    MXN: [['MX$', '$', 'MXN'], ['MXN', '$', 'pesos']],
  };
  for (const [currency, [prefixes, suffixes]] of Object.entries(marks)) {
    for (const p of prefixes) {
      for (const text of [`${p}120`, `${p} 120`, `${p.toLowerCase()} 120`, `Cake ${p}120`]) deepEqual(read(text, currency), ['120.00'], `${currency} ${text}`);
    }
    for (const s of suffixes) {
      for (const text of [`120${s}`, `120 ${s}`, `120 ${s.toUpperCase()}`, `Cake 120 ${s}`]) deepEqual(read(text, currency), ['120.00'], `${currency} ${text}`);
    }
  }
  deepEqual(read('12,50 $ CAD', 'CAD'), ['12.50']);
});

test('小数の形：印の無い数字は小数 2 桁の形だけを読み、必ず確かでない', () => {
  table(DECIMAL, [
    ['12.50', ['12.50?']], ['Coffee 4.99', ['4.99?']], ['1,250.00', ['1250.00?']], ['12,000.00', []],
    ['12', []], ['12.5', []], ['12,50', []], ['1234.56', []], ['Tax 4.99%', []], ['Water 1.50 L', []], ['1.50ml', []],
    ['M 10.50 L 12.50', ['10.50?', '12.50?']], ['12.50X', []], ['A12.50', []], ['1.250.00', ['1250.00?']],
    ['12.50.13.50', ['12.50?', '13.50?']],
  ]);
});

test('整数の形（IDR・VND）：まとまりの読み方と確かさ・範囲', () => {
  const rows = (p) => [
    [`${p}25000`, ['25000']], [`${p}25.000`, ['25000']], [`${p}25,000`, ['25000']], [`${p}1.250.000`, ['1250000']],
    [`${p}1,250,000`, ['1250000']], [`${p}25'000`, ['25000']], [`${p}25’000`, ['25000']],
    [`${p}25.000,00`, ['25000']], [`${p}25,000.00`, ['25000']], [`${p}1.250,000`, ['1250000?']],
    [`${p}12.50`, []], [`${p}1,5`, []], [`${p}25.00`, []], [`${p}25.000,50`, []], [`${p}25.000.00`, []],
    [`${p}50`, []], [`${p}100`, ['100?']], [`${p}999`, ['999?']], [`${p}1000`, ['1000']],
    [`${p}999.999.999`, ['999999999']], [`${p}1.000.000.000`, []], [`${p}081234`, []],
    [`${p}25.000,-`, ['25000']], [`${p}25.000.-`, ['25000']],
  ];
  table(['IDR'], [...rows('Rp '), ...rows('Rp'), ...rows('Rp. '), ...rows('IDR ')]);
  table(['VND'], [...rows('₫'), ...rows('đ '), ...rows('VND '), ...rows('VNĐ ')]);
});

test('IDR・VND の印（前と後ろ・大文字小文字）', () => {
  for (const text of ['Rp25.000', 'RP 25.000', 'rp 25.000', 'Rp. 25.000', 'IDR 25.000', 'idr25.000', '25.000 IDR', '25.000 rupiah', 'Harga: Rp25.000/porsi', 'Menu 1 Rp 25.000']) {
    deepEqual(read(text, 'IDR'), ['25000'], text);
  }
  for (const text of ['25.000₫', '25.000 ₫', '₫25.000', '25.000đ', '25.000 Đ', 'đ 25.000', '25.000 VND', '25.000vnd', '25.000 VNĐ', 'VND25.000', '25.000 đồng', '25.000 đồng'.normalize('NFD')]) {
    deepEqual(read(text, 'VND'), ['25000'], text);
  }
  deepEqual(read('Bàn 12 25.000₫', 'VND'), ['25000?']);
  deepEqual(read('25.000₫ 30.000₫', 'VND'), ['25000', '30000']);
  deepEqual(read('₫ 25.000 ₫ 30.000', 'VND'), ['25000', '30000']);
  // 印でない形：他の語の中の印は印にしない
  deepEqual(read('Corp 25000', 'IDR'), []);
  deepEqual(read('CADBURY 5', 'VND'), []);
  deepEqual(read('25.000 đặc biệt', 'VND'), ['25000?']);
  deepEqual(read('25.000 đặc biệt'.normalize('NFD'), 'VND'), ['25000?']);
});

test('VND の `d`：3 桁区切りか K の付いた数に接する時だけ・必ず確かでない', () => {
  table(['VND'], [['25.000d', ['25000?']], ['25Kd', ['25000?']], ['25000d', []], ['25d', []], ['25.000days', []]]);
  deepEqual(confident('25.000d', 'VND'), []);
});

test('倍の語：印つきは確か・印なしは確かでない', () => {
  table(['IDR'], [
    ['Rp 25K', ['25000']], ['Rp25k', ['25000']], ['Rp 25 rb', ['25000']], ['Rp 25ribu', ['25000']], ['Rp 2jt', ['2000000']],
    ['Rp 1.5 juta', ['1500000']], ['Rp 1,5jt', ['1500000']], ['Rp 25,5K', ['25500']], ['Rp 25.5K', ['25500']],
    ['25K', ['25000?']], ['25rb', ['25000?']], ['Es teh 25K', ['25000?']], ['25K IDR', ['25000']],
  ]);
  table(['VND'], [
    ['25K₫', ['25000']], ['25kđ', ['25000']], ['25K VND', ['25000']], ['25kVND', ['25000']], ['₫25K', ['25000']],
    ['25K', ['25000?']], ['Phở 25K', ['25000?']], ['25 nghìn', ['25000?']], ['25 ngàn', ['25000?']], ['2tr', ['2000000?']], ['2 triệu', ['2000000?']],
    ['2 triệu ₫', ['2000000']],
  ]);
});

test('空白の 3 桁区切り（CAD・IDR・VND）：つないだ値も末尾だけの値も確かでない', () => {
  table(['CAD'], [
    ['$1 250.00', ['1250.00?', '250.00?']], ['1 250,00 $', ['1250.00?', '250.00?']], ['C$ 1 250', ['1250.00?', '250.00?']],
    ['CA$1 250.00', ['1250.00?', '250.00?']], ['Table 5 125.00', ['5125.00?', '125.00?']],
  ]);
  table(['IDR'], [['Rp 25 000', ['25000?']], ['Rp 1 250 000', ['1250000?']], ['Rp 1 250 000', ['1250000?']]]);
  table(['VND'], [['1 250 000₫', ['1250000?']]]);
});

test('空白の区切りを持たない通貨：印の付いた並びはどの部分も値にしない。印の無い番号＋価格は確かでない', () => {
  table(['AUD', 'NZD', 'SGD', 'HKD', 'MXN'], [['$1 250.00', []], ['1 250,00 $', []], ['$ 1 250', []], ['Room 101 250.00', ['250.00?']]]);
});

// ── 3. 誤読の網 ────────────────────────────────────────────────────
test('他の通貨の印が接する数は読まない（印の無い小数としても）', () => {
  const rows = {
    AUD: ['US$12', 'NZ$12.50', 'C$12.50', 'CA$12.50', 'HK$ 12.50', 'USD 12.50', '12.50 €', '€ 12.50', '12.50 EUR', '£4.99', '¥12.50', '฿12.50'],
    HKD: ['US$12', 'S$ 3.999', 'A$12.50', 'MX$12.50', 'NT$120'],
    MXN: ['US$12.50', 'HK$120', 'R$19.90', `120${YUAN}`],
    SGD: ['US$12.50', `${YUAN}120`],
    CAD: ['US$12.50', 'AU$12.50', 'NZ$ 12.50'],
    NZD: ['US$12.50', 'A$12.50'],
    IDR: ['$25.000', 'US$ 25.000', '€ 25.000', '25.000 €', '25.000₫', 'VND 25.000', '₩25.000', '¥25.000'],
    VND: ['$25.000', 'Rp 25.000', 'IDR 25.000', '25.000 €', '₩25.000'],
  };
  for (const [currency, texts] of Object.entries(rows)) {
    for (const text of texts) deepEqual(read(text, currency), [], `${currency} ${text}`);
  }
});

test('1 つの印は 1 つの数にだけ付く（番号・数量・容量を確かな値にしない）', () => {
  deepEqual(read('Table 12 $5.00', 'AUD'), ['5.00']);
  deepEqual(read('12.50 AUD 2 pcs', 'AUD'), ['12.50?']);
  deepEqual(read('$ 12.50 $ 15.00', 'AUD'), ['12.50', '15.00']);
  deepEqual(read('12.50$ 15.00$', 'AUD'), ['12.50', '15.00']);
  deepEqual(read('25.000₫ 1500ml', 'VND'), ['25000']);
  deepEqual(read('25.000₫ 30000', 'VND'), ['25000']);
  deepEqual(read('No 3 VND 1500', 'VND'), []);
  deepEqual(read('Menu 1 ₫ 25.000', 'VND'), ['25000?']);
  deepEqual(read('A$44,15 AUD 250 g', 'AUD'), ['44.15']);
  deepEqual(read('$12.50 AUD 3', 'AUD'), ['12.50']);
  deepEqual(read('AUD 1.5 L', 'AUD'), []);
  deepEqual(read('M $5 L $6', 'AUD'), ['5.00', '6.00']);
});

test('数の一部を値にしない・倍の表記や量を確かな値にしない', () => {
  table(DECIMAL, [
    ['$2K', []], ['$1.5M', []], ['$500ml', ['500.00?']], ['$ 12. 50', []], ['$4 ,99', []], ['$4.\n99', []],
    ['$5%', []], ['$12ea', ['12.00']], ['$24/10/2026', []], ['$03-1234-5678', []], ['10:30', []],
  ]);
  table(INTEGER, [
    ['Rp 25K5', []], ['Rp 2tr5', []], ['₫2tr5', []], ['2tr5', []], ['2 tr 500', []], ['Rp 1.250k', []], ['1.250k', []], ['Rp 25.000K', []],
    ['₫1500g', []], ['25kg', []], ['25 kg', []], ['25km', []], ['25X', []], ['Rp 250. 000', []], ['Rp 250.\n000', []], ['Rp 25X', []],
    ['1.500 ml', []], ['Bayam 500 g 25.000', ['25000?']],
  ]);
});

test('印の無い整数を読まない行・区切りの無い整数', () => {
  table(INTEGER, [
    ['25000', []], ['24.10.2026', []], ['10:30', []], ['telp 081234567', []], ['0812-3456-7890', []], ['Diskon 50% 25.000', ['25000?']],
    ['www.toko.co.id 25.000', []], ['IMG_1234 25.000', []], ['SKU 12 25.000', []], ['version 1.250', []], ['12345678 25.000', []],
    ['25.000', ['25000?']], ['1.250.000', ['1250000?']], ['2 x 25.000', ['25000?']], ['500', []], ['Rp\n25.000', ['25000?']],
  ]);
});

const mulberry32 = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 3 つの経路（メインカメラ・スマートカメラ・翻訳）で出る確かな額 */
const sureEverywhere = (text, currency) => {
  const lines = text.split('\n');
  return [
    ...confident(text, currency).map(Number),
    ...L.buildSmartCameraEntries(
      L.excludeForeignCurrencyLines(lines.map((t, i) => line(`l${i}`, t, 0.3, 0.1 + i * 0.1)), currency),
      (v) => X.extractConfidentPriceCandidates(v, currency),
      { ...L.DEFAULT_SMART_CAMERA_OPTIONS, maxEntries: 10, currency },
    ).filter((e) => e.kind === 'price').map((e) => e.amount),
    ...lines.flatMap((l) => tabAmounts(l, currency)),
  ];
};

/** 乱数の値札を作り、元の額と違う確かな値が出た文を集める */
function propertyRun(seed, count) {
  const random = mulberry32(seed);
  const failures = [];
  const rnd = (n) => Math.floor(random() * n);
  const pick = (a) => a[rnd(a.length)];
  const group = (n, sep) => String(n).replace(/\B(?=(\d{3})+$)/g, sep);
  const noise = ['', 'Coffee', 'Nasi Goreng', 'Phở bò', 'Table 12', 'No. 5', '2 pcs', '500ml', '250 g', '2026.10.24', '10:30', 'Set A', '1.5 L', 'x2', 'SKU 4821'];
  const foreign = ['US$ 7.25', 'USD 7.25', '€ 7.25', '7.25 EUR', 'RMB 92', '¥1,980'];
  const marks = {
    AUD: [['A$', 'AU$', '$', 'AUD '], ['', ' AUD', '$']], CAD: [['CA$', 'C$', '$', 'CAD '], ['', ' CAD', ' $']],
    NZD: [['NZ$', '$', 'NZD '], ['', ' NZD']], SGD: [['S$', '$', 'SGD '], ['', ' SGD']], HKD: [['HK$', '$', 'HKD '], ['', ' HKD', YUAN]],
    MXN: [['MX$', '$', 'MXN '], ['', ' MXN', ' pesos']], IDR: [['Rp', 'Rp ', 'IDR '], ['', ' IDR', ' rupiah', ',-']],
    VND: [['₫', 'đ ', 'VND '], ['', '₫', ' đ', ' VND', ' đồng', 'd']],
  };
  const LOOKALIKE = { 0: 'O', 1: 'l', 5: 'S', 8: 'B' };
  // 崩れを 1 つ入れる。小数点の欠け（`$3.99` → `$399`）は正しい値札と区別できないので作らない
  const damage = (text) => {
    const digits = [...text.matchAll(/\d/g)].map((m) => m.index);
    const at = pick(digits);
    const kind = rnd(3);
    if (kind === 0 && LOOKALIKE[text[at]]) return text.slice(0, at) + LOOKALIKE[text[at]] + text.slice(at + 1);
    if (kind === 1 && /\d/.test(text[at + 1] ?? '')) return `${text.slice(0, at + 1)} ${text.slice(at + 1)}`;
    return text.replace(/(\d)[,'](?=\d{3})/, '$1');
  };
  let seen = 0;
  for (const currency of ADDED) {
    const integerForm = INTEGER.includes(currency);
    const [prefixes, suffixes] = marks[currency];
    const amount = () => {
      if (!integerForm) {
        const whole = pick([rnd(10), rnd(100), rnd(1000), rnd(100000)]);
        const frac = String(rnd(100)).padStart(2, '0');
        const value = Number(`${whole}.${frac}`);
        const forms = [`${whole}.${frac}`, `${whole},${frac}`, `${group(whole, ',')}.${frac}`];
        if (currency === 'CAD') forms.push(`${group(whole, ' ')}.${frac}`, `${group(whole, ' ')},${frac}`);
        return { value, text: pick(forms) };
      }
      const thousands = 1 + pick([rnd(9), rnd(1000), rnd(100000)]);
      const value = thousands * 1000;
      const text = pick([String(value), group(value, '.'), group(value, ','), group(value, "'"), group(value, ' '), `${thousands}K`, currency === 'IDR' ? `${thousands} rb` : `${thousands} nghìn`]);
      return { value, text };
    };
    const priced = () => {
      const a = amount();
      const prefix = rnd(3) ? pick(prefixes) : '';
      const suffix = prefix && rnd(2) ? '' : pick(suffixes);
      return { value: a.value, text: prefix + a.text + suffix };
    };
    for (let i = 0; i < count; i++) {
      const prices = [priced()];
      if (rnd(3) === 0) prices.push(priced());
      const kind = rnd(8);
      let body = prices.map((p) => p.text);
      if (kind === 1) body = body.map(damage);
      if (kind === 2) body.push(pick(foreign));
      // 倍の語は最後の数の直後に入れる
      if (kind === 3) body[0] = body[0].replace(/\d(?:K| rb| nghìn)?(?!.*\d)/, `$&${pick([' million', ' mil', ' miliar', ' tỷ', '萬', '億', ' M', 'M'])} `);
      if (kind === 4 && !integerForm) body = [`$${1 + rnd(99)}${pick(['⁹⁹', ' 99', '·99', '-99'])}`];
      const parts = body.map((t) => `${pick(noise)}${pick([' ', '\n', '  '])}${t}`);
      const text = parts.join(pick([' ', '\n', ' / '])) + pick(['', ` ${pick(noise)}`, `\n${pick(noise)}`]);
      // 後ろに `$` と数が続く `M` は大きさ（`S $4 M $5`。§8-1 の 5）
      const values = kind === 3 && !/ M\s+\$\s*\d/.test(text) ? prices.slice(1) : kind === 4 && !integerForm ? [] : prices;
      for (const value of sureEverywhere(text, currency)) {
        if (values.some((p) => Math.abs(p.value - value) < 0.005)) seen += 1;
        else failures.push(`${currency} ${JSON.stringify(text)} → ${value}`);
      }
    }
  }
  return { failures, seen };
}

test('性質：普通の書式・崩れ・外貨の並記・倍の語・上付きのセントを混ぜても、3 つの経路で元の額と違う確かな値が出ない', () => {
  for (const seed of [1919, 1, 2, 3, 4]) {
    const { failures, seen } = propertyRun(seed, 1200);
    deepEqual(failures, [], `seed ${seed}`);
    ok(seen > 3000, String(seen));
  }
});

test('小数の 6 通貨：`$` の値札は USD と同じ結果（違ってよい形を除く）', () => {
  const tokens = [
    '1', '12', '999', '1234', '12.5', '12,5', '12.50', '12,50', '1,250', '1.250', '1,250.00', '1.250,00', '12,000', '12.000', '3.999',
    '1,250,00', '1.250.00', '0.99', '0,999', '10.50,12.50', '2026.10.24', '12.50.13.50', '9,999.99', '10000.50', '123,456.78',
  ];
  // 意図した差：USD は区切りの無い 5 桁以上を切り詰める・読めないカンマのまとまりの先頭だけを出す。追加通貨はまとまり全体で読む
  // `0,999` は USD が末尾の 999 も拾う
  const DIFFERENT = new Set(['10.50,12.50', '10000.50', '2026.10.24', '0,999']);
  for (const token of tokens) {
    if (DIFFERENT.has(token)) continue;
    for (const text of [`$${token}`, `$ ${token}`, `Cake $${token} each`]) {
      // `$1234` の読み方は両方とも同じ
      for (const currency of DECIMAL) deepEqual(read(text, currency), read(text, 'USD'), `${currency} ${text}`);
    }
  }
});

// ── 4. 表に無い通貨 ───────────────────────────────────────────────────
test('仕様の表に無い通貨は空（USD 型の解析に落ちない）', () => {
  const codes = [...C.CURRENCY_CODES.filter((c) => !SEVEN.includes(c) && !ADDED.includes(c) && !UNIT2.includes(c) && !UNIT3.includes(c) && !UNIT4.includes(c)), 'XXX', 'usd', 'aud', '', 'toString', '__proto__', 'constructor'];
  equal(C.CURRENCY_CODES.length - SEVEN.length - ADDED.length - UNIT2.length - UNIT3.length - UNIT4.length, 0);
  for (const code of codes) {
    deepEqual(S.readSpecPrices('$12.50 Rp 25.000 12.50', code), [], code);
    deepEqual(X.extractPriceReadings('$12.50 Rp 25.000 12.50', code), [], code);
    equal(S.isSpecPriceOnlyLine('$12.50', code), false, code);
  }
});

// ── 5. メモの行 ────────────────────────────────────────────────────
test('メモの候補：追加通貨では値札だけの行を外す。品名と値段の行は今のまま', () => {
  const rows = {
    IDR: ['Rp25.000', 'Rp 25.000,-', '25K', 'IDR 25.000', 'Rp 2jt', '25.000 rupiah'],
    VND: ['25.000₫', '25.000 đ', '25K', '25.000d', '25kVND', '2 triệu'],
    HKD: ['HK$ 120', 'HK$120.-', `120 ${YUAN}`, 'HKD 1,250'],
    AUD: ['A$ 12', 'AU$12.-'],
    CAD: ['12,50 $ CAD', 'C$ 1 250'],
  };
  for (const [currency, lines] of Object.entries(rows)) {
    for (const line of lines) {
      equal(S.isSpecPriceOnlyLine(line, currency), true, `${currency} ${line}`);
      // HKD は閉じているので、メモの行は外さない
      if (!closed(currency)) deepEqual(X.extractMemoLines(`${line}\nNasi Goreng`, currency), ['Nasi Goreng'], `${currency} ${line}`);
    }
  }
  for (const [currency, line] of [['IDR', 'Kopi 25K'], ['IDR', 'Susu 25kg'], ['VND', 'Phở 25.000₫'], ['HKD', 'Tea HK$ 12']]) {
    equal(S.isSpecPriceOnlyLine(line, currency), false, line);
  }
  deepEqual(X.extractMemoLines('Kopi 25K', 'IDR'), ['Kopi 25K']);
  // 通貨を渡さない時は今までどおり
  ok(X.extractMemoLines('Rp25.000').includes('Rp25.000'));
});

test('百万の語に続く数は 1 つの額なので、どちらも値にしない', () => {
  table(['VND'], [['2 triệu 500 nghìn đồng', []], ['2 tr 500K đ', []], ['2 triệu ₫', ['2000000']]]);
  table(['IDR'], [['2 juta 500 ribu rupiah', []], ['Rp 2 juta 500 ribu', []], ['Rp 1.5 juta', ['1500000']]]);
});

test('値札だけの行の判定は、長い数字の行でも短い時間で終わる', () => {
  const started = Date.now();
  for (const line of ['1'.repeat(48) + ' x', Array(24).fill('1').join(' ') + ' x', '1.'.repeat(24) + 'x']) {
    for (const currency of ADDED) equal(S.isSpecPriceOnlyLine(line, currency), false, `${currency} ${line}`);
  }
  ok(Date.now() - started < 1000, String(Date.now() - started));
});

// ── 6. 静的 ──────────────────────────────────────────────────────
const srcRoot = path.resolve(import.meta.dirname, '..');
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('静的：price-reading-spec を import するのは extract-prices と live-text-core の 2 つ・後読みを使わない', () => {
  const importers = walk(srcRoot)
    .filter((p) => /price-reading-spec['"]/.test(fs.readFileSync(p, 'utf8')))
    .map((p) => path.relative(srcRoot, p).split(path.sep).join('/'));
  deepEqual(importers.sort(), ['lib/live-text-core.ts', 'utils/extract-prices.ts']);
  equal(/\(\?<[=!]/.test(fs.readFileSync(path.join(srcRoot, 'utils/price-reading-spec.ts'), 'utf8')), false);
  equal(/\(\?<[=!]/.test(fs.readFileSync(path.join(srcRoot, 'utils/price-unit-note.ts'), 'utf8')), false);
});

test('仕様の表の通貨と門の追加の通貨が一致し、形が通貨の表の小数の桁と合う', () => {
  deepEqual(Object.keys(S.PRICE_READING_SPECS), [...ADDED, ...UNIT2, ...UNIT3, ...UNIT4]);
  deepEqual(X.OCR_PRICE_READING_CURRENCIES.slice(SEVEN.length), OPEN);
  deepEqual(S.OPEN_SPEC_CURRENCIES, OPEN);
  for (const [code, spec] of Object.entries(S.PRICE_READING_SPECS)) {
    equal(spec.form === 'integer' ? 0 : 2, C.CURRENCY_TABLE[code].decimals, code);
  }
});

test('自分の印の値札の行は、他の通貨の印として消されない', () => {
  for (const [code, spec] of Object.entries(S.PRICE_READING_SPECS)) {
    for (const line of [...spec.prefix.map((m) => `${m} 25000`), ...spec.suffix.map((m) => `25000 ${m}`)]) {
      equal(L.lineHasForeignCurrencyMarker(line, code), false, `${code} ${line}`);
      equal(L.lineHasForeignCurrencyMarker(line, code, L.TRANSLATION_TAB_MARKER_OPTIONS), false, `翻訳タブ ${code} ${line}`);
    }
  }
});

// ── 7. 通し ──────────────────────────────────────────────────────
const tabAmounts = (text, currency) => L.extractTranslationPrices(text, currency, (v) => X.extractConfidentPriceCandidates(v, currency));
const smartAmounts = (text, currency) => L.buildSmartCameraEntries(
  [{ id: 'a', text, box: { x: 0.3, y: 0.4, width: 0.3, height: 0.05 }, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 }],
  (v) => X.extractConfidentPriceCandidates(v, currency, { unitNote: U.screenHasUnitNote([text], currency), firstOnly: true }),
  { ...L.DEFAULT_SMART_CAMERA_OPTIONS, minHits: 1 },
).filter((e) => e.kind === 'price').map((e) => e.amount);

test('翻訳タブ・スマートカメラ：確かな値は出る・確かでない値は出ない', () => {
  for (const [currency, text, amount] of [['AUD', 'Flat White A$4.50', 4.5], ['HKD', 'HK$ 1,250', 1250], ['IDR', 'Nasi Rp 25.000', 25000], ['VND', 'Phở 25.000₫', 25000], ['CAD', 'CA$ 12.50', 12.5]]) {
    deepEqual(tabAmounts(text, currency), [amount], `${currency} ${text}`);
    deepEqual(smartAmounts(text, currency), [amount], `${currency} ${text}`);
  }
  for (const [currency, text] of [['AUD', '$3.999'], ['IDR', '25.000'], ['IDR', '25K'], ['VND', '25.000d'], ['CAD', '$1 250.00']]) {
    deepEqual(tabAmounts(text, currency), [], `${currency} ${text}`);
    deepEqual(smartAmounts(text, currency), [], `${currency} ${text}`);
  }
  // 倍の語の額も翻訳の画面に出る（§8-1 の 7）
  deepEqual(tabAmounts('Kopi Rp 25K', 'IDR'), [25000]);
  deepEqual(confident('Kopi Rp 25K', 'IDR'), ['25000']);
});

test('スマートカメラの配線：開いた通貨は換算の行を出す', () => {
  const screen = { decided: true, translate: false, plan: null, targetLanguage: null, unsupportedTarget: null, target: null };
  for (const code of OPEN) equal(P.resolveSmartCameraWiring(screen, 'show', code).showConversion, true, code);
  equal(P.resolveSmartCameraWiring(screen, 'show', 'HKD').showConversion, false);
  // 人民元は認識の言語だけ足した（H-X70）。値札の読み取りの門は閉じたまま
  equal(S.OPEN_SPEC_CURRENCIES.includes('CNY'), false);
  equal(P.resolveSmartCameraWiring(screen, 'show', 'CNY').showConversion, false);
  equal(P.resolveSmartCameraWiring(screen, 'show', 'CZK').showConversion, false);
});

// ── 8. 確かにする条件（設計 §2-A）─────────────────────────────────────
/** 行の確かな値だけ */
const sure = (currency, rows) => {
  for (const [text, expected] of rows) deepEqual(confident(text, currency), expected, `${currency} ${JSON.stringify(text)}`);
};

test('条件 1〜2：自分の印が要る。他の通貨の印がある行は、その通貨だけを指す印の数だけ確か', () => {
  // `$12.50 AUD USD 9.00` はラベルが両端の外に無く向きが決められないので、記号の印でない `$` は確かにしない（§2-C）
  sure('AUD', [['12.50', []], ['$12.50', ['12.50']], ['$12.50 USD 9.00', []], ['A$12.50 USD 9.00', ['12.50']], ['$12.50 AUD USD 9.00', []]]);
  table(['AUD'], [['USD $15', []], ['US $25', []]]);
  table(['CAD'], [['US $25.99 CAN', ['25.99?']]]);
  table(['HKD'], [[`RMB 92${YUAN}`, []]]);
  table(['MXN'], [['MXN $250 USD $15', ['250.00']]]);
  sure('SGD', [['S$12.50 / 8.50 RM', ['12.50']], ['8.50 RM S$12.50', ['12.50']]]);
  sure('MXN', [['$15 dlls', []], ['$15 dólares', []]]);
  sure('HKD', [['$92 人民幣', []]]);
  sure('AUD', [['$35 NZ', []], ['NZ $12.50', []]]);
});

test('条件 3：後ろの印だけの数は、左が閉じている時だけ確か', () => {
  sure('VND', [
    ['500.000đ', ['500000']], ['Combo 1 500.000đ', []], ['1 .500.000đ', []], ['. 500.000đ', []], ['I 500.000đ', []],
    ['Tổng cộng: 154.000đ', ['154000']],
    ['Phở bò - 45.000đ', ['45000']],
    ['Phở bò – 45.000đ', ['45000']],
    ['Phở bò......45.000đ', ['45000']],
    ['Phở bò … 45.000đ', ['45000']],
    ['1 - 500.000đ', []],
    ['Phở 1.-500.000đ', []],
  ]);
});

test('条件 4：右が閉じている時だけ確か', () => {
  sure('AUD', [
    ['$24 12', []], ['$12⁹⁹', []], ['$12-99', []], ['$12·99', []], ['$12x', []], ['$1,25O', []], ['$12.', []], ['$5,84l', []], ['$1l4', []], ['$1,25 0', []], ['$7,26 0.39', []], ['4821 AUD l5.56', []],
    ['$12ea', ['12.00']], ['$12.50 2 pcs', ['12.50']],
  ]);
  sure('VND', [['25.000₫ 149', []]]);
  sure('IDR', [['Rp 1.250.OOO', []], ['Rp 2591 7000', []], ['4821 IDR l rb', []], ['Rp 25.000 Kopi', ['25000']], ['Rp 25.000 KOPI', ['25000']]]);
  sure('VND', [['25.000₫ TRÀ ĐÁ', ['25000']], ['25.000 VND KEM', ['25000']], ['199.000₫ 149.000₫ -25%', ['199000', '149000']]]);
});

test('範囲：両側の形がそろう時だけ前の数も確か。大きさの `M` は百万と区別できないので確かにしない', () => {
  sure('AUD', [
    // `$` と数が続く `M` は大きさ（§8-1 の 5。USD の旅行も 1.20 を出す）
    ['$8.90-12.90', ['8.90']], ['$8.90 - $12.90', ['8.90', '12.90']], ['$8.90-12', []], ['$20-30', []], ['$8.90-12.9O', []],
    ['S $3.50 M $4.50 L $5.50', ['3.50', '4.50', '5.50']], ['$1.2 M $850.00', ['1.20', '850.00']],
  ]);
  sure('IDR', [['Rp 25.000-30.000', ['25000']], ['Rp 25.000-30.00', []], ['Rp 25.000-30', []], ['Rp 25000-30.000', []]]);
});

test('条件 5：両側が数字の `$` は確かにしない', () => {
  sure('AUD', [['12$99', []], ['4 $99', ['99.00']]]);
  sure('CAD', [['4 $99', []], ['4 $99.00', ['99.00']]]);
});

test('倍の語・`元`・量の単位', () => {
  table(['AUD'], [['$ 1.5 L $5.05', ['1.50?', '5.05']], ['$1.2 million', []], ['$20 mil', []], ['$2 k', ['2.00?']], ['$35 kg', ['35.00?']], ['$4 lb', ['4.00?']], ['AUD 250 g', []]]);
  table(['HKD'], [['$380萬', []], ['$2.5億', []], ['$3千', []]]);
  sure('HKD', [[`2026${YUAN}旦`, []], [`10 ${YUAN}朗大馬路`, []], [`12${YUAN}素`, []], [`92${YUAN}`, ['92.00']], [`92${YUAN}起`, ['92.00']]]);
});

test('読み落としの直し：日付の区切り・コード＋`$`・個数の記号・ベトナム語の単位の境目', () => {
  ok(read('$3.50/100g', 'AUD').some((v) => v.startsWith('3.50')));
  ok(read('$8.90-12', 'AUD').some((v) => v.startsWith('8.90')));
  for (const text of ['24/12/2026', '2026-12-24', '24.12.2026']) deepEqual(read(text, 'AUD'), [], text);
  sure('HKD', [['HKD$120', ['120.00']]]);
  sure('AUD', [['AUD$12.00', ['12.00']], ['AUD $12.00', ['12.00']], ['3x$50', ['50.00']]]);
  sure('CAD', [['CDN$ 25.00', ['25.00']], ['CAN$25.00', ['25.00']], ['25.00 CDN', ['25.00']], ['$25.99 CAN', ['25.99']], ['25,00 $ CA', ['25.00']]]);
  ok(read('2 gà rán 85.000', 'VND').includes('85000?'));
  deepEqual(read('25.000 món', 'VND'), ['25000?']);
});

test('VND の住所は確かにしない', () => {
  sure('VND', [['1015 Đ. Trần Hưng Đạo', []], ['1015 Đ Trần', []], ['Số 1234 đ. Láng', []], ['45.000 đ Phở bò', ['45000']]]);
});

test('値札の端の形（_ と #・0 始まり・前の数の後ろの記号・RM と Rs・量・重複・飾り・`d`）', () => {
  deepEqual(read('_4.99', 'NZD'), []);
  deepEqual(read('#5$', 'AUD'), []);
  deepEqual(read('$0.250', 'AUD'), ['0.25?']);
  deepEqual(read('$0,250', 'AUD'), ['0.25?']);
  deepEqual(read('$1 250.00 300', 'CAD'), ['1250.00?', '250.00?']);
  deepEqual(read(`12.50${YUAN} 4.99`, 'NZD'), ['4.99?']);
  deepEqual(read('5$ 999.000', 'VND'), ['999000?']);
  deepEqual(read('4.99 VND5', 'NZD'), ['4.99?']);
  deepEqual(read('1.55 VND25', 'HKD'), ['1.55?']);
  deepEqual(read('Rs.5$', 'HKD'), []);
  deepEqual(read('RM 1.55', 'AUD'), []);
  deepEqual(read('1.200 m', 'VND'), []);
  deepEqual(read('25.000.- g', 'VND'), []);
  deepEqual(read('25.000 ₫25.000', 'VND'), ['25000']);
  deepEqual(read('₫25 000 00', 'VND'), ['25000?']);
  deepEqual(read('version 2tr', 'VND'), []);
  deepEqual(read('25.000_', 'VND'), []);
  deepEqual(read('Rp 25.000,- IDR', 'IDR'), ['25000']);
  sure('VND', [['25.000,-₫', ['25000']]]);
  deepEqual(read('25.000d5', 'VND'), []);
});

test('値札だけの行の判定：印が重なる長い行でも 50 ms 以内', () => {
  for (const currency of ADDED) {
    for (const mark of ['$CAD', '$ CAD', 'CDN$']) {
      const text = `${mark.repeat(28)}x1`;
      const started = performance.now();
      equal(S.isSpecPriceOnlyLine(text, currency), false);
      ok(performance.now() - started < 50, `${currency} ${mark} ${performance.now() - started}`);
    }
  }
  for (const text of ['$25 CANADA', '$25 CAD', '25,00 $ CA']) equal(S.isSpecPriceOnlyLine(text, 'CAD'), true, text);
});

// ── 9. 品名（設計 §2-B）────────────────────────────────────────────
test('品名：仕様の通貨だけ、数字に接した印と倍の語を消す。通貨を渡さない時と 7 通貨は変わらない', () => {
  const rows = [
    ['AUD', 'Flat White AU$4.50', 'Flat White'], ['CAD', 'Coffee C$2.19', 'Coffee'], ['CAD', 'Coke can 12', 'Coke can'],
    ['CAD', 'Pie 8,75 $ CA', 'Pie'], ['VND', 'Phở bò 50.000 đ', 'Phở bò'], ['IDR', 'Kopi Susu Rp 25K', 'Kopi Susu'],
    ['MXN', 'Agua 25 pesos', 'Agua'], ['SGD', 'Laksa S$5.50', 'Laksa'], ['VND', 'Trà đá 5 tr', 'Trà đá'],
  ];
  for (const [currency, text, label] of rows) equal(L.stripPriceTokens(text, currency), label, `${currency} ${text}`);
  for (const [, text] of rows) {
    for (const currency of SEVEN) equal(L.stripPriceTokens(text, currency), L.stripPriceTokens(text), `${currency} ${text}`);
  }
  equal(L.stripPriceTokens('Flat White AU$4.50'), 'Flat White AU');
});

const line = (id, text, x, y = 0.4) => ({ id, text, box: { x, y, width: 0.2, height: 0.05 }, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 });

test('品名の通貨は組み立ての 4 つの入口に渡る', () => {
  const extract = (v) => X.extractConfidentPriceCandidates(v, 'AUD');
  const options = { ...L.DEFAULT_SMART_CAMERA_OPTIONS, minHits: 1, currency: 'AUD' };
  const tracked = [line('a', 'Flat White', 0.1), line('b', 'AU$4.50', 0.4)];
  deepEqual(L.buildSmartCameraEntries(tracked, extract, options).map((e) => [e.kind, e.label]), [['price', 'Flat White']]);
  deepEqual(L.buildTranslationPriceEntries(tracked, (v) => L.extractTranslationPrices(v, 'AUD', extract), options).map((e) => e.label), ['Flat White']);
  deepEqual(L.selectOverlayLines(tracked, { ...options, maxEntries: 9 }).map((e) => e.text), ['Flat White']);
  const blocks = tracked.map((t) => ({ original: t.text, box: t.box }));
  deepEqual(L.annotatePhotoBlockPrices(blocks, (v) => L.extractTranslationPrices(v, 'AUD', extract), 'AUD').map((b) => b.mergedInto), [null, 0]);
});

test('画面の配線：旅行の通貨を組み立てに渡す', () => {
  const read2 = (name) => fs.readFileSync(path.join(srcRoot, 'components/live-text', name), 'utf8').replace(/\r\n/g, '\n');
  ok(read2('SmartCameraLayer.tsx').includes('\n      currency,\n      visibleRegion'));
  const camera = read2('LiveTranslationCamera.tsx');
  equal(camera.split('currency: conversion?.local,').length - 1, 2);
  ok(camera.includes('\n        currency,\n      },'));
  ok(read2('PhotoTranslationPanel.tsx').includes('\n      currency,\n    );'));
});

test('翻訳タブ：量を消した後の文で、行の全文では確かでない額を確かにしない', () => {
  deepEqual(tabAmounts('$6 99 kg', 'NZD'), []);
  deepEqual(tabAmounts('$189 90 kg', 'MXN'), []);
});

// ── 10. 見本の表（独立検品の 891 行）───────────────────────────────
test('見本の表：メインカメラの確かな値・スマートカメラ・翻訳に、表に無い額が出ない', () => {
  const samples = JSON.parse(fs.readFileSync(new URL('./price-reading-samples.json', import.meta.url), 'utf8'));
  const wrong = [];
  let rows = 0;
  for (const [currency, list] of Object.entries(samples)) {
    for (const [, text, amounts] of list) {
      rows += 1;
      const lines = text.split('\n');
      const main = confident(L.blankForeignCurrencyLines(text, currency), currency).map(Number);
      const tracked = lines.map((t, i) => line(`l${i}`, t, 0.3, 0.1 + i * 0.1));
      const smart = L.buildSmartCameraEntries(
        L.excludeForeignCurrencyLines(tracked, currency),
        (v) => X.extractConfidentPriceCandidates(v, currency),
        { ...L.DEFAULT_SMART_CAMERA_OPTIONS, maxEntries: 10, currency },
      ).filter((e) => e.kind === 'price').map((e) => e.amount);
      const tab = lines.flatMap((l) => tabAmounts(l, currency));
      const bad = [...main, ...smart, ...tab].filter((v) => !amounts.some((a) => Math.abs(a - v) < 0.005));
      if (bad.length) wrong.push(`${currency} ${JSON.stringify(text)} → ${bad}`);
    }
  }
  equal(rows, 891);
  deepEqual(wrong, []);
});

// ── 9. 確認の検品（2026-12-23・設計 §7）で名指しされた行 ──────────────
/** 3 つの経路（メインの確かな値・スマートカメラ・翻訳タブ）に出る額が、ちょうど expected（スマートは 1 件まで） */
const paths = (currencies, rows) => {
  for (const currency of currencies) {
    for (const [text, expected] of rows) {
      const want = expected.map(Number);
      const label = `${currency} ${JSON.stringify(text)}`;
      deepEqual(confident(text, currency).map(Number), want, `main ${label}`);
      deepEqual(tabAmounts(text, currency).filter((v) => !want.includes(v)), [], `tab ${label}`);
      deepEqual(smartAmounts(text, currency).filter((v) => !want.includes(v)), [], `smart ${label}`);
    }
  }
};
const confidentOf = (currency, text, expected) => deepEqual(confident(text, currency), expected, `${currency} ${text}`);
const DOLLAR = ['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN'];

test('§7-1 CAD：缶の can は国名の印ではない', () => {
  paths(['CAD'], [['Molson 24 can case $44.95', ['44.95']], ['COKE 12 CAN PACK $7.99', ['7.99']]]);
  equal(read('Molson 24 can case $44.95', 'CAD').some((v) => v.startsWith('24')), false);
  equal(L.stripPriceTokens('COKE CAN $3.50', 'CAD'), 'COKE CAN');
});

test('§7-2 外貨の語と国名', () => {
  paths(['MXN'], [['$15 dollars', []], ['$15 DOLARES', []], ['$15 Dólar', []], ['$15 dls.', []], ['Dollars $15', []]]);
  paths(['NZD', 'SGD', 'HKD'], [['AUS $9.99', []], ['Aust $9.99', []], ['$9.99 AUS', []]]);
  paths(['HKD'], ['美金100元', '美金 $15', '澳幣50元', '葡幣120元', '新臺幣650元', '台币650元'].map((t) => [t, []]));
  paths(DOLLAR, ['FJD $25', '$25 FJD', 'US Dollar $20', '(US) $20', '$20 (US)'].map((t) => [t, []]));
});

test('§7-3 CAD：後ろの印が `$` でも、その次の国名・コードを見る', () => {
  paths(['CAD'], [['20 $ US', []], ['27 $ CA (20 $ US)', ['27.00']], ['15,00 $ CAN / 11,00 $ US', ['15.00']]]);
});

test('§7-4 区切りの直後の英数字・左に接した縦線・空白の後の崩れ・区切りの連続', () => {
  paths(['AUD', 'CAD'], [['$8.s0', []], ['$5..20', []]]);
  paths(['HKD'], [['HK$1，680', []], ['$5..20', []]]);
  paths(['IDR'], [['Rp 1.350.D00', []], ['Rp 1.250 OOO', []], ['Rp 1.250 00', []]]);
  paths(['VND'], [['|20.000 VNĐ', []], [']20.000 VNĐ', []], ['!8.000đ', []], ['i 450.000đ', []], ['Z 450.000đ', []], ['1/450.000đ', []]]);
  paths(['AUD'], [['$1 Z50', []], ['$1"250', []], ['$1*250', []], ['$1/250', []], ['$3.50/100g', ['3.50']]]);
  paths(['IDR'], [['Rp 1.250/000', []], ['Rp 1.250*000', []], ['Rp 1.250. .000', []]]);
  paths(['CAD'], [['2/5 $', ['5.00']]]);
});

test('§7-5 読めない倍の語で捨てた時は、次の数も捨てる', () => {
  for (const [currency, text] of [['MXN', '2 mil 500 pesos'], ['VND', '1 tỷ 200 triệu'], ['VND', '1 tỷ 200 triệu 500 nghìn đồng'], ['HKD', `1萬2000${YUAN}`]]) {
    deepEqual(read(text, currency), [], `${currency} ${text}`);
  }
});

test('§7-6 倍の語の漏れ', () => {
  paths(['HKD'], [['$5百', []], ['$2仟', []], ['$5佰', []]]);
  paths(['HKD'], [['$12 百事可樂', ['12.00']]]);
  paths(['MXN'], [['$1 millon', []], ['$5 mill', []], ['$5 miles', []]]);
  paths(['IDR'], [['Rp 2.500 trilyun', []]]);
  paths(['VND'], [['VND 1.200 trieu', []]]);
});

test('§7-7 出なくなりすぎ', () => {
  for (const [currency, text, value] of [['AUD', 'CAN $3.50', '3.50?'], ['AUD', 'Darwin NT $199', '199.00?'], ['AUD', 'CONTACT US $5', '5.00?'], ['CAD', 'COKE CAN $3.50', '3.50']]) {
    ok(read(text, currency).includes(value), `${currency} ${text} ${read(text, currency)}`);
  }
  paths(['HKD'], [[`48${YUAN}套餐`, ['48.00']], [`30${YUAN}一份`, ['30.00']]]);
  paths(['HKD'], ['旦', '朗', '素', '宵節', '氣', '月', '年'].map((w) => [`2026${YUAN}${w}`, []]));
  paths(['CAD'], [['12,95 $ 2 morceaux', ['12.95']], ['P 2,45 $ G 3,05 $', ['2.45', '3.05']], ['Rég. 24,99 $', ['24.99']]]);
});

test('§7-8 試験の穴', () => {
  paths(['CAD'], [['15,00 $ / 11,00 USD', []], ['Combo 2 $9', ['9.00']], ['Table 4 $125', ['125.00']]]);
  paths(['SGD'], [['$5.50.', ['5.50']]]);
});

test('読める値札を下げない（量・語・見出し・次の数の前の印）', () => {
  for (const currency of ['AUD', 'CAD']) deepEqual(read('$4,50 $6', currency), ['4.50', '6.00'], currency);
  paths(['AUD', 'NZD', 'SGD'], [['Coke (can) $3.50', ['3.50']], ['$12.50 50g', ['12.50']]]);
  paths(['AUD'], [['$9.00 8OZ', ['9.00']], ['$12.50 DUO', ['12.50']], ['$5 DC', ['5.00']], ['$12.50 2GO', ['12.50']], ['$12.50*GST incl', ['12.50']]]);
  paths(['CAD'], [['Spécial! 12,50 $', ['12.50']], ['[HOT] 12,50 $', ['12.50']]]);
  confidentOf('HKD', '$48、B餐 $58', ['48.00', '58.00']);
  paths(['IDR'], ['Rp 25.000 COD', 'Rp 25.000 DUO', 'Rp 25.000 DC'].map((t) => [t, ['25000']]));
  paths(['IDR'], ['Rp 15.000 50g', 'Rp 15.000 50 ml', 'Rp 15.000 50 gr', 'Rp 15.000 10 tusuk'].map((t) => [t, ['15000']]));
  paths(['VND'], ['Sale! 45.000đ', '[HOT] 45.000đ', 'Hot] 45.000đ'].map((t) => [t, ['45000']]));
});

test('他国の語が隣にある裸の `$` は、候補に残して確かにしない（6 通貨で同じ規則）', () => {
  const texts = ['$15 americanos', '$15 E.U.', '$15 EUA', '$15 EE.UU.', '$15 E U A', 'US CASH $15', 'u.s. cash $15', '15 $ américains', 'BRU $5.90', "M'SIA $12", 'FIJI $12', `美國 $15`, 'PRECIO ESTADOUNIDENSE $15', 'U S $20'];
  for (const currency of DOLLAR) {
    for (const text of texts) {
      paths([currency], [[text, []]]);
      equal(read(text, currency).length, 1, `候補に残す ${currency} ${text}`);
    }
    paths([currency], [['Americano $4.50', ['4.50']], ['2 Americanos $9', ['9.00']], ['Cinco Tacos $5', ['5.00']], ['Bruschetta $14', ['14.00']], ['Bus Pass $10', ['10.00']], ['Indiana Burger $18', ['18.00']]]);
  }
  paths(['AUD', 'NZD', 'SGD', 'HKD', 'MXN'], [['$25 canadienses', []], ['Canadian $25', ['25.00']]]);
  paths(['CAD'], [['Canadian $25', ['25.00']]]);
  paths(['AUD', 'CAD', 'NZD', 'SGD', 'HKD'], [['$15 dollars', ['15.00']]]);
  paths(['MXN'], [['$15 dollars', []], ['CAFE SIN AZUCAR $30', ['30.00']]]);
  paths(['HKD'], [[`大陸價 98${YUAN}`, []]]);
  confidentOf('AUD', 'FIJI $25 AUD $18', ['18.00']);
  // 米ドルの額（14）にコードを渡さない
  for (const [currency, text] of [['CAD', '$12 US $16 CAN $14 US $19 CAN'], ['AUD', '$12 US $18 AUD $14 US $21 AUD']]) {
    equal(confident(text, currency).includes('14.00'), false, text);
  }
  for (const currency of DOLLAR) paths([currency], [['U.S $15', []], ['U.S CASH $15', []], ['E.U $15', []]]);
});

test('他国の語が金額の隣に無い料理・飲み物の名は下げない', () => {
  const rows = {
    AUD: [['Thai Green Curry $18.90', ['18.90']], ['American Burger $15', ['15.00']], ['Japanese Curry $18', ['18.00']]],
    HKD: [['日本和牛 $288', ['288.00']], ['台灣珍珠奶茶 $28', ['28.00']], ['泰國炒河 $68', ['68.00']], [`內地 98${YUAN} 香港 $108`, ['108.00']]],
    CAD: [['Mexican Street Corn $9', ['9.00']], ['Singapore Noodles $16', ['16.00']], ['Café americano $45', ['45.00']]],
    NZD: [['Canadian Bacon $7', ['7.00']], ['Hamburguesa americana $120', ['120.00']], ['Americano $5', ['5.00']]],
    SGD: [['Hawaiian Pizza $18', ['18.00']], ['Mexican $14', ['14.00']], ['Thai Milk Tea $3.50', ['3.50']]],
    MXN: [['Hamburguesa americana $120', ['120.00']], ['Café americano $45', ['45.00']], ['Canadian Bacon $70', ['70.00']]],
  };
  for (const [currency, list] of Object.entries(rows)) paths([currency], list);
});

test('国の語の直後に値段・お金の語が続く形と、通貨の名前', () => {
  paths(['AUD', 'SGD', 'HKD'], [['American price $15', []], ['precio americano $15', []], ['US PRICE: $15', []], ['US Dollar $20', []]]);
  paths(['HKD'], [[`大陸價 98${YUAN}`, []]]);
  for (const currency of DOLLAR) paths([currency], [['15 euros $20', ['20.00']], ['Euro $20', []]]);
  paths(['HKD'], [`大陸售價 98${YUAN}`, '日本定價 $98', '美國售價 $15', '中國零售價 $98', '美國原價 $15'].map((t) => [t, []]));
  paths(DOLLAR, ['US RETAIL $15', 'American retail price $15', 'US MSRP $15', 'US RRP $15'].map((t) => [t, []]));
  paths(['AUD', 'CAD'], [['$15 dollars americanos', []]]);
  paths(['AUD'], [['$15 dollars canadiens', []], ['$15 dollars', ['15.00']], ['$15 americano', []]]);
  for (const currency of ['AUD', 'NZD', 'SGD', 'CAD']) {
    confidentOf(currency, 'Latte $5 Americano $4.50', ['5.00', '4.50']);
    confidentOf(currency, 'Flat White $4.50 Americano $4', ['4.50', '4.00']);
  }
});

test('千の単位の断り書きがある行は確かにしない・`đ/c` は印でない', () => {
  for (const text of ['Harga dalam ribuan Rp 1.350', "IDR 1,350 '000", 'Rp 1.350 (000)', 'Rp 1.350 x1000', 'Rp 1.350 (x 1.000)', 'Rp 1.350 in thousands']) paths(['IDR'], [[text, []]]);
  paths(['VND'], [['Đơn vị: nghìn đồng 1.500đ', []], ['1.500đ (ngàn đồng)', []], ['25.000đ x1000', []]]);
  for (const [text, value] of [['1500 đ/c', '1500?'], ['1500 Đ/C Lê Lợi', '1500?'], ['1500 đ/c: 12 Trần Phú', '1500?'], ['15000đ/c', '15000?']]) deepEqual(read(text, 'VND'), [value], text);
  paths(['VND'], ['25.000đ/kg', '25.000đ/phần', '25.000 đ/ly', '25.000đ/con'].map((t) => [t, ['25000']]));
  paths(['VND'], [['35 ngàn đồng', ['35000']]]);
  paths(['IDR'], [['3 x Rp 15.000', ['15000']]]);
  // §2-D：数の無い千の語（額を言葉で書いた行）も断り書きの印なので、この行は確かにしない
  paths(['VND'], [['125.000đ (một trăm hai mươi lăm nghìn đồng)', []], ['5 x 1.000đ', ['1000']]]);
  paths(['CAD'], [['3 x 1,000 $', ['1000.00']]]);
  paths(['VND'], ['ĐVT: 1.000đ 45.000đ', 'Đơn vị tính: 1.000đ 45.000đ', 'Đơn vị tính: nghìn đồng 45.000đ', 'ĐVT: nghìn đồng 45.000đ', '(x 1.000đ) 25.000đ'].map((t) => [t, []]));
});

test('見本 620 行（2 回目の検品）：正しい額に無い額を、確かな値にしない', () => {
  const second = JSON.parse(fs.readFileSync(new URL('../../design/gx19-review-samples-2-2026-12.json', import.meta.url), 'utf8'));
  const wrong = [];
  let rows = 0;
  for (const [currency, list] of Object.entries(second)) {
    for (const [, text, amounts] of list) {
      rows += 1;
      const lines = text.split('\n');
      const main = confident(L.blankForeignCurrencyLines(text, currency), currency).map(Number);
      const smart = L.buildSmartCameraEntries(
        L.excludeForeignCurrencyLines(lines.map((t, i) => ({ id: `l${i}`, text: t, box: { x: 0.3, y: 0.1 + i * 0.1, width: 0.3, height: 0.05 }, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 })), currency),
        (v) => X.extractConfidentPriceCandidates(v, currency),
        { ...L.DEFAULT_SMART_CAMERA_OPTIONS, maxEntries: 10, currency },
      ).filter((e) => e.kind === 'price').map((e) => e.amount);
      const bad = [...main, ...smart, ...lines.flatMap((l) => tabAmounts(l, currency))].filter((v) => !amounts.some((a) => Math.abs(a - v) < 0.005));
      if (bad.length) wrong.push(`${currency} ${JSON.stringify(text)} → ${bad}`);
    }
  }
  equal(rows, 620);
  deepEqual(wrong, []);
});

// ── §2-C：行ごとの向き（国の名前と略号の見出し） ─────────────────────────
const { rows: labelRows } = await import('../../scripts/gx19-review/labels-combo-rows.mjs');

test('2-C：前向き・後ろ向き・決められない', () => {
  paths(['SGD'], [['USD: $25.00 SGD: $33.00', ['33.00']], ['$25.00 USD $33.00 SGD', ['33.00']]]);
  paths(['CAD'], [['$12 US $16 CAN $14 US $19 CAN', ['16.00', '19.00']], ['Canadian $25.00 American $18.00', ['25.00']], ['25,00 $ CAN 18,00 $ US', ['25.00']]]);
  paths(['AUD'], [['FIJI $25 AUD $18', ['18.00']], ['US $25 AUD: 38', []]]);
  paths(['MXN'], [['Dólares: $20 Pesos: $350', ['350.00']], ['PERÚ $45.90 MÉXICO $250', ['250.00']]]);
  paths(['IDR'], [['USD: 10 IDR: 160.000', ['160000']]]);
  // 決められない（両端にラベル）は、記号の印の額だけ
  paths(['AUD'], [['$18.00 USD AUD $25.00', []], ['USD 25.00 AUD 18.00 NZD', []]]);
  confidentOf('AUD', 'A$18.00 USD AUD A$25.00', ['25.00']);
  // 料理の名（後ろに別の語が続く）はラベルでない
  paths(['AUD'], [['Beef Salad $22 Thai Green Curry $18', ['22.00', '18.00']]]);
  paths(['HKD'], [['和牛 $288 日本清酒 $88', ['288.00', '88.00']]]);
  // `or` は次の品の名でない（国の名前は後ろのラベルのまま）
  paths(['SGD'], [['$18.00 Canada or $25.00 Singapore', ['25.00']]]);
  // 量の数はラベルが隣にあっても額でない
  confidentOf('AUD', 'Size AU 10 US 6 $89.95', []);
});

test('2-C：略号 × 区切り × 値段の語 × 通貨 × 向き（絞った組。全部は scripts/gx19-review/labels-combo.mjs）', () => {
  const options = { foreign: ['USD', 'US', 'U.S.', 'É.-U.', 'CDN', 'AUS', 'N.Z.', 'Singapore', 'H.K.', 'MEX', 'UK', 'FIJI'], seps: [' ', ': ', ' - '], money: ['', 'Price', 'RRP'] };
  const wrong = [];
  let count = 0;
  for (const [currency, text, mine] of labelRows(options)) {
    count += 1;
    const value = mine === null ? null : mine.length > 5 ? mine.replace('.', '') : mine;
    const sure = confident(text, currency);
    if (sure.some((v) => v !== value)) wrong.push(`${currency} ${JSON.stringify(text)} → ${sure}`);
  }
  ok(count > 2000, String(count));
  deepEqual(wrong, []);
});

test('2-C：単位の見出しは画面の全部の行から求め、3 つの経路で確かにしない', () => {
  const notes = [
    'Harga dalam ribuan rupiah', 'Prices in thousands', 'Rp.000', 'Unit: 1,000 VND', '(Unit: 1,000 VND)', 'ĐV: 1.000đ', 'Đơn vị: 1.000 VNĐ',
    'Giá x 1.000đ', 'x 1.000đ', 'Price in 1,000 VND', 'Giá (1.000đ)', '(1.000đ)', 'Unit: Rp 1.000', '(x Rp 1.000)', 'Harga x Rp 1.000', 'dalam Rp 1.000', 'IDR x 1.000',
  ];
  for (const note of notes) {
    for (const currency of INTEGER) {
      const price = currency === 'IDR' ? 'Rp 35.000' : '35.000đ';
      const lines = [note, price];
      equal(U.screenHasUnitNote(lines, currency), true, `${currency} ${note}`);
      deepEqual(confident(lines.join('\n'), currency), [], `main ${currency} ${note}`);
      deepEqual(X.extractConfidentPriceCandidates(price, currency, { unitNote: true }), [], `smart ${currency} ${note}`);
      deepEqual(L.extractTranslationPrices(price, currency, (v) => X.extractConfidentPriceCandidates(v, currency, { unitNote: true })), [], `tab ${currency} ${note}`);
    }
  }
  for (const line of ['Kerupuk (Rp 1.000)', '5 x 1.000đ', 'Air mineral 1.000', 'Giá: 1.000đ', 'Box 1.000', 'Bún ngan 45.000đ', '25 000đ', 'Teh 2 x 1.000', '35 nghìn đồng']) equal(U.screenHasUnitNote([line], 'VND'), false, line);
  // §2-D：印で見るので、次の 2 つは普通の値段や宣伝でも断り書きになる
  for (const line of ['Túi (1.000đ)', 'Kami melayani ribuan pelanggan']) equal(U.screenHasUnitNote([line], 'VND'), true, line);
  // 画面の全部が下がらない（普通の値段の行だけの画面）
  for (const [currency, line] of [['IDR', 'Kerupuk (Rp 1.000)'], ['VND', '5 x 1.000đ'], ['IDR', 'Air mineral 1.000'], ['VND', 'Giá: 1.000đ']]) {
    const price = currency === 'IDR' ? 'Rp 35.000' : '35.000đ';
    ok(X.extractConfidentPriceCandidates(`${line}\n${price}`, currency).includes(price.replace(/\D/g, '')), line);
  }
  for (const currency of [...DECIMAL, ...SEVEN]) equal(U.screenHasUnitNote(['Unit: 1,000 VND'], currency), false, currency);
});

test('2-C・§13-10：3 つの画面が、全部の行から求めた証拠（単位の見出しほか）を読み取りへ渡す', () => {
  const screen = (name) => fs.readFileSync(new URL(`../components/live-text/${name}.tsx`, import.meta.url), 'utf8');
  const smart = screen('SmartCameraLayer');
  ok(smart.includes('orderedScreenEvidence(tracked.map((line) => line.text), linesInEvidenceOrder(tracked).map((line) => line.text), currency)'));
  ok(smart.includes('extractConfidentPriceCandidates(text, currency, { ...evidence, firstOnly: true })'));
  const live = screen('LiveTranslationCamera');
  ok(live.includes('orderedScreenEvidence(tracked.map((line) => line.text), linesInEvidenceOrder(tracked).map((line) => line.text), currency)'));
  ok(live.includes('extractConfidentPriceCandidates(value, currency, evidence)'));
  const photo = screen('PhotoTranslationPanel');
  ok(photo.includes('photoScreenEvidence(blocks.map((block) => block.original), lines, currency, orderedLines)'));
  ok(photo.includes('extractConfidentPriceCandidates(value, currency, evidence)'));
});

test('8-1：角・毫・仙・半、1 リットルあたり、大きさの 1 文字、数に接してよい字', () => {
  paths(['HKD'], [[`12${YUAN}5角`, []], [`18${YUAN}80仙`, []], ['$6半', []], [`6${YUAN}半`, []], [`18${YUAN}2件`, ['18.00']], [`18${YUAN}正`, ['18.00']]]);
  paths(['CAD'], [['1,479 $/L', []], ['1,479 $ / litre', []], ['Prix/L 1,479 $', []], ['$1,250 /lb', ['1250.00']]]);
  for (const currency of DOLLAR) paths([currency], [['$4^50', []], [`$4${String.fromCharCode(0xff18)}`, []]]);
  confidentOf('AUD', 'S $4 M $5 L $6', ['4.00', '5.00', '6.00']);
  for (const text of ['S: $4 M: $5', 'S - $4 M - $5']) confidentOf('AUD', text, ['4.00', '5.00']);
  // ラベルだけが頼りの数は、`$` の読み違いの形と、区切りの無い形を確かにしない
  confidentOf('CAD', 'US $17.99 CAN 23.99', ['23.99']);
  for (const text of ['US $17.99 CAN 823.99', 'US $17.99 CAN 523.99', 'US $17.99 CAN 2399']) confidentOf('CAD', text, []);
  // ラベルが後ろに付く書き方でも同じ（変異 GX19-99 の生き残り）
  confidentOf('AUD', '17.99 CAD 23.99 AUS', ['23.99']);
  for (const text of ['17.99 CAD 24 AUS', '17.99 CAD 129 AUS', '17.99 CAD 2399 AUS']) confidentOf('AUD', text, []);
});

test('8-1：印の無い行は量や % があっても残りを候補に出す・自分の書き方・倍の語の翻訳', () => {
  for (const [text, expected] of [['Ayam 1 kg 38.000', '38000?'], ['Coca 330ml 15.000', '15000?'], ['Giảm 20% còn 80.000', '80000?']]) {
    deepEqual(read(text, 'VND'), [expected], text);
  }
  deepEqual(read('Diskon 25.000%', 'IDR'), []);
  deepEqual(read('120港元', 'HKD'), ['120.00']);
  deepEqual(read('港幣120', 'HKD'), ['120.00']);
  deepEqual(read('MEX$250', 'MXN'), ['250.00']);
  for (const currency of DECIMAL) deepEqual(read('Water $2 500ml', currency), ['2.00?'], currency);
  deepEqual(tabAmounts('Kopi Rp 12K', 'IDR'), [12000]);
  deepEqual(tabAmounts('35K VND', 'VND'), [35000]);
});

test('8-1 の 5：スマートカメラは、確かでない 1 つ目を飛ばして後ろの額だけを出さない（外貨の 1 つ目は飛ばす）', () => {
  deepEqual(smartAmounts('$5.90 each, 2 for $10', 'SGD'), []);
  deepEqual(smartAmounts('USD: $25 AUD: $38', 'AUD'), [38]);
  deepEqual(smartAmounts('11.30 Lunch $12', 'AUD'), [12]);
  // 翻訳の画面は変えない
  deepEqual(tabAmounts('$5.90 each, 2 for $10', 'SGD'), [10]);
});

test('2-C：額が 2 つで、間に語が無く、外側だけにラベルがある行は、それぞれのラベルで決める', () => {
  paths(['VND'], [['USD 5 / 120.000 VND', ['120000']], ['305.000 VND / USD 12', []], ['VND 120.000 / 5 USD', ['120000']]]);
  paths(['AUD'], [['USA $18.00 / $25.00 AUS', ['25.00']], ['AUS $25.00 - $18.00 USA', ['25.00']], ['USA $18.00 Wagyu $25.00 AUS', []], ['AUS $25.00 / $30.00 / $18.00 USA', []]]);
});

test('8-5：國內の定価・簡体の値段の語・mil の付いた額は確かにしない', () => {
  paths(['HKD'], [[`國內價98${YUAN}`, []], [`國內 98${YUAN}`, []], [`國內售價98${YUAN}`, []], [`定价 58.00${YUAN}`, []],
    [`售價 58${YUAN}`, ['58.00']], [`內地 98${YUAN} 香港 $108`, ['108.00']]]);
  paths(['MXN'], [['mil 200 pesos', []], ['Mil 500 pesos', []], ['200 pesos', ['200.00']], ['Combo Emil $200', ['200.00']]]);
});

test('§9：HKD の旅行は値札の読み取りの対象外（GX-19 の前と同じ）', () => {
  equal(E.ocrPriceReadingEnabled('HKD'), false);
  deepEqual(E.extractPriceReadings('HK$120', 'HKD'), []);
  deepEqual(S.readSpecPrices('HK$120', 'HKD').map((r) => r.value), ['120.00']);
  equal(S.isSpecCurrency('HKD'), false);
  // 品名の掃除も、通貨を渡さない時と同じ（印の表を使わない）
  equal(L.stripPriceTokens('Milk Tea 23HKD', 'HKD'), L.stripPriceTokens('Milk Tea 23HKD'));
  deepEqual(E.extractMemoLines('HK$120', 'HKD'), E.extractMemoLines('HK$120'));
});

test('§9-1 A：飛ばした数の後ろのコードは、次の数の印にしない', () => {
  for (const text of ['Combo 2 150 MXN 2 bebidas', '15 mil MXN 4 noches', '15 mil MXN 4', '2 150 MXN 2']) confidentOf('MXN', text, []);
});

test('§9-1 B：前向きの行で、前の数に続くコードの後ろの数は確かにしない', () => {
  for (const [currency, text, count] of [['MXN', 'Desayuno Americano $145 MXN 2 huevos', '2.00'], ['VND', 'Tour Thailand 6.990.000 VND 2026', '2026']]) {
    ok(!confident(text, currency).includes(count), text);
  }
  confidentOf('SGD', 'Duty Free USD 45 SGD 61', ['61.00']);
  ok(!confident('Combo 45.000đ VND 2026', 'VND').includes('2026'));
});

test('§9-1 C：文の終わりのコードと次の文の整数がつながった形', () => {
  confidentOf('AUD', 'All prices are in AUD 15 minute sessions', []);
  confidentOf('MXN', 'Precios en pesos MXN 15 minutos de espera', []);
  confidentOf('IDR', 'Harga dalam Rp 2026 menu', []);
  confidentOf('AUD', 'Surf Lesson AUD 75', ['75.00']);
  confidentOf('AUD', 'Prices in AUD Surf Lesson $75', ['75.00']);
  confidentOf('AUD', 'AUD 15 per person', ['15.00']);
  // 品の名の後ろのコードは見出しでない
  confidentOf('AUD', 'Surf Lesson AUD 75 per person', ['75.00']);
  // §2-D：後ろに語が続く 45 は確かにしない
  confidentOf('AUD', 'Adult Ticket AUD 45 Child AUD 25', ['25.00']);
  // §2-D の代償：後ろに語が続く
  confidentOf('MXN', 'Precio final MXN 300 Incluye desayuno', []);
  // 外貨の記号の後ろのコードは、後ろの数の物
  // §2-D の代償：コードより前にほかの数がある
  confidentOf('SGD', '45.000đ SGD 3', []);
  // 単位の見出しの形は IDR・VND だけ。住所の 1000 は見出しでない
  confidentOf('AUD', 'Rice Unit 1000 g $4.50', ['4.50']);
  confidentOf('AUD', 'Rice Unit 1,000 g $4.50', ['4.50']);
  equal(U.screenHasUnitNote(['Unit 1000, 5 Nguyễn Huệ'], 'VND'), false);
});

test('§9-1 単位の見出し：画面の見出しと行の断り書きは同じ表', () => {
  for (const [currency, heading, price] of [
    ['VND', 'BẢNG GIÁ (1000đ)', '35.000đ'], ['VND', 'ĐVT: 1000đ', '35.000đ'], ['VND', 'Giá (nghìn đồng)', '35.000đ'],
    ['VND', "Unit: '000 VND", '35.000đ'], ['IDR', 'Prices in thousand rupiah', 'Rp 25.000'], ['IDR', 'All in thousand rupiah', 'Rp 25.000'],
  ]) {
    ok(U.screenHasUnitNote([heading], currency), heading);
    confidentOf(currency, `${heading} ${price}`, []);
    confidentOf(currency, `${heading}\n${price}`, []);
  }
});

test('試験の穴：確かにしない形', () => {
  for (const [currency, text] of [['CAD', '1,479 $ le litre'], ['AUD', 'TW $120'], ['AUD', 'US dollars accepted $20'], ['IDR', 'Rp 1.250 50']]) {
    confidentOf(currency, text, []);
  }
});

test('§2-D：英字のコードだけが頼りの整数は、前に数が無く、後ろが値段の終わり方の時だけ確か', () => {
  // [通貨, 行, 確かにしてはいけない整数]
  for (const [currency, text, count] of [
    ['MXN', '$145 MXN 2 huevos', '2.00'], ['AUD', '$2K AUD 5 nights', '5.00'], ['CAD', '$899* CAD 7 nights', '7.00'],
    ['VND', '6,99 triệu VND 2026', '2026'], ['VND', '2 triệu 500 VND 2026', '2026'], ['CAD', 'Prices in CAD 2 night minimum', '2.00'],
    ['AUD', 'All prices AUD 15 minute', '15.00'], ['AUD', 'AUD 5 nights', '5.00'], ['AUD', 'AUD 2 kg bag', '2.00'], ['CAD', 'CAD 2-night minimum', '2.00'],
  ]) {
    ok(!confident(text, currency).includes(count), text);
  }
  confidentOf('AUD', 'Room 5 165 AUD 2 nights', []);
  // 国の形容詞・`24/7` は値段の終わりでない
  confidentOf('AUD', 'Prices in AUD 2 Thai massages', []);
  confidentOf('MXN', 'All prices MXN 2 American pancakes', []);
  confidentOf('AUD', 'Prices in AUD 24/7 reception', []);
  // 単位の見出し：単位の語の後ろの通貨の印は省ける・電話番号の 000 は印でない
  for (const line of ['Giá (1000)', "Harga '000", 'ĐVT: 1.000', 'ĐVT: ngan dong', 'Harga (Rp 1.000)', '(Rp 1.000)', 'Satuan Rp 1.000']) ok(U.screenHasUnitNote([line], 'VND'), line);
  for (const line of ['No. 000-123', 'Telp 0812-000-123', 'Call 1-500-000', 'Unit 1000, 5 Nguyễn Huệ']) equal(U.screenHasUnitNote([line], 'VND'), false, line);
  // 別のラベルは値段の終わり・単位の見出しの形は AUD に当てない
  confidentOf('AUD', 'AUD 45 USD 30', ['45.00']);
  confidentOf('AUD', 'Thousand Island Burger $14.50', ['14.50']);
  confidentOf('AUD', 'Prices in AUD 15 each', ['15.00']);
  for (const text of ['AUD 15', 'AUD 15 + GST', 'AUD 15 - adults', 'AUD 15/night', 'AUD 15 per night', 'AUD 15 pp']) confidentOf('AUD', text, ['15.00']);
  confidentOf('SGD', 'USD 45 SGD 61', ['61.00']);
  confidentOf('AUD', 'USD:25 AUD:38', ['38.00']);
  ok(U.screenHasUnitNote(['(dalam ribu) Rp 1.250'], 'IDR'));
});

test('§9：HKD のメモの値札の行は残る（門が閉じている）', () => {
  for (const line of ['HKD 120', '港幣 120']) deepEqual(E.extractMemoLines(`${line}\nDim Sum`, 'HKD'), E.extractMemoLines(`${line}\nDim Sum`), line);
});

test('2-D：単位の見出しは、画面のどの行に在っても当たる（1 行目だけを見ない）', () => {
  for (const [lines, currency] of [[['Phở bò 45', 'Bún chả 50', '(x 1.000đ)'], 'VND'], [['Kopi 15', 'Harga dalam ribuan rupiah'], 'IDR']]) {
    equal(U.screenHasUnitNote(lines, currency), true, currency);
    equal(U.screenHasUnitNote(lines.slice(0, -1), currency), false, currency);
  }
});
