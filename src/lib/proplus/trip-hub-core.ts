/**
 * PP-01 旅行ハブの値（設計書 design/pp01-pp09-pp10-data-and-logic-design-2026-12.md §4-1〜§4-4・U1。設計書と U1 の独立検品の決めが違う所は検品の決め）。純粋関数。
 *
 * - 全プランの部分 `buildTripHubBase` と Pro+ の部分 `buildTripHubPlus`・ある日の要約 `buildDayDigest`・行き先の表 `hubDestinations`
 * - 読むだけ。時計・時刻帯・終了した旅行の集合は引数。旅行を選ばない・保存しない・為替を取りに行かない
 * - 画面の文・色・辞書のキーは返さない（状態の名前と値だけ）
 * - 「今日」は呼ぶ側が 1 回だけ決め（`tripTimeZone` → `todayInTimeZone`）、同じ値を Base と Plus へ渡す
 * - 旅行の行・記録の合計の読み取りの結果は旅行の id を付けて受ける。今の旅行と違う id の結果は「読み込み中」（前の旅行の値で埋めない）
 */
import type { BudgetTotals } from '../../utils/budget-core';
import { computeBudgetStatsFromTotals } from '../../utils/budget-core';
import { shiftDateKey } from '../../utils/history-date-core';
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
  type ProPlusStateV2, type Reminder,
} from './proplus-v2-core';
import { buildNextRingsView, endedTripIdsOf, reminderFireView } from './reminders-screen-core';
import { isRealDate, todayInTimeZone } from './schedule-nav-core';
import {
  continuingOn, endZone, eventRange, findOverlaps, groupEventsByDay, hasUsableEnd, isLongStay, isValidTimeZone, localToDate, type TripEvent,
} from './trip-events-core';
import { isEndedTrip, type TripNamesStatus } from './trip-names-core';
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
  /** 旅行の色の id（旅行ホームの帯）。読む時は `tripColorOf` を通す */
  color?: string | null;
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

/** 終了した旅行の一覧（`useAllTripNames`）の読み取り。読めない（`failed`）と読み込み中を分ける。空の集合で代えない */
export type HubEndedTrips =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; ids: ReadonlySet<number> };

/** `useAllTripNames` の結果 → `HubEndedTrips`。`idle`（まだ読み始めていない）は読み込み中。id の集合は `endedTripIdsOf` と同じ */
export function hubEndedTripsOf(names: { status: TripNamesStatus; trips: readonly { id: number; ended: boolean }[] }): HubEndedTrips {
  const ids = endedTripIdsOf(names);
  if (ids !== null) return { status: 'ready', ids };
  return { status: names.status === 'failed' ? 'failed' : 'loading' };
}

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
/** レートが無い理由：`domestic`＝国内・`unset`＝手入力の値が無い・`notFetched`＝自動で今の通貨の組の値が無い */
export type HubRatePart =
  | { state: 'ready'; value: HubRate }
  | { state: 'none'; reason: 'domestic' | 'unset' | 'notFetched' };
/** 記録の件数と金額（予算が無くても返す。金額は自国通貨） */
export type HubRecords = {
  purchasedCount: number; candidateCount: number; purchasedTotal: number; candidateTotal: number; currency: string;
};

