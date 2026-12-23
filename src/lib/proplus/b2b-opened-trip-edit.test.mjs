/**
 * H-X25 5-B（B2b）：予定の編集（event-edit）・場所の編集（place-edit）が、経路の引数 `tripId` で開いた旅行（終了した旅行でもよい）を扱う道。
 * 状態の表（`resolveEventEdit`・`resolvePlaceEdit` の `openedGate`）・経路 → 見え方 → 状態 → 下書きの通し（独立に書いた表）・フォームの旅行の行（`eventFormTrip`）・
 * 新しい予定の既定の日・旅行の期間・タイムゾーン（開いている旅行から）・地図の導線（`placeMapHref`）・「経路の無い利用は今まで通り」・
 * 場所の入口の引数の変更（D11）・画面の結線と静的な規則（正しい書き方は止めず、誤った書き方は止める）を確かめる。
 * 守ること：形が違う引数は使用中の旅行へ落とさない（場所は、旅行なしの場所も作らない）・旅行の行が見つからない/読めない時は noTrip と別の状態・読んでいる間は loading・
 * 追加の旅行は経路の旅行が先・編集（id で開く）は openedGate を見ない（その項目自身の旅行）・「終了」を解かない・旅行を勝手に選ばない（使用中の旅行・設定・DB は変えない）。
 * 題の先頭の `B2b-N` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const { seeded } = await import('./proplus-v2-fixtures.mjs');
const E = await import('./events-screen-core.ts');
const P = await import('./places-screen-core.ts');
const N = await import('./schedule-nav-core.ts');
const Core = await import('./opened-trip-core.ts');
const Names = await import('./trip-names-core.ts');
const Static = await import('./proplus-static-sources.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const EVENT_PATH = 'src/app/proplus/event-edit.tsx';
const PLACE_PATH = 'src/app/proplus/place-edit.tsx';
const EV = stripComments(read('../../app/proplus/event-edit.tsx'));
const PL = stripComments(read('../../app/proplus/place-edit.tsx'));

const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }];
const GATES = [undefined, 'ready', 'loading', 'missing'];

/** 上の4つの状態（hidden → loading → blocked → blocked〈deleteIncomplete〉→ upsell）を、独立に書いた表で返す。当たらなければ null */
function gateWant(access, loadStatus, deleteIncomplete) {
  if (access === 'hidden') return { kind: 'hidden' };
  if (loadStatus.status === 'loading') return { kind: 'loading' };
  if (loadStatus.status === 'blocked') return { kind: 'blocked', reason: loadStatus.reason };
  if (deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (access === 'upsell') return { kind: 'upsell' };
  return null;
}
const canWrite = (access, loadStatus, deleteIncomplete) => access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty') && !deleteIncomplete;

// ─── 材料 ──────────────────────────────────────────────────────────────────────────────

const { s: SEED } = seeded();
const ev = (id, tripId, tz, startsLocal, deletedAt = null) => ({ ...SEED.events[0], id, tripId, tz, startsLocal, deletedAt, title: `T-${id}` });
const pl = (id, tripId, lat, lng, deletedAt = null) => ({ ...SEED.places[0], id, tripId, lat, lng, deletedAt, name: `P-${id}` });

/** 使用中の旅行（store の行：期間つき）。5 は進行中の旅行 */
const A5 = { id: 5, name: '使用中の旅', started_at: '2026-12-01T09:00:00', ended_at: '2026-12-10' };
const ENDED9 = { status: 'ready', trip: { id: 9, name: 'ローマ', ended: true, started_at: '2026-03-01T00:00:00', ended_at: '2026-03-10' } };
const OPEN9 = { status: 'ready', trip: { id: 9, name: 'パリ', ended: false, started_at: '2026-05-01', ended_at: null } };
const ENDED8_NOSTART = { status: 'ready', trip: { id: 8, name: '日付なし', ended: true, started_at: null, ended_at: '2026-02-20' } };
const IDLE = { status: 'idle', trip: null };
const LOAD = { status: 'loading', trip: null };
const GONE = { status: 'ready', trip: null };
const FAILED = { status: 'failed', trip: null };
const ENDED_BANNER = { key: 'proplus.openedTrip.ended', params: { name: 'ローマ' } };
const OTHER_BANNER = { key: 'proplus.openedTrip.other', params: { name: 'パリ' } };
const NOT_FOUND_BANNER = { key: 'proplus.openedTrip.notFound' };
const INVALID_RAWS = ['0', '012', '-1', '1.0', '1.5', ' 1', '1e3', '１', 'abc', '', null, ['5'], '99999999999999999', '9007199254740992'];

// ─── 予定：状態の表 ─────────────────────────────────────────────────────────────────────

test('B2b-1 予定の追加の状態：openedGate × アクセス × 読み込みの状態 × 旅行の有無の全組が、独立に書いた表と同じ（loading・見つからない旅行は noTrip より先）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) for (const openedGate of GATES) {
    n++;
    const got = E.resolveEventEdit({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate, eventId: null, events: [], deleting: false });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}/${openedGate}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      if (!canWrite(access, loadStatus, deleteIncomplete)) want = { kind: 'denied' };
      else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' }; // 保存の結果が分からない間は、旅行の読み込みより先に理由の案内
      else if (openedGate === 'loading') want = { kind: 'loading' };
      else if (openedGate === 'missing') want = { kind: 'tripNotFound' }; // noTrip（使用中の旅行が無い）とは別
      else if (tripId === null) want = { kind: 'noTrip' };
      else want = { kind: 'form', mode: 'create', tripId, editable: true, notice: null };
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4);
});

test('B2b-2 予定の編集（id で開く）：openedGate を見ない（見つからない・読み込み中でも開ける）。保存先はその予定自身の旅行（終了した旅行でも）。消えた予定は notFound', () => {
  const events = [ev('ev1', 1, 'Asia/Tokyo', '2026-12-02T10:00'), ev('ev9', 9, 'Europe/Rome', '2026-03-02T10:00'), ev('dead', 9, 'Europe/Rome', '2026-03-03T10:00', '2026-11-02T00:00:00.000Z')];
  let n = 0;
  for (const access of ['read_only', 'full']) for (const saveUnknown of [false, true]) for (const eventId of ['ev1', 'ev9', 'dead', 'gone']) for (const deleting of [false, true]) {
    const base = { access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown, eventId, events, deleting };
    const plain = E.resolveEventEdit({ ...base, tripId: 5 });
    for (const extra of [{ tripId: null }, { tripId: 5, openedGate: 'ready' }, { tripId: 5, openedGate: 'missing' }, { tripId: 5, openedGate: 'loading' }, { tripId: null, openedGate: 'missing' }]) {
      n++;
      assert.deepEqual(E.resolveEventEdit({ ...base, ...extra }), plain, `${access}/${saveUnknown}/${eventId}/${deleting}/${JSON.stringify(extra)}`);
    }
    if (eventId === 'ev9') assert.equal(plain.tripId, 9, '保存先は予定自身の旅行（終了した 9。使用中の 5 ではない）');
    if (eventId === 'gone' || (eventId === 'dead' && !deleting)) assert.equal(plain.kind, 'notFound', '消えた予定は、旅行が見つからなくても notFound（tripNotFound ではない）');
  }
  assert.equal(n, 2 * 2 * 4 * 2 * 5);
});

// ─── 場所：状態の表 ─────────────────────────────────────────────────────────────────────

test('B2b-3 場所の追加の状態：openedGate × アクセス × 読み込みの状態 × 旅行の有無の全組が、独立に書いた表と同じ（旅行なしでも追加できる・ただし見つからない旅行では止める）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) for (const openedGate of GATES) {
    n++;
    const got = P.resolvePlaceEdit({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate, placeId: null, places: [], deleting: false });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}/${openedGate}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      if (!canWrite(access, loadStatus, deleteIncomplete)) want = { kind: 'denied' };
      else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' };
      else if (openedGate === 'loading') want = { kind: 'loading' };
      else if (openedGate === 'missing') want = { kind: 'tripNotFound' }; // 旅行なし（null）の場所を黙って作らない
      else want = { kind: 'form', mode: 'create', tripId, editable: true, notice: null }; // 引数が無ければ、旅行が無くても追加できる（今まで通り）
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4);
});

test('B2b-4 場所の編集（id で開く）：openedGate を見ない。保存先はその場所自身の旅行（旅行を持たない場所は null）。消えた場所は notFound', () => {
  const places = [pl('p1', 1, null, null), pl('p9', 9, 35.1, 139.2), pl('pn', null, null, null), pl('dead', 9, null, null, '2026-11-02T00:00:00.000Z')];
  let n = 0;
  for (const access of ['read_only', 'full']) for (const saveUnknown of [false, true]) for (const placeId of ['p1', 'p9', 'pn', 'dead', 'gone']) for (const deleting of [false, true]) {
    const base = { access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown, placeId, places, deleting };
    const plain = P.resolvePlaceEdit({ ...base, tripId: 5 });
    for (const extra of [{ tripId: null }, { tripId: 5, openedGate: 'ready' }, { tripId: 5, openedGate: 'missing' }, { tripId: 5, openedGate: 'loading' }, { tripId: null, openedGate: 'missing' }]) {
      n++;
      assert.deepEqual(P.resolvePlaceEdit({ ...base, ...extra }), plain, `${access}/${saveUnknown}/${placeId}/${deleting}/${JSON.stringify(extra)}`);
    }
    if (placeId === 'p9') assert.equal(plain.tripId, 9);
    if (placeId === 'pn') assert.equal(plain.tripId, null);
    if (placeId === 'gone' || (placeId === 'dead' && !deleting)) assert.equal(plain.kind, 'notFound');
  }
  assert.equal(n, 2 * 2 * 5 * 2 * 5);
});

