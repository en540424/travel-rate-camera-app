/**
 * Web と Node（テスト）用：端末の地域の値（桁区切り・週の始まり・12/24時間）は読まない（空の配列＝既定の地域書式。今と同じ）。
 * 理由：Web の `getLocales` の小数点・桁区切りは言語から作った値で地域ではなく、`firstWeekday` は実際は `null`（GX-18 設計書 §1-8・D15）。
 * iOS・Android は `region-format-device.native.ts`。
 */
import type { DeviceCalendar, DeviceLocale } from './device-locale-core';

export function readDeviceLocales(): DeviceLocale[] {
  return [];
}

export function readDeviceCalendars(): DeviceCalendar[] {
  return [];
}
