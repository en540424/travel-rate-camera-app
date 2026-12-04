/**
 * iOS・Android の端末の地域の値（GX-18 G3・設計書 §4-2・D15）。`expo-localization` の `getLocales()`・`getCalendars()` を `try` で包んで返す
 * （読めない時＝module が無い Build・例外は空の配列＝既定の地域書式）。**呼ぶのは `region-format.ts` だけ**（モジュールの読み込みの時に1回。
 * `SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW` が偽の間は呼ばれない＝今の本番は端末の地域の値を読まない）。listener は使わない。
 *
 * 端末の小数点のもう1つの読み取り（`device-number-format.native.ts`・入力の読み方。`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW` の後ろ）と
 * **読む値は同じ**：どちらも起動の時にモジュールを読み込んだ1回だけ `getLocales()[0]` を読む（同じ起動の中の数ミリ秒の間で、
 * 端末の設定が変わらない限り同じ値。変わったとしても、入力の小数点と表示の区切りが食い違うだけで、入力は INV-GX18-04 により黙って別の数にならない）。
 * 2つの読み取りを1つにまとめない理由：フラグが別（片方だけ真になる Build がある）で、前の単位の「フラグが偽なら `getLocales()` を呼ばない」の検査を保つため。
 */
import { getCalendars, getLocales } from 'expo-localization';

import type { DeviceCalendar, DeviceLocale } from './device-locale-core';

export function readDeviceLocales(): DeviceLocale[] {
  try {
    return getLocales();
  } catch {
    return [];
  }
}

export function readDeviceCalendars(): DeviceCalendar[] {
  try {
    return getCalendars();
  } catch {
    return [];
  }
}
