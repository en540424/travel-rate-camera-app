/**
 * H-X25 5-B（B3b）：予定・地図の画面が、経路の引数 `tripId` で開いた旅行（終了した旅行でもよい）を扱う道すじ。
 * 使用中の旅行・「終了」は変えない・旅行を勝手に選ばない（形が違う引数・消えた旅行・読めない旅行は、使用中の旅行へ落とさず「旅行が見つかりません」）。
 *
 * 見るもの：
 *  - 核の状態の表（`resolveScheduleScreen`・`resolveMapScreen`・`scheduleTripSpan`）・組の印（`paramKey`）・地図への導線（`routeMapHref`）
 *  - **画面を偽の部品で実行して**（`schedule-screen-harness.mjs`）、状態の表（経路あり・終了した旅行・旅行なし・形が違う・読み込み中・経路なし）ごとの見え方
 *  - 終了した旅行は今日を自動で選ばない・旅行を変えて開き直すと前の旅行で選んだ日を使わない・経路が無い時は今まで通り
 *  - **地図の導線の通し**：予定の編集（別の旅行の予定）・予定の画面から出る地図への導線 → 地図がその旅行の場所を選ぶ（B2b の検品の指摘：地図が `tripId` を読まず、使用中の旅行の地図が開いていた）
 *  - B3a の検品の小さな直し：リストを写す画面の文が、使用中と違う旅行へ写す時に「今の旅行」と言わない（写す先の旅行の名前を入れる）・
 *    listPin の抜け道2つ（`openSave` の例外を1回に絞る・追加の引数の変数に `tripId` を直書きさせない）・予定・地図へ listPin を当てる（`navScreen`）
 * 題の先頭の `B3b-N` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

import { findAll, mountScreen, readSource, summarize, textOf } from './schedule-screen-harness.mjs';
import { listPinOptionsOf, listPinViolations, LIST_PIN_SCREENS, stripComments } from './proplus-static-sources.mjs';

const Nav = await import('./schedule-nav-core.ts');
const Core = await import('./opened-trip-core.ts');
const L = await import('./lists-screen-core.ts');
const Places = await import('./places-core.ts');
const Categories = await import('../../config/categories.ts');
const Tokens = await import('../../theme/tokens.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES, placeholdersOf } = await import('../../i18n/i18n-core.ts');

const T = createTranslator(DICTIONARIES, 'ja');
const ROOT = new URL('../../../', import.meta.url);
const readRepo = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const SCHED_PATH = 'src/app/proplus/schedule.tsx';
const MAP_PATH = 'src/app/proplus/map.tsx';
const SCHED_SRC = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));
const MAP_SRC = readSource(new URL('../../app/proplus/map.tsx', import.meta.url));
const OLD_SCHED = readSource(new URL('./schedule-screen-8360130.fixture.txt', import.meta.url));

// ─── 共通の部品 ─────────────────────────────────────────────────────────────────

const tokyo = (iso) => Date.parse(`${iso}+09:00`);
const ACTIVE = { id: 1, name: '旅', started_at: '2026-12-05T00:00:00', ended_at: '2026-12-08T00:00:00' };
/** 経路で開く旅行の行（hook が読むもの）。7＝終了した旅行（日程が今日を含む）・3＝終了していない別の旅行 */
const ROW7 = { id: 7, name: '沖縄', ended: true, started_at: '2026-12-05T00:00:00', ended_at: '2026-12-08T00:00:00' };
const ROW3 = { id: 3, name: '京都', ended: false, started_at: '2026-12-05T00:00:00', ended_at: '2026-12-08T00:00:00' };

let seq = 0;
function ev(date, time, o = {}) {
  seq += 1;
  const allDay = time === null;
  return {
    id: o.id ?? `ev-${seq}`, tripId: o.tripId ?? 1, kind: 'sightseeing', title: o.title ?? `予定-${o.id ?? seq}`,
    startsLocal: allDay ? date : `${date}T${time}`, endsLocal: null, tz: 'Asia/Tokyo', allDay,
    placeId: o.placeId ?? null, memo: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null,
  };
}
const place = (id, o = {}) => ({
  id, name: o.name ?? `場所${id}`, lat: 'lat' in o ? o.lat : 35.1, lng: 'lng' in o ? o.lng : 139.1, coordSource: 'manual', applePlaceId: null, memo: '',
  tripId: 'tripId' in o ? o.tripId : 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null,
});

const EVENTS = [
  ev('2026-12-08', '09:00', { id: 'e1', tripId: 1, title: '本拠の予定' }),
  ev('2026-12-05', '10:00', { id: 'e7a', tripId: 7, title: '沖縄の予定A' }),
  ev('2026-12-08', '09:00', { id: 'e7b', tripId: 7, title: '沖縄の予定B', placeId: 'p7' }),
  ev('2026-12-06', '10:00', { id: 'e3', tripId: 3, title: '京都の予定' }),
];
const PLACES = [
  place('p1', { tripId: 1, name: '駅前' }),
  place('p7', { tripId: 7, name: '首里城' }),
  place('p7x', { tripId: 7, name: '座標なし', lat: null, lng: null }),
  place('p3', { tripId: 3, name: '清水寺' }),
  place('pn', { tripId: null, name: '旅行なしの場所' }),
];
const HISTORY = [];

function scene(o = {}) {
  return {
    access: o.access ?? 'full',
    blocked: o.blocked ?? null,
    status: 'ready',
    deviceTz: 'Asia/Tokyo',
    nowMs: o.nowMs ?? tokyo('2026-12-08T10:00:00'),
    activeTrip: 'activeTrip' in o ? o.activeTrip : ACTIVE,
    params: o.params ?? {},
    openedRows: o.openedRows ?? {},
    history: HISTORY,
    data: { events: o.events ?? EVENTS, places: o.places ?? PLACES, links: [] },
    requireOverrides: o.requireOverrides,
  };
}
const draw = (src, state) => mountScreen(src, state).render();
const rowTitles = (tree) => summarize(tree).sections.flatMap((s) => s.rows.map((r) => r.title)).sort();
const noticeTexts = (tree, danger) => findAll(tree, 'Notice').filter((n) => (n.props.tone === 'danger') === danger).map(textOf);
const subtitleOf = (tree, key) => [...findAll(tree, 'FeatureBand').map((n) => n.props.text), ...findAll(tree, 'ThemedText').filter((n) => n.props.style === 'muted').map(textOf)].find((s) => s === key) ?? null;
const SUB = (name) => T('proplus.schedule.subtitle', { name });
const ENDED = (name) => T('proplus.openedTrip.ended', { name });
const OTHER = (name) => T('proplus.openedTrip.other', { name });
const NOT_FOUND = T('proplus.openedTrip.notFound');
const LOADING = T('proplus.ui.loading');

// ─── 核：状態の表 ───────────────────────────────────────────────────────────────

test('B3b-1 予定・地図の状態：openedGate × 一覧の旅行の全組が、独立に書いた表と同じ（読み込み中・見つからない旅行は旅行なしより先。地図は旅行なしでも開く）', () => {
  let n = 0;
  for (const openedGate of [undefined, 'ready', 'loading', 'missing']) {
    for (const tripId of [null, 1, 7]) {
      n += 1;
      const label = `${openedGate}/${tripId}`;
      const sched = openedGate === 'loading' ? { kind: 'loading' } : openedGate === 'missing' ? { kind: 'tripNotFound' } : tripId === null ? { kind: 'noTrip' } : { kind: 'ready', tripId };
      assert.deepEqual(Nav.resolveScheduleScreen({ tripId, openedGate }), sched, `schedule ${label}`);
      const map = openedGate === 'loading' ? { kind: 'loading' } : openedGate === 'missing' ? { kind: 'tripNotFound' } : { kind: 'ready', tripId };
      assert.deepEqual(Nav.resolveMapScreen({ tripId, openedGate }), map, `map ${label}`);
    }
  }
  assert.equal(n, 12);
});

