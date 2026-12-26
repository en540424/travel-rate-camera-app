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
 * あるべき集合：これから鳴る（何日先でも。H-X87）、`isReminderActive` が真のリマインダー（生きている・`enabled`・`doneAt` が無い・
 * 対象の予定/項目が生きている・対象の項目がチェック済みでない。**相対・絶対のどちらも**）のうち、**終了した旅行（`endedTripIds`。H-X25）のものを除いて**、
 * 早い順に `notificationMaxScheduled` 件まで（終了した旅行のものは枠を使わない）。
 * 行は残るので、対象が生き返る・チェックを外す・旅行を再開する（アーカイブを戻す）と次の予約し直しで戻る。終了した旅行のものを予約済みなら、次の計画で取り消す。
 *
 * 【W-16b・5-B への申し送り（H-X25）】
 * - W-16b で OS の予約へ結線する時は、`endedTripIds` を DB の `archived_at IS NOT NULL` から作って渡し、**「DB でアーカイブ済みの旅行のリマインダーは予約されない」を振る舞いで確かめる**こと。
 *   今の「集合を空で渡さない」の検査は文字の形だけ（別名の定数・変数ですり抜けられる）。型は「渡し忘れ」を止めるだけで、「空を渡す」は止めない。
 * - 旅行を終了（アーカイブ）・再開（復元）した直後に、計画を作り直す契機を足すこと（今は旅行の終了・再開の処理は計画を呼ばない。次に計画を呼ぶまで、予約は古い集合のまま）。
 * 通知の文：リマインダーの `title` と、対象の予定の名前（利用者の入力のまま。翻訳の内容は入れない）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { ProPlusAccess } from './proplus-access-core';

import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import { isLive, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';

/**
 * 通知の文の指紋。OS の予約の `content.data` と対応表に置くので、題名・予定の名前そのものは入れない（FNV-1a を2本。偽装を防ぐ物ではなく、変化を見分けるだけ）
 */
function textSig(title: string, eventTitle: string | null): string {
  const text = JSON.stringify([title, eventTitle]);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
  }
  return `${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}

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
  /** `moved`：枠（`desired`）の外に在り、予約済みの時刻・文が古い物（今の中身）。取り消せなかった時に、同じ番号で置き換えるために使う。無ければ項目ごと無い */
  | { kind: 'sync'; cancel: NotificationCancel[]; schedule: DesiredNotification[]; desired: DesiredNotification[]; moved?: DesiredNotification[] };

/**
 * あるべき予約の集合（`ok` で `full` の時の中身。単独でも使える）。
 * `endedTripIds`：終了した（アーカイブ済み）旅行の id（DB の `archived_at IS NOT NULL`。H-X25）。**必須**（渡し忘れを型で止める）。
 * その旅行のリマインダーは、枠（`notificationMaxScheduled` 件）に数える前に除く。旅行を再開（アーカイブを戻す）して集合から外せば、次の計画で戻る
 */
export function desiredNotifications(state: ProPlusStateV2, now: Date, endedTripIds: ReadonlySet<number>): DesiredNotification[] {
  return upcomingNotifications(state, now, endedTripIds).slice(0, PROPLUS_LIMITS.notificationMaxScheduled);
}

/** 件数で切る前の全部（早い順）。画面が「まだ予約していない件数」を数えるのにも使う */
export function upcomingNotifications(state: ProPlusStateV2, now: Date, endedTripIds: ReadonlySet<number>): DesiredNotification[] {
  const nowMs = now.getTime();
  const out: (DesiredNotification & { ms: number })[] = [];
  for (const r of state.reminders) {
    if (endedTripIds.has(r.tripId)) continue; // 終了した旅行のリマインダーは鳴らさない（H-X25）。`isReminderActive` は旅行の状態を知らない（DB にある）ので別に除く。行は残す
    if (!isReminderActive(state, r)) continue; // 鳴るかの判定は1つ（生きている・有効・未完了・対象が生きている・対象の項目がチェック済みでない）
    const fire = reminderFireAt(state, r);
    if (!fire) continue;
    const ms = fire.getTime();
    if (!(ms > nowMs)) continue; // 過ぎた時刻と、時刻にならない値（NaN）はここで除く
    const ev = r.target.type === 'event' ? state.events.find((e) => e.id === (r.target as { eventId: string }).eventId && isLive(e)) : undefined;
    const eventTitle = ev ? ev.title ?? '' : null;
    out.push({ reminderId: r.id, fireAt: fire.toISOString(), title: r.title, eventTitle, sig: textSig(r.title, eventTitle), ms });
  }
  out.sort((a, b) => a.ms - b.ms || a.reminderId.localeCompare(b.reminderId));
  return out.map((d) => ({
    reminderId: d.reminderId, fireAt: d.fireAt, title: d.title, eventTitle: d.eventTitle, sig: d.sig,
  }));
}

function cancelAll(scheduled: ScheduledMap): NotificationCancel[] {
  return Object.keys(scheduled).sort().map((reminderId) => ({ reminderId, osId: scheduled[reminderId].osId }));
}

/**
 * 計画の種類を、**旅行の状態（終了した旅行の集合）を見ずに**決める（上の判定の 1・2・3。`planNotifications` が使う唯一の決め）。
 * 画面の「次に鳴る」は、終了した旅行の id がまだ分からない間も、`cancel_all`（鳴らない案内）・`keep`（何も出さない）は今まで通りに決めたい
 * （集合が要るのは `sync` の道だけ）ので、同じ決めをここから使う（別に書き写さない）
 */
export function notificationPlanKind(access: ProPlusAccess, loadStatus: ProPlusLoadStatus): NotificationPlan['kind'] {
  if (access !== 'full') return 'cancel_all';
  if (loadStatus.status !== 'ok') return 'keep';
  return 'sync';
}

export function planNotifications(input: {
  state: ProPlusStateV2;
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  now: Date;
  scheduled: ScheduledMap;
  /** 終了した（アーカイブ済み）旅行の id（H-X25）。**必須**。`sync` の時だけ使う（`full` でない・`ok` でない時の `cancel_all`・`keep` は旅行の状態に依らない） */
  endedTripIds: ReadonlySet<number>;
}): NotificationPlan {
  const { state, access, loadStatus, now, scheduled, endedTripIds } = input;
  const kind = notificationPlanKind(access, loadStatus);
  if (kind === 'cancel_all') return { kind: 'cancel_all', cancel: cancelAll(scheduled) };
  if (kind === 'keep') return { kind: 'keep' };

  const desired = desiredNotifications(state, now, endedTripIds);
  const want = new Map(desired.map((d) => [d.reminderId, d]));
  const cancel: NotificationCancel[] = [];
  const kept = new Set<string>();
  const same = (cur: ScheduledEntry, w: DesiredNotification) => Date.parse(cur.fireAt) === Date.parse(w.fireAt) && (cur.sig === undefined || cur.sig === w.sig);
  for (const reminderId of Object.keys(scheduled).sort()) {
    const cur = scheduled[reminderId];
    const w = want.get(reminderId);
    if (w !== undefined && same(cur, w)) kept.add(reminderId);
    else cancel.push({ reminderId, osId: cur.osId });
  }
  const moved = upcomingNotifications(state, now, endedTripIds).slice(PROPLUS_LIMITS.notificationMaxScheduled).filter((d) => scheduled[d.reminderId] && !same(scheduled[d.reminderId], d));
  return { kind: 'sync', cancel, schedule: desired.filter((d) => !kept.has(d.reminderId)), desired, ...(moved.length > 0 ? { moved } : {}) };
}
