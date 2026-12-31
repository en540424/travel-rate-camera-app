/**
 * Pro+ の旅行ホームの値と文（設計書 design/pp01-plus-home-design-2026-12.md §4）。純粋関数。
 * 呼ぶ側は、契約中（`full`）で、使用中の旅行が終了日の前（`base.phase` が `after` でない）の時だけ呼ぶ。
 * 値の決めは `trip-hub-core.ts`、期間と通貨の組・レートの文・行き先は `buildTripHubScreen` の出来た物を使う。
 */
import type { TypedTranslator } from '@/i18n';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';

import { formatHomeAmount, type RateLabels } from '../../utils/format';
import { shiftDateKey } from '../../utils/history-date-core';
import { formatMonthDayShort } from '../../utils/trip-period-core';
import { openableMapUrl } from './map-link-core';
import { notePreview } from './notes-screen-core';
import { listItemsOf } from './proplus-lists-core';
import { listNotes } from './proplus-notes-core';
import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import { isLive, type AttachmentKind, type ProPlusStateV2 } from './proplus-v2-core';
import { DEFAULT_RELATIVE_AMOUNT_TEXT, reminderFireView } from './reminders-screen-core';
import { formatDayLabel, scheduleHref, todayInTimeZone } from './schedule-nav-core';
import {
  continuesInto, endZone, eventRange, eventZoneNote, groupEventsByDay, hasUsableEnd, isValidTimeZone, localToDate, timeZoneNote, wallTextAt, zoneName,
  type TripEvent,
} from './trip-events-core';
import { hubDestinations, type HubDestination, type TripHubBase, type TripHubPlus } from './trip-hub-core';
import { buildTripHubScreen, type HubHref, type HubNavRow, type HubSection } from './trip-hub-screen-core';

/** 濃いカードの「続いている予定」などの件数 */
const ONGOING_MAX = 3;
/** 持ち物の残り・未購入の題の件数 */
const TITLES_MAX = 3;
/** これより長い期間の旅行は「予定の無い日」を数えない */
const FREE_DAYS_SPAN_MAX = 90;
/** 今日の日付でない予定は、始まりがこれより先なら「あと◯時間」を出さない（日付で分かる） */
const LEFT_HOURS_MAX = 24;

export type PlusHomeHref =
  | HubHref
  | { pathname: '/proplus/event-edit'; params: { tripId: string; date: string } }
  | { pathname: '/proplus/import'; params: { tripId: string } }
  | { pathname: '/proplus/reminders-edit'; params: { id: string } | { tripId: string; eventId: string } };

export type PlusHomeInput = {
  base: Extract<TripHubBase, { kind: 'trip' }>;
  plus: Extract<TripHubPlus, { kind: 'ready' }>;
  data: ProPlusStateV2;
  now: Date;
  deviceTz: string;
  consult: boolean;
  t: TypedTranslator;
  rateLabels: RateLabels;
  /** 予定の時刻の文（`formatEventTimeLocal`）・「〜まで」（`continuingUntil`）・壁時計 `YYYY-MM-DDTHH:mm` の時刻だけの文。書式の核は画面が渡す */
  eventTime: (e: TripEvent) => string;
  untilText: (e: TripEvent, date: string) => string;
  clockText: (local: string) => string;
};

export type PlusHomeButton = { label: string; a11y: string | null; href: PlusHomeHref };
export type HomeIcon = 'schedule' | 'shopping' | 'map' | 'packing' | 'reminder' | 'note' | 'attachment' | 'records';

export type PlusHomeHero =
  /** 次の予定（日をまたいで一番近い物。選び方は `trip-hub-core.ts` と同じ） */
  | {
    kind: 'next'; label: string; left: string | null; time: string;
    /** 時刻だけの時に真（今日の予定）。日付か「終日」が付く時は偽 */
    big: boolean;
    until: string | null; title: string; sub: string; a11y: string; href: PlusHomeHref;
    /** 地図のリンクが在る場所だけ */
    map: { label: string; a11y: string; place: { mapUrl: string } } | null;
    remind: PlusHomeButton | null;
  }
  /** 次の予定が旅行の終わりまで 1 件も無い。`ongoing`＝いま行われている・続いている予定 */
  | { kind: 'none'; title: string; ongoing: { id: string; title: string; sub: string; a11y: string; href: PlusHomeHref }[]; add: PlusHomeButton; paste: PlusHomeButton }
  /** 出発前 */
  | {
    kind: 'countdown'; label: string; days: string; departure: string | null; departureHref: PlusHomeHref | null;
    packing: { heading: string; value: string | null; ratio: number; left: string | null; a11y: string; href: PlusHomeHref };
  };

