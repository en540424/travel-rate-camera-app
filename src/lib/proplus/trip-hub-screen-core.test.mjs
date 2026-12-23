/**
 * PP-01 旅行ハブの画面の核（`trip-hub-screen-core.ts`）。値は本物の `trip-hub-core.ts`、文は本物の日本語の辞書。期待はこの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const { buildTripHubScreen } = await import('./trip-hub-screen-core.ts');
const { buildTripHubBase, buildTripHubPlus } = await import('./trip-hub-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { parseRouteTripId } = await import('./opened-trip-core.ts');
const { continuingUntil, formatEventTimeLocal } = await import('../../utils/locale-date-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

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
const TOTALS = { purchasedCount: 2, candidateCount: 3, purchasedTotalJpy: 1200, candidateTotalJpy: 800 };
const ev = (id, start, over = {}) => ({
  id, tripId: 7, kind: 'sightseeing', title: `予定${id}`, placeId: null, memo: '', startsLocal: start.includes('T') ? start : `${TODAY}T${start}`,
  endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, ...meta, ...over,
});
const item = (id, listKind, over = {}) => ({
  id, listKind, tripId: 7, title: id, quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '',
  sortKey: 1, sourceItemId: null, ...meta, ...over,
});
const reminder = (id, atLocal) => ({
  id, tripId: 7, target: { type: 'none' }, title: `通知${id}`, trigger: { kind: 'absolute', atLocal, tz: 'Asia/Tokyo' }, enabled: true, doneAt: null, ...meta,
});
const data = (over = {}) => ({ ...EMPTY_PROPLUS_STATE_V2, ...over });

/** 画面の入力を、本物の核で組んで画面の核へ渡す */
function screen(o = {}) {
  const access = o.access ?? 'full';
  const state = o.data ?? data();
  const tripId = 'tripId' in o ? o.tripId : 7;
  const trip = o.trip ?? { status: 'ready', tripId, row: o.row === undefined ? row(o.over) : o.row };
  const base = buildTripHubBase({
    tripId, trip, totals: o.totals ?? { status: 'ready', tripId, totals: TOTALS }, activeTripId: 'activeTripId' in o ? o.activeTripId : 7,
    recordable: o.recordable ?? true, today: TODAY, now: NOW, staleConfirmed: false,
  });
  const plus = buildTripHubPlus({
    access, loadStatus: o.loadStatus ?? { status: 'ok' }, deleteIncomplete: o.deleteIncomplete ?? false, saveUnknown: o.saveUnknown ?? false, state, tripId, trip,
    today: { date: TODAY, tz: 'Asia/Tokyo' }, now: NOW, endedTrips: o.endedTrips ?? { status: 'ready', ids: new Set() },
  });
  return buildTripHubScreen({
    route: parseRouteTripId(o.route), base, plus, access, activeTripId: 'activeTripId' in o ? o.activeTripId : 7, data: state,
    introHidden: o.introHidden ?? false, deviceTz: 'Asia/Tokyo', t,
    eventTime: (e) => formatEventTimeLocal(e, t, '24h', 'ja'), untilText: (e, date) => continuingUntil(e, date, t, '24h', 'ja'),
    rateLabels: { noConversion: '変換なし', rateUnset: 'レート未設定' },
  });
}
const kinds = (s) => s.sections.map((x) => x.kind);
const part = (s, kind) => s.sections.find((x) => x.kind === kind);
const head = (s) => part(s, 'head');
const rows = (s) => part(s, 'rows').rows;
const keys = (s) => rows(s).map((r) => r.key);
const rowOf = (s, key) => rows(s).find((r) => r.key === key);
const allText = (s) => JSON.stringify(s);
const scheduleAt = (params) => ({ pathname: '/proplus/schedule', params });

const FULL_ROWS = ['schedule', 'reminders', 'lists', 'shopping', 'notes', 'attachments', 'map', 'records'];

test('旅行中：部分の並び・頭（印・期間と通貨・編集・切り替え）・行の並び', () => {
  const s = screen({ data: data({ events: [ev('a', '13:00')] }) });
  assert.equal(s.kind, 'trip');
  assert.deepEqual(kinds(s), ['head', 'today', 'money', 'rows']);
  const h = head(s);
  assert.equal(h.name, 'バンコク');
  assert.deepEqual(h.badge, { text: '使用中', live: true });
  assert.match(h.meta, /THB → JPY/);
  assert.match(h.meta, /12\/7|12月7日/);
  assert.deepEqual(h.edit, { label: '旅行を編集', href: { pathname: '/trip-edit', params: { id: '7' } } });
  assert.equal(h.canSwitch, true);
  assert.deepEqual(keys(s), FULL_ROWS);
  assert.deepEqual(rowOf(s, 'records').href, { pathname: '/trip-records', params: { id: '7' } });
  assert.deepEqual(rowOf(s, 'lists').href, { pathname: '/proplus/lists', params: { tripId: '7', kind: 'packing', scope: 'trip' } });
});

