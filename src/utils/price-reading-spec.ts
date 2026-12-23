/**
 * 追加通貨（GX-19）の値札の読み取り（設計書 `design/gx19-price-reading-design-2026-12.md`）。
 * 既存の 7 通貨はここを通らない。`extract-prices.ts` の入口の門の後ろからだけ呼ぶ。
 *
 * 流れは 1 本：行ごとに数字のまとまりを切り出す → 印を割り当てる（1 つの印は 1 つの数にだけ）→ まとまりごとに 1 回だけ判定する。
 * 値は既定で確かでない。`mayBeConfident`（設計 §2-A）の条件を全部満たした物だけ確かにする。
 * 数字は必ずまとまり全体で読み、読めないまとまりは候補にしない。後読みの正規表現は使わない（Hermes）。
 */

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
  /** 自分の国名（`$` の直前・数の直後の国名のうち、他の通貨の印にしない物） */
  countries: readonly string[];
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

type Extra = Partial<Pick<PriceReadingSpec, 'codePrefix' | 'countrySuffix' | 'countries' | 'spaceGroups'>>;

const decimal = (prefix: readonly string[], suffix: readonly string[], extra: Extra = {}): PriceReadingSpec => ({
  form: 'decimal', prefix, suffix, codePrefix: [], countrySuffix: [], countries: [], spaceGroups: false, min: 0, confidentMin: 0,
  max: 999_999.99, thousandWords: [], millionWords: [], ...extra,
});

const integer = (
  prefix: readonly string[], suffix: readonly string[], thousandWords: readonly string[], millionWords: readonly string[],
): PriceReadingSpec => ({
  form: 'integer', prefix, suffix, codePrefix: [], countrySuffix: [], countries: [], spaceGroups: true, min: 100, confidentMin: 1_000,
  max: 999_999_999, thousandWords, millionWords,
});

export const PRICE_READING_SPECS: Readonly<Record<string, PriceReadingSpec>> = {
  AUD: decimal(['A$', 'AU$', '$', 'AUD'], ['AUD', '$'], { codePrefix: ['AUD $', 'AU $'], countries: ['AU', 'AUST'] }),
  CAD: decimal(['CA$', 'C$', '$', 'CAD'], ['$', 'CAD', '$ CAD'], {
    spaceGroups: true, codePrefix: ['CAD $', 'CDN $', 'CAN $', 'CA $'], countrySuffix: ['CDN', 'CAN', 'CANADA', '$ CA'],
    countries: ['CAN', 'CANADA'],
  }),
  NZD: decimal(['NZ$', '$', 'NZD'], ['NZD', '$'], { codePrefix: ['NZD $', 'NZ $'], countries: ['NZ'] }),
  SGD: decimal(['S$', '$', 'SGD'], ['SGD', '$'], { codePrefix: ['SGD $'] }),
  HKD: decimal(['HK$', '$', 'HKD'], ['HKD', '$', YUAN], { codePrefix: ['HKD $', 'HK $'], countries: ['HK'] }),
  MXN: decimal(['MX$', '$', 'MXN'], ['MXN', '$', 'pesos'], { codePrefix: ['MXN $'] }),
  IDR: integer(['Rp', 'Rp.', 'IDR'], ['IDR', 'rupiah'], ['K', 'rb', 'ribu'], ['jt', 'juta']),
  VND: integer(['₫', 'đ', 'VND', 'VNĐ'], ['₫', 'đ', 'VND', 'VNĐ', 'đồng'], ['K', 'nghìn', 'ngàn'], ['tr', 'triệu']),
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
  'RMB', 'MOP', 'AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EGP', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'JPY', 'KRW', 'MXN',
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
  /** 長い順（`AU$` を `$` より先に） */
  prefixes: { re: RegExp; needsBoundary: boolean }[];
  suffixes: { re: RegExp; needsBoundary: boolean; alsoPrefix: boolean }[];
  words: { re: RegExp; multiplier: number }[];
  /** 他の通貨のコード・語（英字の境目つき）が行にある・直前にある・直後にある */
  foreignAnywhere: readonly RegExp[];
  foreignBefore: readonly RegExp[];
  foreignAfter: readonly RegExp[];
  /** `$` の直前・数の直後の他の国名 */
  countryBeforeDollar: RegExp;
  countryAfterNumber: RegExp;
  countryAfter: RegExp;
  foreignSigns: readonly string[];
};

