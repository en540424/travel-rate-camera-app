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
 * - 同じ案をもう一度保存しない（画面が持つ `AssistSaveLedger`。取り消した後は、また保存できる）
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

/**
 * 保存できなかった理由の語。`changed`＝案を作った後に相手が変わった（場所がもう付いた事も）・`same_target`＝同じ予定への変更が 2 件・
 * `none_selected`＝選びが 0 件・`gone`＝相手が無い（別の旅行の物も）・`already_saved`＝この案はもう保存した・`write_failed`＝今の操作の検査などで足せない。
 * 権限・読み込み・ファイルの保存の失敗は `apply` が返すので、語は付かない（画面は `write_failed` と同じに扱う）
 */
export type AssistApplyCode = 'changed' | 'same_target' | 'none_selected' | 'gone' | 'already_saved' | 'write_failed';
export type AssistApplyResult =
  | Extract<OpResultV2<AssistApplied>, { ok: true }>
  | { ok: false; errors: string[]; code: AssistApplyCode };
/** 台帳の 1 件。`event` の `updatedAt` は保存した後の値・`rebase` は、取り消したら `baseUpdatedAt` を入れ直す案の `key` */
export type AssistSaved =
  | { kind: 'listItem' | 'note'; id: string }
  | { kind: 'event'; id: string; updatedAt: string; rebase: readonly string[] };
/**
 * 保存した物を、案の `key` ごとに覚える入れ物。画面が**答え 1 つにつき 1 つ**作る（`key` は答えが変わると同じ物がまた出る）。保存しない。
 * 中身があっても、状態が合わなければ「保存した」と数えない（ファイルの保存に失敗した時・取り消した後は、また保存できる）
 */
export type AssistSaveLedger = Map<string, AssistSaved>;

/**
 * 保存済みの案の `key`。作った行は生きている間・変えた予定は生きていて `updatedAt` が保存の時のままの間。
 * 画面は `assistDraftProblems` の前にこれを引き、入っている案は検査も選びもしない（予定の案は、保存した後は「変わった」になるため）
 */
export function savedAssistKeys(ledger: AssistSaveLedger, s: ProPlusStateV2): Set<string> {
  const keys = new Set<string>();
  for (const [key, saved] of ledger) {
    const alive = saved.kind === 'event'
      ? s.events.some((e) => e.id === saved.id && isLive(e) && e.updatedAt === saved.updatedAt)
      : (saved.kind === 'listItem' ? s.listItems : s.notes).some((x) => x.id === saved.id && isLive(x));
    if (alive) keys.add(key);
  }
  return keys;
}

/**
 * 取り消しで残した行の理由：`edited`＝保存の後に直した（チェックを含む）・`attached`＝後から添付やリマインダーが付いた・`gone`＝もう無い・
 * `failed`＝戻す操作が今の検査に通らなかった
 */
export type AssistKeptReason = 'edited' | 'attached' | 'gone' | 'failed';
/**
 * `rebased`：予定を戻したので使えるようになった案の `key` → 新しい `baseUpdatedAt`。案は書き換えないので、画面が自分の案へ入れてから検査・保存する
 * （入れないと「内容が変わりました」になる）
 */
export type AssistUndone = {
  undone: number; kept: { id: string; reason: AssistKeptReason }[]; rebased: ReadonlyMap<string, string>;
};

/** 予定の今の値を全部入れた入力。`updateEvent` は渡さない欄を既定の値にするので、ここで全部渡す */
function eventInput(e: TripEvent, over: Partial<EventInput>): EventInput {
  return {
    tripId: e.tripId, kind: e.kind, title: e.title, startsLocal: e.startsLocal, endsLocal: e.endsLocal, tz: e.tz, endsTz: e.endsTz ?? null,
    allDay: e.allDay, placeId: e.placeId, memo: e.memo, ...over,
  };
}

/** 変える相手の予定の id。予定を変えない案は null */
function targetEventId(change: AssistChange): string | null {
  return change.kind === 'move_event' || change.kind === 'link_place' ? change.eventId : null;
}

/**
 * 選んだ案だけを足す・変える 1 つの操作。成功の `value` は取り消しの元（`AssistApplied`）。
 * 失敗（`code` は `AssistApplyCode`）：選びが 0 件・`set_category` が混ざる（選んでいなくても）・同じ予定への変更が 2 件・相手がほかの旅行／消えた／変わった・
 * もう保存した案が混ざる・今の検査に通らない。成功の時は、作った行と変えた予定を `saved` に覚える。
 * `warnings` は予定の期間の外の警告（同じ文は 1 つ）。旅行が消えた事はここでは分からないので、画面は `requireTripId` を渡す。
 */
