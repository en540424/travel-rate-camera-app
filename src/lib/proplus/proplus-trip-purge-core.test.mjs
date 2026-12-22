/**
 * PX-07 `purgeTripFromState`（設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-4・§12 の HD-03）。
 * 表の組み合わせと、無作為の状態（種を固定）。期待値は実装の関数を使わずに書く。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { deepFreeze, rng, V2 } from './proplus-v2-fixtures.mjs';

const { purgeTripFromState } = await import('./proplus-trip-purge-core.ts');

const AT = '2026-11-01T00:00:00.000Z';
const NOW = '2026-12-23T12:00:00.000Z';
const X = 1;
const base = (id, o = {}) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null, ...o });

const place = (id, tripId, o) => base(id, { name: id, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId, ...o });
const event = (id, tripId, o) => base(id, { tripId, kind: 'meal', title: id, startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', ...o });
const note = (id, tripId, o) => base(id, { tripId, eventId: null, title: id, body: '', pinned: false, sortKey: 0, ...o });
const item = (id, tripId, o) => base(id, { listKind: 'shopping', tripId, title: id, quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 0, sourceItemId: null, ...o });
const packing = (id, tripId, o) => item(id, tripId, { listKind: 'packing', ...o });
const reminder = (id, tripId, o) => base(id, { tripId, target: { type: 'none' }, title: id, trigger: { kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'UTC' }, enabled: true, doneAt: null, ...o });
const attach = (id, tripId, o) => base(id, { tripId, owner: { type: 'trip' }, kind: 'pdf', title: id, relPath: `attachments/${id}.pdf`, url: null, mime: null, byteSize: 1, ...o });

const state = (o = {}) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, ...o });
const purge = (s, live = [], tripId = X) => {
  const r = purgeTripFromState(deepFreeze(s), tripId, new Set(live), NOW);
  deepEqual(V2.assertSerializableV2(r.state), { ok: true });
  return r;
};
const ids = (rows) => rows.map((r) => r.id);
const ROW_ARRAYS = ['events', 'notes', 'listItems', 'reminders', 'attachments'];

test('5 つの配列：tripId が X の行は論理削除済みも取り除き、ほかの旅行の行は同じ参照のまま順も同じ', () => {
  const make = (fn) => [fn('a', X), fn('b', 2), fn('c', X, { deletedAt: AT }), fn('d', 2, { deletedAt: AT })];
  const s = state({ events: make(event), notes: make(note), listItems: make(item), reminders: make(reminder), attachments: make(attach) });
  const r = purge(s);
  for (const k of ROW_ARRAYS) {
    deepEqual(ids(r.state[k]), ['b', 'd'], k);
    equal(r.state[k][0], s[k][1], k);
    equal(r.state[k][1], s[k][3], k);
  }
});

test('旅行の無い買い物は残し、そこに付いた tripId = X の添付は消す。消すパスは論理削除済みの添付の物も返す', () => {
  const s = state({
    listItems: [item('free', null)],
    attachments: [attach('onFree', X, { owner: { type: 'listItem', id: 'free' } }), attach('gone', X, { deletedAt: AT })],
  });
  const r = purge(s);
  equal(r.state.listItems, s.listItems);
  deepEqual(r.state.attachments, []);
  deepEqual(r.removedAttachmentPaths, ['attachments/onFree.pdf', 'attachments/gone.pdf']);
});

test('添付の持ち主が別：行の tripId だけで決める（持ち主・対象はたどらない）', () => {
  const s = state({
    events: [event('evX', X), event('ev2', 2)],
    attachments: [attach('a2onX', 2, { owner: { type: 'event', id: 'evX' } }), attach('aXon2', X, { owner: { type: 'event', id: 'ev2' } })],
    reminders: [reminder('r2', 2, { target: { type: 'event', eventId: 'evX' } })],
    notes: [note('n2', 2, { eventId: 'evX' })],
  });
  const r = purge(s);
  deepEqual(ids(r.state.attachments), ['a2onX']);
  equal(r.state.attachments[0], s.attachments[0]);
  equal(r.state.reminders, s.reminders);
  equal(r.state.notes, s.notes);
  deepEqual(r.removedAttachmentPaths, ['attachments/aXon2.pdf']);
});

test('添付のパス：残る行（論理削除済みも）が指す同じパスは返さない・重複は 1 つ・壊れたパスと url は返さない', () => {
  const s = state({
    attachments: [
      attach('x1', X, { relPath: 'attachments/shared.pdf' }), attach('k1', 2, { relPath: 'attachments/shared.pdf' }),
      attach('x2', X, { relPath: 'attachments/dead.pdf' }), attach('k2', 2, { relPath: 'attachments/dead.pdf', deletedAt: AT }),
      attach('x3', X, { relPath: 'attachments/twice.pdf' }), attach('x4', X, { relPath: 'attachments/twice.pdf' }),
      attach('x5', X, { relPath: '../photos/a.jpg' }), attach('x6', X, { relPath: 'attachments/../x' }),
      attach('x7', X, { kind: 'url', relPath: null, url: 'https://x.example/a' }),
    ],
  });
  const r = purge(s);
  deepEqual(r.removedAttachmentPaths, ['attachments/twice.pdf']);
  deepEqual(ids(r.state.attachments), ['k1', 'k2']);
});

/** X で登録した場所 p 1 つと、それを使う行の組み合わせ */
const USERS = [
  ['別の旅行の生きた予定', { events: [event('e', 2, { placeId: 'p' })] }, [], true],
  ['別の旅行の生きた買い物', { listItems: [item('i', 2, { placeId: 'p' })] }, [], true],
  ['別の旅行の生きた持ち物', { listItems: [packing('i', 2, { placeId: 'p' })] }, [], true],
  ['旅行の無い買い物', { listItems: [item('i', null, { placeId: 'p' })] }, [], true],
  ['残る記録の紐付け', { links: [{ historyId: 10, placeId: 'p' }] }, [10], true],
  ['別の旅行の論理削除済みの予定だけ', { events: [event('e', 2, { placeId: 'p', deletedAt: AT })] }, [], false],
  ['別の旅行の論理削除済みの買い物だけ', { listItems: [item('i', 2, { placeId: 'p', deletedAt: AT })] }, [], false],
  ['X の予定・買い物・持ち物だけ', { events: [event('e', X, { placeId: 'p' })], listItems: [item('i', X, { placeId: 'p' }), packing('k', X, { placeId: 'p' })] }, [], false],
  ['X の記録か DB に無い記録の紐付けだけ', { links: [{ historyId: 99, placeId: 'p' }] }, [10], false],
  ['メモ・リマインダー・添付だけ（場所は指さない）', { notes: [note('n', 2)], reminders: [reminder('r', 2)], attachments: [attach('a', 2)] }, [], false],
];

