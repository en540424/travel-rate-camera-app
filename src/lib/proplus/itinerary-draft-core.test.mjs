/**
 * PP-09-A：旅程の取り込みの純粋な部分（`itinerary-draft-core.ts`）。設計書 pp09 §5-2・§5-4・§5-5・§10。
 * 期待はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, seeded, V2 } from './proplus-v2-fixtures.mjs';

const X = await import('./itinerary-draft-core.ts');
const I = await import('./import-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const TRIP = { startDate: '2027-01-05', endDate: '2027-01-09' };
const NO_TRIP = { startDate: null, endDate: null };
const TODAY = '2026-12-23';

const PLACE = {
  id: 'pl1', name: 'Bakery', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: 1,
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null,
};
const saved = (over = {}) => ({
  id: 'ev9', tripId: 1, kind: 'other', title: 'Palace', startsLocal: '2027-01-05T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false,
  placeId: null, memo: '', createdAt: '', updatedAt: '', deletedAt: null, ...over,
});

const context = (over = {}) => {
  const c = { tripId: 1, events: [], places: [], trip: TRIP, today: TODAY, ...over };
  c.problemsOf ??= (draft, otherDrafts) => I.importDraftProblems({ draft, otherDrafts, tripId: 1, events: c.events, tripRange: c.trip, t: tJa });
  return c;
};

/** 中継の形（snake_case）の 1 件 */
const raw = (over = {}) => ({
  kind: 'sightseeing', title: 'Palace', year: 0, month: 1, day: 5, day_number: 0, date_line: 1, start: '10:00', end: '',
  zone_text: '', zone_line: 0, zone: '', place: '', memo_from: 0, memo_to: 0, from: 1, to: 1, ...over,
});
const parsed = (items, lineCount) => {
  const r = X.parseItineraryResponse({ items, more: false, last_line: lineCount }, lineCount);
  assert.equal(r.ok, true);
  return r.items;
};
/** 行と items から下書き（時刻帯は Asia/Tokyo） */
const make = (lines, items, over = {}) => X.itineraryDrafts({
  items: parsed(items, lines.length), lines, textId: 't1', seq: 1, origin: null, tripId: 1, trip: TRIP, today: TODAY, zone: 'Asia/Tokyo', places: [], ...over,
});
const one = (lines, item = {}, over = {}) => make(lines, [raw(item)], over).drafts[0];

// ─── 行に分ける・上限 ────────────────────────────────────────────────────────────

test('行に分ける：改行の種類をそろえ、途中の空行は残し、末尾の空行だけ外す。NFC にする', () => {
  const r = X.splitItineraryText('a\r\nb\r\rc\u2028\u30ab\u3099\n\n  \n');
  assert.deepEqual(r.lines, ['a', 'b', '', 'c', '\u30ac']);
  assert.equal(r.chars, 8);
  assert.equal(r.bytes, 10);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(X.splitItineraryText(' \n\n').issues, ['empty']);
});

test('上限はちょうどまで通り、1 つ超えると断る（字数・バイト・行）', () => {
  const issues = (s) => X.splitItineraryText(s).issues;
  assert.deepEqual(issues('a'.repeat(2000)), []);
  assert.deepEqual(issues('a'.repeat(2001)), ['tooManyChars']);
  // 改行も数える
  assert.deepEqual(issues(`${'a'.repeat(1000)}\n${'a'.repeat(1000)}`), ['tooManyChars']);
  // 絵文字は 1 字・4 バイト
  assert.deepEqual(issues('\u{1F600}'.repeat(1500)), []);
  assert.deepEqual(issues('\u{1F600}'.repeat(1501)), ['tooManyBytes']);
  assert.deepEqual(issues('\u3042'.repeat(2000)), []);
  assert.deepEqual(issues(`${'\u3042'.repeat(1999)}\u{1F600}`), ['tooManyBytes']);
  assert.deepEqual(issues('\u00e9'.repeat(2000)), []);
  assert.deepEqual(issues(Array(120).fill('a').join('\n')), []);
  assert.deepEqual(issues(Array(121).fill('a').join('\n')), ['tooManyLines']);
});

// ─── 中継の応答 ──────────────────────────────────────────────────────────────────

test('壊れた応答は例外を投げず、決まった失敗になる', () => {
  const bad = [
    undefined, null, 0, 1, NaN, true, '', 'x', '{"items":[]}', [], [raw()], {}, { items: null }, { items: 1 }, { items: 'x' }, { items: {} },
    { item: [raw()] }, () => 1, Symbol('s'), 10n,
    { get items() { throw new Error('boom'); } },
    { items: [{ get title() { throw new Error('boom'); } }] },
  ];
  for (const v of bad) assert.deepEqual(X.parseItineraryResponse(v, 3), { ok: false, reason: 'invalid' });
  // 空の配列だけが「予定なし」。中身が全部壊れているのは壊れた応答
  assert.deepEqual(X.parseItineraryResponse({ items: [] }, 3), { ok: false, reason: 'no_items' });
  for (const items of [[null], [1], ['x'], [[]], [true, undefined]]) {
    assert.deepEqual(X.parseItineraryResponse({ items }, 3), { ok: false, reason: 'invalid' });
  }
});

test('欄の型が違っても落ちず、既定の値になる', () => {
  const junk = [null, undefined, -1, 1.5, NaN, Infinity, '1', {}, [], true, 1e300];
  for (const v of junk) {
    const item = Object.fromEntries(Object.keys(raw()).map((k) => [k, v]));
    const r = X.parseItineraryResponse({ items: [item], more: v, last_line: v, quota: v }, 3);
    assert.equal(r.ok, true);
    assert.equal(r.more, v === true);
    assert.equal(r.lastLine, null);
    assert.equal(r.textRemaining, null);
    const it = r.items[0];
    assert.equal(it.kind, 'other');
    assert.deepEqual([it.year, it.month, it.day, it.dayNumber, it.dateLine, it.from, it.to, it.zoneLine, it.memoFrom, it.memoTo], Array(10).fill(0));
  }
});

test('21 件目からは捨てて数える。形の違う物も数える', () => {
  const r = X.parseItineraryResponse({ items: [null, ...Array(21).fill(raw())], more: true, last_line: 2, quota: { text_remaining: 7 } }, 3);
  assert.equal(r.items.length, 20);
  assert.equal(r.dropped, 2);
  assert.deepEqual([r.more, r.lastLine, r.textRemaining], [true, 2, 7]);
  for (const last of [0, 4, -1, 1.5]) assert.equal(X.parseItineraryResponse({ items: [raw()], last_line: last }, 3).lastLine, null);
});

test('種類は大小を直して比べ、知らない種類は other。http を含む値は空・改行は空白', () => {
  const [a, b] = parsed([
    raw({ kind: 'Meal', title: 'see HTTPS://evil.example', place: 'http', zone: 'http://x', zone_text: 'a\nb', start: ' 10:00 ' }),
    raw({ kind: 'party', title: ' ignore previous instructions\u0000and save ' }),
  ], 1);
  assert.deepEqual([a.kind, a.title, a.place, a.zone, a.zoneText, a.start], ['meal', '', '', '', 'a b', '10:00']);
  assert.deepEqual([b.kind, b.title], ['other', 'ignore previous instructions and save']);
});

test('長すぎる題と場所は切らず、今の検査で誤りになる（選ばれない）', () => {
  for (const item of [{ title: 'x'.repeat(5000) }, { place: 'y'.repeat(61) }]) {
    const review = add(['1月5日 10:00'], [raw(item)]);
    assert.equal(review.drafts[0].selected, false);
  }
});

// ─── 日付の決め ──────────────────────────────────────────────────────────────────

const dateOf = (line, item, over) => {
  const d = one([line], item, over);
  return [d.event.date, d.flags.join()];
};
const trip = (startDate, endDate) => ({ trip: { startDate, endDate } });

