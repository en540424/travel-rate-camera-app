/**
 * PP-04 メモの画面（W-14）：画面の状態・並び・入力の検査・権限ごとの操作・D-28・core の issue code と辞書の対応・store の入口との結び目。
 * 期待の表はこのテストの中に独立に書く（実装の表を import して比べない）。設計書 §5-2・§5-7・§6-2・§6-3・INV-14・INV-23・INV-24・D-28。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Limits, Notes, rng, seeded, V2 } from './proplus-v2-fixtures.mjs';

const S = await import('./notes-screen-core.ts');
const { reloadedDraft } = S;
const O = await import('./notes-ops-core.ts');
const Perm = await import('./proplus-permissions-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, placeholdersOf, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const codes = (r) => r.issues.map((i) => i.code);
const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'newer_version' }, { status: 'blocked', reason: 'read_error' },
];

// ─── 画面の状態：アクセス × 読み込みの状態 × PX-06 の途中 × 旅行（設計書 §6-2・§6-3） ──────────────────────

test('一覧の状態：アクセス4 × 読み込み6 × deleteIncomplete × 旅行の有無の全組が、独立に書いた表と同じ', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 1]) {
    n++;
    const got = S.resolveNotesScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}`;
    let want;
    if (access === 'hidden') want = { kind: 'hidden' };
    else if (loadStatus.status === 'loading') want = { kind: 'loading' }; // アクセスより先：読み込み中は失効した利用者が一時的に upsell に見える
    else if (loadStatus.status === 'blocked') want = { kind: 'blocked', reason: loadStatus.reason };
    else if (deleteIncomplete) want = { kind: 'blocked', reason: 'read_error' };
    else if (access === 'upsell') want = { kind: 'upsell' };
    else if (tripId === null) want = { kind: 'noTrip', editable: access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty') }; // 権限の上で書けるか（saveUnknown に依らない）
    else {
      // 保存の結果が分からない間（saveUnknown）は、権限が full でも書き込みを止め、理由の案内を出す
      const editable = access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty') && !saveUnknown;
      const a = (v) => ({ add: v, save: v, delete: v, pin: v, move: v });
      want = { kind: 'ready', tripId: 1, editable, actions: a(editable), notice: saveUnknown ? 'saveUnknown' : null };
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 6 * 2 * 2 * 2);
});

test('見るだけ（read_only）では追加・保存・削除・固定・並べ替えの操作が1つも出ない。操作が出るのは full × (ok・empty) だけ', () => {
  for (const access of ACCESS) for (const loadStatus of LOADS) {
    const s = S.resolveNotesScreen({ access, loadStatus, deleteIncomplete: false, saveUnknown: false, tripId: 1 });
    const anyAction = s.kind === 'ready' && Object.values(s.actions).some(Boolean);
    const gate = Perm.canApplyProPlusOp(access, loadStatus); // store の入口と同じ組
    assert.equal(anyAction, gate, `${access}/${loadStatus.status}`);
    if (access === 'read_only' && s.kind === 'ready') assert.deepEqual(Object.values(s.actions), [false, false, false, false, false]);
  }
});

test('編集の状態：メモ id の有無 × 権限。見るだけは開けるが編集不可・追加の直接のリンクは denied・消えたメモは空のフォームにしない', () => {
  const { s, c } = seeded();
  const a = Notes.addNote(s, { tripId: 1, title: 'A' }, c).state;
  const id = a.notes[0].id;
  const dead = Notes.deleteNote(a, id, c).state;
  const base = { deleteIncomplete: false, saveUnknown: false, deleting: false, tripId: 1, notes: a.notes };
  const form = (mode, editable) => ({ kind: 'form', mode, tripId: 1, editable, actions: editable ? S.NOTE_ACTIONS_ALL : S.NOTE_ACTIONS_NONE, notice: null });
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'full', loadStatus: { status: 'ok' }, noteId: null }), form('create', true));
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'full', loadStatus: { status: 'empty' }, noteId: null }), form('create', true));
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'full', loadStatus: { status: 'ok' }, noteId: id }), form('edit', true));
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'read_only', loadStatus: { status: 'ok' }, noteId: id }), form('edit', false));
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'read_only', loadStatus: { status: 'ok' }, noteId: null }), { kind: 'denied' });
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'full', loadStatus: { status: 'ok' }, noteId: 'nope' }), { kind: 'notFound' });
  assert.deepEqual(S.resolveNoteEdit({ ...base, notes: dead.notes, access: 'full', loadStatus: { status: 'ok' }, noteId: id }), { kind: 'notFound' }, '削除済みは開けない');
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'upsell', loadStatus: { status: 'empty' }, noteId: id }), { kind: 'upsell' }, 'upsell は中身を出さない');
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'full', loadStatus: { status: 'loading' }, noteId: id }), { kind: 'loading' });
  assert.deepEqual(S.resolveNoteEdit({ ...base, access: 'read_only', loadStatus: { status: 'blocked', reason: 'invalid' }, noteId: id }), { kind: 'blocked', reason: 'invalid' });
  // メモを開く時は使用中の旅行が無くても開ける（メモの旅行を使う）。追加は旅行が要る
  assert.equal(S.resolveNoteEdit({ ...base, tripId: null, access: 'full', loadStatus: { status: 'ok' }, noteId: id }).kind, 'form');
  assert.equal(S.resolveNoteEdit({ ...base, tripId: null, access: 'full', loadStatus: { status: 'ok' }, noteId: null }).kind, 'noTrip');
  // 編集の画面でも、書けるのは full × (ok・empty) だけ（全組）
  for (const access of ACCESS) for (const loadStatus of LOADS) {
    const r = S.resolveNoteEdit({ ...base, access, loadStatus, noteId: id });
    if (r.kind === 'form') assert.equal(r.editable, Perm.canApplyProPlusOp(access, loadStatus), `${access}/${loadStatus.status}`);
  }
});

// ─── 一覧：固定・並び・D-28 ──────────────────────────────────────────────────────────────

function withNotes(titles, opts = {}) {
  const c = clock();
  let { s } = seeded(c);
  const ids = [];
  for (const title of titles) {
    const r = Notes.addNote(s, { tripId: opts.tripId ?? 1, title, ...(opts.byTitle?.[title] ?? {}) }, c);
    assert.equal(r.ok, true);
    s = r.state;
    ids.push(r.value.id);
  }
  return { s, ids, c };
}

test('一覧の順：固定が先、その中は並びの順。使用中の旅行のメモだけ。削除済みは出ない', () => {
  const c = clock();
  let { s } = seeded(c);
  const add = (title, tripId, pinned = false) => { const r = Notes.addNote(s, { tripId, title, pinned }, c); s = r.state; return r.value.id; };
  const a = add('a', 1); const b = add('b', 1, true); const x = add('x', 2); const d = add('d', 1); const e = add('e', 1, true);
  s = Notes.deleteNote(s, d, c).state;
  assert.deepEqual(S.buildNoteRows(s, 1).map((r) => r.note.id), [b, e, a]);
  assert.deepEqual(S.buildNoteRows(s, 2).map((r) => r.note.id), [x]);
  assert.deepEqual(S.buildNoteRows(s, 9), []);
});

test('D-28：予定を消すとメモは残り、予定との結びつきが外れて「ほかのメモ」に出る（内容は変わらない）', () => {
  const c = clock();
  let { s } = seeded(c); // ev1（旅行1）
  s = Notes.addNote(s, { tripId: 1, title: '予約番号', body: 'ABC123', eventId: 'ev1', pinned: true }, c).state;
  s = Notes.addNote(s, { tripId: 1, title: '持ち物メモ' }, c).state;
  const before = S.buildNoteRows(s, 1);
  assert.deepEqual(S.noteFilterCounts(before), { all: 2, linked: 1, unlinked: 1 });
  assert.equal(before[0].eventTitle, 'Dinner');
  const del = V2.deleteEventV2(s, 'ev1', c);
  assert.equal(del.ok, true);
  const after = S.buildNoteRows(del.state, 1);
  assert.equal(after.length, 2, 'メモは消えない');
  const kept = after.find((r) => r.note.title === '予約番号');
  assert.equal(kept.note.body, 'ABC123');
  assert.equal(kept.note.pinned, true);
  assert.equal(kept.note.eventId, null, 'core が eventId を外す');
  assert.equal(kept.eventTitle, null);
  assert.deepEqual(S.noteFilterCounts(after), { all: 2, linked: 0, unlinked: 2 });
  assert.deepEqual(S.filterNoteRows(after, 'linked'), []);
  assert.equal(S.filterNoteRows(after, 'unlinked').length, 2);
});

test('古い eventId が残るメモ（消えた予定・別の旅行の予定）は、結びつかないメモとして出し、題名や固定の更新も通る', () => {
  const c = clock();
  let { s } = seeded(c);
  s = Notes.addNote(s, { tripId: 1, title: 'N', eventId: 'ev1' }, c).state;
  const id = s.notes[0].id;
  // 別の Build・取り込みで eventId だけ残った状態を作る（予定は論理削除済み）
  const stale = { ...s, events: s.events.map((e) => ({ ...e, deletedAt: '2026-12-02T00:00:00.000Z' })) };
  assert.equal(S.buildNoteRows(stale, 1)[0].eventTitle, null);
  assert.equal(S.normalizeEventId('ev1', stale.events, 1), null);
  // trap：core の updateNote は eventId を渡さないと古い値を検査し直して失敗する
  assert.deepEqual(codes(Notes.updateNote(stale, id, { title: 'N2' }, c)), ['note.eventNotFound']);
  // 画面は eventId を明示するので通る（ピン留めも同じ）
  const ev = S.normalizeEventId(stale.notes[0].eventId, stale.events, 1);
  const r1 = O.noteOps.update(id, { title: 'N2', eventId: ev })(stale, { ...c, t: tJa });
  assert.equal(r1.ok, true);
  assert.equal(r1.state.notes[0].eventId, null);
  const r2 = O.noteOps.update(id, { pinned: true, eventId: ev })(stale, { ...c, t: tJa });
  assert.equal(r2.ok, true);
  assert.equal(r2.state.notes[0].pinned, true);
  // 別の旅行の予定を指していても結びつかない
  const other = { ...s, events: s.events.map((e) => ({ ...e, tripId: 2 })) };
  assert.equal(S.buildNoteRows(other, 1)[0].eventTitle, null);
  assert.equal(S.draftFromNote(other.notes[0], other.events).eventId, null);
  assert.equal(S.draftFromNote(s.notes[0], s.events).eventId, 'ev1');
});

test('本文の冒頭：最初の空でない行。長ければコードポイントで切って「…」。絵文字を壊さない', () => {
  assert.deepEqual(S.notePreview(''), { text: '', truncated: false });
  assert.deepEqual(S.notePreview('\n  \n hello \nworld'), { text: 'hello', truncated: false });
  const long = '😀'.repeat(S.PREVIEW_MAX + 5);
  const p = S.notePreview(long);
  assert.equal(p.truncated, true);
  assert.equal(Array.from(p.text).length, S.PREVIEW_MAX);
  assert.equal(p.text, '😀'.repeat(S.PREVIEW_MAX));
  const { s } = withNotes(['t'], { byTitle: { t: { body: long } } });
  assert.equal(S.buildNoteRows(s, 1)[0].preview, `${'😀'.repeat(S.PREVIEW_MAX)}…`);
});

test('件数：生きているメモの数（全旅行・削除済みを除く）', () => {
  const { s, ids, c } = withNotes(['a', 'b', 'c']);
  assert.equal(S.countLiveNotes(s), 3);
  assert.equal(S.countLiveNotes(Notes.deleteNote(s, ids[0], c).state), 2);
  assert.equal(S.countLiveNotes({ notes: [] }), 0);
});

// ─── 並べ替え：本物の moveNote と listNotes で ───────────────────────────────────────────

function display(s, tripId = 1) {
  return Notes.listNotes(s, tripId).map((n) => n.title);
}

/** 画面と同じ手順（planNoteMove → moveNote）で1つ動かす。動かせなければ null */
function moveVisible(s, c, visible, title, dir) {
  const idOf = (t) => s.notes.find((n) => n.title === t && n.deletedAt === null).id;
  const vis = visible.map((t) => s.notes.find((n) => n.title === t && n.deletedAt === null));
  const all = s.notes.filter((n) => n.deletedAt === null && n.tripId === 1);
  const plan = S.planNoteMove(vis, all, idOf(title), dir);
  if (!plan) return null;
  const r = Notes.moveNote(s, idOf(title), plan.afterId, c);
  assert.equal(r.ok, true, `${title} ${dir}`);
  return r.state;
}