// ─── フォームの旅行の行・既定の日・期間・タイムゾーン ───────────────────────────────────────

test('B2b-5 eventFormTrip：使用中の旅行の行（id が同じ）→ 読んだ経路の旅行の行（読み終えていて id が同じ）→ null。別の旅行の行は混ぜない', () => {
  const table = [
    // [名前, 予定の旅行, 使用中の行, 読み込み, 期待]
    ['使用中と同じ旅行（経路は使用中を指す・行は待たない）', 5, A5, IDLE, A5],
    ['使用中と同じ旅行・読み込みが別の旅行でも使用中の行が先', 5, A5, ENDED9, A5],
    ['終了した旅行の行（読み終えた）', 9, A5, ENDED9, { id: 9, started_at: '2026-03-01T00:00:00', ended_at: '2026-03-10' }],
    ['終了した旅行の行・使用中の旅行が無い', 9, null, ENDED9, { id: 9, started_at: '2026-03-01T00:00:00', ended_at: '2026-03-10' }],
    ['読み込み中は行なし', 9, A5, LOAD, null],
    ['読み込みの前（idle）は行なし', 9, A5, IDLE, null],
    ['消えた旅行は行なし', 9, A5, GONE, null],
    ['読めない旅行は行なし', 9, A5, FAILED, null],
    ['読んだ行が別の旅行（id が違う）なら使わない', 5, null, ENDED9, null],
    ['読んだ行が別の旅行なら使わない（予定の旅行 9・読んだ行は 8）', 9, A5, ENDED8_NOSTART, null],
    ['使用中の旅行が別・経路なし（別の旅行の予定を id で開いた）は行なし（今まで通り期間を出さない）', 7, A5, IDLE, null],
    ['日付の無い行は日付が null のまま', 8, A5, ENDED8_NOSTART, { id: 8, started_at: null, ended_at: '2026-02-20' }],
  ];
  for (const [label, formTripId, activeTrip, loaded, want] of table) assert.deepEqual(E.eventFormTrip({ formTripId, activeTrip, loaded }), want, label);
});

/**
 * 画面（event-edit）が追加の時に組む通りに、経路の引数から開く（画面の中の式を独立に書き直したもの。静的な試験が画面と同じ形かを見る）：
 * 経路 → 見え方 → 状態 → フォームの旅行の行 → 下書き（既定の日・タイムゾーン）・期間・案内
 */
function eventAddScreen({ raw, activeTrip, loaded, events, dateParam, deviceTz = 'UTC', today = '2026-12-04', access = 'full' }) {
  const route = Core.parseRouteTripId(raw);
  const activeTripId = activeTrip?.id ?? null;
  const opened = Core.openedTripView({ route, activeTrip, loaded });
  const pin = Core.settleOpenedPin(Core.initialOpenedPin(activeTripId, route), activeTripId, route);
  const state = E.resolveEventEdit({
    access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: pin.tripId, openedGate: opened.gate, eventId: null, events, deleting: false,
  });
  const banner = Core.openedTripBannerMessage(opened.banner);
  if (state.kind !== 'form') return { kind: state.kind, banner };
  const formTrip = E.eventFormTrip({ formTripId: state.tripId, activeTrip, loaded });
  const draft = E.openEventDraft({ event: null, dateParam, formTrip, lastTz: E.eventLastTz(events, state.tripId), deviceTz, today });
  const range = E.eventTripRange({ formTripId: state.tripId, activeTrip: formTrip });
  return { kind: 'form', tripId: state.tripId, date: draft.date, tz: draft.tz, range, banner, backParams: Core.routeTripParams(route), key: pin.key };
}

const EVENTS = [
  ev('a1', 5, 'Europe/Paris', '2026-12-02T10:00'),
  ev('a2', 5, 'Asia/Tokyo', '2026-12-03T10:00'),
  ev('r1', 9, 'Europe/Rome', '2026-03-02T10:00'),
  ev('r2', 9, 'America/New_York', '2026-03-04T10:00', '2026-11-02T00:00:00.000Z'), // 消した予定は数えない
];

test('B2b-6 通し（予定の追加）：既定の日・期間・タイムゾーンは、開いている旅行から（使用中の旅行ではない）。終了した旅行でも同じ。引数なし・使用中と同じ旅行は今まで通り', () => {
  const R5 = { startDate: '2026-12-01', endDate: '2026-12-10' };
  const R9 = { startDate: '2026-03-01', endDate: '2026-03-10' };
  const table = [
    // [名前, 引数, 使用中, 読み込み, 日付の引数, 期待（key は別に見る）]
    ['引数なし・使用中あり（今まで通り：使用中の旅行の開始日・最後の予定のタイムゾーン）', undefined, A5, IDLE, undefined, { kind: 'form', tripId: 5, date: '2026-12-01', tz: 'Asia/Tokyo', range: R5, banner: null, backParams: undefined }],
    ['終了した旅行：その旅行の開始日・期間・最後の予定のタイムゾーン', '9', A5, ENDED9, undefined, { kind: 'form', tripId: 9, date: '2026-03-01', tz: 'Europe/Rome', range: R9, banner: ENDED_BANNER, backParams: { tripId: '9' } }],
    ['終了した旅行・使用中の旅行が無い', '9', null, ENDED9, undefined, { kind: 'form', tripId: 9, date: '2026-03-01', tz: 'Europe/Rome', range: R9, banner: ENDED_BANNER, backParams: { tripId: '9' } }],
    ['終了していない別の旅行：案内は other・日付はその旅行の開始日・期間の終わりは null', '9', A5, OPEN9, undefined, { kind: 'form', tripId: 9, date: '2026-05-01', tz: 'Europe/Rome', range: { startDate: '2026-05-01', endDate: null }, banner: OTHER_BANNER, backParams: { tripId: '9' } }],
    ['終了した旅行に予定が無い：タイムゾーンは端末（D9）・使用中の旅行の最後の予定のタイムゾーンではない・開始日が無ければ今日', '8', A5, ENDED8_NOSTART, undefined, { kind: 'form', tripId: 8, date: '2026-12-04', tz: 'UTC', range: { startDate: null, endDate: '2026-02-20' }, banner: { key: 'proplus.openedTrip.ended', params: { name: '日付なし' } }, backParams: { tripId: '8' } }],
    ['日付の引数（カレンダーで選んだ日）は旅行の開始日より先', '9', A5, ENDED9, '2026-03-05', { kind: 'form', tripId: 9, date: '2026-03-05', tz: 'Europe/Rome', range: R9, banner: ENDED_BANNER, backParams: { tripId: '9' } }],
    ['使用中と同じ旅行（行は待たない・案内なし）：使用中の行の期間', '5', A5, IDLE, undefined, { kind: 'form', tripId: 5, date: '2026-12-01', tz: 'Asia/Tokyo', range: R5, banner: null, backParams: { tripId: '5' } }],
    ['読み込み中', '9', A5, LOAD, undefined, { kind: 'loading', banner: null }],
    ['読み込みの前（idle）の別の旅行', '9', A5, IDLE, undefined, { kind: 'loading', banner: null }],
    ['消えた旅行', '9', A5, GONE, undefined, { kind: 'tripNotFound', banner: NOT_FOUND_BANNER }],
    ['読めない', '9', A5, FAILED, undefined, { kind: 'tripNotFound', banner: NOT_FOUND_BANNER }],
    ['引数なし・使用中なし', undefined, null, IDLE, undefined, { kind: 'noTrip', banner: null }],
  ];
  for (const [label, raw, activeTrip, loaded, dateParam, want] of table) {
    const { key, ...got } = eventAddScreen({ raw, activeTrip, loaded, events: EVENTS, dateParam });
    assert.deepEqual(got, want, label);
    if (want.kind === 'form') assert.equal(typeof key, 'string', label);
  }
  // 形が違う引数は、使用中の旅行へ追加させない（どの経路でも、使用中の旅行の id・日付・タイムゾーンが出ない）
  for (const raw of INVALID_RAWS) for (const activeTrip of [A5, null]) {
    const r = eventAddScreen({ raw, activeTrip, loaded: IDLE, events: EVENTS });
    assert.deepEqual(r, { kind: 'tripNotFound', banner: NOT_FOUND_BANNER }, `${JSON.stringify(raw)}/${activeTrip?.id ?? '-'}`);
  }
  // 見るだけの人は、終了した旅行へ追加の画面を開いても入力欄を出さない（denied。旅行の読み込みより先）
  assert.equal(eventAddScreen({ raw: '9', activeTrip: A5, loaded: ENDED9, events: EVENTS, access: 'read_only' }).kind, 'denied');
  assert.equal(eventAddScreen({ raw: '9', activeTrip: A5, loaded: GONE, events: EVENTS, access: 'read_only' }).kind, 'denied');
  // 経路の引数が変わると鍵が変わる（フォームを作り直す：別の旅行の下書きを持ち越さない）
  const key = (raw, loaded) => eventAddScreen({ raw, activeTrip: A5, loaded, events: EVENTS }).key;
  assert.notEqual(key('9', ENDED9), key('5', IDLE));
  assert.notEqual(key('9', ENDED9), key(undefined, IDLE));
});