test('B3b-2 開いている旅行の終了の印と日程（scheduleTripSpan）：経路なし・使用中と同じ・終了した旅行・別の旅行・読み込み中・読めない・形が違う', () => {
  const none = Core.ROUTE_TRIP_NONE;
  const r = (id) => ({ kind: 'id', id });
  const ready = (row) => ({ status: 'ready', trip: row });
  const span = (route, activeTrip, loaded) => Nav.scheduleTripSpan({ route, activeTrip, loaded });
  const RANGE = { startDate: '2026-12-05', endDate: '2026-12-08' };
  // 経路なし：使用中の旅行の日程・終了していない（今まで通り）
  assert.deepEqual(span(none, ACTIVE, Core.OPENED_TRIP_IDLE), { ended: false, range: RANGE });
  assert.deepEqual(span(none, { id: 1, name: 'x', started_at: null, ended_at: null }, Core.OPENED_TRIP_IDLE), { ended: false, range: { startDate: null, endDate: null } });
  assert.deepEqual(span(none, null, Core.OPENED_TRIP_IDLE), { ended: false, range: null });
  // 使用中と同じ旅行：行を待たず使用中の旅行として扱う（終了していない）。読んだ行が終了を言っていても使用中の行が勝つ
  assert.deepEqual(span(r(1), ACTIVE, Core.OPENED_TRIP_LOADING), { ended: false, range: RANGE });
  assert.deepEqual(span(r(1), ACTIVE, ready({ ...ROW7, id: 1 })), { ended: false, range: RANGE });
  // 終了した旅行：終了の印・読んだ行の日程。使用中の旅行の日程を使わない
  assert.deepEqual(span(r(7), ACTIVE, ready({ ...ROW7, started_at: '2026-06-01T00:00:00', ended_at: '2026-06-05T00:00:00' })), { ended: true, range: { startDate: '2026-06-01', endDate: '2026-06-05' } });
  assert.deepEqual(span(r(7), null, ready(ROW7)), { ended: true, range: RANGE }, '使用中の旅行が無くても読んだ行で決まる');
  // 終了していない別の旅行：終了の印なし・読んだ行の日程
  assert.deepEqual(span(r(3), ACTIVE, ready({ ...ROW3, started_at: '2026-03-01T00:00:00', ended_at: null })), { ended: false, range: { startDate: '2026-03-01', endDate: null } });
  // 読み込み中・読めない・別の id の行・形が違う：終了にも日程にもしない（使用中の旅行の日程へ落とさない）
  for (const loaded of [Core.OPENED_TRIP_IDLE, Core.OPENED_TRIP_LOADING, { status: 'failed', trip: null }, ready(null), ready({ ...ROW7, id: 8 })]) {
    assert.deepEqual(span(r(7), ACTIVE, loaded), { ended: false, range: null }, JSON.stringify(loaded));
  }
  assert.deepEqual(span({ kind: 'invalid' }, ACTIVE, ready(ROW7)), { ended: false, range: null });
});

test('B3b-3 組の印（paramKey）：旅行を足すと別の組・旅行なしと旅行 0 は別・2 引数の呼び出しは今まで通り。地図への導線（routeMapHref）は経路で開いた時だけ tripId を足す', () => {
  assert.equal(Nav.paramKey('2026-12-05', 'e1'), 's:2026-12-05|s:e1');
  assert.equal(Nav.paramKey(undefined, undefined), 'u|u');
  assert.notEqual(Nav.paramKey('2026-12-05', 'e1', 7), Nav.paramKey('2026-12-05', 'e1', 3));
  assert.notEqual(Nav.paramKey('2026-12-05', 'e1', 7), Nav.paramKey('2026-12-05', 'e1'));
  assert.notEqual(Nav.paramKey('2026-12-05', 'e1', null), Nav.paramKey('2026-12-05', 'e1', 7));
  assert.notEqual(Nav.paramKey('2026-12-05', 'e1', null), Nav.paramKey('2026-12-05', 'e1'), '旅行なし（null）と、旅行を数えない（省略）は別');
  assert.notEqual(Nav.paramKey('2026-12-05', 'e1', null), Nav.paramKey('2026-12-05', 'e1', 0), '旅行なし（null）と旅行 0 は別（変異検査 B3b-15 の指摘で足した）');
  // 地図への導線：座標のある・消されていない・その旅行の場所だけ
  const r7 = { kind: 'id', id: 7 };
  assert.deepEqual(Nav.routeMapHref('p7', PLACES, r7, 7), { pathname: '/proplus/map', params: { place: 'p7', tripId: '7' } });
  assert.deepEqual(Nav.routeMapHref('p1', PLACES, Core.ROUTE_TRIP_NONE, 1), { pathname: '/proplus/map', params: { place: 'p1' } }, '経路が無ければ今まで通り place だけ（tripId の欄も無い）');
  assert.deepEqual(Object.keys(Nav.routeMapHref('p1', PLACES, Core.ROUTE_TRIP_NONE, 1).params), ['place']);
  assert.deepEqual(Nav.routeMapHref('p1', PLACES, { kind: 'id', id: 1 }, 1), { pathname: '/proplus/map', params: { place: 'p1', tripId: '1' } }, '経路で開いたなら、使用中と同じ旅行でも tripId を渡す');
  for (const [placeId, tripId] of [['p7x', 7], ['p1', 7], ['nope', 7], [null, 7], ['pn', 7]]) assert.equal(Nav.routeMapHref(placeId, PLACES, r7, tripId), null, `${placeId}/${tripId}`);
});

// ─── 予定の画面：状態の表 ─────────────────────────────────────────────────────────

/** 描いた木から、状態の表で見る事実を取る */
function facts(m, tree) {
  const adds = findAll(tree, 'PrimaryButton');
  const add = adds.length === 0 ? null : (() => { adds[0].props.onPress(); return m.pushes.at(-1); })();
  return {
    titles: rowTitles(tree),
    danger: noticeTexts(tree, true),
    banner: noticeTexts(tree, false),
    sub: [...findAll(tree, 'FeatureBand').map((n) => n.props.text), ...findAll(tree, 'ThemedText').filter((n) => n.props.style === 'muted').map(textOf)].filter((s) => s.startsWith('旅行：') || s === SUB('旅') || s === SUB('沖縄') || s === SUB('京都') || s === LOADING),
    noTripGuide: findAll(tree, 'NoTripGuide').length,
    emptyState: findAll(tree, 'EmptyState').length,
    add,
  };
}

test('B3b-4 予定の画面の状態の表：経路なし・使用中と同じ・終了した旅行・終了していない別の旅行・形が違う・消えた/読めない・読み込み中・旅行なし。使用中の旅行へ落とさない', () => {
  const rows = { 7: ROW7, 3: ROW3 };
  const run = (o) => { const s = scene(o); const m = mountScreen(SCHED_SRC, s); const tree = m.render(); return facts(m, tree); };
  const SUBS = (name) => [SUB(name)];
  // 経路なし：使用中の旅行（今まで通り。追加の画面へ渡す引数は無い）
  const none = run({ openedRows: rows });
  assert.deepEqual(none.sub, SUBS('旅'));
  assert.deepEqual(none.banner, []);
  assert.deepEqual(none.danger, []);
  assert.equal(none.titles.length, 1);
  assert.ok(none.titles[0].includes('本拠の予定'));
  assert.deepEqual(none.add, { pathname: '/proplus/event-edit', params: undefined });
  assert.equal(none.noTripGuide, 0);
  // 使用中と同じ旅行を経路で開く：案内なし・同じ予定。追加の画面へは tripId を渡す
  const same = run({ params: { tripId: '1' }, openedRows: rows });
  assert.deepEqual(same.sub, SUBS('旅'));
  assert.deepEqual(same.banner, []);
  assert.deepEqual(same.titles, none.titles);
  assert.deepEqual(same.add, { pathname: '/proplus/event-edit', params: { tripId: '1' } });
  // 終了した旅行：その旅行の予定だけ・題はその旅行の名前・「終了」の案内・追加もできる（終了した旅行にも足せる）
  const ended = run({ params: { tripId: '7' }, openedRows: rows });
  assert.deepEqual(ended.sub, SUBS('沖縄'));
  assert.deepEqual(ended.banner, [ENDED('沖縄')]);
  assert.deepEqual(ended.titles.map((t) => /沖縄の予定[AB]/.exec(t)?.[0]).sort(), ['沖縄の予定A', '沖縄の予定B']);
  assert.equal(ended.titles.length, 2, '使用中の旅行・別の旅行の予定は混ざらない');
  assert.deepEqual(ended.add, { pathname: '/proplus/event-edit', params: { tripId: '7' } });
  assert.equal(ended.noTripGuide, 0);
  // 日程：開いた旅行の期間の日は、予定が無い日も日の並びに入る（12/6・12/7）。期間を渡さなければ予定のある日（12/5・12/8）だけになる（変異検査 B3b-26 の指摘で足した）
  const dayChips = summarize(draw(SCHED_SRC, scene({ params: { tripId: '7' }, openedRows: rows }))).chips.map((c) => c.label);
  assert.deepEqual(dayChips, ['すべて', '12月5日（土）', '12月6日（日）', '12月7日（月）', '12月8日（火）']);
  // 終了していない別の旅行：その旅行の予定・「開いています」の案内
  const other = run({ params: { tripId: '3' }, openedRows: rows });
  assert.deepEqual(other.sub, SUBS('京都'));
  assert.deepEqual(other.banner, [OTHER('京都')]);
  assert.equal(other.titles.length, 1);
  assert.ok(other.titles[0].includes('京都の予定'));
  assert.deepEqual(other.add, { pathname: '/proplus/event-edit', params: { tripId: '3' } });
  // 形が違う引数（配列・0・先頭 0・文字・空）：旅行が見つかりません。使用中の旅行の予定を出さない・追加の入口も出さない・「旅行なし」の案内でもない
  for (const bad of ['abc', '0', '07', '7x', '', ['7'], ['7', '8'], null, 7]) {
    const f = run({ params: { tripId: bad }, openedRows: rows });
    assert.deepEqual(f.danger, [NOT_FOUND], JSON.stringify(bad));
    assert.deepEqual([f.titles, f.add, f.noTripGuide, f.emptyState, f.sub, f.banner], [[], null, 0, 0, [], []], JSON.stringify(bad));
  }
  // 消えた旅行・読めなかった旅行（行が無い・'failed'）：同じく旅行が見つかりません
  for (const gone of [null, 'failed']) {
    const f = run({ params: { tripId: '9' }, openedRows: { 9: gone } });
    assert.deepEqual(f.danger, [NOT_FOUND], String(gone));
    assert.deepEqual([f.titles, f.add, f.noTripGuide, f.emptyState], [[], null, 0, 0], String(gone));
  }
  // 旅行の行を読んでいる間：読み込み中の文だけ（予定も追加の入口も旅行が無い案内も出さない）
  const loading = run({ params: { tripId: '7' }, openedRows: {} });
  assert.deepEqual(loading.sub, [LOADING]);
  assert.deepEqual([loading.titles, loading.add, loading.noTripGuide, loading.emptyState, loading.danger, loading.banner], [[], null, 0, 0, [], []]);
  // 使用中の旅行が無い：経路なしは旅行が無い案内・追加の入口なし。経路で終了した旅行を開けば、使用中の旅行が無くても予定を出す
  const noTrip = run({ activeTrip: null, openedRows: rows });
  assert.deepEqual([noTrip.noTripGuide, noTrip.add, noTrip.titles, noTrip.emptyState], [1, null, [], 0]);
  const noTripEnded = run({ activeTrip: null, params: { tripId: '7' }, openedRows: rows });
  assert.deepEqual(noTripEnded.sub, SUBS('沖縄'));
  assert.equal(noTripEnded.titles.length, 2);
  assert.deepEqual(noTripEnded.add, { pathname: '/proplus/event-edit', params: { tripId: '7' } });
  assert.equal(noTripEnded.noTripGuide, 0);
  // 見るだけ（Pro+ を契約していない）：終了した旅行も見えるが追加の入口は出ない
  const readOnly = run({ access: 'read_only', params: { tripId: '7' }, openedRows: rows });
  assert.equal(readOnly.titles.length, 2);
  assert.equal(readOnly.add, null);
  // 空の旅行を開いた時の「予定がありません」は、旅行を開いている時だけ（読み込み中・見つからない時は出さない）
  const emptyEnded = run({ params: { tripId: '7' }, openedRows: rows, events: [] });
  assert.equal(emptyEnded.emptyState, 1);
  assert.equal(run({ events: [] }).emptyState, 1, '経路なしも今まで通り');
});

