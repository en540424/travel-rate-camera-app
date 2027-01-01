/**
 * PP-07：予定・メモ・リストの項目の編集画面の「添付 n件 ›」（設計 `design/pp07-owner-attachments-design-2026-12.md` §1・§2）。
 * 出すかの決めは `attachmentEntryView`（純粋関数）。画面は持ち主の種類と id だけを渡し、旅行は持ち主の行から引く。
 * ここは添付の一覧を開くだけ（読み書きはしない）。
 */
import { router } from 'expo-router';
import { useRef } from 'react';

import { FEATURE_ICONS } from '@/components/domain/feature-icons';
import { pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { SectionCard } from '@/components/ui/SectionCard';
import { SettingRow } from '@/components/ui/SettingRow';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import type { ItemOwner } from '@/lib/proplus/attachment-owner-core';
import { attachmentEntryView } from '@/lib/proplus/attachments-screen-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { useProPlusStore } from '@/stores/proplus-store';
import { featureColor } from '@/theme/tokens';

export function AttachmentEntry({ ownerType, ownerId, daily = false, locked }: {
  ownerType: ItemOwner['type'];
  /** まだ保存していない物（追加の画面）は null */
  ownerId: string | null;
  /** 日常の買い物（旅行を持たない） */
  daily?: boolean;
  /** 保存・削除の途中は押せない */
  locked: boolean;
}) {
  const t = useT();
  const access = useProPlusAccess();
  // `useProPlusData` は呼ばない（開いた時の読み直しが、画面の知らせを消すことがある）
  const loadStatus = useProPlusStore((s) => s.loadStatus);
  const deleteIncomplete = useProPlusStore((s) => s.deleteIncomplete);
  const saveUnknown = useProPlusStore((s) => s.saveUnknown);
  const data = useProPlusStore((s) => s.data);
  const tapGate = useRef(createTapGate(Date.now));
  const view = attachmentEntryView({ access, loadStatus, deleteIncomplete, saveUnknown, state: data, ownerType, ownerId, daily });
  if (view.kind === 'none') return null;
  if (view.kind === 'saveFirst') return <ThemedText style={pp.muted}>{t('proplus.attachments.saveFirst')}</ThemedText>;
  const open = () => {
    if (!tapGate.current.tap()) return;
    router.push({ pathname: '/proplus/attachments', params: view.params });
  };
  return (
    <SectionCard padding={0}>
      <SettingRow icon={{ name: FEATURE_ICONS.attachment, background: featureColor.attachment.strong }} label={t('proplus.attachments.title')} value={t('proplus.attachments.home.count', { count: view.count })} onPress={locked ? undefined : open} />
    </SectionCard>
  );
}
