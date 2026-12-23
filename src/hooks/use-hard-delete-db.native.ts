// iOS / Android 用：起動の門が使う DB（`SQLiteProvider` の中）。Web は `use-hard-delete-db.ts`。
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';

export function useHardDeleteDb(): SQLiteDatabase | null {
  return useSQLiteContext();
}

/** 描く前に「印が無い」と分かるか。端末の kv は同期で読まないので、いつも門を通る */
export function canOpenAtOnce(): boolean {
  return false;
}
