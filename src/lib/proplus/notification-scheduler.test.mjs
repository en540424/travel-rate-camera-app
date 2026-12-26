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
  /** もう出ている通知の番号 */
  const shown = new Set();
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
    schedule: (n) => run('schedule', n.id, () => void os.set(n.id, { title: n.title, body: n.body, date: n.date.toISOString(), data: n.data })),
    cancel: (id) => run('cancel', id, () => void os.delete(id)),
    cancelAll: () => run('cancelAll', undefined, () => os.clear()),
    listScheduled: () => run('listScheduled', undefined, () => [...os].map(([id, v]) => ({ id, ...v.data }))),
    listPresented: () => run('listPresented', undefined, () => [...shown].map((id) => ({ id }))),
    dismiss: (id) => run('dismiss', id, () => void shown.delete(id)),
    getPermission: () => run('getPermission', undefined, () => permission.value),
    requestPermission: () => run('requestPermission', undefined, () => (permission.value = permission.after)),
    addTapListener: (cb) => {
      tap = cb;
      return () => (tap = null);
    },
  };
  const count = (op) => calls.filter((c) => c === op || c.startsWith(`${op} `)).length;
  return { port, os, shown, calls, fail, hang, held, permission, count, tap: (id) => tap?.(id) };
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

test('近い順に50件（日数の窓は無い）。鳴った分は、次の同期で残りが入る', async (t) => {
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

/** 10 日後から少しずつ後に鳴る 50 件を予約した状態 */
async function full(t) {
  const w = await world(t);
  const ids = [];
  for (let i = 0; i < 50; i++) ids.push(await w.add(10 + i * 0.01));
  await w.sync();
  assert.equal(w.os.size, 50);
  return { w, ids };
}
const addMany = async (w, n, from, step) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push(await w.add(from + i * step));
  return out;
};
const has = (w, list) => list.map((id) => w.os.has(osId(id)));
const all = (n, v = true) => Array.from({ length: n }, () => v);

test('取り消しに失敗した物が残っても、鳴るべき 50 件は全部予約する（50 件を超える）。失敗が消えれば 50 件', async (t) => {
  const { w, ids } = await full(t);
  const early = await addMany(w, 3, 1, 1);
  w.fail.cancel = new Set([osId(ids[47]), osId(ids[48])]);
  await w.sync();
  // 画面が「予約済み」とみなす物（早い 3 件と、元の 47 件）は全部在る。多いのは取り消せない 2 件だけ
  assert.deepEqual([w.os.size, ...has(w, [...early, ...ids.slice(0, 47)])], [52, ...all(50)]);
  w.fail.cancel = new Set();
  await w.sync();
  assert.deepEqual([w.os.size, ...has(w, early)], [50, true, true, true]);
  // 枠がいっぱいでも、同じ番号の置き換え（題名の変更）は予約し直す
  await w.engine.apply((s, c) => Reminders.updateReminder(s, early[0], { title: 'new' }, c));
  await w.sync();
  assert.equal(w.os.get(osId(early[0])).title, 'new');
});

test('OS の上限（64 件）に達したら、取り消せる遠い物を外してから早い物を入れる', async (t) => {
  const { w, ids } = await full(t);
  const early = await addMany(w, 16, 1, 0.01);
  w.fail.cancel = new Set(ids.slice(34).map(osId));
  await w.sync();
  assert.deepEqual([w.os.size, ...has(w, early)], [64, ...all(16)]);
  assert.deepEqual(has(w, [ids[31], ids[32], ids[33]]), [true, false, false]);
});

test('どれも取り消せない時：早い物から OS の上限（64 件）まで入れる', async (t) => {
  const { w } = await full(t);
  w.fail.cancel = true;
  const early = await addMany(w, 20, 1, 0.01);
  await w.sync();
  assert.deepEqual([w.os.size, ...has(w, early)], [64, ...all(14), ...all(6, false)]);
});

test('取り消しが返らない時は、枠を空ける相手を 1 件だけ試す', async (t) => {
  const { w } = await full(t);
  w.hang.cancel = true;
  await addMany(w, 16, 1, 0.01);
  const before = w.count('cancel');
  const job = w.sync();
  await w.drive(job);
  await job;
  // 外れる 16 件の取り消しと、枠を空ける相手の 1 件
  assert.deepEqual([w.count('cancel') - before, w.os.size], [17, 64]);
});

test('置き換えに失敗して取り消した分の枠は、次に入れる物が使う（ほかの予約を外さない）', async (t) => {
  const { w, ids } = await full(t);
  await w.engine.apply((s, c) => Reminders.updateReminder(s, ids[0], { title: 'new' }, c));
  const added = await addMany(w, 15, 10.001, 0.0001);
  w.fail.cancel = new Set(ids.slice(35).map(osId));
  const schedule = w.port.schedule;
  w.port.schedule = async (n) => {
    if (n.id === osId(ids[0])) throw new Error('x');
    await schedule(n);
  };
  await w.sync();
  assert.deepEqual([w.os.size, ...has(w, [...added, ids[34]])], [64, ...all(16)]);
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
  w.fail.listScheduled = true;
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
  w.hang.listScheduled = true;
  w.hang.getPermission = true;
  await w.drive(w.scheduler.sync(w.env.kv, w.facts));
  assert.equal(w.os.size, 0);
  delete w.hang.listScheduled;
  delete w.hang.getPermission;
  await w.drive(w.scheduler.sync({ ...w.env.kv, get: () => new Promise(() => {}) }, w.facts));
  assert.deepEqual([...w.os.keys()], [osId(a)]);
  await w.drive(w.scheduler.sync(w.env.kv, () => new Promise(() => {})));
});

test('同時の契機20回：同期はまとまり、OS への予約は二重にならない。走っている間の変化は最後の状態で流す', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  w.hang.listScheduled = true;
  const first = w.scheduler.sync(w.env.kv, w.facts);
  await flush();
  const b = await w.add(2);
  const rest = Array.from({ length: 20 }, () => w.scheduler.sync(w.env.kv, w.facts));
  assert.equal(new Set(rest).size, 1);
  delete w.hang.listScheduled;
  w.held[0].land();
  await first;
  await Promise.all(rest);
  assert.equal(w.count(`schedule ${osId(a)}`), 1);
  assert.equal(w.count(`schedule ${osId(b)}`), 1);
  assert.equal(w.count('listScheduled'), 2);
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

test('OS の中身が正：対応表と同じでも、OS の時刻・文が違えば予約し直す。data が無い・形が違う予約も予約し直す', async (t) => {
  const w = await world(t);
  const a = await w.add(5);
  await w.sync();
  const good = { ...w.os.get(osId(a)) };
  for (const data of [{ ...good.data, fireAt: new Date(NOW + 3_600_000).toISOString() }, { ...good.data, sig: 'old' }, undefined, { fireAt: 5, sig: good.data.sig }, { fireAt: good.data.fireAt }]) {
    w.os.set(osId(a), { title: 'stale', body: '', date: good.date, data });
    w.calls.length = 0;
    await w.sync();
    assert.deepEqual(w.os.get(osId(a)), good, JSON.stringify(data));
    assert.equal(w.count('cancel'), 0);
  }
  w.env.kvStore.delete(KEY);
  w.calls.length = 0;
  await w.sync();
  assert.equal(w.count('schedule'), 0, '対応表が無くても、OS の中身が合っていれば何もしない');
  assert.deepEqual(Object.keys(w.map()), [a]);
});

test('予約の data と対応表に、題名・予定の名前を入れない', async (t) => {
  const w = await world(t);
  const a = await w.add(1, { title: 'SECRET-TITLE' });
  await w.sync();
  assert.equal(JSON.stringify([w.os.get(osId(a)).data, w.env.kvStore.get(KEY)]).includes('SECRET'), false);
});

test('sync は全部済んだかを返す', async (t) => {
  const w = await world(t);
  await w.add(1);
  const run = async (f = w.facts, kv = w.env.kv) => {
    let result;
    await w.drive(w.scheduler.sync(kv, f).then((r) => (result = r)));
    return result;
  };
  for (const [name, set] of [
    ['予約の失敗', () => (w.fail.schedule = true)],
    ['一覧の失敗', () => (w.fail.listScheduled = true)],
    ['許可が読めない', () => (w.fail.getPermission = true)],
  ]) {
    w.os.clear();
    set();
    assert.equal(await run(), false, name);
    delete w.fail.schedule;
    delete w.fail.listScheduled;
    delete w.fail.getPermission;
  }
  assert.equal(await run(), true);
  assert.equal(await run(async () => null), true);
  assert.equal(await run(async () => {
    throw new Error('db');
  }), false);
  w.os.clear();
  assert.equal(await run(w.facts, { ...w.env.kv, set: () => Promise.reject(new Error('kv')) }), true, '対応表が前と同じなら書かない');
  w.env.kvStore.delete(KEY);
  assert.equal(await run(w.facts, { ...w.env.kv, set: () => Promise.reject(new Error('kv')) }), false, '対応表が書けない');
  assert.equal(await run(w.facts, { ...w.env.kv, set: () => new Promise(() => {}) }), false, '対応表の書き込みが返らない');
  w.ended.add(1);
  w.fail.cancel = true;
  assert.equal(await run(), false, '取り消しの失敗');
  delete w.fail.cancel;
  w.permission.value = 'denied';
  assert.equal(await run(), true, '断られているのは、やり直さない');
});

test('削除の口が来たら、走っている同期は次の段の前に降りる（材料・一覧の後、取り消しの輪、書く前）。待っている同期も始まらない', async (t) => {
  for (const stage of ['facts', 'listScheduled', 'cancel', 'kv.set']) {
    await t.test(stage, async (t2) => {
      const w = await world(t2);
      await w.add(1);
      await w.add(2);
      await w.sync();
      w.ended.add(1);
      w.calls.length = 0;
      const gate = deferred();
      let entered = false;
      const stop = () => {
        entered = true;
        return gate.promise;
      };
      let kv = w.env.kv;
      let facts = w.facts;
      if (stage === 'facts') facts = async () => (await stop(), w.facts());
      if (stage === 'listScheduled' || stage === 'cancel') w.hang[stage] = true;
      if (stage === 'kv.set') kv = { ...w.env.kv, set: async (k, v) => (await stop(), w.env.kv.set(k, v)) };
      const running = w.scheduler.sync(kv, facts);
      await flush();
      assert.ok(entered || w.held.length === 1, 'その段で止まっている');
      const waitingSync = w.scheduler.sync(kv, facts);
      const removal = w.scheduler.cancel([{ reminderId: 'x', osId: 'x' }]);
      delete w.hang[stage];
      gate.resolve();
      w.held.shift()?.land();
      await removal;
      const expected = { facts: [false, 0, 0], listScheduled: [false, 0, 0], cancel: [false, 1, 0], 'kv.set': [true, 2, 0] }[stage];
      const lists = w.count('listScheduled');
      assert.deepEqual([await running, w.calls.filter((c) => c.startsWith('cancel proplus')).length, w.count('getPermission') - (stage === 'facts' || stage === 'listScheduled' ? 0 : 1)], expected, stage);
      assert.equal(await waitingSync, false, '削除を待っている間は始めない');
      assert.equal(w.count('listScheduled'), lists);
      if (stage === 'facts') assert.equal(lists, 0);
    });
  }
});

test('削除の口の上限は 5 秒（engine の 10 秒より前に終わる）', async (t) => {
  const w = await world(t);
  w.hang.cancel = true;
  w.hang.cancelAll = true;
  for (const job of [() => w.scheduler.cancel(Array.from({ length: 9 }, (_, i) => ({ reminderId: `${i}`, osId: `${i}` }))), () => w.scheduler.cancelAll(w.engine.getState().data)]) {
    let done = false;
    job().catch(() => (done = true));
    await w.tick(4_900);
    assert.equal(done, false);
    await w.tick(200);
    assert.equal(done, true);
  }
});

test('予約の待ちの間に削除の口が来たら、対応表は書かない。列で待っていた同期は材料も読まない', async (t) => {
  const w = await world(t);
  await w.add(1);
  let reads = 0;
  const facts = async () => (reads++, w.facts());
  w.hang.schedule = true;
  const running = w.scheduler.sync(w.env.kv, facts);
  await flush();
  assert.equal(w.held.length, 1, '予約の呼び出しで止まっている');
  const waiting = w.scheduler.sync(w.env.kv, facts);
  const removal = w.scheduler.cancel([{ reminderId: 'x', osId: 'x' }]);
  delete w.hang.schedule;
  w.held.shift().land();
  await removal;
  assert.deepEqual([await running, await waiting, reads, w.env.kvStore.has(KEY)], [false, false, 1, false]);
});

test('出ている通知：消した物の分だけを消す。ほかの通知・他の番号は残す。gone が無い材料では一覧も読まない', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  const b = await w.add(2);
  for (const id of [osId(a), osId(b), 'other-app-thing', 'x']) w.shown.add(id);
  await w.sync();
  assert.equal(w.count('listPresented'), 0);
  const asked = [];
  const facts = async () => ({ ...(await w.facts()), gone: (id) => (asked.push(id), id === a) });
  await w.sync(facts);
  assert.deepEqual([...w.shown], [osId(b), 'other-app-thing', 'x']);
  assert.deepEqual(asked, [a, b]); // 自分の番号でない物は聞きもしない
  assert.equal(w.os.has(osId(b)), true); // 予約には触らない
});

test('出ている通知：一覧が読めない・消せない時は「済んでいない」。予約の同期は進む', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  w.shown.add(osId('old'));
  const facts = async () => ({ ...(await w.facts()), gone: (id) => id === 'old' });
  for (const op of ['listPresented', 'dismiss']) {
    w.fail[op] = true;
    w.os.clear();
    assert.equal(await w.scheduler.sync(w.env.kv, facts), false, op);
    assert.equal(w.os.has(osId(a)), true, op);
    delete w.fail[op];
  }
  assert.equal(await w.scheduler.sync(w.env.kv, facts), true);
  assert.equal(w.shown.size, 0);
});

