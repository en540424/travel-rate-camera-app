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
 * 自動の選び（今日／すべて）は、**旅行と今日の組ごとに 1 回だけ**決めて覚える（`scheduleAutoKey`・`view.settle`）。覚えた後は予定が増えても減っても動かさない
 * （別の画面で予定を足して戻った時などに、利用者が選ばないまま日が変わらない）。保存の読み込みが済む前は決めない（空の間に「すべて」で決め打ちしない）。
 * 日付が変わった・旅行を切り替えた時は新しい組＝決め直し、選ばれた日のチップへ送る。外から来る `date`・`event` は毎回検査して自動の選びより優先し、利用者が自分で選んだ日はさらに優先する。
 * 時計は、開いた時・画面に戻って来た時（`useFocusEffect`）・背景から前面に戻った時（`AppState` の `change` が `active`）に読む。タイマーは使わない。
 *
 * 直していない点（Human が実機で見て決める。TEST_CHECKLIST #146）：予定 ↔ 地図の行き来は `router.push` で積むので、行き来するほど同じ画面が重なり、戻るの回数が増える。
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, ScrollView, View } from 'react-native';

import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, LinkRow, Notice, pp, StepButton } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { formatEventTimeLocal } from '@/utils/locale-date-core';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { eventTripRange } from '@/lib/proplus/events-screen-core';
import {
  buildScheduleView, formatDayLabel, navGate, paramKey, placeMapHref, scheduleAutoKey, scheduleRevealKey, todayInTimeZone, tripTimeZone, type DaySelection,
} from '@/lib/proplus/schedule-nav-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { eventKindLabel, findOverlaps, groupEventsByDay, timeZoneNote } from '@/lib/proplus/trip-events-core';
import { useTripStore } from '@/stores/trip-store';

export default function ScheduleScreen() {
  const t = useT();
  const language = useAppLanguage();
  const access = useProPlusAccess();
  const { data, blockedReason, status } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const params = useLocalSearchParams<{ date?: string | string[]; event?: string | string[] }>();
  const editable = canEditProPlusData(access) && !blockedReason && activeTrip != null;
  const days = useMemo(() => (activeTrip ? groupEventsByDay(data.events, activeTrip.id) : []), [data.events, activeTrip]);
  const overlaps = useMemo(() => findOverlaps(days.flatMap((d) => d.events)), [days]);
  const overlapIds = new Set(overlaps.flat().map((e) => e.id));
  const placeName = (id: string | null) => (id ? data.places.find((p) => p.id === id && p.deletedAt === null)?.name ?? null : null);
  const tz = deviceTimeZone();

  // 日の切り替え：門 → 検査 → 日の並び・選び（すべて core）。「今日」は旅行の時刻帯（今に一番近い予定の時刻帯 → 端末）。
  // 時計は開いた時・画面に戻って来た時（`useFocusEffect`）・背景から前面に戻った時（`AppState` の `change` が `active`）だけ読む（タイマーは使わない）。
  // 利用者が自分で選んだ日（`picked`）は、時計が変わっても変えない
  const [nowMs, setNowMs] = useState(() => Date.now());
  useFocusEffect(useCallback(() => { setNowMs(Date.now()); }, []));
  // 背景から前面に戻った時にも読み直す（画面を開いたままアプリを閉じ、日付が変わってから戻る）。購読はこの画面がある間だけ（後片付けで外す）・`active` の時だけ読む
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') setNowMs(Date.now()); });
    return () => sub.remove();
  }, []);
  const gate = navGate(access, blockedReason);
  const key = paramKey(params.date, params.event);
  // 「今日」（旅行の時刻帯）：予定 1 件ごとに時刻帯を調べる（`Intl` の生成）ので、毎回の描画では求めない。依存は式の中で使う値の全部（予定・旅行・時計・端末の時刻帯）
  const today = useMemo(
    () => (activeTrip ? todayInTimeZone(nowMs, tripTimeZone({ events: data.events, tripId: activeTrip.id, nowMs, deviceTz: tz })) : null),
    [data.events, activeTrip, nowMs, tz],
  );
  const autoKey = scheduleAutoKey(activeTrip ? activeTrip.id : null, today);
  const [picked, setPicked] = useState<{ key: string; selection: DaySelection } | null>(null);
  // 覚えた自動の選び（今日／すべて）。旅行と今日の組（`autoKey`）ごとに 1 回だけ決め、予定の増減では動かさない
  const [auto, setAuto] = useState<{ key: string; selection: DaySelection } | null>(null);
  const view = buildScheduleView({
    open: gate.open,
    days,
    events: data.events,
    tripId: activeTrip ? activeTrip.id : null,
    range: activeTrip ? eventTripRange({ formTripId: activeTrip.id, activeTrip }) ?? null : null,
    rawDate: params.date,
    rawEvent: params.event,
    today,
    picked: picked !== null && picked.key === key ? picked.selection : null,
    auto: auto !== null && auto.key === autoKey ? auto.selection : null,
    loaded: status === 'ready',
  });
  // まだ覚えていない組の自動の選びを、描画の途中で 1 回だけ覚える（React の「前の描画の情報を持つ」書き方。覚えた後の描き直しでは settle が false になり止まる）。
  // 読み込みが済む前・門が閉じている時・旅行が無い時は core が settle を false にする（決め打ちしない）
  if (view.settle) setAuto({ key: autoKey, selection: view.auto });

  // 日の並びの横スクロール：選んだ日が見える所へ（チップの位置は onLayout で覚える）。
  // 自動で（利用者が選ぶ前に）選ばれた日は、その組（旅行・今日・外から来る値）ごとに送る＝最初の表示・読み込みが済んだ時・日付が変わった時・リンクで入り直した時。
  // チップの位置が分かる前は onLayout が、分かっていれば effect が送る。利用者が日を選んだ時は choose が送る。
  // 送った印は「組の印＋その時のチップの位置」。effect は commit の直後（レイアウトの前）に走るので、日の並びに日が増えてチップが右へずれた直後は古い位置で送ってしまう。
  // その後に onLayout が正しい位置を知らせたら、**位置が違えば送り直す**（同じ位置なら送り直さない＝利用者が自分でスクロールした後に引き戻さない）
  const stripRef = useRef<ScrollView>(null);
  const chipX = useRef(new Map<string, number>());
  const revealedAt = useRef<{ key: string; x: number } | null>(null);
  const chipKey = (s: DaySelection) => (s.kind === 'all' ? 'all' : s.date);
  const reveal = useCallback((k: string, animated: boolean) => {
    const x = chipX.current.get(k);
    if (x === undefined) return false;
    stripRef.current?.scrollTo({ x: Math.max(0, x - 48), animated });
    return true;
  }, []);
  const revealAuto = useCallback((k: string, revealFor: string) => {
    const x = chipX.current.get(k);
    if (x === undefined) return;
    const done = revealedAt.current;
    if (done !== null && done.key === revealFor && done.x === x) return;
    revealedAt.current = { key: revealFor, x };
    reveal(k, false);
  }, [reveal]);
  const revealKey = view.source === 'params' || view.source === 'auto' ? scheduleRevealKey(autoKey, key) : null;
  const shownChip = chipKey(view.selection);
  useEffect(() => {
    if (revealKey !== null) revealAuto(shownChip, revealKey);
  }, [revealKey, shownChip, revealAuto]);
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
          if (on && revealKey !== null) revealAuto(k, revealKey);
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
          {/* 行き止まりにしない：新しい旅行を作る・旅行の一覧（終了した旅行を含む）へ。旅行は選ばない（2026-12-02・H-X28 3-A） */}
          <NoTripGuide />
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
