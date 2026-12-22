/**
 * AI へ送る文脈の組み立て（PP-09 の U5）の試験。
 * 実行：node --test src/lib/proplus/assist-context-core.test.mjs（npm test に含まれる）
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const c = await import('./assist-contract-core.ts');
const { buildAssistContext } = await import('./assist-context-core.ts');

// ─── 中継の本文の検査と同じ決まり（中継 `src/api/itinerary.mjs`。メモの本文だけ \n を許す） ───
const RELAY_BREAKS = /[\n\v\f\r\u0085\u2028\u2029]/;
const relayLine = (v) => v.isWellFormed() && !RELAY_BREAKS.test(v) && !/\p{Cc}/u.test(v);

function textValues(body) {
  const { events, items, places, records, trip, note, question } = body;
  return [
    question, trip.start, trip.end, trip.tz, trip.currency, ...trip.regions, note.title,
    ...events.flatMap((e) => [e.title, e.kind, e.start, e.end, e.tz, e.place]),
    ...items.flatMap((i) => [i.list, i.title, i.category]), ...places.map((p) => p.name), ...records.map((r) => r.memo),
  ];
}
const rowsOf = (body) => [...body.events, ...body.items, ...body.places, ...body.records];
const previewText = (preview) => preview.flatMap((s) => s.lines).join('\n');

/** 出来た物がいつも守る事 */
function check(value, use) {
  const { body, refs, preview, dropped } = value;
  const limits = c.ASSIST_LIMITS[use];
  const rule = c.ASSIST_USE_RULES[use];
  for (const v of textValues(body)) assert.ok(relayLine(v), `relay: ${JSON.stringify(v)}`);
  assert.ok(body.note.body.isWellFormed() && !/[^\P{Cc}\n]|[\u2028\u2029]/u.test(body.note.body), 'note body');
  for (const v of [...textValues(body), body.note.body]) assert.equal(v, v.normalize('NFC'));
  assert.ok(c.assistBodyBytes(body) <= limits.max_bytes, 'bytes');
  assert.ok(Buffer.byteLength(JSON.stringify(body)) <= limits.body_max_bytes, 'json');
  assert.deepEqual(rowsOf(body).map((r) => r.n), rowsOf(body).map((_, i) => i + 1), 'numbers');
  assert.deepEqual([...refs.byNumber.keys()], rowsOf(body).map((r) => r.n), 'refs');
  for (const [section, kind] of [['events', 'event'], ['items', 'listItem'], ['places', 'place'], ['records', 'record']]) {
    assert.ok(body[section].length <= limits[`${section}_max`], `${section} count`);
    for (const row of body[section]) assert.equal(refs.byNumber.get(row.n).kind, kind);
  }
  for (const d of dropped) assert.ok(d.used < d.total);
  assert.equal(body.use, use);
  // 使わない区画は空
  if (!rule.sections.includes('question')) assert.equal(body.question, '');
  if (!rule.sections.includes('trip')) assert.deepEqual(body.trip, { start: '', end: '', tz: '', currency: '', regions: [] });
  if (!rule.sections.includes('note')) assert.deepEqual(body.note, { title: '', body: '' });
  for (const s of ['events', 'items', 'places', 'records']) if (!rule.sections.includes(s)) assert.deepEqual(body[s], []);
  // preview は本文の文字そのもの：全部の値がどれかの行にあり、行は本文の値だけから出来ている
  const all = previewText(preview);
  for (const v of [...textValues(body), ...body.note.body.split('\n')]) assert.ok(all.includes(v), `preview lacks ${v}`);
  const known = new Set([...textValues(body), ...body.note.body.split('\n')]);
  const joined = (...v) => v.filter((x) => x !== '').join(' / ');
  for (const l of [
    joined(body.trip.start, body.trip.end, body.trip.tz, body.trip.currency),
    ...body.events.map((e) => joined(e.title, e.kind, e.start, e.end, e.tz, e.place)),
    ...body.items.map((x) => joined(x.list, x.title, x.category)),
  ]) known.add(l);
  for (const s of preview) for (const l of s.lines) assert.ok(known.has(l), `preview has ${l}`);
}