test('出ている通知：計画が keep の時は触らない', async (t) => {
  const w = await world(t);
  w.shown.add(osId('old'));
  await w.sync(async () => ({ data: w.engine.getState().data, plan: () => ({ kind: 'keep' }), gone: () => true }));
  assert.equal(w.count('listPresented') + w.count('dismiss'), 0);
});

test('出ている通知：一覧・消す呼び出しが返らなくても、時間切れで「済んでいない」にして予約まで進む', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  w.shown.add(osId('old'));
  const facts = async () => ({ ...(await w.facts()), gone: (id) => id === 'old' });
  for (const op of ['listPresented', 'dismiss']) {
    w.hang[op] = true;
    w.os.clear();
    const job = w.scheduler.sync(w.env.kv, facts);
    assert.equal(await w.drive(job), undefined, op);
    assert.deepEqual([await job, w.os.has(osId(a))], [false, true], op);
    delete w.hang[op];
  }
});

test('出ている通知：消す呼び出しが返らない時は、1 回で打ち切って予約へ進む。残りは次の同期で消える', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  for (let i = 0; i < 40; i++) w.shown.add(osId(`old${i}`));
  const facts = async () => ({ ...(await w.facts()), gone: (id) => id.startsWith('old') });
  w.hang.dismiss = true;
  const job = w.scheduler.sync(w.env.kv, facts);
  // 1 回分の上限（3 秒）を少し過ぎた所で、最初の予約が済んでいる
  for (let i = 0; i < 8; i++) await w.tick(500);
  assert.deepEqual([w.count('dismiss'), w.os.has(osId(a))], [1, true]);
  assert.deepEqual([await job, w.shown.size], [false, 40]);
  delete w.hang.dismiss;
  assert.equal(await w.scheduler.sync(w.env.kv, facts), true);
  assert.equal(w.shown.size, 0);
});