export type PlusHomeBudget = {
  heading: string;
  value: string;
  /** 額の時だけ真 */
  big: boolean;
  /** 予算を 1 とした割合。合わせて 1 を超えない（購入済みを先に取り、候補は残りの幅まで） */
  bar: { purchased: number; candidate: number } | null;
  /** `failed`＝読めなかった（`value` は額でなく文） */
  stats: { label: string; value: string; failed: boolean; tone: 'purchased' | 'candidate' | 'plain' }[];
  rate: string[];
  /** 見出し・額・使った割合・件数と額を 1 つに読む */
  a11y: string;
  /** 予算未設定の時だけ旅行の編集 */
  href: PlusHomeHref | null;
};

export type PlusHomeCard = {
  key: 'guide' | 'shopping' | 'map' | 'packing' | 'reminders' | 'notes' | 'attachments';
  icon: HomeIcon;
  title: string; main: string; lines: string[]; ratio: number | null; a11y: string; href: PlusHomeHref;
};

export type PlusHome = {
  header: { name: string; badge: { text: string } | null; meta: string };
  hero: PlusHomeHero;
  budget: PlusHomeBudget;
  budgetPlace: 'afterHero' | 'afterCards';
  heading: string;
  cards: PlusHomeCard[];
  rows: { key: 'attachments' | 'records'; icon: HomeIcon; label: string; value: string; a11y: string; href: PlusHomeHref }[];
  note: string | null;
  more: { heading: string; rows: HubNavRow[] };
};

type Ctx = PlusHomeInput & {
  tripId: number;
  id: string;
  today: { date: string; tz: string };
  /** この旅行の生きている予定 */
  events: TripEvent[];
  /** これから始まる時刻つきの予定（始まる順。明日から後も入る） */
  upcoming: TripEvent[];
  /** 濃いカードに出す次の予定 */
  next: TripEvent | undefined;
  href: (key: HubDestination['key']) => HubDestination['href'] | undefined;
};

const join = (parts: (string | null)[], t: TypedTranslator): string =>
  parts.filter((x): x is string => Boolean(x)).reduce((a, b) => (a === '' ? b : t('proplus.ui.listJoin', { a, b })), '');

const partText = (state: 'loading' | 'failed', t: TypedTranslator): string =>
  t(state === 'loading' ? 'proplus.ui.loading' : 'tripCsvExport.failed');

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

const startMs = (e: TripEvent): number | null => localToDate(e.startsLocal, e.tz, e.allDay)?.getTime() ?? null;

const firstLine = (text: string | undefined): string | null => {
  const p = notePreview(text ?? '');
  return p.truncated ? `${p.text}…` : p.text || null;
};

const newest = <T extends { id: string }>(rows: readonly T[], at: (row: T) => string): T[] =>
  [...rows].sort((a, b) => at(b).localeCompare(at(a)) || a.id.localeCompare(b.id));

const mine = <T extends { tripId: number | null; deletedAt: string | null }>(rows: readonly T[], tripId: number): T[] =>
  rows.filter((r) => r.tripId === tripId && isLive(r));

/** 壁時計の文。`date` と違う日は月日を付ける（並びと 0 埋めは `formatEventTimeLocal` の日またぎと同じ） */
function whenText(c: Ctx, local: string, date: string): string {
  const time = c.clockText(local);
  return local.slice(0, 10) === date ? time : `${c.t('date.monthDayShort', { month: local.slice(5, 7), day: local.slice(8, 10) })} ${time}`;
}

/** まだ始まっていないかは実際の時刻で決める（日付変更線をこえる便の途中は、次の予定の日付が今日より前になる）。同じ時刻の順は予定の画面（`groupEventsByDay`）と同じ */
function upcomingOf(events: readonly TripEvent[], now: Date): TripEvent[] {
  return events
    .flatMap((e) => { const ms = e.allDay ? null : startMs(e); return ms !== null && ms > now.getTime() ? [{ e, ms }] : []; })
    .sort((a, b) => a.ms - b.ms || a.e.startsLocal.localeCompare(b.e.startsLocal) || String(a.e.title ?? '').localeCompare(String(b.e.title ?? '')))
    .map(({ e }) => e);
}

