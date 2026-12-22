/**
 * Pro+ 買い物マップ：保存地点の純粋ロジック（値のimport 0件・`node --test`で検証）。
 *
 * 設計の正本：Vault `旅レートカメラ_ProPlus中核3機能_技術設計・原価制御_2026-11-04` §2・§3-2。
 * - 保存するのは「端末GPSの座標」「利用者が入力した店名・座標」「Apple Place ID」「利用者が貼った地図のリンク（URL の中の場所の内容は読まない）」だけ。
 *   地図検索の結果（名称・住所・座標）は保存しない（Apple DPLA Attachment 6 §2.5）。そのため `coordSource` は
 *   'device_gps' | 'manual' | null のみで、検索由来の値を表す種類を持たない
 * - 場所は旅行に固定しない（別の旅行での再訪を表せる）。旅行との関係は記録・予定の側から引く
 * - 削除は論理削除（`deletedAt`）
 * - 検証エラーの文（保存の前に利用者へ見せる文）は、呼び出し側が渡す翻訳関数 `t` で作る（GX-07。ここは `useT`・`getT` を呼ばない）
 */
import type { TypedTranslator } from '@/i18n';

export type CoordSource = 'device_gps' | 'manual';

export type Place = {
  /** 端末で発行するUUID */
  id: string;
  /** 利用者が入力した店名・地点名 */
  name: string;
  lat: number | null;
  lng: number | null;
  coordSource: CoordSource | null;
  /** Apple Place ID（iOS 18以降・保存可）。無ければnull */
  applePlaceId: string | null;
  memo: string;
  /** この場所を最初に登録した旅行（一覧の絞り込み用。場所そのものは旅行に固定しない） */
  tripId: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** 地図のリンク（利用者が貼った Google マップ・Apple マップの https の URL）。無い時は null。古い Build で保存した行には欄そのものが無い */
  mapUrl?: string | null;
};

/** 記録（conversion_history の1行）と場所の紐付け。1つの記録に場所は1つ */
export type RecordPlaceLink = {
  historyId: number;
  placeId: string;
};

export const PLACE_NAME_MAX = 60;
export const PLACE_MEMO_MAX = 500;

export type PlaceInput = {
  name: string;
  lat?: number | string | null;
  lng?: number | string | null;
  coordSource?: CoordSource | null;
  applePlaceId?: string | null;
  memo?: string;
  tripId?: number | null;
  /** 渡さない（undefined）＝今の値に触らない／null・空文字＝消す／文字列＝検査して入れ替える。画面は、利用者が欄を変えた時だけ渡す */
  mapUrl?: string | null;
};

/**
 * 地図のリンクの検査（実物は `map-link-core` の `parseMapLink`）。通る時は正規化した `url`、通らなければ null。
 * ここから直に import すると `map-link-core` → 添付の core → 版 2 の core → このファイル、と循環するので、呼び手が渡す
 */
export type MapUrlParser = (raw: unknown) => { url: string } | null;

export type PlaceValidation =
  | { ok: true; value: Omit<Place, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'> }
  | { ok: false; errors: string[] };

function toCoord(v: number | string | null | undefined): number | null | 'invalid' {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : 'invalid';
  }
  return Number.isFinite(v) ? v : 'invalid';
}

/**
 * 入力を検証して保存できる形にする。座標は緯度・経度の両方があるか、両方無いかのどちらか。
 * `mapUrl` は前後の空白を除いて検査する（途中の空白は断る）。入力に欄が無い（undefined）時は返す値にも欄を入れない。文字列があるのに `parseMapUrl` が無い時は断る（素通ししない）
 */
