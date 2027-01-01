/**
 * 旅行メモの追加・編集・削除（PP-04・W-14）。状態・入力の検査・文字数の残り・部品の出し分け・保存の入力は
 * `lib/proplus/notes-screen-core.ts`・`notes-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下・「前面にある時だけ戻る」は
 * `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * `apply` の結果（`.ok`）は読まない（静的テストで固定）。
 * - 見るだけ（`read_only`）：入力欄を出さず、題名・本文を**選んでコピーできる文字**として出す。保存・削除は出さない
 * - 削除を保存している間は、メモが一度「無い」状態になる。フォームを畳まず（`deleting`）、失敗した時に理由を出す
 * - 追加は、**開いた時の旅行**へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。他の旅行のメモを開いた時は、その旅行の名前を出す
 * - H-X25 5-B：経路の引数 `tripId` があれば、追加はその旅行（終了した旅行でもよい）。使用中の旅行・「終了」は変えない。形が違う・消えた旅行は「旅行が見つかりません」
 *   （使用中の旅行へ落とさない）。使用中と違う旅行へ追加する時は、上に「旅行『…』を開いています」。旅行の行は読むだけ（`useOpenedTrip`）
 */
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { FeatureCard } from '@/components/domain/FeatureHead';
import { AssistEntry } from '@/components/proplus/assist-entry';
import { AttachmentEntry } from '@/components/proplus/attachment-entry';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { NoteEventLink } from '@/components/proplus/trip-links';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useNoContract, useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { notAddedShown } from '@/lib/proplus/draft-notice-core';
import { buildRemoveOp, buildSaveOp } from '@/lib/proplus/notes-ops-core';
import {
  applyDraftPatch, applyReloadPatch, checkDraft, EMPTY_NOTE_DRAFT, eventChoices, liveAttachmentCount, noteFormControls, openNoteDraft, otherTripNotice,
  reloadedDraft, resolveNoteEdit, sameDraft, selectedEventChoice, WRITE_NOTICE_KEYS,
  type NoteActions, type NoteDraft, type NotesWriteNotice,
} from '@/lib/proplus/notes-screen-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin, type OpenedTripBanner, type RouteTripId,
} from '@/lib/proplus/opened-trip-core';
import { useTripStore } from '@/stores/trip-store';
import { color, featureColor, spacing } from '@/theme/tokens';

const KEYBOARD_BAR_ID = 'proplus-notes-edit';

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function NoteEditScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { id, tripId: tripParam } = useLocalSearchParams<{ id?: string; tripId?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：追加の旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ
  const route = parseRouteTripId(tripParam);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。起動の直後で未決定なら、最初に決まった旅行。
  // 固定は経路の引数と組で持ち（`OpenedPin`）、**開いたままで経路の引数が変わったら固定を捨てて作り直す**（`settleOpenedPin`。案内・題は旅行B・保存先は最初の旅行A、にならない）。
  // 保存先 `openedTripId` は、毎回この描画の経路の引数から得た値（古い state を使わない）。フォームの `key` にも同じ鍵を使い、未保存の下書きも捨てる
  // 限界（検品 小-4・実機では未確認）：開いたままの追加の画面で使用中の旅行が変わった時（起動の直後の未決定から決まる時を含む）、状態の決めの結果が一度変わり、フォームが一瞬畳まれて組み直される場合がある。
  // 保存先は固定した旅行のままで、別の旅行へは保存しない（変わるのは見え方だけ）。直すなら、フォームの親が持つ状態を固定の側へ寄せる
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  // 追加の欄に何か入れた時の固定（契約が切れても、入力のあるフォームは畳まない）
  const [typedPin, setTypedPin] = useState<OpenedPin | null>(null);
  // 経路が別の旅行へ替わったら、入力の印も消す（元の経路へ戻っても、空のフォームを出し直さない）
  if (typedPin !== null && typedPin.key !== settledPin.key) setTypedPin(null);
  // 流れ（門・忙しい印・理由・削除中の印）は、フォームを畳む側（この親）が持つ。削除を保存している間はメモが一度「無い」状態になるが、
  // `flow.deleting` を状態の決めへ渡してフォームを畳まず、失敗の理由を残す
  // 戻り先（一覧を経ずに直接開かれた時だけ使う）にも経路の旅行を持たせる（持たせないと、保存した後に使用中の旅行の一覧へ移り、足したメモが消えたように見える）
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/notes', params: routeTripParams(route) } });
  const state = resolveNoteEdit({
    keepDraft: typedPin?.key === settledPin.key,
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, openedGate: opened.gate, noteId: id ?? null, notes: data.notes, deleting: flow.deleting,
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
          <Notice tone="danger">{t(WRITE_NOTICE_KEYS[state.notice])}</Notice>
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
    case 'notFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.notes.error.notFound')}</Notice>
        </ScrollView>
      );
    case 'form':
      return (
        <NoteEditForm
          key={`${id ?? 'new'}:${settledPin.key}`}
          noteId={id ?? null}
          mode={state.mode}
          tripId={state.tripId}
          activeTripId={activeTripId}
          editable={state.editable}
          actions={state.actions}
          notice={state.notice}
          banner={opened.banner}
          route={route}
          flow={flow}
          onTyped={(dirty) => setTypedPin(dirty ? settledPin : null)}
        />
      );
  }
}

