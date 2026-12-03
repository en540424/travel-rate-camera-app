/**
 * 旅行の id と名前（終了していない旅行）。別の旅行の項目・メモを id で直接開いた時に、その旅行の名前を出すために使う（W-14・W-15）。
 * 画面は `.then` を書かない（結果を読む書き方を画面に残さない）ので、読み込みはここへ置く。`enabled` が偽の間は読まない。
 * 名前を引けない旅行（終了した旅行など）は一覧に出ない＝画面は名前なしの案内にする
 */
import { useEffect, useState } from 'react';

import { useTrips } from '@/hooks/use-trips';

export type TripName = { id: number; name: string };

export function useTripNames(enabled: boolean): TripName[] {
  const { loadTrips } = useTrips();
  const [trips, setTrips] = useState<TripName[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadTrips().then((rows) => alive && setTrips(rows.map((r) => ({ id: r.id, name: r.name })))).catch(() => undefined);
    return () => { alive = false; };
  }, [enabled, loadTrips]);
  return trips;
}