const AT = '2026-01-01T00:00:00.000Z';
const base = (id, more) => ({ id, createdAt: AT, updatedAt: `u-${id}`, deletedAt: null, ...more });
const event = (id, more = {}) => base(id, {
  tripId: 1, kind: 'sightseeing', title: `title-${id}`, startsLocal: '2026-12-29T09:00', endsLocal: null, tz: 'Europe/Paris',
  allDay: false, placeId: null, memo: '', ...more,
});
const item = (id, more = {}) => base(id, {
  tripId: 1, listKind: 'packing', title: `item-${id}`, quantity: null, category: null, phase: null, checked: false,
  checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...more,
});
const spot = (id, more = {}) => base(id, {
  tripId: 1, name: `spot-${id}`, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', ...more,
});
const memoNote = (id, more = {}) => base(id, { tripId: 1, eventId: null, title: 'n', body: 'b', pinned: false, sortKey: 1, ...more });
const state = (more = {}) => ({
  version: 2, places: [], links: [], events: [], notes: [], listItems: [], reminders: [], attachments: [], ...more,
});
const input = (use, more = {}) => ({
  use, lang: 'ja', question: '', state: state(), tripId: 1, now: new Date('2026-12-29T00:00:00Z'),
  trip: { startDate: '2026-12-28', endDate: '2027-01-03', tz: 'Europe/Paris', currency: 'EUR', regions: ['Paris'] },
  note: null, records: [], ...more,
});
const ok = (i) => {
  const r = buildAssistContext(i);
  assert.equal(r.ok, true, `${i.use}: ${r.reason}`);
  check(r.value, i.use);
  return r.value;
};
const reason = (i) => {
  const r = buildAssistContext(i);
  return r.ok ? 'ok' : r.reason;
};

/** 送る欄にも送らない欄にも印を置いた、全部の用途で送る物がある入力 */
function marked(use) {
  const events = [
    event('ID-ev1', { title: 'SEND-event', memo: 'NO-eventmemo' }),
    event('ID-ev2', { title: 'SEND-eventWithPlace', placeId: 'ID-pl1', note: 'NO-unknownfield' }),
    event('ID-ev3', { title: 'NO-deletedevent', deletedAt: AT }),
    event('ID-ev4', { title: 'NO-othertripevent', tripId: 2 }),
    // ほかの旅行のスポットに結ばれた予定：題は送り、スポットの名前は送らない
    event('ID-ev5', { title: 'SEND-event', placeId: 'ID-pl2' }),
    // 削除済みのスポットに結ばれた予定：名前は送らない
    event('ID-ev6', { title: 'SEND-event', placeId: 'ID-pl3' }),
  ];
  const listItems = [
    item('ID-it1', { title: 'SEND-packing', memo: 'NO-itemmemo', quantity: 424242, category: 'NO-badpackingcategory' }),
    item('ID-it2', { title: 'SEND-shopping', listKind: 'shopping', category: 'NO-shoppingcategory' }),
    item('ID-it3', { title: 'NO-deleteditem', deletedAt: AT }),
    item('ID-it4', { title: 'NO-othertripitem', tripId: 2 }),
    item('ID-it5', { title: 'NO-dailyitem', tripId: null, listKind: 'shopping' }),
    // 買い物の分類は、持ち物の一覧と同じ語でも送らない
    item('ID-it6', { title: 'SEND-shopping', listKind: 'shopping', category: 'documents' }),
  ];
  const places = [
    spot('ID-pl1', { name: 'SEND-place', memo: 'NO-address', lat: 48.424242, lng: 2.424242, mapUrl: 'https://NO-mapurl', applePlaceId: 'NO-appleid' }),
    spot('ID-pl2', { name: 'NO-othertripplace', tripId: 2 }),
    spot('ID-pl3', { name: 'NO-deletedplace', deletedAt: AT }),
  ];
  return input(use, {
    question: 'SEND-question',
    state: state({
      events, listItems, places,
      notes: [memoNote('ID-nt1'), memoNote('ID-nt2', { title: 'NO-othernotetitle', body: 'NO-othernotebody' })],
      reminders: [base('ID-rm', { tripId: 1, title: 'NO-reminder' })],
      attachments: [base('ID-at', { tripId: 1, name: 'NO-attachment', url: 'https://NO-attachmenturl' })],
    }),
    trip: {
      startDate: '2026-12-28', endDate: '2027-01-03', tz: 'Europe/Paris', currency: 'EUR', regions: ['SEND-region'],
      name: 'NO-tripname', budget: 424242, rate: 424242,
    },
    note: { id: 'ID-nt1', title: 'SEND-notetitle', body: 'SEND-notebody', memo: 'NO-x' },
    records: [
      { id: 424243, memo: 'SEND-record\nNO-secondline', category: null, amount: 424242, imageUri: 'NO-photo' },
      { id: 424244, memo: 'NO-categorized', category: 'food' },
    ],
  });
}

