/**
 * 通知の部品の代役（試験用）。**JS は `node_modules/expo-notifications` の本物**を読み、native の module だけを iOS のソース
 * （`ios/ExpoNotifications/…`）の振る舞いに合わせた偽物にする。本物の JS が呼ぶ native の名前・引数と違えば、ここで落ちる。
 */
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const ts = require('typescript');
export const PACKAGE = dirname(require.resolve('expo-notifications/package.json'));
const BUILD = join(PACKAGE, 'build');

/** adapter が使う口の在るファイル（`index.js` が同じファイルを出し直している事は、試験で確かめる） */
export const FACADE = [
  'scheduleNotificationAsync', 'cancelScheduledNotificationAsync', 'cancelAllScheduledNotificationsAsync', 'getAllScheduledNotificationsAsync',
  'getPresentedNotificationsAsync', 'dismissNotificationAsync', 'dismissAllNotificationsAsync', 'setNotificationChannelAsync',
  'NotificationPermissions', 'NotificationPermissions.types', 'Notifications.types', 'NotificationChannelManager.types', 'NotificationsEmitter', 'NotificationsHandler',
];

/** `status`：`UNAuthorizationStatus` の値（0 未確認・1 拒否・2 許可・3 仮・4 一時） */
export function fakeNotifications({ status = 2, answer = 2 } = {}) {
  const os = { status, answer, asked: [], pending: new Map(), delivered: new Map(), lastResponse: null, handled: [], hang: new Set(), called: [] };
  const never = new Promise(() => {});
  const fn = (name, run) => async (...args) => (os.called.push(name), os.hang.has(name) ? never : run(...args));
  /** `PermissionsModule.swift`：仮・一時は、全体の状態では「未確認」になる */
  const permissions = () => {
    const general = os.status === 2 ? 'granted' : os.status === 1 ? 'denied' : 'undetermined';
    return { status: general, granted: general === 'granted', canAskAgain: general !== 'denied', expires: 'never', ios: { status: os.status } };
  };
  const listeners = new Map();
  const natives = {
    ExpoNotificationScheduler: {
      scheduleNotificationAsync: fn('schedule', (identifier, content, trigger) => {
        // `DateTriggerRecord`：秒へ切り捨て、過ぎた時刻は例外（呼び手へは失敗）
        if (trigger.type !== 'date' || Math.floor(trigger.timestamp / 1000) * 1000 <= Date.now()) throw new Error('ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE');
        // `toUNMutableNotificationContent`：sound の指定が無ければ既定の音
        os.pending.set(identifier, { identifier, content: { ...content, sound: content.sound ?? 'default' }, trigger });
        return identifier;
      }),
      cancelScheduledNotificationAsync: fn('cancel', (id) => void os.pending.delete(id)),
      cancelAllScheduledNotificationsAsync: fn('cancelAll', () => os.pending.clear()),
      getAllScheduledNotificationsAsync: fn('listScheduled', () => [...os.pending.values()]),
    },
    ExpoNotificationPresenter: {
      getPresentedNotificationsAsync: fn('listPresented', () => [...os.delivered.values()]),
      dismissNotificationAsync: fn('dismiss', (id) => void os.delivered.delete(id)),
      dismissAllNotificationsAsync: fn('dismissAll', () => os.delivered.clear()),
    },
    ExpoNotificationPermissionsModule: {
      getPermissionsAsync: fn('getPermission', permissions),
      requestPermissionsAsync: fn('requestPermission', (options) => {
        os.asked.push(options);
        os.status = os.answer;
        return permissions();
      }),
    },
    ExpoNotificationsEmitter: {
      getLastNotificationResponse: () => os.lastResponse,
      clearLastNotificationResponse: () => void (os.lastResponse = null),
    },
    ExpoNotificationsHandlerModule: { handleNotificationAsync: async (id, behavior) => void os.handled.push([id, behavior]) },
  };

  class LegacyEventEmitter {
    constructor(module) {
      this.module = module;
    }
    addListener(event, listener) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set.add(listener));
      return { remove: () => void set.delete(listener) };
    }
    emit(event, value) {
      listeners.get(event)?.forEach((l) => l(value));
    }
  }
  const emit = (event, value) => listeners.get(event)?.forEach((l) => l(value));
  const count = (event) => listeners.get(event)?.size ?? 0;
  /** 押した時（`EmitterModule.swift`：最後の 1 件を覚えてから、知らせを送る） */
  const response = (identifier, date = 1) => ({
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: { date, request: { identifier, content: { title: 't', data: {} }, trigger: null } },
  });
  const tap = (identifier, date) => {
    os.lastResponse = response(identifier, date);
    emit('onDidReceiveNotificationResponse', os.lastResponse);
  };

  const core = {
    requireNativeModule: (name) => {
      if (!(name in natives)) throw new Error(`Cannot find native module '${name}'`);
      return natives[name];
    },
    Platform: { OS: 'ios' },
    UnavailabilityError: class extends Error {},
    CodedError: class extends Error {},
    LegacyEventEmitter,
    uuid: { v4: () => 'uuid' },
  };
  const cache = new Map();
  const loadFile = (file) => {
    const found = [`${file}.native.js`, `${file}.js`, file].find((f) => f.endsWith('.js') && existsSync(f));
    if (!cache.has(found)) {
      const module = { exports: {} };
      cache.set(found, module);
      const code = ts.transpileModule(readFileSync(found, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: 'x.js' }).outputText;
      new Function('require', 'module', 'exports', code)((name) => {
        if (name.startsWith('.')) return loadFile(resolve(dirname(found), name));
        if (name === 'expo-modules-core') return core;
        if (name === 'expo') return { PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' } };
        throw new Error(`代役の無い物を読んでいる：${name}`);
      }, module, module.exports);
    }
    return cache.get(found).exports;
  };
  const api = {};
  for (const name of FACADE) Object.defineProperties(api, Object.getOwnPropertyDescriptors(loadFile(join(BUILD, name))));
  return { api, os, natives, emit, count, tap, response };
}
