/**
 * PP-05 持ち物・PP-06 買い物リストの操作（純粋関数）。設計書 §5-2 の `ListItem`。削除は論理削除。
 *
 * - **買い物リストは記録（`conversion_history`）ではない**（INV-16）。「買った」（チェック）にしても記録を作らない。
 *   この core は記録・場所・予定の配列に触れず、`db`・記録の保存を import しない
 * - **チェックの欄の時刻**（`checkChangedAt`）を変えるのは `setListItemChecked`（チェックの切り替え）だけ。題名・メモ・並び・分類など
 *   他の欄の変更（`updateListItem`・`moveListItem`）は欄の時刻を変えず `updatedAt` だけ変える（§5-5 の競合の規則の前提）
 * - 文言を作らない（失敗は `ProPlusIssue`）
 */
import { PACKING_CATEGORIES, PROPLUS_LIMITS } from '@/config/proplus-limits';

import { appendSortKey, planMove } from './proplus-sortkey-core';
import {
  detachDeadRefs, exceedsMaxChars, fail, hasRowId, isLive, noNegZero, removedPaths, trimmed,
  type DeleteValue, type ListItem, type ListKind, type PackingPhase, type ProPlusIssue, type ProPlusStateV2, type V2Result,
} from './proplus-v2-core';
import type { Clock } from './proplus-store-core';

export type ListItemInput = {
  listKind: ListKind;
  /** 持ち物は必須。買い物は null で日常のリスト */
  tripId: number | null;
  title: string;
  quantity?: number | null;
  category?: string | null;
  phase?: PackingPhase | null;
  placeId?: string | null;
  memo?: string;
  sourceItemId?: string | null;
};

type Fields = Pick<ListItem, 'title' | 'quantity' | 'category' | 'phase' | 'placeId' | 'memo'>;

function validateFields(s: ProPlusStateV2, kind: ListKind, f: Fields): { issues: ProPlusIssue[]; value: Fields } {
  const issues: ProPlusIssue[] = [];
  const title = trimmed(f.title);
  if (title === '') issues.push({ code: 'list.titleRequired' });
  else if (exceedsMaxChars(title, PROPLUS_LIMITS.listItemTitleMax)) issues.push({ code: 'list.titleTooLong', params: { max: PROPLUS_LIMITS.listItemTitleMax } });
  const memo = trimmed(f.memo);
  if (exceedsMaxChars(memo, PROPLUS_LIMITS.listItemMemoMax)) issues.push({ code: 'list.memoTooLong', params: { max: PROPLUS_LIMITS.listItemMemoMax } });

  let quantity: number | null = null;
  if (f.quantity !== null && f.quantity !== undefined) {
    if (!Number.isInteger(f.quantity) || f.quantity < 1 || f.quantity > PROPLUS_LIMITS.quantityMax) {
      issues.push({ code: 'list.quantityInvalid', params: { max: PROPLUS_LIMITS.quantityMax } });
    } else quantity = f.quantity;
  }

  let category: string | null = null;
  const rawCategory = f.category === null || f.category === undefined ? '' : trimmed(f.category);
  if (rawCategory !== '') {
    if (kind === 'packing') {
      if (!(PACKING_CATEGORIES as readonly string[]).includes(rawCategory)) issues.push({ code: 'list.categoryInvalid' });
      else category = rawCategory;
    } else if (exceedsMaxChars(rawCategory, PROPLUS_LIMITS.shoppingCategoryMax)) {
      issues.push({ code: 'list.categoryTooLong', params: { max: PROPLUS_LIMITS.shoppingCategoryMax } });
    } else category = rawCategory;
  }

  let phase: PackingPhase | null = null;
  if (f.phase !== null && f.phase !== undefined) {
    if (kind === 'packing' && (f.phase === 'before_departure' || f.phase === 'before_return')) phase = f.phase;
    else issues.push({ code: 'list.phaseInvalid' }); // 買い物に phase は無い。持ち物は2値だけ
  }

  const placeId = f.placeId ? f.placeId : null;
  if (placeId !== null && !s.places.some((p) => p.id === placeId && isLive(p))) issues.push({ code: 'list.placeNotFound' });

  return { issues, value: { title, quantity, category, phase, placeId, memo } };
}