test('切り替え：経路の引数で開いた時・使用中でない旅行には出さない。印は使用中でも終了でもなければ無し', () => {
  assert.equal(head(screen({ route: '7' })).canSwitch, false);
  const other = head(screen({ activeTripId: 9, route: '7' }));
  assert.equal(other.canSwitch, false);
  assert.equal(other.badge, null);
});

test('次の予定：今日の時刻・題・行き先（その予定を目立たせる。tripId は使用中と違う時だけ）。別の日は日付', () => {
  const s = screen({ data: data({ events: [ev('a', '13:00', { endsLocal: `${TODAY}T14:00` })] }) });
  const hero = head(s).hero;
  assert.equal(hero.kind, 'next');
  assert.equal(hero.label, '次の予定 今日');
  assert.equal(hero.time, '13:00');
  assert.equal(hero.title, '予定a');
  assert.match(hero.sub, /14:00まで/);
  assert.deepEqual(hero.href, scheduleAt({ date: TODAY, event: 'a' }));
  const later = head(screen({ activeTripId: 9, data: data({ events: [ev('b', '2026-12-09T10:00')] }) })).hero;
  assert.equal(later.label, '次の予定 12月9日（水）');
  assert.deepEqual(later.href, scheduleAt({ date: '2026-12-09', event: 'b', tripId: '7' }));
});

test('予定が 0 件は「まだありません」。予定はあるが次が無い時は「これからの予定はありません」（「まだありません」と言わない）', () => {
  const none = head(screen()).hero;
  assert.equal(none.kind, 'noEvents');
  assert.equal(none.title, '予定はまだありません');
  assert.deepEqual(none.button, { label: '旅行の予定を開く', href: scheduleAt({ tripId: '7' }) });
  const past = screen({ data: data({ events: [ev('a', '08:00')] }) });
  assert.equal(head(past).hero.kind, 'noUpcoming');
  assert.equal(head(past).hero.title, 'これからの予定はありません');
  assert.equal(head(past).hero.body, null);
  assert.ok(!allText(past).includes('まだありません'));
});

test('次に鳴るリマインダー：ready は 1 行でリマインダーの画面へ・無ければ出さない・読めない時はその文', () => {
  const state = data({ reminders: [reminder('r', `${TODAY}T18:00`)] });
  const line = head(screen({ data: state })).hero.reminder;
  assert.match(line.text, /次に鳴る：通知r.*18:00/);
  assert.deepEqual(line.href, { pathname: '/proplus/reminders', params: { tripId: '7' } });
  assert.equal(head(screen()).hero.reminder, null);
  assert.equal(head(screen({ data: state, access: 'read_only' })).hero.reminder, null);
  assert.deepEqual(head(screen({ data: state, endedTrips: { status: 'failed' } })).hero.reminder, { text: 'リマインダーを読めませんでした', href: null });
  assert.deepEqual(head(screen({ data: state, endedTrips: { status: 'loading' } })).hero.reminder, { text: '読み込み中…', href: null });
});

test('今日の欄：続いている予定・終日・次の予定から 3 件まで・件数の行は「その旅行のその日」', () => {
  const events = [
    ev('cont', '2026-12-07T22:00', { endsLocal: `${TODAY}T11:00` }), ev('all', TODAY, { startsLocal: TODAY, allDay: true }),
    ev('past', '08:00'), ev('a', '10:00'), ev('b', '11:00'), ev('c', '12:00'), ev('d', '13:00'),
  ];
  const s = screen({ data: data({ events }) });
  const today = part(s, 'today');
  assert.equal(today.heading, '今日 12月8日（火）');
  assert.deepEqual(today.rows.map((r) => r.id), ['cont', 'all', 'a', 'b', 'c']);
  assert.equal(today.count.label, '今日の予定 6件');
  assert.deepEqual(today.count.href, scheduleAt({ date: TODAY, tripId: '7' }));
  assert.deepEqual(today.rows[2].href, scheduleAt({ date: TODAY, event: 'a' }));
});

