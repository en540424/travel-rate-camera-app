/**
 * 通知の部品を探す所（W-16b。`widget-bridge.ts` と同じ考え）。動く条件：iOS・Android で、native の module が在り、`notification-adapter.ts` が口を返す。
 * 1つでも欠ければ null（読まない・予約しない・購読しない）。起動の時に読む JS を増やさないため、本体は条件が揃った後にだけ `require` する
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type { NotificationScheduler } from './notification-scheduler';

/** `expo-notifications` の予約の module の名前（iOS の `SchedulerModule.swift` の `Name`） */
const NATIVE_MODULE = 'ExpoNotificationScheduler';

let cached: NotificationScheduler | null | undefined;

/** 予約の実行役（動かない環境では null）。1回だけ調べる */
export function notificationBridge(): NotificationScheduler | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return cached;
    if (!requireOptionalNativeModule(NATIVE_MODULE)) return cached;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 条件が揃った時だけ読み込む
    const adapter = require('./notification-adapter') as typeof import('./notification-adapter');
    const port = adapter.createNotificationPort();
    if (!port) return cached;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 同上
    const scheduler = require('./notification-scheduler') as typeof import('./notification-scheduler');
    cached = scheduler.createNotificationScheduler(port);
  } catch {
    cached = null;
  }
  return cached;
}
