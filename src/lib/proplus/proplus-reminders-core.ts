/**
 * PP-03 リマインダーの操作と鳴る時刻（純粋関数）。設計書 §5-2 の `Reminder`・§5-4。削除は論理削除。
 *
 * - 鳴る時刻は `localToDate`（`trip-events-core.ts`：夏時間の無い時刻は直後へ・重なる時刻は早い方）で絶対時刻にする。
 *   相対は「予定の開始の `offsetMinutes` 分前」（`target.type === 'event'` の時だけ）、絶対は「現地の壁時計 + IANA の時刻帯」
 * - **OS の通知の ID は持たない**（端末ごとに違う。予約の管理は `planNotifications`）
 * - **完了の欄の時刻**（`doneChangedAt`）を変えるのは `setReminderDone`（完了・戻す）だけ。題名・時刻など他の欄の変更
 *   （`updateReminder`）は欄の時刻を変えず `updatedAt` だけ変える（§5-5 の競合の規則の前提）
 * - **鳴るか**の判定は `isReminderActive` の1つ（通知の予約 `planNotifications`・ウィジェットの射影 `buildWidgetSnapshot` の両方が使う）。
 *   対象（予定・持ち物/買い物の項目）が生きていない時、対象の項目がチェック済みの時は、相対・絶対のどちらでも鳴らさない・出さない（行は残す。
 *   対象が生き返る・チェックを外すと、また出る）
 * - 行は `...cur` で作り直す（知らない欄を落とさない）。`target`・`trigger` は入力をそのまま持たず、知っている欄だけで作り直す
 * - 文言を作らない（失敗は `ProPlusIssue`）
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

import { isValidTimeZone, localToDate, parseLocal } from './trip-events-core';
import {
  canonTarget, canonTrigger, exceedsMaxChars, fail, hasRowId, isLive, noNegZero, trimmed,
  type ProPlusIssue, type ProPlusStateV2, type Reminder, type ReminderTarget, type ReminderTrigger, type V2Result,
} from './proplus-v2-core';
import type { Clock } from './proplus-store-core';

export type ReminderInput = {
  tripId: number;
  target: ReminderTarget;
  title: string;
  trigger: ReminderTrigger;
  enabled?: boolean;
};

function validate(s: ProPlusStateV2, tripId: number, v: { target: ReminderTarget; title: string; trigger: ReminderTrigger }): ProPlusIssue[] {
  const issues: ProPlusIssue[] = [];
  const title = trimmed(v.title);
  if (title === '') issues.push({ code: 'reminder.titleRequired' });
  else if (exceedsMaxChars(title, PROPLUS_LIMITS.reminderTitleMax)) issues.push({ code: 'reminder.titleTooLong', params: { max: PROPLUS_LIMITS.reminderTitleMax } });

  const t = v.target;
  if (t?.type === 'event') {
    const ev = s.events.find((e) => e.id === t.eventId && isLive(e));
    if (!ev) issues.push({ code: 'reminder.targetNotFound' });
    else if (ev.tripId !== tripId) issues.push({ code: 'reminder.targetTripMismatch' });
  } else if (t?.type === 'listItem') {
    const it = s.listItems.find((i) => i.id === t.listItemId && isLive(i));
    if (!it) issues.push({ code: 'reminder.targetNotFound' });
    else if (it.tripId !== null && it.tripId !== tripId) issues.push({ code: 'reminder.targetTripMismatch' });
  } else if (t?.type !== 'none') {
    issues.push({ code: 'reminder.targetNotFound' });
  }

  const g = v.trigger;
  if (g?.kind === 'relative') {
    if (t?.type !== 'event') issues.push({ code: 'reminder.relativeNeedsEvent' });
    if (!Number.isInteger(g.offsetMinutes) || g.offsetMinutes < 0 || g.offsetMinutes > PROPLUS_LIMITS.reminderOffsetMaxMinutes) {
      issues.push({ code: 'reminder.offsetInvalid', params: { max: PROPLUS_LIMITS.reminderOffsetMaxMinutes } });
    }
  } else if (g?.kind === 'absolute') {
    if (typeof g.atLocal !== 'string' || !parseLocal(g.atLocal, false)) issues.push({ code: 'reminder.atLocalInvalid' });
    if (typeof g.tz !== 'string' || !isValidTimeZone(g.tz)) issues.push({ code: 'reminder.tzInvalid' });
  } else {
    issues.push({ code: 'reminder.triggerInvalid' });
  }
  return issues;
}

export function addReminder(s: ProPlusStateV2, input: ReminderInput, clock: Clock): V2Result<Reminder> {
  if (typeof input.tripId !== 'number' || !Number.isFinite(input.tripId)) return fail('reminder.tripInvalid');
  const tripId = noNegZero(input.tripId);
  const issues = validate(s, tripId, input);
  if (issues.length) return fail(...issues);
  const id = clock.newId();
  if (typeof id !== 'string' || hasRowId(s.reminders, id)) return fail('reminder.idDuplicate');
  const now = clock.now();
  const r: Reminder = {
    id, createdAt: now, updatedAt: now, deletedAt: null,
    tripId, target: canonTarget(input.target), title: trimmed(input.title), trigger: canonTrigger(input.trigger),
    enabled: typeof input.enabled === 'boolean' ? input.enabled : true, doneAt: null, doneChangedAt: null,
  };
  return { ok: true, state: { ...s, reminders: [...s.reminders, r] }, value: r };
}

/** 対象・題名・時刻・有効/無効を変える。旅行は付け替えない。**完了の欄（`doneAt`・`doneChangedAt`）は変えない** */
export function updateReminder(
  s: ProPlusStateV2, id: string, input: Partial<Pick<ReminderInput, 'target' | 'title' | 'trigger' | 'enabled'>>, clock: Clock,
): V2Result<Reminder> {
  const cur = s.reminders.find((r) => r.id === id && isLive(r));
  if (!cur) return fail('reminder.notFound');
  const merged = { target: input.target ?? cur.target, title: input.title ?? cur.title, trigger: input.trigger ?? cur.trigger };
  const issues = validate(s, cur.tripId, merged);
  if (issues.length) return fail(...issues);
  // 入力で渡された `target`・`trigger` は知っている欄だけで作り直す。渡されなければ今の値（知らない欄ごと）のまま
  const next: Reminder = {
    ...cur,
    target: input.target ? canonTarget(input.target) : cur.target,
    trigger: input.trigger ? canonTrigger(input.trigger) : cur.trigger,
    title: trimmed(merged.title),
    enabled: typeof input.enabled === 'boolean' ? input.enabled : cur.enabled,
    updatedAt: clock.now(),
  };
  return { ok: true, state: { ...s, reminders: s.reminders.map((r) => (r === cur ? next : r)) }, value: next };
}

