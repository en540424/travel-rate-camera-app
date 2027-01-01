/**
 * 予定の画面を偽の部品で**実行して**確かめる（`schedule-screen-harness.mjs`）。単位 8（検品の指摘）：
 *  - 旅行中で今日に予定が無く params も無い時、描く一覧は変更前（8360130）と同じ（「この日の予定はありません」だけにならない）
 *  - 日の並び（矢印・チップ）を出す条件・画面から core へ渡す値（旅行の日程）・時計を読み直す動き・「今日」の時刻帯
 *  - 門が閉じている時は、params の有無・内容によらず変更前と同じ一覧で、日の並び・印・導線は出ない
 * 単位 8 の検品の直し（2026-12-06）：
 *  - 中1 地図の部品：場所の指定（center）で開いた後に現在地（here）が取れたら、両方が入る範囲（部品を実行して `initialRegion` を見る）
 *  - 中2 「今日」の時刻帯は memo（同じ状態で何度描いても 1 回・予定／旅行／時計の変化では求め直す。端末の時刻帯は時計を読み直した時に読む。ハーネスの `useMemo` は依存を見る）
 *  - 小1 自動の選び（今日／すべて）は旅行と今日の組ごとに 1 回だけ。予定が増減しても動かさない・読み込みが済む前は決めない・日付が変わったら決め直してそのチップへ送る
 *  - 小2 背景から前面に戻った時（AppState の active）に時計を読み直す。購読は外れる
 * 変更前の画面は `schedule-screen-8360130.fixture.txt`（8360130 の `schedule.tsx` の写し）。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { findAll, loadMapCanvas, mountScreen, readSource, summarize } from './schedule-screen-harness.mjs';

const NEW_SRC = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));
const dayFlowCore = await import('./schedule-day-flow-core.ts');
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
    status: o.status ?? 'ready', // 保存の読み込み（'ready' 以外は読み込み中）
    deviceTz: o.deviceTz ?? 'Asia/Tokyo',
    nowMs: o.nowMs ?? tokyo('2026-12-08T10:00:00'),
    activeTrip: 'activeTrip' in o ? o.activeTrip : { id: 1, name: '旅', started_at: o.start ?? null, ended_at: o.end ?? null },
    params: o.params ?? {},
    data: { events: o.events ?? [], places: o.places ?? [], ...(o.attachments ? { attachments: o.attachments } : {}) },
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
  // 期待の変更の理由（PP-02 の日ごとの流れ）：日を選んだ時は、行の間に空きの文が足される。見出し・行・案内は変更前と同じ
  const oldDay = old(s).sections.find((x) => x.heading === '12月8日（火）');
  assert.deepEqual({ ...v.sections[0], gaps: [] }, oldDay);
  assert.equal(v.sections[0].gaps.length, 1);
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
      // 期待の変更の理由（PP-02）：日を選んだ時は空きの文が足される。行は絶対時刻の順（この試験はすべて東京なので今までの順と同じ）
      assert.deepEqual({ ...v.sections[0], gaps: [] }, o.sections.find((x) => x.heading === v.sections[0].heading), `#${i}`);
      assert.ok(v.sections[0].rows.length > 0, `#${i}: 予定の無い日を、params なしで最初から選ばない`);
      // 検品の小3(a)：日が選ばれた時、選ばれた日は「今日」。この試験の予定の時刻帯・端末はすべて東京なので、今日は東京の `2026-12-DD`（独立に求める）
      const weekday = '日月火水木金土'[new Date(Date.UTC(2026, 11, day)).getUTCDay()];
      assert.equal(todayHeading, `12月${day}日（${weekday}）`, `#${i}: 選ばれた日が今日`);
      assert.equal(v.sections[0].heading, todayHeading, `#${i}`);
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
        // 期待の変更：権利もデータも無い人（読めている）には案内だけ（一覧も出さない。権限の表の `upsell`）
        if (access === 'upsell' && blocked === null) {
          assert.deepEqual([v.sections, v.chips, v.steps, v.highlighted, v.mapLinks], [[], [], [], [], 0], `${access}/${JSON.stringify(params)}`);
        } else if (closed) {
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
  // 期待の変更の理由（PP-02）：時計の読み直しと、終了した旅行の一覧の読み取り（日ごとの流れのリマインダー）の 2 つ
  assert.equal(m.focusCount, 2);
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

test('時計を読む場所：開いた時（useState の初期値）・画面に戻って来た時（useFocusEffect）・背景から前面に戻った時（AppState の active）の 3 か所だけ。タイマーは無い', () => {
  // 期待の変更の理由（2026-12-06 の検品・小2）：以前は 2 か所で AppState を禁じていた。AppState の形は schedule-nav-screens.test.mjs（構文木）が固定する
  assert.equal((NEW_SRC.match(/Date\.now\(\)/g) ?? []).length, 3);
  assert.ok(NEW_SRC.includes('useState(() => Date.now())'));
  assert.ok(/useFocusEffect\(useCallback\(\(\) => \{ setNowMs\(Date\.now\(\)\); \}, \[\]\)\);/.test(NEW_SRC));
  assert.ok(NEW_SRC.includes("AppState.addEventListener('change', (next) => { if (next === 'active') setNowMs(Date.now()); })"));
  assert.equal(/setInterval|setTimeout|requestAnimationFrame/.test(NEW_SRC), false);
});

test('背景から前面に戻った時（AppState の change が active）に時計を読み直す。background・inactive では読まない。購読は 1 つで、画面を閉じると外れる。自分で選んだ日は変えない（検品の小2）', () => {
  const events = [ev('2026-12-03', '10:00'), ev('2026-12-04', '10:00'), ev('2026-12-05', '10:00')];
  const s = scene({ events, nowMs: tokyo('2026-12-03T23:00:00') });
  const m = mountScreen(NEW_SRC, s);
  const sel = (tree) => summarize(tree).chips.filter((c) => c.selected).map((c) => c.label);
  assert.deepEqual(sel(m.render()), ['12月3日（木）']);
  assert.equal(m.appState.active, 1, '購読は 1 つ');
  // 開いたまま日付が変わる（アプリは背景）
  s.nowMs = tokyo('2026-12-04T00:30:00');
  for (const next of ['background', 'inactive']) {
    m.appState.emit(next);
    assert.deepEqual(sel(m.render()), ['12月3日（木）'], `${next} では読まない`);
  }
  m.appState.emit('active');
  assert.deepEqual(sel(m.render()), ['12月4日（金）'], '前面に戻った時に今日が読み直される');
  // 描き直しを重ねても、購読は増えない・外れない
  for (let i = 0; i < 3; i += 1) m.render();
  assert.equal(m.appState.active, 1);
  // 自分で日を選んだ後は、日付が変わって前面に戻っても選びは変わらない
  findAll(m.render(), 'Chip').find((c) => c.props.label === '12月3日（木）').props.onPress();
  assert.deepEqual(sel(m.render()), ['12月3日（木）']);
  s.nowMs = tokyo('2026-12-05T08:00:00');
  m.appState.emit('active');
  assert.deepEqual(sel(m.render()), ['12月3日（木）']);
  // 画面を閉じると購読が外れる（外した購読には配られない）
  m.unmount();
  assert.equal(m.appState.active, 0);
  m.appState.emit('active');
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

// ─── 検品の中2：「今日」の時刻帯は memo ─────────────────────────────────────────────

const selected = (tree) => summarize(tree).chips.filter((c) => c.selected).map((c) => c.label);

test('今日（tripTimeZone）は memo：同じ状態で何度描いても 1 回（予定が 300 件でも）。予定・旅行・時計のどれかが変わった時だけ求め直す（端末の時刻帯はその時に読む）', () => {
  const events = Array.from({ length: 300 }, (_, i) => ev(`2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, '10:00', { id: `m${i}` }));
  const s = scene({ events, nowMs: tokyo('2026-12-08T10:00:00') });
  const m = mountScreen(NEW_SRC, s);
  for (let i = 0; i < 4; i += 1) m.render();
  assert.equal(m.calls.tripTimeZone.length, 1, '同じ状態の描き直しでは求め直さない');
  // 利用者が日を選ぶ（別の state の変化）でも求め直さない
  findAll(m.render(), 'Chip').find((c) => c.props.label === 'すべて').props.onPress();
  m.render();
  assert.equal(m.calls.tripTimeZone.length, 1);
  // 予定（新しい配列）が変わった
  s.data = { events: [...events], places: [] };
  m.render();
  assert.equal(m.calls.tripTimeZone.length, 2, '予定');
  m.render();
  assert.equal(m.calls.tripTimeZone.length, 2);
  // 時計が変わった（画面に戻って来て読み直した）
  s.nowMs = tokyo('2026-12-09T10:00:00');
  m.focus();
  assert.equal(m.calls.tripTimeZone.length, 3, '時計');
  // 端末の時刻帯が変わった：時計を読み直した時（画面に戻って来た・前面に戻った）に読み直す。
  // 期待の変更の理由（U8 の確認の検品・中A）：端末の時刻帯は memo の中で読む（描画の直下の読み取りは、React Compiler を通すと最初の 1 回だけになり、古いままだった）
  s.deviceTz = 'America/New_York';
  s.nowMs = tokyo('2026-12-09T10:01:00');
  m.focus();
  assert.equal(m.calls.tripTimeZone.length, 4, '端末の時刻帯');
  assert.equal(m.calls.tripTimeZone[3].deviceTz, 'America/New_York');
  // 旅行（別のオブジェクト）が変わった
  s.activeTrip = { ...s.activeTrip, id: 2 };
  m.render();
  assert.equal(m.calls.tripTimeZone.length, 5, '旅行');
  assert.equal(m.calls.tripTimeZone[4].tripId, 2);
  m.render();
  assert.equal(m.calls.tripTimeZone.length, 5);
});

test('今日の memo の依存（結果で確かめる）：予定の組・端末の時刻帯・旅行が変わった時、古い「今日」を使わない', () => {
  const nowMs = Date.parse('2026-12-04T01:30:00Z'); // 東京 12/4 10:30・ニューヨーク 12/3 20:30
  const A = ev('2026-12-04', '10:00', { id: 'A', tz: 'Asia/Tokyo' }); // 今に一番近い（東京）
  const C = ev('2026-12-03', '10:00', { id: 'C', tz: 'Asia/Tokyo' });
  const B = ev('2026-12-03', '20:15', { id: 'B', tz: 'America/New_York' }); // A より近い（15 分）
  // 予定：ニューヨークの予定が増えると、今日の時刻帯がニューヨークへ変わり、今日が 12/3 になる
  {
    const s = scene({ events: [A, C], nowMs });
    const m = mountScreen(NEW_SRC, s);
    assert.deepEqual(selected(m.render()), ['12月4日（金）']);
    s.data = { events: [A, C, B], places: [] };
    assert.deepEqual(selected(m.render()), ['12月3日（木）']);
  }
  // 端末の時刻帯：時刻帯が読めない予定だけの旅行は、今日を端末の時刻帯で決める
  {
    const E1 = ev('2026-12-03', '22:00', { id: 'E1', tz: 'Not/AZone' });
    const E2 = ev('2026-12-04', '09:00', { id: 'E2', tz: 'Not/AZone' });
    const t0 = Date.parse('2026-12-03T20:00:00Z'); // 東京 12/4 05:00・ニューヨーク 12/3 15:00
    const s = scene({ events: [E1, E2], nowMs: t0, deviceTz: 'Asia/Tokyo' });
    const m = mountScreen(NEW_SRC, s);
    assert.deepEqual(selected(m.render()), ['12月4日（金）']);
    s.deviceTz = 'America/New_York';
    s.nowMs = t0 + 60_000;
    m.focus();
    assert.deepEqual(selected(m.render()), ['12月3日（木）']);
  }
  // 旅行：別の旅行は、その旅行の予定の時刻帯で今日を決める
  {
    const B2 = ev('2026-12-03', '20:15', { id: 'B2', tz: 'America/New_York', tripId: 2 });
    const F2 = ev('2026-12-04', '10:00', { id: 'F2', tz: 'Asia/Tokyo', tripId: 2 });
    const s = scene({ events: [A, C, B2, F2], nowMs });
    const m = mountScreen(NEW_SRC, s);
    assert.deepEqual(selected(m.render()), ['12月4日（金）']);
    s.activeTrip = { id: 2, name: '旅2', started_at: null, ended_at: null };
    assert.deepEqual(selected(m.render()), ['12月3日（木）']);
  }
});

// ─── 検品の小1：自動の選びは旅行と今日の組ごとに 1 回だけ ───────────────────────────────

const RANGE = { start: '2026-12-05T00:00:00', end: '2026-12-10T00:00:00' };

test('自動の選び：旅行と今日の組ごとに 1 回だけ決める。予定が増えても減っても、利用者が選ぶまで日は動かない。戻って来ても（同じ日）動かない', () => {
  // 今日（12/8）に予定が無い → すべて。後から今日の予定が増えても動かない
  const s = scene({ ...RANGE, events: [ev('2026-12-06', '10:00', { id: 'a' })], nowMs: tokyo('2026-12-08T10:00:00') });
  const m = mountScreen(NEW_SRC, s);
  assert.deepEqual(selected(m.render()), ['すべて']);
  s.data = { events: [...s.data.events, ev('2026-12-08', '12:00', { id: 't' })], places: [] };
  assert.deepEqual(selected(m.render()), ['すべて'], '予定が増えても動かない');
  assert.deepEqual(selected(m.focus()), ['すべて'], '戻って来ても（同じ日）動かない');
  assert.deepEqual(summarize(m.render()).sections.map((x) => x.rows.length), [1, 1], '「すべて」は今までの一覧（全部の日）');
  // 今日に予定がある → 今日。今日の予定が消えても動かない（日の並びに日程の日として残る＝その日の「予定はありません」）
  const s2 = scene({ ...RANGE, events: [ev('2026-12-08', '12:00', { id: 't' }), ev('2026-12-06', '10:00', { id: 'a' })], nowMs: tokyo('2026-12-08T10:00:00') });
  const m2 = mountScreen(NEW_SRC, s2);
  assert.deepEqual(selected(m2.render()), ['12月8日（火）']);
  s2.data = { events: [ev('2026-12-06', '10:00', { id: 'a' })], places: [] };
  const v = summarize(m2.render());
  assert.deepEqual(v.chips.filter((c) => c.selected).map((c) => c.label), ['12月8日（火）'], '予定が減っても動かない');
  assert.deepEqual(v.sections.map((x) => [x.heading, x.rows.length, x.note.length]), [['12月8日（火）', 0, 1]], 'その日の「この日の予定はありません」');
});

test('自動の選び：日付が変わる（今日が変わる）・旅行を切り替えると新しい組＝決め直す。外から来る値は毎回検査して自動の選びより優先する', () => {
  const t8 = ev('2026-12-08', '12:00', { id: 't8' });
  const t9 = ev('2026-12-09', '12:00', { id: 't9' });
  const s = scene({ ...RANGE, events: [t8, t9], nowMs: tokyo('2026-12-08T10:00:00') });
  const m = mountScreen(NEW_SRC, s);
  assert.deepEqual(selected(m.render()), ['12月8日（火）']);
  assert.deepEqual(selected(m.focus()), ['12月8日（火）']);
  // 日付が変わる → 新しい組：今日 12/9 に予定がある → 12/9
  s.nowMs = tokyo('2026-12-09T09:00:00');
  assert.deepEqual(selected(m.focus()), ['12月9日（水）']);
  // さらに日付が変わる → 12/10 に予定は無い → すべて
  s.nowMs = tokyo('2026-12-10T09:00:00');
  assert.deepEqual(selected(m.focus()), ['すべて']);
  // 旅行を切り替える（旅行 2 は今日 12/10 に予定がある）→ 新しい組：今日
  const s2 = scene({ ...RANGE, events: [ev('2026-12-06', '10:00', { id: 'p1' }), ev('2026-12-10', '10:00', { id: 'q2', tripId: 2 })], nowMs: tokyo('2026-12-10T09:00:00') });
  const m2 = mountScreen(NEW_SRC, s2);
  assert.deepEqual(selected(m2.render()), ['すべて'], '旅行 1：今日に予定が無い');
  s2.activeTrip = { id: 2, name: '旅2', started_at: s2.activeTrip.started_at, ended_at: s2.activeTrip.ended_at };
  assert.deepEqual(selected(m2.render()), ['12月10日（木）'], '旅行 2：今日に予定がある＝決め直す');
  // 外から来る値（date）は覚えた自動の選びより優先する。外す（params が無くなる）と覚えた選びへ戻る
  const s3 = scene({ ...RANGE, events: [t8, t9], nowMs: tokyo('2026-12-08T10:00:00') });
  const m3 = mountScreen(NEW_SRC, s3);
  assert.deepEqual(selected(m3.render()), ['12月8日（火）']);
  s3.params = { date: '2026-12-06' };
  assert.deepEqual(selected(m3.render()), ['12月6日（日）']);
  s3.params = {};
  assert.deepEqual(selected(m3.render()), ['12月8日（火）']);
});

test('自動の選び：保存の読み込みが済む前・門が閉じている間は決めない（空の間に「すべて」で決め打ちしない）。済んだ後の今日を逃さない', () => {
  const nowMs = tokyo('2026-12-08T10:00:00');
  const s = scene({ ...RANGE, status: 'loading', events: [], nowMs });
  const m = mountScreen(NEW_SRC, s);
  assert.deepEqual(selected(m.render()), ['すべて'], '読み込み中は日程の日の並びと「すべて」');
  m.render();
  m.focus();
  // 読み込みが済み、今日の予定が入った → 今日（読み込み中に「すべて」で決め打ちしていない）
  s.status = 'ready';
  s.data = { events: [ev('2026-12-08', '12:00', { id: 't' }), ev('2026-12-06', '10:00', { id: 'a' })], places: [] };
  assert.deepEqual(selected(m.render()), ['12月8日（火）']);
  // 門が閉じている間（読み込みの失敗）も決めない。開いたら今日
  const s2 = scene({ ...RANGE, blocked: 'invalid', status: 'blocked', events: [ev('2026-12-08', '12:00', { id: 't' })], nowMs });
  const m2 = mountScreen(NEW_SRC, s2);
  assert.deepEqual(summarize(m2.render()).chips, []);
  s2.blocked = null;
  s2.status = 'ready';
  assert.deepEqual(selected(m2.render()), ['12月8日（火）']);
  // 旅行が無い間も決めない（旅行が決まったら決める）
  const s3 = scene({ ...RANGE, activeTrip: null, events: [ev('2026-12-08', '12:00', { id: 't' })], nowMs });
  const m3 = mountScreen(NEW_SRC, s3);
  m3.render();
  s3.activeTrip = { id: 1, name: '旅', started_at: RANGE.start, ended_at: RANGE.end };
  assert.deepEqual(selected(m3.render()), ['12月8日（火）']);
});

test('自動で選ばれた日のチップは見える所へ送る：組ごとに 1 回（読み込みが済んだ時・日付が変わった時）。同じ組では送り直さない。利用者が選んだ時は選んだ時だけ送る', () => {
  // チップの外側の View の onLayout を呼んで、位置（左から 0・100・200…）を知らせる。返り値：チップの数
  const layoutAll = (tree) => {
    const wraps = findAll(tree, 'View').filter((v) => v.props.onLayout);
    wraps.forEach((w, i) => w.props.onLayout({ nativeEvent: { layout: { x: i * 100 } } }));
    return wraps.length;
  };
  const nowMs = tokyo('2026-12-08T10:00:00');
  const s = scene({ ...RANGE, status: 'loading', events: [], nowMs });
  const m = mountScreen(NEW_SRC, s);
  assert.equal(layoutAll(m.render()), 7, 'すべて＋12/5〜12/10 の 6 日');
  assert.deepEqual(m.scrolls, [], '読み込み中（自動の選びを決める前）は送らない');
  // 読み込みが済んで今日（12/8＝左から 4 つ目の日＝x 400）が選ばれる → チップの位置は分かっているので effect が送る
  s.status = 'ready';
  s.data = { events: [ev('2026-12-08', '12:00', { id: 't8' }), ev('2026-12-09', '12:00', { id: 't9' })], places: [] };
  m.render();
  assert.deepEqual(m.scrolls, [{ x: 352, animated: false }]);
  for (let i = 0; i < 3; i += 1) m.render();
  assert.deepEqual(m.scrolls, [{ x: 352, animated: false }], '同じ組では送り直さない');
  layoutAll(m.render());
  assert.deepEqual(m.scrolls, [{ x: 352, animated: false }], '送った後にチップの位置を知らされ直しても送り直さない（effect が送った印を残す）');
  // 日付が変わった → 新しい組 → 12/9（x 500）へ
  s.nowMs = tokyo('2026-12-09T09:00:00');
  m.focus();
  assert.deepEqual(m.scrolls, [{ x: 352, animated: false }, { x: 452, animated: false }]);
  m.render();
  assert.equal(m.scrolls.length, 2);
  // 利用者が 12/6（x 200）を選ぶ → 選んだ時に送る（アニメーションあり）。その後の描き直し・日付の変化では送らない
  findAll(m.render(), 'Chip').find((c) => c.props.label === '12月6日（日）').props.onPress();
  assert.deepEqual(m.scrolls[2], { x: 152, animated: true });
  s.nowMs = tokyo('2026-12-10T09:00:00');
  m.focus();
  m.render();
  assert.equal(m.scrolls.length, 3, '利用者が選んだ後は、日付が変わっても送らない');
  // 最初の描き直しの時にチップの位置が分からない場合：位置が分かった時（onLayout）に 1 回だけ送る
  const s2 = scene({ ...RANGE, events: [ev('2026-12-08', '12:00', { id: 't8' })], nowMs });
  const m2 = mountScreen(NEW_SRC, s2);
  const tree = m2.render();
  assert.deepEqual(m2.scrolls, [], '位置が分かる前は送れない');
  layoutAll(tree);
  assert.deepEqual(m2.scrolls, [{ x: 352, animated: false }]);
  layoutAll(m2.render());
  assert.equal(m2.scrolls.length, 1, '位置を知らせ直しても送り直さない');
});

test('自動で選ばれた日のチップの送り：読み込み中に並べた日の並びが、読み込み後に日が増えて右へずれても、正しい位置へ送り直す（effect の古い位置で送りっぱなしにしない）。同じ位置なら送り直さない（検品の小A）', () => {
  // チップの外側の View の onLayout を呼んで、位置（左から 0・100・200…）を知らせる
  const layoutChips = (tree) => {
    const wraps = findAll(tree, 'View').filter((v) => v.props.onLayout);
    wraps.forEach((w, i) => w.props.onLayout({ nativeEvent: { layout: { x: i * 100 } } }));
    return wraps.length;
  };
  const nowMs = tokyo('2026-12-08T10:00:00');
  // 読み込み中：日程（12/5〜12/10）の日だけ並ぶ（すべて＋6 日）。この時 12/8 のチップは左から 5 つ目（x 400）
  const s = scene({ ...RANGE, status: 'loading', events: [], nowMs });
  const m = mountScreen(NEW_SRC, s);
  assert.equal(layoutChips(m.render()), 7);
  assert.deepEqual(m.scrolls, []);
  // 読み込みが済む：日程の開始より前の予定（12/3・12/4）が入り、日の並びが 9 つに増える。今日（12/8）は左から 7 つ目（x 600）へずれる
  s.status = 'ready';
  s.data = { events: [ev('2026-12-03', '10:00', { id: 'e3' }), ev('2026-12-04', '10:00', { id: 'e4' }), ev('2026-12-08', '12:00', { id: 't8' })], places: [] };
  assert.deepEqual(selected(m.render()), ['12月8日（火）']);
  // effect はレイアウトの前に走るので、古い位置（400）で送る。ずれたチップの onLayout が正しい位置（600）を知らせたら、送り直す
  assert.equal(m.scrolls.length >= 1 && m.scrolls[0].x, 352, '（準備）effect は古い位置で一度送る');
  assert.equal(layoutChips(m.render()), 9, 'すべて＋12/3〜12/10 の 8 日');
  assert.deepEqual(m.scrolls[m.scrolls.length - 1], { x: 552, animated: false }, '位置が変わったので正しい位置（600 − 48）へ送り直す');
  const count = m.scrolls.length;
  // 同じ位置を知らされ直しても・描き直しても送り直さない（利用者が自分でスクロールした後に引き戻さない）
  layoutChips(m.render());
  m.render();
  layoutChips(m.render());
  assert.equal(m.scrolls.length, count);
});

// ─── 検品の中1：地図の部品（実行して範囲を見る） ──────────────────────────────────────

test('地図の部品を実行：場所の指定（center）だけならその点のまわり。現在地（here）も取れたら両方が入る範囲。現在地が変わると地図を作り直す。場所の指定が無ければ今までの範囲', () => {
  const MapCanvas = loadMapCanvas(readSource(new URL('../../components/proplus/map-canvas.native.tsx', import.meta.url)));
  const pins = [{ id: 'a', lat: 35.1, lng: 139.1, title: 'A', kind: 'place' }, { id: 'b', lat: 34.6, lng: 135.5, title: 'B', kind: 'place' }];
  const mapView = (props) => findAll(MapCanvas({ pins, ...props }), 'MapView')[0];
  const covers = (r, p) => Math.abs(p.lat - r.latitude) <= r.latitudeDelta / 2 + 1e-9 && Math.abs(p.lng - r.longitude) <= r.longitudeDelta / 2 + 1e-9;
  const center = { lat: 43.06, lng: 141.35 };
  const here = { lat: 35.68, lng: 139.77 };
  const a = mapView({ here: null, center });
  assert.deepEqual(a.props.initialRegion, { latitude: 43.06, longitude: 141.35, latitudeDelta: 0.01, longitudeDelta: 0.01 });
  assert.equal(a.props.showsUserLocation, false);
  const b = mapView({ here, center });
  assert.ok(covers(b.props.initialRegion, center) && covers(b.props.initialRegion, here), '場所と現在地の両方が範囲に入る');
  assert.notDeepEqual(b.props.initialRegion, a.props.initialRegion);
  assert.equal(b.props.showsUserLocation, true);
  assert.notEqual(a.props.key, b.props.key, '現在地が取れたら地図を作り直す（initialRegion は初回しか効かない）');
  assert.notEqual(b.props.key, mapView({ here: { lat: 35.7, lng: 139.8 }, center }).props.key);
  // 場所の指定が無い：全部のピンと現在地が入る範囲（今までと同じ）
  const c = mapView({ here, center: null });
  for (const p of [...pins, here]) assert.ok(covers(c.props.initialRegion, p));
  const d = mapView({ here: null, center: null });
  for (const p of pins) assert.ok(covers(d.props.initialRegion, p));
  // 検品の小B：場所と現在地が日付変更線をはさむ（東京とホノルル）時は、太平洋側の短い範囲（以前は反対側を回る世界全体＝幅 360）。部品が MapKit へ渡す値が地球の外へ出ない
  const tokyo = { lat: 35.68, lng: 139.77 };
  const honolulu = { lat: 21.31, lng: -157.86 };
  const w = mapView({ here: honolulu, center: tokyo }).props.initialRegion;
  assert.ok(Math.abs(w.longitudeDelta - 62.37 * 1.3) < 1e-9 && Math.abs(w.longitude - (139.77 + (-157.86 + 360)) / 2) < 1e-9, JSON.stringify(w));
  // 極の近く：緯度の範囲が ±90 に収まる
  const n = mapView({ here: { lat: -80, lng: 20 }, center: { lat: 85, lng: 10 } }).props.initialRegion;
  assert.ok(n.latitude - n.latitudeDelta / 2 >= -90 && n.latitude + n.latitudeDelta / 2 <= 90 && n.latitudeDelta <= 180, JSON.stringify(n));
});

// ─── U8 の確認の検品・中A：アプリのビルドと同じ React Compiler を通した画面 ────────────────────────
// Expo を上げる時の注意：`@babel/core` と `babel-plugin-react-compiler` は `babel-preset-expo` を通して入る（直接の依存ではない）。置き場所が変わるとここが落ちる

test('React Compiler を通した画面でも、端末の時刻帯を変えて時計を読み直すと「今日」が変わる', () => {
  const require_ = createRequire(import.meta.url);
  const kinds = [];
  const { code } = require_('@babel/core').transformSync(NEW_SRC, {
    filename: 'schedule.tsx', babelrc: false, configFile: false, parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [[require_.resolve('babel-plugin-react-compiler'), { logger: { logEvent: (_file, e) => kinds.push(e.kind) } }]],
  });
  assert.ok(kinds.includes('CompileSuccess'), 'Compiler を通っていない');
  const t0 = Date.parse('2026-12-03T20:00:00Z'); // 東京 12/4 05:00・ニューヨーク 12/3 15:00
  const s = scene({ events: [ev('2026-12-03', '22:00', { tz: 'Not/AZone' }), ev('2026-12-04', '09:00', { tz: 'Not/AZone' })], nowMs: t0, deviceTz: 'Asia/Tokyo' });
  // Compiler の出力が使う覚え書き（描き直しをまたいで残る）は、偽の React の useMemo に持たせる
  s.extendRequire = ({ react }) => ({ 'react/compiler-runtime': { c: (size) => react.useMemo(() => Array(size).fill(Symbol.for('react.memo_cache_sentinel')), []) } });
  const m = mountScreen(code, s);
  assert.deepEqual(selected(m.render()), ['12月4日（金）']);
  s.deviceTz = 'America/New_York';
  s.nowMs = t0 + 60_000;
  m.focus();
  assert.deepEqual(selected(m.render()), ['12月3日（木）']);
});

test('React Compiler を通した画面：選んだ日の流れは、何も変わらない描き直しで計算し直さない（画面の最適化もやめない）', () => {
  const require_ = createRequire(import.meta.url);
  const logged = [];
  const { code } = require_('@babel/core').transformSync(NEW_SRC, {
    filename: 'schedule.tsx', babelrc: false, configFile: false, parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [[require_.resolve('babel-plugin-react-compiler'), { logger: { logEvent: (_file, e) => logged.push(e) } }]],
  });
  assert.deepEqual(logged.filter((e) => e.kind !== 'CompileSuccess').map((e) => e.kind), [], '画面も hook も最適化できている');
  assert.deepEqual(logged.map((e) => e.fnName).sort(), ['ScheduleScreen', 'useDayFlow']);
  let calls = 0;
  const s = scene({ events: [ev('2026-12-08', '12:00')], nowMs: tokyo('2026-12-08T10:00:00') });
  s.requireOverrides = { '@/lib/proplus/schedule-day-flow-core': { ...dayFlowCore, buildScheduleDayFlow: (input) => { calls += 1; return dayFlowCore.buildScheduleDayFlow(input); } } };
  s.extendRequire = ({ react }) => ({ 'react/compiler-runtime': { c: (size) => react.useMemo(() => Array(size).fill(Symbol.for('react.memo_cache_sentinel')), []) } });
  const m = mountScreen(code, s);
  m.render();
  m.render();
  const settled = calls;
  assert.ok(settled > 0);
  m.render();
  m.render();
  m.render();
  assert.equal(calls, settled);
});

// ─── PP-07 U3：予定の行の添付の印 ────────────────────────────────────────────────

let attSeq = 0;
const att = (type, id, over = {}) => ({ id: `att${++attSeq}`, tripId: 1, owner: type === 'trip' ? { type } : { type, id }, kind: 'url', deletedAt: null, ...over });
/** 同じ時刻の 2 件（重なりの印が出る）。`b` は時刻帯が違う（時刻帯の補足が出る） */
const marked = (attachments) => scene({ events: [ev('2026-12-08', '10:00', { id: 'a' }), ev('2026-12-08', '10:00', { id: 'b' }), ev('2026-12-08', '10:00', { id: 'z', tz: 'Europe/Paris' })], attachments });
const noise = [att('trip'), att('event', 'other'), att('note', 'a'), att('listItem', 'a'), att('note', 'linked'), att('event', 'a', { deletedAt: '2026-12-01T00:00:00.000Z' })];