test('並べ替え：固定の組の中・固定でない組の中で1つ上・下へ。組の端では動かせない（本物の moveNote で確かめる）', () => {
  const c = clock();
  let { s } = seeded(c);
  for (const [title, pinned] of [['a', false], ['b', true], ['c', false], ['d', true], ['e', false], ['f', true]]) {
    s = Notes.addNote(s, { tripId: 1, title, pinned }, c).state;
  }
  assert.deepEqual(display(s), ['b', 'd', 'f', 'a', 'c', 'e']);
  // 下へ（固定の組）
  let t = moveVisible(s, c, display(s), 'b', 'down');
  assert.deepEqual(display(t), ['d', 'b', 'f', 'a', 'c', 'e']);
  // 上へ（固定でない組。sortKey では間に固定のメモが挟まっている）
  t = moveVisible(s, c, display(s), 'e', 'up');
  assert.deepEqual(display(t), ['b', 'd', 'f', 'a', 'e', 'c']);
  t = moveVisible(s, c, display(s), 'f', 'up');
  assert.deepEqual(display(t), ['b', 'f', 'd', 'a', 'c', 'e']);
  // 組の端：先頭の上・末尾の下・組をまたぐ移動はできない
  assert.equal(moveVisible(s, c, display(s), 'b', 'up'), null);
  assert.equal(moveVisible(s, c, display(s), 'f', 'down'), null, '固定の最後は、固定でない組へ下がれない');
  assert.equal(moveVisible(s, c, display(s), 'a', 'up'), null, '固定でない先頭は、固定の組へ上がれない');
  assert.equal(moveVisible(s, c, display(s), 'e', 'down'), null);
  // 一覧の見せ方（buildNotesListView）の「上へ」「下へ」の有無と、動かせるか（planNoteMove）が同じ。計画（afterId）も同じ
  const vis = Notes.listNotes(s, 1);
  const view = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: S.NOTE_ACTIONS_ALL });
  assert.deepEqual(view.items.map((i) => i.row.note.id), vis.map((n) => n.id));
  for (const item of view.items) {
    const n = item.row.note;
    const up = S.planNoteMove(vis, vis, n.id, 'up');
    const down = S.planNoteMove(vis, vis, n.id, 'down');
    assert.deepEqual(item.up, up ? { id: n.id, afterId: up.afterId } : null, `${n.title} up`);
    assert.deepEqual(item.down, down ? { id: n.id, afterId: down.afterId } : null, `${n.title} down`);
  }
  assert.equal(S.planNoteMove(vis, vis, 'nope', 'up'), null);
});