/**
 * iPhone の画面での完了・完了を戻す。**欄の時刻（`doneChangedAt`）も今の時刻にする**（Watch の操作との競合の規則：§5-5）。
 * 戻すと通知は次の予約し直しで戻る（`planNotifications`）。
 */
export function setReminderDone(s: ProPlusStateV2, id: string, done: boolean, clock: Clock): V2Result<Reminder> {
  const cur = s.reminders.find((r) => r.id === id && isLive(r));
  if (!cur) return fail('reminder.notFound');
  const now = clock.now();
  const next: Reminder = { ...cur, doneAt: done === true ? now : null, doneChangedAt: now, updatedAt: now };
  return { ok: true, state: { ...s, reminders: s.reminders.map((r) => (r === cur ? next : r)) }, value: next };
}

export function deleteReminder(s: ProPlusStateV2, id: string, clock: Clock): V2Result<null> {
  const cur = s.reminders.find((r) => r.id === id && isLive(r));
  if (!cur) return fail('reminder.notFound');
  const now = clock.now();
  return { ok: true, state: { ...s, reminders: s.reminders.map((r) => (r === cur ? { ...r, deletedAt: now, updatedAt: now } : r)) }, value: null };
}

/** 対象（予定・持ち物/買い物の項目）が生きているか。対象なし（`none`）は常に真 */
export function targetAlive(s: Pick<ProPlusStateV2, 'events' | 'listItems'>, t: ReminderTarget): boolean {
  if (t.type === 'event') return s.events.some((e) => e.id === t.eventId && isLive(e));
  if (t.type === 'listItem') return (s.listItems ?? []).some((i) => i.id === t.listItemId && isLive(i));
  return true;
}

/**
 * **このリマインダーは鳴るか**（通知の予約と射影の両方が使う、鳴るかの判定の1つ）。次を全部満たす時だけ真：
 * 生きている・`enabled`・未完了（`doneAt` が null）・対象が生きている（予定・持ち物/買い物の項目が論理削除されていない。対象なしは常に可）・
 * 対象が持ち物/買い物の項目なら、その項目がチェック済みでない。相対・絶対のどちらも同じ（絶対の時刻でも、対象が消えれば鳴らさない）。
 * 偽でも行は残す（対象が生き返る・チェックを外すと、また真になる）。時刻の判定は `reminderFireAt`（ここでは見ない）。
 */
export function isReminderActive(s: Pick<ProPlusStateV2, 'events' | 'listItems'>, r: Reminder): boolean {
  if (!isLive(r) || !r.enabled || r.doneAt !== null) return false;
  if (!targetAlive(s, r.target)) return false;
  if (r.target.type === 'listItem') {
    const id = r.target.listItemId;
    const item = (s.listItems ?? []).find((i) => i.id === id && isLive(i));
    if (item && item.checked) return false;
  }
  return true;
}

/**
 * 鳴る時刻（絶対時刻）。相対：対象の予定が生きていて、開始を絶対時刻にできる時だけ（開始の `offsetMinutes` 分前）。
 * 絶対：`atLocal` を `tz` で絶対時刻にしたもの。求められない時（対象の予定・項目が無い・消えた・時刻が不正）は null
 * （対象が消えたリマインダーの時刻は、絶対でも null）。チェック済み・完了・無効は `isReminderActive` の側で見る。
 */
export function reminderFireAt(s: Pick<ProPlusStateV2, 'events'> & Partial<Pick<ProPlusStateV2, 'listItems'>>, r: Pick<Reminder, 'target' | 'trigger'>): Date | null {
  if (!targetAlive({ events: s.events, listItems: s.listItems ?? [] }, r.target)) return null;
  const g = r.trigger;
  if (g.kind === 'absolute') return localToDate(g.atLocal, g.tz, false);
  if (r.target.type !== 'event') return null;
  const eventId = r.target.eventId;
  const ev = s.events.find((e) => e.id === eventId && isLive(e));
  if (!ev) return null;
  const start = localToDate(ev.startsLocal, ev.tz, ev.allDay);
  return start ? new Date(start.getTime() - g.offsetMinutes * 60_000) : null;
}
