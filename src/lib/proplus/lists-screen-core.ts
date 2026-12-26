/**
 * PP-05 持ち物・PP-06 買い物リストの画面の純粋関数（W-15。React・expo・辞書の値に依らない。`node --test` で検証）。
 * 設計書 §5-2（`ListItem`）・§5-7（上限）・§6-2/§6-3（権限）・INV-14・INV-16・INV-24・D-18。
 *
 * メモの画面（`notes-screen-core.ts`）と同じ分け方：画面（`app/proplus/lists*.tsx`）は薄く保ち、状態の決め・並び・行ごとの操作の出し分け・
 * 入力の検査・部品の出し分け・「記録として保存」の導線の値は、すべてここへ置く。画面は `access === …` を書かない・`apply` の結果（`.ok`）を読まない
 * （`screen-flow-core.ts` の `runApplyFlow` を通す）。**書き込みを止めるのは store の入口**（`apply`・INV-24）で、ここの `editable` は表示を決めるだけ。
 *
 * 画面の状態（`resolveListsScreen`・上から順に最初に当たったもの）：
 * 1. `hidden` → 2. `loading`（アクセスより先）→ 3. `blocked`（`deleteIncomplete` も同じ扱い）→ 4. `upsell`
 * 5. 経路の引数 `tripId` で旅行を開いた時（H-X25 5-B B3a。`opened-trip-core.ts`）：旅行の行を読んでいる間は `loading`、形が違う・消えた旅行は `tripNotFound`
 *    （`noTrip` の案内とは別。使用中の旅行へ落とさない）。**旅行ごとのリストの時だけ**（買い物の「日常」は旅行に属さないので、経路の旅行が何でも `ready`）
 * 5b. `noTrip`：その旅行のリストなのに旅行が無い（持ち物・買い物の「この旅行」）。**買い物の「日常」は旅行を要らない**ので `ready`
 * 6. `ready`：操作は `editable`（権限の表 §6-2 の `packing`／`shopping` の行と、store の入口の組の両方）の時だけ。
 *    保存の結果が分からない間（`saveUnknown`）は操作を出さず、理由の案内（`notice`）を出す（メモと同じ）
 *
 * **INV-16**：このファイルは記録（`conversion_history`）・DB・記録の保存を import しない。「記録として保存」は、保存の画面を開くための値
 * （`buildRecordSaveHandoff`）を作るだけで、記録を作らない（金額・レート・保存は保存の画面の今の規則どおり利用者が行う：D-18）。
 */
import { PACKING_CATEGORIES, PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { MessageKey } from '@/i18n';
import { sanitizeHandoffName } from '@/utils/record-name-handoff-core';

import { attachmentRowPart } from './attachment-owner-core';
import { NO_TRIP_MESSAGE_KEY } from './no-trip-guide-core';
import { OPENED_TRIP_NO_BANNER, ROUTE_TRIP_NONE, routeTripParams, type OpenedTripBanner, type OpenedTripGate, type RouteTripId } from './opened-trip-core';
import type { ProPlusAccess } from './proplus-access-core';
import type { Place } from './places-core';
import { listItemsOf } from './proplus-lists-core';
import { canApplyProPlusOp, proPlusCapability } from './proplus-permissions-core';
import {
  exceedsMaxChars, isLive, trimmed,
  type Attachment, type ListItem, type ListKind, type PackingPhase, type ProPlusBlockedReason, type ProPlusIssue,
  type ProPlusLoadStatus, type ProPlusStateV2,
} from './proplus-v2-core';

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

/** 「どのリストか」：持ち物は旅行ごと。買い物は旅行ごと（`trip`）か、旅行に属さない日常（`daily`）。持ち物の `scope` は常に `trip` */
export type ListScope = 'trip' | 'daily';

export const LIST_KINDS: readonly ListKind[] = ['packing', 'shopping'];
export const LIST_SCOPES: readonly ListScope[] = ['trip', 'daily'];

/** 経路の文字列（`?kind=`）を種類にする。知らない値は null（画面は「見つかりません」にする） */
export function parseListKind(v: unknown): ListKind | null {
  return v === 'packing' || v === 'shopping' ? v : null;
}

/** 経路の文字列（`?scope=`）を範囲にする。無ければ・知らない値なら `trip` */
export function parseListScope(v: unknown): ListScope {
  return v === 'daily' ? 'daily' : 'trip';
}

/** 持ち物は常に旅行ごと（`daily` は買い物だけ） */
export function effectiveScope(kind: ListKind, scope: ListScope): ListScope {
  return kind === 'packing' ? 'trip' : scope;
}

/**
 * このリストの旅行の id。`{ tripId: null }` ＝日常の買い物リスト。`null` ＝旅行が要るのに旅行が無い。
 * 持ち物の `tripId` は必須（設計書 §5-2）なので、旅行が無ければ作れない。`tripId` は、一覧の画面では経路の旅行が先・無ければ使用中の旅行（`screenTripId`）、
 * 追加の画面では開いた時に固定した旅行（`pinOpenedTripId`）。日常の買い物は、どの旅行が来ても旅行を持たない（`{ tripId: null }`）
 */
export function resolveListTrip(kind: ListKind, scope: ListScope, tripId: number | null): { tripId: number | null } | null {
  if (effectiveScope(kind, scope) === 'daily') return { tripId: null };
  return tripId === null ? null : { tripId };
}

/** 利用者に出す操作の一式。`editable` の時だけ持ち物は copy・買い物は handoff を含む（それぞれの種類にだけ意味がある）、そうでなければ全部 false（見るだけ） */
export type ListActions = {
  add: boolean; edit: boolean; delete: boolean; check: boolean; move: boolean;
  /** 前の旅行の持ち物を写す（持ち物だけ） */
  copy: boolean;
  /** 買った項目の「記録として保存」の導線（買い物だけ） */
  handoff: boolean;
};

export const LIST_ACTIONS_NONE: ListActions = { add: false, edit: false, delete: false, check: false, move: false, copy: false, handoff: false };

export function listActionsFor(kind: ListKind, editable: boolean): ListActions {
  if (!editable) return LIST_ACTIONS_NONE;
  return { add: true, edit: true, delete: true, check: true, move: true, copy: kind === 'packing', handoff: kind === 'shopping' };
}

export type ListsScreenInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  /** store の `deleteIncomplete`（PX-06 の途中。データを使わず・書かない） */
  deleteIncomplete: boolean;
  /** store の `saveUnknown`（直前の保存の結果が分からない。次の `load` が成功するまで書き込みを止めている） */
  saveUnknown: boolean;
  list: ListKind;
  scope: ListScope;
  /**
   * この一覧の旅行（無ければ null）。経路の引数 `tripId` で開いた時は、その旅行（`screenTripId`。形が違えば null）・引数が無ければ使用中の旅行
   * （B3a で `activeTripId` から改名：使用中の旅行とは限らない）。日常の買い物は旅行に属さないので使わない
   */
  tripId: number | null;
  /**
   * 経路で開いた旅行の行を読み終えたか（H-X25 5-B。`openedTripView().gate`）。省略＝`ready`（経路で旅行を開いていない。今まで通り）。
   * **旅行ごとのリストの時だけ**見る（日常の買い物は旅行に属さないので、経路の旅行が読み込み中・見つからなくても開ける）
   */
  openedGate?: OpenedTripGate;
  /**
   * 開いた旅行の案内の種類（`openedTripView().banner`。H-X25 5-B）。省略＝`none`（経路で旅行を開いていない・使用中と同じ旅行）。**操作の出し分けだけ**に使う（案内の文は画面が `listsOpenedBanner` で出す）：
   * 終了した旅行では「前の旅行から写す」を出さない（D6）・使用中と違う旅行では「記録として保存」を出さない（`openedListActions`）
   */
  openedBanner?: OpenedTripBanner;
};

