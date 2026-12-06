/**
 * iOS・Android の端末の数字の小数点（GX-18 G1 commit B・決め D1 の改訂・D15）。
 *
 * - **多言語の公開フラグ（`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`＝`src/i18n/index.ts` の `MULTILINGUAL` と同じ式）が偽の間は、
 *   `getLocales()` を呼ばずに `null`**（今の本番と同じ。「.」とみなす）。真の時だけ端末の地域の小数点（`.`・`,`。それ以外は `null`）
 * - **起動の時にモジュールを読み込んだ1回だけ読む**。動いている間に端末の設定が変わっても、次の起動まで前の値のまま
 *   （`addLocaleListener` は使わない。画面は描き直されないので、毎回読み直すと入力の読み方と表示がずれる）
 * - 読めない時（module が無い Build・例外）は `null`
 * - **GX-18 G2（貼り付けの書式：`1,234.56`・`1.234,56`・`1 234,56`・全角）は、この小数点が `null` でない時だけ受ける**（`decimal-input.ts` が `decimalSeparator != null` を見る）。
 *   公開フラグが偽の間は常に `null`＝G2 の受け入れも出ない（今の貼り付けの結果と1文字も変わらない）。フラグを `decimal-input.ts` へ渡す所は無い
 * - `expo-localization` からの小数点の読み取りはこのファイルだけ。判定は純粋な `inputDecimalSeparatorOf`（`device-locale-core.ts`）
 */
import { getLocales } from 'expo-localization';

import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';
import type { DecimalSeparator } from '@/utils/decimal-input';

import { type DeviceLocale, inputDecimalSeparatorOf } from './device-locale-core';

const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;

function readLocalesSafely(): DeviceLocale[] {
  try {
    return getLocales();
  } catch {
    return [];
  }
}

const CACHED: DecimalSeparator | null = inputDecimalSeparatorOf(MULTILINGUAL, MULTILINGUAL ? readLocalesSafely() : []);

export function deviceDecimalSeparator(): DecimalSeparator | null {
  return CACHED;
}
