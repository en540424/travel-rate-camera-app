/**
 * PP-09 AI の相談の画面（設計書 design/pp09-consult-screen-design-2026-12.md §2・§3-1〜3-6・§3-8）。純粋関数。
 * 画面に何を出すか・押せるか・どこへ行くかは全部ここで決め、部品は返った物を描くだけ。状態と通信は `use-assistant`。
 * 読み込み中・読めない値を 0 件・「無い」にしない。問い・答え・送る内容は受け取って返すだけで、残さない。
 */
import { categoryLabelKey } from '@/config/categories';
import type { AppLanguage, MessageKey, TypedTranslator } from '@/i18n';

import { formatHomeAmount, type RateLabels } from '../../utils/format';
import { formatTripPeriod } from '../../utils/trip-period-core';
import { AI_BLOCK_KEYS, askFactKey, ASK_PROMPT_KEY, ASK_TOO_LONG_KEY, HANDOFF_KEYS, matchPlaces, matchRule, withoutMatchedEvents, type AiBlock, type AskFact, type LocalAnswer } from './ask-route-core';
import { draftsFromPlaceMatches, type AssistDraftCheck, type AssistProblemCode } from './assist-answer-core';
import type { AssistKeptReason, AssistUndone } from './assist-apply-core';
import { buildAssistContext, type AssistDropped, type AssistPreview, type AssistPreviewField } from './assist-context-core';
import type { AssistApplied, AssistDraft, AssistRef, AssistRequestBody, AssistSection, AssistUse, EventTimes as DraftTimes } from './assist-contract-core';
import { ASSIST_WRITE_BLOCK_KEYS, type AssistFlowNotice, type AssistQuota, type AssistStage, type AssistWriteBlock } from './assist-flow-core';
import { ASSIST_CHARGE_KEYS, ASSIST_CONTEXT_KEYS, ASSIST_NOTICE_KEYS, type AssistJudgement, type AssistNotice } from './assist-read-core';
import { type AssistRecordKind, type AssistRecordOutcome, type AssistRecordStatus } from './assist-records-core';
import type { ProPlusAccess } from './proplus-access-core';
import type { OpenedTripGate } from './opened-trip-core';
import { isLive, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';
import { reminderFireView } from './reminders-screen-core';
import { formatDayLabel, scheduleHref, tripTimeZone, type ScheduleHref } from './schedule-nav-core';
import {
  buildSearchView, factText, groupHeadingCountKey, SEARCH_GROUP_HEADINGS, scopeText, type SearchTarget, type TripNamesInput,
} from './search-screen-core';
import { EVENT_KIND_KEYS, type EventKind, type EventTimes, type TripEvent } from './trip-events-core';
import type { HubCategories } from '../../hooks/use-trip-hub-shared';
import { nextLocalDate, tripDate, type HubRate, type TripHubBase, type TripHubPlus } from './trip-hub-core';
import { hubRateLines } from './trip-hub-screen-core';

// ─── 画面の門 ────────────────────────────────────────────────────────────────

export type AssistScreenGate =
  | { kind: 'redirect' }
  | { kind: 'loading' }
  | { kind: 'blocked'; reason: string }
  | { kind: 'open' };

/** 読み込みは権利より先に見る（読み込み中は、失効した利用者と同じに見える） */
export function assistScreenGate(i: {
  gateOpen: boolean; access: ProPlusAccess; loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean;
}): AssistScreenGate {
  if (!i.gateOpen || i.access === 'hidden') return { kind: 'redirect' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  return i.access === 'full' ? { kind: 'open' } : { kind: 'redirect' };
}

export type AssistOpenedKind = 'loading' | 'notFound' | 'noTrip' | 'ready';

/** 開く旅行の状態。読み込み中を「見つからない」「旅行が無い」にしない */
export function assistOpenedKind(i: { invalid: boolean; openedGate: OpenedTripGate; tripId: number | null }): AssistOpenedKind {
  if (i.invalid || i.openedGate === 'missing') return 'notFound';
  if (i.openedGate === 'loading') return 'loading';
  return i.tripId === null ? 'noTrip' : 'ready';
}

// ─── hook に渡す旅行の行 ────────────────────────────────────────────────────

export type AssistTripInput = { startDate: string | null; endDate: string | null; tz: string; currency: string; regions: readonly string[] };

/**
 * 読めていない・別の旅行の値の間は null。現地の通貨が分からなければ ''（推測しない）。
 * `deviceTz` は呼ぶ側が `useMemo` の中で読んで渡す
 */
export function assistTripOf(
  base: TripHubBase, tripId: number | null, events: readonly TripEvent[], nowMs: number, deviceTz: string,
  /** 旅行に入れた「行く国・地域」の名前（送る内容の確認にも、この文字のまま出る） */
  regions: readonly string[] = [],
): AssistTripInput | null {
  if (base.kind !== 'trip' || base.trip.id !== tripId) return null;
  const { rate, records } = base;
  const currency = rate.state === 'ready' ? rate.value.local
    : rate.reason === 'domestic' && records.state === 'ready' ? records.value.currency : '';
  return {
    startDate: base.trip.startDate, endDate: base.trip.endDate, tz: tripTimeZone({ events, tripId, nowMs, deviceTz }), currency, regions,
  };
}

// ─── 行き先 ──────────────────────────────────────────────────────────────────

export type AssistHref =
  | ScheduleHref
  | Extract<SearchTarget, { kind: 'route' }>
  | { pathname: '/proplus/lists-edit' | '/proplus/place-edit'; params: { id: string } }
  | { pathname: '/proplus/reminders' | '/proplus/import' | '/proplus/notes' | '/proplus/schedule'; params: { tripId: string } }
  | { pathname: '/proplus/lists'; params: { tripId: string; kind: 'packing'; scope: 'trip' } };

export type AssistLine =
  | { kind: 'text'; key: string; text: string; muted?: boolean }
  | { kind: 'row'; key: string; title: string; sub: string; href: AssistHref | null }
  | { kind: 'heading'; key: string; text: string };

export type AssistViewContext = {
  data: ProPlusStateV2;
  tripId: number;
  activeTripId: number | null;
  t: TypedTranslator;
  language: AppLanguage;
  deviceTz: string;
  nowMs: number;
  /** 予定の時刻の文。表示の書式は画面が渡す */
  timeOf: (e: EventTimes) => string;
  rateLabels: RateLabels;
  names: TripNamesInput;
  /** ハブの今の旅行の名前と「今日」 */
  tripName: string | null;
  today: string | null;
  /** ハブの今のレートと分類別の合計（答えを作った後に届く分もある） */
  hubRate: HubRate | null;
  categories: HubCategories;
  /** 分類の案の、記録の id → メモの 1 行目 */
  recordLines?: ReadonlyMap<number, string>;
};

const join = (parts: (string | null)[], t: TypedTranslator): string =>
  parts.filter((x): x is string => Boolean(x)).reduce((a, b) => (a === '' ? b : t('proplus.ui.listJoin', { a, b })), '');

const liveEvent = (data: ProPlusStateV2, id: string): TripEvent | undefined => data.events.find((e) => e.id === id && isLive(e));
const livePlace = (data: ProPlusStateV2, id: string) => data.places.find((p) => p.id === id && p.deletedAt === null);
const liveItem = (data: ProPlusStateV2, id: string) => data.listItems.find((x) => x.id === id && isLive(x));

const eventWhen = (c: AssistViewContext, e: TripEvent): string => factText(
  { kind: 'event_time', startsLocal: e.startsLocal, endsLocal: e.endsLocal, allDay: e.allDay, tz: e.tz, endsTz: e.endsTz },
  c.t, { deviceTz: c.deviceTz, timeOf: c.timeOf },
) ?? '';

const eventRow = (c: AssistViewContext, e: TripEvent, key: string, extra: string | null = null): AssistLine => ({
  kind: 'row', key, title: e.title ?? '', sub: join([extra, eventWhen(c, e)], c.t), href: scheduleHref(e, e.tripId, c.activeTripId),
});

const itemRow = (c: AssistViewContext, id: string, key: string, extra: string | null = null): AssistLine[] => {
  const x = liveItem(c.data, id);
  if (!x) return [];
  // 所属は前に置く（行は 2 行で切れる）
  const sub = join([extra, c.t(x.checked ? 'proplus.lists.row.checked' : 'proplus.lists.row.unchecked')], c.t);
  return [{ kind: 'row', key, title: x.title, sub, href: { pathname: '/proplus/lists-edit', params: { id } } }];
};

const tripNameOf = (c: AssistViewContext, tripId: number | null): string | null => {
  if (tripId === null) return null;
  if (tripId === c.tripId) return c.tripName;
  return c.names.status === 'ready' ? c.names.trips.find((x) => x.id === tripId)?.name ?? null : null;
};

/** 別の旅行の物が混じる答えで、行に付ける所属。名前を読めなくても、黙って今の旅行の物に見せない */
const tripLabel = (c: AssistViewContext, tripId: number | null): string => {
  if (tripId === null) return c.t('proplus.lists.scope.daily');
  return tripNameOf(c, tripId) ?? c.t(tripId === c.tripId ? 'proplus.assist.local.scope.trip' : 'proplus.assist.local.otherTrip');
};

const OVERLAP_PAIRS_MAX = 20;

// ─── 端末の答え ──────────────────────────────────────────────────────────────

const dayLabel = (c: AssistViewContext, date: string): string => (date === c.today ? c.t('date.today') : formatDayLabel(date, c.t));

function overlapLines(c: AssistViewContext, pairs: readonly { ids: [string, string] }[], keyBase: string): AssistLine[] {
  const live = pairs.flatMap((p) => {
    const [a, b] = p.ids.map((id) => liveEvent(c.data, id));
    return a && b ? [{ a, b }] : [];
  });
  const out: AssistLine[] = live.slice(0, OVERLAP_PAIRS_MAX).flatMap(({ a, b }, n): AssistLine[] => [
    { kind: 'text', key: `${keyBase}:${n}`, text: c.t('proplus.assist.local.overlap', { a: a.title ?? '', b: b.title ?? '' }) },
    eventRow(c, a, `${keyBase}:${n}:a`), eventRow(c, b, `${keyBase}:${n}:b`),
  ]);
  const rest = live.length - OVERLAP_PAIRS_MAX;
  if (rest > 0) out.push({ kind: 'text', key: `${keyBase}:more`, text: c.t('proplus.assist.local.moreOverlaps', { count: rest }), muted: true });
  return out;
}

/** 1 つの事実を行に。消えた項目は出さない */
export function factLines(c: AssistViewContext, fact: AskFact, rule: LocalAnswer['rule'], key: string, mixed = false): AssistLine[] {
  const { t } = c;
  const state = askFactKey(fact);
  if (state !== null) {
    return [{ kind: 'text', key, text: t(state) }];
  }
  switch (fact.kind) {
    case 'event': {
      const e = liveEvent(c.data, fact.id);
      return e ? [eventRow(c, e, key, mixed ? tripLabel(c, fact.tripId) : null)] : [];
    }
    case 'item': return itemRow(c, fact.id, key, mixed ? tripLabel(c, fact.tripId) : null);
    case 'reminder_unscheduled': return [{ kind: 'text', key, text: t('proplus.hub.remindersUnscheduled', { count: fact.count }) }];
    case 'reminder': {
      const r = c.data.reminders.find((x) => x.id === fact.id);
      const fire = r ? reminderFireView(c.data, r) : null;
      if (!r || !fire) return [];
      return [{ kind: 'row', key, title: r.title, sub: join([fire.date, fire.time, fire.zone], t), href: { pathname: '/proplus/reminders', params: { tripId: String(c.tripId) } } }];
    }
    case 'budget': return [
      { kind: 'text', key, text: t('history.summary.remainingBudget'), muted: true },
      { kind: 'text', key: `${key}:v`, text: t('proplus.hub.budgetValue', { remaining: formatHomeAmount(fact.remaining, fact.currency), budget: formatHomeAmount(fact.budget, fact.currency) }) },
      { kind: 'text', key: `${key}:p`, text: join([t('converter.status.purchased'), formatHomeAmount(fact.purchased, fact.currency)], t), muted: true },
    ];
    case 'count': return [{
      kind: 'text', key,
      text: fact.of === 'shopping_trip' ? t('proplus.hub.shoppingTrip', { count: fact.value })
        : fact.of === 'shopping_daily' ? t('proplus.hub.shoppingDaily', { count: fact.value })
          : t('proplus.assist.local.packingLeft', { count: fact.value }),
    }];
    case 'rate':
      // 文と古さの決めは旅のしおりと同じ
      return c.hubRate === null ? [{ kind: 'text', key, text: t('proplus.ask.unreadable') }] : hubRateLines(c.hubRate, t, c.rateLabels).map((text, n) => ({ kind: 'text', key: `${key}:${n}`, text, muted: n > 0 }));
    case 'day': {
      const { digest, gaps } = fact;
      const ids = [...digest.continuing, ...digest.events];
      const out: AssistLine[] = [{ kind: 'heading', key: `${key}:h`, text: dayLabel(c, digest.date) }];
      if (ids.length === 0) return [...out, { kind: 'text', key, text: t('proplus.assist.local.noEvents') }];
      if (rule === 'gaps') {
        for (const [n, gap] of digest.gaps.entries()) {
          const a = liveEvent(c.data, gap.afterId);
          const b = liveEvent(c.data, gap.beforeId);
          if (a && b) out.push({ kind: 'text', key: `${key}:g${n}`, text: t('proplus.assist.local.gap', { a: a.title ?? '', b: b.title ?? '', minutes: gap.minutes }) });
        }
        if (gaps !== 'some') out.push({ kind: 'text', key: `${key}:g`, text: t(gaps === 'full' ? 'proplus.assist.local.noGaps' : 'proplus.assist.local.gapsUnknown') });
        if (digest.gaps.some((g) => g.endAssumed)) out.push({ kind: 'text', key: `${key}:ga`, text: t('proplus.assist.local.gapAssumed'), muted: true });
      }
      if (rule === 'overlaps' && digest.overlaps.length === 0) out.push({ kind: 'text', key: `${key}:o`, text: t('proplus.assist.local.noOverlaps') });
      out.push(...overlapLines(c, digest.overlaps, `${key}:o`));
      for (const id of ids) {
        const e = liveEvent(c.data, id);
        if (e) out.push(eventRow(c, e, `${key}:e:${id}`));
      }
      return out;
    }
    case 'overlaps':
      return fact.pairs.length === 0 ? [{ kind: 'text', key, text: t('proplus.assist.local.noOverlaps') }] : overlapLines(c, fact.pairs, key);
    case 'totals': {
      const money = (v: number) => formatHomeAmount(v, fact.currency);
      const out: AssistLine[] = [
        { kind: 'text', key, text: join([t('converter.status.purchased'), money(fact.purchased)], t) },
        { kind: 'text', key: `${key}:c`, text: join([t('converter.status.candidate'), money(fact.candidate)], t) },
      ];
      let part = fact.byCategory;
      // 待ち切れずに答えた後で届いた分を使う
      if (part.state === 'loading' && c.categories.state === 'ready' && c.categories.value.tripId === fact.tripId) {
        part = { state: 'ready', rows: c.categories.value.rows };
      } else if (part.state === 'loading' && c.categories.state === 'failed') part = { state: 'failed' };
      if (part.state === 'ready') {
        for (const row of part.rows) out.push({ kind: 'text', key: `${key}:${row.id}`, text: join([t(categoryLabelKey(row.id)), money(row.total)], t), muted: true });
      } else if (part.state === 'loading' || part.state === 'failed') {
        out.push({ kind: 'text', key: `${key}:s`, text: t(part.state === 'loading' ? 'proplus.ui.loading' : 'proplus.ask.unreadable'), muted: true });
      }
      return out;
    }
    default: return [];
  }
}

export type AssistLocalView = { heading: string; tripName: string | null; scope: string | null; lines: AssistLine[] };

/** 聞かれた日。予定が無くて日の事実が 1 つも無い時も、範囲に出せるようにする */
function askedDates(c: AssistViewContext, question: string, answer: LocalAnswer): { dates: string[]; empty: boolean } {
  const days = answer.facts.flatMap((f) => (f.kind === 'day' ? [f.digest.date] : []));
  if (days.length > 0) return { dates: days, empty: false };
  const none = { dates: [], empty: false };
  if (c.today === null || answer.facts.length === 0 || answer.facts.some((f) => f.kind !== 'not_registered')) return none;
  const match = matchRule(question, c.language);
  if (match === null) return none;
  const byDay = match.rule === 'day_events' || match.rule === 'gaps' || (match.rule === 'overlaps' && (match.today || match.tomorrow));
  if (!byDay) return none;
  const next = match.tomorrow ? nextLocalDate(c.today) : null;
  return { dates: [...(match.today || !match.tomorrow ? [c.today] : []), ...(next === null ? [] : [next])], empty: true };
}

/** 答えに出る物の旅行（検索の当たりを含む） */
function hitTrips(answer: LocalAnswer): Map<string, number | null> {
  const found = new Map<string, number | null>();
  if (answer.rule !== null || answer.hits === null) return found;
  for (const [kind, group] of Object.entries(answer.hits.data)) {
    for (const x of group.items as readonly { id: string; tripId: number | null }[]) found.set(`${kind}:${x.id}`, x.tripId);
  }
  if (answer.hits.history.status === 'ready') for (const h of answer.hits.history.rows) found.set(`history:${h.id}`, h.trip_id);
  return found;
}

/** 端末の答えの箱。`historyUnread`＝押した時の文の記録のメモを読めていなかった */
export function localView(c: AssistViewContext, question: string, answer: LocalAnswer, historyUnread: boolean): AssistLocalView {
  const { t } = c;
  const searching = answer.rule === null;
  const trips = hitTrips(answer);
  const other = (id: number | null) => id !== null && id !== c.tripId;
  const mixed = answer.facts.some((f) => other(f.tripId)) || [...trips.values()].some(other);
  const asked = askedDates(c, question, answer);
  // 旅行に属さない物。旅行の行が読めない時の「読めていない」などは数えない
  const isDaily = (f: AskFact & { tripId: number | null }) => f.tripId === null && (f.kind === 'item' || (f.kind === 'count' && f.of === 'shopping_daily'));
  const daily = !searching && answer.facts.length > 0 && answer.facts.every(isDaily);
  const withDaily = !searching && !daily && answer.facts.some(isDaily);
  const lines: AssistLine[] = [];
  if (asked.empty) lines.push({ kind: 'text', key: 'none', text: t('proplus.assist.local.noEvents') });
  else {
    // 規則の無い答えの「読めていない」は、下の 1 行で言う
    answer.facts.forEach((fact, n) => {
      if (!(searching && fact.kind === 'unreadable')) lines.push(...factLines(c, fact, answer.rule, `f${n}`, mixed || withDaily));
    });
  }
  const hits = answer.hits;
  if (searching && hits !== null) lines.push(...hitLines(c, question, hits.history, mixed ? trips : null));
  // 記録のメモを使うのは、規則の無い答えだけ
  if (searching && (historyUnread || hits?.history.status === 'loading' || hits?.history.status === 'failed')) {
    lines.push({ kind: 'text', key: 'history', text: t('proplus.assist.local.historyUnread'), muted: true });
  }
  const scope = searching || mixed ? t('proplus.assist.local.scope.allTrips')
    : daily ? t('proplus.lists.scope.daily')
      : withDaily ? join([t('proplus.assist.local.scope.trip'), t('proplus.lists.scope.daily')], t)
        : asked.dates.length > 0 ? t('proplus.assist.local.scope.day', { date: join(asked.dates.map((d) => dayLabel(c, d)), t) })
        : t('proplus.assist.local.scope.trip');
  return { heading: t('proplus.assist.local.heading'), tripName: daily || searching || mixed ? null : tripNameOf(c, answer.tripId), scope, lines };
}

/** 検索に当たった行。まとめ方・抜粋・行き先は横断検索と同じ */
function hitLines(
  c: AssistViewContext, question: string, history: Parameters<typeof buildSearchView>[0]['history'], trips: ReadonlyMap<string, number | null> | null,
): AssistLine[] {
  const view = buildSearchView({ state: c.data, term: question, names: c.names, history, language: c.language, nowMs: c.nowMs });
  if (view.kind !== 'results') return [];
  return view.groups.flatMap((g): AssistLine[] => [
    { kind: 'heading', key: `h:${g.kind}`, text: c.t(groupHeadingCountKey(g), { label: c.t(SEARCH_GROUP_HEADINGS[g.kind]), count: g.count }) },
    ...g.rows.map((row): AssistLine => ({
      kind: 'row', key: row.key, title: row.title,
      sub: join([
        factText(row.fact, c.t, { deviceTz: c.deviceTz, timeOf: c.timeOf }),
        row.scope.kind === 'none' && trips !== null && typeof trips.get(row.key) === 'number' ? tripLabel(c, trips.get(row.key) as number) : scopeText(row.scope, c.t),
        row.excerpt,
      ], c.t),
      href: row.target.kind === 'route' ? row.target : null,
    })),
    ...(g.more.kind === 'none' ? [] : [{
      kind: 'text' as const, key: `m:${g.kind}`, muted: true,
      text: g.more.kind === 'count' ? c.t('proplus.search.more', { count: g.more.count }) : c.t('proplus.search.more.unknown'),
    }]),
  ]);
}

// ─── 最初の画面 ──────────────────────────────────────────────────────────────

export type AssistStartHead = { name: string; period: string; badge: string | null } | null;

export function startHead(base: TripHubBase, tripId: number, t: TypedTranslator): AssistStartHead {
  if (base.kind !== 'trip' || base.trip.id !== tripId) return null;
  const { trip } = base;
  return {
    name: trip.name,
    period: formatTripPeriod(trip.startDate, trip.endDate, t) ?? '',
    badge: trip.ended ? t('trip.badge.ended') : trip.inUse ? t('trip.badge.inUse') : null,
  };
}

/** 最初の画面の用途の行 */
export const ASSIST_START_USES = ['packing_missing', 'packing_destination', 'schedule_improve', 'note_tidy', 'place_link', 'record_category'] as const;
export type AssistStartUse = (typeof ASSIST_START_USES)[number];

export type AssistUseRow = { use: AssistStartUse; label: string; sub: string | null; disabled: boolean };

/** 記録の読み取りの状態（`use-assist-records`） */
/** `count`＝分類の候補を頼める記録の件数（`ready` の時だけ使う。記録の一覧が変わった時にだけ数える） */
export type AssistStartRecords = { status: 'loading' | 'failed' | 'ready'; count: number; readOnly: boolean };

/**
 * 件数は端末の値が読めている時だけ（読めていない・保存の結果が不明の間は出さない）。
 * 記録の分類の行は、頼める記録が 0 件と分かった時だけ出さない。読み込み中・読めない・閲覧のみは、理由を出して押せない
 */
export function startUseRows(plus: TripHubPlus, data: ProPlusStateV2, tripId: number, t: TypedTranslator, records: AssistStartRecords): AssistUseRow[] {
  const s = plus.kind === 'ready' && plus.notice === null ? plus.sections : null;
  const targets = records.status === 'ready' ? records.count : null;
  const subOf = (use: AssistStartUse): string | null => {
    if (use === 'record_category') {
      if (records.status !== 'ready') return t(records.status === 'loading' ? 'proplus.ui.loading' : 'proplus.ask.unreadable');
      return records.readOnly ? t('proplus.assist.records.tripReadOnly') : t('proplus.assist.start.uncategorized', { count: targets as number });
    }
    if (use === 'packing_destination') return t('proplus.assist.start.destinationSub');
    if (use === 'note_tidy') return t('proplus.assist.start.noteSub');
    if (s === null) return null;
    switch (use) {
      case 'packing_missing': return join([t('proplus.assist.start.items', { count: s.packing.total }), t('proplus.assist.start.events', { count: s.events })], t);
      case 'schedule_improve': {
        const overlaps = s.overlaps.filter((o) => o.spanning !== 'one').length;
        return overlaps > 0 ? t('proplus.assist.start.overlaps', { count: overlaps }) : t('proplus.assist.start.events', { count: s.events });
      }
      case 'place_link': return t('proplus.assist.start.noPlace', { count: data.events.filter((e) => e.tripId === tripId && isLive(e) && e.placeId === null).length });
    }
  };
  return ASSIST_START_USES.filter((use) => use !== 'record_category' || targets !== 0).map((use) => ({
    use, label: t(ASSIST_USE_KEYS[use]), sub: subOf(use),
    disabled: use === 'record_category' && (records.status !== 'ready' || records.readOnly),
  }));
}

// ─── 記録の分類の結果 ────────────────────────────────────────────────────────

const RECORD_RESULT_KEYS: Record<AssistRecordKind, Partial<Record<AssistRecordStatus, MessageKey>>> = {
  add: {
    done: 'proplus.assist.records.saved',
    already: 'proplus.assist.records.skippedAlready',
    gone: 'proplus.assist.records.skippedGone',
    failed: 'proplus.assist.records.skippedFailed',
    blocked: 'proplus.assist.records.skippedBlocked',
    unknown: 'proplus.assist.records.unknown',
  },
  undo: {
    done: 'proplus.assist.undo.done',
    changed: 'proplus.assist.records.keptChanged',
    gone: 'proplus.assist.records.keptGone',
    failed: 'proplus.assist.records.keptFailed',
    blocked: 'proplus.assist.records.keptFailed',
    unknown: 'proplus.assist.records.undoUnknown',
  },
};

/** 付けた・戻した件数と、そうしなかった件数を理由ごとに */
export function recordResultLines(result: { kind: AssistRecordKind; outcomes: readonly AssistRecordOutcome[] }, t: TypedTranslator): string[] {
  return (Object.entries(RECORD_RESULT_KEYS[result.kind]) as [AssistRecordStatus, MessageKey][]).flatMap(([status, key]) => {
    // 確かめられないままの物（`unsure`）は、`unknown` と同じ 1 行に足す
    const count = result.outcomes.filter((o) => o.status === status || (status === 'unknown' && o.status === 'unsure')).length;
    return count > 0 ? [t(key, { count })] : [];
  });
}

/** 整えるメモの候補：この旅行の、本文のあるメモ */
export function noteChoices(data: ProPlusStateV2, tripId: number): { id: string; title: string }[] {
  return data.notes
    .filter((n) => n.tripId === tripId && isLive(n) && n.body.trim() !== '')
    .sort((a, b) => a.sortKey - b.sortKey)
    .map((n) => ({ id: n.id, title: n.title.trim() || n.body.trim().split('\n')[0] }));
}

// ─── 各画面の「AI で提案」からの経路（単位 D） ─────────────────────────────

/** 経路の `use` で受ける用途（各画面のボタンの 4 つだけ）。ほかの語は、黙って最初の画面 */
export const ASSIST_ROUTE_USES = ['packing_missing', 'schedule_improve', 'note_tidy', 'place_link'] as const satisfies readonly AssistUse[];
export type AssistRouteUse = (typeof ASSIST_ROUTE_USES)[number];
/** `key`＝同じ経路の引数で 2 回始めないための印 */
export type AssistRouteEntry = { key: string; use: AssistRouteUse; noteId: string | null };

export function parseAssistRouteEntry(tripId: number, rawUse: unknown, rawNoteId: unknown): AssistRouteEntry | null {
  const use = ASSIST_ROUTE_USES.find((u) => u === rawUse);
  if (use === undefined) return null;
  const noteId = use === 'note_tidy' && typeof rawNoteId === 'string' ? rawNoteId : null;
  return { key: JSON.stringify([tripId, use, noteId]), use, noteId };
}

/**
 * 経路の用途を始める時の中身。null＝始めない（この旅行の、本文のある生きたメモでない）。
 * 送る物が無い用途は、最初の画面の行と同じく始めて、hook の知らせを出す
 */
export function routeStartOptions(entry: AssistRouteEntry, data: ProPlusStateV2, tripId: number): { note?: { id: string }; quiet: true } | null {
  if (entry.use !== 'note_tidy') return { quiet: true };
  const note = noteChoices(data, tripId).find((n) => n.id === entry.noteId);
  return note ? { note: { id: note.id }, quiet: true } : null;
}

/**
 * 各画面の「AI で提案」を出してよいか（開いた先が「送る内容がありません」にならないか）。材料の決まりは、送る内容の組み立て（`buildAssistContext`）そのもので見る。
 * 言語・時刻・通貨・時刻帯は材料の有無を変えない（地域は、相談の画面も空で送る）。字が多すぎる物は出して、開いた先で理由を言う。
 * 場所を結ぶ用途は `use-assistant` の `start` と同じ順：名前の一致の案が在れば出す。無ければ、一致した予定を外した残りで見る
 */
export function assistEntryHasMaterial(i: {
  use: AssistRouteUse; data: ProPlusStateV2; tripId: number;
  /** 旅行の日付。画面が持っていなければ null（持ち物の提案だけが見る） */
  tripDates: { startDate: string | null; endDate: string | null } | null;
  noteId?: string;
  /** 直しかけの本文（在れば、保存済みの代わりにこれで見る） */
  noteBody?: string;
}): boolean {
  const { use, tripId, noteId, noteBody } = i;
  if (use === 'place_link' && draftsFromPlaceMatches(matchPlaces(i.data.events, i.data.places, tripId), i.data).length > 0) return true;
  const edited = noteBody === undefined ? i.data : { ...i.data, notes: i.data.notes.map((n) => (n.id === noteId ? { ...n, body: noteBody } : n)) };
  const state = use === 'place_link' ? withoutMatchedEvents(edited, tripId) : edited;
  const built = buildAssistContext({
    use, state, tripId, lang: 'en', question: '', now: new Date(0), records: [], note: noteId === undefined ? null : { id: noteId },
    // 日付は、相談の画面が旅行の行を読む時と同じ検査（`tripDate`）を通す
    trip: { startDate: tripDate(i.tripDates?.startDate), endDate: tripDate(i.tripDates?.endDate), tz: '', currency: '', regions: [] },
  });
  return built.ok || built.reason !== 'nothing_to_send';
}

/** 送る内容を組むのに、旅行の値がそろったか（国内の旅行の通貨は、記録を読み終えるまで分からない） */
export const assistTripSettled = (base: TripHubBase): boolean =>
  base.kind === 'trip' && !(base.rate.state !== 'ready' && base.rate.reason === 'domestic' && base.records.state === 'loading');

export function remainingText(quota: { remaining: number | null }, t: TypedTranslator): string | null {
  return quota.remaining === null ? null : t('proplus.assist.remaining', { count: quota.remaining });
}

// ─── 知らせ ──────────────────────────────────────────────────────────────────

export function noticeText(notice: AssistFlowNotice, t: TypedTranslator): string {
  switch (notice.kind) {
    case 'prompt': return t(ASK_PROMPT_KEY);
    case 'too_long': return t(ASK_TOO_LONG_KEY, { max: notice.max });
    case 'context': return t(ASSIST_CONTEXT_KEYS[notice.reason]);
    case 'block': return t(AI_BLOCK_KEYS[notice.block]);
    case 'discarded': return t(ASSIST_CHARGE_KEYS[notice.quota]);
  }
}

/** 照会に失敗しただけの「停止中」では止めない（確認の画面に理由と「もう一度」がある） */
export const offerBlock = (block: AiBlock | null, quotaFailure: AssistJudgement | null): AiBlock | null =>
  (quotaFailure !== null && block === 'unavailable' ? null : block);

/** `consent` は理由でなく、押すと同意へ進む */
export const blockText = (block: AiBlock | null, t: TypedTranslator): string | null =>
  (block === null || block === 'consent' ? null : t(AI_BLOCK_KEYS[block]));
export const blocksAsk = (block: AiBlock | null): boolean => block !== null && block !== 'consent';

export function handoffRow(handoff: keyof typeof HANDOFF_KEYS | null, tripId: number, t: TypedTranslator): AssistLine | null {
  return handoff === null ? null : { kind: 'row', key: 'handoff', title: t(HANDOFF_KEYS[handoff]), sub: '', href: { pathname: '/proplus/import', params: { tripId: String(tripId) } } };
}

// ─── 送る内容の確認 ──────────────────────────────────────────────────────────

export const ASSIST_USE_KEYS: Record<AssistUse, MessageKey> = {
  packing_missing: 'proplus.assist.use.packing_missing',
  packing_destination: 'proplus.assist.use.packing_destination',
  schedule_improve: 'proplus.assist.use.schedule_improve',
  note_tidy: 'proplus.assist.use.note_tidy',
  place_link: 'proplus.assist.use.place_link',
  record_category: 'proplus.assist.use.record_category',
  trip_question: 'proplus.assist.use.trip_question',
};

const SECTION_KEYS: Record<'request' | AssistSection, MessageKey> = {
  request: 'proplus.assist.section.request',
  question: 'proplus.assist.section.question',
  trip: 'proplus.assist.section.trip',
  events: 'proplus.assist.section.events',
  items: 'proplus.assist.section.items',
  places: 'proplus.assist.section.places',
  note: 'proplus.assist.section.note',
  records: 'proplus.assist.section.records',
};

type RowKeys<K extends 'events' | 'items' | 'places' | 'records'> = keyof AssistRequestBody[K][number];
type BodyField =
  | 'use' | 'lang' | 'question' | keyof AssistRequestBody['trip'] | keyof AssistRequestBody['note']
  | Exclude<RowKeys<'events'> | RowKeys<'items'> | RowKeys<'places'> | RowKeys<'records'>, 'n'>;

/** 本文の欄を足すと、ここで tsc が落ちる */
const FIELD_KEYS: Record<BodyField, MessageKey> = {
  use: 'proplus.assist.field.use',
  lang: 'proplus.assist.field.lang',
  question: 'proplus.assist.field.question',
  start: 'proplus.assist.field.start',
  end: 'proplus.assist.field.end',
  today: 'proplus.assist.field.today',
  tz: 'proplus.assist.field.tz',
  currency: 'proplus.assist.field.currency',
  regions: 'proplus.assist.field.regions',
  title: 'proplus.assist.field.title',
  kind: 'proplus.assist.field.kind',
  all_day: 'proplus.assist.field.all_day',
  place: 'proplus.assist.field.place',
  list: 'proplus.assist.field.list',
  category: 'proplus.assist.field.category',
  checked: 'proplus.assist.field.checked',
  name: 'proplus.assist.field.name',
  body: 'proplus.assist.field.body',
  memo: 'proplus.assist.field.memo',
};

const categoryKey = (v: string): MessageKey => `proplus.lists.category.${v}` as MessageKey;

/** 決まった値だけを訳す。自由な文字は 1 文字も変えない */
function previewValue(f: AssistPreviewField, t: TypedTranslator): string {
  if (typeof f.value === 'boolean') return t(f.value ? 'proplus.assist.value.yes' : 'proplus.assist.value.no');
  if (f.value === '') return t('proplus.assist.value.empty');
  switch (f.field) {
    case 'use': return t(ASSIST_USE_KEYS[f.value as AssistUse]);
    case 'lang': return t(`language.name.${f.value}` as MessageKey);
    case 'kind': return t(EVENT_KIND_KEYS[f.value as EventKind]);
    case 'list': return t(f.value === 'packing' ? 'proplus.lists.packing.title' : 'proplus.lists.shopping.title');
    case 'category': return t(categoryKey(f.value));
    default: return f.value;
  }
}

export type AssistPreviewView = {
  sections: { key: string; title: string; rows: { key: string; fields: { key: string; label: string; value: string }[] }[] }[];
  dropped: string[];
  notSent: string;
};

export function previewView(plan: { use: AssistUse; preview: AssistPreview; dropped: AssistDropped }, t: TypedTranslator): AssistPreviewView {
  return {
    sections: plan.preview.map((s) => ({
      key: s.section,
      title: t(SECTION_KEYS[s.section]),
      rows: s.rows.map((row, n) => ({
        key: `${s.section}:${n}`,
        fields: row.map((f) => ({
          key: f.field,
          label: FIELD_KEYS[f.field as BodyField] ? t(FIELD_KEYS[f.field as BodyField]) : f.field,
          value: previewValue(f, t),
        })),
      })),
    })),
    dropped: plan.dropped.map((d) => t('proplus.assist.dropped', { section: t(SECTION_KEYS[d.section]), used: d.used, total: d.total })),
    notSent: t(plan.use === 'note_tidy' ? 'proplus.assist.confirm.notSentNote'
      : plan.use === 'record_category' ? 'proplus.assist.confirm.notSentRecords' : 'proplus.assist.confirm.notSent'),
  };
}

export type AssistSendView = {
  /** 使う回数と残り（同意の後だけ） */
  quota: string[] | null;
  failure: string | null;
  reason: string | null;
  waiting: boolean;
  enabled: boolean;
  /** 回数をまだ照会していない（経路から開いた時。開いただけでは通信しない）。押して確かめてもらう */
  check?: true;
};

export function sendView(i: {
  block: AiBlock | null; quota: Pick<AssistQuota, 'units' | 'remaining'>; quotaFailure: AssistJudgement | null; waitingPrevious: boolean; t: TypedTranslator;
  /** 照会していない（「確認中」と言わない）。`reading`＝同意の記録を読んでいる間・`ready`＝同意が在り、押せば確かめられる */
  unasked?: 'reading' | 'ready' | null;
}): AssistSendView {
  const { block, quota, quotaFailure, t } = i;
  const failure = quotaFailure === null ? null : t(ASSIST_NOTICE_KEYS[quotaFailure.notice]);
  const shows = block === null || block === 'quota';
  const unknown = t('proplus.assist.quota.pending');
  return {
    quota: shows && failure === null && !i.unasked ? [
      quota.units === null ? unknown : t('proplus.assist.quota.units', { count: quota.units }),
      quota.remaining === null ? unknown : t('proplus.assist.remaining', { count: quota.remaining }),
    ] : null,
    failure,
    // 照会の失敗は、その理由だけを出す
    reason: failure === null ? blockText(block, t) : null,
    waiting: i.waitingPrevious,
    enabled: !i.waitingPrevious && !blocksAsk(block) && (block === 'consent' || quota.units !== null),
    ...(i.unasked === 'ready' && shows ? { check: true as const } : {}),
  };
}

// ─── 失敗と答え ──────────────────────────────────────────────────────────────

/** `unsaid` の文を出すのは、結果を失ったかもしれない時と、数えていないと確かめられなかった断りだけ */
const UNSAID_SHOWN: readonly AssistNotice[] = ['offline', 'busy', 'temporary', 'unknown', 'out_of_scope', 'need_more'];

export function failureView(j: AssistJudgement, t: TypedTranslator): { text: string; charge: string | null; retry: boolean } {
  return {
    text: t(ASSIST_NOTICE_KEYS[j.notice]),
    charge: j.quota !== 'unsaid' || UNSAID_SHOWN.includes(j.notice) ? t(ASSIST_CHARGE_KEYS[j.quota]) : null,
    retry: j.retry,
  };
}

/** 答えの「もとにした項目」。消えた項目は出さない */
export function linkLines(c: AssistViewContext, links: readonly AssistRef[]): AssistLine[] {
  return links.flatMap((ref, n): AssistLine[] => {
    const key = `l${n}`;
    if (ref.kind === 'event') {
      const e = liveEvent(c.data, ref.id);
      return e ? [eventRow(c, e, key)] : [];
    }
    if (ref.kind === 'listItem') return itemRow(c, ref.id, key);
    if (ref.kind === 'place') {
      const p = livePlace(c.data, ref.id);
      return p ? [{ kind: 'row', key, title: p.name, sub: '', href: { pathname: '/proplus/place-edit', params: { id: p.id } } }] : [];
    }
    return [];
  });
}

// ─── 案を選ぶ・直す・保存する・取り消す ──────────────────────────────────────

/** hook の案の 1 行 */
export type AssistRow = { draft: AssistDraft; savable: boolean; saved: boolean; check: AssistDraftCheck | null; unavailable?: 'already' | 'gone' };

export type AssistDraftEdit =
  | { kind: 'add_item'; title: string; category: string }
  | { kind: 'add_note'; title: string; body: string };

export type AssistDraftView = {
  key: string;
  /** 何をする案か */
  head: string;
  /** 読み上げで、どの案の印かを言うための名前 */
  name: string;
  /** 何が変わるか。自由な文字は切らない */
  lines: string[];
  /** AI の理由など */
  notes: string[];
  errors: string[];
  warnings: string[];
  selectable: boolean;
  selected: boolean;
  /** 保存済みの印の文。null＝まだ */
  done: string | null;
  /** 保存の前の確認で直せる欄 */
  edit: AssistDraftEdit | null;
};

/** 印だけで文の無い物。期間・同じ持ち物・消えた場所は、検査が文を入れている */
const CODE_KEYS: Partial<Record<AssistProblemCode, MessageKey>> = {
  past: 'proplus.assist.warn.past',
  reminder_moves: 'proplus.assist.warn.reminderMoves',
  reminder_past: 'proplus.assist.warn.reminderPast',
  reminder_again: 'proplus.assist.warn.reminderAgain',
  reminder_fixed: 'proplus.assist.warn.reminderFixed',
};

/**
 * `hideSaved`＝保存の結果が不明（入ったとも入っていないとも言わない：「追加済み」を出さない）。
 * 相手が消えた案も行は残す（選ばれたままだと押せなくなるので、理由を見せて外せるようにする）
 */
export function draftViews(c: AssistViewContext, rows: readonly AssistRow[], hideSaved = false): AssistDraftView[] {
  const { t } = c;
  return rows.map(({ draft, savable, saved, check, unavailable }): AssistDraftView => {
    const { change } = draft;
    const notes: string[] = [];
    let head: string;
    let name = '';
    let lines: string[] = [];
    let edit: AssistDraftEdit | null = null;
    switch (change.kind) {
      case 'add_item':
        head = t('proplus.assist.draft.addItem');
        name = change.title;
        lines = [change.title, ...(change.category === null ? [] : [t(categoryKey(change.category))])];
        edit = { kind: 'add_item', title: change.title, category: change.category ?? '' };
        break;
      case 'add_note': {
        head = t('proplus.assist.draft.addNote');
        name = change.title;
        lines = [change.title, change.body];
        edit = { kind: 'add_note', title: change.title, body: change.body };
        notes.push(t('proplus.assist.draft.keepSource'));
        const missing = (draft.missingLinks ?? []).filter((url) => !change.title.includes(url) && !change.body.includes(url));
        if (missing.length > 0) notes.push(t('proplus.assist.draft.missingLinks'), ...missing);
        break;
      }
      case 'move_event': {
        head = t('proplus.assist.draft.moveEvent');
        const e = liveEvent(c.data, change.eventId);
        if (!e) break;
        const at = (x: DraftTimes) => eventWhen(c, { ...e, startsLocal: x.startsLocal, endsLocal: x.endsLocal });
        // 同じ予定への 2 案を、読み上げで区別できる名前にする
        name = join([e.title ?? '', at(change.after)], t);
        // 案を作った後に直された予定は、前の日時を「今」に見せない
        lines = [e.title ?? '', !saved && e.updatedAt !== change.baseUpdatedAt
          ? t('proplus.assist.draft.current', { time: eventWhen(c, e) })
          : t('proplus.assist.draft.change', { before: at(change.before), after: at(change.after) })];
        break;
      }
      case 'link_place': {
        head = t('proplus.assist.draft.linkPlace');
        const e = liveEvent(c.data, change.eventId);
        const p = livePlace(c.data, change.placeId);
        name = join([e?.title ?? null, p?.name ?? null], t);
        lines = e && p ? [t('proplus.assist.draft.change', { before: e.title ?? '', after: p.name })] : e ? [e.title ?? ''] : [];
        break;
      }
      case 'set_category': {
        head = t('proplus.assist.draft.setCategory');
        const memo = c.recordLines?.get(change.historyId) ?? null;
        const label = t(categoryLabelKey(change.after));
        // 同じ分類の案が並ぶので、読み上げの名前にもメモを入れる
        name = join([memo, label], t);
        lines = [memo === null ? label : t('proplus.assist.draft.change', { before: memo, after: label })];
        break;
      }
    }
    if (draft.reason !== '') notes.push(draft.reason);
    const codes = (check?.codes ?? []).flatMap((code) => {
      const key = CODE_KEYS[code];
      return key === undefined ? [] : [t(key)];
    });
    const done = saved && !hideSaved
      ? t(change.kind === 'add_item' || change.kind === 'add_note' ? 'proplus.assist.draft.added' : 'proplus.assist.draft.changed') : null;
    const blocked = unavailable === undefined ? []
      : [t(unavailable === 'gone' ? 'proplus.assist.records.missing' : 'proplus.assist.records.already')];
    return {
      key: draft.key, head, name, lines, notes, errors: [...blocked, ...(check?.errors ?? [])], warnings: [...(check?.warnings ?? []), ...codes],
      selectable: savable && !saved, selected: draft.selected, done, edit,
    };
  });
}

/** 保存のボタンの文。足すだけなら「追加する」 */
export function saveLabelKey(rows: readonly AssistRow[]): MessageKey {
  const chosen = rows.filter((r) => r.draft.selected && r.savable && !r.saved);
  return chosen.every((r) => r.draft.change.kind === 'add_item' || r.draft.change.kind === 'add_note') ? 'proplus.assist.save.add' : 'proplus.assist.save.change';
}

/** 「取り消す」で戻る保存 1 回分の、何を何件入れたか */
export function appliedLines(c: AssistViewContext, applied: AssistApplied): string[] {
  // 今も残っている物だけを数える（一部だけ取り消した後は、戻した分を言わない）
  const created = applied.created.filter((m) => (m.kind === 'listItem' ? c.data.listItems : c.data.notes).some((x) => x.id === m.id && x.deletedAt === null));
  const changed = applied.changed.flatMap((x) => {
    const e = c.data.events.find((v) => v.id === x.eventId && v.deletedAt === null && v.updatedAt === x.updatedAt);
    return e === undefined ? [] : [{ e, before: x.before }];
  });
  const moved = changed.filter(({ e, before }) => e.startsLocal !== before.startsLocal || e.endsLocal !== before.endsLocal).length;
  const counts: [number, MessageKey][] = [
    [created.filter((m) => m.kind === 'listItem').length, 'proplus.assist.saved.items'],
    [created.filter((m) => m.kind === 'note').length, 'proplus.assist.saved.notes'],
    [moved, 'proplus.assist.saved.times'],
    [changed.length - moved, 'proplus.assist.saved.places'],
  ];
  return counts.flatMap(([count, key]) => (count > 0 ? [c.t(key, { count })] : []));
}

/** 保存した物の行き先 */
export function savedDestinations(rows: readonly AssistRow[], tripId: number, t: TypedTranslator): { key: string; title: string; href: AssistHref }[] {
  const kinds = new Set(rows.filter((r) => r.saved).map((r) => r.draft.change.kind));
  const id = String(tripId);
  const out: { key: string; title: string; href: AssistHref }[] = [];
  if (kinds.has('add_item')) out.push({ key: 'packing', title: t('proplus.assist.saved.openPacking'), href: { pathname: '/proplus/lists', params: { tripId: id, kind: 'packing', scope: 'trip' } } });
  if (kinds.has('add_note')) out.push({ key: 'notes', title: t('proplus.assist.saved.openNotes'), href: { pathname: '/proplus/notes', params: { tripId: id } } });
  if (kinds.has('move_event') || kinds.has('link_place')) out.push({ key: 'schedule', title: t('proplus.assist.saved.openSchedule'), href: { pathname: '/proplus/schedule', params: { tripId: id } } });
  return out;
}

const KEPT_KEYS: Record<AssistKeptReason, MessageKey> = {
  edited: 'proplus.assist.undo.keptEdited',
  attached: 'proplus.assist.undo.keptAttached',
  gone: 'proplus.assist.undo.keptGone',
  failed: 'proplus.assist.undo.keptFailed',
};

/** 取り消しの結果。残した物は、名前が分かれば名前と理由 */
export function undoneLines(c: AssistViewContext, result: Pick<AssistUndone, 'undone' | 'kept'>): string[] {
  const rows: readonly { id: string; title: string }[] = [...c.data.listItems, ...c.data.notes, ...c.data.events];
  return [
    c.t('proplus.assist.undo.done', { count: result.undone }),
    ...result.kept.map(({ id, reason }) => join([rows.find((x) => x.id === id)?.title ?? null, c.t(KEPT_KEYS[reason])], c.t)),
  ];
}

/** 押せない理由の 1 行。保存の結果が不明の知らせは、画面の上に出ている */
export const writeBlockText = (block: AssistWriteBlock | null, t: TypedTranslator): string | null =>
  (block === null || block === 'saveUnknown' ? null : t(ASSIST_WRITE_BLOCK_KEYS[block]));

/** 離れる時の確認の文。送っている間・答えがある時・名前の一致で選びがある時で替える */
export function leaveKeys(stage: AssistStage['at']): { title: MessageKey; body: MessageKey; keep: MessageKey; leave: MessageKey } {
  const sending = stage === 'sending';
  const matches = stage === 'matches';
  return {
    title: sending ? 'proplus.assist.leave.sendingTitle' : matches ? 'proplus.assist.leave.draftsTitle' : 'proplus.assist.leave.answerTitle',
    body: sending ? 'proplus.assist.leave.sendingBody' : 'proplus.assist.leave.answerBody',
    keep: 'proplus.assist.leave.keep',
    leave: 'proplus.assist.leave.leave',
  };
}

/** 名前の一致の段で捨てる前の確認の文。保存した後は、「取り消す」が消える事を言う */
export function dropKeys(chosen: boolean, undo: boolean): { title: MessageKey; body: MessageKey; keep: MessageKey; leave: MessageKey } {
  if (!undo) return DROP_DRAFTS_KEYS;
  return chosen ? { ...DROP_DRAFTS_KEYS, body: 'proplus.assist.leave.undoBody' } : { ...DROP_DRAFTS_KEYS, title: 'proplus.assist.leave.undoTitle' };
}

/** 名前の一致で選びがある時に「残りを AI に聞く」を押した（画面は離れないが、選びは外れる） */
export const DROP_DRAFTS_KEYS = {
  title: 'proplus.assist.leave.draftsTitle', body: 'proplus.assist.leave.draftsBody',
  keep: 'proplus.assist.leave.keep', leave: 'proplus.assist.leave.continue',
} as const satisfies Record<string, MessageKey>;
