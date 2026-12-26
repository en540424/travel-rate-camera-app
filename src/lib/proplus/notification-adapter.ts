/**
 * OS の通知の口の実体（W-16b・H-X04。`expo-notifications` 56.0.15）。**端末の中の通知だけ**（プッシュ通知の API は呼ばない。
 * 印 `aps-environment` は `modules/local-notifications` の plugin が外す）。
 * 読むのは `notification-bridge.ts` だけで、native の module が在ると分かった後（部品の無い開発用アプリでは、本体を 1 度も読まない）。
 * Web は `notification-adapter.web.ts`（本体を書き出しに入れない）。設計は `design/world-data-architecture-2026-12.md` §5-4 の追記
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { NotificationPermission, NotificationPort } from './notification-scheduler';

/** Android だけ。チャンネルの表示名・重要度は未決（初回は iPhone だけ） */
const CHANNEL = 'reminders';

/**
 * iOS は `ios.status` で決める：仮（PROVISIONAL）と一時（EPHEMERAL）は予約できるが、全体の状態では「未確認」になる
 * （`ExpoNotificationsPermissionsRequester.swift`）。`ios` の無い答え（Android）は `granted`・`canAskAgain`
 */
function permission(p: Notifications.NotificationPermissionsStatus): NotificationPermission {
  const status = p.ios?.status;
  if (status === undefined) return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
  if (status === Notifications.IosAuthorizationStatus.DENIED) return 'denied';
  return status === Notifications.IosAuthorizationStatus.NOT_DETERMINED ? 'undetermined' : 'granted';
}

export function createNotificationPort(): NotificationPort | null {
  // 前面でも出す（指定しないと、開いている間は出ない）
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  const channel = () => (Platform.OS === 'android'
    ? Notifications.setNotificationChannelAsync(CHANNEL, { name: CHANNEL, importance: Notifications.AndroidImportance.DEFAULT })
    : Promise.resolve(null));
  /** 同じ 1 回が、覚えた 1 件と知らせの両方で来ても 1 回だけ開く（番号は使い回すので、出た時刻も見る）。購読し直しても忘れない */
  const opened = new Set<string>();
  return {
    schedule: async (n) => {
      await channel();
      await Notifications.scheduleNotificationAsync({
        identifier: n.id,
        content: { title: n.title, body: n.body, data: n.data },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.date, channelId: CHANNEL },
      });
    },
    cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
    cancelAll: async () => {
      await Notifications.cancelAllScheduledNotificationsAsync();
      await Notifications.dismissAllNotificationsAsync();
    },
    listScheduled: async () => (await Notifications.getAllScheduledNotificationsAsync())
      .map((n) => ({ id: n.identifier, fireAt: n.content.data?.fireAt, sig: n.content.data?.sig })),
    listPresented: async () => (await Notifications.getPresentedNotificationsAsync()).map((n) => ({ id: n.request.identifier })),
    dismiss: (id) => Notifications.dismissNotificationAsync(id),
    getPermission: async () => permission(await Notifications.getPermissionsAsync()),
    requestPermission: async () => {
      await channel(); // Android 13 以降は、チャンネルが無いと確認の窓が出ない
      return permission(await Notifications.requestPermissionsAsync());
    },
    addTapListener: (cb) => {
      const open = (r: Notifications.NotificationResponse) => {
        Notifications.clearLastNotificationResponse(); // 開いている間に押した分も残さない（購読し直した時に二度開かない）
        const key = `${r.notification.request.identifier}|${r.notification.date}`;
        if (opened.has(key)) return;
        opened.add(key);
        cb(r.notification.request.identifier);
      };
      // 先に登録してから、閉じた状態から開いた時の分を読む
      const sub = Notifications.addNotificationResponseReceivedListener(open);
      const last = Notifications.getLastNotificationResponse();
      if (last) open(last);
      return () => sub.remove();
    },
  };
}
