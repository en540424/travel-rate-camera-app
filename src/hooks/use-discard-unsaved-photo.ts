import * as FileSystem from 'expo-file-system/legacy';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';

import { getPhotosInUse } from '@/db/queries/trip-cover';
import { deleteStoredPhotoFile } from '@/utils/resolve-image-uri';
import { discardUnsavedPhoto, discardUnsavedPhotos, type DiscardUnsavedPhotoDeps, type DiscardUnsavedPhotoResult } from '@/utils/unsaved-photo-core';

type Discard = (uri: string | undefined) => Promise<DiscardUnsavedPhotoResult>;

// 同じ DB には同じ関数を返す（記録の追加・編集は ref に持つので、替わっても下書きは消えない）。
// `useCallback` にしないのは、ホームの保存の試験が描画の外で呼ぶため（H-X67）
const byDb = new WeakMap<SQLiteDatabase, Discard>();

const depsFor = (db: SQLiteDatabase): DiscardUnsavedPhotoDeps => ({
  docsDir: FileSystem.documentDirectory,
  readImageUris: () => getPhotosInUse(db),
  deletePhoto: deleteStoredPhotoFile,
});

/** 使われていない写しを片付ける関数（H-X66・H-X67）。どの記録も、どの旅行の表紙も使っていない時だけ消す */
export function useDiscardUnsavedPhoto(): Discard {
  const db = useSQLiteContext();
  let discard = byDb.get(db);
  if (!discard) {
    discard = (uri) => discardUnsavedPhoto(depsFor(db), uri);
    byDb.set(db, discard);
  }
  return discard;
}

/** 何枚もまとめて片付ける関数（H-X69 の「すべて削除」）。DB を読むのは 1 回だけ */
export function useDiscardUnsavedPhotos(): (uris: readonly string[]) => Promise<number> {
  const db = useSQLiteContext();
  return (uris) => discardUnsavedPhotos(depsFor(db), uris);
}
