/**
 * 使用中の旅行が一覧から外れた後の付け替え（`removeTrip` の後半の切り出し。設計書 §7）。画面の終了（アーカイブ）と、
 * 旅行の完全削除（起動の続きを含む）の両方が使う。選ぶ順は呼び手が渡す並びの先頭。通貨の決め方は `removeTrip` と同じ。
 */
import type { CurrencyCode } from '../../constants/currencies';

export type ActiveStoreDeps<T> = {
  setActiveTrip: (trip: T | null) => void;
  setSelectedCurrency: (code: CurrencyCode) => void;
};

/** `next`：選んだ旅行（無ければ null → 通貨は USD）。`trip`：store に入れる行（`next` を読み直した物） */
export function applyActiveTrip<T extends { base_currency: CurrencyCode }>(next: unknown, trip: T | null, store: ActiveStoreDeps<T>): void {
  store.setActiveTrip(trip);
  if (trip) store.setSelectedCurrency(trip.base_currency);
  else if (!next) store.setSelectedCurrency('USD');
}

/** `activate`：DB の `is_active` を付け替えて、読み直した行を返す（`next` が在る時だけ呼ぶ） */
export async function activateNextTrip<T extends { base_currency: CurrencyCode }>(
  remaining: readonly T[],
  activate: (next: T) => Promise<T | null>,
  store: ActiveStoreDeps<T>,
): Promise<void> {
  const next = remaining[0] ?? null;
  const trip = next ? await activate(next) : null;
  applyActiveTrip(next, trip, store);
}