const matcherCache = new Map<string, Matchers>();

export const isSpecCurrency = (currency: string): boolean => Object.prototype.hasOwnProperty.call(PRICE_READING_SPECS, currency);

function matchersFor(currency: string): Matchers | null {
  if (!isSpecCurrency(currency)) return null;
  const cached = matcherCache.get(currency);
  if (cached != null) return cached;
  const spec = PRICE_READING_SPECS[currency];
  const longFirst = (list: readonly string[]) => [...list].sort((a, b) => b.length - a.length);
  const prefixes = [...spec.prefix, ...spec.codePrefix];
  const lowerPrefixes = new Set(prefixes.map((t) => t.toLowerCase()));
  // `CAN $19.99` の CAN は次の数の前の印にもなる
  for (const t of spec.codePrefix) lowerPrefixes.add(t.replace(' $', '').toLowerCase());
  const codes = CURRENCY_CODE_LIST.filter((c) => c !== currency).join('|');
  // 記号でも英字の印。`Rp` は IDR の自分の印
  const letterMarks = `${codes}|RM|Rs|kr|NT${currency === 'IDR' ? '' : '|Rp|RP'}`;
  const own = new Set(allMarks(spec));
  const countries = ['US', 'USA', String.raw`U\.S\.(?:A\.)?`, 'NZ', 'AU', 'AUST', 'HK', 'NT', 'CAN', 'CANADA', 'UK']
    .filter((c) => !spec.countries.includes(c)).join('|');
  const bounded = (body: string) => `(?:^|[^A-Za-z])(?:${body})`;
  const made: Matchers = {
    spec,
    prefixes: longFirst(prefixes).map((t) => ({
      re: new RegExp(`${tokenPattern(t)}$`, 'i'),
      needsBoundary: isLetter(t[0]) || t[0] === '$',
    })),
    suffixes: longFirst([...spec.suffix, ...spec.countrySuffix]).map((t) => ({
      re: new RegExp(`^${tokenPattern(t)}`, 'i'),
      needsBoundary: isLetter(t[t.length - 1]),
      alsoPrefix: lowerPrefixes.has(t.toLowerCase()),
    })),
    words: [
      ...spec.thousandWords.map((w) => ({ word: w, multiplier: 1_000 })),
      ...spec.millionWords.map((w) => ({ word: w, multiplier: 1_000_000 })),
    ]
      .sort((a, b) => b.word.length - a.word.length)
      .map(({ word, multiplier }) => ({ re: new RegExp(`^${HS}?${escapeForRegExp(word)}`, 'i'), multiplier })),
    // `Rp`・`RM`・`Rs` は記号でも英字の印
    foreignAnywhere: [
      new RegExp(`${bounded(letterMarks)}(?![A-Za-z])`),
      /(?:^|[^A-Za-z])(?:usd|eur|gbp)(?![A-Za-z])/i,
      /R\$/,
      FOREIGN_WORDS,
    ],
    foreignBefore: [
      new RegExp(`${bounded(letterMarks)}\\.?$`),
      /(?:^|[^A-Za-z])(?:usd|eur|gbp)$/i,
      FOREIGN_WORDS_BEFORE,
    ],
    foreignAfter: [
      new RegExp(`^(?:${letterMarks})(?![A-Za-z])`),
      /^(?:usd|eur|gbp)(?![A-Za-z])/i,
      FOREIGN_WORDS_AFTER,
    ],
    countryBeforeDollar: new RegExp(`${bounded(countries)}${HS}*\\$`),
    countryAfterNumber: new RegExp(`\\d${HS}*(?:${countries})(?![A-Za-z])`),
    countryAfter: new RegExp(`^(?:${countries})(?![A-Za-z])`),
    foreignSigns: CURRENCY_SIGNS.filter((s) => !own.has(s)),
  };
  matcherCache.set(currency, made);
  return made;
}

