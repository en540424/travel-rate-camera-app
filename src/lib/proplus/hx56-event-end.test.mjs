/**
 * H-X56 予定の「終わりの日」と終わりの時刻帯（`endsTz`）。設計：`design/hx56-event-end-date-design-2026-12.md`。
 * E1：保存の互換（移行が無いので、その代わり）・計算・表示・射影・編集の画面が終わりの日を捨てない事。E2：入力。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, seeded, Store, V2 } from './proplus-v2-fixtures.mjs';

const T = await import('./trip-events-core.ts');
const S = await import('./events-screen-core.ts');
const O = await import('./events-ops-core.ts');
const Old = await import('./proplus-old-event-04a071f.mjs');
const J = await import('./proplus-projection-core.ts');
const P = await import('./apple-projection-core.ts');
const L = await import('../../utils/locale-date-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const ctx = () => ({ ...clock(), t: tJa });
const STAMP = '2026-11-01T00:00:00.000Z';
/** 古い版の行（`endsTz` の欄が無い） */
const row = (o = {}) => ({
  id: 'e1', tripId: 1, kind: 'other', title: 'A', startsLocal: '2026-12-20T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false,
  placeId: null, memo: '', createdAt: STAMP, updatedAt: STAMP, deletedAt: null, ...o,
});
const stateWith = (...events) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, events });
const input = (o = {}) => ({ tripId: 1, title: 'A', startsLocal: '2026-12-20T10:00', tz: 'Asia/Tokyo', endsTz: null, ...o });
const check = (o, trip) => T.validateEventInput(input(o), tJa, trip);
const hours = (e) => { const r = T.eventRange(e); return (r.end.getTime() - r.start.getTime()) / 3_600_000; };

