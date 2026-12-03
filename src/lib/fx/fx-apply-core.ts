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
 */
import { decideTripAutoUpdate, pairFromSnapshot, type AutoRateValue, type FxSnapshot } from './fx-snapshot-core';
import { normalizeFetchedAt } from './fx-response-core';
import { readAutoRate, resolveTripRate, type TripRateInput } from './trip-rate-core';

/** 旅行の行のうち使うもの（`TripRow` はそのまま渡せる） */
export type ApplyTrip = TripRateInput & { is_active?: number | null; archived_at?: string | null };

export type SkipReason = 'no_active_trip' | 'not_auto' | 'no_pair' | 'invalid_value';

export type TripApplyPlan =
  | { action: 'skip'; reason: SkipReason; tripId: number | null }
  | { action: 'write'; tripId: number; value: AutoRateValue }
  /** 急変：書かない。`previousRate` は旅行の今の自動の値（同じ組で有効な時だけ。無ければ null） */
  | { action: 'confirm'; tripId: number; value: AutoRateValue; previousRate: number | null };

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
function currentAutoRate(trip: ApplyTrip): { rate: number; local: string; home: string } | null {
  const stored = readAutoRate(trip);
  return stored === null ? null : { rate: stored.rate, local: stored.local, home: stored.home };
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
  const decision = decideTripAutoUpdate(current, value, snapshot.suspect);
  if (decision === 'confirm') {
    const same = current !== null && current.local === value.local && current.home === value.home;
    return { action: 'confirm', tripId: active.id, value, previousRate: same ? current.rate : null };
  }
  return { action: 'write', tripId: active.id, value };
}

/** 為替の自動取得をこの環境で使うか：Web の本番（`!__DEV__`）では入口を隠す（§4-12）。ネイティブは常に使う */
export function fxAvailableOnPlatform(os: string, isDev: boolean): boolean {
  return os !== 'web' || isDev === true;
}
