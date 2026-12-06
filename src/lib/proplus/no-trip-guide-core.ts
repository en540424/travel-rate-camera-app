/**
 * H-X28 3-A：進行中（使用中）の旅行が無い時の Pro+ の画面の案内と道（純粋関数。React・expo・辞書の値に依らない。`node --test` で検証）。
 *
 * 決定（2026-12-05 H-X28・案 C の方向）：進行中の旅行が無い時は、その旨の案内・新しい旅行の作成への道・既存と過去の旅行への道を出す。**過去の旅行を勝手に選ばない**。
 * 具体の UI（文の言い回し・ボタンの並び・置き場所）は、実機の確認の後に調整する。
 *
 * 出す物（これだけ）：
 * - 文のキー（`NO_TRIP_MESSAGE_KEY`）：「進行中（使用中）の旅行がありません。」。見るだけの人にも書ける人にも同じ文（旅行を選んだ後に何ができるかは言わない）
 * - 道（`NO_TRIP_ACTIONS`・この順）：
 *   1. `create`：新しい旅行を作る → `/trip-create`（今のアプリの作成の画面。設定・旅行の一覧から行く道と同じ）
 *   2. `list`：旅行の一覧（終了した旅行を含む）→ `/trip-list`（今の一覧の画面。終了した旅行は一覧の下にあり、押すと記録の一覧へ行ける）
 *
 * **この単位（新しい core・部品・ホーム・12画面）が持ち込まないもの**：旅行を選ぶ・選び直す（store の `setActiveTrip`・`useTrips()` の「無ければ先頭を選ぶ」）・DB への書き込み・通貨の設定。
 * 案内は「道を見せる」だけで、この単位の中では旅行を選ばない（Pro+ の入口の門 `active-trip-boot-core.ts` が「使用中の旅行を読むだけで選ばない」のと同じ向き）。
 * **行き先の画面は別**：`/trip-list`・`/trip-create` は今までの仕組みで `useTrips()` を呼ぶ。開いた時に使用中の旅行が無ければ、終了していない旅行のうち使用中の印のある旅行（無ければ先頭の旅行）を
 * store へ入れ、その旅行の通貨も書き換える（`hooks/use-trips.native.ts` の初回マウント）。この単位では変えていない。案内から行っただけで使用中の旅行が決まりうる点は、発注書 §3-1 の論点（Human の確認）。
 * 辞書のキーは `proplus.ui.noTrip.*`（13言語）。道は expo-router の経路の文字列だけを返し、ここでは `router` を import しない
 * （押した時の動きは `components/proplus/no-trip-guide.tsx`）。
 *
 * 終了した旅行の Pro+ のデータ（メモ・予定・リスト・添付）を一覧から開く道は、この単位には含まない（H-X28 の 3-B・H-X25 の 5-B と同じ仕組みが要る）。
 */
import type { MessageKey } from '@/i18n';

/** 案内の文（旅行が無い時。権限・`editable` に依らず1つ） */
export const NO_TRIP_MESSAGE_KEY: MessageKey = 'proplus.ui.noTrip.message';

/** 道の行き先（今のアプリの経路。`app/trip-create.tsx`・`app/trip-list.tsx`） */
export type NoTripRoute = '/trip-create' | '/trip-list';

/** `create`＝新しい旅行を作る／`list`＝旅行の一覧（終了した旅行を含む） */
export type NoTripActionId = 'create' | 'list';

export type NoTripAction = { readonly id: NoTripActionId; readonly labelKey: MessageKey; readonly href: NoTripRoute };

/** 道。出す順（作る・一覧）。書き換えられないように凍らせる */
export const NO_TRIP_ACTIONS: readonly NoTripAction[] = Object.freeze([
  Object.freeze({ id: 'create', labelKey: 'proplus.ui.noTrip.create', href: '/trip-create' } as const),
  Object.freeze({ id: 'list', labelKey: 'proplus.ui.noTrip.list', href: '/trip-list' } as const),
]);

export type NoTripGuide = { readonly messageKey: MessageKey; readonly actions: readonly NoTripAction[] };

/** 各 Pro+ 画面の `noTrip` の枝が出す案内（文と2つの道）。入力は取らない（旅行が無い時に出す物は、画面によらず同じ） */
export function noTripGuide(): NoTripGuide {
  return { messageKey: NO_TRIP_MESSAGE_KEY, actions: NO_TRIP_ACTIONS };
}

/**
 * Pro+ のホームが上に案内を出すか。**使用中の旅行が無い時だけ**（`activeTripId === null`）真。あれば偽（何も出さない）。出す物は `noTripGuide()`（各画面の `noTrip` の枝と同じ案内）。
 *
 * 「門の読み込みが終わった時だけ」は、この関数の入力ではなく**構造**で守る：ホーム（`app/proplus/index.tsx`）は `ProPlusTripGate` の中（`app/proplus/_layout.tsx`）にあり、
 * 門は `tripGateView(status) === 'content'`（読み込み済み）になるまで画面を描かない（読み込み中・読めなかった時は「読み込み中」「読めなかった」だけ）。
 * なのでホームが描かれた時点で、使用中の旅行の読み込みは終わっている（`none`＝使用中の旅行が無い、のまま）。ホームから `useTripBoot` を呼ばない（門だけが呼ぶ）。
 * 旅行の ID は `useTripStore((s) => s.activeTrip)` を**読むだけ**で渡す（選ばない・書かない）。
 */
export function showHomeNoTripGuide(activeTripId: number | null): boolean {
  return activeTripId === null;
}