test('B2b-7 期間の外の警告：終了した旅行では、その旅行の期間で出す（使用中の旅行の期間ではない）。期間の中は出さない', () => {
  const draft = (date) => ({ title: 'Lunch', kind: 'meal', allDay: false, date, time: '12:00', endTime: '', endDate: '', endsTz: '', tz: 'Europe/Rome', placeId: null, memo: '' });
  const range9 = eventAddScreen({ raw: '9', activeTrip: A5, loaded: ENDED9, events: EVENTS }).range;
  const warn = (date, range) => E.eventSaveWarnings({ draft: draft(date), tripId: 9, tripRange: range, t: tJa });
  assert.deepEqual(warn('2026-03-05', range9), [], '終了した旅行の期間の中');
  assert.deepEqual(warn('2026-12-05', range9), [tJa('proplus.event.warning.afterTrip')], '終了した旅行の期間の後（使用中の旅行の期間の中の日付でも警告）');
  assert.deepEqual(warn('2026-02-27', range9), [tJa('proplus.event.warning.beforeTrip')]);
  // 使用中の旅行の行をそのまま渡しても、別の旅行の予定の期間にはならない（期間を出さない：旧い式の約束は変えない）
  assert.equal(E.eventTripRange({ formTripId: 9, activeTrip: A5 }), undefined);
});

test('B2b-8 経路の無い利用は今まで通り（予定）：旧い式（使用中の旅行の行で期間・既定の日）と、経路なし（読み込み idle）の全組で同じ', () => {
  const old = (activeTrip, tripId) => (activeTrip && activeTrip.id === tripId ? { startDate: activeTrip.started_at?.slice(0, 10) ?? null, endDate: activeTrip.ended_at?.slice(0, 10) ?? null } : undefined);
  let n = 0;
  for (const activeTrip of [null, A5, { id: 2, started_at: null, ended_at: null }, { id: 1, started_at: null, ended_at: undefined }, { id: 1 }]) for (const tripId of [1, 2, 5, 9]) {
    n++;
    const formTrip = E.eventFormTrip({ formTripId: tripId, activeTrip, loaded: IDLE });
    assert.deepEqual(E.eventTripRange({ formTripId: tripId, activeTrip: formTrip }), old(activeTrip, tripId), `${JSON.stringify(activeTrip)}/${tripId}`);
    // 既定の日：使用中の旅行の予定なら使用中の旅行の開始日・別の旅行の予定を id で開いた時は行なし（今日）
    for (const dateParam of [undefined, '2026-12-05']) {
      const got = E.openEventDraft({ event: null, dateParam, formTrip, lastTz: undefined, deviceTz: 'UTC', today: '2026-12-04' }).date;
      const oldDate = dateParam ?? (activeTrip && activeTrip.id === tripId ? activeTrip.started_at?.slice(0, 10) : undefined) ?? '2026-12-04';
      assert.equal(got, oldDate, `${JSON.stringify(activeTrip)}/${tripId}/${dateParam}`);
    }
  }
  assert.equal(n, 5 * 4);
  // 経路なしの追加の画面：使用中の旅行の予定と同じ結果（B2b-6 の1行目）。保存先は固定した使用中の旅行
  const r = eventAddScreen({ raw: undefined, activeTrip: A5, loaded: IDLE, events: EVENTS });
  assert.equal(r.tripId, 5);
  assert.equal(r.banner, null);
  assert.equal(r.backParams, undefined);
});

// ─── 地図の導線 ──────────────────────────────────────────────────────────────────────────

test('B2b-9 placeMapHref：開いている旅行の場所だけ。開いている旅行が使用中と違う時だけ行き先へ tripId を足す。経路が無い利用は今まで通り', () => {
  const places = [pl('p5', 5, 1, 2), pl('p9', 9, 3, 4), pl('pn', 9, null, null), pl('pd', 9, 1, 2, '2026-11-02T00:00:00.000Z'), pl('p0', null, 1, 2)];
  const href = (place, tripId) => (tripId === undefined ? { pathname: '/proplus/map', params: { place } } : { pathname: '/proplus/map', params: { place, tripId: String(tripId) } });
  assert.deepEqual(N.placeMapHref('p5', places, 5, 5), href('p5'), '使用中の旅行の場所');
  assert.deepEqual(N.placeMapHref('p5', places, 5), href('p5'), '使用中の旅行を省いた呼び方（今まで通り）');
  assert.deepEqual(N.placeMapHref('p9', places, 9, 5), href('p9', 9), '開いている旅行（終了した旅行）の場所：tripId を足す');
  assert.deepEqual(N.placeMapHref('p9', places, 9, null), href('p9', 9), '使用中の旅行が無い');
  assert.equal(N.placeMapHref('p5', places, 9, 5), null, '開いている旅行の場所ではない（使用中の旅行の場所）');
  assert.equal(N.placeMapHref('p9', places, 5, 5), null, '開いている旅行（使用中）の場所ではない');
  assert.equal(N.placeMapHref('pn', places, 9, 5), null, '座標が無い');
  assert.equal(N.placeMapHref('pd', places, 9, 5), null, '消した場所');
  assert.equal(N.placeMapHref('p0', places, 9, 5), null, '旅行を持たない場所');
  assert.equal(N.placeMapHref(null, places, 9, 5), null);
  assert.equal(N.placeMapHref('p9', places, null, 5), null, '開いている旅行が無い');
  // 経路の無い利用（開いている旅行 = 使用中）は、旧い式（使用中の旅行の場所・座標あり・消えていない）と全組で同じ・tripId の欄を足さない
  let n = 0;
  for (const id of [null, 'p5', 'p9', 'pn', 'pd', 'p0', 'zz']) for (const active of [null, 5, 9]) {
    n++;
    const p = id === null || active === null ? null : places.find((x) => x.id === id && x.tripId === active && x.deletedAt === null) ?? null;
    const want = p !== null && typeof p.lat === 'number' && typeof p.lng === 'number' ? href(p.id) : null;
    assert.deepEqual(N.placeMapHref(id, places, active), want, `${id}/${active}`);
    assert.deepEqual(N.placeMapHref(id, places, active, active), want, `${id}/${active}（使用中を明示）`);
  }
  assert.equal(n, 7 * 3);
});

// ─── 通しの独立監査 中-2：終了した旅行の既存の予定・場所（id だけで開く）で、予定 ↔ 地図の道が片道にならない ────────────────────────

/**
 * 予定の編集の画面（event-edit）が、既存の予定を `{ id }` だけで開く時（経路の引数 `raw` はあってもよい）に組む通りに（画面の中の式を独立に書き直したもの。静的な試験 B2b-15 が画面と同じ形かを見る）：
 * 状態（保存先＝予定自身の旅行）→ フォームの旅行の行（使用中 → 経路の旅行 → 予定自身の旅行を読んだ行 `also`）→ 期間 → 地図の導線
 */
function eventEditScreen({ raw, activeTrip, loaded, also = IDLE, eventId, events, places, placeId }) {
  const route = Core.parseRouteTripId(raw);
  const activeTripId = activeTrip?.id ?? null;
  const opened = Core.openedTripView({ route, activeTrip, loaded });
  const pin = Core.settleOpenedPin(Core.initialOpenedPin(activeTripId, route), activeTripId, route);
  const state = E.resolveEventEdit({
    access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: pin.tripId, openedGate: opened.gate, eventId, events, deleting: false,
  });
  if (state.kind !== 'form') return { kind: state.kind };
  const formRoute = E.eventFormTripRoute({ formTripId: state.tripId, activeTrip, loaded });
  const formTrip = E.eventFormTrip({ formTripId: state.tripId, activeTrip, loaded, also });
  const range = E.eventTripRange({ formTripId: state.tripId, activeTrip: formTrip });
  return { kind: 'form', mode: state.mode, tripId: state.tripId, formRoute, range, mapHref: N.placeMapHref(placeId, places, state.tripId, activeTripId), oldMapHref: N.placeMapHref(placeId, places, pin.tripId, activeTripId) };
}

const NONE_ROUTE = { kind: 'none' };
const MAP_PLACES = [pl('p5', 5, 1, 2), pl('p9', 9, 3, 4), pl('pn', 9, null, null), pl('pd', 9, 1, 2, '2026-11-02T00:00:00.000Z'), pl('p0', null, 1, 2)];
const MAP_EVENTS = [{ ...ev('e5', 5, 'Asia/Tokyo', '2026-12-03T10:00'), placeId: 'p5' }, { ...ev('e9', 9, 'Europe/Rome', '2026-03-02T10:00'), placeId: 'p9' }, { ...ev('e9n', 9, 'Europe/Rome', '2026-03-03T10:00'), placeId: 'pn' }];