test('B3b-5 終了した旅行は今日を自動で選ばない（「すべて」から始まり、日付が変わっても決め直さない）。終了していない旅行は今まで通り今日を選ぶ。経路なしの結果は変わらない', () => {
  const selected = (tree) => summarize(tree).chips.filter((c) => c.selected).map((c) => c.label);
  const all = ['すべて'];
  // 同じ日程・今日に予定がある旅行を、終了した（7）／していない（3）で比べる（違いは「終了」だけ）
  const events = [ev('2026-12-05', '10:00', { id: 'a7', tripId: 7 }), ev('2026-12-08', '09:00', { id: 'b7', tripId: 7 }), ev('2026-12-05', '10:00', { id: 'a3', tripId: 3 }), ev('2026-12-08', '09:00', { id: 'b3', tripId: 3 })];
  const rows = { 7: ROW7, 3: ROW3 };
  const s7 = scene({ params: { tripId: '7' }, openedRows: rows, events });
  const m7 = mountScreen(SCHED_SRC, s7);
  const t7 = m7.render();
  assert.deepEqual(selected(t7), all, '終了した旅行：「すべて」');
  assert.equal(summarize(t7).sections.length, 2, '全部の日の予定（今日だけに絞らない）');
  const s3 = scene({ params: { tripId: '3' }, openedRows: rows, events });
  const t3 = draw(SCHED_SRC, s3);
  assert.deepEqual(selected(t3), ['12月8日（火）'], '終了していない旅行：今日に予定があれば今日');
  assert.equal(summarize(t3).sections.length, 1);
  // 外から date で指定された時は、終了した旅行でもその日（自動の選びではなく外から来る値）
  assert.deepEqual(selected(draw(SCHED_SRC, scene({ params: { tripId: '7', date: '2026-12-05' }, openedRows: rows, events }))), ['12月5日（土）']);
  // 日付が変わっても（画面に戻って来て時計が進んでも）、終了した旅行は「すべて」のまま・全部の日の予定のまま。終了していない旅行は新しい今日（予定が無ければ「すべて」）
  s7.nowMs = tokyo('2026-12-09T10:00:00');
  const again7 = m7.focus();
  assert.deepEqual(selected(again7), all);
  assert.equal(summarize(again7).sections.length, 2);
  // 経路が無い（使用中の旅行）は、今日に予定があれば今日を選ぶ（変更前と同じ）
  const noRoute = draw(SCHED_SRC, scene({ events: [ev('2026-12-08', '09:00', { id: 'n1' }), ev('2026-12-05', '09:00', { id: 'n2' })] }));
  assert.deepEqual(selected(noRoute), ['12月8日（火）']);
});

test('B3b-6 旅行を変えて同じ画面で開き直したら、前の旅行で選んだ日を使わない（組の印に旅行が入る）。選んだ日は同じ旅行の間は残る', () => {
  const events = [ev('2026-12-05', '10:00', { id: 'a7', tripId: 7 }), ev('2026-12-06', '10:00', { id: 'b7', tripId: 7 }), ev('2026-12-05', '10:00', { id: 'a3', tripId: 3 }), ev('2026-12-07', '10:00', { id: 'b3', tripId: 3 }), ev('2026-12-08', '09:00', { id: 'e1', tripId: 1 })];
  const s = scene({ params: { tripId: '7' }, openedRows: { 7: ROW7, 3: ROW3 }, events });
  const m = mountScreen(SCHED_SRC, s);
  let tree = m.render();
  const selected = () => summarize(tree).chips.filter((c) => c.selected).map((c) => c.label);
  assert.deepEqual(selected(), ['すべて']);
  // 終了した旅行で 12/6 を選ぶ
  findAll(tree, 'Chip').find((c) => c.props.label === '12月6日（日）').props.onPress();
  tree = m.render();
  assert.deepEqual(selected(), ['12月6日（日）']);
  assert.equal(summarize(tree).sections.length, 1);
  // 同じ旅行のまま描き直しても残る
  tree = m.render();
  assert.deepEqual(selected(), ['12月6日（日）']);
  // 旅行 3 へ開き直す：前の旅行で選んだ 12/6 は使わない（旅行 3 に 12/6 の予定は無いので、使えば空の日になる）。旅行 3 の予定が見える
  s.params = { tripId: '3' };
  tree = m.render();
  assert.deepEqual(selected(), ['すべて']);
  assert.equal(summarize(tree).sections.length, 2);
  assert.ok(rowTitles(tree).every((t) => !t.includes('a7') && !t.includes('b7')));
  // 経路なしへ戻る：使用中の旅行の予定。前の旅行の選びは持ち越さない
  s.params = {};
  tree = m.render();
  assert.deepEqual(rowTitles(tree).length, 1);
  assert.deepEqual(selected(), ['12月8日（火）']);
});

test('B3b-7 経路が無い時は今まで通り：変更前（8360130）と同じ一覧・案内なし・追加の画面の引数なし・使用中の旅行の名前・旅行が無ければ案内だけ（経路の hook は呼ばれない）', () => {
  const cases = [
    scene({ events: EVENTS.filter((e) => e.tripId === 1) }),
    scene({ events: [] }),
    scene({ events: [ev('2026-12-05', '10:00'), ev('2026-12-06', '10:00', { id: 'b' }), ev('2026-12-06', null, { id: 'c' })] }),
    scene({ activeTrip: null, events: [] }),
    scene({ access: 'read_only', events: [ev('2026-12-05', '10:00')] }),
  ];
  for (const s of cases) {
    const now = summarize(draw(SCHED_SRC, s));
    const old = summarize(draw(OLD_SCHED, s));
    assert.deepEqual(now.sections, old.sections, '描く一覧は変更前と同じ');
    assert.deepEqual(now.emptyState, old.emptyState);
    // 開いている旅行の hook を呼んでも読みに行かない（経路が無ければ idle）：openedRows が空でも同じ
    assert.deepEqual(summarize(draw(SCHED_SRC, { ...s, openedRows: { 1: 'failed' } })), now);
  }
  // 経路なしは案内を出さない・追加の画面へ渡す引数は無い・題は使用中の旅行
  const s = scene({ events: [ev('2026-12-08', '09:00', { id: 'x' })] });
  const m = mountScreen(SCHED_SRC, s);
  const tree = m.render();
  assert.deepEqual(noticeTexts(tree, false), []);
  assert.deepEqual(noticeTexts(tree, true), []);
  assert.equal(subtitleOf(tree, SUB('旅')), SUB('旅'));
  findAll(tree, 'PrimaryButton')[0].props.onPress();
  assert.deepEqual(m.pushes, [{ pathname: '/proplus/event-edit', params: undefined }]);
  assert.equal(Object.hasOwn(m.pushes[0].params ?? {}, 'tripId'), false);
});

