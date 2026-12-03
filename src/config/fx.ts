/**
 * 為替の自動取得の設定（W-06・設計書 `design/world-data-architecture-2026-12.md` §4-6〜§4-9・§4-11）。
 *
 * - **import を一切持たない**。間隔・しきい値・出所の選び方・URL の数値と文字列は、このファイルの1か所にだけ置く
 *   （`lib/fx/*-core.ts` が読む。core の中に数値を書かない）
 * - しきい値は調査の推奨値。実測で直す時はここだけを変える（設計書 §9-2「為替の閾値は Human ではない」）
 * - 通信の実装（`FxSource`・`fx-service`）は W-09。ここは値だけを持つ
 */

/** 出所の種類（`FxSource.id` と同じ。§4-6） */
export type FxSourceKind = 'relay' | 'frankfurter_direct' | 'mock';

declare const __DEV__: boolean | undefined;

/**
 * Build で選ぶ出所（§4-6）。実行中に切り替えない・失敗した時に別の出所へ落ちない。
 * - 開発（`__DEV__`）：`mock`（固定の値を返す。通信しない）
 * - それ以外：自社の中継。中継の URL が空の間は `unconfigured`（取得の失敗）になり、通信しない（HX-2 の確定まで）
 * `__DEV__` が無い環境（`node --test`）では開発として扱わない。
 */
export const FX_SOURCE: FxSourceKind = typeof __DEV__ !== 'undefined' && __DEV__ ? 'mock' : 'relay';

/** 自社の中継の `GET /v1/fx/latest` の URL。**空＝未設定**（値は HX-2 の確定と W-11 の後。ここへ本番の値を推測で書かない） */
export const FX_RELAY_URL = '';

/**
 * Frankfurter v2 への直接取得の URL（`quotes` は通貨の表から作るので W-09 が足す）。
 * 例：`${FRANKFURTER_RATES_URL}?base=${FRANKFURTER_BASE}&quotes=…`
 */
export const FRANKFURTER_RATES_URL = 'https://api.frankfurter.dev/v2/rates';
export const FRANKFURTER_BASE = 'USD';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const FX_TIME = {
  HOUR_MS,
  DAY_MS,
} as const;

/** 古さの4状態の境目（§4-8）。判定は「より大きい」＝境目ちょうどは軽い方の状態 */
export const FX_STALENESS = {
  /** 取得から36時間を超えたら stale（古い・使用可） */
  staleAfterMs: 36 * HOUR_MS,
  /** レート日付が今日（UTC）から5日を超えて古ければ stale */
  staleRateDateDays: 5,
  /** 取得から7日を超えたら needs_confirmation（既定は使わない） */
  needsConfirmationAfterMs: 7 * DAY_MS,
  /** 取得から14日を超えたら unavailable（使わない） */
  unavailableAfterMs: 14 * DAY_MS,
} as const;

/** スナップショットの検査（§4-7） */
export const FX_VALIDATION = {
  /** 急変：`|新 / 旧 − 1|` がこれを超えたら急変（30%） */
  surgeThreshold: 0.3,
  /** レート日付は端末の UTC の今日の何日後まで許すか（翌日まで） */
  rateDateMaxFutureDays: 1,
  /** レート日付は今日から何日前までを有効とするか（30日より前は落とす） */
  rateDateMaxAgeDays: 30,
} as const;

/** 取得の契機と間隔（§4-9）。通信は Pro 以上・同意済み・決まった契機だけ */
export const FX_SCHEDULE = {
  /** `create`・`manual`：キャッシュ（スナップショットの `receivedAt`）からこの時間が過ぎるまでは通信しない（1時間） */
  cacheMinAgeMs: 1 * HOUR_MS,
  /** `manual`：最後の試みからこの時間（60秒）は通信しない（連打の防止） */
  manualMinGapMs: 60 * 1000,
  /** `launch`・`foreground`：最後の成功からこの時間（12時間）が過ぎるまでは通信しない */
  periodicMinAgeMs: 12 * HOUR_MS,
  /** 失敗の後の自動の契機の間隔（時間）。`n` 回目の失敗は `[min(n−1, 3)]` 番目。手動の契機には効かない */
  failureBackoffHours: [1, 3, 6, 24],
  /** 1回の取得の打ち切り（10秒。`timeout`） */
  fetchTimeoutMs: 10 * 1000,
} as const;

/** 同意の説明の版（§4-10）。上げたら次の取得の前にまた同意を取る */
export const FX_CONSENT_VERSION = 1;
