/**
 * リマインダー（PP-03）の一覧と中身（W-16a。通知の予約は `hooks/use-notification-sync.ts`＝W-16b。ここは許可の案内だけ）。使用中の旅行のリマインダーを、鳴る順に出す。
 * 完了・完了を戻すは一覧で行い、追加・編集・削除は `reminders-edit.tsx`。
 * 状態・並び・行ごとの操作の出し分け（権限）・鳴る時刻の見せ方・次に鳴る時刻は `lib/proplus/reminders-screen-core.ts`、保存の入力は `reminders-ops-core.ts`、
 * 結果から「残る・理由を出す」と二重の押下は `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。
 * この画面は描くだけで、`access` は案内の部品（`AccessNotice`）へ渡すだけ・store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。
 * 見るだけ（`read_only`）では追加・完了の操作が出ない。`upsell` では中身を出さず案内だけ。保存の結果が分からない間（`saveUnknown`）は操作を出さず、「次に鳴る時刻」も出さない。
 * H-X25 5-B（B3a）：経路の引数 `tripId` があれば、その旅行（終了した旅行でもよい）のリマインダーを出す。使用中の旅行・「終了」は変えない・旅行を勝手に選ばない。
 * 題名はその旅行の名前・使用中と違う旅行を開いている時は上に案内（「旅行『…』（終了）を開いています」）・形が違う／消えた旅行は「旅行が見つかりません」。
 * **終了した旅行のリマインダーは鳴らない**（D7）ので、「次に鳴る時刻」の代わりに「終了しているので鳴りません」を出す（`rings.kind === 'ended'`）。
 * 追加の画面へは、経路で開いた時に `tripId` を渡す（`routeTripParams`。渡さないと追加が使用中の旅行へ入る）
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import { FeatureBand, FeatureTile } from '@/components/domain/FeatureHead';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { NotificationPermissionNotice } from '@/components/proplus/notification-permission-notice';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useNow } from '@/hooks/use-now';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import type { NotificationPermission } from '@/lib/proplus/notification-scheduler';
import { openedTripBannerMessage, openedTripTint, openedTripView, parseRouteTripId, routeTripParams, screenTripId } from '@/lib/proplus/opened-trip-core';
import { buildDoneReminderOp } from '@/lib/proplus/reminders-ops-core';
import {
  buildNextRingsView, buildRemindersView, endedTripIdsOf, noTripMessageKey, REMINDER_ACTION_HIT_SLOP, reminderPartTexts, REMINDERS_WRITE_NOTICE_KEYS, resolveRemindersScreen,
  type ReminderItemView,
} from '@/lib/proplus/reminders-screen-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { useTripStore } from '@/stores/trip-store';

export default function RemindersScreen() {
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
  const now = useNow();
  const flow = useApplyFlow({ fallback: '/proplus' });
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));
  // 通知の許可（下の案内が読んで伝える）。許可が無い間は、どれも鳴らないので、予約の上限の文と行の印は出さない
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  const screen = resolveRemindersScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId: listTripId, openedGate: opened.gate });
  // 終了した旅行の id（H-X25）：「次に鳴る」を、終了した旅行を除くエンジンの計画（枠を他の旅行と分け合う）と同じ集合で作る。一覧を出す時だけ旅行の表を読む。読めるまでは null（次に鳴るは出さない）
  const endedTripIds = endedTripIdsOf(useAllTripNames(screen.kind === 'ready'));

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

  const view = buildRemindersView({ state: data, tripId: screen.tripId, actions: screen.actions, now });
  const rings = buildNextRingsView({ state: data, tripId: screen.tripId, access, loadStatus, deleteIncomplete, saveUnknown, now, endedTripIds });
  const openNew = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/reminders-edit', params: addParams });
  };
  const openReminder = (id: string) => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/reminders-edit', params: { id } });
  };

  const banner = openedTripBannerMessage(opened.banner);
  // 許可を読み終わる前と、許可が無い間は出さない
  const waiting = permission === 'granted' && (rings.kind === 'next' || rings.kind === 'none') ? rings : null;
  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {screen.notice !== null && <Notice tone="danger">{t(REMINDERS_WRITE_NOTICE_KEYS[screen.notice])}</Notice>}
      {banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}
      {rings.kind === 'hidden' && rings.ringsOff && <Notice contract>{t('proplus.reminders.ringsOff')}</Notice>}
      {rings.kind === 'ended' && <Notice>{t('proplus.reminders.edit.tripEnded')}</Notice>}
      {rings.kind === 'next' && (
        <Notice feature="reminder">
          {rings.more > 0
            ? t('proplus.reminders.next.more', { title: rings.next.title, date: rings.next.fire.date, time: rings.next.fire.time, tz: rings.next.fire.zone, count: rings.more })
            : t('proplus.reminders.next', { title: rings.next.title, date: rings.next.fire.date, time: rings.next.fire.time, tz: rings.next.fire.zone })}
        </Notice>
      )}
      {rings.kind === 'none' && <ThemedText style={pp.muted}>{t('proplus.reminders.next.none')}</ThemedText>}
      {waiting !== null && waiting.unscheduled !== undefined && (
        <ThemedText style={pp.muted}>{t('proplus.reminders.next.overflow', { limit: PROPLUS_LIMITS.notificationMaxScheduled, count: waiting.unscheduled })}</ThemedText>
      )}
      {(rings.kind === 'next' || rings.kind === 'none') && view.items.length > 0 && <NotificationPermissionNotice onPermission={setPermission} />}
      {opened.name !== null && <FeatureBand feature="reminder" text={t('proplus.reminders.subtitle', { name: opened.name })} trip={openedTripTint({ route, activeTrip, loaded: loadedTrip })} />}
      {view.showAdd && <PrimaryButton title={t('proplus.reminders.add')} onPress={openNew} />}
      <ProPlusError quiet={screen.notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
      {view.empty !== null ? (
        <EmptyState
          title={t('proplus.reminders.empty.title')}
          body={view.empty === 'invite' ? t('proplus.reminders.empty.body') : t('proplus.reminders.empty.readOnly')}
        />
      ) : (
        <ReminderRows items={view.items} unscheduledIds={waiting?.unscheduledIds ?? []} flow={flow} onOpen={openReminder} />
      )}
    </ScrollView>
  );
}

/** 行の並び。完了・完了を戻す（`flow.run`）はここだけで、画面の遷移（`router`）はこの部品に無い（開く動きは親が渡す） */
function ReminderRows({ items, unscheduledIds, flow, onOpen }: { items: ReminderItemView[]; unscheduledIds: readonly string[]; flow: ApplyFlow; onOpen: (id: string) => void }) {
  const t = useT();
  return (
    <SectionCard>
      {items.map(({ row, done }) => (
        <View key={row.reminder.id}>
          <Row title={row.reminder.title} sub={joinSubParts((unscheduledIds.includes(row.reminder.id) ? [t('proplus.reminders.row.unscheduled')] : []).concat(reminderPartTexts(row.parts, t)), t)} left={<FeatureTile feature="reminder" />} onPress={() => onOpen(row.reminder.id)} />
          {done !== null && (
            <View style={[pp.chips, { paddingVertical: 8 }]}>
              <Chip
                label={t(done.label)}
                selected={done.done}
                accessibilityLabel={t(done.a11y, { title: row.reminder.title })}
                hitSlop={REMINDER_ACTION_HIT_SLOP}
                onPress={() => flow.run(buildDoneReminderOp(row.reminder))}
              />
            </View>
          )}
        </View>
      ))}
    </SectionCard>
  );
}
