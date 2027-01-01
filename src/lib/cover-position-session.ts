/**
 * 表紙の「位置を決める」画面（`src/app/trip-cover-position.tsx`）との受け渡し。1 回に 1 つだけ。
 * 画面の移動の引数には写真の場所を載せない（端末の中の置き場が履歴や記録に残る）。手本は `currency-picker-core.ts` の `requestCurrencyPick`。
 *
 * 呼び手は `openCoverPosition` で渡す物と受け取り口を置いてから画面を開き、自分が消える時に返された関数を呼ぶ。
 * 位置の画面は、開いた時に `currentCoverPosition` で読み、「これにする」で `deliverCoverPosition` を呼ぶ。「やめる」では何も呼ばない。
 */
import type { CoverDraft } from '@/lib/trip-cover-core';

export type CoverPositionRequest = {
  draft: CoverDraft;
  /** 写真の上に重ねて見せる文（旅行ホームと同じ見え方） */
  name: string;
  meta: string;
  /** 下書きを受け取る。「別の写真」で写真も替わっている事がある */
  onDone: (draft: CoverDraft) => void;
};

let current: CoverPositionRequest | null = null;

export function openCoverPosition(request: CoverPositionRequest): () => void {
  current = request;
  return () => {
    if (current === request) current = null;
  };
}

export const currentCoverPosition = (): CoverPositionRequest | null => current;

/** 渡せたら true。渡した後は空になる（続けて押しても 2 回は渡さない） */
export function deliverCoverPosition(draft: CoverDraft): boolean {
  const request = current;
  if (request === null) return false;
  current = null;
  request.onDone(draft);
  return true;
}
