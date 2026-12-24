/**
 * PP-07 添付の操作を、store の `apply` が受ける形（`(state, ctx) => OpResultV2`）へ包む（W-17。純粋関数・文言は `ctx.t` で作る）。
 * メモの `notes-ops-core.ts` と同じ作り：core（`proplus-attachments-core.ts`）は文言を作らず `V2Result`（`issues`）を返し、ここで辞書の文にする。
 *
 * - URL の追加：`apply` へ渡す（ファイルを置かないので、行を足して保存するだけ。入口の検査＝権限・読み込みは `apply` が行う：INV-24）
 * - 削除：論理削除して保存し、**保存できた後で**ファイルを消す（`removedAttachmentPaths` を返す。`apply` が保存の後で消す：INV-17。消せなくても行は戻さない）
 * - 画像の追加はファイルを置くので `apply` ではなく store の `addAttachmentFile`（`attachments-screen-core.ts` の `runImageAdd`）
 * 添付の中身・URL・題名をログへ出さない。
 */
import { findOwnerRow } from './attachment-owner-core';
import { attachmentIssueMessage, type AttachmentDraft } from './attachments-screen-core';
import { addAttachment, deleteAttachment } from './proplus-attachments-core';
import type { OpResultV2 } from './proplus-engine-core';
import type { OpContext } from './proplus-store-core';
import { trimmed, type Attachment, type AttachmentOwner, type ProPlusStateV2 } from './proplus-v2-core';

export const attachmentOps = {
  /** 持ち主（旅行・予定・メモ・項目。省略できない）の URL の添付を足す。URL は前後の空白を除き、`https:` の URL だけを通す（core の `addAttachment`） */
  addUrl: (tripId: number, owner: AttachmentOwner, draft: AttachmentDraft) => (s: ProPlusStateV2, c: OpContext): OpResultV2<Attachment> => {
    // 旅行を持たない項目（日常の買い物）は、core はどの旅行の id でも通すので、ここで断る
    if (owner?.type === 'listItem' && findOwnerRow(s, owner)?.tripId === null) return { ok: false, errors: [c.t('proplus.attachments.error.ownerNotFound')] };
    const r = addAttachment(s, { tripId, owner, kind: 'url', title: draft.title, url: trimmed(draft.url) }, c);
    return r.ok ? { ok: true, state: r.state, value: r.value } : { ok: false, errors: r.issues.map((i) => attachmentIssueMessage(i, c.t)) };
  },
  /** 論理削除。ファイルの添付は、保存できた後で消すファイルの相対パスを返す（URL は無し） */
  remove: (id: string) => (s: ProPlusStateV2, c: OpContext): OpResultV2<null> => {
    const r = deleteAttachment(s, id, c);
    return r.ok
      ? { ok: true, state: r.state, value: null, removedAttachmentPaths: r.value.relPath === null ? [] : [r.value.relPath] }
      : { ok: false, errors: r.issues.map((i) => attachmentIssueMessage(i, c.t)) };
  },
};

/** URL の追加（保存の入力。画面は `flow.run(buildSaveUrlOp(...))` だけ） */
export function buildSaveUrlOp(args: { tripId: number; owner: AttachmentOwner; draft: AttachmentDraft }) {
  return attachmentOps.addUrl(args.tripId, args.owner, args.draft);
}

/** 削除（ファイルの削除つき：INV-17） */
export function buildRemoveAttachmentOp(attachmentId: string) {
  return attachmentOps.remove(attachmentId);
}
