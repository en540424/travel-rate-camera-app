// Pro+ の通しの監査（audit6）で見つけた物の直し：予定の並び・夏時間で無い時刻・題の欠けた保存の行・場所の記録の札
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const E = await import('./trip-events-core.ts');
const Nav = await import('./schedule-nav-core.ts');
const Flow = await import('./schedule-day-flow-core.ts');
const Hub = await import('./trip-hub-core.ts');
const Screen = await import('./events-screen-core.ts');
const Proj = await import('./proplus-projection-core.ts');
const Store = await import('./proplus-v2-core.ts');
const Places = await import('./places-screen-core.ts');

const t = (k, p) => (p ? `${k}${JSON.stringify(p)}` : k);
const STAMP = '2026-12-01T00:00:00.000Z';
const ev = (id, startsLocal, o = {}) => ({
  id, tripId: 1, kind: 'other', title: id, startsLocal, endsLocal: null, tz: 'Pacific/Honolulu', allDay: false,
  placeId: null, memo: '', createdAt: STAMP, updatedAt: STAMP, deletedAt: null, ...o,
});
const stateOf = (events) => ({ ...Store.EMPTY_PROPLUS_STATE_V2, events });
const hubInput = (state, date, tz = 'Pacific/Honolulu', now = '2027-02-10T05:00:00Z') => ({
  access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, state, tripId: 1,
  trip: Flow.dayFlowTrip(1, false), today: { date, tz }, now: new Date(now), endedTrips: { status: 'ready', ids: new Set() }, date,
});
const ids = (days) => days.map((d) => `${d.date}:${d.events.map((e) => e.id).join(',')}`);

test('すべて：日付変更線を東へ越える日は、日ごとの流れと同じ瞬間の順', () => {
  const events = [
    ev('lunch', '2027-02-10T12:00'),
    ev('flight', '2027-02-10T21:00', { tz: 'Asia/Tokyo', endsLocal: '2027-02-10T09:00', endsTz: 'Pacific/Honolulu' }),
    ev('allDay', '2027-02-10', { allDay: true }),
    ev('checkin', '2027-02-10T15:00'),
    ev('narita', '2027-02-10T18:00', { tz: 'Asia/Tokyo' }),
    ev('broken', '2027-02-10Txx'),
  ];
  assert.deepEqual(ids(E.groupEventsByDay(events, 1)), ['2027-02-10:allDay,narita,flight,lunch,checkin,broken']);
  const flow = Flow.buildScheduleDayFlow(hubInput(stateOf(events.slice(0, 5)), '2027-02-10'));
  assert.deepEqual(flow.timeline.filter((x) => x.kind === 'event').map((x) => x.event.id), ['narita', 'flight', 'lunch', 'checkin']);
});

test('すべて：前の日付に着く旅でも、見出しは日付ごとに 1 つで昇順（瞬間の順にはしない）', () => {
  const events = [ev('dep', '2027-02-10T00:30', { tz: 'Asia/Tokyo' }), ev('arr', '2027-02-09T15:00')];
  assert.deepEqual(ids(E.groupEventsByDay(events, 1)), ['2027-02-09:arr', '2027-02-10:dep']);
});

