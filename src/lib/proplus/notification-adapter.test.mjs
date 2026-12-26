/**
 * 通知の口の実体（`notification-adapter.ts`・W-16b・H-X04）。部品の JS は本物、native の module は iOS のソースに合わせた偽物
 * （`tools/test-helpers/expo-notifications-fake.mjs`）。
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { test } from 'node:test';

import { FACADE, fakeNotifications, PACKAGE } from '../../../tools/test-helpers/expo-notifications-fake.mjs';
import { load } from '../../../tools/test-helpers/mini-render.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const Scheduler = await import('./notification-scheduler.ts');
const Plan = await import('./proplus-notifications-core.ts');
const { ProPlusHookTimeoutError } = await import('./proplus-engine-core.ts');

const read = (...p) => readFileSync(join(...p), 'utf8').replace(/\r\n/g, '\n');
const settle = () => new Promise((r) => setImmediate(r));
const ID = (n) => Scheduler.notificationId(n);
const later = () => new Date(Date.now() + 3_600_000);

function world(opts) {
  const w = fakeNotifications(opts);
  const port = load('lib/proplus/notification-adapter.ts', { 'expo-notifications': w.api, 'react-native': { Platform: { OS: 'ios' } } }).createNotificationPort();
  return { ...w, port };
}
const reserve = (port, id, date = later()) => port.schedule({ id, title: '題', body: '予定', date, data: { fireAt: date.toISOString(), sig: 's1' } });

test('予約・一覧・取り消し：番号・題・本文・時刻がそのまま OS へ渡り、data は読み返せる。音は既定のまま', async () => {
  const { port, os } = world();
  const date = later();
  await reserve(port, ID(1), date);
  const { content, trigger } = os.pending.get(ID(1));
  assert.deepEqual([content.title, content.body, content.sound], ['題', '予定', 'default']);
  assert.deepEqual([trigger.type, trigger.timestamp], ['date', date.getTime()]);
  assert.deepEqual(await port.listScheduled(), [{ id: ID(1), fireAt: date.toISOString(), sig: 's1' }]);
  await reserve(port, ID(1), date);
  assert.equal(os.pending.size, 1, '同じ番号は置き換わる');
  await reserve(port, ID(2));
  await port.cancel(ID(1));
  assert.deepEqual([...os.pending.keys()], [ID(2)]);
  await assert.rejects(reserve(port, ID(3), new Date(Date.now() - 60_000)), '過ぎた時刻は失敗');
});

test('出ている通知：一覧・1件だけ消す（予約に触らない）。全部の取り消しは、予約と出ている分の両方', async () => {
  const { port, os, response } = world();
  for (const id of [ID(1), ID(2)]) os.delivered.set(id, response(id).notification);
  await reserve(port, ID(3));
  assert.deepEqual(await port.listPresented(), [{ id: ID(1) }, { id: ID(2) }]);
  await port.dismiss(ID(1));
  assert.deepEqual([[...os.delivered.keys()], os.pending.size], [[ID(2)], 1]);
  await port.cancelAll();
  assert.deepEqual([os.pending.size, os.delivered.size], [0, 0]);
});

test('許可：iOS の状態で決める（仮・一時は許可）。求めるのは alert・badge・sound', async () => {
  for (const [status, want] of [[0, 'undetermined'], [1, 'denied'], [2, 'granted'], [3, 'granted'], [4, 'granted']]) {
    assert.equal(await world({ status }).port.getPermission(), want, `status ${status}`);
  }
  const yes = world({ status: 0, answer: 2 });
  assert.equal(await yes.port.requestPermission(), 'granted');
  assert.deepEqual(yes.os.asked, [{ allowAlert: true, allowBadge: true, allowSound: true }]);
  assert.equal(await world({ status: 0, answer: 1 }).port.requestPermission(), 'denied');
});

test('`ios` の無い答え（Android）は、granted と canAskAgain で決める', async () => {
  const w = world();
  for (const [answer, want] of [[{ granted: true, canAskAgain: true }, 'granted'], [{ granted: false, canAskAgain: true }, 'undetermined'], [{ granted: false, canAskAgain: false }, 'denied']]) {
    w.natives.ExpoNotificationPermissionsModule.getPermissionsAsync = async () => answer;
    assert.equal(await w.port.getPermission(), want);
  }
});

test('前面でも出す：口を作った時に handler を 1 つ置き、バナー・一覧・音を出す', async () => {
  const w = world();
  assert.equal(w.count('onHandleNotification'), 1);
  w.emit('onHandleNotification', { id: ID(1), notification: w.response(ID(1)).notification });
  await settle();
  assert.deepEqual(w.os.handled, [[ID(1), { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }]]);
});

test('押した時（閉じた状態から）：登録の時に 1 回だけ。読んだら消す。購読し直しても開かない', () => {
  const w = world();
  w.os.lastResponse = w.response(ID(1));
  const opened = [];
  const stop = w.port.addTapListener((id) => opened.push(id));
  assert.deepEqual([opened, w.os.lastResponse], [[ID(1)], null]);
  stop();
  assert.equal(w.count('onDidReceiveNotificationResponse'), 0, '購読を外す');
  w.port.addTapListener((id) => opened.push(id));
  assert.deepEqual(opened, [ID(1)]);
});

test('押した時（開いた状態）：1 回だけ。残さないので、購読し直しても開かない', () => {
  const w = world();
  const opened = [];
  const stop = w.port.addTapListener((id) => opened.push(id));
  w.tap(ID(1));
  assert.deepEqual([opened, w.os.lastResponse], [[ID(1)], null]);
  stop();
  w.tap(ID(2));
  assert.deepEqual(opened, [ID(1)], '外した後は呼ばない');
  w.os.lastResponse = null;
  w.port.addTapListener((id) => opened.push(id));
  assert.deepEqual(opened, [ID(1)]);
});

test('覚えた 1 件と、遅れて届く知らせの両方で来ても 1 回。同じ番号の別の回は開く', () => {
  const w = world();
  w.os.lastResponse = w.response(ID(1), 100);
  const opened = [];
  w.port.addTapListener((id) => opened.push(id));
  w.emit('onDidReceiveNotificationResponse', w.response(ID(1), 100));
  assert.deepEqual(opened, [ID(1)]);
  w.tap(ID(1), 200);
  assert.deepEqual(opened, [ID(1), ID(1)]);
});

test('開いた後に購読し直し、同じ 1 回が遅れて届いても開かない', () => {
  const w = world();
  const opened = [];
  const stop = w.port.addTapListener((id) => opened.push(id));
  w.tap(ID(1), 100);
  stop();
  w.port.addTapListener((id) => opened.push(id));
  w.emit('onDidReceiveNotificationResponse', w.response(ID(1), 100));
  assert.deepEqual(opened, [ID(1)]);
  w.tap(ID(2), 100);
  assert.deepEqual(opened, [ID(1), ID(2)]);
});

test('返らない時：時間切れまで待ち、同期は済まなかったとして降り、全部の取り消しは時間切れで失敗する', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const kv = { get: async () => null, set: async () => {} };
  const facts = async () => ({ data: {}, plan: () => ({ kind: 'sync', cancel: [], schedule: [{ reminderId: 'a', title: 't', fireAt: later().toISOString(), sig: 's' }], desired: [] }) });
  const flush = async () => {
    for (let i = 0; i < 20; i++) await settle();
  };
  const pass = async (ms) => {
    for (let i = 0; i < 5; i++) {
      t.mock.timers.tick(ms);
      await flush();
    }
  };
  // 比べる相手：返る時は、同じ材料で済む
  assert.equal(await Scheduler.createNotificationScheduler(world().port).sync(kv, facts), true);

  const w = world();
  const scheduler = Scheduler.createNotificationScheduler(w.port);
  w.os.hang.add('schedule');
  let done = null;
  void scheduler.sync(kv, facts).then((v) => (done = v));
  await flush();
  assert.deepEqual([done, w.os.called.includes('schedule')], [null, true], '部品の呼び出しを待っている');
  await pass(Scheduler.NOTIFICATION_CALL_TIMEOUT_MS);
  assert.equal(done, false);

  w.os.hang.add('cancelAll');
  let failed = null;
  void scheduler.cancelAll({}).catch((e) => (failed = e));
  await flush();
  assert.deepEqual([failed, w.os.called.includes('cancelAll')], [null, true]);
  await pass(Scheduler.NOTIFICATION_CANCEL_TIMEOUT_MS);
  assert.ok(failed instanceof ProPlusHookTimeoutError, String(failed));
});

test('公開の門が閉（`hidden`）：許可を求めない・予約しない。前に残った自分の予約だけを片付ける', async () => {
  const w = world({ status: 0 });
  await reserve(w.port, ID('old'));
  w.os.pending.set('someone-else', { identifier: 'someone-else', content: {}, trigger: null });
  let permissionReads = 0;
  const get = w.natives.ExpoNotificationPermissionsModule.getPermissionsAsync;
  w.natives.ExpoNotificationPermissionsModule.getPermissionsAsync = () => (permissionReads++, get());
  const scheduler = Scheduler.createNotificationScheduler(w.port);
  const facts = async () => ({ data: {}, plan: (scheduled) => Plan.planNotifications({ state: {}, access: 'hidden', loadStatus: { status: 'ok' }, now: new Date(), scheduled, endedTripIds: new Set() }) });
  assert.equal(await scheduler.sync({ get: async () => null, set: async () => {} }, facts), true);
  assert.deepEqual([...w.os.pending.keys()], ['someone-else']);
  assert.deepEqual([w.os.asked.length, permissionReads], [0, 0]);
});

// ─── 部品のソースと、読み込みの道 ────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, '..', '..');
const sources = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && /\.(ts|tsx|js)$/.test(e.name))
  .map((e) => join(e.parentPath, e.name))
  .map((f) => [relative(SRC, f).replace(/\\/g, '/'), read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')]);
const filesWith = (re) => sources.filter(([, code]) => re.test(code)).map(([f]) => f).sort();

test('本体を読むのは adapter だけ、adapter を読むのは橋だけ（module の確かめの後の require）。静的な道は無い', () => {
  assert.ok(sources.length > 200);
  assert.deepEqual(filesWith(/['"]expo-notifications(\/[^'"]*)?['"]/), ['lib/proplus/notification-adapter.ts']);
  assert.deepEqual(filesWith(/['"][^'"]*notification-adapter['"]/), ['lib/proplus/notification-bridge.ts']);
  const bridge = sources.find(([f]) => f === 'lib/proplus/notification-bridge.ts')[1];
  assert.ok(!/^import\s[^\n]*notification-adapter/m.test(bridge));
  assert.ok(bridge.indexOf('requireOptionalNativeModule(NATIVE_MODULE)') < bridge.indexOf("require('./notification-adapter')"));
});

test('Web は本体を含まない：`.web.ts` の口は null で、何も読まない', () => {
  assert.equal(load('lib/proplus/notification-adapter.web.ts', {}).createNotificationPort(), null);
});

test('橋が探す名前は、部品の iOS の予約の module の名前。代役のファイルは、本体の index が出している物', () => {
  const name = /const NATIVE_MODULE = '([^']+)'/.exec(read(SRC, 'lib', 'proplus', 'notification-bridge.ts'))[1];
  assert.ok(read(PACKAGE, 'ios', 'ExpoNotifications', 'Notifications', 'Scheduling', 'SchedulerModule.swift').includes(`Name("${name}")`));
  assert.ok(read(PACKAGE, 'build', 'NotificationScheduler.native.js').includes(`requireNativeModule('${name}')`));
  const index = read(PACKAGE, 'build', 'index.js');
  for (const file of FACADE) assert.ok(index.includes(`'./${file}'`), file);
});

test('プッシュ通知の道を使わない：アプリは登録の API を呼ばず、部品が Apple へ登録するのは token を求めた時だけ', () => {
  assert.deepEqual(filesWith(/getDevicePushTokenAsync|getExpoPushTokenAsync|setAutoServerRegistrationEnabledAsync|addPushTokenListener|subscribeToTopicAsync|registerTaskAsync/), []);
  const swift = readdirSync(join(PACKAGE, 'ios'), { recursive: true }).filter((f) => f.endsWith('.swift'));
  assert.deepEqual(swift.filter((f) => read(PACKAGE, 'ios', f).includes('registerForRemoteNotifications()') && !f.endsWith('PushTokenModule.swift')), []);
  const auto = readdirSync(join(PACKAGE, 'build')).filter((f) => f.endsWith('.js') && /await setAutoServerRegistrationEnabledAsync\(true\)/.test(read(PACKAGE, 'build', f)));
  assert.deepEqual(auto, ['getExpoPushTokenAsync.js']);
});
