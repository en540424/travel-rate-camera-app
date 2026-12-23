/**
 * 相談（PP-09）の URL の印：送る前に URL を `[link1]` の印へ置き換え（U5）、答えの印を URL へ戻す（U6）。
 * 型・印の形・URL の判定は `assist-contract-core.ts`。純粋。
 *
 * - 置き換えた後の値は、必ず `assistHasUrl` が false
 * - URL の切れ目：空白・括弧・句読点まで。ASCII でない字（日本語の道の名前など）は、前が `/ ? = & # %` で終わるか、
 *   その先の一続きにそれらがある時は URL の続きと読む。取りすぎた字は、戻せば元のままになる
 * - 続きはひらがなの手前で止める（地の文を印に飲み込まない）。ひらがなより後ろが道の形（`?=&#%`・`/英字`・`/3 桁以上`・終わりの `/`・
 *   拡張子・
 *   英数字 6 字以上の塊）の時と、まだ host が無い時（`://`・`www.` の直後）は、URL を素で残さない方を取って続きと読む
 * - `http`・`://`・`www.` のどれも無い住所（`example.com/…`）は URL と読まない（約束の判定のとおり）
 */
import {
  ASSIST_JOINER_RANGES, ASSIST_LINK_MARK_PATTERN, assistHasUrl, assistLinkMark, assistStripInvisible,
  type AssistLinks, type AssistMaskLinks, type AssistRestoreLinks,
} from './assist-contract-core';

/** 印の番号の一番大きい値（`ASSIST_LINK_MARK_PATTERN` は 3 桁まで） */
const LAST_MARK = 999;

