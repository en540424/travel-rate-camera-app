/**
 * H-X25 5-B（B2a）：リマインダー・リストの追加・編集と添付の追加・詳細の画面が、経路の引数 `tripId` で開いた旅行（終了した旅行でもよい）を扱う道。
 * 状態の表（`resolveReminderEdit`・`resolveListEdit`・`resolveAttachmentEdit` の `openedGate`）・経路 → 見え方 → 状態の通し（独立に書いた表）・
 * 「経路の無い利用は今まで通り」・戻り先（リストの `listEditFallback`）・終了した旅行の案内・保存の時の旅行の確かめ・辞書・4画面の結線（静的）を確かめる。
 * 守ること：形が違う引数は使用中の旅行へ落とさない・旅行の行が見つからない/読めない時は noTrip と別の状態・読んでいる間は loading・
 * 追加の旅行は経路の旅行が先・編集（id で開く）は openedGate を見ない（その項目自身の旅行）・日常の買い物は旅行に依らず開ける・
 * 終了した旅行のリマインダーは追加・編集できるが「鳴りません」と案内する・保存の時の旅行の確かめ（requireTripId）は開いている旅行（終了していても「ある」）。
 * 題の先頭の `B2a-N` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const R = await import('./reminders-screen-core.ts');
const L = await import('./lists-screen-core.ts');
const A = await import('./attachments-screen-core.ts');
const Core = await import('./opened-trip-core.ts');
const Flow = await import('./screen-flow-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const src = (name) => stripComments(read(`../../app/proplus/${name}.tsx`));
const REM = src('reminders-edit');
const LIST = src('lists-edit');
const ADD = src('attachments-add');
const DETAIL = src('attachments-detail');
const IMAGE_HOOK = stripComments(read('../../hooks/use-attachment-image-add.ts'));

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

// ─── 追加の状態：openedGate（3つの画面） ───────────────────────────────────────────────

test('B2a-1 リマインダーの追加の状態：openedGate × アクセス × 読み込みの状態 × 旅行の有無の全組が、独立に書いた表と同じ', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) for (const openedGate of GATES) {
    n++;
    const got = R.resolveReminderEdit({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate, reminderId: null, reminders: [], deleting: false });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}/${openedGate}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      if (!canWrite(access, loadStatus, deleteIncomplete)) want = { kind: 'denied' };
      else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' }; // 保存の結果が分からない間は、旅行の読み込みより先に理由の案内
      else if (openedGate === 'loading') want = { kind: 'loading' };
      else if (openedGate === 'missing') want = { kind: 'tripNotFound' }; // noTrip（旅行が無い）とは別
      else if (tripId === null) want = { kind: 'noTrip' };
      else want = { kind: 'form', mode: 'create', tripId, editable: true, actions: R.REMINDER_ACTIONS_ALL, notice: null };
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4);
});

test('B2a-2 リストの追加の状態：旅行ごとのリスト（持ち物・この旅行の買い物）は openedGate を見る。日常の買い物は旅行に属さないので、openedGate・tripId に依らず開ける', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true])
    for (const list of ['packing', 'shopping', null]) for (const scope of ['trip', 'daily']) for (const tripId of [null, 7]) for (const openedGate of GATES) {
      n++;
      const got = L.resolveListEdit({ access, loadStatus, deleteIncomplete, saveUnknown, list, scope, tripId, openedGate, itemId: null, items: [], deleting: false });
      const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${list}/${scope}/${tripId}/${openedGate}`;
      let want = gateWant(access, loadStatus, deleteIncomplete);
      if (want === null) {
        if (list === null) want = { kind: 'notFound' };
        else if (!canWrite(access, loadStatus, deleteIncomplete)) want = { kind: 'denied' };
        else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' };
        else {
          const daily = list === 'shopping' && scope === 'daily'; // 持ち物は常に旅行ごと
          const form = (t) => ({ kind: 'form', mode: 'create', list, tripId: t, editable: true, actions: L.listActionsFor(list, true), notice: null });
          if (daily) want = form(null);
          else if (openedGate === 'loading') want = { kind: 'loading' };
          else if (openedGate === 'missing') want = { kind: 'tripNotFound' };
          else if (tripId === null) want = { kind: 'noTrip' };
          else want = form(tripId);
        }
      }
      assert.deepEqual(got, want, label);
    }
  assert.equal(n, 4 * 5 * 2 * 2 * 3 * 2 * 2 * 4);
});

test('B2a-3 添付の追加の状態：openedGate × アクセス × 読み込みの状態 × 旅行の有無の全組が、独立に書いた表と同じ', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) for (const openedGate of GATES) {
    n++;
    const got = A.resolveAttachmentEdit({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate, attachmentId: null, attachments: [], deleting: false, target: { kind: 'trip' } });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}/${openedGate}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      if (!canWrite(access, loadStatus, deleteIncomplete)) want = { kind: 'denied' };
      else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' };
      else if (openedGate === 'loading') want = { kind: 'loading' };
      else if (openedGate === 'missing') want = { kind: 'tripNotFound' };
      else if (tripId === null) want = { kind: 'noTrip' };
      else want = { kind: 'create', tripId, owner: { type: 'trip' } };
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4);
});

// ─── 編集（id で開く）は openedGate を見ない ───────────────────────────────────────────

const REMINDER = { id: 'r1', tripId: 3, deletedAt: null, title: 't', target: { type: 'none' }, trigger: { type: 'absolute', atLocal: '2026-12-01T10:00', tz: 'UTC' }, enabled: true };
const ITEM = { id: 'i1', listKind: 'packing', tripId: 3, deletedAt: null, title: 'x', checked: false };
const ATT = { id: 'a1', tripId: 3, deletedAt: null, title: 'f', kind: 'url', owner: { type: 'trip' } };

test('B2a-4 編集・詳細（id で開く）：openedGate を見ない（見つからない・読み込み中でも開ける）。保存先はその項目自身の旅行（終了した旅行でもよい）', () => {
  const base = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 7 };
  const rem = (openedGate, tripId = 7) => R.resolveReminderEdit({ ...base, tripId, openedGate, reminderId: 'r1', reminders: [REMINDER], deleting: false });
  const lst = (openedGate, tripId = 7) => L.resolveListEdit({ ...base, tripId, openedGate, list: null, scope: 'trip', itemId: 'i1', items: [ITEM], deleting: false });
  const att = (openedGate, tripId = 7) => A.resolveAttachmentEdit({ ...base, tripId, openedGate, attachmentId: 'a1', attachments: [ATT], deleting: false });
  for (const [name, f] of [['reminder', rem], ['list', lst], ['attachment', att]]) {
    const ready = f('ready');
    assert.ok(['form', 'detail'].includes(ready.kind), name);
    assert.equal(ready.tripId, 3, `${name}: 項目自身の旅行（開いている旅行 7 ではない）`);
    for (const g of GATES) assert.deepEqual(f(g), ready, `${name}/${g}`);
    // 開いている旅行（tripId 引数）が null・別の旅行でも、項目自身の旅行のまま
    for (const tripId of [null, 9]) for (const g of GATES) assert.deepEqual(f(g, tripId), ready, `${name}/${g}/${tripId}`);
  }
  // 見るだけの人も、終了した旅行の項目を開ける（書けない）
  const ro = R.resolveReminderEdit({ ...base, access: 'read_only', openedGate: 'missing', reminderId: 'r1', reminders: [REMINDER], deleting: false });
  assert.deepEqual([ro.kind, ro.editable], ['form', false]);
  // 項目が無ければ notFound（旅行の読み込みの状態に依らない）
  for (const g of GATES) {
    assert.deepEqual(R.resolveReminderEdit({ ...base, openedGate: g, reminderId: 'nope', reminders: [REMINDER], deleting: false }), { kind: 'notFound' });
    assert.deepEqual(A.resolveAttachmentEdit({ ...base, openedGate: g, attachmentId: 'nope', attachments: [ATT], deleting: false }), { kind: 'notFound' });
  }
});

test('B2a-5 経路の無い利用は今まで通り：openedGate を省いた呼び出しは ready と同じ・経路なし（none）の見え方の gate と同じ。固定は使用中の旅行', () => {
  const view = Core.openedTripView({ route: Core.ROUTE_TRIP_NONE, activeTrip: { id: 7, name: 'x' }, loaded: { status: 'idle', trip: null } });
  assert.equal(view.gate, 'ready', '経路の引数が無い時の gate は ready（旅行の行を待たない）');
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) {
    const base = { access, loadStatus, deleteIncomplete: false, saveUnknown, tripId };
    const r = (o) => R.resolveReminderEdit({ ...base, ...o, reminderId: null, reminders: [], deleting: false });
    const l = (o) => L.resolveListEdit({ ...base, ...o, list: 'packing', scope: 'trip', itemId: null, items: [], deleting: false });
    const a = (o) => A.resolveAttachmentEdit({ ...base, ...o, attachmentId: null, attachments: [], deleting: false, target: { kind: 'trip' } });
    for (const f of [r, l, a]) {
      assert.deepEqual(f({}), f({ openedGate: 'ready' }));
      assert.deepEqual(f({}), f({ openedGate: view.gate }));
    }
  }
  // 固定：経路なしなら、開いた時の使用中の旅行（2引数の旧い呼び方と同じ）。起動の直後で未決定なら最初に決まった旅行
  for (const pinned of [null, 3]) for (const active of [null, 7]) {
    assert.equal(Core.pinOpenedTripId(pinned, active), pinned ?? active);
    assert.equal(Core.pinOpenedTripId(pinned, active, Core.ROUTE_TRIP_NONE), pinned ?? active);
  }
  // 画面の流れ（initialOpenedPin → settleOpenedPin）：使用中の旅行が決まった後は変わらない（途中で使用中の旅行が変わっても、別の旅行へ保存しない）
  let pin = Core.initialOpenedPin(null, Core.ROUTE_TRIP_NONE);
  assert.equal(pin.tripId, null);
  pin = Core.settleOpenedPin(pin, 5, Core.ROUTE_TRIP_NONE);
  assert.equal(pin.tripId, 5, '起動の直後で未決定 → 最初に決まった旅行');
  assert.equal(Core.settleOpenedPin(pin, 8, Core.ROUTE_TRIP_NONE), pin, '使用中の旅行が変わっても保存先は動かない（同じ物）');
  // 戻り先：経路なしの listEditFallback は旧い値と同じ（tripId の欄が無い）
  const items = [{ id: 'p', listKind: 'packing', tripId: 1 }, { id: 'd', listKind: 'shopping', tripId: null }];
  assert.deepEqual(L.listEditFallback({ itemId: 'p', kind: null, scope: 'trip', items }), { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip' } });
  assert.deepEqual(L.listEditFallback({ itemId: 'd', kind: null, scope: 'trip', items, route: Core.ROUTE_TRIP_NONE }), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } });
  assert.deepEqual(L.listEditFallback({ itemId: null, kind: 'shopping', scope: 'daily', items }), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } });
  assert.equal(Object.hasOwn(L.listEditFallback({ itemId: null, kind: null, scope: 'trip', items }).params, 'tripId'), false);
});

// ─── 経路 → 見え方 → 状態の通し ──────────────────────────────────────────────────────────

const A5 = { id: 5, name: '使用中の旅' };
const ENDED9 = { status: 'ready', trip: { id: 9, name: 'ローマ', ended: true } };
const OPEN9 = { status: 'ready', trip: { id: 9, name: 'パリ', ended: false } };
const IDLE = { status: 'idle', trip: null };
const LOAD = { status: 'loading', trip: null };
const GONE = { status: 'ready', trip: null };
const FAILED = { status: 'failed', trip: null };
const ENDED_BANNER = { key: 'proplus.openedTrip.ended', params: { name: 'ローマ' } };
const OTHER_BANNER = { key: 'proplus.openedTrip.other', params: { name: 'パリ' } };
const NOT_FOUND_BANNER = { key: 'proplus.openedTrip.notFound' };

/**
 * 画面（reminders-edit・lists-edit・attachments-add）が組む通りに、経路の引数から追加の状態を決める（画面の中の式を独立に書き直したもの。静的な試験が画面と同じ形かを見る）。
 * `resolve` は画面の状態を返す関数（`tripId`・`openedGate` を受ける）
 */
