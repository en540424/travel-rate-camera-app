/**
 * 保存してある添付のファイルを共有の窓へ渡す道具（`expo-sharing`。CSV の書き出しと同じ部品）。判断は `attachments-file-core.ts` の `shareAttachmentFile`。
 * 押された時にだけ読み込む。URI・題名をログへ出さない。
 */
import type { ShareFileDeps } from './attachments-file-core';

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
};
