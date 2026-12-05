/**
 * 旅行の予定（これからの予定）。既存の「買い物カレンダー」（記録の表示）とは別の画面・別のデータ。
 * 使用中の旅行の予定を日別に表示する。時間の重なりには注意を出す。
 *
 * 日の切り替え（PP-02）：上に日の並び（旅行の日程の日＋予定のある日）と「すべて」。選んだ日の予定だけを時刻順に出す（「すべて」は今までの一覧と同じ）。
 * 最初の日は、外から来る `date`・`event`（ウィジェット・Watch・場所の画面のリンク）→ 今日 → 「すべて」。外から来る値は信用しない：
 * 検査・日の並び・選びの決めは `lib/proplus/schedule-nav-core.ts`（`buildScheduleView`）がすべて行い、この画面は返った値を描くだけ。
 * 門（`navGate`）が閉じている時（Pro+ でない・読み込みが止まっている）は、日の並び・リンクの反映・目立たせる印・導線を出さない（案内の部品は今のまま）。
 * 行き先（予定の編集・地図）は core が組んだ値を `router.push(internalHref(…))` へ渡すだけ。
 * 最初の日：今日に予定が 1 件以上ある時だけ今日。無ければ「すべて」（旅行中でも今までと同じ一覧）。外から `date`・`event` を指定された時はその日。
 *
 * 直していない点（Human が実機で見て決める。TEST_CHECKLIST #146）：予定 ↔ 地図の行き来は `router.push` で積むので、行き来するほど同じ画面が重なり、戻るの回数が増える。
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { AccessNotice, Chip, joinSubParts, LinkRow, Notice, pp, StepButton } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { formatEventTimeLocal } from '@/utils/locale-date-core';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { eventTripRange } from '@/lib/proplus/events-screen-core';
import {
  buildScheduleView, formatDayLabel, navGate, paramKey, placeMapHref, todayInTimeZone, tripTimeZone, type DaySelection,
} from '@/lib/proplus/schedule-nav-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { eventKindLabel, findOverlaps, groupEventsByDay, timeZoneNote } from '@/lib/proplus/trip-events-core';
import { useTripStore } from '@/stores/trip-store';

export default function ScheduleScreen() {
  const t = useT();
  const language = useAppLanguage();
  const access = useProPlusAccess();
  const { data, blockedReason } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const params = useLocalSearchParams<{ date?: string | string[]; event?: string | string[] }>();
  const editable = canEditProPlusData(access) && !blockedReason && activeTrip != null;
  const days = useMemo(() => (activeTrip ? groupEventsByDay(data.events, activeTrip.id) : []), [data.events, activeTrip]);
  const overlaps = useMemo(() => findOverlaps(days.flatMap((d) => d.events)), [days]);
  const overlapIds = new Set(overlaps.flat().map((e) => e.id));
  const placeName = (id: string | null) => (id ? data.places.find((p) => p.id === id && p.deletedAt === null)?.name ?? null : null);
  const tz = deviceTimeZone();

  // 日の切り替え：門 → 検査 → 日の並び・選び（すべて core）。「今日」は旅行の時刻帯（今に一番近い予定の時刻帯 → 端末）。
  // 時計は開いた時と、画面に戻って来た時（`useFocusEffect`）だけ読む（タイマーは使わない）。利用者が自分で選んだ日（`picked`）は、時計が変わっても変えない
  const [nowMs, setNowMs] = useState(() => Date.now());
  useFocusEffect(useCallback(() => { setNowMs(Date.now()); }, []));
  const gate = navGate(access, blockedReason);
  const key = paramKey(params.date, params.event);
  const [picked, setPicked] = useState<{ key: string; selection: DaySelection } | null>(null);
  const view = buildScheduleView({
    open: gate.open,
    days,
    events: data.events,
    tripId: activeTrip ? activeTrip.id : null,
    range: activeTrip ? eventTripRange({ formTripId: activeTrip.id, activeTrip }) ?? null : null,
    rawDate: params.date,
    rawEvent: params.event,
    today: activeTrip ? todayInTimeZone(nowMs, tripTimeZone({ events: data.events, tripId: activeTrip.id, nowMs, deviceTz: tz })) : null,
    picked: picked !== null && picked.key === key ? picked.selection : null,
  });

  // 日の並びの横スクロール：選んだ日が見える所へ（チップの位置は onLayout で覚える）
  const stripRef = useRef<ScrollView>(null);
  const chipX = useRef(new Map<string, number>());
  const shownInitial = useRef(false);
  const chipKey = (s: DaySelection) => (s.kind === 'all' ? 'all' : s.date);
  const reveal = (k: string, animated: boolean) => {
    const x = chipX.current.get(k);
    if (x !== undefined) stripRef.current?.scrollTo({ x: Math.max(0, x - 48), animated });
  };
  const choose = (selection: DaySelection) => {
    setPicked({ key, selection });
    reveal(chipKey(selection), true);
  };
  const dayChip = (selection: DaySelection, label: string) => {
    const k = chipKey(selection);
    const on = chipKey(view.selection) === k;
    return (
      <View
        key={k}
        onLayout={(e) => {
          chipX.current.set(k, e.nativeEvent.layout.x);
          if (on && !shownInitial.current) {
            shownInitial.current = true;
            reveal(k, false);
          }
        }}>
        <Chip label={label} selected={on} onPress={() => choose(selection)} />
      </View>
    );
  };

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} blocked={blockedReason} />
      {!activeTrip ? (
        <>
          <Notice>{t('proplus.schedule.pickTrip')}</Notice>
          {/* 行き止まりにしない：旅行の一覧（選ぶ・作る）へ（2026-12-02） */}
          <SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />
        </>
      ) : (
        <ThemedText style={pp.muted}>{t('proplus.schedule.subtitle', { name: activeTrip.name })}</ThemedText>
      )}
      {view.dayList.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <StepButton label="‹" disabled={view.prev === null} accessibilityLabel={t('proplus.schedule.day.prev')} onPress={() => { if (view.prev !== null) choose(view.prev); }} />
          <ScrollView ref={stripRef} horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 8 }}>
            {dayChip({ kind: 'all' }, t('proplus.schedule.day.all'))}
            {view.dayList.map((date) => dayChip({ kind: 'day', date }, formatDayLabel(date, t)))}
          </ScrollView>
          <StepButton label="›" disabled={view.next === null} accessibilityLabel={t('proplus.schedule.day.next')} onPress={() => { if (view.next !== null) choose(view.next); }} />
        </View>
      )}
      {editable && <PrimaryButton title={t('proplus.schedule.add')} onPress={() => router.push('/proplus/event-edit')} />}
      {overlaps.length > 0 && <Notice>{t('proplus.schedule.overlapNotice', { count: overlaps.length })}</Notice>}
      {view.emptyDay !== null ? (
        <SectionCard>
          <ThemedText style={pp.h2}>{formatDayLabel(view.emptyDay, t)}</ThemedText>
          <ThemedText style={pp.muted}>{t('proplus.schedule.day.empty')}</ThemedText>
        </SectionCard>
      ) : days.length === 0 ? (
        activeTrip && <EmptyState title={t('proplus.schedule.empty.title')} body={t('proplus.schedule.empty.body')} />
      ) : (
        view.visibleDays.map((d) => (
          <SectionCard key={d.date}>
            <ThemedText style={pp.h2}>{formatDayLabel(d.date, t)}</ThemedText>
            <View>
              {d.events.map((e) => {
                const title = t('proplus.event.rowTitle', { time: formatEventTimeLocal(e, t, REGION_FORMAT.clock, language), title: e.title });
                const sub = joinSubParts([eventKindLabel(e.kind, t), placeName(e.placeId), timeZoneNote(e.tz, tz, t), overlapIds.has(e.id) ? t('proplus.schedule.overlapRow') : null], t);
                const isTarget = e.id === view.targetEventId;
                const mapHref = gate.open && activeTrip ? placeMapHref(e.placeId, data.places, activeTrip.id) : null;
                return (
                  <LinkRow
                    key={e.id}
                    title={title}
                    sub={sub}
                    highlighted={isTarget}
                    badge={t('proplus.schedule.target')}
                    accessibilityLabel={isTarget ? joinSubParts([title, sub, t('proplus.schedule.target')], t) : undefined}
                    onPress={() => router.push({ pathname: '/proplus/event-edit', params: { id: e.id } })}
                    action={mapHref ? {
                      label: t('proplus.schedule.openMap'),
                      accessibilityLabel: t('proplus.schedule.openMap.a11y', { name: placeName(e.placeId) ?? '' }),
                      onPress: () => router.push(internalHref(mapHref)),
                    } : undefined}
                  />
                );
              })}
            </View>
          </SectionCard>
        ))
      )}
    </ScrollView>
  );
}
