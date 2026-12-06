/**
 * W-12 の独立検品（条件つき合格・中 4）の直しのテスト。どれも「直す前のコードでは落ちる → 直した後は通る」形で書いてある。
 * 項目の番号は発注書の A・B の番号：1 記録を消した時の場所・2 対象が消えたリマインダー・3 旅行の id と保存の直前の検査・4 添付のパス・
 * 5 id の重複と削除済みの行・6 知らない欄・8 設定の数値・9 文字数（コードポイント）・10 版 1 の3配列の検査。
 * （7 Watch の時刻は proplus-watch-ops-core.test.mjs・11 `full` × `empty` は proplus-projection-core.test.mjs・proplus-permissions-core.test.mjs）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Limits, Lists, Notes, Reminders, seeded, Store, V2 } from './proplus-v2-fixtures.mjs';

const N = await import('./proplus-notifications-core.ts');
const J = await import('./proplus-projection-core.ts');
const Q = await import('./proplus-search-core.ts');
const W = await import('./proplus-watch-ops-core.ts');

const T0 = '2026-11-21T10:00:00.000Z';
const codes = (r) => r.issues.map((i) => i.code);
const roundTrip = (state) => V2.parseProPlusStateV2(JSON.parse(JSON.stringify(state)));
const abs = (atLocal = '2026-12-21T09:00', tz = 'UTC') => ({ kind: 'absolute', atLocal, tz });

const place = (o = {}) => ({ id: 'pl2', name: 'Shop', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: 1, createdAt: T0, updatedAt: T0, deletedAt: null, ...o });
const listItem = (o = {}) => ({ id: 'i', listKind: 'shopping', tripId: null, title: 'm', quantity: null, category: null, phase: null, checked: false, checkedAt: null, checkChangedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, createdAt: T0, updatedAt: T0, deletedAt: null, ...o });
const note = (o = {}) => ({ id: 'n', tripId: 1, eventId: null, title: 't', body: '', pinned: false, sortKey: 1, createdAt: T0, updatedAt: T0, deletedAt: null, ...o });
const reminder = (o = {}) => ({ id: 'r', tripId: 1, target: { type: 'none' }, title: 'go', trigger: abs(), enabled: true, doneAt: null, doneChangedAt: null, createdAt: T0, updatedAt: T0, deletedAt: null, ...o });
const att = (o = {}) => ({ id: 'a', tripId: 1, owner: { type: 'trip' }, kind: 'pdf', title: 'p', relPath: 'attachments/a.pdf', url: null, mime: null, byteSize: 10, createdAt: T0, updatedAt: T0, deletedAt: null, ...o });

// ─── 1：記録を消すと、買い物リストが使っている場所まで論理削除される ─────────────────────────────

test('1：場所 pl2 を記録 h5 に紐付け、買い物の項目が placeId = pl2 → 記録を消しても pl2 は残り、項目の placeId も外れない', () => {
  const { s, c } = seeded();
  const st = deepFreeze({ ...s, places: [...s.places, place()], links: [{ historyId: 5, placeId: 'pl2' }], listItems: [listItem({ placeId: 'pl2' })] });
  const r = V2.reconcileWithRecordsV2(st, new Set(), c);
  assert.equal(r.places.find((p) => p.id === 'pl2').deletedAt, null, '使われている場所は残す');
  assert.equal(r.listItems[0].placeId, 'pl2', '項目の placeId は外さない');
  assert.deepEqual(r.links, [], '消えた記録の紐付けは外す');
  assert.equal(r.places.find((p) => p.id === 'pl1').deletedAt, null, '手で登録しただけの場所（紐付けが元から無い）は消さない');
  assert.equal(r.listItems[0].updatedAt, T0);
});

test('1：予定が使う場所が残るのと同じ規則で、生きている項目だけが場所を守る・削除した項目は守らない・項目が消えれば次の整理で場所も消える', () => {
  const { s, c } = seeded();
  const base = { ...s, places: [...s.places, place()], links: [{ historyId: 5, placeId: 'pl2' }, { historyId: 6, placeId: 'pl2' }] };
  const del = Lists.deleteListItem({ ...base, listItems: [listItem({ placeId: 'pl2' })] }, 'i', c).state;
  const r = V2.reconcileWithRecordsV2(del, new Set([6]), c);
  assert.equal(r.places.find((p) => p.id === 'pl2').deletedAt, null, '別の記録（6）がまだ使っている');
  const r2 = V2.reconcileWithRecordsV2(del, new Set(), c);
  assert.ok(r2.places.find((p) => p.id === 'pl2').deletedAt, '削除した項目は場所を守らない');
});

test('1：版 1 の reconcileWithRecords と同じ結果（生きている買い物の項目が無い状態の乱数 300 件・場所・紐付け・予定の3配列）', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let k = 0; k < 300; k++) {
    const places = Array.from({ length: 1 + Math.floor(rand() * 4) }, (_, i) => place({ id: `p${i}`, deletedAt: rand() < 0.2 ? T0 : null }));
    const links = Array.from({ length: Math.floor(rand() * 5) }, () => ({ historyId: Math.floor(rand() * 5), placeId: `p${Math.floor(rand() * places.length)}` }));
    const events = Array.from({ length: Math.floor(rand() * 3) }, (_, i) => ({ id: `e${i}`, tripId: 1, startsLocal: '2026-12-20T09:00', placeId: rand() < 0.5 ? `p${Math.floor(rand() * places.length)}` : null, deletedAt: rand() < 0.3 ? T0 : null, updatedAt: T0 }));
    const existing = new Set([0, 1, 2].filter(() => rand() < 0.5));
    const c = clock();
    const v1 = Store.reconcileWithRecords({ version: 1, places, links, events }, existing, c);
    const v2 = V2.reconcileWithRecordsV2({ ...V2.EMPTY_PROPLUS_STATE_V2, places, links, events }, existing, clock());
    assert.deepEqual([v2.places, v2.links, v2.events], [v1.places, v1.links, v1.events], JSON.stringify({ places, links, events, existing: [...existing] }));
  }
});

// ─── 2：対象を消しても、絶対の時刻のリマインダーが鳴る・ウィジェットに出る ────────────────────────────

const NOW = new Date('2026-12-20T12:00:00.000Z');
const NO_ENDED = new Set(); // 終了した旅行の id（H-X25）は必須の入力。既存の試験は「終了した旅行が無い」ので空の集合を明示する
const plan = (state) => N.planNotifications({ state, access: 'full', loadStatus: { status: 'ok' }, now: NOW, scheduled: {}, endedTripIds: NO_ENDED });

function withTargets() {
  const c = clock('2026-12-01T00:00:00.000Z');
  let { s } = seeded(c);
  const item = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'Passport' }, c);
  s = item.state;
  const ids = {};
  const add = (key, target, trigger) => {
    const r = Reminders.addReminder(s, { tripId: 1, target, title: key, trigger }, c);
    assert.equal(r.ok, true, key);
    s = r.state;
    ids[key] = r.value.id;
  };
  add('none', { type: 'none' }, abs('2026-12-21T09:00'));
  add('evAbs', { type: 'event', eventId: 'ev1' }, abs('2026-12-21T10:00'));
  add('evRel', { type: 'event', eventId: 'ev1' }, { kind: 'relative', offsetMinutes: 30 });
  add('itemAbs', { type: 'listItem', listItemId: item.value.id }, abs('2026-12-21T11:00'));
  return { s, c, ids, itemId: item.value.id };
}
const desiredIds = (state) => plan(state).desired.map((d) => d.reminderId);

test('2：予定を消すと、絶対の時刻のリマインダーも通知の予約に出ない（相対も）。対象なしは今までどおり。行は残り、予定が生き返ると戻る', () => {
  const { s, c, ids } = withTargets();
  assert.deepEqual(new Set(desiredIds(s)), new Set([ids.none, ids.evAbs, ids.evRel, ids.itemAbs]));
  const gone = V2.deleteEventV2(s, 'ev1', c).state;
  assert.deepEqual(new Set(desiredIds(gone)), new Set([ids.none, ids.itemAbs]));
  assert.equal(gone.reminders.length, 4, '行は残る');
  assert.ok(gone.reminders.every((r) => r.deletedAt === null));
  const revived = { ...gone, events: gone.events.map((e) => ({ ...e, deletedAt: null })) };
  assert.deepEqual(new Set(desiredIds(revived)), new Set([ids.none, ids.evAbs, ids.evRel, ids.itemAbs]), '対象が生き返るとまた出る');
});

test('2：持ち物の項目を消す・チェックすると鳴らさない（絶対の時刻でも）。チェックを外すと戻る', () => {
  const { s, c, ids, itemId } = withTargets();
  const del = Lists.deleteListItem(s, itemId, c).state;
  assert.ok(!desiredIds(del).includes(ids.itemAbs), '項目を消した');
  assert.equal(del.reminders.length, 4);
  const checked = Lists.setListItemChecked(s, itemId, true, c).state;
  assert.ok(!desiredIds(checked).includes(ids.itemAbs), '項目がチェック済み');
  assert.ok(desiredIds(checked).includes(ids.none) && desiredIds(checked).includes(ids.evAbs), '他は変わらない');
  assert.ok(desiredIds(Lists.setListItemChecked(checked, itemId, false, c).state).includes(ids.itemAbs), 'チェックを外すと戻る');
  // 予定のリマインダーは、チェックの有無と無関係
  assert.ok(desiredIds(checked).includes(ids.evAbs));
});

test('2：isReminderActive は通知の予約と射影の両方が使う1つの判定（真理値表）・reminderFireAt も対象が消えたら null', () => {
  const { s, c, ids, itemId } = withTargets();
  const R = (st, key) => st.reminders.find((r) => r.id === ids[key]);
  const active = (st, key) => Reminders.isReminderActive(st, R(st, key));
  for (const key of ['none', 'evAbs', 'evRel', 'itemAbs']) assert.equal(active(s, key), true, key);
  // 無効・完了・削除
  for (const [label, mut] of [
    ['無効', (r) => ({ ...r, enabled: false })], ['完了', (r) => ({ ...r, doneAt: T0 })], ['削除', (r) => ({ ...r, deletedAt: T0 })],
  ]) {
    const st = { ...s, reminders: s.reminders.map((r) => mut(r)) };
    for (const key of ['none', 'evAbs', 'itemAbs']) assert.equal(Reminders.isReminderActive(st, R(st, key)), false, `${label}:${key}`);
  }
  const gone = V2.deleteEventV2(s, 'ev1', c).state;
  assert.deepEqual(['none', 'evAbs', 'evRel', 'itemAbs'].map((k) => active(gone, k)), [true, false, false, true]);
  assert.equal(Reminders.reminderFireAt(gone, R(gone, 'evAbs')), null, '絶対の時刻でも、対象が消えたら時刻は無い');
  assert.ok(Reminders.reminderFireAt(s, R(s, 'evAbs')) instanceof Date);
  const checked = Lists.setListItemChecked(s, itemId, true, c).state;
  assert.deepEqual(['none', 'evAbs', 'evRel', 'itemAbs'].map((k) => active(checked, k)), [true, true, true, false]);
  // 射影と通知が同じ判定（ウィジェットの今日に出る時刻のリマインダーで比べる）
  const same = (st) => {
    const sn = J.buildWidgetSnapshot({ state: st, access: 'full', loadStatus: { status: 'ok' }, now: new Date('2026-12-21T00:00:00.000Z'), trip: { id: 1, name: 't' }, tz: 'UTC', endedTripIds: NO_ENDED }).snapshot;
    return new Set(sn.reminders.map((r) => r.id));
  };
  const nowNext = new Date('2026-12-21T00:00:00.000Z');
  const planAt = (st) => new Set(N.planNotifications({ state: st, access: 'full', loadStatus: { status: 'ok' }, now: nowNext, scheduled: {}, endedTripIds: NO_ENDED }).desired.map((d) => d.reminderId));
  for (const st of [s, gone, checked, Lists.deleteListItem(s, itemId, c).state]) {
    assert.deepEqual([...same(st)].sort(), [...planAt(st)].sort());
  }
});

test('2：ウィジェットの射影にも、対象が消えた・チェック済みのリマインダーは出ない（行は残り、戻ると出る）', () => {
  const { s, c, ids, itemId } = withTargets();
  const build = (st) => J.buildWidgetSnapshot({ state: st, access: 'full', loadStatus: { status: 'ok' }, now: new Date('2026-12-21T00:00:00.000Z'), trip: { id: 1, name: 't' }, tz: 'UTC', endedTripIds: NO_ENDED }).snapshot.reminders.map((r) => r.id);
  assert.ok(build(s).includes(ids.evAbs) && build(s).includes(ids.itemAbs) && build(s).includes(ids.none));
  const gone = V2.deleteEventV2(s, 'ev1', c).state;
  assert.ok(!build(gone).includes(ids.evAbs), '予定が消えた（絶対の時刻）');
  assert.ok(build(gone).includes(ids.none) && build(gone).includes(ids.itemAbs));
  const checked = Lists.setListItemChecked(s, itemId, true, c).state;
  assert.ok(!build(checked).includes(ids.itemAbs));
  assert.ok(build(Lists.setListItemChecked(checked, itemId, false, c).state).includes(ids.itemAbs));
});

// ─── 3：旅行の id（NaN・Infinity）と、保存の直前の検査 ──────────────────────────────────────────────

test('3：copyPackingFromTrip は正の有限の整数でない旅行の id を list.tripInvalid で拒む（NaN・Infinity・0・負・小数・文字・null）', () => {
  const c = clock();
  let { s } = seeded(c);
  s = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'A' }, c).state;
  for (const bad of [NaN, Infinity, -Infinity, 0, -0, -1, 1.5, '2', null, undefined, {}]) {
    assert.deepEqual(codes(Lists.copyPackingFromTrip(s, 1, bad, c)), ['list.tripInvalid'], `to=${String(bad)}`);
    assert.deepEqual(codes(Lists.copyPackingFromTrip(s, bad, 2, c)), ['list.tripInvalid'], `from=${String(bad)}`);
  }
  assert.deepEqual(codes(Lists.copyPackingFromTrip(s, 1, 1, c)), ['list.sourceTripInvalid']);
  const ok = Lists.copyPackingFromTrip(s, 1, 2, c);
  assert.equal(ok.ok, true);
  assert.equal(roundTrip(ok.state).ok, true, '成功した状態は保存して読み直せる');
  // 直す前の再現：NaN を受けると、保存の文字列を読み直せなくなる
  assert.equal(roundTrip({ ...s, listItems: [...s.listItems, { ...s.listItems[0], id: 'x', tripId: NaN }] }).ok, false);
});

test('3：assertSerializableV2：JSON にして読み直して同じ値になる状態だけ ok（NaN・Infinity・型違い・読めない欄・循環は不可）', () => {
  const c = clock();
  let { s } = seeded(c);
  s = Notes.addNote(s, { tripId: 1, title: 'メモ', body: '🍷' }, c).state;
  s = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'A', quantity: 2 }, c).state;
  s = Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: 'go', trigger: { kind: 'relative', offsetMinutes: 5 } }, c).state;
  s = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'note', id: s.notes[0].id }, kind: 'pdf', title: 'p', relPath: 'attachments/a.pdf', byteSize: 5 }, c).state;
  assert.deepEqual(V2.assertSerializableV2(s), { ok: true });
  assert.deepEqual(V2.assertSerializableV2(V2.EMPTY_PROPLUS_STATE_V2), { ok: true });
  assert.deepEqual(V2.assertSerializableV2(deepFreeze(JSON.parse(JSON.stringify(s)))), { ok: true });
  const withRow = (key, row) => ({ ...s, [key]: [...s[key], row] });
  const bads = {
    'tripId が NaN': withRow('listItems', { ...s.listItems[0], id: 'x', tripId: NaN }),
    'tripId が Infinity': withRow('notes', { ...s.notes[0], id: 'x', tripId: Infinity }),
    'sortKey が -Infinity': withRow('notes', { ...s.notes[0], id: 'x', sortKey: -Infinity }),
    'quantity が NaN（null になり読めるが、値が変わる）': withRow('listItems', { ...s.listItems[0], id: 'x', quantity: NaN }),
    'pinned が文字': withRow('notes', { ...s.notes[0], id: 'x', pinned: 'yes' }),
    'sourceItemId が数': withRow('listItems', { ...s.listItems[0], id: 'x', sourceItemId: 5 }),
    'enabled が数': withRow('reminders', { ...s.reminders[0], id: 'x', enabled: 1 }),
    'owner が欄の足りない形': withRow('attachments', { ...s.attachments[0], id: 'x', owner: { type: 'event' } }),
    '場所の座標が NaN（版 1 の行）': { ...s, places: [{ ...s.places[0], lat: NaN }] },
    '予定の欄が Date': { ...s, events: [{ ...s.events[0], endsLocal: new Date(0) }] },
    '配列の中が undefined': { ...s, links: [undefined] },
    '配列が無い': { ...s, notes: undefined },
  };
  for (const [label, st] of Object.entries(bads)) assert.equal(V2.assertSerializableV2(st).ok, false, label);
  const circ = { ...s };
  circ.self = circ;
  assert.deepEqual(V2.assertSerializableV2(circ), { ok: false, reason: 'stringify_failed' });
  assert.deepEqual(V2.assertSerializableV2({ ...s, notes: [{ ...s.notes[0], n: 1n }] }), { ok: false, reason: 'stringify_failed' });
  assert.equal(V2.assertSerializableV2({ ...s, notes: [{ ...s.notes[0], tripId: Infinity }] }).reason, 'parse_failed');
  assert.equal(V2.assertSerializableV2({ ...s, places: [{ ...s.places[0], lat: NaN }] }).reason, 'mismatch');
  // 値が undefined の欄は「無い欄」と同じ（版 1 の操作が作る行にも出る）。-0 と 0 は同じ値として読み直せる
  assert.deepEqual(V2.assertSerializableV2({ ...s, places: [{ ...s.places[0], memo: undefined }] }), { ok: true });
  assert.deepEqual(V2.assertSerializableV2({ ...s, notes: [{ ...s.notes[0], sortKey: -0 }] }), { ok: true });
});

test('3：版 1 の操作（liftV1Op）が作る場所・予定の行（undefined の欄を含む）も保存の直前の検査を通る', () => {
  const c = clock();
  const ctx = { ...c, t: (k) => k };
  let { s } = seeded(c);
  let r = V2.liftV1Op(s, (v1) => Store.addPlace(v1, { name: 'Café', tripId: 1 }, ctx));
  assert.equal(r.ok, true);
  assert.deepEqual(V2.assertSerializableV2(r.state), { ok: true });
  r = V2.liftV1Op(r.state, (v1) => Store.addEvent(v1, { tripId: 1, title: 'Lunch', startsLocal: '2026-12-21T12:00', tz: 'UTC' }, ctx));
  assert.equal(r.ok, true);
  assert.deepEqual(V2.assertSerializableV2(r.state), { ok: true });
  r = V2.liftV1Op(r.state, (v1) => Store.setRecordPlace(v1, 10, r.state.places[0].id, ctx));
  assert.deepEqual(V2.assertSerializableV2(r.state), { ok: true });
});

// ─── 4：添付の相対パスが外を指しても、削除の操作はアプリの外のパスを返さない ──────────────────────────

const BAD_PATHS = ['../../SQLite/travelrate.db', '/var/mobile/x.db', 'attachments/../../x.db', 'C:/Windows/x', 'attachments\\x.pdf', 'attachments/sub/x.pdf', 'file:///x', '', 'x.pdf', 'attachments/.hidden'];

function withBadAttachments() {
  const { s, c } = seeded();
  const owners = [{ type: 'trip' }, { type: 'event', id: 'ev1' }, { type: 'note', id: 'n' }, { type: 'listItem', id: 'i' }];
  let st = {
    ...s,
    notes: [note()],
    listItems: [listItem({ tripId: 1, listKind: 'packing' })],
    attachments: [],
  };
  BAD_PATHS.forEach((p, k) => { st.attachments.push(att({ id: `bad${k}`, relPath: p, owner: owners[k % 4] })); });
  st.attachments.push(att({ id: 'good', relPath: 'attachments/good.pdf', owner: { type: 'note', id: 'n' } }));
  st = { ...st, attachments: [...st.attachments, att({ id: 'orphan', relPath: '../../x', owner: { type: 'note', id: 'gone' } })] };
  return { st: deepFreeze(st), c };
}

const pathsOf = (r) => {
  const v = r.value;
  if (v && Array.isArray(v.removedAttachmentPaths)) return v.removedAttachmentPaths;
  if (v && typeof v === 'object' && 'relPath' in v) return v.relPath === null ? [] : [v.relPath];
  return [];
};

test('4：読み込みは相対パスの外れた行を invalid にしない（全データが止まるため）', () => {
  const { st } = withBadAttachments();
  const back = roundTrip(st);
  assert.equal(back.ok, true);
  assert.deepEqual(back.state.attachments.map((a) => a.relPath), st.attachments.map((a) => a.relPath));
});

test('4：どの削除の操作（deleteAttachment・deleteNote・deleteListItem・deleteEventV2・deletePlaceV2・deleteReminder）も、外のパスを返さない', () => {
  const { st, c } = withBadAttachments();
  const every = (paths, label) => { for (const p of paths) assert.ok(Attachments.isValidAttachmentRelPath(p), `${label}: ${p}`); };
  for (let k = 0; k < BAD_PATHS.length; k++) {
    const r = Attachments.deleteAttachment(st, `bad${k}`, c);
    assert.equal(r.ok, true);
    assert.equal(r.value.relPath, null, `deleteAttachment: ${BAD_PATHS[k]}`);
    assert.ok(r.state.attachments.find((a) => a.id === `bad${k}`).deletedAt, '行は論理削除する');
  }
  assert.equal(Attachments.deleteAttachment(st, 'good', c).value.relPath, 'attachments/good.pdf', '正しいパスは返す');
  const n = Notes.deleteNote(st, 'n', c);
  every(pathsOf(n), 'deleteNote');
  assert.ok(pathsOf(n).includes('attachments/good.pdf'), '正しいパスは返す');
  assert.ok(n.state.attachments.filter((a) => a.owner.type === 'note' && a.owner.id === 'n').every((a) => a.deletedAt), '持ち主が消えた添付は論理削除');
  const i = Lists.deleteListItem(st, 'i', c);
  every(pathsOf(i), 'deleteListItem');
  const ev = V2.deleteEventV2(st, 'ev1', c);
  every(pathsOf(ev), 'deleteEventV2');
  const pl = V2.deletePlaceV2(st, 'pl1', c);
  every(pathsOf(pl), 'deletePlaceV2（孤児の添付もここで論理削除される）');
  assert.ok(pl.state.attachments.find((a) => a.id === 'orphan').deletedAt);
  const rem = Reminders.deleteReminder({ ...st, reminders: [reminder()] }, 'r', c);
  every(pathsOf(rem), 'deleteReminder');
  assert.deepEqual(pathsOf(rem), []);
  // removedPaths・reconcile・全部まとめて
  every(V2.removedPaths(st.attachments), 'removedPaths');
  assert.deepEqual(V2.removedPaths(st.attachments), ['attachments/good.pdf']);
});

test('4：掃除の計画 planAttachmentCleanup も、attachments/ の下の1段のパスだけを返す', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const old = now - 3 * 86_400_000;
  const files = [...BAD_PATHS.map((p) => ({ relPath: p, modifiedAtMs: old })), { relPath: 'attachments/orphan.pdf', modifiedAtMs: old }];
  assert.deepEqual(Attachments.planAttachmentCleanup(V2.EMPTY_PROPLUS_STATE_V2, { status: 'ok' }, files, now), ['attachments/orphan.pdf']);
});

// ─── 5：id の重複・削除済みの行を生き返らせない・書き換えない ──────────────────────────────────────────

test('5：add は同じ id の行（生きている・削除済みの両方）があれば拒む：メモ・持ち物/買い物・リマインダー・添付（copy も）', () => {
  const dupClock = (id) => ({ now: () => '2026-12-02T00:00:00.000Z', newId: () => id });
  const { s } = seeded();
  const st = { ...s, notes: [note({ id: 'L' }), note({ id: 'D', deletedAt: T0 })], listItems: [listItem({ id: 'L', tripId: 1, listKind: 'packing' }), listItem({ id: 'D', deletedAt: T0, tripId: 1, listKind: 'packing' })], reminders: [reminder({ id: 'L' }), reminder({ id: 'D', deletedAt: T0 })], attachments: [att({ id: 'L', relPath: 'attachments/L.pdf' }), att({ id: 'D', relPath: 'attachments/D.pdf', deletedAt: T0 })] };
  for (const id of ['L', 'D']) {
    const c = dupClock(id);
    assert.deepEqual(codes(Notes.addNote(st, { tripId: 1, title: 't' }, c)), ['note.idDuplicate'], `note ${id}`);
    assert.deepEqual(codes(Lists.addListItem(st, { listKind: 'shopping', tripId: null, title: 't' }, c)), ['list.idDuplicate'], `list ${id}`);
    assert.deepEqual(codes(Reminders.addReminder(st, { tripId: 1, target: { type: 'none' }, title: 't', trigger: abs() }, c)), ['reminder.idDuplicate'], `reminder ${id}`);
    assert.deepEqual(codes(Attachments.addAttachment(st, { tripId: 1, owner: { type: 'trip' }, kind: 'url', title: 't', url: 'https://x.example' }, c)), ['attachment.idDuplicate'], `attachment ${id}`);
    assert.deepEqual(codes(Attachments.addAttachment(st, { id, tripId: 1, owner: { type: 'trip' }, kind: 'pdf', title: 't', relPath: `attachments/${id}.pdf`, byteSize: 1 }, clock())), ['attachment.idDuplicate'], `attachment 明示の id ${id}`);
    assert.deepEqual(codes(Lists.copyPackingFromTrip(st, 1, 2, c)), ['list.idDuplicate'], `copy ${id}`);
  }
  assert.equal(Notes.addNote(st, { tripId: 1, title: 't' }, dupClock('fresh')).ok, true);
});

test('5：更新・チェック・並べ替え・削除は生きている行だけが対象。同じ id の削除済みの行を生き返らせない・書き換えない（両方の並びで）', () => {
  const c = clock('2026-12-05T00:00:00.000Z');
  for (const order of ['deleted-first', 'live-first']) {
    const pair = (live, dead) => (order === 'deleted-first' ? [dead, live] : [live, dead]);
    const { s } = seeded();
    const deadAt = '2026-11-30T00:00:00.000Z';
    const st = deepFreeze({
      ...s,
      notes: pair(note({ id: 'X', title: 'live' }), note({ id: 'X', title: 'dead', deletedAt: deadAt, updatedAt: deadAt })),
      listItems: pair(listItem({ id: 'X', tripId: 1, listKind: 'packing', title: 'live' }), listItem({ id: 'X', tripId: 1, listKind: 'packing', title: 'dead', deletedAt: deadAt, updatedAt: deadAt })),
      reminders: pair(reminder({ id: 'X', title: 'live' }), reminder({ id: 'X', title: 'dead', deletedAt: deadAt, updatedAt: deadAt })),
      attachments: pair(att({ id: 'X', title: 'live', relPath: 'attachments/live.pdf' }), att({ id: 'X', title: 'dead', relPath: 'attachments/dead.pdf', deletedAt: deadAt, updatedAt: deadAt })),
    });
    const deadOf = (state, key) => state[key].find((r) => r.title === 'dead');
    const liveOf = (state, key) => state[key].find((r) => r.title !== 'dead');
    const check = (label, r, key, expectLiveChanged) => {
      assert.equal(r.ok, true, `${order} ${label}`);
      assert.deepEqual(deadOf(r.state, key), deadOf(st, key), `${order} ${label}: 削除済みの行は変わらない`);
      assert.ok(deadOf(r.state, key).deletedAt, `${order} ${label}: 生き返らない`);
      if (expectLiveChanged) assert.notDeepEqual(liveOf(r.state, key), liveOf(st, key), `${order} ${label}: 生きている行が変わる`);
      assert.equal(r.state[key].length, 2);
    };
    check('updateNote', Notes.updateNote(st, 'X', { title: 'live2' }, c), 'notes', true);
    check('moveNote', Notes.moveNote(st, 'X', null, c), 'notes', false);
    check('deleteNote', Notes.deleteNote(st, 'X', c), 'notes', true);
    assert.ok(liveOf(Notes.deleteNote(st, 'X', c).state, 'notes').deletedAt, 'deleteNote：生きている行が削除される');
    check('updateListItem', Lists.updateListItem(st, 'X', { memo: 'm2' }, c), 'listItems', true);
    check('setListItemChecked', Lists.setListItemChecked(st, 'X', true, c), 'listItems', true);
    check('moveListItem', Lists.moveListItem(st, 'X', null, c), 'listItems', false);
    check('deleteListItem', Lists.deleteListItem(st, 'X', c), 'listItems', true);
    check('updateReminder', Reminders.updateReminder(st, 'X', { enabled: false }, c), 'reminders', true);
    check('setReminderDone', Reminders.setReminderDone(st, 'X', true, c), 'reminders', true);
    check('deleteReminder', Reminders.deleteReminder(st, 'X', c), 'reminders', true);
    check('deleteAttachment', Attachments.deleteAttachment(st, 'X', c), 'attachments', true);
    assert.equal(Attachments.deleteAttachment(st, 'X', c).value.relPath, 'attachments/live.pdf');
    const ops = [
      { opId: 'o1', kind: 'check_list_item', targetId: 'X', at: '2026-12-05T00:00:00.000Z', deviceId: 'watch-1' },
      { opId: 'o2', kind: 'complete_reminder', targetId: 'X', at: '2026-12-05T00:00:00.000Z', deviceId: 'watch-1' },
    ];
    const w = W.applyWatchOps(st, ops, 'full', '2026-12-05T00:00:10.000Z');
    assert.deepEqual(w.results.map((x) => x.result), ['applied', 'applied']);
    check('applyWatchOps（持ち物）', { ok: true, state: w.state }, 'listItems', true);
    check('applyWatchOps（リマインダー）', { ok: true, state: w.state }, 'reminders', true);
  }
});

test('5：deletePlaceV2・deleteEventV2・reconcile は、削除済みの行の placeId・eventId・updatedAt を書き換えない', () => {
  const { s, c } = seeded();
  const deadAt = '2026-11-30T00:00:00.000Z';
  const st = deepFreeze({
    ...s,
    events: [...s.events, { ...s.events[0], id: 'evDead', placeId: 'pl1', deletedAt: deadAt, updatedAt: deadAt }, { ...s.events[0], id: 'evLive', placeId: 'pl1' }],
    notes: [note({ id: 'nDead', eventId: 'ev1', deletedAt: deadAt, updatedAt: deadAt })],
    listItems: [listItem({ id: 'iDead', placeId: 'pl1', deletedAt: deadAt, updatedAt: deadAt }), listItem({ id: 'iLive', placeId: 'pl1' })],
  });
  const p = V2.deletePlaceV2(st, 'pl1', c).state;
  assert.deepEqual(p.events.find((e) => e.id === 'evDead'), st.events.find((e) => e.id === 'evDead'));
  assert.equal(p.events.find((e) => e.id === 'evLive').placeId, null, '生きている予定の場所は外す');
  assert.deepEqual(p.listItems.find((i) => i.id === 'iDead'), st.listItems.find((i) => i.id === 'iDead'));
  assert.equal(p.listItems.find((i) => i.id === 'iLive').placeId, null);
  const e = V2.deleteEventV2(st, 'ev1', c).state;
  assert.deepEqual(e.notes.find((n) => n.id === 'nDead'), st.notes[0], '削除済みのメモの eventId・updatedAt は変えない');
  // 版 1 の deletePlace の動き（削除済みの予定の placeId も外す）は変えない
  const v1 = Store.deletePlace({ version: 1, places: st.places, links: st.links, events: st.events }, 'pl1', { ...c, t: (k) => k });
  assert.equal(v1.state.events.find((x) => x.id === 'evDead').placeId, null, '版 1 は今までどおり');
});

// ─── 6：知らない欄を残して書き戻す ─────────────────────────────────────────────────────────────────

const UNK = { zzNew: { deep: [1, { a: null }] }, zzFlag: true, zzNum: 7.5 };

function stateWithUnknown() {
  const { s } = seeded();
  const raw = JSON.parse(JSON.stringify({
    ...s,
    futureTop: { x: 1 },
    notes: [note({ ...UNK })],
    listItems: [listItem({ id: 'i', tripId: 1, listKind: 'packing', ...UNK, placeId: null }), listItem({ id: 'j', tripId: null, listKind: 'shopping', sortKey: 2, ...UNK })],
    reminders: [reminder({ id: 'r', ...UNK, target: { type: 'event', eventId: 'ev1', zzTarget: 1 }, trigger: { kind: 'relative', offsetMinutes: 10, zzTrig: [2] } })],
    attachments: [att({ id: 'a', ...UNK, owner: { type: 'note', id: 'n', zzOwner: 'o' } })],
  }));
  return raw;
}

test('6：parseProPlusStateV2 は知らない欄（行・target・trigger・owner・状態の最上位）をそのまま持ち回り、書き直しても消えない', () => {
  const raw = stateWithUnknown();
  const r = V2.parseProPlusStateV2(raw);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.notes[0].zzNew, UNK.zzNew);
  assert.equal(r.state.listItems[1].zzFlag, true);
  assert.equal(r.state.reminders[0].zzNum, 7.5);
  assert.deepEqual(r.state.reminders[0].target, { type: 'event', eventId: 'ev1', zzTarget: 1 });
  assert.deepEqual(r.state.reminders[0].trigger, { kind: 'relative', offsetMinutes: 10, zzTrig: [2] });
  assert.deepEqual(r.state.attachments[0].owner, { type: 'note', id: 'n', zzOwner: 'o' });
  assert.deepEqual(r.state.futureTop, { x: 1 });
  // 読んで → 書いて → 読み直しても同じ（古い Build が保存し直しても、新しい Build の欄が残る）
  const again = roundTrip(r.state);
  assert.equal(again.ok, true);
  assert.deepEqual(again.state, r.state);
  assert.deepEqual(V2.assertSerializableV2(r.state), { ok: true });
  // 知っている欄の検査は今までどおり（知らない欄があっても、必須の欄が欠けた行は invalid）
  assert.deepEqual(V2.parseProPlusStateV2({ ...raw, notes: [{ ...raw.notes[0], title: undefined }] }), { ok: false, reason: 'invalid' });
});

test('6：__proto__・constructor・prototype のキーは持ち回らない（原型を汚さない）', () => {
  const base = stateWithUnknown();
  // JSON.parse は `__proto__` を自分の欄として作る（代入ではなく定義）。その形の入力で、行にも状態の最上位にも入れる
  const top = JSON.parse(`{"version":2,"places":[],"links":[],"events":[],"__proto__":{"pTop":1},"constructor":1,"prototype":2,"topKeep":1,"notes":[${JSON.stringify(base.notes[0]).slice(0, -1)},"__proto__":{"polluted":1},"constructor":{"x":1},"prototype":{"y":2},"keep":3}]}`);
  assert.equal(Object.prototype.hasOwnProperty.call(top, '__proto__'), true, '入力は __proto__ を自分の欄として持つ');
  const r = V2.parseProPlusStateV2(top);
  assert.equal(r.ok, true);
  const n = r.state.notes[0];
  assert.equal(Object.getPrototypeOf(n), Object.prototype);
  assert.equal(n.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(n, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(n, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(n, 'prototype'), false);
  assert.equal(n.keep, 3);
  assert.equal(Object.getPrototypeOf(r.state), Object.prototype);
  assert.equal(r.state.pTop, undefined);
  assert.equal(r.state.topKeep, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(r.state, 'constructor'), false);
  assert.equal(({}).polluted, undefined);
});

test('6：操作（更新・チェック・並べ替え・削除・Watch の操作）は知らない欄を落とさない', () => {
  const c = clock('2026-12-05T00:00:00.000Z');
  const st = V2.parseProPlusStateV2(stateWithUnknown()).state;
  const keeps = (state, key, id) => { const row = state[key].find((r) => r.id === id); assert.deepEqual(row.zzNew, UNK.zzNew, `${key}:${id}`); assert.equal(row.zzFlag, true); };
  keeps(Notes.updateNote(st, 'n', { title: 'x', pinned: true }, c).state, 'notes', 'n');
  keeps(Notes.moveNote(st, 'n', null, c).state, 'notes', 'n');
  keeps(Notes.deleteNote(st, 'n', c).state, 'notes', 'n');
  keeps(Lists.updateListItem(st, 'i', { title: 'x' }, c).state, 'listItems', 'i');
  keeps(Lists.setListItemChecked(st, 'i', true, c).state, 'listItems', 'i');
  keeps(Lists.moveListItem(st, 'i', null, c).state, 'listItems', 'i');
  keeps(Lists.deleteListItem(st, 'i', c).state, 'listItems', 'i');
  const u = Reminders.updateReminder(st, 'r', { title: 'new', enabled: false }, c).state;
  keeps(u, 'reminders', 'r');
  assert.deepEqual(u.reminders[0].target, { type: 'event', eventId: 'ev1', zzTarget: 1 }, '渡さなかった target は知らない欄ごと残る');
  assert.deepEqual(u.reminders[0].trigger, { kind: 'relative', offsetMinutes: 10, zzTrig: [2] });
  const u2 = Reminders.updateReminder(st, 'r', { trigger: { kind: 'relative', offsetMinutes: 20, junk: 1 }, target: { type: 'event', eventId: 'ev1', junk: 2 } }, c).state;
  assert.deepEqual(u2.reminders[0].trigger, { kind: 'relative', offsetMinutes: 20 }, '入力の知らない欄は行に入れない');
  assert.deepEqual(u2.reminders[0].target, { type: 'event', eventId: 'ev1' });
  keeps(Reminders.setReminderDone(st, 'r', true, c).state, 'reminders', 'r');
  keeps(Reminders.deleteReminder(st, 'r', c).state, 'reminders', 'r');
  keeps(Attachments.deleteAttachment(st, 'a', c).state, 'attachments', 'a');
  keeps(Notes.deleteNote(st, 'n', c).state, 'attachments', 'a');
  const w = W.applyWatchOps(st, [
    { opId: 'o1', kind: 'check_list_item', targetId: 'i', at: '2026-12-05T00:00:00.000Z', deviceId: 'watch-1' },
    { opId: 'o2', kind: 'complete_reminder', targetId: 'r', at: '2026-12-05T00:00:00.000Z', deviceId: 'watch-1' },
  ], 'full', '2026-12-05T00:00:10.000Z');
  keeps(w.state, 'listItems', 'i');
  keeps(w.state, 'reminders', 'r');
  assert.equal(w.state.futureTop.x, 1, '状態の最上位の知らないキーも残る');
  assert.equal(Notes.addNote(st, { tripId: 1, title: 'new' }, c).state.futureTop.x, 1);
  assert.equal(V2.deleteEventV2(st, 'ev1', c).state.futureTop.x, 1);
  assert.equal(V2.reconcileWithRecordsV2({ ...st, links: [{ historyId: 1, placeId: 'pl1' }] }, new Set(), c).futureTop.x, 1);
  assert.equal(V2.liftV1Op(st, (v1) => Store.addPlace(v1, { name: 'P', tripId: 1 }, { ...c, t: (k) => k })).state.futureTop.x, 1);
});

test('6：射影・検索・通知には知らない欄を出さない（INV-19 の許可リストのまま）', () => {
  const c = clock('2026-12-05T00:00:00.000Z');
  const raw = stateWithUnknown();
  const marked = JSON.parse(JSON.stringify(raw).replaceAll('zzNew', 'zzSECRETFIELD').replaceAll('zzTrig', 'zzSECRETTRIG'));
  const st = V2.parseProPlusStateV2({ ...marked, reminders: marked.reminders.map((r) => ({ ...r, trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'UTC', zzSECRETTRIG: 1 } })) }).state;
  const sn = J.buildWidgetSnapshot({ state: st, access: 'full', loadStatus: { status: 'ok' }, now: new Date('2026-12-20T00:00:00.000Z'), trip: { id: 1, name: 't' }, tz: 'UTC', endedTripIds: NO_ENDED });
  assert.ok(sn.snapshot.packing.items.length > 0 && sn.snapshot.reminders.length === 1, '中身は出ている');
  assert.ok(!JSON.stringify(sn).includes('zzSECRET'));
  const p = N.planNotifications({ state: st, access: 'full', loadStatus: { status: 'ok' }, now: new Date('2026-12-20T00:00:00.000Z'), scheduled: {}, endedTripIds: NO_ENDED });
  assert.equal(p.desired.length, 1);
  assert.ok(!JSON.stringify(p).includes('zzSECRET'));
  assert.deepEqual(Object.keys(p.desired[0]).sort(), ['eventTitle', 'fireAt', 'reminderId', 'sig', 'title']);
  const q = Q.searchProPlus(st, 't', { });
  const all = JSON.stringify(Q.searchProPlus({ ...st, notes: [{ ...st.notes[0], title: 'findme' }], listItems: [{ ...st.listItems[0], title: 'findme' }], reminders: [{ ...st.reminders[0], title: 'findme' }], attachments: [{ ...st.attachments[0], title: 'findme' }] }, 'findme'));
  assert.ok(all.includes('findme'), '検索には当たる');
  assert.ok(!all.includes('zzSECRET'), '検索の結果に知らない欄を出さない（target・trigger・owner の中も）');
  assert.ok(!all.includes('zzOwner') && !all.includes('zzTarget'));
  void q; void c;
});

// ─── 8：数値は設定のファイルへ ───────────────────────────────────────────────────────────────────────

test('8：添付の掃除の猶予（24時間）と拡張子の長さの上限は src/config/proplus-limits.ts にあり、core に数を書かない', () => {
  assert.equal(Limits.attachmentCleanupGraceMs, 24 * 60 * 60 * 1000);
  assert.equal(Limits.attachmentExtMaxLength, 8);
  assert.equal(Attachments.ATTACHMENT_CLEANUP_GRACE_MS, Limits.attachmentCleanupGraceMs);
  const src = fs.readFileSync(new URL('./proplus-attachments-core.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!/24\s*\*\s*60/.test(src) && !/86_?400/.test(src), '掃除の猶予の数が core に残っている');
  assert.ok(!/slice\(0,\s*8\)/.test(src), '拡張子の長さの数が core に残っている');
  assert.equal(Attachments.attachmentRelPath('abc', '.jpegjpegjpeg'), `attachments/abc.${'jpegjpegjpeg'.slice(0, Limits.attachmentExtMaxLength)}`);
  // 境目：猶予ちょうどの古さは消さない・1ms 超えると消す
  const now = Date.parse('2026-12-10T00:00:00Z');
  const f = (ms) => [{ relPath: 'attachments/o.pdf', modifiedAtMs: ms }];
  assert.deepEqual(Attachments.planAttachmentCleanup(V2.EMPTY_PROPLUS_STATE_V2, { status: 'ok' }, f(now - Limits.attachmentCleanupGraceMs), now), []);
  assert.deepEqual(Attachments.planAttachmentCleanup(V2.EMPTY_PROPLUS_STATE_V2, { status: 'ok' }, f(now - Limits.attachmentCleanupGraceMs - 1), now), ['attachments/o.pdf']);
});

// ─── 9：文字数の上限はコードポイントで数える ─────────────────────────────────────────────────────────

test('9：絵文字（UTF-16 で2つ分）を上限ちょうどまで入れられ、1つ超えると拒む（題名・本文・メモ・分類・添付の題名・URL）', () => {
  const E = '😀';
  assert.equal(E.length, 2);
  const { s, c } = seeded();
  const rep = (n) => E.repeat(n);
  // メモ
  assert.equal(Notes.addNote(s, { tripId: 1, title: rep(80), body: rep(5000) }, c).ok, true);
  assert.deepEqual(codes(Notes.addNote(s, { tripId: 1, title: rep(81) }, c)), ['note.titleTooLong']);
  assert.deepEqual(codes(Notes.addNote(s, { tripId: 1, title: 't', body: rep(5001) }, c)), ['note.bodyTooLong']);
  const n = Notes.addNote(s, { tripId: 1, title: 't' }, c);
  assert.equal(Notes.updateNote(n.state, n.value.id, { title: rep(80), body: rep(5000) }, c).ok, true);
  assert.deepEqual(codes(Notes.updateNote(n.state, n.value.id, { title: rep(81) }, c)), ['note.titleTooLong']);
  // 持ち物・買い物
  assert.equal(Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: rep(80), memo: rep(500), category: rep(30) }, c).ok, true);
  assert.deepEqual(codes(Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: rep(81) }, c)), ['list.titleTooLong']);
  assert.deepEqual(codes(Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: 't', memo: rep(501) }, c)), ['list.memoTooLong']);
  assert.deepEqual(codes(Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: 't', category: rep(31) }, c)), ['list.categoryTooLong']);
  // リマインダー
  const rem = { tripId: 1, target: { type: 'none' }, trigger: abs() };
  assert.equal(Reminders.addReminder(s, { ...rem, title: rep(80) }, c).ok, true);
  assert.deepEqual(codes(Reminders.addReminder(s, { ...rem, title: rep(81) }, c)), ['reminder.titleTooLong']);
  // 添付の題名・URL
  const url = { tripId: 1, owner: { type: 'trip' }, kind: 'url' };
  assert.equal(Attachments.addAttachment(s, { ...url, title: rep(80), url: 'https://x.example/' }, c).ok, true);
  assert.deepEqual(codes(Attachments.addAttachment(s, { ...url, title: rep(81), url: 'https://x.example/' }, c)), ['attachment.titleTooLong']);
  const prefix = 'https://x.example/';
  // URL の上限は、直した後の値（`href`）で見る（W-17 の続き・単位 1）。絵文字は href では %F0%9F%98%80（12 文字）になるので、元の文字数では数えない
  const asciiRep = (n) => 'a'.repeat(n);
  assert.equal(Attachments.isHttpsUrl(prefix + asciiRep(Limits.attachmentUrlMax - prefix.length)), true, 'URL は href の長さで 2048');
  assert.equal(Attachments.isHttpsUrl(prefix + asciiRep(Limits.attachmentUrlMax - prefix.length + 1)), false);
  const emojiHref = (n) => Attachments.normalizeHttpsUrl(prefix + rep(n));
  const fit = Math.floor((Limits.attachmentUrlMax - prefix.length) / 12);
  assert.equal(emojiHref(fit)?.length, prefix.length + fit * 12, '絵文字は href で 12 文字');
  assert.equal(emojiHref(fit + 1), null, '直した後の長さが上限を超えれば断る');
  // 結合文字・ZWJ の絵文字は構成要素ごとに数える（見た目の1文字では数えない）
  assert.deepEqual(codes(Notes.addNote(s, { tripId: 1, title: '👨‍👩‍👧'.repeat(20) }, c)), ['note.titleTooLong'], '👨‍👩‍👧 は5コードポイント');
  // 巨大な文字列は数えずに拒む
  assert.deepEqual(codes(Notes.addNote(s, { tripId: 1, title: 'x'.repeat(1e6) }, c)), ['note.titleTooLong']);
  assert.equal(V2.exceedsMaxChars('a'.repeat(80), 80), false);
  assert.equal(V2.exceedsMaxChars('a'.repeat(81), 80), true);
  assert.equal(V2.exceedsMaxChars(rep(80), 80), false);
  assert.equal(V2.exceedsMaxChars('\ud800'.repeat(80), 80), false, '孤立したサロゲートも1');
  // 版 1 の数え方は変えない（予定の題名は今までどおり UTF-16 の長さ）
  const ctx = { ...c, t: (k) => k };
  assert.equal(Store.addEvent(Store.EMPTY_PROPLUS_STATE, { tripId: 1, title: rep(80), startsLocal: '2026-12-21T10:00', tz: 'UTC' }, ctx).ok, false, '版 1：予定の題名は絵文字40個まで（変えない）');
});

// ─── 10：版 1 の3配列の検査を「緩める」変異が落ちるテスト ──────────────────────────────────────────────

test('10：parseProPlusStateV2 は版 1 の3配列の検査を欄ごとに守る（必須の欄の欠け・型の違い・null の行・配列でない）。版 1 と同じ判定の比較だけでは、両方が緩む変異に気づけない', () => {
  const okPlace = { id: 'p', name: 'n' };
  const okLink = { historyId: 1, placeId: 'p' };
  const okEvent = { id: 'e', tripId: 1, startsLocal: '2026-12-20T09:00' };
  const base = { version: 2, places: [okPlace], links: [okLink], events: [okEvent] };
  assert.equal(V2.parseProPlusStateV2(base).ok, true);
  assert.equal(Store.parseProPlusState({ ...base, version: 1 }).ok, true);
  const bad = {
    'places が配列でない': { places: 'x' }, 'places が無い': { places: undefined }, 'places の null の行': { places: [okPlace, null] },
    'places：id が無い': { places: [{ name: 'n' }] }, 'places：id が数': { places: [{ id: 1, name: 'n' }] }, 'places：name が無い': { places: [{ id: 'p' }] }, 'places：name が数': { places: [{ id: 'p', name: 3 }] },
    'links が配列でない': { links: {} }, 'links が無い': { links: undefined }, 'links の null の行': { links: [okLink, null] },
    'links：historyId が無い': { links: [{ placeId: 'p' }] }, 'links：historyId が文字': { links: [{ historyId: '1', placeId: 'p' }] },
    'links：placeId が無い': { links: [{ historyId: 1 }] }, 'links：placeId が数': { links: [{ historyId: 1, placeId: 2 }] },
    'events が配列でない': { events: 1 }, 'events が無い': { events: undefined }, 'events の null の行': { events: [okEvent, null] },
    'events：id が無い': { events: [{ tripId: 1, startsLocal: 's' }] }, 'events：id が数': { events: [{ id: 1, tripId: 1, startsLocal: 's' }] },
    'events：tripId が無い': { events: [{ id: 'e', startsLocal: 's' }] }, 'events：tripId が文字': { events: [{ id: 'e', tripId: '1', startsLocal: 's' }] },
    'events：startsLocal が無い': { events: [{ id: 'e', tripId: 1 }] }, 'events：startsLocal が数': { events: [{ id: 'e', tripId: 1, startsLocal: 5 }] },
  };
  for (const [label, patch] of Object.entries(bad)) {
    assert.deepEqual(V2.parseProPlusStateV2({ ...base, ...patch }), { ok: false, reason: 'invalid' }, `版 2：${label}`);
    assert.deepEqual(Store.parseProPlusState({ ...base, version: 1, ...patch }), { ok: false, reason: 'invalid' }, `版 1：${label}`);
    assert.equal(Store.hasValidV1Arrays({ ...base, ...patch }), false, `hasValidV1Arrays：${label}`);
  }
  // 版 1 が見ない欄は見ない（厳しくしない：INV-15）
  assert.equal(V2.parseProPlusStateV2({ ...base, places: [{ id: 'p', name: '' }], events: [{ id: 'e', tripId: 0, startsLocal: '' }], links: [{ historyId: -1, placeId: '' }] }).ok, true);
});

test('10：版 1 の3配列の値は、そのまま通す（変えない・同じ配列の中身）', () => {
  const raw = { version: 2, places: [{ id: 'p', name: 'n', extra: { z: 1 } }], links: [{ historyId: 1, placeId: 'p', e: 1 }], events: [{ id: 'e', tripId: 1, startsLocal: 's', q: [1] }] };
  const r = V2.parseProPlusStateV2(raw);
  assert.equal(r.ok, true);
  assert.equal(r.state.places, raw.places);
  assert.equal(r.state.links, raw.links);
  assert.equal(r.state.events, raw.events);
});