test('B2b-19 eventFormTrip の also と eventFormTripRoute：行が揃う（使用中・経路の旅行）時は読まない（none）・揃わない時は予定自身の旅行を読む。also の行は読み終えていて id が同じ時だけ。also を省く・idle は今まで通り', () => {
  const table = [
    // [名前, 予定の旅行, 使用中の行, 経路の旅行の読み込み, 読む経路（期待）]
    ['使用中の旅行の予定', 5, A5, IDLE, NONE_ROUTE],
    ['使用中の旅行の予定・経路の旅行は別（読み込み中）', 5, A5, LOAD, NONE_ROUTE],
    ['経路の旅行の行が読み終わっていて予定の旅行と同じ', 9, A5, ENDED9, NONE_ROUTE],
    ['終了した旅行の予定を id だけで開いた（使用中は別・経路なし）', 9, A5, IDLE, { kind: 'id', id: 9 }],
    ['同じ・使用中の旅行が無い', 9, null, IDLE, { kind: 'id', id: 9 }],
    ['経路の旅行が別の旅行（読み終わっていて id が違う）', 9, A5, { status: 'ready', trip: { id: 8, name: 'x', ended: true, started_at: null, ended_at: null } }, { kind: 'id', id: 9 }],
    ['経路の旅行の行を読み込み中（同じ旅行でも、行が来るまでは読む）', 9, A5, LOAD, { kind: 'id', id: 9 }],
    ['経路の旅行が消えた・読めない', 9, A5, GONE, { kind: 'id', id: 9 }],
  ];
  for (const [label, formTripId, activeTrip, loaded, want] of table) assert.deepEqual(E.eventFormTripRoute({ formTripId, activeTrip, loaded }), want, label);
  // also：予定自身の旅行を読んだ行は、読み終えていて id が同じ時だけ使う（別の旅行の行・読み込み中・消えた・読めないは混ぜない）
  const ROW9 = { id: 9, started_at: '2026-03-01T00:00:00', ended_at: '2026-03-10' };
  const alsoTable = [
    ['読み終えた予定自身の旅行の行', 9, A5, IDLE, ENDED9, ROW9],
    ['使用中の旅行・経路の行が先（also より）', 5, A5, IDLE, ENDED9, A5],
    ['経路の旅行の行が先（also より）', 9, A5, { status: 'ready', trip: { id: 9, name: 'a', ended: true, started_at: '2026-01-01', ended_at: '2026-01-02' } }, ENDED9, { id: 9, started_at: '2026-01-01', ended_at: '2026-01-02' }],
    ['also が別の旅行の行', 9, A5, IDLE, ENDED8_NOSTART, null],
    ['also が読み込み中', 9, A5, IDLE, LOAD, null],
    ['also が消えた旅行', 9, A5, IDLE, GONE, null],
    ['also が読めない', 9, A5, IDLE, FAILED, null],
    ['also が idle', 9, A5, IDLE, IDLE, null],
  ];
  for (const [label, formTripId, activeTrip, loaded, also, want] of alsoTable) assert.deepEqual(E.eventFormTrip({ formTripId, activeTrip, loaded, also }), want, label);
  // also を省く呼び方は今まで通り（B2b-5 の表と同じ：全組で idle を渡した時と同じ）
  for (const formTripId of [5, 8, 9]) for (const activeTrip of [null, A5]) for (const loaded of [IDLE, LOAD, GONE, FAILED, ENDED9, OPEN9, ENDED8_NOSTART]) {
    assert.deepEqual(E.eventFormTrip({ formTripId, activeTrip, loaded }), E.eventFormTrip({ formTripId, activeTrip, loaded, also: IDLE }), `${formTripId}/${activeTrip?.id ?? '-'}/${loaded.status}`);
  }
});

test('B2b-20 予定の編集：終了した旅行の既存の予定を id だけで開いても、予定自身の旅行で「地図で開く」（使用中と違うので tripId つき）と期間の外の警告が出る。経路の無い・使用中の旅行の予定は今と同じ値', () => {
  const href9 = { pathname: '/proplus/map', params: { place: 'p9', tripId: '9' } };
  // 終了した旅行の予定 e9（場所 p9）を { id } だけで開く：保存先は予定自身の旅行 9。地図の導線は 9 の場所・tripId つき
  const r = eventEditScreen({ raw: undefined, activeTrip: A5, loaded: IDLE, eventId: 'e9', events: MAP_EVENTS, places: MAP_PLACES, placeId: 'p9' });
  assert.equal(r.kind, 'form');
  assert.equal(r.mode, 'edit');
  assert.equal(r.tripId, 9);
  assert.deepEqual(r.mapHref, href9, '終了した旅行の予定の「地図で開く」');
  assert.equal(r.oldMapHref, null, '旧い式（固定した旅行＝使用中の旅行で数える）は片道だった（地図で開くが出ない）');
  // 行がまだ無い間は、予定自身の旅行を読む（none でない）。期間はまだ出さない
  assert.deepEqual(r.formRoute, { kind: 'id', id: 9 });
  assert.equal(r.range, undefined);
  // 読み終えると、期間の外の警告が出る（旅行 9 の期間：2026-03-01〜2026-03-10）
  const done = eventEditScreen({ raw: undefined, activeTrip: A5, loaded: IDLE, also: ENDED9, eventId: 'e9', events: MAP_EVENTS, places: MAP_PLACES, placeId: 'p9' });
  assert.deepEqual(done.range, { startDate: '2026-03-01', endDate: '2026-03-10' });
  const draft = { title: 'Lunch', kind: 'meal', allDay: false, date: '2026-04-05', time: '12:00', endTime: '', endDate: '', endsTz: '', tz: 'Europe/Rome', placeId: null, memo: '' };
  assert.deepEqual(E.eventSaveWarnings({ draft, tripId: 9, tripRange: done.range, t: tJa }), [tJa('proplus.event.warning.afterTrip')], '終了した旅行の予定を期間の外の日にすると警告');
  // 使用中の旅行が無い時も同じ
  assert.deepEqual(eventEditScreen({ raw: undefined, activeTrip: null, loaded: IDLE, eventId: 'e9', events: MAP_EVENTS, places: MAP_PLACES, placeId: 'p9' }).mapHref, href9);
  // 座標の無い場所・消えた場所・別の旅行の場所は出さない（今まで通り）
  for (const placeId of ['pn', 'pd', 'p5', 'p0', 'zz', null]) assert.equal(eventEditScreen({ raw: undefined, activeTrip: A5, loaded: IDLE, eventId: 'e9', events: MAP_EVENTS, places: MAP_PLACES, placeId }).mapHref, null, String(placeId));
  // 経路の引数で別の旅行（8）を開いていても、導線は予定自身の旅行（9）の場所：固定した旅行（8）の場所ではない
  assert.deepEqual(eventEditScreen({ raw: '8', activeTrip: A5, loaded: ENDED8_NOSTART, eventId: 'e9', events: MAP_EVENTS, places: MAP_PLACES, placeId: 'p9' }).mapHref, href9);
});

test('B2b-21 予定の編集（経路の無い・使用中の旅行の項目は今と同じ値）：地図の導線は旧い式（固定した旅行で数える）と全組で同じ。追加は経路が何でも同じ（保存先＝固定した旅行）', () => {
  let n = 0;
  // 使用中の旅行（5）の予定・場所：経路なし・経路が使用中を指す
  for (const raw of [undefined, '5']) for (const placeId of [null, 'p5', 'p9', 'pn', 'pd', 'p0', 'zz']) for (const activeTrip of [A5]) {
    n++;
    const r = eventEditScreen({ raw, activeTrip, loaded: IDLE, eventId: 'e5', events: MAP_EVENTS, places: MAP_PLACES, placeId });
    assert.deepEqual(r.mapHref, r.oldMapHref, `編集/${String(raw)}/${placeId}`);
    if (placeId === 'p5') assert.deepEqual(r.mapHref, { pathname: '/proplus/map', params: { place: 'p5' } }, '使用中の旅行の場所は place だけ（tripId を足さない）');
  }
  // 追加：保存先は固定した旅行（＝フォームの旅行）なので、経路が何でも旧い式と同じ
  for (const [raw, active, loaded] of [[undefined, A5, IDLE], ['5', A5, IDLE], ['9', A5, ENDED9], ['9', null, ENDED9], [undefined, null, IDLE]]) for (const placeId of [null, 'p5', 'p9', 'pn', 'pd', 'p0']) {
    n++;
    const r = eventEditScreen({ raw, activeTrip: active, loaded, eventId: null, events: MAP_EVENTS, places: MAP_PLACES, placeId });
    if (r.kind !== 'form') continue;
    assert.equal(r.mode, 'create');
    assert.deepEqual(r.mapHref, r.oldMapHref, `追加/${String(raw)}/${active?.id ?? '-'}/${placeId}`);
    assert.deepEqual(r.formRoute, { kind: 'none' }, '追加は、親が経路の旅行を読み終えてから出すので、フォームは読み直さない');
  }
  assert.ok(n > 30);
  // 使用中の旅行の予定を開く時、フォームの旅行の行は使用中の旅行の行（読み直さない）
  assert.deepEqual(eventEditScreen({ raw: undefined, activeTrip: A5, loaded: IDLE, eventId: 'e5', events: MAP_EVENTS, places: MAP_PLACES, placeId: 'p5' }).formRoute, { kind: 'none' });
});

