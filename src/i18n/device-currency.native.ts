/**
 * iOS・Android の端末の地域の通貨（W-05・設計書 §3-1）。`expo-localization` の `getLocales()[0].currencyCode`。
 * 読めない時は null（既定の基準通貨は候補なしになる）。純粋な部分は `device-locale-core.ts`。
 */
import { getLocales } from 'expo-localization';

import { currencyCodeFromLocales } from './device-locale-core';

export function deviceCurrencyCode(): string | null {
  try {
    return currencyCodeFromLocales(getLocales());
  } catch {
    return null;
  }
}
