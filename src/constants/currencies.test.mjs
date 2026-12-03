/**
 * 通貨の表の土台（W-01・設計書 `design/world-data-architecture-2026-12.md` §2-3・§2-4・§2-8）。
 * 1. 表のテスト：既存7通貨の code・symbol・decimals・placement・並びが固定値と同じ（INV-06）。W-03 で足した26通貨の値は
 *    `currencies-w03.test.mjs`（設計書 §2-1 の表の値で固定）
 * 2. 記号は表の中で重ならない（§2-5 規則1）
 * 3. `isCurrencyCode`・`currencyOf`（表に無いコードでも落ちない）
 * 4. 書式の格子比較：変更前の commit の関数の出力（`currencies-golden.json`）と文字列で同じ（§2-8-2・INV-07）
 * 5. `Partial` 化した表（ocr・翻訳・国旗）の代わりの表示と、カレンダーの国旗の写しが無いこと
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./currencies.ts');
const F = await import('../utils/format.ts');
const M = await import('../utils/money-core.ts');
const OCR = await import('../config/ocr-languages.ts');
const TR = await import('../config/translation-languages.ts');
const golden = JSON.parse(fs.readFileSync(new URL('./currencies-golden.json', import.meta.url), 'utf8'));
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

const SEVEN = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];

test('表：既存7通貨の定義と並びは固定（INV-06・一度公開した桁・記号は変えない）', () => {
  // W-03：26通貨を後ろに足した。先頭の7つが今の順であること（INV-06）。全体の数・順は currencies-w03.test.mjs
  deepEqual(C.CURRENCY_CODES.slice(0, 7), SEVEN);
  deepEqual(C.FOREIGN_CURRENCY_CODES.slice(0, 6), ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP']);
  const expected = {
    USD: ['US Dollar', '$', 2, 2, 'prefix', '150', 'US'],
    KRW: ['Korean Won', '₩', 0, 0, 'prefix', '0.11', 'KR'],
    TWD: ['Taiwan Dollar', 'NT$', 0, 2, 'prefix', '4.8', 'TW'],
    THB: ['Thai Baht', '฿', 2, 2, 'prefix', '4.5', 'TH'],
    EUR: ['Euro', '€', 2, 2, 'prefix', '175', 'EU'],
    GBP: ['British Pound', '£', 2, 2, 'prefix', '200', 'GB'],
    JPY: ['Japanese Yen', '¥', 0, 0, 'prefix', '1', 'JP'],
  };
  for (const code of SEVEN) {
    const c = C.CURRENCIES[code];
    deepEqual(
      [c.name, c.symbol, c.decimals, c.isoMinorUnits, c.placement, c.rateExampleJpy, c.region],
      expected[code],
      code,
    );
    equal(c.code, code);
  }
  deepEqual(C.CURRENCIES.USD.flag, '🇺🇸');
  deepEqual(Object.keys(golden.table), SEVEN);
});

test('表：行のキーと code が同じ・CURRENCIES は表そのもの・桁は 0/2/3 だけ・位置は prefix/suffix だけ', () => {
  equal(C.CURRENCIES, C.CURRENCY_TABLE);
  for (const [key, row] of Object.entries(C.CURRENCY_TABLE)) {
    equal(row.code, key);
    ok([0, 2, 3].includes(row.decimals), key);
    ok([0, 2, 3].includes(row.isoMinorUnits), key);
    ok(row.placement === 'prefix' || row.placement === 'suffix', key);
    ok(/^[A-Z]{3}$/.test(key), key);
    ok(/^[A-Z]{2}$/.test(row.region), key);
    ok(Number(row.rateExampleJpy) > 0, key);
  }
});

test('ISO 4217 の桁とアプリの桁：違ってよいのは「店頭は整数」と決めた通貨だけ（TWD・HUF・IDR。表の順）', () => {
  const differs = C.CURRENCY_CODES.filter((c) => C.CURRENCIES[c].decimals !== C.CURRENCIES[c].isoMinorUnits);
  deepEqual(differs, ['TWD', 'HUF', 'IDR']);
});

test('記号は表の中で重ならない（§2-5 規則1）', () => {
  const symbols = C.CURRENCY_CODES.map((c) => C.CURRENCIES[c].symbol);
  equal(new Set(symbols).size, symbols.length, symbols.join(' '));
  // `$` は USD だけ・`¥` は JPY だけ
  deepEqual(C.CURRENCY_CODES.filter((c) => C.CURRENCIES[c].symbol === '$'), ['USD']);
  deepEqual(C.CURRENCY_CODES.filter((c) => C.CURRENCIES[c].symbol === '¥'), ['JPY']);
});

test('isCurrencyCode：表にあるコードだけ真（型・大文字小文字・組み込みの名前は偽）', () => {
  for (const c of C.CURRENCY_CODES) equal(C.isCurrencyCode(c), true, c); // 7通貨＋W-03 の26通貨
  for (const v of ['XXX', 'XTS', 'jpy', 'Usd', ' USD', 'USD ', '', 'toString', 'constructor', '__proto__', 'hasOwnProperty', 0, 1, true, null, undefined, {}, [], ['USD']]) {
    equal(C.isCurrencyCode(v), false, String(v));
  }
});

test('currencyOf：表の通貨はその定義、表に無いコードは落とさず仮の定義（桁2・コードの文字が記号）', () => {
  for (const c of SEVEN) equal(C.currencyOf(c), C.CURRENCIES[c]);
  for (const v of ['XXX', 'XTS', 'jpy', 'toString', '__proto__']) {
    const d = C.currencyOf(v);
    equal(d.code, v);
    equal(d.symbol, v);
    equal(d.decimals, 2);
    equal(d.placement, 'prefix');
    equal(C.isCurrencyCode(v), false); // 呼び手が保存させない判定に使う
  }
  for (const v of [null, undefined, '', 0, {}, []]) {
    const d = C.currencyOf(v);
    equal(d.symbol, '?');
    equal(d.decimals, 2);
  }
  // 仮の定義を返しても表は増えない（33通貨のまま）
  deepEqual(C.CURRENCY_CODES.slice(0, 7), SEVEN);
  equal(Object.keys(C.CURRENCIES).length, 33);
});

test('通貨名の辞書キー：全コード分あり、13言語の辞書に値がある', async () => {
  const { DICTIONARIES: dictionaries } = await import('../i18n/dict/index.ts');
  for (const c of C.CURRENCY_CODES) {
    equal(C.CURRENCY_NAME_KEYS[c], `currency.name.${c}`);
    for (const [lang, dict] of Object.entries(dictionaries)) {
      ok(typeof dict[`currency.name.${c}`] === 'string' && dict[`currency.name.${c}`] !== '', `${lang} ${c}`);
    }
  }
  deepEqual(Object.keys(C.CURRENCY_NAME_KEYS), C.CURRENCY_CODES);
});

test('入力例：表の rateExampleJpy。基準通貨が円・表に無い値なら円の例のまま、円以外は比', () => {
  for (const c of SEVEN) equal(C.getRateInputExample(c), golden.out[`rateExample:${c}`], c);
  for (const l of SEVEN) {
    for (const h of SEVEN) equal(C.getRateInputExampleForHome(l, h), golden.out[`rateExampleForHome:${l}:${h}`], `${l}/${h}`);
  }
  for (const bad of ['XXX', 'XTS', 'jpy', '', null, undefined, 'toString']) {
    equal(C.getRateInputExampleForHome('USD', bad), golden.out[`rateExampleForHome:USD:${String(bad)}`], String(bad));
    equal(C.getRateInputExampleForHome('USD', bad), C.getRateInputExample('USD'));
  }
  equal(C.getRateInputExampleForHome('KRW', 'USD'), '0.00073');
});

test('通貨名の検索：コード・英語名・渡した t の名前で引ける（今まで通り）', () => {
  const t = (k) => ({ 'currency.name.KRW': 'ウォン' })[k] ?? '';
  equal(C.matchesCurrencyQuery('KRW', 'krw'), true);
  equal(C.matchesCurrencyQuery('KRW', 'korean'), true);
  equal(C.matchesCurrencyQuery('KRW', 'ウォン', t), true);
  equal(C.matchesCurrencyQuery('KRW', 'dollar', t), false);
  equal(C.matchesCurrencyQuery('USD', '  '), true);
});

// ─── §2-8-2 書式の格子比較（変更前の commit の関数の出力と文字列で同じ） ───────────────────────────
const AMOUNTS = golden.amounts.map(Number);

function same(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}\n  今　：${JSON.stringify(actual)}\n  前の値：${JSON.stringify(expected)}`);
  }
}

test('書式の格子（7通貨 × 額）：formatMoney・formatForeign・formatHomeAmount・丸め・最小単位・入力欄の文字列が前と同じ', () => {
  for (const c of SEVEN) {
    same(AMOUNTS.map((x) => M.formatMoney(x, c)), golden.out[`formatMoney:${c}`], `formatMoney ${c}`);
    same(AMOUNTS.map((x) => F.formatForeign(x, c)), golden.out[`formatForeign:${c}`], `formatForeign ${c}`);
    same(AMOUNTS.map((x) => F.formatHomeAmount(x, c)), golden.out[`formatHomeAmount:${c}`], `formatHomeAmount ${c}`);
    same(AMOUNTS.map((x) => String(M.roundMoney(x, c))), golden.out[`roundMoney:${c}`], `roundMoney ${c}`);
    same(AMOUNTS.map((x) => String(M.toMinorUnits(x, c))), golden.out[`toMinorUnits:${c}`], `toMinorUnits ${c}`);
    same(AMOUNTS.map((x) => F.amountTextForInput(x, c)), golden.out[`amountTextForInput:${c}`], `amountTextForInput ${c}`);
    equal(F.homeSymbol(c), golden.out[`homeSymbol:${c}`]);
  }
  same(AMOUNTS.map((x) => F.formatJpy(x)), golden.out.formatJpy, 'formatJpy');
  for (const bad of ['XXX', 'XTS', 'jpy', '', null, undefined, 'toString']) {
    equal(F.homeSymbol(bad), golden.out[`homeSymbol:${String(bad)}`], String(bad));
    equal(F.formatHomeAmount(1234.5, bad), golden.out[`formatHomeAmount:${String(bad)}`], String(bad));
  }
});

test('書式の格子（7通貨 × 7通貨 × レート）：formatTripRate・formatShortRate・formatManualRate・formatRate が前と同じ', () => {
  for (const l of SEVEN) {
    same(golden.rates.map((r) => F.formatRate(r, l)), golden.out[`formatRate:${l}`], `formatRate ${l}`);
    for (const h of SEVEN) {
      same(golden.rates.map((r) => F.formatTripRate(r, l, h)), golden.out[`tripRate:${l}:${h}`], `tripRate ${l}:${h}`);
      same(golden.rates.map((r) => F.formatShortRate(r, l, h)), golden.out[`shortRate:${l}:${h}`], `shortRate ${l}:${h}`);
      same(golden.rates.map((r) => F.formatManualRate(r, l, h)), golden.out[`manualRate:${l}:${h}`], `manualRate ${l}:${h}`);
    }
  }
});

test('書式の格子：formatAxisLabelsForHome・axisMaxForHome が前と同じ', () => {
  for (const c of SEVEN) {
    same([0, 1, 3, 15, 40000, 150000, 1500000, 25000000, 7.5].map((x) => F.formatAxisLabelsForHome(x, c)), golden.out[`axis:${c}`], `axis ${c}`);
    same([0, 1, 2, 3, 15, 16, 2.5].map((x) => F.axisMaxForHome(x, c)), golden.out[`axisMax:${c}`], `axisMax ${c}`);
  }
});

// ─── Partial 化した表の代わりの表示（§2-4） ───────────────────────────────────────────────────────
test('OCR の言語：今の7通貨の値は変わらず、表に無い通貨は en-US だけ', () => {
  const expected = {
    USD: ['en-US'], GBP: ['en-US'], EUR: ['en-US'],
    JPY: ['ja-JP', 'en-US'], KRW: ['ko-KR', 'en-US'], TWD: ['zh-Hant', 'en-US'], THB: ['th-TH', 'en-US'],
  };
  for (const c of SEVEN) deepEqual(OCR.getOcrLanguagesForCurrency(c), expected[c], c);
  deepEqual(OCR.getOcrLanguagesForCurrency('XXX'), ['en-US']);
  deepEqual(OCR.getOcrLanguagesForCurrency('CNY'), ['en-US']);
});

test('翻訳の元の言語：今の7通貨の値は変わらず、表に無い通貨は null（翻訳しない）', () => {
  const expected = { USD: 'en', GBP: 'en', EUR: 'en', KRW: 'ko', TWD: 'zh-Hant', THB: 'th', JPY: null };
  for (const c of SEVEN) equal(TR.getTranslationSourceLanguage(c), expected[c], c);
  equal(TR.getTranslationSourceLanguage('XXX'), null);
  equal(TR.getTranslationSourceLanguage('toString'), null);
});

test('静的：国旗・OCR・翻訳の表は Partial（Record の網羅を要求しない）、カレンダーに国旗の写しが無い', () => {
  for (const rel of ['./flags.ts', '../config/ocr-languages.ts', '../config/translation-languages.ts']) {
    const src = read(rel);
    ok(/Partial<Record<CurrencyCode,/.test(src), `${rel} は Partial<Record<CurrencyCode, …>>`);
    ok(!/[^l]<?Record<CurrencyCode,/.test(src.replace(/Partial<Record<CurrencyCode,/g, '')), `${rel} に網羅の Record が残っている`);
  }
  const cal = read('../app/(tabs)/calendar/index.tsx');
  ok(!/require\(['"]@\/assets\/flags/.test(cal), 'カレンダーに国旗 PNG の require（写し）が残っている');
  ok(!/const FLAG_IMAGES\b/.test(cal), 'カレンダーに FLAG_IMAGES の写しが残っている');
  ok(/from '@\/constants\/flags'/.test(cal), 'カレンダーは constants/flags の FLAG_IMAGES を使う');
  // 画像の無い通貨はコードの札（絵文字の flag を出さない）
  ok(!/CURRENCIES\[[^\]]+\]\.flag/.test(cal), 'カレンダーが絵文字の旗を出している');
  const img = read('../components/domain/CurrencyFlagImage.tsx');
  ok(/source == null/.test(img) && /\{currency\}/.test(img), 'CurrencyFlagImage は画像が無い時にコードの札を出す');
});

test('静的：`Currency` の手書きのユニオンが無く、CurrencyCode は表から導いている', () => {
  const src = read('./currencies.ts');
  ok(/export type CurrencyCode = keyof typeof CURRENCY_TABLE;/.test(src));
  ok(!/export type CurrencyCode =\s*'/.test(src));
});
