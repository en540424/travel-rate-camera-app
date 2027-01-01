/**
 * H-X25 5-B（B3a）：リマインダー・添付・リストの一覧と、リストを写す画面が、経路の引数 `tripId` で開いた旅行（終了した旅行でもよい）を扱う道。
 * 状態の表（`resolveRemindersScreen`・`resolveAttachmentsScreen`・`resolveListsScreen`・`resolveListCopy` の `openedGate`・`openedBanner`）・経路 → 見え方 → 状態の通し（独立に書いた表）・
 * 「経路の無い利用は今まで通り」・日常の買い物は旅行に依らない・終了した旅行の操作の出し分け（写す・記録として保存）・終了した旅行のリマインダーの案内（`NextRings.ended`）・
 * 追加の画面へ渡す引数（`routeAddParams`）・辞書・4画面の結線（静的）・listPin の追加の規則（良い例・悪い例）を確かめる。
 * 守ること：形が違う引数は使用中の旅行へ落とさない・旅行の行が見つからない/読めない時は noTrip と別の状態・読んでいる間は loading・
 * 一覧に出す旅行は経路の旅行が先・日常の買い物（scope=daily）は経路の旅行・案内に依らない（B2a のリストの編集の戻り先は daily でも `tripId` を持つので、一覧の側が無視する）・
 * 終了した旅行へは「前の旅行から写す」を出さず、直接開いても写す画面は理由の案内だけ（D6）・終了した旅行のリマインダーは「終了しているので鳴りません」と案内する（D7）。
 * 題の先頭の `B3a-N` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { allowListViolations, listPinOptionsOf, listPinViolations, LIST_PIN_SCREENS, OPENED_TRIP_ALLOW_PATHS, proplusScreenViolations, stripComments } from './proplus-static-sources.mjs';
import { Lists, Reminders, V2, clock } from './proplus-v2-fixtures.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);

const R = await import('./reminders-screen-core.ts');
const L = await import('./lists-screen-core.ts');
const A = await import('./attachments-screen-core.ts');
const Core = await import('./opened-trip-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const ROOT = new URL('../../../', import.meta.url);
const readRepo = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const PATHS = {
  reminders: 'src/app/proplus/reminders.tsx',
  attachments: 'src/app/proplus/attachments.tsx',
  lists: 'src/app/proplus/lists.tsx',
  copy: 'src/app/proplus/lists-copy.tsx',
};
const CODE = Object.fromEntries(Object.entries(PATHS).map(([k, p]) => [k, stripComments(readRepo(p))]));

const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }];
const GATES = [undefined, 'ready', 'loading', 'missing'];
const BANNERS = [Core.OPENED_TRIP_NO_BANNER, { kind: 'ended', name: 'ローマ' }, { kind: 'other', name: 'パリ' }, { kind: 'notFound' }];

/** 上の状態（hidden → loading → blocked → blocked〈deleteIncomplete〉→ upsell）を、独立に書いた表で返す。当たらなければ null */
function gateWant(access, loadStatus, deleteIncomplete) {
  if (access === 'hidden') return { kind: 'hidden' };
  if (loadStatus.status === 'loading') return { kind: 'loading' };
  if (loadStatus.status === 'blocked') return { kind: 'blocked', reason: loadStatus.reason };
  if (deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (access === 'upsell') return { kind: 'upsell' };
  return null;
}
const canWrite = (access, loadStatus, deleteIncomplete) => access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty') && !deleteIncomplete;

// ─── 一覧の状態：openedGate（リマインダー・添付） ───────────────────────────────────────────

test('B3a-1 リマインダーの一覧の状態：openedGate × アクセス × 読み込みの状態 × 旅行の有無の全組が、独立に書いた表と同じ（見つからない旅行は noTrip と別）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) for (const openedGate of GATES) {
    n++;
    const got = R.resolveRemindersScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}/${openedGate}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      if (openedGate === 'loading') want = { kind: 'loading' };
      else if (openedGate === 'missing') want = { kind: 'tripNotFound' };
      else if (tripId === null) want = { kind: 'noTrip', editable: canWrite(access, loadStatus, false) };
      else {
        const editable = canWrite(access, loadStatus, false) && !saveUnknown;
        want = { kind: 'ready', tripId, editable, actions: editable ? R.REMINDER_ACTIONS_ALL : R.REMINDER_ACTIONS_NONE, notice: saveUnknown ? 'saveUnknown' : null };
      }
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4);
});

test('B3a-2 添付の一覧の状態：openedGate × アクセス × 読み込みの状態 × 旅行の有無の全組が、独立に書いた表と同じ（見つからない旅行は noTrip と別）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) for (const openedGate of GATES) {
    n++;
    const got = A.resolveAttachmentsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate, target: { kind: 'trip' } });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}/${openedGate}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      if (openedGate === 'loading') want = { kind: 'loading' };
      else if (openedGate === 'missing') want = { kind: 'tripNotFound' };
      else if (tripId === null) want = { kind: 'noTrip', editable: canWrite(access, loadStatus, false) };
      else {
        const editable = canWrite(access, loadStatus, false) && !saveUnknown;
        want = { kind: 'ready', tripId, owner: { type: 'trip' }, editable, actions: editable ? A.ATTACHMENT_ACTIONS_ALL : A.ATTACHMENT_ACTIONS_NONE, notice: saveUnknown ? 'saveUnknown' : null };
      }
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4);
});

// ─── リストの一覧の状態 ───────────────────────────────────────────────────────────────────

/** 操作の一式（編集できる時）：持ち物は copy・買い物は handoff だけが種類ごとに決まり、案内で外れる */
const ACTIONS = (copy, handoff) => ({ add: true, edit: true, delete: true, check: true, move: true, copy, handoff });
const NO_ACTIONS = { add: false, edit: false, delete: false, check: false, move: false, copy: false, handoff: false };
const LIST_SCOPES = [['packing', 'trip'], ['packing', 'daily'], ['shopping', 'trip'], ['shopping', 'daily']];

test('B3a-3 リストの一覧の状態：openedGate × 案内の種類 × 種類・範囲 × アクセス × 読み込み × 旅行の有無の全組が、独立に書いた表と同じ（日常の買い物は旅行にも案内にも依らない）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const [list, scope] of LIST_SCOPES) for (const tripId of [null, 7]) for (const openedGate of GATES) for (const openedBanner of BANNERS) {
    n++;
    const got = L.resolveListsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, list, scope, tripId, openedGate, openedBanner });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${list}/${scope}/${tripId}/${openedGate}/${openedBanner.kind}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      const eff = list === 'packing' ? 'trip' : scope; // 持ち物は常に旅行ごと
      if (eff !== 'daily' && openedGate === 'loading') want = { kind: 'loading' };
      else if (eff !== 'daily' && openedGate === 'missing') want = { kind: 'tripNotFound' };
      else if (eff === 'trip' && tripId === null) want = { kind: 'noTrip', editable: canWrite(access, loadStatus, false), list };
      else {
        const editable = canWrite(access, loadStatus, false) && !saveUnknown;
        let actions = NO_ACTIONS;
        if (editable) {
          // 旅行ごとのリストだけ、案内で外れる（日常の買い物は今まで通り）。終了した旅行：写さない・記録として保存しない。使用中と違う（終了していない）旅行：記録として保存しない
          const copy = list === 'packing' && !(eff === 'trip' && openedBanner.kind === 'ended');
          const handoff = list === 'shopping' && !(eff === 'trip' && (openedBanner.kind === 'ended' || openedBanner.kind === 'other'));
          actions = ACTIONS(copy, handoff);
        }
        want = { kind: 'ready', list, scope: eff, tripId: eff === 'daily' ? null : tripId, editable, actions, notice: saveUnknown ? 'saveUnknown' : null };
      }
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 4 * 2 * 4 * 4);
});