test('出ている通知：1 件が普通に失敗しても（時間切れでない）、残りは同じ同期で消す', async (t) => {
  const w = await world(t);
  await w.add(1);
  for (const id of ['old1', 'old2']) w.shown.add(osId(id));
  const facts = async () => ({ ...(await w.facts()), gone: () => true });
  const dismiss = w.port.dismiss;
  w.port.dismiss = async (id) => {
    if (id === osId('old1')) throw new Error('x');
    await dismiss(id);
  };
  assert.equal(await w.scheduler.sync(w.env.kv, facts), false);
  assert.deepEqual([...w.shown], [osId('old1')]);
});

test('出ている通知：先頭の 1 件だけがずっと返らなくても、次の同期でほかの物は消える。予約は先に進む', async (t) => {
  const w = await world(t);
  const a = await w.add(1);
  for (const id of ['old1', 'old2', 'old3']) w.shown.add(osId(id));
  const facts = async () => ({ ...(await w.facts()), gone: () => true });
  w.hang.dismiss = new Set([osId('old1')]);
  for (let round = 0; round < 2; round++) {
    w.os.clear();
    const job = w.scheduler.sync(w.env.kv, facts);
    await w.drive(job);
    assert.deepEqual([await job, w.os.has(osId(a))], [false, true], String(round));
  }
  assert.deepEqual([...w.shown], [osId('old1')]);
});

