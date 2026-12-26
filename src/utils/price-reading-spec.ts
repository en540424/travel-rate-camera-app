/**
 * 追加通貨（GX-19）の値札の読み取り（設計書 `design/gx19-price-reading-design-2026-12.md`）。
 * 既存の 7 通貨はここを通らない。`extract-prices.ts` の入口の門の後ろからだけ呼ぶ。
 *
 * 流れは 1 本：行ごとに数字のまとまりを切り出す → 印を割り当てる（1 つの印は 1 つの数にだけ）→ まとまりごとに 1 回だけ判定する。
 * 値は既定で確かでない。`mayBeConfident`（設計 §2-A）の条件を全部満たした物だけ確かにする。
 * 数字は必ずまとまり全体で読み、読めないまとまりは候補にしない。後読みの正規表現は使わない（Hermes）。
 * 単位 2 の通貨（設計 §13）は、`price-reading-strict.ts` の表に在る条件をもう 1 枚掛ける。
 */

import { bareDashEnds, colonAsDecimal, rewriteLine, STRICT, strictOk, type Strict, type StrictScreen } from './price-reading-strict';
import { lineHasUnitNote, screenEvidence } from './price-unit-note';

type SpecReading = { value: string; uncertain: boolean };

export type PriceReadingSpec = {
  form: 'decimal' | 'integer';
  /** 数の前に書く印 */
  prefix: readonly string[];
  /** 数の後ろに書く印（空白は 0 個以上） */
  suffix: readonly string[];
  /** コード＋`$`・自分の国名＋`$`（その通貨だけを指す前の印） */
  codePrefix: readonly string[];
  /** 自分の国名・略称の後ろの印 */
  countrySuffix: readonly string[];
  /** 空白の 3 桁区切りをつなぐ */
  spaceGroups: boolean;
  /** これ未満は読まない（小数の形は 0 より大） */
  min: number;
  /** これ未満は確かにしない */
  confidentMin: number;
  /** 印つきの上限 */
  max: number;
  /** 倍の語（整数の形だけ）：×1,000 と ×1,000,000 */
  thousandWords: readonly string[];
  millionWords: readonly string[];
};

// 漢字は番号で書く（画面に出ない値が日本語の直書きの検査に数えられないように）
const YUAN = String.fromCharCode(0x5143);
const RENMINBI = String.fromCharCode(0x4eba, 0x6c11, 0x5e01);
/** `块钱`・`块` */
const KUAI = [String.fromCharCode(0x5757, 0x94b1), String.fromCharCode(0x5757)];
/** 港元は数の後ろ、港幣・港币は前（`120港元`・`港幣120`。`港元 100` の形は為替の表にある） */
const HK_DOLLAR_AFTER = String.fromCharCode(0x6e2f, 0x5143);
const HK_DOLLAR_BEFORE = [0x5e63, 0x5e01].map((code) => String.fromCharCode(0x6e2f, code));

/** `₪`・`ILS`・`NIS`・`ש"ח`（`״`・引用符が落ちた形）。前と後ろの両方で受ける */
const SHEKEL_MARKS = ['\u20aa', 'ILS', 'NIS', '\u05e9"\u05d7', '\u05e9\u05f4\u05d7', '\u05e9\u05d7'];
/** ヘブライ文字は大文字小文字が無いので、印の語の境目を別に見る */
const HEBREW = /^[\u05d0-\u05ea]/;

type Extra = Partial<Pick<PriceReadingSpec, 'codePrefix' | 'countrySuffix' | 'spaceGroups' | 'max'>>;

const decimal = (prefix: readonly string[], suffix: readonly string[], extra: Extra = {}): PriceReadingSpec => ({
  form: 'decimal', prefix, suffix, codePrefix: [], countrySuffix: [], spaceGroups: false, min: 0, confidentMin: 0,
  max: 999_999.99, thousandWords: [], millionWords: [], ...extra,
});

const integer = (
  prefix: readonly string[], suffix: readonly string[], thousandWords: readonly string[], millionWords: readonly string[],
): PriceReadingSpec => ({
  form: 'integer', prefix, suffix, codePrefix: [], countrySuffix: [], spaceGroups: true, min: 100, confidentMin: 1_000,
  max: 999_999_999, thousandWords, millionWords,
});

/** 通貨名の無い横線の札（`699:-`・`279,-`）。後ろの印に数えるが、`STRICT` の印ではない（確かにするのは `bareDash` の条件がそろう時だけ） */
const DASH_MARKS = [',-', '.-', ':-', ';-'].flatMap((mark) => [mark, `${mark[0]}\u2013`, `${mark[0]}\u2014`]);
/** 単位 3 の小数の形（小数の記号がコンマ。読み方の違いは `STRICT` の `decimalMark` で分ける） */
const comma = (prefix: readonly string[], suffix: readonly string[]): PriceReadingSpec =>
  decimal(prefix, suffix, { spaceGroups: true, max: 9_999_999.99 });

export const PRICE_READING_SPECS: Readonly<Record<string, PriceReadingSpec>> = {
  AUD: decimal(['A$', 'AU$', '$', 'AUD'], ['AUD', '$'], { codePrefix: ['AUD $', 'AU $'] }),
  CAD: decimal(['CA$', 'C$', '$', 'CAD'], ['$', 'CAD', '$ CAD'], {
    spaceGroups: true, codePrefix: ['CAD $', 'CDN $', 'CAN $', 'CA $'], countrySuffix: ['CDN', 'CAN', 'CANADA', '$ CA', '$ CAN', '$ CANADA'],
  }),
  NZD: decimal(['NZ$', '$', 'NZD'], ['NZD', '$'], { codePrefix: ['NZD $', 'NZ $'] }),
  SGD: decimal(['S$', '$', 'SGD'], ['SGD', '$'], { codePrefix: ['SGD $'] }),
  HKD: decimal(['HK$', '$', 'HKD', ...HK_DOLLAR_BEFORE], ['HKD', '$', YUAN, HK_DOLLAR_AFTER], { codePrefix: ['HKD $', 'HK $'] }),
  MXN: decimal(['MX$', 'MEX$', '$', 'MXN'], ['MXN', '$', 'pesos'], { codePrefix: ['MXN $'] }),
  IDR: integer(['Rp', 'Rp.', 'IDR'], ['IDR', 'rupiah'], ['K', 'rb', 'ribu'], ['jt', 'juta']),
  VND: integer(['₫', 'đ', 'VND', 'VNĐ'], ['₫', 'đ', 'VND', 'VNĐ', 'đồng'], ['K', 'nghìn', 'ngàn'], ['tr', 'triệu']),
  MYR: decimal(['RM', 'MYR'], ['MYR', 'ringgit'], { max: 9_999_999.99 }),
  PHP: decimal(['₱', 'PHP', 'P'], ['PHP', 'pesos', 'peso', 'piso'], { max: 9_999_999.99 }),
  CNY: decimal(['CN\u00a5', '\u00a5', String.fromCharCode(0xffe5), 'RMB', 'CNY', RENMINBI], [YUAN, ...KUAI, 'RMB', 'CNY'], { max: 9_999_999.99 }),
  INR: decimal(['\u20b9', '\u20a8', 'Rs', 'Rs.', 'INR'], ['INR', 'rupees'], { max: 9_999_999.99 }),
  ILS: decimal(SHEKEL_MARKS, SHEKEL_MARKS, { max: 9_999_999.99 }),
  TRY: comma(['\u20ba', 'TRY'], ['\u20ba', 'TL', 'TRY', 'lira']),
  BRL: { ...comma(['R$', 'BRL'], ['BRL', 'reais']), spaceGroups: false },
  SEK: comma(['SEK'], ['kr.', 'kr', 'SEK', 'kronor', ...DASH_MARKS]),
  NOK: comma(['kr.', 'kr', 'NOK'], ['kr.', 'kr', 'NOK', 'kroner', ...DASH_MARKS]),
  DKK: comma(['kr.', 'kr', 'DKK'], ['kr.', 'kr', 'DKK', 'kroner', ...DASH_MARKS]),
  CZK: comma(['Kč', 'CZK'], ['Kč', 'Kc', 'CZK', 'korun', ...DASH_MARKS]),
  PLN: comma(['PLN'], ['zł', 'zl', 'PLN', 'złoty', 'złote', 'złotych', ...DASH_MARKS]),
  HUF: { ...comma(['HUF'], ['Ft', 'HUF', 'forint', ...DASH_MARKS]), form: 'integer', min: 5, confidentMin: 5, max: 999_999_999 },
  CHF: decimal(['CHF', 'SFr.', 'SFr', 'Fr.', 'Fr'], ['CHF', 'SFr.', 'SFr', 'Fr.', 'Fr', 'Franken', 'francs', 'franchi'], { spaceGroups: true, max: 9_999_999.99 }),
  ZAR: decimal(['R', 'ZAR'], ['ZAR', 'rand'], { spaceGroups: true, max: 9_999_999.99 }),
  AED: decimal(['AED', 'Dhs.', 'Dhs', 'Dh.', 'Dh'], ['AED', 'Dhs.', 'Dhs', 'Dh', 'dirhams', 'dirham'], { max: 9_999_999.99 }),
  SAR: decimal(['SAR', 'S.R.', 'SR.', 'SR'], ['SAR', 'S.R.', 'SR', 'riyals', 'riyal'], { max: 9_999_999.99 }),
  EGP: decimal(['EGP', 'E\u00a3', '\u00a3E', 'L.E.', 'L.E', 'LE', '\u00a3'], ['EGP', 'E\u00a3', '\u00a3E', 'L.E.', 'L.E', 'LE', '\u00a3'], { max: 9_999_999.99 }),
};

/** 通貨ごとの全部の印（品名から消す・値札だけの行の判定に使う） */
const allMarks = (spec: PriceReadingSpec): string[] => [
  ...new Set([...spec.prefix, ...spec.codePrefix, ...spec.suffix, ...spec.countrySuffix]),
];

const UNMARKED_DECIMAL_MAX = 9999.99;
/** 印つきで区切りの無い整数部の桁数（小数の形）。これより長いのは番号の恐れ */
const PLAIN_DIGITS_MAX = 5;

/** 自分の印でなければ「他の通貨の印」とみなす記号とコード */
const CURRENCY_SIGNS = ['$', '€', '£', '¥', String.fromCharCode(0xffe5), '₩', String.fromCharCode(0xffe6), '฿', '₫', '₹', '₱', '₺', '₪', YUAN, String.fromCharCode(0x5186), '원', 'บาท'];
const CURRENCY_CODE_LIST = [
  'RMB', 'MOP', 'FJD', 'BND', 'ARS', 'COP', 'CLP', 'KHR', 'LAK', 'AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EGP', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'JPY', 'KRW', 'MXN',
  'MYR', 'NOK', 'NTD', 'NZD', 'PHP', 'PLN', 'SAR', 'SEK', 'SGD', 'THB', 'TRY', 'TWD', 'USD', 'VND', 'ZAR',
];

/** 空白（改行は含まない。NBSP・細い空白を含む） */
const HS = String.raw`[^\S\r\n]`;
const LEADING_HS = new RegExp(`^${HS}*`);
const TRAILING_HS = new RegExp(`${HS}*$`);

/** 英字（大文字小文字のある文字と、結合文字） */
const isLetter = (c: string | undefined): boolean =>
  c !== undefined && c !== '' && (c.toLowerCase() !== c.toUpperCase() || (c >= '\u0300' && c <= '\u036f'));
const isDigit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';

/** 正規表現の中の英字（ベトナム語の文字と結合文字も） */
const LAT = String.raw`A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ`;

const escapeForRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tokenPattern = (token: string): string => token.split(' ').map(escapeForRegExp).join(`${HS}*`);

type Matchers = {
  spec: PriceReadingSpec;
  currency: string;
  /** 長い順（`AU$` を `$` より先に） */
  prefixes: { re: RegExp; needsBoundary: boolean; hebrew: boolean }[];
  suffixes: { re: RegExp; needsBoundary: boolean; alsoPrefix: boolean; hebrew: boolean }[];
  words: { re: RegExp; multiplier: number }[];
  /** `R$` が自分の印（その `$` を外貨の記号に数えない） */
  ownsReal: boolean;
  /** 他の通貨のコード・語（英字の境目つき）が行にある・直前にある・直後にある */
  foreignAnywhere: readonly RegExp[];
  foreignBefore: readonly RegExp[];
  foreignAfter: readonly RegExp[];
  /** `$` の直前・数の直後の他の国名 */
  countryBeforeDollar: RegExp;
  countryAfter: RegExp;
  /** 直前の国名で候補から捨ててよい形 */
  countryDropBeforeDollar: RegExp;
  /** 国名らしい物（小文字・括弧・コロン）。普通の語と区別できないので、確かさを下げるだけ */
  countryHint: RegExp;
  dollarCountry: RegExp | null;
  /** 語の後ろの `CAN $`（`COKE CAN $3.50`）の `CAN` は品名 */
  nounCan: RegExp | null;
  foreignSigns: readonly string[];
  labels: LabelPattern[];
  /** 数ごと・行ごとに作らないように、通貨ごとの正規表現もここに置く */
  wordThenEnd: RegExp | null;
  misreadNext: RegExp;
  priceOnly: RegExp;
  /** 単位 2 の通貨だけの条件 */
  strict: Strict | undefined;
  /** その通貨だけを指す記号の印 */
  symbolMark: RegExp;
  /** 大きさの 1 文字の後ろに自分の印と数が続く */
  sizeNext: RegExp;
  marksBefore: RegExp;
  marksAfter: RegExp;
  /** 単位 3：自分の後ろの印の付いた数で始まる */
  markedNumber: RegExp;
  /** 単位 3：区切りを挟んで、自分の後ろの印の付いた次の額が続く（`85 kr – 110 kr`） */
  nextMarkedAmount: RegExp;
};

/** 数に `$` が付いている時だけ後ろの印になる国名 */
const NEEDS_DOLLAR = /^(?:can|canada)$/i;

/** `$` を分け合う 6 通貨。額が 1 つの行の隣の国名は、この通貨でだけ下げる */
const DOLLAR_CURRENCIES: readonly string[] = ['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN'];

