/**
 * PP-04 メモの画面（W-14）の「画面から出した判断」：一覧の見せ方（行ごとの操作の出し分け）・編集の部品の出し分け・保存の入力・
 * 削除の保存の失敗で理由が残ること・保存の結果が分からない間の止め方・辞書の文言・画面の静的な決まり。
 * W-14 の独立検品（中①・中②・小1〜小10）。期待の表はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Notes, rng, seeded } from './proplus-v2-fixtures.mjs';
import { accessMisuse, readsResultOk, stripComments } from './proplus-static-sources.mjs';

const S = await import('./notes-screen-core.ts');
const O = await import('./notes-ops-core.ts');
const F = await import('./screen-flow-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, placeholdersOf, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const ALL = S.NOTE_ACTIONS_ALL;
const NONE = S.NOTE_ACTIONS_NONE;

function ctxOf(c) { return { ...c, t: tJa }; }

/** 旅行1に、題名・固定・予定の結びつきを指定したメモを足した状態 */
function build(specs, { tripId = 1 } = {}) {
  const c = clock();
  let { s } = seeded(c);
  for (const sp of specs) {
    const r = Notes.addNote(s, { tripId, ...sp }, c);
    assert.equal(r.ok, true, JSON.stringify(sp));
    s = r.state;
  }
  return { s, c };
}
const idOf = (s, title) => s.notes.find((n) => n.title === title).id;
const titles = (view) => view.items.map((i) => i.row.note.title);

// ─── 一覧の見せ方：行ごとの操作は権限で出し分ける・使用中の旅行のメモだけ・並べ替えの計画は core と同じ ──────────────

test('一覧：権限が無ければ（見るだけ・案内・読み込めない）固定・上へ・下へ・追加は1つも出ない。操作が出るのは full × (ok・empty) だけ', () => {
  const { s } = build([{ title: 'a' }, { title: 'b', pinned: true }, { title: 'c' }]);
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) for (const loadStatus of [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }]) {
    const screen = S.resolveNotesScreen({ access, loadStatus, deleteIncomplete: false, saveUnknown: false, tripId: 1 });
    if (screen.kind !== 'ready') continue;
    const view = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: screen.actions });
    const any = view.showAdd || view.items.some((i) => i.pin !== null || i.up !== null || i.down !== null);
    assert.equal(any, screen.editable, `${access}/${loadStatus.status}`);
    assert.equal(titles(view).length, 3, '見るだけでも中身は読める');
  }
  // 見るだけの明示：1行も操作が無い
  const ro = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: NONE });
  assert.deepEqual(ro.items.map((i) => [i.pin, i.up, i.down]), [[null, null, null], [null, null, null], [null, null, null]]);
  assert.equal(ro.showAdd, false);
  // 権限があれば、組の端以外は出る（b は固定の1つだけ：上下とも出ない／a・c は固定でない組の2つ）
  const full = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: ALL });
  assert.deepEqual(titles(full), ['b', 'a', 'c']);
  assert.deepEqual(full.items.map((i) => [i.up !== null, i.down !== null]), [[false, false], [false, true], [true, false]]);
  assert.ok(full.items.every((i) => i.pin !== null));
});

test('一覧：権限は操作ごとに効く（pin だけ・move だけ許した actions でも、許していない操作は出ない）', () => {
  const { s } = build([{ title: 'a' }, { title: 'b' }]);
  const pinOnly = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: { ...NONE, pin: true } });
  assert.ok(pinOnly.items.every((i) => i.pin !== null && i.up === null && i.down === null));
  const moveOnly = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: { ...NONE, move: true } });
  assert.ok(moveOnly.items.every((i) => i.pin === null));
  assert.equal(moveOnly.items.filter((i) => i.up !== null || i.down !== null).length, 2);
});

test('一覧：使用中の旅行のメモだけ（他の旅行・削除済みは、行にも件数にも出ない）', () => {
  const c = clock();
  let { s } = seeded(c);
  for (const [tripId, title] of [[1, 'one-a'], [2, 'two-a'], [1, 'one-b'], [2, 'two-b'], [3, 'three']]) s = Notes.addNote(s, { tripId, title }, c).state;
  s = Notes.deleteNote(s, idOf(s, 'one-b'), c).state;
  const v1 = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: ALL });
  assert.deepEqual(titles(v1), ['one-a']);
  assert.deepEqual(v1.counts, { all: 1, linked: 0, unlinked: 1 });
  assert.deepEqual(v1.rows.map((r) => r.note.title), ['one-a']);
  const v2 = S.buildNotesListView({ state: s, tripId: 2, filter: 'all', actions: ALL });
  assert.deepEqual(titles(v2), ['two-a', 'two-b']);
  // 並べ替えの計画も、その旅行のメモだけで作る（別の旅行のメモを afterId にしない）
  const ids2 = new Set(v2.rows.map((r) => r.note.id));
  for (const i of v2.items) for (const plan of [i.up, i.down]) if (plan && plan.afterId !== null) assert.ok(ids2.has(plan.afterId));
  const v3 = S.buildNotesListView({ state: s, tripId: 9, filter: 'all', actions: ALL });
  assert.deepEqual(v3.items, []);
  assert.equal(v3.empty, 'invite');
});

test('一覧：空の見せ方（書ける時は追加を促し、見るだけの時は「ありません」だけ）。メモがあれば出さない。絞り込みで0件は別', () => {
  const none = build([]).s;
  assert.equal(S.buildNotesListView({ state: none, tripId: 1, filter: 'all', actions: ALL }).empty, 'invite');
  assert.equal(S.buildNotesListView({ state: none, tripId: 1, filter: 'all', actions: NONE }).empty, 'plain');
  const some = build([{ title: 'a' }]).s;
  const v = S.buildNotesListView({ state: some, tripId: 1, filter: 'linked', actions: ALL });
  assert.equal(v.empty, null);
  assert.equal(v.filterEmpty, true, 'メモはあるが、予定のメモは0件');
  assert.equal(S.buildNotesListView({ state: some, tripId: 1, filter: 'all', actions: ALL }).filterEmpty, false);
  assert.equal(S.buildNotesListView({ state: none, tripId: 1, filter: 'linked', actions: ALL }).filterEmpty, false, 'メモが無い時は空の見せ方の方');
});

