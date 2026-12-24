import * as FileSystem from 'expo-file-system/legacy';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';

import { getImageUris } from '@/db/queries/history';
import { deleteStoredPhotoFile } from '@/utils/resolve-image-uri';
import { discardUnsavedPhoto, type DiscardUnsavedPhotoResult } from '@/utils/unsaved-photo-core';

type Discard = (uri: string | undefined) => Promise<DiscardUnsavedPhotoResult>;

// 同じ DB には同じ関数を返す：記録の追加・編集は片付けを効果の依存に入れるので、描画のたびに変わると下書きの写真が消える。
// `useCallback` にしないのは、ホームの保存の試験が描画の外で呼ぶため（H-X67）
const byDb = new WeakMap<SQLiteDatabase, Discard>();

/** 使われていない写しを片付ける関数（H-X66・H-X67）。どの記録も使っていない時だけ消す */
export function useDiscardUnsavedPhoto(): Discard {
  const db = useSQLiteContext();
  let discard = byDb.get(db);
  if (!discard) {
    discard = (uri) =>
      discardUnsavedPhoto(
        {
          docsDir: FileSystem.documentDirectory,
          readImageUris: () => getImageUris(db, null),
          deletePhoto: deleteStoredPhotoFile,
        },
        uri,
      );
    byDb.set(db, discard);
  }
  return discard;
}
