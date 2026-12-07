/**
 * PP-05 持ち物・PP-06 買い物リストの画面（W-15）：画面の状態（一覧・編集・写す）と権限・旅行の決め・経路の読み取り・入力の検査。
 * 期待の表はこのテストの中に独立に書く（実装の表を import して比べない）。設計書 §5-2・§6-2・§6-3・INV-14・INV-16・INV-23・INV-24。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clock, Lists, seeded } from './proplus-v2-fixtures.mjs';

const S = await import('./lists-screen-core.ts');
const Perm = await import('./proplus-permissions-core.ts');

const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'newer_version' }, { status: 'blocked', reason: 'read_error' },
];
const KINDS = ['packing', 'shopping'];
const SCOPES = ['trip', 'daily'];
const NONE = { add: false, edit: false, delete: false, check: false, move: false, copy: false, handoff: false };
const actionsOf = (kind, v) => (v ? { add: true, edit: true, delete: true, check: true, move: true, copy: kind === 'packing', handoff: kind === 'shopping' } : NONE);

/** 独立に書いた「書けるか」：full × (ok・empty) × PX-06 の途中でない × 保存の結果が分からない状態でない */
const canWrite = (access, load, deleteIncomplete, saveUnknown) => access === 'full' && (load.status === 'ok' || load.status === 'empty') && !deleteIncomplete && !saveUnknown;

