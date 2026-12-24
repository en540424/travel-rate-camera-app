/**
 * PP-09 記録の分類（H-X63・W5・設計書 design/pp09-consult-screen-design-2026-12.md §4）の、記録の読み書き。
 * - 読むのは `id`・`trip_id`・`memo`・`category` だけ（書いた結果を確かめる読み直しは `updated_at` も）
 * - 書くのは下の条件つきの 1 文だけ。変えるのは `category` と `updated_at`。条件に合わなければ 0 行（上書きしない）
 * - 何を付けたかの決めは `lib/proplus/assist-records-core.ts`。`history.ts` の `updateCategory`（条件が無い）は使わない
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { AssistRecordIo, AssistRecordRow } from '@/lib/proplus/assist-records-core';

export const ASSIST_SET_CATEGORY_SQL =
  `UPDATE conversion_history SET category = ?, updated_at = ? WHERE id = ? AND trip_id = ? AND (category IS NULL OR category = '')`;
/** 取り消し：この画面で付けた値のままの記録だけを空へ戻す */
export const ASSIST_CLEAR_CATEGORY_SQL =
  `UPDATE conversion_history SET category = NULL, updated_at = ? WHERE id = ? AND trip_id = ? AND category = ?`;

export function assistRecordIo(db: SQLiteDatabase): AssistRecordIo {
  return {
    list: (tripId) => db.getAllAsync<AssistRecordRow>(
      'SELECT id, trip_id, memo, category FROM conversion_history WHERE trip_id = ? ORDER BY created_at DESC, id DESC', tripId,
    ),
    read: (id) => db.getFirstAsync<{ trip_id: number | null; category: string | null; updated_at: string | null }>(
      'SELECT trip_id, category, updated_at FROM conversion_history WHERE id = ?', id,
    ),
    set: async (id, tripId, category, stamp) => (await db.runAsync(ASSIST_SET_CATEGORY_SQL, category, stamp, id, tripId)).changes,
    clear: async (id, tripId, category, stamp) => (await db.runAsync(ASSIST_CLEAR_CATEGORY_SQL, stamp, id, tripId, category)).changes,
  };
}
