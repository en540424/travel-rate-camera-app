/**
 * GX-19 単位 2 の前半（MYR・PHP の値札の読み取り）の試験（設計 `design/gx19-price-reading-design-2026-12.md` §13）。
 * 見本は作り物で、実際の写真の OCR の出力ではない。
 *
 * 実行: node --test src/utils/price-reading-unit2.test.mjs
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import fs from 'node:fs';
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
const { L: LL, main, smart, tab, track, same, S: SS, X } = await import('../../scripts/gx19-review/lib.mjs');
const { photo } = await import('../../scripts/gx19-review/photo.mjs');

const UNIT2 = ['MYR', 'PHP'];
/** 読み取りの結果。確かでない値には `?` */
const read = (text, currency) => S.readSpecPrices(text, currency).map((r) => r.value + (r.uncertain ? '?' : ''));
const sure = (text, currency) => S.readSpecPrices(text, currency).filter((r) => !r.uncertain).map((r) => r.value);
/** [見本, 期待] を 1 行ずつ */
const rows = (currency, list) => {
  for (const [text, expected] of list) deepEqual(read(text, currency), expected, `${currency} ${JSON.stringify(text)}`);
};

test('§13-9：単位 2 の表は MYR・PHP だけ・import するのは 2 つ・後読みを使わない・門は閉じている', () => {
  deepEqual(Object.keys(T.STRICT), UNIT2);
  const src = new URL('../', import.meta.url);
  const importers = fs.readdirSync(src, { recursive: true }).map((p) => String(p).replace(/\\/g, '/'))
    .filter((p) => /\.tsx?$/.test(p) && /price-reading-strict['"]/.test(fs.readFileSync(new URL(p, src), 'utf8')));
  deepEqual(importers.sort(), ['utils/price-reading-spec.ts', 'utils/price-unit-note.ts']);
  equal(/\(\?<[=!]/.test(fs.readFileSync(new URL('./price-reading-strict.ts', import.meta.url), 'utf8')), false);
  for (const currency of UNIT2) {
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
  const rate = { MYR: { n: 0, cand: 0, sure: 0 }, PHP: { n: 0, cand: 0, sure: 0 } };
  for (const [currency, text, amounts, kind] of all.filter((r) => UNIT2.includes(r[0]))) {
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
  // MYR の出ない 1 行は `50 sen`（単独の小さい単位は読まない）。PHP の確かでない 6 行は、弱い印の `P` が 5・印の無い小数が 1
  deepEqual(rate, { MYR: { n: 15, cand: 14, sure: 13 }, PHP: { n: 15, cand: 15, sure: 9 } });
});
