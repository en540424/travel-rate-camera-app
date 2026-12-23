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

/** 使っている側と比べる鍵：大小文字・正規化の違いは同じ物と扱う（似ていたら消さない側へ倒す） */
export function photoNameKey(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

const lastSegment = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const beforeQuery = (path: string): string => path.split(/[?#]/, 1)[0];

/**
 * **使っている側**（広く守る）：残る記録の URI の末尾の名前。そのまま・`?`／`#` の前で切った形・`%` を戻した形の全部を、
 * `photoNameKey` にして持つ。比べる側も `photoNameKey` を通す
 */
export function photoNamesInUse(storedUris: readonly string[]): Set<string> {
  const used = new Set<string>();
  const add = (path: string) => {
    used.add(photoNameKey(lastSegment(path)));
    used.add(photoNameKey(lastSegment(beforeQuery(path))));
  };
  for (const uri of storedUris) {
    add(uri);
    for (const part of [lastSegment(uri), lastSegment(beforeQuery(uri))]) {
      try {
        add(decodeURIComponent(part));
      } catch {
        // `%` の書き方でない名前は、そのまま
      }
    }
  }
  return used;
}