test('B3b-8 予定の画面から地図へ：経路で開いた旅行の場所へは tripId を渡す（使用中の旅行の地図ではなく、その旅行の地図）。別の旅行の場所・座標なしの場所は導線を出さない。経路なしは place だけ', () => {
  const rows = { 7: ROW7, 3: ROW3 };
  const click = (params, events, places) => {
    const m = mountScreen(SCHED_SRC, scene({ params, openedRows: rows, events, places }));
    const tree = m.render();
    const links = findAll(tree, 'LinkRow').filter((r) => r.props.action);
    links.forEach((r) => r.props.action.onPress());
    return { count: links.length, pushes: m.pushes };
  };
  const evs = [ev('2026-12-08', '09:00', { id: 'e7b', tripId: 7, placeId: 'p7' }), ev('2026-12-05', '09:00', { id: 'e7c', tripId: 7, placeId: 'p1' }), ev('2026-12-05', '10:00', { id: 'e7d', tripId: 7, placeId: 'p7x' })];
  const r7 = click({ tripId: '7' }, evs, PLACES);
  assert.equal(r7.count, 1, '旅行 7 の座標のある場所の予定だけ（旅行 1 の場所・座標なしは出さない）');
  assert.deepEqual(r7.pushes, [{ pathname: '/proplus/map', params: { place: 'p7', tripId: '7' } }]);
  const none = click({}, [ev('2026-12-08', '09:00', { id: 'e1b', tripId: 1, placeId: 'p1' })], PLACES);
  assert.deepEqual(none.pushes, [{ pathname: '/proplus/map', params: { place: 'p1' } }]);
  const same = click({ tripId: '1' }, [ev('2026-12-08', '09:00', { id: 'e1c', tripId: 1, placeId: 'p1' })], PLACES);
  assert.deepEqual(same.pushes, [{ pathname: '/proplus/map', params: { place: 'p1', tripId: '1' } }]);
  // 見るだけ・読み込みが止まっている（門が閉じている）時は導線を出さない
  const closed = mountScreen(SCHED_SRC, scene({ blocked: 'read_error', params: { tripId: '7' }, openedRows: rows, events: evs }));
  assert.equal(summarize(closed.render()).mapLinks, 0);
});

// ─── 地図の画面 ────────────────────────────────────────────────────────────────

/** 地図の画面が `useTripRecords` へ渡した旅行の id の一覧（重複なし・昇順・「,」でつないだ文字）。呼ばれた順 */
const RECORD_CALLS = [];
/** 地図の画面を立ち上げるための偽の部品（`schedule-screen-harness.mjs` の `requireOverrides`）。地図の部品（MapCanvas）は型名の文字列にして、渡した props を見る */
const MAP_OVERRIDES = {
  'react-native': { Alert: { alert() {} }, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (x) => x }, View: 'View' },
  '@/components/proplus/map-canvas': { MapCanvas: 'MapCanvas' },
  '@/components/ui/GhostButton': { GhostButton: 'GhostButton' },
  '@/config/categories': Categories,
  '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
  '@/hooks/use-trip-records': { useTripRecords: (ids) => { RECORD_CALLS.push([...new Set(ids)].sort((a, b) => a - b).join(',')); return HISTORY; } },
  '@/lib/proplus/device-services': { getCurrentLocation: async () => ({ status: 'denied' }), openExternalUrl: async () => true },
  '@/lib/proplus/places-core': Places,
  '@/theme/tokens': Tokens,
  '@/utils/format': { formatDisplayNumberText: (s) => s, formatHomeAmount: () => '' },
};
const mapScene = (o = {}) => scene({ ...o, requireOverrides: MAP_OVERRIDES });
const placeCards = (tree) => {
  const out = [];
  const walk = (n) => {
    if (n === null || typeof n !== 'object') return;
    if (typeof n.type === 'function' && n.type.name === 'PlaceCard') out.push(n.props);
    for (const c of n.children ?? []) walk(c);
  };
  walk(tree);
  return out;
};
const cardIds = (tree) => placeCards(tree).map((p) => p.place.id).sort();
const canvas = (tree) => findAll(tree, 'MapCanvas')[0]?.props ?? null;
const chipLabels = (tree) => findAll(tree, 'Chip').map((c) => c.props.label);
const mapFacts = (o) => {
  const m = mountScreen(MAP_SRC, mapScene(o));
  const tree = m.render();
  const c = canvas(tree);
  return { m, tree, ids: cardIds(tree), selectedId: c?.selectedId ?? null, center: c?.center ?? null, canvas: c !== null, danger: noticeTexts(tree, true), banner: [...findAll(tree, 'FeatureBand').map((n) => n.props.text), ...noticeTexts(tree, false)].filter((x) => x !== T('proplus.map.notice')), chips: chipLabels(tree), loading: findAll(tree, 'ThemedText').map(textOf).includes(LOADING) };
};

test('B3b-9 地図の画面の状態の表：経路なし・使用中と同じ・終了した旅行・別の旅行・形が違う・消えた/読めない・読み込み中・旅行なし。使用中の旅行の地図へ落とさない', () => {
  const rows = { 7: ROW7, 3: ROW3 };
  const THIS = (name) => T('proplus.map.filter.thisTripNamed', { name });
  const ALL = T('proplus.map.filter.allTrips');
  // 経路なし（今まで通り）：使用中の旅行の場所だけ・案内なし・追加の画面へ引数なし
  const none = mapFacts({ openedRows: rows });
  assert.deepEqual([none.ids, none.canvas, none.banner, none.danger, none.chips], [['p1'], true, [], [], [THIS('旅'), ALL]]);
  // 終了した旅行：その旅行の場所だけ（座標なしも一覧にはある）・「終了」の案内・題はその旅行の名前
  const ended = mapFacts({ params: { tripId: '7' }, openedRows: rows });
  assert.deepEqual([ended.ids, ended.canvas, ended.banner, ended.danger, ended.chips], [['p7', 'p7x'], true, [ENDED('沖縄')], [], [THIS('沖縄'), ALL]]);
  const other = mapFacts({ params: { tripId: '3' }, openedRows: rows });
  assert.deepEqual([other.ids, other.banner, other.chips], [['p3'], [OTHER('京都')], [THIS('京都'), ALL]]);
  const same = mapFacts({ params: { tripId: '1' }, openedRows: rows });
  assert.deepEqual([same.ids, same.banner, same.chips], [['p1'], [], [THIS('旅'), ALL]]);
  // 形が違う引数：旅行が見つかりません（地図も場所も出さない。使用中の旅行の地図へ落とさない）
  for (const bad of ['abc', '0', '07', '', ['7'], null, 7]) {
    const f = mapFacts({ params: { tripId: bad }, openedRows: rows });
    assert.deepEqual([f.danger, f.canvas, f.ids, f.loading], [[NOT_FOUND], false, [], false], JSON.stringify(bad));
  }
  for (const gone of [null, 'failed']) {
    const f = mapFacts({ params: { tripId: '9' }, openedRows: { 9: gone } });
    assert.deepEqual([f.danger, f.canvas, f.ids], [[NOT_FOUND], false, []], String(gone));
  }
  // 読んでいる間：読み込み中の文だけ
  const loading = mapFacts({ params: { tripId: '7' }, openedRows: {} });
  assert.deepEqual([loading.loading, loading.canvas, loading.ids, loading.danger], [true, false, [], []]);
  // 旅行が出ていない間（形が違う・消えた・読み込み中）は、場所の記録を読みに行かない（`useTripRecords` へ渡す旅行は空）。出ている間は、その旅行だけ（変異検査 B3b-39 の指摘で足した）
  const recordCalls = (o) => { RECORD_CALLS.length = 0; mapFacts(o); return [...RECORD_CALLS]; };
  assert.deepEqual(recordCalls({ params: { tripId: 'abc' }, openedRows: rows }), ['']);
  assert.deepEqual(recordCalls({ params: { tripId: '9' }, openedRows: { 9: null } }), ['']);
  assert.deepEqual(recordCalls({ params: { tripId: '7' }, openedRows: {} }), ['']);
  assert.deepEqual(recordCalls({ params: { tripId: '7' }, openedRows: rows }), ['7']);
  assert.deepEqual(recordCalls({ openedRows: rows }), ['1']);
  // 旅行が無い（経路なし）：今まで通りすべての旅行の場所（「この旅行」の題は名前なし）
  const noTrip = mapFacts({ activeTrip: null, openedRows: rows });
  assert.deepEqual([noTrip.ids, noTrip.canvas, noTrip.chips], [['p1', 'p3', 'p7', 'p7x', 'pn'], true, [T('proplus.map.filter.thisTrip'), ALL]]);
  // 使用中の旅行が無くても、経路で開いた旅行の地図は開く
  const noTripEnded = mapFacts({ activeTrip: null, params: { tripId: '7' }, openedRows: rows });
  assert.deepEqual([noTripEnded.ids, noTripEnded.banner], [['p7', 'p7x'], [ENDED('沖縄')]]);
});

