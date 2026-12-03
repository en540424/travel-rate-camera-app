/**
 * 旅行メモの追加・編集・削除（PP-04・W-14）。状態・入力の検査・文字数の残り・部品の出し分け・保存の入力は
 * `lib/proplus/notes-screen-core.ts`・`notes-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下・「前面にある時だけ戻る」は
 * `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * `apply` の結果（`.ok`）は読まない（静的テストで固定）。
 * - 見るだけ（`read_only`）：入力欄を出さず、題名・本文を**選んでコピーできる文字**として出す。保存・削除は出さない
 * - 削除を保存している間は、メモが一度「無い」状態になる。フォームを畳まず（`deleting`）、失敗した時に理由を出す
 * - 追加は、**開いた時の旅行**へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。他の旅行のメモを開いた時は、その旅行の名前を出す
 */
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { AccessNotice, Chip, joinSubParts, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useApplyFlow } from '@/hooks/use-apply-flow';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useTrips } from '@/hooks/use-trips';
import { useT } from '@/i18n';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { buildRemoveOp, buildSaveOp } from '@/lib/proplus/notes-ops-core';
import {
  applyDraftPatch, checkDraft, EMPTY_NOTE_DRAFT, eventChoices, liveAttachmentCount, noteFormControls, openNoteDraft, otherTripNotice,
  pinOpenedTripId, resolveNoteEdit, selectedEventChoice, WRITE_NOTICE_KEYS,
  type NoteActions, type NoteDraft, type NotesWriteNotice,
} from '@/lib/proplus/notes-screen-core';
import { useTripStore } from '@/stores/trip-store';
import { spacing } from '@/theme/tokens';

const KEYBOARD_BAR_ID = 'proplus-notes-edit';

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function NoteEditScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。起動の直後で未決定なら、最初に決まった旅行
  const [openedTripId, setOpenedTripId] = useState<number | null>(activeTripId);
  if (openedTripId === null && activeTripId !== null) setOpenedTripId(pinOpenedTripId(openedTripId, activeTripId));
  // 削除を保存している間は、メモが一度「無い」状態になる（失敗すると戻る）。その間もフォームを畳まず、失敗の理由を残す
  const [deleting, setDeleting] = useState(false);
  const state = resolveNoteEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, noteId: id ?? null, notes: data.notes, deleting,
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
    case 'noTrip':
      return (
        <View style={pp.content}>
          <Notice>{t('proplus.notes.pickTrip')}</Notice>
          <SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />
        </View>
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
          key={id ?? 'new'}
          noteId={id ?? null}
          mode={state.mode}
          tripId={state.tripId}
          activeTripId={activeTripId}
          editable={state.editable}
          actions={state.actions}
          notice={state.notice}
          onDeleting={setDeleting}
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
  onDeleting: (v: boolean) => void;
};

