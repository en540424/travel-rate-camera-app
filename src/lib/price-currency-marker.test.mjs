/**
 * 値札の通貨の印（`live-text-core.ts` の `lineHasForeignCurrencyMarker`・`blankForeignCurrencyLines`・GX-09 U1b・設計書 §4-7・§6-7）。
 *
 * 守ること：
 * - 自分の通貨の値札を隠さない（33×33×4つの書き方で 0）／他の通貨の一意の印を見逃さない（0。ZAR の `R` は印にしない）
 * - 複数の通貨が使う記号（`$`・`¥`・`£`）は、その記号を使う通貨のどれかが旅行の通貨なら隠さない（曖昧な印では隠さない）
 * - 数字に接していない「元」「円」「원」「บาท」・`R2`・`6 ft` などは印にしない（品書きの見本で候補の差 0）
 * - 全部の入口（メインカメラの候補・スマートカメラ・翻訳タブ）が同じ関数を通る
 * - 強い印（記号・記号を含む形）は、自分の通貨の印が同じ行にあっても行ごと隠す。弱い印（英字だけ・漢字1字：コード・Ft・RM・Rs・kr・元・baht）は、
 *   同じ行に自分の通貨の印が数字に接して付いている時は印とみなさない（「6 Ft HDMI Cable $12.99」「元 1,000円」を隠さない）。自分の印が無ければ隠す
 * - スマートカメラ・カメラ翻訳では、他の通貨の印のある行を、組み立てる前に外す（価格の行にも、近くの価格の品名にも、翻訳の対象にもならない）
 * 印の表は `live-text-core.ts` の中に文字で持つ（import しない）ので、通貨の表と合っていることをここで確かめる。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const { CURRENCY_TABLE, CURRENCY_CODES, LEGACY_CURRENCY_CODES } = await import('../constants/currencies.ts');
const core = await import('./live-text-core.ts');
const { extractPriceCandidates, extractConfidentPriceCandidates } = await import('../utils/extract-prices.ts');

const {
  PRICE_MARKER_PREFIXED,
  PRICE_MARKER_SINGLE,
  PRICE_MARKER_ADJACENT,
  PRICE_MARKER_OTHER_CODES,
  lineCurrencyMarkerOwners,
  lineCurrencyMarkers,
  lineHasForeignCurrencyMarker,
  blankForeignCurrencyLines,
  excludeForeignCurrencyLines,
  TRANSLATION_TAB_MARKER_OPTIONS,
  normalizeRecognizedText,
  extractTranslationPrices,
  buildSmartCameraEntries,
  DEFAULT_SMART_CAMERA_OPTIONS,
} = core;

const SRC = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
const SEVEN = [...LEGACY_CURRENCY_CODES];
const isLetterSymbol = (symbol) => /^[A-Za-z]+$/.test(symbol);

// ─── 印の表が通貨の表と合う ───────────────────────────────────────────────────────

test('印の表：通貨の表の「2文字以上で英字でない文字を含む記号」（NT$・CN¥・E£ など）は PRICE_MARKER_PREFIXED に全部ある（持ち主は1通貨）', () => {
  const prefixed = new Map(PRICE_MARKER_PREFIXED);
  const expected = CURRENCY_CODES.filter((c) => CURRENCY_TABLE[c].symbol.length >= 2 && !isLetterSymbol(CURRENCY_TABLE[c].symbol) && /[^A-Za-zÀ-ɏ]/.test(CURRENCY_TABLE[c].symbol));
  deepEqual(expected.sort(), ['AUD', 'BRL', 'CAD', 'CNY', 'EGP', 'HKD', 'MXN', 'NZD', 'SGD', 'TWD'].sort());
  for (const code of expected) equal(prefixed.get(CURRENCY_TABLE[code].symbol), code, code);
  // 表に無い米ドルの書き方（US$）を足してある。それ以外は通貨の表の記号だけ
  const extra = PRICE_MARKER_PREFIXED.filter(([token]) => !expected.some((c) => CURRENCY_TABLE[c].symbol === token));
  deepEqual(extra, [['US$', 'USD']]);
  // 長い順に見る（`HK$` を `$` と二重に数えない）：記号は2文字以上・並びの先頭に NT$ が来る
  for (const [token] of PRICE_MARKER_PREFIXED) ok(token.length >= 2, token);
});

test('印の表：1文字の記号と、接頭の記号の最後の1文字の持ち主が PRICE_MARKER_SINGLE と同じ（全角の ￥・￦ だけが追加）', () => {
  const owners = new Map();
  for (const code of CURRENCY_CODES) {
    const symbol = CURRENCY_TABLE[code].symbol;
    if (isLetterSymbol(symbol) || /^[A-Za-zÀ-ɏ]+$/.test(symbol)) continue; // 英字の記号（R・Kč・RM・Rp・Ft・zł・コードそのもの）は別の表
    const mark = [...symbol].at(-1);
    owners.set(mark, [...(owners.get(mark) ?? []), code]);
  }
  const single = { ...PRICE_MARKER_SINGLE };
  const fullWidth = [String.fromCharCode(0xffe5), String.fromCharCode(0xffe6)];
  for (const mark of fullWidth) {
    ok(mark in single, mark);
    delete single[mark];
  }
  equal(single[String.fromCharCode(0xffe5)], undefined);
  deepEqual(Object.keys(single).sort(), [...owners.keys()].sort());
  for (const [mark, codes] of owners) deepEqual([...single[mark]].sort(), [...codes].sort(), mark);
  // 全角は半角と同じ持ち主
  deepEqual(PRICE_MARKER_SINGLE[fullWidth[0]], PRICE_MARKER_SINGLE['¥']);
  deepEqual(PRICE_MARKER_SINGLE[fullWidth[1]], PRICE_MARKER_SINGLE['₩']);
});

test('印の表：英字の記号（Kč・Ft・Rp・RM・zł）は PRICE_MARKER_ADJACENT にあり、ZAR の R は印にしない', () => {
  const adjacent = new Map(PRICE_MARKER_ADJACENT.map(([token, owners]) => [token, owners]));
  const letterSymbols = CURRENCY_CODES.filter((c) => CURRENCY_TABLE[c].symbol !== c && /^[A-Za-zÀ-ɏ]{2,}$/.test(CURRENCY_TABLE[c].symbol));
  deepEqual(letterSymbols.sort(), ['CZK', 'HUF', 'IDR', 'MYR', 'PLN'].sort());
  for (const code of letterSymbols) deepEqual([...adjacent.get(CURRENCY_TABLE[code].symbol)], [code], code);
  // 通貨の表に無い書き方（kr・Rs）と、共有の単位（元）
  deepEqual([...adjacent.get('kr')].sort(), ['DKK', 'NOK', 'SEK']);
  deepEqual([...adjacent.get('Rs')], ['INR']);
  deepEqual([...adjacent.get(String.fromCharCode(0x5143))].sort(), ['CNY', 'HKD', 'TWD']);
  // ZAR の R（1文字の英字）は品番・サイズと区別できないので、どの表にも入れない
  equal(CURRENCY_TABLE.ZAR.symbol, 'R');
  for (const text of ['R 12.50', 'R12.50', '12.50 R', 'R2 12.50', 'Size R 980']) {
    deepEqual(lineCurrencyMarkerOwners(text), [], text);
  }
});

test('印の表：33通貨のコードは、7通貨の行のどこでも印か、PRICE_MARKER_OTHER_CODES（残りの26通貨）のどれか。持ち主はすべて通貨の表の通貨', () => {
  equal(SEVEN.length, 7);
  deepEqual([...PRICE_MARKER_OTHER_CODES].sort(), CURRENCY_CODES.filter((c) => !SEVEN.includes(c)).sort());
  equal(PRICE_MARKER_OTHER_CODES.length, 26);
  for (const code of SEVEN) deepEqual(lineCurrencyMarkerOwners(`${code} 12`), [[code]], code);
  for (const code of CURRENCY_CODES) {
    ok(SEVEN.includes(code) || PRICE_MARKER_OTHER_CODES.includes(code), code);
  }
  // 持ち主の通貨コードは必ず通貨の表にある（表の更新漏れ・綴りの誤りを止める）
  const all = [
    ...PRICE_MARKER_PREFIXED.map(([, code]) => code),
    ...Object.values(PRICE_MARKER_SINGLE).flat(),
    ...PRICE_MARKER_ADJACENT.flatMap(([, owners]) => owners),
    ...PRICE_MARKER_OTHER_CODES,
  ];
  for (const code of all) ok(CURRENCY_CODES.includes(code), code);
});

// ─── 33×33×4つの書き方 ───────────────────────────────────────────────────────────

/** 通貨 C の値札の4つの書き方と、その印を使う通貨（通貨の表だけから作る期待値。ZAR の R は印なし） */
function samplesOf(code) {
  const { symbol } = CURRENCY_TABLE[code];
  const lastChar = [...symbol].at(-1);
  const letterOnly = /^[A-Za-zÀ-ɏ]+$/.test(symbol);
  let symbolOwners;
  if (symbol === 'R') symbolOwners = []; // ZAR：印にしない
  else if (letterOnly) symbolOwners = [code]; // コードそのもの・Kč・Ft・Rp・RM・zł
  else if (symbol.length === 1) symbolOwners = CURRENCY_CODES.filter((c) => [...CURRENCY_TABLE[c].symbol].at(-1) === lastChar && !/^[A-Za-zÀ-ɏ]+$/.test(CURRENCY_TABLE[c].symbol)); // 共有の記号（$・¥・£）
  else symbolOwners = [code]; // NT$・CN¥・E£ など（接頭の固有の記号）
  return [
    { text: `${symbol}12.50`, owners: symbolOwners },
    { text: `${symbol} 12.50`, owners: symbolOwners },
    { text: `${code} 12.50`, owners: [code] },
    { text: `12.50 ${code}`, owners: [code] },
  ];
}