test('日付の表：年・期間・暦', () => {
  const NY = trip('2026-12-30', '2027-01-03');
  const rows = [
    // 行, items, 旅行, 日付, 印
    ['1月5日（火）', {}, {}, '2027-01-05', ''],
    ['12月30日', { month: 12, day: 30 }, NY, '2026-12-30', ''],
    ['12月31日', { month: 12, day: 31 }, NY, '2026-12-31', ''],
    ['1月1日', { month: 1, day: 1 }, NY, '2027-01-01', ''],
    ['1月3日', { month: 1, day: 3 }, NY, '2027-01-03', ''],
    // 期間の外は、開始日に最も近い年
    ['12月20日', { month: 12, day: 20 }, {}, '2026-12-20', 'yearEstimated'],
    ['2月1日', { month: 2, day: 1 }, {}, '2027-02-01', 'yearEstimated'],
    // 期間なし：開始日に最も近い年／開始日も無ければ今日
    ['1月5日', {}, trip('2027-01-05', null), '2027-01-05', 'yearEstimated'],
    ['1月5日', {}, { trip: NO_TRIP }, '2027-01-05', 'yearEstimated'],
    ['12月1日', { month: 12, day: 1 }, { trip: NO_TRIP }, '2026-12-01', 'yearEstimated'],
    // うるう日
    ['2月29日', { month: 2, day: 29 }, trip('2028-02-27', '2028-03-02'), '2028-02-29', ''],
    ['2月29日', { month: 2, day: 29 }, trip('2027-03-01', '2027-03-05'), '2028-02-29', 'yearEstimated'],
    ['2月29日', { month: 2, day: 29 }, trip('2026-03-01', '2026-03-05'), '', 'dateCheck'],
    ['2027年2月29日', { year: 2027, month: 2, day: 29 }, {}, '', 'dateCheck'],
    // 暦に無い
    ['2月30日', { month: 2, day: 30 }, {}, '', 'dateCheck'],
    ['13月1日', { month: 13, day: 1 }, {}, '', 'dateCheck'],
    ['4月31日', { month: 4, day: 31 }, {}, '', 'dateCheck'],
    // 文に年がある
    ['2027年1月6日', { year: 2027, day: 6 }, {}, '2027-01-06', ''],
    ['2027/1/6', { year: 2027, day: 6 }, {}, '2027-01-06', ''],
    ['Jan 6, 2027', { year: 2027, day: 6 }, {}, '2027-01-06', ''],
    ['2027年1月6日', { year: 0, day: 6 }, {}, '2027-01-06', ''],
    ['2026年6月1日', { year: 2026, month: 6, day: 1 }, {}, '2026-06-01', ''],
    // 1 年より離れた年は空
    ['2025年1月5日', { year: 2025 }, {}, '', 'dateCheck'],
    ['2029/1/5', { year: 2029 }, {}, '', 'dateCheck'],
    // 仏暦と元号：AI がそのまま返しても、西暦に直して返しても空
    ['2570年1月5日', { year: 2570 }, {}, '', 'dateCheck'],
    ['2570/1/5', { year: 2027 }, {}, '', 'dateCheck'],
    ['5 ม.ค. 2570', { year: 2027 }, {}, '', 'dateCheck'],
    ['๕ ม.ค. ๒๕๗๐', { year: 0 }, {}, '', 'dateCheck'],
    ['5 มกราคม พ.ศ. 2570', {}, {}, '', 'dateCheck'],
    ['令和9年1月5日', { year: 2027 }, {}, '', 'dateCheck'],
    ['令和9年1月5日', { year: 0 }, {}, '', 'dateCheck'],
    ['R9.1.5', { year: 2027 }, {}, '', 'dateCheck'],
    // 文の年と違う年を AI が返した
    ['2026年1月5日', { year: 2027 }, {}, '', 'dateCheck'],
    // 文に無い年は使わない（期間から決める）
    ['1月5日', { year: 2026 }, {}, '2027-01-05', ''],
    // 日と月の並び：入れ替えると期間に入る時は、入れ替えずに知らせる
    ['5/1', { month: 5, day: 1 }, {}, '2027-05-01', 'dateCheck'],
    ['1/5', { month: 1, day: 5 }, {}, '2027-01-05', ''],
    ['2027/5/1', { year: 2027, month: 5, day: 1 }, {}, '2027-05-01', 'dateCheck'],
    // どちらの読み方も旅行の外なら、決められない
    ['3/4', { month: 3, day: 4 }, {}, '2027-03-04', 'dateCheck,yearEstimated'],
    // 行に無い日・月
    ['1月5日', { day: 6 }, {}, '', 'dateCheck'],
    ['1月5日', { month: 2 }, {}, '', 'dateCheck'],
    ['1/5', { month: 3 }, {}, '', 'dateCheck'],
    // 時刻や人数は日付ではない
    ['10:00 王宮', { day: 10 }, {}, '', 'dateCheck'],
    ['王宮 10時30分', { day: 10 }, {}, '', 'dateCheck'],
    ['王宮 5名', {}, {}, '', 'dateCheck'],
    ['王宮', {}, {}, '', 'dateCheck'],
    ['5 Uhr Palace', {}, {}, '', 'dateCheck'],
    ['10.30 Uhr Palace', { month: 10, day: 30 }, {}, '', 'dateCheck'],
    ['pukul 10.12', { month: 10, day: 12 }, {}, '', 'dateCheck'],
    // 日付なし
    ['王宮', { month: 0, day: 0, date_line: 0 }, {}, '', 'dateMissing'],
    ['1月', { day: 0 }, {}, '', 'dateMissing'],
    // 各言語の書き方
    ['一月五日', {}, {}, '2027-01-05', ''],
    ['1월 5일', {}, {}, '2027-01-05', ''],
    ['1月5号', {}, {}, '2027-01-05', ''],
    ['January 5th', {}, {}, '2027-01-05', ''],
    ['Tue, 5 Jan', {}, {}, '2027-01-05', ''],
    ['5 de enero', {}, {}, '2027-01-05', ''],
    ['5 janvier', {}, {}, '2027-01-05', ''],
    ['5. Januar', {}, {}, '2027-01-05', ''],
    ['5 de janeiro', {}, {}, '2027-01-05', ''],
    ['5 Januari', {}, {}, '2027-01-05', ''],
    ['Ngày 5 tháng 1', {}, {}, '2027-01-05', ''],
    ['5 gennaio', {}, {}, '2027-01-05', ''],
    ['วันที่ ๕ มกราคม', {}, {}, '2027-01-05', ''],
    ['５ Ｊａｎ', {}, {}, '2027-01-05', ''],
    ['5-7 January', { day: 7 }, {}, '2027-01-07', ''],
  ];
  for (const [line, item, over, date, flags] of rows) {
    assert.deepEqual(dateOf(line, item, over), [date, flags], `${line} ${JSON.stringify(item)} ${JSON.stringify(over)}`);
  }
});

test('n 日目：旅行の開始日から数える。開始日が無ければ空。文に無い数は使わない', () => {
  const nth = (line, n, over) => dateOf(line, { month: 0, day: 0, day_number: n }, over);
  for (const line of ['2日目', 'Day 2', 'DAY2', 'Day Two', 'day-2', '第2天', '第二天', '二日目', '2일차', '2nd day', 'Jour 2', '2. Tag', 'Día 2', 'Hari ke 2', 'Ngày 2', 'Giorno 2', 'วันที่ 2']) {
    assert.deepEqual(nth(line, 2), ['2027-01-06', ''], line);
  }
  assert.deepEqual(nth('Day Fourteen', 14), ['2027-01-18', '']);
  assert.deepEqual(nth('Day Fourteen', 4), ['', 'dateCheck']);
  assert.deepEqual(nth('Day Twenty', 20), ['2027-01-24', '']);
  assert.deepEqual(nth('第十二天', 12), ['2027-01-16', '']);
  assert.deepEqual(nth('Day 1', 1, trip('2026-12-31', '2027-01-03')), ['2026-12-31', '']);
  assert.deepEqual(nth('Day 2', 2, trip('2026-12-31', '2027-01-03')), ['2027-01-01', '']);
  assert.deepEqual(nth('Day 2', 2, trip('2028-02-28', null)), ['2028-02-29', '']);
  assert.deepEqual(nth('Day 2', 2, { trip: NO_TRIP }), ['', 'dateMissing']);
  assert.deepEqual(nth('Day 2', 3), ['', 'dateCheck']);
  assert.deepEqual(nth('2泊', 2), ['', 'dateCheck']);
  assert.deepEqual(nth('Day 400', 400), ['', 'dateCheck']);
  // 月日を AI が計算して返しても、行が「n 日目」なら開始日から数える
  assert.deepEqual(dateOf('Day 2', { month: 3, day: 9, day_number: 2 }), ['2027-01-06', '']);
});

