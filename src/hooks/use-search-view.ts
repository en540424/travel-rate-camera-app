/**
 * 横断検索の結果の見せ方（`buildSearchView`）を、入力が変わった時だけ作り直す（W-18）。画面の再描画のたびに全件を走査しない
 * （検索欄に打つたびの再描画では、間引いた語・データ・旅行の名前・記録のメモの結果のどれも変わらない）。
 * `ready` が偽（`upsell`・読み込み中・読み込めない）の間は **検索しない**（`null`）。判断は `lib/proplus/search-screen-core.ts` の純粋関数
 */
import { useMemo } from 'react';

import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import { buildSearchView, type HistorySearchState, type SearchView, type TripNamesInput } from '@/lib/proplus/search-screen-core';

export function useSearchView(i: { ready: boolean; state: ProPlusStateV2; term: string; names: TripNamesInput; history: HistorySearchState }): SearchView | null {
  const { ready, state, term, names, history } = i;
  return useMemo(() => (ready ? buildSearchView({ state, term, names, history }) : null), [ready, state, term, names, history]);
}