test('一覧：絞り込みのチップ（名前のキー・件数・選択中）は辞書の1つのキーで文にする（辞書の外で連ねない）', () => {
  const { s } = build([{ title: 'a', eventId: 'ev1' }, { title: 'b' }, { title: 'c' }]);
  const v = S.buildNotesListView({ state: s, tripId: 1, filter: 'unlinked', actions: ALL });
  assert.deepEqual(v.filters, [
    { filter: 'all', label: 'proplus.notes.filter.all', count: 3, selected: false },
    { filter: 'linked', label: 'proplus.notes.filter.linked', count: 1, selected: false },
    { filter: 'unlinked', label: 'proplus.notes.filter.unlinked', count: 2, selected: true },
  ]);
  assert.deepEqual(titles(v), ['b', 'c']);
  // 文の組み立て（ja）
  assert.equal(tJa('proplus.notes.filter.chip', { label: tJa(v.filters[1].label), count: 1 }), '予定のメモ（1）');
});

test('一覧：固定の表示（今の状態で、ラベルと読み上げのキーが切り替わる）', () => {
  const { s } = build([{ title: 'a', pinned: true }, { title: 'b' }]);
  const v = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: ALL });
  assert.deepEqual(v.items[0].pin, { pinned: true, label: 'proplus.notes.action.unpin', a11y: 'proplus.notes.a11y.unpin' });
  assert.deepEqual(v.items[1].pin, { pinned: false, label: 'proplus.notes.action.pin', a11y: 'proplus.notes.a11y.pin' });
});

test('一覧：並べ替えの計画は、計画を実際に当てると「見えている順で、同じ組の隣と入れ替わる」（乱数の固定・絞り込み・予定の結びつき。引数の入れ替えを見つける）', () => {
  const rand = rng(20261204);
  for (let round = 0; round < 60; round++) {
    const specs = [];
    const n = 3 + Math.floor(rand() * 6);
    for (let i = 0; i < n; i++) specs.push({ title: `n${i}`, pinned: rand() < 0.4, eventId: rand() < 0.5 ? 'ev1' : null });
    let { s, c } = build(specs);
    // 並びの値を散らす（途中で何度か動かす）
    for (let k = 0; k < 4; k++) {
      const pick = s.notes[Math.floor(rand() * s.notes.length)];
      const view = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: ALL });
      const item = view.items.find((i) => i.row.note.id === pick.id);
      const plan = rand() < 0.5 ? item.up : item.down;
      if (plan) s = O.buildMoveOp(plan)(s, ctxOf(c)).state;
    }
    for (const filter of ['all', 'linked', 'unlinked']) {
      const view = S.buildNotesListView({ state: s, tripId: 1, filter, actions: ALL });
      const order = titles(view);
      for (const item of view.items) {
        const group = view.items.filter((i) => i.row.note.pinned === item.row.note.pinned).map((i) => i.row.note.title);
        const at = group.indexOf(item.row.note.title);
        for (const [dir, plan, delta] of [['up', item.up, -1], ['down', item.down, 1]]) {
          const neighbour = group[at + delta];
          assert.equal(plan !== null, neighbour !== undefined, `${filter} ${item.row.note.title} ${dir}`);
          if (!plan) continue;
          const after = O.buildMoveOp(plan)(s, ctxOf(c)); // 画面が使う操作（計画の afterId をそのまま渡す）
          assert.equal(after.ok, true);
          const next = titles(S.buildNotesListView({ state: after.state, tripId: 1, filter, actions: ALL }));
          const want = [...order];
          const i1 = want.indexOf(item.row.note.title);
          const i2 = want.indexOf(neighbour);
          [want[i1], want[i2]] = [want[i2], want[i1]];
          assert.deepEqual(next, want, `${filter} ${item.row.note.title} ${dir}`);
        }
      }
    }
  }
});

test('一覧：押せる範囲を広げる量は、見た目の約31ptと合わせて44pt以上になる', () => {
  const h = S.NOTE_ACTION_HIT_SLOP;
  assert.ok(31 + h.top + h.bottom >= 44, '縦');
  assert.ok(h.left >= 0 && h.right >= 0);
});

// ─── 編集の部品：権限・保存中で出し分ける ─────────────────────────────────────────────────

test('編集の部品（全組）：触れる・文字として出す・保存・削除・文字数は、権限（actions）と保存中だけで決まる', () => {
  const orig = { title: 't', body: 'b', pinned: false, eventId: null };
  for (const mode of ['create', 'edit']) for (const editable of [false, true]) for (const busy of [false, true]) for (const changed of [false, true]) {
    const actions = editable ? ALL : NONE;
    const draft = changed ? { ...orig, body: 'bb' } : orig;
    const ctl = S.noteFormControls({ mode, editable, actions, busy, draft, original: mode === 'edit' ? orig : null });
    const label = `${mode}/${editable}/${busy}/${changed}`;
    assert.equal(ctl.fieldsEditable, editable, label);
    // 追加で書けないのは、契約が切れて残した下書きだけ：欄を畳まない
    assert.equal(ctl.asText, mode === 'edit' && !editable, label);
    assert.equal(ctl.showCounters, editable, label);
    assert.equal(ctl.showSave, editable, label);
    assert.equal(ctl.saveEnabled, editable && !busy && (mode === 'create' || changed), label);
    assert.equal(ctl.saveLabel, mode === 'edit' ? 'common.save' : 'proplus.ui.add', label);
    assert.equal(ctl.showDelete, editable && mode === 'edit', label);
    assert.equal(ctl.deleteEnabled, !busy, label);
  }
  // 見るだけで本文が空なら、本文のブロックを出さない（見出しだけを残さない）。書ける時は空でも出す
  const empty = { ...orig, body: '' };
  assert.equal(S.noteFormControls({ mode: 'edit', editable: false, actions: NONE, busy: false, draft: empty, original: empty }).showBody, false);
  assert.equal(S.noteFormControls({ mode: 'edit', editable: false, actions: NONE, busy: false, draft: orig, original: orig }).showBody, true);
  assert.equal(S.noteFormControls({ mode: 'edit', editable: true, actions: ALL, busy: false, draft: empty, original: empty }).showBody, true);
});

test('下書きの変更：触れない時（見るだけ・保存の結果が分からない間）はどの部品からも値が変わらない', () => {
  const d = { title: 't', body: 'b', pinned: false, eventId: null };
  assert.deepEqual(S.applyDraftPatch(d, { title: 'x' }, true), { ...d, title: 'x' });
  assert.deepEqual(S.applyDraftPatch(d, { pinned: true, eventId: 'ev1' }, true), { ...d, pinned: true, eventId: 'ev1' });
  for (const patch of [{ title: 'x' }, { body: 'x' }, { pinned: true }, { eventId: 'ev1' }, { eventId: null }]) {
    assert.deepEqual(S.applyDraftPatch(d, patch, false), d, JSON.stringify(patch));
  }
  const frozen = deepFreeze({ ...d });
  S.applyDraftPatch(frozen, { title: 'y' }, true); // 入力を書き換えない
});

