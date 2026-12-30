/**
 * Pro+ の案内を見た印の保存（kv の `proplus_welcome_seen_v1`）。決めは `plus-welcome-core.ts`。
 * 全データの削除はキーごと消す（保存物の登録簿）。Web は自動では出さない（`.web.ts`）。
 */
import { Storage } from 'expo-sqlite/kv-store';

import { createPlusWelcomeStore, PLUS_WELCOME_STORAGE_KEY } from './plus-welcome-core';

/** アプリの中で 1 つ */
export const plusWelcomeStore = createPlusWelcomeStore({
  get: () => Storage.getItemAsync(PLUS_WELCOME_STORAGE_KEY),
  set: (value) => Storage.setItemAsync(PLUS_WELCOME_STORAGE_KEY, value),
});
