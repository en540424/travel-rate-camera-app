/**
 * PP-02 予定の画面の「日ごとの流れ」を、画面の本体を偽の部品で実行して確かめる（`schedule-screen-harness.mjs`。`useHubPlusInput` は本物のソース）。
 * 期待の文はこの中に独立に書く（言語は日本語・端末の時刻帯は東京）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { findAll, mountScreen, readSource, summarize, textOf } from './schedule-screen-harness.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);

const SRC = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));
const STAMP = '2026-12-01T00:00:00.000Z';
const DATE = '2026-12-08';
const HEADING = '12月8日（火）';

function ev(id, start, o = {}) {
  const allDay = start === null;
  const at = (v) => (v.includes('-') ? v : `${o.date ?? DATE}T${v}`);
  return {
    id, tripId: o.tripId ?? 1, kind: 'sightseeing', title: `予定${id}`, startsLocal: allDay ? o.date ?? DATE : at(start),
    endsLocal: o.end === undefined ? null : at(o.end), tz: o.tz ?? 'Asia/Tokyo', allDay, placeId: null, memo: '', createdAt: STAMP, updatedAt: STAMP, deletedAt: null,
  };
}
const at = (id, time, o = {}) => ({
  id, tripId: o.tripId ?? 1, target: { type: 'none' }, title: `通知${id}`, trigger: { kind: 'absolute', atLocal: `${o.date ?? DATE}T${time}`, tz: o.tz ?? 'Asia/Tokyo' },
  enabled: true, doneAt: null, createdAt: STAMP, updatedAt: STAMP, deletedAt: null,
});

function scene(o = {}) {
  const s = {
    access: o.access ?? 'full', blocked: o.blocked ?? null, status: 'ready', deviceTz: 'Asia/Tokyo',
    nowMs: o.nowMs ?? Date.parse('2026-12-08T10:00:00+09:00'),
    activeTrip: { id: 1, name: '旅', started_at: o.start ?? null, ended_at: o.end ?? null },
    params: o.params ?? { date: DATE },
    data: { events: o.events ?? [], places: [], reminders: o.reminders ?? [] },
    openedRows: o.openedRows,
    tripReads: 0,
  };
  Object.defineProperty(s, 'trips', { get() { s.tripReads += 1; return o.trips ?? []; } });
  return s;
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
/** 画面を立ち上げ、終了した旅行の一覧の読み取りを待ってから描いた木 */
async function mounted(state) {
  const m = mountScreen(SRC, state);
  m.render();
  await tick();
  return { m, tree: m.render() };
}
/** 日のカードの中を、出てくる順の文にする（行は「行：題｜副」・押せない文はそのまま） */
function cardLines(tree) {
  const out = [];
  const walk = (n) => {
    if (n === null || typeof n !== 'object') return;
    if (n.type === 'LinkRow') { out.push(`行：${n.props.title}｜${n.props.sub}`); return; }
    if (n.type === 'ThemedText') { out.push(textOf(n)); return; }
    for (const c of n.children ?? []) walk(c);
  };
  const cards = findAll(tree, 'SectionCard');
  assert.equal(cards.length, 1);
  walk(cards[0]);
  return out;
}

const FULL_DAY = {
  events: [
    ev('b', '12:00', { end: '13:00' }), ev('all', null), ev('a', '09:00', { end: '10:00' }), ev('c', '17:30'),
    ev('cont', '2026-12-07T22:00', { end: '01:00' }),
  ],
  reminders: [at('r', '12:00')],
};

test('日を選んだ時の並び：続いている予定 → 終日 → 時刻の順に予定・空き・リマインダー', async () => {
  const { tree } = await mounted(scene(FULL_DAY));
  assert.deepEqual(cardLines(tree), [
    HEADING,
    '続いている予定',
    '行：01:00まで　予定cont｜観光',
    '行：終日　予定all｜観光',
    '空き 01:00〜09:00（8時間）',
    '行：09:00〜10:00　予定a｜観光',
    '空き 10:00〜12:00（2時間）',
    '行：12:00　通知r｜リマインダー',
    '行：12:00〜13:00　予定b｜観光',
    '空き 13:00〜17:30（4時間30分）',
    '行：17:30　予定c｜観光',
  ]);
});

test('空きの行は押せない（読み上げは文のまま）。前の予定に終わりが無い時は、仮の 1 時間の注記を足す', async () => {
  const { tree } = await mounted(scene({ events: [ev('a', '09:00'), ev('b', '12:00')] }));
  const gaps = findAll(tree, 'View').filter((v) => v.props.accessible);
  assert.equal(gaps.length, 1);
  assert.deepEqual(findAll(gaps[0], 'ThemedText').map(textOf), ['空き 10:00〜12:00（2時間）', '（前の予定の終わりは仮に1時間）']);
  assert.deepEqual([gaps[0].props.onPress, gaps[0].props.accessibilityLabel, findAll(gaps[0], 'LinkRow').length], [undefined, undefined, 0]);
});

