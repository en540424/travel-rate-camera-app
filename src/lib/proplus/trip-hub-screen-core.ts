/**
 * PP-01 旅行ハブの画面（設計書 design/pp01-hub-screen-and-pp02-day-flow-design-2026-12.md §1・§2・§2-1・§4）。純粋関数。
 * 値の決め（残り予算・次の予定・件数・状態）は `trip-hub-core.ts` のまま。ここは、部分の並び・行・行き先・出す文を決めるだけで、画面は返った物を描く。
 * 読み込み中・失敗は、その部分だけに出す（0 件・0 円にしない）。書き込み・通信はしない。
 */
import type { CurrencyCode } from '@/constants/currencies';
import type { MessageKey, TypedTranslator } from '@/i18n';

import { formatHomeAmount, formatManualRate, formatTripRate, type RateLabels } from '../../utils/format';
import { formatTripPeriod } from '../../utils/trip-period-core';
import { providerKeyOf } from '../fx/fx-screen-core';
import { regionNameKey, type RegionCode } from '../trip-regions-core';
import type { RouteTripId } from './opened-trip-core';
import type { ProPlusAccess } from './proplus-access-core';
import { reminderFireView } from './reminders-screen-core';
import type { ProPlusStateV2 } from './proplus-v2-core';
import { formatDayLabel, scheduleHref, type ScheduleHref } from './schedule-nav-core';
import { eventKindLabel, eventZoneNote, hasUsableEnd, type TripEvent } from './trip-events-core';
import {
  hubDestinations, type HubDestination, type HubPart, type HubRate, type HubRecords, type TripHubBase, type TripHubPlus,
} from './trip-hub-core';

/** 「今日」の欄に出す、これから始まる予定の件数 */
export const HUB_TODAY_NEXT_MAX = 3;

export type HubHref =
  | HubDestination['href']
  | ScheduleHref
  | { pathname: '/proplus/schedule'; params: { date?: string; tripId: string } }
  | { pathname: '/proplus/reminders'; params: { tripId: string } }
  | { pathname: '/proplus/assist'; params: { tripId: string } }
  | { pathname: '/proplus/lists'; params: { kind: 'shopping'; scope: 'daily' } }
  | '/proplus/plans'
  /** 使用中の旅行が無い時の旅行タブの地図の行（全部の場所・UX-02 U9b） */
  | '/proplus/map';

export type HubLine = { text: string; href: HubHref | null };

export type HubHero =
  | { kind: 'loading'; text: string }
  | { kind: 'failed'; text: string }
  /** 次の予定 */
  | { kind: 'next'; label: string; time: string; title: string; sub: string; href: HubHref; reminder: HubLine | null }
  /** 予定が 0 件（`noEvents`）・予定はあるが、これから始まる予定が時刻つきも終日も無い（`noUpcoming`） */
  | { kind: 'noEvents' | 'noUpcoming'; title: string; body: string | null; button: { label: string; href: HubHref }; reminder: HubLine | null }
  /** `big` が偽＝値が読み込み中・失敗（大きく出さない） */
  | { kind: 'money'; label: string; value: string; big: boolean; sub: string | null; href: HubHref | null };

export type HubEventRow = { id: string; title: string; sub: string; href: HubHref };
export type HubStat = { label: string; value: string };
export type HubNavRow = { key: string; label: string; value: string | null; sub: string | null; href: HubHref };

export type HubSection =
  | {
    kind: 'head';
    name: string;
    badge: { text: string; live: boolean } | null;
    /** 期間と通貨の組（分かる物だけ） */
    meta: string;
    hero: HubHero;
    edit: { label: string; href: HubHref } | null;
    canSwitch: boolean;
  }
  | { kind: 'readOnly'; text: string }
  | { kind: 'today'; heading: string; rows: HubEventRow[]; count: { label: string; href: HubHref } }
  | { kind: 'packing'; text: string; ratio: number; href: HubHref }
  | {
    kind: 'money';
    heading: string;
    budget: HubStat | null;
    records: { kind: 'note'; text: string } | { kind: 'stats'; candidate: HubStat; purchased: HubStat };
    rate: string[];
  }
  | { kind: 'intro'; text: string; href: HubHref }
  | { kind: 'rows'; heading: string; loading: string | null; rows: HubNavRow[] };

