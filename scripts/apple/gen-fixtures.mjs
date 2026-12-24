/**
 * Swift の XCTest が読む見本（`apple-shared/fixtures/*.json`）を、本物の TS の関数から作る（AW-10・pp12-16 §6-1）。
 *   node scripts/apple/gen-fixtures.mjs
 * 中身は架空。時刻は固定。形は端末が書くのと同じ（`JSON.stringify` の空白なし・末尾の改行なし）。
 * 例外は `widget-newer-version`・`widget-unknown-field`・`widget-broken`・`widget-no-fraction`：TS は版 1・小数のある時刻しか作らないので、本物の出力を書き換えて作る。
 * `cases.json` の期待する状態は、人が手で書いた物（生成した値ではない）。
 */
import { APP_LANGUAGES, DICTIONARIES, isMain, writeOutputs } from './strings-lib.mjs';

const { translate } = await import('../../src/i18n/i18n-core.ts');
const P = await import('../../src/lib/proplus/apple-projection-core.ts');
const { buildAppleLabels } = await import('../../src/lib/proplus/apple-labels-core.ts');
const { applyWatchOps } = await import('../../src/lib/proplus/proplus-watch-ops-core.ts');
const { formatEventTime } = await import('../../src/lib/proplus/trip-events-core.ts');
const { formatDayLabel } = await import('../../src/lib/proplus/schedule-nav-core.ts');
const { APPLE_COMPANION } = await import('../../src/config/apple-companion.ts');

export const FIXTURES_DIR = 'apple-shared/fixtures';
export const NOW = '2026-12-20T07:00:00.000Z';
const TZ = 'Europe/Paris';
const TRIP = { id: 12, name: 'パリ 2026冬', startDate: '2026-12-18', endDate: '2026-12-23' };
const stamp = '2026-12-01T00:00:00.000Z';
const row = { createdAt: stamp, updatedAt: stamp, deletedAt: null };

const event = (i, o = {}) => ({
  id: `e${i}`, tripId: TRIP.id, kind: 'other', title: `予定 ${i}`, startsLocal: '2026-12-20T09:30', endsLocal: null, tz: TZ, allDay: false, placeId: null, memo: '', ...row, ...o,
});
const item = (i, kind, o = {}) => ({
  id: `${kind[0]}${i}`, listKind: kind, tripId: kind === 'packing' ? TRIP.id : null, title: `${kind} ${i}`, quantity: null, category: null,
  phase: kind === 'packing' ? 'before_departure' : null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: i, sourceItemId: null, ...row, ...o,
});
const reminder = (i, o = {}) => ({
  id: `r${i}`, tripId: TRIP.id, target: { type: 'none' }, title: `リマインダー ${i}`, trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: TZ }, enabled: true, doneAt: null, ...row, ...o,
});
const stateOf = (parts) => ({ version: 2, places: [], links: [], events: [], notes: [], listItems: [], reminders: [], attachments: [], ...parts });
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

const sample = () => stateOf({
  places: [{ id: 'pl1', name: 'ルーブル美術館', memo: '', lat: null, lng: null, applePlaceId: null, address: '', ...row }],
  events: [
    event(1, { title: 'ルーブル美術館', endsLocal: '2026-12-20T12:00', placeId: 'pl1', memo: '入口はピラミッド' }),
    event(2, { title: '夕食', startsLocal: '2026-12-20T19:00' }),
    event(3, { title: '移動日', startsLocal: '2026-12-21', allDay: true }),
  ],
  listItems: [
    item(1, 'packing', { title: '充電器', category: 'electronics' }), item(2, 'packing', { title: 'パスポート', checked: true }),
    item(1, 'shopping', { title: '水' }),
  ],
  reminders: [reminder(1, { title: '集合 ホテルのロビー', target: { type: 'event', eventId: 'e1' }, trigger: { kind: 'relative', offsetMinutes: 45 } })],
});
/** ウィジェットの件数の上限より 1 件ずつ多い（射影は上限ちょうどになる） */
const overWidget = () => stateOf({
  events: range(APPLE_COMPANION.widgetMaxEvents + 1).map((i) => event(i)),
  reminders: range(APPLE_COMPANION.widgetMaxReminders + 1).map((i) => reminder(i)),
  listItems: ['packing', 'shopping'].flatMap((k) => range(APPLE_COMPANION.widgetMaxListItems + 1).map((i) => item(i, k))),
});
/** Watch の件数の上限ちょうど（大きさの上限で削られる） */
const atWatch = () => stateOf({
  events: range(APPLE_COMPANION.watchMaxEvents).map((i) => event(i)),
  reminders: range(APPLE_COMPANION.watchMaxReminders).map((i) => reminder(i)),
  listItems: ['packing', 'shopping'].flatMap((k) => range(APPLE_COMPANION.watchMaxListItems).map((i) => item(i, k))),
});

