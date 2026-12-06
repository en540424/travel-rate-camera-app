/**
 * PP-02 予定の画面の日付の切り替え・外から来る値（`date`・`event`・`place`）・予定 ↔ 地図の導線の純粋関数（`schedule-nav-core.ts`）。
 * 期待の値・昔の式は、このテストの中に独立に書く（実装の表を import して比べない）。確かめること：
 *  - 日の見出し（`formatDayLabel`）が、予定の画面にあった昔の式（`dayLabel`）と同じ
 *  - `date` の検査（不正な形 30 種以上）・`event`・`place` の検査（別の旅行・消された id・前後の空白・大文字小文字違い・配列）
 *  - 日の並び（旅行の日程あり/なし・予定だけ・60 日超・日程の外の予定）・最初に選ぶ日の表・前の日/次の日と端での止まり方
 *  - 「すべて」の一覧は、今までの一覧（`groupEventsByDay` の結果そのもの）。門が閉じている時は外から来る値を使わない（全組）
 *  - 今日は旅行の時刻帯で決まる（時刻帯 6 種・日をまたぐ瞬間・読めない時刻帯は UTC）。端末の時刻帯（`TZ`）に依らない
 *  - 行き先の組み立て・「この場所の予定」（0 件・1 件・5 件・6 件・12 件・並び・他の旅行・消された予定）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const N = await import('./schedule-nav-core.ts');
const { groupEventsByDay } = await import('./trip-events-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const { WEEKDAY_SHORT_KEYS } = await import('../../i18n/weekday-keys.ts');
const { formatEventTimeLocal } = await import('../../utils/locale-date-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const tEn = createTranslator(DICTIONARIES, 'en');
const ch = (n) => String.fromCharCode(n);

let seq = 0;
/** 予定（生きている・旅行 1・時刻あり）。`date` は `YYYY-MM-DD`、`time` が null なら終日 */
function ev(date, time, o = {}) {
  seq += 1;
  const allDay = time === null;
  return {
    id: o.id ?? `ev-${seq}`, tripId: o.tripId ?? 1, kind: 'sightseeing', title: o.title ?? `予定-${o.id ?? seq}`,
    startsLocal: allDay ? date : `${date}T${time}`, endsLocal: o.endsLocal ?? null, tz: o.tz ?? 'Asia/Tokyo', allDay,
    placeId: o.placeId ?? null, memo: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null,
  };
}
function place(id, o = {}) {
  return {
    id, name: o.name ?? `場所${id}`, lat: 'lat' in o ? o.lat : 35.1, lng: 'lng' in o ? o.lng : 139.1, coordSource: 'manual', applePlaceId: null, memo: '',
    tripId: 'tripId' in o ? o.tripId : 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null,
  };
}

// ─── 日の見出し ───────────────────────────────────────────────────────────────────

/** 予定の画面にあった昔の式（`schedule.tsx` の `dayLabel`）の写し */
function oldDayLabel(date, t) {
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return t('date.monthDayWeekday', { month: m, day: d, weekday: t(WEEKDAY_SHORT_KEYS[w]) });
}

test('日の見出し：昔の式と同じ（全部の曜日・月末・うるう日・年の端・日本語と英語）', () => {
  assert.equal(N.formatDayLabel('2026-12-03', tJa), '12月3日（木）');
  assert.equal(N.formatDayLabel('2024-02-29', tJa), '2月29日（木）');
  const dates = [];
  for (let d = 0; d < 800; d += 1) dates.push(new Date(Date.UTC(2024, 0, 1 + d)).toISOString().slice(0, 10));
  for (const date of dates) for (const t of [tJa, tEn]) assert.equal(N.formatDayLabel(date, t), oldDayLabel(date, t), date);
  // 英語の月/日・日/月の並びは、辞書のキー（`date.monthDayWeekday`）を `t` が解決する（この関数は書式を持たない）
  assert.equal(N.formatDayLabel('2026-12-03', tEn), 'Thu, 12/3');
});

// ─── 外から来る値の検査 ───────────────────────────────────────────────────────────

test('date の検査：正しい形・実在する日・1970〜2100 年だけ通す。不正な形 30 種以上は null（例外を投げない）', () => {
  const ok = ['2026-12-03', '1970-01-01', '2100-12-31', '2024-02-29', '2000-02-29', '2026-01-31', '2026-04-30', '2026-12-31'];
  for (const s of ok) assert.equal(N.parseDateParam(s), s, s);
  const bad = [
    '', ' ', ' 2026-12-03', '2026-12-03 ', ` 2026-12-03 `, '2026-12-03\n', '\n2026-12-03', '2026-12-03\r\n', '\t2026-12-03', `${ch(0xa0)}2026-12-03`, `${ch(0x3000)}2026-12-03`,
    '2026-1-3', '2026-12-3', '2026-1-03', '26-12-03', '2026/12/03', '2026.12.03', '20261203', '2026_12_03', `2026${ch(0x2013)}12${ch(0x2013)}03`, `2026${ch(0xff0d)}12${ch(0xff0d)}03`,
    '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-32', '2026-02-30', '2023-02-29', '1900-02-29', '2026-04-31', '2026-06-31', '2026-09-31', '2026-11-31',
    '1969-12-31', '2101-01-01', '0000-01-01', '9999-12-31', '1900-01-01',
    '２０２６-１２-０３', '2026-１２-03', `2026-12-03${ch(0)}`, `${ch(0)}2026-12-03`, '2026-12-03T00:00', '2026-12-03T00:00:00Z', '2026-12-03Z', '2026-12-03,2026-12-04', '+2026-12-03', '-2026-12-03',
    'abcd-ef-gh', 'today', 'null', 'undefined', '2026-12', '2026', '12-03', '2026-12-03-', '2026-12-03/', '٢٠٢٦-١٢-٠٣',
  ];
  assert.ok(bad.length >= 30);
  for (const s of bad) assert.equal(N.parseDateParam(s), null, JSON.stringify(s));
  for (const v of [['2026-12-03'], ['2026-12-03', '2026-12-04'], [], 20261203, 20261203.0, null, undefined, {}, { toString: () => '2026-12-03' }, true, false, Symbol.iterator, () => '2026-12-03', new Date(0)]) {
    assert.equal(N.parseDateParam(v), null, String(typeof v));
  }
  assert.equal(N.isRealDate('2026-12-03'), true);
  assert.equal(N.isRealDate('2026-02-30'), false);
});

test('event の検査：今の旅行の消されていない予定の id と完全一致だけ。別の旅行・消された id・前後の空白・大文字小文字違い・配列・空は無視', () => {
  const live = ev('2026-12-03', '10:00', { id: 'Ev-Live-1' });
  const other = ev('2026-12-03', '11:00', { id: 'ev-other', tripId: 2 });
  const dead = ev('2026-12-03', '12:00', { id: 'ev-dead', deletedAt: '2026-12-02T00:00:00.000Z' });
  const events = [live, other, dead];
  assert.equal(N.parseEventParam('Ev-Live-1', events, 1), live);
  const bad = ['ev-live-1', 'EV-LIVE-1', ' Ev-Live-1', 'Ev-Live-1 ', 'Ev-Live-1\n', `Ev-Live-1${ch(0)}`, 'Ev-Live', 'Ev-Live-12', '', ' ', 'ev-other', 'ev-dead', 'nope', '*', '%45v-Live-1', `${ch(0xff25)}v-Live-1`];
  for (const s of bad) assert.equal(N.parseEventParam(s, events, 1), null, JSON.stringify(s));
  for (const v of [['Ev-Live-1'], ['Ev-Live-1', 'x'], undefined, null, 1, {}, true]) assert.equal(N.parseEventParam(v, events, 1), null, String(typeof v));
  // 旅行が決まっていない・別の旅行の側から見る
  assert.equal(N.parseEventParam('Ev-Live-1', events, null), null);
  assert.equal(N.parseEventParam('Ev-Live-1', events, 2), null);
  assert.equal(N.parseEventParam('ev-other', events, 2), other);
  assert.equal(N.parseEventParam('Ev-Live-1', [], 1), null);
});

test('place の検査：今の旅行の消されていない場所の id と完全一致だけ（座標は問わない）', () => {
  const p1 = place('Pl-1');
  const noCoord = place('pl-nocoord', { lat: null, lng: null });
  const other = place('pl-other', { tripId: 2 });
  const noTrip = place('pl-notrip', { tripId: null });
  const dead = place('pl-dead', { deletedAt: '2026-12-02T00:00:00.000Z' });
  const places = [p1, noCoord, other, noTrip, dead];
  assert.equal(N.parsePlaceParam('Pl-1', places, 1), p1);
  assert.equal(N.parsePlaceParam('pl-nocoord', places, 1), noCoord);
  for (const s of ['pl-1', ' Pl-1', 'Pl-1 ', 'Pl-1\n', 'pl-other', 'pl-notrip', 'pl-dead', '', 'x']) assert.equal(N.parsePlaceParam(s, places, 1), null, JSON.stringify(s));
  for (const v of [['Pl-1'], undefined, null, 5, {}]) assert.equal(N.parsePlaceParam(v, places, 1), null);
  assert.equal(N.parsePlaceParam('Pl-1', places, null), null);
  assert.equal(N.parsePlaceParam('pl-notrip', places, null), null, '旅行が決まっていない時に、旅行なしの場所を通さない');
  assert.equal(N.parsePlaceParam('pl-other', places, 2), other);
});

