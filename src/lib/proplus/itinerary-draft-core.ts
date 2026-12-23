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
import { fold, readLine, type DateCandidate, type LineRead, type MonthDay } from './itinerary-line-core';
import { zoneTextSupports } from './itinerary-zone-core';
import { findMapLinks } from './map-link-core';
import { PLACE_NAME_MAX, type Place } from './places-core';
import { isLive } from './proplus-v2-core';
import { EVENT_KINDS, findDuplicate, isValidTimeZone, localToDate, parseLocal, validateEventInput, type EventKind, type TripEvent } from './trip-events-core';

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

// ─── 日付の決め ──────────────────────────────────────────────────────────────────

export type ItineraryTrip = { startDate: string | null; endDate: string | null };

const DAY_MS = 86_400_000;
/** 旅行の開始より、この日数まで前の年つきの日付は、前の日の出発などかもしれない */
const BEFORE_TRIP_DAYS = 7;
/** 旅行の終わりから、この日数より後の年つきの日付は、予定の日付とみなさない（旅券の期限など） */
const AFTER_TRIP_DAYS = 31;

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
const yearOfMs = (ms: number): number => new Date(ms).getUTCFullYear();
const monthDayOf = (ms: number): MonthDay => ({ m: new Date(ms).getUTCMonth() + 1, d: new Date(ms).getUTCDate() });

const inRange = (n: number, max: number): boolean => n >= 1 && n <= max;
const rangeOf = (from: number, to: number, max: number): { from: number; to: number } | null =>
  (inRange(from, max) && inRange(to, max) && from <= to ? { from, to } : null);
const lineNumbers = (range: { from: number; to: number } | null): number[] =>
  (range ? Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from + i) : []);

/** 1 行は 1 回だけ読む */
type LineReader = { count: number; read: (n: number) => LineRead };
function lineReader(lines: readonly string[]): LineReader {
  const cache: LineRead[] = [];
  return { count: lines.length, read: (n) => (cache[n - 1] ??= readLine(lines[n - 1])) };
}

/** 根拠の行の候補。`date_line` を返した時はその行だけ（予定より下の行は使わない）。返さない時は、予定の行そのもの */
function dateCandidates(item: ItineraryItem, count: number): number[] {
  const range = rangeOf(item.from, item.to, count);
  if (item.dateLine !== 0) return inRange(item.dateLine, count) && (range === null || item.dateLine <= range.to) ? [item.dateLine] : [];
  return lineNumbers(range);
}

/** `check`：元の文と照らして確かめられなかった（値があっても選ばない） */
type DateVerdict = { date: string; check: boolean; missing: boolean; estimated: boolean; evidenceLine: number | null };

const NO_DATE: DateVerdict = { date: '', check: false, missing: true, estimated: false, evidenceLine: null };
const BAD_DATE: DateVerdict = { date: '', check: true, missing: false, estimated: false, evidenceLine: null };