/** 「この場所の予定」の入力（予定の画面が出す形に合わせる） */
const placeEvents = (over) => N.placeEventsSection({ events: MAP_ROW_EVENTS, placeId: 'p9', activeTripId: 5, t: tJa, timeOf: () => '10:00', ...over });
const MAP_ROW_EVENTS = [
  { ...ev('x9a', 9, 'Europe/Rome', '2026-03-02T10:00'), placeId: 'p9' },
  { ...ev('x9b', 9, 'Europe/Rome', '2026-03-03T10:00'), placeId: 'p9' },
  { ...ev('x5a', 5, 'Asia/Tokyo', '2026-12-03T10:00'), placeId: 'p9' }, // 場所 p9 を指す使用中の旅行の予定（別の旅行の場所を指す・まれ）
  { ...ev('x9d', 9, 'Europe/Rome', '2026-03-04T10:00', '2026-11-02T00:00:00.000Z'), placeId: 'p9' },
  { ...ev('x9z', 9, 'Europe/Rome', '2026-03-05T10:00'), placeId: 'zz' },
];

test('B2b-22 「この場所の予定」：場所自身の旅行の予定を数える（終了した旅行の場所でも出る）。使用中と違う旅行の行き先だけ tripId つき。placeTripId を省く・null・使用中と同じなら今と同じ値', () => {
  // 終了した旅行 9 の場所：旅行 9 の予定（消した予定・別の場所は除く）。使用中の旅行 5 の予定は数えない。行き先に tripId '9'
  const r9 = placeEvents({ placeTripId: 9 });
  assert.deepEqual(r9.rows.map((x) => x.id), ['x9a', 'x9b']);
  assert.equal(r9.total, 2);
  assert.equal(r9.more, 0);
  for (const row of r9.rows) assert.deepEqual(Object.keys(row.href.params).sort(), ['date', 'event', 'tripId']);
  assert.deepEqual(r9.rows[0].href, { pathname: '/proplus/schedule', params: { date: '2026-03-02', event: 'x9a', tripId: '9' } });
  // 使用中の旅行が無い時も数える（旧い式は何も出さなかった）
  assert.deepEqual(placeEvents({ placeTripId: 9, activeTripId: null }).rows.map((x) => x.id), ['x9a', 'x9b']);
  assert.equal(placeEvents({ placeTripId: 9, activeTripId: null }).rows[0].href.params.tripId, '9');
  // 今まで通り：placeTripId を省く・null（旅行を持たない場所）は使用中の旅行の予定・行き先に tripId を足さない
  for (const over of [{}, { placeTripId: null }, { placeTripId: undefined }, { placeTripId: 5 }]) {
    const r = placeEvents(over);
    assert.deepEqual(r.rows.map((x) => x.id), ['x5a'], JSON.stringify(over));
    assert.deepEqual(r.rows[0].href, { pathname: '/proplus/schedule', params: { date: '2026-12-03', event: 'x5a' } }, `${JSON.stringify(over)}: tripId を足さない`);
  }
  // 場所・旅行が決まっていない時は空（今まで通り）
  assert.deepEqual(placeEvents({ placeId: null, placeTripId: 9 }), { total: 0, rows: [], more: 0 });
  assert.deepEqual(placeEvents({ activeTripId: null }), { total: 0, rows: [], more: 0 });
  assert.deepEqual(placeEvents({ activeTripId: null, placeTripId: null }), { total: 0, rows: [], more: 0 });
  // 全組：placeTripId が省かれた・null・使用中と同じ時の値は、旧い式（使用中の旅行の予定だけ・scheduleHref(e)）と同じ
  for (const activeTripId of [null, 5, 9]) for (const placeId of [null, 'p9', 'zz']) for (const placeTripId of [undefined, null, activeTripId]) {
    const got = placeEvents({ activeTripId, placeId, placeTripId });
    const old = activeTripId === null || placeId === null ? [] : MAP_ROW_EVENTS.filter((e) => e.placeId === placeId && e.tripId === activeTripId && e.deletedAt === null).map((e) => e.id).sort();
    assert.deepEqual(got.rows.map((x) => x.id).sort(), old, `${activeTripId}/${placeId}/${placeTripId}`);
    for (const row of got.rows) assert.equal('tripId' in row.href.params, false, `${activeTripId}/${placeId}/${placeTripId}: tripId を足さない`);
  }
});

test('B2b-23 scheduleHref：予定の旅行が使用中と違う時だけ tripId を足す。省く・使用中と同じなら今まで通り。予定の画面が読み戻すと、その旅行のその予定になる（片道にならない）', () => {
  const e = { id: 'x9a', startsLocal: '2026-03-02T10:00' };
  const base = { pathname: '/proplus/schedule', params: { date: '2026-03-02', event: 'x9a' } };
  assert.deepEqual(N.scheduleHref(e), base);
  assert.deepEqual(N.scheduleHref(e, null), base);
  assert.deepEqual(N.scheduleHref(e, 5, 5), base);
  assert.deepEqual(N.scheduleHref(e, 5), base, '使用中を省くと予定の旅行と同じ');
  assert.deepEqual(N.scheduleHref(e, 9, 5), { pathname: '/proplus/schedule', params: { date: '2026-03-02', event: 'x9a', tripId: '9' } });
  assert.deepEqual(N.scheduleHref(e, 9, null), { pathname: '/proplus/schedule', params: { date: '2026-03-02', event: 'x9a', tripId: '9' } });
  // 予定の画面は tripId を読み（経路の旅行が先）、`parseEventParam` が予定の旅行と一致した時だけその予定を選ぶ：使用中の旅行（5）で開いた時は 9 の予定は見つからない
  const href = N.scheduleHref(e, 9, 5);
  const shown = Core.screenTripId(Core.parseRouteTripId(href.params.tripId), 5);
  assert.equal(shown, 9);
  assert.equal(N.parseEventParam(href.params.event, MAP_ROW_EVENTS, shown)?.id, 'x9a', 'tripId を足すと予定の画面がその予定を選ぶ');
  assert.equal(N.parseEventParam(href.params.event, MAP_ROW_EVENTS, 5), null, 'tripId が無いと使用中の旅行の画面は選べない（片道だった）');
});

// ─── 場所：入口の引数（D11） ──────────────────────────────────────────────────────────────

test('B2b-10 場所の入口の引数：新しい場所だけ tripId の引数（読む前の値）・記録・座標を取る。既存の場所（id）は無視。旧い linkTripId は無い', () => {
  const g = (params) => P.parsePlaceEntryParams(params);
  assert.deepEqual(g({ tripId: '9' }), { id: null, picked: null, linkHistoryId: null, tripParam: '9' });
  assert.deepEqual(g({ tripId: ['9'] }), { id: null, picked: null, linkHistoryId: null, tripParam: ['9'] }, '配列は読む前のまま（画面の経路の読みが invalid にする）');
  assert.equal(g({ tripId: '0' }).tripParam, '0', '形の判断は入口でしない（画面が parseRouteTripId で行う）');
  assert.deepEqual(g({}), { id: null, picked: null, linkHistoryId: null, tripParam: undefined });
  assert.deepEqual(g({ linkHistoryId: '3', tripId: '9' }), { id: null, picked: null, linkHistoryId: 3, tripParam: '9' }, '記録の詳細の入口');
  assert.equal(g({ id: 'pl1', tripId: '9', lat: '35.1', lng: '139.2', linkHistoryId: '3' }).tripParam, undefined, '既存の場所は、旅行の引数も座標も記録も無視');
  assert.deepEqual(g({ id: 'pl1', tripId: '9' }), { id: 'pl1', picked: null, linkHistoryId: null, tripParam: undefined });
  assert.equal(Object.hasOwn(g({ tripId: '9' }), 'linkTripId'), false, '旧い linkTripId（/^\\d+$/ で読む別の引数）は経路の旅行へ1つにまとめた');
});

/**
 * 画面（place-edit）が組む通りに、入口の引数から開く（画面の中の式を独立に書き直したもの）：
 * 入口の引数 → 経路 → 見え方 → 状態（追加か編集か）・案内・戻り先
 */
function placeScreen({ params, activeTrip, loaded, access = 'full', places = [], deleting = false }) {
  const entry = P.parsePlaceEntryParams(params);
  const route = Core.parseRouteTripId(entry.tripParam);
  const activeTripId = activeTrip?.id ?? null;
  const opened = Core.openedTripView({ route, activeTrip, loaded });
  const pin = Core.settleOpenedPin(Core.initialOpenedPin(activeTripId, route), activeTripId, route);
  const state = P.resolvePlaceEdit({
    access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: pin.tripId, openedGate: opened.gate, placeId: entry.id, places, deleting,
  });
  return {
    kind: state.kind, mode: state.mode ?? null, tripId: state.tripId ?? null,
    // 画面は、案内を追加の時だけ出す（編集は、その場所自身の旅行の案内）
    banner: state.kind === 'form' && state.mode === 'create' ? Core.openedTripBannerMessage(opened.banner) : null,
    backParams: Core.routeTripParams(route), key: pin.key, linkHistoryId: entry.linkHistoryId,
  };
}

