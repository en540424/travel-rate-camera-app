/**
 * Pro+のデータ（場所・記録との紐付け・予定）の状態と操作（純粋関数・`node --test`で検証）。
 *
 * ■ 保存先について（重要）
 * 本番の保存先は設計書§3-2・§10工程6の「DB v8（places・record_places・trip_events）」で、**Human承認（H-P5）と
 * db-guardianの確認が前提**のため、まだ既存DB（travelrate.db）へは入れていない。
 * それまでの間は、既存DBとは別のJSONファイル（`proplus-storage.ts`）へ保存する。既存のテーブル・migration・保存処理には触れない。
 * DB v8が承認されたら、このJSONを1回だけDBへ移す（`exportForMigration`）。状態の形はDB v8の列と1対1に揃えてある。
 *
 * ■ 守ること
 * - 削除は論理削除（`deletedAt`）。物理削除はしない
 * - 読み込めない（壊れた・新しい版の）ファイルを上書きしない（`proplus-storage.ts` が判定し、ここでは版を検査する）
 * - 利用者に見せるエラーの文は、操作に渡す `OpContext` の翻訳関数 `t` で作る（GX-07。ここは `useT`・`getT` を呼ばない）
 */
import type { TypedTranslator } from '@/i18n';

import {
  linkRecordToPlace, pruneAfterRecordsDeleted, validatePlaceInput,
  type MapUrlParser, type Place, type PlaceInput, type RecordPlaceLink,
} from './places-core';
import { validateEventInput, type EventInput, type TripEvent } from './trip-events-core';

export const PROPLUS_STATE_VERSION = 1;

export type ProPlusState = {
  version: typeof PROPLUS_STATE_VERSION;
  places: Place[];
  links: RecordPlaceLink[];
  events: TripEvent[];
};

export const EMPTY_PROPLUS_STATE: ProPlusState = { version: PROPLUS_STATE_VERSION, places: [], links: [], events: [] };

export type Clock = { now: () => string; newId: () => string };

/** 時計とID発行に、エラーの文を作る翻訳関数を足したもの。エラーを返しうる操作はこれを受ける（`Clock` として渡す先にもそのまま使える） */
export type OpContext = Clock & { t: TypedTranslator };

export type OpResult<T> = { ok: true; state: ProPlusState; value: T; warnings?: string[] } | { ok: false; errors: string[] };

/**
 * v1 から来た3配列（場所・紐付け・予定）の形の検査。**v1 の検査と版 2 の検査が同じものを呼ぶ**（版 2 で厳しくすると、
 * v1 の検査を通って移行したデータが版 2 の読み込みで `invalid` になり `blocked` で固定されるため。設計書 §5-2・INV-15）。
 * 検査の強さを変えない（今は場所が `id`・`name`、紐付けが `historyId`・`placeId`、予定が `id`・`tripId`・`startsLocal` を見るだけ）。
 */
export function hasValidV1Arrays(r: { places?: unknown; links?: unknown; events?: unknown }): boolean {
  if (!Array.isArray(r.places) || !Array.isArray(r.links) || !Array.isArray(r.events)) return false;
  const placeOk = r.places.every((p) => p && typeof p.id === 'string' && typeof p.name === 'string');
  const linkOk = r.links.every((l) => l && typeof l.historyId === 'number' && typeof l.placeId === 'string');
  const eventOk = r.events.every((e) => e && typeof e.id === 'string' && typeof e.tripId === 'number' && typeof e.startsLocal === 'string');
  return placeOk && linkOk && eventOk;
}

/** 保存ファイルの中身を検査する。版が新しい・形が違う時は理由を返し、呼び出し側は上書きしない。 */
export function parseProPlusState(raw: unknown): { ok: true; state: ProPlusState } | { ok: false; reason: 'newer_version' | 'invalid' } {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'invalid' };
  const r = raw as Partial<ProPlusState> & { version?: unknown };
  if (typeof r.version !== 'number') return { ok: false, reason: 'invalid' };
  if (r.version > PROPLUS_STATE_VERSION) return { ok: false, reason: 'newer_version' };
  if (!hasValidV1Arrays(r)) return { ok: false, reason: 'invalid' };
  return { ok: true, state: { version: PROPLUS_STATE_VERSION, places: r.places as Place[], links: r.links as RecordPlaceLink[], events: r.events as TripEvent[] } };
}

/** 「生きている行を数える」ための最小の形（版 2 の新しい4種類もこれを満たす） */
type MaybeLiveRow = { deletedAt: string | null };