function judgeDate(item: ItineraryItem, text: LineReader, trip: ItineraryTrip, today: string, time: { nextDay: boolean; given: boolean; wraps: boolean }): DateVerdict {
  const claimsDay = item.month > 0 && item.day > 0;
  if (!claimsDay && item.dayNumber === 0) return NO_DATE;

  const start = parseDay(trip.startDate);
  const end = parseDay(trip.endDate);
  const period = start !== null && end !== null && start <= end;
  const inTrip = (ms: number | null): boolean => ms !== null && period && ms >= start! && ms <= end!;
  const base = start ?? parseDay(today);
  const baseYear = base === null ? 0 : yearOfMs(base);
  const tripYears = period ? Array.from({ length: yearOfMs(end!) - baseYear + 1 }, (_, i) => baseYear + i) : [];
  const nthMs = (n: number): number | null => (start === null ? null : start + (n - 1) * DAY_MS);

  const range = rangeOf(item.from, item.to, text.count);
  const own = lineNumbers(range);
  const candidates = dateCandidates(item, text.count);
  const nextDayWord = [...own, ...candidates].some((n) => text.read(n).nextDayWord);

  const findDay = (m: number, d: number) => {
    let dayOnly: { n: number; cand: DateCandidate } | null = null;
    for (const n of candidates) {
      for (const cand of text.read(n).dates) {
        if (cand.readings.some((r) => r.m === m && r.d === d)) return { n, cand, dayOnly: false };
        if (dayOnly === null && cand.readings.some((r) => r.m === 0 && r.d === d)) dayOnly = { n, cand };
      }
    }
    return dayOnly === null ? null : { ...dayOnly, dayOnly: true };
  };

  let hit = claimsDay ? findDay(item.month, item.day) : null;
  let shift = 0;
  if (claimsDay && hit === null && nextDayWord) {
    // 到着だけが「翌日」の行：見出しの日の次の日を認める
    const claimed = dayMs(item.year || baseYear, item.month, item.day);
    if (claimed !== null) {
      const before = monthDayOf(claimed - DAY_MS);
      hit = findDay(before.m, before.d);
      if (hit) shift = 1;
    }
  }

  let ms: number;
  let check = false;
  let estimated = false;
  let evidenceLine: number;

  if (hit) {
    evidenceLine = hit.n;
    const line = text.read(hit.n);
    // 元号は、根拠の行か、日付の書いてある予定の行にある時（「昭和30年創業」は日付ではない）
    if (line.era || own.some((n) => text.read(n).era && text.read(n).dates.length > 0)) return BAD_DATE;
    const written = monthDayOf((dayMs(2000, item.month, item.day) ?? Date.UTC(2000, item.month - 1, item.day)) - shift * DAY_MS);
    const sameDay = (c: DateCandidate) => c.readings.some((r) => r.d === written.d && (r.m === written.m || r.m === 0));
    // 年は、同じ月日の書き方の中にある物だけ（ほかの日付の年は使わない）
    const years = new Set([hit.cand, ...own.flatMap((n) => text.read(n).dates.filter(sameDay))].map((c) => c.year).filter((y) => y !== 0));
    if (years.size > 1) return BAD_DATE;
    const writtenYear = [...years][0] ?? 0;

    if (writtenYear !== 0) {
      if (item.year !== 0 && item.year !== writtenYear + (shift && written.m === 12 && item.month === 1 ? 1 : 0)) return BAD_DATE;
      const v = dayMs(writtenYear, written.m, written.d);
      if (v === null || base === null || Math.abs(v - base) > 366 * DAY_MS) return BAD_DATE;
      ms = v + shift * DAY_MS;
    } else {
      if (base === null) return BAD_DATE;
      const within = tripYears.map((y) => dayMs(y, item.month, item.day)).filter(inTrip) as number[];
      if (within.length > 0) {
        ms = within[0];
        // 期間が 1 年を超えて候補が 2 つある時は、推定と知らせる
        estimated = within.length > 1;
      } else {
        // 近い順（同じ遠さなら後の年）
        const near = [baseYear + 1, baseYear, baseYear - 1].map((y) => dayMs(y, item.month, item.day))
          .filter((v): v is number => v !== null)
          .sort((a, b) => Math.abs(a - base) - Math.abs(b - base));
        if (near.length === 0) return BAD_DATE;
        ms = near[0];
        estimated = true;
      }
      if (item.year !== 0) {
        // 旅行の題・月の見出しに書いてある年は使う。ほかの所にだけある年は、使うが確かめてもらう。文に無い年は使わない
        const all = Array.from({ length: text.count }, (_, i) => text.read(i + 1));
        const titled = all.some((r) => (r.monthHeading?.atStart && r.monthHeading.year === item.year)
          || r.dates.some((c) => c.atStart && c.year === item.year));
        const somewhere = titled || all.some((r) => r.dates.some((c) => c.year === item.year));
        // AI の年が推定と同じなら、題に書いてある時だけ「推定」を外す
        if (somewhere && (titled || item.year !== yearOfMs(ms))) {
          const v = dayMs(item.year, item.month, item.day);
          if (v === null || Math.abs(v - base) > 366 * DAY_MS) return BAD_DATE;
          // 期間の無い旅行では、作成日や旅券の期限の年かもしれないので、推定と違う年は確かめてもらう
          check = !titled || (!period && item.year !== yearOfMs(ms));
          ms = v;
          estimated = false;
        }
      }
    }
    const writtenMs = ms - shift * DAY_MS;
    const weekday = new Date(writtenMs).getUTCDay();
    if (line.weekday !== null && line.weekday !== weekday) check = true;

    // 期間の外で、別の年なら期間に入る／月と日を入れ替えると期間に入る時は、直さずに確かめてもらう
    if (period && !inTrip(ms)) {
      if (tripYears.some((y) => inTrip(dayMs(y, item.month, item.day)))) check = true;
      // 年が文に書いてある時は、その年で入れ替えて見る
      const swapYears = writtenYear === 0 ? tripYears : [writtenYear];
      if (item.month !== item.day && swapYears.some((y) => inTrip(dayMs(y, item.day, item.month)))) {
        check = true;
        estimated = false;
      }
    }
    // `/`・`.` の 2 つの数は、もう一方の読み方も旅行に入り得る時は確かめてもらう
    const other = hit.cand.readings.find((r) => r.m !== written.m || r.d !== written.d);
    if (hit.cand.readings.length === 2 && other) {
      // 終了日の無い旅行では、曜日で決まらなければ確かめてもらう
      const during = (v: number | null) => v !== null && start !== null && end !== null && v >= start && v <= end;
      const y = yearOfMs(writtenMs);
      const otherMs = dayMs(y, other.m, other.d);
      const byTrip = during(writtenMs) && !during(otherMs) && !during(dayMs(y + 1, other.m, other.d));
      const byWeekday = line.weekday === weekday && (otherMs === null || new Date(otherMs).getUTCDay() !== weekday);
      if (!byTrip && !byWeekday) check = true;
    }
    if (hit.dayOnly) {
      // 月が書いていない日は、曜日か、見出しの並びの月が合う時だけ
      const sameMonth = (r: LineRead) => r.monthHeading?.month === written.m || r.dates.some((c) => c.readings.length === 1 && c.readings[0].m === written.m);
      const monthKnown = line.weekday === weekday || Array.from({ length: text.count }, (_, i) => text.read(i + 1)).some(sameMonth);
      if (!monthKnown) check = true;
      if (hit.cand.alsoNth && start !== null && nthMs(written.d) !== writtenMs) check = true;
    }
    // 翌日の到着は翌日の日付、そうでない開始は見出しの日付
    if (shift === 1 ? time.given && !time.nextDay : time.nextDay) check = true;
  } else {
    const n = item.dayNumber;
    const found = n > 0 && n <= 366
      ? candidates.find((c) => text.read(c).nth.some((x) => x.n === n) || text.read(c).dates.some((d) => d.alsoNth && d.readings[0].d === n))
      : undefined;
    if (found === undefined) return BAD_DATE;
    evidenceLine = found;
    const v = nthMs(n);
    if (v === null) return { ...NO_DATE, evidenceLine };
    ms = v;
    const line = text.read(found);
    const md = monthDayOf(ms);
    // 同じ行の日付と食い違う・「Dia 6」が暦の 6 日としても旅行に入る時は、確かめてもらう
    if (line.dates.some((c) => !c.alsoNth && !c.readings.some((r) => r.d === md.d && (r.m === md.m || r.m === 0)))) check = true;
    if (!line.nth.some((x) => x.n === n) && md.d !== n
      && (!period || Array.from({ length: 12 }, (_, i) => i + 1).some((m) => tripYears.some((y) => inTrip(dayMs(y, m, n)))))) check = true;
    if (line.weekday !== null && line.weekday !== new Date(ms).getUTCDay()) check = true;
    if (time.nextDay) check = true;
  }

  // 同じ行の前に遅い時刻がある：日付をまたいだかもしれない
  if (shift === 0 && time.wraps) check = true;

  // 根拠の行の後ろと予定の行に、別の日付・n 日目・読めない日付があれば、確かめた事にしない
  const agreeing = [monthDayOf(ms), monthDayOf(ms - shift * DAY_MS)];
  const later = lineNumbers(range && range.to > evidenceLine ? { from: evidenceLine + 1, to: range.to } : null);
  for (const n of new Set([...own, ...later])) {
    if (n === evidenceLine) continue;
    const line = text.read(n);
    if (line.unknown) check = true;
    // 曜日だけが違う行（`Wed 10:00 …`）も、別の日かもしれない
    if (line.weekday !== null && line.weekday !== new Date(ms - shift * DAY_MS).getUTCDay() && line.weekday !== new Date(ms).getUTCDay()) check = true;
    if (line.nth.some((x) => nthMs(x.n) !== ms)) check = true;
    for (const c of line.dates) {
      if (c.readings.some((r) => agreeing.some((a) => r.d === a.d && (r.m === a.m || r.m === 0)))) continue;
      // 行の途中の、年つきで、旅行の開始の 7 日より前か、終わりから 31 日より後の日付（予約日・期限など）は、この予定の日付とみなさない
      // 前の日の出発・帰りの便の日付は、見逃さない
      const away = (v: number | null) => v !== null
        && (v < start! - BEFORE_TRIP_DAYS * DAY_MS || v > end! + AFTER_TRIP_DAYS * DAY_MS);
      if (!c.atStart && c.year !== 0 && period && c.readings.every((r) => away(dayMs(c.year, r.m, r.d)))) continue;
      check = true;
    }
  }
  return { date: isoDay(ms), check, missing: false, estimated, evidenceLine };
}

