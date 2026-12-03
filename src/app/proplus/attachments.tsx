/**
 * 添付の一覧（PP-07・W-17）。使用中の旅行の添付を、作った順に出す。画像と URL を足せる（PDF・ファイルは `expo-document-picker` が入る Build の後：入口を出さない）。
 * 状態・行の見え方・上限の判断・権限ごとの出し分けは `lib/proplus/attachments-screen-core.ts`。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * store の `apply` は持たない・保存はしない（追加・削除は `attachments-add.tsx`・`attachments-detail.tsx`）。静的テストで固定：`proplus-static-sources.mjs`。
 * 見るだけ（`read_only`）では追加の入口が出ない（行を押して開くことはできる）。`upsell` では中身を出さず案内だけ。添付の題名・URL・ファイルをログへ出さない。
 */
import { router } from 'expo-router';
import { useRef } from 'react';
import { ScrollView, View } from 'react-native';

import { AccessNotice, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import {
  ATTACHMENT_BLOCK_KEYS, ATTACHMENT_WRITE_NOTICE_KEYS, attachmentBlockParams, attachmentsNoTripMessageKey, buildAttachmentsListView, resolveAttachmentsScreen,
} from '@/lib/proplus/attachments-screen-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { useTripStore } from '@/stores/trip-store';
import { formatDisplayNumberText } from '@/utils/format';

export default function AttachmentsScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));

  const screen = resolveAttachmentsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId: activeTrip?.id ?? null });

  if (screen.kind === 'hidden') return null;
  if (screen.kind === 'loading') {
    return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  }
  if (screen.kind === 'blocked') {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} blocked={screen.reason} /></ScrollView>;
  }
  if (screen.kind === 'upsell') {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
  }
  if (screen.kind === 'noTrip') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        <Notice>{t(attachmentsNoTripMessageKey(screen.editable))}</Notice>
        {/* 行き止まりにしない：旅行の一覧（選ぶ・作る）へ */}
        <SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />
      </ScrollView>
    );
  }

  const view = buildAttachmentsListView({ state: data, tripId: screen.tripId, actions: screen.actions });
  const openImageAdd = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/attachments-add', params: { mode: 'image' } });
  };
  const openUrlAdd = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/attachments-add', params: { mode: 'url' } });
  };
  const openDetail = (id: string) => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/attachments-detail', params: { id } });
  };

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {screen.notice !== null && <Notice tone="danger">{t(ATTACHMENT_WRITE_NOTICE_KEYS[screen.notice])}</Notice>}
      {activeTrip && <ThemedText style={pp.muted}>{t('proplus.attachments.subtitle', { name: activeTrip.name })}</ThemedText>}
      {view.showAdd && (
        <View style={pp.rowButtons}>
          <PrimaryButton title={t('proplus.attachments.add.image')} onPress={openImageAdd} disabled={view.addBlock !== null} style={{ flex: 1 }} />
          <PrimaryButton title={t('proplus.attachments.add.url')} onPress={openUrlAdd} disabled={view.addBlock !== null} style={{ flex: 1 }} />
        </View>
      )}
      {view.addBlock !== null && <Notice>{t(ATTACHMENT_BLOCK_KEYS[view.addBlock], attachmentBlockParams(view.limit, view.addBlock))}</Notice>}
      {view.empty !== null ? (
        <EmptyState title={t('proplus.attachments.empty.title')} body={view.empty === 'invite' ? t('proplus.attachments.empty.body') : t('proplus.attachments.empty.readOnly')} />
      ) : (
        <SectionCard>
          {view.rows.map((row) => (
            <Row
              key={row.attachment.id}
              title={row.attachment.title}
              sub={joinSubParts([
                t(row.kindKey),
                row.host,
                row.sizeMb !== null ? t('proplus.attachments.row.size', { mb: formatDisplayNumberText(row.sizeMb) }) : null,
                row.ownerKey !== null ? t(row.ownerKey) : null,
              ], t)}
              onPress={() => openDetail(row.attachment.id)}
            />
          ))}
        </SectionCard>
      )}
    </ScrollView>
  );
}