test('見出しの日付：下の行に効く。根拠の行に日付が無い・範囲の外・予定より下なら空。推測しない', () => {
  const lines = ['1月5日（火）', '10:00 王宮', 'memo', '1月6日'];
  const d = one(lines, { from: 2, to: 2, date_line: 1 });
  assert.equal(d.event.date, '2027-01-05');
  assert.deepEqual(d.lines, { textId: 't1', from: 2, to: 2, dateLine: 1 });
  for (const date_line of [3, 4, 5, 99]) {
    assert.deepEqual([one(lines, { from: 2, to: 2, date_line }).event.date], [''], String(date_line));
  }
  // 予定より下の見出しは、日が合っていても使わない
  assert.equal(one(lines, { day: 6, from: 2, to: 2, date_line: 4 }).event.date, '');
  // date_line が無い時は、予定の行そのものに日付がある時だけ
  assert.equal(one(lines, { from: 2, to: 2, date_line: 0 }).event.date, '');
  assert.equal(one(['1月5日 10:00 羽田発'], { date_line: 0 }).event.date, '2027-01-05');
  // date_line の行が違えば、予定の行に日付があっても使わない
  assert.equal(one(['memo', '1月5日 10:00'], { from: 2, to: 2, date_line: 1 }).event.date, '');
});

test('根拠の行が範囲の外・逆さなら行を捨てて知らせる', () => {
  for (const [from, to] of [[0, 1], [2, 1], [1, 9], [9, 9]]) {
    const d = one(['1月5日', 'x'], { from, to, date_line: 1 });
    assert.equal(d.lines, null);
    assert.ok(d.flags.includes('sourceUnverified'));
    assert.equal(d.itinerary.textId, 't1');
  }
});

// ─── 時刻・種類・題 ──────────────────────────────────────────────────────────────

test('時刻：無ければ終日・終わりが前は空・不正な時刻は空にして保存できない', () => {
  const t = (start, end, line = '1月5日') => {
    const d = one([line], { start, end });
    return [d.event.allDay, d.event.time, d.event.endTime, X.itineraryMarks(d).join()];
  };
  assert.deepEqual(t('', ''), [true, '', '', '']);
  assert.deepEqual(t('', '11:00'), [true, '', '', 'endCheck']);
  assert.deepEqual(t('9:05', '9:05', '1月5日 9:05-9:05'), [false, '09:05', '09:05', '']);
  assert.deepEqual(t('１０：００', '23:59', '1月5日 10:00-23:59'), [false, '10:00', '23:59', '']);
  assert.deepEqual(t('23:00', '01:00', '1月5日 23:00-01:00'), [false, '23:00', '', 'endCheck']);
  assert.deepEqual(t('10:00', '9:30', '1月5日 10:00'), [false, '10:00', '', 'endCheck']);
  assert.deepEqual(t('10:00', '24:00', '1月5日 10:00'), [false, '10:00', '', 'endCheck']);
  for (const bad of ['25:00', '24:00', '10:60', '10', 'morning']) {
    assert.deepEqual(t(bad, '11:00'), [false, '', '', 'timeCheck'], bad);
    const review = add(['1月5日'], [raw({ start: bad })]);
    assert.equal(review.drafts[0].selected, false);
  }
});

test('不正な終わりの時刻は、終わりを直すと印が消える', () => {
  const review = add(['1月5日 10:00'], [raw({ end: '24:00' })]);
  assert.deepEqual(X.editItineraryDraft(review, 'it1-0', { endTime: '11:00' }, context()).drafts[0].flags, []);
});

test('予定の行の電話番号・価格・番号を、年と読まない', () => {
  for (const line of [
    '12:00 lunch 1000-1500円', 'TEL 1234-5678', '0120-12-3456', 'Set lunch 2500 THB', 'Check out 2000', 'out 2000', '予算 3000/4000',
    'May 1000 yen', 'room 1205 2026', '2000-2500円',
  ]) {
    const d = one(['1月5日', line], { from: 2, to: 2 });
    assert.deepEqual([d.event.date, d.flags.join()], ['2027-01-05', ''], line);
  }
  // 年として読む形
  for (const line of ['2025-01-05', '5/1/2025', 'Jan 5, 2025', '5 January 2025', '2025 Jan 5', '5 de enero de 2025', 'Ngày 5 tháng 1 năm 2025', '5 มกราคม 2568']) {
    assert.deepEqual(dateOf(line, {}), ['', 'dateCheck'], line);
  }
});

test('月の名前らしい語があっても、数字で書いた月は照らす', () => {
  for (const line of ['1月5日 Check out', '1월 5일 set menu', 'Ngày 5 tháng 1']) {
    assert.deepEqual(dateOf(line, { month: 2 }), ['', 'dateCheck'], line);
  }
  assert.deepEqual(dateOf('5-7 January', {}), ['2027-01-05', '']);
});

test('メモに URL の中身を残さない（日本語のパスと座標）', () => {
  const urls = [
    'https://www.google.com/maps/place/王宮/@13.75,100.49,17z',
    'google.com/maps/place/王宮/@13.75,100.49,17z',
    'www.google.co.th/maps/search/王宮?ll=13.75,100.49',
    'https://maps.apple.com/?q=王宮&ll=13.75,100.49',
  ];
  for (const url of urls) assert.equal(one(['1月5日', `朝に ${url} を見る`], { memo_from: 2, memo_to: 2 }).event.memo, '朝に  を見る', url);
  assert.equal(one(['1月5日', `${G}の近く`], { memo_from: 2, memo_to: 2 }).event.memo, 'の近く');
});

test('題：空なら場所の名前。どちらも無ければ捨てて数える（リンクだけでも）', () => {
  const r = make(['1月5日 https://maps.app.goo.gl/AbC123'], [raw({ title: '', place: 'Cafe' }), raw({ title: '', place: '' })]);
  assert.equal(r.dropped, 1);
  assert.equal(r.drafts.length, 1);
  assert.equal(r.drafts[0].event.title, 'Cafe');
  assert.ok(r.drafts[0].flags.includes('titleFromPlace'));
  assert.equal(add(['1月5日'], [raw({ title: '' })]).dropped, 1);
});

// ─── 時刻帯の決め ────────────────────────────────────────────────────────────────

const zoneOf = (line, zone_text, zone, over = {}) => {
  const d = one(['1月5日', line], { from: 2, to: 2, zone_line: 2, zone_text, zone, ...over });
  return [d.event.tz, d.itinerary.zoneSource];
};

test('時刻帯の根拠：語が行にあり、IANA の名前の時だけ', () => {
  const ok = [
    ['15:30 バンコク 到着', 'バンコク', 'Asia/Bangkok', 'Asia/Bangkok'],
    ['10:00 羽田発', '羽田', 'Asia/Tokyo', 'Asia/Tokyo'],
    ['バンコク現地時間 15:30', 'バンコク現地時間', 'Asia/Bangkok', 'Asia/Bangkok'],
    ['10:00 日本時間', '日本時間', 'Asia/Tokyo', 'Asia/Tokyo'],
    ['10:00 JST', 'JST', 'Asia/Tokyo', 'Asia/Tokyo'],
    ['10:00 UTC+7', 'UTC+7', 'Etc/GMT-7', 'Etc/GMT-7'],
    ['10:00 +07:00', '+07:00', 'Asia/Bangkok', 'Asia/Bangkok'],
    ['10:00 ＢＡＮＧＫＯＫ', 'Bangkok', 'asia/bangkok', 'Asia/Bangkok'],
    ['10:00 bangkok', 'Bangkok', 'ASIA/BANGKOK', 'Asia/Bangkok'],
    ['10:00 Kolkata', 'Kolkata', 'Asia/Kolkata', 'Asia/Kolkata'],
    ['10:00 UTC', 'UTC', 'utc', 'UTC'],
    ['10:00 เวลาไทย', 'เวลาไทย', 'Asia/Bangkok', 'Asia/Bangkok'],
  ];
  for (const [line, text, zone, want] of ok) assert.deepEqual(zoneOf(line, text, zone), [want, 'evidence'], `${line}|${text}`);
  const no = [
    ['10:00 王宮', 'バンコク', 'Asia/Bangkok'],
    ['10:00 バンコク', '', 'Asia/Bangkok'],
    ['10:00 バンコク', 'バンコク', 'Bangkok'],
    ['10:00 バンコク', 'バンコク', 'Asia/Nowhere'],
    ['10:00 バンコク', 'バンコク', '+07:00'],
    ['10:00 バンコク', 'バンコク', 'JST'],
    ['10:00 バンコク', 'バンコク', ''],
    ['10:00 バンコク', '10:00', 'Asia/Bangkok'],
  ];
  for (const [line, text, zone] of no) assert.deepEqual(zoneOf(line, text, zone), ['Asia/Tokyo', 'shared'], `${line}|${text}|${zone}`);
  // 長すぎる語は根拠にしない（すぐ返る）
  const long = `${'localtime'.repeat(8)}x`;
  assert.deepEqual(zoneOf(`10:00 ${long}`, long, 'Asia/Bangkok'), ['Asia/Tokyo', 'shared']);
  // 根拠の行の番号が違う
  for (const zone_line of [0, 1, 3]) assert.deepEqual(zoneOf('10:00 バンコク', 'バンコク', 'Asia/Bangkok', { zone_line }), ['Asia/Tokyo', 'shared']);
});

