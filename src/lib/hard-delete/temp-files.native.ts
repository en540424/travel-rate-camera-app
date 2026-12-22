/**
 * 写真の写しと書き出した CSV の掃除（PX-07・PX-08 の共有の部品。設計書 §2-1）。消せなくても呼び手は失敗にしない。
 */
import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'expo-image';

/** 画像の表示のキャッシュ（全体。元の写真から作り直せる） */
export async function clearImageCache(): Promise<void> {
  await Image.clearDiskCache();
  await Image.clearMemoryCache();
}

/** キャッシュの**直下**の `.csv` のファイルだけを消す。1 つ失敗しても残りは試す */
export async function removeCsvTempFiles(): Promise<void> {
  const dir = FileSystem.cacheDirectory;
  if (!dir) return;
  let failure: unknown;
  for (const name of await FileSystem.readDirectoryAsync(dir)) {
    if (!name.toLowerCase().endsWith('.csv')) continue;
    try {
      const info = await FileSystem.getInfoAsync(`${dir}${name}`);
      if (info.exists && !info.isDirectory) await FileSystem.deleteAsync(`${dir}${name}`, { idempotent: true });
    } catch (e) {
      failure = e;
    }
  }
  if (failure) throw failure;
}
