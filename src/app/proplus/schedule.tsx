/**
 * 旅行の予定（これからの予定）。既存の「買い物カレンダー」（記録の表示）とは別の画面・別のデータ。
 * 使用中の旅行の予定を日別に表示する。時間の重なりには注意を出す。
 *
 * H-X25 5-B（B3b）：経路の引数 `tripId` があれば、その旅行（終了した旅行でもよい）の予定を出す。使用中の旅行・「終了」は変えない・旅行を勝手に選ばない。
 * 一覧に出す旅行・日の並び・日程（range）・「今日」の時刻帯・追加できるか（editable）は、**開いている旅行**で求める（使用中の旅行ではなく）。
 * 題はその旅行の名前・使用中と違う旅行を開いている時は上に案内（「旅行『…』（終了）を開いています」）・形が違う／消えた旅行は「旅行が見つかりません」。
 * **終了した旅行に「今日」は無い**ので、今日の自動の選びと `scheduleAutoKey`（今日の日付を含む組の印）を切る（`today` を null にする：日付が変わっても決め直さず、最初は「すべて」）。
 * 追加の画面・地図へは、経路で開いた時に `tripId` を渡す（`routeTripParams`・`routeMapHref`。渡さないと使用中の旅行へ入る・使用中の旅行の地図が開く）。
 *
 * 日の切り替え（PP-02）：上に日の並び（旅行の日程の日＋予定のある日＋予定が続いている日）と「すべて」。選んだ日の予定だけを時刻順に出す（「すべて」は今までの一覧と同じ）。
 * 日をまたぐ予定（H-X56）は、始まりの日の行が今までの行。途中の日・終わりの日は、その日のカードの先頭の「続いている予定」に「〜まで」の行で出す（重なりの印は続いている行にも出す。目立たせる印は始まりの日の行だけ）。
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
 * 日を 1 つ選んだ時は、その日のカードを「日ごとの流れ」にする（続いている予定 → 終日 → 時刻の順に予定・60 分以上の空き・リマインダー）。並びは `lib/proplus/schedule-day-flow-core.ts`、
 * 値は旅行ハブと同じ `buildDayDigest`。要約が開けない時と「すべて」は今までの行のまま。
 *
 * 直していない点（Human が実機で見て決める。TEST_CHECKLIST #146）：予定 ↔ 地図の行き来は `router.push` で積むので、行き来するほど同じ画面が重なり、戻るの回数が増える。
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, ScrollView, View } from 'react-native';

import { FeatureBand, FeatureCard } from '@/components/domain/FeatureHead';
import { AssistEntry } from '@/components/proplus/assist-entry';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { ShareInboxNotice } from '@/components/proplus/share-inbox-notice';
import { AccessNotice, Chip, joinSubParts, LinkRow, Notice, pp, StepButton } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { tripColorOf } from '@/config/trip-colors';
import { useOpenMapLink } from '@/hooks/use-open-map-link';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useHubPlusInput } from '@/hooks/use-trip-hub-shared';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { continuingUntil, formatEventTimeLocal } from '@/utils/locale-date-core';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { openedTripBannerMessage, openedTripTint, openedTripView, parseRouteTripId, routeTripParams, screenTripId } from '@/lib/proplus/opened-trip-core';
import {
  buildScheduleView, formatDayLabel, navGate, navUpsellOnly, paramKey, resolveScheduleScreen, routeMapHref, scheduleAutoKey, scheduleOverlaps, scheduleRevealKey, scheduleRowExtras, scheduleTripSpan, todayInTimeZone, tripTimeZone,
  type DaySelection,
} from '@/lib/proplus/schedule-nav-core';
import { attachmentRowPart } from '@/lib/proplus/attachment-owner-core';
import { buildScheduleDayFlow, dayFlowNow, dayFlowTrip, type DayFlowItem } from '@/lib/proplus/schedule-day-flow-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { eventNoteRowPart } from '@/lib/proplus/trip-links-core';
import { eventKindLabel, eventZoneNote, groupEventsByDay, timeZoneNote, type TripEvent } from '@/lib/proplus/trip-events-core';
import { useTripStore } from '@/stores/trip-store';
import { onTripBase, spacing, tripPalette } from '@/theme/tokens';

export default function ScheduleScreen() {
  const t = useT();
  const language = useAppLanguage();
  const access = useProPlusAccess();
  const { data, blockedReason, status, deleteIncomplete } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  const params = useLocalSearchParams<{ date?: string | string[]; event?: string | string[]; tripId?: string | string[] }>();
  // 経路の引数 tripId（H-X25 5-B B3b）：出す旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ（終了した旅行も読む）。
  // 旅行の行を読み終えるまで・見つからない旅行の間は、旅行の予定を出さない（`shownTripId` が null）。使用中の旅行（`activeTrip`）は、この決めの入力にだけ使う
  const route = parseRouteTripId(params.tripId);
  const listTripId = screenTripId(route, activeTripId);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  const span = scheduleTripSpan({ route, activeTrip, loaded: loadedTrip });
  // 名前を出している旅行の色。決まらない間（読み込み中・無い旅行）は null で、使用中の旅行の色を出さない
  const tint = openedTripTint({ route, activeTrip, loaded: loadedTrip });
  const tripColor = tint === null ? null : tripPalette[tripColorOf(tint)].base;
  const screen = useMemo(() => resolveScheduleScreen({ tripId: listTripId, openedGate: opened.gate }), [listTripId, opened.gate]);
  const shownTripId = screen.kind === 'ready' ? screen.tripId : null;
  const addParams = routeTripParams(route);
  const importParams = routeTripParams(route);
  const reminderParams = routeTripParams(route);
  const banner = openedTripBannerMessage(opened.banner);
  const editable = canEditProPlusData(access) && !blockedReason && shownTripId !== null;
  const days = useMemo(() => (shownTripId !== null ? groupEventsByDay(data.events, shownTripId) : []), [data.events, shownTripId]);
  const overlaps = useMemo(() => scheduleOverlaps(days), [days]);
  const overlapIds = new Set(overlaps.flat().map((e) => e.id));
  const placeName = (id: string | null) => (id ? data.places.find((p) => p.id === id && p.deletedAt === null)?.name ?? null : null);
  const openMapLink = useOpenMapLink();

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
  // 利用者が選んだ日の組の印には、開いている旅行も入れる（旅行を変えて同じ画面で開き直しても、前の旅行で選んだ日を使わない）
  const key = paramKey(params.date, params.event, shownTripId);
  // 「今日」（開いている旅行の時刻帯）：予定 1 件ごとに時刻帯を調べる（`Intl` の生成）ので、毎回の描画では求めない。依存は式の中で使う値の全部（予定・旅行・終了の印・時計）。
  // 終了した旅行は今日を決めない（null）：自動の選びは「すべて」で、組の印（`autoKey`）に今日の日付が入らない＝日付が変わっても決め直さない
  // 端末の時刻帯（`tz`）はこの中で読む：引数の無い呼び出しを描画の直下に置くと、React Compiler が最初の 1 回だけの計算にする（端末の時刻帯が変わっても古いまま）
  // `dayToday` は日ごとの流れの要約へ渡す「今日」と時刻帯（上の `today` と同じ時刻帯。終了した旅行は端末の時刻帯の形だけの値）
  const { today, tz, dayToday } = useMemo(() => {
    const tz = deviceTimeZone();
    const zone = shownTripId !== null && !span.ended ? tripTimeZone({ events: data.events, tripId: shownTripId, nowMs, deviceTz: tz }) : null;
    const today = zone === null ? null : todayInTimeZone(nowMs, zone);
    return { today, tz, dayToday: { date: today ?? todayInTimeZone(nowMs, tz), tz: zone ?? tz } };
  }, [data.events, shownTripId, span.ended, nowMs]);
  const now = useMemo(() => dayFlowNow(nowMs), [nowMs]);
  const flowTrip = useMemo(() => dayFlowTrip(shownTripId, span.ended), [shownTripId, span.ended]);
  const autoKey = scheduleAutoKey(shownTripId, today);
  const [picked, setPicked] = useState<{ key: string; selection: DaySelection } | null>(null);
  // 覚えた自動の選び（今日／すべて）。旅行と今日の組（`autoKey`）ごとに 1 回だけ決め、予定の増減では動かさない
  const [auto, setAuto] = useState<{ key: string; selection: DaySelection } | null>(null);
  const view = buildScheduleView({
    open: gate.open,
    days,
    events: data.events,
    tripId: shownTripId,
    range: span.range,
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
  // 日ごとの流れ：日を 1 つ選んだ時だけ（「すべて」は null＝今までの一覧）
  const flowDate = view.selection.kind === 'day' ? view.selection.date : null;
  // 終了した旅行の一覧は、日ごとの流れのリマインダーだけが使う（「すべて」の間は読まない）
  const plusInput = useHubPlusInput({ tripId: shownTripId, trip: flowTrip, today: dayToday, now, skipEndedTrips: flowDate === null });
  const flow = useDayFlow(plusInput, flowDate);
  const continuing = flow?.continuing ?? view.continuing;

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
        <Chip label={label} selected={on} onPress={() => choose(selection)} tone={tripColor === null ? undefined : { bg: tripColor, border: tripColor, fg: onTripBase.text }} />
      </View>
    );
  };

  // 予定の 1 行。`time`：始まりの日は時刻の文・続いている日は「〜まで」
  const eventRow = (e: TripEvent, time: string, isTarget: boolean, overlapped: boolean) => {
    const title = t('proplus.event.rowTitle', { time, title: e.title ?? '' });
    const mark = attachmentRowPart(data.attachments, { type: 'event', id: e.id });
    const noteMark = eventNoteRowPart(data.notes, e);
    // メモの件数は最後（2 行で切れる時に、時刻帯の注意を押し出さない）
    const sub = joinSubParts([eventKindLabel(e.kind, t), placeName(e.placeId), overlapped ? t('proplus.schedule.overlapRow') : null, mark ? t(mark.key, mark.params) : null, eventZoneNote(e, tz, t), noteMark ? t(noteMark.key, noteMark.params) : null], t);
    const mapHref = gate.open && shownTripId !== null ? routeMapHref(e.placeId, data.places, route, shownTripId) : null;
    // 短いメモと「地図で開く」（外の地図。リンクのある場所だけ）。右の「地図で見る」の条件は別
    const { note, linkPlace } = scheduleRowExtras({ open: gate.open, placeId: e.placeId, memo: e.memo, places: data.places });
    return (
      <LinkRow
        key={e.id}
        title={title}
        sub={sub}
        note={note ?? undefined}
        highlighted={isTarget}
        badge={t('proplus.schedule.target')}
        accessibilityLabel={isTarget ? joinSubParts([title, sub, note, t('proplus.schedule.target')], t) : undefined}
        onPress={() => router.push({ pathname: '/proplus/event-edit', params: { id: e.id } })}
        action={mapHref ? {
          label: t('proplus.schedule.openMap'),
          accessibilityLabel: t('proplus.schedule.openMap.a11y', { name: placeName(e.placeId) ?? '' }),
          onPress: () => router.push(internalHref(mapHref)),
        } : undefined}
        footer={linkPlace ? {
          label: t('proplus.mapLink.open'),
          accessibilityLabel: t('proplus.mapLink.open.a11y', { name: linkPlace.name }),
          onPress: () => openMapLink(linkPlace),
        } : undefined}
      />
    );
  };

  // 始まりの日の行（「すべて」と日ごとの流れで同じ）
  const startRow = (e: TripEvent) => {
    const isTarget = e.id === view.targetEventId;
    return eventRow(e, formatEventTimeLocal(e, t, REGION_FORMAT.clock, language), isTarget, overlapIds.has(e.id));
  };
  // 現地の壁時計 `YYYY-MM-DDTHH:mm` → 予定の行と同じ書き方の時刻（12・24 時間）
  const clockText = (local: string, zone: string) => {
    const at = { allDay: false, startsLocal: local, endsLocal: null, tz: zone, endsTz: null };
    return formatEventTimeLocal(at, t, REGION_FORMAT.clock, language);
  };

  const flowRow = (item: DayFlowItem, zone: string) => {
    if (item.kind === 'event') return startRow(item.event);
    if (item.kind === 'reminder') {
      return (
        <LinkRow
          key={`reminder-${item.id}`}
          title={t('proplus.event.rowTitle', { time: clockText(item.local, item.tz), title: item.title })}
          sub={joinSubParts([t('proplus.reminders.title'), timeZoneNote(item.tz, tz, t)], t)}
          onPress={() => router.push({ pathname: '/proplus/reminders', params: reminderParams })}
        />
      );
    }
    const hours = Math.floor(item.minutes / 60);
    const minutes = item.minutes % 60;
    const duration = minutes === 0 ? t('proplus.schedule.gap.hours', { hours }) : t('proplus.schedule.gap.hoursMinutes', { hours, minutes });
    return (
      <View key={`gap-${item.afterId}-${item.beforeId}`} accessible style={{ paddingVertical: spacing.sm }}>
        <ThemedText style={pp.muted}>
          {item.times === null
            ? t('proplus.schedule.gap.untimed', { duration })
            : t('proplus.schedule.gap.timed', { from: clockText(item.times.from, zone), to: clockText(item.times.to, zone), duration })}
        </ThemedText>
        {item.endAssumed && <ThemedText style={pp.muted}>{t('proplus.schedule.gap.assumed')}</ThemedText>}
      </View>
    );
  };
  // 日ごとの流れの、終日の予定と時刻の流れ（予定の無い日はリマインダーだけ）
  const flowBody = flow === null ? null : (
    <>
      {flow.allDay.map(startRow)}
      {flow.timeline.map((item) => flowRow(item, flow.tz))}
      {flow.remindersFailed && <ThemedText style={pp.muted}>{t('proplus.schedule.reminders.failed')}</ThemedText>}
    </>
  );

  if (navUpsellOnly({ access, status, blockedReason, deleteIncomplete })) {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
  }

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} blocked={blockedReason} />
      {screen.kind === 'tripNotFound' ? (
        // 経路で開いた旅行が見つからない（形が違う・消えた・読めない）。「使用中の旅行がありません」の案内（noTrip）とは別。使用中の旅行の予定へ落とさない
        <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
      ) : screen.kind === 'loading' ? (
        <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>
      ) : screen.kind === 'noTrip' ? (
        <>
          {/* 行き止まりにしない：新しい旅行を作る・旅行の一覧（終了した旅行を含む）へ。旅行は選ばない（2026-12-02・H-X28 3-A） */}
          <NoTripGuide />
        </>
      ) : (
        <>
          {banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}
          {opened.name !== null && <FeatureBand feature="schedule" text={t('proplus.schedule.subtitle', { name: opened.name })} trip={tint} />}
        </>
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
      {editable && <PrimaryButton title={t('proplus.schedule.add')} onPress={() => router.push({ pathname: '/proplus/event-edit', params: addParams })} />}
      {editable && <SecondaryButton title={t('proplus.import.entry')} onPress={() => router.push({ pathname: '/proplus/import', params: importParams })} />}
      {editable && <ShareInboxNotice query={routeTripParams(route)} />}
      <AssistEntry consultTripId={shownTripId} use="schedule_improve" />
      {overlaps.length > 0 && <Notice>{t('proplus.schedule.overlapNotice', { count: overlaps.length })}</Notice>}
      {view.emptyDay !== null ? (
        <FeatureCard feature="schedule" heading icon={false} title={formatDayLabel(view.emptyDay, t)}>
          {/* カードの中の間隔を行の間に入れない */}
          <View>
            <ThemedText style={pp.muted}>{t('proplus.schedule.day.empty')}</ThemedText>
            {flowBody}
          </View>
        </FeatureCard>
      ) : days.length === 0 ? (
        // 読み込みの途中は「ありません」と言わない。読めなかった時は上の知らせだけ。書けない時は促さない（メモ・リストと同じ形）
        shownTripId !== null && !blockedReason && (status !== 'ready' ? (
          <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>
        ) : (
          <EmptyState title={t('proplus.schedule.empty.title')} body={t(editable ? 'proplus.schedule.empty.body' : 'proplus.schedule.empty.readOnly')} />
        ))
      ) : (
        view.visibleDays.map((d) => (
          <FeatureCard key={d.date} feature="schedule" heading icon={false} title={formatDayLabel(d.date, t)}>
            <View>
              {continuing.length > 0 && (
                <View style={d.events.length > 0 || (flow !== null && flow.timeline.length > 0) ? { marginBottom: spacing.md } : undefined}>
                  <ThemedText style={pp.muted}>{t('proplus.event.continuing.heading')}</ThemedText>
                  {continuing.map((e) => eventRow(e, continuingUntil(e, d.date, t, REGION_FORMAT.clock, language), false, overlapIds.has(e.id)))}
                </View>
              )}
              <View>{flow === null ? d.events.map(startRow) : flowBody}</View>
            </View>
          </FeatureCard>
        ))
      )}
    </ScrollView>
  );
}

/**
 * 日ごとの流れの要約。別の hook の中の `useMemo` で覚える（入力と選んだ日が同じ描き直しでは計算しない）。
 * 画面の中に直に `useMemo` を書くと、`view` から取った値が依存になり、React Compiler が画面全体の最適化をやめる
 */
function useDayFlow(input: ReturnType<typeof useHubPlusInput>, date: string | null) {
  return useMemo(() => (date === null ? null : buildScheduleDayFlow({ ...input, date })), [input, date]);
}