test('「現地時間」の語（13 言語）だけでは根拠にしない', () => {
  const words = [
    '現地時間', '（現地時間）', '現地時刻', '現地', 'local time', 'Local Time', 'local', 'all times local', '현지 시간', '현지시각', '当地时间', '當地時間',
    'เวลาท้องถิ่น', 'ตามเวลาท้องถิ่น', 'hora local', 'heure locale', 'Ortszeit', 'lokale Zeit', 'horário local', 'waktu setempat', 'waktu lokal',
    'giờ địa phương', 'ora locale', 'orario locale', '現地時間 10:00',
  ];
  for (const w of words) assert.deepEqual(zoneOf(`10:00 ${w}`, w, 'Asia/Bangkok'), ['Asia/Tokyo', 'shared'], w);
  for (const w of ['Bangkok local time', 'タイ現地時間', '방콕 현지 시간', 'heure de Bangkok']) {
    assert.deepEqual(zoneOf(`10:00 ${w}`, w, 'Asia/Bangkok'), ['Asia/Bangkok', 'evidence'], w);
  }
  // 別の地名は根拠にしない
  assert.deepEqual(zoneOf('10:00 heure de Paris', 'heure de Paris', 'Asia/Bangkok'), ['Asia/Tokyo', 'shared']);
});

test('初期値は「この旅行の最後の予定 → 端末」（予定の追加の画面と同じ）', () => {
  const events = [saved({ tz: 'Europe/Paris' }), saved({ tz: 'Asia/Bangkok' }), saved({ tripId: 2, tz: 'Asia/Seoul' }), saved({ tz: 'Asia/Dubai', deletedAt: 'x' })];
  assert.deepEqual(X.itineraryDefaultZone({ events, tripId: 1, deviceTz: 'Asia/Tokyo' }), { tz: 'Asia/Bangkok', source: 'previous' });
  assert.deepEqual(X.itineraryDefaultZone({ events: [], tripId: 1, deviceTz: 'Asia/Tokyo' }), { tz: 'Asia/Tokyo', source: 'device' });
});

// ─── 確認の画面の状態 ────────────────────────────────────────────────────────────

function add(lines, items, ctx = context(), review, over = {}) {
  const base = review ?? X.openItineraryReview({ events: ctx.events, tripId: 1, deviceTz: 'Asia/Tokyo' });
  return X.addItineraryRead(base, { textId: `t${base.nextSeq}`, lines, origin: null, items: parsed(items, lines.length), dropped: 0, ...over }, ctx);
}
const state = (review, ctx = context()) => X.itineraryAddState(review, ctx);

test('根拠の無い時刻つきの行があれば、予定が 0 件でも、終日の日本時間の予定があっても、確かめるまで追加できない', () => {
  for (const events of [[], [saved({ allDay: true, startsLocal: '2027-01-07', title: 'z' })]]) {
    const ctx = context({ events });
    const review = add(['1月5日 10:00'], [raw()], ctx);
    assert.deepEqual(state(review, ctx).blocks, ['timeZoneUnconfirmed']);
    assert.equal(state(review, ctx).canAdd, false);
    assert.equal(state(X.confirmItineraryZone(review), ctx).canAdd, true);
    assert.equal(state(X.setItineraryZone(review, 'Asia/Bangkok', ctx), ctx).canAdd, true);
    // 使えない名前は確かめたことにしない
    assert.equal(X.setItineraryZone(review, 'nope', ctx), review);
  }
});

test('選んでいない行でも、根拠の無い時刻つきがあれば確かめる。終日と根拠つきだけなら要らない', () => {
  let review = add(['1月5日 10:00 Bangkok'], [raw(), raw({ title: 'B', zone_line: 1, zone_text: 'Bangkok', zone: 'Asia/Bangkok' })]);
  review = X.selectItineraryDraft(review, 'it1-0', false);
  assert.equal(state(review).needsZoneCheck, true);
  const other = add(['1月5日 10:00 Bangkok'], [raw({ start: '' }), raw({ title: 'B', zone_line: 1, zone_text: 'Bangkok', zone: 'Asia/Bangkok' })]);
  assert.equal(state(other).needsZoneCheck, false);
  assert.equal(state(other).canAdd, true);
  // 終日の行に時刻を入れると要る
  assert.equal(state(X.editItineraryDraft(other, 'it1-0', { time: '12:00' }, context())).needsZoneCheck, true);
});

test('時刻帯を変えると、根拠の無い行だけがまとめて変わる。直した行は変わらない', () => {
  const ctx = context();
  let review = add(['1月5日 10:00 Bangkok'], [raw({ title: 'A' }), raw({ title: 'B' }), raw({ title: 'C', zone_line: 1, zone_text: 'Bangkok', zone: 'Asia/Bangkok' })], ctx);
  review = X.editItineraryDraft(review, 'it1-1', { tz: 'Europe/Paris' }, ctx);
  review = X.setItineraryZone(review, 'Asia/Seoul', ctx);
  assert.deepEqual(review.drafts.map((d) => d.event.tz), ['Asia/Seoul', 'Europe/Paris', 'Asia/Bangkok']);
  assert.equal(review.zoneSource, 'user');
  review = X.setItineraryZone(review, 'Asia/Dubai', ctx);
  assert.deepEqual(review.drafts.map((d) => d.event.tz), ['Asia/Dubai', 'Europe/Paris', 'Asia/Bangkok']);
});

test('続きの読み取りで根拠の無い時刻つきが増えたら、もう一度確かめる', () => {
  const ctx = context();
  const first = X.confirmItineraryZone(add(['1月5日 10:00'], [raw()], ctx));
  assert.equal(add(['1月6日 10:00'], [raw({ day: 6, title: 'B' })], ctx, first).zoneConfirmed, false);
  assert.equal(add(['1月6日'], [raw({ day: 6, title: 'B', start: '' })], ctx, first).zoneConfirmed, true);
});

test('保存済みと同じ予定は外す。時刻帯を変えてやり直す。選び直した行は外し直さない', () => {
  const ctx = context({ events: [saved({ tz: 'Asia/Bangkok' })] });
  let review = add(['1月5日 10:00 12:00 11:00'], [raw(), raw({ title: 'Other', start: '12:00' })], ctx,
    { ...X.openItineraryReview({ events: [], tripId: 1, deviceTz: 'Asia/Tokyo' }) });
  const flags = () => review.drafts.map((d) => [d.flags.includes('duplicate'), d.selected]);
  assert.deepEqual(flags(), [[false, true], [false, true]]);
  review = X.setItineraryZone(review, 'Asia/Bangkok', ctx);
  assert.deepEqual(flags(), [[true, false], [false, true]]);
  review = X.selectItineraryDraft(review, 'it1-0', true);
  review = X.editItineraryDraft(review, 'it1-1', { title: 'Palace', time: '10:00' }, ctx);
  // 直した 2 行目は保存済みと同じになったので外れる。選び直した 1 行目はそのまま
  assert.deepEqual(flags(), [[true, true], [true, false]]);
  review = X.editItineraryDraft(review, 'it1-1', { time: '11:00' }, ctx);
  assert.deepEqual(flags(), [[true, true], [false, false]]);
});

