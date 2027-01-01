/**
 * H-X25 5-B：画面が「開いている旅行」の核（純粋関数。React・expo・辞書の値に依らない。`node --test` で検証）。
 *
 * 「使用中（store の `activeTrip`・DB の `is_active`）」とは別に、Pro+ の画面が**経路の引数 `tripId`** で旅行を開く道を作る。
 * 終了した（アーカイブ済み）旅行でも、その旅行の Pro+ のデータを開いて編集・追加できる。**「終了」を解かず、旅行を勝手に選ばない**：
 * ここの関数も、`hooks/use-opened-trip*.ts` も、使用中の旅行・設定・DB へ書かない（旅行の行を**読むだけ**）。
 *
 * 決めること：
 * 1. `parseRouteTripId`：経路の引数を**厳密に**読む。`none`（引数が無い）・`{ id }`・`invalid`（あるが形が違う）。
 *    許す形は `/^[1-9]\d{0,15}$/` かつ安全な整数だけ（Web の旅行の id は `Date.now()` から採番するので 13 桁）。配列・空・`0`・符号・小数・指数・空白・全角・アラビア数字・桁あふれは `invalid`
 *    （外からの `scheme://proplus/notes?tripId=…` もそのまま画面に届くので、検査は画面の側で行う）
 * 2. `pinOpenedTripId`：追加・写す画面が使う旅行。優先は 経路の旅行 → 形が違えば **null（使用中の旅行へ落とさない）** → 引数が無ければ今まで通り「開いた時に固定した旅行 ?? 使用中の旅行」
 * 3. `screenTripId`：一覧の画面が出す旅行（経路の旅行 → 形が違えば null → 引数が無ければ使用中の旅行）
 * 4. `openedTripView`：開いている旅行の見え方（題名の名前・上の案内・旅行の行を読み終えたか）。旅行の行は hook が読む（`OpenedTripLoad`）
 * 5. `settleOpenedPin`：追加・写す画面が**保存先として持つ旅行**（固定）を、今の経路の引数に合わせる。開いたままの画面で経路の引数が変わった時に、
 *    「案内・題は旅行B・保存先は最初の旅行A」にならないよう、固定は経路の引数と**組**で持ち、組が変わったら固定を捨てて作り直す（画面はフォームの `key` にも同じ鍵を使い、未保存の下書きを捨てる）
 *
 * 守ること：形が違う引数（`invalid`）を `none` と同じに読まない（別の旅行へ書く事故になる）。経路で開いた旅行が使用中と同じなら、案内は出さない。
 */
import type { MessageKey } from '@/i18n';

import { isEndedTrip, tripNameRowOfDb } from './trip-names-core';

// ─── 経路の引数 ─────────────────────────────────────────────────────────────────

/** 経路の引数 `tripId` の読み結果。`none`＝引数が無い・`id`＝正しい旅行の id・`invalid`＝あるが形が違う */
export type RouteTripId = { kind: 'none' } | { kind: 'id'; id: number } | { kind: 'invalid' };

export const ROUTE_TRIP_NONE: RouteTripId = Object.freeze({ kind: 'none' } as const);
const ROUTE_TRIP_INVALID: RouteTripId = Object.freeze({ kind: 'invalid' } as const);

/** 旅行の id として許す形：先頭が 1〜9 の ASCII の数字で、16桁まで（`\d` は ASCII の 0〜9 だけ。`$` は文字列の終わりだけ）。端末は 1・2・3…、Web は `Date.now()` から採番した 13 桁。16 桁には安全な整数でない値もあるので、下の `Number.isSafeInteger` で丸め（別の旅行の id になる）を断る */
const ROUTE_TRIP_ID_PATTERN = /^[1-9]\d{0,15}$/;

/**
 * 経路の引数 `tripId`（`useLocalSearchParams` の値：文字・文字の配列・無い）を厳密に読む。
 * `undefined`（引数が無い）だけが `none`。それ以外は、許す形の文字でなければ `invalid`（`null`・数・配列・空文字・`"0"`・`"-1"`・`"1.0"`・`" 1"`・`"1e3"`・`"０１"`・`"١"`・17桁以上・安全な整数を超える値）
 */
export function parseRouteTripId(raw: unknown): RouteTripId {
  if (raw === undefined) return ROUTE_TRIP_NONE;
  if (typeof raw !== 'string' || !ROUTE_TRIP_ID_PATTERN.test(raw)) return ROUTE_TRIP_INVALID;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? { kind: 'id', id } : ROUTE_TRIP_INVALID;
}

/**
 * 追加・写す画面が使う旅行。**優先は経路の旅行**。経路の引数の形が違えば `null`（使用中の旅行へ落とさない）。
 * 引数が無ければ今まで通り：開いた時に固定した旅行があればそれ、無ければ（起動の直後）最初に決まった使用中の旅行
 * @param pinned 開いた時に固定した旅行（画面の state。初回は null）
 */