/** 書き込みを止めている理由の案内（見るだけの案内〈AccessNotice〉とは別。メモと同じ文を使う） */
export type ListsWriteNotice = 'saveUnknown';
export const LISTS_WRITE_NOTICE_KEYS: Record<ListsWriteNotice, MessageKey> = { saveUnknown: 'proplus.notes.saveUnknown' };

export type ListsScreenState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'blocked'; reason: ProPlusBlockedReason }
  | { kind: 'upsell' }
  /** 旅行ごとのリストで、経路で開いた旅行が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip`（旅行が無い）とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** `editable`：権限の上で書ける人か（案内の文は変えない：`noTripMessageKey`。判定の順・値は今まで通り） */
  | { kind: 'noTrip'; editable: boolean; list: ListKind }
  /** `tripId`：このリストの旅行（日常の買い物は null） */
  | { kind: 'ready'; list: ListKind; scope: ListScope; tripId: number | null; editable: boolean; actions: ListActions; notice: ListsWriteNotice | null };

/** 書き込める組か：権限の表（§6-2 の `packing`／`shopping` の行）と store の入口の組（`canApplyProPlusOp`）の両方を満たし、PX-06 の途中でなく、保存の結果が分からない状態でもない時だけ */
export function canEditLists(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, deleteIncomplete: boolean, saveUnknown: boolean, list: ListKind): boolean {
  return !deleteIncomplete && !saveUnknown && proPlusCapability(access, list).edit && canApplyProPlusOp(access, loadStatus);
}

type GateInput = Pick<ListsScreenInput, 'access' | 'loadStatus' | 'deleteIncomplete'>;
type GateState = { kind: 'hidden' } | { kind: 'loading' } | { kind: 'blocked'; reason: ProPlusBlockedReason } | { kind: 'upsell' };

/** どの画面も最初に通る4つの状態（hidden → loading → blocked → upsell。**loading はアクセスより先**） */
export function resolveListsGate(i: GateInput): GateState | null {
  if (i.access === 'hidden') return { kind: 'hidden' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (i.access === 'upsell') return { kind: 'upsell' };
  return null;
}

export function resolveListsScreen(i: ListsScreenInput): ListsScreenState {
  const gate = resolveListsGate(i);
  if (gate) return gate;
  const scope = effectiveScope(i.list, i.scope);
  // 経路で開いた旅行の行を読んでいる間・見つからない旅行は、旅行が無い案内（noTrip）より先（形が違う引数は旅行なし〈null〉で来る）。日常の買い物は旅行に属さないので見ない
  if (scope !== 'daily') {
    if (i.openedGate === 'loading') return { kind: 'loading' };
    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  }
  const target = resolveListTrip(i.list, scope, i.tripId);
  if (target === null) return { kind: 'noTrip', editable: canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, i.list), list: i.list };
  const editable = canEditLists(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown, i.list);
  const actions = openedListActions(listActionsFor(i.list, editable), scope, i.openedBanner ?? OPENED_TRIP_NO_BANNER);
  return { kind: 'ready', list: i.list, scope, tripId: target.tripId, editable, actions, notice: i.saveUnknown ? 'saveUnknown' : null };
}

/**
 * 経路で開いた旅行に合わせた操作の出し分け（H-X25 5-B B3a）。**旅行ごとのリスト**で、開いた旅行が使用中と違う時（案内が `ended`・`other`）：
 * - **終了した旅行（`ended`）：「前の旅行から写す」を出さない**（D6。終了した旅行へ前の旅行の持ち物を写しても使われない）
 * - **使用中と違う旅行（`ended`・`other`）：「記録として保存」を出さない**。保存の画面（カメラのタブ）は**使用中の旅行**へ記録を書くので、別の旅行の買い物リストから出すと、
 *   開いている旅行とは別の旅行へ記録が入る道になる（終了した旅行へ記録を足す道は、別の単位〈B6〉で作る）
 * 日常の買い物（旅行に属さない）は、開いた旅行に依らず今まで通り。案内が `none`（経路が無い・使用中と同じ旅行）なら何も変えない
 */
export function openedListActions(actions: ListActions, scope: ListScope, banner: OpenedTripBanner): ListActions {
  if (scope === 'daily') return actions;
  return {
    ...actions,
    copy: actions.copy && banner.kind !== 'ended',
    handoff: actions.handoff && banner.kind !== 'ended' && banner.kind !== 'other',
  };
}

/**
 * 一覧の上に出す案内の元。**日常の買い物には出さない**（旅行に属さないリストに「旅行『…』を開いています」を出すと、その旅行のリストに見える）。
 * `scope` は状態の `ready.scope`（持ち物は常に `trip`）
 */
export function listsOpenedBanner(scope: ListScope, banner: OpenedTripBanner): OpenedTripBanner {
  return scope === 'daily' ? OPENED_TRIP_NO_BANNER : banner;
}