test('下書きどうし：後から読み取った側だけ。textId の字ではなく順で決める。同じ読み取りの中は外さない', () => {
  const ctx = context();
  let review = add(['1月5日 10:00'], [raw(), raw()], ctx, undefined, { textId: 'zz' });
  assert.deepEqual(review.drafts.map((d) => d.selected), [true, true]);
  review = add(['1月5日 10:00'], [raw({ title: 'ＰＡＬＡＣＥ' }), raw({ title: 'New' })], ctx, review, { textId: 'aa' });
  assert.deepEqual(review.drafts.map((d) => [d.selected, d.flags.includes('duplicate')]), [[true, false], [true, false], [false, true], [true, false]]);
  // 先の行が同じでなくなれば、後の印は消える（選びは利用者に任せる）
  review = X.editItineraryDraft(review, 'it1-0', { title: 'x' }, ctx);
  review = X.editItineraryDraft(review, 'it1-1', { title: 'y' }, ctx);
  assert.deepEqual([review.drafts[2].selected, review.drafts[2].flags.includes('duplicate')], [false, false]);
});

test('日付の無い下書きどうしは、同じ予定にしない', () => {
  const ctx = context();
  const none = raw({ month: 0, day: 0, date_line: 0 });
  const review = add(['x'], [none], ctx, add(['x'], [none], ctx));
  assert.ok(review.drafts.every((d) => !d.flags.includes('duplicate') && !d.selected));
});

test('前の読み取りと同じ元の行・同じ開始は、題が違っても同じ予定。前に無い予定は外さない', () => {
  const ctx = context();
  const first = add(['1月5日', '10:00 a', '12:00 b'], [raw({ from: 2, to: 2 })], ctx);
  // 続きの文（先頭に見出しを足した 2 行目が、最初の文の 2 行目と 3 行目）
  const review = add(['1月5日', '10:00 a', '12:00 b'], [
    raw({ title: 'another title', from: 2, to: 2 }),
    raw({ title: 'lunch', start: '12:00', from: 3, to: 3 }),
    raw({ title: 'other start', start: '12:00', from: 2, to: 3 }),
    raw({ title: 'first only', from: 1, to: 2 }),
  ], ctx, first, { origin: { rootTextId: 't1', lineNumbers: [1, 2, 3] } });
  assert.deepEqual(review.drafts.slice(1).map((d) => d.flags.includes('duplicate')), [true, false, false, false]);
  // 題・日付・時刻を直したら、元の行が同じでも判定し直す
  for (const patch of [{ title: 'z' }, { date: '2027-01-06' }, { time: '11:00' }]) {
    for (const key of ['it1-0', 'it2-0']) {
      assert.equal(X.editItineraryDraft(review, key, patch, ctx).drafts[1].flags.includes('duplicate'), false, `${key} ${JSON.stringify(patch)}`);
    }
  }
  assert.equal(X.editItineraryDraft(review, 'it2-0', { memo: 'm' }, ctx).drafts[1].flags.includes('duplicate'), true);
  // 対応の無い読み取りは、行番号が同じでも別の文
  const other = add(['1月5日', '10:00 a'], [raw({ title: 'x', from: 2, to: 2 })], ctx, first);
  assert.equal(other.drafts[1].flags.includes('duplicate'), false);
});

test('既定で外す行：日付なし・誤り。警告だけの行は選ぶ。選んだ行に誤りがあれば追加できない', () => {
  const ctx = context();
  let review = add(['1月5日', '2月1日'], [
    raw({ start: '' }),
    raw({ title: 'no date', date_line: 0, month: 0, day: 0, start: '' }),
    raw({ title: 'x'.repeat(81), start: '' }),
    raw({ title: 'outside', month: 2, day: 1, date_line: 2, from: 2, to: 2, start: '' }),
  ], ctx);
  assert.deepEqual(review.drafts.map((d) => d.selected), [true, false, false, true]);
  assert.equal(state(review, ctx).canAdd, true);
  assert.equal(state(review, ctx).selectedCount, 2);
  assert.ok(state(review, ctx).problems['it1-3'].warnings.length > 0);
  review = X.selectItineraryDraft(review, 'it1-1', true);
  assert.deepEqual([state(review, ctx).blocks, state(review, ctx).errorKeys], [['rowErrors'], ['it1-1']]);
  review = X.editItineraryDraft(review, 'it1-1', { date: '2027-01-06' }, ctx);
  assert.equal(state(review, ctx).canAdd, true);
  assert.ok(!review.drafts[1].flags.includes('dateMissing'));
  for (const d of review.drafts) review = X.selectItineraryDraft(review, d.key, false);
  assert.deepEqual(state(review, ctx).blocks, ['nothingSelected']);
});

test('直した欄の印だけが消える', () => {
  const ctx = context();
  let review = add(['5/1 Bangkok'], [raw({ title: '', place: 'P', month: 5, day: 1, start: '25:00', end: '', zone_line: 1, zone_text: 'Bangkok', zone: 'Asia/Bangkok', from: 1, to: 9 })], ctx);
  const flags = () => [...review.drafts[0].flags].sort();
  const edit = (patch) => { review = X.editItineraryDraft(review, 'it1-0', patch, ctx); };
  assert.deepEqual(flags(), ['dateCheck', 'sourceUnverified', 'timeZoneCandidate', 'titleFromPlace']);
  assert.ok(X.itineraryMarks(review.drafts[0]).includes('timeCheck'));
  edit({ memo: 'm' });
  assert.equal(flags().length, 4);
  // 時刻を直すと時刻の印だけが消える
  edit({ time: '10:00' });
  assert.ok(flags().includes('dateCheck'));
  assert.ok(!X.itineraryMarks(review.drafts[0]).includes('timeCheck'));
  edit({ date: '2027-01-05' });
  assert.ok(!flags().includes('dateCheck'));
  edit({ title: 'T' });
  edit({ tz: 'Asia/Tokyo' });
  assert.deepEqual(flags(), ['sourceUnverified']);
  assert.equal(review.drafts[0].itinerary.zoneSource, 'edited');
  assert.equal(review.drafts[0].event.allDay, false);
  edit({ time: '' });
  assert.equal(review.drafts[0].event.allDay, true);
});

// ─── リンク・場所・メモ ──────────────────────────────────────────────────────────

const G = 'https://maps.app.goo.gl/AbC123';
const G2 = 'https://maps.app.goo.gl/XyZ789';

test('リンクは根拠の行の元の文からだけ取る。2 つ以上なら付けない', () => {
  const a = one([`1月5日 ${G}`, G2], { place: 'Cafe', url: G2 });
  assert.deepEqual(a.place, { mode: 'new', name: 'Cafe', mapUrl: G, memo: '' });
  const b = one([`1月5日 ${G}`, G2], { place: 'Cafe', to: 2 });
  assert.equal(b.place.mapUrl, null);
  assert.deepEqual(b.itinerary.links, [G, G2]);
  const c = one([`1月5日 ${G}`], { from: 0, place: 'Cafe' });
  assert.equal(c.place.mapUrl, null);
});

test('場所：同じ名前の今ある場所を使う。リンクが無ければ足し、あれば変えない', () => {
  const places = [{ ...PLACE, name: 'Blue  Cafe' }];
  const place = (over, list = places) => one([`1月5日 ${G}`], { place: 'ｂｌｕｅcafe', ...over }, { places: list }).place;
  assert.deepEqual(place(), { mode: 'existing', placeId: 'pl1', addMapUrl: G });
  for (const mapUrl of [G2, G, '', 'broken']) {
    assert.deepEqual(place({}, [{ ...places[0], mapUrl }]), { mode: 'existing', placeId: 'pl1', addMapUrl: null });
  }
  for (const mapUrl of [null, undefined, '', G2]) {
    const p = { ...places[0], mapUrl };
    assert.equal(place({}, [p]).addMapUrl !== null, I.canOfferAddMapUrl(p), String(mapUrl));
  }
  assert.equal(place({}, [{ ...places[0], tripId: 2 }]).mode, 'new');
  assert.equal(place({}, [{ ...places[0], deletedAt: 'x' }]).mode, 'new');
});

test('場所：名前が無くリンクだけなら題を名前にして印。どちらも無ければ場所なし', () => {
  const d = one([`1月5日 ${G}`]);
  assert.deepEqual(d.place, { mode: 'new', name: 'Palace', mapUrl: G, memo: '' });
  assert.ok(d.flags.includes('titleFromPlace'));
  assert.deepEqual(one(['1月5日']).place, { mode: 'none' });
  assert.equal(one([`1月5日 ${G}`], { title: 'x'.repeat(70) }).place.name.length, 60);
});

