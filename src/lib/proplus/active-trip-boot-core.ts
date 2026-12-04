/**
 * Pro+ の画面を直接開いた時（アプリを閉じた状態からのリンク・通知）に、store の「使用中の旅行」（`activeTrip`）を**読むだけで**決める判断（純粋関数。
 * React・expo・DB に依らない。`node --test` で実行して検証する）。独立検品（リマインダーの画面 `7d3c663`・共通の型の直し `97365ab`）の指摘 A。
 *
 * 背景：通常はタブの画面が先に `useTrips()` を呼び、その初回の effect が `activeTrip` を決める。Pro+ の画面は `useTrips()` を使わない
 * （開いただけで旅行を選び直し・通貨の設定を変えてしまうので）ので、直接開くと `activeTrip` が null のまま「旅行がありません」になっていた。
 *
 * **やること（これだけ）**：
 * 1. store に使用中の旅行が既にある → **何も読まず・何も書かない**（`skipped`。タブが先に決めた後・利用者が切り替えた後）
 * 2. 無い → DB の旅行（アーカイブ済みを除く一覧）を**読み**、`is_active === 1` の旅行が見つかれば store へ入れる（`set`）
 * 3. 読んだ後でもう一度 store を見る：その間に他が決めていたら**上書きしない**（`skipped`）
 * 4. `is_active` の旅行が無い → **何もしない**（`none`。「旅行がありません」のまま。`useTrips()` のように先頭の旅行を勝手に選ばない）
 * 5. 読み取り・store への書き込みが投げた → 握って `failed`（呼び手は「読めなかった」を出して、やり直せるようにする）
 *
 * **旅行と通貨は組で入れる**（単位 G）：アプリの不変条件は「store に使用中の旅行がある時、選択中の通貨はその旅行の通貨（`base_currency`）」で、
 * `use-trips.native.ts` は `setActiveTrip(trip)` を必ず `setSelectedCurrency(trip.base_currency)` と組で呼ぶ。boot が旅行だけを入れると、直接のリンク・通知の後に
 * タブへ行った時、タブの初回の effect は `activeTrip !== null` で何もしないので、通貨が既定の USD のまま残る（円以外の旅行でも USD で換算・保存され得る）。
 * そこで **旅行を入れる時（`set`）だけ**、同じ所で通貨も入れる（`planBoot` が「何を入れるか」を1つの結果 `{ kind: 'set', trip, currency }` で返す）。
 * 入れない時（`skipped`・`none`・`failed`）は、通貨に**一切触れない**（タブや利用者が決めた通貨を上書きしない・旅行が無い時に `'USD'` を入れもしない）。
 *
 * **持ち込まないもの**（`useTrips()` の初回の effect が持つ他の副作用）：旅行を選び直す（先頭の旅行を選ぶ）・DB へ書く。
 * この関数群は道具（`getStored`・`readTrips`・`setStored`）を引数で受ける。通貨の設定の道具は無く、通貨は `setStored` の第2引数として、旅行と同時にだけ渡る。
 */

/** 旅行の行のうち、この判断が見る欄 */
export type BootTripLike = { id: number; is_active: 0 | 1; archived_at: string | null; base_currency: string };

/** `is_active` の旅行（アーカイブ済みを除く）。無ければ null。**先頭の旅行・新しい旅行を代わりに選ばない**。複数あれば、一覧の順（DB の並び）で最初のもの */
export function pickActiveTrip<T extends BootTripLike>(rows: readonly T[]): T | null {
  return rows.find((r) => r.is_active === 1 && r.archived_at === null) ?? null;
}

/** 起動の結果。`set`＝store へ入れた／`skipped`＝既にあった（読まない・書かない）／`none`＝使用中の旅行が無い（何もしない）／`failed`＝読めなかった */
export type TripBootOutcome = 'set' | 'skipped' | 'none' | 'failed';