export function pinOpenedTripId(pinned: number | null, activeTripId: number | null, route: RouteTripId = ROUTE_TRIP_NONE): number | null {
  if (route.kind === 'id') return route.id;
  if (route.kind === 'invalid') return null;
  return pinned ?? activeTripId;
}

/** 経路の引数の鍵：同じ旅行を指す読み結果は同じ文字・違えば違う文字（`none`・`invalid`・`id:9`）。画面の `key` と、固定した旅行の作り直しの判定に使う */
export function routeTripKey(route: RouteTripId): string {
  return route.kind === 'id' ? `id:${route.id}` : route.kind;
}

/**
 * 追加・写す画面が保存先として持つ旅行（固定）。`key` はどの経路の引数に対して固定したか（`routeTripKey`）・`tripId` が保存先。
 * **画面は `tripId` を毎回 `settleOpenedPin` から得る**ので、経路の引数が変わった描画でも、案内・題の旅行と保存先が食い違う描画は無い
 */
export type OpenedPin = { key: string; tripId: number | null };

/** 画面を開いた時の固定。経路の旅行が先・形が違えば null・引数が無ければ使用中の旅行（起動の直後で未決定なら null で、後で決まった時に固定する） */
export function initialOpenedPin(activeTripId: number | null, route: RouteTripId): OpenedPin {
  return { key: routeTripKey(route), tripId: pinOpenedTripId(null, activeTripId, route) };
}

/**
 * 今の経路の引数に合わせた固定を返す（毎回の描画で呼び、違えば `setPin` で覚え直す）。
 * - 経路の引数が前と同じ（鍵が同じ）：固定した旅行を残す（引数が無い画面は、途中で使用中の旅行が変わっても保存先は動かない）。未決定（null）なら、決まった旅行
 * - 経路の引数が変わった（鍵が違う）：前の固定は**捨てる**（`pinOpenedTripId(null, …)`）。旅行Aの固定のまま旅行Bの案内を出さない
 * 変わらなければ**同じ物**（`===`）を返す（描画中の `setPin` が止まる：同じ物なら呼ばない）
 */
export function settleOpenedPin(pin: OpenedPin, activeTripId: number | null, route: RouteTripId): OpenedPin {
  const key = routeTripKey(route);
  const tripId = pinOpenedTripId(pin.key === key ? pin.tripId : null, activeTripId, route);
  return pin.key === key && pin.tripId === tripId ? pin : { key, tripId };
}

/** 一覧の画面が出す旅行。経路の旅行 → 形が違えば `null` → 引数が無ければ使用中の旅行 */
export function screenTripId(route: RouteTripId, activeTripId: number | null): number | null {
  if (route.kind === 'id') return route.id;
  if (route.kind === 'invalid') return null;
  return activeTripId;
}

/**
 * 一覧から追加の画面へ行く時に付ける引数。**経路で旅行を開いている時は `tripId` を付ける**（付けないと、追加の画面が使用中の旅行へ書く）。
 * 引数が無い時（使用中の旅行の一覧）は付けない（今まで通り）。形が違う時は付けない（その一覧は「旅行が見つかりません」で、追加の入口を出さない）
 */
export function routeTripParams(route: RouteTripId): { tripId: string } | undefined {
  return route.kind === 'id' ? { tripId: String(route.id) } : undefined;
}

/**
 * 追加・写す画面へ行く時の引数のうち、**その画面が要る他の引数**（`base`：添付の `mode`・リストの `kind`/`scope` など）を持つもの（H-X25 5-B B3a）。
 * `routeTripParams` と同じ決め（経路で旅行を開いている時だけ `tripId` を足す・引数が無い／形が違う時は足さない）で、`base` を**必ず残す**。
 * 一覧の画面は、引数を `{ … }` と直接書かず、この関数の結果（`const xxxParams = routeAddParams(route, { … })`）を渡す
 * （静的な規則 `listPin`：`tripId` の付け忘れ・別の旅行の id の直書きを止める。画面は `...` を使えない）。
 * 日常の買い物（旅行に属さない）の追加へも付ける：追加の画面は日常の買い物では旅行を使わない（`resolveListEdit`）が、保存の後に戻る一覧が、開いている旅行を覚えている
 */
export function routeAddParams<T extends Record<string, string>>(route: RouteTripId, base: T): T & { tripId?: string } {
  return route.kind === 'id' ? { ...base, tripId: String(route.id) } : { ...base };
}

// ─── 旅行の行（hook が読む）と、画面の見え方 ───────────────────────────────────────────