test('小7：編集中に結びつけた予定が消えたら、「予定に結びつけない」が選ばれた見た目になる（どれも選ばれていない見た目にしない）', () => {
  const choices = S.eventChoices(seeded().s.events, 1);
  assert.deepEqual(choices.map((c) => c.id), ['ev1']);
  assert.equal(S.selectedEventChoice('ev1', choices), 'ev1');
  assert.equal(S.selectedEventChoice(null, choices), null);
  assert.equal(S.selectedEventChoice('gone', choices), null, '消えた予定');
  assert.equal(S.selectedEventChoice('ev1', []), null, '予定が1件も無い');
  // 保存する eventId も同じ判断（消えた予定は null）
  const { s } = seeded();
  assert.equal(S.normalizeEventId('gone', s.events, 1), null);
  assert.equal(S.normalizeEventId('ev1', s.events, 1), 'ev1');
  assert.equal(S.normalizeEventId('ev1', s.events, 2), null, '別の旅行の予定は結びつけない');
});

test('小4：別の旅行のメモを開いた時は、そのメモの旅行の名前を出す（同じ旅行なら出さない。名前を引けなければ名前なし）', () => {
  const trips = [{ id: 1, name: 'パリ' }, { id: 2, name: 'ローマ' }, { id: 3, name: ' ' }];
  assert.equal(S.otherTripNotice({ formTripId: 1, activeTripId: 1, trips }), null);
  assert.deepEqual(S.otherTripNotice({ formTripId: 2, activeTripId: 1, trips }), { name: 'ローマ' });
  assert.deepEqual(S.otherTripNotice({ formTripId: 2, activeTripId: null, trips }), { name: 'ローマ' }, '使用中の旅行が無くても、別の旅行のメモ');
  assert.deepEqual(S.otherTripNotice({ formTripId: 9, activeTripId: 1, trips }), { name: null }, 'アーカイブ済みなど、一覧に無い旅行');
  assert.deepEqual(S.otherTripNotice({ formTripId: 3, activeTripId: 1, trips }), { name: null }, '空白だけの名前は名前としない');
  assert.deepEqual(S.otherTripNotice({ formTripId: 2, activeTripId: 1, trips: [] }), { name: null });
});

test('小5：追加の画面の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、固定した旅行のまま）', () => {
  assert.equal(S.pinOpenedTripId(null, 1), 1, '最初に決まった旅行');
  assert.equal(S.pinOpenedTripId(1, 2), 1, '後から変わっても固定');
  assert.equal(S.pinOpenedTripId(1, null), 1);
  assert.equal(S.pinOpenedTripId(null, null), null);
  // 固定した旅行へ保存される（フォームの旅行＝固定した旅行）
  const { s, c } = seeded();
  const op = O.buildSaveOp({ noteId: null, tripId: 1, draft: { title: 'n', body: '', pinned: false, eventId: null }, events: s.events });
  const r = op(s, ctxOf(c));
  assert.equal(r.ok, true);
  assert.equal(r.value.tripId, 1);
});

test('開いた時の下書き：編集はそのメモ（消えた予定の古い値は結びつけなし）・追加と、無いメモ・削除済みは null', () => {
  const { s, c } = build([{ title: 'a', body: 'B', pinned: true, eventId: 'ev1' }]);
  const id = s.notes[0].id;
  assert.deepEqual(S.openNoteDraft(id, s.notes, s.events), { title: 'a', body: 'B', pinned: true, eventId: 'ev1' });
  assert.equal(S.openNoteDraft(id, s.notes, []).eventId, null, '予定が消えた');
  assert.equal(S.openNoteDraft(null, s.notes, s.events), null);
  assert.equal(S.openNoteDraft('nope', s.notes, s.events), null);
  const dead = Notes.deleteNote(s, id, c).state;
  assert.equal(S.openNoteDraft(id, dead.notes, dead.events), null);
});

// ─── 編集の画面の状態：小3・保存の結果が分からない間・削除の保存の間 ─────────────────────────

const editBase = { deleteIncomplete: false, saveUnknown: false, deleting: false };

test('小3：旅行が未選択の時の案内の文は、書ける人にも見るだけの人にも同じ（H-X28 3-A で改め）。見るだけの人が追加の画面を直接開いたら、旅行の有無より先に denied', () => {
  // H-X28 3-A で期待を変えた：以前は書ける人にだけ「書けます」と言い分けた（pickTrip / .readOnly）。今は「進行中（使用中）の旅行がありません」の1つ
  //（権限の言い分けが要らなくなったので2キーは辞書から消した）。`editable` の判定（下の deepEqual）と denied の順は今まで通り
  assert.equal(S.noTripMessageKey(true), 'proplus.ui.noTrip.message');
  assert.equal(S.noTripMessageKey(false), 'proplus.ui.noTrip.message');
  for (const [access, editable] of [['full', true], ['read_only', false]]) {
    const list = S.resolveNotesScreen({ access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: null });
    assert.deepEqual(list, { kind: 'noTrip', editable }, access);
  }
  const create = (access) => S.resolveNoteEdit({ ...editBase, access, loadStatus: { status: 'ok' }, tripId: null, noteId: null, notes: [] });
  assert.deepEqual(create('read_only'), { kind: 'denied' }, '見るだけ × 旅行なし × 追加 → denied（noTrip にしない）');
  assert.deepEqual(create('full'), { kind: 'noTrip' });
  // 見るだけがメモを開く時は、旅行が無くてもメモの旅行で開ける（編集不可）
  const { s } = build([{ title: 'a' }]);
  const open = S.resolveNoteEdit({ ...editBase, access: 'read_only', loadStatus: { status: 'ok' }, tripId: null, noteId: s.notes[0].id, notes: s.notes });
  assert.deepEqual(open, { kind: 'form', mode: 'edit', tripId: 1, editable: false, actions: NONE, notice: null });
  // 日本語の文：書けない人に「書けます」と言わない（今は誰にも言わない1つの文）
  assert.doesNotMatch(tJa('proplus.ui.noTrip.message'), /書け/);
  assert.equal(tJa('proplus.ui.noTrip.message'), '進行中（使用中）の旅行がありません。');
});

