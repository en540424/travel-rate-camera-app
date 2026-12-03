/**
 * PP-03 リマインダーの通知の予約の計画（純粋関数）。設計書 §5-4・INV-18・INV-23。
 *
 * 純粋関数 `planNotifications` が「あるべき予約の集合」を作り、端末に予約済みの控え（kv `proplus_notifications_v1`：
 * `{ [reminderId]: { osId, fireAt } }`）との**差だけ**を返す。OS の呼び出し（`scheduleNotificationAsync` など）は W-16b。
 *
 * 判定の順（上から。最初に当たったものを返す）：
 * 1. アクセスが `full` でない → **全部取り消す**（`cancel_all`。読み込みの状態に依らない。INV-18）。データは消さない
 * 2. 読み込みが `ok` でない（`empty`・`blocked`・読み込み中） → **何もしない**（`keep`。予約をそのままにし、kv も書かない。INV-23）。
 *    空の状態との差分を取ると、利用者が作ったリマインダーの予約を全部取り消してしまう
 * 3. `ok` → あるべき集合を作り、差分（取り消し・予約）を返す（`sync`）
 *
 * あるべき集合：これから `notificationWindowDays` 日以内に鳴る、`isReminderActive` が真のリマインダー（生きている・`enabled`・`doneAt` が無い・
 * 対象の予定/項目が生きている・対象の項目がチェック済みでない。**相対・絶対のどちらも**）のうち、早い順に `notificationMaxScheduled` 件まで。
 * 行は残るので、対象が生き返る・チェックを外すと次の予約し直しで戻る。
 * 通知の文：リマインダーの `title` と、対象の予定の名前（利用者の入力のまま。翻訳の内容は入れない）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { ProPlusAccess } from './proplus-access-core';

import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import { isLive, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';

/** 端末に予約済みの控え（kv `proplus_notifications_v1` の値の1件）。`sig` は通知の文の指紋（無ければ時刻だけで比べる） */
export type ScheduledEntry = { osId: string; fireAt: string; sig?: string };
export type ScheduledMap = Readonly<Record<string, ScheduledEntry>>;

export type DesiredNotification = {
  reminderId: string;
  /** UTC ISO 8601 */
  fireAt: string;
  title: string;
  /** 対象の予定の名前（予定のリマインダーの時だけ） */
  eventTitle: string | null;
  sig: string;
};

export type NotificationCancel = { reminderId: string; osId: string };

export type NotificationPlan =
  | { kind: 'keep' }
  | { kind: 'cancel_all'; cancel: NotificationCancel[] }
  | { kind: 'sync'; cancel: NotificationCancel[]; schedule: DesiredNotification[]; desired: DesiredNotification[] };

/** あるべき予約の集合（`ok` で `full` の時の中身。単独でも使える） */
export function desiredNotifications(state: ProPlusStateV2, now: Date): DesiredNotification[] {
  const nowMs = now.getTime();
  const endMs = nowMs + PROPLUS_LIMITS.notificationWindowDays * 86_400_000;
  const out: (DesiredNotification & { ms: number })[] = [];
  for (const r of state.reminders) {
    if (!isReminderActive(state, r)) continue; // 鳴るかの判定は1つ（生きている・有効・未完了・対象が生きている・対象の項目がチェック済みでない）
    const fire = reminderFireAt(state, r);
    if (!fire) continue;
    const ms = fire.getTime();
    if (!(ms > nowMs && ms <= endMs)) continue;
    const ev = r.target.type === 'event' ? state.events.find((e) => e.id === (r.target as { eventId: string }).eventId && isLive(e)) : undefined;
    const eventTitle = ev ? ev.title : null;
    out.push({ reminderId: r.id, fireAt: fire.toISOString(), title: r.title, eventTitle, sig: JSON.stringify([r.title, eventTitle]), ms });
  }
  out.sort((a, b) => a.ms - b.ms || a.reminderId.localeCompare(b.reminderId));
  return out.slice(0, PROPLUS_LIMITS.notificationMaxScheduled).map((d) => ({
    reminderId: d.reminderId, fireAt: d.fireAt, title: d.title, eventTitle: d.eventTitle, sig: d.sig,
  }));
}

function cancelAll(scheduled: ScheduledMap): NotificationCancel[] {
  return Object.keys(scheduled).sort().map((reminderId) => ({ reminderId, osId: scheduled[reminderId].osId }));
}

export function planNotifications(input: {
  state: ProPlusStateV2;
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  now: Date;
  scheduled: ScheduledMap;
}): NotificationPlan {
  const { state, access, loadStatus, now, scheduled } = input;
  if (access !== 'full') return { kind: 'cancel_all', cancel: cancelAll(scheduled) };
  if (loadStatus.status !== 'ok') return { kind: 'keep' };

  const desired = desiredNotifications(state, now);
  const want = new Map(desired.map((d) => [d.reminderId, d]));
  const cancel: NotificationCancel[] = [];
  const kept = new Set<string>();
  for (const reminderId of Object.keys(scheduled).sort()) {
    const cur = scheduled[reminderId];
    const w = want.get(reminderId);
    const same = w !== undefined && Date.parse(cur.fireAt) === Date.parse(w.fireAt) && (cur.sig === undefined || cur.sig === w.sig);
    if (same) kept.add(reminderId);
    else cancel.push({ reminderId, osId: cur.osId });
  }
  return { kind: 'sync', cancel, schedule: desired.filter((d) => !kept.has(d.reminderId)), desired };
}
