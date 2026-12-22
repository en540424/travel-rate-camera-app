/**
 * PP-09-B 地図のリンクの見分け（純粋関数。通信をしない・画面の部品を使わない）。設計書 pp09 §4-2。
 * 見るのはホスト（完全一致。Apple の短縮だけ末尾のラベル）とパスだけ。返すのは `app` と `url` だけで、URL の中の場所の内容は読まない。
 * 保存する値・開く値は `normalizeHttpsUrl` が直した後の `href`。どの関数も例外を投げない。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

import { normalizeHttpsUrl } from './proplus-attachments-core';

export type MapLinkApp = 'google' | 'apple';
export type MapLink = { app: MapLinkApp; url: string };

/**
 * Google の検索ドメインの `.google.` より後ろ。出所：https://www.google.com/supported_domains（2026-12-22 取得・187 件）。
 * 手で足さない・直さない（一覧を取り直して機械的に写す）。
 */
export const GOOGLE_MAP_TLDS: readonly string[] = [
  'com', 'ad', 'ae', 'com.af', 'com.ag', 'al', 'am', 'co.ao', 'com.ar', 'as', 'at', 'com.au',
  'az', 'ba', 'com.bd', 'be', 'bf', 'bg', 'com.bh', 'bi', 'bj', 'com.bn', 'com.bo', 'com.br',
  'bs', 'bt', 'co.bw', 'by', 'com.bz', 'ca', 'cd', 'cf', 'cg', 'ch', 'ci', 'co.ck',
  'cl', 'cm', 'cn', 'com.co', 'co.cr', 'com.cu', 'cv', 'com.cy', 'cz', 'de', 'dj', 'dk',
  'dm', 'com.do', 'dz', 'com.ec', 'ee', 'com.eg', 'es', 'com.et', 'fi', 'com.fj', 'fm', 'fr',
  'ga', 'ge', 'gg', 'com.gh', 'com.gi', 'gl', 'gm', 'gr', 'com.gt', 'gy', 'com.hk', 'hn',
  'hr', 'ht', 'hu', 'co.id', 'ie', 'co.il', 'im', 'co.in', 'iq', 'is', 'it', 'je',
  'com.jm', 'jo', 'co.jp', 'co.ke', 'com.kh', 'ki', 'kg', 'co.kr', 'com.kw', 'kz', 'la', 'com.lb',
  'li', 'lk', 'co.ls', 'lt', 'lu', 'lv', 'com.ly', 'co.ma', 'md', 'me', 'mg', 'mk',
  'ml', 'com.mm', 'mn', 'com.mt', 'mu', 'mv', 'mw', 'com.mx', 'com.my', 'co.mz', 'com.na', 'com.ng',
  'com.ni', 'ne', 'nl', 'no', 'com.np', 'nr', 'nu', 'co.nz', 'com.om', 'com.pa', 'com.pe', 'com.pg',
  'com.ph', 'com.pk', 'pl', 'pn', 'com.pr', 'ps', 'pt', 'com.py', 'com.qa', 'ro', 'ru', 'rw',
  'com.sa', 'com.sb', 'sc', 'se', 'com.sg', 'sh', 'si', 'sk', 'com.sl', 'sn', 'so', 'sm',
  'sr', 'st', 'com.sv', 'td', 'tg', 'co.th', 'com.tj', 'tl', 'tm', 'tn', 'to', 'com.tr',
  'tt', 'com.tw', 'co.tz', 'com.ua', 'co.ug', 'co.uk', 'com.uy', 'co.uz', 'com.vc', 'co.ve', 'co.vi', 'com.vn',
  'vu', 'ws', 'rs', 'co.za', 'co.zm', 'co.zw', 'cat',
];

/** `google.<TLD>` と `www.google.<TLD>`：`/maps` 以下だけ */
const GOOGLE_HOSTS: ReadonlySet<string> = new Set(GOOGLE_MAP_TLDS.flatMap((tld) => [`google.${tld}`, `www.google.${tld}`]));
/** `maps.google.<TLD>`：`/maps` 以下と、引数のある `/` だけ */
const GOOGLE_MAPS_HOSTS: ReadonlySet<string> = new Set(GOOGLE_MAP_TLDS.map((tld) => `maps.google.${tld}`));

