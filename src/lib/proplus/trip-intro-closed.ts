/**
 * 旅行タブの Pro+ の紹介を閉じた旅行の保存（kv の `proplus_intro_closed_v1`）。読み方・壊れた中身・書けない時の決めは `trip-intro-closed-core.ts`。
 * 全データの削除はキーごと消す（保存物の登録簿）。旅行 1 件の完全削除では消さない（残るのは旅行の id だけで、id は使い回されない）。
 * Web は覚えない（`.web.ts`）。
 */
import { Storage } from 'expo-sqlite/kv-store';

import { createIntroClosedStore, INTRO_CLOSED_STORAGE_KEY } from './trip-intro-closed-core';

/** アプリの中で 1 つ */
export const tripIntroClosedStore = createIntroClosedStore({
  get: () => Storage.getItemAsync(INTRO_CLOSED_STORAGE_KEY),
  set: (value) => Storage.setItemAsync(INTRO_CLOSED_STORAGE_KEY, value),
});
