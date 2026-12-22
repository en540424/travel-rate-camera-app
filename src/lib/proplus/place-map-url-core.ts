/**
 * PP-09-B 場所に地図のリンクを足すだけの操作（純粋関数）。設計書 pp09 §3-4。
 * `updatePlace` は渡さない座標とメモを消すので使わず、`mapUrl` と `updatedAt` だけを変える。
 */
import { parseMapLink } from './map-link-core';
import type { Place } from './places-core';
import type { OpContext } from './proplus-store-core';
import type { ProPlusStateV2 } from './proplus-v2-core';

export type SetPlaceMapUrlResult =
  | { ok: true; state: ProPlusStateV2; value: { place: Place; added: boolean } }
  | { ok: false; errors: string[] };

/**
 * 保存の時の状態で「まだリンクが無い」（null・undefined・欄なし）場所にだけ付ける。値が入っていれば、開けない値でも
 * 上書きしない（新しい版の Build のリンクを守る）。その時は成功で `added: false`・状態は同じ参照
 * （同じ場所に 2 つの下書きが当たっても、まとめての保存を失敗にしない）。場所が無い・削除済み・リンクが不正は失敗。
 */
export function setPlaceMapUrl(s: ProPlusStateV2, placeId: string, mapUrl: string, clock: OpContext): SetPlaceMapUrlResult {
  const cur = s.places.find((p) => p.id === placeId && p.deletedAt === null);
  if (!cur) return { ok: false, errors: [clock.t('proplus.error.placeNotFound')] };
  // 名前・メモと同じく前後の空白は除く（途中の空白は `parseMapLink` が断る）
  const link = parseMapLink(typeof mapUrl === 'string' ? mapUrl.trim() : mapUrl);
  if (link === null) return { ok: false, errors: [clock.t('proplus.place.error.mapUrlInvalid')] };
  if (cur.mapUrl !== null && cur.mapUrl !== undefined) return { ok: true, state: s, value: { place: cur, added: false } };
  const next: Place = { ...cur, mapUrl: link.url, updatedAt: clock.now() };
  return { ok: true, state: { ...s, places: s.places.map((p) => (p === cur ? next : p)) }, value: { place: next, added: true } };
}
