/**
 * 添付の PDF・ファイルを開く（PP-07）：共有の窓（`open`）と、部品が在る時だけ PDF をアプリの中で見る（`preview`。無ければ null）。
 * **判断は `lib/proplus/attachments-file-core.ts` の `shareAttachmentFile`・`previewAttachmentPdf`**。ここは道具を渡して、結果の文を state に持つだけ。
 * 門と失敗の文は 2 つで 1 つ：共有の窓が開いている間・表示を出している途中の押下は捨てる。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。URI・結果をログへ出さない。
 */
import { useCallback, useRef, useState } from 'react';

import { useT } from '@/i18n';
import { attachmentShareDeps } from '@/lib/proplus/attachment-share';
import { previewAttachmentPdf, SHARE_FILE_ERROR_KEYS, shareAttachmentFile, type PreviewPdfOutcome, type ShareFileOutcome } from '@/lib/proplus/attachments-file-core';
import { ATTACHMENT_KIND_KEYS } from '@/lib/proplus/attachments-screen-core';
import { pdfPreviewBridge } from '@/lib/proplus/pdf-preview-bridge';
import type { Attachment } from '@/lib/proplus/proplus-v2-core';
import { createBusyGate } from '@/lib/proplus/screen-flow-core';

export function useOpenAttachmentFile() {
  const t = useT();
  const gate = useRef(createBusyGate());
  const [error, setError] = useState<string | null>(null);
  // 失敗の回数（同じ文の 2 回目からも読み上げるため）
  const [failures, setFailures] = useState(0);

  const run = useCallback((job: () => Promise<ShareFileOutcome | PreviewPdfOutcome>): void => {
    if (!gate.current.enter()) return;
    void job().then((outcome) => {
      gate.current.exit();
      const failed = outcome === 'missing' || outcome === 'failed' ? outcome : null;
      setError(failed === null ? null : t(SHARE_FILE_ERROR_KEYS[failed]));
      if (failed !== null) setFailures((n) => n + 1);
    });
  }, [t]);

  const open = useCallback((uri: string, { id, relPath, title, kind }: Attachment): void => {
    run(() => shareAttachmentFile(attachmentShareDeps, uri, { id, relPath, title, fallbackName: t(ATTACHMENT_KIND_KEYS[kind]) }));
  }, [run, t]);

  const viewer = pdfPreviewBridge();
  const preview = viewer === null ? null : (uri: string, { id, relPath, title, kind }: Attachment): void => {
    run(() => previewAttachmentPdf({ ...attachmentShareDeps, preview: viewer }, uri, { id, relPath, title, fallbackName: t(ATTACHMENT_KIND_KEYS[kind]) }));
  };

  return { error, failures, open, preview };
}
