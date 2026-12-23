/**
 * 追加通貨（GX-19）の値札の読み取り（設計書 `design/gx19-price-reading-design-2026-12.md`）。
 * 既存の 7 通貨はここを通らない。`extract-prices.ts` の入口の門の後ろからだけ呼ぶ。
 *
 * 流れは 1 本：行ごとに数字のまとまりを切り出す → 印を割り当てる（1 つの印は 1 つの数にだけ）→ まとまりごとに 1 回だけ判定する。
 * 数字は必ずまとまり全体で読み、読めないまとまりは候補にしない。後読みの正規表現は使わない（Hermes）。
 */

type SpecReading = { value: string; uncertain: boolean };

export type PriceReadingSpec = {
  form: 'decimal' | 'integer';
  /** 数の前に書く印 */
  prefix: readonly string[];
  /** 数の後ろに書く印（空白は 0 個以上） */
  suffix: readonly string[];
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

const decimal = (prefix: readonly string[], suffix: readonly string[], spaceGroups = false): PriceReadingSpec => ({
  form: 'decimal', prefix, suffix, spaceGroups, min: 0, confidentMin: 0, max: 999_999.99, thousandWords: [], millionWords: [],
});

const integer = (
  prefix: readonly string[], suffix: readonly string[], thousandWords: readonly string[], millionWords: readonly string[],
): PriceReadingSpec => ({
  form: 'integer', prefix, suffix, spaceGroups: true, min: 100, confidentMin: 1_000, max: 999_999_999, thousandWords, millionWords,
});

export const PRICE_READING_SPECS: Readonly<Record<string, PriceReadingSpec>> = {
  AUD: decimal(['A$', 'AU$', '$', 'AUD'], ['AUD', '$']),
  CAD: decimal(['CA$', 'C$', '$', 'CAD'], ['$', 'CAD', '$ CAD'], true),
  NZD: decimal(['NZ$', '$', 'NZD'], ['NZD', '$']),
  SGD: decimal(['S$', '$', 'SGD'], ['SGD', '$']),
  HKD: decimal(['HK$', '$', 'HKD'], ['HKD', '$', YUAN]),
  MXN: decimal(['MX$', '$', 'MXN'], ['MXN', '$', 'pesos']),
  IDR: integer(['Rp', 'Rp.', 'IDR'], ['IDR', 'rupiah'], ['K', 'rb', 'ribu'], ['jt', 'juta']),
  VND: integer(['₫', 'đ', 'VND', 'VNĐ'], ['₫', 'đ', 'VND', 'VNĐ', 'đồng'], ['K', 'nghìn', 'ngàn'], ['tr', 'triệu']),
};

const UNMARKED_DECIMAL_MAX = 9999.99;
/** 印つきで区切りの無い整数部の桁数（小数の形）。これより長いのは番号の恐れ */
const PLAIN_DIGITS_MAX = 5;

/** 自分の印でなければ「他の通貨の印」とみなす記号とコード */
const CURRENCY_SIGNS = ['$', '€', '£', '¥', String.fromCharCode(0xffe5), '₩', String.fromCharCode(0xffe6), '฿', '₫', '₹', '₱', '₺', '₪', YUAN, String.fromCharCode(0x5186), '원', 'บาท'];
const CURRENCY_CODE_LIST = [
  'AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EGP', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'JPY', 'KRW', 'MXN',
  'MYR', 'NOK', 'NTD', 'NZD', 'PHP', 'PLN', 'SAR', 'SEK', 'SGD', 'THB', 'TRY', 'TWD', 'USD', 'VND', 'ZAR',
];

/** 空白（改行は含まない。NBSP・細い空白を含む） */
const HS = String.raw`[^\S\r\n]`;
const LEADING_HS = new RegExp(`^${HS}*`);
const TRAILING_HS = new RegExp(`${HS}*$`);

/** 英字（大文字小文字のある文字と、結合文字） */
const isLetter = (c: string | undefined): boolean =>
  c !== undefined && c !== '' && (c.toLowerCase() !== c.toUpperCase() || (c >= '̀' && c <= 'ͯ'));
const isDigit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';

const escapeForRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tokenPattern = (token: string): string => token.split(' ').map(escapeForRegExp).join(`${HS}*`);

type Matchers = {
  spec: PriceReadingSpec;
  /** 長い順（`AU$` を `$` より先に） */
  prefixes: { re: RegExp; needsBoundary: boolean }[];
  suffixes: { re: RegExp; needsBoundary: boolean; alsoPrefix: boolean }[];
  words: { re: RegExp; multiplier: number }[];
  foreignCodesBefore: RegExp;
  foreignCodesAfter: RegExp;
  foreignSignsBefore: readonly string[];
};

const matcherCache = new Map<string, Matchers>();

function matchersFor(currency: string): Matchers | null {
  if (!Object.prototype.hasOwnProperty.call(PRICE_READING_SPECS, currency)) return null;
  const cached = matcherCache.get(currency);
  if (cached != null) return cached;
  const spec = PRICE_READING_SPECS[currency];
  const longFirst = (list: readonly string[]) => [...list].sort((a, b) => b.length - a.length);
  const lowerPrefixes = new Set(spec.prefix.map((t) => t.toLowerCase()));
  const codes = CURRENCY_CODE_LIST.filter((c) => c !== currency).join('|');
  const own = new Set([...spec.prefix, ...spec.suffix]);
  const made: Matchers = {
    spec,
    prefixes: longFirst(spec.prefix).map((t) => ({
      re: new RegExp(`${tokenPattern(t)}$`, 'i'),
      needsBoundary: isLetter(t[0]) || t[0] === '$',
    })),
    suffixes: longFirst(spec.suffix).map((t) => ({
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
    foreignCodesBefore: new RegExp(`(?:^|[^A-Za-z])(?:${codes}${currency === 'IDR' ? '' : '|Rp\\.?'}|RM|Rs\\.?)$`),
    foreignCodesAfter: new RegExp(`^(?:${codes})(?![A-Za-z])`),
    foreignSignsBefore: CURRENCY_SIGNS.filter((s) => !own.has(s)),
  };
  matcherCache.set(currency, made);
  return made;
}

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
const NON_PRICE_SPANS = /\d{1,4}[./-]\d{1,2}[./-]\d{1,4}|\d{2,4}-\d{2,4}-\d{4}|\d{1,2}:\d{2}(?::\d{2})?/g;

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

const DECORATION = /^[.,][-–](?!\d)/;
const BROKEN_DECIMAL_REST = new RegExp(`^(?:[.,]${HS}+|${HS}+[.,]${HS}*)\\d{1,2}(?![\\d.,])`);
const BROKEN_INTEGER_REST = new RegExp(`^(?:[.,]${HS}+|${HS}+[.,]${HS}*)\\d{1,3}(?![\\d.,])`);
const UNIT_AFTER = new RegExp(`^${HS}*(?:kcal|cal|ml|cl|kg|mg|gr|g|l|lt|ltr|oz|lbs?|cm|mm|km|m|pcs|pc|pack|mah)(?![A-Za-z])`, 'i');
/** 印つきでも、小数 2 桁でない数の直後がこれなら量（`AUD 250 g`・`1.5 L`）。大きさの `L`（`L $6`）は後ろに数字が続く時は除く */
const QUANTITY_AFTER = new RegExp(
  `^${HS}*(?:(?:kcal|cal|ml|cl|kg|mg|gr|g|oz|lbs?|cm|mm|km|pcs|ltr|lt)(?![A-Za-z])|l(?![A-Za-z])(?!${HS}*\\$?${HS}*\\d))`, 'i',
);
/** 印の無い小数の直後が%・容量なら価格ではない（7 通貨の USD と同じ規則） */
const NOT_PRICE_AFTER_DECIMAL = /^\s*(?:%|(?:ml|cl|fl\.?\s?oz)\b|l\b(?!\s*\$?\s*\d))/i;

/** 印の無い整数の形を読まない行 */
const SKIP_UNMARKED_INTEGER_LINE = [
  /\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}/,
  /\d{2,4}-\d{2,4}-\d{4}/,
  /\d{7,}/,
  /%/,
  /\d\s*(?:kcal|cal|ml|cl|kg|mg|gr|g|l|lt|ltr|oz|lbs?|cm|mm|km|pcs)(?![A-Za-z])/i,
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
    if (needsBoundary && isLetter(left[found.index - 1])) continue;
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
    return { length: found[0].length, alsoPrefix };
  }
  return null;
}

/** 数の前に他の通貨の印が接している。記号が直前の数の後ろに付いている時は数えない */
function foreignMarkerBefore(m: Matchers, line: string, start: number): boolean {
  const left = line.slice(0, start).replace(TRAILING_HS, '');
  if (m.foreignCodesBefore.test(left)) return true;
  const spaced = left.length < start;
  // `$` は自分の印でない形（`US$`・`R$`・他の通貨の `$`）の時だけ
  const sign = left.endsWith('$') && prefixStart(m, left) < 0 ? '$' : m.foreignSignsBefore.find((s) => left.endsWith(s));
  if (sign === undefined) return false;
  return !(spaced && isDigit(left[left.length - sign.length - 1]));
}

/** 数の後ろに他の通貨の印が接している。次の数の前の印（`12 €5`）は数えない */
function foreignMarkerAfter(m: Matchers, line: string, end: number): boolean {
  const after = line.slice(end);
  const gap = LEADING_HS.exec(after)![0].length;
  const right = after.slice(gap);
  const length = m.foreignSignsBefore.find((s) => right.startsWith(s))?.length ?? m.foreignCodesAfter.exec(right)?.[0].length;
  if (length === undefined) return false;
  return !(gap > 0 && new RegExp(`^${HS}*\\d`).test(right.slice(length)));
}

type ItemReading = Amount & { at: number };

/** 1 行を読む */
function readLine(m: Matchers, line: string, nextLine: string, unmarkedIntegerAllowed: boolean): ItemReading[] {
  const { spec } = m;
  const out: ItemReading[] = [];
  const clusters = findClusters(line);
  if (clusters.length === 0) return out;
  const spans = nonPriceSpans(line);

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

    // 後ろの印
    const gapBefore = LEADING_HS.exec(line.slice(pos))![0].length;
    const suffix = suffixAt(m, line, pos + gapBefore);
    let hasSuffix = false;
    if (suffix) {
      const suffixEnd = pos + gapBefore + suffix.length;
      const gapAfter = LEADING_HS.exec(line.slice(suffixEnd))![0].length;
      const beforeNumber = suffix.alsoPrefix && isDigit(line[suffixEnd + gapAfter]);
      if (!beforeNumber || (gapBefore === 0 && gapAfter > 0)) {
        hasSuffix = true;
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
    if (!ownPrefix && foreignMarkerBefore(m, line, start)) continue;
    if (!hasSuffix && foreignMarkerAfter(m, line, end)) continue;

    const attachedLetter = isLetter(line[pos]) || line[pos] === '_';
    const rest = line.slice(pos);
    // 数の途中で切れた形（`12. 50`・`4 ,99`、改行をまたぐ `$4.` と `99`）は、前だけを値にしない
    const broken = !hasSuffix && multiplier === 0 && (
      (spec.form === 'decimal' ? BROKEN_DECIMAL_REST : BROKEN_INTEGER_REST).test(rest) ||
      (/^[.,]\s*$/.test(rest) && /^\s*\d{2,3}(?![\d.,])/.test(nextLine))
    );
    const uncertainBase = mark.ambiguous || cluster.parts.length > 1;

    const push = (value: number, text: string, uncertain: boolean, index: number) => {
      if (!(value > 0) || value < spec.min) return;
      if (value > (mark.marked ? spec.max : spec.form === 'decimal' ? UNMARKED_DECIMAL_MAX : spec.max)) return;
      out.push({ value, text, uncertain: uncertain || value < spec.confidentMin, at: index });
    };

    const readOne = (digits: string, index: number) => {
      if (broken) return;
      const uncertain = uncertainBase;
      if (spec.form === 'integer') {
        if (attachedLetter) return;
        if (multiplier > 0) {
          const value = multiplied(digits, multiplier);
          if (value === null) return;
          if (!mark.marked && !unmarkedIntegerAllowed) return;
          push(value, String(value), uncertain || !mark.marked || dLike, index);
          return;
        }
        const reading = readIntegerToken(digits);
        if (!reading) return;
        if (!mark.marked && !dLike) {
          if (!unmarkedIntegerAllowed || !reading.grouped || reading.value < spec.confidentMin || UNIT_AFTER.test(rest)) return;
        }
        push(reading.value, String(reading.value), uncertain || reading.uncertain || !mark.marked, index);
        return;
      }

      const reading = readDecimalToken(digits);
      if (!reading) return;
      if (mark.marked) {
        if (new RegExp(`^${HS}*%`).test(rest)) return;
        // `$2K`・`$1.5M` は倍の表記、`$500ml` は量
        if (attachedLetter && /^[kmb](?![a-z])/i.test(rest)) return;
        if (!/[.,]\d{2}$/.test(digits) && QUANTITY_AFTER.test(rest)) return;
        const whole = /^\d+/.exec(digits)![0];
        if (reading.plain && whole.length > PLAIN_DIGITS_MAX) return;
        const loose = attachedLetter && !reading.hasFraction;
        for (const a of reading.amounts) push(a.value, a.text, uncertain || a.uncertain || loose, index);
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
  const markers = [...new Set([...spec.prefix, ...spec.suffix])].sort((a, b) => b.length - a.length).map(tokenPattern).join('|');
  const words = [...spec.thousandWords, ...spec.millionWords].sort((a, b) => b.length - a.length).map(escapeForRegExp).join('|');
  // 空白は外側の繰り返しでだけ読み、数は途中で切らない（長い数字の行で照合が終わらなくなるのを防ぐ）
  const number = String.raw`\d+(?:[.,'’]\d+)*(?![.,'’]?\d)` + (words ? `(?:${HS}?(?:${words})(?!(?!vnd|vnđ|đ|idr|rupiah|d(?![a-z]))[a-zÀ-ỹ0-9]))?` : '') + (currency === 'VND' ? '(?:d(?![A-Za-z]))?' : '');
  const whole = new RegExp(`^(?:${HS}|[.,][-–]|(?:${markers})|${number})+$`, 'i');
  return whole.test(line.normalize('NFC').trim());
}
