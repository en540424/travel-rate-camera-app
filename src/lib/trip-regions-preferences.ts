/**
 * 旅行の「行く国・地域」を端末へ保存する（PP-01・H-PP02）。`trip-local-language-preferences.ts` と同じ `expo-sqlite/kv-store`
 * （`schema.ts`・migration には触れない）。判断は `trip-regions-core.ts`。
 * 旅行の完全な削除は `remove(tripId)` で該当の行だけを消す。全データの削除は、置き場のキーごと消す（登録簿の `gate`）。
 * 端末の写し（CSV・バックアップ）には、現地の言語の選択と同じく入れない。
 */
import { Storage } from 'expo-sqlite/kv-store';

import { createTripRegionsStore, TRIP_REGIONS_STORAGE_KEY } from '@/lib/trip-regions-core';

/** アプリの中で 1 つ */
export const tripRegionsStore = createTripRegionsStore({
  get: () => Storage.getItemAsync(TRIP_REGIONS_STORAGE_KEY),
  set: (value) => Storage.setItemAsync(TRIP_REGIONS_STORAGE_KEY, value),
  remove: async () => {
    await Storage.removeItemAsync(TRIP_REGIONS_STORAGE_KEY);
  },
});