export function validatePlaceInput(input: PlaceInput, t: TypedTranslator, parseMapUrl: MapUrlParser): PlaceValidation {
  const errors: string[] = [];
  const name = (input.name ?? '').trim();
  if (name === '') errors.push(t('proplus.place.error.nameRequired'));
  if (name.length > PLACE_NAME_MAX) errors.push(t('proplus.place.error.nameTooLong', { max: PLACE_NAME_MAX }));
  const memo = (input.memo ?? '').trim();
  if (memo.length > PLACE_MEMO_MAX) errors.push(t('proplus.place.error.memoTooLong', { max: PLACE_MEMO_MAX }));

  const lat = toCoord(input.lat);
  const lng = toCoord(input.lng);
  if (lat === 'invalid' || lng === 'invalid') errors.push(t('proplus.place.error.coordInvalid'));
  else if ((lat === null) !== (lng === null)) errors.push(t('proplus.place.error.coordPair'));
  else if (lat !== null && lng !== null) {
    if (lat < -90 || lat > 90) errors.push(t('proplus.place.error.latRange'));
    if (lng < -180 || lng > 180) errors.push(t('proplus.place.error.lngRange'));
  }
  let mapUrl: string | null | undefined;
  if (input.mapUrl !== undefined) {
    const raw: unknown = input.mapUrl;
    if (raw === null || (typeof raw === 'string' && raw.trim() === '')) mapUrl = null;
    else {
      const link = parseMapUrl?.(typeof raw === 'string' ? raw.trim() : raw) ?? null;
      if (link === null) errors.push(t('proplus.place.error.mapUrlInvalid'));
      else mapUrl = link.url;
    }
  }
  if (errors.length) return { ok: false, errors };

  const hasCoord = lat !== null && lng !== null;
  return {
    ok: true,
    value: {
      name,
      lat: hasCoord ? (lat as number) : null,
      lng: hasCoord ? (lng as number) : null,
      coordSource: hasCoord ? (input.coordSource ?? 'manual') : null,
      applePlaceId: input.applePlaceId?.trim() || null,
      memo,
      tripId: input.tripId ?? null,
      ...(mapUrl === undefined ? {} : { mapUrl }),
    },
  };
}

export function hasCoordinate(p: Pick<Place, 'lat' | 'lng'>): p is { lat: number; lng: number } {
  return typeof p.lat === 'number' && typeof p.lng === 'number';
}

const EARTH_RADIUS_M = 6371008.8;

/** 2点間の距離（メートル・大円距離）。 */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** 距離の表示（例：850 m／1.2 km／24 km）。 */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m) || m < 0) return '';
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 10000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}

export type PlaceWithDistance = Place & { distanceM: number | null };

/**
 * 一覧の並び。現在地があれば近い順（座標の無い場所は後ろ）、無ければ更新が新しい順。
 * 削除済みは含めない。tripIdを指定するとその旅行で登録した場所に絞る。
 */
export function sortPlaces(
  places: Place[],
  here: { lat: number; lng: number } | null,
  tripId?: number | null,
): PlaceWithDistance[] {
  const list = places
    .filter((p) => p.deletedAt === null)
    .filter((p) => tripId === undefined || tripId === null || p.tripId === tripId)
    .map((p) => ({ ...p, distanceM: here && hasCoordinate(p) ? distanceMeters(here, p) : null }));
  return list.sort((a, b) => {
    if (here) {
      if (a.distanceM === null && b.distanceM !== null) return 1;
      if (a.distanceM !== null && b.distanceM === null) return -1;
      if (a.distanceM !== null && b.distanceM !== null && a.distanceM !== b.distanceM) return a.distanceM - b.distanceM;
    }
    return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
  });
}

export type MapRegion = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };

/** ピンがすべて入る表示範囲。点が無ければnull、1点なら周囲約1km。 */
export function regionForPoints(points: { lat: number; lng: number }[], paddingRatio = 0.3): MapRegion | null {
  if (points.length === 0) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng);
    maxLng = Math.max(maxLng, p.lng);
  }
  const MIN_DELTA = 0.01;
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(MIN_DELTA, (maxLat - minLat) * (1 + paddingRatio)),
    longitudeDelta: Math.max(MIN_DELTA, (maxLng - minLng) * (1 + paddingRatio)),
  };
}

/** 場所の指定で地図を開いた時の、最初の表示範囲の広さ（緯度・経度とも。約 1km 四方）。ピンが 1 つだけの時の最小の広さ（`regionForPoints` の MIN_DELTA）と同じ */
export const FOCUS_REGION_DELTA = 0.01;

/**
 * 1 点のまわりの狭い表示範囲（場所の指定で開いた時に、その場所を地図の中心にする）。範囲全体が緯度 ±90・経度 ±180 に収まるように中心を寄せる
 * （端・日付変更線の近くで不正な範囲を作らない）。有限でない・範囲外の座標は null（呼び出し側は今までの範囲に戻す）。通信・位置情報は使わない
 */
