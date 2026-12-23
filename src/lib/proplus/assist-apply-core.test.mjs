/**
 * PP-09 U7：相談の確認した案の保存と取り消し（`assist-apply-core.ts`）。設計書 §5-5。
 * 期待はこのテストの中に独立に書く。状態は今ある操作で作る（切れた参照を手で入れない）。
 * 時計と ID は 1 本の試験の中で 1 つ（作り直すと同じ時刻・同じ id からやり直しになる）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Lists, Notes, Reminders, rng, V2 } from './proplus-v2-fixtures.mjs';
import { importedBindings } from './static-ast-rules.mjs';

const A = await import('./assist-apply-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const Screen = await import('./events-screen-core.ts');
const Events = await import('./events-ops-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const newCtx = (start = '2026-12-10T00:00:00.000Z') => ({ ...clock(start), t: tJa });
const fail = (key) => ({ ok: false, errors: [tJa(key)] });
const no = (code, key = 'proplus.error.saveFailed') => ({ ok: false, errors: [tJa(key)], code });
const WRITE = (key) => no('write_failed', key);
const CHANGED = no('changed', 'proplus.assist.error.changed');
const SAME = no('same_target', 'proplus.assist.error.sameTarget');

const OLD = '2026-11-01T00:00:00.000Z';
const row = { createdAt: OLD, updatedAt: OLD, deletedAt: null };
const place = (id, tripId) => ({
  id, name: `P-${id}`, lat: 48.8, lng: 2.3, coordSource: 'device_gps', applePlaceId: null, memo: 'pm', tripId, ...row,
});
const ev = (id, tripId, over = {}) => ({
  id, tripId, kind: 'meal', title: `E-${id}`, startsLocal: '2026-12-29T10:00', endsLocal: '2026-12-29T11:30', tz: 'Europe/Paris', allDay: false,
  placeId: null, memo: `memo-${id}`, future: 'keep', ...row, ...over,
});

function must(r) {
  assert.equal(r.ok, true, JSON.stringify(r.issues ?? r.errors));
  return r;
}

/** 旅行 1 と 2 の行を全部の種類そろえた状態 */
function base(c) {
  let s = {
    ...V2.EMPTY_PROPLUS_STATE_V2,
    places: [place('pl1', 1), place('pl2', 2)],
    links: [{ historyId: 7, placeId: 'pl1' }],
    events: [ev('e1', 1), ev('e2', 1, { placeId: 'pl1' }), ev('e3', 1), ev('x1', 2)],
  };
  for (const tripId of [1, 2]) {
    const note = must(Notes.addNote(s, { tripId, title: `N${tripId}`, body: 'body' }, c));
    s = note.state;
    const item = must(Lists.addListItem(s, { listKind: 'packing', tripId, title: `I${tripId}`, category: 'other' }, c));
    s = item.state;
    s = must(Reminders.addReminder(s, {
      tripId, target: { type: 'listItem', listItemId: item.value.id }, title: 'R', trigger: { kind: 'absolute', atLocal: '2026-12-28T09:00', tz: 'Asia/Tokyo' },
    }, c)).state;
    s = must(Attachments.addAttachment(s, { tripId, owner: { type: 'note', id: note.value.id }, kind: 'url', title: 'U', url: 'https://example.com/a' }, c)).state;
  }
  return must(Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: 'daily' }, c)).state;
}

const noteOf = (s, tripId) => s.notes.find((n) => n.tripId === tripId).id;
const draft = (change, selected = true) => ({ key: JSON.stringify(change), selected, reason: 'r', change });
const addItem = (title = '手袋 🧤', category = 'clothes') => draft({ kind: 'add_item', title, category });
const addNote = (s, over = {}) => draft({ kind: 'add_note', fromNoteId: noteOf(s, 1), title: '整理', body: '・a\n・b', ...over });
const move = (eventId, after = { startsLocal: '2026-12-29T14:00', endsLocal: '2026-12-29T15:30' }, over = {}) => draft({
  kind: 'move_event', eventId, before: { startsLocal: 'zz', endsLocal: null }, after, baseUpdatedAt: OLD, ...over,
});
const link = (eventId, placeId = 'pl1', over = {}) => draft({ kind: 'link_place', eventId, placeId, baseUpdatedAt: OLD, ...over });
const category = () => draft({ kind: 'set_category', historyId: 7, before: null, after: 'food' });

const applyOp = (drafts, tripRange, saved = new Map(), tripId = 1) => A.buildAssistApplyOp({ tripId, drafts, tripRange, saved });
const apply = (s, c, drafts, tripRange) => applyOp(drafts, tripRange)(deepFreeze(s), c);
const undo = (s, c, applied, ledger = new Map()) => A.buildAssistUndoOp(applied, ledger)(deepFreeze(s), c);
const NONE = new Map();
const find = (s, table, id) => s[table].find((x) => x.id === id);
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/** 4 種類を 1 つずつ足す・変える保存 */
function saved() {
  const c = newCtx();
  const s = base(c);
  const r = must(apply(s, c, [addItem(), addNote(s), move('e1'), link('e3')]));
  const [item, note] = r.value.created;
  return { c, s, r, item, note };
}

// ─── 保存 ────────────────────────────────────────────────────────────────────────

