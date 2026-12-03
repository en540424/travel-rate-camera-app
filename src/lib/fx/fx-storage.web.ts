/**
 * 為替の kv（Web）：localStorage の `travelrate:<キー>`（設計書 §4-2-1・§4-12）。読み書きの規則は `fx-storage-core.ts`。
 * localStorage が使えない環境でも例外を外へ出さない（`createFxStorage` が握る）。
 */
import { isCurrencyCode } from '@/constants/currencies';
import { createFxStorage, type FxStorage, type KvIo } from '@/lib/fx/fx-storage-core';

const PREFIX = 'travelrate:';

const io: KvIo = {
  get: async (key) => localStorage.getItem(PREFIX + key),
  set: async (key, value) => {
    localStorage.setItem(PREFIX + key, value);
  },
};

export function createDeviceFxStorage(): FxStorage {
  return createFxStorage(io, { isKnownCurrency: isCurrencyCode });
}
