/**
 * H-X56 E3：予定の画面の「途中の日・終わりの日」（`schedule-nav-core.ts` と、画面を偽の部品で実行した結果）。設計 §4-2・§4-3・§6。
 * 期待の日・文字は、この中に独立に書く。画面は `schedule-screen-harness.mjs` で描く（言語は日本語・端末の時刻帯は東京）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { findAll, mountScreen, readSource, summarize } from './schedule-screen-harness.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const N = await import('./schedule-nav-core.ts');
const { groupEventsByDay } = await import('./trip-events-core.ts');

const SRC = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));

/** 予定 1 件。`start`・`end` は `YYYY-MM-DD`（終日）か `YYYY-MM-DDTHH:MM` */
function ev(id, start, end, o = {}) {
  return {
    id, tripId: 1, kind: 'sightseeing', title: id, startsLocal: start, endsLocal: end, tz: 'Asia/Tokyo', allDay: !start.includes('T'),
    placeId: null, memo: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null, ...o,
  };
}
const tokyo = (iso) => Date.parse(`${iso}+09:00`);
const scene = (events, o = {}) => ({
  access: o.access ?? 'full', blocked: null, status: 'ready', deviceTz: 'Asia/Tokyo', nowMs: o.nowMs ?? tokyo('2026-11-01T10:00:00'),
  activeTrip: { id: 1, name: '旅', started_at: o.start ?? null, ended_at: o.end ?? null }, params: o.params ?? {}, data: { events, places: [] },
});
const draw = (state) => mountScreen(SRC, state).render();
const view = (state) => summarize(draw(state));
const chips = (v) => v.chips.map((c) => c.label);
const selected = (v) => v.chips.filter((c) => c.selected).map((c) => c.label);
const titles = (section) => section.rows.map((r) => r.title);
const notices = (tree) => findAll(tree, 'Notice').map((n) => n.children.join(''));
const dayList = (events, range = null) => N.scheduleDayList(groupEventsByDay(events, 1), range);

const HOTEL = ev('ホテル', '2026-12-20', '2026-12-22', { kind: 'lodging' });
const STAY = ev('宿', '2026-12-20T15:00', '2026-12-22T11:00', { kind: 'lodging' });

// ─── 日の並び ─────────────────────────────────────────────────────────────────────

test('日の並び：終日は最後の日まで・時刻ありは終わりの日まで・00:00 終わりはその日を足さない', () => {
  assert.deepEqual(dayList([HOTEL]), ['2026-12-20', '2026-12-21', '2026-12-22']);
  assert.deepEqual(dayList([STAY]), ['2026-12-20', '2026-12-21', '2026-12-22']);
  assert.deepEqual(dayList([ev('夜', '2026-12-20T20:00', '2026-12-22T00:00')]), ['2026-12-20', '2026-12-21']);
  assert.deepEqual(dayList([ev('夜', '2026-12-20T20:00', '2026-12-21T00:00')]), ['2026-12-20']);
  assert.deepEqual(dayList([ev('夜', '2026-12-20T20:00', '2026-12-21T00:01')]), ['2026-12-20', '2026-12-21']);
});

test('日の並び：終わりが無い・同じ日・逆順・読めない値・前の日に着く便は、日を足さない', () => {
  for (const end of [null, '2026-12-20T23:00', '2026-12-18T10:00', 'x', 'zzzz-zz-zzT10:00', '2026-12-99T10:00']) {
    assert.deepEqual(dayList([ev('a', '2026-12-20T20:00', end)]), ['2026-12-20'], String(end));
  }
  const back = ev('便', '2026-12-20T01:00', '2026-12-19T10:00', { tz: 'Asia/Tokyo', endsTz: 'Pacific/Honolulu', kind: 'transport' });
  assert.deepEqual(dayList([back]), ['2026-12-20']);
});

