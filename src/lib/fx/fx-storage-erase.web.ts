/** 為替の kv を消す口だけ（Web）：localStorage の `travelrate:<キー>`。決まりは `fx-storage-erase.ts` と同じ。 */
import { FX_KV_KEYS } from '@/lib/fx/fx-storage-core';
import type { FxKvEraser } from './fx-storage-erase';

const PREFIX = 'travelrate:';

export type { FxKvEraser };

export function createDeviceFxErasers(): FxKvEraser[] {
  return (Object.keys(FX_KV_KEYS) as (keyof typeof FX_KV_KEYS)[]).map((field) => ({
    field,
    async remove() {
      localStorage.removeItem(PREFIX + FX_KV_KEYS[field]);
    },
    async exists() {
      return localStorage.getItem(PREFIX + FX_KV_KEYS[field]) !== null;
    },
  }));
}
