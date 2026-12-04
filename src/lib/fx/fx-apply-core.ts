/**
 * 取得に成功したスナップショットを使用中の旅行へ反映する時の判断（W-09・設計書 §4-9「成功の後」・§4-7-3・§4-3）。純粋関数。
 * react-native・expo・DB を import しない（書くのは `fx-service` が `trip-auto-rate.ts` の関数で行う。ここは「何を書くか／書かないか」だけ決める）。
 *
 * 反映の規則（全部を満たす旅行だけ書く）：
 * - **使用中**の旅行（`is_active === 1`・アーカイブされていない）。使用中でない旅行・アーカイブした旅行は更新しない（作った時・最後に使った時の値のまま）。
 *   `?? trips[0]` のような「無ければ先頭」には落ちない
 * - `resolveTripRate(...).mode === 'auto'`（R4・R5）。国内（R1）・手動（R2）・自動の行に旧 Build が手入力の値を入れた旅行（R3）は書かない
 * - `pairFromSnapshot(snapshot, L, H)` が値を返す（どちらかの通貨が無ければ取得不可で何も書かない）
 * - 急変（`decideTripAutoUpdate`＝§4-7-3）は**確認なしに書かない**（`confirm`＝呼び手が利用者に新旧を見せる）
 * - 取得日時は決まった形に揃えてから書く（`normalizeFetchedAt`。揃えられなければ書かない）
 * - **旅行が今持っている同じ組の値より新しい取得日時の時だけ書く**（同じ・古いは書かない＝`not_newer`。別の組の値とは比べない）。古い `fetched_at` の応答
 *   （中継が最後の成功を配った時など）が、新しい値を古い値で上書きして、古さの判定を悪くするのを防ぐ。
 *   旅行の値の取得日時が端末の今より `futureToleranceMs` を超えて先なら（時計が戻った跡）比べず、書く
 * - 同じ組の前の値が無い時（初めて・別の組の値しか無い）は、通貨表の目安（`rateExampleJpy`）から大きく外れる値を確認なしに書かない
 *   （設計書 §4-7-6。起動・前面復帰の契機は画面を通らないので、ここで止める）。目安が読めない時も、書かずに確認へ回す（安全側）
 */
import { FX_PLAUSIBILITY, FX_VALIDATION } from '../../config/fx';
import { currencyOf, isCurrencyCode } from '../../constants/currencies';
import { normalizeFetchedAt } from './fx-response-core';
import { fxStaleness, isoInstantToMs } from './fx-staleness-core';
import { decideTripAutoUpdate, pairFromSnapshot, type AutoRateValue, type FxSnapshot } from './fx-snapshot-core';
import { readAutoRate, resolveTripRate, type TripRateInput } from './trip-rate-core';

/** 旅行の行のうち使うもの（`TripRow` はそのまま渡せる） */
export type ApplyTrip = TripRateInput & { is_active?: number | null; archived_at?: string | null };

export type SkipReason = 'no_active_trip' | 'not_auto' | 'no_pair' | 'invalid_value' | 'not_newer' | 'snapshot_unusable';

/** 確認の理由：`surge`＝急変（同じ組の前の値から30%超・初めての組で急変の印）／`implausible`＝目安から大きく外れる（§4-7-6） */
export type ConfirmReason = 'surge' | 'implausible';

export type TripApplyPlan =
  | { action: 'skip'; reason: SkipReason; tripId: number | null }
  | { action: 'write'; tripId: number; value: AutoRateValue }
  /** 急変：書かない。`previousRate` は旅行の今の自動の値（同じ組で有効な時だけ。無ければ null） */
  | {
      action: 'confirm';
      tripId: number;
      value: AutoRateValue;
      previousRate: number | null;
      reason: ConfirmReason;
      /** 目安のレート（1 L あたりの H）。`implausible` の時の比べ先（読めなければ null） */
      guideRate: number | null;
    };

/** 使用中の旅行（`is_active === 1` で、アーカイブされていない。最初の1件）。無ければ null */
export function findActiveTrip<T extends ApplyTrip>(trips: readonly T[]): T | null {
  for (const trip of trips) {
    if (trip !== null && typeof trip === 'object' && trip.is_active === 1 && (trip.archived_at ?? null) === null) return trip;
  }
  return null;
}

/** 使用中の旅行が自動か（`shouldFetch` の `activeTripAuto`。`resolveTripRate` の結果が `mode: 'auto'`＝R4・R5） */
export function isActiveTripAuto(trips: readonly ApplyTrip[], now: Date): boolean {
  const active = findActiveTrip(trips);
  if (active === null) return false;
  return resolveTripRate(active, now, false).mode === 'auto';
}

/** 旅行の今の自動の値（同じ組かは `decideTripAutoUpdate` が見る）。読めなければ null */
function currentAutoRate(trip: ApplyTrip): { rate: number; local: string; home: string; fetchedAt: string } | null {
  const stored = readAutoRate(trip);
  return stored === null ? null : { rate: stored.rate, local: stored.local, home: stored.home, fetchedAt: stored.fetchedAt };
}

/**
 * 目安のレート：1 L あたりの H＝`rateExampleJpy[L] / rateExampleJpy[H]`（どちらも「1単位あたりの円」の例）。
 * 読めない・0 以下なら null
 */
export function guideRateFor(local: string, home: string): number | null {
  if (!isCurrencyCode(local) || !isCurrencyCode(home)) return null;
  const l = Number(currencyOf(local).rateExampleJpy);
  const h = Number(currencyOf(home).rateExampleJpy);
  if (!Number.isFinite(l) || !Number.isFinite(h) || l <= 0 || h <= 0) return null;
  const guide = l / h;
  return Number.isFinite(guide) && guide > 0 ? guide : null;
}

