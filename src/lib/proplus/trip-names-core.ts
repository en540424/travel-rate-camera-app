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

// ─── 旅行の表の行 → 一覧の行（H-X25：終了した旅行の印） ─────────────────────────────────────────────

/** `ended`：終了した（アーカイブ済み。`archived_at` が null でない）旅行か（H-X25：終了した旅行のリマインダーは鳴らさない）。`useTripReader` が返す */
export type TripNameRow = { id: number; name: string; ended: boolean };

/**
 * 終了した旅行か：`archived_at` が **null でも undefined（欠けた）でもない**。DB の `archived_at IS NOT NULL` と同じ（空文字も終了とする）。
 * native（`getAllTrips`）・web（localStorage の行）の両方がこの1つを使う（読み取りの hook に判断を書かない）
 */
export function isEndedTrip(archivedAt: unknown): boolean {
  return archivedAt !== null && archivedAt !== undefined;
}

/** native：旅行の表の行（`getAllTrips`。`archived_at` は `string | null`）から一覧の行を作る */
export function tripNameRowOfDb(r: { id: number; name: string; archived_at: string | null }): TripNameRow {
  return { id: r.id, name: r.name, ended: isEndedTrip(r.archived_at) };
}

/** web：localStorage に保存された行（何でも入りうる）。`archived_at` が欠けた行は使用中の旅行 */
export type StoredTripRow = { id?: unknown; name?: unknown; archived_at?: unknown };

/** web：保存された行から一覧の行を作る（id が数でなければ 0・名前が文字でなければ空。既存の読み方のまま。終了の印だけ足した） */
export function tripNameRowOfStored(r: StoredTripRow): TripNameRow {
  return { id: typeof r.id === 'number' ? r.id : 0, name: typeof r.name === 'string' ? r.name : '', ended: isEndedTrip(r.archived_at) };
}