export function addListItem(s: ProPlusStateV2, input: ListItemInput, clock: Clock): V2Result<ListItem> {
  if (input.listKind !== 'packing' && input.listKind !== 'shopping') return fail('list.kindInvalid');
  const rawTripId = input.tripId ?? null;
  if (rawTripId === null && input.listKind === 'packing') return fail('list.tripRequired');
  if (rawTripId !== null && (typeof rawTripId !== 'number' || !Number.isFinite(rawTripId))) return fail('list.tripInvalid');
  const tripId = rawTripId === null ? null : noNegZero(rawTripId);
  const v = validateFields(s, input.listKind, {
    title: input.title, quantity: input.quantity ?? null, category: input.category ?? null, phase: input.phase ?? null,
    placeId: input.placeId ?? null, memo: input.memo ?? '',
  });
  if (v.issues.length) return fail(...v.issues);
  const id = clock.newId();
  if (typeof id !== 'string' || hasRowId(s.listItems, id)) return fail('list.idDuplicate');
  const now = clock.now();
  const item: ListItem = {
    id, createdAt: now, updatedAt: now, deletedAt: null,
    listKind: input.listKind, tripId, ...v.value,
    checked: false, checkedAt: null, checkChangedAt: null,
    sortKey: appendSortKey(s.listItems.filter((i) => isLive(i) && i.listKind === input.listKind && i.tripId === tripId)),
    // 再利用の元の id（文字列の時だけ。文字列でない値を入れると、保存した後に読み直せない）
    sourceItemId: typeof input.sourceItemId === 'string' ? input.sourceItemId : null,
  };
  return { ok: true, state: { ...s, listItems: [...s.listItems, item] }, value: item };
}

/**
 * 題名・数量・分類・時期・場所・メモを変える。種類と旅行は付け替えない。
 * **チェックの欄（`checked`・`checkedAt`・`checkChangedAt`）は変えない**（`updatedAt` だけ変わる）
 */
export function updateListItem(
  s: ProPlusStateV2, id: string, input: Partial<Pick<ListItemInput, 'title' | 'quantity' | 'category' | 'phase' | 'placeId' | 'memo'>>, clock: Clock,
): V2Result<ListItem> {
  const cur = s.listItems.find((i) => i.id === id && isLive(i));
  if (!cur) return fail('list.itemNotFound');
  const merged: Fields = {
    title: input.title ?? cur.title,
    quantity: input.quantity === undefined ? cur.quantity : input.quantity,
    category: input.category === undefined ? cur.category : input.category,
    phase: input.phase === undefined ? cur.phase : input.phase,
    placeId: input.placeId === undefined ? cur.placeId : input.placeId,
    memo: input.memo ?? cur.memo,
  };
  const v = validateFields(s, cur.listKind, merged);
  if (v.issues.length) return fail(...v.issues);
  const next: ListItem = { ...cur, ...v.value, updatedAt: clock.now() };
  return { ok: true, state: { ...s, listItems: s.listItems.map((i) => (i === cur ? next : i)) }, value: next };
}

/**
 * iPhone の画面でのチェックの切り替え。**欄の時刻（`checkChangedAt`）も今の時刻にする**（Watch の操作との競合の規則：§5-5）。
 * 記録は作らない（INV-16）。
 */
export function setListItemChecked(s: ProPlusStateV2, id: string, checked: boolean, clock: Clock): V2Result<ListItem> {
  const cur = s.listItems.find((i) => i.id === id && isLive(i));
  if (!cur) return fail('list.itemNotFound');
  const now = clock.now();
  const on = checked === true;
  const next: ListItem = { ...cur, checked: on, checkedAt: on ? now : null, checkChangedAt: now, updatedAt: now };
  return { ok: true, state: { ...s, listItems: s.listItems.map((i) => (i === cur ? next : i)) }, value: next };
}

