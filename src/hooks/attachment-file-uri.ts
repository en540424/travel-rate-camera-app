/**
 * 添付の画像の表示用の場所（W-17）。保存してあるのは `attachments/<id>.<ext>` の相対パスだけ（絶対パスは保存しない：INV-17）なので、表示の時に
 * 保存の層の `layout` から組み直す。**組み直しは `attachment-files.ts` の `resolveAttachmentAbsPath`**（`proplus/attachments/` の直下の1つのファイルに収まらなければ null）。
 * Web・添付を置けない環境は null（画像を出さない）。URI・中身をログへ出さない。
 */
import { resolveAttachmentAbsPath } from '@/lib/proplus/attachment-files';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';

export function attachmentFileUri(relPath: string | null): string | null {
  return proPlusPlatform.attachmentsEnabled ? resolveAttachmentAbsPath(proPlusPlatform.layout, relPath) : null;
}
