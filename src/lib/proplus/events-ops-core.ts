/**
 * PP-02 予定の保存・削除の操作を、store の `apply` が受ける形（`(state, ctx) => OpResultV2`）へ組む（純粋関数。画面は `flow.run(buildXxxOp(...))` へ渡すだけ）。
 *
 * 中身は今までの画面が `apply` へ渡していた式のまま（`proPlusOps.addEvent` / `updateEvent` / `deleteEvent`）。入力の組み立ては `eventFormInput`
 * （今までの画面の `buildInput` の式）。**削除は `removedAttachmentPaths` を `proPlusOps.deleteEvent` がそのまま返す**（`apply` が保存できた後で、予定に付いた添付のファイルを消す：INV-17）。
 */
import { eventFormInput, type EventDraft } from './events-screen-core';
import { proPlusOps } from './proplus-engine-core';
import type { OpContext } from './proplus-store-core';
import type { ProPlusStateV2 } from './proplus-v2-core';

/** 旅行の期間（`YYYY-MM-DD`）。`eventTripRange` の結果をそのまま渡す（予定の旅行が使用中の旅行と同じ時だけ） */
type TripRange = { startDate: string | null; endDate: string | null };

/**
 * 保存の操作。`eventId` があれば更新、無ければ `tripId` の旅行へ追加。
 * 更新はその予定自身の旅行を保つ（`updateEvent` が入力の `tripId` を、今の予定の旅行で上書きする）
 */
export function buildSaveEventOp(args: { eventId: string | null; tripId: number; draft: EventDraft; tripRange: TripRange | undefined }) {
  const input = eventFormInput(args.draft, args.tripId);
  const { eventId, tripRange } = args;
  return (s: ProPlusStateV2, c: OpContext) =>
    eventId === null ? proPlusOps.addEvent(s, input, c, tripRange) : proPlusOps.updateEvent(s, eventId, input, c, tripRange);
}

/** 削除の操作（予定に付いた添付の論理削除つき。`removedAttachmentPaths` を返す） */
export function buildRemoveEventOp(eventId: string) {
  return (s: ProPlusStateV2, c: OpContext) => proPlusOps.deleteEvent(s, eventId, c);
}
