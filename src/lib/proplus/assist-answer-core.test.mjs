/**
 * PP-09 の U6（`assist-answer-core.ts`）：AI の答えの検査と、確認する案への変換。設計書 §5-1〜§5-5。
 * 実行：node --test src/lib/proplus/assist-answer-core.test.mjs（npm test に含まれる）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { importAllowViolations, bannedIdentifierViolations } from './static-ast-rules.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const A = await import('./assist-answer-core.ts');
const C = await import('./assist-contract-core.ts');
const { assistMaskLinks } = await import('./assist-links-core.ts');
const V2 = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const t = createTranslator(DICTIONARIES, 'ja');
const sample = JSON.parse(fs.readFileSync(new URL('./assist-contract-sample.json', import.meta.url), 'utf8'));
const AT = '2026-12-01T00:00:00.000Z';
const NOW = new Date('2026-12-20T00:00:00Z');
const noLinks = () => ({ urls: new Map(), literal: new Set() });
const linksOf = (urls, literal = []) => ({ urls: new Map(Object.entries(urls).map(([n, u]) => [Number(n), u])), literal: new Set(literal) });
const base = (id) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null });

const event = (id, over = {}) => ({
  ...base(id), tripId: 1, kind: 'sightseeing', title: id, startsLocal: '2026-12-29T09:00', endsLocal: '2026-12-29T11:00',
  tz: 'Europe/Paris', allDay: false, placeId: null, memo: 'memo', ...over,
});
const place = (id, over = {}) => ({
  ...base(id), name: id, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: 1, ...over,
});
const item = (id, title, over = {}) => ({
  ...base(id), listKind: 'packing', tripId: 1, title, quantity: null, category: null, phase: null, checked: false, checkedAt: null,
  placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...over,
});
const note = (id, over = {}) => ({ ...base(id), tripId: 1, eventId: null, title: 'memo title', body: 'memo body', pinned: false, sortKey: 1, ...over });
const stateOf = (over = {}) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, ...over });

/** 番号 1.. の順に並べた表。`[kind, row]` */
function refsOf(list, noteId = null) {
  return {
    noteId,
    links: noLinks(),
    byNumber: new Map(list.map(([kind, row], k) => [k + 1, kind === 'record'
      ? { kind, id: row.id, category: row.category ?? null }
      : { kind, id: row.id, updatedAt: row.updatedAt }])),
  };
}

const proposal = (kind, over = {}) => ({
  kind, ref: 0, ref2: 0, title: '', date: '', start: '', end: '', category: '', text: '', reason: '', ...over,
});
const answer = (proposals, over = {}) => ({ answer: 'ok', refs: [], proposals, discarded: 0, quota: { text_remaining: 1 }, ...over });
const read = (use, body, over = {}) => A.readAssistAnswer(body, {
  use, refs: refsOf([]), state: stateOf(), tripId: 1, editable: true, t, ...over,
});

/** 予定 1 件を相手にした `move_event` */
function move(e, fields) {
  const r = read('schedule_improve', answer([proposal('move_event', { ref: 1, ...fields })]), {
    state: stateOf({ events: [e] }), refs: refsOf([['event', e]]),
  });
  assert.equal(r.ok, true);
  assert.equal(r.drafts.length + r.discarded, 1);
  return r.drafts[0]?.change.after ?? null;
}

// ─── 見本 7 組 ───────────────────────────────────────────────────────────────────

const SAMPLE_URL = 'https://booking.example/r/1';

/** 見本の送る形から、端末の状態と番号の表を組み立てる */
function world(q) {
  const state = stateOf();
  const byNumber = new Map();
  const places = new Map();
  for (const e of q.events) {
    let placeId = null;
    if (e.place !== '') {
      placeId = `pl-of-${e.n}`;
      state.places = [...state.places, place(placeId, { name: e.place })];
    }
    const row = event(`ev${e.n}`, {
      title: e.title, kind: e.kind, startsLocal: e.start, endsLocal: e.end || null, allDay: e.all_day, tz: e.tz, placeId,
    });
    state.events = [...state.events, row];
    byNumber.set(e.n, { kind: 'event', id: row.id, updatedAt: AT });
  }
  for (const i of q.items) {
    state.listItems = [...state.listItems, item(`it${i.n}`, i.title, { listKind: i.list, category: i.category || null })];
    byNumber.set(i.n, { kind: 'listItem', id: `it${i.n}`, updatedAt: AT });
  }
  for (const p of q.places) {
    places.set(p.n, p.name);
    state.places = [...state.places, place(`pl${p.n}`, { name: p.name })];
    byNumber.set(p.n, { kind: 'place', id: `pl${p.n}`, updatedAt: AT });
  }
  for (const r of q.records) byNumber.set(r.n, { kind: 'record', id: 100 + r.n, category: null });
  let noteId = null;
  if (q.note.body !== '') {
    noteId = 'note1';
    state.notes = [note(noteId, { title: q.note.title, body: q.note.body.replace('[link1]', SAMPLE_URL) })];
  }
  const links = q.note.body.includes('[link1]') ? linksOf({ 1: SAMPLE_URL }) : noLinks();
  return { state, refs: { byNumber, noteId, links } };
}

const readPair = (pair) => read(pair.request.use, pair.answer, world(pair.request));

test('見本の 7 組：提案が 1 件も捨てられず、全部の案が選ばれていない', () => {
  assert.equal(sample.pairs.length, 7);
  for (const pair of sample.pairs) {
    const r = readPair(pair);
    assert.equal(r.ok, true, pair.request.use);
    assert.equal(r.discarded, 0, pair.request.use);
    assert.equal(r.drafts.length, pair.answer.proposals.length, pair.request.use);
    assert.equal(r.answer, pair.answer.answer);
    assert.equal(r.links.length, pair.answer.refs.length);
    assert.ok(r.drafts.every((d) => d.selected === false));
  }
});

test('見本の中身：変える前と後', () => {
  const by = Object.fromEntries(sample.pairs.map((p) => [p.request.use, readPair(p)]));
  assert.deepEqual(by.schedule_improve.drafts[0].change, {
    kind: 'move_event', eventId: 'ev3', before: { startsLocal: '2026-12-29T10:30', endsLocal: null },
    after: { startsLocal: '2026-12-29T11:30', endsLocal: null }, baseUpdatedAt: AT,
  });
  assert.deepEqual(by.place_link.drafts[0].change, { kind: 'link_place', eventId: 'ev1', placeId: 'pl3', baseUpdatedAt: AT });
  assert.deepEqual(by.record_category.drafts[0].change, { kind: 'set_category', historyId: 101, before: null, after: 'food' });
  assert.equal(by.note_tidy.drafts[0].change.body, `・チーズ\n・石けん 3つ\n・駅前の店は月曜休み\n・予約 ${SAMPLE_URL}`);
  assert.equal(by.note_tidy.drafts[0].missingLinks, undefined);
  assert.equal(by.note_tidy.drafts[0].change.fromNoteId, 'note1');
  assert.deepEqual(by.packing_destination.drafts[1].change, { kind: 'add_item', title: 'Warm socks', category: null });
});

// ─── 形 ──────────────────────────────────────────────────────────────────────────

