/**
 * PP-03 リマインダーの画面の純粋関数（W-16a。React・expo・辞書の値に依らない。`node --test` で検証）。
 * 設計書 §5-2（`Reminder`）・§5-4（通知の計画。**この画面は通知を予約しない**：W-16b）・§5-7（上限）・§6-2/§6-3（権限）・INV-14・INV-18・INV-23・INV-24・D-28・D-30。
 *
 * メモ・リストの画面（`notes-screen-core.ts`・`lists-screen-core.ts`）と同じ分け方：画面（`app/proplus/reminders*.tsx`）は薄く保ち、状態の決め・一覧の見せ方・
 * 鳴る時刻の見せ方・入力の検査・押せる範囲はすべてここへ置く。画面は `access === …` を書かない・`apply` の結果（`.ok`）を読まない（`screen-flow-core.ts` の `runApplyFlow` を通す）。
 * **書き込みを止めるのは store の入口**（`apply`・INV-24）で、ここの `editable` は表示を決めるだけ。
 *
 * 画面の状態（`resolveRemindersScreen`・上から順に最初に当たったもの）：
 * 1. `hidden` → 2. `loading`（アクセスより先）→ 3. `blocked`（`deleteIncomplete` も同じ扱い）→ 4. `upsell` → 5. 経路で開いた旅行の行の読み込み（`openedGate`：`loading`・`tripNotFound`）→ 6. `noTrip` → 7. `ready`
 *    （H-X25 5-B B3a：経路の引数 `tripId` で旅行を開いた時の 5。`opened-trip-core.ts`。`tripNotFound`＝形が違う・消えた・読めない旅行で、`noTrip`〈使用中の旅行が無い〉とは別。使用中の旅行へ落とさない）
 *    `ready` の操作は `editable`（権限の表 §6-2 の `reminder` の行と、store の入口の組の両方）の時だけ。保存の結果が分からない間（`saveUnknown`）は操作を出さず、理由の案内を出す。
 *
 * **鳴るか・いつ鳴るかは、データの核の `isReminderActive`・`reminderFireAt` のものをそのまま使う**（通知の予約 `planNotifications`・射影と判定が割れない：D-30）。
 * ここで作るのは、その結果の**理由の名前**と**表示用の時刻**だけ。核を変えない。
 * - 「次に鳴る時刻」は `planNotifications`（核）が返す「あるべき予約の集合」から作る。**`keep`（保存の結果が分からない間・削除の途中）は何も出さない**（空の一覧にも
 *   「全部取り消し」にもしない）。エンジンと同じく、`saveUnknown`・`deleteIncomplete` の間は `blocked(read_error)` を渡して計画を作る（`planForScreen`）
 * - 相対の時刻は「予定の開始の `offsetMinutes` **分前**（経過した分）」。「1日前」＝1440分前で、夏時間の切り替えをまたぐと、前の日の同じ壁時計の時刻にはならない（設計書の `offsetMinutes` のとおり）
 * - **終日の予定**は、設計書に決めが無い。核は「当日の現地 0:00 − 量」を鳴る時刻にする（`reminderFireAt`）ので、画面はそれと同じ時刻を出し（鳴らさないと言って予約と割れない）、
 *   行に「終日の予定のため当日の 0:00 が基準」の印を付け、**新しく相対のリマインダーの対象に選べなくする**（`reminderEventChoices`・`checkReminderDraft` の `allDayRelative`）
 * - 過ぎた時刻は、核が受け付けるので保存は止めず、行・プレビューに「過ぎています」を出す。上限は設計書の値（`PROPLUS_LIMITS`）だけ。内容が同じ重複は設計書に決めが無く、核も拒まない（id の重複だけ拒む）
 *
 * **対象が消えた・チェック済みのリマインダーを、画面が勝手に「対象なし」へ直さない**（メモ・リストの `normalize*` の型を写さない）。直すと、絶対の時刻のリマインダーが
 * 鳴り始めてしまう（D-28・D-30）。保存は、利用者が生きている対象を選び直すまで押せない。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { MessageKey } from '@/i18n';

import { NO_TRIP_MESSAGE_KEY } from './no-trip-guide-core';
import type { OpenedTripGate } from './opened-trip-core';
import type { ProPlusAccess } from './proplus-access-core';
import { listItemsOf } from './proplus-lists-core';
import { notificationPlanKind, planNotifications, upcomingNotifications, type NotificationPlan } from './proplus-notifications-core';
import { canApplyProPlusOp, proPlusCapability } from './proplus-permissions-core';
import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import {
  exceedsMaxChars, isLive, trimmed,
  type ListKind, type ProPlusBlockedReason, type ProPlusIssue, type ProPlusLoadStatus, type ProPlusStateV2, type Reminder, type ReminderTarget,
  type ReminderTrigger,
} from './proplus-v2-core';
import { isValidTimeZone, parseLocal, previousZoneChoices, type TripEvent } from './trip-events-core';
import type { TripNamesStatus } from './trip-names-core';

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

/** 利用者に出す操作の一式。`editable` の時だけ全部 true、そうでなければ全部 false（見るだけ） */
export type ReminderActions = { add: boolean; save: boolean; delete: boolean; done: boolean };
export const REMINDER_ACTIONS_ALL: ReminderActions = { add: true, save: true, delete: true, done: true };
export const REMINDER_ACTIONS_NONE: ReminderActions = { add: false, save: false, delete: false, done: false };

export type RemindersScreenInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  /** store の `deleteIncomplete`（PX-06 の途中。データを使わず・書かない） */
  deleteIncomplete: boolean;
  /** store の `saveUnknown`（直前の保存の結果が分からない。次の `load` が成功するまで書き込みを止めている） */
  saveUnknown: boolean;
  /** 一覧に出す旅行（無ければ null）。経路の引数 `tripId` で開いた時は、その旅行（`screenTripId`。形が違えば null）・引数が無ければ使用中の旅行 */
  tripId: number | null;
  /**
   * 経路で開いた旅行の行を読み終えたか（H-X25 5-B。`openedTripView().gate`）。省略＝`ready`（経路で旅行を開いていない。今まで通り）。
   * 追加・編集の画面の入力（`ReminderEditInput`）も同じ欄を持つが、編集の画面は追加の時だけ見る
   */
  openedGate?: OpenedTripGate;
};

/** 書き込みを止めている理由の案内（見るだけの案内〈AccessNotice〉とは別。メモ・リストと同じ文を使う） */
export type RemindersWriteNotice = 'saveUnknown';
export const REMINDERS_WRITE_NOTICE_KEYS: Record<RemindersWriteNotice, MessageKey> = { saveUnknown: 'proplus.notes.saveUnknown' };

