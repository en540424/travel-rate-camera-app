/** PP-09 記録の分類の読み書き（iOS／Android。Web は `use-assist-records.web.ts`）。SQL は `db/queries/history-category-suggest.ts` */
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo } from 'react';

import { assistRecordIo } from '@/db/queries/history-category-suggest';
import { useAssistRecordsFrom, type AssistRecords } from '@/hooks/use-assist-records-shared';

export type { AssistRecords } from '@/hooks/use-assist-records-shared';

export function useAssistRecords(tripId: number): AssistRecords {
  const db = useSQLiteContext();
  const io = useMemo(() => assistRecordIo(db), [db]);
  return useAssistRecordsFrom(io, tripId);
}