test('PP-07 予定の行：その予定の添付が 0 件なら、紛らわしい添付があっても変更前と 1 文字も違わない', () => {
  const s = scene({ events: [ev('2026-12-10', '10:00', { id: 'a' }), ev('2026-12-11', '11:00', { id: 'b' })], attachments: noise });
  assert.deepEqual(view(s).sections, old(s).sections);
});

test('PP-07 予定の行：件数は重なりの後・時刻帯の補足の前に、その予定の行だけに出る', () => {
  const subs = (attachments) => view(marked(attachments)).sections.flatMap((x) => x.rows).map((r) => r.sub);
  const before = subs(noise);
  const after = subs([...noise, att('event', 'a'), att('event', 'a'), att('event', 'z')]);
  const changed = after.map((sub, i) => (sub === before[i] ? null : sub)).filter((x) => x !== null);
  assert.equal(changed.length, 2, JSON.stringify([before, after]));
  const two = changed.find((x) => x.includes('添付2件'));
  const zoned = changed.find((x) => x.includes('添付1件'));
  assert.ok(two.indexOf('時間が重なっています') < two.indexOf('添付2件'), two);
  assert.ok(zoned.indexOf('添付1件') < zoned.indexOf('Europe/Paris'), zoned);
});

// ─── 配色（設計書 app-colors §5-2） ──────────────────────────────────────────────

