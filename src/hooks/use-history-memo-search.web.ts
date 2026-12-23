// Web用: expo-sqlite を使わず localStorage の記録から探す（Metro は `.web.ts` を Web ビルドで優先採用する）。
// 比べ方は `searchHistoryMemo` と同じ（`selectHistoryMemoHits`＝同じ正規化）。読むだけで、書かない。
import { useEffect, useMemo, useRef, useState } from 'react';

import { HISTORY_MEMO_LIMIT_DEFAULT, selectHistoryMemoHits, type HistoryMemoHit } from '@/db/queries/history-search';
import { useAppLanguage } from '@/i18n';
import { searchNeedle } from '@/lib/proplus/proplus-search-core';
import {
  createLatestGate, resolveHistorySearch, shouldSearchHistory,
  type HistoryDone, type HistorySearchState,
} from '@/lib/proplus/search-screen-core';

const HISTORY_KEY = 'travelrate:history';

function loadMemoRows(): HistoryMemoHit[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    return (JSON.parse(raw) as { id?: unknown; memo?: unknown; trip_id?: unknown; created_at?: unknown; entry_date?: unknown }[])
      .filter((r) => typeof r.memo === 'string' && r.memo !== '')
      .map((r) => ({
        id: typeof r.id === 'number' ? r.id : 0,
        memo: r.memo as string,
        trip_id: typeof r.trip_id === 'number' ? r.trip_id : null,
        created_at: typeof r.created_at === 'string' ? r.created_at : '',
        entry_date: typeof r.entry_date === 'string' ? r.entry_date : null,
      }));
  } catch {
    return [];
  }
}

/** `attempt`＝同じ語を読み直したい時に進める番号（前の番号の結果は使わない） */
export function useHistoryMemoSearch(term: string, enabled: boolean, attempt = 0): HistorySearchState {
  const language = useAppLanguage();
  const gate = useRef(createLatestGate());
  const [done, setDone] = useState<(HistoryDone & { attempt: number }) | null>(null);
  const active = shouldSearchHistory({ enabled, term });
  useEffect(() => {
    const g = gate.current;
    if (!active) {
      g.cancel();
      return;
    }
    const ticket = g.begin();
    Promise.resolve()
      .then(() => selectHistoryMemoHits(loadMemoRows(), searchNeedle(term), HISTORY_MEMO_LIMIT_DEFAULT, false, language))
      .then((r) => { if (g.isLatest(ticket)) setDone({ attempt, term, ok: true, rows: r.rows, hasMore: r.hasMore, scanCapped: r.scanCapped }); })
      .catch(() => { if (g.isLatest(ticket)) setDone({ attempt, term, ok: false }); });
    return () => g.cancel();
  }, [term, active, language, attempt]);
  // 同じ入力なら同じ値（画面の再描画のたびに新しい値を作らない：`useSearchView` の再計算を、入力が変わった時だけにする）
  return useMemo(() => resolveHistorySearch({ enabled, term, done: done?.attempt === attempt ? done : null }), [enabled, term, done, attempt]);
}