test('場所（tripId = X）：残る行が使っていれば tripId を null にして残し、使っていなければ取り除く（論理削除済みの場所も同じ）', () => {
  for (const [label, rows, live, kept] of USERS) {
    for (const deletedAt of [null, AT]) {
      const s = state({ places: [place('p', X, { deletedAt, extra: { n: 1 } })], ...rows });
      const r = purge(s, live);
      deepEqual(r.state.places, kept ? [{ ...s.places[0], tripId: null, updatedAt: NOW }] : [], `${label} deletedAt=${deletedAt}`);
    }
  }
});

test('場所（tripId が null・別の旅行）は、紐付けが切れても触れない', () => {
  const s = state({ places: [place('n', null), place('o', 2)], links: [{ historyId: 99, placeId: 'n' }, { historyId: 98, placeId: 'o' }] });
  const r = purge(s);
  equal(r.state.places, s.places);
  deepEqual(r.state.links, []);
});

test('紐付け：liveHistoryIds に在る物だけ残す（X が無くても死んだ紐付けは消える）', () => {
  const s = state({ links: [{ historyId: 10, placeId: 'p', extra: 1 }, { historyId: 11, placeId: 'p' }] });
  const r = purge(s, [10]);
  deepEqual(r.state.links, [{ historyId: 10, placeId: 'p', extra: 1 }]);
  equal(r.state.links[0], s.links[0]);
  notEqual(r.state, s);
});

test('X が無い・もう取り除いた後：渡した状態と同じ参照を返し、パスは空', () => {
  const s = state({
    places: [place('p', 2)], links: [{ historyId: 10, placeId: 'p' }], events: [event('e', 2)], notes: [note('n', 2)],
    listItems: [item('i', null)], reminders: [reminder('r', 2)], attachments: [attach('a', 2)],
  });
  for (const input of [s, V2.EMPTY_PROPLUS_STATE_V2]) {
    const r = purge(input, [10]);
    equal(r.state, input);
    deepEqual(r.removedAttachmentPaths, []);
  }
});

