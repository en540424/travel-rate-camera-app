/**
 * 予定の画面の「日ごとの流れ」（PP-02。設計書 design/pp01-hub-screen-and-pp02-day-flow-design-2026-12.md §3）。純粋関数。
 * 値の決め（空き・その日のリマインダー・門）は `buildDayDigest` のまま。ここは、選んだ日の「続いている予定・終日・時刻の流れ」を描く順に並べるだけ。
 */
import { buildDayDigest, dayReminderZone, type HubPlusInput, type HubTripLoad, type HubTripRow } from './trip-hub-core';
import { endZone, eventRange, localToDate, wallTextAt, type TripEvent } from './trip-events-core';

/** この長さ以上の空きだけを出す */
export const DAY_GAP_MIN_MINUTES = 60;

export type DayFlowItem =
  | { kind: 'event'; event: TripEvent }
  /** `times` が null＝前の予定の終わりと次の予定の始まりの時刻帯が違う（時刻を出さない）。値は現地の壁時計 `YYYY-MM-DDTHH:mm` */
  | { kind: 'gap'; afterId: string; beforeId: string; minutes: number; times: { from: string; to: string } | null; endAssumed: boolean }
  /** `local` は `tz` の壁時計（予定に付いた物は予定の時刻帯、ほかは `DayFlow.tz`） */
  | { kind: 'reminder'; id: string; title: string; local: string; tz: string };

export type DayFlow = {
  /** その日の計算に使った時刻帯（`digest.tz`） */
  tz: string;
  continuing: readonly TripEvent[];
  allDay: readonly TripEvent[];
  timeline: readonly DayFlowItem[];
  remindersFailed: boolean;
};

/**
 * 予定の画面が開いている旅行を、要約の入力の形にする（旅行の行は読み直さない）。要約（`buildDayDigest`）が行から見るのは `id` と `archived_at`（終了の印）だけなので、
 * その 2 欄だけを持つ。全プランの部分・ハブの Pro+ の部分には使わない
 */
export function dayFlowTrip(tripId: number | null, ended: boolean): HubTripLoad {
  if (tripId === null) return { status: 'idle' };
  return { status: 'ready', tripId, row: { id: tripId, archived_at: ended ? 'ended' : null } as HubTripRow };
}

/** 画面が読んだ時計（ミリ秒）を、要約の入力の形にする（予定の画面は `Date` を組まない） */
export function dayFlowNow(nowMs: number): Date {
  return new Date(nowMs);
}

/** 同じ時刻は リマインダー → 予定 → 空き */
const RANK = { reminder: 0, event: 1, gap: 2 } as const;

/** 要約が開けない（読み込み中・止まっている・権利が無い・日付が読めない）時は null：画面は今までの行を出す */
export function buildScheduleDayFlow(input: HubPlusInput & { date: string }): DayFlow | null {
  const result = buildDayDigest(input);
  if (result.kind !== 'ready') return null;
  const { digest } = result;
  // id から予定を引く（要約の id はこの旅行の生きている予定だけ）。空きの前の予定は、前の日から続く予定のこともある
  const byId = new Map(input.state.events.map((e) => [e.id, e]));
  const pick = (ids: readonly string[]) => ids.flatMap((id) => byId.get(id) ?? []);
  const starting = pick(digest.events);
  const timed = starting.filter((e) => !e.allDay);

  const entries: { ms: number; item: DayFlowItem }[] = [];
  // 始まりが読めない予定も落とさない（最後に置く）
  for (const event of timed) entries.push({ ms: localToDate(event.startsLocal, event.tz)?.getTime() ?? Infinity, item: { kind: 'event', event } });

  for (const g of digest.gaps) {
    if (g.minutes < DAY_GAP_MIN_MINUTES) continue;
    const after = byId.get(g.afterId);
    const before = timed.find((e) => e.id === g.beforeId);
    if (!after || !before) continue;
    // 終わりが分からない予定は、仮の長さ（始まりの時刻帯）。壊れた終わりの時刻帯を使わない
    const range = eventRange(g.endAssumed ? { ...after, endsLocal: null } : after);
    if (!range) continue;
    const zone = g.endAssumed ? after.tz : endZone(after);
    const ms = range.end.getTime();
    const times = zone === before.tz ? { from: wallTextAt(ms, zone), to: before.startsLocal } : null;
    entries.push({ ms, item: { kind: 'gap', afterId: g.afterId, beforeId: g.beforeId, minutes: g.minutes, times, endAssumed: g.endAssumed } });
  }

  if (digest.reminders.state === 'ready') {
    for (const r of digest.reminders.value) {
      const row = input.state.reminders.find((x) => x.id === r.id);
      if (!row) continue;
      const ms = Date.parse(r.fireAt);
      const tz = dayReminderZone(input.state, row, digest.tz);
      entries.push({ ms, item: { kind: 'reminder', id: r.id, title: row.title, local: wallTextAt(ms, tz), tz } });
    }
  }

  // 同じ時刻・同じ種類は、入れた順（予定の画面の順）のまま
  entries.sort((a, b) => (a.ms === b.ms ? RANK[a.item.kind] - RANK[b.item.kind] : a.ms < b.ms ? -1 : 1));

  return {
    tz: digest.tz,
    continuing: pick(digest.continuing),
    allDay: starting.filter((e) => e.allDay),
    timeline: entries.map((x) => x.item),
    remindersFailed: digest.reminders.state === 'failed',
  };
}