const eventHref = (c: Ctx, e: TripEvent) => scheduleHref(e, c.tripId, c.base.trip.inUse ? c.tripId : null);
const startText = (c: Ctx, e: TripEvent): string => (e.allDay ? c.t('proplus.event.allDay') : c.eventTime({ ...e, endsLocal: null }));

function untilPart(c: Ctx, e: TripEvent): string | null {
  if (!hasUsableEnd(e)) return null;
  const end = whenText(c, e.endsLocal!, e.startsLocal.slice(0, 10));
  const zone = endZone(e);
  return c.t('proplus.tripHome.next.until', { end: zone === e.tz ? end : c.t('proplus.event.endZoned', { end, zone: zoneName(zone) }) });
}

function leftText(c: Ctx, e: TripEvent): string | null {
  const start = e.allDay ? null : startMs(e);
  if (start === null || start <= c.now.getTime()) return null;
  // 切り上げてから分ける（59 分 30 秒は「あと1時間」）
  const total = Math.ceil((start - c.now.getTime()) / 60_000);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours >= LEFT_HOURS_MAX && e.startsLocal.slice(0, 10) !== c.today.date) return null;
  if (hours === 0) return c.t('proplus.tripHome.next.left.minutes', { minutes });
  return minutes === 0 ? c.t('proplus.tripHome.next.left.hours', { hours }) : c.t('proplus.tripHome.next.left.hoursMinutes', { hours, minutes });
}

function remindButton(c: Ctx, e: TripEvent): PlusHomeButton | null {
  const date = e.startsLocal.slice(0, 10);
  // 終日の予定は、時刻帯が読めなくても次の予定になる
  const tz = isValidTimeZone(e.tz) ? e.tz : c.today.tz;
  const button = (at: number, key: 'proplus.tripHome.remind' | 'proplus.tripHome.reminded', href: PlusHomeHref): PlusHomeButton => {
    const label = c.t(key, { time: whenText(c, wallTextAt(at, tz), date) });
    return { label, a11y: join([e.title ?? '', label], c.t), href };
  };
  const set = mine(c.data.reminders, c.tripId)
    .flatMap((r) => {
      if (r.target.type !== 'event' || r.target.eventId !== e.id || !isReminderActive(c.data, r)) return [];
      const at = reminderFireAt(c.data, r)?.getTime();
      return at !== undefined && at > c.now.getTime() ? [{ id: r.id, at }] : [];
    })
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))[0];
  if (set) return button(set.at, 'proplus.tripHome.reminded', { pathname: '/proplus/reminders-edit', params: { id: set.id } });
  // 終日の予定には「何分前」を付けられない（リマインダーの追加の画面も受け取らない）
  const start = e.allDay ? null : startMs(e);
  const at = start === null ? null : start - Number(DEFAULT_RELATIVE_AMOUNT_TEXT) * 60_000;
  if (at === null || at <= c.now.getTime()) return null;
  return button(at, 'proplus.tripHome.remind', { pathname: '/proplus/reminders-edit', params: { tripId: c.id, eventId: e.id } });
}

/** 濃いカードの時刻。今日でなければ「明日 10:00」「3/14（日）09:00」 */
function heroTime(c: Ctx, e: TripEvent): string {
  const { t, today } = c;
  const date = e.startsLocal.slice(0, 10);
  const time = startText(c, e);
  if (date === today.date) return time;
  if (date === shiftDateKey(today.date, 1)) return t('proplus.tripHome.card.tomorrow', { time });
  return t('proplus.tripHome.next.day', { date: formatMonthDayShort(date, t), weekday: t(WEEKDAY_SHORT_KEYS[new Date(date).getUTCDay()]), time });
}

