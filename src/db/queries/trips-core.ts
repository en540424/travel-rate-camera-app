/**
 * 旅行の行を書き換える規則の純粋な部分（W-05・設計書 `design/world-data-architecture-2026-12.md` §3-2〜§3-4・
 * `design/gx05-home-currency-design.md` §11 C2・C4・§12-2 S6・§13 SF4）。
 * react-native・expo・辞書の値を import しない（node のテストから直接読む）。DB を開くのは `trips.ts`、localStorage は `use-trips.ts`（Web）。
 *
 * - **更新できる列の許可リスト**：`updateTrip`（DB）と Web の `editTrip` は、ここに無い列を渡されたら投げる。
 *   `target_currency`（C2 の専用の関数だけ）・`rate_mode`・`auto_*`（v8 の専用の関数だけ）・`id`・`created_at`・`archived_at` は入れない
 * - **作成の経路（C4）**：4経路すべてが `assertNewTripHome` を通した基準通貨を書く
 * - **基準通貨の変更（C2）**：記録が0件の時だけ。判定と更新は1文（DB は `trips.ts` の `changeTripHomeCurrency`）。
 *   Web は同じ関数の中で await を挟まずに「記録を数える→書く」を行う（`changeTripHomeInRows`）
 * - **保存の直前の読み直し（SF4）**：`checkHomeUnchanged`。画面が使った基準通貨と今の行の基準通貨を、どちらも
 *   `normalizeHomeCurrency` を通して比べる（表に無い値の旅行を誤って止めない）
 *
 * v8 の列（`rate_mode`・`auto_*`）はこのファイルのどこにも書かない（今の branch の DB は v7）。
 */
import { isCurrencyCode, type CurrencyCode } from '@/constants/currencies';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';

/** 更新してよい列（実行時の許可リスト。`updateTrip` の型と同じ7列。**ここに足す前に設計書 §3-3 を読む**） */
export const UPDATABLE_TRIP_COLUMNS = [
  'name',
  'budget_jpy',
  'base_currency',
  'manual_rate',
  'started_at',
  'ended_at',
  'is_active',
] as const;

export type UpdatableTripColumn = (typeof UPDATABLE_TRIP_COLUMNS)[number];

const UPDATABLE_SET: ReadonlySet<string> = new Set(UPDATABLE_TRIP_COLUMNS);

/**
 * 渡された列の名前を検査して、その並びを返す。許可リストに無い列が1つでもあれば投げる（何も書かない）。
 * 列の名前はそのまま SQL の SET 句に入るので、名前の検査は SQL の組み立ての前に必ず行う。
 */
export function assertUpdatableTripFields(fields: object): UpdatableTripColumn[] {
  const keys = Object.keys(fields);
  for (const key of keys) {
    if (!UPDATABLE_SET.has(key)) throw new Error(`updateTrip: column is not updatable: ${key}`);
  }
  return keys as UpdatableTripColumn[];
}

/** 旅行を作る時に書く基準通貨（C4）。通貨の表に無い値は投げる（読む側は表に無い値を 'JPY' と読むので、黙って別の値を書かない） */
export function assertNewTripHome(home: unknown): CurrencyCode {
  if (!isCurrencyCode(home)) throw new Error('trip home currency is not a supported currency');
  return home;
}

/* ───────────── 基準通貨の変更（C2） ───────────── */

export interface TripHomeChangeInput {
  target_currency: unknown;
  /** 新しい基準通貨の単位の 1 L あたりの H。国内（現地通貨＝新しい基準通貨）になる時は 0 に直す */
  manual_rate: number;
  /** 新しい基準通貨の単位の予算 */
  budget_jpy: number;
}

export interface TripHomeChangeValues {
  target_currency: CurrencyCode;
  manual_rate: number;
  budget_jpy: number;
}

export type TripHomeChangePlan =
  | { ok: true; values: TripHomeChangeValues }
  | { ok: false; reason: 'invalid_currency' | 'invalid_rate' | 'invalid_budget' };

/**
 * 基準通貨の変更の入力を検査して、1文で書く3つの値を作る（S6：レートと予算は新しい基準通貨の単位の値を同じ1文で書く）。
 * 通貨が表に無い・予算が負や有限でない・（国内でない時に）レートが0以下や有限でないものは書かせない。
 * 国内（現地通貨＝新しい基準通貨）になる時のレートは 0（今の国内の旅行と同じ）。
 */
export function planTripHomeChange(trip: { base_currency: unknown }, input: TripHomeChangeInput): TripHomeChangePlan {
  const home = input.target_currency;
  if (!isCurrencyCode(home)) return { ok: false, reason: 'invalid_currency' };
  if (typeof input.budget_jpy !== 'number' || !Number.isFinite(input.budget_jpy) || input.budget_jpy < 0) {
    return { ok: false, reason: 'invalid_budget' };
  }
  if (trip.base_currency === home) {
    return { ok: true, values: { target_currency: home, manual_rate: 0, budget_jpy: input.budget_jpy } };
  }
  if (typeof input.manual_rate !== 'number' || !Number.isFinite(input.manual_rate) || input.manual_rate <= 0) {
    return { ok: false, reason: 'invalid_rate' };
  }
  return { ok: true, values: { target_currency: home, manual_rate: input.manual_rate, budget_jpy: input.budget_jpy } };
}

