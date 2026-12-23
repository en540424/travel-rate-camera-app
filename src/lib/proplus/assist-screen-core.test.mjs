/**
 * PP-09 AI の相談の画面の決め（`assist-screen-core.ts`）と、画面の静的な約束。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { readSource, stripComments } from './proplus-static-sources.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const C = await import('./assist-screen-core.ts');
const READ = await import('./assist-read-core.ts');
const ROUTE = await import('./ask-route-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const event = (id, title, startsLocal, over = {}) => ({
  id, tripId: 1, kind: 'sightseeing', title, startsLocal, endsLocal: null, tz: 'Europe/Paris', endsTz: null, allDay: false, placeId: null, memo: '', ...meta, ...over,
});
const data = {
  ...EMPTY_PROPLUS_STATE_V2,
  events: [event('e1', 'ルーブル見学', '2026-12-29T10:00'), event('e2', '朝食', '2026-12-29T10:00'), event('gone', '消した予定', '2026-12-29T10:00', { deletedAt: meta.createdAt })],
  listItems: [{ id: 'i1', listKind: 'packing', tripId: 1, title: '充電器', quantity: null, category: null, phase: null, checked: true, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...meta }],
  places: [{ id: 'p1', tripId: 1, name: 'ルーブル', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', ...meta }],
  notes: [
    { id: 'n1', tripId: 1, eventId: null, title: '', body: '一行目\n二行目', pinned: false, sortKey: 2, ...meta },
    { id: 'n2', tripId: 1, eventId: null, title: '空', body: '  ', pinned: false, sortKey: 1, ...meta },
    { id: 'n3', tripId: 2, eventId: null, title: '別の旅行', body: 'x', pinned: false, sortKey: 0, ...meta },
  ],
};
const ctx = {
  data, tripId: 1, activeTripId: 1, t, language: 'ja', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-28T06:00:00Z'), timeOf: () => '10:00',
  rateLabels: { noConversion: '変換なし', rateUnset: 'レート未設定' }, names: { status: 'ready', trips: [] }, tripName: 'パリの旅', today: '2026-12-28',
};

test('画面の門：閉じている・非表示・権利が無い時は戻す。読み込み中は戻さない', () => {
  const gate = (over) => C.assistScreenGate({ gateOpen: true, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, ...over }).kind;
  assert.equal(gate({}), 'open');
  assert.equal(gate({ gateOpen: false }), 'redirect');
  assert.equal(gate({ access: 'hidden' }), 'redirect');
  assert.equal(gate({ access: 'none' }), 'redirect');
  assert.equal(gate({ access: 'lapsed' }), 'redirect');
  assert.equal(gate({ access: 'lapsed', loadStatus: { status: 'loading' } }), 'loading');
  assert.equal(gate({ loadStatus: { status: 'blocked', reason: 'read_error' } }), 'blocked');
  assert.equal(gate({ deleteIncomplete: true }), 'blocked');
});

test('開く旅行：読み込み中を「見つからない」「旅行が無い」にしない', () => {
  const kind = (over) => C.assistOpenedKind({ invalid: false, openedGate: 'ready', tripId: 1, ...over });
  assert.equal(kind({}), 'ready');
  assert.equal(kind({ openedGate: 'loading', tripId: null }), 'loading');
  assert.equal(kind({ openedGate: 'missing' }), 'notFound');
  assert.equal(kind({ invalid: true }), 'notFound');
  assert.equal(kind({ tripId: null }), 'noTrip');
});

test('hook に渡す旅行：読めていない・別の旅行の間は null。通貨が分からなければ空', () => {
  const trip = { id: 1, name: 'x', startDate: '2026-12-28', endDate: '2027-01-03', ended: false, inUse: true };
  const of = (base) => C.assistTripOf(base, 1, data.events, ctx.nowMs, 'Asia/Tokyo');
  assert.equal(of({ kind: 'loading' }), null);
  assert.equal(of({ kind: 'trip', trip: { ...trip, id: 2 } }), null);
  const ready = of({ kind: 'trip', trip, rate: { state: 'ready', value: { local: 'EUR' } }, records: { state: 'loading' } });
  assert.equal(ready.currency, 'EUR');
  assert.equal(ready.startDate, '2026-12-28');
  assert.equal(of({ kind: 'trip', trip, rate: { state: 'none', reason: 'notFetched' }, records: { state: 'ready', value: { currency: 'JPY' } } }).currency, '');
});

test('事実：どの種類も文にする。消えた項目は出さない', () => {
  const day = { date: '2026-12-29', tz: 'Europe/Paris', events: ['e1', 'e2', 'gone'], continuing: [], overlaps: [{ ids: ['e1', 'e2'], spanning: 'none' }], gaps: [], spanning: [], reminders: [] };
  const reminder = { id: 'r1', tripId: 1, target: { type: 'none' }, title: '集合', trigger: { kind: 'absolute', atLocal: '2026-12-29T12:00', tz: 'Europe/Paris' }, enabled: true, doneAt: null, ...meta };
  const live = C.factLines({ ...ctx, data: { ...data, reminders: [reminder] } }, { tripId: 1, kind: 'reminder', id: 'r1', fireAt: 0 }, 'next_reminder', 'k');
  assert.equal(live[0].title, '集合');
  assert.equal(live[0].href.pathname, '/proplus/reminders');
  const gapDay = { date: '2026-12-29', tz: 'Europe/Paris', events: ['e1', 'e2'], continuing: [], overlaps: [], spanning: [], reminders: [], gaps: [{ afterId: 'e1', beforeId: 'e2', minutes: 90, endAssumed: true }] };
  const gaps = C.factLines(ctx, { tripId: 1, kind: 'day', digest: gapDay, gaps: 'some' }, 'gaps', 'k').map((l) => l.text ?? l.title);
  assert.ok(gaps.some((x) => x.includes('90')), gaps.join('/'));
  assert.ok(gaps.includes(t('proplus.assist.local.gapAssumed')));
  const facts = [
    { kind: 'event', id: 'e1' }, { kind: 'item', id: 'i1', checked: true }, { kind: 'unreadable', state: 'loading' },
    { kind: 'rings_off' }, { kind: 'budget', remaining: 1000, budget: 5000, purchased: 4000, currency: 'JPY' },
    { kind: 'count', of: 'shopping_trip', value: 2 }, { kind: 'count', of: 'shopping_daily', value: 1 }, { kind: 'count', of: 'packing', value: 3 },
    { kind: 'rate', usable: true, storedRate: 160, date: '2026-12-28', fetchedAt: null, local: 'EUR', home: 'JPY', mode: 'auto' },
    { kind: 'rate_not_fetched' }, { kind: 'domestic' }, { kind: 'day', digest: day, gaps: 'too_few' },
    { kind: 'overlaps', pairs: [{ ids: ['e1', 'e2'], spanning: 'none' }] },
    { kind: 'totals', purchased: 100, candidate: 50, currency: 'JPY', byCategory: { state: 'failed' } },
    { kind: 'none_upcoming' }, { kind: 'no_reminder_soon', days: 7 }, { kind: 'not_registered' },
  ];
  for (const fact of facts) assert.ok(C.factLines(ctx, { tripId: 1, ...fact }, null, 'k').length > 0, fact.kind);
  assert.equal(C.factLines(ctx, { tripId: 1, kind: 'event', id: 'gone' }, null, 'k').length, 0);
  assert.equal(C.factLines(ctx, { tripId: 1, kind: 'reminder', id: 'none', fireAt: 0 }, null, 'k').length, 0);
});

test('レート：通貨の組と、手動か取得日かを出す。使えない値はそう言う', () => {
  const rate = (over) => C.factLines(ctx, { tripId: 1, kind: 'rate', usable: true, storedRate: 160, date: '2026-12-28', fetchedAt: null, local: 'EUR', home: 'JPY', mode: 'auto', ...over }, 'rate_now', 'k').map((l) => l.text);
  assert.ok(rate({})[0].includes('EUR'), rate({})[0]);
  assert.ok(rate({})[1].includes('2026-12-28'));
  assert.equal(rate({ mode: 'manual' })[1], t('record.rateSource.manual'));
  assert.ok(rate({ usable: false }).includes(t('fx.state.unavailable')));
  assert.equal(rate({ date: null }).length, 1, '取得日の分からない自動のレートを手動と言わない');
});

test('知らせ：どの種類も文になる', () => {
  for (const notice of [
    { kind: 'prompt' }, { kind: 'too_long', max: 500 }, ...Object.keys(READ.ASSIST_CONTEXT_KEYS).map((reason) => ({ kind: 'context', reason })),
    ...Object.keys(ROUTE.AI_BLOCK_KEYS).map((block) => ({ kind: 'block', block })),
    ...Object.keys(READ.ASSIST_CHARGE_KEYS).map((quota) => ({ kind: 'discarded', quota })),
  ]) assert.ok(C.noticeText(notice, t).length > 0, JSON.stringify(notice));
  assert.ok(C.noticeText({ kind: 'too_long', max: 500 }, t).includes('500'));
});

test('失敗：「数えていない」と確かめられない文は、結果を失ったかもしれない断りだけ', () => {
  const charge = (notice, quota) => C.failureView({ notice, retry: false, quota }, t).charge;
  for (const notice of Object.keys(READ.ASSIST_NOTICE_KEYS)) {
    assert.ok(C.failureView({ notice, retry: true, quota: 'charged' }, t).text.length > 0, notice);
    assert.equal(charge(notice, 'unsaid') !== null, ['offline', 'busy', 'temporary', 'unknown', 'out_of_scope', 'need_more'].includes(notice), notice);
    assert.notEqual(charge(notice, 'charged'), null);
  }
});

test('送るボタン：前の相談・理由・残りの未確認の間は押せない。同意が先の時は押せる', () => {
  const send = (over) => C.sendView({ block: null, quota: { units: 1, remaining: 5 }, quotaFailure: null, waitingPrevious: false, t, ...over });
  assert.equal(send({}).enabled, true);
  assert.equal(send({ waitingPrevious: true }).enabled, false);
  assert.equal(send({ block: 'offline' }).enabled, false);
  assert.equal(send({ quota: { units: null, remaining: null } }).enabled, false);
  const consent = send({ block: 'consent', quota: { units: null, remaining: null } });
  assert.deepEqual([consent.enabled, consent.reason, consent.quota], [true, null, null]);
  assert.deepEqual(send({ quota: { units: null, remaining: null } }).quota, [t('proplus.assist.quota.pending'), t('proplus.assist.quota.pending')]);
  const failed = send({ block: 'offline', quotaFailure: { notice: 'offline', retry: true, quota: 'unsaid' } });
  assert.equal(failed.reason, null);
  assert.ok(failed.failure);
});

test('送る内容：全部の行を出し、自由な文字は変えない。決まった値は訳す', () => {
  const long = 'あ'.repeat(3000);
  const view = C.previewView({
    use: 'note_tidy',
    preview: [
      { section: 'request', rows: [[{ field: 'use', value: 'note_tidy' }, { field: 'lang', value: 'ja' }]] },
      { section: 'note', rows: [[{ field: 'title', value: '' }, { field: 'body', value: long }]] },
      { section: 'items', rows: Array.from({ length: 80 }, (_, n) => [{ field: 'title', value: `x${n}` }, { field: 'checked', value: n === 0 }]) },
    ],
    dropped: [{ section: 'items', used: 80, total: 90 }],
  }, t);
  assert.equal(view.sections[2].rows.length, 80);
  assert.equal(view.sections[0].rows[0].fields[0].value, t('proplus.assist.use.note_tidy'));
  assert.equal(view.sections[1].rows[0].fields[0].value, t('proplus.assist.value.empty'));
  assert.equal(view.sections[1].rows[0].fields[1].value, long);
  assert.equal(view.sections[2].rows[0].fields[1].value, t('proplus.assist.value.yes'));
  assert.ok(view.dropped[0].includes('90'));
  assert.equal(view.notSent, t('proplus.assist.confirm.notSentNote'));
});

test('最初の画面：読めていない間・保存の結果が不明の間は件数を出さない。記録の分類は出さない', () => {
  const sections = { events: 2, packing: { checked: 0, total: 3 }, overlaps: [], reminders: [] };
  const subs = (plus) => Object.fromEntries(C.startUseRows(plus, data, 1, t).map((r) => [r.use, r.sub]));
  assert.ok(subs({ kind: 'ready', notice: null, sections }).packing_missing.includes('3'));
  for (const plus of [{ kind: 'loading' }, { kind: 'ready', notice: 'saveUnknown', sections }]) {
    assert.deepEqual([subs(plus).packing_missing, subs(plus).schedule_improve, subs(plus).place_link], [null, null, null]);
  }
  assert.equal(C.ASSIST_START_USES.includes('record_category'), false);
  assert.deepEqual(C.noteChoices(data, 1), [{ id: 'n1', title: '一行目' }]);
});

test('案：文字だけ。消えた予定・場所を指す案は出さない。理由は切らない', () => {
  const drafts = [
    { key: 'a', reason: '雨の日に要る', change: { kind: 'add_item', listKind: 'packing', title: '傘', category: null } },
    { key: 'b', reason: '', change: { kind: 'add_note', title: '題', body: '本文' } },
    { key: 'c', reason: '', change: { kind: 'move_event', eventId: 'e1', before: { startsLocal: '2026-12-29T10:00', endsLocal: null }, after: { startsLocal: '2026-12-29T12:00', endsLocal: null } } },
    { key: 'd', reason: '', change: { kind: 'link_place', eventId: 'e1', placeId: 'p1' } },
    { key: 'e', reason: '', change: { kind: 'link_place', eventId: 'gone', placeId: 'p1' } },
  ];
  const views = C.draftViews(ctx, drafts);
  assert.deepEqual(views.map((v) => v.key), ['a', 'b', 'c', 'd']);
  assert.equal(views[0].lines.at(-1), '雨の日に要る');
});

test('もとにした項目：生きている項目だけ、元の画面へ', () => {
  const lines = C.linkLines(ctx, [{ kind: 'event', id: 'e1' }, { kind: 'event', id: 'gone' }, { kind: 'listItem', id: 'i1' }, { kind: 'place', id: 'p1' }]);
  assert.deepEqual(lines.map((l) => l.href.pathname), ['/proplus/schedule', '/proplus/lists-edit', '/proplus/place-edit']);
});

test('辞書：画面のキーは 13 言語にそろっている', () => {
  const keys = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('proplus.assist.'));
  assert.ok(keys.length > 100);
  for (const language of APP_LANGUAGES) for (const k of keys) assert.ok(DICTIONARIES[language][k], `${language} ${k}`);
});

const FILES = ['src/app/proplus/assist.tsx', 'src/components/proplus/assist-parts.tsx', 'src/lib/proplus/assist-screen-core.ts'];
const code = (p) => stripComments(readSource(p));

test('画面・部品・決め：保存・リンク・写し取り・記録の出力を持たない', () => {
  for (const file of FILES) {
    assert.doesNotMatch(
      code(file),
      /useApplyFlow|use-apply-flow|flow\.run|\bapply\(|askSave|confirmSave|\.toggle\(|Linking|dataDetectorType|Clipboard|console\.|numberOfLines|truncate|Markdown|setItem|expo-sqlite\/kv-store/,
      file,
    );
  }
});

test('入口：ホームと旅のしおりは、同じ門で出し分ける', () => {
  assert.match(code('src/app/proplus/index.tsx'), /\{canConsult\(access, loadStatus, deleteIncomplete\) && <SettingRow label=\{t\('proplus\.assist\.title'\)\}/);
  assert.match(code('src/app/proplus/trip-hub.tsx'), /const consult = canConsult\(hub\.access, loadStatus, deleteIncomplete\);/);
});