test('夏時間で無い時刻に始まる予定：長さは負にならず、どの計算も同じ始まりと終わりを使う', () => {
  const tz = 'America/New_York';
  const gap = ev('gap', '2026-03-08T02:30', { tz, endsLocal: '2026-03-08T03:00' });
  const at = '2026-03-08T07:30:00.000Z';
  const r = E.eventRange(gap);
  assert.deepEqual([r.start.toISOString(), r.end.toISOString()], [at, at]);
  const cal = E.toCalendarPayload(gap, null, t);
  assert.deepEqual([cal.startDate.toISOString(), cal.endDate.toISOString()], [at, at]);
  const widget = Proj.buildWidgetSnapshot({
    state: stateOf([gap]), access: 'full', loadStatus: { status: 'ok' }, now: new Date('2026-03-08T06:00:00Z'),
    trip: { id: 1, name: 'x' }, tz, endedTripIds: new Set(),
  }).snapshot.events[0];
  assert.deepEqual([widget.startsAt, widget.endsAt], [at, at]);
  assert.equal(Screen.eventLengthLine({ allDay: false, date: '2026-03-08', time: '02:30', endTime: '03:00', endDate: '2026-03-08', tz, endsTz: '' }, t), null);
  // 始まりと終わりが同じ予定の「0 分」は今までどおり
  assert.match(Screen.eventLengthLine({ allDay: false, date: '2026-03-09', time: '10:00', endTime: '10:00', endDate: '2026-03-09', tz, endsTz: '' }, t), /"minutes":0/);
  // 壁時計でも逆の行は「終わりが分からない」のまま（直さない）
  const reversed = E.eventRange(ev('rev', '2026-03-10T10:00', { tz, endsLocal: '2026-03-10T09:00' }));
  assert.ok(reversed.end < reversed.start);
});

test('題の欠けた・文字でない予定が同じ時刻に 2 つ在っても、予定とハブは出せる。保存の値は直さない', () => {
  for (const title of [undefined, null, 5]) {
    const events = [ev('a', '2027-02-10T10:00', { title }), ev('b', '2027-02-10T10:00', { title }), ev('s', '2027-02-09T10:00', { title, endsLocal: '2027-02-12T10:00' }), ev('s2', '2027-02-09T10:00', { title, endsLocal: '2027-02-12T10:00' })];
    const state = stateOf(events);
    const before = JSON.stringify(state);
    const days = E.groupEventsByDay(events, 1);
    assert.deepEqual(ids(days), ['2027-02-09:s,s2', '2027-02-10:a,b']);
    assert.equal(E.continuingOn(events, '2027-02-10').length, 2);
    Nav.scheduleOverlaps(days);
    assert.equal(Flow.buildScheduleDayFlow(hubInput(state, '2027-02-10')).timeline.filter((x) => x.kind === 'event').length, 2);
    assert.equal(Hub.buildTripHubPlus(hubInput(state, '2027-02-10')).kind, 'ready');
    assert.equal(E.findDuplicate(events, { tripId: 1, title: 'x', startsLocal: '2027-02-10T10:00', tz: 'Pacific/Honolulu' }), null);
    const draft = Screen.openEventDraft({ event: events[0], dateParam: undefined, formTrip: null, lastTz: undefined, deviceTz: 'Asia/Tokyo', today: '2027-02-10' });
    assert.equal(draft.title, '');
    assert.equal(E.validateEventInput(Screen.eventFormInput(draft, 1), t).ok, false, '題を入れるまで保存しない');
    assert.equal(JSON.stringify(state), before);
    const parsed = Store.parseProPlusStateV2(JSON.parse(before));
    assert.equal(parsed.ok, true);
    assert.equal(JSON.stringify(parsed.state), before, '読んで保存し直しても値は同じ');
  }
});

test('場所の記録の札：開いた時の紐付きが先・残りは区切って続きを出す。押しても札は動かない', () => {
  const records = Array.from({ length: 200 }, (_, i) => ({ id: 200 - i }));
  const view = (o) => Places.buildPlaceRecordsView({ access: 'full', records, linked: new Set([3]), pinned: new Set([3]), pages: 1, ...o });
  const first = view();
  assert.deepEqual([first.rows.length, first.more, first.rows[0].id, first.rows[1].id], [60, 140, 3, 200]);
  assert.deepEqual([view({ pages: 2 }).rows.length, view({ pages: 2 }).more], [120, 80]);
  assert.deepEqual([view({ pages: 4 }).rows.length, view({ pages: 4 }).more], [200, 0]);
  // 開いた後に外した・付けた記録は、並びを変えない
  assert.deepEqual(view({ linked: new Set() }).rows, first.rows);
  assert.deepEqual(view({ linked: new Set([3, 199]) }).rows, first.rows);
  const ro = view({ access: 'read_only', linked: new Set(records.map((r) => r.id)) });
  assert.deepEqual([ro.rows.length, ro.more], [60, 140]);
  assert.deepEqual([view({ access: 'read_only', linked: new Set(records.map((r) => r.id)), pages: 4 }).rows.length], [200]);
});