const isMapsPath = (path: string): boolean => path === '/maps' || path.startsWith('/maps/');
const SHORT_APP_PATH = /^\/[A-Za-z0-9_-]+$/;
const SHORT_GOO_PATH = /^\/maps\/[A-Za-z0-9_-]+$/;
/** `/` と符号化した `/`・`\`（`%2F`・`%5C`）で区切った中の `.`・`..`（`%2e` の形を含む）。受け取った側が解くと別のパスになり得る */
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;
const hasDotSegment = (path: string): boolean => path.split(/\/|%2f|%5c/i).some((part) => DOT_SEGMENT.test(part));
/** これより長い文字は、直さずに断る。`..` は直すと短くなるので、上限そのものでは切らない */
const RAW_MAX_LENGTH = PROPLUS_LIMITS.attachmentUrlMax * 4;

function appOf(host: string, path: string, search: string): MapLinkApp | null {
  if (GOOGLE_HOSTS.has(host)) return isMapsPath(path) && !hasDotSegment(path) ? 'google' : null;
  if (GOOGLE_MAPS_HOSTS.has(host)) return (isMapsPath(path) && !hasDotSegment(path)) || (path === '/' && search !== '') ? 'google' : null;
  if (host === 'goo.gl') return SHORT_GOO_PATH.test(path) ? 'google' : null;
  if (host === 'maps.app.goo.gl') return SHORT_APP_PATH.test(path) ? 'google' : null;
  if (host === 'maps.apple.com' || host === 'maps.apple' || host.endsWith('.maps.apple')) return 'apple';
  return null;
}

/** 元の文字の権限部（`https://` の後ろから最初の `/`・`?`・`#` の前まで） */
function rawAuthority(s: string): string {
  const rest = s.slice('https://'.length);
  const end = rest.search(/[/?#]/);
  return end === -1 ? rest : rest.slice(0, end);
}

export function parseMapLink(raw: unknown): MapLink | null {
  if (typeof raw === 'string' && raw.length > RAW_MAX_LENGTH) return null;
  const url = normalizeHttpsUrl(raw);
  if (url === null) return null;
  // ポートは直す前の文字で見る（`:443` は `new URL` を通すと消える）
  if (rawAuthority(raw as string).includes(':')) return null;
  // パスは直した後で見る（`..` や `%2e%2e` を解いた後の行き先）。末尾が `.` のホストは、どの完全一致にも当たらないが、Apple の短縮も含めて先に断る
  const { hostname, pathname, search } = new URL(url);
  if (hostname.endsWith('.')) return null;
  const app = appOf(hostname, pathname, search);
  return app === null ? null : { app, url };
}

/** 1 回に見る字数（コードポイント） */
const SCAN_MAX_CHARS = 10_000;
/** 返すリンクの数（同じ URL を除いた、見分けられた物を数える） */
const SCAN_MAX_LINKS = 20;
/** URL の終わり：空白・改行（`\s` は U+FEFF を含む）・`<>"`・かぎかっこ・幅の無い文字・方向の制御文字。U+200C・U+200D は絵文字の結合や語の途中にあるので入れない（URL の中にあれば検査で断る） */
const DELIMITER = /[\s<>"\u300c-\u300f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069]/;
/** 末尾から外す記号（`)`・`）` は別に見る）：`.` `,` `!` `?` `:` `;` `]` `'` `*` `…` `|`（分ける記号が前の URL に残る）・閉じの括弧と引用符 `》` `〉` `】` `］` `’` `”`（途中の物は URL の一部）と、全角・和文の形 */
const TRAILING_MARK = /[\u3001\u3002\uff0c\uff0e,.!\uff01?\uff1f:;\]'*|\u2026\u3009\u300b\u3011\uff3d\u2019\u201d]/;
/** Google の短縮の形。後ろに空白なしで日本語が続く事があるので、引数の後ろでも最初の ASCII でない文字の前で切る */
const GOOGLE_SHORT = /https?:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/)/iy;
/** Apple の短縮の形。切るのはパスの中だけ（`?`・`#` より後ろは、検索語などの日本語を残すため長い形と同じ扱い） */
const APPLE_SHORT = /https?:\/\/(?:[a-z0-9-]+\.)*maps\.apple\//iy;
const NON_ASCII = /[\u0080-\uffff]/;
/** この文字の直後の `https://`・`http://` は次の URL（`=`・`&`・`/`・英数字などの直後は、前の URL の一部） */
const SPLIT_AFTER = /[,;|)\]\u0080-\uffff]/;
const SCHEME_HERE = /https?:\/\//iy;