test('並べ替えの性質：乱数の固定・並べ替え・絞り込みの列で、表示の順は「同じ組の隣と入れ替わる」だけ変わる', () => {
  const rand = rng(20261203);
  for (let round = 0; round < 40; round++) {
    const c = clock();
    let { s } = seeded(c);
    const titles = Array.from({ length: 2 + Math.floor(rand() * 8) }, (_, i) => `n${i}`);
    for (const title of titles) s = Notes.addNote(s, { tripId: 1, title, pinned: rand() < 0.4 }, c).state;
    s = Notes.addNote(s, { tripId: 2, title: 'other-trip' }, c).state;
    for (let step = 0; step < 25; step++) {
      const cur = display(s);
      const pick = cur[Math.floor(rand() * cur.length)];
      const dir = rand() < 0.5 ? 'up' : 'down';
      const idx = cur.indexOf(pick);
      const pinnedOf = (t) => s.notes.find((n) => n.title === t).pinned;
      const nb = cur[dir === 'up' ? idx - 1 : idx + 1];
      const can = nb !== undefined && pinnedOf(nb) === pinnedOf(pick);
      const next = moveVisible(s, c, cur, pick, dir);
      if (!can) { assert.equal(next, null); continue; }
      const want = [...cur];
      [want[idx], want[dir === 'up' ? idx - 1 : idx + 1]] = [want[dir === 'up' ? idx - 1 : idx + 1], want[idx]];
      assert.deepEqual(display(next), want, `round ${round} step ${step}`);
      assert.deepEqual(display(next, 2), ['other-trip']);
      s = next;
      if (rand() < 0.15) { // ときどき固定を切り替える（並びの値は変わらない）
        const t = cur[Math.floor(rand() * cur.length)];
        const n = s.notes.find((x) => x.title === t);
        s = Notes.updateNote(s, n.id, { pinned: !n.pinned, eventId: null }, c).state;
      }
    }
  }
});

