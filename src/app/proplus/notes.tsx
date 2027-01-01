/**
 * 旅行メモの一覧（PP-04・W-14）。使用中の旅行のメモを、固定が先・その中は並びの順に出す。
 * 状態・並び・行ごとの操作の出し分け（権限）・並べ替えの計画は `lib/proplus/notes-screen-core.ts`、保存の入力は `notes-ops-core.ts`、
 * 結果から「残る・理由を出す」と二重の押下は `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。この画面は描くだけで、
 * `access` は案内の部品（`AccessNotice`）へ渡すだけ・store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定：
 * `proplus-static-sources.mjs` の `proplusScreenViolations`）。
 * 見るだけ（`read_only`）では追加・固定・並べ替えの操作が出ない。`upsell` では中身を出さず案内だけ。
 * H-X25 5-B：経路の引数 `tripId` があれば、その旅行（終了した旅行でもよい）のメモを出す。使用中の旅行・「終了」は変えない・旅行を勝手に選ばない。
 * 題名はその旅行の名前・使用中と違う旅行を開いている時は上に案内（「旅行『…』（終了）を開いています」）・形が違う／消えた旅行は「旅行が見つかりません」。
 * 追加の画面へは、経路で開いた時に `tripId` を渡す（`routeTripParams`。渡さないと追加が使用中の旅行へ入る）
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { FeatureBand, FeatureTile } from '@/components/domain/FeatureHead';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useApplyFlow } from '@/hooks/use-apply-flow';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { attachmentRowPart } from '@/lib/proplus/attachment-owner-core';
import { buildMoveOp, buildPinOp } from '@/lib/proplus/notes-ops-core';
import {
  buildNotesListView, NOTE_ACTION_HIT_SLOP, noTripMessageKey, resolveNotesScreen, WRITE_NOTICE_KEYS,
  type NoteFilter, type NoteListItem, type NoteMovePlan,
} from '@/lib/proplus/notes-screen-core';
import { openedTripBannerMessage, openedTripTint, openedTripView, parseRouteTripId, routeTripParams, screenTripId } from '@/lib/proplus/opened-trip-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { useTripStore } from '@/stores/trip-store';
import { spacing } from '@/theme/tokens';

export default function NotesScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { tripId: tripParam } = useLocalSearchParams<{ tripId?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：一覧に出す旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ
  const route = parseRouteTripId(tripParam);
  const listTripId = screenTripId(route, activeTripId);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  const addParams = routeTripParams(route);
  const [filter, setFilter] = useState<NoteFilter>('all');
  const flow = useApplyFlow({ fallback: '/proplus/notes' });
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));

  const screen = resolveNotesScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId: listTripId, openedGate: opened.gate });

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
  if (screen.kind === 'tripNotFound') {
    // 経路で開いた旅行が見つからない（形が違う・消えた・読めない）。「使用中の旅行がありません」の案内（noTrip）とは別
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
      </ScrollView>
    );
  }
  if (screen.kind === 'noTrip') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        {/* 行き止まりにしない：新しい旅行を作る・旅行の一覧（終了した旅行を含む）へ。旅行は選ばない（H-X28 3-A） */}
        <NoTripGuide messageKey={noTripMessageKey(screen.editable)} />
      </ScrollView>
    );
  }

  const view = buildNotesListView({ state: data, tripId: screen.tripId, filter, actions: screen.actions });
  const openNew = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/notes-edit', params: addParams });
  };
  const openNote = (id: string) => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/notes-edit', params: { id } });
  };
  const move = (plan: NoteMovePlan) => flow.run(buildMoveOp(plan));

  const rowMark = (id: string) => {
    const mark = attachmentRowPart(data.attachments, { type: 'note', id });
    return mark ? t(mark.key, mark.params) : null;
  };

  const renderItem = ({ row, pin, up, down }: NoteListItem) => (
    <View key={row.note.id}>
      <Row
        title={row.note.title}
        sub={joinSubParts([
          row.note.pinned ? t('proplus.notes.row.pinned') : null,
          row.eventTitle !== null ? t('proplus.notes.row.event', { title: row.eventTitle }) : null,
          rowMark(row.note.id),
          row.preview,
        ], t)}
        left={<FeatureTile feature="note" />}
        onPress={() => openNote(row.note.id)}
      />
      {(pin !== null || up !== null || down !== null) && (
        <View style={[pp.chips, { paddingVertical: spacing.sm }]}>
          {pin !== null && (
            <Chip
              label={t(pin.label)}
              accessibilityLabel={t(pin.a11y, { title: row.note.title })}
              hitSlop={NOTE_ACTION_HIT_SLOP}
              onPress={() => flow.run(buildPinOp(row.note, data.events))}
            />
          )}
          {up !== null && (
            <Chip
              label={t('proplus.notes.action.up')}
              accessibilityLabel={t('proplus.notes.a11y.up', { title: row.note.title })}
              hitSlop={NOTE_ACTION_HIT_SLOP}
              onPress={() => move(up)}
            />
          )}
          {down !== null && (
            <Chip
              label={t('proplus.notes.action.down')}
              accessibilityLabel={t('proplus.notes.a11y.down', { title: row.note.title })}
              hitSlop={NOTE_ACTION_HIT_SLOP}
              onPress={() => move(down)}
            />
          )}
        </View>
      )}
    </View>
  );

  const banner = openedTripBannerMessage(opened.banner);
  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {screen.notice !== null && <Notice tone="danger">{t(WRITE_NOTICE_KEYS[screen.notice])}</Notice>}
      {banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}
      {opened.name !== null && <FeatureBand feature="note" text={t('proplus.notes.subtitle', { name: opened.name })} trip={openedTripTint({ route, activeTrip, loaded: loadedTrip })} />}
      {view.showAdd && <PrimaryButton title={t('proplus.notes.add')} onPress={openNew} />}
      <ProPlusError quiet={screen.notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
      {view.empty !== null ? (
        <EmptyState title={t('proplus.notes.empty.title')} body={view.empty === 'invite' ? t('proplus.notes.empty.body') : t('proplus.notes.empty.readOnly')} />
      ) : (
        <>
          <View style={pp.chips}>
            {view.filters.map((f) => (
              <Chip key={f.filter} label={t('proplus.notes.filter.chip', { label: t(f.label), count: f.count })} selected={f.selected} onPress={() => setFilter(f.filter)} />
            ))}
          </View>
          {view.filterEmpty ? <Notice>{t('proplus.notes.filter.empty')}</Notice> : <SectionCard>{view.items.map(renderItem)}</SectionCard>}
        </>
      )}
    </ScrollView>
  );
}
