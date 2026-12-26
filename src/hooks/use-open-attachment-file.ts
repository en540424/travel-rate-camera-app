/**
 * 添付の PDF・ファイルを共有の窓で開く（PP-07）。**判断は `lib/proplus/attachments-file-core.ts` の `shareAttachmentFile`**。ここは道具を渡して、
 * 結果の文を state に持つだけ。窓が開いている間の 2 回目の押下は捨てる。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。URI・結果をログへ出さない。
 */
import { useCallback, useRef, useState } from 'react';

import { useT } from '@/i18n';
import { attachmentShareDeps } from '@/lib/proplus/attachment-share';
import { SHARE_FILE_ERROR_KEYS, shareAttachmentFile } from '@/lib/proplus/attachments-file-core';
import { ATTACHMENT_KIND_KEYS } from '@/lib/proplus/attachments-screen-core';
import type { Attachment } from '@/lib/proplus/proplus-v2-core';
import { createBusyGate } from '@/lib/proplus/screen-flow-core';

export function useOpenAttachmentFile() {
  const t = useT();
  const gate = useRef(createBusyGate());
  const [error, setError] = useState<string | null>(null);
  // 失敗の回数（同じ文の 2 回目からも読み上げるため）
  const [failures, setFailures] = useState(0);

  const open = useCallback((uri: string, { id, relPath, title, kind }: Attachment): void => {
    if (!gate.current.enter()) return;
    void shareAttachmentFile(attachmentShareDeps, uri, { id, relPath, title, fallbackName: t(ATTACHMENT_KIND_KEYS[kind]) }).then((outcome) => {
      gate.current.exit();
      setError(outcome === 'shared' ? null : t(SHARE_FILE_ERROR_KEYS[outcome]));
      if (outcome !== 'shared') setFailures((n) => n + 1);
    });
  }, [t]);

  return { error, failures, open };
}
