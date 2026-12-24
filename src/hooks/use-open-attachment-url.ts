/**
 * 添付の URL を外のアプリ（ブラウザー）で開く（W-17）。**判断は `lib/proplus/attachments-screen-core.ts` の `openHttpsUrl`**（https の URL として通らないものは開かない・
 * 開けない／失敗は結果で返す）。ここは `Linking` を渡して、結果の文を state に持つだけ。既存の URL を開く所（`plans.tsx`）と同じ `canOpenURL` → `openURL` の順。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。URL・結果をログへ出さない。
 */
import { useCallback, useState } from 'react';
import { Linking } from 'react-native';

import { useT } from '@/i18n';
import { openHttpsUrl, openOutcomeMessage } from '@/lib/proplus/attachments-screen-core';

export function useOpenAttachmentUrl() {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  // 失敗の回数（同じ文の 2 回目からも読み上げるため）
  const [failures, setFailures] = useState(0);

  const open = useCallback((url: string): void => {
    void openHttpsUrl({ canOpen: (u) => Linking.canOpenURL(u), open: (u) => Linking.openURL(u) }, url).then((outcome) => {
      const message = openOutcomeMessage(outcome, t);
      setError(message);
      if (message !== null) setFailures((n) => n + 1);
    });
  }, [t]);

  return { error, failures, open };
}