test('33×33×4つの書き方（4,356件）：自分の通貨の値札を隠す 0・他の通貨の一意の印を見逃す 0（ZAR の R は除く）', () => {
  let total = 0;
  const hiddenOwn = [];
  const missedForeign = [];
  const wrongHide = [];
  for (const own of CURRENCY_CODES) {
    for (const sample of samplesOf(own)) {
      for (const local of CURRENCY_CODES) {
        total += 1;
        const hides = lineHasForeignCurrencyMarker(sample.text, local);
        const expected = sample.owners.length > 0 && !sample.owners.includes(local);
        if (own === local && hides) hiddenOwn.push(`${local}:${sample.text}`);
        if (expected && !hides) missedForeign.push(`${local}:${sample.text}`);
        if (!expected && hides) wrongHide.push(`${local}:${sample.text}`);
      }
    }
  }
  equal(total, 33 * 33 * 4);
  deepEqual(hiddenOwn, [], '自分の通貨の値札を隠した');
  deepEqual(missedForeign, [], '他の通貨の一意の印を見逃した');
  // 期待値（印の持ち主）と1件も違わない＝曖昧な印で隠した件も 0
  deepEqual(wrongHide, [], '曖昧な印・印でない物で隠した');
});

test('共有の記号：$ は9通貨（USD・TWD・AUD・BRL・CAD・HKD・MXN・NZD・SGD）で隠さず、それ以外で隠す。¥ は JPY・CNY、£ は GBP・EGP', () => {
  const dollar = ['USD', 'TWD', 'AUD', 'BRL', 'CAD', 'HKD', 'MXN', 'NZD', 'SGD'];
  for (const code of CURRENCY_CODES) {
    equal(lineHasForeignCurrencyMarker('$12.50', code), !dollar.includes(code), `$ ${code}`);
    equal(lineHasForeignCurrencyMarker('¥1,280', code), !['JPY', 'CNY'].includes(code), `¥ ${code}`);
    equal(lineHasForeignCurrencyMarker(`${String.fromCharCode(0xffe5)}1,280`, code), !['JPY', 'CNY'].includes(code), `全角￥ ${code}`);
    equal(lineHasForeignCurrencyMarker('£4.99', code), !['GBP', 'EGP'].includes(code), `£ ${code}`);
    equal(lineHasForeignCurrencyMarker('₩12,000', code), code !== 'KRW', `₩ ${code}`);
    equal(lineHasForeignCurrencyMarker('€12.50', code), code !== 'EUR', `€ ${code}`);
  }
  // 台湾の旅行の $ は台湾ドル（隠さない）。US$・HK$ は固有なので隠す
  equal(lineHasForeignCurrencyMarker('$180', 'TWD'), false);
  equal(lineHasForeignCurrencyMarker('US$12', 'TWD'), true);
  equal(lineHasForeignCurrencyMarker('HK$ 120', 'TWD'), true);
  equal(lineHasForeignCurrencyMarker('HK$ 120', 'USD'), true);
  equal(lineHasForeignCurrencyMarker('NT$180', 'TWD'), false);
});

test('接頭の記号は二重に数えない：HK$12 は HKD だけ（$ は別に数えない）・CA$・NZ$ の A$・Z$ は別の印にならない', () => {
  deepEqual(lineCurrencyMarkerOwners('HK$12'), [['HKD']]);
  deepEqual(lineCurrencyMarkerOwners('CA$12'), [['CAD']]);
  deepEqual(lineCurrencyMarkerOwners('NZ$12'), [['NZD']]);
  deepEqual(lineCurrencyMarkerOwners('A$12'), [['AUD']]);
  deepEqual(lineCurrencyMarkerOwners('US$12'), [['USD']]);
  deepEqual(lineCurrencyMarkerOwners('$12'), [Object.values(PRICE_MARKER_SINGLE).find((o) => o.includes('USD') && o.length > 1)]);
  equal(lineHasForeignCurrencyMarker('CA$12', 'AUD'), true);
  equal(lineHasForeignCurrencyMarker('CA$12', 'CAD'), false);
  equal(lineHasForeignCurrencyMarker('HK$12', 'HKD'), false);
});

// ─── 印でない語 ──────────────────────────────────────────────────────────────────

/** 実際の品書きの見本（その通貨の旅行で読む行）。設計書 §5-2・§6-7 の39行 */
const MENU_SAMPLES = {
  JPY: ['元祖ラーメン 980円', '地元産 1,280円', '元気セット ¥1,100', '会員価格 2,480円', '회원 할인 ¥1,000', '병원 앞 1,200円', '本日特売 ¥298', '税込 1,408円', 'R2 12.50', '6 ft 1,200円', 'Size R 980円', '元町店 ¥500', '¥1,280 税込'],
  KRW: ['회원가 12,000원', '병원 앞 김밥 3,000원', '원조 떡볶이 4,500원', '元祖 김밥 3,000원', '₩12,000', '특가 9,900원'],
  TWD: ['會員價 NT$120', '原價 180元', '牛肉麵 $150', '元氣便當 120元', '地元 $90'],
  USD: ['R2 12.50', 'ROOM R12 45.00', '6 ft cable 12.99', 'Kr. Smith 12.50', 'BURGER $12.50', 'CHEESE 4.99', 'Size R 12.50'],
  THB: ['ข้าวผัด 60 บาท', 'บาทเดียว 60', '฿120'],
  EUR: ['Pasta 11,80 €', 'Menu R 12,50 €', '6 ft 12,00 €'],
  GBP: ['Fish £12.50', 'R2 £4.99'],
};

test('品書きの見本39行（7通貨・その旅行の通貨で読む）：印の無い行・自分の印だけの行を隠さず、メインカメラの候補が今と同じ', () => {
  const counts = Object.fromEntries(Object.entries(MENU_SAMPLES).map(([c, l]) => [c, l.length]));
  deepEqual(counts, { JPY: 13, KRW: 6, TWD: 5, USD: 7, THB: 3, EUR: 3, GBP: 2 });
  let n = 0;
  for (const [local, lines] of Object.entries(MENU_SAMPLES)) {
    for (const line of lines) {
      equal(lineHasForeignCurrencyMarker(line, local), false, `${local}:${line}`);
      equal(blankForeignCurrencyLines(line, local), line, `${local}:${line}`);
      deepEqual(extractPriceCandidates(blankForeignCurrencyLines(line, local), local), extractPriceCandidates(line, local), `${local}:${line}`);
      n += 1;
    }
  }
  equal(n, 39);
});

