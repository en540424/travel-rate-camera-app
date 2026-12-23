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
const X = await import('./extract-prices.ts');
const S = await import('./price-reading-spec.ts');
const C = await import('../constants/currencies.ts');
const L = await import('../lib/live-text-core.ts');
const P = await import('../lib/translation-plan-core.ts');

const DECIMAL = ['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN'];
const INTEGER = ['IDR', 'VND'];
const ADDED = [...DECIMAL, ...INTEGER];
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

test('小数の形：印の無い数字は USD と同じ（小数 2 桁だけ・9,999.99 まで・% と容量の前は除く・確か）', () => {
  table(DECIMAL, [
    ['12.50', ['12.50']], ['Coffee 4.99', ['4.99']], ['1,250.00', ['1250.00']], ['12,000.00', []],
    ['12', []], ['12.5', []], ['12,50', []], ['1234.56', []], ['Tax 4.99%', []], ['Water 1.50 L', []], ['1.50ml', []],
    ['M 10.50 L 12.50', ['10.50', '12.50']], ['12.50X', []], ['A12.50', []], ['1.250.00', ['1250.00?']],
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
  for (const text of ['25.000₫', '25.000 ₫', '₫25.000', '25.000đ', '25.000 Đ', 'đ 25.000', '25.000 VND', '25.000vnd', '25.000 VNĐ', 'VND25.000', '25.000 đồng', '25.000 đồng'.normalize('NFD'), 'Bàn 12 25.000₫']) {
    deepEqual(read(text, 'VND'), ['25000'], text);
  }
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

test('空白の区切りを持たない通貨：印の付いた並びはどの部分も値にしない。印の無い番号＋価格は USD と同じ', () => {
  table(['AUD', 'NZD', 'SGD', 'HKD', 'MXN'], [['$1 250.00', []], ['1 250,00 $', []], ['$ 1 250', []], ['Room 101 250.00', ['250.00']]]);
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
    ['$2K', []], ['$1.5M', []], ['$500ml', []], ['$ 12. 50', []], ['$4 ,99', []], ['$4.\n99', []],
    ['$5%', []], ['$12ea', ['12.00?']], ['$24/10/2026', []], ['$03-1234-5678', []], ['10:30', []],
  ]);
  table(INTEGER, [
    ['Rp 25K5', []], ['Rp 2tr5', []], ['₫2tr5', []], ['2tr5', []], ['2 tr 500', []], ['Rp 1.250k', []], ['1.250k', []], ['Rp 25.000K', []],
    ['₫1500g', []], ['25kg', []], ['25 kg', []], ['25km', []], ['25X', []], ['Rp 250. 000', []], ['Rp 250.\n000', []], ['Rp 25X', []],
    ['1.500 ml', []], ['Bayam 500 g 25.000', []],
  ]);
});

test('印の無い整数を読まない行・区切りの無い整数', () => {
  table(INTEGER, [
    ['25000', []], ['24.10.2026', []], ['10:30', []], ['telp 081234567', []], ['0812-3456-7890', []], ['Diskon 50% 25.000', []],
    ['www.toko.co.id 25.000', []], ['IMG_1234 25.000', []], ['SKU 12 25.000', []], ['version 1.250', []], ['12345678 25.000', []],
    ['25.000', ['25000?']], ['1.250.000', ['1250000?']], ['2 x 25.000', ['25000?']], ['500', []], ['Rp\n25.000', ['25000?']],
  ]);
});

test('性質：普通の書式で書いた額から、元の額と違う確かな値が出ない', () => {
  let seed = 1919;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const pick = (a) => a[rnd(a.length)];
  const group = (n, sep) => String(n).replace(/\B(?=(\d{3})+$)/g, sep);
  const noise = ['', 'Coffee', 'Nasi Goreng', 'Phở bò', 'Table 12', 'No. 5', '2 pcs', '500ml', '250 g', '2026.10.24', '10:30', 'Set A', '1.5 L', 'x2', 'SKU 4821'];
  const marks = {
    AUD: [['A$', 'AU$', '$', 'AUD '], ['', ' AUD', '$']], CAD: [['CA$', 'C$', '$', 'CAD '], ['', ' CAD', ' $']],
    NZD: [['NZ$', '$', 'NZD '], ['', ' NZD']], SGD: [['S$', '$', 'SGD '], ['', ' SGD']], HKD: [['HK$', '$', 'HKD '], ['', ' HKD', YUAN]],
    MXN: [['MX$', '$', 'MXN '], ['', ' MXN', ' pesos']], IDR: [['Rp', 'Rp ', 'IDR '], ['', ' IDR', ' rupiah', ',-']],
    VND: [['₫', 'đ ', 'VND '], ['', '₫', ' đ', ' VND', ' đồng', 'd']],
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
        // 空白の区切りは CAD の普通の書式だけ（ほかの 5 通貨は USD と同じく、印の無い `42 943.04` の後ろを読む）
        if (currency === 'CAD') forms.push(`${group(whole, ' ')}.${frac}`, `${group(whole, ' ')},${frac}`);
        const text = pick(forms);
        return { value, text };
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
    for (let i = 0; i < 1500; i++) {
      const prices = [priced()];
      if (rnd(3) === 0) prices.push(priced());
      const parts = prices.map((p) => `${pick(noise)}${pick([' ', '\n', '  '])}${p.text}`);
      const text = parts.join(pick([' ', '\n', ' / '])) + pick(['', ` ${pick(noise)}`, `\n${pick(noise)}`]);
      for (const value of confident(text, currency)) {
        ok(prices.some((p) => Math.abs(p.value - Number(value)) < 0.005), `${currency} ${JSON.stringify(text)} → ${value}`);
        seen += 1;
      }
    }
  }
  ok(seen > 5000, String(seen));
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
  const codes = [...C.CURRENCY_CODES.filter((c) => !SEVEN.includes(c) && !ADDED.includes(c)), 'XXX', 'usd', 'aud', '', 'toString', '__proto__', 'constructor'];
  equal(C.CURRENCY_CODES.length - SEVEN.length - ADDED.length, 18);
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
      deepEqual(X.extractMemoLines(`${line}\nNasi Goreng`, currency), ['Nasi Goreng'], `${currency} ${line}`);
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

test('静的：price-reading-spec を import するのは extract-prices だけ・後読みを使わない', () => {
  const importers = walk(srcRoot)
    .filter((p) => /price-reading-spec['"]/.test(fs.readFileSync(p, 'utf8')))
    .map((p) => path.relative(srcRoot, p).split(path.sep).join('/'));
  deepEqual(importers, ['utils/extract-prices.ts']);
  equal(/\(\?<[=!]/.test(fs.readFileSync(path.join(srcRoot, 'utils/price-reading-spec.ts'), 'utf8')), false);
});

test('仕様の表の通貨と門の追加の通貨が一致し、形が通貨の表の小数の桁と合う', () => {
  deepEqual(Object.keys(S.PRICE_READING_SPECS), ADDED);
  deepEqual(X.OCR_PRICE_READING_CURRENCIES.slice(SEVEN.length), ADDED);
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
  (v) => X.extractConfidentPriceCandidates(v, currency),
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
  // `Rp 25K` は翻訳の画面では換算が出ない（行の数字 25 と額 25000 が合わない）
  deepEqual(tabAmounts('Kopi Rp 25K', 'IDR'), []);
  deepEqual(confident('Kopi Rp 25K', 'IDR'), ['25000']);
});

test('スマートカメラの配線：8 通貨は換算の行を出す', () => {
  const screen = { decided: true, translate: false, plan: null, targetLanguage: null, unsupportedTarget: null, target: null };
  for (const code of ADDED) equal(P.resolveSmartCameraWiring(screen, 'show', code).showConversion, true, code);
  equal(P.resolveSmartCameraWiring(screen, 'show', 'TRY').showConversion, false);
});
