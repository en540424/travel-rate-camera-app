/**
 * Pro+ の画面の戻り先と、地図で選んだ地点の受け渡し（純粋関数・import 0件）。
 *
 * ■ 戻る（2026-12-02 DEV旅レートの実機：Pro+ の画面・旅行の予定から戻れなかった）
 *   Pro+ の画面群（`app/proplus/`）は入れ子の Stack。設定・カレンダー・記録の詳細から開くと、開いた画面がその Stack の
 *   最初の画面になり、戻るボタンが出なかった（戻る先は外側の Stack にあるため）。最初の画面にだけ独自の戻るボタンを出し、
 *   外側に戻れる履歴があれば直前の画面へ（`router.back()`）、無ければ（直接開かれた時）その機能に近い下タブへ置き換える。
 *   判定は入れ子の Stack 自身の状態で行う（`navigation.canGoBack()` は外側の Stack までさかのぼるので常に true になる）
 */

/** 入れ子の Stack の中で、この画面が一番下（＝標準の戻るボタンが出ない）か */
export function isFirstInStack(state: { routes: readonly { key: string }[] } | undefined, routeKey: string): boolean {
  if (!state || state.routes.length === 0) return true;
  return state.routes[0].key === routeKey;
}

/** 戻れる履歴が無い時（直接開かれた時）の行き先。予定はカレンダー、地図・場所・記録の詳細と編集は履歴、ほかは設定（Pro+ の入口がある所） */
export function proPlusExitFallback(routeName: string): '/calendar' | '/history' | '/settings' {
  if (routeName === 'schedule' || routeName === 'event-edit') return '/calendar';
  if (routeName === 'map' || routeName === 'place-edit' || routeName === 'item-detail' || routeName === 'item-edit') return '/history';
  return '/settings';
}

/**
 * 地図で長押しして選んだ地点を、場所の追加の画面へ渡す（URL の文字列で受け渡す）。
 * 範囲外・数でない値は null（手入力と同じ範囲：緯度 -90〜90、経度 -180〜180）。小数6桁（約10cm）まで
 */
export function parsePickedCoord(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  if (typeof lat !== 'string' || typeof lng !== 'string' || lat.trim() === '' || lng.trim() === '') return null;
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < -90 || a > 90 || b < -180 || b > 180) return null;
  return { lat: a, lng: b };
}

/** 選んだ地点を受け渡し・入力欄の文字列にする（小数6桁） */
export function coordText(v: number): string {
  return v.toFixed(6);
}
