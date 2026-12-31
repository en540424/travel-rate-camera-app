/**
 * 旅行ごとの色（2026-12-31 Human 決定。`design/app-colors-design-2026-12.md` §3）。6 色のどれか 1 つを旅行の行（`trips.color`）に id で持つ。
 *
 * react-native・expo・辞書の値を import しない（node の試験から直接読む）。色の値は `theme/tokens.ts` の `tripPalette`、名前は辞書（`t(tripColorLabelKey(id))`）。
 * DB へ書くのは id（英字）だけ。並びは「作った順に割り当てる」順で、**後から並べ替えない**（足すなら末尾）。
 */
export const TRIP_COLOR_IDS = ['sea', 'sunset', 'forest', 'sakura', 'night', 'sand'] as const;

export type TripColorId = (typeof TRIP_COLOR_IDS)[number];

export type TripColorLabelKey = `trip.color.${TripColorId}`;

export function isTripColorId(value: unknown): value is TripColorId {
  return typeof value === 'string' && (TRIP_COLOR_IDS as readonly string[]).includes(value);
}

export function tripColorLabelKey(id: TripColorId): TripColorLabelKey {
  return `trip.color.${id}`;
}

/** 作った順の n 番目（0 から）の色 */
export function tripColorAt(order: number): TripColorId {
  const n = TRIP_COLOR_IDS.length;
  return TRIP_COLOR_IDS[(((Math.trunc(order) || 0) % n) + n) % n];
}

/**
 * 旅行の色。行に色が無い・知らない値の時（色の列が無い版 7 の DB、割り当ての前に読んだ行）だけ、id から決まる色にする。
 * 並びの順位から毎回計算しない（旅行を完全に削除すると、ほかの旅行の色がずれるため）。
 */
export function tripColorOf(trip: { id: number; color?: string | null } | null | undefined): TripColorId {
  if (trip == null) return TRIP_COLOR_IDS[0];
  return isTripColorId(trip.color) ? trip.color : tripColorAt(trip.id - 1);
}

/**
 * 新しい旅行を作る画面で、最初に選んでおく色：いちばん新しい旅行の次の色（続けて作った旅行が同じ色にならない）。旅行が無ければ最初の色。
 * `trips` は終了した旅行も含む全部（並びは問わない）。
 */
export function nextTripColor(trips: readonly { id: number; color?: string | null }[]): TripColorId {
  let latest: { id: number; color?: string | null } | null = null;
  for (const trip of trips) if (latest === null || trip.id > latest.id) latest = trip;
  if (latest === null) return TRIP_COLOR_IDS[0];
  return tripColorAt(TRIP_COLOR_IDS.indexOf(tripColorOf(latest)) + 1);
}