type GateState = { kind: 'hidden' } | { kind: 'loading' } | { kind: 'blocked'; reason: ProPlusBlockedReason } | { kind: 'upsell' };

export type RemindersScreenState =
  | GateState
  /** 経路で開いた旅行が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip`（使用中の旅行が無い）とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** `editable`：権限の上で書ける人か（案内の文は変えない：`noTripMessageKey`。判定の順・値は今まで通り） */
  | { kind: 'noTrip'; editable: boolean }
  | { kind: 'ready'; tripId: number; editable: boolean; actions: ReminderActions; notice: RemindersWriteNotice | null };

/** 書き込める組か：権限の表（§6-2 の `reminder` の行）と store の入口の組（`canApplyProPlusOp`）の両方を満たし、PX-06 の途中でなく、保存の結果が分からない状態でもない時だけ */
export function canEditReminders(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, deleteIncomplete: boolean, saveUnknown: boolean): boolean {
  return !deleteIncomplete && !saveUnknown && proPlusCapability(access, 'reminder').edit && canApplyProPlusOp(access, loadStatus);
}

/** どの画面も最初に通る4つの状態（hidden → loading → blocked → upsell。**loading はアクセスより先**） */
export function resolveRemindersGate(i: Pick<RemindersScreenInput, 'access' | 'loadStatus' | 'deleteIncomplete'>): GateState | null {
  if (i.access === 'hidden') return { kind: 'hidden' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (i.access === 'upsell') return { kind: 'upsell' };
  return null;
}

export function resolveRemindersScreen(i: RemindersScreenInput): RemindersScreenState {
  const gate = resolveRemindersGate(i);
  if (gate) return gate;
  // 経路で開いた旅行の行を読んでいる間・見つからない旅行は、使用中の旅行が無い案内（noTrip）より先（形が違う引数は旅行なし〈null〉で来る）
  if (i.openedGate === 'loading') return { kind: 'loading' };
  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  if (i.tripId === null) return { kind: 'noTrip', editable: canEditReminders(i.access, i.loadStatus, i.deleteIncomplete, false) };
  const editable = canEditReminders(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);
  return { kind: 'ready', tripId: i.tripId, editable, actions: editable ? REMINDER_ACTIONS_ALL : REMINDER_ACTIONS_NONE, notice: i.saveUnknown ? 'saveUnknown' : null };
}

/**
 * 使用中の旅行が無い時の案内の文（H-X28 3-A：「進行中（使用中）の旅行がありません。」）。書ける人にも見るだけの人にも同じ文（旅行を選んだ後に何ができるかは言わない）なので、
 * `editable` は文を変えない（以前は「書けます」「表示されます」を言い分けていた。署名と呼び出しは残す）。文のキーは `no-trip-guide-core.ts` と同じ
 */
export function noTripMessageKey(_editable: boolean): MessageKey {
  return NO_TRIP_MESSAGE_KEY;
}

/**
 * 編集の画面の状態。`reminderId` を渡した時にリマインダーが無い（削除された・別の端末で消えた・形の壊れた id）なら、空の追加フォームにせず `notFound`。
 * `deleting`：このリマインダーの削除を保存している最中（保存の途中で一度「無い」状態になり、失敗すると戻る。フォームを畳まず、削除済みの行も同じものとして扱う）
 */
export type ReminderEditInput = RemindersScreenInput & {
  reminderId: string | null; reminders: readonly Reminder[]; deleting: boolean;
  /** 追加の画面で、もう何か入力した（途中で契約が切れても、フォームを畳まない） */
  keepDraft?: boolean;
  // `openedGate`（経路で開いた旅行の行を読み終えたか）は `RemindersScreenInput` の欄（B3a で一覧にも足した）。**追加の時だけ**見る（編集はそのリマインダー自身の旅行を使う）。
  // `resolveReminderEdit` は `resolveRemindersScreen` を呼ばず、編集では見ない
};

export type ReminderEditState =
  | GateState
  | { kind: 'noTrip' }
  /** 追加の旅行（経路の引数 `tripId` で開いた旅行）が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip` とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  | { kind: 'notFound' }
  /** 見るだけの人が追加の画面を直接開いた。**旅行の有無より先に判定する**。フォームを出さず、閲覧のみの案内だけ */
  | { kind: 'denied' }
  /** 書ける人が追加の画面を開いたが、保存の結果が分からない間は書き込みが止まっている。入力欄の無い空のフォームを出さず、理由の案内だけ */
  | { kind: 'writeBlocked'; notice: RemindersWriteNotice }
  | { kind: 'form'; mode: 'create' | 'edit'; tripId: number; editable: boolean; actions: ReminderActions; notice: RemindersWriteNotice | null };

export function resolveReminderEdit(i: ReminderEditInput): ReminderEditState {
  const gate = resolveRemindersGate(i);
  // 追加の途中で書けなくなった（契約が切れた・確かめ直し）：入力のあるフォームは、書けない形で残す（予定・場所と同じ）
  if (i.reminderId === null && i.keepDraft === true && i.tripId !== null && (gate === null || gate.kind === 'upsell')
    && !canEditReminders(i.access, i.loadStatus, i.deleteIncomplete, false)) {
    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: false, actions: REMINDER_ACTIONS_NONE, notice: null };
  }
  if (gate) return gate;
  const notice: RemindersWriteNotice | null = i.saveUnknown ? 'saveUnknown' : null;
  if (i.reminderId === null) {
    if (!canEditReminders(i.access, i.loadStatus, i.deleteIncomplete, false)) return { kind: 'denied' };
    if (notice !== null) return { kind: 'writeBlocked', notice };
    // 経路で開いた旅行の行を読んでいる間・見つからない旅行は、使用中の旅行が無い案内（noTrip）より先（形が違う引数は旅行なし〈null〉で来る）
    if (i.openedGate === 'loading') return { kind: 'loading' };
    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
    if (i.tripId === null) return { kind: 'noTrip' };
    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, actions: REMINDER_ACTIONS_ALL, notice: null };
  }
  // 編集：リマインダー自身の旅行を使う（旅行が未選択でも開ける）。保存の結果が分からない間は、フォームを残して書けない・理由を出す
  const cur = i.reminders.find((r) => r.id === i.reminderId && (isLive(r) || i.deleting));
  if (!cur) return { kind: 'notFound' };
  const editable = canEditReminders(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);
  return { kind: 'form', mode: 'edit', tripId: cur.tripId, editable, actions: editable ? REMINDER_ACTIONS_ALL : REMINDER_ACTIONS_NONE, notice };
}