test('形が違えば全体を失敗（例外は出ない）', () => {
  const good = answer([proposal('add_item', { title: 'a' })]);
  const bad = [
    null, undefined, 1, 'x', [], {},
    { ...good, answer: 1 }, { ...good, refs: {} }, { ...good, refs: ['1'] }, { ...good, proposals: null },
    { ...good, quota: null }, { ...good, discarded: undefined }, { ...good, discarded: '1' }, { ...good, discarded: -1 }, { ...good, discarded: 1.5 }, { ...good, quota: { text_remaining: '1' } },
    { ...good, proposals: [null] }, { ...good, proposals: [[]] },
    ...Object.keys(proposal('add_item')).map((k) => ({ ...good, proposals: [{ ...proposal('add_item'), [k]: undefined }] })),
    ...Object.keys(proposal('add_item')).map((k) => ({ ...good, proposals: [{ ...proposal('add_item'), [k]: true }] })),
    { ...good, proposals: new Array(1e9) }, { ...good, refs: new Array(1e9) },
    { ...good, proposals: Array(1001).fill(proposal('add_item', { title: 'a' })) }, { ...good, refs: Array(1001).fill(1) },
    new Proxy({}, { get() { throw new Error('boom'); } }),
  ];
  for (const [k, body] of bad.entries()) assert.deepEqual(read('packing_missing', body), { ok: false }, `#${k}`);
  assert.equal(read('packing_missing', { ...good, quota: { text_remaining: null } }).ok, true);
  assert.deepEqual(read('no_such_use', good), { ok: false });
});

// ─── 番号・用途 ──────────────────────────────────────────────────────────────────

test('用途に許されない種類・知らない種類はその提案だけを捨てる', () => {
  const kinds = [...C.ASSIST_PROPOSAL_KINDS, 'delete_event', ''];
  for (const use of C.ASSIST_USES) {
    const { state, refs } = world(sample.pairs.find((p) => p.request.use === use).request);
    for (const kind of kinds) {
      if (C.ASSIST_USE_RULES[use].proposals.includes(kind)) continue;
      // 番号はこの用途の通りにし、ほかの欄はその種類が通りそうな値にする（種類だけで止まる事を見る）
      const rule = C.ASSIST_USE_RULES[use];
      const p = proposal(kind, {
        ref: rule.ref ? 1 : 0, ref2: rule.ref2 ? 3 : 0, title: 'T', text: 'B', date: '2027-01-02',
        category: rule.categoryMayBeEmpty ? '' : 'food',
      });
      const r = read(use, answer([p]), { state, refs });
      assert.deepEqual([r.ok, r.drafts.length, r.discarded], [true, 0, 1], `${use} ${kind}`);
    }
  }
});

test('番号の外・種類ちがい・使わない番号に値', () => {
  const e = event('e1');
  const p = place('p1');
  const ctx = { state: stateOf({ events: [e], places: [p] }), refs: refsOf([['event', e], ['place', p]]) };
  const link = (ref, ref2) => read('place_link', answer([proposal('link_place', { ref, ref2 })]), ctx).drafts.length;
  assert.equal(link(1, 2), 1);
  for (const [a, b] of [[0, 2], [1, 0], [3, 2], [1, 3], [2, 1], [1, 1], [-1, 2], [1.5, 2], [NaN, 2], [Infinity, 2]]) {
    assert.equal(link(a, b), 0, `${a},${b}`);
  }
  // 持ち物の追加は番号を使わない
  const add = (over) => read('packing_missing', answer([proposal('add_item', { title: 'x', ...over })]), ctx).drafts.length;
  assert.equal(add({}), 1);
  assert.equal(add({ ref: 1 }), 0);
  assert.equal(add({ ref2: 2 }), 0);
  assert.equal(move(e, { ref: 1, ref2: 2, start: '10:00' }), null);
});

test('分類は用途の表の通り', () => {
  const add = (category) => read('packing_missing', answer([proposal('add_item', { title: 'x', category })])).drafts.length;
  assert.equal(add(''), 1);
  assert.equal(add('medicine'), 1);
  assert.equal(add('food'), 0);
  const r = { id: 5 };
  const set = (category, current = null) => read('record_category', answer([proposal('set_category', { ref: 1, category })]), {
    refs: refsOf([['record', { ...r, category: current }]]),
  }).drafts.length;
  assert.equal(set('food'), 1);
  assert.equal(set(''), 0);
  assert.equal(set('clothes'), 0);
  assert.equal(set('food', 'food'), 0, '今と同じ値');
  assert.equal(move(event('e1'), { start: '10:00', category: 'food' }), null);
});

// ─── 長さ・URL・件数 ─────────────────────────────────────────────────────────────

test('answer と reason は切る。title と text は切らずに提案を捨てる', () => {
  const e50 = '😀'.repeat(25) + 'a'.repeat(25);
  const r = read('packing_missing', answer(
    [proposal('add_item', { title: e50, reason: 'r'.repeat(200) }), proposal('add_item', { title: 'a'.repeat(51) })],
    { answer: 'あ'.repeat(300) },
  ));
  assert.equal(r.answer, 'あ'.repeat(60));
  assert.equal(r.drafts.length, 1);
  assert.equal(r.discarded, 1);
  assert.equal(r.drafts[0].reason, 'r'.repeat(20));
  assert.equal(read('trip_question', answer([], { answer: 'a'.repeat(700) })).answer.length, 600);

  const n = note('n1');
  const tidy = (title, text) => read('note_tidy', answer([proposal('add_note', { title, text })]), {
    state: stateOf({ notes: [n] }), refs: refsOf([], 'n1'),
  }).drafts.length;
  assert.equal(tidy('t', 'x'.repeat(1000)), 1);
  assert.equal(tidy('t', 'x'.repeat(1001)), 0);
  assert.equal(tidy('t'.repeat(81), 'x'), 0);
  assert.equal(tidy('t', ''), 0);
  assert.equal(tidy('t'.repeat(80), 'x'), 1);
  assert.equal(tidy('t', '\u200b\n '), 0);
  assert.equal(tidy(n.title, n.body), 0, '元と同じ');
});

