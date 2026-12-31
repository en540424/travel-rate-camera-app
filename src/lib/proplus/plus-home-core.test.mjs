/**
 * Pro+ の旅行ホームの核（`plus-home-core.ts`）。値は本物の `trip-hub-core.ts`、文は本物の辞書。期待はこの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const { buildPlusHome } = await import('./plus-home-core.ts');
const { buildTripHubBase, buildTripHubPlus } = await import('./trip-hub-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { departureToday, todayInTimeZone, tripTimeZone } = await import('./schedule-nav-core.ts');
const { continuingUntil, formatClockTime, formatEventTimeLocal } = await import('../../utils/locale-date-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('../../i18n/i18n-core.ts');

const t = createTranslator(DICTIONARIES, 'ja');
const STAMP = '2026-12-01T00:00:00.000Z';
const NOW = new Date('2026-12-08T09:00:00+09:00');
const TODAY = '2026-12-08';
const meta = { createdAt: STAMP, updatedAt: STAMP, deletedAt: null };

const row = (over = {}) => ({
  id: 7, name: 'バンコク', base_currency: 'THB', target_currency: 'JPY', manual_rate: 4.5, budget_jpy: 50000,
  started_at: '2026-12-07', ended_at: '2026-12-10', archived_at: null, rate_mode: null, auto_rate: null, auto_rate_local: null,
  auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null, ...over,
});
const BEFORE = { started_at: '2026-12-11', ended_at: '2026-12-14' };
const TOTALS = { purchasedCount: 2, candidateCount: 3, purchasedTotalJpy: 1200, candidateTotalJpy: 800 };
const ev = (id, start, over = {}) => ({
  id, tripId: 7, kind: 'sightseeing', title: `予定${id}`, placeId: null, memo: '', startsLocal: start.includes('T') || start.includes('-') ? start : `${TODAY}T${start}`,
  endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, ...meta, ...over,
});
const allDay = (id, date, over = {}) => ev(id, date, { allDay: true, ...over });
const item = (id, listKind, over = {}) => ({
  id, tripId: 7, listKind, title: `品${id}`, quantity: null, category: null, phase: listKind === 'packing' ? 'before_departure' : null,
  placeId: null, memo: '', sourceItemId: null, checked: false, checkChangedAt: null, sortKey: Number(id.replace(/\D/g, '')) || 1, ...meta, ...over,
});
const reminder = (id, atLocal, over = {}) => ({
  id, tripId: 7, target: { type: 'none' }, title: `通知${id}`, trigger: { kind: 'absolute', atLocal, tz: 'Asia/Tokyo' },
  enabled: true, doneAt: null, doneChangedAt: null, ...meta, ...over,
});
const onEvent = (id, eventId, offsetMinutes, over = {}) => reminder(id, '', { target: { type: 'event', eventId }, trigger: { kind: 'relative', offsetMinutes }, ...over });
const place = (id, over = {}) => ({ id, tripId: 7, name: `場所${id}`, memo: '', lat: null, lng: null, ...meta, ...over });
const note = (id, over = {}) => ({ id, tripId: 7, title: `メモ${id}`, body: '', eventId: null, pinned: false, sortKey: 1, ...meta, ...over });
const file = (id, kind, over = {}) => ({ id, tripId: 7, kind, title: `添付${id}`, owner: { type: 'trip' }, ...meta, ...over });
const data = (over = {}) => ({ ...EMPTY_PROPLUS_STATE_V2, ...over });

/** 画面の入力を、本物の核で組んで渡す */
function home(o = {}) {
  const lang = o.lang ?? 'ja';
  const tr = o.t ?? createTranslator(DICTIONARIES, lang);
  const clock = o.clock ?? '24h';
  const state = o.data ?? data();
  const now = o.now ?? NOW;
  const deviceTz = o.deviceTz ?? 'Asia/Tokyo';
  // `realToday`：画面と同じ決め方（今に一番近い予定の時刻帯の今日 → `departureToday`）
  const tz = o.realToday ? tripTimeZone({ events: state.events, tripId: 7, nowMs: now.getTime(), deviceTz }) : 'Asia/Tokyo';
  const trip = { status: 'ready', tripId: 7, row: row(o.over) };
  const today = o.realToday
    ? departureToday({ date: todayInTimeZone(now.getTime(), tz), tz }, trip.row.started_at, now.getTime(), deviceTz) : { date: TODAY, tz };
  const base = buildTripHubBase({
    tripId: 7, trip, totals: o.totals ?? { status: 'ready', tripId: 7, totals: TOTALS }, activeTripId: 7,
    recordable: o.recordable ?? true, today: today.date, now, staleConfirmed: false,
  });
  const plus = buildTripHubPlus({
    access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, state, tripId: 7, trip,
    today, now, endedTrips: o.endedTrips ?? { status: 'ready', ids: new Set() },
  });
  return buildPlusHome({
    base, plus, data: state, now: o.drawnAt ?? now, deviceTz, consult: o.consult ?? false, t: tr,
    rateLabels: { noConversion: tr('converter.rateUnset'), rateUnset: tr('converter.rateUnset') },
    eventTime: (e) => formatEventTimeLocal(e, tr, clock, lang), untilText: (e, d) => continuingUntil(e, d, tr, clock, lang),
    clockText: (local) => formatClockTime(Number(local.slice(11, 13)), Number(local.slice(14, 16)), clock, lang, tr),
  });
}
const one = (events, o = {}) => home({ ...o, data: data({ events, ...o.more }) });
const card = (h, key) => h.cards.find((c) => c.key === key);
const cardKeys = (h) => h.cards.map((c) => c.key);
const tripParams = (pathname) => ({ pathname, params: { tripId: '7' } });