const SENT = {
  packing_missing: ['SEND-region', 'SEND-event', 'SEND-eventWithPlace', 'SEND-place', 'SEND-packing'],
  packing_destination: ['SEND-question', 'SEND-region', 'SEND-event', 'SEND-eventWithPlace', 'SEND-place', 'SEND-packing'],
  schedule_improve: ['SEND-region', 'SEND-event', 'SEND-eventWithPlace', 'SEND-place'],
  note_tidy: ['SEND-notetitle', 'SEND-notebody'],
  place_link: ['SEND-event', 'SEND-place'],
  record_category: ['SEND-record'],
  trip_question: ['SEND-question', 'SEND-region', 'SEND-event', 'SEND-eventWithPlace', 'SEND-packing', 'SEND-shopping', 'SEND-place'],
};

test('7 用途：送る欄だけが出て、送らない欄は本文にも preview にも出ない', () => {
  for (const use of c.ASSIST_USES) {
    const { body, preview, dropped } = ok(marked(use));
    for (const text of [JSON.stringify(body), previewText(preview)]) {
      assert.doesNotMatch(text, /NO-|ID-|424242|42424[34]|48\.42/, use);
      for (const s of SENT[use]) assert.ok(text.includes(s), `${use} ${s}`);
      const found = new Set(text.match(/SEND-[A-Za-z]+/g));
      assert.deepEqual([...found].sort(), [...SENT[use]].sort(), use);
    }
    assert.deepEqual(dropped, []);
  }
  assert.deepEqual(ok(marked('place_link')).body.events.map((e) => e.title), ['SEND-event']);
  assert.ok(ok(marked('trip_question')).body.items.every((i) => i.category === ''));
  // 旅行に属さないスポットの名前は送る
  const free = state({ places: [spot('p', { tripId: null })], events: [event('e', { placeId: 'p' })] });
  assert.equal(ok(input('schedule_improve', { state: free })).body.events[0].place, 'spot-p');
});

test('中身の形は見本の行と同じ欄だけ・refs は元の id と updatedAt を持つ', () => {
  const sample = JSON.parse(fs.readFileSync(new URL('./assist-contract-sample.json', import.meta.url), 'utf8'));
  for (const pair of sample.pairs) {
    const got = ok(marked(pair.request.use)).body;
    assert.deepEqual(Object.keys(got), Object.keys(pair.request));
    for (const s of ['events', 'items', 'places', 'records']) {
      if (pair.request[s].length) assert.deepEqual(Object.keys(got[s][0]), Object.keys(pair.request[s][0]), s);
    }
  }
  const q = ok(marked('trip_question'));
  assert.deepEqual(q.refs.byNumber.get(1), { kind: 'event', id: 'ID-ev1', updatedAt: 'u-ID-ev1' });
  assert.equal(q.refs.noteId, null);
  assert.equal(ok(marked('note_tidy')).refs.noteId, 'ID-nt1');
  assert.deepEqual(ok(marked('record_category')).refs.byNumber.get(1), { kind: 'record', id: 424243, category: null });
});