export function regionAround(p: { lat: number; lng: number }, delta = FOCUS_REGION_DELTA): MapRegion | null {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  if (!Number.isFinite(delta) || delta <= 0 || delta > 180) return null;
  const half = delta / 2;
  return {
    latitude: Math.min(90 - half, Math.max(-90 + half, p.lat)),
    longitude: Math.min(180 - half, Math.max(-180 + half, p.lng)),
    latitudeDelta: delta,
    longitudeDelta: delta,
  };
}

/** 地図が最初に出す範囲の既定（東京。点が 1 つも無い時） */
export const DEFAULT_MAP_REGION: MapRegion = { latitude: 35.6812, longitude: 139.7671, latitudeDelta: 0.2, longitudeDelta: 0.2 };

/**
 * 地図の最初の表示範囲。`center`（場所の指定が有効な時のその場所）があれば、その点のまわりの狭い範囲。
 * 無い時（または座標が不正な時）は今までと同じ：ピンと現在地と`focus`が全部入る範囲 → 点が無ければ既定
 */
export function initialMapRegion(points: { lat: number; lng: number }[], center?: { lat: number; lng: number } | null): MapRegion {
  const around = center ? regionAround(center) : null;
  return around ?? regionForPoints(points) ?? DEFAULT_MAP_REGION;
}

/** 緯度の幅の上限（地球の端から端）。これを超える範囲は地図の部品（MapKit）が受け付けない恐れがある。経度の幅は 2 点の差（短い方は最大 180 度）の 1.3 倍＝最大 234 度で、上限（地球 1 周＝360 度）に届かない */
const MAX_LAT_DELTA = 180;
/** 2 点の範囲の余白（`regionForPoints` の既定と同じ：点の差の 1.3 倍） */
const PAIR_PADDING = 1.3;

/**
 * 2 点（どちらも有効な座標）が入る範囲。余白あり・幅は最小 `FOCUS_REGION_DELTA`・緯度の幅は最大 180（MapKit の上限）。
 * - 緯度：中心を、範囲全体が ±90 に収まる所へ寄せる（極の近くで中心と幅が ±90 をはみ出さない。`regionAround` と同じ守り）
 * - 経度：差が 180 度以下ならそのまま（中心は範囲全体が ±180 に収まる所へ寄せる）。**差が 180 度を超える組は日付変更線を回る短い方**で作る
 *   （東京とホノルルは太平洋側の 62 度。`regionForPoints` のように反対側を回って世界全体にしない）。この時の中心は -180〜180 に直し、範囲は日付変更線をまたぐ（MapKit は受け付ける）
 * 数が有限でなければ null（呼び出し側は場所の指定だけの範囲に戻す）
 */
function regionCoveringPair(a: { lat: number; lng: number }, b: { lat: number; lng: number }): MapRegion | null {
  const rawLngSpan = Math.abs(a.lng - b.lng);
  const wraps = rawLngSpan > 180;
  const lngSpan = wraps ? 360 - rawLngSpan : rawLngSpan;
  const latitudeDelta = Math.min(MAX_LAT_DELTA, Math.max(FOCUS_REGION_DELTA, Math.abs(a.lat - b.lat) * PAIR_PADDING));
  const longitudeDelta = Math.max(FOCUS_REGION_DELTA, lngSpan * PAIR_PADDING);
  const halfLat = latitudeDelta / 2;
  const halfLng = longitudeDelta / 2;
  const latitude = Math.min(90 - halfLat, Math.max(-90 + halfLat, (a.lat + b.lat) / 2));
  let longitude = (a.lng + b.lng) / 2;
  if (wraps) {
    // 反対側（日付変更線を回る側）の中点：-180〜180 に直す
    longitude += 180;
    if (longitude > 180) longitude -= 360;
  } else {
    longitude = Math.min(180 - halfLng, Math.max(-180 + halfLng, longitude));
  }
  const region = { latitude, longitude, latitudeDelta, longitudeDelta };
  return Object.values(region).every(Number.isFinite) ? region : null;
}

