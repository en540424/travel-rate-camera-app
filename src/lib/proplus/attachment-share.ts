/**
 * 保存してある添付のファイルを共有の窓へ渡す道具（`expo-sharing`。CSV の書き出しと同じ部品）。判断は `attachments-file-core.ts` の `shareAttachmentFile`。
 * 押された時にだけ読み込む。URI・題名をログへ出さない。
 */
import { removeAttachmentCacheCopies, type ShareFileDeps } from './attachments-file-core';

export const attachmentShareDeps: ShareFileDeps = {
  async exists(uri) {
    const fs = await import('expo-file-system/legacy');
    return (await fs.getInfoAsync(uri)).exists;
  },
  async isAvailable() {
    return (await import('expo-sharing')).isAvailableAsync();
  },
  async share(uri, dialogTitle) {
    await (await import('expo-sharing')).shareAsync(uri, { dialogTitle });
  },
  async cacheRoot() {
    return (await import('expo-file-system/legacy')).cacheDirectory;
  },
  async remove(uri) {
    await (await import('expo-file-system/legacy')).deleteAsync(uri, { idempotent: true });
  },
  async makeDirectory(uri) {
    await (await import('expo-file-system/legacy')).makeDirectoryAsync(uri, { intermediates: true });
  },
  async copy(from, to) {
    await (await import('expo-file-system/legacy')).copyAsync({ from, to });
  },
};

/** `cache` の添付の写しを片付ける（`removeAttachmentCacheCopies`） */
export function removeAttachmentCopies(): Promise<void> {
  return removeAttachmentCacheCopies(attachmentShareDeps);
}