function gateWant(access, load, deleteIncomplete) {
  if (access === 'hidden') return { kind: 'hidden' };
  if (load.status === 'loading') return { kind: 'loading' }; // アクセスより先
  if (load.status === 'blocked') return { kind: 'blocked', reason: load.reason };
  if (deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (access === 'upsell') return { kind: 'upsell' };
  return null;
}

test('一覧の状態：アクセス4 × 読み込み6 × deleteIncomplete × saveUnknown × 種類2 × 範囲2 × 旅行の有無の全組が、独立に書いた表と同じ', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true])
    for (const list of KINDS) for (const scope of SCOPES) for (const activeTripId of [null, 1]) {
      n++;
      // H-X25 5-B（B3a）：入力の名前を `activeTripId` から `tripId` へ替えた（一覧に出す旅行は使用中の旅行とは限らない：経路の引数の旅行が先）。意味は同じ（この表は経路なし＝使用中の旅行を渡す）
      const got = S.resolveListsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, list, scope, tripId: activeTripId });
      const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${list}/${scope}/${activeTripId}`;
      const gate = gateWant(access, loadStatus, deleteIncomplete);
      if (gate) { assert.deepEqual(got, gate, label); continue; }
      const eff = list === 'packing' ? 'trip' : scope; // 持ち物は常に旅行ごと
      const tripId = eff === 'daily' ? null : activeTripId;
      if (eff === 'trip' && activeTripId === null) {
        // 旅行が要るのに無い：書ける人（権限の上で。saveUnknown に依らない）にだけ「書けます」と案内する
        assert.deepEqual(got, { kind: 'noTrip', editable: canWrite(access, loadStatus, false, false), list }, label);
        continue;
      }
      const editable = canWrite(access, loadStatus, deleteIncomplete, saveUnknown);
      assert.deepEqual(got, { kind: 'ready', list, scope: eff, tripId, editable, actions: actionsOf(list, editable), notice: saveUnknown ? 'saveUnknown' : null }, label);
    }
  assert.equal(n, 4 * 6 * 2 * 2 * 2 * 2 * 2);
});

test('見るだけ（read_only）では追加・編集・削除・チェック・並べ替え・写す・記録として保存が1つも出ない。操作が出るのは full × (ok・empty) だけ（store の入口と同じ組）', () => {
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const list of KINDS) {
    const s = S.resolveListsScreen({ access, loadStatus, deleteIncomplete: false, saveUnknown: false, list, scope: 'trip', tripId: 1 });
    const any = s.kind === 'ready' && Object.values(s.actions).some(Boolean);
    assert.equal(any, Perm.canApplyProPlusOp(access, loadStatus) && access === 'full', `${access}/${loadStatus.status}/${list}`);
    if (access === 'read_only' && s.kind === 'ready') assert.deepEqual(s.actions, NONE);
    if (s.kind === 'ready' && s.editable) {
      assert.equal(s.actions.copy, list === 'packing', '写すは持ち物だけ');
      assert.equal(s.actions.handoff, list === 'shopping', '記録として保存は買い物だけ');
    }
  }
  assert.deepEqual(S.listActionsFor('packing', false), NONE);
  assert.deepEqual(S.listActionsFor('shopping', false), NONE);
});

test('旅行の決め：持ち物は常に旅行ごと・買い物は「この旅行」か「日常（旅行を持たない）」。日常は使用中の旅行が無くても開ける', () => {
  assert.deepEqual(S.resolveListTrip('packing', 'trip', 3), { tripId: 3 });
  assert.equal(S.resolveListTrip('packing', 'trip', null), null);
  assert.equal(S.resolveListTrip('packing', 'daily', null), null, '持ち物に日常は無い');
  assert.deepEqual(S.resolveListTrip('packing', 'daily', 3), { tripId: 3 });
  assert.deepEqual(S.resolveListTrip('shopping', 'daily', null), { tripId: null });
  assert.deepEqual(S.resolveListTrip('shopping', 'daily', 3), { tripId: null });
  assert.deepEqual(S.resolveListTrip('shopping', 'trip', 3), { tripId: 3 });
  assert.equal(S.resolveListTrip('shopping', 'trip', null), null);
  assert.equal(S.effectiveScope('packing', 'daily'), 'trip');
  assert.equal(S.effectiveScope('shopping', 'daily'), 'daily');
});

test('経路の読み取り：知らない値は種類 null（見つかりません）・範囲は trip', () => {
  assert.equal(S.parseListKind('packing'), 'packing');
  assert.equal(S.parseListKind('shopping'), 'shopping');
  for (const v of [undefined, null, '', 'Packing', 'todo', 1, ['packing']]) assert.equal(S.parseListKind(v), null, String(v));
  assert.equal(S.parseListScope('daily'), 'daily');
  for (const v of [undefined, null, '', 'Daily', 'trip', 'x', 1]) assert.equal(S.parseListScope(v), 'trip', String(v));
});

// ─── 編集の状態 ───────────────────────────────────────────────────────────────────────

function itemsWith(specs) {
  const c = clock();
  let { s } = seeded(c);
  const ids = [];
  for (const sp of specs) {
    const r = Lists.addListItem(s, sp, c);
    assert.equal(r.ok, true, JSON.stringify(sp));
    s = r.state;
    ids.push(r.value.id);
  }
  return { s, ids, c };
}

test('編集の状態：追加（項目 id 無し）の全組：gate → 見るだけは denied → 保存の結果が分からない間は writeBlocked → 旅行が無ければ noTrip → フォーム', () => {
  const { s } = itemsWith([]);
  const base = { items: s.listItems, deleting: false, itemId: null };
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true])
    for (const list of [...KINDS, null]) for (const scope of SCOPES) for (const tripId of [null, 1]) {
      n++;
      const got = S.resolveListEdit({ ...base, access, loadStatus, deleteIncomplete, saveUnknown, list, scope, tripId });
      const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${list}/${scope}/${tripId}`;
      const gate = gateWant(access, loadStatus, deleteIncomplete);
      if (gate) { assert.deepEqual(got, gate, label); continue; }
      if (list === null) { assert.deepEqual(got, { kind: 'notFound' }, label); continue; }
      if (!canWrite(access, loadStatus, deleteIncomplete, false)) { assert.deepEqual(got, { kind: 'denied' }, `${label}（見るだけは saveUnknown・旅行の有無に依らず denied）`); continue; }
      if (saveUnknown) { assert.deepEqual(got, { kind: 'writeBlocked', notice: 'saveUnknown' }, `${label}（入力欄の無い空のフォームを出さない）`); continue; }
      const eff = list === 'packing' ? 'trip' : scope;
      if (eff === 'trip' && tripId === null) { assert.deepEqual(got, { kind: 'noTrip' }, label); continue; }
      assert.deepEqual(got, {
        kind: 'form', mode: 'create', list, tripId: eff === 'daily' ? null : tripId, editable: true, actions: actionsOf(list, true), notice: null,
      }, label);
    }
  assert.equal(n, 4 * 6 * 2 * 2 * 3 * 2 * 2);
});

