/**
 * `fx-service` の入出力の型（W-09）。**型だけ**で、通信の側（`fx-source*`・`fx-service`・`fx-storage`）を import しない
 * （store・画面が結果の型を読めるように分ける。INV-10 の静的テスト 2・3 に触れない）。
 */
import type { PlanTier } from '../plan-tier-core';
import type { ApplyTrip } from './fx-apply-core';
import type { FxFetchError, FxTrigger } from './fx-schedule-core';
import type { AutoRateValue, FxSnapshot } from './fx-snapshot-core';
import type { FxStoredState, TripUpdateFailureReason } from './fx-storage-core';

/**
 * 旅行の読み書き（ネイティブは DB・Web は localStorage の実体は `src/db/queries/fx-trip-access.ts`。`lib/fx` は DB の物を import しない）。
 * `Row` は旅行の行の型（呼び手の `TripRow`。`ApplyTrip` の部分型）
 */
export type FxTripAccess<Row extends ApplyTrip = ApplyTrip> = {
  /** アーカイブされていない旅行 */
  listTrips(): Promise<Row[]>;
  /** 1件読む（書いた後の読み直し用。無ければ null） */
  getTrip(id: number): Promise<Row | null>;
  /** 書く直前の検査（`trip-auto-rate.ts` の `parseAutoRateValue` と同じ規則）。通らなければ null */
  parseValue(value: unknown): AutoRateValue | null;
  /** 自動の値を書く（条件つきの1文。書けた＝true・条件に合わず0件＝false。DB が失敗なら投げる） */
  setTripAutoRate(id: number, value: AutoRateValue): Promise<boolean>;
};

export type FxRunRequest = { trigger: FxTrigger; tier: PlanTier };

export type FxRunHooks = {
  /** 通信を始める直前に呼ぶ（画面の「取得中」の印。通信しない時は呼ばない） */
  onFetchStart?: () => void;
};

/** 旅行への反映の結果 */
export type FxTripUpdate =
  | { kind: 'applied'; tripId: number }
  | { kind: 'skipped'; reason: 'no_active_trip' | 'not_auto' | 'no_pair' | 'invalid_value'; tripId: number | null }
  /** 急変：書いていない。呼び手が新旧を見せ、利用者が「新しい値を使う」を押した時だけ書く */
  | { kind: 'confirm'; tripId: number; value: AutoRateValue; previousRate: number | null }
  | { kind: 'failed'; tripId: number | null; reason: TripUpdateFailureReason };

export type FxRunResult =
  /** 通信しなかった（`tier`＝Pro 未満・`consent`＝同意なし・`not_due`＝間隔の内側／定期更新 off／使用中の旅行が自動でない・`platform`＝Web の本番） */
  | { status: 'skipped'; reason: 'tier' | 'consent' | 'not_due' | 'platform' }
  /** 通信して失敗（最後の成功のスナップショットは残っている）。`state` は書いた状態 */
  | { status: 'failed'; error: FxFetchError; state: FxStoredState; stateSaved: boolean }
  /** 通信して成功。`snapshot` は保存した（検査を通った）スナップショット */
  | {
      status: 'fetched';
      snapshot: FxSnapshot;
      snapshotSaved: boolean;
      state: FxStoredState;
      stateSaved: boolean;
      tripUpdate: FxTripUpdate;
      /** DB を書いた旅行の id（hooks が読み直して store へ入れる） */
      updatedTripIds: number[];
    }
  /** 想定外の内部の例外（外へ投げずに返す） */
  | { status: 'error' };
