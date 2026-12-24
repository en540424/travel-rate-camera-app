/**
 * PP-09-C の C1：「共有されたお店が ○ 件あります」。押すと確認の画面（`/proplus/import`）へ。0 件なら何も描かない。
 * 受け箱の中身は経路で渡さない（固定の値 `from=share` だけ）
 */
import { router } from 'expo-router';

import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useT } from '@/i18n';
import { useShareInboxStore } from '@/stores/share-inbox-store';

export function ShareInboxNotice({ query }: { query?: Record<string, string> }) {
  const t = useT();
  const count = useShareInboxStore((s) => s.items.length);
  if (count === 0) return null;
  return <SecondaryButton title={t('shareInbox.notice', { count })} onPress={() => router.push({ pathname: '/proplus/import', params: { ...query, from: 'share' } })} />;
}