export type HubScreen =
  | { kind: 'loading'; text: string }
  | { kind: 'notFound'; text: string }
  | { kind: 'failed'; text: string; retry: string }
  /** 使用中の旅行が無い。案内は画面の `NoTripGuide` */
  | { kind: 'noTrip'; accessNotice: boolean; blocked: string | null; saveUnknown: string | null; daily: HubNavRow | null }
  | { kind: 'trip'; tripId: number; accessNotice: boolean; blocked: string | null; saveUnknown: string | null; sections: HubSection[] };

export type HubScreenInput = {
  /** 経路の引数 `tripId` の読み結果 */
  route: RouteTripId;
  base: TripHubBase;
  plus: TripHubPlus;
  access: ProPlusAccess;
  activeTripId: number | null;
  /** 予定の題・場所・リマインダーの題を引く（読むだけ） */
  data: ProPlusStateV2;
  introHidden: boolean;
  /** AI に相談を開けるか（`canConsult`。省くと出さない） */
  consult?: boolean;
  /** この旅行の「行く国・地域」（名前と期間の行に出す。省くと出さない） */
  regions?: readonly RegionCode[];
  deviceTz: string;
  t: TypedTranslator;
  /** 予定の時刻の文と「〜まで」の文。表示の書式は画面が渡す（Pro+ の核は書式の核を読まない決まり） */
  eventTime: (e: TripEvent) => string;
  untilText: (e: TripEvent, date: string) => string;
  rateLabels: RateLabels;
};

type ReadyPlus = Extract<TripHubPlus, { kind: 'ready' }>;
type TripBase = Extract<TripHubBase, { kind: 'trip' }>;

const join = (parts: (string | null)[], t: TypedTranslator): string =>
  parts.filter((x): x is string => Boolean(x)).reduce((a, b) => (a === '' ? b : t('proplus.ui.listJoin', { a, b })), '');

const partText = (state: 'loading' | 'failed', t: TypedTranslator): string =>
  t(state === 'loading' ? 'proplus.ui.loading' : 'tripCsvExport.failed');

function placeName(data: ProPlusStateV2, id: string | null): string | null {
  return id === null ? null : data.places.find((p) => p.id === id && p.deletedAt === null)?.name ?? null;
}

/** この旅行の、重なりの印を付ける予定（連泊とその間の予定の組は除く：予定の画面の `isNotableOverlap` と同じ） */
function overlapIdsOf(plus: ReadyPlus): ReadonlySet<string> {
  return new Set(plus.sections.overlaps.filter((o) => o.spanning !== 'one').flatMap((o) => o.ids));
}

function reminderLine(i: HubScreenInput, plus: ReadyPlus, tripId: number): HubLine | null {
  const next = plus.sections.nextReminder;
  const href: HubHref = { pathname: '/proplus/reminders', params: { tripId: String(tripId) } };
  if (next.state === 'loading') return { text: i.t('proplus.ui.loading'), href: null };
  if (next.state === 'failed') return { text: i.t('proplus.schedule.reminders.failed'), href: null };
  if (next.state === 'none' && next.unscheduled !== undefined) return { text: i.t('proplus.hub.remindersUnscheduled', { count: next.unscheduled }), href };
  if (next.state !== 'ready') return null;
  const row = i.data.reminders.find((r) => r.id === next.value.id);
  const fire = row ? reminderFireView(i.data, row) : null;
  if (!row || !fire) return null;
  const text = i.t('proplus.reminders.next', { title: row.title, date: fire.date, time: fire.time, tz: fire.zone });
  return { text: join([text, next.unscheduled === undefined ? null : i.t('proplus.hub.remindersUnscheduled', { count: next.unscheduled })], i.t), href };
}

