import type { DiscardUnsavedPhotoResult } from '@/utils/unsaved-photo-core';

/** Web は写真を写さないので、何もしない（SQLite の Provider も無い） */
export function useDiscardUnsavedPhoto(): (uri: string | undefined) => Promise<DiscardUnsavedPhotoResult> {
  return async () => 'none';
}