test('出ている通知：消している途中で全部の削除が来たら、残りは消さずに譲る', async (t) => {
  const w = await world(t);
  await w.add(1);
  for (const id of ['old1', 'old2']) w.shown.add(osId(id));
  const facts = async () => ({ ...(await w.facts()), gone: () => true });
  w.hang.dismiss = new Set([osId('old1')]);
  const running = w.scheduler.sync(w.env.kv, facts);
  await flush();
  assert.equal(w.held.length, 1, '消す呼び出しで止まっている');
  const removal = w.scheduler.cancelAll(w.engine.getState().data);
  delete w.hang.dismiss;
  w.held.shift().land();
  await removal;
  assert.deepEqual([await running, w.count('dismiss'), w.count('schedule'), [...w.shown]], [false, 1, 0, [osId('old2')]]);
});

// ─── 取り消しが失敗し続ける時（PX-06・PX-07 の残り） ─────────────────────────────────

const later = (w, id, days) => w.engine.apply((s, c) => Reminders.updateReminder(s, id, { trigger: { kind: 'absolute', atLocal: at(days), tz: 'UTC' } }, c));
const fireDay = (w, id) => w.os.get(osId(id))?.date.slice(0, 16);
const run = (w) => w.drive(w.scheduler.sync(w.env.kv, w.facts));
const remove = (w, id) => w.engine.apply((s, c) => Reminders.deleteReminder(s, id, c));