test('B3b-10 地図の「この旅行」の絞り込みと place の検査は、開いている旅行で行う（使用中の旅行ではない）。「すべての旅行」へ切り替えると全部が出る', () => {
  const rows = { 7: ROW7, 3: ROW3 };
  // 開いている旅行 7 の place は選ばれる・使用中の旅行 1 の place は選ばれない（検査は開いている旅行の場所だけ）
  const hit = mapFacts({ params: { tripId: '7', place: 'p7' }, openedRows: rows });
  assert.equal(hit.selectedId, 'p7');
  assert.deepEqual(hit.center, { lat: 35.1, lng: 139.1 });
  const miss = mapFacts({ params: { tripId: '7', place: 'p1' }, openedRows: rows });
  assert.deepEqual([miss.selectedId, miss.center], [null, null]);
  const noCoord = mapFacts({ params: { tripId: '7', place: 'p7x' }, openedRows: rows });
  assert.deepEqual([noCoord.selectedId, noCoord.center], ['p7x', null], '座標のない場所は選べるが、中心にはしない');
  // 経路なし：今まで通り使用中の旅行の場所だけ
  assert.equal(mapFacts({ params: { place: 'p1' }, openedRows: rows }).selectedId, 'p1');
  assert.equal(mapFacts({ params: { place: 'p7' }, openedRows: rows }).selectedId, null);
  // 絞り込みを「すべての旅行」へ：開いている旅行以外の場所も出る（選んだ場所の検査は旅行のまま）
  const m = mountScreen(MAP_SRC, mapScene({ params: { tripId: '7' }, openedRows: rows }));
  let tree = m.render();
  findAll(tree, 'Chip').find((c) => c.props.label === T('proplus.map.filter.allTrips')).props.onPress();
  tree = m.render();
  assert.deepEqual(cardIds(tree), ['p1', 'p3', 'p7', 'p7x', 'pn']);
  findAll(tree, 'Chip')[0].props.onPress();
  assert.deepEqual(cardIds(m.render()), ['p7', 'p7x']);
});

test('B3b-11 地図への導線の通し：予定の編集（別の旅行）・予定の画面が組んだ値で地図を開くと、その旅行の場所が選ばれる。tripId が無ければ選ばれない（B2b の検品の指摘）', () => {
  const rows = { 7: ROW7 };
  // 予定の編集の導線：`placeMapHref(draft.placeId, data.places, openedTripId, activeTripId)`（開いている旅行 7・使用中 1）
  const fromEdit = Nav.placeMapHref('p7', PLACES, 7, 1);
  assert.deepEqual(fromEdit, { pathname: '/proplus/map', params: { place: 'p7', tripId: '7' } });
  // 予定の画面の導線（経路で 7 を開いている）：同じ行き先
  assert.deepEqual(Nav.routeMapHref('p7', PLACES, { kind: 'id', id: 7 }, 7), fromEdit);
  // その行き先で地図を開く（経路の引数は文字列で届く）：その旅行の場所が選ばれ、その点を中心にし、一覧はその旅行の場所
  const opened = mapFacts({ params: fromEdit.params, openedRows: rows });
  assert.deepEqual([opened.selectedId, opened.center, opened.ids, opened.banner], ['p7', { lat: 35.1, lng: 139.1 }, ['p7', 'p7x'], [ENDED('沖縄')]]);
  // 使用中の旅行の場所へ：tripId を足さない（今まで通り）→ 使用中の旅行の地図で選ばれる
  const sameTrip = Nav.placeMapHref('p1', PLACES, 1, 1);
  assert.deepEqual(sameTrip, { pathname: '/proplus/map', params: { place: 'p1' } });
  assert.equal(mapFacts({ params: sameTrip.params, openedRows: rows }).selectedId, 'p1');
  // tripId を落とした行き先（直す前の地図の読み方）では、別の旅行の place は検査を通らない＝選ばれない。これが「使用中の旅行の地図が開く」不具合の形
  const dropped = mapFacts({ params: { place: 'p7' }, openedRows: rows });
  assert.deepEqual([dropped.selectedId, dropped.ids], [null, ['p1']]);
  // 旅行の行を読んでいる間は地図を出さず、読み終えたら選ぶ（同じ画面のまま行が届く）
  const s = mapScene({ params: fromEdit.params, openedRows: {} });
  const m = mountScreen(MAP_SRC, s);
  assert.equal(canvas(m.render()), null);
  s.openedRows = rows;
  assert.equal(canvas(m.render()).selectedId, 'p7');
  // 見つからない旅行への行き先は、使用中の旅行の場所を選ばず「見つかりません」
  const lost = mapFacts({ params: { place: 'p1', tripId: '99' }, openedRows: { 99: null } });
  assert.deepEqual([lost.canvas, lost.selectedId, lost.danger], [false, null, [NOT_FOUND]]);
});

test('B3b-12 地図から追加の画面へ：経路で開いた時は tripId を渡す（長押しの地点・「場所を追加」・空の案内の「場所を追加」）。経路なしは今まで通り引数なし。既存の項目を開く引数は変わらない', () => {
  const rows = { 7: ROW7 };
  const pushesFor = (params) => {
    const m = mountScreen(MAP_SRC, mapScene({ params, openedRows: rows, places: [place('p7', { tripId: 7 }), place('p1', { tripId: 1 })] }));
    let tree = m.render();
    findAll(tree, 'PrimaryButton').find((b) => b.props.title === T('proplus.map.add')).props.onPress();
    canvas(tree).onLongPress({ lat: 35.5, lng: 139.25 });
    tree = m.render();
    findAll(tree, 'PrimaryButton').find((b) => b.props.title === T('proplus.map.draft.use')).props.onPress();
    return m.pushes;
  };
  assert.deepEqual(pushesFor({ tripId: '7' }), [
    { pathname: '/proplus/place-edit', params: { tripId: '7' } },
    { pathname: '/proplus/place-edit', params: { lat: '35.500000', lng: '139.250000', tripId: '7' } },
  ]);
  assert.deepEqual(pushesFor({}), [
    { pathname: '/proplus/place-edit', params: undefined },
    { pathname: '/proplus/place-edit', params: { lat: '35.500000', lng: '139.250000' } },
  ]);
  // 場所が1件も無い旅行の空の案内の「場所を追加」
  const m = mountScreen(MAP_SRC, mapScene({ params: { tripId: '7' }, openedRows: rows, places: [] }));
  const empty = findAll(m.render(), 'EmptyState')[0];
  empty.props.primary.onPress();
  assert.deepEqual(m.pushes, [{ pathname: '/proplus/place-edit', params: { tripId: '7' } }]);
  // 見るだけ（Pro+ を契約していない）：追加の入口は出ない（終了した旅行でも）
  const ro = mountScreen(MAP_SRC, mapScene({ access: 'read_only', params: { tripId: '7' }, openedRows: rows, places: [] }));
  const roTree = ro.render();
  assert.equal(findAll(roTree, 'PrimaryButton').length, 0);
  assert.equal(findAll(roTree, 'EmptyState')[0].props.primary, undefined);
  // 場所のカードを開く引数（`{ id }`）は変えない：その場所自身の旅行で開く
  const cards = placeCards(mountScreen(MAP_SRC, mapScene({ params: { tripId: '7' }, openedRows: rows })).render());
  assert.deepEqual(cards.map((c) => c.place.id).sort(), ['p7', 'p7x']);
});

// ─── 画面の結線（静的） ─────────────────────────────────────────────────────────

const codeOf = (path) => stripComments(readRepo(path));
/** 構文木で、関数の本体の中の「入れ子の関数の外」にある、最初の `return` の位置と、最後の hook 呼び出しの位置 */
function hookOrder(path) {
  const sf = ts.createSourceFile(path, readRepo(path), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let fn = null;
  sf.forEachChild((n) => { if (ts.isFunctionDeclaration(n) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) fn = n; });
  assert.ok(fn, `${path}: 既定の export の画面`);
  let lastHook = -1;
  let firstReturn = Infinity;
  const isFn = (n) => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n);
  const walk = (n, nested) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^use[A-Z]/.test(n.expression.text)) lastHook = Math.max(lastHook, n.getStart(sf));
    if (ts.isReturnStatement(n) && !nested) firstReturn = Math.min(firstReturn, n.getStart(sf));
    ts.forEachChild(n, (c) => walk(c, nested || isFn(c)));
  };
  fn.body.forEachChild((c) => walk(c, isFn(c)));
  return { lastHook, firstReturn };
}

test('B3b-13 予定・地図の画面：hook の後にだけ早い return を置く（読み込み中・見つからない旅行の描き分けが、hook の呼び出しの数を変えない）', () => {
  for (const path of [SCHED_PATH, MAP_PATH]) {
    const { lastHook, firstReturn } = hookOrder(path);
    assert.ok(lastHook > 0, `${path}: hook がある`);
    assert.ok(firstReturn > lastHook, `${path}: 最後の hook（${lastHook}）より前に return がある（${firstReturn}）`);
  }
  // 予定の画面の早い return は、権利もデータも無い人の「案内だけ」の1つ（全部の hook の後）。ほかの状態は最後の return で描き分ける
  const sched = readRepo(SCHED_PATH);
  assert.equal(hookOrder(SCHED_PATH).firstReturn, sched.indexOf('return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;'), '予定の画面の早い return は案内だけの1つ');
});