test('問い・メモを使わない用途は、長くても無視する', () => {
  ok({ ...marked('schedule_improve'), question: 'q'.repeat(5000), note: { id: 'ID-nt1', title: 't', body: 'b'.repeat(5000) } });
});

test('問い：500 字までは通り、501 字は too_long。空なら nothing_to_send', () => {
  const q = (question) => input('trip_question', { question });
  assert.equal(ok(q('a'.repeat(500))).body.question.length, 500);
  assert.equal(reason(q('a'.repeat(501))), 'too_long');
  // NFC の後で数える（分解した形の 1000 コードポイントは 500 字）
  assert.equal([...ok(q('e\u0301'.repeat(500))).body.question].length, 500);
  for (const empty of ['', '   ', '\n\u2028\t', '\u200b\u2060']) assert.equal(reason(q(empty)), 'nothing_to_send');
});

test('文字の直し：改行・制御文字・壊れたサロゲート', () => {
  const dirty = 'a\r\nb\u2028c\u2029d\u0085e\vf\fg\th\u0000i\u007fj\u009fk\ud800l\udc00m\ud83d\ude00';
  const v = ok(input('trip_question', {
    question: dirty,
    state: state({ events: [event('e', { title: dirty })], listItems: [item('i', { title: `\ud800${dirty}` })] }),
    trip: { startDate: null, endDate: null, tz: 'x\ny', currency: 'E\nR', regions: [dirty, ' \n ', ''] },
  }));
  const want = 'a  b c d e f g h i j k\uFFFDl\uFFFDm\u{1F600}';
  assert.equal(v.body.question, want);
  assert.equal(v.body.events[0].title, want);
  assert.equal(v.body.items[0].title, `\uFFFD${want}`);
  assert.deepEqual(v.body.trip, { start: '', end: '', tz: '', currency: '', regions: [want] });
});

test('メモの本文は改行を \\n にそろえて残し、ほかの制御文字は空白', () => {
  const notes = [memoNote('n1')];
  const v = ok(input('note_tidy', {
    state: state({ notes }),
    note: { id: 'n1', title: 'a\nb', body: '\n 1\r\n2\r3\u20284\u20295\u00856\v7\f8\n\n9\t0\u0000x\ud800 \n' },
  }));
  assert.deepEqual(v.body.note, { title: 'a b', body: '1\n2\n3\n4\n5\n6\n7\n8\n\n9 0 x\uFFFD' });
  assert.equal(v.preview[0].lines.length, 11);
});

test('記録は、どの改行の文字でも 1 行目だけ・未分類だけ', () => {
  const memos = ['\r\n\u2028  first\u2028NO-2', 'a\u2029NO', 'b\u0085NO', 'c\vNO', 'd\fNO', 'e\rNO', '\n \n', ''];
  const records = memos.map((memo, id) => ({ id, memo, category: id === 1 ? '' : null }));
  records.push({ id: 90, memo: 'NO-known', category: 'transport' }, { id: 91, memo: 'NO-unknownvalue', category: 'zzz' });
  const v = ok(input('record_category', { records }));
  assert.deepEqual(v.body.records.map((r) => r.memo), ['first', 'a', 'b', 'c', 'd', 'e']);
  assert.equal(reason(input('record_category', { records: records.slice(6) })), 'nothing_to_send');
});