test('保存の結果が分からない間（saveUnknown）は、書けない・理由の案内を出す。メモの中身は読める。追加の画面も入力欄は触れない', () => {
  const { s } = build([{ title: 'a' }]);
  const id = s.notes[0].id;
  const list = S.resolveNotesScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: true, tripId: 1 });
  assert.deepEqual(list, { kind: 'ready', tripId: 1, editable: false, actions: NONE, notice: 'saveUnknown' });
  const edit = S.resolveNoteEdit({ ...editBase, saveUnknown: true, access: 'full', loadStatus: { status: 'ok' }, tripId: 1, noteId: id, notes: s.notes });
  assert.deepEqual(edit, { kind: 'form', mode: 'edit', tripId: 1, editable: false, actions: NONE, notice: 'saveUnknown' });
  // 追加：書ける人には入力欄の無い空のフォームでなく、理由の案内だけ（writeBlocked）。見るだけの人は saveUnknown でも denied（書けない人に「保存を止めています」と案内しない）
  const create = S.resolveNoteEdit({ ...editBase, saveUnknown: true, access: 'full', loadStatus: { status: 'ok' }, tripId: 1, noteId: null, notes: s.notes });
  assert.deepEqual(create, { kind: 'writeBlocked', notice: 'saveUnknown' });
  const createNoTrip = S.resolveNoteEdit({ ...editBase, saveUnknown: true, access: 'full', loadStatus: { status: 'ok' }, tripId: null, noteId: null, notes: s.notes });
  assert.deepEqual(createNoTrip, { kind: 'writeBlocked', notice: 'saveUnknown' }, '旅行が無くても理由が先');
  for (const saveUnknown of [false, true]) {
    for (const tripId of [null, 1]) {
      assert.deepEqual(S.resolveNoteEdit({ ...editBase, saveUnknown, access: 'read_only', loadStatus: { status: 'ok' }, tripId, noteId: null, notes: s.notes }), { kind: 'denied' }, 'read_only の追加は denied');
    }
  }
  assert.equal(S.canEditNotes('full', { status: 'ok' }, false, true), false);
  assert.equal(S.canEditNotes('full', { status: 'ok' }, false, false), true);
  assert.equal(S.WRITE_NOTICE_KEYS.saveUnknown, 'proplus.notes.saveUnknown');
});

test('中①：削除を保存している間（deleting）は、メモが一度「無い」状態になってもフォームのまま。deleting でなければ、削除済みは notFound（別の端末で消えた時）', () => {
  const { s, c } = build([{ title: 'a' }]);
  const id = s.notes[0].id;
  const dead = Notes.deleteNote(s, id, c).state;
  const at = (notes, deleting, extra = {}) => S.resolveNoteEdit({ ...editBase, deleting, access: 'full', loadStatus: { status: 'ok' }, tripId: 1, noteId: id, notes, ...extra });
  assert.deepEqual(at(dead.notes, false), { kind: 'notFound' });
  assert.deepEqual(at(dead.notes, true), { kind: 'form', mode: 'edit', tripId: 1, editable: true, actions: ALL, notice: null }, '削除を保存している間');
  assert.deepEqual(at(s.notes, true), at(s.notes, false), '失敗して戻った後も同じフォーム');
  // 保つのは「同じメモ」だけ：別の id・存在しない id は保たない
  assert.deepEqual(S.resolveNoteEdit({ ...editBase, deleting: true, access: 'full', loadStatus: { status: 'ok' }, tripId: 1, noteId: 'other', notes: dead.notes }), { kind: 'notFound' });
  // 権限・読み込みは今の値で計算し直す（凍らせない）：削除の結果が分からなくなったら、書けないフォームになる
  assert.deepEqual(at(dead.notes, true, { saveUnknown: true }), { kind: 'form', mode: 'edit', tripId: 1, editable: false, actions: NONE, notice: 'saveUnknown' });
  assert.deepEqual(at(dead.notes, true, { loadStatus: { status: 'blocked', reason: 'read_error' } }), { kind: 'blocked', reason: 'read_error' });
});

// ─── 保存の入力：eventId を毎回明示する・別のメモを書き換えない ────────────────────────────────

test('保存の入力：古い eventId が残るメモも題名を直せる（core は eventId を渡さないと失敗する。画面の入力は毎回 eventId を持つ）', () => {
  const { s, c } = build([{ title: 'a', eventId: 'ev1' }, { title: 'other' }]);
  const id = idOf(s, 'a');
  // 予定を消す（D-28：メモは残り、eventId は外れる）。ここでは古い値が残った状態を作る
  const stale = { ...s, events: s.events.map((e) => ({ ...e, deletedAt: '2026-12-02T00:00:00.000Z' })) };
  const bare = Notes.updateNote(stale, id, { title: 'x' }, ctxOf(c));
  assert.equal(bare.ok, false, '渡さないと core は消えた予定を検査して失敗する');
  const draft = { title: 'b', body: '', pinned: false, eventId: 'ev1' };
  const r = O.buildSaveOp({ noteId: id, tripId: 1, draft, events: stale.events })(stale, ctxOf(c));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.value.title, 'b');
  assert.equal(r.value.eventId, null, '消えた予定は結びつけなしにして保存する');
  // 生きている予定はそのまま結びつく
  const live = O.buildSaveOp({ noteId: id, tripId: 1, draft, events: s.events })(s, ctxOf(c));
  assert.equal(live.value.eventId, 'ev1');
  // 別の旅行の予定は結びつけない
  const wrongTrip = O.buildSaveOp({ noteId: id, tripId: 2, draft, events: s.events })(s, ctxOf(c));
  assert.equal(wrongTrip.ok === false || wrongTrip.value.eventId === null, true);
});

test('固定の切り替え：古い eventId が残るメモでも通り、題名・本文は変えない。eventId は毎回渡す', () => {
  const { s, c } = build([{ title: 'a', body: 'B', eventId: 'ev1' }]);
  const note = s.notes[0];
  const stale = { ...s, events: s.events.map((e) => ({ ...e, deletedAt: 'x' })) };
  const r = O.buildPinOp(note, stale.events)(stale, ctxOf(c));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual([r.value.pinned, r.value.title, r.value.body, r.value.eventId], [true, 'a', 'B', null]);
  const live = O.buildPinOp(note, s.events)(s, ctxOf(c));
  assert.equal(live.value.eventId, 'ev1');
  // 型：update の入力は eventId が必須（渡し忘れを型で止める）
  const src = fs.readFileSync(new URL('./notes-ops-core.ts', import.meta.url), 'utf8');
  assert.match(src, /eventId: string \| null \}/);
});

