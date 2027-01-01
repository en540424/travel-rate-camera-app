/**
 * 添付の追加（PP-07・W-17）。`mode=image`：題名を決めて写真を選ぶ（大きい写真は保存の前に小さくする。小さくできない時はそのまま。上限を超える画像は断る）か、その場で撮る（Web には出さない。旅行の合計の残りが少ない時は開かない。撮ったのに足せなかった 1 枚は、この画面が消えるまでは追加をやり直せる）。`mode=url`：題名と https の URL を入れて足す。
 * 状態・入力の検査・上限の判断・部品の出し分けは `lib/proplus/attachments-screen-core.ts`、URL の保存の入力は `attachments-ops-core.ts`、画像の追加は
 * `hooks/use-attachment-image-add.ts`（画像を選ぶ → ファイルを置く → 行を足して保存。置く・消す手順は engine の `addAttachmentFile`）、PDF・ファイル（`mode=file`。部品がある時だけ）は
 * `hooks/use-attachment-document-add.ts`（選ぶ → 題名はファイル名が入る → 追加。`cache` の写しは追加の後・断った後・画面を離れた後に消す）、結果から「戻る・残って理由を出す」と
 * 二重の押下は `lib/proplus/screen-flow-core.ts`。この画面は描くだけで、`access` は案内の部品へ渡すだけ・`apply` の結果は読まない（静的テストで固定）。
 * - 見るだけ（`read_only`）が直接開いた時は、フォームを出さず閲覧のみの案内だけ（`denied`）
 * - 追加は、**開いた時の旅行**へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）
 * - H-X25 5-B：経路の引数 `tripId` があれば、追加はその旅行（終了した旅行でもよい。使用中の旅行・「終了」は変えない）。形が違う・消えた旅行は「旅行が見つかりません」
 *   （使用中の旅行へ落とさない）。使用中と違う旅行へ追加する時は、上に「旅行『…』を開いています」。旅行の行は読むだけ（`useOpenedTrip`）。
 *   URL の追加も画像の追加（`useAttachmentImageAdd`）も、保存先・保存の時の旅行の確かめ（`requireTripId`）・戻り先は、同じ開いた旅行
 * - PP-07：経路の引数 `owner=<種類>:<id>` があれば、その予定・メモ・項目へ足す。持ち主が正しくない・消えた・旅行と合わない時は「付ける先が見つかりません」
 *   （旅行の添付へ落とさない）。保存に使う持ち主は、状態を決める関数が返した `state.owner` だけ
 * 題名・URL・選んだ画像をログへ出さない。
 */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { FeatureCard } from '@/components/domain/FeatureHead';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { documentAddAvailable, useAttachmentDocumentAdd } from '@/hooks/use-attachment-document-add';
import { cameraAddAvailable, useAttachmentImageAdd } from '@/hooks/use-attachment-image-add';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useNoContract, useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { notAddedShown } from '@/lib/proplus/draft-notice-core';
import { attachmentOwnerKey, ownerFallbackParams, parseRouteOwner, resolveAttachmentTarget } from '@/lib/proplus/attachment-owner-core';
import { buildSaveUrlOp } from '@/lib/proplus/attachments-ops-core';
import {
  applyAttachmentPatch, ATTACHMENT_KIND_KEYS, ATTACHMENT_WRITE_NOTICE_KEYS, attachmentAddControls, attachmentBlockParams, attachmentFileMaxMb, attachmentLimitView, formatMegabytes,
  checkAttachmentDraft, EMPTY_ATTACHMENT_DRAFT, parseAddMode, resolveAttachmentEdit, cameraSpaceMessage, holdsShot, keptShotKey,
  type AttachmentAddMode, type AttachmentDraft,
  sameAttachmentDraft,
} from '@/lib/proplus/attachments-screen-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, settleOpenedPin, type OpenedPin, type OpenedTripBanner,
} from '@/lib/proplus/opened-trip-core';
import type { PickedDocument } from '@/lib/proplus/attachments-file-core';
import type { AttachmentOwner } from '@/lib/proplus/proplus-v2-core';
import { useTripStore } from '@/stores/trip-store';
import { formatDisplayNumberText } from '@/utils/format';

