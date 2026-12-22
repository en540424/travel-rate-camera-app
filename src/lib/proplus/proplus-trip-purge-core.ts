/**
 * PX-07 旅行の完全削除：Pro+ の状態から、旅行 X の行を取り除く純粋関数（値の import は同じ lib/proplus の core だけ）。
 * 設計の正本：`design/px07-08-hard-delete-design-2026-12.md` §3-4。
 *
 * ■ 決め
 * - 予定・メモ・持ち物/買い物・リマインダー・添付は、行の `tripId` が X の物を配列から取り除く（論理削除済みの行も）。持ち主や対象はたどらない
 * - 紐付けは、`historyId` が `liveHistoryIds` に無い物を取り除く（X の記録と、DB に無い記録。死んだ紐付けも一緒に片付く）
 * - 場所は `tripId` が X の物だけ扱う。残る行が使っていれば残して `tripId` を null にし、使っていなければ取り除く。
 *   「使っている」＝残る**生きている**予定・持ち物/買い物の `placeId`（`reconcileWithRecordsV2` と同じ見方）か、残る紐付けの `placeId`
 * - そのほかの残る行は 1 文字も変えない（同じ参照のまま）。`reconcileWithRecordsV2`・`detachDeadRefs` は使わない（別の旅行の行まで直すため）
 *
 * ファイルは消さない。消してよい添付の相対パスを返すだけ（消すのは呼び手。保存より先に消す・§3-3）。
 */
import { isLive, removedPaths, type ProPlusStateV2 } from './proplus-v2-core';

export type TripPurgeResult = {
  /** 変わりが無ければ、渡した状態と同じ参照 */
  state: ProPlusStateV2;
  /** 取り除いた添付の相対パス（重複なし・`isValidAttachmentRelPath` を通る物だけ・残る行が指す物は入れない） */
  removedAttachmentPaths: string[];
};

/** 1 つも減らなければ元の配列の参照を返す */
function keepRows<T>(rows: T[], keep: (row: T) => boolean): T[] {
  const out = rows.filter(keep);
  return out.length === rows.length ? rows : out;
}

/**
 * @param liveHistoryIds DB に在る記録の id を、**X の記録を除いて**全件（`trip_id IS NULL OR trip_id <> X`・§3-3 の 2）。
 *   読めなかった時に空の集合を渡してはいけない（全部の紐付けが消える）
 * @param now `tripId` を null にする場所の `updatedAt`
 */
export function purgeTripFromState(
  state: ProPlusStateV2, tripId: number, liveHistoryIds: ReadonlySet<number>, now: string,
): TripPurgeResult {
  const other = (row: { tripId: number | null }): boolean => row.tripId !== tripId;
  const events = keepRows(state.events, other);
  const notes = keepRows(state.notes, other);
  const listItems = keepRows(state.listItems, other);
  const reminders = keepRows(state.reminders, other);
  const attachments = keepRows(state.attachments, other);
  const links = keepRows(state.links, (l) => liveHistoryIds.has(l.historyId));

  const used = new Set<string>();
  for (const e of events) if (isLive(e) && e.placeId) used.add(e.placeId);
  for (const i of listItems) if (isLive(i) && i.placeId) used.add(i.placeId);
  for (const l of links) used.add(l.placeId);

  let placesChanged = false;
  const nextPlaces = state.places.flatMap((p) => {
    if (p.tripId !== tripId) return [p];
    placesChanged = true;
    return used.has(p.id) ? [{ ...p, tripId: null, updatedAt: now }] : [];
  });
  const places = placesChanged ? nextPlaces : state.places;

  if (
    events === state.events && notes === state.notes && listItems === state.listItems && reminders === state.reminders &&
    attachments === state.attachments && links === state.links && places === state.places
  ) return { state, removedAttachmentPaths: [] };

  // 残る行は、論理削除済みでも同じパスを指していれば消さない
  const keptPaths = new Set(attachments.map((a) => a.relPath));
  const removedAttachmentPaths = [...new Set(removedPaths(state.attachments.filter((a) => !other(a))))].filter((p) => !keptPaths.has(p));

  return { state: { ...state, places, links, events, notes, listItems, reminders, attachments }, removedAttachmentPaths };
}
