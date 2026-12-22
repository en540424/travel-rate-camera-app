/**
 * 写真の URI → `photos/` の直下のファイル名（PX-07・PX-08 の共有の部品。設計書 §3-2「写真の名前」）。純粋な部品。
 */
import { resolveImageUriWith } from '../../utils/resolve-image-uri-core';
import { isPhotoFileName } from './marker-core';

/**
 * **消してよい側**（狭く採る）：今のコンテナに組み直した後、`<documentDirectory>photos/` の直下に在る名前だけ。ほかは null。
 * 下のフォルダー・外のパスから末尾の名前を取り出さない（別の写真を消さないため）
 */
export function photoFileNameInPhotos(storedUri: string, documentDirectory: string): string | null {
  if (!documentDirectory) return null;
  const resolved = resolveImageUriWith(storedUri, documentDirectory, false);
  const prefix = `${documentDirectory}photos/`;
  if (!resolved?.startsWith(prefix)) return null;
  const name = resolved.slice(prefix.length);
  return isPhotoFileName(name) ? name : null;
}

/** **使っている側**（広く守る）：残る記録の URI の末尾の名前と、その `%` を戻した名前の両方 */
export function photoNamesInUse(storedUris: readonly string[]): Set<string> {
  const used = new Set<string>();
  for (const uri of storedUris) {
    const name = uri.slice(uri.lastIndexOf('/') + 1);
    used.add(name);
    try {
      const decoded = decodeURIComponent(name);
      used.add(decoded.slice(decoded.lastIndexOf('/') + 1));
    } catch {
      // `%` の書き方でない名前は、そのまま
    }
  }
  return used;
}