test('時期：旅行中は「◯日目」と予算が濃いカードの下・出発前は数える形・日付の無い旅行は旅行中の並びでバッジ無し', () => {
  const during = home();
  assert.equal(during.header.name, 'バンコク');
  assert.deepEqual(during.header.badge, { text: '旅行中 2日目' });
  assert.match(during.header.meta, /12\/7.*THB → JPY/);
  assert.equal(during.budgetPlace, 'afterHero');
  assert.equal(during.heading, 'この旅行で使う');
  assert.equal(during.note, null);
  assert.deepEqual(cardKeys(during), ['guide', 'shopping', 'map', 'packing', 'reminders', 'notes']);
  assert.deepEqual(during.rows.map((r) => r.key), ['attachments', 'records']);

  const before = home({ over: BEFORE });
  assert.deepEqual(before.header.badge, { text: '出発前' });
  assert.equal(before.hero.kind, 'countdown');
  assert.equal(before.budgetPlace, 'afterCards');
  assert.equal(before.heading, '出発までにやること');
  assert.match(before.note, /次の予定/);
  assert.deepEqual(cardKeys(before), ['guide', 'reminders', 'attachments', 'shopping', 'map', 'notes']);
  assert.deepEqual(before.rows, []);

  for (const over of [{ started_at: null, ended_at: null }, { started_at: null }, { started_at: '2026-12-20', ended_at: '2026-12-10' }]) {
    const unknown = home({ over });
    assert.equal(unknown.header.badge, null);
    assert.equal(unknown.hero.kind, 'none');
    assert.equal(unknown.budgetPlace, 'afterHero');
  }
  assert.equal(home({ over: { ended_at: null } }).header.badge.text, '旅行中 2日目');
});

test('時期は端末の日付で決める：現地の時刻帯の予定だけでも、「あと◯日」と切り替わりがずれない', () => {
  const at = (iso, tz, over = {}) => one([ev('hotel', '2026-12-11T15:00', { tz, title: 'ホテル' })], { now: new Date(iso), realToday: true, over: BEFORE, ...over });
  // 現地が遅い（ニューヨーク）：当日の朝は、現地がまだ前の日でも旅行中 1 日目
  const west = at('2026-12-11T07:00:00+09:00', 'America/New_York');
  assert.equal(west.header.badge.text, '旅行中 1日目');
  assert.deepEqual([west.hero.kind, west.hero.time, west.hero.title], ['next', '15:00', 'ホテル']);
  assert.equal(card(west, 'guide').main, '今日 あと1件');
  // 予定が無い時に足す日は、端末の今日
  const morning = { now: new Date('2026-12-11T07:00:00+09:00'), realToday: true, over: BEFORE };
  assert.equal(one([ev('past', '2026-12-10T08:00', { tz: 'America/New_York' })], morning).hero.add.href.params.date, '2026-12-11');
  const next = one([ev('hotel', '2026-12-12T15:00', { tz: 'America/New_York' }), ev('tour', '2026-12-12T18:00', { tz: 'America/New_York' })], morning);
  assert.equal(next.hero.time, '明日 15:00');
  assert.match(card(next, 'guide').lines[0], /^明日 18:00/);
  assert.equal(at('2026-12-01T08:00:00+09:00', 'America/New_York').hero.days, 'あと10日');
  // 現地が早い（オークランド）：前の日の夜は、現地が当日でも出発前
  const east = at('2026-12-10T21:00:00+09:00', 'Pacific/Auckland');
  assert.deepEqual([east.header.badge.text, east.hero.kind, east.hero.days], ['出発前', 'countdown', 'あと1日']);
  // 端末の側が遅い：端末がニューヨーク・行き先が東京
  assert.equal(at('2026-12-01T20:00:00-05:00', 'Asia/Tokyo', { deviceTz: 'America/New_York' }).hero.days, 'あと10日');
});

test('日付変更線をこえる便の途中：日付が前の日へ戻る次の予定も出す（日付つき）', () => {
  const events = [
    ev('fly', '2026-12-10T22:00', { endsLocal: '2026-12-10T10:00', endsTz: 'Pacific/Honolulu', kind: 'transport' }),
    ev('hotel', '2026-12-10T15:00', { tz: 'Pacific/Honolulu', title: 'ホテル' }),
  ];
  const h = one(events, { now: new Date('2026-12-11T00:30:00+09:00'), realToday: true, over: { started_at: '2026-12-10', ended_at: '2026-12-14' } });
  assert.deepEqual([h.hero.kind, h.hero.label, h.hero.time, h.hero.title], ['next', '次の予定', '12/10（木）15:00', 'ホテル']);
  // 開いた先の「今日の流れ」に出ない予定を「今日 あと◯件」と数えない
  assert.equal(card(h, 'guide').main, '2件');
  const two = one([...events, ev('dinner', '2026-12-10T19:00', { tz: 'Pacific/Honolulu' })], { now: new Date('2026-12-11T00:30:00+09:00'), realToday: true, over: { started_at: '2026-12-10', ended_at: '2026-12-14' } });
  assert.deepEqual(card(two, 'guide').lines, ['12/10 19:00　予定dinner']);
});

test('日付が変わる瞬間：値の計算より描画の時計が先に進んでも「あと0日」と言わない', () => {
  assert.equal(home({ now: new Date('2026-12-10T23:59:59+09:00'), drawnAt: new Date('2026-12-11T00:00:00+09:00'), realToday: true, over: BEFORE }).hero.days, 'あと1日');
});

test('同じ時刻の予定は、今日の流れ・予定の画面と同じ順（題の順）で次を決める', () => {
  assert.equal(one([ev('a', '10:30', { title: 'う' }), ev('b', '10:30', { title: 'い' })]).hero.title, 'い');
  // 壊れた題でも落ちない
  assert.equal(one([ev('a', '10:30', { title: 5 }), ev('b', '10:30', { title: null })]).hero.kind, 'next');
});

test('終日の予定だけの日：当日の朝に現地がまだ前の日でも「もうありません」と言わない', () => {
  const h = one([allDay('d', '2026-12-10', { endsLocal: '2026-12-12', tz: 'America/New_York', title: '周遊' })],
    { now: new Date('2026-12-11T07:00:00+09:00'), realToday: true, over: BEFORE });
  assert.deepEqual([h.hero.title, h.hero.ongoing.map((x) => x.title)], ['これから始まる予定はありません', ['周遊']]);
});

const evening = { now: new Date('2026-12-08T21:30:00+09:00') };
const done = ev('done', '18:00', { endsLocal: `${TODAY}T20:00` });
const top = (h) => [h.label, h.time, h.left, h.until, h.big];

