/**
 * 買い物カレンダーの升の印（旅行の期間の塗り・予定の件数・予定の行の行き先）。純粋関数だけ（react-native を import しない）。
 */
import { continuingOn, groupEventsByDay, type TripEvent } from '../lib/proplus/trip-events-core';

export type CalendarTrip = { id: number; started_at?: string | null; ended_at?: string | null; created_at?: string | null };

export type CalendarCell = { dateKey: string; inMonth: boolean };

export type DayBand<T> = {
  trip: T;
  /** 旅行の本当の開始日・終了日だけ丸める（週の端・月の端・重なりで切れた端は、続きが在るので四角のまま） */
  roundStart: boolean;
  roundEnd: boolean;
  /** 右の升へ同じ旅行の帯が続く（升の隙間を埋める） */
  bridgeRight: boolean;
};

function realDateKey(value: string | null | undefined): string | null {
  const m = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:$|[ T])/.exec(value) : null;
  if (!m) return null;
  const key = `${m[1]}-${m[2]}-${m[3]}`;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return at.toISOString().slice(0, 10) === key ? key : null;
}

/** 開始日と終了日が両方実在し、開始 ≤ 終了の時だけ */
export function tripSpan(trip: CalendarTrip): { from: string; to: string } | null {
  const from = realDateKey(trip.started_at);
  const to = realDateKey(trip.ended_at);
  return from !== null && to !== null && from <= to ? { from, to } : null;
}

/** 重なる日に勝つ順：使用中の旅行、次に新しい旅行 */
export function orderTrips<T extends CalendarTrip>(trips: Iterable<T>, activeTripId: number | null): T[] {
  return [...trips].sort(
    (a, b) =>
      Number(b.id === activeTripId) - Number(a.id === activeTripId) ||
      (b.created_at ?? '').localeCompare(a.created_at ?? '') ||
      b.id - a.id,
  );
}

/** 表示中の月の升ごとの帯。`cells` は週の始まりの順に 7 升で 1 行 */
export function calendarBands<T extends CalendarTrip>(
  cells: readonly CalendarCell[], trips: Iterable<T>, activeTripId: number | null,
): Map<string, DayBand<T>> {
  const spans = orderTrips(trips, activeTripId).flatMap((trip) => {
    const span = tripSpan(trip);
    return span === null ? [] : [{ trip, ...span }];
  });
  const owners = cells.map((c) => (c.inMonth ? spans.find((s) => s.from <= c.dateKey && c.dateKey <= s.to) : undefined));
  const out = new Map<string, DayBand<T>>();
  owners.forEach((owner, i) => {
    if (!owner) return;
    const { dateKey } = cells[i];
    out.set(dateKey, {
      trip: owner.trip,
      roundStart: dateKey === owner.from,
      roundEnd: dateKey === owner.to,
      bridgeRight: i % 7 !== 6 && owners[i + 1]?.trip.id === owner.trip.id,
    });
  });
  return out;
}

/** 凡例の色にする旅行：この月に塗った中の使用中の旅行、無ければ最初に塗った旅行。塗りが無ければ null */
export function legendTrip<T extends CalendarTrip>(bands: ReadonlyMap<string, DayBand<T>>, activeTripId: number | null): T | null {
  const painted = [...bands.values()].map((b) => b.trip);
  return painted.find((t) => t.id === activeTripId) ?? painted[0] ?? null;
}

/**
 * 日ごとの予定（値は 1 件につきその予定の旅行 id）。数え方は旅のしおりの日ごとの画面と同じ：その日に始まる予定と、その日に続いている予定。
 * 消した予定は数えない。予定の無い日は入れない
 */
export function planTripIdsByDay(events: readonly TripEvent[], dateKeys: readonly string[]): Map<string, number[]> {
  const starting = new Map(groupEventsByDay([...events]).map((d) => [d.date, d.events]));
  const out = new Map<string, number[]>();
  for (const date of dateKeys) {
    const list = [...(starting.get(date) ?? []), ...continuingOn(events, date)];
    if (list.length > 0) out.set(date, list.map((e) => e.tripId));
  }
  return out;
}

/**
 * 予定の行から旅のしおりへ渡す値。しおりは `tripId` が無ければ使用中の旅行を出すので、
 * その日の予定が使用中の旅行に無い時だけ、予定の在る旅行の `tripId` を足す
 */
export function planDayParams<T extends CalendarTrip>(
  date: string, tripIds: readonly number[], trips: Iterable<T>, activeTripId: number | null,
): { date: string; tripId?: string } {
  if (activeTripId !== null && tripIds.includes(activeTripId)) return { date };
  const id = orderTrips(trips, activeTripId).find((t) => tripIds.includes(t.id))?.id ?? tripIds[0];
  return id === undefined ? { date } : { date, tripId: String(id) };
}