test('場所の画面：開いた時の紐付きと区切りを渡し、残りが在る時だけ「さらに n 件」', () => {
  const code = readFileSync(new URL('../../app/proplus/place-edit.tsx', import.meta.url), 'utf8');
  assert.match(code, /const \[pinnedLinks\] = useState\(\(\) => linked\);/);
  assert.match(code, /buildPlaceRecordsView\(\{ access, records, linked, pinned: pinnedLinks, pages: recordPages \}\)/);
  assert.match(code, /\{shownRecords\.more > 0 && <GhostButton title=\{t\('proplus\.place\.events\.more', \{ count: shownRecords\.more \}\)\} tone="primary" onPress=\{\(\) => setRecordPages\(\(n\) => n \+ 1\)\} \/>\}/);
});

test('契約の有無を言う画面の文は、権利の確認が済んでから', () => {
  const read = (p) => readFileSync(new URL(`../../app/proplus/${p}.tsx`, import.meta.url), 'utf8');
  assert.match(read('reminders'), /rings\.ringsOff && <Notice contract>/);
  assert.match(read('plans'), /\{rights !== 'settled' \? \(\s*<View style=\{styles\.currentCard\}>/);
  // 確認中・確かめられない間は、Pro+ の購入を始めない（UX-02 U10）
  assert.match(read('plans'), /disabled=\{action\.disabled \|\| \(action\.kind === 'purchase' && rights !== 'settled'\)\}/);
  // Pro+ のホームは無くなった（U9b）。プランへの道は設定の「現在のプラン」のカード：確認中・確かめられない間は押せない（動きは plans-screen-render が見る）
  const card = readFileSync(new URL('../../components/domain/CurrentPlanCard.tsx', import.meta.url), 'utf8');
  assert.match(card, /const canNavigate = !checking && !failed;/);
  assert.match(card, /onPress=\{canNavigate \? \(\) => router\.push\('\/pro'\) : undefined\}\s*disabled=\{!canNavigate\}/);
});

test('題の欠けた予定：検索・通知の予約・Watch とウィジェットの写し・重複の確認が落ちず、ほかの操作の後も保存できる', async () => {
  const Search = await import('./proplus-search-core.ts');
  const Notify = await import('./proplus-notifications-core.ts');
  const Apple = await import('./apple-projection-core.ts');
  const reminder = { id: 'r', tripId: 1, target: { type: 'event', eventId: 'a' }, title: 'r', trigger: { kind: 'relative', offsetMinutes: 30 }, enabled: true, doneAt: null, createdAt: STAMP, updatedAt: STAMP, deletedAt: null };
  const state = { ...stateOf([ev('a', '2027-02-10T10:00', { title: undefined }), ev('b', '2027-02-10T10:00', { title: undefined })]), reminders: [reminder] };
  const now = new Date('2027-02-10T05:00:00Z');
  Search.searchProPlus(state, 'x', { language: 'ja', nowMs: now.getTime() });
  assert.equal(Notify.planNotifications({ state, access: 'full', loadStatus: { status: 'ok' }, now, scheduled: {}, endedTripIds: new Set() }).desired.length, 1);
  const input = {
    state, access: 'full', loadStatus: { status: 'ok' }, now, tz: 'Pacific/Honolulu', trip: { id: 1, name: 'x', startDate: null, endDate: null },
    endedTripIds: new Set(), variant: 'production', labels: (k) => k, formatEventTime: () => '', formatDayLabel: (d) => d,
  };
  for (const result of [Apple.buildAppleWidgetSnapshot(input), Apple.buildWatchContext(input)]) assert.equal(result.write, true);
  // 題の欠けた予定を候補にした重複の確認（予定の時刻を動かす案）
  assert.equal(E.findDuplicate(state.events, { tripId: 1, title: undefined, startsLocal: '2027-02-10T10:00', tz: 'Pacific/Honolulu' }, 'a').id, 'b');
  const added = (await import('./proplus-store-core.ts')).addEvent(state, { tripId: 1, title: '追加', startsLocal: '2027-02-11T10:00', tz: 'Pacific/Honolulu', endsTz: null }, { t, now: () => STAMP, newId: () => 'new' });
  assert.equal(added.ok, true);
  assert.deepEqual(Store.assertSerializableV2(added.state), { ok: true });
  assert.deepEqual(added.state.events.slice(0, 2), state.events);
});

test('夏時間で無い時刻に始まる予定：リマインダー・次の予定・今日・重なりが同じ瞬間（07:30Z）を使う', async () => {
  const Rem = await import('./proplus-reminders-core.ts');
  const tz = 'America/New_York';
  const gap = ev('gap', '2026-03-08T02:30', { tz, endsLocal: '2026-03-08T03:00' });
  const at = Date.parse('2026-03-08T07:30:00.000Z');
  const state = stateOf([gap]);
  const fire = Rem.reminderFireAt(state, { target: { type: 'event', eventId: 'gap' }, trigger: { kind: 'relative', offsetMinutes: 30 } });
  assert.equal(fire.getTime(), at - 30 * 60_000);
  const hub = (ms) => Hub.buildTripHubPlus(hubInput(state, '2026-03-08', tz, new Date(ms).toISOString())).sections;
  assert.deepEqual(hub(at - 1).nextEvent, { id: 'gap', startsAt: '2026-03-08T07:30:00.000Z' });
  assert.deepEqual([hub(at - 1).todayUpcoming, hub(at - 1).todayNow], [['gap'], []]);
  assert.deepEqual([hub(at).nextEvent, hub(at).todayUpcoming, hub(at).todayNow], [null, [], []]);
  const around = ev('around', '2026-03-08T03:00', { tz, endsLocal: '2026-03-08T04:00' });
  assert.deepEqual(Nav.scheduleOverlaps(E.groupEventsByDay([gap, around], 1)).map((p) => p.map((e) => e.id)), [['around', 'gap']]);
});

test('確認の言い分け：初期化の前は確認中。確認を終えて情報が無ければ失敗。「済み」の意味は変えない', async () => {
  const { rightsSettled, rightsState } = await import('../rights-settled-core.ts');
  const s = (o) => ({ isConfigured: true, isInitialized: true, isLoading: false, customerInfo: null, ...o });
  assert.equal(rightsState(s({ isInitialized: false })), 'checking');
  assert.equal(rightsState(s({ isLoading: true })), 'checking');
  assert.equal(rightsState(s({})), 'failed');
  assert.equal(rightsState(s({ customerInfo: {} })), 'settled');
  assert.equal(rightsState(s({ isConfigured: false })), 'settled');
  assert.equal(rightsSettled(s({ isInitialized: false, customerInfo: {} })), false);
  assert.equal(rightsState(s({ isInitialized: false, customerInfo: {} })), 'checking');
});

test('題の無い・null の予定：相談の入口・行・重なりの文・Google の URL・端末のカレンダーが落ちず、{title} の記号も undefined も出さない', async () => {
  const Ask = await import('./ask-route-core.ts');
  const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
  const { createTranslator } = await import('../../i18n/i18n-core.ts');
  const ja = createTranslator(DICTIONARIES, 'ja');
  assert.equal(typeof Ask.matchPlaces, 'function');
  for (const title of [undefined, null]) {
    const e = ev('a', '2027-02-10T10:00', { title, placeId: 'p', endsLocal: '2027-02-10T11:00' });
    const state = stateOf([e]);
    state.places = [{ id: 'p', name: '駅前の店', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: 1, createdAt: STAMP, updatedAt: STAMP, deletedAt: null }];
    Ask.matchPlaces([{ ...e, placeId: null }], state.places, 1);
    const section = Nav.placeEventsSection({ events: [e], placeId: 'p', activeTripId: 1, t: ja, timeOf: () => '10:00' });
    assert.ok(!/[{}]|undefined|null/.test(section.rows[0].title), section.rows[0].title);
    assert.equal(new URL(E.googleCalendarUrl(e, null)).searchParams.get('text'), '');
    assert.equal(E.toCalendarPayload(e, null, ja).title, '');
    assert.equal(Screen.duplicateParams(e).title, '');
    assert.equal(E.validateEventInput({ tripId: 1, title, startsLocal: e.startsLocal, tz: e.tz, endsTz: null }, t).ok, false);
  }
  assert.equal(E.validateEventInput({ tripId: 1, title: 5, startsLocal: '2027-02-10T10:00', tz: 'Asia/Tokyo', endsTz: null }, t).ok, false, '文字でない題でも落ちない');
});

test('今日の予定と重なり：その日だけを並べても、全部を並べた時と同じ答え（乱数）・時刻帯の計算は増やさない', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const zones = ['Asia/Tokyo', 'Pacific/Honolulu', 'America/New_York', 'Europe/Paris'];
  const two = (n) => String(n).padStart(2, '0');
  for (let round = 0; round < 60; round++) {
    const events = Array.from({ length: 30 }, (_, i) => {
      const day = two(8 + rnd(4));
      const allDay = rnd(8) === 0;
      const start = allDay ? `2027-03-${day}` : rnd(15) === 0 ? `2027-03-${day}Txx` : `2027-03-${day}T${two(rnd(4) + 1)}:${rnd(2) ? '00' : '30'}`;
      return ev(`e${i}`, start, { allDay, tz: zones[rnd(4)], title: ['a', 'b', undefined][rnd(3)], endsLocal: allDay || rnd(2) ? null : `2027-03-${day}T23:00`, deletedAt: rnd(12) === 0 ? STAMP : null });
    });
    const date = '2027-03-09';
    const live = events.filter((e) => e.deletedAt === null);
    const all = E.groupEventsByDay(live);
    const got = Hub.buildTripHubPlus(hubInput(stateOf(events), date, 'Asia/Tokyo', '2027-03-09T00:00:00Z')).sections;
    assert.deepEqual(got.todayEvents, (all.find((d) => d.date === date)?.events ?? []).map((e) => e.id), `round ${round}`);
    const want = E.findOverlaps(all.flatMap((d) => d.events)).map((p) => p.map((e) => e.id));
    assert.deepEqual(got.overlaps.map((o) => o.ids), want, `round ${round}`);
  }
  // 1 日 2 件ずつ 100 日：今日の分の計算は、ほかの日の件数に依らない
  const spread = Array.from({ length: 200 }, (_, i) => ev(`s${i}`, `2027-${two(1 + Math.floor(i / 56))}-${two(1 + (Math.floor(i / 2) % 28))}T${two(9 + (i % 2) * 3)}:00`, { tz: 'Asia/Tokyo' }));
  const original = Intl.DateTimeFormat.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(original, 'formatToParts');
  let calls = 0;
  Object.defineProperty(original, 'formatToParts', { configurable: true, writable: true, value(d) { calls += 1; return descriptor.value.call(this, d); } });
  try {
    Flow.buildScheduleDayFlow(hubInput(stateOf(spread), '2027-01-01', 'Asia/Tokyo', '2027-01-01T00:00:00Z'));
  } finally {
    Object.defineProperty(original, 'formatToParts', descriptor);
  }
  assert.ok(calls < 1200, `formatToParts ${calls}`);
});

test('題の無い予定の添付の一覧は、題の所を空にして出す（記号のまま出さない）', async () => {
  const Att = await import('./attachments-screen-core.ts');
  const state = stateOf([ev('e1', '2027-03-09T10:00', { title: undefined })]);
  const view = Att.buildAttachmentsListView({ state, tripId: state.events[0].tripId, actions: {}, owner: { type: 'event', id: 'e1' } });
  assert.deepEqual(view.subtitle, { key: Att.ATTACHMENT_SUBTITLE_KEYS.event, params: { title: '' } });
});