test('B3a-4 リストの操作の出し分け（openedListActions）：終了した旅行は写さない・使用中と違う旅行は記録として保存しない。日常の買い物・案内なしは何も変えない', () => {
  const base = (copy, handoff) => ({ add: true, edit: true, delete: true, check: true, move: true, copy, handoff });
  const none = L.LIST_ACTIONS_NONE;
  for (const scope of ['trip', 'daily']) {
    for (const [copy, handoff] of [[true, false], [false, true], [true, true], [false, false]]) {
      for (const banner of BANNERS) {
        const actions = base(copy, handoff);
        const got = L.openedListActions(actions, scope, banner);
        const label = `${scope}/${copy}/${handoff}/${banner.kind}`;
        if (scope === 'daily') { assert.deepEqual(got, actions, `${label}: 日常は変えない`); continue; }
        assert.equal(got.copy, copy && banner.kind !== 'ended', `${label}: copy`);
        assert.equal(got.handoff, handoff && banner.kind !== 'ended' && banner.kind !== 'other', `${label}: handoff`);
        // 写す・記録として保存以外は、案内に依らず変えない
        for (const k of ['add', 'edit', 'delete', 'check', 'move']) assert.equal(got[k], actions[k], `${label}: ${k}`);
      }
    }
  }
  // 何も出ない（見るだけ）なら、案内があっても何も増えない
  for (const banner of BANNERS) for (const scope of ['trip', 'daily']) assert.deepEqual(L.openedListActions(none, scope, banner), none);
  // 画面の部品の見え方（buildListsView）：終了した旅行では「前の旅行から写す」の入口が出ない。他の旅行・案内なしでは出る
  const c = clock();
  let s = V2.EMPTY_PROPLUS_STATE_V2;
  const pk = Lists.addListItem(s, { listKind: 'packing', tripId: 9, title: '靴下' }, c);
  s = pk.state;
  for (const [banner, show] of [[BANNERS[0], true], [BANNERS[1], false], [BANNERS[2], true], [BANNERS[3], true]]) {
    const screen = L.resolveListsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'packing', scope: 'trip', tripId: 9, openedGate: 'ready', openedBanner: banner });
    assert.equal(screen.kind, 'ready');
    const view = L.buildListsView({ state: s, list: 'packing', tripId: 9, actions: screen.actions });
    assert.equal(view.showCopy, show, `写す入口：${banner.kind}`);
  }
  // 買い物の「記録として保存」：チェック済みの買い物の行の導線は、案内なし・日常でだけ出る（終了した旅行・使用中と違う旅行の買い物には出ない）
  const sh = Lists.addListItem(s, { listKind: 'shopping', tripId: 9, title: '牛乳' }, c);
  s = Lists.setListItemChecked(sh.state, sh.value.id, true, c).state;
  const handoffShown = (scope, tripId, banner) => {
    const screen = L.resolveListsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'shopping', scope, tripId, openedGate: 'ready', openedBanner: banner });
    return L.buildListsView({ state: s, list: 'shopping', tripId: screen.tripId, actions: screen.actions }).items.some((i) => i.handoff !== null);
  };
  assert.equal(handoffShown('trip', 9, BANNERS[0]), true, '案内なし');
  assert.equal(handoffShown('trip', 9, BANNERS[1]), false, '終了した旅行');
  assert.equal(handoffShown('trip', 9, BANNERS[2]), false, '使用中と違う旅行');
});

test('B3a-5 listsOpenedBanner：日常の買い物には案内を出さない（旅行に属さないリストに「旅行『…』を開いています」を出さない）。旅行ごとのリストは案内をそのまま', () => {
  for (const banner of BANNERS) {
    assert.equal(L.listsOpenedBanner('daily', banner), Core.OPENED_TRIP_NO_BANNER, banner.kind);
    assert.equal(L.listsOpenedBanner('trip', banner), banner, banner.kind);
  }
  assert.equal(Core.openedTripBannerMessage(L.listsOpenedBanner('daily', BANNERS[1])), null);
  assert.deepEqual(Core.openedTripBannerMessage(L.listsOpenedBanner('trip', BANNERS[1])), { key: 'proplus.openedTrip.ended', params: { name: 'ローマ' } });
});

// ─── 追加の画面へ渡す引数 ─────────────────────────────────────────────────────────────────

test('B3a-6 routeAddParams：基の引数に、経路で旅行を開いた時（id）だけ tripId を足す。形が違う・経路なしは基のまま（基は書き換えない）', () => {
  const base = { mode: 'image' };
  const frozen = Object.freeze({ ...base });
  assert.deepEqual(Core.routeAddParams(Core.parseRouteTripId('9'), base), { mode: 'image', tripId: '9' });
  assert.deepEqual(Core.routeAddParams(Core.parseRouteTripId(undefined), base), { mode: 'image' });
  for (const raw of ['0', '-1', '1.0', ' 1', '1e3', '１', '', ['5'], '99999999999999999', '9007199254740992', 'x', null]) {
    const got = Core.routeAddParams(Core.parseRouteTripId(raw), base);
    assert.deepEqual(got, { mode: 'image' }, `形が違う：${JSON.stringify(raw)}`);
    assert.equal(Object.hasOwn(got, 'tripId'), false, `形が違うのに tripId がある：${JSON.stringify(raw)}`);
  }
  assert.deepEqual(Core.routeAddParams(Core.parseRouteTripId('9'), frozen), { mode: 'image', tripId: '9' }, '基を書き換えない（凍結した基でも作れる）');
  assert.deepEqual(base, { mode: 'image' });
  // 一覧の旅行（kind・scope を持つ）も同じ。日常の買い物でも経路があれば tripId を持つ（B2a のリストの編集の戻り先と同じ形。一覧の側が日常では無視する：B3a-9）
  assert.deepEqual(Core.routeAddParams(Core.parseRouteTripId('9'), { kind: 'shopping', scope: 'daily' }), { kind: 'shopping', scope: 'daily', tripId: '9' });
  // routeTripParams は今まで通り（基を持たない）
  assert.deepEqual(Core.routeTripParams(Core.parseRouteTripId('9')), { tripId: '9' });
  assert.equal(Core.routeTripParams(Core.parseRouteTripId(undefined)), undefined);
  assert.equal(Core.routeTripParams(Core.parseRouteTripId('x')), undefined);
});

// ─── 終了した旅行の「次に鳴る」 ──────────────────────────────────────────────────────────────