test('編集の状態：項目 id がある時は項目自身の種類・旅行を使う（別の旅行の項目も開ける）。見るだけは開けるが編集不可・削除済みは notFound・deleting の間は残る', () => {
  const { s, ids } = itemsWith([
    { listKind: 'packing', tripId: 2, title: 'P' },
    { listKind: 'shopping', tripId: null, title: 'D' },
    { listKind: 'shopping', tripId: 1, title: 'S' },
  ]);
  const [p, d] = ids;
  const base = { deleteIncomplete: false, saveUnknown: false, deleting: false, list: null, scope: 'trip', tripId: 1, items: s.listItems };
  const form = (id, editable, list, tripId, notice = null) => ({ kind: 'form', mode: 'edit', list, tripId, editable, actions: actionsOf(list, editable), notice });
  assert.deepEqual(S.resolveListEdit({ ...base, access: 'full', loadStatus: { status: 'ok' }, itemId: p }), form(p, true, 'packing', 2), '別の旅行（2）の持ち物は、その旅行のまま開く');
  assert.deepEqual(S.resolveListEdit({ ...base, access: 'full', loadStatus: { status: 'ok' }, itemId: d, tripId: null }), form(d, true, 'shopping', null), '日常の買い物は旅行を持たない');
  assert.deepEqual(S.resolveListEdit({ ...base, access: 'read_only', loadStatus: { status: 'ok' }, itemId: p }), form(p, false, 'packing', 2), '見るだけは開けるが編集不可');
  assert.deepEqual(S.resolveListEdit({ ...base, access: 'full', loadStatus: { status: 'ok' }, saveUnknown: true, itemId: p }), form(p, false, 'packing', 2, 'saveUnknown'), '保存の結果が分からない間：書けない・理由');
  assert.deepEqual(S.resolveListEdit({ ...base, access: 'full', loadStatus: { status: 'ok' }, itemId: 'nope' }), { kind: 'notFound' });
  assert.deepEqual(S.resolveListEdit({ ...base, access: 'upsell', loadStatus: { status: 'empty' }, itemId: p }), { kind: 'upsell' }, 'upsell は中身を出さない');
  assert.deepEqual(S.resolveListEdit({ ...base, access: 'full', loadStatus: { status: 'loading' }, itemId: p }), { kind: 'loading' });
  // 削除済み
  const c = clock('2027-01-01T00:00:00.000Z');
  const del = Lists.deleteListItem(s, p, c);
  assert.equal(del.ok, true);
  const dead = { ...base, items: del.state.listItems, access: 'full', loadStatus: { status: 'ok' }, itemId: p };
  assert.deepEqual(S.resolveListEdit(dead), { kind: 'notFound' }, '別の端末で消えた：空のフォームにしない');
  assert.deepEqual(S.resolveListEdit({ ...dead, deleting: true }), form(p, true, 'packing', 2), '削除を保存している間は、一度「無い」状態になってもフォームのまま');
  // 編集の画面でも、書けるのは full × (ok・empty) だけ（全組）
  for (const access of ACCESS) for (const loadStatus of LOADS) {
    const r = S.resolveListEdit({ ...base, access, loadStatus, itemId: p });
    if (r.kind === 'form') assert.equal(r.editable, Perm.canApplyProPlusOp(access, loadStatus), `${access}/${loadStatus.status}`);
  }
});

test('写す画面の状態：gate → 見るだけは denied → 保存の結果が分からない間は writeBlocked → 旅行が無ければ noTrip → フォーム（全組）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const activeTripId of [null, 1]) {
    n++;
    const got = S.resolveListCopy({ access, loadStatus, deleteIncomplete, saveUnknown, activeTripId });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${activeTripId}`;
    const gate = gateWant(access, loadStatus, deleteIncomplete);
    if (gate) assert.deepEqual(got, gate, label);
    else if (!canWrite(access, loadStatus, deleteIncomplete, false)) assert.deepEqual(got, { kind: 'denied' }, label);
    else if (saveUnknown) assert.deepEqual(got, { kind: 'writeBlocked', notice: 'saveUnknown' }, label);
    else if (activeTripId === null) assert.deepEqual(got, { kind: 'noTrip' }, label);
    else assert.deepEqual(got, { kind: 'form', tripId: 1, editable: true, notice: null }, label);
  }
  assert.equal(n, 4 * 6 * 2 * 2 * 2);
});

test('旅行が無い時の案内：書ける人にも見るだけの人にも同じ「進行中（使用中）の旅行がありません」（H-X28 3-A で改め。以前は「書けます」「表示されます」を言い分けていた）', () => {
  // 期待を変えた：pickTrip / .readOnly の2キーは、共通の proplus.ui.noTrip.message へ替えて辞書から消した
  assert.equal(S.noTripMessageKey(true), 'proplus.ui.noTrip.message');
  assert.equal(S.noTripMessageKey(false), 'proplus.ui.noTrip.message');
});

test('直接のリンクの戻り先：項目の種類・範囲で一覧を開く（日常の買い物は daily）。項目が消えていても（削除の保存の間）引ける。項目が無ければ経路の値', () => {
  const { s, ids } = itemsWith([{ listKind: 'packing', tripId: 1, title: 'P' }, { listKind: 'shopping', tripId: null, title: 'D' }, { listKind: 'shopping', tripId: 1, title: 'S' }]);
  const at = (itemId, kind = null, scope = 'trip', items = s.listItems) => S.listEditFallback({ itemId, kind, scope, items });
  assert.deepEqual(at(ids[0]), { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip' } });
  assert.deepEqual(at(ids[1]), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } });
  assert.deepEqual(at(ids[2]), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'trip' } });
  const del = Lists.deleteListItem(s, ids[1], clock('2027-01-01T00:00:00.000Z'));
  assert.deepEqual(at(ids[1], null, 'trip', del.state.listItems), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } }, '削除の保存の間');
  assert.deepEqual(at(null, 'shopping', 'daily'), { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } });
  assert.deepEqual(at('nope'), { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip' } });
});
