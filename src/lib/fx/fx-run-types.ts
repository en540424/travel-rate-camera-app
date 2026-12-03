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

/**
 * 画面が `refresh` に渡せる契機（W-10a）。`FxTrigger`（通信してよい4つ）に、**通信しない**契機 `stored` を足した型。
 * `stored`＝端末に保存してあるスナップショットだけを、使用中の自動の旅行へ反映する（作成の直後・旅行の切り替え・手動→自動の直後に、
 * 値の無い自動の旅行を埋める・確認待ちを組み直す）。**`FxTrigger` は広げない**（`shouldFetch` の全組の試験を動かさない）
 */
export type FxRefreshTrigger = FxTrigger | 'stored';

/** 通信しない反映（`stored`・または間隔の内側で終わった契機の後）の結果。`tripUpdate` は取得の後と同じ形（`skipped` の時は付けない） */
export type FxStoredApply = {
  /** 反映に使った、端末のスナップショット */
  snapshot: FxSnapshot;
  tripUpdate: Exclude<FxTripUpdate, { kind: 'skipped' }>;
  /** DB を書いた旅行の id（hooks が読み直して store へ入れる） */
  updatedTripIds: number[];
};

export type FxRunHooks = {
  /** 通信を始める直前に呼ぶ（画面の「取得中」の印。通信しない時は呼ばない） */
  onFetchStart?: () => void;
};

/** 旅行への反映の結果 */
export type FxTripUpdate =
  | { kind: 'applied'; tripId: number }
  /**
   * 書かなかった。`not_newer`＝応答が旅行の今の値より新しくない（§4-7-7）／**`trip_changed`＝書く直前に旅行が変わっていた**（別の旅行へ切り替え・
   * アーカイブ・手動へ切り替え・削除・L や H の変更）。**失敗ではない**（`failed` の `not_applied`〈条件が合っているのに 0 件〉と区別する。
   * 状態の `tripUpdateFailure`・失敗の回数・失敗の間隔は動かさない）
   */
  | { kind: 'skipped'; reason: 'no_active_trip' | 'not_auto' | 'no_pair' | 'invalid_value' | 'not_newer' | 'trip_changed' | 'snapshot_unusable'; tripId: number | null }
  /**
   * 確認が要る：書いていない。呼び手が値を見せ、利用者が「新しい値を使う」を押した時だけ書く。
   * `reason`：`surge`＝急変（`previousRate` が同じ組の前の値。初めての組で急変の印の時は null）／`implausible`＝目安から大きく外れる
   * （`guideRate` が目安。`previousRate` は null。設計書 §4-7-6）
   */
  | {
      kind: 'confirm';
      tripId: number;
      value: AutoRateValue;
      previousRate: number | null;
      reason: 'surge' | 'implausible';
      guideRate: number | null;
    }
  | { kind: 'failed'; tripId: number | null; reason: TripUpdateFailureReason };

export type FxRunResult =
  /**
   * 通信しなかった、または通信した後で**旅行・状態へ書かずに終えた**（`tier`＝Pro 未満・`consent`＝同意なし〈通信の最中に取り消された時を含む〉・`not_due`＝間隔の内側／定期更新 off／
   * 使用中の旅行が自動でない・`platform`＝Web の本番・**`storage`＝通信の最中に端末の置き場が読めなくなり、旅行・状態へ書かずに終えた**。取り消しではない：
   * 試みはメモリに残り、次の契機は失敗の間隔〈1 時間〉に従う。画面は失敗として出さなくてよい）。
   * **「結果を捨てた」の範囲**：応答を受けた直後の読み直しで落ちた時は、スナップショットも書かない。**旅行へ書く直前の読み直しで落ちた時は、スナップショットは既に保存されて残っている**
   * （旅行は古いまま・状態は書かない）。この残ったスナップショットは、通信しない反映（契機 `stored`・間隔の内側の `not_due`）が次の契機で旅行へ入れる（新小-10）。
   * 取得の応答が旅行へ書かれる前に使用中の旅行が変わった時（`trip_changed`）も同じ：切り替え先の旅行へは、`stored` が保存済みのスナップショットから入れる（新小-12）。
   * **`stored`（W-10a）**：`not_due`（間隔の内側）で通信しなかった時、端末のスナップショットを旅行へ反映できた（書いた・確認が要る・書けなかった）時だけ付く。
   * 通信・状態の kv の書き込みは無い（失敗の回数・最後の試み・次の試みの時刻を動かさない）
   */
  | { status: 'skipped'; reason: 'tier' | 'consent' | 'not_due' | 'platform' | 'storage'; stored?: FxStoredApply }
  /** 通信して失敗（最後の成功のスナップショットは残っている）。`state` は書いた状態 */
  | { status: 'failed'; error: FxFetchError; state: FxStoredState; stateSaved: boolean }
  /** 通信して成功。`snapshot` は保存した（検査を通った）スナップショット */
  | {
      status: 'fetched';
      /** 端末が持つスナップショット（保存した新しいもの。応答の取得日時が今のものより古ければ、今のもの＝上書きしない） */
      snapshot: FxSnapshot;
      snapshotSaved: boolean;
      /** 応答の取得日時が、保存済みのスナップショットより古かったので保存しなかった（同じ日時は保存する＝受け取り日時を更新する） */
      snapshotOutdated: boolean;
      state: FxStoredState;
      stateSaved: boolean;
      tripUpdate: FxTripUpdate;
      /** DB を書いた旅行の id（hooks が読み直して store へ入れる） */
      updatedTripIds: number[];
    }
  /** 想定外の内部の例外（外へ投げずに返す） */
  | { status: 'error' };
