/**
 * 旅行メモの追加・編集・削除（PP-04・W-14）。状態・入力の検査・文字数の残り・保存できるかの決めは
 * `lib/proplus/notes-screen-core.ts`（純粋関数）。この画面は描くだけ。
 * 見るだけ（`read_only`）では入力欄を押せなくし、保存・削除を出さない。保存に失敗した時は入力を残して理由を出す（成功と見せない）。
 */
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { AccessNotice, Chip, joinSubParts, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { noteOps } from '@/lib/proplus/notes-ops-core';
import {
  canSubmitDraft, checkDraft, draftFromNote, EMPTY_NOTE_DRAFT, eventChoices, liveAttachmentCount, normalizeEventId, resolveNoteEdit,
  type NoteActions, type NoteDraft,
} from '@/lib/proplus/notes-screen-core';
import { useTripStore } from '@/stores/trip-store';

const KEYBOARD_BAR_ID = 'proplus-notes-edit';

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function NoteEditScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, loadStatus, deleteIncomplete } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  // 削除が保存された直後は、メモが無くなって画面が「見つかりません」に切り替わる。戻る動きの間に赤い案内を一瞬出さない
  const [deleting, setDeleting] = useState(false);
  const state = resolveNoteEdit({ access, loadStatus, deleteIncomplete, tripId: activeTrip?.id ?? null, noteId: id ?? null, notes: data.notes });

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
      if (deleting) return null;
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.notes.error.notFound')}</Notice>
        </ScrollView>
      );
    case 'form':
      return <NoteEditForm key={id ?? 'new'} noteId={id ?? null} tripId={state.tripId} editable={state.editable} actions={state.actions} onDeleting={setDeleting} />;
  }
}

function NoteEditForm({ noteId, tripId, editable, actions, onDeleting }: { noteId: string | null; tripId: number; editable: boolean; actions: NoteActions; onDeleting: (v: boolean) => void }) {
  const t = useT();
  const navigation = useNavigation();
  const access = useProPlusAccess();
  const { data, apply } = useProPlusData();
  const current = noteId ? data.notes.find((n) => n.id === noteId && n.deletedAt === null) ?? null : null;

  // 開いた時の値（予定が消えて古い eventId が残っていれば、結びつけなしとして読む）
  const [original] = useState<NoteDraft | null>(() => (current ? draftFromNote(current, data.events) : null));
  const [draft, setDraft] = useState<NoteDraft>(() => original ?? EMPTY_NOTE_DRAFT);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const check = checkDraft(draft);
  const choices = useMemo(() => eventChoices(data.events, tripId), [data.events, tripId]);
  const canSubmit = canSubmitDraft({ editable, saving, draft, original });
  const set = (patch: Partial<NoteDraft>) => setDraft((d) => ({ ...d, ...patch }));

  function leave() {
    // 一覧を経ずに直接開かれた時（この Stack の最初の画面）は、一覧へ置き換える
    if (navigation.getState()?.index === 0) router.replace('/proplus/notes');
    else router.back();
  }

  async function save() {
    if (!canSubmit) return;
    setSaving(true);
    setErrors([]);
    // eventId は毎回明示する（core の `updateNote` は渡さないと、消えた予定の古い値を検査して失敗する）
    const input = { title: draft.title, body: draft.body, pinned: draft.pinned, eventId: normalizeEventId(draft.eventId, data.events, tripId) };
    const r = current ? await apply(noteOps.update(current.id, input)) : await apply(noteOps.add({ tripId, ...input }));
    setSaving(false);
    if (!r.ok) {
      setErrors(r.errors); // 入力は残す
      return;
    }
    leave();
  }

  function remove() {
    if (!current) return;
    const attached = liveAttachmentCount(data.attachments, current.id);
    Alert.alert(
      t('proplus.notes.delete.title'),
      attached > 0 ? t('proplus.notes.delete.bodyAttachments', { count: attached }) : t('proplus.notes.delete.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            setErrors([]);
            onDeleting(true);
            const r = await apply(noteOps.remove(current.id));
            if (r.ok) leave();
            else {
              onDeleting(false);
              setErrors(r.errors);
            }
          },
        },
      ],
    );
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
        {/* 文字数は core と同じコードポイントで数える。RN の maxLength は UTF-16 の長さで数えて絵文字を早く止めるので使わない */}
        <FormInput
          label={t('proplus.notes.field.title')}
          value={draft.title}
          onChangeText={(v) => set({ title: v })}
          editable={editable}
          placeholder={t('proplus.notes.field.title.placeholder')}
          returnKeyType="done"
          inputAccessoryViewID={KEYBOARD_BAR_ID}
          error={check.titleOver ? counter(check.titleRemaining) : undefined}
        />
        {editable && !check.titleOver && <ThemedText style={pp.muted}>{counter(check.titleRemaining)}</ThemedText>}
        <FormInput
          label={t('proplus.notes.field.body')}
          value={draft.body}
          onChangeText={(v) => set({ body: v })}
          editable={editable}
          multiline
          textAlignVertical="top"
          inputStyle={{ minHeight: 160 }}
          inputAccessoryViewID={KEYBOARD_BAR_ID}
          error={check.bodyOver ? counter(check.bodyRemaining) : undefined}
        />
        {editable && !check.bodyOver && <ThemedText style={pp.muted}>{counter(check.bodyRemaining)}</ThemedText>}
        <View style={[pp.rowButtons, { alignItems: 'center' }]}>
          <ThemedText style={{ flex: 1 }}>{t('proplus.notes.field.pinned')}</ThemedText>
          <Switch value={draft.pinned} onValueChange={(v) => set({ pinned: v })} disabled={!editable} />
        </View>
        {choices.length > 0 && (
          <>
            <ThemedText style={pp.h2}>{t('proplus.notes.field.event')}</ThemedText>
            <View style={pp.chips}>
              <Chip label={t('proplus.notes.event.none')} selected={draft.eventId === null} onPress={() => editable && set({ eventId: null })} />
              {choices.map((c) => (
                <Chip
                  key={c.id}
                  label={joinSubParts([t('date.monthDayWeekday', { month: c.month, day: c.day, weekday: t(WEEKDAY_SHORT_KEYS[c.weekday]) }), c.title], t)}
                  selected={draft.eventId === c.id}
                  onPress={() => editable && set({ eventId: c.id })}
                />
              ))}
            </View>
          </>
        )}
        {/* 保存に失敗した時は、入力を残したまま理由を出す */}
        {errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
        {actions.save && <PrimaryButton title={current ? t('common.save') : t('proplus.ui.add')} onPress={save} loading={saving} disabled={!canSubmit} />}
        {current && actions.delete && <GhostButton title={t('proplus.notes.delete.button')} tone="danger" onPress={remove} />}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