test('B2b-11 通し（場所の追加）：引数なし・終了した旅行・終了していない別の旅行・使用中と同じ旅行・読み込み中・消えた旅行・読めない・記録の詳細の入口', () => {
  const table = [
    // [名前, 入口の引数, 使用中, 読み込み, 期待（kind・mode・tripId・banner・backParams・linkHistoryId）]
    ['引数なし・使用中あり', {}, A5, IDLE, { kind: 'form', mode: 'create', tripId: 5, banner: null, backParams: undefined, linkHistoryId: null }],
    ['引数なし・使用中なし（旅行が無くても場所は追加できる：今まで通り）', {}, null, IDLE, { kind: 'form', mode: 'create', tripId: null, banner: null, backParams: undefined, linkHistoryId: null }],
    ['終了した旅行を開く', { tripId: '9' }, A5, ENDED9, { kind: 'form', mode: 'create', tripId: 9, banner: ENDED_BANNER, backParams: { tripId: '9' }, linkHistoryId: null }],
    ['終了した旅行を開く・使用中の旅行が無い', { tripId: '9' }, null, ENDED9, { kind: 'form', mode: 'create', tripId: 9, banner: ENDED_BANNER, backParams: { tripId: '9' }, linkHistoryId: null }],
    ['終了していない別の旅行を開く', { tripId: '9' }, A5, OPEN9, { kind: 'form', mode: 'create', tripId: 9, banner: OTHER_BANNER, backParams: { tripId: '9' }, linkHistoryId: null }],
    ['使用中と同じ旅行を開く（行は待たない・案内なし）', { tripId: '5' }, A5, IDLE, { kind: 'form', mode: 'create', tripId: 5, banner: null, backParams: { tripId: '5' }, linkHistoryId: null }],
    ['別の旅行・読み込み中', { tripId: '9' }, A5, LOAD, { kind: 'loading', mode: null, tripId: null, banner: null, backParams: { tripId: '9' }, linkHistoryId: null }],
    ['別の旅行・読み込みの前（idle）', { tripId: '9' }, A5, IDLE, { kind: 'loading', mode: null, tripId: null, banner: null, backParams: { tripId: '9' }, linkHistoryId: null }],
    ['消えた旅行（行が無い）', { tripId: '9' }, A5, GONE, { kind: 'tripNotFound', mode: null, tripId: null, banner: null, backParams: { tripId: '9' }, linkHistoryId: null }],
    ['読めない', { tripId: '9' }, A5, FAILED, { kind: 'tripNotFound', mode: null, tripId: null, banner: null, backParams: { tripId: '9' }, linkHistoryId: null }],
    ['記録の詳細から（その記録の旅行は終了している）', { linkHistoryId: '3', tripId: '9' }, A5, ENDED9, { kind: 'form', mode: 'create', tripId: 9, banner: ENDED_BANNER, backParams: { tripId: '9' }, linkHistoryId: 3 }],
    ['記録の詳細から（その記録の旅行が消えている）', { linkHistoryId: '3', tripId: '9' }, A5, GONE, { kind: 'tripNotFound', mode: null, tripId: null, banner: null, backParams: { tripId: '9' }, linkHistoryId: 3 }],
    ['記録の詳細から（使用中と同じ旅行）', { linkHistoryId: '3', tripId: '5' }, A5, IDLE, { kind: 'form', mode: 'create', tripId: 5, banner: null, backParams: { tripId: '5' }, linkHistoryId: 3 }],
  ];
  for (const [label, params, activeTrip, loaded, want] of table) {
    const { key, ...rest } = placeScreen({ params, activeTrip, loaded });
    assert.deepEqual(rest, want, label);
    assert.equal(typeof key, 'string');
  }
  // 見るだけの人は、終了した旅行の追加の画面を開いても入力欄を出さない（denied。旅行の読み込みより先）
  assert.equal(placeScreen({ params: { tripId: '9' }, activeTrip: A5, loaded: ENDED9, access: 'read_only' }).kind, 'denied');
  assert.equal(placeScreen({ params: { tripId: '9' }, activeTrip: A5, loaded: GONE, access: 'read_only' }).kind, 'denied');
  // 経路の引数が変わると鍵が変わる
  const key = (tripId, loaded) => placeScreen({ params: tripId === undefined ? {} : { tripId }, activeTrip: A5, loaded }).key;
  assert.notEqual(key('9', ENDED9), key('5', IDLE));
  assert.notEqual(key('9', ENDED9), key(undefined, IDLE));
});

test('B2b-12 通し（場所の編集）：id で開く時は tripId の引数も旅行の読み込みも見ない（保存先はその場所自身の旅行）。案内は出さない', () => {
  const places = [pl('p1', 1, null, null), pl('p9', 9, 35.1, 139.2), pl('pn', null, null, null)];
  for (const [id, own] of [['p1', 1], ['p9', 9], ['pn', null]]) {
    for (const [label, tripId, loaded] of [['引数なし', undefined, IDLE], ['別の旅行の引数', '5', ENDED9], ['消えた旅行の引数', '77', GONE], ['形が違う引数', 'x', IDLE], ['読み込み中', '9', LOAD]]) {
      const params = tripId === undefined ? { id } : { id, tripId };
      const r = placeScreen({ params, activeTrip: A5, loaded, places });
      assert.deepEqual([r.kind, r.mode, r.tripId, r.banner, r.backParams], ['form', 'edit', own, null, undefined], `${id}/${label}（既存の場所は旅行の引数を無視：戻り先にも足さない）`);
    }
  }
  assert.equal(placeScreen({ params: { id: 'gone', tripId: '9' }, activeTrip: A5, loaded: GONE, places }).kind, 'notFound', '消えた場所は notFound（tripNotFound ではない）');
});

test('B2b-13 D11（場所の入口の旅行の読み方の変更）：形が違う tripId は、以前は使用中の旅行・旅行なしへ落ちて保存を始めたが、いまは「見つかりません」。形が正しい数は同じ旅行へ追加する', () => {
  /** 旧い画面の式（そのまま写した式）：記録の旅行 `linkTripId` は `/^\d+$/` で数に・無ければ開いた時の旅行（使用中の旅行）へ落ちた */
  const oldLink = (raw) => (raw != null && /^\d+$/.test(raw) ? Number(raw) : null);
  const oldTarget = (raw, activeTripId) => oldLink(raw) ?? activeTripId;
  const view = (raw, loaded) => placeScreen({ params: raw === undefined ? {} : { tripId: raw }, activeTrip: A5, loaded });
  // [入口の値, 旧い画面が追加先にした旅行（使用中が 5 の時）, いまの画面の状態]
  const table = [
    ['9', 9, 'form'], // 正しい形：同じ旅行（旅行の行を読み終えれば開く）
    ['0', 0, 'tripNotFound'], // 旧：存在しない旅行 0 へ保存を始めた
    ['012', 12, 'tripNotFound'], // 旧：先頭の 0 を読み捨てて旅行 12 へ（別の旅行へ追加）
    ['99999999999999999', 100000000000000000, 'tripNotFound'], // 旧：桁あふれ（丸めた別の数の旅行へ保存を始めた）
    ['9007199254740993', 9007199254740992, 'tripNotFound'], // 旧：安全な整数でない（丸めると別の id になる）
    ['1.5', 5, 'tripNotFound'], // 旧：形が違うので使用中の旅行 5 へ落ちた
    ['abc', 5, 'tripNotFound'], // 同上
    ['', 5, 'tripNotFound'], // 同上
    [undefined, 5, 'form'], // 引数なし：同じ（使用中の旅行）
  ];
  for (const [raw, oldTo, wantKind] of table) {
    assert.equal(oldTarget(raw, 5), oldTo, `旧い式の確認: ${JSON.stringify(raw)}`);
    const r = view(raw, raw === '9' ? ENDED9 : IDLE);
    assert.equal(r.kind, wantKind, JSON.stringify(raw));
    if (raw === '9') assert.equal(r.tripId, oldTo, '正しい形は同じ旅行');
    if (raw === undefined) assert.equal(r.tripId, oldTo, '引数なしは同じ（使用中の旅行）');
    if (wantKind === 'tripNotFound') assert.equal(r.tripId, null, `${JSON.stringify(raw)}: 旧い画面が使った旅行（${oldTo}）へも使用中の旅行へも、旅行なしの場所にも落とさない`);
  }
  // 使用中の旅行が無い時、旧い画面は形が違う引数でも「旅行なしの場所」を作れた。いまは止める
  for (const raw of ['0', '1.5', 'abc', '']) {
    assert.equal(oldTarget(raw, null), raw === '0' ? 0 : null, `旧い式（使用中なし）: ${JSON.stringify(raw)}`);
    assert.equal(placeScreen({ params: { tripId: raw }, activeTrip: null, loaded: IDLE }).kind, 'tripNotFound', `使用中なし: ${JSON.stringify(raw)}`);
  }
  assert.equal(placeScreen({ params: {}, activeTrip: null, loaded: IDLE }).kind, 'form', '引数が無ければ、旅行が無くても追加できる（今まで通り）');
});

// ─── 保存先の固定（経路の旅行が先） ───────────────────────────────────────────────────────

