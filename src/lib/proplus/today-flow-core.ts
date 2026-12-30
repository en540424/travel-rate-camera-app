/**
 * 旅のしおりの「今日の流れ」（PP-01。設計書 design/pp01-plus-home-design-2026-12.md §6）。純粋関数。
 * 並び（続いている予定・終日・時刻の流れ・空き・その日のリマインダー）は `buildScheduleDayFlow` のまま。ここは済み・今・次と「今」の線を足して、描く文にする。
 * 今の「今日」の節（`trip-hub-screen-core` の `todayOf`）が出していた事（いまの予定の「〜まで」・重なりの印・時刻帯の注記）は落とさない。
 */
import type { TypedTranslator } from '@/i18n';

import type { ProPlusAccess } from './proplus-access-core';
import { buildScheduleDayFlow } from './schedule-day-flow-core';
import { formatDayLabel, scheduleHref } from './schedule-nav-core';
import { eventKindLabel, eventRange, eventZoneNote, hasUsableEnd, localToDate, timeZoneNote, wallTextAt, type TripEvent } from './trip-events-core';
import type { HubPlusInput, HubSections, TripHubBase, TripHubPlus } from './trip-hub-core';
import type { HubHref, HubSection } from './trip-hub-screen-core';

export type TodayFlowHref =
  | HubHref
  | { pathname: '/proplus/event-edit'; params: { tripId: string; date: string } }
  | { pathname: '/proplus/import'; params: { tripId: string } };

export type TodayFlowButton = { label: string; a11y: string | null; href: TodayFlowHref };

export type TodayFlowRow =
  | { kind: 'allDay' | 'continuing'; id: string; time: string; title: string; sub: string; a11y: string; href: TodayFlowHref }
  | { kind: 'event'; id: string; state: 'done' | 'now' | 'next' | 'later'; time: string; title: string; sub: string; a11y: string; href: TodayFlowHref }
  | { kind: 'reminder'; id: string; time: string; title: string; sub: string; done: boolean; a11y: string; href: TodayFlowHref }
  | { kind: 'gap'; key: string; text: string }
  | { kind: 'nowLine'; text: string };

export type TodayFlow = {
  heading: string;
  byDay: TodayFlowButton;
  rows: TodayFlowRow[];
  /** 今日の予定が無い時の文（リマインダーの行だけがあっても出す） */
  empty: string | null;
  remindersFailed: string | null;
  add: TodayFlowButton;
  paste: TodayFlowButton;
};

export type TodayFlowInput = {
  /** `today` はハブの「今日」と同じ値 */
  input: HubPlusInput;
  sections: HubSections;
  deviceTz: string;
  t: TypedTranslator;
  /** 予定の時刻の文・「〜まで」の文・壁時計 `YYYY-MM-DDTHH:mm` の時刻だけの文。表示の書式は画面が渡す */
  eventTime: (e: TripEvent) => string;
  untilText: (e: TripEvent, date: string) => string;
  clockText: (local: string, tz: string) => string;
};

/** 「今日の流れ」を出す時の「今日」。出さない時（契約中でない・ほかの旅行・終了・出発前と後・日付が無い）は null */
export function todayFlowDate(access: ProPlusAccess, base: TripHubBase, plus: TripHubPlus): string | null {
  if (access !== 'full' || base.kind !== 'trip' || plus.kind !== 'ready') return null;
  if (!base.trip.inUse || base.trip.ended || (base.phase !== 'during' && base.phase !== 'unknown')) return null;
  return plus.today?.date ?? null;
}

/** `today` の節を「今日の流れ」に替える。節が無ければ、頭（と閲覧のみの知らせ）のすぐ後ろに置く */
export function withTodayFlow(sections: readonly HubSection[]): (HubSection | { kind: 'todayFlow' })[] {
  const out: (HubSection | { kind: 'todayFlow' })[] = [...sections];
  const found = sections.findIndex((s) => s.kind === 'today');
  const afterHead = sections.filter((s) => s.kind === 'head' || s.kind === 'readOnly').length;
  out.splice(found >= 0 ? found : afterHead, found >= 0 ? 1 : 0, { kind: 'todayFlow' });
  return out;
}

/** 終わりが分からない予定は、仮の 1 時間 */
const endMs = (e: TripEvent, assumed = !hasUsableEnd(e)): number => eventRange(assumed ? { ...e, endsLocal: null } : e)?.end.getTime() ?? Infinity;
const startMs = (e: TripEvent): number => localToDate(e.startsLocal, e.tz)?.getTime() ?? Infinity;

