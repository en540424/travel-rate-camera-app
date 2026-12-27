/**
 * PP-07 添付の画面（W-17）の純粋な部分：画面の状態（権利3段 × 読み込み × 旅行）・一覧・上限の全境目（数・1つの大きさ・旅行の合計・題名・URL の長さ）・URL の検査・
 * 失敗の文（core の issue code と辞書の対応）・画像の選び方（拡張子・小さくする前の依頼）・URL を開く・追加／詳細の画面の状態（notFound・別の旅行）・検索からの行き先・行き先の検査。
 * 期待はこのテストの中に独立に書く（実装の表を import して比べない）。上限の数は `PROPLUS_LIMITS`（`Limits`）から引き、ここへ数を書き写さない。
 * 設計書 §5-2・§5-3・§5-7・§6-2・INV-17・INV-24。engine の上での追加・削除・失敗・掃除は `attachments-engine-flow.test.mjs`。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Limits, V2 } from './proplus-v2-fixtures.mjs';

const S = await import('./attachments-screen-core.ts');
const O = await import('./attachments-ops-core.ts');
const F = await import('./screen-flow-core.ts');
const SS = await import('./search-screen-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, placeholdersOf, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const MIB = 1024 * 1024;
const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'newer_version' }, { status: 'blocked', reason: 'read_error' },
];
const T0 = '2026-11-01T00:00:00.000Z';
const OWNER_TRIP = { type: 'trip' };

const att = (id, over = {}) => ({
  id, createdAt: T0, updatedAt: T0, deletedAt: null, tripId: 1, owner: OWNER_TRIP, kind: 'url', title: id, relPath: null, url: 'https://example.com/', mime: null, byteSize: null, ...over,
});
const file = (id, bytes, over = {}) => att(id, { kind: 'image', relPath: `attachments/${id}.png`, url: null, mime: 'image/png', byteSize: bytes, ...over });
const stateWith = (attachments) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, attachments });
const codesOf = (issues) => issues.map((i) => i.code);

// ─── 画面の状態：権利3段 × 読み込み6 × PX-06 × 保存の結果 × 旅行 ───────────────────────────────

test('一覧の状態：アクセス4 × 読み込み6 × deleteIncomplete × saveUnknown × 旅行の有無の全組が、独立に書いた表と同じ（追加・削除は full の書ける組だけ）', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 1]) {
    n++;
    const got = S.resolveAttachmentsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, target: { kind: 'trip' } });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}`;
    const writable = access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty');
    let want;
    if (access === 'hidden') want = { kind: 'hidden' };
    else if (loadStatus.status === 'loading') want = { kind: 'loading' };
    else if (loadStatus.status === 'blocked') want = { kind: 'blocked', reason: loadStatus.reason };
    else if (deleteIncomplete) want = { kind: 'blocked', reason: 'read_error' };
    else if (access === 'upsell') want = { kind: 'upsell' };
    else if (tripId === null) want = { kind: 'noTrip', editable: writable };
    else {
      const editable = writable && !saveUnknown;
      want = { kind: 'ready', tripId: 1, owner: OWNER_TRIP, editable, actions: { add: editable, delete: editable }, notice: saveUnknown ? 'saveUnknown' : null };
    }
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 6 * 2 * 2 * 2);
});

test('権利3段 × 操作：full は追加・削除、read_only は見るだけ（追加・削除の入口なし・行は出る）、upsell は中身なし', () => {
  const ok = { status: 'ok' };
  const view = (access) => {
    const st = S.resolveAttachmentsScreen({ access, loadStatus: ok, deleteIncomplete: false, saveUnknown: false, tripId: 1, target: { kind: 'trip' } });
    return st.kind === 'ready' ? S.buildAttachmentsListView({ state: stateWith([att('a')]), tripId: 1, actions: st.actions, owner: { type: 'trip' } }) : st;
  };
  const full = view('full');
  assert.equal(full.showAdd, true);
  assert.equal(full.canDelete, true);
  const ro = view('read_only');
  assert.equal(ro.showAdd, false);
  assert.equal(ro.canDelete, false);
  assert.equal(ro.rows.length, 1, '見るだけでも行は出る（開ける）');
  assert.equal(ro.addBlock, null, '入口が無いので上限の案内も出さない');
  assert.deepEqual(view('upsell'), { kind: 'upsell' });
  assert.deepEqual(view('hidden'), { kind: 'hidden' });
  assert.equal(S.canEditAttachments('full', ok, false, false), true);
  assert.equal(S.canEditAttachments('full', { status: 'empty' }, false, false), true);
  assert.equal(S.canEditAttachments('read_only', ok, false, false), false);
  assert.equal(S.canEditAttachments('upsell', ok, false, false), false);
  assert.equal(S.canEditAttachments('full', ok, true, false), false, 'PX-06 の途中');
  assert.equal(S.canEditAttachments('full', ok, false, true), false, '保存の結果が分からない間');
  assert.equal(S.canEditAttachments('full', { status: 'loading' }, false, false), false);
  // H-X28 3-A で期待を変えた：旅行が無い時の案内の文は、書ける人にも見るだけの人にも同じ「進行中（使用中）の旅行がありません」の1つ
  // （以前は proplus.attachments.pickTrip / .readOnly を言い分けていた。文を共通にしたので、その2キーは辞書から消した）
  assert.equal(S.attachmentsNoTripMessageKey(true), 'proplus.ui.noTrip.message');
  assert.equal(S.attachmentsNoTripMessageKey(false), 'proplus.ui.noTrip.message');
});

test('追加の画面：見るだけは旅行・保存の結果に依らず denied。書ける人は旅行が要る・saveUnknown の間は writeBlocked', () => {
  const base = { deleteIncomplete: false, saveUnknown: false, attachmentId: null, attachments: [], deleting: false, target: { kind: 'trip' } };
  const ok = { status: 'ok' };
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'read_only', loadStatus: ok, tripId: null }), { kind: 'denied' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'read_only', loadStatus: ok, tripId: 1 }), { kind: 'denied' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'read_only', loadStatus: ok, tripId: 1, saveUnknown: true }), { kind: 'denied' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'full', loadStatus: ok, tripId: null }), { kind: 'noTrip' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'full', loadStatus: ok, tripId: 1 }), { kind: 'create', tripId: 1, owner: OWNER_TRIP });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'full', loadStatus: ok, tripId: 1, saveUnknown: true }), { kind: 'writeBlocked', notice: 'saveUnknown' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'upsell', loadStatus: ok, tripId: 1 }), { kind: 'upsell' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'hidden', loadStatus: ok, tripId: 1 }), { kind: 'hidden' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'full', loadStatus: { status: 'loading' }, tripId: 1 }), { kind: 'loading' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'full', loadStatus: { status: 'blocked', reason: 'invalid' }, tripId: 1 }), { kind: 'blocked', reason: 'invalid' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, access: 'full', loadStatus: ok, tripId: 1, deleteIncomplete: true }), { kind: 'blocked', reason: 'read_error' });
});

test('詳細の画面：notFound（無い id・削除済み・空の id）・別の旅行の添付は自身の旅行で開く・見るだけは削除なし・削除の保存の間は畳まない（deleting）', () => {
  const live = att('live', { tripId: 2 });
  const dead = att('dead', { deletedAt: T0 });
  const base = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, attachments: [live, dead], deleting: false };
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, attachmentId: 'nope' }), { kind: 'notFound' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, attachmentId: 'dead' }), { kind: 'notFound' });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, attachmentId: '' }), { kind: 'notFound' }, 'id が空の時は、空の追加フォームにしない');
  const other = S.resolveAttachmentEdit({ ...base, attachmentId: 'live' });
  assert.equal(other.kind, 'detail');
  assert.equal(other.tripId, 2, '添付自身の旅行');
  assert.deepEqual(other.actions, { add: true, delete: true });
  assert.equal(S.resolveAttachmentEdit({ ...base, attachmentId: 'live', tripId: null }).kind, 'detail', '旅行が未選択でも開ける');
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, attachmentId: 'live', access: 'read_only' }).actions, { add: false, delete: false });
  assert.deepEqual(S.resolveAttachmentEdit({ ...base, attachmentId: 'live', saveUnknown: true }).actions, { add: false, delete: false });
  assert.equal(S.resolveAttachmentEdit({ ...base, attachmentId: 'live', access: 'upsell' }).kind, 'upsell', '中身を出さない');
  // 削除を保存している間（deleting）は、削除済みの行も同じ添付として扱う
  assert.equal(S.resolveAttachmentEdit({ ...base, attachmentId: 'dead', deleting: true }).kind, 'detail');
  assert.equal(S.resolveAttachmentEdit({ ...base, attachmentId: 'nope', deleting: true }).kind, 'notFound');
  // 別の旅行の案内：同じ旅行なら無し・違えば名前（引けなければ名前なし）
  const trips = [{ id: 2, name: 'Paris' }, { id: 3, name: '  ' }];
  assert.equal(S.attachmentOtherTripNotice({ formTripId: 2, activeTripId: 2, trips }), null);
  assert.deepEqual(S.attachmentOtherTripNotice({ formTripId: 2, activeTripId: 1, trips }), { name: 'Paris' });
  assert.deepEqual(S.attachmentOtherTripNotice({ formTripId: 2, activeTripId: null, trips }), { name: 'Paris' });
  assert.deepEqual(S.attachmentOtherTripNotice({ formTripId: 9, activeTripId: 1, trips }), { name: null });
  assert.deepEqual(S.attachmentOtherTripNotice({ formTripId: 3, activeTripId: 1, trips }), { name: null }, '空白だけの名前は名前なし');
  assert.equal(S.pinOpenedTripId(4, 5), 4);
  assert.equal(S.pinOpenedTripId(null, 5), 5);
  assert.equal(S.pinOpenedTripId(null, null), null);
});

// ─── 一覧 ─────────────────────────────────────────────────────────────────────────

test('一覧：使用中の旅行の生きている添付だけ（持ち主を問わない）・作った順・種類・ホスト・大きさ（MB を小数1桁に切り上げ）・持ち主の種類', () => {
  const rows = S.buildAttachmentRows(stateWith([
    att('b', { createdAt: '2026-11-02T00:00:00.000Z', url: 'https://www.example.com:8443/path?q=1' }),
    file('a', 1, { createdAt: '2026-11-01T00:00:00.000Z' }),
    att('dead', { deletedAt: T0 }),
    att('other-trip', { tripId: 2 }),
    att('same-time-2', { createdAt: '2026-11-03T00:00:00.000Z', owner: { type: 'note', id: 'n1' } }),
    att('same-time-1', { createdAt: '2026-11-03T00:00:00.000Z', owner: { type: 'event', id: 'e1' } }),
  ]), 1, { type: 'trip' });
  assert.deepEqual(rows.map((r) => r.attachment.id), ['a', 'b', 'same-time-1', 'same-time-2']);
  assert.deepEqual(rows.map((r) => r.kindKey), ['proplus.attachments.kind.image', 'proplus.attachments.kind.url', 'proplus.attachments.kind.url', 'proplus.attachments.kind.url']);
  assert.deepEqual(rows.map((r) => r.host), [null, 'www.example.com:8443', 'example.com', 'example.com']);
  assert.deepEqual(rows.map((r) => r.sizeMb), ['0.1', null, null, null]);
  assert.deepEqual(rows.map((r) => r.ownerKey), [null, null, 'proplus.attachments.owner.event', 'proplus.attachments.owner.note']);
  assert.equal(S.buildAttachmentRows(stateWith([att('l', { owner: { type: 'listItem', id: 'x' } })]), 1, { type: 'trip' })[0].ownerKey, 'proplus.attachments.owner.listItem');
  assert.equal(S.formatMegabytes(MIB), '1.0');
  assert.equal(S.formatMegabytes(MIB + 1), '1.1');
  assert.equal(S.formatMegabytes(Limits.imageMaxBytes), `${Limits.imageMaxBytes / MIB}.0`);
  assert.equal(S.urlHost('http://example.com/'), null, 'https 以外はホストを出さない');
  assert.equal(S.urlHost(null), null);
  assert.equal(S.countLiveAttachments(stateWith([att('a'), att('b', { deletedAt: T0 }), att('c', { tripId: 3 })])), 2, '全旅行の生きている数');
  // 空の見せ方
  assert.equal(S.buildAttachmentsListView({ state: stateWith([]), tripId: 1, actions: S.ATTACHMENT_ACTIONS_ALL, owner: { type: 'trip' } }).empty, 'invite');
  assert.equal(S.buildAttachmentsListView({ state: stateWith([]), tripId: 1, actions: S.ATTACHMENT_ACTIONS_NONE, owner: { type: 'trip' } }).empty, 'plain');
  assert.equal(S.buildAttachmentsListView({ state: stateWith([att('a')]), tripId: 1, actions: S.ATTACHMENT_ACTIONS_ALL, owner: { type: 'trip' } }).empty, null);
});

// ─── 上限（§5-7）の全境目 ─────────────────────────────────────────────────────────

test('上限：旅行を持ち主とする添付の数。上限−1 件までは追加できる・ちょうど上限で止まる・他の旅行・削除済み・他の持ち主は数えない', () => {
  const max = Limits.attachmentsPerOwner;
  const many = (n, over = {}) => Array.from({ length: n }, (_, i) => att(`u${i}`, over));
  assert.equal(S.attachmentLimitView(many(max - 1), 1, { type: 'trip' }).block, null);
  assert.equal(S.attachmentLimitView(many(max), 1, { type: 'trip' }).block, 'count');
  assert.equal(S.attachmentLimitView(many(max + 1), 1, { type: 'trip' }).block, 'count');
  assert.equal(S.attachmentLimitView(many(max, { tripId: 2 }), 1, { type: 'trip' }).block, null, '別の旅行は数えない');
  assert.equal(S.attachmentLimitView(many(max, { deletedAt: T0 }), 1, { type: 'trip' }).block, null, '削除済みは数えない');
  assert.equal(S.attachmentLimitView(many(max, { owner: { type: 'note', id: 'n' } }), 1, { type: 'trip' }).block, null, '旅行以外の持ち主は数えない');
  for (const over of [{ tripId: 2 }, { deletedAt: T0 }, { owner: { type: 'note', id: 'n' } }]) assert.equal(S.attachmentLimitView(many(max, over), 1, { type: 'trip' }).count, 0, `表示の数も数えない: ${JSON.stringify(over)}`);
  const v = S.attachmentLimitView(many(max - 1), 1, { type: 'trip' });
  assert.equal(v.count, max - 1);
  assert.equal(v.max, max);
  assert.equal(v.imageMaxMb * MIB, Limits.imageMaxBytes);
  assert.equal(v.tripMaxMb * MIB, Limits.attachmentsPerTripMaxBytes);
  assert.equal(v.urlMax, Limits.attachmentUrlMax);
});

test('上限：旅行の合計。合計が上限ちょうどなら止まる（もう1バイトも足せない）・上限−1 なら通る・別の旅行・削除済みは数えない・数と合計の両方なら数を先に言う', () => {
  const total = Limits.attachmentsPerTripMaxBytes;
  const per = Limits.imageMaxBytes;
  // 持ち主を分けて数の上限を避ける（ノートの持ち主ごとに1つ）
  const fill = (bytes, over = {}) => {
    const rows = [];
    let left = bytes;
    let i = 0;
    while (left > 0) {
      const b = Math.min(per, left);
      rows.push(file(`f${i}`, b, { owner: { type: 'note', id: `n${i}` }, ...over }));
      left -= b;
      i++;
    }
    return rows;
  };
  assert.equal(S.attachmentLimitView(fill(total), 1, { type: 'trip' }).block, 'total');
  assert.equal(S.attachmentLimitView(fill(total - 1), 1, { type: 'trip' }).block, null);
  assert.equal(S.attachmentLimitView(fill(total, { tripId: 2 }), 1, { type: 'trip' }).block, null);
  assert.equal(S.attachmentLimitView(fill(total, { deletedAt: T0 }), 1, { type: 'trip' }).block, null);
  // 数と合計の両方なら、数の上限を先に言う
  const five = Array.from({ length: Limits.attachmentsPerOwner }, (_, i) => file(`t${i}`, per));
  const both = [...five, ...fill(total)];
  assert.equal(S.attachmentLimitView(both, 1, { type: 'trip' }).block, 'count');
  // 案内の文の値
  const v = S.attachmentLimitView([], 1, { type: 'trip' });
  assert.deepEqual(S.attachmentBlockParams(v, 'count'), { max: Limits.attachmentsPerOwner });
  assert.deepEqual(S.attachmentBlockParams(v, 'total'), { maxMb: v.tripMaxMb });
});

test('上限：core の判定の全境目＝1つの大きさ（画像・PDF のちょうど・1バイト超）・合計（ちょうど・1バイト超）・数（上限−1・上限）', () => {
  const c = clock();
  const add = (s, input) => Attachments.addAttachment(s, { tripId: 1, owner: OWNER_TRIP, ...input }, c);
  const img = (id, bytes) => ({ id, kind: 'image', title: id, relPath: `attachments/${id}.png`, byteSize: bytes });
  // 1つの大きさ：画像・ファイルの別々の上限
  assert.equal(add(V2.EMPTY_PROPLUS_STATE_V2, img('i1', Limits.imageMaxBytes)).ok, true, '画像：ちょうど');
  const over = add(V2.EMPTY_PROPLUS_STATE_V2, img('i2', Limits.imageMaxBytes + 1));
  assert.deepEqual(codesOf(over.issues), ['attachment.fileTooLarge']);
  assert.deepEqual(over.issues[0].params, { maxBytes: Limits.imageMaxBytes });
  assert.equal(add(V2.EMPTY_PROPLUS_STATE_V2, { id: 'p1', kind: 'pdf', title: 'p', relPath: 'attachments/p1.pdf', byteSize: Limits.fileMaxBytes }).ok, true, 'PDF：ちょうど');
  assert.deepEqual(codesOf(add(V2.EMPTY_PROPLUS_STATE_V2, { id: 'p2', kind: 'pdf', title: 'p', relPath: 'attachments/p2.pdf', byteSize: Limits.fileMaxBytes + 1 }).issues), ['attachment.fileTooLarge']);
  // 合計：他の持ち主の添付で埋めておき、旅行の持ち主の1つで上限ちょうど・1バイト超を試す
  const per = Limits.imageMaxBytes;
  const total = Limits.attachmentsPerTripMaxBytes;
  const half = Math.floor(per / 2);
  const fillers = [];
  let used = 0;
  for (let i = 0; used + per <= total - per; i++) {
    fillers.push(file(`x${i}`, per, { owner: { type: 'note', id: `n${i}` } }));
    used += per;
  }
  fillers.push(file('xh', half, { owner: { type: 'note', id: 'nh' } }));
  used += half;
  const room = total - used;
  assert.ok(room > 0 && room <= per, '残りは1つの上限以内（この試験の前提）');
  const base = stateWith(fillers);
  const exact = add(base, img('t1', room));
  assert.equal(exact.ok, true, '合計：ちょうど上限');
  assert.deepEqual(codesOf(add(base, img('t2', room + 1)).issues), ['attachment.tripTotalTooLarge'], '合計：1バイト超');
  assert.deepEqual(codesOf(add(exact.state, img('t3', 1)).issues), ['attachment.tripTotalTooLarge'], '合計：上限に達した後は1バイトも足せない');
  // 数：上限−1 件あれば足せる・上限ちょうどで止まる
  const some = (n) => stateWith(Array.from({ length: n }, (_, i) => att(`s${i}`)));
  assert.equal(add(some(Limits.attachmentsPerOwner - 1), { id: 'u1', kind: 'url', title: 'u', url: 'https://example.com/' }).ok, true);
  const full = add(some(Limits.attachmentsPerOwner), { id: 'u2', kind: 'url', title: 'u', url: 'https://example.com/' });
  assert.deepEqual(codesOf(full.issues), ['attachment.tooManyForOwner']);
  assert.deepEqual(full.issues[0].params, { max: Limits.attachmentsPerOwner });
});

// ─── 入力（題名・URL）の検査 ───────────────────────────────────────────────────────

test('題名：空・空白だけは不可・上限ちょうどは可・1文字超えは不可（絵文字1つ＝1文字）・残りの文字数', () => {
  const max = Limits.attachmentTitleMax;
  const chk = (title, mode = 'url', url = 'https://example.com/') => S.checkAttachmentDraft({ title, url }, mode);
  assert.deepEqual(codesOf(chk('').issues), ['attachment.titleRequired']);
  assert.deepEqual(codesOf(chk('   ').issues), ['attachment.titleRequired']);
  assert.equal(chk('a'.repeat(max)).canSave, true);
  assert.equal(chk('a'.repeat(max)).titleRemaining, 0);
  assert.equal(chk('a'.repeat(max + 1)).canSave, false);
  assert.equal(chk('a'.repeat(max + 1)).titleOver, true);
  assert.equal(chk('a'.repeat(max + 1)).titleRemaining, -1);
  assert.deepEqual(codesOf(chk('a'.repeat(max + 1)).issues), ['attachment.titleTooLong']);
  assert.equal(chk('😀'.repeat(max)).canSave, true, '絵文字は1文字');
  assert.equal(chk('😀'.repeat(max + 1)).canSave, false);
  assert.equal(chk(` ${'a'.repeat(max)} `).canSave, true, '前後の空白は数えない');
  assert.equal(chk('ok', 'image', '').canSave, true, '画像は URL を見ない');
  assert.equal(chk('', 'image', '').canSave, false, '画像でも題名は要る');
});

test('URL：https だけ。http・javascript・mailto・file・data・tel・ftp・相対・空・空白入りは不可。長さの上限ちょうどは可・1つ超えは不可（コードポイント）', () => {
  const max = Limits.attachmentUrlMax;
  const ok = (u) => S.checkAttachmentDraft({ title: 't', url: u }, 'url').canSave;
  for (const u of ['https://example.com', 'https://example.com/a?b=c#d', 'HTTPS://EXAMPLE.COM/', 'https://1.2.3.4:8443/x', '  https://example.com/  ']) assert.equal(ok(u), true, u);
  for (const u of [
    '', '   ', 'http://example.com/', 'javascript:alert(1)', 'mailto:a@example.com', 'file:///etc/passwd', 'data:text/html,x', 'tel:123', 'ftp://example.com/',
    'example.com', '//example.com/', '/proplus', 'https://', 'https://exa mple.com/', 'ｈttps://example.com/', 'x-https://example.com', 'ws://example.com/', 'about:blank',
    'https://例え.jp/',
  ]) assert.equal(ok(u), false, JSON.stringify(u));
  const head = 'https://example.com/';
  assert.equal(ok(head + 'a'.repeat(max - head.length)), true, '長さ：ちょうど');
  assert.equal(ok(head + 'a'.repeat(max - head.length + 1)), false, '長さ：1つ超え');
  // 長さは直した後の href で見る（絵文字は %F0%9F%98%80 の 12 文字になる。表は attachments-url-strict.test.mjs）
  assert.equal(ok(head + '😀'.repeat(Math.floor((max - head.length) / 12))), true, '絵文字は href で 12 文字');
  assert.equal(ok(head + '😀'.repeat(Math.floor((max - head.length) / 12) + 1)), false);
  // 入力欄の見せ方：空は「不正」と出さない（まだ入力していない）・入力したのに通らなければ出す
  assert.equal(S.checkAttachmentDraft({ title: 't', url: '' }, 'url').urlInvalid, false);
  assert.equal(S.checkAttachmentDraft({ title: 't', url: 'http://x.com' }, 'url').urlInvalid, true);
  assert.equal(S.checkAttachmentDraft({ title: 't', url: 'https://x.com' }, 'url').urlInvalid, false);
  assert.equal(S.checkAttachmentDraft({ title: 't', url: 'bad' }, 'image').canSave, true);
  assert.equal(S.checkAttachmentDraft({ title: 't', url: 'bad' }, 'image').urlInvalid, false);
});

test('追加の部品：書ける・保存中でない・入力が通る・上限で止まっていない時だけ押せる。触れない時は下書きを変えない', () => {
  const draft = { title: 'T', url: 'https://example.com/' };
  const c = (over) => S.attachmentAddControls({ mode: 'url', editable: true, busy: false, draft, block: null, ...over });
  assert.equal(c({}).saveEnabled, true);
  assert.equal(c({ editable: false }).saveEnabled, false);
  assert.equal(c({ editable: false }).fieldsEditable, false);
  assert.equal(c({ busy: true }).saveEnabled, false);
  assert.equal(c({ block: 'count' }).saveEnabled, false);
  assert.equal(c({ block: 'total' }).saveEnabled, false);
  assert.equal(c({ draft: { title: '', url: 'https://example.com/' } }).saveEnabled, false);
  assert.equal(c({ draft: { title: 'T', url: 'http://example.com/' } }).saveEnabled, false);
  assert.equal(c({ mode: 'image', draft: { title: 'T', url: '' } }).saveEnabled, true);
  assert.equal(c({ mode: 'image' }).showUrlField, false);
  assert.equal(c({}).showUrlField, true);
  assert.equal(c({ mode: 'image' }).saveLabel, 'proplus.attachments.image.pick');
  assert.equal(c({}).saveLabel, 'proplus.ui.add');
  const d = Object.freeze({ title: 'a', url: 'b' });
  assert.deepEqual(S.applyAttachmentPatch(d, { title: 'x' }, true), { title: 'x', url: 'b' });
  assert.equal(S.applyAttachmentPatch(d, { title: 'x' }, false), d);
  assert.equal(S.parseAddMode('url'), 'url');
  for (const v of ['image', 'URL', '', undefined, null, ['url'], 3]) assert.equal(S.parseAddMode(v), 'image');
});

// ─── 失敗の文 ─────────────────────────────────────────────────────────────────────

test('失敗の文：core の attachment.* の code が辞書のキーに対応する（上限の数・MB を文に入れる）。知らない code は一般の失敗の文。{max}・{maxMb} が生のまま出ない', () => {
  const every = [
    ['attachment.notFound', undefined], ['attachment.titleRequired', undefined], ['attachment.titleTooLong', { max: Limits.attachmentTitleMax }],
    ['attachment.urlInvalid', undefined], ['attachment.tooManyForOwner', { max: Limits.attachmentsPerOwner }],
    ['attachment.fileTooLarge', { maxBytes: Limits.imageMaxBytes }], ['attachment.tripTotalTooLarge', { maxBytes: Limits.attachmentsPerTripMaxBytes }],
    ['attachment.sizeInvalid', undefined],
  ];
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const [code, params] of every) {
      const msg = S.attachmentIssueMessage({ code, params }, t);
      assert.ok(msg.length > 0 && !/\{\w+\}/.test(msg), `${lang} ${code}: ${msg}`);
    }
    assert.equal(S.attachmentIssueMessage({ code: 'attachment.pathInvalid' }, t), t('proplus.error.saveFailed'), `${lang}: 知らない code`);
    assert.equal(S.attachmentIssueMessage({ code: 'attachment.idDuplicate' }, t), t('proplus.error.saveFailed'));
  }
  // 値の入れ方（MB は整数・バイトから）
  assert.equal(
    S.attachmentIssueMessage({ code: 'attachment.fileTooLarge', params: { maxBytes: Limits.imageMaxBytes } }, tJa),
    tJa('proplus.attachments.error.fileTooLarge', { maxMb: Limits.imageMaxBytes / MIB }),
  );
  assert.equal(
    S.attachmentIssueMessage({ code: 'attachment.tripTotalTooLarge', params: { maxBytes: Limits.attachmentsPerTripMaxBytes } }, tJa),
    tJa('proplus.attachments.error.tripTotalTooLarge', { maxMb: Limits.attachmentsPerTripMaxBytes / MIB }),
  );
  assert.equal(
    S.attachmentIssueMessage({ code: 'attachment.tooManyForOwner', params: { max: Limits.attachmentsPerOwner } }, tJa),
    tJa('proplus.attachments.error.tooManyForOwner', { max: Limits.attachmentsPerOwner }),
  );
  assert.equal(S.attachmentIssueMessage({ code: 'attachment.urlInvalid' }, tJa), tJa('proplus.attachments.error.urlInvalid', { max: Limits.attachmentUrlMax }), 'URL の長さの上限を文に入れる');
  assert.ok(S.attachmentIssueMessage({ code: 'attachment.tooManyForOwner', params: { max: Limits.attachmentsPerOwner } }, tJa).includes(String(Limits.attachmentsPerOwner)));
  assert.ok(S.attachmentIssueMessage({ code: 'attachment.fileTooLarge', params: { maxBytes: Limits.imageMaxBytes } }, tJa).includes(String(Limits.imageMaxBytes / MIB)));
});

test('辞書：proplus.attachments.* は13言語で同じキー・同じ補間名。画面・core が使うキーが全部ある', () => {
  const keys = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('proplus.attachments.')).sort();
  assert.ok(keys.length >= 40);
  const ph = (v) => (typeof v === 'string' ? placeholdersOf(v) : [...new Set(Object.values(v).flatMap((x) => placeholdersOf(x)))]).filter((x) => x !== 'count' || typeof v === 'string').sort();
  for (const lang of APP_LANGUAGES) {
    const mine = Object.keys(DICTIONARIES[lang]).filter((k) => k.startsWith('proplus.attachments.')).sort();
    assert.deepEqual(mine, keys, lang);
    for (const k of keys) assert.deepEqual(ph(DICTIONARIES[lang][k]), ph(DICTIONARIES.ja[k]), `${lang} ${k}`);
  }
  const used = new Set();
  for (const p of ['src/app/proplus/attachments.tsx', 'src/app/proplus/attachments-add.tsx', 'src/app/proplus/attachments-detail.tsx', 'src/lib/proplus/trip-hub-screen-core.ts', 'src/app/proplus/_layout.tsx',
    'src/lib/proplus/attachments-screen-core.ts', 'src/lib/proplus/attachments-ops-core.ts']) {
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/'(proplus\.attachments\.[A-Za-z.]+)'/g)) used.add(m[1]);
  }
  assert.ok(used.size >= 30);
  for (const k of used) assert.ok(Object.hasOwn(DICTIONARIES.ja, k), `${k} が辞書にある`);
  for (const k of [...Object.values(S.ATTACHMENT_ISSUE_KEYS), ...Object.values(S.ATTACHMENT_KIND_KEYS), ...Object.values(S.ATTACHMENT_OWNER_KEYS), ...Object.values(S.ATTACHMENT_BLOCK_KEYS),
    ...Object.values(S.ATTACHMENT_DELETE_KEYS), ...Object.values(S.ATTACHMENT_WRITE_NOTICE_KEYS), ...Object.values(S.OPEN_URL_ERROR_KEYS)]) {
    assert.ok(Object.hasOwn(DICTIONARIES.ja, k), k);
  }
});

// ─── URL を外のアプリで開く ───────────────────────────────────────────────────────

test('URL を開く：https の URL だけ開く（保存してある値でも開く直前にもう一度検べる）。開けない・失敗は結果で返す', async () => {
  const calls = [];
  const deps = (over = {}) => ({ canOpen: async (u) => { calls.push(['can', u]); return true; }, open: async (u) => { calls.push(['open', u]); }, ...over });
  assert.equal(await S.openHttpsUrl(deps(), 'https://example.com/a'), 'opened');
  assert.deepEqual(calls, [['can', 'https://example.com/a'], ['open', 'https://example.com/a']]);
  calls.length = 0;
  for (const bad of ['javascript:alert(1)', 'mailto:a@b.c', 'file:///x', 'http://example.com/', '', null, undefined, 42, {}, 'https://']) {
    assert.equal(await S.openHttpsUrl(deps(), bad), 'invalid', String(bad));
  }
  assert.equal(calls.length, 0, '通らない値は canOpen も open も呼ばない');
  assert.equal(await S.openHttpsUrl(deps({ canOpen: async () => false }), 'https://example.com/'), 'unavailable');
  assert.equal(await S.openHttpsUrl(deps({ open: async () => { throw new Error('x'); } }), 'https://example.com/'), 'failed');
  assert.equal(await S.openHttpsUrl(deps({ canOpen: async () => { throw new Error('x'); } }), 'https://example.com/'), 'failed');
  assert.equal(S.openOutcomeMessage('opened', tJa), null);
  assert.equal(S.openOutcomeMessage('invalid', tJa), tJa('proplus.attachments.error.urlInvalid', { max: Limits.attachmentUrlMax }));
  assert.equal(S.openOutcomeMessage('unavailable', tJa), tJa('proplus.attachments.error.openFailed'));
  assert.equal(S.openOutcomeMessage('failed', tJa), tJa('proplus.attachments.error.openFailed'));
  // 詳細：種類が URL で https の時だけ開く先を持つ
  const d = (a) => S.buildAttachmentDetail(a, S.ATTACHMENT_ACTIONS_ALL);
  assert.equal(d(att('u')).openUrl, 'https://example.com/');
  assert.equal(d(att('u', { url: 'http://example.com/' })).openUrl, null);
  assert.equal(d(att('u', { url: 'javascript:alert(1)' })).openUrl, null);
  assert.equal(d(file('f', 5, { url: 'https://example.com/' })).openUrl, null, '画像の行は URL を開かない');
  assert.equal(d(file('f', 5)).imageRelPath, 'attachments/f.png');
  assert.equal(d(file('f', 5, { relPath: 'attachments/../x.png' })).imageRelPath, null, '相対パスの検査を通らない画像は出さない');
  assert.equal(d(att('u')).imageRelPath, null);
  assert.equal(S.buildAttachmentDetail(att('u'), S.ATTACHMENT_ACTIONS_NONE).canDelete, false);
  assert.equal(d(att('u')).canDelete, true);
});

// ─── 画像の選び方（拡張子・上限は engine） ────────────────────────────────

test('画像の選び方：取り消しは何も保存しない・MIME から拡張子・MIME が無ければファイル名の拡張子・知らない形式は断る・大きさが分かれば渡す（小さくするのは runImageAdd）', () => {
  const plan = (picked) => S.planImageAdd(picked, { tripId: 1, owner: { type: 'trip' }, title: 'T' });
  assert.deepEqual(plan({ canceled: true, assets: null }), { kind: 'canceled' });
  assert.deepEqual(plan({ canceled: true, assets: [{ uri: 'file:///x.jpg' }] }), { kind: 'canceled' });
  for (const picked of [{ canceled: false, assets: [] }, { canceled: false, assets: null }, { canceled: false }, { canceled: false, assets: [{ uri: '' }] }, { canceled: false, assets: [{ uri: 3 }] }]) {
    assert.equal(plan(picked).kind, 'invalid');
    assert.equal(plan(picked).messageKey, 'proplus.attachments.error.pickFailed');
  }
  const add = plan({ canceled: false, assets: [{ uri: 'file:///cache/p.HEIC', mimeType: 'image/heic', fileName: 'p.HEIC', fileSize: 1234 }] });
  assert.deepEqual(add, { kind: 'add', request: { kind: 'image', tripId: 1, owner: { type: 'trip' }, title: 'T', sourceUri: 'file:///cache/p.HEIC', ext: 'heic', mime: 'image/heic', byteSize: 1234 } });
  const exts = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heif': 'heif', 'image/jpg': 'jpg' };
  for (const [mime, ext] of Object.entries(exts)) assert.equal(plan({ canceled: false, assets: [{ uri: 'file:///a', mimeType: mime }] }).request.ext, ext, mime);
  assert.equal(plan({ canceled: false, assets: [{ uri: 'file:///a', fileName: 'x.JPEG' }] }).request.ext, 'jpeg');
  assert.equal(plan({ canceled: false, assets: [{ uri: 'file:///a', fileName: 'x.JPEG' }] }).request.mime, null);
  for (const asset of [{ mimeType: 'image/tiff' }, { mimeType: 'video/mp4' }, {}, { fileName: 'x.exe' }, { mimeType: 'image/tiff', fileName: 'x.png' }]) {
    const r = plan({ canceled: false, assets: [{ uri: 'file:///a', ...asset }] });
    assert.equal(r.kind, 'invalid', JSON.stringify(asset));
    assert.equal(r.messageKey, 'proplus.attachments.error.unsupportedImage');
  }
  for (const size of [0, -1, 1.5, '12', NaN, null, undefined]) assert.equal(plan({ canceled: false, assets: [{ uri: 'file:///a', mimeType: 'image/png', fileSize: size }] }).request.byteSize, null, String(size));
  // 画像の拡張子の長さは attachmentRelPath が切る
  assert.ok(Attachments.attachmentRelPath('id', 'a'.repeat(20)).length <= 'attachments/id.'.length + Limits.attachmentExtMaxLength);
});

test('画像の追加の流れ（runImageAdd）：題名が通らなければ選ばない・取り消しは stay・選べない・追加の失敗は issues を辞書の文にして返す・投げても投げない', async () => {
  const log = [];
  const pick = (r) => async () => { log.push('pick'); if (r instanceof Error) throw r; return r; };
  const okAsset = { canceled: false, assets: [{ uri: 'file:///a.png', mimeType: 'image/png', fileSize: 10 }] };
  const mk = (over = {}) => ({ pick: pick(okAsset), add: async (req) => { log.push(['add', req.title, req.byteSize]); return { ok: true, value: att('new') }; }, ...over });
  // 題名が空・長すぎ：選ばない・追加しない
  let r = await S.runImageAdd(mk(), { tripId: 1, owner: { type: 'trip' }, title: '  ' }, tJa);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.attachments.error.titleRequired')] });
  assert.deepEqual(log, []);
  r = await S.runImageAdd(mk(), { tripId: 1, owner: { type: 'trip' }, title: 'x'.repeat(Limits.attachmentTitleMax + 1) }, tJa);
  assert.equal(r.ok, false);
  assert.deepEqual(log, []);
  // 題名が上限ちょうどなら進む
  r = await S.runImageAdd(mk(), { tripId: 1, owner: { type: 'trip' }, title: 'x'.repeat(Limits.attachmentTitleMax) }, tJa);
  assert.deepEqual(r, { ok: true });
  log.length = 0;
  // 成功（題名は前後の空白を除いて渡す）
  r = await S.runImageAdd(mk(), { tripId: 1, owner: { type: 'trip' }, title: ' 切符 ' }, tJa);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(log, ['pick', ['add', '切符', 10]]);
  // 取り消し：成功だが画面に残る（stay）・追加しない
  log.length = 0;
  r = await S.runImageAdd(mk({ pick: pick({ canceled: true, assets: null }) }), { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(r, { ok: true, stay: true });
  assert.deepEqual(log, ['pick']);
  // 選べない（投げる）・使えない画像
  r = await S.runImageAdd(mk({ pick: pick(new Error('x')) }), { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.attachments.error.pickFailed')] });
  r = await S.runImageAdd(mk({ pick: pick({ canceled: false, assets: [{ uri: 'file:///a.tif', mimeType: 'image/tiff' }] }) }), { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.attachments.error.unsupportedImage')] });
  // 追加の失敗：issues があれば具体の文・無ければ errors
  r = await S.runImageAdd(mk({ add: async () => ({ ok: false, reason: 'issues', errors: ['generic'], issues: [{ code: 'attachment.fileTooLarge', params: { maxBytes: Limits.imageMaxBytes } }] }) }), { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.attachments.error.fileTooLarge', { maxMb: Limits.imageMaxBytes / MIB })] });
  r = await S.runImageAdd(mk({ add: async () => ({ ok: false, reason: 'file', errors: ['generic file'] }) }), { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(r, { ok: false, errors: ['generic file'] });
  r = await S.runImageAdd(mk({ add: async () => ({ ok: false, reason: 'issues', errors: ['g'], issues: [] }) }), { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(r, { ok: false, errors: ['g'] });
  r = await S.runImageAdd(mk({ add: async () => { throw new Error('boom'); } }), { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.error.saveFailed')] });
});

// ─── 操作の組み立て（URL の追加・削除）。入力を書き換えない ─────────────────────────────

test('URL の追加の操作：https の URL を足す（前後の空白は除く）・通らなければ辞書の文・削除はファイルの相対パスを返す（URL の添付は無し）', () => {
  const ctx = () => ({ ...clock(), t: tJa });
  const s0 = deepFreeze(stateWith([]));
  const r = O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: ' 予約 ', url: ' https://example.com/x ' } })(s0, ctx());
  assert.equal(r.ok, true);
  assert.deepEqual([r.value.title, r.value.url, r.value.kind, r.value.owner, r.value.tripId, r.value.relPath, r.value.byteSize], ['予約', 'https://example.com/x', 'url', OWNER_TRIP, 1, null, null]);
  assert.equal(r.state.attachments.length, 1);
  assert.equal(s0.attachments.length, 0, '入力の状態を書き換えない');
  const bad = O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: 'x', url: 'http://example.com/' } })(s0, ctx());
  assert.deepEqual(bad, { ok: false, errors: [tJa('proplus.attachments.error.urlInvalid', { max: Limits.attachmentUrlMax })] });
  const two = O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: '', url: 'http://x' } })(s0, ctx());
  assert.equal(two.ok, false);
  assert.equal(two.errors.length, 2, '題名と URL の両方の理由');
  const full = stateWith(Array.from({ length: Limits.attachmentsPerOwner }, (_, i) => att(`s${i}`)));
  assert.deepEqual(O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: 'x', url: 'https://example.com/' } })(full, ctx()).errors, [tJa('proplus.attachments.error.tooManyForOwner', { max: Limits.attachmentsPerOwner })]);
  // 削除
  const withFile = deepFreeze(stateWith([file('f', 5), att('u')]));
  const d = O.buildRemoveAttachmentOp('f')(withFile, ctx());
  assert.equal(d.ok, true);
  assert.deepEqual(d.removedAttachmentPaths, ['attachments/f.png']);
  assert.notEqual(d.state.attachments.find((a) => a.id === 'f').deletedAt, null, '論理削除');
  assert.equal(d.state.attachments.length, 2, '行は消さない');
  assert.deepEqual(O.buildRemoveAttachmentOp('u')(withFile, ctx()).removedAttachmentPaths, [], 'URL の添付はファイルが無い');
  const nf = O.buildRemoveAttachmentOp('nope')(withFile, ctx());
  assert.deepEqual(nf, { ok: false, errors: [tJa('proplus.attachments.error.notFound')] }, 'notFound');
  assert.equal(O.buildRemoveAttachmentOp('f')(d.state, ctx()).ok, false, '削除済みをもう一度削除できない');
  // パスの検査を通らない行は、論理削除だけしてパスを返さない（アプリの外のパスを消さない）
  const evil = stateWith([file('e', 5, { relPath: 'attachments/../../x.png' })]);
  const er = O.buildRemoveAttachmentOp('e')(evil, ctx());
  assert.equal(er.ok, true);
  assert.deepEqual(er.removedAttachmentPaths, []);
});

// ─── 画面の流れ（stay）・行き先の検査・検索 ────────────────────────────────────────

test('流れ：成功で stay なら、離れる設定でも離れず理由も出さない（取り消し）。stay が true でない値は効かない', async () => {
  const ctxOf = (leaveOnSuccess) => ({ focused: true, leaveOnSuccess, fallbackError: 'E' });
  assert.deepEqual(F.settleApply({ ok: true, stay: true }, ctxOf(true)), { action: 'done', errors: [] });
  assert.deepEqual(F.settleApply({ ok: true }, ctxOf(true)), { action: 'leave', errors: [] });
  assert.deepEqual(F.settleApply({ ok: true, stay: false }, ctxOf(true)), { action: 'leave', errors: [] });
  assert.equal(F.settleApply({ ok: false, stay: true, errors: ['x'] }, ctxOf(true)).action, 'failed', '失敗は stay に関わらず失敗');
  assert.deepEqual(F.normalizeApplyResult({ ok: true, stay: true }), { ok: true, stay: true });
  assert.deepEqual(F.normalizeApplyResult({ ok: true, stay: 'yes' }), { ok: true }, 'true だけ通す');
  assert.deepEqual(F.normalizeApplyResult({ ok: true, errors: ['a'], stay: true }), { ok: true, errors: ['a'], stay: true });
  // runApplyFlow を通して：取り消しは離れず、門と忙しい印を戻す
  const seen = { leave: 0, busy: [], errors: null };
  const out = await F.runApplyFlow({
    gate: F.createBusyGate(), deferral: F.createLeaveDeferral(), apply: async () => ({ ok: true, stay: true }), isFocused: () => true, fallbackError: 'E', unavailableError: 'U',
    leaveOnSuccess: true, onBusy: (b) => seen.busy.push(b), onErrors: (e) => { seen.errors = e; }, onLeave: () => { seen.leave++; }, onStay: () => {},
  });
  assert.equal(out, 'done');
  assert.equal(seen.leave, 0);
  assert.equal(seen.busy.at(-1), false, '忙しい印を戻す');
  assert.deepEqual(seen.errors, []);
});

test('行き先の検査（internalHref）：アプリの中のパス・{ pathname: 内部のパス } だけ通し、外へ出る値（mailto・https・//host・空・非文字列）は /proplus に替える', () => {
  const FB = F.INTERNAL_HREF_FALLBACK;
  assert.equal(FB, '/proplus');
  for (const p of ['/proplus/notes-edit', '/proplus', '/', '/trip-list', '/(tabs)/history', '/proplus/a_b-c/[id]']) {
    assert.equal(F.internalHref(p), p, p);
    assert.equal(F.isInternalPath(p), true, p);
  }
  for (const p of ['mailto:?body=x', 'https://example.com/', 'http://x', '//evil.example.com/', '//evil', '//localhost/x', '//', '', 'proplus', '/a b', '/a?x=1', '/a#h', '/a:b', '/a\\b', ' /a', '/a\n', 'javascript:alert(1)', 'tel:1']) {
    assert.equal(F.isInternalPath(p), false, JSON.stringify(p));
    assert.equal(F.internalHref(p), FB, JSON.stringify(p));
  }
  const obj = { pathname: '/proplus/lists-edit', params: { id: 'x' } };
  assert.equal(F.internalHref(obj), obj, '通る時は同じ値をそのまま返す');
  assert.equal(F.internalHref({ pathname: 'mailto:x', params: { id: 'x' } }), FB);
  assert.equal(F.internalHref({ pathname: '//evil.com' }), FB);
  assert.equal(F.internalHref({ pathname: 3 }), FB);
  assert.equal(F.internalHref({}), FB);
  assert.equal(F.internalHref(null), FB);
  assert.equal(F.internalHref(undefined), FB);
  assert.equal(F.internalHref(5), FB);
  for (const kind of ['notes', 'listItems', 'reminders', 'attachments', 'events', 'places']) {
    const t = SS.searchTargetFor(kind, 'x');
    assert.equal(t.kind, 'route', kind);
    assert.equal(F.internalHref({ pathname: t.pathname, params: t.params }).pathname, t.pathname, `検索の行き先 ${kind} は全部アプリの中`);
  }
});

test('横断検索：添付の行は添付の詳細（attachments-detail?id）へ行く。予定・場所も、単位3で予定・場所の画面（共通の型）へ行く。行き先の画面は消えた id を notFound・別の旅行の添付を案内で扱う', () => {
  assert.deepEqual(SS.searchTargetFor('attachments', 'abc'), { kind: 'route', pathname: '/proplus/attachments-detail', params: { id: 'abc' } });
  assert.deepEqual(SS.searchTargetFor('events', 'abc'), { kind: 'route', pathname: '/proplus/event-edit', params: { id: 'abc' } });
  assert.deepEqual(SS.searchTargetFor('places', 'abc'), { kind: 'route', pathname: '/proplus/place-edit', params: { id: 'abc' } });
  const base = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, deleting: false };
  assert.equal(S.resolveAttachmentEdit({ ...base, attachmentId: 'gone', attachments: [] }).kind, 'notFound');
  const found = S.resolveAttachmentEdit({ ...base, attachmentId: 'a', attachments: [att('a', { tripId: 7 })] });
  assert.equal(found.kind, 'detail');
  assert.equal(found.tripId, 7);
  assert.deepEqual(S.attachmentOtherTripNotice({ formTripId: found.tripId, activeTripId: 1, trips: [{ id: 7, name: 'Rome' }] }), { name: 'Rome' });
  for (const f of ['attachments-detail', 'attachments-add', 'attachments']) assert.ok(fs.existsSync(`src/app/proplus/${f}.tsx`), f);
});

test('Pro+ のホーム・layout：添付の入口と3つの画面（一覧・追加・詳細）が登録され、入口の件数は core の関数', () => {
  const layout = fs.readFileSync('src/app/proplus/_layout.tsx', 'utf8');
  for (const [name, key] of [['attachments', 'proplus.attachments.title'], ['attachments-add', 'proplus.attachments.add.title'], ['attachments-detail', 'proplus.attachments.detail.title']]) {
    assert.ok(layout.includes(`name="${name}"`) && layout.includes(`'${key}'`), name);
  }
  // 入口は旅行タブとしおりの行（件数は `trip-tab-hub-core.test.mjs`）
  const rows = fs.readFileSync('src/lib/proplus/trip-hub-screen-core.ts', 'utf8');
  assert.ok(rows.includes("case 'attachments': return row('proplus.attachments.title', t('proplus.attachments.home.count'"));
  assert.ok(fs.readFileSync('src/lib/trip-records-entry-core.ts', 'utf8').includes("pathname: '/proplus/attachments'"));
});

// 欄を 1 つ見落とすと、その欄だけに打った物が、契約が切れた時に黙って消える
test('下書きの比べ方：どの欄を 1 つ変えても「打った」に数える', () => {
  const blank = S.EMPTY_ATTACHMENT_DRAFT;
  const changed = { title: '題', url: 'https://example.com/' };
  assert.equal(S.sameAttachmentDraft(blank, { ...blank }), true);
  for (const [field, value] of Object.entries(changed)) assert.equal(S.sameAttachmentDraft({ ...blank, [field]: value }, blank), false, field);
  assert.deepEqual(Object.keys(blank).sort(), Object.keys(changed).sort(), '欄が増えたら、比べ方とこの試験に足す');
});

test('runImageAdd と小さくする道具：寸法と申告の大きさを渡す。小さくした時は写しの依頼（申告の大きさは使わない）で追加し、後で写しを消す。null は元のまま。取り消し・使えない画像では呼ばない', async () => {
  const asset = { uri: 'file:///cache/ImagePicker/a.heic', mimeType: 'image/heic', fileSize: 1234, width: 3024, height: 4032 };
  const run = async (picked, shrunk) => {
    const log = { sources: [], requests: [], order: [] };
    const result = await S.runImageAdd({
      pick: async () => picked,
      shrink: async (source) => { log.sources.push(source); return shrunk && { ...shrunk, discard: async () => { log.order.push('discard'); } }; },
      add: async (request) => { log.requests.push(request); log.order.push('add'); return { ok: true, value: {} }; },
    }, { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
    return { ...log, result };
  };
  const out = { sourceUri: 'file:///cache/ImageManipulator/s.jpg', ext: 'jpg', mime: 'image/jpeg' };
  const done = await run({ canceled: false, assets: [asset] }, out);
  assert.deepEqual(done.sources, [{ uri: asset.uri, ext: 'heic', byteSize: 1234, width: 3024, height: 4032 }]);
  assert.deepEqual(done.requests, [{ kind: 'image', tripId: 1, owner: { type: 'trip' }, title: 'T', sourceUri: out.sourceUri, ext: 'jpg', mime: 'image/jpeg', byteSize: null }]);
  assert.deepEqual(done.order, ['add', 'discard']);
  const kept = await run({ canceled: false, assets: [asset] }, null);
  assert.deepEqual([kept.requests[0].sourceUri, kept.requests[0].ext, kept.requests[0].byteSize, kept.order], [asset.uri, 'heic', 1234, ['add']]);
  for (const picked of [{ canceled: true, assets: null }, { canceled: false, assets: [{ uri: 'file:///a', mimeType: 'video/mp4' }] }]) {
    assert.deepEqual((await run(picked, out)).sources, []);
  }
});

test('撮った結果は、寸法を渡し、申告の大きさは渡さない', async () => {
  const picked = await S.pickFromCamera({
    request: async () => ({ granted: true }), onDenied() {},
    launch: async () => ({ canceled: false, assets: [{ uri: 'file:///c/a.jpg', mimeType: 'image/jpeg', fileName: 'a.jpg', fileSize: 9, width: 30, height: 40 }] }),
  });
  assert.deepEqual(picked, { canceled: false, assets: [{ uri: 'file:///c/a.jpg', mimeType: 'image/jpeg', fileName: 'a.jpg', width: 30, height: 40 }] });
});

test('runImageAdd の後始末の知らせ：追加を試みた時だけ 1 回。元の写しの URI と、足せたか。足せた・断られた・投げた', async () => {
  const asset = { uri: 'file:///cache/ImagePicker/a.jpg', mimeType: 'image/jpeg' };
  for (const [name, add, want] of [
    ['足せた', async () => ({ ok: true, value: {} }), [[asset.uri, true]]],
    ['断られた', async () => ({ ok: false, errors: ['x'] }), [[asset.uri, false]]],
    ['投げた', async () => { throw new Error('x'); }, [[asset.uri, false]]],
  ]) {
    const seen = [];
    await S.runImageAdd({
      pick: async () => ({ canceled: false, assets: [asset] }), add,
      shrink: async () => ({ sourceUri: 'file:///cache/ImageManipulator/s.jpg', ext: 'jpg', mime: 'image/jpeg', discard: async () => {} }),
      settled: (_picked, uri, added) => { seen.push([uri, added]); },
    }, { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
    assert.deepEqual(seen, want, name);
  }
  const none = [];
  await S.runImageAdd({ pick: async () => ({ canceled: true, assets: null }), add: async () => ({ ok: true }), settled: () => { none.push(1); } }, { tripId: 1, owner: { type: 'trip' }, title: 'T' }, tJa);
  assert.deepEqual(none, []);
});

test('撮る前の残りの確かめ：旅行の合計の残りが 3MB 未満なら合計の上限の文。ちょうど 3MB は撮れる。ほかの旅行・削除済みは数えない', () => {
  assert.equal(Limits.cameraMinFreeBytes, 3 * MIB);
  const total = Limits.attachmentsPerTripMaxBytes;
  const used = (bytes, over) => S.cameraSpaceMessage([file('a', bytes, over)], 1, tJa);
  assert.equal(used(total - 3 * MIB), null);
  assert.equal(used(total - 3 * MIB + 1), tJa('proplus.attachments.error.tripTotalTooLarge', { maxMb: 100 }));
  assert.equal(used(total, { tripId: 2 }), null);
  assert.equal(used(total, { deletedAt: T0 }), null);
});

