/**
 * 旅のしおりの「今日の流れ」の核（`today-flow-core.ts`）。期待の分け方・順・文はこの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const { buildTodayFlow, todayFlowDate, withTodayFlow } = await import('./today-flow-core.ts');
const { buildTripHubPlus } = await import('./trip-hub-core.ts');
const { dayFlowTrip } = await import('./schedule-day-flow-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const { continuingUntil, formatEventTimeLocal } = await import('../../utils/locale-date-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const STAMP = '2026-12-01T00:00:00.000Z';
const DATE = '2026-12-08';
const stamp = { createdAt: STAMP, updatedAt: STAMP, deletedAt: null };
/** `start`・`end` は `HH:mm`（当日）か `YYYY-MM-DDTHH:mm`。`start` が null は終日 */
function ev(id, start, o = {}) {
  const allDay = start === null;
  const at = (v) => (v.includes('-') ? v : `${DATE}T${v}`);
  return {
    id, tripId: 1, kind: o.kind ?? 'sightseeing', title: o.title ?? `予定${id}`, startsLocal: allDay ? DATE : at(start),
    endsLocal: o.end === undefined ? null : allDay ? o.end : at(o.end), tz: o.tz ?? 'Asia/Tokyo', endsTz: o.endsTz ?? null, allDay,
    placeId: o.placeId ?? null, memo: '', ...stamp,
  };
}
const reminder = (id, time, o = {}) => ({
  id, tripId: 1, target: o.target ?? { type: 'none' }, title: o.title ?? `通知${id}`,
  trigger: { kind: 'absolute', atLocal: `${DATE}T${time}`, tz: o.tz ?? 'Asia/Tokyo' }, enabled: true, doneAt: null, ...stamp,
});
const forEvent = (eventId) => ({ target: { type: 'event', eventId } });

function build(o = {}) {
  const input = {
    access: o.access ?? 'full', loadStatus: o.loadStatus ?? { status: 'ok' }, deleteIncomplete: false, saveUnknown: false,
    state: { places: o.places ?? [], events: o.events ?? [], reminders: o.reminders ?? [], listItems: [], notes: [], attachments: [] },
    tripId: 1, trip: dayFlowTrip(1, false), today: { date: DATE, tz: o.tz ?? 'Asia/Tokyo' },
    now: new Date(o.instant ?? `${DATE}T${o.now ?? '13:20'}:00+09:00`),
    endedTrips: o.endedTrips ?? { status: 'ready', ids: new Set() },
  };
  const plus = buildTripHubPlus(input);
  return buildTodayFlow({
    input, sections: plus.kind === 'ready' ? plus.sections : null, deviceTz: 'Asia/Tokyo', t,
    eventTime: (e) => formatEventTimeLocal(e, t, o.clock ?? '24h', 'ja'),
    untilText: (e, date) => continuingUntil(e, date, t, o.clock ?? '24h', 'ja'),
    clockText: (local, tz) => formatEventTimeLocal({ allDay: false, startsLocal: local, endsLocal: null, tz, endsTz: null }, t, o.clock ?? '24h', 'ja'),
  });
}
/** 行を短い文字にする */
const shape = (f) => f.rows.map((r) => {
  if (r.kind === 'event') return `${r.id}:${r.state}`;
  if (r.kind === 'reminder') return `R ${r.id}${r.done ? ' 済' : ''}`;
  if (r.kind === 'gap') return 'G';
  if (r.kind === 'nowLine') return '今';
  return `${r.kind} ${r.id}`;
});
const row = (f, id) => f.rows.find((r) => r.id === id);
const until = (time) => t('proplus.event.continuing.until', { time });
const reminded = (time) => t('proplus.tripHome.reminded', { time });

