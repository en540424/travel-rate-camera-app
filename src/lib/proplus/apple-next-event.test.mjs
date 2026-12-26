/**
 * H-X82 ⑧：「次の予定」を渡す。ウィジェットは今日の先頭 10 件が全部始まっている時、Watch は予定が日付の窓（60 日）より先にだけ在る時。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const P = await import('./apple-projection-core.ts');
const { APPLE_COMPANION } = await import('../../config/apple-companion.ts');

const NOW = new Date('2026-12-20T12:00:00.000Z'); // Paris では 13:00・2026-12-20
const T0 = '2026-11-01T00:00:00.000Z';
const ev = (id, startsLocal, o = {}) => ({ id, tripId: 1, kind: 'other', title: id, startsLocal, endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', createdAt: T0, updatedAt: T0, deletedAt: null, ...o });
const stateOf = (events) => ({ version: 2, places: [], links: [], events, notes: [], listItems: [], reminders: [], attachments: [] });
const input = (events, endDate = '2026-12-22') => ({
  state: stateOf(events), access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: { id: 1, name: 'T', startDate: '2026-12-18', endDate }, tz: 'Europe/Paris',
  endedTripIds: new Set(), lang: 'ja', variant: 'prod', labels: (k) => k, formatEventTime: () => 'TIME', categoryLabel: (k) => k, formatDayLabel: (d) => `D:${d}`,
});
const next = (s) => s.events.find((e) => Date.parse(e.startsAt) > NOW.getTime())?.id ?? null;
/** 今日の、もう始まった予定 `n` 件（00:01 から 1 分おき） */
const started = (n) => Array.from({ length: n }, (_, i) => ev(`s${String(i).padStart(3, '0')}`, `2026-12-20T00:${String(i + 1).padStart(2, '0')}`));
const widget = (events) => P.buildAppleWidgetSnapshot(input(events)).snapshot;
const watch = (events, endDate) => P.buildWatchContext(input(events, endDate)).snapshot;

test('ウィジェット：今日の先頭が全部始まっていれば、終わったいちばん古い 1 件を落として次の予定（今日の 11 件目・翌日より後）を足す', () => {
  const max = APPLE_COMPANION.widgetMaxEvents;
  for (const startsLocal of ['2026-12-20T18:00', '2026-12-21T09:00', '2027-05-01T09:00']) {
    const s = widget([...started(max), ev('next', startsLocal), ev('later', '2027-06-01T09:00')]);
    assert.equal(next(s), 'next', startsLocal);
    assert.equal(s.events.length, max);
    assert.deepEqual(s.events.map((e) => e.id), [...started(max).slice(1).map((e) => e.id), 'next']);
    assert.equal(s.trimmed.events, true);
    assert.equal(s.trimmed.upcoming, true); // 'later' は載っていない
  }
});

test('ウィジェット：先頭にこれからの予定が在れば、今と同じ（開始の順の先頭）。これからの予定が無くても同じ', () => {
  const max = APPLE_COMPANION.widgetMaxEvents;
  const a = widget([...started(max - 1), ev('n1', '2026-12-20T18:00'), ev('n2', '2026-12-21T09:00')]);
  assert.deepEqual(a.events.map((e) => e.id), [...started(max - 1).map((e) => e.id), 'n1']);
  assert.deepEqual(widget(started(max + 2)).events.map((e) => e.id), started(max).map((e) => e.id));
});

const LONG = '2027-12-31';

test('Watch：予定が 60 日の窓より先にだけ在る時は、窓の最後の日をいちばん近い予定の日へ替えて、その 1 件を渡す', () => {
  const s = watch([ev('old', '2026-12-19T09:00'), ev('far', '2027-06-01T09:00'), ev('farther', '2027-07-01T09:00')], LONG);
  assert.equal(next(s), 'far');
  assert.equal(s.days.length, APPLE_COMPANION.watchMaxDays);
  assert.equal(s.days.at(-1).dateLocal, '2027-06-01');
  assert.equal(s.days.at(-1).label, 'D:2027-06-01');
  assert.equal(s.days[0].dateLocal, '2026-12-20');
  assert.equal(s.days.at(-2).dateLocal, '2027-02-16');
  assert.deepEqual(s.events.map((e) => e.id), ['far']);
  assert.equal(s.totals.events, 1);
});

test('Watch：窓の中にこれからの予定が在れば、今と同じ（先の予定の日は足さない）。先の予定が無くても同じ', () => {
  const a = watch([ev('near', '2026-12-21T09:00'), ev('far', '2027-06-01T09:00')], LONG);
  assert.deepEqual(a.events.map((e) => e.id), ['near']);
  assert.equal(a.days.at(-1).dateLocal, '2027-02-17');
  const b = watch([ev('old', '2026-12-20T09:00')], LONG);
  assert.equal(b.days.at(-1).dateLocal, '2027-02-17');
  assert.deepEqual(b.events.map((e) => e.id), ['old']);
});

