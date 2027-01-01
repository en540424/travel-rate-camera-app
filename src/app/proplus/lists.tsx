/**
 * 持ち物（PP-05）・買い物リスト（PP-06）の一覧と中身（W-15）。使用中の旅行の持ち物・買い物リスト、または旅行に属さない日常の買い物リストを、
 * 並びの順に出す。チェック・並べ替えは一覧で行い、追加・編集・削除は `lists-edit.tsx`、前の旅行から写すは `lists-copy.tsx`。
 * 状態・並び・行ごとの操作の出し分け（権限）・並べ替えの計画・「記録として保存」で開く値は `lib/proplus/lists-screen-core.ts`、
 * 保存の入力は `lists-ops-core.ts`、結果から「残る・理由を出す」と二重の押下は `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。
 * この画面は描くだけで、`access` は案内の部品（`AccessNotice`）へ渡すだけ・store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。
 * 見るだけ（`read_only`）では追加・チェック・並べ替え・写す・記録として保存の操作が出ない。`upsell` では中身を出さず案内だけ。
 *
 * **INV-16**：「記録として保存」は保存の画面（カメラのタブ）を開くだけ。この画面は記録を作らず、DB へ書かない（静的テストで固定）。
 *
 * H-X25 5-B（B3a）：経路の引数 `tripId` があれば、その旅行（終了した旅行でもよい）の持ち物・買い物リストを出す。使用中の旅行・「終了」は変えない・旅行を勝手に選ばない。
 * 題名はその旅行の名前・使用中と違う旅行を開いている時は上に案内（「旅行『…』（終了）を開いています」）・形が違う／消えた旅行は「旅行が見つかりません」（種類・範囲の切り替えは残す）。
 * **買い物の「日常」は旅行に属さない**ので、経路の旅行が何でも日常のリストのまま（案内も出さない）。
 * 追加・写すの画面へは、経路で開いた時に `tripId` を渡す（`routeAddParams`・`routeTripParams`。渡さないと別の旅行〈使用中の旅行〉へ入る）。
 * **終了した旅行では「前の旅行から写す」を出さない**（D6）・**使用中と違う旅行では「記録として保存」を出さない**（保存の画面は使用中の旅行へ記録を書く。どちらも `openedListActions`）。
 * 「記録として保存」の `openTab(internalHref(h))` は、追加の画面ではなく保存の画面（カメラのタブ・値は core が作る）を開く唯一の例外（静的な規則 `listPin` が、この1行の形だけ許す）
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { FeatureBand, FeatureCard } from '@/components/domain/FeatureHead';
import { openTab } from '@/components/navigation/open-tab';
import { AssistEntry } from '@/components/proplus/assist-entry';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useApplyFlow } from '@/hooks/use-apply-flow';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { buildCheckOp, buildMoveListOp } from '@/lib/proplus/lists-ops-core';
import {
  buildListsView, LIST_ACTION_HIT_SLOP, LIST_KIND_LABELS, LIST_KINDS, LIST_SCOPE_LABELS, LIST_SCOPES, LISTS_WRITE_NOTICE_KEYS, listsOpenedBanner, listsSubtitleKey,
  noTripMessageKey, parseListKind, parseListScope, resolveListsScreen, rowPartTexts,
  listsEmptyBodyKey, type ListItemView, type ListMovePlan, type ListScope, type RecordSaveHandoff,
} from '@/lib/proplus/lists-screen-core';
import { openedTripBannerMessage, openedTripTint, openedTripView, parseRouteTripId, routeAddParams, routeTripParams, screenTripId } from '@/lib/proplus/opened-trip-core';
import { createTapGate, internalHref } from '@/lib/proplus/screen-flow-core';
import { scheduleTripSpan } from '@/lib/proplus/schedule-nav-core';
import type { ListKind } from '@/lib/proplus/proplus-v2-core';
import { putRecordName } from '@/stores/record-name-handoff';
import { useTripStore } from '@/stores/trip-store';
import { featureColor, spacing } from '@/theme/tokens';

export default function ListsScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { kind: kindParam, scope: scopeParam, tripId: tripParam } = useLocalSearchParams<{ kind?: string; scope?: string; tripId?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：一覧に出す旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ。
  // 日常の買い物は旅行に属さないので、経路の旅行は状態の決め（`resolveListsScreen`）が見ない
  const route = parseRouteTripId(tripParam);
  const listTripId = screenTripId(route, activeTripId);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 「AI で提案」の材料の旅行の日付（手元の行だけ）
  const span = scheduleTripSpan({ route, activeTrip, loaded: loadedTrip });
  const addParams = routeTripParams(route);
  const [list, setList] = useState<ListKind>(parseListKind(kindParam) ?? 'packing');
  const [scope, setScope] = useState(parseListScope(scopeParam));
  const flow = useApplyFlow({ fallback: '/proplus' });
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));

  const screen = resolveListsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, list, scope, tripId: listTripId, openedGate: opened.gate, openedBanner: opened.banner });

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
        {LIST_KINDS.map((k) => {
          const { soft, strong, onSoft } = featureColor[k];
          return <Chip key={k} label={t(LIST_KIND_LABELS[k])} selected={k === list} tone={{ bg: soft, border: strong, fg: onSoft }} onPress={() => pickList(k)} />;
        })}
      </View>
      {list === 'shopping' && (
        <View style={pp.chips}>
          {LIST_SCOPES.map((s) => <Chip key={s} label={t(LIST_SCOPE_LABELS[s])} selected={s === scope} onPress={() => pickScope(s)} />)}
        </View>
      )}
    </>
  );

  if (screen.kind === 'tripNotFound') {
    // 経路で開いた旅行が見つからない（形が違う・消えた・読めない）。「使用中の旅行がありません」の案内（noTrip）とは別。種類・範囲の切り替えは残す（日常の買い物は旅行に依らず開ける）
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        {chooser}
        <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
      </ScrollView>
    );
  }
  if (screen.kind === 'noTrip') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        {chooser}
        {/* 行き止まりにしない：新しい旅行を作る・旅行の一覧（終了した旅行を含む）へ。旅行は選ばない（H-X28 3-A） */}
        <NoTripGuide messageKey={noTripMessageKey(screen.editable)} />
      </ScrollView>
    );
  }

  const view = buildListsView({ state: data, list: screen.list, tripId: screen.tripId, actions: screen.actions });
  // 追加の画面へ渡す引数（種類・範囲に、経路で開いた時は `tripId` を足す。日常の買い物へも付ける：追加の画面は日常では旅行を使わないが、保存の後に戻る一覧が開いている旅行を覚える）
  const newItemParams = routeAddParams(route, { kind: screen.list, scope: screen.scope });
  const openNew = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/lists-edit', params: newItemParams });
  };
  const openItem = (id: string) => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/lists-edit', params: { id } });
  };
  // 写す先は開いている旅行（持ち物は常に旅行ごと）。経路で開いた時は `tripId` を渡す。終了した旅行ではこの入口が出ない（`view.showCopy`）
  const openCopy = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/lists-copy', params: addParams });
  };
  // 保存の画面を開くだけ（記録は作らない・DB へ書かない）。渡す値は core が作った名前（メモ）だけ
  const openSave = (h: RecordSaveHandoff) => {
    if (!tapGate.current.tap()) return;
    putRecordName(h.params.memo); // 名前だけをメモリへ置く（1回で読み捨て。カメラのタブが取り出す）
    openTab(internalHref(h));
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

  const banner = openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner));
  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {screen.notice !== null && <Notice tone="danger">{t(LISTS_WRITE_NOTICE_KEYS[screen.notice])}</Notice>}
      {banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}
      {chooser}
      <FeatureBand
        feature={screen.list}
        text={t(listsSubtitleKey(screen.list, screen.scope), { name: opened.name ?? '' })}
        trip={screen.scope === 'daily' ? null : openedTripTint({ route, activeTrip, loaded: loadedTrip })}
      />
      {view.showAdd && <PrimaryButton title={t('proplus.lists.add')} onPress={openNew} />}
      {view.showCopy && <SecondaryButton title={t('proplus.lists.copy.action')} onPress={openCopy} />}
      {screen.list === 'packing' && (
        <AssistEntry consultTripId={screen.tripId} use="packing_missing" tripDates={span.range} />
      )}
      <ProPlusError quiet={screen.notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
      {view.empty !== null ? (
        <EmptyState
          title={t('proplus.lists.empty.title')}
          body={t(listsEmptyBodyKey(screen.list, view.empty))}
        />
      ) : (
        <FeatureCard feature={screen.list} icon={false} title={t('proplus.lists.progress', { checked: view.progress.checked, total: view.progress.total })}>
          {/* カードの中の間隔が行の間に入らないように、1 つにまとめる */}
          <View>{view.items.map(renderItem)}</View>
        </FeatureCard>
      )}
    </ScrollView>
  );
}
