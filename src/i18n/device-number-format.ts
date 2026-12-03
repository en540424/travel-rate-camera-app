/**
 * Web と Node（テスト）用：端末の数字の小数点は読まない（`null`＝「.」とみなす。今と同じ）。
 * Web の `getLocales` の小数点は言語から作った値で地域ではない（GX-18 設計書 §1-8・D15）。
 * iOS・Android は `device-number-format.native.ts`。
 */
import type { DecimalSeparator } from '@/utils/decimal-input';

export function deviceDecimalSeparator(): DecimalSeparator | null {
  return null;
}
