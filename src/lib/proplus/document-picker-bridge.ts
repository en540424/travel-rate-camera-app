/**
 * ファイルを選ぶ部品（`expo-document-picker`）を探す所（`notification-bridge.ts` と同じ考え）。動く条件：iOS・Android で、native の module が在る事。
 * 欠ければ null（画面は「ファイル」の入口を出さない）。今の開発用アプリ・Web では読み込まないので、本体は条件が揃った後にだけ `require` する。
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { createCopyKeeper, PDF_HEAD_LENGTH, type CopyKeeper, type DocumentPort } from './attachments-file-core';

/** `expo-document-picker` の module の名前（`ios/DocumentPickerModule.swift`・Android の `Name(...)`） */
const NATIVE_MODULE = 'ExpoDocumentPicker';

export type DocumentBridge = { port: DocumentPort; keeper: CopyKeeper };

let cached: DocumentBridge | null | undefined;

/** ファイルを選ぶ道具（使えない環境では null）。1回だけ調べる */
export function documentPickerBridge(): DocumentBridge | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return cached;
    if (!requireOptionalNativeModule(NATIVE_MODULE)) return cached;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 条件が揃った時だけ読み込む
    const picker = require('expo-document-picker') as typeof import('expo-document-picker');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 同上
    const fs = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy');
    const port: DocumentPort = {
      pick: () => picker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true }),
      async stat(uri) {
        const info = await fs.getInfoAsync(uri);
        return info.exists ? { isDirectory: info.isDirectory, size: typeof info.size === 'number' ? info.size : null } : null;
      },
      readHeadBase64: (uri) => fs.readAsStringAsync(uri, { encoding: fs.EncodingType.Base64, position: 0, length: PDF_HEAD_LENGTH }),
      remove: (uri) => fs.deleteAsync(uri, { idempotent: true }),
      async list(dir) {
        const info = await fs.getInfoAsync(dir);
        return info.exists && info.isDirectory ? fs.readDirectoryAsync(dir) : [];
      },
      cacheDirectory: fs.cacheDirectory,
    };
    cached = { port, keeper: createCopyKeeper(port) };
  } catch {
    cached = null;
  }
  return cached;
}
