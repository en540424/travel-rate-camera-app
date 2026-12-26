/**
 * UX-02 U8a：旅行タブに出すしおりの部分を決める核（`trip-tab-hub-core.ts`）。入力は本物の `buildTripHubBase`・`buildTripHubPlus`・`buildTripHubScreen` の出来た物。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const { buildTripTabHub } = await import('./trip-tab-hub-core.ts');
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
    recordable: o.recordable ?? true, today: TODAY, now: o.now ?? NOW, staleConfirmed: o.staleConfirmed ?? false,
  });
  const plus = buildTripHubPlus({
    access, loadStatus: o.loadStatus ?? { status: 'ok' }, deleteIncomplete: o.deleteIncomplete ?? false, saveUnknown: o.saveUnknown ?? false, state, tripId, trip,
    today: { date: TODAY, tz: 'Asia/Tokyo' }, now: o.now ?? NOW, endedTrips: o.endedTrips ?? { status: 'ready', ids: new Set() },
  });
  return buildTripHubScreen({
    route: parseRouteTripId(o.route), base, plus, access, activeTripId: 'activeTripId' in o ? o.activeTripId : 7, data: state,
    introHidden: o.introHidden ?? false, deviceTz: 'Asia/Tokyo', t,
    eventTime: (e) => formatEventTimeLocal(e, t, '24h', 'ja'), untilText: (e, date) => continuingUntil(e, date, t, '24h', 'ja'),
    rateLabels: { noConversion: '変換なし', rateUnset: 'レート未設定' },
  });
}
const ACCESSES = ['hidden', 'upsell', 'read_only', 'full'];
const CAN_VIEW = ['read_only', 'full'];
const tab = (o = {}) => buildTripTabHub(screen(o), o.access ?? 'full');
const kinds = (s) => s.sections.map((x) => x.kind);

/** しおりの画面が出す物が、そろって在る形（旅行中・予定・持ち物・メモ） */
const BUSY = data({ events: [ev('a', '13:00')], listItems: [item('p', 'packing', { phase: 'before_departure' })], reminders: [reminder('r', `${TODAY}T23:00`)] });
const BEFORE = { over: { started_at: '2026-12-20', ended_at: '2026-12-22' }, data: BUSY };

test('名前・期間・編集・切り替え・お金・見るだけの文は出さない。大きい 1 枚・今日・持ち物・紹介・行は、しおりと同じ値', () => {
  for (const access of ACCESSES) {
    for (const o of [{ data: BUSY }, BEFORE, { recordable: false, data: BUSY }, {}]) {
      const source = screen({ ...o, access });
      const s = buildTripTabHub(source, access);
      assert.equal(s.kind, 'trip', access);
      assert.equal(s.tripId, 7);
      assert.deepEqual([s.accessNotice, s.blocked, s.saveUnknown], [source.accessNotice, source.blocked, source.saveUnknown], access);
      const head = source.sections.find((x) => x.kind === 'head');
      // お金の形の大きい 1 枚は出さない（残り予算とレートはカードに在る）
      assert.deepEqual(s.hero, head.hero.kind === 'money' ? null : head.hero, access);
      assert.ok(kinds(s).every((k) => ['today', 'packing', 'intro', 'rows'].includes(k)), `${access}: ${kinds(s)}`);
      for (const kind of ['today', 'packing', 'intro']) {
        assert.deepEqual(s.sections.find((x) => x.kind === kind), source.sections.find((x) => x.kind === kind), `${access} ${kind}`);
      }
      const rows = source.sections.find((x) => x.kind === 'rows');
      const kept = rows.rows.filter((r) => r.key !== 'records');
      assert.ok(rows.rows.length > kept.length, '元には「旅行の記録」の行が在る（空の物を見ていない）');
      assert.deepEqual(s.sections.find((x) => x.kind === 'rows'), kept.length === 0 ? undefined : { ...rows, rows: kept }, access);
    }
  }
});

test('権利ごとの形：Pro+ は次の予定と 7 つの行、見るだけは同じ行、無料・Pro は紹介だけ（行の節は無し）', () => {
  const full = tab({ data: BUSY });
  assert.equal(full.hero.kind, 'next');
  assert.deepEqual(kinds(full), ['today', 'rows']);
  assert.deepEqual(full.sections.at(-1).rows.map((r) => r.key), ['schedule', 'reminders', 'lists', 'shopping', 'notes', 'attachments', 'map']);
  assert.deepEqual(kinds(tab({ ...BEFORE })), ['today', 'packing', 'rows']);
  const readOnly = tab({ access: 'read_only', data: BUSY });
  assert.equal(readOnly.accessNotice, true);
  assert.equal(readOnly.sections.at(-1).rows.length, 7);
  const upsell = tab({ access: 'upsell' });
  assert.deepEqual([upsell.hero, kinds(upsell), upsell.accessNotice], [null, ['intro'], false]);
  assert.deepEqual(kinds(tab({ access: 'upsell', introHidden: true })), []);
  assert.deepEqual(kinds(tab({ access: 'hidden' })), []);
});

