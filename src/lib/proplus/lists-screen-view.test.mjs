/**
 * PP-05 持ち物・PP-06 買い物リストの画面（W-15）の「画面から出した判断」：一覧の見せ方（行ごとの操作の出し分け）・並べ替えの計画・
 * 入力の検査（core と同じ判定）・保存の入力（全部の欄を明示）・「記録として保存」の導線（INV-16）・前の旅行から写す・
 * 削除の保存の失敗で理由が残ること・保存の結果が分からない間・辞書・画面の静的な決まり。期待はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Lists, rng, seeded, V2 } from './proplus-v2-fixtures.mjs';
import { flowScreenPaths, proplusScreenViolations, stripComments } from './proplus-static-sources.mjs';

const S = await import('./lists-screen-core.ts');
const O = await import('./lists-ops-core.ts');
const F = await import('./screen-flow-core.ts');
const NS = await import('./notes-screen-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, placeholdersOf, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
const { MEMO_MAX_LENGTH } = await import('../../utils/memo-text.ts');
const { PROPLUS_LIMITS: LIM } = await import('../../config/proplus-limits.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const ALL_PACKING = S.listActionsFor('packing', true);
const ALL_SHOPPING = S.listActionsFor('shopping', true);
const NONE = S.LIST_ACTIONS_NONE;
const ctxOf = (c) => ({ ...c, t: tJa });

function addAll(specs) {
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
const titles = (view) => view.items.map((i) => i.row.item.title);

// ─── 一覧の見せ方 ─────────────────────────────────────────────────────────────────────

test('一覧：このリストの項目だけ（種類・旅行が違う項目・日常・削除済みは出ない）。並びの順', () => {
  const { s, ids, c } = addAll([
    { listKind: 'packing', tripId: 1, title: 'P1' }, { listKind: 'packing', tripId: 1, title: 'P2' }, { listKind: 'packing', tripId: 2, title: 'Pother' },
    { listKind: 'shopping', tripId: 1, title: 'S1' }, { listKind: 'shopping', tripId: null, title: 'Daily' }, { listKind: 'shopping', tripId: 2, title: 'Sother' },
    { listKind: 'packing', tripId: 1, title: 'Gone' },
  ]);
  const st = Lists.deleteListItem(s, ids[6], c).state;
  const at = (list, tripId, actions = ALL_PACKING) => titles(S.buildListsView({ state: st, list, tripId, actions }));
  assert.deepEqual(at('packing', 1), ['P1', 'P2']);
  assert.deepEqual(at('packing', 2), ['Pother']);
  assert.deepEqual(at('packing', 9), []);
  assert.deepEqual(at('shopping', 1, ALL_SHOPPING), ['S1'], '買い物（この旅行）に日常・持ち物・他の旅行は混ざらない');
  assert.deepEqual(at('shopping', null, ALL_SHOPPING), ['Daily'], '日常の買い物に旅行のものは混ざらない');
  assert.deepEqual(at('shopping', 2, ALL_SHOPPING), ['Sother']);
  // 並べ替えの後の順
  const moved = Lists.moveListItem(st, ids[0], ids[1], c).state;
  assert.deepEqual(titles(S.buildListsView({ state: moved, list: 'packing', tripId: 1, actions: ALL_PACKING })), ['P2', 'P1']);
});

test('一覧：権限が無ければ（見るだけ・案内・読み込めない）チェック・上へ・下へ・追加・写す・記録として保存は1つも出ない', () => {
  const { s, ids, c } = addAll([
    { listKind: 'packing', tripId: 1, title: 'a' }, { listKind: 'packing', tripId: 1, title: 'b' },
    { listKind: 'shopping', tripId: 1, title: 'x' }, { listKind: 'shopping', tripId: 1, title: 'y' },
  ]);
  const st = Lists.setListItemChecked(s, ids[2], true, c).state;
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) for (const loadStatus of [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }]) for (const list of ['packing', 'shopping']) {
    // H-X25 5-B（B3a）：入力の名前を `activeTripId` から `tripId` へ替えた。替えないと `tripId` が無い（noTrip になり、下の `continue` で全部飛ばされて、確かめが空になる）
    const screen = S.resolveListsScreen({ access, loadStatus, deleteIncomplete: false, saveUnknown: false, list, scope: 'trip', tripId: 1 });
    if (screen.kind !== 'ready') continue;
    const view = S.buildListsView({ state: st, list, tripId: 1, actions: screen.actions });
    const any = view.showAdd || view.showCopy || view.items.some((i) => i.check !== null || i.up !== null || i.down !== null || i.handoff !== null);
    assert.equal(any, screen.editable, `${access}/${loadStatus.status}/${list}`);
    assert.equal(screen.editable, access === 'full' && loadStatus.status !== 'blocked' && loadStatus.status !== 'loading');
    assert.equal(view.items.length, 2, '中身は読める');
  }
});

test('一覧：チェック・上へ・下へ・記録として保存は、行ごとに権限と位置で出し分ける（先頭に上へ・末尾に下へは出ない・記録として保存は買い物のチェック済みだけ）', () => {
  const { s, ids, c } = addAll([
    { listKind: 'shopping', tripId: 1, title: 'a' }, { listKind: 'shopping', tripId: 1, title: 'b' }, { listKind: 'shopping', tripId: 1, title: 'c' },
  ]);
  const st = Lists.setListItemChecked(s, ids[1], true, c).state;
  const view = S.buildListsView({ state: st, list: 'shopping', tripId: 1, actions: ALL_SHOPPING });
  const [a, b, cc] = view.items;
  assert.equal(a.up, null);
  assert.deepEqual(a.down, { id: ids[0], afterId: ids[1] });
  assert.deepEqual(b.up, { id: ids[1], afterId: null });
  assert.deepEqual(b.down, { id: ids[1], afterId: ids[2] });
  assert.deepEqual(cc.up, { id: ids[2], afterId: ids[0] });
  assert.equal(cc.down, null);
  assert.deepEqual(a.check, { checked: false, label: 'proplus.lists.action.check', a11y: 'proplus.lists.a11y.check' });
  assert.deepEqual(b.check, { checked: true, label: 'proplus.lists.action.uncheck', a11y: 'proplus.lists.a11y.uncheck' });
  assert.equal(a.handoff, null, 'チェックしていない項目に出さない');
  assert.deepEqual(b.handoff, { pathname: '/', params: { memo: 'b' } });
  assert.equal(cc.handoff, null);
  // 持ち物には記録として保存の導線が無い・買い物には写すが無い
  const p = addAll([{ listKind: 'packing', tripId: 1, title: 'p' }]);
  const ps = Lists.setListItemChecked(p.s, p.ids[0], true, p.c).state;
  const pv = S.buildListsView({ state: ps, list: 'packing', tripId: 1, actions: ALL_PACKING });
  assert.equal(pv.items[0].handoff, null, '持ち物に記録として保存は出さない');
  assert.equal(pv.showCopy, true);
  assert.equal(view.showCopy, false, '買い物に写すは出さない');
  // 買い物の actions に handoff が無い（見るだけに近い）時は出さない
  const noHand = S.buildListsView({ state: st, list: 'shopping', tripId: 1, actions: { ...ALL_SHOPPING, handoff: false } });
  assert.ok(noHand.items.every((i) => i.handoff === null));
});

test('一覧：進み具合・空の見せ方（書ける時は促す・見るだけは「ありません」だけ）', () => {
  const { s, ids, c } = addAll([{ listKind: 'packing', tripId: 1, title: 'a' }, { listKind: 'packing', tripId: 1, title: 'b' }, { listKind: 'packing', tripId: 1, title: 'c' }]);
  const st = Lists.setListItemChecked(Lists.setListItemChecked(s, ids[0], true, c).state, ids[2], true, c).state;
  assert.deepEqual(S.buildListsView({ state: st, list: 'packing', tripId: 1, actions: ALL_PACKING }).progress, { checked: 2, total: 3 });
  assert.equal(S.buildListsView({ state: st, list: 'packing', tripId: 9, actions: ALL_PACKING }).empty, 'invite');
  assert.equal(S.buildListsView({ state: st, list: 'packing', tripId: 9, actions: NONE }).empty, 'plain');
  assert.equal(S.buildListsView({ state: st, list: 'packing', tripId: 1, actions: ALL_PACKING }).empty, null);
  assert.equal(S.listsEmptyBodyKey('packing', 'plain'), 'proplus.lists.empty.readOnly');
  assert.equal(S.listsEmptyBodyKey('packing', 'invite'), 'proplus.lists.empty.body.packing');
  assert.equal(S.listsEmptyBodyKey('shopping', 'invite'), 'proplus.lists.empty.body.shopping');
  assert.equal(S.listsSubtitleKey('packing', 'daily'), 'proplus.lists.subtitle.packing', '持ち物に日常は無い');
  assert.equal(S.listsSubtitleKey('shopping', 'daily'), 'proplus.lists.subtitle.daily');
  assert.equal(S.listsSubtitleKey('shopping', 'trip'), 'proplus.lists.subtitle.shopping');
});

test('行の補足：チェック済み・時期・分類・数量・場所・メモの冒頭の順。持ち物の分類は固定のキー・買い物の分類は自由な文字。消えた場所は出さない', () => {
  const c = clock();
  let { s } = seeded(c);
  const add = (input) => { const r = Lists.addListItem(s, input, c); assert.equal(r.ok, true, JSON.stringify(input)); s = r.state; return r.value; };
  const pk = add({ listKind: 'packing', tripId: 1, title: 'P', category: 'documents', phase: 'before_return', quantity: 2, memo: 'x'.repeat(100) });
  const sh = add({ listKind: 'shopping', tripId: 1, title: 'S', category: '土産', placeId: 'pl1', quantity: 3, memo: 'メモ' });
  s = Lists.setListItemChecked(s, pk.id, true, c).state;
  const v = S.buildListsView({ state: s, list: 'packing', tripId: 1, actions: ALL_PACKING });
  const parts = S.rowPartTexts(v.items[0].row.parts, tJa);
  assert.equal(parts[0], tJa('proplus.lists.row.checked'));
  assert.equal(parts[1], tJa('proplus.lists.phase.before_return'));
  assert.equal(parts[2], tJa('proplus.lists.category.documents'));
  assert.equal(parts[3], tJa('proplus.lists.row.quantity', { quantity: 2 }));
  assert.equal(parts.length, 5);
  assert.ok(parts[4].length <= S.LIST_MEMO_PREVIEW_MAX + 1, 'メモは冒頭だけ');
  const sv = S.buildListsView({ state: s, list: 'shopping', tripId: 1, actions: ALL_SHOPPING });
  const sp = S.rowPartTexts(sv.items[0].row.parts, tJa);
  assert.deepEqual(sp, ['土産', tJa('proplus.lists.row.quantity', { quantity: 3 }), tJa('proplus.lists.row.place', { name: 'Bakery' }), 'メモ']);
  // 場所が消えた
  const gone = S.buildListsView({ state: { ...s, places: [] }, list: 'shopping', tripId: 1, actions: ALL_SHOPPING });
  assert.ok(!S.rowPartTexts(gone.items[0].row.parts, tJa).some((x) => x.includes('Bakery')));
  void sh;
});

// ─── 並べ替えの計画は core の moveListItem と同じ結果になる ──────────────────────────────────────

test('並べ替え：計画（afterId）を core の moveListItem へそのまま渡すと、1つ上・1つ下へ動く（ランダムな並び・全項目・両方向）', () => {
  const rand = rng(20261203);
  for (let round = 0; round < 25; round++) {
    const n = 2 + Math.floor(rand() * 6);
    const { s, ids, c } = addAll(Array.from({ length: n }, (_, i) => ({ listKind: 'packing', tripId: 1, title: `t${i}` })));
    // 適当に並べ替えてから確かめる
    let st = s;
    for (let k = 0; k < 4; k++) {
      const order = S.buildListsView({ state: st, list: 'packing', tripId: 1, actions: ALL_PACKING }).items;
      const pick = order[Math.floor(rand() * order.length)];
      const plan = rand() < 0.5 ? pick.up : pick.down;
      if (plan) st = Lists.moveListItem(st, plan.id, plan.afterId, c).state;
    }
    const before = S.buildListsView({ state: st, list: 'packing', tripId: 1, actions: ALL_PACKING });
    const order = before.items.map((i) => i.row.item.id);
    for (const [idx, item] of before.items.entries()) {
      for (const dir of ['up', 'down']) {
        const plan = item[dir];
        const target = dir === 'up' ? idx - 1 : idx + 1;
        if (target < 0 || target >= order.length) { assert.equal(plan, null, `${dir} at ${idx}`); continue; }
        assert.ok(plan, `${dir} at ${idx}`);
        const r = Lists.moveListItem(st, plan.id, plan.afterId, c);
        assert.equal(r.ok, true);
        const want = [...order];
        [want[idx], want[target]] = [want[target], want[idx]];
        const got = S.buildListsView({ state: r.state, list: 'packing', tripId: 1, actions: ALL_PACKING }).items.map((i) => i.row.item.id);
        assert.deepEqual(got, want, `${dir} at ${idx} of ${n}`);
      }
    }
    assert.equal(ids.length, n);
  }
});

// ─── 入力の検査は core の判定と同じ・保存の入力は全部の欄を明示する ───────────────────────────────

const rnd = rng(7);
const pickOf = (xs) => xs[Math.floor(rnd() * xs.length)];
function randomText(max) {
  const bits = ['a', 'あ', '😀', ' ', '　', '\n', 'x'.repeat(10), '値'.repeat(5)];
  let out = '';
  const len = Math.floor(rnd() * 12);
  for (let i = 0; i < len; i++) out += pickOf(bits);
  return max ? out : out;
}

test('入力の検査：checkListDraft の issue code は、core の addListItem が同じ入力へ返すものと同じ（ランダムな文字列・長さの境目・全角空白・絵文字）', () => {
  const edge = (n) => '😀'.repeat(n);
  const drafts = [];
  for (let i = 0; i < 300; i++) {
    drafts.push({ title: randomText(), quantityText: pickOf(['', '0', '1', '9999', '10000', '３', ' 5 ', '99999']), category: pickOf(['', 'clothes', 'documents', 'nope', randomText(), edge(30), edge(31)]), phase: pickOf([null, 'before_departure', 'before_return']), placeId: null, memo: randomText() });
  }
  for (const n of [LIM.listItemTitleMax - 1, LIM.listItemTitleMax, LIM.listItemTitleMax + 1]) drafts.push({ title: edge(n), quantityText: '', category: '', phase: null, placeId: null, memo: '' });
  for (const n of [LIM.listItemMemoMax - 1, LIM.listItemMemoMax, LIM.listItemMemoMax + 1]) drafts.push({ title: 't', quantityText: '', category: '', phase: null, placeId: null, memo: edge(n) });
  const { s, c } = seeded();
  for (const kind of ['packing', 'shopping']) for (const d of drafts) {
    const check = S.checkListDraft(kind, d);
    const fields = S.draftToFields(kind, d, s.places);
    const r = Lists.addListItem(s, { listKind: kind, tripId: kind === 'packing' ? 1 : null, ...fields }, clock());
    const want = r.ok ? [] : r.issues.map((i) => i.code).sort();
    const got = check.issues.map((i) => i.code).sort();
    assert.equal(S.parseQuantityText(d.quantityText).ok, true, '全部、数として読める入力');
    assert.deepEqual(got, want, `${kind} ${JSON.stringify(d).slice(0, 80)}`);
    assert.equal(check.canSave, r.ok);
  }
  void c;
  // 数でない数量は画面が止める（core に渡さない）
  for (const bad of ['abc', '1.5', '-1', '1e3', '１２ミ']) {
    const chk = S.checkListDraft('packing', { ...S.EMPTY_LIST_DRAFT, title: 'x', quantityText: bad });
    assert.equal(chk.quantityInvalid, true, bad);
    assert.equal(chk.canSave, false, bad);
  }
  assert.deepEqual(S.parseQuantityText('  '), { ok: true, value: null });
  assert.deepEqual(S.parseQuantityText('１２'), { ok: true, value: 12 });
});

test('保存の入力は全部の欄を明示する：場所が消えた項目でも、題名を直すだけで保存できる（置き忘れた placeId を core が検査し直さない）。再現と修正', () => {
  const c = clock();
  let { s } = seeded(c); // 場所 pl1
  const add = Lists.addListItem(s, { listKind: 'shopping', tripId: 1, title: 'パン', placeId: 'pl1', category: '食', memo: 'm' }, c);
  s = add.state;
  const id = add.value.id;
  const stale = { ...s, places: [] }; // 場所が消えた（項目には古い placeId が残る）
  // 再現：placeId を渡さない更新は、題名を直すだけでも失敗する（core の仕様）
  const bad = Lists.updateListItem(stale, id, { title: 'パン屋のパン' }, c);
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some((i) => i.code === 'list.placeNotFound'));
  // 修正：画面は下書きから全部の欄を作り、消えた場所は null にする
  const draft = S.openListDraft(id, stale.listItems, stale.places);
  assert.equal(draft.placeId, null, '消えた場所は指定なしとして読む');
  const r = O.buildSaveListOp({ itemId: id, kind: 'shopping', tripId: 1, draft: { ...draft, title: 'パン屋のパン' }, places: stale.places })(stale, ctxOf(c));
  assert.equal(r.ok, true, JSON.stringify(r));
  const item = r.state.listItems.find((i) => i.id === id);
  assert.equal(item.title, 'パン屋のパン');
  assert.equal(item.placeId, null);
  assert.equal(item.category, '食');
  assert.equal(item.memo, 'm');
  // 生きている場所はそのまま保つ
  const keep = O.buildSaveListOp({ itemId: id, kind: 'shopping', tripId: 1, draft: { ...S.openListDraft(id, s.listItems, s.places), title: 'x' }, places: s.places })(s, ctxOf(c));
  assert.equal(keep.state.listItems.find((i) => i.id === id).placeId, 'pl1');
});

test('保存：指さした項目だけが変わる（他の項目・他のリストは同じ）。持ち物に場所を持たせない・買い物に時期を持たせない。見つからない項目は理由つきで失敗', () => {
  const { s, ids, c } = addAll([
    { listKind: 'packing', tripId: 1, title: 'P1', phase: 'before_departure' }, { listKind: 'packing', tripId: 1, title: 'P2' },
    { listKind: 'shopping', tripId: 1, title: 'S1' }, { listKind: 'shopping', tripId: null, title: 'D' },
  ]);
  const draft = { ...S.openListDraft(ids[0], s.listItems, s.places), title: 'P1 改', quantityText: '4', category: 'clothes', phase: 'before_return', placeId: 'pl1' };
  const r = O.buildSaveListOp({ itemId: ids[0], kind: 'packing', tripId: 1, draft, places: s.places })(s, ctxOf(c));
  assert.equal(r.ok, true);
  const changed = r.state.listItems.filter((it, i) => JSON.stringify(it) !== JSON.stringify(s.listItems[i]));
  assert.deepEqual(changed.map((i) => i.id), [ids[0]]);
  const it = r.state.listItems.find((i) => i.id === ids[0]);
  assert.deepEqual([it.title, it.quantity, it.category, it.phase, it.placeId], ['P1 改', 4, 'clothes', 'before_return', null], '持ち物は場所を持たない');
  const sh = O.buildSaveListOp({ itemId: null, kind: 'shopping', tripId: null, draft: { ...S.EMPTY_LIST_DRAFT, title: 'N', phase: 'before_return', placeId: 'pl1' }, places: s.places })(s, ctxOf(c));
  assert.equal(sh.ok, true);
  const added = sh.state.listItems.find((i) => i.title === 'N');
  assert.deepEqual([added.listKind, added.tripId, added.phase, added.placeId], ['shopping', null, null, 'pl1'], '日常の買い物に追加・買い物は時期を持たない');
  const miss = O.buildSaveListOp({ itemId: 'nope', kind: 'packing', tripId: 1, draft: { ...S.EMPTY_LIST_DRAFT, title: 'x' }, places: [] })(s, ctxOf(c));
  assert.equal(miss.ok, false);
  assert.deepEqual(miss.errors, [tJa('proplus.lists.error.itemNotFound')]);
});

test('core の issue code は、辞書のキーに対応づく（知らない code は一般の失敗の文）。リストの操作が返しうる code の全部が対応づく', () => {
  const codes = ['list.itemNotFound', 'list.kindInvalid', 'list.tripRequired', 'list.tripInvalid', 'list.titleRequired', 'list.titleTooLong', 'list.memoTooLong', 'list.categoryInvalid', 'list.categoryTooLong', 'list.phaseInvalid', 'list.quantityInvalid', 'list.placeNotFound', 'list.sourceTripInvalid', 'list.idDuplicate', 'sort.targetNotFound', 'place.notFound'];
  for (const code of codes) {
    assert.ok(Object.hasOwn(O.LIST_ISSUE_KEYS, code), code);
    for (const lang of APP_LANGUAGES) {
      const key = O.LIST_ISSUE_KEYS[code];
      assert.ok(DICTIONARIES[lang][key] !== undefined, `${lang} ${key}`);
    }
  }
  assert.equal(O.listIssueMessage({ code: 'something.else' }, tJa), tJa('proplus.error.saveFailed'));
  assert.equal(O.listIssueMessage({ code: 'constructor' }, tJa), tJa('proplus.error.saveFailed'), '継承したキーを引かない');
  assert.equal(O.listIssueMessage({ code: 'list.titleTooLong', params: { max: 80 } }, tJa), tJa('proplus.lists.error.titleTooLong', { max: 80 }));
});

test('チェック・並べ替え・削除の組み立て：今の反対へ・計画をそのまま・添付のファイルの削除つき（INV-17）', () => {
  const { s, ids, c } = addAll([{ listKind: 'packing', tripId: 1, title: 'a' }, { listKind: 'packing', tripId: 1, title: 'b' }]);
  const on = O.buildCheckOp(s.listItems[0])(s, ctxOf(c));
  assert.equal(on.ok, true);
  assert.equal(on.state.listItems[0].checked, true);
  assert.notEqual(on.state.listItems[0].checkedAt, null);
  const off = O.buildCheckOp(on.state.listItems[0])(on.state, ctxOf(c));
  assert.equal(off.state.listItems[0].checked, false);
  assert.equal(off.state.listItems[0].checkedAt, null);
  const mv = O.buildMoveListOp({ id: ids[1], afterId: null })(s, ctxOf(c));
  assert.deepEqual(titles(S.buildListsView({ state: mv.state, list: 'packing', tripId: 1, actions: ALL_PACKING })), ['b', 'a']);
  // 削除：添付を持つ項目は、ファイルの削除のために removedAttachmentPaths を返す
  const att = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'listItem', id: ids[0] }, kind: 'image', title: 'p', relPath: 'attachments/l1.jpg', mime: 'image/jpeg', byteSize: 10 }, c);
  assert.equal(att.ok, true);
  const del = O.buildRemoveListOp(ids[0])(att.state, ctxOf(c));
  assert.equal(del.ok, true);
  assert.deepEqual(del.removedAttachmentPaths, ['attachments/l1.jpg']);
  const missing = O.buildRemoveListOp('nope')(s, ctxOf(c));
  assert.equal(missing.ok, false);
});

test('添付の数：項目の持ち主の種類が listItem のものだけを数える（同じ id の別の持ち主・削除済みは数えない）', () => {
  const { s, ids, c } = addAll([{ listKind: 'shopping', tripId: 1, title: 'N' }]);
  const id = ids[0];
  const add = (st, owner, relPath) => Attachments.addAttachment(st, { tripId: 1, owner, kind: 'image', title: 'p', relPath, mime: 'image/jpeg', byteSize: 10 }, c).state;
  let st = add(s, { type: 'listItem', id }, 'attachments/l1.jpg');
  st = add(st, { type: 'event', id: 'ev1' }, 'attachments/e1.jpg');
  const sameId = (type, relPath) => ({ ...st.attachments[1], id: `att-${type}`, relPath, owner: { type, id } });
  st = { ...st, attachments: [...st.attachments, sameId('event', 'attachments/e2.jpg'), sameId('note', 'attachments/n1.jpg'), { ...st.attachments[0], id: 'att-other', relPath: 'attachments/l2.jpg', owner: { type: 'listItem', id: 'other' } }] };
  assert.equal(S.liveListAttachmentCount(st.attachments, id), 1);
  const dead = { ...st, attachments: st.attachments.map((a) => (a.owner.type === 'listItem' && a.owner.id === id ? { ...a, deletedAt: '2026-12-02T00:00:00.000Z' } : a)) };
  assert.equal(S.liveListAttachmentCount(dead.attachments, id), 0);
});

// ─── 編集の部品の出し分け ───────────────────────────────────────────────────────────────

test('編集の部品：見るだけは入力欄でなく文字・保存と削除は出ない／書ける時は入力欄・保存は変更があって通る時だけ・保存中は押せない', () => {
  const draft = { ...S.EMPTY_LIST_DRAFT, title: 'x' };
  const orig = { ...draft };
  const ctl = (over) => S.listFormControls({ mode: 'edit', kind: 'packing', editable: true, actions: ALL_PACKING, busy: false, draft, original: orig, ...over });
  const ro = ctl({ editable: false, actions: NONE });
  assert.deepEqual([ro.fieldsEditable, ro.asText, ro.showSave, ro.showDelete, ro.showCounters, ro.showQuantity, ro.showPackingFields, ro.showShoppingFields], [false, true, false, false, false, false, false, false]);
  assert.equal(ro.saveEnabled, false);
  assert.equal(ro.showMemo, false, '空のメモは見出しだけを残さない');
  assert.equal(ctl({ editable: false, actions: NONE, draft: { ...draft, memo: 'm' } }).showMemo, true);
  const rw = ctl({});
  assert.deepEqual([rw.fieldsEditable, rw.asText, rw.showSave, rw.showDelete, rw.showPackingFields, rw.showShoppingFields, rw.saveLabel], [true, false, true, true, true, false, 'common.save']);
  assert.equal(rw.saveEnabled, false, '変更が無い');
  assert.equal(ctl({ draft: { ...draft, title: 'y' } }).saveEnabled, true);
  assert.equal(ctl({ draft: { ...draft, title: 'y' }, busy: true }).saveEnabled, false, '保存中は押せない');
  assert.equal(ctl({ draft: { ...draft, title: '  ' } }).saveEnabled, false, '題名が空');
  assert.equal(ctl({ kind: 'shopping' }).showShoppingFields, true);
  const create = S.listFormControls({ mode: 'create', kind: 'shopping', editable: true, actions: ALL_SHOPPING, busy: false, draft, original: null });
  assert.deepEqual([create.showSave, create.showDelete, create.saveLabel, create.saveEnabled], [true, false, 'proplus.ui.add', true]);
  assert.equal(create.deleteEnabled, true);
  assert.equal(S.listFormControls({ mode: 'create', kind: 'shopping', editable: true, actions: ALL_SHOPPING, busy: true, draft, original: null }).deleteEnabled, false);
});

test('下書きの変更：触れない時（見るだけ・保存の結果が分からない間）は変えない', () => {
  const d = { ...S.EMPTY_LIST_DRAFT, title: 'a' };
  assert.deepEqual(S.applyListDraftPatch(d, { title: 'b' }, true), { ...d, title: 'b' });
  assert.equal(S.applyListDraftPatch(d, { title: 'b' }, false), d);
});

test('場所の選択：生きている場所だけ・名前の順。下書きの場所が候補に無ければ「指定しない」を選んだものとして出す', () => {
  const c = clock();
  const places = [
    { id: 'b', name: 'B', deletedAt: null }, { id: 'a', name: 'A', deletedAt: null }, { id: 'x', name: 'X', deletedAt: '2026-01-01T00:00:00.000Z' }, { id: 'e', name: '  ', deletedAt: null },
  ];
  assert.deepEqual(S.placeChoices(places), [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
  const ch = S.placeChoices(places);
  assert.equal(S.selectedPlaceChoice('a', ch), 'a');
  assert.equal(S.selectedPlaceChoice('x', ch), null);
  assert.equal(S.selectedPlaceChoice(null, ch), null);
  assert.equal(S.normalizePlaceId('x', places, 'shopping'), null);
  assert.equal(S.normalizePlaceId('a', places, 'shopping'), 'a');
  assert.equal(S.normalizePlaceId('a', places, 'packing'), null, '持ち物は場所を持たない');
  void c;
});

test('別の旅行の項目を開いた時：その旅行の名前を出す（引けなければ名前なし）。同じ旅行・日常の買い物は出さない。追加の旅行は開いた時に固定（メモと同じ関数）', () => {
  assert.equal(S.listOtherTripNotice({ formTripId: 1, activeTripId: 1, trips: [] }), null);
  assert.equal(S.listOtherTripNotice({ formTripId: null, activeTripId: 1, trips: [] }), null);
  assert.deepEqual(S.listOtherTripNotice({ formTripId: 2, activeTripId: 1, trips: [{ id: 2, name: '京都' }] }), { name: '京都' });
  assert.deepEqual(S.listOtherTripNotice({ formTripId: 2, activeTripId: 1, trips: [] }), { name: null });
  assert.deepEqual(S.listOtherTripNotice({ formTripId: 2, activeTripId: null, trips: [{ id: 2, name: ' ' }] }), { name: null });
  assert.equal(NS.pinOpenedTripId(null, 5), 5);
  assert.equal(NS.pinOpenedTripId(3, 5), 3, '開いた後に使用中の旅行が変わっても、別の旅行へ保存しない');
});

// ─── 「記録として保存」の導線（INV-16・D-18）：保存の画面を開くだけ。記録を作らない ─────────────────────

test('記録として保存：渡すのは名前（メモ）だけ。金額・数量・レート・場所・チェックの時刻・id は渡さない。買い物だけ・題名が空なら出さない・長い題名はメモの上限で切る', () => {
  const item = { listKind: 'shopping', title: '  お土産のパン  ', quantity: 3, id: 'x', placeId: 'pl1', checkedAt: '2026-12-01T00:00:00.000Z' };
  const h = S.buildRecordSaveHandoff(item);
  assert.deepEqual(h, { pathname: '/', params: { memo: 'お土産のパン' } });
  assert.deepEqual(Object.keys(h).sort(), ['params', 'pathname']);
  assert.deepEqual(Object.keys(h.params), ['memo'], '値は名前だけ');
  assert.equal(S.buildRecordSaveHandoff({ listKind: 'packing', title: 'x' }), null);
  assert.equal(S.buildRecordSaveHandoff({ listKind: 'shopping', title: '   ' }), null);
  const long = S.buildRecordSaveHandoff({ listKind: 'shopping', title: '😀'.repeat(MEMO_MAX_LENGTH + 20) });
  assert.equal(long.params.memo.length, MEMO_MAX_LENGTH, 'UTF-16 の長さで切る（メモの欄の maxLength と同じ。絵文字を割らない）');
  assert.equal(long.params.memo, '😀'.repeat(MEMO_MAX_LENGTH / 2));
  // 整えた結果に見える文字が無い題名は導線を出さない（方向の制御文字だけ・NUL だけ・幅の無い文字だけ）
  for (const title of [String.fromCharCode(0x202e), String.fromCharCode(0), String.fromCharCode(0x200b), ` ${String.fromCharCode(0x2060, 0xfeff)} `, String.fromCharCode(0xd800)]) {
    assert.equal(S.buildRecordSaveHandoff({ listKind: 'shopping', title }), null, JSON.stringify(title));
  }
  // 呼び出しは状態も入力も変えない
  const frozen = deepFreeze({ listKind: 'shopping', title: 't' });
  assert.deepEqual(S.buildRecordSaveHandoff(frozen), { pathname: '/', params: { memo: 't' } });
});

test('記録として保存は、記録・DB・為替・換算のコードに触れない（INV-16）：リストの core・画面は記録の保存・履歴・DB を import しない', () => {
  const files = ['src/lib/proplus/lists-screen-core.ts', 'src/lib/proplus/lists-ops-core.ts', 'src/app/proplus/lists.tsx', 'src/app/proplus/lists-edit.tsx', 'src/app/proplus/lists-copy.tsx'];
  for (const f of files) {
    const code = stripComments(fs.readFileSync(f, 'utf8'));
    const imports = [...code.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    for (const imp of imports) {
      assert.equal(/(^|\/)db(\/|$)|use-history|use-all-history|history-store|conversion|\/fx\/|settings-store|use-purchases/.test(imp), false, `${f}: ${imp}`);
    }
    assert.equal(/\b(addEntry|insertEntry|insertRecord|saveRecord|saveEntry|conversion_history|runAsync|execAsync|getAllAsync|useSQLiteContext)\b/.test(code), false, `${f}: 記録・DB に触れる名前`);
    assert.equal(/\b(amount|rate|price|currency)\b/i.test(code.replace(/proplus\.lists\.[\w.]+/g, '')), false, `${f}: 金額・レートの名前`);
  }
  const lists = stripComments(fs.readFileSync('src/app/proplus/lists.tsx', 'utf8'));
  // 保存の画面を開くのは openTab(internalHref(h)) の1か所だけ（下タブは 2 枚にしない）。渡すのは core が作った値（行き先は internalHref を通す：独立検品 P4b）
  assert.equal((lists.match(/\bopenTab\(/g) ?? []).length, 1);
  assert.equal((lists.match(/router\.navigate\(/g) ?? []).length, 0);
  assert.match(lists, /openTab\(internalHref\(h\)\)/);
  assert.match(lists, /openSave = \(h: RecordSaveHandoff\) =>/);
  // 旅行の名前を読む hook は、旅行の表だけを読む（記録を作らない）
  const names = stripComments(fs.readFileSync('src/hooks/use-all-trip-names.ts', 'utf8'));
  assert.equal(/\b(add|save|insert|update|delete|remove)\w*\(/.test(names.replace(/\bvalues\(/g, '')), false);
});

// ─── 前の旅行から写す ───────────────────────────────────────────────────────────────

test('写せる旅行：今の旅行以外で、生きている持ち物が1件以上ある旅行（終了した旅行も含む）。新しい旅行から。名前の無い旅行は出さない・読み込み前は「ありません」と言わない', () => {
  const { s, ids, c } = addAll([
    { listKind: 'packing', tripId: 1, title: 'now' }, { listKind: 'packing', tripId: 2, title: 'a' }, { listKind: 'packing', tripId: 2, title: 'b' },
    { listKind: 'packing', tripId: 3, title: 'c' }, { listKind: 'shopping', tripId: 4, title: 'shop' }, { listKind: 'packing', tripId: 5, title: 'noname' }, { listKind: 'packing', tripId: 6, title: 'gone' },
  ]);
  const st = Lists.deleteListItem(s, ids[6], c).state;
  const trips = [{ id: 1, name: '今' }, { id: 2, name: '京都' }, { id: 3, name: '大阪（終了）' }, { id: 4, name: '買い物だけ' }, { id: 5, name: ' ' }, { id: 6, name: '消えた' }, { id: 7, name: '空' }];
  assert.deepEqual(S.copySources({ state: st, toTripId: 1, trips }), [{ tripId: 3, name: '大阪（終了）', count: 1, alreadyCopied: 0 }, { tripId: 2, name: '京都', count: 2, alreadyCopied: 0 }]);
  assert.deepEqual(S.buildCopyView({ state: st, toTripId: 1, trips: [] }), { loaded: false, failed: false, sources: [], empty: false }, '読み込み前は「ありません」と言わない');
  assert.deepEqual(S.buildCopyView({ state: st, toTripId: 1, trips: [{ id: 1, name: '今' }] }), { loaded: true, failed: false, sources: [], empty: true });
  assert.equal(S.buildCopyView({ state: st, toTripId: 1, trips }).empty, false);
  assert.equal(S.canPickCopySource(true, false), true);
  assert.equal(S.canPickCopySource(false, false), false);
  assert.equal(S.canPickCopySource(true, true), false);
});

test('写す画面の読み取りの状態：読み込み中は「ありません」と言わない・読めなかった時は failed（読み込み中のまま止めない）・読めたら写せる旅行を出す', () => {
  const { s } = addAll([{ listKind: 'packing', tripId: 2, title: 'a' }]);
  const trips = [{ id: 1, name: '今' }, { id: 2, name: '京都' }];
  assert.deepEqual(S.buildCopyView({ state: s, toTripId: 1, trips: [], status: 'loading' }), { loaded: false, failed: false, sources: [], empty: false });
  assert.deepEqual(S.buildCopyView({ state: s, toTripId: 1, trips: [], status: 'failed' }), { loaded: false, failed: true, sources: [], empty: false }, '読めなかった：「ありません」とも「読み込み中」とも言わない');
  assert.deepEqual(S.buildCopyView({ state: s, toTripId: 1, trips: [], status: 'idle' }), { loaded: false, failed: false, sources: [], empty: false });
  const ready = S.buildCopyView({ state: s, toTripId: 1, trips, status: 'ready' });
  assert.equal(ready.loaded, true);
  assert.equal(ready.failed, false);
  assert.deepEqual(ready.sources.map((x) => x.tripId), [2]);
  // 読み込めたが（今の旅行しか無く）写せる旅行が無い
  assert.deepEqual(S.buildCopyView({ state: s, toTripId: 1, trips: [{ id: 1, name: '今' }], status: 'ready' }), { loaded: true, failed: false, sources: [], empty: true });
});

test('写し済みの件数：元の旅行の持ち物のうち、今の旅行にすでに写してあるもの（sourceItemId が元を指す生きている項目）。知らせるだけで、防がない（写す操作は変わらない）', () => {
  const { s, ids, c } = addAll([
    { listKind: 'packing', tripId: 2, title: 'a' }, { listKind: 'packing', tripId: 2, title: 'b' }, { listKind: 'packing', tripId: 2, title: 'c' }, { listKind: 'packing', tripId: 3, title: 'other' },
  ]);
  const names = [{ id: 1, name: '今' }, { id: 2, name: '京都' }, { id: 3, name: '大阪' }];
  const view0 = S.buildCopyView({ state: s, toTripId: 1, trips: names, status: 'ready' });
  assert.deepEqual(view0.sources.map((x) => [x.tripId, x.count, x.alreadyCopied]), [[3, 1, 0], [2, 3, 0]], '初めてなら 0');
  // 1回写す → 3件とも写し済み
  const once = O.buildCopyPackingOp({ fromTripId: 2, toTripId: 1 })(s, ctxOf(c));
  assert.equal(once.ok, true);
  assert.deepEqual(S.copySources({ state: once.state, toTripId: 1, trips: names }).map((x) => [x.tripId, x.count, x.alreadyCopied]), [[3, 1, 0], [2, 3, 3]], '別の旅行は 0・写した旅行は 3');
  assert.equal(S.alreadyCopiedCount(once.state, 2, 1), 3);
  assert.equal(S.alreadyCopiedCount(once.state, 3, 1), 0);
  // 防がない：2回目も写せる（同じ項目が重なる）
  const twice = O.buildCopyPackingOp({ fromTripId: 2, toTripId: 1 })(once.state, ctxOf(c));
  assert.equal(twice.ok, true);
  assert.equal(twice.state.listItems.filter((i) => i.tripId === 1 && i.deletedAt === null).length, 6);
  assert.equal(S.alreadyCopiedCount(twice.state, 2, 1), 3, '重なっても元の件数を超えない（元の項目ごとに数える）');
  // 写した項目を1つ削除（論理削除）すると、その分は写し済みに数えない
  const copied = once.state.listItems.filter((i) => i.tripId === 1 && i.sourceItemId === ids[0]);
  const afterDelete = Lists.deleteListItem(once.state, copied[0].id, c).state;
  assert.equal(S.alreadyCopiedCount(afterDelete, 2, 1), 2);
  // 元の項目を削除すると、元の旅行の件数からも外れる
  const srcGone = Lists.deleteListItem(once.state, ids[1], c).state;
  assert.equal(S.alreadyCopiedCount(srcGone, 2, 1), 2);
  assert.equal(S.copySources({ state: srcGone, toTripId: 1, trips: names }).find((x) => x.tripId === 2).count, 2);
  // 逆向き（今の旅行から元の旅行へ写し済みを数えない）
  assert.equal(S.alreadyCopiedCount(once.state, 1, 2), 0);
  // 確認の文：写し済みが無ければ今までの文・あれば件数つきの文（補間の値も同じ）
  const plain = S.copyConfirmMessage({ tripId: 2, name: '京都', count: 3, alreadyCopied: 0 });
  assert.deepEqual(plain, { key: 'proplus.lists.copy.confirm.body', params: { name: '京都', count: 3 } });
  const known = S.copyConfirmMessage({ tripId: 2, name: '京都', count: 3, alreadyCopied: 2 });
  assert.deepEqual(known, { key: 'proplus.lists.copy.confirm.bodyAlready', params: { name: '京都', count: 3, already: 2 } });
  assert.equal(tJa(known.key, known.params), '「京都」の持ち物3件を、今の旅行へ追加します。写し済み：2件（もう一度追加されます）。');
  // 13言語に文がある（写し済み件数の補間を持つ）
  for (const lang of APP_LANGUAGES) {
    const v = DICTIONARIES[lang]['proplus.lists.copy.confirm.bodyAlready'];
    assert.ok(v !== undefined, lang);
    const text = typeof v === 'string' ? v : Object.values(v).join('\n');
    for (const name of ['name', 'count', 'already']) assert.ok(text.includes(`{${name}}`), `${lang}: {${name}}`);
    assert.ok(DICTIONARIES[lang]['proplus.lists.copy.loadFailed'], `${lang}: 読めなかった時の文`);
  }
});

test('写す操作：元は変わらず、今の旅行へ新しい項目（チェックは外れ・場所は写さない）が増える。元の旅行が無ければ理由つきで失敗', () => {
  const { s, ids, c } = addAll([
    { listKind: 'packing', tripId: 2, title: 'a', category: 'clothes', phase: 'before_departure', quantity: 2 }, { listKind: 'packing', tripId: 2, title: 'b' },
  ]);
  const st = Lists.setListItemChecked(s, ids[0], true, c).state;
  const r = O.buildCopyPackingOp({ fromTripId: 2, toTripId: 1 })(st, ctxOf(c));
  assert.equal(r.ok, true);
  const mine = S.buildListsView({ state: r.state, list: 'packing', tripId: 1, actions: ALL_PACKING }).items.map((i) => i.row.item);
  assert.deepEqual(mine.map((i) => [i.title, i.checked, i.category, i.phase, i.quantity]), [['a', false, 'clothes', 'before_departure', 2], ['b', false, null, null, null]]);
  assert.ok(mine.every((i) => i.tripId === 1 && i.placeId === null));
  assert.deepEqual(r.state.listItems.filter((i) => i.tripId === 2), st.listItems.filter((i) => i.tripId === 2), '元の旅行の持ち物は変わらない');
  const bad = O.buildCopyPackingOp({ fromTripId: 2, toTripId: 2 })(st, ctxOf(c));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length > 0 && bad.errors.every((e) => typeof e === 'string' && e !== ''));
});

// ─── 本物の engine で：削除の保存の失敗・保存の結果が分からない間・二重の保存・書き込みの結び目 ───────────────

const L = C.makeNativeLayout('file:///doc/');
const MAIN = L.v2.main;

function mkEngine(env) {
  let n = 0;
  return E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
}

function editStateOf(engine, itemId, deleting, over = {}) {
  const st = engine.getState();
  return S.resolveListEdit({
    access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, list: null, scope: 'trip', tripId: 1, itemId, items: st.data.listItems, deleting, ...over,
  });
}

function flowDeps(over = {}) {
  const seen = { errors: [], log: [], busy: [] };
  const deps = {
    gate: F.createBusyGate(),
    deferral: F.createLeaveDeferral(),
    isFocused: () => true,
    fallbackError: tJa('proplus.error.saveFailed'),
    unavailableError: tJa('proplus.error.tripGone'),
    leaveOnSuccess: true,
    onBusy: (b) => seen.busy.push(b),
    onErrors: (e) => { seen.errors = e; },
    onLeave: () => seen.log.push('leave'),
    onStay: () => seen.log.push('stay'),
    ...over,
  };
  return { deps, seen };
}

async function ready() {
  const env = createFakeEnv();
  const engine = mkEngine(env);
  await engine.load();
  engine.setAccess('full');
  return { env, engine };
}

const save = (engine, over) => engine.apply(O.buildSaveListOp({ itemId: null, kind: 'packing', tripId: 1, draft: { ...S.EMPTY_LIST_DRAFT, title: 'X' }, places: [], ...over }));

test('削除の保存が失敗すると、項目は一度「無い」状態になって戻る。deleting を保てばフォームは畳まれず、失敗の理由が画面に残る（メモの中①と同じ）', async () => {
  for (const op of ['remove', 'update']) {
    const { env, engine } = await ready();
    const id = (await save(engine, {})).value.id;
    const plain = [];
    const held = [];
    engine.subscribe(() => { plain.push(editStateOf(engine, id, false).kind); held.push(editStateOf(engine, id, true)); });
    env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
    const { deps, seen } = flowDeps();
    const run = op === 'remove'
      ? () => engine.apply(O.buildRemoveListOp(id))
      : () => save(engine, { itemId: id, draft: { ...S.EMPTY_LIST_DRAFT, title: 'B' } });
    assert.equal(await F.runApplyFlow({ ...deps, apply: run }), 'failed', op);
    assert.deepEqual(seen.errors, [tJa('proplus.error.saveFailed')], '理由が残る');
    assert.deepEqual(seen.log, ['stay'], '戻らない・フォームは残る');
    assert.equal(engine.getState().data.listItems.find((i) => i.id === id).deletedAt, null, '状態は戻っている');
    if (op === 'remove') assert.ok(plain.includes('notFound'), '再現：保てないと、保存の途中で「見つかりません」になる');
    assert.ok(held.length > 0 && held.every((h) => h.kind === 'form' && h.mode === 'edit' && h.editable), `${op}: deleting を保てば、保存の間も戻った後もフォーム`);
  }
});

test('削除が成功すれば戻る（前面にある時だけ）。成功した後は deleting を戻さない', async () => {
  const { engine } = await ready();
  const id = (await save(engine, {})).value.id;
  const { deps, seen } = flowDeps();
  assert.equal(await F.runApplyFlow({ ...deps, apply: () => engine.apply(O.buildRemoveListOp(id)) }), 'leave');
  assert.deepEqual(seen.log, ['leave']);
  assert.equal(editStateOf(engine, id, true).kind, 'form');
  const id2 = (await save(engine, { draft: { ...S.EMPTY_LIST_DRAFT, title: 'B' } })).value.id;
  const b = flowDeps({ isFocused: () => false });
  assert.equal(await F.runApplyFlow({ ...b.deps, apply: () => engine.apply(O.buildRemoveListOp(id2)) }), 'none');
  assert.deepEqual(b.seen.log, []);
  // 前面に来た時に戻る
  const calls = [];
  assert.equal(b.deps.deferral.resume({ leave: () => calls.push('leave'), release: () => calls.push('release') }), 'left');
  assert.deepEqual(calls, ['leave']);
});

test('チェック・並べ替えの失敗は成功に見えない：理由が残り、状態は元のまま', async () => {
  const { env, engine } = await ready();
  const a = (await save(engine, { draft: { ...S.EMPTY_LIST_DRAFT, title: 'a' } })).value.id;
  const b = (await save(engine, { draft: { ...S.EMPTY_LIST_DRAFT, title: 'b' } })).value.id;
  for (const mk of [() => O.buildCheckOp(engine.getState().data.listItems[0]), () => O.buildMoveListOp({ id: b, afterId: null })]) {
    env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
    const { deps, seen } = flowDeps({ leaveOnSuccess: false });
    assert.equal(await F.runApplyFlow({ ...deps, apply: () => engine.apply(mk()) }), 'failed');
    assert.deepEqual(seen.errors, [tJa('proplus.error.saveFailed')]);
  }
  const items = engine.getState().data.listItems;
  assert.deepEqual(items.map((i) => [i.id, i.checked]), [[a, false], [b, false]]);
  assert.deepEqual(titles(S.buildListsView({ state: engine.getState().data, list: 'packing', tripId: 1, actions: ALL_PACKING })), ['a', 'b']);
});

test('保存の結果が分からない時（saveUnknown）：書き込みを止め、画面は書けない見せ方になる。追加の画面は理由の案内だけ。止めた後の操作は理由つきで失敗し、戻らない', async () => {
  const { env, engine } = await ready();
  const id = (await save(engine, {})).value.id;
  env.ctl.failRead.add(MAIN);
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  const first = flowDeps();
  assert.equal(await F.runApplyFlow({ ...first.deps, apply: () => engine.apply(O.buildCheckOp(engine.getState().data.listItems[0])) }), 'failed');
  assert.equal(engine.getState().saveUnknown, true);
  const st = engine.getState();
  const screen = S.resolveListsScreen({ access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, list: 'packing', scope: 'trip', activeTripId: 1 });
  assert.equal(screen.kind, 'ready');
  assert.equal(screen.editable, false);
  assert.equal(screen.notice, 'saveUnknown');
  assert.deepEqual(screen.actions, NONE);
  assert.equal(S.buildListsView({ state: st.data, list: 'packing', tripId: 1, actions: screen.actions }).items.length, 1, '中身は読める');
  assert.deepEqual(editStateOf(engine, null, false, { list: 'packing' }), { kind: 'writeBlocked', notice: 'saveUnknown' });
  assert.deepEqual(S.resolveListCopy({ access: st.access, loadStatus: st.loadStatus, deleteIncomplete: false, saveUnknown: true, activeTripId: 1 }), { kind: 'writeBlocked', notice: 'saveUnknown' });
  const e = editStateOf(engine, id, false);
  assert.equal(e.kind, 'form');
  assert.equal(e.editable, false);
  assert.equal(e.notice, 'saveUnknown');
  assert.equal(S.LISTS_WRITE_NOTICE_KEYS.saveUnknown, 'proplus.notes.saveUnknown');
  // 止めた後に押されても（古い画面から）書き込まれず、理由が出る
  env.ctl.failRead.clear();
  const muts = env.ctl.mut;
  const second = flowDeps();
  assert.equal(await F.runApplyFlow({ ...second.deps, apply: () => engine.apply(O.buildRemoveListOp(id)) }), 'failed');
  assert.equal(env.ctl.mut, muts, '書き込みは起きない');
  assert.ok(second.seen.errors.length > 0 && second.seen.log.every((l) => l !== 'leave'));
  await engine.load();
  assert.equal(engine.getState().saveUnknown, false);
});

test('保存・チェックの連打は1回だけ（同じ門を通る2回目は apply を呼ばない）。門が無ければ2件になる（再現）', async () => {
  const { engine } = await ready();
  const gate = F.createBusyGate();
  const op = () => save(engine, {});
  const mk = () => flowDeps({ gate, apply: op }).deps;
  const results = await Promise.all([F.runApplyFlow(mk()), F.runApplyFlow(mk()), F.runApplyFlow(mk())]);
  assert.deepEqual(results, ['leave', 'busy', 'busy']);
  assert.equal(engine.getState().data.listItems.filter((n) => n.deletedAt === null).length, 1);
  const bare = await Promise.all([op(), op()]);
  assert.deepEqual(bare.map((r) => r.ok), [true, true]);
  assert.equal(engine.getState().data.listItems.filter((n) => n.deletedAt === null).length, 3);
});

test('前の旅行から写すの連打も1回だけ。写す先の旅行が保存の前に消えていれば、保存せず理由を出して残る（precheck）', async () => {
  const { engine } = await ready();
  for (const title of ['a', 'b']) await save(engine, { tripId: 2, draft: { ...S.EMPTY_LIST_DRAFT, title } });
  const gate = F.createBusyGate();
  const mk = () => flowDeps({ gate, apply: () => engine.apply(O.buildCopyPackingOp({ fromTripId: 2, toTripId: 1 })) }).deps;
  assert.deepEqual(await Promise.all([F.runApplyFlow(mk()), F.runApplyFlow(mk())]), ['leave', 'busy']);
  assert.equal(engine.getState().data.listItems.filter((i) => i.tripId === 1).length, 2, '2回目は写さない');
  const gone = flowDeps({ precheck: async () => false, apply: () => engine.apply(O.buildCopyPackingOp({ fromTripId: 2, toTripId: 1 })) });
  assert.equal(await F.runApplyFlow(gone.deps), 'failed');
  assert.deepEqual(gone.seen.errors, [tJa('proplus.error.tripGone')]);
  assert.equal(engine.getState().data.listItems.filter((i) => i.tripId === 1).length, 2, '消えた旅行へ保存しない');
});

test('見るだけ・案内の権限では、store の入口が書き込みを断る（画面の出し分けが漏れても書けない）', async () => {
  const env = createFakeEnv();
  const engine = mkEngine(env);
  await engine.load();
  engine.setAccess('read_only');
  const r = await save(engine, {});
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, [tJa('proplus.error.readOnly')]);
  assert.equal(engine.getState().data.listItems.length, 0);
});

test('入力を書き換えない：画面の入力の組み立て・一覧の見せ方は凍らせた状態でも動く', () => {
  const { s, ids, c } = addAll([{ listKind: 'packing', tripId: 1, title: 'a' }, { listKind: 'packing', tripId: 1, title: 'b' }, { listKind: 'packing', tripId: 2, title: 'z' }]);
  const frozen = deepFreeze(JSON.parse(JSON.stringify(s)));
  const view = S.buildListsView({ state: frozen, list: 'packing', tripId: 1, actions: ALL_PACKING });
  O.buildCheckOp(view.items[0].row.item)(frozen, ctxOf(c));
  O.buildMoveListOp(view.items[1].up)(frozen, ctxOf(c));
  O.buildSaveListOp({ itemId: null, kind: 'packing', tripId: 1, draft: { ...S.EMPTY_LIST_DRAFT, title: 'n' }, places: frozen.places })(frozen, ctxOf(c));
  O.buildCopyPackingOp({ fromTripId: 2, toTripId: 1 })(frozen, ctxOf(c));
  O.buildRemoveListOp(ids[0])(frozen, ctxOf(c));
  S.buildCopyView({ state: frozen, toTripId: 1, trips: [{ id: 2, name: 'x' }] });
  void V2;
});

// ─── 辞書 ─────────────────────────────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(rel, 'utf8');
const SOURCES = ['src/lib/proplus/lists-screen-core.ts', 'src/lib/proplus/lists-ops-core.ts', 'src/app/proplus/lists.tsx', 'src/app/proplus/lists-edit.tsx', 'src/app/proplus/lists-copy.tsx', 'src/app/proplus/_layout.tsx', 'src/app/proplus/index.tsx', 'src/hooks/use-apply-flow.ts'];

test('辞書：リストの画面が使う proplus.lists.* と proplus.error.tripGone は13言語にあり、補間名が ja と同じ・複数形の形が言語に合う', () => {
  const keys = new Set();
  for (const f of SOURCES) for (const m of stripComments(read(f)).matchAll(/'(proplus\.lists\.[\w.]+|proplus\.error\.tripGone)'/g)) keys.add(m[1]);
  assert.ok(keys.size >= 70, `キーの数：${keys.size}`);
  const textOf = (v) => (typeof v === 'string' ? v : v.other);
  const ONLY_OTHER = new Set(['ja', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'id']);
  for (const key of keys) {
    const base = DICTIONARIES.ja[key];
    assert.ok(base !== undefined, `ja ${key}`);
    for (const lang of APP_LANGUAGES) {
      const v = DICTIONARIES[lang][key];
      assert.ok(v !== undefined, `${lang} ${key}`);
      assert.equal(typeof v, typeof base, `${lang} ${key}: 形`);
      assert.deepEqual([...placeholdersOf(textOf(v))].sort(), [...placeholdersOf(textOf(base))].sort(), `${lang} ${key}`);
      if (typeof v !== 'string') assert.equal(Object.keys(v).includes('one'), !ONLY_OTHER.has(lang), `${lang} ${key}: 複数形の欄`);
    }
  }
  // 読み上げ・補間
  assert.equal(tJa('proplus.lists.a11y.up', { title: '歯ブラシ' }), '歯ブラシ を上へ');
  assert.equal(tJa('proplus.lists.copy.confirm.body', { name: '京都', count: 3 }), '「京都」の持ち物3件を、今の旅行へ追加します。');
  // 記録として保存の文言が、書けるか・導線の意味を言い間違えない（保存の画面を開くだけ）
  for (const lang of APP_LANGUAGES) assert.notEqual(DICTIONARIES[lang]['proplus.lists.action.handoff'], '', lang);
});

test('辞書：ja の書きぶり（句点・指定なしの語）と、持ち物・買い物リストの名前が言語ごとに違う（英語のままにしない言語）', () => {
  const D = DICTIONARIES;
  assert.equal(D.ja['proplus.lists.packing.title'], '持ち物リスト');
  assert.equal(D.ja['proplus.lists.shopping.title'], '買い物リスト');
  assert.equal(D.ja['proplus.lists.action.handoff'], '記録として保存');
  for (const lang of APP_LANGUAGES.filter((l) => l !== 'en')) {
    assert.notEqual(D[lang]['proplus.lists.packing.title'], D.en['proplus.lists.packing.title'], lang);
    assert.notEqual(D[lang]['proplus.lists.shopping.title'], D.en['proplus.lists.shopping.title'], lang);
  }
});

// ─── 画面の静的な決まり（一般の規則は proplus-screens-static.test.mjs。ここはリストの画面に固有の結線） ─────────────

test('静的：リストの3画面は対象に入り、一般の規則（access・store・apply・data・結果・離れる動き・操作の入力・下書き・保存の入口）を守る', () => {
  const paths = flowScreenPaths();
  for (const p of ['src/app/proplus/lists.tsx', 'src/app/proplus/lists-edit.tsx', 'src/app/proplus/lists-copy.tsx']) {
    assert.ok(paths.includes(p), p);
    assert.deepEqual(proplusScreenViolations(stripComments(read(p))), [], p);
  }
});

test('静的：リストの画面は状態・出し分け・保存の入力を純粋関数に任せ、操作を直接組まない', () => {
  const list = stripComments(read('src/app/proplus/lists.tsx'));
  const edit = stripComments(read('src/app/proplus/lists-edit.tsx'));
  const copy = stripComments(read('src/app/proplus/lists-copy.tsx'));
  for (const [name, src] of [['lists', list], ['lists-edit', edit], ['lists-copy', copy]]) {
    assert.equal(/\blistOps\b/.test(src), false, `${name}: listOps を直接使わず build*Op を通す`);
    assert.equal(/\b(planListMove|normalizePlaceId|moveListItem|updateListItem|addListItem|setListItemChecked|copyPackingFromTrip|deleteListItem)\b/.test(src), false, `${name}: 計画・正規化・操作は core`);
    assert.equal(/\[busy, setBusy\]/.test(src), false, `${name}: 二重の押下は useApplyFlow の門`);
  }
  // H-X25 5-B（B3a）：一覧に出す旅行は `listTripId`（経路の引数の旅行が先・無ければ使用中の旅行）。開いた旅行の読み込みの門（`opened.gate`）と案内の種類（`opened.banner`：終了した旅行では写す・使用中と違う旅行では記録として保存を出さない）も渡す
  assert.match(list, /resolveListsScreen\(\{ access, loadStatus, deleteIncomplete, saveUnknown, list, scope, tripId: listTripId, openedGate: opened\.gate, openedBanner: opened\.banner \}\)/);
  assert.match(list, /buildListsView\(\{ state: data, list: screen\.list, tripId: screen\.tripId, actions: screen\.actions \}\)/);
  assert.match(edit, /resolveListEdit\(\{[^}]*\bitems: data\.listItems, deleting: flow\.deleting,\s*\}\)/, 'deleting は flow の値');
  assert.match(edit, /flow=\{flow\}/);
  assert.match(edit, /flow\.run\(buildSaveListOp\(\{ itemId, kind: list, tripId, draft, places: data\.places \}\), \{ leaveOnSuccess: true, requireTripId: mode === 'create' \? tripId : null \}\)/);
  assert.match(edit, /flow\.run\(buildRemoveListOp\(itemId\), \{ leaveOnSuccess: true, intent: 'delete' \}\)/);
  assert.match(edit, /applyListDraftPatch\(d, patch, controls\.fieldsEditable\)/);
  assert.match(copy, /flow\.run\(buildCopyPackingOp\(\{ fromTripId: source\.tripId, toTripId: tripId \}\), \{ leaveOnSuccess: true, requireTripId: tripId \}\)/);
  assert.match(copy, /resolveListCopy\(\{ access, loadStatus, deleteIncomplete, saveUnknown, activeTripId: openedTripId, openedGate: opened\.gate, openedBanner: opened\.banner \}\)/);
  // 追加の旅行は開いた時に固定
  assert.match(edit, /tripId: openedTripId/);
  // H-X25 5-B：固定の関数に経路の旅行（route）を渡す形になった。固定し直しは `pinnedTripId`。
  // B2a：リストの編集は経路の引数 tripId を読む形（`settleOpenedPin`。固定は経路の引数と組）へ移った。旧い期待（`pinOpenedTripId(openedTripId, activeTripId, route)`）は、保存先が今の描画の固定になったので直した
  // （意味は同じ：追加は開いた時の旅行へ保存する・経路の旅行が先）。B3a で、リストを写す画面も同じ形（`settleOpenedPin`）へ移った（旧い期待 `pinOpenedTripId(...)` は、写す先が今の描画の固定になったので直した）
  assert.match(edit, /const route = parseRouteTripId\(tripParam\);/);
  assert.match(edit, /const openedTripId = settledPin\.tripId;/);
  assert.match(copy, /const route = parseRouteTripId\(tripParam\);/);
  assert.match(copy, /const openedTripId = settledPin\.tripId;/);
  // 一覧：追加・行を開く・写す・保存の画面を開くは連打の門を通す
  assert.match(list, /createTapGate\(Date\.now\)/);
  assert.equal((list.match(/tapGate\.current\.tap\(\)/g) ?? []).length, 4, '追加・行・写す・記録として保存');
  // 見るだけは選んでコピーできる文字・入力欄の読み上げ・小さなボタンの読み上げと押せる範囲
  assert.match(edit, /selectable/);
  assert.equal((edit.match(/<ThemedText selectable/g) ?? []).length >= 2, true, '題名・内容・メモ');
  assert.equal((edit.match(/accessibilityLabel=\{t\('proplus\.lists\.field\.(title|quantity|category|memo)'\)\}/g) ?? []).length >= 4, true, '入力欄の読み上げ');
  assert.equal((list.match(/hitSlop=\{LIST_ACTION_HIT_SLOP\}/g) ?? []).length, 4, 'チェック・上へ・下へ・記録として保存');
  assert.match(list, /accessibilityLabel=\{t\(check\.a11y, \{ title: row\.item\.title \}\)\}/);
  assert.match(list, /accessibilityLabel=\{t\('proplus\.lists\.a11y\.up', \{ title: row\.item\.title \}\)\}/);
  assert.match(list, /accessibilityLabel=\{t\('proplus\.lists\.a11y\.down', \{ title: row\.item\.title \}\)\}/);
  assert.match(list, /accessibilityLabel=\{t\('proplus\.lists\.a11y\.handoff', \{ title: row\.item\.title \}\)\}/);
  // 行の操作は view の結果（null なら出さない）をそのまま結ぶ
  assert.match(list, /\{check !== null && \(/);
  assert.match(list, /\{up !== null && \(/);
  assert.match(list, /\{down !== null && \(/);
  assert.match(list, /\{handoff !== null && \(/);
  assert.match(list, /\{view\.showAdd && <PrimaryButton/);
  assert.match(list, /\{view\.showCopy && <SecondaryButton/);
  // 保存の画面を開く導線は core が作った値だけ・導線の出し分けは core（買い物のチェック済み）
  assert.match(list, /onPress=\{\(\) => openSave\(handoff\)\}/);
  // 削除は確認を経る。確認の文は添付があれば件数つき
  assert.match(edit, /Alert\.alert\(/);
  assert.match(edit, /attached > 0 \? t\('proplus\.lists\.delete\.bodyAttachments', \{ count: attached \}\) : t\('proplus\.lists\.delete\.body'\)/);
  assert.match(copy, /Alert\.alert\(/);
  assert.match(copy, /\{ text: t\('common\.cancel'\), style: 'cancel' \}/);
  // 日本語の直書きを画面に書かない
  for (const [name, src] of [['lists', list], ['lists-edit', edit], ['lists-copy', copy]]) assert.equal(/[぀-ヿ一-鿿]/.test(src), false, `${name}: 日本語の直書き`);
});

test('静的：入口（_layout・index）と型：3画面の Stack.Screen・まとめの行。既存の場所・予定の画面は変えていない', () => {
  const layout = stripComments(read('src/app/proplus/_layout.tsx'));
  for (const name of ['lists', 'lists-edit', 'lists-copy']) assert.match(layout, new RegExp(`name="${name}"`));
  const index = stripComments(read('src/app/proplus/index.tsx'));
  assert.match(index, /countLiveListItems\(shown, 'packing'\)/);
  assert.match(index, /countLiveListItems\(shown, 'shopping'\)/);
  assert.match(index, /router\.push\(\{ pathname: '\/proplus\/lists', params: \{ kind: 'packing' \} \}\)/);
  assert.match(index, /router\.push\(\{ pathname: '\/proplus\/lists', params: \{ kind: 'shopping' \} \}\)/);
  // 既存の画面（場所・予定・地図・予定表）は Chip に新しい props を渡していない
  for (const f of ['places.tsx', 'place-edit.tsx', 'events.tsx', 'event-edit.tsx', 'schedule.tsx']) {
    const p = `src/app/proplus/${f}`;
    if (!fs.existsSync(p)) continue;
    // 期待の変更の理由（H-X56 の検品）：予定の編集の**終了側**のチップ（この端末・前の予定）だけは、開始側と聞き分けられるように読み上げの名前を付けた。その行だけを除いて、今まで通り
    const rest = read(p).split('\n').filter((line) => !(f === 'event-edit.tsx' && line.includes('selected={draft.endsTz === ') && line.includes('accessibilityLabel={joinSubParts('))).join('\n');
    assert.equal(/<Chip[^>]*\b(accessibilityLabel|hitSlop)=/.test(rest), false, f);
  }
});

// ─── 小さなボタンの押せる範囲・持ち物の分類の対応（独立に書いた表） ───────────────────────────────

test('押せる範囲：見た目の約31ptに広げる量を足して44pt以上（縦）。横も負にならない', () => {
  const h = S.LIST_ACTION_HIT_SLOP;
  assert.ok(31 + h.top + h.bottom >= 44, '縦');
  assert.ok(h.left >= 0 && h.right >= 0);
});

test('持ち物の分類：固定の6種が、それぞれ決まった辞書のキーに対応づく（取り違えない）。知らない分類・買い物の分類は自由な文字のまま', () => {
  const want = {
    clothes: 'proplus.lists.category.clothes', documents: 'proplus.lists.category.documents', electronics: 'proplus.lists.category.electronics',
    toiletries: 'proplus.lists.category.toiletries', medicine: 'proplus.lists.category.medicine', other: 'proplus.lists.category.other',
  };
  assert.deepEqual({ ...S.PACKING_CATEGORY_KEYS }, want);
  assert.deepEqual({ ...S.PACKING_PHASE_KEYS }, { before_departure: 'proplus.lists.phase.before_departure', before_return: 'proplus.lists.phase.before_return' });
  const c = clock();
  let { s } = seeded(c);
  for (const category of Object.keys(want)) {
    const r = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: category, category }, c);
    s = r.state;
  }
  const rows = S.buildListsView({ state: s, list: 'packing', tripId: 1, actions: ALL_PACKING }).items;
  for (const row of rows) assert.deepEqual(row.row.parts, [{ key: want[row.row.item.category] }], row.row.item.category);
  // 辞書の文言：6種は ja で互いに違う（取り違えが見える）
  const labels = Object.values(want).map((k) => tJa(k));
  assert.equal(new Set(labels).size, 6);
  const shop = Lists.addListItem(s, { listKind: 'shopping', tripId: 1, title: 'x', category: 'clothes' }, c);
  const sv = S.buildListsView({ state: shop.state, list: 'shopping', tripId: 1, actions: ALL_SHOPPING });
  assert.deepEqual(sv.items[0].row.parts, [{ text: 'clothes' }], '買い物の分類は自由な文字（辞書で引かない）');
});
