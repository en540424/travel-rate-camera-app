import * as FileSystem from 'expo-file-system/legacy';
import { useSQLiteContext } from 'expo-sqlite';

import { getImageUris } from '@/db/queries/history';
import { deleteStoredPhotoFile } from '@/utils/resolve-image-uri';
import { discardUnsavedPhoto, type DiscardUnsavedPhotoResult } from '@/utils/unsaved-photo-core';

/** 保存されなかった記録の写しを片付ける関数（H-X66）。渡すのは、その保存のために写した先だけ */
export function useDiscardUnsavedPhoto(): (uri: string | undefined) => Promise<DiscardUnsavedPhotoResult> {
  const db = useSQLiteContext();
  return (uri) =>
    discardUnsavedPhoto(
      {
        docsDir: FileSystem.documentDirectory,
        readImageUris: () => getImageUris(db, null),
        deletePhoto: deleteStoredPhotoFile,
      },
      uri,
    );
}