test('時刻帯が違う空きは時刻を出さない', async () => {
  const { tree } = await mounted(scene({ events: [ev('a', '09:00', { end: '10:00' }), ev('b', '10:30', { tz: 'Asia/Bangkok' })] }));
  assert.deepEqual(summarize(tree).sections[0].gaps, ['空き（2時間30分）']);
});

test('12 時間表示：空きの時刻も予定の行と同じ書き方', async () => {
  const s = scene({ events: [ev('a', '09:00', { end: '10:00' }), ev('b', '13:00')] });
  s.requireOverrides = { '@/i18n/region-format': { REGION_FORMAT: { clock: '12h' } } };
  const { tree } = await mounted(s);
  assert.deepEqual(summarize(tree).sections[0].gaps, ['空き 午前10:00〜午後1:00（3時間）']);
});

test('リマインダーの行を押すと、その旅行のリマインダーの画面。経路で開いた旅行は tripId を渡す', async () => {
  const own = await mounted(scene({ events: [ev('a', '12:00')], reminders: [at('r', '08:00')] }));
  findAll(own.tree, 'LinkRow')[0].props.onPress();
  assert.deepEqual(own.m.pushes, [{ pathname: '/proplus/reminders', params: undefined }]);
  const openedRows = { 9: { id: 9, name: '別の旅', ended: false, started_at: null, ended_at: null } };
  const other = await mounted(scene({
    params: { date: DATE, tripId: '9' }, openedRows,
    events: [ev('a', '12:00', { tripId: 9 }), ev('mine', '13:00')], reminders: [at('r', '08:00', { tripId: 9 }), at('mine', '09:00')],
  }));
  assert.deepEqual(cardLines(other.tree), [HEADING, '行：08:00　通知r｜リマインダー', '行：12:00　予定a｜観光']);
  findAll(other.tree, 'LinkRow')[0].props.onPress();
  assert.deepEqual(other.m.pushes, [{ pathname: '/proplus/reminders', params: { tripId: '9' } }]);
});

test('終了した旅行の一覧：読み込み中はリマインダーを出さず、読めたら出す。読めなければ 1 行で知らせる', async () => {
  const state = scene({ events: [ev('a', '12:00')], reminders: [at('r', '08:00')] });
  const m = mountScreen(SRC, state);
  assert.deepEqual(cardLines(m.render()), [HEADING, '行：12:00　予定a｜観光']);
  await tick();
  assert.deepEqual(cardLines(m.render()), [HEADING, '行：08:00　通知r｜リマインダー', '行：12:00　予定a｜観光']);
  assert.equal(state.tripReads, 1);
  const failed = scene({ events: [ev('a', '12:00')], reminders: [at('r', '08:00')], trips: 'failed' });
  assert.deepEqual(cardLines((await mounted(failed)).tree), [HEADING, '行：12:00　予定a｜観光', 'リマインダーを読めませんでした']);
});

test('予定が無くリマインダーだけの日：「この日の予定はありません」の下にリマインダー。読めない時の 1 行も出る', async () => {
  // 日の並びは変えない（リマインダーだけの日は足さない）。旅行の日程の日なので選べる
  const events = [ev('a', '12:00', { date: '2026-12-20' })];
  const range = { start: '2026-12-08', end: '2026-12-09' };
  const { tree } = await mounted(scene({ ...range, events, reminders: [at('r', '08:00')] }));
  assert.deepEqual(cardLines(tree), [HEADING, 'この日の予定はありません', '行：08:00　通知r｜リマインダー']);
  const unknown = scene({ ...range, events, reminders: [at('r', '08:00')] });
  unknown.saveUnknown = true;
  assert.deepEqual(cardLines((await mounted(unknown)).tree), [HEADING, 'この日の予定はありません', 'リマインダーを読めませんでした']);
});

test('閲覧のみ：リマインダーは出さず、終了した旅行の一覧も読まない。空きは出る', async () => {
  const state = scene({ access: 'read_only', events: [ev('a', '09:00', { end: '10:00' }), ev('b', '12:00')], reminders: [at('r', '08:00')] });
  const { tree } = await mounted(state);
  assert.deepEqual(cardLines(tree), [HEADING, '行：09:00〜10:00　予定a｜観光', '空き 10:00〜12:00（2時間）', '行：12:00　予定b｜観光']);
  assert.equal(state.tripReads, 0);
});

test('終了した旅行：予定と空きは出て、リマインダーは出ない', async () => {
  const openedRows = { 9: { id: 9, name: '前の旅', ended: true, started_at: null, ended_at: null } };
  const { tree } = await mounted(scene({
    params: { date: DATE, tripId: '9' }, openedRows,
    events: [ev('a', '09:00', { end: '10:00', tripId: 9 }), ev('b', '12:00', { tripId: 9 })], reminders: [at('r', '08:00', { tripId: 9 })],
  }));
  assert.deepEqual(cardLines(tree), [HEADING, '行：09:00〜10:00　予定a｜観光', '空き 10:00〜12:00（2時間）', '行：12:00　予定b｜観光']);
});

