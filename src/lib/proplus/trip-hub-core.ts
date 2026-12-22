/**
 * PP-01 旅行ハブの値（設計書 design/pp01-pp09-pp10-data-and-logic-design-2026-12.md §4-1〜§4-4・U1。独立検品の第1回の直し〈中-1〜中-5・小2〉を含む）。純粋関数。
 *
 * - 全プランの部分 `buildTripHubBase` と Pro+ の部分 `buildTripHubPlus`・ある日の要約 `buildDayDigest`・行き先の表 `hubDestinations`
 * - 読むだけ。時計・時刻帯・終了した旅行の集合は引数。旅行を選ばない・保存しない・為替を取りに行かない
 * - 画面の文・色・辞書のキーは返さない（状態の名前と値だけ）
 * - 「今日」は呼ぶ側が 1 回だけ決め（`tripTimeZone` → `todayInTimeZone`）、同じ値を Base と Plus へ渡す
 * - 旅行の行・記録の合計の読み取りの結果は旅行の id を付けて受ける。今の旅行と違う id の結果は「読み込み中」（前の旅行の値で埋めない）
 */
import type { BudgetTotals } from '../../utils/budget-core';
import { computeBudgetStatsFromTotals } from '../../utils/budget-core';
import { budgetUnitsForHome, normalizeHomeCurrency } from '../../utils/home-currency-core';
import type { FxProvider } from '../fx/fx-snapshot-core';
import { readAutoRate, resolveTripRate, type FxStaleness, type TripRateInput } from '../fx/trip-rate-core';
import { parseRouteTripId } from './opened-trip-core';
import type { ProPlusAccess } from './proplus-access-core';
import { listItemsOf } from './proplus-lists-core';
import { listNotes } from './proplus-notes-core';
import { canApplyProPlusOp, proPlusCapability } from './proplus-permissions-core';
import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import {
  isLive, type AttachmentKind, type ListItem, type PackingPhase, type ProPlusBlockedReason, type ProPlusLoadStatus,
  type ProPlusStateV2,
} from './proplus-v2-core';
import { buildNextRingsView } from './reminders-screen-core';
import { isRealDate, todayInTimeZone } from './schedule-nav-core';
import { eventRange, findOverlaps, groupEventsByDay, isValidTimeZone, type TripEvent } from './trip-events-core';
import { isEndedTrip } from './trip-names-core';
import { tripRecordsEntry, type TripRecordsProPlusRow } from '../trip-records-entry-core';

// ─── 型 ──────────────────────────────────────────────────────────────────────────

export type HubPart<T> = { state: 'loading' } | { state: 'failed' } | { state: 'none' } | { state: 'ready'; value: T };

/** 旅行の行（`TripRow` はそのまま渡せる） */
export type HubTripRow = TripRateInput & {
  name: string;
  budget_jpy: number;
  started_at: string | null;
  ended_at: string | null;
  archived_at: string | null;
};

/** 旅行の行の読み取り。`tripId`＝どの旅行を読んだ結果か。`row` が null＝行が無い */
export type HubTripLoad =
  /** 読む旅行が無い（`tripId` が null） */
  | { status: 'idle' }
  /** 読み込み中（使用中の旅行がまだ決まらない間も） */
  | { status: 'loading' }
  | { status: 'failed'; tripId: number }
  | { status: 'ready'; tripId: number; row: HubTripRow | null };

/** 記録の合計の読み取り（`getBudgetTotalsForTrip` の結果に、読んだ旅行の id を付ける） */
export type HubTotalsLoad =
  | { status: 'loading' }
  | { status: 'failed'; tripId: number }
  | { status: 'ready'; tripId: number; totals: BudgetTotals };

export type HubPhase = 'before' | 'during' | 'after' | 'unknown';

export type HubBudget = { budget: number; purchased: number; candidate: number; remaining: number; currency: string };
export type HubRate = {
  /** 今、換算に使えるか（`resolveTripRate` の値が 0 より大きい）。偽の時は `storedRate` で換算しない（確認待ち・古すぎる）。終了した旅行でも、古すぎれば偽 */
  usable: boolean;
  /** 保存されているレート（使えない時も値と時点を見せるため。0 にはならない） */
  storedRate: number;
  local: string; home: string; mode: 'manual' | 'auto';
  /** 手入力は時点・出所なし */
  date: string | null; fetchedAt: string | null; provider: FxProvider | null;
  /** 終了した旅行は null（取り直しを促す印を付けない） */
  staleness: FxStaleness | null;
};
/** 記録の件数と金額（予算が無くても返す。金額は自国通貨） */
export type HubRecords = {
  purchasedCount: number; candidateCount: number; purchasedTotal: number; candidateTotal: number; currency: string;
};

