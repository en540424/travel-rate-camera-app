/**
 * 旅行の予定（これからの予定）。既存の「買い物カレンダー」（記録の表示）とは別の画面・別のデータ。
 * 使用中の旅行の予定を日別に表示する。時間の重なりには注意を出す。
 */
import { router } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, View } from 'react-native';

import { AccessNotice, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { type TypedTranslator, useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { formatEventTimeLocal } from '@/utils/locale-date-core';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { eventKindLabel, findOverlaps, groupEventsByDay, timeZoneNote } from '@/lib/proplus/trip-events-core';
import { useTripStore } from '@/stores/trip-store';

function dayLabel(date: string, t: TypedTranslator): string {
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return t('date.monthDayWeekday', { month: m, day: d, weekday: t(WEEKDAY_SHORT_KEYS[w]) });
}

export default function ScheduleScreen() {
  const t = useT();
  const language = useAppLanguage();
  const access = useProPlusAccess();
  const { data, blockedReason } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const editable = canEditProPlusData(access) && !blockedReason && activeTrip != null;
  const days = useMemo(() => (activeTrip ? groupEventsByDay(data.events, activeTrip.id) : []), [data.events, activeTrip]);
  const overlaps = useMemo(() => findOverlaps(days.flatMap((d) => d.events)), [days]);
  const overlapIds = new Set(overlaps.flat().map((e) => e.id));
  const placeName = (id: string | null) => (id ? data.places.find((p) => p.id === id && p.deletedAt === null)?.name ?? null : null);
  const tz = deviceTimeZone();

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
      {editable && <PrimaryButton title={t('proplus.schedule.add')} onPress={() => router.push('/proplus/event-edit')} />}
      {overlaps.length > 0 && <Notice>{t('proplus.schedule.overlapNotice', { count: overlaps.length })}</Notice>}
      {days.length === 0 ? (
        activeTrip && <EmptyState title={t('proplus.schedule.empty.title')} body={t('proplus.schedule.empty.body')} />
      ) : (
        days.map((d) => (
          <SectionCard key={d.date}>
            <ThemedText style={pp.h2}>{dayLabel(d.date, t)}</ThemedText>
            <View>
              {d.events.map((e) => (
                <Row
                  key={e.id}
                  title={t('proplus.event.rowTitle', { time: formatEventTimeLocal(e, t, REGION_FORMAT.clock, language), title: e.title })}
                  sub={joinSubParts([eventKindLabel(e.kind, t), placeName(e.placeId), timeZoneNote(e.tz, tz, t), overlapIds.has(e.id) ? t('proplus.schedule.overlapRow') : null], t)}
                  onPress={() => router.push({ pathname: '/proplus/event-edit', params: { id: e.id } })}
                />
              ))}
            </View>
          </SectionCard>
        ))
      )}
    </ScrollView>
  );
}
