/**
 * 通知の予約の計画（W-12。設計書 §5-4・INV-18・INV-23＝J-6 の純粋関数の側）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const N = await import('./proplus-notifications-core.ts');
const { clock, Limits, Reminders, seeded, V2 } = await import('./proplus-v2-fixtures.mjs');

const NOW = new Date('2026-12-20T12:00:00.000Z');
const OK = { status: 'ok' };
const plan = (o) => N.planNotifications({ now: NOW, scheduled: {}, loadStatus: OK, access: 'full', ...o });
const abs = (atLocal, tz = 'UTC') => ({ kind: 'absolute', atLocal, tz });

/** 絶対時刻（UTC）のリマインダーを足す */
function withReminders(specs) {
  const c = clock();
  let { s } = seeded(c);
  const ids = [];
  for (const sp of specs) {
    const r = Reminders.addReminder(s, { tripId: 1, target: { type: 'none' }, title: sp.title ?? 'r', trigger: abs(sp.at), ...sp.extra }, c);
    assert.equal(r.ok, true, JSON.stringify(sp));
    s = r.state;
    ids.push(r.value.id);
    if (sp.done) s = Reminders.setReminderDone(s, r.value.id, true, c).state;
    if (sp.deleted) s = Reminders.deleteReminder(s, r.value.id, c).state;
  }
  return { s, ids };
}

test('アクセスが full でない時は、読み込みの状態に依らず全部取り消す（INV-18）', () => {
  const { s } = withReminders([{ at: '2026-12-21T09:00' }]);
  const scheduled = { b: { osId: 'os-b', fireAt: '2026-12-21T09:00:00.000Z' }, a: { osId: 'os-a', fireAt: '2026-12-22T09:00:00.000Z' } };
  const loads = [{ status: 'ok' }, { status: 'empty' }, { status: 'loading' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'newer_version' }, { status: 'blocked', reason: 'read_error' }];
  for (const access of ['read_only', 'upsell', 'hidden']) {
    for (const loadStatus of loads) {
      const p = plan({ state: s, access, loadStatus, scheduled });
      assert.deepEqual(p, { kind: 'cancel_all', cancel: [{ reminderId: 'a', osId: 'os-a' }, { reminderId: 'b', osId: 'os-b' }] }, `${access}/${loadStatus.status}`);
    }
  }
  assert.deepEqual(plan({ state: s, access: 'read_only', scheduled: {} }), { kind: 'cancel_all', cancel: [] });
});

test('full でも読み込みが ok でない時（empty・blocked・loading）は keep：差分を出さない（INV-23）', () => {
  const scheduled = { r1: { osId: 'os-1', fireAt: '2026-12-21T09:00:00.000Z' } };
  for (const loadStatus of [{ status: 'empty' }, { status: 'loading' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'newer_version' }, { status: 'blocked', reason: 'read_error' }]) {
    assert.deepEqual(plan({ state: V2.EMPTY_PROPLUS_STATE_V2, loadStatus, scheduled }), { kind: 'keep' }, loadStatus.status);
  }
});

test('ok：あるべき集合は「鳴る時刻が今より後〜14日以内・enabled・未完了・生きている」だけ', () => {
  const { s, ids } = withReminders([
    { at: '2026-12-20T12:00' },                          // 0 ちょうど今：含めない（今より後だけ）
    { at: '2026-12-20T12:01' },                          // 1 含める
    { at: '2026-01-01T00:00' },                          // 2 過去
    { at: '2027-01-03T12:00' },                          // 3 ちょうど14日後：含める
    { at: '2027-01-03T12:01' },                          // 4 14日を1分超える：含めない
    { at: '2026-12-25T09:00', extra: { enabled: false } }, // 5 無効
    { at: '2026-12-25T10:00', done: true },              // 6 完了
    { at: '2026-12-25T11:00', deleted: true },           // 7 削除
    { at: '2026-12-26T09:00' },                          // 8 含める
  ]);
  const p = plan({ state: s });
  assert.equal(p.kind, 'sync');
  assert.deepEqual(p.desired.map((d) => d.reminderId), [ids[1], ids[8], ids[3]], '早い順');
  assert.deepEqual(p.cancel, []);
  assert.deepEqual(p.schedule, p.desired);
  assert.equal(p.desired[0].fireAt, '2026-12-20T12:01:00.000Z');
});