test('今日の欄：旅行中は予定が無くても出す。旅行前後は今日の予定・続いている予定がある時だけ。次の予定が今日に無ければ時刻の行は無い', () => {
  assert.equal(part(screen(), 'today').count.label, '今日の予定 0件');
  const before = { started_at: '2026-12-20', ended_at: '2026-12-22' };
  assert.equal(part(screen({ over: before }), 'today'), undefined);
  assert.ok(part(screen({ over: before, data: data({ events: [ev('a', '13:00')] }) }), 'today'));
  assert.ok(part(screen({ over: before, data: data({ events: [ev('c', '2026-12-07T22:00', { endsLocal: `${TODAY}T11:00` })] }) }), 'today'));
  const gone = part(screen({ data: data({ events: [ev('past', '08:00'), ev('later', '2026-12-09T10:00')] }) }), 'today');
  assert.deepEqual(gone.rows, []);
});

test('重なり：連泊とその間の予定の組は印を付けない。ほかの重なりは付ける', () => {
  const hotel = ev('h', '10:00', { kind: 'lodging', endsLocal: '2026-12-10T10:00' });
  const s = screen({ data: data({ events: [hotel, ev('a', '13:00', { endsLocal: `${TODAY}T14:00` })] }) });
  assert.ok(!allText(s).includes('時間が重なっています'));
  const two = screen({ data: data({ events: [ev('a', '13:00', { endsLocal: `${TODAY}T14:00` }), ev('b', '13:30', { endsLocal: `${TODAY}T15:00` })] }) });
  assert.deepEqual(part(two, 'today').rows.map((r) => r.sub.includes('時間が重なっています')), [true, true]);
  assert.ok(head(two).hero.sub.includes('時間が重なっています'));
});

test('持ち物（出発前）：旅行前で出発前の持ち物がある時だけ。棒の割合と行き先', () => {
  const before = { started_at: '2026-12-20', ended_at: '2026-12-22' };
  const items = [item('p1', 'packing', { phase: 'before_departure', checked: true }), item('p2', 'packing', { phase: 'before_departure' }), item('p3', 'packing', { phase: 'before_return' })];
  const s = screen({ over: before, data: data({ listItems: items }) });
  assert.deepEqual(kinds(s), ['head', 'packing', 'money', 'rows']);
  const p = part(s, 'packing');
  assert.equal(p.text, '出発前 1/2件チェック済み');
  assert.equal(p.ratio, 0.5);
  assert.deepEqual(p.href, { pathname: '/proplus/lists', params: { tripId: '7', kind: 'packing', scope: 'trip' } });
  assert.equal(part(screen({ data: data({ listItems: items }) }), 'packing'), undefined);
  assert.equal(part(screen({ over: before, data: data({ listItems: [items[2]] }) }), 'packing'), undefined);
  assert.equal(part(screen({ over: before, data: data({ listItems: items }), access: 'upsell' }), 'packing'), undefined);
});

test('買い物：この旅行と日常の数を足さない。日常の登録が無ければ日常を出さない', () => {
  const items = [1, 2, 3].map((n) => item(`t${n}`, 'shopping')).concat([item('d1', 'shopping', { tripId: null }), item('d2', 'shopping', { tripId: null })]);
  const s = rowOf(screen({ data: data({ listItems: items }) }), 'shopping');
  assert.equal(s.value, 'この旅行 未購入3');
  assert.equal(s.sub, '日常 未購入2');
  assert.equal(rowOf(screen({ data: data({ listItems: items.slice(0, 3) }) }), 'shopping').sub, null);
  const done = [item('d1', 'shopping', { tripId: null, checked: true })];
  assert.equal(rowOf(screen({ data: data({ listItems: done }) }), 'shopping').sub, '日常 未購入0');
});

test('件数の行の値', () => {
  const state = data({
    events: [ev('a', '13:00')], reminders: [reminder('r', `${TODAY}T18:00`)],
    listItems: [item('p', 'packing', { checked: true }), item('q', 'packing')],
    places: [{ id: 'pl', tripId: 7, name: '寺', ...meta }],
    attachments: [{ id: 'x', tripId: 7, kind: 'image', ...meta }, { id: 'y', tripId: 7, kind: 'url', ...meta }],
  });
  const s = screen({ data: state });
  assert.deepEqual(rows(s).map((r) => r.value), ['1件', '1件', '1/2件チェック済み', 'この旅行 未購入0', '0件', '2件', '1か所', '候補3・購入2']);
  assert.equal(rowOf(screen(), 'lists').value, '0件');
});