/**
 * 使用中の旅行が無い時の案内の文（H-X28 3-A：「進行中（使用中）の旅行がありません。」）。書ける人にも見るだけの人にも同じ文（旅行を選んだ後に何ができるかは言わない）なので、
 * `editable` は文を変えない（以前は「書けます」「表示されます」を言い分けていた。署名と呼び出しは残す）。文のキーは `no-trip-guide-core.ts` と同じ
 */
export function noTripMessageKey(_editable: boolean): MessageKey {
  return NO_TRIP_MESSAGE_KEY;
}

// ─── 項目の編集の画面の状態 ──────────────────────────────────────────────────────────

export type ListEditInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  deleteIncomplete: boolean;
  saveUnknown: boolean;
  /** 追加の時：経路の `kind`（不正なら null）と `scope`。編集の時は項目自身から決めるので使わない */
  list: ListKind | null;
  scope: ListScope;
  /** 追加の旅行（開いた時に固定した旅行：経路の旅行が先・無ければ使用中の旅行。`pinOpenedTripId`）。日常の買い物は使わない */
  tripId: number | null;
  /**
   * 経路で開いた追加先の旅行の行を読み終えたか（H-X25 5-B。`openedTripView().gate`）。**旅行ごとのリストの追加の時だけ**見る
   * （編集は項目自身の旅行・日常の買い物は旅行に属さない＝経路の旅行が見つからなくても開ける）。省略＝`ready`（経路で旅行を開いていない。今まで通り）
   */
  openedGate?: OpenedTripGate;
  /** 編集の項目 id（追加なら null） */
  itemId: string | null;
  items: readonly ListItem[];
  /** この項目の削除を保存している最中（メモの中① と同じ：保存の途中で項目は一度「無い」状態になる） */
  deleting: boolean;
  /** 追加の画面で、もう何か入力した（途中で契約が切れても、フォームを畳まない） */
  keepDraft?: boolean;
};

export type ListEditState =
  | GateState
  | { kind: 'noTrip' }
  /** 追加の旅行（経路の引数 `tripId` で開いた旅行）が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip` とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** 項目が無い（削除された・別の端末で消えた・形の壊れた id・知らない種類）。空の追加フォームにしない */
  | { kind: 'notFound' }
  /** 見るだけの人が追加の画面を直接開いた。**旅行の有無より先に判定する**。フォームを出さず、閲覧のみの案内だけ */
  | { kind: 'denied' }
  /** 書ける人が追加の画面を開いたが、保存の結果が分からない間（`saveUnknown`）は書き込みが止まっている。入力欄の無い空のフォームを出さず、理由の案内だけ */
  | { kind: 'writeBlocked'; notice: ListsWriteNotice }
  | { kind: 'form'; mode: 'create' | 'edit'; list: ListKind; tripId: number | null; editable: boolean; actions: ListActions; notice: ListsWriteNotice | null };

export function resolveListEdit(i: ListEditInput): ListEditState {
  const gate = resolveListsGate(i);
  // 追加の途中で書けなくなった（契約が切れた・確かめ直し）：入力のあるフォームは、書けない形で残す（予定・場所と同じ。日常の買い物は旅行が無くてよい）
  if (i.itemId === null && i.keepDraft === true && i.list !== null && (gate === null || gate.kind === 'upsell')
    && !canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, i.list)) {
    const kept = resolveListTrip(i.list, i.scope, i.tripId);
    if (kept !== null) return { kind: 'form', mode: 'create', list: i.list, tripId: kept.tripId, editable: false, actions: LIST_ACTIONS_NONE, notice: null };
  }
  if (gate) return gate;
  const notice: ListsWriteNotice | null = i.saveUnknown ? 'saveUnknown' : null;
  if (i.itemId !== null) {
    // 項目を開く時は、項目自身の旅行・種類を使う（別の旅行の項目を id で直接開いても、その項目の旅行に保存する）
    const cur = i.items.find((it) => it.id === i.itemId && (isLive(it) || i.deleting));
    if (!cur) return { kind: 'notFound' };
    const editable = canEditLists(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown, cur.listKind);
    return { kind: 'form', mode: 'edit', list: cur.listKind, tripId: cur.tripId, editable, actions: listActionsFor(cur.listKind, editable), notice };
  }
  if (i.list === null) return { kind: 'notFound' };
  const editable = canEditLists(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown, i.list);
  // 追加：見るだけの人は、旅行の有無・保存の結果が分からない間に依らず denied（書けない人に「書けます」「保存を止めています」と案内しない）。
  // 書ける人が保存の結果が分からない間に開いたら、空のフォームでなく理由の案内だけ
  if (!canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, i.list)) return { kind: 'denied' };
  if (notice !== null) return { kind: 'writeBlocked', notice };
  // 経路で開いた旅行の行を読んでいる間・見つからない旅行は、使用中の旅行が無い案内（noTrip）より先。日常の買い物は旅行に属さないので、旅行の行に依らず開ける
  if (effectiveScope(i.list, i.scope) !== 'daily') {
    if (i.openedGate === 'loading') return { kind: 'loading' };
    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  }
  const target = resolveListTrip(i.list, i.scope, i.tripId);
  if (target === null) return { kind: 'noTrip' };
  return { kind: 'form', mode: 'create', list: i.list, tripId: target.tripId, editable, actions: listActionsFor(i.list, editable), notice: null };
}

/** 「前の旅行から写す」の画面の状態（持ち物だけ。今の旅行へ写す） */
export type ListCopyState =
  | GateState
  | { kind: 'noTrip' }
  | { kind: 'denied' }
  /** 書ける人が開いたが、保存の結果が分からない間は写せない。理由の案内だけ */
  | { kind: 'writeBlocked'; notice: ListsWriteNotice }
  /** 写す先（経路で開いた旅行）が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip` とは別。使用中の旅行へ写さない */
  | { kind: 'tripNotFound' }
  /**
   * 写す先が**終了した旅行**（H-X25 5-B・D6）。写す操作を出さない（直接開いても同じ。終了した旅行へ前の旅行の持ち物を写しても使われない）。
   * `denied`（見るだけの人）と同じく、フォームを出さない状態。画面は「終了した旅行へは写せません」の案内を出す（`AccessNotice` は書ける人には何も出さないので、`denied` では空の画面になる）
   */
  | { kind: 'ended' }
  | { kind: 'form'; tripId: number; editable: boolean; notice: ListsWriteNotice | null };

