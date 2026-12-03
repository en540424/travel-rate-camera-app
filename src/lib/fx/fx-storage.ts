/**
 * 為替の kv（iOS・Android）：`expo-sqlite/kv-store`（アプリ本体の DB `travelrate.db` とは別の保存先。`currency-recent.ts` などと同じ使い方）。
 * 読み書きの規則（壊れた値は「無い」・例外を外へ出さない）は `fx-storage-core.ts`。Web は `fx-storage.web.ts`（localStorage）。
 * **この関数を呼ぶだけでは何も読み書きしない**（`createFxStorage` が返す関数を呼んだ時に初めて kv に触れる）。
 * 通信の側のファイル（INV-10 の静的テスト 3）：`utils`・`(tabs)`・カメラの側は import しない。
 */
import { Storage } from 'expo-sqlite/kv-store';

import { isCurrencyCode } from '@/constants/currencies';
import { createFxStorage, type FxStorage, type KvIo } from '@/lib/fx/fx-storage-core';

const io: KvIo = {
  get: (key) => Storage.getItemAsync(key),
  set: (key, value) => Storage.setItemAsync(key, value),
};

/** 実機の kv に結ぶ保存（表に無い通貨は読む時に落とす） */
export function createDeviceFxStorage(): FxStorage {
  return createFxStorage(io, { isKnownCurrency: isCurrencyCode });
}
