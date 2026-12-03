/**
 * `useAllTripNames`（旅行の名前の読み込み）の状態の決め（純粋関数。`node --test` で検証）。
 * `enabled` が偽 → 真へ切り替わった時に、**前の結果を残さず `loading` へ戻す**（前の結果が残ると、読み直している間に古い名前・古い一覧で画面が決まる）。
 * 結果は、読み込みを始めた時の「世代」（`epoch`）を付けて持ち、今の世代と違う結果は使わない（effect の中で同期的に状態を戻さずに済む）。
 */
export type TripNamesStatus = 'idle' | 'loading' | 'ready' | 'failed';
export type TripNamesView<T> = { status: TripNamesStatus; trips: T[] };
/** hook が覚える結果：読み込みを始めた時の世代つき */
export type TripNamesResult<T> = { epoch: number; status: 'loading' | 'ready' | 'failed'; trips: T[] };

const IDLE = { status: 'idle' as const, trips: [] as never[] };
const LOADING = { status: 'loading' as const, trips: [] as never[] };

/** `enabled` が偽の間は `idle`。真で、結果が今の世代のものならその結果、違えば（切り替えた直後・まだ届かない）`loading` */
export function resolveTripNames<T>(args: { enabled: boolean; epoch: number; result: TripNamesResult<T> }): TripNamesView<T> {
  if (!args.enabled) return IDLE;
  if (args.result.epoch !== args.epoch || args.result.status === 'loading') return LOADING;
  return { status: args.result.status, trips: args.result.trips };
}

/** `enabled` が偽 → 真へ切り替わった時だけ世代を進める（真のまま・真 → 偽・偽のままでは進めない） */
export function nextTripNamesEpoch(args: { prevEnabled: boolean; enabled: boolean; epoch: number }): number {
  return !args.prevEnabled && args.enabled ? args.epoch + 1 : args.epoch;
}
