/**
 * 既定の基準通貨を保存先・端末から読んで決める入口（W-05・設計書 §3-1）。画面（旅行の作成・設定・通貨の選択）が呼ぶ。
 * 保存先は `home-currency-default.ts`（Web は `.web.ts`）、端末の地域の通貨は `i18n/device-currency.ts`（iOS・Android は `.native.ts`）。
 * 決め方は `home-currency-default-core.ts`（純粋関数）。
 */
import { deviceCurrencyCode } from '@/i18n/device-currency';
import { readStoredHomeCurrency } from '@/lib/home-currency-default';
import { loadDefaultHomeWith, type DefaultHome } from '@/lib/home-currency-default-core';

/** `hasAnyTripData` は `useTrips()` の同名の関数（旅行〈アーカイブ済みを含む〉か記録が1件でもあるか） */
export function loadDefaultHome(hasAnyTripData: () => Promise<boolean>): Promise<DefaultHome> {
  // 保存先の読み込みの失敗は投げる版を渡す（「保存なし」と区別し、読めなかった時に黙って JPY で旅行を作らせない）
  return loadDefaultHomeWith({ getStored: readStoredHomeCurrency, hasAnyTripData, deviceCurrency: deviceCurrencyCode });
}
