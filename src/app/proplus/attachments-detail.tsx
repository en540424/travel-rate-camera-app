/**
 * 添付の詳細（PP-07・W-17）：開く（URL は外のアプリで・画像はこの画面の中で・PDF とファイルは共有の窓で。ファイルの中身はこの画面で描かない。
 * 表示の部品が在る組み立てでは、PDF を iOS の Quick Look で全画面に見られる）・削除。検索の行・一覧の行から `id` で開く。
 * 状態（`notFound`・別の旅行・権限）・開く先の判断・削除の確認の文は `lib/proplus/attachments-screen-core.ts`、削除の保存の入力は `attachments-ops-core.ts`
 * （ファイルは保存できた後で消す：INV-17。消せなくても行は戻さない）、URL を開く手順は `hooks/use-open-attachment-url.ts`（https の URL だけ開く）、
 * 結果から「戻る・残って理由を出す」は `lib/proplus/screen-flow-core.ts`。この画面は描くだけで、`access` は案内の部品へ渡すだけ・`apply` の結果は読まない（静的テストで固定）。
 * - 削除を保存している間は、添付が一度「無い」状態になる。画面を畳まず（`deleting`）、失敗した時に理由を出す
 * - 見るだけ（`read_only`）では削除が出ない（開くことはできる）
 * - 別の旅行の添付を開いた時（検索から来た時を含む）は、その旅行の名前の案内を出す
 * - H-X25 5-B：経路の引数 `tripId`（一覧が開いている旅行を付けて来る）は、**削除の後の戻り先**（開いている旅行の一覧）にだけ使う。添付は `id` で開くので、
 *   常にその添付自身の旅行（終了した旅行でもよい）を出し、経路の引数の形が違っても・旅行が消えていても開く（編集は旅行の行の読み込みを見ない）
 * 題名・URL・画像の場所をログへ出さない。
 */
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { attachmentFileUri } from '@/hooks/attachment-file-uri';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useOpenAttachmentFile } from '@/hooks/use-open-attachment-file';
import { useOpenAttachmentUrl } from '@/hooks/use-open-attachment-url';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { buildRemoveAttachmentOp } from '@/lib/proplus/attachments-ops-core';
import {
  ATTACHMENT_DELETE_KEYS, ATTACHMENT_WRITE_NOTICE_KEYS, attachmentOtherTripNotice, buildAttachmentDetail, resolveAttachmentEdit,
  type AttachmentActions, type AttachmentsWriteNotice,
} from '@/lib/proplus/attachments-screen-core';
import { initialOpenedPin, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin } from '@/lib/proplus/opened-trip-core';
import type { Attachment } from '@/lib/proplus/proplus-v2-core';
import { useTripStore } from '@/stores/trip-store';
import { featureColor } from '@/theme/tokens';
import { formatDisplayNumberText } from '@/utils/format';

export default function AttachmentDetailScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { id, tripId: tripParam } = useLocalSearchParams<{ id?: string; tripId?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：削除の後の戻り先（開いている旅行の一覧）と、固定の鍵に使う。旅行の行は読まない（添付は id で開く＝その添付自身の旅行）。形は notes-edit.tsx と同じ
  const route = parseRouteTripId(tripParam);
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  // 流れ（門・忙しい印・理由・削除中の印）は、画面を畳む側（この親）が持つ。削除を保存している間は添付が一度「無い」状態になるが、
  // `flow.deleting` を状態の決めへ渡して畳まず、失敗の理由を残す。戻り先（一覧を経ずに直接開かれた時だけ使う）にも経路の旅行を持たせる
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: routeTripParams(route) } });
  // `id` が無い（直接開かれた）時は、空の追加フォームにせず `notFound`（空の id は、どの添付にも一致しない）
  const state = resolveAttachmentEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, attachmentId: id ?? '', attachments: data.attachments, deleting: flow.deleting,
  });

  switch (state.kind) {
    case 'hidden':
      return null;
    case 'loading':
      return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
    case 'blocked':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} blocked={state.reason} /></ScrollView>;
    case 'upsell':
    case 'denied':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
    case 'writeBlocked':
    case 'create':
    case 'ownerNotFound':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
    case 'noTrip':
      return (
        <View style={pp.content}>
          <NoTripGuide />
        </View>
      );
    case 'notFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.attachments.error.notFound')}</Notice>
        </ScrollView>
      );
    case 'detail':
      return <AttachmentDetail key={`${state.attachment.id}:${settledPin.key}`} attachment={state.attachment} activeTripId={activeTripId} actions={state.actions} notice={state.notice} flow={flow} />;
  }
}

