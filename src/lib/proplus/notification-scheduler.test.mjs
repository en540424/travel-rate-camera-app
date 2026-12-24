/**
 * 通知の予約の実行（W-16b・設計書 §5-4）。本物の `notification-scheduler.ts`・`planNotifications`・engine を、偽の OS の口と偽のファイルで動かす。
 * 実機の通知は見ない。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createFakeEnv } from './proplus-fake-io.mjs';
import { Reminders } from './proplus-v2-fixtures.mjs';

const N = await import('./notification-scheduler.ts');
const Signal = await import('./notification-signal.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const NOW = Date.parse('2026-12-20T03:00:00.000Z');
const KEY = C.PROPLUS_KV_KEYS.notifications;
const L = C.makeNativeLayout('file:///d/');
const flush = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};
const osId = (r) => N.notificationId(r);

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

/** 偽の OS。`fail[op]`：投げる番号の集合か true。`hang[op]`：返らない。返した `held` を流すと、その時点で効く */
function fakePort() {
  const os = new Map();
  const calls = [];
  const fail = {};
  const hang = {};
  const held = [];
  const permission = { value: 'granted', after: 'granted' };
  let tap = null;
  const run = (op, id, effect) => {
    calls.push(id === undefined ? op : `${op} ${id}`);
    const bad = fail[op] === true || fail[op]?.has?.(id);
    if (bad) return Promise.reject(new Error(`EOS ${op}`));
    if (hang[op] === true || hang[op]?.has?.(id)) {
      const d = deferred();
      held.push({ op, id, land: () => d.resolve(effect()) });
      return d.promise;
    }
    return Promise.resolve(effect());
  };
  const port = {
    schedule: (n) => run('schedule', n.id, () => void os.set(n.id, { title: n.title, body: n.body, date: n.date.toISOString() })),
    cancel: (id) => run('cancel', id, () => void os.delete(id)),
    cancelAll: () => run('cancelAll', undefined, () => os.clear()),
    listIds: () => run('listIds', undefined, () => [...os.keys()]),
    getPermission: () => run('getPermission', undefined, () => permission.value),
    requestPermission: () => run('requestPermission', undefined, () => (permission.value = permission.after)),
    addTapListener: (cb) => {
      tap = cb;
      return () => (tap = null);
    },
  };
  const count = (op) => calls.filter((c) => c === op || c.startsWith(`${op} `)).length;
  return { port, os, calls, fail, hang, held, permission, count, tap: (id) => tap?.(id) };
}

const at = (days) => {
  const d = new Date(NOW + days * 86_400_000);
  return d.toISOString().slice(0, 16);
};

async function world(t, { access = 'full', tripIds = [1] } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: NOW });
  const env = createFakeEnv();
  const p = fakePort();
  const scheduler = N.createNotificationScheduler(p.port);
  let n = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: false, now: () => new Date(), newId: () => `id${++n}`, getT: () => tJa,
    hooks: {
      cancelNotifications: (c) => scheduler.cancel(c),
      cancelAllNotifications: () => scheduler.cancelAll(engine.getState().data),
    },
  });
  engine.setAccess('full');
  await engine.load();
  const ended = new Set();
  const facts = async () => ({ data: engine.getState().data, plan: (s) => engine.planNotifications(s, ended) });
  const add = async (days = 1, over = {}) => {
    const r = await engine.apply((s, c) => Reminders.addReminder(s, {
      tripId: tripIds[0], target: { type: 'none' }, title: `T${n}`, trigger: { kind: 'absolute', atLocal: at(days), tz: 'UTC' }, ...over,
    }, c));
    assert.equal(r.ok, true, JSON.stringify(r));
    return r.value.id;
  };
  engine.setAccess(access === 'full' ? 'full' : access);
  const sync = async (f = facts) => {
    await scheduler.sync(env.kv, f);
    await flush();
  };
  const map = () => JSON.parse(env.kvStore.get(KEY) ?? 'null');
  const tick = async (ms) => {
    await flush();
    t.mock.timers.tick(ms);
    await flush();
  };
  /** 返らない呼び出しがある仕事を、時間を進めて終わらせる */
  const drive = async (job) => {
    let done = false;
    let error;
    job.then(() => (done = true), (e) => {
      done = true;
      error = e;
    });
    for (let i = 0; i < 400 && !done; i++) await tick(500);
    assert.equal(done, true, 'job did not finish');
    await flush();
    return error;
  };
  return { env, ...p, scheduler, engine, ended, facts, add, sync, map, tick, drive };
}

