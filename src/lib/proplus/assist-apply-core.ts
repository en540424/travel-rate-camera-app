/**
 * PP-09 相談の「確認した案の保存」と「取り消し」（U7・純粋関数。画面の部品・通信・ログ・DB を持たない）。
 * 設計：`design/pp01-pp09-pp10-data-and-logic-design-2026-12.md` §5-5。
 *
 * 受けるのは、確認を経た `AssistDraft` だけ（AI の答えの形はここへ持ち込まない）。画面は、返る操作を
 * `flow.run(op, { requireTripId: tripId })` と同じ道（store の `apply`）で流す。権限・読み込みの状態の検査は `apply` が行う。
 * 足す・変える・消すのは、画面が使っている操作（`proPlusOps`・`listOps`・`noteOps`）だけ。予定の検査も時刻の規則も同じになる。
 *
 * ■ 守ること
 * - 1 件でも失敗したら全部やめる（失敗の時は `state` を返さない）
 * - 別の旅行の相手・案を作った後に変わった相手（`updatedAt`）・消えた相手は書き換えない
 * - `set_category` は DB の記録なので、ここでは扱わない（渡されたら失敗）
 * - 取り消しは、保存の後に直した行・チェックした持ち物・後から添付やリマインダーが付いた行を残す
 */
import type { AssistApplied, AssistChange, AssistDraft } from './assist-contract-core';
import { listOps } from './lists-ops-core';
import { noteOps } from './notes-ops-core';
import { proPlusOps, type OpResultV2 } from './proplus-engine-core';
import type { OpContext } from './proplus-store-core';
import { isLive, type ProPlusStateV2 } from './proplus-v2-core';
import type { EventInput, TripEvent } from './trip-events-core';

/** 旅行の期間（`YYYY-MM-DD`）。予定の追加・編集の画面と同じ物（`eventTripRange`） */
type TripRange = { startDate: string | null; endDate: string | null };

/** 取り消しで残した行の理由：`edited`＝保存の後に直した（チェックを含む）・`attached`＝後から添付やリマインダーが付いた・`gone`＝もう無い */
export type AssistKeptReason = 'edited' | 'attached' | 'gone';
export type AssistUndone = { undone: number; kept: { id: string; reason: AssistKeptReason }[] };

/** 予定の今の値を全部入れた入力。`updateEvent` は渡さない欄を既定の値にするので、ここで全部渡す */
function eventInput(e: TripEvent, over: Partial<EventInput>): EventInput {
  return {
    tripId: e.tripId, kind: e.kind, title: e.title, startsLocal: e.startsLocal, endsLocal: e.endsLocal, tz: e.tz, allDay: e.allDay,
    placeId: e.placeId, memo: e.memo, ...over,
  };
}

/** 変える相手の予定の id。予定を変えない案は null */
function targetEventId(change: AssistChange): string | null {
  return change.kind === 'move_event' || change.kind === 'link_place' ? change.eventId : null;
}

/**
 * 選んだ案だけを足す・変える 1 つの操作。成功の `value` は取り消しの元（`AssistApplied`）。
 * 失敗：選びが 0 件・`set_category` が混ざる（選んでいなくても）・同じ予定への変更が 2 件・相手がほかの旅行／消えた／変わった・今の検査に通らない。
 * `warnings` は予定の期間の外の警告（同じ文は 1 つ）。旅行が消えた事はここでは分からないので、画面は `requireTripId` を渡す。
 */