/** 閉じ → 対の開き（半角と全角の丸かっこ。どちらも開きは閉じの 1 つ前の文字。全角は直書きの検査に当たるので番号で作る） */
const PAREN_OPEN: Readonly<Record<string, string>> = Object.fromEntries([0x29, 0xff09].map((code) => [String.fromCharCode(code), String.fromCharCode(code - 1)]));
/** 短縮の形を日本語の前で切った時に残る、次の書き出しの記号（`?` は `TRAILING_MARK` が外す） */
const CUT_LEFTOVER = /[([&=#]/;

/** 閉じかっこごとの、対の無い数（負なら、閉じていない開きかっこがある） */
function unpairedCloses(s: string): Record<string, number> {
  const n: Record<string, number> = {};
  for (const [close, open] of Object.entries(PAREN_OPEN)) n[close] = s.split(close).length - s.split(open).length;
  return n;
}

/**
 * 末尾の記号を外す（正規表現の繰り返し＋`$` は、記号が長く続く入力で遅くなるので使わない）。
 * 丸かっこの閉じは対の開きが無い時だけ外す。`cut`＝短縮の形を日本語の前で切った（残った開きかっこなども外す）
 */
function trimTrailingMarks(s: string, cut: boolean): string {
  const unpaired = unpairedCloses(s);
  let end = s.length;
  while (end > 0) {
    const c = s[end - 1];
    if (c in PAREN_OPEN) {
      if (unpaired[c] <= 0) break;
      unpaired[c] -= 1;
    } else if (!TRAILING_MARK.test(c) && !(cut && CUT_LEFTOVER.test(c))) break;
    else if (c === '(') unpaired[')'] += 1;
    end -= 1;
  }
  return s.slice(0, end);
}

/** 見る範囲の終わりが URL の途中でないか（外せる記号を飛ばして区切りに当たる。閉じていない開きかっこがある時の閉じは URL の一部。短縮の形は日本語でも区切れる） */
function endsAt(text: string, from: number, short: boolean, unpaired: Record<string, number>): boolean {
  let i = from;
  while (i < text.length && (text[i] in PAREN_OPEN ? unpaired[text[i]] >= 0 : TRAILING_MARK.test(text[i]))) i += 1;
  return i >= text.length || DELIMITER.test(text[i]) || (short && NON_ASCII.test(text[i]));
}

/** 文の中の `https://`・`http://` で始まる塊（末尾の記号は外した物）。`http://` も 1 つの URL として取る（中の URL を拾わない） */
function urlCandidates(text: string): string[] {
  if (typeof text !== 'string') return [];
  const head = Array.from(text.slice(0, SCAN_MAX_CHARS * 2)).slice(0, SCAN_MAX_CHARS).join('');
  const out: string[] = [];
  const scheme = /https?:\/\//gi;
  for (let m = scheme.exec(head); m !== null; m = scheme.exec(head)) {
    GOOGLE_SHORT.lastIndex = m.index;
    APPLE_SHORT.lastIndex = m.index;
    const apple = APPLE_SHORT.test(head);
    let short = apple || GOOGLE_SHORT.test(head);
    let end = scheme.lastIndex;
    for (; end < head.length; end += 1) {
      // 短縮の形は最初の ASCII でない文字で止め、次はそこから探す（パスの形は `parseMapLink` が見る）
      if (apple && (head[end] === '?' || head[end] === '#')) short = false;
      if (DELIMITER.test(head[end]) || (short && NON_ASCII.test(head[end]))) break;
      SCHEME_HERE.lastIndex = end;
      if (SPLIT_AFTER.test(head[end - 1]) && SCHEME_HERE.test(head)) break;
    }
    scheme.lastIndex = end;
    // 10,000 字の境目で切れた URL は、別のリンクになり得るので捨てる
    const candidate = head.slice(m.index, end);
    if (end === head.length && !endsAt(text, end, short, unpairedCloses(candidate))) continue;
    out.push(trimTrailingMarks(candidate, short && end < text.length && NON_ASCII.test(text[end])));
  }
  return out;
}

export function findMapLinks(text: string): MapLink[] {
  const found = new Map<string, MapLink>();
  for (const candidate of urlCandidates(text)) {
    const link = parseMapLink(candidate);
    if (link !== null && !found.has(link.url)) found.set(link.url, link);
    if (found.size === SCAN_MAX_LINKS) break;
  }
  return [...found.values()];
}

/** `https` に替えれば受ける `http://` のリンクが文にあるか（「https のリンクを貼ってください」を出すため。替えた URL は返さない） */
export function hasHttpMapLink(text: string): boolean {
  return urlCandidates(text).some((c) => /^http:/i.test(c) && parseMapLink(`https${c.slice('http'.length)}`) !== null);
}

/** 表示・開く直前に必ず通す。通らない値（欄なし・壊れた値・許可の外の URL）は null */
export function openableMapUrl(place: { mapUrl?: string | null }): string | null {
  return parseMapLink(place?.mapUrl)?.url ?? null;
}