function nextHero(c: Ctx, e: TripEvent): PlusHomeHero {
  const { t } = c;
  const place = c.data.places.find((p) => p.id === e.placeId && isLive(p));
  const mapUrl = place ? openableMapUrl(place) : null;
  const overlapped = c.plus.sections.overlaps.some((o) => o.spanning !== 'one' && o.ids.includes(e.id));
  const isToday = e.startsLocal.slice(0, 10) === c.today.date;
  const label = t(isToday ? 'proplus.tripHome.next.label' : 'proplus.todayFlow.next');
  const left = leftText(c, e);
  const time = heroTime(c, e);
  const until = e.allDay ? null : untilPart(c, e);
  const title = e.title ?? '';
  const sub = join([
    place?.name ?? null, firstLine(place?.memo), firstLine(e.memo),
    overlapped ? t('proplus.schedule.overlapRow') : null, e.allDay ? null : eventZoneNote(e, c.deviceTz, t),
  ], t);
  return {
    kind: 'next', label, left, time, big: isToday && !e.allDay, until, title, sub,
    a11y: join([label, left, time, until, title, sub], t),
    href: eventHref(c, e),
    map: place && mapUrl !== null
      ? { label: t('proplus.mapLink.open'), a11y: t('proplus.mapLink.open.a11y', { name: place.name }), place: { mapUrl } }
      : null,
    remind: remindButton(c, e),
  };
}

function noneHero(c: Ctx, byId: ReadonlyMap<string, TripEvent>): PlusHomeHero {
  const { t, today } = c;
  const s = c.plus.sections;
  const pick = (ids: readonly string[]) => ids.flatMap((id) => byId.get(id) ?? []);
  const row = (e: TripEvent, sub: string) => ({ id: e.id, title: e.title ?? '', sub, a11y: join([e.title ?? '', sub], t), href: eventHref(c, e) });
  // いまの予定の終わりの日が今日より前（日付変更線をこえる便）でも、日付ではなく時刻と地名で出す
  const endDay = (e: TripEvent) => { const end = (e.endsLocal ?? today.date).slice(0, 10); return end < today.date ? end : today.date; };
  const ongoing = [
    ...pick(s.todayNow).map((e) => row(e, c.untilText(e, endDay(e)))),
    ...pick(s.continuingNow).map((e) => row(e, c.untilText(e, today.date))),
  ];
  // まだ済んでいない予定が在るのに「もうありません」と言わない。終わりの無い予定は「いま」に入らないので、仮の 1 時間が過ぎるまで
  // （日付が変わった後も・時刻帯の違いで日付が今日でなくても同じ）。終わりが読めない予定は、今日から後の物だけ済んでいないとみなす
  const unfinished = ongoing.length > 0 || c.events.some((e) => {
    const end = eventRange(hasUsableEnd(e) ? e : { ...e, endsLocal: null })?.end.getTime();
    return end === undefined ? e.startsLocal.slice(0, 10) >= today.date : end > c.now.getTime();
  });
  const title = t(s.events === 0 ? 'proplus.schedule.empty.title' : unfinished ? 'proplus.hub.noUpcoming' : 'proplus.tripHome.none.trip');
  return {
    kind: 'none',
    title,
    ongoing: ongoing.slice(0, ONGOING_MAX),
    add: { label: t('proplus.tripHome.addEvent'), a11y: null, href: { pathname: '/proplus/event-edit', params: { tripId: c.id, date: today.date } } },
    paste: { label: t('proplus.import.entry'), a11y: null, href: { pathname: '/proplus/import', params: { tripId: c.id } } },
  };
}

/** 未チェックの題を 3 件まで＋「ほか◯件」 */
function titlesText(c: Ctx, rows: readonly { title: string }[]): string {
  const rest = rows.length - TITLES_MAX;
  return join([...rows.slice(0, TITLES_MAX).map((x) => x.title), rest > 0 ? c.t('proplus.search.more', { count: rest }) : null], c.t);
}