function nextHero(i: HubScreenInput, plus: ReadyPlus, tripId: number, e: TripEvent): HubHero {
  const { t } = i;
  const date = e.startsLocal.slice(0, 10);
  const until = !e.allDay && hasUsableEnd(e) ? i.untilText(e, date) : null;
  return {
    kind: 'next',
    // 「今日」かは、要約の「今日」と比べる（端末の日付で比べない）
    label: t('proplus.hub.next', { date: date === plus.today?.date ? t('date.today') : formatDayLabel(date, t) }),
    time: e.allDay ? t('proplus.event.allDay') : i.eventTime({ ...e, endsLocal: null }),
    title: e.title ?? '',
    sub: join([until, eventKindLabel(e.kind, t), placeName(i.data, e.placeId), overlapIdsOf(plus).has(e.id) ? t('proplus.schedule.overlapRow') : null, e.allDay ? null : eventZoneNote(e, i.deviceTz, t)], t),
    href: scheduleHref(e, tripId, i.activeTripId),
    reminder: reminderLine(i, plus, tripId),
  };
}

/** 購入済みの合計（大きく） */
function purchasedHero(records: HubPart<HubRecords>, sub: string | null, href: HubHref | null, t: TypedTranslator): HubHero {
  const label = t('converter.status.purchased');
  if (records.state === 'ready') {
    return { kind: 'money', label, value: formatHomeAmount(records.value.purchasedTotal, records.value.currency), big: true, sub, href };
  }
  const value = partText(records.state === 'failed' ? 'failed' : 'loading', t);
  return { kind: 'money', label, value, big: false, sub, href };
}

/** 残り予算の文（予算が未設定なら null） */
function remainingText(base: TripBase, t: TypedTranslator): string | null {
  const b = base.budget;
  if (b.state === 'none') return null;
  if (b.state === 'ready') return t('home.hero.remaining', { amount: formatHomeAmount(b.value.remaining, b.value.currency) });
  return join([t('history.summary.remainingBudget'), partText(b.state, t)], t);
}

function moneyHero(base: TripBase, t: TypedTranslator): HubHero {
  const b = base.budget;
  if (base.trip.ended || b.state === 'none') return purchasedHero(base.records, base.trip.ended ? remainingText(base, t) : null, null, t);
  const label = t('history.summary.remainingBudget');
  if (b.state !== 'ready') return { kind: 'money', label, value: partText(b.state, t), big: false, sub: null, href: null };
  return {
    kind: 'money', label, value: formatHomeAmount(b.value.remaining, b.value.currency), big: true,
    sub: t('tripList.budget', { amount: formatHomeAmount(b.value.budget, b.value.currency) }), href: null,
  };
}

function heroOf(i: HubScreenInput, base: TripBase): HubHero {
  const { plus, t } = i;
  const tripId = base.trip.id;
  if (plus.kind === 'loading') return { kind: 'loading', text: t('proplus.ui.loading') };
  // 無料・Pro・読めない時
  if (plus.kind !== 'ready') return moneyHero(base, t);
  if (base.trip.ended) {
    const records = hubDestinations(tripId, i.access).find((d) => d.key === 'records');
    return purchasedHero(base.records, remainingText(base, t), records?.href ?? null, t);
  }
  // 終日の候補があれば、時刻つきの次より先（選び方は値の核。§2-1）
  const next = plus.sections.nextAllDay ?? plus.sections.nextEvent;
  const event = next === null ? undefined : i.data.events.find((e) => e.id === next.id);
  if (event) return nextHero(i, plus, tripId, event);
  const none = plus.sections.events === 0;
  return {
    kind: none ? 'noEvents' : 'noUpcoming',
    title: t(none ? 'proplus.schedule.empty.title' : 'proplus.hub.noUpcoming'),
    // 契約切れ（閲覧のみ）には、登録を勧めない
    body: none && i.access !== 'read_only' ? t('proplus.schedule.empty.body') : null,
    button: { label: t('proplus.hub.openSchedule'), href: { pathname: '/proplus/schedule', params: { tripId: String(tripId) } } },
    reminder: reminderLine(i, plus, tripId),
  };
}