/** 写す画面の入力。`activeTripId` は写す先の旅行（開いた時に固定した旅行：経路の旅行が先・無ければ使用中の旅行。`pinOpenedTripId`） */
export type ListCopyInput = Pick<ListsScreenInput, 'access' | 'loadStatus' | 'deleteIncomplete' | 'saveUnknown' | 'openedGate' | 'openedBanner'> & { activeTripId: number | null };

/**
 * 写す画面の状態：gate → 見るだけは `denied` → 保存の結果が分からない間は `writeBlocked` → 経路で開いた旅行の行を読んでいる間は `loading`・見つからなければ `tripNotFound`
 * → **終了した旅行（案内が `ended`）は `ended`（D6）** → 旅行が無ければ `noTrip` → フォーム。
 * 経路で旅行を開いていない時（`openedGate`・`openedBanner` を渡さない）は今まで通り
 */
export function resolveListCopy(i: ListCopyInput): ListCopyState {
  const gate = resolveListsGate(i);
  if (gate) return gate;
  if (!canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, 'packing')) return { kind: 'denied' };
  if (i.saveUnknown) return { kind: 'writeBlocked', notice: 'saveUnknown' };
  if (i.openedGate === 'loading') return { kind: 'loading' };
  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  if (i.openedBanner?.kind === 'ended') return { kind: 'ended' };
  if (i.activeTripId === null) return { kind: 'noTrip' };
  return { kind: 'form', tripId: i.activeTripId, editable: true, notice: null };
}

// ─── 一覧（行・操作の出し分け） ────────────────────────────────────────────────────────

/** 行の補足を作る部品：辞書のキー（と補間の値）か、そのまま出す文字 */
export type ListRowPart = { key: MessageKey; params?: Record<string, string | number> } | { text: string };

export type ListRow = {
  item: ListItem;
  /** 補足（「チェック済み・出発前・衣類・数量：2・場所：○○・メモの冒頭」の順。無いものは出さない） */
  parts: ListRowPart[];
};

export const PACKING_CATEGORY_KEYS: Record<(typeof PACKING_CATEGORIES)[number], MessageKey> = {
  clothes: 'proplus.lists.category.clothes',
  documents: 'proplus.lists.category.documents',
  electronics: 'proplus.lists.category.electronics',
  toiletries: 'proplus.lists.category.toiletries',
  medicine: 'proplus.lists.category.medicine',
  other: 'proplus.lists.category.other',
};

export const PACKING_PHASE_KEYS: Record<PackingPhase, MessageKey> = {
  before_departure: 'proplus.lists.phase.before_departure',
  before_return: 'proplus.lists.phase.before_return',
};

function isPackingCategory(c: string): c is (typeof PACKING_CATEGORIES)[number] {
  return (PACKING_CATEGORIES as readonly string[]).includes(c);
}

/** メモの冒頭（最初の空でない行。長ければ切って「…」） */
export const LIST_MEMO_PREVIEW_MAX = 40;

export function memoPreview(memo: string): string {
  const first = memo.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';
  const chars = Array.from(first);
  return chars.length > LIST_MEMO_PREVIEW_MAX ? `${chars.slice(0, LIST_MEMO_PREVIEW_MAX).join('')}…` : first;
}

/** 生きている場所の名前。無い（消えた）場所・空の名前は null */
export function placeNameOf(placeId: string | null, places: readonly Place[]): string | null {
  if (!placeId) return null;
  const p = places.find((x) => x.id === placeId && isLive(x));
  return p && p.name.trim() !== '' ? p.name : null;
}

export function buildListRow(item: ListItem, places: readonly Place[], attachments: readonly Attachment[] = []): ListRow {
  const parts: ListRowPart[] = [];
  if (item.checked) parts.push({ key: 'proplus.lists.row.checked' });
  if (item.phase !== null) parts.push({ key: PACKING_PHASE_KEYS[item.phase] });
  if (item.category !== null) {
    // 持ち物の分類は固定のキー（辞書で引く）。買い物の分類は自由な文字（そのまま出す）
    parts.push(item.listKind === 'packing' && isPackingCategory(item.category) ? { key: PACKING_CATEGORY_KEYS[item.category] } : { text: item.category });
  }
  if (item.quantity !== null) parts.push({ key: 'proplus.lists.row.quantity', params: { quantity: item.quantity } });
  const place = placeNameOf(item.placeId, places);
  if (place !== null) parts.push({ key: 'proplus.lists.row.place', params: { name: place } });
  // 添付の印は一覧からだけ渡す（編集の画面の `openListRow` は渡さない：入口の行と二重に出さない）
  const mark = attachmentRowPart(attachments, { type: 'listItem', id: item.id });
  if (mark) parts.push(mark);
  const memo = memoPreview(item.memo);
  if (memo !== '') parts.push({ text: memo });
  return { item, parts };
}

/** 1つの並べ替え（`moveListItem(id, afterId)` へそのまま渡す。`afterId` が null なら先頭へ） */
export type ListMovePlan = { id: string; afterId: string | null };

/**
 * 並べ替えの計画。`ordered` は同じリストの生きている項目の表示の順（`listItemsOf` の順）。
 * - 下へ：次の項目の直後。最後なら動かせない（null）
 * - 上へ：1つ上の項目の、さらに1つ前の項目の直後（無ければ先頭）。先頭なら動かせない（null）
 */
export function planListMove(ordered: readonly ListItem[], id: string, direction: 'up' | 'down'): ListMovePlan | null {
  const idx = ordered.findIndex((i) => i.id === id);
  if (idx < 0) return null;
  if (direction === 'down') {
    const next = ordered[idx + 1];
    return next ? { id, afterId: next.id } : null;
  }
  if (idx === 0) return null;
  return { id, afterId: idx === 1 ? null : ordered[idx - 2].id };
}

export type ListItemView = {
  row: ListRow;
  /** チェックのボタン。権限が無ければ null。`checked`：今チェック済み（押すと外れる） */
  check: { checked: boolean; label: MessageKey; a11y: MessageKey } | null;
  /** 「上へ」「下へ」。権限が無い・端なら null。あれば計画（`afterId` つき）をそのまま持つ */
  up: ListMovePlan | null;
  down: ListMovePlan | null;
  /** 「記録として保存」で開く保存の画面の値。出さない時は null（買い物の、チェック済みの項目で、書ける時だけ。見るだけの人には導線も出さない） */
  handoff: RecordSaveHandoff | null;
};

