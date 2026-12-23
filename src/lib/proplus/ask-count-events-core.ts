/**
 * PP-10 の件数の記録（設計書 pp01-pp09-pp10 §3-8）：振り分けの結果から、数える 1 件を決める。純粋な部品。
 * 打った文・結果・旅行の id・時刻は持たない。月は保存の側（`ask-count-storage`）が足す。
 */
import type { AskCountEvent, AskFact, ConsultRoute, SearchRoute } from './ask-route-core';

export type AskCount = Omit<AskCountEvent, 'month'>;

/** 端末の答えが「0 件・未登録」か。読めないだけの答えは null（どちらにも数えない） */
function factsResult(facts: readonly AskFact[]): 'answered' | 'empty' | null {
  const read = facts.filter((f) => f.kind !== 'unreadable');
  if (read.length === 0) return null;
  const none = (f: AskFact) => f.kind === 'not_registered' || f.kind === 'none_upcoming' || f.kind === 'no_reminder_soon'
    || (f.kind === 'count' && f.value === 0);
  return read.every(none) ? 'empty' : 'answered';
}

/** 相談の欄の 1 回の送信 */
export function consultCount(route: ConsultRoute): AskCount | null {
  if (route.kind === 'offer') return { entry: 'consult', layer: route.layer, id: route.offer.use, result: 'offered' };
  if (route.kind !== 'local') return null;
  if (route.layer === 1) return { entry: 'consult', layer: 1, id: null, result: 'answered' };
  const result = factsResult(route.answer.facts);
  return result === null || route.answer.rule === null ? null : { entry: 'consult', layer: 2, id: route.answer.rule, result };
}

/** 検索の欄の 1 回（離れる時か行を開いた時） */
export function searchCount(route: SearchRoute): AskCount | null {
  if (route.kind === 'none') return { entry: 'search', layer: 1, id: null, result: 'empty' };
  if (route.kind !== 'local') return null;
  const { answer } = route;
  // 当たりが無く、記録のメモがまだ読めていないだけ
  if (answer.hits === null) return null;
  if (route.layer === 1 || answer.rule === null) return { entry: 'search', layer: 1, id: null, result: 'answered' };
  return { entry: 'search', layer: 2, id: answer.rule, result: 'answered' };
}
