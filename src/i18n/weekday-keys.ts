import type { MessageKey } from './dict/index';

/**
 * 曜日の短い表記の辞書キー（日曜が 0・`Date#getDay()` と同じ並び）。分析・グラフ・カレンダーで共通。
 * 画面で `t(WEEKDAY_SHORT_KEYS[date.getDay()])` と引く（言語の切替に追随させるため、引く時点で `t` を使う）。
 */
export const WEEKDAY_SHORT_KEYS = [
  'weekday.short.sun',
  'weekday.short.mon',
  'weekday.short.tue',
  'weekday.short.wed',
  'weekday.short.thu',
  'weekday.short.fri',
  'weekday.short.sat',
] as const satisfies readonly MessageKey[];