/**
 * hook が読む旅行の行（読むだけ）。`ended`＝アーカイブ済み（終了した旅行）。
 * `started_at`・`ended_at`＝旅行の開始日・終了日（DB の列。無ければ null）。予定の画面が、開いている旅行の期間（新しい予定の既定の日・期間の外の警告）を出すのに使う
 * （欄の名前を `TripDates`〈`events-screen-core.ts`〉と同じにして、そのまま渡せる形にした）
 * `color`＝旅行の色の id（`trips.color`）。読むだけで、色に直す時は `openedTripTint` を通す（列が無い版 7 の DB では付かない）
 */
export type OpenedTripRow = { id: number; name: string; ended: boolean; started_at: string | null; ended_at: string | null; color?: string };

/** 旅行の日付の欄（文字なら文字・それ以外〈無い・null・変な型〉は null。DB の列は `string | null`、web の保存の行は何でも入りうる） */
function tripDateOrNull(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** 旅行の色の欄（文字の時だけ付ける） */
function tripColorField(v: unknown): { color?: string } {
  return typeof v === 'string' ? { color: v } : {};
}

/**
 * native：旅行の表の行（`getTripById`）から、開く旅行の行を作る。終了の印と名前は `tripNameRowOfDb`（5-A と共有。1つの決め）・日付は列のまま。
 * hook は判断を持たず、この関数を呼ぶだけ（`hook-frozen-bodies.mjs` が本文を固定している）
 */
export function openedTripRowOfDb(r: { id: number; name: string; archived_at: string | null; started_at: string | null; ended_at: string | null; color?: string | null }): OpenedTripRow {
  return { ...tripNameRowOfDb(r), started_at: tripDateOrNull(r.started_at), ended_at: tripDateOrNull(r.ended_at), ...tripColorField(r.color) };
}

/** hook が返す読み込みの状態。`idle`＝経路で旅行を開いていない（読まない）・`loading`・`ready`（`trip` が null なら行が無い）・`failed` */
export type OpenedTripLoad = { status: 'idle' | 'loading' | 'ready' | 'failed'; trip: OpenedTripRow | null };

export const OPENED_TRIP_IDLE: OpenedTripLoad = Object.freeze({ status: 'idle', trip: null } as const);
export const OPENED_TRIP_LOADING: OpenedTripLoad = Object.freeze({ status: 'loading', trip: null } as const);

/** hook が覚える結果：どの旅行 id を読んだ結果か（今の id と違う結果は使わない） */
export type OpenedTripResult = { id: number; status: 'ready' | 'failed'; trip: OpenedTripRow | null };

/**
 * hook の状態の決め：読む旅行が無ければ `idle`、結果が今の旅行 id のものでなければ（切り替えた直後・まだ届かない）`loading`、届いていればその結果。
 * 判断は hook に書かず、ここへ置く（`use-all-trip-names` と同じ形）
 */
export function resolveOpenedTripLoad(args: { id: number | null; result: OpenedTripResult | null }): OpenedTripLoad {
  if (args.id === null) return OPENED_TRIP_IDLE;
  if (args.result === null || args.result.id !== args.id) return OPENED_TRIP_LOADING;
  return { status: args.result.status, trip: args.result.trip };
}

/** hook が読む旅行の id：経路で旅行を開いている時だけ（引数が無い・形が違う時は読まない） */
export function routeTripToRead(route: RouteTripId): number | null {
  return route.kind === 'id' ? route.id : null;
}

/** 旅行の表の行（Web の localStorage の行〈何でも入りうる〉）から、開く旅行の行を作る。id が一致する最初の行・読めなければ `failed` */
export function openedTripOfStoredRows(raw: string | null, id: number): OpenedTripResult {
  if (!raw) return { id, status: 'ready', trip: null };
  let rows: unknown;
  try {
    rows = JSON.parse(raw);
  } catch {
    return { id, status: 'failed', trip: null };
  }
  if (!Array.isArray(rows)) return { id, status: 'failed', trip: null };
  for (const r of rows) {
    if (typeof r !== 'object' || r === null) continue;
    const row = r as { id?: unknown; name?: unknown; archived_at?: unknown; started_at?: unknown; ended_at?: unknown; color?: unknown };
    if (row.id !== id) continue;
    // 終了の決めは `trip-names-core.ts` の `isEndedTrip` の1つ（`archived_at` が null でも欠けてもいない。native の `tripNameRowOfDb` と同じ）。日付は文字の時だけ（欠けた行は null）
    return {
      id, status: 'ready',
      trip: { id, name: typeof row.name === 'string' ? row.name : '', ended: isEndedTrip(row.archived_at), started_at: tripDateOrNull(row.started_at), ended_at: tripDateOrNull(row.ended_at), ...tripColorField(row.color) },
    };
  }
  return { id, status: 'ready', trip: null };
}

/** 画面の上に出す案内。`ended`＝終了した旅行を開いている・`other`＝使用中と違う（終了していない）旅行を開いている・`notFound`＝形が違う・消えた・読めない */
export type OpenedTripBanner =
  | { kind: 'none' }
  | { kind: 'ended'; name: string }
  | { kind: 'other'; name: string }
  | { kind: 'notFound' };

export const OPENED_TRIP_NO_BANNER: OpenedTripBanner = Object.freeze({ kind: 'none' } as const);

/**
 * 案内の決め。見つからない（`missing`）なら `notFound`。使用中と同じ旅行なら出さない。違うなら、終了していれば `ended`・そうでなければ `other`
 */
export function openedTripBanner(args: { missing: boolean; sameAsActive: boolean; ended: boolean; name: string }): OpenedTripBanner {
  if (args.missing) return { kind: 'notFound' };
  if (args.sameAsActive) return OPENED_TRIP_NO_BANNER;
  return args.ended ? { kind: 'ended', name: args.name } : { kind: 'other', name: args.name };
}

/** 案内の辞書のキーと値（案内が無ければ null）。キーは `proplus.openedTrip.*`（13言語） */
export function openedTripBannerMessage(banner: OpenedTripBanner): { key: MessageKey; params?: { name: string } } | null {
  switch (banner.kind) {
    case 'none':
      return null;
    case 'ended':
      return { key: 'proplus.openedTrip.ended', params: { name: banner.name } };
    case 'other':
      return { key: 'proplus.openedTrip.other', params: { name: banner.name } };
    case 'notFound':
      return { key: 'proplus.openedTrip.notFound' };
  }
}

/**
 * 旅行の行を読み終えたか（`gate`）：`ready`＝画面を出せる・`loading`＝旅行の行を読んでいる・`missing`＝旅行が見つからない（形が違う・消えた・読めない）
 */
export type OpenedTripGate = 'ready' | 'loading' | 'missing';

export type OpenedTripView = {
  gate: OpenedTripGate;
  /** 題名に出す旅行の名前（開いている旅行の名前。まだ分からない・無い時は null） */
  name: string | null;
  banner: OpenedTripBanner;
};

/**
 * 開いている旅行の見え方。
 * - 引数が無い：使用中の旅行（題名は使用中の旅行の名前・案内なし。使用中の旅行が無ければ名前なし）
 * - 引数の形が違う：見つからない
 * - 引数が使用中と同じ旅行：使用中の旅行の名前・案内なし（旅行の行を待たない）
 * - 引数が別の旅行：行を読んでいる間は `loading`。読めたら、行の名前・終了の印で案内。行が無い・読めない・別の id の行は見つからない
 * @param activeTrip store の使用中の旅行（id と名前だけ使う）
 */
export function openedTripView(args: { route: RouteTripId; activeTrip: { id: number; name: string } | null; loaded: OpenedTripLoad }): OpenedTripView {
  const { route, activeTrip, loaded } = args;
  if (route.kind === 'none') return { gate: 'ready', name: activeTrip?.name ?? null, banner: OPENED_TRIP_NO_BANNER };
  if (route.kind === 'invalid') return { gate: 'missing', name: null, banner: openedTripBanner({ missing: true, sameAsActive: false, ended: false, name: '' }) };
  if (activeTrip !== null && activeTrip.id === route.id) return { gate: 'ready', name: activeTrip.name, banner: OPENED_TRIP_NO_BANNER };
  if (loaded.status === 'idle' || loaded.status === 'loading') return { gate: 'loading', name: null, banner: OPENED_TRIP_NO_BANNER };
  const trip = loaded.status === 'ready' ? loaded.trip : null;
  if (trip === null || trip.id !== route.id) return { gate: 'missing', name: null, banner: openedTripBanner({ missing: true, sameAsActive: false, ended: false, name: '' }) };
  return { gate: 'ready', name: trip.name, banner: openedTripBanner({ missing: false, sameAsActive: false, ended: trip.ended, name: trip.name }) };
}

/**
 * 画面に名前を出している旅行（`openedTripView` の `name` と同じ旅行）の、色を引くための行。名前が出ていない間は null（別の旅行の色を出さない）。
 * 使用中の旅行は store の行・ほかの旅行は読んだ行から取る
 */
export function openedTripTint(args: { route: RouteTripId; activeTrip: { id: number; color?: string | null } | null; loaded: OpenedTripLoad }): { id: number; color?: string | null } | null {
  const { route, activeTrip, loaded } = args;
  const of = (trip: { id: number; color?: string | null }) => ({ id: trip.id, color: trip.color ?? null });
  if (route.kind === 'invalid') return null;
  if (route.kind === 'none') return activeTrip === null ? null : of(activeTrip);
  if (activeTrip !== null && activeTrip.id === route.id) return of(activeTrip);
  const trip = loaded.status === 'ready' ? loaded.trip : null;
  return trip !== null && trip.id === route.id ? of(trip) : null;
}
