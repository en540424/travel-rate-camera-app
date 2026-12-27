/**
 * PP-03 リマインダーの画面（W-16a。**通知は予約しない**）の「画面から出した判断」：画面の状態・一覧の見せ方（行ごとの操作の出し分け）・行の状態と核の判定の一致・
 * 「次に鳴る」と通知の計画（`planNotifications`）の一致・`keep` の扱い・入力の検査（核と同じ判定）・保存の入力・対象が消えた時・終日の予定・
 * 本物の engine での流れ（失敗・削除中・連打・戻る）・直接のリンク・辞書・画面の静的な決まり。鳴る時刻そのもの（夏時間）は `reminders-fire-time.test.mjs`。
 * 期待はこのテストの中に独立に書く（実装の式を写さない）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, deepFreeze, Lists, Reminders, rng, V2 } from './proplus-v2-fixtures.mjs';
import { flowScreenPaths, proplusScreenViolations, stripComments } from './proplus-static-sources.mjs';

const S = await import('./reminders-screen-core.ts');
const O = await import('./reminders-ops-core.ts');
const F = await import('./screen-flow-core.ts');
const NS = await import('./notes-screen-core.ts');
const N = await import('./proplus-notifications-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, placeholdersOf, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
const { PROPLUS_LIMITS: LIM } = await import('../../config/proplus-limits.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const ctxOf = (c) => ({ ...c, t: tJa });
const NOW = new Date('2026-12-01T00:00:00.000Z');
const NO_ENDED = new Set(); // 終了した旅行の id（H-X25）は必須の入力。既存の試験は「終了した旅行が無い」ので空の集合を明示する
const T0 = '2026-11-01T00:00:00.000Z';
const DEFAULTS = { todayYmd: '2026-12-01', deviceTz: 'Asia/Tokyo' };
const codesOf = (issues) => issues.map((i) => i.code);

const EV = (id, tripId, startsLocal, tz = 'Europe/Paris', over = {}) => ({
  id, tripId, kind: 'other', title: id, startsLocal, endsLocal: null, tz, allDay: false, placeId: null, memo: '', createdAt: T0, updatedAt: T0, deletedAt: null, ...over,
});
const relInput = (tripId, eventId, offsetMinutes, over = {}) => ({ tripId, target: { type: 'event', eventId }, title: `r-${eventId}-${offsetMinutes}`, trigger: { kind: 'relative', offsetMinutes }, ...over });
const absInput = (tripId, atLocal, tz, over = {}) => ({ tripId, target: { type: 'none' }, title: `a-${atLocal}`, trigger: { kind: 'absolute', atLocal, tz }, ...over });

/** 状態を作る：予定・項目・リマインダーを核の関数で足す（添字で後から指せるよう id を返す） */
function build({ events = [], items = [], reminders = [] }) {
  const c = clock();
  let s = { ...V2.EMPTY_PROPLUS_STATE_V2, events };
  const itemIds = [];
  for (const it of items) {
    const r = Lists.addListItem(s, it, c);
    assert.equal(r.ok, true, JSON.stringify(it));
    s = r.state;
    itemIds.push(r.value.id);
    if (it.checked) s = Lists.setListItemChecked(s, r.value.id, true, c).state;
  }
  const ids = [];
  for (const rm of reminders) {
    const r = Reminders.addReminder(s, typeof rm === 'function' ? rm(itemIds) : rm, c);
    assert.equal(r.ok, true, JSON.stringify(r));
    s = r.state;
    ids.push(r.value.id);
  }
  return { s, ids, itemIds, c };
}
const FULL_ACTIONS = S.REMINDER_ACTIONS_ALL;
const NONE_ACTIONS = S.REMINDER_ACTIONS_NONE;

// ─── 画面の状態 ───────────────────────────────────────────────────────────────────────

const ACCESSES = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }];

test('一覧の状態：access × 読み込み × 削除の途中 × 保存の結果が分からない × 旅行 の全部の組が、上から順（hidden → loading → blocked → upsell → noTrip → ready）に決まる', () => {
  let n = 0;
  for (const access of ACCESSES) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 1]) {
    const got = S.resolveRemindersScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId });
    const where = `${access}/${loadStatus.status}/${loadStatus.reason ?? ''}/di=${deleteIncomplete}/su=${saveUnknown}/trip=${tripId}`;
    n++;
    if (access === 'hidden') { assert.deepEqual(got, { kind: 'hidden' }, where); continue; }
    if (loadStatus.status === 'loading') { assert.deepEqual(got, { kind: 'loading' }, where); continue; }
    if (loadStatus.status === 'blocked') { assert.deepEqual(got, { kind: 'blocked', reason: loadStatus.reason }, where); continue; }
    if (deleteIncomplete) { assert.deepEqual(got, { kind: 'blocked', reason: 'read_error' }, where); continue; }
    if (access === 'upsell') { assert.deepEqual(got, { kind: 'upsell' }, where); continue; }
    const writable = access === 'full';
    if (tripId === null) { assert.deepEqual(got, { kind: 'noTrip', editable: writable }, where); continue; }
    assert.equal(got.kind, 'ready', where);
    assert.equal(got.tripId, 1);
    assert.equal(got.editable, writable && !saveUnknown, where);
    assert.deepEqual(got.actions, got.editable ? FULL_ACTIONS : NONE_ACTIONS, where);
    assert.equal(got.notice, saveUnknown ? 'saveUnknown' : null, where);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2);
});

test('編集の状態：追加（id なし）は 見るだけ → denied（旅行の有無より先）・保存の結果が分からない → writeBlocked・旅行なし → noTrip。編集は、そのリマインダー自身の旅行で開く', () => {
  const { s, ids } = build({ events: [EV('e1', 2, '2026-12-20T10:00')], reminders: [relInput(2, 'e1', 30)] });
  const base = { loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, reminderId: null, reminders: s.reminders, deleting: false };
  assert.deepEqual(S.resolveReminderEdit({ ...base, access: 'full' }), { kind: 'form', mode: 'create', tripId: 1, editable: true, actions: FULL_ACTIONS, notice: null });
  assert.deepEqual(S.resolveReminderEdit({ ...base, access: 'read_only', tripId: null }), { kind: 'denied' }, '見るだけは、旅行が無くても noTrip でなく denied');
  assert.deepEqual(S.resolveReminderEdit({ ...base, access: 'read_only' }), { kind: 'denied' });
  assert.deepEqual(S.resolveReminderEdit({ ...base, access: 'full', saveUnknown: true }), { kind: 'writeBlocked', notice: 'saveUnknown' });
  assert.deepEqual(S.resolveReminderEdit({ ...base, access: 'full', tripId: null }), { kind: 'noTrip' });
  // 編集：別の旅行（2）のものを、使用中の旅行（1）のまま・旅行が無いままでも開ける。保存の結果が分からない間はフォームを残して書けない
  const ed = S.resolveReminderEdit({ ...base, access: 'full', reminderId: ids[0] });
  assert.deepEqual(ed, { kind: 'form', mode: 'edit', tripId: 2, editable: true, actions: FULL_ACTIONS, notice: null });
  assert.equal(S.resolveReminderEdit({ ...base, access: 'full', reminderId: ids[0], tripId: null }).tripId, 2);
  const su = S.resolveReminderEdit({ ...base, access: 'full', reminderId: ids[0], saveUnknown: true });
  assert.deepEqual([su.kind, su.editable, su.notice, su.actions], ['form', false, 'saveUnknown', NONE_ACTIONS]);
  const ro = S.resolveReminderEdit({ ...base, access: 'read_only', reminderId: ids[0] });
  assert.deepEqual([ro.kind, ro.editable, ro.actions], ['form', false, NONE_ACTIONS], '見るだけは内容を読める');
  for (const access of ['hidden', 'upsell']) assert.equal(S.resolveReminderEdit({ ...base, access, reminderId: ids[0] }).kind, access === 'hidden' ? 'hidden' : 'upsell');
  assert.equal(S.resolveReminderEdit({ ...base, access: 'full', reminderId: ids[0], loadStatus: { status: 'loading' } }).kind, 'loading');
});

test('直接のリンク：消えた id・壊れた id・削除済みは notFound（空の追加フォームにしない）。削除の保存の間（deleting）だけ、削除済みも同じフォーム', () => {
  const { s, ids, c } = build({ events: [EV('e1', 1, '2026-12-20T10:00')], reminders: [relInput(1, 'e1', 30)] });
  const deleted = Reminders.deleteReminder(s, ids[0], c).state;
  const base = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, deleting: false };
  for (const reminderId of ['zzz', '', ids[0] + 'x', 'ー']) assert.deepEqual(S.resolveReminderEdit({ ...base, reminderId, reminders: s.reminders }), { kind: 'notFound' }, reminderId);
  assert.deepEqual(S.resolveReminderEdit({ ...base, reminderId: ids[0], reminders: deleted.reminders }), { kind: 'notFound' });
  const keep = S.resolveReminderEdit({ ...base, reminderId: ids[0], reminders: deleted.reminders, deleting: true });
  assert.deepEqual([keep.kind, keep.mode, keep.editable], ['form', 'edit', true]);
  assert.equal(S.resolveReminderEdit({ ...base, reminderId: 'zzz', reminders: deleted.reminders, deleting: true }).kind, 'notFound');
});

test('旅行の固定と別の旅行の案内：開いた時の旅行に固定する。別の旅行のものを開いた時は、その旅行の名前（引けなければ名前なし）。同じ旅行は案内なし', () => {
  assert.equal(NS.pinOpenedTripId(null, 3), 3);
  assert.equal(NS.pinOpenedTripId(3, 5), 3);
  assert.equal(NS.pinOpenedTripId(null, null), null);
  const trips = [{ id: 2, name: 'Kyoto' }, { id: 3, name: '  ' }];
  assert.equal(S.reminderOtherTripNotice({ formTripId: 1, activeTripId: 1, trips }), null);
  assert.deepEqual(S.reminderOtherTripNotice({ formTripId: 2, activeTripId: 1, trips }), { name: 'Kyoto' });
  assert.deepEqual(S.reminderOtherTripNotice({ formTripId: 9, activeTripId: 1, trips }), { name: null }, '消えた旅行');
  assert.deepEqual(S.reminderOtherTripNotice({ formTripId: 3, activeTripId: 1, trips }), { name: null }, '名前が空');
  assert.deepEqual(S.reminderOtherTripNotice({ formTripId: 2, activeTripId: null, trips }), { name: 'Kyoto' }, '使用中の旅行が無い時も案内');
  // 追加の保存先は、画面が渡した（開いた時に固定した）旅行。使用中の旅行が変わっても、別の旅行へは書かない
  const { s } = build({ events: [EV('e7', 7, '2026-12-20T10:00')] });
  const draft = { ...S.newReminderDraft({ state: s, tripId: 7, defaults: DEFAULTS }), title: 'x', targetId: 'e7' };
  const r = O.buildSaveReminderOp({ reminderId: null, tripId: 7, draft })(s, ctxOf(clock()));
  assert.equal(r.ok, true);
  assert.equal(r.value.tripId, 7);
});

// ─── 一覧の見せ方 ──────────────────────────────────────────────────────────────

test('一覧：この旅行の生きているリマインダーだけ（他の旅行・削除済みは出ない）。権限が無ければ操作は1つも出ない', () => {
  const { s, ids, c } = build({
    events: [EV('e1', 1, '2026-12-20T10:00'), EV('e2', 2, '2026-12-21T10:00')],
    reminders: [relInput(1, 'e1', 30, { title: 'A' }), relInput(1, 'e1', 60, { title: 'B' }), relInput(2, 'e2', 30, { title: 'Other' }), absInput(1, '2026-12-25T09:00', 'Asia/Tokyo', { title: 'Gone' })],
  });
  const st = Reminders.deleteReminder(s, ids[3], c).state;
  const titles = (view) => view.items.map((i) => i.row.reminder.title);
  const at = (tripId, actions = FULL_ACTIONS) => S.buildRemindersView({ state: st, tripId, actions, now: NOW });
  assert.deepEqual(new Set(titles(at(1))), new Set(['A', 'B']));
  assert.deepEqual(titles(at(2)), ['Other']);
  assert.deepEqual(titles(at(9)), []);
  assert.equal(at(1).empty, null);
  assert.equal(at(9).empty, 'invite');
  assert.equal(at(9, NONE_ACTIONS).empty, 'plain');
  assert.equal(at(1).showAdd, true);
  for (const item of at(1, NONE_ACTIONS).items) assert.equal(item.done, null);
  assert.equal(at(1, NONE_ACTIONS).showAdd, false);
  // 完了のボタン：未完了は「完了にする」・完了済みは「完了済み」（押すと戻す）
  const done = Reminders.setReminderDone(st, ids[0], true, c).state;
  const dv = S.buildRemindersView({ state: done, tripId: 1, actions: FULL_ACTIONS, now: NOW });
  const byTitle = Object.fromEntries(dv.items.map((i) => [i.row.reminder.title, i.done]));
  assert.deepEqual(byTitle.A, { done: true, label: 'proplus.reminders.action.undo', a11y: 'proplus.reminders.a11y.undo' });
  assert.deepEqual(byTitle.B, { done: false, label: 'proplus.reminders.action.done', a11y: 'proplus.reminders.a11y.done' });
  assert.equal(tJa('proplus.reminders.a11y.done', { title: '薬' }), '薬 を完了にする');
});