/**
 * 地図の部品（`map-canvas.native.tsx`）が最初に出す範囲。点を集めるところから範囲を決めるまでを、部品の外の純粋な関数に置く（部品は呼ぶだけ）。
 * - **場所の指定（`center`）が有効で、現在地（`here`）が取れていない時**：その点のまわりの狭い範囲（`initialMapRegion` と同じ）
 * - **場所の指定が有効で、現在地も取れた時**：その場所と現在地の**両方が入る**範囲。場所の指定を優先したままだと、利用者が「現在地」を押しても
 *   現在地が範囲の外に残る（2026-12-06 の検品・中1）。「現在地が取れたら場所の指定を使わない」にしなかった理由：その範囲は全部のピンと現在地が入る広さ
 *   （国をまたぐほど広い事がある）になり、リンクで開いた場所が見分けにくくなるため。他のピンは範囲に入れない（入れると同じ理由で広がる）
 * - 場所の指定が無い・座標が不正な時：今までと同じ（ピン・現在地・`focus` が全部入る範囲 → 点が無ければ既定）
 * 2 点の範囲は `regionCoveringPair`（余白あり・最小 0.01 度）。経度の差が 180 度を超える組は日付変更線を回る短い方で作り、緯度は ±90 の中に寄せる。緯度の幅は地球の端から端（180 度）を上限にする
 */
export function mapCanvasRegion(input: {
  pins: readonly { lat: number; lng: number }[];
  here: { lat: number; lng: number } | null | undefined;
  focus?: { lat: number; lng: number } | null;
  center?: { lat: number; lng: number } | null;
}): MapRegion {
  const { here, focus, center } = input;
  const points = input.pins.map((p) => ({ lat: p.lat, lng: p.lng }));
  if (here) points.push({ lat: here.lat, lng: here.lng });
  if (focus) points.push({ lat: focus.lat, lng: focus.lng });
  // 両方の座標が有効な時だけ（`regionAround` は、有限で範囲内の座標かの検査に使う）
  if (center && here && regionAround(center) !== null && regionAround(here) !== null) {
    const both = regionCoveringPair(center, here);
    if (both !== null) return both;
  }
  return initialMapRegion(points, center);
}

export type ExternalMapApp = 'apple' | 'google';

/**
 * 外部の地図アプリで経路案内を開くURL（鍵不要）。
 * - 座標があれば座標を目的地にする（端末GPS・手入力の座標はApple・Googleのどちらにも渡せる）
 * - 座標が無ければ利用者が入力した店名で検索させる
 * Apple: https://maps.apple.com/?daddr=… ／ Google Maps URLs: https://www.google.com/maps/dir/?api=1&destination=…
 */