test('4 種類を 1 回で足す・変える。変えるのは予定の日時と場所だけ・ほかの行はそのまま', () => {
  const { s, r, item, note } = saved();
  const next = r.state;
  const made = find(next, 'listItems', item.id);
  assert.deepEqual(
    [made.listKind, made.tripId, made.title, made.category, made.phase, made.placeId, made.checked, item.kind, item.updatedAt],
    ['packing', 1, '手袋 🧤', 'clothes', null, null, false, 'listItem', made.updatedAt],
  );
  const n = find(next, 'notes', note.id);
  assert.deepEqual([n.tripId, n.title, n.body, n.eventId, n.pinned, note.kind], [1, '整理', '・a\n・b', null, false, 'note']);

  const e1 = find(next, 'events', 'e1');
  assert.deepEqual([e1.startsLocal, e1.endsLocal], ['2026-12-29T14:00', '2026-12-29T15:30']);
  assert.deepEqual(without(e1, 'startsLocal', 'endsLocal', 'updatedAt'), without(find(s, 'events', 'e1'), 'startsLocal', 'endsLocal', 'updatedAt'));
  const e3 = find(next, 'events', 'e3');
  assert.equal(e3.placeId, 'pl1');
  assert.deepEqual(without(e3, 'placeId', 'updatedAt'), without(find(s, 'events', 'e3'), 'placeId', 'updatedAt'));

  // 前の値は案の `before` でなく、保存の時の行から取る
  assert.deepEqual(r.value.changed, [
    { eventId: 'e1', before: { startsLocal: '2026-12-29T10:00', endsLocal: '2026-12-29T11:30', placeId: null }, updatedAt: e1.updatedAt },
    { eventId: 'e3', before: { startsLocal: '2026-12-29T10:00', endsLocal: '2026-12-29T11:30', placeId: null }, updatedAt: e3.updatedAt },
  ]);
  assert.equal(r.value.tripId, 1);
  for (const table of ['places', 'links', 'reminders', 'attachments']) assert.deepEqual(next[table], s[table], table);
  assert.deepEqual(next.listItems.filter((i) => i.id !== item.id), s.listItems);
  assert.deepEqual(next.notes.filter((x) => x.id !== note.id), s.notes);
  for (const id of ['e2', 'x1']) assert.deepEqual(find(next, 'events', id), find(s, 'events', id));
});

test('選んだ案だけ。分類が null の持ち物は分類なし', () => {
  const c = newCtx();
  const s = base(c);
  const r = must(apply(s, c, [addItem('A', null), { ...move('e1'), selected: false }, { ...addItem('B'), selected: false }]));
  assert.equal(r.state.listItems.length, s.listItems.length + 1);
  assert.equal(r.state.listItems.at(-1).category, null);
  assert.deepEqual(r.state.events, s.events);
  assert.deepEqual(r.value.changed, []);
});

test('複数日の終日・日をまたぐ予定は、渡した終わりがそのまま入る', () => {
  const c = newCtx();
  const s = { ...base(c), events: [ev('a', 1, { allDay: true, startsLocal: '2026-12-28', endsLocal: '2026-12-31' }), ev('b', 1, { startsLocal: '2026-12-29T23:00', endsLocal: '2026-12-30T01:00' })] };
  const r = must(apply(s, c, [
    move('a', { startsLocal: '2026-12-29', endsLocal: '2027-01-01' }),
    move('b', { startsLocal: '2026-12-30T23:30', endsLocal: '2026-12-31T01:30' }),
  ]));
  assert.deepEqual(r.state.events.map((e) => [e.startsLocal, e.endsLocal, e.allDay, e.tz]), [
    ['2026-12-29', '2027-01-01', true, 'Europe/Paris'],
    ['2026-12-30T23:30', '2026-12-31T01:30', false, 'Europe/Paris'],
  ]);
});

test('旅行の期間の外は警告（保存できる）。同じ文は 1 つ', () => {
  const c = newCtx();
  const s = base(c);
  const range = { startDate: '2026-12-28', endDate: '2027-01-03' };
  const after = { startsLocal: '2027-02-01T10:00', endsLocal: null };
  const r = must(apply(s, c, [move('e1', after), move('e3', after)], range));
  assert.deepEqual(r.warnings, [tJa('proplus.event.warning.afterTrip')]);
  assert.deepEqual(must(apply(s, c, [move('e1')], range)).warnings, []);
});

