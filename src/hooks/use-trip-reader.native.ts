import { useSQLiteContext } from 'expo-sqlite';
import { useCallback } from 'react';

import { getAllTrips } from '@/db/queries/trips';

/** `ended`：終了した（アーカイブ済み。`archived_at` が null でない）旅行か（H-X25：終了した旅行のリマインダーは鳴らさない） */
export type TripNameRow = { id: number; name: string; ended: boolean };

/**
 * 旅行の id と名前と終了の印を**読むだけ**の入口（**アーカイブ済み〈終了した〉旅行を含む**）。`useTrips()` と違い、使用中の旅行を選ばず・通貨の設定を変えない
 * （画面を開いただけで副作用を起こさない）。Pro+ の画面の「旅行がまだあるか」の確かめと、旅行の名前を引く所が使う。読み取りに失敗したら投げる（呼び手が決める）。
 * 読むのは既存の `getAllTrips`（旅行の表の SELECT）だけ。ここでは何も書かない
 */
export function useTripReader(): { readAllTrips: () => Promise<TripNameRow[]> } {
  const db = useSQLiteContext();
  const readAllTrips = useCallback(async (): Promise<TripNameRow[]> => (await getAllTrips(db)).map((r) => ({ id: r.id, name: r.name, ended: r.archived_at !== null })), [db]);
  return { readAllTrips };
}