test('長い題は 79 字＋…（NFC の後のコードポイント。絵文字を割らない）', () => {
  const of = (title) => ok(input('schedule_improve', { state: state({ events: [event('e', { title })] }) })).body.events[0].title;
  assert.equal(of('a'.repeat(80)), 'a'.repeat(80));
  assert.equal(of('a'.repeat(81)), `${'a'.repeat(79)}\u2026`);
  assert.equal(of('e\u0301'.repeat(80)), '\u00e9'.repeat(80));
  assert.equal(of(`${'a'.repeat(78)}\u{1F9E4}bc`), `${'a'.repeat(78)}\u{1F9E4}\u2026`);
  // 切れ目が結合した絵文字の途中でも、壊れたサロゲートにはならない
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  assert.ok(of(`${'a'.repeat(77)}${family}`).isWellFormed());
  const long = 'x'.repeat(200);
  const v = ok(input('trip_question', {
    question: 'q',
    state: state({
      events: [event('e', { placeId: 'p' })], places: [spot('p', { name: long })], listItems: [item('i', { title: long })],
    }),
    trip: { startDate: null, endDate: null, tz: '', currency: '', regions: [long] },
  }));
  for (const s of [v.body.events[0].place, v.body.items[0].title, v.body.trip.regions[0]]) assert.equal([...s].length, 80);
});

test('空の題は項目ごと外し、番号は詰める', () => {
  const events = [event('a', { title: ' \n\u0000' }), event('b', { title: '\u200b' }), event('c')];
  const listItems = [item('d', { title: '' }), item('e', { title: '\t' }), item('f')];
  const v = ok(input('packing_missing', { state: state({ events, listItems }) }));
  assert.deepEqual(rowsOf(v.body).map((r) => [r.n, r.title]), [[1, 'title-c'], [2, 'item-f']]);
  assert.deepEqual(v.dropped, []);
});

test('日付：逆さの旅行の日付は両方空・実在しない日付は空。予定の壊れた開始は外し、終わりは空にする', () => {
  const trip = (startDate, endDate) => ok(input('packing_missing', {
    trip: { startDate, endDate, tz: 'Europe/Paris', currency: 'EUR', regions: ['r'] },
  })).body.trip;
  assert.deepEqual([trip('2027-01-03', '2026-12-28').start, trip('2027-01-03', '2026-12-28').end], ['', '']);
  assert.deepEqual([trip('2026-02-30', '2026-12-28').start, trip('2026-02-30', '2026-12-28').end], ['', '2026-12-28']);
  assert.equal(trip('2026-12-28', '2026-12-28').end, '2026-12-28');
  const events = [
    event('a', { startsLocal: 'bad' }), event('b', { startsLocal: '2026-12-29' }),
    event('c', { endsLocal: '2026-12-29T08:00' }), event('d', { endsLocal: 'junk\n' }),
    event('e', { startsLocal: '2026-12-29', allDay: true, endsLocal: '2026-12-31', kind: 'zzz', tz: 'no\nzone' }),
  ];
  const got = ok(input('schedule_improve', { state: state({ events }) })).body.events;
  assert.deepEqual(got.map((e) => [e.title, e.end]), [['title-e', '2026-12-31'], ['title-c', ''], ['title-d', '']]);
  assert.deepEqual([got[0].kind, got[0].tz, got[0].all_day], ['other', '', true]);
});

test('needs：要る物が無ければ nothing_to_send', () => {
  const none = { startDate: null, endDate: null, tz: 'Europe/Paris', currency: 'EUR', regions: [] };
  const items = state({ listItems: [item('i')] });
  for (const use of c.ASSIST_USES) assert.equal(reason(input(use, { trip: none, state: items })), 'nothing_to_send', use);
  assert.equal(reason(input('place_link', { state: state({ events: [event('e')] }) })), 'nothing_to_send');
  assert.equal(reason(input('place_link', { state: state({ places: [spot('p')] }) })), 'nothing_to_send');
  // 候補はあるのに、先に入る地域で 1 件も入らない時は too_long
  const crowded = { ...none, regions: Array.from({ length: 200 }, () => '\u3042'.repeat(80)) };
  const long = state({ events: [event('e', { title: '\u3042'.repeat(80), placeId: 'p' })], places: [spot('p', { name: '\u3042'.repeat(80) })] });
  assert.equal(reason(input('schedule_improve', { trip: crowded, state: long })), 'too_long');
  // メモは、この旅行の生きている物だけ
  const n = { id: 'n', title: 't', body: 'b' };
  for (const notes of [[], [memoNote('n', { tripId: 2 })], [memoNote('n', { deletedAt: AT })]]) {
    assert.equal(reason(input('note_tidy', { state: state({ notes }), note: n })), 'nothing_to_send');
  }
  assert.equal(reason(input('note_tidy', { state: state({ notes: [memoNote('n')] }), note: { ...n, body: ' \n ' } })), 'nothing_to_send');
});