test('小6：保存・固定・並べ替え・削除は、指したメモだけを変える（2件以上のメモで、ほかのメモは同じ値のまま）', () => {
  const { s, c } = build([{ title: 'A', body: 'a' }, { title: 'B', body: 'b' }, { title: 'C', body: 'c', pinned: true }]);
  const idB = idOf(s, 'B');
  const others = (st, id) => st.notes.filter((n) => n.id !== id);
  const save = O.buildSaveOp({ noteId: idB, tripId: 1, draft: { title: 'B2', body: 'bb', pinned: true, eventId: 'ev1' }, events: s.events })(s, ctxOf(c));
  assert.equal(save.ok, true);
  assert.deepEqual(others(save.state, idB), others(s, idB), '保存でほかのメモは変わらない');
  assert.deepEqual(save.state.notes.find((n) => n.id === idB).title, 'B2');
  const pin = O.buildPinOp(s.notes.find((n) => n.id === idB), s.events)(s, ctxOf(c));
  assert.deepEqual(others(pin.state, idB), others(s, idB));
  assert.equal(pin.state.notes.find((n) => n.id === idB).pinned, true);
  const view = S.buildNotesListView({ state: s, tripId: 1, filter: 'all', actions: ALL });
  const upB = view.items.find((i) => i.row.note.id === idB).up;
  const mv = O.buildMoveOp(upB)(s, ctxOf(c));
  assert.equal(mv.ok, true);
  assert.deepEqual(others(mv.state, idB).map((n) => [n.id, n.title, n.body, n.pinned]), others(s, idB).map((n) => [n.id, n.title, n.body, n.pinned]));
  const rm = O.buildRemoveOp(idB)(s, ctxOf(c));
  assert.equal(rm.ok, true);
  assert.deepEqual(others(rm.state, idB), others(s, idB));
  assert.notEqual(rm.state.notes.find((n) => n.id === idB).deletedAt, null);
});

test('小6：メモの添付の数は、持ち主の種類が note のものだけを数える（同じ id の別の持ち主・削除済みは数えない）', () => {
  const { s, c } = build([{ title: 'N' }]);
  const id = s.notes[0].id;
  const add = (st, owner, relPath) => Attachments.addAttachment(st, { tripId: 1, owner, kind: 'image', title: 'p', relPath, mime: 'image/jpeg', byteSize: 10 }, c).state;
  let st = s;
  st = add(st, { type: 'note', id }, 'attachments/n1.jpg');
  st = add(st, { type: 'event', id: 'ev1' }, 'attachments/e1.jpg');
  // メモと同じ id を持つ別の種類の持ち主（予定・リストの項目）の添付。持ち主の種類を見なければ、メモの添付に数えてしまう
  const sameId = (type, relPath) => ({ ...st.attachments[1], id: `att-${type}`, relPath, owner: { type, id } });
  st = { ...st, attachments: [...st.attachments, sameId('event', 'attachments/e2.jpg'), sameId('listItem', 'attachments/l1.jpg'), { ...st.attachments[0], id: 'att-other', relPath: 'attachments/n2.jpg', owner: { type: 'note', id: 'other-note' } }] };
  assert.equal(S.liveAttachmentCount(st.attachments, id), 1, 'note の持ち主だけ');
  const withDeleted = { ...st, attachments: st.attachments.map((a) => (a.owner.type === 'note' && a.owner.id === id ? { ...a, deletedAt: '2026-12-02T00:00:00.000Z' } : a)) };
  assert.equal(S.liveAttachmentCount(withDeleted.attachments, id), 0, '削除済みは数えない');
});

// ─── 本物の engine で：削除の保存の失敗（中①）・保存の結果が分からない間・二重の保存 ───────────────────────

const L = C.makeNativeLayout('file:///doc/');
const MAIN = L.v2.main;

function mkEngine(env) {
  let n = 0;
  return E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
}

function editStateOf(engine, noteId, deleting, tripId = 1) {
  const st = engine.getState();
  return S.resolveNoteEdit({
    access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, tripId, noteId, notes: st.data.notes, deleting,
  });
}

function flowDeps(over = {}) {
  const seen = { errors: [], log: [], busy: [] };
  const deps = {
    gate: F.createBusyGate(),
    deferral: F.createLeaveDeferral(),
    isFocused: () => true,
    fallbackError: tJa('proplus.error.saveFailed'),
    unavailableError: tJa('proplus.error.tripGone'),
    leaveOnSuccess: true,
    onBusy: (b) => seen.busy.push(b),
    onErrors: (e) => { seen.errors = e; },
    onLeave: () => seen.log.push('leave'),
    onStay: () => seen.log.push('stay'),
    ...over,
  };
  return { deps, seen };
}

test('中①（再現→修正）：削除の保存が失敗すると、メモは一度「無い」状態になって戻る。deleting を保てばフォームは畳まれず、失敗の理由が画面に残る', async () => {
  for (const op of ['remove', 'update']) {
    const env = createFakeEnv();
    const engine = mkEngine(env);
    await engine.load();
    engine.setAccess('full');
    const id = (await engine.apply(O.noteOps.add({ tripId: 1, title: 'A' }))).value.id;
    const plain = [];
    const held = [];
    engine.subscribe(() => { plain.push(editStateOf(engine, id, false).kind); held.push(editStateOf(engine, id, true)); });
    env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
    const { deps, seen } = flowDeps();
    const build = op === 'remove'
      ? () => engine.apply(O.buildRemoveOp(id))
      : () => engine.apply(O.buildSaveOp({ noteId: id, tripId: 1, draft: { title: 'B', body: '', pinned: false, eventId: null }, events: [] }));
    const outcome = await F.runApplyFlow({ ...deps, apply: build });
    assert.equal(outcome, 'failed', op);
    assert.deepEqual(seen.errors, [tJa('proplus.error.saveFailed')], '理由が残る');
    assert.deepEqual(seen.log, ['stay'], '戻らない・フォームは残る');
    assert.equal(engine.getState().data.notes.find((n) => n.id === id).deletedAt, null, '状態は戻っている');
    if (op === 'remove') assert.ok(plain.includes('notFound'), '再現：保てないと、保存の途中で「見つかりません」になりフォームが畳まれる');
    assert.ok(held.length > 0);
    assert.ok(held.every((h) => h.kind === 'form' && h.mode === 'edit' && h.tripId === 1 && h.editable), `${op}: deleting を保てば、保存の間も戻った後もフォーム`);
    assert.equal(editStateOf(engine, id, false).kind, 'form');
  }
});

test('中①：削除が成功すれば戻る（前面にある時だけ）。成功した後は deleting を戻さない（離れる画面に「見つかりません」を一瞬も出さない）', async () => {
  const env = createFakeEnv();
  const engine = mkEngine(env);
  await engine.load();
  engine.setAccess('full');
  const id = (await engine.apply(O.noteOps.add({ tripId: 1, title: 'A' }))).value.id;
  const { deps, seen } = flowDeps();
  assert.equal(await F.runApplyFlow({ ...deps, apply: () => engine.apply(O.buildRemoveOp(id)) }), 'leave');
  assert.deepEqual(seen.log, ['leave'], 'onStay（deleting を戻す）は呼ばれない');
  assert.equal(editStateOf(engine, id, true).kind, 'form', '離れるまで、deleting のままフォーム');
  // 保存の間に戻る操作をされていたら、戻らない（2画面ぶん戻らない）
  const id2 = (await engine.apply(O.noteOps.add({ tripId: 1, title: 'B' }))).value.id;
  const b = flowDeps({ isFocused: () => false });
  assert.equal(await F.runApplyFlow({ ...b.deps, apply: () => engine.apply(O.buildRemoveOp(id2)) }), 'none');
  assert.deepEqual(b.seen.log, []);
});

