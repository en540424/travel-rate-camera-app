/**
 * PP-02 予定の画面の「日ごとの流れ」の核（`schedule-day-flow-core.ts`）。期待の時刻・長さはこの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const { buildScheduleDayFlow, dayFlowNow, dayFlowTrip, DAY_GAP_MIN_MINUTES } = await import('./schedule-day-flow-core.ts');
const { buildDayDigest } = await import('./trip-hub-core.ts');

const STAMP = '2026-12-01T00:00:00.000Z';
const DATE = '2026-12-08';
let seq = 0;
/** `start`・`end` は `HH:mm`（当日）か `YYYY-MM-DDTHH:mm`。`start` が null は終日 */
function ev(id, start, o = {}) {
  seq += 1;
  const allDay = start === null;
  const at = (v) => (v.includes('-') ? v : `${o.date ?? DATE}T${v}`);
  return {
    id, tripId: o.tripId ?? 1, kind: o.kind ?? 'sightseeing', title: o.title ?? `予定${id}`, startsLocal: allDay ? o.date ?? DATE : at(start),
    endsLocal: o.end === undefined ? null : allDay ? o.end : at(o.end), tz: o.tz ?? 'Asia/Tokyo', endsTz: o.endsTz ?? null, allDay,
    placeId: null, memo: '', createdAt: STAMP, updatedAt: STAMP, deletedAt: o.deletedAt ?? null, seq,
  };
}
const reminder = (id, trigger, o = {}) => ({
  id, tripId: o.tripId ?? 1, target: o.target ?? { type: 'none' }, title: o.title ?? `通知${id}`, trigger, enabled: o.enabled ?? true, doneAt: o.doneAt ?? null,
  createdAt: STAMP, updatedAt: STAMP, deletedAt: o.deletedAt ?? null,
});
const at = (time, o = {}) => reminder(o.id ?? `r${time}`, { kind: 'absolute', atLocal: `${o.date ?? DATE}T${time}`, tz: o.tz ?? 'Asia/Tokyo' }, o);

function input(o = {}) {
  const tripId = 'tripId' in o ? o.tripId : 1;
  return {
    access: o.access ?? 'full',
    loadStatus: o.loadStatus ?? { status: 'ok' },
    deleteIncomplete: false,
    saveUnknown: o.saveUnknown ?? false,
    state: { places: [], events: o.events ?? [], reminders: o.reminders ?? [], listItems: [], notes: [], attachments: [] },
    tripId,
    trip: o.trip ?? dayFlowTrip(tripId, o.ended ?? false),
    today: { date: DATE, tz: o.tz ?? 'Asia/Tokyo' },
    now: dayFlowNow(Date.parse('2026-12-08T00:00:00+09:00')),
    endedTrips: o.endedTrips ?? { status: 'ready', ids: new Set() },
    date: o.date ?? DATE,
  };
}
const flow = (o) => buildScheduleDayFlow(input(o));
/** 流れを短い文字にする */
const shape = (f) => f.timeline.map((x) => {
  if (x.kind === 'event') return x.event.id;
  if (x.kind === 'reminder') return `R ${x.local.slice(11)} ${x.id}`;
  return `G ${x.times === null ? '-' : `${x.times.from.slice(11)}-${x.times.to.slice(11)}`} ${x.minutes}${x.endAssumed ? ' 仮' : ''}`;
});
const ids = (list) => list.map((e) => e.id);

test('並び：続いている予定・終日・時刻の流れ（予定は絶対時刻の順、空きとリマインダーを挟む）', () => {
  const events = [
    ev('b', '14:00', { end: '15:00' }), ev('all', null), ev('a', '09:00', { end: '10:00' }),
    ev('cont', '2026-12-07T22:00', { end: '01:00' }),
  ];
  const f = flow({ events, reminders: [at('11:30', { id: 'x' })] });
  assert.deepEqual(ids(f.continuing), ['cont']);
  assert.deepEqual(ids(f.allDay), ['all']);
  assert.deepEqual(shape(f), ['G 01:00-09:00 480', 'a', 'G 10:00-14:00 240', 'R 11:30 x', 'b']);
  assert.equal(f.tz, 'Asia/Tokyo');
  assert.equal(f.remindersFailed, false);
});

