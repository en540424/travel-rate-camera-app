/**
 * 単位3：場所の編集の画面（`place-edit.tsx`）を、メモ・リマインダー・添付と同じ「操作の流れ」の型へ移した（`places-screen-core.ts`・`places-ops-core.ts`・`edit-screen-common-core.ts`）。
 * 確かめること（期待の表・昔の式はこのテストの中に独立に書く。実装の表を import して比べない）：
 *  - 消えた id は `notFound`（空の追加フォームにしない）・他の旅行の場所は、その旅行のまま開いて案内を出す・権利3段・保存の結果が分からない間
 *  - 保存した行・追加と同時の記録の紐付け・紐付けの付け外しが、昔の画面の式と同じ結果
 *  - 権利が足りない時は書き込みが1回も無い・二重の押下は1回だけ保存・戻り先
 *  - 場所を消すと、付いた添付は論理削除・ファイルは保存の後で消える（個数・容量に数えない）
 *  - 座標の文字は小数6桁・`toFixed` の行（GX-18 の許可表）を動かさない
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, deepFreeze, seeded } from './proplus-v2-fixtures.mjs';

const S = await import('./places-screen-core.ts');
const O = await import('./places-ops-core.ts');
const Common = await import('./edit-screen-common-core.ts');
const E = await import('./proplus-engine-core.ts');
const F = await import('./screen-flow-core.ts');
const C = await import('./proplus-storage-core.ts');
const A = await import('./proplus-attachments-core.ts');
const Nav = await import('./proplus-nav-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'newer_version' }, { status: 'blocked', reason: 'read_error' },
];
const ctx = () => ({ ...clock(), t: tJa });

/** 旅行1の場所 pl1・旅行7の場所 pl7・旅行を持たない場所 plN・消した場所 dead */
function withPlaces() {
  const { s } = seeded();
  const pl = (id, tripId, deletedAt, extra = {}) => ({ ...s.places[0], id, tripId, deletedAt, name: `P-${id}`, ...extra });
  return { ...s, places: [s.places[0], pl('pl7', 7, null, { lat: 35.1, lng: 139.2, coordSource: 'device_gps' }), pl('plN', null, null), pl('dead', 1, '2026-11-02T00:00:00.000Z')] };
}

// ─── 入口の引数 ─────────────────────────────────────────────────────────────────────

test('入口の引数：新しい場所だけ座標・記録・旅行の引数を読む（昔の式と同じ）。id がある時は全部無視', () => {
  /**
   * 昔の画面の式（そのまま写した式）。H-X25 5-B（B2b）：旅行の引数は、以前は `linkTripId`（ここで `/^\d+$/` で数にした値）だった。いまは**読む前の値**（`tripParam`）を返し、
   * 厳密な読み（`parseRouteTripId`）は画面が行う。「新しい場所だけ・id がある時は無視」は同じ。数への読み方の変更（D11）は `b2b-opened-trip-edit.test.mjs` が表で固定する
   */
  const old = (params) => {
    const id = params.id;
    return {
      id: id ?? null,
      picked: id ? null : Nav.parsePickedCoord(params.lat, params.lng),
      linkHistoryId: !id && params.linkHistoryId != null && /^\d+$/.test(params.linkHistoryId) ? Number(params.linkHistoryId) : null,
      tripParam: !id && params.tripId != null ? params.tripId : undefined,
    };
  };
  const ids = [undefined, 'pl1', ''];
  const coords = [[undefined, undefined], ['35.5', '139.7'], ['x', '1'], ['91', '10'], ['35.5', undefined]];
  const nums = [undefined, '12', '0', '-1', '1.5', 'abc', ''];
  let n = 0;
  for (const id of ids) for (const [lat, lng] of coords) for (const linkHistoryId of nums) for (const tripId of nums) {
    n++;
    const p = { id, lat, lng, linkHistoryId, tripId };
    assert.deepEqual(S.parsePlaceEntryParams(p), old(p), JSON.stringify(p));
  }
  assert.equal(n, 3 * 5 * 7 * 7);
});

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