test('保存の結果が分からない時（saveUnknown）：書き込みを止め、画面は書けない見せ方になる。止めた後の操作は理由つきで失敗し、戻らない', async () => {
  const env = createFakeEnv();
  const engine = mkEngine(env);
  await engine.load();
  engine.setAccess('full');
  const id = (await engine.apply(O.noteOps.add({ tripId: 1, title: 'A' }))).value.id;
  // 保存が投げ、確かめの読み取りも失敗する → 結果が分からない
  env.ctl.failRead.add(MAIN);
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  const first = flowDeps();
  assert.equal(await F.runApplyFlow({ ...first.deps, apply: () => engine.apply(O.buildPinOp(engine.getState().data.notes[0], [])) }), 'failed');
  assert.equal(engine.getState().saveUnknown, true);
  const st = engine.getState();
  const screen = S.resolveNotesScreen({ access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, tripId: 1 });
  assert.equal(screen.kind, 'ready');
  assert.equal(screen.editable, false);
  assert.equal(screen.notice, 'saveUnknown');
  assert.equal(S.buildNotesListView({ state: st.data, tripId: 1, filter: 'all', actions: screen.actions }).items.length, 1, '中身は読める');
  assert.deepEqual(S.buildNotesListView({ state: st.data, tripId: 1, filter: 'all', actions: screen.actions }).items.map((i) => [i.pin, i.up, i.down]), [[null, null, null]]);
  // 止めた後に押されても（古い画面から）、書き込まれず理由が出る
  env.ctl.failRead.clear();
  const muts = env.ctl.mut;
  const second = flowDeps();
  assert.equal(await F.runApplyFlow({ ...second.deps, apply: () => engine.apply(O.buildRemoveOp(id)) }), 'failed');
  assert.deepEqual(second.seen.errors, [tJa('proplus.error.notLoaded')]);
  assert.equal(env.ctl.mut, muts, '書き込みの呼び出しは0');
  assert.equal(editStateOf(engine, id, true).kind, 'form');
  // 読み直しで戻れば、また書ける
  await engine.load();
  assert.equal(engine.getState().saveUnknown, false);
});

test('小2：保存・固定の連打は1回だけ保存する（同じ門を通る2回目は apply を呼ばない。engine は2回受けると2件になるので、画面の門が要る）', async () => {
  const env = createFakeEnv();
  const engine = mkEngine(env);
  await engine.load();
  engine.setAccess('full');
  const gate = F.createBusyGate();
  const op = () => engine.apply(O.buildSaveOp({ noteId: null, tripId: 1, draft: { title: 'X', body: '', pinned: false, eventId: null }, events: [] }));
  const mk = () => flowDeps({ gate, apply: op }).deps;
  const results = await Promise.all([F.runApplyFlow(mk()), F.runApplyFlow(mk()), F.runApplyFlow(mk())]);
  assert.deepEqual(results, ['leave', 'busy', 'busy']);
  assert.equal(engine.getState().data.notes.filter((n) => n.deletedAt === null).length, 1);
  // 門が無ければ2件になる（再現）
  const bare = await Promise.all([op(), op()]);
  assert.deepEqual(bare.map((r) => r.ok), [true, true]);
  assert.equal(engine.getState().data.notes.filter((n) => n.deletedAt === null).length, 3);
});

test('入力を書き換えない：画面の入力の組み立て・一覧の見せ方は凍らせた状態でも動く', () => {
  const { s, c } = build([{ title: 'a' }, { title: 'b' }]);
  const frozen = deepFreeze(JSON.parse(JSON.stringify(s)));
  const view = S.buildNotesListView({ state: frozen, tripId: 1, filter: 'all', actions: ALL });
  O.buildPinOp(view.items[0].row.note, frozen.events)(frozen, ctxOf(c));
  O.buildMoveOp(view.items[1].up)(frozen, ctxOf(c));
  O.buildSaveOp({ noteId: null, tripId: 1, draft: { title: 'n', body: '', pinned: false, eventId: null }, events: frozen.events })(frozen, ctxOf(c));
});

// ─── 辞書：新しい文言・直した言い回し ─────────────────────────────────────────────────────

test('辞書：新しいキーが13言語にあり、補間名が ja と同じ。ko・zh の絞り込みチップの文は英語と同じにならない', () => {
  const NEW = {
    // H-X28 3-A：'proplus.notes.pickTrip.readOnly' は共通の 'proplus.ui.noTrip.message' へ替えて辞書から消した（新しい3キーの検査は no-trip-guide-core.test.mjs）
    'proplus.notes.filter.chip': ['label', 'count'],
    'proplus.notes.a11y.pin': ['title'], 'proplus.notes.a11y.unpin': ['title'], 'proplus.notes.a11y.up': ['title'], 'proplus.notes.a11y.down': ['title'],
    'proplus.notes.edit.otherTrip': ['name'], 'proplus.notes.edit.otherTripUnknown': [], 'proplus.notes.saveUnknown': [],
  };
  for (const lang of APP_LANGUAGES) for (const [key, params] of Object.entries(NEW)) {
    const v = DICTIONARIES[lang][key];
    assert.equal(typeof v, 'string', `${lang} ${key}`);
    assert.deepEqual([...placeholdersOf(v)].sort(), [...params].sort(), `${lang} ${key}`);
  }
  for (const lang of ['ko', 'zh-Hans', 'zh-Hant']) assert.notEqual(DICTIONARIES[lang]['proplus.notes.filter.chip'], DICTIONARIES.en['proplus.notes.filter.chip'], lang);
  // 読み上げは対象の題名を含む
  assert.equal(tJa('proplus.notes.a11y.up', { title: '予約' }), '予約 を上へ');
});

