/**
 * ホームの通貨チップ（`KRW → JPY`・`1 KRW = ¥0.11` 等）を押した時の動き（純粋関数・import なし）。
 *
 * H-GX11（2026-12-01 Human 決定B＝A 案）：
 *   - 旅行中：旅行の設定（`trip-edit`）へ案内する。押しただけで旅行の通貨・全体の設定（`selectedCurrency`）・
 *     保存済みの記録を変えない（以前は全体の設定だけが回り、旅行の表示・保存の通貨は変わらなかった）
 *   - 旅行なし（Web のホームだけ。ネイティブのホームは旅行なしでチップを出さない）：全体の設定の外貨を順に回す（以前のまま）
 * 基準通貨（`target_currency`）の変更（C2）はここでも `trip-edit` でも出さない（実装承認は保留）。
 */
export type CurrencyChipAction =
  | { kind: 'openTripSettings'; tripId: number }
  | { kind: 'cycleGlobal'; next: string };

export function currencyChipAction(
  activeTripId: number | null | undefined,
  selectedCurrency: string,
  foreignCodes: readonly string[],
): CurrencyChipAction {
  if (activeTripId != null) return { kind: 'openTripSettings', tripId: activeTripId };
  const idx = foreignCodes.indexOf(selectedCurrency);
  return { kind: 'cycleGlobal', next: foreignCodes[(idx + 1) % foreignCodes.length] };
}
