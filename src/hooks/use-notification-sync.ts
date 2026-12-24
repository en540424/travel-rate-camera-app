/**
 * 通知の予約の契機（W-16b・設計書 §5-4）：起動・前面への復帰・保存の後・権利の変化・`saveUnknown` が解けた時・使用中の旅行の変化・
 * 旅行の終了と再開や許可の後の合図。続けて来た分は1回にまとめる。言語の変更は契機にしない（通知の文は利用者の入力だけ）。
 * ルートの layout に `<NotificationSyncBoot />` を1つ置く。**通知の部品が無い環境（今の全部の Build）では、何も購読せず・読まず・timer も回さない。**
 */
import { router, type Href } from 'expo-router';
import { createElement, useCallback, useEffect, useRef, type ReactElement } from 'react';
import { AppState } from 'react-native';

import { redirectSystemPath } from '@/app/+native-intent';
import { rightsSettled } from '@/hooks/use-apple-companion';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useTripReader } from '@/hooks/use-trip-reader';
import { notificationBridge } from '@/lib/proplus/notification-bridge';
import type { NotificationFacts, NotificationScheduler } from '@/lib/proplus/notification-scheduler';
import { onNotificationSyncRequest } from '@/lib/proplus/notification-signal';
import { notificationPlanKind } from '@/lib/proplus/proplus-notifications-core';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { useProPlusStore } from '@/stores/proplus-store';
import { usePurchasesStore } from '@/stores/purchases-store';
import { useTripStore } from '@/stores/trip-store';

export const NOTIFICATION_SYNC_DEBOUNCE_MS = 1_000;

export function NotificationSyncBoot(): ReactElement | null {
  const bridge = notificationBridge();
  return bridge ? createElement(Running, { bridge }) : null;
}

function Running({ bridge }: { bridge: NotificationScheduler }): null {
  const access = useProPlusAccess();
  const settled = usePurchasesStore(rightsSettled);
  const storeAccess = useProPlusStore((s) => s.access);
  const data = useProPlusStore((s) => s.data);
  const loadState = useProPlusStore((s) => s.loadStatus.status);
  const unsure = useProPlusStore((s) => s.deleteIncomplete || s.saveUnknown);
  const activeTrip = useTripStore((s) => s.activeTrip);
  const { readAllTrips } = useTripReader();
  const rights = useRef({ access, settled });
  useEffect(() => {
    rights.current = { access, settled };
  }, [access, settled]);

  const facts = useCallback(async (): Promise<NotificationFacts | null> => {
    /** 今、流してよい計画の種類（流さない時は null） */
    const kindNow = () => {
      const s = useProPlusStore.getState();
      // store の access は起動の直後は `hidden`（全部取り消す側）。画面の値と揃うまで流さない
      if (s.access !== rights.current.access) return null;
      // 権利の確認が終わる前は有料の人も `full` でなく見える
      if (s.access !== 'full' && !rights.current.settled) return null;
      const loadStatus = s.deleteIncomplete || s.saveUnknown ? ({ status: 'blocked', reason: 'read_error' } as const) : s.loadStatus;
      const kind = notificationPlanKind(s.access, loadStatus);
      return kind === 'keep' ? null : kind;
    };
    const first = kindNow();
    if (first === null) return null;
    // 旅行の一覧は予約する時だけ読む。読めなければ投げる＝何もしない（空の集合で代えない）
    const rows = first === 'sync' ? await readAllTrips() : null;
    const now = useProPlusStore.getState().data;
    const known = new Set((rows ?? []).map((t) => t.id));
    const ended = new Set((rows ?? []).filter((t) => t.ended).map((t) => t.id));
    for (const r of now.reminders) if (!known.has(r.tripId)) ended.add(r.tripId); // DB に無い旅行
    return {
      data: now,
      plan: (scheduled) => {
        const s = useProPlusStore.getState();
        const kind = kindNow();
        if (kind === null || (kind === 'sync' && (rows === null || s.data !== now))) return { kind: 'keep' };
        return s.planNotifications(scheduled, ended);
      },
    };
  }, [readAllTrips]);

  const run = useCallback(() => void bridge.sync(proPlusPlatform.kv, facts), [bridge, facts]);

  /** 待っている同期（無ければ null） */
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelWaiting = useCallback(() => {
    if (waiting.current !== null) clearTimeout(waiting.current);
    waiting.current = null;
  }, []);
  const poke = useCallback(() => {
    cancelWaiting();
    waiting.current = setTimeout(() => {
      waiting.current = null;
      run();
    }, NOTIFICATION_SYNC_DEBOUNCE_MS);
  }, [cancelWaiting, run]);

  useEffect(() => {
    poke();
  }, [access, settled, storeAccess, data, loadState, unsure, activeTrip, poke]);

  useEffect(() => {
    let last = AppState.currentState;
    const app = AppState.addEventListener('change', (next) => {
      const back = last !== 'active' && next === 'active';
      last = next;
      // 背景へ移ると timer が止まるので、待っている分を流す
      if (back || (next === 'background' && waiting.current !== null)) {
        cancelWaiting();
        run();
      }
    });
    const stopSignal = onNotificationSyncRequest(poke);
    // 行き先は外の道と同じ守り（公開の設定。権利は画面が見る）を通す
    const stopTap = bridge.onTap(() => {
      const to = redirectSystemPath({ path: '/x/trip/reminders', initial: false });
      if (to) router.push(to as Href);
    });
    return () => {
      app.remove();
      stopSignal();
      stopTap();
      cancelWaiting();
    };
  }, [bridge, run, poke, cancelWaiting]);

  return null;
}
