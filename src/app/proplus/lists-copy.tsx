/**
 * 前の旅行の持ち物を、今の旅行へ写す（PP-05・W-15）。選んだ旅行の生きている持ち物を、新しい項目（チェックは外れた状態）として今の旅行へ足す。
 * 元の旅行の持ち物は変えない（設計書 §5-2。操作は `proplus-lists-core.ts` の `copyPackingFromTrip`）。
 * 状態・写せる旅行の一覧・写す操作の入力は `lib/proplus/lists-screen-core.ts`・`lists-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下は
 * `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。写す先は、**開いた時の旅行に固定する**（途中で使用中の旅行が変わっても、別の旅行へ写さない）。
 * 見るだけの人・保存の結果が分からない間は、写す操作を押せない。
 */
import type { Href } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { SectionCard } from '@/components/ui/SectionCard';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow } from '@/hooks/use-apply-flow';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { buildCopyPackingOp } from '@/lib/proplus/lists-ops-core';
import { buildCopyView, canPickCopySource, copyConfirmMessage, LISTS_WRITE_NOTICE_KEYS, noTripMessageKey, resolveListCopy, type CopySource, type ListsWriteNotice } from '@/lib/proplus/lists-screen-core';
import { pinOpenedTripId } from '@/lib/proplus/notes-screen-core';
import { ROUTE_TRIP_NONE } from '@/lib/proplus/opened-trip-core';
import { useTripStore } from '@/stores/trip-store';

/** 写した後・直接開かれた時の戻り先（描画のたびに作り直さない） */
const LISTS_AFTER_COPY: Href = { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip' } };

export default function ListCopyScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 写す先は、開いた時の旅行に固定する。起動の直後で未決定なら、最初に決まった旅行
  // 経路の引数 tripId（H-X25 5-B）は、この画面ではまだ読まない（none＝今まで通り、開いた時の使用中の旅行に固定する）。形は notes-edit.tsx と同じ
  const route = ROUTE_TRIP_NONE;
  const [openedTripId, setOpenedTripId] = useState<number | null>(() => pinOpenedTripId(null, activeTripId, route));
  const pinnedTripId = pinOpenedTripId(openedTripId, activeTripId, route);
  if (openedTripId === null && pinnedTripId !== null) setOpenedTripId(pinnedTripId);
  const state = resolveListCopy({ access, loadStatus, deleteIncomplete, saveUnknown, activeTripId: openedTripId });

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
    case 'form':
      return <ListCopyForm tripId={state.tripId} editable={state.editable} notice={state.notice} />;
  }
}

function ListCopyForm({ tripId, editable, notice }: { tripId: number; editable: boolean; notice: ListsWriteNotice | null }) {
  const t = useT();
  const access = useProPlusAccess();
  const { data } = useProPlusData();
  const flow = useApplyFlow({ fallback: LISTS_AFTER_COPY });
  // 終了した旅行も含む（前の旅行は、たいてい終了している）。読めなかった時は「読めなかった」を出す（「読み込み中」のまま止めない）
  const names = useAllTripNames();
  const view = buildCopyView({ state: data, toTripId: tripId, trips: names.trips, status: names.status });

  function copyFrom(source: CopySource) {
    if (!canPickCopySource(editable, flow.busy)) return;
    // 写し済みの件数があれば、確認の文に出す（防がない・知らせるだけ）
    const message = copyConfirmMessage(source);
    Alert.alert(
      t('proplus.lists.copy.confirm.title'),
      t(message.key, message.params),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('proplus.lists.copy.confirm.button'),
          // 写す先の旅行が保存の時にまだあるかを確かめる（無ければ写さず、理由を出して残る）
          onPress: () => flow.run(buildCopyPackingOp({ fromTripId: source.tripId, toTripId: tripId }), { leaveOnSuccess: true, requireTripId: tripId }),
        },
      ],
    );
  }

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {notice !== null && <Notice tone="danger">{t(LISTS_WRITE_NOTICE_KEYS[notice])}</Notice>}
      <ThemedText style={pp.muted}>{t('proplus.lists.copy.intro')}</ThemedText>
      {flow.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {!view.loaded && !view.failed && <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>}
      {view.failed && <Notice tone="danger">{t('proplus.lists.copy.loadFailed')}</Notice>}
      {view.empty && <Notice>{t('proplus.lists.copy.none')}</Notice>}
      {view.sources.length > 0 && (
        <SectionCard>
          {view.sources.map((s) => (
            <Row
              key={s.tripId}
              title={s.name}
              sub={t('proplus.lists.copy.count', { count: s.count })}
              onPress={canPickCopySource(editable, flow.busy) ? () => copyFrom(s) : undefined}
            />
          ))}
        </SectionCard>
      )}
    </ScrollView>
  );
}