test('B3b-S1 listPin（予定・地図）：実物は規則を守り、1か所ずつ壊すと止まる。予定・地図は一覧の4画面と別の入口（navScreen）で、状態を決める関数・経路の引数の取り方が決まっている', () => {
  assert.ok(LIST_PIN_SCREENS.includes(SCHED_PATH) && LIST_PIN_SCREENS.includes(MAP_PATH));
  assert.deepEqual(listPinOptionsOf(SCHED_PATH), { listsActions: false, navScreen: 'schedule' });
  assert.deepEqual(listPinOptionsOf(MAP_PATH), { listsActions: false, navScreen: 'map' });
  assert.deepEqual(listPinOptionsOf('src/app/proplus/notes.tsx'), { listsActions: false }, '他の画面の形は変えない');
  for (const p of [SCHED_PATH, MAP_PATH]) assert.deepEqual(listPinViolations(codeOf(p), listPinOptionsOf(p)), [], p);
  // 予定・地図の規則は、一覧の4画面の既定の規則（navScreen なし）では通らない（取り方が違う）。逆に、一覧の4画面は navScreen の規則では通らない
  assert.ok(listPinViolations(codeOf(SCHED_PATH), {}).length > 0);
  assert.ok(listPinViolations(codeOf('src/app/proplus/notes.tsx'), { listsActions: false, navScreen: 'schedule' }).length > 0);
  const mutate = (path, from, to) => {
    const code = codeOf(path);
    assert.equal(code.split(from).length - 1, 1, `${path}: 入れ替え元が1回ある：${from}`);
    return code.replace(from, () => to);
  };
  const bad = (path, from, to, why) => assert.ok(listPinViolations(mutate(path, from, to), listPinOptionsOf(path)).length > 0, `${path}: ${why}`);
  // 予定
  bad(SCHED_PATH, "router.push({ pathname: '/proplus/event-edit', params: addParams })", "router.push({ pathname: '/proplus/event-edit' })", '追加の画面へ tripId を渡さない');
  bad(SCHED_PATH, "router.push({ pathname: '/proplus/event-edit', params: addParams })", "router.push('/proplus/event-edit')", '追加の画面の行き先を文字列にする');
  bad(SCHED_PATH, 'params: addParams })', "params: { tripId: String(activeTripId) } })", '追加の画面へ使用中の旅行');
  bad(SCHED_PATH, 'const route = parseRouteTripId(params.tripId);', 'const route = parseRouteTripId(undefined);', '経路の引数を読まない');
  bad(SCHED_PATH, 'const listTripId = screenTripId(route, activeTripId);', 'const listTripId = activeTripId;', '一覧の旅行を使用中の旅行にする');
  bad(SCHED_PATH, 'tripId: listTripId, openedGate: opened.gate', 'tripId: activeTripId, openedGate: opened.gate', '状態へ使用中の旅行');
  bad(SCHED_PATH, 'tripId: listTripId, openedGate: opened.gate', 'tripId: listTripId', '旅行の読み込みの門を渡さない');
  bad(SCHED_PATH, 'resolveScheduleScreen(', 'resolveMapScreen(', '状態を決める関数を別の画面の物にする');
  bad(SCHED_PATH, "{opened.name !== null && <FeatureBand feature=\"schedule\" text={t('proplus.schedule.subtitle', { name: opened.name })}", "{activeTrip !== null && <FeatureBand feature=\"schedule\" text={t('proplus.schedule.subtitle', { name: activeTrip.name })}", '題を使用中の旅行の名前にする');
  bad(SCHED_PATH, "{banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}", '', '案内を出さない');
  bad(SCHED_PATH, "<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", '', '見つからない旅行の案内を出さない');
  bad(SCHED_PATH, 'const span = scheduleTripSpan({ route, activeTrip, loaded: loadedTrip });', 'const span = scheduleTripSpan({ route: ROUTE_TRIP_NONE, activeTrip, loaded: loadedTrip });', '日程・終了の印を、経路なしで求める');
  bad(SCHED_PATH, 'const span = scheduleTripSpan({ route, activeTrip, loaded: loadedTrip });', 'const span = { ended: false, range: null };', '日程・終了の印を求めない');
  bad(SCHED_PATH, 'routeMapHref(e.placeId, data.places, route, shownTripId)', 'placeMapHref(e.placeId, data.places, shownTripId)', '地図への導線に tripId を足さない');
  bad(SCHED_PATH, 'routeMapHref(e.placeId, data.places, route, shownTripId)', 'routeMapHref(e.placeId, data.places, route, activeTripId)', '地図への導線の旅行を使用中の旅行にする');
  bad(SCHED_PATH, 'onPress: () => router.push(internalHref(mapHref)),', 'onPress: () => router.push(internalHref(mapHref2)),', '地図へ行く値を、別の変数にする');
  bad(SCHED_PATH, 'onPress: () => router.push(internalHref(mapHref)),', 'onPress: () => { router.push(internalHref(mapHref)); router.push(internalHref(mapHref)); },', '地図へ2回行く（1回だけ許す）');
  // 変異検査（B3b-76・78・80）の指摘で足した悪い例：状態を決める関数を2回呼ぶ・地図への導線を丸ごと外す・入口の型に tripId が無い
  bad(SCHED_PATH, 'const shownTripId = screen.kind', "const screen2 = resolveScheduleScreen({ tripId: listTripId, openedGate: opened.gate });\n  const shownTripId = screen.kind", '予定の状態を決める関数を2回呼ぶ（正しい引数でも1回だけ）');
  bad(MAP_PATH, 'const shownTripId = screen.kind', "const screen2 = resolveMapScreen({ tripId: listTripId, openedGate: opened.gate });\n  const shownTripId = screen.kind", '地図の状態を決める関数を2回呼ぶ（正しい引数でも1回だけ）');
  const noLink = mutate(SCHED_PATH, 'const mapHref = gate.open && shownTripId !== null ? routeMapHref(e.placeId, data.places, route, shownTripId) : null;', '')
    .replace(/action=\{mapHref \? \{[\s\S]*?\} : undefined\}/, () => '');
  assert.equal(/\bmapHref\b/.test(noLink), false, '入れ替えの確かめ：宣言も使う所も無い');
  assert.ok(listPinViolations(noLink, listPinOptionsOf(SCHED_PATH)).length > 0, '予定の「地図で開く」の導線を丸ごと外した画面は止める（予定 ↔ 地図の行き来は残す決まり）');
  bad(SCHED_PATH, 'useLocalSearchParams<{ date?: string | string[]; event?: string | string[]; tripId?: string | string[] }>()', 'useLocalSearchParams<{ date?: string | string[]; event?: string | string[] }>()', '予定の入口の型に tripId が無い');
  bad(MAP_PATH, 'useLocalSearchParams<{ place?: string | string[]; tripId?: string | string[] }>()', 'useLocalSearchParams<{ place?: string | string[] }>()', '地図の入口の型に tripId が無い');
  // 地図
  bad(MAP_PATH, 'const route = parseRouteTripId(params.tripId);', 'const route = parseRouteTripId(undefined);', '経路の引数を読まない');
  bad(MAP_PATH, 'parsePlaceParam(params.place, data.places, shownTripId)', 'parsePlaceParam(params.place, data.places, activeTripId)', 'place の検査を使用中の旅行で行う');
  bad(MAP_PATH, 'tripId: listTripId, openedGate: opened.gate', 'tripId: activeTripId, openedGate: opened.gate', '状態へ使用中の旅行');
  bad(MAP_PATH, 'resolveMapScreen(', 'resolveScheduleScreen(', '状態を決める関数を別の画面の物にする');
  bad(MAP_PATH, 'params: draftParams', "params: { lat: coordText(d.lat), lng: coordText(d.lng) }", '長押しの地点の追加へ tripId を渡さない');
  bad(MAP_PATH, 'routeAddParams(route, { lat: coordText(d.lat), lng: coordText(d.lng) })', "routeAddParams(route, { lat: coordText(d.lat), lng: coordText(d.lng), tripId: '1' })", '長押しの地点の追加へ別の旅行を直書き');
  bad(MAP_PATH, "opened.name !== null ? t('proplus.map.filter.thisTripNamed', { name: opened.name })", "activeTrip ? t('proplus.map.filter.thisTripNamed', { name: activeTrip.name })", '絞り込みの題を使用中の旅行の名前にする');
  bad(MAP_PATH, "router.push({ pathname: '/proplus/place-edit', params: { id: place.id } })", "router.push({ pathname: '/proplus/place-edit', params: { id: place.id, tripId: String(activeTripId) } })", '場所のカードを開く引数に使用中の旅行');
});