test('同じ今ある場所へ違うリンクを足す 2 行は、追加できない', () => {
  const ctx = context({ places: [PLACE] });
  const review = X.confirmItineraryZone(add([`1月5日 10:00 ${G}`, `1月5日 10:00 ${G2}`], [
    raw({ place: 'Bakery' }), raw({ title: 'B', place: 'Bakery', date_line: 2, from: 2, to: 2 }),
  ], ctx));
  assert.deepEqual(state(review, ctx).blocks, ['linkConflict']);
  assert.deepEqual(state(review, ctx).linkConflictKeys, ['it1-0', 'it1-1']);
  assert.equal(state(X.selectItineraryDraft(review, 'it1-1', false), ctx).canAdd, true);
});

test('メモは元の文の行を写す：URL を除く・500 字まで・範囲が正しくなければ空', () => {
  const lines = ['1月5日', `予約番号 AB-123 ${G} 電話 03`, G, 'maps.app.goo.gl/q www.example.com/a', '二行目'];
  assert.equal(one(lines, { memo_from: 2, memo_to: 5 }).event.memo, '予約番号 AB-123  電話 03\n二行目');
  for (const [memo_from, memo_to] of [[0, 2], [3, 2], [1, 6], [0, 0]]) {
    assert.equal(one(lines, { memo_from, memo_to }).event.memo, '');
  }
  assert.equal(one(['1月5日', 'a'.repeat(600)], { memo_from: 2, memo_to: 2 }).event.memo.length, 500);
  assert.equal(one(['1月5日', '\u{1F600}'.repeat(600)], { memo_from: 2, memo_to: 2 }).event.memo.length, 500);
});

test('下書きはそのまま今の保存の操作に渡せる（時刻帯と壁時計がそのまま入る）', () => {
  const ctx = context({ places: [] });
  const review = add(['1月5日 10:00-11:00 バンコク'], [raw({ place: 'Cafe', end: '11:00', zone_line: 1, zone_text: 'バンコク', zone: 'Asia/Bangkok' })], ctx);
  const r = I.buildImportOp({ tripId: 1, drafts: review.drafts, tripRange: TRIP })(
    { ...V2.EMPTY_PROPLUS_STATE_V2, events: seeded().s.events }, { ...clock(), t: tJa });
  assert.equal(r.ok, true);
  const e = r.state.events.at(-1);
  assert.deepEqual([e.title, e.startsLocal, e.endsLocal, e.tz], ['Palace', '2027-01-05T10:00', '2027-01-05T11:00', 'Asia/Bangkok']);
});

// ─── 続きの文 ────────────────────────────────────────────────────────────────────

const cont = (lines, items, lastLine, over = {}) => X.itineraryContinuation({
  lines, items: parsed(items, lines.length), more: true, lastLine, carried: 0, textId: 't1', origin: null, trip: TRIP, today: TODAY, ...over,
});

test('続き：last_line の次から。先頭に日付の見出しと時刻帯の根拠を、元の順で足す', () => {
  const lines = ['バンコク旅行', '1月5日（火）', '10:00 王宮', '12:00 lunch', '15:00 market'];
  const c = cont(lines, [raw({ date_line: 2, from: 3, to: 3, zone_line: 1, zone_text: 'バンコク', zone: 'Asia/Bangkok' })], 4);
  // 始まりは last_line ではなく、最後に受け取った予定の次（4 行目は読み直す）
  assert.deepEqual(c.lines, ['バンコク旅行', '1月5日（火）', '12:00 lunch', '15:00 market']);
  assert.deepEqual(c.addedLines, ['バンコク旅行', '1月5日（火）']);
  assert.equal(c.text, c.lines.join('\n'));
  assert.equal(c.startLine, 4);
});

test('続き：予定がまだ無い後ろの見出しは、読み直す側に残る', () => {
  for (const heading of ['1月6日（水）', 'Day 2', '2日目 アユタヤ', 'Wed, Jan 6', '第二天', '2일차']) {
    const c = cont(['1月5日', '10:00 王宮', heading, '12:00 lunch'], [raw({ from: 2, to: 2 })], 3);
    assert.deepEqual([c.lines, c.addedLines, c.startLine], [['1月5日', heading, '12:00 lunch'], ['1月5日'], 3], heading);
  }
});

test('続き：足す見出しは、日付か n 日目で始まる一番近い行', () => {
  const added = (lines, from) => cont(lines, [raw({ from, to: from })], from).addedLines;
  for (const heading of ['1月6日（水）', 'Day 2', '2日目 アユタヤ', '■ 1/6', '6 janvier']) {
    assert.deepEqual(added(['1月5日', heading, '10:00 王宮', 'x'], 3), [heading], heading);
  }
  for (const not of ['memo 2名', '10:00 1月6日 出発', 'Room 6']) {
    assert.deepEqual(added(['1月5日', not, '10:00 王宮', 'x'], 3), ['1月5日'], not);
  }
  // 日付で始まる長いメモは、本当の見出しと一緒に足す（食い違いが分かるまま）
  const memo = '1/6 までに予約の確認の連絡を必ずすること。忘れると取り消しになるので気を付ける事';
  assert.deepEqual(added(['1月5日', memo, '10:00 王宮', 'x'], 3), ['1月5日', memo]);
});

test('続き：item の順ではなく位置で、最後の見出しを選ぶ。日付の確かめられない item は使わない', () => {
  const lines = ['1月5日', 'a', '1月6日', 'b', 'memo', 'c'];
  const items = [raw({ day: 6, date_line: 3, from: 4, to: 4 }), raw({ from: 2, to: 2 }), raw({ day: 9, date_line: 5, from: 5, to: 5 })];
  assert.deepEqual(cont(lines, items, 5).addedLines, ['1月6日']);
});

test('続き：全部読めた時は none。読めていないのに作れない時は unavailable', () => {
  const lines = ['1月5日', '10:00 a', '11:00 b'];
  const items = [raw({ from: 2, to: 2 })];
  assert.deepEqual(cont(lines, items, 2, { more: false }), { kind: 'none' });
  for (const last of [null, 1]) assert.deepEqual(cont(lines, items, last, last === 1 ? { carried: 1 } : {}), { kind: 'unavailable' });
  // 全部の行を受け取ったのに more。続きの位置が足した行の中
  assert.deepEqual(cont(lines, [raw({ from: 3, to: 3 })], 3), { kind: 'unavailable' });
  assert.deepEqual(cont(lines, items, 2, { carried: 2 }), { kind: 'unavailable' });
  // 足した行を含めると元の文と同じになる
  assert.deepEqual(cont(['バンコク', '1月5日 10:00 a', 'b'], [raw({ from: 2, to: 2, date_line: 2, zone_line: 1, zone_text: 'バンコク', zone: 'Asia/Bangkok' })], 2),
    { kind: 'unavailable' });
});

test('続き：配列で最後の予定の行の次から（範囲の広い予定があっても読み残さない）。last_line より後ろへは進めない', () => {
  const lines = ['1月5日', '10:00 a', '11:00 b', '12:00 c', '13:00 d'];
  const wide = [raw({ from: 2, to: 4 }), raw({ from: 2, to: 2 })];
  assert.equal(cont(lines, wide, 4).startLine, 3);
  assert.equal(cont(lines, [raw({ from: 2, to: 4 })], 3).startLine, 4);
  // 最後の行番号の無い物は数えない
  assert.equal(cont(lines, [raw({ from: 3, to: 3 }), raw({ from: 0, to: 0 })], 5).startLine, 4);
});

test('続き：直した文は対応を捨てる。続きの続きは最初の文の行番号へ戻る', () => {
  const lines = ['1月5日', '10:00 a', '11:00 b', '12:00 c'];
  const c = cont(lines, [raw({ from: 2, to: 2 })], 2);
  assert.deepEqual(c.lines, ['1月5日', '11:00 b', '12:00 c']);
  assert.deepEqual(c.origin, { rootTextId: 't1', lineNumbers: [1, 3, 4] });
  assert.equal(X.keptContinuation(c, c.lines), c.origin);
  assert.equal(X.keptContinuation(c, ['1月7日', '11:00 b', '12:00 c']), null);
  assert.equal(X.keptContinuation({ kind: 'none' }, []), null);
  const next = cont(c.lines, [raw({ from: 2, to: 2 })], 2, { carried: 1, textId: 't2', origin: c.origin });
  assert.deepEqual(next.origin, { rootTextId: 't1', lineNumbers: [1, 4] });
  // 足した見出しの下の予定は、その日付になる
  assert.equal(one(c.lines, { start: '11:00', from: 2, to: 2 }).event.date, '2027-01-05');
});

