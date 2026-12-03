/**
 * Web 版：既定の基準通貨を localStorage の `travelrate:home_currency_v1` に保存する（W-05・設計書 §3-1・§3-6）。
 * 読み書きに失敗しても何もしない（localStorage が使えない環境）。決め方は `home-currency-default-core.ts`。
 */
import type { CurrencyCode } from '@/constants/currencies';
import { HOME_CURRENCY_WEB_KEY, parseStoredHomeCurrency } from '@/lib/home-currency-default-core';

export async function getStoredHomeCurrency(): Promise<CurrencyCode | null> {
  try {
    return parseStoredHomeCurrency(localStorage.getItem(HOME_CURRENCY_WEB_KEY));
  } catch {
    return null;
  }
}

export async function saveHomeCurrency(code: CurrencyCode): Promise<boolean> {
  try {
    localStorage.setItem(HOME_CURRENCY_WEB_KEY, code);
    return true;
  } catch {
    return false;
  }
}