type FormProps = {
  noteId: string | null;
  mode: 'create' | 'edit';
  /** このフォームのメモの旅行（追加は開いた時の旅行・編集はそのメモ自身の旅行） */
  tripId: number;
  activeTripId: number | null;
  editable: boolean;
  actions: NoteActions;
  notice: NotesWriteNotice | null;
  /** 経路で開いた旅行の案内（追加の時だけ出す。編集は、そのメモ自身の旅行の案内〈`otherTripNotice`〉） */
  banner: OpenedTripBanner;
  /** 経路の旅行の指定（相手の画面へ引き継ぐ） */
  route: RouteTripId;
  flow: ApplyFlow;
  /** 欄・札で値を入れた */
  onTyped: (dirty: boolean) => void;
};

function NoteEditForm({ noteId, mode, tripId, activeTripId, editable, actions, notice, banner, route, flow, onTyped }: FormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data, saveUnknown } = useProPlusData();

  // 開いた時の値（予定が消えて古い eventId が残っていれば、結びつけなしとして読む）。以後、メモの有無には依らない（削除の保存の間に一度「無い」になる）
  const [original, setOriginal] = useState<NoteDraft | null>(() => openNoteDraft(noteId, data.notes, data.events));
  const [draft, setDraft] = useState<NoteDraft>(() => original ?? EMPTY_NOTE_DRAFT);
  // いちばん新しい下書き。描き直しを挟まずに入力が続いても、印は古い下書きと比べない
  const latest = useRef(draft);

  // 何も直していない間にほかで直されたら、描画の中で保存済みの値へそろえる（古い下書きの保存で、後の直しを上書きしない）
  const saved = openNoteDraft(noteId, data.notes, data.events);
  const reloaded = reloadedDraft({ mode, editable, busy: flow.busy, original, draft, stored: saved });
  if (reloaded !== null) {
    setOriginal(reloaded);
    setDraft((d) => applyReloadPatch(d, original, reloaded));
  }

  const check = checkDraft(draft);
  const choices = useMemo(() => eventChoices(data.events, tripId), [data.events, tripId]);
  const controls = noteFormControls({ mode, editable, actions, busy: flow.busy, draft, original });
  // 「AI で提案」は保存済みのメモだけ。直しかけは、今の保存済みの値と比べる（開いた時の値ではない）。保存の途中は出さない
  const stored = mode === 'edit' && editable && !flow.busy ? saved : null;
  const unsaved = stored !== null && !sameDraft(draft, stored);
  // 追加の途中で残した下書き：契約が無いと言い切れる間は、欄を文字だけにする（予定・場所と同じ。確認中・確かめられない間は欄の形を変えない）
  const noContract = useNoContract();
  const plain = mode === 'create' && noContract;
  // 全部消して初めの形に戻ったら、残す下書きは無い
  const set = (patch: Partial<NoteDraft>) => {
    latest.current = applyDraftPatch(latest.current, patch, controls.fieldsEditable);
    if (mode === 'create' && controls.fieldsEditable) onTyped(!sameDraft(latest.current, EMPTY_NOTE_DRAFT));
    setDraft((d) => applyDraftPatch(d, patch, controls.fieldsEditable));
  };

  // 他の旅行のメモを開いた時（id で直接）は、その旅行の名前を出す（終了した〈アーカイブ済み〉旅行でも名前を出す。旅行が消えていて名前を引けない時は名前なしの案内）
  const otherTrip = otherTripNotice({ formTripId: tripId, activeTripId, trips: useAllTripNames(tripId !== activeTripId).trips });
  // 経路で旅行を開いた追加の画面は、上の案内（「旅行『…』を開いています」）を出す。同じ内容の他の旅行の案内は二重に出さない
  const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;

  function save() {
    if (!controls.saveEnabled) return;
    // 追加は、開いた時の旅行が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る）
    flow.run(buildSaveOp({ noteId, tripId, draft, events: data.events }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });
  }

  function remove() {
    if (noteId === null) return;
    const attached = liveAttachmentCount(data.attachments, noteId);
    Alert.alert(
      t('proplus.notes.delete.title'),
      attached > 0 ? t('proplus.notes.delete.bodyAttachments', { count: attached }) : t('proplus.notes.delete.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.delete'), style: 'destructive', onPress: () => flow.run(buildRemoveOp(noteId), { leaveOnSuccess: true, intent: 'delete' }) },
      ],
    );
  }

  const counter = (remaining: number) => (remaining >= 0 ? t('proplus.notes.counter.left', { count: remaining }) : t('proplus.notes.counter.over', { count: -remaining }));
  const selectedEvent = selectedEventChoice(draft.eventId, choices);

  return (
    <>
      <ScrollView
        style={pp.screen}
        contentContainerStyle={pp.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive">
        <AccessNotice access={access} />
        {notice !== null && <Notice tone="danger">{t(WRITE_NOTICE_KEYS[notice])}</Notice>}
        {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
        {otherTrip !== null && openedBanner === null && (
          <Notice>{otherTrip.name !== null ? t('proplus.notes.edit.otherTrip', { name: otherTrip.name }) : t('proplus.notes.edit.otherTripUnknown')}</Notice>
        )}
        {notAddedShown({ plain, busy: flow.busy, saveUnknown }) && <Notice>{t('proplus.edit.notAdded')}</Notice>}
        {controls.asText ? (
          <FeatureCard feature="note" title={t('proplus.notes.field.title')}>
            <ThemedText selectable style={{ fontWeight: '700', color: color.text }}>{draft.title}</ThemedText>
          </FeatureCard>
        ) : (
          <FeatureCard feature="note" title={t('proplus.notes.field.title')}>
            {/* 文字数は core と同じコードポイントで数える。RN の maxLength は UTF-16 の長さで数えて絵文字を早く止めるので使わない */}
            <FormInput
              plain={plain}
              editable={controls.fieldsEditable}
              accessibilityLabel={t('proplus.notes.field.title')}
              value={draft.title}
              onChangeText={(v) => set({ title: v })}
              placeholder={t('proplus.notes.field.title.placeholder')}
              returnKeyType="done"
              inputAccessoryViewID={KEYBOARD_BAR_ID}
              error={check.titleOver ? counter(check.titleRemaining) : undefined}
            />
            {controls.showCounters && !check.titleOver && <ThemedText style={pp.muted}>{counter(check.titleRemaining)}</ThemedText>}
          </FeatureCard>
        )}
        {controls.showBody && (controls.asText ? (
          <View style={{ gap: spacing.xs }}>
            <ThemedText style={pp.muted}>{t('proplus.notes.field.body')}</ThemedText>
            <ThemedText selectable>{draft.body}</ThemedText>
          </View>
        ) : (
          <>
            <FormInput
              plain={plain}
              editable={controls.fieldsEditable}
              label={t('proplus.notes.field.body')}
              accessibilityLabel={t('proplus.notes.field.body')}
              value={draft.body}
              onChangeText={(v) => set({ body: v })}
              multiline
              textAlignVertical="top"
              inputStyle={{ minHeight: 160 }}
              inputAccessoryViewID={KEYBOARD_BAR_ID}
              error={check.bodyOver ? counter(check.bodyRemaining) : undefined}
            />
            {controls.showCounters && !check.bodyOver && <ThemedText style={pp.muted}>{counter(check.bodyRemaining)}</ThemedText>}
          </>
        ))}
        {plain ? (
          draft.pinned && <ThemedText>{t('proplus.notes.field.pinned')}</ThemedText>
        ) : (
          <View style={[pp.rowButtons, { alignItems: 'center' }]}>
            <ThemedText style={{ flex: 1 }}>{t('proplus.notes.field.pinned')}</ThemedText>
            <Switch
              value={draft.pinned}
              onValueChange={(v) => set({ pinned: v })}
              disabled={!controls.fieldsEditable}
              accessibilityLabel={t('proplus.notes.field.pinned')}
            />
          </View>
        )}
        {choices.length > 0 && (
          <>
            <ThemedText style={[pp.h2, { color: featureColor.note.onSoft }]} accessibilityRole="header">{t('proplus.notes.field.event')}</ThemedText>
            {plain ? (
              <ThemedText>{choices.find((c) => c.id === selectedEvent)?.title ?? t('proplus.notes.event.none')}</ThemedText>
            ) : (
              <View style={pp.chips}>
                <Chip label={t('proplus.notes.event.none')} selected={selectedEvent === null} disabled={!controls.fieldsEditable} onPress={() => set({ eventId: null })} />
                {choices.map((c) => (
                  <Chip
                    key={c.id}
                    label={joinSubParts([t('date.monthDayWeekday', { month: c.month, day: c.day, weekday: t(WEEKDAY_SHORT_KEYS[c.weekday]) }), c.title], t)}
                    selected={selectedEvent === c.id}
                    onPress={() => set({ eventId: c.id })}
                    disabled={!controls.fieldsEditable}
                  />
                ))}
              </View>
            )}
            <NoteEventLink noteId={noteId} eventId={selectedEvent} linkTripId={tripId} route={route} locked={flow.busy} />
          </>
        )}
        {/* 保存・削除に失敗した時は、入力を残したまま理由を出す（この部品は削除の保存の間も畳まれない） */}
        <ProPlusError quiet={notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
        {controls.showSave && <PrimaryButton title={t(controls.saveLabel)} onPress={save} loading={flow.busy} disabled={!controls.saveEnabled} />}
        <AttachmentEntry ownerType="note" ownerId={noteId} locked={flow.busy} />
        {stored !== null && noteId !== null && <AssistEntry consultTripId={tripId} use="note_tidy" noteId={noteId} noteBody={unsaved ? draft.body : undefined} />}
        {controls.showDelete && <GhostButton title={t('proplus.notes.delete.button')} tone="danger" disabled={!controls.deleteEnabled} onPress={remove} />}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