test('失敗：1 件でもあれば全部やめる（state を返さない）', () => {
  const c = newCtx();
  const s = base(c);
  const deleted = deepFreeze({ ...s, events: s.events.map((e) => (e.id === 'e2' ? { ...e, deletedAt: OLD } : e)) });
  const goneNote = must(Notes.deleteNote(s, noteOf(s, 1), c)).state;
  const gonePlace = { ...s, places: s.places.map((p) => (p.id === 'pl1' ? { ...p, deletedAt: OLD } : p)) };
  const good = addItem('ok');
  const cases = [
    ['選びが 0 件', s, [], no('none_selected', 'proplus.assist.error.noneSelected')],
    ['全部外した', s, [{ ...good, selected: false }], no('none_selected', 'proplus.assist.error.noneSelected')],
    ['set_category が混ざる', s, [good, category()], no('write_failed')],
    ['選んでいない set_category が混ざる', s, [good, { ...category(), selected: false }], no('write_failed')],
    ['知らない種類', s, [good, draft({ kind: 'delete_event', eventId: 'e1' })], no('write_failed')],
    ['ほかの旅行の予定', s, [good, move('x1')], no('gone', 'proplus.error.eventNotFound')],
    ['ほかの旅行の予定へ場所', s, [good, link('x1')], no('gone', 'proplus.error.eventNotFound')],
    ['ほかの旅行の場所', s, [good, link('e1', 'pl2')], no('gone', 'proplus.error.placeNotFound')],
    ['消えた場所', gonePlace, [good, link('e1')], no('gone', 'proplus.error.placeNotFound')],
    ['消えた予定', deleted, [good, move('e2')], no('gone', 'proplus.error.eventNotFound')],
    ['消した予定（消した時刻で updatedAt も変わる）', must(V2.deleteEventV2(s, 'e1', c)).state, [good, move('e1')], no('gone', 'proplus.error.eventNotFound')],
    ['無い予定', s, [good, move('nope')], no('gone', 'proplus.error.eventNotFound')],
    ['変わった予定', s, [good, move('e1', undefined, { baseUpdatedAt: '2026-10-01T00:00:00.000Z' })], CHANGED],
    ['変わった予定へ場所', s, [good, link('e1', 'pl1', { baseUpdatedAt: '2026-10-01T00:00:00.000Z' })], CHANGED],
    ['場所がもう付いている', s, [good, link('e2')], CHANGED],
    ['ほかの旅行のメモから', s, [good, addNote(s, { fromNoteId: noteOf(s, 2) })], no('gone', 'proplus.notes.error.notFound')],
    ['消えたメモから', goneNote, [good, addNote(s)], no('gone', 'proplus.notes.error.notFound')],
    ['持ち物の題が空', s, [good, addItem('  ')], WRITE('proplus.lists.error.titleRequired')],
    ['持ち物の分類が外', s, [good, addItem('a', 'zzz')], WRITE('proplus.lists.error.categoryInvalid')],
    ['終わりが始まりより前', s, [good, move('e1', { startsLocal: '2026-12-29T14:00', endsLocal: '2026-12-29T13:00' })], WRITE('proplus.event.error.endBeforeStartHint')],
    ['時刻の形', s, [good, move('e1', { startsLocal: '2026-12-29', endsLocal: null })], WRITE('proplus.event.error.startFormat')],
  ];
  for (const [name, state, drafts, expected] of cases) {
    const r = apply(state, c, drafts);
    assert.equal(r.ok, false, name);
    assert.deepEqual(r, expected, name);
  }
});

test('同じ予定への変更が 2 件は失敗（時刻が同じでも）', () => {
  for (const pair of [[move('e1'), move('e1')], [link('e1'), link('e1')], [move('e1'), link('e1')]]) {
    const c = newCtx();
    const s = base(c);
    // 保存の時刻が `baseUpdatedAt` と同じでも、2 件目を通さない
    assert.deepEqual(apply(s, { ...newCtx(), now: () => OLD, newId: c.newId }, pair), SAME);
  }
});

test('操作を作った後で、案の配列や選びを変えても変わらない', () => {
  const c = newCtx();
  const s = base(c);
  const drafts = [addItem('A')];
  const op = applyOp(drafts);
  drafts[0].selected = false;
  drafts.push(addItem('B'));
  assert.deepEqual(must(op(s, c)).state.listItems.slice(s.listItems.length).map((i) => i.title), ['A']);
});

// ─── 取り消し ──────────────────────────────────────────────────────────────────────

test('直後の取り消し：作った行は論理削除・予定は前の値（updatedAt のほかは元のまま）。2 回目は何も変えない', () => {
  const { c, s, r, item, note } = saved();
  const u = must(undo(r.state, c, r.value));
  assert.deepEqual(u.value, { undone: 4, kept: [], rebased: NONE });
  assert.deepEqual(u.removedAttachmentPaths, []);
  assert.ok(find(u.state, 'listItems', item.id).deletedAt);
  assert.ok(find(u.state, 'notes', note.id).deletedAt);
  for (const e of s.events) assert.deepEqual(without(find(u.state, 'events', e.id), 'updatedAt'), without(e, 'updatedAt'));
  for (const table of ['places', 'links', 'reminders', 'attachments']) assert.deepEqual(u.state[table], s[table], table);
  assert.deepEqual(u.state.listItems.filter((i) => i.id !== item.id), s.listItems);
  assert.deepEqual(u.state.notes.filter((x) => x.id !== note.id), s.notes);

  const again = must(undo(u.state, c, r.value));
  assert.equal(again.state, u.state);
  assert.deepEqual(again.value, {
    undone: 0,
    rebased: NONE,
    kept: [{ id: item.id, reason: 'gone' }, { id: note.id, reason: 'gone' }, { id: 'e1', reason: 'edited' }, { id: 'e3', reason: 'edited' }],
  });
});

