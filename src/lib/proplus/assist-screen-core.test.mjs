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
const CTX = await import('./assist-context-core.ts');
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
  hubRate: null, categories: { state: 'idle' },
};

test('画面の門：閉じている・非表示・権利が無い時は戻す。読み込み中は戻さない', () => {
  const gate = (over) => C.assistScreenGate({ gateOpen: true, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, ...over }).kind;
  assert.equal(gate({}), 'open');
  assert.equal(gate({ gateOpen: false }), 'redirect');
  assert.equal(gate({ access: 'hidden' }), 'redirect');
  assert.equal(gate({ access: 'upsell' }), 'redirect');
  assert.equal(gate({ access: 'read_only' }), 'redirect');
  assert.equal(gate({ access: 'read_only', loadStatus: { status: 'loading' } }), 'loading');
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
  const withRate = { ...ctx, hubRate: { usable: true, staleness: null, storedRate: 160, date: '2026-12-28', fetchedAt: null, local: 'EUR', home: 'JPY', mode: 'auto', provider: 'frankfurter' } };
  for (const fact of facts) assert.ok(C.factLines(withRate, { tripId: 1, ...fact }, null, 'k').length > 0, fact.kind);
  assert.equal(C.factLines(ctx, { tripId: 1, kind: 'event', id: 'gone' }, null, 'k').length, 0);
  assert.equal(C.factLines(ctx, { tripId: 1, kind: 'reminder', id: 'none', fireAt: 0 }, null, 'k').length, 0);
});

