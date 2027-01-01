/**
 * 持ち物・買い物の項目の追加・編集・削除（PP-05・PP-06・W-15）。状態・入力の検査・文字数の残り・部品の出し分け・保存の入力は
 * `lib/proplus/lists-screen-core.ts`・`lists-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下・「前面にある時だけ戻る」は
 * `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。メモの画面（`notes-edit.tsx`）と同じ形。
 * - 見るだけ（`read_only`）：入力欄を出さず、題名・内容・メモを**選んでコピーできる文字**として出す。保存・削除は出さない
 * - 削除を保存している間は、項目が一度「無い」状態になる。フォームを畳まず（`deleting`）、失敗した時に理由を出す
 * - 追加は、**開いた時の旅行**へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。別の旅行の項目を開いた時は、その旅行の名前を出す
 * - H-X25 5-B：経路の引数 `tripId` があれば、旅行ごとのリストの追加はその旅行（終了した旅行でもよい。使用中の旅行・「終了」は変えない）。形が違う・消えた旅行は「旅行が見つかりません」
 *   （使用中の旅行へ落とさない）。使用中と違う旅行へ追加する時は、上に「旅行『…』を開いています」。旅行の行は読むだけ（`useOpenedTrip`）。
 *   日常の買い物（旅行に属さない）は、経路の旅行に依らず今まで通り開ける（案内も出さない）
 */
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { FeatureCard } from '@/components/domain/FeatureHead';
import { AttachmentEntry } from '@/components/proplus/attachment-entry';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { PACKING_CATEGORIES, PROPLUS_LIMITS } from '@/config/proplus-limits';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useNoContract, useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { notAddedShown } from '@/lib/proplus/draft-notice-core';
import { applyReloadPatch, reloadedDraft } from '@/lib/proplus/edit-screen-common-core';
import { buildRemoveListOp, buildSaveListOp } from '@/lib/proplus/lists-ops-core';
import {
  applyListDraftPatch, checkListDraft, EMPTY_LIST_DRAFT, listEditFallback, listFormControls, listOtherTripNotice, liveListAttachmentCount,
  LISTS_WRITE_NOTICE_KEYS, noTripMessageKey, openListDraft, openListRow, PACKING_CATEGORY_KEYS, PACKING_PHASE_KEYS, parseListKind, parseListScope,
  placeChoices, resolveListEdit, rowPartTexts, selectedPlaceChoice,
  type ListActions, type ListDraft, type ListsWriteNotice,
  sameListDraft,
} from '@/lib/proplus/lists-screen-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, settleOpenedPin, type OpenedPin, type OpenedTripBanner,
} from '@/lib/proplus/opened-trip-core';
import type { ListKind, PackingPhase } from '@/lib/proplus/proplus-v2-core';
import { useTripStore } from '@/stores/trip-store';
import { color, featureColor, spacing } from '@/theme/tokens';

const KEYBOARD_BAR_ID = 'proplus-lists-edit';
const PHASES: readonly PackingPhase[] = ['before_departure', 'before_return'];

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function ListEditScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { id, kind, scope, tripId: tripParam } = useLocalSearchParams<{ id?: string; kind?: string; scope?: string; tripId?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：追加の旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ
  const route = parseRouteTripId(tripParam);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。起動の直後で未決定なら、最初に決まった旅行。
  // 固定は経路の引数と組で持ち（`OpenedPin`）、開いたままで経路の引数が変わったら固定を捨てて作り直す（`settleOpenedPin`。案内・題は旅行B・保存先は最初の旅行A、にならない）。
  // 保存先 `openedTripId` は、毎回この描画の経路の引数から得た値。フォームの `key` にも同じ鍵を使い、未保存の下書きも捨てる。形は notes-edit.tsx と同じ
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  // 追加の欄に何か入れた時の固定（契約が切れても、入力のあるフォームは畳まない）
  const [typedPin, setTypedPin] = useState<OpenedPin | null>(null);
  // 経路が別の旅行へ替わったら、入力の印も消す（元の経路へ戻っても、空のフォームを出し直さない）
  if (typedPin !== null && typedPin.key !== settledPin.key) setTypedPin(null);
  // 流れ（門・忙しい印・理由・削除中の印）は、フォームを畳む側（この親）が持つ。削除を保存している間は項目が一度「無い」状態になるが、
  // `flow.deleting` を状態の決めへ渡してフォームを畳まず、失敗の理由を残す。戻り先（一覧を経ずに直接開かれた時だけ使う）にも経路の旅行を持たせる（`listEditFallback` の `route`）
  const flow = useApplyFlow({ fallback: listEditFallback({ itemId: id ?? null, kind: parseListKind(kind), scope: parseListScope(scope), items: data.listItems, route }) });
  const state = resolveListEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, list: parseListKind(kind), scope: parseListScope(scope), tripId: openedTripId, openedGate: opened.gate,
    keepDraft: typedPin?.key === settledPin.key,
    itemId: id ?? null, items: data.listItems, deleting: flow.deleting,
  });
  // 追加のフォームでなくなった（外れた・編集へ替わった）ら、下書きは無いので印も消す
  if (typedPin !== null && !(state.kind === 'form' && state.mode === 'create')) setTypedPin(null);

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
          <Notice tone="danger">{t(LISTS_WRITE_NOTICE_KEYS[state.notice])}</Notice>
        </ScrollView>
      );
    case 'noTrip':
      return (
        <View style={pp.content}>
          <NoTripGuide messageKey={noTripMessageKey(true)} />
        </View>
      );
    case 'tripNotFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
        </ScrollView>
      );
    case 'notFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.lists.error.itemNotFound')}</Notice>
        </ScrollView>
      );
    case 'form':
      return (
        <ListEditForm
          key={`${id ?? 'new'}:${settledPin.key}`}
          itemId={id ?? null}
          mode={state.mode}
          list={state.list}
          tripId={state.tripId}
          activeTripId={activeTripId}
          editable={state.editable}
          actions={state.actions}
          notice={state.notice}
          banner={opened.banner}
          flow={flow}
          onTyped={(dirty) => setTypedPin(dirty ? settledPin : null)}
        />
      );
  }
}