test('並び：これから鳴るものを時刻の早い順に先頭・過ぎたもの・鳴らないもの・無効・完了の順', () => {
  const { s, ids, c } = build({
    events: [EV('e1', 1, '2026-12-20T10:00', 'Asia/Tokyo'), EV('e2', 1, '2026-12-22T10:00', 'Asia/Tokyo')],
    reminders: [
      relInput(1, 'e2', 60, { title: 'later' }), relInput(1, 'e1', 60, { title: 'sooner' }), absInput(1, '2026-11-20T09:00', 'Asia/Tokyo', { title: 'past' }),
      relInput(1, 'e1', 10, { title: 'off', enabled: false }), relInput(1, 'e1', 20, { title: 'done' }), relInput(1, 'e2', 5, { title: 'gone' }),
    ],
  });
  const st = Reminders.setReminderDone(s, ids[4], true, c).state;
  const gone = { ...st, events: st.events.map((e) => (e.id === 'e2' ? { ...e, deletedAt: T0 } : e)) };
  const order = (state) => S.buildReminderRows(state, 1, NOW).map((r) => `${r.reminder.title}:${r.status}`);
  assert.deepEqual(order(st), ['sooner:upcoming', 'later:upcoming', 'gone:upcoming', 'past:past', 'off:disabled', 'done:done']);
  const rows = S.buildReminderRows(st, 1, NOW);
  const rank = (r) => ({ upcoming: 0, past: 1, noFireTime: 2, targetGone: 3, itemChecked: 3, disabled: 4, done: 5 })[r.status];
  for (let i = 1; i < rows.length; i++) assert.ok(rank(rows[i - 1]) <= rank(rows[i]), `${rows[i - 1].reminder.title} → ${rows[i].reminder.title}`);
  const up = rows.filter((r) => r.status === 'upcoming').map((r) => Date.parse(r.fire.iso));
  assert.deepEqual(up, [...up].sort((a, b) => a - b), 'これから鳴るものは早い順');
  assert.equal(rows.at(-1).reminder.title, 'done');
  assert.equal(rows.at(-2).reminder.title, 'off');
  assert.deepEqual(S.buildReminderRows(gone, 1, NOW).filter((r) => r.status === 'targetGone').map((r) => r.reminder.title).sort(), ['gone', 'later']);
});

// ─── 行の状態は核の判定と一致する（ランダムな状態） ─────────────────────────────────────

const TZS = ['Europe/Paris', 'Asia/Tokyo', 'America/New_York', 'Australia/Sydney', 'UTC'];

/** ランダムな状態：予定・項目・リマインダー（後から予定・項目を消す・チェックする・完了・無効にする） */
function randomState(seed) {
  const rand = rng(seed);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const events = [];
  for (let i = 0; i < 4; i++) {
    const day = 1 + Math.floor(rand() * 28);
    const allDay = rand() < 0.25;
    const date = `2026-12-${String(day).padStart(2, '0')}`;
    events.push(EV(`e${i}`, pick([1, 1, 2]), allDay ? date : `${date}T${String(Math.floor(rand() * 24)).padStart(2, '0')}:${pick(['00', '30'])}`, pick(TZS), { allDay, deletedAt: rand() < 0.2 ? T0 : null }));
  }
  const items = [0, 1, 2].map((i) => ({ listKind: pick(['packing', 'shopping']), tripId: pick([1, 1, 2]), title: `it${i}`, checked: rand() < 0.4 }));
  const { s: base, itemIds, c } = build({ events: events.map((e) => ({ ...e, deletedAt: null })), items });
  let s = { ...base, events };
  const ids = [];
  for (let i = 0; i < 12; i++) {
    const kind = pick(['rel', 'abs', 'item', 'none']);
    const tripId = pick([1, 1, 2]);
    let input;
    const liveEvents = s.events.filter((e) => e.tripId === tripId && e.deletedAt === null);
    if (kind === 'rel' && liveEvents.length > 0) input = relInput(tripId, pick(liveEvents).id, pick([0, 30, 60, 1440, 10080]), { title: `r${i}` });
    else if (kind === 'item') {
      const cand = s.listItems.filter((it) => it.tripId === tripId || it.tripId === null);
      input = cand.length > 0 ? { tripId, target: { type: 'listItem', listItemId: pick(cand).id }, title: `r${i}`, trigger: { kind: 'absolute', atLocal: `2026-12-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}T08:00`, tz: pick(TZS) } } : absInput(tripId, '2026-12-10T08:00', 'UTC', { title: `r${i}` });
    } else input = absInput(tripId, `2026-${pick(['11', '12'])}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}T${pick(['07', '12', '23'])}:00`, pick(TZS), { title: `r${i}` });
    const r = Reminders.addReminder(s, { ...input, enabled: rand() < 0.85 }, c);
    assert.equal(r.ok, true, JSON.stringify(input));
    s = r.state;
    ids.push(r.value.id);
    if (rand() < 0.15) s = Reminders.setReminderDone(s, r.value.id, true, c).state;
  }
  // 後から対象を消す・項目をチェックする・リマインダーを消す
  s = { ...s, events: s.events.map((e) => (rand() < 0.15 ? { ...e, deletedAt: T0 } : e)), listItems: s.listItems.map((it) => (rand() < 0.25 ? { ...it, deletedAt: T0 } : rand() < 0.25 ? { ...it, checked: !it.checked } : it)) };
  s = { ...s, reminders: s.reminders.map((r) => (rand() < 0.1 ? { ...r, deletedAt: T0 } : r)) };
  void itemIds;
  return s;
}

test('行の状態：核の isReminderActive・reminderFireAt と一致する（ランダムな60の状態 × 全リマインダー）。鳴る側の行だけ時刻を持ち、それは核の時刻', () => {
  let rows = 0;
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const s = randomState(seed);
    for (const tripId of [1, 2]) for (const row of S.buildReminderRows(s, tripId, NOW)) {
      const r = row.reminder;
      const active = Reminders.isReminderActive(s, r);
      const at = Reminders.reminderFireAt(s, r);
      rows++;
      seen.add(row.status);
      // 独立に書いた期待
      const targetAlive = r.target.type === 'none'
        || (r.target.type === 'event' && s.events.some((e) => e.id === r.target.eventId && e.deletedAt === null))
        || (r.target.type === 'listItem' && s.listItems.some((i) => i.id === r.target.listItemId && i.deletedAt === null));
      let want;
      if (r.doneAt !== null) want = 'done';
      else if (!r.enabled) want = 'disabled';
      else if (!targetAlive) want = 'targetGone';
      else if (!active) want = 'itemChecked';
      else if (at === null) want = 'noFireTime';
      else want = at.getTime() <= NOW.getTime() ? 'past' : 'upcoming';
      assert.equal(row.status, want, `seed ${seed} ${r.title}`);
      assert.equal(row.status === 'past' || row.status === 'upcoming', active && at !== null);
      if (row.status === 'past' || row.status === 'upcoming') assert.equal(row.fire.iso, at.toISOString(), `seed ${seed} ${r.title}: 時刻は核のもの`);
      else assert.equal(row.fire, null);
      assert.ok(row.reminder.deletedAt === null && row.reminder.tripId === tripId, '生きている・この旅行だけ');
    }
  }
  assert.ok(rows > 300, `行の数：${rows}`);
  for (const k of ['done', 'disabled', 'targetGone', 'itemChecked', 'past', 'upcoming']) assert.ok(seen.has(k), `状態 ${k} を通った`);
});

test('次に鳴る：通知の計画（desiredNotifications）と同じ集合・同じ先頭（ランダムな60の状態）', () => {
  let nonEmpty = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const s = randomState(seed);
    const desired = N.desiredNotifications(s, NOW, NO_ENDED);
    assert.ok(desired.length < LIM.notificationMaxScheduled, '件数の上限に当たらない大きさ');
    for (const tripId of [1, 2]) {
      const mine = desired.filter((d) => s.reminders.find((r) => r.id === d.reminderId).tripId === tripId).map((d) => d.reminderId);
      const view = S.buildNextRingsView({ state: s, tripId, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds: NO_ENDED });
      if (mine.length === 0) { assert.deepEqual(view, { kind: 'none' }, `seed ${seed}/${tripId}`); continue; }
      nonEmpty++;
      assert.equal(view.kind, 'next');
      assert.equal(view.next.reminderId, mine[0], `seed ${seed}/${tripId}: 先頭は予約の先頭`);
      assert.equal(view.more, mine.length - 1);
      // 行の側：「これから鳴る」の集合も同じ
      const fromRows = S.buildReminderRows(s, tripId, NOW).filter((r) => r.status === 'upcoming').map((r) => r.reminder.id);
      assert.deepEqual(new Set(fromRows), new Set(mine), `seed ${seed}/${tripId}`);
    }
  }
  assert.ok(nonEmpty >= 20, `鳴るものがある旅行の数：${nonEmpty}`);
});

test('次に鳴る：50 件の上限に入らない、この旅行の件数を持つ（他の旅行と分け合う。全部が入らない旅行は none と件数。H-X87）', () => {
  const at = (i, month) => `2027-0${month}-01T${String(Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}`;
  const many = (tripId, n, month) => Array.from({ length: n }, (_, i) => absInput(tripId, at(i, month), 'UTC', { title: `${tripId}-${i}` }));
  const view = (s, tripId) => S.buildNextRingsView({ state: s, tripId, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds: NO_ENDED });
  const fit = build({ reminders: many(1, 50, 3) }).s;
  assert.equal('unscheduled' in view(fit, 1), false, '50 件ちょうどは出さない');
  const over = build({ reminders: many(1, 53, 3) }).s;
  assert.deepEqual([view(over, 1).kind, view(over, 1).more, view(over, 1).unscheduled], ['next', 49, 3]);
  const shared = build({ reminders: [...many(1, 48, 3), ...many(2, 5, 4)] }).s;
  assert.deepEqual([view(shared, 2).kind, view(shared, 2).more, view(shared, 2).unscheduled], ['next', 1, 3]);
  const starved = build({ reminders: [...many(1, 50, 3), ...many(2, 4, 4)] }).s;
  assert.deepEqual([view(starved, 2).kind, view(starved, 2).unscheduled, view(starved, 2).unscheduledIds.length], ['none', 4, 4]);
  assert.match(code('src/app/proplus/reminders.tsx'), /t\('proplus\.reminders\.next\.overflow', \{ limit: PROPLUS_LIMITS\.notificationMaxScheduled, count: waiting\.unscheduled \}\)/);
});

test('次に鳴る：keep（保存の結果が分からない・削除の途中）は何も出さない（空の一覧にも ringsOff にもしない）。Pro+ でない間は ringsOff。本物の engine の計画と同じ', async () => {
  const { s } = build({ events: [EV('e1', 1, '2026-12-05T10:00')], reminders: [relInput(1, 'e1', 30)] });
  const v = (over) => S.buildNextRingsView({ state: s, tripId: 1, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds: NO_ENDED, ...over });
  assert.equal(v({}).kind, 'next');
  assert.deepEqual(v({ saveUnknown: true }), { kind: 'hidden', ringsOff: false });
  assert.deepEqual(v({ deleteIncomplete: true }), { kind: 'hidden', ringsOff: false });
  assert.deepEqual(v({ loadStatus: { status: 'blocked', reason: 'invalid' } }), { kind: 'hidden', ringsOff: false });
  assert.deepEqual(v({ loadStatus: { status: 'loading' } }), { kind: 'hidden', ringsOff: false });
  assert.deepEqual(v({ loadStatus: { status: 'empty' } }), { kind: 'hidden', ringsOff: false });
  for (const access of ['hidden', 'upsell', 'read_only']) {
    assert.deepEqual(v({ access }), { kind: 'hidden', ringsOff: true }, `${access}: 通知しない（INV-18）`);
    assert.deepEqual(v({ access, saveUnknown: true }), { kind: 'hidden', ringsOff: true }, `${access}: 保存の結果が分からなくても、鳴らない案内は同じ`);
  }
  // 本物の engine：保存の結果が分からない状態の計画は keep で、画面の計画も keep
  const env = createFakeEnv();
  const L = C.makeNativeLayout('file:///doc/');
  let n = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  await engine.load();
  engine.setAccess('full');
  await engine.apply((st) => ({ ok: true, state: { ...st, events: [EV('e1', 1, '2026-12-05T10:00')] }, value: null }));
  const add = await engine.apply(O.buildSaveReminderOp({ reminderId: null, tripId: 1, draft: { ...S.newReminderDraft({ state: engine.getState().data, tripId: 1, defaults: DEFAULTS }), title: 'x', targetId: 'e1' } }));
  assert.equal(add.ok, true);
  const planOf = (st) => S.planForScreen({ state: st.data, access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, now: new Date(env.ctl.nowMs), endedTripIds: NO_ENDED });
  assert.deepEqual(planOf(engine.getState()).kind, engine.planNotifications({}, NO_ENDED).kind);
  env.ctl.failRead.add(L.v2.main);
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  await engine.apply(O.buildDoneReminderOp(engine.getState().data.reminders[0]));
  assert.equal(engine.getState().saveUnknown, true);
  assert.equal(engine.planNotifications({}, NO_ENDED).kind, 'keep');
  assert.equal(planOf(engine.getState()).kind, 'keep', '画面の計画もエンジンと同じ keep');
  const st = engine.getState();
  assert.deepEqual(S.buildNextRingsView({ state: st.data, tripId: 1, access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, now: new Date(env.ctl.nowMs), endedTripIds: NO_ENDED }), { kind: 'hidden', ringsOff: false });
  // 読み込み直せば戻る
  env.ctl.failRead.clear();
  await engine.load();
  assert.equal(engine.getState().saveUnknown, false);
  assert.equal(planOf(engine.getState()).kind, engine.planNotifications({}, NO_ENDED).kind);
});