/** 一覧の画面の良い例（B1-S3 と同じ形。listPin の個別の例） */
const GOOD = [
  "const { tripId: tripParam } = useLocalSearchParams<{ tripId?: string | string[] }>();",
  'const activeTrip = useTripStore((s) => s.activeTrip);',
  'const activeTripId = activeTrip?.id ?? null;',
  'const route = parseRouteTripId(tripParam);',
  'const listTripId = screenTripId(route, activeTripId);',
  'const loadedTrip = useOpenedTrip(route);',
  'const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });',
  'const addParams = routeTripParams(route);',
  "const screen = resolveNotesScreen({ access, tripId: listTripId, openedGate: opened.gate });",
  "if (screen.kind === 'tripNotFound') return <Notice>{t('proplus.openedTrip.notFound')}</Notice>;",
  'const banner = openedTripBannerMessage(opened.banner);',
  '<Notice>{t(banner.key, banner.params)}</Notice>',
  "const a = () => router.push({ pathname: '/proplus/notes-edit', params: addParams });",
  "const b = (id: string) => router.push({ pathname: '/proplus/notes-edit', params: { id } });",
].join('\n');
const LISTS_GOOD = [
  GOOD.replace("const { tripId: tripParam }", 'const { kind: kindParam, scope: scopeParam, tripId: tripParam }').replace('useLocalSearchParams<{ tripId?: string | string[] }>()', 'useLocalSearchParams<{ kind?: string; scope?: string; tripId?: string | string[] }>()')
    .replace('resolveNotesScreen({ access, tripId: listTripId, openedGate: opened.gate })', 'resolveListsScreen({ access, tripId: listTripId, openedGate: opened.gate, openedBanner: opened.banner })')
    .replace('openedTripBannerMessage(opened.banner)', 'openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner))'),
  'const openSave = (h: RecordSaveHandoff) => {',
  '  putRecordName(h.params.memo);',
  '  openTab(internalHref(h));',
  '};',
].join('\n');

test('B3b-S2 listPin の抜け道（B3a の検品）：保存の画面を開く openTab の例外は `const openSave = (h: RecordSaveHandoff) =>` の中の1回だけ。`h` や `openSave` を別の物にした呼び出しは止まる', () => {
  const ok = (code) => assert.deepEqual(listPinViolations(code, { listsActions: true }), [], code);
  const bad = (code, why) => assert.ok(listPinViolations(code, { listsActions: true }).length > 0, why);
  ok(LISTS_GOOD);
  // 実物（lists.tsx）の形も通る
  assert.deepEqual(listPinViolations(codeOf('src/app/proplus/lists.tsx'), { listsActions: true }), []);
  // 検品の悪い例：`h` を別の物（追加の画面ではない行き先）にして openTab する（形 `internalHref(h)` だけを見ていた時は通った）
  bad(`${LISTS_GOOD}\nconst h = { pathname: '/proplus/reminders-edit' };\nopenTab(internalHref(h));`, '`h` を別の物にして、openSave の外から openTab する');
  bad(`${LISTS_GOOD}\nconst other = () => { const h = { pathname: '/proplus/reminders-edit' }; openTab(internalHref(h)); };`, '別の関数の中の `h`');
  bad(LISTS_GOOD.replace('  openTab(internalHref(h));', "  const h = { pathname: '/proplus/reminders-edit' };\n  openTab(internalHref(h));"), 'openSave の中で `h` を宣言し直す（引数の `h` を隠す）');
  bad(LISTS_GOOD.replace('(h: RecordSaveHandoff)', '(h: SomethingElse)'), '引数の型が違う');
  bad(LISTS_GOOD.replace('(h: RecordSaveHandoff)', '(h: RecordSaveHandoff, x: number)'), '引数が2つ');
  bad(LISTS_GOOD.replace('(h: RecordSaveHandoff)', '(g: RecordSaveHandoff)').replace('putRecordName(h.params.memo)', 'putRecordName(g.params.memo)'), '引数の名前が h でない（形 internalHref(h) の h は別の物）');
  bad(LISTS_GOOD.replace('const openSave = ', 'const openSaveX = '), '名前が openSave でない');
  bad(`${LISTS_GOOD}\nconst openSave = (h: RecordSaveHandoff) => { openTab(internalHref(h)); };`, 'openSave を2回宣言する');
  bad(LISTS_GOOD.replace('  openTab(internalHref(h));', '  openTab(internalHref(h));\n  openTab(internalHref(h));'), '1回しか許さない（同じ関数の中で2回呼ぶ）');
  bad(`${LISTS_GOOD}\nconst go = (g: RecordSaveHandoff) => openTab(internalHref(g));`, '別の名前の関数での openTab');
  // 変異検査（B3b-66）の指摘で足した悪い例：`openSave` の中では呼ばず、外から `internalHref(h)`（`h` は openSave の引数1つだけ＝外の `h` は別の物）で openTab する
  bad(`${LISTS_GOOD.replace('  openTab(internalHref(h));\n', '')}\nconst z = () => openTab(internalHref(h));`, 'openSave の外の openTab（openSave の中の範囲だけ許す）');
  assert.equal(LISTS_GOOD.replace('  openTab(internalHref(h));\n', '').includes('openTab'), false, '入れ替えの確かめ：openSave の中の呼び出しを外した');
  bad(`${LISTS_GOOD}\nconst once = (h: RecordSaveHandoff) => openTab(internalHref(h));`, 'openSave の外の、同じ形の関数（h は引数の1つだけだが openSave ではない）');
  // UX-02 U9a：openSave の中の形のほかの `openTab` は、直書き・2 回目・別名・前の `navigate` も止める
  bad(`${LISTS_GOOD}\nconst away = () => openTab('/proplus/reminders-edit');`, '直書きの行き先');
  bad(`${LISTS_GOOD}\nconst away = () => openTab({ pathname: '/proplus/reminders-edit', params: addParams });`, '追加の画面へ、引数の形を整えた openTab');
  bad(`${LISTS_GOOD}\nconst go = openTab;`, '別名');
  bad(LISTS_GOOD.replace('openTab(internalHref(h));', "openTab('/translation');"), 'openSave の中で別の行き先');
  bad(LISTS_GOOD.replace('openTab(internalHref(h));', 'router.navigate(internalHref(h));'), '前の navigate は (tabs) が 2 枚になる');
  bad(LISTS_GOOD.replace('openTab(internalHref(h));', 'router.dismissTo(internalHref(h));'), 'router を直に使わない');
  // 例外は、リストの一覧以外では使えない（ほかの画面の既定の規則）
  assert.ok(listPinViolations(LISTS_GOOD, {}).length > 0);
});

test('B3b-S3 listPin の抜け道（B3a の検品）：追加の引数の基（base）に tripId・展開・計算した欄の名前を入れない。作った変数は `params: 変数` の形だけで使う（作った後に tripId を書き換えない）', () => {
  const ok = (code) => assert.deepEqual(listPinViolations(code), [], code);
  const bad = (code, why) => assert.ok(listPinViolations(code).length > 0, why);
  ok(GOOD);
  // routeAddParams の基（良い例：mode など画面が要る他の引数）
  ok(`${GOOD}\nconst imageParams = routeAddParams(route, { mode: 'image' });\nconst p = () => router.push({ pathname: '/proplus/notes-edit', params: imageParams });`);
  // 検品の悪い例：基に別の旅行の id を直書き（関数は `tripId` を足す唯一の欄のはずが、直書きが残る）
  const P = (decl) => `${GOOD}\n${decl}\nconst p = () => router.push({ pathname: '/proplus/notes-edit', params: x });`;
  bad(P("const x = routeAddParams(route, { mode: 'image', tripId: '7' });"), 'tripId の直書き');
  bad(P("const x = routeAddParams(route, { tripId: '7', mode: 'image' });"), 'tripId の直書き（先頭）');
  bad(P("const x = routeAddParams(route, { 'tripId': '7' });"), '文字の名前の tripId');
  bad(P("const x = routeAddParams(route, { ...other, mode: 'image' });"), '展開');
  bad(P("const x = routeAddParams(route, { [key]: '7' });"), '計算した欄の名前');
  bad(P("const x = routeAddParams(ROUTE_TRIP_NONE, { mode: 'image' });"), 'route でなく none から作る');
  bad(P("const x = routeAddParams(otherRoute, { mode: 'image' });"), '別の経路の値から作る');
  // B4 の検品の小の直し：作った変数を `router` へ渡さない使い方（`console.log(zz)`）でも、第1引数が `route` でなければ止まる。
  // この形は、宣言の形（第1引数が `route`）でだけ引数の変数に数えるので `paramVars` に入らず、`params: 変数` の確かめも通らない＝**第1引数の確かめ（`routeAddParams(ROUTE_X, …)`）だけ**が止める
  // （第1引数の確かめを外した変異 B3b-72 が、この例なしでは生き残った）。止める理由が**その1つだけ**であることまで確かめる
  assert.deepEqual(listPinViolations(`${GOOD}\nconst zz = routeAddParams(ROUTE_X, { mode: 'image' });\nconsole.log(zz);`).map((v) => v.text), ['routeAddParams(ROUTE_X, …)'], '第1引数が route でない・router に渡さない');
  assert.deepEqual(listPinViolations(`${GOOD}\nconst zz = routeAddParams(route, { mode: 'image' });\nconsole.log(zz);`).filter((v) => v.text.startsWith('routeAddParams(')), [], '対照：第1引数が route なら、この確かめは出ない（引数の変数の使い方の確かめが止める）');
  // 検品の悪い例：`routeTripParams(route)` の結果を作った後に書き換える
  bad(`${GOOD}\nconst p2 = routeTripParams(route);\np2.tripId = '7';\nconst q = () => router.push({ pathname: '/proplus/notes-edit', params: p2 });`, '作った後に p2.tripId を代入');
  bad(`${GOOD}\nconst p2 = routeTripParams(route);\np2['tripId'] = '7';\nconst q = () => router.push({ pathname: '/proplus/notes-edit', params: p2 });`, '添字で代入');
  bad(`${GOOD}\nconst p2 = routeTripParams(route);\nObject.assign(p2, { tripId: '7' });\nconst q = () => router.push({ pathname: '/proplus/notes-edit', params: p2 });`, 'Object.assign で書き換える');
  bad(`${GOOD}\nconst p2 = routeTripParams(route);\nconst q = () => router.push({ pathname: '/proplus/notes-edit', params: { ...p2, tripId: '7' } });`, '展開して tripId を上書き');
  bad(`${GOOD}\nconst q = () => router.push({ pathname: '/proplus/notes-edit', params: addParams.tripId });`, '作った変数の中身だけを渡す');
  bad(`${GOOD}\nconst q = mutate(addParams);`, '作った変数を別の関数へ渡す');
  // 同じ名前の宣言がファイルに1つだけ（別の場所の同じ名前の変数で、確かめをすり抜けない）
  bad(`${GOOD}\nconst r = () => { const addParams = { tripId: '7' }; router.push({ pathname: '/proplus/notes-edit', params: addParams }); };`, '入れ子の関数の中で同じ名前を宣言し直す');
  bad(`${GOOD}\nconst r = (addParams: { tripId: string }) => router.push({ pathname: '/proplus/notes-edit', params: addParams });`, '引数で同じ名前を隠す');
  bad(`${GOOD}\nconst addParams = routeTripParams(route);`, '同じ名前の宣言が2つ');
  // 実物の画面は規則を守っている（A: 追加の引数の変数を使う画面）
  for (const p of ['src/app/proplus/attachments.tsx', 'src/app/proplus/lists.tsx', MAP_PATH]) assert.deepEqual(listPinViolations(codeOf(p), listPinOptionsOf(p)), [], p);
});