const { tripPalette } = await import('../../theme/tokens.ts');

test('帯の点と選んだ日の札は、開いている旅行の色：`tripId` で別の旅行を開いた時と読み込み中に、使用中の旅行の色を出さない', () => {
  const activeTrip = { id: 1, name: '旅', started_at: null, ended_at: null, color: 'sakura' };
  const events = [ev('2026-12-08', '09:00'), ev('2026-12-08', '10:00', { tripId: 7 })];
  const row = (o = {}) => ({ id: 7, name: '京都', ended: false, started_at: null, ended_at: null, ...o });
  const draw = (o) => {
    const tree = mountScreen(NEW_SRC, { ...scene({ activeTrip, events, ...o }), openedRows: o.openedRows }).render();
    return {
      band: findAll(tree, 'FeatureBand').map((n) => [n.props.feature, n.props.trip]),
      tones: [...new Set(findAll(tree, 'Chip').map((c) => c.props.tone?.bg))],
      chips: findAll(tree, 'Chip'),
    };
  };
  const own = draw({});
  assert.deepEqual(own.band, [['schedule', { id: 1, color: 'sakura' }]]);
  assert.deepEqual(own.tones, [tripPalette.sakura.base]);
  assert.deepEqual(own.chips[0].props.tone, { bg: tripPalette.sakura.base, border: tripPalette.sakura.base, fg: '#FFFFFF' });
  const other = draw({ params: { tripId: '7' }, openedRows: { 7: row({ color: 'night' }) } });
  assert.deepEqual(other.band, [['schedule', { id: 7, color: 'night' }]]);
  assert.deepEqual(other.tones, [tripPalette.night.base]);
  // 色の無い旅行は id から決まる色（7 → sea）
  assert.deepEqual(draw({ params: { tripId: '7' }, openedRows: { 7: row() } }).tones, [tripPalette.sea.base]);
  const loading = draw({ params: { tripId: '7' }, openedRows: { 7: 'loading' } });
  assert.deepEqual([loading.band, loading.chips.length], [[], 0]);
});

test('日ごとのカードの日付は見出しのまま（予定の無い日も）', () => {
  for (const o of [{ events: [ev('2026-12-08', '09:00')] }, { events: [ev('2026-12-09', '09:00')], params: { date: '2026-12-08' }, start: '2026-12-07', end: '2026-12-10' }]) {
    const tree = mountScreen(NEW_SRC, scene(o)).render();
    const headers = findAll(tree, 'ThemedText').filter((n) => n.props.accessibilityRole === 'header').map((n) => n.children.join(''));
    assert.deepEqual(headers, ['12月8日（火）'], JSON.stringify(o.params ?? {}));
  }
});