/** 50 件の予約と、枠の外の 1 件。`ids[0]` を枠の外の時刻へ移し、その取り消しは失敗する */
async function movedOut(t, over) {
  const { w, ids } = await full(t);
  await w.add(12);
  await later(w, ids[0], 20);
  w.fail.cancel = new Set([osId(ids[0])]);
  over?.(w, ids);
  return { w, ids };
}

test('枠の外へ移ったリマインダーの取り消しに失敗したら、同じ番号で新しい時刻へ予約し直す。次の同期では繰り返さない', async (t) => {
  const { w, ids } = await movedOut(t);
  await w.sync();
  assert.equal(fireDay(w, ids[0]), at(20));
  assert.equal(w.map()[ids[0]].fireAt.slice(0, 16), at(20));
  assert.equal(w.os.size, 51);
  w.calls.length = 0;
  await w.sync();
  assert.equal(w.count('schedule'), 0);
  assert.equal(w.count(`cancel ${osId(ids[0])}`), 1);
  delete w.fail.cancel;
  await w.sync();
  assert.deepEqual([w.os.size, w.os.has(osId(ids[0]))], [50, false]);
});

test('文だけが変わって枠の外に在る物も、取り消せなければ今の文へ置き換える', async (t) => {
  const { w, ids } = await movedOut(t);
  await w.sync();
  await w.engine.apply((s, c) => Reminders.updateReminder(s, ids[0], { title: 'new' }, c));
  await w.sync();
  assert.equal(w.os.get(osId(ids[0])).title, 'new');
});

test('取り消せなくても予約し直さない物：消した・終了した旅行・権利が無い・許可が無い・一覧が読めない', async (t) => {
  const cases = {
    deleted: (w, ids) => remove(w, ids[0]),
    ended: (w) => w.ended.add(1),
    readOnly: (w) => w.engine.setAccess('read_only'),
    denied: (w) => (w.permission.value = 'denied'),
    unlisted: (w) => (w.fail.listScheduled = true),
  };
  for (const [name, change] of Object.entries(cases)) {
    await t.test(name, async (t) => {
      const { w, ids } = await movedOut(t);
      await change(w, ids);
      w.calls.length = 0;
      await w.sync();
      assert.equal(w.count(`schedule ${osId(ids[0])}`), 0);
    });
  }
});

