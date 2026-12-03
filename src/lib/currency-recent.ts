/**
 * 最近使った通貨（最大8件）を端末へ保存する（kv の `currency_recent_v1`・設計書 §7-3）。
 *
 * `smart-camera-preferences.ts` と同じく `expo-sqlite/kv-store` を使う（アプリ本体の DB `travelrate.db`・`schema.ts`・移行には
 * 触れない。Web では `expo-sqlite` が localStorage の実装へ切り替える）。読み書きに失敗しても通貨の選択は壊さない。
 * 並べ方・更新・壊れた値の扱いは `currency-picker-core.ts`（純粋関数）。
 */
import { Storage } from 'expo-sqlite/kv-store';

import {
  CURRENCY_RECENT_KEY,
  parseRecentCurrencies,
  pushRecentCurrency,
  serializeRecentCurrencies,
} from '@/lib/currency-picker-core';
import type { CurrencyCode } from '@/constants/currencies';

/** 最近使った通貨（新しい順）。読み込みに失敗した時・壊れた値は空 */
export async function getRecentCurrencies(): Promise<CurrencyCode[]> {
  try {
    return parseRecentCurrencies(await Storage.getItemAsync(CURRENCY_RECENT_KEY));
  } catch {
    return [];
  }
}

/** 通貨を1つ選んだ後に呼ぶ。保存に失敗しても何もしない（次回の「最近」に出ないだけ） */
export async function recordRecentCurrency(code: CurrencyCode): Promise<void> {
  try {
    const next = pushRecentCurrency(await getRecentCurrencies(), code);
    await Storage.setItemAsync(CURRENCY_RECENT_KEY, serializeRecentCurrencies(next));
  } catch {
    // 保存できなくても選択そのものは成立している
  }
}