function countdownHero(c: Ctx, start: string): PlusHomeHero {
  const { t } = c;
  const departure = c.events
    .filter((e) => e.kind === 'transport' && !e.allDay && e.startsLocal.slice(0, 10) === start)
    .sort((a, b) => (startMs(a) ?? Infinity) - (startMs(b) ?? Infinity) || a.id.localeCompare(b.id))[0];
  const all = c.plus.sections.packing;
  const before = all.byPhase.before_departure;
  // 出発前の分が 0 件でも、ほかの持ち物が在れば「作る」と言わず全部の進みを出す
  const scoped = before.total > 0;
  const count = scoped ? before : all;
  const unchecked = listItemsOf(c.data, 'packing', c.tripId).filter((x) => !x.checked && (!scoped || x.phase === 'before_departure'));
  const heading = t(all.total > 0 && !scoped ? 'proplus.tripHome.card.packing' : 'proplus.tripHome.before.packing');
  const value = count.total > 0 ? t('proplus.lists.progress', { checked: count.checked, total: count.total }) : null;
  const left = all.total === 0 ? t('proplus.tripHome.before.packingEmpty')
    : unchecked.length > 0 ? t('proplus.tripHome.before.left', { items: titlesText(c, unchecked) })
      : scoped ? t('proplus.tripHome.before.packingDone') : null;
  const day = formatDayLabel(start, t);
  return {
    kind: 'countdown',
    label: t('proplus.tripHome.before.label'),
    days: t('proplus.tripHome.before.days', { count: Math.max(1, daysBetween(c.today.date, start)) }),
    departure: departure ? t('proplus.event.rowTitle', { time: `${day} ${startText(c, departure)}`, title: departure.title ?? '' }) : day,
    departureHref: departure ? eventHref(c, departure) : null,
    packing: {
      heading, value, ratio: count.total > 0 ? count.checked / count.total : 0, left,
      a11y: join([heading, value, left], t),
      href: c.href('lists')!,
    },
  };
}

/** 棒の割合。数にならない額は 0（描かない） */
function budgetBar({ budget, purchased, candidate }: { budget: number; purchased: number; candidate: number }): NonNullable<PlusHomeBudget['bar']> {
  const share = (amount: number, max: number) => (Number.isFinite(amount / budget) ? Math.min(Math.max(amount / budget, 0), max) : 0);
  const done = share(purchased, 1);
  return { purchased: done, candidate: share(candidate, 1 - done) };
}

function budgetOf(c: Ctx, before: boolean, rate: string[], edit: HubHref | null): PlusHomeBudget {
  const { t } = c;
  const b = c.base.budget;
  const r = c.base.records;
  const ready = b.state === 'ready' ? b.value : null;
  const amount = ready ? formatHomeAmount(before ? ready.budget : ready.remaining, ready.currency) : null;
  const value = amount ?? (b.state === 'none' ? t('trip.budgetUnset') : partText(b.state === 'failed' ? 'failed' : 'loading', t));
  const common = { value, big: ready !== null, href: b.state === 'none' ? edit : null };
  if (before) {
    const heading = t('tripCreated.summary.budget');
    return { ...common, heading, bar: null, stats: [], rate, a11y: join([heading, value, ...rate], t) };
  }

  // 件数は読めた時だけ付ける（読み込み中・読めないを 0 件と言わない）
  const record = (kind: 'purchased' | 'candidate'): PlusHomeBudget['stats'][number] => (r.state === 'ready'
    ? { label: t(`trip.stat.${kind}`, { count: r.value[`${kind}Count`] }), value: formatHomeAmount(r.value[`${kind}Total`], r.value.currency), failed: false, tone: kind }
    : { label: t(`converter.status.${kind}`), value: partText(r.state === 'failed' ? 'failed' : 'loading', t), failed: r.state === 'failed', tone: kind });
  const stats: PlusHomeBudget['stats'] = [record('purchased'), record('candidate')];
  if (b.state !== 'none') {
    stats.push({ label: t('tripCreated.summary.budget'), value: ready ? formatHomeAmount(ready.budget, ready.currency) : value, failed: b.state === 'failed', tone: 'plain' });
  }
  const heading = t('history.summary.remainingBudget');
  // 棒は 0〜1 で止め、読み上げは実際の割合（超えた分も言う）
  const usedText = ready ? t('proplus.tripHome.budget.used', { percent: Math.floor((ready.purchased * 100) / ready.budget) }) : null;
  return {
    ...common,
    heading,
    bar: ready ? budgetBar(ready) : null,
    stats,
    rate: [],
    a11y: join([heading, value, usedText, ...stats.map((x) => `${x.label} ${x.value}`)], t),
  };
}

type CardBody = { main: string; lines?: (string | null)[]; ratio?: number | null };

const CARD_ICONS: Record<PlusHomeCard['key'], HomeIcon> = {
  guide: 'schedule', shopping: 'shopping', map: 'map', packing: 'packing', reminders: 'reminder', notes: 'note', attachments: 'attachment',
};