/**
 * このフォームの旅行が終了している時に出す案内の元（H-X25 5-B・D7：終了した旅行のリマインダーも追加・編集できるが、**鳴らない**）。
 * 判定は 5-A（`endedTripIdsOf`・`planNotifications` が使う集合）と同じ1つ：旅行の一覧を読み終えていて（`ready`）、その旅行が終了している時だけ真。
 * 読み込み中・読めない・読んでいない（使用中の旅行と同じ旅行〈使用中は終了していない〉で、画面が読まない）時は偽（案内を出さない。鳴らないかは予約の側が決める）
 */
export function reminderTripEnded(args: { formTripId: number; names: { status: TripNamesStatus; trips: readonly { id: number; ended: boolean }[] } }): boolean {
  const ended = endedTripIdsOf(args.names);
  return ended !== null && ended.has(args.formTripId);
}

/** Pro+ のまとめの画面に出す件数：生きているリマインダーの数（全旅行） */
export function countLiveReminders(state: Pick<ProPlusStateV2, 'reminders'>): number {
  return state.reminders.filter(isLive).length;
}

// ─── 鳴る時刻（表示用。鳴るか・いつかは核の `isReminderActive`・`reminderFireAt`） ─────────────────────────

/** 表示用の時刻：`zone`（IANA）の壁時計の日付と時刻。`iso` は UTC の瞬間 */
export type FireView = { iso: string; zone: string; date: string; time: string };

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

