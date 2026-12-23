/**
 * 保存されなかった記録のために写した写真を片付ける（H-X66）。純粋な部品（依存は引数で受け取る）。
 * 例外が出ても記録は入っていることがある（expo-sqlite の `runAsync` は INSERT の後の `finalizeAsync` でも投げる）ので、
 * DB の全部の記録を読み、どの記録も同じ名前を使っていない時だけ消す。迷う時は残す。
 */
import { photoFileNameInPhotos, photoNameKey, photoNamesInUse } from '@/lib/hard-delete/photo-names-core';

export interface DiscardUnsavedPhotoDeps {
  /** 今の `documentDirectory` の値 */
  docsDir: string | null;
  /** 全部の記録の `image_uri` */
  readImageUris: () => Promise<string[]>;
  deletePhoto: (uri: string) => Promise<void>;
}

/** `none`＝写しが無い／`removed`＝消した／`kept`＝残した */
export type DiscardUnsavedPhotoResult = 'none' | 'removed' | 'kept';

/** 例外を外へ出さない（元の失敗の知らせと、呼び手の後始末を止めないため） */
export async function discardUnsavedPhoto(deps: DiscardUnsavedPhotoDeps, uri: string | undefined): Promise<DiscardUnsavedPhotoResult> {
  if (!uri) return 'none';
  try {
    const name = photoFileNameInPhotos(uri, deps.docsDir ?? '');
    if (name === null) return 'kept';
    if (photoNamesInUse(await deps.readImageUris()).has(photoNameKey(name))) return 'kept';
    await deps.deletePhoto(uri);
    return 'removed';
  } catch {
    return 'kept';
  }
}
