/**
 * Pro+ の権限の表（純粋関数）。設計書 §6（§6-1 の土台・§6-2 の表・§6-3 の入口の検査）・INV-14・INV-24。
 *
 * 画面は直接 `access === …` を書かず、ここの関数を引く。**書き込みを止めるのは store の入口**（`canApplyProPlusOp`・W-13 が `apply` で呼ぶ）で、
 * 画面の条件は表示を決めるだけ。
 *
 * - `resolveProPlusAccess`：プラン（Pro+ の権利）× データの有無 × 読み込みの状態 → アクセス。**読み込みが `blocked` の時は「データあり」とみなす**
 *   （中身が読めないだけでデータはある。そうしないと失効した利用者が 'upsell' になり、PX-06 の削除に届かない：§6-3 の 4）
 * - `proPlusCapability`：アクセス × データの種類 → 見る／作る・編集／通知／ウィジェット・Watch へ中身を出す
 * - `canApplyProPlusOp`：store の `apply` が通る組（`full` × `ok`・`empty`）
 * - `canDrainWatchOps`：Watch・ウィジェットの操作を取り込み、`ops/` のファイルを消してよい組（`full` × `ok` だけ。`empty` は通さない）
 * - `canDeleteAllProPlusData`：PX-06（`apply` を通らない別の操作）が通る組
 *
 * 公開フラグ off（`hidden`）の間は Pro+ の行はすべて入口なし。無料版・Pro でデータが無い（`upsell`）は入口に購入の案内だけ。
 * 失効（`read_only`）は閲覧のみ・通知しない・ウィジェット/Watch に中身を出さない・データの削除はできる。
 */
import { getProPlusAccess, type ProPlusAccess } from './proplus-access-core';
import type { ProPlusLoadStatus } from './proplus-v2-core';

/**
 * 版 2 のデータの種類（§6-2 の行）。`place` は場所と記録との紐付け、`widget` はウィジェット B・C の中身、`watch` は Watch の中身と操作。
 * `search` は横断検索、`deleteAll` は PX-06、`assistant` は AI への相談（G7・PP-09）。
 */
export const PROPLUS_DATA_KINDS = [
  'place', 'event', 'note', 'packing', 'shopping', 'reminder', 'attachment', 'search', 'widget', 'watch', 'deleteAll', 'assistant',
] as const;
export type ProPlusDataKind = (typeof PROPLUS_DATA_KINDS)[number];

export type ProPlusCapability = {
  /** 入口：'none'（出さない）・'upsell'（購入の案内だけ）・'open'（開ける） */
  entry: 'none' | 'upsell' | 'open';
  /** 見る（開く・検索する） */
  view: boolean;
  /** 作る・編集・チェック・足す・消す（個々の項目の変更。端末のカレンダーへの追加・「記録として保存」の導線・前の旅行から写す を含む） */
  edit: boolean;
  /** 通知する（リマインダーだけ） */
  notify: boolean;
  /** ウィジェット・Watch へ中身を出す／Watch の操作を受ける（`widget`・`watch` だけ） */
  deliver: boolean;
  /** Pro+ のデータを全部削除できる（`deleteAll` だけ。読み込みの状態の条件は `canDeleteAllProPlusData`） */
  delete: boolean;
};

const NONE: ProPlusCapability = { entry: 'none', view: false, edit: false, notify: false, deliver: false, delete: false };
const UPSELL: ProPlusCapability = { ...NONE, entry: 'upsell' };

/** §6-2 の表。`access` × `dataKind` */
export function proPlusCapability(access: ProPlusAccess, kind: ProPlusDataKind): ProPlusCapability {
  if (access === 'hidden') return NONE;
  // AI への相談（pp09 §3-7）：Pro+ だけ。無料版・Pro には購入の案内も出さず、閲覧のみにも出さない
  if (kind === 'assistant') return access === 'full' ? { ...NONE, entry: 'open', view: true } : NONE;
  if (access === 'upsell') return UPSELL;
  const full = access === 'full';
  const open: ProPlusCapability = { ...NONE, entry: 'open' };
  switch (kind) {
    case 'place':
    case 'event':
    case 'note':
    case 'packing':
    case 'shopping':
    case 'attachment':
      return { ...open, view: true, edit: full };
    case 'reminder':
      return { ...open, view: true, edit: full, notify: full };
    case 'search':
      return { ...open, view: true }; // 見るだけの機能。失効の後も検索できる
    case 'widget':
    case 'watch':
      return { ...open, view: full, deliver: full }; // 失効後は中身を出さない（locked・INV-19）
    case 'deleteAll':
      return { ...open, view: true, delete: true }; // 失効の後も自分のデータを消せる
  }
}

/**
 * アクセスを決める（`getProPlusAccess` の呼び手）。読み込みが `blocked` の時は「データあり」とみなす。
 * 読み込み中（`loading`）は、渡された `hasData`（読み込み前は false）で決めるが、画面は読み込みの表示を出し、アクセスで入口を決めない。
 */
export function resolveProPlusAccess(input: {
  flagEnabled: boolean;
  hasProPlus: boolean;
  /** `hasAnyProPlusData(state)` の値 */
  hasData: boolean;
  loadStatus: ProPlusLoadStatus;
}): ProPlusAccess {
  return getProPlusAccess({
    flagEnabled: input.flagEnabled,
    hasProPlus: input.hasProPlus,
    hasExistingData: input.hasData || input.loadStatus.status === 'blocked',
  });
}

/** store の入口（`apply`）：データの書き込みが通る組。`full` かつ読み込みが `ok`・`empty` の時だけ（INV-24・§5-3 の表） */
export function canApplyProPlusOp(access: ProPlusAccess, loadStatus: ProPlusLoadStatus): boolean {
  return access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty');
}

/**
 * Watch・ウィジェットの操作（`applyWatchOps`）を取り込んでよい組：`full` かつ読み込みが **`ok` の時だけ**。
 * `empty` では取り込まない（データが無いので当てる対象が無い。**取り込まない＝App Group の `ops/` のファイルを消さない**。
 * 反映して保存できた後でだけファイルを消す：§5-5）。`canApplyProPlusOp`（`empty` も通る）とは別の判定。
 */
export function canDrainWatchOps(access: ProPlusAccess, loadStatus: ProPlusLoadStatus): boolean {
  return access === 'full' && loadStatus.status === 'ok';
}

/**
 * PX-06（Pro+ のデータを全部削除）が通る組（§6-3 の 5）。アクセスが `full`・`read_only` で、読み込みが `ok`・`empty`、
 * または `blocked` の理由が `invalid`・`read_error` の時。`newer_version`（新しい版のデータを古い版で消さない）と読み込み中はできない。
 */
export function canDeleteAllProPlusData(access: ProPlusAccess, loadStatus: ProPlusLoadStatus): boolean {
  if (access !== 'full' && access !== 'read_only') return false;
  switch (loadStatus.status) {
    case 'ok':
    case 'empty':
      return true;
    case 'blocked':
      return loadStatus.reason === 'invalid' || loadStatus.reason === 'read_error';
    case 'loading':
      return false;
  }
}