test('差分だけを予約・取り消し。番号はリマインダーから決まる。本文は予定の名前', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  const b = await w.add(2);
  await w.sync();
  assert.deepEqual([...w.os.keys()], [osId(a), osId(b)]);
  assert.equal(w.os.get(osId(a)).body, '');
  assert.deepEqual(Object.keys(w.map()), [a, b]);
  w.calls.length = 0;
  await w.sync();
  assert.equal(w.count('schedule') + w.count('cancel'), 0);
  await w.engine.apply((s, c) => Reminders.updateReminder(s, a, { title: 'new' }, c));
  await w.engine.apply((s, c) => Reminders.deleteReminder(s, b, c));
  await w.sync();
  assert.deepEqual(w.calls.filter((c) => /^(schedule|cancel) /.test(c)), [`cancel ${osId(b)}`, `schedule ${osId(a)}`]);
  assert.equal(w.os.get(osId(a)).title, 'new');
  assert.deepEqual(Object.keys(w.map()), [a]);
});

test('予定のリマインダーの本文は予定の名前', async (t) => {
  const w = await world(t);
  const ev = { id: 'e1', tripId: 1, kind: 'other', title: 'DINNER', startsLocal: at(2), endsLocal: null, tz: 'UTC', allDay: false, placeId: null, memo: '', createdAt: at(0), updatedAt: at(0), deletedAt: null };
  await w.engine.apply((s) => ({ ok: true, state: { ...s, events: [ev] }, value: null }));
  const a = await w.add(1, { target: { type: 'event', eventId: 'e1' }, trigger: { kind: 'relative', offsetMinutes: 60 } });
  await w.sync();
  assert.equal(w.os.get(osId(a)).body, 'DINNER');
});

test('50件・14日の窓。窓は時間が進むと次の同期で進む', async (t) => {
  const w = await world(t);
  const ids = [];
  for (let i = 0; i < 52; i++) ids.push(await w.add(1 + i * 0.01));
  const late = await w.add(15);
  await w.sync();
  assert.equal(w.os.size, 50);
  assert.equal(w.os.has(osId(ids[50])), false);
  t.mock.timers.setTime(NOW + 2 * 86_400_000);
  w.os.clear(); // 鳴った分は OS から消える
  await w.sync();
  assert.deepEqual([...w.os.keys()], [osId(late)]);
  assert.deepEqual(Object.keys(w.map()), [late]);
});

test('full でなければ自分の予約を全部取り消す（対応表に無い物・壊れた対応表でも）。他の番号は触らない', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  await w.sync();
  w.os.set(osId('orphan'), {});
  w.os.set('other-app-thing', {});
  w.engine.setAccess('read_only');
  await w.sync();
  assert.deepEqual([...w.os.keys()], ['other-app-thing']);
  assert.deepEqual(w.map(), {});
  w.os.set(osId(a), {});
  w.env.kvStore.set(KEY, '{broken');
  await w.sync();
  assert.deepEqual([...w.os.keys()], ['other-app-thing']);
});

test('ok でない時・材料が無い時は、OS の口を1回も呼ばない（J-6）', async (t) => {
  const w = await world(t);
  await w.add(1);
  await w.sync();
  const before = w.env.kvStore.get(KEY);
  w.calls.length = 0;
  for (const loadStatus of [{ status: 'loading' }, { status: 'empty' }, { status: 'blocked', reason: 'read_error' }]) {
    const P = await import('./proplus-notifications-core.ts');
    await w.sync(async () => ({ data: w.engine.getState().data, plan: (scheduled) => P.planNotifications({ state: w.engine.getState().data, access: 'full', loadStatus, now: new Date(), scheduled, endedTripIds: w.ended }) }));
  }
  assert.equal(w.count('schedule') + w.count('cancel') + w.count('cancelAll') + w.count('getPermission'), 0);
  w.calls.length = 0;
  await w.sync(async () => null);
  await w.sync(async () => {
    throw new Error('db');
  });
  assert.deepEqual(w.calls, []);
  assert.equal(w.env.kvStore.get(KEY), before);
});

test('終了した旅行は取り消す。再開で戻る', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  await w.sync();
  w.ended.add(1);
  await w.sync();
  assert.equal(w.os.size, 0);
  w.ended.delete(1);
  await w.sync();
  assert.deepEqual([...w.os.keys()], [osId(a)]);
});