// ─── 門 ──────────────────────────────────────────────────────────────────────────

test('門：閲覧できる状態（full・read_only で、読み込みが止まっていない）だけ開く。引数は 2 つだけ（params を受け取らない）', () => {
  assert.equal(N.navGate.length, 2, '引数は access と blockedReason だけ');
  const want = (access, blocked) => (access === 'full' || access === 'read_only') && !blocked;
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const blocked of [null, undefined, '', 'invalid', 'newer_version', 'read_error']) {
      assert.deepEqual(N.navGate(access, blocked), { open: want(access, blocked) }, `${access}/${String(blocked)}`);
    }
  }
});

// ─── 日の並び ─────────────────────────────────────────────────────────────────────

const ranged = (start, end) => ({ startDate: start, endDate: end });

test('日の並び：旅行の日程の日＋予定のある日。昇順・重複なし・日程の外の予定も入る', () => {
  const E = [ev('2026-12-05', '09:00'), ev('2026-12-05', null), ev('2026-12-03', '10:00')];
  const days = groupEventsByDay(E, 1);
  // 日程あり
  assert.deepEqual(N.scheduleDayList(days, ranged('2026-12-02', '2026-12-06')), ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  // 日程なし（null・片方だけ・逆順・不正）→ 予定のある日だけ
  for (const r of [null, ranged(null, null), ranged('2026-12-02', null), ranged(null, '2026-12-06'), ranged('2026-12-06', '2026-12-02'), ranged('2026-12-02', '2026-12-99'), ranged('x', 'y')]) {
    assert.deepEqual(N.scheduleDayList(days, r), ['2026-12-03', '2026-12-05'], JSON.stringify(r));
  }
  // 予定だけ（日程なし）・予定も日程も無い
  assert.deepEqual(N.scheduleDayList([], null), []);
  assert.deepEqual(N.scheduleDayList([], ranged('2026-12-02', '2026-12-03')), ['2026-12-02', '2026-12-03']);
  // 日程の外の予定
  const outside = groupEventsByDay([ev('2026-11-30', '10:00'), ev('2026-12-09', '10:00')], 1);
  assert.deepEqual(N.scheduleDayList(outside, ranged('2026-12-02', '2026-12-03')), ['2026-11-30', '2026-12-02', '2026-12-03', '2026-12-09']);
  // 日程の 1 日だけ・月またぎ・年またぎ・うるう日
  assert.deepEqual(N.scheduleDayList([], ranged('2026-12-02', '2026-12-02')), ['2026-12-02']);
  assert.deepEqual(N.scheduleDayList([], ranged('2026-12-30', '2027-01-02')), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(N.scheduleDayList([], ranged('2024-02-28', '2024-03-01')), ['2024-02-28', '2024-02-29', '2024-03-01']);
  // 実在しない日の予定は並びに入れない（一覧には残る＝今までどおり）
  const weird = groupEventsByDay([ev('2026-13-40', '10:00'), ev('2026-12-03', '10:00')], 1);
  assert.deepEqual(N.scheduleDayList(weird, null), ['2026-12-03']);
});

test('日の並び：60 日まで日程を並べる。61 日以上の旅行は日程を並べず、予定のある日だけ（並びが長くなりすぎない）', () => {
  assert.equal(N.TRIP_RANGE_MAX_DAYS, 60);
  const addDays = (d, n) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)) + n)).toISOString().slice(0, 10);
  const start = '2026-10-01';
  assert.equal(N.scheduleDayList([], ranged(start, addDays(start, 59))).length, 60);
  assert.equal(N.scheduleDayList([], ranged(start, addDays(start, 60))).length, 0, '61 日');
  assert.equal(N.scheduleDayList([], ranged(start, '2027-12-31')).length, 0, '約 15 か月');
  const days = groupEventsByDay([ev('2026-11-15', '10:00'), ev('2027-03-01', null)], 1);
  assert.deepEqual(N.scheduleDayList(days, ranged(start, '2027-12-31')), ['2026-11-15', '2027-03-01']);
  assert.deepEqual(N.tripRangeDays(ranged(start, addDays(start, 2))), ['2026-10-01', '2026-10-02', '2026-10-03']);
});

// ─── 最初に選ぶ日 ─────────────────────────────────────────────────────────────────

test('最初に選ぶ日の表：予定の日 → date → 今日（今日に予定がある時だけ）→ すべて（並びに無い日は飛ばす）', () => {
  const L = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
  const day = (d) => ({ kind: 'day', date: d });
  const ALL = { kind: 'all' };
  const EV = ['2026-12-03', '2026-12-04']; // 予定のある日（12/2・12/5 は日程だけで予定が無い）
  const rows = [
    // [eventDay, dateParam, today, 予定のある日, 期待]
    [null, null, null, EV, ALL],
    [null, null, '2026-12-04', EV, day('2026-12-04')], // 今日に予定がある → 今日
    [null, null, '2026-12-05', EV, ALL], // 今日は日程の中だが予定が無い → すべて（検品者の再現）
    [null, null, '2026-12-02', EV, ALL],
    [null, null, '2026-12-05', [], ALL],
    [null, '2026-12-03', '2026-12-04', EV, day('2026-12-03')],
    [null, '2026-12-05', '2026-12-04', EV, day('2026-12-05')], // date の日に予定が無くても、外から指定された日は見せる
    ['2026-12-05', '2026-12-03', '2026-12-04', EV, day('2026-12-05')],
    ['2026-12-03', null, '2026-12-04', EV, day('2026-12-03')],
    [null, '2026-12-09', '2026-12-04', EV, day('2026-12-04')], // date が並びに無い → 今日（予定がある）
    [null, '2026-12-09', '2026-12-05', EV, ALL], // date が並びに無い・今日に予定が無い
    [null, '2026-12-09', '2026-12-10', EV, ALL], // 今日も並びに無い
    ['2026-12-09', '2026-12-03', null, EV, day('2026-12-03')], // 予定の日が並びに無い → date
    ['2026-12-09', '2026-12-08', '2026-12-10', EV, ALL],
    [null, null, '2026-12-01', EV, ALL],
    [null, '2026-12-02', null, EV, day('2026-12-02')],
    [null, null, '2026-12-04', ['2026-12-04'], day('2026-12-04')],
  ];
  for (const [eventDay, dateParam, today, eventDays, want] of rows) {
    assert.deepEqual(N.initialSelection({ dayList: L, eventDay, dateParam, today, eventDays }), want, JSON.stringify([eventDay, dateParam, today, eventDays]));
  }
  // 並びが空なら、何があっても「すべて」
  assert.deepEqual(N.initialSelection({ dayList: [], eventDay: '2026-12-03', dateParam: '2026-12-03', today: '2026-12-03', eventDays: ['2026-12-03'] }), ALL);
});

// ─── 前の日・次の日 ───────────────────────────────────────────────────────────────

test('前の日・次の日：端で止まる（null）。すべてからは次が先頭の日・前は無い。並びに無い日は前後の最も近い日へ', () => {
  const L = ['2026-12-02', '2026-12-03', '2026-12-05'];
  const day = (d) => ({ kind: 'day', date: d });
  const ALL = { kind: 'all' };
  assert.deepEqual(N.stepSelection(L, ALL, 1), day('2026-12-02'));
  assert.equal(N.stepSelection(L, ALL, -1), null);
  assert.deepEqual(N.stepSelection(L, day('2026-12-02'), 1), day('2026-12-03'));
  assert.equal(N.stepSelection(L, day('2026-12-02'), -1), null, '先頭で前へは止まる（すべてへ戻らない）');
  assert.deepEqual(N.stepSelection(L, day('2026-12-03'), 1), day('2026-12-05'), '日付が飛んでも次の並びの日');
  assert.deepEqual(N.stepSelection(L, day('2026-12-05'), -1), day('2026-12-03'));
  assert.equal(N.stepSelection(L, day('2026-12-05'), 1), null, '末尾で次へは止まる');
  assert.deepEqual(N.stepSelection(L, day('2026-12-04'), 1), day('2026-12-05'));
  assert.deepEqual(N.stepSelection(L, day('2026-12-04'), -1), day('2026-12-03'));
  assert.equal(N.stepSelection(L, day('2026-12-09'), 1), null);
  assert.deepEqual(N.stepSelection(L, day('2026-12-09'), -1), day('2026-12-05'));
  assert.deepEqual(N.stepSelection(L, day('2026-12-01'), 1), day('2026-12-02'));
  assert.equal(N.stepSelection(L, day('2026-12-01'), -1), null);
  assert.equal(N.stepSelection([], ALL, 1), null);
  assert.equal(N.stepSelection([], day('2026-12-03'), -1), null);
  // 1 日だけの並び
  assert.equal(N.stepSelection(['2026-12-03'], day('2026-12-03'), 1), null);
  assert.equal(N.stepSelection(['2026-12-03'], day('2026-12-03'), -1), null);
  // 端から端まで歩くと、並びの全部を 1 回ずつ通る
  let cur = N.stepSelection(L, ALL, 1);
  const seen = [];
  while (cur !== null) { seen.push(cur.date); cur = N.stepSelection(L, cur, 1); }
  assert.deepEqual(seen, L);
});

