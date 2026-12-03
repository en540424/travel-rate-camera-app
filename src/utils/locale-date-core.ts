/**
 * 地域に合わせた日付・時刻・週（GX-18 G5・G6。設計書 §4-6・D7・D8・D10）。**純粋**（値の import を持たない。node のテストから直接読む）。
 *
 * - G5：週の始まり（`weekdayColumns`・`buildMonthGrid`）。`firstWeekday` は `REGION_FORMAT.firstWeekday`（起動の時に決まる定数）を呼ぶ側が渡す。
 *   色は**曜日で**付ける（`MonthCell.weekday`・`weekdayColumns` の要素）。列の番号では付けない（週の始まりを変えると色がずれるため）
 */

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