export function buildAssistApplyOp(args: { tripId: number; drafts: readonly AssistDraft[]; tripRange: TripRange | undefined }) {
  const { tripId, tripRange } = args;
  const mixed = args.drafts.some((d) => d.change.kind === 'set_category');
  const changes = args.drafts.filter((d) => d.selected).map((d) => d.change);
  return (s: ProPlusStateV2, c: OpContext): OpResultV2<AssistApplied> => {
    const failed = (key: Parameters<OpContext['t']>[0] = 'proplus.error.saveFailed'): OpResultV2<AssistApplied> => ({ ok: false, errors: [c.t(key)] });
    if (mixed || changes.length === 0) return failed();
    const targets = changes.map(targetEventId).filter((id) => id !== null);
    if (new Set(targets).size !== targets.length) return failed();

    const created: AssistApplied['created'][number][] = [];
    const changed: AssistApplied['changed'][number][] = [];
    const warnings = new Set<string>();
    let state = s;
    for (const change of changes) {
      if (change.kind === 'add_item') {
        const r = listOps.add({ listKind: 'packing', tripId, title: change.title, category: change.category })(state, c);
        if (!r.ok) return r;
        state = r.state;
        created.push({ kind: 'listItem', id: r.value.id, updatedAt: r.value.updatedAt });
      } else if (change.kind === 'add_note') {
        if (!state.notes.some((n) => n.id === change.fromNoteId && isLive(n) && n.tripId === tripId)) return failed('proplus.notes.error.notFound');
        const r = noteOps.add({ tripId, title: change.title, body: change.body })(state, c);
        if (!r.ok) return r;
        state = r.state;
        created.push({ kind: 'note', id: r.value.id, updatedAt: r.value.updatedAt });
      } else if (change.kind === 'move_event' || change.kind === 'link_place') {
        const cur = state.events.find((e) => e.id === change.eventId && isLive(e) && e.tripId === tripId);
        if (!cur) return failed('proplus.error.eventNotFound');
        // 案を作った後に、自分や Watch が直した分は上書きしない
        if (cur.updatedAt !== change.baseUpdatedAt) return failed();
        let over: Partial<EventInput>;
        if (change.kind === 'move_event') {
          over = { startsLocal: change.after.startsLocal, endsLocal: change.after.endsLocal };
        } else {
          if (cur.placeId !== null) return failed();
          // `updateEvent` は場所の旅行を見ないので、ここで見る
          if (!state.places.some((p) => p.id === change.placeId && isLive(p) && p.tripId === tripId)) return failed('proplus.error.placeNotFound');
          over = { placeId: change.placeId };
        }
        const r = proPlusOps.updateEvent(state, cur.id, eventInput(cur, over), c, tripRange);
        if (!r.ok) return r;
        state = r.state;
        changed.push({
          eventId: cur.id,
          before: { startsLocal: cur.startsLocal, endsLocal: cur.endsLocal, placeId: cur.placeId },
          updatedAt: r.value.updatedAt,
        });
        for (const w of r.warnings ?? []) warnings.add(w);
      } else {
        return failed();
      }
    }
    return { ok: true, state, value: { tripId, created, changed }, warnings: [...warnings] };
  };
}

/** 作った行を消してよいか。消してはいけない時は理由、よければ null */
function keepReason(s: ProPlusStateV2, tripId: number, made: AssistApplied['created'][number]): AssistKeptReason | null {
  const rows = made.kind === 'listItem' ? s.listItems : s.notes;
  const row = rows.find((x) => x.id === made.id && isLive(x) && x.tripId === tripId);
  if (!row) return 'gone';
  // チェックは `updatedAt` も変えるが、同じ時刻になっても残るように欄の時刻でも見る
  if (row.updatedAt !== made.updatedAt || ('checkChangedAt' in row && row.checkChangedAt !== null)) return 'edited';
  // 添付を足しても親の `updatedAt` は変わらないのに、親を消すと添付も消える
  const attached = s.attachments.some((a) => isLive(a) && a.owner.type === made.kind && a.owner.id === made.id)
    || (made.kind === 'listItem' && s.reminders.some((r) => isLive(r) && r.target.type === 'listItem' && r.target.listItemId === made.id));
  return attached ? 'attached' : null;
}

/**
 * 保存の取り消し（1 つの操作）。作った行は論理削除、変えた予定は日時と場所だけを前の値へ。残した行は理由を返す（失敗ではない）。
 * もう一度流しても壊れない（消した行は `gone`、戻した予定は `edited`）。戻す物が無ければ `state` は同じ参照。
 * `removedAttachmentPaths` は、今の削除の操作が返す物をそのまま渡す（INV-17。`apply` が保存できた後で消す）。
 */
export function buildAssistUndoOp(applied: AssistApplied) {
  return (s: ProPlusStateV2, c: OpContext): OpResultV2<AssistUndone> => {
    const { tripId } = applied;
    const kept: AssistUndone['kept'] = [];
    const removedAttachmentPaths: string[] = [];
    let undone = 0;
    let state = s;
    for (const made of applied.created) {
      const reason = keepReason(state, tripId, made);
      if (reason !== null) {
        kept.push({ id: made.id, reason });
        continue;
      }
      const r = (made.kind === 'listItem' ? listOps : noteOps).remove(made.id)(state, c);
      if (!r.ok) return r;
      state = r.state;
      removedAttachmentPaths.push(...(r.removedAttachmentPaths ?? []));
      undone += 1;
    }
    for (const { eventId, before, updatedAt } of applied.changed) {
      const cur = state.events.find((e) => e.id === eventId && isLive(e) && e.tripId === tripId);
      if (!cur || cur.updatedAt !== updatedAt) {
        kept.push({ id: eventId, reason: cur ? 'edited' : 'gone' });
        continue;
      }
      const over = { startsLocal: before.startsLocal, endsLocal: before.endsLocal, placeId: before.placeId };
      const r = proPlusOps.updateEvent(state, eventId, eventInput(cur, over), c);
      if (!r.ok) return r;
      state = r.state;
      undone += 1;
    }
    return { ok: true, state, value: { undone, kept }, removedAttachmentPaths };
  };
}