test('日の並び：始まりの日から 60 日までは全部の日・61 日以上は最後の日だけ', () => {
  const sixty = dayList([ev('長', '2026-01-01', '2026-03-01')]); // 1/1〜3/1＝60 日
  assert.equal(sixty.length, 60);
  assert.deepEqual(dayList([ev('長', '2026-01-01', '2026-03-02')]), ['2026-01-01', '2026-03-02']);
  assert.deepEqual(dayList([ev('打ち間違い', '2026-01-01', '9999-12-31')]), ['2026-01-01', '9999-12-31']);
  assert.deepEqual(dayList([ev('長', '2026-01-01T10:00', '2026-03-03T00:00')]), ['2026-01-01', '2026-03-02'], '00:00 終わりは前の日が最後');
});

test('日の並び：旅行の日程の日と重ねても重複しない・別の旅行と削除済みの予定は足さない', () => {
  assert.deepEqual(dayList([HOTEL], { startDate: '2026-12-21', endDate: '2026-12-23' }), ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
  assert.deepEqual(dayList([{ ...HOTEL, tripId: 2 }, { ...STAY, deletedAt: '2026-12-01T00:00:00.000Z' }]), []);
});

// ─── 画面：途中の日・終わりの日 ─────────────────────────────────────────────────────

test('途中の日・終わりの日：続いている予定が出て、「この日の予定はありません」は出ない。始まりの日と「すべて」は今までの行だけ', () => {
  for (const date of ['2026-12-21', '2026-12-22']) {
    const tree = draw(scene([HOTEL], { params: { date } }));
    const v = summarize(tree);
    assert.equal(v.sections.length, 1, date);
    assert.deepEqual(titles(v.sections[0]), ['12/22まで　ホテル'], date);
    assert.deepEqual(v.sections[0].note, ['続いている予定'], date);
    assert.deepEqual(v.emptyState, []);
  }
  const first = view(scene([HOTEL], { params: { date: '2026-12-20' } }));
  assert.deepEqual(titles(first.sections[0]), ['終日（12/22まで）　ホテル']);
  assert.equal(first.sections[0].rows.length, 1);
  assert.deepEqual(first.sections[0].note, []);
  const all = view(scene([HOTEL]));
  assert.deepEqual(selected(all), ['すべて']);
  assert.equal(all.sections.length, 1);
  assert.equal(all.sections[0].rows.length, 1, '「すべて」では 1 回だけ');
  assert.deepEqual(all.sections[0].note, []);
});

test('時刻あり 2 泊：途中の日は「12/22まで」・終わりの日は「11:00まで」。行を押すと同じ予定の編集へ・目立たせる印は始まりの日の行だけ', () => {
  const middle = view(scene([STAY], { params: { date: '2026-12-21' } }));
  assert.deepEqual(titles(middle.sections[0]), ['12/22まで　宿']);
  const last = view(scene([STAY], { params: { date: '2026-12-22' } }));
  assert.deepEqual(titles(last.sections[0]), ['11:00まで　宿']);
  const m = mountScreen(SRC, scene([STAY], { params: { date: '2026-12-22' } }));
  findAll(m.render(), 'LinkRow')[0].props.onPress();
  assert.deepEqual(m.pushes, [{ pathname: '/proplus/event-edit', params: { id: '宿' } }]);
  assert.equal(view(scene([STAY], { params: { event: '宿' } })).highlighted.length, 1);
  const linked = mountScreen(SRC, scene([STAY], { params: { event: '宿' } }));
  linked.render();
  const tree = linked.render();
  findAll(tree, 'Chip').find((c) => c.props.label.startsWith('12月21日')).props.onPress();
  assert.deepEqual(summarize(linked.render()).highlighted, []);
});

test('夜行便・時刻帯が違う便：終わりの日に「まで」と地名が出る', () => {
  const night = ev('夜行バス', '2026-12-20T22:00', '2026-12-21T06:30', { kind: 'transport' });
  assert.deepEqual(titles(view(scene([night], { params: { date: '2026-12-21' } })).sections[0]), ['06:30まで　夜行バス']);
  const flight = ev('便', '2026-12-20T23:00', '2026-12-21T05:00', { kind: 'transport', endsTz: 'Asia/Bangkok' });
  const v = view(scene([flight], { params: { date: '2026-12-21' } }));
  assert.deepEqual(titles(v.sections[0]), ['05:00（Bangkok）まで　便']);
  assert.ok(v.sections[0].rows[0].sub.includes('Bangkok'), v.sections[0].rows[0].sub);
});

test('その日に始まる予定もある日：続いている予定が先・その日の予定が後', () => {
  const v = view(scene([STAY, ev('朝食', '2026-12-21T08:00', null)], { params: { date: '2026-12-21' } }));
  assert.equal(v.sections.length, 1);
  assert.deepEqual(v.sections[0].rows.map((r) => r.title.split('　')[1]), ['宿', '朝食']);
});

test('別の旅行・削除済みの予定は「続いている予定」に出ない。門が閉じている時は続きを出さない', () => {
  const other = { ...HOTEL, id: 'x', title: 'x', tripId: 2 };
  const dead = { ...HOTEL, id: 'y', title: 'y', deletedAt: '2026-12-01T00:00:00.000Z' };
  const v = view(scene([other, dead, ev('朝', '2026-12-21T08:00', null)], { params: { date: '2026-12-21' } }));
  assert.equal(v.sections[0].rows.length, 1);
  assert.deepEqual(v.sections[0].note, []);
  const closed = view(scene([HOTEL, STAY], { access: 'hidden', params: { date: '2026-12-21' } }));
  assert.deepEqual(closed.chips, []);
  assert.equal(closed.sections.length, 1);
  assert.equal(closed.sections[0].rows.length, 2);
  assert.deepEqual(closed.sections[0].note, []);
});

test('buildScheduleView の continuing：日を選んだ時だけ。続きだけの日は予定が空の 1 件・空の日は emptyDay', () => {
  const days = groupEventsByDay([HOTEL], 1);
  const build = (o) => N.buildScheduleView({
    open: true, days, events: [HOTEL], tripId: 1, range: { startDate: '2026-12-20', endDate: '2026-12-23' }, rawDate: undefined, rawEvent: undefined, today: null, picked: null, ...o,
  });
  assert.deepEqual(build({}).continuing, []);
  const mid = build({ rawDate: '2026-12-21' });
  assert.deepEqual(mid.continuing.map((e) => e.id), ['ホテル']);
  assert.deepEqual(mid.visibleDays, [{ date: '2026-12-21', events: [] }]);
  assert.equal(mid.emptyDay, null);
  const empty = build({ rawDate: '2026-12-23' });
  assert.deepEqual([empty.continuing, empty.visibleDays, empty.emptyDay], [[], [], '2026-12-23']);
  assert.deepEqual(build({ open: false, rawDate: '2026-12-21' }).continuing, []);
});

// ─── 今日 ────────────────────────────────────────────────────────────────────────

test('連泊の途中の日は、自動で今日を選ばない（今日に始まる予定がある時だけ）', () => {
  const at = { nowMs: tokyo('2026-12-21T10:00:00') };
  const v = view(scene([STAY], at));
  assert.deepEqual(selected(v), ['すべて']);
  assert.ok(chips(v).some((c) => c.startsWith('12月21日')));
  assert.ok(selected(view(scene([STAY, ev('朝食', '2026-12-21T08:00', null)], at)))[0].startsWith('12月21日'));
});

test('tripTimeZone：終わりの時刻帯が違う予定は、終わりの瞬間の近くで到着地の時刻帯', () => {
  const flight = ev('便', '2026-12-20T10:00', '2026-12-20T06:00', { kind: 'transport', endsTz: 'Pacific/Honolulu' }); // 到着は 12/21 01:00（東京）
  const at = (nowMs, events) => N.tripTimeZone({ events, tripId: 1, nowMs, deviceTz: 'Europe/London' });
  assert.equal(at(tokyo('2026-12-20T10:00:00'), [flight]), 'Asia/Tokyo');
  assert.equal(at(tokyo('2026-12-20T17:30:00'), [flight]), 'Asia/Tokyo', '同じ距離は始まりの側');
  assert.equal(at(tokyo('2026-12-20T17:31:00'), [flight]), 'Pacific/Honolulu');
  assert.equal(at(tokyo('2026-12-22T00:00:00'), [flight]), 'Pacific/Honolulu');
  // endsTz が無い・始まりと同じ・終日・壊れた終わりは、始まりだけを比べる
  const other = ev('b', '2026-12-25T10:00', null, { tz: 'Europe/Paris' });
  for (const o of [{}, { endsTz: null }, { endsTz: 'Asia/Tokyo' }]) {
    assert.equal(at(tokyo('2026-12-24T00:00:00'), [ev('a', '2026-12-20T10:00', '2026-12-24T10:00', o), other]), 'Europe/Paris');
  }
  for (const o of [{ endsTz: 'Bad/Zone' }, { endsTz: 'Asia/Bangkok', endsLocal: 'x' }, { endsTz: 'Asia/Bangkok', endsLocal: '2026-12-01T00:00' }]) {
    assert.equal(at(tokyo('2026-12-24T00:00:00'), [ev('a', '2026-12-20T10:00', '2026-12-24T10:00', o), other]), 'Europe/Paris', JSON.stringify(o));
  }
  // 逆順の終わりは、その瞬間が今に一番近くても使わない
  assert.equal(at(tokyo('2026-12-01T00:00:00'), [ev('a', '2026-12-20T10:00', '2026-12-01T00:00', { endsTz: 'Asia/Bangkok' }), other]), 'Asia/Tokyo');
});

// ─── 重なりの注意と時刻帯の補足 ───────────────────────────────────────────────────

const overlapRows = (v) => v.sections.flatMap((s) => s.rows).filter((r) => r.sub.includes('時間が重なっています')).map((r) => r.title.split('　')[1]).sort();

test('重なり：長い滞在が片方だけの組は出さない（件数も行の印も）。両方・どちらでもない組は出す', () => {
  const tour = ev('見学', '2026-12-20T16:00', '2026-12-20T18:00');
  const one = draw(scene([STAY, tour]));
  assert.deepEqual(notices(one), []);
  assert.deepEqual(overlapRows(summarize(one)), []);
  const dinner = ev('食事', '2026-12-20T17:00', '2026-12-20T19:00');
  const some = draw(scene([STAY, tour, dinner]));
  assert.equal(notices(some).length, 1);
  assert.ok(notices(some)[0].includes('1'));
  assert.deepEqual(overlapRows(summarize(some)), ['見学', '食事'].sort());
  const two = draw(scene([STAY, ev('宿2', '2026-12-21T15:00', '2026-12-23T11:00', { kind: 'lodging' })]));
  assert.equal(notices(two).length, 1);
  assert.deepEqual(overlapRows(summarize(two)), ['宿', '宿2'].sort());
  assert.deepEqual(N.scheduleOverlaps(groupEventsByDay([STAY, tour, dinner], 1)).map(([a, b]) => [a.id, b.id]), [['見学', '食事']]);
});

test('行の時刻帯の補足：終わりの時刻帯が違う予定は 2 つの地名・それ以外は今まで通り', () => {
  const flight = ev('便', '2026-12-20T23:00', '2026-12-21T05:00', { kind: 'transport', endsTz: 'Asia/Bangkok' });
  const paris = ev('観光', '2026-12-20T09:00', null, { tz: 'Europe/Paris' });
  const [p, f] = view(scene([flight, paris], { params: { date: '2026-12-20' } })).sections[0].rows;
  assert.ok(f.sub.includes('Tokyo') && f.sub.includes('Bangkok'), f.sub);
  assert.ok(p.sub.includes('Paris') && !p.sub.includes('Bangkok'), p.sub);
});