/** DB の関数が書く直前の最後の検査（`planTripHomeChange` を通した値でなければ投げる） */
export function assertTripHomeChangeValues(values: TripHomeChangeValues): void {
  if (
    !isCurrencyCode(values.target_currency) ||
    typeof values.manual_rate !== 'number' ||
    !Number.isFinite(values.manual_rate) ||
    values.manual_rate < 0 ||
    typeof values.budget_jpy !== 'number' ||
    !Number.isFinite(values.budget_jpy) ||
    values.budget_jpy < 0
  ) {
    throw new Error('changeTripHomeCurrency: invalid values');
  }
}

/* ───────────── 保存の直前の読み直し（SF4） ───────────── */

/**
 * 画面が換算に使った基準通貨 `expected` と、保存の直前に読み直した旅行の基準通貨 `actual` を比べる。
 * - 'ok'：同じ（どちらも `normalizeHomeCurrency` を通した値。表に無い値は 'JPY'）
 * - 'changed'：違う（保存しない）
 * - 'missing'：旅行の行が読めない（`actual` が null・undefined）
 */
export function checkHomeUnchanged(expected: unknown, actual: unknown): 'ok' | 'changed' | 'missing' {
  if (actual == null) return 'missing';
  return normalizeHomeCurrency(expected) === normalizeHomeCurrency(actual) ? 'ok' : 'changed';
}

/** 保存の直前の読み直しで基準通貨が変わっていた（または旅行が読めなかった）時に `addEntry` が投げる。記録は1件も増えていない */
export class TripHomeCurrencyChangedError extends Error {
  readonly code = 'trip_home_changed';
  readonly reason: 'changed' | 'missing';
  constructor(reason: 'changed' | 'missing') {
    super(`trip home currency check failed: ${reason}`);
    this.name = 'TripHomeCurrencyChangedError';
    this.reason = reason;
  }
}

/** 'ok' 以外なら投げる */
export function assertHomeUnchanged(expected: unknown, actual: unknown): void {
  const result = checkHomeUnchanged(expected, actual);
  if (result !== 'ok') throw new TripHomeCurrencyChangedError(result);
}

/* ───────────── Web（localStorage の配列）の書き換え ───────────── */

/** Web の旅行の行のうち、ここで書き換える列（`TripRow` の部分） */
export interface WebTripRowLike {
  id: number;
  target_currency: string;
  manual_rate: number;
  budget_jpy: number;
  updated_at: string;
}

/** Web の `editTrip`：許可リストを通った列だけを写す（`{ ...t, ...fields }` を置き換える）。許可リストに無い列は投げる */
export function applyTripFieldsToRows<T extends WebTripRowLike>(
  rows: readonly T[],
  id: number,
  fields: object,
  now: string,
): T[] {
  assertUpdatableTripFields(fields);
  return rows.map((row) => (row.id === id ? { ...row, ...fields, updated_at: now } : row));
}

/**
 * localStorage の記録（`travelrate:history` の JSON）から旅行ごとの件数を数えるための行を読む。
 * 空（null）は記録0件。壊れていて読めない時は null（呼び手は「記録があるかもしれない」として基準通貨を変えない）。
 */
export function readHistoryRowsForCount(raw: string | null): { trip_id: number | null }[] | null {
  if (raw == null || raw === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.map((r: { trip_id?: unknown } | null) => ({
      trip_id: typeof r?.trip_id === 'number' ? r.trip_id : null,
    }));
  } catch {
    return null;
  }
}

/**
 * Web：既存の利用者か（旅行〈アーカイブ済みを含む〉が1件でもある、または記録が1件でもある。gx05 §11 C6）。
 * 既定の基準通貨（`resolveDefaultHome`）の判定に使う。**記録の保存先が読めない時（取り出しで投げる・壊れた JSON）は既存の利用者とみなす**
 * （端末の地域の通貨を黙って既定にしない。既存の利用者は JPY のまま）。
 */
export function hasAnyTripDataFromWeb(tripCount: number, readRawHistory: () => string | null): boolean {
  if (tripCount > 0) return true;
  try {
    const rows = readHistoryRowsForCount(readRawHistory());
    return rows == null || rows.length > 0;
  } catch {
    return true;
  }
}

/**
 * Web の C2：旅行に記録が1件も無い時だけ、基準通貨・レート・予算を1回の書き換えで変える（DB の1文と同じ条件）。
 * `historyRows` が null（記録の読み込みに失敗）の時は何も変えない。旅行が無い時も変えない。
 * 呼び手は await を挟まず「読む→この関数→書く」を行う（件数の確認と書き込みの間に隙間を作らない）。
 */
export function changeTripHomeInRows<T extends WebTripRowLike>(
  trips: readonly T[],
  historyRows: readonly { trip_id: number | null }[] | null,
  id: number,
  values: TripHomeChangeValues,
  now: string,
): { changed: boolean; trips: T[] } {
  assertTripHomeChangeValues(values);
  if (historyRows == null) return { changed: false, trips: [...trips] };
  if (!trips.some((t) => t.id === id)) return { changed: false, trips: [...trips] };
  if (historyRows.some((r) => r.trip_id === id)) return { changed: false, trips: [...trips] };
  return {
    changed: true,
    trips: trips.map((t) =>
      t.id === id
        ? {
            ...t,
            target_currency: values.target_currency,
            manual_rate: values.manual_rate,
            budget_jpy: values.budget_jpy,
            updated_at: now,
          }
        : t,
    ),
  };
}
