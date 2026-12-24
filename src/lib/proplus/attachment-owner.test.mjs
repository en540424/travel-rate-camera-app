/**
 * PP-07 持ち主（予定・メモ・リストの項目）の添付（U1・U2）。
 * 一番の守り：**別の物に付けない・旅行の添付へ落とさない**。設計 `design/pp07-owner-attachments-design-2026-12.md` §4・§6。
 * 期待はこのテストの中に独立に書く。「今と同じ」は、持ち主を足す前の版の決め（下の `OLD_*`）を写して比べる。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Limits, V2 } from './proplus-v2-fixtures.mjs';

const W = await import('./attachment-owner-core.ts');
const S = await import('./attachments-screen-core.ts');
const O = await import('./attachments-ops-core.ts');
const Core = await import('./opened-trip-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const T0 = '2026-11-01T00:00:00.000Z';
const TRIP = { type: 'trip' };
const EV = { type: 'event', id: 'x1' };
const NOTE = { type: 'note', id: 'x1' };
const ITEM = { type: 'listItem', id: 'x1' };
const DAILY = { type: 'listItem', id: 'daily' };
const R7 = Core.parseRouteTripId('7');
const row = (id, tripId, title, over = {}) => ({ id, tripId, title, createdAt: T0, updatedAt: T0, deletedAt: null, ...over });
const att = (id, over = {}) => ({
  id, createdAt: T0, updatedAt: T0, deletedAt: null, tripId: 7, owner: TRIP, kind: 'url', title: id, relPath: null, url: 'https://example.com/', mime: null, byteSize: null, ...over,
});
const state = (attachments = []) => ({
  ...V2.EMPTY_PROPLUS_STATE_V2,
  events: [row('x1', 7, '夕食の予約'), row('gone', 7, '消した予定', { deletedAt: T0 }), row('other', 8, '別の旅行の予定')],
  notes: [row('x1', 7, '持ち物の覚書')],
  listItems: [row('x1', 7, '傘'), row('daily', null, '牛乳')],
  attachments,
});
// tripId を省く（undefined を渡す）試験があるので、既定値の引数は使わない
const resolve = (ownerRaw, ...trip) => W.resolveAttachmentTarget({ state: state(), route: Core.parseRouteTripId(trip.length ? trip[0] : '7'), ownerRoute: W.parseRouteOwner(ownerRaw) });
const ctx = () => ({ ...clock(), t: tJa });
const NOT_FOUND = { kind: 'ownerNotFound' };

test('持ち主の引数の読み取りは3通り：無い／正しい／正しくない', () => {
  assert.deepEqual(W.parseRouteOwner(undefined), { kind: 'none' });
  const max = 'a'.repeat(64);
  for (const [raw, owner] of [['event:x1', EV], ['note:x1', NOTE], ['listItem:x1', ITEM], [`note:${max}`, { type: 'note', id: max }], ['event:0f1a-B_2', { type: 'event', id: '0f1a-B_2' }]]) {
    assert.deepEqual(W.parseRouteOwner(raw), { kind: 'owner', owner }, raw);
    assert.equal(W.attachmentOwnerKey(owner), raw, '往復で同じ');
  }
  for (const raw of ['', ' ', null, 3, ['event:x1'], [], {}, 'event', 'event:', ':x1', 'trip', 'trip:x1', 'place:x1', 'Event:x1', 'listitem:x1', 'event:x1 ', ' event:x1', 'event:x1\n', 'event:a/b', 'event:a:b', `note:${max}a`, 'event:あ']) {
    assert.deepEqual(W.parseRouteOwner(raw), { kind: 'invalid' }, JSON.stringify(raw));
  }
});

test('持ち主の確かめ：生きていて・旅行を持ち・経路の tripId と同じ時だけ。それ以外は旅行へ落とさず ownerNotFound', () => {
  assert.deepEqual(resolve(undefined), { kind: 'trip' });
  assert.deepEqual(resolve(undefined, undefined), { kind: 'trip' }, '持ち主が無ければ tripId が無くても今まで通り');
  assert.deepEqual(resolve('event:x1'), { kind: 'item', owner: EV, tripId: 7, title: '夕食の予約' });
  assert.deepEqual(resolve('note:x1'), { kind: 'item', owner: NOTE, tripId: 7, title: '持ち物の覚書' }, '同じ id でも種類で引く');
  assert.deepEqual(resolve('listItem:x1'), { kind: 'item', owner: ITEM, tripId: 7, title: '傘' });
  for (const [owner, trip, why] of [
    ['event:none', '7', '無い id'], ['event:gone', '7', '削除した予定'], ['event:other', '7', '別の旅行の予定'], ['event:x1', '8', 'tripId が違う'],
    ['event:x1', undefined, 'tripId が無い'], ['event:x1', 'abc', 'tripId が正しくない'], ['listItem:daily', '7', '日常の買い物'], ['', '7', '空'], ['trip:7', '7', '知らない種類'],
    ['note:gone', '7', '別の種類の id'],
  ]) assert.deepEqual(resolve(owner, trip), NOT_FOUND, why);
});

test('追加の画面へ渡す引数：持ち主が無ければ今と同じ・あれば必ず引き継ぐ・正しくなければ欄を落とさない', () => {
  for (const trip of [undefined, '7', 'bad']) {
    const route = Core.parseRouteTripId(trip);
    assert.deepEqual(W.ownerAddParams(route, { kind: 'none' }, { mode: 'url' }), Core.routeAddParams(route, { mode: 'url' }), `${trip}`);
  }
  assert.deepEqual(W.ownerAddParams(R7, W.parseRouteOwner('note:x1'), { mode: 'image' }), { mode: 'image', tripId: '7', owner: 'note:x1' });
  for (const [ownerRaw, tripRaw] of [['bad', '7'], ['', '7'], ['event:x1', undefined], ['event:x1', 'bad']]) {
    const p = W.ownerAddParams(Core.parseRouteTripId(tripRaw), W.parseRouteOwner(ownerRaw), { mode: 'url' });
    assert.equal(Object.hasOwn(p, 'owner'), true, `${ownerRaw}/${tripRaw}: owner の欄が残る`);
    assert.deepEqual(resolve(p.owner, p.tripId), NOT_FOUND, `${ownerRaw}/${tripRaw}: 行き先でも見つからない（旅行の追加にならない）`);
  }
});

test('入口が使う引数と件数：旅行は持ち主の行から引く・消えた持ち主と日常の買い物は null・件数は持ち主1つの分だけ', () => {
  assert.deepEqual(W.ownerListParams(state(), EV), { tripId: '7', owner: 'event:x1' });
  assert.deepEqual(W.ownerListParams(state(), { type: 'event', id: 'other' }), { tripId: '8', owner: 'event:other' });
  assert.equal(W.ownerListParams(state(), { type: 'event', id: 'gone' }), null);
  assert.equal(W.ownerListParams(state(), DAILY), null);
  const rows = [att('t'), att('e', { owner: EV }), att('n', { owner: NOTE }), att('e2', { owner: EV }), att('dead', { owner: EV, deletedAt: T0 })];
  assert.equal(W.countOwnerAttachments(rows, EV), 2);
  assert.equal(W.countOwnerAttachments(rows, NOTE), 1);
  assert.equal(W.countOwnerAttachments(rows, ITEM), 0);
});

const OK = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 7 };
const ADD = { ...OK, attachmentId: null, attachments: [], deleting: false };
const ITEM_TARGET = { kind: 'item', owner: EV, tripId: 7, title: '夕食の予約' };

test('画面の状態：読み込み中・読めない・案内・見るだけの追加では「見つからない」を出さない。持ち主は旅行より先', () => {
  const bad = { ...ADD, target: NOT_FOUND };
  assert.equal(S.resolveAttachmentEdit({ ...bad, loadStatus: { status: 'loading' } }).kind, 'loading');
  assert.equal(S.resolveAttachmentEdit({ ...bad, loadStatus: { status: 'blocked', reason: 'invalid' } }).kind, 'blocked');
  assert.equal(S.resolveAttachmentEdit({ ...bad, access: 'upsell' }).kind, 'upsell');
  assert.equal(S.resolveAttachmentEdit({ ...bad, access: 'read_only' }).kind, 'denied');
  assert.equal(S.resolveAttachmentEdit({ ...bad, saveUnknown: true }).kind, 'writeBlocked');
  for (const openedGate of ['ready', 'loading', 'missing']) assert.deepEqual(S.resolveAttachmentEdit({ ...bad, openedGate }), NOT_FOUND, openedGate);
  assert.deepEqual(S.resolveAttachmentEdit({ ...bad, tripId: null }), NOT_FOUND);
  assert.deepEqual(S.resolveAttachmentEdit({ ...ADD, target: ITEM_TARGET }), { kind: 'create', tripId: 7, owner: EV });
  assert.deepEqual(S.resolveAttachmentEdit({ ...ADD, target: ITEM_TARGET, tripId: 8 }), NOT_FOUND, '固定した旅行と持ち主の旅行が違う');
  assert.deepEqual(S.resolveAttachmentEdit(ADD), NOT_FOUND, '持ち主を渡し忘れたら旅行にしない');

  assert.equal(S.resolveAttachmentsScreen({ ...OK, target: NOT_FOUND, access: 'upsell' }).kind, 'upsell');
  assert.equal(S.resolveAttachmentsScreen({ ...OK, target: NOT_FOUND, loadStatus: { status: 'loading' } }).kind, 'loading');
  assert.deepEqual(S.resolveAttachmentsScreen({ ...OK, target: NOT_FOUND, openedGate: 'loading' }), NOT_FOUND);
  assert.deepEqual(S.resolveAttachmentsScreen(OK), NOT_FOUND, '持ち主を渡し忘れたら旅行にしない');
  const ready = S.resolveAttachmentsScreen({ ...OK, access: 'read_only', target: ITEM_TARGET });
  assert.deepEqual([ready.kind, ready.owner, ready.actions], ['ready', EV, { add: false, delete: false }]);
});

test('上限：持ち主ごとに5件。旅行・別の持ち主と混ざらない。合計は全部の持ち主を足す。判定は core と同じ', () => {
  const max = Limits.attachmentsPerOwner;
  const many = (n, owner, p) => Array.from({ length: n }, (_, i) => att(`${p}${i}`, { owner }));
  const rows = [...many(max, TRIP, 't'), ...many(max - 1, EV, 'e'), ...many(max, NOTE, 'n')];
  const block = (owner) => S.attachmentLimitView(rows, 7, owner).block;
  assert.deepEqual([block(TRIP), block(EV), block(NOTE), block(ITEM)], ['count', null, 'count', null]);
  assert.deepEqual([TRIP, EV, NOTE, ITEM].map((o) => S.attachmentLimitView(rows, 7, o).count), [max, max - 1, max, 0]);
  assert.equal(S.attachmentLimitView([...rows, att('e-last', { owner: EV })], 7, EV).block, 'count');
  assert.equal(S.attachmentLimitView([...rows, att('e-dead', { owner: EV, deletedAt: T0 })], 7, EV).block, null);
  for (const owner of [TRIP, EV, NOTE, ITEM]) {
    const issues = Attachments.checkAttachmentLimits({ attachments: rows }, { tripId: 7, owner, kind: 'url', byteSize: null });
    assert.equal(issues.length > 0, block(owner) !== null, `${owner.type}: core と同じ境目`);
  }
  const per = Limits.imageMaxBytes;
  const n = Math.ceil(Limits.attachmentsPerTripMaxBytes / per);
  const full = Array.from({ length: n }, (_, i) => att(`f${i}`, { owner: { type: 'note', id: `n${i}` }, kind: 'image', url: null, relPath: `attachments/f${i}.png`, byteSize: per }));
  const view = S.attachmentLimitView(full, 7, EV);
  assert.deepEqual([view.block, view.count], ['total', 0], '別の持ち主の大きさも合計に入る');
  assert.equal(tJa(view.blockKeys.total, S.attachmentBlockParams(view, 'total')), `この旅行の添付の合計が上限（${view.tripMaxMb}MB）に達しています。旅行の「添付」の画面で、どれかを削除してください。`);
  assert.equal(tJa(view.blockKeys.count, S.attachmentBlockParams(view, 'count')), `この項目の添付は上限（${max}件）に達しています。追加するには、どれかを削除してください。`);
  const trip = S.attachmentLimitView([], 7, TRIP);
  assert.equal(trip.blockKeys.count, 'proplus.attachments.limit.count');
  assert.equal(trip.blockKeys.total, 'proplus.attachments.limit.total');
});

// ─── 持ち主が旅行の時は、足す前の版と同じ ─────────────────────────────────────────

const MIXED = [
  att('b', { createdAt: '2026-11-03T00:00:00.000Z' }), att('a', { createdAt: '2026-11-02T00:00:00.000Z', owner: EV }), att('c', { owner: NOTE }), att('d', { owner: ITEM }),
  att('other-trip', { tripId: 8 }), att('dead', { deletedAt: T0 }),
  att('img', { kind: 'image', url: null, relPath: 'attachments/img.png', byteSize: 1234 }),
];
const OLD_rows = (attachments, tripId) => attachments
  .filter((a) => a.deletedAt === null && a.tripId === tripId)
  .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id)));
const OLD_count = (attachments, tripId) => attachments.filter((a) => a.deletedAt === null && a.owner.type === 'trip' && a.tripId === tripId).length;
const OLD_block = (attachments, tripId) => {
  const codes = Attachments.checkAttachmentLimits({ attachments }, { tripId, owner: TRIP, kind: 'image', byteSize: 1 }).map((i) => i.code);
  return codes.includes('attachment.tooManyForOwner') ? 'count' : codes.includes('attachment.tripTotalTooLarge') ? 'total' : null;
};

test('持ち主が旅行の一覧・上限・空の文は、足す前の版と同じ（持ち主つきの行の補足の文だけが変わる）', () => {
  const sets = [[], MIXED, ...[4, 5, 6].map((n) => Array.from({ length: n }, (_, i) => att(`t${i}`)))];
  for (const attachments of sets) for (const tripId of [7, 8]) for (const actions of [S.ATTACHMENT_ACTIONS_ALL, S.ATTACHMENT_ACTIONS_NONE]) {
    const view = S.buildAttachmentsListView({ state: state(attachments), tripId, actions, owner: TRIP });
    const old = OLD_rows(attachments, tripId);
    assert.deepEqual(view.rows.map((r) => r.attachment.id), old.map((a) => a.id));
    assert.deepEqual([view.limit.count, view.limit.block, view.addBlock], [OLD_count(attachments, tripId), OLD_block(attachments, tripId), actions.add ? OLD_block(attachments, tripId) : null]);
    assert.deepEqual([view.empty, view.showAdd, view.canDelete], [old.length === 0 ? (actions.add ? 'invite' : 'plain') : null, actions.add, actions.delete]);
    assert.deepEqual([view.subtitle, view.readOnlyEmptyKey], [null, 'proplus.attachments.empty.readOnly']);
  }
});

test('行と詳細の補足：旅行の一覧は持ち主の題名つき・持ち主で絞った一覧は出さない・題名が引けなければ今の文', () => {
  const line = (r) => (r.ownerKey === null ? null : tJa(r.ownerKey, r.ownerParams));
  const trip = S.buildAttachmentRows(state(MIXED), 7, TRIP);
  assert.deepEqual(Object.fromEntries(trip.map((r) => [r.attachment.id, line(r)])), {
    img: null, b: null, a: '予定「夕食の予約」の添付', c: 'メモ「持ち物の覚書」の添付', d: '項目「傘」の添付',
  });
  assert.equal(line(S.buildAttachmentRows(state([att('g', { owner: { type: 'event', id: 'gone' } })]), 7, TRIP)[0]), '予定の添付');
  for (const [owner, id, sub] of [[EV, 'a', '予定「夕食の予約」の添付'], [NOTE, 'c', 'メモ「持ち物の覚書」の添付'], [ITEM, 'd', '項目「傘」の添付']]) {
    const view = S.buildAttachmentsListView({ state: state(MIXED), tripId: 7, actions: S.ATTACHMENT_ACTIONS_ALL, owner });
    assert.deepEqual(view.rows.map((r) => [r.attachment.id, line(r)]), [[id, null]], `${owner.type}: その持ち主の行だけ`);
    assert.equal(tJa(view.subtitle.key, view.subtitle.params), sub);
    assert.equal(view.readOnlyEmptyKey, 'proplus.attachments.empty.readOnlyOwner');
  }
  const detail = S.buildAttachmentDetail(att('a', { owner: EV }), S.ATTACHMENT_ACTIONS_ALL, { state: state() });
  assert.equal(line(detail), '予定「夕食の予約」の添付');
});

test('保存：URL も画像も、渡した持ち主へ付く。消えた持ち主・日常の買い物・渡し忘れは、どこへも付けずに「付ける先が見つかりません」', async () => {
  const draft = { title: 't', url: 'https://example.com/' };
  const s0 = deepFreeze(state());
  for (const owner of [TRIP, EV, NOTE, ITEM]) assert.deepEqual(O.buildSaveUrlOp({ tripId: 7, owner, draft })(s0, ctx()).value.owner, owner);
  const msg = tJa('proplus.attachments.error.ownerNotFound');
  for (const [owner, tripId] of [[{ type: 'event', id: 'gone' }, 7], [{ type: 'event', id: 'other' }, 7], [EV, 8], [DAILY, 7], [undefined, 7]]) {
    assert.deepEqual(O.buildSaveUrlOp({ tripId, owner, draft })(s0, ctx()), { ok: false, errors: [msg] }, `${JSON.stringify(owner)}/${tripId}`);
  }
  for (const owner of [TRIP, EV, NOTE, ITEM]) {
    const plan = S.planImageAdd({ canceled: false, assets: [{ uri: 'file:///a.png', mimeType: 'image/png' }] }, { tripId: 7, owner, title: 'p' });
    assert.deepEqual(plan.request.owner, owner);
    let got;
    await S.runImageAdd({ pick: async () => ({ canceled: false, assets: [{ uri: 'file:///a.png', mimeType: 'image/png' }] }), add: async (r) => { got = r; return { ok: true }; } }, { tripId: 7, owner, title: 'p' }, tJa);
    assert.deepEqual(got.owner, owner);
  }
  for (const code of ['attachment.ownerNotFound', 'attachment.ownerTripMismatch']) assert.equal(S.attachmentIssueMessage({ code }, tJa), msg);
});

test('同じ種類の別の持ち主の添付は、件数・一覧・上限のどれにも混ざらない（id まで比べる）', () => {
  const sibling = Array.from({ length: Limits.attachmentsPerOwner }, (_, i) => att(`s${i}`, { owner: { type: 'event', id: 'x2' } }));
  const rows = [...sibling, att('mine', { owner: EV })];
  assert.equal(W.countOwnerAttachments(rows, EV), 1);
  assert.deepEqual(S.buildAttachmentRows(state(rows), 7, EV).map((r) => r.attachment.id), ['mine']);
  const view = S.attachmentLimitView(rows, 7, EV);
  assert.deepEqual([view.count, view.block], [1, null]);
});

// 題名を出すには、画面が値と行を渡す必要がある（落とすと `{title}` が生のまま出るか、種類だけの古い文に戻る）
test('画面が持ち主の題名を渡している：一覧の行と題の下・詳細', () => {
  const screen = (name) => fs.readFileSync(new URL(`../../app/proplus/${name}.tsx`, import.meta.url), 'utf8');
  assert.match(screen('attachments'), /t\(row\.ownerKey, row\.ownerParams\)/);
  assert.match(screen('attachments'), /t\(view\.subtitle\.key, view\.subtitle\.params\)/);
  assert.match(screen('attachments-detail'), /buildAttachmentDetail\(attachment, actions, \{ state: data \}\)/);
  assert.match(screen('attachments-detail'), /t\(detail\.ownerKey, detail\.ownerParams\)/);
});