test('編集の状態：権利4 × 読み込み6 × 削除の途中 × 保存の結果 × 場所の id（なし・生きている・他の旅行・旅行なし・消えた・存在しない）× 旅行 × 記録の旅行 × 削除中 の全組が、独立に書いた表と同じ', () => {
  const s = withPlaces();
  const owner = { pl1: 1, pl7: 7, plN: null };
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true])
    for (const placeId of [null, 'pl1', 'pl7', 'plN', 'dead', 'gone']) for (const tripId of [null, 1, 4]) for (const openedGate of [undefined, 'ready']) for (const deleting of [false, true]) {
      // H-X25 5-B（B2b）：以前の「記録の旅行（linkTripId）が先」は、画面が経路の旅行を `tripId`（固定した旅行）として渡す形に1つにまとめた（旅行 4 が以前の linkTripId = 4）。
      // `openedGate` が無い・`ready` の間は今まで通り（`loading`・`missing` は b2b-opened-trip-edit.test.mjs が表で固定する）
      n++;
      const got = S.resolvePlaceEdit({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate, placeId, places: s.places, deleting });
      const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${placeId}/${tripId}/${openedGate}/${deleting}`;
      let want;
      const canWrite = access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty');
      if (access === 'hidden') want = { kind: 'hidden' };
      else if (loadStatus.status === 'loading') want = { kind: 'loading' };
      else if (loadStatus.status === 'blocked') want = { kind: 'blocked', reason: loadStatus.reason };
      else if (deleteIncomplete) want = { kind: 'blocked', reason: 'read_error' };
      else if (access === 'upsell') want = { kind: 'upsell' };
      else if (placeId === null) {
        if (!canWrite) want = { kind: 'denied' };
        else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' };
        else want = { kind: 'form', mode: 'create', tripId, editable: true, notice: null }; // 旅行が無くても追加できる（昔と同じ）
      } else if (owner[placeId] !== undefined || (placeId === 'dead' && deleting)) {
        want = { kind: 'form', mode: 'edit', tripId: placeId === 'dead' ? 1 : owner[placeId], editable: canWrite && !saveUnknown, notice: canWrite && saveUnknown ? 'saveUnknown' : null };
      } else want = { kind: 'notFound' };
      assert.deepEqual(got, want, label);
    }
  assert.equal(n, 4 * 6 * 2 * 2 * 6 * 3 * 2 * 2);
});

test('消えた id は notFound（空の追加フォームにならない）。旅行が無い時の追加は noTrip で止めない（旅行を持たない場所を登録できる：昔と同じ）', () => {
  const s = withPlaces();
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const placeId of ['gone', 'dead', '']) {
    const r = S.resolvePlaceEdit({ access, loadStatus, deleteIncomplete: false, saveUnknown: false, tripId: 1, placeId, places: s.places, deleting: false });
    assert.notEqual(r.kind === 'form' ? r.mode : null, 'create', `${access}/${loadStatus.status}/${placeId}`);
    if (access !== 'hidden' && access !== 'upsell' && loadStatus.status !== 'loading' && loadStatus.status !== 'blocked') assert.equal(r.kind, 'notFound', `${access}/${loadStatus.status}/${placeId}`);
  }
  const create = S.resolvePlaceEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: null, placeId: null, places: s.places, deleting: false });
  assert.deepEqual(create, { kind: 'form', mode: 'create', tripId: null, editable: true, notice: null });
});

test('他の旅行の場所は、その場所自身の旅行で開く（使用中の旅行と違えば案内）。旅行を持たない場所は案内しない', () => {
  const s = withPlaces();
  const open = (placeId, tripId) => S.resolvePlaceEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId, placeId, places: s.places, deleting: false });
  assert.equal(open('pl7', 1).tripId, 7);
  assert.equal(open('pl7', null).tripId, 7);
  assert.equal(open('plN', 1).tripId, null, '旅行の無い場所を使用中の旅行へ付け替えない');
  const trips = [{ id: 7, name: 'Rome' }];
  assert.deepEqual(Common.editOtherTripNotice({ formTripId: 7, activeTripId: 1, trips }), { name: 'Rome' });
  assert.equal(Common.editOtherTripNotice({ formTripId: null, activeTripId: 1, trips }), null);
});

// ─── 昔の画面の式との同値 ────────────────────────────────────────────────────────────

/** 昔の画面の、フォームの初期値の式（そのまま写した式） */
function oldInitial(current, picked) {
  return {
    name: current?.name ?? '',
    memo: current?.memo ?? '',
    lat: current?.lat != null ? String(current.lat) : picked ? Nav.coordText(picked.lat) : '',
    lng: current?.lng != null ? String(current.lng) : picked ? Nav.coordText(picked.lng) : '',
    coordSource: current?.coordSource ?? (picked ? 'manual' : null),
  };
}

test('フォームの初期値：昔の式と、追加・編集（座標あり・なし）× 地図で選んだ地点の全組で同じ', () => {
  const s = withPlaces();
  let n = 0;
  for (const current of [null, s.places[0], s.places[1], { ...s.places[1], memo: 'メモ', coordSource: 'manual', lat: 0, lng: 0 }]) for (const picked of [null, { lat: 35.123456789, lng: 139.5 }, { lat: -0.0000004, lng: 180 }]) {
    n++;
    assert.deepEqual(S.openPlaceDraft(current, picked), oldInitial(current, picked), `${current?.id}/${JSON.stringify(picked)}`);
  }
  assert.equal(n, 12);
  // 追加で、座標を選ばなければ種類は null（保存の時に manual になる）
  assert.equal(S.openPlaceDraft(null, null).coordSource, null);
  assert.equal(S.openPlaceDraft(null, { lat: 1, lng: 2 }).coordSource, 'manual');
  // 既存の場所の座標は、選んだ地点で上書きしない
  assert.equal(S.openPlaceDraft(s.places[1], { lat: 1, lng: 2 }).lat, '35.1');
});

test('生きている場所の引き当て・地図のピン・記録の紐付けの引き当て：昔の式と同じ', () => {
  const s = withPlaces();
  assert.equal(S.livePlaceById(s.places, 'pl1')?.id, 'pl1');
  assert.equal(S.livePlaceById(s.places, 'dead'), null);
  assert.equal(S.livePlaceById(s.places, null), null);
  const oldPins = (places, currentId, tripId) => places
    .filter((p) => p.deletedAt === null && p.id !== currentId && p.tripId === tripId && p.lat != null && p.lng != null)
    .map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, title: p.name, kind: 'place' }));
  const withCoord = [...s.places, { ...s.places[1], id: 'pl7b', name: 'B', tripId: 7 }, { ...s.places[1], id: 'pl7dead', deletedAt: 'z', tripId: 7 }, { ...s.places[0], id: 'noLng', tripId: 7, lat: 1, lng: null }];
  for (const exclude of [null, 'pl7', 'pl1']) for (const tripId of [null, 1, 7]) {
    assert.deepEqual(S.placeOtherPins(withCoord, exclude, tripId), oldPins(withCoord, exclude, tripId), `${exclude}/${tripId}`);
  }
  assert.deepEqual(S.placeOtherPins(withCoord, 'pl7', 7).map((p) => p.id), ['pl7b']);
  const links = [{ historyId: 1, placeId: 'pl1' }, { historyId: 2, placeId: 'pl7' }, { historyId: 3, placeId: 'pl1' }];
  assert.deepEqual([...S.placeLinkedHistoryIds(links, 'pl1')].sort(), [1, 3]);
  assert.deepEqual([...S.placeLinkedHistoryIds(links, null)], [], '追加の画面は紐付けが空');
  const recs = [{ id: 1 }, { id: 5 }];
  assert.equal(S.linkRecordOf(recs, 5), recs[1]);
  assert.equal(S.linkRecordOf(recs, 9), null);
  assert.equal(S.linkRecordOf(recs, null), null);
  assert.equal(S.PLACE_RECORD_CHIPS_MAX, 60);
});

test('座標の入れ方：地図で選ぶと小数6桁・種類は manual。手入力は種類 manual・現在地は device_gps（toFixed(6)）。触れない時は下書きを変えない', () => {
  assert.deepEqual(S.pickedCoordPatch({ lat: 35.1234567, lng: -139.1 }), { lat: '35.123457', lng: '-139.100000', coordSource: 'manual' });
  assert.deepEqual(S.manualCoordPatch('lat', '12'), { lat: '12', coordSource: 'manual' });
  assert.deepEqual(S.manualCoordPatch('lng', '34'), { lng: '34', coordSource: 'manual' });
  const d = { name: 'A', memo: '', lat: '', lng: '', coordSource: null };
  assert.equal(S.applyPlaceDraftPatch(d, { name: 'B' }, false), d);
  assert.deepEqual(S.applyPlaceDraftPatch(d, { name: 'B' }, true), { ...d, name: 'B' });
  assert.deepEqual(S.chosenCoord({ lat: '35.5', lng: '139.7' }), { lat: 35.5, lng: 139.7 });
  assert.equal(S.chosenCoord({ lat: '', lng: '139.7' }), null);
  assert.deepEqual(S.placeDraftPin({ lat: 1, lng: 2 }, '  ', 'fallback'), { lat: 1, lng: 2, title: 'fallback' });
  assert.deepEqual(S.placeDraftPin({ lat: 1, lng: 2 }, ' Cafe ', 'fallback'), { lat: 1, lng: 2, title: 'Cafe' });
  assert.equal(S.placeDraftPin(null, 'x', 'f'), null);
  // 現在地の結果：取れたら座標・取れなければ案内のキー（許可されない時だけ題が違う）
  assert.deepEqual(S.locationOutcome({ status: 'ok', lat: 1.5, lng: 2.5 }), { kind: 'found', lat: 1.5, lng: 2.5 });
  assert.deepEqual(S.locationOutcome({ status: 'denied' }), { kind: 'failed', title: 'proplus.ui.location.denied.title', body: 'proplus.place.locationFailed.body' });
  for (const st of ['unavailable', 'error']) assert.deepEqual(S.locationOutcome({ status: st }), { kind: 'failed', title: 'proplus.ui.location.failed.title', body: 'proplus.place.locationFailed.body' }, st);
});

test('座標の説明の文：昔の入れ子の式と全組で同じ', () => {
  const old = (chosen, pickedOnMap, coordSource, editable) => (chosen
    ? pickedOnMap ? 'proplus.place.coord.fromMap' : coordSource === 'device_gps' ? 'proplus.place.coordFromDevice' : 'proplus.place.coord.set'
    : editable ? 'proplus.place.coord.none' : 'proplus.place.coord.noneReadOnly');
  for (const chosen of [false, true]) for (const pickedOnMap of [false, true]) for (const coordSource of [null, 'manual', 'device_gps']) for (const editable of [false, true]) {
    const was = old(chosen, pickedOnMap, coordSource, editable);
    // 違うのは、見るだけの人に長押しを促していた2つの文だけ（出さない）
    const now = !editable && (was === 'proplus.place.coord.set' || was === 'proplus.place.coord.fromMap') ? null : was;
    assert.equal(S.coordNoteKey({ chosen, pickedOnMap, coordSource, editable }), now, `${chosen}/${pickedOnMap}/${coordSource}/${editable}`);
  }
});

/** 昔の `save`（apply へ渡していた式をそのまま写す） */
function oldSaveOp(current, linkHistoryId, input) {
  return current
    ? (s, c) => E.proPlusOps.updatePlace(s, current.id, input, c)
    : (s, c) => {
      const added = E.proPlusOps.addPlace(s, input, c);
      if (!added.ok || linkHistoryId == null) return added;
      const link = E.proPlusOps.setRecordPlace(added.state, linkHistoryId, added.value.id, c);
      return link.ok ? { ok: true, state: link.state, value: added.value } : link;
    };
}
const baseDraft = { name: 'Bakery 2', memo: 'memo', lat: '35.5', lng: '139.7', coordSource: 'manual' };
const DRAFTS = {
  '座標つき': baseDraft,
  '座標なし': { ...baseDraft, lat: '', lng: '', coordSource: null },
  '種類が null で座標つき（保存の時に manual）': { ...baseDraft, coordSource: null },
  '現在地': { ...baseDraft, coordSource: 'device_gps' },
  '名前の前後の空白': { ...baseDraft, name: '  Cafe  ' },
  '名前が空': { ...baseDraft, name: '  ' },
  '緯度だけ': { ...baseDraft, lng: '' },
  '緯度の範囲外': { ...baseDraft, lat: '91' },
  '数でない座標': { ...baseDraft, lat: 'abc' },
  '名前が長すぎる': { ...baseDraft, name: 'x'.repeat(200) },
};

test('保存の操作：昔の画面の式と、追加・更新 × 記録の紐付け（なし・あり）× 旅行（なし・1・7）の全組で同じ結果（状態・値・失敗の文）', () => {
  const s = deepFreeze(structuredClone(withPlaces()));
  let n = 0;
  for (const [dn, draft] of Object.entries(DRAFTS)) for (const current of [null, s.places[0], s.places[2]]) for (const linkHistoryId of [null, 5]) for (const tripId of [null, 1, 7]) {
    n++;
    const input = { name: draft.name, memo: draft.memo, lat: draft.lat, lng: draft.lng, coordSource: draft.coordSource ?? 'manual', tripId };
    const want = oldSaveOp(current, linkHistoryId, input)(s, ctx());
    const got = O.buildSavePlaceOp({ placeId: current ? current.id : null, tripId, draft, linkHistoryId })(s, ctx());
    assert.deepEqual(got, want, `${dn} / ${current?.id ?? 'add'} / link ${linkHistoryId} / trip ${tripId}`);
    assert.deepEqual(S.placeFormInput(draft, tripId), input, `${dn}: 入力の組み立て`);
  }
  assert.equal(n, Object.keys(DRAFTS).length * 3 * 2 * 3);
  // 追加の行そのもの
  const added = O.buildSavePlaceOp({ placeId: null, tripId: 1, draft: baseDraft, linkHistoryId: 5 })(s, ctx());
  assert.equal(added.ok, true);
  const row = added.state.places.find((p) => p.id === added.value.id);
  assert.equal(row.tripId, 1);
  assert.equal(row.lat, 35.5);
  assert.equal(row.coordSource, 'manual');
  assert.deepEqual(added.state.links.filter((l) => l.historyId === 5), [{ historyId: 5, placeId: added.value.id }], '追加と同じ保存で紐付く');
  // 存在しない場所の更新は失敗
  assert.equal(O.buildSavePlaceOp({ placeId: 'gone', tripId: 1, draft: baseDraft, linkHistoryId: null })(s, ctx()).ok, false);
});

test('更新は場所自身の旅行を保つ（入力の旅行が違っても動かさない）・種類が null でも座標があれば manual で保存', () => {
  const s = withPlaces();
  const r = O.buildSavePlaceOp({ placeId: 'pl7', tripId: 1, draft: baseDraft, linkHistoryId: null })(s, ctx());
  assert.equal(r.ok, true);
  assert.equal(r.state.places.find((p) => p.id === 'pl7').tripId, 7);
  const r2 = O.buildSavePlaceOp({ placeId: null, tripId: null, draft: { ...baseDraft, coordSource: null }, linkHistoryId: null })(s, ctx());
  assert.equal(r2.state.places.find((p) => p.id === r2.value.id).coordSource, 'manual');
  assert.equal(r2.state.places.find((p) => p.id === r2.value.id).tripId, null, '旅行が無ければ旅行なしの場所');
});

test('記録の紐付けの付け外し：昔の式（紐付いていれば外す・無ければ付ける）と同じ。場所が消えていれば失敗', () => {
  const base = withPlaces();
  const s = deepFreeze(structuredClone({ ...base, links: [{ historyId: 1, placeId: 'pl1' }] }));
  for (const historyId of [1, 2]) for (const placeId of ['pl1', 'pl7', 'dead', 'gone']) for (const linkedIds of [new Set([1]), new Set(), new Set([2])]) {
    const old = (st, c) => E.proPlusOps.setRecordPlace(st, historyId, linkedIds.has(historyId) ? null : placeId, c);
    assert.deepEqual(O.buildToggleLinkOp({ placeId, historyId, linkedIds })(s, ctx()), old(s, ctx()), `${historyId}/${placeId}/${[...linkedIds]}`);
  }
  const on = O.buildToggleLinkOp({ placeId: 'pl1', historyId: 2, linkedIds: new Set() })(s, ctx());
  assert.equal(on.ok, true);
  assert.deepEqual(on.state.links.find((l) => l.historyId === 2), { historyId: 2, placeId: 'pl1' });
  const off = O.buildToggleLinkOp({ placeId: 'pl1', historyId: 1, linkedIds: new Set([1]) })(s, ctx());
  assert.equal(off.ok, true);
  assert.equal(off.state.links.some((l) => l.historyId === 1), false);
  assert.equal(O.buildToggleLinkOp({ placeId: 'dead', historyId: 2, linkedIds: new Set() })(s, ctx()).ok, false, '消えた場所へは紐付けない');
});

test('部品の出し分け：保存は書ける時だけ・保存中は押せない・削除と記録の欄は編集だけ・現在地は書ける時だけ', () => {
  for (const mode of ['create', 'edit']) for (const editable of [false, true]) for (const busy of [false, true]) {
    assert.deepEqual(S.placeFormControls({ mode, editable, busy }), {
      fieldsEditable: editable, showSave: editable, saveEnabled: editable && !busy, saveLabel: mode === 'edit' ? 'common.save' : 'proplus.ui.add',
      showDelete: mode === 'edit' && editable, deleteEnabled: !busy, showLocationTools: editable, showRecords: mode === 'edit', toggleLinkEnabled: mode === 'edit' && editable,
    }, `${mode}/${editable}/${busy}`);
  }
});

// ─── 本物の engine の上で ─────────────────────────────────────────────────────────────

const L = C.makeNativeLayout('file:///doc/');
const MAIN = L.v2.main;
const NOW = Date.parse('2026-12-03T00:00:00.000Z');

function mkEngine(env) {
  let n = 0;
  return E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
}

async function ready(access = 'full', preload = withPlaces()) {
  const env = createFakeEnv();
  env.ctl.nowMs = NOW;
  env.put(MAIN, JSON.stringify(preload));
  env.put('file:///picked/x.png', 'IMGDATA');
  const engine = mkEngine(env);
  await engine.load();
  engine.setAccess(access);
  env.resetCount();
  return { env, engine };
}
const savedPlaces = (env) => JSON.parse(env.files.get(MAIN).text).places;

function flowHarness(engine, over = {}) {
  const log = [];
  const tools = {
    gate: F.createBusyGate(), deferral: F.createLeaveDeferral(), readTrips: async () => [{ id: 1 }, { id: 7 }], isFocused: () => true, getStackIndex: () => 1,
    getFallback: () => '/proplus/map', back: () => log.push('back'), replace: (h) => log.push(`replace:${h}`), fallbackError: 'FB', unavailableError: 'GONE',
    setBusy: (b) => log.push(`busy:${b}`), setErrors: (e) => log.push(`errors:${JSON.stringify(e)}`), setDeleting: (d) => log.push(`deleting:${d}`), ...over,
  };
  const run = (op, opts = {}) => F.runApplyFlow(F.buildApplyFlowDeps(tools, () => engine.apply(op), opts));
  return { tools, log, run };
}
const saveOp = (draft = baseDraft, placeId = null, tripId = 1, linkHistoryId = null) => O.buildSavePlaceOp({ placeId, tripId, draft, linkHistoryId });

test('engine：権利が full でない（hidden・upsell・read_only）時は、保存・削除・紐付けで書き込みが1回も無く、戻らず、理由を出す', async () => {
  for (const access of ['hidden', 'upsell', 'read_only']) {
    const { env, engine } = await ready('full');
    engine.setAccess(access);
    const before = env.snapshot();
    env.resetCount();
    const h = flowHarness(engine);
    assert.equal(await h.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 }), 'failed', access);
    assert.equal(await h.run(saveOp(baseDraft, 'pl1'), { leaveOnSuccess: true }), 'failed', access);
    assert.equal(await h.run(O.buildRemovePlaceOp('pl1'), { leaveOnSuccess: true, intent: 'delete' }), 'failed', access);
    assert.equal(await h.run(O.buildToggleLinkOp({ placeId: 'pl1', historyId: 2, linkedIds: new Set() })), 'failed', access);
    assert.equal(env.ctl.mut, 0, `${access}: 書き込み・削除が1回も無い`);
    assert.deepEqual(env.snapshot(), before, `${access}: ファイルも変わらない`);
    assert.ok(h.log.includes('errors:["' + tJa('proplus.error.readOnly') + '"]'), `${access}: 理由を出す`);
    assert.ok(!h.log.includes('back'), `${access}: 戻らない`);
  }
  const bad = createFakeEnv();
  bad.put(MAIN, '{broken');
  const e1 = mkEngine(bad);
  await e1.load();
  e1.setAccess('full');
  bad.resetCount();
  assert.equal(await flowHarness(e1).run(saveOp(), { leaveOnSuccess: true }), 'failed');
  assert.equal(bad.ctl.mut, 0);
});

test('engine：保存→行が1つ増える。同じ操作を続けて3回押しても1回だけ保存される（二重の押下）。成功したら戻る', async () => {
  const { env, engine } = await ready('full');
  const before = savedPlaces(env).length;
  const h = flowHarness(engine);
  const results = await Promise.all([1, 2, 3].map(() => h.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 })));
  assert.deepEqual(results.slice().sort(), ['busy', 'busy', 'leave']);
  assert.equal(savedPlaces(env).length, before + 1, '1回だけ保存');
  assert.equal(h.log.filter((x) => x === 'back').length, 1);
  assert.ok(savedPlaces(env).some((p) => p.name === 'Bakery 2' && p.tripId === 1 && p.lat === 35.5));
});

test('engine：戻り先は位置で選ぶ。Stack の最初の画面（地図から直接）は地図へ置き換え・開いた時は戻る・前面でない間の成功は戻らず、前面に来た時に戻る', async () => {
  for (const [index, want] of [[0, 'replace:/proplus/map'], [1, 'back'], [undefined, 'back']]) {
    const { engine } = await ready('full');
    const h = flowHarness(engine, { getStackIndex: () => index });
    assert.equal(await h.run(saveOp(), { leaveOnSuccess: true }), 'leave');
    assert.ok(h.log.includes(want), `index ${index}: ${h.log.join(',')}`);
  }
  const { engine } = await ready('full');
  let focused = false;
  const h = flowHarness(engine, { isFocused: () => focused });
  assert.equal(await h.run(saveOp(), { leaveOnSuccess: true }), 'none');
  assert.ok(!h.log.includes('back'));
  focused = true;
  F.resumeDeferredLeave(h.tools);
  assert.ok(h.log.includes('back'));
});

test('engine：追加の旅行がもう無ければ保存せず理由を出して残る（requireTripId）。紐付けの付け外しは残る（戻らない）', async () => {
  const { env, engine } = await ready('full');
  const before = savedPlaces(env).length;
  const gone = flowHarness(engine, { readTrips: async () => [{ id: 2 }] });
  assert.equal(await gone.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 }), 'failed');
  assert.equal(savedPlaces(env).length, before);
  assert.ok(gone.log.includes('errors:["GONE"]'));
  const t = flowHarness(engine);
  assert.equal(await t.run(O.buildToggleLinkOp({ placeId: 'pl1', historyId: 2, linkedIds: new Set() })), 'done');
  assert.ok(!t.log.includes('back'));
  assert.deepEqual(engine.getState().data.links.filter((l) => l.historyId === 2), [{ historyId: 2, placeId: 'pl1' }]);
});

test('engine：開いた後に消えた場所の更新・削除・紐付けは失敗して理由を出す。戻らず、何も書き換わらない。画面の側は notFound', async () => {
  const { env, engine } = await ready('full');
  assert.equal((await engine.apply(O.buildRemovePlaceOp('pl1'))).ok, true);
  const before = savedPlaces(env);
  const h = flowHarness(engine);
  assert.equal(await h.run(saveOp(baseDraft, 'pl1'), { leaveOnSuccess: true }), 'failed');
  assert.equal(await h.run(O.buildRemovePlaceOp('pl1'), { leaveOnSuccess: true, intent: 'delete' }), 'failed');
  assert.equal(await h.run(O.buildToggleLinkOp({ placeId: 'pl1', historyId: 2, linkedIds: new Set() })), 'failed');
  assert.ok(!h.log.includes('back'));
  assert.deepEqual(savedPlaces(env), before);
  assert.equal(S.resolvePlaceEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, placeId: 'pl1', places: engine.getState().data.places, deleting: false }).kind, 'notFound');
});

test('engine：削除に失敗したら deleting が戻り、場所は残る', async () => {
  const { env, engine } = await ready('full');
  const h = flowHarness(engine);
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  assert.equal(await h.run(O.buildRemovePlaceOp('pl1'), { leaveOnSuccess: true, intent: 'delete' }), 'failed');
  assert.deepEqual(h.log.filter((x) => x.startsWith('deleting:')), ['deleting:true', 'deleting:false']);
  assert.ok(engine.getState().data.places.some((p) => p.id === 'pl1' && p.deletedAt === null));
});

test('場所を消す：記録の紐付け・予定の場所・持ち物の場所が外れ、付いた添付（予定の画像など）は論理削除・ファイルは保存の後で消える。他の場所のものは残る', async () => {
  const pre = withPlaces();
  pre.events = [{ ...pre.events[0], placeId: 'pl1' }];
  pre.links = [{ historyId: 1, placeId: 'pl1' }, { historyId: 2, placeId: 'pl7' }];
  const { env, engine } = await ready('full', pre);
  const files = () => [...env.files.keys()].filter((k) => k.startsWith(L.attachmentsDir));
  // 予定の添付は、場所を消しても残る（持ち主は予定。場所ではない）。場所を消した時に消えるのは、場所の持ち物・予定の外れだけ
  const img = await engine.addAttachmentFile({ kind: 'image', tripId: 1, owner: { type: 'event', id: 'ev1' }, title: 'i', sourceUri: 'file:///picked/x.png', ext: 'png', mime: 'image/png' });
  assert.equal(img.ok, true);
  assert.equal(files().length, 1);
  const r = await engine.apply(O.buildRemovePlaceOp('pl1'));
  assert.equal(r.ok, true);
  const d = engine.getState().data;
  assert.equal(d.places.find((p) => p.id === 'pl1').deletedAt !== null, true);
  assert.deepEqual(d.links, [{ historyId: 2, placeId: 'pl7' }], 'この場所への紐付けだけ外れる');
  assert.equal(d.events[0].placeId, null, '予定の場所が外れる');
  assert.equal(d.attachments.find((a) => a.id === img.value.id).deletedAt, null, '場所を消しても予定の添付は残る（持ち主が生きている）');
  assert.equal(files().length, 1);
  // 結果の removedAttachmentPaths を、画面の削除の操作が落とさない（core と同じ値を返す）
  const st = engine.getState().data;
  const direct = O.buildRemovePlaceOp('pl7')(st, ctx());
  assert.equal(direct.ok, true);
  assert.equal(Array.isArray(direct.removedAttachmentPaths), true);
  assert.deepEqual(direct.removedAttachmentPaths, E.proPlusOps.deletePlace(st, 'pl7', ctx()).removedAttachmentPaths);
  assert.equal(A.tripAttachmentBytes(d.attachments, 1) > 0, true);
});

test('入力を書き換えない（深く凍らせた状態に保存・削除・紐付けの操作を掛けても投げない）', () => {
  const s = deepFreeze(structuredClone(withPlaces()));
  assert.equal(saveOp()(s, ctx()).ok, true);
  assert.equal(saveOp(baseDraft, 'pl1')(s, ctx()).ok, true);
  assert.equal(saveOp(baseDraft, null, 1, 5)(s, ctx()).ok, true);
  assert.equal(O.buildRemovePlaceOp('pl1')(s, ctx()).ok, true);
  assert.equal(O.buildToggleLinkOp({ placeId: 'pl1', historyId: 3, linkedIds: new Set() })(s, ctx()).ok, true);
});

// ─── 辞書・静的 ──────────────────────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('辞書：場所の画面が使う新しいキー（見つかりません・他の旅行の案内2つ）が、全13言語にあり、{name} の置き換えが残る', () => {
  const keys = ['proplus.place.error.notFound', 'proplus.place.edit.otherTrip', 'proplus.place.edit.otherTripUnknown'];
  assert.equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) for (const k of keys) {
    const v = DICTIONARIES[lang][k];
    assert.equal(typeof v, 'string', `${lang} ${k}`);
    assert.notEqual(v.trim(), '', `${lang} ${k}`);
  }
  for (const lang of APP_LANGUAGES) assert.ok(DICTIONARIES[lang]['proplus.place.edit.otherTrip'].includes('{name}'), lang);
  const code = stripComments(read('../../app/proplus/place-edit.tsx'));
  for (const m of code.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) assert.ok(Object.hasOwn(DICTIONARIES.ja, m[1]), m[1]);
  for (const k of [Common.EDIT_WRITE_NOTICE_KEYS.saveUnknown, 'proplus.ui.location.denied.title', 'proplus.ui.location.failed.title', 'proplus.place.locationFailed.body', 'proplus.place.coord.none', 'proplus.place.coord.noneReadOnly', 'proplus.place.coord.fromMap', 'proplus.place.coordFromDevice', 'proplus.place.coord.set']) {
    assert.ok(Object.hasOwn(DICTIONARIES.ja, k), k);
  }
});

test('静的：場所の画面は流れの型に乗る（useApplyFlow・戻り先は地図・追加は旅行の確かめ・削除は intent・保存の入口の確かめ・座標の toFixed は許可表の1行のまま）', () => {
  const code = stripComments(read('../../app/proplus/place-edit.tsx'));
  // H-X25 5-B（B2b）：戻り先も経路の旅行を持つ形になった。旧い期待（`useApplyFlow({ fallback: '/proplus/map' })`）は、経路の旅行が無ければ params が無い（= 今まで通り '/proplus/map'）ので、
  // 新しい形（`{ pathname: '/proplus/map', params: routeTripParams(route) }`）へ直した。意味は同じ：履歴の無い入口からの保存・削除は買い物マップへ置き換える
  assert.ok(code.includes("useApplyFlow({ fallback: { pathname: '/proplus/map', params: routeTripParams(route) } })"));
  assert.ok(code.includes("{ leaveOnSuccess: true, intent: 'delete' }"));
  assert.ok(/function save\(\) \{\s*if \(!controls\.saveEnabled\) return;\s*flow\.run\(buildSavePlaceOp/.test(code));
  assert.ok(code.includes("{ leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null }"), '追加は開いた時の旅行の確かめ');
  assert.ok(code.includes("coordSource: 'device_gps' }"), '現在地の座標の種類は device_gps');
  assert.equal(/\bapply\(|\.apply\b|useNavigation|router\.back|router\.replace/.test(code), false);
  assert.equal(/use-trips|setActiveTrip|useSQLiteContext/.test(code), false);
  // 昔どおりの1行（GX-18 の許可表 `/\.(?:lat|lng)\.toFixed\(/`）。この画面で toFixed を使うのは現在地の2か所だけ
  const fixed = code.split('\n').filter((l) => l.includes('toFixed('));
  assert.equal(fixed.length, 1);
  assert.ok(/outcome\.lat\.toFixed\(6\)/.test(fixed[0]) && /outcome\.lng\.toFixed\(6\)/.test(fixed[0]));
  // 状態ごとの描き分け：消えた id は「見つかりません」の案内（追加フォームではない）・他の旅行は案内の文（名前あり・なし）
  assert.ok(/case 'notFound':[\s\S]*?t\('proplus\.place\.error\.notFound'\)[\s\S]*?case 'form':/.test(code));
  assert.ok(/case 'upsell':\s*case 'denied':[\s\S]*?<AccessNotice access=\{access\} \/>[\s\S]*?case 'writeBlocked':/.test(code));
  assert.ok(code.includes("t('proplus.place.edit.otherTrip', { name: otherTrip.name })") && code.includes("t('proplus.place.edit.otherTripUnknown')"));
  assert.ok(code.includes("formTripId: mode === 'edit' ? tripId : null"), '追加の画面は他の旅行の案内を出さない（記録の旅行で開くのは正規の入口）');
  // 追加は開いた時の旅行に固定する（使用中の旅行が後で変わっても動かない）
  // H-X25 5-B（B2b）：固定は経路の引数と組で持つ形（`settleOpenedPin`）になった。旧い期待（`pinnedTripId`・`setOpenedTripId`・`linkTripId: entry.linkTripId`）は、
  // 固定し直しの形が変わり、記録の旅行（linkTripId）を経路の旅行（同じ引数 `tripId`）に1つにまとめたので、新しい形へ直した。意味は同じ：追加は開いた時の旅行へ保存する（経路の旅行・記録の旅行が先）
  assert.ok(code.includes('const settledPin = settleOpenedPin(pin, activeTripId, route);') && code.includes('if (settledPin !== pin) setPin(settledPin);'));
  assert.ok(code.includes('const openedTripId = settledPin.tripId;') && code.includes('tripId: openedTripId, openedGate: opened.gate'));
  assert.equal(/linkTripId|setOpenedTripId|pinnedTripId/.test(code), false, '記録の旅行は経路の旅行に1つにまとめた・旧い固定の形を持たない');
  assert.ok(/onLongPress=\{controls\.fieldsEditable \? pickOnMap : undefined\}/.test(code));
  assert.equal(/tripId: activeTrip/.test(code), false);
});

test('戻り先（検品 P9）：画面が useApplyFlow へ渡す fallback を読み取り、その値で流れを動かす。履歴の無い入口（記録の詳細）からの保存・削除は買い物マップへ置き換える（Pro+ のホームではない）', async () => {
  const code = stripComments(read('../../app/proplus/place-edit.tsx'));
  // H-X25 5-B（B2b）：戻り先は `{ pathname, params: routeTripParams(route) }` の形になった。経路の旅行が無ければ params は無い（= 今まで通りの行き先）。読み取る式を新しい形へ直した
  const found = [...code.matchAll(/useApplyFlow\(\{ fallback: \{ pathname: '([^']*)', params: routeTripParams\(route\) \} \}\)/g)].map((m) => m[1]);
  assert.deepEqual(found, ['/proplus/map'], '画面が渡す戻り先は1つだけ・買い物マップ');
  for (const [name, op, opts] of [['保存', saveOp(), { leaveOnSuccess: true }], ['削除', O.buildRemovePlaceOp('pl1'), { leaveOnSuccess: true, intent: 'delete' }]]) {
    const { engine } = await ready('full');
    // 経路の旅行が無い入口（記録の詳細は旅行の引数を持つが、ここは引数なしの形）：行き先は `{ pathname, params: undefined }`。置き換えの記録は pathname を見る
    const h = flowHarness(engine, { getStackIndex: () => 0, getFallback: () => ({ pathname: found[0], params: undefined }), replace: (to) => h.log.push(`replace:${to.pathname}`) });
    assert.equal(await h.run(op, opts), 'leave', name);
    assert.deepEqual(h.log.filter((x) => x.startsWith('replace:') || x === 'back'), ['replace:/proplus/map'], `${name}: 先頭の画面では買い物マップへ置き換え（戻らない）`);
  }
});

test('記録の紐付けの付け外し（検品 P8）：閲覧のみ・保存の結果が分からない間・追加の画面では、付け外しの操作を呼ばない。権利4 × 読み込み × 保存の結果 の全組で、画面の状態 → 部品 → 呼ぶかどうかが書ける時だけ true', () => {
  const s = withPlaces();
  let trues = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const saveUnknown of [false, true]) for (const placeId of ['pl1', 'pl7', null]) {
    const st = S.resolvePlaceEdit({ access, loadStatus, deleteIncomplete: false, saveUnknown, tripId: 1, placeId, places: s.places, deleting: false });
    if (st.kind !== 'form') continue;
    const controls = S.placeFormControls({ mode: st.mode, editable: st.editable, busy: false });
    const canWrite = access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty');
    const want = placeId !== null && canWrite && !saveUnknown;
    assert.equal(controls.toggleLinkEnabled, want, `${access}/${loadStatus.status}/${saveUnknown}/${placeId}`);
    if (want) trues++;
    else assert.equal(controls.fieldsEditable && placeId !== null, false, '入力欄が触れない時は付け外しも呼ばない');
  }
  assert.equal(trues, 4, "full × (ok・empty) × 保存の結果が分かる × 編集の2場所");
  // 画面は、付け外しを呼ぶ前にこの部品の値を見る
  const code = stripComments(read('../../app/proplus/place-edit.tsx'));
  assert.ok(/function toggleLink\(historyId: number\) \{\s*if \(placeId === null \|\| !controls\.toggleLinkEnabled\) return;\s*const run = \(\) => flow\.run\(buildToggleLinkOp\(/.test(code));
  // 保存中（busy）でも、書ける人の付け外しの部品は閉じない（二重の押下は流れの門が止める）
  assert.equal(S.placeFormControls({ mode: 'edit', editable: true, busy: true }).toggleLinkEnabled, true);
});

test('場所の記録の札：閲覧のみは紐付いた物を選んでから上限で切る（新しい順の上限より後の紐付きも出る）', () => {
  const records = Array.from({ length: 70 }, (_, i) => ({ id: i + 1 }));
  const ids = (access) => S.buildPlaceRecordsView({ access, records, linked: new Set([65]), pinned: new Set([65]), pages: 1 }).rows.map((r) => r.id);
  assert.deepEqual(ids('read_only'), [65]);
  // 書ける人も、紐付いた物が先（残りは新しい順の今までの並び）
  assert.deepEqual(ids('full'), [65, ...records.slice(0, S.PLACE_RECORD_CHIPS_MAX - 1).map((r) => r.id)]);
});

// 欄を 1 つ見落とすと、その欄だけに打った物が、契約が切れた時に黙って消える
test('下書きの比べ方：どの欄を 1 つ変えても「打った」に数える', () => {
  const blank = S.openPlaceDraft(null, null);
  const changed = { name: '店', memo: 'メモ', lat: '35.0', lng: '139.0', linkText: 'https://maps.apple.com/', linkPick: 'https://maps.apple.com/' };
  assert.equal(S.samePlaceDraft(blank, { ...blank }), true);
  for (const [field, value] of Object.entries(changed)) assert.equal(S.samePlaceDraft({ ...blank, [field]: value }, blank), false, field);
});
