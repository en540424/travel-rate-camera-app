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
const NO_ENDED = new Set(); // 終了した旅行の id（H-X25）は必須の入力。既存の試験は「終了した旅行が無い」ので空の集合を明示する
const plan = (o) => N.planNotifications({ now: NOW, scheduled: {}, loadStatus: OK, access: 'full', endedTripIds: NO_ENDED, ...o });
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

test('ok：あるべき集合は「鳴る時刻が今より後（何日先でも）・enabled・未完了・生きている」だけ', () => {
  const { s, ids } = withReminders([
    { at: '2026-12-20T12:00' },                          // 0 ちょうど今：含めない（今より後だけ）
    { at: '2026-12-20T12:01' },                          // 1 含める
    { at: '2026-01-01T00:00' },                          // 2 過去
    { at: '2027-01-03T12:00' },                          // 3 14日後
    { at: '2029-06-01T12:00' },                          // 4 数年先も含める（H-X87。前は 14 日で打ち切っていた）
    { at: '2026-12-25T09:00', extra: { enabled: false } }, // 5 無効
    { at: '2026-12-25T10:00', done: true },              // 6 完了
    { at: '2026-12-25T11:00', deleted: true },           // 7 削除
    { at: '2026-12-26T09:00' },                          // 8 含める
  ]);
  const p = plan({ state: s });
  assert.equal(p.kind, 'sync');
  assert.deepEqual(p.desired.map((d) => d.reminderId), [ids[1], ids[8], ids[3], ids[4]], '早い順');
  assert.deepEqual(p.cancel, []);
  assert.deepEqual(p.schedule, p.desired);
  assert.equal(p.desired[0].fireAt, '2026-12-20T12:01:00.000Z');
});

test('あるべき集合は早い順に 50 件まで（51件目は予約しない）', () => {
  assert.equal(Limits.notificationMaxScheduled, 50);
  assert.equal(Limits.notificationWindowDays, undefined);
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
  // 予定の名前も通知の文に入るので、名前だけ変えても予約し直す
  const renamedEvent = { ...r.state, events: r.state.events.map((e) => ({ ...e, title: 'Lunch' })) };
  const p5 = plan({ state: renamedEvent, scheduled });
  assert.deepEqual([p5.cancel.length, p5.schedule.map((d) => d.eventTitle)], [1, ['Lunch']]);
  // sig の無い控え（kv の形が時刻だけ）は時刻だけで比べる
  const noSig = plan({ state: renamed, scheduled: { [r.value.id]: { osId: 'os-1', fireAt: p1.desired[0].fireAt } } });
  assert.deepEqual([noSig.cancel, noSig.schedule], [[], []]);
});

