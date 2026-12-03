/**
 * 旅行の期間（「6/12 – 6/15」）の月日の表記（GX-17・2026-12-03）。純粋関数だけ（react-native・辞書の値の import は無い）。
 *
 * 月日の並び（月/日・日/月・日.月.）は表示言語の辞書（`date.monthDayShort`）が持つ。コードが `${月}/${日}` を直に組むと、
 * 日→月の言語（th・es・fr・de・pt・id・vi・it）で同じ画面の他の日付（`history.date.monthDay`）と並びが食い違う。
 * ja・en・ko・zh-Hans・zh-Hant の出力は、直書きだった頃（「6/12 – 6/15」）と1文字も変わらない。
 * 期間の区切り「 – 」と開始日だけの「 –」は言語に依らない記号なのでここに置く。
 */
import type { TypedTranslator } from '@/i18n';

/** 「YYYY-MM-DD」の月日の部分を表示言語の並びで。月日が取れない文字列はそのまま返す */
export function formatMonthDayShort(date: string, t: TypedTranslator): string {
  const [, m, d] = date.split('-');
  return m && d ? t('date.monthDayShort', { month: parseInt(m, 10), day: parseInt(d, 10) }) : date;
}

/** 旅行の期間。開始・終了とも無ければ null（呼び出し側が「未設定」などを決める） */
export function formatTripPeriod(start: string | null | undefined, end: string | null | undefined, t: TypedTranslator): string | null {
  if (start && end) return `${formatMonthDayShort(start, t)} – ${formatMonthDayShort(end, t)}`;
  if (start) return `${formatMonthDayShort(start, t)} –`;
  return null;
}
