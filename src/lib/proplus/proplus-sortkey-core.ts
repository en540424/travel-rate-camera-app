/**
 * 並びの値 `sortKey`（小数）の純粋関数（設計書 §5-2「並び」）。
 * 間に入れる時は前後の平均。差が `PROPLUS_LIMITS.sortKeyMinGap` 未満になったら、そのリスト（同じ `tripId`・`listKind`）だけ
 * 1, 2, 3… に振り直す（利用者の並べ替えの操作の中で行う。Pro+ のデータで、記録ではない）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

export type Sortable = { id: string; sortKey: number };

/** 末尾に足す時の値（今の最大 + 1。空なら 1） */
export function appendSortKey(existing: readonly Sortable[]): number {
  let max = 0;
  for (const x of existing) if (x.sortKey > max) max = x.sortKey;
  return max + 1;
}

/** 前後の間に入れる値。前が無ければ先頭（次 − 1）、次が無ければ末尾（前 + 1）、両方無ければ 1 */
export function sortKeyBetween(prev: number | null, next: number | null): number {
  if (prev === null && next === null) return 1;
  if (prev === null) return (next as number) - 1;
  if (next === null) return prev + 1;
  return (prev + next) / 2;
}

/** 前後の間に入れると差が小さすぎて、振り直しが要るか */
export function needsRebalance(prev: number | null, next: number | null): boolean {
  if (prev === null || next === null) return false;
  return next - prev < PROPLUS_LIMITS.sortKeyMinGap * 2;
}

/** 1, 2, 3… に振り直した新しい値（並びは今の `sortKey` の順・同じ値は id の順）。元の配列は変えない */
export function rebalancedKeys(rows: readonly Sortable[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => a.sortKey - b.sortKey || a.id.localeCompare(b.id));
  return new Map(sorted.map((r, i) => [r.id, i + 1]));
}

/**
 * `moving` を、`afterId`（この項目の直後）へ移す。`afterId` が null なら先頭。`rows` は同じリスト（同じ `tripId`・`listKind`）の
 * 生きている行（`moving` を含んでよい）。戻り値：`moving` の新しい `sortKey` と、振り直しで値が変わった他の行（無ければ空）。
 * `afterId` が `rows` に無い時は null。
 */
export function planMove(
  rows: readonly Sortable[], movingId: string, afterId: string | null,
): { key: number; rebalanced: Map<string, number> } | null {
  const others = rows.filter((r) => r.id !== movingId).sort((a, b) => a.sortKey - b.sortKey || a.id.localeCompare(b.id));
  let idx = -1; // 先頭へ入れる時は -1
  if (afterId !== null) {
    idx = others.findIndex((r) => r.id === afterId);
    if (idx < 0) return null;
  }
  const prev = idx >= 0 ? others[idx].sortKey : null;
  const next = idx + 1 < others.length ? others[idx + 1].sortKey : null;
  if (!needsRebalance(prev, next)) return { key: sortKeyBetween(prev, next), rebalanced: new Map() };
  const re = rebalancedKeys(others);
  const p = idx >= 0 ? (re.get(others[idx].id) as number) : null;
  const n = idx + 1 < others.length ? (re.get(others[idx + 1].id) as number) : null;
  return { key: sortKeyBetween(p, n), rebalanced: re };
}