test('絞り込み（予定のメモだけ・ほかのメモだけ）の中で動かしても、見えている順で1つ入れ替わる。見えない所のメモの順も保たれる', () => {
  const c = clock();
  let { s } = seeded(c);
  for (const [title, eventId] of [['l1', 'ev1'], ['u1', null], ['l2', 'ev1'], ['u2', null], ['l3', 'ev1'], ['u3', null]]) {
    s = Notes.addNote(s, { tripId: 1, title, eventId }, c).state;
  }
  const rows = S.buildNoteRows(s, 1);
  const linked = S.filterNoteRows(rows, 'linked').map((r) => r.note.title);
  assert.deepEqual(linked, ['l1', 'l2', 'l3']);
  const all = s.notes;
  const visible = S.filterNoteRows(rows, 'linked').map((r) => r.note);
  const idOf = (t) => all.find((n) => n.title === t).id;
  // l3 を上へ → 見える順で l1, l3, l2
  const up = S.planNoteMove(visible, all, idOf('l3'), 'up');
  const r1 = Notes.moveNote(s, idOf('l3'), up.afterId, c).state;
  assert.deepEqual(S.filterNoteRows(S.buildNoteRows(r1, 1), 'linked').map((r) => r.note.title), ['l1', 'l3', 'l2']);
  assert.deepEqual(S.filterNoteRows(S.buildNoteRows(r1, 1), 'unlinked').map((r) => r.note.title), ['u1', 'u2', 'u3'], '見えないメモの順は変わらない');
  // l1 を下へ → l2, l1, l3
  const down = S.planNoteMove(visible, all, idOf('l1'), 'down');
  const r2 = Notes.moveNote(s, idOf('l1'), down.afterId, c).state;
  assert.deepEqual(S.filterNoteRows(S.buildNoteRows(r2, 1), 'linked').map((r) => r.note.title), ['l2', 'l1', 'l3']);
});

test('並びの値が詰まっていても（差が 1e-9 未満）、上へ・下へで入れ替わる（core の振り直し）', () => {
  const c = clock();
  let { s } = seeded(c);
  for (const t of ['a', 'b', 'c']) s = Notes.addNote(s, { tripId: 1, title: t }, c).state;
  s = { ...s, notes: s.notes.map((n, i) => ({ ...n, sortKey: 1 + i * 1e-10 })) };
  assert.deepEqual(display(s), ['a', 'b', 'c']);
  const t = moveVisible(s, c, display(s), 'c', 'up');
  assert.deepEqual(display(t), ['a', 'c', 'b']);
  const u = moveVisible(t, c, display(t), 'a', 'down');
  assert.deepEqual(display(u), ['c', 'a', 'b']);
});

// ─── 入力の検査・文字数 ────────────────────────────────────────────────────────────────

test('題名・本文の検査：必須・上限（コードポイント。絵文字1つ＝1）・空白だけの題名・残りの文字数', () => {
  const ok = (title, body = '') => S.checkDraft({ title, body, pinned: false, eventId: null });
  assert.deepEqual(ok('').issues, [{ code: 'note.titleRequired' }]);
  assert.deepEqual(ok('   \n ').issues, [{ code: 'note.titleRequired' }], '空白だけは必須違反');
  assert.equal(ok('a'.repeat(80)).canSave, true);
  assert.deepEqual(ok('a'.repeat(81)).issues, [{ code: 'note.titleTooLong', params: { max: 80 } }]);
  assert.equal(ok('😀'.repeat(80)).canSave, true, '絵文字80個は通る（UTF-16 では160）');
  assert.equal(ok('😀'.repeat(81)).canSave, false);
  assert.equal(ok(`  ${'a'.repeat(80)}  `).canSave, true, '前後の空白は数えない');
  assert.equal(ok('t', 'x'.repeat(5000)).canSave, true);
  assert.deepEqual(ok('t', 'x'.repeat(5001)).issues, [{ code: 'note.bodyTooLong', params: { max: 5000 } }]);
  assert.equal(ok('t', '😀'.repeat(5000)).canSave, true);
  assert.equal(ok('t', '😀'.repeat(5001)).canSave, false);
  assert.deepEqual(ok('', 'x'.repeat(5001)).issues.map((i) => i.code), ['note.titleRequired', 'note.bodyTooLong']);
  // 残りの文字数（負なら超過）
  const r = ok('abc', '😀😀');
  assert.equal(r.titleRemaining, Limits.noteTitleMax - 3);
  assert.equal(r.bodyRemaining, Limits.noteBodyMax - 2);
  assert.equal(ok('a'.repeat(85)).titleRemaining, -5);
  assert.equal(ok('a'.repeat(85)).titleOver, true);
  assert.equal(ok('a'.repeat(80)).titleOver, false);
  assert.equal(ok('a', 'x'.repeat(5003)).bodyRemaining, -3);
  assert.equal(S.charCount('a😀'), 2);
  assert.equal(Limits.noteTitleMax, 80);
  assert.equal(Limits.noteBodyMax, 5000);
});