test('あるべき集合は早い順に 50 件まで（51件目は予約しない）', () => {
  assert.equal(Limits.notificationMaxScheduled, 50);
  assert.equal(Limits.notificationWindowDays, 14);
  const specs = Array.from({ length: 60 }, (_, i) => ({ at: `2026-12-21T${String(Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}` }));
  const { s, ids } = withReminders(specs.slice().reverse());
  const p = plan({ state: s });
  assert.equal(p.desired.length, 50);
  const times = p.desired.map((d) => d.fireAt);
  assert.deepEqual(times, [...times].sort(), '早い順');
  assert.equal(times[0], '2026-12-21T00:00:00.000Z');
  assert.equal(times[49], '2026-12-21T08:10:00.000Z');
  assert.ok(!p.desired.some((d) => d.reminderId === ids[0]), '一番遅いものは入らない');
});

test('相対の時刻：対象の予定が生きている時だけ予約し、予定の時刻が変わると予約し直す', () => {
  const c = clock();
  const { s } = seeded(c);
  const r = Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: '集合', trigger: { kind: 'relative', offsetMinutes: 30 } }, c);
  // 予定 2026-12-20 19:00 Paris = 18:00Z → 17:30Z
  const p1 = plan({ state: r.state });
  assert.equal(p1.desired[0].fireAt, '2026-12-20T17:30:00.000Z');
  assert.equal(p1.desired[0].eventTitle, 'Dinner');
  const scheduled = { [r.value.id]: { osId: 'os-1', fireAt: p1.desired[0].fireAt, sig: p1.desired[0].sig } };
  const same = plan({ state: r.state, scheduled });
  assert.deepEqual([same.cancel, same.schedule], [[], []], '同じなら差分なし');
  // 予定を1時間遅らせる → 取り消して予約し直す
  const moved = { ...r.state, events: r.state.events.map((e) => ({ ...e, startsLocal: '2026-12-20T20:00' })) };
  const p2 = plan({ state: moved, scheduled });
  assert.deepEqual(p2.cancel, [{ reminderId: r.value.id, osId: 'os-1' }]);
  assert.equal(p2.schedule[0].fireAt, '2026-12-20T18:30:00.000Z');
  // 予定を消すと予約しない（取り消す）。リマインダーの行は残っている
  const gone = { ...r.state, events: r.state.events.map((e) => ({ ...e, deletedAt: 'x' })) };
  const p3 = plan({ state: gone, scheduled });
  assert.deepEqual(p3.cancel, [{ reminderId: r.value.id, osId: 'os-1' }]);
  assert.deepEqual(p3.schedule, []);
  assert.equal(gone.reminders[0].deletedAt, null);
  // 題名を変えると文が変わるので予約し直す（sig がある控えのとき）
  const renamed = { ...r.state, reminders: r.state.reminders.map((x) => ({ ...x, title: '集合（ロビー）' })) };
  const p4 = plan({ state: renamed, scheduled });
  assert.equal(p4.cancel.length, 1);
  assert.equal(p4.schedule[0].title, '集合（ロビー）');
  // sig の無い控え（kv の形が時刻だけ）は時刻だけで比べる
  const noSig = plan({ state: renamed, scheduled: { [r.value.id]: { osId: 'os-1', fireAt: p1.desired[0].fireAt } } });
  assert.deepEqual([noSig.cancel, noSig.schedule], [[], []]);
});

test('差分：消えたリマインダー・完了したもの・窓の外へ出たものを取り消し、新しいものだけ予約する', () => {
  const { s, ids } = withReminders([{ at: '2026-12-21T09:00' }, { at: '2026-12-22T09:00' }, { at: '2026-12-23T09:00' }]);
  const first = plan({ state: s });
  const scheduled = Object.fromEntries(first.desired.slice(0, 2).map((d, i) => [d.reminderId, { osId: `os-${i}`, fireAt: d.fireAt, sig: d.sig }]));
  scheduled['gone-id'] = { osId: 'os-gone', fireAt: '2026-12-21T00:00:00.000Z' };
  const p = plan({ state: s, scheduled });
  assert.deepEqual(p.cancel, [{ reminderId: 'gone-id', osId: 'os-gone' }]);
  assert.deepEqual(p.schedule.map((d) => d.reminderId), [ids[2]]);
  assert.equal(p.desired.length, 3);
});

test('通知の文：リマインダーの title と予定の名前（利用者の入力のまま）', () => {
  const { s } = withReminders([{ at: '2026-12-21T09:00', title: 'Passport 🛂' }]);
  const d = plan({ state: s }).desired[0];
  assert.equal(d.title, 'Passport 🛂');
  assert.equal(d.eventTitle, null);
});