export type TripHubBase =
  | { kind: 'no_trip' }
  | { kind: 'loading' }
  | { kind: 'missing' }
  | {
    kind: 'trip';
    trip: { id: number; name: string; startDate: string | null; endDate: string | null; ended: boolean; inUse: boolean; recordable: boolean };
    phase: HubPhase;
    budget: HubPart<HubBudget>;
    records: HubPart<HubRecords>;
    rate: HubPart<HubRate>;
    /** 国・地域（決-5 が決まるまで常に null） */
    region: readonly string[] | null;
  };

export type HubBaseInput = {
  /** ハブに出す旅行。無ければ null（旅行を勝手に選ばない） */
  tripId: number | null;
  trip: HubTripLoad;
  totals: HubTotalsLoad;
  activeTripId: number | null;
  /** この旅行へ記録を足せるか（`isTripReadOnly` の否定。`config/limits` は呼ぶ側が引く） */
  recordable: boolean;
  /** 「今日」（`YYYY-MM-DD`） */
  today: string;
  now: Date;
  /** 7 日超の自動レートを使うと利用者が確かめたか（`useStaleConfirmed(同じ旅行の行)` の値。確かめた時の取得日時と比べるので、別の値の確認は残らない） */
  staleConfirmed: boolean;
};

export type HubCount = { checked: number; total: number };
export type HubUnchecked = { unchecked: number; total: number };

/**
 * 次に鳴るリマインダー（`buildNextRingsView` の結果）。`none`＝通知の予約の日数と件数の上限の中に無い・`ringsOff`＝権利が無いので鳴らない・
 * `ended`＝終了した旅行は鳴らない・`failed`＝保存の結果が分からない
 */
export type HubNextReminder =
  | { state: 'loading' } | { state: 'failed' } | { state: 'none' } | { state: 'ringsOff' } | { state: 'ended' }
  | { state: 'ready'; value: { id: string; fireAt: string } };

export type HubSections = {
  /** 開始日が今日の予定の id（予定の画面と同じ順。終日が先）。終了した旅行は空（下の 3 つも） */
  todayEvents: readonly string[];
  /** 今日の終日（`todayEvents` の中の終日の予定。次の予定には出ない） */
  todayAllDay: readonly string[];
  /** 前の日から続いている予定の id。`todayEvents` と混ぜない */
  continuing: readonly string[];
  nextEvent: { id: string; startsAt: string } | null;
  overlaps: readonly [string, string][];
  events: number;
  /** この旅行の生きているリマインダーの数（完了・無効も含む。リマインダーの画面の行の数） */
  reminders: number;
  nextReminder: HubNextReminder;
  packing: HubCount & { byPhase: Record<PackingPhase | 'none', HubCount> };
  shopping: { trip: HubUnchecked; daily: HubUnchecked };
  notes: number;
  places: number;
  attachments: Record<AttachmentKind, number>;
};

export type TripHubPlus =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'upsell' }
  | { kind: 'blocked'; reason: ProPlusBlockedReason | 'deleteIncomplete' }
  | { kind: 'no_trip'; dailyShoppingUnchecked: number }
  /** 旅行の行が無い・読めない。0 件のハブに見せない */
  | { kind: 'missing' }
  /** `today` は終了した旅行では null */
  | { kind: 'ready'; editable: boolean; notice: 'saveUnknown' | null; today: { date: string; tz: string } | null; sections: HubSections };

export type HubPlusInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  deleteIncomplete: boolean;
  saveUnknown: boolean;
  state: ProPlusStateV2;
  tripId: number | null;
  trip: HubTripLoad;
  today: { date: string; tz: string };
  now: Date;
  /** 終了した旅行の id（`endedTripIdsOf`）。null＝まだ分からない（空の集合で代えない） */
  endedTripIds: ReadonlySet<number> | null;
};

