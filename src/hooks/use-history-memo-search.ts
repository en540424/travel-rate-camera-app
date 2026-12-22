/**
 * 記録のメモの検索（Pro+ の横断検索・W-18）。読むのは `searchHistoryMemo`（SELECT だけの新しいクエリ）。**書かない**。
 * 画面が `ready`（`enabled`）で語が空でない時だけ読む（`upsell` などでは DB を読まない）。
 * **古い結果は捨てる**：語が変わった後に、前の語の結果が遅れて届いても使わない（`createLatestGate` の券。判断は `search-screen-core.ts` の純粋関数）。
 * 読み取りの失敗は握って `failed`（画面は「読めなかった」を出す。メモリの結果は出し続ける）。Web は `use-history-memo-search.web.ts`
 */
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';

import { HISTORY_MEMO_LIMIT_DEFAULT, searchHistoryMemo } from '@/db/queries/history-search';
import { useAppLanguage } from '@/i18n';
import {
  createLatestGate, resolveHistorySearch, shouldSearchHistory,
  type HistoryDone, type HistorySearchState,
} from '@/lib/proplus/search-screen-core';

export function useHistoryMemoSearch(term: string, enabled: boolean): HistorySearchState {
  const db = useSQLiteContext();
  const language = useAppLanguage();
  const gate = useRef(createLatestGate());
  const [done, setDone] = useState<HistoryDone | null>(null);
  const active = shouldSearchHistory({ enabled, term });
  useEffect(() => {
    const g = gate.current;
    if (!active) {
      g.cancel();
      return;
    }
    const ticket = g.begin();
    searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT, language)
      .then((r) => { if (g.isLatest(ticket)) setDone({ term, ok: true, rows: r.rows, hasMore: r.hasMore, scanCapped: r.scanCapped }); })
      .catch(() => { if (g.isLatest(ticket)) setDone({ term, ok: false }); });
    return () => g.cancel();
  }, [db, term, active, language]);
  // 同じ入力なら同じ値（画面の再描画のたびに新しい値を作らない：`useSearchView` の再計算を、入力が変わった時だけにする）
  return useMemo(() => resolveHistorySearch({ enabled, term, done }), [enabled, term, done]);
}