/** 新しい値が目安から大きく外れるか（ちょうど `factor` 倍・`1/factor` 倍は通す）。目安が読めない時は外れる扱い（書かず確認へ） */
export function isImplausible(rate: number, guide: number | null): boolean {
  if (guide === null) return true;
  const factor = FX_PLAUSIBILITY.guideFactor;
  return rate > guide * factor || rate * factor < guide;
}

/** 旅行が今持つ値より新しい取得日時か（同じ・古いは偽）。持つ値が無い・読めない・端末の今より許容を超えて先なら真（比べない） */
function isNewerThanStored(stored: { fetchedAt: string } | null, newFetchedAt: string, now: Date): boolean {
  if (stored === null) return true;
  const storedMs = isoInstantToMs(stored.fetchedAt);
  const newMs = isoInstantToMs(newFetchedAt);
  if (storedMs === null || newMs === null) return true;
  if (storedMs > now.getTime() + FX_VALIDATION.futureToleranceMs) return true;
  return newMs > storedMs;
}

/**
 * この旅行へ、この値を書いてよい新しさか（W-10a3・小-17）。**取得の反映（`planTripAutoApply`）と確認の「使う」（`fx-actions-core` の `isWritableTarget`）が同じ関数を使う**
 * （規則が違うと、確認 →「使う」が `changed` → 組み直し → また確認、の往復になる）。旅行が同じ組の値を持たない・読めない時は真（比べない）。
 * 持つ時は `isNewerThanStored`（同じ・古いは偽。端末の今より許容を超えて先なら真）。別の組の値とは比べない
 */
export function isNewerForTrip(trip: Pick<ApplyTrip, 'auto_rate' | 'auto_rate_local' | 'auto_rate_home' | 'auto_rate_date' | 'auto_rate_provider' | 'auto_rate_fetched_at'>, value: { local: string; home: string; fetchedAt: string }, now: Date): boolean {
  const stored = readAutoRate(trip);
  const same = stored !== null && stored.local === value.local && stored.home === value.home;
  return !same || isNewerThanStored(stored, value.fetchedAt, now);
}

export function planTripAutoApply(trips: readonly ApplyTrip[], snapshot: FxSnapshot, now: Date): TripApplyPlan {
  const active = findActiveTrip(trips);
  if (active === null) return { action: 'skip', reason: 'no_active_trip', tripId: null };
  const resolved = resolveTripRate(active, now, false);
  if (resolved.mode !== 'auto') return { action: 'skip', reason: 'not_auto', tripId: active.id };
  const pair = pairFromSnapshot(snapshot, resolved.basis.local, resolved.basis.home);
  if (pair === null) return { action: 'skip', reason: 'no_pair', tripId: active.id };
  const fetchedAt = normalizeFetchedAt(pair.fetchedAt);
  if (fetchedAt === null) return { action: 'skip', reason: 'invalid_value', tripId: active.id };
  const value: AutoRateValue = { ...pair, fetchedAt };
  const current = currentAutoRate(active);
  const same = current !== null && current.local === value.local && current.home === value.home;
  // 古さの比べは同じ組の値とだけ行う（別の組の値の取得日時は、この組の新しさの根拠にならない）
  if (!isNewerForTrip(active, value, now)) return { action: 'skip', reason: 'not_newer', tripId: active.id };
  const decision = decideTripAutoUpdate(current, value, snapshot.suspect);
  if (decision === 'confirm') {
    return { action: 'confirm', tripId: active.id, value, previousRate: same ? current.rate : null, reason: 'surge', guideRate: null };
  }
  if (!same) {
    const guideRate = guideRateFor(value.local, value.home);
    if (isImplausible(value.rate, guideRate)) {
      return { action: 'confirm', tripId: active.id, value, previousRate: null, reason: 'implausible', guideRate };
    }
  }
  return { action: 'write', tripId: active.id, value };
}

/**
 * 端末に保存してあるスナップショットを、**通信せずに**使用中の旅行へ反映する時の判断（W-10a・設計書 §4-9 の「通信しない反映」）。
 * `planTripAutoApply` と同じ判断（使用中・自動・組・急変・目安・新しさ）に、**値の古さ**を足す：その値が `unavailable`（14日を超える・読めない）なら
 * 書かない・確認も出さない（`skip`／`snapshot_unusable`）。使えない値を旅行へ書くと、旅行が「値あり・使えない」の見た目になり、直前の確認の
 * 待ちも使えない値で立ててしまう。取得の経路（`planTripAutoApply`）は変えない（通信で得た値は、取得日時が今なので古さの検査は要らない）。
 * 7日を超える値（`needs_confirmation`）は書く（旅行の側で `resolveTripRate` が「確かめるまで使わない」と扱う）
 */
export function planStoredApply(trips: readonly ApplyTrip[], snapshot: FxSnapshot, now: Date): TripApplyPlan {
  const plan = planTripAutoApply(trips, snapshot, now);
  if (plan.action === 'skip') return plan;
  if (fxStaleness(plan.value.fetchedAt, plan.value.date, now) === 'unavailable') {
    return { action: 'skip', reason: 'snapshot_unusable', tripId: plan.tripId };
  }
  return plan;
}

/** 為替の自動取得をこの環境で使うか：Web の本番（`!__DEV__`）では入口を隠す（§4-12）。ネイティブは常に使う */
export function fxAvailableOnPlatform(os: string, isDev: boolean): boolean {
  return os !== 'web' || isDev === true;
}
