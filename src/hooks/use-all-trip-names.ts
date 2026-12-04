/**
 * 旅行の id と名前（**終了した旅行〈アーカイブ済み〉も含む**）。「前の旅行から写す」の元を選ぶ（W-15。前の旅行は、たいてい終了している）・
 * 別の旅行の項目・メモ・リマインダーを id で直接開いた時に、その旅行の名前を出す（アーカイブ済みの旅行でも名前が出る）ために使う。
 * 旅行の名前だけを読む（`useTripReader`＝旅行の表の読み取りだけ。旅行ごとの記録の合計・履歴は読まない。使用中の旅行を選ばない・変えない）。
 * 画面は `.then` を書かない（結果を読む書き方を画面に残さない）ので、読み込みはここへ置く。`enabled` が偽の間は読まない（`idle`）。
 * 読み取りが失敗したら握って `failed`（画面は「読めなかった」を出す。「読み込み中」のまま止めない）。
 * `enabled` が偽 → 真へ切り替わった時は、前の結果を残さず `loading` へ戻す（判断は `trip-names-core.ts`。結果に「読み込みを始めた時の世代」を付けて持つ）
 */
import { useEffect, useState } from 'react';

import { useTripReader, type TripNameRow } from '@/hooks/use-trip-reader';
import { nextTripNamesEpoch, resolveTripNames, type TripNamesResult, type TripNamesView } from '@/lib/proplus/trip-names-core';

export type TripNameEntry = TripNameRow;
export type { TripNamesStatus } from '@/lib/proplus/trip-names-core';
export type TripNames = TripNamesView<TripNameEntry>;

export function useAllTripNames(enabled: boolean = true): TripNames {
  const { readAllTrips } = useTripReader();
  // 世代：`enabled` が偽 → 真へ切り替わるたびに進める（描画の中で前の値と比べる。effect の中で状態を戻さない）
  const [prevEnabled, setPrevEnabled] = useState(enabled);
  const [epoch, setEpoch] = useState(0);
  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled);
    setEpoch(nextTripNamesEpoch({ prevEnabled, enabled, epoch }));
  }
  const [result, setResult] = useState<TripNamesResult<TripNameEntry>>({ epoch: 0, status: 'loading', trips: [] });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    readAllTrips()
      .then((trips) => alive && setResult({ epoch, status: 'ready', trips }))
      .catch(() => alive && setResult({ epoch, status: 'failed', trips: [] }));
    return () => { alive = false; };
  }, [enabled, epoch, readAllTrips]);
  return resolveTripNames({ enabled, epoch, result });
}