test('B3a-7 終了した旅行のリマインダー：「次に鳴る」は出さず ended（終了の案内）。鳴らない案内（ringsOff）・旅行の一覧が未読は今まで通り。終了していない旅行は今まで通り next', () => {
  const c = clock();
  const added = Reminders.addReminder(V2.EMPTY_PROPLUS_STATE_V2, { tripId: 9, target: { type: 'none' }, title: '朝', trigger: { kind: 'absolute', atLocal: '2026-12-10T09:00', tz: 'Asia/Tokyo' } }, c);
  assert.equal(added.ok, true);
  const state = added.state;
  const now = new Date('2026-12-01T00:00:00.000Z');
  const input = (o) => ({ state, tripId: 9, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now, endedTripIds: new Set(), ...o });
  assert.equal(R.buildNextRingsView(input({})).kind, 'next', '終了していない旅行は今まで通り');
  assert.deepEqual(R.buildNextRingsView(input({ endedTripIds: new Set([9]) })), { kind: 'ended' });
  assert.equal(R.buildNextRingsView(input({ endedTripIds: new Set([8]) })).kind, 'next', '別の旅行が終了していても、この旅行は変わらない');
  // 旅行の一覧が未読（null）：何も出さない（ended とも言わない）
  assert.deepEqual(R.buildNextRingsView(input({ endedTripIds: null })), { kind: 'hidden', ringsOff: false });
  // 鳴らない案内（権限が full でない）・保存の結果が分からない間は、旅行の状態に依らない（終了した旅行でも ended にならない）
  assert.deepEqual(R.buildNextRingsView(input({ endedTripIds: new Set([9]), access: 'read_only' })), { kind: 'hidden', ringsOff: true });
  assert.deepEqual(R.buildNextRingsView(input({ endedTripIds: new Set([9]), saveUnknown: true })), { kind: 'hidden', ringsOff: false });
  // 終了した旅行にリマインダーが無くても ended（none ではない）
  assert.deepEqual(R.buildNextRingsView(input({ state: V2.EMPTY_PROPLUS_STATE_V2, endedTripIds: new Set([9]) })), { kind: 'ended' });
  assert.deepEqual(R.buildNextRingsView(input({ state: V2.EMPTY_PROPLUS_STATE_V2 })), { kind: 'none' });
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
const BAD_RAWS = ['0', '-1', '1.0', ' 1', '1e3', '１', '', ['5'], '99999999999999999', '9007199254740992', 'x', null];

/**
 * 一覧の画面（reminders・attachments・lists）が組む通りに、経路の引数から状態を決める（画面の中の式を独立に書き直したもの。静的な試験が画面と同じ形かを見る）。
 * `resolve` は画面の状態を返す関数（`tripId`・`openedGate`・`openedBanner` を受ける）
 */
function listScreen(resolve, raw, activeTrip, loaded) {
  const route = Core.parseRouteTripId(raw);
  const activeTripId = activeTrip?.id ?? null;
  const listTripId = Core.screenTripId(route, activeTripId);
  const opened = Core.openedTripView({ route, activeTrip, loaded });
  const state = resolve({ tripId: listTripId, openedGate: opened.gate, openedBanner: opened.banner });
  return { state, kind: state.kind, tripId: state.tripId ?? null, name: opened.name, banner: Core.openedTripBannerMessage(opened.banner), addParams: Core.routeTripParams(route), route };
}

const LIST_RESOLVERS = {
  reminders: (o) => R.resolveRemindersScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, ...o }),
  attachments: (o) => A.resolveAttachmentsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, target: { kind: 'trip' }, ...o }),
  lists: (o) => L.resolveListsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'packing', scope: 'trip', ...o }),
};

test('B3a-8 通し（リマインダー・添付・持ち物のリスト）：引数なし・終了した旅行・終了していない別の旅行・使用中と同じ旅行・読み込み中・消えた旅行・読めない・形が違う引数', () => {
  for (const [name, resolve] of Object.entries(LIST_RESOLVERS)) {
    const table = [
      // [名前, 引数, 使用中, 読み込み, 期待 { kind, tripId, name, banner, addParams }]
      ['引数なし・使用中あり（題は使用中の旅行の名前）', undefined, A5, IDLE, { kind: 'ready', tripId: 5, name: '使用中の旅', banner: null, addParams: undefined }],
      ['引数なし・使用中なし', undefined, null, IDLE, { kind: 'noTrip', tripId: null, name: null, banner: null, addParams: undefined }],
      ['終了した旅行を開く', '9', A5, ENDED9, { kind: 'ready', tripId: 9, name: 'ローマ', banner: ENDED_BANNER, addParams: { tripId: '9' } }],
      ['終了した旅行を開く・使用中の旅行が無い', '9', null, ENDED9, { kind: 'ready', tripId: 9, name: 'ローマ', banner: ENDED_BANNER, addParams: { tripId: '9' } }],
      ['終了していない別の旅行を開く', '9', A5, OPEN9, { kind: 'ready', tripId: 9, name: 'パリ', banner: OTHER_BANNER, addParams: { tripId: '9' } }],
      ['使用中と同じ旅行を開く（行は待たない・案内なし）', '5', A5, IDLE, { kind: 'ready', tripId: 5, name: '使用中の旅', banner: null, addParams: { tripId: '5' } }],
      ['別の旅行・読み込み中', '9', A5, LOAD, { kind: 'loading', tripId: null, name: null, banner: null, addParams: { tripId: '9' } }],
      ['別の旅行・読み込みの前（idle）', '9', A5, IDLE, { kind: 'loading', tripId: null, name: null, banner: null, addParams: { tripId: '9' } }],
      ['消えた旅行（行が無い）', '9', A5, GONE, { kind: 'tripNotFound', tripId: null, name: null, banner: NOT_FOUND_BANNER, addParams: { tripId: '9' } }],
      ['読めない', '9', A5, FAILED, { kind: 'tripNotFound', tripId: null, name: null, banner: NOT_FOUND_BANNER, addParams: { tripId: '9' } }],
    ];
    for (const [label, raw, active, loaded, want] of table) {
      const got = listScreen(resolve, raw, active, loaded);
      assert.deepEqual({ kind: got.kind, tripId: got.tripId, name: got.name, banner: got.banner, addParams: got.addParams }, want, `${name}: ${label}`);
    }
    // 形が違う引数は、使用中の旅行の一覧に落とさない（旅行が見つからない・追加の画面へ tripId も渡さない）
    for (const raw of BAD_RAWS) {
      for (const active of [A5, null]) {
        const got = listScreen(resolve, raw, active, IDLE);
        assert.equal(got.kind, 'tripNotFound', `${name}: ${JSON.stringify(raw)}/${active?.id}`);
        assert.equal(got.tripId, null);
        assert.deepEqual(got.banner, NOT_FOUND_BANNER);
        assert.equal(got.addParams, undefined);
      }
    }
  }
});