function addScreen(resolve, raw, activeTrip, loaded) {
  const route = Core.parseRouteTripId(raw);
  const activeTripId = activeTrip?.id ?? null;
  const opened = Core.openedTripView({ route, activeTrip, loaded });
  const pin = Core.settleOpenedPin(Core.initialOpenedPin(activeTripId, route), activeTripId, route);
  const state = resolve({ tripId: pin.tripId, openedGate: opened.gate });
  return { kind: state.kind, tripId: state.tripId ?? null, banner: Core.openedTripBannerMessage(opened.banner), key: pin.key, backParams: Core.routeTripParams(route) };
}

const ADD_RESOLVERS = {
  reminders: (o) => R.resolveReminderEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, reminderId: null, reminders: [], deleting: false, ...o }),
  lists: (o) => L.resolveListEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'packing', scope: 'trip', itemId: null, items: [], deleting: false, ...o }),
  attachments: (o) => A.resolveAttachmentEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, attachmentId: null, attachments: [], deleting: false, target: { kind: 'trip' }, ...o }),
};

test('B2a-6 通し（追加の3画面）：引数なし・終了した旅行・終了していない別の旅行・使用中と同じ旅行・読み込み中・消えた旅行・読めない・形が違う引数', () => {
  const form = (name) => (name === 'attachments' ? 'create' : 'form');
  for (const [name, resolve] of Object.entries(ADD_RESOLVERS)) {
    const F = form(name);
    const table = [
      // [名前, 引数, 使用中, 読み込み, 期待 { kind, tripId, banner, backParams }]
      ['引数なし・使用中あり', undefined, A5, IDLE, { kind: F, tripId: 5, banner: null, backParams: undefined }],
      ['引数なし・使用中なし', undefined, null, IDLE, { kind: 'noTrip', tripId: null, banner: null, backParams: undefined }],
      ['終了した旅行を開く', '9', A5, ENDED9, { kind: F, tripId: 9, banner: ENDED_BANNER, backParams: { tripId: '9' } }],
      ['終了した旅行を開く・使用中の旅行が無い', '9', null, ENDED9, { kind: F, tripId: 9, banner: ENDED_BANNER, backParams: { tripId: '9' } }],
      ['終了していない別の旅行を開く', '9', A5, OPEN9, { kind: F, tripId: 9, banner: OTHER_BANNER, backParams: { tripId: '9' } }],
      ['使用中と同じ旅行を開く（行は待たない・案内なし）', '5', A5, IDLE, { kind: F, tripId: 5, banner: null, backParams: { tripId: '5' } }],
      ['別の旅行・読み込み中', '9', A5, LOAD, { kind: 'loading', tripId: null, banner: null, backParams: { tripId: '9' } }],
      ['別の旅行・読み込みの前（idle）', '9', A5, IDLE, { kind: 'loading', tripId: null, banner: null, backParams: { tripId: '9' } }],
      ['消えた旅行（行が無い）', '9', A5, GONE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: { tripId: '9' } }],
      ['読めない', '9', A5, FAILED, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: { tripId: '9' } }],
      ['0', '0', A5, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
      ['負の数', '-1', A5, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
      ['小数', '1.0', A5, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
      ['配列', ['5'], A5, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
      ['空文字', '', A5, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
      ['桁あふれ', '99999999999999999', A5, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
      ['安全な整数を超える', '9007199254740992', A5, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
      ['形が違う・使用中なし', 'x', null, IDLE, { kind: 'tripNotFound', tripId: null, banner: NOT_FOUND_BANNER, backParams: undefined }],
    ];
    for (const [label, raw, active, loaded, want] of table) {
      const got = addScreen(resolve, raw, active, loaded);
      assert.deepEqual({ kind: got.kind, tripId: got.tripId, banner: got.banner, backParams: got.backParams }, want, `${name}: ${label}`);
    }
    // 形が違う引数は、使用中の旅行へ追加させない（どの経路でも、使用中の旅行の id が保存先に出ない）
    for (const raw of ['0', '-1', '1.0', ' 1', '1e3', '１', '', null, ['5'], '99999999999999999', '9007199254740992']) {
      assert.notEqual(addScreen(resolve, raw, A5, IDLE).kind, F, `${name}: ${JSON.stringify(raw)}`);
    }
    // 見るだけの人は、終了した旅行へ追加の画面を開いても入力欄を出さない（denied。旅行の読み込みより先）
    const ro = (o) => resolve({ ...o, access: 'read_only' });
    assert.equal(addScreen(ro, '9', A5, ENDED9).kind, 'denied', `${name}: read_only`);
    assert.equal(addScreen(ro, '9', A5, GONE).kind, 'denied', `${name}: read_only・消えた旅行`);
    // 経路の引数が変わると鍵が変わる（フォームを作り直す・案内と保存先が食い違わない）
    assert.notEqual(addScreen(resolve, '9', A5, ENDED9).key, addScreen(resolve, '5', A5, IDLE).key);
    assert.notEqual(addScreen(resolve, '9', A5, ENDED9).key, addScreen(resolve, undefined, A5, IDLE).key);
  }
});

test('B2a-7 通し（リスト）：日常の買い物は、経路の旅行が終了していても・見つからなくても・形が違っても開ける（旅行に属さない）。持ち物・この旅行の買い物は旅行が要る', () => {
  const daily = (o) => L.resolveListEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'shopping', scope: 'daily', itemId: null, items: [], deleting: false, ...o });
  for (const [label, raw, active, loaded] of [['引数なし', undefined, A5, IDLE], ['終了した旅行', '9', A5, ENDED9], ['読み込み中', '9', A5, LOAD], ['消えた旅行', '9', A5, GONE], ['形が違う', 'x', A5, IDLE], ['使用中なし', undefined, null, IDLE]]) {
    const got = addScreen(daily, raw, active, loaded);
    assert.deepEqual([got.kind, got.tripId], ['form', null], label);
  }
  for (const list of ['packing', 'shopping']) {
    const trip = (o) => L.resolveListEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list, scope: 'trip', itemId: null, items: [], deleting: false, ...o });
    assert.deepEqual([addScreen(trip, '9', A5, ENDED9).kind, addScreen(trip, '9', A5, ENDED9).tripId], ['form', 9], `${list}: 終了した旅行`);
    assert.equal(addScreen(trip, '9', A5, GONE).kind, 'tripNotFound', list);
    assert.equal(addScreen(trip, 'x', A5, IDLE).kind, 'tripNotFound', list);
  }
  // 持ち物は scope=daily を渡されても旅行ごと（効かない）
  const pk = (o) => L.resolveListEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'packing', scope: 'daily', itemId: null, items: [], deleting: false, ...o });
  assert.equal(addScreen(pk, '9', A5, GONE).kind, 'tripNotFound');
});