const KEYBOARD_BAR_ID = 'proplus-attachments-add';

export default function AttachmentAddScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { mode, tripId: tripParam, owner: ownerParam } = useLocalSearchParams<{ mode?: string; tripId?: string | string[]; owner?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：追加の旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ
  const route = parseRouteTripId(tripParam);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。起動の直後で未決定なら、最初に決まった旅行。
  // 固定は経路の引数と組で持ち（`OpenedPin`）、開いたままで経路の引数が変わったら固定を捨てて作り直す（`settleOpenedPin`）。
  // 保存先 `openedTripId` は、毎回この描画の経路の引数から得た値。フォームの `key` にも同じ鍵を使い、未保存の下書きも捨てる。形は notes-edit.tsx と同じ
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  // 追加の欄に何か入れた時の印（契約が切れても、入力のあるフォームは畳まない）。フォームの `key` と同じく、種類・持ち主の引数・旅行の組で持ち、
  // どれかが替わったら消す（元の経路へ戻っても、空のフォームを出し直さない）
  const draftKey = `${mode ?? 'image'}:${String(ownerParam)}:${settledPin.key}`;
  const [typedKey, setTypedKey] = useState<string | null>(null);
  if (typedKey !== null && typedKey !== draftKey) setTypedKey(null);
  // 戻り先（一覧を経ずに直接開かれた時だけ使う）にも経路の旅行を持たせる（URL の追加の流れも、画像の追加の流れも）
  const ownerRoute = parseRouteOwner(ownerParam);
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });
  const imageAdd = useAttachmentImageAdd({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });
  const documentAdd = useAttachmentDocumentAdd({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });
  const target = resolveAttachmentTarget({ state: data, route, ownerRoute });
  const state = resolveAttachmentEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, openedGate: opened.gate, attachmentId: null, attachments: data.attachments, deleting: flow.deleting, target,
    // 写真・ファイルを選んでいる・追加している間は、題が始めのままでも畳まない
    keepDraft: typedKey === draftKey || imageAdd.busy || holdsShot(imageAdd.keptKey, parseAddMode(mode, documentAddAvailable()), openedTripId, target) || documentAdd.busy,
  });
  // 追加のフォームでなくなった（外れた）ら、下書きは無いので印も消す
  if (typedKey !== null && state.kind !== 'create') setTypedKey(null);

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
    case 'tripNotFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
        </ScrollView>
      );
    case 'ownerNotFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.attachments.error.ownerNotFound')}</Notice>
        </ScrollView>
      );
    case 'notFound':
    case 'detail':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
    case 'create':
      return <AttachmentAddForm key={`${mode ?? 'image'}:${attachmentOwnerKey(state.owner)}:${settledPin.key}`} addMode={parseAddMode(mode, documentAddAvailable())} tripId={state.tripId} owner={state.owner} banner={opened.banner} flow={flow} imageAdd={imageAdd} editable={state.editable !== false} onTyped={(dirty) => setTypedKey(dirty ? draftKey : null)} documentAdd={documentAdd} />;
  }
}

type FormProps = {
  addMode: AttachmentAddMode;
  /** この追加の旅行（開いた時の旅行） */
  tripId: number;
  /** この追加の持ち主（状態を決める関数が返した値） */
  owner: AttachmentOwner;
  /** 経路で開いた旅行の案内（使用中と違う旅行へ追加する時だけ「旅行『…』を開いています」） */
  banner: OpenedTripBanner;
  flow: ApplyFlow;
  imageAdd: ReturnType<typeof useAttachmentImageAdd>;
  /** 偽は、追加の途中で書けなくなって残した下書き */
  editable: boolean;
  /** 欄に値を入れた・ファイルを選んだ */
  onTyped: (dirty: boolean) => void;
  documentAdd: ReturnType<typeof useAttachmentDocumentAdd>;
};