test('予定が無い・読み込み中の大きい 1 枚は出す', () => {
  assert.equal(tab().hero.kind, 'noEvents');
  const loading = tab({ loadStatus: { status: 'loading' } });
  assert.equal(loading.hero.kind, 'loading');
  assert.deepEqual(kinds(loading), [], 'Pro+ の行がまだ無く、残るのは「旅行の記録」だけだった節は出さない');
});

test('読めない保存・保存の結果が不明は、そのまま渡す', () => {
  assert.equal(tab({ loadStatus: { status: 'blocked', reason: 'newer_version' } }).blocked, 'newer_version');
  assert.equal(tab({ saveUnknown: true }).saveUnknown, t('proplus.notes.saveUnknown'));
});

test('旅行なし：日常の買い物の行だけ（案内はカードに在る）', () => {
  const daily = data({ listItems: [item('d', 'shopping', { tripId: null })] });
  for (const access of ACCESSES) {
    const o = { access, tripId: null, activeTripId: null, data: daily };
    const source = screen(o);
    assert.equal(source.kind, 'noTrip');
    assert.deepEqual(tab(o), source, access);
  }
  assert.equal(tab({ tripId: null, activeTripId: null, data: daily }).daily.key, 'daily');
});

test('読み込み中・読めない：Pro+ と見るだけだけに出す。無料・Pro には何も出さない', () => {
  for (const access of ACCESSES) {
    const view = CAN_VIEW.includes(access);
    assert.deepEqual(tab({ access, trip: { status: 'loading' } }), view ? { kind: 'loading', text: t('proplus.ui.loading') } : { kind: 'none' }, access);
    assert.deepEqual(tab({ access, trip: { status: 'failed', tripId: 7 } }), view ? { kind: 'failed', text: t('tripCsvExport.failed'), retry: t('tripCsvExport.retry') } : { kind: 'none' }, access);
  }
});

test('見つからない旅行（消した直後）：何も出さない', () => {
  for (const access of ACCESSES) {
    const o = { access, row: null };
    assert.equal(screen(o).kind, 'notFound');
    assert.deepEqual(tab(o), { kind: 'none' }, access);
  }
});

test('U8b：Pro+ の保存が読み込み中でも、無料・Pro には大きい 1 枚の「読み込み中」を出さない（紹介だけ）', () => {
  const s = tab({ access: 'upsell', loadStatus: { status: 'loading' } });
  assert.deepEqual([s.kind, s.hero, kinds(s)], ['trip', null, []]);
});

// H-X87（UX-02 U9b で Pro+ のホームの試験から引き継いだ）：行の件数は、行を押した先に出る物（使用中の旅行の物）
test('旅行タブの行の件数は、使用中の旅行の物だけ（ほかの旅行・日常の買い物・消した物は数えない）', () => {
  const many = (tripId, n, make) => Array.from({ length: n }, (_, i) => make(`${tripId}-${i}`, tripId));
  const events = (tripId, n) => many(tripId, n, (id) => ev(id, '13:00', { tripId }));
  const notes = (tripId, n) => many(tripId, n, (id) => ({ id, tripId, title: id, body: '', pinned: false, placeId: null, eventId: null, ...meta }));
  const lists = (tripId, kind, n) => many(tripId, n, (id) => item(`${kind}-${id}`, kind, { tripId, phase: kind === 'packing' ? 'before_departure' : null }));
  const reminders = (tripId, n) => many(tripId, n, (id) => ({ ...reminder(id, `${TODAY}T23:00`), tripId }));
  const attachments = (tripId, n) => many(tripId, n, (id) => ({ id, tripId, kind: 'url', ...meta }));
  const places = (tripId, n) => many(tripId, n, (id) => ({ id, tripId, name: id, ...meta }));
  const counted = (mine) => data({
    places: [...places(7, mine[0]), ...places(8, 10), ...places(null, 1)],
    events: [...events(7, mine[1]), ...events(8, 10), ev('gone', '13:00', { deletedAt: STAMP })],
    notes: [...notes(7, mine[2]), ...notes(8, 10)],
    listItems: [...lists(7, 'packing', mine[3]), ...lists(7, 'shopping', mine[4]), ...lists(8, 'packing', 10), ...lists(null, 'shopping', 10)],
    reminders: [...reminders(7, mine[5]), ...reminders(8, 10)],
    attachments: [...attachments(7, mine[6]), ...attachments(8, 10)],
  });
  const values = (state) => Object.fromEntries(tab({ data: state }).sections.find((s) => s.kind === 'rows').rows.map((r) => [r.key, r.value]));
  for (const [place, event, note, packing, shopping, reminderCount, attachment] of [[1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0]]) {
    assert.deepEqual(values(counted([place, event, note, packing, shopping, reminderCount, attachment])), {
      schedule: t('proplus.home.eventCount', { count: event }),
      reminders: t('proplus.reminders.home.count', { count: reminderCount }),
      lists: packing > 0 ? t('proplus.lists.progress', { checked: 0, total: packing }) : t('proplus.lists.home.count', { count: 0 }),
      shopping: t('proplus.hub.shoppingTrip', { count: shopping }),
      notes: t('proplus.notes.home.count', { count: note }),
      attachments: t('proplus.attachments.home.count', { count: attachment }),
      map: t('proplus.home.placeCount', { count: place }),
    });
  }
});