// ─── 戻り先 ───────────────────────────────────────────────────────────────────────────────

test('B2a-8 リストの戻り先：経路の旅行（route）で開いた時は、その旅行の一覧へ戻る（tripId を足す）。形が違う・引数なしは足さない。項目の種類・範囲は今まで通り', () => {
  const items = [{ id: 'p', listKind: 'packing', tripId: 1 }, { id: 'd', listKind: 'shopping', tripId: null }, { id: 's', listKind: 'shopping', tripId: 1 }];
  const route9 = Core.parseRouteTripId('9');
  const at = (itemId, kind, scope, route) => L.listEditFallback({ itemId, kind, scope, items, route });
  assert.deepEqual(at(null, 'packing', 'trip', route9), { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip', tripId: '9' } });
  assert.deepEqual(at(null, 'shopping', 'daily', route9), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily', tripId: '9' } });
  assert.deepEqual(at('p', null, 'trip', route9), { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip', tripId: '9' } });
  assert.deepEqual(at('d', null, 'trip', route9), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily', tripId: '9' } });
  assert.deepEqual(at('nope', null, 'trip', route9), { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip', tripId: '9' } });
  for (const raw of ['x', '0', ['9'], '']) assert.equal(Object.hasOwn(at(null, 'packing', 'trip', Core.parseRouteTripId(raw)).params, 'tripId'), false, `形が違う ${JSON.stringify(raw)} は足さない`);
  assert.equal(Object.hasOwn(at(null, 'packing', 'trip', Core.ROUTE_TRIP_NONE).params, 'tripId'), false);
  // 他の2画面の戻り先は routeTripParams をそのまま使う
  assert.deepEqual(Core.routeTripParams(route9), { tripId: '9' });
  assert.equal(Core.routeTripParams(Core.parseRouteTripId(undefined)), undefined);
});

// ─── 終了した旅行の案内（リマインダー） ─────────────────────────────────────────────────────

test('B2a-9 終了の案内（リマインダー）：旅行の一覧を読み終えていて、そのフォームの旅行が終了している時だけ。読み込み中・読めない・読んでいない（使用中と同じ旅行）・終了していない旅行は出さない。5-A の集合（endedTripIdsOf）と同じ判定', () => {
  const trips = [{ id: 5, name: 'a', ended: false }, { id: 9, name: 'b', ended: true }, { id: 11, name: 'c', ended: true }];
  const ready = { status: 'ready', trips };
  assert.equal(R.reminderTripEnded({ formTripId: 9, names: ready }), true);
  assert.equal(R.reminderTripEnded({ formTripId: 11, names: ready }), true);
  assert.equal(R.reminderTripEnded({ formTripId: 5, names: ready }), false, '終了していない旅行');
  assert.equal(R.reminderTripEnded({ formTripId: 99, names: ready }), false, '一覧に無い旅行（消えた）：鳴るかは予約の側の決め。案内は出さない');
  for (const status of ['idle', 'loading', 'failed']) assert.equal(R.reminderTripEnded({ formTripId: 9, names: { status, trips } }), false, status);
  // 5-A と同じ判定：集合を作る関数の結果と、いつも一致する
  for (const status of ['idle', 'loading', 'ready', 'failed']) for (const id of [5, 9, 11, 99]) {
    const set = R.endedTripIdsOf({ status, trips });
    assert.equal(R.reminderTripEnded({ formTripId: id, names: { status, trips } }), set !== null && set.has(id), `${status}/${id}`);
  }
});

// ─── 保存の時の旅行の確かめ（requireTripId）は開いている旅行 ─────────────────────────────────────

test('B2a-10 保存の時の旅行の確かめ：終了した旅行は「ある」・一覧に無い旅行は「無い」（画面は開いている旅行を渡す。使用中の旅行ではない）', async () => {
  const readTrips = async () => [{ id: 5, name: '使用中の旅', ended: false }, { id: 9, name: 'ローマ', ended: true }];
  assert.equal(await Flow.tripStillExists(9, readTrips), true, '終了した旅行へ保存できる（D7）');
  assert.equal(await Flow.tripStillExists(12, readTrips), false, '消えた旅行へは保存しない');
  // 流れの中でも：開いている旅行（9）を確かめ、終了していても保存まで進む。消えていれば保存しない
  for (const [id, applied, action] of [[9, 1, 'leave'], [12, 0, 'stay']]) {
    let n = 0;
    const log = [];
    const t = {
      gate: Flow.createBusyGate(), deferral: Flow.createLeaveDeferral(), readTrips, isFocused: () => true, getStackIndex: () => 1, getFallback: () => '/f', back: () => log.push('back'),
      replace: (h) => log.push(`replace:${JSON.stringify(h)}`), fallbackError: 'FB', unavailableError: 'UN', setBusy: () => {}, setErrors: (e) => log.push(`errors:${JSON.stringify(e)}`), setDeleting: () => {},
    };
    const got = await Flow.runApplyFlow(Flow.buildApplyFlowDeps(t, async () => { n++; return { ok: true }; }, { leaveOnSuccess: true, requireTripId: id }));
    assert.equal(n, applied, `旅行 ${id}`);
    assert.equal(got === 'leave' ? 'leave' : 'stay', action, `旅行 ${id}`);
  }
});

// ─── 辞書 ─────────────────────────────────────────────────────────────────────────────────

test('B2a-11 辞書：終了した旅行のリマインダーの案内は 13 言語にあり、差し込みの欄を持たない。日本語は「終了している」「鳴りません」を言う', () => {
  const langs = Object.keys(DICTIONARIES);
  assert.equal(langs.length, 13);
  for (const lang of langs) {
    const text = DICTIONARIES[lang]['proplus.reminders.edit.tripEnded'];
    assert.equal(typeof text, 'string', lang);
    assert.ok(text.trim().length > 0, lang);
    assert.equal(/\{\w+\}/.test(text), false, `${lang}: 差し込みの欄を持たない`);
  }
  const ja = DICTIONARIES.ja['proplus.reminders.edit.tripEnded'];
  assert.match(ja, /終了/);
  assert.match(ja, /鳴りません/);
  // 見つからない案内・開いている案内は B1 の文をそのまま使う（新しいキーを足していない）
  assert.ok(DICTIONARIES.ja['proplus.openedTrip.notFound'] && DICTIONARIES.ja['proplus.openedTrip.ended'] && DICTIONARIES.ja['proplus.openedTrip.other']);
});

// ─── 画面の結線（静的） ────────────────────────────────────────────────────────────────

/** 追加の3画面に共通の結線：経路の引数を1回だけ厳密に読み、旅行の行を読むだけで開き、固定は経路の引数と組、状態の決めは開いた旅行と gate を受ける、見つからない旅行は別の案内 */
function assertAddWiring(name, code, paramsType, resolveCall) {
  assert.match(code, new RegExp(`useLocalSearchParams<${paramsType}>\\(\\);`), `${name}: 経路の引数 tripId を取る`);
  assert.equal((code.match(/parseRouteTripId\(/g) ?? []).length, 1, `${name}: 経路の引数を読むのは1回`);
  assert.match(code, /const route = parseRouteTripId\(tripParam\);/, name);
  assert.match(code, /const loadedTrip = useOpenedTrip\(route\);/, name);
  assert.match(code, /const opened = openedTripView\(\{ route, activeTrip, loaded: loadedTrip \}\);/, name);
  assert.match(code, /const \[pin, setPin\] = useState<OpenedPin>\(\(\) => initialOpenedPin\(activeTripId, route\)\);/, name);
  assert.match(code, /const settledPin = settleOpenedPin\(pin, activeTripId, route\);/, name);
  assert.match(code, /if \(settledPin !== pin\) setPin\(settledPin\);/, name);
  assert.match(code, /const openedTripId = settledPin\.tripId;/, name);
  assert.equal(/\bsetOpenedTripId\b|\bpinnedTripId\b/.test(code), false, `${name}: 旧い形（経路の引数と組にしない固定）を持たない`);
  assert.match(code, resolveCall, `${name}: 状態の決めは開いた旅行と gate を受ける`);
  assert.match(code, /case 'tripNotFound':[\s\S]*?t\('proplus\.openedTrip\.notFound'\)/, `${name}: 見つからない旅行は別の案内`);
  assert.match(code, /key=\{`[^`]*\$\{settledPin\.key\}`\}/, `${name}: フォームの key に鍵`);
  assert.equal(/setActiveTrip|useTrips\b|setSelectedCurrency|useSettingsStore|restoreTrip|archiveTrip|switchTrip/.test(code), false, `${name}: 使用中の旅行・設定・終了を変えない`);
}

test('B2a-12 リマインダーの追加・編集の画面：経路の旅行で追加・案内・見つからない旅行・戻り先・終了の案内', () => {
  assertAddWiring('reminders-edit', REM, '\\{ id\\?: string; tripId\\?: string \\| string\\[\\] \\}', /tripId: openedTripId, openedGate: opened\.gate, reminderId: id \?\? null/);
  assert.match(REM, /useApplyFlow\(\{ fallback: \{ pathname: '\/proplus\/reminders', params: routeTripParams\(route\) \} \}\)/, '戻り先は開いている旅行の一覧');
  assert.match(REM, /banner=\{opened\.banner\}/);
  // 案内：追加の時だけ・同じ内容の他の旅行の案内を二重に出さない
  assert.match(REM, /const openedBanner = mode === 'create' \? openedTripBannerMessage\(banner\) : null;/);
  assert.match(REM, /\{openedBanner !== null && <Notice>\{t\(openedBanner\.key, openedBanner\.params\)\}<\/Notice>\}/);
  assert.match(REM, /\{otherTrip !== null && openedBanner === null && \(/);
  // 終了の案内：旅行の一覧の読み込み（フォームが他の旅行の名前を引くものと同じ）から core の関数で決める。追加（経路）も編集（id）も同じ道
  assert.equal((REM.match(/useAllTripNames\(/g) ?? []).length, 1, '旅行の一覧の読み込みは1つ（名前の案内と終了の案内で共有）');
  assert.match(REM, /const names = useAllTripNames\(tripId !== activeTrip\?\.id\);/);
  assert.match(REM, /const tripEnded = reminderTripEnded\(\{ formTripId: tripId, names \}\);/);
  assert.match(REM, /\{tripEnded && <Notice>\{t\('proplus\.reminders\.edit\.tripEnded'\)\}<\/Notice>\}/);
  assert.equal(/\.ended\b/.test(REM), false, '終了の判断は画面に書かない（core の関数）');
  // 保存の時の旅行の確かめは、追加ならそのフォームの旅行（開いている旅行）
  assert.match(REM, /flow\.run\(buildSaveReminderOp\(\{ reminderId, tripId, draft \}\), \{ leaveOnSuccess: true, requireTripId: mode === 'create' \? tripId : null \}\)/);
  assert.match(REM, /tripId=\{state\.tripId\}/);
});

test('B2a-13 リストの追加・編集の画面：経路の旅行で追加・案内（日常の買い物には出さない）・見つからない旅行・戻り先（listEditFallback の route）', () => {
  assertAddWiring('lists-edit', LIST, '\\{ id\\?: string; kind\\?: string; scope\\?: string; tripId\\?: string \\| string\\[\\] \\}', /scope: parseListScope\(scope\), tripId: openedTripId, openedGate: opened\.gate,/);
  assert.match(LIST, /useApplyFlow\(\{ fallback: listEditFallback\(\{ itemId: id \?\? null, kind: parseListKind\(kind\), scope: parseListScope\(scope\), items: data\.listItems, route \}\) \}\)/);
  assert.match(LIST, /banner=\{opened\.banner\}/);
  assert.match(LIST, /const openedBanner = mode === 'create' && tripId !== null \? openedTripBannerMessage\(banner\) : null;/, '日常の買い物（tripId が null）には案内を出さない');
  assert.match(LIST, /\{openedBanner !== null && <Notice>\{t\(openedBanner\.key, openedBanner\.params\)\}<\/Notice>\}/);
  assert.match(LIST, /\{otherTrip !== null && openedBanner === null && \(/);
  assert.match(LIST, /requireTripId: mode === 'create' \? tripId : null/);
  assert.match(LIST, /tripId=\{state\.tripId\}/);
});

test('B2a-14 添付の追加の画面：経路の旅行で追加・案内・見つからない旅行。URL の追加も画像の追加も、保存先・保存の時の旅行の確かめ・戻り先が同じ開いている旅行', () => {
  assertAddWiring('attachments-add', ADD, '\\{ mode\\?: string; tripId\\?: string \\| string\\[\\]; owner\\?: string \\| string\\[\\] \\}', /tripId: openedTripId, openedGate: opened\.gate, attachmentId: null/);
  assert.match(ADD, /const flow = useApplyFlow\(\{ fallback: \{ pathname: '\/proplus\/attachments', params: ownerFallbackParams\(route, ownerRoute\) \} \}\);/, 'URL の追加の戻り先');
  assert.match(ADD, /const imageAdd = useAttachmentImageAdd\(\{ fallback: \{ pathname: '\/proplus\/attachments', params: ownerFallbackParams\(route, ownerRoute\) \} \}\);/, '画像の追加の戻り先も開いている旅行');
  assert.match(ADD, /key=\{`\$\{mode \?\? 'image'\}:\$\{attachmentOwnerKey\(state\.owner\)\}:\$\{settledPin\.key\}`\}/);
  assert.match(ADD, /tripId=\{state\.tripId\} owner=\{state\.owner\} banner=\{opened\.banner\}/, 'フォームの旅行は状態の決めが返した旅行（開いている旅行）');
  assert.match(ADD, /flow\.run\(buildSaveUrlOp\(\{ tripId, owner, draft \}\), \{ leaveOnSuccess: true, requireTripId: tripId \}\)/, 'URL：保存先も確かめもフォームの旅行');
  assert.match(ADD, /imageAdd\.add\(\{ tripId, owner, title: draft\.title \}\)/, '画像：同じフォームの旅行を渡す');
  assert.match(ADD, /const openedBanner = openedTripBannerMessage\(banner\);/);
  assert.match(ADD, /\{openedBanner !== null && <Notice>\{t\(openedBanner\.key, openedBanner\.params\)\}<\/Notice>\}/);
  // 画像の追加の hook：確かめる旅行は、画面から受けた旅行（req.tripId）だけ。使用中の旅行・store を持たない（本文は hook の固定が止める）
  assert.match(IMAGE_HOOK, /\{ leaveOnSuccess: true, requireTripId: req\.tripId \}/);
  assert.equal(/useTripStore|activeTrip|trip-store/.test(IMAGE_HOOK), false);
});

test('B2a-15 添付の詳細の画面：経路の引数 tripId は削除の後の戻り先と鍵にだけ使う。旅行の行を読まず・openedGate を見ず、その添付自身の旅行を出す（形が違う・消えた旅行でも開く）', () => {
  assert.match(DETAIL, /useLocalSearchParams<\{ id\?: string; tripId\?: string \| string\[\] \}>\(\);/);
  assert.equal((DETAIL.match(/parseRouteTripId\(/g) ?? []).length, 1);
  assert.match(DETAIL, /const route = parseRouteTripId\(tripParam\);/);
  assert.match(DETAIL, /const \[pin, setPin\] = useState<OpenedPin>\(\(\) => initialOpenedPin\(activeTripId, route\)\);/);
  assert.match(DETAIL, /const settledPin = settleOpenedPin\(pin, activeTripId, route\);/);
  assert.match(DETAIL, /if \(settledPin !== pin\) setPin\(settledPin\);/);
  assert.match(DETAIL, /const openedTripId = settledPin\.tripId;/);
  assert.match(DETAIL, /useApplyFlow\(\{ fallback: \{ pathname: '\/proplus\/attachments', params: routeTripParams\(route\) \} \}\)/);
  assert.match(DETAIL, /<AttachmentDetail key=\{`\$\{state\.attachment\.id\}:\$\{settledPin\.key\}`\}/);
  assert.equal(/useOpenedTrip|openedGate|openedTripView|tripNotFound/.test(DETAIL), false, '詳細は旅行の行を待たない・見つからない旅行で止めない');
  assert.equal(/setActiveTrip|useTrips\b|setSelectedCurrency|useSettingsStore|restoreTrip|archiveTrip|switchTrip/.test(DETAIL), false);
  // 詳細の状態は経路の引数に依らない：形が違う・別の旅行・引数なしでも、同じ添付を出す
  const att = (tripId) => A.resolveAttachmentEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId, attachmentId: 'a1', attachments: [ATT], deleting: false });
  const want = att(3);
  assert.equal(want.kind, 'detail');
  for (const tripId of [null, 5, 9]) assert.deepEqual(att(tripId), want, String(tripId));
});

test('B2a-16 経路の無い利用が変わる唯一の所（D7）：終了した旅行のリマインダーを id で開く（編集）と「鳴りません」の案内が出る。状態・保存先・戻り先は変わらない', () => {
  // 設計 D7「終了した旅行へのリマインダーの追加・編集は許し『鳴りません』」：案内は追加だけでなく編集にも出す。経路の無い利用者が、終了した旅行のリマインダーを
  // id（検索の結果など）で開いた時だけ、案内が1行足される（情報だけ。状態・保存先・戻り先・操作は変わらない：下の3つで固定）
  const ended = { ...REMINDER, tripId: 9 };
  const base = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, reminderId: 'r1', reminders: [ended], deleting: false };
  const noRoute = R.resolveReminderEdit({ ...base, tripId: 5 }); // 経路なし：開いた旅行は使用中の旅行 5
  assert.deepEqual(noRoute, { kind: 'form', mode: 'edit', tripId: 9, editable: true, actions: R.REMINDER_ACTIONS_ALL, notice: null }, '保存先は項目自身の旅行（終了した 9）');
  for (const extra of [{ tripId: null }, { tripId: 5, openedGate: 'ready' }, { tripId: 5, openedGate: 'missing' }, { tripId: 5, openedGate: 'loading' }]) {
    assert.deepEqual(R.resolveReminderEdit({ ...base, ...extra }), noRoute, JSON.stringify(extra));
  }
  const names = { status: 'ready', trips: [{ id: 5, name: '使用中の旅', ended: false }, { id: 9, name: 'ローマ', ended: true }] };
  assert.equal(R.reminderTripEnded({ formTripId: noRoute.tripId, names }), true, '案内が出る（項目の旅行が終了している）');
  assert.equal(R.reminderTripEnded({ formTripId: 5, names }), false, '終了していない旅行のリマインダーを開いても、案内は出ない（今まで通り）');
  // 画面：案内は mode で絞らない（D7）。絞ると、この例外が消える（その時は D7 と合わせて見直す）
  assert.match(REM, /\{tripEnded && <Notice>\{t\('proplus\.reminders\.edit\.tripEnded'\)\}<\/Notice>\}/);
  assert.equal(/mode === 'create'[^\n]*tripEnded|tripEnded[^\n]*mode === 'create'/.test(REM), false);
});