test('B3a-9 通し（日常の買い物）：経路の旅行・案内・読み込みに依らず開ける（旅行に属さない）。B2a のリストの編集の戻り先が daily でも tripId を持つので、一覧の側は無視する', () => {
  const daily = (o) => L.resolveListsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'shopping', scope: 'daily', ...o });
  const cases = [
    ['引数なし', undefined, A5, IDLE], ['終了した旅行', '9', A5, ENDED9], ['別の旅行', '9', A5, OPEN9], ['読み込み中', '9', A5, LOAD], ['消えた旅行', '9', A5, GONE],
    ['読めない', '9', A5, FAILED], ['形が違う', 'x', A5, IDLE], ['使用中なし', undefined, null, IDLE], ['使用中なし・終了した旅行', '9', null, ENDED9],
  ];
  for (const [label, raw, active, loaded] of cases) {
    const got = listScreen(daily, raw, active, loaded);
    assert.equal(got.kind, 'ready', label);
    assert.equal(got.tripId, null, `${label}: 日常は旅行に属さない`);
    assert.deepEqual(got.state.actions, ACTIONS(false, true), `${label}: 操作は今まで通り（記録として保存も出る）`);
    assert.equal(Core.openedTripBannerMessage(L.listsOpenedBanner(got.state.scope, Core.openedTripView({ route: got.route, activeTrip: active, loaded }).banner)), null, `${label}: 案内を出さない`);
  }
  // 戻り先の組み方（B2a の listEditFallback）と同じ形の引数：一覧の側が日常で tripId を無視する
  const params = Core.routeAddParams(Core.parseRouteTripId('9'), { kind: 'shopping', scope: 'daily' });
  assert.deepEqual(params, { kind: 'shopping', scope: 'daily', tripId: '9' });
  const back = listScreen(daily, params.tripId, null, GONE);
  assert.deepEqual([back.kind, back.tripId], ['ready', null], '消えた旅行の tripId を持って戻っても、日常の買い物は開く');
  // 持ち物は scope=daily を渡されても旅行ごと（旅行に依る）
  const pk = (o) => L.resolveListsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'packing', scope: 'daily', ...o });
  assert.equal(listScreen(pk, '9', A5, GONE).kind, 'tripNotFound');
  assert.equal(listScreen(pk, '9', A5, ENDED9).tripId, 9);
  // 旅行ごとの買い物は旅行に依る
  const trip = (o) => L.resolveListsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list: 'shopping', scope: 'trip', ...o });
  assert.equal(listScreen(trip, '9', A5, GONE).kind, 'tripNotFound');
  assert.deepEqual(listScreen(trip, '9', A5, ENDED9).state.actions, ACTIONS(false, false), '終了した旅行の買い物：記録として保存を出さない');
  assert.deepEqual(listScreen(trip, '9', A5, OPEN9).state.actions, ACTIONS(false, false), '使用中と違う旅行の買い物：記録として保存を出さない');
  assert.deepEqual(listScreen(trip, undefined, A5, IDLE).state.actions, ACTIONS(false, true), '経路なし：今まで通り');
  assert.deepEqual(listScreen(trip, '5', A5, IDLE).state.actions, ACTIONS(false, true), '使用中と同じ旅行：今まで通り');
});

test('B3a-10 経路の無い利用は今まで通り：openedGate・openedBanner を省いた呼び出しは ready・案内なしと同じ（3つの一覧と写す画面）', () => {
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) {
    const common = { access, loadStatus, deleteIncomplete, saveUnknown };
    assert.deepEqual(R.resolveRemindersScreen({ ...common, tripId }), R.resolveRemindersScreen({ ...common, tripId, openedGate: 'ready' }));
    assert.deepEqual(A.resolveAttachmentsScreen({ ...common, tripId, target: { kind: 'trip' } }), A.resolveAttachmentsScreen({ ...common, tripId, target: { kind: 'trip' }, openedGate: 'ready' }));
    for (const [list, scope] of LIST_SCOPES) {
      assert.deepEqual(L.resolveListsScreen({ ...common, list, scope, tripId }), L.resolveListsScreen({ ...common, list, scope, tripId, openedGate: 'ready', openedBanner: Core.OPENED_TRIP_NO_BANNER }), `${list}/${scope}`);
    }
    assert.deepEqual(L.resolveListCopy({ ...common, activeTripId: tripId }), L.resolveListCopy({ ...common, activeTripId: tripId, openedGate: 'ready', openedBanner: Core.OPENED_TRIP_NO_BANNER }));
  }
  // 経路なしの持ち物・買い物の操作は、今までの値そのまま（copy は持ち物だけ・handoff は買い物だけ）
  const ready = (list, scope) => L.resolveListsScreen({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, list, scope, tripId: 5 });
  assert.deepEqual(ready('packing', 'trip').actions, ACTIONS(true, false));
  assert.deepEqual(ready('shopping', 'trip').actions, ACTIONS(false, true));
  assert.deepEqual(ready('shopping', 'daily').actions, ACTIONS(false, true));
});

// ─── 写す画面（D6） ───────────────────────────────────────────────────────────────────────

