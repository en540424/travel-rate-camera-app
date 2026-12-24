/**
 * Watch・ウィジェットからの操作を iPhone の状態へ反映する（純粋関数）。設計書 §5-5「操作の記録」「競合の規則」・INV-18・INV-24。
 *
 * ■ 規則（world-data §5-5 が正。pp12-16 §3-5・§3-7 の「3種類」「行の `updatedAt` と比べる」は古い）
 * - 操作は4種類：`check_list_item`・`uncheck_list_item`・`complete_reminder`・`uncomplete_reminder`
 * - **操作の対象の欄ごとの時刻**と比べる（`ListItem.checkChangedAt`・`Reminder.doneChangedAt`。無い時は `createdAt`）。
 *   `op.at` が欄の時刻より**新しい時だけ**反映する。同じか古い時は `stale`（捨てる。iPhone の値が残る）
 * - 同じ回に届いた操作は `(at, deviceId, opId)` の順に並べてから1件ずつ当てる（届いた順に結果が依らない）。この3つが同じで中身が違う
 *   2件は、決まった順（種類 → 対象の id の文字列）で並べる（全順列で結果が1つに決まる）
 * - アクセスが `full` でない時は全部 `rejected_locked`（状態は同じ参照のまま。閲覧のみ）
 * - 対象が無い・論理削除されている・種類が違う（`check_list_item` に Reminder の id など）・操作の種類が不明 → `missing`
 * - **`at` の形は「`Z` か `±hh:mm` 付きの ISO 8601」だけ**（`2026-12-03T10:00:00Z`・`…:00.000+09:00`）。それ以外（時刻帯の無い文字列・日付だけ・
 *   暦に無い日付・文字列でない値）は `stale`（iPhone の値を残す側へ倒す）
 * - **未来の時刻の扱い：比べる時刻と、欄に書く時刻は `min(op.at, now)`**（`now` は反映した時刻）。Watch の時計が進んでいても、
 *   欄の時刻が未来にならないので、その後の正しい時計の操作が負け続けない。書く時刻は UTC の ISO 文字列（`toISOString()`）
 * - **同じ回に同じ欄を変える操作が `now` に切られて同時刻になる時**は、元の `at` が後の方を勝たせ、どちらも `applied`。
 *   対象は「この回の操作が書いた欄」だけで、iPhone の値（この回の前の欄の時刻）には上の比べ方だけを使う。元の `at` が同じ2件は2件目が `stale`
 * - 反映した行の `updatedAt` は `now`（欄の時刻は `min(op.at, now)`）
 * - 時刻は文字列でなく**ミリ秒に直して**比べる（`2026-12-03T00:00:00Z` と `…:00.000Z` のように桁が違っても同じ時刻）。
 *   行の欄の時刻が読めない時は、どんな操作より古いものとして扱う（その欄を変えられなくならないように）
 * - 限界：`at` は送り手の端末の時刻で、iPhone と Watch の時計のずれは検査できない（進んだ時計は `now` で頭を押さえるだけ）。
 *   後に押した操作が先の回に届き、前に押した操作が次の回に届いて、その `at` がまだ未来なら、前の操作が勝つ（回をまたぐ順は比べられない）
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

/** `Z` か `±hh:mm` の付いた ISO 8601（秒・小数は省いてよい）。時刻帯の無い形はここで落とす */
const AT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:(Z)|([+-])(\d{2}):(\d{2}))$/;

/**
 * `op.at` をミリ秒（UTC）にする。形が「`Z` か `±hh:mm` 付きの ISO 8601」でない・暦に無い日付・範囲外（時 24 以上など）・1000 年より前は null。
 * `Date.parse` の寛容な読み方（日付だけ・時刻帯なし・`Feb 30` を翌月へ繰り上げるなど）に頼らず、自分で計算する（実行環境の違いを避ける）
 */