test('H-X87：数年先・時刻にならない値・壊れた日付で落ちない。50 件ちょうどと 49・51 件の境目、同じ時刻は id の順', () => {
  for (const n of [49, 50, 51]) {
    const { s } = withReminders(Array.from({ length: n }, () => ({ at: '2031-02-03T09:00' })));
    const d = plan({ state: s }).desired;
    assert.equal(d.length, Math.min(n, 50), `${n}`);
    assert.deepEqual(d.map((x) => x.reminderId), d.map((x) => x.reminderId).sort((a, b) => a.localeCompare(b)), `${n}：同じ時刻は id の順`);
  }
  const { s } = withReminders([{ at: '9999-12-31T23:59' }, { at: '2026-12-21T09:00' }]);
  const broken = ['275999-01-01T00:00', 'こわれた値', '', '2026-13-45T99:99'].map((atLocal, i) => ({ ...s.reminders[1], id: `broken-${i}`, trigger: { ...s.reminders[1].trigger, atLocal } }));
  const p = plan({ state: { ...s, reminders: [...s.reminders, ...broken] } });
  assert.deepEqual(p.desired.map((x) => x.fireAt.slice(0, 4)), ['2026', '9999']);
  // 壊れた相対の分数は、日付にならない時刻（NaN）になる。予約に入れず、落ちない
  const ev = { id: 'ev-1', tripId: 1, kind: 'other', title: 'e', startsLocal: '2026-12-22T09:00', endsLocal: null, tz: 'UTC', allDay: false, placeId: null, memo: '', createdAt: s.reminders[0].createdAt, updatedAt: s.reminders[0].createdAt, deletedAt: null };
  const huge = { ...s.reminders[1], id: 'huge', target: { type: 'event', eventId: 'ev-1' }, trigger: { kind: 'relative', offsetMinutes: 1e20 } };
  assert.deepEqual(plan({ state: { ...s, events: [ev], reminders: [huge] } }).desired, []);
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

// ─── H-X25：終了した（アーカイブ済み）旅行のリマインダーは鳴らさない（endedTripIds） ───────────────────────────────
// `isReminderActive` は旅行の状態を知らない（旅行は DB・Pro+ の状態はファイル）ので、計画の側で `endedTripIds`（DB の `archived_at IS NOT NULL` の id）を受けて除く。
// 行（データ）は消さない。旅行を再開（アーカイブを戻す）すると次の計画で戻る。枠（notificationMaxScheduled 件）には数えない。

/** 旅行1と旅行2のリマインダー（絶対時刻・UTC）。ids = [A1, B1, A2, B2]（A＝旅行1・B＝旅行2） */
function twoTrips() {
  return withReminders([
    { at: '2026-12-21T09:00', title: 'A1' },
    { at: '2026-12-22T09:00', title: 'B1', extra: { tripId: 2 } },
    { at: '2026-12-23T09:00', title: 'A2' },
    { at: '2026-12-24T09:00', title: 'B2', extra: { tripId: 2 } },
  ]);
}
const entriesOf = (p) => Object.fromEntries(p.desired.map((d, i) => [d.reminderId, { osId: `os-${i}`, fireAt: d.fireAt, sig: d.sig }]));

test('H-X25：終了した旅行のリマインダーは予約の計画（desired・schedule）に入らない。終了していない旅行のは今と同じ中身・行は残る・入力は書き換えない', () => {
  const { s, ids } = twoTrips();
  const before = JSON.stringify(s);
  const none = plan({ state: s });
  assert.deepEqual(none.desired.map((d) => d.reminderId), ids, '終了した旅行が無い時は4件とも');
  const p = plan({ state: s, endedTripIds: new Set([2]) });
  assert.equal(p.kind, 'sync');
  assert.deepEqual(p.desired.map((d) => d.reminderId), [ids[0], ids[2]], '旅行2（終了）のものは入らない');
  assert.deepEqual(p.schedule.map((d) => d.reminderId), [ids[0], ids[2]], '予約もしない');
  for (const d of p.desired) assert.deepEqual(d, none.desired.find((x) => x.reminderId === d.reminderId), '終了していない旅行のものは今までと同じ中身');
  assert.equal(JSON.stringify(s), before, '入力の状態を書き換えない');
  assert.equal(s.reminders.length, 4, '行は消さない');
  // 全部の旅行が終了している時は、何も予約しない（sync のまま・keep や cancel_all にはならない）
  assert.deepEqual(plan({ state: s, endedTripIds: new Set([1, 2]) }), { kind: 'sync', cancel: [], schedule: [], desired: [] });
  // 単独の desiredNotifications も同じ規則（第3引数）
  assert.deepEqual(N.desiredNotifications(s, NOW, new Set([2])).map((d) => d.reminderId), [ids[0], ids[2]]);
});

test('H-X25：isReminderActive は変えない（旅行の状態を見ない）。終了した旅行のリマインダーも、判定は真のまま・鳴る時刻も同じ', () => {
  const { s, ids } = twoTrips();
  for (const id of ids) {
    const r = s.reminders.find((x) => x.id === id);
    assert.equal(Reminders.isReminderActive(s, r), true, id);
    assert.notEqual(Reminders.reminderFireAt(s, r), null, id);
  }
});

test('H-X25：予約済みの終了した旅行のリマインダーは、次の計画で取り消す（残すものは取り消さない・osId はそのまま）', () => {
  const { s, ids } = twoTrips();
  const scheduled = entriesOf(plan({ state: s })); // 終了する前：4件とも予約済み
  assert.equal(Object.keys(scheduled).length, 4);
  const p = plan({ state: s, scheduled, endedTripIds: new Set([2]) });
  assert.equal(p.kind, 'sync');
  assert.deepEqual(p.cancel, [ids[1], ids[3]].sort().map((reminderId) => ({ reminderId, osId: scheduled[reminderId].osId })), '旅行2のものだけ取り消す');
  assert.deepEqual(p.schedule, [], '残る2件は予約し直さない');
  assert.deepEqual(p.desired.map((d) => d.reminderId), [ids[0], ids[2]]);
});

test('H-X25：旅行を再開（アーカイブを戻して集合から外す）と、次の計画で再び予約される。終了している間に取り消した予約は戻らない（新しく予約する）', () => {
  const { s, ids } = twoTrips();
  const whileEnded = plan({ state: s, endedTripIds: new Set([2]) });
  const scheduled = entriesOf(whileEnded); // 終了している間の予約（旅行1の2件だけ）
  const resumed = plan({ state: s, scheduled, endedTripIds: new Set() });
  assert.deepEqual(resumed.cancel, [], '旅行1の予約は残す');
  assert.deepEqual(resumed.schedule.map((d) => d.reminderId), [ids[1], ids[3]], '旅行2（再開）のものを予約する');
  assert.deepEqual(resumed.desired.map((d) => d.reminderId), ids);
  // 別の旅行の id だけを集合に入れても、再開した旅行には影響しない
  assert.deepEqual(plan({ state: s, scheduled, endedTripIds: new Set([3]) }).schedule.map((d) => d.reminderId), [ids[1], ids[3]]);
});

test('H-X25：関係の無い id（リマインダーの無い旅行・存在しない旅行）だけの集合は、空の集合と同じ結果（deepEqual）。完了・無効の規則も今のまま（数年先でなければ日数では切らない）', () => {
  const { s } = withReminders([
    { at: '2026-12-21T09:00' }, { at: '2026-12-22T09:00', done: true }, { at: '2026-12-23T09:00', extra: { enabled: false } }, { at: '2027-03-01T09:00' }, { at: '2026-12-24T09:00', deleted: true },
    { at: '2026-12-25T09:00', extra: { tripId: 2 } },
  ]);
  const scheduled = entriesOf(plan({ state: s }));
  const base = plan({ state: s, scheduled });
  for (const ended of [new Set(), new Set([3]), new Set([99, 100, -1])]) assert.deepEqual(plan({ state: s, scheduled, endedTripIds: ended }), base);
  assert.deepEqual(base.desired.map((d) => d.title), ['r', 'r', 'r'], '未完了・有効・生きている（旅行1の近い物と 2 か月より先の物・旅行2の1件。H-X87 で日数の窓を無くした）');
  // 旅行2を終了すると、完了・無効などの規則は変えずに旅行2の1件だけが減る
  assert.equal(plan({ state: s, scheduled, endedTripIds: new Set([2]) }).desired.length, 2);
});

test('H-X25：終了した旅行のものは枠（notificationMaxScheduled 件）を使わない（終了した旅行に早い時刻の物が50件以上あっても、終了していない旅行の物が予約される）', () => {
  const early = Array.from({ length: Limits.notificationMaxScheduled + 5 }, (_, i) => ({
    at: `2026-12-21T${String(Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}`, title: `ended-${i}`, extra: { tripId: 2 },
  }));
  const { s } = withReminders([...early, { at: '2026-12-30T09:00', title: 'mine' }]);
  const p = plan({ state: s, endedTripIds: new Set([2]) });
  assert.deepEqual(p.desired.map((d) => d.title), ['mine'], '終了した旅行の55件は枠に数えない');
  assert.deepEqual(p.schedule.map((d) => d.title), ['mine']);
  // 対照：終了していないと枠（50件）が早い方で埋まり、遅い 'mine' は入らない（除外が「枠を数えた後」だと、ここで 'mine' が消える）
  const q = plan({ state: s });
  assert.equal(q.desired.length, Limits.notificationMaxScheduled);
  assert.ok(!q.desired.some((d) => d.title === 'mine'));
  // 既に50件が予約済み（終了前）なら、終了した後の計画で全部取り消し、'mine' を予約する
  const scheduled = entriesOf(q);
  const r = plan({ state: s, scheduled, endedTripIds: new Set([2]) });
  assert.equal(r.cancel.length, Limits.notificationMaxScheduled);
  assert.deepEqual(r.schedule.map((d) => d.title), ['mine']);
});

test('H-X25：集合を読むのは sync の時だけ（full でない・読み込みが ok でない時の cancel_all・keep は旅行の状態に依らず、集合が無くても投げない）。渡し忘れは sync では黙って通らない（投げる）', () => {
  const { s } = twoTrips();
  const bare = { state: s, now: NOW, scheduled: { r1: { osId: 'o1', fireAt: '2026-12-21T09:00:00.000Z' } } }; // endedTripIds を渡さない（JS からの渡し忘れ）
  assert.deepEqual(N.planNotifications({ ...bare, access: 'read_only', loadStatus: OK }), { kind: 'cancel_all', cancel: [{ reminderId: 'r1', osId: 'o1' }] });
  assert.deepEqual(N.planNotifications({ ...bare, access: 'full', loadStatus: { status: 'loading' } }), { kind: 'keep' });
  assert.throws(() => N.planNotifications({ ...bare, access: 'full', loadStatus: OK }), TypeError, 'sync で渡し忘れると、空の集合として黙って通らない');
  assert.throws(() => N.desiredNotifications(s, NOW), TypeError);
});