// ─── H-X25：終了した旅行（endedTripIds）。「次に鳴る」は、終了した旅行を除くエンジンの計画と同じ集合から作る ───────────────────────────

test('H-X25：endedTripIdsOf：旅行の一覧が読めた時だけ、終了した旅行（ended）の id の集合。読み込み中・読めない・読まない間は null（空の集合で代えない）', () => {
  const trips = [{ id: 1, name: 'a', ended: false }, { id: 2, name: 'b', ended: true }, { id: 3, name: 'c', ended: true }];
  assert.deepEqual([...S.endedTripIdsOf({ status: 'ready', trips })], [2, 3]);
  assert.deepEqual([...S.endedTripIdsOf({ status: 'ready', trips: [] })], [], '読めて、旅行が1件も無い');
  assert.deepEqual([...S.endedTripIdsOf({ status: 'ready', trips: [{ id: 1, name: 'a', ended: false }] })], [], '読めて、終了した旅行が無い（空の集合）');
  for (const status of ['idle', 'loading', 'failed']) assert.equal(S.endedTripIdsOf({ status, trips }), null, status);
  assert.equal(S.endedTripIdsOf({ status: 'loading', trips: [] }), null);
});

test('H-X25：「次に鳴る」は終了した旅行を除く計画と同じ集合・同じ先頭（ランダムな60の状態 × 終了した旅行の集合4通り × 旅行2つ）。終了した旅行自身は none', () => {
  let ended = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const s = randomState(seed);
    for (const endedTripIds of [new Set([1]), new Set([2]), new Set([1, 2]), new Set([7])]) {
      const desired = N.desiredNotifications(s, NOW, endedTripIds);
      for (const tripId of [1, 2]) {
        const mine = desired.filter((d) => s.reminders.find((r) => r.id === d.reminderId).tripId === tripId).map((d) => d.reminderId);
        const view = S.buildNextRingsView({ state: s, tripId, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds });
        const where = `seed ${seed}/${[...endedTripIds]}/${tripId}`;
        // H-X25 5-B（B3a）：終了した旅行のものを出さないのは同じ。経路の引数で終了した旅行の一覧を開けるようになったので、「N日以内に鳴るものはありません」（none）ではなく、
        // 「終了しているので鳴りません」の案内（ended）を返す（none だと、終了した旅行のリマインダーが無いように読める）。次に鳴る時刻（next）は出さない点は変わらない
        if (endedTripIds.has(tripId)) { assert.deepEqual(view, { kind: 'ended' }, `${where}: 終了した旅行のものは出さない（終了の案内）`); ended++; continue; }
        if (mine.length === 0) { assert.deepEqual(view, { kind: 'none' }, where); continue; }
        assert.equal(view.kind, 'next', where);
        assert.equal(view.next.reminderId, mine[0], where);
        assert.equal(view.more, mine.length - 1, where);
      }
    }
  }
  assert.ok(ended >= 100, `終了した旅行を見た回数：${ended}`);
});

test('H-X25：終了した旅行のものが枠（50件）を使うかで、他の旅行の「次に鳴る」が変わる＝画面はエンジンと同じ集合を渡す（渡さない・割れると計画とずれる）', () => {
  const early = Array.from({ length: LIM.notificationMaxScheduled + 3 }, (_, i) => absInput(2, `2026-12-02T${String(Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}`, 'UTC', { title: `ended-${i}` }));
  const { s } = build({ reminders: [...early, absInput(1, '2026-12-10T09:00', 'UTC', { title: 'mine' })] });
  const v = (endedTripIds) => S.buildNextRingsView({ state: s, tripId: 1, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds });
  assert.deepEqual(v(new Set([2])).next.title, 'mine', '旅行2が終了している：枠を使わない');
  assert.deepEqual([v(new Set()).kind, v(new Set()).unscheduled], ['none', 1], '終了していない（空の集合）：枠は旅行2の早い50件で埋まり、旅行1の分は入らない');
});

test('H-X25：終了した旅行の id がまだ分からない（null：旅行の一覧を読み込み中・読めない）間：集合が要る sync の道（full・ok）だけ「次に鳴る」を出さない（hidden・ringsOff なし）。計画は作らない', () => {
  const { s } = build({ events: [EV('e1', 1, '2026-12-05T10:00')], reminders: [relInput(1, 'e1', 30)] });
  const base = { state: s, tripId: 1, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds: null };
  assert.deepEqual(S.buildNextRingsView({ ...base, access: 'full', loadStatus: { status: 'ok' } }), { kind: 'hidden', ringsOff: false }, 'full・ok：鳴る予定を数える道。集合が分からないので出さない');
  // 読めれば、今まで通りに出る（空の集合）
  assert.equal(S.buildNextRingsView({ ...base, access: 'full', loadStatus: { status: 'ok' }, endedTripIds: new Set() }).kind, 'next');
  // 入力を書き換えない（凍らせた状態・集合でも動く）
  S.buildNextRingsView({ ...base, state: deepFreeze(JSON.parse(JSON.stringify(s))), access: 'full', loadStatus: { status: 'ok' }, endedTripIds: Object.freeze(new Set([2])) });
});

test('H-X25：終了した旅行の id が分からない（null）間も、鳴らない案内（ringsOff）は今まで通り：full でなければ（hidden・upsell・read_only）読み込み・保存の状態に依らず ringsOff: true、full で keep の道は ringsOff なし。終了していない旅行の表示を変えない', () => {
  const { s } = build({ events: [EV('e1', 1, '2026-12-05T10:00')], reminders: [relInput(1, 'e1', 30)] });
  const view = (over) => S.buildNextRingsView({ state: s, tripId: 1, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds: null, ...over });
  // 名指し：read_only（読むだけの人。`resolveRemindersGate` で ready になる）は、旅行の一覧が読めない間・読めなくても「Pro+ の契約が無い間は鳴りません」の案内が出る
  assert.deepEqual(view({ access: 'read_only' }), { kind: 'hidden', ringsOff: true }, 'read_only・null：鳴らない案内を出す');
  assert.deepEqual(view({ access: 'full', loadStatus: { status: 'loading' } }), { kind: 'hidden', ringsOff: false }, 'full・読み込み中（keep）：何も出さない');
  // 全部の組（access 4 × loadStatus 4 × 削除の途中 2 × 保存の結果が分からない 2）：null の結果は、独立に書いた期待と同じ。集合ありの結果と比べ、sync の道だけが違う（hidden になる）
  const loads = [{ status: 'ok' }, { status: 'loading' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }];
  let sync = 0;
  let off = 0;
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const loadStatus of loads) {
      for (const deleteIncomplete of [false, true]) {
        for (const saveUnknown of [false, true]) {
          const where = `${access}/${loadStatus.status}/${deleteIncomplete}/${saveUnknown}`;
          const over = { access, loadStatus, deleteIncomplete, saveUnknown };
          const isSync = access === 'full' && loadStatus.status === 'ok' && !deleteIncomplete && !saveUnknown;
          assert.deepEqual(view(over), { kind: 'hidden', ringsOff: access !== 'full' }, `${where}：null`);
          const known = view({ ...over, endedTripIds: NO_ENDED });
          if (isSync) { assert.equal(known.kind, 'next', `${where}：集合が分かれば出る（試験が空でない）`); sync++; } else assert.deepEqual(known, view(over), `${where}：sync でなければ、集合が分かっても分からなくても同じ`);
          if (access !== 'full') off++;
        }
      }
    }
  }
  assert.equal(sync, 1, 'sync の道は1通り');
  assert.equal(off, 48, 'full でない組は 3 × 16');
  // 入力を書き換えない
  view({ state: deepFreeze(JSON.parse(JSON.stringify(s))), access: 'read_only' });
});

test('H-X25：画面の計画（planForScreen）は、本物の engine の計画と同じ集合を渡せば同じ。終了した旅行のリマインダーは engine も画面も予約しない・取り消す', async () => {
  const env = createFakeEnv();
  const L = C.makeNativeLayout('file:///doc/');
  let n = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  await engine.load();
  engine.setAccess('full');
  const t0 = env.ctl.nowMs;
  const at = (days) => new Date(t0 + days * 86_400_000).toISOString().slice(0, 16);
  for (const [tripId, title, days] of [[1, 'A', 1], [2, 'B', 2]]) {
    const r = await engine.apply(O.buildSaveReminderOp({ reminderId: null, tripId, draft: { ...S.newReminderDraft({ state: engine.getState().data, tripId, defaults: DEFAULTS }), title, targetId: '', trigger: 'absolute', date: at(days).slice(0, 10), time: at(days).slice(11), tz: 'UTC' } }));
    assert.equal(r.ok, true, JSON.stringify(r));
  }
  const planOf = (st, endedTripIds) => S.planForScreen({ state: st.data, access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, now: new Date(env.ctl.nowMs), endedTripIds });
  const titlesOf = (p) => p.desired.map((d) => d.title);
  assert.deepEqual(titlesOf(engine.planNotifications({}, new Set())), ['A', 'B'], '終了した旅行が無い');
  for (const ended of [new Set(), new Set([2]), new Set([1, 2])]) {
    assert.deepEqual(planOf(engine.getState(), ended), engine.planNotifications({}, ended), `画面の計画＝engine の計画：${[...ended]}`);
  }
  assert.deepEqual(titlesOf(engine.planNotifications({}, new Set([2]))), ['A']);
  const sched = Object.fromEntries(engine.planNotifications({}, new Set()).desired.map((d, i) => [d.reminderId, { osId: `os${i}`, fireAt: d.fireAt, sig: d.sig }]));
  const p = engine.planNotifications(sched, new Set([2]));
  assert.deepEqual(p.cancel.map((x) => x.reminderId).length, 1, '予約済みの旅行2の1件を取り消す');
  assert.equal(engine.getState().data.reminders.length, 2, '行は消さない');
});

test('行の補足：状態・対象・時刻の決め方・鳴る時刻・終日の印の順。量は割り切れる一番大きい単位（0 は予定の開始時刻）', () => {
  assert.deepEqual(S.reminderTriggerPart({ kind: 'relative', offsetMinutes: 0 }), { key: 'proplus.reminders.row.atStart' });
  assert.deepEqual(S.reminderTriggerPart({ kind: 'relative', offsetMinutes: 30 }), { key: 'proplus.reminders.row.minutesBefore', params: { count: 30 } });
  assert.deepEqual(S.reminderTriggerPart({ kind: 'relative', offsetMinutes: 90 }), { key: 'proplus.reminders.row.minutesBefore', params: { count: 90 } });
  assert.deepEqual(S.reminderTriggerPart({ kind: 'relative', offsetMinutes: 120 }), { key: 'proplus.reminders.row.hoursBefore', params: { count: 2 } });
  assert.deepEqual(S.reminderTriggerPart({ kind: 'relative', offsetMinutes: 1440 }), { key: 'proplus.reminders.row.daysBefore', params: { count: 1 } });
  assert.deepEqual(S.reminderTriggerPart({ kind: 'relative', offsetMinutes: 10080 }), { key: 'proplus.reminders.row.daysBefore', params: { count: 7 } });
  assert.deepEqual(S.reminderTriggerPart({ kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'UTC' }), { key: 'proplus.reminders.row.absolute' });
  const { s, ids } = build({ events: [EV('e1', 1, '2026-12-20T10:00', 'Asia/Tokyo', { title: 'Dinner' })], reminders: [relInput(1, 'e1', 120)] });
  const row = S.buildReminderRow(s, s.reminders[0], NOW);
  assert.deepEqual(S.reminderPartTexts(row.parts, tJa), ['予定：Dinner', '2時間前', '鳴る時刻：2026-12-20 08:00（Asia/Tokyo）']);
  assert.equal(ids.length, 1);
  // 対象が消えた行：状態の文と「対象が見つかりません」は重ねず、状態の文だけ。時刻は出さない
  const gone = { ...s, events: s.events.map((e) => ({ ...e, deletedAt: T0 })) };
  const goneRow = S.buildReminderRow(gone, gone.reminders[0], NOW);
  assert.deepEqual(S.reminderPartTexts(goneRow.parts, tJa), ['対象が無いため鳴りません', '2時間前']);
  assert.equal(goneRow.fire, null);
});

// ─── 入力の検査は核の判定と同じ（ランダムな下書き） ─────────────────────────────────────