function headOf(i: HubScreenInput, base: TripBase): HubSection {
  const { t } = i;
  const { trip, rate } = base;
  const pair = rate.state === 'ready'
    ? `${rate.value.local} → ${rate.value.home}`
    : rate.reason === 'domestic' ? t('rateSetup.hero.domestic') : null;
  const edit = hubDestinations(trip.id, i.access).find((d) => d.key === 'edit');
  return {
    kind: 'head',
    name: trip.name,
    badge: trip.ended
      ? { text: t('trip.badge.ended'), live: false }
      : trip.inUse ? { text: t('trip.badge.inUse'), live: true } : null,
    meta: join([formatTripPeriod(trip.startDate, trip.endDate, t), ...(i.regions ?? []).map((code) => t(regionNameKey(code))), pair], t),
    hero: heroOf(i, base),
    // 閲覧のみの旅行では出さない。終了した旅行の編集画面には「再開」がある（旅行の記録の画面のボタンと同じ文）
    edit: edit && trip.recordable ? { label: t(trip.ended ? 'tripRecords.button.editResume' : 'trip.action.edit'), href: edit.href } : null,
    // 経路の引数で開いた時は出さない（切り替えても画面の旅行は変わらない）
    canSwitch: i.route.kind === 'none' && trip.inUse,
  };
}

function todayOf(i: HubScreenInput, base: TripBase, plus: ReadyPlus): HubSection | null {
  const { t } = i;
  const s = plus.sections;
  if (plus.today === null) return null;
  if (base.phase !== 'during' && s.todayEvents.length === 0 && s.continuing.length === 0 && s.todayNow.length === 0) return null;
  const { date } = plus.today;
  const tripId = base.trip.id;
  const byId = new Map(i.data.events.map((e) => [e.id, e]));
  const overlapped = overlapIdsOf(plus);
  const row = (e: TripEvent, time: string): HubEventRow => ({
    id: e.id,
    title: t('proplus.event.rowTitle', { time, title: e.title ?? '' }),
    sub: join([eventKindLabel(e.kind, t), placeName(i.data, e.placeId), overlapped.has(e.id) ? t('proplus.schedule.overlapRow') : null, eventZoneNote(e, i.deviceTz, t)], t),
    href: scheduleHref(e, tripId, i.activeTripId),
  });
  const pick = (ids: readonly string[]) => ids.flatMap((id) => byId.get(id) ?? []);
  const startRow = (e: TripEvent) => row(e, i.eventTime(e));
  // いまの予定の終わりの日が今日より前（日付変更線をこえる便）でも、日付ではなく時刻と地名で出す
  const endDay = (e: TripEvent) => { const end = (e.endsLocal ?? date).slice(0, 10); return end < date ? end : date; };
  return {
    kind: 'today',
    heading: t('proplus.hub.today', { date: formatDayLabel(date, t) }),
    rows: [
      ...pick(s.continuingNow).map((e) => row(e, i.untilText(e, date))),
      ...pick(s.todayAllDay).map(startRow),
      ...pick(s.todayNow).map((e) => row(e, i.untilText(e, endDay(e)))),
      ...pick(s.todayUpcoming.slice(0, HUB_TODAY_NEXT_MAX)).map(startRow),
    ],
    count: {
      // 今日始まる予定・続いている予定・いまの予定（同じ予定は 1 回）
      label: t('proplus.hub.todayCount', { count: new Set([...s.todayEvents, ...s.continuing, ...s.todayNow]).size }),
      href: { pathname: '/proplus/schedule', params: { date, tripId: String(tripId) } },
    },
  };
}

function packingOf(i: HubScreenInput, base: TripBase, plus: ReadyPlus): HubSection | null {
  const { checked, total } = plus.sections.packing.byPhase.before_departure;
  if (base.phase !== 'before' || total === 0) return null;
  const lists = hubDestinations(base.trip.id, i.access).find((d) => d.key === 'lists');
  if (!lists) return null;
  return { kind: 'packing', text: i.t('proplus.hub.packing', { checked, total }), ratio: checked / total, href: lists.href };
}

