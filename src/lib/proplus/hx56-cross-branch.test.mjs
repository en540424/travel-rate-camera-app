/**
 * H-X56 の E4・E5：終わりの日と終わりの時刻帯が、旅行ハブ・検索・相談・旅程の下書きでも、予定の画面と同じ扱いになる事を固定する。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const Events = await import('./trip-events-core.ts');
const Hub = await import('./trip-hub-core.ts');
const Search = await import('./proplus-search-core.ts');
const SearchScreen = await import('./search-screen-core.ts');
const Context = await import('./assist-context-core.ts');
const Answer = await import('./assist-answer-core.ts');
const Apply = await import('./assist-apply-core.ts');
const Draft = await import('./itinerary-draft-core.ts');
const Screen = await import('./itinerary-screen-core.ts');
const EventsScreen = await import('./events-screen-core.ts');
const V2 = await import('./proplus-v2-core.ts');
const { formatEventTimeLocal } = await import('../../utils/locale-date-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const AT = '2026-11-01T00:00:00.000Z';
const ev = (id, over = {}) => ({
  id, tripId: 1, kind: 'other', title: id, startsLocal: '2026-12-29T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false,
  placeId: null, memo: '', createdAt: AT, updatedAt: AT, deletedAt: null, ...over,
});
const stateOf = (events) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, events });
/** 前の日の日付に着く便（東京 12/30 00:30 → ホノルル 12/29 12:30。7 時間） */
const HNL = ev('hnl', { kind: 'transport', startsLocal: '2026-12-30T00:30', endsLocal: '2026-12-29T12:30', endsTz: 'Pacific/Honolulu' });
/** 翌日に着く便（東京 23:55 → バンコク 12/30 05:00。7 時間 5 分） */
const BKK = ev('bkk', { kind: 'transport', startsLocal: '2026-12-29T23:55', endsLocal: '2026-12-30T05:00', endsTz: 'Asia/Bangkok' });
const STAY = ev('stay', { kind: 'reservation', startsLocal: '2026-12-29T15:00', endsLocal: '2026-12-31T11:00' });

const digest = (events, date) => {
  const r = Hub.buildDayDigest({
    access: 'full', tripId: 1, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, state: stateOf(events),
    trip: { status: 'ready', tripId: 1, row: { id: 1, name: '旅', started_at: '2026-12-28', ended_at: '2027-01-03', archived_at: null } },
    now: new Date('2026-12-28T00:00:00Z'), today: { date: '2026-12-28', tz: 'Asia/Tokyo' }, endedTrips: { status: 'ready', ids: new Set() }, date,
  });
  assert.equal(r.kind, 'ready');
  return r.digest;
};

test('ハブ：前の日の日付に着く便も、到着地の時刻帯の終わりから空きを数える（仮の長さにしない）', () => {
  const d = digest([HNL, ev('after', { startsLocal: '2026-12-30T09:30', endsLocal: '2026-12-30T10:00' })], '2026-12-30');
  assert.deepEqual(d.gaps, [{ afterId: 'hnl', beforeId: 'after', minutes: 120, endAssumed: false }]);
  assert.deepEqual(d.overlaps, []);
});

test('ハブ：重なりの日は、終わりの時刻帯の日付でも見る', () => {
  // 便は東京 12/30 22:00 発・ホノルル 12/30 12:00 着。重なる時間（東京の 12/31 2 時台）は、ホノルルの日付ではまだ 12/30
  const flight = ev('f', { kind: 'transport', startsLocal: '2026-12-30T22:00', endsLocal: '2026-12-30T12:00', endsTz: 'Pacific/Honolulu' });
  const d = digest([flight, ev('x', { startsLocal: '2026-12-31T02:00', endsLocal: '2026-12-31T03:00' })], '2026-12-30');
  assert.deepEqual(d.overlaps.map((o) => o.ids), [['f', 'x']]);
});