test('今日の分が終わっていても、日をまたいで次の予定を出す（明日・その先は日付と曜日）', () => {
  const tomorrow = one([done, ev('a', '2026-12-09T10:00', { endsLocal: '2026-12-09T12:00' })], evening).hero;
  assert.deepEqual(top(tomorrow), ['次の予定', '明日 10:00', 'あと12時間30分', '〜12:00', false]);
  assert.deepEqual([tomorrow.title, tomorrow.href], ['予定a', { pathname: '/proplus/schedule', params: { date: '2026-12-09', event: 'a' } }]);
  for (const part of ['次の予定', '明日 10:00', 'あと12時間30分', '予定a']) assert.ok(tomorrow.a11y.includes(part), part);
  assert.deepEqual(top(one([done, ev('a', '2026-12-13T09:00')], evening).hero), ['次の予定', '12/13（日）09:00', null, null, false]);
  // 今日の予定が 1 件も無い日・終了日より後の予定・日付の無い旅行でも同じ
  assert.equal(one([ev('a', '2026-12-09T10:00')]).hero.time, '明日 10:00');
  assert.equal(one([done, ev('a', '2026-12-20T10:00')], { ...evening, over: { ended_at: '2026-12-10' } }).hero.time, '12/20（日）10:00');
  assert.equal(one([ev('a', '2026-12-13T09:00')], { over: { started_at: null, ended_at: null } }).hero.time, '12/13（日）09:00');
  assert.equal(one([ev('a', '10:00')]).hero.big, true);
  assert.equal(one([ev('a', '2026-12-13T09:00')], { lang: 'en', clock: '12h' }).hero.time, 'Sun, 12/13 9:00 AM');
  // 年をまたぐ明日。知らせる時刻が予定の前の日なら月日を付ける
  const newYear = one([ev('a', '2027-01-01T00:15')], { now: new Date('2026-12-31T21:00:00+09:00'), realToday: true, over: { started_at: '2026-12-30', ended_at: '2027-01-03' } }).hero;
  assert.deepEqual([newYear.time, newYear.left, newYear.remind.label], ['明日 00:15', 'あと3時間15分', '12/31 23:45に知らせる']);
});

test('次の予定は実際の時刻が一番早い物（日付が明日でも、今日の遅い予定より先に始まる事がある）', () => {
  // キリスィマスィ島の 12/9 00:30 は東京の 12/8 19:30
  const h = one([ev('late', '23:00'), ev('k', '2026-12-09T00:30', { tz: 'Pacific/Kiritimati' })]);
  assert.deepEqual([h.hero.title, h.hero.time, h.hero.left], ['予定k', '明日 00:30', 'あと10時間30分']);
  assert.deepEqual(card(h, 'guide').lines, ['23:00　予定late']);
});

test('「あと」は 24 時間より先の予定に出さない', () => {
  assert.equal(one([ev('a', '2026-12-09T08:59')]).hero.left, 'あと23時間59分');
  assert.equal(one([ev('a', '2026-12-09T09:00')]).hero.left, null);
  // 今日の日付なら、時刻帯の違いで 24 時間より先でも出す（日付が出ないので）
  const honolulu = one([ev('a', '23:00', { tz: 'Pacific/Honolulu' })]).hero;
  assert.deepEqual([honolulu.label, honolulu.time, honolulu.left], ['次の予定・今日', '23:00', 'あと33時間']);
});

test('終日の予定も次の予定になる（選び方はしおりの頭と同じ）。「あと」・終わり・新しく知らせるボタンは出さない', () => {
  const day = allDay('d', '2026-12-09', { endsLocal: '2026-12-11', tz: 'Asia/Bangkok', title: '周遊' });
  const h = one([done, day, ev('a', '2026-12-10T10:00')], evening);
  assert.deepEqual([...top(h.hero), h.hero.title, h.hero.sub, h.hero.remind], ['次の予定', '明日 終日', null, null, false, '周遊', '', null]);
  assert.deepEqual(card(h, 'guide').lines, ['12/10 10:00　予定a']);
  assert.equal(one([allDay('d', '2026-12-13')]).hero.time, '12/13（日）終日');
  // 同じ日に時刻つきの予定が在れば、そちらが先
  const same = one([allDay('d', '2026-12-09'), ev('a', '2026-12-09T10:00')]);
  assert.equal(same.hero.title, '予定a');
  assert.deepEqual(card(same, 'guide').lines, ['明日 終日　予定d']);
  // ほかに次が無い時は、今日の終日
  assert.deepEqual(top(one([allDay('d', TODAY)], evening).hero), ['次の予定・今日', '終日', null, null, false]);
  assert.deepEqual(card(one([allDay('d', TODAY), allDay('e', TODAY), allDay('f', '2026-12-09'), allDay('old', '2026-12-07')], evening), 'guide').lines, ['終日　予定e', '明日 終日　予定f']);
  // 明日の終日が濃いカードの時は、今日の終日へ戻らない
  assert.deepEqual(card(one([allDay('d', TODAY), allDay('e', '2026-12-09'), ev('a', '2026-12-10T10:00')], evening), 'guide').lines, ['12/10 10:00　予定a']);
  // 前に付けたリマインダーは出す
  const set = one([allDay('d', '2026-12-10')], { more: { reminders: [reminder('r', '2026-12-09T20:00', { target: { type: 'event', eventId: 'd' } })] } }).hero.remind;
  assert.deepEqual([set.label, set.href.params], ['12/09 20:00に知らせます', { id: 'r' }]);
  // 時刻帯が読めない終日の予定でも落ちない（時刻は旅行の今日の時刻帯で出す）
  const broken = one([allDay('d', '2026-12-10', { tz: 'Foo/Bar' })], { more: { reminders: [reminder('r', '2026-12-09T20:00', { target: { type: 'event', eventId: 'd' } })] } }).hero;
  assert.deepEqual([broken.time, broken.remind.label], ['12/10（木）終日', '12/09 20:00に知らせます']);
});