test('一覧との照らし合わせ：OS に無ければ予約し直す。対応表に無い自分の番号は、要る物は上書き・要らない物は取り消し。一覧が読めなければ差分だけ', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  await w.sync();
  w.os.delete(osId(a));
  await w.sync();
  assert.ok(w.os.has(osId(a)));
  w.env.kvStore.delete(KEY);
  w.os.set(osId('gone'), {});
  w.calls.length = 0;
  await w.sync();
  assert.deepEqual([...w.os.keys()], [osId(a)]);
  assert.equal(w.count(`cancel ${osId(a)}`), 0);
  assert.deepEqual(Object.keys(w.map()), [a]);
  w.os.clear();
  w.os.set(osId('gone'), {});
  w.fail.listIds = true;
  w.calls.length = 0;
  await w.sync();
  assert.equal(w.count('schedule') + w.count('cancel'), 0);
});

test('許可が無い時は予約しない。後で付いたら予約する。失ったら対応表を実体に合わせ、要らない物は取り消す', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  w.permission.value = 'undetermined';
  await w.sync();
  assert.equal(w.count('schedule'), 0);
  assert.equal(w.count('requestPermission'), 0);
  w.permission.value = 'granted';
  await w.sync();
  const b = await w.add(2);
  await w.sync();
  w.permission.value = 'denied';
  w.os.delete(osId(b));
  await w.engine.apply((s, c) => Reminders.updateReminder(s, a, { title: 'x' }, c));
  w.calls.length = 0;
  await w.sync();
  assert.equal(w.count('schedule'), 0);
  assert.equal(w.os.size, 0);
  assert.deepEqual(w.map(), {});
});

test('予約・取り消しの失敗は他を止めない。成功した分だけ対応表に書き、次の契機でやり直す', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  const b = await w.add(2);
  w.fail.schedule = new Set([osId(a)]);
  await w.sync();
  assert.deepEqual(Object.keys(w.map()), [b]);
  delete w.fail.schedule;
  await w.sync();
  assert.deepEqual(Object.keys(w.map()).sort(), [a, b].sort());
  w.ended.add(1);
  w.fail.cancel = new Set([osId(a)]);
  await w.sync();
  assert.deepEqual(Object.keys(w.map()), [a]);
  delete w.fail.cancel;
  await w.sync();
  assert.deepEqual([w.os.size, w.map()], [0, {}]);
});

test('置き換えの予約が失敗したら、古い時刻の予約は残さない', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  await w.sync();
  await w.engine.apply((s, c) => Reminders.updateReminder(s, a, { trigger: { kind: 'absolute', atLocal: at(3), tz: 'UTC' } }, c));
  w.fail.schedule = true;
  await w.sync();
  assert.deepEqual([w.os.size, w.map()], [0, {}]);
});

test('返らない予約：列は進み、他は予約される。遅れて効いたら合図を出し、次の同期で取り込む', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  const b = await w.add(2);
  let signals = 0;
  const stop = Signal.onNotificationSyncRequest(() => signals++);
  t.after(stop);
  w.hang.schedule = new Set([osId(a)]);
  await w.drive(w.scheduler.sync(w.env.kv, w.facts));
  assert.deepEqual(Object.keys(w.map()), [b]);
  w.held[0].land();
  await flush();
  assert.equal(signals, 1);
  delete w.hang.schedule;
  await w.sync();
  assert.deepEqual(Object.keys(w.map()).sort(), [a, b].sort());
});

test('返らない予約が、同じ番号を予約し直した後で効いたら、取り消して今の中身で予約し直す', async (t) => {
  const w = await world(t);
  const a = await w.add(1, { title: 'old' });
  w.hang.schedule = true;
  await w.drive(w.scheduler.sync(w.env.kv, w.facts));
  delete w.hang.schedule;
  await w.engine.apply((s, c) => Reminders.updateReminder(s, a, { title: 'new', trigger: { kind: 'absolute', atLocal: at(3), tz: 'UTC' } }, c));
  await w.sync();
  let signals = 0;
  const stop = Signal.onNotificationSyncRequest(() => signals++);
  t.after(stop);
  w.held[0].land();
  await flush();
  assert.equal(signals, 1);
  await w.sync();
  assert.deepEqual([w.os.get(osId(a)).title, w.os.get(osId(a)).date.slice(0, 16)], ['new', at(3)]);
});

test('返らない取り消しが後で効いたら合図を出し、また要るようになった予約は次の同期で戻る（同期の中・削除の口の両方）', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  await w.sync();
  let signals = 0;
  const stop = Signal.onNotificationSyncRequest(() => signals++);
  t.after(stop);
  const paths = {
    sync: async () => {
      w.ended.add(1);
      await w.drive(w.scheduler.sync(w.env.kv, w.facts));
      w.ended.delete(1);
    },
    port: async () => assert.ok(await w.drive(w.scheduler.cancel([{ reminderId: a, osId: osId(a) }]))),
  };
  for (const [name, run] of Object.entries(paths)) {
    w.hang.cancel = true;
    await run();
    delete w.hang.cancel;
    await w.sync();
    signals = 0;
    w.held.shift().land();
    await flush();
    assert.equal(w.os.has(osId(a)), false, name);
    assert.equal(signals, 1, name);
    await w.sync();
    assert.equal(w.os.has(osId(a)), true, name);
  }
});

