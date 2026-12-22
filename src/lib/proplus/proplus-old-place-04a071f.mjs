/**
 * テスト専用の固定の見本（テストではない）。地図のリンクの欄を知らない古い版の場所の更新。
 * 出所：commit 04a071f の `src/lib/proplus/places-core.ts`（`toCoord`・`validatePlaceInput`）と
 * `proplus-store-core.ts`（`updatePlace`）。型の注記を外しただけで、本文はそのまま。直さない。
 */
const PLACE_NAME_MAX = 60;
const PLACE_MEMO_MAX = 500;

function toCoord(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : 'invalid';
  }
  return Number.isFinite(v) ? v : 'invalid';
}

/** 入力を検証して保存できる形にする。座標は緯度・経度の両方があるか、両方無いかのどちらか。 */
function validatePlaceInput(input, t) {
  const errors = [];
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
  if (errors.length) return { ok: false, errors };

  const hasCoord = lat !== null && lng !== null;
  return {
    ok: true,
    value: {
      name,
      lat: hasCoord ? lat : null,
      lng: hasCoord ? lng : null,
      coordSource: hasCoord ? (input.coordSource ?? 'manual') : null,
      applePlaceId: input.applePlaceId?.trim() || null,
      memo,
      tripId: input.tripId ?? null,
    },
  };
}

export function oldUpdatePlace(s, id, input, clock) {
  const cur = s.places.find((p) => p.id === id && p.deletedAt === null);
  if (!cur) return { ok: false, errors: [clock.t('proplus.error.placeNotFound')] };
  // 旅行とApple Place IDは、入力で明示されない限り元の値を保つ（旅行は変えない）
  const v = validatePlaceInput({ applePlaceId: cur.applePlaceId, ...input, tripId: cur.tripId }, clock.t);
  if (!v.ok) return v;
  const next = { ...cur, ...v.value, updatedAt: clock.now() };
  return { ok: true, state: { ...s, places: s.places.map((p) => (p.id === id ? next : p)) }, value: next };
}