test('濃いカード：今日の一番近い予定。見出し・時刻・題・行き先・読み上げ', () => {
  const places = [place('p', { memo: '3階\n予約は不要', mapUrl: 'https://maps.app.goo.gl/abc' })];
  const h = one([ev('b', '18:00'), ev('a', '10:30', { endsLocal: `${TODAY}T16:30`, placeId: 'p', memo: '\n水を持つ\n2行目' })], { more: { places } }).hero;
  assert.equal(h.kind, 'next');
  assert.equal(h.label, '次の予定・今日');
  assert.equal(h.left, 'あと1時間30分');
  assert.equal(h.time, '10:30');
  assert.equal(h.until, '〜16:30');
  assert.equal(h.title, '予定a');
  assert.equal(h.sub, '場所p・3階・水を持つ');
  assert.deepEqual(h.href, { pathname: '/proplus/schedule', params: { date: TODAY, event: 'a' } });
  for (const part of [h.label, h.left, h.time, h.until, h.title, h.sub]) assert.ok(h.a11y.includes(part), part);
  assert.deepEqual(h.map, { label: '地図で開く', a11y: '場所pを地図アプリで開く', place: { mapUrl: 'https://maps.app.goo.gl/abc' } });
});

test('「あと」：分・ちょうどの時間・時間と分。秒は切り上げてから分ける', () => {
  const left = (start, now = NOW) => one([ev('a', start)], { now }).hero.left;
  assert.equal(left('09:45'), 'あと45分');
  assert.equal(left('09:01', new Date('2026-12-08T09:00:30+09:00')), 'あと1分');
  assert.equal(left('10:00'), 'あと1時間');
  assert.equal(left('10:00', new Date('2026-12-08T09:00:30+09:00')), 'あと1時間');
  assert.equal(left('11:00'), 'あと2時間');
  assert.equal(left('11:05'), 'あと2時間5分');
});

test('時刻帯が端末と違う予定：「あと」は実際の時刻。終わりの表し方は予定の時刻の文と同じ（日またぎ・時刻帯）', () => {
  // バンコク 09:30 は東京の 11:30
  const bkk = one([ev('a', '09:30', { tz: 'Asia/Bangkok' })]).hero;
  assert.equal(bkk.left, 'あと2時間30分');
  assert.match(bkk.sub, /現地時間（Asia\/Bangkok）/);
  const cases = [
    ev('a', '10:00', { endsLocal: '2026-12-09T08:00' }),
    ev('a', '10:00', { endsLocal: `${TODAY}T14:00`, endsTz: 'Asia/Bangkok' }),
    ev('a', '23:00', { endsLocal: '2026-12-09T05:00', endsTz: 'Asia/Bangkok' }),
  ];
  for (const e of cases) {
    for (const clock of ['24h', '12h']) {
      const h = one([e], { clock }).hero;
      const end = h.until.replace(/^〜/, '');
      assert.equal(t('proplus.event.timeRange', { start: h.time, end }), formatEventTimeLocal(e, t, clock, 'ja'));
    }
  }
  assert.equal(one([cases[0]]).hero.until, '〜12/09 08:00');
});

test('終わりの無い予定・逆順の終わりは「〜」を出さない。地図はリンクが在って場所が生きている時だけ', () => {
  assert.equal(one([ev('a', '10:00')]).hero.until, null);
  assert.equal(one([ev('a', '10:00', { endsLocal: `${TODAY}T08:00` })]).hero.until, null);
  const withPlace = (p) => one([ev('a', '10:00', { placeId: 'p' })], { more: { places: [p] } }).hero;
  assert.equal(withPlace(place('p')).map, null);
  assert.equal(withPlace(place('p', { mapUrl: 'https://example.com/' })).map, null);
  const gone = withPlace(place('p', { mapUrl: 'https://maps.app.goo.gl/abc', deletedAt: STAMP }));
  assert.equal(gone.map, null);
  assert.equal(gone.sub, '');
});

test('重なりの印を落とさない', () => {
  const h = one([ev('a', '10:00', { endsLocal: `${TODAY}T12:00` }), ev('b', '11:00', { endsLocal: `${TODAY}T13:00` })]).hero;
  assert.match(h.sub, /時間が重なっています/);
});

test('リマインダー：在れば一番早い物の時刻で編集へ・無ければ 30 分前を足せる・もう過ぎたら出さない', () => {
  const events = [ev('a', '12:00')];
  const set = one(events, { more: { reminders: [onEvent('late', 'a', 30), onEvent('early', 'a', 60)] } }).hero.remind;
  assert.equal(set.label, '11:00に知らせます');
  assert.deepEqual(set.href, { pathname: '/proplus/reminders-edit', params: { id: 'early' } });
  assert.ok(set.a11y.includes('予定a') && set.a11y.includes(set.label));

  const add = one(events).hero.remind;
  assert.equal(add.label, '11:30に知らせる');
  assert.deepEqual(add.href, { pathname: '/proplus/reminders-edit', params: { tripId: '7', eventId: 'a' } });
  // 鳴らない物・過ぎた物・ほかの予定の物は数えない
  const silent = [
    onEvent('off', 'a', 60, { enabled: false }), onEvent('done', 'a', 60, { doneAt: STAMP }), onEvent('past', 'a', 600),
    onEvent('other', 'z', 60), onEvent('dead', 'a', 60, { deletedAt: STAMP }), onEvent('foreign', 'a', 60, { tripId: 9 }),
  ];
  assert.equal(one(events, { more: { reminders: silent } }).hero.remind.label, '11:30に知らせる');
  assert.equal(one([ev('a', '09:20')]).hero.remind, null);
  assert.equal(one([ev('a', '09:30')]).hero.remind, null);
  // 日をまたいだ予定でも同じ決まり
  const next = one([ev('a', '2026-12-09T10:00')], evening).hero.remind;
  assert.deepEqual([next.label, next.href.params], ['09:30に知らせる', { tripId: '7', eventId: 'a' }]);
  const night = [ev('a', '2026-12-09T00:10')];
  assert.equal(one(night, { now: new Date('2026-12-08T23:39:00+09:00') }).hero.remind.label, '12/08 23:40に知らせる');
  assert.equal(one(night, { now: new Date('2026-12-08T23:40:00+09:00') }).hero.remind, null);
});

