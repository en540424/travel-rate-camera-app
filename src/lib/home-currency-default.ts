/**
 * 既定の基準通貨（kv の `home_currency_v1`）を端末へ保存する（W-05・設計書 §3-1）。
 *
 * `currency-recent.ts` と同じく `expo-sqlite/kv-store` を使う（アプリ本体の DB `travelrate.db`・`schema.ts`・移行には
 * 触れない）。読み書きに失敗しても旅行の作成・通貨の選択は壊さない（読めなければ null＝保存した値なし）。
 * 決め方・保存するかの判定は `home-currency-default-core.ts`（純粋関数）。Web は `home-currency-default.web.ts`（localStorage）。
 */
import { Storage } from 'expo-sqlite/kv-store';

import type { CurrencyCode } from '@/constants/currencies';
import { HOME_CURRENCY_KEY, parseStoredHomeCurrency } from '@/lib/home-currency-default-core';

/**
 * 保存した既定の基準通貨。保存が無い・壊れた値は null。**読み込みに失敗した時は投げる**
 * （「保存なし」と「読めなかった」を区別するため。旅行の作成の既定の判定 `loadDefaultHomeWith` が使う）
 */
export async function readStoredHomeCurrency(): Promise<CurrencyCode | null> {
  return parseStoredHomeCurrency(await Storage.getItemAsync(HOME_CURRENCY_KEY));
}

/** 保存した既定の基準通貨。保存が無い・壊れた値・読み込みに失敗した時は null（表示用。失敗を区別しない） */
export async function getStoredHomeCurrency(): Promise<CurrencyCode | null> {
  try {
    return await readStoredHomeCurrency();
  } catch {
    return null;
  }
}

/** 利用者が選んだ既定の基準通貨を保存する。保存に失敗しても何もしない（次回の既定に反映されないだけ）。保存できたら true */
export async function saveHomeCurrency(code: CurrencyCode): Promise<boolean> {
  try {
    await Storage.setItemAsync(HOME_CURRENCY_KEY, code);
    return true;
  } catch {
    return false;
  }
}
