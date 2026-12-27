/**
 * GX-19 単位 2（MYR・PHP・INR・ILS・CNY の値札の読み取り）の試験（設計 `design/gx19-price-reading-design-2026-12.md` §13）。
 * 見本は作り物で、実際の写真の OCR の出力ではない。
 *
 * 実行: node --test src/utils/price-reading-unit2.test.mjs
 */
import { deepEqual, equal, ok, doesNotThrow } from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const E = await import('./extract-prices.ts');
const S = await import('./price-reading-spec.ts');
const L = await import('../lib/live-text-core.ts');
const U = await import('./price-unit-note.ts');
const T = await import('./price-reading-strict.ts');
const { ADDED, addedOutputs, BLOCK } = await import('../../scripts/gx19-review/added-outputs.mjs');

const json = (name) => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));

// ── 追加の 7 通貨と HKD は、単位 2 の前と同じ ───────────────────────────
test('追加の 7 通貨と HKD：変更前（5a0266b）の 5 つの出力の要約値と同じ', () => {
  const golden = json('./price-reading-added-golden.json');
  ok(golden.corpus.length >= 6000, String(golden.corpus.length));
  deepEqual(golden.block, BLOCK);
  const got = addedOutputs({ E, S, L, U }, golden.corpus);
  for (const currency of ADDED) deepEqual(got[currency], golden.expected[currency], currency);
});

// ── ここから下は、門を通さない関数で MYR・PHP を読ませる（門は検品の後に開ける） ──
const { L: LL, main, smart, tab, track, same, X } = await import('../../scripts/gx19-review/lib.mjs');
const { photo } = await import('../../scripts/gx19-review/photo.mjs');

const UNIT2 = ['MYR', 'PHP'];
/** 読み取りの結果。確かでない値には `?` */
const read = (text, currency) => S.readSpecPrices(text, currency).map((r) => r.value + (r.uncertain ? '?' : ''));
const sure = (text, currency) => S.readSpecPrices(text, currency).filter((r) => !r.uncertain).map((r) => r.value);
/** [見本, 期待] を 1 行ずつ */
const rows = (currency, list) => {
  for (const [text, expected] of list) deepEqual(read(text, currency), expected, `${currency} ${JSON.stringify(text)}`);
};

test('§13-9：MYR・PHP：固定の 5 つの出力の要約値と同じ（MYR・PHP の門を開けた時に作り直した）', () => {
  const golden = json('./price-reading-unit2-golden.json');
  ok(golden.corpus.length >= 8000, String(golden.corpus.length));
  deepEqual(golden.block, BLOCK);
  const got = addedOutputs({ E, S, L, U }, golden.corpus, UNIT2);
  for (const currency of UNIT2) deepEqual(got[currency], golden.expected[currency], currency);
});

test('単位 3 §9-3 の 3：CNY・INR・ILS：固定の 5 つの出力の要約値と同じ（§13 の 6 つの形の行は除いてある）', () => {
  const golden = json('./price-reading-closed-golden.json');
  ok(golden.corpus.length >= 9000, String(golden.corpus.length));
  deepEqual(golden.block, BLOCK);
  const currencies = ['CNY', 'INR', 'ILS'];
  const got = addedOutputs({ E, S, L, U }, golden.corpus, currencies);
  for (const currency of currencies) deepEqual(got[currency], golden.expected[currency], currency);
});

