/**
 * PP-08 横断検索（W-18。設計書 §5-6・§6-2・§8-1 の W-18 の行）の純粋な部分：
 *   - 検索の本体 `searchProPlus`：NFKC（全角英数・合成済みと分解の濁点・`㌔` のような互換文字・半角カナ・大文字小文字）・対象の欄・削除済みを出さない・
 *     全部の旅行を横断・各 50 件と「ほか n 件」・空の語は「語を入れてください」
 *   - 画面の状態 `resolveSearchScreen`：`read_only` で検索できる・`upsell` で出ない・読み込み中・読めない・保存の結果が分からない間
 *   - 結果のまとめ `buildSearchView`：旅行の名前（その行の旅行だけ）・日常・行き先の表（取り違えない）・押せない行
 *   - 古い結果を捨てる門 `createLatestGate`・`resolveHistorySearch`・`pickSearchTerm`・`shouldSearchHistory`
 *   - 抜粋 `buildExcerpt`：正規化で長さが変わる文字の後ろでも、一致した所の前後が出る
 *   - 辞書（13言語）
 * 期待の表はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Limits, V2 } from './proplus-v2-fixtures.mjs';

const Q = await import('./proplus-search-core.ts');
const S = await import('./search-screen-core.ts');
const { formatEventTimeLocal } = await import('../../utils/locale-date-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, placeholdersOf, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DAKU = 'が'; // か＋結合の濁点（分解した「が」）
const NAMES = { status: 'ready', trips: [{ id: 1, name: 'Paris' }, { id: 2, name: 'Rome' }, { id: 3, name: '終了した旅行' }] };
const NO_HISTORY = S.HISTORY_IDLE;

// ─── 行の作り方（検証を通さず、必要な欄だけを指定する） ───────────────────────────────

const T0 = '2026-12-01T00:00:00.000Z';
const base = (id, over = {}) => ({ id, createdAt: T0, updatedAt: T0, deletedAt: null, ...over });
const place = (id, name, memo = '', tripId = 1, over = {}) => base(id, { name, lat: null, lng: null, coordSource: null, applePlaceId: null, memo, tripId, ...over });
const event = (id, title, memo = '', tripId = 1, over = {}) => base(id, { tripId, kind: 'meal', title, startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo, ...over });
const note = (id, title, body = '', tripId = 1, over = {}) => base(id, { tripId, eventId: null, title, body, pinned: false, sortKey: 0, ...over });
const item = (id, title, memo = '', tripId = 1, listKind = 'packing', over = {}) => base(id, { listKind, tripId, title, quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo, sortKey: 0, sourceItemId: null, ...over });
const reminder = (id, title, tripId = 1, over = {}) => base(id, { tripId, target: { type: 'none' }, title, trigger: { kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'UTC' }, enabled: true, doneAt: null, ...over });
const attach = (id, title, url = null, tripId = 1, over = {}) => base(id, { tripId, owner: { type: 'trip' }, kind: url === null ? 'file' : 'url', title, relPath: url === null ? `attachments/${id}.pdf` : null, url, mime: null, byteSize: null, ...over });
const stateOf = (parts = {}) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, ...parts });

const viewOf = (state, term, over = {}) => S.buildSearchView({ state, term, names: NAMES, history: NO_HISTORY, ...over });
const groupOf = (view, kind) => view.groups.find((g) => g.kind === kind);

// ─── 検索の本体（NFKC・対象の欄・削除・範囲・上限・空の語） ────────────────────────────

test('NFKC：全角英数・合成済みと分解の濁点・互換文字（㌔）・半角カナ・大文字小文字。両方を正規化する', () => {
  const s = stateOf({
    notes: [
      note('n1', 'ＡＢＣ　Ｄｅｆ', ''), note('n2', `${DAKU}たい`, ''), note('n3', '㌔の重さ', ''), note('n4', 'ｶﾞｲﾄﾞ', ''), note('n5', 'Café', ''),
      note('n6', 'CAFÉ', ''), note('n7', 'ひらがな', ''), note('n8', 'ヒラガナ', ''), note('n9', 'plain', ''),
    ],
  });
  const hit = (q) => Q.searchProPlus(s, q).notes.items.map((x) => x.id).sort();
  assert.deepEqual(hit('abc def'), ['n1'], '半角の語・小文字で全角のメモに当たる');
  assert.deepEqual(hit('ＡＢＣ'), ['n1'], '全角の語');
  assert.deepEqual(hit('ａｂｃ　ｄｅｆ'), ['n1']);
  assert.deepEqual(hit('がた'), ['n2'], '合成済みの語で、分解した濁点のメモに当たる');
  assert.deepEqual(hit(`${DAKU}た`), ['n2'], '分解した濁点の語');
  assert.deepEqual(hit('キロ'), ['n3'], '`㌔` は `キロ`');
  assert.deepEqual(hit('㌔'), ['n3']);
  assert.deepEqual(hit('ガイド'), ['n4'], '半角カナ');
  assert.deepEqual(hit('ｶﾞｲﾄﾞ'), ['n4']);
  assert.deepEqual(hit('CAFÉ'), ['n5', 'n6'], '合成済み・分解したアクセント・大文字');
  assert.deepEqual(hit('cafe'), ['n5', 'n6'], '記号の有無は同じ（H-X82 ④）');
  assert.deepEqual(hit('ひらがな'), ['n7'], 'ひらがなはカタカナと同じにしない');
  assert.deepEqual(hit('ヒラガナ'), ['n8']);
  assert.deepEqual(hit('PLAIN'), ['n9']);
  // 検索語を作る関数は1つ：全角の空白だけ・空は空
  for (const q of ['', ' ', '　', ' 　\t']) assert.equal(Q.searchNeedle(q), '', JSON.stringify(q));
  assert.equal(Q.searchNeedle(' ＡＢＣ　'), 'abc');
  assert.equal(Q.searchNeedle(undefined), '');
  assert.equal(Q.searchNeedle(5), '');
});

test('対象の欄：予定（題名・メモ）・場所（名前・メモ）・メモ（題名・本文）・持ち物と買い物（題名・メモ）・リマインダー（題名）・添付（題名・URL）。ほかの欄には当たらない', () => {
  const s = stateOf({
    events: [event('e1', 'needle-title'), event('e2', 'x', 'needle-memo'), event('e3', 'x', '', 1, { tz: 'needle/Zone', kind: 'needle' })],
    places: [place('p1', 'needle-name'), place('p2', 'x', 'needle-memo'), place('p3', 'x', '', 1, { applePlaceId: 'needle' })],
    notes: [note('m1', 'needle-title'), note('m2', 'x', 'line1\nneedle-body'), note('m3', 'x', '', 1, { eventId: 'needle' })],
    listItems: [item('i1', 'needle-title'), item('i2', 'x', 'needle-memo', null, 'shopping'), item('i3', 'x', '', 1, 'packing', { category: 'needle' })],
    reminders: [reminder('r1', 'needle-title'), reminder('r2', 'x', 1, { trigger: { kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'needle/Zone' } })],
    attachments: [attach('a1', 'needle-title'), attach('a2', 'x', 'https://example.com/needle'), attach('a3', 'x', null, 1, { relPath: 'attachments/needle.pdf' })],
  });
  const r = Q.searchProPlus(s, 'needle');
  const ids = (g) => g.items.map((x) => x.id).sort();
  assert.deepEqual(ids(r.events), ['e1', 'e2']);
  assert.deepEqual(ids(r.places), ['p1', 'p2']);
  assert.deepEqual(ids(r.notes), ['m1', 'm2']);
  assert.deepEqual(ids(r.listItems), ['i1', 'i2']);
  assert.deepEqual(ids(r.reminders), ['r1']);
  assert.deepEqual(ids(r.attachments), ['a1', 'a2']);
});

test('論理削除された物を出さない（全部の種類）。画面の結果にも出ない', () => {
  const del = { deletedAt: '2026-12-02T00:00:00.000Z' };
  const s = stateOf({
    events: [event('e1', 'needle', '', 1, del), event('e2', 'needle')],
    places: [place('p1', 'needle', '', 1, del), place('p2', 'needle')],
    notes: [note('m1', 'needle', '', 1, del), note('m2', 'needle')],
    listItems: [item('i1', 'needle', '', 1, 'packing', del), item('i2', 'needle')],
    reminders: [reminder('r1', 'needle', 1, del), reminder('r2', 'needle')],
    attachments: [attach('a1', 'needle', null, 1, del), attach('a2', 'needle')],
  });
  const r = Q.searchProPlus(s, 'needle');
  for (const k of ['events', 'places', 'notes', 'listItems', 'reminders', 'attachments']) {
    assert.equal(r[k].total, 1, k);
    assert.ok(r[k].items[0].id.endsWith('2'), `${k}: 削除済みでない方だけ`);
  }
  const v = viewOf(s, 'needle');
  assert.equal(v.groups.flatMap((g) => g.rows).length, 6);
  assert.ok(v.groups.flatMap((g) => g.rows).every((row) => row.key.endsWith('2')));
});

test('範囲：全部の旅行を横断する（使用中の旅行・アーカイブ済みの旅行に依らない）。日常の買い物も出る。旅行の名前はその行の旅行から引く', () => {
  const s = stateOf({
    notes: [note('n1', 'needle one', '', 1), note('n2', 'needle two', '', 2), note('n3', 'needle archived', '', 3), note('n4', 'needle gone', '', 99)],
    listItems: [item('i1', 'needle daily', '', null, 'shopping'), item('i2', 'needle packing', '', 2, 'packing')],
    places: [place('p1', 'needle place', '', null), place('p2', 'needle place2', '', 2)],
  });
  const v = viewOf(s, 'NEEDLE');
  const label = (row) => S.scopeText(row.scope, tJa);
  const notes = groupOf(v, 'notes').rows.map((r) => [r.key, label(r)]).sort();
  assert.deepEqual(notes, [['notes:n1', '旅行：Paris'], ['notes:n2', '旅行：Rome'], ['notes:n3', '旅行：終了した旅行'], ['notes:n4', '旅行が見つかりません']]);
  const lists = Object.fromEntries(groupOf(v, 'listItems').rows.map((r) => [r.key, label(r)]));
  assert.deepEqual(lists, { 'listItems:i1': '日常', 'listItems:i2': '旅行：Rome' });
  const places = Object.fromEntries(groupOf(v, 'places').rows.map((r) => [r.key, label(r)]));
  assert.deepEqual(places, { 'places:p1': null, 'places:p2': '旅行：Rome' }, '旅行を持たない場所は旅行の名前を出さない');
  // 旅行の名前が読めていない間は、名前を推測しない（日常は旅行の名前に依らない）
  for (const status of ['loading', 'failed', 'idle']) {
    const w = viewOf(s, 'needle', { names: { status, trips: status === 'idle' ? [] : [{ id: 1, name: 'WRONG' }] } });
    assert.deepEqual(groupOf(w, 'notes').rows.map((r) => label(r)), [null, null, null, null], status);
    assert.equal(label(groupOf(w, 'listItems').rows.find((r) => r.key === 'listItems:i1')), '日常');
  }
});

test('各 50 件まで・total は切る前・「ほか n 件」を出せる数を返す（種類ごとに別）・新しい順', () => {
  assert.equal(Limits.searchPerKindMax, 50);
  const many = (make, n) => Array.from({ length: n }, (_, i) => make(i));
  const s = stateOf({
    notes: many((i) => note(`n${i}`, `needle ${i}`, '', 1, { updatedAt: `2026-12-01T00:${String(i % 60).padStart(2, '0')}:00.000Z`, createdAt: `2026-12-01T00:00:${String(i % 60).padStart(2, '0')}.000Z` }), 73),
    events: many((i) => event(`e${i}`, `needle ${i}`), 50),
    reminders: many((i) => reminder(`r${i}`, `needle ${i}`), 51),
    places: many((i) => place(`p${i}`, `needle ${i}`), 3),
  });
  const r = Q.searchProPlus(s, 'needle');
  assert.deepEqual([r.notes.items.length, r.notes.total], [50, 73]);
  assert.deepEqual([r.events.items.length, r.events.total], [50, 50]);
  assert.deepEqual([r.reminders.items.length, r.reminders.total], [50, 51]);
  const v = viewOf(s, 'needle');
  assert.deepEqual(groupOf(v, 'notes').more, { kind: 'count', count: 23 });
  assert.equal(groupOf(v, 'notes').count, 73, '見出しの件数は切る前');
  assert.equal(groupOf(v, 'notes').rows.length, 50);
  assert.deepEqual(groupOf(v, 'events').more, { kind: 'none' }, 'ちょうど 50 件は「ほか」なし');
  assert.deepEqual(groupOf(v, 'reminders').more, { kind: 'count', count: 1 });
  assert.deepEqual(groupOf(v, 'places').more, { kind: 'none' });
});

test('空の語・空白だけの語（全角を含む）は検索しない：結果なしではなく「語を入れてください」（prompt）。記録のメモも読まない状態', () => {
  const s = stateOf({ notes: [note('n1', 'x')] });
  for (const q of ['', ' ', '   ', '　', ' 　 \t\n', undefined, null]) {
    assert.deepEqual(S.buildSearchView({ state: s, term: q, names: NAMES, history: NO_HISTORY }), { kind: 'prompt' }, JSON.stringify(q));
  }
  assert.equal(S.shouldSearchHistory({ enabled: true, term: '　' }), false);
  assert.equal(S.pickSearchTerm('　', 'old term'), '', '消した直後は、間引きを待たず前の結果も残さない');
  assert.equal(S.pickSearchTerm('', 'old term'), '');
  assert.equal(S.pickSearchTerm('new', 'old'), 'old', '間引きの間は、間引きが終わった語');
  assert.equal(S.pickSearchTerm('new', 'new'), 'new');
  // 語があって0件：prompt ではなく results の empty（記録のメモの読み取りが終わっていれば）
  const none = viewOf(s, 'zzz', { history: { status: 'ready', rows: [], hasMore: false, scanCapped: false } });
  assert.equal(none.kind, 'results');
  assert.equal(none.empty, true);
  assert.equal(viewOf(s, 'zzz', { history: { status: 'loading' } }).empty, false, '記録のメモを読んでいる間は「見つかりません」を出さない');
  assert.equal(viewOf(s, 'zzz', { history: { status: 'failed' } }).empty, false, '読めなかった時も「見つかりません」と言わない');
});

// ─── 権限と画面の状態 ──────────────────────────────────────────────────────────────────

test('画面の状態：full と read_only で検索できる（ready）・upsell で出ない・hidden は何も出さない・読み込み中はアクセスより先', () => {
  const OK = { status: 'ok' };
  const input = (over) => ({ access: 'full', loadStatus: OK, deleteIncomplete: false, saveUnknown: false, ...over });
  assert.deepEqual(S.resolveSearchScreen(input({ access: 'full' })), { kind: 'ready', notice: null });
  assert.deepEqual(S.resolveSearchScreen(input({ access: 'read_only' })), { kind: 'ready', notice: null }, '見るだけの機能：失効の後も検索できる');
  assert.deepEqual(S.resolveSearchScreen(input({ access: 'upsell' })), { kind: 'upsell' });
  assert.deepEqual(S.resolveSearchScreen(input({ access: 'hidden' })), { kind: 'hidden' });
  // 空の状態（データなし）の読み込み結果でも、権限だけで決まる
  for (const loadStatus of [OK, { status: 'empty' }]) {
    assert.equal(S.resolveSearchScreen(input({ access: 'read_only', loadStatus })).kind, 'ready');
    assert.equal(S.resolveSearchScreen(input({ access: 'upsell', loadStatus })).kind, 'upsell');
  }
  // 読み込み中は、アクセスが一時的に upsell に見えても loading
  for (const access of ['full', 'read_only', 'upsell']) assert.deepEqual(S.resolveSearchScreen(input({ access, loadStatus: { status: 'loading' } })), { kind: 'loading' }, access);
  assert.equal(S.resolveSearchScreen(input({ access: 'hidden', loadStatus: { status: 'loading' } })).kind, 'hidden');
  // 読めない：中身を出さない（理由つき）
  for (const reason of ['newer_version', 'invalid', 'read_error']) {
    for (const access of ['full', 'read_only', 'upsell']) assert.deepEqual(S.resolveSearchScreen(input({ access, loadStatus: { status: 'blocked', reason } })), { kind: 'blocked', reason });
  }
  // PX-06 の途中：読めない扱い
  assert.deepEqual(S.resolveSearchScreen(input({ access: 'read_only', deleteIncomplete: true })), { kind: 'blocked', reason: 'read_error' });
  // 保存の結果が分からない間：検索は止めない・理由の案内を出す（read_only でも）
  for (const access of ['full', 'read_only']) assert.deepEqual(S.resolveSearchScreen(input({ access, saveUnknown: true })), { kind: 'ready', notice: 'saveUnknown' }, access);
  assert.equal(S.resolveSearchScreen(input({ access: 'upsell', saveUnknown: true })).kind, 'upsell');
  assert.equal(S.SEARCH_NOTICE_KEYS.saveUnknown, 'proplus.search.saveUnknown');
  // 全組（4 アクセス × 4 読み込み × 2 × 2）で、ready になるのは「閲覧できる権限で、読めている」時だけ
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const loadStatus of [OK, { status: 'empty' }, { status: 'loading' }, { status: 'blocked', reason: 'invalid' }]) {
      for (const deleteIncomplete of [false, true]) {
        for (const saveUnknown of [false, true]) {
          const got = S.resolveSearchScreen({ access, loadStatus, deleteIncomplete, saveUnknown }).kind;
          const expected = access === 'hidden' ? 'hidden'
            : loadStatus.status === 'loading' ? 'loading'
              : loadStatus.status === 'blocked' || deleteIncomplete ? 'blocked'
                : access === 'upsell' ? 'upsell' : 'ready';
          assert.equal(got, expected, JSON.stringify({ access, loadStatus, deleteIncomplete, saveUnknown }));
        }
      }
    }
  }
});

// ─── 行き先・押せない行 ────────────────────────────────────────────────────────────────

test('行き先：メモ → notes-edit・リスト → lists-edit・リマインダー → reminders-edit・添付 → attachments-detail（W-17）・記録のメモ → 記録の詳細・予定 → event-edit・場所 → place-edit（単位3。押せない行は無い）。取り違えない', () => {
  assert.deepEqual(S.searchTargetFor('notes', 'abc'), { kind: 'route', pathname: '/proplus/notes-edit', params: { id: 'abc' } });
  assert.deepEqual(S.searchTargetFor('listItems', 'abc'), { kind: 'route', pathname: '/proplus/lists-edit', params: { id: 'abc' } });
  assert.deepEqual(S.searchTargetFor('reminders', 'abc'), { kind: 'route', pathname: '/proplus/reminders-edit', params: { id: 'abc' } });
  assert.deepEqual(S.searchTargetFor('history', 42), { kind: 'route', pathname: '/proplus/item-detail', params: { id: '42' } }, '記録の id は文字列で渡す（`map.tsx` と同じ）');
  assert.deepEqual(S.searchTargetFor('attachments', 'abc'), { kind: 'route', pathname: '/proplus/attachments-detail', params: { id: 'abc' } });
  assert.deepEqual(S.searchTargetFor('events', 'abc'), { kind: 'route', pathname: '/proplus/event-edit', params: { id: 'abc' } });
  assert.deepEqual(S.searchTargetFor('places', 'abc'), { kind: 'route', pathname: '/proplus/place-edit', params: { id: 'abc' } });
  // 全部の種類が押せる行（`none` を返す種類は無い）
  for (const k of S.SEARCH_GROUP_ORDER) assert.equal(S.searchTargetFor(k, 'abc').kind, 'route', k);
  // 画面の結果の行が、その行の id・その種類の行き先を持つ
  const s = stateOf({
    notes: [note('N', 'needle')], listItems: [item('L', 'needle', '', null, 'shopping')], reminders: [reminder('R', 'needle')],
    events: [event('E', 'needle')], places: [place('P', 'needle')], attachments: [attach('A', 'needle')],
  });
  const v = viewOf(s, 'needle', { history: { status: 'ready', rows: [{ id: 7, memo: 'needle memo', trip_id: 2, created_at: '2026-01-01 00:00:00', entry_date: null }], hasMore: false, scanCapped: false } });
  const targets = Object.fromEntries(v.groups.map((g) => [g.kind, g.rows[0].target]));
  assert.deepEqual(targets, {
    events: { kind: 'route', pathname: '/proplus/event-edit', params: { id: 'E' } },
    places: { kind: 'route', pathname: '/proplus/place-edit', params: { id: 'P' } },
    notes: { kind: 'route', pathname: '/proplus/notes-edit', params: { id: 'N' } },
    listItems: { kind: 'route', pathname: '/proplus/lists-edit', params: { id: 'L' } },
    reminders: { kind: 'route', pathname: '/proplus/reminders-edit', params: { id: 'R' } },
    attachments: { kind: 'route', pathname: '/proplus/attachments-detail', params: { id: 'A' } },
    history: { kind: 'route', pathname: '/proplus/item-detail', params: { id: '7' } },
  });
  // 種類の並び：予定・場所・メモ・持ち物と買い物・リマインダー・添付・記録のメモ
  assert.deepEqual(v.groups.map((g) => g.kind), ['events', 'places', 'notes', 'listItems', 'reminders', 'attachments', 'history']);
  assert.deepEqual(S.SEARCH_GROUP_ORDER, ['events', 'places', 'notes', 'listItems', 'reminders', 'attachments', 'history']);
});

test('記録のメモの行：題名は一致した所の前後・旅行の名前はその記録の旅行・「ほか」は件数を数えない・読み取りの状態は別に持つ', () => {
  const hist = (over) => ({ status: 'ready', rows: [], hasMore: false, scanCapped: false, ...over });
  const rows = [
    { id: 1, memo: 'お土産のチョコレート', trip_id: 2, created_at: '2026-01-02 00:00:00', entry_date: null },
    { id: 2, memo: 'チョコレート', trip_id: null, created_at: '2026-01-01 00:00:00', entry_date: null },
  ];
  const w = viewOf(stateOf(), 'チョコ', { history: hist({ rows, hasMore: true, scanCapped: true }) });
  const g = groupOf(w, 'history');
  assert.deepEqual(g.rows.map((r) => [r.key, S.scopeText(r.scope, tJa)]), [['history:1', '旅行：Rome'], ['history:2', null]]);
  assert.deepEqual(g.more, { kind: 'unknown' });
  assert.equal(g.count, 2);
  assert.deepEqual(w.history, { status: 'ready', scanCapped: true });
  assert.deepEqual(viewOf(stateOf(), 'チョコ', { history: { status: 'loading' } }).history, { status: 'loading', scanCapped: false });
  assert.deepEqual(viewOf(stateOf(), 'チョコ', { history: { status: 'failed' } }).history, { status: 'failed', scanCapped: false });
  // 読み込み中・失敗の間は、記録のメモの行を出さない（古い結果を残さない）
  assert.equal(groupOf(viewOf(stateOf(), 'チョコ', { history: { status: 'loading', rows } }), 'history'), undefined);
});

test('記録のメモの見出しの件数（F・8）：「ほか」がある時は「50件以上」の意味（見えている件数を全部の件数のように出さない）。他の種類は一致した全部の件数', () => {
  const hist = (over) => ({ status: 'ready', rows: [], hasMore: false, scanCapped: false, ...over });
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, memo: `チョコ${i}`, trip_id: null, created_at: '2026-01-01 00:00:00', entry_date: null }));
  const more = groupOf(viewOf(stateOf(), 'チョコ', { history: hist({ rows: mk(50), hasMore: true }) }), 'history');
  assert.equal(more.countIsLowerBound, true);
  assert.equal(more.count, 50);
  assert.equal(S.groupHeadingCountKey(more), 'proplus.search.group.countMore');
  assert.equal(tJa(S.groupHeadingCountKey(more), { label: tJa(S.SEARCH_GROUP_HEADINGS.history), count: more.count }), '記録のメモ（50件以上）');
  const exact = groupOf(viewOf(stateOf(), 'チョコ', { history: hist({ rows: mk(50), hasMore: false }) }), 'history');
  assert.equal(exact.countIsLowerBound, false, 'ちょうど 50 件で「ほか」なし：以上ではない');
  assert.equal(S.groupHeadingCountKey(exact), 'proplus.search.group.count');
  assert.equal(tJa(S.groupHeadingCountKey(exact), { label: tJa(S.SEARCH_GROUP_HEADINGS.history), count: exact.count }), '記録のメモ（50件）');
  const w = viewOf(stateOf(), 'チョコ', { history: hist({ rows: mk(3) }) });
  for (const g of w.groups) assert.equal(g.countIsLowerBound, false, g.kind);
  // 全言語で、補間（{label}・{count}）が出る
  for (const lang of APP_LANGUAGES) {
    const out = createTranslator(DICTIONARIES, lang)('proplus.search.group.countMore', { label: 'LBL', count: 50 });
    assert.ok(out.includes('LBL') && out.includes('50'), `${lang}: ${out}`);
  }
});

test('抜粋：一致した所の前後・正規化で長さが変わる文字（㌔・半角カナ・İ）の後ろでも一致の所が出る・絵文字を割らない・改行は空白に', () => {
  const long = (ch, n) => ch.repeat(n);
  // 先頭の一致：後ろだけ省略
  const a = S.buildExcerpt(`needle${long('x', 80)}`, 'needle');
  assert.equal(a.startsWith('needle'), true);
  assert.equal(a.endsWith('…'), true);
  assert.equal(a.startsWith('…'), false);
  // 真ん中の一致：前後を省略
  const b = S.buildExcerpt(`${long('a', 60)}needle${long('b', 60)}`, 'needle');
  assert.equal(b, `…${long('a', S.EXCERPT_BEFORE)}needle${long('b', S.EXCERPT_AFTER)}…`);
  // 全体が短ければ省略しない
  assert.equal(S.buildExcerpt('short needle text', 'needle'), 'short needle text');
  // 一致しない・語が空
  assert.equal(S.buildExcerpt('abc', 'zzz'), null);
  assert.equal(S.buildExcerpt('abc', ''), null);
  // 互換文字が前にあっても、一致の所が見える（正規化で `㌔` は2文字・半角の `ｶﾞ` は1文字・`İ` の小文字は2文字）
  for (const prefix of ['㌔㌔㌔㌔㌔㌔㌔㌔㌔㌔', 'ｶﾞｶﾞｶﾞｶﾞｶﾞｶﾞｶﾞｶﾞｶﾞｶﾞ', 'İİİİİİİİİİ', 'ＡＢＣＤＥＦＧＨＩＪ']) {
    const text = `${prefix}${long('-', 40)}NEEDLE${long('+', 60)}`;
    const x = S.buildExcerpt(text, 'needle');
    assert.ok(x.includes('NEEDLE'), `${prefix}: ${x}`);
    assert.ok(x.startsWith('…'), prefix);
  }
  // 絵文字（サロゲートペア）を割らない
  const e = S.buildExcerpt(`${'🍷'.repeat(30)}needle${'🍷'.repeat(40)}`, 'needle');
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(e), '孤立したサロゲートが無い');
  assert.ok(e.includes('needle'));
  // 改行・連続する空白は1つの空白
  assert.equal(S.buildExcerpt('line1\n\n  needle \t line2', 'needle'), 'line1 needle line2');
  // 一致が互換文字そのもの（`㌔` を `キロ` で探す）
  assert.ok(S.buildExcerpt('重さは㌔です', 'キロ').includes('㌔'));
  // 行：題名以外の欄の抜粋（題名だけが当たった行は抜粋なし）
  const s = stateOf({ notes: [note('n1', 'needle only title', 'body without it'), note('n2', 'plain', `${long('a', 50)}needle${long('b', 50)}`)] });
  const rowsByKey = Object.fromEntries(groupOf(viewOf(s, 'needle'), 'notes').rows.map((r) => [r.key, r]));
  assert.equal(rowsByKey['notes:n1'].excerpt, null);
  assert.ok(rowsByKey['notes:n2'].excerpt.includes('needle'));
  assert.equal(rowsByKey['notes:n2'].title, 'plain');
});

// ─── 古い結果を捨てる門 ────────────────────────────────────────────────────────────────

test('最新の読み取りだけを使う：語が変わった後に、前の語の結果が遅れて届いても捨てる（A → B → A・空にした時・画面を離れた時）', () => {
  const g = S.createLatestGate();
  const a1 = g.begin();
  assert.equal(g.isLatest(a1), true);
  const b = g.begin();
  assert.equal(g.isLatest(a1), false, '前の語の結果は捨てる');
  assert.equal(g.isLatest(b), true);
  const a2 = g.begin();
  assert.deepEqual([g.isLatest(a1), g.isLatest(b), g.isLatest(a2)], [false, false, true], 'A → B → A でも、古い A は使わない');
  g.cancel();
  assert.equal(g.isLatest(a2), false, '語が空になった・画面を離れた後に届いた結果は捨てる');
  const c = g.begin();
  assert.equal(g.isLatest(c), true);
  // 別の門は独立
  const h = S.createLatestGate();
  const h1 = h.begin();
  g.begin();
  assert.equal(h.isLatest(h1), true);
});

test('記録のメモの状態：今の語の結果だけを使う（違う語の結果は loading・読まない時は idle で前の結果を残さない）', () => {
  const rows = [{ id: 1, memo: 'a', trip_id: null, created_at: '2026-01-01 00:00:00', entry_date: null }];
  const done = (term, over = {}) => ({ term, ok: true, rows, hasMore: false, scanCapped: false, ...over });
  assert.deepEqual(S.resolveHistorySearch({ enabled: true, term: 'a', done: done('a') }), { status: 'ready', rows, hasMore: false, scanCapped: false });
  assert.deepEqual(S.resolveHistorySearch({ enabled: true, term: 'ab', done: done('a') }), { status: 'loading' }, '語が変わった：前の語の結果を出さない');
  assert.deepEqual(S.resolveHistorySearch({ enabled: true, term: 'a', done: null }), { status: 'loading' });
  assert.deepEqual(S.resolveHistorySearch({ enabled: true, term: 'a', done: { term: 'a', ok: false } }), { status: 'failed' });
  assert.deepEqual(S.resolveHistorySearch({ enabled: true, term: 'ab', done: { term: 'a', ok: false } }), { status: 'loading' });
  assert.deepEqual(S.resolveHistorySearch({ enabled: false, term: 'a', done: done('a') }), { status: 'idle' }, '画面が ready でない（upsell など）：読まない・前の結果を残さない');
  assert.deepEqual(S.resolveHistorySearch({ enabled: true, term: '', done: done('') }), { status: 'idle' }, '語が空');
  assert.deepEqual(S.resolveHistorySearch({ enabled: true, term: '　', done: done('　') }), { status: 'idle' });
  // 読み取りをするか
  assert.equal(S.shouldSearchHistory({ enabled: true, term: 'a' }), true);
  assert.equal(S.shouldSearchHistory({ enabled: false, term: 'a' }), false, 'upsell では DB を読まない');
  assert.equal(S.shouldSearchHistory({ enabled: true, term: '' }), false);
  assert.equal(S.SEARCH_DEBOUNCE_MS > 0 && S.SEARCH_DEBOUNCE_MS <= 500, true);
  assert.equal(S.SEARCH_QUERY_MAX_LENGTH, 100);
});

test('入力の間引きの量：数千件のメモリを毎回走査しても、1回の検索は十分に短い（目安：5000 件 × 6 種類で 1 秒未満）', () => {
  const many = (make, n) => Array.from({ length: n }, (_, i) => make(i));
  const s = stateOf({
    events: many((i) => event(`e${i}`, `Event number ${i}`, 'Memo ' + 'x'.repeat(40)), 5000),
    places: many((i) => place(`p${i}`, `Place ${i}`, 'x'.repeat(40)), 5000),
    notes: many((i) => note(`n${i}`, `Note ${i}`, 'body '.repeat(40)), 5000),
    listItems: many((i) => item(`i${i}`, `Item ${i}`, 'x'.repeat(40)), 5000),
    reminders: many((i) => reminder(`r${i}`, `Reminder ${i}`), 5000),
    attachments: many((i) => attach(`a${i}`, `Attachment ${i}`, `https://example.com/${i}`), 5000),
  });
  const t0 = performance.now();
  const v = viewOf(s, 'number 4999');
  const ms = performance.now() - t0;
  assert.equal(groupOf(v, 'events').count, 1);
  assert.ok(ms < 1000, `${ms} ms`);
});

// ─── 辞書 ──────────────────────────────────────────────────────────────────────────────

const SEARCH_KEYS = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('proplus.search.'));

test('辞書：proplus.search.* の全キーが13言語にある・補間名が ja と同じ・複数形の形が言語ごとの規則どおり', () => {
  assert.equal(APP_LANGUAGES.length, 13);
  assert.ok(SEARCH_KEYS.length >= 24, `${SEARCH_KEYS.length}`);
  const usedByCore = [
    ...Object.values(S.SEARCH_GROUP_HEADINGS), ...Object.values(S.SEARCH_NOTICE_KEYS),
    'proplus.search.scope.trip', 'proplus.search.scope.unknownTrip', 'proplus.search.group.count', 'proplus.search.group.countMore', 'proplus.search.more', 'proplus.search.more.unknown',
    'proplus.search.history.scanCapped', 'proplus.search.history.failed', 'proplus.search.searching', 'proplus.search.empty.title', 'proplus.search.empty.body',
    'proplus.search.prompt.title', 'proplus.search.prompt.body', 'proplus.search.field.label', 'proplus.search.field.placeholder', 'proplus.search.title', 'proplus.search.home.value',
  ];
  for (const k of usedByCore) assert.ok(SEARCH_KEYS.includes(k), `ja にキーがある: ${k}`);
  const ONE = new Set(['en', 'de', 'es', 'it', 'pt', 'fr']);
  const flat = (v) => (typeof v === 'string' ? [v] : Object.values(v));
  for (const lang of APP_LANGUAGES) {
    for (const key of SEARCH_KEYS) {
      const v = DICTIONARIES[lang][key];
      assert.ok(v !== undefined && flat(v).every((x) => typeof x === 'string' && x.trim() !== ''), `${lang}: ${key}`);
      const want = placeholdersOf(flat(DICTIONARIES.ja[key]).join(' ')).sort().join(',');
      for (const text of flat(v)) assert.equal(placeholdersOf(text).sort().join(','), want, `${lang}: ${key} の補間名`);
      if (typeof DICTIONARIES.ja[key] === 'object') {
        assert.equal(typeof v, 'object', `${lang}: ${key} は複数形`);
        assert.deepEqual(Object.keys(v).sort(), ONE.has(lang) ? ['one', 'other'] : ['other'], `${lang}: ${key} の形`);
      } else assert.equal(typeof v, 'string', `${lang}: ${key}`);
    }
  }
});

test('文：所属・見出しの件数・「ほか n 件」が ja で期待どおりに組める', () => {
  assert.equal(S.scopeText({ kind: 'trip', name: 'Paris' }, tJa), '旅行：Paris');
  assert.equal(S.scopeText({ kind: 'daily' }, tJa), '日常');
  assert.equal(S.scopeText({ kind: 'unknownTrip' }, tJa), '旅行が見つかりません');
  assert.equal(S.scopeText({ kind: 'none' }, tJa), null);
  assert.equal(tJa('proplus.search.group.count', { label: tJa(S.SEARCH_GROUP_HEADINGS.notes), count: 73 }), 'メモ（73件）');
  assert.equal(tJa('proplus.search.more', { count: 23 }), 'ほか23件');
  const tEn = createTranslator(DICTIONARIES, 'en');
  assert.equal(tEn('proplus.search.group.count', { label: 'Notes', count: 1 }), 'Notes (1 result)');
  assert.equal(tEn('proplus.search.group.count', { label: 'Notes', count: 5 }), 'Notes (5 results)');
  assert.equal(S.scopeText({ kind: 'trip', name: 'Paris' }, tEn), 'Trip: Paris');
});

test('W-17：添付の見出しの件数は「以上」にしない（記録のメモだけが「以上」を使う）。「ほか」が記録のメモにあっても、添付の見出しは一致した全部の件数・「ほか n 件」は添付自身の数', () => {
  const hist = { status: 'ready', rows: Array.from({ length: 50 }, (_, i) => ({ id: i + 1, memo: `needle${i}`, trip_id: null, created_at: '2026-01-01 00:00:00', entry_date: null })), hasMore: true, scanCapped: true };
  const many = Array.from({ length: Limits.searchPerKindMax + 7 }, (_, i) => attach(`a${i}`, `needle ${i}`, `https://example.com/${i}`));
  const v = viewOf(stateOf({ attachments: many, notes: [note('n1', 'needle')] }), 'needle', { history: hist });
  const att = groupOf(v, 'attachments');
  assert.equal(att.countIsLowerBound, false, '添付は「以上」にしない');
  assert.equal(att.count, Limits.searchPerKindMax + 7, '添付の見出しの件数は、切る前の全部の件数');
  assert.equal(S.groupHeadingCountKey(att), 'proplus.search.group.count');
  assert.deepEqual(att.more, { kind: 'count', count: 7 }, '「ほか n 件」は添付自身の数');
  assert.equal(att.rows.length, Limits.searchPerKindMax);
  assert.equal(groupOf(v, 'notes').countIsLowerBound, false);
  const h = groupOf(v, 'history');
  assert.equal(h.countIsLowerBound, true, '記録のメモだけが「以上」');
  assert.equal(S.groupHeadingCountKey(h), 'proplus.search.group.countMore');
  assert.deepEqual(v.groups.filter((g) => g.countIsLowerBound).map((g) => g.kind), ['history']);
  // 添付の行は、添付の詳細へ行く（id を渡す）。押せない行（予定・場所）とは違う
  assert.deepEqual(att.rows[0].target, { kind: 'route', pathname: '/proplus/attachments-detail', params: { id: att.rows[0].key.slice('attachments:'.length) } });
});

test('画面の行：終わりの時刻帯がある予定は、地名と開始・終了の注記が出る（行の組み立てが endsTz を渡す）', () => {
  const flight = event('f', 'flight', '', 1, { startsLocal: '2026-12-20T23:55', endsLocal: '2026-12-21T05:00', tz: 'Asia/Tokyo', endsTz: 'Asia/Bangkok' });
  const [row] = groupOf(viewOf(stateOf({ events: [flight] }), 'flight'), 'events').rows;
  const timeOf = (e) => formatEventTimeLocal(e, tJa, '24h', 'ja');
  const text = S.factText(row.fact, tJa, { deviceTz: 'Asia/Tokyo', timeOf });
  assert.ok(text.includes('（Bangkok）') && text.includes(tJa('proplus.event.timeZonesNote', { start: 'Asia/Tokyo', end: 'Asia/Bangkok' })), text);
});

test('時期：2 日以内の逆順の行は、終わりなしの長さで決める。終わりの時刻帯が読めない予定は、終わりが遠くても始まりで決める', () => {
  const nowMs = Date.parse('2026-12-20T12:00:00Z');
  const order = (e) => {
    const later = event('later', 'ホテル の 予約', '', 1, { startsLocal: '2027-02-01T10:00', tz: 'UTC' });
    return Q.searchProPlus(stateOf({ events: [later, e] }), 'ホテル予約', { language: 'ja', nowMs }).events.items.map((x) => x.id);
  };
  // 30 分前に始まった逆順の行は、既定の 60 分で「まだ」
  assert.deepEqual(order(event('rev', 'ホテルの予約', '', 1, { startsLocal: '2026-12-20T11:30', endsLocal: '2026-12-19T09:00', tz: 'UTC' })), ['rev', 'later']);
  for (const endsLocal of ['2026-12-21T05:00', '2027-03-01T05:00']) {
    const broken = event('broken', 'ホテルの予約', '', 1, { startsLocal: '2026-12-01T10:00', endsLocal, tz: 'UTC', endsTz: 'No/Zone' });
    assert.deepEqual(order(broken), ['later', 'broken'], endsLocal);
  }
});