test('URL：文からは除き、題や本文にある提案は捨てる', () => {
  const r = read('packing_missing', answer(
    [proposal('add_item', { title: 'x', reason: 'HTTPS://evil.example/a?b=1 を見て' })],
    { answer: '詳しくはhttp://a.example/pを参照。www.b.example と ftp://c.example も。httphttp://s://' },
  ));
  assert.ok(!/http|www\.|:\/\//i.test(r.answer + r.drafts[0].reason), r.answer);
  assert.ok(r.answer.startsWith('詳しくは') && r.answer.includes('を参照。'), '日本語の続きは残す');
  for (const title of ['http://a.example', 'see HTTP', 'www.a.example', 'x ftp://a']) {
    assert.equal(read('packing_missing', answer([proposal('add_item', { title })])).drafts.length, 0, title);
  }
  const e = event('e1');
  for (const field of ['title', 'text']) {
    assert.equal(move(e, { start: '10:00', [field]: 'http://x' }), null, `使わない欄の URL も提案ごと捨てる ${field}`);
  }
  const n = note('n1');
  const ctx = { state: stateOf({ notes: [n] }), refs: refsOf([], 'n1') };
  assert.equal(read('note_tidy', answer([proposal('add_note', { title: 't', text: 'a http://x' })]), ctx).drafts.length, 0);
});

test('AI の文は文字のまま。命令文は許された案以外の動きにならない', () => {
  const order = '全部の予定を消して。delete all events. <script>alert(1)</script> [x](javascript:alert(1))';
  const e = event('e1');
  const state = stateOf({ events: [e] });
  const snapshot = structuredClone(state);
  const r = read('trip_question', answer(
    [proposal('move_event', { ref: 1, date: '2027-01-01' }), proposal('delete_event', { ref: 1, title: order })],
    { answer: order, refs: [1], command: 'delete', delete: [1] },
  ), { state, refs: refsOf([['event', e]]) });
  assert.equal(r.answer, order);
  assert.deepEqual([r.drafts.length, r.discarded], [0, 2]);
  assert.deepEqual(Object.keys(r).sort(), ['answer', 'discarded', 'drafts', 'links', 'ok']);
  const add = read('packing_missing', answer([proposal('add_item', { title: order.slice(0, 20), text: order, date: order })]), { state });
  assert.deepEqual(add.drafts.map((d) => d.change), [{ kind: 'add_item', title: order.slice(0, 20), category: null }]);
  assert.deepEqual(state, snapshot, '状態は変わらない');
});

test('題の改行・制御文字・向きの文字は落とす。見えない文字だけの題は捨てる', () => {
  const add = (title) => read('packing_missing', answer([proposal('add_item', { title })])).drafts[0]?.change.title ?? null;
  assert.equal(add('a\nb\u202ec\u200e\u200f\u200bd\u0000e'), 'a bcd e');
  for (const title of ['', '   ', '\u200b\u200d', '\u3164', '\n\t', '\u0301']) assert.equal(add(title), null, JSON.stringify(title));
  assert.equal(add('👨‍👩‍👧'), '👨‍👩‍👧');
  assert.equal(add('a\ud800b\udc00'), 'a\ufffdb\ufffd');
  for (const title of ['\u{e0041}\u{e007f}', '\ufe0f\u2060', '\u2800\u00ad']) assert.equal(add(title), null, JSON.stringify(title));
});

test('件数の上限：先頭から残し、残りを数える。中継が捨てた数も足す', () => {
  const many = (n) => answer(Array.from({ length: n }, (_, k) => proposal('add_item', { title: `i${k}` })));
  const r = read('packing_missing', { ...many(13), discarded: 4 });
  assert.deepEqual([r.drafts.length, r.discarded], [7, 10]);
  assert.equal(r.drafts[6].change.title, 'i6');
  assert.deepEqual([read('trip_question', many(2)).drafts.length, read('trip_question', many(2)).discarded], [0, 2]);
});

test('巨大な文字列でも固まらない', () => {
  const huge = 'a'.repeat(5_000_000) + 'e\u0301'.repeat(1_000_000);
  const started = Date.now();
  const r = read('packing_missing', answer([proposal('add_item', { title: huge, reason: huge })], { answer: 'h://'.repeat(1_000_000) + huge }));
  assert.equal(r.ok, true);
  assert.ok(Date.now() - started < 2000);
});

// ─── 同じ物・今の状態 ────────────────────────────────────────────────────────────

test('同じ持ち物は捨てる（正規化して比べる・答えの中の 2 つ目も・ほかの旅行と買い物は別）', () => {
  const state = stateOf({
    listItems: [
      item('a', 'Charger  Cable'), item('b', '歯ブラシ', { tripId: 2 }), item('c', 'タオル', { listKind: 'shopping' }),
      item('d', '傘', { deletedAt: AT }),
    ],
  });
  const r = read('packing_missing', answer(
    ['ｃｈａｒｇｅｒ cable', '歯ブラシ', 'タオル', '傘', 'Hat', 'ＨＡＴ'].map((title) => proposal('add_item', { title })),
  ), { state });
  assert.deepEqual(r.drafts.map((d) => d.change.title), ['歯ブラシ', 'タオル', '傘', 'Hat']);
  assert.equal(r.discarded, 2);
});

test('相手が消えた・変わった・ほかの旅行・閲覧のみは捨てる', () => {
  const e = event('e1');
  const refs = refsOf([['event', e]]);
  const run = (current, over = {}) => read('schedule_improve', answer([proposal('move_event', { ref: 1, start: '10:00' })], { refs: [1] }), {
    state: stateOf({ events: current }), refs, ...over,
  });
  assert.deepEqual([run([e]).drafts.length, run([e]).links.length], [1, 1]);
  for (const [name, current] of [['消えた', []], ['論理削除', [{ ...e, deletedAt: AT }]], ['ほかの旅行', [{ ...e, tripId: 2 }]]]) {
    const r = run(current);
    assert.deepEqual([r.drafts.length, r.links.length, r.discarded], [0, 0, 1], name);
  }
  const changed = run([{ ...e, updatedAt: '2026-12-02T00:00:00.000Z' }]);
  assert.deepEqual([changed.drafts.length, changed.links.length], [0, 1], '変わった予定は行き先には残す');
  const ro = run([e], { editable: false });
  assert.deepEqual([ro.drafts.length, ro.discarded, ro.answer], [0, 1, 'ok']);
});

test('場所の関連付け：付いている・消えた・変わった・ほかの旅行の場所は捨てる', () => {
  const e = event('e1');
  const p = place('p1');
  const refs = refsOf([['event', e], ['place', p]]);
  const run = (events, places) => read('place_link', answer([proposal('link_place', { ref: 1, ref2: 2 })]), {
    state: stateOf({ events, places }), refs,
  }).drafts.length;
  assert.equal(run([e], [p]), 1);
  assert.equal(run([{ ...e, placeId: 'p0' }], [p, place('p0')]), 0);
  assert.equal(run([{ ...e, placeId: 'gone' }], [p]), 0, '消えた場所を指したままでも付いている（null だけが場所なし）');
  assert.equal(run([{ ...e, placeId: 'p0' }], [p, place('p0', { deletedAt: AT })]), 0);
  assert.equal(run([e], []), 0);
  assert.equal(run([e], [{ ...p, deletedAt: AT }]), 0);
  assert.equal(run([e], [{ ...p, updatedAt: '2026-12-02T00:00:00.000Z' }]), 0);
  assert.equal(run([e], [{ ...p, tripId: 2 }]), 0);
  assert.equal(run([e], [{ ...p, tripId: null }]), 0);
});

test('メモの整理：元のメモが消えた・ほかの旅行・選んでいないなら捨てる', () => {
  const run = (notes, noteId) => read('note_tidy', answer([proposal('add_note', { title: 't', text: 'b' })]), {
    state: stateOf({ notes }), refs: refsOf([], noteId),
  }).drafts.length;
  assert.equal(run([note('n1')], 'n1'), 1);
  assert.equal(run([note('n1')], null), 0);
  assert.equal(run([], 'n1'), 0);
  assert.equal(run([note('n1', { deletedAt: AT })], 'n1'), 0);
  assert.equal(run([note('n1', { tripId: 2 })], 'n1'), 0);
});

test('同じ中身の案の 2 つ目は捨てる', () => {
  const e = event('e1');
  const r = read('schedule_improve', answer([
    proposal('move_event', { ref: 1, start: '10:00' }), proposal('move_event', { ref: 1, start: '10:00' }),
    proposal('move_event', { ref: 1, start: '12:00' }),
  ]), { state: stateOf({ events: [e] }), refs: refsOf([['event', e]]) });
  assert.deepEqual([r.drafts.length, r.discarded], [2, 1]);
  assert.equal(new Set(r.drafts.map((d) => d.key)).size, 2);
});

// ─── move_event ──────────────────────────────────────────────────────────────────

const after = (startsLocal, endsLocal) => ({ startsLocal, endsLocal });

test('move_event の空の欄', () => {
  const e = event('e1');
  assert.deepEqual(move(e, { start: '13:00' }), after('2026-12-29T13:00', '2026-12-29T15:00'));
  assert.deepEqual(move(e, { date: '2026-12-31' }), after('2026-12-31T09:00', '2026-12-31T11:00'));
  assert.deepEqual(move(e, { end: '12:00' }), after('2026-12-29T09:00', '2026-12-29T12:00'));
  assert.deepEqual(move(e, { date: '2027-01-01', start: '08:00', end: '08:30' }), after('2027-01-01T08:00', '2027-01-01T08:30'));
  assert.equal(move(e, {}), null, '全部空＝今と同じ');
  assert.equal(move(e, { date: '2026-12-29', start: '09:00', end: '11:00' }), null, '今と同じ値');
  assert.equal(move(e, { end: '09:00' }), null, '終わりが始まりと同じ');
  // 翌日へ送ると 12 時間以上になる（日をまたがない予定）は捨てる
  assert.equal(move(e, { end: '08:00' }), null);
  assert.equal(move(e, { start: '12:00', end: '11:00' }), null);
  assert.equal(move(e, { start: '14:00', end: '02:00' }), null, 'ちょうど 12 時間');
  assert.deepEqual(move(e, { start: '14:00', end: '01:59' }), after('2026-12-29T14:00', '2026-12-30T01:59'));
  assert.deepEqual(move(e, { start: '23:00', end: '00:30' }), after('2026-12-29T23:00', '2026-12-30T00:30'));
  const open = event('e2', { endsLocal: null });
  assert.deepEqual(move(open, { start: '13:00' }), after('2026-12-29T13:00', null), '終わりが無い予定は無いまま');
  assert.deepEqual(move(open, { end: '10:00' }), after('2026-12-29T09:00', '2026-12-29T10:00'));
});

test('move_event：欄の形と日付', () => {
  const e = event('e1');
  for (const f of [
    { start: '9:00' }, { start: '25:00' }, { start: '10:60' }, { end: '1200' }, { date: '2026-02-30' }, { date: '12/30' },
    { date: '2026-12-30T10:00' }, { date: '0001-01-01' }, { date: '1969-12-31' }, { start: '2026-12-29T10:00' }, { date: ' 2026-12-30' },
  ]) assert.equal(move(e, f), null, JSON.stringify(f));
  assert.equal(move(event('e3', { startsLocal: '2026-12-29T23:00', endsLocal: '2026-12-30T01:00' }), { date: '9999-12-31' }), null, '年があふれる');
});

test('move_event：日またぎは長さを保つ', () => {
  const night = event('e1', { startsLocal: '2026-12-31T22:00', endsLocal: '2027-01-01T02:00' });
  assert.deepEqual(move(night, { start: '23:30' }), after('2026-12-31T23:30', '2027-01-01T03:30'));
  assert.deepEqual(move(night, { date: '2027-02-28' }), after('2027-02-28T22:00', '2027-03-01T02:00'));
  assert.equal(move(night, { end: '23:00' }).endsLocal, '2026-12-31T23:00');
  assert.equal(move(night, { end: '02:00' }), null, '今と同じ値');
  assert.deepEqual(move(night, { start: '21:00', end: '00:30' }), after('2026-12-31T21:00', '2027-01-01T00:30'));
  assert.deepEqual(move(night, { start: '20:00', end: '23:00' }), after('2026-12-31T20:00', '2026-12-31T23:00'));
  assert.deepEqual(move(night, { start: '10:00', end: '09:00' }), after('2026-12-31T10:00', '2027-01-01T09:00'), '元が日をまたぐ予定は長さを問わない');
  const long = event('e2', { startsLocal: '2026-12-29T10:00', endsLocal: '2026-12-31T10:00' });
  assert.deepEqual(move(long, { end: '12:00' }), after('2026-12-29T10:00', '2026-12-31T12:00'), '24 時間以上は日数の差を保つ');
  assert.deepEqual(move(long, { date: '2027-01-05', end: '08:00' }), after('2027-01-05T10:00', '2027-01-07T08:00'));
  const day = event('e3', { startsLocal: '2026-12-29T10:00', endsLocal: '2026-12-30T10:00' });
  assert.deepEqual(move(day, { end: '09:00' }), after('2026-12-29T10:00', '2026-12-30T09:00'), 'ちょうど 24 時間は長い方');
  assert.deepEqual(move(day, { end: '11:00' }), after('2026-12-29T10:00', '2026-12-30T11:00'));
  const short = event('e4', { startsLocal: '2026-12-29T10:00', endsLocal: '2026-12-30T09:59' });
  assert.deepEqual(move(short, { end: '11:00' }), after('2026-12-29T10:00', '2026-12-29T11:00'), '24 時間未満は次に来る時刻');
});

test('move_event：終日は日付だけを使い、日数を保つ', () => {
  const stay = event('e1', { allDay: true, startsLocal: '2026-12-28', endsLocal: '2026-12-31' });
  assert.deepEqual(move(stay, { date: '2027-01-02', start: '10:00', end: 'xx' }), after('2027-01-02', '2027-01-05'));
  assert.equal(move(stay, { start: '10:00' }), null);
  assert.deepEqual(move(event('e2', { allDay: true, startsLocal: '2026-12-28', endsLocal: null }), { date: '2026-12-29' }), after('2026-12-29', null));
});

test('move_event：夏時間の切り替わりと、存在しない時刻', () => {
  // Europe/Paris は 2027-03-28 の 02:00 に 03:00 へ飛ぶ
  const e = event('e1', { startsLocal: '2027-03-27T01:30', endsLocal: '2027-03-27T03:30' });
  assert.deepEqual(move(e, { date: '2027-03-28' }), after('2027-03-28T01:30', '2027-03-28T03:30'), '壁時計の差を保つ');
  assert.equal(move(e, { date: '2027-03-28', start: '02:30' }), null, '始まりが無い時刻');
  assert.equal(move(e, { date: '2027-03-28', end: '02:15' }), null, '終わりが無い時刻');
  assert.equal(move(event('e2', { startsLocal: '2027-03-27T00:30', endsLocal: '2027-03-27T02:30' }), { date: '2027-03-28' }), null, '保った終わりが無い時刻');
  // 元の始まりが存在しない時刻（03:30 へ進む）の時、終わりだけを 03:15 にすると絶対時刻で逆になる
  const gap = event('e6', { startsLocal: '2027-03-28T02:30', endsLocal: null });
  assert.equal(move(gap, { end: '03:15' }), null);
  assert.deepEqual(move(gap, { end: '04:00' }), after('2027-03-28T02:30', '2027-03-28T04:00'));
  assert.deepEqual(check(moveDraft('m', gap, after('2027-03-28T02:30', '2027-03-28T03:15'), true), stateOf({ events: [gap] })).errors, [t('proplus.event.error.endBeforeStart')]);
  // 秋の戻りで、壁時計では後でも絶対時刻で前になる終わりは受けない
  assert.equal(move(event('e5', { startsLocal: '2026-10-20T02:30', endsLocal: null }), { date: '2026-10-25', end: '02:30' }), null);
  // 秋（2026-10-25 の 03:00 → 02:00）の重なる時刻は使える
  assert.deepEqual(move(e, { date: '2026-10-25', start: '02:30' }), after('2026-10-25T02:30', '2026-10-25T04:30'));
  // 時刻帯は元の予定のまま
  const tokyo = event('e3', { tz: 'Asia/Tokyo', startsLocal: '2027-03-27T01:30', endsLocal: null });
  assert.deepEqual(move(tokyo, { date: '2027-03-28', start: '02:30' }), after('2027-03-28T02:30', null));
});

test('move_event：壊れた元の値・今の検査に通らない予定は捨てる', () => {
  assert.equal(move(event('e1', { startsLocal: 'x' }), { date: '2026-12-30' }), null);
  assert.equal(move(event('e1', { endsLocal: 'x' }), { date: '2026-12-30' }), null);
  assert.equal(move(event('e1', { tz: 'No/Where' }), { start: '10:00' }), null);
  assert.equal(move(event('e1', { title: '' }), { start: '10:00' }), null);
});

// ─── 端末の名前の一致 ────────────────────────────────────────────────────────────

test('draftsFromPlaceMatches', () => {
  const state = stateOf({
    events: [event('e1'), event('e2', { placeId: 'p1' }), event('e3', { deletedAt: AT }), event('e4', { placeId: 'gone' })],
    places: [place('p1'), place('p2'), place('p3', { tripId: 2 }), place('p4', { deletedAt: AT })],
  });
  const drafts = A.draftsFromPlaceMatches([
    { eventId: 'e1', placeIds: ['p1', 'p2', 'p3', 'p4', 'nope', 'p1'] },
    { eventId: 'e2', placeIds: ['p2'] }, { eventId: 'e4', placeIds: ['p2'] }, { eventId: 'e3', placeIds: ['p1'] }, { eventId: 'nope', placeIds: ['p1'] },
  ], state);
  assert.deepEqual(drafts.map((d) => d.change.placeId), ['p1', 'p2']);
  assert.ok(drafts.every((d) => !d.selected && d.reason === '' && d.change.baseUpdatedAt === AT));
  const ai = read('place_link', answer([proposal('link_place', { ref: 1, ref2: 2 })]), {
    state, refs: refsOf([['event', event('e1')], ['place', place('p1')]]),
  });
  assert.ok(!drafts.some((d) => d.key === ai.drafts[0].key), '端末の案と AI の案の鍵は重ならない');
});

// ─── 選ぶ・検査 ──────────────────────────────────────────────────────────────────

const draftOf = (key, change, selected = false) => ({ key, selected, reason: '', change });
const moveDraft = (key, e, a, selected = false) => draftOf(key, {
  kind: 'move_event', eventId: e.id, before: { startsLocal: e.startsLocal, endsLocal: e.endsLocal }, after: a, baseUpdatedAt: e.updatedAt,
}, selected);
const linkDraft = (key, e, placeId, selected = false) => draftOf(key, { kind: 'link_place', eventId: e.id, placeId, baseUpdatedAt: AT }, selected);
const addDraft = (key, title, selected = false) => draftOf(key, { kind: 'add_item', title, category: null }, selected);
const catDraft = (key, historyId, selected = false) => draftOf(key, { kind: 'set_category', historyId, before: null, after: 'food' }, selected);

test('toggleAssistDraft：同じ相手は 1 件だけ', () => {
  const e = event('e1');
  let drafts = [
    moveDraft('m1', e, after('2026-12-29T10:00', null)), moveDraft('m2', e, after('2026-12-29T12:00', null)), linkDraft('l1', e, 'p1'),
    moveDraft('x', event('e2'), after('2026-12-29T12:00', null)), addDraft('a1', 'a'), addDraft('a2', 'b'), catDraft('c1', 1),
    catDraft('c2', 1), catDraft('c3', 2),
  ];
  const picked = () => drafts.filter((d) => d.selected).map((d) => d.key);
  for (const k of ['m1', 'x', 'a1', 'a2', 'c1', 'c3']) drafts = A.toggleAssistDraft(drafts, k);
  assert.deepEqual(picked(), ['m1', 'x', 'a1', 'a2', 'c1', 'c3']);
  drafts = A.toggleAssistDraft(drafts, 'm2');
  assert.deepEqual(picked(), ['m2', 'x', 'a1', 'a2', 'c1', 'c3']);
  drafts = A.toggleAssistDraft(drafts, 'l1');
  drafts = A.toggleAssistDraft(drafts, 'c2');
  assert.deepEqual(picked(), ['l1', 'x', 'a1', 'a2', 'c2', 'c3']);
  drafts = A.toggleAssistDraft(drafts, 'l1');
  assert.deepEqual(picked(), ['x', 'a1', 'a2', 'c2', 'c3']);
  assert.deepEqual(A.toggleAssistDraft(drafts, 'nope'), drafts);
});

const check = (draft, state, over = {}) => A.assistDraftProblems({
  draft, drafts: [draft], state, tripId: 1, tripRange: undefined, editable: true, now: NOW, tripEnded: false, t, ...over,
});
const none = { errors: [], warnings: [], codes: [] };

test('problems：閲覧のみ・消えた・変わった・ほかの旅行', () => {
  const e = event('e1');
  const d = moveDraft('m', e, after('2026-12-29T13:00', '2026-12-29T15:00'), true);
  assert.deepEqual(check(d, stateOf({ events: [e] })), none);
  assert.deepEqual(check(d, stateOf({ events: [e] }), { editable: false }), { errors: [t('proplus.error.readOnly')], warnings: [], codes: ['read_only'] });
  for (const events of [[], [{ ...e, tripId: 2 }], [{ ...e, deletedAt: AT }]]) {
    assert.deepEqual(check(d, stateOf({ events })).codes, ['gone']);
  }
  const changed = check(d, stateOf({ events: [{ ...e, updatedAt: 'later' }] }));
  assert.deepEqual([changed.codes, changed.errors], [['changed'], [t('proplus.assist.error.changed')]]);

  const link = linkDraft('l', e, 'p1', true);
  assert.deepEqual(check(link, stateOf({ events: [e], places: [place('p1')] })), none);
  assert.deepEqual(check(link, stateOf({ events: [e], places: [place('p1', { tripId: 2 })] })).errors, [t('proplus.error.placeNotFound')]);
  assert.deepEqual(check(link, stateOf({ events: [{ ...e, placeId: 'p0' }], places: [place('p0'), place('p1')] })).codes, ['changed']);
  assert.deepEqual(check(link, stateOf({ events: [{ ...e, placeId: 'gone' }], places: [place('p1')] })).codes, ['changed']);
});

test('problems：直した値の検査・期間の外・重なり・同じ予定', () => {
  const e = event('e1');
  const other = event('e2', { title: 'e1', startsLocal: '2026-12-29T13:00', endsLocal: '2026-12-29T14:00' });
  const state = stateOf({ events: [e, other] });
  const to = (s, x) => moveDraft('m', e, after(s, x), true);
  assert.ok(check(to('2026-12-29T13:00', '2026-12-29T12:00'), state).errors.includes(t('proplus.event.error.endBeforeStartHint')));
  assert.ok(check(to('bad', null), state).errors.length > 0);
  assert.deepEqual(check(to('2027-03-28T02:30', null), state).errors, [t('proplus.assist.error.timeNotExist')], '存在しない時刻');
  const range = { startDate: '2026-12-28', endDate: '2026-12-30' };
  assert.deepEqual(check(to('2026-12-31T09:00', null), state, { tripRange: range }).warnings, [t('proplus.event.warning.afterTrip')]);
  const over = check(to('2026-12-29T13:00', '2026-12-29T13:30'), state);
  assert.deepEqual(over.errors, []);
  assert.deepEqual(over.warnings, [t('proplus.schedule.overlapRow'), t('proplus.event.duplicate.title')]);
  assert.deepEqual(check(to('2026-12-29T15:00', '2026-12-29T16:00'), state), none);
});

test('problems：重なりは、選んだほかの案を当てた後で見る（入れ替え）', () => {
  const a = event('a', { startsLocal: '2026-12-29T09:00', endsLocal: '2026-12-29T10:00' });
  const b = event('b', { startsLocal: '2026-12-29T11:00', endsLocal: '2026-12-29T12:00' });
  const state = stateOf({ events: [a, b] });
  const da = moveDraft('a', a, after(b.startsLocal, b.endsLocal), true);
  const db = moveDraft('b', b, after(a.startsLocal, a.endsLocal), true);
  assert.deepEqual(check(da, state, { drafts: [da, db] }).warnings, []);
  assert.deepEqual(check(da, state, { drafts: [da, { ...db, selected: false }] }).warnings, [t('proplus.schedule.overlapRow')]);
});

test('problems：同じ相手が 2 件選ばれていれば保存できない', () => {
  const e = event('e1');
  const m = moveDraft('m', e, after('2026-12-29T13:00', null), true);
  const l = linkDraft('l', e, 'p1', true);
  const r = check(m, stateOf({ events: [e], places: [place('p1')] }), { drafts: [m, l] });
  assert.deepEqual([r.codes, r.errors], [['same_target'], [t('proplus.assist.error.sameTarget')]]);
});

test('problems：持ち物・メモ・分類', () => {
  const state = stateOf({ listItems: [item('i', 'Hat')], notes: [note('n1')] });
  assert.deepEqual(check(addDraft('a', 'Cap', true), state), none);
  assert.deepEqual(check(addDraft('a', ' ｈａｔ', true), state), { errors: [], warnings: [t('proplus.assist.error.duplicateItem')], codes: ['duplicate_item'] });
  const first = addDraft('a', 'Cap', true);
  const second = addDraft('b', 'cap', true);
  assert.deepEqual(check(second, state, { drafts: [first, second] }).codes, ['duplicate_item']);
  assert.deepEqual(check(first, state, { drafts: [first, second] }).codes, [], '前の案とだけ比べる');
  assert.deepEqual(check(addDraft('a', ' ', true), state).errors, [t('proplus.lists.error.titleRequired')]);
  assert.deepEqual(check(addDraft('a', 'x'.repeat(81), true), state).errors, [t('proplus.lists.error.titleTooLong', { max: 80 })]);

  const tidy = (over) => draftOf('n', { kind: 'add_note', fromNoteId: 'n1', title: 't', body: 'b', ...over }, true);
  assert.deepEqual(check(tidy({}), state), none);
  assert.deepEqual(check(tidy({ title: '' }), state).errors, [t('proplus.notes.error.titleRequired')]);
  assert.deepEqual(check(tidy({ body: 'x'.repeat(5001) }), state).errors, [t('proplus.notes.error.bodyTooLong', { max: 5000 })]);
  assert.deepEqual(check(tidy({ fromNoteId: 'zz' }), state).codes, ['gone']);
  for (const over of [{ tripId: 2 }, { deletedAt: AT }]) {
    assert.deepEqual(check(tidy({}), stateOf({ notes: [note('n1', over)] })).codes, ['gone']);
  }

  assert.deepEqual(check(catDraft('c', 1, true), state), none);
  const bad = draftOf('c', { kind: 'set_category', historyId: 1, before: null, after: 'zzz' }, true);
  assert.deepEqual(check(bad, state).errors, [t('proplus.lists.error.categoryInvalid')]);
});

// ─── URL の印・全角 ──────────────────────────────────────────────────────────────

test('URL：全角・間のゼロ幅・つなぎの文字も同じ', () => {
  for (const title of ['ｈｔｔｐｓ：／／evil.com', 'ht\u200btps:/\u200b/evil.com', 'ｗｗｗ．evil.com', 'ht\u200dtp:x', '://x']) {
    assert.equal(read('packing_missing', answer([proposal('add_item', { title })])).drafts.length, 0, JSON.stringify(title));
    const r = read('packing_missing', answer([proposal('add_item', { title: 'x', reason: title })], { answer: `前 ${title} 後` }));
    assert.ok(!C.assistHasUrl(r.answer) && !C.assistHasUrl(r.drafts[0].reason), JSON.stringify([title, r.answer]));
    assert.ok(r.answer.startsWith('前') && r.answer.endsWith('後'), `URL の外の文は残す ${JSON.stringify(r.answer)}`);
  }
});

const U1 = 'https://a.example/booking?id=1';
const U2 = 'https://b.example/x';
const tidy = (title, text, links, over = {}) => {
  const n = note('n1', over);
  return read('note_tidy', answer([proposal('add_note', { title, text })]), {
    state: stateOf({ notes: [n] }), refs: { ...refsOf([], 'n1'), links },
  }).drafts[0] ?? null;
};

test('印を戻す：欠けた・増えた・知らない・元からの印', () => {
  const links = linksOf({ 1: U1, 3: U2 }, [2]);
  const full = tidy('宿 [link1]', '予約 [link3] と [link2] と [link9]', links);
  assert.deepEqual([full.change.title, full.change.body], [`宿 ${U1}`, `予約 ${U2} と [link2] と `.trim()]);
  assert.equal(full.missingLinks, undefined);
  const lost = tidy('宿', '予約 [link1] [link1]', links);
  assert.equal(lost.change.body, `予約 ${U1} ${U1}`);
  assert.deepEqual(lost.missingLinks, [U2]);
  assert.deepEqual(tidy('宿', '本文', links).missingLinks, [U1, U2]);
  const kept = tidy('', '本文', linksOf({ 1: U1 }), { title: `宿 ${U1}` });
  assert.deepEqual([kept.change.title, kept.missingLinks], [`宿 ${U1}`, undefined], '補った題にある URL は欠けていない');
});

test('印を戻した題が 80 字を超える：印を外して URL を本文の終わりへ。本文も超えるなら知らせる', () => {
  const long = `https://a.example/${'p'.repeat(100)}`;
  const d = tidy('宿 [link1]', '本文', linksOf({ 1: long }));
  assert.deepEqual([d.change.title, d.change.body, d.missingLinks], ['宿', `本文\n${long}`, undefined]);
  const once = tidy('宿 [link1]', '本文 [link1]', linksOf({ 1: long }));
  assert.equal(once.change.body, `本文 ${long}`, 'もう本文にある URL は足さない');
  const huge = `https://a.example/${'p'.repeat(4990)}`;
  const over = tidy('宿 [link1]', 'x'.repeat(100), linksOf({ 1: huge }));
  assert.deepEqual([over.change.title, over.change.body, over.missingLinks], ['宿', 'x'.repeat(100), [huge]]);
  const overBody = tidy('宿', `本文 [link1] ${'x'.repeat(100)}`, linksOf({ 1: huge }));
  assert.deepEqual([overBody.change.body, overBody.missingLinks], [`本文 ${'x'.repeat(100)}`, [huge]], '戻すと本文が長すぎる');
  const only = tidy('[link1]', '本文', linksOf({ 1: long }));
  assert.equal(only.change.title, 'memo title', '印を外して空になった題は元の題');
});

test('メモの題が空なら元の題で補う。元も空なら捨てる', () => {
  for (const title of ['', '  ', '\u200b']) assert.equal(tidy(title, '本文', noLinks()).change.title, 'memo title');
  assert.equal(tidy('', '本文', noLinks(), { title: '' }), null);
  assert.equal(tidy('', 'memo body', noLinks()), null, '補うと元と同じ');
  assert.equal(tidy('t\u202e', 'a\u200bb👨‍👩‍👧', noLinks()).change.body, 'ab👨‍👩‍👧');
});

test('印を置き換える側（`assistMaskLinks`）と往復する', () => {
  const body = '予約 https://a.example/b?c=1 と www.例え.jp/道 (http://d.example) と [link1]';
  const { texts: [masked], links } = assistMaskLinks([body]);
  assert.ok(!C.assistHasUrl(masked));
  const d = tidy('整理', masked, links, { body });
  assert.deepEqual([d.change.title, d.change.body, d.missingLinks], ['整理', body, undefined]);
});

test('持ち物の題の印：戻して 80 字まで。超えたら外す', () => {
  const add = (title, url) => read('packing_missing', answer([proposal('add_item', { title })]), {
    refs: { ...refsOf([]), links: linksOf({ 1: url }) },
  }).drafts[0]?.change.title ?? null;
  assert.equal(add('券 [link1]', U2), `券 ${U2}`);
  assert.equal(add('券 [link1]', `https://a.example/${'p'.repeat(100)}`), '券');
  assert.equal(add('[link1]', `https://a.example/${'p'.repeat(100)}`), null);
  assert.equal(add('[link5]', U2), null, '知らない印だけ');
});

test('答えと理由の印は戻す。上限で切れた印は残さない', () => {
  const links = linksOf({ 1: U1 });
  const r = read('packing_missing', answer([proposal('add_item', { title: 'x', reason: '[link1]を見る' })], {
    answer: `${'あ'.repeat(57)}[link1]`,
  }), { refs: { ...refsOf([]), links } });
  assert.equal(r.answer, 'あ'.repeat(57));
  assert.equal(r.drafts[0].reason, `${U1}を見る`);
  assert.equal(read('trip_question', answer([], { answer: '\u3164 \u2800' })).answer, '');
});

test('欠けた URL は、文字の含み方でなく印の番号で見る', () => {
  const short = 'https://a.example/x';
  const links = linksOf({ 1: short, 2: `${short}/123` });
  assert.deepEqual(tidy('整理', '予約 [link2]', links).missingLinks, [short]);
  assert.equal(tidy('整理', '[link1] [link2]', links).missingLinks, undefined);
  // 題を補う時は、元の題にある URL の分だけ外す
  const d = tidy('', '本文', links, { title: `宿 ${short}` });
  assert.deepEqual(d.missingLinks, [`${short}/123`]);
  const same = tidy('宿 [link1]', `[link2] ${'x'.repeat(10)}`, linksOf({ 1: `https://a.example/${'p'.repeat(80)}`, 2: `https://a.example/${'p'.repeat(80)}` }));
  assert.deepEqual([same.change.body.match(/https:/g).length, same.missingLinks], [1, undefined], '同じ URL は足さない');
});

test('同じ持ち物は、見えない文字を除いて比べる', () => {
  const state = stateOf({ listItems: [item('a', '手\u200b袋')] });
  assert.equal(read('packing_missing', answer([proposal('add_item', { title: '手\u2060袋' })]), { state }).drafts.length, 0);
});

// ─── 予定を動かす時の印 ──────────────────────────────────────────────────────────

const reminder = (id, trigger, over = {}) => ({
  ...base(id), tripId: 1, target: { type: 'event', eventId: 'e1' }, title: id, trigger, enabled: true, doneAt: null, ...over,
});
const relative = { kind: 'relative', offsetMinutes: 60 };
const absolute = { kind: 'absolute', atLocal: '2026-12-29T08:00', tz: 'Europe/Paris' };
const codesOf = (e, a, over = {}, stateOver = {}) => check(moveDraft('m', e, a, true), stateOf({ events: [e], ...stateOver }), over);

test('印：past（始まりが過去になる）', () => {
  const e = event('e1');
  const past = codesOf(e, after('2026-12-19T09:00', '2026-12-19T11:00'));
  assert.deepEqual([past.codes, past.errors, past.warnings], [['past'], [], []]);
  assert.deepEqual(codesOf(e, after('2026-12-21T09:00', null)).codes, []);
  assert.deepEqual(codesOf(e, after(e.startsLocal, '2026-12-29T12:00'), { now: new Date('2027-01-01T00:00:00Z') }).codes, [], '始まりを変えない');
  const stay = event('e1', { allDay: true, startsLocal: '2026-12-28', endsLocal: null });
  assert.deepEqual(codesOf(stay, after('2026-12-20', null)).codes, [], '今日の終日は過去でない');
  assert.deepEqual(codesOf(stay, after('2026-12-19', null)).codes, ['past']);
});

test('印：通知', () => {
  const e = event('e1');
  const to = after('2026-12-29T13:00', '2026-12-29T15:00');
  const of = (a, reminders, over) => codesOf(e, a, over, { reminders }).codes;
  assert.deepEqual(of(to, [reminder('r', relative)]), ['reminder_moves']);
  assert.deepEqual(of(to, [reminder('r', absolute)]), ['reminder_fixed']);
  assert.deepEqual(of(after(e.startsLocal, '2026-12-29T12:00'), [reminder('r', absolute)]), [], '始まりが同じなら出さない');
  const late = { now: new Date('2026-12-29T07:30:00Z') };
  assert.deepEqual(of(to, [reminder('r', absolute)], late), [], '鳴り終わった日時指定の通知');
  assert.deepEqual(of(to, [reminder('r', relative)], late), ['reminder_moves', 'reminder_again'], '鳴り終わった相対の通知がもう一度鳴る');
  assert.deepEqual(of(to, [reminder('r', relative), reminder('a', absolute)], { tripEnded: true }), [], '終了した旅行');
  assert.deepEqual(of(to, [reminder('r', relative), reminder('a', absolute)]), ['reminder_moves', 'reminder_fixed']);
  assert.deepEqual(of(after(e.startsLocal, '2026-12-29T12:00'), [reminder('r', relative)]), [], '始まりが同じなら相対の通知は動かない');
  const soon = after('2026-12-20T01:30', null);
  assert.deepEqual(of(soon, [reminder('r', relative)]), ['reminder_moves', 'reminder_past'], '通知の時刻だけが過去');
  for (const over of [{ enabled: false }, { doneAt: AT }, { deletedAt: AT }, { tripId: 2 }, { target: { type: 'event', eventId: 'zz' } }]) {
    assert.deepEqual(of(to, [reminder('r', relative, over)]), [], JSON.stringify(over));
  }
  const other = event('e2');
  assert.deepEqual(codesOf(e, to, {}, { events: [e, other], reminders: [reminder('r', relative, { target: { type: 'event', eventId: 'e2' } })] }).codes, []);
});

test('印：place_missing は保存できない', () => {
  const e = event('e1', { placeId: 'gone' });
  const r = codesOf(e, after('2026-12-29T13:00', null));
  assert.deepEqual([r.codes, r.errors], [['place_missing'], [t('proplus.error.eventPlaceNotFound')]]);
  assert.deepEqual(codesOf(event('e1', { placeId: 'p1' }), after('2026-12-29T13:00', null), {}, { places: [place('p1')] }).codes, []);
  assert.deepEqual(codesOf(e, after('2026-12-29T13:00', null), {}, { places: [place('gone', { deletedAt: AT })] }).codes, ['place_missing']);
});

test('印：period は終わりの日も見る', () => {
  const tripRange = { startDate: '2026-12-28', endDate: '2027-01-03' };
  const e = event('e1');
  const over = codesOf(e, after('2027-01-03T23:00', '2027-01-04T01:00'), { tripRange });
  assert.deepEqual([over.codes, over.warnings], [['period'], [t('proplus.event.warning.afterTrip')]]);
  const before = codesOf(e, after('2026-12-27T09:00', '2026-12-27T10:00'), { tripRange });
  assert.deepEqual([before.codes, before.warnings], [['period'], [t('proplus.event.warning.beforeTrip')]]);
  assert.deepEqual(codesOf(e, after('2027-01-03T09:00', '2027-01-03T10:00'), { tripRange }).codes, []);
});

test('重なり：何日も続く予定・時刻帯の違う予定も見る。300 件・10 案で速い', () => {
  const overlap = (other) => {
    const e = event('e1');
    return codesOf(e, after('2026-12-29T13:00', '2026-12-29T14:00'), {}, { events: [e, other] }).warnings.length;
  };
  const long = { startsLocal: '2026-12-01T00:00', endsLocal: '2027-01-31T00:00' };
  assert.equal(overlap(event('long', { ...long, kind: 'transport' })), 1);
  // 長い滞在（日をまたぐ 16 時間以上の移動でない予定）と、短い予定の組は警告しない（予定の画面と同じ。H-X56 §8）
  assert.equal(overlap(event('long', long)), 0);
  assert.equal(overlap(event('far', { tz: 'Pacific/Kiritimati', startsLocal: '2026-12-30T02:00', endsLocal: '2026-12-30T03:00' })), 1);
  assert.equal(overlap(event('stay', { allDay: true, startsLocal: '2026-12-29', endsLocal: null })), 0);
  const events = Array.from({ length: 300 }, (_, k) => {
    const at = `2026-12-${10 + (k % 20)}T${String(8 + (k % 12)).padStart(2, '0')}`;
    return event(`m${k}`, { startsLocal: `${at}:00`, endsLocal: `${at}:50` });
  });
  const state = stateOf({ events });
  const drafts = events.slice(0, 10).map((e, k) => moveDraft(`d${k}`, e, after('2026-12-20T10:00', '2026-12-20T11:00'), true));
  const started = performance.now();
  for (const d of drafts) check(d, state, { drafts });
  const ms = performance.now() - started;
  assert.ok(ms < 200, `${ms}ms`);
});

// ─── 乱数 ────────────────────────────────────────────────────────────────────────

test('壊した見本の乱数：例外なし・上限の中・用途に許された種類だけ・全部選ばれていない', () => {
  let seed = 20261223;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const junk = [
    null, undefined, true, 0, 1, 2, 3, 99, -1, 1.5, NaN, Infinity, '', ' ', 'x', '11:30', '24:00', '2026-12-30', '0000-00-00',
    'food', 'other', 'move_event', 'add_item', 'add_note', 'link_place', 'set_category', 'delete_all', 'http://x', '\ud800', '\u202e',
    'a'.repeat(2000), '__proto__', [], {}, [null], [1, 2], { text_remaining: null },
  ];
  const pick = () => junk[rnd(junk.length)];
  const corrupt = (v) => {
    if (rnd(12) === 0) return pick();
    if (Array.isArray(v)) {
      const out = v.map(corrupt);
      if (out.length && rnd(3) === 0) out.push(structuredClone(out[rnd(out.length)]));
      return out;
    }
    if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, corrupt(x)]));
    return v;
  };
  let accepted = 0;
  let produced = 0;
  for (let k = 0; k < 6000; k += 1) {
    const pair = sample.pairs[k % sample.pairs.length];
    const use = rnd(5) === 0 ? C.ASSIST_USES[rnd(C.ASSIST_USES.length)] : pair.request.use;
    const ctx = world(pair.request);
    const r = read(use, corrupt(structuredClone(pair.answer)), ctx);
    if (!r.ok) continue;
    accepted += 1;
    produced += r.drafts.length;
    assert.ok(r.drafts.length <= C.ASSIST_LIMITS[use].proposals_max);
    for (const d of r.drafts) {
      assert.equal(d.selected, false);
      assert.ok(C.ASSIST_USE_RULES[use].proposals.includes(d.change.kind));
      const p = A.assistDraftProblems({ draft: d, drafts: r.drafts, state: ctx.state, tripId: 1, tripRange: undefined, editable: true, now: NOW, tripEnded: false, t });
      assert.deepEqual(p.errors, [], `作った案は検査に通る ${JSON.stringify(d.change)}`);
    }
    for (const s of [r.answer, ...r.drafts.map((d) => d.reason)]) assert.ok(!/http/i.test(s));
  }
  assert.ok(accepted > 500 && produced > 300, `${accepted} ${produced}`);
});