test('直した行・チェックした持ち物・並べ替えた行は残す', () => {
  const { c, r, item, note } = saved();
  const edits = [
    [item.id, (s) => must(Lists.updateListItem(s, item.id, { memo: 'mine' }, c))],
    [item.id, (s) => must(Lists.setListItemChecked(s, item.id, true, c))],
    [item.id, (s) => must(Lists.moveListItem(s, item.id, null, c))],
    [note.id, (s) => must(Notes.updateNote(s, note.id, { body: 'mine' }, c))],
    ['e1', (s) => E.proPlusOps.updateEvent(s, 'e1', { ...find(s, 'events', 'e1'), memo: 'mine' }, c)],
  ];
  for (const [id, edit] of edits) {
    const edited = must(edit(r.state)).state;
    const u = must(undo(edited, c, r.value));
    assert.deepEqual(u.value, { undone: 3, kept: [{ id, reason: 'edited' }], rebased: NONE });
    const table = id === item.id ? 'listItems' : id === note.id ? 'notes' : 'events';
    assert.deepEqual(find(u.state, table, id), find(edited, table, id));
  }
});

test('チェックの時刻があれば、updatedAt が同じでも残す', () => {
  const { r, c, item } = saved();
  const edited = { ...r.state, listItems: r.state.listItems.map((i) => (i.id === item.id ? { ...i, checked: true, checkChangedAt: i.updatedAt } : i)) };
  assert.deepEqual(must(undo(edited, c, r.value)).value.kept, [{ id: item.id, reason: 'edited' }]);
});

test('後から添付やリマインダーが付いた行は残す。消した添付・リマインダーは数えない', () => {
  const { c, r, item, note } = saved();
  const url = { tripId: 1, kind: 'url', title: 'U', url: 'https://example.com/b' };
  const reminder = {
    tripId: 1, target: { type: 'listItem', listItemId: item.id }, title: 'R', trigger: { kind: 'absolute', atLocal: '2026-12-28T09:00', tz: 'Asia/Tokyo' },
  };
  const cases = [
    [item.id, (s) => must(Attachments.addAttachment(s, { ...url, owner: { type: 'listItem', id: item.id } }, c))],
    [item.id, (s) => must(Reminders.addReminder(s, reminder, c))],
    [note.id, (s) => must(Attachments.addAttachment(s, { ...url, owner: { type: 'note', id: note.id } }, c))],
  ];
  for (const [id, add] of cases) {
    const added = must(add(r.state));
    const u = must(undo(added.state, c, r.value));
    assert.deepEqual(u.value, { undone: 3, kept: [{ id, reason: 'attached' }], rebased: NONE });
    assert.deepEqual(u.state.attachments, added.state.attachments);
    assert.deepEqual(u.state.reminders, added.state.reminders);

    const isReminder = added.state.reminders.length > r.state.reminders.length;
    const removed = isReminder
      ? must(Reminders.deleteReminder(added.state, added.value.id, c)).state
      : must(Attachments.deleteAttachment(added.state, added.value.id, c)).state;
    assert.deepEqual(must(undo(removed, c, r.value)).value, { undone: 4, kept: [], rebased: NONE });
  }
});

test('変えた予定は、後から添付やリマインダーが付いても戻す（どちらも残る）', () => {
  const { c, r } = saved();
  let s = must(Attachments.addAttachment(r.state, { tripId: 1, owner: { type: 'event', id: 'e1' }, kind: 'url', title: 'U', url: 'https://example.com/e' }, c)).state;
  s = must(Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'e1' }, title: 'R', trigger: { kind: 'relative', offsetMinutes: 30 } }, c)).state;
  const u = must(undo(s, c, r.value));
  assert.deepEqual(u.value, { undone: 4, kept: [], rebased: NONE });
  assert.equal(find(u.state, 'events', 'e1').startsLocal, '2026-12-29T10:00');
  assert.deepEqual(u.state.attachments, s.attachments);
  assert.deepEqual(u.state.reminders, s.reminders);
});

test('消えた行は gone。ほかの旅行の行は、取り消しの元に書いてあっても触らない', () => {
  const { c, s, r, item, note } = saved();
  let cur = must(Lists.deleteListItem(r.state, item.id, c)).state;
  cur = must(Notes.deleteNote(cur, note.id, c)).state;
  cur = must(V2.deleteEventV2(cur, 'e1', c)).state;
  const u = must(undo(cur, c, r.value));
  assert.deepEqual(u.value, {
    undone: 1,
    rebased: NONE,
    kept: [{ id: item.id, reason: 'gone' }, { id: note.id, reason: 'gone' }, { id: 'e1', reason: 'gone' }],
  });

  const other = s.listItems.find((i) => i.tripId === 2);
  const x1 = find(s, 'events', 'x1');
  const forged = {
    tripId: 1,
    created: [{ kind: 'listItem', id: other.id, updatedAt: other.updatedAt }],
    changed: [{ eventId: 'x1', before: { startsLocal: '2020-01-01T00:00', endsLocal: null, placeId: null }, updatedAt: x1.updatedAt }],
  };
  const f = must(undo(r.state, c, forged));
  assert.equal(f.state, r.state);
  assert.deepEqual(f.value.kept, [{ id: other.id, reason: 'gone' }, { id: 'x1', reason: 'gone' }]);
});