test('小9：言い回しの直し（ja の句点・de の「固定を外す」・zh の「置顶／置頂」への統一・fr の空の見出し）', () => {
  const D = DICTIONARIES;
  assert.equal(D.ja['proplus.notes.empty.readOnly'], 'この旅行のメモはありません。');
  assert.equal(D.ja['proplus.notes.filter.empty'], 'この分類のメモはありません。');
  assert.equal(D.de['proplus.notes.action.unpin'], 'Nicht mehr anheften');
  assert.equal(D['zh-Hans']['proplus.notes.field.pinned'], '在列表中置顶');
  assert.equal(D['zh-Hant']['proplus.notes.field.pinned'], '在清單中置頂');
  assert.equal(D.fr['proplus.notes.empty.title'], 'Aucune note pour l’instant');
  // 操作の語（置顶／置頂）と一致する
  assert.match(D['zh-Hans']['proplus.notes.action.pin'], /置顶/);
  assert.match(D['zh-Hans']['proplus.notes.field.pinned'], /置顶/);
  assert.match(D['zh-Hant']['proplus.notes.action.pin'], /置頂/);
  assert.match(D['zh-Hant']['proplus.notes.field.pinned'], /置頂/);
});

// ─── 静的：画面の決まり ──────────────────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const SCREENS = { 'notes.tsx': read('../../app/proplus/notes.tsx'), 'notes-edit.tsx': read('../../app/proplus/notes-edit.tsx') };
const HOOK = read('../../hooks/use-apply-flow.ts');

test('静的（道具の確かめ）：access の使い方を検べる関数は、比べる・includes・別の関数へ渡す・分岐する書き方を全部見つける（許すのは取る・AccessNotice・resolve への省略形だけ）', () => {
  const bad = [
    "if (access === 'full') {}", "if (access !== 'hidden') {}", "const e = canEditProPlusData(access);", "['full'].includes(access)",
    "switch (access) {}", "access && <X />", "access ? 1 : 2", "const a = useProPlusAccess(); const x = access;", "resolveNotesScreen({ access: access, tripId })",
    "resolveNotesScreen({ access: 'full' })", "foo(access, 1)", "<X access={access === 'full'} />",
  ];
  for (const code of bad) assert.ok(accessMisuse(code).length > 0, code);
  const good = [
    "const access = useProPlusAccess();", "<AccessNotice access={access} blocked={r} />", "resolveNotesScreen({ access, loadStatus, tripId })",
    "const s = resolveNoteEdit({\n access,\n loadStatus,\n noteId: id ?? null, notes: data.notes,\n });",
  ];
  for (const code of good) assert.deepEqual(accessMisuse(code), [], code);
  for (const code of ['const r = await apply(x); if (r.ok) go();', 'const { ok } = r;', 'x(r.ok)', 'if (!r.ok) {}']) assert.ok(readsResultOk(code).length > 0, code);
  for (const code of ['const okay = 1;', 'const token = r.okay;', 'tone="ok"']) assert.deepEqual(readsResultOk(code), [], code);
});