test('済み・今・次・その後：終わりの時刻ちょうどは済み・始まりの時刻ちょうどは今・終わりなしは仮の 1 時間', () => {
  const events = [
    ev('ended', '09:00', { end: '13:20' }), ev('assumedDone', '12:20'), ev('assumedNow', '12:21'),
    ev('starting', '13:20', { end: '14:00' }), ev('next', '15:00'), ev('same', '15:00'), ev('later', '18:00'),
  ];
  const f = build({ events });
  assert.deepEqual(shape(f).filter((x) => x !== 'G'), [
    'ended:done', 'assumedDone:done', 'assumedNow:now', 'starting:now', '今', 'next:next', 'same:later', 'later:later',
  ]);
  const done = row(f, 'ended');
  assert.ok(done.sub.startsWith(t('proplus.ui.listJoin', { a: t('proplus.todayFlow.done'), b: until('13:20') })), done.sub);
  assert.ok(done.a11y.startsWith(t('proplus.todayFlow.done')) && done.a11y.includes('09:00') && done.a11y.includes('予定ended'), done.a11y);
  // 「済み」を二重に読まない
  assert.equal(done.a11y.split(t('proplus.todayFlow.done')).length, 2);
  assert.ok(row(f, 'next').a11y.startsWith(t('proplus.todayFlow.next')), row(f, 'next').a11y);
  assert.equal(row(f, 'assumedNow').time, '12:21');
  // 終わりなしは「〜まで」を出さない
  assert.equal(row(f, 'assumedNow').sub.includes('まで'), false);
});

test('時刻帯の違い：分け方は絶対時刻で決め、時刻帯の注記を落とさない', () => {
  // バンコク 11:00〜12:00 ＝ 日本 13:00〜14:00
  const f = build({ events: [ev('bkk', '11:00', { end: '12:00', tz: 'Asia/Bangkok' })] });
  assert.equal(row(f, 'bkk').state, 'now');
  assert.ok(row(f, 'bkk').sub.includes(t('proplus.event.timeZoneNote', { tz: 'Asia/Bangkok' })), row(f, 'bkk').sub);
  assert.equal(build({ events: [ev('bkk', '11:00', { end: '12:00', tz: 'Asia/Bangkok' })], now: '14:00' }).rows.find((r) => r.id === 'bkk').state, 'done');
});

test('「今」の線の位置：最初・途中・空きの中・最後', () => {
  const events = [ev('a', '09:00', { end: '10:00' }), ev('b', '14:00', { end: '15:00' })];
  assert.deepEqual(shape(build({ events, now: '08:00' })), ['今', 'a:next', 'G', 'b:later']);
  assert.deepEqual(shape(build({ events, now: '09:30' })), ['a:now', '今', 'G', 'b:next']);
  assert.deepEqual(shape(build({ events, now: '12:00' })), ['a:done', 'G', '今', 'b:next']);
  assert.deepEqual(shape(build({ events, now: '16:00' })), ['a:done', 'G', 'b:done', '今']);
  assert.equal(build({ events }).rows.find((r) => r.kind === 'nowLine').text, t('proplus.todayFlow.now', { time: '13:20' }));
  // 線の時刻は今日の計算の時刻帯・12 時間の書式も画面の書式
  assert.equal(build({ events, tz: 'Asia/Bangkok', clock: '12h' }).rows.find((r) => r.kind === 'nowLine').text,
    t('proplus.todayFlow.now', { time: formatEventTimeLocal({ allDay: false, startsLocal: `${DATE}T11:20`, endsLocal: null, tz: 'Asia/Bangkok', endsTz: null }, t, '12h', 'ja') }));
});

test('リマインダー：今日の行がある予定に付いた物は補足にまとめ、付かない物と明日の予定の物は行になる', () => {
  const events = [ev('a', '15:00'), ev('tomorrow', '2026-12-09T09:00')];
  const reminders = [
    reminder('att', '14:30', forEvent('a')), reminder('rung', '09:00', forEvent('a')),
    reminder('solo', '14:00'), reminder('past', '08:00'), reminder('tmr', '20:00', forEvent('tomorrow')),
  ];
  const f = build({ events, reminders });
  assert.deepEqual(shape(f), ['R past 済', '今', 'R solo', 'a:next', 'R tmr']);
  assert.ok(row(f, 'a').sub.includes(reminded('14:30')), row(f, 'a').sub);
  // 鳴り終わった物に「知らせます」と言わない
  assert.equal(row(f, 'a').sub.includes(reminded('09:00')), false);
  assert.equal(row(f, 'solo').sub, t('proplus.reminders.title'));
  assert.deepEqual(row(f, 'solo').href, { pathname: '/proplus/reminders', params: { tripId: '1' } });
  assert.ok(row(f, 'past').a11y.startsWith(t('proplus.todayFlow.done')));
});