test('B2b-14 固定の優先：経路の旅行 → 固定した旅行 → 使用中の旅行。使用中の旅行が後で変わっても、経路が変わらない限り保存先は動かない。形が違う引数は null', () => {
  const route9 = Core.parseRouteTripId('9');
  const none = Core.ROUTE_TRIP_NONE;
  const bad = Core.parseRouteTripId('0');
  // 経路の旅行が固定した旅行より先（優先を入れ替えない）
  assert.equal(Core.pinOpenedTripId(3, 5, route9), 9);
  assert.equal(Core.pinOpenedTripId(null, 5, route9), 9);
  assert.equal(Core.pinOpenedTripId(9, 5, none), 9);
  assert.equal(Core.pinOpenedTripId(null, 5, none), 5);
  assert.equal(Core.pinOpenedTripId(3, 5, bad), null, '形が違う引数は、固定した旅行・使用中の旅行へ落ちない');
  // 画面の流れ（initialOpenedPin → settleOpenedPin）：描画ごとに、保存先が案内の旅行と一致する
  let pin = Core.initialOpenedPin(5, route9);
  assert.equal(pin.tripId, 9);
  assert.equal(Core.settleOpenedPin(pin, 8, route9), pin, '使用中の旅行が変わっても、経路の旅行の保存先は動かない（同じ物）');
  const moved = Core.settleOpenedPin(pin, 8, Core.parseRouteTripId('7'));
  assert.equal(moved.tripId, 7, '開いたままで経路の引数が変わったら、保存先も案内の旅行へ作り直す');
  assert.notEqual(moved.key, pin.key, '鍵も変わる（フォームを作り直す）');
  pin = Core.initialOpenedPin(null, none);
  assert.equal(pin.tripId, null, '起動の直後で未決定');
  assert.equal(Core.settleOpenedPin(pin, 5, none).tripId, 5, '最初に決まった使用中の旅行');
});

// ─── 画面の結線（静的） ─────────────────────────────────────────────────────────────────