test('静的：メモの画面は access を案内の部品へ渡すだけ・apply の結果（.ok）を読まない・状態や入力は純粋関数を通す', () => {
  for (const [name, raw] of Object.entries(SCREENS)) {
    const src = stripComments(raw).replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    assert.deepEqual(accessMisuse(src), [], `${name}: access の使い方`);
    assert.deepEqual(readsResultOk(src), [], `${name}: apply の結果を読まない`);
    // 保存の入力・結果の分岐は純粋関数。画面は ops を直接組まず、並べ替えの計画・eventId の正規化もしない
    assert.equal(/noteOps\b/.test(src), false, `${name}: noteOps を直接使わず build*Op を通す`);
    assert.equal(/\b(planNoteMove|normalizeEventId|moveNote|updateNote|addNote)\b/.test(src), false, `${name}: 計画・正規化は core`);
    assert.equal(/\bflow\.run\(\s*(?!build(Save|Pin|Move|Remove)Op\()/.test(src), false, `${name}: flow.run へ渡すのは build*Op の結果だけ`);
    assert.equal(/useState\(\s*false\s*\)\s*;[^\n]*\bbusy\b|\[busy, setBusy\]/.test(src), false, `${name}: 二重の押下は useApplyFlow の門`);
  }
  assert.match(SCREENS['notes.tsx'], /resolveNotesScreen/);
  assert.match(SCREENS['notes.tsx'], /buildNotesListView/);
  assert.match(SCREENS['notes-edit.tsx'], /resolveNoteEdit/);
  assert.match(SCREENS['notes-edit.tsx'], /noteFormControls/);
  assert.match(SCREENS['notes.tsx'], /useApplyFlow/);
  assert.match(SCREENS['notes-edit.tsx'], /useApplyFlow/);
});

test('静的：画面の結線（削除は deleting を保つ・保存は戻る設定と前面の確かめ・連打は門・追加の旅行は固定・見るだけは選べる文字・読み上げ・押せる範囲）', () => {
  const edit = stripComments(SCREENS['notes-edit.tsx']);
  const list = stripComments(SCREENS['notes.tsx']);
  const hook = stripComments(HOOK);
  // 中①：削除の保存の間は deleting を立て、残る時に戻す。resolveNoteEdit へ渡す
  assert.match(edit, /flow\.run\(buildRemoveOp\(noteId\), \{ leaveOnSuccess: true, intent: 'delete' \}\)/, '削除の保存の間は flow が deleting を立てる');
  assert.match(edit, /resolveNoteEdit\(\{[^}]*\bnotes: data\.notes, deleting: flow\.deleting,\s*\}\)/, 'deleting は flow の値をそのまま渡す（定数にしない）');
  assert.match(edit, /flow=\{flow\}/, '流れ（門・理由・deleting）は、フォームを畳む親が持つ');
  assert.match(edit, /flow\.run\(buildSaveOp\(\{ noteId, tripId, draft, events: data\.events \}\), \{ leaveOnSuccess: true, requireTripId: mode === 'create' \? tripId : null \}\)/);
  // （判断は `screen-flow-core.ts` の純粋関数 `buildApplyFlowDeps` にあり、`screen-flow-core.test.mjs` が実行して確かめる。hook は道具を渡すだけ）
  const flowCore = stripComments(read('../../lib/proplus/screen-flow-core.ts'));
  assert.match(flowCore, /onStart: deleting \? \(\) => tools\.setDeleting\(true\) : undefined/);
  assert.match(flowCore, /onStay: deleting \? \(\) => tools\.setDeleting\(false\) : undefined/);
  // 小1：前面の確かめは hook が navigation.isFocused() を渡す
  assert.match(hook, /isFocused: \(\) => navigation\.isFocused\(\)/);
  assert.match(hook, /createBusyGate\(\)/);
  assert.match(hook, /gate: gate\.current/);
  assert.match(hook, /buildApplyFlowDeps\(tools\(\), \(\) => apply\(op\), opts\)/);
  // 小2：一覧の追加・行を開くは連打の門を通す
  assert.match(list, /createTapGate\(Date\.now\)/);
  assert.equal((list.match(/tapGate\.current\.tap\(\)/g) ?? []).length, 2, '追加と行');
  assert.match(list, /onPress=\{openNew\}/);
  assert.match(list, /onPress=\{\(\) => openNote\(row\.note\.id\)\}/);
  // 小5：追加の旅行は開いた時に固定
  assert.match(edit, /tripId: openedTripId/);
  // H-X25 5-B：メモの追加は経路の引数（tripId）を読む画面なので、固定は経路の引数と組（`OpenedPin`）で持つ形になった。
  // 保存先 `openedTripId` は毎回 `settleOpenedPin(pin, activeTripId, route)` の結果（経路の引数が変わっても旧い旅行のまま残らない）。意味（開いた時の旅行に固定）は同じ
  assert.match(edit, /const settledPin = settleOpenedPin\(pin, activeTripId, route\);/);
  assert.match(edit, /const openedTripId = settledPin\.tripId;/);
  // 小10：見るだけは選んでコピーできる文字・Switch と入力欄の読み上げ・小さなボタンの読み上げと押せる範囲
  assert.match(edit, /selectable/);
  assert.equal((edit.match(/<ThemedText selectable/g) ?? []).length, 2, '題名と本文');
  assert.match(edit, /disabled=\{!controls\.fieldsEditable\}\s+accessibilityLabel=\{t\('proplus\.notes\.field\.pinned'\)\}/);
  assert.equal((edit.match(/accessibilityLabel=\{t\('proplus\.notes\.field\.(title|body)'\)\}/g) ?? []).length, 2, '題名・本文の入力欄');
  assert.equal((list.match(/hitSlop=\{NOTE_ACTION_HIT_SLOP\}/g) ?? []).length, 3, '固定・上へ・下へ');
  assert.match(list, /accessibilityLabel=\{t\(pin\.a11y, \{ title: row\.note\.title \}\)\}/);
  assert.match(list, /accessibilityLabel=\{t\('proplus\.notes\.a11y\.up', \{ title: row\.note\.title \}\)\}/);
  assert.match(list, /accessibilityLabel=\{t\('proplus\.notes\.a11y\.down', \{ title: row\.note\.title \}\)\}/);
  // 小8：チップの文は辞書の1つのキー（文字列の連結を画面に書かない）
  assert.match(list, /t\('proplus\.notes\.filter\.chip', \{ label: t\(f\.label\), count: f\.count \}\)/);
  assert.equal(/\$\{[^}]*count/.test(list), false);
  // 小3：旅行未選択の文はキーを関数で選ぶ
  assert.match(list, /noTripMessageKey\(screen\.editable\)/);
  // 小7：選択の判定は core
  assert.match(edit, /selectedEventChoice\(draft\.eventId, choices\)/);
  // 下書きの変更は、触れない時に変えない関数を通す
  assert.match(edit, /applyDraftPatch\(d, patch, controls\.fieldsEditable\)/);
  // 部品の出し分けは controls の結果をそのまま結ぶ（保存・削除の表示と押せる条件・保存の入口の確かめ）
  assert.match(edit, /\{controls\.showSave && <PrimaryButton title=\{t\(controls\.saveLabel\)\} onPress=\{save\} loading=\{flow\.busy\} disabled=\{!controls\.saveEnabled\} \/>\}/);
  assert.match(edit, /\{controls\.showDelete && <GhostButton [^>]*disabled=\{!controls\.deleteEnabled\} onPress=\{remove\} \/>\}/);
  assert.match(edit, /if \(!controls\.saveEnabled\) return;/);
  assert.match(edit, /noteFormControls\(\{ mode, editable, actions, busy: flow\.busy, draft, original \}\)/);
  assert.match(edit, /buildSaveOp\(\{ noteId, tripId, draft, events: data\.events \}\)/);
  assert.match(edit, /\{controls\.showBody && \(controls\.asText \?/);
  assert.match(edit, /\{controls\.asText \? \(/);
  // 一覧：行の操作は view の結果（null なら出さない）をそのまま結ぶ。上へ・下へは、それぞれの計画を渡す
  assert.match(list, /buildNotesListView\(\{ state: data, tripId: screen\.tripId, filter, actions: screen\.actions \}\)/);
  assert.match(list, /\{pin !== null && \(/);
  assert.match(list, /\{up !== null && \([\s\S]*?action\.up'[\s\S]*?onPress=\{\(\) => move\(up\)\}/);
  assert.match(list, /\{down !== null && \([\s\S]*?action\.down'[\s\S]*?onPress=\{\(\) => move\(down\)\}/);
  assert.match(list, /\{view\.showAdd && <PrimaryButton/);
  assert.match(list, /flow\.run\(buildPinOp\(row\.note, data\.events\)\)/);
  assert.match(list, /flow\.run\(buildMoveOp\(plan\)\)/);
  assert.match(list, /\{view\.items\.map\(renderItem\)\}/);
  // 削除は確認（取り消しと、削除の2択）を経る。確認の文は、添付があれば件数つき
  assert.match(edit, /Alert\.alert\(/);
  assert.match(edit, /\{ text: t\('common\.cancel'\), style: 'cancel' \}/);
  assert.match(edit, /text: t\('common\.delete'\),\s*style: 'destructive'/);
  assert.match(edit, /attached > 0 \? t\('proplus\.notes\.delete\.bodyAttachments', \{ count: attached \}\) : t\('proplus\.notes\.delete\.body'\)/);
});

test('静的：Chip の追加の props は省略できる（既存の画面の呼び出しは変えない）。既存の場所・予定の画面は変えていない', () => {
  const ui = read('../../components/proplus/proplus-ui.tsx');
  assert.match(ui, /accessibilityLabel\?: string; hitSlop\?: PressableProps\['hitSlop'\]/);
  assert.match(ui, /accessibilityLabel=\{accessibilityLabel\}/);
  assert.match(ui, /hitSlop=\{hitSlop\}/);
  // 既存の画面（場所・予定）は Chip に新しい props を渡していない
  for (const f of ['places.tsx', 'place-edit.tsx', 'events.tsx', 'event-edit.tsx', 'schedule.tsx']) {
    const p = new URL(`../../app/proplus/${f}`, import.meta.url);
    if (!fs.existsSync(p)) continue;
    // 期待の変更の理由（H-X56 の検品）：予定の編集の**終了側**のチップ（この端末・前の予定）だけは、開始側と聞き分けられるように読み上げの名前を付けた。その行だけを除いて、今まで通り
    const src = fs.readFileSync(p, 'utf8').split('\n').filter((line) => !(f === 'event-edit.tsx' && line.includes('selected={draft.endsTz === ') && line.includes('accessibilityLabel={joinSubParts('))).join('\n');
    assert.equal(/<Chip[^>]*\b(accessibilityLabel|hitSlop)=/.test(src), false, f);
  }
});
