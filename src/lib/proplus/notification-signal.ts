/** 通知の予約をもう一度合わせる合図（W-16b）。旅行の終了・再開、許可の後、遅れて終わった OS の呼び出しの後に出す。聞き手がいなければ何も起きない。投げない */
const listeners = new Set<() => void>();

export function onNotificationSyncRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function requestNotificationSync(): void {
  listeners.forEach((l) => {
    try {
      l();
    } catch {
      // 呼び手（旅行の操作など）を止めない
    }
  });
}