test('Watch：窓の外から足した日の予定は、日付と題だけ（時刻の文・終わり・場所・メモは渡さない）。窓の中の予定は今と同じ', () => {
  const secret = { memo: 'MEMO', placeId: 'p1', endsLocal: '2027-06-01T11:00' };
  const withPlace = (events) => ({ ...input(events, LONG), state: { ...stateOf(events), places: [{ id: 'p1', tripId: 1, name: 'PLACE', memo: '', createdAt: T0, updatedAt: T0, deletedAt: null }] } });
  const run = (events) => P.buildWatchContext(withPlace(events)).snapshot.events;
  const pick = (e) => [e.title, e.dateLocal, e.timeText, e.endsAt, e.placeName, e.memo];
  const far = run([ev('far', '2027-06-01T09:00', secret), ev('same', '2027-06-01T10:00', secret)]);
  assert.deepEqual(far.map(pick), [['far', '2027-06-01', '', null, null, ''], ['same', '2027-06-01', '', null, null, '']]);
  const near = run([ev('near', '2026-12-21T09:00', { ...secret, endsLocal: '2026-12-21T10:00' })]);
  assert.deepEqual(near.map(pick), [['near', '2026-12-21', 'TIME', '2026-12-21T09:00:00.000Z', 'PLACE', 'MEMO']]);
});

test('ウィジェット：進行中の予定は落とさない（朝の終わった物から落とす）。全部が進行中なら先頭', () => {
  const max = APPLE_COMPANION.widgetMaxEvents;
  // 先頭の 1 件は終日（進行中）、2 件目は朝に終わった物、最後の 1 件は長い予定（進行中）
  const events = [ev('allday', '2026-12-20', { allDay: true }), ...started(max - 2), ev('now', '2026-12-20T12:00', { endsLocal: '2026-12-20T18:00' }), ev('next', '2026-12-21T09:00')];
  assert.deepEqual(widget(events).events.map((e) => e.id), ['allday', ...started(max - 2).slice(1).map((e) => e.id), 'now', 'next']);
  const long = Array.from({ length: max }, (_, i) => ev(`o${i}`, `2026-12-20T00:0${i}`, { endsLocal: '2026-12-20T23:00' }));
  assert.deepEqual(widget([...long, ev('next', '2026-12-21T09:00')]).events.map((e) => e.id), [...long.slice(1).map((e) => e.id), 'next']);
});

test('Watch：今日の始まった予定と、窓より先の予定。今日の分は今と同じで、先の分だけ日付と題', () => {
  const secret = { memo: 'MEMO', endsLocal: null };
  const s = watch([ev('today', '2026-12-20T09:00', secret), ev('far', '2027-06-01T09:00', secret)], LONG);
  assert.deepEqual(s.events.map((e) => [e.id, e.memo, e.timeText]), [['today', 'MEMO', 'TIME'], ['far', '', '']]);
});

test('Watch：端末の日付だけが足した日に当たる予定も、日付と題だけ（メモを渡さない）', () => {
  // オークランドの 6/2 8:00 は、この端末（パリ）の 6/1
  const s = watch([ev('far', '2027-06-01T09:00', { memo: 'MEMO' }), ev('nz', '2027-06-02T08:00', { tz: 'Pacific/Auckland', memo: 'SECRET' })], LONG);
  assert.deepEqual(s.events.map((e) => [e.id, e.dateLocal, e.memo, e.timeText]).sort(), [['far', '2027-06-01', '', ''], ['nz', '2027-06-02', '', '']]);
});

test('ウィジェット：今日でない予定の時刻の文は空の文字で渡す（null・欄なしにしない）。終日の文は残す。「今日」は旅行先の時刻帯', () => {
  const s = widget([
    ev('today', '2026-12-20T18:00'),
    // 予定の時刻帯では 12/21 だが、旅行先（パリ）では今日の 17:00
    ev('tokyo', '2026-12-21T01:00', { tz: 'Asia/Tokyo' }),
    // 予定の時刻帯では 12/20 だが、旅行先では明日の 7:00
    ev('honolulu', '2026-12-20T20:00', { tz: 'Pacific/Honolulu' }),
    ev('tomorrow', '2026-12-21T09:00'),
    ev('allday', '2026-12-22', { allDay: true }),
  ]);
  assert.deepEqual(s.events.map((e) => [e.id, e.timeText]), [['tokyo', 'TIME'], ['today', 'TIME'], ['honolulu', ''], ['tomorrow', ''], ['allday', 'TIME']]);
  assert.ok(s.events.every((e) => typeof e.timeText === 'string'));
});
