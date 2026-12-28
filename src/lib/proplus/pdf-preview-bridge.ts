/**
 * PDF をアプリの中で見る部品（`modules/pdf-preview`）が在るかを調べる所（`document-picker-bridge.ts` と同じ考え）。
 * 在るのは、この部品を入れて組んだ iOS だけ。前の開発用アプリ・Android・Web では null（画面は「ほかのアプリで開く・共有」だけ）。
 * URI・題名をログへ出さない。
 */
import { Platform } from 'react-native';

import TabiratePdfPreview from '../../../modules/pdf-preview';

import type { PreviewPdfDeps } from './attachments-file-core';

/** PDF を出す道具（使えない環境では null） */
export function pdfPreviewBridge(): PreviewPdfDeps['preview'] | null {
  const native = Platform.OS === 'ios' ? TabiratePdfPreview : null;
  return native ? (uri, title) => native.preview(uri, title) : null;
}