test('検索：逆順の行は始まりが先なら「まだ」・終わりの時刻帯のある予定の時刻の文と注記', () => {
  const reversed = ev('rev', { title: 'ホテルの予約', startsLocal: '2027-01-10T10:00', endsLocal: '2026-12-01T09:00' });
  const later = ev('later', { title: 'ホテル の 予約', startsLocal: '2027-02-01T10:00', updatedAt: '2026-12-02T00:00:00.000Z' });
  const nowMs = Date.parse('2026-12-28T00:00:00Z');
  const found = Search.searchProPlus(stateOf([later, reversed]), 'ホテル予約', { language: 'ja', nowMs });
  assert.deepEqual(found.events.items.map((x) => x.id), ['rev', 'later']);
  const timeOf = (e) => formatEventTimeLocal(e, t, '24h', 'ja');
  const fact = (e) => SearchScreen.factText({ kind: 'event_time', startsLocal: e.startsLocal, endsLocal: e.endsLocal, allDay: e.allDay, tz: e.tz, endsTz: e.endsTz },
    t, { deviceTz: 'Asia/Tokyo', timeOf });
  const text = fact(BKK);
  assert.ok(text.includes('（Bangkok）'), text);
  assert.ok(text.includes(t('proplus.event.timeZonesNote', { start: 'Asia/Tokyo', end: 'Asia/Bangkok' })), text);
  const days = fact(ev('d', { allDay: true, startsLocal: '2026-12-29', endsLocal: '2026-12-31' }));
  assert.ok(!days.includes(t('proplus.event.allDayUntil', { date: t('date.monthDayShort', { month: '12', day: '31' }) })), days);
});

test('相談へ送る終わりは、始まりの時刻帯の壁時計。使えない終わりは空', () => {
  const r = Context.buildAssistContext({
    use: 'schedule_improve', lang: 'ja', question: '', state: stateOf([BKK, HNL, ev('rev', { endsLocal: '2026-12-29T09:00' })]), tripId: 1,
    now: new Date('2026-12-28T00:00:00Z'), trip: { startDate: '2026-12-28', endDate: '2027-01-03', tz: 'Asia/Tokyo', currency: 'THB', regions: [] },
    note: null, records: [],
  });
  assert.equal(r.ok, true, r.reason);
  const ends = Object.fromEntries(r.value.body.events.map((e) => [e.title, [e.end, e.tz]]));
  assert.deepEqual(ends, { bkk: ['2026-12-30T07:00', 'Asia/Tokyo'], hnl: ['2026-12-30T07:30', 'Asia/Tokyo'], rev: ['', 'Asia/Tokyo'] });
});

const proposal = (over) => ({ kind: 'move_event', ref: 1, ref2: 0, title: '', date: '', start: '', end: '', category: '', text: '', reason: '', ...over });
const ask = (e, fields) => Answer.readAssistAnswer(
  { answer: 'ok', refs: [], proposals: [proposal(fields)], discarded: 0, quota: { text_remaining: 1 } },
  {
    use: 'schedule_improve', state: stateOf([e]), tripId: 1, editable: true, t,
    refs: { noteId: null, links: { urls: new Map(), literal: new Set() }, byNumber: new Map([[1, { kind: 'event', id: e.id, updatedAt: e.updatedAt }]]) },
  },
);
const problems = (e, after, others = []) => Answer.assistDraftProblems({
  draft: { key: 'm', selected: true, reason: '', change: { kind: 'move_event', eventId: e.id, before: { startsLocal: e.startsLocal, endsLocal: e.endsLocal }, after, baseUpdatedAt: e.updatedAt } },
  drafts: [], state: stateOf([e, ...others]), tripId: 1, tripRange: undefined, editable: true, now: new Date('2026-12-28T00:00:00Z'), tripEnded: false, t,
});

test('相談の案：終わりの指定が無ければ瞬間の長さを保って到着地の時刻にする。指定がある案は作らない', () => {
  assert.deepEqual(ask(BKK, { start: '22:55' }).drafts[0].change.after, { startsLocal: '2026-12-29T22:55', endsLocal: '2026-12-30T04:00' });
  assert.deepEqual(ask(HNL, { start: '01:30' }).drafts[0].change.after, { startsLocal: '2026-12-30T01:30', endsLocal: '2026-12-29T13:30' });
  assert.equal(ask(BKK, { start: '22:55', end: '04:00' }).drafts.length, 0);
  // 前の日の日付に着く予定も、保存の検査を通る（終わりの時刻帯を検査へ渡している）
  assert.deepEqual(problems(HNL, { startsLocal: '2026-12-30T01:30', endsLocal: '2026-12-29T13:30' }).errors, []);
});