export type DayGap = { afterId: string; beforeId: string; minutes: number; endAssumed: boolean };

export type DayDigest = {
  date: string;
  tz: string;
  events: readonly string[];
  continuing: readonly string[];
  overlaps: readonly [string, string][];
  /** 時刻つきの予定の間の空き（重なっている所は出さない。0 分は出す） */
  gaps: readonly DayGap[];
  /** その日に鳴るリマインダー。null＝終了した旅行の一覧が未読 */
  reminders: readonly { id: string; fireAt: string }[] | null;
};

type ListsDestination<K> = { pathname: '/proplus/lists'; params: { tripId: string; kind: K; scope: 'trip' } };

export type HubDestination =
  | { key: 'edit'; href: { pathname: '/trip-edit'; params: { id: string } } }
  | { key: 'records'; href: { pathname: '/trip-records'; params: { id: string } } }
  | { key: 'lists'; href: ListsDestination<'packing'> }
  | { key: 'shopping'; href: ListsDestination<'shopping'> }
  | { key: Exclude<TripRecordsProPlusRow['key'], 'lists'>; href: TripRecordsProPlusRow['href'] };

// ─── 予定の共通の部分 ────────────────────────────────────────────────────────────

const dayOf = (local: string): string => local.slice(0, 10);

function tripEvents(state: Pick<ProPlusStateV2, 'events'>, tripId: number): TripEvent[] {
  return state.events.filter((e) => e.tripId === tripId && isLive(e));
}

/** ある日の予定：開始日がその日（予定の画面と同じ）と、前の日から続いている予定（開始日 < その日 ≦ 終わりの日） */
function eventsOfDay(events: TripEvent[], date: string): { starting: TripEvent[]; continuing: TripEvent[] } {
  const days = groupEventsByDay(events);
  return {
    starting: days.find((d) => d.date === date)?.events ?? [],
    continuing: days.filter((d) => d.date < date).flatMap((d) => d.events.filter((e) => e.endsLocal !== null && dayOf(e.endsLocal) >= date)),
  };
}

const idPairs = (pairs: [TripEvent, TripEvent][]): [string, string][] => pairs.map(([a, b]) => [a.id, b.id]);

/**
 * 空き時間。開始の順に見て、**それまでで一番遅い終了**から次の開始まで（長い予定に包まれた予定の後ろを空きと数えない）。
 * 長さは絶対時刻で出す（夏時間・時刻帯の違いを含む）
 */
function gapsOf(events: readonly TripEvent[]): DayGap[] {
  const timed = events
    .filter((e) => !e.allDay)
    .flatMap((e) => {
      const r = eventRange(e);
      return r ? [{ e, start: r.start.getTime(), end: r.end.getTime() }] : [];
    })
    .sort((a, b) => a.start - b.start || a.end - b.end || a.e.id.localeCompare(b.e.id));
  const out: DayGap[] = [];
  let last: (typeof timed)[number] | null = null;
  for (const x of timed) {
    if (last !== null && x.start >= last.end) {
      out.push({ afterId: last.e.id, beforeId: x.e.id, minutes: Math.round((x.start - last.end) / 60_000), endAssumed: last.e.endsLocal === null });
    }
    if (last === null || x.end > last.end) last = x;
  }
  return out;
}

// ─── ある日の要約 ────────────────────────────────────────────────────────────────

