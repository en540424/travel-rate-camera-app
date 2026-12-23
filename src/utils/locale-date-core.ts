/**
 * 地域に合わせた日付・時刻・週（GX-18 G5・G6。設計書 §4-6・D7・D8・D10）。**純粋**（値の import を持たない。node のテストから直接読む）。
 *
 * - G6：日付の並び（`dateOrderOf`・`DATE_ORDER_KEY_ALIASES`・`resolveDateKey`）と12・24時間（`formatClockTime`・`formatEventTimeLocal`）。
 *   文型・午前午後の語は辞書（表示言語）。**地域で変わるのは「英語の日付の並び」と「12・24時間」だけ**。フラグが偽の間は `regionCode` が `null`・`clock` が `'24h'` なので今と同じ
 * - G5：週の始まり（`weekdayColumns`・`buildMonthGrid`）。`firstWeekday` は `REGION_FORMAT.firstWeekday`（起動の時に決まる定数）を呼ぶ側が渡す。
 *   色は**曜日で**付ける（`MonthCell.weekday`・`weekdayColumns` の要素）。列の番号では付けない（週の始まりを変えると色がずれるため）
 */

import type { AppLanguage, MessageKey, TypedTranslator } from '@/i18n';
import type { EventTimes, TripEvent } from '@/lib/proplus/trip-events-core';

import type { Weekday0 } from './region-format-core';

export type { Weekday0 };

/** 月のマス：`inMonth` が偽なら前後の月の日（埋め） */
export type MonthCell = { day: number; dateKey: string; inMonth: boolean; weekday: Weekday0 };

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 週の始まりの値（0〜6 の整数）に直す。範囲外・整数でない値は日曜（0） */
function safeFirstWeekday(v: unknown): Weekday0 {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6 ? (v as Weekday0) : 0;
}

/**
 * 曜日の見出しの並び。`[fw, fw+1, …]` を7で割った余り。日曜始まり（0）は `[0,1,2,3,4,5,6]`・月曜始まり（1）は `[1,2,3,4,5,6,0]`・土曜始まり（6）は `[6,0,1,2,3,4,5]`。
 * 不正な値は日曜始まり。
 */
export function weekdayColumns(firstWeekday: number): Weekday0[] {
  const fw = safeFirstWeekday(firstWeekday);
  return Array.from({ length: 7 }, (_, i) => ((fw + i) % 7) as Weekday0);
}

/** 日付は正午の `Date` から作る（夏時間などで真夜中が無い地域でも日がずれない） */
function cellOf(year: number, month0: number, day: number, inMonth: boolean): MonthCell {
  const d = new Date(year, month0, day, 12);
  return {
    day: d.getDate(),
    dateKey: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    inMonth,
    weekday: d.getDay() as Weekday0,
  };
}

/**
 * 月のマス（行ごとに7つ並べる）。先頭の空き＝（その月の1日の曜日 − firstWeekday + 7）% 7 を前の月の日で埋め、その月の日、
 * 最後の行を次の月の日で埋める（7の倍数まで。余分な最下段は作らない）。`month1` は 1〜12。
 * 日曜始まり（0）の出力は、今の `buildCalendar`（`calendar/index.tsx`）と同じ（`day`・`dateKey`・`inMonth`＝`isCurrentMonth`）。
 */
export function buildMonthGrid(year: number, month1: number, firstWeekday: number): MonthCell[] {
  const fw = safeFirstWeekday(firstWeekday);
  const month0 = month1 - 1;
  const firstDow = new Date(year, month0, 1, 12).getDay();
  const lead = (firstDow - fw + 7) % 7;
  const daysInMonth = new Date(year, month0 + 1, 0, 12).getDate();
  const daysInPrev = new Date(year, month0, 0, 12).getDate();
  const cells: MonthCell[] = [];
  for (let i = lead - 1; i >= 0; i--) cells.push(cellOf(year, month0 - 1, daysInPrev - i, false));
  for (let d = 1; d <= daysInMonth; d++) cells.push(cellOf(year, month0, d, true));
  const trailing = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);
  for (let d = 1; d <= trailing; d++) cells.push(cellOf(year, month0 + 1, d, false));
  return cells;
}

