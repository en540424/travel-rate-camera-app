/** 買い物カレンダーの印の芯（旅行の期間の帯・予定の件数・予定の行の行き先） */
import { deepEqual, equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./calendar-marks-core.ts');
const { buildMonthGrid } = await import('./locale-date-core.ts');
const { groupEventsByDay } = await import('../lib/proplus/trip-events-core.ts');
const { buildScheduleView } = await import('../lib/proplus/schedule-nav-core.ts');

const trip = (id, started_at, ended_at, extra = {}) => ({ id, started_at, ended_at, created_at: `2026-01-0${id} 00:00:00`, ...extra });
const june = (fw = 0) => buildMonthGrid(2026, 6, fw);
const bands = (trips, active = null, cells = june()) => C.calendarBands(cells, trips, active);
const days = (map) => [...map.keys()];
const d = (n) => `2026-06-${String(n).padStart(2, '0')}`;
/** 日 → 開始の丸・終了の丸・右へ続く（1 なら真） */
const shape = (b) => [b.roundStart, b.roundEnd, b.bridgeRight].map(Number).join('');

test('期間の日だけを塗り、本当の開始と終了だけ丸める。週の端は四角で、右の隙間を埋めない', () => {
  // 2026-06-01 は月曜。日曜始まりの行は 6/6（土）で切れる
  const m = bands([trip(1, d(4), d(9))]);
  deepEqual(days(m), [4, 5, 6, 7, 8, 9].map(d));
  deepEqual([...m.values()].map(shape), ['101', '001', '000', '001', '001', '010']);
  // 月曜始まりなら、切れ目は 6/7（日）の右
  const mon = bands([trip(1, d(4), d(9))], null, june(1));
  deepEqual([...mon.values()].map(shape), ['101', '001', '001', '000', '001', '010']);
});

test('1 日だけの旅行は両端を丸める。時刻の付いた日付も日で数える', () => {
  deepEqual([...bands([trip(1, d(10), d(10))]).values()].map(shape), ['110']);
  deepEqual(days(bands([trip(1, `${d(10)} 09:00:00`, `${d(11)}T00:00:00Z`)])), [d(10), d(11)]);
});

test('月またぎ：表示中の月の升だけを塗り、月の端は丸めない。はみ出しの升は塗らない', () => {
  const m = bands([trip(1, '2026-05-30', d(2)), trip(2, d(29), '2026-07-03')]);
  deepEqual(days(m), [d(1), d(2), d(29), d(30)]);
  deepEqual([...m.values()].map(shape), ['001', '010', '101', '000']);
});

test('うるう日', () => {
  const m = C.calendarBands(buildMonthGrid(2028, 2, 0), [trip(1, '2028-02-28', '2028-02-29')], null);
  deepEqual(days(m), ['2028-02-28', '2028-02-29']);
  equal(C.tripSpan(trip(1, '2026-02-29', '2026-03-01')), null);
});

test('片方だけ・開始が終了より後・形の崩れた日付は塗らない', () => {
  for (const [a, b] of [[d(1), null], [null, d(1)], [null, null], [d(5), d(4)], ['2026-6-1', d(4)], [d(1), '2026-06-31'], ['abc', 'abd'], [`${d(1)}x`, d(2)]]) {
    equal(bands([trip(1, a, b)]).size, 0, `${a} ${b}`);
    equal(C.tripSpan(trip(1, a, b)), null, `${a} ${b}`);
  }
});

test('重なる日：使用中の旅行が先、次に新しい旅行（終了した旅行も塗る）。切れた端は丸めない', () => {
  const old = trip(1, d(8), d(12), { archived_at: '2026-06-13 00:00:00' });
  const young = trip(2, d(10), d(11));
  const own = (m) => [...m.values()].map((b) => b.trip.id);
  deepEqual(own(bands([old, young])), [1, 1, 2, 2, 1]);
  deepEqual([...bands([old, young]).values()].map(shape), ['101', '000', '101', '010', '010']);
  deepEqual(own(bands([old, young], 1)), [1, 1, 1, 1, 1]);
  // 同じ作成日時は id の大きい方
  deepEqual(own(bands([trip(3, d(1), d(1), { created_at: 'x' }), trip(4, d(1), d(1), { created_at: 'x' })])), [4]);
});

test('凡例の色の旅行：使用中が塗られていればそれ、無ければ最初に塗った旅行、塗りが無ければ null', () => {
  const m = bands([trip(1, d(1), d(2)), trip(2, d(20), d(21))]);
  equal(C.legendTrip(m, 2).id, 2);
  equal(C.legendTrip(m, 9).id, 1);
  equal(C.legendTrip(bands([]), 1), null);
});

const event = (id, tripId, startsLocal, endsLocal = null, extra = {}) => ({
  id, tripId, kind: 'sightseeing', title: id, startsLocal, endsLocal, tz: 'Asia/Tokyo', allDay: startsLocal.length === 10, deletedAt: null, ...extra,
});

test('予定の件数は、しおりの日ごとの画面（始まる予定＋続いている予定）を旅行ごとに足した数と同じ', () => {
  const events = [
    event('hotel', 1, `${d(10)}T15:00`, `${d(13)}T10:00`),
    event('midnight', 1, `${d(10)}T22:00`, `${d(11)}T00:00`),
    event('allday', 2, d(11), d(12)),
    event('walk', 2, `${d(11)}T09:00`),
    event('gone', 1, `${d(11)}T09:00`, null, { deletedAt: 'x' }),
    event('before', 1, '2026-05-31T23:00', `${d(1)}T02:00`),
  ];
  const keys = june().filter((c) => c.inMonth).map((c) => c.dateKey);
  const plans = C.planTripIdsByDay(events, keys);
  for (const date of keys) {
    const shown = [1, 2].reduce((sum, tripId) => {
      const view = buildScheduleView({
        open: true, days: groupEventsByDay(events, tripId), events, tripId, range: null, rawDate: date, rawEvent: undefined, today: null, picked: null,
      });
      return sum + (view.selection.kind === 'day' ? view.visibleDays.flatMap((x) => x.events).length + view.continuing.length : 0);
    }, 0);
    equal(plans.get(date)?.length ?? 0, shown, date);
  }
  deepEqual([plans.get(d(1)).length, plans.get(d(10)).length, plans.get(d(11)).length, plans.get(d(12)).length, plans.get(d(13)).length], [1, 2, 3, 2, 1]);
  equal(plans.has(d(14)), false);
});

test('予定の行：旅行ごとに 1 行・件数はその旅行の分だけ。使用中の旅行が先で日付だけ、ほかの旅行は新しい順で tripId を足す', () => {
  const trips = [trip(1, null, null), trip(2, null, null), trip(3, null, null)];
  const rows = (ids, active) => C.planDayRows(d(1), ids, trips, active).map((r) => [r.tripId, r.trip?.id ?? null, r.count, r.params]);
  deepEqual(rows([2, 1, 2], 1), [[1, 1, 1, { date: d(1) }], [2, 2, 2, { date: d(1), tripId: '2' }]]);
  deepEqual(rows([1, 2], 3), [[2, 2, 1, { date: d(1), tripId: '2' }], [1, 1, 1, { date: d(1), tripId: '1' }]]);
  deepEqual(rows([1], null), [[1, 1, 1, { date: d(1), tripId: '1' }]]);
  deepEqual(rows([7, 7], 3), [[7, null, 2, { date: d(1), tripId: '7' }]]);
  deepEqual(rows([], 1), []);
});