test('返らない一覧・許可・kv でも列は止まらない', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  w.hang.listIds = true;
  w.hang.getPermission = true;
  await w.drive(w.scheduler.sync(w.env.kv, w.facts));
  assert.equal(w.os.size, 0);
  delete w.hang.listIds;
  delete w.hang.getPermission;
  await w.drive(w.scheduler.sync({ ...w.env.kv, get: () => new Promise(() => {}) }, w.facts));
  assert.deepEqual([...w.os.keys()], [osId(a)]);
  await w.drive(w.scheduler.sync(w.env.kv, () => new Promise(() => {})));
});

test('同時の契機20回：同期はまとまり、OS への予約は二重にならない。走っている間の変化は最後の状態で流す', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  w.hang.listIds = true;
  const first = w.scheduler.sync(w.env.kv, w.facts);
  await flush();
  const b = await w.add(2);
  const rest = Array.from({ length: 20 }, () => w.scheduler.sync(w.env.kv, w.facts));
  assert.equal(new Set(rest).size, 1);
  delete w.hang.listIds;
  w.held[0].land();
  await first;
  await Promise.all(rest);
  assert.equal(w.count(`schedule ${osId(a)}`), 1);
  assert.equal(w.count(`schedule ${osId(b)}`), 1);
  assert.equal(w.count('listIds'), 2);
});

test('全データの削除：取り消しの後・手順の途中の同期が、消したリマインダーを予約し直さない', async (t) => {
  const w = await world(t);
  await w.add(1);
  await w.sync();
  const remove = w.env.kv.remove;
  w.env.kv.remove = async (k) => {
    // OS を全部取り消した直後（対応表を消す前）に、前面復帰の同期が来る
    if (k === KEY) {
      await w.scheduler.sync(w.env.kv, w.facts);
      assert.equal(w.os.size, 0, '手順の途中');
    }
    return remove(k);
  };
  assert.deepEqual(await w.engine.deleteAll({ confirmed: true }), { ok: true });
  await flush();
  await w.sync();
  assert.equal(w.os.size, 0);
  assert.equal(w.map(), null);
  // 後から足した物は、また予約する
  const b = await w.add(1);
  await w.sync();
  assert.deepEqual([...w.os.keys()], [osId(b)]);
});

test('(a) 1件ずつの取り消しが失敗し続けても、全部の取り消しで削除は終わる。全部の取り消しも失敗なら未完了', async (t) => {
  const w = await world(t);
  await w.add(1);
  await w.sync();
  w.fail.cancel = true;
  w.fail.cancelAll = true;
  assert.deepEqual(await w.engine.deleteAll({ confirmed: true }), { ok: false, reason: 'failed' });
  assert.equal(w.engine.getState().deleteIncomplete, true);
  await w.sync();
  assert.equal(w.count('schedule'), 1, '未完了の間は予約しない');
  delete w.fail.cancelAll;
  assert.deepEqual(await w.engine.deleteAll({ confirmed: true }), { ok: true });
  assert.equal(w.os.size, 0);
});

test('(a) 返らない1件ずつの取り消しでも、全部の取り消しは engine の上限の中で呼ばれる', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 12; i++) await w.add(1 + i * 0.01);
  await w.sync();
  w.hang.cancel = true;
  let result;
  await w.drive(w.engine.deleteAll({ confirmed: true }).then((r) => (result = r)));
  assert.deepEqual(result, { ok: true });
  assert.equal(w.os.size, 0);
});