/** 日付の変わり目：作った日（12-20）・2 日後・4 日後の予定と、別の時刻帯（東京）の予定 */
const laterDays = () => stateOf({
  events: [
    event(1, { startsLocal: '2026-12-20T19:00' }), event(2, { startsLocal: '2026-12-22T19:00' }), event(3, { startsLocal: '2026-12-23T09:00', tz: 'Asia/Tokyo' }),
    event(4, { startsLocal: '2026-12-24T19:00' }),
  ],
  reminders: [reminder(1), reminder(2, { trigger: { kind: 'absolute', atLocal: '2026-12-23T15:00', tz: TZ } })],
  listItems: [item(1, 'packing')],
});
/** 予定が 1 日 4 件 × 4 日（ウィジェットは 10 件まで：3 日目は途中で切れる） */
const crowded = () => stateOf({
  events: range(16).map((i) => event(i, { startsLocal: `2026-12-${20 + Math.floor((i - 1) / 4)}T${String(10 + ((i - 1) % 4) * 3).padStart(2, '0')}:00` })),
});
/** 上限の 10 件が近い日で埋まり、11 件目が期限の日より後（`trimmed.events` は false のまま） */
const farTail = () => stateOf({
  events: [...range(10).map((i) => event(i, { startsLocal: `2026-12-${i <= 5 ? 20 : 21}T${10 + ((i - 1) % 5) * 2}:00` })), event(11, { startsLocal: '2026-12-29T10:00' })],
});
/** パリの 0:30（12-21）に作った射影：時計が少し戻ると、作った日より前になる */
const MIDNIGHT = { now: new Date('2026-12-20T23:30:00.000Z') };
/** 夏時間の始まる日（パリは 2027-03-28。その日は 23 時間） */
const DST = { now: new Date('2027-03-27T07:00:00.000Z'), trip: { ...TRIP, startDate: '2027-03-27', endDate: '2027-03-30' } };
const dst = () => stateOf({
  events: [event(1, { startsLocal: '2027-03-27T19:00' }), event(2, { startsLocal: '2027-03-28T19:00' }), event(3, { startsLocal: '2027-03-29T00:30' })],
});
/** Watch の端の形：鳴る時刻の無い完了済みリマインダー（`fireAt`・`timeText` が null）・予定の日付と端末の日付が違う別の時刻帯の予定・Optional の欄 */
const edge = () => {
  const base = sample();
  return {
    ...base,
    events: [...base.events, event(4, { title: '東京の電話', startsLocal: '2026-12-21T05:00', tz: 'Asia/Tokyo' })],
    reminders: [...base.reminders, reminder(2, { trigger: { kind: 'relative', offsetMinutes: 30 }, doneAt: '2026-12-20T05:00:00.000Z' })],
  };
};

function input(lang, o = {}) {
  const t = (key, params) => translate(DICTIONARIES, lang, key, params);
  return {
    state: sample(), access: 'full', loadStatus: { status: 'ok' }, now: new Date(NOW), trip: TRIP, tz: TZ, entitlementExpiresAt: null, endedTripIds: new Set(),
    lang, variant: 'prod', labels: buildAppleLabels(t), formatEventTime: (e) => formatEventTime(e, t),
    categoryLabel: (key) => (key === 'electronics' ? t('proplus.lists.category.electronics') : key), formatDayLabel: (d) => formatDayLabel(d, t), ...o,
  };
}
function built(result) {
  if (!result.write) throw new Error(`見本が作れない: ${result.reason}`);
  return JSON.stringify(result.snapshot);
}

/** 操作の見本：反映できる・古い・対象が無い */
export const OPS = [
  { opId: '8F1C0000-0000-4000-8000-000000000001', kind: 'check_list_item', targetId: 'p1', at: '2026-12-20T06:50:00.000Z', deviceId: 'watch-3B2E0000-0000-4000-8000-000000000000' },
  { opId: '8F1C0000-0000-4000-8000-000000000002', kind: 'complete_reminder', targetId: 'r1', at: '2026-11-01T00:00:00.000Z', deviceId: 'watch-3B2E0000-0000-4000-8000-000000000000' },
  { opId: '8F1C0000-0000-4000-8000-000000000003', kind: 'uncheck_list_item', targetId: 'gone', at: '2026-12-20T06:52:00.000Z', deviceId: 'watch-3B2E0000-0000-4000-8000-000000000000' },
];

const languagesUsed = ['ja', 'en', 'th', 'zh-Hant'];