export type ListsView = {
  /** このリストの項目全部（表示の順） */
  rows: ListRow[];
  items: ListItemView[];
  progress: { checked: number; total: number };
  /** 項目が1件も無い時の見せ方（書ける時は追加を促す文・見るだけの時は「ありません」だけ）。1件でもあれば null */
  empty: 'invite' | 'plain' | null;
  showAdd: boolean;
  /** 前の旅行から写す（持ち物の、書ける時だけ） */
  showCopy: boolean;
};

/**
 * 一覧の全部の決め：**このリストの項目だけ**（種類・旅行が違う項目・削除済みは出ない）を、並びの順に、行ごとの操作を権限で出し分ける。
 * 並べ替えの計画（`afterId`）はここで作る。権限が無ければ操作は1つも出ない
 */
export function buildListsView(args: {
  state: Pick<ProPlusStateV2, 'listItems' | 'places' | 'attachments'>; list: ListKind; tripId: number | null; actions: ListActions;
}): ListsView {
  const ordered = listItemsOf(args.state, args.list, args.tripId);
  const rows = ordered.map((i) => buildListRow(i, args.state.places, args.state.attachments));
  const items = rows.map((row): ListItemView => ({
    row,
    check: args.actions.check
      ? {
        checked: row.item.checked,
        label: row.item.checked ? 'proplus.lists.action.uncheck' : 'proplus.lists.action.check',
        a11y: row.item.checked ? 'proplus.lists.a11y.uncheck' : 'proplus.lists.a11y.check',
      }
      : null,
    up: args.actions.move ? planListMove(ordered, row.item.id, 'up') : null,
    down: args.actions.move ? planListMove(ordered, row.item.id, 'down') : null,
    handoff: args.actions.handoff && args.list === 'shopping' && row.item.checked ? buildRecordSaveHandoff(row.item) : null,
  }));
  return {
    rows,
    items,
    progress: { checked: ordered.filter((i) => i.checked).length, total: ordered.length },
    empty: ordered.length === 0 ? (args.actions.add ? 'invite' : 'plain') : null,
    showAdd: args.actions.add,
    showCopy: args.actions.copy && args.list === 'packing',
  };
}

/** Pro+ のまとめの画面に出す件数：生きている項目の数（種類ごと・全旅行） */
export function countLiveListItems(state: Pick<ProPlusStateV2, 'listItems'>, list: ListKind): number {
  return state.listItems.filter((i) => isLive(i) && i.listKind === list).length;
}

/** リストの種類・範囲の名前（辞書のキー） */
export const LIST_KIND_LABELS: Record<ListKind, MessageKey> = { packing: 'proplus.lists.packing.title', shopping: 'proplus.lists.shopping.title' };
export const LIST_SCOPE_LABELS: Record<ListScope, MessageKey> = { trip: 'proplus.lists.scope.trip', daily: 'proplus.lists.scope.daily' };

/** 一覧の見出しの文（辞書のキー）。旅行のリストは `{name}`（旅行の名前）つき、日常の買い物は旅行の名前を持たない */
export function listsSubtitleKey(list: ListKind, scope: ListScope): MessageKey {
  if (effectiveScope(list, scope) === 'daily') return 'proplus.lists.subtitle.daily';
  return list === 'packing' ? 'proplus.lists.subtitle.packing' : 'proplus.lists.subtitle.shopping';
}

/** 項目が1件も無い時の本文（辞書のキー）。書ける時（`invite`）は種類ごとの促す文・見るだけの時（`plain`）は「ありません」だけ */
export function listsEmptyBodyKey(list: ListKind, empty: 'invite' | 'plain'): MessageKey {
  if (empty === 'plain') return 'proplus.lists.empty.readOnly';
  return list === 'packing' ? 'proplus.lists.empty.body.packing' : 'proplus.lists.empty.body.shopping';
}

/** 行の補足の部品を文字にする（辞書の文字は `t` で引く。そのまま出す文字はそのまま） */
export function rowPartTexts(parts: readonly ListRowPart[], t: (key: MessageKey, params?: Record<string, string | number>) => string): string[] {
  return parts.map((p) => ('key' in p ? t(p.key, p.params) : p.text));
}

/** その項目の行（編集の画面が、見るだけの時に内容を文字で出すために使う）。無い・削除済みなら null */
export function openListRow(itemId: string | null, items: readonly ListItem[], places: readonly Place[]): ListRow | null {
  if (itemId === null) return null;
  const cur = items.find((i) => i.id === itemId && isLive(i));
  return cur ? buildListRow(cur, places) : null;
}

/** 小さな操作（チェック・上へ・下へ・記録として保存）の押せる範囲を広げる量。見た目は約31ptなので、上下に8ptずつで約47pt（≥44pt） */
export const LIST_ACTION_HIT_SLOP = { top: 8, bottom: 8, left: 6, right: 6 } as const;

// ─── 「記録として保存」の導線（INV-16・D-18：保存の画面を開くだけ。記録を作らない・DB に書かない） ──────────────

/** 保存の画面（カメラのタブ）の経路 */
export const RECORD_SAVE_PATHNAME = '/' as const;

export type RecordSaveHandoff = { pathname: typeof RECORD_SAVE_PATHNAME; params: { memo: string } };

/**
 * 買い物の項目から、保存の画面を開く値を作る。**渡すのは名前（メモ）だけ**：項目の題名を、受け口と同じ整え方（`sanitizeHandoffName`：メモの欄の上限＝UTF-16 で100・改行は空白・方向の制御文字・幅の無い文字だけ・対になっていないサロゲートを除く）にして渡す
 * （金額・数量・レート・場所・チェックの時刻・項目の id は渡さない）。買い物以外・整えた結果に見える文字が無い題名は null（導線を出さない）。
 * この関数は記録も DB も触らない。保存は、保存の画面が今の規則（基準通貨の確かめ・無料版の上限）どおり利用者の操作で行う
 */
export function buildRecordSaveHandoff(item: Pick<ListItem, 'listKind' | 'title'>): RecordSaveHandoff | null {
  if (item.listKind !== 'shopping') return null;
  // 整え方は受け口と同じ1つの関数（`utils/record-name-handoff-core.ts`）：結果に見える文字が無い題名（方向の制御文字だけ・幅の無い文字だけ・NUL だけ）は導線を出さない
  const memo = sanitizeHandoffName(item.title);
  if (memo === null) return null;
  return { pathname: RECORD_SAVE_PATHNAME, params: { memo } };
}