// ─── G6 日付の並び（設計書 §2-7・§4-6）────────────────────────────────────────

export type DateOrder = 'default' | 'dmy';

/** 英語で「月/日」のままにする地域（§2-7）。地域が読めない時も月/日（今のまま） */
export const MONTH_FIRST_REGIONS: ReadonlySet<string> = new Set([
  'US', 'PR', 'VI', 'UM', 'AS', 'GU', 'MP', 'MH', 'FM', 'PW', 'PH', 'CA', 'JP', 'KR', 'CN', 'TW',
]);

/**
 * 日付の並び。**英語だけ**地域で切り替える：月/日の地域と、地域が読めない時（`null`・空）は `default`（今の月/日）、それ以外の地域は `dmy`（日/月）。
 * 英語以外の言語は、いつも `default`（辞書の並びが、その言語の主な地域と同じ）。
 */
export function dateOrderOf(language: AppLanguage | string, regionCode: string | null | undefined): DateOrder {
  if (language !== 'en') return 'default';
  if (typeof regionCode !== 'string' || regionCode.trim() === '') return 'default';
  return MONTH_FIRST_REGIONS.has(regionCode.trim().toUpperCase()) ? 'default' : 'dmy';
}

/** `dmy` の時に置き換える辞書キー（元のキー → 日/月のキー）。値は13言語の辞書にある（英語以外は元のキーと同じ文字列） */
export const DATE_ORDER_KEY_ALIASES: Readonly<Record<string, MessageKey>> = {
  'date.monthDayShort': 'date.dmy.monthDayShort',
  'date.monthDayWeekday': 'date.dmy.monthDayWeekday',
  'date.yearMonthDayWeekday': 'date.dmy.yearMonthDayWeekday',
  'date.yearMonth': 'date.dmy.yearMonth',
  'history.date.monthDay': 'date.dmy.historyMonthDay',
  'itemDetail.savedAt.monthDay': 'date.dmy.savedAtMonthDay',
  'aiTranslation.quota.monthRenews': 'date.dmy.quotaMonthRenews',
};

/** `default` は元のキー。`dmy` は表にあれば置き換え、無ければ元のキー */
export function resolveDateKey(key: MessageKey, order: DateOrder): MessageKey {
  if (order !== 'dmy') return key;
  return Object.hasOwn(DATE_ORDER_KEY_ALIASES, key) ? DATE_ORDER_KEY_ALIASES[key] : key;
}

// ─── G6 12・24時間（設計書 §2-8・§4-6）────────────────────────────────────────

/**
 * 時刻の文字。24時間は今の `HH:MM`（0で埋める）。12時間は辞書 `time.h12`（`{hour}`・`{minute}`・`{period}`）と `time.period.am`・`time.period.pm`。
 * 時は ja だけ 0〜11（「午前0:30」）、他は 1〜12（`12:30 AM`）。時・分が整数でない・範囲外は `--:--`。
 * `clock` が `'12h'` 以外（読めない値を含む）は24時間（今のまま）。
 */
export function formatClockTime(
  hours: number,
  minutes: number,
  clock: '24h' | '12h',
  language: AppLanguage | string,
  t: TypedTranslator,
): string {
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return '--:--';
  const minute = pad2(minutes);
  if (clock !== '12h') return `${pad2(hours)}:${minute}`;
  const rest = hours % 12;
  const hour = language === 'ja' ? rest : rest === 0 ? 12 : rest;
  return t('time.h12', { hour, minute, period: t(hours < 12 ? 'time.period.am' : 'time.period.pm') });
}

/**
 * Pro+ の予定の表示用の時刻（`trip-events-core.ts` の `formatEventTime` と同じ形：終日（複数日は「まで」）・開始のみ・開始〜終了・日をまたぐ終了は「月日 時刻」・終わりの時刻帯が違う時は地名）。
 * 24時間（`clock` が `'12h'` 以外）では `formatEventTime` と同じ文字（`HH:mm` の切り出しのまま）。12時間の時だけ `formatClockTime` を通す。
 * `src/lib/proplus/` は変えない（表示の関数を、呼ぶ画面の側で包む）。予定の保存の形・リマインダーの時刻の計算（`localToDate`・`reminderFireAt`）は触らない。
 */
