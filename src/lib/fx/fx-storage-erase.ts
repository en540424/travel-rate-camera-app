/**
 * 為替の kv を**消す口だけ**（iOS・Android。Web は `fx-storage-erase.web.ts`）。全データの削除（PX-08）の起動の門が使う。
 * 読み書きはしない（在るかの確かめと削除だけで、中身は外へ出さない）。キーは持ち主（`fx-storage-core`）の `FX_KV_KEYS` を使う。
 * 値で取り込んでよいのは `lib/hard-delete/all-delete` だけ（`fx-static-kit.test.mjs` の GUARDS）。
 */
import { Storage } from 'expo-sqlite/kv-store';

import { FX_KV_KEYS } from '@/lib/fx/fx-storage-core';

/** `field`：`FX_KV_KEYS` の欄の名前（キーそのものは渡さない） */
export type FxKvEraser = { field: keyof typeof FX_KV_KEYS; remove(): Promise<void>; exists(): Promise<boolean> };

export function createDeviceFxErasers(): FxKvEraser[] {
  return (Object.keys(FX_KV_KEYS) as (keyof typeof FX_KV_KEYS)[]).map((field) => ({
    field,
    async remove() {
      await Storage.removeItemAsync(FX_KV_KEYS[field]);
    },
    async exists() {
      return (await Storage.getItemAsync(FX_KV_KEYS[field])) !== null;
    },
  }));
}
