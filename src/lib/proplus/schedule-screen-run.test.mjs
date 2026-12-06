/**
 * 予定の画面を偽の部品で**実行して**確かめる（`schedule-screen-harness.mjs`）。単位 8（検品の指摘）：
 *  - 旅行中で今日に予定が無く params も無い時、描く一覧は変更前（8360130）と同じ（「この日の予定はありません」だけにならない）
 *  - 日の並び（矢印・チップ）を出す条件・画面から core へ渡す値（旅行の日程）・時計を読み直す動き・「今日」の時刻帯
 *  - 門が閉じている時は、params の有無・内容によらず変更前と同じ一覧で、日の並び・印・導線は出ない
 * 変更前の画面は `schedule-screen-8360130.fixture.txt`（8360130 の `schedule.tsx` の写し）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findAll, mountScreen, readSource, summarize } from './schedule-screen-harness.mjs';

const NEW_SRC = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));
const OLD_SRC = readSource(new URL('./schedule-screen-8360130.fixture.txt', import.meta.url));

let seq = 0;
function ev(date, time, o = {}) {
  seq += 1;
  const allDay = time === null;
  return {
    id: o.id ?? `ev-${seq}`, tripId: o.tripId ?? 1, kind: o.kind ?? 'sightseeing', title: o.title ?? `予定-${o.id ?? seq}`,
    startsLocal: allDay ? date : `${date}T${time}`, endsLocal: null, tz: o.tz ?? 'Asia/Tokyo', allDay,
    placeId: o.placeId ?? null, memo: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null,
  };
}
const place = (id, o = {}) => ({
  id, name: `場所${id}`, lat: 'lat' in o ? o.lat : 35.1, lng: 'lng' in o ? o.lng : 139.1, coordSource: 'manual', applePlaceId: null, memo: '',
  tripId: 'tripId' in o ? o.tripId : 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null,
});
/** 東京の壁時計 → UTC のミリ秒 */
const tokyo = (iso) => Date.parse(`${iso}+09:00`);

function scene(o = {}) {
  return {
    access: o.access ?? 'full',
    blocked: o.blocked ?? null,
    deviceTz: o.deviceTz ?? 'Asia/Tokyo',
    nowMs: o.nowMs ?? tokyo('2026-12-08T10:00:00'),
    activeTrip: 'activeTrip' in o ? o.activeTrip : { id: 1, name: '旅', started_at: o.start ?? null, ended_at: o.end ?? null },
    params: o.params ?? {},
    data: { events: o.events ?? [], places: o.places ?? [] },
  };
}
const draw = (src, state) => mountScreen(src, state).render();
const view = (state) => summarize(draw(NEW_SRC, state));
const old = (state) => summarize(draw(OLD_SRC, state));

// ─── 検品者の再現（中-1） ─────────────────────────────────────────────────────────

test('旅行中（日程 12/5〜12/8・今日 12/8）で今日に予定が無く params も無い：変更前と同じ一覧（全部の日）。「すべて」が選ばれ、空の日の案内だけにならない', () => {
  const s = scene({ start: '2026-12-05T00:00:00', end: '2026-12-08T00:00:00', events: [ev('2026-12-05', '10:00'), ev('2026-12-06', '10:00', { id: 'b' }), ev('2026-12-06', null, { id: 'c' })] });
  const v = view(s);
  assert.deepEqual(v.sections, old(s).sections, '描く一覧は変更前と同じ');
  assert.equal(v.sections.length, 2);
  assert.deepEqual(v.sections.map((x) => x.rows.length), [1, 2]);
  assert.equal(v.sections.some((x) => x.note.length > 0), false, '「この日の予定はありません」を出さない');
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['すべて']);
  // 日の並びは日程の 4 日＋すべて
  assert.equal(v.chips.length, 5);
});

test('今日に予定が 1 件以上ある時だけ、最初から今日を選ぶ（その日の予定だけ）', () => {
  const s = scene({ start: '2026-12-05T00:00:00', end: '2026-12-08T00:00:00', events: [ev('2026-12-05', '10:00'), ev('2026-12-08', '09:00', { id: 'today1' }), ev('2026-12-08', '12:00', { id: 'today2' })] });
  const v = view(s);
  assert.equal(v.sections.length, 1);
  assert.equal(v.sections[0].heading, '12月8日（火）');
  assert.equal(v.sections[0].rows.length, 2);
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月8日（火）']);
  // その日の行は、変更前の同じ日の行と同じ
  const oldDay = old(s).sections.find((x) => x.heading === '12月8日（火）');
  assert.deepEqual(v.sections[0], oldDay);
});