// ─── 時刻の決め ──────────────────────────────────────────────────────────────────

function clockOf(s: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(fold(s).trim());
  return m && Number(m[1]) <= 23 && Number(m[2]) <= 59 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

type TimeVerdict = { allDay: boolean; time: string; endTime: string; timeCheck: boolean; endCheck: boolean; nextDay: boolean; wraps: boolean };

/** AI の時刻を、予定の行に書いてある時刻と照らす */
function judgeTime(item: ItineraryItem, reads: readonly LineRead[]): TimeVerdict {
  const written = reads.flatMap((r) => r.times);
  const out: TimeVerdict = { allDay: false, time: '', endTime: '', timeCheck: false, endCheck: false, nextDay: false, wraps: false };
  if (item.start === '') {
    // 文に時刻が書いてあるのに終日
    return { ...out, allDay: true, timeCheck: written.some((t) => t.strong), endCheck: item.end !== '' };
  }
  const time = clockOf(item.start);
  if (time === null) return { ...out, timeCheck: true };
  out.time = time;
  const same = written.filter((t) => t.value === time);
  out.timeCheck = same.every((t) => t.rangeEnd || t.doubt);
  out.nextDay = same.length > 0 && same.every((t) => t.nextDay);
  out.wraps = same.length > 0 && same.every((t) => t.wraps && !t.nextDay);
  if (item.end === '') return out;

  const end = clockOf(item.end);
  // 使えない終わりと、始まりより前の終わりは、空にする
  if (end === null || end < time) return { ...out, endCheck: true };
  const ends = written.filter((t) => t.value === end);
  // 翌日の終わりは、同じ日の時刻にしない
  if (reads.some((r) => r.nextDayWord) || (ends.length > 0 && ends.every((t) => t.nextDay))) return { ...out, endCheck: true };
  // 矢印・着がある移動の終わりは、別の時刻帯の時刻かもしれない
  return { ...out, endTime: end, endCheck: ends.length === 0 || reads.some((r) => r.travel) };
}

/** 夏時間の切り替えで、その日に無い時刻 */
function missingClockTime(date: string, time: string, tz: string): boolean {
  if (date === '' || time === '') return false;
  const d = localToDate(`${date}T${time}`, tz);
  if (d === null) return false;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
  const of = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return `${String(of('hour')).padStart(2, '0')}:${String(of('minute')).padStart(2, '0')}` !== time;
}

// ─── 時刻帯の決め ────────────────────────────────────────────────────────────────

/** IANA の名前の形（`+07:00` などのずれの表記は断る）で、使える物。大小文字だけが違えば直す（別名には置き換えない） */
function ianaZone(zone: string): string | null {
  if (!/^(?:[a-z]+(?:\/[a-z0-9_+\-]+)+|utc)$/i.test(zone) || !isValidTimeZone(zone)) return null;
  const resolved = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  return resolved.toLowerCase() === zone.toLowerCase() ? resolved : zone;
}

/** 根拠の語が `zone_line` の行に本当に書いてあり、時刻帯の名前と食い違わない時だけ。`unsure` は語を照らせなかった */
function zoneEvidence(item: ItineraryItem, lines: readonly string[], date: string): { tz: string; unsure: boolean } | null {
  if (!inRange(item.zoneLine, lines.length) || item.zoneText === '') return null;
  const zone = ianaZone(item.zone);
  const support = zone === null ? false : zoneTextSupports(item.zoneText, zone, date);
  if (zone === null || support === false || !fold(lines[item.zoneLine - 1]).includes(fold(item.zoneText).trim())) return null;
  return { tz: zone, unsure: support === 'unsure' };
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
  /** 根拠の語を時刻帯の名前と照らせなかった（時刻帯の確かめを省かない） */
  zoneUnsure: boolean;
  /** 根拠の行にあった地図のリンク（1 つでも、2 つ以上でも）。2 つ以上の時は付けずに、画面で選ぶ */
  links: readonly string[];
  /** 開始の時刻が元の文と合わない（`ImportFlag` に無いので、ここに持つ。表示は `itineraryMarks`） */
  timeCheck: boolean;
  /** その日のその時刻帯に無い時刻（日付・時刻・時刻帯が変わるたびに見直す） */
  clockCheck: boolean;
  /** 最初に貼った文の番号（続きの文を読んでも同じ）と、その文での予定の行番号（日付の根拠の行は除く） */
  rootTextId: string;
  originLines: readonly number[];
  /** 読み取った時の開始（終日は空）。同じ行の同じ予定を見分ける */
  readStart: string;
  /** 読み取った時の題（直しても変えない。同じ行の別の予定と組を取り違えない） */
  readTitle: string;
  /** 利用者が直した */
  edited: boolean;
  /** 題・日付・時刻を直した（直した行は、元の行が同じでも後から「同じ予定」にしない。直した行と同じ元の行の、後の行は同じ予定のまま） */
  keyEdited: boolean;
};

/** `ImportDraft` でもあるので、そのまま `buildImportOp`・`importDraftProblems` に渡せる */
export type ItineraryDraft = ImportDraft & { event: EventDraft; itinerary: ItineraryMeta };

export type ItineraryMark = ImportFlag | 'timeCheck';

/** 行に出す印の全部 */
export function itineraryMarks(draft: ItineraryDraft): ItineraryMark[] {
  return draft.itinerary.timeCheck || draft.itinerary.clockCheck ? [...draft.flags, 'timeCheck'] : [...draft.flags];
}

/** 元の文と照らして確かめられなかった印。付いた行は、利用者が選ぶまで追加しない */
const UNVERIFIED: ReadonlySet<ItineraryMark> = new Set(['dateCheck', 'timeCheck', 'endCheck', 'sourceUnverified']);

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

/** 読み取った文が「続きの文」の時の、最初の文との対応（`keptContinuation` の返り値） */
export type ItineraryOrigin = {
  rootTextId: string;
  lineNumbers: readonly number[];
  /** 先頭のこの行数までに、読めない見出しかもしれない行がある。根拠がこの中の予定は日付を確かめてもらう */
  carriedDoubt?: number;
};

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
  origin: ItineraryOrigin | null;
  tripId: number;
  trip: ItineraryTrip;
  today: string;
  zone: string;
  places: readonly Place[];
}): { drafts: ItineraryDraft[]; dropped: number } {
  const { items, lines, textId, seq, origin, tripId, trip, today, places } = args;
  const text = lineReader(lines);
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

    const own = range ? lineNumbers(range) : dateCandidates(item, lines.length);
    const time = judgeTime(item, own.map(text.read));
    const date = judgeDate(item, text, trip, today, { nextDay: time.nextDay, given: time.time !== '', wraps: time.wraps });
    if (date.missing) flags.add('dateMissing');
    if (date.check || (date.evidenceLine !== null && date.evidenceLine <= (origin?.carriedDoubt ?? 0))) flags.add('dateCheck');
    if (date.estimated) flags.add('yearEstimated');
    if (time.endCheck) flags.add('endCheck');

    const evidence = zoneEvidence(item, lines, date.date || trip.startDate || today);
    if (evidence !== null) flags.add('timeZoneCandidate');
    const tz = evidence?.tz ?? args.zone;

    drafts.push({
      key: `it${seq}-${index}`,
      selected: false,
      place: placeOf({ name, link, places, tripId }),
      event: {
        title, kind: item.kind, allDay: time.allDay, date: date.date, time: time.time, endTime: time.endTime, tz, placeId: null,
        memo: memoOf(item, lines),
        // 終了日と終了のタイムゾーンは AI の答えに無いので、推測で埋めない（確認の画面で手で入れる）
        endDate: '', endsTz: '',
      },
      flags: [...flags],
      lines: range ? { textId, from: range.from, to: range.to, dateLine: date.evidenceLine } : null,
      itinerary: {
        textId, seq, links,
        zoneSource: evidence !== null ? 'evidence' : 'shared',
        zoneUnsure: evidence?.unsure ?? false,
        timeCheck: time.timeCheck,
        clockCheck: missingClockTime(date.date, time.time, tz),
        rootTextId: origin?.rootTextId ?? textId,
        originLines: lineNumbers(range)
          .filter((n) => n !== item.dateLine && n !== date.evidenceLine || range!.from === range!.to)
          .map((n) => origin?.lineNumbers[n - 1] ?? n),
        readStart: time.time,
        readTitle: title,
        edited: false,
        keyEdited: false,
      },
    });
  });
  return { drafts, dropped };
}

