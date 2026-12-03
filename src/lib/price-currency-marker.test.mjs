/**
 * 値札の通貨の印（`live-text-core.ts` の `lineHasForeignCurrencyMarker`・`blankForeignCurrencyLines`・GX-09 U1b・設計書 §4-7・§6-7）。
 *
 * 守ること：
 * - 自分の通貨の値札を隠さない（33×33×4つの書き方で 0）／他の通貨の一意の印を見逃さない（0。ZAR の `R` は印にしない）
 * - 複数の通貨が使う記号（`$`・`¥`・`£`）は、その記号を使う通貨のどれかが旅行の通貨なら隠さない（曖昧な印では隠さない）
 * - 数字に接していない「元」「円」「원」「บาท」・`R2`・`6 ft` などは印にしない（品書きの見本で候補の差 0）
 * - 全部の入口（メインカメラの候補・スマートカメラ・翻訳タブ）が同じ関数を通る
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
  lineHasForeignCurrencyMarker,
  blankForeignCurrencyLines,
  extractTranslationPrices,
  buildSmartCameraEntries,
  DEFAULT_SMART_CAMERA_OPTIONS,
} = core;

const SRC = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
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
const smartCameraPriceAmounts = (text, currency) =>
  buildSmartCameraEntries(trackedLine(text), (value) => (lineHasForeignCurrencyMarker(value, currency) ? [] : extractConfidentPriceCandidates(value, currency)), SMART_OPTIONS)
    .filter((entry) => entry.kind === 'price')
    .map((entry) => entry.amount);
/** 今のスマートカメラ（印を見ない） */
const oldSmartCameraPriceAmounts = (text, currency) =>
  buildSmartCameraEntries(trackedLine(text), (value) => extractConfidentPriceCandidates(value, currency), SMART_OPTIONS)
    .filter((entry) => entry.kind === 'price')
    .map((entry) => entry.amount);
const mainCameraCandidates = (raw, currency) => extractPriceCandidates(blankForeignCurrencyLines(raw, currency), currency);
const translationTabAmounts = (text, currency) => extractTranslationPrices(text, currency, (value) => extractPriceCandidates(value, currency));

test('§1-5b の表の行（取り違えの実例17行）：メインカメラの価格の候補・スマートカメラの価格の行（額と換算）・翻訳タブの額が出ない（今は出ていた。スマートカメラでは文字の行に変わる場合がある）', () => {
  let wasShown = 0;
  for (const [local, text] of SECTION_1_5B) {
    deepEqual(mainCameraCandidates(text, local), [], `候補 ${local}:${text}`);
    deepEqual(smartCameraPriceAmounts(text, local), [], `スマートカメラ ${local}:${text}`);
    deepEqual(translationTabAmounts(text, local), [], `翻訳タブ ${local}:${text}`);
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
  }
});

const smartCameraKinds = (text, currency) =>
  buildSmartCameraEntries(trackedLine(text), (value) => (lineHasForeignCurrencyMarker(value, currency) ? [] : extractConfidentPriceCandidates(value, currency)), SMART_OPTIONS).map((entry) => entry.kind);

test('スマートカメラ：他の通貨の印のある行は「価格の行」にならない。英字が残る行（HK$・CHF・RM）は文字の行に変わるが、層はその文を翻訳に出さない（外へ送る文を増やさない）', () => {
  const asText = [];
  for (const [local, text] of SECTION_1_5B.concat(MIXED)) {
    const kinds = smartCameraKinds(text, local);
    ok(!kinds.includes('price'), `${local}:${text}`);
    if (kinds.includes('text')) asText.push(`${local}:${text}`);
  }
  // 今は価格の行だった行のうち、文字の行に変わるのは、他の通貨の記号の英字（HK・CHF・RM）が残る5行だけ
  deepEqual(asText.sort(), ['JPY:HK$ 1,280', 'TWD:HK$ 120', 'USD:CHF 12.50', 'USD:HK$ 12.50', 'USD:RM 12.50'].sort());
  // 層は、他の通貨の印のある文字の行を翻訳の対象にしない（静的）
  const layer = strip(read('../components/live-text/SmartCameraLayer.tsx'));
  ok(/\.filter\(\(entry\) => entry\.kind === 'price' \|\| !lineHasForeignCurrencyMarker\(entry\.text, currency\)\)\s*\.map\(\(entry\) => \(entry\.kind === 'price' \? entry\.label : entry\.text\)\)/.test(layer), '翻訳の対象から外す');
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
  ok(/memoLines: extractMemoLines\(raw\),/.test(index), 'メモの候補は今のまま raw');
  ok(/import \{ blankForeignCurrencyLines \} from '@\/lib\/live-text-core';/.test(index));
  // extractPriceCandidates( の呼び出しは候補の1か所だけで、第1引数は必ず印を通した文字列
  const calls = [...index.matchAll(/extractPriceCandidates\(([^,)]+)/g)].map((m) => m[1]);
  deepEqual(calls.filter((c) => !c.startsWith('blankForeignCurrencyLines(')), [], '印を通さない extractPriceCandidates( の呼び出し');
  const layer = strip(read('../components/live-text/SmartCameraLayer.tsx'));
  ok(/\(text\) => \(lineHasForeignCurrencyMarker\(text, currency\) \? \[\] : extractConfidentPriceCandidates\(text, currency\)\)/.test(layer), 'スマートカメラ');
  const coreSrc = strip(read('./live-text-core.ts'));
  ok(/export function extractTranslationPrices[\s\S]*?if \(lineHasForeignCurrencyMarker\(text, tripCurrency\)\) return \[\];/.test(coreSrc), '翻訳タブ（カメラ翻訳・写真翻訳）');
  // OCR 比較の道具（開発版）は価格の解析そのものを比べるので印の検査を挟まない・価格の解析は変えない
  equal(read('../utils/ocr-benchmark.ts').includes('ForeignCurrency'), false);
  equal(read('../utils/extract-prices.ts').includes('ForeignCurrency'), false);
});

test('静的：旧い印の検査（detectCurrencyMarkers）は src に無い。live-text-core.ts は import を1つも持たず、後読みの正規表現を使わない', () => {
  const name = 'detect' + 'CurrencyMarkers';
  const hits = walk(SRC)
    .filter((p) => !/\.test\./.test(p) && readFileSync(p, 'utf8').includes(name))
    .map((p) => relative(SRC, p).split(sep).join('/'));
  deepEqual(hits, []);
  const raw = read('./live-text-core.ts');
  equal(/^\s*import\s/m.test(raw), false, 'import の行がある（hook なしで直接読む試験が落ちる）');
  const code = strip(raw);
  equal(code.includes('(?<'), false, '後読みを使っている');
});

test('日本語の直書き：印の表の円・元・全角の記号は文字の番号で書いている（画面に出ない値で、日本語の直書きの基準値を増やさない）', () => {
  const code = strip(read('./live-text-core.ts'));
  const block = code.slice(code.indexOf('export const PRICE_MARKER_PREFIXED'), code.indexOf('export function lineCurrencyMarkerOwners'));
  equal(/[぀-ヿ一-鿿＀-￯]/.test(block), false);
  equal(PRICE_MARKER_SINGLE[String.fromCharCode(0xffe5)] !== undefined, true);
});
