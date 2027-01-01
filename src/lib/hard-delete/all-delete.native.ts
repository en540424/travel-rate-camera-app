/**
 * PX-08 の実体（iOS・Android）：流れ（`all-delete-flow-core.ts`）に DB・kv・ファイル・Pro+・為替の消す口を結ぶだけ。Web は `all-delete.ts`。
 * 呼んでよいのは、確認の後の画面（`precheck`・`confirm`。HD-10）と起動の門（`start`・`choose`・`onForeground`。HD-07）だけ。呼び手は起動の門（`use-hard-delete-resume.ts`）と確認の画面の部品（`components/domain/AllDataDeleteSheet.tsx`）。
 * **JS が生きている間 1 つ**（画面の確認と門が、取り消しのやり直しを共有する。Android の Activity の作り直しで DB の接続が替わっても、
 * 「やめる」を押した記憶と取り消しのやり直しを失わず、流れを 2 本並べない。DB の口は、呼んだ時の最後の接続を使う）。
 * 消すファイル・キーの一覧は登録簿（`storage-registry-core.ts`）から作る。
 */
import { reloadAppAsync } from 'expo';
import * as FileSystem from 'expo-file-system/legacy';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Storage } from 'expo-sqlite/kv-store';

import {
  checkAllTablesEmpty, checkKeptNewer, deleteAllDbData, readIdCeiling,
} from '@/db/queries/hard-delete';
import { getPhotosInUse } from '@/db/queries/trip-cover';
import { createDeviceFxErasers } from '@/lib/fx/fx-storage-erase';
import { createAllDelete, type AllDeleteItem, type AllDeletePorts } from '@/lib/hard-delete/all-delete-flow-core';
import { STORAGE_REGISTRY } from '@/lib/hard-delete/storage-registry-core';
import { clearImageCache, removeCaptureCache, removeCsvTempFiles } from '@/lib/hard-delete/temp-files';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { anyNewerVersionFile, anyProPlusDataFileExists, scanForNewerVersionFile } from '@/lib/proplus/proplus-storage-core';
import { useProPlusStore } from '@/stores/proplus-store';

const OUTSIDE_POLL_MS = 100;
const OUTSIDE_WAIT_MS = 5_000;

/** 取引の外で読む。駄目なら投げる */
async function readOutside<T>(db: SQLiteDatabase, read: () => Promise<T>): Promise<T> {
  for (let waited = 0; waited <= OUTSIDE_WAIT_MS; waited += OUTSIDE_POLL_MS) {
    if (waited > 0) await new Promise((resolve) => setTimeout(resolve, OUTSIDE_POLL_MS));
    if ((await db.isInTransactionAsync()) !== false) continue;
    const value = await read();
    if ((await db.isInTransactionAsync()) !== false) continue;
    return value;
  }
  throw new Error('hard delete: inside a transaction');
}

const kvItem = (key: string): AllDeleteItem => ({
  name: key,
  async remove() {
    await Storage.removeItemAsync(key);
  },
  async exists() {
    return (await Storage.getItemAsync(key)) !== null;
  },
});

const kvNames = (deletedBy: 'gate' | 'px06'): string[] =>
  STORAGE_REGISTRY.filter((e) => e.store === 'kv' && e.deletedBy === deletedBy && !e.fxKey).map((e) => e.name);

function ports(db: () => SQLiteDatabase): AllDeletePorts {
  const documentDirectory = FileSystem.documentDirectory ?? '';
  const requireDocs = (): string => {
    if (!documentDirectory) throw new Error('documentDirectory unavailable');
    return documentDirectory;
  };
  /** `documentDirectory` の下の、門が消すファイル（`/` で終わる行はフォルダー。`photos/` は手順 6 が中身だけを消す） */
  const files: AllDeleteItem[] = STORAGE_REGISTRY
    .filter((e) => e.store === 'document' && e.deletedBy === 'gate' && !e.name.endsWith('/'))
    .map((e) => ({
      name: e.name,
      async remove() {
        await FileSystem.deleteAsync(`${requireDocs()}${e.name}`, { idempotent: true });
      },
      async exists() {
        return (await FileSystem.getInfoAsync(`${requireDocs()}${e.name}`)).exists;
      },
    }));
  /** キャッシュの直下のフォルダー（画像の表示のキャッシュと CSV は別の部品） */
  const captureFolders = STORAGE_REGISTRY
    .filter((e) => e.store === 'cache' && e.name !== '*.csv' && e.name !== 'expo-image')
    .map((e) => e.name);
  return {
    kv: {
      get: (key) => Storage.getItemAsync(key),
      set: (key, value) => Storage.setItemAsync(key, value),
      async remove(key) {
        await Storage.removeItemAsync(key);
      },
    },
    now: () => new Date(),
    schedule: (callback, ms) => {
      const id = setTimeout(callback, ms);
      return () => clearTimeout(id);
    },
    db: {
      ceiling: (waitMs) => readIdCeiling(db(), { waitMs }),
      deleteAll: (ceiling, waitMs) => deleteAllDbData(db(), ceiling, { waitMs }),
      allEmpty: (waitMs) => checkAllTablesEmpty(db(), { waitMs }),
      keptNewer: (ceiling, waitMs) => checkKeptNewer(db(), ceiling, { waitMs }),
      imageUris: () => {
        const current = db();
        return readOutside(current, () => getPhotosInUse(current));
      },
    },
    proPlus: {
      scan: () => scanForNewerVersionFile(proPlusPlatform.io, proPlusPlatform.layout),
      anyNewer: () => anyNewerVersionFile(proPlusPlatform.io, proPlusPlatform.layout),
      // 門だけがここへ来る。engine は `started` の印を自分で読み直す（I-13）
      reset: (keepNewShared) => useProPlusStore.getState().resetAllData({ confirmed: true, keepNewShared }),
      anyFile: () => anyProPlusDataFileExists(proPlusPlatform.io, proPlusPlatform.layout),
      load: () => useProPlusStore.getState().load(),
    },
    files,
    photos: {
      docsDir: documentDirectory,
      async list() {
        const dir = `${requireDocs()}photos/`;
        const info = await FileSystem.getInfoAsync(dir);
        return info.exists && info.isDirectory ? FileSystem.readDirectoryAsync(dir) : [];
      },
      async remove(name) {
        const path = `${requireDocs()}photos/${name}`;
        const info = await FileSystem.getInfoAsync(path);
        // フォルダーを消すと中身ごと消えるので触らない
        if (info.exists && info.isDirectory) return 'skipped';
        await FileSystem.deleteAsync(path, { idempotent: true });
        return 'removed';
      },
      async isFolder(name) {
        const info = await FileSystem.getInfoAsync(`${requireDocs()}photos/${name}`);
        return info.exists && info.isDirectory === true;
      },
    },
    caches: [clearImageCache, ...captureFolders.map((name) => () => removeCaptureCache(name)), removeCsvTempFiles],
    kvItems: [
      ...kvNames('gate').map(kvItem),
      ...createDeviceFxErasers().map((e) => ({ name: e.field, remove: e.remove, exists: e.exists })),
    ],
    px06Items: kvNames('px06').map(kvItem),
    reload: () => reloadAppAsync('delete all data'),
  };
}

let instance: ReturnType<typeof createAllDelete> | null = null;
/** 最後に渡された接続。前の接続は `SQLiteProvider` が閉じる */
let latest: SQLiteDatabase;

export function allDeleteFor(db: SQLiteDatabase) {
  latest = db;
  instance ??= createAllDelete(ports(() => latest));
  return instance;
}
