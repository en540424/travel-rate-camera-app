/**
 * 単位3：予定の編集の画面（`event-edit.tsx`）を、メモ・リマインダー・添付と同じ「操作の流れ」の型へ移した（`events-screen-core.ts`・`events-ops-core.ts`・`edit-screen-common-core.ts`）。
 * 確かめること（期待の表・昔の式はこのテストの中に独立に書く。実装の表を import して比べない）：
 *  - 消えた id は `notFound`（空の追加フォームにしない）・他の旅行の予定は、その旅行のまま開いて案内を出す・権利3段・保存の結果が分からない間
 *  - 保存した行が、昔の画面の式（`buildInput`・`apply` へ渡していた式）と同じ（同じ状態・同じ時計で全部の欄を比べる）
 *  - 権利が足りない時は書き込みが1回も無い・二重の押下は1回だけ保存・前面でない間は戻らない・戻り先
 *  - 予定を消すと、付いた添付の行は論理削除・ファイルは保存の後で消える（個数・容量に数えない）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, deepFreeze, Limits, seeded } from './proplus-v2-fixtures.mjs';

const S = await import('./events-screen-core.ts');
const O = await import('./events-ops-core.ts');
const Common = await import('./edit-screen-common-core.ts');
const E = await import('./proplus-engine-core.ts');
const T = await import('./trip-events-core.ts');
const F = await import('./screen-flow-core.ts');
const C = await import('./proplus-storage-core.ts');
const A = await import('./proplus-attachments-core.ts');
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

/** 旅行1の予定 ev1（生きている）・旅行7の予定 ev7（生きている）・消した予定 dead */
function withEvents() {
  const { s } = seeded();
  const ev = (id, tripId, deletedAt) => ({ ...s.events[0], id, tripId, deletedAt, title: `T-${id}` });
  return { ...s, events: [s.events[0], ev('ev7', 7, null), ev('dead', 1, '2026-11-02T00:00:00.000Z')] };
}

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

