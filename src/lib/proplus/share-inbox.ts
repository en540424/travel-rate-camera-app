/**
 * PP-09-C の C1：受け箱のファイルの口。判断は `share-inbox-core.ts`。ここは App Group の `share-inbox` の読み取りと削除だけ。
 * **iOS・native の module・共有の場所の 3 つがそろわなければ `shareInbox()` は null**（読まない・消さない・`expo-file-system` も読み込まない）。
 * 中身はログに出さない
 */
import type * as FileSystem from 'expo-file-system';

import { appleSharedNative, findAppGroup } from './apple-shared-location';
import { inboxDeletedBy, SHARE_INBOX_DIR, SHARE_INBOX_MAX_BYTES, type InboxFile } from './share-inbox-core';

export type ShareInboxPort = {
  /** 直下のファイル。一覧が取れない時は null（分からない） */
  read(): InboxFile[] | null;
  /** 直下の 1 ファイルを消す。無ければ何もしない。消せなければ投げる */
  remove(name: string): void;
  /**
   * 全部消す（利用者の全データ・Pro+ のデータの削除だけ）。`startedAt`（削除の続きの回）を渡すと、それより前に受け取った物だけ。
   * 1 つ消せなくても残りを試し、最後に投げる
   */
  removeAll(startedAt?: number): void;
};

let cached: ShareInboxPort | null | undefined;

/** 受け箱（動かない環境では null）。1 回だけ調べる */
export function shareInbox(): ShareInboxPort | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    if (!appleSharedNative()) return cached;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 条件が揃った時だけ読み込む
    const fs = require('expo-file-system') as typeof FileSystem;
    const group = findAppGroup(fs.Paths.appleSharedContainers);
    if (group) cached = createPort(fs, group.root);
  } catch {
    cached = null;
  }
  return cached;
}

function createPort(fs: typeof FileSystem, root: FileSystem.Directory): ShareInboxPort {
  const directory = () => new fs.Directory(root, SHARE_INBOX_DIR);

  function files(): FileSystem.File[] {
    const dir = directory();
    return dir.exists ? dir.list().filter((e): e is FileSystem.File => e instanceof fs.File) : [];
  }

  function readOne(file: FileSystem.File): InboxFile {
    let mtime: number | null = null;
    try {
      mtime = file.modificationTime ?? null;
    } catch {
      // 分からないまま
    }
    try {
      if (file.size > SHARE_INBOX_MAX_BYTES) return { name: file.name, mtime, body: { kind: 'tooLarge' } };
      return { name: file.name, mtime, body: { kind: 'read', raw: file.textSync() } };
    } catch {
      return { name: file.name, mtime, body: { kind: 'ioError' } };
    }
  }

  return {
    read() {
      try {
        return files().map(readOne);
      } catch {
        return null;
      }
    },
    remove(name) {
      for (const file of files()) if (file.name === name) file.delete();
    },
    removeAll(startedAt) {
      const dir = directory();
      if (!dir.exists) return;
      let failed: { error: unknown } | null = null;
      for (const entry of dir.list()) {
        try {
          if (startedAt !== undefined && entry instanceof fs.File && !inboxDeletedBy(readOne(entry), startedAt)) continue;
          entry.delete();
        } catch (error) {
          failed ??= { error };
        }
      }
      if (failed) throw failed.error;
    },
  };
}