/** 権限は見ない（呼ぶ側が、Pro+ のデータを読める状態の時だけ呼ぶ） */
export function buildDayDigest(i: {
  state: ProPlusStateV2; tripId: number; date: string; tz: string; endedTripIds: ReadonlySet<number> | null;
}): DayDigest {
  const tz = isValidTimeZone(i.tz) ? i.tz : 'UTC';
  const events = tripEvents(i.state, i.tripId);
  const day = isRealDate(i.date) ? eventsOfDay(events, i.date) : { starting: [], continuing: [] };

  const starting = new Set(day.starting.map((e) => e.id));
  const continuing = new Set(day.continuing.map((e) => e.id));
  // その日に始まる予定が入る組（日をまたいで次の日の予定と重なる組も。予定の画面の印と同じ）と、続いている予定どうしの組
  const overlaps = findOverlaps(events).filter(([a, b]) =>
    starting.has(a.id) || starting.has(b.id) || (continuing.has(a.id) && continuing.has(b.id)));

  let reminders: DayDigest['reminders'] = null;
  if (i.endedTripIds !== null) {
    reminders = i.endedTripIds.has(i.tripId) ? [] : i.state.reminders
      .filter((r) => r.tripId === i.tripId && isReminderActive(i.state, r))
      .flatMap((r) => {
        const fire = reminderFireAt(i.state, r);
        return fire && todayInTimeZone(fire.getTime(), tz) === i.date ? [{ id: r.id, ms: fire.getTime() }] : [];
      })
      .sort((a, b) => a.ms - b.ms || a.id.localeCompare(b.id))
      .map(({ id, ms }) => ({ id, fireAt: new Date(ms).toISOString() }));
  }

  return {
    date: i.date,
    tz,
    events: day.starting.map((e) => e.id),
    continuing: day.continuing.map((e) => e.id),
    overlaps: idPairs(overlaps),
    gaps: gapsOf([...day.continuing, ...day.starting]),
    reminders,
  };
}

// ─── 全プランの部分 ──────────────────────────────────────────────────────────────

type HubTripState = { kind: 'loading' } | { kind: 'no_trip' } | { kind: 'missing' } | { kind: 'row'; row: HubTripRow };

/** 旅行の行の状態の決め（Base と Plus で同じ）。読めない時も `missing`（`openedTripView` と同じ） */
function hubTripState(tripId: number | null, load: HubTripLoad): HubTripState {
  if (load.status === 'loading') return { kind: 'loading' };
  if (tripId === null) return { kind: 'no_trip' };
  if (load.status === 'idle' || load.tripId !== tripId) return { kind: 'loading' };
  if (load.status === 'failed' || load.row === null) return { kind: 'missing' };
  return load.row.id === tripId ? { kind: 'row', row: load.row } : { kind: 'loading' };
}

function tripDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const d = dayOf(v);
  return isRealDate(d) ? d : null;
}

/** 開始日だけの旅行は、開始日から後を旅行中とする。終了日だけの旅行は、終了日を過ぎた時だけ分かる */
function phaseOf(start: string | null, end: string | null, today: string): HubPhase {
  if (start !== null && end !== null && start > end) return 'unknown';
  if (start !== null && today < start) return 'before';
  if (end !== null && today > end) return 'after';
  return start !== null ? 'during' : 'unknown';
}

/** 予算が無い（0 以下・数でない）時は、合計の読み取りに依らず `none` */
function budgetPart(row: HubTripRow, totals: HubPart<BudgetTotals>): HubPart<HubBudget> {
  if (!(Number.isFinite(row.budget_jpy) && row.budget_jpy > 0)) return { state: 'none' };
  if (totals.state !== 'ready') return { state: totals.state };
  const stats = computeBudgetStatsFromTotals(totals.value, row.budget_jpy, budgetUnitsForHome(row.target_currency));
  return {
    state: 'ready',
    value: {
      budget: row.budget_jpy,
      purchased: stats.purchasedTotalJpy,
      candidate: stats.candidateTotalJpy,
      remaining: stats.remainingBudget,
      currency: normalizeHomeCurrency(row.target_currency),
    },
  };
}

/**
 * レート。値を使うかは `resolveTripRate`、保存されている自動の値は `readAutoRate`（旅行の今の通貨の組と違う値は出さない）。
 * 終了した旅行も保存の値と時点は落とさず出し、古さの印だけ付けない（換算に使えるかは別：`usable`）
 */
function ratePart(row: HubTripRow, ended: boolean, now: Date, staleConfirmed: boolean): HubPart<HubRate> {
  const r = resolveTripRate(row, now, staleConfirmed);
  if (r.mode === 'domestic') return { state: 'none' };
  const { local, home } = r.basis;
  const read = r.mode === 'auto' ? readAutoRate(row) : null;
  const stored = read !== null && read.local === local && read.home === home ? read : null;
  const storedRate = r.mode === 'manual' ? r.rate : stored?.rate ?? 0;
  if (!(Number.isFinite(storedRate) && storedRate > 0)) return { state: 'none' };
  return {
    state: 'ready',
    value: {
      usable: r.rate > 0,
      storedRate,
      local,
      home,
      mode: r.mode,
      date: stored?.date ?? null,
      fetchedAt: stored?.fetchedAt ?? null,
      provider: stored?.provider ?? null,
      staleness: ended ? null : r.staleness,
    },
  };
}

