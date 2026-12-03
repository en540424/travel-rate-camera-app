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
  /** 端末の地域の通貨（ISO 4217。`USD` など）。Web・取れない時は null（W-05・既定の基準通貨の候補） */
  currencyCode?: string | null;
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
 * それ以外（null・空・別の記号）は null（＝今と同じ「.」とみなす扱い。`deviceDecimalSeparator` の今の値）
 */
export function decimalSeparatorFromLocales(locales: readonly (DeviceLocale | null | undefined)[] | null | undefined): DecimalSeparator | null {
  if (!Array.isArray(locales) || locales.length === 0) return null;
  const sep = locales[0]?.decimalSeparator;
  return sep === '.' || sep === ',' ? sep : null;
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
