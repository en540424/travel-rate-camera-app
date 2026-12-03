/**
 * 旅行メモの一覧（PP-04・W-14）。使用中の旅行のメモを、固定が先・その中は並びの順に出す。
 * 状態・並び・権限の決めは `lib/proplus/notes-screen-core.ts`（純粋関数）。この画面は描くだけ。
 * 見るだけ（`read_only`）では追加・固定・並べ替えの操作を出さない。`upsell` では中身を出さず案内だけ。
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { AccessNotice, Chip, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT, type MessageKey } from '@/i18n';
import { noteOps } from '@/lib/proplus/notes-ops-core';
import {
  buildNoteRows, emptyKind, filterNoteRows, moveAvailability, normalizeEventId, NOTE_FILTERS, noteFilterCounts, planNoteMove, resolveNotesScreen,
  type NoteFilter, type NoteRow,
} from '@/lib/proplus/notes-screen-core';
import { useTripStore } from '@/stores/trip-store';
import { spacing } from '@/theme/tokens';

const FILTER_LABEL: Record<NoteFilter, MessageKey> = {
  all: 'proplus.notes.filter.all',
  linked: 'proplus.notes.filter.linked',
  unlinked: 'proplus.notes.filter.unlinked',
};

export default function NotesScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { data, apply, loadStatus, deleteIncomplete } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const tripId = activeTrip?.id ?? null;
  const [filter, setFilter] = useState<NoteFilter>('all');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const screen = resolveNotesScreen({ access, loadStatus, deleteIncomplete, tripId });
  const rows = useMemo(() => (tripId === null ? [] : buildNoteRows(data, tripId)), [data, tripId]);
  const counts = noteFilterCounts(rows);
  const shown = filterNoteRows(rows, filter);
  const shownNotes = shown.map((r) => r.note);
  const allNotes = rows.map((r) => r.note);

  async function run(op: Parameters<typeof apply>[0]) {
    if (busy) return;
    setBusy(true);
    setErrors([]);
    const r = await apply(op);
    setBusy(false);
    if (!r.ok) setErrors(r.errors);
  }

  // 予定が消えて古い eventId が残るメモでも更新が通るよう、eventId を毎回明示する（core の `updateNote` は渡さないと検査し直す）
  function togglePin(row: NoteRow) {
    void run(noteOps.update(row.note.id, { pinned: !row.note.pinned, eventId: normalizeEventId(row.note.eventId, data.events, row.note.tripId) }));
  }

  function move(row: NoteRow, direction: 'up' | 'down') {
    const plan = planNoteMove(shownNotes, allNotes, row.note.id, direction);
    if (plan) void run(noteOps.move(row.note.id, plan.afterId));
  }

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
        <Notice>{t('proplus.notes.pickTrip')}</Notice>
        {/* 行き止まりにしない：旅行の一覧（選ぶ・作る）へ */}
        <SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />
      </ScrollView>
    );
  }

  const { actions } = screen;
  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {activeTrip && <ThemedText style={pp.muted}>{t('proplus.notes.subtitle', { name: activeTrip.name })}</ThemedText>}
      {actions.add && <PrimaryButton title={t('proplus.notes.add')} onPress={() => router.push('/proplus/notes-edit')} />}
      {errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {rows.length === 0 ? (
        <EmptyState title={t('proplus.notes.empty.title')} body={emptyKind(screen.editable) === 'invite' ? t('proplus.notes.empty.body') : t('proplus.notes.empty.readOnly')} />
      ) : (
        <>
          <View style={pp.chips}>
            {NOTE_FILTERS.map((f) => (
              <Chip key={f} label={`${t(FILTER_LABEL[f])} ${counts[f]}`} selected={filter === f} onPress={() => setFilter(f)} />
            ))}
          </View>
          {shown.length === 0 ? (
            <Notice>{t('proplus.notes.filter.empty')}</Notice>
          ) : (
            <SectionCard>
              {shown.map((row) => {
                const avail = moveAvailability(shownNotes, row.note.id);
                return (
                  <View key={row.note.id}>
                    <Row
                      title={row.note.title}
                      sub={joinSubParts([
                        row.note.pinned ? t('proplus.notes.row.pinned') : null,
                        row.eventTitle !== null ? t('proplus.notes.row.event', { title: row.eventTitle }) : null,
                        row.preview,
                      ], t)}
                      onPress={() => router.push({ pathname: '/proplus/notes-edit', params: { id: row.note.id } })}
                    />
                    {(actions.pin || actions.move) && (
                      <View style={[pp.chips, { paddingVertical: spacing.sm }]}>
                        {actions.pin && (
                          <Chip label={row.note.pinned ? t('proplus.notes.action.unpin') : t('proplus.notes.action.pin')} onPress={() => togglePin(row)} />
                        )}
                        {actions.move && avail.up && <Chip label={t('proplus.notes.action.up')} onPress={() => move(row, 'up')} />}
                        {actions.move && avail.down && <Chip label={t('proplus.notes.action.down')} onPress={() => move(row, 'down')} />}
                      </View>
                    )}
                  </View>
                );
              })}
            </SectionCard>
          )}
        </>
      )}
    </ScrollView>
  );
}