test('空きの文は予定の画面と同じ（仮の長さの注記も）', () => {
  const gap = (events) => build({ events }).rows.find((r) => r.kind === 'gap').text;
  assert.equal(gap([ev('a', '09:00', { end: '10:00' }), ev('b', '14:30')]),
    t('proplus.schedule.gap.timed', { from: '10:00', to: '14:30', duration: t('proplus.schedule.gap.hoursMinutes', { hours: 4, minutes: 30 }) }));
  assert.equal(gap([ev('a', '09:00'), ev('b', '12:00')]),
    `${t('proplus.schedule.gap.timed', { from: '10:00', to: '12:00', duration: t('proplus.schedule.gap.hours', { hours: 2 }) })}\n${t('proplus.schedule.gap.assumed')}`);
  assert.equal(gap([ev('a', '09:00', { end: '10:00' }), ev('b', '12:00', { tz: 'Asia/Bangkok' })]),
    t('proplus.schedule.gap.untimed', { duration: t('proplus.schedule.gap.hours', { hours: 4 }) }));
});

test('続いている予定と終日：先頭に出し、「〜まで」を出す。今日もう終わった続きは出さない', () => {
  const events = [
    ev('stay', '2026-12-07T15:00', { end: '2026-12-10T11:00', kind: 'stay' }),
    ev('over', '2026-12-07T22:00', { end: '01:00' }),
    ev('all', null), ev('a', '15:00'),
  ];
  const f = build({ events, reminders: [reminder('r', '14:00', forEvent('all'))] });
  // 空きは予定の画面の決めのまま（01:00 に終わった予定の後ろ）
  assert.deepEqual(shape(f), ['continuing stay', 'allDay all', 'G', '今', 'a:next']);
  assert.equal(row(f, 'stay').time, continuingUntil(events[0], DATE, t, '24h', 'ja'));
  assert.equal(row(f, 'all').time, t('proplus.event.allDay'));
  assert.ok(row(f, 'all').sub.includes(reminded('14:00')), row(f, 'all').sub);
  assert.ok(row(f, 'stay').a11y.includes('予定stay') && row(f, 'stay').a11y.includes('まで'), row(f, 'stay').a11y);
});

test('今の節が出していた事を落とさない：重なりの印・場所・次の日に終わる予定・日付変更線をこえる便', () => {
  const places = [{ id: 'p', tripId: 1, name: '駅前', ...stamp }];
  const f = build({ events: [ev('a', '14:00', { end: '16:00', placeId: 'p' }), ev('b', '15:00', { end: '17:00' }), ev('night', '23:00', { end: '2026-12-09T07:00', kind: 'transport' })], places });
  assert.ok(row(f, 'a').sub.includes('駅前') && row(f, 'a').sub.includes(t('proplus.schedule.overlapRow')), row(f, 'a').sub);
  // 次の日に終わる予定は月日も分かる
  assert.ok(row(f, 'night').sub.startsWith(formatEventTimeLocal(ev('night', '23:00', { end: '2026-12-09T07:00' }), t, '24h', 'ja')), row(f, 'night').sub);
  // 出発は 12/9 の 10:00（オークランド）・到着は 12/8 の 17:00（ホノルル）：今日が始まりでも続きでもないが、いま飛んでいる
  const flight = ev('flight', '2026-12-09T10:00', { end: '2026-12-08T20:00', tz: 'Pacific/Auckland', endsTz: 'Pacific/Honolulu', kind: 'transport' });
  // ホノルルの 12/8 13:00（出発の 2 時間後）
  const crossing = build({ events: [flight], tz: 'Pacific/Honolulu', instant: '2026-12-08T23:00:00Z' });
  assert.deepEqual(shape(crossing), ['flight:now', '今']);
  assert.equal(row(crossing, 'flight').time, continuingUntil(flight, DATE, t, '24h', 'ja'));
  assert.equal(crossing.empty, null);
});