const STOP = /[\s<>"`（）「」『』【】〈〉《》、。，！；＜＞＂｀]/;
const ASCII_GRAPHIC = /^[\x21-\x7e]+$/;
const CONTINUES_AT_END = /[/=?&#%]$/;
const CONTINUES_INSIDE = /[/=?&#%]/;
const HIRAGANA = /[\u3041-\u309f]/;
/** ひらがなより後ろに、URL の続きらしい形がある */
const PATH_AFTER_HIRAGANA = /[?=&#%]|\/[A-Za-z_~-]|\/[0-9]{3,}|\/[0-9]+[A-Za-z_]|[A-Za-z0-9_-]{6,}|\/$|\.[A-Za-z]{2,5}(?![A-Za-z])/;
const NO_HOST_YET = /(?::\/\/|www\.)$/i;

const isJoiner = (ch: string): boolean => {
  const c = ch.codePointAt(0) as number;
  return ASSIST_JOINER_RANGES.some(([from, to]) => c >= from && c <= to);
};
/** URL の字：NFKC で ASCII になる字（全角・飾り文字も）と、間に挟まるつなぎ */
const isUrlChar = (ch: string): boolean => !STOP.test(ch) && (isJoiner(ch) || ASCII_GRAPHIC.test(ch.normalize('NFKC')));

/** 文の始めと終わりの記号、相手の無い閉じ括弧は URL に入れない（外した字はそのまま送る） */
function trimEdges(run: string): { head: string; url: string; tail: string } {
  const head = /^[([{'.,;:!?*-]+/.exec(run)?.[0] ?? '';
  let url = run.slice(head.length);
  let tail = '';
  // 末尾を外すのは 16 字まで（長い記号の並びで、判定を何度も繰り返さない）
  for (let left = 16; left > 0; left--) {
    const last = url.slice(-1);
    const open = last === ')' ? '(' : last === ']' ? '[' : last === '}' ? '{' : null;
    const loose = open === null ? /[.,;:!?'’]/.test(last) : url.split(open).length < url.split(last).length;
    if (!loose) break;
    tail = last + tail;
    url = url.slice(0, -1);
  }
  return { head, url, tail };
}

/** 文を、そのままの部分と URL の部分に分ける */
function split(text: string): { s: string; url: boolean; lead?: number }[] {
  const chars = Array.from(text);
  const parts: { s: string; url: boolean; lead?: number }[] = [];
  let plain = '';
  let i = 0;
  while (i < chars.length) {
    if (!isUrlChar(chars[i])) {
      plain += chars[i++];
      continue;
    }
    let j = i + 1;
    while (j < chars.length && isUrlChar(chars[j])) j++;
    let run = chars.slice(i, j).join('');
    if (!assistHasUrl(run)) {
      plain += run;
      i = j;
      continue;
    }
    while (j < chars.length && !STOP.test(chars[j])) {
      let k = j;
      while (k < chars.length && !STOP.test(chars[k])) k++;
      const noHost = NO_HOST_YET.test(run.normalize('NFKC'));
      const hiragana = noHost ? -1 : chars.slice(j, k).findIndex((ch) => HIRAGANA.test(ch));
      const stop = hiragana >= 0 && !PATH_AFTER_HIRAGANA.test(chars.slice(j + hiragana, k).join('').normalize('NFKC'));
      if (stop) k = j + hiragana;
      const rest = chars.slice(j, k).join('');
      if (rest === '' || (!noHost && !CONTINUES_AT_END.test(run.normalize('NFKC')) && !CONTINUES_INSIDE.test(rest.normalize('NFKC')))) break;
      run += rest;
      j = k;
    }
    const { head, url, tail } = trimEdges(run);
    // 頭から外した記号に `:` がある時（`://…`）は、範囲を広げる時に記号も URL の内とする（記号の次から選ぶと URL と読めなくなる）
    parts.push({ s: plain + head, url: false }, { s: url, url: true, lead: head.includes(':') ? head.length : 0 });
    plain = tail;
    i = j;
  }
  parts.push({ s: plain, url: false });
  return parts;
}

/**
 * 直す前の文の中の URL の位置（UTF-16。始めと、次の字）。URL の途中で切らないために使う。
 * 送る時と同じに読むため、除く字は飛ばし、制御文字は空白にしてから分ける。
 */
export function assistUrlSpans(raw: string): [number, number][] {
  let text = '';
  /** `text` の 1 単位ごとの、元の字の始めと次 */
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;
  for (const ch of raw) {
    if (assistStripInvisible(ch) !== '') {
      const c = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(ch) ? ' ' : ch;
      text += c;
      for (let k = 0; k < c.length; k++) {
        from.push(at);
        to.push(at + ch.length);
      }
    }
    at += ch.length;
  }
  const spans: [number, number][] = [];
  let pos = 0;
  for (const part of split(text)) {
    if (part.url && part.s !== '') spans.push([from[pos - (part.lead ?? 0)], to[pos + part.s.length - 1]]);
    pos += part.s.length;
  }
  return spans;
}

const marksIn = (s: string): number[] => Array.from(s.matchAll(new RegExp(ASSIST_LINK_MARK_PATTERN, 'g')), (m) => Number(m[1]));

/** 上限を超える値は、上限 - 1 字＋「…」。印の途中では切らない。切った所が URL と読まれる時（`www` ＋「…」）は、さらに削る */
function cut(s: string, max: number): string {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  let kept = chars.slice(0, max - 1).join('');
  for (const m of s.matchAll(new RegExp(ASSIST_LINK_MARK_PATTERN, 'g'))) {
    if (m.index < kept.length && kept.length < m.index + m[0].length) kept = kept.slice(0, m.index);
  }
  while (kept !== '' && assistHasUrl(`${kept}\u2026`)) kept = Array.from(kept).slice(0, -1).join('');
  return `${kept}\u2026`;
}

export type LinkMasked = { texts: string[]; urls: [number, string][]; literal: number[] };

/**
 * 1 回の相談で使う印の置き換え。`mask` は覚えるだけで番号を進めず、送ると決めた物を `commit` する
 * （大きさで落とした行の URL は、戻す表に入れない）。`mask` の 1 回に渡す値（1 行の欄）は、まとめて `commit` する。
 * `all` は送る候補の全部の値で、元から書いてある印の番号を避ける。渡す値は、制御文字を直して NFC にした後の物。
 */
export function createLinkMasker(all: readonly string[]) {
  const taken = new Set(all.flatMap(marksIn));
  const urls = new Map<number, string>();
  const literal = new Set<number>();
  let next = 1;
  return {
    mask(values: readonly string[], max = Infinity): LinkMasked {
      const out: LinkMasked = { texts: [], urls: [], literal: [] };
      let n = next;
      for (const value of values) {
        const start = n;
        const found: [number, string][] = [];
        const mark = (url: string): string => {
          while (taken.has(n)) n++;
          // 番号が尽きた時は、印にせず除く
          if (n > LAST_MARK) return '';
          found.push([n, url]);
          return assistLinkMark(n++);
        };
        let text = assistHasUrl(value) ? split(value).map((p) => (p.url ? mark(p.s) : p.s)).join('') : value;
        // 分け方で取り切れなかった時は、値の全部を 1 つの印にする
        if (assistHasUrl(text)) {
          found.length = 0;
          n = start;
          text = mark(value);
        }
        text = cut(text, max);
        const sent = marksIn(text);
        out.texts.push(text);
        out.urls.push(...found.filter(([k]) => sent.includes(k)));
        out.literal.push(...sent.filter((k) => taken.has(k)));
      }
      return out;
    },
    commit(m: LinkMasked): string[] {
      for (const [n, url] of m.urls) {
        urls.set(n, url);
        next = Math.max(next, n + 1);
      }
      for (const n of m.literal) literal.add(n);
      return m.texts;
    },
    links: (): AssistLinks => ({ urls, literal }),
  };
}

export const assistMaskLinks: AssistMaskLinks = (texts) => {
  const masker = createLinkMasker(texts);
  const masked = masker.commit(masker.mask(texts));
  return { texts: masked, links: masker.links() };
};

export const assistRestoreLinks: AssistRestoreLinks = (texts, links) => {
  const found = new Set<number>();
  const restored = texts.map((t) => t.replace(new RegExp(ASSIST_LINK_MARK_PATTERN, 'g'), (mark, digits: string) => {
    const n = Number(digits);
    const url = links.urls.get(n);
    if (url !== undefined) {
      found.add(n);
      return url;
    }
    return links.literal.has(n) ? mark : '';
  }));
  return { texts: restored, missing: [...links.urls].filter(([n]) => !found.has(n)).map(([, url]) => url) };
};