export type TripHubBase =
  | { kind: 'no_trip' }
  | { kind: 'loading' }
  /** 旅行の行が無い（消えた） */
  | { kind: 'missing' }
  /** 旅行の行が読めない */
  | { kind: 'failed' }
  | {
    kind: 'trip';
    trip: { id: number; name: string; startDate: string | null; endDate: string | null; ended: boolean; inUse: boolean; recordable: boolean; /** 旅行の色の id（`tripColorOf` を通して使う） */ color?: string };
    phase: HubPhase;
    budget: HubPart<HubBudget>;
    records: HubPart<HubRecords>;
    rate: HubRatePart;
    /** 常に null（使っていない）。旅行の「行く国・地域」は画面の組み立て（`trip-hub-screen-core` の `regions`）が見出しに足す */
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

/** 重なりの組。`spanning`＝日をまたぐ長い滞在（`isLongStay`）が組の中に無い・片方・両方 */
export type HubOverlap = { ids: [string, string]; spanning: 'none' | 'one' | 'both' };

/**
 * 次に鳴るリマインダー（`buildNextRingsView` の結果）。`none`＝通知の予約の件数の上限の中に無い・`ringsOff`＝権利が無いので鳴らない・
 * `ended`＝終了した旅行は鳴らない・`failed`＝保存の結果が分からない・終了した旅行の一覧が読めない
 */
export type HubNextReminder =
  /** `ready`・`none` の `unscheduled`：この旅行の、これから鳴るのに通知の予約に入っていない件数（1 件以上の時だけ持つ） */
  | { state: 'loading' } | { state: 'failed' } | { state: 'none'; unscheduled?: number } | { state: 'ringsOff' } | { state: 'ended' }
  | { state: 'ready'; value: { id: string; fireAt: string }; unscheduled?: number };

/** ある日に鳴るリマインダー。状態は `HubNextReminder` と同じ（`none`＝その日は 0 件。通知の予約の日数の外も入る） */
export type HubDayReminders =
  | Exclude<HubNextReminder, { state: 'ready' }>
  | { state: 'ready'; value: readonly { id: string; fireAt: string }[] };

export type HubSections = {
  /** 開始日が今日の予定の id（予定の画面と同じ順。終日が先）。終了した旅行は空（下の 3 つも） */
  todayEvents: readonly string[];
  /** 今日の終日（`todayEvents` の中の終日の予定。次の予定には出ない） */
  todayAllDay: readonly string[];
  /** 前の日から続いている予定の id。`todayEvents` と混ぜない */
  continuing: readonly string[];
  /** `continuing` のうち、入力された終わりの時刻がもう過ぎた物を除いた物（「今日」の欄の行） */
  continuingNow: readonly string[];
  nextEvent: { id: string; startsAt: string } | null;
  /** 「次」として `nextEvent` より先に出す終日の予定（§2-1）。無ければ null。続いている泊まりは入らない */
  nextAllDay: { id: string } | null;
  /** いま行われている時刻つきの予定（始まっていて、入力された終わりがまだ先。続いている予定は除く） */
  todayNow: readonly string[];
  /** これから始まる今日の時刻つきの予定（実際の時刻の順） */
  todayUpcoming: readonly string[];
  overlaps: readonly HubOverlap[];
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
  /** `dailyShoppingTotal`＝日常の買い物の登録の数（0 件の「全部済み」と「登録が無い」を分ける） */
  | { kind: 'no_trip'; dailyShoppingUnchecked: number; dailyShoppingTotal: number; notice: 'saveUnknown' | null }
  /** 旅行の行が無い（消えた）。0 件のハブに見せない */
  | { kind: 'missing' }
  /** 旅行の行が読めない */
  | { kind: 'failed' }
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
  /** 終了した旅行の一覧。この旅行が終了かは旅行の行で決める（一覧は、ほかの旅行と分け合う通知の枠の計算に使う） */
  endedTrips: HubEndedTrips;
};

export type DayGap = { afterId: string; beforeId: string; minutes: number; endAssumed: boolean };

export type DayDigest = {
  date: string;
  tz: string;
  events: readonly string[];
  continuing: readonly string[];
  /** 重なっている時間がその日に掛かり、片方は `events` か `continuing` に居る組 */
  overlaps: readonly HubOverlap[];
  /** 時刻つきの予定の間の空き（重なっている所は出さない。0 分は出す）。`spanning` の予定は数えない */
  gaps: readonly DayGap[];
  /** その日の予定のうち、空き時間の計算から外した日をまたぐ長い予定（宿泊など）の id */
  spanning: readonly string[];
  reminders: HubDayReminders;
};

/** `ready` 以外の状態は `buildTripHubPlus` と同じ。`invalid_date`＝日付が読めない（0 件の日とは別） */
export type DayDigestResult =
  | Exclude<TripHubPlus, { kind: 'ready' }>
  | { kind: 'invalid_date' }
  | { kind: 'ready'; ended: boolean; digest: DayDigest };

type ListsDestination<K> = { pathname: '/proplus/lists'; params: { tripId: string; kind: K; scope: 'trip' } };

export type HubDestination =
  /** 画面は、旅行が `recordable: false`（閲覧のみ）の時は `edit` を隠す */
  | { key: 'edit'; href: { pathname: '/trip-edit'; params: { id: string } } }
  | { key: 'records'; href: { pathname: '/trip-records'; params: { id: string } } }
  | { key: 'lists'; href: ListsDestination<'packing'> }
  | { key: 'shopping'; href: ListsDestination<'shopping'> }
  | { key: Exclude<TripRecordsProPlusRow['key'], 'lists' | 'hub'>; href: TripRecordsProPlusRow['href'] };

// ─── 予定の共通の部分 ────────────────────────────────────────────────────────────

const dayOf = (local: string): string => local.slice(0, 10);

function tripEvents(state: Pick<ProPlusStateV2, 'events'>, tripId: number): TripEvent[] {
  return state.events.filter((e) => e.tripId === tripId && isLive(e));
}

/** ある日の予定：開始日がその日（予定の画面と同じ）と、前の日から続いている予定 */
function eventsOfDay(events: TripEvent[], date: string): { starting: TripEvent[]; continuing: TripEvent[] } {
  return {
    // その日の予定だけを並べる（全部を渡すと、ほかの日の分まで時刻帯の計算が走る）
    starting: groupEventsByDay(events.filter((e) => dayOf(e.startsLocal) === date))[0]?.events ?? [],
    continuing: continuingOn(events, date),
  };
}

type RangeOf = (e: TripEvent) => ReturnType<typeof eventRange>;

/** 1 回の呼び出しの中で、同じ鍵の値を 1 回だけ計算する（`eventRange` は時刻帯の計算が重い） */
function once<K, V>(f: (key: K) => V): (key: K) => V {
  const cache = new Map<K, V>();
  return (key) => {
    if (!cache.has(key)) cache.set(key, f(key));
    return cache.get(key) as V;
  };
}

/** 重なりの組。予定の画面と同じ並びで `findOverlaps` へ渡す（同じ組・同じ順） */
function overlapsOf(events: TripEvent[]): [TripEvent, TripEvent][] {
  // `findOverlaps` は始まりの瞬間で並べ直すので、渡す順が効くのは同じ瞬間の組だけ。開始の文字 → 題で足りる（時刻帯の計算を重ねない）
  const title = (e: TripEvent) => (typeof e.title === 'string' ? e.title : '');
  return findOverlaps([...events].sort((a, b) => a.startsLocal.localeCompare(b.startsLocal) || title(a).localeCompare(title(b))));
}

function toOverlap([a, b]: [TripEvent, TripEvent], spanning: (e: TripEvent) => boolean): HubOverlap {
  const n = Number(spanning(a)) + Number(spanning(b));
  return { ids: [a.id, b.id], spanning: n === 0 ? 'none' : n === 1 ? 'one' : 'both' };
}

/** 重なっている時間が、その日（どちらかの予定の始まりか終わりの時刻帯の日付）に掛かるか。長さ 0 の重なりは、その時刻の日 */
function overlapTouches([a, b]: [TripEvent, TripEvent], range: RangeOf, dayIn: (tz: string) => ReturnType<typeof eventRange>): boolean {
  const x = range(a);
  const y = range(b);
  if (!x || !y) return false;
  const from = Math.max(x.start.getTime(), y.start.getTime());
  const to = Math.max(Math.min(x.end.getTime(), y.end.getTime()), from + 1);
  return [a.tz, endZone(a), b.tz, endZone(b)].some((zone) => {
    const day = dayIn(zone);
    return day !== null && from < day.end.getTime() && to > day.start.getTime();
  });
}

/**
 * 空き時間。開始の順に見て、**それまでで一番遅い終了**から次の開始まで（長い予定に包まれた予定の後ろを空きと数えない）。
 * 長さは絶対時刻で出す（夏時間・時刻帯の違いを含む）。終わりが分からない予定は、仮の長さ（`eventRange` の既定）。
 * 夏時間で無い現地の時刻は、直後の有効な時刻として扱う（`localToDate`。前からの限界）
 */
function gapsOf(events: readonly TripEvent[], range: RangeOf): DayGap[] {
  const timed = events
    .filter((e) => !e.allDay)
    .flatMap((e) => {
      const assumed = !hasUsableEnd(e);
      const r = assumed ? eventRange({ ...e, endsLocal: null }) : range(e);
      return r ? [{ id: e.id, assumed, start: r.start.getTime(), end: r.end.getTime() }] : [];
    })
    .sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
  const out: DayGap[] = [];
  let last: (typeof timed)[number] | null = null;
  for (const x of timed) {
    if (last !== null && x.start >= last.end) {
      out.push({ afterId: last.id, beforeId: x.id, minutes: Math.round((x.start - last.end) / 60_000), endAssumed: last.assumed });
    }
    if (last === null || x.end > last.end) last = x;
  }
  return out;
}

// ─── リマインダーの状態（次に鳴る・ある日の分で同じ） ──────────────────────────────

type ReminderGate =
  | Exclude<HubNextReminder, { state: 'ready' }>
  | { state: 'open'; endedTripIds: ReadonlySet<number> };

function reminderGate(i: HubPlusInput, tripId: number, ended: boolean): ReminderGate {
  // full でなければ鳴らない
  if (!proPlusCapability(i.access, 'reminder').notify) return { state: 'ringsOff' };
  // 保存の結果が分からない間は、分からない（データが空に見えても「無い」と言わない）
  if (i.saveUnknown) return { state: 'failed' };
  // 旅行の行で終了と分かれば、一覧を待たない
  if (ended) return { state: 'ended' };
  if (i.loadStatus.status === 'empty') return { state: 'none' };
  if (i.endedTrips.status !== 'ready') return { state: i.endedTrips.status };
  // この旅行は行が終了でないので、古い一覧に残っていても除く
  const ids = new Set(i.endedTrips.ids);
  ids.delete(tripId);
  return { state: 'open', endedTripIds: ids };
}

/** ある日のリマインダーの日と時刻を決める時刻帯：リマインダーの画面と同じ（予定に付いた物は予定の、日時で決めた物はその時刻帯）。読めなければ `tz` */
export function dayReminderZone(state: Pick<ProPlusStateV2, 'events' | 'listItems'>, r: Pick<Reminder, 'target' | 'trigger'>, tz: string): string {
  return reminderFireView(state, r)?.zone ?? tz;
}

// ─── 全プランの部分 ──────────────────────────────────────────────────────────────

type HubTripState =
  | { kind: 'loading' } | { kind: 'no_trip' } | { kind: 'missing' } | { kind: 'failed' } | { kind: 'row'; row: HubTripRow };

/** 旅行の行の状態の決め（Base と Plus で同じ）。終了かは、この行だけで決める */
function hubTripState(tripId: number | null, load: HubTripLoad): HubTripState {
  if (load.status === 'loading') return { kind: 'loading' };
  if (tripId === null) return { kind: 'no_trip' };
  if (load.status === 'idle' || load.tripId !== tripId) return { kind: 'loading' };
  if (load.status === 'failed') return { kind: 'failed' };
  if (load.row === null) return { kind: 'missing' };
  return load.row.id === tripId ? { kind: 'row', row: load.row } : { kind: 'loading' };
}

/** 次の日（`YYYY-MM-DD`）。読めない日付は null */
export function nextLocalDate(date: string): string | null {
  return isRealDate(date) ? shiftDateKey(date, 1) : null;
}

export function tripDate(v: unknown): string | null {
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
function ratePart(row: HubTripRow, ended: boolean, now: Date, staleConfirmed: boolean): HubRatePart {
  const r = resolveTripRate(row, now, staleConfirmed);
  if (r.mode === 'domestic') return { state: 'none', reason: 'domestic' };
  const { local, home } = r.basis;
  const read = r.mode === 'auto' ? readAutoRate(row) : null;
  const stored = read !== null && read.local === local && read.home === home ? read : null;
  const storedRate = r.mode === 'manual' ? r.rate : stored?.rate ?? 0;
  if (!(Number.isFinite(storedRate) && storedRate > 0)) return { state: 'none', reason: r.mode === 'manual' ? 'unset' : 'notFetched' };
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
    trip: {
      id: row.id, name: row.name, startDate, endDate, ended, inUse: row.id === i.activeTripId, recordable: i.recordable,
      ...(typeof row.color === 'string' ? { color: row.color } : {}),
    },
    // 終了した旅行は、日付に依らず終わった後
    phase: ended ? 'after' : phaseOf(startDate, endDate, i.today),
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
 * 次に鳴るリマインダー。**リマインダーの画面の「次に鳴る」と同じ計算**（`buildNextRingsView`：通知の予約の件数の上限の中だけ）
 */
function nextReminderPart(i: HubPlusInput, tripId: number, ended: boolean): HubNextReminder {
  const gate = reminderGate(i, tripId, ended);
  if (gate.state !== 'open') return gate;
  const view = buildNextRingsView({
    state: i.state, tripId, access: i.access, loadStatus: i.loadStatus, deleteIncomplete: i.deleteIncomplete,
    saveUnknown: i.saveUnknown, now: i.now, endedTripIds: gate.endedTripIds,
  });
  switch (view.kind) {
    case 'next':
      return { state: 'ready', value: { id: view.next.reminderId, fireAt: view.next.fire.iso }, ...(view.unscheduled === undefined ? {} : { unscheduled: view.unscheduled }) };
    case 'ended':
      return { state: 'ended' };
    case 'none':
      return view.unscheduled === undefined ? { state: 'none' } : { state: 'none', unscheduled: view.unscheduled };
    case 'hidden':
      return view.ringsOff ? { state: 'ringsOff' } : { state: 'failed' };
  }
}

type StartOf = (e: TripEvent) => number | undefined;

/** 開始の時刻だけを見る（終わりは計算しない。終わりが壊れた予定も出る） */
function nextEventOf(events: readonly TripEvent[], now: Date, startOf: StartOf): HubSections['nextEvent'] {
  let best: { id: string; ms: number } | null = null;
  for (const e of events) {
    if (e.allDay) continue;
    const ms = startOf(e);
    if (ms === undefined || ms <= now.getTime()) continue;
    if (best === null || ms < best.ms || (ms === best.ms && e.id.localeCompare(best.id) < 0)) best = { id: e.id, ms };
  }
  return best === null ? null : { id: best.id, startsAt: new Date(best.ms).toISOString() };
}

/**
 * 時刻つきの次（`timedId`）より先に出す終日の予定：明日以降に始まり、その予定の日より前の一番早い物。時刻つきの次が無ければ、今日以降の一番早い終日
 */
function nextAllDayOf(events: readonly TripEvent[], timedId: string | null, today: string): HubSections['nextAllDay'] {
  const timed = events.find((e) => e.id === timedId);
  const first = events
    .filter((e) => e.allDay && isRealDate(dayOf(e.startsLocal)))
    .filter((e) => (timed ? dayOf(e.startsLocal) > today && dayOf(e.startsLocal) < dayOf(timed.startsLocal) : dayOf(e.startsLocal) >= today))
    .sort((a, b) => a.startsLocal.localeCompare(b.startsLocal) || a.id.localeCompare(b.id))[0];
  return first ? { id: first.id } : null;
}

/** 「今日」の欄の時刻つきの予定：いま行われている物と、これから始まる今日の物。どちらも実際の時刻（絶対時刻）で決める */
function todayTimedOf(events: readonly TripEvent[], starting: readonly TripEvent[], continuing: readonly TripEvent[], now: Date, startOf: StartOf) {
  const endedBy = (e: TripEvent) => !e.allDay && hasUsableEnd(e) && (eventRange(e)?.end.getTime() ?? Infinity) <= now.getTime();
  const byStart = (list: readonly TripEvent[]) => list
    .flatMap((e) => { const ms = e.allDay ? undefined : startOf(e); return ms === undefined ? [] : [{ e, ms }]; })
    .sort((a, b) => a.ms - b.ms || a.e.id.localeCompare(b.e.id));
  const shown = new Set(continuing.map((e) => e.id));
  // 時刻帯の差は 1 日までなので、終わりの日が 2 日より前なら計算しなくても過ぎている（終わりの計算は重い）
  const recent = new Date(now.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);
  return {
    continuingNow: continuing.filter((e) => !endedBy(e)).map((e) => e.id),
    todayNow: byStart(events)
      .filter(({ e, ms }) => !shown.has(e.id) && ms <= now.getTime() && hasUsableEnd(e) && dayOf(e.endsLocal ?? '') >= recent && (eventRange(e)?.end.getTime() ?? 0) > now.getTime())
      .map(({ e }) => e.id),
    todayUpcoming: byStart(starting).filter(({ ms }) => ms > now.getTime()).map(({ e }) => e.id),
  };
}

function hubSections(i: HubPlusInput, tripId: number, ended: boolean): HubSections {
  const spanning = once((e: TripEvent) => isLongStay(e));
  const events = tripEvents(i.state, tripId);
  // 終了した旅行は「今日」も「次」も無い（予定の画面と同じ）
  const day = ended ? { starting: [], continuing: [] } : eventsOfDay(events, i.today.date);

  const packing = listItemsOf(i.state, 'packing', tripId);
  const byPhase = (phase: PackingPhase | null) => checkedCount(packing.filter((x) => (x.phase ?? null) === phase));

  const attachments: Record<AttachmentKind, number> = { image: 0, pdf: 0, file: 0, url: 0 };
  for (const a of i.state.attachments) if (a.tripId === tripId && isLive(a)) attachments[a.kind] += 1;

  const startOf = once((e: TripEvent) => localToDate(e.startsLocal, e.tz, false)?.getTime());
  const nextEvent = ended ? null : nextEventOf(events, i.now, startOf);
  return {
    ...(ended ? { continuingNow: [], todayNow: [], todayUpcoming: [] } : todayTimedOf(events, day.starting, day.continuing, i.now, startOf)),
    todayEvents: day.starting.map((e) => e.id),
    todayAllDay: day.starting.filter((e) => e.allDay).map((e) => e.id),
    continuing: day.continuing.map((e) => e.id),
    nextEvent,
    nextAllDay: ended ? null : nextAllDayOf(events, nextEvent?.id ?? null, i.today.date),
    overlaps: overlapsOf(events).map((p) => toOverlap(p, spanning)),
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

/** Pro+ の部分と、ある日の要約で同じ門 */
type PlusGate = { open: false; result: Exclude<TripHubPlus, { kind: 'ready' }> } | { open: true; row: HubTripRow };

function plusGate(i: HubPlusInput): PlusGate {
  const shut = (result: Exclude<TripHubPlus, { kind: 'ready' }>): PlusGate => ({ open: false, result });
  if (i.access === 'hidden') return shut({ kind: 'hidden' });
  // 読み込み中は権限より先に見る（`resolveSearchScreen` と同じ順）
  if (i.loadStatus.status === 'loading') return shut({ kind: 'loading' });
  if (i.loadStatus.status === 'blocked') return shut({ kind: 'blocked', reason: i.loadStatus.reason });
  if (i.deleteIncomplete) return shut({ kind: 'blocked', reason: 'deleteIncomplete' });
  // 見られるかは、どのデータの種類でも同じ（予定で代表する）
  if (!proPlusCapability(i.access, 'event').view) return shut({ kind: 'upsell' });
  const s = hubTripState(i.tripId, i.trip);
  if (s.kind === 'no_trip') {
    const daily = uncheckedCount(listItemsOf(i.state, 'shopping', null));
    const notice = i.saveUnknown ? 'saveUnknown' : null;
    return shut({ kind: 'no_trip', dailyShoppingUnchecked: daily.unchecked, dailyShoppingTotal: daily.total, notice });
  }
  return s.kind === 'row' ? { open: true, row: s.row } : shut({ kind: s.kind });
}

export function buildTripHubPlus(i: HubPlusInput): TripHubPlus {
  const gate = plusGate(i);
  if (!gate.open) return gate.result;
  const ended = isEndedTrip(gate.row.archived_at);
  return {
    kind: 'ready',
    editable: proPlusCapability(i.access, 'event').edit && canApplyProPlusOp(i.access, i.loadStatus) && !i.saveUnknown,
    notice: i.saveUnknown ? 'saveUnknown' : null,
    today: ended ? null : { date: i.today.date, tz: i.today.tz },
    sections: hubSections(i, gate.row.id, ended),
  };
}

// ─── ある日の要約 ────────────────────────────────────────────────────────────────

function dayReminders(i: HubPlusInput, tripId: number, ended: boolean, date: string, tz: string): HubDayReminders {
  const gate = reminderGate(i, tripId, ended);
  if (gate.state !== 'open') return gate;
  const value = i.state.reminders
    .filter((r) => r.tripId === tripId && isReminderActive(i.state, r))
    .flatMap((r) => {
      const fire = reminderFireAt(i.state, r);
      return fire && todayInTimeZone(fire.getTime(), dayReminderZone(i.state, r, tz)) === date ? [{ id: r.id, ms: fire.getTime() }] : [];
    })
    .sort((a, b) => a.ms - b.ms || a.id.localeCompare(b.id))
    .map(({ id, ms }) => ({ id, fireAt: new Date(ms).toISOString() }));
  return value.length === 0 ? { state: 'none' } : { state: 'ready', value };
}

/**
 * ある日の要約。`buildTripHubPlus` と同じ入力と門を通す（開けない状態はそのまま返す）。時刻帯は `today.tz`（読めなければ UTC）。
 * 終了した旅行でも、指定した日の予定は返す（`ended: true`。「今日」「明日」を聞くかは呼ぶ側）
 */
export function buildDayDigest(i: HubPlusInput & { date: string }): DayDigestResult {
  const gate = plusGate(i);
  if (!gate.open) return gate.result;
  if (!isRealDate(i.date)) return { kind: 'invalid_date' };
  const tripId = gate.row.id;
  const ended = isEndedTrip(gate.row.archived_at);
  const tz = isValidTimeZone(i.today.tz) ? i.today.tz : 'UTC';
  const events = tripEvents(i.state, tripId);
  const day = eventsOfDay(events, i.date);
  const ofDay = [...day.continuing, ...day.starting];
  const inDay = new Set(ofDay);
  const range = once(eventRange);
  const spanning = once((e: TripEvent) => isLongStay(e, range));
  const dayIn = once((eventTz: string) => eventRange({ startsLocal: i.date, endsLocal: null, tz: eventTz, endsTz: null, allDay: true }));
  return {
    kind: 'ready',
    ended,
    digest: {
      date: i.date,
      tz,
      events: day.starting.map((e) => e.id),
      continuing: day.continuing.map((e) => e.id),
      overlaps: overlapsOf(events)
        .filter((p) => (inDay.has(p[0]) || inDay.has(p[1])) && overlapTouches(p, range, dayIn))
        .map((p) => toOverlap(p, spanning)),
      gaps: gapsOf(ofDay.filter((e) => !spanning(e)), range),
      spanning: ofDay.filter(spanning).map((e) => e.id),
      reminders: dayReminders(i, tripId, ended, i.date, tz),
    },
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
    // ハブの中に、ハブへの行は出さない
    ...rows.flatMap((r): HubDestination[] => (r.key === 'hub' ? [] : r.key === 'lists'
      ? [
        { key: 'lists', href: { pathname: '/proplus/lists', params: { tripId: id, kind: 'packing', scope: 'trip' } } },
        { key: 'shopping', href: { pathname: '/proplus/lists', params: { tripId: id, kind: 'shopping', scope: 'trip' } } },
      ]
      : [{ key: r.key, href: r.href }])),
  ];
}