test('今日もう終わった続きの予定しか無い日は「もうありません」', () => {
  const f = build({ events: [ev('over', '2026-12-07T22:00', { end: '01:00' })] });
  assert.deepEqual([f.rows, f.empty], [[], t('proplus.tripHome.none.over')]);
});

test('予定 0 件の日：文と 2 つのボタン。リマインダーだけがあっても文を出す', () => {
  const none = build();
  assert.deepEqual([none.rows, none.empty], [[], t('proplus.schedule.empty.title')]);
  const other = build({ events: [ev('t', '2026-12-09T09:00')], reminders: [reminder('r', '14:00')] });
  assert.deepEqual([shape(other), other.empty], [['今', 'R r'], t('proplus.tripHome.none.today')]);
  assert.equal(none.add.label, t('proplus.tripHome.addEvent'));
  assert.equal(none.paste.label, t('proplus.import.entry'));
  assert.equal(build({ events: [ev('a', '15:00')] }).empty, null);
});

test('リマインダーが読めない時の 1 行（読み込み中は言わない）', () => {
  const events = [ev('a', '15:00')];
  assert.equal(build({ events, endedTrips: { status: 'failed' } }).remindersFailed, t('proplus.schedule.reminders.failed'));
  assert.equal(build({ events, endedTrips: { status: 'loading' } }).remindersFailed, null);
  assert.equal(build({ events }).remindersFailed, null);
});

test('見出しと行き先', () => {
  const f = build({ events: [ev('a', '15:00')] });
  assert.equal(f.heading, '今日 12月8日（火）');
  assert.deepEqual(f.byDay.href, { pathname: '/proplus/schedule', params: { date: DATE, tripId: '1' } });
  assert.deepEqual(row(f, 'a').href, { pathname: '/proplus/schedule', params: { date: DATE, event: 'a' } });
  assert.deepEqual(f.add.href, { pathname: '/proplus/event-edit', params: { tripId: '1', date: DATE } });
  assert.deepEqual(f.paste.href, { pathname: '/proplus/import', params: { tripId: '1' } });
});

test('full でない・読み込み中・読めない時は作らない', () => {
  for (const access of ['read_only', 'upsell', 'hidden']) assert.equal(build({ access }), null, access);
  assert.equal(build({ loadStatus: { status: 'loading' } }), null);
  assert.equal(build({ loadStatus: { status: 'blocked', reason: 'newer_version' } }), null);
});

test('出す条件：契約中・使用中の旅行・終了していない・旅行中か日付なし・「今日」がある', () => {
  const base = (over = {}, phase = 'during') => ({ kind: 'trip', phase, trip: { id: 1, inUse: true, ended: false, ...over } });
  const plus = { kind: 'ready', today: { date: DATE, tz: 'Asia/Tokyo' } };
  assert.equal(todayFlowDate('full', base(), plus), DATE);
  assert.equal(todayFlowDate('full', base({}, 'unknown'), plus), DATE);
  for (const phase of ['before', 'after']) assert.equal(todayFlowDate('full', base({}, phase), plus), null, phase);
  for (const access of ['read_only', 'upsell', 'hidden']) assert.equal(todayFlowDate(access, base(), plus), null, access);
  assert.equal(todayFlowDate('full', base({ inUse: false }), plus), null);
  assert.equal(todayFlowDate('full', base({ ended: true }), plus), null);
  assert.equal(todayFlowDate('full', base(), { kind: 'ready', today: null }), null);
  assert.equal(todayFlowDate('full', base(), { kind: 'loading' }), null);
  assert.equal(todayFlowDate('full', { kind: 'loading' }, plus), null);
});

test('置き場所：「今日」の節と入れ替える。無ければ頭（と閲覧のみの知らせ）のすぐ後ろ', () => {
  const kinds = (...list) => withTodayFlow(list.map((kind) => ({ kind }))).map((s) => s.kind);
  assert.deepEqual(kinds('head', 'today', 'money', 'rows'), ['head', 'todayFlow', 'money', 'rows']);
  assert.deepEqual(kinds('head', 'money', 'rows'), ['head', 'todayFlow', 'money', 'rows']);
  assert.deepEqual(kinds('head', 'readOnly', 'money'), ['head', 'readOnly', 'todayFlow', 'money']);
});