// ─── 入力（下書き）の検査 ─────────────────────────────────────────────────────────────

export type ListDraft = {
  title: string;
  /** 数量の入力欄の文字（空＝指定なし） */
  quantityText: string;
  /** 持ち物は固定のキー・買い物は自由な文字。空＝指定なし */
  category: string;
  /** 持ち物だけ */
  phase: PackingPhase | null;
  /** 買い物だけ（買う場所） */
  placeId: string | null;
  memo: string;
};

export const EMPTY_LIST_DRAFT: ListDraft = { title: '', quantityText: '', category: '', phase: null, placeId: null, memo: '' };

/** 文字数（コードポイント。core の `exceedsMaxChars` と同じ数え方） */
export function charCount(s: string): number {
  return Array.from(s).length;
}

/** 数量の入力欄の文字を数にする。空＝指定なし（null）。全角の数字も受ける。整数以外・負・小数・文字は `ok: false`（範囲は `checkListDraft` が見る） */
export function parseQuantityText(text: string): { ok: true; value: number | null } | { ok: false } {
  const s = trimmed(text).normalize('NFKC');
  if (s === '') return { ok: true, value: null };
  return /^[0-9]+$/.test(s) ? { ok: true, value: Number(s) } : { ok: false };
}

export type ListDraftCheck = {
  issues: ProPlusIssue[];
  /** 保存してよい（core が受け付ける形）。画面の保存ボタンの有効・無効 */
  canSave: boolean;
  titleRemaining: number;
  memoRemaining: number;
  titleOver: boolean;
  memoOver: boolean;
  /** 数量の入力が不正（数でない・範囲外） */
  quantityInvalid: boolean;
  categoryOver: boolean;
};

/**
 * core の `addListItem`・`updateListItem` が返す題名・数量・分類・メモの失敗と同じ判定（場所・時期の存在は含まない：
 * `normalizePlaceId` が先に外し、時期は持ち物の選択肢だけから入る）。持ち物の分類は固定のキー以外を `list.categoryInvalid` にする
 */
export function checkListDraft(kind: ListKind, d: ListDraft): ListDraftCheck {
  const issues: ProPlusIssue[] = [];
  const title = trimmed(d.title);
  const memo = trimmed(d.memo);
  const titleOver = exceedsMaxChars(title, PROPLUS_LIMITS.listItemTitleMax);
  const memoOver = exceedsMaxChars(memo, PROPLUS_LIMITS.listItemMemoMax);
  if (title === '') issues.push({ code: 'list.titleRequired' });
  else if (titleOver) issues.push({ code: 'list.titleTooLong', params: { max: PROPLUS_LIMITS.listItemTitleMax } });
  if (memoOver) issues.push({ code: 'list.memoTooLong', params: { max: PROPLUS_LIMITS.listItemMemoMax } });

  const q = parseQuantityText(d.quantityText);
  const quantityInvalid = !q.ok || (q.value !== null && (q.value < 1 || q.value > PROPLUS_LIMITS.quantityMax));
  if (quantityInvalid) issues.push({ code: 'list.quantityInvalid', params: { max: PROPLUS_LIMITS.quantityMax } });

  const category = trimmed(d.category);
  let categoryOver = false;
  if (category !== '') {
    if (kind === 'packing') {
      if (!isPackingCategory(category)) issues.push({ code: 'list.categoryInvalid' });
    } else if (exceedsMaxChars(category, PROPLUS_LIMITS.shoppingCategoryMax)) {
      categoryOver = true;
      issues.push({ code: 'list.categoryTooLong', params: { max: PROPLUS_LIMITS.shoppingCategoryMax } });
    }
  }
  return {
    issues,
    canSave: issues.length === 0,
    titleRemaining: PROPLUS_LIMITS.listItemTitleMax - charCount(title),
    memoRemaining: PROPLUS_LIMITS.listItemMemoMax - charCount(memo),
    titleOver,
    memoOver,
    quantityInvalid,
    categoryOver,
  };
}

export function sameListDraft(a: ListDraft, b: ListDraft): boolean {
  return a.title === b.title && a.quantityText === b.quantityText && a.category === b.category && a.phase === b.phase
    && a.placeId === b.placeId && a.memo === b.memo;
}

/** 保存ボタンを押せるか：書ける・保存中でない・入力が通る・（編集の時）何か変えた */
export function canSubmitListDraft(args: { editable: boolean; saving: boolean; kind: ListKind; draft: ListDraft; original: ListDraft | null }): boolean {
  if (!args.editable || args.saving || !checkListDraft(args.kind, args.draft).canSave) return false;
  return args.original === null || !sameListDraft(args.draft, args.original);
}

// ─── 編集の部品の出し分け（画面はこの結果を描くだけ） ─────────────────────────────────────

export type ListFormControls = {
  /** 入力欄・チップを触れるか（見るだけ・保存の結果が分からない間は触れない） */
  fieldsEditable: boolean;
  /** 題名・メモを入力欄でなく、選んでコピーできる文字として出す（見るだけ） */
  asText: boolean;
  /** メモのブロックを出すか（文字として出す時、メモが空なら見出しだけを残さない） */
  showMemo: boolean;
  showCounters: boolean;
  /** 数量の入力欄（触れる時だけ。見るだけの時は内容を文字の1行にまとめて出す） */
  showQuantity: boolean;
  /** 持ち物の分類（固定のキーのチップ）・時期。触れる時だけ */
  showPackingFields: boolean;
  /** 買い物の分類（自由な文字）・買う場所。触れる時だけ */
  showShoppingFields: boolean;
  showSave: boolean;
  saveEnabled: boolean;
  saveLabel: MessageKey;
  showDelete: boolean;
  deleteEnabled: boolean;
};

