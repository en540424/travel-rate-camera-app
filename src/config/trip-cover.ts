/**
 * 旅行の表紙（自分の写真 1 枚。2027-01-01 Human 決定 H-X99。`design/trip-cover-design-2027-01.md`）。旅行の行の 4 つの欄で持つ。
 *
 * react-native・expo を import しない（node の試験から直接読む）。書くのは `db/queries/trip-cover.ts` だけで、4 つの欄はいつも一緒に書く。
 * 元の写真は切らない：持つのは写真の名前と、枠の中心に来る所（写真の中の割合）と大きさ。切り方は `utils/cover-crop-core.ts`。
 */

/** 枠をちょうど埋める大きさの何倍まで大きくできるか */
export const COVER_SCALE = { min: 1, max: 3 } as const;
/** 写真の形（旅行ホームと、位置を決める枠）。幅 390 の時に高さ 292 */
export const COVER_ASPECT = 390 / 292;
/**
 * 旅行ホームの写真の帯の寸法（pt）。位置を決める画面の枠も同じ値で見せる。
 * `overlap`：「次の予定」のカードが重なる高さ。`textGap`：カードと文字の間。`fade`：文字の上の薄くなる帯。`nameSize`・`nameLine`：旅行名
 */
export const COVER_HOME = { overlap: 48, textGap: 14, fade: 66, nameSize: 26, nameLine: 33 } as const;

export type CoverPlacement = {
  /** 枠の中心に来る所（写真の中の割合。0〜1） */
  x: number;
  y: number;
  /** 枠をちょうど埋める大きさの何倍か（`COVER_SCALE`） */
  scale: number;
};
export type TripCover = CoverPlacement & {
  /** native：`photos/` の中のファイル名だけ。Web：画像の URI */
  photo: string;
};

/** 旅行の行の 4 つの欄。版 7 の DB・旧い行では欠けるか NULL */
export type TripCoverFields = { cover_photo?: string | null; cover_x?: number | null; cover_y?: number | null; cover_scale?: number | null };

const inRange = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** 範囲の外は端へ寄せ、数でない物は真ん中・等倍にする */
export function coverPlacement(value: { x?: unknown; y?: unknown; scale?: unknown }): CoverPlacement {
  return { x: inRange(value.x, 0, 1, 0.5), y: inRange(value.y, 0, 1, 0.5), scale: inRange(value.scale, COVER_SCALE.min, COVER_SCALE.max, 1) };
}

/** 旅行の表紙。写真が無ければ null（旅行の色を出す） */
export function tripCoverOf(trip: TripCoverFields | null | undefined): TripCover | null {
  const photo = trip?.cover_photo;
  if (typeof photo !== 'string' || photo === '') return null;
  return { photo, ...coverPlacement({ x: trip?.cover_x, y: trip?.cover_y, scale: trip?.cover_scale }) };
}

/** 4 つの欄の値（表紙なしは 4 つとも NULL） */
export function coverColumns(cover: TripCover | null): Required<TripCoverFields> {
  if (cover === null) return { cover_photo: null, cover_x: null, cover_y: null, cover_scale: null };
  return { cover_photo: cover.photo, cover_x: cover.x, cover_y: cover.y, cover_scale: cover.scale };
}

/** 保存した行の写し（Web）。写さないと、次の書き戻しで表紙が消える */
export function copyCoverColumns(row: TripCoverFields): Required<TripCoverFields> {
  return { cover_photo: row.cover_photo ?? null, cover_x: row.cover_x ?? null, cover_y: row.cover_y ?? null, cover_scale: row.cover_scale ?? null };
}