test('§13-9：条件の表は単位 2 の 5 通貨・単位 3 の 8 通貨・単位 4 の 5 通貨・import するのは 2 つ・後読みを使わない・門は MYR・PHP だけ開いている', () => {
  deepEqual(Object.keys(T.STRICT), ['CNY', 'MYR', 'PHP', 'INR', 'ILS', 'TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'CZK', 'PLN', 'HUF', 'CHF', 'ZAR', 'AED', 'SAR', 'EGP']);
  const src = new URL('../', import.meta.url);
  const importers = fs.readdirSync(src, { recursive: true }).map((p) => String(p).replace(/\\/g, '/'))
    .filter((p) => /\.tsx?$/.test(p) && /price-reading-strict['"]/.test(fs.readFileSync(new URL(p, src), 'utf8')));
  deepEqual(importers.sort(), ['utils/price-reading-spec.ts', 'utils/price-unit-note.ts']);
  equal(/\(\?<[=!]/.test(fs.readFileSync(new URL('./price-reading-strict.ts', import.meta.url), 'utf8')), false);
  for (const currency of ['MYR', 'PHP']) {
    equal(S.isSpecCurrency(currency), true, currency);
    equal(E.ocrPriceReadingEnabled(currency), true, currency);
  }
  for (const currency of ['INR', 'ILS', 'CNY', 'HKD']) {
    equal(S.isSpecCurrency(currency), false, currency);
    equal(E.ocrPriceReadingEnabled(currency), false, currency);
    deepEqual(E.extractPriceReadings('RM12 ₱12', currency), [], currency);
  }
});

test('§13-2：印 × 前後。自分の印は確か・表に無い置き方は出ない・印の無い数は確かにしない', () => {
  for (const [currency, mark] of [['MYR', 'RM'], ['MYR', 'MYR'], ['PHP', '₱'], ['PHP', 'PHP']]) {
    rows(currency, [[`${mark}12`, ['12.00']], [`${mark} 12`, ['12.00']], [`${mark}12.50`, ['12.50']], [`Teh ${mark}1,250.00`, ['1250.00']]]);
  }
  for (const [currency, mark] of [['MYR', 'MYR'], ['MYR', 'ringgit'], ['PHP', 'pesos'], ['PHP', 'peso'], ['PHP', 'piso']]) {
    rows(currency, [[`12 ${mark}`, ['12.00']], [`150 ${mark}`, ['150.00']]]);
  }
  rows('PHP', [['45 PHP', ['45.00']], ['7 PHP', ['7.00?']]]);
  rows('MYR', [['Harga 5RM', []], ['Satay 10 RM', []], ['12.00', ['12.00?']], ['Malaysia 12.00', ['12.00?']]]);
});

test('§13-2：数の形。区切りの無い整数は 3 桁まで確か・小数点は . だけ・上限', () => {
  for (const [currency, mark] of [['MYR', 'RM'], ['PHP', '₱']]) {
    rows(currency, [
      [`${mark}999`, ['999.00']], [`${mark}1200`, ['1200.00?']], [`${mark}12345`, ['12345.00?']], [`${mark}123456`, []],
      [`${mark}1,200`, ['1200.00']], [`${mark} 1,200.00`, ['1200.00']], [`${mark}12.5`, ['12.50']], [`${mark}0.50`, ['0.50']],
      [`${mark}12,50`, ['12.50?']], [`${mark}1.250,00`, ['1250.00?']], [`${mark}12.000`, ['12000.00?']], [`${mark}0`, []],
    ]);
  }
  rows('PHP', [['PHP 7', ['7.00?']], ['PHP 8.2', ['8.20?']], ['PHP 8.20', ['8.20']], ['PHP 12', ['12.00']], ['₱7', ['7.00']]]);
});

test('§13-2：右に来てよい物は確か・それ以外は候補だけ', () => {
  for (const [currency, mark, words] of [['MYR', 'RM', ['sahaja', 'seorang', 'sekilo', 'sebiji']], ['PHP', '₱', ['lang', 'lamang', 'kada isa']]]) {
    const value = ['12.00'];
    for (const after of ['', ', nett', ' (kecil)', ' [L]', '*', ' | x', '++', ' =', ' -', '/-', '-', '/kg', '/100g', '/pax', ' / head',
      ' each', ' ea', ' only', ' nett', ' per pax', ' up', ' off', ' plus', ' pc', ...words.map((w) => ` ${w}`),
      ` - ${mark}15`, `-${mark}15`, ` Large ${mark}15`]) {
      ok(sure(`${mark}12${after}`, currency).includes(value[0]), `${currency} ${mark}12${after} ${read(`${mark}12${after}`, currency)}`);
    }
    for (const after of [' Nasi Ayam', ' w/ rice', '/1', ' /2', ' Iakh', ' Room', ' 5']) {
      deepEqual(sure(`${mark}12${after}`, currency), [], `${currency} ${mark}12${after}`);
    }
    // 整数の後ろの量の単位は、単位 1 の条件で候補のまま（`$35 kg` と同じ）。小数 2 桁なら確か
    deepEqual(read(`${mark}12 kg`, currency), ['12.00?']);
    deepEqual(read(`${mark}12.00 kg`, currency), ['12.00']);
    deepEqual(read(`${mark}99!`, currency), ['99.00?']);
    deepEqual(read(`${mark}99.00!`, currency), ['99.00']);
  }
  rows('PHP', [['1pc ₱82 2pc ₱150', ['82.00?', '150.00']], ['Half ₱180 Full ₱320', ['180.00', '320.00']], ['₱85 - ₱120', ['85.00', '120.00']]]);
  rows('MYR', [['Was RM59.90 Now RM39.90', ['59.90', '39.90']]]);
  // 後ろの印の次の額。印の無い後ろの側が横線で接する形は、前の額も確かにしない
  rows('PHP', [['12 pesos Large 15 pesos', ['12.00', '15.00']], ['₱85-120', ['85.00?']]]);
});

test('§13-2：倍の語の続く数と、小さい単位が続く形の前の数は、候補にも出さない', () => {
  for (const word of ['juta', 'jt', 'ribu', 'rb', 'ratus', 'puluh', 'bilion', 'trilion', 'mil', 'M']) {
    for (const text of [`RM1.25 ${word}`, `RM 2 ${word} 500`, `5 MYR ${word}`]) deepEqual(read(text, 'MYR'), [], text);
  }
  for (const word of ['libo', 'libong', 'daan', 'daang', 'milyon', 'bilyon', 'Mn', 'mil', 'thou']) {
    for (const text of [`₱5 ${word}`, `₱1.25 ${word}`, `5 pesos ${word}`]) deepEqual(read(text, 'PHP'), [], text);
  }
  for (const text of ['RM1 50 sen', 'RM1.20 and 50 sen', '50 sen', 'Bas RM2 + 20 sen']) deepEqual(read(text, 'MYR'), [], text);
  for (const text of ['₱5 and 50 centavos', '₱5 50 sentimos', '50 centavos', '₱5 1 centavo']) deepEqual(read(text, 'PHP'), [], text);
  // 次の行の小さい単位は、前の行に掛けない
  rows('MYR', [['Ais RM2.80\nBungkus + 20 sen', ['2.80']], ['RM1.20 sebiji', ['1.20']]]);
  // 大きさの 1 文字は倍の語でない
  rows('MYR', [['S RM8 M RM10 L RM12', ['8.00', '10.00', '12.00']], ['RM8 M: RM10', ['8.00', '10.00']]]);
  rows('PHP', [['M ₱180 L ₱200', ['180.00', '200.00']]]);
});

test('§13-3：RM の案 C。番号の見出しの語の後ろの 3 桁までの整数だけ確かにしない', () => {
  for (const word of ['Room', 'Bilik', 'Meeting', 'Exam', 'Aras', 'Level', 'Tingkat', 'Model', 'No', 'Siri', 'Kod', 'Code']) {
    for (const text of [`${word} RM 12`, `${word}. RM125`, `${word}: RM 12`]) deepEqual(sure(text, 'MYR'), [], text);
    deepEqual(sure(`${word} RM12.50`, 'MYR'), ['12.50'], word);
  }
  // 先に決めた残る動き（13-10）と、下げない語
  for (const text of ['RM 101', 'RM 3 / RM 4', 'Redmi RM10', 'Corsair RM750', '1 unit RM50', 'Per item RM2', 'Item RM5', 'Lot RM8', 'Part RM9']) {
    ok(sure(text, 'MYR').length > 0, text);
  }
});

test('§8-1 の 5：自分の印は外貨の印でないので、確かでない 1 つ目を飛ばして後ろの額だけを出さない', () => {
  for (const [currency, text] of [['MYR', 'RM1200, RM5'], ['PHP', '₱1200, ₱5']]) {
    deepEqual(S.readSpecPrices(text, currency, { firstOnly: true }).filter((r) => !r.uncertain), [], text);
    deepEqual(sure(text, currency), ['5.00'], text);
  }
});

test('§13-3：弱い印（P・Rm）はいつも確かでない。P の 1 桁は候補にも出さない', () => {
  rows('PHP', [['P150', ['150.00?']], ['P12', ['12.00?']], ['P12.50', ['12.50?']], ['P5', []], ['P 5', []], ['P1,800', ['1800.00?']], ['P1.80', ['1.80?']], ['P1 Parking  P2 Parking', []], ['P50 PHP', ['50.00']]]);
  rows('MYR', [['Rm 25.00', ['25.00?']], ['Rm 2', ['2.00?']], ['RM 25 only', ['25.00']], ['3 for RM10', ['10.00']]]);
});

test('§13-3 の総当たり：よその名前・コードが在れば、pesos の額は確かにしない。₱ の額は下げない', () => {
  const screenWide = ['MXN', 'COP', 'ARS', 'CLP', 'CUP', 'DOP', 'UYU', 'Mexican', 'mexicana', 'Colombian', 'colombiano', 'Argentine', 'Argentinian', 'argentino', 'Chilean', 'Cuban', 'Dominican', 'Uruguayan', 'uruguayo'];
  const lineOnly = ['Mexico', 'México', 'Colombia', 'Argentina', 'Cuba', 'Uruguay', 'República Dominicana'];
  let n = 0;
  for (const word of ['pesos', 'peso', 'piso']) {
    for (const name of [...screenWide, ...lineOnly]) {
      const sameLine = [`150 ${word} ${name}`, `${name} 150 ${word}`, `150 ${word} (${name})`];
      const otherLine = screenWide.includes(name) ? [`150 ${word}\n${name}`, `${name}\n150 ${word}`, `${name} 20\n150 ${word}`] : [];
      for (const text of [...sameLine, ...otherLine]) {
        n += 1;
        ok(!sure(text, 'PHP').includes('150.00'), `${text} ${read(text, 'PHP')}`);
      }
      deepEqual(sure(`₱150\n${name}`, 'PHP'), ['150.00'], name);
    }
    deepEqual(sure(`150 ${word} (PHP 40)`, 'PHP'), [], word);
    // 同じ行に他の通貨の記号が在れば、分け合う印の額は確かにしない（§2-A の 2）
    ok(!sure(`$3 / 150 ${word}`, 'PHP').includes('150.00'), word);
    // 地名は画面全体の証拠にしない
    ok(sure(`150 ${word}\nMexico City`, 'PHP').includes('150.00'), word);
  }
  ok(n > 300, String(n));
});

test('§13-5：記号を別の字に読んだ形は、確かにしない', () => {
  for (const mark of ['P', 'F', 'R', 'B', 'D', '8', '€', '¥', '₽']) {
    for (const digits of ['150', '45.00', '1,250.00']) deepEqual(sure(`${mark}${digits}`, 'PHP'), [], `${mark}${digits}`);
  }
  for (const mark of ['RN', 'PM', 'M', 'R M', 'R', 'BM', 'KM']) {
    for (const digits of ['12.90', '6', '1,250.00']) deepEqual(sure(`${mark}${digits}`, 'MYR'), [], `${mark}${digits}`);
  }
});

test('§13-5：小数が別の行に分かれた画面の整数は確かにしない', () => {
  rows('PHP', [['₱199\n75', ['199.00?']], ['₱199.00\n75', ['199.00']], ['₱199\n1234', ['199.00']], ['75\n199 pesos', ['199.00?']], ['5\n199 pesos', ['199.00?']]]);
  rows('MYR', [['RM5\n90', ['5.00?']], ['RM5.50\n90', ['5.50']], ['90\n5 ringgit', ['5.00?']]]);
  // 1 行ずつ読む経路も、画面の全部の行から求めた証拠を受け取る
  for (const [currency, lines] of [['PHP', ['₱199', '75']], ['MYR', ['RM5', '90']]]) {
    deepEqual(smart(lines.map((t, i) => track(t, i)), currency).filter((e) => e.kind === 'price'), [], currency);
    ok(U.screenEvidence(lines, currency).splitCents, currency);
  }
});

test('§13-2：単位の見出し（MYR・PHP）。画面のどこに在っても確かにしない', () => {
  for (const [currency, heading, price] of [
    ['MYR', "RM'000", 'RM12'], ['MYR', 'RM juta', 'RM12'], ['MYR', 'dalam ribuan', 'RM12'], ['MYR', 'in thousands', 'RM12'],
    ['PHP', "₱'000", '₱12'], ['PHP', 'in thousands', '₱12'], ['PHP', 'PHP in millions', '₱12'], ['PHP', 'Amounts in pesos thousands', '₱12'],
  ]) {
    ok(U.screenHasUnitNote([heading], currency), heading);
    for (const text of [`${heading}\n${price}`, `${price}\n${heading}`, `${price} ${heading}`]) deepEqual(sure(text, currency), [], `${currency} ${text}`);
  }
  for (const [currency, line] of [['MYR', 'RM Milo 2.50'], ['PHP', 'Join thousands of fans'], ['MYR', 'Join thousands of fans']]) {
    equal(U.screenHasUnitNote([line], currency), false, line);
  }
  equal(U.screenHasUnitNote(["RM'000"], 'PHP'), false);
});

test('§13-10：よその通貨の行は、スマートカメラでは隠れる前に証拠になる', () => {
  const lines = ['150 pesos', 'MXN 20'].map((t, i) => track(t, i));
  equal(LL.excludeForeignCurrencyLines(lines, 'PHP').length, 1);
  deepEqual(smart(lines, 'PHP').filter((e) => e.kind === 'price'), []);
  deepEqual(smart([track('150 pesos')], 'PHP').map((e) => e.amount), [150]);
  // 14 通貨には、後ろの 2 つの証拠はいつも立たない
  for (const currency of [...ADDED, 'USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY']) {
    const e = U.screenEvidence(['MXN 20', '75', 'Mexican'], currency);
    deepEqual([e.rival, e.splitCents, e.splitWhole], [false, false, false], currency);
  }
});

test('でたらめな英数字（種は固定）：自分の印の無い行は、何も確かにしない', () => {
  let seed = 20261224;
  const next = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const chars = 'ABCDEFGHIJKLNOQSTUVWXYZabcdefghijklnoqstuvwxyz0123456789012345678901234567890123456789     .,-/:*';
  for (let i = 0; i < 6000; i += 1) {
    const text = Array.from({ length: 4 + next(24) }, () => chars[next(chars.length)]).join('');
    for (const currency of UNIT2) deepEqual(sure(text, currency), [], `${currency} ${JSON.stringify(text)}`);
  }
});

test('§13-2：メモの値札の行と品名の掃除の飾り（印の付いた数の後ろだけ）', () => {
  for (const [currency, line] of [['MYR', 'RM68++'], ['MYR', 'RM50/-'], ['MYR', 'RM5 only'], ['PHP', '₱99 only'], ['PHP', '150 pesos only'], ['PHP', 'P385']]) {
    equal(S.isSpecPriceOnlyLine(line, currency), true, line);
  }
  for (const [currency, line, name] of [
    ['MYR', 'Nasi Ayam RM8++', 'Nasi Ayam 8'], ['MYR', 'Teh RM2 only', 'Teh 2'], ['MYR', 'Roti only', 'Roti only'],
    ['PHP', 'Lechon PHP 1,500 only', 'Lechon 1,500'], ['PHP', 'Step 2 only', 'Step 2 only'], ['PHP', 'Halo-Halo ₱120', 'Halo-Halo 120'],
  ]) {
    equal(S.stripSpecPriceMarks(line, currency), name, line);
  }
  // 品名に単位の残りを残さない（品名を作る前の掃除は、門を開けた時に `stripPriceTokens` から呼ばれる）
  for (const [currency, line, name] of [
    ['MYR', 'Buffet Lunch RM55/pax', 'Buffet Lunch 55'], ['MYR', 'Manggis RM12/kg', 'Manggis 12'], ['MYR', 'Minyak RM0.69/100g', 'Minyak 0.69'],
    ['PHP', 'Mangga P120/kilo', 'Mangga 120'], ['PHP', 'Buffet P699/head', 'Buffet 699'], ['PHP', 'Banana Cue P20 only', 'Banana Cue 20'],
  ]) {
    equal(S.stripSpecPriceMarks(line, currency), name, line);
  }
});

// ── INR（§13-2・§13-3・§13-5）───────────────────────────────────
test('INR：2 桁ずつの区切り・6 桁まで・`/-`・コンマ＋2 桁は候補にも出さない・規格の名', () => {
  rows('INR', [
    ['₹1,25,000', ['125000.00']], ['Rs. 1,35,000', ['135000.00']], ['₹12,50,000.00', ['1250000.00']], ['₹2,499.00', ['2499.00']],
    ['₹123456', ['123456.00']], ['₹1234567', []], ['₹1,25', []], ['₹1,25 000', []], ['₹12,50 000', []],
    ['₹250/-', ['250.00']], ['₹ 250 /=', ['250.00']], ['Rs 15/- only', ['15.00']], ['₹2501-', ['2501.00?']], ['₹250/1', ['250.00?']],
    ['₹85-₹120', ['85.00', '120.00']], ['₹85-120', ['85.00?']], ['Half ₹180 Full ₹320', ['180.00', '320.00']], ['M ₹180 L ₹200', ['180.00', '200.00']],
    ['₹80 onwards', ['80.00']], ['₹180 Masala Dosa', ['180.00?']], ['INR 7', ['7.00']], ['7250', []], ['7250 INR', ['7250.00']],
    ['₹250/- Masala Dosa', ['250.00?']], ['₹250/- lakh', []],
    ['RS 232', ['232.00?']], ['RS 422', ['422.00?']], ['RS 485', ['485.00?']], ['Rs 232', ['232.00']],
  ]);
});

test('INR：倍の語・小さい単位・単位の見出し', () => {
  for (const word of ['lakh', 'lakhs', 'lac', 'lacs', 'lkh', 'cr', 'crs', 'Cr.', 'crore', 'crores', 'hazar', 'arab', 'Mn', 'thousand', 'L', 'L*', 'L+', 'L onwards']) {
    for (const text of [`₹1.8 ${word}`, `Rs 2 ${word}`]) deepEqual(read(text, 'INR'), [], text);
  }
  for (const text of ['₹5 and 50 paise', '₹5 50 paise', '₹5 50 paisa', '50 paise', '50 paisa']) deepEqual(read(text, 'INR'), [], text);
  // 読めない字の倍の語と読み崩れは、右が閉じていないので確かにしない
  for (const text of ['₹1.5 लाख', '₹2 Iakh']) deepEqual(sure(text, 'INR'), [], text);
  for (const heading of ['₹ in lakhs', 'Rs. in Crores', 'in thousands']) deepEqual(sure(`${heading}\n₹25`, 'INR'), [], heading);
});

test('INR：§13-3 の総当たり。よその名前・コードが在れば Rs の額は確かにしない。₹ は下げない', () => {
  const screenWide = ['PKR', 'LKR', 'NPR', 'MUR', 'SCR', 'MVR', 'NRs', 'SLRs', 'SL Rs', 'Pak Rs', 'Nepali Rs', 'Pakistani rupees', 'Sri Lankan price', 'Mauritius currency', 'Seychelles rupees', 'Maldives price', 'NC'];
  const lineOnly = ['Nepal', 'Nepali', 'Pakistan', 'Sri Lanka', 'Mauritius', 'Seychelles', 'Maldives'];
  for (const mark of ['Rs', 'Rs.', '₨']) {
    for (const name of screenWide) {
      for (const text of [`${name} 450\n${mark} 450`, `${mark} 450\n${name} 20`]) ok(!sure(text, 'INR').includes('450.00'), `${text} ${read(text, 'INR')}`);
      deepEqual(sure(`₹450\n${name} 20`, 'INR').includes('450.00'), true, name);
    }
    for (const name of lineOnly) {
      ok(!sure(`${name} ${mark} 450`, 'INR').includes('450.00'), name);
      ok(sure(`${name} Thali\n${mark} 450`, 'INR').includes('450.00'), `別の行の国名 ${name}`);
    }
    ok(!sure(`${mark} 450 (INR 280)`, 'INR').includes('450.00'), mark);
    ok(sure(`${mark} 450`, 'INR').includes('450.00'), mark);
  }
});

// ── ILS（§13-4）──────────────────────────────────────────────
test('ILS：両側の印・並びの向き・右の品名', () => {
  for (const mark of ['₪', 'ILS', 'NIS', 'ש"ח', 'ש״ח', 'שח']) {
    for (const text of [`${mark}45`, `${mark} 45`, `45${mark}`, `45 ${mark}`]) deepEqual(sure(text, 'ILS'), ['45.00'], text);
  }
  rows('ILS', [
    ['₪25 ₪30', ['25.00', '30.00']], ['25₪ 30₪', ['25.00?', '30.00']], ['25 ₪ 30', ['25.00?']], ['100 ₪ 4.90', ['100.00?', '4.90?']],
    ['90 ₪45', ['45.00?']], ['₪ 4.90 100', ['4.90?']], ['₪ 12 קפה 15 ₪', ['12.00?', '15.00?']], ['₪12 קפה', ['12.00']], ['₪ 18 סלט ירקות', ['18.00']],
    ['₪37 / USD 10', ['37.00']], ['₪37 USD 10', ['37.00?']], ['₪1,250.00', ['1250.00']], ['4590 ₪', ['4590.00?']], ['₪45\n90', ['45.00?']], ['₪45\n.90', ['45.00?']],
    ['₪12,50', ['12.50?']], ['450', []], ['n45', []], ['D45.90', []],
    // 語の中の `שח` は印でない
    ['10 שחור', []], ['משח 12', []],
    // 残る形（§13-10）：数字を含まない字に崩れた倍の語
    ['₪ 2 qN', ['2.00']],
  ]);
  for (const text of ['₪2.5 מיליון', '₪2 אלף', '₪2 אלפים', '₪2 אלפי', '₪3 מיליארד', '2 אלף ₪', '₪5 and 50 agorot', '₪5 50 אגורות']) {
    deepEqual(read(text, 'ILS'), [], text);
  }
  // 記号の印：量の単位が続く数は候補に残る・外貨のラベルの並ぶ行でも自分の数の物
  rows('ILS', [['₪35 kg', ['35.00?']], ['₪37 / USD 10 / EUR 9', ['37.00']]]);
  for (const heading of ['אלפי ₪', 'NIS thousands', 'ILS in millions', 'in thousands']) deepEqual(sure(`${heading}\n₪45`, 'ILS'), [], heading);
});

test('ILS：倍の語は額の左に在っても右に在っても、候補にも出さない', () => {
  for (const word of ['אלף', 'אלפים', 'אלפי', 'מיליון', 'מיליארד']) {
    for (const text of [`${word} 2 ₪`, `${word} 2₪`, `${word} ₪2`, `${word} ₪ 2.50`, `קפה ${word} 3 ₪`, `2 ${word} ₪`, `₪2 ${word}`]) {
      deepEqual(read(text, 'ILS'), [], text);
    }
    // 別の語の一部・間に数字や別の額が在る時は当てない
    deepEqual(read(`ה${word} 2 ₪`, 'ILS'), ['2.00'], word);
    ok(read(`${word} 5 ₪2`, 'ILS').includes('2.00?') || read(`${word} 5 ₪2`, 'ILS').includes('2.00'), word);
    // `אלפי ₪` は単位の見出しでもあるので、候補に残ればよい
    ok(read(`${word} ₪5 קפה ₪2`, 'ILS').some((v) => v.startsWith('2.00')), word);
  }
});

// ── CNY（§13-2・§13-3）─────────────────────────────────────────
test('CNY：印の段・漢字の右側・倍の語・小さい単位', () => {
  rows('CNY', [
    ['¥46', ['46.00']], ['￥28.00', ['28.00']], ['46元', ['46.00']], ['CN¥45', ['45.00']], ['CNY 45', ['45.00']], ['45 RMB', ['45.00']], ['人民币380', ['380.00']],
    ['25块钱', ['25.00']], ['25块', ['25.00?']], ['4块鸡块', ['4.00?']], ['5块蛋糕', ['5.00?']], ['3元催化器', ['3.00?']], ['3元桥', ['3.00?']], ['100元素', []],
    ['¥1280', ['1280.00']], ['¥123456', []], ['￥12,50', ['12.50?']], ['¥12\n80', ['12.00?']],
    ['26元/笼', ['26.00']], ['35元/斤', ['35.00']], ['¥128起', ['128.00']], ['38元整', ['38.00']], ['60元/人', ['60.00']], ['30元一份', ['30.00']], ['48元套餐', ['48.00']],
    ['38元人民币', ['38.00']], ['1元钱', ['1.00']], ['小18元 大28元', ['18.00', '28.00']],
  ]);
  for (const word of ['十', '百', '千', '万', '萬', '亿', '多万', 'w', 'W']) deepEqual(read(`¥3${word}`, 'CNY'), [], word);
  for (const text of ['1.2万元', '3元5角', '12块8', '3元半', '5角', '¥3 5毛', '¥3 2分', '10元3斤']) deepEqual(read(text, 'CNY'), [], text);
  rows('CNY', [['¥168 60分钟', ['168.00?']], ['¥35 kg', ['35.00?']], ['RMB 380 / RMB 450', ['380.00', '450.00']]]);
  for (const heading of ['单位：万元', '單位: 千元', '营业额（千元）']) deepEqual(sure(`${heading}\n¥25`, 'CNY'), [], heading);
});

test('CNY：§13-3 の総当たり。よその通貨の証拠が在れば ¥・元 の額は確かにしない。明示の印は下げない', () => {
  const screenWide = ['JPY', 'HKD', 'TWD', 'MOP', 'USD', 'EUR', '$', '€', '£', '₩', '฿', '円', '港币', '港幣', '港元', '台币', '美元', '美金', '日元', '欧元', '英镑', '澳门元', '新加坡元', '马币', '港纸', '令吉', '卢布', '税込', '税抜', '価格', 'コーヒー', 'ください'];
  for (const word of screenWide) {
    for (const price of ['¥38', '38元']) {
      const text = `${price}\n${word} 20`;
      ok(!sure(text, 'CNY').includes('38.00'), `${text} ${read(text, 'CNY')}`);
    }
    ok(sure(`RMB 38\n${word} 20`, 'CNY').includes('38.00'), `明示 ${word}`);
  }
  for (const text of ['香港 ¥38', '香港价：¥38', '台湾 38元', '澳门¥38', '日本 ¥38', '¥38（港币）', '¥38 (澳门币)', '¥38（越币）', '¥38 (菲币)', '¥38 (RMB 3)', '人民币 3 ¥38']) {
    ok(!sure(text, 'CNY').includes('38.00'), `${text} ${read(text, 'CNY')}`);
  }
  // 直後の（X币）は、よその通貨の表に無い語でも確かにしない（変異 GX19-U2-78 の生き残り）
  for (const text of ['¥5（游戏币）', '¥38 (金币)']) deepEqual(sure(text, 'CNY'), [], text);
  // 地名の入った品名と、`の`・`单元` は証拠でない
  for (const text of ['香港奶茶 ¥38', '台湾卤肉饭 38元', '¥38\nの', '¥38\n2单元']) ok(sure(text, 'CNY').includes('38.00'), `${text} ${read(text, 'CNY')}`);
});

test('CNY：`人民币`・`人民幣` は自分の通貨の名前（ほかの通貨の旅行では外貨のまま）', () => {
  ok(read('人民幣 ¥180', 'CNY').includes('180.00'));
  deepEqual(sure('人民币 $12', 'HKD'), []);
  deepEqual(read('人民币 92元', 'HKD'), []);
});

// ── §13-5（INR・ILS・CNY）：記号を別の字に読んだ形は確かにしない ─────────────
test('§13-5：INR・ILS・CNY の記号を別の字に読んだ形', () => {
  for (const [currency, marks] of [['INR', ['R', 'F', 'Z', 'T', '?', '7', '2', '3', '1']], ['ILS', ['n', 'D', 'N', 'm', '0', '1', '17']], ['CNY', ['Y', 'V', '半', '4', '7']]]) {
    for (const mark of marks) for (const digits of ['150', '45.90']) deepEqual(sure(`${mark}${digits}`, currency), [], `${currency} ${mark}${digits}`);
  }
});

test('でたらめな英数字（種は固定）：INR・ILS・CNY も、自分の印の無い行は何も確かにしない', () => {
  let seed = 20261225;
  const next = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const chars = 'ABCDEFGHIJKLOQTUVWXYZabcdefghijklmnopqtuvwxyz0123456789012345678901234567890123456789     .,-/:*';
  for (let i = 0; i < 6000; i += 1) {
    const text = Array.from({ length: 4 + next(24) }, () => chars[next(chars.length)]).join('');
    if (/INR|ILS|NIS|CNY|RMB|[Rr]s|[Rr]upee/.test(text)) continue;
    for (const currency of ['INR', 'ILS', 'CNY']) deepEqual(sure(text, currency), [], `${currency} ${JSON.stringify(text)}`);
  }
});

test('§13-2：メモの値札の行と品名の掃除の飾り（INR・ILS・CNY）', () => {
  for (const [currency, line] of [['CNY', '38元起'], ['CNY', '¥128起'], ['CNY', '35元/斤'], ['INR', 'Rs. 2,500/-'], ['INR', '₹250 /-'], ['INR', '₹99 only'], ['ILS', '₪45++']]) {
    equal(S.isSpecPriceOnlyLine(line, currency), true, line);
  }
  for (const [currency, line, name] of [
    ['CNY', '宫保鸡丁 38元起', '宫保鸡丁 38'], ['CNY', '草莓 35元/斤', '草莓 35'], ['CNY', '宫保鸡丁 ¥38起', '宫保鸡丁 38'], ['CNY', '一起 14元起步', '一起 14起步'],
    ['INR', 'Chai Rs 15/-', 'Chai 15'], ['INR', 'Thali ₹220 /-', 'Thali 220'], ['INR', 'Thali ₹220/ -', 'Thali 220'], ['ILS', 'קפה 14 ₪', 'קפה 14'], ['ILS', 'משח 12', 'משח 12'],
  ]) {
    equal(S.stripSpecPriceMarks(line, currency), name, line);
  }
});

// ── 独立検品（前半）の直し ──────────────────────────────────────
/** 候補は在って、どれも確かでない */
const unsure = (text, currency, value) => {
  const got = read(text, currency);
  ok(got.includes(`${value}?`), `${currency} ${JSON.stringify(text)} ${got}`);
};

test('直し 1：区切りで始まる行・2 桁＋値段の語だけの行・コンマで終わる数の行は、分かれた小数', () => {
  for (const tail of ['.50', '. 75', ',75', '·75', '.7', '.75 each', '.75/kg', ',995', '90/kg', '90/100g', '75 per kg', '75 per', '75 up', '75++', '75/-', '75 onwards', '90 sekilo', '95 only', '99 lang', '95¢', '50 sen', '75', '00']) {
    for (const [currency, price, value] of [['MYR', 'RM5', '5.00'], ['PHP', '₱1,499', '1499.00'], ['INR', '₹45', '45.00'], ['ILS', '₪45', '45.00'], ['CNY', '¥45', '45.00']]) {
      for (const lines of [[price, tail], [tail, price]]) {
        ok(U.screenEvidence(lines, currency).splitCents, `${currency} ${tail}`);
        ok(!sure(lines.join('\n'), currency).includes(value), `${currency} ${lines} ${read(lines.join('\n'), currency)}`);
      }
    }
  }
  // 量の行と品名の行は数えない
  for (const line of ['90 kg', '10 pcs', '50 ml', '20 pax', '12 Roses', '12/24', '100', '.... Nasi', '90 per cent', '20 pax only']) {
    equal(U.screenEvidence([line], 'MYR').splitCents, false, line);
  }
  for (const [currency, lines] of [['PHP', ['1,', '250 pesos']], ['PHP', ['1', '250 PHP']], ['MYR', ['6', '99 MYR']]]) {
    ok(U.screenEvidence(lines, currency).splitWhole, lines.join());
    // 1 行ずつ読む経路も、画面から渡した証拠を使う
    deepEqual(smart(lines.map((t, i) => track(t, i)), currency).filter((e) => e.kind === 'price'), [], lines.join());
  }
});

test('直し 2：後ろの額に倍の語が在れば、前の額も確かにしない（大きさの 1 文字は今のまま）', () => {
  for (const [currency, text, value] of [
    ['MYR', 'RM1.2 - RM1.5 juta', '1.20'], ['MYR', 'RM3.2 bil RM5.1 bil', '3.20'], ['MYR', 'RM1 - 2 MYR juta', '1.00'],
    ['PHP', '₱1.5 M - ₱2.5 M', '1.50'], ['PHP', '₱1.5 M ₱2.5 M', '1.50'], ['PHP', '₱2 - ₱3 M', '2.00'], ['PHP', '₱5 - ₱10 libo', '5.00'], ['PHP', '₱1 - ₱2 (million)', '1.00'],
    ['INR', '₹1 - ₹2 lakh', '1.00'], ['CNY', '¥1 - ¥2万', '1.00'],
  ]) {
    ok(!sure(text, currency).includes(value), `${text} ${read(text, currency)}`);
    unsure(text, currency, value);
  }
  deepEqual(sure('1-2万元', 'CNY'), []);
  rows('MYR', [['M RM10 L RM12', ['10.00', '12.00']], ['S RM8 M RM10 L RM12', ['8.00', '10.00', '12.00']]]);
  rows('PHP', [['M ₱180 L ₱200', ['180.00', '200.00']]]);
  ok(sure('₱40 S ₱50 M', 'PHP').includes('40.00'));
  // 大きさ・容量の字と、品名をつなぐ横線は、倍の語でない
  for (const [currency, text, value] of [
    ['PHP', '₱45 - Coke 1.5L', '45.00'], ['MYR', 'RM5.50 - Air Mineral 1.5 L', '5.50'], ['PHP', '₱180 M - ₱200 L', '180.00'], ['PHP', '₱150 S - ₱180 M', '150.00'],
    ['PHP', '₱45 - Shake 1 M', '45.00'],
  ]) {
    ok(sure(text, currency).includes(value), `${text} ${read(text, currency)}`);
  }
  unsure('₹1 - ₹2 L', 'INR', '1.00');
});

test('直し 2：倍の語だけの行・直後の括弧の倍の語・RM (\'000) は確かにしない。候補は残る', () => {
  for (const [currency, text, value] of [
    ['MYR', 'RM2\njuta', '2.00'], ['MYR', 'juta\nRM2', '2.00'], ['PHP', '₱49\nMILLION', '49.00'], ['INR', '₹2\nLakh', '2.00'], ['CNY', '¥2\n万元', '2.00'],
    ['ILS', '₪2\nאלף', '2.00'], ['ILS', '₪2\nMILLION', '2.00'], ['CNY', 'RMB 5 (million)', '5.00'], ['MYR', 'RM5 (juta)', '5.00'], ['PHP', '₱5 (million)', '5.00'], ['MYR', "RM ('000)\nRM12", '12.00'], ['MYR', "RM12\n(RM ’000)", '12.00'],
    ['PHP', "PHP ('000)\n₱12", '12.00'],
  ]) {
    deepEqual(sure(text, currency), [], `${text} ${read(text, currency)}`);
    unsure(text, currency, value);
  }
  // 大きさの 1 文字だけの行・Bil（番号の列）の行は倍の語でない
  for (const line of ['M', 'L', 'Bil', 'Ribu Ribu Cafe']) deepEqual(sure(`${line}\nRM2`, 'MYR'), ['2.00'], line);
  rows('MYR', [['RM12 (M)', ['12.00']]]);
});

test('直し 3：部屋の語が同じ行に在れば、RM＋3 桁までの整数は確かにしない', () => {
  for (const text of ['Bilik (RM 12)', 'Bilik Mesyuarat RM 3', 'RM 12 (Bilik Mesyuarat)', 'RM 12 meeting', 'RM 12 (bilik)']) deepEqual(sure(text, 'MYR'), [], text);
  rows('MYR', [['Bilik RM12.50', ['12.50']], ['Mushroom Soup RM12', ['12.00']], ['Bilik MYR 12', ['12.00']]]);
  // 見出しの語の境目
  for (const text of ['Casino RM 5', 'Piano RM 5', 'Barcode5 Kodak RM 5']) deepEqual(sure(text, 'MYR'), ['5.00'], text);
});

test('直し 4：前の数に接した印は次の数の印にしない。1〜2 桁＋「. 英字」は確かにしない', () => {
  rows('MYR', [['10RM 2 pc', []], ['RM10 RM 2', ['10.00', '2.00']]]);
  rows('PHP', [['₱85₱120', ['85.00', '120.00']], ['₱ 1. Adobo', ['1.00?']], ['₱ 12. Sinigang', ['12.00?']], ['₱120. Good', ['120.00']]]);
});

test('直し 5：同じ行の Chile は pesos の額を確かにしない', () => {
  deepEqual(sure('Chile 150 pesos', 'PHP'), []);
  rows('PHP', [['Chile\n150 pesos', ['150.00']], ['Chile ₱150', ['150.00']]]);
});

test('直し 7：値札だけの行は、メモの候補に残さない（AUD の同じ形と同じ）', () => {
  for (const [currency, mark] of [['MYR', 'RM'], ['PHP', '₱']]) {
    for (const line of [`${mark}12 each`, `${mark}8 - ${mark}30`, `${mark}8~30`, `${mark}99!`, `${mark}12.50 nett`, `${mark}12 per pax`, `${mark}99! only`, `${mark}5 sahaja`, `${mark}12 sekilo`, `${mark}99 lang`, `${mark}12 pc`, `${mark}99 kada isa`]) {
      equal(S.isSpecPriceOnlyLine(line, currency), true, line);
    }
    for (const line of [`${mark}5 Only Shop`, `Nasi Lemak ${mark}12`, `Set 8 - ${mark}30`, '12 each', '8 - 30', '99!']) {
      equal(S.isSpecPriceOnlyLine(line, currency), false, line);
    }
  }
  // 品名の掃除は変えない
  equal(S.stripSpecPriceMarks('Roti RM12 each', 'MYR'), 'Roti 12 each');
});

test('直し 8：倍の語の後ろの数は続き・候補は残る・上限・自国の語・lb・4 桁以上の小数', () => {
  deepEqual(read('MYR 45M 45 MYR', 'MYR'), []);
  // 自分の国名・通貨の名前は、よその物と数えない
  for (const [currency, names] of [['MYR', ['Malaysia', 'Malaysian', 'ringgit']], ['PHP', ['Philippines', 'Filipino']]]) {
    for (const name of names) ok(sure(`${name} 12 ${currency} 15 ${currency}`, currency).includes('15.00'), name);
  }
  unsure('$3 / 150 pesos', 'PHP', '150.00');
  unsure('150 pesos\nMexican', 'PHP', '150.00');
  unsure('in thousands\n₱150', 'PHP', '150.00');
  unsure('in thousands\nRM150', 'MYR', '150.00');
  for (const [currency, mark] of [['MYR', 'RM'], ['PHP', '₱']]) {
    rows(currency, [
      [`${mark}9,999,999.99`, ['9999999.99']], [`${mark}10,000,000`, []],
      [`${mark}12.00 lb`, ['12.00']], [`${mark}1200.50`, ['1200.50']], [`${mark}12345.50`, ['12345.50']],
    ]);
  }
});

// ── 2 回目の独立検品の直し ──────────────────────────────────────
test('2 回目の直し 1：₹・₪ は単位 2 の通貨だけが記号と見る（ドルの通貨は単位 2 の前と同じ）', () => {
  for (const code of ['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN']) {
    for (const sign of ['₹', '₪']) {
      for (const text of [`${code} 25 ${sign}250`, `${sign}250 ${code} 25`]) {
        ok(!sure(text, code).includes('25'+'.00'), `${code} ${text} ${read(text, code)}`);
      }
    }
  }
});

test('2 回目の直し 2：部屋の語が同じ行に在って下げるのは 2 桁まで', () => {
  for (const [text, value] of [['Bilik dari RM149', '149.00'], ['Room rate RM 120', '120.00'], ['Bilik Deluxe RM180', '180.00'], ['RM 120 per room', '120.00'], ['RM 101 (Bilik Mesyuarat)', '101.00']]) {
    deepEqual(sure(text, 'MYR'), [value], text);
  }
  for (const text of ['Bilik (RM 12)', 'Bilik Mesyuarat RM 3', 'Mesyuarat RM 12', 'RM 12 (mesyuarat)', 'Bilik RM 120', 'Model RM 125']) deepEqual(sure(text, 'MYR'), [], text);
});

/** 候補には在って、確かでない */
const demoted = (list) => {
  for (const [currency, text, value] of list) {
    ok(!sure(text, currency).includes(value), `${currency} ${JSON.stringify(text)} ${read(text, currency)}`);
    unsure(text, currency, value);
  }
};

test('2 回目の直し 3：次の行は、倍の語で始まり飾り・決まった語だけで終わる行', () => {
  demoted([
    ['INR', '₹45\nLakhs* onwards', '45.00'], ['INR', '₹45\nCr*', '45.00'], ['CNY', '¥12\n万起', '12.00'], ['CNY', '¥12\n万元起', '12.00'], ['MYR', 'RM2\njuta*', '2.00'],
    ['MYR', 'RM2\njuta only', '2.00'], ['MYR', 'RM2\nribu /-', '2.00'], ['MYR', 'RM2\nribu per unit', '2.00'], ['PHP', '₱2\nmillion up', '2.00'], ['PHP', '₱2\n(million) ₱', '2.00'],
    ['INR', '₹2\nlakh 50 paise', '2.00'], ['MYR', 'RM2\njuta~', '2.00'], ['CNY', '¥12\n（万）', '12.00'],
  ]);
  for (const line of ['Thousand Island', 'Million Dollar Bakery', 'Mil Folhas', 'Bil', 'L', 'Juta Cafe']) {
    deepEqual(sure(`${line}\nRM2`, 'MYR'), ['2.00'], line);
  }
});

test('2 回目の直し 3：同じ行は飾りと始め括弧を飛ばして見る', () => {
  demoted([
    ['INR', '₹45* Lakh', '45.00'], ['INR', '₹45 (Lakh', '45.00'], ['CNY', '¥12+万', '12.00'], ['CNY', '¥12（万）', '12.00'], ['INR', '₹45 (Lakh)', '45.00'],
    ['MYR', 'RM5 ~ juta', '5.00'],
  ]);
});

test('2 回目の直し 3：ILS は語幹・引用符の形・前に付く字の見出し', () => {
  demoted([
    ['ILS', '₪2 מילי', '2.00'], ['ILS', '₪2 מליון', '2.00'], ['ILS', '₪2 מלש"ח', '2.00'], ['ILS', '₪2 אש״ח', '2.00'], ['ILS', "₪2 מלש''ח", '2.00'], ['ILS', '₪2\nאלפים*', '2.00'],
    ['ILS', 'מליון ₪2', '2.00'], ['ILS', '₪2\nאש"ח', '2.00'],
    ['ILS', 'במיליוני ₪\n₪2', '2.00'], ['ILS', 'באלפי ש"ח\n₪2', '2.00'], ['ILS', 'לאלפי ₪\n₪2', '2.00'], ['ILS', 'כמליוני NIS\n₪2', '2.00'], ['ILS', 'במלש"ח\n₪2', '2.00'],
  ]);
  for (const line of ['לאלפי לקוחות', 'משלוח']) deepEqual(sure(`${line}\n₪2`, 'ILS'), ['2.00'], line);
});

test('2 回目の直し 3：CNY の見出し（括弧・斜線・単位・繁体字）', () => {
  for (const heading of ['价格(万)', '价格/万元', '单位：万', '（万元）', '單位：萬', '金额（萬元）', '价格（亿元）']) {
    demoted([['CNY', `${heading}\n¥25`, '25.00']]);
  }
  for (const line of ['5元/百克', '¥38 (大)']) ok(sure(`${line}\n¥25`, 'CNY').includes('25.00'), line);
});

test('2 回目の直し 3：PHP の milyong と、範囲の後ろの額の倍の語', () => {
  demoted([
    ['PHP', '₱2 milyong', '2.00'], ['PHP', '₱2.5 to ₱3.5M', '2.50'], ['PHP', '₱2.5 milyong hanggang ₱3.5 milyong', '2.50'], ['PHP', '₱2.5 to ₱3.5 milyong', '2.50'],
    ['MYR', 'RM1.2 hingga RM1.5M', '1.20'], ['PHP', '₱2 hanggang ₱3 M', '2.00'],
  ]);
});

test('2 回目の直し：ILS の飾りを挟んだ左の語と、ほかの語の後ろの見出し', () => {
  demoted([['ILS', 'מליון* ₪2', '2.00'], ['ILS', 'מליון ~ ₪2', '2.00'], ['ILS', 'המחירים במיליוני ₪\n₪2', '2.00'], ['ILS', 'המחירים במלש"ח בלבד\n₪2', '2.00']]);
});

test('2 回目の直し：前に確かでなかった形は確かにしない（bungkus・数の後ろの（万元））と per・/単位 の行', () => {
  demoted([
    ['MYR', 'RM5\n90/bungkus', '5.00'], ['CNY', '¥12（万元）\n¥25', '25.00'], ['CNY', '¥12(千元)\n¥25', '25.00'],
    ['INR', '₹45\nLakh per sq ft', '45.00'], ['MYR', 'RM2\njuta per unit rumah', '2.00'], ['MYR', 'RM2\njuta/unit', '2.00'],
  ]);
  ok(sure('₪2 אלפרדו', 'ILS').includes('2.00'));
});

test('看板の 24/7 は分かれた小数の行ではない・90/100g は行', () => {
  ok(sure('RM12\n24/7 OPEN', 'MYR').includes('12.00'), read('RM12\n24/7 OPEN', 'MYR').join());
  ok(sure('₱120\n24/7', 'PHP').includes('120.00'));
  demoted([['MYR', 'RM5\n90/100g', '5.00']]);
});

test('2 回目の直し 4：分かれた小数の行は形で見る', () => {
  for (const tail of ['90/pkt', '90/box', '90/ea', '90/件', '90/斤', '90*', '(90)', '90 אג\'', '90 לק"ג', '90/ק']) {
    ok(U.screenEvidence(['₪45', tail], 'ILS').splitCents, tail);
  }
  for (const line of ['12/24', '12/1234567', '(100)', '(90) kg', '90 kg', '20 pax']) equal(U.screenEvidence([line], 'ILS').splitCents, false, line);
});

test('2 回目の直し 4：小数の印で終わる整数の次の行の額は、候補だけ', () => {
  demoted([['CNY', '¥12.\n80元', '80.00'], ['PHP', '₱12.\n80 pesos', '80.00']]);
  rows('CNY', [['满100.0\n80元', ['80.00']]]);
});

test('2 回目の直し 4：CNY のよその通貨は「漢字＋币・元・圆」と英字の付いた ¥ と日本の値札の語', () => {
  for (const word of ['菲币', '泰币', '韩圆 5', '5 新台元', '5 缅元', '新西兰元 5', 'JP¥5', 'HK¥ 5', '税別', '+税', '消費税', '本体', '税抜']) {
    demoted([['CNY', `¥38\n${word}`, '38.00']]);
  }
  for (const word of ['人民币', '5人民币', '5元', '5块圆', '5多元', '2单元', '两元', '汤圆 5', '硬币', 'CNY¥', 'VIP¥', 'CN¥5']) {
    ok(sure(`¥38\n${word}`, 'CNY').includes('38.00'), word);
  }
});

test('2 回目の直し 4：INR のネパール・スリランカの略号は大文字小文字を問わない', () => {
  for (const word of ['nrs', 'Nrs', 'npr', 'slr', 'lkr', 'Slr']) demoted([['INR', `${word}\nRs 450`, '450.00']]);
});

test('2 回目の直し 4：印の無い前の数のすぐ後ろの印は、次の数の印にしない', () => {
  for (const currency of ['INR', 'MYR', 'PHP']) {
    const mark = { INR: 'Rs', MYR: 'RM', PHP: '₱' }[currency];
    deepEqual(sure(`Samosa 10 ${mark} 2 pc`, currency).includes('2.00'), false, currency);
    deepEqual(read(`Samosa 10 ${mark} 2 pc`, currency).includes('2.00?'), false, currency);
    // 量の語が続かない時は、候補に残して確かにしない
    unsure(`Set 2 ${mark} 150`, currency, '150.00');
    // 印が次の数に接している・前の数に自分の印が在る時は今のまま
    ok(sure(`Combo 1 ${mark}99`, currency).includes('99.00'), currency);
    ok(sure(`${mark}85 ${mark} 120`, currency).includes('120.00'), currency);
  }
  unsure('Set 2 ¥ 45', 'CNY', '45.00');
});

test('2 回目の検品で抜けた変異：上限・（人民币）・TRY', () => {
  rows('CNY', [['¥9,999,999.99', ['9999999.99']], ['¥10,000,000', []]]);
  ok(sure('¥38（人民币）', 'CNY').includes('38.00'));
  demoted([['CNY', '¥38\nTRY 20', '38.00']]);
  ok(sure('¥38\nTry it', 'CNY').includes('38.00'));
  ok(sure('¥38\nTRY OUR TEA', 'CNY').includes('38.00'));
});

test('速さ：繰り返しの多い行でも読み取りが終わる（行末まで何でもよい形と、右から左の単位の語が倍々にならない）', () => {
  const texts = [];
  for (const word of ['mil', 'אלף']) {
    for (const unit of ['per ', '/']) {
      for (const tail of ['x', '\u2028x', '\u2029x']) texts.push(`RM5\n${word} ${unit.repeat(40)}${tail}`);
    }
  }
  for (const tail of ['x', '\u2028x', '1']) texts.push(`₪5\n90 ${'ל'.repeat(120)}${tail}`);
  const context = vm.createContext({});
  for (const currency of UNIT2) {
    for (const text of texts) {
      context.run = () => S.readSpecPrices(text, currency);
      doesNotThrow(() => vm.runInContext('run()', context, { timeout: 2000 }), `${currency} ${JSON.stringify(text.slice(0, 24))}`);
    }
  }
});

test('速さ：同じ印の繰り返しの後に別の語が続く 2 行目以降（下の行の 2 桁を見る式が倍々にならない）', () => {
  const context = vm.createContext({});
  for (const [currency, marks] of [['MYR', ['MYR', 'RM']], ['PHP', ['PHP', '₱']], ['CNY', ['RMB', 'CNY']], ['INR', ['INR', 'Rs']], ['ILS', ['NIS', 'ILS', '₪']]]) {
    for (const mark of marks) {
      for (const count of [40, 400]) {
        for (const head of ['Menu', '4:']) {
          const text = `${head}\n50 ${mark}${` ${mark}`.repeat(count)} x`;
          context.run = () => { U.screenEvidence(text.split('\n'), currency); S.readSpecPrices(text, currency); };
          doesNotThrow(() => vm.runInContext('run()', context, { timeout: 2000 }), `${currency} ${mark} ${count} ${head}`);
        }
      }
    }
  }
});

// ── 最後の小さい直し ──────────────────────────────────────
/** 画面の証拠を渡した時の確かな値 */
const seen = (text, currency) => S.readSpecPrices(text, currency, U.screenEvidence(text.split('\n'), currency)).filter((r) => !r.uncertain).map((r) => r.value);

test('コロンの決まり（`4:`⏎`50` は候補）は 5 通貨だけ：ほかの通貨の読みは変わらない', () => {
  for (const [currency, suffix] of [['TRY', 'TL'], ['BRL', 'reais'], ['PLN', 'zł']]) {
    deepEqual(seen(`4:\n50 ${suffix}`, currency), ['50.00'], currency);
  }
});

test('小さい直し 1：数の行の次の、倍の語で始まる短い行', () => {
  for (const [currency, text, value] of [
    ['MYR', 'RM 3.4\njuta sahaja', '3.40'], ['PHP', '₱7.1\nMillion (nett)', '7.10'], ['MYR', 'RM512\nK', '512.00'], ['PHP', '₱2.8\nMILLION LANG', '2.80'], ['MYR', 'RM6\nribu je', '6.00'],
  ]) ok(!seen(text, currency).includes(value), `${currency} ${JSON.stringify(text)}`);
  for (const line of ['Thousand Island', 'Million Dollar Bakery', 'Juta Cafe', 'THOUSAND Island', 'Juta SALE', 'million reasons to come back', 'juta 2 pax']) {
    ok(seen(`RM9\n${line}`, 'MYR').includes('9.00'), line);
  }
  // 前の行が数で終わらない所は、品名の行
  ok(seen('Sup\njuta rasa\nRM9', 'MYR').includes('9.00'));
});

test('小さい直し 2：写真翻訳は、段落へつなぐ前の行からも単位 2 の証拠を求める', () => {
  const joined = ['JUTA Residensi Baru', 'RM 4.5'];
  const lines = ['RM 4.5', 'JUTA', 'Residensi Baru'];
  equal(U.screenEvidence(joined, 'MYR').unitNote, false);
  equal(U.photoScreenEvidence(joined, lines, 'MYR').unitNote, true);
  equal(U.photoScreenEvidence(['RM12'], ['RM12', '90/pkt'], 'MYR').splitCents, true);
  // 単位 2 でない通貨は、段落だけを見る（今までと同じ）
  deepEqual(U.photoScreenEvidence(['Harga 25'], ['dalam ribuan', '25'], 'IDR'), U.screenEvidence(['Harga 25'], 'IDR'));
  const hook = fs.readFileSync(new URL('../hooks/use-photo-translation.ts', import.meta.url), 'utf8');
  ok(hook.includes('recognized.lines.map((line) => line.text)'));
});

test('小さい直し 3：倍の語の前の区切り', () => {
  for (const text of ['RM3.4. juta', 'RM3.4 |juta', 'RM3.4 . juta', 'RM3.4｜juta']) ok(!seen(text, 'MYR').includes('3.40'), text);
  ok(seen('RM3.40 | Teh', 'MYR').includes('3.40'));
});

test('小さい直し 5：試験の穴', () => {
  ok(!seen("P'000\n₱25", 'PHP').includes('25.00'));
  ok(!seen('RM1,299.5', 'MYR').includes('1299.50'));
  ok(!seen('RM12\n75 kada', 'MYR').includes('12.00'));
  // 次の額までの語は 24 字まで
  ok(seen(`₱85 ${'a'.repeat(22)} ₱120`, 'PHP').includes('85.00'));
  ok(!seen(`₱85 ${'a'.repeat(30)} ₱120`, 'PHP').includes('85.00'));
  // 量の語 pax が続く時は、前の数の物の印
  deepEqual(read('Meja 10 RM 2 pax', 'MYR').filter((v) => v.startsWith('2.')), []);
  // ほかの通貨の印（RM）の付いた数の後ろの印は、次の数の印
  ok(seen('RM 10 ₱ 250', 'PHP').includes('250.00'));
});

// ── 見本 A（作り物・MYR と PHP の 120 行）─────────────────────────────
/** 4 つの経路の確かな値。翻訳タブは、門を開けた後と同じく行の全文の確かな値だけ */
const paths = (text, currency) => {
  const lines = text.split('\n');
  const evidence = U.screenEvidence(lines, currency);
  const inLine = (line) => X.extractConfidentPriceCandidates(line, currency, evidence).map(Number);
  const tabLines = lines.flatMap((line) => {
    const whole = inLine(line);
    return LL.extractTranslationPrices(line, currency, (v) => X.extractConfidentPriceCandidates(v, currency, evidence)).filter((v) => whole.some((w) => same(w, v)));
  });
  return {
    main: main(text, currency).filter((r) => !r.uncertain).map((r) => Number(r.value)),
    smart: smart(lines.map((t, i) => track(t, i)), currency).filter((e) => e.kind === 'price').map((e) => e.amount),
    tab: tabLines,
    tabWhole: tab(text, currency).filter((v) => inLine(text).some((w) => same(w, v))),
    photo: photo(lines, currency).amounts,
  };
};

test('見本 A：間違いの確かな値は 0（メイン・スマートカメラ・翻訳タブ・写真翻訳）。素直な札の率は下げない', () => {
  const all = json('./price-reading-samples-u2.json').rows;
  equal(all.length, 300);
  const wrong = [];
  const rate = Object.fromEntries(['MYR', 'PHP', 'INR', 'ILS', 'CNY'].map((c) => [c, { n: 0, cand: 0, sure: 0 }]));
  for (const [currency, text, amounts, kind] of all) {
    const expected = amounts.map(Number);
    const has = (list, v) => list.some((x) => same(x, v));
    const got = paths(text, currency);
    for (const [name, values] of Object.entries(got)) for (const v of values) if (!has(expected, v)) wrong.push([currency, name, text, v]);
    if (kind !== 'plain') continue;
    const found = main(text, currency);
    rate[currency].n += 1;
    if (expected.every((v) => has(found.map((r) => r.value), v))) rate[currency].cand += 1;
    if (expected.every((v) => has(got.main, v))) rate[currency].sure += 1;
  }
  deepEqual(wrong, []);
  // MYR の出ない 1 行は `50 sen`（単独の小さい単位は読まない）。PHP の確かでない 6 行は、弱い印の `P` が 5・印の無い小数が 1。
  // INR の出ない 3 行は `220/-`（印が無い）・`₹1.8 lakh`・`रु`。ILS は `שקל`・`₪80-150` の後ろの側・`אג'`。CNY は `15.9`・`¥199-399`・`1.8万元`
  deepEqual(rate, {
    MYR: { n: 15, cand: 14, sure: 13 }, PHP: { n: 15, cand: 15, sure: 9 },
    INR: { n: 15, cand: 12, sure: 11 }, ILS: { n: 15, cand: 12, sure: 10 }, CNY: { n: 15, cand: 12, sure: 12 },
  });
});

test('H-X75 ②：`4:` と `50 MYR` の 2 行に割れた札の 2 桁は候補だけ（上の行が数と印とコロンだけ・下の行が 2 桁と印・単位だけの時）', () => {
  const fifty = (text, currency) => read(text, currency).filter((v) => v.startsWith('50'));
  for (const [currency, own, suffixes] of [['CNY', 'RMB', ['RMB', '元', 'CNY']], ['MYR', 'RM', ['MYR', 'ringgit']], ['PHP', '₱', ['PHP', 'pesos', 'piso']], ['INR', 'Rs.', ['INR', 'rupees']], ['ILS', '₪', ['ILS', 'ש"ח', '₪']]]) {
    for (const suffix of suffixes) {
      for (const head of ['4:', '4：', `${own} 4:`, `${own}4 : `, '1234:']) deepEqual(fifty(`${head}\n50 ${suffix}`, currency), ['50.00?'], `${currency} ${head} ${suffix}`);
      for (const unit of ['/kg', '/100g', ' / 100 g', '/pax', '/pcs']) deepEqual(fifty(`4:\n50 ${suffix}${unit}`, currency), ['50.00?'], `${currency} ${suffix}${unit}`);
      // 上の行にほかの語や時刻が在る・下の行にほかの語が在る・隣でない時は、前と同じ
      for (const text of [`Set 4:\n50 ${suffix}`, `Table 4:\n50 ${suffix}`, `Nasi Lemak 4:\n50 ${suffix}`, `9:30:\n50 ${suffix}`, `4.5:\n50 ${suffix}`, `12345:\n50 ${suffix}`,
        `4:\nNasi Lemak 50 ${suffix}`, `4:\n50 ${suffix} only`, `4:\nTeh\n50 ${suffix}`, `4:\n\n50 ${suffix}`, `50 ${suffix}`]) {
        deepEqual(fifty(text, currency), ['50.00'], `${currency} ${text}`);
      }
    }
    // 1 桁と 3 桁は下げない
    const [suffix] = suffixes;
    deepEqual(read(`4:\n5 ${suffix}`, currency).filter((v) => v.startsWith('5.')), read(`5 ${suffix}`, currency), currency);
    deepEqual(read(`4:\n150 ${suffix}`, currency).filter((v) => v.startsWith('150')), ['150.00'], currency);
  }
  deepEqual(read('RM 50', 'MYR'), ['50.00']);
  // 印の大文字小文字・量の単位
  for (const second of ['50 myr', '50 MYR/pack', '50 MYR/kilo', '50 MYR/head']) deepEqual(fifty(`4:\n${second}`, 'MYR'), ['50.00?'], second);
});