export function listFormControls(a: {
  mode: 'create' | 'edit'; kind: ListKind; editable: boolean; actions: ListActions; busy: boolean; draft: ListDraft; original: ListDraft | null;
}): ListFormControls {
  return {
    fieldsEditable: a.editable,
    // 追加で書けないのは、契約が切れて残した下書きだけ：欄を畳まない（打った中身がそのまま見える）
    asText: a.mode !== 'create' && !a.editable,
    showMemo: a.mode === 'create' || a.editable || a.draft.memo !== '',
    showCounters: a.editable,
    showQuantity: a.mode === 'create' || a.editable,
    showPackingFields: (a.mode === 'create' || a.editable) && a.kind === 'packing',
    showShoppingFields: (a.mode === 'create' || a.editable) && a.kind === 'shopping',
    showSave: a.mode === 'edit' ? a.actions.edit : a.actions.add,
    saveEnabled: canSubmitListDraft({ editable: a.editable, saving: a.busy, kind: a.kind, draft: a.draft, original: a.original }),
    saveLabel: a.mode === 'edit' ? 'common.save' : 'proplus.ui.add',
    showDelete: a.mode === 'edit' && a.actions.delete,
    deleteEnabled: !a.busy,
  };
}

/** 下書きを変える（入力・チップは全部これを通る）。**触れない時は変えない** */
export function applyListDraftPatch(draft: ListDraft, patch: Partial<ListDraft>, fieldsEditable: boolean): ListDraft {
  return fieldsEditable ? { ...draft, ...patch } : draft;
}

/** 生きている場所だけ（名前の順）。買う場所の選択肢 */
export type PlaceChoice = { id: string; name: string };