export function buildTripHubBase(i: HubBaseInput): TripHubBase {
  const s = hubTripState(i.tripId, i.trip);
  if (s.kind !== 'row') return { kind: s.kind };
  const row = s.row;
  const ended = isEndedTrip(row.archived_at);
  const startDate = tripDate(row.started_at);
  const endDate = tripDate(row.ended_at);
  const totals: HubPart<BudgetTotals> = i.totals.status === 'loading' || i.totals.tripId !== row.id
    ? { state: 'loading' }
    : i.totals.status === 'failed' ? { state: 'failed' } : { state: 'ready', value: i.totals.totals };
  return {
    kind: 'trip',
    trip: { id: row.id, name: row.name, startDate, endDate, ended, inUse: row.id === i.activeTripId, recordable: i.recordable },
    phase: phaseOf(startDate, endDate, i.today),
    budget: budgetPart(row, totals),
    records: totals.state === 'ready'
      ? {
        state: 'ready',
        value: {
          purchasedCount: totals.value.purchasedCount,
          candidateCount: totals.value.candidateCount,
          purchasedTotal: totals.value.purchasedTotalJpy,
          candidateTotal: totals.value.candidateTotalJpy,
          currency: normalizeHomeCurrency(row.target_currency),
        },
      }
      : { state: totals.state },
    rate: ratePart(row, ended, i.now, i.staleConfirmed),
    region: null,
  };
}

// ─── Pro+ の部分 ─────────────────────────────────────────────────────────────────

const checkedCount = (rows: readonly ListItem[]): HubCount => ({ checked: rows.filter((x) => x.checked).length, total: rows.length });
const uncheckedCount = (rows: readonly ListItem[]): HubUnchecked => ({ unchecked: rows.filter((x) => !x.checked).length, total: rows.length });

/**
 * 次に鳴るリマインダー。**リマインダーの画面の「次に鳴る」と同じ計算**（`buildNextRingsView`：通知の予約の日数と件数の上限の中だけ）
 */
function nextReminderPart(i: HubPlusInput, tripId: number, ended: boolean): HubNextReminder {
  // full でなければ鳴らない（終了した旅行の一覧を待たない）
  if (!proPlusCapability(i.access, 'reminder').notify) return { state: 'ringsOff' };
  // データが無いと分かっている
  if (i.loadStatus.status === 'empty') return { state: ended ? 'ended' : 'none' };
  // 保存の結果が分からない間は、分からない（「無い」と言わない）
  if (i.saveUnknown) return { state: 'failed' };
  if (i.endedTripIds === null) return { state: 'loading' };
  // 旅行の行だけが終了の時（一覧が古い）も鳴らさない
  if (ended) return { state: 'ended' };
  const view = buildNextRingsView({
    state: i.state, tripId, access: i.access, loadStatus: i.loadStatus, deleteIncomplete: i.deleteIncomplete,
    saveUnknown: i.saveUnknown, now: i.now, endedTripIds: i.endedTripIds,
  });
  switch (view.kind) {
    case 'next':
      return { state: 'ready', value: { id: view.next.reminderId, fireAt: view.next.fire.iso } };
    case 'ended':
      return { state: 'ended' };
    case 'none':
      return { state: 'none' };
    case 'hidden':
      return view.ringsOff ? { state: 'ringsOff' } : { state: 'failed' };
  }
}

function nextEventOf(events: readonly TripEvent[], now: Date): HubSections['nextEvent'] {
  let best: { id: string; ms: number } | null = null;
  for (const e of events) {
    if (e.allDay) continue;
    const ms = eventRange(e)?.start.getTime();
    if (ms === undefined || ms <= now.getTime()) continue;
    if (best === null || ms < best.ms || (ms === best.ms && e.id.localeCompare(best.id) < 0)) best = { id: e.id, ms };
  }
  return best === null ? null : { id: best.id, startsAt: new Date(best.ms).toISOString() };
}