/** 人が決めた期待（XCTest が読む） */
const CASES = [
  { file: 'widget-full-ja', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-full-ja', kind: 'widget', now: '2026-12-20T08:30:00.000Z', state: 'full', nextEventId: 'e2' },
  { file: 'widget-full-ja', kind: 'widget', now: '2026-12-27T06:59:59.000Z', state: 'full', nextEventId: null },
  { file: 'widget-days-ja', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-crowded-ja', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-dst-ja', kind: 'widget', now: '2027-03-27T07:00:00.000Z', state: 'full', nextEventId: 'e1' },
  { file: 'widget-no-fraction', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-far-tail-ja', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-midnight-ja', kind: 'widget', now: '2026-12-20T23:30:00.000Z', state: 'full', nextEventId: null },
  { file: 'widget-no-trip-ja', kind: 'widget', now: NOW, state: 'full', nextEventId: null },
  // 時計が戻された（残りが 7 日と 1 時間を越える）
  { file: 'widget-full-ja', kind: 'widget', now: '2026-12-20T05:59:59.000Z', state: 'expired', nextEventId: null },
  { file: 'widget-full-ja', kind: 'widget', now: '2026-12-20T06:00:00.000Z', state: 'full', nextEventId: 'e1' },
  { file: 'watch-edge-ja', kind: 'watch', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-full-ja', kind: 'widget', now: '2026-12-27T07:00:00.000Z', state: 'expired', nextEventId: null },
  { file: 'widget-full-en', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-full-th', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-full-zh-Hant', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-empty-ja', kind: 'widget', now: NOW, state: 'full', nextEventId: null },
  { file: 'widget-upsell-en', kind: 'widget', now: NOW, state: 'upsell', nextEventId: null },
  { file: 'widget-read-only-de', kind: 'widget', now: NOW, state: 'readOnly', nextEventId: null },
  { file: 'widget-hidden-ja', kind: 'widget', now: NOW, state: 'hidden', nextEventId: null },
  { file: 'widget-count-limits-ja', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-unknown-field', kind: 'widget', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'widget-newer-version', kind: 'widget', now: NOW, state: 'newerVersion', nextEventId: null },
  { file: 'widget-broken', kind: 'widget', now: NOW, state: 'noSnapshot', nextEventId: null },
  { file: 'watch-full-ja', kind: 'watch', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'watch-full-en', kind: 'watch', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'watch-empty-ja', kind: 'watch', now: NOW, state: 'full', nextEventId: null },
  { file: 'watch-read-only-ja', kind: 'watch', now: NOW, state: 'readOnly', nextEventId: null },
  { file: 'watch-count-limits-ja', kind: 'watch', now: NOW, state: 'full', nextEventId: 'e1' },
  { file: 'watch-ack-ja', kind: 'watch', now: NOW, state: 'full', nextEventId: 'e1' },
];

/** リポジトリからの相対パス → 中身 */
export function buildFixtures() {
  for (const lang of languagesUsed) if (!APP_LANGUAGES.includes(lang)) throw new Error(lang);
  const widget = (lang, o) => built(P.buildAppleWidgetSnapshot(input(lang, o)));
  const watch = (lang, o) => built(P.buildWatchContext(input(lang, o)));
  const full = widget('ja');
  const newer = JSON.parse(full);
  const applied = applyWatchOps(sample(), OPS, 'full', NOW);
  const files = {
    ...Object.fromEntries(languagesUsed.map((l) => [`widget-full-${l}`, l === 'ja' ? full : widget(l)])),
    'widget-empty-ja': widget('ja', { loadStatus: { status: 'empty' } }),
    'widget-upsell-en': widget('en', { access: 'upsell' }),
    'widget-read-only-de': widget('de', { access: 'read_only' }),
    'widget-hidden-ja': widget('ja', { access: 'hidden' }),
    'widget-count-limits-ja': widget('ja', { state: overWidget() }),
    'widget-unknown-field': JSON.stringify({ ...JSON.parse(full), addedLater: { any: true } }),
    'widget-newer-version': JSON.stringify({ ...newer, version: 2, events: 'changed shape' }),
    'widget-broken': full.slice(0, Math.floor(full.length / 2)),
    'widget-no-fraction': full.replace(/(T\d{2}:\d{2}:\d{2})\.000Z/g, '$1Z'),
    'widget-days-ja': widget('ja', { state: laterDays() }),
    'widget-crowded-ja': widget('ja', { state: crowded() }),
    'widget-dst-ja': widget('ja', { ...DST, state: dst() }),
    'widget-far-tail-ja': widget('ja', { state: farTail() }),
    'widget-midnight-ja': widget('ja', MIDNIGHT),
    'widget-no-trip-ja': widget('ja', { trip: null }),
    'watch-edge-ja': watch('ja', { state: edge() }),
    'watch-full-ja': watch('ja'),
    'watch-full-en': watch('en'),
    'watch-empty-ja': watch('ja', { loadStatus: { status: 'empty' } }),
    'watch-read-only-ja': watch('ja', { access: 'read_only' }),
    'watch-count-limits-ja': watch('ja', { state: atWatch() }),
    'watch-ack-ja': watch('ja', { state: applied.state, ack: applied.results }),
    ops: JSON.stringify(OPS),
    cases: JSON.stringify(CASES),
  };
  return Object.fromEntries(Object.entries(files).map(([name, text]) => [`${FIXTURES_DIR}/${name}.json`, text]));
}

if (isMain(import.meta.url)) writeOutputs(buildFixtures());
