// Web用: expo-sqlite を使わず localStorage から読む（Metro は `.native.ts` を iOS/Android で優先採用する。`use-trip-reader.native.ts` が実体）。
import { useCallback } from 'react';

const TRIPS_KEY = 'travelrate:trips';

/** `ended`：終了した（アーカイブ済み。`archived_at` が null でない）旅行か（H-X25：終了した旅行のリマインダーは鳴らさない） */
export type TripNameRow = { id: number; name: string; ended: boolean };

/**
 * 旅行の id と名前と終了の印を**読むだけ**の入口（**アーカイブ済み〈終了した〉旅行を含む**）。`useTrips()` と違い、使用中の旅行を選ばず・通貨の設定を変えない
 * （画面を開いただけで副作用を起こさない）。Pro+ の画面の「旅行がまだあるか」の確かめと、旅行の名前を引く所が使う。読み取りに失敗したら投げる（呼び手が決める）
 */
export function useTripReader(): { readAllTrips: () => Promise<TripNameRow[]> } {
  const readAllTrips = useCallback(async (): Promise<TripNameRow[]> => {
    const raw = localStorage.getItem(TRIPS_KEY);
    if (!raw) return [];
    const rows = JSON.parse(raw) as { id?: unknown; name?: unknown; archived_at?: unknown }[];
    return rows.map((r) => ({ id: typeof r.id === 'number' ? r.id : 0, name: typeof r.name === 'string' ? r.name : '', ended: r.archived_at !== null && r.archived_at !== undefined }));
  }, []);
  return { readAllTrips };
}
