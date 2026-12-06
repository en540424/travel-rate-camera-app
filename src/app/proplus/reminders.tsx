/**
 * リマインダー（PP-03）の一覧と中身（W-16a。**通知は予約しない**：W-16b）。使用中の旅行のリマインダーを、鳴る順に出す。
 * 完了・完了を戻すは一覧で行い、追加・編集・削除は `reminders-edit.tsx`。
 * 状態・並び・行ごとの操作の出し分け（権限）・鳴る時刻の見せ方・次に鳴る時刻は `lib/proplus/reminders-screen-core.ts`、保存の入力は `reminders-ops-core.ts`、
 * 結果から「残る・理由を出す」と二重の押下は `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。
 * この画面は描くだけで、`access` は案内の部品（`AccessNotice`）へ渡すだけ・store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。
 * 見るだけ（`read_only`）では追加・完了の操作が出ない。`upsell` では中身を出さず案内だけ。保存の結果が分からない間（`saveUnknown`）は操作を出さず、「次に鳴る時刻」も出さない。
 */
import { router } from 'expo-router';
import { useRef } from 'react';
import { ScrollView, View } from 'react-native';

import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import { AccessNotice, Chip, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useNow } from '@/hooks/use-now';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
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
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const now = useNow();
  const flow = useApplyFlow({ fallback: '/proplus' });
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));

  const screen = resolveRemindersScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId: activeTrip?.id ?? null });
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
  if (screen.kind === 'noTrip') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        <Notice>{t(noTripMessageKey(screen.editable))}</Notice>
        {/* 行き止まりにしない：旅行の一覧（選ぶ・作る）へ */}
        <SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />
      </ScrollView>
    );
  }

  const view = buildRemindersView({ state: data, tripId: screen.tripId, actions: screen.actions, now });
  const rings = buildNextRingsView({ state: data, tripId: screen.tripId, access, loadStatus, deleteIncomplete, saveUnknown, now, endedTripIds });
  const openNew = () => {
    if (tapGate.current.tap()) router.push('/proplus/reminders-edit');
  };
  const openReminder = (id: string) => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/reminders-edit', params: { id } });
  };

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {screen.notice !== null && <Notice tone="danger">{t(REMINDERS_WRITE_NOTICE_KEYS[screen.notice])}</Notice>}
      {rings.kind === 'hidden' && rings.ringsOff && <Notice>{t('proplus.reminders.ringsOff')}</Notice>}
      {rings.kind === 'next' && (
        <Notice>
          {rings.more > 0
            ? t('proplus.reminders.next.more', { title: rings.next.title, date: rings.next.fire.date, time: rings.next.fire.time, tz: rings.next.fire.zone, count: rings.more })
            : t('proplus.reminders.next', { title: rings.next.title, date: rings.next.fire.date, time: rings.next.fire.time, tz: rings.next.fire.zone })}
        </Notice>
      )}
      {rings.kind === 'none' && <ThemedText style={pp.muted}>{t('proplus.reminders.next.none', { days: PROPLUS_LIMITS.notificationWindowDays })}</ThemedText>}
      <ThemedText style={pp.muted}>{t('proplus.reminders.subtitle', { name: activeTrip?.name ?? '' })}</ThemedText>
      {view.showAdd && <PrimaryButton title={t('proplus.reminders.add')} onPress={openNew} />}
      {flow.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {view.empty !== null ? (
        <EmptyState
          title={t('proplus.reminders.empty.title')}
          body={view.empty === 'invite' ? t('proplus.reminders.empty.body') : t('proplus.reminders.empty.readOnly')}
        />
      ) : (
        <ReminderRows items={view.items} flow={flow} onOpen={openReminder} />
      )}
    </ScrollView>
  );
}

/** 行の並び。完了・完了を戻す（`flow.run`）はここだけで、画面の遷移（`router`）はこの部品に無い（開く動きは親が渡す） */
function ReminderRows({ items, flow, onOpen }: { items: ReminderItemView[]; flow: ApplyFlow; onOpen: (id: string) => void }) {
  const t = useT();
  return (
    <SectionCard>
      {items.map(({ row, done }) => (
        <View key={row.reminder.id}>
          <Row title={row.reminder.title} sub={joinSubParts(reminderPartTexts(row.parts, t), t)} onPress={() => onOpen(row.reminder.id)} />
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