test('取り消しが返らない時：新しい予約は 1 回の時間切れの後すぐ始まり、残りの取り消しも同じ同期で全部試す', async (t) => {
  const { w, ids } = await full(t);
  for (const id of ids.slice(0, 10)) await remove(w, id);
  await addMany(w, 10, 1, 0.01);
  w.hang.cancel = true;
  w.calls.length = 0;
  const job = w.scheduler.sync(w.env.kv, w.facts);
  await flush();
  await w.tick(N.NOTIFICATION_CALL_TIMEOUT_MS);
  assert.deepEqual([w.count('schedule'), w.count('cancel')], [10, 2]);
  await w.drive(job);
  assert.equal(w.count('cancel'), 10);
});

test('予約する物が無い時は、今の順のまま：取り消しを全部試してから、出ている通知を見る', async (t) => {
  const w = await world(t);
  const ids = await addMany(w, 3, 1, 1);
  await w.sync();
  w.ended.add(1);
  w.hang.cancel = true;
  w.calls.length = 0;
  await w.drive(w.scheduler.sync(w.env.kv, async () => ({ ...(await w.facts()), gone: () => false })));
  assert.deepEqual(w.calls.filter((c) => c === 'listPresented' || c.startsWith('cancel ')), [...ids.map((id) => `cancel ${osId(id)}`), 'listPresented']);
});

test('時間切れの番号は、次の同期では最後に試す。一覧から消えたら印も消える', async (t) => {
  const w = await world(t);
  const ids = await addMany(w, 3, 1, 1);
  await w.sync();
  const order = () => w.calls.filter((c) => c.startsWith('cancel ')).map((c) => c.slice(7));
  w.ended.add(1);
  w.fail.cancel = new Set([osId(ids[1]), osId(ids[2])]);
  w.hang.cancel = new Set([osId(ids[0])]);
  await run(w);
  w.calls.length = 0;
  await run(w);
  assert.deepEqual(order(), [ids[1], ids[2], ids[0]].map(osId));
  // 一覧から消えた番号は、後でまた現れた時に先頭へ戻る
  w.os.delete(osId(ids[0]));
  await run(w);
  w.os.set(osId(ids[0]), { data: {} });
  w.calls.length = 0;
  await run(w);
  assert.deepEqual(order(), ids.map(osId));
});

test('時間切れの取り消しが取れたら印を外す', async (t) => {
  const w = await world(t);
  const ids = await addMany(w, 2, 1, 1);
  await w.sync();
  w.ended.add(1);
  w.hang.cancel = new Set([osId(ids[0])]);
  w.fail.cancel = new Set([osId(ids[1])]);
  await run(w);
  delete w.hang.cancel;
  w.fail.cancel = new Set([osId(ids[1])]);
  await run(w);
  // 同じ番号がまた予約に現れても、印は残っていない
  w.os.set(osId(ids[0]), { data: {} });
  w.calls.length = 0;
  await run(w);
  assert.deepEqual(w.calls.filter((c) => c.startsWith('cancel ')), ids.map((id) => `cancel ${osId(id)}`));
});

test('予約し直した後で、時間切れの取り消しが効いたら合図を出す', async (t) => {
  const { w, ids } = await movedOut(t, (w, ids) => {
    delete w.fail.cancel;
    w.hang.cancel = new Set([osId(ids[0])]);
  });
  delete w.fail.cancel;
  let signals = 0;
  const stop = Signal.onNotificationSyncRequest(() => signals++);
  t.after(stop);
  await run(w);
  assert.equal(fireDay(w, ids[0]), at(20));
  w.held[0].land();
  await flush();
  assert.deepEqual([signals, w.os.has(osId(ids[0]))], [1, false]);
  delete w.hang.cancel;
  await w.sync();
  assert.deepEqual([w.os.size, w.os.has(osId(ids[0]))], [50, false]);
});