test('同じ時刻は リマインダー → 予定 → 空き。同じ時刻の予定どうし・リマインダーどうしは元の順のまま', () => {
  // 09:00 に終わる → 空きの始まりは 09:00。09:00 のリマインダーと長さ 0 の予定は空きより先
  const events = [ev('a', '08:00', { end: '09:00' }), ev('z', '11:00', { end: '12:00' })];
  assert.deepEqual(shape(flow({ events, reminders: [at('09:00', { id: 'r' })] })), ['a', 'R 09:00 r', 'G 09:00-11:00 120', 'z']);
  assert.deepEqual(shape(flow({ events, reminders: [at('08:00', { id: 'r' }), at('08:00', { id: 's' })] })), ['R 08:00 r', 'R 08:00 s', 'a', 'G 09:00-11:00 120', 'z']);
  // 09:00 ちょうどの長さ 0 の予定は、09:00 から始まる空きより先
  assert.deepEqual(shape(flow({ events: [...events, ev('zero', '09:00', { end: '09:00' })] })), ['a', 'zero', 'G 09:00-11:00 120', 'z']);
  const same = [ev('p2', '10:00', { title: 'B' }), ev('p1', '10:00', { title: 'A' })];
  assert.deepEqual(shape(flow({ events: same })), ['p1', 'p2']);
});

test('空き：59 分は出さない・60 分は出す。最初の予定の前と最後の予定の後は空きと言わない', () => {
  assert.equal(DAY_GAP_MIN_MINUTES, 60);
  const day = (next) => shape(flow({ events: [ev('a', '09:00', { end: '10:00' }), ev('b', next, { end: '20:00' })] }));
  assert.deepEqual(day('10:59'), ['a', 'b']);
  assert.deepEqual(day('11:00'), ['a', 'G 10:00-11:00 60', 'b']);
  assert.deepEqual(shape(flow({ events: [ev('only', '12:00', { end: '13:00' })] })), ['only']);
});

test('空き：終わりの無い予定の後は仮の 1 時間から（印を付ける）。壊れた終わりの時刻帯があっても落ちない', () => {
  const events = [ev('a', '09:00'), ev('b', '12:00')];
  assert.deepEqual(shape(flow({ events })), ['a', 'G 10:00-12:00 120 仮', 'b']);
  const broken = [ev('a', '09:00', { end: '08:00', endsTz: 'Not/AZone' }), ev('b', '12:00')];
  assert.deepEqual(shape(flow({ events: broken })), ['a', 'G 10:00-12:00 120 仮', 'b']);
});

test('空き：前の終わりと次の始まりの時刻帯が違う時は時刻を出さない（長さは絶対時刻）。同じなら、その時刻帯の時刻', () => {
  // 東京 10:00 に終わる → バンコク 10:00（東京 12:00）
  const events = [ev('a', '09:00', { end: '10:00' }), ev('b', '10:00', { tz: 'Asia/Bangkok' })];
  assert.deepEqual(shape(flow({ events })), ['a', 'G - 120', 'b']);
  // 終わりの時刻帯が次の予定と同じ（到着した先の予定）：到着地の時刻
  const flight = [ev('f', '09:00', { end: '11:00', endsTz: 'Asia/Bangkok', kind: 'transport' }), ev('b', '13:00', { tz: 'Asia/Bangkok' })];
  assert.deepEqual(shape(flow({ events: flight })), ['f', 'G 11:00-13:00 120', 'b']);
});