test('リマインダーの時刻は予定の時刻帯の壁時計。日が違えば月日を付ける', () => {
  const bkk = [ev('a', '09:30', { tz: 'Asia/Bangkok' })];
  // 日時で決めた物（東京 10:15）はバンコクの 08:15
  const fixed = reminder('r', `${TODAY}T10:15`, { target: { type: 'event', eventId: 'a' } });
  assert.equal(one(bkk, { more: { reminders: [fixed] } }).hero.remind.label, '08:15に知らせます');
  const nextDay = reminder('r', '2026-12-09T08:00', { target: { type: 'event', eventId: 'a' } });
  assert.equal(one([ev('a', '12:00')], { more: { reminders: [nextDay] } }).hero.remind.label, '12/09 08:00に知らせます');
});

test('次の予定が旅行の終わりまで無い時の題：予定 0 件・まだ済んでいない予定が在る・全部済んだ', () => {
  const title = (events) => { const { hero } = one(events); assert.equal(hero.kind, 'none'); return hero.title; };
  assert.equal(title([]), '予定はまだありません');
  for (const events of [
    [ev('a', '07:00', { endsLocal: `${TODAY}T08:00` })], [ev('a', '07:00')], [ev('a', '2026-12-07T10:00')], [allDay('a', '2026-12-07')],
    [ev('a', '2026-12-07T20:00', { endsLocal: `${TODAY}T08:00` })],
  ]) assert.equal(title(events), 'この旅行の予定はもうありません');
  assert.equal(title([ev('a', '08:00', { endsLocal: `${TODAY}T11:00` })]), 'これから始まる予定はありません');
  // 終わりの無い予定は、仮の 1 時間が過ぎるまで済んだと言わない
  assert.equal(title([ev('a', '08:30')]), 'これから始まる予定はありません');
  const midnight = (at) => one([ev('a', '2026-12-07T23:30')], { now: new Date(at) }).hero.title;
  assert.deepEqual([midnight('2026-12-08T00:10:00+09:00'), midnight('2026-12-08T00:30:00+09:00')], ['これから始まる予定はありません', 'この旅行の予定はもうありません']);
  // 時刻帯の違いで日付が明日の、もう始まった予定
  assert.equal(one([ev('k', '2026-12-09T00:30', { tz: 'Pacific/Kiritimati' })], { now: new Date('2026-12-08T20:00:00+09:00') }).hero.title, 'これから始まる予定はありません');
  // 終わりが読めない予定は、今日から後の物だけ
  const unread = (date) => title([ev('a', `${date}T07:00`, { tz: 'Foo/Bar' })]);
  assert.deepEqual([unread(TODAY), unread('2026-12-10'), unread('2026-12-07')], ['これから始まる予定はありません', 'これから始まる予定はありません', 'この旅行の予定はもうありません']);
  // 後に 1 件でも在れば、題でなくその予定を出す
  for (const later of [ev('z', '2026-12-13T10:00'), allDay('z', '2026-12-13')]) assert.equal(one([ev('a', '07:00'), later]).hero.title, '予定z');
});

test('いま・続いている予定の順に 3 件まで。予定を足すと貼り付けの行き先', () => {
  const h = one([
    ev('cont', '2026-12-07T20:00', { endsLocal: `${TODAY}T11:00` }), ev('also', '08:30', { endsLocal: `${TODAY}T10:30` }),
    ev('now', '08:00', { endsLocal: `${TODAY}T10:00` }), allDay('stay', '2026-12-07', { endsLocal: '2026-12-09' }),
  ]).hero;
  assert.equal(h.kind, 'none');
  assert.deepEqual(h.ongoing.map((x) => [x.id, x.sub]), [['now', '10:00まで'], ['also', '10:30まで'], ['stay', '12/09まで']]);
  assert.deepEqual(h.ongoing[0].href, { pathname: '/proplus/schedule', params: { date: TODAY, event: 'now' } });
  assert.deepEqual(h.add, { label: '予定を足す', a11y: null, href: { pathname: '/proplus/event-edit', params: { tripId: '7', date: TODAY } } });
  assert.deepEqual(h.paste, { label: '貼り付けて追加', a11y: null, href: tripParams('/proplus/import') });
});

test('日付変更線をこえて、終わりの日が今日より前の便も時刻と地名で出す', () => {
  const flight = ev('f', '2026-12-08T08:00', { kind: 'transport', endsLocal: '2026-12-07T15:00', endsTz: 'Pacific/Honolulu' });
  const h = one([flight]).hero;
  assert.equal(h.ongoing[0].sub, '15:00（Honolulu）まで');
});

test('しおり（旅行中）：今日の残りの件数と、濃いカードの次から 2 件', () => {
  const guide = (events) => card(one(events), 'guide');
  const g = guide([ev('a', '10:00'), ev('b', '11:00'), ev('c', '2026-12-09T10:00'), ev('d', '2026-12-10T10:00')]);
  assert.equal(g.title, '旅のしおり');
  assert.equal(g.main, '今日 あと2件');
  assert.deepEqual(g.lines, ['11:00　予定b', '明日 10:00　予定c']);
  assert.deepEqual(g.href, tripParams('/proplus/trip-hub'));
  assert.equal(g.a11y, ['旅のしおり', '今日 あと2件', '11:00　予定b', '明日 10:00　予定c'].join('・'));

  // 今日の残りが無い時は全部の件数。濃いカードに出した明日の予定は繰り返さない
  const none = guide([ev('past', '07:00'), ev('b', '2026-12-09T10:00'), allDay('c', '2026-12-10'), ev('d', '2026-12-10T10:00'), ev('e', '2026-12-11T10:00')]);
  assert.equal(none.main, '5件');
  assert.deepEqual(none.lines, ['12/10 終日　予定c', '12/10 10:00　予定d']);
  // 日付は明日でも、実際の時刻ではもう始まった予定は出さない
  const k = ev('k', '2026-12-09T00:30', { tz: 'Pacific/Kiritimati' });
  assert.deepEqual(guide([ev('a', '10:00'), k]).lines, ['明日 00:30　予定k']);
  assert.deepEqual(card(one([ev('a', '21:00'), k], { now: new Date('2026-12-08T20:00:00+09:00') }), 'guide').lines, []);
  assert.equal(guide([]).main, 'まだありません');
});