test('削除が割り込んだら、残りの取り消しも予約し直しもしない', async (t) => {
  await t.test('予約の後の、残りの取り消しの途中', async (t) => {
    const { w, ids } = await full(t);
    for (const id of ids.slice(0, 10)) await remove(w, id);
    await addMany(w, 3, 1, 0.01);
    w.hang.cancel = true;
    w.calls.length = 0;
    const job = w.scheduler.sync(w.env.kv, w.facts);
    await flush();
    await w.tick(N.NOTIFICATION_CALL_TIMEOUT_MS);
    const port = w.scheduler.cancel([]);
    await w.drive(job);
    await w.drive(port);
    assert.equal(w.count('cancel'), 2);
  });
  await t.test('予約し直しの前', async (t) => {
    const { w, ids } = await movedOut(t);
    // 新しく入れる物が無い状態にしてから、もう一度時刻を変える（予約の道の守りを通らず、予約し直しへ来る）
    await w.sync();
    await later(w, ids[0], 25);
    delete w.fail.cancel;
    w.hang.cancel = new Set([osId(ids[0])]);
    w.calls.length = 0;
    let reads = 0;
    const job = w.scheduler.sync(w.env.kv, () => (reads++, w.facts()));
    await flush();
    const port = w.scheduler.cancel([]);
    await w.drive(job);
    await w.drive(port);
    assert.deepEqual([w.count(`schedule ${osId(ids[0])}`), reads], [0, 1]);
  });
  await t.test('予約し直しの材料を読み直している間', async (t) => {
    const { w, ids } = await movedOut(t);
    const gate = deferred();
    let reads = 0;
    w.calls.length = 0;
    const job = w.scheduler.sync(w.env.kv, async () => {
      if (++reads > 1) await gate.promise;
      return w.facts();
    });
    await flush();
    assert.equal(reads, 2);
    const port = w.scheduler.cancel([]);
    gate.resolve();
    await w.drive(job);
    await w.drive(port);
    assert.equal(w.count(`schedule ${osId(ids[0])}`), 0);
  });
});

/** 予約し直しの途中の削除：残りの予約し直しをしない */
test('予約し直しの途中で削除が割り込んだら、次の 1 件を予約し直さない', async (t) => {
  const { w, ids } = await full(t);
  await w.add(12);
  await w.add(12);
  await later(w, ids[0], 20);
  await later(w, ids[1], 21);
  w.fail.cancel = new Set([osId(ids[0]), osId(ids[1])]);
  w.hang.schedule = new Set([osId(ids[0])]);
  w.calls.length = 0;
  const job = w.scheduler.sync(w.env.kv, w.facts);
  await flush();
  const port = w.scheduler.cancel([]);
  await w.drive(job);
  await w.drive(port);
  assert.deepEqual([w.count(`schedule ${osId(ids[0])}`), w.count(`schedule ${osId(ids[1])}`)], [1, 0]);
});

test('枠の外へ移った物を取り消せた時は、予約し直さない', async (t) => {
  const { w, ids } = await movedOut(t);
  delete w.fail.cancel;
  let reads = 0;
  await w.sync(() => (reads++, w.facts()));
  assert.deepEqual([w.os.size, w.os.has(osId(ids[0])), reads], [50, false, 1]);
});

test('枠が足りない時は、後へ回した取り消しを先に済ませてから入れる（返らない相手が遠い所に在っても、新しい予約は全部入る）', async (t) => {
  const { w, ids } = await full(t);
  const early = await addMany(w, 20, 1, 0.01);
  // 外れる 20 件のうち、最初に試す物と、一番遠い物だけが返らない
  w.hang.cancel = new Set([ids.slice(30).map(osId).sort()[0], osId(ids[49])]);
  await run(w);
  assert.deepEqual(has(w, early), all(20));
  assert.ok(w.os.size <= 64);
});