test('日をまたぐ予定：前の日から続く移動は空きの前の予定になる。連泊は空きの計算に入らない', () => {
  const overnight = [ev('n', '2026-12-07T23:00', { end: '07:00', kind: 'transport' }), ev('a', '10:00')];
  assert.deepEqual(shape(flow({ events: overnight })), ['G 07:00-10:00 180', 'a']);
  const hotel = [ev('h', '2026-12-07T15:00', { end: '2026-12-09T10:00' }), ev('a', '09:00', { end: '10:00' }), ev('b', '12:00')];
  const f = flow({ events: hotel });
  assert.deepEqual(ids(f.continuing), ['h']);
  assert.deepEqual(shape(f), ['a', 'G 10:00-12:00 120', 'b']);
  // その日に始まる連泊は、時刻の流れに 1 行で出る（空きは数えない）
  const checkIn = [ev('a', '09:00', { end: '10:00' }), ev('h', '15:00', { end: '2026-12-10T10:00' })];
  assert.deepEqual(shape(flow({ events: checkIn })), ['a', 'h']);
});

test('時刻帯が読めない予定は落とさず最後に置く', () => {
  const events = [ev('bad', '01:00', { tz: 'Not/AZone' }), ev('a', '09:00')];
  assert.deepEqual(shape(flow({ events })), ['a', 'bad']);
});

test('リマインダー：その日の分だけを、それぞれの時刻帯の日と時刻で。予定の前の指定も。無効・完了・消した物は出さない', () => {
  const events = [ev('a', '12:00')];
  const reminders = [
    reminder('rel', { kind: 'relative', offsetMinutes: 30 }, { target: { type: 'event', eventId: 'a' }, title: '出発' }),
    at('08:00', { id: 'off', enabled: false }), at('08:00', { id: 'done', doneAt: STAMP }), at('08:00', { id: 'del', deletedAt: STAMP }),
    at('08:00', { id: 'other', date: '2026-12-09' }),
    // ニューヨークの 12/8 08:00 ＝ 東京の 12/8 22:00。並びは実際の時刻の順。12/7 20:00（東京の 12/8 10:00）は 12/7 の日
    reminder('ny', { kind: 'absolute', atLocal: '2026-12-08T08:00', tz: 'America/New_York' }),
    reminder('ny7', { kind: 'absolute', atLocal: '2026-12-07T20:00', tz: 'America/New_York' }),
  ];
  const f = flow({ events, reminders });
  assert.deepEqual(shape(f), ['R 11:30 rel', 'a', 'R 08:00 ny']);
  assert.equal(f.timeline[0].title, '出発');
  assert.deepEqual(shape(flow({ events, reminders, date: '2026-12-07' })), ['R 20:00 ny7']);
});

test('リマインダーの状態：閲覧のみ・終了・0 件・一覧の読み込み中は何も出さない。読めない（保存が不明・一覧の失敗）は failed', () => {
  const base = { events: [ev('a', '12:00')], reminders: [at('08:00', { id: 'r' })] };
  const quiet = [
    { access: 'read_only' }, { ended: true }, { endedTrips: { status: 'loading' } }, { reminders: [] },
  ];
  for (const o of quiet) {
    const f = flow({ ...base, ...o });
    assert.deepEqual(shape(f), ['a'], JSON.stringify(o));
    assert.equal(f.remindersFailed, false, JSON.stringify(o));
  }
  for (const o of [{ saveUnknown: true }, { endedTrips: { status: 'failed' } }]) {
    const f = flow({ ...base, ...o });
    assert.deepEqual(shape(f), ['a'], JSON.stringify(o));
    assert.equal(f.remindersFailed, true, JSON.stringify(o));
  }
});

test('予定が無くリマインダーだけの日は、リマインダーだけの流れになる', () => {
  const f = flow({ events: [ev('a', '12:00', { date: '2026-12-20' })], reminders: [at('08:00', { id: 'r' })] });
  assert.deepEqual([ids(f.continuing), ids(f.allDay), shape(f)], [[], [], ['R 08:00 r']]);
});