test('印でない語：数字に接していない「元」「円」「원」「บาท」・R2・6 ft・Kr. Smith・TRY OUR CAKE・CAD drawings・BAR・Price in USD は印を作らない（USD の語だけ今と同じく印）', () => {
  for (const text of ['元祖ラーメン 980円', '地元産', '회원가', '병원 앞', 'บาทเดียว 60', 'R2 12.50', '6 ft cable 12.99', 'Kr. Smith 12.50', 'TRY OUR CAKE 4.99', 'CAD drawings 12', 'BAR 12.50', 'CHEESE 4.99', 'ROOM R12 45.00', 'Size R 12.50', 'FORM 12.50', 'DORM 40', '12 CHFX', '12 Ftx', '12 RMx', '12 kroner', 'Rsvp 12']) {
    const owners = lineCurrencyMarkerOwners(text);
    // 数字に接した「円」だけは印（元祖ラーメン 980円 の 980円）
    const expected = text === '元祖ラーメン 980円' ? [['JPY']] : [];
    deepEqual(owners, expected, text);
  }
  // 7通貨のコードは今の検査と同じく行のどこにあっても印（大文字小文字を区別しない）
  deepEqual(lineCurrencyMarkerOwners('Price in USD: 12'), [['USD']]);
  deepEqual(lineCurrencyMarkerOwners('price in usd'), [['USD']]);
  deepEqual(lineCurrencyMarkerOwners('120 baht'), [['THB']]);
  deepEqual(lineCurrencyMarkerOwners('NTD 120'), [['TWD']]);
  // kr は大文字小文字を区別しない（数字に接している時だけ）
  deepEqual([...lineCurrencyMarkerOwners('KR 12')[0]].sort(), ['DKK', 'NOK', 'SEK']);
  deepEqual(lineCurrencyMarkerOwners('Kr. Smith'), []);
  deepEqual(lineCurrencyMarkerOwners('12 kr.')[0].length, 3);
  // 26通貨のコードは大文字だけ・数字に接している時だけ
  deepEqual(lineCurrencyMarkerOwners('CHF 12.50'), [['CHF']]);
  deepEqual(lineCurrencyMarkerOwners('12 CHF'), [['CHF']]);
  deepEqual(lineCurrencyMarkerOwners('chf 12.50'), []);
  deepEqual(lineCurrencyMarkerOwners('CHFX 12'), []);
  deepEqual(lineCurrencyMarkerOwners('XCHF 12'), []);
});

// ─── 今の検査（旧）との差 ──────────────────────────────────────────────────────────

/** HEAD の `detectCurrencyMarkers` を文字どおり写した物（今の翻訳タブの検査）。差の表のためにここへ凍結して持つ */
function oldMarkers(text, tripCurrency) {
  const found = new Set();
  let rest = text;
  if (/NT\$|\bNTD\b|\bTWD\b|元/i.test(rest)) found.add('TWD');
  rest = rest.replace(/NT\$/gi, ' ');
  if (/US\$|\bUSD\b/i.test(rest)) found.add('USD');
  rest = rest.replace(/US\$/gi, ' ');
  if (rest.includes('$')) found.add(tripCurrency === 'TWD' ? 'TWD' : 'USD');
  if (/€|\bEUR\b/i.test(rest)) found.add('EUR');
  if (/£|\bGBP\b/i.test(rest)) found.add('GBP');
  if (/[₩￦원]|\bKRW\b/i.test(rest)) found.add('KRW');
  if (/[¥￥円]|\bJPY\b/i.test(rest)) found.add('JPY');
  if (/฿|บาท|\bTHB\b|\bbaht\b/i.test(rest)) found.add('THB');
  return found;
}
const oldHides = (text, local) => [...oldMarkers(text, local)].some((marker) => marker !== local);

const CORPUS = ['$12.50', 'US$ 1,200', 'NT$120', 'HK$ 12.50', 'S$12.50', 'A$12.50', 'CA$12.50', 'NZ$12.50', 'MX$120', 'R$12.50', 'CN¥88', 'E£120', '€12.50', '12,50 €', '£4.99', '¥1,280', '1,280円', '₩12,000', '12,000원', '฿120', '120 บาท', '120 baht', 'USD 12', 'EUR 12', 'CHF 12.50', 'RM 12.50', 'Rp 25.000', 'R 50', '25 kr', 'Rs. 120', '₹120', '₫50,000', '₱120', '₺120', '₪120', '120 Kč', '1200 Ft', '12 zł', 'AED 12', 'SAR 12', 'NOK 120', 'SEK 120', 'DKK 120', '元 120', '12.50', '1,280', 'CHEESE 4.99', 'TRY OUR CAKE 4.99', 'BAR 12.50', 'Price in USD: 12', 'CAD drawings 12'];

test('意図した差の表（INV-GX09-01 の「除く」）：7通貨の旅行×コーパス51行で、今は出して新が隠す行の数（USD 25・KRW 18・TWD 25・THB 18・EUR 18・GBP 19・JPY 19）。今は隠して新が出す行は 0', () => {
  equal(CORPUS.length, 51);
  const newlyHidden = {};
  const newlyShown = [];
  for (const local of SEVEN) {
    for (const text of CORPUS) {
      const before = oldHides(text, local);
      const after = lineHasForeignCurrencyMarker(text, local);
      if (!before && after) newlyHidden[local] = (newlyHidden[local] ?? 0) + 1;
      if (before && !after) newlyShown.push(`${local}:${text}`);
    }
  }
  deepEqual(newlyHidden, { USD: 25, KRW: 18, TWD: 25, THB: 18, EUR: 18, GBP: 19, JPY: 19 });
  deepEqual(newlyShown, []);
});

test('意図した差の表：今は隠して新が出す行（数字に接していない「元」「円」「원」「บาท」のために今は消えていた行）は、品書きの見本×7通貨で14件', () => {
  const newlyShown = [];
  const newlyHidden = [];
  for (const local of SEVEN) {
    for (const line of Object.values(MENU_SAMPLES).flat()) {
      const before = oldHides(line, local);
      const after = lineHasForeignCurrencyMarker(line, local);
      if (before && !after) newlyShown.push(`${local}:${line}`);
      if (!before && after) newlyHidden.push(`${local}:${line}`);
    }
  }
  deepEqual(newlyShown.sort(), [
    'EUR:บาทเดียว 60', 'GBP:บาทเดียว 60', 'JPY:บาทเดียว 60', 'KRW:บาทเดียว 60', 'TWD:บาทเดียว 60',
    'JPY:元祖ラーメン 980円', 'JPY:地元産 1,280円', 'JPY:元気セット ¥1,100', 'JPY:元町店 ¥500', 'JPY:병원 앞 1,200円', 'JPY:회원 할인 ¥1,000',
    'KRW:元祖 김밥 3,000원', 'USD:บาทเดียว 60', 'USD:地元 $90',
  ].sort());
  deepEqual(newlyHidden, []);
});

// ─── 入口ごとに「出さない」こと ────────────────────────────────────────────────────

const SECTION_1_5B = [
  ['JPY', 'US$ 1,200'], ['JPY', '₩12,000'], ['JPY', '12,000원'], ['JPY', 'HK$ 1,280'], ['JPY', '฿120'],
  ['KRW', '¥1,280'], ['KRW', '1,280円'],
  ['USD', '€12.50'], ['USD', '£4.99'], ['USD', 'CHF 12.50'], ['USD', 'S$12.50'], ['USD', 'HK$ 12.50'], ['USD', 'RM 12.50'],
  ['TWD', 'US$ 12'], ['TWD', 'HK$ 120'],
  ['GBP', '1,280円'], ['GBP', '฿120'],
];
const MIXED = [['KRW', '₩12,000 ($9)'], ['JPY', '¥1,100 (US$7.50)'], ['JPY', '1,280円 / US$8.50'], ['TWD', 'NT$300 (¥1,400)'], ['THB', '฿120 / $3.50'], ['EUR', '€12.50 / £10.70'], ['USD', '$9.99 / €9.20'], ['GBP', '£4.99 (€5.80)']];

