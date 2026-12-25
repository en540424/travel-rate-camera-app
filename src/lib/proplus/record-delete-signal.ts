/**
 * 記録を消した合図（H-X82 ③）。記録の削除（`db/queries/history.ts`）が、DB の削除が成功した後に出し、Pro+ の store が場所との結び付きを片付ける。
 * 聞き手がいなければ何も起きない。投げない・待たせない（記録の削除は、片付けの成否に依らない）
 */
/** 渡した記録の id のうち、DB にまだ在る物を返す */
export type ReadExistingRecords = (ids: number[]) => Promise<number[]>;

const listeners = new Set<(read: ReadExistingRecords) => unknown>();

export function onRecordsDeleted(listener: (read: ReadExistingRecords) => unknown): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyRecordsDeleted(read: ReadExistingRecords): void {
  listeners.forEach((l) => {
    try {
      l(read);
    } catch {
      // 削除した側を止めない
    }
  });
}