// ─── 続きの文 ────────────────────────────────────────────────────────────────────

export type ItineraryContinuation =
  /** 全部読めた */
  | { kind: 'none' }
  /** 全部は読めていないが、続きの文を作れない（「全部は読めていません」を出す） */
  | { kind: 'unavailable' }
  /**
   * `addedLines` は先頭に足した行（`lines` の先頭と同じ物）。`startLine` は元の文の何行目からの続きか。
   * `skippedLine` は、次の行から始めた時だけ付く、飛ばした予定の行（今の文の行番号。画面はその行の文を見せる）
   */
  | { kind: 'continue'; lines: string[]; text: string; addedLines: string[]; startLine: number; skippedLine?: number; origin: ItineraryOrigin };

const HEADING_MAX = 40;

/**
 * 「続きの文」。始まりは、配列で最後に受け取った予定（行番号のある物）の行の頭（同じ行の 2 件目を落とさない。重なりは「同じ予定」で外れる）。
 * 行の頭からでは前へ進めず、その行の時刻の数だけ予定を受け取っている時は、次の行から。`lastLine` より後ろへは進めない。元の文で必ず前へ進めない時は作らない。
 * 先頭に足すのは、最後に受け取った予定の日付の根拠の行・それより後ろの日付の行・時刻帯の根拠の行。
 */