test('予約し直す前に、今の状態を見直す：待つ間に消した・契約が切れた・旅行が終わった物は入れ直さない。変えた中身は今の物で入れる', async (t) => {
  const cases = {
    deleted: [(w, ids) => remove(w, ids[0]), []],
    readOnly: [(w) => w.engine.setAccess('read_only'), []],
    ended: [(w) => w.ended.add(1), []],
    moved: [(w, ids) => later(w, ids[0], 25), [at(25)]],
  };
  for (const [name, [change, want]] of Object.entries(cases)) {
    await t.test(name, async (t) => {
      const { w, ids } = await movedOut(t, (w, ids) => {
        w.hang.cancel = new Set([osId(ids[0])]);
      });
      delete w.fail.cancel;
      const got = [];
      const schedule = w.port.schedule;
      w.port.schedule = (n) => {
        if (n.id === osId(ids[0])) got.push(n.date.toISOString().slice(0, 16));
        return schedule(n);
      };
      const job = w.scheduler.sync(w.env.kv, w.facts);
      await flush();
      await change(w, ids);
      await w.drive(job);
      assert.deepEqual(got, want);
    });
  }
});

test('一覧が読めない時は、今の順のまま：対応表の取り消しを全部試してから予約する', async (t) => {
  const w = await world(t);
  const ids = await addMany(w, 3, 1, 1);
  await w.sync();
  const order = () => w.calls.filter((c) => /^(schedule|cancel) /.test(c));
  w.hang.cancel = new Set([osId(ids[0])]);
  w.fail.cancel = new Set([osId(ids[1]), osId(ids[2])]);
  w.fail.listScheduled = true;
  w.ended.add(1);
  await run(w);
  const b = await w.add(4, { tripId: 2 });
  w.calls.length = 0;
  await run(w);
  assert.deepEqual(order(), [...ids.map((id) => `cancel ${osId(id)}`), `schedule ${osId(b)}`]);
});

/**
 * 鳴り残り（消した・契約が切れた後も OS に在る予約）の数。返らない形ごとに、1 回目の同期と、やり直し 3 回の後の数。
 * 上限は直す前のコードで数えた値（これより増やさない）
 */
const SHAPES = { head: (i) => i === 0, all: () => true, alternate: (i) => i % 2 === 0 };
const SCENES = {
  readOnly: async (w) => {
    w.engine.setAccess('read_only');
    return (ids) => ids;
  },
  deleteAllOfThem: async (w, ids) => {
    for (const id of ids) await remove(w, id);
    return () => ids;
  },
  deleteAndAdd: async (w, ids) => {
    for (const id of ids.slice(0, 20)) await remove(w, id);
    await addMany(w, 20, 1, 0.01);
    return () => ids.slice(0, 20);
  },
  deleteAndAddFailing: async (w, ids) => {
    for (const id of ids.slice(0, 20)) await remove(w, id);
    await addMany(w, 5, 1, 0.01);
    w.fail.schedule = true;
    return () => ids.slice(0, 20);
  },
};

async function leftovers(t, shape, scene) {
  const { w, ids } = await full(t);
  const unwanted = (await SCENES[scene](w, ids))(ids);
  // 形は、消える物を番号の順に並べた位置で決める
  const targets = unwanted.map(osId).sort();
  w.hang.cancel = new Set(targets.filter((_, i) => SHAPES[shape](i)));
  const counts = [];
  for (let i = 0; i < 4; i++) {
    await run(w);
    counts.push(unwanted.filter((id) => w.os.has(osId(id))).length);
  }
  return [counts[0], counts[3]];
}

const BEFORE = {
  'head readOnly': [1, 1],
  'head deleteAllOfThem': [1, 1],
  'head deleteAndAdd': [1, 1],
  'head deleteAndAddFailing': [1, 1],
  'all readOnly': [50, 50],
  'all deleteAllOfThem': [50, 50],
  'all deleteAndAdd': [20, 20],
  'all deleteAndAddFailing': [20, 20],
  'alternate readOnly': [25, 25],
  'alternate deleteAllOfThem': [25, 25],
  'alternate deleteAndAdd': [10, 10],
  'alternate deleteAndAddFailing': [10, 10],
};

test('返らない形ごとの鳴り残りは、直す前より増えない', async (t) => {
  for (const shape of Object.keys(SHAPES)) {
    for (const scene of Object.keys(SCENES)) {
      await t.test(`${shape} ${scene}`, async (t) => {
        const got = await leftovers(t, shape, scene);
        const max = BEFORE[`${shape} ${scene}`];
        assert.ok(got[0] <= max[0] && got[1] <= max[1], `${got} > ${max}`);
      });
    }
  }
});