test('入力の検査：checkReminderDraft の issue code（順も）は、核の addReminder が同じ入力へ返すものと同じ（ランダムな2000の下書き）。保存してよい ⇔ 核が受ける かつ 終日の相対でない', () => {
  const rand = rng(20261203);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const { s } = build({
    events: [EV('e1', 1, '2026-12-20T10:00'), EV('eAll', 1, '2026-12-21', 'Asia/Tokyo', { allDay: true }), EV('e2', 2, '2026-12-22T10:00'), EV('eDel', 1, '2026-12-23T10:00', 'UTC', { deletedAt: T0 })],
    items: [{ listKind: 'packing', tripId: 1, title: 'p' }, { listKind: 'shopping', tripId: null, title: 'daily' }, { listKind: 'packing', tripId: 2, title: 'other' }],
  });
  const itemIds = s.listItems.map((i) => i.id);
  let accepted = 0;
  let rejected = 0;
  for (let n = 0; n < 2000; n++) {
    const targetType = pick(['none', 'event', 'listItem']);
    const draft = {
      title: pick(['', ' ', 'a', '  b  ', 'x'.repeat(80), 'x'.repeat(81), '😀'.repeat(80), '😀'.repeat(81)]),
      targetType,
      targetId: targetType === 'none' ? null : pick(targetType === 'event' ? ['e1', 'eAll', 'e2', 'eDel', 'nope', null] : [...itemIds, 'nope', null]),
      trigger: pick(['relative', 'absolute']),
      amountText: pick(['', '0', '30', ' 45 ', '10080', '10081', '１２', 'x', '-1', '1.5', '1e3', '000000001']),
      unit: pick(['minute', 'hour', 'day']),
      date: pick(['2026-12-20', '2026-02-30', '', 'abc', '２０２６-12-20']),
      time: pick(['09:00', '24:00', '9:5', '23:59', '']),
      tz: pick(['Europe/Paris', 'Mars/Phobos', '', ' UTC ']),
      enabled: pick([true, false]),
    };
    const check = S.checkReminderDraft(draft, { state: s, tripId: 1 });
    const core = Reminders.addReminder(s, { tripId: 1, ...S.draftToInput(draft) }, clock());
    const coreCodes = core.ok ? [] : core.issues.map((i) => i.code);
    assert.deepEqual(codesOf(check.issues), coreCodes, JSON.stringify(draft));
    assert.equal(check.canSave, core.ok && !check.allDayRelative, JSON.stringify(draft));
    assert.equal(check.allDayRelative, draft.trigger === 'relative' && draft.targetType === 'event' && draft.targetId === 'eAll');
    if (check.canSave) accepted++; else rejected++;
  }
  assert.ok(accepted >= 20 && rejected > 500, `通った：${accepted}・止まった：${rejected}`);
});

test('上限の前後：題名 80 / 81 字（絵文字も1字）・量は 10080 分 / 10081 分（単位ごと）。上限は設計書の値だけ', () => {
  const { s } = build({ events: [EV('e1', 1, '2026-12-20T10:00')] });
  const base = { ...S.newReminderDraft({ state: s, tripId: 1, defaults: DEFAULTS }), title: 'x', targetId: 'e1' };
  const ok = (d) => S.checkReminderDraft(d, { state: s, tripId: 1 }).canSave;
  assert.equal(LIM.reminderTitleMax, 80);
  assert.equal(ok({ ...base, title: 'x'.repeat(LIM.reminderTitleMax) }), true);
  assert.equal(ok({ ...base, title: 'x'.repeat(LIM.reminderTitleMax + 1) }), false);
  assert.equal(ok({ ...base, title: '😀'.repeat(LIM.reminderTitleMax) }), true);
  assert.equal(ok({ ...base, title: '😀'.repeat(LIM.reminderTitleMax + 1) }), false);
  const c = S.checkReminderDraft({ ...base, title: '😀'.repeat(LIM.reminderTitleMax + 2) }, { state: s, tripId: 1 });
  assert.deepEqual([c.titleOver, c.titleRemaining], [true, -2]);
  assert.equal(S.checkReminderDraft({ ...base, title: 'ab' }, { state: s, tripId: 1 }).titleRemaining, LIM.reminderTitleMax - 2);
  assert.equal(S.offsetUnitMax('minute'), 10080);
  assert.equal(S.offsetUnitMax('hour'), 168);
  assert.equal(S.offsetUnitMax('day'), 7);
  for (const [unit, max] of [['minute', 10080], ['hour', 168], ['day', 7]]) {
    assert.equal(ok({ ...base, unit, amountText: String(max) }), true, `${unit} ${max}`);
    assert.equal(ok({ ...base, unit, amountText: String(max + 1) }), false, `${unit} ${max + 1}`);
    assert.equal(ok({ ...base, unit, amountText: '0' }), true, `${unit} 0`);
  }
  assert.equal(S.offsetMinutesOf('１２', 'minute'), 12, '全角の数字');
  for (const bad of ['', ' ', '-1', '1.5', '1e3', 'x', '+3', '1 2', '1234567890']) assert.equal(S.offsetMinutesOf(bad, 'minute'), null, JSON.stringify(bad));
  assert.deepEqual([S.offsetToAmount(0), S.offsetToAmount(59), S.offsetToAmount(60), S.offsetToAmount(90), S.offsetToAmount(1440), S.offsetToAmount(1500), S.offsetToAmount(10080)],
    [{ amount: 0, unit: 'minute' }, { amount: 59, unit: 'minute' }, { amount: 1, unit: 'hour' }, { amount: 90, unit: 'minute' }, { amount: 1, unit: 'day' }, { amount: 25, unit: 'hour' }, { amount: 7, unit: 'day' }]);
});

test('下書きの往復：リマインダー → 下書き → 保存の入力が元と同じ（相対・絶対・対象なし・項目・無効）。量の単位が変わっても分は同じ', () => {
  const { s } = build({
    events: [EV('e1', 1, '2026-12-20T10:00')],
    items: [{ listKind: 'packing', tripId: 1, title: 'p' }],
    reminders: [relInput(1, 'e1', 0), relInput(1, 'e1', 90), relInput(1, 'e1', 180, { enabled: false }), relInput(1, 'e1', 2880), absInput(1, '2026-12-25T07:05', 'Asia/Tokyo'), (ids) => ({ tripId: 1, target: { type: 'listItem', listItemId: ids[0] }, title: 'item', trigger: { kind: 'absolute', atLocal: '2026-12-26T08:00', tz: 'UTC' } })],
  });
  for (const r of s.reminders) {
    const d = S.draftFromReminder(r, s, DEFAULTS);
    assert.deepEqual(S.draftToInput(d), { target: r.target, title: r.title, trigger: r.trigger, enabled: r.enabled }, r.title);
    assert.deepEqual(S.openReminderDraft({ reminderId: r.id, state: s, defaults: DEFAULTS }), d);
    assert.equal(S.checkReminderDraft(d, { state: s, tripId: 1 }).canSave, true, r.title);
  }
  assert.equal(S.openReminderDraft({ reminderId: null, state: s, defaults: DEFAULTS }), null);
  assert.equal(S.openReminderDraft({ reminderId: 'zzz', state: s, defaults: DEFAULTS }), null);
});

test('追加の初期値：相対に使える予定があれば相対・無ければ絶対（時刻帯は最後の予定の時刻帯・無ければ端末の時刻帯）。切り替えで対象が予定でなければ選び直し', () => {
  const none = S.newReminderDraft({ state: { events: [] }, tripId: 1, defaults: DEFAULTS });
  assert.deepEqual([none.trigger, none.targetType, none.tz, none.date, none.time, none.title, none.enabled], ['absolute', 'none', 'Asia/Tokyo', '2026-12-01', '09:00', '', true]);
  const allDayOnly = S.newReminderDraft({ state: { events: [EV('d', 1, '2026-12-20', 'UTC', { allDay: true })] }, tripId: 1, defaults: DEFAULTS });
  assert.equal(allDayOnly.trigger, 'absolute', '終日の予定しか無ければ相対にしない');
  const withEv = S.newReminderDraft({ state: { events: [EV('a', 1, '2026-12-20T10:00', 'Europe/Paris'), EV('b', 1, '2026-12-25T10:00', 'Asia/Seoul'), EV('c', 2, '2027-01-01T10:00', 'UTC')] }, tripId: 1, defaults: DEFAULTS });
  assert.deepEqual([withEv.trigger, withEv.targetType, withEv.tz, withEv.amountText, withEv.unit], ['relative', 'event', 'Asia/Seoul', '30', 'minute']);
  // 相対へ切り替えると、予定でない対象は選び直し（id は勝手に作らない）
  const toRel = S.applyReminderDraftPatch({ ...none, targetType: 'listItem', targetId: 'it1' }, { trigger: 'relative' }, true);
  assert.deepEqual([toRel.trigger, toRel.targetType, toRel.targetId], ['relative', 'event', null]);
  // 触れない時は変えない
  assert.equal(S.applyReminderDraftPatch(none, { title: 'x' }, false), none);
  // 対象の id は勝手に直さない（消えた対象の id のまま）
  const keep = S.applyReminderDraftPatch({ ...withEv, targetId: 'gone' }, { title: 'x' }, true);
  assert.equal(keep.targetId, 'gone');
});

// ─── 対象が消えた時・終日の予定・過ぎた時刻 ───────────────────────────────────────────

test('対象が消えたリマインダー：画面が「対象なし」へ直さない。保存は選び直すまで止まる（核も断る）。完了・削除は押せる', () => {
  const { s, ids, c } = build({ events: [EV('e1', 1, '2026-12-20T10:00'), EV('e2', 1, '2026-12-22T10:00')], reminders: [absInput(1, '2026-12-25T09:00', 'Asia/Tokyo', { target: { type: 'event', eventId: 'e1' } })] });
  const gone = { ...s, events: s.events.map((e) => (e.id === 'e1' ? { ...e, deletedAt: T0 } : e)) };
  const original = S.openReminderDraft({ reminderId: ids[0], state: gone, defaults: DEFAULTS });
  assert.deepEqual([original.targetType, original.targetId], ['event', 'e1'], '消えた対象の id をそのまま持つ');
  const check = S.checkReminderDraft(original, { state: gone, tripId: 1 });
  assert.deepEqual([check.canSave, check.targetMissing, check.targetGone], [false, true, true]);
  assert.deepEqual(codesOf(check.issues), ['reminder.targetNotFound']);
  assert.equal(S.draftToInput(original).target.eventId, 'e1', '保存の入力も直さない');
  const controls = (draft) => S.reminderFormControls({ mode: 'edit', editable: true, actions: FULL_ACTIONS, busy: false, draft, original, state: gone, tripId: 1 });
  assert.equal(controls({ ...original, title: '変えた' }).saveEnabled, false, '題名を直しても、対象が消えたままなら保存できない');
  assert.equal(controls(original).showDelete && controls(original).deleteEnabled, true, '削除は押せる');
  // 核の保存も断る（画面の出し分けが漏れても、対象なしへ書き換わらない）
  const saveOp = O.buildSaveReminderOp({ reminderId: ids[0], tripId: 1, draft: { ...original, title: '変えた' } })(gone, ctxOf(c));
  assert.equal(saveOp.ok, false);
  assert.deepEqual(saveOp.errors, [tJa('proplus.reminders.error.targetNotFound')]);
  // 完了・削除は、対象が消えていても通る
  assert.equal(O.buildDoneReminderOp(gone.reminders[0])(gone, ctxOf(c)).ok, true);
  assert.equal(O.buildRemoveReminderOp(ids[0])(gone, ctxOf(c)).ok, true);
  // 選び直す（生きている予定）と保存できる
  const picked = S.applyReminderDraftPatch(original, { targetId: 'e2', title: '変えた' }, true);
  assert.equal(S.checkReminderDraft(picked, { state: gone, tripId: 1 }).canSave, true);
  assert.equal(S.selectedTargetChoice(original, S.reminderEventChoices(gone.events, 1, false), []), null, '消えた対象は選ばれた見た目にしない');
  assert.equal(S.selectedTargetChoice(picked, S.reminderEventChoices(gone.events, 1, false), []), 'e2');
  const saved = O.buildSaveReminderOp({ reminderId: ids[0], tripId: 1, draft: picked })(gone, ctxOf(c));
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.value.target, { type: 'event', eventId: 'e2' });
});

test('終日の予定：相対の対象に選べない（候補から外す）。絶対の対象には選べる。既に終日を指す相対は、核の時刻（当日 0:00 − 量）を出して印を付け、保存は止める', () => {
  const allDay = EV('d', 1, '2026-12-20', 'Europe/Paris', { allDay: true });
  const timed = EV('t', 1, '2026-12-20T10:00');
  assert.deepEqual(S.reminderEventChoices([allDay, timed], 1, true).map((e) => e.id), ['t']);
  assert.deepEqual(S.reminderEventChoices([allDay, timed], 1, false).map((e) => e.id).sort(), ['d', 't']);
  const { s } = build({ events: [allDay], reminders: [relInput(1, 'd', 60)] });
  const row = S.buildReminderRow(s, s.reminders[0], NOW);
  assert.equal(row.allDayBase, true);
  assert.equal(row.fire.iso, '2026-12-19T22:00:00.000Z', '当日 0:00（CET＝前日 23:00Z）の60分前');
  assert.equal(row.fire.iso, Reminders.reminderFireAt(s, s.reminders[0]).toISOString(), '核と同じ');
  assert.ok(row.parts.some((p) => p.key === 'proplus.reminders.row.allDayBase'));
  const d = S.draftFromReminder(s.reminders[0], s, DEFAULTS);
  const check = S.checkReminderDraft(d, { state: s, tripId: 1 });
  assert.deepEqual([check.allDayRelative, check.canSave, check.issues.length], [true, false, 0], '核は受けるが、画面は新しく作らせない');
  const pv = S.previewReminderFire({ draft: d, state: s, tripId: 1, now: NOW });
  assert.deepEqual([pv.kind, pv.allDayBase], ['fire', true]);
  // 絶対のリマインダーを終日の予定に付けるのは、そのまま通る
  const abs = { ...d, trigger: 'absolute', date: '2026-12-19', time: '08:00', tz: 'UTC' };
  assert.equal(S.checkReminderDraft(abs, { state: s, tripId: 1 }).canSave, true);
});

