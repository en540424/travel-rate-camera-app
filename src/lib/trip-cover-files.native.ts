/**
 * 旅行の表紙の写真のファイル（native）。置き場は記録の写真と同じ `photos/` で、DB に持つのはファイル名だけ。
 * 消す関数はここに置かない：消すのは `useDiscardUnsavedPhoto`（記録も旅行の表紙も使っていない時だけ消す）を通す。
 */
import * as FileSystem from 'expo-file-system/legacy';

import { isPhotoFileName } from '@/lib/hard-delete/marker-core';

/** `cover_photo` の値 → 今の置き場の URI。名前の形でない・置き場が分からない時は null（旅行の色を出す） */
export function coverPhotoUri(photo: string): string | null {
  const docs = FileSystem.documentDirectory;
  return docs && isPhotoFileName(photo) ? `${docs}photos/${photo}` : null;
}

/** 選んだ写真を `photos/<name>` へ写し、`cover_photo` に書く値を返す */
export async function storeCoverPhoto(sourceUri: string, name: string): Promise<string> {
  const target = coverPhotoUri(name);
  if (target === null) throw new Error('trip cover: photo folder unavailable');
  await FileSystem.makeDirectoryAsync(target.slice(0, -name.length), { intermediates: true });
  await FileSystem.copyAsync({ from: sourceUri, to: target });
  return name;
}

/** ファイルの大きさ（バイト）。分からなければ null */
export async function coverSourceSize(uri: string): Promise<number | null> {
  const info = await FileSystem.getInfoAsync(uri);
  return info.exists && typeof info.size === 'number' ? info.size : null;
}