function card(c: Ctx, key: PlusHomeCard['key'], title: string, href: PlusHomeHref | undefined, body: CardBody): PlusHomeCard[] {
  if (href === undefined) return [];
  const lines = (body.lines ?? []).filter((x): x is string => Boolean(x));
  return [{ key, icon: CARD_ICONS[key], title, main: body.main, lines, ratio: body.ratio ?? null, a11y: join([title, body.main, ...lines], c.t), href }];
}

/** 0 件は「まだありません」、ほかは件数の文 */
const orNone = (c: Ctx, count: number, text: () => string): string => (count === 0 ? c.t('proplus.tripHome.card.none') : text());

/** 濃いカードに出した予定を除いて 2 件（今日の残り → 明日から後） */
function guideDuring(c: Ctx): CardBody {
  const { t, today } = c;
  const s = c.plus.sections;
  const tomorrow = shiftDateKey(today.date, 1);
  const rest = c.upcoming.filter((e) => e.startsLocal.slice(0, 10) <= today.date);
  // 今日の終日が次の予定の時（時刻つきの残りは無い）は、今日のほかの終日も並べる
  const from = c.next?.allDay && c.next.startsLocal.slice(0, 10) === today.date ? today.date : tomorrow;
  const later = groupEventsByDay(c.events)
    .filter((d) => d.date >= from)
    .flatMap((d) => d.events)
    // 時刻帯の違いで、日付は明日でも既に始まった予定がある
    .filter((e) => e.allDay || c.upcoming.includes(e));
  const line = (e: TripEvent): string => {
    const date = e.startsLocal.slice(0, 10);
    const time = startText(c, e);
    const when = date === today.date ? time
      : date === tomorrow ? t('proplus.tripHome.card.tomorrow', { time })
        : `${formatMonthDayShort(date, t)} ${time}`;
    return t('proplus.event.rowTitle', { time: when, title: e.title ?? '' });
  };
  // 件数は、開いた先の「今日の流れ」と同じ、今日の日付の予定だけ
  const left = rest.filter((e) => e.startsLocal.slice(0, 10) === today.date).length;
  return {
    main: left > 0
      ? t('proplus.tripHome.card.eventsLeft', { count: left })
      : orNone(c, s.events, () => t('proplus.home.eventCount', { count: s.events })),
    lines: [...rest, ...later].filter((e) => e !== c.next).slice(0, 2).map(line),
  };
}

function guideBefore(c: Ctx, start: string): CardBody {
  const { t } = c;
  const s = c.plus.sections;
  const end = c.base.trip.endDate;
  const first = groupEventsByDay(c.events.filter((e) => e.startsLocal.slice(0, 10) === start))[0]?.events ?? [];
  let free = 0;
  if (end !== null && daysBetween(start, end) < FREE_DAYS_SPAN_MAX) {
    for (let date = start; date <= end; date = shiftDateKey(date, 1)) {
      if (!c.events.some((e) => e.startsLocal.slice(0, 10) === date || continuesInto(e, date))) free += 1;
    }
  }
  return {
    main: orNone(c, s.events, () => t('proplus.home.eventCount', { count: s.events })),
    lines: [
      first.length > 0 ? t('proplus.tripHome.card.dayTitles', { day: 1, titles: join(first.map((e) => e.title ?? ''), t) }) : null,
      free > 0 ? t('proplus.tripHome.card.freeDays', { count: free }) : null,
    ],
  };
}

function shoppingBody(c: Ctx): CardBody {
  const { t } = c;
  const { trip, daily } = c.plus.sections.shopping;
  const unchecked = listItemsOf(c.data, 'shopping', c.tripId).filter((x) => !x.checked);
  return {
    main: orNone(c, trip.total, () => t('proplus.tripHome.card.toBuy', { count: trip.unchecked })),
    // この旅行と日常の数は足さない
    lines: [join(unchecked.slice(0, TITLES_MAX).map((x) => x.title), t), daily.total > 0 ? t('proplus.hub.shoppingDaily', { count: daily.unchecked }) : null],
  };
}

function mapBody(c: Ctx, before: boolean): CardBody {
  const count = c.plus.sections.places;
  const names = newest(mine(c.data.places, c.tripId), (p) => p.createdAt).slice(0, 2).map((p) => p.name);
  return {
    main: orNone(c, count, () => c.t('proplus.tripHome.card.saved', { count })),
    lines: [join(names, c.t), before ? c.t('proplus.tripHome.card.openMap') : null],
  };
}