export function buildAssistApplyOp(args: {
  tripId: number; drafts: readonly AssistDraft[]; tripRange: TripRange | undefined; saved: AssistSaveLedger;
}) {
  const { tripId, tripRange, saved } = args;
  const mixed = args.drafts.some((d) => d.change.kind === 'set_category');
  const all = args.drafts.map((d) => ({ key: d.key, selected: d.selected, change: d.change }));
  const chosen = all.filter((d) => d.selected);
  return (s: ProPlusStateV2, c: OpContext): AssistApplyResult => {
    const failed = (code: AssistApplyCode, key: Parameters<OpContext['t']>[0] = 'proplus.error.saveFailed'): AssistApplyResult => ({ ok: false, errors: [c.t(key)], code });
    const refused = (r: { errors: string[] }): AssistApplyResult => ({ ok: false, errors: r.errors, code: 'write_failed' });
    if (mixed) return failed('write_failed');
    if (chosen.length === 0) return failed('none_selected', 'proplus.assist.error.noneSelected');
    const targets = chosen.map((d) => targetEventId(d.change)).filter((id) => id !== null);
    if (new Set(targets).size !== targets.length) return failed('same_target', 'proplus.assist.error.sameTarget');
    const done = savedAssistKeys(saved, s);
    if (chosen.some((d) => done.has(d.key))) return failed('already_saved', 'proplus.assist.error.alreadySaved');
    const made: [string, AssistSaved][] = [];

    const created: AssistApplied['created'][number][] = [];
    const changed: AssistApplied['changed'][number][] = [];
    const warnings = new Set<string>();
    let state = s;
    for (const { key, change } of chosen) {
      if (change.kind === 'add_item') {
        const r = listOps.add({ listKind: 'packing', tripId, title: change.title, category: change.category })(state, c);
        if (!r.ok) return refused(r);
        state = r.state;
        created.push({ kind: 'listItem', id: r.value.id, updatedAt: r.value.updatedAt });
        made.push([key, { kind: 'listItem', id: r.value.id }]);
      } else if (change.kind === 'add_note') {
        if (!state.notes.some((n) => n.id === change.fromNoteId && isLive(n) && n.tripId === tripId)) return failed('gone', 'proplus.notes.error.notFound');
        const r = noteOps.add({ tripId, title: change.title, body: change.body })(state, c);
        if (!r.ok) return refused(r);
        state = r.state;
        created.push({ kind: 'note', id: r.value.id, updatedAt: r.value.updatedAt });
        made.push([key, { kind: 'note', id: r.value.id }]);
      } else if (change.kind === 'move_event' || change.kind === 'link_place') {
        const cur = state.events.find((e) => e.id === change.eventId && isLive(e) && e.tripId === tripId);
        if (!cur) return failed('gone', 'proplus.error.eventNotFound');
        // 案を作った後に、自分や Watch が直した分は上書きしない
        if (cur.updatedAt !== change.baseUpdatedAt) return failed('changed', 'proplus.assist.error.changed');
        let over: Partial<EventInput>;
        if (change.kind === 'move_event') {
          over = { startsLocal: change.after.startsLocal, endsLocal: change.after.endsLocal };
        } else {
          if (cur.placeId !== null) return failed('changed', 'proplus.assist.error.changed');
          // `updateEvent` は場所の旅行を見ないので、ここで見る
          if (!state.places.some((p) => p.id === change.placeId && isLive(p) && p.tripId === tripId)) return failed('gone', 'proplus.error.placeNotFound');
          over = { placeId: change.placeId };
        }
        const r = proPlusOps.updateEvent(state, cur.id, eventInput(cur, over), c, tripRange);
        if (!r.ok) return refused(r);
        state = r.state;
        changed.push({
          eventId: cur.id,
          before: { startsLocal: cur.startsLocal, endsLocal: cur.endsLocal, placeId: cur.placeId },
          updatedAt: r.value.updatedAt,
        });
        // 選ばなかった案も、保存の前に使えた物は、取り消した後にまた使える
        const rebase = all.filter((d) => targetEventId(d.change) === cur.id && 'baseUpdatedAt' in d.change && d.change.baseUpdatedAt === cur.updatedAt);
        made.push([key, { kind: 'event', id: cur.id, updatedAt: r.value.updatedAt, rebase: rebase.map((d) => d.key) }]);
        for (const w of r.warnings ?? []) warnings.add(w);
      } else {
        return failed('write_failed');
      }
    }
    // 覚えるのは全部通った後だけ
    for (const [key, entry] of made) saved.set(key, entry);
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
 * 戻せない行（今の検査に通らない）も `failed` で残して、ほかの行は戻す。
 * もう一度流しても壊れない（消した行は `gone`、戻した予定は `edited`）。戻す物が無ければ `state` は同じ参照。
 * `removedAttachmentPaths` は、今の削除の操作が返す物をそのまま渡す（INV-17。`apply` が保存できた後で消す）。
 * `saved` は保存の時と同じ台帳（読むだけ。`rebased` を作る）。
 */
export function buildAssistUndoOp(applied: AssistApplied, saved: AssistSaveLedger) {
  return (s: ProPlusStateV2, c: OpContext): OpResultV2<AssistUndone> => {
    const { tripId } = applied;
    const kept: AssistUndone['kept'] = [];
    const removedAttachmentPaths: string[] = [];
    const rebased = new Map<string, string>();
    let undone = 0;
    let state = s;
    for (const made of applied.created) {
      const reason = keepReason(state, tripId, made);
      if (reason !== null) {
        kept.push({ id: made.id, reason });
        continue;
      }
      const r = (made.kind === 'listItem' ? listOps : noteOps).remove(made.id)(state, c);
      if (!r.ok) {
        kept.push({ id: made.id, reason: 'failed' });
        continue;
      }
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
      if (!r.ok) {
        kept.push({ id: eventId, reason: 'failed' });
        continue;
      }
      state = r.state;
      undone += 1;
      for (const entry of saved.values()) {
        if (entry.kind !== 'event' || entry.id !== eventId || entry.updatedAt !== updatedAt) continue;
        for (const key of entry.rebase) rebased.set(key, r.value.updatedAt);
      }
    }
    return { ok: true, state, value: { undone, kept, rebased }, removedAttachmentPaths };
  };
}
