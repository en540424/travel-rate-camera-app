/**
 * 旅行の表紙の写真を、枠の形に合わせて置く計算（純粋な関数。`design/trip-cover-design-2027-01.md` §3）。
 *
 * 写真の大きさは「枠をちょうど埋める最小の大きさ × 倍率」。持っている中心を枠の中心に置き、枠に空きが出る分だけ戻す。
 * 枠の形が違う所（旅行ホーム・見本・一覧の小さい写真）も同じ式を通す。
 */
import { COVER_SCALE, coverPlacement, type CoverPlacement } from '@/config/trip-cover';

export type CoverSize = { width: number; height: number };
export type CoverRect = CoverSize & { left: number; top: number };

const usable = (size: CoverSize): boolean => size.width > 0 && size.height > 0 && Number.isFinite(size.width) && Number.isFinite(size.height);

function photoSize(frame: CoverSize, photo: CoverSize, scale: number): CoverSize {
  const fill = Math.max(frame.width / photo.width, frame.height / photo.height) * scale;
  // 割り算の端数で枠より小さくならないようにする
  return { width: Math.max(frame.width, photo.width * fill), height: Math.max(frame.height, photo.height * fill) };
}

const offset = (frame: number, size: number, center: number): number => Math.min(0, Math.max(frame - size, frame / 2 - center * size));

/** 枠の左上から見た、写真の置き場と大きさ。枠か写真の大きさが分からない時は null */
export function coverRect(frame: CoverSize, photo: CoverSize, placement: CoverPlacement): CoverRect | null {
  if (!usable(frame) || !usable(photo)) return null;
  const { x, y, scale } = coverPlacement(placement);
  const size = photoSize(frame, photo, scale);
  return { ...size, left: offset(frame.width, size.width, x), top: offset(frame.height, size.height, y) };
}

/** 枠に空きが出ない所まで戻した中心（見えている中心と、持つ値を同じにする） */
export function settleCover(frame: CoverSize, photo: CoverSize, placement: CoverPlacement): CoverPlacement {
  const rect = coverRect(frame, photo, placement);
  const { scale } = coverPlacement(placement);
  if (rect === null) return coverPlacement(placement);
  return { x: (frame.width / 2 - rect.left) / rect.width, y: (frame.height / 2 - rect.top) / rect.height, scale };
}

/** 写真を指で `dx`・`dy` だけ動かす（右へ動かすと、写真の左の方が見える） */
export function moveCover(frame: CoverSize, photo: CoverSize, from: CoverPlacement, dx: number, dy: number): CoverPlacement {
  const rect = coverRect(frame, photo, from);
  if (rect === null) return coverPlacement(from);
  return settleCover(frame, photo, { x: from.x - dx / rect.width, y: from.y - dy / rect.height, scale: from.scale });
}

/** 枠の中心を動かさずに大きさを変える（1〜3 倍） */
export function zoomCover(frame: CoverSize, photo: CoverSize, from: CoverPlacement, scale: number): CoverPlacement {
  return settleCover(frame, photo, { ...from, scale: Math.min(COVER_SCALE.max, Math.max(COVER_SCALE.min, scale)) });
}
