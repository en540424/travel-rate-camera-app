/**
 * メモ候補の翻訳の流れ（GX-09 U4・設計書 §2-2 の 5・§4-3・§6-8）。画面（`index.tsx`）は結ぶだけ。
 *
 * 訳元の組を**1つずつ順に**送る（`Promise.all` を使わない：native の窓口は設定を1つ持ち、組を切り替えると走り直すため）。
 * 組ごとに世代を確かめ、古ければ残りの組を送らずに捨てる。訳元の無い行は原文1段（`idle`）で出す。
 * legacy は1組（全行）なので、今の「全行を1回で送り、戻りを入れる」流れと同じ（呼び方・結果の入れ方・失敗の時の形）。
 * 翻訳の内容はここでも保存しない（画面の state に渡すだけ）。
 */
import type { MemoTranslationRequest } from '@/lib/translation-plan-core';
import { createPendingCandidates } from '@/lib/translation-service';
import type { MemoCandidate, TranslateMemoLinesParams, TranslateMemoLinesResult } from '@/lib/translation-types';

/** 翻訳を始める前の候補。組に入る行は翻訳待ち（`pending`）・入らない行は原文1段（`idle`）。件数・順序は memoLines のまま */
export function initialMemoCandidates(memoLines: string[], requests: readonly MemoTranslationRequest[]): MemoCandidate[] {
  const candidates: MemoCandidate[] = memoLines.map((line) => ({ originalText: line, translationStatus: 'idle' as const }));
  for (const request of requests) {
    const pending = createPendingCandidates(request.params.lines, request.params.sourceLanguage);
    request.lineIndexes.forEach((lineIndex, position) => {
      candidates[lineIndex] = pending[position];
    });
  }
  return candidates;
}

/** 1組の結果を、行の番号で元の並びへ戻して入れる */
export function mergeMemoGroupResult(
  current: readonly MemoCandidate[],
  lineIndexes: readonly number[],
  groupCandidates: readonly MemoCandidate[],
): MemoCandidate[] {
  const next = [...current];
  lineIndexes.forEach((lineIndex, position) => {
    next[lineIndex] = groupCandidates[position] ?? next[lineIndex];
  });
  return next;
}

/** 想定外の例外の時：まだ翻訳待ちの候補を失敗にする（訳文が入った候補は残す） */
export function failPendingMemoCandidates(candidates: readonly MemoCandidate[]): MemoCandidate[] {
  return candidates.map((candidate) =>
    candidate.translationStatus === 'pending'
      ? { ...candidate, translationStatus: 'failed' as const, errorCode: 'translation_failed' as const }
      : candidate,
  );
}

export async function runMemoTranslation({
  memoLines,
  requests,
  generation,
  currentGeneration,
  translate,
  publish,
  onResult,
  onError,
}: {
  memoLines: string[];
  requests: readonly MemoTranslationRequest[];
  generation: number;
  /** 今の世代（画面の ref の値）。呼ぶたびに読む */
  currentGeneration: () => number;
  translate: (params: TranslateMemoLinesParams) => Promise<TranslateMemoLinesResult>;
  /** 候補を画面の state へ入れる（まず原文の候補・組ごとの結果・失敗の時） */
  publish: (candidates: MemoCandidate[]) => void;
  /** 開発用の診断（結果と、捨てたか） */
  onResult?: (result: TranslateMemoLinesResult, isStale: boolean) => void;
  onError?: (error: unknown) => void;
}): Promise<void> {
  // 翻訳を待たずに原文候補を即表示する（OCR完了が翻訳待ちにならないようにする）
  let candidates = initialMemoCandidates(memoLines, requests);
  publish(candidates);
  for (const request of requests) {
    let result: TranslateMemoLinesResult;
    try {
      result = await translate({ ...request.params, generation });
    } catch (error) {
      // TranslationServiceはrejectしない設計だが、想定外の例外でも現世代の候補を「翻訳中…」のまま放置しない
      onError?.(error);
      if (generation !== currentGeneration()) return;
      publish(failPendingMemoCandidates(candidates));
      return;
    }
    const isStale = result.generation !== currentGeneration();
    onResult?.(result, isStale);
    if (isStale) return; // 古い世代の結果はstateへ反映しない。残りの組も送らない
    candidates = mergeMemoGroupResult(candidates, request.lineIndexes, result.candidates);
    publish(candidates);
  }
}
