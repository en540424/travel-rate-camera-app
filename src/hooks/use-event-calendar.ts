/**
 * 予定を端末のカレンダー・Google カレンダーへ追加する（片方向のコピー。このアプリの予定は変えない）。**判断は `lib/proplus/events-screen-core.ts`**
 * （`eventCalendarRequest`＝追加する内容・`calendarAlertFor`＝結果で出す案内）。ここは `device-services` の非同期の呼び出しを、結果を渡す関数にするだけ
 * （画面は `async`・`await`・`.then` を書かない：静的な規則）。結果の案内（Alert）は画面が出す。この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。
 */
import { useCallback } from 'react';

import { addToDeviceCalendar, openExternalUrl } from '@/lib/proplus/device-services';
import type { CalendarOutcomeStatus } from '@/lib/proplus/events-screen-core';
import type { CalendarPayload } from '@/lib/proplus/trip-events-core';

export function useEventCalendar() {
  const addToDevice = useCallback((payload: CalendarPayload, done: (status: CalendarOutcomeStatus) => void): void => {
    void addToDeviceCalendar(payload).then((r) => done(r.status));
  }, []);

  const addToGoogle = useCallback((url: string, done: (opened: boolean) => void): void => {
    void openExternalUrl(url).then((opened) => done(opened));
  }, []);

  return { addToDevice, addToGoogle };
}
