/**
 * 検索の欄の件数の記録（PP-10 §3-8）。返す関数は行を開く時に呼ぶ。画面を離れる時はこの hook が数える。同じ語は 1 回だけ（打つたびには数えない）。
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { useAppLanguage } from '@/i18n';
import { searchCount } from '@/lib/proplus/ask-count-events-core';
import { recordAskCount } from '@/lib/proplus/ask-count-storage';
import { routeSearch } from '@/lib/proplus/ask-route-core';
import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import type { HistorySearchState } from '@/lib/proplus/search-screen-core';

export function useAskSearchCount(args: { ready: boolean; state: ProPlusStateV2; term: string; history: HistorySearchState }): () => void {
  const language = useAppLanguage();
  const latest = useRef({ ...args, language });
  useEffect(() => { latest.current = { ...args, language }; });
  const counted = useRef<string | null>(null);
  const count = useCallback(() => {
    const { ready, state, term, history, language: lang } = latest.current;
    if (!ready || counted.current === term) return;
    const found = searchCount(routeSearch({ text: term, language: lang, state, nowMs: Date.now(), history }));
    if (found === null) return;
    counted.current = term;
    void recordAskCount(found);
  }, []);
  useFocusEffect(useCallback(() => count, [count]));
  return count;
}
