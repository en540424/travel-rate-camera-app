/**
 * 地域の書式（GX-18 G3・設計書 §4-2・D14・D15）。**定数**（store ではない）。このモジュールを読み込んだ時に1回だけ決める：
 *   REGION_FORMAT = resolveRegionFormat(…)  ／  setDisplaySeparators(REGION_FORMAT.separators)（金額・レートの表示の区切り）
 * `app/_layout.tsx` の先頭で `import '@/i18n/region-format'` するので、**最初の描画の前に**区切りが決まる（React Compiler が
 * 金額の書式の関数の呼び出しを引数だけでメモ化するため、動いている間に区切りを変えると画面が古いまま残る。だから起動の時に1回だけ）。
 *
 * - `REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`。**偽（今の本番）の間は、端末の地域の値を読まない**
 *   （`readDeviceLocales()`・`readDeviceCalendars()` を呼ばない）。`REGION_FORMAT` は既定の地域書式（`.`・`,`・地域なし・24時間・日曜始まり）で、
 *   `setDisplaySeparators` も呼ばない（`format.ts` の既定の区切りのまま＝変更前と1文字も変わらない）
 * - `addLocaleListener`・`useLocales()` は使わない（D15。`expo-localization` の公開の入口ではない／画面の外の関数は hook を使えない）。動いている間に端末の
 *   地域の設定が変わっても、次の起動まで前の値のまま
 * - Web・Node は `region-format-device.ts`（空）なので、いつも既定
 * - `setDisplaySeparators(`・`setRegionalFormatsEnabled(` を呼ぶのはここの最上位の1か所ずつだけ（静的テストで固定）
 */
import { DEV_MULTILINGUAL_PREVIEW, SHOW_REGIONAL_FORMATS } from '@/config/feature-flags';
import { setDisplaySeparators, setRegionalFormatsEnabled } from '@/utils/format';
import { DEFAULT_REGION_FORMAT, type RegionFormat, resolveRegionFormat } from '@/utils/region-format-core';

import { readDeviceCalendars, readDeviceLocales } from './region-format-device';

/** 地域の書式の公開フラグ（`SHOW_REGIONAL_FORMATS` か開発の Build）。CSV の形式の選び（G7）も同じ条件で出す */
export const REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW;

/** 起動の1回で決まる定数なので、凍らせる（動いている間に値を書き換える道を作らない。入れ子の `separators` も） */
function freezeRegionFormat(format: RegionFormat): RegionFormat {
  // その場で凍らせる（フラグが偽の時は既定の定数そのもの＝同一の物を返す）
  Object.freeze(format.separators);
  return Object.freeze(format);
}

export const REGION_FORMAT: RegionFormat = freezeRegionFormat(
  REGIONAL_FORMATS
    ? resolveRegionFormat({ enabled: true, locales: readDeviceLocales(), calendars: readDeviceCalendars() })
    : DEFAULT_REGION_FORMAT,
);

if (REGIONAL_FORMATS) {
  setDisplaySeparators(REGION_FORMAT.separators);
  // 書式の関数を通らない数字（`formatPlainAmount`。G3b）が、フラグが偽の間は今の式のまま・真の時だけ新しい式を使うための印（起動の1回だけ）
  setRegionalFormatsEnabled(true);
}

/** 今の地域の書式（定数の `REGION_FORMAT` と同じ。画面は hook でなくこれか `REGION_FORMAT` を読む） */
export function getRegionFormat(): RegionFormat {
  return REGION_FORMAT;
}