export function itineraryContinuation(args: {
  lines: readonly string[];
  items: readonly ItineraryItem[];
  more: boolean;
  lastLine: number | null;
  /** 今の文の先頭に足してあった行の数 */
  carried: number;
  /** 今の文と最初の文の対応。最初の文なら null と `textId` */
  textId: string;
  origin: ItineraryOrigin | null;
  trip: ItineraryTrip;
  today: string;
}): ItineraryContinuation {
  const { lines, items, more, lastLine, carried, textId, origin, trip, today } = args;
  if (!more) return { kind: 'none' };
  const numbered = items.filter((i) => rangeOf(i.from, i.to, lines.length) !== null);
  const final = numbered[numbered.length - 1];
  if (lastLine === null || final === undefined) return { kind: 'unavailable' };
  const read = Math.min(lastLine, final.to);
  const text = lineReader(lines);
  const received = numbered.filter((i) => i.to <= read).sort((a, b) => a.from - b.from);
  /** `start` 行目からの続き。元の文より短くできず、前へ進めない時は null */
  const planFrom = (start: number) => {
    // 足してあった行の次の行より後ろから始められなければ、同じ文の繰り返しになる
    if (start <= carried + 1 || start > lines.length) return null;
    const isDated = (n: number) => text.read(n).dates.some((c) => c.atStart) || text.read(n).nth.some((x) => x.atStart);
    let dated: ItineraryItem | null = null;
    // 読み終えた行より後ろまで範囲がある予定も数える（その予定の見出しを落とさない）
    for (const item of [...numbered].sort((a, b) => a.from - b.from)) if (item.from <= start && inRange(item.dateLine, item.to)) dated = item;

    const headings: number[] = [];
    if (dated) {
      if (dated.dateLine < start) headings.push(dated.dateLine);
      // 根拠の予定の始まりより後ろの日付の行と、日付だけの行を足す（元の文と同じように食い違いが分かるようにする。
      // 範囲の中でも足すのは、AI が次の見出しまで範囲に入れたのかもしれないため）
      // 読めない日付の行（最終日など）も足す（落とすと、後ろの予定が前の日のまま印なしで通る）
      for (let n = dated.dateLine + 1; n < start; n += 1) {
        if (text.read(n).unknown || (isDated(n) && (n >= dated.from || text.read(n).bare))) headings.push(n);
      }
    } else {
      // 一番近い短い見出し。それより後ろの日付で始まる長い行（メモ）も足す
      for (let n = start - 1; n >= 1; n -= 1) {
        if (!isDated(n)) continue;
        headings.push(n);
        if (lines[n - 1].trim().length <= HEADING_MAX) break;
      }
    }
    // 予定の無い短い行は、読めない見出しかもしれない
    const doubtful: number[] = [];
    // 予定の範囲は次の見出しまではみ出すことがあるので、範囲の終わりの行（始まりの行は除く）から調べる
    for (let n = dated ? Math.max(dated.from + 1, dated.to) : (headings[headings.length - 1] ?? 0) + 1; n < start; n += 1) {
      const line = text.read(n);
      const short = lines[n - 1].trim().length <= HEADING_MAX && /\p{L}/u.test(lines[n - 1]);
      // 予定の始まりの行は候補にしない。ただし日付のある行は、AI が見出しまで範囲に入れたのかもしれないので候補にする
      const eventStart = line.dates.length === 0 && line.nth.length === 0 && numbered.some((i) => i.from === n);
      if (short && !headings.includes(n) && line.times.length === 0 && !eventStart) doubtful.push(n);
    }
    // 日付で始まるメモを足すと、AI が見出しと取り違えても元の文と照らして分からない
    const memoHeading = headings.some((n) => n !== dated?.dateLine && !text.read(n).bare && !text.read(n).unknown);
    let zoneLine = 0;
    for (const item of received) {
      if (zoneEvidence(item, lines, trip.startDate || today) !== null && item.zoneLine < start) zoneLine = item.zoneLine;
    }
    const added = [...new Set([...headings, ...doubtful, zoneLine])].filter((n) => n > 0 && n < start).sort((a, b) => a - b);
    const numbers = [...added, ...lineNumbers({ from: start, to: lines.length })];
    // 足した行を含めて元の文と同じ長さになるなら、もう一度送っても進まない
    // 足す見出しが最後の予定の根拠でない時（その予定に根拠が無い等）は、間の見出しが落ちたかもしれないので、足した行を根拠に読んだ予定は確かめてもらう
    return numbers.length >= lines.length ? null : { start, dated, added, numbers, doubt: doubtful.length > 0 || memoHeading || dated !== final };
  };
  // 予定の行の頭から。進めない時は次の行から（その行の時刻より受け取った予定が少ないと、別の予定を黙って落とすので作らない）
  // 飛ばすのは、最後の予定の始まりの行（足した行がそこまである時は、その次の行まで）。調べるのはその行だけ（後ろは送り直す）
  const skipTo = Math.max(final.from, carried + 1);
  const times = lineNumbers({ from: final.from, to: skipTo }).reduce((n, i) => n + text.read(i).times.filter((t) => t.strong).length, 0);
  // 読み終えた行が予定の始まりより前という答えは信じない（間の行を黙って飛ばさない）
  const allRead = read >= final.from && times <= Math.max(1, numbered.filter((i) => i.from >= final.from && i.from <= skipTo).length);
  // 次の行は、最後の予定の始まりの行（足した行がそこまである時は、その次）のすぐ後ろ。読んだ行の後ろまで飛ばすと、範囲に入った次の日の見出しが落ちる
  const same = planFrom(Math.min(final.from, read + 1));
  const plan = same ?? (allRead ? planFrom(skipTo + 1) : null);
  if (plan === null) return { kind: 'unavailable' };
  const { start, dated, added, numbers } = plan;
  const next = numbers.map((n) => lines[n - 1]);
  // 前の続きの文の疑いは、足した行を根拠に読んだ間は持ち越す
  const inherited = dated !== null && dated.dateLine <= (origin?.carriedDoubt ?? 0);
  return {
    kind: 'continue',
    lines: next,
    text: next.join('\n'),
    addedLines: added.map((n) => lines[n - 1]),
    startLine: start,
    ...(same ? {} : { skippedLine: start - 1 }),
    origin: {
      rootTextId: origin?.rootTextId ?? textId,
      lineNumbers: numbers.map((n) => origin?.lineNumbers[n - 1] ?? n),
      ...(plan.doubt || inherited ? { carriedDoubt: added.length } : {}),
    },
  };
}