test('過ぎた時刻：警告は出すが保存は止めない。プレビューは入力が不正な間は出さない', () => {
  const { s, c } = build({ events: [EV('e1', 1, '2026-11-20T10:00')] });
  const base = { ...S.newReminderDraft({ state: s, tripId: 1, defaults: DEFAULTS }), title: '過去', targetType: 'none', targetId: null, trigger: 'absolute', date: '2020-01-01', time: '09:00', tz: 'Asia/Tokyo' };
  assert.equal(S.checkReminderDraft(base, { state: s, tripId: 1 }).canSave, true);
  const pv = S.previewReminderFire({ draft: base, state: s, tripId: 1, now: NOW });
  assert.deepEqual([pv.kind, pv.past, pv.fire.date, pv.fire.time, pv.fire.iso], ['fire', true, '2020-01-01', '09:00', '2020-01-01T00:00:00.000Z']);
  const future = S.previewReminderFire({ draft: { ...base, date: '2027-01-01' }, state: s, tripId: 1, now: NOW });
  assert.equal(future.past, false);
  assert.equal(S.previewReminderFire({ draft: { ...base, date: '2026-02-30' }, state: s, tripId: 1, now: NOW }).kind, 'none');
  assert.equal(S.previewReminderFire({ draft: { ...base, title: '' }, state: s, tripId: 1, now: NOW }).kind, 'none');
  assert.equal(O.buildSaveReminderOp({ reminderId: null, tripId: 1, draft: base })(s, ctxOf(c)).ok, true, '核も保存する');
  const row = S.buildReminderRow(Reminders.addReminder(s, { tripId: 1, ...S.draftToInput(base) }, clock()).state, Reminders.addReminder(s, { tripId: 1, ...S.draftToInput(base) }, clock()).value, NOW);
  assert.equal(row.status, 'past');
});

test('項目を対象にできる：その旅行の持ち物・買い物（日常の買い物は旅行に属さないが核は受ける）。チェック済みの項目は行で「チェック済みのため鳴りません」', () => {
  const { s } = build({ items: [{ listKind: 'packing', tripId: 1, title: 'p1' }, { listKind: 'shopping', tripId: 1, title: 's1', checked: true }, { listKind: 'packing', tripId: 2, title: 'other' }, { listKind: 'shopping', tripId: null, title: 'daily' }] });
  const choices = S.reminderItemChoices({ state: s, tripId: 1 });
  assert.deepEqual(choices.map((i) => [i.title, i.listKind]), [['p1', 'packing'], ['s1', 'shopping']]);
  const [p1, s1] = choices;
  const mk = (it) => ({ ...S.newReminderDraft({ state: s, tripId: 1, defaults: DEFAULTS }), title: 't', targetType: 'listItem', targetId: it.id, trigger: 'absolute' });
  assert.equal(S.checkReminderDraft(mk(p1), { state: s, tripId: 1 }).canSave, true);
  assert.equal(S.checkReminderDraft({ ...mk(p1), targetId: s.listItems.find((i) => i.title === 'other').id }, { state: s, tripId: 1 }).canSave, false, '他の旅行の項目は選べない');
  const saved = Reminders.addReminder(s, { tripId: 1, ...S.draftToInput(mk(s1)) }, clock());
  assert.equal(saved.ok, true);
  const row = S.buildReminderRow({ ...s, reminders: [saved.value] }, saved.value, NOW);
  assert.equal(row.status, 'itemChecked');
  assert.deepEqual(S.reminderPartTexts(row.parts, tJa).slice(0, 2), ['チェック済みのため鳴りません', '項目：s1']);
  assert.equal(tJa(S.REMINDER_ITEM_KIND_KEYS.packing), '持ち物リスト');
});

// ─── 保存の入力・失敗の文 ──────────────────────────────────────────────────────────────

test('保存の入力：全部の欄を明示する（更新で渡し忘れた欄が今の値のまま通らない）。更新は旅行・完了を変えない。無効のまま保存できる', () => {
  const { s, ids, c } = build({ events: [EV('e1', 1, '2026-12-20T10:00')], reminders: [relInput(1, 'e1', 30)] });
  const done = Reminders.setReminderDone(s, ids[0], true, c).state;
  const draft = { ...S.openReminderDraft({ reminderId: ids[0], state: done, defaults: DEFAULTS }), enabled: false, title: '  新しい名前  ', amountText: '2', unit: 'hour' };
  const r = O.buildSaveReminderOp({ reminderId: ids[0], tripId: 99, draft })(done, ctxOf(c));
  assert.equal(r.ok, true);
  assert.deepEqual([r.value.title, r.value.enabled, r.value.trigger, r.value.tripId, r.value.doneAt === done.reminders[0].doneAt, r.value.doneChangedAt === done.reminders[0].doneChangedAt], ['新しい名前', false, { kind: 'relative', offsetMinutes: 120 }, 1, true, true]);
  assert.equal(r.state.reminders.length, 1);
  // 型：ReminderUpdateInput は4欄すべて必須（ここでは実行時に、保存の入力が4欄を持つことを確かめる）
  assert.deepEqual(Object.keys(S.draftToInput(draft)).sort(), ['enabled', 'target', 'title', 'trigger']);
  // 追加：指さした旅行へ。追加の前後で他は変わらない
  const added = O.buildSaveReminderOp({ reminderId: null, tripId: 1, draft: { ...draft, title: '追加' } })(s, ctxOf(c));
  assert.equal(added.ok, true);
  assert.deepEqual(added.state.reminders.slice(0, 1), s.reminders);
  assert.equal(added.state.reminders.length, 2);
  // 完了・完了を戻す：今の状態の反対へ。doneChangedAt は核が更新
  const d1 = O.buildDoneReminderOp(s.reminders[0])(s, ctxOf(c));
  assert.deepEqual([d1.ok, d1.value.doneAt !== null, d1.value.doneChangedAt !== null], [true, true, true]);
  const d2 = O.buildDoneReminderOp(d1.value)(d1.state, ctxOf(c));
  assert.deepEqual([d2.ok, d2.value.doneAt, d2.value.doneChangedAt !== null], [true, null, true]);
});

test('失敗の文：核の issue code は辞書のキーへ対応づく（知らない code は一般の失敗の文）。id の重複・時刻の型の不正は一般の失敗の文', () => {
  const t = (i) => O.reminderIssueMessage(i, tJa);
  assert.equal(t({ code: 'reminder.titleRequired' }), tJa('proplus.reminders.error.titleRequired'));
  assert.equal(t({ code: 'reminder.titleTooLong', params: { max: 80 } }), 'リマインダー名は80文字以内にしてください');
  assert.equal(t({ code: 'reminder.targetTripMismatch' }), tJa('proplus.reminders.error.targetNotFound'));
  assert.equal(t({ code: 'reminder.idDuplicate' }), tJa('proplus.error.saveFailed'));
  assert.equal(t({ code: 'reminder.triggerInvalid' }), tJa('proplus.error.saveFailed'));
  assert.equal(t({ code: 'something.else' }), tJa('proplus.error.saveFailed'));
  assert.equal(t({ code: 'toString' }), tJa('proplus.error.saveFailed'), 'プロトタイプの名前でも落ちない');
  for (const [code, key] of Object.entries(O.REMINDER_ISSUE_KEYS)) assert.notEqual(DICTIONARIES.ja[key], undefined, `${code} → ${key}`);
  const { s, c } = build({ events: [EV('e1', 1, '2026-12-20T10:00')], reminders: [relInput(1, 'e1', 30)] });
  const dup = O.reminderOps.add(relInput(1, 'e1', 30))(s, { ...ctxOf(c), newId: () => s.reminders[0].id });
  assert.deepEqual([dup.ok, dup.errors], [false, [tJa('proplus.error.saveFailed')]]);
});

test('編集の部品の出し分け：見るだけは入力欄でなく文字・保存と削除は出ない／書ける時は変更があって通る時だけ保存できる／追加は変更が無くても（通れば）保存できる', () => {
  const { s, ids } = build({ events: [EV('e1', 1, '2026-12-20T10:00')], reminders: [relInput(1, 'e1', 30)] });
  const original = S.openReminderDraft({ reminderId: ids[0], state: s, defaults: DEFAULTS });
  const ctl = (over) => S.reminderFormControls({ mode: 'edit', editable: true, actions: FULL_ACTIONS, busy: false, draft: original, original, state: s, tripId: 1, ...over });
  const ro = ctl({ editable: false, actions: NONE_ACTIONS });
  assert.deepEqual([ro.asText, ro.fieldsEditable, ro.showSave, ro.showDelete, ro.showRelative, ro.showAbsolute, ro.showCounters], [true, false, false, false, false, false, false]);
  const rw = ctl({});
  assert.deepEqual([rw.asText, rw.showSave, rw.showDelete, rw.showRelative, rw.showAbsolute, rw.saveEnabled, rw.saveLabel], [false, true, true, true, false, false, 'common.save']);
  assert.equal(ctl({ draft: { ...original, title: 'z' } }).saveEnabled, true);
  assert.equal(ctl({ draft: { ...original, title: 'z' }, busy: true }).saveEnabled, false, '保存中は押せない');
  assert.equal(ctl({ draft: { ...original, title: '' } }).saveEnabled, false);
  assert.equal(ctl({ draft: { ...original, trigger: 'absolute', targetType: 'none', targetId: null, date: '2026-12-25', time: '09:00', tz: 'UTC' } }).showAbsolute, true);
  assert.deepEqual(ctl({ draft: { ...original, trigger: 'absolute' } }).targetTypes, ['none', 'event', 'listItem']);
  assert.deepEqual(rw.targetTypes, ['event'], '相対は予定だけ');
  const add = S.reminderFormControls({ mode: 'create', editable: true, actions: FULL_ACTIONS, busy: false, draft: { ...original, title: 'n' }, original: null, state: s, tripId: 1 });
  assert.deepEqual([add.saveEnabled, add.saveLabel, add.showDelete], [true, 'proplus.ui.add', false]);
  assert.equal(S.reminderFormControls({ mode: 'create', editable: false, actions: NONE_ACTIONS, busy: false, draft: original, original: null, state: s, tripId: 1 }).saveEnabled, false);
});

test('入力を書き換えない：画面の入力の組み立て・一覧の見せ方・計画は凍らせた状態でも動く', () => {
  const { s, ids, c } = build({ events: [EV('e1', 1, '2026-12-20T10:00')], items: [{ listKind: 'packing', tripId: 1, title: 'p' }], reminders: [relInput(1, 'e1', 30), absInput(1, '2026-12-25T09:00', 'UTC')] });
  const frozen = deepFreeze(JSON.parse(JSON.stringify(s)));
  const view = S.buildRemindersView({ state: frozen, tripId: 1, actions: FULL_ACTIONS, now: NOW });
  S.buildNextRingsView({ state: frozen, tripId: 1, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, now: NOW, endedTripIds: NO_ENDED });
  const draft = S.openReminderDraft({ reminderId: ids[0], state: frozen, defaults: DEFAULTS });
  S.checkReminderDraft(draft, { state: frozen, tripId: 1 });
  S.previewReminderFire({ draft, state: frozen, tripId: 1, now: NOW });
  S.reminderEventChoices(frozen.events, 1, true);
  S.reminderItemChoices({ state: frozen, tripId: 1 });
  O.buildSaveReminderOp({ reminderId: ids[0], tripId: 1, draft })(frozen, ctxOf(c));
  O.buildDoneReminderOp(view.items[0].row.reminder)(frozen, ctxOf(c));
  O.buildRemoveReminderOp(ids[1])(frozen, ctxOf(c));
  assert.equal(S.countLiveReminders(frozen), 2);
});

test('書ける組：access・読み込み・削除の途中・保存の結果が分からない の全部の組（store の入口の組も満たす時だけ書ける）。旅行が無い時の案内の文は誰にも同じ（H-X28 3-A で改め）', () => {
  for (const access of ACCESSES) for (const loadStatus of LOADS) for (const di of [false, true]) for (const su of [false, true]) {
    const want = access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty') && !di && !su;
    assert.equal(S.canEditReminders(access, loadStatus, di, su), want, `${access}/${loadStatus.status}/${di}/${su}`);
  }
  // H-X28 3-A で期待を変えた：以前は書ける人に「書けます」・見るだけの人に「表示されます」（pickTrip / .readOnly）。今は共通の1つ「進行中（使用中）の旅行がありません」
  assert.equal(S.noTripMessageKey(true), 'proplus.ui.noTrip.message');
  assert.equal(S.noTripMessageKey(false), 'proplus.ui.noTrip.message');
  assert.equal(tJa('proplus.ui.noTrip.message'), '進行中（使用中）の旅行がありません。');
  const ro = S.resolveRemindersScreen({ access: 'read_only', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: null });
  assert.deepEqual(ro, { kind: 'noTrip', editable: false });
  assert.equal(S.noTripMessageKey(ro.editable), 'proplus.ui.noTrip.message');
});

