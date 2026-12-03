/**
 * 端末の地域情報（`expo-localization` の `getLocales()` の結果）を読む純粋関数（GX-02 の準備・2026-12-01）。
 * パッケージは import しない（まだ依存に入れていない。入れるのは Build と一緒に Human の承認の後）。結果は引数で受け取る。
 * - `getLocales()` は端末の設定の好みの順に並び、少なくとも1件ある（Expo の文書）。iOS のアプリ別の言語は先頭に来る
 * - Web では通貨・単位などが null になる。小数点も null の時は「不明」として扱う
 */
import type { DecimalSeparator } from '@/utils/decimal-input';

/** `getLocales()` の要素のうち、ここで使う項目だけ（他の項目は無視する） */
export type DeviceLocale = {
  languageTag?: string | null;
  decimalSeparator?: string | null;
  /** 端末の地域の桁区切り（`,`・`.`・空白・`’` など）。G3（表示の区切り）で使う */
  digitGroupingSeparator?: string | null;
  /** 端末の地域のコード（`JP`・`DE` など）。G3 以降で使う */
  regionCode?: string | null;
  /** 端末の地域の通貨（ISO 4217。`USD` など）。Web・取れない時は null（W-05・既定の基準通貨の候補） */
  currencyCode?: string | null;
};

/** `getCalendars()` の要素のうち、ここで使う項目だけ（GX-18 §4-1。G5・G6 で使う） */
export type DeviceCalendar = {
  /** 1=日曜 … 7=土曜（expo の Weekday） */
  firstWeekday?: number | null;
  uses24hourClock?: boolean | null;
  timeZone?: string | null;
};

/** 表示言語を決めるための言語タグの一覧（好みの順・空や文字列以外は除く）。`resolveAppLanguage` に渡す */
export function preferredTagsFromLocales(locales: readonly (DeviceLocale | null | undefined)[] | null | undefined): string[] {
  if (!Array.isArray(locales)) return [];
  const tags: string[] = [];
  for (const locale of locales) {
    const tag = locale?.languageTag;
    if (typeof tag === 'string' && tag.trim() !== '') tags.push(tag.trim());
  }
  return tags;
}

/**
 * 数値入力に使う端末の小数点（H-GX10：端末の数字の地域の小数点で読む）。先頭の地域の値が「.」か「,」の時だけ返し、
 * それ以外（null・空・別の記号）は null（＝今と同じ「.」とみなす扱い）。公開フラグの後ろに置くのは `inputDecimalSeparatorOf`
 */
export function decimalSeparatorFromLocales(locales: readonly (DeviceLocale | null | undefined)[] | null | undefined): DecimalSeparator | null {
  if (!Array.isArray(locales) || locales.length === 0) return null;
  const sep = locales[0]?.decimalSeparator;
  return sep === '.' || sep === ',' ? sep : null;
}

/**
 * 数値入力に使う端末の小数点を、**公開フラグの後ろに置く**（GX-18 決め D1 の改訂・設計書 §4-2）。
 * `enabled`（＝`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`）が偽の時は、端末の値が何でも null（＝今と同じ「.」とみなす扱い）。
 * 真の時だけ `decimalSeparatorFromLocales` の結果（`.`・`,`・それ以外は null）を返す。
 */
export function inputDecimalSeparatorOf(
  enabled: boolean,
  locales: readonly (DeviceLocale | null | undefined)[] | null | undefined,
): DecimalSeparator | null {
  return enabled === true ? decimalSeparatorFromLocales(locales) : null;
}

/** 先頭の地域の桁区切り。文字列で長さ1の時だけ返す。それ以外は null（GX-18 §4-1） */
export function groupingSeparatorFromLocales(locales: readonly (DeviceLocale | null | undefined)[] | null | undefined): string | null {
  if (!Array.isArray(locales) || locales.length === 0) return null;
  const sep = locales[0]?.digitGroupingSeparator;
  return typeof sep === 'string' && sep.length === 1 ? sep : null;
}

/** 先頭の地域のコード。前後の空白を除き、英字2文字なら大文字にして返す。それ以外は null（GX-18 §4-1） */
export function regionCodeFromLocales(locales: readonly (DeviceLocale | null | undefined)[] | null | undefined): string | null {
  if (!Array.isArray(locales) || locales.length === 0) return null;
  const code = locales[0]?.regionCode;
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  return /^[A-Za-z]{2}$/.test(trimmed) ? trimmed.toUpperCase() : null;
}

/** 暦の設定。firstWeekday は 1〜7 の整数だけ・uses24hourClock は boolean だけ・他は null（GX-18 §4-1） */
export function calendarPrefsFromCalendars(calendars: readonly (DeviceCalendar | null | undefined)[] | null | undefined): {
  firstWeekday: 1 | 2 | 3 | 4 | 5 | 6 | 7 | null;
  uses24hourClock: boolean | null;
} {
  const first = Array.isArray(calendars) && calendars.length > 0 ? calendars[0] : null;
  const w = first?.firstWeekday;
  const firstWeekday = typeof w === 'number' && Number.isInteger(w) && w >= 1 && w <= 7 ? (w as 1 | 2 | 3 | 4 | 5 | 6 | 7) : null;
  const u = first?.uses24hourClock;
  return { firstWeekday, uses24hourClock: typeof u === 'boolean' ? u : null };
}

/**
 * 端末の地域の通貨（既定の基準通貨の候補・設計書 §3-1）。先頭の地域の `currencyCode` が空でない文字列の時だけ、前後の空白を除いて
 * 大文字にそろえて返す。それ以外（null・空・文字列以外・一覧が空）は null。通貨の表にあるかの判定は呼び手
 * （`resolveDefaultHome`）が行う（このファイルは通貨の表を import しない）。
 */
export function currencyCodeFromLocales(locales: readonly (DeviceLocale | null | undefined)[] | null | undefined): string | null {
  if (!Array.isArray(locales) || locales.length === 0) return null;
  const code = locales[0]?.currencyCode;
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  return trimmed === '' ? null : trimmed.toUpperCase();
}
