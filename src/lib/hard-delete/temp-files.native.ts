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

/**
 * キャッシュの**直下**の `.csv` のファイルだけを消す。1 つ失敗しても残りは試す。
 * `stopped`：呼び手が待つのをやめた後は、一覧を読んだ後と 1 件ごとに見て、次を消さない
 */
export async function removeCsvTempFiles(stopped: () => boolean = () => false): Promise<void> {
  const dir = FileSystem.cacheDirectory;
  if (!dir) return;
  let failure: unknown;
  for (const name of await FileSystem.readDirectoryAsync(dir)) {
    if (stopped()) return;
    if (!name.toLowerCase().endsWith('.csv')) continue;
    try {
      const info = await FileSystem.getInfoAsync(`${dir}${name}`);
      if (info.exists && !info.isDirectory && !stopped()) await FileSystem.deleteAsync(`${dir}${name}`, { idempotent: true });
    } catch (e) {
      failure = e;
    }
  }
  if (failure) throw failure;
}

/** 撮影・選択の写し（キャッシュの直下の決まったフォルダー）を丸ごと消す。全データの削除の門だけが使う。`name` は登録簿の名前 */
export async function removeCaptureCache(name: string): Promise<void> {
  const dir = FileSystem.cacheDirectory;
  // 名前が空・区切りを持つ時は、キャッシュ全体や外を指し得るので触らない
  if (!dir || !/^[A-Za-z0-9_-]+$/.test(name)) return;
  await FileSystem.deleteAsync(`${dir}${name}`, { idempotent: true });
}
