/**
 * PX-07：この起動で消えたと分かった旅行の id（HD-09。設計書 §6-1「開いたままの記録の画面」）。メモリだけ（id は再利用されないので、次の起動では要らない）。
 * 入れるのは「旅行の行が無い」と分かった後だけ（生きた旅行の記録を隠さない）。
 */
import { create } from 'zustand';

interface DeletedTripsStore {
  ids: ReadonlySet<number>;
  add: (tripIds: readonly number[]) => void;
}

export const useDeletedTripsStore = create<DeletedTripsStore>((set) => ({
  ids: new Set<number>(),
  add: (tripIds) => {
    if (tripIds.length === 0) return;
    set((s) => ({ ids: new Set([...s.ids, ...tripIds]) }));
  },
}));

export const markTripsDeleted = (tripIds: readonly number[]): void => useDeletedTripsStore.getState().add(tripIds);