test('戻せない行だけ failed で残して、ほかは戻す', () => {
  const { c, s, r, item } = saved();
  const [first, second] = r.value.changed;
  const bad = { ...r.value, changed: [{ ...first, before: { startsLocal: 'x', endsLocal: null, placeId: null } }, second] };
  const u = must(undo(r.state, c, bad));
  assert.deepEqual(u.value, { undone: 3, kept: [{ id: 'e1', reason: 'failed' }], rebased: NONE });
  assert.deepEqual(find(u.state, 'events', 'e1'), find(r.state, 'events', 'e1'));
  assert.equal(find(u.state, 'events', 'e3').placeId, find(s, 'events', 'e3').placeId);
  assert.ok(find(u.state, 'listItems', item.id).deletedAt);
});

// ─── 同じ案を 2 回保存しない ─────────────────────────────────────────────────────────

test('保存した案をもう一度流すと断る。取り消した後・保存が残らなかった時は、また保存できる', () => {
  const c = newCtx();
  const s = base(c);
  const ledger = new Map();
  const item = addItem('傘');
  const note = addNote(s);
  const other = addItem('靴');
  const run = (state, drafts) => applyOp(drafts, undefined, ledger)(deepFreeze(state), c);

  const r = must(run(s, [item, note]));
  assert.deepEqual([...A.savedAssistKeys(ledger, r.state)], [item.key, note.key]);
  assert.deepEqual(run(r.state, [item]), no('already_saved', 'proplus.assist.error.alreadySaved'));
  assert.deepEqual(run(r.state, [other, note]), no('already_saved', 'proplus.assist.error.alreadySaved'));
  // 外してあれば、残りは保存できる
  must(run(r.state, [{ ...item, selected: false }, other]));
  // ファイルへ書けなかった時は前の状態に戻るので、もう一度保存できる
  assert.equal(A.savedAssistKeys(ledger, s).size, 0);
  must(run(s, [item, note]));
  // 取り消した後も
  const again = must(run(s, [item, note]));
  const u = must(undo(again.state, c, again.value));
  must(run(u.state, [item, note]));
});

test('失敗した保存は、覚えない', () => {
  const c = newCtx();
  const s = base(c);
  const ledger = new Map();
  assert.equal(applyOp([addItem(), move('x1')], undefined, ledger)(deepFreeze(s), c).ok, false);
  assert.equal(ledger.size, 0);
});

// ─── 今の編集の画面との突き合わせ（リマインダー） ────────────────────────────────────

test('予定を動かした結果は、編集の画面の保存と同じ。相対のリマインダーは付いて動き、絶対は動かない', () => {
  const c = newCtx();
  let s = base(c);
  for (const trigger of [{ kind: 'relative', offsetMinutes: 45 }, { kind: 'absolute', atLocal: '2026-12-29T08:00', tz: 'Europe/Paris' }]) {
    s = must(Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'e2' }, title: trigger.kind, trigger }, c)).state;
  }
  deepFreeze(s);
  const at = () => ({ ...newCtx(), now: () => '2026-12-11T00:00:00.000Z' });
  const draftOfScreen = {
    ...Screen.openEventDraft({ event: find(s, 'events', 'e2'), dateParam: undefined, formTrip: null, lastTz: undefined, deviceTz: 'Asia/Tokyo', today: '2026-12-11' }),
    date: '2027-01-02', time: '16:00', endTime: '17:00',
  };
  const screen = must(Events.buildSaveEventOp({ eventId: 'e2', tripId: 1, draft: draftOfScreen, tripRange: undefined })(s, at()));
  const ai = must(apply(s, at(), [move('e2', { startsLocal: '2027-01-02T16:00', endsLocal: '2027-01-02T17:00' })]));
  assert.deepEqual(ai.state, screen.state);

  const fire = (state) => state.reminders.filter((r) => r.target.type === 'event').map((r) => Reminders.reminderFireAt(state, r).toISOString());
  assert.deepEqual(fire(ai.state), ['2027-01-02T14:15:00.000Z', '2026-12-29T07:00:00.000Z']);
  assert.deepEqual(fire(ai.state), fire(screen.state));

  const u = must(undo(ai.state, at(), ai.value));
  assert.deepEqual(fire(u.state), fire(s));
});

// ─── 静的 ────────────────────────────────────────────────────────────────────────

