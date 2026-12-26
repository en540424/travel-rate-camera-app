/**
 * ウィジェットへ渡す射影（`widget-snapshot-v1.json` の中身）の純粋関数。設計書 world-data §5-5・INV-19・INV-23。
 * 射影の型の細部の正本は `design/pp12-16-widgets-watch-design-2026-12.md` §3-2〜§3-4。
 *
 * ■ W-12 の範囲
 * 外枠（版・`generatedAt`・`validUntil`・`access`・`locked`・`lockedReason`）・`quickLaunch`・中身（旅行・今日・予定・リマインダー・
 * 持ち物・買い物）まで。**`lang`・`variant`・`links`・`labels`・`timelineHints`・予定の `timeText`・`link`・分類の訳・大きさの上限と削り方・
 * Watch の `WatchContextV1`・`ack` の形は後の単位 AW-01**（`apple-projection-core.ts`）が、この上に足す。
 *
 * ■ 書く・書かないの規則（世界設計 §5-3 の表・pp12-16 §3-2）
 * - アクセスが `full` でない：**読み込みの状態に依らず** locked の射影を書く（中身の配列は空・`trip`・`today` は null・題名は1つも入れない）
 * - `full` で読み込みが `ok`：中身を書く
 * - `full` で読み込みが `empty`：**中身の配列が空で `locked: false` の射影を書く**（`validUntil` は `ok` の時と同じ決め方）。
 *   `empty` は「v1・v2 の本体・`.tmp`・`.bak` が全部無いことを確かめた時、または PX-06 の直後」だけで、データが無いと分かっている状態なので、
 *   前の射影（消したはずの題名）を残さない。読み取りの失敗は必ず `blocked`（下）。`state` に何が入っていても使わない
 * - `full` で読み込みが `blocked`・読み込み中：**書かない**（前の射影を残す。読めないデータを空で上書きしない：INV-23）
 * `locked` は権限（`access !== 'full'`）だけで決める。
 *
 * ■ 入れないもの（INV-19）
 * 金額・レート・記録（`conversion_history`）・写真・添付・位置の座標・旅行メモ（PP-04）・AI の内容・利用者 ID・場所・予定のメモ・持ち物のメモ。
 */
import { APPLE_COMPANION } from '@/config/apple-companion';