/**
 * 失効の時に「閲覧のみ」にするかの判定に使う、Pro+ のデータの有無（INV-14）。
 * 版 1 の状態（場所・予定だけ）では今までと同じ結果。版 2 の状態では、メモ・持ち物と買い物・リマインダー・添付の生きている行も数える
 * （広げないと、持ち物だけを持つ人が失効すると 'upsell' になりデータが見えなくなる）。`links` は場所が要るので数えない。
 */
export function hasAnyProPlusData(
  s: Pick<ProPlusState, 'places' | 'events'> & {
    notes?: readonly MaybeLiveRow[]; listItems?: readonly MaybeLiveRow[]; reminders?: readonly MaybeLiveRow[]; attachments?: readonly MaybeLiveRow[];
  },
): boolean {
  const live = (rows: readonly MaybeLiveRow[] | undefined) => (rows ?? []).some((x) => x.deletedAt === null);
  return live(s.places) || live(s.events) || live(s.notes) || live(s.listItems) || live(s.reminders) || live(s.attachments);
}

/** `parseMapUrl` は地図のリンクの検査（`validatePlaceInput` を参照）。`updatePlace` も同じ */
export function addPlace(s: ProPlusState, input: PlaceInput, clock: OpContext, parseMapUrl: MapUrlParser): OpResult<Place> {
  const v = validatePlaceInput(input, clock.t, parseMapUrl);
  if (!v.ok) return v;
  const now = clock.now();
  const place: Place = { ...v.value, id: clock.newId(), createdAt: now, updatedAt: now, deletedAt: null };
  return { ok: true, state: { ...s, places: [...s.places, place] }, value: place };
}

export function updatePlace(s: ProPlusState, id: string, input: PlaceInput, clock: OpContext, parseMapUrl: MapUrlParser): OpResult<Place> {
  const cur = s.places.find((p) => p.id === id && p.deletedAt === null);
  if (!cur) return { ok: false, errors: [clock.t('proplus.error.placeNotFound')] };
  // 旅行とApple Place IDは、入力で明示されない限り元の値を保つ（旅行は変えない）
  const v = validatePlaceInput({ applePlaceId: cur.applePlaceId, ...input, tripId: cur.tripId }, clock.t, parseMapUrl);
  if (!v.ok) return v;
  const next: Place = { ...cur, ...v.value, updatedAt: clock.now() };
  return { ok: true, state: { ...s, places: s.places.map((p) => (p.id === id ? next : p)) }, value: next };
}

/** 場所を論理削除し、この場所への記録の紐付けと予定の場所を外す。 */
export function deletePlace(s: ProPlusState, id: string, clock: OpContext): OpResult<null> {
  if (!s.places.some((p) => p.id === id && p.deletedAt === null)) return { ok: false, errors: [clock.t('proplus.error.placeNotFound')] };
  const now = clock.now();
  return {
    ok: true,
    value: null,
    state: {
      ...s,
      places: s.places.map((p) => (p.id === id ? { ...p, deletedAt: now, updatedAt: now } : p)),
      links: s.links.filter((l) => l.placeId !== id),
      events: s.events.map((e) => (e.placeId === id ? { ...e, placeId: null, updatedAt: now } : e)),
    },
  };
}

export function setRecordPlace(s: ProPlusState, historyId: number, placeId: string | null, ctx: OpContext): OpResult<null> {
  if (placeId && !s.places.some((p) => p.id === placeId && p.deletedAt === null)) return { ok: false, errors: [ctx.t('proplus.error.placeNotFound')] };
  return { ok: true, state: { ...s, links: linkRecordToPlace(s.links, historyId, placeId) }, value: null };
}

/**
 * 記録が消えた後の整理。今ある記録IDの集合を受け取り、消えた記録の紐付けを外し、
 * どこからも参照されなくなった場所を論理削除する（予定から使われている場所は残す）。
 */
export function reconcileWithRecords(s: ProPlusState, existingHistoryIds: ReadonlySet<number>, clock: Clock): ProPlusState {
  const deleted = new Set(s.links.filter((l) => !existingHistoryIds.has(l.historyId)).map((l) => l.historyId));
  if (deleted.size === 0) return s;
  const usedByEvents = new Set(s.events.filter((e) => e.deletedAt === null && e.placeId).map((e) => e.placeId as string));
  const r = pruneAfterRecordsDeleted(s.links, existingHistoryIds, usedByEvents, deleted);
  // 記録から作った場所のうち、手で登録しただけの場所（紐付けが元から無い）は消さない：pruneは「紐付けがあった場所」だけを返す
  const now = clock.now();
  const orphan = new Set(r.orphanPlaceIds);
  return {
    ...s,
    links: r.links,
    places: s.places.map((p) => (orphan.has(p.id) && p.deletedAt === null ? { ...p, deletedAt: now, updatedAt: now } : p)),
  };
}

