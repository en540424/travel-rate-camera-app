/**
 * 旅行の id と名前（**終了した旅行〈アーカイブ済み〉も含む**）。「前の旅行から写す」の元を選ぶ（W-15。前の旅行は、たいてい終了している）・
 * 別の旅行の項目・メモ・リマインダーを id で直接開いた時に、その旅行の名前を出す（アーカイブ済みの旅行でも名前が出る）ために使う。
 * 旅行の名前だけを読む（`useTripReader`＝旅行の表の読み取りだけ。旅行ごとの記録の合計・履歴は読まない。使用中の旅行を選ばない・変えない）。
 * 画面は `.then` を書かない（結果を読む書き方を画面に残さない）ので、読み込みはここへ置く。`enabled` が偽の間は読まない（`idle`）。
 * 読み取りが失敗したら握って `failed`（画面は「読めなかった」を出す。「読み込み中」のまま止めない）
 */
import { useEffect, useState } from 'react';

import { useTripReader, type TripNameRow } from '@/hooks/use-trip-reader';

export type TripNameEntry = TripNameRow;
export type TripNamesStatus = 'idle' | 'loading' | 'ready' | 'failed';
export type TripNames = { status: TripNamesStatus; trips: TripNameEntry[] };

const IDLE: TripNames = { status: 'idle', trips: [] };

export function useAllTripNames(enabled: boolean = true): TripNames {
  const { readAllTrips } = useTripReader();
  const [state, setState] = useState<TripNames>({ status: 'loading', trips: [] });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    readAllTrips()
      .then((trips) => alive && setState({ status: 'ready', trips }))
      .catch(() => alive && setState({ status: 'failed', trips: [] }));
    return () => { alive = false; };
  }, [enabled, readAllTrips]);
  return enabled ? state : IDLE;
}
