/**
 * PP-09-C の C1：「共有されたお店が ○ 件あります」。押すと確認の画面（`/proplus/import`）へ。0 件なら何も描かない。
 * 受け箱の中身は経路で渡さない（固定の値 `from=share` だけ）
 */
import { router } from 'expo-router';
import { useRef } from 'react';

import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useT } from '@/i18n';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { useShareInboxStore } from '@/stores/share-inbox-store';

export function ShareInboxNotice({ query }: { query?: Record<string, string> }) {
  const t = useT();
  const count = useShareInboxStore((s) => s.items.length);
  // 続けて押しても、確認の画面は 1 枚
  const gate = useRef(createTapGate(Date.now));
  if (count === 0) return null;
  const open = () => {
    if (gate.current.tap()) router.push({ pathname: '/proplus/import', params: { ...query, from: 'share' } });
  };
  return <SecondaryButton title={t('shareInbox.notice', { count })} onPress={open} />;
}