type DetailProps = {
  attachment: Attachment;
  activeTripId: number | null;
  actions: AttachmentActions;
  notice: AttachmentsWriteNotice | null;
  flow: ApplyFlow;
};

function AttachmentDetail({ attachment, activeTripId, actions, notice, flow }: DetailProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data } = useProPlusData();
  const detail = buildAttachmentDetail(attachment, actions, { state: data });
  const urlOpener = useOpenAttachmentUrl();
  const openUrl = detail.openUrl;
  const imageUri = attachmentFileUri(detail.imageRelPath);
  const fileOpener = useOpenAttachmentFile();
  const fileUri = attachmentFileUri(detail.fileRelPath);
  // 「PDFを見る」は、PDF で表示の部品が在る時だけ（無ければ null）
  const previewPdf = attachment.kind === 'pdf' ? fileOpener.preview : null;
  // 別の旅行の添付を開いた時（id で直接・検索から）は、その旅行の名前を出す（終了した旅行でも名前を出す。消えた旅行は名前なし）
  const otherTrip = attachmentOtherTripNotice({ formTripId: attachment.tripId, activeTripId, trips: useAllTripNames(attachment.tripId !== activeTripId).trips });

  function remove() {
    Alert.alert(t(ATTACHMENT_DELETE_KEYS.title), t(ATTACHMENT_DELETE_KEYS.body), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: () => flow.run(buildRemoveAttachmentOp(attachment.id), { leaveOnSuccess: true, intent: 'delete' }) },
    ]);
  }

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {notice !== null && <Notice tone="danger">{t(ATTACHMENT_WRITE_NOTICE_KEYS[notice])}</Notice>}
      {otherTrip !== null && (
        <Notice>{otherTrip.name !== null ? t('proplus.attachments.detail.otherTrip', { name: otherTrip.name }) : t('proplus.attachments.detail.otherTripUnknown')}</Notice>
      )}
      <ThemedText selectable style={{ fontWeight: '700', color: featureColor.attachment.onSoft }}>{attachment.title}</ThemedText>
      <ThemedText style={pp.muted}>{t(detail.kindKey)}</ThemedText>
      {detail.ownerKey !== null && <ThemedText style={pp.muted}>{t(detail.ownerKey, detail.ownerParams)}</ThemedText>}
      {detail.sizeMb !== null && <ThemedText style={pp.muted}>{t('proplus.attachments.row.size', { mb: formatDisplayNumberText(detail.sizeMb) })}</ThemedText>}
      {detail.urlText !== null && <ThemedText selectable>{detail.urlText}</ThemedText>}
      {detail.openRefused && <Notice tone="danger">{t('proplus.attachments.error.openRefused')}</Notice>}
      {detail.imageRelPath !== null && (imageUri !== null
        ? <Image source={{ uri: imageUri }} style={{ width: '100%', height: 320 }} contentFit="contain" accessible accessibilityLabel={attachment.title} />
        : <Notice>{t('proplus.attachments.detail.imageUnavailable')}</Notice>)}
      {urlOpener.error !== null && <ProPlusError token={urlOpener.failures}>{urlOpener.error}</ProPlusError>}
      {openUrl !== null && <PrimaryButton title={t('proplus.attachments.detail.open')} onPress={() => urlOpener.open(openUrl)} />}
      {fileOpener.error !== null && <ProPlusError token={fileOpener.failures}>{fileOpener.error}</ProPlusError>}
      {fileUri !== null && previewPdf !== null && <PrimaryButton title={t('proplus.attachments.detail.viewPdf')} onPress={() => previewPdf(fileUri, attachment)} />}
      {fileUri !== null && previewPdf !== null && <GhostButton title={t('proplus.attachments.detail.openFile')} onPress={() => fileOpener.open(fileUri, attachment)} />}
      {fileUri !== null && previewPdf === null && <PrimaryButton title={t('proplus.attachments.detail.openFile')} onPress={() => fileOpener.open(fileUri, attachment)} />}
      {/* 削除に失敗した時は、理由を出して残る（この部品は削除の保存の間も畳まれない） */}
      <ProPlusError quiet={notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
      {detail.canDelete && <GhostButton title={t(ATTACHMENT_DELETE_KEYS.button)} tone="danger" disabled={flow.busy} onPress={remove} />}
    </ScrollView>
  );
}
