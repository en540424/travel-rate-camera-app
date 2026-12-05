/**
 * 為替の画面の文（`FxText`＝辞書のキー・差し込む値・訳してから差し込むキー）を、表示言語の文字列にする（W-10b）。
 * レートの数値（`rate`）は端末の小数点で書く（`localizeNumberText`）。日付（`date`）・日数（`days`）はそのまま差し込む。
 * **日時（`time`＝ISO）は `formatInstant` が渡された時だけ、端末の時刻の書き方にする**（W-10c。渡されない時はそのまま差し込む＝今までと同じ）。
 * 辞書に無いキーは辞書の仕組みの既定（キーそのもの）で返る＝試験が、画面が出すキーが13言語にあることを確かめる。
 */
import type { FxText } from '@/lib/fx/fx-trip-screen-core';
import { localizeNumberText } from '@/utils/decimal-input';

import type { MessageKey, TypedTranslator } from './index';

/** 小数点（`deviceDecimalSeparator()` の戻り値） */
type DecimalSeparator = Parameters<typeof localizeNumberText>[1];

export function fxTextToString(t: TypedTranslator, text: FxText, decimalSeparator: DecimalSeparator, formatInstant?: (iso: string) => string): string {
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(text.params ?? {})) {
    params[name] =
      name === 'rate'
        ? localizeNumberText(String(value), decimalSeparator)
        : name === 'time' && formatInstant !== undefined && typeof value === 'string'
          ? formatInstant(value)
          : value;
  }
  for (const [name, key] of Object.entries(text.keyParams ?? {})) params[name] = t(key as MessageKey);
  return t(text.key as MessageKey, params);
}