test('画面の「今日」と要約の時刻帯は同じ：端末は東京・旅行はニューヨークの深夜の前後', async () => {
  const ny = { tz: 'America/New_York' };
  const data = { events: [ev('a', '23:30', ny)], reminders: [at('r', '23:45', ny), at('next', '00:15', { ...ny, date: '2026-12-09' })] };
  // ニューヨーク 12/8 23:50（東京は 12/9 13:50）→ 今日は 12/8。12/8 のリマインダーだけ
  const state = scene({ ...data, params: {}, nowMs: Date.parse('2026-12-08T23:50:00-05:00') });
  const { m, tree } = await mounted(state);
  assert.deepEqual(summarize(tree).chips.filter((c) => c.selected).map((c) => c.label), [HEADING]);
  assert.deepEqual(cardLines(tree), [
    HEADING,
    '行：23:30　予定a｜観光・現地時間（America/New_York）',
    '行：23:45　通知r｜リマインダー・現地時間（America/New_York）',
  ]);
  // 日付が変わって戻って来る → 今日は 12/9（予定が無いので「すべて」）。12/9 を選ぶと、その日のリマインダー
  state.nowMs = Date.parse('2026-12-09T00:05:00-05:00');
  assert.deepEqual(summarize(m.focus()).chips.filter((c) => c.selected).map((c) => c.label), ['すべて']);
});

test('日のチップで別の日を選ぶと、流れもその日の物になる', async () => {
  const { m, tree } = await mounted(scene({ events: [ev('a', '09:00'), ev('b', '12:00', { date: '2026-12-09' })] }));
  assert.deepEqual(cardLines(tree), [HEADING, '行：09:00　予定a｜観光']);
  findAll(tree, 'Chip').find((c) => c.props.label === '12月9日（水）').props.onPress();
  assert.deepEqual(cardLines(m.render()), ['12月9日（水）', '行：12:00　予定b｜観光']);
});

test('要約が開けない日（2101 年の予定）は、今までの行をそのまま出す', async () => {
  const events = [ev('a', '09:00', { date: '2101-01-02', end: '10:00' }), ev('b', '12:00', { date: '2101-01-02' })];
  const { tree } = await mounted(scene({ events, params: { date: '2101-01-02' } }));
  assert.equal(findAll(tree, 'SectionCard').length, 1);
  assert.deepEqual(summarize(tree).sections[0].rows.map((r) => r.title), ['09:00〜10:00　予定a', '12:00　予定b']);
  assert.deepEqual(summarize(tree).sections[0].gaps, []);
});

test('「すべて」は今までの一覧（固定の見本）：空きもリマインダーも出さない', async () => {
  const { tree } = await mounted(scene({ ...FULL_DAY, params: {}, nowMs: Date.parse('2026-12-20T10:00:00+09:00') }));
  assert.deepEqual(summarize(tree).sections, [
    { heading: '12月7日（月）', gaps: [], rows: [{ title: '22:00〜12/08 01:00　予定cont', sub: '観光' }], note: [] },
    {
      heading: HEADING, gaps: [], note: [],
      rows: [
        { title: '終日　予定all', sub: '観光' }, { title: '09:00〜10:00　予定a', sub: '観光' },
        { title: '12:00〜13:00　予定b', sub: '観光' }, { title: '17:30　予定c', sub: '観光' },
      ],
    },
  ]);
});

test('門が閉じている時は、日を指定されても空き・リマインダーを出さない', async () => {
  for (const o of [{ access: 'upsell' }, { blocked: 'invalid' }]) {
    const { tree } = await mounted(scene({ ...FULL_DAY, ...o }));
    const v = summarize(tree);
    assert.equal(v.sections.some((x) => x.gaps.length > 0), false, JSON.stringify(o));
    assert.equal(v.sections.flatMap((x) => x.rows).some((r) => r.title.includes('通知')), false, JSON.stringify(o));
  }
});

test('「すべて」の間は、終了した旅行の一覧を読まない（日を選ぶと読む）', async () => {
  const all = scene({ params: {}, events: [ev('a', '12:00', { date: '2026-12-09' })] });
  await mounted(all);
  assert.equal(all.tripReads, 0);
  const day = scene({ events: [ev('a', '12:00')] });
  await mounted(day);
  assert.ok(day.tripReads > 0);
});

test('予定に付いたリマインダーは、予定の時刻帯の時刻と注記で出す', async () => {
  const reminder = { ...at('r', '00:00'), target: { type: 'event', eventId: 'hnl' }, trigger: { kind: 'relative', offsetMinutes: 30 } };
  const { tree } = await mounted(scene({ events: [ev('hnl', '18:00', { tz: 'Pacific/Honolulu' })], reminders: [reminder] }));
  const line = cardLines(tree).find((x) => x.includes('通知r'));
  assert.match(line, /^行：17:30　通知r｜リマインダー・.*Honolulu/);
  // 付いていない物も、自分の時刻帯の注記（流れの時刻帯と違う時）
  const free = await mounted(scene({ events: [ev('a', '12:00')], reminders: [at('w', '17:30', { tz: 'Pacific/Honolulu' })] }));
  assert.match(cardLines(free.tree).find((x) => x.includes('通知w')), /^行：17:30　通知w｜リマインダー・.*Honolulu/);
});