test('B3a-11 写す画面の状態：openedGate × 案内の種類 × アクセス × 読み込み × 旅行の有無の全組が、独立に書いた表と同じ（終了した旅行は ended：フォームを出さない）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const activeTripId of [null, 7]) for (const openedGate of GATES) for (const openedBanner of BANNERS) {
    n++;
    const got = L.resolveListCopy({ access, loadStatus, deleteIncomplete, saveUnknown, activeTripId, openedGate, openedBanner });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${activeTripId}/${openedGate}/${openedBanner.kind}`;
    let want = gateWant(access, loadStatus, deleteIncomplete);
    if (want === null) {
      if (!canWrite(access, loadStatus, false)) want = { kind: 'denied' }; // 見るだけは、旅行の有無・案内に依らず denied
      else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' }; // 保存の結果が分からない間は、旅行の読み込みより先に理由
      else if (openedGate === 'loading') want = { kind: 'loading' };
      else if (openedGate === 'missing') want = { kind: 'tripNotFound' };
      else if (openedBanner.kind === 'ended') want = { kind: 'ended' }; // D6：終了した旅行へは写さない（旅行の有無に依らない）
      else if (activeTripId === null) want = { kind: 'noTrip' };
      else want = { kind: 'form', tripId: activeTripId, editable: true, notice: null };
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4 * 4);
});

/** 写す画面（lists-copy）が組む通りに、経路の引数から状態を決める（画面の中の式を独立に書き直したもの） */
function copyScreen(raw, activeTrip, loaded, over = {}) {
  const route = Core.parseRouteTripId(raw);
  const activeTripId = activeTrip?.id ?? null;
  const opened = Core.openedTripView({ route, activeTrip, loaded });
  const pin = Core.settleOpenedPin(Core.initialOpenedPin(activeTripId, route), activeTripId, route);
  const state = L.resolveListCopy({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, activeTripId: pin.tripId, openedGate: opened.gate, openedBanner: opened.banner, ...over });
  return { state, banner: Core.openedTripBannerMessage(opened.banner), back: Core.routeTripParams(route), key: pin.key };
}

test('B3a-12 写す画面の通し：終了した旅行は ended（直接開いてもフォームを出さない）・終了していない別の旅行は、その旅行へ写す・形が違う引数は使用中の旅行へ写さない', () => {
  const table = [
    ['引数なし・使用中あり', undefined, A5, IDLE, { kind: 'form', tripId: 5 }, null, undefined],
    ['引数なし・使用中なし', undefined, null, IDLE, { kind: 'noTrip' }, null, undefined],
    ['終了した旅行を開く', '9', A5, ENDED9, { kind: 'ended' }, ENDED_BANNER, { tripId: '9' }],
    ['終了した旅行を開く・使用中の旅行が無い', '9', null, ENDED9, { kind: 'ended' }, ENDED_BANNER, { tripId: '9' }],
    ['終了していない別の旅行を開く（写す先はその旅行）', '9', A5, OPEN9, { kind: 'form', tripId: 9 }, OTHER_BANNER, { tripId: '9' }],
    ['使用中と同じ旅行', '5', A5, IDLE, { kind: 'form', tripId: 5 }, null, { tripId: '5' }],
    ['別の旅行・読み込み中', '9', A5, LOAD, { kind: 'loading' }, null, { tripId: '9' }],
    ['別の旅行・読み込みの前（idle）', '9', A5, IDLE, { kind: 'loading' }, null, { tripId: '9' }],
    ['消えた旅行', '9', A5, GONE, { kind: 'tripNotFound' }, NOT_FOUND_BANNER, { tripId: '9' }],
    ['読めない', '9', A5, FAILED, { kind: 'tripNotFound' }, NOT_FOUND_BANNER, { tripId: '9' }],
  ];
  for (const [label, raw, active, loaded, want, banner, back] of table) {
    const got = copyScreen(raw, active, loaded);
    assert.deepEqual({ kind: got.state.kind, tripId: got.state.tripId }, { kind: want.kind, tripId: want.tripId }, label);
    assert.deepEqual(got.banner, banner, `${label}: 案内`);
    assert.deepEqual(got.back, back, `${label}: 戻り先の引数`);
  }
  for (const raw of BAD_RAWS) for (const active of [A5, null]) {
    const got = copyScreen(raw, active, IDLE);
    assert.equal(got.state.kind, 'tripNotFound', `${JSON.stringify(raw)}/${active?.id}`);
    assert.equal(got.back, undefined);
  }
  // 終了した旅行の ended は、フォームの状態（tripId・editable を持つ）ではない：写す操作を組む入口が無い
  const ended = copyScreen('9', A5, ENDED9).state;
  assert.deepEqual(ended, { kind: 'ended' });
  // 見るだけ・保存の結果が分からない間は、終了した旅行でも今まで通りの理由（ended で隠さない）
  assert.equal(copyScreen('9', A5, ENDED9, { access: 'read_only' }).state.kind, 'denied');
  assert.deepEqual(copyScreen('9', A5, ENDED9, { saveUnknown: true }).state, { kind: 'writeBlocked', notice: 'saveUnknown' });
  assert.equal(copyScreen('9', A5, ENDED9, { access: 'upsell' }).state.kind, 'upsell');
  // 経路の引数が変わると鍵が変わる（フォームを作り直す・写す先と案内が食い違わない）
  assert.notEqual(copyScreen('9', A5, OPEN9).key, copyScreen('5', A5, IDLE).key);
  assert.notEqual(copyScreen('9', A5, OPEN9).key, copyScreen(undefined, A5, IDLE).key);
});

// ─── 辞書 ─────────────────────────────────────────────────────────────────────────────────

test('B3a-13 辞書：終了した旅行へ写せない案内（proplus.lists.copy.endedTrip）は 13 言語にあり、差し込みの欄を持たない。日本語は「終了」「写せません」を言う', () => {
  const langs = Object.keys(DICTIONARIES);
  assert.equal(langs.length, 13);
  for (const lang of langs) {
    const text = DICTIONARIES[lang]['proplus.lists.copy.endedTrip'];
    assert.equal(typeof text, 'string', lang);
    assert.ok(text.trim().length > 0, lang);
    assert.equal(/\{\w+\}/.test(text), false, `${lang}: 差し込みの欄を持たない`);
  }
  const ja = DICTIONARIES.ja['proplus.lists.copy.endedTrip'];
  assert.match(ja, /終了/);
  assert.match(ja, /写せません/);
  // 英語以外は英語の文字のままではない（訳し忘れの置き物を避ける）
  for (const lang of langs.filter((l) => l !== 'en' && l !== 'ja')) assert.notEqual(DICTIONARIES[lang]['proplus.lists.copy.endedTrip'], DICTIONARIES.en['proplus.lists.copy.endedTrip'], lang);
  // 見つからない案内・開いている案内は B1 の文をそのまま使う（新しいキーを足していない）。リマインダーの終了の案内は B2a の文
  assert.ok(DICTIONARIES.ja['proplus.openedTrip.notFound'] && DICTIONARIES.ja['proplus.openedTrip.ended'] && DICTIONARIES.ja['proplus.openedTrip.other'] && DICTIONARIES.ja['proplus.reminders.edit.tripEnded']);
});

// ─── 画面の結線（静的） ─────────────────────────────────────────────────────────────────

/** 一覧の3画面に共通の結線：経路の引数を1回だけ厳密に読み、旅行の行を読むだけで開き、状態の決めは一覧の旅行（経路の旅行が先）と gate を受ける */
function assertListWiring(name, code, paramsRe, resolveCall) {
  assert.match(code, paramsRe, `${name}: 経路の引数 tripId を取る`);
  assert.equal((code.match(/parseRouteTripId\(/g) ?? []).length, 1, `${name}: 経路の引数を読むのは1回`);
  assert.match(code, /const route = parseRouteTripId\(tripParam\);/, name);
  assert.match(code, /const listTripId = screenTripId\(route, activeTripId\);/, name);
  assert.match(code, /const loadedTrip = useOpenedTrip\(route\);/, name);
  assert.match(code, /const opened = openedTripView\(\{ route, activeTrip, loaded: loadedTrip \}\);/, name);
  assert.match(code, resolveCall, `${name}: 状態の決めは一覧の旅行と gate を受ける`);
  assert.match(code, /screen\.kind === 'tripNotFound'[\s\S]*?t\('proplus\.openedTrip\.notFound'\)/, `${name}: 見つからない旅行は別の案内`);
  assert.match(code, /opened\.name/, `${name}: 題の旅行の名前は開いた旅行から`);
  assert.equal(/activeTrip\.name|activeTrip\?\.name/.test(code), false, `${name}: 題に使用中の旅行の名前を使わない`);
  assert.equal(/setActiveTrip|useTrips\b|setSelectedCurrency|useSettingsStore|restoreTrip|archiveTrip|switchTrip/.test(code), false, `${name}: 使用中の旅行・設定・終了を変えない`);
}

test('B3a-14 リマインダーの一覧の画面：経路の旅行で一覧・追加（tripId を渡す）・案内・見つからない旅行・終了の案内', () => {
  const code = CODE.reminders;
  assertListWiring('reminders', code, /const \{ tripId: tripParam \} = useLocalSearchParams<\{ tripId\?: string \| string\[\] \}>\(\);/,
    /resolveRemindersScreen\(\{ access, loadStatus, deleteIncomplete, saveUnknown, tripId: listTripId, openedGate: opened\.gate \}\)/);
  assert.match(code, /const addParams = routeTripParams\(route\);/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/reminders-edit', params: addParams \}\)/, '追加は経路の旅行を渡す');
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/reminders-edit', params: \{ id \} \}\)/, '行を開くのは id だけ（その項目自身の旅行）');
  assert.equal((code.match(/router\.(?:push|navigate|replace)\(/g) ?? []).length, 2);
  assert.match(code, /const banner = openedTripBannerMessage\(opened\.banner\);/);
  assert.match(code, /\{banner !== null && <Notice>\{t\(banner\.key, banner\.params\)\}<\/Notice>\}/);
  assert.match(code, /rings\.kind === 'ended' && <Notice>\{t\('proplus\.reminders\.edit\.tripEnded'\)\}<\/Notice>/, '終了した旅行は「鳴りません」と案内する');
  assert.match(code, /t\('proplus\.reminders\.subtitle', \{ name: opened\.name \}\)/);
  assert.match(code, /const endedTripIds = endedTripIdsOf\(useAllTripNames\(screen\.kind === 'ready'\)\);/);
});

test('B3a-15 添付の一覧の画面：経路の旅行で一覧・追加（画像・URL とも tripId を渡す）・案内・見つからない旅行。詳細は id だけ', () => {
  const code = CODE.attachments;
  assertListWiring('attachments', code, /const \{ tripId: tripParam, owner: ownerParam \} = useLocalSearchParams<\{ tripId\?: string \| string\[\]; owner\?: string \| string\[\] \}>\(\);/,
    /resolveAttachmentsScreen\(\{ access, loadStatus, deleteIncomplete, saveUnknown, tripId: listTripId, openedGate: opened\.gate, target \}\)/);
  assert.match(code, /const imageAddParams = ownerAddParams\(route, ownerRoute, \{ mode: 'image' \}\);/);
  assert.match(code, /const urlAddParams = ownerAddParams\(route, ownerRoute, \{ mode: 'url' \}\);/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/attachments-add', params: imageAddParams \}\)/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/attachments-add', params: urlAddParams \}\)/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/attachments-detail', params: \{ id \} \}\)/, '詳細は添付自身の旅行（id だけ）');
  // 期待の変更の理由（PP-07・決定18）：PDF・ファイルの追加の入口が 1 つ増えた（経路の旅行・持ち主は画像・URL と同じ渡し方）
  assert.match(code, /const fileAddParams = ownerAddParams\(route, ownerRoute, \{ mode: 'file' \}\);/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/attachments-add', params: fileAddParams \}\)/);
  assert.equal((code.match(/router\.(?:push|navigate|replace)\(/g) ?? []).length, 4);
  assert.match(code, /const banner = openedTripBannerMessage\(opened\.banner\);/);
  assert.match(code, /t\('proplus\.attachments\.subtitle', \{ name: opened\.name \}\)/);
});

test('B3a-16 リストの一覧の画面：kind・scope・tripId を取る・日常の買い物は旅行にも案内にも依らない・追加と写すへ tripId を渡す・記録として保存は保存の画面を開くだけ', () => {
  const code = CODE.lists;
  assertListWiring('lists', code, /const \{ kind: kindParam, scope: scopeParam, tripId: tripParam \} = useLocalSearchParams<\{ kind\?: string; scope\?: string; tripId\?: string \| string\[\] \}>\(\);/,
    /resolveListsScreen\(\{ access, loadStatus, deleteIncomplete, saveUnknown, list, scope, tripId: listTripId, openedGate: opened\.gate, openedBanner: opened\.banner \}\)/);
  // 日常の買い物には案内を出さない（核の listsOpenedBanner を通す）・題は開いた旅行の名前
  assert.match(code, /const banner = openedTripBannerMessage\(listsOpenedBanner\(screen\.scope, opened\.banner\)\);/);
  assert.match(code, /t\(listsSubtitleKey\(screen\.list, screen\.scope\), \{ name: opened\.name \?\? '' \}\)/);
  // 追加：種類・範囲に、経路で開いた時は tripId を足す
  assert.match(code, /const newItemParams = routeAddParams\(route, \{ kind: screen\.list, scope: screen\.scope \}\);/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/lists-edit', params: newItemParams \}\)/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/lists-edit', params: \{ id \} \}\)/);
  // 写す：listPin に合う `params: addParams`（写す画面は経路の旅行へ写す）
  assert.match(code, /const addParams = routeTripParams\(route\);/);
  assert.match(code, /router\.push\(\{ pathname: '\/proplus\/lists-copy', params: addParams \}\)/);
  // 記録として保存：保存の画面（カメラのタブ）を開く1か所。画面へ渡すのは核が作った値だけ。別の旅行へ書く道を出さないのは核（openedListActions）
  assert.equal((code.match(/\bopenTab\(/g) ?? []).length, 1);
  assert.match(code, /openTab\(internalHref\(h\)\)/);
  assert.equal((code.match(/router\.(?:push|navigate|replace)\(/g) ?? []).length, 3);
  assert.match(code, /\{view\.showCopy && <SecondaryButton/, '写す入口は view（核）の結果だけ');
});

test('B3a-17 リストを写す画面：経路の旅行へ写す・終了した旅行は理由の案内だけ・見つからない旅行は別の案内・戻り先に経路の旅行・フォームの鍵に経路の鍵', () => {
  const code = CODE.copy;
  assert.match(code, /const \{ tripId: tripParam \} = useLocalSearchParams<\{ tripId\?: string \| string\[\] \}>\(\);/);
  assert.equal((code.match(/parseRouteTripId\(/g) ?? []).length, 1);
  assert.match(code, /const route = parseRouteTripId\(tripParam\);/);
  assert.match(code, /const loadedTrip = useOpenedTrip\(route\);/);
  assert.match(code, /const opened = openedTripView\(\{ route, activeTrip, loaded: loadedTrip \}\);/);
  assert.match(code, /const \[pin, setPin\] = useState<OpenedPin>\(\(\) => initialOpenedPin\(activeTripId, route\)\);/);
  assert.match(code, /const settledPin = settleOpenedPin\(pin, activeTripId, route\);/);
  assert.match(code, /if \(settledPin !== pin\) setPin\(settledPin\);/);
  assert.match(code, /const openedTripId = settledPin\.tripId;/);
  assert.equal(/\bsetOpenedTripId\b|\bpinnedTripId\b|\bpinOpenedTripId\b|\bROUTE_TRIP_NONE\b|\bLISTS_AFTER_COPY\b/.test(code), false, '旧い形（経路を読まない固定・固定の戻り先）を持たない');
  assert.match(code, /resolveListCopy\(\{ access, loadStatus, deleteIncomplete, saveUnknown, activeTripId: openedTripId, openedGate: opened\.gate, openedBanner: opened\.banner \}\)/);
  assert.match(code, /case 'tripNotFound':[\s\S]*?t\('proplus\.openedTrip\.notFound'\)/);
  assert.match(code, /case 'ended': \{[\s\S]*?t\('proplus\.lists\.copy\.endedTrip'\)/, '終了した旅行：理由の案内');
  assert.match(code, /case 'ended': \{[\s\S]*?<AccessNotice access=\{access\} \/>/);
  // 終了した旅行の枝にフォーム（ListCopyForm）・写す操作（flow.run）を出さない
  const endedBranch = /case 'ended': \{([\s\S]*?)\n    \}/.exec(code)?.[1] ?? '';
  assert.ok(endedBranch.length > 0, 'ended の枝がある');
  assert.equal(/ListCopyForm|flow\.run|buildCopyPackingOp/.test(endedBranch), false);
  assert.match(code, /<ListCopyForm key=\{`copy:\$\{settledPin\.key\}`\} tripId=\{state\.tripId\} editable=\{state\.editable\} notice=\{state\.notice\} banner=\{opened\.banner\} tint=\{openedTripTint\(\{ route, activeTrip, loaded: loadedTrip \}\)\} route=\{route\} \/>/);
  assert.match(code, /useApplyFlow\(\{ fallback: \{ pathname: '\/proplus\/lists', params: routeTripParams\(route\) \} \}\)/, '戻り先は開いている旅行の一覧');
  assert.match(code, /flow\.run\(buildCopyPackingOp\(\{ fromTripId: source\.tripId, toTripId: tripId \}\), \{ leaveOnSuccess: true, requireTripId: tripId \}\)/, '写す先は開いた旅行（保存の時にまだあるかも確かめる）');
  assert.match(code, /openedTripBannerMessage\(banner\)/);
  assert.equal(/\brouter\.\w+/.test(code), false, '写す画面は自分では移動しない（戻りは flow が行う）');
  assert.equal(/setActiveTrip|useTrips\b|setSelectedCurrency|useSettingsStore|restoreTrip|archiveTrip|switchTrip/.test(code), false);
});

// ─── 静的な規則（listPin の追加）：良い例・悪い例 ─────────────────────────────────────────────

const GOOD_LISTS = [
  "const { kind: kindParam, scope: scopeParam, tripId: tripParam } = useLocalSearchParams<{ kind?: string; scope?: string; tripId?: string | string[] }>();",
  'const activeTrip = useTripStore((s) => s.activeTrip);',
  'const activeTripId = activeTrip?.id ?? null;',
  'const route = parseRouteTripId(tripParam);',
  'const listTripId = screenTripId(route, activeTripId);',
  'const loadedTrip = useOpenedTrip(route);',
  'const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });',
  'const addParams = routeTripParams(route);',
  'const screen = resolveListsScreen({ access, list, scope, tripId: listTripId, openedGate: opened.gate, openedBanner: opened.banner });',
  "if (screen.kind === 'tripNotFound') return <Notice>{t('proplus.openedTrip.notFound')}</Notice>;",
  'const newItemParams = routeAddParams(route, { kind: screen.list, scope: screen.scope });',
  'const banner = openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner));',
  '<Notice>{t(banner.key, banner.params)}</Notice>',
  "const a = () => router.push({ pathname: '/proplus/lists-edit', params: newItemParams });",
  "const b = (id: string) => router.push({ pathname: '/proplus/lists-edit', params: { id } });",
  "const c = () => router.push({ pathname: '/proplus/lists-copy', params: addParams });",
  // 期待の変更の理由（H-X25 5-B B3b の検品の直し）：例外が通る形を `const openSave = (h: RecordSaveHandoff) => …` の中の1回だけに絞った（`h` を別の物にした呼び出しを止める）。
  // 以前は名前の決まっていない `const d = (h: …) => …` でも通った
  'const openSave = (h: RecordSaveHandoff) => openTab(internalHref(h));',
].join('\n');
const LISTS_OPT = { listsActions: true };

test('B3a-S1 listPin の追加の規則（リストの一覧）：良い例は通り、1か所ずつ違反を入れると止まる。例外（保存の画面を開く openTab）はリストの一覧だけ', () => {
  const ok = (code, opts) => assert.deepEqual(listPinViolations(code, opts), [], code);
  const bad = (code, why, opts = LISTS_OPT) => assert.ok(listPinViolations(code, opts).length > 0, why);
  ok(GOOD_LISTS, LISTS_OPT);
  // 例外はリストの一覧だけ：他の画面（既定の規則）では、案内の形も保存の画面を開く openTab も止まる
  bad(GOOD_LISTS, 'リストの一覧の形は、他の画面の規則では通らない', {});
  assert.deepEqual(listPinOptionsOf('src/app/proplus/lists.tsx'), { listsActions: true });
  for (const p of ['src/app/proplus/notes.tsx', 'src/app/proplus/reminders.tsx', 'src/app/proplus/lists-copy.tsx', 'src/app/proplus/lists-edit.tsx']) {
    assert.deepEqual(listPinOptionsOf(p), { listsActions: false }, p);
  }
  // PP-07：添付の一覧だけ、持ち主を引き継ぐ引数の関数を求める
  assert.deepEqual(listPinOptionsOf('src/app/proplus/attachments.tsx'), { listsActions: false, ownerParams: true });
  // 保存の画面を開く openTab は `internalHref(h)` の形だけ（push・replace・別の引数・文字列は止める）
  bad(GOOD_LISTS.replace('openTab(internalHref(h))', 'router.push(internalHref(h))'), 'push では許さない');
  bad(GOOD_LISTS.replace('openTab(internalHref(h))', 'router.replace(internalHref(h))'), 'replace では許さない');
  bad(GOOD_LISTS.replace('openTab(internalHref(h))', 'openTab(internalHref(other))'), 'h 以外の引数は許さない');
  bad(GOOD_LISTS.replace('openTab(internalHref(h))', "openTab('/proplus/lists-edit')"), '文字列の行き先は許さない');
  bad(GOOD_LISTS.replace('openTab(internalHref(h))', "openTab({ pathname: '/proplus/lists-edit' })"), '引数なしの追加は許さない');
  // 状態の決めへ案内の種類（openedBanner）を渡す：渡さない・別の値は止める（終了した旅行でも写す・別の旅行でも記録として保存が出る）
  bad(GOOD_LISTS.replace(', openedBanner: opened.banner', ''), 'openedBanner を渡さない');
  bad(GOOD_LISTS.replace('openedBanner: opened.banner', 'openedBanner: undefined'), 'openedBanner を空にする');
  bad(GOOD_LISTS.replace('openedBanner: opened.banner', "openedBanner: { kind: 'none' }"), 'openedBanner を直書き');
  // 案内：日常の買い物に出さない道（listsOpenedBanner）を通す
  bad(GOOD_LISTS.replace('openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner))', 'openedTripBannerMessage(opened.banner)'), '案内が日常の買い物にも出る');
  bad(GOOD_LISTS.replace('listsOpenedBanner(screen.scope, opened.banner)', 'listsOpenedBanner(scope, opened.banner)'), '範囲を状態でなく画面の入力から取る');
  // 追加の引数：`routeTripParams(route)`・`routeAddParams(route, { … })` で作った変数だけ
  bad(GOOD_LISTS.replace('params: newItemParams', 'params: { kind: screen.list, scope: screen.scope }'), '追加の画面の引数を直書き');
  bad(GOOD_LISTS.replace('params: newItemParams', "params: { kind: screen.list, scope: screen.scope, tripId: String(activeTripId) }"), '追加の画面の引数に使用中の旅行');
  bad(GOOD_LISTS.replace('params: addParams', 'params: unknownParams'), '宣言の無い変数');
  bad(GOOD_LISTS.replace('const newItemParams = routeAddParams(route, { kind: screen.list, scope: screen.scope });', "const newItemParams = { kind: screen.list, scope: screen.scope };"), 'routeAddParams で作らない変数');
  bad(GOOD_LISTS.replace('routeAddParams(route, { kind: screen.list, scope: screen.scope })', 'routeAddParams(ROUTE_TRIP_NONE, { kind: screen.list, scope: screen.scope })'), 'route でなく none から作る変数');
  bad(GOOD_LISTS.replace('const addParams = routeTripParams(route);', 'const addParams = routeTripParams(ROUTE_TRIP_NONE);'), 'route でなく none から作る変数（写す）');
  // 経路の引数の取り出し：tripId: tripParam を含む分割代入だけ
  ok(GOOD_LISTS.replace('{ kind: kindParam, scope: scopeParam, tripId: tripParam }', '{ tripId: tripParam, kind: kindParam }'), LISTS_OPT);
  bad(GOOD_LISTS.replace('{ kind: kindParam, scope: scopeParam, tripId: tripParam }', '{ kind: kindParam, scope: scopeParam }'), 'tripId を取らない');
  bad(GOOD_LISTS.replace('{ kind: kindParam, scope: scopeParam, tripId: tripParam }', '{ ...rest, tripId: tripParam }'), 'スプレッドで取る');
  // 一覧に出す旅行・案内の決めは今まで通り
  bad(GOOD_LISTS.replace('tripId: listTripId', 'tripId: activeTripId'), '状態へ使用中の旅行');
  bad(GOOD_LISTS.replace('tripId: listTripId, openedGate: opened.gate', 'tripId: listTripId'), 'gate を渡さない');
  bad(`${GOOD_LISTS}\nconst name = activeTrip.name;`, '題に使用中の旅行の名前');
});

test('B3a-S2 listPin の規則を、実際の3画面（リマインダー・添付・リスト）へ入れる：1か所ずつ壊すと止まる。実物は通る', () => {
  // 期待の変更の理由（B3b）：予定・地図の画面を対象へ足した（`navScreen` の規則。b3b-opened-trip-nav.test.mjs が見る）
  assert.deepEqual([...LIST_PIN_SCREENS].sort(), [PATHS.reminders, PATHS.attachments, PATHS.lists, 'src/app/proplus/notes.tsx', 'src/app/proplus/schedule.tsx', 'src/app/proplus/map.tsx'].sort());
  for (const p of [PATHS.reminders, PATHS.attachments, PATHS.lists]) {
    assert.ok(LIST_PIN_SCREENS.includes(p), `${p}: 対象`);
    assert.deepEqual(listPinViolations(CODE[Object.keys(PATHS).find((k) => PATHS[k] === p)], listPinOptionsOf(p)), [], p);
    assert.deepEqual(proplusScreenViolations(CODE[Object.keys(PATHS).find((k) => PATHS[k] === p)]), [], `${p}: 一般の規則も通る`);
    assert.ok(OPENED_TRIP_ALLOW_PATHS.includes(p), `${p}: 許可リスト`);
  }
  assert.ok(OPENED_TRIP_ALLOW_PATHS.includes(PATHS.copy), '写す画面も許可リスト');
  assert.deepEqual(allowListViolations(CODE.copy, PATHS.copy), []);
  assert.deepEqual(proplusScreenViolations(CODE.copy), []);
  // lists.tsx の例外（保存の画面を開く openTab）は、この画面だけ：同じ行は他の画面では止まる
  assert.ok(listPinViolations(CODE.lists, {}).length > 0, 'リストの一覧の形は、既定の規則では通らない（例外を他の画面へ広げない）');
  assert.ok(listPinViolations(CODE.reminders.replace("router.push({ pathname: '/proplus/reminders-edit', params: { id } })", 'openTab(internalHref(h))'), {}).length > 0, 'リマインダーの一覧に保存の画面の openTab を足せない');
  assert.ok(listPinViolations(CODE.reminders.replace("router.push({ pathname: '/proplus/reminders-edit', params: { id } })", 'openTab(internalHref(h))'), LISTS_OPT).length > 0, '例外を有効にしても、リマインダーの一覧は他の規則（案内の形）で止まる');
  const mutate = (key, from, to) => {
    assert.equal(CODE[key].split(from).length - 1, 1, `${key}: 入れ替え元が1回ある：${from}`);
    return CODE[key].replace(from, () => to);
  };
  const bad = (key, from, to, why) => assert.ok(listPinViolations(mutate(key, from, to), listPinOptionsOf(PATHS[key])).length > 0, `${key}: ${why}`);
  // リマインダー
  bad('reminders', "router.push({ pathname: '/proplus/reminders-edit', params: addParams })", "router.push({ pathname: '/proplus/reminders-edit' })", '追加の画面へ tripId を渡さない');
  bad('reminders', "router.push({ pathname: '/proplus/reminders-edit', params: addParams })", "router.push('/proplus/reminders-edit')", '追加の画面の行き先を文字列にする');
  bad('reminders', 'tripId: listTripId, openedGate: opened.gate', 'tripId: activeTripId, openedGate: opened.gate', '一覧の旅行を使用中の旅行にする');
  bad('reminders', 'tripId: listTripId, openedGate: opened.gate', 'tripId: listTripId', '旅行の読み込みの門を渡さない');
  bad('reminders', "t('proplus.reminders.subtitle', { name: opened.name })", "t('proplus.reminders.subtitle', { name: activeTrip.name })", '題を使用中の旅行の名前にする');
  bad('reminders', 'const addParams = routeTripParams(route);', 'const addParams = { tripId: String(activeTripId) };', '追加の引数を使用中の旅行にする');
  // 添付
  bad('attachments', "params: imageAddParams })", "params: { mode: 'image' } })", '画像の追加の引数を直書き（tripId が付かない）');
  bad('attachments', "params: urlAddParams })", "params: { mode: 'url' } })", 'URL の追加の引数を直書き（tripId が付かない）');
  bad('attachments', "const urlAddParams = ownerAddParams(route, ownerRoute, { mode: 'url' });", "const urlAddParams = { mode: 'url' };", 'URL の追加の引数を ownerAddParams で作らない');
  bad('attachments', "const imageAddParams = ownerAddParams(route, ownerRoute, { mode: 'image' });", "const imageAddParams = ownerAddParams(ROUTE_TRIP_NONE, ownerRoute, { mode: 'image' });", '画像の追加の引数を none から作る');
  // PP-07：持ち主が落ちる書き方は全部止める
  const URL_DECL = "const urlAddParams = ownerAddParams(route, ownerRoute, { mode: 'url' });";
  bad('attachments', URL_DECL, "const urlAddParams = routeAddParams(route, { mode: 'url' });", '持ち主を引き継がない関数（旅行の添付の追加になる）');
  bad('attachments', URL_DECL, "const urlAddParams = routeTripParams(route);", '持ち主を引き継がない関数');
  bad('attachments', URL_DECL, "const urlAddParams = ownerAddParams(route, ROUTE_OWNER_NONE, { mode: 'url' });", '持ち主を none にする');
  bad('attachments', URL_DECL, "const urlAddParams = ownerAddParams(route, ownerRoute, { mode: 'url', owner: 'note:x' });", '別の持ち主を直書き');
  bad('attachments', 'const ownerRoute = parseRouteOwner(ownerParam);', 'const ownerRoute = parseRouteOwner(undefined);', '持ち主の引数を読まない');
  bad('attachments', 'const target = resolveAttachmentTarget({ state: data, route, ownerRoute });', "const target = { kind: 'trip' };", '持ち主を旅行にすり替える');
  bad('attachments', 'openedGate: opened.gate, target });', "openedGate: opened.gate, target: { kind: 'trip' } });", '状態の決めへ旅行を直書き');
  for (const p of [PATHS.reminders, PATHS.lists]) assert.ok(listPinViolations(`${CODE[Object.keys(PATHS).find((k) => PATHS[k] === p)]}\nconst x = ownerAddParams(route, ownerRoute, {});`, listPinOptionsOf(p)).length > 0, `${p}: 他の画面では新しい関数を断る`);
  bad('attachments', "router.push({ pathname: '/proplus/attachments-detail', params: { id } })", "router.push({ pathname: '/proplus/attachments-detail', params: { id, tripId: String(activeTripId) } })", '詳細へ使用中の旅行を渡す');
  bad('attachments', "t('proplus.attachments.subtitle', { name: opened.name })", "t('proplus.attachments.subtitle', { name: activeTrip.name })", '題を使用中の旅行の名前にする');
  // リスト
  bad('lists', 'params: newItemParams })', 'params: { kind: screen.list, scope: screen.scope } })', '追加の引数を直書き（tripId が付かない）');
  bad('lists', "router.push({ pathname: '/proplus/lists-copy', params: addParams })", "router.push('/proplus/lists-copy')", '写す画面へ tripId を渡さない（文字列）');
  bad('lists', "router.push({ pathname: '/proplus/lists-copy', params: addParams })", "router.push({ pathname: '/proplus/lists-copy', params: { kind: 'packing', scope: 'trip' } })", '写す画面へ別の引数を渡す');
  bad('lists', ', openedBanner: opened.banner', '', '案内の種類を状態へ渡さない（終了した旅行でも写す入口が出る）');
  bad('lists', 'openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner))', 'openedTripBannerMessage(opened.banner)', '日常の買い物にも案内を出す');
  bad('lists', 'tripId: listTripId, openedGate', 'tripId: activeTripId, openedGate', '一覧の旅行を使用中の旅行にする');
  bad('lists', 'openTab(internalHref(h))', "openTab('/(tabs)')", '保存の画面を開く openTab を文字列にする');
  bad('lists', 'openTab(internalHref(h))', 'router.push(internalHref(h))', '保存の画面を開く道を push にする');
  bad('lists', "{ name: opened.name ?? '' }", '{ name: activeTrip?.name ?? \'\' }', '題を使用中の旅行の名前にする');
});