test('下書きの検査は core の addNote・updateNote と同じ結果（乱数の入力で、題名・本文の失敗の code が一致する）', () => {
  const rand = rng(77);
  const pool = ['', ' ', 'a', 'あ', '😀', '👨‍👩‍👧', '\n', '\t', 'xyz'];
  const gen = (maxLen) => {
    const unit = pool[Math.floor(rand() * pool.length)];
    const n = rand() < 0.1 ? maxLen + Math.floor(rand() * 3) - 1 : Math.floor(rand() * 6);
    return unit.repeat(Math.max(0, n));
  };
  for (let i = 0; i < 300; i++) {
    const draft = { title: gen(80), body: gen(5000), pinned: rand() < 0.5, eventId: null };
    const { s, c } = seeded();
    const add = Notes.addNote(s, { tripId: 1, title: draft.title, body: draft.body, pinned: draft.pinned, eventId: null }, c);
    const check = S.checkDraft(draft);
    assert.equal(check.canSave, add.ok, JSON.stringify(draft));
    assert.deepEqual(check.issues.map((x) => x.code), add.ok ? [] : codes(add), JSON.stringify(draft));
    if (!add.ok) assert.deepEqual(check.issues, add.issues);
    const base = Notes.addNote(s, { tripId: 1, title: 'base' }, c).state;
    const upd = Notes.updateNote(base, base.notes[0].id, { title: draft.title, body: draft.body, pinned: draft.pinned, eventId: null }, c);
    assert.equal(upd.ok, check.canSave);
  }
  // 巨大な入力でも固まらない
  assert.equal(S.checkDraft({ title: 'a', body: 'x'.repeat(2_000_000), pinned: false, eventId: null }).canSave, false);
});

test('保存ボタンを押せる条件：書ける・保存中でない・入力が通る・（編集の時）何か変えた', () => {
  const d = { title: 't', body: '', pinned: false, eventId: null };
  const orig = { ...d };
  const can = (o) => S.canSubmitDraft({ editable: true, saving: false, draft: d, original: null, ...o });
  assert.equal(can({}), true);
  assert.equal(can({ editable: false }), false, '見るだけ');
  assert.equal(can({ saving: true }), false, '保存中の連打');
  assert.equal(can({ draft: { ...d, title: ' ' } }), false);
  assert.equal(can({ original: orig }), false, '変えていない');
  assert.equal(can({ original: orig, draft: { ...d, body: 'x' } }), true);
  assert.equal(can({ original: orig, draft: { ...d, pinned: true } }), true);
  assert.equal(can({ original: orig, draft: { ...d, eventId: 'ev1' } }), true);
  assert.equal(S.sameDraft(d, { ...d }), true);
});

test('結びつけられる予定：その旅行の生きている予定を開始の順に。日付は現地の壁時計のまま', () => {
  const mk = (id, tripId, startsLocal, title, deletedAt = null) => ({ id, tripId, startsLocal, title, deletedAt });
  const ev = [mk('b', 1, '2026-12-21T09:00', 'B'), mk('a', 1, '2026-12-20T23:30', 'A'), mk('x', 2, '2026-12-19T10:00', 'X'), mk('d', 1, '2026-12-18T10:00', 'D', 'gone'), mk('allday', 1, '2026-12-20', 'AD')];
  const got = S.eventChoices(ev, 1);
  assert.deepEqual(got.map((e) => e.id), ['allday', 'a', 'b']);
  assert.deepEqual([got[1].month, got[1].day, got[1].weekday], [12, 20, 0]); // 2026-12-20 は日曜
});

test('削除の確認：メモに付いた生きている添付の数（0 の時は出さない）', () => {
  const c = clock();
  let { s } = seeded(c);
  s = Notes.addNote(s, { tripId: 1, title: 'N' }, c).state;
  const id = s.notes[0].id;
  const add = (owner, relPath) => Attachments.addAttachment(s, { tripId: 1, owner, kind: 'image', title: 'p', relPath, mime: 'image/jpeg', byteSize: 10 }, c);
  assert.equal(S.liveAttachmentCount(s.attachments, id), 0);
  let r = add({ type: 'note', id }, 'attachments/a.jpg'); s = r.state;
  r = add({ type: 'note', id }, 'attachments/b.jpg'); s = r.state;
  r = add({ type: 'event', id: 'ev1' }, 'attachments/c.jpg'); s = r.state;
  assert.equal(S.liveAttachmentCount(s.attachments, id), 2, '他の持ち主の添付は数えない');
  const del = Notes.deleteNote(s, id, c);
  assert.deepEqual([...del.value.removedAttachmentPaths].sort(), ['attachments/a.jpg', 'attachments/b.jpg']);
  assert.equal(S.liveAttachmentCount(del.state.attachments, id), 0);
});