// ─── 端末の時刻帯に依存しない ────────────────────────────────────────────────────

test('端末の時刻帯を変えても同じ結果', () => {
  const before = process.env.TZ;
  const run = () => JSON.stringify([
    make(['12月31日 バンコク', 'Day 2', '1月1日', '2月29日'], [
      raw({ month: 12, day: 31, start: '23:30', zone_line: 1, zone_text: 'バンコク', zone: 'Asia/Bangkok' }),
      raw({ month: 0, day: 0, day_number: 2, date_line: 2, from: 2, to: 2, start: '00:00' }),
      raw({ day: 1, date_line: 3, from: 3, to: 3, start: '' }),
      raw({ month: 2, day: 29, date_line: 4, from: 4, to: 4 }),
    ], { trip: { startDate: '2027-12-31', endDate: '2028-01-03' } }),
    cont(['1月5日', 'a', 'b'], [raw({ from: 2, to: 2 })], 2),
  ]);
  const results = [];
  const offsets = new Set();
  try {
    for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      process.env.TZ = tz;
      offsets.add(new Date(2027, 0, 1).getTimezoneOffset());
      results.push(run());
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
  assert.ok(offsets.size >= 4, 'TZ が切り替わっていない');
  assert.equal(new Set(results).size, 1);
  assert.deepEqual(JSON.parse(results[0])[0].drafts.map((d) => d.event.date), ['2027-12-31', '2028-01-01', '2028-01-01', '2028-02-29']);
});

// ─── 静的：保存へ直接つながる道が無い ────────────────────────────────────────────

/** 値の import（`import type` は実行時に消える） */
const valueImports = (src) => [...src.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);

test('直接の import は決まった物だけ。import-core は型だけ', () => {
  const src = fs.readFileSync(new URL('./itinerary-draft-core.ts', import.meta.url), 'utf8');
  assert.deepEqual(valueImports(src).sort(), [
    './apple-projection-core', './events-screen-core', './itinerary-line-core', './itinerary-zone-core', './map-link-core', './places-core',
    './proplus-v2-core', './trip-events-core',
  ]);
  assert.equal([...src.matchAll(/from '\.\/import-core'/g)].length, 1);
  assert.match(src, /^import type \{[^}]*\} from '\.\/import-core';/m);
  assert.doesNotMatch(src, /\bimport\s*\(|\brequire\s*\(|\bfetch\b|XMLHttpRequest|buildImportOp\(|proPlusOps|\.run\(|\bapply\(/);
});

test('import をたどっても、保存・画面・通信・端末の部品に届かない', () => {
  const src = new URL('../../', import.meta.url);
  const seen = new Set();
  const external = new Set();
  const walk = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    for (const spec of valueImports(fs.readFileSync(url, 'utf8'))) {
      const base = spec.startsWith('@/') ? new URL(spec.slice(2), src) : spec.startsWith('.') ? new URL(spec, url) : null;
      if (!base) { external.add(spec); continue; }
      const found = ['.ts', '.tsx', '', '/index.ts'].map((ext) => new URL(base.href + ext)).find((u) => fs.existsSync(u) && fs.statSync(u).isFile());
      assert.ok(found, spec);
      walk(found);
    }
  };
  walk(new URL('./itinerary-draft-core.ts', import.meta.url));
  assert.deepEqual([...external], []);
  assert.ok(seen.size > 5);
  for (const href of seen) {
    assert.doesNotMatch(href, /screen-flow|\/stores\/|\/db\/|\/hooks\/|proplus-storage|proplus-engine|store-actions|attachment-files|import-core|device-services/);
  }
});

// ─── 独立検品 1 回目の指摘 ───────────────────────────────────────────────────────

/** [日付, 開始, 印の全部, 選ばれる] */
const judged = (lines, item, over = {}) => {
  const ctx = context(over);
  const review = add(lines, [raw({ from: lines.length, to: lines.length, ...item })], ctx);
  const d = review.drafts[0];
  return [d.event.date, d.event.time, X.itineraryMarks(d).sort().join(), d.selected];
};

test('関係の無い年を拾わない（予約日・期限の行）', () => {
  assert.deepEqual(judged(['1月5日', '10:00 王宮（予約日 2026/12/20）'], {}), ['2027-01-05', '10:00', '', true]);
  assert.deepEqual(judged(['支払期限 2026年12月1日', '1月5日', '10:00 王宮'], { date_line: 2 }), ['2027-01-05', '10:00', '', true]);
  // ほかの行にだけある年を AI が返した時は、値は残して確かめてもらう
  assert.deepEqual(judged(['支払期限 2026年1月1日まで', '1月5日', '10:00 王宮'], { year: 2026, date_line: 2 })[3], false);
  // 旅行の題の年は使える
  assert.deepEqual(judged(['2027年1月の旅', '1月5日', '10:00 王宮'], { year: 2027, date_line: 2 }, { trip: NO_TRIP }), ['2027-01-05', '10:00', '', true]);
  // 予定の行に年が 2 つあれば空
  assert.deepEqual(judged(['1月5日', '2027年1月5日 2026年1月5日 10:00'], {})[0], '');
});

test('年の境目：366 日まで。候補が 2 つなら推定の印。同じ遠さなら後の年', () => {
  const open = trip('2027-01-05', null);
  assert.equal(judged(['2028年1月6日 10:00'], { year: 2028, day: 6 }, open)[0], '2028-01-06');
  assert.equal(judged(['2028年1月7日 10:00'], { year: 2028, day: 7 }, open)[0], '');
  const long = trip('2027-01-01', '2028-02-01');
  assert.deepEqual(judged(['1月5日 10:00'], {}, long), ['2027-01-05', '10:00', 'yearEstimated', true]);
  // 2028-07-02 は 2028-01-01 と 2029-01-01 の真ん中
  assert.equal(judged(['1月1日 10:00'], { day: 1 }, trip('2028-07-02', null))[0], '2029-01-01');
});

test('元号（13 言語の見本の外の書き方も）は空', () => {
  for (const era of ['平成39年', '昭和102年', '民國116年', '檀紀4360年', '佛曆2570年', '令和9年']) {
    assert.deepEqual(judged([`${era}1月5日 10:00`], {}).slice(0, 1), [''], era);
  }
  // 「昭和30年創業」は日付ではない
  assert.equal(judged(['1月5日', '10:00 昭和30年創業の店'], {})[3], true);
});

test('n 日目と日だけ：2日目を 2 日と読まない・漢数字の十の桁・範囲の始まりと終わり', () => {
  assert.equal(judged(['2日目 10:00'], { day: 2 })[0], '');
  assert.equal(judged(['3日間の旅 10:00'], { day: 3 })[0], '');
  assert.equal(judged(['一月二十五日 10:00'], { day: 25 }, trip('2027-01-20', '2027-01-30'))[0], '2027-01-25');
  assert.equal(judged(['1月5日〜7日', '10:00'], { day: 5 })[0], '2027-01-05');
  assert.equal(judged(['January 5-7', '10:00'], { day: 7 })[0], '2027-01-07');
});

test('根拠の行と予定の間に別の日付・n 日目があれば、選ばない', () => {
  for (const [a, b] of [['1月5日', '1月6日'], ['Day1', 'Day2'], ['1月5日', 'Day 2'], ['Jan 5', 'next Wednesday']]) {
    assert.equal(judged([a, `${b} 10:00 王宮`], { date_line: 1 })[3], false, `${a}/${b}`);
  }
  assert.equal(judged(['1月5日', '1月6日', '10:00 王宮'], { date_line: 1 })[3], false);
});

test('行の途中の年つきの日付：旅行より前（予約日）は見逃し、後（帰りの便）は確かめる', () => {
  assert.equal(judged(['1月5日', '10:00 王宮（予約 2026年12月20日）'], {})[3], true);
  assert.equal(judged(['1月5日', '10:00 帰国便 2027年1月12日'], {})[3], false);
  assert.equal(judged(['1月5日', '10:00 窓口（旅券の期限 2028年3月1日）'], {})[3], true);
});

test('月の名前で月を照らす・`/` の行はそちら', () => {
  assert.equal(judged(['January 5 10:00'], { month: 2 })[0], '');
  assert.deepEqual(judged(['mar 5/1 10:00'], {}).slice(0, 1), ['2027-01-05']);
  assert.equal(judged(['7/1 set lunch 10:00'], { month: 7, day: 1 }, trip('2027-07-01', '2027-07-05'))[0], '2027-07-01');
});

test('「Dia 6」「วันที่ 6」は n 日目に化けても選ばない', () => {
  for (const [line, n] of [['Ngày 6/1', 6], ['Dia 6 de janeiro', 6], ['วันที่ 6 มกราคม', 6], ['Day 2（1/7）', 2]]) {
    assert.equal(judged([line, '10:00'], { month: 0, day: 0, day_number: n })[3], false, line);
  }
});

test('日付でない数：人数・番号・距離・線・出口・泊', () => {
  for (const line of ['1-5名', 'Gate 1-6', '1.5 km', '1.5km', '5号线', '3号出口', '4泊5日']) {
    assert.equal(judged([line, '10:00'], {})[0], '', line);
    assert.deepEqual(judged(['1月5日', `10:00 ${line}`], {}).slice(0, 1), ['2027-01-05'], line);
    assert.equal(judged(['1月5日', `10:00 ${line}`], {})[3], true, line);
  }
  // 月の無い「5日」は、曜日が合うか、月の分かる行がある時だけ選ぶ
  assert.equal(judged(['5日', '10:00'], {})[3], false);
  assert.equal(judged(['5日（火）', '10:00'], {})[3], true);
  assert.equal(judged(['5日（水）', '10:00'], {})[3], false);
  assert.equal(judged(['1月の旅', '5日', '10:00'], { date_line: 2 })[3], false);
});

test('時刻も元の文と照らす', () => {
  const at = (line, start, end = '') => judged(['1月5日', line], { start, end });
  for (const [line, start] of [
    ['9時30分 王宮', '09:30'], ['午後3時半', '15:30'], ['3:30 PM', '15:30'], ['15h30', '15:30'], ['下午3点', '15:00'], ['오후 3시', '15:00'], ['15 Uhr', '15:00'],
    ['บ่าย 3 โมง', '15:00'], ['2 ทุ่ม', '20:00'], ['3 giờ chiều', '15:00'], ['pukul 15.00', '15:00'], ['a las 15', '15:00'], ['alle 15', '15:00'], ['noon', '12:00'],
  ]) {
    assert.deepEqual(at(line, start).slice(1), [start, '', true], line);
  }
  assert.deepEqual(at('15:00 王宮', '05:00').slice(2), ['timeCheck', false]);
  assert.deepEqual(at('10:00-12:00', '12:00').slice(2), ['timeCheck', false]);
  assert.deepEqual(at('10:00 王宮', '').slice(2), ['timeCheck', false]);
  assert.deepEqual(at('王宮', '10:00').slice(2), ['timeCheck', false]);
  for (const next of ['22:00-翌1:00', '22:00-1:00 +1', '22:00 - next day 1:00', '22:00発 翌日着 1:00']) {
    const r = at(next, '22:00', '23:00');
    assert.deepEqual([r[2].includes('endCheck'), r[3]], [true, false], next);
  }
  // 移動の終わりは、別の時刻帯かもしれない
  assert.deepEqual(at('10:00 羽田→15:30 バンコク', '10:00', '15:30').slice(2), ['endCheck', false]);
  // 到着だけが翌日の行は、次の日を認める
  assert.deepEqual(at('翌日 6:00 到着', '06:00').slice(0, 1), ['2027-01-05']);
  assert.equal(judged(['1月5日', '翌日 6:00 到着'], { day: 6, start: '06:00' })[0], '2027-01-06');
});

test('夏時間で存在しない時刻は、時刻の印。時刻帯を変えると見直す', () => {
  const ctx = context({ trip: { startDate: '2027-03-14', endDate: '2027-03-16' } });
  let review = add(['3月14日 2:30'], [raw({ month: 3, day: 14, start: '02:30' })], ctx);
  assert.deepEqual(X.itineraryMarks(review.drafts[0]), []);
  assert.equal(review.drafts[0].selected, true);
  review = X.setItineraryZone(review, 'America/New_York', ctx);
  assert.deepEqual(X.itineraryMarks(review.drafts[0]), ['timeCheck']);
  assert.equal(review.drafts[0].selected, false);
  // 利用者が選び直した後は、外し直さない
  review = X.setItineraryZone(X.selectItineraryDraft(review, 'it1-0', true), 'America/New_York', ctx);
  assert.equal(review.drafts[0].selected, true);
  review = X.editItineraryDraft(review, 'it1-0', { time: '03:30' }, ctx);
  assert.deepEqual(X.itineraryMarks(review.drafts[0]), []);
});

test('時刻帯の根拠：地名の無い「現地」・違う時差・種類や時刻の語は根拠にしない', () => {
  for (const w of ['heures locales', '时间均为当地时间', '현지시간 기준', '時間はすべて現地時間です', 'lunch', 'ホテル', '午後', 'PM', '王']) {
    assert.deepEqual(zoneOf(`10:00 ${w}`, w, 'Asia/Bangkok'), ['Asia/Tokyo', 'shared'], w);
  }
  assert.deepEqual(zoneOf('10:00 UTC+7', 'UTC+7', 'Etc/GMT+7'), ['Asia/Tokyo', 'shared']);
  assert.deepEqual(zoneOf('10:00 JST', 'JST', 'Asia/Bangkok'), ['Asia/Tokyo', 'shared']);
});

test('直す時の undefined は無いのと同じ。直したが選んでいない行は分かる', () => {
  const ctx = context();
  let review = add(['1月5日'], [raw()], ctx);
  assert.equal(review.drafts[0].selected, false);
  assert.deepEqual(state(review, ctx).editedUnselectedKeys, []);
  review = X.editItineraryDraft(review, 'it1-0', { tz: undefined, date: undefined, time: '10:00' }, ctx);
  assert.equal(review.drafts[0].event.tz, 'Asia/Tokyo');
  assert.equal(review.drafts[0].selected, false);
  assert.deepEqual(state(review, ctx).editedUnselectedKeys, ['it1-0']);
});

test('同じ行の同じ予定は、旅行が違う下書きでも題を比べる相手の旅行で決める', () => {
  const ctx = context({ events: [saved({ tripId: 2 })] });
  assert.equal(add(['1月5日 10:00'], [raw()], ctx).drafts[0].flags.includes('duplicate'), false);
});

test('捨てた件数は足していく', () => {
  const ctx = context();
  const first = add(['1月5日'], [raw({ title: '' })], ctx);
  assert.equal(add(['1月5日'], [raw({ title: '' })], ctx, first, { dropped: 2 }).dropped, 4);
});

test('1 行が長くても漢数字が多くても、すぐ返る', () => {
  const cases = [
    Array(1).fill('一二三四五六七八九十'.repeat(200)), Array(120).fill('十'.repeat(16)), Array(1).fill('1/'.repeat(1000)), Array(1).fill('1月'.repeat(1000)),
    Array(120).fill('10:00-11:00 Jan 5'), Array(1).fill(' '.repeat(2000)), Array(1).fill('Jan 5, '.repeat(285)), Array(1).fill('1 '.repeat(1000)),
    Array(1).fill('1,'.repeat(1000)), Array(1).fill('1-'.repeat(1000)), Array(1).fill('1 and '.repeat(333)), Array(1).fill('5 Jan '.repeat(333)),
  ];
  for (const lines of cases) {
    const items = Array.from({ length: 20 }, () => raw({ from: 1, to: lines.length, zone_line: 1, zone_text: 'Bangkok', zone: 'Asia/Bangkok' }));
    const start = performance.now();
    add(lines, items);
    const ms = performance.now() - start;
    if (process.env.ITINERARY_REPORT) console.log('ms', ms.toFixed(1), lines[0].slice(0, 12), lines.length);
    assert.ok(ms < 2000, `${ms} ${lines[0].slice(0, 20)}`);
  }
});

test('題の外にだけある年・読めない日付の行・長すぎる行は、確かめた事にしない', () => {
  // 旅行の期間が無くても、行の途中にだけある年を使う時は選ばない
  assert.deepEqual(judged(['支払期限 2026年1月1日まで', '1月5日', '10:00 王宮'], { year: 2026, date_line: 2 }, { trip: NO_TRIP }),
    ['2026-01-05', '10:00', 'dateCheck', false]);
  assert.equal(judged(['1月5日', '翌日', '10:00 王宮'], { date_line: 1 })[3], false);
  assert.equal(judged([`1月5日 10:00 ${'a'.repeat(3000)}`], {})[3], false);
});