test('相談の重なりの警告は、予定の画面と同じ組（片方だけが長い滞在の組は出さない）', () => {
  const lunch = ev('lunch', { startsLocal: '2026-12-30T12:00', endsLocal: '2026-12-30T13:00' });
  const moved = { startsLocal: '2026-12-30T12:30', endsLocal: '2026-12-30T13:30' };
  for (const other of [STAY, ev('tea', { startsLocal: '2026-12-30T13:00', endsLocal: '2026-12-30T14:00' }), ev('hotel2', { ...STAY, id: 'hotel2', title: 'hotel2' })]) {
    const after = { ...lunch, ...moved };
    const onScreen = Events.findOverlaps([after, other]).filter(([a, b]) => Events.isNotableOverlap(a, b)).length > 0;
    assert.equal(problems(lunch, moved, [other]).warnings.includes(t('proplus.schedule.overlapRow')), onScreen, other.id);
  }
  assert.equal(problems(lunch, moved, [STAY]).warnings.includes(t('proplus.schedule.overlapRow')), false);
});

test('相談の保存と取り消しは、終わりの時刻帯と終わりの日を落とさない', () => {
  let n = 0;
  const c = { t, now: () => `2026-12-2${n}T00:00:00.000Z`, newId: () => `id${n++}` };
  const after = { startsLocal: '2026-12-30T01:30', endsLocal: '2026-12-29T13:30' };
  const drafts = [{ key: 'm', selected: true, reason: '', change: { kind: 'move_event', eventId: 'hnl', before: { startsLocal: HNL.startsLocal, endsLocal: HNL.endsLocal }, after, baseUpdatedAt: AT } }];
  const saved = new Map();
  const applied = Apply.buildAssistApplyOp({ tripId: 1, drafts, tripRange: undefined, saved })(stateOf([HNL]), c);
  assert.equal(applied.ok, true, JSON.stringify(applied.errors));
  const changed = applied.state.events[0];
  assert.deepEqual([changed.startsLocal, changed.endsLocal, changed.endsTz], [after.startsLocal, after.endsLocal, 'Pacific/Honolulu']);
  const undone = Apply.buildAssistUndoOp(applied.value, saved)(applied.state, c);
  const back = undone.state.events[0];
  assert.deepEqual([back.startsLocal, back.endsLocal, back.endsTz], [HNL.startsLocal, HNL.endsLocal, 'Pacific/Honolulu']);
});

const ctx = {
  tripId: 1, events: [], places: [], trip: { startDate: '2027-01-05', endDate: '2027-01-09' }, today: '2026-12-23',
  problemsOf: (d) => {
    const v = Events.validateEventInput(EventsScreen.eventFormInput(d.event, 1), t);
    return { errors: v.ok ? [] : v.errors, warnings: [] };
  },
};
const item = (over) => ({
  kind: 'transport', title: '便', year: 0, month: 1, day: 5, dayNumber: 0, dateLine: 1, start: '23:00', end: '01:00', zoneText: '', zoneLine: 0, zone: '',
  place: '', memoFrom: 0, memoTo: 0, from: 1, to: 1, ...over,
});
const review = (line, over = {}) => Draft.addItineraryRead(
  Draft.openItineraryReview({ events: [], tripId: 1, deviceTz: 'Asia/Tokyo' }),
  { textId: 't1', lines: [line], origin: null, items: [item(over)], dropped: 0 }, ctx,
);
const only = (r) => r.drafts[0];
const edit = (r, patch) => Draft.editItineraryDraft(r, only(r).key, patch, ctx);

test('旅程：終わりが前なら空と印のまま。終了日・終了のタイムゾーンは埋めない（翌日を自動で入れない）', () => {
  const d = only(review('1月5日 23:00-01:00 便'));
  assert.deepEqual([d.event.endTime, d.event.endDate, d.event.endsTz, d.flags.includes('endCheck')], ['', '', '', true]);
});

test('旅程：手で入れた終了日と終了のタイムゾーンは保存の入力まで届き、終わりの印が消える', () => {
  for (const patch of [{ endDate: '2027-01-06' }, { endsTz: 'Asia/Bangkok' }]) {
    assert.ok(!only(edit(review('1月5日 23:00-01:00 便'), patch)).flags.includes('endCheck'), JSON.stringify(patch));
  }
  const r = edit(review('1月5日 23:00-01:00 便'), { endTime: '05:00', endDate: '2027-01-06', endsTz: 'Asia/Bangkok' });
  const input = EventsScreen.eventFormInput(only(r).event, 1);
  assert.deepEqual([input.startsLocal, input.endsLocal, input.endsTz], ['2027-01-05T23:00', '2027-01-06T05:00', 'Asia/Bangkok']);
});