/** 論理削除。付いていた添付も論理削除する（返す相対パスのファイルは、保存できた後で消す）。リマインダーは残す（対象が消えたので鳴らさない：`isReminderActive`） */
export function deleteListItem(s: ProPlusStateV2, id: string, clock: Clock): V2Result<DeleteValue> {
  const cur = s.listItems.find((i) => i.id === id && isLive(i));
  if (!cur) return fail('list.itemNotFound');
  const now = clock.now();
  const base: ProPlusStateV2 = { ...s, listItems: s.listItems.map((i) => (i === cur ? { ...i, deletedAt: now, updatedAt: now } : i)) };
  const d = detachDeadRefs(base, now);
  return { ok: true, state: d.state, value: { removedAttachmentPaths: removedPaths(d.removedAttachments) } };
}

/** 並べ替え：同じリスト（同じ `tripId`・`listKind`）の `afterId` の直後へ。null なら先頭。**欄の時刻は変えない** */
export function moveListItem(s: ProPlusStateV2, id: string, afterId: string | null, clock: Clock): V2Result<ListItem> {
  const cur = s.listItems.find((i) => i.id === id && isLive(i));
  if (!cur) return fail('list.itemNotFound');
  const sameList = (i: ListItem) => isLive(i) && i.listKind === cur.listKind && i.tripId === cur.tripId;
  const plan = planMove(s.listItems.filter(sameList), id, afterId);
  if (!plan) return fail('sort.targetNotFound');
  const now = clock.now();
  let moved: ListItem = cur;
  const listItems = s.listItems.map((i) => {
    if (i === cur) { moved = { ...i, sortKey: plan.key, updatedAt: now }; return moved; }
    const re = plan.rebalanced.get(i.id);
    return re !== undefined && sameList(i) ? { ...i, sortKey: re, updatedAt: now } : i;
  });
  return { ok: true, state: { ...s, listItems }, value: moved };
}

/**
 * 「前の旅行の持ち物を写す」（PP-05）。選んだ旅行の生きている持ち物を、新しい `id`・`checked: false`・`sourceItemId` に元の id で、
 * 今の旅行へ写す。元は変えない。場所（買い物のもの）は写さない。
 */
export function copyPackingFromTrip(s: ProPlusStateV2, fromTripId: number, toTripId: number, clock: Clock): V2Result<ListItem[]> {
  // 旅行の id は正の有限の整数だけ（`NaN`・`Infinity` を持ち物の `tripId` に入れると、保存した後に読み直せず、次の起動から全データが読めなくなる）
  const validTrip = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;
  if (!validTrip(fromTripId) || !validTrip(toTripId)) return fail('list.tripInvalid');
  if (fromTripId === toTripId) return fail('list.sourceTripInvalid');
  const src = s.listItems
    .filter((i) => isLive(i) && i.listKind === 'packing' && i.tripId === fromTripId)
    .sort((a, b) => a.sortKey - b.sortKey || a.id.localeCompare(b.id));
  const now = clock.now();
  let key = appendSortKey(s.listItems.filter((i) => isLive(i) && i.listKind === 'packing' && i.tripId === toTripId));
  const taken = new Set(s.listItems.map((i) => i.id));
  const copies: ListItem[] = [];
  for (const o of src) {
    const id = clock.newId();
    if (typeof id !== 'string' || taken.has(id)) return fail('list.idDuplicate');
    taken.add(id);
    copies.push({
      id, createdAt: now, updatedAt: now, deletedAt: null,
      listKind: 'packing', tripId: toTripId, title: o.title, quantity: o.quantity, category: o.category, phase: o.phase,
      checked: false, checkedAt: null, checkChangedAt: null, placeId: null, memo: o.memo, sortKey: key++, sourceItemId: o.id,
    });
  }
  return { ok: true, state: { ...s, listItems: [...s.listItems, ...copies] }, value: copies };
}

/** 表示の順：`sortKey`（同じなら id）。削除済みは除く。持ち物は旅行で、買い物は旅行（null で日常のリスト）で絞る */
export function listItemsOf(s: Pick<ProPlusStateV2, 'listItems'>, listKind: ListKind, tripId: number | null): ListItem[] {
  return s.listItems
    .filter((i) => isLive(i) && i.listKind === listKind && i.tripId === tripId)
    .sort((a, b) => a.sortKey - b.sortKey || a.id.localeCompare(b.id));
}