test('AI の答えの形・store・DB・通信を取り込まない', () => {
  const src = fs.readFileSync(new URL('./assist-apply-core.ts', import.meta.url), 'utf8');
  const imports = importedBindings(src, 'assist-apply-core.ts');
  const names = imports.flatMap((i) => i.names);
  for (const banned of ['AssistAnswerBody', 'AssistProposal', '*', 'default']) assert.ok(!names.includes(banned), banned);
  assert.deepEqual(imports.map((i) => i.module).sort(), [
    './assist-contract-core', './lists-ops-core', './notes-ops-core', './proplus-engine-core', './proplus-store-core', './proplus-v2-core', './trip-events-core',
  ]);
  assert.deepEqual(imports.find((i) => i.module === './assist-contract-core').names, ['AssistApplied', 'AssistChange', 'AssistDraft']);
  assert.ok(!/AssistAnswerBody|AssistProposal|import\(/.test(src));
});

// ─── 乱数 ────────────────────────────────────────────────────────────────────────

const TABLES = ['places', 'links', 'events', 'notes', 'listItems', 'reminders', 'attachments'];

test('乱数：無作為の案と、保存と取り消しの間の無作為の編集で、相手のほかの行は 1 つも変わらない', () => {
  const seen = { applied: 0, refused: 0, undone: 0, edited: 0, attached: 0, gone: 0 };
  for (let seed = 1; seed <= 1000; seed++) {
    const rand = rng(seed);
    const pick = (xs) => xs[Math.floor(rand() * xs.length)];
    const c = newCtx();
    const s = base(c);
    const after = () => ({ startsLocal: `2027-01-0${1 + Math.floor(rand() * 8)}T1${Math.floor(rand() * 10)}:00`, endsLocal: null });
    const drafts = Array.from({ length: 1 + Math.floor(rand() * 5) }, () => ({
      ...pick([
        () => addItem(`t${Math.floor(rand() * 9)}`, pick(['clothes', null])),
        () => addNote(s),
        () => move(pick(['e1', 'e2', 'e3']), after()),
        () => link(pick(['e1', 'e3'])),
        () => pick([move('x1', after()), link('e1', 'pl2'), link('e2'), addNote(s, { fromNoteId: noteOf(s, 2) })]),
      ])(),
      selected: rand() < 0.8,
    }));
    const r = apply(s, c, drafts);
    if (!r.ok) {
      seen.refused += 1;
      assert.ok(!('state' in r));
      continue;
    }
    seen.applied += 1;
    // 触ってよいのは、選んだ案の相手の予定と、新しく増えた行だけ（期待は案から独立に作る）
    const chosen = drafts.filter((d) => d.selected).map((d) => d.change);
    const targets = new Set(chosen.map((x) => x.eventId).filter(Boolean));
    const addedCount = chosen.filter((x) => x.kind === 'add_item' || x.kind === 'add_note').length;
    for (const table of TABLES) {
      const old = s[table];
      assert.deepEqual(r.state[table].slice(0, old.length).filter((x) => !targets.has(x.id)), old.filter((x) => !targets.has(x.id)), `${seed} ${table}`);
    }
    assert.equal(TABLES.reduce((n, t) => n + r.state[t].length - s[t].length, 0), addedCount, `${seed}`);

    // 保存と取り消しの間の編集
    const mine = [...r.value.created.map((x) => x.id), ...r.value.changed.map((x) => x.eventId)];
    let cur = r.state;
    const url = (owner) => ({ tripId: 1, owner, kind: 'url', title: 'U', url: 'https://example.com/r' });
    for (let i = Math.floor(rand() * 5); i > 0; i--) {
      const id = pick([...mine, 'e1', 'x1', ...cur.listItems.map((x) => x.id), ...cur.notes.map((x) => x.id)]);
      const item = cur.listItems.find((x) => x.id === id && x.deletedAt === null);
      const note = cur.notes.find((x) => x.id === id && x.deletedAt === null);
      const event = cur.events.find((x) => x.id === id && x.deletedAt === null);
      let next = null;
      if (item) {
        next = pick([
          () => Lists.setListItemChecked(cur, id, !item.checked, c),
          () => Lists.updateListItem(cur, id, { memo: `m${i}` }, c),
          () => Lists.deleteListItem(cur, id, c),
          () => Attachments.addAttachment(cur, { ...url({ type: 'listItem', id }), tripId: item.tripId ?? 1 }, c),
        ])();
      } else if (note) {
        next = pick([
          () => Notes.updateNote(cur, id, { body: `b${i}` }, c),
          () => Notes.deleteNote(cur, id, c),
          () => Attachments.addAttachment(cur, { ...url({ type: 'note', id }), tripId: note.tripId }, c),
        ])();
      } else if (event) {
        next = pick([
          () => E.proPlusOps.updateEvent(cur, id, { ...event, memo: `m${i}` }, c),
          () => V2.deleteEventV2(cur, id, c),
        ])();
      }
      if (next?.ok) cur = next.state;
    }

    const u = must(undo(cur, c, r.value));
    seen.undone += u.value.undone;
    for (const k of u.value.kept) seen[k.reason] += 1;
    assert.equal(u.value.undone + u.value.kept.length, mine.length, `${seed}`);
    const reverted = new Set(mine.filter((id) => !u.value.kept.some((k) => k.id === id)));
    for (const table of TABLES) {
      assert.equal(u.state[table].length, cur[table].length, `${seed} ${table}`);
      assert.deepEqual(u.state[table].filter((x) => !reverted.has(x.id)), cur[table].filter((x) => !reverted.has(x.id)), `${seed} ${table}`);
    }
    for (const e of s.events.filter((x) => reverted.has(x.id))) {
      assert.deepEqual(without(find(u.state, 'events', e.id), 'updatedAt'), without(e, 'updatedAt'), `${seed}`);
    }
    for (const made of r.value.created.filter((x) => reverted.has(x.id))) {
      assert.ok(find(u.state, made.kind === 'note' ? 'notes' : 'listItems', made.id).deletedAt, `${seed}`);
    }
  }
  // 乱数がどの道も通っている事
  for (const [k, n] of Object.entries(seen)) assert.ok(n >= 20, `${k}=${n}`);
});

// ─── engine を通す（保存のファイルの往復） ────────────────────────────────────────────

test('engine：保存 → 読み直し → 取り消し → 読み直し。失敗の時は 1 回も書かない', async () => {
  const L = C.makeNativeLayout('file:///doc/');
  const env = createFakeEnv();
  const c = newCtx();
  let n = 0;
  let ms = Date.parse('2026-12-10T00:00:00.000Z');
  env.put(L.v2.main, JSON.stringify(base(c)));
  const open = async () => {
    const engine = E.createProPlusEngine({
      io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date((ms += 1000)), newId: () => `new-${++n}`, getT: () => tJa, hooks: {},
    });
    await engine.load();
    engine.setAccess('full');
    return engine;
  };

  const first = await open();
  const original = first.getState().data;
  env.resetCount();
  const bad = await first.apply(applyOp([addItem(), move('x1')]));
  assert.equal(bad.ok, false);
  assert.equal(first.getState().data, original);
  assert.equal(env.ctl.mut, 0);

  const drafts = [addItem(), addNote(original), move('e1'), link('e3')];
  const r = must(await first.apply(applyOp(drafts)));
  const second = await open();
  assert.deepEqual(second.getState().data, first.getState().data);

  const u = must(await second.apply(A.buildAssistUndoOp(JSON.parse(JSON.stringify(r.value)), new Map())));
  assert.deepEqual(u.value, { undone: 4, kept: [], rebased: NONE });
  const third = await open();
  assert.deepEqual(third.getState().data, second.getState().data);
  const back = third.getState().data;
  assert.deepEqual(back.events.map((e) => without(e, 'updatedAt')), original.events.map((e) => without(e, 'updatedAt')));
  assert.equal(back.listItems.filter((i) => i.deletedAt === null).length, original.listItems.length);
  assert.equal(back.notes.filter((x) => x.deletedAt === null).length, original.notes.length);
});

test('engine：閲覧のみでは、保存も取り消しも通らず 1 回も書かない', async () => {
  const { s, r } = saved();
  const readOnly = fail('proplus.error.readOnly');
  for (const [data, op] of [
    [s, applyOp([addItem()])],
    [r.state, A.buildAssistUndoOp(r.value, new Map())],
  ]) {
    const L = C.makeNativeLayout('file:///doc/');
    const env = createFakeEnv();
    env.put(L.v2.main, JSON.stringify(data));
    let n = 0;
    const engine = E.createProPlusEngine({
      io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date('2026-12-10T00:00:00.000Z'), newId: () => `ro-${++n}`, getT: () => tJa, hooks: {},
    });
    await engine.load();
    engine.setAccess('read_only');
    const before = engine.getState().data;
    env.resetCount();
    assert.deepEqual(await engine.apply(op), readOnly);
    assert.equal(engine.getState().data, before);
    assert.equal(env.ctl.mut, 0);
  }
});

test('取り消しの削除の操作が返した添付のファイルの場所は、そのまま返す', () => {
  const { c, r } = saved();
  // 持ち主のいない添付（読み込んだデータに残っていた物）は、今の削除の操作が一緒に片付ける
  const orphan = {
    id: 'orphan', tripId: 1, owner: { type: 'note', id: 'nobody' }, kind: 'pdf', title: 'o', relPath: 'attachments/orphan.pdf', url: null, mime: null, byteSize: 1, ...row,
  };
  const u = must(undo({ ...r.state, attachments: [...r.state.attachments, orphan] }, c, r.value));
  assert.deepEqual(u.removedAttachmentPaths, ['attachments/orphan.pdf']);
});

test('engine：同じ案の保存が 2 回続けて流れても 1 件。書けなかった保存の後は保存できる', async () => {
  const L = C.makeNativeLayout('file:///doc/');
  const env = createFakeEnv();
  env.put(L.v2.main, JSON.stringify(base(newCtx())));
  let n = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date('2026-12-10T00:00:00.000Z'), newId: () => `tw-${++n}`, getT: () => tJa, hooks: {},
  });
  await engine.load();
  engine.setAccess('full');
  const count = () => engine.getState().data.listItems.length;
  const before = count();
  const ledger = new Map();
  const op = applyOp([addItem('傘')], undefined, ledger);
  env.resetCount();
  env.ctl.crashAt = { n: 1, mode: 'throw' };
  assert.deepEqual(await engine.apply(op), fail('proplus.error.saveFailed'));
  assert.equal(count(), before);
  const [a, b] = await Promise.all([engine.apply(op), engine.apply(op)]);
  assert.equal(a.ok, true);
  assert.deepEqual(b, no('already_saved', 'proplus.assist.error.alreadySaved'));
  assert.equal(count(), before + 1);
});