test('変わった時も、変わらない配列は同じ参照。最上位と行の未知の欄は残る。X の場所だけがある時も変わりになる', () => {
  const s = state({ futureTop: { a: [1] }, events: [event('e', 2, { future: 'z' })], notes: [note('n', X)], places: [place('o', 2)] });
  const r = purge(s);
  deepEqual(r.state.futureTop, { a: [1] });
  equal(r.state.events, s.events);
  equal(r.state.places, s.places);
  equal(r.state.links, s.links);
  deepEqual(r.state.notes, []);
  const only = state({ places: [place('p', X)] });
  deepEqual(purge(only).state.places, []);
});

function randomState(seed) {
  const rand = rng(seed);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const trip = () => pick([X, X, 2, 3]);
  const many = (n, fn) => Array.from({ length: Math.floor(rand() * n) }, (_, k) => fn(k));
  const dead = () => (rand() < 0.25 ? { deletedAt: AT } : {});
  const extra = () => (rand() < 0.2 ? { future: Math.floor(rand() * 9) } : {});
  const pid = () => (rand() < 0.3 ? null : `p${Math.floor(rand() * 8)}`);
  const rel = () => (rand() < 0.1 ? null : `attachments/f${Math.floor(rand() * 8)}.pdf`);
  return {
    live: new Set(many(10, () => Math.floor(rand() * 12))),
    s: state({
      places: many(9, (k) => place(`p${k}`, pick([X, X, 2, null]), { ...dead(), ...extra() })),
      links: many(8, (k) => ({ historyId: k + Math.floor(rand() * 5), placeId: `p${Math.floor(rand() * 8)}` })),
      events: many(6, (k) => event(`e${k}`, trip(), { placeId: pid(), ...dead(), ...extra() })),
      notes: many(5, (k) => note(`n${k}`, trip(), { ...dead(), ...extra() })),
      listItems: many(7, (k) => (rand() < 0.5 ? item(`i${k}`, pick([X, 2, 3, null]), { placeId: pid(), ...dead() }) : packing(`i${k}`, trip(), { placeId: pid(), ...dead() }))),
      reminders: many(5, (k) => reminder(`r${k}`, trip(), { ...dead(), ...extra() })),
      attachments: many(8, (k) => attach(`a${k}`, trip(), { relPath: rel(), ...dead(), ...extra() })),
    }),
  };
}

test('無作為の状態（種 1〜2000）：X に関わる物が残らない・ほかの旅行の行は元と同じ・2 回目は同じ参照', () => {
  const seen = { nulled: 0, removedPlace: 0, paths: 0, sharedPath: 0 };
  for (let seed = 1; seed <= 2000; seed++) {
    const { s, live } = randomState(seed);
    const before = JSON.stringify(s);
    const r = purge(s, live);
    const at = `seed=${seed}`;
    equal(JSON.stringify(s), before, at);

    for (const k of ROW_ARRAYS) {
      const expected = s[k].filter((row) => row.tripId !== X);
      equal(r.state[k].length, expected.length, `${at} ${k}`);
      expected.forEach((row, n) => equal(r.state[k][n], row, `${at} ${k}`));
    }
    deepEqual(r.state.links, s.links.filter((l) => live.has(l.historyId)), at);

    const usedBy = (id) =>
      [...r.state.events, ...r.state.listItems].some((row) => row.deletedAt === null && row.placeId === id) ||
      r.state.links.some((l) => l.placeId === id);
    const expectedPlaces = [];
    for (const p of s.places) {
      if (p.tripId !== X) expectedPlaces.push(p);
      else if (usedBy(p.id)) { expectedPlaces.push({ ...p, tripId: null, updatedAt: NOW }); seen.nulled++; }
      else seen.removedPlace++;
    }
    deepEqual(r.state.places, expectedPlaces, at);
    for (const p of r.state.places) notEqual(p.tripId, X, at);
    for (const p of s.places.filter((q) => q.tripId !== X)) ok(r.state.places.includes(p), at);

    const kept = new Set(r.state.attachments.map((a) => a.relPath));
    const gone = s.attachments.filter((a) => a.tripId === X && a.relPath !== null).map((a) => a.relPath);
    deepEqual([...r.removedAttachmentPaths].sort(), [...new Set(gone.filter((p) => !kept.has(p)))].sort(), at);
    seen.paths += r.removedAttachmentPaths.length;
    seen.sharedPath += gone.filter((p) => kept.has(p)).length;

    const again = purge(r.state, live);
    equal(again.state, r.state, at);
    deepEqual(again.removedAttachmentPaths, [], at);
  }
  for (const [k, n] of Object.entries(seen)) ok(n > 0, `組み合わせが出ていない：${k}`);
});