test('レート：通貨の組と、手動か取得日かを出す。使えない値はそう言う', () => {
  const rate = (over) => {
    const hubRate = { usable: true, staleness: null, storedRate: 160, date: '2026-12-28', fetchedAt: null, local: 'EUR', home: 'JPY', mode: 'auto', provider: 'frankfurter', ...over };
    return C.factLines({ ...ctx, hubRate }, { tripId: 1, kind: 'rate', ...hubRate }, 'rate_now', 'k').map((l) => l.text);
  };
  assert.ok(rate({})[0].includes('EUR'), rate({})[0]);
  assert.ok(rate({})[1].includes('2026-12-28'));
  assert.equal(rate({ mode: 'manual' })[1], t('record.rateSource.manual'));
  assert.ok(rate({ usable: false, staleness: 'needs_confirmation' }).includes(t('fx.state.needsConfirmation')));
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

test('最初の画面：読めていない間・保存の結果が不明の間は件数を出さない。記録の分類は、頼める記録が 0 件なら出さない', () => {
  const sections = { events: 2, packing: { checked: 0, total: 3 }, overlaps: [], reminders: [] };
  const none = { status: 'ready', count: 0, readOnly: false };
  const subs = (plus) => Object.fromEntries(C.startUseRows(plus, data, 1, t, none).map((r) => [r.use, r.sub]));
  assert.ok(subs({ kind: 'ready', notice: null, sections }).packing_missing.includes('3'));
  for (const plus of [{ kind: 'loading' }, { kind: 'ready', notice: 'saveUnknown', sections }]) {
    assert.deepEqual([subs(plus).packing_missing, subs(plus).schedule_improve, subs(plus).place_link], [null, null, null]);
  }
  const recordRow = (records) => C.startUseRows({ kind: 'loading' }, data, 1, t, records).find((r) => r.use === 'record_category');
  assert.equal(recordRow(none), undefined);
  const some = { ...none, count: 1 };
  assert.deepEqual([recordRow(some).sub, recordRow(some).disabled], [t('proplus.assist.start.uncategorized', { count: 1 }), false]);
  for (const [records, sub] of [
    [{ ...none, status: 'loading' }, t('proplus.ui.loading')], [{ ...none, status: 'failed' }, t('proplus.ask.unreadable')],
    [{ ...some, readOnly: true }, t('proplus.assist.records.tripReadOnly')],
  ]) assert.deepEqual([recordRow(records).sub, recordRow(records).disabled], [sub, true]);
  assert.deepEqual(C.noteChoices(data, 1), [{ id: 'n1', title: '一行目' }]);
});

test('案：相手が消えた案も行は残す（理由を見せて外せるように）。理由は切らない', () => {
  const drafts = [
    { key: 'a', reason: '雨の日に要る', change: { kind: 'add_item', listKind: 'packing', title: '傘', category: null } },
    { key: 'b', reason: '', change: { kind: 'add_note', title: '題', body: '本文' } },
    { key: 'c', reason: '', change: { kind: 'move_event', eventId: 'e1', before: { startsLocal: '2026-12-29T10:00', endsLocal: null }, after: { startsLocal: '2026-12-29T12:00', endsLocal: null } } },
    { key: 'd', reason: '', change: { kind: 'link_place', eventId: 'e1', placeId: 'p1' } },
    { key: 'e', reason: '', change: { kind: 'link_place', eventId: 'gone', placeId: 'p1' } },
  ];
  const rows = drafts.map((draft) => ({ draft: { selected: false, ...draft }, savable: true, saved: false, check: { errors: [], warnings: [], codes: [] } }));
  const views = C.draftViews(ctx, rows);
  assert.deepEqual(views.map((v) => v.key), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(views[0].notes, ['雨の日に要る']);
  assert.deepEqual([views[4].lines, views[4].selectable], [[], true]);
});

const row = (change, { draft = {}, ...over } = {}) => ({
  draft: { key: 'k', selected: true, reason: '', change, ...draft }, savable: true, saved: false,
  check: { errors: [], warnings: [], codes: [] }, ...over,
});
const move = (baseUpdatedAt) => ({
  kind: 'move_event', eventId: 'e1', baseUpdatedAt,
  before: { startsLocal: '2026-12-29T09:00', endsLocal: null }, after: { startsLocal: '2026-12-29T12:00', endsLocal: null },
});

test('案：変える前 → 変えた後。案の後に直された予定は、前の日時を見せず今の日時を出す', () => {
  const [fresh] = C.draftViews(ctx, [row(move(meta.updatedAt))]);
  assert.match(fresh.lines[1], / → /);
  const [stale] = C.draftViews(ctx, [row(move('2026-10-01T00:00:00.000Z'))]);
  assert.equal(stale.lines[1].includes('→'), false, stale.lines[1]);
  assert.ok(stale.lines[1].startsWith(t('proplus.assist.draft.current', { time: '' })), stale.lines[1]);
  // 保存した後は、何をしたかの前後を出す
  const [done] = C.draftViews(ctx, [row(move('2026-10-01T00:00:00.000Z'), { saved: true, check: null })]);
  assert.match(done.lines[1], / → /);
});

test('案：印だけの検査は文にする。期間・同じ持ち物は検査の文のまま 1 回', () => {
  const codes = ['past', 'reminder_moves', 'reminder_past', 'reminder_again', 'reminder_fixed', 'period', 'duplicate_item', 'changed'];
  const [v] = C.draftViews(ctx, [row(move(meta.updatedAt), { check: { errors: ['E'], warnings: ['期間の文'], codes } })]);
  assert.deepEqual(v.warnings, ['期間の文', t('proplus.assist.warn.past'), t('proplus.assist.warn.reminderMoves'), t('proplus.assist.warn.reminderPast'),
    t('proplus.assist.warn.reminderAgain'), t('proplus.assist.warn.reminderFixed')]);
  assert.deepEqual(v.errors, ['E']);
});

test('案：保存済みの印と選ぶ印。保存できない種類は印を出さない。結果が不明なら「追加済み」を言わない', () => {
  const item = { kind: 'add_item', title: '傘', category: null };
  const saved = row(item, { saved: true, check: null });
  const done = C.draftViews(ctx, [saved])[0];
  assert.deepEqual([done.done, done.selectable], [t('proplus.assist.draft.added'), false]);
  assert.equal(C.draftViews(ctx, [row(move(meta.updatedAt), { saved: true, check: null })])[0].done, t('proplus.assist.draft.changed'));
  assert.equal(C.draftViews(ctx, [saved], true)[0].done, null);
  const category = C.draftViews(ctx, [row({ kind: 'set_category', historyId: 1, before: null, after: 'food' }, { savable: false, check: null })])[0];
  assert.deepEqual([category.selectable, category.edit], [false, null]);
});

test('案：メモは全部の文と「元のメモは残ります」。URL は直した後の文に無い物だけ知らせる', () => {
  const change = { kind: 'add_note', fromNoteId: 'n1', title: '題', body: '本文 https://a.example/x' };
  const draft = { missingLinks: ['https://a.example/x', 'https://b.example/y'] };
  const [v] = C.draftViews(ctx, [row(change, { draft })]);
  assert.deepEqual(v.lines, ['題', '本文 https://a.example/x']);
  assert.deepEqual(v.notes, [t('proplus.assist.draft.keepSource'), t('proplus.assist.draft.missingLinks'), 'https://b.example/y']);
});

test('保存のボタンの文・保存の後の件数と行き先・取り消しの結果', () => {
  const item = row({ kind: 'add_item', title: '傘', category: null });
  assert.equal(C.saveLabelKey([item]), 'proplus.assist.save.add');
  assert.equal(C.saveLabelKey([row(move(meta.updatedAt))]), 'proplus.assist.save.change');
  const applied = {
    tripId: 1, created: [{ kind: 'listItem', id: 'i1', updatedAt: 'x' }, { kind: 'note', id: 'n1', updatedAt: 'x' }],
    changed: [
      { eventId: 'e1', before: { startsLocal: '2026-12-29T09:00', endsLocal: null, placeId: null }, updatedAt: meta.updatedAt },
      { eventId: 'e2', before: { startsLocal: '2026-12-29T10:00', endsLocal: null, placeId: null }, updatedAt: meta.updatedAt },
    ],
  };
  assert.deepEqual(C.appliedLines(ctx, applied), ['items', 'notes', 'times', 'places'].map((k) => t(`proplus.assist.saved.${k}`, { count: 1 })));
  const done = (change) => row(change, { saved: true, check: null });
  const all = [done(item.draft.change), done({ kind: 'add_note', title: 'a', body: 'b' }), done(move(meta.updatedAt))];
  assert.deepEqual(C.savedDestinations(all, 1, t).map((d) => d.href), [
    { pathname: '/proplus/lists', params: { tripId: '1', kind: 'packing', scope: 'trip' } },
    { pathname: '/proplus/notes', params: { tripId: '1' } },
    { pathname: '/proplus/schedule', params: { tripId: '1' } },
  ]);
  assert.deepEqual(C.savedDestinations([item], 1, t), [], '保存していない案の行き先は出さない');
  const kept = [{ id: 'i1', reason: 'edited' }, { id: 'e1', reason: 'attached' }, { id: 'x', reason: 'gone' }, { id: 'e2', reason: 'failed' }];
  const join = (a, b) => t('proplus.ui.listJoin', { a, b });
  assert.deepEqual(C.undoneLines(ctx, { undone: 2, kept }), [
    t('proplus.assist.undo.done', { count: 2 }), join('充電器', t('proplus.assist.undo.keptEdited')), join('ルーブル見学', t('proplus.assist.undo.keptAttached')),
    t('proplus.assist.undo.keptGone'), join('朝食', t('proplus.assist.undo.keptFailed')),
  ]);
});

test('押せない理由の 1 行：保存の結果が不明は、画面の上の知らせだけ。離れる時の文は段で替える', () => {
  assert.equal(C.writeBlockText(null, t), null);
  assert.equal(C.writeBlockText('saveUnknown', t), null);
  assert.equal(C.writeBlockText('unreadable', t), t('proplus.ask.unreadable'));
  assert.equal(C.writeBlockText('tripGone', t), t('proplus.error.tripGone'));
  assert.equal(C.writeBlockText('entitlement', t), t('proplus.error.readOnly'));
  assert.equal(C.leaveKeys('matches').title, 'proplus.assist.leave.draftsTitle');
  assert.equal(C.leaveKeys('answer').title, 'proplus.assist.leave.answerTitle');
  assert.equal(C.leaveKeys('sending').body, 'proplus.assist.leave.sendingBody');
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

test('画面・部品・決め：保存の直呼び・リンク・写し取り・記録の出力を持たない', () => {
  const never = /\bapply\(|flow\.run\s*\(|Linking|dataDetectorType|Clipboard|console\.|numberOfLines|truncate|Markdown|setItem|expo-sqlite\/kv-store/;
  for (const file of FILES) assert.doesNotMatch(code(file), never, file);
  // 保存の道を持つのは画面だけ（単位 B）。部品と決めは、流れも保存の口も持たない
  for (const file of FILES.slice(1)) assert.doesNotMatch(code(file), /useApplyFlow|use-apply-flow|askSave|confirmSave|\.toggle\(/, file);
});

test('入口：ホームと旅のしおりは、同じ門で出し分ける', () => {
  assert.match(code('src/app/proplus/index.tsx'), /\{canConsult\(access, loadStatus, deleteIncomplete\) && <SettingRow label=\{t\('proplus\.assist\.title'\)\}/);
  assert.match(code('src/app/proplus/trip-hub.tsx'), /const consult = canConsult\(hub\.access, loadStatus, deleteIncomplete\);/);
});

// ─── 検品の指摘（単位 A の直し 1 回目） ─────────────────────────────────────
test('中5：「やめる」は「追加しない」でなく、送るのを止める語', () => {
  const want = { ja: 'やめる', en: 'Cancel', ko: '그만두기', 'zh-Hans': '取消', 'zh-Hant': '取消', th: 'ยกเลิก', es: 'Cancelar', fr: 'Annuler', de: 'Abbrechen', pt: 'Cancelar', id: 'Batal', vi: 'Hủy', it: 'Annulla' };
  for (const language of APP_LANGUAGES) assert.equal(DICTIONARIES[language]['proplus.assist.stop'], want[language], language);
});

test('中6：送らない物の文は欄の話と分かる事実の文。メモを整える時は、中に書いた金額や住所も送ると言う', () => {
  assert.equal(t('proplus.assist.confirm.notSent'), '旅行名・金額・レート・メモ・住所・写真の欄は送りません。題や名前に書いた事は送ります');
  assert.equal(t('proplus.assist.confirm.notSentNote'), '選んだメモの題と本文を送ります。中に書いた金額や住所も送ります。ほかのメモと写真は送りません');
  assert.equal(t('proplus.assist.confirm.notSentRecords'), '未分類の記録のメモの1行目を送ります。金額・店・日付・写真の欄は送りません');
  for (const language of APP_LANGUAGES) {
    for (const k of ['notSent', 'notSentNote', 'notSentRecords']) assert.ok(DICTIONARIES[language][`proplus.assist.confirm.${k}`].length > 20, `${language} ${k}`);
  }
});

test('中8：レートの古さは、旅のしおりと同じ文', async () => {
  const HUB = await import('./trip-hub-screen-core.ts');
  const hubRate = { usable: true, staleness: 'stale', storedRate: 160, date: '2026-12-20', fetchedAt: null, local: 'EUR', home: 'JPY', mode: 'auto', provider: 'frankfurter' };
  const lines = C.factLines({ ...ctx, hubRate }, { tripId: 1, kind: 'rate', ...hubRate }, 'rate_now', 'k').map((l) => l.text);
  assert.deepEqual(lines, HUB.hubRateLines(hubRate, t, ctx.rateLabels));
  assert.ok(lines.includes(t('fx.state.stale')), lines.join('/'));
});

test('小：重なりは 20 組まで。残りは組数で言う', () => {
  const events = Array.from({ length: 50 }, (_, n) => event(`p${n}`, `予定${n}`, '2026-12-29T10:00'));
  const pairs = Array.from({ length: 25 }, (_, n) => ({ ids: [`p${n}`, `p${n + 25}`], spanning: 'none' }));
  const lines = C.factLines({ ...ctx, data: { ...data, events } }, { tripId: 1, kind: 'overlaps', pairs }, 'overlaps', 'k');
  assert.equal(lines.filter((l) => l.kind === 'row').length, 40);
  assert.equal(lines.at(-1).text, t('proplus.assist.local.moreOverlaps', { count: 5 }));
});

test('小：分類別の合計が後から届いたら、読み込み中のままにしない', () => {
  const fact = { tripId: 1, kind: 'totals', purchased: 100, candidate: 0, currency: 'JPY', byCategory: { state: 'loading' } };
  const categories = { state: 'ready', value: { tripId: 1, rows: [{ id: 'food', total: 100, count: 1, share: 1 }] } };
  const lines = C.factLines({ ...ctx, categories }, fact, 'record_totals', 'k').map((l) => l.text);
  assert.equal(lines.includes(t('proplus.ui.loading')), false, lines.join('/'));
  assert.equal(lines.length, 3);
});

test('小：旅行の行を読めない時、範囲を「日常」にしない', () => {
  const view = C.localView(ctx, '残り予算は？', { rule: 'budget_left', facts: [{ tripId: null, kind: 'unreadable', state: 'failed' }], hits: null, tripId: null }, false);
  assert.equal(view.scope, t('proplus.assist.local.scope.trip'));
});

test('中6：記録の分類で送るのは、未分類の記録のメモの 1 行目だけ', async () => {
  const { buildAssistContext } = await import('./assist-context-core.ts');
  const r = buildAssistContext({
    use: 'record_category', lang: 'ja', question: '', state: data, tripId: 1, now: new Date('2026-12-28T00:00:00Z'),
    trip: { startDate: null, endDate: null, tz: 'Europe/Paris', currency: 'EUR', regions: [] }, note: null,
    records: [
      { id: 1, tripId: 1, memo: 'クロワッサン\nSECONDLINE', category: null, amount: 98765, shop: 'SHOPNAME', date: '2026-12-01', photo: 'PHOTOPATH' },
      { id: 2, tripId: 1, memo: 'CATEGORISED', category: 'food' },
    ],
  });
  assert.equal(r.ok, true, r.reason);
  const body = JSON.stringify(r.value);
  assert.ok(body.includes('クロワッサン'), body);
  for (const hidden of ['SECONDLINE', 'CATEGORISED', '98765', 'SHOPNAME', '2026-12-01', 'PHOTOPATH']) assert.equal(body.includes(hidden), false, hidden);
});

test('旅行の買い物と日常の買い物が混じる答えは、範囲に日常も言う', () => {
  const facts = [{ tripId: 1, kind: 'count', of: 'shopping_trip', value: 1 }, { tripId: null, kind: 'count', of: 'shopping_daily', value: 2 }];
  const view = C.localView(ctx, '買い物の残りは？', { rule: 'shopping_left', facts, hits: null, tripId: 1 }, false);
  assert.equal(view.scope, t('proplus.ui.listJoin', { a: t('proplus.assist.local.scope.trip'), b: t('proplus.lists.scope.daily') }));
});

test('日を聞いていない重なりの質問に、日の範囲を出さない', () => {
  const view = C.localView(ctx, '重なっている予定は？', { rule: 'overlaps', facts: [{ tripId: 1, kind: 'not_registered' }], hits: null, tripId: 1 }, false);
  assert.equal(view.scope, t('proplus.assist.local.scope.trip'));
  assert.equal(view.lines.some((l) => l.text === t('proplus.assist.local.noEvents')), false);
});

test('消えた持ち物・消えた場所は「もとにした項目」に出さない', () => {
  const gone = { ...meta, deletedAt: meta.createdAt };
  const d = {
    ...data,
    listItems: [{ id: 'gi', listKind: 'packing', tripId: 1, title: '消えた物', checked: false, ...gone }],
    places: [{ id: 'gp', tripId: 1, name: '消えた場所', ...gone }],
  };
  assert.deepEqual(C.linkLines({ ...ctx, data: d }, [{ kind: 'listItem', id: 'gi' }, { kind: 'place', id: 'gp' }]), []);
  const live = { ...data, listItems: [{ ...d.listItems[0], ...meta, deletedAt: null }], places: [{ ...d.places[0], ...meta, deletedAt: null }] };
  assert.equal(C.linkLines({ ...ctx, data: live }, [{ kind: 'listItem', id: 'gi' }, { kind: 'place', id: 'gp' }]).length, 2);
});

test('N18：ほかで直された予定は、件数に入れない', () => {
  const change = (eventId, updatedAt) => ({ eventId, before: { startsLocal: '2026-12-29T09:00', endsLocal: null, placeId: null }, updatedAt });
  const applied = { tripId: 1, created: [], changed: [change('e1', meta.updatedAt), change('e2', '2026-10-01T00:00:00.000Z')] };
  assert.deepEqual(C.appliedLines(ctx, applied), [t('proplus.assist.saved.times', { count: 1 })]);
});

test('記録の結果：確かめられない物（unsure）は、不明の件数の 1 行に足す', () => {
  const o = (status) => ({ id: 1, category: 'food', status, stamp: 'x' });
  for (const [kind, key] of [['add', 'unknown'], ['undo', 'undoUnknown']]) {
    assert.deepEqual(C.recordResultLines({ kind, outcomes: [o('unknown'), o('unsure')] }, t), [t(`proplus.assist.records.${key}`, { count: 2 })]);
    assert.deepEqual(C.recordResultLines({ kind, outcomes: [o('unsure')] }, t), [t(`proplus.assist.records.${key}`, { count: 1 })]);
  }
});

test('各画面の「AI で提案」の条件は、開いた先の組み立てが「送る内容がありません」にならない時と同じ', () => {
  const none = { ...EMPTY_PROPLUS_STATE_V2 };
  const linked = { ...data.events[0], placeId: 'p1' };
  const states = {
    none, all: data, events: { ...none, events: data.events }, places: { ...none, places: data.places },
    linked: { ...none, events: [linked], places: data.places }, blankEvent: { ...none, events: [{ ...data.events[1], title: ' ' }] },
    otherTrip: { ...none, events: data.events.map((e) => ({ ...e, tripId: 2 })) },
    note: { ...none, notes: data.notes }, blankNote: { ...none, notes: data.notes.map((n) => ({ ...n, body: ' \n ' })) },
  };
  const dates = { none: null, empty: { startDate: null, endDate: null }, start: { startDate: '2026-12-29', endDate: null }, reversed: { startDate: '2026-12-29', endDate: '2026-12-01' } };
  let hidden = 0;
  for (const use of ['packing_missing', 'schedule_improve', 'note_tidy', 'place_link']) {
    for (const [s, state] of Object.entries(states)) {
      for (const [d, tripDates] of Object.entries(dates)) {
        const built = CTX.buildAssistContext({
          use, lang: 'ja', question: '', state, tripId: 1, now: new Date('2026-12-28T00:00:00Z'), records: [], note: use === 'note_tidy' ? { id: 'n1' } : null,
          trip: { startDate: tripDates?.startDate ?? null, endDate: tripDates?.endDate ?? null, tz: 'Europe/Paris', currency: 'EUR', regions: [] },
        });
        // place_link の名前の一致（案が出る・予定を外す）は `assist-entry-run`・`assist-screen-run` の側で見る
        const want = built.ok || built.reason !== 'nothing_to_send';
        const got = C.assistEntryHasMaterial({ use, data: state, tripId: 1, tripDates, ...(use === 'note_tidy' ? { noteId: 'n1' } : {}) });
        assert.equal(got, want, `${use} ${s} ${d}`);
        if (!want) hidden += 1;
      }
    }
  }
  assert.ok(hidden > 20, String(hidden));
  // 直しかけは、直しかけの本文で見る
  const note = (noteBody) => C.assistEntryHasMaterial({ use: 'note_tidy', data, tripId: 1, tripDates: null, noteId: 'n1', noteBody });
  assert.deepEqual([note('直した'), note('  ')], [true, false]);
});