/** 他の通貨を指す語 */
const FOREIGN_WORDS = /人民[幣币]|澳門|台幣|日幣|美元|歐元|(?:^|[^A-Za-z])(?:[Dd][Óó][Ll][Aa][Rr][Ee][Ss]|[Dd][Ll][Ll][Ss]|DLS)(?![A-Za-z])/;
const FOREIGN_WORDS_BEFORE = /(?:人民[幣币]|澳門[幣元]?|台幣|日幣|美元|歐元)$/;
const FOREIGN_WORDS_AFTER = /^(?:人民[幣币]|澳門|台幣|日幣|美元|歐元|(?:[Dd][Óó][Ll][Aa][Rr][Ee][Ss]|[Dd][Ll][Ll][Ss]|DLS)(?![A-Za-z]))/;

/** 数字のまとまり。joined＝空白の 3 桁区切りでつないだ値（parts は元のまとまりの開始位置） */
type Cluster = { start: number; end: number; token: string; parts: number[] };

const CLUSTER = /\d+(?:[.,'’]\d+)*/g;
const GROUP_SPACE = /^[  　  ]$/;

function findClusters(line: string): Cluster[] {
  const out: Cluster[] = [];
  CLUSTER.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CLUSTER.exec(line)) !== null) out.push({ start: m.index, end: m.index + m[0].length, token: m[0], parts: [m.index] });
  return out;
}