export function externalNavigationUrl(place: Pick<Place, 'name' | 'lat' | 'lng'>, app: ExternalMapApp): string {
  const dest = hasCoordinate(place) ? `${place.lat},${place.lng}` : place.name;
  if (app === 'apple') {
    const q = hasCoordinate(place) ? `&q=${encodeURIComponent(place.name)}` : '';
    return `https://maps.apple.com/?daddr=${encodeURIComponent(dest)}&dirflg=w${q}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=walking`;
}

/** 記録に紐付いた場所を引く（削除済みの場所・孤児のリンクは除く）。 */
export function placeForRecord(historyId: number, links: RecordPlaceLink[], places: Place[]): Place | null {
  const link = links.find((l) => l.historyId === historyId);
  if (!link) return null;
  const place = places.find((p) => p.id === link.placeId);
  return place && place.deletedAt === null ? place : null;
}

/** 場所ごとの記録ID（ピン詳細で「この場所の記録」を出す用）。存在しない記録のリンクは除く。 */
export function recordIdsForPlace(placeId: string, links: RecordPlaceLink[], existingHistoryIds: ReadonlySet<number>): number[] {
  return links.filter((l) => l.placeId === placeId && existingHistoryIds.has(l.historyId)).map((l) => l.historyId);
}

/** 記録に場所を紐付ける（既にあれば置き換え）。新しい配列を返す。 */
export function linkRecordToPlace(links: RecordPlaceLink[], historyId: number, placeId: string | null): RecordPlaceLink[] {
  const rest = links.filter((l) => l.historyId !== historyId);
  return placeId ? [...rest, { historyId, placeId }] : rest;
}

/**
 * 記録の一括削除のあとに、消えた記録へのリンクを外し、どこからも参照されない場所を論理削除する対象として返す。
 * 別の旅行・予定から参照されている場所は残す（設計書§3-2「履歴の一括削除」）。
 */
export function pruneAfterRecordsDeleted(
  links: RecordPlaceLink[],
  existingHistoryIds: ReadonlySet<number>,
  placeIdsReferencedByEvents: ReadonlySet<string>,
  deletedHistoryIds: ReadonlySet<number>,
): { links: RecordPlaceLink[]; orphanPlaceIds: string[] } {
  const affected = new Set(links.filter((l) => deletedHistoryIds.has(l.historyId)).map((l) => l.placeId));
  const kept = links.filter((l) => existingHistoryIds.has(l.historyId) && !deletedHistoryIds.has(l.historyId));
  const stillUsed = new Set(kept.map((l) => l.placeId));
  const orphanPlaceIds = [...affected].filter((id) => !stillUsed.has(id) && !placeIdsReferencedByEvents.has(id));
  return { links: kept, orphanPlaceIds };
}

// ─── 買い物マップの場所の一覧：紐付いた記録の要約（2026-12-02 DEV旅レートの実機の要望） ───────────────
// 記録（conversion_history）には商品名の列が無い。一覧で記録を表す名前は、実際にある列から次の順で選ぶ（商品名を作らない）：
//   メモ（1行目）→ カテゴリー（設定済みで、既知の値の時だけ）→「メモなし」
// 金額は記録の home 通貨の金額（`jpy_amount`・`home_currency`。場所の画面のチップと同じ）。

/** 一覧の要約に使う記録の列（`HistoryRow` の一部） */
export type PlaceRecordLike = { id: number; is_purchased: 0 | 1; created_at: string; memo: string | null; category: string | null };

export type PlaceRecordSummary<R extends PlaceRecordLike> = {
  /** 紐付いていて、読めた記録の件数 */
  total: number;
  purchased: number;
  candidate: number;
  /** 代表の順：購入済みが先、その中で新しい順（同じ時刻は id の大きい順） */
  items: R[];
};

/** 日時の文字列を比べられる形へ（保存の形が 'YYYY-MM-DD HH:MM:SS' と ISO の 'T' 区切りの両方あるため） */
function sortableTime(s: string): string {
  return s.replace(' ', 'T');
}

/**
 * 場所に紐付いた記録の要約。読めない記録（別の旅行・削除済み）へのリンクは数えない（ピンの色と同じ規則）。
 * ピンの色（購入済み／候補／記録なし）と一覧の要約は、この1つの結果から作る（食い違わないように）
 */
export function summarizePlaceRecords<R extends PlaceRecordLike>(
  placeId: string,
  links: readonly RecordPlaceLink[],
  recordsById: ReadonlyMap<number, R>,
): PlaceRecordSummary<R> {
  const seen = new Set<number>();
  const items: R[] = [];
  for (const l of links) {
    if (l.placeId !== placeId || seen.has(l.historyId)) continue;
    seen.add(l.historyId);
    const r = recordsById.get(l.historyId);
    if (r) items.push(r);
  }
  items.sort((a, b) => {
    if (a.is_purchased !== b.is_purchased) return b.is_purchased - a.is_purchased;
    const ta = sortableTime(a.created_at);
    const tb = sortableTime(b.created_at);
    if (ta !== tb) return ta < tb ? 1 : -1;
    return b.id - a.id;
  });
  const purchased = items.filter((r) => r.is_purchased === 1).length;
  return { total: items.length, purchased, candidate: items.length - purchased, items };
}

/** ピンの種類：購入済みの記録がある／候補だけ／記録なし */
export function pinKindForSummary(s: Pick<PlaceRecordSummary<PlaceRecordLike>, 'total' | 'purchased'>): 'purchased' | 'candidate' | 'place' {
  return s.purchased > 0 ? 'purchased' : s.total > 0 ? 'candidate' : 'place';
}

/** 一覧で記録を表す名前の出どころ。`category` は呼び出し側が既知のカテゴリーと確かめた値だけを渡す（未分類・未知の値は null） */
export type RecordNameSource = { kind: 'memo'; text: string } | { kind: 'category'; id: string } | { kind: 'none' };

/** メモの1行目（前後の空白を除く）。空・空白だけなら null */
export function memoFirstLine(memo: string | null | undefined): string | null {
  if (typeof memo !== 'string') return null;
  const line = memo.split(/\r\n|\r|\n/).map((x) => x.trim()).find((x) => x !== '');
  return line ?? null;
}

/** 記録を表す名前：メモ → 既知のカテゴリー → なし（商品名は作らない） */
export function recordNameSource(memo: string | null | undefined, knownCategoryId: string | null): RecordNameSource {
  const text = memoFirstLine(memo);
  if (text) return { kind: 'memo', text };
  if (knownCategoryId) return { kind: 'category', id: knownCategoryId };
  return { kind: 'none' };
}