type FormProps = {
  itemId: string | null;
  mode: 'create' | 'edit';
  list: ListKind;
  /** このフォームの項目の旅行（追加は開いた時の旅行・編集はその項目自身の旅行。日常の買い物は null） */
  tripId: number | null;
  activeTripId: number | null;
  editable: boolean;
  actions: ListActions;
  notice: ListsWriteNotice | null;
  /** 経路で開いた旅行の案内（旅行ごとのリストの追加の時だけ出す。編集は、その項目自身の旅行の案内〈`listOtherTripNotice`〉） */
  banner: OpenedTripBanner;
  flow: ApplyFlow;
  /** 欄・札で値を入れた */
  onTyped: (dirty: boolean) => void;
};

function ListEditForm({ itemId, mode, list, tripId, activeTripId, editable, actions, notice, banner, flow, onTyped }: FormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data, saveUnknown } = useProPlusData();

  // 開いた時の値（場所が消えて古い placeId が残っていれば、指定なしとして読む）。以後、項目の有無には依らない（削除の保存の間に一度「無い」になる）
  const [original, setOriginal] = useState<ListDraft | null>(() => openListDraft(itemId, data.listItems, data.places));
  const [draft, setDraft] = useState<ListDraft>(() => original ?? EMPTY_LIST_DRAFT);
  // いちばん新しい下書き。描き直しを挟まずに入力が続いても、印は古い下書きと比べない
  const latest = useRef(draft);
  // 見るだけの時に内容を文字で出すための行（開いた時の値。読み直した時は入れ直す）
  const [summary, setSummary] = useState(() => openListRow(itemId, data.listItems, data.places));

  // 何も直していない間にほかで直されたら、描画の中で保存済みの値へそろえる（古い下書きの保存で、後の直しを上書きしない）
  const reloaded = reloadedDraft({ mode, editable, busy: flow.busy, original, draft, stored: openListDraft(itemId, data.listItems, data.places) }, sameListDraft);
  if (reloaded !== null) {
    setOriginal(reloaded);
    setSummary(openListRow(itemId, data.listItems, data.places));
    setDraft((d) => applyReloadPatch(d, original, reloaded, sameListDraft));
  }

  const check = checkListDraft(list, draft);
  const places = useMemo(() => placeChoices(data.places), [data.places]);
  const controls = listFormControls({ mode, kind: list, editable, actions, busy: flow.busy, draft, original });
  // 追加の途中で残した下書き：契約が無いと言い切れる間は、欄を文字だけにする（予定・場所と同じ。確認中・確かめられない間は欄の形を変えない）
  const noContract = useNoContract();
  const plain = mode === 'create' && noContract;
  // 全部消して初めの形に戻ったら、残す下書きは無い
  const set = (patch: Partial<ListDraft>) => {
    latest.current = applyListDraftPatch(latest.current, patch, controls.fieldsEditable);
    if (mode === 'create' && controls.fieldsEditable) onTyped(!sameListDraft(latest.current, EMPTY_LIST_DRAFT));
    setDraft((d) => applyListDraftPatch(d, patch, controls.fieldsEditable));
  };

  // 別の旅行の項目を開いた時（id で直接）は、その旅行の名前を出す（終了した〈アーカイブ済み〉旅行でも名前を出す。旅行が消えていて名前を引けない時は名前なしの案内）
  const otherTrip = listOtherTripNotice({ formTripId: tripId, activeTripId, trips: useAllTripNames(tripId !== null && tripId !== activeTripId).trips });
  // 経路で旅行を開いた追加の画面は、上の案内（「旅行『…』を開いています」）を出す。日常の買い物（旅行を持たない）には出さない。同じ内容の他の旅行の案内は二重に出さない
  const openedBanner = mode === 'create' && tripId !== null ? openedTripBannerMessage(banner) : null;

  function save() {
    if (!controls.saveEnabled) return;
    // 追加は、開いた時の旅行が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る。日常の買い物は旅行に属さない）
    flow.run(buildSaveListOp({ itemId, kind: list, tripId, draft, places: data.places }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });
  }

  function remove() {
    if (itemId === null) return;
    const attached = liveListAttachmentCount(data.attachments, itemId);
    Alert.alert(
      t('proplus.lists.delete.title'),
      attached > 0 ? t('proplus.lists.delete.bodyAttachments', { count: attached }) : t('proplus.lists.delete.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.delete'), style: 'destructive', onPress: () => flow.run(buildRemoveListOp(itemId), { leaveOnSuccess: true, intent: 'delete' }) },
      ],
    );
  }

  const counter = (remaining: number) => (remaining >= 0 ? t('proplus.notes.counter.left', { count: remaining }) : t('proplus.notes.counter.over', { count: -remaining }));
  const selectedPlace = selectedPlaceChoice(draft.placeId, places);
  const packingCategory = PACKING_CATEGORIES.find((c) => c === draft.category);

  return (
    <>
      <ScrollView
        style={pp.screen}
        contentContainerStyle={pp.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive">
        <AccessNotice access={access} />
        {notice !== null && <Notice tone="danger">{t(LISTS_WRITE_NOTICE_KEYS[notice])}</Notice>}
        {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
        {otherTrip !== null && openedBanner === null && (
          <Notice>{otherTrip.name !== null ? t('proplus.lists.edit.otherTrip', { name: otherTrip.name }) : t('proplus.lists.edit.otherTripUnknown')}</Notice>
        )}
        {notAddedShown({ plain, busy: flow.busy, saveUnknown }) && <Notice>{t('proplus.edit.notAdded')}</Notice>}
        {controls.asText ? (
          <FeatureCard feature={list} title={t('proplus.lists.field.title')}>
            <ThemedText selectable style={{ fontWeight: '700', color: color.text }}>{draft.title}</ThemedText>
            {summary !== null && <ThemedText selectable style={pp.muted}>{joinSubParts(rowPartTexts(summary.parts, t), t)}</ThemedText>}
          </FeatureCard>
        ) : (
          <FeatureCard feature={list} title={t('proplus.lists.field.title')}>
            {/* 文字数は core と同じコードポイントで数える。RN の maxLength は UTF-16 の長さで数えて絵文字を早く止めるので使わない */}
            <FormInput
              plain={plain}
              editable={controls.fieldsEditable}
              accessibilityLabel={t('proplus.lists.field.title')}
              value={draft.title}
              onChangeText={(v) => set({ title: v })}
              returnKeyType="done"
              inputAccessoryViewID={KEYBOARD_BAR_ID}
              error={check.titleOver ? counter(check.titleRemaining) : undefined}
            />
            {controls.showCounters && !check.titleOver && <ThemedText style={pp.muted}>{counter(check.titleRemaining)}</ThemedText>}
          </FeatureCard>
        )}
        {controls.showQuantity && (
          <FormInput
            plain={plain}
            editable={controls.fieldsEditable}
            label={t('proplus.lists.field.quantity')}
            accessibilityLabel={t('proplus.lists.field.quantity')}
            value={draft.quantityText}
            onChangeText={(v) => set({ quantityText: v })}
            keyboardType="number-pad"
            inputAccessoryViewID={KEYBOARD_BAR_ID}
            error={check.quantityInvalid ? t('proplus.lists.error.quantityInvalid', { max: PROPLUS_LIMITS.quantityMax }) : undefined}
          />
        )}
        {controls.showPackingFields && (
          <>
            <ThemedText style={[pp.h2, { color: featureColor[list].onSoft }]} accessibilityRole="header">{t('proplus.lists.field.category')}</ThemedText>
            {plain ? (
              <ThemedText>{packingCategory === undefined ? t('proplus.lists.category.none') : t(PACKING_CATEGORY_KEYS[packingCategory])}</ThemedText>
            ) : (
              <View style={pp.chips}>
                <Chip label={t('proplus.lists.category.none')} selected={draft.category === ''} disabled={!controls.fieldsEditable} onPress={() => set({ category: '' })} />
                {PACKING_CATEGORIES.map((c) => (
                  <Chip key={c} label={t(PACKING_CATEGORY_KEYS[c])} selected={draft.category === c} disabled={!controls.fieldsEditable} onPress={() => set({ category: c })} />
                ))}
              </View>
            )}
            <ThemedText style={[pp.h2, { color: featureColor[list].onSoft }]} accessibilityRole="header">{t('proplus.lists.field.phase')}</ThemedText>
            {plain ? (
              <ThemedText>{t(draft.phase === null ? 'proplus.lists.phase.none' : PACKING_PHASE_KEYS[draft.phase])}</ThemedText>
            ) : (
              <View style={pp.chips}>
                <Chip label={t('proplus.lists.phase.none')} selected={draft.phase === null} disabled={!controls.fieldsEditable} onPress={() => set({ phase: null })} />
                {PHASES.map((p) => (
                  <Chip key={p} label={t(PACKING_PHASE_KEYS[p])} selected={draft.phase === p} disabled={!controls.fieldsEditable} onPress={() => set({ phase: p })} />
                ))}
              </View>
            )}
          </>
        )}
        {controls.showShoppingFields && (
          <>
            <FormInput
              plain={plain}
              editable={controls.fieldsEditable}
              label={t('proplus.lists.field.category')}
              accessibilityLabel={t('proplus.lists.field.category')}
              value={draft.category}
              onChangeText={(v) => set({ category: v })}
              returnKeyType="done"
              inputAccessoryViewID={KEYBOARD_BAR_ID}
              error={check.categoryOver ? t('proplus.lists.error.categoryTooLong', { max: PROPLUS_LIMITS.shoppingCategoryMax }) : undefined}
            />
            {places.length > 0 && (
              <>
                <ThemedText style={[pp.h2, { color: featureColor[list].onSoft }]} accessibilityRole="header">{t('proplus.lists.field.place')}</ThemedText>
                {plain ? (
                  <ThemedText>{places.find((p) => p.id === selectedPlace)?.name ?? t('proplus.lists.place.none')}</ThemedText>
                ) : (
                  <View style={pp.chips}>
                    <Chip label={t('proplus.lists.place.none')} selected={selectedPlace === null} disabled={!controls.fieldsEditable} onPress={() => set({ placeId: null })} />
                    {places.map((p) => (
                      <Chip key={p.id} label={p.name} selected={selectedPlace === p.id} disabled={!controls.fieldsEditable} onPress={() => set({ placeId: p.id })} />
                    ))}
                  </View>
                )}
              </>
            )}
          </>
        )}
        {controls.showMemo && (controls.asText ? (
          <View style={{ gap: spacing.xs }}>
            <ThemedText style={pp.muted}>{t('proplus.lists.field.memo')}</ThemedText>
            <ThemedText selectable>{draft.memo}</ThemedText>
          </View>
        ) : (
          <>
            <FormInput
              plain={plain}
              editable={controls.fieldsEditable}
              label={t('proplus.lists.field.memo')}
              accessibilityLabel={t('proplus.lists.field.memo')}
              value={draft.memo}
              onChangeText={(v) => set({ memo: v })}
              multiline
              textAlignVertical="top"
              inputStyle={{ minHeight: 100 }}
              inputAccessoryViewID={KEYBOARD_BAR_ID}
              error={check.memoOver ? counter(check.memoRemaining) : undefined}
            />
            {controls.showCounters && !check.memoOver && <ThemedText style={pp.muted}>{counter(check.memoRemaining)}</ThemedText>}
          </>
        ))}
        {/* 保存・削除に失敗した時は、入力を残したまま理由を出す（この部品は削除の保存の間も畳まれない） */}
        <ProPlusError quiet={notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
        {controls.showSave && <PrimaryButton title={t(controls.saveLabel)} onPress={save} loading={flow.busy} disabled={!controls.saveEnabled} />}
        <AttachmentEntry ownerType="listItem" ownerId={itemId} daily={tripId === null} locked={flow.busy} />
        {controls.showDelete && <GhostButton title={t('proplus.lists.delete.button')} tone="danger" disabled={!controls.deleteEnabled} onPress={remove} />}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