function AttachmentAddForm({ addMode, tripId, owner, banner, flow, imageAdd, editable, onTyped, documentAdd }: FormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data, saveUnknown } = useProPlusData();
  const openedBanner = openedTripBannerMessage(banner);
  const [draft, setDraft] = useState<AttachmentDraft>(() => (
    addMode === 'image' ? { title: t('proplus.attachments.image.defaultTitle'), url: '' } : EMPTY_ATTACHMENT_DRAFT
  ));

  // 開いた時の形（「何も打っていない」かを比べる）と、いちばん新しい下書き（描き直しを挟まずに入力が続いても、古い下書きと比べない）
  const [blank] = useState(draft);
  const latest = useRef(draft);

  // 選んだファイル（`cache` の写し）。画面を離れた後・選び直した後の写しは消す。離れた後に選んだ結果が届いた時も消す
  const [picked, setPicked] = useState<PickedDocument | null>(null);
  const pickedRef = useRef<PickedDocument | null>(null);
  const alive = useRef(true);
  const autoTitle = useRef<string | null>(null);
  const { release } = documentAdd;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (pickedRef.current !== null) release(pickedRef.current.uri);
    };
  }, [release]);

  const limit = attachmentLimitView(data.attachments, tripId, owner);
  const check = checkAttachmentDraft(draft, addMode);
  const busy = flow.busy || imageAdd.busy || documentAdd.busy;
  const controls = attachmentAddControls({ mode: addMode, editable, busy, draft, block: limit.block, picked: picked !== null });
  // 追加の途中で残した下書き：契約が無いと言い切れる間は、欄を文字だけにする（予定・場所と同じ。確認中・確かめられない間は欄の形を変えない）
  const plain = useNoContract();
  const set = (patch: Partial<AttachmentDraft>) => {
    latest.current = applyAttachmentPatch(latest.current, patch, controls.fieldsEditable);
    if (controls.fieldsEditable) onTyped(pickedRef.current !== null || !sameAttachmentDraft(latest.current, blank));
    setDraft((d) => applyAttachmentPatch(d, patch, controls.fieldsEditable));
  };

  function save() {
    if (!controls.saveEnabled) return;
    // 開いた時の旅行が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る）
    flow.run(buildSaveUrlOp({ tripId, owner, draft }), { leaveOnSuccess: true, requireTripId: tripId });
  }

  function pick() {
    if (!controls.saveEnabled) return;
    imageAdd.add({ tripId, owner, title: draft.title });
  }

  function shoot() {
    if (!controls.saveEnabled || cameraSpace !== null) return;
    imageAdd.capture({ tripId, owner, title: draft.title });
  }

  function addKept() {
    if (!controls.saveEnabled) return;
    imageAdd.retry({ tripId, owner, title: draft.title });
  }

  function pickFile() {
    if (controls.pickEnabled !== true) return;
    documentAdd.pick((file) => {
      if (!alive.current) return release(file.uri);
      if (pickedRef.current !== null) release(pickedRef.current.uri);
      pickedRef.current = file;
      setPicked(file);
      onTyped(true);
      // 題名は、人が打っていない時だけ、ファイル名にする
      if (latest.current.title === '' || latest.current.title === autoTitle.current) {
        autoTitle.current = file.title;
        set({ title: file.title });
      }
    });
  }

  function addFile() {
    if (!controls.saveEnabled || picked === null) return;
    documentAdd.add({ tripId, owner, title: draft.title }, picked, () => {
      pickedRef.current = null;
      setPicked(null);
    });
  }

  const camera = addMode === 'image' && cameraAddAvailable();
  const cameraSpace = camera ? cameraSpaceMessage(data.attachments, tripId, t) : null;
  const kept = camera && imageAdd.keptKey === keptShotKey(tripId, owner);
  const withName = (name: string, rest: string) => (name === '' ? rest : t('proplus.ui.listJoin', { a: name, b: rest }));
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
        {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
        {limit.block !== null && <Notice>{t(limit.blockKeys[limit.block], attachmentBlockParams(limit, limit.block))}</Notice>}
        {notAddedShown({ plain, busy, saveUnknown }) && <Notice>{t('proplus.edit.notAdded')}</Notice>}
        {/* 文字数は core と同じコードポイントで数える。RN の maxLength は UTF-16 の長さで数えて絵文字を早く止めるので使わない */}
        <FeatureCard feature="attachment" title={t('proplus.notes.field.title')}>
          <FormInput
            plain={plain}
            editable={controls.fieldsEditable}
            accessibilityLabel={t('proplus.notes.field.title')}
            value={draft.title}
            onChangeText={(v) => set({ title: v })}
            returnKeyType="done"
            inputAccessoryViewID={KEYBOARD_BAR_ID}
            error={check.titleOver ? counter(check.titleRemaining) : undefined}
          />
          {editable && !check.titleOver && <ThemedText style={pp.muted}>{counter(check.titleRemaining)}</ThemedText>}
        </FeatureCard>
        {controls.showUrlField && (
          <FormInput
            plain={plain}
            editable={controls.fieldsEditable}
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
        {editable && addMode === 'image' && <ThemedText style={pp.muted}>{t('proplus.attachments.image.hint', { maxMb: limit.imageMaxMb })}</ThemedText>}
        {editable && camera && <ThemedText style={pp.muted}>{t('proplus.attachments.image.cameraNote')}</ThemedText>}
        {editable && addMode === 'file' && <ThemedText style={pp.muted}>{t('proplus.attachments.file.hint', { maxMb: attachmentFileMaxMb() })}</ThemedText>}
        {/* 選んだ物：元のファイル名（長い時は折り返す。読み上げにも入る）・種類・大きさ */}
        {picked !== null && (
          <ThemedText style={pp.muted}>
            {withName(picked.name, t('proplus.ui.listJoin', { a: t(ATTACHMENT_KIND_KEYS[picked.kind]), b: t('proplus.attachments.row.size', { mb: formatDisplayNumberText(formatMegabytes(picked.byteSize)) }) }))}
          </ThemedText>
        )}
        {/* 追加に失敗した時は、入力を残したまま理由を出す */}
        <ProPlusError token={flow.errors}>{flow.errors}</ProPlusError>
        <ProPlusError token={imageAdd.errors}>{imageAdd.errors}</ProPlusError>
        <ProPlusError token={documentAdd.errors}>{documentAdd.errors}</ProPlusError>
        {editable && addMode === 'file' && picked === null && (
          <PrimaryButton title={t('proplus.attachments.file.pick')} onPress={pickFile} loading={documentAdd.busy} disabled={controls.pickEnabled !== true} />
        )}
        {editable && addMode === 'file' && picked !== null && (
          <>
            <PrimaryButton title={t(controls.saveLabel)} onPress={addFile} loading={documentAdd.busy} disabled={!controls.saveEnabled} />
            <GhostButton title={t('proplus.attachments.file.repick')} disabled={controls.pickEnabled !== true} onPress={pickFile} />
          </>
        )}
        {editable && addMode !== 'file' && (
          <PrimaryButton
            title={t(controls.saveLabel)}
            onPress={controls.showUrlField ? save : pick}
            loading={flow.busy || (imageAdd.busy && !imageAdd.capturing && !imageAdd.retrying)}
            disabled={!controls.saveEnabled}
          />
        )}
        {editable && cameraSpace !== null && limit.block === null && <Notice>{cameraSpace}</Notice>}
        {editable && camera && (
          <PrimaryButton title={t('proplus.attachments.image.camera')} onPress={shoot} loading={imageAdd.busy && imageAdd.capturing} disabled={!controls.saveEnabled || cameraSpace !== null} />
        )}
        {editable && kept && (
          <GhostButton title={t('proplus.attachments.image.retry')} onPress={addKept} disabled={!controls.saveEnabled} />
        )}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