/** 追加・編集の画面に共通の結線：経路の引数を1回だけ厳密に読み、旅行の行を読むだけで開き、固定は経路の引数と組、状態の決めは開いた旅行と gate を受ける、見つからない旅行は別の案内 */
function assertWiring(name, code, paramsType, resolveCall, notFoundCase) {
  assert.match(code, new RegExp(`useLocalSearchParams<${paramsType}>\\(\\);`), `${name}: 経路の引数 tripId を取る`);
  assert.equal((code.match(/parseRouteTripId\(/g) ?? []).length, 1, `${name}: 経路の引数を読むのは1回`);
  assert.match(code, /const route = parseRouteTripId\(tripParam\);/, name);
  assert.match(code, /const loadedTrip = useOpenedTrip\(route\);/, name);
  assert.match(code, /const opened = openedTripView\(\{ route, activeTrip, loaded: loadedTrip \}\);/, name);
  assert.match(code, /const \[pin, setPin\] = useState<OpenedPin>\(\(\) => initialOpenedPin\(activeTripId, route\)\);/, name);
  assert.match(code, /const settledPin = settleOpenedPin\(pin, activeTripId, route\);/, name);
  assert.match(code, /if \(settledPin !== pin\) setPin\(settledPin\);/, name);
  assert.match(code, /const openedTripId = settledPin\.tripId;/, name);
  assert.equal(/\bsetOpenedTripId\b|\bpinnedTripId\b|\bpinOpenedTripId\b|\bROUTE_TRIP_NONE\b/.test(code), false, `${name}: 旧い形（経路の引数を読まない固定）を持たない`);
  assert.match(code, resolveCall, `${name}: 状態の決めは開いた旅行と gate を受ける`);
  assert.match(code, notFoundCase, `${name}: 見つからない旅行は別の案内（tripNotFound。notFound の前）`);
  assert.match(code, /key=\{`[^`]*\$\{settledPin\.key\}`\}/, `${name}: フォームの key に鍵`);
  assert.match(code, /banner=\{opened\.banner\}/, name);
  assert.match(code, /const openedBanner = mode === 'create' \? openedTripBannerMessage\(banner\) : null;/, `${name}: 経路の案内は追加の時だけ`);
  assert.match(code, /\{openedBanner !== null && <Notice>\{t\(openedBanner\.key, openedBanner\.params\)\}<\/Notice>\}/, name);
  assert.equal(/setActiveTrip|useTrips\b|setSelectedCurrency|useSettingsStore|restoreTrip|archiveTrip|switchTrip|useTripStore\(\(s\) => s\.set/.test(code), false, `${name}: 使用中の旅行・設定・終了を変えない`);
  assert.equal(/useSQLiteContext|expo-sqlite|@\/db\b/.test(code), false, `${name}: DB を直接読まない（旅行の行は useOpenedTrip だけ）`);
}

test('B2b-15 予定の編集の画面：経路の旅行で追加・案内・見つからない旅行・戻り先。既定の日・期間・地図の導線はフォームの旅行（開いている旅行）から', () => {
  assertWiring('event-edit', EV, '\\{ id\\?: string; date\\?: string; tripId\\?: string \\| string\\[\\] \\}', /tripId: openedTripId, openedGate: opened\.gate, eventId: id \?\? null/, /case 'tripNotFound':[\s\S]*?t\('proplus\.openedTrip\.notFound'\)[\s\S]*?case 'notFound':/);
  assert.match(EV, /useApplyFlow\(\{ fallback: \{ pathname: '\/proplus\/schedule', params: routeTripParams\(route\) \} \}\)/, '戻り先は予定の一覧（経路の旅行つき）');
  // フォームの旅行の行：開いている旅行（読み込んだ行）・使用中の旅行の行から。既定の日・期間の外の警告はこの行から（使用中の旅行の行を直接渡さない）
  // 通しの独立監査 中-2：使用中の旅行・経路の旅行の行がフォームの旅行と合わない時（終了した旅行の予定を id だけで開いた時）は、予定自身の旅行の行を読む（読むだけ。旧い期待は openedLoad だけ）
  assert.match(EV, /const formTripLoad = useOpenedTrip\(eventFormTripRoute\(\{ formTripId: tripId, activeTrip, loaded: openedLoad \}\)\);/);
  assert.match(EV, /const formTrip = eventFormTrip\(\{ formTripId: tripId, activeTrip, loaded: openedLoad, also: formTripLoad \}\);/);
  assert.equal((EV.match(/\buseOpenedTrip\(/g) ?? []).length, 2, 'useOpenedTrip は親（経路の旅行）とフォーム（予定自身の旅行）の2か所だけ');
  assert.match(EV, /openedLoad=\{loadedTrip\}/);
  assert.match(EV, /openEventDraft\(\{\s*event: liveEventById\(data\.events, eventId\), dateParam, formTrip, lastTz: eventLastTz\(data\.events, tripId\),/, '既定の日はフォームの旅行・タイムゾーンはそのフォームの旅行の最後の予定');
  assert.equal(/openEventDraft\(\{[^}]*\bactiveTrip\b/.test(EV), false, '既定の日を使用中の旅行の行から出さない');
  assert.match(EV, /const tripRange = eventTripRange\(\{ formTripId: tripId, activeTrip: formTrip \}\);/);
  assert.equal(/eventTripRange\(\{[^}]*activeTrip\s*[,}]/.test(EV), false, '期間を使用中の旅行の行から出さない');
  // 地図の導線はフォームの旅行（予定の保存先）の場所（使用中の旅行は4つ目の引数）。期待の変更の理由（通しの独立監査 中-2）：旧い期待は3つ目が固定した旅行 `openedTripId` で、
  // 既存の予定を `{ id }` だけで開くと `openedTripId` が使用中の旅行になり、終了した旅行の予定の「地図で開く」が出なかった。フォームの旅行 `tripId`（追加は開いた旅行・編集は予定自身の旅行）へ直した
  assert.match(EV, /const mapHref = placeMapHref\(draft\.placeId, data\.places, tripId, activeTripId\);/);
  assert.equal(/openedTripId=\{/.test(EV), false, '固定した旅行をフォームへ渡さない（フォームの旅行は tripId だけ）');
  assert.equal(/placeMapHref\([^)]*openedTripId/.test(EV), false, '地図の導線の旅行を固定した旅行（使用中へ落ちる）にしない');
  // 案内：追加の時だけ・同じ内容の他の旅行の案内を二重に出さない
  assert.match(EV, /\{otherTrip !== null && openedBanner === null && \(/);
  // 保存の時の旅行の確かめは、追加ならそのフォームの旅行（開いている旅行。終了していても「ある」）
  assert.match(EV, /flow\.run\(buildSaveEventOp\(\{ eventId, tripId, draft, tripRange \}\), \{ leaveOnSuccess: true, requireTripId: mode === 'create' \? tripId : null \}\)/);
  assert.match(EV, /tripId=\{state\.tripId\}/);
  assert.match(EV, /key=\{`\$\{id \?\? 'new'\}:\$\{settledPin\.key\}`\}/, '別の予定へ開き直したら・経路の旅行が変わったら、フォームを作り直す');
  // 期待の変更の理由（H-X25 5-B B3b）：予定の一覧（schedule.tsx）は B2b までは使用中の旅行の行から期間を出していた。B3b で開いている旅行の日程・終了の印を核の `scheduleTripSpan`（同じ `eventFormTrip`・`eventTripRange` の式）で求めるようにした
  // （使用中の旅行の行を直接渡す書き方は残らない。結果は b3b-opened-trip-nav.test.mjs の B3b-2 が表で固定する）
  const schedule = read('../../app/proplus/schedule.tsx');
  assert.match(schedule, /const span = scheduleTripSpan\(\{ route, activeTrip, loaded: loadedTrip \}\);/);
  assert.match(schedule, /range: span\.range,/);
  assert.equal(/eventTripRange\(\{ formTripId: activeTrip\.id, activeTrip \}\)/.test(schedule), false, '期間を使用中の旅行の行から直接出さない');
});

test('B2b-16 場所の編集の画面：経路の旅行（記録の詳細から来た時はその記録の旅行）で追加・案内・見つからない旅行・戻り先。旧い linkTripId は無い。「この場所の予定」は使用中の旅行のまま', () => {
  assertWiring('place-edit', PL, '\\{ id\\?: string; lat\\?: string; lng\\?: string; linkHistoryId\\?: string; tripId\\?: string \\| string\\[\\] \\}', /tripId: openedTripId, openedGate: opened\.gate, placeId: entry\.id/, /case 'tripNotFound':[\s\S]*?t\('proplus\.openedTrip\.notFound'\)[\s\S]*?case 'notFound':/);
  assert.match(PL, /const entry = parsePlaceEntryParams\(params\);/);
  assert.match(PL, /const tripParam = entry\.tripParam;/, '旅行の引数は入口の読み取りから（params を直接読まない）');
  assert.equal((PL.match(/params\.tripId/g) ?? []).length, 0);
  assert.equal(/linkTripId/.test(PL), false, '記録の旅行は経路の旅行に1つにまとめた');
  assert.match(PL, /useApplyFlow\(\{ fallback: \{ pathname: '\/proplus\/map', params: routeTripParams\(route\) \} \}\)/, '戻り先は買い物マップ（経路の旅行つき）');
  assert.match(PL, /key=\{`\$\{entry\.id \?\? 'new'\}:\$\{settledPin\.key\}`\}/);
  assert.match(PL, /flow\.run\(buildSavePlaceOp\(\{ placeId, tripId, draft, linkHistoryId \}\), \{ leaveOnSuccess: true, requireTripId: mode === 'create' \? tripId : null \}\)/, '保存先と保存の時の旅行の確かめは、フォームの旅行');
  assert.match(PL, /tripId=\{state\.tripId\}/);
  // 編集の案内は、その場所自身の旅行（今まで通り）。経路の案内は追加の時だけなので二重にならない
  assert.match(PL, /formTripId: mode === 'edit' \? tripId : null, activeTripId,/);
  // 「この場所の予定」は場所自身の旅行の予定（通しの独立監査 中-2。旧い期待は使用中の旅行の予定だけ）。場所の旅行が使用中と違う時は、行き先へ tripId を足す（核の `placeEventsSection`）
  assert.match(PL, /placeEventsSection\(\{ events: data\.events, placeId, activeTripId, placeTripId: tripId,/);
});

// ─── 静的な規則（両方の画面に当てる：正しい書き方は止めず、誤った書き方は止める） ───────────────────

const rulesOf = (code) => [...new Set(Static.proplusScreenViolations(code).map((v) => v.rule))].sort();

test('B2b-17 静的な規則：両方の画面は、経路を読む画面の形・戻り先・許可リストに載り、正しい形は止めない。使用中の旅行・旧い形・経路を外す書き換えは止める', () => {
  for (const p of [EVENT_PATH, PLACE_PATH]) {
    assert.ok(Static.OPENED_TRIP_ALLOW_PATHS.includes(p), `${p}: 経路で旅行を開く画面の表にある`);
    assert.ok(Object.hasOwn(Static.SEARCH_IMPORT_ALLOW, p), `${p}: import の許可リストにある`);
    const code = stripComments(Static.readSource(p));
    assert.deepEqual(rulesOf(code), [], `${p}: 正しい形は止めない`);
    assert.deepEqual(Static.allowListViolations(code, p), [], `${p}: 許可リストに収まる`);
    assert.equal(/[぀-ヿ㐀-鿿＀-￯]/.test(code), false, `${p}: 日本語を直書きしない`);
    assert.equal(/\bconsole\b/.test(code), false, `${p}: ログを出さない`);
    const key = p === EVENT_PATH ? "key={`${id ?? 'new'}:${settledPin.key}`}" : "key={`${entry.id ?? 'new'}:${settledPin.key}`}";
    const fallback = p === EVENT_PATH ? "{ pathname: '/proplus/schedule', params: routeTripParams(route) }" : "{ pathname: '/proplus/map', params: routeTripParams(route) }";
    const path = p === EVENT_PATH ? '/proplus/schedule' : '/proplus/map';
    const mutations = [
      ['保存先を使用中の旅行にする', 'const openedTripId = settledPin.tripId;', 'const openedTripId = activeTripId;'],
      ['保存先を覚えた値（pin）から取る', 'const openedTripId = settledPin.tripId;', 'const openedTripId = pin.tripId;'],
      ['状態の決めへ使用中の旅行を渡す', 'tripId: openedTripId, openedGate', 'tripId: activeTripId, openedGate'],
      ['フォームへ使用中の旅行を渡す', 'tripId={state.tripId}', 'tripId={activeTripId}'],
      ['経路の引数を読まない', 'const route = parseRouteTripId(tripParam);', 'const route = ROUTE_TRIP_NONE;'],
      ['固定の作り直しを書かない', 'if (settledPin !== pin) setPin(settledPin);', ''],
      ['固定の作り直しを毎回行う', 'if (settledPin !== pin) setPin(settledPin);', 'setPin(settledPin);'],
      ['固定を今の経路の引数に合わせない', 'const settledPin = settleOpenedPin(pin, activeTripId, route);', 'const settledPin = pin;'],
      ['フォームの key から鍵を外す', key, key.replace(':${settledPin.key}', '')],
      ['戻り先から経路の旅行を外す', fallback, `'${path}'`],
      ['戻り先を使用中の旅行にする', 'params: routeTripParams(route) }', 'params: { tripId: String(activeTripId) } }'],
      ['旧い固定の形へ戻す', 'const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));', 'const [openedTripId, setOpenedTripId] = useState<number | null>(() => pinOpenedTripId(null, activeTripId, route));'],
    ];
    for (const [label, from, to] of mutations) {
      assert.ok(code.includes(from), `${p}: 入れ替え元がある: ${label}`);
      assert.ok(rulesOf(code.replace(from, () => to)).includes('tripPin'), `${p}: ${label}`);
    }
    // 許可リスト：使用中の旅行・設定・旅行の全件の読み取りを持ち込む import は止める
    for (const line of [
      "import { setActiveTrip } from '@/stores/trip-store';\n",
      "import { useTrips } from '@/hooks/use-trips';\n",
      "import { useSettingsStore } from '@/stores/settings-store';\n",
      "import { getAllTrips } from '@/db/queries/trips';\n",
      "import { archiveTrip, restoreTrip } from '@/db/queries/trips';\n",
    ]) assert.ok(Static.allowListViolations(line + code, p).some((v) => v.rule === 'import'), `${p}: ${line.trim()}`);
    assert.ok(Static.allowListViolations(`${code}\nfetch('https://example.com');`, p).length > 0, `${p}: fetch を持ち込めない`);
  }
});

// ─── 開く旅行の行（読むだけ：日付つき） ─────────────────────────────────────────────────────

test('B2b-18 開く旅行の行は日付を持つ：DB の行（openedTripRowOfDb）・Web の保存の行（openedTripOfStoredRows）とも、名前・終了の印は 5-A と同じ決め・日付は文字ならそのまま・それ以外は null', () => {
  const rows = [
    { id: 1, name: 'A', archived_at: null, started_at: '2026-12-01T09:00:00', ended_at: '2026-12-10' },
    { id: 2, name: 'B', archived_at: '2026-01-01T00:00:00.000Z', started_at: null, ended_at: null },
    { id: 3, name: 'C', archived_at: '', started_at: '2026-03-01', ended_at: null },
  ];
  for (const r of rows) {
    const got = Core.openedTripRowOfDb(r);
    assert.deepEqual(got, { ...Names.tripNameRowOfDb(r), started_at: r.started_at, ended_at: r.ended_at }, `DB の行 ${r.id}`);
    const web = Core.openedTripOfStoredRows(JSON.stringify([r]), r.id);
    assert.deepEqual(web.trip, got, `Web の行は DB の行と同じ（${r.id}）`);
  }
  assert.equal(Core.openedTripRowOfDb(rows[0]).ended, false);
  assert.equal(Core.openedTripRowOfDb(rows[1]).ended, true);
  assert.equal(Core.openedTripRowOfDb(rows[2]).ended, true, '空文字の archived_at も終了（5-A と同じ）');
  // Web の保存の行は何でも入りうる：文字でない日付は null
  const odd = Core.openedTripOfStoredRows(JSON.stringify([{ id: 4, name: 'D', started_at: 5, ended_at: {} }]), 4);
  assert.deepEqual(odd.trip, { id: 4, name: 'D', ended: false, started_at: null, ended_at: null });
  // hook は判断を持たず、核の関数を呼ぶだけ（行の作り方を hook に書かない）
  const hook = stripComments(read('../../hooks/use-opened-trip.native.ts'));
  assert.match(hook, /trip: row \? openedTripRowOfDb\(row\) : null/);
  assert.equal(/started_at|ended_at|archived_at/.test(hook), false, 'hook は行の欄を組まない');
});