import type { ProPlusAccess } from './proplus-access-core';
import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import { endZone, eventRange, hasUsableEnd, localToDate } from './trip-events-core';
import { EMPTY_PROPLUS_STATE_V2, isLive, type ListItem, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';

export const PROJECTION_VERSION = 1 as const;
export type ProjectionLocked = 'none' | 'not_proplus' | 'expired_view_only' | 'hidden';

export type ProjEvent = {
  id: string;
  title: string;
  /** UTC ISO（終日は旅行先のその日の 0:00） */
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  /** 旅行先の日付 `YYYY-MM-DD` */
  dateLocal: string;
  tz: string;
};

export type ProjReminder = { id: string; title: string; fireAt: string; done: boolean; eventId: string | null };

export type ProjListItem = {
  id: string;
  title: string;
  listKind: 'packing' | 'shopping';
  checked: boolean;
  /** 持ち物は固定のキー・買い物は自由な文字（利用者の入力のまま）。訳は AW-01 */
  category: string | null;
  phase: 'before_departure' | 'before_return' | null;
  tripId: number | null;
};

export type ProjList = { items: ProjListItem[]; total: number; unchecked: number };

export type WidgetSnapshotV1 = {
  version: typeof PROJECTION_VERSION;
  kind: 'widget';
  generatedAt: string;
  /** locked の時は null。受け手はこの時刻を過ぎたら locked として扱う */
  validUntil: string | null;
  access: ProPlusAccess;
  locked: boolean;
  lockedReason: ProjectionLocked;
  /** PP-12-A クイック起動は全プランで使える（行き先の画面だけ） */
  quickLaunch: true;
  trip: { id: number; name: string } | null;
  today: { dateLocal: string; tz: string } | null;
  events: ProjEvent[];
  reminders: ProjReminder[];
  packing: ProjList;
  shopping: ProjList;
};

export type ProjectionWriteMode = 'locked' | 'content' | 'empty' | 'skip';

/**
 * 射影を書くか：`locked`（権限なし・読み込みに依らず）／`content`（`full` で `ok`）／`empty`（`full` で `empty`：中身が空で `locked: false` の射影）／
 * `skip`（`full` で `blocked`・読み込み中：前の射影を残す）。PX-06 の手順の射影の書き方も、いつも `locked` ではなくこの関数に従う
 */
export function projectionWriteMode(access: ProPlusAccess, loadStatus: ProPlusLoadStatus): ProjectionWriteMode {
  if (access !== 'full') return 'locked';
  if (loadStatus.status === 'ok') return 'content';
  return loadStatus.status === 'empty' ? 'empty' : 'skip';
}

export function lockedReasonOf(access: ProPlusAccess): ProjectionLocked {
  switch (access) {
    case 'full': return 'none';
    case 'upsell': return 'not_proplus';
    case 'read_only': return 'expired_view_only';
    case 'hidden': return 'hidden';
  }
}

const EMPTY_LIST = (): ProjList => ({ items: [], total: 0, unchecked: 0 });

/** 使用中の旅行（射影の `trip`）。名前は利用者の入力のまま */
export type ProjectionTrip = { id: number; name: string };

export type WidgetSnapshotInput = {
  state: ProPlusStateV2;
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  now: Date;
  /** 使用中の旅行。無ければ null（日常の買い物リストだけ出る） */
  trip: ProjectionTrip | null;
  /** 「今日」を決める旅行先の IANA 時刻帯。読めない・無ければ UTC */
  tz: string | null;
  /** 権利の期限（RevenueCat の `expirationDate`）。今より後の時だけ `validUntil` に効く。無い・過去なら無視 */
  entitlementExpiresAt?: string | null;
  /**
   * 終了した（アーカイブ済み）旅行の id（DB の `archived_at IS NOT NULL`。H-X25）。**必須**（渡し忘れを型で止める）。
   * その旅行のリマインダーは鳴らないので、「次のリマインダー」にも出さない（通知の予約 `planNotifications` と同じ規則）。`trip` がある時だけ使う
   */
  endedTripIds: ReadonlySet<number>;
};

export type WidgetSnapshotResult = { write: false; reason: 'load_not_ok' } | { write: true; snapshot: WidgetSnapshotV1 };

/** `tz` の壁時計の日付（`YYYY-MM-DD`）。ウィジェットの「今日」と、予定の画面の「今日」（`schedule-nav-core.ts`）が同じ式を使う */
export function localDateIn(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

function nextDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function toProjItem(i: ListItem): ProjListItem {
  return { id: i.id, title: i.title, listKind: i.listKind, checked: i.checked, category: i.category, phase: i.phase, tripId: i.tripId };
}

function projList(rows: ListItem[], max: number): ProjList {
  const live = rows.filter(isLive);
  const sorted = live.sort((a, b) => Number(a.checked) - Number(b.checked) || a.sortKey - b.sortKey || a.id.localeCompare(b.id));
  return { items: sorted.slice(0, max).map(toProjItem), total: live.length, unchecked: live.filter((i) => !i.checked).length };
}

/** `validUntil`：権利の期限が今より後なら `min(期限, 作った時刻 + 日数)`、それ以外は `作った時刻 + 日数`（pp12-16 §3-4） */
export function projectionValidUntil(now: Date, entitlementExpiresAt?: string | null): string {
  const cap = now.getTime() + APPLE_COMPANION.projectionMaxAgeDays * 86_400_000;
  const e = entitlementExpiresAt ? Date.parse(entitlementExpiresAt) : NaN;
  const until = !Number.isNaN(e) && e > now.getTime() ? Math.min(e, cap) : cap;
  return new Date(until).toISOString();
}

export function buildWidgetSnapshot(input: WidgetSnapshotInput): WidgetSnapshotResult {
  const { access, loadStatus, now } = input;
  const mode = projectionWriteMode(access, loadStatus);
  // `empty`：データが無いと分かっている。渡された `state` は使わず、空の状態の `ok` の射影と同じものを作る（配列は空・`trip`・`today`・`validUntil` は `ok` と同じ決め方）
  const state = mode === 'empty' ? EMPTY_PROPLUS_STATE_V2 : input.state;
  if (mode === 'skip') return { write: false, reason: 'load_not_ok' };

  const envelope = {
    version: PROJECTION_VERSION, kind: 'widget' as const, generatedAt: now.toISOString(), access,
    locked: access !== 'full', lockedReason: lockedReasonOf(access), quickLaunch: true as const,
  };
  if (mode === 'locked') {
    return {
      write: true,
      snapshot: { ...envelope, validUntil: null, trip: null, today: null, events: [], reminders: [], packing: EMPTY_LIST(), shopping: EMPTY_LIST() },
    };
  }

  const tz = input.tz && isValidTz(input.tz) ? input.tz : 'UTC';
  const dateLocal = localDateIn(now.getTime(), tz);
  const dayStart = localToDate(`${dateLocal}T00:00`, tz)?.getTime() ?? now.getTime();
  const dayEnd = localToDate(`${nextDate(dateLocal)}T00:00`, tz)?.getTime() ?? dayStart + 86_400_000;
  const trip = input.trip;

  const events: ProjEvent[] = [];
  const reminders: ProjReminder[] = [];
  let packing = EMPTY_LIST();
  if (trip) {
    const all = state.events
      .filter((e) => isLive(e) && e.tripId === trip.id)
      .map((e) => ({ e, r: eventRange(e) }))
      .filter((x): x is { e: typeof x.e; r: NonNullable<typeof x.r> } => x.r !== null && x.r.start.getTime() >= dayStart)
      .sort((a, b) => a.r.start.getTime() - b.r.start.getTime() || a.e.id.localeCompare(b.e.id));
    const evs = all.slice(0, APPLE_COMPANION.widgetMaxEvents);
    // 先頭の上限まで全部が始まっている時は、次の予定を足す（H-X82 ⑧）。落とすのは終わった物のいちばん古い 1 件（進行中の予定を残す。全部が進行中なら先頭）。
    // 落とすのは始まった予定だけなので、後の日の一覧は欠けない
    const next = all.find((x) => x.r.start.getTime() > now.getTime());
    if (next && !evs.includes(next)) {
      evs.splice(Math.max(0, evs.findIndex((x) => x.r.end.getTime() <= now.getTime())), 1);
      evs.push(next);
    }
    for (const { e, r } of evs) {
      const startsAt = r.start.toISOString();
      const endsAt = e.endsLocal && hasUsableEnd(e) ? (localToDate(e.endsLocal, endZone(e), e.allDay)?.toISOString() ?? null) : null;
      events.push({
        id: e.id, title: e.title ?? '', startsAt,
        // 夏時間で無い時刻の始まりは先の時刻へ進むので、終わりを始まりより前にしない（`eventRange` と同じ）
        endsAt: endsAt !== null && endsAt < startsAt ? startsAt : endsAt,
        allDay: e.allDay, dateLocal: e.startsLocal.slice(0, 10), tz: e.tz,
      });
    }
    const due = state.reminders
      .filter((r) => r.tripId === trip.id && isReminderActive(state, r)) // 鳴るかの判定は通知の予約と同じ1つ（対象が消えた・チェック済みは出さない）
      .filter((r) => !input.endedTripIds.has(r.tripId)) // 終了した旅行のリマインダーは鳴らさないので出さない（H-X25。通知の予約と同じ除外）
      .map((r) => ({ r, fire: reminderFireAt(state, r) }))
      .filter((x): x is { r: typeof x.r; fire: Date } => x.fire !== null && x.fire.getTime() >= dayStart && x.fire.getTime() < dayEnd)
      .sort((a, b) => a.fire.getTime() - b.fire.getTime() || a.r.id.localeCompare(b.r.id))
      .slice(0, APPLE_COMPANION.widgetMaxReminders);
    for (const { r, fire } of due) {
      reminders.push({ id: r.id, title: r.title, fireAt: fire.toISOString(), done: false, eventId: r.target.type === 'event' ? r.target.eventId : null });
    }
    packing = projList(state.listItems.filter((i) => i.listKind === 'packing' && i.tripId === trip.id), APPLE_COMPANION.widgetMaxListItems);
  }
  // 買い物は、使用中の旅行の分と、旅行に属さない日常のリストの分（旅行が無い時は日常の分だけ）
  const shopping = projList(
    state.listItems.filter((i) => i.listKind === 'shopping' && (i.tripId === null || (trip !== null && i.tripId === trip.id))),
    APPLE_COMPANION.widgetMaxListItems,
  );
  return {
    write: true,
    snapshot: {
      ...envelope, validUntil: projectionValidUntil(now, input.entitlementExpiresAt),
      trip: trip ? { id: trip.id, name: trip.name } : null, today: { dateLocal, tz },
      events, reminders, packing, shopping,
    },
  };
}

function isValidTz(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
