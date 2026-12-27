/**
 * PP-04：旅のメモと予定の、相互の移動の決め（純粋関数。React・expo に依らない。`node --test` で検証）。保存の形は変えない（`TripNote.eventId` を読むだけ）。
 *
 * - 移り方は `push` だけ（元の編集の画面は下に残り、打ちかけは消えない）
 * - 移った先には印（`linked`）を付け、そこから相手へは移れなくする。直接の行き来では画面は 2 枚まで（戻るは 1 段）・同じ物の編集の画面が 2 枚重ならない（地図などの回り道では、この限りでない）
 * - 経路の旅行の指定（`tripId`）は引き継ぐ
 */
import { buildNoteRows, linkedEvent, type NoteRow } from './notes-screen-core';
import { routeTripParams, type RouteTripId } from './opened-trip-core';
import type { ProPlusAccess } from './proplus-access-core';
import { proPlusCapability } from './proplus-permissions-core';
import { isLive, type TripNote } from './proplus-v2-core';
import type { TripEvent } from './trip-events-core';

export type LinkParams = { id: string; linked: '1'; tripId?: string };

/** 相手の画面から来たか。経路の値は外から来るので、何か入っていれば「来た」（移れなくする方向にだけ使う） */
export function arrivedByLink(raw: unknown): boolean {
  return raw !== undefined;
}

function openParams(id: string, route: RouteTripId): LinkParams {
  const trip = routeTripParams(route);
  return trip === undefined ? { id, linked: '1' } : { id, linked: '1', tripId: trip.tripId };
}

export const eventOpenParams = openParams;
export const noteOpenParams = openParams;

/**
 * メモの編集の「予定を開く」。予定の側から来た時・結び付いた先が無い時（消えた・別の旅行・結び付けなし）は null。
 * 追加の画面（`noteId` が null）も null：上の画面で保存の結果が分からなくなると、下の追加のフォームは畳まれて書きかけが消える。保存してから開く
 */
export function noteEventLink(i: {
  noteId: string | null;
  linked: boolean; eventId: string | null; events: readonly TripEvent[]; tripId: number; route: RouteTripId;
}): { title: string; params: LinkParams } | null {
  if (i.noteId === null || i.linked) return null;
  const event = linkedEvent(i.eventId, i.events, i.tripId);
  return event === null ? null : { title: event.title ?? '', params: eventOpenParams(event.id, i.route) };
}

/** その予定に結び付いたメモ（同じ旅行の生きている物・一覧と同じ順）。追加の画面・予定が無い・見られない権利では空 */
export function eventNoteRows(i: {
  access: ProPlusAccess; notes: readonly TripNote[]; events: readonly TripEvent[]; eventId: string | null; tripId: number;
}): NoteRow[] {
  if (i.eventId === null || !proPlusCapability(i.access, 'note').view || linkedEvent(i.eventId, i.events, i.tripId) === null) return [];
  return buildNoteRows({ notes: [...i.notes], events: [...i.events] }, i.tripId).filter((r) => r.note.eventId === i.eventId);
}

/** 予定の一覧の行の印（「メモn件」）。0 件は null（行は今と 1 文字も変えない） */
export function eventNoteRowPart(
  notes: readonly TripNote[], event: Pick<TripEvent, 'id' | 'tripId'>,
): { key: 'proplus.event.notes.rowMark'; params: { count: number } } | null {
  // 行を描くたびに呼ぶので、数えるだけ（並べ替え・本文の冒頭は作らない）
  const count = notes.filter((n) => isLive(n) && n.tripId === event.tripId && n.eventId === event.id).length;
  return count > 0 ? { key: 'proplus.event.notes.rowMark', params: { count } } : null;
}
