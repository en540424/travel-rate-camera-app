/**
 * PP-04：メモの編集の「予定を開く」と、予定の編集の「この予定のメモ」。出すかの決めは `lib/proplus/trip-links-core.ts`。
 * ここは相手の画面を `push` で開くだけ（読み書きはしない。打ちかけの画面は下に残る）。
 * `useProPlusData` は呼ばない（開いた時の読み直しが、画面の知らせを消すことがある）。
 * 保存の結果が分からない間は押せない（移った先の読み直しに失敗すると、下の打ちかけのフォームが畳まれる）。
 * 相手の画面から来たか（経路の `linked`）は、ここで読む（部品は画面の中にあるので、その画面の経路の引数）。
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';

import { FeatureTile } from '@/components/domain/FeatureHead';
import { pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui/GhostButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import type { RouteTripId } from '@/lib/proplus/opened-trip-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { arrivedByLink, eventNoteRows, noteEventLink, noteOpenParams } from '@/lib/proplus/trip-links-core';
import { useProPlusStore } from '@/stores/proplus-store';
import { featureColor } from '@/theme/tokens';

export function NoteEventLink({ noteId, eventId, linkTripId, route, locked }: {
  /** まだ保存していないメモは null（出さない） */
  noteId: string | null;
  /** 今えらんでいる予定 */
  eventId: string | null;
  /** このメモの旅行（別の旅行の予定は開かない） */
  linkTripId: number;
  route: RouteTripId;
  /** 保存・削除の途中は押せない */
  locked: boolean;
}) {
  const t = useT();
  const events = useProPlusStore((s) => s.data.events);
  const saveUnknown = useProPlusStore((s) => s.saveUnknown);
  const tapGate = useRef(createTapGate(Date.now));
  const linked = arrivedByLink(useLocalSearchParams<{ linked?: string | string[] }>().linked);
  const link = noteEventLink({ noteId, linked, eventId, events, tripId: linkTripId, route });
  if (link === null) return null;
  const open = () => {
    if (!tapGate.current.tap()) return;
    router.push({ pathname: '/proplus/event-edit', params: link.params });
  };
  return (
    <GhostButton
      title={t('proplus.links.openEvent')}
      // 題の無い予定（壊れた保存）は、見える文のまま読む
      accessibilityLabel={link.title.trim() === '' ? undefined : t('proplus.links.openEvent.a11y', { title: link.title })}
      tone="primary"
      disabled={locked || saveUnknown}
      onPress={open}
    />
  );
}

export function EventNotes({ eventId, linkTripId, route, locked }: {
  /** まだ保存していない予定は null */
  eventId: string | null;
  /** この予定の旅行 */
  linkTripId: number;
  route: RouteTripId;
  locked: boolean;
}) {
  const t = useT();
  const access = useProPlusAccess();
  const data = useProPlusStore((s) => s.data);
  const saveUnknown = useProPlusStore((s) => s.saveUnknown);
  const tapGate = useRef(createTapGate(Date.now));
  // メモの側から来た画面では、一覧は読めるが押せない
  const linked = arrivedByLink(useLocalSearchParams<{ linked?: string | string[] }>().linked);
  const rows = eventNoteRows({ access, notes: data.notes, events: data.events, eventId, tripId: linkTripId });
  if (rows.length === 0) return null;
  const open = (id: string) => {
    if (!tapGate.current.tap()) return;
    router.push({ pathname: '/proplus/notes-edit', params: noteOpenParams(id, route) });
  };
  const closed = linked || locked || saveUnknown;
  return (
    <>
      <ThemedText style={[pp.h2, { color: featureColor.note.onSoft }]} accessibilityRole="header">{t('proplus.event.notes.heading', { count: rows.length })}</ThemedText>
      <SectionCard>
        {rows.map((r) => <Row key={r.note.id} title={r.note.title} sub={r.preview} left={<FeatureTile feature="note" />} onPress={closed ? undefined : () => open(r.note.id)} />)}
      </SectionCard>
    </>
  );
}