test('編集の状態：権利4 × 読み込み6 × 削除の途中 × 保存の結果 × 予定の id（なし・生きている・他の旅行・消えた・存在しない）× 旅行 × 削除中 の全組が、独立に書いた表と同じ', () => {
  const s = withEvents();
  const owner = { ev1: 1, ev7: 7 };
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true])
    for (const eventId of [null, 'ev1', 'ev7', 'dead', 'gone']) for (const tripId of [null, 1]) for (const deleting of [false, true]) {
      n++;
      const got = S.resolveEventEdit({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, eventId, events: s.events, deleting });
      const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${eventId}/${tripId}/${deleting}`;
      let want;
      const canWrite = access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty');
      if (access === 'hidden') want = { kind: 'hidden' };
      else if (loadStatus.status === 'loading') want = { kind: 'loading' };
      else if (loadStatus.status === 'blocked') want = { kind: 'blocked', reason: loadStatus.reason };
      else if (deleteIncomplete) want = { kind: 'blocked', reason: 'read_error' };
      else if (access === 'upsell') want = { kind: 'upsell' };
      else if (eventId === null) {
        if (!canWrite) want = { kind: 'denied' };
        else if (saveUnknown) want = { kind: 'writeBlocked', notice: 'saveUnknown' };
        else if (tripId === null) want = { kind: 'noTrip' };
        else want = { kind: 'form', mode: 'create', tripId, editable: true, notice: null };
      } else if (owner[eventId] !== undefined || (eventId === 'dead' && deleting)) {
        want = { kind: 'form', mode: 'edit', tripId: eventId === 'ev7' ? 7 : 1, editable: canWrite && !saveUnknown, notice: canWrite && saveUnknown ? 'saveUnknown' : null };
      } else want = { kind: 'notFound' };
      assert.deepEqual(got, want, label);
    }
  assert.equal(n, 4 * 6 * 2 * 2 * 5 * 2 * 2);
});

test('消えた id は notFound（空の追加フォームにならない）。どの権利・読み込みの組でも、id を渡した画面が create の form になることは無い', () => {
  const s = withEvents();
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const eventId of ['gone', 'dead', '']) {
    const r = S.resolveEventEdit({ access, loadStatus, deleteIncomplete: false, saveUnknown: false, tripId: 1, eventId, events: s.events, deleting: false });
    assert.notEqual(r.kind === 'form' ? r.mode : null, 'create', `${access}/${loadStatus.status}/${eventId}`);
    if (access !== 'hidden' && access !== 'upsell' && loadStatus.status !== 'loading' && loadStatus.status !== 'blocked') assert.equal(r.kind, 'notFound', `${access}/${loadStatus.status}/${eventId}`);
  }
});

test('他の旅行の予定は、その予定自身の旅行で開く（使用中の旅行が無くても開ける）。案内は使用中の旅行と違う時だけ・旅行を持たない時は出さない', () => {
  const s = withEvents();
  const open = (tripId) => S.resolveEventEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId, eventId: 'ev7', events: s.events, deleting: false });
  assert.equal(open(1).tripId, 7);
  assert.equal(open(null).tripId, 7);
  const trips = [{ id: 7, name: 'Rome' }, { id: 1, name: 'Paris' }];
  assert.deepEqual(Common.editOtherTripNotice({ formTripId: 7, activeTripId: 1, trips }), { name: 'Rome' });
  assert.deepEqual(Common.editOtherTripNotice({ formTripId: 7, activeTripId: null, trips }), { name: 'Rome' }, '使用中の旅行が無くても案内');
  assert.equal(Common.editOtherTripNotice({ formTripId: 1, activeTripId: 1, trips }), null);
  assert.deepEqual(Common.editOtherTripNotice({ formTripId: 9, activeTripId: 1, trips }), { name: null }, '旅行が消えていれば名前なしの案内');
  assert.deepEqual(Common.editOtherTripNotice({ formTripId: 7, activeTripId: 1, trips: [{ id: 7, name: '  ' }] }), { name: null }, '名前が空白だけなら名前なし');
  assert.equal(Common.editOtherTripNotice({ formTripId: null, activeTripId: 1, trips }), null, '旅行を持たない項目は案内しない');
});

test('追加の旅行は開いた時の旅行に固定する（最初に決まった旅行。後から使用中の旅行が変わっても動かない）', () => {
  assert.equal(Common.pinOpenedTripId(null, 3), 3);
  assert.equal(Common.pinOpenedTripId(3, 5), 3);
  assert.equal(Common.pinOpenedTripId(3, null), 3);
  assert.equal(Common.pinOpenedTripId(null, null), null);
});

// ─── 昔の画面の式との同値 ────────────────────────────────────────────────────────────

/** 昔の `event-edit.tsx` の `buildInput`（そのまま写した式） */
function oldBuildInput(d, tripId) {
  const startsLocal = d.allDay ? d.date.trim() : `${d.date.trim()}T${d.time.trim()}`;
  const endsLocal = d.allDay || !d.endTime.trim() ? null : `${d.date.trim()}T${d.endTime.trim()}`;
  return { tripId: tripId ?? -1, kind: d.kind, title: d.title, startsLocal, endsLocal, tz: d.tz.trim(), endsTz: null, allDay: d.allDay, placeId: d.placeId, memo: d.memo };
}
/** 昔の画面の `persist` が `apply` へ渡していた式 */
function oldOp(current, input, tripRange) {
  return (st, c) => (current ? E.proPlusOps.updateEvent(st, current.id, input, c, tripRange) : E.proPlusOps.addEvent(st, input, c, tripRange));
}
const baseDraft = { title: 'Lunch', kind: 'meal', allDay: false, date: '2026-12-21', time: '12:00', endTime: '', tz: 'Asia/Tokyo', placeId: null, memo: '', endDate: '', endsTz: '' };
const DRAFTS = {
  '時刻あり・終了なし': baseDraft,
  '前後の空白（日付・時刻・tz）': { ...baseDraft, date: ' 2026-12-21 ', time: ' 09:30 ', tz: ' Asia/Tokyo ' },
  '終了あり': { ...baseDraft, endTime: ' 13:15 ' },
  '終了が空白だけ': { ...baseDraft, endTime: '   ' },
  '終日（終了の欄に値があっても無視）': { ...baseDraft, allDay: true, endTime: '13:00', time: 'xx' },
  '場所つき': { ...baseDraft, placeId: 'pl1' },
  '存在しない場所': { ...baseDraft, placeId: 'nope' },
  'メモつき・種類': { ...baseDraft, kind: 'transport', memo: '  改札で待つ  ' },
  '題名が空': { ...baseDraft, title: '   ' },
  'タイムゾーンが不正': { ...baseDraft, tz: 'Mars/Base' },
  '終了が開始より前': { ...baseDraft, endTime: '11:00' },
  '日付の形が不正': { ...baseDraft, date: '2026/12/21' },
  '題名が長すぎる': { ...baseDraft, title: 'x'.repeat(T.EVENT_TITLE_MAX + 1) },
};
const RANGES = {
  '期間なし': undefined,
  '期間内': { startDate: '2026-12-01', endDate: '2026-12-31' },
  '開始前': { startDate: '2026-12-22', endDate: null },
  '終了後': { startDate: null, endDate: '2026-12-20' },
};

test('保存の入力：昔の画面の式（buildInput と apply へ渡した式）と、追加・更新の全組で同じ結果（状態・値・警告・失敗の文）', () => {
  const { s } = seeded();
  const frozen = deepFreeze(structuredClone(s));
  const ev1 = s.events[0];
  let n = 0;
  for (const [dn, draft] of Object.entries(DRAFTS)) for (const [rn, range] of Object.entries(RANGES)) for (const current of [null, ev1]) {
    n++;
    const tripId = 1;
    const want = oldOp(current, oldBuildInput(draft, tripId), range)(frozen, ctx());
    const got = O.buildSaveEventOp({ eventId: current ? current.id : null, tripId, draft, tripRange: range })(frozen, ctx());
    assert.deepEqual(got, want, `${dn} / ${rn} / ${current ? 'update' : 'add'}`);
    assert.deepEqual(S.eventFormInput(draft, tripId), oldBuildInput(draft, tripId), `${dn}: 入力の組み立て`);
  }
  assert.equal(n, Object.keys(DRAFTS).length * 4 * 2);
  // 存在しない id の更新は、昔と同じ失敗（予定が見つからない）
  const gone = O.buildSaveEventOp({ eventId: 'gone', tripId: 1, draft: baseDraft, tripRange: undefined })(frozen, ctx());
  assert.deepEqual(gone, oldOp({ id: 'gone' }, oldBuildInput(baseDraft, 1), undefined)(frozen, ctx()));
  assert.equal(gone.ok, false);
});

test('保存した行：追加は開いた旅行へ・更新は予定自身の旅行を保つ（入力の旅行が違っても動かさない）', () => {
  const s = withEvents();
  const added = O.buildSaveEventOp({ eventId: null, tripId: 1, draft: baseDraft, tripRange: undefined })(s, ctx());
  assert.equal(added.ok, true);
  assert.equal(added.value.tripId, 1);
  assert.equal(added.state.events.length, s.events.length + 1);
  // 他の旅行の予定（旅行7）を、旅行1のフォームの値で更新しても、旅行は7のまま
  const upd = O.buildSaveEventOp({ eventId: 'ev7', tripId: 1, draft: baseDraft, tripRange: undefined })(s, ctx());
  assert.equal(upd.ok, true);
  assert.equal(upd.value.tripId, 7);
  assert.equal(upd.state.events.length, s.events.length);
});

test('保存の前に求める警告は、保存の core が返す warnings と同じ。入力に誤りがあれば空（保存も失敗する）', () => {
  const { s } = seeded();
  for (const [dn, draft] of Object.entries(DRAFTS)) for (const [rn, range] of Object.entries(RANGES)) for (const eventId of [null, 'ev1']) {
    const r = O.buildSaveEventOp({ eventId, tripId: 1, draft, tripRange: range })(s, ctx());
    const warnings = S.eventSaveWarnings({ draft, tripId: 1, tripRange: range, t: tJa });
    if (r.ok) assert.deepEqual(warnings, r.warnings ?? [], `${dn}/${rn}/${eventId}`);
    else if (draft.placeId !== 'nope') assert.deepEqual(warnings, [], `${dn}/${rn}/${eventId}: 誤りがあれば警告は無い`);
  }
  assert.deepEqual(S.eventSaveWarnings({ draft: baseDraft, tripId: 1, tripRange: RANGES['開始前'], t: tJa }), [tJa('proplus.event.warning.beforeTrip')]);
  assert.deepEqual(S.eventSaveWarnings({ draft: baseDraft, tripId: 1, tripRange: RANGES['終了後'], t: tJa }), [tJa('proplus.event.warning.afterTrip')]);
  assert.deepEqual(S.eventSaveWarnings({ draft: baseDraft, tripId: 1, tripRange: RANGES['期間内'], t: tJa }), []);
});

test('旅行の期間は、予定の旅行が使用中の旅行と同じ時だけ（昔の式）。日付は先頭10文字・欠けていれば null', () => {
  const trip = { id: 1, started_at: '2026-12-01T09:00:00', ended_at: '2026-12-31' };
  const old = (activeTrip, tripId) => (activeTrip && activeTrip.id === tripId ? { startDate: activeTrip.started_at?.slice(0, 10) ?? null, endDate: activeTrip.ended_at?.slice(0, 10) ?? null } : undefined);
  for (const activeTrip of [null, trip, { id: 2, started_at: null, ended_at: null }, { id: 1, started_at: null, ended_at: undefined }, { id: 1 }]) for (const tripId of [1, 2, 3]) {
    assert.deepEqual(S.eventTripRange({ formTripId: tripId, activeTrip }), old(activeTrip, tripId), `${JSON.stringify(activeTrip)}/${tripId}`);
  }
  assert.deepEqual(S.eventTripRange({ formTripId: 1, activeTrip: trip }), { startDate: '2026-12-01', endDate: '2026-12-31' });
});

test('重複の確認：昔の式（findDuplicate(data.events, input, current?.id)）と同じ。編集中の予定自身は除く・削除済みは数えない', () => {
  const s = withEvents();
  const dupDraft = { ...baseDraft, title: ' dinner ', date: '2026-12-20', time: '19:00', tz: 'Europe/Paris' };
  for (const eventId of [null, 'ev1']) for (const draft of [dupDraft, baseDraft, { ...dupDraft, time: '19:01' }, { ...dupDraft, title: 'DINNER' }]) {
    const old = T.findDuplicate(s.events, oldBuildInput(draft, 1), eventId ?? undefined);
    assert.equal(S.eventDuplicate({ draft, tripId: 1, events: s.events, eventId })?.id ?? null, old?.id ?? null, `${eventId}/${draft.title}/${draft.time}`);
  }
  assert.equal(S.eventDuplicate({ draft: dupDraft, tripId: 1, events: s.events, eventId: null })?.id, 'ev1');
  assert.equal(S.eventDuplicate({ draft: dupDraft, tripId: 1, events: s.events, eventId: 'ev1' }), null, '自分自身は重複にしない');
  assert.equal(S.eventDuplicate({ draft: dupDraft, tripId: 2, events: s.events, eventId: null }), null, '別の旅行は重複にしない');
  assert.deepEqual(S.duplicateParams({ title: 'Dinner', startsLocal: '2026-12-20T19:00' }), { title: 'Dinner', start: '2026-12-20 19:00' });
});

// ─── 下書き ───────────────────────────────────────────────────────────────────────

/** 昔の画面の、フォームの初期値の式（そのまま写した式） */
function oldInitial({ id, dateParam, current, activeTrip, lastTz, deviceTz, today }) {
  const initialDate = !id && dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null;
  return {
    title: current?.title ?? '',
    kind: current?.kind ?? 'sightseeing',
    allDay: current?.allDay ?? false,
    date: current?.startsLocal.slice(0, 10) ?? initialDate ?? activeTrip?.started_at?.slice(0, 10) ?? today,
    time: current && !current.allDay ? current.startsLocal.slice(11, 16) : '10:00',
    endTime: current?.endsLocal && !current.allDay ? current.endsLocal.slice(11, 16) : '',
    tz: current?.tz ?? lastTz ?? deviceTz,
    placeId: current?.placeId ?? null,
    memo: current?.memo ?? '',
    // H-X56：昔の式に無い欄。終了日は始まりの日と違う時だけ（下の終日の見本は 2 日間）
    endDate: current?.id === 'ad' ? '2026-12-23' : '',
    endsTz: '',
  };
}

test('フォームの初期値：昔の式と、追加・編集（時刻あり・終日・終了あり）・日付の引数・使用中の旅行・タイムゾーンの全組で同じ', () => {
  const { s } = seeded();
  const timed = { ...s.events[0], endsLocal: '2026-12-20T21:00', placeId: 'pl1', memo: 'm', kind: 'transport' };
  const allDay = { ...s.events[0], id: 'ad', allDay: true, startsLocal: '2026-12-22', endsLocal: '2026-12-23', tz: 'Asia/Tokyo' };
  let n = 0;
  for (const current of [null, s.events[0], timed, allDay]) for (const dateParam of [undefined, '2026-12-05', '2026/12/05', '']) for (const activeTrip of [null, { started_at: '2026-12-01T00:00' }, { started_at: null }, { started_at: '' }])
    for (const lastTz of [undefined, 'America/New_York']) {
      n++;
      const args = { id: current ? current.id : null, dateParam, current, activeTrip, lastTz, deviceTz: 'UTC', today: '2026-12-04' };
      // H-X25 5-B（B2b）：入力の名前を activeTrip → formTrip（フォームの旅行の行）に直した。経路が無い利用では formTrip は使用中の旅行の行と同じ値なので、昔の式と同じ結果
      const got = S.openEventDraft({ event: current, dateParam, formTrip: activeTrip, lastTz, deviceTz: 'UTC', today: '2026-12-04' });
      assert.deepEqual(got, oldInitial(args), JSON.stringify({ current: current?.id, dateParam, activeTrip, lastTz }));
    }
  assert.equal(n, 4 * 4 * 4 * 2);
  // 日付の引数は、新しい予定で YYYY-MM-DD の形の時だけ使う
  assert.equal(S.parseEventDateParam('2026-12-05', null), '2026-12-05');
  assert.equal(S.parseEventDateParam('2026-12-05', 'ev1'), null);
  assert.equal(S.parseEventDateParam('2026-12-5', null), null);
  assert.equal(S.parseEventDateParam(undefined, null), null);
  assert.equal(S.todayLocalDate(new Date(2026, 0, 5, 3, 4)), '2026-01-05');
  assert.equal(S.todayLocalDate(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
});

test('この旅行の最後の予定のタイムゾーン・場所のチップ・場所の名前・生きている予定の引き当て', () => {
  const s = withEvents();
  const places = [
    { id: 'p1', name: 'A', tripId: 1, deletedAt: null }, { id: 'p2', name: 'B', tripId: 2, deletedAt: null },
    { id: 'p3', name: 'C', tripId: 1, deletedAt: '2026-11-01T00:00:00.000Z' }, { id: 'p4', name: 'D', tripId: null, deletedAt: null },
  ];
  assert.equal(S.eventLastTz(s.events, 1), 'Europe/Paris');
  assert.equal(S.eventLastTz(s.events, 9), undefined);
  assert.equal(S.eventLastTz([...s.events, { ...s.events[0], id: 'x', tz: 'Asia/Tokyo' }], 1), 'Asia/Tokyo', '最後に登録した予定');
  assert.equal(S.eventLastTz([...s.events, { ...s.events[0], id: 'x', tz: 'Asia/Tokyo', deletedAt: 'z' }], 1), 'Europe/Paris', '消した予定は見ない');
  assert.deepEqual(S.eventPlaceChoices(places, 1, null).map((p) => p.id), ['p1']);
  assert.deepEqual(S.eventPlaceChoices(places, 1, 'p2').map((p) => p.id), ['p1', 'p2'], '選んでいる別の旅行の場所は見せる');
  assert.deepEqual(S.eventPlaceChoices(places, 1, 'p3').map((p) => p.id), ['p1'], '消した場所は選んでいても出さない');
  assert.equal(S.eventPlaceName(places, 'p2'), 'B');
  assert.equal(S.eventPlaceName(places, 'zz'), null);
  assert.equal(S.eventPlaceName(places, null), null);
  assert.equal(S.liveEventById(s.events, 'ev1')?.id, 'ev1');
  assert.equal(S.liveEventById(s.events, 'dead'), null);
  assert.equal(S.liveEventById(s.events, null), null);
});

test('下書きの変更：触れない（見るだけ・保存の結果が分からない間）時は変えない。触れる時は指定の欄だけ', () => {
  const d = { ...baseDraft };
  assert.equal(S.applyEventDraftPatch(d, { title: 'X' }, false), d);
  assert.deepEqual(S.applyEventDraftPatch(d, { title: 'X' }, true), { ...d, title: 'X' });
  assert.notEqual(S.applyEventDraftPatch(d, { title: 'X' }, true), d, '新しい値を返す（元を書き換えない）');
  assert.equal(d.title, 'Lunch');
});

test('部品の出し分け：保存は書ける時だけ・保存中は押せない・削除は編集で書ける時だけ・カレンダーは編集なら誰にでも・時刻は終日でない時', () => {
  for (const mode of ['create', 'edit']) for (const editable of [false, true]) for (const busy of [false, true]) for (const allDay of [false, true]) {
    const c = S.eventFormControls({ mode, editable, busy, draft: { allDay } });
    assert.deepEqual(c, {
      fieldsEditable: editable, showTimes: !allDay, showSave: editable, saveEnabled: editable && !busy, saveLabel: mode === 'edit' ? 'common.save' : 'proplus.ui.add',
      showDelete: mode === 'edit' && editable, deleteEnabled: !busy, showCalendar: mode === 'edit',
    }, `${mode}/${editable}/${busy}/${allDay}`);
  }
});

// ─── 端末カレンダー・Google ────────────────────────────────────────────────────────────

test('カレンダーへ追加する内容：昔の式（toCalendarPayload・googleCalendarUrl に場所の名前を渡す）と同じ。予定が無い・消えた時は何も追加しない', () => {
  const s = withEvents();
  const places = [{ id: 'pl1', name: 'Bakery', deletedAt: null }];
  const ev = { ...s.events[0], placeId: 'pl1', memo: 'memo' };
  const events = [ev, ...s.events.slice(1)];
  const req = S.eventCalendarRequest({ eventId: 'ev1', events, places, t: tJa });
  assert.deepEqual(req.payload, T.toCalendarPayload(ev, 'Bakery', tJa));
  assert.equal(req.googleUrl, T.googleCalendarUrl(ev, 'Bakery'));
  assert.ok(req.googleUrl.includes('location=Bakery'));
  assert.deepEqual(S.eventCalendarRequest({ eventId: 'dead', events, places, t: tJa }), { payload: null, googleUrl: null });
  assert.deepEqual(S.eventCalendarRequest({ eventId: null, events, places, t: tJa }), { payload: null, googleUrl: null });
  // 場所が消えて名前が引けなければ、場所なし
  assert.deepEqual(S.eventCalendarRequest({ eventId: 'ev1', events, places: [], t: tJa }).payload, T.toCalendarPayload(ev, null, tJa));
});

test('カレンダーへ追加した結果の案内：許可されなかった時と、使えない・失敗の時だけ。追加できた・取りやめた時は何も出さない（昔と同じ）', () => {
  assert.deepEqual(S.calendarAlertFor('denied'), { title: 'proplus.event.calendar.denied.title', body: 'proplus.event.calendar.denied.body' });
  for (const st of ['unavailable', 'error']) assert.deepEqual(S.calendarAlertFor(st), { title: 'proplus.event.calendar.failed.title', body: 'proplus.event.calendar.failed.body' }, st);
  for (const st of ['saved', 'canceled', 'done']) assert.equal(S.calendarAlertFor(st), null, st);
  assert.equal(S.GOOGLE_CALENDAR_FAILED_KEY, 'proplus.event.google.failed');
});

// ─── 本物の engine の上で（書き込み・二重の押下・戻り先・添付） ───────────────────────────────────────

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

async function ready(access = 'full', preload = withEvents()) {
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
const savedEvents = (env) => JSON.parse(env.files.get(MAIN).text).events;

function flowHarness(engine, over = {}) {
  const log = [];
  const tools = {
    gate: F.createBusyGate(), deferral: F.createLeaveDeferral(), readTrips: async () => [{ id: 1 }, { id: 7 }], isFocused: () => true, getStackIndex: () => 1,
    getFallback: () => '/proplus/schedule', back: () => log.push('back'), replace: (h) => log.push(`replace:${h}`), fallbackError: 'FB', unavailableError: 'GONE',
    setBusy: (b) => log.push(`busy:${b}`), setErrors: (e) => log.push(`errors:${JSON.stringify(e)}`), setDeleting: (d) => log.push(`deleting:${d}`), ...over,
  };
  const run = (op, opts = {}) => F.runApplyFlow(F.buildApplyFlowDeps(tools, () => engine.apply(op), opts));
  return { tools, log, run };
}
const saveOp = (draft = baseDraft, eventId = null, tripId = 1) => O.buildSaveEventOp({ eventId, tripId, draft, tripRange: undefined });

test('engine：権利が full でない（hidden・upsell・read_only）か読み込めない時は、保存・削除の操作を呼ばず、書き込みが1回も無い', async () => {
  for (const access of ['hidden', 'upsell', 'read_only']) {
    const { env, engine } = await ready('full');
    engine.setAccess(access);
    const before = env.snapshot();
    env.resetCount();
    let called = 0;
    const wrap = (op) => (st, c) => { called++; return op(st, c); };
    const h = flowHarness(engine);
    assert.equal(await h.run(wrap(saveOp()), { leaveOnSuccess: true, requireTripId: 1 }), 'failed', access);
    assert.equal(await h.run(wrap(saveOp(baseDraft, 'ev1')), { leaveOnSuccess: true }), 'failed', access);
    assert.equal(await h.run(wrap(O.buildRemoveEventOp('ev1')), { leaveOnSuccess: true, intent: 'delete' }), 'failed', access);
    assert.equal(called, 0, `${access}: 操作そのものを呼ばない`);
    assert.equal(env.ctl.mut, 0, `${access}: 書き込み・削除が1回も無い`);
    assert.deepEqual(env.snapshot(), before, `${access}: ファイルも変わらない`);
    assert.ok(h.log.includes('errors:["' + tJa('proplus.error.readOnly') + '"]'), `${access}: 理由を出す`);
    assert.ok(!h.log.includes('back'), `${access}: 戻らない`);
  }
  // 保存の結果が分からない間・読み込めない間も書かない
  const bad = createFakeEnv();
  bad.put(MAIN, '{broken');
  const e1 = mkEngine(bad);
  await e1.load();
  e1.setAccess('full');
  bad.resetCount();
  const hb = flowHarness(e1);
  assert.equal(await hb.run(saveOp(), { leaveOnSuccess: true }), 'failed');
  assert.equal(bad.ctl.mut, 0);
});

test('engine：保存→行が1つ増える。同じ操作を続けて2回押しても1回だけ保存される（二重の押下）。成功したら戻る', async () => {
  const { env, engine } = await ready('full');
  const before = savedEvents(env).length;
  const h = flowHarness(engine);
  const results = await Promise.all([h.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 }), h.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 }), h.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 })]);
  assert.deepEqual(results.slice().sort(), ['busy', 'busy', 'leave']);
  assert.equal(savedEvents(env).length, before + 1, '1回だけ保存');
  assert.equal(h.log.filter((x) => x === 'back').length, 1);
  assert.ok(savedEvents(env).some((e) => e.title === 'Lunch' && e.tripId === 1 && e.tz === 'Asia/Tokyo'));
});

test('engine：戻り先は位置で選ぶ。Stack の最初の画面（カレンダーから直接）は予定の一覧へ置き換え・一覧から開いた時は戻る・前面でない間の成功は戻らず、前面に来た時に戻る', async () => {
  for (const [index, want] of [[0, 'replace:/proplus/schedule'], [1, 'back'], [undefined, 'back']]) {
    const { engine } = await ready('full');
    const h = flowHarness(engine, { getStackIndex: () => index });
    assert.equal(await h.run(saveOp(), { leaveOnSuccess: true }), 'leave');
    assert.ok(h.log.includes(want), `index ${index}: ${h.log.join(',')}`);
  }
  const { engine } = await ready('full');
  let focused = false;
  const h = flowHarness(engine, { isFocused: () => focused });
  assert.equal(await h.run(saveOp(), { leaveOnSuccess: true }), 'none');
  assert.ok(!h.log.includes('back'), '前面でない間は戻らない');
  focused = true;
  F.resumeDeferredLeave(h.tools);
  assert.ok(h.log.includes('back'), '前面に来たら戻る');
});

test('engine：追加の旅行がもう無ければ保存せず理由を出して残る（requireTripId）。アーカイブ済みの旅行は「ある」', async () => {
  const { env, engine } = await ready('full');
  const before = savedEvents(env).length;
  const gone = flowHarness(engine, { readTrips: async () => [{ id: 2 }] });
  assert.equal(await gone.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 }), 'failed');
  assert.equal(savedEvents(env).length, before);
  assert.ok(gone.log.includes('errors:["GONE"]'));
  assert.ok(!gone.log.includes('back'));
  const archived = flowHarness(engine, { readTrips: async () => [{ id: 1 }] });
  assert.equal(await archived.run(saveOp(), { leaveOnSuccess: true, requireTripId: 1 }), 'leave');
});

test('engine：開いた後に消えた予定（別の端末・別の画面で削除）の更新・削除は失敗して理由を出す。戻らず、入力は残る', async () => {
  const { env, engine } = await ready('full');
  assert.equal((await engine.apply(O.buildRemoveEventOp('ev1'))).ok, true);
  const before = savedEvents(env);
  const h = flowHarness(engine);
  assert.equal(await h.run(saveOp(baseDraft, 'ev1'), { leaveOnSuccess: true }), 'failed');
  assert.ok(h.log.includes('errors:["' + tJa('proplus.error.eventNotFound') + '"]'));
  assert.equal(await h.run(O.buildRemoveEventOp('ev1'), { leaveOnSuccess: true, intent: 'delete' }), 'failed');
  assert.ok(!h.log.includes('back'));
  assert.deepEqual(savedEvents(env), before, '何も書き換わらない');
  // 画面の側は notFound
  assert.equal(S.resolveEventEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, eventId: 'ev1', events: engine.getState().data.events, deleting: false }).kind, 'notFound');
});

test('engine：削除の保存の間は予定が「無い」状態になっても、deleting の間はフォームを保つ（失敗した時の理由が消えない）。失敗したら deleting が戻る', async () => {
  const { env, engine } = await ready('full');
  const h = flowHarness(engine);
  env.ctl.crashAt = { n: env.ctl.mut + 1, mode: 'throw' };
  assert.equal(await h.run(O.buildRemoveEventOp('ev1'), { leaveOnSuccess: true, intent: 'delete' }), 'failed');
  assert.deepEqual(h.log.filter((x) => x.startsWith('deleting:')), ['deleting:true', 'deleting:false']);
  assert.ok(engine.getState().data.events.some((e) => e.id === 'ev1' && e.deletedAt === null), '保存に失敗したら予定は戻る');
});

test('予定を消す：付いた添付（URL・画像）は論理削除・画像のファイルは保存の後で消える。個数と容量の数えに入らない。メモの結びつきは外れ、他の予定・添付は残る', async () => {
  const pre = withEvents();
  pre.notes = [{ id: 'n1', tripId: 1, title: 'N', body: '', pinned: false, eventId: 'ev1', sortKey: 1, createdAt: 'a', updatedAt: 'a', deletedAt: null }];
  const { env, engine } = await ready('full', pre);
  const url = await engine.addAttachmentFile({ kind: 'url', tripId: 1, owner: { type: 'event', id: 'ev1' }, title: 'u', url: 'https://example.com/a' });
  const img = await engine.addAttachmentFile({ kind: 'image', tripId: 1, owner: { type: 'event', id: 'ev1' }, title: 'i', sourceUri: 'file:///picked/x.png', ext: 'png', mime: 'image/png' });
  const other = await engine.addAttachmentFile({ kind: 'url', tripId: 7, owner: { type: 'event', id: 'ev7' }, title: 'o', url: 'https://example.com/o' });
  assert.equal(url.ok && img.ok && other.ok, true);
  const files = () => [...env.files.keys()].filter((k) => k.startsWith(L.attachmentsDir));
  assert.equal(files().length, 1);
  const r = await engine.apply(O.buildRemoveEventOp('ev1'));
  assert.equal(r.ok, true);
  assert.equal(files().length, 0, '画像のファイルは保存の後で消える');
  const rows = engine.getState().data.attachments;
  assert.deepEqual(rows.filter((a) => a.deletedAt !== null).map((a) => a.id).sort(), [url.value.id, img.value.id].sort());
  assert.equal(rows.find((a) => a.id === other.value.id).deletedAt, null, '他の予定の添付は残る');
  const live = rows.filter((a) => a.deletedAt === null);
  assert.equal(A.tripAttachmentBytes(rows, 1), 0, '旅行の容量に数えない');
  assert.equal(live.filter((a) => a.owner.type === 'event' && a.owner.id === 'ev1').length, 0);
  assert.equal(engine.getState().data.notes[0].eventId, null, 'メモの結びつきは外れる（メモは残る）');
  // 結果の removedAttachmentPaths を、画面の削除の操作が落とさない
  const direct = O.buildRemoveEventOp('ev7')(engine.getState().data, ctx());
  assert.equal(direct.ok, true);
  assert.equal(Array.isArray(direct.removedAttachmentPaths), true);
  assert.deepEqual(direct.removedAttachmentPaths, E.proPlusOps.deleteEvent(engine.getState().data, 'ev7', ctx()).removedAttachmentPaths);
  // 消した後の1つ目の上限（5件）にも数えない：同じ予定が無いので、新しい予定で5件まで追加できる
  assert.equal(Limits.attachmentsPerOwner, 5);
});

test('入力を書き換えない（深く凍らせた状態に保存・削除の操作を掛けても投げない）', () => {
  const s = deepFreeze(structuredClone(withEvents()));
  assert.equal(saveOp()(s, ctx()).ok, true);
  assert.equal(saveOp(baseDraft, 'ev1')(s, ctx()).ok, true);
  assert.equal(O.buildRemoveEventOp('ev1')(s, ctx()).ok, true);
});

// ─── 辞書・静的 ──────────────────────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

test('辞書：予定の画面が使う新しいキー（見つかりません・他の旅行の案内2つ）が、全13言語にあり、{name} の置き換えが残る', () => {
  const keys = ['proplus.event.error.notFound', 'proplus.event.edit.otherTrip', 'proplus.event.edit.otherTripUnknown'];
  assert.equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) for (const k of keys) {
    const v = DICTIONARIES[lang][k];
    assert.equal(typeof v, 'string', `${lang} ${k}`);
    assert.notEqual(v.trim(), '', `${lang} ${k}`);
  }
  for (const lang of APP_LANGUAGES) assert.ok(DICTIONARIES[lang]['proplus.event.edit.otherTrip'].includes('{name}'), lang);
  // 画面が引くキーは全部、日本語の辞書にある
  const code = stripComments(read('../../app/proplus/event-edit.tsx'));
  for (const m of code.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) assert.ok(Object.hasOwn(DICTIONARIES.ja, m[1]), m[1]);
  for (const k of [S.GOOGLE_CALENDAR_FAILED_KEY, ...Object.values(S.calendarAlertFor('denied')), ...Object.values(S.calendarAlertFor('error')), Common.EDIT_WRITE_NOTICE_KEYS.saveUnknown]) assert.ok(Object.hasOwn(DICTIONARIES.ja, k), k);
});

test('静的：予定の画面は流れの型に乗る（useApplyFlow・戻り先は予定の一覧・追加は旅行の確かめ・削除は intent・保存の入口の確かめ・apply と router の戻る動きを書かない）', () => {
  const code = stripComments(read('../../app/proplus/event-edit.tsx'));
  // H-X25 5-B（B2b）：戻り先も経路の旅行を持つ形になった。旧い期待（`useApplyFlow({ fallback: '/proplus/schedule' })`）は、経路の旅行が無ければ params が無い（= 今まで通り '/proplus/schedule'）ので、
  // 新しい形（`{ pathname: '/proplus/schedule', params: routeTripParams(route) }`）へ直した。意味は同じ：履歴の無い入口からの保存・削除は予定の一覧へ置き換える
  assert.ok(code.includes("useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } })"));
  assert.ok(code.includes("{ leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null }"));
  assert.ok(code.includes('warnings.length > 0 && warnGate.current.tap()'), '警告の案内は1回だけ出す');
  assert.ok(code.includes("{ leaveOnSuccess: true, intent: 'delete' }"));
  assert.ok(/function commit\(\) \{\s*if \(!controls\.saveEnabled\) return;\s*flow\.run\(buildSaveEventOp/.test(code));
  assert.ok(code.includes("onPress: commit"), '重複の確認の「そのまま登録」も、保存の入口の確かめを通る関数');
  assert.equal(/\bapply\(|\.apply\b|useNavigation|router\.back|router\.replace|useTripStore\(\(s\) => s\.setActiveTrip/.test(code), false);
  // 旅行を選び直さない・通貨を変えない・DB を読まない
  assert.equal(/use-trips|setActiveTrip|useSQLiteContext|settings-store/.test(code), false);
  // 状態ごとの描き分け：消えた id は「見つかりません」の案内（追加フォームではない）・他の旅行は案内の文（名前あり・なし）・保存の結果が分からない間は理由
  assert.ok(/case 'notFound':[\s\S]*?t\('proplus\.event\.error\.notFound'\)[\s\S]*?case 'form':/.test(code));
  assert.ok(/case 'writeBlocked':[\s\S]*?t\(EDIT_WRITE_NOTICE_KEYS\[state\.notice\]\)[\s\S]*?case 'noTrip':/.test(code));
  assert.ok(/case 'upsell':\s*case 'denied':[\s\S]*?<AccessNotice access=\{access\} \/>[\s\S]*?case 'writeBlocked':/.test(code));
  assert.ok(code.includes("t('proplus.event.edit.otherTrip', { name: otherTrip.name })") && code.includes("t('proplus.event.edit.otherTripUnknown')"));
  assert.ok(code.includes("useAllTripNames(tripId !== activeTripId)"), '旅行の名前は、他の旅行の予定を開いた時だけ引く');
  // 追加は開いた時の旅行に固定する（使用中の旅行が後で変わっても動かない）
  // H-X25 5-B（B2b）：固定は経路の引数と組で持つ形（`settleOpenedPin`）になった。旧い期待（`pinnedTripId`・`setOpenedTripId`・`key={id ?? 'new'}`）は、固定し直しの形と、
  // 開いたままで経路の引数が変わった時にも作り直す鍵（`settledPin.key`）が加わったので、新しい形へ直した。意味は同じ：追加は開いた時の旅行へ保存する・別の予定へ開き直したらフォームを作り直す
  assert.ok(code.includes('const settledPin = settleOpenedPin(pin, activeTripId, route);') && code.includes('if (settledPin !== pin) setPin(settledPin);'));
  assert.ok(code.includes('const openedTripId = settledPin.tripId;') && code.includes('tripId: openedTripId, openedGate: opened.gate'));
  assert.equal(/setOpenedTripId|pinnedTripId/.test(code), false, '旧い固定の形を持たない');
  assert.ok(/key=\{`\$\{id \?\? 'new'\}:\$\{settledPin\.key\}`\}/.test(code), '別の予定へ開き直したら（経路の旅行が変わったら）、フォームを作り直す');
  assert.equal(/tripId: activeTrip/.test(code), false);
});

test('戻り先（検品 E17）：画面が useApplyFlow へ渡す fallback を読み取り、その値で流れを動かす。履歴の無い入口からの保存・削除は予定の一覧へ置き換える（Pro+ のホームではない）', async () => {
  const code = stripComments(read('../../app/proplus/event-edit.tsx'));
  // H-X25 5-B（B2b）：戻り先は `{ pathname, params: routeTripParams(route) }` の形になった。経路の旅行が無ければ params は無い（= 今まで通りの行き先）。読み取る式を新しい形へ直した
  const found = [...code.matchAll(/useApplyFlow\(\{ fallback: \{ pathname: '([^']*)', params: routeTripParams\(route\) \} \}\)/g)].map((m) => m[1]);
  assert.deepEqual(found, ['/proplus/schedule'], '画面が渡す戻り先は1つだけ・予定の一覧');
  for (const [name, op, opts] of [['保存', saveOp(), { leaveOnSuccess: true }], ['削除', O.buildRemoveEventOp('ev1'), { leaveOnSuccess: true, intent: 'delete' }]]) {
    const { engine } = await ready('full');
    // 経路の旅行が無い入口：行き先は `{ pathname, params: undefined }`。置き換えの記録は pathname を見る
    const h = flowHarness(engine, { getStackIndex: () => 0, getFallback: () => ({ pathname: found[0], params: undefined }), replace: (to) => h.log.push(`replace:${to.pathname}`) });
    assert.equal(await h.run(op, opts), 'leave', name);
    assert.deepEqual(h.log.filter((x) => x.startsWith('replace:') || x === 'back'), ['replace:/proplus/schedule'], `${name}: 先頭の画面では予定の一覧へ置き換え（戻らない）`);
  }
});

// 欄を 1 つ見落とすと、その欄だけに打った物が、契約が切れた時に黙って消える
test('下書きの比べ方：どの欄を 1 つ変えても「打った」に数える', () => {
  const blank = { title: '', kind: 'other', allDay: false, date: '2027-01-02', time: '', endTime: '', tz: 'Asia/Tokyo', placeId: null, memo: '', endDate: '', endsTz: '' };
  const changed = { title: '題', kind: 'flight', allDay: true, date: '2027-01-03', time: '10:00', endTime: '11:00', tz: 'Europe/Paris', placeId: 'p1', memo: 'メモ', endDate: '2027-01-04', endsTz: 'Asia/Seoul' };
  assert.equal(S.sameEventDraft(blank, { ...blank }), true);
  for (const [field, value] of Object.entries(changed)) assert.equal(S.sameEventDraft({ ...blank, [field]: value }, blank), false, field);
  const opened = S.openEventDraft({ event: null, dateParam: undefined, formTrip: null, lastTz: undefined, deviceTz: 'UTC', today: '2027-01-02' });
  assert.deepEqual(Object.keys(opened).sort(), Object.keys(changed).sort(), '欄が増えたら、この試験に足す');
});
