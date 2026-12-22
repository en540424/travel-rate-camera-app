/**
 * 横断検索の結果の見せ方（`buildSearchView`）を、入力が変わった時だけ作り直す（W-18）。画面の再描画のたびに全件を走査しない
 * （検索欄に打つたびの再描画では、間引いた語・データ・旅行の名前・記録のメモの結果のどれも変わらない）。
 * 画面の言語（分けた語の表）と今の時刻（これからの予定を先に）はここで読む。今の時刻は、画面に入った時・戻った時に取り直す
 * `ready` が偽（`upsell`・読み込み中・読み込めない）の間は **検索しない**（`null`）。判断は `lib/proplus/search-screen-core.ts` の純粋関数
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

import { useAppLanguage } from '@/i18n';
import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import { buildSearchView, type HistorySearchState, type SearchView, type TripNamesInput } from '@/lib/proplus/search-screen-core';

export function useSearchView(i: { ready: boolean; state: ProPlusStateV2; term: string; names: TripNamesInput; history: HistorySearchState }): SearchView | null {
  const { ready, state, term, names, history } = i;
  const language = useAppLanguage();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useFocusEffect(useCallback(() => { setNowMs(Date.now()); }, []));
  return useMemo(
    () => (ready ? buildSearchView({ state, term, names, history, language, nowMs }) : null),
    [ready, state, term, names, history, language, nowMs],
  );
}