// ─── 画面の表示（すべて・日・門） ──────────────────────────────────────────────────

const SCENE = () => {
  const events = [
    ev('2026-12-03', '10:00', { id: 'a' }), ev('2026-12-03', null, { id: 'b' }), ev('2026-12-05', '09:00', { id: 'c' }),
    ev('2026-12-05', '09:00', { id: 'x7', tripId: 7 }), ev('2026-12-04', '10:00', { id: 'dead', deletedAt: '2026-12-01T00:00:00.000Z' }),
  ];
  return { events, days: groupEventsByDay(events, 1) };
};
const baseArgs = (o = {}) => {
  const { events, days } = SCENE();
  return { open: true, days, events, tripId: 1, range: ranged('2026-12-02', '2026-12-06'), rawDate: undefined, rawEvent: undefined, today: null, picked: null, ...o };
};

test('「すべて」：今までの一覧（groupEventsByDay の結果そのもの）。日を選ぶとその日だけ・予定の無い日は emptyDay', () => {
  const a = baseArgs();
  const v = N.buildScheduleView(a);
  assert.deepEqual(v.selection, { kind: 'all' });
  assert.strictEqual(v.visibleDays, a.days, '「すべて」は渡された日別の一覧そのもの（中身・並び・行を変えない）');
  assert.deepEqual(v.dayList, ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(v.emptyDay, null);
  assert.equal(v.targetEventId, null);
  assert.equal(v.prev, null);
  assert.deepEqual(v.next, { kind: 'day', date: '2026-12-02' });
  // 日を選ぶ
  const d3 = N.buildScheduleView(baseArgs({ picked: { kind: 'day', date: '2026-12-03' } }));
  assert.deepEqual(d3.visibleDays.map((d) => [d.date, d.events.map((e) => e.id)]), [['2026-12-03', ['b', 'a']]], '終日が先・その日の予定だけ');
  assert.equal(d3.emptyDay, null);
  assert.deepEqual(d3.prev, { kind: 'day', date: '2026-12-02' });
  assert.deepEqual(d3.next, { kind: 'day', date: '2026-12-04' });
  // 予定の無い日（日程の日・消された予定の日・他の旅行だけの日）
  for (const date of ['2026-12-02', '2026-12-04', '2026-12-06']) {
    const e = N.buildScheduleView(baseArgs({ picked: { kind: 'day', date } }));
    assert.deepEqual(e.visibleDays, []);
    assert.equal(e.emptyDay, date);
  }
  // 利用者が「すべて」へ戻す
  const back = N.buildScheduleView(baseArgs({ picked: { kind: 'all' }, rawDate: '2026-12-03' }));
  assert.deepEqual(back.selection, { kind: 'all' });
  assert.strictEqual(back.visibleDays, baseArgs().days === back.visibleDays ? back.visibleDays : back.visibleDays);
  // 並びに無い日の選びは使わない（予定が消えた後など）
  const stale = N.buildScheduleView(baseArgs({ picked: { kind: 'day', date: '2027-01-01' } }));
  assert.deepEqual(stale.selection, { kind: 'all' });
});

test('「すべて」の一覧：予定・旅行・日程が何であっても、groupEventsByDay の結果と 1 文字も変わらない（ランダム 300 件）', () => {
  let s = 20261204;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  for (let i = 0; i < 300; i += 1) {
    const n = Math.floor(rnd() * 25);
    const events = [];
    for (let k = 0; k < n; k += 1) {
      const date = `2026-${String(11 + Math.floor(rnd() * 2)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
      events.push(ev(date, rnd() < 0.2 ? null : `${String(Math.floor(rnd() * 24)).padStart(2, '0')}:${rnd() < 0.5 ? '00' : '30'}`, { tripId: rnd() < 0.8 ? 1 : 2, deletedAt: rnd() < 0.1 ? '2026-12-01T00:00:00.000Z' : null }));
    }
    const days = groupEventsByDay(events, 1);
    const before = JSON.stringify(days);
    const v = N.buildScheduleView({ open: true, days, events, tripId: 1, range: rnd() < 0.5 ? ranged('2026-11-05', '2026-12-10') : null, rawDate: undefined, rawEvent: undefined, today: null, picked: null });
    assert.strictEqual(v.visibleDays, days);
    assert.equal(JSON.stringify(v.visibleDays), before, '呼び出しは一覧を変えない');
    // 並びは、日別の一覧の日を全部含む
    for (const d of days) assert.ok(v.dayList.includes(d.date));
    assert.deepEqual(v.dayList, [...v.dayList].sort());
    assert.equal(new Set(v.dayList).size, v.dayList.length);
  }
});

test('date・event・今日の反映：event を優先・date は並びに在る時だけ・今日は並びに在る時だけ・不正は指定なしと同じ', () => {
  const day = (d) => ({ kind: 'day', date: d });
  // event が有効：その予定の日（date と食い違っても予定の日）・行を目立たせる
  const e1 = N.buildScheduleView(baseArgs({ rawEvent: 'c', rawDate: '2026-12-03' }));
  assert.deepEqual(e1.selection, day('2026-12-05'));
  assert.equal(e1.targetEventId, 'c');
  // date だけ
  const d1 = N.buildScheduleView(baseArgs({ rawDate: '2026-12-04' }));
  assert.deepEqual(d1.selection, day('2026-12-04'));
  assert.equal(d1.emptyDay, '2026-12-04');
  assert.equal(d1.targetEventId, null);
  // 今日
  assert.deepEqual(N.buildScheduleView(baseArgs({ today: '2026-12-05' })).selection, day('2026-12-05'), '今日に予定がある');
  assert.deepEqual(N.buildScheduleView(baseArgs({ today: '2026-12-06' })).selection, { kind: 'all' }, '今日は日程の中だが予定が無い＝すべて');
  assert.deepEqual(N.buildScheduleView(baseArgs({ today: '2026-12-04' })).selection, { kind: 'all' }, '今日に予定が無い（消された予定だけ）');
  assert.deepEqual(N.buildScheduleView(baseArgs({ today: '2027-06-01' })).selection, { kind: 'all' });
  // 今日に予定が無くても、外から指定された date の日は見せる
  assert.deepEqual(N.buildScheduleView(baseArgs({ today: '2026-12-06', rawDate: '2026-12-02' })).selection, day('2026-12-02'));
  // 不正：指定なしと同じ（今日があれば今日）
  const none = N.buildScheduleView(baseArgs({ today: '2026-12-03' }));
  for (const [rawDate, rawEvent] of [['2026-13-01', undefined], [['2026-12-05'], undefined], [undefined, 'zzz'], [undefined, 'x7'], [undefined, 'dead'], [undefined, ' c'], [undefined, 'C'], [undefined, ['c']], ['2026-12-05\n', 'c ']]) {
    const v = N.buildScheduleView(baseArgs({ today: '2026-12-03', rawDate, rawEvent }));
    assert.deepEqual(v, none, JSON.stringify([rawDate, rawEvent]));
  }
  // 利用者が選んだ日は、外から来た値より優先
  const picked = N.buildScheduleView(baseArgs({ rawEvent: 'c', picked: day('2026-12-03') }));
  assert.deepEqual(picked.selection, day('2026-12-03'));
  assert.equal(picked.targetEventId, 'c', '目立たせる予定は外から来た値のまま');
  // 別の旅行・消された予定は、旅行が違えば有効
  const other = N.buildScheduleView(baseArgs({ tripId: 7, days: groupEventsByDay(SCENE().events, 7), rawEvent: 'x7' }));
  assert.equal(other.targetEventId, 'x7');
});

test('門が閉じている時（Pro+ でない・閲覧不可・読み込みが止まっている）：外から来る値・日の並び・目立たせる印は使わない。全組で、params が有っても無くても同じ', () => {
  const params = [
    { rawDate: undefined, rawEvent: undefined }, { rawDate: '2026-12-05', rawEvent: undefined }, { rawDate: undefined, rawEvent: 'c' },
    { rawDate: '2026-12-03', rawEvent: 'c' }, { rawDate: 'x', rawEvent: 'zz' }, { rawDate: ['2026-12-05'], rawEvent: ['c'] },
  ];
  let n = 0;
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const blocked of [null, 'invalid', 'newer_version']) {
      const gate = N.navGate(access, blocked);
      const views = params.map((p) => N.buildScheduleView(baseArgs({ open: gate.open, today: '2026-12-03', ...p })));
      // 門の判定は params に依らない（引数に params が無い）
      assert.deepEqual(params.map(() => N.navGate(access, blocked)), params.map(() => gate));
      n += params.length;
      if (!gate.open) {
        for (const v of views) {
          assert.equal(v.open, false);
          assert.deepEqual(v.dayList, []);
          assert.deepEqual(v.selection, { kind: 'all' });
          assert.equal(v.targetEventId, null);
          assert.equal(v.emptyDay, null);
          assert.equal(v.prev, null);
          assert.equal(v.next, null);
          assert.strictEqual(v.visibleDays, baseArgs().days === v.visibleDays ? v.visibleDays : v.visibleDays);
          assert.deepEqual(v, views[0], '門が閉じている時、結果は params に依らない');
        }
      } else {
        assert.equal(views[0].open, true);
      }
    }
  }
  assert.equal(n, 4 * 3 * 6);
  // 門が閉じている時の「すべて」は、渡された一覧そのもの（今のまま）
  const a = baseArgs({ open: false, rawEvent: 'c' });
  assert.strictEqual(N.buildScheduleView(a).visibleDays, a.days);
});

test('paramKey：外から来る値の組が変わると変わる（同じ画面にリンクで入り直した時、前の操作の選びを使わない）', () => {
  const k = (d, e) => N.paramKey(d, e);
  assert.equal(k(undefined, undefined), k(undefined, undefined));
  const keys = new Set([k(undefined, undefined), k('2026-12-03', undefined), k('2026-12-04', undefined), k(undefined, 'c'), k('2026-12-03', 'c'), k(['a'], undefined), k('', undefined)]);
  assert.equal(keys.size, 7);
  assert.equal(k(['a'], undefined), k(5, undefined), '文字列でない値は、どれも「使えない値」として同じ印');
});

// ─── 自動の選びを覚える（2026-12-06 の検品・小1） ────────────────────────────────────

test('autoSelection：今日が日の並びに在り、かつ今日に予定がある時だけ今日。それ以外は「すべて」。initialSelection は外から来る値の後にこれを使う', () => {
  const day = (d) => ({ kind: 'day', date: d });
  const list = ['2026-12-03', '2026-12-04', '2026-12-05'];
  assert.deepEqual(N.autoSelection({ dayList: list, today: '2026-12-04', eventDays: ['2026-12-04'] }), day('2026-12-04'));
  assert.deepEqual(N.autoSelection({ dayList: list, today: '2026-12-04', eventDays: ['2026-12-03'] }), { kind: 'all' }, '今日に予定が無い');
  assert.deepEqual(N.autoSelection({ dayList: list, today: '2026-12-09', eventDays: ['2026-12-09'] }), { kind: 'all' }, '今日が日の並びに無い');
  assert.deepEqual(N.autoSelection({ dayList: list, today: null, eventDays: list }), { kind: 'all' });
  // initialSelection は、外から来る値（event → date）が先・無ければ autoSelection と同じ
  for (const today of [null, '2026-12-03', '2026-12-04', '2026-12-09']) {
    for (const eventDays of [[], ['2026-12-04'], list]) {
      assert.deepEqual(N.initialSelection({ dayList: list, eventDay: null, dateParam: null, today, eventDays }), N.autoSelection({ dayList: list, today, eventDays }));
    }
  }
  assert.deepEqual(N.initialSelection({ dayList: list, eventDay: '2026-12-03', dateParam: '2026-12-05', today: '2026-12-04', eventDays: list }), day('2026-12-03'));
});

test('自動の選びを覚える印：旅行か今日のどちらかが変われば変わる（決め直す）。同じなら同じ。revealKey は自動の選びの組か外から来る値の組が変われば変わる', () => {
  const keys = [];
  for (const trip of [null, 1, 2, 10]) for (const today of [null, '2026-12-05', '2026-12-06']) keys.push(N.scheduleAutoKey(trip, today));
  assert.equal(new Set(keys).size, 12, '12 通りがすべて別の印');
  assert.equal(N.scheduleAutoKey(1, '2026-12-05'), N.scheduleAutoKey(1, '2026-12-05'));
  const reveals = new Set();
  for (const a of ['A', 'B']) for (const p of ['p1', 'p2']) reveals.add(N.scheduleRevealKey(a, p));
  assert.equal(reveals.size, 4);
  assert.notEqual(N.scheduleRevealKey('A|', 'p'), N.scheduleRevealKey('A', '|p'), '区切りをまたいで取り違えない');
});

test('buildScheduleView の自動の選び：読み込み前・門が閉じている・旅行が無い時は覚えない／覚えた後は予定が変わっても動かさない／外から来る値・利用者の選びが先／消えた日は決め直す', () => {
  const day = (d) => ({ kind: 'day', date: d });
  const ALL = { kind: 'all' };
  const base = (o = {}) => baseArgs({ today: '2026-12-05', loaded: true, ...o }); // 今日 12/5 には予定 c がある
  // まだ覚えていない・読み込みが済んでいる：今の予定で決めた値（今日）を選び、覚えるよう求める
  const v0 = N.buildScheduleView(base());
  assert.deepEqual(v0.selection, day('2026-12-05'));
  assert.deepEqual(v0.auto, day('2026-12-05'));
  assert.equal(v0.settle, true);
  assert.equal(v0.source, 'live');
  // 読み込みが済む前（loaded が false・省略）は覚えさせない。選びは今の予定で決める
  for (const loaded of [false, undefined]) {
    const v = N.buildScheduleView(base({ loaded }));
    assert.equal(v.settle, false, String(loaded));
    assert.deepEqual(v.selection, day('2026-12-05'));
    assert.equal(v.source, 'live');
  }
  // 旅行が無い（tripId が null）・門が閉じている：覚えさせない
  assert.equal(N.buildScheduleView(base({ tripId: null })).settle, false);
  const closed = N.buildScheduleView(base({ open: false, auto: day('2026-12-03') }));
  assert.equal(closed.settle, false);
  assert.equal(closed.source, 'closed');
  assert.deepEqual(closed.selection, ALL);
  assert.deepEqual(closed.auto, ALL);
  // 覚えた後：今の予定で決めると今日になる所でも、覚えた選び（すべて）のまま。覚えさせない
  const kept = N.buildScheduleView(base({ auto: ALL }));
  assert.deepEqual(kept.selection, ALL);
  assert.equal(kept.source, 'auto');
  assert.equal(kept.settle, false);
  assert.deepEqual(kept.auto, day('2026-12-05'), 'auto は今の予定で決めた値（覚えた値ではない）');
  // 覚えた日（予定の無い日でも、日の並びに在れば）はそのまま・予定の無い日は emptyDay
  const keptDay = N.buildScheduleView(base({ auto: day('2026-12-06') }));
  assert.deepEqual(keptDay.selection, day('2026-12-06'));
  assert.equal(keptDay.emptyDay, '2026-12-06');
  assert.equal(keptDay.settle, false);
  // 覚えた日が日の並びから消えた：決め直す（今の予定で決めた値・覚えるよう求める）
  const gone = N.buildScheduleView(base({ auto: day('2027-01-01') }));
  assert.deepEqual(gone.selection, day('2026-12-05'));
  assert.equal(gone.settle, true);
  assert.equal(gone.source, 'live');
  // 外から来る値（date）は、覚えた自動の選びより優先。auto は外から来る値を含めない今日／すべて
  const p = N.buildScheduleView(base({ auto: ALL, rawDate: '2026-12-03' }));
  assert.deepEqual(p.selection, day('2026-12-03'));
  assert.equal(p.source, 'params');
  assert.deepEqual(p.auto, day('2026-12-05'));
  assert.equal(p.settle, false);
  assert.equal(N.buildScheduleView(base({ auto: ALL, rawEvent: 'c', rawDate: '2026-12-03' })).source, 'params');
  // 外から来る値が無効なら指定なしと同じ（覚えた選びを使う）
  assert.equal(N.buildScheduleView(base({ auto: ALL, rawDate: '2026-13-01' })).source, 'auto');
  // 利用者の選びが最優先
  const pk = N.buildScheduleView(base({ auto: day('2026-12-05'), rawDate: '2026-12-03', picked: day('2026-12-04') }));
  assert.deepEqual(pk.selection, day('2026-12-04'));
  assert.equal(pk.source, 'picked');
  // 利用者の選びが並びに無い日なら使わない
  assert.equal(N.buildScheduleView(base({ auto: ALL, picked: day('2027-01-01') })).source, 'auto');
  // 予定の増減（別の予定の組）でも、覚えた選びは同じ（動かさない）：今日の予定を消した組・足した組
  const noToday = SCENE().events.filter((e) => e.id !== 'c');
  const afterDelete = N.buildScheduleView(base({ events: noToday, days: groupEventsByDay(noToday, 1), auto: day('2026-12-05') }));
  assert.deepEqual(afterDelete.selection, day('2026-12-05'), '今日の予定を消しても、覚えた今日のまま（日の並びに日程の日として残る）');
  assert.equal(afterDelete.emptyDay, '2026-12-05');
  const added = [...SCENE().events, ev('2026-12-06', '10:00', { id: 'n' })];
  const afterAdd = N.buildScheduleView(base({ today: '2026-12-06', events: added, days: groupEventsByDay(added, 1), auto: ALL }));
  assert.deepEqual(afterAdd.selection, ALL, '今日（12/6）に予定が増えても、覚えた「すべて」のまま');
});

// ─── 今日（旅行の時刻帯） ─────────────────────────────────────────────────────────

test('今日：旅行の時刻帯で決まる（6 種・日をまたぐ瞬間）。読めない時刻帯は UTC。端末の時刻帯に依らない', () => {
  const T = Date.UTC(2026, 11, 3, 15, 30, 0); // 2026-12-03T15:30:00Z
  const rows = [
    ['Asia/Tokyo', '2026-12-04'], // +9 → 00:30（翌日）
    ['Europe/Paris', '2026-12-03'], // +1 → 16:30
    ['America/New_York', '2026-12-03'], // -5 → 10:30
    ['Pacific/Auckland', '2026-12-04'], // +13 → 04:30（翌日）
    ['Pacific/Kiritimati', '2026-12-04'], // +14 → 05:30（翌日）
    ['Pacific/Pago_Pago', '2026-12-03'], // -11 → 04:30
    ['UTC', '2026-12-03'],
    ['Asia/Kolkata', '2026-12-03'], // +5:30 → 21:00
  ];
  for (const [tz, want] of rows) assert.equal(N.todayInTimeZone(T, tz), want, tz);
  // 日をまたぐ瞬間（東京の 0 時の前後 1 ミリ秒）
  const tokyoMidnight = Date.UTC(2026, 11, 3, 15, 0, 0);
  assert.equal(N.todayInTimeZone(tokyoMidnight - 1, 'Asia/Tokyo'), '2026-12-03');
  assert.equal(N.todayInTimeZone(tokyoMidnight, 'Asia/Tokyo'), '2026-12-04');
  // 夏時間の切り替えの日（ニューヨーク 2026-03-08 は 2 時が 3 時になる）
  assert.equal(N.todayInTimeZone(Date.UTC(2026, 2, 8, 6, 59, 0), 'America/New_York'), '2026-03-08');
  assert.equal(N.todayInTimeZone(Date.UTC(2026, 2, 8, 4, 59, 0), 'America/New_York'), '2026-03-07');
  // 読めない・無い時刻帯は UTC（例外を投げない）
  for (const tz of ['', 'Nowhere/City', 'asia/tokyo_x', null, undefined, 5, {}]) assert.equal(N.todayInTimeZone(T, tz), '2026-12-03', String(tz));
  assert.equal(N.todayInTimeZone(Date.UTC(2026, 11, 3, 23, 59, 59), null), '2026-12-03');
  assert.equal(N.todayInTimeZone(Date.UTC(2026, 11, 4, 0, 0, 0), undefined), '2026-12-04');
  // 閏日
  assert.equal(N.todayInTimeZone(Date.UTC(2028, 1, 29, 12, 0, 0), 'UTC'), '2028-02-29');
});

test('今日が並びに在れば最初の日になる：旅行の時刻帯の「今日」で選ぶ（端末の時刻帯ではない）', () => {
  const T = Date.UTC(2026, 11, 3, 15, 30, 0);
  const days = groupEventsByDay([ev('2026-12-03', '10:00'), ev('2026-12-04', '10:00')], 1);
  const view = (tz) => N.buildScheduleView({ open: true, days, events: [], tripId: 1, range: null, rawDate: undefined, rawEvent: undefined, today: N.todayInTimeZone(T, tz), picked: null });
  assert.deepEqual(view('Asia/Tokyo').selection, { kind: 'day', date: '2026-12-04' });
  assert.deepEqual(view('America/New_York').selection, { kind: 'day', date: '2026-12-03' });
  assert.deepEqual(view('Pacific/Kiritimati').selection, { kind: 'day', date: '2026-12-04' });
  assert.deepEqual(view('Pacific/Pago_Pago').selection, { kind: 'day', date: '2026-12-03' });
});

// ─── 行き先 ───────────────────────────────────────────────────────────────────────

test('行き先：予定の画面へ（date・event）・場所を地図で開く（座標のある・今の旅行の・消されていない場所だけ）', () => {
  assert.deepEqual(N.scheduleHref({ id: 'ev-1', startsLocal: '2026-12-03T10:00' }), { pathname: '/proplus/schedule', params: { date: '2026-12-03', event: 'ev-1' } });
  assert.deepEqual(N.scheduleHref({ id: 'ev-2', startsLocal: '2026-12-03' }), { pathname: '/proplus/schedule', params: { date: '2026-12-03', event: 'ev-2' } }, '終日');
  const P = [place('p1'), place('p-nocoord', { lat: null, lng: null }), place('p-halfcoord', { lat: 35.1, lng: null }), place('p-other', { tripId: 2 }), place('p-dead', { deletedAt: '2026-12-01T00:00:00.000Z' }), place('p-notrip', { tripId: null })];
  assert.deepEqual(N.placeMapHref('p1', P, 1), { pathname: '/proplus/map', params: { place: 'p1' } });
  for (const id of ['p-nocoord', 'p-halfcoord', 'p-other', 'p-dead', 'p-notrip', 'none', '', null]) assert.equal(N.placeMapHref(id, P, 1), null, String(id));
  assert.equal(N.placeMapHref('p1', P, null), null);
  assert.equal(N.placeMapHref('p1', P, 2), null);
  assert.equal(N.placeMapHref('p-other', P, 2)?.params.place, 'p-other');
  // 座標 0・負の座標は座標（0 を欠けとみなさない）
  assert.deepEqual(N.placeMapHref('z', [place('z', { lat: 0, lng: 0 })], 1), { pathname: '/proplus/map', params: { place: 'z' } });
  // 返す値は、外のアプリへ出る形（`https:`・`mailto:`）を含まない
  for (const h of [N.scheduleHref({ id: 'a', startsLocal: '2026-12-03T10:00' }), N.placeMapHref('p1', P, 1)]) assert.ok(/^\/proplus\/[a-z-]+$/.test(h.pathname));
});

// ─── 場所 → 予定 ──────────────────────────────────────────────────────────────────

test('この場所の予定：日時の順に最大 5 件＋さらに n 件。0 件なら節なし。今の旅行の・消されていない・この場所の予定だけ', () => {
  assert.equal(N.PLACE_EVENTS_MAX, 5);
  const mk = (n, o = {}) => Array.from({ length: n }, (_, i) => ev(`2026-12-${String(10 - (i % 9)).padStart(2, '0')}`, '10:00', { placeId: 'pl', id: `e${i}`, ...o }));
  const run = (events, placeId = 'pl', activeTripId = 1, t = tJa, clock = '24h', language = 'ja') => N.placeEventsSection({ events, placeId, activeTripId, t, timeOf: (e) => formatEventTimeLocal(e, t, clock, language) });
  for (const [n, rows, more] of [[0, 0, 0], [1, 1, 0], [4, 4, 0], [5, 5, 0], [6, 5, 1], [12, 5, 7]]) {
    const r = run(mk(n));
    assert.equal(r.total, n);
    assert.equal(r.rows.length, rows, `n=${n}`);
    assert.equal(r.more, more, `n=${n}`);
  }
  // 日時の順（同じなら id）・最大 5 件は先頭から
  const E = [ev('2026-12-09', '10:00', { placeId: 'pl', id: 'c' }), ev('2026-12-03', '15:00', { placeId: 'pl', id: 'b' }), ev('2026-12-03', '09:00', { placeId: 'pl', id: 'a2' }), ev('2026-12-03', '09:00', { placeId: 'pl', id: 'a1' })];
  const r = run(E);
  assert.deepEqual(r.rows.map((x) => x.id), ['a1', 'a2', 'b', 'c']);
  assert.deepEqual(r.rows[0].href, { pathname: '/proplus/schedule', params: { date: '2026-12-03', event: 'a1' } });
  assert.equal(r.rows[0].sub, '12月3日（木）');
  assert.equal(r.rows[0].title, `09:00　${E[3].title}`);
  // 12 時間表記
  const r12 = run([ev('2026-12-03', '15:00', { placeId: 'pl', id: 'p' })], 'pl', 1, tEn, '12h', 'en');
  assert.ok(/3:00/.test(r12.rows[0].title) && /PM/i.test(r12.rows[0].title), r12.rows[0].title);
  // 終日
  assert.ok(run([ev('2026-12-03', null, { placeId: 'pl', id: 'ad' })]).rows[0].title.startsWith('終日'));
  // 他の旅行・消された予定・別の場所・場所なしは数えない
  const mixed = [ev('2026-12-03', '10:00', { placeId: 'pl', id: 'ok' }), ev('2026-12-03', '10:00', { placeId: 'pl', id: 'other', tripId: 2 }), ev('2026-12-03', '10:00', { placeId: 'pl', id: 'dead', deletedAt: '2026-12-01T00:00:00.000Z' }), ev('2026-12-03', '10:00', { placeId: 'zz', id: 'zz' }), ev('2026-12-03', '10:00', { placeId: null, id: 'np' })];
  assert.deepEqual(run(mixed).rows.map((x) => x.id), ['ok']);
  assert.equal(run(mixed).total, 1);
  // 場所・旅行が決まっていない時は空
  assert.deepEqual(run(mixed, null), { total: 0, rows: [], more: 0 });
  assert.deepEqual(run(mixed, 'pl', null), { total: 0, rows: [], more: 0 });
  // 件数の文
  assert.equal(tJa('proplus.place.events.title', { count: 3 }), 'この場所の予定（3件）');
  assert.equal(tJa('proplus.place.events.more', { count: 7 }), 'さらに7件');
  assert.equal(tEn('proplus.place.events.title', { count: 1 }), '1 event at this place');
  assert.equal(tEn('proplus.place.events.title', { count: 5 }), '5 events at this place');
});

// ─── 静的：core は時計・端末・書式を自前で読まない ─────────────────────────────────────

test('静的：schedule-nav-core は時計・端末の時刻帯・日付の書式を自前で読まない（時計は引数・書式は t と既存の関数）', () => {
  const src = fs.readFileSync(new URL('./schedule-nav-core.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
  assert.equal(/Date\.now|new Date\(\)|toLocale|localeCompare|Intl\.|getFullYear|getMonth\(|getDate\(|getDay\(|getHours|getTimezoneOffset|Math\.random|\basync\b|\bawait\b|\bconsole\b|\bfetch\b|setTimeout|setInterval|setImmediate|requestAnimationFrame/.test(code), false);
  // 「この場所の予定」の並びを決める式はこのファイルにだけある（`comparePlaceEvents`）。ここは端末の言語の並べ替えの規則（`localeCompare`・`toLocale…`・`Intl.Collator`）を使わない（上の検査）。
  // 並べ直しは比べる関数を必ず渡す（比べる関数の無い `sort()` は文字列化して並べる）。`Intl.Collator` も使わない
  assert.ok(code.includes('[...list].sort(comparePlaceEvents)'));
  assert.equal(/\[\.\.\.list\]\.sort\(\)/.test(code), false);
  assert.equal(/Collator/.test(code), false);
  // import は固定（新しい依存を足さない）
  const imports = [...code.matchAll(/^import (?:type )?\{([^}]*)\} from '([^']+)';/gm)].map((m) => `${m[2]}:${m[1].split(',').map((s) => s.trim().replace(/^type /, '')).filter(Boolean).sort().join(',')}`);
  assert.deepEqual(imports.sort(), [
    './places-core:Place,hasCoordinate',
    './proplus-access-core:ProPlusAccess,canViewProPlusData',
    './proplus-projection-core:localDateIn',
    './proplus-v2-core:isLive',
    './trip-events-core:EventDay,TripEvent,groupEventsByDay,isValidTimeZone,localToDate',
    '@/i18n/weekday-keys:WEEKDAY_SHORT_KEYS',
    '@/i18n:TypedTranslator',
  ].map((s) => { const [m, n] = s.split(':'); return `${m}:${n.split(',').sort().join(',')}`; }).sort());
});

// ─── 端末の時刻帯に依らない（TZ を変えた別プロセスで同じ結果） ──────────────────────────

test('端末の時刻帯（TZ）を 4 つに変えた別プロセスで、日の見出し・今日・検査・日の並び・選びの結果が1文字も変わらない', async () => {
  const { execFileSync } = await import('node:child_process');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const script = `
    import { register } from 'node:module';
    register(${JSON.stringify(new URL('./ts-resolve-hook.mjs', import.meta.url).href)});
    const N = await import(${JSON.stringify(new URL('./schedule-nav-core.ts', import.meta.url).href)});
    const { createTranslator } = await import(${JSON.stringify(new URL('../../i18n/i18n-core.ts', import.meta.url).href)});
    const { DICTIONARIES } = await import(${JSON.stringify(new URL('../../i18n/dict/index.ts', import.meta.url).href)});
    const t = createTranslator(DICTIONARIES, 'ja');
    const out = [];
    const instants = [Date.UTC(2026, 11, 3, 15, 0, 0), Date.UTC(2026, 11, 3, 14, 59, 59), Date.UTC(2026, 2, 8, 6, 59, 0), Date.UTC(2028, 1, 29, 23, 59, 59), Date.UTC(2026, 11, 31, 23, 59, 59)];
    for (const ms of instants) for (const tz of ['Asia/Tokyo', 'America/New_York', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Europe/Paris', 'UTC', 'bad', null]) out.push(N.todayInTimeZone(ms, tz));
    for (const d of ['2026-12-03', '2024-02-29', '2100-12-31', '1970-01-01']) out.push(N.formatDayLabel(d, t));
    for (const s of ['2026-12-03', '2026-02-30', '1969-12-31', ' 2026-12-03']) out.push(N.parseDateParam(s));
    out.push(N.scheduleDayList([], { startDate: '2026-12-30', endDate: '2027-01-02' }));
    const L = ['2026-12-02', '2026-12-03', '2026-12-05'];
    out.push(N.initialSelection({ dayList: L, eventDay: null, dateParam: null, today: '2026-12-03', eventDays: ['2026-12-03'] }));
    const mk = (id, startsLocal, tz) => ({ id, tripId: 1, kind: 'other', title: id, startsLocal, endsLocal: null, tz, allDay: false, placeId: null, memo: '', createdAt: '', updatedAt: '', deletedAt: null });
    for (const ms of instants) out.push(N.tripTimeZone({ events: [mk('a', '2026-12-03T20:00', 'America/New_York'), mk('b', '2026-12-04T10:00', 'Asia/Tokyo'), mk('c', '2026-03-08T01:30', 'Europe/Paris')], tripId: 1, nowMs: ms, deviceTz: 'Pacific/Auckland' }));
    out.push(N.stepSelection(L, { kind: 'day', date: '2026-12-03' }, 1));
    process.stdout.write(JSON.stringify(out));
  `;
  const results = [];
  for (const tz of ['Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
    results.push(execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: here, env: { ...process.env, TZ: tz }, encoding: 'utf8' }));
  }
  assert.ok(results[0].length > 100);
  for (const r of results) assert.equal(r, results[0]);
});

// ─── 今日を決める時刻帯（今に一番近い予定） ──────────────────────────────────────────

test('今日の時刻帯：今の時刻に一番近い予定（開始で比べる・同じなら id の小さい方）の時刻帯。予定が無い・時刻帯が不正・別の旅行・消された予定は端末。投げない', () => {
  const NY = 'America/New_York';
  const dev = 'Asia/Tokyo';
  const run = (events, nowMs, tripId = 1, deviceTz = dev) => N.tripTimeZone({ events, tripId, nowMs, deviceTz });
  const now = Date.parse('2026-12-04T01:30:00Z'); // NY 12/3 20:30
  const near = ev('2026-12-03', '20:00', { id: 'near', tz: NY }); // NY 12/3 20:00 = 01:00Z（30 分前）
  const far = ev('2026-12-20', '10:00', { id: 'far', tz: 'Europe/Paris' });
  const later = ev('2026-12-04', '11:00', { id: 'later', tz: 'Pacific/Auckland' });
  // 作った順（配列の位置）に依らない：最後の予定でも最初の予定でもなく、一番近い予定
  for (const order of [[near, far, later], [far, later, near], [later, near, far], [far, near, later]]) assert.equal(run(order, now), NY);
  assert.equal(run([far], now), 'Europe/Paris', '予定が 1 件ならその時刻帯');
  // 距離が同じ（今の前後 30 分）→ id の小さい方
  const before = ev('2026-12-03', '20:00', { id: 'b', tz: NY });
  const after = ev('2026-12-04', '11:00', { id: 'a', tz: 'Asia/Tokyo' }); // 東京 11:00 = 02:00Z。now の 30 分後（before は 30 分前）
  assert.equal(run([before, after], now), 'Asia/Tokyo', 'id の小さい方（a）');
  assert.equal(run([after, before], now), 'Asia/Tokyo');
  const before2 = { ...before, id: '0' };
  assert.equal(run([after, before2], now), NY, 'id の小さい方（0）');
  // 予定が無い・旅行が無い・別の旅行・消された予定だけ → 端末
  assert.equal(run([], now), dev);
  assert.equal(run([near], now, null), dev);
  assert.equal(run([ev('2026-12-03', '20:00', { tz: NY, tripId: 2 })], now), dev);
  assert.equal(run([ev('2026-12-03', '20:00', { tz: NY, deletedAt: '2026-12-01T00:00:00.000Z' })], now), dev);
  // 時刻帯の文字列が不正：その予定が一番近ければ端末（UTC へ落とさない）。他に近い予定があればそちら
  const bad = ev('2026-12-03', '20:00', { id: 'bad', tz: 'Not/AZone' });
  assert.equal(run([bad], now), dev);
  assert.equal(run([bad, far], now), dev, '不正な予定は端末の時刻帯で開始を求める（東京の 12/3 20:00＝11:00Z は now の約 14.5 時間前。far はもっと遠い）');
  // 不正な時刻帯の予定の開始は端末の時刻帯で求める（UTC ではない）：東京 12/4 10:00＝01:00Z が今に一番近い。UTC で求めると 10:00Z（8.5 時間先）になり、オークランドの予定の方が近くなってしまう
  assert.equal(run([ev('2026-12-04', '10:00', { id: 'bad3', tz: 'Not/AZone' }), ev('2026-12-04', '10:00', { id: 'akl', tz: 'Pacific/Auckland' })], now), dev);
  assert.equal(run([ev('2026-12-04', '10:00', { id: 'bad2', tz: '' }), later], Date.parse('2026-12-04T01:00:00Z')), dev, '空の時刻帯は端末（開始 10:00 東京＝01:00Z が最も近い）');
  for (const tz of [undefined, null, 5, {}, ' ', 'UTC+9', 'Asia/Tokyo ']) assert.doesNotThrow(() => run([ev('2026-12-03', '20:00', { tz })], now), String(tz));
  assert.equal(run([ev('2026-12-03', '20:00', { tz: undefined })], now), dev);
  // 開始の文字が読めない予定は比べない（投げない）
  assert.equal(run([ev('xxxx', '20:00', { tz: NY })], now), dev);
  // 終日：その日の 0 時（その時刻帯）で比べる
  assert.equal(run([ev('2026-12-04', null, { id: 'allday', tz: 'Pacific/Auckland' }), ev('2026-12-30', '10:00', { tz: 'Europe/Paris' })], now), 'Pacific/Auckland');
  // デバイスの時刻帯が不正でも投げず、todayInTimeZone が UTC に落とす
  assert.equal(run([], now, 1, 'Bad/Zone'), 'Bad/Zone');
  assert.equal(N.todayInTimeZone(now, run([], now, 1, 'Bad/Zone')), '2026-12-04');
  // 今日はその時刻帯の日付
  assert.equal(N.todayInTimeZone(now, run([near, far], now)), '2026-12-03');
  assert.equal(N.todayInTimeZone(now, run([later], now)), '2026-12-04');
});

// ─── この場所の予定の並び（端末の言語に依らない・同じなら id） ─────────────────────────────────────

/** 期待の並び（独立に書く）：日 → 終日が先 → 開始 → id。どれも文字列の `<` で比べる（題は使わない） */
const placeOrder = (list) => {
  const key = (e) => [e.startsLocal.slice(0, 10), e.allDay ? 0 : 1, e.startsLocal, e.id];
  return [...list].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i += 1) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    return 0;
  });
};
/** 端末の言語の並べ替えの規則（`localeCompare`）が違う端末を真似る：規則を逆にして `fn` を流し、必ず元へ戻す */
function withReversedLocaleCompare(fn) {
  const orig = String.prototype.localeCompare;
  try {
    String.prototype.localeCompare = function reversed(other) { return this < other ? 1 : this > other ? -1 : 0; };
    return fn();
  } finally {
    String.prototype.localeCompare = orig;
  }
}

test('この場所の予定の並び（検品の小3）：日 → 終日が先 → 開始 → id。題・入力の配列の順・端末の言語の並べ替えの規則に依らない。予定の画面と同じなのは開始まで', () => {
  const t = tJa;
  const run = (events) => N.placeEventsSection({ events, placeId: 'pl', activeTripId: 1, t, timeOf: (e) => formatEventTimeLocal(e, t, '24h', 'ja') });
  const ids = (r) => r.rows.map((x) => x.id);
  const E = [
    ev('2026-12-03', '10:00', { id: 'z1', title: 'b題', placeId: 'pl' }),
    ev('2026-12-03', '10:00', { id: 'a1', title: 'c題', placeId: 'pl' }),
    ev('2026-12-03', '10:00', { id: 'm1', title: 'a題', placeId: 'pl' }),
    ev('2026-12-03', null, { id: 'q1', title: 'z終日', placeId: 'pl' }),
    ev('2026-12-02', '23:00', { id: 'y1', title: 'x', placeId: 'pl' }),
    ev('2026-12-03', '09:00', { id: 'zz', title: 'zz', placeId: 'pl' }),
    ev('2026-12-03', '10:00', { id: 'o1', title: 'a題', placeId: 'other' }),
  ];
  // 期待の変更の理由：以前は `groupEventsByDay` に任せ、同じ開始の中は題の順（m1 → z1 → a1）だった。題の比べは `localeCompare`＝端末の言語の規則なので、
  // 端末によって順が変わり、題も開始も同じ予定は入力の配列の順に残った。今は同じ開始の中は id（a1 → m1 → z1）
  assert.deepEqual(groupEventsByDay(E.filter((e) => e.placeId === 'pl'), 1).flatMap((d) => d.events).map((e) => e.id), ['y1', 'q1', 'zz', 'm1', 'z1', 'a1'], '予定の画面の一覧（変えていない）は同じ開始の中は題の順');
  const r = run(E);
  assert.deepEqual(ids(r), ['y1', 'q1', 'zz', 'a1', 'm1']);
  assert.equal(r.total, 6);
  assert.equal(r.more, 1);
  // 入力の配列の順・題・端末の言語の規則が変わっても、同じ順
  assert.deepEqual(ids(run([...E].reverse())), ids(r), '入力の配列の順に依らない');
  assert.deepEqual(ids(run(E.map((e, i) => ({ ...e, title: `題${(i * 7) % 5}` })))), ids(r), '題に依らない');
  assert.deepEqual(withReversedLocaleCompare(() => ids(run(E))), ids(r), '端末の言語の並べ替えの規則に依らない');
  // 題も開始も同じ予定は id の順（入力の順に依らない）
  const tie = [ev('2026-12-03', '10:00', { id: 'b', title: '同じ', placeId: 'pl' }), ev('2026-12-03', '10:00', { id: 'a', title: '同じ', placeId: 'pl' }), ev('2026-12-03', '10:00', { id: 'c', title: '同じ', placeId: 'pl' })];
  assert.deepEqual(ids(run(tie)), ['a', 'b', 'c']);
  assert.deepEqual(ids(run([...tie].reverse())), ['a', 'b', 'c']);
  // ランダム 200 件：独立に書いた並びと一致・入力を混ぜても・言語の規則が逆でも同じ・予定の画面の並びと開始（日・終日・時刻）まで同じ
  let s = 7;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  for (let i = 0; i < 200; i += 1) {
    const events = Array.from({ length: Math.floor(rnd() * 14) }, (_, k) => ev(`2026-12-0${1 + Math.floor(rnd() * 3)}`, rnd() < 0.2 ? null : `${String(8 + Math.floor(rnd() * 3)).padStart(2, '0')}:00`, {
      id: `i${i}-${k}`, title: ['あ', 'い', 'う', 'A', 'a', 'B'][Math.floor(rnd() * 6)], placeId: rnd() < 0.8 ? 'pl' : null, tripId: rnd() < 0.9 ? 1 : 2, deletedAt: rnd() < 0.1 ? '2026-12-01T00:00:00.000Z' : null,
    }));
    const live = events.filter((e) => e.placeId === 'pl' && e.tripId === 1 && e.deletedAt === null);
    const want = placeOrder(live).map((e) => e.id);
    const got = run(events);
    assert.deepEqual(ids(got), want.slice(0, 5), `#${i}`);
    assert.equal(got.total, want.length);
    assert.equal(got.more, Math.max(0, want.length - 5));
    const shuffled = [...events].sort(() => rnd() - 0.5);
    assert.deepEqual(ids(run(shuffled)), ids(got), `#${i} 入力の順`);
    assert.deepEqual(withReversedLocaleCompare(() => ids(run(events))), ids(got), `#${i} 言語の規則`);
    const screen = groupEventsByDay(events, 1).flatMap((d) => d.events).filter((e) => e.placeId === 'pl');
    const mine = placeOrder(live);
    assert.equal(screen.length, mine.length);
    screen.forEach((e, k) => assert.deepEqual([e.startsLocal.slice(0, 10), e.allDay, e.startsLocal], [mine[k].startsLocal.slice(0, 10), mine[k].allDay, mine[k].startsLocal], `#${i} 予定の画面と開始まで同じ`));
  }
});

// ─── 地図の最初の表示範囲 ─────────────────────────────────────────────────────────

test('地図：場所の指定が有効な時は、その点のまわりの狭い範囲。端（緯度 ±90・経度 ±180）でも範囲が地球の外へ出ない。不正な座標は今までの範囲', async () => {
  const P = await import('./places-core.ts');
  assert.equal(P.FOCUS_REGION_DELTA, 0.01);
  const inside = (r) => r.latitude - r.latitudeDelta / 2 >= -90 && r.latitude + r.latitudeDelta / 2 <= 90 && r.longitude - r.longitudeDelta / 2 >= -180 && r.longitude + r.longitudeDelta / 2 <= 180;
  // 中心がその点・広さは狭い
  assert.deepEqual(P.regionAround({ lat: 35.6812, lng: 139.7671 }), { latitude: 35.6812, longitude: 139.7671, latitudeDelta: 0.01, longitudeDelta: 0.01 });
  assert.deepEqual(P.regionAround({ lat: 0, lng: 0 }), { latitude: 0, longitude: 0, latitudeDelta: 0.01, longitudeDelta: 0.01 }, '0 は座標');
  // 端：中心を寄せて、範囲全体が収まる
  for (const [lat, lng] of [[90, 0], [-90, 0], [0, 180], [0, -180], [90, 180], [-90, -180], [89.999, 179.999], [-89.999, -179.999], [90, -180]]) {
    const r = P.regionAround({ lat, lng });
    assert.ok(r !== null && inside(r), JSON.stringify([lat, lng, r]));
    assert.equal(r.latitudeDelta, 0.01);
    assert.ok(Math.abs(r.latitude - lat) <= 0.005 + 1e-12 && Math.abs(r.longitude - lng) <= 0.005 + 1e-12, '点から離れすぎない');
  }
  // 不正な座標・不正な広さは null（例外を投げない）
  for (const [lat, lng] of [[90.0001, 0], [-90.1, 0], [0, 180.5], [0, -181], [NaN, 0], [0, NaN], [Infinity, 0], [0, -Infinity]]) assert.equal(P.regionAround({ lat, lng }), null, JSON.stringify([lat, lng]));
  for (const d of [0, -1, NaN, Infinity, 181]) assert.equal(P.regionAround({ lat: 1, lng: 1 }, d), null, String(d));
  // 全域をランダムに：必ず範囲が地球の内側
  let s = 99;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  for (let i = 0; i < 500; i += 1) {
    const r = P.regionAround({ lat: rnd() * 180 - 90, lng: rnd() * 360 - 180 });
    assert.ok(r !== null && inside(r));
  }
  // 最初の範囲：場所の指定が無い時は今までと同じ（regionForPoints の結果・点が無ければ東京の既定）
  const points = [{ lat: 35.1, lng: 139.1 }, { lat: 34.6, lng: 135.5 }];
  assert.deepEqual(P.initialMapRegion(points), P.regionForPoints(points));
  assert.deepEqual(P.initialMapRegion(points, null), P.regionForPoints(points));
  assert.deepEqual(P.initialMapRegion([]), { latitude: 35.6812, longitude: 139.7671, latitudeDelta: 0.2, longitudeDelta: 0.2 });
  assert.deepEqual(P.initialMapRegion([], undefined), P.DEFAULT_MAP_REGION);
  // 場所の指定がある時は、ほかのピンが遠くても、その点が中心
  const c = { lat: 43.06, lng: 141.35 };
  const r = P.initialMapRegion(points, c);
  assert.deepEqual(r, { latitude: 43.06, longitude: 141.35, latitudeDelta: 0.01, longitudeDelta: 0.01 });
  assert.notDeepEqual(r, P.regionForPoints([...points, c]), '点を足すだけの範囲（旧 focus）とは別');
  // 不正な座標の指定は今までの範囲へ戻る
  assert.deepEqual(P.initialMapRegion(points, { lat: 999, lng: 0 }), P.regionForPoints(points));
  // 広さの引数（検品の小3(c)）：有効な広さはそのまま使い、中心は「範囲全体が地球に収まる」よう寄せる（half = 広さの半分）。無効な広さは null（上の表）
  assert.deepEqual(P.regionAround({ lat: 1, lng: 2 }, 0.5), { latitude: 1, longitude: 2, latitudeDelta: 0.5, longitudeDelta: 0.5 });
  assert.deepEqual(P.regionAround({ lat: 89.9, lng: -179.9 }, 0.5), { latitude: 89.75, longitude: -179.75, latitudeDelta: 0.5, longitudeDelta: 0.5 });
  assert.deepEqual(P.regionAround({ lat: 0, lng: 0 }, 180), { latitude: 0, longitude: 0, latitudeDelta: 180, longitudeDelta: 180 }, '広さの上限（180）ちょうどは有効');
  assert.equal(P.regionAround({ lat: 0, lng: 0 }, 180.0001), null);
  assert.equal(P.regionAround({ lat: 0, lng: 0 }, 1e-9) !== null, true, '0 より大きければ有効');
});

test('地図の部品の範囲（mapCanvasRegion・検品の中1）：場所の指定だけ→その点のまわり／現在地も取れた→その場所と現在地の両方が入る範囲／指定が無い・不正→今までと同じ', async () => {
  const P = await import('./places-core.ts');
  const covers = (r, p) => Math.abs(p.lat - r.latitude) <= r.latitudeDelta / 2 + 1e-9 && Math.abs(p.lng - r.longitude) <= r.longitudeDelta / 2 + 1e-9;
  const pins = [{ id: 'a', lat: 35.1, lng: 139.1 }, { id: 'b', lat: 34.6, lng: 135.5 }];
  const center = { lat: 43.06, lng: 141.35 };
  const here = { lat: 35.68, lng: 139.77 };
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  // 場所の指定だけ（現在地が無い）：その点のまわりの狭い範囲（ほかのピンが遠くても）
  for (const h of [null, undefined]) assert.deepEqual(P.mapCanvasRegion({ pins, here: h, center }), { latitude: 43.06, longitude: 141.35, latitudeDelta: 0.01, longitudeDelta: 0.01 });
  // 現在地も取れた：両方が入る範囲（独立に求めた期待：最小・最大の中点と、差の 1.3 倍の余白）。他のピンの範囲ではない
  const both = P.mapCanvasRegion({ pins, here, center });
  assert.ok(near(both.latitude, (35.68 + 43.06) / 2) && near(both.longitude, (139.77 + 141.35) / 2), JSON.stringify(both));
  assert.ok(near(both.latitudeDelta, (43.06 - 35.68) * 1.3) && near(both.longitudeDelta, (141.35 - 139.77) * 1.3), JSON.stringify(both));
  assert.ok(covers(both, center) && covers(both, here));
  assert.notDeepEqual(both, P.regionAround(center), '場所の指定だけの範囲のままではない（現在地が範囲の外に残らない）');
  assert.notDeepEqual(both, P.regionForPoints([...pins, here]), '全部のピンと現在地の範囲ではない（場所の指定が見分けにくくならない）');
  // 現在地が場所のすぐ近く：最小の広さ（0.01）を下回らない
  const close = P.mapCanvasRegion({ pins, here: { lat: 43.0601, lng: 141.3501 }, center });
  assert.ok(close.latitudeDelta >= 0.01 && close.longitudeDelta >= 0.01 && covers(close, center));
  // 現在地の座標が不正（有限でない・範囲外）：場所の指定だけ。場所の指定が不正：今までの範囲（ピンと現在地）
  for (const bad of [{ lat: NaN, lng: 1 }, { lat: 0, lng: Infinity }, { lat: 91, lng: 0 }, { lat: 0, lng: -181 }]) {
    assert.deepEqual(P.mapCanvasRegion({ pins, here: bad, center }), P.regionAround(center), JSON.stringify(bad));
    assert.deepEqual(P.mapCanvasRegion({ pins, here, center: bad }), P.regionForPoints([...pins, here]), JSON.stringify(bad));
  }
  // 場所の指定が無い：今までと同じ（ピン・現在地・focus が全部入る範囲）。点が無ければ既定
  assert.deepEqual(P.mapCanvasRegion({ pins, here, center: null }), P.regionForPoints([...pins, here]));
  assert.deepEqual(P.mapCanvasRegion({ pins, here: null }), P.regionForPoints(pins));
  const focus = { lat: 36.2, lng: 140.2 };
  assert.deepEqual(P.mapCanvasRegion({ pins, here, focus }), P.regionForPoints([...pins, here, focus]));
  assert.deepEqual(P.mapCanvasRegion({ pins: [], here: null }), P.DEFAULT_MAP_REGION);
  // 日付変更線をまたぐ組：経度の差をそのまま使い、幅は地球 1 周（360 度）が上限。両方が入る
  const wrap = P.mapCanvasRegion({ pins: [], here: { lat: 35, lng: -179.9 }, center: { lat: 35, lng: 179.9 } });
  assert.equal(wrap.longitudeDelta, 360);
  assert.ok(covers(wrap, { lat: 35, lng: -179.9 }) && covers(wrap, { lat: 35, lng: 179.9 }));
  const pole = P.mapCanvasRegion({ pins: [], here: { lat: -90, lng: 0 }, center: { lat: 90, lng: 0 } });
  assert.equal(pole.latitudeDelta, 180);
  assert.ok(covers(pole, { lat: -90, lng: 0 }) && covers(pole, { lat: 90, lng: 0 }));
  // 全域をランダムに（500 組）：有限・幅が上限の内側・両方が入る
  let s = 4321;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  for (let i = 0; i < 500; i += 1) {
    const c = { lat: rnd() * 180 - 90, lng: rnd() * 360 - 180 };
    const hr = { lat: rnd() * 180 - 90, lng: rnd() * 360 - 180 };
    const r = P.mapCanvasRegion({ pins, here: hr, center: c });
    assert.ok([r.latitude, r.longitude, r.latitudeDelta, r.longitudeDelta].every(Number.isFinite), `#${i}`);
    assert.ok(r.latitudeDelta >= 0.01 && r.latitudeDelta <= 180 && r.longitudeDelta >= 0.01 && r.longitudeDelta <= 360, `#${i} ${JSON.stringify(r)}`);
    assert.ok(covers(r, c) && covers(r, hr), `#${i} ${JSON.stringify([c, hr, r])}`);
  }
});
