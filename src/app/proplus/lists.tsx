/**
 * 持ち物（PP-05）・買い物リスト（PP-06）の一覧と中身（W-15）。使用中の旅行の持ち物・買い物リスト、または旅行に属さない日常の買い物リストを、
 * 並びの順に出す。チェック・並べ替えは一覧で行い、追加・編集・削除は `lists-edit.tsx`、前の旅行から写すは `lists-copy.tsx`。
 * 状態・並び・行ごとの操作の出し分け（権限）・並べ替えの計画・「記録として保存」で開く値は `lib/proplus/lists-screen-core.ts`、
 * 保存の入力は `lists-ops-core.ts`、結果から「残る・理由を出す」と二重の押下は `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。
 * この画面は描くだけで、`access` は案内の部品（`AccessNotice`）へ渡すだけ・store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。
 * 見るだけ（`read_only`）では追加・チェック・並べ替え・写す・記録として保存の操作が出ない。`upsell` では中身を出さず案内だけ。
 *
 * **INV-16**：「記録として保存」は保存の画面（カメラのタブ）を開くだけ。この画面は記録を作らず、DB へ書かない（静的テストで固定）。
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { AccessNotice, Chip, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useApplyFlow } from '@/hooks/use-apply-flow';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { buildCheckOp, buildMoveListOp } from '@/lib/proplus/lists-ops-core';
import {
  buildListsView, LIST_ACTION_HIT_SLOP, LIST_KIND_LABELS, LIST_KINDS, LIST_SCOPE_LABELS, LIST_SCOPES, LISTS_WRITE_NOTICE_KEYS, listsSubtitleKey,
  noTripMessageKey, parseListKind, parseListScope, resolveListsScreen, rowPartTexts,
  listsEmptyBodyKey, type ListItemView, type ListMovePlan, type ListScope, type RecordSaveHandoff,
} from '@/lib/proplus/lists-screen-core';
import { createTapGate, internalHref } from '@/lib/proplus/screen-flow-core';
import type { ListKind } from '@/lib/proplus/proplus-v2-core';
import { putRecordName } from '@/stores/record-name-handoff';
import { useTripStore } from '@/stores/trip-store';
import { spacing } from '@/theme/tokens';

export default function ListsScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const params = useLocalSearchParams<{ kind?: string; scope?: string }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const [list, setList] = useState<ListKind>(parseListKind(params.kind) ?? 'packing');
  const [scope, setScope] = useState(parseListScope(params.scope));
  const flow = useApplyFlow({ fallback: '/proplus' });
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));

  const screen = resolveListsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, list, scope, activeTripId: activeTrip?.id ?? null });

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

  // 種類・範囲を切り替えたら、前のリストの失敗の理由の行を消す（別のリストに残さない）
  const pickList = (k: ListKind) => {
    setList(k);
    flow.clearErrors();
  };
  const pickScope = (s: ListScope) => {
    setScope(s);
    flow.clearErrors();
  };

  const chooser = (
    <>
      <View style={pp.chips}>
        {LIST_KINDS.map((k) => <Chip key={k} label={t(LIST_KIND_LABELS[k])} selected={k === list} onPress={() => pickList(k)} />)}
      </View>
      {list === 'shopping' && (
        <View style={pp.chips}>
          {LIST_SCOPES.map((s) => <Chip key={s} label={t(LIST_SCOPE_LABELS[s])} selected={s === scope} onPress={() => pickScope(s)} />)}
        </View>
      )}
    </>
  );

  if (screen.kind === 'noTrip') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        {chooser}
        <Notice>{t(noTripMessageKey(screen.editable))}</Notice>
        {/* 行き止まりにしない：旅行の一覧（選ぶ・作る）へ */}
        <SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />
      </ScrollView>
    );
  }

  const view = buildListsView({ state: data, list: screen.list, tripId: screen.tripId, actions: screen.actions });
  const openNew = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/lists-edit', params: { kind: screen.list, scope: screen.scope } });
  };
  const openItem = (id: string) => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/lists-edit', params: { id } });
  };
  const openCopy = () => {
    if (tapGate.current.tap()) router.push('/proplus/lists-copy');
  };
  // 保存の画面を開くだけ（記録は作らない・DB へ書かない）。渡す値は core が作った名前（メモ）だけ
  const openSave = (h: RecordSaveHandoff) => {
    if (!tapGate.current.tap()) return;
    putRecordName(h.params.memo); // 名前だけをメモリへ置く（1回で読み捨て。カメラのタブが取り出す）
    router.navigate(internalHref(h));
  };
  const move = (plan: ListMovePlan) => flow.run(buildMoveListOp(plan));

  const renderItem = ({ row, check, up, down, handoff }: ListItemView) => (
    <View key={row.item.id}>
      <Row title={row.item.title} sub={joinSubParts(rowPartTexts(row.parts, t), t)} onPress={() => openItem(row.item.id)} />
      {(check !== null || up !== null || down !== null || handoff !== null) && (
        <View style={[pp.chips, { paddingVertical: spacing.sm }]}>
          {check !== null && (
            <Chip
              label={t(check.label)}
              selected={check.checked}
              accessibilityLabel={t(check.a11y, { title: row.item.title })}
              hitSlop={LIST_ACTION_HIT_SLOP}
              onPress={() => flow.run(buildCheckOp(row.item))}
            />
          )}
          {up !== null && (
            <Chip
              label={t('proplus.lists.action.up')}
              accessibilityLabel={t('proplus.lists.a11y.up', { title: row.item.title })}
              hitSlop={LIST_ACTION_HIT_SLOP}
              onPress={() => move(up)}
            />
          )}
          {down !== null && (
            <Chip
              label={t('proplus.lists.action.down')}
              accessibilityLabel={t('proplus.lists.a11y.down', { title: row.item.title })}
              hitSlop={LIST_ACTION_HIT_SLOP}
              onPress={() => move(down)}
            />
          )}
          {handoff !== null && (
            <Chip
              label={t('proplus.lists.action.handoff')}
              accessibilityLabel={t('proplus.lists.a11y.handoff', { title: row.item.title })}
              hitSlop={LIST_ACTION_HIT_SLOP}
              onPress={() => openSave(handoff)}
            />
          )}
        </View>
      )}
    </View>
  );

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {screen.notice !== null && <Notice tone="danger">{t(LISTS_WRITE_NOTICE_KEYS[screen.notice])}</Notice>}
      {chooser}
      <ThemedText style={pp.muted}>{t(listsSubtitleKey(screen.list, screen.scope), { name: activeTrip?.name ?? '' })}</ThemedText>
      {view.showAdd && <PrimaryButton title={t('proplus.lists.add')} onPress={openNew} />}
      {view.showCopy && <SecondaryButton title={t('proplus.lists.copy.action')} onPress={openCopy} />}
      {flow.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {view.empty !== null ? (
        <EmptyState
          title={t('proplus.lists.empty.title')}
          body={t(listsEmptyBodyKey(screen.list, view.empty))}
        />
      ) : (
        <>
          <ThemedText style={pp.muted}>{t('proplus.lists.progress', { checked: view.progress.checked, total: view.progress.total })}</ThemedText>
          <SectionCard>{view.items.map(renderItem)}</SectionCard>
        </>
      )}
    </ScrollView>
  );
}