test('予定の案：保存した後は「保存済み」。予定が直されたら外れる。取り消すと、同じ予定の案に新しい baseUpdatedAt を返し、入れ直せばまた保存できる', () => {
  const c = newCtx();
  const s = base(c);
  const ledger = new Map();
  const moved = move('e1');
  const sibling = { ...move('e1', { startsLocal: '2026-12-29T18:00', endsLocal: null }), selected: false };
  const stale = { ...move('e1', { startsLocal: '2026-12-29T19:00', endsLocal: null }, { baseUpdatedAt: '2026-10-01T00:00:00.000Z' }), selected: false };
  const linked = link('e3');
  const drafts = [moved, sibling, stale, linked, { ...move('e2'), selected: false }];
  const run = (state, list) => applyOp(list, undefined, ledger)(deepFreeze(state), c);

  const r = must(run(s, drafts));
  assert.deepEqual([...A.savedAssistKeys(ledger, r.state)], [moved.key, linked.key]);
  assert.deepEqual(run(r.state, [moved]), no('already_saved', 'proplus.assist.error.alreadySaved'));
  assert.deepEqual(run(r.state, [linked]), no('already_saved', 'proplus.assist.error.alreadySaved'));
  // ファイルへ書けず前の状態に戻った・予定を直した・消した時は、保存済みでない
  assert.equal(A.savedAssistKeys(ledger, s).size, 0);
  const edited = must(E.proPlusOps.updateEvent(r.state, 'e1', { ...find(r.state, 'events', 'e1'), memo: 'mine' }, c)).state;
  assert.deepEqual([...A.savedAssistKeys(ledger, edited)], [linked.key]);
  assert.deepEqual([...A.savedAssistKeys(ledger, must(V2.deleteEventV2(r.state, 'e3', c)).state)], [moved.key]);

  const u = must(undo(r.state, c, r.value, ledger));
  const [at1, at3] = ['e1', 'e3'].map((id) => find(u.state, 'events', id).updatedAt);
  assert.deepEqual([...u.value.rebased], [[moved.key, at1], [sibling.key, at1], [linked.key, at3]]);
  assert.equal(A.savedAssistKeys(ledger, u.state).size, 0);
  assert.deepEqual(run(u.state, [moved]), CHANGED);
  const rebase = (d) => ({ ...d, change: { ...d.change, baseUpdatedAt: u.value.rebased.get(d.key) } });
  const again = must(run(u.state, [rebase(moved), rebase(linked)]));
  // 2 回目の保存と取り消しも同じ。前の保存の取り消しの元では、もう戻さず、何も返さない
  assert.deepEqual(undo(again.state, c, r.value, ledger).value.rebased, NONE);
  assert.deepEqual([...must(undo(again.state, c, again.value, ledger)).value.rebased.keys()], [moved.key, linked.key]);
});