/** 今ある予定の形（終わりなし・同じ日・日をまたぐ・終日・終日の複数日・逆順・壊れた終わり・壊れた始まり） */
const OLD_ROWS = {
  終わりなし: row(),
  同じ日: row({ endsLocal: '2026-12-20T11:30' }),
  日をまたぐ: row({ startsLocal: '2026-12-31T23:00', endsLocal: '2027-01-01T01:00' }),
  終日: row({ allDay: true, startsLocal: '2026-12-20', endsLocal: null }),
  終日の同じ日: row({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-20' }),
  終日の複数日: row({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-22' }),
  逆順: row({ startsLocal: '2026-12-20T22:00', endsLocal: '2026-12-20T01:00' }),
  終日の逆順: row({ allDay: true, startsLocal: '2026-12-22', endsLocal: '2026-12-20' }),
  壊れた終わり: row({ endsLocal: 'x' }),
  壊れた始まり: row({ startsLocal: 'x' }),
  夏時間で無い時刻: row({ tz: 'America/New_York', startsLocal: '2026-03-08T02:30', endsLocal: '2026-03-08T03:10' }),
};

// ─── 保存の互換 ──────────────────────────────────────────────────────────────

test('互換1：欄の無い今のファイルは、読んで保存し直すとバイトで同じ。題だけの更新でも endsTz を書き足さない', () => {
  const state = stateWith(...Object.values(OLD_ROWS).map((e, i) => ({ ...e, id: `e${i}` })));
  const text = JSON.stringify(state);
  const parsed = V2.parseProPlusStateV2(JSON.parse(text));
  assert.equal(parsed.ok, true);
  assert.equal(JSON.stringify(parsed.state), text);
  assert.deepEqual(V2.assertSerializableV2(parsed.state), { ok: true });
  const r = Store.updateEvent(parsed.state, 'e1', input({ title: 'B', endsLocal: '2026-12-20T11:30' }), ctx());
  assert.equal(r.ok, true);
  assert.equal(Object.hasOwn(r.value, 'endsTz'), false);
  assert.deepEqual({ ...r.value, title: 'A', updatedAt: STAMP }, state.events[1]);
  const added = Store.addEvent(state, input(), ctx());
  assert.equal(Object.hasOwn(added.value, 'endsTz'), false, '追加も、要らない時は欄を書かない');
});

test('互換2：今ある予定の eventRange・重なり・表示・Google の URL・端末のカレンダーは今と同じ（違うのは終日の複数日の時刻の文だけ）', () => {
  for (const [name, e] of Object.entries(OLD_ROWS)) {
    // 夏時間で無い時刻に始まる行だけは変えた：今は終わりが始まりより前（負の長さ）になるので、終わりを始まりに揃える
    let range = Old.eventRange(e);
    let payload = Old.toCalendarPayload(e, 'P', tJa);
    if (name === '夏時間で無い時刻') {
      assert.ok(range.end < range.start);
      range = { start: range.start, end: range.start };
      payload = { ...payload, endDate: payload.startDate };
    }
    assert.deepEqual(T.eventRange(e), range, name);
    assert.equal(T.googleCalendarUrl(e, 'P'), Old.googleCalendarUrl(e, 'P'), name);
    assert.deepEqual(T.toCalendarPayload(e, 'P', tJa), payload, name);
    for (const lang of APP_LANGUAGES) {
      const t = createTranslator(DICTIONARIES, lang);
      const want = name === '終日の複数日' ? t('proplus.event.allDayUntil', { date: t('date.monthDayShort', { month: '12', day: '22' }) }) : Old.formatEventTime(e, t);
      assert.equal(T.formatEventTime(e, t), want, `${lang} ${name}`);
      assert.equal(L.formatEventTimeLocal(e, t, '24h', lang), want, `${lang} ${name}`);
    }
  }
  const all = Object.values(OLD_ROWS).map((e, i) => ({ ...e, id: `e${i}` }));
  assert.deepEqual(T.findOverlaps(all), Old.findOverlaps(all));
  assert.equal(T.formatEventTime(OLD_ROWS.終日の複数日, tJa), '終日（12/22まで）');
});

test('互換2：射影の終わりは今と同じ（違うのは、始まりより前の終わりを出さない事だけ）', () => {
  for (const [name, e] of Object.entries(OLD_ROWS)) {
    const oldEnd = e.endsLocal ? (Old.localToDate(e.endsLocal, e.tz, e.allDay)?.toISOString() ?? null) : null;
    // 夏時間で無い時刻に始まる行は、始まりが先の時刻（03:30）へ進むので、終わりは始まりに揃える
    const want = name === '逆順' || name === '終日の逆順' ? null : name === '夏時間で無い時刻' ? '2026-03-08T07:30:00.000Z' : oldEnd;
    for (const got of projectedEnds({ ...e, id: 'ev1' })) assert.equal(got, want, name);
  }
});

test('互換3：欄を知らない古い版（04a071f）の updateEvent で題を直しても、endsTz が残る', () => {
  const added = Store.addEvent(stateWith(), input({ startsLocal: '2026-12-20T23:55', endsLocal: '2026-12-21T05:00', endsTz: 'Asia/Bangkok' }), ctx());
  assert.equal(added.value.endsTz, 'Asia/Bangkok');
  const old = Old.updateEvent(added.state, added.value.id, { tripId: 1, title: 'B', startsLocal: '2026-12-20T23:55', endsLocal: '2026-12-21T05:00', tz: 'Asia/Tokyo' }, ctx());
  assert.equal(old.ok, true);
  assert.deepEqual([old.value.title, old.value.endsTz], ['B', 'Asia/Bangkok']);
});

test('互換4：endsTz のある状態は、保存の直前の検査と版 1 → 版 2 の移行を通る。版は 2 のまま・書き出しの行に ends_tz_iana', () => {
  const e = { ...row({ endsLocal: '2026-12-21T05:00' }), endsTz: 'Asia/Bangkok' };
  const state = stateWith(e);
  assert.deepEqual(V2.assertSerializableV2(state), { ok: true });
  const moved = V2.migrateV1toV2({ version: 1, places: [], links: [], events: [e] });
  assert.equal(moved.version, 2);
  assert.equal(moved.events[0].endsTz, 'Asia/Bangkok');
  assert.deepEqual(V2.assertSerializableV2(moved), { ok: true });
  assert.deepEqual(Store.exportForMigration({ places: [], links: [], events: [e, row({ id: 'e2' })] }).trip_events.map((x) => x.ends_tz_iana), ['Asia/Bangkok', null]);
});

// ─── 持ち方の決め ────────────────────────────────────────────────────────────

test('正規化：終日・終わりなし・tz と同じ時は endsTz を null。終日の終了日が開始日と同じなら endsLocal も null', () => {
  assert.equal(check({ endsLocal: '2026-12-20T11:00', endsTz: 'Asia/Tokyo' }).value.endsTz, null);
  assert.equal(check({ endsTz: 'Asia/Bangkok' }).value.endsTz, null);
  const allDay = check({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-22', endsTz: 'Asia/Bangkok' }).value;
  assert.deepEqual([allDay.endsLocal, allDay.endsTz], ['2026-12-22', null]);
  assert.equal(check({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-20' }).value.endsLocal, null);
  assert.equal(check({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-20', endsTz: 'Mars/Base' }).value.endsTz, null);
});

test('欄のある行の更新は、要らなくなった endsTz に null を書く（古い値を残さない）', () => {
  const e = { ...row({ endsLocal: '2026-12-21T05:00' }), endsTz: 'Asia/Bangkok' };
  const r = Store.updateEvent(stateWith(e), 'e1', input({ endsLocal: '2026-12-20T11:00' }), ctx());
  assert.equal(r.value.endsTz, null);
});

test('時刻帯が違う便：瞬間で前後を見る（前の日の日付に着く便・同じ日の早い時刻に着く便も正しい予定）。長さも瞬間', () => {
  const flights = [
    ['翌日着', '2026-12-20T23:55', 'Asia/Tokyo', '2026-12-21T05:00', 'Asia/Bangkok', 7 + 5 / 60],
    ['前の日に着く', '2026-12-21T00:05', 'Asia/Tokyo', '2026-12-20T12:30', 'Pacific/Honolulu', 7 + 25 / 60],
    ['同じ日の早い時刻', '2026-12-20T19:00', 'Pacific/Auckland', '2026-12-20T10:30', 'America/Los_Angeles', 12.5],
    ['夏時間の切り替えをまたぐ', '2026-03-07T22:00', 'America/New_York', '2026-03-08T06:00', 'America/Los_Angeles', 10],
  ];
  for (const [name, startsLocal, tz, endsLocal, endsTz, want] of flights) {
    const v = check({ startsLocal, tz, endsLocal, endsTz });
    assert.equal(v.ok, true, name);
    assert.equal(hours(v.value), want, name);
    assert.equal(T.hasUsableEnd(v.value), true, name);
    assert.equal(T.eventRange(v.value).end.toISOString(), T.localToDate(endsLocal, endsTz).toISOString(), name);
  }
  // 文字では後でも、瞬間では前（終わりの日付が開始と同じなので、終了日の案内の文）
  assert.deepEqual(check({ endsLocal: '2026-12-20T11:00', endsTz: 'Asia/Bangkok', startsLocal: '2026-12-20T14:00' }).errors, [tJa('proplus.event.error.endBeforeStartHint')]);
});

test('同じ時刻帯は翌日に送らない・補わない：理由の文（開始だけ空・終了の時刻が空・日付の誤り・時刻帯の誤り）は 1 つの原因に 1 つ', () => {
  const HINT = tJa('proplus.event.error.endBeforeStartHint');
  assert.deepEqual(check({ startsLocal: '2026-12-20T23:00', endsLocal: '2026-12-20T01:00' }).errors, [HINT]);
  assert.equal(check({ startsLocal: '2026-12-20T23:00', endsLocal: '2026-12-21T01:00' }).ok, true);
  assert.deepEqual(check({ startsLocal: '2026-12-20T23:00', endsLocal: '2026-12-20T01:00', endsTz: 'Asia/Tokyo' }).errors, ['終了は開始より後にしてください']);
  assert.deepEqual(check({ allDay: true, startsLocal: '2026-12-22', endsLocal: '2026-12-20' }).errors, ['終了は開始より後にしてください']);
  assert.deepEqual(check({ endsLocal: '2026-12-21T' }).errors, [tJa('proplus.event.error.endTimeRequiredSwitch')]);
  assert.deepEqual(check({ endsLocal: '2026-12-21T', endsTz: 'Asia/Bangkok' }).errors, [tJa('proplus.event.error.endTimeRequiredSwitch')]);
  assert.deepEqual(check({ endsLocal: '2026-13-01T12:00' }).errors, [tJa('proplus.event.error.endDateFormat')]);
  assert.deepEqual(check({ endsLocal: '2026-13-01T' }).errors, [tJa('proplus.event.error.endTimeRequiredSwitch'), tJa('proplus.event.error.endDateFormat')]);
  // 開始日の誤りを、入れていない終了日の誤りとして出さない
  assert.deepEqual(check({ startsLocal: '2026/12/20T10:00', endsLocal: '2026/12/20T11:00' }).errors, [tJa('proplus.event.error.startFormat'), tJa('proplus.event.error.endFormat')]);
  assert.deepEqual(check({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026/12/22' }).errors, [tJa('proplus.event.error.endDateFormat')]);
  assert.deepEqual(check({ startsLocal: '2026-12-20T', endsLocal: '2026-12-20T11:00' }).errors, [tJa('proplus.event.error.startTimeRequired')]);
  assert.deepEqual(check({ startsLocal: '2026-12-20T', endsLocal: null }).errors, [tJa('proplus.event.error.startFormat')]);
  assert.deepEqual(check({ endsLocal: '2026-12-20T11:00', endsTz: 'Mars/Base' }).errors, [tJa('proplus.event.error.endTzInvalid')]);
});

test('旅行の終了日より後に終わる予定は、今と同じ警告を 1 回だけ', () => {
  const trip = { startDate: '2026-12-18', endDate: '2026-12-21' };
  const AFTER = tJa('proplus.event.warning.afterTrip');
  assert.deepEqual(check({ endsLocal: '2026-12-22T10:00' }, trip).warnings, [AFTER]);
  assert.deepEqual(check({ startsLocal: '2026-12-22T10:00', endsLocal: '2026-12-23T10:00' }, trip).warnings, [AFTER]);
  assert.deepEqual(check({ endsLocal: '2026-12-21T23:00' }, trip).warnings, []);
  assert.deepEqual(check({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-22' }, trip).warnings, [AFTER]);
});

test('終日は行に残った endsTz を無視する（計算・射影・表示が、欄の無い行と同じ）', () => {
  const plain = row({ id: 'ev1', allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-22' });
  for (const endsTz of ['America/New_York', 'Mars/Base']) {
    const left = { ...plain, endsTz };
    assert.equal(T.endZone(left), 'Asia/Tokyo');
    assert.deepEqual(T.eventRange(left), T.eventRange(plain));
    assert.deepEqual(projectedEnds(left), projectedEnds(plain));
    assert.equal(T.formatEventTime(left, tJa), T.formatEventTime(plain, tJa));
    assert.equal(L.formatEventTimeLocal(left, tJa, '12h', 'ja'), L.formatEventTimeLocal(plain, tJa, '12h', 'ja'));
    assert.equal(T.googleCalendarUrl(left, null), T.googleCalendarUrl(plain, null));
  }
});

test('終わりの時刻帯が読めない予定は、終わりが分からない（始まりの時刻帯に落とさない）', () => {
  const e = { ...row({ id: 'ev1', endsLocal: '2026-12-20T11:00' }), endsTz: 'Mars/Base' };
  assert.equal(T.eventRange(e), null);
  assert.equal(T.hasUsableEnd(e), false);
  assert.equal(T.formatEventTime(e, tJa), '10:00');
  assert.equal(L.formatEventTimeLocal(e, tJa, '24h', 'ja'), '10:00');
  assert.equal(T.googleCalendarUrl(e, null), null);
  assert.equal(T.eventZoneNote(e, 'Asia/Tokyo', tJa), null);
});

test('使える終わり・その日に続くか：始まりの日より後だけ・00:00 に終わる予定はその日に続けない・年末・うるう日・逆順は使わない', () => {
  const stay = row({ kind: 'reservation', title: 'H', startsLocal: '2026-12-20T15:00', endsLocal: '2026-12-22T11:00' });
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'].map((d) => T.continuesInto(stay, d)), [false, false, true, true, false]);
  assert.equal(T.continuesInto(row({ startsLocal: '2026-12-20T22:00', endsLocal: '2026-12-21T00:00' }), '2026-12-21'), false);
  assert.equal(T.continuesInto(row({ startsLocal: '2026-12-31T23:00', endsLocal: '2027-01-01T01:00' }), '2027-01-01'), true);
  assert.equal(T.continuesInto(row({ allDay: true, startsLocal: '2028-02-28', endsLocal: '2028-02-29' }), '2028-02-29'), true);
  assert.equal(T.continuesInto(OLD_ROWS.終日の逆順, '2026-12-23'), false);
  assert.equal(T.hasUsableEnd(OLD_ROWS.逆順), false);
  assert.equal(T.hasUsableEnd(row()), false);
  const later = { ...stay, id: 'b', title: 'B', startsLocal: '2026-12-19T15:00' };
  const gone = { ...stay, id: 'd', deletedAt: STAMP };
  const other = { ...stay, id: 'o', tripId: 2 };
  assert.deepEqual(T.continuingOn([stay, later, gone, other], '2026-12-21', 1).map((e) => e.id), ['b', 'e1']);
});

test('長い滞在と重なりの注意：片方だけが長い滞在の組は出さない。移動と終日は長い滞在にしない', () => {
  const stay = row({ kind: 'reservation', startsLocal: '2026-12-20T15:00', endsLocal: '2026-12-22T11:00' });
  const meal = row({ startsLocal: '2026-12-21T19:00' });
  assert.equal(T.isLongStay(stay), true);
  assert.equal(T.isLongStay({ ...stay, kind: 'transport' }), false);
  assert.equal(T.isLongStay(row({ startsLocal: '2026-12-20T22:00', endsLocal: '2026-12-21T11:00' })), false, '13 時間');
  assert.equal(T.isLongStay(row({ startsLocal: '2026-12-20T20:00', endsLocal: '2026-12-21T12:00' })), true, '16 時間');
  assert.equal(T.isLongStay(row({ startsLocal: '2026-12-20T00:00', endsLocal: '2026-12-20T20:00' })), false, '日をまたがない');
  assert.equal(T.isNotableOverlap(stay, meal), false);
  assert.equal(T.isNotableOverlap(stay, { ...stay, id: 'x' }), true);
  assert.equal(T.isNotableOverlap(meal, meal), true);
});

// ─── 表示 ────────────────────────────────────────────────────────────────────

const FLIGHT = { ...row({ id: 'ev1', kind: 'transport', startsLocal: '2026-12-20T23:55', endsLocal: '2026-12-21T05:00' }), endsTz: 'Asia/Bangkok' };
const TO_HONOLULU = { ...row({ startsLocal: '2026-12-21T00:05', endsLocal: '2026-12-20T12:30' }), endsTz: 'Pacific/Honolulu' };

test('表示：終わりの時刻帯が違えば地名を付ける。2 つの関数は 24 時間で同じ文字（13言語）', () => {
  assert.equal(T.formatEventTime(FLIGHT, tJa), '23:55〜12/21 05:00（Bangkok）');
  assert.equal(T.formatEventTime(TO_HONOLULU, tJa), '00:05〜12/20 12:30（Honolulu）');
  assert.equal(T.zoneName('America/Argentina/Buenos_Aires'), 'Buenos Aires');
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const e of [FLIGHT, TO_HONOLULU, { ...FLIGHT, endsTz: 'America/Los_Angeles' }]) assert.equal(L.formatEventTimeLocal(e, t, '24h', lang), T.formatEventTime(e, t), lang);
  }
  assert.ok(L.formatEventTimeLocal(FLIGHT, tJa, '12h', 'ja').includes('（Bangkok）'));
});

test('表示：時刻帯の補足・続いている予定の「まで」', () => {
  assert.equal(T.eventZoneNote(FLIGHT, 'Asia/Tokyo', tJa), '現地時間（開始 Asia/Tokyo・終了 Asia/Bangkok）');
  assert.equal(T.eventZoneNote(row(), 'Asia/Tokyo', tJa), null);
  assert.equal(T.eventZoneNote(row(), 'UTC', tJa), '現地時間（Asia/Tokyo）');
  const stay = row({ startsLocal: '2026-12-20T15:00', endsLocal: '2026-12-22T11:00' });
  assert.equal(L.continuingUntil(stay, '2026-12-21', tJa, '24h', 'ja'), '12/22まで');
  assert.equal(L.continuingUntil(stay, '2026-12-22', tJa, '24h', 'ja'), '11:00まで');
  assert.equal(L.continuingUntil(FLIGHT, '2026-12-21', tJa, '24h', 'ja'), '05:00（Bangkok）まで');
  assert.equal(L.continuingUntil(OLD_ROWS.終日の複数日, '2026-12-22', tJa, '24h', 'ja'), '12/22まで');
});

test('Google の URL は終わりを始まりの時刻帯に直す。端末のカレンダーはメモに終了の現地時刻を足す', () => {
  assert.equal(T.endInStartZone(FLIGHT), '2026-12-21T07:00');
  assert.equal(T.endInStartZone(TO_HONOLULU), '2026-12-21T07:30');
  assert.equal(T.endInStartZone(OLD_ROWS.夏時間で無い時刻), '2026-03-08T03:10', '同じ時刻帯は値のまま');
  const url = new URL(T.googleCalendarUrl(FLIGHT, null));
  assert.equal(url.searchParams.get('dates'), '20261220T235500/20261221T070000');
  assert.equal(url.searchParams.get('ctz'), 'Asia/Tokyo');
  const payload = T.toCalendarPayload(FLIGHT, null, tJa);
  assert.equal(payload.endDate.toISOString(), '2026-12-20T22:00:00.000Z');
  assert.equal(payload.timeZone, 'Asia/Tokyo');
  assert.ok(payload.notes.split('\n').includes('終了は現地時間で 12/21 05:00（Asia/Bangkok）'));
});

test('端末の時刻帯（TZ）を変えても、瞬間と表示は同じ', () => {
  const before = process.env.TZ;
  const read = () => [T.eventRange(FLIGHT).end.toISOString(), T.formatEventTime(FLIGHT, tJa), T.endInStartZone(TO_HONOLULU), T.googleCalendarUrl(FLIGHT, null)];
  try {
    const results = ['Asia/Tokyo', 'America/New_York', 'Pacific/Auckland'].map((tz) => { process.env.TZ = tz; return read(); });
    assert.deepEqual(results[1], results[0]);
    assert.deepEqual(results[2], results[0]);
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});

// ─── 射影 ────────────────────────────────────────────────────────────────────

const PROJ = { access: 'full', loadStatus: { status: 'ok' }, now: new Date('2026-12-19T00:00:00.000Z'), tz: 'Asia/Tokyo', endedTripIds: new Set() };
const APPLE_TRIP = { id: 1, name: 'trip', startDate: '2026-12-18', endDate: '2026-12-31' };
function apple(e, seen, over = {}) {
  const args = {
    ...PROJ, ...over, state: stateWith(e), trip: APPLE_TRIP, lang: 'ja', variant: 'prod', labels: (k) => k,
    formatEventTime: (x) => { seen?.push(x); return T.formatEventTime(x, tJa); },
  };
  return { widget: P.buildAppleWidgetSnapshot(args), watch: P.buildWatchContext(args) };
}
/** 射影が出す終わりの瞬間（ウィジェットの元・Watch）。窓に入らない行は比べない */
function projectedEnds(e) {
  const base = J.buildWidgetSnapshot({ ...PROJ, state: stateWith(e), trip: { id: 1, name: 'trip' } });
  const { watch } = apple(e);
  return [...base.snapshot.events, ...watch.snapshot.events].map((x) => x.endsAt);
}

test('射影：終わりは終わりの時刻帯の瞬間。時刻の文へ tz と endsTz を渡す（出力の欄は増やさない）', () => {
  const ends = projectedEnds(FLIGHT);
  assert.deepEqual(ends, ['2026-12-20T22:00:00.000Z', '2026-12-20T22:00:00.000Z']);
  const seen = [];
  // ウィジェットは今日でない予定の時刻の文を渡さない（質問票 73-8 A）ので、出発の当日で確かめる
  const { widget, watch } = apple(FLIGHT, seen, { now: new Date('2026-12-20T00:00:00.000Z') });
  assert.equal(seen.length, 2);
  for (const x of seen) assert.deepEqual([x.tz, x.endsTz], ['Asia/Tokyo', 'Asia/Bangkok']);
  for (const snap of [widget, watch]) {
    assert.equal(snap.snapshot.events[0].timeText, '23:55〜12/21 05:00（Bangkok）');
    assert.equal(Object.hasOwn(snap.snapshot.events[0], 'endsTz'), false);
  }
});

// ─── 編集の画面が終わりの日を捨てない ────────────────────────────────────────

const openOf = (event) => S.openEventDraft({ event, dateParam: undefined, formTrip: null, lastTz: undefined, deviceTz: 'UTC', today: '2026-12-04' });
const saveTitle = (event) => O.buildSaveEventOp({ eventId: event.id, tripId: 1, draft: { ...openOf(event), title: 'new' }, tripRange: undefined })(stateWith(event), ctx());

test('編集で題だけを直して保存しても、時刻に関わる欄は全部そのまま', () => {
  const rows = {
    複数日: row({ startsLocal: '2026-12-20T15:00', endsLocal: '2026-12-22T11:00' }),
    翌日の早い時刻: row({ startsLocal: '2026-12-20T23:00', endsLocal: '2026-12-21T01:00' }),
    終日の複数日: OLD_ROWS.終日の複数日,
    便: FLIGHT,
    前の日に着く便: TO_HONOLULU,
    同じ日: OLD_ROWS.同じ日,
    終わりなし: row(),
  };
  for (const [name, e] of Object.entries(rows)) {
    const r = saveTitle(e);
    assert.equal(r.ok, true, `${name}: ${r.errors}`);
    assert.deepEqual({ ...r.value, title: e.title, updatedAt: e.updatedAt }, e, name);
  }
  assert.deepEqual([openOf(rows.複数日).endDate, openOf(rows.同じ日).endDate, openOf(FLIGHT).endsTz], ['2026-12-22', '', 'Asia/Bangkok']);
});

test('編集の例外と理由：終日の終了日＝開始日は null になる。逆順の行は値が見えて、保存すると理由が出る', () => {
  assert.equal(saveTitle(OLD_ROWS.終日の同じ日).value.endsLocal, null);
  const reversed = saveTitle(OLD_ROWS.逆順);
  assert.equal(openOf(OLD_ROWS.逆順).endTime, '01:00');
  assert.deepEqual(reversed.errors, [tJa('proplus.event.error.endBeforeStartHint')]);
});

test('辞書：H-X56 の文は 13 言語にあり、日本語は設計の文', () => {
  const src = fs.readFileSync(new URL('../../i18n/dict/ja.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("'proplus.event.endDate.label'"));
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const count of [1, 3]) assert.ok(t('proplus.event.length.days', { count }).includes(String(count)), lang);
    assert.ok(t('proplus.event.length.time', { hours: 7, minutes: 5 }).includes('7'), lang);
  }
  assert.equal(tJa('proplus.event.length.days', { count: 3 }), '3日間');
  assert.equal(seeded().s.events[0].endsTz, undefined);
});

// ─── E2 入力 ─────────────────────────────────────────────────────────────────

const I = await import('./import-core.ts');
const Screen = await import('./import-screen-core.ts');
const R = await import('./reminders-screen-core.ts');

const draft = (o = {}) => ({
  title: 'A', kind: 'other', allDay: false, date: '2026-12-20', time: '23:55', endTime: '05:00', endDate: '2026-12-21', tz: 'Asia/Tokyo', endsTz: 'Asia/Bangkok', placeId: null, memo: '', ...o,
});

test('下書き → 保存の入力：終了日・終了のタイムゾーンが入り、終わりの時刻が空なら補わずに理由を出す', () => {
  assert.deepEqual(S.eventFormInput(draft(), 1).endsLocal, '2026-12-21T05:00');
  assert.equal(S.eventFormInput(draft({ endDate: ' ', endsTz: ' ' }), 1).endsLocal, '2026-12-20T05:00');
  assert.equal(S.eventFormInput(draft({ endDate: '', endsTz: '', endTime: ' ' }), 1).endsLocal, null);
  for (const o of [{ endTime: '', endDate: '' }, { endTime: '', endsTz: '' }, { endTime: '  ' }]) {
    const got = T.validateEventInput(S.eventFormInput(draft(o), 1), tJa);
    assert.deepEqual(got.errors, [tJa('proplus.event.error.endTimeRequiredSwitch')], JSON.stringify(o));
  }
});

test('終日にしても終了の時刻とタイムゾーンは下書きに残り、保存では使わない。終了日は使う', () => {
  const d = S.applyEventDraftPatch(draft(), { allDay: true }, true);
  assert.deepEqual([d.endTime, d.endsTz], ['05:00', 'Asia/Bangkok']);
  const got = S.eventFormInput(d, 1);
  assert.deepEqual([got.startsLocal, got.endsLocal, got.endsTz], ['2026-12-20', '2026-12-21', null]);
});

test('終了のタイムゾーンの欄は、時刻ありで終了の時刻かタイムゾーンに値がある時だけ', () => {
  assert.equal(S.showEndZone(draft({ endsTz: '' })), true);
  assert.equal(S.showEndZone(draft({ endTime: '' })), true);
  assert.equal(S.showEndZone(draft({ endTime: ' ', endsTz: ' ' })), false);
  assert.equal(S.showEndZone(draft({ allDay: true })), false);
});

test('長さの行：終了日か終了のタイムゾーンがあり、終わりが使える時だけ。夏時間で無い時刻で負の長さを出さない', () => {
  assert.equal(S.eventLengthLine(draft(), tJa), '長さ 7時間5分');
  assert.equal(S.eventLengthLine(draft({ endsTz: '' , endTime: '23:55' }), tJa), '長さ 24時間0分');
  assert.equal(S.eventLengthLine(draft({ endDate: '', endsTz: '' }), tJa), null, '同じ日だけなら出さない');
  assert.equal(S.eventLengthLine(draft({ endTime: '' }), tJa), null);
  assert.equal(S.eventLengthLine(draft({ endDate: '2026-12-19', endsTz: '' }), tJa), null, '前になる終わり');
  assert.equal(S.eventLengthLine(draft({ tz: 'Mars/Base' }), tJa), null);
  assert.equal(S.eventLengthLine(draft({ date: '2026-03-08', time: '02:30', endDate: '2026-03-08', endTime: '03:10', tz: 'America/New_York', endsTz: '' }), tJa), null);
  assert.equal(S.eventLengthLine(draft({ allDay: true, endDate: '2026-12-22' }), tJa), '3日間');
  assert.equal(S.eventLengthLine(draft({ allDay: true, endDate: '2026-12-20' }), tJa), '1日間');
  assert.equal(S.eventLengthLine(draft({ allDay: true, endDate: '' }), tJa), null, '終日は終了のタイムゾーンだけでは出さない');
});

test('初期値は始まりの tz のまま：往路 → 復路 → 現地の予定の順で Asia/Bangkok。到着地はチップの候補に足すだけ', () => {
  const out = { ...row({ id: 'out', startsLocal: '2026-12-20T23:55', endsLocal: '2026-12-21T05:00' }), endsTz: 'Asia/Bangkok' };
  const back = { ...row({ id: 'back', tz: 'Asia/Bangkok', startsLocal: '2026-12-25T23:00', endsLocal: '2026-12-26T07:00' }), endsTz: 'Asia/Tokyo' };
  const events = [out, back];
  assert.equal(S.eventLastTz(events, 1), 'Asia/Bangkok');
  assert.equal(R.lastEventTz(events, 1), 'Asia/Bangkok');
  assert.equal(openOf(null).tz, 'UTC');
  assert.equal(S.openEventDraft({ event: null, dateParam: undefined, formTrip: null, lastTz: S.eventLastTz(events, 1), deviceTz: 'UTC', today: '2026-12-04' }).tz, 'Asia/Bangkok');
  // 往路だけ：初期値は出発地のまま・チップに到着地が出る
  assert.equal(S.eventLastTz([out], 1), 'Asia/Tokyo');
  assert.equal(R.lastEventTz([out], 1), 'Asia/Tokyo');
  assert.deepEqual(S.eventPreviousZones([out], 1, 'UTC'), ['Asia/Tokyo', 'Asia/Bangkok']);
  assert.deepEqual(R.reminderPreviousZones([out], 1, 'UTC'), ['Asia/Tokyo', 'Asia/Bangkok']);
  assert.deepEqual(S.eventPreviousZones([out], 1, 'Asia/Tokyo'), ['Asia/Bangkok'], '端末と重なる候補は足さない');
  assert.deepEqual(S.eventPreviousZones([{ ...out, endsTz: 'Asia/Tokyo' }], 1, 'UTC'), ['Asia/Tokyo'], '重なる候補は 1 つ');
  assert.deepEqual(S.eventPreviousZones([{ ...out, allDay: true }], 1, 'UTC'), ['Asia/Tokyo']);
  assert.deepEqual(S.eventPreviousZones([{ ...out, endsTz: 'Mars/Base' }], 1, 'UTC'), ['Asia/Tokyo']);
  assert.deepEqual(S.eventPreviousZones([out], 2, 'UTC'), []);
  assert.deepEqual(R.reminderPreviousZones([{ ...out, deletedAt: STAMP }], 1, 'UTC'), []);
});

const LINK = { app: 'google', url: 'https://www.google.com/maps/place/Cafe' };
const linkForm = (o = {}) => ({ ...I.openLinkForm({ link: LINK, entry: 'schedule', eventBase: openOf(null), tripId: 1, places: [] }), name: 'Cafe', date: '2026-12-20', tz: 'Asia/Tokyo', ...o });
const submit = (form) => Screen.importSubmit({ form, tripId: 1, places: [], events: [], tripRange: undefined, t: tJa });

test('貼り付けの画面（終日のスイッチが無い）の案内は、開始の時刻を空にすれば終日になる方の文', () => {
  assert.deepEqual(submit(linkForm({ time: '10:00', endTime: '', endDate: '2026-12-21' })).errors, [tJa('proplus.event.error.endTimeRequired')]);
});

test('貼り付けて追加：終了日と到着側の時刻帯を入れて保存できる', () => {
  const form = linkForm({ time: '23:55', endTime: '05:00', endDate: '2026-12-21', endsTz: 'Asia/Bangkok' });
  const got = submit(form);
  assert.deepEqual(got.errors, []);
  const saved = I.buildImportOp({ tripId: 1, drafts: got.drafts, tripRange: undefined })(stateWith(), ctx());
  assert.equal(saved.ok, true);
  assert.deepEqual([saved.state.events[0].endsLocal, saved.state.events[0].endsTz], ['2026-12-21T05:00', 'Asia/Bangkok']);
});

test('貼り付けて追加：両方の時刻が空なら終日で終了日を残す。開始だけを消すと時刻ありのまま理由が出て保存しない', () => {
  const allDay = linkForm({ endDate: '2026-12-22' });
  const [first] = submit(allDay).drafts;
  assert.deepEqual([first.event.allDay, first.event.endDate], [true, '2026-12-22']);
  assert.equal(I.linkFormTimes(allDay).allDay, true);
  const half = linkForm({ endTime: '13:00' });
  assert.equal(I.linkFormTimes(half).allDay, false);
  assert.equal(submit(half).drafts[0].event.endTime, '13:00');
  assert.deepEqual(submit(half).errors, [tJa('proplus.event.error.startTimeRequired')]);
  const saved = I.buildImportOp({ tripId: 1, drafts: submit(half).drafts, tripRange: undefined })(stateWith(), ctx());
  assert.equal(saved.ok, false);
});

test('画面の結線：追加・編集と貼り付けに終了日・終了のタイムゾーン・長さの行、リマインダーのチップは候補の関数から', () => {
  const read = (name) => fs.readFileSync(new URL(`../../app/proplus/${name}`, import.meta.url), 'utf8');
  for (const [file, value] of [['event-edit.tsx', 'draft'], ['import.tsx', 'form']]) {
    const src = read(file);
    assert.ok(src.includes(`value={${value}.endDate}`), `${file}: 終了日`);
    assert.ok(src.includes(`value={${value}.endsTz}`), `${file}: 終了のタイムゾーン`);
    assert.ok(src.includes("t('proplus.event.endTz.same')"), `${file}: 開始と同じ`);
    assert.ok(src.includes('{length !== null && <ThemedText style={pp.muted}>{length}</ThemedText>}'), `${file}: 長さの行`);
    assert.equal(src.split('previousZones.map(').length - 1, 2, `${file}: 開始と終了の両方のチップ`);
    assert.ok(/showEndZone\((draft|times)\)/.test(src), `${file}: 欄の出し分け`);
  }
  assert.ok(read('import.tsx').includes('{!linkFormAllDay(form) && ('), '終了の時刻に値がある間は欄を残す');
  assert.ok(read('reminders-edit.tsx').includes('reminderPreviousZones(data.events, tripId, defaults.deviceTz)'));
});

test('終日に残った endsTz：端末のカレンダーのメモに終了の現地時刻を足さない・時刻帯の補足も 2 つの地名にしない', () => {
  const left = { ...row({ allDay: true, startsLocal: '2026-12-20', endsLocal: '2026-12-22' }), endsTz: 'Asia/Bangkok' };
  const { endsTz, ...plain } = left;
  assert.deepEqual(T.toCalendarPayload(left, 'P', tJa), T.toCalendarPayload(plain, 'P', tJa));
  for (const device of ['Asia/Tokyo', 'UTC']) assert.equal(T.eventZoneNote(left, device, tJa), T.eventZoneNote(plain, device, tJa));
  assert.equal(T.eventZoneNote(left, 'Asia/Tokyo', tJa), null);
});

test('大文字小文字だけが違う終わりの時刻帯は同じ扱い（null）。別名は揃えない', () => {
  const v = check({ endsLocal: '2026-12-20T12:00', endsTz: 'asia/tokyo' });
  assert.deepEqual([v.ok, v.value.endsTz], [true, null]);
  const alias = check({ tz: 'Asia/Kolkata', endsLocal: '2026-12-20T12:00', endsTz: 'Asia/Calcutta' });
  assert.equal(alias.value.endsTz, 'Asia/Calcutta');
});

test('時刻帯が違い、終わりの日付が開始と同じで前になる時は終了日の案内。日付が違う時は「開始より後に」', () => {
  const same = check({ startsLocal: '2026-12-20T23:55', endsLocal: '2026-12-20T05:00', endsTz: 'Asia/Bangkok' });
  assert.deepEqual(same.errors, [tJa('proplus.event.error.endBeforeStartHint')]);
  const other = check({ startsLocal: '2026-12-20T23:55', endsLocal: '2026-12-19T05:00', endsTz: 'Asia/Bangkok' });
  assert.deepEqual(other.errors, [tJa('proplus.event.error.endBeforeStart')]);
});

test('境目：時刻帯が違う長さ 0 は受ける・「前の予定」は削除済みを除く・読めない時刻帯の地名は出さない', () => {
  const zero = { startsLocal: '2026-12-20T10:00', endsLocal: '2026-12-20T08:00', endsTz: 'Asia/Bangkok' };
  assert.equal(check(zero).ok, true);
  assert.equal(T.hasUsableEnd(row(zero)), true);
  assert.equal(hours(row(zero)), 0);
  const live = row({ id: 'a', tz: 'Europe/Paris' });
  const dead = row({ id: 'b', tz: 'Europe/Rome', deletedAt: STAMP });
  assert.deepEqual(S.eventPreviousZones([live, dead], 1, 'Asia/Tokyo'), ['Europe/Paris']);
  const broken = { ...row({ startsLocal: '2026-12-20T15:00', endsLocal: '2026-12-22T11:00' }), endsTz: 'Bad/Zone' };
  assert.equal(L.continuingUntil(broken, '2026-12-22', tJa, '24h', 'ja'), '11:00まで');
});

test('日ごとのまとめは複数日に広げない（「すべて」と重なりの計算で同じ予定を 2 回数えない）', () => {
  const stay = row({ kind: 'reservation', startsLocal: '2026-12-20T15:00', endsLocal: '2026-12-22T11:00' });
  const list = T.groupEventsByDay([stay]).flatMap((d) => d.events);
  assert.deepEqual(list.map((e) => e.id), ['e1']);
  assert.deepEqual(T.findOverlaps(list), []);
});

test('時刻帯の整形器は時刻帯ごとに 1 回だけ作る（相談の振り分けは同じ予定を何度も直す。作り直しが重い）', async () => {
  const E = await import('./trip-events-core.ts');
  const real = Intl.DateTimeFormat;
  let made = 0;
  Intl.DateTimeFormat = function counted(...args) { made += 1; return new real(...args); };
  try {
    const got = [];
    for (let i = 0; i < 50; i += 1) got.push(E.localToDate('2027-01-05T10:00', 'Asia/Kathmandu').toISOString(), E.isValidTimeZone('Asia/Kathmandu'));
    assert.equal(made, 1);
    assert.deepEqual([...new Set(got)], ['2027-01-05T04:15:00.000Z', true]);
    // 読めない時刻帯は覚えない（今までどおり false）
    assert.deepEqual([E.isValidTimeZone('Bad/Zone'), E.isValidTimeZone('Bad/Zone'), E.isValidTimeZone('')], [false, false, false]);
  } finally {
    Intl.DateTimeFormat = real;
  }
});

test('0 時台の予定は、その日のまま（整形器の 24 時間の書き方は h23）', async () => {
  const E = await import('./trip-events-core.ts');
  assert.equal(E.localToDate('2027-01-05T00:00', 'Asia/Tokyo').toISOString(), '2027-01-04T15:00:00.000Z');
  assert.equal(E.localToDate('2027-01-05T00:30', 'Europe/Paris').toISOString(), '2027-01-04T23:30:00.000Z');
  // 前後 1 日の時差を調べる時刻が、現地の 0 時台になる形（ここで 24 時と書くと 1 日ずれる）
  assert.equal(E.localToDate('2027-01-05T15:00', 'Asia/Tokyo').toISOString(), '2027-01-05T06:00:00.000Z');
  assert.equal(E.localToDate('2027-01-05T23:30', 'Europe/Paris').toISOString(), '2027-01-05T22:30:00.000Z');
});