test('お金：残り予算と予算・候補と購入済み・レートと出所。予算が未設定なら予算の行を出さない', () => {
  const m = part(screen(), 'money');
  assert.deepEqual(m.budget, { label: '残り予算', value: '¥48,800（予算 ¥50,000）' });
  assert.equal(m.records.candidate.label, '候補 3');
  assert.equal(m.records.purchased.value, '¥1,200');
  assert.deepEqual(m.rate, ['1 THB = ¥4.5', '手動']);
  assert.equal(part(screen({ over: { budget_jpy: 0 } }), 'money').budget, null);
  assert.deepEqual(part(screen({ over: { manual_rate: 0 } }), 'money').rate, ['レート未設定']);
});

test('お金：自動のレートは日付と出所。古くて使えない値は理由を添える', () => {
  const auto = { rate_mode: 'auto', manual_rate: 0, auto_rate: 4.4, auto_rate_local: 'THB', auto_rate_home: 'JPY', auto_rate_date: '2026-12-08', auto_rate_provider: 'ecb', auto_rate_fetched_at: '2026-12-07T23:00:00.000Z' };
  const fresh = part(screen({ over: auto }), 'money').rate;
  assert.equal(fresh.length, 2);
  assert.match(fresh[1], /自動取得（欧州中央銀行・2026-12-08）/);
  const old = part(screen({ over: { ...auto, auto_rate_date: '2026-11-01', auto_rate_fetched_at: '2026-11-01T00:00:00.000Z' } }), 'money').rate;
  assert.equal(old[2], '古すぎるため使えません');
  // 終了した旅行は古さの印を付けない（レートと出所の 2 行だけ）
  for (const date of ['2026-11-28', '2026-11-01']) {
    const ended = part(screen({ over: { ...auto, archived_at: STAMP, auto_rate_date: date, auto_rate_fetched_at: `${date}T00:00:00.000Z` } }), 'money').rate;
    assert.deepEqual(ended, ['1 THB = ¥4.40', `自動取得（欧州中央銀行・${date}）`]);
  }
});

test('読み込み中・失敗を 0 件や 0 円に見せない', () => {
  for (const [totals, word] of [[{ status: 'loading' }, '読み込み中…'], [{ status: 'failed', tripId: 7 }, '読めませんでした']]) {
    for (const access of ['full', 'upsell']) {
      const s = screen({ totals, access });
      const m = part(s, 'money');
      assert.equal(m.budget.value, word);
      assert.deepEqual(m.records, { kind: 'note', text: word });
      assert.equal(rowOf(s, 'records').value, word);
      if (access === 'upsell') assert.deepEqual([head(s).hero.value, head(s).hero.big], [word, false]);
      assert.ok(!allText(s).includes('¥0'));
      assert.ok(!allText(s).includes('候補0'));
    }
    const ended = head(screen({ totals, over: { archived_at: STAMP } })).hero;
    assert.deepEqual([ended.value, ended.big], [word, false]);
  }
  const loading = screen({ loadStatus: { status: 'loading' } });
  assert.deepEqual(kinds(loading), ['head', 'money', 'rows']);
  assert.deepEqual(head(loading).hero, { kind: 'loading', text: '読み込み中…' });
  assert.equal(part(loading, 'rows').loading, '読み込み中…');
  assert.deepEqual(keys(loading), ['records']);
  assert.ok(!allText(loading).includes('まだありません'));
});

test('旅行の読み込み中・失敗・消えた・形の違う引数', () => {
  assert.deepEqual(screen({ trip: { status: 'loading' } }), { kind: 'loading', text: '読み込み中…' });
  assert.deepEqual(screen({ trip: { status: 'failed', tripId: 7 } }), { kind: 'failed', text: '読めませんでした', retry: 'やり直し' });
  const missing = { kind: 'notFound', text: '旅行が見つかりません。' };
  assert.deepEqual(screen({ row: null }), missing);
  // 形の違う引数は、旅行が読めていても使わない
  assert.deepEqual(screen({ route: 'abc' }), missing);
  assert.deepEqual(screen({ route: '0', tripId: null, trip: { status: 'idle' } }), missing);
});