export function formatEventTimeLocal(
  e: TripEvent | (Omit<EventTimes, 'endsLocal'> & { endsLocal: string | null | undefined }),
  t: TypedTranslator,
  clock: '24h' | '12h',
  language: AppLanguage | string,
): string {
  if (e.allDay) {
    const last = e.endsLocal;
    const several = !!last && isYmd(last) && isYmd(e.startsLocal) && last > e.startsLocal;
    return several ? t('proplus.event.allDayUntil', { date: monthDayOf(last, t) }) : t('proplus.event.allDay');
  }
  const s = clockOfLocal(e.startsLocal, t, clock, language);
  // 読み込みの検査は終わりの型を見ないので、文字列でない終わりは無い物として扱う
  if (typeof e.endsLocal !== 'string' || !e.endsLocal) return s;
  const zone = otherZone(e);
  if (zone !== null && !isZone(zone)) return s;
  const sameDay = e.endsLocal.slice(0, 10) === e.startsLocal.slice(0, 10);
  const end = sameDay
    ? clockOfLocal(e.endsLocal, t, clock, language)
    : `${monthDayOf(e.endsLocal, t)} ${clockOfLocal(e.endsLocal, t, clock, language)}`;
  return t('proplus.event.timeRange', { start: s, end: zoned(end, zone, t) });
}

/**
 * 続いている予定の「〜まで」の文（`date` はその一覧の日）。終わる日は時刻、途中の日と終日は月日。
 * 00:00 に終わる予定の途中の日は月日と時刻（終わりの日は日の並びに無いので、月日だけだと無い日を指す）。
 * 時刻を出す時、終わりの時刻帯が違えば地名を付ける。
 */
export function continuingUntil(
  e: TripEvent | EventTimes,
  date: string,
  t: TypedTranslator,
  clock: '24h' | '12h',
  language: AppLanguage | string,
): string {
  const last = e.endsLocal ?? e.startsLocal;
  const later = !e.allDay && last.slice(0, 10) !== date;
  if (e.allDay || (later && last.slice(11, 16) !== '00:00')) return t('proplus.event.continuing.until', { time: monthDayOf(last, t) });
  const zone = otherZone(e);
  const time = clockOfLocal(last, t, clock, language);
  return t('proplus.event.continuing.until', { time: zoned(later ? `${monthDayOf(last, t)} ${time}` : time, zone !== null && isZone(zone) ? zone : null, t) });
}

// 以下は `trip-events-core.ts` と同じ決め（実行時の import を足さないために、ここにも持つ。同じ文字になる事は試験が固定する）
const isYmd = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return at.getUTCMonth() === Number(m[2]) - 1 && at.getUTCDate() === Number(m[3]);
};

const monthDayOf = (local: string, t: TypedTranslator): string => t('date.monthDayShort', { month: local.slice(5, 7), day: local.slice(8, 10) });

function clockOfLocal(local: string, t: TypedTranslator, clock: '24h' | '12h', language: AppLanguage | string): string {
  const raw = local.slice(11, 16);
  if (clock !== '12h') return raw;
  const m = /^(\d{2}):(\d{2})$/.exec(raw);
  return m ? formatClockTime(Number(m[1]), Number(m[2]), clock, language, t) : raw;
}

/** 終わりの時刻帯が始まりと違う時の、その時刻帯（同じ・終日は null） */
function otherZone(e: { tz: string; endsTz?: string | null; allDay: boolean }): string | null {
  const zone = e.allDay ? e.tz : e.endsTz ?? e.tz;
  return zone === e.tz ? null : zone;
}

function isZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function zoned(end: string, zone: string | null, t: TypedTranslator): string {
  return zone === null ? end : t('proplus.event.endZoned', { end, zone: zone.slice(zone.lastIndexOf('/') + 1).replace(/_/g, ' ') });
}