test('対象を選んでいない（id なし）の保存は、対象が見つからないで止まるが「選んでいた対象が消えた」案内は出さない', () => {
  const { s } = build({ events: [EV('e1', 1, '2026-12-20T10:00')] });
  const base = { ...S.newReminderDraft({ state: s, tripId: 1, defaults: DEFAULTS }), title: 't', targetType: 'event', targetId: null };
  const none = S.checkReminderDraft(base, { state: s, tripId: 1 });
  assert.deepEqual([none.canSave, none.targetMissing, none.targetGone], [false, true, false]);
  const gone = S.checkReminderDraft({ ...base, targetId: 'nope' }, { state: s, tripId: 1 });
  assert.deepEqual([gone.canSave, gone.targetMissing, gone.targetGone], [false, true, true]);
});

// ─── 本物の engine で：失敗・削除中・連打・戻る・権限 ───────────────────────────────────

const L = C.makeNativeLayout('file:///doc/');
const MAIN = L.v2.main;

function mkEngine(env) {
  let n = 0;
  return E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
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
  await engine.apply((st) => ({ ok: true, state: { ...st, events: [EV('e1', 1, '2026-12-20T10:00'), EV('e2', 2, '2026-12-21T10:00')] }, value: null }));
  return { env, engine };
}
const draftFor = (engine, over = {}) => ({ ...S.newReminderDraft({ state: engine.getState().data, tripId: 1, defaults: DEFAULTS }), title: 'X', targetId: 'e1', ...over });
const saveOp = (engine, over = {}) => O.buildSaveReminderOp({ reminderId: null, tripId: 1, draft: draftFor(engine), ...over });
const liveCount = (engine) => engine.getState().data.reminders.filter((r) => r.deletedAt === null).length;

function editStateOf(engine, reminderId, deleting, over = {}) {
  const st = engine.getState();
  return S.resolveReminderEdit({ access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, tripId: 1, reminderId, reminders: st.data.reminders, deleting, ...over });
}

test('保存が失敗しても成功に見えない：理由が残り、戻らず、状態は元のまま（追加・更新・完了・削除）', async () => {
  const { env, engine } = await ready();
  const id = (await engine.apply(saveOp(engine))).value.id;
  const before = JSON.stringify(engine.getState().data.reminders);
  const mks = [
    () => saveOp(engine, { draft: draftFor(engine, { title: 'second' }) }),
    () => O.buildSaveReminderOp({ reminderId: id, tripId: 1, draft: draftFor(engine, { title: 'changed' }) }),
    () => O.buildDoneReminderOp(engine.getState().data.reminders[0]),
    () => O.buildRemoveReminderOp(id),
  ];
  for (const mk of mks) {
    env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
    const { deps, seen } = flowDeps();
    assert.equal(await F.runApplyFlow({ ...deps, apply: () => engine.apply(mk()) }), 'failed');
    assert.deepEqual(seen.errors, [tJa('proplus.error.saveFailed')], '理由が残る');
    assert.deepEqual(seen.log, ['stay'], '戻らない');
    assert.equal(JSON.stringify(engine.getState().data.reminders), before, '状態は元のまま');
  }
});

test('削除の保存が失敗すると、リマインダーは一度「無い」状態になって戻る。deleting を保てばフォームは畳まれず、失敗の理由が画面に残る', async () => {
  const { env, engine } = await ready();
  const id = (await engine.apply(saveOp(engine))).value.id;
  const plain = [];
  const held = [];
  engine.subscribe(() => { plain.push(editStateOf(engine, id, false).kind); held.push(editStateOf(engine, id, true)); });
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  const { deps, seen } = flowDeps();
  assert.equal(await F.runApplyFlow({ ...deps, apply: () => engine.apply(O.buildRemoveReminderOp(id)) }), 'failed');
  assert.deepEqual(seen.errors, [tJa('proplus.error.saveFailed')]);
  assert.deepEqual(seen.log, ['stay']);
  assert.equal(engine.getState().data.reminders.find((r) => r.id === id).deletedAt, null, '状態は戻っている');
  assert.ok(plain.includes('notFound'), '再現：保てないと、保存の途中で「見つかりません」になる');
  assert.ok(held.length > 0 && held.every((h) => h.kind === 'form' && h.mode === 'edit' && h.editable), 'deleting を保てば、保存の間も戻った後もフォーム');
});

test('削除が成功すれば戻る（前面にある時だけ）。前面でない間の成功は、前面に来た時に戻る。戻るのは1画面だけ', async () => {
  const { engine } = await ready();
  const id = (await engine.apply(saveOp(engine))).value.id;
  const a = flowDeps();
  assert.equal(await F.runApplyFlow({ ...a.deps, apply: () => engine.apply(O.buildRemoveReminderOp(id)) }), 'leave');
  assert.deepEqual(a.seen.log, ['leave'], '戻る動きは1回');
  assert.equal(editStateOf(engine, id, true).kind, 'form');
  const id2 = (await engine.apply(saveOp(engine, { draft: draftFor(engine, { title: 'B' }) }))).value.id;
  const b = flowDeps({ isFocused: () => false });
  assert.equal(await F.runApplyFlow({ ...b.deps, apply: () => engine.apply(O.buildRemoveReminderOp(id2)) }), 'none');
  assert.deepEqual(b.seen.log, []);
  const calls = [];
  assert.equal(b.deps.deferral.resume({ leave: () => calls.push('leave'), release: () => calls.push('release') }), 'left');
  assert.deepEqual(calls, ['leave']);
  // 追加の成功も、戻る動きは1回
  const c = flowDeps();
  assert.equal(await F.runApplyFlow({ ...c.deps, apply: () => engine.apply(saveOp(engine, { draft: draftFor(engine, { title: 'C' }) })) }), 'leave');
  assert.deepEqual(c.seen.log, ['leave']);
});

test('保存・完了の連打は1回だけ（同じ門を通る2回目は apply を呼ばない）。門が無ければ複数件になる（再現）', async () => {
  const { engine } = await ready();
  const gate = F.createBusyGate();
  const mk = () => flowDeps({ gate, apply: () => engine.apply(saveOp(engine)) }).deps;
  assert.deepEqual(await Promise.all([F.runApplyFlow(mk()), F.runApplyFlow(mk()), F.runApplyFlow(mk())]), ['leave', 'busy', 'busy']);
  assert.equal(liveCount(engine), 1);
  const bare = await Promise.all([engine.apply(saveOp(engine)), engine.apply(saveOp(engine))]);
  assert.deepEqual(bare.map((r) => r.ok), [true, true]);
  assert.equal(liveCount(engine), 3);
  // 完了の連打
  const g2 = F.createBusyGate();
  const r0 = engine.getState().data.reminders[0];
  const done = () => flowDeps({ gate: g2, leaveOnSuccess: false, apply: () => engine.apply(O.buildDoneReminderOp(engine.getState().data.reminders.find((r) => r.id === r0.id))) }).deps;
  assert.deepEqual(await Promise.all([F.runApplyFlow(done()), F.runApplyFlow(done())]), ['done', 'busy']);
  assert.notEqual(engine.getState().data.reminders.find((r) => r.id === r0.id).doneAt, null, '1回だけ反転（2回なら戻る）');
});

test('追加：書く旅行が保存の前に消えていれば、保存せず理由を出して残る（precheck）', async () => {
  const { engine } = await ready();
  const gone = flowDeps({ precheck: async () => false, apply: () => engine.apply(saveOp(engine)) });
  assert.equal(await F.runApplyFlow(gone.deps), 'failed');
  assert.deepEqual(gone.seen.errors, [tJa('proplus.error.tripGone')]);
  assert.equal(liveCount(engine), 0, '消えた旅行へ保存しない');
});

test('保存の結果が分からない時（saveUnknown）：書き込みを止め、画面は書けない見せ方になる。止めた後の操作は理由つきで失敗し、戻らない', async () => {
  const { env, engine } = await ready();
  const id = (await engine.apply(saveOp(engine))).value.id;
  env.ctl.failRead.add(MAIN);
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  const first = flowDeps();
  assert.equal(await F.runApplyFlow({ ...first.deps, apply: () => engine.apply(O.buildDoneReminderOp(engine.getState().data.reminders[0])) }), 'failed');
  assert.equal(engine.getState().saveUnknown, true);
  const st = engine.getState();
  const screen = S.resolveRemindersScreen({ access: st.access, loadStatus: st.loadStatus, deleteIncomplete: st.deleteIncomplete, saveUnknown: st.saveUnknown, tripId: 1 });
  assert.equal(screen.kind, 'ready');
  assert.deepEqual([screen.editable, screen.notice, screen.actions], [false, 'saveUnknown', NONE_ACTIONS]);
  assert.equal(S.buildRemindersView({ state: st.data, tripId: 1, actions: screen.actions, now: NOW }).items.length, 1, '中身は読める');
  assert.equal(S.REMINDERS_WRITE_NOTICE_KEYS.saveUnknown, 'proplus.notes.saveUnknown');
  assert.deepEqual(editStateOf(engine, null, false), { kind: 'writeBlocked', notice: 'saveUnknown' });
  const e = editStateOf(engine, id, false);
  assert.deepEqual([e.kind, e.editable, e.notice], ['form', false, 'saveUnknown']);
  env.ctl.failRead.clear();
  const muts = env.ctl.mut;
  const second = flowDeps();
  assert.equal(await F.runApplyFlow({ ...second.deps, apply: () => engine.apply(O.buildRemoveReminderOp(id)) }), 'failed');
  assert.equal(env.ctl.mut, muts, '書き込みは起きない');
  assert.ok(second.seen.errors.length > 0 && !second.seen.log.includes('leave'));
  await engine.load();
  assert.equal(engine.getState().saveUnknown, false);
});

test('見るだけ・案内の権限では、store の入口が書き込みを断る（画面の出し分けが漏れても書けない）', async () => {
  const { engine } = await ready();
  const id = (await engine.apply(saveOp(engine))).value.id;
  for (const access of ['read_only', 'upsell']) {
    engine.setAccess(access);
    for (const op of [saveOp(engine), O.buildDoneReminderOp(engine.getState().data.reminders[0]), O.buildRemoveReminderOp(id)]) {
      const r = await engine.apply(op);
      assert.equal(r.ok, false, access);
    }
    assert.equal(engine.getState().data.reminders.filter((r) => r.deletedAt === null && r.doneAt === null).length, 1, `${access}: 変わらない`);
  }
  engine.setAccess('read_only');
  assert.deepEqual((await engine.apply(saveOp(engine))).errors, [tJa('proplus.error.readOnly')]);
});

test('本物の engine：追加 → 更新 → 完了 → 完了を戻す → 削除。他のリマインダー・他の旅行は変わらない', async () => {
  const { engine } = await ready();
  const a = (await engine.apply(saveOp(engine, { draft: draftFor(engine, { title: 'A' }) }))).value;
  const b = (await engine.apply(O.buildSaveReminderOp({ reminderId: null, tripId: 2, draft: draftFor(engine, { title: 'B', targetId: 'e2' }) }))).value;
  assert.deepEqual([a.tripId, b.tripId], [1, 2]);
  const upd = await engine.apply(O.buildSaveReminderOp({ reminderId: a.id, tripId: 1, draft: { ...S.draftFromReminder(a, engine.getState().data, DEFAULTS), title: 'A2', unit: 'hour', amountText: '3' } }));
  assert.equal(upd.ok, true);
  const stateA = () => engine.getState().data.reminders.find((r) => r.id === a.id);
  assert.deepEqual([stateA().title, stateA().trigger], ['A2', { kind: 'relative', offsetMinutes: 180 }]);
  await engine.apply(O.buildDoneReminderOp(stateA()));
  assert.notEqual(stateA().doneAt, null);
  await engine.apply(O.buildDoneReminderOp(stateA()));
  assert.equal(stateA().doneAt, null);
  await engine.apply(O.buildRemoveReminderOp(a.id));
  assert.notEqual(stateA().deletedAt, null);
  assert.deepEqual(S.buildReminderRows(engine.getState().data, 1, NOW), []);
  assert.deepEqual(S.buildReminderRows(engine.getState().data, 2, NOW).map((r) => r.reminder.title), ['B']);
  assert.equal(S.countLiveReminders(engine.getState().data), 1);
});

// ─── 辞書 ─────────────────────────────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(rel, 'utf8').replace(/\r\n/g, '\n');
const SOURCES = [
  'src/lib/proplus/reminders-screen-core.ts', 'src/lib/proplus/reminders-ops-core.ts', 'src/app/proplus/reminders.tsx', 'src/app/proplus/reminders-edit.tsx',
  'src/app/proplus/_layout.tsx', 'src/lib/proplus/trip-hub-screen-core.ts',
];