function NoteEditForm({ noteId, mode, tripId, activeTripId, editable, actions, notice, onDeleting }: FormProps) {
  const t = useT();
  const navigation = useNavigation();
  const access = useProPlusAccess();
  const { data, apply } = useProPlusData();
  const flow = useApplyFlow();
  const { loadTrips } = useTrips();

  // 開いた時の値（予定が消えて古い eventId が残っていれば、結びつけなしとして読む）。以後、メモの有無には依らない（削除の保存の間に一度「無い」になる）
  const [original] = useState<NoteDraft | null>(() => openNoteDraft(noteId, data.notes, data.events));
  const [draft, setDraft] = useState<NoteDraft>(() => original ?? EMPTY_NOTE_DRAFT);

  const check = checkDraft(draft);
  const choices = useMemo(() => eventChoices(data.events, tripId), [data.events, tripId]);
  const controls = noteFormControls({ mode, editable, actions, busy: flow.busy, draft, original });
  const set = (patch: Partial<NoteDraft>) => setDraft((d) => applyDraftPatch(d, patch, controls.fieldsEditable));

  // 他の旅行のメモを開いた時（id で直接）は、その旅行の名前を出す（名前を引けない〈アーカイブ済み〉時は名前なしの案内）
  const [trips, setTrips] = useState<{ id: number; name: string }[]>([]);
  const otherTrip = otherTripNotice({ formTripId: tripId, activeTripId, trips });
  const needTripName = otherTrip !== null;
  useEffect(() => {
    if (!needTripName) return;
    let alive = true;
    loadTrips().then((rows) => alive && setTrips(rows.map((r) => ({ id: r.id, name: r.name })))).catch(() => undefined);
    return () => { alive = false; };
  }, [needTripName, loadTrips]);

  function leave() {
    // 一覧を経ずに直接開かれた時（この Stack の最初の画面）は、一覧へ置き換える
    if (navigation.getState()?.index === 0) router.replace('/proplus/notes');
    else router.back();
  }

  function save() {
    if (!controls.saveEnabled) return;
    void flow.run(() => apply(buildSaveOp({ noteId, tripId, draft, events: data.events })), { leaveOnSuccess: true, onLeave: leave });
  }

  function remove() {
    if (noteId === null) return;
    const attached = liveAttachmentCount(data.attachments, noteId);
    Alert.alert(
      t('proplus.notes.delete.title'),
      attached > 0 ? t('proplus.notes.delete.bodyAttachments', { count: attached }) : t('proplus.notes.delete.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => void flow.run(() => apply(buildRemoveOp(noteId)), {
            leaveOnSuccess: true,
            onLeave: leave,
            onStart: () => onDeleting(true),
            onStay: () => onDeleting(false),
          }),
        },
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
        {otherTrip !== null && (
          <Notice>{otherTrip.name !== null ? t('proplus.notes.edit.otherTrip', { name: otherTrip.name }) : t('proplus.notes.edit.otherTripUnknown')}</Notice>
        )}
        {controls.asText ? (
          <View style={{ gap: spacing.xs }}>
            <ThemedText style={pp.muted}>{t('proplus.notes.field.title')}</ThemedText>
            <ThemedText selectable style={{ fontWeight: '700' }}>{draft.title}</ThemedText>
          </View>
        ) : (
          <>
            {/* 文字数は core と同じコードポイントで数える。RN の maxLength は UTF-16 の長さで数えて絵文字を早く止めるので使わない */}
            <FormInput
              label={t('proplus.notes.field.title')}
              accessibilityLabel={t('proplus.notes.field.title')}
              value={draft.title}
              onChangeText={(v) => set({ title: v })}
              placeholder={t('proplus.notes.field.title.placeholder')}
              returnKeyType="done"
              inputAccessoryViewID={KEYBOARD_BAR_ID}
              error={check.titleOver ? counter(check.titleRemaining) : undefined}
            />
            {controls.showCounters && !check.titleOver && <ThemedText style={pp.muted}>{counter(check.titleRemaining)}</ThemedText>}
          </>
        )}
        {controls.showBody && (controls.asText ? (
          <View style={{ gap: spacing.xs }}>
            <ThemedText style={pp.muted}>{t('proplus.notes.field.body')}</ThemedText>
            <ThemedText selectable>{draft.body}</ThemedText>
          </View>
        ) : (
          <>
            <FormInput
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
        <View style={[pp.rowButtons, { alignItems: 'center' }]}>
          <ThemedText style={{ flex: 1 }}>{t('proplus.notes.field.pinned')}</ThemedText>
          <Switch
            value={draft.pinned}
            onValueChange={(v) => set({ pinned: v })}
            disabled={!controls.fieldsEditable}
            accessibilityLabel={t('proplus.notes.field.pinned')}
          />
        </View>
        {choices.length > 0 && (
          <>
            <ThemedText style={pp.h2}>{t('proplus.notes.field.event')}</ThemedText>
            <View style={pp.chips}>
              <Chip label={t('proplus.notes.event.none')} selected={selectedEvent === null} onPress={() => set({ eventId: null })} />
              {choices.map((c) => (
                <Chip
                  key={c.id}
                  label={joinSubParts([t('date.monthDayWeekday', { month: c.month, day: c.day, weekday: t(WEEKDAY_SHORT_KEYS[c.weekday]) }), c.title], t)}
                  selected={selectedEvent === c.id}
                  onPress={() => set({ eventId: c.id })}
                />
              ))}
            </View>
          </>
        )}
        {/* 保存・削除に失敗した時は、入力を残したまま理由を出す（この部品は削除の保存の間も畳まれない） */}
        {flow.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
        {controls.showSave && <PrimaryButton title={t(controls.saveLabel)} onPress={save} loading={flow.busy} disabled={!controls.saveEnabled} />}
        {controls.showDelete && <GhostButton title={t('proplus.notes.delete.button')} tone="danger" disabled={!controls.deleteEnabled} onPress={remove} />}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