test('出発前の濃いカード：残りの日数と、開始日の一番早い移動', () => {
  const events = [
    ev('walk', '2026-12-11T07:00'), ev('late', '2026-12-11T23:30', { kind: 'transport' }), ev('fly', '2026-12-11T23:00', { kind: 'transport' }),
    ev('next', '2026-12-12T01:00', { kind: 'transport' }),
  ];
  const h = one(events, { over: BEFORE }).hero;
  assert.equal(h.label, '出発まで');
  assert.equal(h.days, 'あと3日');
  assert.equal(h.departure, '12月11日（金） 23:00　予定fly');
  assert.deepEqual(h.departureHref, { pathname: '/proplus/schedule', params: { date: '2026-12-11', event: 'fly' } });
  const bare = one([], { over: BEFORE }).hero;
  assert.equal(bare.departure, '12月11日（金）');
  assert.equal(bare.departureHref, null);
});

test('出発前の持ち物：残り 3 件まで・全部済み・0 件・出発前の分が無いだけ', () => {
  const packing = (listItems) => home({ over: BEFORE, data: data({ listItems }) }).hero.packing;
  const items = [1, 2, 3, 4, 5].map((n) => item(`p${n}`, 'packing'));
  const some = packing([...items, item('p6', 'packing', { checked: true }), item('p7', 'packing', { phase: 'before_return' })]);
  assert.equal(some.heading, '持ち物・出発前');
  assert.equal(some.value, '1/6件チェック済み');
  assert.equal(some.ratio, 1 / 6);
  assert.equal(some.left, '残り：品p1・品p2・品p3・ほか2件');
  assert.deepEqual(some.href, { pathname: '/proplus/lists', params: { tripId: '7', kind: 'packing', scope: 'trip' } });
  for (const part of [some.heading, some.value, some.left]) assert.ok(some.a11y.includes(part), part);

  assert.equal(packing([item('p1', 'packing', { checked: true })]).left, '出発前の持ち物は全部済み');
  const empty = packing([]);
  assert.deepEqual([empty.value, empty.ratio, empty.left], [null, 0, '持ち物リストを作る']);
  const other = packing([item('p1', 'packing', { phase: null })]);
  assert.deepEqual([other.heading, other.value, other.left], ['持ち物', '0/1件チェック済み', '残り：品p1']);
});

test('持ち物のカード：帰国前の進み・無ければ全部・出発前の残り・0 件', () => {
  const packing = (listItems) => card(home({ data: data({ listItems }) }), 'packing');
  const back = packing([item('p1', 'packing', { phase: 'before_return', checked: true }), item('p2', 'packing', { phase: 'before_return' }), item('p3', 'packing')]);
  assert.deepEqual([back.main, back.ratio, back.lines], ['帰国前 1/2', 0.5, ['出発前の残り 1件']]);
  // 帰国前が無ければ全部の進み
  const all = packing([item('p1', 'packing', { checked: true }), item('p2', 'packing', { phase: null })]);
  assert.deepEqual([all.main, all.ratio, all.lines], ['1/2件チェック済み', 0.5, ['出発前の分は全部済み']]);
  const none = packing([]);
  assert.deepEqual([none.main, none.ratio, none.lines], ['まだありません', null, []]);
});

test('予算：残りと棒と内訳。超えたら棒は 1 で止まり、読み上げは実際の割合', () => {
  const b = home().budget;
  assert.equal(b.heading, '残り予算');
  assert.equal(b.value, '¥48,800');
  assert.equal(b.big, true);
  assert.deepEqual(b.bar, { purchased: 1200 / 50000, candidate: 800 / 50000 });
  assert.equal(b.a11y, '残り予算・¥48,800・予算の2%を使いました・購入済み 2 ¥1,200・候補 3 ¥800・予算 ¥50,000');
  assert.deepEqual(b.stats, [
    { label: '購入済み 2', value: '¥1,200', failed: false, tone: 'purchased' }, { label: '候補 3', value: '¥800', failed: false, tone: 'candidate' }, { label: '予算', value: '¥50,000', failed: false, tone: 'plain' },
  ]);
  assert.deepEqual(b.rate, []);
  assert.equal(b.href, null);
  const over = home({ over: { budget_jpy: 1000 } }).budget;
  assert.deepEqual(over.bar, { purchased: 1, candidate: 0 });
  assert.match(over.a11y, /予算の120%を使いました/);
  // 0.29 * 100 は 28.999… になるので、掛けてから割る
  const part = home({ totals: { status: 'ready', tripId: 7, totals: { ...TOTALS, purchasedTotalJpy: 14500 } } }).budget;
  assert.match(part.a11y, /予算の29%を使いました/);
});

test('予算の棒：購入済みと候補を予算を全体に並べ、合わせて 1 を超えない（候補は残りの幅まで）', () => {
  const bar = (purchased, candidate, over = {}) => home({ over, totals: { status: 'ready', tripId: 7, totals: { ...TOTALS, purchasedTotalJpy: purchased, candidateTotalJpy: candidate } } }).budget.bar;
  assert.deepEqual(bar(0, 0), { purchased: 0, candidate: 0 });
  assert.deepEqual(bar(0, 10000), { purchased: 0, candidate: 0.2 });
  assert.deepEqual(bar(30000, 20000), { purchased: 0.6, candidate: 0.4 });
  assert.deepEqual(bar(50000, 800), { purchased: 1, candidate: 0 });
  assert.deepEqual(bar(37500, 50000), { purchased: 0.75, candidate: 0.25 });
  assert.deepEqual(bar(60000, 800), { purchased: 1, candidate: 0 });
  // 数にならない方だけを 0 にする
  assert.deepEqual(bar(NaN, 10000), { purchased: 0, candidate: 0.2 });
  assert.deepEqual(bar(10000, NaN), { purchased: 0.2, candidate: 0 });
  // 小数の基準通貨
  assert.deepEqual(bar(25.25, 50.5, { target_currency: 'USD', budget_jpy: 101 }), { purchased: 0.25, candidate: 0.5 });
});

