/**
 * PP-01 場所の保存・削除・紐付けの操作を、store の `apply` が受ける形（`(state, ctx) => OpResultV2`）へ組む（純粋関数。画面は `flow.run(buildXxxOp(...))` へ渡すだけ）。
 *
 * 中身は今までの画面が `apply` へ渡していた式のまま（`proPlusOps.addPlace` / `updatePlace` / `setRecordPlace` / `deletePlace`）。入力の組み立ては `placeFormInput`
 * （今までの画面の式）。**追加と記録の紐付けは1回の保存で**（片方だけ残らないように）。**削除は `removedAttachmentPaths` を `proPlusOps.deletePlace` がそのまま返す**
 * （`apply` が保存できた後で、場所に付いた添付のファイルを消す：INV-17）。
 */
import { mapLinkEntry, placeFormInput, type PlaceDraft } from './places-screen-core';
import { proPlusOps } from './proplus-engine-core';
import type { OpContext } from './proplus-store-core';
import type { ProPlusStateV2 } from './proplus-v2-core';

/**
 * 保存の操作。`placeId` があれば更新（旅行は元のまま：`updatePlace` が今の場所の旅行を使う）、無ければ `tripId` の旅行（無ければ旅行なし）へ追加。
 * 追加で `linkHistoryId` があれば、追加した場所へその記録を紐付ける（同じ保存の中で。紐付けに失敗したら追加も無かったことにする）
 */
export function buildSavePlaceOp(args: { placeId: string | null; tripId: number | null; draft: PlaceDraft; linkHistoryId: number | null }) {
  const input = placeFormInput(args.draft, args.tripId);
  const { placeId, linkHistoryId } = args;
  const { issue } = mapLinkEntry(args.draft);
  const run = (s: ProPlusStateV2, c: OpContext) => {
    if (placeId !== null) return proPlusOps.updatePlace(s, placeId, input, c);
    const added = proPlusOps.addPlace(s, input, c);
    if (!added.ok || linkHistoryId === null) return added;
    const link = proPlusOps.setRecordPlace(added.state, linkHistoryId, added.value.id, c);
    return link.ok ? { ok: true as const, state: link.state, value: added.value } : link;
  };
  if (issue === null) return run;
  // 地図のリンクの欄が 1 つに決まらない時は、保存の理由を欄の案内と同じ文にする（2 つ貼ったのに「見分けられません」と言わない）
  return (s: ProPlusStateV2, c: OpContext) => {
    const r = run(s, c);
    if (r.ok) return r;
    const generic = c.t('proplus.place.error.mapUrlInvalid');
    return { ...r, errors: r.errors.map((e) => (e === generic ? c.t(issue) : e)) };
  };
}

/** 削除の操作（この場所への記録の紐付け・予定の場所・持ち物の場所を外し、添付を論理削除する。`removedAttachmentPaths` を返す） */
export function buildRemovePlaceOp(placeId: string) {
  return (s: ProPlusStateV2, c: OpContext) => proPlusOps.deletePlace(s, placeId, c);
}

/**
 * 記録のチップを押した時の操作：紐付いていれば外し、無ければ紐付ける（`linkedIds`＝押した時点でこの場所に紐付いている記録の id）。
 * 場所が消えていれば失敗する（`setRecordPlace` が確かめる）
 */
export function buildToggleLinkOp(args: { placeId: string; historyId: number; linkedIds: ReadonlySet<number> }) {
  const { placeId, historyId, linkedIds } = args;
  return (s: ProPlusStateV2, c: OpContext) => proPlusOps.setRecordPlace(s, historyId, linkedIds.has(historyId) ? null : placeId, c);
}