const trackedLine = (text) => [{ id: 'a', text, box: { x: 0.3, y: 0.45, width: 0.4, height: 0.1 }, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 }];
const SMART_OPTIONS = { ...DEFAULT_SMART_CAMERA_OPTIONS, visibleRegion: { x: 0, y: 0, width: 1, height: 1 }, imageSize: { width: 1000, height: 1000 } };
/** SmartCameraLayer.tsx と同じ組み立て */
const smartCameraEntries = (lines, currency) =>
  buildSmartCameraEntries(excludeForeignCurrencyLines(lines, currency), (value) => extractConfidentPriceCandidates(value, currency), SMART_OPTIONS);
const smartCameraPriceAmounts = (text, currency) =>
  smartCameraEntries(trackedLine(text), currency)
    .filter((entry) => entry.kind === 'price')
    .map((entry) => entry.amount);
/** 今のスマートカメラ（印を見ない） */
const oldSmartCameraPriceAmounts = (text, currency) =>
  buildSmartCameraEntries(trackedLine(text), (value) => extractConfidentPriceCandidates(value, currency), SMART_OPTIONS)
    .filter((entry) => entry.kind === 'price')
    .map((entry) => entry.amount);
const mainCameraCandidates = (raw, currency) => extractPriceCandidates(blankForeignCurrencyLines(raw, currency), currency);
/** 翻訳タブ（カメラ翻訳・写真翻訳）：画面が実際に使う extractConfidentPriceCandidates で */
const translationTabAmounts = (text, currency) => extractTranslationPrices(text, currency, (value) => extractConfidentPriceCandidates(value, currency));
/** 写真翻訳の段落の分け方（use-photo-translation.ts の hasPrice）は extractPriceCandidates を使う。同じ検査を両方の抽出で確かめる */
const translationTabAmountsPlain = (text, currency) => extractTranslationPrices(text, currency, (value) => extractPriceCandidates(value, currency));

test('§1-5b の表の行（取り違えの実例17行）：メインカメラの価格の候補・スマートカメラの価格の行（額と換算）・翻訳タブの額が出ない（今は出ていた。スマートカメラでは文字の行に変わる場合がある）', () => {
  let wasShown = 0;
  for (const [local, text] of SECTION_1_5B) {
    deepEqual(mainCameraCandidates(text, local), [], `候補 ${local}:${text}`);
    deepEqual(smartCameraPriceAmounts(text, local), [], `スマートカメラ ${local}:${text}`);
    deepEqual(translationTabAmounts(text, local), [], `翻訳タブ ${local}:${text}`);
    deepEqual(translationTabAmountsPlain(text, local), [], `翻訳タブ（extractPriceCandidates）${local}:${text}`);
    if (extractPriceCandidates(text, local).length > 0) wasShown += 1;
  }
  // 今のコードでは候補に出ていた（＝この試験が意味を持つ）
  equal(wasShown, SECTION_1_5B.length);
  // 今のスマートカメラは換算の元の額を出していた
  for (const [local, text] of SECTION_1_5B) ok(oldSmartCameraPriceAmounts(text, local).length > 0, `${local}:${text}`);
});

test('2つの通貨の行（見本8行）：行ごと価格として出さない＝正しい L の額も出ない（R-GX09-2）。メインカメラの価格の候補・スマートカメラの価格の行・翻訳タブ', () => {
  equal(MIXED.length, 8);
  for (const [local, text] of MIXED) {
    ok(extractPriceCandidates(text, local).length > 0, `今は出ていた ${local}:${text}`);
    deepEqual(mainCameraCandidates(text, local), [], `候補 ${local}:${text}`);
    deepEqual(smartCameraPriceAmounts(text, local), [], `スマートカメラ ${local}:${text}`);
    deepEqual(translationTabAmounts(text, local), [], `翻訳タブ ${local}:${text}`);
    deepEqual(translationTabAmountsPlain(text, local), [], `翻訳タブ（extractPriceCandidates）${local}:${text}`);
  }
});

const smartCameraKinds = (text, currency) => smartCameraEntries(trackedLine(text), currency).map((entry) => entry.kind);

test('スマートカメラ：他の通貨の印のある行は価格の行にならない。英字が残る行（HK$・CHF・RM）は、組み立てる前に外すので文字の行にもならない', () => {
  for (const [local, text] of SECTION_1_5B.concat(MIXED)) {
    deepEqual(smartCameraKinds(text, local), [], `${local}:${text}`);
  }
});

/** 画面に見立てた行（y は縦の位置）。1行ごとに別の語を持たせ、どの行から来た文字か後で分かるようにする */
const screenLine = (id, text, y) => ({ id, text, box: { x: 0.3, y, width: 0.4, height: 0.05 }, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 });

/** スマートカメラが画面へ出す・翻訳へ送る文（SmartCameraLayer.tsx と同じ：価格の行の品名と説明・文字の行の文） */
function sentStrings(entries) {
  const out = [];
  for (const entry of entries) {
    if (entry.kind === 'price') {
      if (entry.label != null) out.push(entry.label);
      if (entry.description != null) out.push(entry.description);
    } else {
      out.push(entry.text);
    }
  }
  return out;
}

test('検品 U1b-1（再現）：USD の旅行の「Pasta €12.50」（y 0.45）と「$9.99」（y 0.51）。別の品の品名にならず、翻訳に送られない', () => {
  const lines = [screenLine('a', 'Pasta €12.50', 0.45), screenLine('b', '$9.99', 0.51)];
  // 組み立ての前に外さない場合（今の構造）では、隣の価格の品名になっていた
  // 前提：行を外さず、抽出だけで他の通貨の行を価格にしない作り（5aea6c9 までの構造）では、隣の価格の品名になる
  const without = buildSmartCameraEntries(lines, (value) => (lineHasForeignCurrencyMarker(value, 'USD') ? [] : extractConfidentPriceCandidates(value, 'USD')), SMART_OPTIONS);
  ok(sentStrings(without).includes('Pasta €12.50'), '前提：外さないと品名になる');
  const entries = smartCameraEntries(lines, 'USD');
  deepEqual(entries.map((e) => [e.kind, e.kind === 'price' ? e.amount : e.text, e.kind === 'price' ? e.label : null]), [['price', 9.99, null]]);
  deepEqual(sentStrings(entries), []);
  // 「TRY 2 FOR $5」が品名として送られた例：自分の印（$5）があるので価格の行になり、他の通貨の行ではない
  const tryLines = [screenLine('a', 'TRY 2 FOR $5', 0.45), screenLine('b', '€4.00', 0.51)];
  ok(!sentStrings(smartCameraEntries(tryLines, 'USD')).some((s) => s.includes('€')));
});