/** UTC の瞬間を、`tz` の壁時計（`YYYY-MM-DD`・`HH:mm`）にする。時刻帯が不正・時刻が不正なら null */
export function wallClockIn(ms: number, tz: string): { date: string; time: string } | null {
  if (!Number.isFinite(ms)) return null;
  let f = zoneFormatters.get(tz);
  if (!f) {
    if (!isValidTimeZone(tz)) return null;
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    zoneFormatters.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = part.value;
  if (!p.year || !p.month || !p.day || !p.hour || !p.minute) return null;
  return { date: `${p.year.padStart(4, '0')}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function viewOf(at: Date, zone: string): FireView | null {
  const w = wallClockIn(at.getTime(), zone);
  return w ? { iso: at.toISOString(), zone, date: w.date, time: w.time } : null;
}

function eventOfTarget(state: Pick<ProPlusStateV2, 'events'>, target: ReminderTarget): TripEvent | null {
  if (target.type !== 'event') return null;
  const id = target.eventId;
  return state.events.find((e) => e.id === id && isLive(e)) ?? null;
}

/** 鳴る時刻の表示。**時刻そのものは核の `reminderFireAt`**（対象が消えた・時刻が不正なら null）。表示の時刻帯は、相対なら予定の、絶対ならリマインダーの時刻帯 */
export function reminderFireView(state: Pick<ProPlusStateV2, 'events' | 'listItems'>, r: Pick<Reminder, 'target' | 'trigger'>): FireView | null {
  const at = reminderFireAt(state, r);
  if (!at) return null;
  const zone = r.trigger.kind === 'absolute' ? r.trigger.tz : eventOfTarget(state, r.target)?.tz ?? null;
  return zone === null ? null : viewOf(at, zone);
}

/** 行の状態。鳴らない理由（`isReminderActive` が偽の時）は、完了 → 無効 → 対象が消えた → 項目がチェック済み の順に最初に当たったもの。鳴る側は、時刻が決まるか・過ぎたか */
export type ReminderStatus = 'done' | 'disabled' | 'targetGone' | 'itemChecked' | 'noFireTime' | 'past' | 'upcoming';

export const REMINDER_STATUS_KEYS: Record<Exclude<ReminderStatus, 'upcoming'>, MessageKey> = {
  done: 'proplus.reminders.status.done',
  disabled: 'proplus.reminders.status.disabled',
  targetGone: 'proplus.reminders.status.targetGone',
  itemChecked: 'proplus.reminders.status.itemChecked',
  noFireTime: 'proplus.reminders.status.noFireTime',
  past: 'proplus.reminders.status.past',
};

function targetListItem(state: Pick<ProPlusStateV2, 'listItems'>, target: ReminderTarget) {
  if (target.type !== 'listItem') return null;
  const id = target.listItemId;
  return state.listItems.find((i) => i.id === id && isLive(i)) ?? null;
}

export function reminderStatus(state: Pick<ProPlusStateV2, 'events' | 'listItems'>, r: Reminder, now: Date): ReminderStatus {
  if (r.doneAt !== null) return 'done';
  if (!r.enabled) return 'disabled';
  if (!isReminderActive(state, r)) {
    const gone = (r.target.type === 'event' && eventOfTarget(state, r.target) === null) || (r.target.type === 'listItem' && targetListItem(state, r.target) === null);
    return gone ? 'targetGone' : 'itemChecked';
  }
  const at = reminderFireAt(state, r);
  if (!at) return 'noFireTime';
  return at.getTime() <= now.getTime() ? 'past' : 'upcoming';
}

/** 行の補足を作る部品：辞書のキー（と補間の値）か、そのまま出す文字 */
export type ReminderRowPart = { key: MessageKey; params?: Record<string, string | number> } | { text: string };

export type ReminderRow = {
  reminder: Reminder;
  status: ReminderStatus;
  /** 鳴る時刻（鳴る側の行だけ。完了・無効・対象が消えた・チェック済みの行は null） */
  fire: FireView | null;
  /** 相対で、対象の予定が終日（核は当日の 0:00 を基準にする：設計書に決めが無い） */
  allDayBase: boolean;
  parts: ReminderRowPart[];
};

export type OffsetUnit = 'minute' | 'hour' | 'day';
export const OFFSET_UNITS: readonly OffsetUnit[] = ['minute', 'hour', 'day'];
const UNIT_MINUTES: Record<OffsetUnit, number> = { minute: 1, hour: 60, day: 1440 };
export const OFFSET_UNIT_KEYS: Record<OffsetUnit, MessageKey> = {
  minute: 'proplus.reminders.unit.minute',
  hour: 'proplus.reminders.unit.hour',
  day: 'proplus.reminders.unit.day',
};
/** 行の「N 分前・時間前・日前」の文（複数形） */
const OFFSET_ROW_KEYS: Record<OffsetUnit, MessageKey> = {
  minute: 'proplus.reminders.row.minutesBefore',
  hour: 'proplus.reminders.row.hoursBefore',
  day: 'proplus.reminders.row.daysBefore',
};

/** 量の上限（単位ごと）。**設計書の値 `reminderOffsetMaxMinutes`（分）から割り出す**（画面に数値を書かない） */
export function offsetUnitMax(unit: OffsetUnit): number {
  return Math.floor(PROPLUS_LIMITS.reminderOffsetMaxMinutes / UNIT_MINUTES[unit]);
}

/** 分を、割り切れる一番大きい単位の量にする（0 は 0 分。90 は 90 分。120 は 2 時間。1440 の倍数は日） */
export function offsetToAmount(minutes: number): { amount: number; unit: OffsetUnit } {
  if (minutes > 0 && minutes % UNIT_MINUTES.day === 0) return { amount: minutes / UNIT_MINUTES.day, unit: 'day' };
  if (minutes > 0 && minutes % UNIT_MINUTES.hour === 0) return { amount: minutes / UNIT_MINUTES.hour, unit: 'hour' };
  return { amount: minutes, unit: 'minute' };
}

/** 量の入力欄の文字を 0 以上の整数にする。全角の数字も受ける。空・小数・負・文字・指数は `ok: false` */
export function parseAmountText(text: string): { ok: true; value: number } | { ok: false } {
  const s = trimmed(text).normalize('NFKC');
  return /^[0-9]{1,9}$/.test(s) ? { ok: true, value: Number(s) } : { ok: false };
}

/** 量と単位から分を作る。入力が不正・上限（`reminderOffsetMaxMinutes`）を超える時は null */
export function offsetMinutesOf(amountText: string, unit: OffsetUnit): number | null {
  const q = parseAmountText(amountText);
  if (!q.ok) return null;
  const minutes = q.value * UNIT_MINUTES[unit];
  return minutes <= PROPLUS_LIMITS.reminderOffsetMaxMinutes ? minutes : null;
}

export function reminderTriggerPart(trigger: ReminderTrigger): ReminderRowPart {
  if (trigger.kind === 'absolute') return { key: 'proplus.reminders.row.absolute' };
  if (trigger.offsetMinutes === 0) return { key: 'proplus.reminders.row.atStart' };
  const { amount, unit } = offsetToAmount(trigger.offsetMinutes);
  return { key: OFFSET_ROW_KEYS[unit], params: { count: amount } };
}

function targetPart(state: Pick<ProPlusStateV2, 'events' | 'listItems'>, r: Reminder): ReminderRowPart | null {
  if (r.target.type === 'none') return null;
  if (r.target.type === 'event') {
    const ev = eventOfTarget(state, r.target);
    return ev ? { key: 'proplus.reminders.row.event', params: { title: ev.title ?? '' } } : { key: 'proplus.reminders.row.targetGone' };
  }
  const it = targetListItem(state, r.target);
  return it ? { key: 'proplus.reminders.row.item', params: { title: it.title } } : { key: 'proplus.reminders.row.targetGone' };
}

export function buildReminderRow(state: Pick<ProPlusStateV2, 'events' | 'listItems'>, r: Reminder, now: Date): ReminderRow {
  const status = reminderStatus(state, r, now);
  const live = status === 'past' || status === 'upcoming';
  const fire = live ? reminderFireView(state, r) : null;
  const ev = eventOfTarget(state, r.target);
  const allDayBase = r.trigger.kind === 'relative' && ev !== null && ev.allDay;
  const parts: ReminderRowPart[] = [];
  if (status !== 'upcoming') parts.push({ key: REMINDER_STATUS_KEYS[status] });
  const target = targetPart(state, r);
  if (target !== null && status !== 'targetGone') parts.push(target);
  parts.push(reminderTriggerPart(r.trigger));
  if (fire !== null) parts.push({ key: 'proplus.reminders.row.fireAt', params: { date: fire.date, time: fire.time, tz: fire.zone } });
  if (allDayBase && live) parts.push({ key: 'proplus.reminders.row.allDayBase' });
  return { reminder: r, status, fire, allDayBase, parts };
}

/** 行の補足の部品を文字にする（辞書の文字は `t` で引く。そのまま出す文字はそのまま） */
export function reminderPartTexts(parts: readonly ReminderRowPart[], t: (key: MessageKey, params?: Record<string, string | number>) => string): string[] {
  return parts.map((p) => ('key' in p ? t(p.key, p.params) : p.text));
}

const STATUS_RANK: Record<ReminderStatus, number> = { upcoming: 0, past: 1, noFireTime: 2, targetGone: 3, itemChecked: 3, disabled: 4, done: 5 };

/** この旅行の生きているリマインダーを、鳴る順（これから鳴るものを時刻の早い順に先頭・過ぎたもの・決められないもの・鳴らないもの・無効・完了）に並べた行にする */
export function buildReminderRows(state: Pick<ProPlusStateV2, 'reminders' | 'events' | 'listItems'>, tripId: number, now: Date): ReminderRow[] {
  const rows = state.reminders.filter((r) => isLive(r) && r.tripId === tripId).map((r) => buildReminderRow(state, r, now));
  const ms = (row: ReminderRow) => (row.fire === null ? Number.POSITIVE_INFINITY : Date.parse(row.fire.iso));
  return rows.sort((a, b) =>
    STATUS_RANK[a.status] - STATUS_RANK[b.status]
    || (ms(a) < ms(b) ? -1 : ms(a) > ms(b) ? 1 : 0)
    || a.reminder.createdAt.localeCompare(b.reminder.createdAt)
    || a.reminder.id.localeCompare(b.reminder.id));
}

// ─── 次に鳴る時刻（核の `planNotifications` の結果から。`keep` は何も出さない） ─────────────────────────────

/**
 * 通知の計画（核の `planNotifications`）を、画面の入力から作る。**エンジンと同じく、削除の途中・保存の結果が分からない間は `blocked(read_error)` を渡す**
 * （そのとき `full` の計画は `keep`）。予約済みの控え（端末ごと）は、この画面では見ない（空）。
 */
export function planForScreen(i: {
  state: ProPlusStateV2; access: ProPlusAccess; loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean; saveUnknown: boolean; now: Date;
  /** 終了した（アーカイブ済み）旅行の id（H-X25）。**必須**。エンジンの計画と同じ集合を渡す（枠〈`notificationMaxScheduled` 件〉を他の旅行と分け合うので、割れると「次に鳴る」が計画とずれる） */
  endedTripIds: ReadonlySet<number>;
}): NotificationPlan {
  return planNotifications({ state: i.state, access: i.access, loadStatus: screenLoadStatus(i), now: i.now, scheduled: {}, endedTripIds: i.endedTripIds });
}

/** エンジンと同じ：削除の途中・保存の結果が分からない間は `blocked(read_error)`（そのとき `full` の計画は `keep`）。計画の種類の決め（`buildNextRingsView`）も同じものを使う */
function screenLoadStatus(i: { loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean; saveUnknown: boolean }): ProPlusLoadStatus {
  return i.deleteIncomplete || i.saveUnknown ? { status: 'blocked', reason: 'read_error' } : i.loadStatus;
}

/**
 * 終了した旅行の id の集合を、旅行の一覧の読み込みの結果（`useAllTripNames`。終了した旅行も含む）から作る（H-X25）。
 * 一覧が読めていない間（`idle`・`loading`・`failed`）は **null**（集合が分からない）：呼び手は空の集合で代えない（空にすると、終了した旅行のものを数えた計画で「次に鳴る」を出してしまう）
 *
 * 【5-B・W-16b への申し送り】この集合の鮮度は、`useAllTripNames` が読んだ時点のもの（読むのは `enabled` が偽 → 真になった時だけ）。画面を開いたまま別の所で旅行を終了・再開すると、
 * 開き直すまで古い（表示は「次に鳴る」だけ。OS への予約ではない）。OS の予約へ結線する時は、予約の側で毎回 DB から読み直すこと
 */
export function endedTripIdsOf(names: { status: TripNamesStatus; trips: readonly { id: number; ended: boolean }[] }): ReadonlySet<number> | null {
  if (names.status !== 'ready') return null;
  return new Set(names.trips.filter((t) => t.ended).map((t) => t.id));
}

export type NextRing = { reminderId: string; title: string; fire: FireView };

export type NextRings =
  /** 何も出さない：`keep`（保存の結果が分からない・削除の途中）か `cancel_all`（`ringsOff`：full でない間は通知しない：INV-18）。空の一覧にはしない */
  | { kind: 'hidden'; ringsOff: boolean }
  /**
   * `sync` で、この旅行に予約の集合（早い順に `notificationMaxScheduled` 件まで。全部の旅行で分け合う）の中のものが無い。
   * `unscheduled`：この旅行の、これから鳴るのに件数の上限で集合に入らない件数（1 件以上の時だけ持つ。H-X87）。`unscheduledIds`：その id（一覧の行の印）
   */
  | { kind: 'none'; unscheduled?: number; unscheduledIds?: readonly string[] }
  /**
   * `sync` で、この旅行が終了している（H-X25 5-B B3a・D7：終了した旅行のリマインダーは見て・足して・直せるが、**鳴らない**）。
   * 「通知の予約に入っているリマインダーはありません」（`none`）と言うと、鳴る予定が無いだけに読めるので、「終了しているので鳴りません」の案内を出す
   */
  | { kind: 'ended' }
  | { kind: 'next'; next: NextRing; more: number; unscheduled?: number; unscheduledIds?: readonly string[] };

export function buildNextRingsView(i: {
  state: ProPlusStateV2; tripId: number; access: ProPlusAccess; loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean; saveUnknown: boolean; now: Date;
  /**
   * 終了した旅行の id（H-X25。`endedTripIdsOf`）。**必須**。null は「まだ分からない」（旅行の一覧を読み込み中・読めない）。
   * 集合が要るのは `sync`（鳴る予定を数える道）だけ。null の間は、そこだけ計画を作れないので `keep` と同じく何も出さない。
   * `cancel_all`（`full` でない：鳴らない案内 `ringsOff`）と `keep` は旅行の状態に依らないので、null でも今まで通り（終了していない旅行の表示を変えない）
   */
  endedTripIds: ReadonlySet<number> | null;
}): NextRings {
  if (i.endedTripIds === null) {
    return { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };
  }
  const plan = planForScreen({ ...i, endedTripIds: i.endedTripIds });
  if (plan.kind === 'keep') return { kind: 'hidden', ringsOff: false };
  if (plan.kind === 'cancel_all') return { kind: 'hidden', ringsOff: true };
  // 終了した旅行：計画（`planNotifications`）はこの旅行のものを入れない。空だからと `none`（鳴る予定が無い）にせず、終了しているから鳴らないと言う（`keep`・`cancel_all` は上で返した）
  if (i.endedTripIds.has(i.tripId)) return { kind: 'ended' };
  const mine = new Set(i.state.reminders.filter((r) => isLive(r) && r.tripId === i.tripId).map((r) => r.id));
  const items: NextRing[] = [];
  for (const d of plan.desired) {
    if (!mine.has(d.reminderId)) continue;
    const r = i.state.reminders.find((x) => x.id === d.reminderId);
    const fire = r ? reminderFireView(i.state, r) : null;
    if (r && fire) items.push({ reminderId: r.id, title: r.title, fire });
  }
  const planned = new Set(plan.desired.map((d) => d.reminderId));
  const unscheduledIds = upcomingNotifications(i.state, i.now, i.endedTripIds).flatMap((d) => (mine.has(d.reminderId) && !planned.has(d.reminderId) ? [d.reminderId] : []));
  const over = unscheduledIds.length > 0 ? { unscheduled: unscheduledIds.length, unscheduledIds } : {};
  return items.length === 0 ? { kind: 'none', ...over } : { kind: 'next', next: items[0], more: items.length - 1, ...over };
}

export type RemindersView = {
  /** この旅行の生きているリマインダー全部（鳴る順） */
  rows: ReminderRow[];
  items: ReminderItemView[];
  /** リマインダーが1件も無い時の見せ方（書ける時は追加を促す文・見るだけの時は「ありません」だけ）。1件でもあれば null */
  empty: 'invite' | 'plain' | null;
  showAdd: boolean;
};

export type ReminderItemView = {
  row: ReminderRow;
  /** 完了／完了を戻すのボタン。権限が無ければ null。`done`：今は完了（押すと戻る） */
  done: { done: boolean; label: MessageKey; a11y: MessageKey } | null;
};

/** 一覧の全部の決め：**使用中の旅行のリマインダーだけ**を、鳴る順に、行ごとの操作を権限で出し分ける。権限が無ければ操作は1つも出ない */
export function buildRemindersView(args: {
  state: Pick<ProPlusStateV2, 'reminders' | 'events' | 'listItems'>; tripId: number; actions: ReminderActions; now: Date;
}): RemindersView {
  const rows = buildReminderRows(args.state, args.tripId, args.now);
  return {
    rows,
    items: rows.map((row): ReminderItemView => ({
      row,
      done: args.actions.done
        ? {
          done: row.reminder.doneAt !== null,
          label: row.reminder.doneAt !== null ? 'proplus.reminders.action.undo' : 'proplus.reminders.action.done',
          a11y: row.reminder.doneAt !== null ? 'proplus.reminders.a11y.undo' : 'proplus.reminders.a11y.done',
        }
        : null,
    })),
    empty: rows.length === 0 ? (args.actions.add ? 'invite' : 'plain') : null,
    showAdd: args.actions.add,
  };
}

/** 小さな操作（完了）の押せる範囲を広げる量。見た目は約31ptなので、上下に8ptずつで約47pt（≥44pt） */
export const REMINDER_ACTION_HIT_SLOP = { top: 8, bottom: 8, left: 6, right: 6 } as const;

// ─── 入力（下書き） ───────────────────────────────────────────────────────────────────

export type ReminderTargetType = 'none' | 'event' | 'listItem';
export const REMINDER_TARGET_TYPES: readonly ReminderTargetType[] = ['none', 'event', 'listItem'];
export type ReminderTriggerKind = 'relative' | 'absolute';

export type ReminderDraft = {
  title: string;
  targetType: ReminderTargetType;
  /** 対象の予定・項目の id（`none` は null）。**消えた対象の id も、そのまま持つ**（画面が勝手に直さない） */
  targetId: string | null;
  trigger: ReminderTriggerKind;
  /** 相対：量の入力欄の文字と単位 */
  amountText: string;
  unit: OffsetUnit;
  /** 絶対：日付（YYYY-MM-DD）・時刻（HH:mm）・時刻帯（IANA） */
  date: string;
  time: string;
  tz: string;
  enabled: boolean;
};

/** 下書きの初期値を作る入力（端末の今日と時刻帯は、画面が渡す。ここは時計・端末に触れない） */
export type ReminderDefaults = { todayYmd: string; deviceTz: string };

export const DEFAULT_REMINDER_TIME = '09:00';
export const DEFAULT_RELATIVE_AMOUNT_TEXT = '30';

/** その旅行の生きている予定の、一番遅い開始の予定（無ければ null） */
function lastStartingEvent(events: readonly TripEvent[], tripId: number): TripEvent | null {
  let last: TripEvent | null = null;
  for (const e of events) {
    if (!isLive(e) || e.tripId !== tripId) continue;
    if (last === null || e.startsLocal > last.startsLocal) last = e;
  }
  return last;
}

/** その旅行の生きている予定の、一番遅い開始の予定の時刻帯（無ければ null）。絶対の時刻帯の初期値（終わりの時刻帯は使わない。H-X56） */
export function lastEventTz(events: readonly TripEvent[], tripId: number): string | null {
  return lastStartingEvent(events, tripId)?.tz ?? null;
}

/** 「前の予定」のチップの候補（同じ予定の開始と終了の時刻帯。H-X56） */
export function reminderPreviousZones(events: readonly TripEvent[], tripId: number, deviceTz: string): string[] {
  return previousZoneChoices(lastStartingEvent(events, tripId), deviceTz);
}

export type ReminderEventChoice = { id: string; title: string; month: number; day: number; weekday: number; startsLocal: string; allDay: boolean; tz: string };

/**
 * 対象に選べる予定（その旅行の生きている予定）を、開始の順に。**相対（`relative: true`）では終日の予定を出さない**（核は当日の 0:00 を基準にするが、設計書に決めが無い：新しく作らせない）
 */
export function reminderEventChoices(events: readonly TripEvent[], tripId: number, relative: boolean): ReminderEventChoice[] {
  const out: ReminderEventChoice[] = [];
  for (const e of events) {
    if (!isLive(e) || e.tripId !== tripId || (relative && e.allDay)) continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(e.startsLocal);
    if (!m) continue;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    out.push({ id: e.id, title: e.title ?? '', month: mo, day: d, weekday: new Date(Date.UTC(y, mo - 1, d)).getUTCDay(), startsLocal: e.startsLocal, allDay: e.allDay, tz: e.tz });
  }
  return out.sort((a, b) => (a.startsLocal < b.startsLocal ? -1 : a.startsLocal > b.startsLocal ? 1 : a.id.localeCompare(b.id)));
}

export type ReminderItemChoice = { id: string; title: string; listKind: ListKind; checked: boolean };

/** 対象に選べる項目：その旅行の生きている持ち物・買い物（日常の買い物は旅行に属さないので出さない）。持ち物が先、表示の順 */
export function reminderItemChoices(args: { state: Pick<ProPlusStateV2, 'listItems'>; tripId: number }): ReminderItemChoice[] {
  return (['packing', 'shopping'] as const).flatMap((kind) =>
    listItemsOf(args.state, kind, args.tripId).map((i) => ({ id: i.id, title: i.title, listKind: kind, checked: i.checked })));
}

/** 項目の種類の名前（辞書のキー。リストの画面と同じ文） */
export const REMINDER_ITEM_KIND_KEYS: Record<ListKind, MessageKey> = { packing: 'proplus.lists.packing.title', shopping: 'proplus.lists.shopping.title' };

/** 選ばれている対象のチップ（予定・項目の id）。候補に無ければ null（選ばれていない見た目。保存の側は `targetNotFound` で止まる） */
export function selectedTargetChoice(draft: Pick<ReminderDraft, 'targetType' | 'targetId'>, events: readonly ReminderEventChoice[], items: readonly ReminderItemChoice[]): string | null {
  if (draft.targetId === null) return null;
  if (draft.targetType === 'event') return events.some((e) => e.id === draft.targetId) ? draft.targetId : null;
  if (draft.targetType === 'listItem') return items.some((i) => i.id === draft.targetId) ? draft.targetId : null;
  return null;
}

/** 追加の初期の下書き。相対に使える予定（終日でない）がその旅行にあれば相対、無ければ絶対 */
export function newReminderDraft(args: {
  state: Pick<ProPlusStateV2, 'events'>; tripId: number; defaults: ReminderDefaults;
  /** 経路の引数（外から来る値）。その旅行の相対に使える予定に一致した時だけ、その予定を選んで題を入れる */
  eventId?: unknown;
}): ReminderDraft {
  const { state, tripId, defaults } = args;
  const choices = reminderEventChoices(state.events, tripId, true);
  const relative = choices.length > 0;
  const chosen = choices.find((c) => c.id === args.eventId);
  return {
    // 切るのは核と同じコードポイント単位
    title: chosen === undefined ? '' : Array.from(trimmed(chosen.title)).slice(0, PROPLUS_LIMITS.reminderTitleMax).join(''),
    targetType: relative ? 'event' : 'none',
    targetId: chosen?.id ?? null,
    trigger: relative ? 'relative' : 'absolute',
    amountText: DEFAULT_RELATIVE_AMOUNT_TEXT,
    unit: 'minute',
    date: defaults.todayYmd,
    time: DEFAULT_REMINDER_TIME,
    tz: lastEventTz(state.events, tripId) ?? defaults.deviceTz,
    enabled: true,
  };
}

/** リマインダーから下書きを作る。**対象は直さない**（消えた対象の id もそのまま） */
export function draftFromReminder(r: Reminder, state: Pick<ProPlusStateV2, 'events'>, defaults: ReminderDefaults): ReminderDraft {
  const base = newReminderDraft({ state, tripId: r.tripId, defaults });
  const target = r.target.type === 'event'
    ? { targetType: 'event' as const, targetId: r.target.eventId }
    : r.target.type === 'listItem'
      ? { targetType: 'listItem' as const, targetId: r.target.listItemId }
      : { targetType: 'none' as const, targetId: null };
  const head = { ...base, ...target, title: r.title, enabled: r.enabled };
  if (r.trigger.kind === 'relative') {
    const { amount, unit } = offsetToAmount(r.trigger.offsetMinutes);
    return { ...head, trigger: 'relative', amountText: String(amount), unit };
  }
  const [date, time] = r.trigger.atLocal.split('T');
  return { ...head, trigger: 'absolute', date: date ?? base.date, time: time ?? base.time, tz: r.trigger.tz };
}

/** フォームを開いた時の下書き（編集：そのリマインダー）。追加なら、またはリマインダーが無ければ null */
export function openReminderDraft(args: { reminderId: string | null; state: Pick<ProPlusStateV2, 'reminders' | 'events'>; defaults: ReminderDefaults }): ReminderDraft | null {
  if (args.reminderId === null) return null;
  const cur = args.state.reminders.find((r) => r.id === args.reminderId && isLive(r));
  return cur ? draftFromReminder(cur, args.state, args.defaults) : null;
}

/** そのリマインダーの行（編集の画面が、見るだけの時に内容を文字で出すために使う）。無い・削除済みなら null */
export function openReminderRow(args: { reminderId: string | null; state: Pick<ProPlusStateV2, 'reminders' | 'events' | 'listItems'>; now: Date }): ReminderRow | null {
  if (args.reminderId === null) return null;
  const cur = args.state.reminders.find((r) => r.id === args.reminderId && isLive(r));
  return cur ? buildReminderRow(args.state, cur, args.now) : null;
}

/** 端末の今日の日付（`YYYY-MM-DD`。端末の時刻帯）。追加の下書きの日付の初期値。呼ぶ側が `new Date()` を渡す */
export function localYmd(d: Date): string {
  return `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const cleanText = (s: string): string => trimmed(s).normalize('NFKC');

/** 下書きを核の入力にする。**全部の欄を毎回明示する**（対象・題名・時刻・有効。核の更新は渡さない欄を今の値のまま検査し直すので、型で渡し忘れを止める）。対象は直さない */
export function draftToInput(d: ReminderDraft): { target: ReminderTarget; title: string; trigger: ReminderTrigger; enabled: boolean } {
  const target: ReminderTarget = d.targetType === 'event'
    ? { type: 'event', eventId: d.targetId ?? '' }
    : d.targetType === 'listItem'
      ? { type: 'listItem', listItemId: d.targetId ?? '' }
      : { type: 'none' };
  const trigger: ReminderTrigger = d.trigger === 'relative'
    ? { kind: 'relative', offsetMinutes: offsetMinutesOf(d.amountText, d.unit) ?? -1 }
    : { kind: 'absolute', atLocal: `${cleanText(d.date)}T${cleanText(d.time)}`, tz: trimmed(d.tz) };
  return { target, title: d.title, trigger, enabled: d.enabled };
}

/** 文字数（コードポイント。核の `exceedsMaxChars` と同じ数え方） */
export function charCount(s: string): number {
  return Array.from(s).length;
}

export type ReminderDraftCheck = {
  /** 核の `addReminder`・`updateReminder` が同じ入力へ返すものと同じ code（順も同じ：題名 → 対象 → 時刻） */
  issues: ProPlusIssue[];
  /** 相対で、対象の予定が終日（新しく作らせない。画面だけの規則で、核の issue ではない） */
  allDayRelative: boolean;
  /** 保存してよい（核が受け付ける形で、終日の相対でない）。画面の保存ボタンの有効・無効 */
  canSave: boolean;
  titleRemaining: number;
  titleOver: boolean;
  offsetInvalid: boolean;
  atLocalInvalid: boolean;
  tzInvalid: boolean;
  /** 対象の予定・項目が見つからない（消えた・別の旅行・選んでいない）。選び直すまで保存できない */
  targetMissing: boolean;
  /** `targetMissing` のうち、選んでいた対象が消えた（id がある）時。「選び直してください」の案内を出す */
  targetGone: boolean;
  relativeNeedsEvent: boolean;
};

/** 核の `addReminder`・`updateReminder` の検査と同じ判定（`validate`）＋終日の相対。`tripId` はこのリマインダーの旅行 */
export function checkReminderDraft(d: ReminderDraft, ctx: { state: Pick<ProPlusStateV2, 'events' | 'listItems'>; tripId: number }): ReminderDraftCheck {
  const issues: ProPlusIssue[] = [];
  const title = trimmed(d.title);
  const titleOver = exceedsMaxChars(title, PROPLUS_LIMITS.reminderTitleMax);
  if (title === '') issues.push({ code: 'reminder.titleRequired' });
  else if (titleOver) issues.push({ code: 'reminder.titleTooLong', params: { max: PROPLUS_LIMITS.reminderTitleMax } });

  let targetMissing = false;
  let event: TripEvent | null = null;
  if (d.targetType === 'event') {
    event = ctx.state.events.find((e) => e.id === d.targetId && isLive(e)) ?? null;
    if (!event) { targetMissing = true; issues.push({ code: 'reminder.targetNotFound' }); }
    else if (event.tripId !== ctx.tripId) issues.push({ code: 'reminder.targetTripMismatch' });
  } else if (d.targetType === 'listItem') {
    const it = ctx.state.listItems.find((i) => i.id === d.targetId && isLive(i));
    if (!it) { targetMissing = true; issues.push({ code: 'reminder.targetNotFound' }); }
    else if (it.tripId !== null && it.tripId !== ctx.tripId) issues.push({ code: 'reminder.targetTripMismatch' });
  }

  let offsetInvalid = false;
  let atLocalInvalid = false;
  let tzInvalid = false;
  let relativeNeedsEvent = false;
  if (d.trigger === 'relative') {
    if (d.targetType !== 'event') { relativeNeedsEvent = true; issues.push({ code: 'reminder.relativeNeedsEvent' }); }
    if (offsetMinutesOf(d.amountText, d.unit) === null) {
      offsetInvalid = true;
      issues.push({ code: 'reminder.offsetInvalid', params: { max: PROPLUS_LIMITS.reminderOffsetMaxMinutes } });
    }
  } else {
    if (!parseLocal(`${cleanText(d.date)}T${cleanText(d.time)}`, false)) { atLocalInvalid = true; issues.push({ code: 'reminder.atLocalInvalid' }); }
    if (!isValidTimeZone(trimmed(d.tz))) { tzInvalid = true; issues.push({ code: 'reminder.tzInvalid' }); }
  }
  const allDayRelative = d.trigger === 'relative' && event !== null && event.allDay;
  return {
    issues,
    allDayRelative,
    canSave: issues.length === 0 && !allDayRelative,
    titleRemaining: PROPLUS_LIMITS.reminderTitleMax - charCount(title),
    titleOver,
    offsetInvalid,
    atLocalInvalid,
    tzInvalid,
    targetMissing,
    targetGone: targetMissing && d.targetId !== null,
    relativeNeedsEvent,
  };
}

/**
 * 終日の予定の前（相対）のリマインダーの案内の文（辞書のキー）。画面は新しく作らせない（保存を止める）ので、**なぜ保存できないかと直し方**を出す：
 * 編集（既にある終日の相対のリマインダー。題名だけを直しても保存できない）は「日時を指定」へ変える・予定を選び直す案内、追加は短い理由。該当しなければ null
 */
export function allDayRelativeMessageKey(args: { allDayRelative: boolean; mode: 'create' | 'edit' }): MessageKey | null {
  if (!args.allDayRelative) return null;
  return args.mode === 'edit' ? 'proplus.reminders.edit.allDayExisting' : 'proplus.reminders.error.allDayRelative';
}

export function sameReminderDraft(a: ReminderDraft, b: ReminderDraft): boolean {
  return a.title === b.title && a.targetType === b.targetType && a.targetId === b.targetId && a.trigger === b.trigger
    && a.amountText === b.amountText && a.unit === b.unit && a.date === b.date && a.time === b.time && a.tz === b.tz && a.enabled === b.enabled;
}

/** 保存ボタンを押せるか：書ける・保存中でない・入力が通る・（編集の時）何か変えた */
export function canSubmitReminderDraft(args: {
  editable: boolean; saving: boolean; draft: ReminderDraft; original: ReminderDraft | null; state: Pick<ProPlusStateV2, 'events' | 'listItems'>; tripId: number;
}): boolean {
  if (!args.editable || args.saving || !checkReminderDraft(args.draft, { state: args.state, tripId: args.tripId }).canSave) return false;
  return args.original === null || !sameReminderDraft(args.draft, args.original);
}

/**
 * 下書きを変える（入力・チップ・スイッチは全部これを通る）。**触れない時は変えない**。
 * 相対へ切り替えた時、対象が予定でなければ予定の選び直しにする（相対は予定にだけ付く）。**対象の id は勝手に直さない**
 */
export function applyReminderDraftPatch(draft: ReminderDraft, patch: Partial<ReminderDraft>, fieldsEditable: boolean): ReminderDraft {
  if (!fieldsEditable) return draft;
  const next = { ...draft, ...patch };
  if (next.trigger === 'relative' && next.targetType !== 'event') return { ...next, targetType: 'event', targetId: null };
  return next;
}

// ─── 編集の部品の出し分け（画面はこの結果を描くだけ） ─────────────────────────────────────

export type ReminderFormControls = {
  /** 入力欄・チップ・スイッチを触れるか（見るだけ・保存の結果が分からない間は触れない） */
  fieldsEditable: boolean;
  /** 題名・内容を入力欄でなく、選んでコピーできる文字として出す（見るだけ） */
  asText: boolean;
  showCounters: boolean;
  /** 対象に出す種類（相対は予定だけ。絶対は 対象なし・予定・項目） */
  targetTypes: readonly ReminderTargetType[];
  showRelative: boolean;
  showAbsolute: boolean;
  showSave: boolean;
  saveEnabled: boolean;
  saveLabel: MessageKey;
  showDelete: boolean;
  deleteEnabled: boolean;
};

export function reminderFormControls(a: {
  mode: 'create' | 'edit'; editable: boolean; actions: ReminderActions; busy: boolean; draft: ReminderDraft; original: ReminderDraft | null;
  state: Pick<ProPlusStateV2, 'events' | 'listItems'>; tripId: number;
}): ReminderFormControls {
  return {
    fieldsEditable: a.editable,
    // 追加で書けないのは、契約が切れて残した下書きだけ：欄を畳まない（打った中身がそのまま見える）
    asText: a.mode !== 'create' && !a.editable,
    showCounters: a.editable,
    targetTypes: a.draft.trigger === 'relative' ? ['event'] : REMINDER_TARGET_TYPES,
    showRelative: (a.mode === 'create' || a.editable) && a.draft.trigger === 'relative',
    showAbsolute: (a.mode === 'create' || a.editable) && a.draft.trigger === 'absolute',
    showSave: a.mode === 'edit' ? a.actions.save : a.actions.add,
    saveEnabled: canSubmitReminderDraft({ editable: a.editable, saving: a.busy, draft: a.draft, original: a.original, state: a.state, tripId: a.tripId }),
    saveLabel: a.mode === 'edit' ? 'common.save' : 'proplus.ui.add',
    showDelete: a.mode === 'edit' && a.actions.delete,
    deleteEnabled: !a.busy,
  };
}

export type ReminderPreview =
  /** 入力が足りない・不正で、鳴る時刻を決められない */
  | { kind: 'none' }
  | { kind: 'fire'; fire: FireView; past: boolean; allDayBase: boolean };

/** 下書きの鳴る時刻のプレビュー。**時刻は核の `reminderFireAt`**（入力が検査を通る時だけ）。過ぎていても保存は止めない（`past` の印だけ） */
export function previewReminderFire(args: { draft: ReminderDraft; state: Pick<ProPlusStateV2, 'events' | 'listItems'>; tripId: number; now: Date }): ReminderPreview {
  const check = checkReminderDraft(args.draft, { state: args.state, tripId: args.tripId });
  if (check.issues.length > 0) return { kind: 'none' };
  const input = draftToInput(args.draft);
  const fire = reminderFireView(args.state, input);
  if (fire === null) return { kind: 'none' };
  return { kind: 'fire', fire, past: Date.parse(fire.iso) <= args.now.getTime(), allDayBase: check.allDayRelative };
}

// ─── 別の旅行のリマインダーを開いた時・削除の確認 ───────────────────────────────────────────

/**
 * このリマインダーの旅行が、使用中の旅行と違う時の案内（別の旅行のものを id で直接開いた時。保存は、そのリマインダー自身の旅行に書く）。
 * 同じ旅行なら null。違えば案内（使用中の旅行が無い時も）。`trips` に無ければ名前は null（消えた旅行）
 */
export function reminderOtherTripNotice(args: {
  formTripId: number; activeTripId: number | null; trips: readonly { id: number; name: string }[];
}): { name: string | null } | null {
  if (args.activeTripId === args.formTripId) return null;
  const name = args.trips.find((t) => t.id === args.formTripId)?.name ?? null;
  return { name: name !== null && name.trim() !== '' ? name : null };
}