test('辞書：リマインダーの画面が使うキーは13言語にあり、補間名が ja と同じ・複数形の形が言語に合う。画面の書く参照も辞書にある', () => {
  const keys = new Set();
  for (const f of SOURCES) for (const m of stripComments(read(f)).matchAll(/'(proplus\.reminders\.[\w.]+)'/g)) keys.add(m[1]);
  // 画面の側が `t(...)` へ渡す、他の画面と共有するキー
  for (const f of ['src/app/proplus/reminders-edit.tsx', 'src/app/proplus/reminders.tsx', 'src/lib/proplus/reminders-screen-core.ts', 'src/lib/proplus/reminders-ops-core.ts']) {
    for (const m of stripComments(read(f)).matchAll(/'((?:proplus\.(?:notes|lists|event|schedule|ui|error)|common|date)\.[\w.]+)'/g)) keys.add(m[1]);
  }
  assert.ok(keys.size >= 68, `キーの数：${keys.size}`);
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
      assert.notEqual(textOf(v).trim(), '', `${lang} ${key}: 空`);
    }
  }
  // 辞書の W-16a の全キー（画面が間接に引くものを含む）が13言語にそろう
  const all = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('proplus.reminders.'));
  // H-X28 3-A：pickTrip / .readOnly の2キーを辞書から消したので、下限を 68 から 66 へ（今は 67 キー。以前は 69 キーで余裕 1 だった）
  assert.ok(all.length >= 66, `W-16a のキー：${all.length}`);
  for (const k of all) assert.ok(keys.has(k), `${k}: 画面・core が使っていないキーが辞書に残っている`);
  assert.equal(tJa('proplus.reminders.row.minutesBefore', { count: 30 }), '30分前');
  assert.equal(tJa('proplus.reminders.next.more', { title: 'A', date: '2026-12-20', time: '08:00', tz: 'UTC', count: 2 }), '次に鳴る：A（2026-12-20 08:00・UTC）ほか2件');
});

test('辞書：リマインダーの名前が言語ごとに違う（英語のままにしない言語）。複数形（英語・ドイツ語など）は 1 と 2 で形が変わる', () => {
  for (const lang of APP_LANGUAGES.filter((l) => l !== 'en')) assert.notEqual(DICTIONARIES[lang]['proplus.reminders.title'], DICTIONARIES.en['proplus.reminders.title'], lang);
  const tEn = createTranslator(DICTIONARIES, 'en');
  assert.equal(tEn('proplus.reminders.row.minutesBefore', { count: 1 }), '1 minute before');
  assert.equal(tEn('proplus.reminders.row.minutesBefore', { count: 30 }), '30 minutes before');
  assert.equal(tEn('proplus.reminders.row.daysBefore', { count: 1 }), '1 day before');
  assert.equal(tEn('proplus.reminders.row.daysBefore', { count: 2 }), '2 days before');
});

// ─── 画面の静的な決まり（一般の規則は proplus-screens-static.test.mjs。ここはリマインダーの画面に固有の結線） ───────────

const SCREENS = ['src/app/proplus/reminders.tsx', 'src/app/proplus/reminders-edit.tsx'];
const code = (p) => stripComments(read(p));

test('静的：2画面は対象に入り、一般の規則を守る。通知の部品（expo-notifications）・記録・DB・為替・換算・課金を import しない', () => {
  const paths = flowScreenPaths();
  for (const p of SCREENS) {
    assert.ok(paths.includes(p), p);
    assert.deepEqual(proplusScreenViolations(code(p)), [], p);
  }
  for (const p of [...SCREENS, 'src/lib/proplus/reminders-screen-core.ts', 'src/lib/proplus/reminders-ops-core.ts', 'src/hooks/use-now.ts']) {
    const src = code(p);
    assert.equal(/expo-notifications|scheduleNotificationAsync|cancelScheduledNotification|requestPermissionsAsync/.test(src), false, `${p}: 通知を予約しない（W-16b）`);
    for (const imp of src.matchAll(/from '([^']+)'/g)) {
      assert.equal(/history|sqlite|\bdb\b|database|\bfx\b|rate|convert|currency|purchase|revenuecat|billing|record/i.test(imp[1]), false, `${p}: ${imp[1]}`);
    }
    assert.equal(/INSERT |UPDATE |DELETE FROM|runAsync|execAsync/.test(src), false, `${p}: DB へ書かない`);
  }
  assert.equal(/\bnotification\b/i.test(code('src/lib/proplus/reminders-ops-core.ts')), false);
  assert.equal(/loadTrips|useSQLite|getAllAsync|\bdb\b/.test(code('src/hooks/use-now.ts')), false, 'use-now は DB を読まない');
  // use-all-trip-names は旅行の読み込みの失敗を握って落ちない（読めなかった時は status が failed・名前なしの案内）
  assert.match(code('src/hooks/use-all-trip-names.ts'), /\.catch\(/);
});

