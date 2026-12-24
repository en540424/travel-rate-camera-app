/**
 * OS の通知の口の実体（W-16b）。**`expo-notifications` を入れる Build（H-X04）で、このファイルを丸ごと置き換える**
 * （書く形は `design/world-data-architecture-2026-12.md` §5-4 の追記）。それまでは null＝予約しない・許可を求めない・画面も出さない。
 * 読むのは `notification-bridge.ts` だけで、部品が在ると分かった後。
 */
import type { NotificationPort } from './notification-scheduler';

export function createNotificationPort(): NotificationPort | null {
  return null;
}