function hubSections(i: HubPlusInput, tripId: number, ended: boolean): HubSections {
  const events = tripEvents(i.state, tripId);
  // 終了した旅行は「今日」も「次」も無い（予定の画面と同じ）
  const day = ended ? { starting: [], continuing: [] } : eventsOfDay(events, i.today.date);

  const packing = listItemsOf(i.state, 'packing', tripId);
  const byPhase = (phase: PackingPhase | null) => checkedCount(packing.filter((x) => (x.phase ?? null) === phase));

  const attachments: Record<AttachmentKind, number> = { image: 0, pdf: 0, file: 0, url: 0 };
  for (const a of i.state.attachments) if (a.tripId === tripId && isLive(a)) attachments[a.kind] += 1;

  return {
    todayEvents: day.starting.map((e) => e.id),
    todayAllDay: day.starting.filter((e) => e.allDay).map((e) => e.id),
    continuing: day.continuing.map((e) => e.id),
    nextEvent: ended ? null : nextEventOf(events, i.now),
    overlaps: idPairs(findOverlaps(events)),
    events: events.length,
    reminders: i.state.reminders.filter((r) => r.tripId === tripId && isLive(r)).length,
    nextReminder: nextReminderPart(i, tripId, ended),
    packing: {
      ...checkedCount(packing),
      byPhase: { before_departure: byPhase('before_departure'), before_return: byPhase('before_return'), none: byPhase(null) },
    },
    shopping: {
      trip: uncheckedCount(listItemsOf(i.state, 'shopping', tripId)),
      daily: uncheckedCount(listItemsOf(i.state, 'shopping', null)),
    },
    notes: listNotes(i.state, tripId).length,
    places: i.state.places.filter((p) => p.tripId === tripId && isLive(p)).length,
    attachments,
  };
}

export function buildTripHubPlus(i: HubPlusInput): TripHubPlus {
  if (i.access === 'hidden') return { kind: 'hidden' };
  // 読み込み中は権限より先に見る（`resolveSearchScreen` と同じ順）
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'deleteIncomplete' };
  // 見られるかは、どのデータの種類でも同じ（予定で代表する）
  const capability = proPlusCapability(i.access, 'event');
  if (!capability.view) return { kind: 'upsell' };
  const s = hubTripState(i.tripId, i.trip);
  if (s.kind === 'no_trip') {
    return { kind: 'no_trip', dailyShoppingUnchecked: uncheckedCount(listItemsOf(i.state, 'shopping', null)).unchecked };
  }
  if (s.kind !== 'row') return { kind: s.kind };
  const ended = isEndedTrip(s.row.archived_at) || i.endedTripIds?.has(s.row.id) === true;
  return {
    kind: 'ready',
    editable: capability.edit && canApplyProPlusOp(i.access, i.loadStatus) && !i.saveUnknown,
    notice: i.saveUnknown ? 'saveUnknown' : null,
    today: ended ? null : { date: i.today.date, tz: i.today.tz },
    sections: hubSections(i, s.row.id, ended),
  };
}

// ─── 行き先 ──────────────────────────────────────────────────────────────────────

/**
 * 1 つの旅行の行き先：旅行の編集（名前・期間）と旅行の記録（全プラン。引数は `id`）、旅行の記録の画面と同じ Pro+ の行（`tripRecordsEntry`。引数は `tripId`。
 * 公開フラグが無効なら出さない）。「リスト」は持ち物と買い物の 2 つに分け、`kind`・`scope` を付ける。旅行の id の形が正しくなければ空
 */
export function hubDestinations(tripId: number, access: ProPlusAccess): readonly HubDestination[] {
  if (parseRouteTripId(String(tripId)).kind !== 'id') return [];
  const id = String(tripId);
  const rows = tripRecordsEntry({ access, tripId, ended: false, readOnly: false, isPro: false }).proPlusRows;
  return [
    { key: 'edit', href: { pathname: '/trip-edit', params: { id } } },
    { key: 'records', href: { pathname: '/trip-records', params: { id } } },
    ...rows.flatMap((r): HubDestination[] => (r.key === 'lists'
      ? [
        { key: 'lists', href: { pathname: '/proplus/lists', params: { tripId: id, kind: 'packing', scope: 'trip' } } },
        { key: 'shopping', href: { pathname: '/proplus/lists', params: { tripId: id, kind: 'shopping', scope: 'trip' } } },
      ]
      : [{ key: r.key, href: r.href }])),
  ];
}
