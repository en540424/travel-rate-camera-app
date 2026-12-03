/**
 * 「いま」の時刻を持つ薄い hook（W-16a）。リマインダーの一覧・フォームが「過ぎた時刻か」を決めるために使う。
 * 描画の最中に `Date.now()` を呼ばない（描画は同じ入力で同じ結果にする：`react-hooks/purity`）ので、時刻は state に持ち、
 * **画面が前面に来た時**と**1分ごと**に更新する。判断（過ぎたか）は `lib/proplus/reminders-screen-core.ts` の純粋関数。
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

const REFRESH_MS = 60_000;

export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
      const timer = setInterval(() => setNow(new Date()), REFRESH_MS);
      return () => clearInterval(timer);
    }, []),
  );
  return now;
}
