/**
 * Pro+ 版 2 の操作（メモ・持ち物と買い物・リマインダー・添付・並び）の検証（W-12。設計書 §5-2・§5-7・INV-16・INV-17）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Lists, Limits, Notes, Reminders, seeded, SortKey, V2 } from './proplus-v2-fixtures.mjs';

const codes = (r) => r.issues.map((i) => i.code);

// ─── sortKey ───────────────────────────────────────────────────────────────────────

test('sortKey：末尾・間・先頭・振り直し（差が 1e-9 未満になったらそのリストだけ 1,2,3…）', () => {
  assert.equal(SortKey.appendSortKey([]), 1);
  assert.equal(SortKey.appendSortKey([{ id: 'a', sortKey: 3 }, { id: 'b', sortKey: 7 }]), 8);
  assert.equal(SortKey.sortKeyBetween(1, 3), 2);
  assert.equal(SortKey.sortKeyBetween(null, 5), 4);
  assert.equal(SortKey.sortKeyBetween(5, null), 6);
  assert.equal(SortKey.sortKeyBetween(null, null), 1);
  assert.equal(SortKey.needsRebalance(1, 1 + 1e-10), true);
  assert.equal(SortKey.needsRebalance(1, 2), false);
  assert.equal(SortKey.needsRebalance(null, 2), false);
  const re = SortKey.rebalancedKeys([{ id: 'b', sortKey: 0.5 }, { id: 'a', sortKey: 0.5 }, { id: 'c', sortKey: 9 }]);
  assert.deepEqual([...re.entries()], [['a', 1], ['b', 2], ['c', 3]]);
});

test('sortKey：何度「先頭の次」へ入れても順序が正しく、間が詰まったら振り直す', () => {
  const c = clock();
  let { s } = seeded(c);
  const a = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'A' }, c);
  s = a.state;
  const b = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'B' }, c);
  s = b.state;
  const other = Lists.addListItem(s, { listKind: 'packing', tripId: 2, title: 'other-trip' }, c);
  s = other.state;
  const otherKey = other.value.sortKey;
  // 新しい項目を A の直後へ入れ続ける：間が半分ずつ詰まる
  let last;
  for (let i = 0; i < 60; i++) {
    const n = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: `N${i}` }, c);
    s = n.state;
    last = n.value;
    const mv = Lists.moveListItem(s, last.id, a.value.id, c);
    assert.equal(mv.ok, true);
    s = mv.state;
  }
  const titles = Lists.listItemsOf(s, 'packing', 1).map((i) => i.title);
  assert.equal(titles.length, 62);
  assert.equal(titles[0], 'A');
  assert.equal(titles[1], 'N59', '直前に入れたものが A の直後');
  assert.equal(titles.at(-1), 'B');
  assert.deepEqual(titles.slice(1, 61), Array.from({ length: 60 }, (_, i) => `N${59 - i}`));
  const keys = Lists.listItemsOf(s, 'packing', 1).map((i) => i.sortKey);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i] > keys[i - 1], '厳密に増える');
  assert.ok(Math.min(...keys.slice(1).map((k, i) => k - keys[i])) >= 1e-9, '間が 1e-9 未満のままにならない');
  assert.equal(s.listItems.find((i) => i.id === other.value.id).sortKey, otherKey, '別の旅行のリストは振り直さない');
  assert.equal(Lists.moveListItem(s, last.id, 'nope', c).ok, false);
  const toTop = Lists.moveListItem(s, b.value.id, null, c);
  assert.equal(Lists.listItemsOf(toTop.state, 'packing', 1)[0].title, 'B');
});

// ─── メモ ──────────────────────────────────────────────────────────────────────────

test('メモ：追加・更新・並べ替え・論理削除。文字の上限は config の値（5000）', () => {
  const { s: s0, c } = seeded();
  assert.equal(Limits.noteBodyMax, 5000);
  assert.deepEqual(codes(Notes.addNote(s0, { tripId: 1, title: '  ' }, c)), ['note.titleRequired']);
  assert.deepEqual(codes(Notes.addNote(s0, { tripId: 1, title: 'a'.repeat(81) }, c)), ['note.titleTooLong']);
  assert.deepEqual(codes(Notes.addNote(s0, { tripId: 1, title: 't', body: 'x'.repeat(5001) }, c)), ['note.bodyTooLong']);
  assert.equal(Notes.addNote(s0, { tripId: 1, title: 't', body: 'x'.repeat(5000) }, c).ok, true);
  assert.deepEqual(codes(Notes.addNote(s0, { tripId: 1, title: 't', eventId: 'nope' }, c)), ['note.eventNotFound']);
  assert.deepEqual(codes(Notes.addNote(s0, { tripId: 2, title: 't', eventId: 'ev1' }, c)), ['note.eventNotFound'], '別の旅行の予定にはできない');
  deepFreeze(s0);
  const n1 = Notes.addNote(s0, { tripId: 1, title: '  メモ1 ', body: '本文', eventId: 'ev1' }, c);
  assert.equal(n1.value.title, 'メモ1');
  assert.equal(n1.value.deletedAt, null);
  assert.equal(n1.value.pinned, false);
  const n2 = Notes.addNote(n1.state, { tripId: 1, title: 'メモ2', pinned: true }, c);
  assert.ok(n2.value.sortKey > n1.value.sortKey);
  assert.deepEqual(Notes.listNotes(n2.state, 1).map((n) => n.title), ['メモ2', 'メモ1'], '固定が先');
  const up = Notes.updateNote(n2.state, n1.value.id, { title: '改', eventId: null }, c);
  assert.equal(up.value.eventId, null);
  assert.equal(up.value.tripId, 1, '旅行は付け替えない');
  assert.notEqual(up.value.updatedAt, n1.value.updatedAt);
  assert.equal(Notes.updateNote(up.state, 'nope', {}, c).ok, false);
  const mv = Notes.moveNote(up.state, n1.value.id, n2.value.id, c);
  assert.ok(mv.value.sortKey > n2.value.sortKey);
  const del = Notes.deleteNote(mv.state, n1.value.id, c);
  assert.equal(del.state.notes.length, 2, '行は残る');
  assert.ok(del.state.notes.find((n) => n.id === n1.value.id).deletedAt);
  assert.deepEqual(Notes.listNotes(del.state).map((n) => n.title), ['メモ2']);
  assert.equal(Notes.deleteNote(del.state, n1.value.id, c).ok, false);
});

// ─── 持ち物・買い物 ──────────────────────────────────────────────────────────────────

test('持ち物・買い物：入力の検査（種類・旅行・分類・時期・数量・場所）', () => {
  const { s, c } = seeded();
  const add = (o) => Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'x', ...o }, c);
  assert.deepEqual(codes(add({ listKind: 'x' })), ['list.kindInvalid']);
  assert.deepEqual(codes(add({ tripId: null })), ['list.tripRequired']);
  assert.equal(add({ listKind: 'shopping', tripId: null }).ok, true, '買い物だけ旅行なしでよい');
  assert.deepEqual(codes(add({ title: '' })), ['list.titleRequired']);
  assert.deepEqual(codes(add({ title: 'a'.repeat(81) })), ['list.titleTooLong']);
  assert.deepEqual(codes(add({ memo: 'a'.repeat(501) })), ['list.memoTooLong']);
  assert.deepEqual(codes(add({ category: 'food' })), ['list.categoryInvalid'], '持ち物の分類は固定のキー');
  assert.equal(add({ category: 'electronics' }).value.category, 'electronics');
  assert.deepEqual(codes(add({ listKind: 'shopping', tripId: null, category: 'a'.repeat(31) })), ['list.categoryTooLong']);
  assert.equal(add({ listKind: 'shopping', tripId: null, category: 'お菓子' }).value.category, 'お菓子', '買い物は自由な文字');
  assert.deepEqual(codes(add({ phase: 'x' })), ['list.phaseInvalid']);
  assert.deepEqual(codes(add({ listKind: 'shopping', tripId: null, phase: 'before_return' })), ['list.phaseInvalid'], '時期は持ち物だけ');
  assert.equal(add({ phase: 'before_return' }).value.phase, 'before_return');
  for (const q of [0, -1, 1.5, Limits.quantityMax + 1, NaN]) assert.deepEqual(codes(add({ quantity: q })), ['list.quantityInvalid'], String(q));
  assert.equal(add({ quantity: 3 }).value.quantity, 3);
  assert.deepEqual(codes(add({ listKind: 'shopping', tripId: null, placeId: 'nope' })), ['list.placeNotFound']);
  assert.equal(add({ listKind: 'shopping', tripId: null, placeId: 'pl1' }).ok, true);
});

test('チェック：iPhone の切り替えだけが欄の時刻（checkChangedAt）を変える。他の欄の変更・並べ替えは変えない', () => {
  const c = clock();
  let { s } = seeded(c);
  const a = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: '充電器' }, c);
  s = a.state;
  const b = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: '傘' }, c);
  s = b.state;
  assert.equal(a.value.checked, false);
  assert.equal(a.value.checkChangedAt, null);
  const on = Lists.setListItemChecked(s, a.value.id, true, c);
  assert.equal(on.value.checked, true);
  assert.equal(on.value.checkedAt, on.value.checkChangedAt);
  assert.equal(on.value.updatedAt, on.value.checkChangedAt);
  const stamp = on.value.checkChangedAt;
  // 題名・メモ・分類・数量・並べ替えは欄の時刻を変えない（updatedAt だけ）
  let t = Lists.updateListItem(on.state, a.value.id, { title: '充電器（USB-C）', memo: 'm', category: 'electronics', quantity: 2 }, c);
  assert.equal(t.value.checkChangedAt, stamp);
  assert.equal(t.value.checked, true);
  assert.equal(t.value.checkedAt, stamp);
  assert.ok(t.value.updatedAt > stamp, 'updatedAt は新しくなる');
  t = Lists.moveListItem(t.state, a.value.id, b.value.id, c);
  assert.equal(t.value.checkChangedAt, stamp);
  const off = Lists.setListItemChecked(t.state, a.value.id, false, c);
  assert.equal(off.value.checked, false);
  assert.equal(off.value.checkedAt, null);
  assert.ok(off.value.checkChangedAt > stamp, '戻す時も欄の時刻を今にする');
  // 種類と旅行は付け替えない
  const k = Lists.updateListItem(off.state, a.value.id, { title: 'x' }, c);
  assert.equal(k.value.listKind, 'packing');
  assert.equal(k.value.tripId, 1);
});

test('買い物リスト：「買った」にしても記録・場所・予定の配列は変わらない（INV-16）', () => {
  const c = clock();
  const { s } = seeded(c);
  const before = { places: s.places, links: s.links, events: s.events };
  const a = Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: 'チョコ', placeId: 'pl1' }, c);
  const done = Lists.setListItemChecked(a.state, a.value.id, true, c);
  const del = Lists.deleteListItem(done.state, a.value.id, c);
  for (const st of [a.state, done.state, del.state]) {
    assert.equal(st.places, before.places);
    assert.equal(st.links, before.links);
    assert.equal(st.events, before.events);
  }
  assert.ok(del.state.listItems[0].deletedAt);
});

test('前の旅行の持ち物を写す：新しい id・未チェック・元の id を sourceItemId に・元は変えない', () => {
  const c = clock();
  let { s } = seeded(c);
  const a = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: '充電器', quantity: 2, category: 'electronics', phase: 'before_departure', memo: 'm' }, c);
  s = Lists.setListItemChecked(a.state, a.value.id, true, c).state;
  const b = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: '傘' }, c);
  s = b.state;
  s = Lists.deleteListItem(s, b.value.id, c).state;
  const shop = Lists.addListItem(s, { listKind: 'shopping', tripId: 1, title: '買い物' }, c);
  s = shop.state;
  deepFreeze(s);
  assert.deepEqual(codes(Lists.copyPackingFromTrip(s, 1, 1, c)), ['list.sourceTripInvalid']);
  const r = Lists.copyPackingFromTrip(s, 1, 2, c);
  assert.equal(r.value.length, 1, '生きている持ち物だけ・買い物は写さない');
  const copy = r.value[0];
  assert.notEqual(copy.id, a.value.id);
  assert.equal(copy.checked, false);
  assert.equal(copy.checkedAt, null);
  assert.equal(copy.sourceItemId, a.value.id);
  assert.equal(copy.tripId, 2);
  assert.deepEqual([copy.title, copy.quantity, copy.category, copy.phase, copy.memo], ['充電器', 2, 'electronics', 'before_departure', 'm']);
  assert.equal(r.state.listItems.find((i) => i.id === a.value.id).checked, true, '元は変えない');
  assert.equal(Lists.copyPackingFromTrip(s, 9, 2, c).value.length, 0);
});

test('持ち物・買い物の削除：論理削除・付いた添付も論理削除してファイルの相対パスを返す', () => {
  const c = clock();
  let { s } = seeded(c);
  const a = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'パスポート' }, c);
  s = a.state;
  const att = Attachments.addAttachment(s, {
    tripId: 1, owner: { type: 'listItem', id: a.value.id }, kind: 'image', title: 'コピー',
    relPath: 'attachments/x1.jpg', mime: 'image/jpeg', byteSize: 1000,
  }, c);
  assert.equal(att.ok, true);
  const del = Lists.deleteListItem(att.state, a.value.id, c);
  assert.deepEqual(del.value.removedAttachmentPaths, ['attachments/x1.jpg']);
  assert.ok(del.state.attachments[0].deletedAt);
});

// ─── リマインダー ────────────────────────────────────────────────────────────────────

test('リマインダー：入力の検査（対象・相対/絶対・上限）', () => {
  const { s, c } = seeded();
  const abs = { kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'Europe/Paris' };
  const add = (o) => Reminders.addReminder(s, { tripId: 1, target: { type: 'none' }, title: 'x', trigger: abs, ...o }, c);
  assert.equal(add({}).ok, true);
  assert.deepEqual(codes(add({ title: ' ' })), ['reminder.titleRequired']);
  assert.deepEqual(codes(add({ title: 'a'.repeat(81) })), ['reminder.titleTooLong']);
  assert.deepEqual(codes(add({ target: { type: 'event', eventId: 'nope' } })), ['reminder.targetNotFound']);
  assert.deepEqual(codes(add({ tripId: 2, target: { type: 'event', eventId: 'ev1' } })), ['reminder.targetTripMismatch']);
  assert.deepEqual(codes(add({ target: { type: 'listItem', listItemId: 'nope' } })), ['reminder.targetNotFound']);
  assert.deepEqual(codes(add({ trigger: { kind: 'relative', offsetMinutes: 10 } })), ['reminder.relativeNeedsEvent'], '相対は予定だけ');
  const ev = { target: { type: 'event', eventId: 'ev1' } };
  assert.equal(add({ ...ev, trigger: { kind: 'relative', offsetMinutes: 0 } }).ok, true);
  assert.equal(add({ ...ev, trigger: { kind: 'relative', offsetMinutes: 10080 } }).ok, true);
  for (const m of [-1, 10081, 1.5, NaN]) assert.deepEqual(codes(add({ ...ev, trigger: { kind: 'relative', offsetMinutes: m } })), ['reminder.offsetInvalid'], String(m));
  assert.deepEqual(codes(add({ trigger: { kind: 'absolute', atLocal: '2026-13-01T09:00', tz: 'Europe/Paris' } })), ['reminder.atLocalInvalid']);
  assert.deepEqual(codes(add({ trigger: { kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'Mars/Base' } })), ['reminder.tzInvalid']);
  assert.deepEqual(codes(add({ trigger: { kind: 'x' } })), ['reminder.triggerInvalid']);
});

test('リマインダー：完了・戻すだけが欄の時刻（doneChangedAt）を変える。題名・時刻の変更は変えない', () => {
  const { s, c } = seeded();
  const a = Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: '集合', trigger: { kind: 'relative', offsetMinutes: 30 } }, c);
  const done = Reminders.setReminderDone(a.state, a.value.id, true, c);
  assert.equal(done.value.doneAt, done.value.doneChangedAt);
  const stamp = done.value.doneChangedAt;
  const edit = Reminders.updateReminder(done.state, a.value.id, { title: '集合（ロビー）', trigger: { kind: 'relative', offsetMinutes: 45 }, enabled: false }, c);
  assert.equal(edit.value.doneAt, stamp);
  assert.equal(edit.value.doneChangedAt, stamp);
  assert.ok(edit.value.updatedAt > stamp);
  const undone = Reminders.setReminderDone(edit.state, a.value.id, false, c);
  assert.equal(undone.value.doneAt, null);
  assert.ok(undone.value.doneChangedAt > stamp);
  const del = Reminders.deleteReminder(undone.state, a.value.id, c);
  assert.ok(del.state.reminders[0].deletedAt);
  assert.equal(Reminders.setReminderDone(del.state, a.value.id, true, c).ok, false);
});

test('鳴る時刻：相対は予定の開始の N 分前（夏時間の境目・消えた予定は null）・絶対は壁時計 + 時刻帯', () => {
  const { s, c } = seeded();
  const rel = (m) => ({ target: { type: 'event', eventId: 'ev1' }, trigger: { kind: 'relative', offsetMinutes: m } });
  // 2026-12-20 19:00 Paris（冬時間 UTC+1）= 18:00Z
  assert.equal(Reminders.reminderFireAt(s, rel(30)).toISOString(), '2026-12-20T17:30:00.000Z');
  assert.equal(Reminders.reminderFireAt(s, rel(0)).toISOString(), '2026-12-20T18:00:00.000Z');
  const gone = { ...s, events: s.events.map((e) => ({ ...e, deletedAt: 'x' })) };
  assert.equal(Reminders.reminderFireAt(gone, rel(30)), null);
  assert.equal(Reminders.reminderFireAt(s, { target: { type: 'none' }, trigger: { kind: 'relative', offsetMinutes: 5 } }), null);
  const absAt = (atLocal, tz) => Reminders.reminderFireAt(s, { target: { type: 'none' }, trigger: { kind: 'absolute', atLocal, tz } })?.toISOString();
  assert.equal(absAt('2026-12-20T09:00', 'Europe/Paris'), '2026-12-20T08:00:00.000Z');
  assert.equal(absAt('2026-07-01T09:00', 'Europe/Paris'), '2026-07-01T07:00:00.000Z', '夏時間 UTC+2');
  // 春の切り替え（2026-03-29 02:30 Paris は存在しない）→ 直後の有効な時刻
  assert.equal(absAt('2026-03-29T02:30', 'Europe/Paris'), '2026-03-29T01:30:00.000Z');
  // 秋の重なる時刻（2026-10-25 02:30）→ 早い方（夏時間側 UTC+2 = 00:30Z）
  assert.equal(absAt('2026-10-25T02:30', 'Europe/Paris'), '2026-10-25T00:30:00.000Z');
  assert.equal(absAt('2026-12-20T09:00', 'Mars/Base'), undefined);
  // 時刻を変えれば時刻も動く（予定を動かすとリマインダーも追従する）
  const moved = { ...s, events: [{ ...s.events[0], startsLocal: '2026-12-20T20:00' }] };
  assert.equal(Reminders.reminderFireAt(moved, rel(30)).toISOString(), '2026-12-20T18:30:00.000Z');
  void c;
});

// ─── 添付（INV-17・§5-7） ────────────────────────────────────────────────────────────

const MIB = 1024 * 1024;
const file = (o = {}) => ({ tripId: 1, owner: { type: 'trip' }, kind: 'pdf', title: 'チケット', relPath: 'attachments/a1.pdf', mime: 'application/pdf', byteSize: 1000, ...o });

test('添付の相対パス（INV-17）：attachments/ の下の1段だけ・絶対パス・.. ・別の場所は拒む', () => {
  for (const p of ['attachments/a1.pdf', 'attachments/0a-b_c.1.jpg']) assert.equal(Attachments.isValidAttachmentRelPath(p), true, p);
  for (const p of [
    '/var/mobile/x.pdf', 'file:///x.pdf', 'attachments/../x.pdf', 'attachments/a/../../x', 'attachments/sub/x.pdf', 'attachments\\x.pdf',
    'attachment/x.pdf', 'x.pdf', 'attachments/', 'attachments/.hidden', 'C:/x.pdf', '../attachments/x.pdf', 'attachments/x.pdf ', null, undefined, 3,
  ]) assert.equal(Attachments.isValidAttachmentRelPath(p), false, String(p));
  assert.equal(Attachments.attachmentRelPath('abc', '.PDF'), 'attachments/abc.pdf');
  assert.equal(Attachments.attachmentRelPath('abc', '../../x'), 'attachments/abc.x');
  assert.equal(Attachments.attachmentRelPath('abc', ''), 'attachments/abc.bin');
  assert.equal(Attachments.isHttpsUrl('https://example.com/a?b=1'), true);
  for (const u of ['http://example.com', 'javascript:alert(1)', 'file:///x', 'example.com', '', null, 'https://' + 'a'.repeat(3000)]) assert.equal(Attachments.isHttpsUrl(u), false, String(u));
});

test('添付：追加の検査（持ち主・種類・url と path の排他・サイズ）と論理削除', () => {
  const { s, c } = seeded();
  const add = (st, o) => Attachments.addAttachment(st, file(o), c);
  const ok = add(s, {});
  assert.equal(ok.ok, true);
  assert.equal(ok.value.url, null);
  assert.deepEqual(codes(add(s, { relPath: '/abs/x.pdf' })), ['attachment.pathInvalid']);
  assert.deepEqual(codes(add(s, { relPath: null })), ['attachment.pathInvalid']);
  assert.deepEqual(codes(add(ok.state, {})), ['attachment.pathInvalid'], '同じパスは2つ持てない');
  assert.deepEqual(codes(add(s, { byteSize: null })), ['attachment.sizeInvalid']);
  assert.deepEqual(codes(add(s, { byteSize: 0 })), ['attachment.sizeInvalid']);
  assert.deepEqual(codes(add(s, { title: '' })), ['attachment.titleRequired']);
  assert.deepEqual(codes(add(s, { kind: 'zip' })), ['attachment.kindInvalid']);
  assert.deepEqual(codes(add(s, { owner: { type: 'event', id: 'nope' } })), ['attachment.ownerNotFound']);
  assert.deepEqual(codes(add(s, { owner: { type: 'event', id: 'ev1' }, tripId: 2 })), ['attachment.ownerTripMismatch']);
  assert.equal(add(s, { owner: { type: 'event', id: 'ev1' }, relPath: 'attachments/e.pdf' }).ok, true);
  const url = (o) => add(s, { kind: 'url', relPath: null, mime: null, byteSize: null, url: 'https://example.com/x', ...o });
  assert.equal(url({}).ok, true);
  assert.deepEqual(codes(url({ url: 'http://example.com' })), ['attachment.urlInvalid']);
  assert.deepEqual(codes(url({ url: null })), ['attachment.urlInvalid']);
  assert.deepEqual(codes(url({ relPath: 'attachments/x.pdf' })), ['attachment.pathInvalid'], 'url の種類にファイルは持たせない');
  // id を先に決めてファイルを置く手順：relPath が attachments/<id>. で始まる必要がある
  assert.equal(add(s, { id: 'zzz', relPath: 'attachments/zzz.pdf' }).value.id, 'zzz');
  assert.deepEqual(codes(add(s, { id: 'zzz', relPath: 'attachments/other.pdf' })), ['attachment.pathInvalid']);
  const del = Attachments.deleteAttachment(ok.state, ok.value.id, c);
  assert.equal(del.value.relPath, 'attachments/a1.pdf', '保存できた後で消すファイル');
  assert.ok(del.state.attachments[0].deletedAt);
  assert.equal(del.state.attachments.length, 1, '行は残る');
  assert.equal(Attachments.deleteAttachment(del.state, ok.value.id, c).ok, false);
  assert.equal(Attachments.deleteAttachment(s, 'nope', c).ok, false);
});

test('添付の上限（§5-7）：1項目5つ・ファイル10MB・画像10MB・旅行の合計100MB の全境目', () => {
  const { s, c } = seeded();
  assert.deepEqual([Limits.attachmentsPerOwner, Limits.fileMaxBytes, Limits.imageMaxBytes, Limits.attachmentsPerTripMaxBytes], [5, 10 * MIB, 10 * MIB, 100 * MIB]);
  const add = (st, i, o = {}) => Attachments.addAttachment(st, file({ relPath: `attachments/f${i}.pdf`, ...o }), c);
  // 1項目の添付の数：5つまで。6つ目は拒む。削除すると空く。別の持ち主は別に数える
  let st = s;
  for (let i = 0; i < 5; i++) st = add(st, i).state;
  assert.deepEqual(codes(add(st, 5)), ['attachment.tooManyForOwner']);
  assert.equal(add(st, 5, { owner: { type: 'event', id: 'ev1' } }).ok, true, '別の持ち主は別に数える');
  const freed = Attachments.deleteAttachment(st, st.attachments[0].id, c).state;
  assert.equal(add(freed, 5).ok, true, '削除すると空く');
  // ファイル・画像の大きさ
  assert.equal(add(s, 0, { byteSize: 10 * MIB }).ok, true);
  assert.deepEqual(codes(add(s, 0, { byteSize: 10 * MIB + 1 })), ['attachment.fileTooLarge']);
  assert.equal(add(s, 0, { kind: 'image', byteSize: 10 * MIB, relPath: 'attachments/i.jpg' }).ok, true);
  assert.deepEqual(codes(add(s, 0, { kind: 'image', byteSize: 10 * MIB + 1, relPath: 'attachments/i.jpg' })), ['attachment.fileTooLarge']);
  // 旅行の合計：100MB。ちょうどは通り、1バイト超えは拒む。他の旅行・削除済みは数えない。url は数えない
  const big = (st, owner, i, bytes) => Attachments.addAttachment(st, file({ owner, relPath: `attachments/b${i}.pdf`, byteSize: bytes }), c);
  let t = s;
  const owners = [{ type: 'trip' }, { type: 'event', id: 'ev1' }];
  const fill = []; // 10MB × 5 を2つの持ち主へ = 100MB
  for (let i = 0; i < 10; i++) { const r = big(t, owners[i % 2], i, 10 * MIB); assert.equal(r.ok, true, `#${i}`); t = r.state; fill.push(r.value.id); }
  assert.equal(Attachments.tripAttachmentBytes(t.attachments, 1), 100 * MIB);
  const withNote = { ...t, notes: [{ id: 'n1', tripId: 1, eventId: null, title: 't', body: '', pinned: false, sortKey: 1, createdAt: 'x', updatedAt: 'x', deletedAt: null }] };
  assert.deepEqual(codes(big(withNote, { type: 'note', id: 'n1' }, 99, 1)), ['attachment.tripTotalTooLarge'], '合計を 1 バイトでも超えると拒む');
  assert.equal(Attachments.addAttachment(withNote, file({ tripId: 1, owner: { type: 'note', id: 'n1' }, kind: 'url', relPath: null, url: 'https://x.example', byteSize: null, mime: null }), c).ok, true, 'url は容量に数えない');
  const freedTrip = Attachments.deleteAttachment(withNote, fill[0], c).state;
  assert.equal(big(freedTrip, { type: 'note', id: 'n1' }, 99, 10 * MIB).ok, true, '削除した分は空く');
  assert.equal(Attachments.tripAttachmentBytes(t.attachments, 2), 0, '他の旅行は別');
  // 2つの上限が同時に破れる時は両方返す
  assert.deepEqual(codes(big(withNote, { type: 'note', id: 'n1' }, 98, 10 * MIB + 1)).sort(), ['attachment.fileTooLarge', 'attachment.tripTotalTooLarge']);
});

test('掃除の計画：読み込みが ok の時だけ・生きている添付に無く24時間より前のファイルだけ（INV-23・J-6 の純粋関数の側）', () => {
  const { s, c } = seeded();
  const a = Attachments.addAttachment(s, file({ relPath: 'attachments/keep.pdf' }), c);
  const DAY = 24 * 3600 * 1000;
  const now = Date.parse('2026-12-10T00:00:00Z');
  const files = [
    { relPath: 'attachments/keep.pdf', modifiedAtMs: now - 10 * DAY },
    { relPath: 'attachments/old-orphan.pdf', modifiedAtMs: now - 2 * DAY },
    { relPath: 'attachments/new-orphan.pdf', modifiedAtMs: now - DAY + 1000 },
    { relPath: 'attachments/exactly.pdf', modifiedAtMs: now - DAY },
    { relPath: 'attachments/unknown-age.pdf', modifiedAtMs: null },
  ];
  assert.deepEqual(Attachments.planAttachmentCleanup(a.state, { status: 'ok' }, files, now), ['attachments/old-orphan.pdf']);
  const deleted = Attachments.deleteAttachment(a.state, a.value.id, c).state;
  assert.deepEqual(Attachments.planAttachmentCleanup(deleted, { status: 'ok' }, files, now), ['attachments/keep.pdf', 'attachments/old-orphan.pdf'], '論理削除した添付のファイルは孤児になる');
  for (const st of [{ status: 'empty' }, { status: 'loading' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'newer_version' }, { status: 'blocked', reason: 'read_error' }]) {
    assert.deepEqual(Attachments.planAttachmentCleanup(V2.EMPTY_PROPLUS_STATE_V2, st, files, now), [], `${st.status}:${st.reason ?? ''}`);
  }
});
