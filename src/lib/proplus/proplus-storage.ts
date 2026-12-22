/**
 * Pro+ のデータ（版 2）の保存の実体（iOS・Android）：`expo-file-system/legacy` と `expo-sqlite/kv-store`。手順は `proplus-storage-core.ts`
 * （読み込みの順・保存の3段・PX-06）・`attachment-files.ts`（添付のファイル）にあり、ここは入出力を渡すだけ。Web は `proplus-storage.web.ts`。
 * 設計書 §5-3・§7-2。
 *
 * データ保護：
 * - iOS の `moveAsync` は「移動先を消してから移動」するため、置き換えの途中で落ちると本体が消え得る。そのため3つのファイル（本体・`.tmp`・`.bak`）を使い、
 *   どの時点で落ちても少なくとも1つに直前の内容が残るようにする（読み込みは `proplus-storage-core.ts` の表の順）
 * - 読み込めない（壊れた・新しい版・読み取りの失敗）ファイルがあれば `blocked`。**空の状態を返して上書きさせない**
 * - 版 1 のファイル（`proplus-v1.json`）は読むだけ。消すのは PX-06 と、本体を確かめた後の PX-07 だけ
 * - `documentDirectory` が無い時は、入出力が投げる（読み込みは `blocked: read_error`。`empty` にしない）
 */
import * as FileSystem from 'expo-file-system/legacy';
import { Storage } from 'expo-sqlite/kv-store';

import {
  makeNativeLayout, modificationTimeToMs, type ProPlusFileStat, type ProPlusIoPort, type ProPlusKvPort, type ProPlusPlatform,
} from './proplus-storage-core';

const DOC = FileSystem.documentDirectory;

function requireDocumentDirectory(): void {
  if (!DOC) throw new Error('documentDirectory unavailable');
}

const io: ProPlusIoPort = {
  async exists(path) {
    requireDocumentDirectory();
    return (await FileSystem.getInfoAsync(path)).exists;
  },
  async readText(path) {
    requireDocumentDirectory();
    return FileSystem.readAsStringAsync(path);
  },
  async writeText(path, text) {
    requireDocumentDirectory();
    await FileSystem.writeAsStringAsync(path, text);
  },
  async move(from, to) {
    requireDocumentDirectory();
    await FileSystem.moveAsync({ from, to });
  },
  async copy(from, to) {
    requireDocumentDirectory();
    await FileSystem.copyAsync({ from, to });
  },
  async remove(path) {
    requireDocumentDirectory();
    await FileSystem.deleteAsync(path, { idempotent: true });
  },
  async makeDir(path) {
    requireDocumentDirectory();
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) await FileSystem.makeDirectoryAsync(path, { intermediates: true });
  },
  async listDir(path) {
    requireDocumentDirectory();
    const info = await FileSystem.getInfoAsync(path);
    return info.exists && info.isDirectory ? FileSystem.readDirectoryAsync(path) : [];
  },
  async stat(path): Promise<ProPlusFileStat | null> {
    requireDocumentDirectory();
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return null;
    // `modificationTime` は秒（エポックからの秒）。掃除の判定はミリ秒なので 1000 倍する
    return {
      isDirectory: info.isDirectory,
      size: typeof info.size === 'number' ? info.size : null,
      modifiedAtMs: modificationTimeToMs(info.modificationTime),
    };
  },
};

const kv: ProPlusKvPort = {
  get: (key) => Storage.getItemAsync(key),
  set: (key, value) => Storage.setItemAsync(key, value),
  async remove(key) {
    await Storage.removeItemAsync(key);
  },
};

export const proPlusPlatform = {
  io,
  kv,
  layout: makeNativeLayout(DOC ?? ''),
  attachmentsEnabled: DOC !== null,
} satisfies ProPlusPlatform;
