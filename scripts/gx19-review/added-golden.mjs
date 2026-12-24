// price-reading-added-golden.json を作る台本。コードを変える前の版（5a0266b の src）で 1 回だけ流した。
// `GX19_UNIT2=1` を付けると、単位 2 の前半（MYR・PHP）の price-reading-unit2-golden.json だけを作る（c28f055 の src で作った。
// 文は追加の通貨の固定の文に MYR・PHP の書き方を足した物。前半の直しで変わった時だけ作り直す。
// 2026-12-24 の独立検品の直しと、MYR・PHP の門を開けた時に作り直した）
// 期待値がずれた時は作り直さず、コードを直す。前の版で作り直す時だけ GX19_SRC=file:///C:/…/src/ を付ける
import fs from 'node:fs';
import { L, ROOT, S } from './lib.mjs';
import { addedOutputs, BLOCK } from './added-outputs.mjs';

const E = await import(ROOT + 'utils/extract-prices.ts');
const U = await import(ROOT + 'utils/price-unit-note.ts');
const HERE = new URL('./', import.meta.url);
const json = (path) => JSON.parse(fs.readFileSync(new URL(path, HERE), 'utf8'));
const corpus = [];
const add = (text) => { if (typeof text === 'string' && text !== '') corpus.push(text); };
// 7 通貨の固定の文・891 行・620 行
json('../../src/utils/price-reading-seven-golden.json').corpus.forEach(add);
for (const file of ['../../src/utils/price-reading-samples.json', '../../design/gx19-review-samples-2-2026-12.json']) {
  for (const rows of Object.values(json(file))) if (Array.isArray(rows)) for (const row of rows) add(row[1]);
}
// review3 の全部
for (const name of ['set1', 'set2']) for (const row of (await import(`./review3/${name}.mjs`)).SET) add(row[1]);
const set3 = await import('./review3/set3.mjs');
for (const list of Object.values(set3)) if (Array.isArray(list)) for (const row of list) add(Array.isArray(row) ? row[1] : row);
for (const name of ['r2', 'r3', 'r4']) {
  const mod = await import(`./review3/${name}.mjs`);
  for (const list of Object.values(mod)) if (Array.isArray(list)) for (const row of list) add(Array.isArray(row) ? row[1] : row);
}
for (const name of ['aud', 'cad', 'nzd', 'sgd', 'hkd', 'mxn', 'idr', 'vnd']) for (const row of (await import(`./review3/${name}.mjs`)).default) add(row[1]);
for (const rows of Object.values((await import('./review3/extra.mjs')).default)) for (const row of rows) add(row[1]);
// 単位 2 の印を含む行（共有の表を触った時に落ちるのは、ここだけ）
json('../../src/utils/price-reading-samples-u2.json').rows.forEach((row) => add(row[1]));
for (const mark of ['RM', 'MYR', 'Rm', 'Rs', '₹', '₱', 'P', '₪', '¥', 'PHP', 'ringgit', 'pesos', 'peso', 'piso']) {
  for (const line of [`${mark} 12`, `${mark}12.50`, `12 ${mark}`, `$25 ${mark} 12`, `${mark} 12 $25`, `A$5 ${mark}5`, `HK$38 ${mark}35`, `Rp 25.000 ${mark} 3`]) add(line);
}
for (const word of ['块', 'lakh', 'juta', 'libo', 'milyon', 'sen', 'sahaja', 'Room', 'Model', 'Malaysia', 'Philippines', 'India', 'China']) {
  for (const line of [`$12 ${word}`, `12 ${word}`, `${word} $12.50`, `AUD 45 ${word}`, `${word} MXN 300`, `25.000 ${word}`]) add(line);
}
// 単位 3 の印の行（設計 単位 3 §9-3 の 3）。kr と R$ を外貨の印から外す所を間違えると、この行だけが落ちる
for (const mark of ['\u20ba', 'TL', 'R$', 'kr', 'kr.', 'K\u010d', 'z\u0142', 'Ft']) {
  for (const line of [`${mark} 12`, `${mark}12,50`, `12 ${mark}`, `12,50 ${mark}`, `1 299 ${mark}`, `${mark} 12,-`,
    `$25 ${mark} 12`, `${mark} 12 $25`, `$12.50 ${mark}`, `A$5 ${mark}5`, `HK$38 ${mark}35`, `Rp 25.000 ${mark} 3`, `RM12 ${mark}`, `\u20b145 ${mark} 9`]) add(line);
}
for (const line of ['699:-', '895,-', '299.-', '1 190,\u2013', '12,90', '1.299,90', '$4 699,-']) add(line);
// 単位 4 の前の、今の 28 通貨（専用の読み 7・表の 21）の固定。`GX19_UNIT4=1` を付けるとこれだけを作る（コードを変える前の src で作った）。
// 文は単位 3 の表と見本・単位 4 の表・5 通貨の印の行（単位 4 で印の表を触った時に、既存の通貨で落ちる所）
if (process.env.GX19_UNIT4 === '1') {
  const lines = [];
  for (const name of ['unit3-forms', 'unit4-forms']) json(`../../src/utils/price-reading-${name}.json`).rows.forEach((row) => lines.push(row[1]));
  for (const name of ['unit3-samples-a', 'unit3-menus-a']) json(`../../src/utils/price-reading-${name}.json`).forEach((row) => lines.push(row[1]));
  for (const mark of ['CHF', 'SFr.', 'Fr.', 'Fr', 'Franken', 'francs', 'franchi', 'R', 'ZAR', 'rand', 'AED', 'Dhs', 'Dh', 'dirhams', 'SAR', 'SR', 'S.R.', 'riyals', 'EGP', 'E\u00a3', '\u00a3E', 'L.E.', 'LE', '\u00a3', 'Rp']) {
    for (const line of [`${mark} 12`, `${mark}12.50`, `12 ${mark}`, `12.50 ${mark}`, `1 299 ${mark}`, `${mark} 1 299`, `${mark} 12.\u2013`, `Set 2 ${mark} 50`, `4:\n50 ${mark}`, `${mark} 12\n99 White Bread`,
      `$25 ${mark} 12`, `${mark} 12 $25`, `$12.50 ${mark}`, `A$5 ${mark}5`, `HK$38 ${mark}35`, `Rp 25.000 ${mark} 3`, `RM12 ${mark}`, `\u20b145 ${mark} 9`, `kr 12 ${mark}`, `CAD 4 ${mark} 100`]) lines.push(line);
  }
  const all = [...new Set(lines)];
  const currencies = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN', 'IDR', 'VND', 'MYR', 'PHP', 'CNY', 'INR', 'ILS', 'TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'CZK', 'PLN', 'HUF'];
  fs.writeFileSync(new URL('../../src/utils/price-reading-unit4-golden.json', HERE), JSON.stringify({
    note: '単位 4 を入れる前の、28 通貨の 5 つの出力。要約値は SHA-256 の先頭 16 桁・200 件ごと。台本は scripts/gx19-review/added-golden.mjs（GX19_UNIT4=1）',
    block: BLOCK, currencies, expected: addedOutputs({ E, S, L, U }, all, currencies), corpus: all,
  }) + '\n');
  console.log('unit4 corpus', all.length, ROOT);
  process.exit(0);
}
if (process.env.GX19_UNIT2 === '1') {
  const lines = [...json('../../src/utils/price-reading-added-golden.json').corpus];
  for (const mark of ['RM', 'MYR', 'Rm', '₱', 'P', 'PHP', 'pesos', 'piso', 'ringgit']) {
    for (const n of ['5', '12', '12.50', '1,250', '1200', '12,50', '1.250,00']) {
      for (const after of ['', ' only', '++', '/-', '/kg', ' Nasi Ayam', ' juta', ' sen', ' MXN 20', ' $3', ' Mexico', ' - 15', ' Room', ' kg', '!']) {
        lines.push(`${mark}${n}${after}`, `${mark} ${n}${after}`, `${n} ${mark}${after}`);
      }
    }
  }
  const all = [...new Set(lines)];
  fs.writeFileSync(new URL('../../src/utils/price-reading-unit2-golden.json', HERE), JSON.stringify({
    note: 'MYR・PHP の 5 つの出力（GX-19 単位 3 の印の行を足して、単位 3 の前の src＝f42df13 で作り直した）。要約値は SHA-256 の先頭 16 桁・200 件ごと。台本は scripts/gx19-review/added-golden.mjs',
    block: BLOCK, expected: addedOutputs({ E, S, L, U }, all, ['MYR', 'PHP']), corpus: all,
  }) + '\n');
  console.log('unit2 corpus', all.length, ROOT);
  process.exit(0);
}
// 単位 2 の記号の隣の、ドルの通貨のコードと整数（2 回目の独立検品）
for (const code of ['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN']) {
  for (const sign of ['\u20b9', '\u20aa']) {
    for (const line of [`${code} 25 ${sign}250`, `${sign}250 ${code} 25`, `${code} 25${sign}`, `${sign}${code} 25`, `${code} 25 ${sign}`, `${sign} ${code} 25`]) add(line);
  }
}
const unique = [...new Set(corpus)];
const file = new URL('../../src/utils/price-reading-added-golden.json', HERE);
fs.writeFileSync(file, JSON.stringify({
  note: '追加の 7 通貨と HKD の 5 つの出力（GX-19 単位 3 の印の行を足して、単位 3 の前の src＝f42df13 で作り直した）。要約値は SHA-256 の先頭 16 桁・200 件ごと。台本は scripts/gx19-review/added-golden.mjs',
  block: BLOCK, expected: addedOutputs({ E, S, L, U }, unique), corpus: unique,
}) + '\n');
console.log('corpus', unique.length, ROOT);