test('place_link の「場所の無い」は placeId が null の事。結び先がほかの旅行・名前が空・消えた予定は送らない', () => {
  const places = [spot('mine'), spot('other', { tripId: 2 }), spot('blank', { name: ' ' })];
  const events = [
    event('a', { placeId: 'other' }), event('b', { placeId: 'blank' }), event('c', { placeId: 'gone' }), event('d'),
  ];
  const got = ok(input('place_link', { state: state({ places, events }) })).body;
  assert.deepEqual(got.events.map((e) => e.title), ['title-d']);
  assert.deepEqual(got.places.map((p) => p.name), ['spot-mine']);
});

test('予定は日付順に並び、件数で落とすのは今日以降の遠い物より過ぎた物が先', () => {
  const at = (day) => `2026-12-${String(day).padStart(2, '0')}T09:00`;
  // 1〜28 日（過ぎた）＋29〜31 日と翌年の 4 件＝35 件。今日は 29 日
  const events = Array.from({ length: 31 }, (_, i) => event(`e${i}`, { title: at(i + 1), startsLocal: at(i + 1) }));
  for (let i = 1; i <= 4; i++) events.push(event(`f${i}`, { title: `f${i}`, startsLocal: `2027-01-0${i}T09:00` }));
  events.reverse();
  const v = ok(input('schedule_improve', { state: state({ events }) }));
  const starts = v.body.events.map((e) => e.start);
  assert.equal(starts.length, 30);
  assert.deepEqual(starts, [...starts].sort());
  // 今日以降の 7 件と、過ぎた物の新しい 23 件（6〜28 日）
  assert.equal(starts[0], at(6));
  assert.equal(starts.at(-1), '2027-01-04T09:00');
  assert.deepEqual(v.dropped, [{ section: 'events', used: 30, total: 35 }]);
  // 昨日から続く予定は、過ぎた物にしない
  const many = Array.from({ length: 30 }, (_, i) => event(`g${i}`, { startsLocal: '2027-01-02T09:00' }));
  const going = event('going', { title: 'going', startsLocal: '2026-12-01', endsLocal: '2026-12-29', allDay: true });
  const past = event('past', { title: 'past', startsLocal: '2026-12-28T09:00' });
  const titles = ok(input('schedule_improve', { state: state({ events: [past, ...many.slice(1), going] }) })).body.events.map((e) => e.title);
  assert.ok(titles.includes('going') && !titles.includes('past'));
});

test('「今日」は旅行の時刻帯で決める', () => {
  const events = Array.from({ length: 30 }, (_, i) => event(`g${i}`, { startsLocal: '2027-01-02T09:00' }));
  events.push(event('a', { title: 'd29', startsLocal: '2026-12-29T09:00' }));
  events.push(event('b', { title: 'd28', startsLocal: '2026-12-28T09:00' }));
  // UTC 29 日 12:00 は、キリティマティ（UTC+14）では 30 日
  const run = (tz) => ok(input('schedule_improve', {
    state: state({ events }), now: new Date('2026-12-29T12:00:00Z'),
    trip: { startDate: null, endDate: null, tz, currency: '', regions: [] },
  })).body.events.map((e) => e.title);
  const paris = run('Europe/Paris');
  assert.ok(paris.includes('d29') && !paris.includes('d28'));
  assert.ok(!run('Pacific/Kiritimati').includes('d29'));
});