// ─── 操作の包み（store の apply が受ける形） ────────────────────────────────────────────

test('issue code と辞書の対応：core が返しうる note.* の全 code（ソースから拾う）と sort.targetNotFound が、全13言語の辞書にあるキーへ対応する', () => {
  const v2src = fs.readFileSync(new URL('./proplus-v2-core.ts', import.meta.url), 'utf8');
  const coreSrc = fs.readFileSync(new URL('./proplus-notes-core.ts', import.meta.url), 'utf8');
  const declared = new Set(v2src.match(/'note\.[A-Za-z]+'/g).map((x) => x.slice(1, -1)));
  const used = new Set(coreSrc.match(/'(?:note|sort)\.[A-Za-z]+'/g).map((x) => x.slice(1, -1)));
  assert.ok(declared.has('note.idDuplicate') && used.has('note.idDuplicate'));
  for (const code of [...declared, ...used]) {
    assert.ok(Object.hasOwn(O.NOTE_ISSUE_KEYS, code), `${code} に対応するキーが無い`);
  }
  for (const [code, key] of Object.entries(O.NOTE_ISSUE_KEYS)) {
    for (const lang of APP_LANGUAGES) {
      assert.ok(Object.hasOwn(DICTIONARIES[lang], key), `${lang} に ${key}（${code}）が無い`);
    }
  }
  // 文に入れる数（上限）の補間名が全言語で max
  for (const key of ['proplus.notes.error.titleTooLong', 'proplus.notes.error.bodyTooLong']) {
    for (const lang of APP_LANGUAGES) assert.deepEqual(placeholdersOf(DICTIONARIES[lang][key]), ['max'], `${lang} ${key}`);
  }
  // note.* は proplus.notes.error.<名前>
  for (const code of declared) assert.equal(O.NOTE_ISSUE_KEYS[code], `proplus.notes.error.${code.split('.')[1]}`);
});

test('操作の包み：失敗は ctx.t で作った文（上限の数つき）、知らない code は一般の失敗の文。成功は state・value を返す', () => {
  const { s, c } = seeded();
  const ctx = { ...c, t: tJa };
  const bad = O.noteOps.add({ tripId: 1, title: ' ' })(s, ctx);
  assert.deepEqual(bad, { ok: false, errors: [tJa('proplus.notes.error.titleRequired')] });
  const long = O.noteOps.add({ tripId: 1, title: 'a'.repeat(81), body: 'x'.repeat(5001) })(s, ctx);
  assert.deepEqual(long.errors, [tJa('proplus.notes.error.titleTooLong', { max: 80 }), tJa('proplus.notes.error.bodyTooLong', { max: 5000 })]);
  assert.ok(long.errors[0].includes('80') && long.errors[1].includes('5000'));
  const nf = O.noteOps.update('nope', { title: 'x' })(s, ctx);
  assert.deepEqual(nf.errors, [tJa('proplus.notes.error.notFound')]);
  assert.deepEqual(O.noteOps.remove('nope')(s, ctx).errors, [tJa('proplus.notes.error.notFound')]);
  assert.deepEqual(O.noteOps.move('nope', null)(s, ctx).errors, [tJa('proplus.notes.error.notFound')]);
  const ev = O.noteOps.add({ tripId: 1, title: 'x', eventId: 'ghost' })(s, ctx);
  assert.deepEqual(ev.errors, [tJa('proplus.notes.error.eventNotFound')]);
  const trip = O.noteOps.add({ tripId: Number.NaN, title: 'x' })(s, ctx);
  assert.deepEqual(trip.errors, [tJa('proplus.notes.error.tripInvalid')]);
  const dup = O.noteOps.add({ tripId: 1, title: 'x' })(s, { ...ctx, newId: () => 'same' });
  assert.equal(dup.ok, true);
  const dup2 = O.noteOps.add({ tripId: 1, title: 'y' })(dup.state, { ...ctx, newId: () => 'same' });
  assert.deepEqual(dup2.errors, [tJa('proplus.notes.error.idDuplicate')], 'note.idDuplicate が辞書の文になる');
  assert.equal(O.noteIssueMessage({ code: 'list.titleRequired' }, tJa), tJa('proplus.error.saveFailed'));
  const ok = O.noteOps.add({ tripId: 1, title: ' 題名 ', body: 'b', pinned: true })(s, ctx);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.title, '題名');
  assert.equal(ok.state.notes.length, 1);
});

test('メモの削除は removedAttachmentPaths を渡す（apply が保存できた後で添付のファイルを消す：INV-17）。入力を書き換えない', () => {
  const c = clock();
  let { s } = seeded(c);
  s = Notes.addNote(s, { tripId: 1, title: 'N' }, c).state;
  const id = s.notes[0].id;
  s = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'note', id }, kind: 'pdf', title: 'p', relPath: 'attachments/n1.pdf', mime: 'application/pdf', byteSize: 5 }, c).state;
  deepFreeze(s);
  const r = O.noteOps.remove(id)(s, { ...c, t: tJa });
  assert.equal(r.ok, true);
  assert.deepEqual(r.removedAttachmentPaths, ['attachments/n1.pdf']);
  assert.equal(r.state.notes[0].deletedAt !== null, true);
  assert.equal(r.state.attachments[0].deletedAt !== null, true);
  assert.equal(S.liveAttachmentCount(r.state.attachments, id), 0);
});