/** `1 250 000`・`1 250,00` のような並び（1〜3 桁＋（空白 1 つ＋ちょうど 3 桁）のくり返し。小数は最後だけ） */
function spacedChains(line: string, clusters: readonly Cluster[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let i = 0; i < clusters.length; i++) {
    if (!/^\d{1,3}$/.test(clusters[i].token)) continue;
    let j = i;
    while (j + 1 < clusters.length) {
      const next = clusters[j + 1];
      if (!GROUP_SPACE.test(line.slice(clusters[j].end, next.start))) break;
      if (!/^\d{3}(?:[.,]\d{1,2})?$/.test(next.token)) break;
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
const UNIT_AFTER = new RegExp(`^${HS}*(?:kcal|cal|ml|cl|kg|mg|gr|g|l|lt|ltr|oz|lbs?|cm|mm|km|m|pcs|pc|pack|mah)(?![${LAT}])`, 'i');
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
const SCALE_WORD = /^[^\S\r\n]*(?:(?:millones|millón|millions?|mil|mdp|mdd|mln|bn|billion|thousand|miliar|milyar|triliun|tỷ|tỉ|lakh|crore)(?![A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ])|百[萬万]|[萬万億亿千])/i;
/** 1 文字の倍の表記。数字に接していれば候補にしない・空白を挟めば確かにしない（大きさの `M` と区別できない） */
const SCALE_LETTER_TOUCHING = /^[kmbt](?![A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ]|\.[A-Za-z])/i;
const SCALE_LETTER_SPACED = /^[^\S\r\n]+[kmbt](?![A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ]|\.[A-Za-z])/i;

/** `元` を印とみなす直後の字（ほかの漢字が続く時は `元旦`・`元朗` などの語） */
const YUAN_FOLLOWED_BY_WORD = /^(?![起位份每個隻件包杯碗盒碟斤磅人打正整半兩])[㐀-䶿一-鿿]/;

/** 印の無い整数の形を読まない行 */
const SKIP_UNMARKED_INTEGER_LINE = [
  /\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}/,
  /\d{2,4}-\d{2,4}-\d{4}/,
  /\d{7,}/,
  /%/,
  /\d\s*(?:kcal|cal|ml|cl|kg|mg|gr|g|l|lt|ltr|oz|lbs?|cm|mm|km|pcs)(?![A-Za-zÀ-ɏ\u0300-\u036fḀ-ỿ])/i,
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
  for (const { re, needsBoundary } of m.prefixes) {
    const found = re.exec(left);
    if (!found) continue;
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
  for (const { re, needsBoundary, alsoPrefix } of m.suffixes) {
    const found = re.exec(rest);
    if (!found) continue;
    if (needsBoundary && isLetter(rest[found[0].length])) continue;
    if (found[0] === YUAN && YUAN_FOLLOWED_BY_WORD.test(rest.slice(1))) continue;
    return { length: found[0].length, alsoPrefix };
  }
  return null;
}

/** 他の通貨の印が行のどこかにある */
function lineHasOtherCurrency(m: Matchers, line: string): boolean {
  if (m.foreignAnywhere.some((re) => re.test(line)) || m.foreignSigns.some((s) => line.includes(s))) return true;
  if (m.countryBeforeDollar.test(line) || m.countryAfterNumber.test(line)) return true;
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
  if (dollar) return m.foreignBefore.some((re) => re.test(left)) || m.countryBeforeDollar.test(`${left}$`);
  if (m.foreignBefore.some((re) => re.test(left))) return true;
  const spaced = left.length < head.length;
  // `$` は自分の印でない形（`US$`・`R$`・他の通貨の `$`）の時だけ
  const sign = left.endsWith('$') && prefixStart(m, left) < 0 ? '$' : m.foreignSigns.find((s) => left.endsWith(s));
  if (sign === undefined) return false;
  return !(spaced && isDigit(left[left.length - sign.length - 1]));
}

/** 直後に他の通貨の印が付いている。次の数の前の印（印＋省ける `$`＋数字）は数えない */
function foreignMarkerAfter(m: Matchers, rest: string): boolean {
  const gap = LEADING_HS.exec(rest)![0].length;
  const right = rest.slice(gap);
  const length = m.foreignSigns.find((s) => right.startsWith(s))?.length
    ?? [...m.foreignAfter, m.countryAfter].map((re) => re.exec(right)?.[0].length).find((n) => n !== undefined);
  if (length === undefined) return false;
  return !(gap > 0 && new RegExp(`^${HS}*\\$?${HS}*\\d`).test(right.slice(length)));
}

/** 区切りになる字 */
const SEP = `[.,'\u2019:;\\-\u2013\u2014~${String.fromCharCode(0xb7, 0x2022, 0x30fb, 0x301c)}]`;
/** 後ろの印だけの数の左が閉じていない：数字＋（空白か区切り）・区切り・1 文字の読み崩れ＋（空白か区切り） */
const LEFT_OPEN = new RegExp(`(?:\\d(?:${HS}|${SEP})+|${SEP}${HS}*|(?:^|[^${LAT}])[IlOoSB|](?:${HS}|${SEP})+)$`);
/** 語の後ろのコロン・両側が空白の横線・3 つ以上の点（`cổng: 40.000`・`Phở - 45.000`・`Phở....45.000`）は見出しの区切りで、数の区切りではない */
const LABEL_BREAK = new RegExp(`([${LAT})])(?:${HS}*[:\\uff1a]|${HS}+[-\\u2013\\u2014]${HS}|${HS}*(?:[.\\u00b7]{3,}|\\u2026+))${HS}*$`);
const SUPERSCRIPT_AFTER = new RegExp(`^${HS}*[⁰¹²³⁴-⁹°º]`);
/** 区切りの後ろに数字か、読み崩れの英字（`.OOO`・`.S0`） */
const SEPARATED_TAIL = new RegExp(`^(?:${SEP}|${HS}+[.,\\u00b7])${HS}*(?:\\d|[IlOoSB|]+(?![A-Za-z]))`);

/** 範囲の後ろの側（`-12.90`・`~30.000`）。前の数と同じ、読み方が 1 つに決まる形だけ */
const RANGE_DASH = `[-\u2013~${String.fromCharCode(0x301c)}]`;
const RANGE_TO_DECIMAL = new RegExp(`^${HS}*${RANGE_DASH}${HS}*\\$?\\d{1,4}\\.\\d{2}(?![\\d.,'\u2019${LAT}])`);
const RANGE_TO_GROUPED = new RegExp(`^${HS}*${RANGE_DASH}${HS}*(?:Rp\\.?${HS}*)?\\d{1,3}(?:[.,]\\d{3})+(?![\\d.,'\u2019])`);

/** 確かにしてよいかを決める材料。prefix・suffix は自分の印（小文字。無ければ空） */
type Evidence = {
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
};

/** 設計 §2-A の条件。全部満たした時だけ確か */
function mayBeConfident(e: Evidence): boolean {
  const { spec, prefix, suffix, rest, digits } = e;
  // 1. 自分の印がある
  if (!prefix && !suffix) return false;
  // 2. 他の通貨の印がある行は、その通貨だけを指す印の数だけ
  const explicit = (prefix !== '' && prefix !== '$') || (suffix !== '' && suffix !== '$' && suffix !== YUAN && suffix !== 'pesos');
  if (e.otherCurrency && !explicit) return false;
  // 3. 左が閉じている（後ろの印だけの数）
  if (!prefix && LEFT_OPEN.test(e.left.replace(LABEL_BREAK, '$1 '))) return false;
  // 4. 右が閉じている
  // 数に接した小文字の l は 1 の読み崩れと区別できない（`$5,84l`）
  if (/^l(?![a-z])/.test(rest)) return false;
  const unit = KNOWN_UNIT.exec(rest);
  const after = unit ? rest.slice(unit[0].length) : rest;
  const twoDecimals = spec.form === 'decimal' && /[.,]\d{2}$/.test(digits);
  // 整数の形は空白＋ちょうど 3 桁。区切りの無い数の後ろは数字が続くだけで確かでない（`Rp 75700 0`）
  const nextGroup = new RegExp(/^\d+$/.test(digits) ? `^${HS}+\\d` : `^${HS}+\\d{3}(?!\\d|[.,'’]\\d)`);
  if (spec.form === 'integer' ? nextGroup.test(after) : !twoDecimals && new RegExp(`^${HS}+\\d`).test(after)) return false;
  const range = twoDecimals ? RANGE_TO_DECIMAL.test(after) : spec.form === 'integer' && /[.,]\d{3}$/.test(digits) && RANGE_TO_GROUPED.test(after);
  if (SUPERSCRIPT_AFTER.test(after) || (!range && SEPARATED_TAIL.test(after))) return false;
  // 次の数の先頭が読み崩れ（`4821 NZD l5,56`）：この印が次の数の物かもしれない
  const words = [...spec.thousandWords, ...spec.millionWords];
  // 値にしていない倍の語が続く（`28124 nghìnM`）
  // 後ろに英字が続くのは別の語（`KOPI`・`TRÀ`・`trứng`）。大きさの 1 文字だけは続いてよい
  if (words.length > 0 && new RegExp(`^${HS}*(?:${words.join('|')})[kmbt]?(?![${LAT}])`, 'i').test(rest)) return false;
  const misread = ['[.,]?\\d', ...words.map((w) => `${HS}*${w}(?![${LAT}])`)].join('|');
  if (new RegExp(`^${HS}+[IlOoSB|]+(?:${misread})`).test(rest)) return false;
  // `$1,25 0`：カンマの後ろが 2 桁で 1 桁だけ続くのは、3 桁の区切りが空白で割れた形
  if (/,\d{2}$/.test(digits) && new RegExp(`^${HS}+\\d(?!\\d)`).test(after)) return false;
  if (isLetter(after[0])) return false;
  if (!twoDecimals && /^[.,]\s*$/.test(after)) return false;
  // 5. 両側が数字の `$`（`12$99`）。空白の区切りを使う小数の形は `4 $99` も
  if (prefix.endsWith('$') && isDigit(e.beforePrefix[e.beforePrefix.length - 1])) return false;
  if (spec.spaceGroups && spec.form === 'decimal' && prefix.endsWith('$') && /^\d{2}$/.test(digits)
    && new RegExp(`\\d${HS}+$`).test(e.beforePrefix)) return false;
  return true;
}

type ItemReading = Amount & { at: number };

/** `Đ.`／`đ.`、または `đ`＋空白＋大文字で始まる語（通りの略号） */
function isStreetAbbreviation(rest: string): boolean {
  const found = /^[^\S\r\n]*[Đđ](?:(\.)|[^\S\r\n]+(\S))/.exec(rest);
  return found !== null && (found[1] !== undefined || found[2] !== found[2].toLowerCase());
}

/** 1 行を読む */
function readLine(m: Matchers, line: string, nextLine: string, unmarkedIntegerAllowed: boolean): ItemReading[] {
  const { spec } = m;
  const out: ItemReading[] = [];
  const clusters = findClusters(line);
  if (clusters.length === 0) return out;
  const spans = nonPriceSpans(line);
  const otherCurrency = lineHasOtherCurrency(m, line);

  // まとまりの並びを項目にする。chain は 1 つの数（つないだ値と、末尾だけの読み）
  type Item = { cluster: Cluster; tail?: Cluster };
  const items: Item[] = [];
  const chains = spacedChains(line, clusters);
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
      token: clusters.slice(chain.from, chain.to + 1).map((c) => c.token).join(''),
      parts: clusters.slice(chain.from, chain.to + 1).map((c) => c.start),
    };
    if (spec.spaceGroups) {
      items.push({ cluster: joined, tail: last });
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

  let consumed = 0; // 前の数が使った印の終わり（1 つの印は 1 つの数にだけ）
  let blockedPrefixAt = -1; // 前の数とも次の数とも決められない印の位置
  let dropNext = false; // 百万の語に続く数（`2 triệu 500 nghìn` の 500）
  for (const { cluster, tail } of items) {
    const { start, end, token } = cluster;
    if (dropNext) {
      dropNext = false;
      continue;
    }

    // 前の印
    const left = line.slice(0, start).replace(TRAILING_HS, '');
    let mark: Mark = { marked: false, ambiguous: false };
    const at = prefixStart(m, left);
    if (at >= 0 && at >= consumed && at !== blockedPrefixAt) mark = { marked: true, ambiguous: false };
    const ownPrefix = mark.marked;
    const prefixText = ownPrefix ? left.slice(at).toLowerCase() : '';

    // 飾り・倍の語
    let pos = end;
    const decoration = DECORATION.exec(line.slice(pos));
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
    if (multiplier === 1_000_000 && new RegExp(`^${HS}*\\d`).test(line.slice(pos))) {
      dropNext = true;
      continue;
    }

    // 読めない倍の語が続く数は、一部だけを値にしない
    if (SCALE_WORD.test(line.slice(pos)) || (multiplier === 0 && SCALE_LETTER_TOUCHING.test(line.slice(pos)))) continue;
    const scaleLetter = SCALE_LETTER_SPACED.test(line.slice(pos));

    // 後ろの印
    const gapBefore = LEADING_HS.exec(line.slice(pos))![0].length;
    const suffix = suffixAt(m, line, pos + gapBefore);
    let hasSuffix = false;
    let suffixText = '';
    if (suffix) {
      const suffixEnd = pos + gapBefore + suffix.length;
      const gapAfter = LEADING_HS.exec(line.slice(suffixEnd))![0].length;
      const beforeNumber = suffix.alsoPrefix && new RegExp(`^${HS}*(?:\\$${HS}*)?\\d`).test(line.slice(suffixEnd))
        && (isDigit(line[suffixEnd + gapAfter]) || /^(?:can|cdn)$/i.test(line.slice(pos + gapBefore, suffixEnd)));
      if (!beforeNumber || (gapBefore === 0 && gapAfter > 0)) {
        hasSuffix = true;
        suffixText = line.slice(pos + gapBefore, suffixEnd).toLowerCase();
        pos = suffixEnd;
        consumed = suffixEnd;
      } else if (gapBefore > 0 && gapAfter > 0 && line.slice(pos + gapBefore, suffixEnd).toLowerCase() !== prefixText) {
        // 両側に空白（`12.50 AUD 2`）：前の数の印かもしれないので次の数には使わせない。前の印が無ければ前の数も確かにしない。
        // 前の数の前の印と同じ印のくり返し（`$ 12.50 $ 15.00`）は次の数の前の印
        if (!ownPrefix) mark = { marked: true, ambiguous: true };
        blockedPrefixAt = pos + gapBefore;
      }
    }
    if (hasSuffix) mark = { marked: true, ambiguous: mark.ambiguous };

    // VND の `d`（OCR が `đ` を読んだ形）
    let dLike = false;
    if (spec === PRICE_READING_SPECS.VND && !hasSuffix && /^d/i.test(line.slice(pos)) && !isLetter(line[pos + 1]) && !isDigit(line[pos + 1])) {
      dLike = multiplier > 0 || /[.,'’]\d{3}/.test(token) || cluster.parts.length > 1;
      if (dLike) pos += 1;
    }

    if (spans.some(([from, to]) => start < to && end > from)) continue;
    if (!ownPrefix && isLetter(line[start - 1])) continue;
    if (!ownPrefix && (line[start - 1] === '_' || line[start - 1] === '#')) continue;
    if (hasSuffix && SCALE_WORD.test(line.slice(pos))) continue;
    // 他の通貨の印が直前に付いた数は候補にしない。後ろに自分の明示の印がある時は確かでないまま残す
    const beforePrefix = ownPrefix ? line.slice(0, at) : line.slice(0, start);
    let disputed = false;
    if ((!ownPrefix || prefixText === '$') && foreignMarkerBefore(m, beforePrefix, ownPrefix)) {
      if (!hasSuffix || suffixText === '$' || suffixText === YUAN || suffixText === 'pesos') continue;
      disputed = true;
    }
    if (!hasSuffix && foreignMarkerAfter(m, line.slice(pos))) continue;

    const attachedLetter = isLetter(line[pos]) || line[pos] === '_';
    const rest = line.slice(pos);
    // 数の途中で切れた形（`12. 50`・`4 ,99`、改行をまたぐ `$4.` と `99`）は、前だけを値にしない
    const broken = !hasSuffix && multiplier === 0 && (
      (spec.form === 'decimal' ? BROKEN_DECIMAL_REST : BROKEN_INTEGER_REST).test(rest) ||
      (/^[.,]\s*$/.test(rest) && /^\s*\d{2,3}(?![\d.,])/.test(nextLine))
    );
    // VND の住所（`1015 Đ. Trần`・`1015 Đ Trần`）：区切りの無い数＋`Đ.`・`đ`＋大文字の語
    const address = spec === PRICE_READING_SPECS.VND && /^\d+$/.test(token) && isStreetAbbreviation(line.slice(end));
    const uncertainBase = mark.ambiguous || cluster.parts.length > 1 || scaleLetter || disputed || address;
    const evidence: Omit<Evidence, 'digits'> = {
      spec, prefix: prefixText, suffix: suffixText, beforePrefix, left: line.slice(0, start), rest, otherCurrency,
    };

    const push = (value: number, text: string, uncertain: boolean, index: number) => {
      if (!(value > 0) || value < spec.min) return;
      if (value > (mark.marked ? spec.max : spec.form === 'decimal' ? UNMARKED_DECIMAL_MAX : spec.max)) return;
      out.push({ value, text, uncertain: uncertain || value < spec.confidentMin, at: index });
    };

    const readOne = (digits: string, index: number) => {
      if (broken) return;
      const uncertain = uncertainBase || !mayBeConfident({ ...evidence, digits });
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
        if (!mark.marked && !dLike) {
          if (!unmarkedIntegerAllowed || !reading.grouped || reading.value < spec.confidentMin || UNIT_AFTER.test(rest)) return;
        }
        push(reading.value, String(reading.value), uncertain || reading.uncertain, index);
        return;
      }

      const reading = readDecimalToken(digits);
      if (!reading) return;
      if (mark.marked) {
        if (new RegExp(`^${HS}*%`).test(rest)) return;
        // 量の単位が続く数：`$` の付いた物は確かでないまま出し、コードや後ろの印だけの物は読まない
        // 小数 1 桁＋`L` は後ろに数があっても容量（`$ 1.5 L $5`）
        const quantity = !/[.,]\d{2}$/.test(digits)
          && (QUANTITY_AFTER.test(rest) || (/[.,]\d$/.test(digits) && /^\s*l(?![a-z])/i.test(rest)));
        // `$` の無い前の印では、`L` の後ろに数があっても大きさではなく容量（`NZD 1.5 L`）
        if ((quantity || (!/[.,]\d{2}$|^\d+$/.test(digits) && /^\s*l(?![a-z])/i.test(rest))) && !prefixText.includes('$')) return;
        const whole = /^\d+/.exec(digits)![0];
        if (reading.plain && whole.length > PLAIN_DIGITS_MAX) return;
        for (const a of reading.amounts) push(a.value, a.text, uncertain || a.uncertain || quantity, index);
        return;
      }
      // 印の無い数字は小数 2 桁の形だけ（USD と同じ）。空白でつないだ値（`5 125.00`）は 4 桁以上でも並べる
      const joinedPlain = cluster.parts.length > 1 && /^\d+\.\d{2}$/.test(digits);
      if (!joinedPlain && !/^(?:\d{1,3}(?:,\d{3})*\.\d{2}|\d{1,3}(?:([.,])\d{3})+\1\d{2}|\d{1,4}\.\d{2}\.\d{1,4}\.\d{2})$/.test(digits)) return;
      if (attachedLetter || NOT_PRICE_AFTER_DECIMAL.test(rest.slice(0, 12))) return;
      for (const a of reading.amounts) push(a.value, a.text, uncertain || a.uncertain, index);
    };

    readOne(token, start);
    // 末尾だけの読みも、つないだまとまりと同じく確かにしない
    if (tail) readOne(tail.token, tail.start);
  }
  return out;
}

/** 仕様の表にある通貨の値札を読む（出現順・重複なし。どこかで確かに読めた金額は確か）。表に無い通貨は空 */
export function readSpecPrices(text: string, currency: string): SpecReading[] {
  const m = matchersFor(currency);
  if (m === null) return [];
  const byValue = new Map<string, SpecReading>();
  const lines = text.normalize('NFC').split(/\r\n|\r|\n/);
  for (const [i, line] of lines.entries()) {
    const unmarkedIntegerAllowed = !SKIP_UNMARKED_INTEGER_LINE.some((re) => re.test(line));
    for (const item of readLine(m, line, lines[i + 1] ?? '', unmarkedIntegerAllowed).sort((a, b) => a.at - b.at)) {
      const prev = byValue.get(item.text);
      if (prev == null) byValue.set(item.text, { value: item.text, uncertain: item.uncertain });
      else if (!item.uncertain) prev.uncertain = false;
    }
  }
  return [...byValue.values()];
}

/** 値札だけの行（印と数・倍の語・飾りだけ）。表に無い通貨は偽 */
export function isSpecPriceOnlyLine(line: string, currency: string): boolean {
  const m = matchersFor(currency);
  if (m === null || !/\d/.test(line)) return false;
  const { spec } = m;
  // 照合が終わらなくならないように、他の印に分けて読める印（`$ CAD`・`CDN $`）は選択肢に入れない。
  // 空白は外側の繰り返しでだけ読み、数は途中で切らない
  const markers = allMarks(spec).filter((t) => !t.includes(' '))
    .sort((a, b) => b.length - a.length).map(escapeForRegExp).join('|');
  const words = [...spec.thousandWords, ...spec.millionWords].sort((a, b) => b.length - a.length).map(escapeForRegExp).join('|');
  const number = String.raw`\d+(?:[.,'’]\d+)*(?![.,'’]?\d)` + (words ? `(?:${HS}?(?:${words})(?!(?!vnd|vnđ|đ|idr|rupiah|d(?![a-z]))[a-zÀ-ỹ0-9]))?` : '') + (currency === 'VND' ? '(?:d(?![A-Za-z]))?' : '');
  // `25,00 $ CA`：`CA` だけは印ではないので、`$` と一緒の 1 つの選択肢にする
  const dollarCa = currency === 'CAD' ? String.raw`\$${HS}*CA(?![A-Za-z])|` : '';
  const whole = new RegExp(`^(?:${HS}|[.,][-–]|${dollarCa}(?:${markers})|${number})+$`, 'i');
  return whole.test(line.normalize('NFC').trim());
}

/** `元` は語の頭でない時だけ消す */
const markPattern = (token: string): string =>
  token === YUAN ? `${YUAN}(?!${YUAN_FOLLOWED_BY_WORD.source.slice(1)})` : tokenPattern(token);

/**
 * 品名を取り出す前に、数字に接した自分の印と倍の語（空白 1 つまで）を消す。数字は残す。表に無い通貨は何も変えない
 */
export function stripSpecPriceMarks(text: string, currency: string): string {
  const m = matchersFor(currency);
  if (m === null) return text;
  const { spec } = m;
  const longFirst = (list: readonly string[]) => [...list].sort((a, b) => b.length - a.length).map(markPattern).join('|');
  const before = new RegExp(`(^|[^${LAT}])(?:${longFirst([...spec.prefix, ...spec.codePrefix])})${HS}?(?=\\d)`, 'gi');
  const after = new RegExp(
    `(\\d)(?:${HS}?(?:${longFirst([...spec.suffix, ...spec.countrySuffix, ...spec.thousandWords, ...spec.millionWords])})(?![${LAT}]))+`, 'gi',
  );
  return text.normalize('NFC').replace(before, '$1').replace(after, '$1');
}