function packingBody(c: Ctx): CardBody {
  const { t } = c;
  const all = c.plus.sections.packing;
  if (all.total === 0) return { main: t('proplus.tripHome.card.none') };
  const { before_departure: before, before_return: back } = all.byPhase;
  const count = back.total > 0 ? back : all;
  return {
    main: t(back.total > 0 ? 'proplus.tripHome.card.beforeReturn' : 'proplus.lists.progress', { checked: count.checked, total: count.total }),
    lines: before.total === 0 ? [] : [before.checked === before.total
      ? t('proplus.tripHome.card.beforeDone')
      : t('proplus.tripHome.card.beforeLeft', { count: before.total - before.checked })],
    ratio: count.checked / count.total,
  };
}

function remindersBody(c: Ctx): CardBody {
  const { t } = c;
  const s = c.plus.sections;
  const next = s.nextReminder;
  const count = orNone(c, s.reminders, () => t('proplus.reminders.home.count', { count: s.reminders }));
  const unscheduled = (next.state === 'ready' || next.state === 'none') && next.unscheduled !== undefined
    ? t('proplus.hub.remindersUnscheduled', { count: next.unscheduled })
    : null;
  switch (next.state) {
    case 'loading': return { main: t('proplus.ui.loading') };
    case 'failed': return { main: t('proplus.schedule.reminders.failed') };
    case 'ringsOff': return { main: t('proplus.reminders.ringsOff') };
    case 'ended': return { main: t('proplus.reminders.edit.tripEnded') };
    case 'none': return { main: count, lines: [unscheduled] };
    case 'ready': {
      const row = c.data.reminders.find((r) => r.id === next.value.id);
      const fire = row ? reminderFireView(c.data, row) : null;
      if (!row || !fire) return { main: count, lines: [unscheduled] };
      return {
        main: t('proplus.tripHome.card.nextRing', { time: whenText(c, `${fire.date}T${fire.time}`, c.today.date) }),
        lines: [row.title, timeZoneNote(fire.zone, c.deviceTz, t), unscheduled],
      };
    }
  }
}

function notesBody(c: Ctx): CardBody {
  const { t } = c;
  const count = c.plus.sections.notes;
  const latest = newest(listNotes(c.data, c.tripId), (n) => n.updatedAt)[0];
  const title = latest ? latest.title || firstLine(latest.body) : null;
  return {
    main: orNone(c, count, () => t('proplus.notes.home.count', { count })),
    lines: [title ? t('proplus.tripHome.card.latest', { title }) : null],
  };
}

const KINDS: readonly AttachmentKind[] = ['image', 'pdf', 'file', 'url'];

const attachmentCount = (c: Ctx): number => KINDS.reduce((n, k) => n + c.plus.sections.attachments[k], 0);

function attachmentsBody(c: Ctx): CardBody {
  const count = attachmentCount(c);
  const titles = newest(mine(c.data.attachments, c.tripId), (a) => a.createdAt)
    .slice(0, 2)
    .map((a) => a.title || c.t(`proplus.attachments.kind.${a.kind}`));
  return { main: orNone(c, count, () => c.t('proplus.attachments.home.count', { count })), lines: [join(titles, c.t)] };
}

function rowsOf(c: Ctx): PlusHome['rows'] {
  const { t } = c;
  const row = (key: 'attachments' | 'records', icon: HomeIcon, label: string, value: string): PlusHome['rows'] => {
    const href = c.href(key);
    return href === undefined ? [] : [{ key, icon, label, value, a11y: join([label, value], t), href }];
  };
  const kinds = KINDS.flatMap((k) => {
    const count = c.plus.sections.attachments[k];
    return count > 0 ? [t('proplus.tripHome.card.kindCount', { kind: t(`proplus.attachments.kind.${k}`), count })] : [];
  });
  const r = c.base.records;
  return [
    ...row('attachments', 'attachment', t('proplus.attachments.title'), orNone(c, attachmentCount(c), () => join(kinds, t))),
    ...row('records', 'records', t('proplus.tripHome.records'), r.state === 'ready'
      ? t('tripList.meta', { candidate: r.value.candidateCount, purchased: r.value.purchasedCount })
      : partText(r.state === 'failed' ? 'failed' : 'loading', t)),
  ];
}