test('リストは未チェックを先に入れ、本文はリストの並び', () => {
  const listItems = Array.from({ length: 50 }, (_, i) => item(`i${String(i).padStart(2, '0')}`, { sortKey: i, checked: i < 20 }));
  const v = ok(input('packing_missing', { state: state({ listItems }) }));
  const got = v.body.items.map((x) => x.title);
  const want = listItems.filter((x, i) => i >= 20 || i < 10).map((x) => x.title);
  assert.deepEqual(got, want);
  assert.deepEqual(v.dropped, [{ section: 'items', used: 40, total: 50 }]);
  assert.equal(v.body.items.filter((x) => x.checked).length, 10);
});

const wide = '\u3042'.repeat(80);
const heavy = (use, more = {}) => input(use, {
  question: 'q',
  state: state({
    events: Array.from({ length: 30 }, (_, i) => event(`e${String(i).padStart(2, '0')}`, { title: wide })),
    listItems: Array.from({ length: 40 }, (_, i) => item(`i${String(i).padStart(2, '0')}`, { title: wide, sortKey: i })),
    places: Array.from({ length: 40 }, (_, i) => spot(`p${i}`, { name: wide })),
  }),
  ...more,
});

test('バイトの上限：項目の単位で、用途ごとの順に落とす。題は切らない', () => {
  const counts = (use) => {
    const v = ok(heavy(use));
    for (const row of rowsOf(v.body)) assert.equal(row.title ?? row.name, wide);
    assert.ok(c.assistBodyBytes(v.body) > 6000 - 400, `${use} is filled`);
    assert.ok(v.dropped.length > 0);
    return [v.body.events.length, v.body.items.length, v.body.places.length];
  };
  const [pe, pi] = counts('packing_missing');
  assert.ok(pi >= 20 && pe <= 1, `items first ${pe}/${pi}`);
  const [qe, qi] = counts('trip_question');
  assert.ok(qe >= 19 && qi <= 1, `events first ${qe}/${qi}`);
  const [le, , lp] = counts('place_link');
  assert.ok(le >= 8 && Math.abs(le - lp) <= 1, `alternate ${le}/${lp}`);
});

test('落とすのは送る順の後ろから（入らない行が出たら、その区画はそこで終わり）', () => {
  // 3 件目より後ろに短い題があっても、飛び越して入れない
  const listItems = Array.from({ length: 40 }, (_, i) => item(`i${String(i).padStart(2, '0')}`, { title: i === 39 ? 'z' : wide, sortKey: i }));
  const v = ok(input('packing_missing', { state: state({ listItems }) }));
  assert.ok(!v.body.items.some((x) => x.title === 'z'));
});

test('JSON にした本文も body_max_bytes を超えない（引用符は JSON で伸びる）', () => {
  const quotes = '"'.repeat(80);
  const v = ok(input('trip_question', {
    question: '"'.repeat(500),
    state: state({
      events: Array.from({ length: 30 }, (_, i) => event(`e${i}`, { title: quotes, placeId: 'p' })),
      places: [spot('p', { name: quotes })],
      listItems: Array.from({ length: 40 }, (_, i) => item(`i${i}`, { title: quotes })),
    }),
    trip: { startDate: null, endDate: null, tz: '', currency: '', regions: Array.from({ length: 100 }, () => quotes) },
  }));
  assert.ok(v.dropped.some((d) => d.section === 'trip' && d.total === 100));
  const one = ok(input('packing_missing', {
    trip: { startDate: null, endDate: null, tz: '', currency: '', regions: Array.from({ length: 5000 }, () => 'a') },
  }));
  assert.ok(one.body.trip.regions.length < 5000);
});

test('メモ：900 字は通り 901 字は too_long。900 字以内でもバイトを超えたら too_long', () => {
  const of = (body) => input('note_tidy', { state: state({ notes: [memoNote('n')] }), note: { id: 'n', title: 't', body } });
  assert.equal(ok(of('a'.repeat(900))).body.note.body.length, 900);
  assert.equal(reason(of('a'.repeat(901))), 'too_long');
  ok(of('\u3042'.repeat(900)));
  assert.equal(reason(of('\u{1F600}'.repeat(900))), 'too_long');
});