export function parseOpAt(at: unknown): number | null {
  if (typeof at !== 'string') return null;
  const m = AT_PATTERN.exec(at);
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const sec = m[6] === undefined ? 0 : Number(m[6]);
  const fracMs = m[7] === undefined ? 0 : Number(`${m[7]}00`.slice(0, 3));
  if (y < 1000 || mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return null;
  if (d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  let offsetMin = 0;
  if (m[8] === undefined) {
    const oh = Number(m[10]);
    const om = Number(m[11]);
    if (oh > 23 || om > 59) return null;
    offsetMin = (m[9] === '-' ? -1 : 1) * (oh * 60 + om);
  }
  return Date.UTC(y, mo - 1, d, h, mi, sec, fracMs) - offsetMin * 60_000;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * `(at, deviceId, opId)` の順（`at` はミリ秒に直して比べる。読めない `at` は先頭へ寄せる）。この3つが同じで中身が違う2件は、
 * 種類 → 対象の id → `at` の文字列の順（全順列で同じ並びになるように、全部の欄で決める）
 */
export function sortWatchOps(ops: readonly WatchOp[]): WatchOp[] {
  return [...ops].sort((a, b) => {
    const na = parseOpAt(a.at) ?? -Infinity;
    const nb = parseOpAt(b.at) ?? -Infinity;
    if (na !== nb) return na < nb ? -1 : 1;
    return cmp(String(a.deviceId), String(b.deviceId)) || cmp(String(a.opId), String(b.opId))
      || cmp(String(a.kind), String(b.kind)) || cmp(String(a.targetId), String(b.targetId)) || cmp(String(a.at), String(b.at));
  });
}

function fieldMs(changedAt: string | null | undefined, createdAt: string): number {
  const m = Date.parse(changedAt ?? createdAt);
  return Number.isNaN(m) ? -Infinity : m;
}

/**
 * 操作を反映する。`now` は反映した時刻（UTC ISO。`updatedAt` に入れる・`op.at` の頭を押さえる。1回の呼び出しで1つの値）。
 * 呼び手（W-13）は、**`canDrainWatchOps(access, loadStatus)`（`full` で `ok`）の時だけ**呼び、反映して保存できた後で `ops/` のファイルを消す。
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
  const nowMs = Date.parse(now);
  /** この回の操作が書いた欄（種類と対象の id）→ 書いた操作の元の `at`（ミリ秒） */
  const written = new Map<string, number>();
  /** 欄の時刻より新しい、または、この回の前の操作が書いた欄へ元の `at` が後の操作を当てる */
  const wins = (key: string, raw: number, eff: number, field: number): boolean => {
    const prev = written.get(key);
    return eff > field || (prev !== undefined && raw > prev && eff >= field);
  };
  for (const op of sorted) {
    // 比べる時刻と、欄に書く時刻は `min(op.at, now)`（読めない `at` は null）
    const parsed = parseOpAt(op.at);
    const effMs = parsed === null ? null : Number.isNaN(nowMs) ? parsed : Math.min(parsed, nowMs);
    const at = effMs === null ? NaN : effMs;
    const stamp = effMs === null ? '' : new Date(effMs).toISOString();
    let result: WatchOpResult;
    if (op.kind === 'check_list_item' || op.kind === 'uncheck_list_item') {
      const cur = listItems.find((i) => i.id === op.targetId && i.deletedAt === null);
      if (!cur) result = 'missing';
      else if (parsed === null || !wins(`check:${cur.id}`, parsed, at, fieldMs(cur.checkChangedAt, cur.createdAt))) result = 'stale';
      else {
        written.set(`check:${cur.id}`, parsed);
        const checked = op.kind === 'check_list_item';
        const next = { ...cur, checked, checkedAt: checked ? stamp : null, checkChangedAt: stamp, updatedAt: now };
        listItems = listItems.map((i) => (i === cur ? next : i));
        result = 'applied';
      }
    } else if (op.kind === 'complete_reminder' || op.kind === 'uncomplete_reminder') {
      const cur = reminders.find((r) => r.id === op.targetId && r.deletedAt === null);
      if (!cur) result = 'missing';
      else if (parsed === null || !wins(`done:${cur.id}`, parsed, at, fieldMs(cur.doneChangedAt, cur.createdAt))) result = 'stale';
      else {
        written.set(`done:${cur.id}`, parsed);
        const done = op.kind === 'complete_reminder';
        const next = { ...cur, doneAt: done ? stamp : null, doneChangedAt: stamp, updatedAt: now };
        reminders = reminders.map((r) => (r === cur ? next : r));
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