export function buildPlusHome(i: PlusHomeInput): PlusHome {
  const { base, plus, t } = i;
  const tripId = base.trip.id;
  const screen = buildTripHubScreen({
    route: { kind: 'none' }, base, plus, access: 'full', activeTripId: base.trip.inUse ? tripId : null, data: i.data, introHidden: true,
    consult: i.consult, deviceTz: i.deviceTz, t, eventTime: i.eventTime, untilText: i.untilText, rateLabels: i.rateLabels,
  }) as Extract<ReturnType<typeof buildTripHubScreen>, { kind: 'trip' }>;
  const section = <K extends HubSection['kind']>(kind: K) => screen.sections.find((x): x is Extract<HubSection, { kind: K }> => x.kind === kind)!;
  const head = section('head');
  const hubRows = section('rows').rows;
  const destinations = hubDestinations(tripId, 'full');

  const start = base.trip.startDate;
  const before = base.phase === 'before';
  // 「あと◯日」は端末の日付で数える。`today` が無いのは終了した旅行だけで、呼ぶ側はここへ来ない
  const today = before ? { date: todayInTimeZone(i.now.getTime(), i.deviceTz), tz: i.deviceTz } : plus.today!;
  const events = mine(i.data.events, tripId) as TripEvent[];
  const upcoming = upcomingOf(events, i.now);
  // 終日の候補が在れば、時刻つきの次より先（しおりの頭と同じ）
  const allDayId = plus.sections.nextAllDay?.id;
  const c: Ctx = {
    ...i,
    tripId,
    id: String(tripId),
    today,
    events,
    upcoming,
    next: events.find((e) => e.id === allDayId) ?? upcoming[0],
    href: (key) => destinations.find((d) => d.key === key)?.href,
  };
  const byId = new Map(c.events.map((e) => [e.id, e]));

  const guide = card(c, 'guide', t('proplus.hub.title'), { pathname: '/proplus/trip-hub', params: { tripId: c.id } },
    before ? guideBefore(c, start!) : guideDuring(c));
  const shopping = card(c, 'shopping', t('proplus.lists.shopping.title'), c.href('shopping'), shoppingBody(c));
  const map = card(c, 'map', t(before ? 'proplus.tripHome.card.places' : 'proplus.feature.map.title'), c.href('map'), mapBody(c, before));
  const reminders = card(c, 'reminders', t('proplus.reminders.title'), c.href('reminders'), remindersBody(c));
  const notes = card(c, 'notes', t('proplus.notes.title'), c.href('notes'), notesBody(c));
  const cards = before
    ? [...guide, ...reminders, ...card(c, 'attachments', t('proplus.attachments.title'), c.href('attachments'), attachmentsBody(c)), ...shopping, ...map, ...notes]
    : [...guide, ...shopping, ...map, ...card(c, 'packing', t('proplus.tripHome.card.packing'), c.href('lists'), packingBody(c)), ...reminders, ...notes];

  const daily: HubNavRow = {
    key: 'daily', label: t('proplus.tripHome.more.daily'), value: t('proplus.tripHome.card.toBuy', { count: plus.sections.shopping.daily.unchecked }),
    sub: null, href: { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } },
  };

  return {
    header: {
      name: head.name,
      badge: before ? { text: t('proplus.lists.phase.before_departure') }
        : base.phase !== 'unknown' && start !== null ? { text: t('proplus.tripHome.badge.day', { day: daysBetween(start, c.today.date) + 1 }) }
          : null,
      meta: head.meta,
    },
    hero: before ? countdownHero(c, start!) : c.next ? nextHero(c, c.next) : noneHero(c, byId),
    budget: budgetOf(c, before, section('money').rate, head.edit?.href ?? null),
    budgetPlace: before ? 'afterCards' : 'afterHero',
    heading: t(before ? 'proplus.tripHome.heading.before' : 'proplus.tripHome.heading.during'),
    cards,
    rows: before ? [] : rowsOf(c),
    note: before ? t('proplus.tripHome.before.note') : null,
    more: {
      heading: t('proplus.tripHome.more.heading'),
      rows: [...hubRows.filter((r) => r.key === 'schedule'), daily, ...hubRows.filter((r) => r.key === 'assist')],
    },
  };
}
