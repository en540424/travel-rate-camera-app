/**
 * 為替の画面用の状態（W-09・設計書 §4-11）：スナップショットの要約・古さの確認 `staleConfirmed`・取得中か・最後の失敗。
 * **メモリだけ**（保存しない。保存は `lib/fx/fx-storage*.ts` の kv）。型だけを core から import する（通信の側を import しない）。
 *
 * - `staleConfirmed`：7日超の値を使うと利用者が確かめた旅行（旅行ごと・アプリを閉じるまで）。**値は確かめた時の取得日時**を持つ：
 *   旅行の自動の値が新しい取得に変わったら、確認は自動で外れる（古い確認が新しい値に居座らない）。
 *   **`useResolvedTripRate` の中では読まない**（W-09 の条件①）：読んで第2引数へ渡すのは画面（呼び手。`useStaleConfirmed`）
 * - `applyRunResult`：`fx-service` の結果の写し。**通信しなかった（`skipped`）時は何もしない**（今の利用者の store は1文字も変わらない）
 */
import { create } from 'zustand';

import type { FxFetchError } from '@/lib/fx/fx-schedule-core';
import type { FxRunResult, FxTripUpdate } from '@/lib/fx/fx-run-types';
import type { FxProvider, FxSnapshot, FxVia } from '@/lib/fx/fx-snapshot-core';
import type { TripUpdateFailure } from '@/lib/fx/fx-storage-core';

export type FxSnapshotSummary = {
  provider: FxProvider;
  via: FxVia;
  fetchedAt: string;
  receivedAt: string;
  /** 通貨の数（USD を含む） */
  currencyCount: number;
  /** 急変した通貨の数 */
  suspectCount: number;
};

export type FxPendingSurge = Extract<FxTripUpdate, { kind: 'confirm' }>;

export type FxStoreData = {
  snapshot: FxSnapshotSummary | null;
  fetching: boolean;
  /** 最後の取得の失敗（成功で消える） */
  lastFailure: { error: FxFetchError; at: string } | null;
  /** 取得は成功したが、旅行へ反映できなかった（成功で書けた時に消える。`fx_state_v1.tripUpdateFailure` と同じ） */
  tripUpdateFailure: TripUpdateFailure | null;
  /**
   * 確認が要るので書かなかった自動の値（利用者が「新しい値を使う」を押すまで）。W-10 の画面が読む。
   * `reason`：`surge`＝急変／`implausible`＝目安から大きく外れる（`guideRate` が目安。設計書 §4-7-6）
   */
  pendingSurge: FxPendingSurge | null;
  /** 旅行の id → 確かめた時の `auto_rate_fetched_at` */
  staleConfirmed: Readonly<Record<number, string>>;
};

export const INITIAL_FX_STORE_DATA: FxStoreData = {
  snapshot: null,
  fetching: false,
  lastFailure: null,
  tripUpdateFailure: null,
  pendingSurge: null,
  staleConfirmed: {},
};

export function summarizeSnapshot(snapshot: FxSnapshot): FxSnapshotSummary {
  return {
    provider: snapshot.provider,
    via: snapshot.via,
    fetchedAt: snapshot.fetchedAt,
    receivedAt: snapshot.receivedAt,
    currencyCount: Object.keys(snapshot.rates).length,
    suspectCount: snapshot.suspect.length,
  };
}

/** 旅行の7日超の値を、利用者が確かめたか（取得日時が同じ値についてだけ） */
export function isStaleConfirmed(
  staleConfirmed: Readonly<Record<number, string>>,
  tripId: number | null | undefined,
  fetchedAt: string | null | undefined,
): boolean {
  if (typeof tripId !== 'number' || typeof fetchedAt !== 'string') return false;
  return Object.prototype.hasOwnProperty.call(staleConfirmed, tripId) && staleConfirmed[tripId] === fetchedAt;
}

/**
 * 確認待ち：今回が確認なら差し替え、同じ旅行が別の結果（書けた・書けなかった・自動でない）になったら外す。別の旅行の確認待ちは残す。
 * 応答が今の値より古くて書かなかった（`not_newer`）時は、確認待ちを外さない（待っている値は、その古い応答より新しい）
 */
function nextPendingSurge(current: FxPendingSurge | null, update: FxTripUpdate): FxPendingSurge | null {
  if (update.kind === 'confirm') return update;
  if (update.kind === 'skipped' && update.reason === 'not_newer') return current;
  return current !== null && current.tripId === update.tripId ? null : current;
}

/**
 * 実行の結果を状態へ写す（純粋関数）。`skipped`・`error` は変えない（通信していない。ただし `skipped` に `stored` が付く時は、要約と確認待ちだけ写す）。`failed` は最後の失敗だけ足す（スナップショットは残す）。
 * `fetched` は要約を差し替え、失敗の記録を外し、旅行への反映の結果（失敗・急変の確認待ち）を写す。
 */
export function reduceRunResult(data: FxStoreData, result: FxRunResult): FxStoreData {
  switch (result.status) {
    case 'failed':
      return { ...data, lastFailure: { error: result.error, at: result.state.lastAttemptAt ?? '' } };
    case 'fetched': {
      const update = result.tripUpdate;
      return {
        ...data,
        snapshot: summarizeSnapshot(result.snapshot),
        lastFailure: null,
        tripUpdateFailure: result.state.tripUpdateFailure,
        pendingSurge: nextPendingSurge(data.pendingSurge, update),
      };
    }
    case 'skipped': {
      // 通信しなかったが、端末のスナップショットを旅行へ反映した（W-10a の `stored`）：要約と確認待ちだけ写す。
      // 取得の失敗の記録（`lastFailure`）・旅行への反映の失敗の記録（`tripUpdateFailure`）は動かさない（通信していない・状態の kv も書いていない）
      if (result.stored === undefined) return data;
      return {
        ...data,
        snapshot: summarizeSnapshot(result.stored.snapshot),
        pendingSurge: nextPendingSurge(data.pendingSurge, result.stored.tripUpdate),
      };
    }
    default:
      return data;
  }
}

interface FxStore extends FxStoreData {
  setFetching: (fetching: boolean) => void;
  applyRunResult: (result: FxRunResult) => void;
  /** 利用者が「◯日前のレートです。使いますか」を確かめた（`fetchedAt`＝その時の旅行の `auto_rate_fetched_at`） */
  confirmStale: (tripId: number, fetchedAt: string) => void;
  clearPendingSurge: () => void;
}

export const useFxStore = create<FxStore>((set) => ({
  ...INITIAL_FX_STORE_DATA,
  setFetching: (fetching) => set((s) => (s.fetching === fetching ? s : { fetching })),
  applyRunResult: (result) => set((s) => reduceRunResult(s, result)),
  confirmStale: (tripId, fetchedAt) => set((s) => ({ staleConfirmed: { ...s.staleConfirmed, [tripId]: fetchedAt } })),
  clearPendingSurge: () => set({ pendingSurge: null }),
}));

/**
 * 画面が `useResolvedTripRate(trip, staleConfirmed)` の第2引数へ渡す値（呼び手が読む。W-09 の条件①）。
 * `trip` は使用中の旅行（`id`・`auto_rate_fetched_at`）。手動・国内・旅行なしは false。
 */
export function useStaleConfirmed(trip: { id: number; auto_rate_fetched_at?: string | null } | null | undefined): boolean {
  return useFxStore((s) => isStaleConfirmed(s.staleConfirmed, trip?.id, trip?.auto_rate_fetched_at));
}