// ─── store の入口との結び目（本物の engine に偽のファイルを付けて） ──────────────────────────

const L = C.makeNativeLayout('file:///doc/');
const MAIN = L.v2.main;

function mkEngine(env, files = {}) {
  for (const [p, text] of Object.entries(files)) env.put(p, text);
  let n = 0;
  return E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
}

const savedNotes = (env) => JSON.parse(env.files.get(MAIN).text).notes;

test('engine：full × 空 で追加→保存。更新・固定・並べ替え・削除（添付のファイルの削除つき）が保存まで通り、見るだけ・案内・非公開は op を呼ばず何も書かない', async () => {
  const env = createFakeEnv();
  const engine = mkEngine(env);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'empty');
  engine.setAccess('full');
  const add = await engine.apply(O.noteOps.add({ tripId: 1, title: '予約', body: 'ABC' }));
  assert.equal(add.ok, true);
  assert.equal(engine.getState().loadStatus.status, 'ok');
  const id = add.value.id;
  assert.equal(savedNotes(env).length, 1);
  const pin = await engine.apply(O.noteOps.update(id, { pinned: true, eventId: null }));
  assert.equal(pin.ok, true);
  assert.equal(savedNotes(env)[0].pinned, true);
  const second = await engine.apply(O.noteOps.add({ tripId: 1, title: '2つ目' }));
  assert.deepEqual(S.buildNoteRows(engine.getState().data, 1).map((r) => r.note.title), ['予約', '2つ目']);
  const mv = await engine.apply(O.noteOps.move(second.value.id, null));
  assert.equal(mv.ok, true);
  // 添付を持つメモを消す → 保存の後でファイルを消す
  const att = await engine.addAttachmentFile({ kind: 'url', tripId: 1, owner: { type: 'note', id }, title: 'u', url: 'https://example.com/a' });
  assert.equal(att.ok, true);
  const del = await engine.apply(O.noteOps.remove(id));
  assert.equal(del.ok, true);
  assert.equal(savedNotes(env).find((n) => n.id === id).deletedAt !== null, true, '論理削除で行は残る');
  assert.equal(S.liveAttachmentCount(engine.getState().data.attachments, id), 0);

  // 権限が full でない／読み込めない時は、op を呼ばず保存のファイルに触れない
  const snapshot = JSON.stringify(env.snapshot());
  for (const access of ['hidden', 'upsell', 'read_only']) {
    engine.setAccess(access);
    let called = 0;
    const r = await engine.apply((st, ctx) => { called++; return O.noteOps.add({ tripId: 1, title: 'x' })(st, ctx); });
    assert.equal(called, 0, access);
    assert.deepEqual(r, { ok: false, errors: [tJa('proplus.error.readOnly')] }, access);
    assert.equal(JSON.stringify(env.snapshot()), snapshot, access);
  }
});

test('engine：blocked・読み込み中は notLoaded。保存に失敗したら状態を戻して理由を返す（画面は入力を残して、成功と見せない）', async () => {
  const bad = createFakeEnv();
  const e1 = mkEngine(bad, { [MAIN]: '{broken' });
  await e1.load();
  e1.setAccess('full');
  assert.equal(e1.getState().loadStatus.status, 'blocked');
  let called = 0;
  const r = await e1.apply((st, ctx) => { called++; return O.noteOps.add({ tripId: 1, title: 'x' })(st, ctx); });
  assert.equal(called, 0);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.error.notLoaded')] });
  const loading = mkEngine(createFakeEnv());
  loading.setAccess('full');
  assert.deepEqual(await loading.apply(O.noteOps.add({ tripId: 1, title: 'x' })), { ok: false, errors: [tJa('proplus.error.notLoaded')] });

  const env = createFakeEnv();
  const engine = mkEngine(env);
  await engine.load();
  engine.setAccess('full');
  const first = await engine.apply(O.noteOps.add({ tripId: 1, title: '最初' }));
  assert.equal(first.ok, true);
  const before = engine.getState().data;
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  const fail = await engine.apply(O.noteOps.add({ tripId: 1, title: '失敗する' }));
  assert.deepEqual(fail, { ok: false, errors: [tJa('proplus.error.saveFailed')] });
  assert.equal(engine.getState().data, before, '保存に失敗したら状態は元のまま');
  assert.equal(savedNotes(env).length, 1);
  // 入力の誤りは保存まで進まず、理由の文を返す
  const bad2 = await engine.apply(O.noteOps.add({ tripId: 1, title: '' }));
  assert.deepEqual(bad2, { ok: false, errors: [tJa('proplus.notes.error.titleRequired')] });
});

// ─── 静的：画面の薄さ・入口・辞書 ────────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const SCREENS = { notes: read('../../app/proplus/notes.tsx'), edit: read('../../app/proplus/notes-edit.tsx') };
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

