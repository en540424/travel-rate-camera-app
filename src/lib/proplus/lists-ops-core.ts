/**
 * PP-05 持ち物・PP-06 買い物リストの操作を、store の `apply` が受ける形（`(state, ctx) => OpResultV2`）へ包む（W-15。純粋関数・文言は `ctx.t` で作る）。
 *
 * core（`proplus-lists-core.ts`）は文言を作らず `V2Result`（`issues`）を返し、store の `apply` は `OpResultV2`（`errors: string[]`）を受ける。
 * `proPlusOps` にはリストの操作が無いので、画面の側のここで包む（store・engine・core は変えない）。メモの `notes-ops-core.ts` と同じ形。
 * **削除は `removedAttachmentPaths` を必ず渡す**（`apply` が保存できた後で添付のファイルを消す：INV-17）。
 *
 * 失敗の文：core の issue の `code`（`list.*`・`sort.targetNotFound`・`place.notFound`）を辞書のキーへ対応づける（`LIST_ISSUE_KEYS`）。
 * 知らない code は一般の失敗の文（`proplus.error.saveFailed`）にする（辞書のキーを引けないまま画面に出さない）。
 *
 * **INV-16**：リストの操作は記録（`conversion_history`）を作らない・読まない。このファイルは DB・記録の保存を import しない。
 */
import type { MessageKey, Params } from '@/i18n';

import { draftToFields, type ListDraft, type ListMovePlan } from './lists-screen-core';
import type { OpResultV2 } from './proplus-engine-core';
import {
  addListItem, copyPackingFromTrip, deleteListItem, moveListItem, setListItemChecked, updateListItem, type ListItemInput,
} from './proplus-lists-core';
import type { OpContext } from './proplus-store-core';
import type { ListItem, ListKind, ProPlusIssue, ProPlusIssueCode, ProPlusStateV2, V2Result } from './proplus-v2-core';
import type { Place } from './places-core';

/** core の issue code → 辞書のキー（リストの操作が返しうる code の全部） */
export const LIST_ISSUE_KEYS = {
  'list.itemNotFound': 'proplus.lists.error.itemNotFound',
  'list.kindInvalid': 'proplus.error.saveFailed',
  'list.tripRequired': 'proplus.lists.error.tripInvalid',
  'list.tripInvalid': 'proplus.lists.error.tripInvalid',
  'list.titleRequired': 'proplus.lists.error.titleRequired',
  'list.titleTooLong': 'proplus.lists.error.titleTooLong',
  'list.memoTooLong': 'proplus.lists.error.memoTooLong',
  'list.categoryInvalid': 'proplus.lists.error.categoryInvalid',
  'list.categoryTooLong': 'proplus.lists.error.categoryTooLong',
  'list.phaseInvalid': 'proplus.error.saveFailed',
  'list.quantityInvalid': 'proplus.lists.error.quantityInvalid',
  'list.placeNotFound': 'proplus.error.placeNotFound',
  'list.sourceTripInvalid': 'proplus.lists.error.sourceTripInvalid',
  'list.idDuplicate': 'proplus.error.saveFailed',
  'sort.targetNotFound': 'proplus.lists.error.sortTargetNotFound',
  'place.notFound': 'proplus.error.placeNotFound',
} as const satisfies Partial<Record<ProPlusIssueCode, MessageKey>>;

export function listIssueMessage(issue: ProPlusIssue, t: (key: MessageKey, params?: Params) => string): string {
  const key: MessageKey = Object.hasOwn(LIST_ISSUE_KEYS, issue.code)
    ? LIST_ISSUE_KEYS[issue.code as keyof typeof LIST_ISSUE_KEYS]
    : 'proplus.error.saveFailed';
  return t(key, issue.params);
}

function toOp<T>(r: V2Result<T>, ctx: OpContext): OpResultV2<T> {
  return r.ok ? { ok: true, state: r.state, value: r.value } : { ok: false, errors: r.issues.map((i) => listIssueMessage(i, ctx.t)) };
}

/** 更新の入力。**全部の欄を明示する**（型で「渡し忘れ」を止める。core の更新は渡さない欄を今の値のまま検査し直し、場所が消えた項目は題名を直すだけでも失敗する） */
export type ListUpdateInput = Required<Pick<ListItemInput, 'title' | 'memo'>> & Required<Pick<ListItemInput, 'quantity' | 'category' | 'phase' | 'placeId'>>;

export const listOps = {
  add: (input: ListItemInput) => (s: ProPlusStateV2, c: OpContext): OpResultV2<ListItem> => toOp(addListItem(s, input, c), c),
  update: (id: string, input: ListUpdateInput) => (s: ProPlusStateV2, c: OpContext): OpResultV2<ListItem> => toOp(updateListItem(s, id, input, c), c),
  check: (id: string, checked: boolean) => (s: ProPlusStateV2, c: OpContext): OpResultV2<ListItem> => toOp(setListItemChecked(s, id, checked, c), c),
  remove: (id: string) => (s: ProPlusStateV2, c: OpContext): OpResultV2<null> => {
    const r = deleteListItem(s, id, c);
    return r.ok
      ? { ok: true, state: r.state, value: null, removedAttachmentPaths: r.value.removedAttachmentPaths }
      : { ok: false, errors: r.issues.map((i) => listIssueMessage(i, c.t)) };
  },
  move: (id: string, afterId: string | null) => (s: ProPlusStateV2, c: OpContext): OpResultV2<ListItem> => toOp(moveListItem(s, id, afterId, c), c),
  copyPacking: (fromTripId: number, toTripId: number) => (s: ProPlusStateV2, c: OpContext): OpResultV2<ListItem[]> =>
    toOp(copyPackingFromTrip(s, fromTripId, toTripId, c), c),
};

// ─── 画面が使う操作の組み立て（入力の決めをここへ置く。画面は結果の操作を `apply` へ渡すだけ） ─────────────────

/**
 * 保存の操作。`itemId` があれば更新、無ければ `kind`・`tripId` のリストへ追加（日常の買い物は `tripId: null`）。
 * **全部の欄を毎回明示し**、場所は生きている場所を指す時だけその id、それ以外（消えた場所・持ち物）は null にする
 */
export function buildSaveListOp(args: { itemId: string | null; kind: ListKind; tripId: number | null; draft: ListDraft; places: readonly Place[] }) {
  const fields = draftToFields(args.kind, args.draft, args.places);
  return args.itemId === null
    ? listOps.add({ listKind: args.kind, tripId: args.tripId, ...fields })
    : listOps.update(args.itemId, fields);
}

/** チェックの切り替え（今の状態の反対へ。`checkChangedAt` は core が今の時刻にする：§5-5） */
export function buildCheckOp(item: Pick<ListItem, 'id' | 'checked'>) {
  return listOps.check(item.id, !item.checked);
}

/** 並べ替え（`buildListsView` が作った計画をそのまま渡す） */
export function buildMoveListOp(plan: ListMovePlan) {
  return listOps.move(plan.id, plan.afterId);
}

/** 削除（添付のファイルの削除つき：INV-17。`apply` が保存できた後で消す） */
export function buildRemoveListOp(itemId: string) {
  return listOps.remove(itemId);
}

/** 前の旅行の持ち物を、今の旅行へ写す（元は変えない・チェックは外れる・場所は写さない：設計書 §5-2） */
export function buildCopyPackingOp(args: { fromTripId: number; toTripId: number }) {
  return listOps.copyPacking(args.fromTripId, args.toTripId);
}
