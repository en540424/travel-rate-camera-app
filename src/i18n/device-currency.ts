/**
 * Web（と Node のテスト）用：端末の地域の通貨は取れない（`device-locale-core.ts`・設計書 §3-1）ので null。
 * iOS・Android は `device-currency.native.ts`（`expo-localization`）。
 */
export function deviceCurrencyCode(): string | null {
  return null;
}