export function placeChoices(places: readonly Place[]): PlaceChoice[] {
  return places
    .filter((p) => isLive(p) && p.name.trim() !== '')
    .map((p) => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * 保存する `placeId`。**生きている場所を指す時だけその id、それ以外（消えた場所・持ち物）は null**。
 * core の `updateListItem` は、`placeId` を渡さないと今の値を検査し直すので、場所が消えて古い値が残る項目は題名を直すだけでも
 * `list.placeNotFound` で失敗する。画面は更新のたびに `placeId` を明示し、この関数で外す
 */
export function normalizePlaceId(placeId: string | null, places: readonly Place[], kind: ListKind): string | null {
  if (kind !== 'shopping' || !placeId) return null;
  return places.some((p) => p.id === placeId && isLive(p)) ? placeId : null;
}

/** 選ばれている場所のチップ。**下書きの `placeId` が今の場所の候補に無ければ（編集中に場所が消えた）、「指定しない」を選ばれたものとして出す**。null＝指定しない */
export function selectedPlaceChoice(placeId: string | null, choices: readonly PlaceChoice[]): string | null {
  return placeId !== null && choices.some((c) => c.id === placeId) ? placeId : null;
}

/** 項目から下書きを作る（場所が消えて古い `placeId` が残っていれば、指定なしとして読む） */
export function draftFromItem(item: ListItem, places: readonly Place[]): ListDraft {
  return {
    title: item.title,
    quantityText: item.quantity === null ? '' : String(item.quantity),
    category: item.category ?? '',
    phase: item.phase,
    placeId: normalizePlaceId(item.placeId, places, item.listKind),
    memo: item.memo,
  };
}

/** フォームを開いた時の下書き（編集：その項目。追加なら、または項目が無ければ null） */
export function openListDraft(itemId: string | null, items: readonly ListItem[], places: readonly Place[]): ListDraft | null {
  if (itemId === null) return null;
  const cur = items.find((i) => i.id === itemId && isLive(i));
  return cur ? draftFromItem(cur, places) : null;
}

/**
 * 下書きを core の入力にする（項目の種類で決める）。**全部の欄を毎回明示する**（core の更新は渡さない欄を今の値のまま検査し直すので、
 * 場所が消えて古い値が残る項目は、題名を直すだけでも失敗する）。持ち物は場所を持たず、買い物は時期を持たない
 */
export function draftToFields(kind: ListKind, d: ListDraft, places: readonly Place[]): {
  title: string; quantity: number | null; category: string | null; phase: PackingPhase | null; placeId: string | null; memo: string;
} {
  const q = parseQuantityText(d.quantityText);
  const category = trimmed(d.category);
  return {
    title: d.title,
    quantity: q.ok ? q.value : null,
    category: category === '' ? null : category,
    phase: kind === 'packing' ? d.phase : null,
    placeId: normalizePlaceId(d.placeId, places, kind),
    memo: d.memo,
  };
}

// ─── 別の旅行の項目を開いた時・削除の確認・前の旅行から写す ───────────────────────────────────

/**
 * この項目の旅行が、使用中の旅行と違う時の案内（別の旅行の項目を id で直接開いた時。保存は、その項目自身の旅行に書く）。
 * 日常の買い物（旅行を持たない）・同じ旅行なら null。`trips` に無ければ名前は null（消えた旅行）
 */
export function listOtherTripNotice(args: {
  formTripId: number | null; activeTripId: number | null; trips: readonly { id: number; name: string }[];
}): { name: string | null } | null {
  if (args.formTripId === null || args.activeTripId === args.formTripId) return null;
  const name = args.trips.find((t) => t.id === args.formTripId)?.name ?? null;
  return { name: name !== null && name.trim() !== '' ? name : null };
}

/**
 * 一覧を経ずに（直接のリンクで）開かれた項目の画面が、保存・削除の後に置き換える先（一覧。項目の種類・範囲で開く。消えた項目〈削除の保存の間〉も論理削除で残るので引ける）。
 * H-X25 5-B：経路の旅行（`route`）で開いた時は、その旅行の一覧へ戻る（`tripId` を足す。足さないと、使用中の旅行の一覧へ移り、足した項目が消えたように見える）。
 * 引数が無い・形が違う時は足さない（今まで通り。省くと none）
 */
export function listEditFallback(args: { itemId: string | null; kind: ListKind | null; scope: ListScope; items: readonly ListItem[]; route?: RouteTripId }): {
  pathname: '/proplus/lists'; params: { kind: ListKind; scope: ListScope; tripId?: string };
} {
  const trip = routeTripParams(args.route ?? ROUTE_TRIP_NONE);
  const cur = args.itemId === null ? undefined : args.items.find((it) => it.id === args.itemId);
  if (cur) return { pathname: '/proplus/lists', params: { kind: cur.listKind, scope: cur.tripId === null ? 'daily' : 'trip', ...trip } };
  return { pathname: '/proplus/lists', params: { kind: args.kind ?? 'packing', scope: args.scope, ...trip } };
}

/** この項目に付いている生きている添付の数（持ち主の種類が `listItem` のものだけ）。項目の削除は添付も論理削除するので、確認の文に件数を出す（0 の時は出さない） */
export function liveListAttachmentCount(attachments: readonly Attachment[], itemId: string): number {
  return attachments.filter((a) => isLive(a) && a.owner.type === 'listItem' && a.owner.id === itemId).length;
}

export type CopySource = {
  tripId: number; name: string; count: number;
  /** 写される `count` 件のうち、**すでに今の旅行へ写してある**件数（今の旅行の生きている持ち物の `sourceItemId` が、元の項目を指しているもの）。知らせるだけで、防がない */
  alreadyCopied: number;
};

/**
 * 元の旅行の生きている持ち物のうち、今の旅行にすでに写してある（今の旅行の生きている持ち物の `sourceItemId` が指している）件数。
 * 同じ旅行を2回写すと、同じ項目が重なって増える（設計に「写し済みを除く」の決めが無いので、除かず、確認の文で知らせる）
 * **数え方の注記**：写し済みかは、今の旅行の持ち物の `sourceItemId` が「元の項目の id」を直接指しているかだけで見る（たどらない）。A → B → C と写した後に A → C と写すと、
 * C の持ち物の `sourceItemId` は B の項目を指しているので、A の項目は「写し済み」に数えず 0 件と出る（設計に決めが無い。防がない・知らせるだけの機能なので直さない）
 */
export function alreadyCopiedCount(state: Pick<ProPlusStateV2, 'listItems'>, fromTripId: number, toTripId: number): number {
  const copied = new Set<string>();
  for (const i of listItemsOf(state, 'packing', toTripId)) if (typeof i.sourceItemId === 'string') copied.add(i.sourceItemId);
  return listItemsOf(state, 'packing', fromTripId).filter((i) => copied.has(i.id)).length;
}

/**
 * 持ち物を写せる元の旅行：**今の旅行以外**で、生きている持ち物が1件以上ある旅行（終了した旅行も含む）。新しい旅行（id の大きい方）から並べる。
 * 名前の無い旅行は出さない（選べない）。`count` は写される件数（生きている持ち物）・`alreadyCopied` は、そのうち写し済みの件数
 */
export function copySources(args: {
  state: Pick<ProPlusStateV2, 'listItems'>; toTripId: number; trips: readonly { id: number; name: string }[];
}): CopySource[] {
  const out: CopySource[] = [];
  for (const t of args.trips) {
    if (t.id === args.toTripId || t.name.trim() === '') continue;
    const count = listItemsOf(args.state, 'packing', t.id).length;
    if (count > 0) out.push({ tripId: t.id, name: t.name, count, alreadyCopied: alreadyCopiedCount(args.state, t.id, args.toTripId) });
  }
  return out.sort((a, b) => b.tripId - a.tripId);
}

/** 旅行の名前の読み取りの状態（`useAllTripNames` の `status`） */
export type TripNamesReadStatus = 'idle' | 'loading' | 'ready' | 'failed';

export type CopyView = {
  /** 旅行の一覧を読み終えたか。読めていない間に「写せる旅行がありません」と言わない */
  loaded: boolean;
  /** 旅行の一覧の読み取りに失敗した（「読めなかった」を出す。「読み込み中」のまま止めない） */
  failed: boolean;
  sources: CopySource[];
  /** 読み終えて、写せる旅行が1つも無い */
  empty: boolean;
};

/**
 * 写す画面の見え方。`status` は旅行の名前の読み取りの状態。省けば、1件でも読めたら読み終えたとみなす
 * （今の旅行は必ずあるので、1件も無ければまだ読めていない）
 */
export function buildCopyView(args: {
  state: Pick<ProPlusStateV2, 'listItems'>; toTripId: number; trips: readonly { id: number; name: string }[]; status?: TripNamesReadStatus;
}): CopyView {
  const loaded = args.status === undefined ? args.trips.length > 0 : args.status === 'ready';
  const sources = loaded ? copySources(args) : [];
  return { loaded, failed: args.status === 'failed', sources, empty: loaded && sources.length === 0 };
}

/**
 * 写す先の旅行の名前（文に入れる）：**使用中と違う旅行へ写す時だけ**（開いた旅行の案内が `other`〈または `ended`〉）。使用中の旅行へ写す時は null＝今まで通り「今の旅行へ」。
 * 文の「今の旅行」は使用中の旅行と読めるので、経路で開いた別の旅行へ写す時は、その旅行の名前を入れる（H-X25 5-B B3b の検品の直し）。名前の無い旅行は null（今まで通りの文）
 */
export function copyDestName(banner: OpenedTripBanner): string | null {
  if (banner.kind !== 'other' && banner.kind !== 'ended') return null;
  return banner.name.length > 0 ? banner.name : null;
}

/** 写す画面の説明の文（キーと補間）：写す先が使用中の旅行なら今まで通り（`destName` が null）・別の旅行ならその名前（`to`）を入れる */
export function copyIntroMessage(destName: string | null): { key: MessageKey; params?: Record<string, string> } {
  if (destName === null) return { key: 'proplus.lists.copy.intro' };
  return { key: 'proplus.lists.copy.introTo', params: { to: destName } };
}

/**
 * 写す前の確認の文（キーと補間）。**写し済みがあれば、その件数を出す**（防がない・知らせるだけ：同じ旅行を2回写すと同じ項目が重なって増える）。
 * `destName`（`copyDestName`）が null でなければ、写す先の旅行の名前（`to`）を入れた文（`…To`）にする。null なら今まで通りの文（キー・補間とも変わらない）
 */
export function copyConfirmMessage(source: CopySource, destName: string | null = null): { key: MessageKey; params: Record<string, string | number> } {
  const base = { name: source.name, count: source.count };
  if (destName === null) {
    if (source.alreadyCopied > 0) return { key: 'proplus.lists.copy.confirm.bodyAlready', params: { ...base, already: source.alreadyCopied } };
    return { key: 'proplus.lists.copy.confirm.body', params: base };
  }
  if (source.alreadyCopied > 0) return { key: 'proplus.lists.copy.confirm.bodyAlreadyTo', params: { ...base, already: source.alreadyCopied, to: destName } };
  return { key: 'proplus.lists.copy.confirm.bodyTo', params: { ...base, to: destName } };
}

/** 写す元を選べるか：書ける・保存中でない */
export function canPickCopySource(editable: boolean, busy: boolean): boolean {
  return editable && !busy;
}
