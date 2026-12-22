/**
 * PX-07 旅行の完全削除：Pro+ の状態から、旅行 X の行を取り除く純粋関数（値の import は同じ lib/proplus の core だけ）。
 * 設計の正本：`design/px07-08-hard-delete-design-2026-12.md` §3-4。
 *
 * ■ 決め
 * - 予定・メモ・持ち物/買い物・リマインダー・添付は、行の `tripId` が X の物を配列から取り除く（論理削除済みの行も）。持ち主や対象はたどらない
 * - 紐付けは、`historyId` が `survivingHistory` に無い物を取り除く（X の記録と、DB に無い記録。死んだ紐付けも一緒に片付く）
 * - 場所は `tripId` が X の物だけ扱う。残る行が使っていなければ取り除く。使っていれば残して、使っている残りの旅行へ付け替える
 *   （null にすると、その旅行を後で消しても、誰も使わない場所の名前・メモが残るため。設計書 §3-4 の「null にする」はこの決めで置き換え）。
 *   「使っている」＝残る**生きている**予定・持ち物/買い物の `placeId`（`reconcileWithRecordsV2` と同じ見方）か、残る紐付けの `placeId`。
 *   付け替え先は、その行・紐付けの記録の旅行の id のうち、null でない一番小さい id。旅行の無い買い物・記録だけが使うなら null
 * - そのほかの残る行は 1 文字も変えない（同じ参照のまま）。`reconcileWithRecordsV2`・`detachDeadRefs` は使わない（別の旅行の行まで直すため）
 *
 * ファイルは消さない。消してよい添付の相対パスを返すだけ（消すのは呼び手。保存より先に消す・§3-3）。
 */
import { isLive, removedPaths, type ProPlusStateV2 } from './proplus-v2-core';

export type TripPurgeResult = {
  /** 変わりが無ければ、渡した状態と同じ参照 */
  state: ProPlusStateV2;
  changed: boolean;
  /** 取り除いたリマインダーの id（論理削除済みの行も） */
  reminderIds: string[];
  /** 取り除いた添付の相対パス（重複なし・`isValidAttachmentRelPath` を通る物だけ・残る行が指す物は入れない） */
  attachmentPaths: string[];
};

/** 1 つも減らなければ元の配列の参照を返す */
function keepRows<T>(rows: T[], keep: (row: T) => boolean): T[] {
  const out = rows.filter(keep);
  return out.length === rows.length ? rows : out;
}

/**
 * @param survivingHistory DB に在る記録の id → その旅行の id（旅行の無い記録は null）を、**X の記録を除いて**全件
 *   （`trip_id IS NULL OR trip_id <> X`・§3-3 の 2）。**engine の同じ job の中で読んだ物だけを渡す**
 *   （先に読んだ古い一覧を渡すと、後から足した記録の生きた紐付けが消える）。読めなかった時に空を渡してはいけない（全部の紐付けが消える）
 * @param nowIso 付け替える場所の `updatedAt`
 */
export function purgeTripFromState(
  state: ProPlusStateV2, tripId: number, survivingHistory: ReadonlyMap<number, number | null>, nowIso: string,
): TripPurgeResult {
  const other = (row: { tripId: number | null }): boolean => row.tripId !== tripId;
  const events = keepRows(state.events, other);
  const notes = keepRows(state.notes, other);
  const listItems = keepRows(state.listItems, other);
  const reminders = keepRows(state.reminders, other);
  const attachments = keepRows(state.attachments, other);
  const links = keepRows(state.links, (l) => survivingHistory.has(l.historyId));

  // 使われている場所 → 付け替え先（使っている旅行の一番小さい id。旅行の無い物だけなら null）
  const used = new Map<string, number | null>();
  const markUsed = (placeId: string, by: number | null): void => {
    const cur = used.get(placeId) ?? null;
    used.set(placeId, by === null || (cur !== null && cur < by) ? cur : by);
  };
  for (const e of events) if (isLive(e) && e.placeId) markUsed(e.placeId, e.tripId);
  for (const i of listItems) if (isLive(i) && i.placeId) markUsed(i.placeId, i.tripId);
  for (const l of links) markUsed(l.placeId, survivingHistory.get(l.historyId) ?? null);

  let placesChanged = false;
  const nextPlaces = state.places.flatMap((p) => {
    if (p.tripId !== tripId) return [p];
    placesChanged = true;
    const next = used.get(p.id);
    return next === undefined ? [] : [{ ...p, tripId: next, updatedAt: nowIso }];
  });
  const places = placesChanged ? nextPlaces : state.places;

  if (
    events === state.events && notes === state.notes && listItems === state.listItems && reminders === state.reminders &&
    attachments === state.attachments && links === state.links && places === state.places
  ) return { state, changed: false, reminderIds: [], attachmentPaths: [] };

  // 残る行は、論理削除済みでも同じパスを指していれば消さない
  const keptPaths = new Set(attachments.map((a) => a.relPath));
  const attachmentPaths = [...new Set(removedPaths(state.attachments.filter((a) => !other(a))))].filter((p) => !keptPaths.has(p));
  const reminderIds = state.reminders.filter((r) => !other(r)).map((r) => r.id);

  return {
    state: { ...state, places, links, events, notes, listItems, reminders, attachments },
    changed: true, reminderIds, attachmentPaths,
  };
}