test('戻さなかった予定の案には、新しい baseUpdatedAt を返さない', () => {
  const c = newCtx();
  const s = base(c);
  const ledger = new Map();
  const r = must(applyOp([move('e1'), link('e3')], undefined, ledger)(deepFreeze(s), c));
  const edited = must(E.proPlusOps.updateEvent(r.state, 'e1', { ...find(r.state, 'events', 'e1'), memo: 'mine' }, c)).state;
  const u = must(undo(edited, c, r.value, ledger));
  assert.deepEqual([...u.value.rebased.keys()], [link('e3').key]);
});

test('engine：予定の案を保存して取り消し、返った baseUpdatedAt を入れてもう一度保存できる', async () => {
  const L = C.makeNativeLayout('file:///doc/');
  const env = createFakeEnv();
  env.put(L.v2.main, JSON.stringify(base(newCtx())));
  let ms = Date.parse('2026-12-10T00:00:00.000Z');
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date((ms += 1000)), newId: () => `mv-${ms}`, getT: () => tJa, hooks: {},
  });
  await engine.load();
  engine.setAccess('full');
  const ledger = new Map();
  const draftMove = move('e1');
  const r = must(await engine.apply(applyOp([draftMove], undefined, ledger)));
  assert.deepEqual([...A.savedAssistKeys(ledger, engine.getState().data)], [draftMove.key]);
  const u = must(await engine.apply(A.buildAssistUndoOp(r.value, ledger)));
  const next = { ...draftMove, change: { ...draftMove.change, baseUpdatedAt: u.value.rebased.get(draftMove.key) } };
  must(await engine.apply(applyOp([next], undefined, ledger)));
  assert.equal(find(engine.getState().data, 'events', 'e1').startsLocal, '2026-12-29T14:00');
});

test('保存済みと入れ直し：時刻が同じになっても、消えた予定・戻していない予定・別の保存の案を混ぜない', () => {
  // 1 回の保存の中の予定は、同じ時刻になり得る
  const fixed = { ...newCtx(), now: () => '2026-12-10T00:00:00.000Z' };
  const s = base(newCtx());
  const ledger = new Map();
  const r = must(applyOp([move('e1'), link('e3')], undefined, ledger)(deepFreeze(s), fixed));
  const gone = { ...r.state, events: r.state.events.map((e) => (e.id === 'e1' ? { ...e, deletedAt: OLD } : e)) };
  assert.deepEqual([...A.savedAssistKeys(ledger, gone)], [link('e3').key]);
  const edited = { ...r.state, events: r.state.events.map((e) => (e.id === 'e1' ? { ...e, updatedAt: OLD } : e)) };
  assert.deepEqual([...must(undo(edited, fixed, r.value, ledger)).value.rebased.keys()], [link('e3').key]);

  // 前の保存の台帳の行は、後の保存の取り消しでは使わない
  const c = newCtx();
  const two = new Map();
  const first = move('e1');
  const a = must(applyOp([first], undefined, two)(deepFreeze(base(c)), c));
  const ua = must(undo(a.state, c, a.value, two));
  const second = move('e1', { startsLocal: '2026-12-29T16:00', endsLocal: null }, { baseUpdatedAt: ua.value.rebased.get(first.key) });
  const b = must(applyOp([second], undefined, two)(deepFreeze(ua.state), c));
  assert.deepEqual([...must(undo(b.state, c, b.value, two)).value.rebased.keys()], [second.key]);
});