test('外から `date` で日を指定された時は、その日に予定が無くてもその日を見せる（今日に予定が無くても）', () => {
  const s = scene({ start: '2026-12-05T00:00:00', end: '2026-12-08T00:00:00', params: { date: '2026-12-07' }, events: [ev('2026-12-05', '10:00')] });
  const v = view(s);
  assert.equal(v.sections.length, 1);
  assert.equal(v.sections[0].heading, '12月7日（月）');
  assert.deepEqual(v.sections[0].rows, []);
  assert.equal(v.sections[0].note.length, 1);
});

test('変更前と同じ一覧：params なし・今日の位置（日程の内・外・予定あり・なし）・日程あり/なしの 300 通り（今日に予定が無い時は全部が一致、ある時はその日の節が一致）', () => {
  let s0 = 20261204;
  const rnd = () => { s0 = (s0 * 1664525 + 1013904223) % 4294967296; return s0 / 4294967296; };
  let sawAll = 0;
  let sawDay = 0;
  for (let i = 0; i < 300; i += 1) {
    const events = [];
    const n = Math.floor(rnd() * 10);
    for (let k = 0; k < n; k += 1) {
      const date = `2026-12-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}`;
      events.push(ev(date, rnd() < 0.25 ? null : `${String(Math.floor(rnd() * 24)).padStart(2, '0')}:${rnd() < 0.5 ? '00' : '30'}`, {
        tripId: rnd() < 0.85 ? 1 : 2, deletedAt: rnd() < 0.1 ? '2026-12-02T00:00:00.000Z' : null, placeId: rnd() < 0.3 ? 'p1' : null, id: `r${i}-${k}`,
      }));
    }
    const day = 1 + Math.floor(rnd() * 14);
    const s = scene({
      events, places: [place('p1')], nowMs: tokyo(`2026-12-${String(day).padStart(2, '0')}T${String(Math.floor(rnd() * 24)).padStart(2, '0')}:15:00`),
      start: rnd() < 0.6 ? '2026-12-03T00:00:00' : null, end: rnd() < 0.6 ? '2026-12-09T00:00:00' : null,
    });
    const v = view(s);
    const o = old(s);
    const todayHeading = v.chips.find((c) => c.selected)?.label;
    if (todayHeading === undefined || todayHeading === 'すべて') {
      sawAll += 1;
      assert.deepEqual(v.sections, o.sections, `#${i}`);
      assert.deepEqual(v.emptyState, o.emptyState, `#${i}`);
    } else {
      sawDay += 1;
      assert.equal(v.sections.length, 1, `#${i}`);
      assert.deepEqual(v.sections[0], o.sections.find((x) => x.heading === v.sections[0].heading), `#${i}`);
      assert.ok(v.sections[0].rows.length > 0, `#${i}: 予定の無い日を、params なしで最初から選ばない`);
    }
  }
  assert.ok(sawAll > 30 && sawDay > 30, `${sawAll}/${sawDay}`);
});

// ─── 門 ──────────────────────────────────────────────────────────────────────────

test('門が閉じている時（Pro+ でない・読み込み停止）：params が何でも、変更前と同じ一覧で、日の並び・矢印・目立たせる印・地図への導線は出ない', () => {
  const events = [ev('2026-12-05', '10:00', { id: 'a', placeId: 'p1' }), ev('2026-12-08', '10:00', { id: 'b' })];
  const paramsList = [{}, { date: '2026-12-05' }, { event: 'a' }, { date: '2026-12-08', event: 'b' }, { date: ['x'], event: ['a'] }];
  let n = 0;
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const blocked of [null, 'invalid', 'newer_version']) {
      for (const params of paramsList) {
        const s = scene({ access, blocked, params, events, places: [place('p1')], start: '2026-12-05T00:00:00', end: '2026-12-08T00:00:00' });
        const v = view(s);
        const closed = !(access === 'full' || access === 'read_only') || blocked !== null;
        n += 1;
        if (closed) {
          assert.deepEqual(v.sections, old(s).sections, `${access}/${blocked}/${JSON.stringify(params)}`);
          assert.deepEqual([v.chips, v.steps, v.highlighted, v.mapLinks], [[], [], [], 0], `${access}/${blocked}/${JSON.stringify(params)}`);
        } else {
          assert.ok(v.chips.length > 0);
        }
      }
    }
  }
  assert.equal(n, 60);
});