// ─── リストを写す画面の文（B3a の検品の小の直し） ────────────────────────────────────

test('B3b-14 写す画面の文（核）：写す先の旅行の名前は、使用中と違う旅行へ写す時だけ文に入る。使用中の旅行へ写す時は今まで通りの文（キー・値とも変わらない）', () => {
  assert.equal(L.copyDestName({ kind: 'none' }), null);
  assert.equal(L.copyDestName({ kind: 'notFound' }), null);
  assert.equal(L.copyDestName({ kind: 'other', name: '京都' }), '京都');
  assert.equal(L.copyDestName({ kind: 'ended', name: '沖縄' }), '沖縄');
  assert.equal(L.copyDestName({ kind: 'other', name: '' }), null, '名前が空なら今まで通りの文');
  assert.deepEqual(L.copyIntroMessage(null), { key: 'proplus.lists.copy.intro' });
  assert.deepEqual(L.copyIntroMessage('京都'), { key: 'proplus.lists.copy.introTo', params: { to: '京都' } });
  const plain = { tripId: 2, name: 'ローマ', count: 3, alreadyCopied: 0 };
  const known = { ...plain, alreadyCopied: 2 };
  // 使用中の旅行へ写す：今まで通り（単位 lists-screen-view.test.mjs の期待と同じ・2 引数目を渡さなくても同じ）
  assert.deepEqual(L.copyConfirmMessage(plain), { key: 'proplus.lists.copy.confirm.body', params: { name: 'ローマ', count: 3 } });
  assert.deepEqual(L.copyConfirmMessage(plain, null), L.copyConfirmMessage(plain));
  assert.deepEqual(L.copyConfirmMessage(known), { key: 'proplus.lists.copy.confirm.bodyAlready', params: { name: 'ローマ', count: 3, already: 2 } });
  // 別の旅行へ写す：写す先の名前（to）を入れた文
  assert.deepEqual(L.copyConfirmMessage(plain, '京都'), { key: 'proplus.lists.copy.confirm.bodyTo', params: { name: 'ローマ', count: 3, to: '京都' } });
  assert.deepEqual(L.copyConfirmMessage(known, '京都'), { key: 'proplus.lists.copy.confirm.bodyAlreadyTo', params: { name: 'ローマ', count: 3, already: 2, to: '京都' } });
  // 日本語の文：別の旅行へ写す文は「今の旅行」と言わず、旅行の名前を言う。使用中の旅行へ写す文は今まで通り
  const say = (m) => T(m.key, m.params);
  assert.equal(say(L.copyConfirmMessage(plain)), '「ローマ」の持ち物3件を、今の旅行へ追加します。');
  assert.equal(say(L.copyConfirmMessage(plain, '京都')), '「ローマ」の持ち物3件を、旅行「京都」へ追加します。');
  assert.equal(say(L.copyConfirmMessage(known, '京都')), '「ローマ」の持ち物3件を、旅行「京都」へ追加します。写し済み：2件（もう一度追加されます）。');
  assert.equal(say(L.copyIntroMessage(null)), '選んだ旅行の持ち物を、今の旅行へ新しい項目として追加します。チェックは外れた状態になり、元の旅行の持ち物は変わりません。');
  assert.ok(say(L.copyIntroMessage('京都')).includes('旅行「京都」へ'));
  for (const m of [L.copyIntroMessage('京都'), L.copyConfirmMessage(plain, '京都'), L.copyConfirmMessage(known, '京都')]) assert.equal(say(m).includes('今の旅行'), false, m.key);
});

test('B3b-15 写す画面の文（辞書）：新しい3つのキーは13言語すべてにあり、差し込みは基の文の欄に to を足したもの・複数形の形は基の文と同じ。差し込んだ名前が文に入る', () => {
  assert.equal(APP_LANGUAGES.length, 13);
  const PAIRS = [['proplus.lists.copy.intro', 'proplus.lists.copy.introTo'], ['proplus.lists.copy.confirm.body', 'proplus.lists.copy.confirm.bodyTo'], ['proplus.lists.copy.confirm.bodyAlready', 'proplus.lists.copy.confirm.bodyAlreadyTo']];
  const formsOf = (v) => (typeof v === 'string' ? { other: v } : v);
  for (const lang of APP_LANGUAGES) {
    const tt = createTranslator(DICTIONARIES, lang);
    for (const [baseKey, toKey] of PAIRS) {
      const base = DICTIONARIES[lang][baseKey];
      const to = DICTIONARIES[lang][toKey];
      assert.ok(to !== undefined, `${lang}: ${toKey}`);
      assert.deepEqual(Object.keys(formsOf(to)).sort(), Object.keys(formsOf(base)).sort(), `${lang}: ${toKey} の複数形の形が基の文と同じ`);
      for (const [form, text] of Object.entries(formsOf(to))) {
        const want = new Set([...placeholdersOf(formsOf(base)[form]), 'to']);
        assert.deepEqual(new Set(placeholdersOf(text)), want, `${lang}: ${toKey}.${form} の差し込み`);
      }
      // 差し込んだ旅行の名前が文に入る（欄の書き間違い・訳し忘れで名前が出ない文を止める）
      const params = { name: '元の旅行ZZ', count: 2, already: 1, to: '先の旅行YY' };
      const said = tt(toKey, params);
      assert.ok(said.includes('先の旅行YY'), `${lang}: ${toKey} に写す先の名前が入る`);
      if (baseKey !== 'proplus.lists.copy.intro') assert.ok(said.includes('元の旅行ZZ'), `${lang}: ${toKey} に写す元の名前が入る`);
    }
  }
  // ja・en：「今の旅行」「current trip」の言い方を、別の旅行へ写す文では使わない
  for (const [, toKey] of PAIRS) {
    for (const v of Object.values(formsOf(DICTIONARIES.ja[toKey]))) assert.equal(v.includes('今の旅行'), false, `ja ${toKey}`);
    for (const v of Object.values(formsOf(DICTIONARIES.en[toKey]))) assert.equal(/current trip/i.test(v), false, `en ${toKey}`);
  }
});

test('B3b-16 写す画面（lists-copy.tsx）の結線：説明の文・確認の文は、写す先の旅行の名前（copyDestName）を通して決める。直書きの「今の旅行」の文のキーを画面へ書かない', () => {
  const code = codeOf('src/app/proplus/lists-copy.tsx');
  assert.ok(code.includes('const destName = copyDestName(banner);'));
  assert.ok(code.includes('const intro = copyIntroMessage(destName);'));
  assert.ok(code.includes('{t(intro.key, intro.params)}'));
  assert.ok(code.includes('const message = copyConfirmMessage(source, destName);'));
  assert.equal(code.includes("t('proplus.lists.copy.intro')"), false, '説明の文のキーを直接書かない');
  assert.equal(code.includes('proplus.lists.copy.confirm'), code.includes("t('proplus.lists.copy.confirm.title')") && code.includes("t('proplus.lists.copy.confirm.button')"), '確認の文のキーは、題とボタンだけを直接書く（本文は核が決める）');
  assert.equal(/copyConfirmMessage\(source\)/.test(code), false);
});