function moneyOf(i: HubScreenInput, base: TripBase): HubSection {
  const { t } = i;
  const b = base.budget;
  const budget: HubStat | null = b.state === 'none'
    ? null
    : {
      label: t('history.summary.remainingBudget'),
      value: b.state === 'ready'
        ? t('proplus.hub.budgetValue', { remaining: formatHomeAmount(b.value.remaining, b.value.currency), budget: formatHomeAmount(b.value.budget, b.value.currency) })
        : partText(b.state, t),
    };
  const r = base.records;
  const records: Extract<HubSection, { kind: 'money' }>['records'] = r.state === 'ready'
    ? {
      kind: 'stats',
      candidate: { label: t('trip.stat.candidate', { count: r.value.candidateCount }), value: formatHomeAmount(r.value.candidateTotal, r.value.currency) },
      purchased: { label: t('trip.stat.purchased', { count: r.value.purchasedCount }), value: formatHomeAmount(r.value.purchasedTotal, r.value.currency) },
    }
    : { kind: 'note', text: partText(r.state === 'failed' ? 'failed' : 'loading', t) };

  const rate: string[] = [];
  if (base.rate.state === 'none') {
    const key: MessageKey = base.rate.reason === 'domestic' ? 'rateSetup.hero.domestic' : base.rate.reason === 'unset' ? 'converter.rateUnset' : 'fx.provenance.autoMissing';
    rate.push(t(key));
  } else {
    rate.push(...hubRateLines(base.rate.value, t, i.rateLabels));
  }
  return { kind: 'money', heading: t('proplus.hub.money'), budget, records, rate };
}

/** 旅行のレートの行（値・出どころ・古さ）。「AI に相談」の端末の答えも同じ物を出す */
export function hubRateLines(v: HubRate, t: TypedTranslator, rateLabels: RateLabels): string[] {
  const format = v.mode === 'manual' ? formatManualRate : formatTripRate;
  const lines = [format(v.storedRate, v.local as CurrencyCode, v.home, rateLabels)];
  lines.push(v.mode === 'manual' || v.date === null
    ? t('record.rateSource.manual')
    : t('fx.provenance.auto', { provider: t(providerKeyOf(v.provider) as MessageKey), date: v.date }));
  // 換算に使えない値は、その理由を添える。終了した旅行は古さの印を付けない（`staleness` が null。値の核の決め）
  if (!v.usable && v.staleness !== null) lines.push(t(v.staleness === 'needs_confirmation' ? 'fx.state.needsConfirmation' : 'fx.state.unavailable'));
  else if (v.staleness === 'stale' || v.staleness === 'needs_confirmation') lines.push(t('fx.state.stale'));
  return lines;
}

const ROW_ORDER = ['schedule', 'reminders', 'lists', 'shopping', 'notes', 'attachments', 'map', 'records'] as const;