test('検品 U1b-1（全体）：他の通貨の印のある行の文字が、品名・説明・翻訳の対象のどこにも現れない（7通貨 × 3,000 枚のランダムな画面）', (t) => {
  const POOL = [
    '€12.50', 'Pasta €12.50', 'US$ 8.50', 'HK$ 1,280', 'CHF 12.50', 'RM 12.50', '¥1,280', '1,280円', 'ラーメン 980円', '₩12,000', '김밥 3,000원',
    '฿120', 'ข้าวผัด 60 บาท', 'NT$120', 'Fish £12.50', '£4.99', '₩12,000 ($9)', '$9.99 / €9.20', 'Price in USD',
    '$9.99', 'Burger $9.99', 'Chicken Salad', 'Grilled Fish', 'Daily Special', 'Matcha Latte', 'Ask our staff', 'Tax included',
    'TRY 2 FOR $5', '6 Ft Cable $12.99', 'Pasta 11,80 €', '牛肉麵 $150', '불고기 18,000원', 'Menu 250 บาท', 'Steak £12.50', 'Cola $2.50',
  ];
  let seed = 20261203;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let frames = 0;
  let sentCount = 0;
  let foreignInScreens = 0;
  for (const local of ['USD', 'TWD', 'KRW', 'THB', 'EUR', 'GBP', 'JPY']) {
    for (let i = 0; i < 3000; i += 1) {
      const n = 1 + Math.floor(rnd() * 7);
      const lines = [];
      for (let k = 0; k < n; k += 1) lines.push(screenLine(`l${k}`, POOL[Math.floor(rnd() * POOL.length)], 0.1 + rnd() * 0.8));
      const foreign = lines.filter((line) => lineHasForeignCurrencyMarker(line.text, local));
      const allowed = lines.filter((line) => !lineHasForeignCurrencyMarker(line.text, local));
      foreignInScreens += foreign.length;
      const entries = smartCameraEntries(lines, local);
      frames += 1;
      const strings = sentStrings(entries);
      sentCount += strings.length;
      for (const s of strings) {
        // どの語も、他の通貨の印のない行のどれかに由来する（品名は価格の部分を除いた語になるので、語ごとに見る）
        for (const word of s.split(/\s+/).filter(Boolean)) {
          ok(allowed.some((line) => normalizeRecognizedText(line.text).includes(word)), `${local} ${JSON.stringify(lines.map((l) => l.text))} → ${JSON.stringify(s)} の ${word}`);
        }
        // 他の通貨の印のある行にしか無い語（Pasta・Fish・김밥 など）を含まない
        for (const line of foreign) {
          for (const word of normalizeRecognizedText(line.text).split(/\s+/).filter((w) => /[A-Za-z\u3040-\u9fff\uac00-\ud7af\u0e00-\u0e7f]{3,}/.test(w))) {
            if (allowed.some((l) => normalizeRecognizedText(l.text).includes(word))) continue;
            ok(!s.includes(word), `${local} ${s} に他の通貨の行の語 ${word}`);
          }
        }
      }
      // 価格の行の額も、他の通貨の印のない行のもの
      for (const entry of entries) {
        if (entry.kind !== 'price') continue;
        ok(allowed.some((line) => extractConfidentPriceCandidates(line.text, local).map(Number).includes(entry.amount)), `${local} 額 ${entry.amount}`);
      }
    }
  }
  equal(frames, 21000);
  ok(foreignInScreens > 5000 && sentCount > 5000, `${foreignInScreens} ${sentCount}`);
  t.diagnostic(`スマートカメラ ランダムな画面 ${frames} 枚・他の通貨の行 ${foreignInScreens} 行・送る文 ${sentCount} 件・他の通貨の行に由来する文 0`);
});

