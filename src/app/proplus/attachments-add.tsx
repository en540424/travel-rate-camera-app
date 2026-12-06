/**
 * 添付の追加（PP-07・W-17）。`mode=image`：題名を決めて写真を選ぶ（選んだ画像は**縮めずそのまま**保存。上限を超える画像は断る）。`mode=url`：題名と https の URL を入れて足す。
 * 状態・入力の検査・上限の判断・部品の出し分けは `lib/proplus/attachments-screen-core.ts`、URL の保存の入力は `attachments-ops-core.ts`、画像の追加は
 * `hooks/use-attachment-image-add.ts`（画像を選ぶ → ファイルを置く → 行を足して保存。置く・消す手順は engine の `addAttachmentFile`）、結果から「戻る・残って理由を出す」と
 * 二重の押下は `lib/proplus/screen-flow-core.ts`。この画面は描くだけで、`access` は案内の部品へ渡すだけ・`apply` の結果は読まない（静的テストで固定）。
 * - 見るだけ（`read_only`）が直接開いた時は、フォームを出さず閲覧のみの案内だけ（`denied`）
 * - 追加は、**開いた時の旅行**へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）
 * 題名・URL・選んだ画像をログへ出さない。
 */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useAttachmentImageAdd } from '@/hooks/use-attachment-image-add';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { buildSaveUrlOp } from '@/lib/proplus/attachments-ops-core';
import {
  applyAttachmentPatch, ATTACHMENT_BLOCK_KEYS, ATTACHMENT_WRITE_NOTICE_KEYS, attachmentAddControls, attachmentBlockParams, attachmentLimitView,
  checkAttachmentDraft, EMPTY_ATTACHMENT_DRAFT, parseAddMode, pinOpenedTripId, resolveAttachmentEdit,
  type AttachmentAddMode, type AttachmentDraft,
} from '@/lib/proplus/attachments-screen-core';
import { ROUTE_TRIP_NONE } from '@/lib/proplus/opened-trip-core';
import { useTripStore } from '@/stores/trip-store';

const KEYBOARD_BAR_ID = 'proplus-attachments-add';

export default function AttachmentAddScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）
  // 経路の引数 tripId（H-X25 5-B）は、この画面ではまだ読まない（none＝今まで通り、開いた時の使用中の旅行に固定する）。形は notes-edit.tsx と同じ
  const route = ROUTE_TRIP_NONE;
  const [openedTripId, setOpenedTripId] = useState<number | null>(() => pinOpenedTripId(null, activeTripId, route));
  const pinnedTripId = pinOpenedTripId(openedTripId, activeTripId, route);
  if (openedTripId === null && pinnedTripId !== null) setOpenedTripId(pinnedTripId);
  const flow = useApplyFlow({ fallback: '/proplus/attachments' });
  const imageAdd = useAttachmentImageAdd({ fallback: '/proplus/attachments' });
  const state = resolveAttachmentEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, attachmentId: null, attachments: data.attachments, deleting: flow.deleting,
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
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t(ATTACHMENT_WRITE_NOTICE_KEYS[state.notice])}</Notice>
        </ScrollView>
      );
    case 'noTrip':
      return (
        <View style={pp.content}>
          <NoTripGuide />
        </View>
      );
    case 'notFound':
    case 'detail':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
    case 'create':
      return <AttachmentAddForm key={mode ?? 'image'} addMode={parseAddMode(mode)} tripId={state.tripId} flow={flow} imageAdd={imageAdd} />;
  }
}

type FormProps = {
  addMode: AttachmentAddMode;
  /** この追加の旅行（開いた時の旅行） */
  tripId: number;
  flow: ApplyFlow;
  imageAdd: ReturnType<typeof useAttachmentImageAdd>;
};

function AttachmentAddForm({ addMode, tripId, flow, imageAdd }: FormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data } = useProPlusData();
  const [draft, setDraft] = useState<AttachmentDraft>(() => (
    addMode === 'image' ? { title: t('proplus.attachments.image.defaultTitle'), url: '' } : EMPTY_ATTACHMENT_DRAFT
  ));

  const limit = attachmentLimitView(data.attachments, tripId);
  const check = checkAttachmentDraft(draft, addMode);
  const controls = attachmentAddControls({ mode: addMode, editable: true, busy: flow.busy || imageAdd.busy, draft, block: limit.block });
  const set = (patch: Partial<AttachmentDraft>) => setDraft((d) => applyAttachmentPatch(d, patch, controls.fieldsEditable));

  function save() {
    if (!controls.saveEnabled) return;
    // 開いた時の旅行が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る）
    flow.run(buildSaveUrlOp({ tripId, draft }), { leaveOnSuccess: true, requireTripId: tripId });
  }

  function pick() {
    if (!controls.saveEnabled) return;
    imageAdd.add({ tripId, title: draft.title });
  }

  const counter = (remaining: number) => (remaining >= 0 ? t('proplus.notes.counter.left', { count: remaining }) : t('proplus.notes.counter.over', { count: -remaining }));

  return (
    <>
      <ScrollView
        style={pp.screen}
        contentContainerStyle={pp.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive">
        <AccessNotice access={access} />
        {limit.block !== null && <Notice>{t(ATTACHMENT_BLOCK_KEYS[limit.block], attachmentBlockParams(limit, limit.block))}</Notice>}
        {/* 文字数は core と同じコードポイントで数える。RN の maxLength は UTF-16 の長さで数えて絵文字を早く止めるので使わない */}
        <FormInput
          label={t('proplus.notes.field.title')}
          accessibilityLabel={t('proplus.notes.field.title')}
          value={draft.title}
          onChangeText={(v) => set({ title: v })}
          returnKeyType="done"
          inputAccessoryViewID={KEYBOARD_BAR_ID}
          error={check.titleOver ? counter(check.titleRemaining) : undefined}
        />
        {!check.titleOver && <ThemedText style={pp.muted}>{counter(check.titleRemaining)}</ThemedText>}
        {controls.showUrlField && (
          <FormInput
            label={t('proplus.attachments.field.url')}
            accessibilityLabel={t('proplus.attachments.field.url')}
            value={draft.url}
            onChangeText={(v) => set({ url: v })}
            placeholder={t('proplus.attachments.field.url.placeholder')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
            inputAccessoryViewID={KEYBOARD_BAR_ID}
            error={check.urlInvalid ? t('proplus.attachments.error.urlInvalid', { max: limit.urlMax }) : undefined}
          />
        )}
        {!controls.showUrlField && <ThemedText style={pp.muted}>{t('proplus.attachments.image.hint', { maxMb: limit.imageMaxMb })}</ThemedText>}
        {/* 追加に失敗した時は、入力を残したまま理由を出す */}
        {flow.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
        {imageAdd.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
        <PrimaryButton
          title={t(controls.saveLabel)}
          onPress={controls.showUrlField ? save : pick}
          loading={flow.busy || imageAdd.busy}
          disabled={!controls.saveEnabled}
        />
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