function rowsOf(i: HubScreenInput, base: TripBase): HubSection {
  const { t, plus } = i;
  const s = plus.kind === 'ready' ? plus.sections : null;
  const destinations = hubDestinations(base.trip.id, i.access);
  const r = base.records;
  const recordsValue = r.state === 'ready'
    ? t('tripList.meta', { candidate: r.value.candidateCount, purchased: r.value.purchasedCount })
    : partText(r.state === 'failed' ? 'failed' : 'loading', t);

  const content = (key: (typeof ROW_ORDER)[number]): Omit<HubNavRow, 'key' | 'href'> | null => {
    if (key === 'records') return { label: t('nav.tripRecords'), value: recordsValue, sub: null };
    // Pro+ の行は、Pro+ の部分が読めた時だけ（それ以外は「旅行の記録」だけ）
    if (s === null) return null;
    const row = (label: MessageKey, value: string | null, sub: string | null = null) => ({ label: t(label), value, sub });
    switch (key) {
      case 'schedule': return row('proplus.feature.schedule.title', t('proplus.home.eventCount', { count: s.events }));
      case 'reminders': return row('proplus.reminders.title', t('proplus.reminders.home.count', { count: s.reminders }));
      case 'lists': return row('proplus.lists.packing.title', s.packing.total > 0
        ? t('proplus.lists.progress', { checked: s.packing.checked, total: s.packing.total })
        : t('proplus.lists.home.count', { count: 0 }));
      // この旅行と日常の数は足さない
      case 'shopping': return row('proplus.lists.shopping.title',
        t('proplus.hub.shoppingTrip', { count: s.shopping.trip.unchecked }),
        s.shopping.daily.total > 0 ? t('proplus.hub.shoppingDaily', { count: s.shopping.daily.unchecked }) : null);
      case 'notes': return row('proplus.notes.title', t('proplus.notes.home.count', { count: s.notes }));
      case 'attachments': return row('proplus.attachments.title', t('proplus.attachments.home.count', {
        count: s.attachments.image + s.attachments.pdf + s.attachments.file + s.attachments.url,
      }));
      case 'map': return row('proplus.feature.map.title', t('proplus.home.placeCount', { count: s.places }));
    }
  };

  return {
    kind: 'rows',
    heading: t('proplus.lists.scope.trip'),
    loading: plus.kind === 'loading' ? t('proplus.ui.loading') : null,
    rows: [
      ...ROW_ORDER.flatMap((key) => {
        const d = destinations.find((x) => x.key === key);
        const c = d ? content(key) : null;
        return d && c ? [{ key, ...c, href: d.href }] : [];
      }),
      ...(i.consult === true ? [{ key: 'assist', label: t('proplus.assist.title'), value: null, sub: null, href: { pathname: '/proplus/assist' as const, params: { tripId: String(base.trip.id) } } }] : []),
    ],
  };
}

export function buildTripHubScreen(i: HubScreenInput): HubScreen {
  const { base, plus, t } = i;
  const notFound: HubScreen = { kind: 'notFound', text: t('proplus.openedTrip.notFound') };
  // 形の違う引数は、使用中の旅行へ落とさない
  if (i.route.kind === 'invalid') return notFound;
  if (base.kind === 'loading') return { kind: 'loading', text: t('proplus.ui.loading') };
  if (base.kind === 'missing') return notFound;
  if (base.kind === 'failed') return { kind: 'failed', text: t('tripCsvExport.failed'), retry: t('tripCsvExport.retry') };

  // 削除の途中（`deleteIncomplete`）は、メモなどの画面と同じ理由の語にする
  const blocked = plus.kind !== 'blocked' ? null : plus.reason === 'deleteIncomplete' ? 'read_error' : plus.reason;
  const saveUnknown = (plus.kind === 'ready' || plus.kind === 'no_trip') && plus.notice === 'saveUnknown' ? t('proplus.notes.saveUnknown') : null;
  // 頭の `AccessNotice`：読めない時と、契約切れ（閲覧のみ。予定の画面と同じ案内）
  const accessNotice = blocked !== null || i.access === 'read_only';
  if (base.kind === 'no_trip') {
    const daily: HubNavRow | null = plus.kind === 'no_trip' && plus.dailyShoppingTotal > 0
      ? {
        key: 'daily', label: t('proplus.lists.shopping.title'), value: t('proplus.hub.shoppingDaily', { count: plus.dailyShoppingUnchecked }), sub: null,
        href: { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } },
      }
      : null;
    return { kind: 'noTrip', accessNotice, blocked, saveUnknown, daily };
  }

  const ready = plus.kind === 'ready' ? plus : null;
  const sections: (HubSection | null)[] = [
    headOf(i, base),
    base.trip.recordable ? null : { kind: 'readOnly', text: t('itemDetail.readOnlyNote') },
    ready ? todayOf(i, base, ready) : null,
    ready ? packingOf(i, base, ready) : null,
    moneyOf(i, base),
    plus.kind === 'upsell' && !i.introHidden ? { kind: 'intro', text: t('proplus.hub.upsell'), href: '/proplus/plans' } : null,
    rowsOf(i, base),
  ];
  return { kind: 'trip', tripId: base.trip.id, accessNotice, blocked, saveUnknown, sections: sections.filter((x): x is HubSection => x !== null) };
}
