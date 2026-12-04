/**
 * PP-03 リマインダーの操作を、store の `apply` が受ける形（`(state, ctx) => OpResultV2`）へ包む（W-16a。純粋関数・文言は `ctx.t` で作る）。
 *
 * core（`proplus-reminders-core.ts`）は文言を作らず `V2Result`（`issues`）を返し、store の `apply` は `OpResultV2`（`errors: string[]`）を受ける。
 * `proPlusOps` にはリマインダーの操作が無いので、画面の側のここで包む（store・engine・core は変えない）。メモの `notes-ops-core.ts`・リストの `lists-ops-core.ts` と同じ形。
 *
 * 失敗の文：core の issue の `code`（`reminder.*`）を辞書のキーへ対応づける（`REMINDER_ISSUE_KEYS`）。知らない code は一般の失敗の文（`proplus.error.saveFailed`）にする。
 * 削除は添付を持たない（添付の持ち主の種類にリマインダーは無い：設計書 §5-2）ので `removedAttachmentPaths` は渡さない。
 *
 * **対象（`target`）を、ここで直さない**：メモ・リストは消えた `eventId`・`placeId` を null にして保存するが、リマインダーでそうすると、対象が消えて鳴らなかった絶対の
 * 時刻のリマインダーが「対象なし」になって鳴り始める（D-28・D-30）。対象が消えた行の保存は、核が `reminder.targetNotFound` で断る（画面は選び直すまで保存を押せなくする）。
 */
import type { MessageKey, Params } from '@/i18n';

import { draftToInput, offsetUnitMax, type ReminderDraft } from './reminders-screen-core';
import type { OpResultV2 } from './proplus-engine-core';
import { addReminder, deleteReminder, setReminderDone, updateReminder, type ReminderInput } from './proplus-reminders-core';
import type { OpContext } from './proplus-store-core';
import type { ProPlusIssue, ProPlusIssueCode, ProPlusStateV2, Reminder, V2Result } from './proplus-v2-core';

/** core の issue code → 辞書のキー（`reminder.<名前>` → `proplus.reminders.error.<名前>`）。リマインダーの操作が返しうる code の全部 */
export const REMINDER_ISSUE_KEYS = {
  'reminder.notFound': 'proplus.reminders.error.notFound',
  'reminder.titleRequired': 'proplus.reminders.error.titleRequired',
  'reminder.titleTooLong': 'proplus.reminders.error.titleTooLong',
  'reminder.tripInvalid': 'proplus.reminders.error.tripInvalid',
  'reminder.targetNotFound': 'proplus.reminders.error.targetNotFound',
  'reminder.targetTripMismatch': 'proplus.reminders.error.targetNotFound',
  'reminder.triggerInvalid': 'proplus.error.saveFailed',
  'reminder.offsetInvalid': 'proplus.reminders.error.offsetInvalid',
  'reminder.relativeNeedsEvent': 'proplus.reminders.error.relativeNeedsEvent',
  'reminder.atLocalInvalid': 'proplus.reminders.error.atLocalInvalid',
  'reminder.tzInvalid': 'proplus.reminders.error.tzInvalid',
  'reminder.idDuplicate': 'proplus.error.saveFailed',
} as const satisfies Partial<Record<ProPlusIssueCode, MessageKey>>;

export function reminderIssueMessage(issue: ProPlusIssue, t: (key: MessageKey, params?: Params) => string): string {
  const key: MessageKey = Object.hasOwn(REMINDER_ISSUE_KEYS, issue.code)
    ? REMINDER_ISSUE_KEYS[issue.code as keyof typeof REMINDER_ISSUE_KEYS]
    : 'proplus.error.saveFailed';
  // 量の上限の文は「{days}日（{max}分）以内」：核の issue は `max`（分）だけを持つので、日数は画面の上限と同じ式（`offsetUnitMax`）で足す
  return t(key, issue.code === 'reminder.offsetInvalid' ? { ...issue.params, days: offsetUnitMax('day') } : issue.params);
}

function toOp<T>(r: V2Result<T>, ctx: OpContext): OpResultV2<T> {
  return r.ok ? { ok: true, state: r.state, value: r.value } : { ok: false, errors: r.issues.map((i) => reminderIssueMessage(i, ctx.t)) };
}

/** 更新の入力。**全部の欄を明示する**（型で「渡し忘れ」を止める。核の更新は渡さない欄を今の値のまま検査し直す） */
export type ReminderUpdateInput = Required<Pick<ReminderInput, 'target' | 'title' | 'trigger' | 'enabled'>>;

/** `flow.run(buildXxxOp(...))` の形で使う。入口の検査（権限・読み込み）は `apply` が行う（INV-24） */
export const reminderOps = {
  add: (input: ReminderInput) => (s: ProPlusStateV2, c: OpContext): OpResultV2<Reminder> => toOp(addReminder(s, input, c), c),
  update: (id: string, input: ReminderUpdateInput) => (s: ProPlusStateV2, c: OpContext): OpResultV2<Reminder> => toOp(updateReminder(s, id, input, c), c),
  done: (id: string, done: boolean) => (s: ProPlusStateV2, c: OpContext): OpResultV2<Reminder> => toOp(setReminderDone(s, id, done, c), c),
  remove: (id: string) => (s: ProPlusStateV2, c: OpContext): OpResultV2<null> => toOp(deleteReminder(s, id, c), c),
};

// ─── 画面が使う操作の組み立て（入力の決めをここへ置く。画面は結果の操作を `flow.run` へ渡すだけ） ─────────────────

/**
 * 保存の操作。`reminderId` があれば更新、無ければ `tripId`（フォームを開いた時の旅行）へ追加。**対象・題名・時刻・有効を毎回全部明示する**。
 * 対象は下書きのまま渡す（消えた対象を `none` に直さない。上の注意）
 */
export function buildSaveReminderOp(args: { reminderId: string | null; tripId: number; draft: ReminderDraft }) {
  const input = draftToInput(args.draft);
  return args.reminderId === null ? reminderOps.add({ tripId: args.tripId, ...input }) : reminderOps.update(args.reminderId, input);
}

/** 完了・完了を戻す（今の状態の反対へ。`doneChangedAt` は核が今の時刻にする：§5-5）。対象を検査しないので、対象が消えた行でも押せる */
export function buildDoneReminderOp(reminder: Pick<Reminder, 'id' | 'doneAt'>) {
  return reminderOps.done(reminder.id, reminder.doneAt === null);
}

/** 削除（論理削除） */
export function buildRemoveReminderOp(reminderId: string) {
  return reminderOps.remove(reminderId);
}
