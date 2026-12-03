/**
 * Watch・ウィジェットからの操作を iPhone の状態へ反映する（純粋関数）。設計書 §5-5「操作の記録」「競合の規則」・INV-18・INV-24。
 *
 * ■ 規則（world-data §5-5 が正。pp12-16 §3-5・§3-7 の「3種類」「行の `updatedAt` と比べる」は古い）
 * - 操作は4種類：`check_list_item`・`uncheck_list_item`・`complete_reminder`・`uncomplete_reminder`
 * - **操作の対象の欄ごとの時刻**と比べる（`ListItem.checkChangedAt`・`Reminder.doneChangedAt`。無い時は `createdAt`）。
 *   `op.at` が欄の時刻より**新しい時だけ**反映する。同じか古い時は `stale`（捨てる。iPhone の値が残る）
 * - 同じ回に届いた操作は `(at, deviceId, opId)` の順に並べてから1件ずつ当てる（届いた順に結果が依らない）
 * - アクセスが `full` でない時は全部 `rejected_locked`（状態は同じ参照のまま。閲覧のみ）
 * - 対象が無い・論理削除されている・種類が違う（`check_list_item` に Reminder の id など）・操作の種類が不明 → `missing`
 * - `at` が時刻として読めない → `stale`（iPhone の値を残す側へ倒す）
 * - 反映した行の `updatedAt` は `now`（欄の時刻は `op.at`）
 * - 時刻は文字列でなく**ミリ秒に直して**比べる（`2026-12-03T00:00:00Z` と `…:00.000Z` のように桁が違っても同じ時刻）。
 *   行の欄の時刻が読めない時は、どんな操作より古いものとして扱う（その欄を変えられなくならないように）
 * - 限界：`at` は送り手の端末の時刻で、iPhone と Watch の時計のずれは検査できない
 *
 * 操作の反映は2つの欄（チェック・完了）を変えるだけで、項目を作る・消す・文を変える操作は無い。負けた操作を捨てても元のデータは残る。
 */
import type { ProPlusAccess } from './proplus-access-core';
import type { ProPlusStateV2 } from './proplus-v2-core';

export const WATCH_OP_KINDS = ['check_list_item', 'uncheck_list_item', 'complete_reminder', 'uncomplete_reminder'] as const;
export type WatchOpKind = (typeof WATCH_OP_KINDS)[number];

export type WatchOp = {
  opId: string;
  kind: WatchOpKind;
  targetId: string;
  /** UTC ISO 8601。送り手の端末の時刻（押した時刻） */
  at: string;
  /** 'watch-<UUID>'・'widget-<UUID>' */
  deviceId: string;
};

export type WatchOpResult = 'applied' | 'stale' | 'missing' | 'rejected_locked';
export type WatchOpAck = { opId: string; result: WatchOpResult };

function atMs(at: unknown): number {
  return typeof at === 'string' ? Date.parse(at) : NaN;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** `(at, deviceId, opId)` の順（`at` はミリ秒に直して比べる。読めない `at` は先頭へ寄せ、他の欄で順を決める） */
export function sortWatchOps(ops: readonly WatchOp[]): WatchOp[] {
  return [...ops].sort((a, b) => {
    const ma = atMs(a.at);
    const mb = atMs(b.at);
    const na = Number.isNaN(ma) ? -Infinity : ma;
    const nb = Number.isNaN(mb) ? -Infinity : mb;
    if (na !== nb) return na < nb ? -1 : 1;
    return cmp(String(a.deviceId), String(b.deviceId)) || cmp(String(a.opId), String(b.opId));
  });
}

function fieldMs(changedAt: string | null | undefined, createdAt: string): number {
  const m = Date.parse(changedAt ?? createdAt);
  return Number.isNaN(m) ? -Infinity : m;
}

/**
 * 操作を反映する。`now` は反映した時刻（UTC ISO。`updatedAt` に入れる。1回の呼び出しで1つの値）。
 * 結果は並べ替えた順の `ack`（Watch の context に返す）。`access !== 'full'` の時は状態を変えない（同じ参照を返す）。
 */
export function applyWatchOps(
  state: ProPlusStateV2, ops: readonly WatchOp[], access: ProPlusAccess, now: string,
): { state: ProPlusStateV2; results: WatchOpAck[] } {
  const sorted = sortWatchOps(ops);
  if (access !== 'full') return { state, results: sorted.map((o) => ({ opId: o.opId, result: 'rejected_locked' as const })) };

  let listItems = state.listItems;
  let reminders = state.reminders;
  const results: WatchOpAck[] = [];
  for (const op of sorted) {
    const at = atMs(op.at);
    let result: WatchOpResult;
    if (op.kind === 'check_list_item' || op.kind === 'uncheck_list_item') {
      const cur = listItems.find((i) => i.id === op.targetId && i.deletedAt === null);
      if (!cur) result = 'missing';
      else if (Number.isNaN(at) || !(at > fieldMs(cur.checkChangedAt, cur.createdAt))) result = 'stale';
      else {
        const checked = op.kind === 'check_list_item';
        const next = { ...cur, checked, checkedAt: checked ? op.at : null, checkChangedAt: op.at, updatedAt: now };
        listItems = listItems.map((i) => (i.id === cur.id ? next : i));
        result = 'applied';
      }
    } else if (op.kind === 'complete_reminder' || op.kind === 'uncomplete_reminder') {
      const cur = reminders.find((r) => r.id === op.targetId && r.deletedAt === null);
      if (!cur) result = 'missing';
      else if (Number.isNaN(at) || !(at > fieldMs(cur.doneChangedAt, cur.createdAt))) result = 'stale';
      else {
        const done = op.kind === 'complete_reminder';
        const next = { ...cur, doneAt: done ? op.at : null, doneChangedAt: op.at, updatedAt: now };
        reminders = reminders.map((r) => (r.id === cur.id ? next : r));
        result = 'applied';
      }
    } else {
      result = 'missing'; // 知らない種類の操作は捨てる（新しい Watch が先に出た時など）
    }
    results.push({ opId: op.opId, result });
  }
  const changed = listItems !== state.listItems || reminders !== state.reminders;
  return { state: changed ? { ...state, listItems, reminders } : state, results };
}