test('静的：日本語の直書きが無い・上限の数値を書かない（辞書と PROPLUS_LIMITS だけ）・翻訳の内容を保存しない', () => {
  for (const p of [...SCREENS, 'src/lib/proplus/reminders-ops-core.ts', 'src/lib/proplus/reminders-screen-core.ts', 'src/hooks/use-now.ts']) {
    assert.equal(/[぀-ヿ一-鿿]/.test(code(p)), false, `${p}: 日本語の直書き`);
    assert.equal(/\b(10080|80|50)\b/.test(code(p).replace(/'[^']*'/g, "''")), false, `${p}: 上限の数値`);
  }
  const core = code('src/lib/proplus/reminders-screen-core.ts');
  assert.match(core, /PROPLUS_LIMITS\.reminderTitleMax/);
  assert.match(core, /PROPLUS_LIMITS\.reminderOffsetMaxMinutes/);
  assert.match(code('src/app/proplus/reminders.tsx'), /PROPLUS_LIMITS\.notificationMaxScheduled/);
  assert.equal(/translat|aiTranslate/i.test(code('src/lib/proplus/reminders-screen-core.ts') + code('src/lib/proplus/reminders-ops-core.ts')), false, '翻訳の内容に触れない');
});

test('静的：一覧の結線（状態・一覧・次に鳴る・完了・連打の門・押せる範囲・読み上げ）', () => {
  const list = code('src/app/proplus/reminders.tsx');
  // H-X25 5-B（B3a）：一覧に出す旅行は `listTripId`（経路の引数の旅行が先・無ければ使用中の旅行）。開いた旅行の読み込みの門（`opened.gate`）も渡す
  assert.match(list, /resolveRemindersScreen\(\{ access, loadStatus, deleteIncomplete, saveUnknown, tripId: listTripId, openedGate: opened\.gate \}\)/);
  assert.match(list, /buildRemindersView\(\{ state: data, tripId: screen\.tripId, actions: screen\.actions, now \}\)/);
  // 終了した旅行の id（H-X25）は、旅行の一覧の読み込み（useAllTripNames）から core の endedTripIdsOf で作った集合を渡す（空の集合・直書きにしない）
  assert.match(list, /buildNextRingsView\(\{ state: data, tripId: screen\.tripId, access, loadStatus, deleteIncomplete, saveUnknown, now, endedTripIds \}\)/);
  assert.match(list, /const endedTripIds = endedTripIdsOf\(useAllTripNames\(screen\.kind === 'ready'\)\);/);
  assert.match(list, /createTapGate\(Date\.now\)/);
  assert.equal((list.match(/tapGate\.current\.tap\(\)/g) ?? []).length, 2, '追加・行を開く');
  assert.match(list, /flow\.run\(buildDoneReminderOp\(row\.reminder\)\)/);
  assert.match(list, /hitSlop=\{REMINDER_ACTION_HIT_SLOP\}/);
  assert.match(list, /accessibilityLabel=\{t\(done\.a11y, \{ title: row\.reminder\.title \}\)\}/);
  assert.match(list, /\{view\.showAdd && <PrimaryButton/);
  assert.match(list, /\{done !== null && \(/);
  assert.match(list, /rings\.kind === 'hidden' && rings\.ringsOff/);
  assert.match(list, /rings\.kind === 'next'/);
  assert.match(list, /rings\.kind === 'none'/);
  assert.match(list, /rings\.kind === 'ended'/);
  assert.equal(/loadStatus\.status|access ===|access !==/.test(list), false, '権限・状態は core が決める');
  assert.equal(/Date\.now\(\)|new Date\(/.test(list.replace('createTapGate(Date.now)', '')), false, '描画の中で時計を読まない（useNow）');
  const h = S.REMINDER_ACTION_HIT_SLOP;
  assert.ok(31 + h.top + h.bottom >= 44, '縦');
  assert.ok(h.left >= 0 && h.right >= 0);
});

test('静的：編集の結線（保存・削除の入口は2つ・固定した旅行・下書きは core を通す・見るだけは選べる文字・削除は確認を経る）', () => {
  const edit = code('src/app/proplus/reminders-edit.tsx');
  assert.match(edit, /resolveReminderEdit\(\{[^}]*\breminders: data\.reminders, deleting: flow\.deleting,\s*\}\)/, 'deleting は flow の値');
  assert.match(edit, /tripId: openedTripId/);
  // H-X25 5-B（B2a）：この画面は経路の引数 tripId を読む形（`settleOpenedPin`。固定は経路の引数と組）になった。旧い期待（`pinOpenedTripId(openedTripId, activeTripId, route)`・route は none）は、
  // 固定し直しの形が変わったので、新しい形（保存先は今の描画の固定 `settledPin.tripId`）へ直した。意味は同じ：追加は開いた時の旅行へ保存する（経路の旅行が先）
  assert.match(edit, /const route = parseRouteTripId\(tripParam\);/);
  assert.match(edit, /const openedTripId = settledPin\.tripId;/);
  assert.match(edit, /flow\.run\(buildSaveReminderOp\(\{ reminderId, tripId, draft \}\), \{ leaveOnSuccess: true, requireTripId: mode === 'create' \? tripId : null \}\)/);
  assert.match(edit, /flow\.run\(buildRemoveReminderOp\(reminderId\), \{ leaveOnSuccess: true, intent: 'delete' \}\)/);
  assert.match(edit, /if \(!controls\.saveEnabled\) return;/);
  assert.match(edit, /applyReminderDraftPatch\(d, patch, controls\.fieldsEditable\)/);
  // 戻り先も経路の旅行を持つ（B2a：一覧を経ずに直接開いて保存しても、開いている旅行の一覧へ移る）。経路が無ければ params は無い（今まで通り `/proplus/reminders`）
  assert.match(edit, /useApplyFlow\(\{ fallback: \{ pathname: '\/proplus\/reminders', params: routeTripParams\(route\) \} \}\)/);
  assert.match(edit, /Alert\.alert\(/);
  assert.equal((edit.match(/<ThemedText selectable/g) ?? []).length, 2, '見るだけ：題名と内容は選んでコピーできる文字');
  assert.equal(/\[busy, setBusy\]/.test(edit), false, '二重の押下は useApplyFlow の門');
  assert.equal(/\b(addReminder|updateReminder|setReminderDone|deleteReminder|reminderOps)\b/.test(edit), false, '操作は build*Op を通す');
  assert.equal((edit.match(/accessibilityLabel=\{t\('proplus\.reminders\.field\.\w+'\)\}/g) ?? []).length >= 3, true, '入力欄の読み上げ');
  assert.equal(/Date\.now\(\)|new Date\(\)/.test(edit.replace('localYmd(new Date())', '')), false, '描画の中で時計を読まない');
  // 通知は予約しない旨・設定の案内を、設計に無いのに足していない
  assert.equal(/通知|notification|設定/i.test(edit), false);
});

test('静的：発注者の追加の規則 1〜7 を、このリマインダーの画面が守っている（規則3は、ほかで直された値の読み直しを足したので、setDraft は入力と読み直しの 2 か所）', () => {
  const list = code('src/app/proplus/reminders.tsx');
  const edit = code('src/app/proplus/reminders-edit.tsx');
  // 規則1：use-proplus・stores・use-apply-flow の import に `as` の別名を付けない。結果を別名で取り直して `.data.~.map` で並べない
  for (const src of [list, edit]) {
    for (const m of src.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'(@\/(?:hooks\/use-proplus|stores\/[\w-]+|hooks\/use-apply-flow))'/g)) assert.equal(/\bas\b/.test(m[1]), false, m[2]);
    assert.equal(/\.data\.\w+\.(map|filter|find|sort)\(/.test(src), false, '一覧は buildXxxView の結果だけ');
  }
  // 規則2：flow.run を呼ぶ処理の中に router. を置かない（run を持つ部品 ReminderRows・ReminderEditForm に router. が無い）
  assert.equal(/router\./.test(list.slice(list.indexOf('function ReminderRows'))), false, 'ReminderRows');
  assert.equal(/router\./.test(edit.slice(edit.indexOf('function ReminderEditForm'))), false, 'ReminderEditForm');
  // 規則3：setDraft に別名を付けない・core を通さずに変えない
  const setDrafts = [...edit.matchAll(/\bsetDraft\b/g)];
  assert.equal(setDrafts.length, 3, 'useState の分割代入と、applyReminderDraftPatch を通す1か所・読み直しの1か所だけ');
  assert.match(edit, /const \[draft, setDraft\] = useState/);
  assert.match(edit, /setDraft\(\(d\) => applyReminderDraftPatch\(d, patch, controls\.fieldsEditable\)\)/);
  assert.match(edit, /setDraft\(\(d\) => applyReloadPatch\(d, original, reloaded, sameReminderDraft\)\)/);
  // 規則4：access・saveUnknown・deleteIncomplete・loadStatus は省略形だけ（`name: 式` を書かない）
  for (const src of [list, edit]) assert.equal(/\b(access|saveUnknown|deleteIncomplete|loadStatus)\s*:/.test(src), false);
  // 規則5：フォームへ渡す旅行は開いた時に固定した値だけ。activeTripId を直接渡さない
  assert.match(edit, /<ReminderEditForm[\s\S]*?tripId=\{state\.tripId\}/);
  assert.equal(/<ReminderEditForm[^>]*activeTrip/.test(edit), false);
  // H-X25 5-B（B2a）：初期値は `useState<OpenedPin>(() => initialOpenedPin(activeTripId, route))`（route が none の間、使用中の旅行と同じ値になる：核の試験が固定している）。
  // 旧い期待（`useState(() => pinOpenedTripId(null, activeTripId, route))`）は、固定を経路の引数と組で持つ形に変わったので直した
  assert.match(edit, /const \[pin, setPin\] = useState<OpenedPin>\(\(\) => initialOpenedPin\(activeTripId, route\)\)/);
  assert.equal(/tripId: activeTripId|tripId=\{activeTripId\}|tripId: activeTrip/.test(edit), false);
  // 規則6：この検査のソースの読み込みは \r\n を \n にそろえる（read）
  assert.equal(/\r/.test(edit), false);
  // 規則7：DB を読む hook（use-all-trip-names）は失敗を握る。新しい hook は DB を読まない（上の test）
  assert.match(code('src/hooks/use-all-trip-names.ts'), /\.catch\(\(\) => alive && setResult\(\{ epoch, status: 'failed', trips: \[\] \}\)\)/);
});

test('静的：入口（_layout・index）と型：2画面の Stack.Screen・まとめの行。既存の場所・予定の画面は変えていない', () => {
  const layout = code('src/app/proplus/_layout.tsx');
  for (const name of ['reminders', 'reminders-edit']) assert.match(layout, new RegExp(`name="${name}"`));
  assert.match(layout, /title: t\('proplus\.reminders\.title'\)/);
  assert.match(layout, /title: t\('proplus\.reminders\.edit\.title'\)/);
  const rows = code('src/lib/proplus/trip-hub-screen-core.ts');
  assert.ok(rows.includes("case 'reminders': return row('proplus.reminders.title', t('proplus.reminders.home.count', { count: s.reminders }));"));
  assert.ok(code('src/lib/trip-records-entry-core.ts').includes("pathname: '/proplus/reminders'"));
  // 期待の変更の理由（PP-02 の日ごとの流れ）：予定の画面（schedule.tsx）は、選んだ日のリマインダーを出して押すと一覧へ移る（読むだけ）。登録・編集は足していない
  for (const f of ['places.tsx', 'place-edit.tsx', 'events.tsx', 'event-edit.tsx']) {
    const p = `src/app/proplus/${f}`;
    if (!fs.existsSync(p)) continue;
    assert.equal(/reminders/.test(read(p)), false, `${f}: リマインダーを足していない`);
  }
  assert.equal(/reminders-edit|addReminder|updateReminder|deleteReminder/.test(read('src/app/proplus/schedule.tsx')), false, 'schedule.tsx: リマインダーの登録・編集を足していない');
  // 共有の4ファイルは「リマインダーの登録」以外を変えていない（規則の本体は同じ）
  const sources = read('src/lib/proplus/proplus-static-sources.mjs');
  assert.match(sources, /export const FLOW_SCREEN_PREFIXES = \['notes', 'lists', 'reminders', 'attachments', 'event-edit', 'place-edit'\];/);
  assert.equal(read('src/hooks/use-now.ts').includes('use-apply-flow'), false);
});

// ─── 独立検品の指摘 D：生き残った書き換えを止める試験・終日の相対の案内・上限の文 ───────────────────────────

test('過ぎたかの境目：鳴る時刻ちょうどは「過ぎた」（<= ）。1ms 前は過ぎていない・1ms 後は過ぎた（プレビューと行の状態が一致）', () => {
  const { s } = build({ events: [] });
  const base = { ...S.newReminderDraft({ state: s, tripId: 1, defaults: DEFAULTS }), title: '境目', targetType: 'none', targetId: null, trigger: 'absolute', date: '2026-12-10', time: '09:00', tz: 'Asia/Tokyo' };
  const fire = new Date('2026-12-10T00:00:00.000Z'); // 東京の 09:00
  const at = (ms) => S.previewReminderFire({ draft: base, state: s, tripId: 1, now: new Date(fire.getTime() + ms) });
  assert.equal(at(0).fire.iso, fire.toISOString());
  assert.deepEqual([at(-1).past, at(0).past, at(1).past], [false, true, true]);
  // 行の状態（核の `isReminderActive` と合わせた時刻の比べ）も、同じ境目
  const added = Reminders.addReminder(s, { tripId: 1, ...S.draftToInput(base) }, clock());
  const status = (ms) => S.buildReminderRow(added.state, added.value, new Date(fire.getTime() + ms)).status;
  assert.deepEqual([status(-1), status(0), status(1)], ['upcoming', 'past', 'past']);
});

test('localYmd：端末の今日の日付（YYYY-MM-DD）。1月・12月・月末・うるう日・1桁の月日（端末の時刻帯に依らない：日付は年月日の欄から作る）', () => {
  const cases = [
    [[2026, 0, 1], '2026-01-01'], [[2026, 11, 31], '2026-12-31'], [[2026, 0, 31], '2026-01-31'], [[2026, 1, 28], '2026-02-28'],
    [[2028, 1, 29], '2028-02-29'], [[2026, 5, 30], '2026-06-30'], [[2026, 8, 9], '2026-09-09'], [[2026, 9, 10], '2026-10-10'], [[2027, 2, 1], '2027-03-01'],
  ];
  for (const [[y, m, d], want] of cases) {
    assert.equal(S.localYmd(new Date(y, m, d, 12)), want, `${y}-${m + 1}-${d}`);
    assert.equal(S.localYmd(new Date(y, m, d, 0, 0, 0)), want, `${want} 0:00`);
    assert.equal(S.localYmd(new Date(y, m, d, 23, 59, 59)), want, `${want} 23:59`);
  }
  assert.equal(S.localYmd(new Date(2026, 0, 31 + 1, 12)), '2026-02-01', '1月31日の翌日');
});

test('行の「終日なので当日 0:00 が基準」の印：そのリマインダー自身の対象の予定だけを見る（別の予定・絶対・時刻のある予定では出さない）', () => {
  const allDay = EV('d', 1, '2026-12-20', 'Europe/Paris', { allDay: true });
  const timed = EV('t', 1, '2026-12-20T10:00');
  const { s, ids } = build({ events: [allDay, timed], reminders: [relInput(1, 't', 60), relInput(1, 'd', 60), { ...absInput(1, '2026-12-19T08:00', 'UTC'), target: { type: 'event', eventId: 'd' } }] });
  const rows = s.reminders.map((r) => S.buildReminderRow(s, r, NOW));
  const byId = (id) => rows.find((r) => r.reminder.id === id);
  const MARK = 'proplus.reminders.row.allDayBase';
  const hasMark = (row) => row.parts.some((p) => p.key === MARK);
  // 時刻のある予定の相対：同じ状態に終日の予定があっても、印は出ない
  assert.deepEqual([byId(ids[0]).allDayBase, hasMark(byId(ids[0]))], [false, false]);
  // 終日の予定の相対：出る
  assert.deepEqual([byId(ids[1]).allDayBase, hasMark(byId(ids[1]))], [true, true]);
  // 終日の予定を対象にした絶対の時刻：基準は日時の指定なので、印は出ない
  assert.deepEqual([byId(ids[2]).allDayBase, hasMark(byId(ids[2]))], [false, false]);
  // 対象の予定が消えた相対：別の終日の予定があっても印は出ない
  const gone = { ...s, events: [allDay] };
  const goneRow = S.buildReminderRow(gone, s.reminders[0], NOW);
  assert.deepEqual([goneRow.status, goneRow.allDayBase, hasMark(goneRow)], ['targetGone', false, false]);
  // 終日の相対でも、対象の予定が削除済みなら印は出ない（生きている予定だけを見る）
  const deleted = { ...s, events: [{ ...allDay, deletedAt: T0 }, timed] };
  assert.equal(S.buildReminderRow(deleted, s.reminders[1], NOW).allDayBase, false);
});

test('終日の予定の前（相対）の案内：編集は「なぜ保存できないか・直し方（日時を指定へ）」の文、追加は短い理由、該当しなければ出さない', () => {
  assert.equal(S.allDayRelativeMessageKey({ allDayRelative: false, mode: 'edit' }), null);
  assert.equal(S.allDayRelativeMessageKey({ allDayRelative: false, mode: 'create' }), null);
  assert.equal(S.allDayRelativeMessageKey({ allDayRelative: true, mode: 'edit' }), 'proplus.reminders.edit.allDayExisting');
  assert.equal(S.allDayRelativeMessageKey({ allDayRelative: true, mode: 'create' }), 'proplus.reminders.error.allDayRelative');
  // 既にある終日の相対のリマインダーは、題名だけ直しても保存できない（安全な側）→ 編集の画面はその案内の文を引く
  const allDay = EV('d', 1, '2026-12-20', 'Europe/Paris', { allDay: true });
  const { s, ids } = build({ events: [allDay], reminders: [relInput(1, 'd', 60)] });
  const original = S.draftFromReminder(s.reminders[0], s, DEFAULTS);
  const retitled = S.applyReminderDraftPatch(original, { title: '題名だけ直した' }, true);
  const check = S.checkReminderDraft(retitled, { state: s, tripId: 1 });
  assert.deepEqual([check.canSave, check.allDayRelative], [false, true]);
  assert.equal(S.allDayRelativeMessageKey({ allDayRelative: check.allDayRelative, mode: 'edit' }), 'proplus.reminders.edit.allDayExisting');
  // 直し方どおり「日時を指定」へ変えると、保存できる
  const abs = S.applyReminderDraftPatch(retitled, { trigger: 'absolute', date: '2026-12-19', time: '08:00', tz: 'UTC' }, true);
  assert.equal(S.checkReminderDraft(abs, { state: s, tripId: 1 }).canSave, true);
  assert.equal(ids.length, 1);
  // 文は 13 言語にあり、「日時を指定」の語（trigger.absolute）を含む
  const textOf = (v) => (typeof v === 'string' ? v : v.other);
  for (const lang of APP_LANGUAGES) {
    const dict = DICTIONARIES[lang];
    assert.ok(textOf(dict['proplus.reminders.edit.allDayExisting']).includes(textOf(dict['proplus.reminders.trigger.absolute'])), `${lang}: 直し方の語`);
  }
  const screen = fs.readFileSync('src/app/proplus/reminders-edit.tsx', 'utf8');
  assert.match(screen, /allDayRelativeMessageKey\(\{ allDayRelative: check\.allDayRelative, mode \}\)/);
});

test('量の上限の文「{days}日（{max}分）以内」：画面でも、保存の失敗（核の issue は max だけ）でも {days} が入る（生の {days} を出さない）', () => {
  const days = S.offsetUnitMax('day');
  assert.equal(days, 7);
  const ev = EV('e', 1, '2026-12-20T10:00');
  const { s } = build({ events: [ev] });
  const draft = { ...S.newReminderDraft({ state: s, tripId: 1, defaults: DEFAULTS }), title: 'x', trigger: 'relative', targetType: 'event', targetId: 'e', amountText: '8', unit: 'day' };
  const r = O.buildSaveReminderOp({ reminderId: null, tripId: 1, draft })(s, ctxOf(clock()));
  assert.equal(r.ok, false);
  assert.equal(r.errors[0], `量は0以上の整数で、7日（${LIM.reminderOffsetMaxMinutes}分）以内にしてください`);
  assert.equal(/\{days\}|\{max\}/.test(r.errors[0]), false);
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    const msg = O.reminderIssueMessage({ code: 'reminder.offsetInvalid', params: { max: LIM.reminderOffsetMaxMinutes } }, t);
    assert.equal(/\{days\}|\{max\}/.test(msg), false, `${lang}: ${msg}`);
    assert.ok(msg.includes('7') && msg.includes(String(LIM.reminderOffsetMaxMinutes)), `${lang}: 7日と分の両方`);
  }
});

test('完了のボタン：13 言語で、一覧が返す「完了の前」と「完了の後」のボタンの文が同じ文字にならない（押す前と後で見た目が変わる）', () => {
  const textOf = (v) => (typeof v === 'string' ? v : v.other);
  assert.equal(APP_LANGUAGES.length, 13);
  // 一覧の作り方（本物）が、完了の前後で返すキーを引く
  const { s, ids, c } = build({ events: [EV('e1', 1, '2026-12-20T10:00')], reminders: [relInput(1, 'e1', 30, { title: 'A' }), relInput(1, 'e1', 60, { title: 'B' })] });
  const done = Reminders.setReminderDone(s, ids[0], true, c).state;
  const dv = S.buildRemindersView({ state: done, tripId: 1, actions: FULL_ACTIONS, now: NOW });
  const label = Object.fromEntries(dv.items.map((i) => [i.row.reminder.title, i.done.label]));
  assert.notEqual(label.A, label.B, '完了の前後で別のキーを返す');
  for (const lang of APP_LANGUAGES) {
    const before = textOf(DICTIONARIES[lang][label.B]);
    const after = textOf(DICTIONARIES[lang][label.A]);
    assert.ok(before.trim() !== '' && after.trim() !== '', lang);
    assert.notEqual(before.trim().toLowerCase(), after.trim().toLowerCase(), `${lang}: 完了の前後で同じ文字`);
  }
});