/** 決まった種の乱数 */
const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test('乱数：旅行は混ざらず、番号・上限・preview がいつも合う', () => {
  const next = random(20261223);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const pieces = ['a', '\u3042', '\u00e9', 'e\u0301', '\u{1F600}', '\ud800', '\udc00', '\n', '\r', '\u2028', '\t', '\u0000', '"', '\\', ' ', '\u200d', '/'];
  const text = (mark) => mark + Array.from({ length: Math.floor(next() ** 3 * 120) }, () => pick(pieces)).join('');
  let built = 0;
  for (let round = 0; round < 250; round++) {
    const trips = [1, 2, 3];
    const tripId = pick(trips);
    const make = (make_, prefix) => Array.from({ length: Math.floor(next() * 60) }, (_, i) => {
      const t = pick(trips);
      return make_(`${prefix}${i}`, t, text(`T${t}-`));
    });
    const places = make((id, t, s) => spot(id, { tripId: t, name: s }), 'p');
    const events = make((id, t, s) => event(id, {
      tripId: t, title: s, startsLocal: `202${pick([6, 7])}-1${pick([0, 1, 2])}-1${pick([0, 5])}T09:00`,
      placeId: pick([null, ...places.filter((p) => p.tripId === t).map((p) => p.id)]),
      deletedAt: next() < 0.1 ? AT : null, memo: 'NO-',
    }), 'e');
    const listItems = make((id, t, s) => item(id, {
      tripId: t, title: s, listKind: pick(['packing', 'shopping']), checked: next() < 0.5, sortKey: Math.floor(next() * 9),
    }), 'i');
    const notes = [memoNote('n', { tripId })];
    for (const use of c.ASSIST_USES) {
      const i = input(use, {
        tripId, question: text('q'), state: state({ places, events, listItems, notes }),
        note: { id: 'n', title: text(`T${tripId}-`), body: text(`T${tripId}-`) },
        records: [{ id: 1, memo: text(`T${tripId}-`), category: null }],
        trip: { startDate: '2026-12-28', endDate: '2027-01-03', tz: 'Europe/Paris', currency: 'EUR', regions: [text(`T${tripId}-`)] },
      });
      const r = buildAssistContext(i);
      if (!r.ok) continue;
      built += 1;
      check(r.value, use);
      const sent = JSON.stringify(r.value.body);
      for (const t of trips) if (t !== tripId) assert.ok(!sent.includes(`T${t}-`), `${use} mixed`);
      assert.ok(!sent.includes('NO-'));
      for (const ref of r.value.refs.byNumber.values()) {
        const all = [...places, ...events, ...listItems];
        if (ref.kind !== 'record') assert.equal(all.find((x) => x.id === ref.id).tripId, tripId);
      }
    }
  }
  assert.ok(built > 800, `built ${built}`);
});

test('大きい件数でも固まらない', () => {
  const n = 20000;
  const places = Array.from({ length: n }, (_, i) => spot(`p${i}`));
  const v = state({
    places,
    events: Array.from({ length: n }, (_, i) => event(`e${i}`, { placeId: i % 2 ? `p${i}` : null })),
    listItems: Array.from({ length: n }, (_, i) => item(`i${i}`)),
  });
  const started = Date.now();
  for (const use of c.ASSIST_USES) {
    buildAssistContext(input(use, {
      state: v, question: 'q'.repeat(2_000_000).slice(0, use === 'trip_question' ? 400 : 2_000_000),
      records: Array.from({ length: n }, (_, i) => ({ id: i, memo: `m${i}`, category: null })),
    }));
  }
  assert.ok(Date.now() - started < 15000, `${Date.now() - started}ms`);
});

test('読むだけ：入力を書き換えない。保存・通信の部品を読まない', () => {
  const i = marked('trip_question');
  const before = JSON.stringify(i);
  ok(i);
  assert.equal(JSON.stringify(i), before);
  const source = fs.readFileSync(new URL('./assist-context-core.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), [
    './assist-contract-core', './proplus-projection-core', './proplus-v2-core', './trip-events-core', '@/i18n/i18n-core',
  ]);
});