test('終了した旅行：購入済みが主役（押すと旅行の記録）・編集は「旅行の編集・再開」（閲覧のみなら出さない）・今日も持ち物も出さない', () => {
  const state = data({ events: [ev('a', '13:00')] });
  const s = screen({ over: { archived_at: STAMP }, data: state });
  assert.deepEqual(kinds(s), ['head', 'money', 'rows']);
  const h = head(s);
  assert.deepEqual(h.badge, { text: '終了', live: false });
  assert.deepEqual(h.edit, { label: '旅行の編集・再開', href: { pathname: '/trip-edit', params: { id: '7' } } });
  assert.equal(head(screen({ over: { archived_at: STAMP }, recordable: false })).edit, null);
  assert.deepEqual(h.hero, { kind: 'money', label: '購入済み', value: '¥1,200', big: true, sub: '残り ¥48,800', href: { pathname: '/trip-records', params: { id: '7' } } });
});

test('閲覧のみ：説明を出し、編集を出さない', () => {
  const s = screen({ recordable: false });
  assert.deepEqual(kinds(s).slice(0, 3), ['head', 'readOnly', 'today']);
  assert.equal(part(s, 'readOnly').text, t('itemDetail.readOnlyNote'));
  assert.equal(head(s).edit, null);
});

test('無料・Pro（upsell）：お金の主役・紹介 1 行・行は旅行の記録だけ。閉じたら出さない', () => {
  const s = screen({ access: 'upsell', data: data({ events: [ev('a', '13:00')] }) });
  assert.deepEqual(kinds(s), ['head', 'money', 'intro', 'rows']);
  assert.deepEqual(head(s).hero, { kind: 'money', label: '残り予算', value: '¥48,800', big: true, sub: '予算 ¥50,000', href: null });
  assert.equal(part(s, 'intro').href, '/proplus/plans');
  assert.deepEqual(keys(s), ['records']);
  assert.ok(!allText(s).includes('予定a'));
  assert.equal(part(screen({ access: 'upsell', introHidden: true }), 'intro'), undefined);
  assert.equal(part(screen(), 'intro'), undefined);
  // 予算が未設定なら購入済み
  assert.equal(head(screen({ access: 'upsell', over: { budget_jpy: 0 } })).hero.label, '購入済み');
});

test('blocked：知らせて、お金などの全プランの部分は出す', () => {
  const s = screen({ loadStatus: { status: 'blocked', reason: 'newer_version' } });
  assert.equal(s.blocked, 'newer_version');
  assert.deepEqual(kinds(s), ['head', 'money', 'rows']);
  assert.equal(part(s, 'money').budget.value, '¥48,800（予算 ¥50,000）');
  assert.equal(head(s).hero.label, '残り予算');
  assert.deepEqual(keys(s), ['records']);
  assert.equal(screen().blocked, null);
});

test('blocked：削除の途中は、メモなどの画面と同じ理由の語（内部の名前を画面に出さない）', () => {
  const s = screen({ deleteIncomplete: true });
  assert.equal(s.blocked, 'read_error');
  assert.equal(part(s, 'money').budget.value, '¥48,800（予算 ¥50,000）');
});

test('保存の結果が分からない時は今の文', () => {
  assert.equal(screen({ saveUnknown: true }).saveUnknown, t('proplus.notes.saveUnknown'));
  assert.equal(screen().saveUnknown, null);
});

test('使用中の旅行が無い：日常の買い物の数の 1 行（登録がある時だけ）', () => {
  const none = { tripId: null, trip: { status: 'idle' }, activeTripId: null };
  assert.deepEqual(screen(none), { kind: 'noTrip', blocked: null, saveUnknown: null, daily: null });
  const s = screen({ ...none, data: data({ listItems: [item('d', 'shopping', { tripId: null })] }) });
  assert.equal(s.daily.value, '日常 未購入1');
  assert.deepEqual(s.daily.href, { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } });
});

test('お金：国内の旅行・自動の値がまだ無い旅行・手動の文は辞書にある文', () => {
  const home = part(screen({ over: { base_currency: 'JPY' } }), 'money').rate;
  assert.deepEqual(home, ['国内']);
  assert.match(head(screen({ over: { base_currency: 'JPY' } })).meta, /国内$/);
  assert.deepEqual(part(screen({ over: { rate_mode: 'auto', manual_rate: 0 } }), 'money').rate, ['自動取得のレートがまだありません']);
  // 画面に出る文に、辞書のキーがそのまま残らない
  for (const s of [screen(), screen({ over: { rate_mode: 'auto' } }), screen({ access: 'upsell' })]) assert.ok(!/"(fx|proplus|trip|converter|record)\.[a-z]/i.test(allText(s).replace(/"(kind|key|id|pathname)":"[^"]*"/g, '')));
});
