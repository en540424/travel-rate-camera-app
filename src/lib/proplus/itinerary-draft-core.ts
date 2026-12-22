/**
 * PP-09-A 旅程の貼り付け取り込みの、アプリの側の純粋な部分（画面・通信・同意・辞書は持たない）。設計書 pp09 §5-2・§5-4・§5-5。
 *
 * AI の答えは「下書き」でしかない。日付の年・時刻帯・リンク・メモは、ここが元の文と照らして決める。
 * この core は状態を保存する道を持たない：`import-core` からは型だけを import し（値を import すると保存の操作と端末のファイルの部品が
 * 連なって入る）、保存の前の検査は呼ぶ側が `problemsOf`（`importDraftProblems`）として渡す。
 *
 * 利用者に見せる文は返さない（印・理由は種類の値）。日本語などの語の表は正規表現で持つ（画面に出ない・直書きの検査の対象外）。
 * どの関数も端末の時刻・時刻帯を読まない（`today`・`deviceTz` は引数。日付の計算は `Date.UTC` だけ）。
 */
import { clipChars } from './apple-projection-core';
import { eventFormInput, eventLastTz, type EventDraft } from './events-screen-core';
import type { ImportDraft, ImportFlag, ImportPlace } from './import-core';
import { findMapLinks } from './map-link-core';
import { PLACE_NAME_MAX, type Place } from './places-core';
import { isLive } from './proplus-v2-core';
import { EVENT_KINDS, findDuplicate, isValidTimeZone, parseLocal, validateEventInput, type EventKind, type TripEvent } from './trip-events-core';

// ─── 貼った文 → 送る行 ────────────────────────────────────────────────────────────

/** 上限（設計書 §5-2 の候補の値。本物の API では未実測） */
export const ITINERARY_LIMITS = {
  /** NFC にした後のコードポイント数（改行も数える） */
  maxChars: 2000,
  /** 改行でつないだ文の UTF-8 のバイト数 */
  maxBytes: 6000,
  maxLines: 120,
  maxItems: 20,
  /** 1 件のメモの字数（元の文から写す） */
  memoMax: 500,
} as const;

export type ItineraryTextIssue = 'empty' | 'tooManyChars' | 'tooManyBytes' | 'tooManyLines';
export type ItineraryText = { lines: string[]; chars: number; bytes: number; issues: ItineraryTextIssue[] };

