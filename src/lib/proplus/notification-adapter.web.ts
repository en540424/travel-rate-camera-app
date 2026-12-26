/** Web の版：端末の通知は無い。`expo-notifications` を Web の書き出しに入れないために、ここでは何も読まない */
import type { NotificationPort } from './notification-scheduler';

export function createNotificationPort(): NotificationPort | null {
  return null;
}