test('予算：未設定・読み込み中・読めないを分け、0 円にしない', () => {
  const unset = home({ over: { budget_jpy: 0 } }).budget;
  assert.deepEqual([unset.value, unset.big, unset.bar], ['予算未設定', false, null]);
  assert.deepEqual(unset.stats.map((s) => s.value), ['¥1,200', '¥800']);
  assert.deepEqual(unset.href, { pathname: '/trip-edit', params: { id: '7' } });
  assert.equal(home({ over: { budget_jpy: 0 }, recordable: false }).budget.href, null);
  for (const [totals, word] of [[{ status: 'loading' }, '読み込み中…'], [{ status: 'failed', tripId: 7 }, '読めませんでした']]) {
    for (const over of [{}, BEFORE]) {
      const h = home({ totals, over });
      assert.deepEqual([h.budget.value, h.budget.big, h.budget.bar], [word, false, null]);
      assert.ok(h.budget.stats.every((s) => s.value === word && s.failed === (totals.status === 'failed')));
      // 件数が分からない間は、件数の無い題にする
      if (h.budget.stats.length > 0) assert.deepEqual(h.budget.stats.slice(0, 2).map((s) => s.label), ['購入済み', '候補']);
      assert.ok(!JSON.stringify(h).includes('¥0'));
    }
    assert.equal(home({ totals }).rows.find((r) => r.key === 'records').value, word);
  }
});

test('出発前の予算：予算の額とレート（国内・未設定の文も）', () => {
  const b = home({ over: BEFORE }).budget;
  assert.deepEqual([b.heading, b.value, b.bar, b.stats], ['予算', '¥50,000', null, []]);
  assert.deepEqual(b.rate, ['1 THB = ¥4.5', '手動']);
  assert.deepEqual(home({ over: { ...BEFORE, base_currency: 'JPY' } }).budget.rate, ['国内']);
  assert.deepEqual(home({ over: { ...BEFORE, manual_rate: 0 } }).budget.rate, [t('converter.rateUnset')]);
});

test('買い物：未購入の題 3 件まで。日常の数は足さない', () => {
  const shopping = (listItems) => card(home({ data: data({ listItems }) }), 'shopping');
  const items = [1, 2, 3, 4].map((n) => item(`s${n}`, 'shopping'));
  const daily = [item('d1', 'shopping', { tripId: null }), item('d2', 'shopping', { tripId: null })];
  const s = shopping([...items, item('s5', 'shopping', { checked: true }), ...daily]);
  assert.deepEqual([s.main, s.lines], ['未購入 4', ['品s1・品s2・品s3', '日常 未購入2']]);
  assert.deepEqual(s.href, { pathname: '/proplus/lists', params: { tripId: '7', kind: 'shopping', scope: 'trip' } });
  assert.deepEqual([shopping(daily).main, shopping(daily).lines], ['まだありません', ['日常 未購入2']]);
  assert.deepEqual(shopping([]).lines, []);
});

test('買い物マップ・メモ・添付：件数と新しい順の名前', () => {
  const state = data({
    places: [place('1'), place('2', { createdAt: '2026-12-03T00:00:00.000Z' }), place('3', { createdAt: '2026-12-02T00:00:00.000Z' }), place('x', { tripId: 9 })],
    notes: [note('old', { pinned: true }), note('new', { title: '', body: '\n鍵は受付\nほか', updatedAt: '2026-12-05T00:00:00.000Z' })],
    attachments: [file('1', 'image'), file('2', 'pdf', { title: '', createdAt: '2026-12-03T00:00:00.000Z' }), file('3', 'image', { createdAt: '2026-12-02T00:00:00.000Z' })],
  });
  const during = home({ data: state });
  assert.deepEqual([card(during, 'map').title, card(during, 'map').main, card(during, 'map').lines], ['買い物マップ', '保存 3か所', ['場所2・場所3']]);
  assert.deepEqual([card(during, 'notes').main, card(during, 'notes').lines], ['2件', ['最新：鍵は受付']]);
  const attached = during.rows[0];
  assert.deepEqual([attached.label, attached.value], ['添付', '画像 2・PDF 1']);
  assert.equal(attached.a11y, '添付・画像 2・PDF 1');
  assert.deepEqual(attached.href, tripParams('/proplus/attachments'));
  assert.deepEqual([during.rows[1].label, during.rows[1].value], ['この旅行の記録', '候補3・購入2']);
  assert.deepEqual(during.rows[1].href, { pathname: '/trip-records', params: { id: '7' } });

  const before = home({ over: BEFORE, data: state });
  assert.deepEqual([card(before, 'map').title, card(before, 'map').lines], ['行きたい場所', ['場所2・場所3', '買い物マップで見る']]);
  assert.deepEqual([card(before, 'attachments').main, card(before, 'attachments').lines], ['3件', ['PDF・添付3']]);

  const empty = home();
  for (const key of ['map', 'notes']) assert.deepEqual([card(empty, key).main, card(empty, key).lines], ['まだありません', []]);
  assert.equal(empty.rows[0].value, 'まだありません');
});

test('リマインダーのカード：次の時刻（今日でなければ月日つき）・予約していない件数・読めない時', () => {
  const reminders = (list, o = {}) => card(home({ data: data({ reminders: list }), ...o }), 'reminders');
  const today = reminders([reminder('r', `${TODAY}T15:00`)]);
  assert.deepEqual([today.main, today.lines], ['次は 15:00', ['通知r']]);
  assert.deepEqual(today.href, tripParams('/proplus/reminders'));
  assert.equal(reminders([reminder('r', '2026-12-09T07:00')]).main, '次は 12/09 07:00');
  const abroad = reminder('r', `${TODAY}T15:00`, { trigger: { kind: 'absolute', atLocal: `${TODAY}T15:00`, tz: 'Asia/Bangkok' } });
  assert.deepEqual(reminders([abroad]).lines, ['通知r', '現地時間（Asia/Bangkok）']);
  assert.equal(reminders([]).main, 'まだありません');
  assert.equal(reminders([reminder('r', '2026-12-01T07:00')]).main, '1件');
  const many = Array.from({ length: 70 }, (_, n) => reminder(`r${n}`, `2026-12-09T${String(7 + Math.floor(n / 10)).padStart(2, '0')}:00`));
  assert.match(reminders(many).lines.at(-1), /まだ通知を予約していないリマインダー：\d+件/);
  assert.equal(reminders([], { endedTrips: { status: 'loading' } }).main, '読み込み中…');
  assert.equal(reminders([], { endedTrips: { status: 'failed' } }).main, 'リマインダーを読めませんでした');
});