test('日の並びを出す条件：旅行があるだけでは出さない（日の並びが空＝門が閉じている・予定も日程も無い時は、「すべて」だけのチップも押せない矢印も出さない）', () => {
  // 門が閉じていて旅行がある
  for (const access of ['hidden', 'upsell']) {
    const v = view(scene({ access, events: [ev('2026-12-05', '10:00')], start: '2026-12-05T00:00:00', end: '2026-12-08T00:00:00' }));
    assert.deepEqual([v.chips, v.steps], [[], []], access);
  }
  assert.deepEqual([view(scene({ blocked: 'invalid', events: [ev('2026-12-05', '10:00')] })).chips, view(scene({ blocked: 'invalid', events: [ev('2026-12-05', '10:00')] })).steps], [[], []]);
  // 門は開いているが予定も日程も無い
  const empty = view(scene({}));
  assert.deepEqual([empty.chips, empty.steps], [[], []]);
  assert.equal(empty.emptyState.length, 1);
  // 旅行が無い
  const none = view(scene({ activeTrip: null, events: [ev('2026-12-05', '10:00')] }));
  assert.deepEqual([none.chips, none.steps], [[], []]);
  // 予定がある時は出る
  const some = view(scene({ events: [ev('2026-12-05', '10:00')] }));
  assert.equal(some.chips.length, 2);
  assert.equal(some.steps.length, 2);
});

test('画面から core へ渡す値：旅行の日程が日の並びに入る（予定が無くても日程の日が並ぶ）。日程が無ければ入らない。旅行が変われば別の旅行の日程は入らない', () => {
  const withRange = view(scene({ start: '2026-12-05T00:00:00', end: '2026-12-07T00:00:00' }));
  assert.deepEqual(withRange.chips.map((c) => c.label), ['すべて', '12月5日（土）', '12月6日（日）', '12月7日（月）']);
  assert.deepEqual(view(scene({ start: null, end: null })).chips, []);
  // 61 日以上の旅行は日程を並べず、予定のある日だけ
  const long = view(scene({ start: '2026-10-01T00:00:00', end: '2026-12-31T00:00:00', events: [ev('2026-11-15', '10:00')] }));
  assert.deepEqual(long.chips.map((c) => c.label), ['すべて', '11月15日（日）']);
  // 予定の旅行・日程の外の予定
  const outside = view(scene({ start: '2026-12-05T00:00:00', end: '2026-12-05T00:00:00', events: [ev('2026-12-01', '10:00')] }));
  assert.deepEqual(outside.chips.map((c) => c.label), ['すべて', '12月1日（火）', '12月5日（土）']);
});

test('外から `event` で開く：その予定の日が選ばれ、その行だけが目立つ。別の旅行・消された予定の id は無視。導線は core の値を push する', () => {
  const events = [ev('2026-12-05', '10:00', { id: 'a', placeId: 'p1', title: 'A' }), ev('2026-12-06', '10:00', { id: 'b' }), ev('2026-12-06', '11:00', { id: 'x', tripId: 2 }), ev('2026-12-06', '12:00', { id: 'd', deletedAt: '2026-12-02T00:00:00.000Z' })];
  const s = scene({ events, places: [place('p1'), place('p2', { lat: null, lng: null })], params: { event: 'a', date: '2026-12-06' }, start: '2026-12-05T00:00:00', end: '2026-12-08T00:00:00' });
  const m = mountScreen(NEW_SRC, s);
  const tree = m.render();
  const v = summarize(tree);
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月5日（土）']);
  assert.equal(v.highlighted.length, 1);
  assert.equal(v.mapLinks, 1);
  const rows = findAll(tree, 'LinkRow');
  assert.equal(rows[0].props.accessibilityLabel.endsWith('選択中の予定'), true);
  rows[0].props.onPress();
  rows[0].props.action.onPress();
  assert.deepEqual(m.pushes, [{ pathname: '/proplus/event-edit', params: { id: 'a' } }, { pathname: '/proplus/map', params: { place: 'p1' } }]);
  for (const bad of ['x', 'd', 'nope', ' a']) {
    const v2 = view({ ...s, params: { event: bad } });
    assert.deepEqual(v2.highlighted, [], bad);
  }
});

// ─── 時計（旅行の時刻帯・画面に戻って来た時） ─────────────────────────────────────────

test('今日の時刻帯：今の時刻に一番近い予定の時刻帯（作った順ではない）。端末の時刻帯でも最後の予定の時刻帯でもない', () => {
  // 今 = 2026-12-04T01:30Z。ニューヨークは 12/3 20:30（予定 12/3 20:00 NY が直近）・東京は 12/4 10:30
  const nowMs = Date.parse('2026-12-04T01:30:00Z');
  const near = ev('2026-12-03', '20:00', { id: 'near', tz: 'America/New_York' });
  const far = ev('2026-12-20', '10:00', { id: 'far', tz: 'Asia/Tokyo' });
  const tokyoDay = ev('2026-12-04', '10:00', { id: 'tokyoday', tz: 'America/New_York' });
  for (const order of [[near, tokyoDay, far], [far, tokyoDay, near]]) {
    const v = view(scene({ nowMs, events: order, deviceTz: 'Asia/Tokyo' }));
    // 今日（NY の 12/3）に予定がある → 12/3 を選ぶ（最後の予定が far でも・端末が東京でも）
    assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月3日（木）']);
  }
});