/** 送る行が続きの文のままなら、最初の文との対応を使う。利用者が直していたら対応は捨てる（`addItineraryRead` に渡す） */
export function keptContinuation(continuation: ItineraryContinuation, sentLines: readonly string[]): ItineraryOrigin | null {
  if (continuation.kind !== 'continue') return null;
  const same = continuation.lines.length === sentLines.length && continuation.lines.every((line, i) => sentLines[i] === line);
  return same ? continuation.origin : null;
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
 * 元の文の同じ行を読み直した下書き（後から読んだ側）のキー。AI が行の範囲を毎回同じに返すとは限らないので、行が重なり開始が同じなら候補にする
 * （終日どうしは重なりだけでは決められないので、始まりの行が同じ時だけ）。同じ行・同じ開始に別の予定があり得るので、1 回の読み取りの中では
 * 先の予定 1 件につき 1 件だけを組にする（題が同じ物が先、次に片方の題がもう片方を含む物。AI は読み直すと語を足し引きする）。
 * 組から余った下書きを別の予定とみなすのは、候補の先の予定がどれも題で組になった時だけ（題で決まらなければ、余りも同じ予定にして二重に選ばない）
 */
function repeatedKeys(drafts: readonly ItineraryDraft[]): Set<string> {
  type Source = { title: string; rootTextId: string; readStart: string; head: number | undefined; lines: Set<number> };
  const known: Source[] = [];
  const repeated = new Set<string>();
  const overlaps = (s: Source, d: ItineraryMeta) => s.rootTextId === d.rootTextId && s.readStart === d.readStart
    && (d.readStart === '' ? d.originLines[0] !== undefined && s.head === d.originLines[0] : d.originLines.some((n) => s.lines.has(n)));
  for (const seq of [...new Set(drafts.map((d) => d.itinerary.seq))].sort((a, b) => a - b)) {
    const batch = drafts.filter((d) => d.itinerary.seq === seq);
    const taken = new Map<Source, ItineraryDraft>();
    const paired = new Set<ItineraryDraft>();
    const near = (a: string, b: string) => a === b || (a !== '' && b !== '' && (a.includes(b) || b.includes(a)));
    for (const fits of [(a: string, b: string) => a === b, near, () => true]) {
      const fixed = new Set(taken.keys());
      // 組の数が最も多くなるように、先に取った組は別の相手へ移せる（題で決めた組は動かさない）
      const take = (d: ItineraryDraft, seen: Set<Source>): boolean => known.some((s) => {
        if (fixed.has(s) || seen.has(s) || !overlaps(s, d.itinerary) || !fits(s.title, d.itinerary.readTitle)) return false;
        seen.add(s);
        const holder = taken.get(s);
        if (holder && !take(holder, seen)) return false;
        taken.set(s, d);
        return true;
      });
      for (const d of batch) if (!paired.has(d) && take(d, new Set())) paired.add(d);
    }
    for (const [s, d] of taken) {
      for (const n of d.itinerary.originLines) s.lines.add(n);
      if (!d.itinerary.keyEdited) repeated.add(d.key);
    }
    const added: Source[] = [];
    for (const d of batch) {
      if (paired.has(d)) continue;
      const { readTitle, rootTextId, readStart, originLines } = d.itinerary;
      // どの下書きがその予定か、題で分からない相手がある
      // 組の題が完全には同じでなく、相手の題が組の題を含むなら、相手はまとめた予定で、余りがその中の 1 件かもしれない
      const unsure = [...taken].some(([s, holder]) => overlaps(s, d.itinerary) && (!near(s.title, holder.itinerary.readTitle)
        || (s.title !== holder.itinerary.readTitle && s.title.includes(holder.itinerary.readTitle))));
      if (!unsure) added.push({ title: readTitle, rootTextId, readStart, head: originLines[0], lines: new Set(originLines) });
      else if (!d.itinerary.keyEdited) repeated.add(d.key);
    }
    known.push(...added);
  }
  return repeated;
}

/**
 * 「同じ予定」の印を付け直す。比べる相手は、保存済みの予定と、先に読み取った文の下書き（題と時刻。または、最初の文の同じ行と同じ開始）。
 * 新しく同じになった行だけ選びを外す（利用者が選び直した行は、そのまま）。同じでなくなったら印だけ消す
 */
function markDuplicates(drafts: readonly ItineraryDraft[], ctx: ItineraryContext): ItineraryDraft[] {
  const shaped = drafts.map((d) => ({ seq: d.itinerary.seq, key: d.key, event: asEvent(d, ctx.tripId) }));
  const repeated = repeatedKeys(drafts);
  return drafts.map((d, i) => {
    const own = shaped[i].event;
    const earlier = shaped.filter((o) => o.key !== d.key && o.seq < d.itinerary.seq).flatMap((o) => (o.event ? [o.event] : []));
    const same = repeated.has(d.key) || (own !== null && findDuplicate([...ctx.events, ...earlier], own) !== null);
    const marked = d.flags.includes('duplicate');
    if (same === marked) return d;
    return same
      ? { ...d, selected: false, flags: [...d.flags, 'duplicate'] }
      : { ...d, flags: d.flags.filter((f) => f !== 'duplicate') };
  });
}

/** 時刻つきで、根拠が無いか照らせないままの行があるか */
const hasSharedTimed = (drafts: readonly ItineraryDraft[]): boolean =>
  drafts.some((d) => (d.itinerary.zoneSource === 'shared' || (d.itinerary.zoneSource === 'evidence' && d.itinerary.zoneUnsure)) && !d.event.allDay);

/**
 * 1 回の読み取りの結果を足す（前の下書きは残す）。既定の選びは、同じ予定・日付なし・確かめられない印・誤りのある行を外す。
 * 根拠の無い時刻つきの行が増えた時は、時刻帯をもう一度確かめる
 */
export function addItineraryRead(
  review: ItineraryReview,
  read: { textId: string; lines: readonly string[]; origin: ItineraryOrigin | null; items: readonly ItineraryItem[]; dropped: number },
  ctx: ItineraryContext,
): ItineraryReview {
  const made = itineraryDrafts({
    ...read, seq: review.nextSeq, tripId: ctx.tripId, trip: ctx.trip, today: ctx.today, zone: review.zone, places: ctx.places,
  });
  const all = [...review.drafts, ...made.drafts.map((d) => ({ ...d, selected: true }))];
  const fresh = new Set(made.drafts.map((d) => d.key));
  const drafts = markDuplicates(all, ctx).map((d) => (
    fresh.has(d.key) && d.selected
      && (d.event.date === '' || itineraryMarks(d).some((m) => UNVERIFIED.has(m)) || ctx.problemsOf(d, all).errors.length > 0)
      ? { ...d, selected: false } : d
  ));
  return {
    ...review,
    drafts,
    zoneConfirmed: review.zoneConfirmed && !hasSharedTimed(made.drafts),
    nextSeq: review.nextSeq + 1,
    dropped: review.dropped + read.dropped + made.dropped,
  };
}

function withClockCheck(d: ItineraryDraft): ItineraryDraft {
  const clockCheck = missingClockTime(d.event.date, d.event.time, d.event.tz);
  // 新しく付いた印の行は、選びを外す
  return { ...d, selected: d.selected && (!clockCheck || d.itinerary.clockCheck), itinerary: { ...d.itinerary, clockCheck } };
}

/** 「この旅程の時刻帯」を選ぶ。根拠の無い行だけがまとめて変わる。使えない名前は何も変えない */
export function setItineraryZone(review: ItineraryReview, tz: string, ctx: ItineraryContext): ItineraryReview {
  if (!isValidTimeZone(tz)) return review;
  const drafts = review.drafts.map((d) => (d.itinerary.zoneSource === 'shared' ? withClockCheck({ ...d, event: { ...d.event, tz } }) : d));
  return { ...review, zone: tz, zoneSource: 'user', zoneConfirmed: true, drafts: markDuplicates(drafts, ctx) };
}

/** 「この時刻帯で合っています」 */
export function confirmItineraryZone(review: ItineraryReview): ItineraryReview {
  return { ...review, zoneConfirmed: true };
}

export type ItineraryPatch = Partial<Pick<EventDraft, 'title' | 'date' | 'time' | 'endTime' | 'allDay' | 'kind' | 'tz' | 'memo' | 'endDate' | 'endsTz'>> & { place?: ImportPlace };

/** 行を直す。`patch` には利用者が変えた欄だけを入れる（直した欄の印は消える。値が `undefined` の欄は無いのと同じ） */
export function editItineraryDraft(review: ItineraryReview, key: string, patch: ItineraryPatch, ctx: ItineraryContext): ItineraryReview {
  const drafts = review.drafts.map((d) => {
    if (d.key !== key) return d;
    const { place, ...fields } = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as ItineraryPatch;
    const event: EventDraft = { ...d.event, ...fields };
    // 時刻を入れたら終日ではない。開始と終了の時刻が両方空の時だけ終日（貼り付けと同じ。終了の時刻だけが残る時は、検査で理由を出す）
    if ((fields.time !== undefined || fields.endTime !== undefined) && fields.allDay === undefined) {
      event.allDay = event.time.trim() === '' && event.endTime.trim() === '';
    }
    // 終日の行の下書きには時刻を入れない
    if (event.allDay) Object.assign(event, { time: '', endTime: '' });
    // 時刻と終日は、値が変わった時だけ印と「直した」を動かす（画面は 3 つをまとめて渡す）
    const timeChanged = event.time !== d.event.time || event.allDay !== d.event.allDay;
    const gone = new Set<ImportFlag>();
    if (fields.title !== undefined || place !== undefined) gone.add('titleFromPlace');
    if (fields.date !== undefined) gone.add('dateMissing').add('yearEstimated').add('dateCheck');
    if (event.endTime !== d.event.endTime || fields.endDate !== undefined || fields.endsTz !== undefined) gone.add('endCheck');
    if (fields.tz !== undefined) gone.add('timeZoneCandidate');
    return withClockCheck({
      ...d,
      event,
      place: place ?? d.place,
      flags: d.flags.filter((f) => !gone.has(f)),
      itinerary: {
        ...d.itinerary,
        edited: true,
        keyEdited: d.itinerary.keyEdited || fields.title !== undefined || fields.date !== undefined || timeChanged,
        timeCheck: d.itinerary.timeCheck && !timeChanged,
        zoneSource: fields.tz !== undefined ? 'edited' : d.itinerary.zoneSource,
      },
    });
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
  /** 直して誤りが無くなったが、選んでいない行（自動では選ばない。画面で分かるようにする） */
  editedUnselectedKeys: string[];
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
  const editedUnselectedKeys = review.drafts.filter((d) => d.itinerary.edited && !d.selected && d.event.date !== '' && problems[d.key].errors.length === 0)
    .map((d) => d.key);
  return {
    canAdd: blocks.length === 0, blocks, selectedCount: selected.length, needsZoneCheck, problems, errorKeys, linkConflictKeys, editedUnselectedKeys,
  };
}