/** 流れが作れない（読み込み中・止まっている・権利が無い）時は null：画面は今までの節を出す */
export function buildTodayFlow(i: TodayFlowInput): TodayFlow | null {
  const { input, sections, t, deviceTz } = i;
  const { tripId, today: { date } } = input;
  if (input.access !== 'full' || tripId === null) return null;
  const flow = buildScheduleDayFlow({ ...input, date });
  if (flow === null) return null;

  const now = input.now.getTime();
  const id = String(tripId);
  const join = (parts: (string | null)[]) => parts.filter((x): x is string => Boolean(x)).reduce((a, b) => (a === '' ? b : t('proplus.ui.listJoin', { a, b })), '');
  const byId = new Map(input.state.events.map((e) => [e.id, e]));
  const overlapped = new Set(sections.overlaps.filter((o) => o.spanning !== 'one').flatMap((o) => o.ids));
  const facts = (e: TripEvent) => [
    eventKindLabel(e.kind, t),
    e.placeId === null ? null : input.state.places.find((p) => p.id === e.placeId && p.deletedAt === null)?.name ?? null,
    overlapped.has(e.id) ? t('proplus.schedule.overlapRow') : null,
    eventZoneNote(e, deviceTz, t),
  ].filter((x): x is string => Boolean(x));
  const href = (e: TripEvent): TodayFlowHref => scheduleHref(e, tripId, tripId);
  // いまの予定の終わりの日が今日より前（日付変更線をこえる便）でも、日付ではなく時刻と地名で出す（今の節と同じ）
  const endDay = (e: TripEvent) => { const end = (e.endsLocal ?? date).slice(0, 10); return end < date ? end : date; };

  // 終わった続きの予定は出さない（今の節と同じ）
  const continuing = flow.continuing.filter((e) => sections.continuingNow.includes(e.id));
  const timed = flow.timeline.flatMap((x) => (x.kind === 'event' ? [x.event] : []));
  // 今日が始まりでも続きでもない、いまの予定（日付変更線をこえる便）
  const listed = new Set([...timed, ...flow.allDay, ...flow.continuing].map((e) => e.id));
  const crossing = sections.todayNow.flatMap((x) => (listed.has(x) ? [] : byId.get(x) ?? []));
  const nextId = timed.find((e) => { const ms = startMs(e); return ms > now && ms !== Infinity; })?.id ?? null;

  // 予定に付いたこれから鳴るリマインダーは、今日の行がある予定の補足にまとめる（明日の予定の物は、行のまま残す）
  const shown = new Set([...timed, ...crossing, ...flow.allDay, ...continuing].map((e) => e.id));
  const attached = new Map<string, string[]>();
  const merged = new Set<string>();
  for (const x of flow.timeline) {
    if (x.kind !== 'reminder') continue;
    const target = input.state.reminders.find((r) => r.id === x.id)?.target;
    if (target?.type !== 'event' || !shown.has(target.eventId)) continue;
    merged.add(x.id);
    // 鳴り終わった物に「知らせます」と言わない
    if ((localToDate(x.local, x.tz)?.getTime() ?? 0) <= now) continue;
    attached.set(target.eventId, [...(attached.get(target.eventId) ?? []), t('proplus.tripHome.reminded', { time: i.clockText(x.local, x.tz) })]);
  }
  const reminded = (e: TripEvent) => attached.get(e.id) ?? [];

  const dayRow = (kind: 'allDay' | 'continuing', e: TripEvent, time: string): TodayFlowRow => {
    const sub = join([...facts(e), ...reminded(e)]);
    const title = e.title ?? '';
    return { kind, id: e.id, time, title, sub, a11y: join([time, title, sub]), href: href(e) };
  };
  const eventRow = (e: TripEvent, state: 'done' | 'now' | 'next' | 'later', time: string, until: string | null): TodayFlowRow => {
    const rest = [until, ...facts(e), ...reminded(e)].filter((x): x is string => Boolean(x));
    const title = e.title ?? '';
    const mark = state === 'done' ? t('proplus.todayFlow.done') : state === 'next' ? t('proplus.todayFlow.next') : null;
    return {
      kind: 'event', id: e.id, state, time, title,
      sub: join([state === 'done' ? t('proplus.todayFlow.done') : null, ...rest]),
      a11y: join([mark, time, title, ...rest]), href: href(e),
    };
  };

  const entries: { ms: number; row: TodayFlowRow }[] = [];
  for (const x of flow.timeline) {
    if (x.kind === 'event') {
      const e = x.event;
      const ms = startMs(e);
      const state = e.id === nextId ? 'next' : ms > now ? 'later' : endMs(e) <= now ? 'done' : 'now';
      // 終わりが次の日より後の予定は、月日と時刻の分かる「始まり〜終わり」にする
      const until = !hasUsableEnd(e) ? null : endDay(e) === date && (e.endsLocal ?? '').slice(0, 10) > date ? i.eventTime(e) : i.untilText(e, endDay(e));
      entries.push({ ms, row: eventRow(e, state, i.eventTime({ ...e, endsLocal: null }), until) });
    } else if (x.kind === 'reminder') {
      if (merged.has(x.id)) continue;
      const ms = localToDate(x.local, x.tz)?.getTime() ?? Infinity;
      const done = ms <= now;
      const time = i.clockText(x.local, x.tz);
      const sub = join([t('proplus.reminders.title'), timeZoneNote(x.tz, deviceTz, t)]);
      entries.push({
        ms,
        row: {
          kind: 'reminder', id: x.id, time, title: x.title, sub, done,
          a11y: join([done ? t('proplus.todayFlow.done') : null, time, x.title, sub]),
          href: { pathname: '/proplus/reminders', params: { tripId: id } },
        },
      });
    } else {
      const hours = Math.floor(x.minutes / 60);
      const minutes = x.minutes % 60;
      const duration = minutes === 0 ? t('proplus.schedule.gap.hours', { hours }) : t('proplus.schedule.gap.hoursMinutes', { hours, minutes });
      const text = x.times === null
        ? t('proplus.schedule.gap.untimed', { duration })
        : t('proplus.schedule.gap.timed', { from: i.clockText(x.times.from, flow.tz), to: i.clockText(x.times.to, flow.tz), duration });
      const after = byId.get(x.afterId);
      entries.push({
        ms: after ? endMs(after, x.endAssumed) : Infinity,
        row: { kind: 'gap', key: `${x.afterId}-${x.beforeId}`, text: x.endAssumed ? `${text}\n${t('proplus.schedule.gap.assumed')}` : text },
      });
    }
  }
  for (const e of crossing) entries.push({ ms: startMs(e), row: eventRow(e, 'now', i.untilText(e, endDay(e)), null) });
  // 読めない時刻（Infinity）どうしは元の順のまま
  entries.sort((a, b) => (a.ms < b.ms ? -1 : a.ms > b.ms ? 1 : 0));

  const rows: TodayFlowRow[] = [
    ...continuing.map((e) => dayRow('continuing', e, i.untilText(e, date))),
    ...flow.allDay.map((e) => dayRow('allDay', e, i.eventTime(e))),
  ];
  const noEvents = rows.length === 0 && timed.length === 0 && crossing.length === 0;
  const later = entries.findIndex((x) => x.ms > now);
  const line = later < 0 ? entries.length : later;
  rows.push(...entries.map((x) => x.row));
  // 「今」の線は、始まりが今より後の最初の行の前（無ければ最後）
  if (rows.length > 0) {
    rows.splice(rows.length - entries.length + line, 0, { kind: 'nowLine', text: t('proplus.todayFlow.now', { time: i.clockText(wallTextAt(now, flow.tz), flow.tz) }) });
  }

  return {
    heading: t('proplus.hub.today', { date: formatDayLabel(date, t) }),
    byDay: { label: t('proplus.todayFlow.byDay'), a11y: null, href: { pathname: '/proplus/schedule', params: { date, tripId: id } } },
    rows,
    // 今日もう終わった続きの予定だけなら、「ありません」ではなく「もうありません」
    empty: noEvents ? t(sections.events === 0 ? 'proplus.schedule.empty.title' : flow.continuing.length > 0 ? 'proplus.tripHome.none.over' : 'proplus.tripHome.none.today') : null,
    remindersFailed: flow.remindersFailed ? t('proplus.schedule.reminders.failed') : null,
    add: { label: t('proplus.tripHome.addEvent'), a11y: null, href: { pathname: '/proplus/event-edit', params: { tripId: id, date } } },
    paste: { label: t('proplus.import.entry'), a11y: null, href: { pathname: '/proplus/import', params: { tripId: id } } },
  };
}
