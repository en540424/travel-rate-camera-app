/**
 * 旅行の id と名前（**終了した旅行も含む**）。「前の旅行から写す」の元を選ぶために使う（W-15。前の旅行は、たいてい終了している）。
 * 旅行の一覧の画面と同じ読み方（`useAllHistory` の `tripMap`）。読み終えるまでは空（画面は「読み込み中」を出す）
 */
import { useAllHistory } from '@/hooks/use-all-history';

export type TripNameEntry = { id: number; name: string };

export function useAllTripNames(): TripNameEntry[] {
  const { tripMap } = useAllHistory();
  return [...tripMap.values()].map((r) => ({ id: r.id, name: r.name }));
}
