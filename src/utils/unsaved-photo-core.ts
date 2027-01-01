/**
 * 保存されなかった記録のために写した写真を片付ける（H-X66）。純粋な部品（依存は引数で受け取る）。
 * 例外が出ても記録は入っていることがある（expo-sqlite の `runAsync` は INSERT の後の `finalizeAsync` でも投げる）ので、
 * DB の全部の記録と旅行の表紙を読み、どれも同じ名前を使っていない時だけ消す。迷う時は残す。
 */
import { photoFileNameInPhotos, photoNameKey, photoNamesInUse } from '@/lib/hard-delete/photo-names-core';

export interface DiscardUnsavedPhotoDeps {
  /** 今の `documentDirectory` の値 */
  docsDir: string | null;
  /** 使っている写真の全部（記録の `image_uri` と旅行の表紙。`getPhotosInUse`） */
  readImageUris: () => Promise<string[]>;
  deletePhoto: (uri: string) => Promise<void>;
}

/** `none`＝写しが無い／`removed`＝消した／`kept`＝残した */
export type DiscardUnsavedPhotoResult = 'none' | 'removed' | 'kept';

/**
 * 何枚でも、**DB を読むのは 1 回だけ**。`photos/` の直下の名前で、どの記録も、どの旅行の表紙も同じ名前を使っていない時だけ消す。
 * 読めなければ 1 枚も消さない。例外は外へ出さない。返すのは消した枚数
 */
export async function discardUnsavedPhotos(deps: DiscardUnsavedPhotoDeps, uris: readonly string[]): Promise<number> {
  let removed = 0;
  try {
    const candidates = uris.flatMap((uri) => {
      const name = photoFileNameInPhotos(uri, deps.docsDir ?? '');
      return name === null ? [] : [{ uri, key: photoNameKey(name) }];
    });
    if (candidates.length === 0) return 0;
    const used = photoNamesInUse(await deps.readImageUris());
    await Promise.all(
      candidates
        .filter(({ key }) => !used.has(key))
        .map(async ({ uri }) => {
          try {
            await deps.deletePhoto(uri);
            removed += 1;
          } catch {
            // 消せなかった物は残す
          }
        }),
    );
  } catch {
    // 迷う時は残す
  }
  return removed;
}

/** 1 枚の片付け。判定は `discardUnsavedPhotos` と同じ。例外を外へ出さない（元の失敗の知らせと、呼び手の後始末を止めないため） */
export async function discardUnsavedPhoto(deps: DiscardUnsavedPhotoDeps, uri: string | undefined): Promise<DiscardUnsavedPhotoResult> {
  if (!uri) return 'none';
  return (await discardUnsavedPhotos(deps, [uri])) === 1 ? 'removed' : 'kept';
}