/**
 * 国の名前と略号の表（ここ 1 か所）。own の通貨では自分のラベル。
 * name・adjective はアクセント無しの小文字、abbr は大文字小文字を区別する（品名の語と区別する）、han は元の文で見る。
 * wide・loose は「行にあるだけ・$ の直前で下げる／捨てる」略し方（今までの国名の一覧）。
 * ユーロ圏の国名・`English`・`Chile`（唐辛子）は料理の名に多いので入れない
 */
type CountryLabel = {
  own: readonly string[];
  name?: RegExp;
  adjective?: RegExp;
  abbr?: RegExp;
  han?: RegExp;
  wide?: readonly string[];
  loose?: readonly string[];
};
const COUNTRY_LABELS: readonly CountryLabel[] = [
  {
    own: [], name: /united states(?: of america)?|estados unidos|etats[- ]unis|america/,
    adjective: /american[oa]?s?|americain(?:e|s|es)?|estadounidenses?|norteamerican[oa]s?/, han: /美國|美国/,
    abbr: /USA?|[Uu][Ss][Aa]|U S(?: A)?|[Uu]\.\s?[Ss]\.?(?:\s?[Aa]\.?)?|[Ee]\.\s?-?[Uu]\.?(?:\s?[Aa]\.?)?|E U A|EUA|[Ee][Ee]\.?\s?[Uu][Uu]\.?|[Uu]s(?=\s*(?:[Cc][Aa][Ss][Hh]|[Pp][Rr][Ii][Cc][Ee]|[Ff][Uu][Nn][Dd]|[Cc][Uu][Rr][Rr]|[Dd][Oo][Ll][Ll]))/,
    wide: ['US', 'USA', String.raw`U\.S\.(?:A\.)?`], loose: ['us', 'usa', String.raw`u\.s\.(?:a\.)?`],
  },
  {
    own: ['CAD'], name: /canada/, adjective: /canadian|canadiens?|canadiennes?|canadienses?/, abbr: /CAN|CDN|CA|[Cc]an\.|Cdn/, han: /加拿大/,
    wide: ['CAN', 'CANADA'],
  },
  {
    own: ['AUD'], name: /australia/, adjective: /australian[oa]?s?|australiens?|aussie/, abbr: /AUS?T?\.?|Aust\.?|Aus\./, han: /澳洲/,
    wide: ['AU', 'AUS', 'AUST'], loose: ['aus', 'aust'],
  },
  { own: ['NZD'], name: /new zealand|zealand/, adjective: /kiwi/, abbr: /NZ|N\.\s?Z\.?/, han: /紐西蘭|新西蘭|新西兰/, wide: ['NZ'] },
  { own: ['SGD'], name: /singapore|singapour|singapur|s['’]pore/, adjective: /singaporean/, abbr: /SG/, han: /新加坡/ },
  { own: ['SGD', 'MXN'], abbr: /SIN/ },
  { own: ['HKD'], name: /hong ?kong/, abbr: /HK|H\.\s?K\.?/, han: /香港/, wide: ['HK'] },
  { own: ['MXN'], name: /mexico/, adjective: /mexican[oa]?s?|mexicaine?s?/, abbr: /MEX|MX|Mex/, han: /墨西哥/ },
  { own: [], name: /taiwan/, adjective: /taiwanese/, abbr: /TW|NT/, han: /台灣|臺灣|台湾/, wide: ['NT'] },
  { own: [], name: /united kingdom|britain|england/, adjective: /british/, abbr: /UK|U\.\s?K\.?/, han: /英國|英国/, wide: ['UK'] },
  { own: [], name: /europe/, adjective: /european|europe[oa]/, abbr: /EU/, han: /歐洲|欧洲/ },
  { own: [], name: /fiji/, adjective: /fijian/, abbr: /FJ/ },
  { own: [], name: /brunei/, adjective: /bruneian/, abbr: /BN|BRU/, han: /汶萊|文莱/ },
  // `MY PRICE $15` の MY は「私の」
  { own: ['MYR'], name: /malaysia|m['’‘´]\s?sia/, adjective: /malaysian/, abbr: /MY(?!\s*[Pp][Rr][Ii][Cc][Ee])/, han: /馬來西亞|马来西亚/ },
  { own: [], name: /macau|macao/ },
  { own: ['CNY'], name: /china/, adjective: /chinese/, han: /中國|中国|大陸|大陆|內地|内地|國內|国内/ },
  { own: [], name: /japan|japon/, adjective: /japanese|japon(?:es|esa|eses|ais|aise)/, han: /日本/ },
  { own: [], name: /korea/, adjective: /korean/, han: /韓國|韩国/ },
  { own: [], name: /thailand/, adjective: /thai/, han: /泰國|泰国/ },
  { own: ['IDR'], name: /indonesia/, adjective: /indonesian/, han: /印尼/ },
  { own: ['VND'], name: /viet ?nam/, adjective: /vietnamese/, han: /越南/ },
  { own: ['PHP'], name: /philippines?/, adjective: /filipino/, han: /菲律賓|菲律宾/ },
  { own: ['INR'], name: /india/, adjective: /indian/, han: /印度/ },
  // peso を使う国
  { own: [], name: /argentina/, adjective: /argentin[oa]s?/, abbr: /ARG/ },
  { own: [], name: /colombia/, adjective: /colombian[oa]s?/, abbr: /COL/ },
  { own: [], name: /peru|cuba|uruguay|republica dominicana/ },
];

/** 通貨の名前（付いている数だけの物。`dollars` はドルの通貨では自分の呼び名なので、ペソでだけ見る） */
const CURRENCY_NAMES: readonly { own: readonly string[]; only?: string; word?: RegExp; han?: RegExp }[] = [
  { own: ['MXN', 'PHP'], word: /pesos?/ },
  { own: ['MYR'], word: /ringgit/ },
  { own: ['IDR'], word: /rupiah/ },
  { own: ['INR'], word: /rupees?/ },
  { own: ['CNY'], word: /yuan|renminbi/ },
  { own: ['CHF'], word: /francs?/ },
  { own: ['AED'], word: /dirhams?/ },
  { own: ['SAR'], word: /riyals?/ },
  { own: [], word: /euros?|yen|baht|pounds? sterling|dolares|dlls/ },
  { own: [], only: 'MXN', word: /dollars?|dolar/ },
  { own: ['CNY'], han: /人民[幣币]/ },
  { own: [], han: /澳幣|葡幣|新?[臺台][幣币]|日[幣元圓]|美[元金]|歐[元羅]|加幣|英鎊|坡幣|泰銖/ },
];

/** 値段・お金の語（ラベルと金額の間に立つ） */
const MONEY_WORD = /prices?|cash|funds|currency|money|dollars?|dolares|precios?|prix|retail|msrp|rrp/;
const MONEY_HAN = /(?:零?售|定|原|標|标)?(?:價格|价格|價錢|价钱|價|价)/;
/** ラベルと金額の間に挟まってよい字（空白・コロン・`=`・横線・`/`・括弧） */
const GAP = '[\\s:=/()\\-\\u2013\\u2014\\uff1a\\uff1d\\uff0f\\uff08\\uff09]';
const LETTERS = '[A-Za-z\\u00c0-\\u024f\\u3040-\\u9fff\\uac00-\\ud7a3]';

const ONE_MONEY = `(?:(?:^|[^a-z])(?:${MONEY_WORD.source})(?![a-z])|${MONEY_HAN.source})`;
const BEFORE_GAP = new RegExp(`^(?:${GAP}|[$€£¥₱₩]|${ONE_MONEY})*$`);
const AFTER_GAP = new RegExp(`^[^\\S\\r\\n]*(?:\\$|\\u5143|[€£¥₱₩₫đ]|pesos(?![a-z]))?(?:${GAP}|${ONE_MONEY})*$`);
const MONEY_IN_GAP = new RegExp(ONE_MONEY);
const MONEY_AT_END = new RegExp(`(?:${ONE_MONEY})${GAP}*$`);
const MONEY_AT_START = new RegExp(`^(?:(?:${MONEY_WORD.source})(?![a-z])|${MONEY_HAN.source})`);
const WORD_AT_START = new RegExp(`^${LETTERS}`);
const AMOUNT_AT_START = /^[^\S\r\n]*[$€£¥₱₩]?[^\S\r\n]*\d/;
/** 数に接した量・割合は額でない */
const QUANTITY_TOUCHING = /^(?:%|(?:ml|cl|kg|gr|g|l|oz|lbs?|cm|mm|km|pcs|gram|liter)(?![A-Za-z]))/i;

type LabelKind = 'name' | 'adjective' | 'abbr' | 'han' | 'code' | 'currency';
type LabelPattern = { re: RegExp; own: boolean; kind: LabelKind; on: 'lower' | 'folded' | 'line' };
type Label = { start: number; end: number; own: boolean; kind: LabelKind };

function labelPatterns(currency: string): LabelPattern[] {
  const out: LabelPattern[] = [];
  const word = (re: RegExp, own: readonly string[], kind: LabelKind, on: 'lower' | 'folded') =>
    out.push({ re: new RegExp(`(^|[^A-Za-z])(${re.source})(?![A-Za-z])`, 'g'), own: own.includes(currency), kind, on });
  const han = (re: RegExp, own: readonly string[], kind: LabelKind) =>
    out.push({ re: new RegExp(`()(${re.source})`, 'g'), own: own.includes(currency), kind, on: 'line' });
  for (const c of COUNTRY_LABELS) {
    if (c.name) word(c.name, c.own, 'name', 'lower');
    if (c.adjective) word(c.adjective, c.own, 'adjective', 'lower');
    if (c.abbr) word(c.abbr, c.own, 'abbr', 'folded');
    if (c.han) han(c.han, c.own, 'han');
  }
  for (const c of CURRENCY_NAMES) {
    if (c.only !== undefined && c.only !== currency) continue;
    if (c.word) word(c.word, c.own, 'currency', 'lower');
    if (c.han) han(c.han, c.own, 'currency');
  }
  const foreignCodes = otherCodes(currency);
  word(new RegExp([...foreignCodes, '[Uu][Ss][Dd]', '[Ee][Uu][Rr]', '[Gg][Bb][Pp]'].join('|')), [], 'code', 'folded');
  word(new RegExp(currency === 'CNY' ? 'CNY|RMB' : currency), [currency], 'code', 'folded');
  return out;
}

/** 自分の物でないコード。人民元の旅行では `RMB` も自分のコード */
const otherCodes = (currency: string): string[] =>
  CURRENCY_CODE_LIST.filter((code) => code !== currency && !(currency === 'CNY' && code === 'RMB'));

/** アクセントを外す（字の数は変えない） */
const fold = (line: string): string => line.replace(/[\u00c0-\u024f\u1e00-\u1eff]/g, (c) => c.normalize('NFD')[0]);

function findLabels(m: Matchers, line: string, folded: string): Label[] {
  const lower = folded.toLowerCase();
  const found: Label[] = [];
  for (const { re, own, kind, on } of m.labels) {
    const text = on === 'line' ? line : on === 'lower' ? lower : folded;
    re.lastIndex = 0;
    let hit: RegExpExecArray | null;
    while ((hit = re.exec(text)) !== null) {
      const start = hit.index + hit[1].length;
      const end = start + hit[2].length;
      // `US$`・`CDN$`・`$US35` は記号の印（ラベルでない）
      if (line[end] === '$' || (line[start - 1] === '$' && /^\s*\d/.test(line.slice(end)))) continue;
      found.push({ start, end, own, kind });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Label[] = [];
  for (const label of found) if (out.length === 0 || label.start >= out[out.length - 1].end) out.push(label);
  return out;
}

type AmountLabels = { before?: Label; after?: Label };
/** direction が null の行は対象外（額が 1 つ、またはラベルが 1 つ・全部自分の物） */
type LineSides = { direction: 'before' | 'after' | 'outer' | 'none' | null; amounts: Map<number, AmountLabels> };

/** 行に 1 回だけ：額ごとの隣のラベルと、印がどの額の物かの向き（設計 §2-C） */
function lineSides(m: Matchers, line: string, numbers: readonly { start: number; end: number }[]): LineSides {
  const amounts = new Map<number, AmountLabels>();
  const folded = fold(line);
  const lower = folded.toLowerCase();
  const labels = findLabels(m, line, folded);
  const counted: (AmountLabels & { start: number; end: number })[] = [];
  for (const [i, { start, end }] of numbers.entries()) {
    const own: AmountLabels = {};
    for (const label of labels) {
      if (label.end <= start) {
        if (!BEFORE_GAP.test(lower.slice(label.end, start))) continue;
        // `15 euros $20` の euros は前の数の物
        const prev = i > 0 ? numbers[i - 1].end : -1;
        if (label.kind === 'currency' && prev >= 0 && label.start >= prev && line.slice(prev, label.start).trim() === ''
          && !/^\s*[:\uff1a]/.test(line.slice(label.end))) continue;
        // 形容詞は、値段の語が続くか、別のラベルがある時だけ（`Mexican $14` は料理の名）
        if (label.kind === 'adjective' && labels.length < 2
          && !MONEY_IN_GAP.test(lower.slice(label.end, start)) && !MONEY_AT_END.test(lower.slice(0, label.start))) continue;
        own.before = label;
      } else if (label.start >= end && own.after === undefined) {
        if (!AFTER_GAP.test(lower.slice(end, label.start))) continue;
        if (label.kind === 'name' || label.kind === 'adjective' || label.kind === 'han') {
          // 後ろに別の語が続くのは次の品の名（`Thai Green Curry`・`日本清酒`）
          const next = lower.slice(label.end).replace(/^\s+/, '');
          const at = lower.length - next.length;
          if (WORD_AT_START.test(next) && !/^(?:or|ou)(?![a-z])/.test(next) && !MONEY_AT_START.test(next) && !labels.some((l) => l.start === at)) continue;
          if (label.kind === 'adjective' && labels.length < 2 && AMOUNT_AT_START.test(next)) continue;
        }
        own.after = label;
      }
    }
    amounts.set(start, own);
    const left = line.slice(0, start).replace(TRAILING_HS, '');
    const right = line.slice(end);
    const afterGap = LEADING_HS.exec(right)![0].length;
    const marked = /[$€£¥₱₩₫]$/.test(left) || prefixStart(m, left) >= 0
      || /^[^\S\r\n]*[$€£¥₱₩₫\u5143]/.test(right) || suffixAt(m, line, end + afterGap) !== null;
    // 記号の無い数は、コードが付くか、額の形（小数・桁区切り）の時だけ額に数える（`Size AU 10 US 6`）
    const money = marked || own.before?.kind === 'code' || own.after?.kind === 'code' || /[.,]\d{2,3}$/.test(line.slice(start, end));
    if (!money) amounts.delete(start);
    else if ((own.before || own.after || marked) && !QUANTITY_TOUCHING.test(right)) counted.push({ ...own, start, end });
  }
  const used = new Set(counted.flatMap((a) => [a.before, a.after]).filter((l): l is Label => l !== undefined));
  if (counted.length < 2 || used.size < 2 || [...used].every((l) => l.own)) return { direction: null, amounts };
  const first = counted[0].before !== undefined;
  const last = counted[counted.length - 1].after !== undefined;
  // 額が 2 つで、間に語が無く、外側だけにラベルがある（`USD 5 / 120.000 VND`）：それぞれのラベルで決まる
  const [head, tail] = counted;
  const outer = first && last && counted.length === 2
    && !/[^\s:=/()\-\u2013\u2014\uff1a\uff1d\uff0f\uff08\uff09|,;$€£¥₱₩₫]/.test(line.slice(head.end, tail.start));
  return { direction: outer ? 'outer' : first && !last ? 'before' : !first && last ? 'after' : 'none', amounts };
}

/** その通貨だけを指す記号の印（向きを見る行では、これだけが明示の印） */
const SYMBOL_MARK = /^(?:[a-z]{1,3}\$|rp\.?|₫|đ|đồng|rupiah|\u6e2f[\u5143\u5e63\u5e01])$/;

/** `unitNote` ほか＝画面の全部の行から決めた証拠（`screenEvidence`）。`firstOnly`＝行の 1 つ目の額だけを使う経路（スマートカメラ） */
export type SpecReadOptions = { unitNote?: boolean; firstOnly?: boolean } & Partial<StrictScreen>;

/** `đ/c`（住所の略） */
const ADDRESS_MARK = /^đ\/c(?![A-Za-zÀ-ỹ])/i;

/** 通貨の表から決まる正規表現 */
function linePatterns(spec: PriceReadingSpec, currency: string) {
  const words = [...spec.thousandWords, ...spec.millionWords];
  const misread = ['[.,]?\\d', ...words.map((w) => `${HS}*${w}(?![${LAT}])`)].join('|');
  // 照合が終わらなくならないように、他の印に分けて読める印（`$ CAD`・`CDN $`）は選択肢に入れない。
  // 空白は外側の繰り返しでだけ読み、数は途中で切らない
  // 横線の印（`,-` `.-` `:-` `;-`）は印の選択肢に入れず、1 つの選択肢で読む（2 つで読めると、合わない行で時間が倍々になる）
  const dashed = spec.suffix.some((t) => DASH_MARKS.includes(t));
  const markers = allMarks(spec).filter((t) => !t.includes(' ') && !DASH_MARKS.includes(t))
    .sort((a, b) => b.length - a.length).map(escapeForRegExp).join('|');
  const escapedWords = [...words].sort((a, b) => b.length - a.length).map(escapeForRegExp).join('|');
  const number = String.raw`\d+(?:[.,'’]\d+)*(?![.,'’]?\d)` + (escapedWords ? `(?:${HS}?(?:${escapedWords})(?!(?!vnd|vnđ|đ|idr|rupiah|d(?![a-z]))[a-zÀ-ỹ0-9]))?` : '') + (currency === 'VND' ? '(?:d(?![A-Za-z]))?' : '');
  // `25,00 $ CA`：`CA` だけは印ではないので、`$` と一緒の 1 つの選択肢にする
  // 後ろが `$` の `$CA` は、`$` と `CA$` で読める（2 通りにしない）
  const dollarCa = currency === 'CAD' ? String.raw`\$${HS}*CA(?![A-Za-z$])|` : '';
  const longFirst = (list: readonly string[]) => [...list].sort((a, b) => b.length - a.length).map(markPattern).join('|');
  const letters = currency === 'ILS' ? `${LAT}\\u05d0-\\u05ea` : LAT;
  const behind = longFirst(spec.suffix.filter((t) => !DASH_MARKS.includes(t)));
  return {
    markedNumber: new RegExp(`^\\d[\\d.,]*${HS}?(?:${behind})(?![${LAT}])`, 'i'),
    nextMarkedAmount: new RegExp(`^[\\s,;/|\\u00b7\\u2013\\u2014-]{1,3}\\d[\\d.,]*${HS}?(?:${behind})(?![${LAT}])`, 'i'),
    wordThenEnd: words.length > 0 ? new RegExp(`^${HS}*(?:${words.join('|')})[kmbt]?(?![${LAT}])`, 'i') : null,
    misreadNext: new RegExp(`^${HS}+[IlOoSB|]+(?:${misread})`),
    priceOnly: new RegExp(`^(?:${HS}|${dashed ? '[.,:;][-\\u2013\\u2014]' : '[.,][-–]'}|${dollarCa}(?:${markers})|${number})+$`, 'i'),
    marksBefore: new RegExp(`(^|[^${letters}])(?:${longFirst([...spec.prefix, ...spec.codePrefix])})${HS}?(?=\\d)`, 'gi'),
    dollarCountry: spec.countrySuffix.includes('CAN')
      ? new RegExp(`(\\$${HS}*\\d[\\d.,]*|\\d${HS}?\\$)${HS}?(?:CANADA|CAN)(?![${LAT}])`, 'gi') : null,
    nounCan: spec.countrySuffix.includes('CAN') ? new RegExp(`([^\\s]${HS}+CAN)${HS}+\\$${HS}*(?=\\d)`, 'gi') : null,
    marksAfter: new RegExp(
      `(\\d)(?:${HS}?(?:${longFirst([...spec.suffix, ...spec.countrySuffix.filter((t) => !NEEDS_DOLLAR.test(t)), ...spec.thousandWords, ...spec.millionWords])})(?![${letters}]))+`, 'gi',
    ),
  };
}

const matcherCache = new Map<string, Matchers>();

/**
 * 値札の読み取りを開いた通貨（門はここ 1 か所）。表にあっても無い通貨は、読み取りの対象外の動き（HKD：設計 §9。CZK・HUF・AED・SAR・EGP・CNY・INR・ILS も閉じたまま＝H-X74。CHF は監査の合格まで閉じる。ZAR は控えめな形（`R`＋1〜3 桁の整数は候補だけ）で開けた）。
 * 下の読み取りの関数は門を通さない（試験が表の規則を直接確かめる）。アプリの呼び手が門を通る
 */
export const OPEN_SPEC_CURRENCIES: readonly string[] = ['AUD', 'CAD', 'NZD', 'SGD', 'MXN', 'IDR', 'VND', 'MYR', 'PHP',
  'TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'PLN', 'ZAR'];
export const isSpecCurrency = (currency: string): boolean => OPEN_SPEC_CURRENCIES.includes(currency);

/** `Rp` が小さい単位（ラッペン）の通貨。ルピアの印には数えない */
const RP_IS_MINOR: readonly string[] = ['CHF'];

function matchersFor(currency: string): Matchers | null {
  if (!Object.prototype.hasOwnProperty.call(PRICE_READING_SPECS, currency)) return null;
  const cached = matcherCache.get(currency);
  if (cached != null) return cached;
  const spec = PRICE_READING_SPECS[currency];
  const longFirst = (list: readonly string[]) => [...list].sort((a, b) => b.length - a.length);
  const prefixes = [...spec.prefix, ...spec.codePrefix];
  const lowerPrefixes = new Set(prefixes.map((t) => t.toLowerCase()));
  // `CAN $19.99` の CAN は次の数の前の印にもなる
  for (const t of spec.codePrefix) lowerPrefixes.add(t.replace(' $', '').toLowerCase());
  const codes = otherCodes(currency).join('|');
  // 記号でも英字の印。`Rp` は IDR の自分の印
  const own = new Set(allMarks(spec));
  const otherMarks = ['RM', 'Rs'].filter((mark) => !own.has(mark));
  const letterMarks = `${[codes, ...otherMarks].join('|')}${own.has('kr') ? '' : '|kr'}|NT${currency === 'IDR' || RP_IS_MINOR.includes(currency) ? '' : '|Rp|RP'}`;
  const strict = Object.prototype.hasOwnProperty.call(STRICT, currency) ? STRICT[currency] : undefined;
  const others = COUNTRY_LABELS.filter((c) => !c.own.includes(currency));
  const countries = others.flatMap((c) => c.wide ?? []);
  // `CAN` は缶でもあるので、直前にあっても捨てない
  const dropCountries = countries.filter((c) => c !== 'CAN' && c !== 'CANADA').join('|');
  const loose = others.flatMap((c) => c.loose ?? []).join('|');
  const anyCountry = countries.join('|');
  const bounded = (body: string) => `(?:^|[^A-Za-z])(?:${body})`;
  // 人民元の旅行の `人民币` は自分の通貨の名前
  const ownWords = (re: RegExp): RegExp => (currency === 'CNY' ? new RegExp(re.source.replace(RENMINBI_IN_WORDS, ''), re.flags) : re);
  // 前の語に続く `NT`（`Darwin NT $199`）は地名かもしれないので、捨てる判定は国名の側で行う
  const marksBeforeNumber = letterMarks.replace(/\|NT(?=\||$)/, '');
  const made: Matchers = {
    spec,
    currency,
    prefixes: longFirst(prefixes).map((t) => ({
      re: new RegExp(`${tokenPattern(t)}$`, 'i'),
      needsBoundary: isLetter(t[0]) || t[0] === '$',
      hebrew: HEBREW.test(t),
    })),
    suffixes: longFirst([...spec.suffix, ...spec.countrySuffix]).map((t) => ({
      re: new RegExp(`^${tokenPattern(t)}${DASH_MARKS.includes(t) ? '(?!\\d)' : ''}`, 'i'),
      needsBoundary: isLetter(t[t.length - 1]),
      alsoPrefix: lowerPrefixes.has(t.toLowerCase()),
      hebrew: HEBREW.test(t),
    })),
    words: [
      ...spec.thousandWords.map((w) => ({ word: w, multiplier: 1_000 })),
      ...spec.millionWords.map((w) => ({ word: w, multiplier: 1_000_000 })),
    ]
      .sort((a, b) => b.word.length - a.word.length)
      .map(({ word, multiplier }) => ({ re: new RegExp(`^${HS}?${escapeForRegExp(word)}`, 'i'), multiplier })),
    ownsReal: own.has('R$'),
    // `Rp`・`RM`・`Rs` は記号でも英字の印
    foreignAnywhere: [
      new RegExp(`${bounded(letterMarks)}(?![A-Za-z])`),
      /(?:^|[^A-Za-z])(?:usd|eur|gbp)(?![A-Za-z])/i,
      ...(own.has('R$') ? [] : [/R\$/]),
      ownWords(FOREIGN_WORDS),
      US_DOLLAR,
      ...(currency === 'MXN' ? [DOLLAR_WORD] : []),
    ],
    foreignBefore: [
      new RegExp(`${bounded(marksBeforeNumber)}\\.?$`),
      /(?:^|[^A-Za-z])(?:usd|eur|gbp)$/i,
      ownWords(FOREIGN_WORDS_BEFORE),
    ],
    foreignAfter: [
      new RegExp(`^(?:${letterMarks})(?![A-Za-z])`),
      /^(?:usd|eur|gbp)(?![A-Za-z])/i,
      ownWords(FOREIGN_WORDS_AFTER),
      ...(currency === 'MXN' ? [DOLLAR_WORD_AFTER] : []),
    ],
    countryBeforeDollar: new RegExp(`${bounded(anyCountry)}${HS}*\\$`),
    countryAfter: new RegExp(`^(?:${anyCountry})(?![A-Za-z])`),
    countryDropBeforeDollar: new RegExp(`(?:^|[^A-Za-z\\s])${HS}*(?:${dropCountries})${HS}*\\$$`),
    countryHint: new RegExp(
      `\\d${HS}*\\$?${HS}*(?:${loose})(?![A-Za-z])|${bounded(loose)}\\.?${HS}*[:$]|\\(${HS}*(?:${loose}|${dropCountries}|usd)${HS}*\\)`, 'i',
    ),
    foreignSigns: CURRENCY_SIGNS.filter((s) => !own.has(s)),
    labels: labelPatterns(currency),
    strict,
    symbolMark: strict?.symbol ?? SYMBOL_MARK,
    sizeNext: strict?.sizeNext ?? /(?!)/,
    ...linePatterns(spec, currency),
  };
  matcherCache.set(currency, made);
  return made;
}

/** 下の 3 つの表の中の `人民币` の書き方 */
const RENMINBI_IN_WORDS = /人民[幣币]|/.source;
/** 他の通貨を指す語 */
const FOREIGN_WORDS = /人民[幣币]|澳門|澳幣|葡幣|新?[臺台][幣币]|日[幣元圓]|美[元金]|歐[元羅]|加幣|英鎊|坡幣|泰銖|人仔|(?:^|[^A-Za-z])(?:[Dd][Óó][Ll][Aa][Rr][Ee][Ss]|[Dd][Ll][Ll][Ss]|DLS)(?![A-Za-z])/;
const FOREIGN_WORDS_BEFORE = /(?:人民[幣币]|澳門[幣元]?|澳幣|葡幣|新?[臺台][幣币]|日[幣元圓]|美[元金]|歐[元羅]|加幣|英鎊|坡幣|泰銖|人仔)$/;
const FOREIGN_WORDS_AFTER = /^(?:人民[幣币]|澳門|澳幣|葡幣|新?[臺台][幣币]|日[幣元圓]|美[元金]|歐[元羅]|加幣|英鎊|坡幣|泰銖|人仔|(?:[Dd][Óó][Ll][Aa][Rr][Ee][Ss]|[Dd][Ll][Ll][Ss]|DLS)(?![A-Za-z]))/;

/** `US Dollar`・`U.S. Dollars` */
const US_DOLLAR = /(?:^|[^A-Za-z])u\.?\s?s\.?\s*dollars?(?![A-Za-z])/i;
/** ペソの通貨では「ドル」の語も外貨（ドルの通貨では自分の呼び名なので見ない） */
const DOLLAR_WORD = /(?:^|[^A-Za-z])(?:dollars?|d[oó]lar(?:es)?|dll?s?)(?![A-Za-z])/i;
const DOLLAR_WORD_AFTER = /^(?:dollars?|d[oó]lar(?:es)?|dll?s?)(?![A-Za-z])/i;

/** 数字のまとまり。joined＝空白の 3 桁区切りでつないだ値（parts は元のまとまりの開始位置） */
type Cluster = { start: number; end: number; token: string; parts: number[] };

const CLUSTER = /\d+(?:[.,'’]\d+)*/g;
/** 単位 3 の桁の間に来てよい空白（1 つだけ） */
const COMMA_GROUP_SPACE = /^[ \u00a0\u2009\u202f\u3000]$/;
const GROUP_SPACE = /^[  　  ]$/;

function findClusters(line: string): Cluster[] {
  const out: Cluster[] = [];
  CLUSTER.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CLUSTER.exec(line)) !== null) out.push({ start: m.index, end: m.index + m[0].length, token: m[0], parts: [m.index] });
  return out;
}

const QUANTITY_ATTACHED = /^(?:ml|cl|kg|g|gr|l|oz|lbs?)(?![A-Za-z])/i;

/** 単位 3：空白の桁の頭の左隣は、行の頭・空白・開き括弧・自分の前の印だけ（`M2 179 kr` はつながない） */
const headIsOpen = (left: string, prefixes: readonly string[]): boolean => /(?:^|[\s(\uff08])$/.test(left)
  || prefixes.some((mark) => left.toLowerCase().endsWith(mark.toLowerCase()) && !isLetter(left[left.length - mark.length - 1]));

/** `1 250 000`・`1 250,00` のような並び（1〜3 桁＋（空白 1 つ＋ちょうど 3 桁）のくり返し。小数は最後だけ）。`commaPrefixes`＝単位 3 の前の印 */
function spacedChains(line: string, clusters: readonly Cluster[], commaPrefixes?: readonly string[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const space = commaPrefixes ? COMMA_GROUP_SPACE : GROUP_SPACE;
  for (let i = 0; i < clusters.length; i++) {
    if (!/^\d{1,3}$/.test(clusters[i].token)) continue;
    if (commaPrefixes && !headIsOpen(line.slice(0, clusters[i].start), commaPrefixes)) continue;
    let j = i;
    while (j + 1 < clusters.length) {
      const next = clusters[j + 1];
      if (!space.test(line.slice(clusters[j].end, next.start))) break;
      if (!/^\d{3}(?:[.,]\d{1,2})?$/.test(next.token)) break;
      // `$2 500ml` の 500 は量
      if (QUANTITY_ATTACHED.test(line.slice(next.end))) break;
      j++;
      if (next.token.length !== 3) break;
    }
    if (j > i) {
      out.push({ from: i, to: j });
      i = j;
    }
  }
  return out;
}

/** 位置の前・後ろに数字のまとまりが続く */
const continuesBefore = (line: string, at: number): boolean =>
  isDigit(line[at - 1]) || ((line[at - 1] === '.' || line[at - 1] === ',') && isDigit(line[at - 2]));
const continuesAfter = (line: string, at: number): boolean =>
  isDigit(line[at]) || ((line[at] === '.' || line[at] === ',') && isDigit(line[at + 1]));

/** 日付・電話番号・時刻の範囲（この中の数字は金額にしない） */
const NON_PRICE_SPANS = /\d{1,4}([./-])\d{1,2}\1\d{1,4}|\d{2,4}-\d{2,4}-\d{4}|\d{1,2}:\d{2}(?::\d{2})?/g;

function nonPriceSpans(line: string): [number, number][] {
  const out: [number, number][] = [];
  NON_PRICE_SPANS.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NON_PRICE_SPANS.exec(line)) !== null) {
    // 長いまとまりの途中の一致（`25.000-30.000` の `000-30…`）は範囲にしない
    const end = m.index + m[0].length;
    if (continuesBefore(line, m.index) || continuesAfter(line, end)) continue;
    out.push([m.index, end]);
  }
  return out;
}

const DECORATION = /^[.,;][-–](?!\d)/;
const BROKEN_DECIMAL_REST = new RegExp(`^(?:[.,]${HS}+|${HS}+[.,]${HS}*)\\d{1,2}(?![\\d.,])`);
const BROKEN_INTEGER_REST = new RegExp(`^(?:[.,]${HS}+|${HS}+[.,]${HS}*)\\d{1,3}(?![\\d.,])`);
const UNIT_AFTER = new RegExp(`^${HS}*(?:kcal|cal|ml|cl|kg|mg|gr|gram|g|liter|litre|l|lt|ltr|oz|lbs?|cm|mm|km|m|pcs|pc|pack|mah)(?![${LAT}])`, 'i');
/** 印つきでも、小数 2 桁でない数の直後がこれなら量（`$35 kg`・`AUD 250 g`）。大きさの `L`（`L $6`）は後ろに数字が続く時は除く */
const QUANTITY_AFTER = new RegExp(
  `^${HS}*(?:(?:kcal|cal|ml|cl|kg|mg|gr|g|oz|lbs?|cm|mm|km|pcs|ltr|lt)(?![${LAT}])|l(?![${LAT}])(?!${HS}*\\$?${HS}*\\d))`, 'i',
);
/** 値札で額の直後に来る単位・語（右が閉じている物として読み飛ばす） */
const KNOWN_UNIT = new RegExp(
  `^${HS}*(?:each|ea|pp|pcs|pc|pax|pk|packs?|bag|box|btl|doz|dz|kcal|cal|kg|gms?|gr|g|lbs?|oz|ml|cl|ltr|lt|l|hrs?|mins?|day|night|wk|mo|nett|net|mn)(?![${LAT}0-9])`, 'i',
);
/** 印の無い小数の直後が%・容量なら価格ではない（7 通貨の USD と同じ規則） */
const NOT_PRICE_AFTER_DECIMAL = /^\s*(?:%|(?:ml|cl|fl\.?\s?oz)\b|l\b(?!\s*\$?\s*\d))/i;

/** 倍の語（全部の通貨に共通）。その通貨の表で読める語でなければ、前の数は候補にしない */
const SCALE_WORD = /^[^\S\r\n]*(?:(?:millones|millón|millon|millions?|miles|mill|mil|trilyun|triliyun|milyard|ratus|mio|trieu|nghin|ty|trăm|vạn|mdp|mdd|mln|bn|billion|thousand|miliar|milyar|triliun|tỷ|tỉ|lakh|crore)(?![A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ])|百[萬万]|[百佰仟](?![㐀-䶿一-鿿])|[百佰仟](?=[萬万億亿元蚊])|[萬万億亿千])/i;
/** 1 文字の倍の表記。数字に接していれば候補にしない・空白を挟めば確かにしない（大きさの `M` と区別できない） */
const SCALE_LETTER_TOUCHING = /^[kmbt](?![A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ]|\.[A-Za-z])/i;
/** 後ろに `$` が続く 1 文字は大きさ（`S $4 M $5`） */
const SCALE_LETTER_SPACED = /^[^\S\r\n]+[kmbt](?![A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ]|\.[A-Za-z])(?![^\S\r\n]*[:\uff1a\-\u2013\u2014]?[^\S\r\n]*\$[^\S\r\n]*\d)/i;

/** `元` の直後がこれなら印でなく語（`元旦`・`元朗`・`元素`・`元宵`・`元氣`・`元月`・`元年`） */
const YUAN_FOLLOWED_BY_WORD = /^[旦朗素宵氣气月年]/;

/** 印の無い整数の形を読まない行 */
const SKIP_UNMARKED_INTEGER_LINE = [
  /\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}/,
  /\d{2,4}-\d{2,4}-\d{4}/,
  /\d{7,}/,
  /https?:\/\/|\bwww\.|\b\w+\.(?:com|net|org|co|id|vn)\b/i,
  /\b(?:IMG|DSC|DCIM|DSCF|Screenshot|photo)[_-]\d+\b|\.(?:png|jpe?g|gif|webp|heic|bmp)\b/i,
  /\b(?:SKU|ITEM\s*NO\.?|ITEM\s*NUMBER|PRODUCT\s*CODE|BARCODE)\b.{0,12}\d/i,
  /\bversion\b/i,
];

/** 読んだ金額。value は通貨の小数桁の数（整数の形は整数） */
type Amount = { value: number; text: string; uncertain: boolean };

const decimalAmount = (digits: string, uncertain: boolean): Amount => {
  const n = Number(digits);
  return { value: n, text: n.toFixed(2), uncertain };
};

/** 小数の形のまとまり（USD の読み方と同じ結果）。plain＝桁区切りの無い形 */
function readDecimalToken(token: string): { amounts: Amount[]; plain: boolean; grouped: boolean; hasFraction: boolean } | null {
  const make = (amounts: Amount[], plain: boolean, hasFraction: boolean) => ({ amounts, plain, grouped: !plain, hasFraction });
  if (/^\d+$/.test(token)) return make([decimalAmount(token, false)], true, false);
  const dec = /^(\d+)[.,](\d{1,2})$/.exec(token);
  if (dec) return make([decimalAmount(`${dec[1]}.${dec[2]}`, false)], true, true);
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(token)) return make([decimalAmount(token.replace(/,/g, ''), false)], false, true);
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(token)) {
    return make([decimalAmount(token.replace(/\./g, '').replace(',', '.'), false)], false, true);
  }
  const single = /^(\d{1,3})((?:,\d{3})+|(?:\.\d{3})+)$/.exec(token);
  if (single) {
    const [, head, rest] = single;
    const thousands = head + rest.replace(/[.,]/g, '');
    const small = `${head}.${rest.slice(1, 3)}`;
    // 整数部が 0（`0.250`）は桁区切りではありえない
    if (head === '0') return make([decimalAmount(small, true)], true, true);
    if (rest.length > 4 || rest[0] === ',' || (head.length > 1 && rest.slice(1) === '000')) {
      return make([decimalAmount(thousands, false)], false, false);
    }
    return make([decimalAmount(small, true)], true, true);
  }
  const garbled = /^(\d{1,3}(?:([.,])\d{3})+)[.,](\d{2})$/.exec(token);
  if (garbled && token[garbled[1].length] === garbled[2] && !garbled[1].includes(garbled[2] === ',' ? '.' : ',')) {
    return make([decimalAmount(`${garbled[1].replace(/[.,]/g, '')}.${garbled[3]}`, true)], false, true);
  }
  const joined = /^(\d{1,4}\.\d{2})\.(\d{1,4}\.\d{2})$/.exec(token);
  if (joined) return make([decimalAmount(joined[1], true), decimalAmount(joined[2], true)], true, true);
  return null;
}

/** 単位 3 の小数の形のまとまり（小数の記号はコンマ。設計 単位 3 §5-1） */
function readCommaToken(token: string): ReturnType<typeof readDecimalToken> {
  const make = (amounts: Amount[], plain: boolean, hasFraction: boolean) => ({ amounts, plain, grouped: !plain, hasFraction });
  const one = (digits: string, uncertain: boolean, plain: boolean, hasFraction: boolean) => make([decimalAmount(digits, uncertain)], plain, hasFraction);
  const plainDigits = (s: string) => s.replace(/[.,]/g, '');
  if (/^0[.,]\d{3}$/.test(token)) return null;
  if (/^\d+$/.test(token)) return one(token, false, true, false);
  const dec = /^(\d+)[.,](\d{1,2})$/.exec(token);
  if (dec) return one(`${dec[1]}.${dec[2]}`, dec[2].length === 1, true, true);
  if (/^\d{1,3}(?:\.\d{3})+$/.test(token)) return one(plainDigits(token), false, false, false);
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(token)) return one(token.replace(/\./g, '').replace(',', '.'), !/,\d{2}$/.test(token), false, true);
  if (/^\d{1,3}(?:,\d{3})+\.\d{2}$/.test(token)) return one(token.replace(/,/g, ''), false, false, true);
  // `12,900` は 12900 とも 12.90 とも読める
  const either = /^(\d{1,3}),(\d{3})$/.exec(token);
  if (either) return make([decimalAmount(either[1] + either[2], true), decimalAmount(`${either[1]}.${either[2].slice(0, 2)}`, true)], false, false);
  if (/^\d{1,3}(?:,\d{3})+$/.test(token)) return one(plainDigits(token), true, false, false);
  // 小数の記号が桁の区切りと同じ（`1.299.90`・`1,299,90`）
  const garbled = /^(\d{1,3}(?:([.,])\d{3})+)\2(\d{2})$/.exec(token);
  if (garbled) return one(`${plainDigits(garbled[1])}.${garbled[3]}`, true, false, true);
  return null;
}

/** 整数の形のまとまり。grouped＝3 桁区切りがある */
function readIntegerToken(token: string): { value: number; grouped: boolean; uncertain: boolean } | null {
  // 0 で始まる数（`081234`・`0.500`）は金額にしない
  if (/^0/.test(token)) return null;
  const whole = (digits: string, grouped: boolean, uncertain: boolean) => ({ value: Number(digits), grouped, uncertain });
  if (/^\d+$/.test(token)) return whole(token, false, false);
  const plainZero = /^(\d+)[.,]00$/.exec(token);
  if (plainZero) return whole(plainZero[1], false, false);
  const grouped = /^(\d{1,3}(?:[.,'’]\d{3})+)(?:([.,])00)?$/.exec(token);
  if (!grouped) return null;
  const [, body, fractionMark] = grouped;
  const marks = new Set(body.replace(/\d/g, ''));
  // 小数の記号が桁区切りと同じ（`25.000.00`）は読み崩れ
  if (fractionMark !== undefined && marks.has(fractionMark)) return null;
  return whole(body.replace(/\D/g, ''), true, marks.size > 1);
}

/** 倍の語の付いた数（`25`・`25,5`・`1.5`）。掛けて整数にならない物は null */
function multiplied(token: string, multiplier: number): number | null {
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(token);
  if (!m) return null;
  const fraction = m[2] ?? '';
  const scaled = Number(m[1] + fraction) * multiplier;
  const divisor = 10 ** fraction.length;
  return scaled % divisor === 0 ? scaled / divisor : null;
}

type Mark = { marked: boolean; ambiguous: boolean };

/** 左の文の末尾が自分の前の印なら、印の開始位置。なければ -1 */
function prefixStart(m: Matchers, left: string): number {
  for (const { re, needsBoundary, hebrew } of m.prefixes) {
    const found = re.exec(left);
    if (!found) continue;
    if (hebrew && HEBREW.test(left[found.index - 1] ?? '')) continue;
    // `3x$50` の `x` は個数の記号
    const times = left[found.index] === '$' && /\d[^\S\r\n]*[xX]$/.test(left.slice(0, found.index));
    if (needsBoundary && !times && isLetter(left[found.index - 1])) continue;
    return found.index;
  }
  return -1;
}

/** 位置 at から始まる自分の後ろの印 */
function suffixAt(m: Matchers, line: string, at: number): { length: number; alsoPrefix: boolean } | null {
  const rest = line.slice(at);
  for (const { re, needsBoundary, alsoPrefix, hebrew } of m.suffixes) {
    const found = re.exec(rest);
    if (!found) continue;
    if (hebrew && HEBREW.test(rest[found[0].length] ?? '')) continue;
    if (needsBoundary && isLetter(rest[found[0].length])) continue;
    if (found[0] === YUAN && YUAN_FOLLOWED_BY_WORD.test(rest.slice(1))) continue;
    return { length: found[0].length, alsoPrefix };
  }
  return null;
}

/** 他の通貨の印が行のどこかにある */
function lineHasOtherCurrency(m: Matchers, line: string): boolean {
  // `R$` が自分の印の通貨は、その `$` を外貨の記号に数えない
  const signsIn = m.ownsReal ? line.replace(/R\$/g, '  ') : line;
  if (m.foreignAnywhere.some((re) => re.test(line)) || m.foreignSigns.some((s) => signsIn.includes(s))) return true;
  if (m.countryBeforeDollar.test(line) || m.countryHint.test(line)) return true;
  // 自分の印でない形の `$`（`US$`・`R$` など）
  for (let i = line.indexOf('$'); i >= 0; i = line.indexOf('$', i + 1)) {
    if (prefixStart(m, line.slice(0, i + 1)) < 0 && isLetter(line[i - 1])) return true;
  }
  return false;
}

/**
 * 直前に他の通貨の印が付いている。head は数（自分の裸の `$` があればその手前）まで。
 * 記号が直前の数の後ろに付いている時は数えない
 */
function foreignMarkerBefore(m: Matchers, head: string, dollar: boolean): boolean {
  const left = head.replace(TRAILING_HS, '');
  if (dollar) return m.foreignBefore.some((re) => re.test(left)) || m.countryDropBeforeDollar.test(`${left}$`);
  if (m.foreignBefore.some((re) => re.test(left))) return true;
  const spaced = left.length < head.length;
  // `$` は自分の印でない形（`US$`・`R$`・他の通貨の `$`）の時だけ
  const sign = left.endsWith('$') && prefixStart(m, left) < 0 ? '$' : m.foreignSigns.find((s) => left.endsWith(s));
  if (sign === undefined) return false;
  return !(spaced && isDigit(left[left.length - sign.length - 1]));
}

const SIGN_DIGIT = new RegExp(`^${HS}*\\$?${HS}*\\d`);

/** 直後に他の通貨の印が付いている。次の数の前の印（印＋省ける `$`＋数字）は数えない */
function foreignMarkerAfter(m: Matchers, rest: string): boolean {
  const gap = LEADING_HS.exec(rest)![0].length;
  const right = rest.slice(gap);
  const length = m.foreignSigns.find((s) => right.startsWith(s))?.length
    ?? [...m.foreignAfter, m.countryAfter].map((re) => re.exec(right)?.[0].length).find((n) => n !== undefined);
  if (length === undefined) return false;
  return !(gap > 0 && SIGN_DIGIT.test(right.slice(length)));
}

/** 港元の後ろの角・毫・仙・半（`12元5角`・`$6半`） */
const HKD_FRACTION_AFTER = /^元?(?:\s?\d{1,2}\s?[角毫仙]|半)/;
/** 1 リットルあたり（`1,479 $/L` の `,` は小数点） */
const PER_LITRE = /\/\s*(?:l|litre)(?![a-z])|litre/i;
/** 印の無い数の後ろに接してよい字（それ以外の記号・全角の数字は、読み崩れ） */
const MAY_TOUCH = /^(?:$|[\s)\]}.,;:!?'"*+\/\\\-–—~|(\[{$€£¥₱₩₫%&@#=<>「」『』【】（），。、：；！？～・’”…·]|[A-Za-z\u00c0-\u024f\u3040-\u9fff\uac00-\ud7a3])/;

/** 区切りになる字 */
const SEP = `[.,\\uff0c\\uff0e\u201a'\u2019:;\\-\u2013\u2014~${String.fromCharCode(0xb7, 0x2022, 0x30fb, 0x301c)}]`;
/** 後ろの印だけの数の左が閉じていない：数字＋（空白か区切り）・数字に接した崩れた区切り・区切り・縦線・1 文字の読み崩れ＋（空白か区切り） */
const LEFT_OPEN = new RegExp(`(?:\\d(?:${HS}|${SEP})+|\\d[_*"=\u00b4\u0060\\u3001\\u3002]|${SEP}${HS}*|[|!\\]]${HS}*|(?:^|[^${LAT}])[IilOoSBZ|](?:${HS}|${SEP})+)$`);
/** 3 字以上の語の略号の点（`Rég. 24,99 $`）。2 字以下は読み崩れた数字かもしれない */
const ABBREVIATION = new RegExp(`([${LAT}]{3})\\.${HS}+$`);
/** 3 字以上の語に付いた `!`・`]`（`Sale! 45.000đ`・`[HOT] 45.000đ`） */
const HEADING_END = new RegExp(`([${LAT}]{3})[!\\]]+${HS}+$`);
/** 語の後ろのコロン・両側が空白の横線・3 つ以上の点（`cổng: 40.000`・`Phở - 45.000`・`Phở....45.000`）は見出しの区切りで、数の区切りではない */
const LABEL_BREAK = new RegExp(`([${LAT})])(?:${HS}*[:\\uff1a]|${HS}+[-\\u2013\\u2014]${HS}|${HS}*(?:[.\\u00b7]{3,}|\\u2026+))${HS}*$`);
const SUPERSCRIPT_AFTER = new RegExp(`^${HS}*[⁰¹²³⁴-⁹°º½¼¾]`);
/** 区切りの後ろに数字か、読み崩れの英字（`.OOO`・`.S0`） */
const SEPARATED_TAIL = new RegExp(`^(?:${SEP}|${HS}+[.,\\u00b7])(?:${HS}*[.,\\u00b7])*${HS}*(?:\\d|[IlOoSB|]+(?![A-Za-z]))`);

/** 区切りの直後に英数字・縦線が接する（`.s0`・`..20`・`，680`）。続いてよいのは、行の終わり・空白・括弧・漢字・`$` など */
const GLUED_TAIL = /^[.,\uff0c\uff0e\u3001\u3002\u201a\u00b7\u30fb\u2026=_\u00b4\u0060'\u2019\u2018"*|]+[0-9\uff10-\uff19A-Za-z\u00c0-\u024f|!\]]|^\/\d{3}(?!\d|[^\S\r\n]*[A-Za-z])/;
/** 空白の後の、0 に似た字の並びか、数字と崩れた字の混ざった 3 字 */
const ZERO_LIKE_NEXT = new RegExp(`^${HS}+(?:[0OoQ]{2}|[0OoQ]{2}[0-9A-Za-z]|[0OoQ][0-9A-Za-z][0OoQ]|[0-9A-Za-z][0OoQ]{2}|[ZSGBADQ]\\d{2})(?![A-Za-z0-9])`);
/** 整数の形の後ろの `00`、または語が続かない `0`・2 桁（3 桁の区切りが割れた形） */
const SHORT_GROUP_NEXT = new RegExp(`^${HS}+(?:00(?![A-Za-z0-9.,])|(?:0|\\d{2})(?![A-Za-z0-9.,]|${HS}*[A-Za-z%]))`);

/** 範囲の後ろの側（`-12.90`・`~30.000`）。前の数と同じ、読み方が 1 つに決まる形だけ */
const RANGE_DASH = `[-\u2013~${String.fromCharCode(0x301c)}]`;
const RANGE_TO_DECIMAL = new RegExp(`^${HS}*${RANGE_DASH}${HS}*\\$?\\d{1,4}\\.\\d{2}(?![\\d.,'\u2019${LAT}])`);
const RANGE_TO_GROUPED = new RegExp(`^${HS}*${RANGE_DASH}${HS}*(?:Rp\\.?${HS}*)?\\d{1,3}(?:[.,]\\d{3})+(?![\\d.,'\u2019])`);

const DIGIT_AFTER_GAP = new RegExp(`^${HS}*\\d`);
const SPACE_DIGIT = new RegExp(`^${HS}+\\d`);
const SPACE_ONE_DIGIT = new RegExp(`^${HS}+\\d(?!\\d)`);
const SPACE_GROUP = new RegExp(`^${HS}+\\d{3}(?!\\d|[.,'’]\\d)`);
const DIGIT_SPACE_END = new RegExp(`\\d${HS}+$`);
const DOLLAR_DIGIT = new RegExp(`^${HS}*(?:\\$${HS}*)?\\d`);
const PERCENT_AFTER = new RegExp(`^${HS}*%`);

/** 単位 3：数字のすぐ後ろ（空白を挟んでも）が記号で、その次が額（`4/99`・`4 ~ 99`）。`)` と `%` は除く */
const SIGN_AFTER_DIGIT = /\d[^\S\r\n]*[^\s\d)%\uff09A-Za-z\u00c0-\u024f\u1e00-\u1eff][^\S\r\n]*$/;
/** 単位 3：後ろの印の後ろの `.`（`99 kr. 79 kr.`） */
const DOT_AFTER_MARK = /^[.]\s*(?:$|[^\s\d])/;

/** 確かにしてよいかを決める材料。prefix・suffix は自分の印（小文字。無ければ空） */
type Evidence = {
  m: Matchers;
  spec: PriceReadingSpec;
  prefix: string;
  suffix: string;
  /** 数（前の印があればその手前）までの文と、数の直前までの文 */
  beforePrefix: string;
  left: string;
  /** 数・倍の語・後ろの印の次からの文 */
  rest: string;
  digits: string;
  otherCurrency: boolean;
  thousandsNote: boolean;
  /** 向きを見る行：自分のラベルが付いた向き。'none' は自分のラベルが無い。対象外の行は null */
  side: 'before' | 'after' | 'none' | null;
  perLitre: boolean;
  /** 額が 1 つの行の、隣の他国のラベル */
  foreignNear: boolean;
  /** 行のどこかに `$` がある */
  dollarOnLine: boolean;
  /** 向きの自分のラベルが通貨のコード */
  codeLabel: boolean;
};

const BARE_SUFFIX = /^[.,:][-\u2013\u2014]$/;
const BARE_TOUCH = /^[.,:][-\u2013\u2014](?![\d\-\u2013\u2014=])/;
const isComma = (m: Matchers): boolean => m.strict?.decimalMark !== undefined;

/** 設計 §2-A の条件。全部満たした時だけ確か */
function mayBeConfident(e: Evidence): boolean {
  const { spec, prefix, suffix, rest, digits, side } = e;
  const labelled = side === 'before' || side === 'after';
  const symbol = e.m.symbolMark.test(prefix) || e.m.symbolMark.test(suffix);
  // 1. 自分の印がある（向きを見る行は自分のラベルも印）
  if (!prefix && !suffix && !labelled) return false;
  // 記号の無い数はラベルだけが頼り：小数か桁区切りの形で、`$` を 8・5 と読み違えた形でない（`CAN 823.99`）。コードが付く数は除く
  if (!prefix && !suffix && !e.codeLabel && (!/[.,]/.test(digits) || (e.dollarOnLine && /^[58]/.test(digits)))) return false;
  // 千の単位の断り書きがある行の数は、書いてある通りの額でない
  if (e.thousandsNote) return false;
  // 2. 外貨と混ざっていない。向きを見る行は、自分のラベルが付いた額と記号の印の額だけ
  if (side === 'none' && !symbol) return false;
  const explicit = e.m.strict
    ? e.m.strict.explicit.test(prefix) || e.m.strict.explicit.test(suffix)
    : symbol || (prefix !== '' && prefix !== '$') || (suffix !== '' && suffix !== '$' && suffix !== YUAN && suffix !== 'pesos');
  if (side === null && (e.otherCurrency || e.foreignNear) && !explicit) return false;
  if (spec === PRICE_READING_SPECS.HKD && HKD_FRACTION_AFTER.test(rest)) return false;
  if (spec === PRICE_READING_SPECS.CAD && /,\d{3}$/.test(digits) && e.perLitre) return false;
  if (!suffix && !MAY_TOUCH.test(rest)) return false;
  // 3. 左が閉じている（後ろの印だけの数）
  if (!prefix && side !== 'before' && LEFT_OPEN.test(e.left.replace(LABEL_BREAK, '$1 ').replace(ABBREVIATION, '$1 ').replace(HEADING_END, '$1 '))) return false;
  if (!prefix && spec.form === 'integer' && /\d\/$/.test(e.left) && /^\d{3}[.,]\d{3}/.test(digits)) return false;
  const comma = isComma(e.m);
  if (comma && !prefix && SIGN_AFTER_DIGIT.test(e.left.replace(LABEL_BREAK, '$1 '))) return false;
  // 単位 3：自分の後ろの印で閉じていて、次の額か `.` が続くだけ
  if (comma && suffix && (e.m.nextMarkedAmount.test(rest) || DOT_AFTER_MARK.test(rest))) return true;
  // 4. 右が閉じている
  // 数に接した小文字の l・g は 1・9 の読み崩れと区別できない（`$5,84l`・`$1,18g`）
  if (/^[lg](?![a-z])/.test(rest)) return false;
  const unit = KNOWN_UNIT.exec(rest);
  const after = unit ? rest.slice(unit[0].length) : rest;
  const twoDecimals = spec.form === 'decimal' && /[.,]\d{2}$/.test(digits);
  // 整数の形は空白＋ちょうど 3 桁。区切りの無い数の後ろは数字が続くだけで確かでない（`Rp 75700 0`）
  const nextGroup = /^\d+$/.test(digits) ? SPACE_DIGIT : SPACE_GROUP;
  if (spec.form === 'integer' ? nextGroup.test(after) : !twoDecimals && SPACE_DIGIT.test(after)) return false;
  const range = twoDecimals ? RANGE_TO_DECIMAL.test(after) : spec.form === 'integer' && /[.,]\d{3}$/.test(digits) && RANGE_TO_GROUPED.test(after);
  if (!suffix) {
    // 小数 2 桁の後ろの `*`（注の印）と、`、B`（次の品の見出し）は区切りの続きでない
    const tail = after.replace(twoDecimals ? /^[*\u3001](?=[A-Za-z])/ : /^\u3001(?=[A-Za-z](?![A-Za-z0-9]))/, ' ');
    if (GLUED_TAIL.test(tail) || (!twoDecimals && ZERO_LIKE_NEXT.test(after))) return false;
    if (spec.form === 'integer' && SHORT_GROUP_NEXT.test(after)) return false;
    const complete = spec.form === 'integer' ? /[.,]\d{3}$/.test(digits) : twoDecimals;
    if (!complete && /^[|!\]]/.test(rest)) return false;
  }
  if (SUPERSCRIPT_AFTER.test(after) || (!range && SEPARATED_TAIL.test(after))) return false;
  // 次の数の先頭が読み崩れ（`4821 NZD l5,56`）：この印が次の数の物かもしれない
  // 値にしていない倍の語が続く（`28124 nghìnM`）
  // 後ろに英字が続くのは別の語（`KOPI`・`TRÀ`・`trứng`）。大きさの 1 文字だけは続いてよい
  if (e.m.wordThenEnd?.test(rest)) return false;
  if (e.m.misreadNext.test(rest)) return false;
  // `$1,25 0`：カンマの後ろが 2 桁で 1 桁だけ続くのは、3 桁の区切りが空白で割れた形
  // 単位 3 は `.` の小数にも当てる
  if (!suffix && (comma ? /[.,]\d{2}$/ : /,\d{2}$/).test(digits) && SPACE_ONE_DIGIT.test(after)) return false;
  if (isLetter(after[0])) return false;
  if (!twoDecimals && /^[.,]\s*$/.test(after)) return false;
  // 5. 両側が数字の `$`（`12$99`）。空白の区切りを使う小数の形は `4 $99` も
  if (prefix.endsWith('$') && isDigit(e.beforePrefix[e.beforePrefix.length - 1])) return false;
  if (spec.spaceGroups && spec.form === 'decimal' && prefix.endsWith('$') && /^\d{2}$/.test(digits)
    && DIGIT_SPACE_END.test(e.beforePrefix)) return false;
  return true;
}

const DECIMAL_NEXT = new RegExp(`^${HS}*\\$?${HS}*\\d+[.,]\\d`);
const GARBLED_NUMBER = /^[|!\]IlOoSB]{1,2}\d/;

/** コードだけが頼りかを見る時の、隣の記号。`₹` `₪` は単位 2 の通貨だけ（ほかの通貨の動きは単位 2 の前のまま） */
const OTHER_SIGNS = { before: /[$€£¥₱₩₫]$/, after: /^\s*[$€£¥₱₩₫]/ };
const UNIT2_SIGNS = { before: /[$€£¥₱₩₫\u20b9\u20aa]$/, after: /^\s*[$€£¥₱₩₫\u20b9\u20aa]/ };

/** 数の直前の通貨コード */
const CODE_BEFORE = new RegExp(`(?:^|[^A-Za-z])(?:${CURRENCY_CODE_LIST.join('|')})\\s*[:\\uff1a]?\\s*$`, 'i');
/** 値段がそこで終わると分かる後ろ（個数にも使う `night`・`minute` は `per`・`/` が付く時だけ） */
const PRICE_END = /^\s*(?:$|[.,;:!?()[\]{}|*=+†\u3001\u3002\uff08\uff09\uff0c]|[-–—]{1,2}(?=\s|$)|\/(?!\s*\d)|(?:per|each|ea|pp)(?![a-z]))/i;

type ItemReading = Amount & { at: number; held: boolean };

/** `Đ.`／`đ.`、または `đ`＋空白＋大文字で始まる語（通りの略号） */
function isStreetAbbreviation(rest: string): boolean {
  const found = /^[^\S\r\n]*[Đđ](?:(\.)|[^\S\r\n]+(\S))/.exec(rest);
  return found !== null && (found[1] !== undefined || found[2] !== found[2].toLowerCase());
}

/** 倍の語の後ろに数字が続く（次の数も同じ額の一部） */
function amountContinues(m: Matchers, rest: string): boolean {
  // 単位 3 は自分の表の語を先に見る（後ろの `.` まで読む：`3 tys. 450 zł`）
  const word = (isComma(m) ? m.strict!.scale.exec(rest) : null) ?? SCALE_WORD.exec(rest) ?? m.strict?.scale.exec(rest) ?? m.words.map(({ re }) => re.exec(rest)).find((found) => found !== null);
  return word != null && DIGIT_AFTER_GAP.test(rest.slice(word[0].length));
}

/** 大きさにも倍にも読める 1 文字 */
const LONE_LETTER = /^[^\S\r\n]*([kmbt])(?![A-Za-z])/i;
/** `L` はインドの `lakh` だけ（ほかの通貨では大きさ・容量） */
const LONE_LETTER_INR = /^[^\S\r\n]*([kmbtl])(?![A-Za-z])/i;
/** 前の数と後ろの額の前の印の間が範囲だけ（倍の 1 文字と横線まで） */
const RANGE_ONLY = /^[^\S\r\n]*(?:[kmbtl](?![A-Za-z]))?[^\S\r\n]*(?:[-\u2013\u2014~\u301c\u81f3\u5230]|(?:to|hanggang|hingga|sampai)(?![A-Za-z]))[^\S\r\n]*$/i;
/** 前の数のすぐ後ろ（空白だけ）の数 */
const NUMBER_BEFORE_MARK = /\d[\d.,]*[^\S\r\n]+$/;
/** その数に、ほかの通貨の記号かコードが付いている（印の無い数ではない） */
const OTHER_MARKED = /(?:[$\u20ac\u00a3\u00a5\uffe5\u20a9\u20ab\u20b1\u20b9\u20aa\u0e3f]|(?:^|[^A-Za-z])(?:Rp|Rs|RM|RMB|AUD|CNY|EUR|GBP|HKD|IDR|ILS|INR|JPY|KRW|MYR|NIS|PHP|SGD|THB|TWD|USD|VND))\.?[^\S\r\n]*$/i;
const COUNT_UNIT = /^[^\S\r\n]*(?:pcs?|nos?|pieces?|pax|x|g|gm|kg|ml|l)(?![A-Za-z])/i;

type Scaled = { start: number; word: boolean; letter?: string };

/** `Mi`・`Bi`（頭だけ大文字）＋空白＋大文字か数字は、品の名かもしれない（`R$ 199,90 Mi Band 6`） */
const PRODUCT_NAME = /^[^\S\r\n]+[MB]i[^\S\r\n]+[A-Z\d]/;
/** 単位 3 の数の後ろの飾りの横線 */
const COMMA_DECORATION = /^[.,:;][-\u2013\u2014](?!\d)/;

/** 行に 1 回だけ：倍の語か 1 文字が後ろに在る数 */
function scaledAmounts(m: Matchers, line: string, clusters: readonly Cluster[]): Scaled[] {
  const strict = m.strict!;
  const lone = m.currency === 'INR' ? LONE_LETTER_INR : LONE_LETTER;
  return clusters.flatMap((c): Scaled[] => {
    let rest = line.slice(c.end);
    const gap = LEADING_HS.exec(rest)![0].length;
    const suffix = suffixAt(m, line, c.end + gap);
    if (suffix) rest = rest.slice(gap + suffix.length);
    const letter = lone.exec(rest)?.[1].toLowerCase();
    if (letter !== undefined) return m.sizeNext.test(rest) ? [] : [{ start: c.start, word: false, letter }];
    return strict.scale.test(rest) || strict.scaleNear.test(rest) || SCALE_WORD.test(rest) ? [{ start: c.start, word: true }] : [];
  });
}

/**
 * 単位 2：`end` で終わる数より後ろの額に、倍の語が付いている（`RM1.2 - RM1.5 juta`）。
 * 1 文字は、大きさ（`M RM10 L RM12`）と分けるため、範囲でつながるか、前の数にも同じ字が付く時だけ
 */
function laterAmountScaled(m: Matchers, line: string, scaled: readonly Scaled[], end: number): boolean {
  const lone = m.currency === 'INR' ? LONE_LETTER_INR : LONE_LETTER;
  const own = lone.exec(line.slice(end))?.[1].toLowerCase();
  const rangeTo = (at: number): boolean => {
    const left = line.slice(end, at).replace(TRAILING_HS, '');
    const mark = prefixStart(m, left);
    return RANGE_ONLY.test(mark < 0 ? left : left.slice(0, mark));
  };
  return scaled.some(({ start, word, letter }) => start >= end && (word || letter === own || rangeTo(start)));
}

/** 1 行を読む */
function readLine(m: Matchers, line: string, nextLine: string, unmarkedIntegerAllowed: boolean, screen: StrictScreen & { unitNote: boolean }, oddQuotes: boolean, dashEnds: ReadonlySet<number>): ItemReading[] {
  const { spec, strict } = m;
  const comma = isComma(m);
  const spaced = strict?.spacedGroups === true;
  const out: ItemReading[] = [];
  const clusters = findClusters(line);
  if (clusters.length === 0) return out;
  const spans = nonPriceSpans(line);
  const otherCurrency = lineHasOtherCurrency(m, line);
  const thousandsNote = screen.unitNote || lineHasUnitNote(line, m.currency);
  const perLitre = PER_LITRE.test(line);

  const scaled = strict ? scaledAmounts(m, line, clusters) : [];

  // まとまりの並びを項目にする。chain は 1 つの数（つないだ値と、末尾だけの読み）
  type Item = { cluster: Cluster; tail?: Cluster };
  const items: Item[] = [];
  const chains = spacedChains(line, clusters, comma || spaced ? spec.prefix : undefined);
  for (let i = 0; i < clusters.length; i++) {
    const chain = chains.find((c) => c.from === i);
    if (!chain) {
      items.push({ cluster: clusters[i] });
      continue;
    }
    const first = clusters[chain.from];
    const last = clusters[chain.to];
    const joined: Cluster = {
      start: first.start,
      end: last.end,
      // 単位 3 は桁の区切りの `.` でつなぎ、同じ表で読む。末尾だけの読みは出さない。
      // `spacedGroups` は `,` でつなぐ（最後の組がコンマの小数なら、桁は `.`：`1 299,99`→`1.299,99`）
      token: clusters.slice(chain.from, chain.to + 1).map((c) => c.token).join(comma || (spaced && /,\d{1,2}$/.test(last.token)) ? '.' : spaced ? ',' : ''),
      parts: clusters.slice(chain.from, chain.to + 1).map((c) => c.start),
    };
    if (spec.spaceGroups) {
      items.push(comma || spaced ? { cluster: joined } : { cluster: joined, tail: last });
      i = chain.to;
      continue;
    }
    // 空白の区切りを持たない通貨：印の付いた並びは、どの部分も値にしない。印が無ければ別々の数
    const left = line.slice(0, first.start).replace(TRAILING_HS, '');
    const afterGap = LEADING_HS.exec(line.slice(last.end))![0].length;
    if (prefixStart(m, left) >= 0 || suffixAt(m, line, last.end + afterGap) !== null) {
      i = chain.to;
      continue;
    }
    items.push({ cluster: clusters[i] });
  }

  const sides = lineSides(m, line, items.map((item) => item.cluster));
  // 値段の終わりと認める別のラベルは通貨のコードと通貨名だけ（国の形容詞は品の名にもなる：`2 Thai massages`）
  const labelStarts = new Set(findLabels(m, line, fold(line)).filter((label) => label.kind === 'code' || label.kind === 'currency').map((label) => label.start));
  let consumed = 0; // 前の数が使った印の終わり（1 つの印は 1 つの数にだけ）
  let blockedPrefixAt = -1; // 前の数とも次の数とも決められない印の位置
  let dropNext = false; // 倍の語に続く数（`2 triệu 500 nghìn` の 500・`2 mil 500` の 500）
  let prefixedEnd = -1; // 自分の前の印の付いた数の終わり
  let gluedAt = -1; // 単位 3：前の数に接した後ろの印のすぐ後ろ（`35zł45zł`）
  // 単位 3：前の額（印ごと）を 1 つの語に置き換えた行の頭と、置き換え終わった位置。額ごとに作り直さない（長い行で遅くなる）
  let replaced = '';
  let replacedTo = 0;
  for (const { cluster, tail } of items) {
    const { start, end, token } = cluster;
    if (dropNext) {
      dropNext = amountContinues(m, line.slice(end));
      continue;
    }

    const near = sides.amounts.get(start) ?? {};
    const direction = sides.direction === 'outer' ? (near.before ? 'before' : 'after') : sides.direction;
    // 後ろのラベルの次がすぐ数の時、記号の無い数はそのラベルを印にしない（`Table 12  CAD 0,90`）
    const bareBeforeNumber = direction === 'after' && near.after !== undefined && /^\s*\d/.test(line.slice(near.after.end))
      && !/[$€£¥₱₩₫]\s*$/.test(line.slice(0, start)) && !/^[^\S\r\n]*[$€£¥₱₩₫]/.test(line.slice(end));
    const ownSide = direction !== null && direction !== 'none' && near[direction]?.own === true && !bareBeforeNumber;

    // 前の印
    const left = line.slice(0, start).replace(TRAILING_HS, '');
    let mark: Mark = { marked: false, ambiguous: false };
    const at = prefixStart(m, left);
    // 単位 2：前の数に接して次の数と離れた印（`10RM 2 pc`）は、次の数の印にしない
    const touchesPrevious = strict !== undefined && isDigit(line[at - 1]) && left.length < start;
    // 左の数に自分の前の印が在る（`₱85₱120`・`R$ 49,90R$ 39,90`）：その印は次の数の前の印
    const afterPrefixed = strict !== undefined && at >= 0 && at === prefixedEnd;
    if (at >= 0 && at >= consumed && at !== blockedPrefixAt && (!touchesPrevious || comma)) mark = { marked: true, ambiguous: false };
    // 単位 2：印の無い前の数のすぐ後ろの印（`10 Rs 2`）は、前の数の物かもしれない。量の語が続けば次の数の印にせず、ほかは確かにしない
    const previous = mark.marked && strict !== undefined && left.length < start ? NUMBER_BEFORE_MARK.exec(line.slice(0, at)) : null;
    const beforePrevious = previous ? line.slice(0, previous.index).replace(TRAILING_HS, '') : '';
    if (previous && prefixStart(m, beforePrevious) < 0 && !OTHER_MARKED.test(beforePrevious)) {
      mark = COUNT_UNIT.test(line.slice(end)) ? { marked: false, ambiguous: false } : { marked: true, ambiguous: true };
    }
    // 印の両側が数字に接する（`4₱99`・`34kr50` の後ろの数。設計 単位 3 §5-2 の 4）
    if (strict !== undefined && mark.marked && isDigit(line[at - 1]) && (left.length === start || comma) && !afterPrefixed) mark = { marked: true, ambiguous: true };
    const ownPrefix = mark.marked;
    if (ownPrefix) prefixedEnd = end;
    const glued = comma && gluedAt === start;
    if (glued) mark = { marked: true, ambiguous: true };
    let prefixText = ownPrefix ? left.slice(at).toLowerCase() : '';
    // 後ろ向きの行のコードは、前の額のラベル
    if (direction === 'after' && prefixText !== '' && !m.symbolMark.test(prefixText)) prefixText = prefixText.endsWith('$') ? '$' : '';
    if (ownPrefix && prefixText === '') mark = { marked: false, ambiguous: false };

    // 飾り・倍の語
    let pos = end;
    const decoration = (comma ? COMMA_DECORATION : DECORATION).exec(line.slice(pos)) ?? strict?.trailer?.exec(line.slice(pos));
    if (decoration) pos += decoration[0].length;
    let multiplier = 0;
    for (const word of m.words) {
      const found = word.re.exec(line.slice(pos));
      if (!found) continue;
      const next = pos + found[0].length;
      // 後ろが英字・数字なら倍の語でない（`25kg`・`2tr5`）。自分の後ろの印と `d` は別
      const attached = isLetter(line[next]) || isDigit(line[next]);
      const dAfter = spec === PRICE_READING_SPECS.VND && /^d/i.test(line.slice(next)) && !isLetter(line[next + 1]) && !isDigit(line[next + 1]);
      if (attached && !dAfter && suffixAt(m, line, next) === null) continue;
      multiplier = word.multiplier;
      pos = next;
      break;
    }
    // 百万の語の後ろに数が続く形（`2 tr 500`・`2 juta 500 ribu`）は 1 つの額なので、どちらの数も値にしない
    if (multiplier === 1_000_000 && DIGIT_AFTER_GAP.test(line.slice(pos))) {
      dropNext = true;
      continue;
    }

    // 読めない倍の語が続く数は、一部だけを値にしない
    const size = m.sizeNext.test(line.slice(pos));
    const productName = comma && PRODUCT_NAME.test(line.slice(pos));
    if ((!size && !productName && strict?.scale.test(line.slice(pos))) || SCALE_WORD.test(line.slice(pos)) || (multiplier === 0 && SCALE_LETTER_TOUCHING.test(line.slice(pos)))) {
      dropNext = amountContinues(m, line.slice(pos));
      continue;
    }
    const scaleLetter = !size && SCALE_LETTER_SPACED.test(line.slice(pos));

    // 後ろの印
    const gapBefore = LEADING_HS.exec(line.slice(pos))![0].length;
    let addressMark = false;
    let suffix = suffixAt(m, line, pos + gapBefore);
    if (suffix) {
      const mark = line.slice(pos + gapBefore, pos + gapBefore + suffix.length);
      if (NEEDS_DOLLAR.test(mark) && !prefixText.includes('$')) suffix = null;
      // `1500 đ/c` は住所かもしれない。区切りのある額の `15.000đ/c`（1 個あたり）は読む
      else if (ADDRESS_MARK.test(line.slice(pos + gapBefore)) && (!/[.,'’]\d{3}/.test(token) || /^đ\/c\s*:/i.test(line.slice(pos + gapBefore)))) addressMark = true;
      // `00482 $!13.50`：空白の後の `$` に崩れた数字が続く時は、次の数の印
      else if (mark === '$' && gapBefore > 0 && GARBLED_NUMBER.test(line.slice(pos + gapBefore + 1))) suffix = null;
    }
    // 前向きの行のコード・国名は、次の額のラベル
    if (suffix && direction === 'before') {
      const mark = line.slice(pos + gapBefore, pos + gapBefore + suffix.length);
      if (!m.symbolMark.test(mark.toLowerCase()) && /^[A-Za-z]/.test(mark) && /\d/.test(line.slice(pos + gapBefore + suffix.length))) suffix = null;
    }
    let hasSuffix = false;
    let suffixText = '';
    let rawSuffix = '';
    if (suffix) {
      const suffixEnd = pos + gapBefore + suffix.length;
      const gapAfter = LEADING_HS.exec(line.slice(suffixEnd))![0].length;
      const beforeNumber = suffix.alsoPrefix && DOLLAR_DIGIT.test(line.slice(suffixEnd))
        && (isDigit(line[suffixEnd + gapAfter]) || /^(?:can|cdn)$/i.test(line.slice(pos + gapBefore, suffixEnd)));
      const frenchOwn = !ownPrefix && /,\d{2}$/.test(token) && line[pos + gapBefore] === '$' && !DECIMAL_NEXT.test(line.slice(suffixEnd));
      if (!beforeNumber || (gapBefore === 0 && gapAfter > 0) || frenchOwn) {
        hasSuffix = true;
        rawSuffix = line.slice(pos + gapBefore, suffixEnd);
        suffixText = rawSuffix.toLowerCase();
        pos = suffixEnd;
        consumed = suffixEnd;
      } else if (gapBefore > 0 && gapAfter > 0 && line.slice(pos + gapBefore, suffixEnd).toLowerCase() !== prefixText) {
        // 両側に空白（`12.50 AUD 2`）：前の数の印かもしれないので次の数には使わせない。前の印が無ければ前の数も確かにしない。
        // 前の数の前の印と同じ印のくり返し（`$ 12.50 $ 15.00`）は次の数の前の印
        if (!ownPrefix) mark = { marked: true, ambiguous: true };
        blockedPrefixAt = pos + gapBefore;
      }
    }
    // `Set 2 AED 50`：決められない印の後ろの数も、候補に残す
    if (strict?.keepBoth === true && at >= 0 && at === blockedPrefixAt && !hasSuffix) mark = { marked: true, ambiguous: true };
    if (comma) {
      // 印の両側が数字・両側が空白の形は、前後の数を候補に残して確かにしない（設計 単位 3 §5-2 の 4）
      const doubt = () => { mark = { marked: true, ambiguous: true }; };
      if (suffix && !hasSuffix && !ownPrefix && gapBefore === 0 && isDigit(line[pos + suffix.length])) doubt();
      // `35zł45zł`・`4zł99`
      if (hasSuffix && !ownPrefix && gapBefore === 0 && isDigit(line[pos])) { doubt(); gluedAt = pos; }
      // `kr 35kr 40`
      if (hasSuffix && ownPrefix && gapBefore === 0 && /^[^\S\r\n]\d/.test(line.slice(pos))) gluedAt = pos + 1;
      // `199 Kč149 Kč`：次の数にも自分の後ろの印が在る
      if (suffix && !hasSuffix && !ownPrefix && gapBefore > 0 && isDigit(line[pos + gapBefore + suffix.length])
        && m.markedNumber.test(line.slice(pos + gapBefore + suffix.length))) doubt();
      if (at >= 0 && at === blockedPrefixAt && !hasSuffix) doubt();
    }
    // 通貨名の無い横線の札（`699:-`）は後ろの印に数える（`STRICT` の印ではない）
    if (comma && !hasSuffix && !ownPrefix && decoration && spec.suffix.includes(decoration[0])) {
      hasSuffix = true;
      suffixText = decoration[0];
      consumed = pos;
    }
    if (hasSuffix) mark = { marked: true, ambiguous: mark.ambiguous };
    if (ownSide) mark = { marked: true, ambiguous: false };

    // VND の `d`（OCR が `đ` を読んだ形）
    let dLike = false;
    if (spec === PRICE_READING_SPECS.VND && !hasSuffix && /^d/i.test(line.slice(pos)) && !isLetter(line[pos + 1]) && !isDigit(line[pos + 1])) {
      dLike = multiplier > 0 || /[.,'’]\d{3}/.test(token) || cluster.parts.length > 1;
      if (dLike) pos += 1;
    }

    if (spans.some(([from, to]) => start < to && end > from)) continue;
    if (!ownPrefix && !glued && isLetter(line[start - 1])) continue;
    if (!ownPrefix && (line[start - 1] === '_' || line[start - 1] === '#')) continue;
    if (hasSuffix && (SCALE_WORD.test(line.slice(pos)) || strict?.scale.test(line.slice(pos)))) continue;
    // 小さい単位は足し算しないので、その数も、前の数も値にしない
    // 単位 3 の小さい単位は数の直後だけ（後ろの印の後ろは見ない）
    if (!(comma && hasSuffix) && (strict?.minor.test(line.slice(pos)) || (hasSuffix && strict?.minorTouching?.test(line.slice(pos))))) continue;
    // 他の通貨の印が直前に付いた数は候補にしない。後ろに自分の明示の印がある時は確かでないまま残す
    const beforePrefix = ownPrefix ? line.slice(0, at) : line.slice(0, start);
    // 右から左の値札：額の左の倍の語も、右に在る時と同じ扱い
    if (strict?.scaleBefore?.test(beforePrefix)) continue;
    let disputed = false;
    if (!ownSide && (!ownPrefix || prefixText === '$') && foreignMarkerBefore(m, beforePrefix, ownPrefix)) {
      if (!hasSuffix || suffixText === '$' || suffixText === YUAN || suffixText === 'pesos' || strict?.shared?.test(suffixText)) continue;
      disputed = true;
    }
    if (!ownSide && !hasSuffix && foreignMarkerAfter(m, line.slice(pos))) continue;

    const attachedLetter = isLetter(line[pos]) || line[pos] === '_';
    const rest = line.slice(pos);
    // 数の途中で切れた形（`12. 50`・`4 ,99`、改行をまたぐ `$4.` と `99`）は、前だけを値にしない
    const broken = !hasSuffix && multiplier === 0 && (
      (spec.form === 'decimal' ? BROKEN_DECIMAL_REST : BROKEN_INTEGER_REST).test(rest) ||
      (/^[.,]\s*$/.test(rest) && /^\s*\d{2,3}(?![\d.,])/.test(nextLine))
    );
    // VND の住所（`1015 Đ. Trần`・`1015 Đ Trần`）：区切りの無い数＋`Đ.`・`đ`＋大文字の語
    const address = spec === PRICE_READING_SPECS.VND && /^\d+$/.test(token) && isStreetAbbreviation(line.slice(end));
    // `mil 200 pesos` は 1,200。簡体の `价` と `元` の行は人民元の定価（`定价 58.00元`）
    const otherScale = (m.currency === 'MXN' && /(?:^|[^a-zà-ÿ])mil\s+$/i.test(line.slice(0, start)))
      || (m.currency === 'HKD' && suffixText === YUAN && /\u4ef7/.test(line) && !/\u6e2f/.test(line));
    // 設計 §2-D：記号も区切りも無く、前の英字のコードだけが頼りの整数は、下の 2 つを満たす時だけ確か
    const codeStart = ownPrefix && /^[a-z. ]+$/.test(prefixText) && !m.symbolMark.test(prefixText) ? at
      : !ownPrefix && ownSide && direction === 'before' ? near.before!.start : -1;
    const signs = strict ? UNIT2_SIGNS : OTHER_SIGNS;
    const codeOnly = codeStart >= 0 && !hasSuffix && !dLike && /^\d+$/.test(token) && !signs.before.test(left) && !signs.after.test(rest);
    const unproven = codeOnly && !(
      // 1. コードより前にほかの数が無い（どの数の直前にもコードが付く並びは別）
      clusters.every((c) => c.start >= codeStart || CODE_BEFORE.test(line.slice(0, c.start)) || strict?.quantity?.test(line.slice(c.end)) === true)
      // 2. 数の後ろが、終わり・区切り・別のラベル・値段の単位
      && (PRICE_END.test(rest) || labelStarts.has(pos + LEADING_HS.exec(rest)![0].length))
    );
    // `Rp` は記号の扱いで上の条件に当たらないので、見出しの文と次の文の数がつながった形だけ別に見る（`Harga dalam Rp 2026 menu`）
    const rpHeading = ownPrefix && /^rp\.?$/.test(prefixText) && /^\d+$/.test(token) && !hasSuffix
      && /(?:^|[^a-z])dalam\s+$/i.test(line.slice(0, at)) && /^\s+[a-z]{2,}/i.test(rest);
    // 空白の桁は確かでない。単位 3 の「自分の前の印＋頭 1 桁＋組 1 つ」（`kr 1 299`）だけは別
    const spacedDoubt = cluster.parts.length > 1 && !((comma || spaced) && ownPrefix && cluster.parts.length === 2 && /^\d[.,]/.test(token));
    // `CHF 3 200 g`：つないだ組のすぐ後ろが量の語なら、1 つの額ではないかもしれない
    const spacedQuantity = spaced && cluster.parts.length > 1 && strict?.quantity?.test(line.slice(end)) === true;
    const quotedGroup = oddQuotes && /,\d{3}/.test(token);
    const uncertainBase = glued || rpHeading || unproven || mark.ambiguous || spacedDoubt || scaleLetter || disputed || address || addressMark || otherScale
      || (strict !== undefined && laterAmountScaled(m, line, scaled, end)) || spacedQuantity || quotedGroup;
    // 単位 3：左の文は、前の額を印ごと 1 つの語に置き換えてから見る。`0,5 l` は語で終わるのと同じ
    let leftText = line.slice(0, start);
    let restText = rest;
    let leftOfPrefix = beforePrefix;
    if (comma) {
      if (replacedTo > 0) leftText = replaced + line.slice(replacedTo, start);
      leftText = leftText.replace(/\d[.,]\d{1,2}([^\S\r\n]*)l([^\S\r\n]*)$/i, 'www$2');
      if (mark.marked) {
        const from = ownPrefix ? at : start;
        if (from >= replacedTo) replaced += `${line.slice(replacedTo, from)}www`;
        replacedTo = Math.max(replacedTo, pos);
      }
      // 次の額の前の印が続く時（`R$49,90R$39,90`）は、右は閉じている
      if (ownPrefix && !hasSuffix && prefixStart(m, rest.replace(/\d[^]*$/, '').replace(TRAILING_HS, '')) === 0) restText = '';
      // `R$` の `$` を、数字の間の `$`（`12$99`）と見ない
      if (afterPrefixed) leftOfPrefix = `${beforePrefix} `;
    }
    const evidence: Omit<Evidence, 'digits'> = {
      m, spec, prefix: prefixText, suffix: suffixText, beforePrefix: leftOfPrefix, left: leftText, rest: restText, otherCurrency, thousandsNote, perLitre,
      side: direction === null ? null : ownSide ? direction : 'none',
      dollarOnLine: line.includes('$'),
      codeLabel: ownSide && near[direction!]?.kind === 'code',
      foreignNear: DOLLAR_CURRENCIES.includes(m.currency) && [near.before, near.after].some((l) => l !== undefined && !l.own),
    };

    // 自分の印があり、確かでない理由が外貨でない額。行の 1 つ目なら、後ろの額だけを出さない
    const foreignReason = disputed || direction !== null || otherCurrency || evidence.foreignNear;
    const push = (value: number, text: string, uncertain: boolean, index: number) => {
      if (!(value > 0) || value < spec.min) return;
      if (value > (mark.marked ? spec.max : spec.form === 'decimal' ? UNMARKED_DECIMAL_MAX : spec.max)) return;
      const unsure = uncertain || value < spec.confidentMin;
      out.push({ value, text, uncertain: unsure, held: unsure && mark.marked && !foreignReason, at: index });
    };

    // 通貨名の無い横線の札：数に接した横線 1 本だけが印。CHF は書き直した後なので、書き直した位置で見る
    const bare = strict?.bareDash !== undefined && !ownPrefix && (comma
      ? BARE_SUFFIX.test(suffixText) && BARE_TOUCH.test(line.slice(end))
      : !hasSuffix && !ownSide && dashEnds.has(end));
    const readOne = (digits: string, index: number) => {
      if (broken) return;
      const suffix = bare && !suffixText ? '.-' : suffixText;
      const uncertain = uncertainBase || !mayBeConfident({ ...evidence, suffix, digits }) || !strictOk(m.currency, {
        line, prefix: prefixText, suffix, rawPrefix: ownPrefix ? left.slice(at) : '', rawSuffix, before: beforePrefix, rest: restText,
        // 書き直した `.00` を外して、整数の額として行の分かれを見る
        digits: bare && !comma ? digits.replace(/\.00$/, '') : digits, bare,
      }, screen);
      if (spec.form === 'integer') {
        if (attachedLetter) return;
        if (multiplier > 0) {
          const value = multiplied(digits, multiplier);
          if (value === null) return;
          if (!mark.marked && !unmarkedIntegerAllowed) return;
          push(value, String(value), uncertain || dLike, index);
          return;
        }
        const reading = readIntegerToken(digits);
        if (!reading) return;
        // 単位 3（HUF）：印の無い額は出さない。`1,299` は候補だけ
        if (comma && !mark.marked) return;
        if (comma && /,\d{3}/.test(digits)) reading.uncertain = true;
        if (!mark.marked && !dLike) {
          if (!unmarkedIntegerAllowed || !reading.grouped || reading.value < spec.confidentMin || UNIT_AFTER.test(rest) || PERCENT_AFTER.test(rest)) return;
        }
        push(reading.value, String(reading.value), uncertain || reading.uncertain, index);
        return;
      }

      if (strict?.noValue?.test(digits)) return;
      const reading = strict?.lakhGroups?.test(digits)
        ? { amounts: [decimalAmount(digits.replace(/,/g, ''), false)], plain: false }
        : (comma ? readCommaToken : readDecimalToken)(digits);
      if (!reading) return;
      if (mark.marked) {
        if (PERCENT_AFTER.test(rest)) return;
        // 量の単位が続く数：`$` の付いた物は確かでないまま出し、コードや後ろの印だけの物は読まない
        // 小数 1 桁＋`L` は後ろに数があっても容量（`$ 1.5 L $5`）
        const quantity = !/[.,]\d{2}$/.test(digits) && !m.sizeNext.test(rest)
          && (QUANTITY_AFTER.test(rest) || (/[.,]\d$/.test(digits) && /^\s*l(?![a-z])/i.test(rest)));
        // `$` の無い前の印では、`L` の後ろに数があっても大きさではなく容量（`NZD 1.5 L`）
        if ((quantity || (!/[.,]\d{2}$|^\d+$/.test(digits) && /^\s*l(?![a-z])/i.test(rest))) && !prefixText.includes('$') && !(strict && m.symbolMark.test(prefixText))) return;
        const whole = /^\d+/.exec(digits)![0];
        // 弱い印だけの 1 桁は、階や番号と見分けられないので候補にも出さない
        if (strict?.weakNeedsTwoDigits && ownPrefix && !hasSuffix && /^\d$/.test(digits) && strict.weak.test(left.slice(at))) return;
        if (reading.plain && whole.length > (strict?.plainDigits ?? PLAIN_DIGITS_MAX)) return;
        for (const a of reading.amounts) push(a.value, a.text, uncertain || a.uncertain || quantity, index);
        return;
      }
      // 印の無い数字は小数 2 桁の形だけ（USD と同じ）。空白でつないだ値（`5 125.00`）は 4 桁以上でも並べる
      const joinedPlain = cluster.parts.length > 1 && /^\d+\.\d{2}$/.test(digits);
      // 単位 3 の印の無い数は、コンマの小数も。`0,5 l` は量
      const commaPlain = comma && /^(?:\d{1,4}[.,]\d{2}|\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2})$/.test(digits);
      if (comma && (!commaPlain || /^[^\S\r\n]*l(?![a-z])/i.test(rest))) return;
      if (!commaPlain && !joinedPlain && !/^(?:\d{1,3}(?:,\d{3})*\.\d{2}|\d{1,3}(?:([.,])\d{3})+\1\d{2}|\d{1,4}\.\d{2}\.\d{1,4}\.\d{2})$/.test(digits)) return;
      if (attachedLetter || NOT_PRICE_AFTER_DECIMAL.test(rest.slice(0, 12))) return;
      for (const a of reading.amounts) push(a.value, a.text, uncertain || a.uncertain, index);
    };

    readOne(token, start);
    // 末尾だけの読みも、つないだまとまりと同じく確かにしない
    if (tail) readOne(tail.token, tail.start);
  }
  return out;
}

/**
 * 候補だけに足す形（確かにはしない）。
 * SEK：時刻としてあり得ないコロンの額（時が 24 以上か分が 60 以上。`29:90`・`129:50/kg`。`kl` の後ろは除く）と、`kr 49`。
 * ZAR：後ろに量の単位が在る `R5 500 g` の、前の数
 */
type CandidateOnly = {
  /** 1 つ目の括弧は、すぐ前の 1 字（後読みの代わり） */
  re: RegExp;
  /** `before`＝その 1 字までの文 */
  value: (found: RegExpMatchArray, before: string) => number | null;
};
const CANDIDATE_ONLY: Readonly<Record<string, readonly CandidateOnly[]>> = {
  SEK: [
    {
      re: /(^|[^\d:.,])(\d{1,3}):(\d{2})(?![\d:])/g,
      value: (found, before) => ((Number(found[2]) >= 24 || Number(found[3]) >= 60) && !/(?:^|[^A-Za-z])kl\.?\s{0,2}$|\d[^\S\r\n]$/i.test(before) ? Number(`${found[2]}.${found[3]}`) : null),
    },
    {
      re: /(^|[^A-Za-z\u00c0-\u024f\d])kr\.?[^\S\r\n]?(\d{2,4})(?![\d.,:]|[^\S\r\n]\d{3}|\s?%|\s?(?:g|kg|ml|cl|l|st)(?![A-Za-z]))/gi,
      value: (found, before) => (/\d\s?$/.test(before) ? null : Number(found[2])),
    },
  ],
  ZAR: [{ re: /(^|[^A-Za-z])R[^\S\r\n]?([1-9]\d{0,2})[^\S\r\n]+\d{2,4}[^\S\r\n]?(?:g|kg|ml|cl|l)(?![A-Za-z])/g, value: (found) => Number(found[2]) }],
};

/** 仕様の表にある通貨の値札を読む（出現順・重複なし。どこかで確かに読めた金額は確か）。表に無い通貨は空 */
export function readSpecPrices(text: string, currency: string, options: SpecReadOptions = {}): SpecReading[] {
  const m = matchersFor(currency);
  if (m === null) return [];
  const byValue = new Map<string, SpecReading>();
  const lines = text.normalize('NFC').split(/\r\n|\r|\n/);
  const own = screenEvidence(lines, currency);
  const screen = {
    cents: options.cents === true || own.cents,
    broken: new Set([...(options.broken ?? []), ...own.broken]),
    unitNote: options.unitNote === true || own.unitNote,
    rival: options.rival === true || own.rival,
    splitCents: options.splitCents === true || own.splitCents,
    splitWhole: options.splitWhole === true || own.splitWhole,
    splitColon: options.splitColon === true || own.splitColon,
    // 渡された時は、それだけを使う（段落へつないだ文で見ると、別の行の語と数が隣り合う）
    proof: options.proof ?? own.proof,
    otherMark: options.otherMark === true || own.otherMark,
    brokenDash: new Set([...(options.brokenDash ?? []), ...own.brokenDash]),
  };
  for (const [i, raw] of lines.entries()) {
    const line = rewriteLine(m.strict, raw);
    const unmarkedIntegerAllowed = !SKIP_UNMARKED_INTEGER_LINE.some((re) => re.test(line));
    const items = readLine(m, line, lines[i + 1] ?? '', unmarkedIntegerAllowed, screen, m.strict?.quoteGroup?.test(raw) === true, bareDashEnds(m.strict, raw)).sort((a, b) => a.at - b.at);
    const skip = options.firstOnly === true && items[0]?.held === true;
    for (const item of skip ? items.map((found) => ({ ...found, uncertain: true })) : items) {
      const prev = byValue.get(item.text);
      if (prev == null) byValue.set(item.text, { value: item.text, uncertain: item.uncertain });
      else if (!item.uncertain) prev.uncertain = false;
    }
    for (const { re, value } of CANDIDATE_ONLY[currency] ?? []) {
      for (const found of raw.matchAll(re)) {
        const made = value(found, raw.slice(0, found.index! + found[1].length));
        if (made === null || made < m.spec.min || made > m.spec.max) continue;
        const key = made.toFixed(2);
        if (!byValue.has(key)) byValue.set(key, { value: key, uncertain: true });
      }
    }
  }
  return [...byValue.values()];
}

/** コロンを小数に使う通貨（SEK）の、自分の印の付いた `29:90 kr` を `29,90 kr` にする。ほかの通貨の文は変えない */
export const specColonText = (text: string, currency: string): string =>
  (STRICT[currency]?.colonDecimal === true ? colonAsDecimal(text) : text);

/** 値札だけの行（印と数・倍の語・飾りだけ）。表に無い通貨は偽 */
export function isSpecPriceOnlyLine(line: string, currency: string): boolean {
  const m = matchersFor(currency);
  if (m === null || !/\d/.test(line)) return false;
  let text = withoutDecoration(m, rewriteLine(m.strict, line.normalize('NFC')));
  // 単位 2：印の在る行は、値札の語・`!`・範囲の横線が残っても値札だけの行（`$` の通貨は `$`＋数字の行を残さない）
  if (m.strict && (text.search(m.marksBefore) >= 0 || text.search(m.marksAfter) >= 0)) {
    text = withoutDecoration(m, text.replace(TAG_WORDS_AFTER, '$1').replace(TAG_RANGE, '$1 '));
  }
  // 単位 3：後ろの印の後ろの範囲の横線（`85 kr – 110 kr`）
  if (isComma(m)) text = text.replace(RANGE_AFTER_MARK, '$1 ');
  // 書き直しの置き字（`)`・`'`）は、無い物と見る（`SAR 45 calories: 451`）
  if (m.strict?.rewrite) text = text.replace(PLACEHOLDER, '$1');
  return m.priceOnly.test(text.trim());
}

const PLACEHOLDER = /(^|\s)[)'](?=\s|$)/g;
const TAG_WORDS_AFTER = /(\d)[^\S\r\n]*(?:(?:each|ea|pp|pcs?|nett?|per[^\S\r\n]+(?:pax|pc|head|kg)|up|sahaja|shj|seorang|se(?:unit|kilo|keping|biji|bungkus)|lang|lamang|kada(?:[^\S\r\n]+isa)?)(?![A-Za-z])|!+)/gi;
const RANGE_AFTER_MARK = /([^\s\d])[^\S\r\n]+[-\u2013\u2014~][^\S\r\n]+(?=\d)/g;
const TAG_RANGE = /(\d)[^\S\r\n]*[-\u2013\u2014~\u301c](?=[^\S\r\n]*[^\s\d\-]{0,6}[^\S\r\n]?\d)/g;

/** 単位 2 の通貨：印の付いた数の後ろの飾り（`RM68++`・`₱20 only`・`RM50/-`）を消す */
const withoutDecoration = (m: Matchers, text: string): string => (m.strict ? text.replace(m.strict.decoration, '$1') : text);

/** `元` は語の頭でない時だけ消す */
const markPattern = (token: string): string =>
  token === YUAN ? `${YUAN}(?!${YUAN_FOLLOWED_BY_WORD.source.slice(1)})` : tokenPattern(token);

/**
 * 品名を取り出す前に、数字に接した自分の印と倍の語（空白 1 つまで）を消す。数字は残す。表に無い通貨は何も変えない
 */
export function stripSpecPriceMarks(text: string, currency: string): string {
  const m = matchersFor(currency);
  if (m === null) return text;
  let base = text.normalize('NFC');
  if (m.strict?.endDash) base = base.replace(m.strict.endDash, '$1');
  base = withoutDecoration(m, base);
  if (m.dollarCountry) base = base.replace(m.dollarCountry, '$1');
  if (m.nounCan) base = base.replace(m.nounCan, '$1 ');
  return base.replace(m.marksBefore, '$1').replace(m.marksAfter, '$1');
}
