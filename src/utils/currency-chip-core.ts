/**
 * ホームの通貨チップ（`KRW → JPY`・`1 KRW = ¥0.11` 等）を押した時の動き（純粋関数・import なし）。
 *
 * H-GX11（2026-12-01 Human 決定B＝A 案）：
 *   - 旅行中：旅行の設定（`trip-edit`）へ案内する。押しただけで旅行の通貨・全体の設定（`selectedCurrency`）・
 *     保存済みの記録を変えない（以前は全体の設定だけが回り、旅行の表示・保存の通貨は変わらなかった）
 *   - 旅行なし（Web のホームだけ。ネイティブのホームは旅行なしでチップを出さない）：通貨の選択の画面（検索つき）を開く
 *     （W-03：通貨が33になり、全体の設定の外貨を順に回す形は使えない。設計書 §2-4。選んだ通貨は全体の設定へ書く）
 * 基準通貨（`target_currency`）の変更（C2）はここでも `trip-edit` でも出さない（実装承認は保留）。
 */
export type CurrencyChipAction =
  | { kind: 'openTripSettings'; tripId: number }
  | { kind: 'openCurrencySelect' };

export function currencyChipAction(activeTripId: number | null | undefined): CurrencyChipAction {
  if (activeTripId != null) return { kind: 'openTripSettings', tripId: activeTripId };
  return { kind: 'openCurrencySelect' };
}