test('返らない全部の取り消し：削除は未完了。終わるまで新しい予約を始めず、後で効いたら合図を出して合わせ直す', async (t) => {
  const w = await world(t);
  await w.add(1);
  await w.sync();
  let signals = 0;
  const stop = Signal.onNotificationSyncRequest(() => signals++);
  t.after(stop);
  w.hang.cancelAll = true;
  let result;
  await w.drive(w.engine.deleteAll({ confirmed: true }).then((r) => (result = r)));
  assert.deepEqual(result, { ok: false, reason: 'failed' });
  await w.engine.load(); // 印の続きも返らない口で止まる（上限で失敗）
  const b = 'bbb';
  const data = { ...w.engine.getState().data, reminders: [{ id: b, tripId: 1, target: { type: 'none' }, title: 'n', trigger: { kind: 'absolute', atLocal: at(1), tz: 'UTC' }, enabled: true, doneAt: null, doneChangedAt: null, createdAt: at(0), updatedAt: at(0), deletedAt: null }] };
  const P = await import('./proplus-notifications-core.ts');
  const fresh = async () => ({ data, plan: (scheduled) => P.planNotifications({ state: data, access: 'full', loadStatus: { status: 'ok' }, now: new Date(), scheduled, endedTripIds: w.ended }) });
  await w.drive(w.scheduler.sync(w.env.kv, fresh));
  assert.equal(w.os.has(osId(b)), false);
  w.held.filter((h) => h.op === 'cancelAll').forEach((h) => h.land());
  await flush();
  assert.ok(signals >= 1);
  await w.sync(fresh);
  assert.equal(w.os.has(osId(b)), true);
});

test('返らない予約が全データの削除の後で効いたら、その番号を取り消す', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  w.hang.schedule = true;
  const running = w.scheduler.sync(w.env.kv, w.facts);
  await flush();
  let result;
  await w.drive(w.engine.deleteAll({ confirmed: true }).then((r) => (result = r)));
  await running;
  assert.deepEqual(result, { ok: true });
  w.held[0].land();
  await flush();
  assert.equal(w.os.has(osId(a)), false);
});

test('削除は走っている同期を待たせ過ぎない：同期は次の呼び出しの前に降り、対応表を書かない', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 10; i++) await w.add(1 + i * 0.01);
  w.hang.schedule = true;
  const running = w.scheduler.sync(w.env.kv, w.facts);
  await flush();
  let result;
  await w.drive(w.engine.deleteAll({ confirmed: true }).then((r) => (result = r)));
  await running;
  assert.deepEqual(result, { ok: true });
  assert.equal(w.count('schedule'), 1);
  assert.equal(w.map(), null);
});

test('PX-07 の1件の取り消しが来たら、走っている同期は次の呼び出しの前に降りる', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 5; i++) await w.add(1 + i * 0.01);
  w.hang.schedule = true;
  const running = w.scheduler.sync(w.env.kv, w.facts);
  await flush();
  await w.drive(w.scheduler.cancel([{ reminderId: 'x', osId: 'x' }]));
  await running;
  assert.deepEqual([w.count('schedule'), w.count('cancel x'), w.map()], [1, 1, null]);
});

test('PX-07：1件ずつの取り消し。成功した分だけ対応表から外れ、失敗・返らないは残る', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  const b = await w.add(2);
  await w.sync();
  const read = async () => ({ kind: 'ok', records: [] });
  w.fail.cancel = new Set([osId(a)]);
  const r = await w.engine.purgeTrip(1, read);
  assert.equal(r.status, 'left');
  assert.deepEqual(r.left, ['notifications']);
  assert.deepEqual(Object.keys(w.map()), [a]);
  assert.equal(w.os.has(osId(b)), false);
  delete w.fail.cancel;
  await w.sync();
  assert.deepEqual([w.os.size, w.map()], [0, {}]);
});

test('1件の取り消しの口は、失敗を投げる（残りは試す）。返らなくても上限で終わる', async (t) => {
  const w = await world(t);
  w.fail.cancel = new Set(['x']);
  await assert.rejects(w.scheduler.cancel([{ reminderId: 'x', osId: 'x' }, { reminderId: 'y', osId: 'y' }]));
  assert.equal(w.count('cancel y'), 1);
  delete w.fail.cancel;
  w.hang.cancel = true;
  const error = await w.drive(w.scheduler.cancel([{ reminderId: 'x', osId: 'x' }, { reminderId: 'y', osId: 'y' }, { reminderId: 'z', osId: 'z' }]));
  assert.ok(error instanceof E.ProPlusHookTimeoutError);
});

test('押した時は自分の番号の通知だけ。許可を求めるのは requestPermission だけで、後で合図を出す', async (t) => {
  const w = await world(t);
  let taps = 0;
  const off = w.scheduler.onTap(() => taps++);
  w.tap('other');
  w.tap(osId('a'));
  assert.equal(taps, 1);
  off();
  let signals = 0;
  const stop = Signal.onNotificationSyncRequest(() => signals++);
  t.after(stop);
  w.permission.value = 'undetermined';
  assert.equal(await w.scheduler.permission(), 'undetermined');
  assert.equal(w.count('requestPermission'), 0);
  w.permission.after = 'denied';
  assert.equal(await w.scheduler.requestPermission(), 'denied');
  assert.equal(signals, 1);
});