function utf8Bytes(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * 貼った文を行に分ける。返した `lines` をそのまま送り、根拠の行の番号・メモの写しも同じ配列で引く（途中の空行は消さない）。
 * 末尾の空行だけは外す（番号はずれない）。`issues` があれば送らない。
 */
export function splitItineraryText(text: string): ItineraryText {
  const lines = String(text ?? '').normalize('NFC').split(/\r\n|\r|\n|\u2028|\u2029/);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  const joined = lines.join('\n');
  const chars = [...joined].length;
  const bytes = utf8Bytes(joined);
  const issues: ItineraryTextIssue[] = [];
  if (joined.trim() === '') issues.push('empty');
  if (chars > ITINERARY_LIMITS.maxChars) issues.push('tooManyChars');
  if (bytes > ITINERARY_LIMITS.maxBytes) issues.push('tooManyBytes');
  if (lines.length > ITINERARY_LIMITS.maxLines) issues.push('tooManyLines');
  return { lines, chars, bytes, issues };
}

// ─── 中継の応答の検査 ────────────────────────────────────────────────────────────

export type ItineraryItem = {
  kind: EventKind;
  title: string;
  year: number;
  month: number;
  day: number;
  dayNumber: number;
  dateLine: number;
  start: string;
  end: string;
  zoneText: string;
  zoneLine: number;
  zone: string;
  place: string;
  memoFrom: number;
  memoTo: number;
  from: number;
  to: number;
};

export type ItineraryResponse =
  | { ok: true; items: ItineraryItem[]; more: boolean; lastLine: number | null; textRemaining: number | null; dropped: number }
  | { ok: false; reason: 'invalid' | 'no_items' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);

/** 文字列でない値と、`http` を含む値は空。改行と制御文字は空白にする */
function str(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
  return /http/i.test(s) ? '' : s;
}

function toKind(v: unknown): EventKind {
  const s = str(v).toLowerCase();
  return EVENT_KINDS.find((k) => k === s) ?? 'other';
}

/** 中継の応答（検査していない値）を受ける。例外を投げない。`lineCount` は送った行の数 */
export function parseItineraryResponse(raw: unknown, lineCount: number): ItineraryResponse {
  try {
    if (!isRecord(raw) || !Array.isArray(raw.items)) return { ok: false, reason: 'invalid' };
    const all: unknown[] = raw.items;
    const items: ItineraryItem[] = [];
    let dropped = 0;
    for (const v of all) {
      // 20 件を超えた分と、形が違う物は捨てた数に入れる
      if (!isRecord(v) || items.length >= ITINERARY_LIMITS.maxItems) {
        dropped += 1;
        continue;
      }
      items.push({
        kind: toKind(v.kind), title: str(v.title), place: str(v.place),
        year: count(v.year), month: count(v.month), day: count(v.day), dayNumber: count(v.day_number), dateLine: count(v.date_line),
        start: str(v.start), end: str(v.end),
        zoneText: str(v.zone_text), zoneLine: count(v.zone_line), zone: str(v.zone),
        memoFrom: count(v.memo_from), memoTo: count(v.memo_to), from: count(v.from), to: count(v.to),
      });
    }
    // 「予定なし」は空の配列だけ（中身が壊れた応答は、中継が数えているかもしれないので分ける）
    if (items.length === 0) return { ok: false, reason: all.length === 0 ? 'no_items' : 'invalid' };
    const lastLine = count(raw.last_line);
    const remaining = isRecord(raw.quota) ? raw.quota.text_remaining : null;
    return {
      ok: true,
      items,
      more: raw.more === true,
      lastLine: lastLine >= 1 && lastLine <= lineCount ? lastLine : null,
      textRemaining: typeof remaining === 'number' && Number.isSafeInteger(remaining) && remaining >= 0 ? remaining : null,
      dropped,
    };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

// ─── 行に書かれた日付 ────────────────────────────────────────────────────────────

const THAI_ZERO = 0x0e50;
const KANJI_DIGITS = /一二三四五六七八九/.source;
const MONTH_WORD = /january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|abr|ago|dic|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|janv|févr|avr|juil|déc|januar|februar|märz|juni|juli|oktober|dezember|mär|okt|dez|janeiro|fevereiro|março|maio|junho|julho|setembro|outubro|novembro|dezembro|fev|set|out|januari|februari|maret|mei|agustus|desember|agu|des|gennaio|febbraio|aprile|maggio|giugno|luglio|settembre|ottobre|dicembre|gen|mag|giu|lug|ott|ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม/.source;
const EN_NUMBERS = /one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty/.source.split('|');
/** 長い語を先に（`four` が `fourteen` の頭に当たらないように） */
const EN_NUMBER = [...EN_NUMBERS].sort((a, b) => b.length - a.length).join('|');

/** 時刻の書き方。日付の数を探す前に消す（「10:00」の 10 を 10 日の根拠にしない） */
const TIME_PATTERNS: readonly RegExp[] = [
  /\d{1,2}\s*:\s*\d{2}(\s*[ap]\.?m\.?)?/g,
  /\d{1,2}\s*時(?!間)(\s*\d{1,2}\s*分|\s*半)?/g,
  /\d{1,2}\s*[点點](\s*\d{1,2}\s*分|\s*半)?/g,
  /\d{1,2}\s*시(?!간)(\s*\d{1,2}\s*분|\s*반)?/g,
  /\d{1,2}\s*h\s*\d{2}/g,
  /\d{1,2}(\.\d{2})?\s*(am|pm|uhr|น\.|giờ)(?![a-z])/g,
  /(^|[^a-z])(pukul|jam|um|alle|a las|às|à)\s+\d{1,2}([.h]\d{0,2})?/g,
];

/** 全角の数字・タイの数字・大小をそろえる */
function fold(line: string): string {
  return line.normalize('NFKC').toLowerCase().replace(/[\u0e50-\u0e59]/g, (c) => String(c.charCodeAt(0) - THAI_ZERO));
}

function kanjiValue(run: string): number {
  const parts = run.split(/十/);
  const digit = (s: string) => (s === '' ? 0 : KANJI_DIGITS.indexOf(s) + 1);
  if (parts.length === 1) return run.length === 1 ? digit(run) : 0;
  if (parts.length !== 2 || parts[0].length > 1 || parts[1].length > 1) return 0;
  return (digit(parts[0]) || 1) * 10 + digit(parts[1]);
}

/** 月・日・号・天の前と、第の後ろの漢数字を数字にする */
function dateText(line: string): { text: string; hadTime: boolean } {
  let text = fold(line);
  const before = text;
  for (const re of TIME_PATTERNS) text = text.replace(re, ' ');
  const hadTime = text !== before;
  text = text.replace(/[一二三四五六七八九十]+(?=\s*[月日号號天])/g, (run) => String(kanjiValue(run) || run));
  text = text.replace(/第\s*([一二三四五六七八九十]+)/g, (all, run) => `${all.slice(0, all.length - run.length)}${kanjiValue(run) || run}`);
  return { text, hadTime };
}

type LineDates = { days: Set<number>; months: Set<number>; slashMonths: Set<number>; dayNumbers: Set<number>; years: Set<number>; era: boolean; monthWord: boolean };

const NOT_LETTER_BEFORE = /(?:^|[^a-zà-ỹ])/.source;
const NOT_LETTER_AFTER = /(?![a-zà-ỹ])/.source;
const MONTH_THEN_DAY = new RegExp(`${NOT_LETTER_BEFORE}(?:${MONTH_WORD})${NOT_LETTER_AFTER}\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:\\s*[-–~]\\s*(\\d{1,2})(?!\\d))?`, 'g');
const DAY_THEN_MONTH = new RegExp(`(?:^|\\D)(\\d{1,2})(?:\\s*[-–~]\\s*(\\d{1,2}))?(?:st|nd|rd|th|er|º|°|\\.)?\\s*(?:de\\s+|di\\s+)?(?:${MONTH_WORD})${NOT_LETTER_AFTER}`, 'g');
const HAS_MONTH_WORD = new RegExp(`${NOT_LETTER_BEFORE}(?:${MONTH_WORD})${NOT_LETTER_AFTER}`);
const DAY_WORD_NUMBER = new RegExp(`(?:^|[^a-zà-ỹ])(?:day|jour|tag|día|dia|giorno|hari(?:\\s*ke)?|ngày(?:\\s*thứ)?|วันที่|วัน)\\s*[-#.]?\\s*(\\d{1,2}|(?:${EN_NUMBER})(?![a-z]))(?![\\d:])`, 'g');

// 月の名前の行の年は、日と月の名前に隣り合う 4 桁だけ
const YEAR_AFTER_MONTH_DAY = new RegExp(`${NOT_LETTER_BEFORE}(?:${MONTH_WORD})${NOT_LETTER_AFTER}\\.?\\s*\\d{1,2}(?:st|nd|rd|th)?[,\\s]\\s*(\\d{4})(?!\\d)`, 'g');
const YEAR_AFTER_DAY_MONTH = new RegExp(`\\d{1,2}(?:st|nd|rd|th|er|º|°|\\.)?\\s*(?:de\\s+|di\\s+)?(?:${MONTH_WORD})${NOT_LETTER_AFTER}\\.?,?\\s*(?:del?\\s+|di\\s+)?(\\d{4})(?!\\d)`, 'g');
const YEAR_BEFORE_MONTH = new RegExp(`(?:^|\\D)(\\d{4})\\s*(?:${MONTH_WORD})${NOT_LETTER_AFTER}\\.?\\s*\\d{1,2}(?!\\d)`, 'g');

/** 西暦か仏暦らしい値だけを年にする */
function addYear(into: Set<number>, digits: string): void {
  const y = Number(digits);
  if ((y >= 1900 && y <= 2199) || (y >= 2400 && y <= 2699)) into.add(y);
}

function collect(text: string, re: RegExp, into: Set<number>): void {
  for (const m of text.matchAll(re)) {
    for (const g of m.slice(1)) {
      if (g === undefined) continue;
      const word = EN_NUMBERS.indexOf(g);
      into.add(word >= 0 ? word + 1 : Number(g));
    }
  }
}

/** 1 行に書かれた日付（月日・n 日目・年・元号） */
function lineDates(line: string): LineDates {
  const { text } = dateText(line);
  const out: LineDates = { days: new Set(), months: new Set(), slashMonths: new Set(), dayNumbers: new Set(), years: new Set(), era: false, monthWord: HAS_MONTH_WORD.test(text) };
  out.era = /(?:令和|平成|昭和|民國|民国)\s*[\d元一二三四五六七八九十]|檀紀|佛曆|佛历|พ\.\s*ศ|(?:^|[^a-z0-9])r\d{1,2}[./]\d{1,2}[./]\d{1,2}/.test(text);
  for (const m of text.matchAll(/(\d{1,4})\s*[/.\-]\s*(\d{1,2})(?:\s*[/.\-]\s*(\d{1,4}))?/g)) {
    for (const g of [m[1], m[2], m[3]]) {
      if (g === undefined) continue;
      if (g.length < 4) {
        out.days.add(Number(g));
        out.slashMonths.add(Number(g));
      } else if (m[3] !== undefined) {
        // 年・月・日の 3 つがそろった形だけを年にする（価格の幅・電話番号を年にしない）
        addYear(out.years, g);
      }
    }
  }
  collect(text, /(\d{1,2})\s*[月월]/g, out.months);
  collect(text, /tháng\s*(\d{1,2})/g, out.months);
  collect(text, /(\d{1,2})\s*[日号號일](?!\s*[目間间차째])/g, out.days);
  collect(text, /(?:ngày|วันที่|día|dia)\s*(\d{1,2})(?!\d)/g, out.days);
  collect(text, MONTH_THEN_DAY, out.days);
  collect(text, DAY_THEN_MONTH, out.days);
  collect(text, DAY_WORD_NUMBER, out.dayNumbers);
  collect(text, /(\d{1,2})\s*(?:日目|일\s*[차째])/g, out.dayNumbers);
  collect(text, /第\s*(\d{1,2})\s*[天日]/g, out.dayNumbers);
  collect(text, /(\d{1,2})\s*(?:(?:st|nd|rd|th)\s+day|\.\s*tag|º\s*d[ií]a|°\s*giorno)/g, out.dayNumbers);
  for (const re of [/(\d{4})\s*[年년]/g, /năm\s*(\d{4})/g, YEAR_AFTER_MONTH_DAY, YEAR_AFTER_DAY_MONTH, YEAR_BEFORE_MONTH]) {
    for (const m of text.matchAll(re)) addYear(out.years, m[1]);
  }
  return out;
}

// ─── 日付の決め ──────────────────────────────────────────────────────────────────

export type ItineraryTrip = { startDate: string | null; endDate: string | null };

const DAY_MS = 86_400_000;

function dayMs(y: number, mo: number, d: number): number | null {
  if (y < 1900 || y > 9999) return null;
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? ms : null;
}

function parseDay(s: string | null): number | null {
  const p = s === null ? null : parseLocal(s, true);
  return p ? dayMs(p.y, p.mo, p.d) : null;
}

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

type DateDecision = { date: string; flag: 'dateMissing' | 'dateCheck' | 'yearEstimated' | null; evidenceLine: number | null };

const inRange = (n: number, max: number): boolean => n >= 1 && n <= max;
const rangeOf = (from: number, to: number, max: number): { from: number; to: number } | null =>
  (inRange(from, max) && inRange(to, max) && from <= to ? { from, to } : null);

/** 根拠の行の候補。`date_line` を返した時はその行だけ（根拠の行より下の見出しは使わない）。返さない時は、予定の行そのもの */
function dateCandidates(item: ItineraryItem, lines: readonly string[]): number[] {
  const range = rangeOf(item.from, item.to, lines.length);
  if (item.dateLine !== 0) return inRange(item.dateLine, lines.length) && (range === null || item.dateLine <= range.to) ? [item.dateLine] : [];
  return range ? Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from + i) : [];
}

/** `N月` などの月は常に照らす。`/`・`.`・`-` の形の数は、月の名前が無い行だけ（`5-7 January` の 5-7 は日） */
function monthAgrees(d: LineDates, month: number): boolean {
  if (d.months.size > 0) return d.months.has(month);
  return d.monthWord || d.slashMonths.size === 0 || d.slashMonths.has(month);
}

function decideDate(item: ItineraryItem, lines: readonly string[], trip: ItineraryTrip, today: string): DateDecision {
  const empty = (flag: 'dateMissing' | 'dateCheck'): DateDecision => ({ date: '', flag, evidenceLine: null });
  const hasCalendar = item.month > 0 && item.day > 0;
  if (!hasCalendar && item.dayNumber === 0) return empty('dateMissing');

  const candidates = dateCandidates(item, lines);
  const read = candidates.map((n) => ({ n, d: lineDates(lines[n - 1]) }));
  // 月日は、日の数がその行の日付の形の中にあり、月も合う時だけ（`monthAgrees`）
  const calendar = hasCalendar ? read.find(({ d }) => d.days.has(item.day) && monthAgrees(d, item.month)) : undefined;
  const start = parseDay(trip.startDate);
  if (!calendar) {
    const nth = item.dayNumber > 0 && item.dayNumber <= 366 ? read.find(({ d }) => d.dayNumbers.has(item.dayNumber)) : undefined;
    if (!nth) return empty('dateCheck');
    if (start === null) return { date: '', flag: 'dateMissing', evidenceLine: nth.n };
    return { date: isoDay(start + (item.dayNumber - 1) * DAY_MS), flag: null, evidenceLine: nth.n };
  }

  // 年：根拠の行と予定の行に書かれた年を見る
  const range = rangeOf(item.from, item.to, lines.length);
  const own = range ? lines.slice(range.from - 1, range.to).map(lineDates) : [];
  const source = [calendar.d, ...own];
  if (source.some((d) => d.era)) return empty('dateCheck');
  const written = new Set(source.flatMap((d) => [...d.years]));
  let year = 0;
  if (item.year !== 0) {
    if (written.size > 0 && !written.has(item.year)) return empty('dateCheck');
    // 文のどこにも無い年は、AI が決めた物なので使わない
    year = written.has(item.year) || lines.some((l) => fold(l).includes(String(item.year))) ? item.year : 0;
  } else if (written.size === 1) {
    year = [...written][0];
  } else if (written.size > 1) {
    return empty('dateCheck');
  }

  const base = start ?? parseDay(today);
  const end = parseDay(trip.endDate);
  const inTrip = (ms: number | null): boolean => ms !== null && start !== null && end !== null && ms >= start && ms <= end;
  const baseYear = new Date(base ?? 0).getUTCFullYear();
  const tripYears = start !== null && end !== null
    ? Array.from({ length: Math.max(0, new Date(end).getUTCFullYear() - baseYear + 1) }, (_, i) => baseYear + i)
    : [];

  let ms: number | null = null;
  let flag: DateDecision['flag'] = null;
  if (year !== 0) {
    ms = dayMs(year, item.month, item.day);
    if (ms === null || base === null || Math.abs(ms - base) > 366 * DAY_MS) return empty('dateCheck');
  } else {
    if (base === null) return empty('dateCheck');
    const within = tripYears.map((y) => dayMs(y, item.month, item.day)).filter(inTrip);
    if (within.length > 0) {
      ms = within[0];
      // 期間が 1 年を超えて候補が 2 つある時は、推定と知らせる
      if (within.length > 1) flag = 'yearEstimated';
    } else {
      // 近い順（同じ遠さなら後の年）
      const near = [baseYear + 1, baseYear, baseYear - 1].map((y) => dayMs(y, item.month, item.day))
        .filter((v): v is number => v !== null)
        .sort((a, b) => Math.abs(a - base) - Math.abs(b - base));
      if (near.length === 0) return empty('dateCheck');
      ms = near[0];
      flag = 'yearEstimated';
    }
  }
  // 月と日を入れ替えると期間に入る時は、入れ替えずに知らせる
  if (!inTrip(ms) && item.month !== item.day) {
    const years = year !== 0 ? [year] : tripYears;
    if (years.some((y) => inTrip(dayMs(y, item.day, item.month)))) flag = 'dateCheck';
  }
  return { date: isoDay(ms!), flag, evidenceLine: calendar.n };
}

// ─── 時刻帯の決め ────────────────────────────────────────────────────────────────

/** 「現地時間」などの語（13 言語）と、それだけでは場所にならない添え語。空白と記号を外した形で全体が当たれば、根拠にしない */
const LOCAL_ONLY = /^(?:現地時間|現地時刻|現地|時間|時刻|localtimes?|local|alltimes|times?|all|are|in|현지시간|현지시각|현지|시간|시각|当地时间|當地時間|当地時間|当地|當地|时间|ตามเวลาท้องถิ่น|เวลาท้องถิ่น|horalocal|heurelocale|ortszeit|lokalzeit|lokalezeit|horáriolocal|horariolocal|waktusetempat|waktulokal|giờđịaphương|oralocale|orariolocale)*$/;
const SYMBOLS_AND_DIGITS = /[\s\d!-/:-@[-`{-~\u2010-\u2027\u3000-\u303f・]+/g;

/** 根拠の語の長さの上限（地名・時刻帯の名前はこれで足りる。長い文で語の表の照合が遅くならないようにもする） */
const ZONE_TEXT_MAX = 60;

function zoneEvidenceText(zoneText: string): boolean {
  if (zoneText.length > ZONE_TEXT_MAX) return false;
  const s = fold(zoneText).trim();
  if (/^[+-]\d{1,2}(:?\d{2})?$/.test(s)) return true;
  const letters = s.replace(SYMBOLS_AND_DIGITS, '');
  return letters !== '' && !LOCAL_ONLY.test(letters);
}

/** IANA の名前の形（`+07:00` などのずれの表記は断る）で、使える物。大小文字だけが違えば直す（別名には置き換えない） */
function ianaZone(zone: string): string | null {
  if (!/^(?:[a-z]+(?:\/[a-z0-9_+\-]+)+|utc)$/i.test(zone) || !isValidTimeZone(zone)) return null;
  const resolved = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  return resolved.toLowerCase() === zone.toLowerCase() ? resolved : zone;
}

/** 根拠の語が `zone_line` の行に本当に書いてあり、時刻帯の名前が正しい時だけ、その時刻帯。それ以外は null */
function zoneEvidence(item: ItineraryItem, lines: readonly string[]): string | null {
  if (!inRange(item.zoneLine, lines.length) || !zoneEvidenceText(item.zoneText)) return null;
  const squash = (s: string) => fold(s).replace(/\s+/g, ' ').trim();
  return squash(lines[item.zoneLine - 1]).includes(squash(item.zoneText)) ? ianaZone(item.zone) : null;
}

export type ItineraryZone = { tz: string; source: 'previous' | 'device' };

/** 「この旅程の時刻帯」の初期値。予定の追加の画面と同じ順（この旅行の最後の予定 → 端末） */
export function itineraryDefaultZone(args: { events: readonly TripEvent[]; tripId: number; deviceTz: string }): ItineraryZone {
  const last = eventLastTz(args.events, args.tripId);
  return last === undefined ? { tz: args.deviceTz, source: 'device' } : { tz: last, source: 'previous' };
}

// ─── 下書き ──────────────────────────────────────────────────────────────────────

export type ItineraryMeta = {
  textId: string;
  /** 読み取りが済んだ順の番号（小さいほど先） */
  seq: number;
  /** evidence＝行の根拠／shared＝根拠が無く「この旅程の時刻帯」に付いて行く／edited＝利用者が行で直した */
  zoneSource: 'evidence' | 'shared' | 'edited';
  /** 続きの文の先頭にアプリが足した行だけを根拠にする */
  carriedOnly: boolean;
  /** 根拠の行にあった地図のリンク（1 つでも、2 つ以上でも）。2 つ以上の時は付けずに、画面で選ぶ */
  links: readonly string[];
  /** 印 `dateCheck` の理由（直した欄の分だけ消すため） */
  checks: { date: boolean; time: boolean };
};

/** `ImportDraft` でもあるので、そのまま `buildImportOp`・`importDraftProblems` に渡せる */
export type ItineraryDraft = ImportDraft & { event: EventDraft; itinerary: ItineraryMeta };

/** 同じ名前の見分け：全角半角・大小・空白の違いを除く */
const nameKey = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

/** `.length`（名前とメモの上限の数え方）で `max` 以下に切る */
function clipLength(s: string, max: number): string {
  let n = max;
  let out = clipChars(s, n);
  while (out.length > max) out = clipChars(s, (n -= 1));
  return out.trim();
}

/** 元の文の行をそのまま写す（URL は除く）。AI には書かせない */
function memoOf(item: ItineraryItem, lines: readonly string[]): string {
  const range = rangeOf(item.memoFrom, item.memoTo, lines.length);
  if (!range) return '';
  const text = lines.slice(range.from - 1, range.to)
    // 短縮の形は日本語が続く事があるので ASCII で止める。ほかの URL は日本語のパス・座標ごと区切りまで消す
    .map((l) => l.replace(/(?:https?:\/\/)?(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/[!-~]*/gi, '')
      .replace(/(?:[a-z][a-z0-9+.\-]{0,20}:\/\/|www\.|(?:maps\.)?google\.[a-z.]+\/maps|maps\.apple)[^\s<>"「」『』]*/gi, '')
      .trim())
    .filter((l) => l !== '')
    .join('\n');
  return clipLength(text, ITINERARY_LIMITS.memoMax);
}

/** `setPlaceMapUrl` が足す条件（`import-core` の `canOfferAddMapUrl` と同じ。値を import しないので、試験で一致を固定する） */
const hasNoLink = (p: Pick<Place, 'mapUrl'>): boolean => p.mapUrl === null || p.mapUrl === undefined;

function placeOf(args: { name: string; link: string | null; places: readonly Place[]; tripId: number }): ImportPlace {
  const { name, link, places, tripId } = args;
  if (name === '') return { mode: 'none' };
  const same = places.find((p) => isLive(p) && p.tripId === tripId && nameKey(p.name) === nameKey(name));
  return same
    ? { mode: 'existing', placeId: same.id, addMapUrl: link !== null && hasNoLink(same) ? link : null }
    : { mode: 'new', name, mapUrl: link, memo: '' };
}

/**
 * 検査した `items` を下書きにする。題も場所の名前も無い物は捨てて数える。
 * 返す下書きは、まだ「同じ予定」と既定の選びを決めていない（`addItineraryRead` が決める）。
 */
export function itineraryDrafts(args: {
  items: readonly ItineraryItem[];
  /** 送った行（`splitItineraryText` の `lines`） */
  lines: readonly string[];
  textId: string;
  seq: number;
  /** 続きの文の先頭にアプリが足した行の数（`keptCarriedCount`） */
  carried: number;
  tripId: number;
  trip: ItineraryTrip;
  today: string;
  zone: string;
  places: readonly Place[];
}): { drafts: ItineraryDraft[]; dropped: number } {
  const { items, lines, textId, seq, carried, tripId, trip, today, places } = args;
  const drafts: ItineraryDraft[] = [];
  let dropped = 0;
  items.forEach((item, index) => {
    const range = rangeOf(item.from, item.to, lines.length);
    const links = range ? findMapLinks(lines.slice(range.from - 1, range.to).join('\n')).map((l) => l.url) : [];
    const link = links.length === 1 ? links[0] : null;
    const title = item.title || item.place;
    if (title === '') {
      dropped += 1;
      return;
    }
    const flags = new Set<ImportFlag>();
    if (!range) flags.add('sourceUnverified');
    if (item.title === '') flags.add('titleFromPlace');
    let name = item.place;
    if (name === '' && link !== null) {
      name = clipLength(title, PLACE_NAME_MAX);
      flags.add('titleFromPlace');
    }

    const decided = decideDate(item, lines, trip, today);
    if (decided.flag) flags.add(decided.flag);

    let allDay = false;
    let time = '';
    let endTime = '';
    let badTime = false;
    const clock = (s: string): string | null => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(fold(s).trim());
      return m && Number(m[1]) <= 23 && Number(m[2]) <= 59 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
    };
    if (item.start === '') {
      allDay = true;
      if (item.end !== '') flags.add('endCheck');
    } else {
      const start = clock(item.start);
      if (start === null) badTime = true;
      else {
        time = start;
        if (item.end !== '') {
          const end = clock(item.end);
          // 使えない終わりと、始まりより前の終わりは、空にして終わりの印
          if (end === null || end < start) flags.add('endCheck');
          else endTime = end;
        }
      }
    }
    if (badTime) flags.add('dateCheck');

    const evidence = zoneEvidence(item, lines);
    if (evidence !== null) flags.add('timeZoneCandidate');

    drafts.push({
      key: `it${seq}-${index}`,
      selected: false,
      place: placeOf({ name, link, places, tripId }),
      event: { title, kind: item.kind, allDay, date: decided.date, time, endTime, tz: evidence ?? args.zone, placeId: null, memo: memoOf(item, lines) },
      flags: [...flags],
      lines: range ? { textId, from: range.from, to: range.to, dateLine: decided.evidenceLine } : null,
      itinerary: {
        textId, seq, links,
        zoneSource: evidence !== null ? 'evidence' : 'shared',
        carriedOnly: range !== null && range.to <= carried,
        checks: { date: decided.flag === 'dateCheck', time: badTime },
      },
    });
  });
  return { drafts, dropped };
}

// ─── 続きの文 ────────────────────────────────────────────────────────────────────

// 漢字を含む形は正規表現リテラルの `.source` で持つ（文字列にすると直書きの検査に数えられる）
const YEAR_PREFIX = /(?:\d{4}\s*[年년/.\-]\s*)?/.source;
const NUMERIC_DATE = /\d{1,2}\s*[月월/.\-]\s*\d{1,2}\s*[日일]?/.source;
/** 行の頭が日付（曜日が前に付いてもよい） */
const DATED_HEADING = new RegExp(`^(?:[a-zà-ỹ]{2,9}\\.?,\\s*)?(?:${YEAR_PREFIX}${NUMERIC_DATE}|(?:ngày|วันที่)\\s*\\d{1,2}|(?:${MONTH_WORD})\\.?\\s*\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}\\.?\\s*(?:de\\s+|di\\s+)?(?:${MONTH_WORD})\\.?)`);

/**
 * 行が日付の見出しに見えるか（時刻が無く、日付か n 日目で始まる）。AI が `last_line` までの見出しの下の予定を返していない時に、
 * 古い見出しを足すと続きの全部が前の日になるので、アプリでも探す
 */
function isDateHeading(line: string): boolean {
  const { text, hadTime } = dateText(line);
  if (hadTime) return false;
  const head = text.replace(/^[\s#*>\-・■□●○◆◇▼▶【\[(<《「『]+/, '');
  const d = lineDates(head);
  if (d.dayNumbers.size > 0 && /^(?:day|jour|tag|día|dia|giorno|hari|ngày|วัน|第|\d{1,2}\s*(?:日目|일))/.test(head)) return true;
  if (d.days.size === 0) return false;
  const m = DATED_HEADING.exec(head);
  return m !== null && head.slice(m[0].length).replace(/\([^)]{0,12}\)/g, '').trim().length <= 30;
}

/** `addedLines` は先頭に足した行（`lines` の先頭と同じ物）。`startLine` は元の文の何行目からの続きか */
export type ItineraryContinuation = { lines: string[]; text: string; addedLines: string[]; startLine: number };

/**
 * `lastLine` の次からの「続きの文」。先頭に、最後に効いていた日付の見出しの行と、時刻帯の根拠の行を足す。
 * 続きが無い・進まない（`lastLine` が前に足した行の中）時は null。
 */
export function itineraryContinuation(args: {
  lines: readonly string[]; items: readonly ItineraryItem[]; lastLine: number | null; carried: number; trip: ItineraryTrip; today: string;
}): ItineraryContinuation | null {
  const { lines, items, lastLine, carried, trip, today } = args;
  if (lastLine === null || lastLine <= carried || lastLine >= lines.length) return null;
  const byPosition = [...items].filter((i) => inRange(i.from, lastLine)).sort((a, b) => a.from - b.from);
  let dateLine = 0;
  let zoneLine = 0;
  for (const item of byPosition) {
    const evidenceLine = decideDate(item, lines, trip, today).evidenceLine;
    if (evidenceLine !== null) dateLine = evidenceLine;
    if (zoneEvidence(item, lines) !== null) zoneLine = item.zoneLine;
  }
  // 後ろの見出しは、予定の根拠の行と置き換えずに両方足す（見出しに見えただけの行でも、本当の見出しが落ちない）
  let laterHeading = 0;
  for (let n = lastLine; n > dateLine && laterHeading === 0; n -= 1) {
    if (isDateHeading(lines[n - 1])) laterHeading = n;
  }
  const added = [...new Set([dateLine, laterHeading, zoneLine])].filter((n) => inRange(n, lastLine)).sort((a, b) => a - b);
  const addedLines = added.map((n) => lines[n - 1]);
  const next = [...addedLines, ...lines.slice(lastLine)];
  return { lines: next, text: next.join('\n'), addedLines, startLine: lastLine + 1 };
}

/** 送る行の先頭が、足した行のままなら その数。利用者が直していたら 0（足した行として扱わない） */
export function keptCarriedCount(addedLines: readonly string[], sentLines: readonly string[]): number {
  return addedLines.every((line, i) => sentLines[i] === line) ? addedLines.length : 0;
}

// ─── 確認の画面の状態 ────────────────────────────────────────────────────────────

export type ItineraryReview = {
  drafts: readonly ItineraryDraft[];
  zone: string;
  zoneSource: 'previous' | 'device' | 'user';
  /** 「この旅程の時刻帯」を利用者が選んだか、合っていると押した */
  zoneConfirmed: boolean;
  nextSeq: number;
  /** 読み取れずに捨てた数 */
  dropped: number;
};

/** 保存の前の検査。画面は `(draft, otherDrafts) => importDraftProblems({ draft, otherDrafts, tripId, events, tripRange, t })` を渡す */
export type DraftProblemsOf = (draft: ImportDraft, otherDrafts: readonly ImportDraft[]) => { errors: string[]; warnings: string[] };

export type ItineraryContext = {
  tripId: number;
  events: readonly TripEvent[];
  places: readonly Place[];
  trip: ItineraryTrip;
  /** `YYYY-MM-DD` */
  today: string;
  problemsOf: DraftProblemsOf;
};

export function openItineraryReview(args: { events: readonly TripEvent[]; tripId: number; deviceTz: string }): ItineraryReview {
  const zone = itineraryDefaultZone(args);
  return { drafts: [], zone: zone.tz, zoneSource: zone.source, zoneConfirmed: false, nextSeq: 1, dropped: 0 };
}

/** 予定の形にそろえる。検査に通らない下書きは比べない（null） */
function asEvent(draft: ItineraryDraft, tripId: number): TripEvent | null {
  // 比べるだけなので、文は使わない
  const v = validateEventInput(eventFormInput(draft.event, tripId), () => '');
  return v.ok ? { ...v.value, id: draft.key, createdAt: '', updatedAt: '', deletedAt: null } : null;
}

/**
 * 「同じ予定」の印を付け直す。比べる相手は、保存済みの予定と、先に読み取った文の下書き。
 * 新しく同じになった行だけ選びを外す（利用者が選び直した行は、そのまま）。同じでなくなったら印だけ消す
 */
function markDuplicates(drafts: readonly ItineraryDraft[], ctx: ItineraryContext): ItineraryDraft[] {
  const shaped = drafts.map((d) => ({ seq: d.itinerary.seq, key: d.key, event: asEvent(d, ctx.tripId) }));
  return drafts.map((d, i) => {
    const own = shaped[i].event;
    const earlier = shaped.filter((o) => o.key !== d.key && o.seq < d.itinerary.seq).flatMap((o) => (o.event ? [o.event] : []));
    const same = d.itinerary.carriedOnly || (own !== null && findDuplicate([...ctx.events, ...earlier], own) !== null);
    const marked = d.flags.includes('duplicate');
    if (same === marked) return d;
    return same
      ? { ...d, selected: false, flags: [...d.flags, 'duplicate'] }
      : { ...d, flags: d.flags.filter((f) => f !== 'duplicate') };
  });
}

/** 時刻つきで、根拠が無いまま「この旅程の時刻帯」に付いている行があるか */
const hasSharedTimed = (drafts: readonly ItineraryDraft[]): boolean =>
  drafts.some((d) => d.itinerary.zoneSource === 'shared' && !d.event.allDay);

/**
 * 1 回の読み取りの結果を足す（前の下書きは残す）。既定の選びは、同じ予定・日付なし・誤りのある行を外す。
 * 根拠の無い時刻つきの行が増えた時は、時刻帯をもう一度確かめる
 */
export function addItineraryRead(
  review: ItineraryReview,
  read: { textId: string; lines: readonly string[]; carried: number; items: readonly ItineraryItem[]; dropped: number },
  ctx: ItineraryContext,
): ItineraryReview {
  const made = itineraryDrafts({
    ...read, seq: review.nextSeq, tripId: ctx.tripId, trip: ctx.trip, today: ctx.today, zone: review.zone, places: ctx.places,
  });
  const all = [...review.drafts, ...made.drafts.map((d) => ({ ...d, selected: true }))];
  const fresh = new Set(made.drafts.map((d) => d.key));
  const drafts = markDuplicates(all, ctx).map((d) => (
    fresh.has(d.key) && d.selected && (d.event.date === '' || ctx.problemsOf(d, all).errors.length > 0) ? { ...d, selected: false } : d
  ));
  return {
    ...review,
    drafts,
    zoneConfirmed: review.zoneConfirmed && !hasSharedTimed(made.drafts),
    nextSeq: review.nextSeq + 1,
    dropped: review.dropped + read.dropped + made.dropped,
  };
}

/** 「この旅程の時刻帯」を選ぶ。根拠の無い行だけがまとめて変わる。使えない名前は何も変えない */
export function setItineraryZone(review: ItineraryReview, tz: string, ctx: ItineraryContext): ItineraryReview {
  if (!isValidTimeZone(tz)) return review;
  const drafts = review.drafts.map((d) => (d.itinerary.zoneSource === 'shared' ? { ...d, event: { ...d.event, tz } } : d));
  return { ...review, zone: tz, zoneSource: 'user', zoneConfirmed: true, drafts: markDuplicates(drafts, ctx) };
}

/** 「この時刻帯で合っています」 */
export function confirmItineraryZone(review: ItineraryReview): ItineraryReview {
  return { ...review, zoneConfirmed: true };
}

export type ItineraryPatch = Partial<Pick<EventDraft, 'title' | 'date' | 'time' | 'endTime' | 'allDay' | 'kind' | 'tz' | 'memo'>> & { place?: ImportPlace };

/** 行を直す。`patch` には利用者が変えた欄だけを入れる（直した欄の印は消える） */
export function editItineraryDraft(review: ItineraryReview, key: string, patch: ItineraryPatch, ctx: ItineraryContext): ItineraryReview {
  const drafts = review.drafts.map((d) => {
    if (d.key !== key) return d;
    const { place, ...fields } = patch;
    const event: EventDraft = { ...d.event, ...fields };
    // 時刻を入れたら終日ではない・時刻を消したら終日
    if (fields.time !== undefined && fields.allDay === undefined) event.allDay = fields.time.trim() === '';
    const gone = new Set<ImportFlag>();
    const checks = { ...d.itinerary.checks };
    if (fields.title !== undefined || place !== undefined) gone.add('titleFromPlace');
    if (fields.date !== undefined) {
      gone.add('dateMissing').add('yearEstimated');
      checks.date = false;
    }
    if (fields.time !== undefined || fields.allDay !== undefined) checks.time = false;
    if (fields.endTime !== undefined) gone.add('endCheck');
    if (fields.tz !== undefined) gone.add('timeZoneCandidate');
    if (!checks.date && !checks.time) gone.add('dateCheck');
    return {
      ...d,
      event,
      place: place ?? d.place,
      flags: d.flags.filter((f) => !gone.has(f)),
      itinerary: { ...d.itinerary, checks, zoneSource: fields.tz !== undefined ? 'edited' : d.itinerary.zoneSource },
    };
  });
  return { ...review, drafts: markDuplicates(drafts, ctx) };
}

export function selectItineraryDraft(review: ItineraryReview, key: string, selected: boolean): ItineraryReview {
  return { ...review, drafts: review.drafts.map((d) => (d.key === key ? { ...d, selected } : d)) };
}

export type ItineraryBlock = 'nothingSelected' | 'rowErrors' | 'linkConflict' | 'timeZoneUnconfirmed';

export type ItineraryAddState = {
  canAdd: boolean;
  blocks: ItineraryBlock[];
  selectedCount: number;
  /** 時刻帯の確かめを出すか */
  needsZoneCheck: boolean;
  /** 全部の行の誤りと警告（`problemsOf` の文） */
  problems: Readonly<Record<string, { errors: string[]; warnings: string[] }>>;
  /** 選んだ行のうち、誤りがある行 */
  errorKeys: string[];
  /** 同じ今ある場所へ、違うリンクを足そうとしている行（保存すると全体が失敗する） */
  linkConflictKeys: string[];
};

/** 「選んだ n 件を追加」を押せるかと、その理由 */
export function itineraryAddState(review: ItineraryReview, ctx: ItineraryContext): ItineraryAddState {
  const selected = review.drafts.filter((d) => d.selected);
  const problems = Object.fromEntries(review.drafts.map((d) => [d.key, ctx.problemsOf(d, review.drafts)]));
  const errorKeys = selected.filter((d) => problems[d.key].errors.length > 0).map((d) => d.key);

  const links = new Map<string, Map<string, string[]>>();
  for (const { key, place } of selected) {
    if (place.mode !== 'existing' || place.addMapUrl === null) continue;
    const byUrl = links.get(place.placeId) ?? new Map<string, string[]>();
    byUrl.set(place.addMapUrl, [...(byUrl.get(place.addMapUrl) ?? []), key]);
    links.set(place.placeId, byUrl);
  }
  const linkConflictKeys = [...links.values()].filter((byUrl) => byUrl.size > 1).flatMap((byUrl) => [...byUrl.values()].flat());

  const needsZoneCheck = !review.zoneConfirmed && hasSharedTimed(review.drafts);
  const blocks: ItineraryBlock[] = [];
  if (selected.length === 0) blocks.push('nothingSelected');
  if (errorKeys.length > 0) blocks.push('rowErrors');
  if (linkConflictKeys.length > 0) blocks.push('linkConflict');
  if (needsZoneCheck) blocks.push('timeZoneUnconfirmed');
  return { canAdd: blocks.length === 0, blocks, selectedCount: selected.length, needsZoneCheck, problems, errorKeys, linkConflictKeys };
}