/** 「何を入れるか」：`set`＝旅行と通貨を組で入れる／`skipped`＝既にある（何も入れない）／`none`＝使用中の旅行が無い（何も入れない） */
export type TripBootPlan<T extends BootTripLike> =
  | { kind: 'set'; trip: T; currency: T['base_currency'] }
  | { kind: 'skipped' }
  | { kind: 'none' };

/** 純粋な判断：store の今の値と読んだ旅行の一覧から、何を入れるか。**通貨は入れる旅行の `base_currency`**（それ以外の値を返さない） */
export function planBoot<T extends BootTripLike>(stored: T | null, rows: readonly T[]): TripBootPlan<T> {
  if (stored !== null) return { kind: 'skipped' };
  const trip = pickActiveTrip(rows);
  if (trip === null) return { kind: 'none' };
  return { kind: 'set', trip, currency: trip.base_currency };
}

export type TripBootTools<T extends BootTripLike> = {
  /** store の今の使用中の旅行（呼ぶ時点の値。読み取りの前と後の2回呼ぶ） */
  getStored: () => T | null;
  /** 旅行の一覧（アーカイブ済みを除く）を読むだけ */
  readTrips: () => Promise<readonly T[]>;
  /** store へ入れる（旅行の `setActiveTrip` と、選択中の通貨の `setSelectedCurrency` を、この順で組で）。入れる時にだけ呼ばれる */
  setStored: (trip: T, currency: T['base_currency']) => void;
};

/** 1回の起動。**投げない**（読み取りの失敗・store への書き込みの失敗は `failed`） */
export async function bootActiveTrip<T extends BootTripLike>(tools: TripBootTools<T>): Promise<TripBootOutcome> {
  try {
    if (tools.getStored() !== null) return 'skipped';
    const rows = await tools.readTrips();
    const plan = planBoot(tools.getStored(), rows);
    if (plan.kind !== 'set') return plan.kind;
    tools.setStored(plan.trip, plan.currency);
    return 'set';
  } catch {
    return 'failed';
  }
}

// ─── 画面へ渡す状態 ───────────────────────────────────────────────────────────────────

/** 起動の状態：`loading`＝読み込み中／`ready`＝画面を出してよい（既にあった・入れた・使用中の旅行が無い）／`failed`＝読めなかった（やり直せる） */
export type TripBootStatus = 'loading' | 'ready' | 'failed';

/** 最初の状態：store に使用中の旅行が既にあれば、読まずに `ready`（タブから来た時に「読み込み中」を一瞬も出さない）。無ければ `loading` */
export function initialBootStatus(stored: unknown | null): TripBootStatus {
  return stored === null ? 'loading' : 'ready';
}

/** 起動の結果 → 状態。`none`（使用中の旅行が無い）は `ready`（画面が「旅行がありません」を出す）。`failed` だけが `failed` */
export function bootStatusOf(outcome: TripBootOutcome): TripBootStatus {
  return outcome === 'failed' ? 'failed' : 'ready';
}

/** layout が描くもの：`content`＝画面（Stack）・`loading`＝「読み込み中」・`failed`＝「読めなかった」とやり直し */
export type TripGateView = 'content' | 'loading' | 'failed';

export function tripGateView(status: TripBootStatus): TripGateView {
  if (status === 'loading') return 'loading';
  return status === 'failed' ? 'failed' : 'content';
}

// ─── Web（localStorage）の旅行の行 ─────────────────────────────────────────────────────

/**
 * Web で、保存された旅行の JSON から、使用中の旅行の候補になる行を作る。`use-trips.ts`（Web）の読み方と同じ欄の既定値を使う（読むだけ。書かない）。
 * 壊れた JSON・配列でない・オブジェクトでない行は捨てる（空の一覧）
 */
export function parseWebTripRows<T extends BootTripLike>(raw: string | null, normalize: (row: Record<string, unknown>) => T): T[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null).map(normalize);
}
