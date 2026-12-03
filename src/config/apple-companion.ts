/**
 * ウィジェット・Watch へ渡す射影の件数と日数（world-data §5-5 の表の 2・pp12-16 §3-2・§3-4）。**値の置き場はこのファイルだけ**。
 *
 * W-12 が `buildWidgetSnapshot` のために先に作った。後の単位 AW-01（`apple-projection-core.ts`・Watch の context・
 * 大きさの上限）が同じファイルへ足す。Pro+ のデータそのものの上限（§5-7）は `proplus-limits.ts`。
 * 値は案（H-AW11）で、確定した値ではない。
 */

export const APPLE_COMPANION = {
  /** ウィジェット：予定（今日と次の予定） */
  widgetMaxEvents: 10,
  /** ウィジェット：今日の未完了のリマインダー */
  widgetMaxReminders: 10,
  /** ウィジェット：持ち物・買い物それぞれ（未チェックを先に） */
  widgetMaxListItems: 10,
  /** 射影の有効期限：作った時刻からの日数（pp12-16 §3-4・H-AW11 の案）。受け手はこの時刻を過ぎたら locked として扱う */
  projectionMaxAgeDays: 7,
} as const;
