/**
 * 地域の書式の型と解決（GX-18 G3・設計書 §4-3）。**純粋関数**。react-native・expo・辞書を import しない
 * （端末の値は引数で受け取る。同じく純粋な `device-locale-core` の関数・型だけ import する）。
 *
 * - 表示の桁区切り・小数点（`NumberSeparators`）：今の `en-US` の出力（`,` と `.`）を、地域の桁区切り・小数点へ
 *   **1文字ずつ置き換える**（`applySeparators`）。`Intl` には頼らない（決め D13：Hermes の `Intl` は一部・端末での出力が未確認）
 * - 既定の地域書式（`DEFAULT_REGION_FORMAT`）＝今のアプリの表示。公開フラグが無効の時・地域が読めない時はこれ
 *   （置き換えが恒等写像なので、既定の書式では1文字も変わらない：INV-GX18-03）
 */
import {
  type DeviceCalendar,
  type DeviceLocale,
  calendarPrefsFromCalendars,
  decimalSeparatorFromLocales,
  groupingSeparatorFromLocales,
  regionCodeFromLocales,
} from '@/i18n/device-locale-core';

export type DecimalChar = '.' | ',';
export type NumberSeparators = { decimal: DecimalChar; grouping: string };
/** 0=日曜（`Date#getDay` と同じ） */
export type Weekday0 = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type RegionFormat = {
  separators: NumberSeparators;
  regionCode: string | null;
  clock: '24h' | '12h';
  firstWeekday: Weekday0;
};

export const DEFAULT_SEPARATORS: NumberSeparators = { decimal: '.', grouping: ',' };
export const DEFAULT_REGION_FORMAT: RegionFormat = {
  separators: DEFAULT_SEPARATORS,
  regionCode: null,
  clock: '24h',
  firstWeekday: 0,
};

/** 改行しない空白（U+00A0）。桁区切りの U+0020 はこれにする（行の途中で金額が割れない） */
const NBSP = ' ';

/**
 * 桁区切りに使ってよい文字：`,`・`.`・U+0020・U+00A0・U+202F（狭い改行しない空白）・U+2009（細い空白）・U+0027（`'`）・U+2019（`’`）。
 * 縦軸の幅の見積もり（`format.ts` の `estimateAxisLabelWidth`）が、数字の間に入る桁区切りの幅を数えるのにも使う
 */
export const GROUPING_CHARS: readonly string[] = [',', '.', ' ', NBSP, ' ', ' ', "'", '’'];

/**
 * 端末の小数点・桁区切りを、表示に使える組へ直す（§4-3 の表）。
 * - 小数点は `.`・`,` だけ。それ以外・読めない時は全体が既定（`.`・`,`）
 * - 桁区切りは `GROUPING_CHARS` の1文字だけ（U+0020 は U+00A0 にする）。読めない・小数点と同じ時は、小数点から決める（`.` → `,`・`,` → `.`）
 */
export function normalizeSeparators(decimal: unknown, grouping: unknown): NumberSeparators {
  if (decimal !== '.' && decimal !== ',') return DEFAULT_SEPARATORS;
  const fallback = decimal === '.' ? ',' : '.';
  if (typeof grouping !== 'string' || !GROUPING_CHARS.includes(grouping) || grouping === decimal) {
    return decimal === '.' ? DEFAULT_SEPARATORS : { decimal: ',', grouping: fallback };
  }
  return { decimal, grouping: grouping === ' ' ? NBSP : grouping };
}

/**
 * `en-US` 形式の数の文字列（`,` が桁区切り・`.` が小数点）の `,` を `sep.grouping` に、`.` を `sep.decimal` に、1回の走査で置き換える
 * （`,` → `.` → `,` のような二重の置き換えをしない）。他の文字（数字・`-`・`e`・`NaN`・`∞`）はそのまま。
 * **呼ぶ側は数の部分だけを渡す**（記号・単位を含めない）。既定の書式（`.`・`,`）は入力をそのまま返す（恒等）。
 */
export function applySeparators(numberText: string, sep: NumberSeparators): string {
  if (sep.decimal === '.' && sep.grouping === ',') return numberText;
  let out = '';
  for (const ch of numberText) out += ch === ',' ? sep.grouping : ch === '.' ? sep.decimal : ch;
  return out;
}

/** 週の始まり：1〜7 の整数（expo の Weekday：1=日曜〜7=土曜）→ `v - 1`（0=日曜〜6=土曜）。それ以外は 0（日曜。今のまま） */
export function normalizeFirstWeekday(v: unknown): Weekday0 {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7 ? ((v - 1) as Weekday0) : 0;
}

/**
 * 端末の値から地域の書式を決める（§4-3 の表）。**`enabled` が真（`true`）でない時は、端末の値を見ずに既定**。
 * `locales`・`calendars` は先頭の要素だけを見る。読めない値は項目ごとに既定へ戻す。
 */
export function resolveRegionFormat(input: {
  enabled: boolean;
  locales: readonly (DeviceLocale | null | undefined)[] | null | undefined;
  calendars: readonly (DeviceCalendar | null | undefined)[] | null | undefined;
}): RegionFormat {
  if (input.enabled !== true) return DEFAULT_REGION_FORMAT;
  const prefs = calendarPrefsFromCalendars(input.calendars);
  return {
    separators: normalizeSeparators(decimalSeparatorFromLocales(input.locales), groupingSeparatorFromLocales(input.locales)),
    regionCode: regionCodeFromLocales(input.locales),
    clock: prefs.uses24hourClock === false ? '12h' : '24h',
    firstWeekday: normalizeFirstWeekday(prefs.firstWeekday),
  };
}