test('時計：画面に戻って来た時（useFocusEffect）に読み直す。日付が変わると今日が変わる。利用者が自分で選んだ日は変えない。タイマーは使わない', () => {
  const events = [ev('2026-12-03', '10:00'), ev('2026-12-04', '10:00'), ev('2026-12-05', '10:00')];
  const s = scene({ events, nowMs: tokyo('2026-12-03T23:00:00') });
  const m = mountScreen(NEW_SRC, s);
  let v = summarize(m.render());
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月3日（木）']);
  assert.equal(m.focusCount, 1);
  // 開いたまま日付が変わっても、描き直しだけでは変わらない（戻って来た時に読む）
  s.nowMs = tokyo('2026-12-04T00:30:00');
  v = summarize(m.render());
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月3日（木）']);
  // 画面に戻って来た → 今日が 12/4 になる
  v = summarize(m.focus());
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月4日（金）']);
  // 利用者が 12/3 を選ぶ → その後に日付が変わって戻って来ても、選びは変わらない
  const tree = m.render();
  findAll(tree, 'Chip').find((c) => c.props.label === '12月3日（木）').props.onPress();
  v = summarize(m.render());
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月3日（木）']);
  s.nowMs = tokyo('2026-12-05T09:00:00');
  v = summarize(m.focus());
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月3日（木）']);
  // 「すべて」を選んだ後も同じ
  findAll(m.render(), 'Chip').find((c) => c.props.label === 'すべて').props.onPress();
  s.nowMs = tokyo('2026-12-04T09:00:00');
  v = summarize(m.focus());
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['すべて']);
});

test('時計を読む場所：開いた時（useState の初期値）と画面に戻って来た時（useFocusEffect）の 2 か所だけ。タイマーは無い', () => {
  assert.equal((NEW_SRC.match(/Date\.now\(\)/g) ?? []).length, 2);
  assert.ok(NEW_SRC.includes('useState(() => Date.now())'));
  assert.ok(/useFocusEffect\(useCallback\(\(\) => \{ setNowMs\(Date\.now\(\)\); \}, \[\]\)\);/.test(NEW_SRC));
  assert.equal(/setInterval|setTimeout|requestAnimationFrame|AppState/.test(NEW_SRC), false);
});

test('リンクで入り直した時（params が変わった時）は、前に自分で選んだ日を使わず、新しい params に従う。同じ params の間は選びを保つ', () => {
  const events = [ev('2026-12-03', '10:00', { id: 'a' }), ev('2026-12-05', '10:00', { id: 'b' }), ev('2026-12-07', '10:00', { id: 'c' })];
  const s = scene({ events, params: { date: '2026-12-03' }, nowMs: tokyo('2026-12-20T10:00:00') });
  const m = mountScreen(NEW_SRC, s);
  const sel = (tree) => summarize(tree).chips.filter((c) => c.selected).map((c) => c.label);
  assert.deepEqual(sel(m.render()), ['12月3日（木）']);
  findAll(m.render(), 'Chip').find((c) => c.props.label === '12月5日（土）').props.onPress();
  assert.deepEqual(sel(m.render()), ['12月5日（土）'], '同じ params の間は選びを保つ');
  s.params = { date: '2026-12-07' };
  assert.deepEqual(sel(m.render()), ['12月7日（月）'], '新しい params に従う');
  s.params = { event: 'b' };
  assert.deepEqual(sel(m.render()), ['12月5日（土）']);
});

// ─── H-X28 3-A：使用中の旅行が無い時は、共通の案内（NoTripGuide）を出す。ある時は出さない。旅行は選ばない ──────────────────────

test('旅行が無い（activeTrip が null）時だけ、共通の案内 NoTripGuide を描く。旅行がある時は描かない。旧い「旅行を選ぶ・作る」の1ボタンは描かない', () => {
  const none = draw(NEW_SRC, scene({ activeTrip: null, events: [ev('2026-12-05', '10:00')] }));
  assert.equal(findAll(none, 'NoTripGuide').length, 1, '旅行が無い：案内は1つ');
  assert.equal(findAll(none, 'SecondaryButton').length, 0, '画面が直接ボタンを描かない（道は部品の中＝core の値）');
  for (const access of ['full', 'read_only']) assert.equal(findAll(draw(NEW_SRC, scene({ access, activeTrip: null })), 'NoTripGuide').length, 1, access);
  const some = draw(NEW_SRC, scene({ events: [ev('2026-12-05', '10:00')] }));
  assert.equal(findAll(some, 'NoTripGuide').length, 0, '旅行がある：案内を出さない');
  // 画面は旅行を選ばない：案内を出しても router へ push しない（押された時の道は部品が持つ）
  const m = mountScreen(NEW_SRC, scene({ activeTrip: null }));
  m.render();
  assert.deepEqual(m.pushes, []);
});
