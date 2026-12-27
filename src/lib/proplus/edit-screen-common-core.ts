/**
 * 予定・場所の編集の画面（`event-edit.tsx`・`place-edit.tsx`）に共通の、状態を決める前半（純粋関数。React・expo・辞書の値に依らない。`node --test` で検証）。
 * メモ・リマインダー・添付の編集の画面（`notes-screen-core.ts` など）と同じ並びで決める：
 *
 * 1. `hidden`：公開フラグ off（何も出さない。layout が戻す）
 * 2. `loading`：読み込み中。**アクセスより先に見る**（読み込み中の失効した利用者は一時的に `upsell` に見える：§6-3 の 4）
 * 3. `blocked`：読み込めない（理由つき）。PX-06 の途中（`deleteIncomplete`）も同じ扱い（`read_error`）。中身は出さない
 * 4. `upsell`：Pro+ でなくデータも無い。案内だけ
 * 5. `open`：画面を開ける。`canWrite`（権限の表と store の入口の組の両方を満たす）・`editable`（`canWrite` かつ保存の結果が分かっている）・
 *    `notice`（書ける人にだけ、保存の結果が分からない間の理由）
 *
 * **書き込みを止めるのは store の入口**（`apply`・INV-24）で、ここの値は表示（操作を出すか）を決めるだけ。画面は `access === …` を書かない（§6-1）。
 */
import type { MessageKey } from '@/i18n';

import type { ProPlusAccess } from './proplus-access-core';
import { canApplyProPlusOp, proPlusCapability } from './proplus-permissions-core';
import type { ProPlusBlockedReason, ProPlusLoadStatus } from './proplus-v2-core';

/** 書き込みを止めている理由の案内（見るだけの案内〈AccessNotice〉とは別。権限は `full` のままで、一時的に止まっている） */
export type EditWriteNotice = 'saveUnknown';

/** 理由の案内の文（メモ・リスト・リマインダー・添付と同じ文：データの保存が止まっていることは、どの画面でも同じ） */
export const EDIT_WRITE_NOTICE_KEYS: Record<EditWriteNotice, MessageKey> = { saveUnknown: 'proplus.notes.saveUnknown' };

export type EditGateInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  /** store の `deleteIncomplete`（PX-06 の途中。データを使わず・書かない） */
  deleteIncomplete: boolean;
  /** store の `saveUnknown`（直前の保存の結果が分からない。次の `load` が成功するまで書き込みを止めている） */
  saveUnknown: boolean;
};

export type EditGate =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'blocked'; reason: ProPlusBlockedReason }
  | { kind: 'upsell' }
  | { kind: 'open'; canWrite: boolean; editable: boolean; notice: EditWriteNotice | null };

/** `kind`：権限の表（§6-2）の行（予定は `event`・場所は `place`） */
export function resolveEditGate(kind: 'event' | 'place', i: EditGateInput): EditGate {
  if (i.access === 'hidden') return { kind: 'hidden' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (i.access === 'upsell') return { kind: 'upsell' };
  const canWrite = proPlusCapability(i.access, kind).edit && canApplyProPlusOp(i.access, i.loadStatus);
  return { kind: 'open', canWrite, editable: canWrite && !i.saveUnknown, notice: canWrite && i.saveUnknown ? 'saveUnknown' : null };
}

/**
 * 追加の画面が使う旅行：**開いた時の旅行に固定する**（最初に分かった使用中の旅行。途中で使用中の旅行が変わっても、別の旅行へ保存しない）。
 * 開いた時にまだ旅行が決まっていなければ（起動の直後）、最初に決まった旅行。H-X25 5-B：経路の引数 `tripId`（`route`）があればその旅行が先。
 * 3つの core（メモ・予定場所の共通・添付）が持っていた同じ定義を、`opened-trip-core.ts` の1つに集めた（ここは再 export）
 */
export { pinOpenedTripId } from './opened-trip-core';

/**
 * 編集の画面（メモ・予定・リストの項目・場所・リマインダー）が開いたままで、保存済みの値がほかで変わった時の読み直し。
 * **下書きが開いた時の値のまま**の時と、下書きが今の保存済みと同じ時だけ、その値を返す（直しかけは消さない）。返した値は `original` と `draft` の両方へ入れる。
 * 保存・削除の途中・保存済みの値が読めない時・追加の画面・見るだけの時は null。`same` は下書きの型ごとの「同じか」
 */
export function reloadedDraft<D>(i: {
  mode: 'create' | 'edit'; editable: boolean; busy: boolean; original: D | null; draft: D; stored: D | null;
}, same: (a: D, b: D) => boolean): D | null {
  if (i.mode !== 'edit' || !i.editable || i.busy || i.original === null || i.stored === null) return null;
  if (same(i.stored, i.original)) return null;
  return same(i.draft, i.original) || same(i.draft, i.stored) ? i.stored : null;
}

/** `reloadedDraft` の値を下書きへ入れる。その間に直していたら、下書きはそのまま */
export function applyReloadPatch<D>(current: D, original: D | null, next: D, same: (a: D, b: D) => boolean): D {
  return original !== null && same(current, original) ? next : current;
}

/**
 * このフォームの項目の旅行が、使用中の旅行と違う時の案内（他の旅行の予定・場所を id で直接開いた時。保存は、その項目自身の旅行に書く）。
 * 同じ旅行なら null。違えば案内（使用中の旅行が無い時も）。`trips`（終了した〈アーカイブ済み〉旅行も含む）に無ければ名前は null（消えた旅行）。
 * 項目が旅行を持たない（`formTripId` が null：旅行の無い場所）なら案内しない
 */
export function editOtherTripNotice(args: {
  formTripId: number | null; activeTripId: number | null; trips: readonly { id: number; name: string }[];
}): { name: string | null } | null {
  if (args.formTripId === null || args.activeTripId === args.formTripId) return null;
  const formTripId = args.formTripId;
  const name = args.trips.find((t) => t.id === formTripId)?.name ?? null;
  return { name: name !== null && name.trim() !== '' ? name : null };
}