test('検品 U1b-1：カメラ翻訳（翻訳タブ）の価格の組み立ても、他の通貨の印のある行を品名にしない', () => {
  const live = strip(read('../components/live-text/LiveTranslationCamera.tsx'));
  ok(/buildTranslationPriceEntries\(\s*excludeForeignCurrencyLines\(tracked, currency, TRANSLATION_TAB_MARKER_OPTIONS\),/.test(live), 'カメラ翻訳は翻訳タブの厳しさで行を外す');
  const lines = [screenLine('a', 'Pasta €12.50', 0.45), screenLine('b', '$9.99', 0.51)];
  const opts = { maxEntries: 8, maxTextLength: 80, minHits: 2, visibleRegion: { x: 0, y: 0, width: 1, height: 1 }, imageSize: { width: 1000, height: 1000 } };
  const price = (value) => extractTranslationPrices(value, 'USD', (v) => extractConfidentPriceCandidates(v, 'USD'));
  const without = core.buildTranslationPriceEntries(lines, price, opts);
  equal(without[0].label, 'Pasta €12.50', '前提：外さないと品名になる');
  const entries = core.buildTranslationPriceEntries(excludeForeignCurrencyLines(lines, 'USD', TRANSLATION_TAB_MARKER_OPTIONS), price, opts);
  deepEqual(entries.map((e) => [e.amounts, e.label]), [[[9.99], null]]);
});

test('自分の通貨の値札は、3つの入口とも今と同じ額を出す（7通貨）', () => {
  const own = [['USD', 'Classic Burger $12.50', 12.5], ['EUR', 'Pasta 11,80 €', 11.8], ['KRW', '불고기 18,000원', 18000], ['THB', 'ข้าวผัด 120 บาท', 120], ['TWD', '牛肉麵 NT$180', 180], ['GBP', 'Fish £12.50', 12.5], ['JPY', 'ラーメン ¥980', 980], ['TWD', '$180', 180]];
  for (const [local, text, amount] of own) {
    deepEqual(mainCameraCandidates(text, local), extractPriceCandidates(text, local), `候補 ${local}:${text}`);
    ok(mainCameraCandidates(text, local).length > 0, `候補 ${local}:${text}`);
    deepEqual(smartCameraPriceAmounts(text, local), oldSmartCameraPriceAmounts(text, local), `スマートカメラ ${local}:${text}`);
    deepEqual(smartCameraPriceAmounts(text, local), [amount], `スマートカメラ ${local}:${text}`);
  }
});

// ─── 強い印・弱い印（検品 U1b-2） ─────────────────────────────────────────────────

test('強い印・弱い印の表：記号・記号を含む形・数字に接した 円・원・บาท は強い。コード（33通貨）・Ft・RM・Rs・kr・Rp・zł・Kč・単独の 元・baht の語は弱い', () => {
  const weakOf = (text) => lineCurrencyMarkers(text).map((m) => m.weak);
  // 強い：通貨の記号（1文字）・記号を含む形
  for (const text of ['€12.50', '₩12,000', '฿120', '£4.99', '₹120', '₫50,000', '₱120', '₺120', '₪120', '$9.99', '¥1,280', 'US$ 8.50', 'HK$ 12.50', 'NT$120', 'S$12.50', 'A$12.50', 'CA$12.50', 'R$12.50', 'CN¥88', 'E£120']) {
    ok(weakOf(text).length > 0 && weakOf(text).every((w) => w === false), `強い ${text}`);
  }
  for (const text of ['1,280円', '12,000원', '120 บาท']) deepEqual(weakOf(text), [false], `強い ${text}`);
  // 弱い：コード（33通貨・数字に接した形）
  for (const code of CURRENCY_CODES) deepEqual(weakOf(`${code} 12`), [true], `弱い ${code} 12`);
  for (const text of ['120 baht', 'Ft 120', '1200 Ft', 'RM 12.50', '12 Rs', '25 kr', 'Rp 25.000', '12 zł', '120 Kč', '元 120', '120元']) deepEqual(weakOf(text), [true], `弱い ${text}`);
  // 表の3つ目が強さ（円・원・บาท だけ強い）
  const strengths = Object.fromEntries(PRICE_MARKER_ADJACENT.map(([token, , strength]) => [token, strength]));
  deepEqual(Object.entries(strengths).filter(([, v]) => v === 'strong').map(([k]) => k).sort(), [String.fromCharCode(0x5186), '원', 'บาท'].sort());
  equal(Object.keys(strengths).length, 11);
});

/** 検品者の例（すべて名前つき）：旅行の通貨・行・今の規則で隠れるか（true＝隠す）。「今公開中」＝ 4f42394 の翻訳タブ（メインカメラ・スマートカメラは印を見ない） */
const WEAK_EXAMPLES = [
  // [旅行の通貨, 行, 隠す(新), 4f42394 の翻訳タブが隠していたか]
  ['USD', '6 Ft HDMI Cable $12.99', false, false],
  ['USD', 'TRY 2 FOR $5', false, false],
  ['USD', 'BUY 2 TRY 1 FREE $9.99', false, false],
  ['GBP', '6 Ft cable £9.99', false, false],
  ['GBP', 'TRY 2 £5', false, false],
  ['JPY', '元 1,000円', false, true],
  ['JPY', '元1,000円→800円', false, true],
  ['JPY', '3元豚 1,480円', false, true],
  ['JPY', '免税 ¥1,280 (USD 8.50)', false, true],
  ['JPY', 'USD OK ¥1,200', false, true],
  ['USD', 'RM 12 Deluxe $189', false, false],
  ['USD', '12 Rs Burger $9', false, false],
  ['USD', 'CAD 2 drawings $15', false, false],
  ['USD', 'baht bowl $9', false, true],
  ['KRW', 'KR 2 3,000원', false, false],
  // 受け入れる残る危険：自分の印と弱い印が並ぶ2つの通貨の値札（弱い印の側の数字も候補に出る。今公開中と同じ）
  ['USD', 'CAD 15 / $12', false, false],
  ['USD', 'TRY 250 ($8)', false, false],
  // 自分の印が無い行は、弱い印も隠す（今公開中のメインカメラ・スマートカメラは出していた）
  ['USD', 'PHP 7 Hosting', true, false],
  ['USD', 'CHF 12.50', true, false],
  ['USD', 'SEK 120', true, false],
  ['USD', '1200 Ft', true, false],
  // 強い印は、自分の通貨の印が同じ行にあっても行ごと隠す（設計 §5-2 の④）
  ['JPY', '¥1,100 (US$7.50)', true, true],
];

test('検品 U1b-2：語と衝突しやすい弱い印は、同じ行に自分の通貨の印が数字に接して付いていれば印とみなさず、無ければ隠す。強い印は自分の印があっても隠す（名前つきの22行）', () => {
  equal(WEAK_EXAMPLES.length, 22);
  for (const [local, text, hides] of WEAK_EXAMPLES) {
    equal(lineHasForeignCurrencyMarker(text, local), hides, `${local}:${text}`);
  }
});

test('検品 U1b-2：隠さない行は、メインカメラの候補・スマートカメラの価格の行・翻訳タブの額が、印の検査を入れない時（今公開中のメインカメラ・スマートカメラ）と同じ。隠す行は3つとも空', () => {
  for (const [local, text, hides] of WEAK_EXAMPLES) {
    if (hides) {
      deepEqual(mainCameraCandidates(text, local), [], `候補 ${local}:${text}`);
      deepEqual(smartCameraPriceAmounts(text, local), [], `スマートカメラ ${local}:${text}`);
      deepEqual(translationTabAmounts(text, local), [], `翻訳タブ ${local}:${text}`);
    deepEqual(translationTabAmountsPlain(text, local), [], `翻訳タブ（extractPriceCandidates）${local}:${text}`);
      continue;
    }
    deepEqual(mainCameraCandidates(text, local), extractPriceCandidates(text, local), `候補 ${local}:${text}`);
    deepEqual(smartCameraPriceAmounts(text, local), oldSmartCameraPriceAmounts(text, local), `スマートカメラ ${local}:${text}`);
    ok(extractPriceCandidates(text, local).length > 0, `候補が出る ${local}:${text}`);
    ok(smartCameraPriceAmounts(text, local).length > 0, `スマートカメラが出る ${local}:${text}`);
    // 翻訳タブは変更前（4f42394）より悪くしない：旧が隠していた行（7通貨のコード・baht・NTD・数字に接した 元）は隠れたまま。旧が出していた行は出る
    const tabShows = !oldHides(text, local);
    equal(translationTabAmounts(text, local).length > 0, tabShows, `翻訳タブ ${local}:${text}`);
    equal(translationTabAmountsPlain(text, local).length > 0, tabShows, `翻訳タブ（extractPriceCandidates）${local}:${text}`);
  }
});

test('検品 N-1：今公開中（4f42394）と比べて悪くならない。翻訳タブは旧が隠していた行（元・円・USD の語で）を隠したまま。今公開中のメインカメラ・スマートカメラは印を見ずに出していたので、出る行は変わらない', () => {
  const newlyShownInTab = [];
  for (const [local, text, , oldTabHid] of WEAK_EXAMPLES) {
    equal(oldHides(text, local), oldTabHid, `4f42394 の翻訳タブ ${local}:${text}`);
    if (oldTabHid && translationTabAmounts(text, local).length > 0) newlyShownInTab.push(`${local}:${text}`);
  }
  deepEqual(newlyShownInTab, [], '旧が隠していた行を、翻訳タブが新しく出す');
});

test('検品 U1b-2：2つの通貨の行の全組（自分の印 × 他の通貨の印・33×33）。強い印は行ごと隠し、弱い印は自分の印が数字に接して同じ行にあれば隠さない', (t) => {
  let total = 0;
  let hidStrong = 0;
  let shownWeak = 0;
  const wrong = [];
  for (const own of CURRENCY_CODES) {
    const ownSamples = [{ text: `${own} 12.50`, owners: [own] }, ...samplesOf(own).slice(0, 2).filter((s) => s.owners.includes(own))];
    for (const foreignCode of CURRENCY_CODES) {
      if (foreignCode === own) continue;
      for (const sample of samplesOf(foreignCode)) {
        if (sample.owners.length === 0 || sample.owners.includes(own)) continue; // 持ち主に自分が入る共有の記号・印でない物は他の通貨の印ではない
        const isCode = sample.text.startsWith(foreignCode) || sample.text.endsWith(foreignCode);
        const letterOnlySymbol = /^[A-Za-zÀ-ɏ]+$/.test(CURRENCY_TABLE[foreignCode].symbol);
        const weak = isCode || letterOnlySymbol;
        for (const mine of ownSamples) {
          total += 1;
          const line = `${sample.text} / ${mine.text}`;
          const got = lineHasForeignCurrencyMarker(line, own);
          const expected = !weak; // 自分の印（数字に接している）が同じ行にあるので、弱い印だけなら隠さない
          if (got !== expected) wrong.push(`${own}:${line} got=${got}`);
          if (weak && !got) shownWeak += 1;
          if (!weak && got) hidStrong += 1;
        }
      }
    }
  }
  deepEqual(wrong, []);
  ok(total > 8000 && hidStrong > 1000 && shownWeak > 1000, `${total} ${hidStrong} ${shownWeak}`);
  t.diagnostic(`2つの通貨の行 ${total} 件：強い印で隠す ${hidStrong}・弱い印で隠さない ${shownWeak}・食い違い 0`);
});

test('検品 U1b-2：自分の印が数字に接していない時は、弱い印も隠す（自分のコードが語として行にあるだけ・記号が数字から離れている）', () => {
  equal(lineHasForeignCurrencyMarker('Price in USD: CHF 12.50', 'USD'), true, 'USD の語はあるが数字に接していない（自分の印として数えない）');
  equal(lineHasForeignCurrencyMarker('CHF 12.50, USD OK', 'USD'), true, '自分のコードが数字に接していない');
  equal(lineHasForeignCurrencyMarker('CHF 12.50 USD', 'USD'), false, '12.50 USD は数字に接した USD（自分の印）');
  equal(lineHasForeignCurrencyMarker('SEK 120, $ off', 'USD'), true, '$ が数字に接していない');
  equal(lineHasForeignCurrencyMarker('SEK 120 $5', 'USD'), false);
});

test('検品 U1b-2：コードが数字に付いた形（USD12.50・12.50USD・EUR12 など）は今は価格の解析が取らないので、3つの入口の出力が空であることを固定する（後で解析を変えた時に漏れが分かるように）', () => {
  const CASES = [['JPY', 'USD1,200'], ['JPY', '1,200USD'], ['JPY', 'Tour USD1200'], ['USD', 'EUR12'], ['USD', 'EUR 12'], ['USD', '12EUR'], ['KRW', 'JPY1280'], ['JPY', 'KRW12000'], ['JPY', 'THB120'], ['GBP', 'USD12.50'], ['EUR', 'USD12.50'], ['USD', 'GBP12'], ['THB', 'USD12'], ['TWD', 'USD12'], ['TWD', 'USD 12'], ['JPY', 'USD 1,200'], ['JPY', 'USD12.50'], ['JPY', '12.50USD']];
  for (const [local, text] of CASES) {
    deepEqual(mainCameraCandidates(text, local), [], `候補 ${local}:${text}`);
    deepEqual(smartCameraPriceAmounts(text, local), [], `スマートカメラ ${local}:${text}`);
    deepEqual(translationTabAmounts(text, local), [], `翻訳タブ ${local}:${text}`);
    deepEqual(translationTabAmountsPlain(text, local), [], `翻訳タブ（extractPriceCandidates）${local}:${text}`);
  }
});

// ─── blankForeignCurrencyLines ─────────────────────────────────────────────────

test('blankForeignCurrencyLines：他の通貨の印のある行だけを同じ長さの空白にする（行の数・改行・長さは保つ。他の行はそのまま）', () => {
  const multi = 'CHEESE BURGER\n¥1,280\nUS$ 8.50\n税込';
  const blanked = blankForeignCurrencyLines(multi, 'JPY');
  equal(blanked, 'CHEESE BURGER\n¥1,280\n        \n税込');
  equal(blanked.length, multi.length);
  equal(blanked.split('\n').length, multi.split('\n').length);
  deepEqual(extractPriceCandidates(blanked, 'JPY'), extractPriceCandidates(multi, 'JPY'));
  // 印の無い文はそのまま（同じ文字列）
  for (const text of ['', '12.50', 'Total\n12.50\n', 'CHEESE\nBAR 12.50']) equal(blankForeignCurrencyLines(text, 'USD'), text);
  // 全部の行が他の通貨なら、全部が空白（空行は空行のまま）
  equal(blankForeignCurrencyLines('€1\n\n£2', 'USD'), '  \n\n  ');
});

// ─── 静的な検査 ──────────────────────────────────────────────────────────────────

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test('静的：全部の入口が同じ関数を通る（メインカメラの候補・スマートカメラ・翻訳タブ）。メモの候補・OCR 比較の道具・価格の解析は変えない', () => {
  const index = strip(read('../app/(tabs)/index.tsx'));
  ok(/prices: extractPriceCandidates\(blankForeignCurrencyLines\(raw, readCurrency\), readCurrency\),/.test(index), 'メインカメラの価格の候補');
  ok(/memoLines: extractMemoLines\(raw, readCurrency\),/.test(index), 'メモの候補は今のまま raw');
  ok(/import \{ blankForeignCurrencyLines \} from '@\/lib\/live-text-core';/.test(index));
  // extractPriceCandidates( の呼び出しは候補の1か所だけで、第1引数は必ず印を通した文字列
  const calls = [...index.matchAll(/extractPriceCandidates\(([^,)]+)/g)].map((m) => m[1]);
  deepEqual(calls.filter((c) => !c.startsWith('blankForeignCurrencyLines(')), [], '印を通さない extractPriceCandidates( の呼び出し');
  const layer = strip(read('../components/live-text/SmartCameraLayer.tsx'));
  ok(/buildSmartCameraEntries\(excludeForeignCurrencyLines\(tracked, currency\), \(text\) => extractConfidentPriceCandidates\(text, currency(?:, \{ \.\.\.evidence, firstOnly: true \})?\)/.test(layer), 'スマートカメラ');
  equal(layer.includes('lineHasForeignCurrencyMarker'), false, '層は行を外す関数だけを使う');
  const coreSrc = strip(read('./live-text-core.ts'));
  ok(/export function extractTranslationPrices[\s\S]*?if \(lineHasForeignCurrencyMarker\(text, tripCurrency, TRANSLATION_TAB_MARKER_OPTIONS\)\) return \[\];/.test(coreSrc), '翻訳タブ（カメラ翻訳・写真翻訳）は翻訳タブの厳しさ');
  equal(count(coreSrc, /legacyAlwaysForeign: true/g), 1, '厳しさの指定は1か所');
  // メインカメラ・スマートカメラの入口は厳しさを付けない
  equal(index.includes('TRANSLATION_TAB_MARKER_OPTIONS') || index.includes('legacyAlwaysForeign'), false);
  equal(layer.includes('TRANSLATION_TAB_MARKER_OPTIONS') || layer.includes('legacyAlwaysForeign'), false);
  // OCR 比較の道具（開発版）は価格の解析そのものを比べるので印の検査を挟まない・価格の解析は変えない
  equal(read('../utils/ocr-benchmark.ts').includes('ForeignCurrency'), false);
  equal(read('../utils/extract-prices.ts').includes('ForeignCurrency'), false);
});

test('静的：旧い印の検査（detectCurrencyMarkers）は src に無い。live-text-core.ts の import は品名の印の表の 1 つだけ・後読みの正規表現を使わない', () => {
  const name = 'detect' + 'CurrencyMarkers';
  const hits = walk(SRC)
    .filter((p) => !/\.test\./.test(p) && readFileSync(p, 'utf8').includes(name))
    .map((p) => relative(SRC, p).split(sep).join('/'));
  deepEqual(hits, []);
  const raw = read('./live-text-core.ts');
  deepEqual(raw.replace(/\r\n/g, '\n').match(/^\s*import\s.*$/gm)?.map((l) => l.trim()), [
    "import { isSpecCurrency, specColonText, stripSpecPriceMarks } from '../utils/price-reading-spec';",
  ]);
  const code = strip(raw);
  equal(code.includes('(?<'), false, '後読みを使っている');
});

test('日本語の直書き：印の表の円・元・全角の記号は文字の番号で書いている（画面に出ない値で、日本語の直書きの基準値を増やさない）', () => {
  const code = strip(read('./live-text-core.ts'));
  const block = code.slice(code.indexOf('export const PRICE_MARKER_PREFIXED'), code.indexOf('export function lineCurrencyMarkerOwners'));
  equal(/[぀-ヿ一-鿿＀-￯]/.test(block), false);
  equal(PRICE_MARKER_SINGLE[String.fromCharCode(0xffe5)] !== undefined, true);
});

// ─── N-1：翻訳タブは変更前（4f42394）より悪くしない ─────────────────────────────────

/** 数える（静的な検査用） */
function count(text, re) {
  return (text.match(re) ?? []).length;
}

test('N-1：検品者の5行（翻訳タブで他の通貨の額が現地通貨の額として出ていた）は、翻訳タブでは隠れる。メインカメラの候補・スマートカメラは今の決め（弱い印は自分の印があれば隠さない）のまま', () => {
  const ROWS = [['USD', '$12.00 (EUR 11.50)'], ['KRW', '₩12,000 (JPY 1,300)'], ['GBP', 'EUR 14 £12'], ['THB', 'USD 4 ฿120'], ['USD', '$12 / 8.50 元']];
  for (const [local, text] of ROWS) {
    equal(oldHides(text, local), true, '4f42394 の翻訳タブは隠していた ' + text);
    equal(lineHasForeignCurrencyMarker(text, local, TRANSLATION_TAB_MARKER_OPTIONS), true, text);
    deepEqual(translationTabAmounts(text, local), [], '翻訳タブ ' + local + ':' + text);
    deepEqual(translationTabAmountsPlain(text, local), [], '翻訳タブ（extractPriceCandidates）' + local + ':' + text);
    // メインカメラ・スマートカメラは今のまま（弱い印は自分の印があれば隠さない）
    equal(lineHasForeignCurrencyMarker(text, local), false, text);
    deepEqual(mainCameraCandidates(text, local), extractPriceCandidates(text, local), '候補 ' + text);
    deepEqual(smartCameraPriceAmounts(text, local), oldSmartCameraPriceAmounts(text, local), 'スマートカメラ ' + text);
  }
});

/** 旧の集合（変更前の翻訳タブが印として見ていた物）のうち、翻訳タブでも旧と同じに隠す形／新のまま出す形 */
const TAB_SAME_AS_OLD = [
  // [旅行, 行]：旧と同じに隠す（他の通貨の額が現地通貨として出る危険がある形）
  ['USD', 'EUR 4 $12'], ['USD', 'eur 4 $12'], ['USD', '$12 (EUR 11.50)'], ['USD', '$12 / eur 11'], ['KRW', '₩12,000 (JPY 1,300)'], ['GBP', 'EUR 14 £12'],
  ['THB', 'USD 4 ฿120'], ['THB', '฿120 (USD 3)'], ['USD', '$12 / 8.50 元'], ['USD', '元 8.50 / $12'], ['USD', '$12 / 8.50元'], ['KRW', '₩12,000 / NTD 80'], ['KRW', '₩12,000 / TWD 80'],
  ['JPY', '元 1,000円'], ['JPY', '元1,000円→800円'], ['JPY', '3元豚 1,480円'], ['JPY', '免税 ¥1,280 (USD 8.50)'], ['JPY', 'USD OK ¥1,200'], ['USD', 'baht bowl $9'],
];
const TAB_STAYS_NEW = [
  // [旅行, 行]：数字に接していない 元・円・원・บาท（語の一部）。旧は隠していたが、翻訳タブでも出す（U1b の良い所）
  ['USD', '地元 $90'], ['JPY', '元祖ラーメン 980円'], ['JPY', '地元産 1,280円'], ['JPY', '元気セット ¥1,100'], ['JPY', '元町店 ¥500'], ['KRW', '元祖 김밥 3,000원'],
  ['JPY', '회원 할인 ¥1,000'], ['JPY', '병원 앞 1,200円'], ['USD', 'บาทเดียว 60'], ['EUR', 'บาทเดียว 60'],
  // 旧が見ていなかった弱い印：変更前も出していた（変わらない）
  ['USD', 'CAD 15 / $12'], ['USD', 'TRY 250 ($8)'], ['USD', '6 Ft HDMI Cable $12.99'], ['USD', 'RM 12 Deluxe $189'], ['GBP', 'TRY 2 £5'], ['KRW', 'KR 2 3,000원'],
];

test('N-1：翻訳タブで「旧と同じに隠す形」と「新のまま出す形」の表', () => {
  for (const [local, text] of TAB_SAME_AS_OLD) {
    equal(oldHides(text, local), true, '旧は隠す ' + local + ':' + text);
    deepEqual(translationTabAmounts(text, local), [], local + ':' + text);
    deepEqual(translationTabAmountsPlain(text, local), [], local + ':' + text);
  }
  const regressed = [];
  for (const [local, text] of TAB_STAYS_NEW) {
    if (lineHasForeignCurrencyMarker(text, local, TRANSLATION_TAB_MARKER_OPTIONS)) regressed.push('隠す ' + local + ':' + text);
    // 価格の解析が額を取れない行（บาทเดียว 60：通貨の語だけの行）は、隠さないことだけ確かめる
    else if (!text.includes('บาท') && (translationTabAmounts(text, local).length === 0 || translationTabAmountsPlain(text, local).length === 0)) regressed.push('出ない ' + local + ':' + text);
  }
  deepEqual(regressed, [], '新のまま出す形が隠れた');
  // 地元・元祖などは旧は隠していた（良くなった所）。他は旧も出していた
  const oldHidden = TAB_STAYS_NEW.filter(([local, text]) => oldHides(text, local)).length;
  equal(oldHidden, 10);
});

test('N-1 合格の線 (a)：翻訳タブの入口で、自分の印＋他の通貨の弱い印が並ぶ全組（33通貨の自分の印 × 弱い印 × 並びの形）のうち、旧（変更前の翻訳タブ）が隠していた組は、2つの抽出のどちらでも空', (t) => {
  const WEAK = [...CURRENCY_CODES, 'usd', 'eur', 'gbp', 'baht', 'NTD', cpOf(0x5143), 'Ft', 'RM', 'Rs', 'kr', 'Rp', 'Kč', 'zł'];
  const NUMS = ['4', '8.50', '1,200'];
  // ブラジルの自分の印 `R$` も同じ（値札の読み取りを開けた＝H-X74）
  const DOLLAR_OPENED = new Set(['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN', 'BRL']);
  let n = 0;
  let oldHidden = 0;
  let shownNotInOld = 0;
  const bad = [];
  for (const own of CURRENCY_CODES) {
    const ownForms = [...new Set(samplesOf(own).filter((x) => x.owners.includes(own)).map((x) => x.text))].slice(0, 3);
    for (const mark of WEAK) {
      // 旧の検査は `$` を米ドル（台湾の旅行は台湾ドル）の印とみなしていた。値札の読み取りを開けた `$` の通貨（GX-19）は、
      // 自分の `$` の値札を出すのが正しいので、旧の判定から `$` を除いて、語とコードの規則だけを比べる。
      // 香港ドルは `元` も自分の印（旧は台湾ドルの印とみなしていた）
      const forOld = (line) => {
        const noDollar = DOLLAR_OPENED.has(own) ? line.replace(/\$/g, ' ') : line;
        return own === 'HKD' ? noDollar.replaceAll(cpOf(0x5143), ' ') : noDollar;
      };
      for (const ownText of ownForms) {
        for (const num of NUMS) {
          for (const line of [mark + ' ' + num + ' ' + ownText, ownText + ' ' + mark + ' ' + num, mark + ' ' + num + ' / ' + ownText, num + ' ' + mark + ' ' + ownText, ownText + ' (' + mark + ' ' + num + ')', mark + num + ' ' + ownText, ownText + ' / ' + num + ' ' + mark]) {
            n += 1;
            const a = translationTabAmounts(line, own);
            const b = translationTabAmountsPlain(line, own);
            if (oldHides(forOld(line), own)) {
              oldHidden += 1;
              if (a.length > 0 || b.length > 0) bad.push(own + ':' + line);
            } else if (a.length > 0) shownNotInOld += 1;
          }
        }
      }
    }
  }
  deepEqual(bad.slice(0, 10), [], '旧が隠していた組を翻訳タブが出す');
  ok(n > 90000 && oldHidden > 10000, n + ' ' + oldHidden);
  t.diagnostic('N-1 (a)：翻訳タブ ' + n + ' 組・旧が隠していた ' + oldHidden + ' 組・うち新が出す 0・（旧が隠さず新が出す ' + shownNotInOld + ' 組。旧も出していた）');
});

test('N-1：翻訳タブの厳しさは、メインカメラ・スマートカメラの出力を変えない（弱い印は自分の印があれば隠さない）。自分の通貨の値札は厳しさに関わらず隠さない', () => {
  // 厳しさあり／なしで違うのは、旧の集合の弱い印が同じ行にある時だけ
  const STRICT = TRANSLATION_TAB_MARKER_OPTIONS;
  for (const own of CURRENCY_CODES) {
    for (const x of samplesOf(own)) {
      if (!x.owners.includes(own)) continue;
      equal(lineHasForeignCurrencyMarker(x.text, own, STRICT), false, '自分の印 ' + own + ':' + x.text);
    }
  }
  for (const [local, text] of WEAK_EXAMPLES_MAIN_SMART()) {
    equal(blankForeignCurrencyLines(text, local), text, text);
  }
});
function WEAK_EXAMPLES_MAIN_SMART() {
  return [['USD', '6 Ft HDMI Cable $12.99'], ['USD', 'CAD 15 / $12'], ['JPY', '免税 ¥1,280 (USD 8.50)'], ['JPY', '元 1,000円'], ['USD', '$12 / 8.50 元'], ['GBP', 'EUR 14 £12']];
}
function cpOf(code) {
  return String.fromCharCode(code);
}

test('N-1 (b)：翻訳タブの厳しさでも、旧が隠していて新が出す行（数字に接していない 元・円・원・บาท の語）は品書きの見本×7通貨で同じ14件のまま。旧が出していて新が新しく隠す行は 0 から増えない（弱い印の厳しさは旧の集合だけ）', () => {
  const shown = [];
  const hiddenNow = [];
  for (const local of SEVEN) {
    for (const line of Object.values(MENU_SAMPLES).flat()) {
      const before = oldHides(line, local);
      const after = lineHasForeignCurrencyMarker(line, local, TRANSLATION_TAB_MARKER_OPTIONS);
      if (before && !after) shown.push(local + ':' + line);
      if (!before && after) hiddenNow.push(local + ':' + line);
    }
  }
  equal(shown.length, 14);
  // 厳しさなしと同じ集合（品書きの見本には旧の集合の弱い印が2つの通貨の行で並ぶ行が無い）
  const mild = [];
  for (const local of SEVEN) {
    for (const line of Object.values(MENU_SAMPLES).flat()) {
      if (oldHides(line, local) && !lineHasForeignCurrencyMarker(line, local)) mild.push(local + ':' + line);
    }
  }
  deepEqual(shown.sort(), mild.sort());
  deepEqual(hiddenNow, []);
});