test('ほかの旅行の予定・リマインダー、消した予定は混ざらない', () => {
  const events = [ev('a', '09:00', { end: '10:00' }), ev('o', '11:00', { tripId: 2 }), ev('oa', null, { tripId: 2 }), ev('d', '11:00', { deletedAt: STAMP }), ev('b', '13:00')];
  const f = flow({ events, reminders: [at('08:00', { id: 'other', tripId: 2 })] });
  assert.deepEqual([ids(f.allDay), shape(f)], [[], ['a', 'G 10:00-13:00 180', 'b']]);
});

test('終了した旅行：予定と空きは出る。閲覧のみでも出る', () => {
  const events = [ev('a', '09:00', { end: '10:00' }), ev('b', '12:00')];
  for (const o of [{ ended: true }, { access: 'read_only' }]) assert.deepEqual(shape(flow({ events, ...o })), ['a', 'G 10:00-12:00 120', 'b']);
});

test('要約が開けない時は null：権利が無い・公開前・読み込み中・止まっている・旅行が無い・読めない日付', () => {
  const events = [ev('a', '09:00')];
  for (const o of [
    { access: 'upsell' }, { access: 'hidden' }, { loadStatus: { status: 'loading' } }, { loadStatus: { status: 'blocked', reason: 'invalid' } },
    { tripId: null }, { date: '2101-13-40' },
  ]) assert.equal(flow({ events, ...o }), null, JSON.stringify(o));
});

test('旅行の行を 2 欄だけにしても、要約は全部の欄を持つ行の時と同じ（終了の印も）', () => {
  const events = [ev('a', '09:00', { end: '10:00' }), ev('b', '12:00')];
  const reminders = [at('08:00', { id: 'r' })];
  for (const ended of [false, true]) {
    const row = {
      id: 1, name: '旅', budget_jpy: 100, started_at: DATE, ended_at: DATE, archived_at: ended ? '2026-12-01T00:00:00.000Z' : null,
    };
    const full = buildDayDigest(input({ events, reminders, trip: { status: 'ready', tripId: 1, row } }));
    const slim = buildDayDigest(input({ events, reminders, ended }));
    assert.equal(slim.kind, 'ready');
    assert.equal(slim.ended, ended);
    assert.deepEqual(slim, full);
  }
  assert.deepEqual(dayFlowTrip(null, false), { status: 'idle' });
});

test('リマインダーの日：予定に付いた物は予定の、付いていない物は自分の時刻帯（どちらもリマインダーの画面と同じ日・時刻）', async () => {
  const { reminderFireView } = await import('./reminders-screen-core.ts');
  const events = [ev('hnl', '18:00', { tz: 'Pacific/Honolulu' })];
  const attached = reminder('d', { kind: 'relative', offsetMinutes: 30 }, { target: { type: 'event', eventId: 'hnl' } });
  // 東京の 12/9 12:30（ホノルルの 12/8 17:30）
  const free = at('12:30', { id: 'f', date: '2026-12-09' });
  // 出発前に入れた、行き先の時刻のリマインダー（東京の 12/9 12:30）
  const away = at('17:30', { id: 'w', tz: 'Pacific/Honolulu' });
  const view = reminderFireView({ events, listItems: [] }, attached);
  assert.deepEqual([view.date, view.time], [DATE, '17:30']);
  const reminders = [attached, free, away];
  const items = (date) => flow({ events, reminders, date }).timeline.filter((x) => x.kind === 'reminder').map((x) => [x.id, x.local, x.tz]);
  assert.deepEqual(items(DATE), [['d', `${DATE}T17:30`, 'Pacific/Honolulu'], ['w', `${DATE}T17:30`, 'Pacific/Honolulu']]);
  assert.deepEqual(items('2026-12-09'), [['f', '2026-12-09T12:30', 'Asia/Tokyo']]);
});
