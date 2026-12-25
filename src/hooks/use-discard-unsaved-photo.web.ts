import type { DiscardUnsavedPhotoResult } from '@/utils/unsaved-photo-core';

const discardNothing = async (): Promise<DiscardUnsavedPhotoResult> => 'none';

/** Web は写真を写さないので、何もしない（SQLite の Provider も無い） */
export function useDiscardUnsavedPhoto(): (uri: string | undefined) => Promise<DiscardUnsavedPhotoResult> {
  return discardNothing;
}

const discardNoPhotos = async (): Promise<number> => 0;

export function useDiscardUnsavedPhotos(): (uris: readonly string[]) => Promise<number> {
  return discardNoPhotos;
}