function checkEventPlace(s: ProPlusState, placeId: string | null | undefined, t: TypedTranslator): string[] {
  if (!placeId) return [];
  return s.places.some((p) => p.id === placeId && p.deletedAt === null) ? [] : [t('proplus.error.eventPlaceNotFound')];
}

export function addEvent(
  s: ProPlusState, input: EventInput, clock: OpContext, trip?: { startDate: string | null; endDate: string | null },
): OpResult<TripEvent> {
  const v = validateEventInput(input, clock.t, trip);
  if (!v.ok) return v;
  const placeErrors = checkEventPlace(s, v.value.placeId, clock.t);
  if (placeErrors.length) return { ok: false, errors: placeErrors };
  const now = clock.now();
  // 終わりの時刻帯は、値がある時だけ欄を書く
  const { endsTz, ...value } = v.value;
  const ev: TripEvent = { ...value, ...(endsTz === null ? {} : { endsTz }), id: clock.newId(), createdAt: now, updatedAt: now, deletedAt: null };
  return { ok: true, state: { ...s, events: [...s.events, ev] }, value: ev, warnings: v.warnings };
}

export function updateEvent(
  s: ProPlusState, id: string, input: EventInput, clock: OpContext, trip?: { startDate: string | null; endDate: string | null },
): OpResult<TripEvent> {
  const cur = s.events.find((e) => e.id === id && e.deletedAt === null);
  if (!cur) return { ok: false, errors: [clock.t('proplus.error.eventNotFound')] };
  const v = validateEventInput({ ...input, tripId: cur.tripId }, clock.t, trip);
  if (!v.ok) return v;
  const placeErrors = checkEventPlace(s, v.value.placeId, clock.t);
  if (placeErrors.length) return { ok: false, errors: placeErrors };
  // 欄の無い行に null を書き足さない（今ある行の形を変えない）。欄のある行は null も書いて古い値を消す
  const { endsTz, ...value } = v.value;
  const next: TripEvent = { ...cur, ...value, ...(endsTz !== null || 'endsTz' in cur ? { endsTz } : {}), updatedAt: clock.now() };
  return { ok: true, state: { ...s, events: s.events.map((e) => (e.id === id ? next : e)) }, value: next, warnings: v.warnings };
}

export function deleteEvent(s: ProPlusState, id: string, clock: OpContext): OpResult<null> {
  if (!s.events.some((e) => e.id === id && e.deletedAt === null)) return { ok: false, errors: [clock.t('proplus.error.eventNotFound')] };
  const now = clock.now();
  return { ok: true, value: null, state: { ...s, events: s.events.map((e) => (e.id === id ? { ...e, deletedAt: now, updatedAt: now } : e)) } };
}

/** DB v8へ移す時の行（論理削除も含めて全部。同期・監査のため）。 */
export function exportForMigration(s: ProPlusState) {
  return {
    places: s.places.map((p) => ({
      uuid: p.id, name: p.name, lat: p.lat, lng: p.lng, coord_source: p.coordSource, apple_place_id: p.applePlaceId,
      memo: p.memo, trip_id: p.tripId, created_at: p.createdAt, updated_at: p.updatedAt, deleted_at: p.deletedAt, map_url: p.mapUrl ?? null,
    })),
    record_places: s.links.map((l) => ({ history_id: l.historyId, place_uuid: l.placeId })),
    trip_events: s.events.map((e) => ({
      uuid: e.id, trip_id: e.tripId, kind: e.kind, title: e.title, starts_local: e.startsLocal, ends_local: e.endsLocal,
      tz_iana: e.tz, ends_tz_iana: e.endsTz ?? null, all_day: e.allDay ? 1 : 0, place_uuid: e.placeId, memo: e.memo,
      created_at: e.createdAt, updated_at: e.updatedAt, deleted_at: e.deletedAt,
    })),
  };
}

/** 端末内で使うID（UUID v4形式）。crypto.randomUUIDが無い環境ではMath.randomで作る（端末内の識別だけに使う）。 */
export function newLocalId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