test('予定の無い日：続く予定の日は数えない・90 日まで・終了日が無ければ出さない', () => {
  const lines = (events, over = BEFORE) => card(one(events, { over }), 'guide').lines;
  const stay = allDay('stay', '2026-12-12', { endsLocal: '2026-12-13' });
  assert.deepEqual(lines([ev('a', '2026-12-11T10:00'), ev('b', '2026-12-11T12:00'), stay]), ['1日目：予定a・予定b', '予定の無い日 1日']);
  // 00:00 に終わる予定は、その日に続いていない
  assert.deepEqual(lines([ev('a', '2026-12-13T20:00', { endsLocal: '2026-12-14T00:00' })]), ['予定の無い日 3日']);
  assert.deepEqual(lines([ev('a', '2026-12-11T10:00')], { ...BEFORE, ended_at: null }), ['1日目：予定a']);
  assert.deepEqual(lines([], { ...BEFORE, ended_at: '2027-03-10' }), ['予定の無い日 90日']);
  assert.deepEqual(lines([], { ...BEFORE, ended_at: '2027-03-11' }), []);
});

test('そのほかの機能：予定の件数・日常の買い物（0 件でも）・AI に相談', () => {
  const h = home();
  assert.equal(h.more.heading, 'そのほかの機能');
  assert.deepEqual(h.more.rows, [
    { key: 'schedule', label: '旅行の予定', value: '0件', sub: null, href: tripParams('/proplus/schedule') },
    { key: 'daily', label: '日常の買い物', value: '未購入 0', sub: null, href: { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } } },
  ]);
  for (const over of [{}, BEFORE]) {
    const rows = home({ over, consult: true }).more.rows;
    assert.deepEqual(rows.map((r) => r.key), ['schedule', 'daily', 'assist']);
    assert.deepEqual(rows[2].href, tripParams('/proplus/assist'));
  }
});

test('カードの読み上げに、題・主の文・補足が全部入る', () => {
  for (const o of fullStates()) {
    const h = home(o);
    for (const c of h.cards) for (const part of [c.title, c.main, ...c.lines]) assert.ok(c.a11y.includes(part), `${c.key}: ${part}`);
    for (const r of h.rows) assert.ok(r.a11y.includes(r.label) && r.a11y.includes(r.value));
  }
});

/** 文の種類がひと通り出る状態 */
function fullStates() {
  const rich = data({
    events: [
      ev('a', '10:30', { endsLocal: '2026-12-09T16:30', endsTz: 'Asia/Bangkok', placeId: '1', tz: 'Asia/Tokyo' }), ev('b', '12:00'),
      ev('c', '2026-12-09T10:00'), allDay('d', '2026-12-10'), ev('f', '2026-12-11T23:00', { kind: 'transport' }),
    ],
    places: [place('1', { mapUrl: 'https://maps.app.goo.gl/abc' })],
    listItems: [1, 2, 3, 4, 5].map((n) => item(`p${n}`, 'packing', { checked: n === 1 }))
      .concat(item('p6', 'packing', { phase: 'before_return' }), item('s1', 'shopping'), item('d1', 'shopping', { tripId: null })),
    reminders: [reminder('r', `${TODAY}T15:00`), onEvent('e', 'a', 15)],
    notes: [note('1')],
    attachments: [file('1', 'image'), file('2', 'url', { title: '' })],
  });
  const ongoing = data({ events: [ev('now', '08:00', { endsLocal: `${TODAY}T11:00` }), allDay('all', TODAY), ev('z', '2026-12-09T10:00')] });
  return [
    { data: rich }, { data: rich, over: BEFORE }, { data: rich, consult: true, clock: '12h' }, { data: ongoing },
    {}, { over: BEFORE }, { over: { budget_jpy: 0 } }, { totals: { status: 'loading' } }, { totals: { status: 'failed', tripId: 7 } },
    { over: { ...BEFORE, manual_rate: 0 } }, { endedTrips: { status: 'loading' } }, { endedTrips: { status: 'failed' } },
    { data: data({ events: [ev('a', '07:00')] }) }, { data: data({ events: [ev('a', '2026-12-09T10:00')] }) },
    { data: data({ events: [ev('a', '11:00')], reminders: [onEvent('r', 'a', 60)] }) },
    { data: data({ listItems: [item('p1', 'packing', { checked: true })] }) },
    { data: data({ listItems: [item('p1', 'packing', { checked: true })] }), over: BEFORE },
    { data: data({ listItems: [item('p1', 'packing', { phase: null })] }), over: BEFORE },
  ];
}

/** 出来た物の中の、画面に出る文（行き先・id は除く） */
function texts(value, key = '') {
  if (typeof value === 'string') return ['href', 'departureHref', 'id', 'key', 'icon', 'tone', 'kind', 'mapUrl'].includes(key) ? [] : [[key, value]];
  if (value === null || typeof value !== 'object' || key === 'href' || key === 'departureHref') return [];
  return Object.entries(value).flatMap(([k, v]) => texts(v, Array.isArray(value) ? key : k));
}

test('13 言語：使うキーがその言語の辞書に在り、空の文と {} の残った文が無い', () => {
  for (const lang of APP_LANGUAGES) {
    const real = createTranslator(DICTIONARIES, lang);
    const missing = new Set();
    const tr = (key, params) => {
      if (!Object.hasOwn(DICTIONARIES[lang], key)) missing.add(key);
      return real(key, params);
    };
    for (const o of fullStates()) {
      for (const [key, text] of texts(home({ ...o, lang, t: tr }))) {
        // 予定の題の無い行などは作らないので、出る文はどれも空でない
        assert.ok(text.trim() !== '' || key === 'sub', `${lang} ${key}: empty`);
        assert.ok(!/[{}]/.test(text), `${lang} ${key}: ${text}`);
      }
    }
    assert.deepEqual([...missing], [], lang);
  }
});