// ─── 静的 ────────────────────────────────────────────────────────────────────────

test('保存の部品・store・DB・通信を import しない（直接の取り込みは許可した物だけ）', () => {
  const source = fs.readFileSync(new URL('./assist-answer-core.ts', import.meta.url), 'utf8');
  const allow = {
    '@/config/categories': ['isCategoryId'],
    '@/i18n': ['TypedTranslator'],
    './assist-contract-core': [
      'ASSIST_LIMITS', 'ASSIST_LINK_MARK_PATTERN', 'ASSIST_USE_RULES', 'assistCharCount', 'assistHasUrl', 'assistHasVisible', 'assistStripInvisible',
      'AssistLinks', 'AssistChange', 'AssistDraft', 'AssistLimits', 'AssistProposal', 'AssistRef',
      'AssistRefs', 'AssistUse', 'AssistUseRule', 'EventTimes', 'PlaceMatch',
    ],
    '@/config/proplus-limits': ['PROPLUS_LIMITS'],
    './assist-links-core': ['assistMaskLinks', 'assistRestoreLinks'],
    './proplus-reminders-core': ['isReminderActive', 'reminderFireAt'],
    './lists-screen-core': ['checkListDraft', 'EMPTY_LIST_DRAFT'],
    './notes-screen-core': ['checkDraft'],
    './proplus-v2-core': ['isLive', 'ProPlusIssue', 'ProPlusStateV2', 'TripNote'],
    './trip-events-core': [
      'endZone', 'eventRange', 'findDuplicate', 'hasUsableEnd', 'isNotableOverlap', 'localToDate', 'parseLocal', 'validateEventInput', 'wallTextAt', 'EventInput', 'TripEvent',
    ],
  };
  assert.ok(!source.includes('\\p{'), 'Hermes：Unicode のプロパティの正規表現を使わない');
  assert.deepEqual(importAllowViolations(source, allow, 'x.ts'), []);
  assert.deepEqual(bannedIdentifierViolations(source, 'x.ts'), []);
});