test('静的：画面は DB・課金・添付・リマインダー・検索・リストを持たず、maxLength を使わない（access の使い方・結果の読み方は notes-screen-view.test.mjs）', () => {
  for (const [name, raw] of Object.entries(SCREENS)) {
    const src = stripComments(raw);
    assert.equal(/@\/db\b|purchases|revenuecat|feature-flags|@\/lib\/fx|\/currencies/i.test(src), false, `${name}: 触れない領域`);
    // 添付は「削除の確認に件数を出す」読み取り（設計書 D-28）だけ。足す・消す・開く機能は持たない
    // PP-07 U4：添付の一覧を開く入口（`AttachmentEntry`）と一覧の行の印（`attachmentRowPart`）も読むだけ
    const bare = src.replace(/liveAttachmentCount|data\.attachments|bodyAttachments|useLocalSearchParams|attachment-owner-core|attachmentRowPart|attachment-entry|AttachmentEntry/g, '');
    assert.equal(/attachment|reminder|search|\blistItems?\b|packing|shopping/i.test(bare), false, `${name}: 他の単位の機能を作らない`);
    assert.equal(/maxLength/.test(src), false, `${name}: maxLength は UTF-16 で数える。コードポイントの検査を使う`);
  }
  assert.match(SCREENS.notes, /resolveNotesScreen/);
  assert.match(SCREENS.edit, /resolveNoteEdit/);
});

test('静的：画面で使う proplus.notes.* のキーが、全13言語の辞書にある（辞書の外に文言を書かない）', () => {
  const files = [SCREENS.notes, SCREENS.edit, read('./notes-screen-core.ts'), read('./notes-ops-core.ts'), read('./trip-hub-screen-core.ts'), read('../../app/proplus/_layout.tsx')];
  const used = new Set();
  for (const f of files) for (const m of stripComments(f).matchAll(/'(proplus\.notes\.[A-Za-z0-9.]+)'/g)) used.add(m[1]);
  assert.ok(used.size >= 25, `使うキーが少なすぎる: ${used.size}`);
  for (const key of used) for (const lang of APP_LANGUAGES) assert.ok(Object.hasOwn(DICTIONARIES[lang], key), `${lang} に ${key} が無い`);
  // 辞書の W-14 の区切りの下の proplus.notes.* が、使われている（未使用の文言を残さない）か、issue の対応表にある
  const mapped = new Set(Object.values(O.NOTE_ISSUE_KEYS));
  const dictKeys = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('proplus.notes.'));
  for (const k of dictKeys) assert.ok(used.has(k) || mapped.has(k), `未使用のキー ${k}`);
});

test('静的：画面の登録（_layout）と入口（旅行タブとしおりに1行）。下タブを足さない', () => {
  const layout = read('../../app/proplus/_layout.tsx');
  assert.match(layout, /Stack\.Screen name="notes" /);
  assert.match(layout, /Stack\.Screen name="notes-edit" /);
  const rows = read('./trip-hub-screen-core.ts');
  assert.equal(rows.split("case 'notes': return row('proplus.notes.title', t('proplus.notes.home.count', { count: s.notes }));").length - 1, 1, '入口は1行');
  assert.equal((read('../trip-records-entry-core.ts').match(/pathname: '\/proplus\/notes'/g) ?? []).length, 1);
  assert.equal(fs.existsSync(new URL('../../app/(tabs)/notes.tsx', import.meta.url)), false);
});

test('applyReloadPatch：読み直しを入れる時に直していたら、下書きはそのまま', () => {
  const original = { title: 'a', body: 'b', pinned: false, eventId: null };
  const next = { ...original, body: 'b2' };
  const dirty = { ...original, title: '直しかけ' };
  assert.equal(S.applyReloadPatch({ ...original }, original, next), next);
  assert.equal(S.applyReloadPatch(dirty, original, next), dirty);
  assert.equal(S.applyReloadPatch(dirty, null, next), dirty);
});

test('reloadedDraft：下書きが今の保存済みと同じなら、開いた時の値もそこへそろえる（1 回で止まる）', () => {
  const original = { title: 'a', body: 'b', pinned: false, eventId: null };
  const stored = { ...original, body: '直した' };
  const i = { mode: 'edit', editable: true, busy: false, original, draft: { ...stored }, stored };
  assert.equal(reloadedDraft(i), stored);
  assert.equal(S.applyReloadPatch(i.draft, original, stored), i.draft, '下書きは変えない');
  assert.equal(reloadedDraft({ ...i, original: stored }), null, 'そろえた後は何もしない');
  assert.equal(reloadedDraft({ ...i, busy: true }), null);
});

test('reloadedDraft：何も直していない下書きだけ、変わった保存済みの値へ読み直す', () => {
  const original = { title: 'a', body: 'b', pinned: false, eventId: 'e1' };
  const changed = { ...original, body: 'b2' };
  const drafts = { clean: { ...original }, dirty: { ...original, title: '直しかけ' } };
  const stored = { same: { ...original }, changed, unlinked: { ...original, eventId: null }, gone: null };
  const base = { mode: 'edit', editable: true, busy: false, original };
  for (const [d, draft] of Object.entries(drafts)) {
    for (const [s, value] of Object.entries(stored)) {
      for (const busy of [false, true]) {
        const want = !busy && d === 'clean' && (s === 'changed' || s === 'unlinked') ? value : null;
        assert.deepEqual(reloadedDraft({ ...base, busy, draft, stored: value }), want, `${d} ${s} busy=${busy}`);
      }
    }
  }
  const clean = { ...base, draft: drafts.clean, stored: changed };
  assert.equal(reloadedDraft({ ...clean, mode: 'create' }), null, '追加の画面');
  assert.equal(reloadedDraft({ ...clean, editable: false }), null, '見るだけ');
  assert.equal(reloadedDraft({ ...clean, original: null }), null, '開いた時の値が無い');
});
