// Web 用：DB は無い（`use-hard-delete-db.native.ts` が実体）。
import type { SQLiteDatabase } from 'expo-sqlite';

import { ALL_DATA_DELETE_MARKER_KEY, TRIP_DELETE_MARKER_KEY } from '@/lib/hard-delete/marker-core';

export function useHardDeleteDb(): SQLiteDatabase | null {
  return null;
}

/**
 * 描く前に「印が無い」と分かるか。静的な出力（サーバー）は中をそのまま描く。ブラウザーは 2 つの印のキーが無ければ、最初の描画から中を描く
 * （印が無い時の出力と描画を変えない）。読めなければ門を通る
 */
export function canOpenAtOnce(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return [ALL_DATA_DELETE_MARKER_KEY, TRIP_DELETE_MARKER_KEY].every((key) => localStorage.getItem(`travelrate:${key}`) === null);
  } catch {
    return false;
  }
}