test('旅程：開始の時刻だけを消しても終了の時刻は残り、理由が出る。両方を消しても終日にしない（終日はスイッチだけ）', () => {
  const full = review('1月5日 10:00-11:00 便', { start: '10:00', end: '11:00' });
  const noStart = only(edit(full, { time: '' }));
  assert.deepEqual([noStart.event.allDay, noStart.event.endTime], [false, '11:00']);
  assert.deepEqual(ctx.problemsOf(noStart).errors, [t('proplus.event.error.startTimeRequired')]);
  const none = only(edit(full, { time: '', endTime: '', endDate: '2027-01-07' }));
  assert.deepEqual([none.event.allDay, none.event.endDate], [false, '2027-01-07']);
  assert.deepEqual(ctx.problemsOf(none).errors, [t('proplus.event.error.startFormat'), t('proplus.event.error.endTimeRequiredSwitch')]);
});

test('旅程の画面：直す欄の 2 欄は反映で下書きに入り、行にも出る。終日の行で終了の時刻を打つと終日でなくなる', () => {
  const open = (r) => Screen.toggleItineraryRow({ review: r, editing: null, hold: null, texts: {}, processed: [] }, only(r).key, ctx);
  let s = open(review('1月5日 23:00-01:00 便'));
  s = Screen.typeItineraryEdit(s, { endTime: '05:00', endDate: '2027-01-06', endsTz: 'Asia/Bangkok' });
  s = Screen.commitItineraryEdit(s, ctx);
  const e = s.review.drafts[0].event;
  assert.deepEqual([e.endTime, e.endDate, e.endsTz], ['05:00', '2027-01-06', 'Asia/Bangkok']);
  const row = Screen.itineraryReviewView(s, ctx, '').groups[0].rows[0];
  assert.deepEqual([row.date, row.endDate, row.endsTz], ['2027-01-05', '2027-01-06', 'Asia/Bangkok']);
  let allDay = open(review('1月5日 便', { start: '', end: '' }));
  allDay = Screen.typeItineraryEdit(allDay, { endTime: '11:00' });
  assert.equal(allDay.editing.allDay, false);
  // 打って消しても終日には戻らない。終日にするのはスイッチだけで、戻せば下書きは変わらない
  allDay = Screen.typeItineraryEdit(allDay, { endTime: '' });
  assert.equal(allDay.editing.allDay, false);
  allDay = Screen.typeItineraryEdit(allDay, { allDay: true });
  assert.deepEqual(Screen.commitItineraryEdit(allDay, ctx).review, allDay.review);
});

test('相談の案：到着地の時刻が出発地の夏時間の抜けに当たる便は、誤りにしない', () => {
  // シカゴは 3/14 の 02 時台が無い。到着地のフェニックスには有る
  const night = ev('n', { kind: 'transport', startsLocal: '2027-03-14T00:30', endsLocal: '2027-03-14T02:00', tz: 'America/Chicago', endsTz: 'America/Phoenix' });
  const { after } = ask(night, { start: '00:45' }).drafts[0].change;
  assert.equal(after.endsLocal, '2027-03-14T02:15');
  assert.deepEqual(problems(night, after).errors, []);
});

test('相談へ送る終わり：直した値が 9999 年を越える時は送らない', () => {
  const last = ev('y', { startsLocal: '9999-12-31T20:00', endsLocal: '9999-12-31T23:00', endsTz: 'Pacific/Honolulu' });
  const r = Context.buildAssistContext({
    use: 'schedule_improve', lang: 'ja', question: '', state: stateOf([last]), tripId: 1,
    now: new Date('2026-12-28T00:00:00Z'), trip: { startDate: null, endDate: null, tz: 'Asia/Tokyo', currency: 'THB', regions: [] },
    note: null, records: [],
  });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.value.body.events[0].end, '');
});

test('旅程の直し：終了の時刻だけを直しても、開始の時刻の印は消えない（3 つをまとめて渡しても、変わった値だけで決める）', () => {
  const r = review('1月5日 10:00 便', { start: '11:00', end: '12:00' });
  assert.equal(only(r).itinerary.timeCheck, true);
  let s = Screen.toggleItineraryRow({ review: r, editing: null, hold: null, texts: {}, processed: [] }, only(r).key, ctx);
  s = Screen.commitItineraryEdit(Screen.typeItineraryEdit(s, { endTime: '13:00' }), ctx);
  const after = s.review.drafts[0];
  assert.deepEqual([after.event.time, after.event.endTime, after.itinerary.timeCheck, after.itinerary.keyEdited], ['11:00', '13:00', true, false]);
});
