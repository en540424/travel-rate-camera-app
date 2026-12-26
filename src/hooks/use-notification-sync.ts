/**
 * 通知の予約の契機（W-16b・設計書 §5-4）：起動・前面への復帰・保存の後・権利の変化・`saveUnknown` が解けた時・使用中の旅行の変化・
 * 旅行の終了と再開や許可の後の合図。続けて来た分は1回にまとめる。言語の変更は契機にしない（通知の文は利用者の入力だけ）。
 * ルートの layout に `<NotificationSyncBoot />` を1つ置く。**通知の部品が無い環境（Web・部品を入れる前の Build）では、何も購読せず・読まず・timer も回さない。**
 */
import { router, type Href } from 'expo-router';
import { createElement, useCallback, useEffect, useRef, type ReactElement } from 'react';
import { AppState } from 'react-native';

import { externalPath } from '@/app/+native-intent';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useTripReader } from '@/hooks/use-trip-reader';
import { notificationBridge } from '@/lib/proplus/notification-bridge';
import type { NotificationFacts, NotificationScheduler } from '@/lib/proplus/notification-scheduler';
import { onNotificationSyncRequest } from '@/lib/proplus/notification-signal';
import { notificationPlanKind } from '@/lib/proplus/proplus-notifications-core';
import { targetAlive } from '@/lib/proplus/proplus-reminders-core';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { rightsSettled } from '@/lib/rights-settled-core';
import { useProPlusStore } from '@/stores/proplus-store';
import { usePurchasesStore } from '@/stores/purchases-store';
import { useTripStore } from '@/stores/trip-store';

export const NOTIFICATION_SYNC_DEBOUNCE_MS = 1_000;
/** 済まなかった同期のやり直し。回数は、保存などの新しい契機と前面への復帰で数え直す（合図では数え直さない） */
export const NOTIFICATION_RETRY_MS = 5_000;
export const NOTIFICATION_RETRY_MAX = 3;
/**
 * 合図で始める同期の上限（数え直しはやり直しと同じ）。OS の口が遅いと、遅れて効いた取り消しの合図 → 同期 → また時間切れの取り消し、が
 * 続き得る。越えた分は捨てず、背景へ移る時に1回流す
 */
export const NOTIFICATION_SIGNAL_MAX = 10;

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
      // ファイルが無いと確かめた `full`：鳴る物は1つも無いので、OS に残った自分の予約（全削除の後に遅れて効いた分など）を取り消す。
      // 画面の「次に鳴る」は変えないので、`notificationPlanKind` は変えずにここで決める
      if (s.access === 'full' && loadStatus.status === 'empty') return 'wipe' as const;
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
      gone: (reminderId) => {
        const kind = kindNow();
        if (kind === null) return false;
        if (kind === 'wipe') return true;
        const s = useProPlusStore.getState();
        // 読めていないデータは「消した」の根拠にしない（空や古い状態で、残っている物の通知を消さない）
        if (s.loadStatus.status !== 'ok' || s.deleteIncomplete || s.saveUnknown) return false;
        const r = s.data.reminders.find((x) => x.id === reminderId);
        if (!r || r.deletedAt != null) return true;
        // 対象の予定・持ち物/買い物の項目を消した。行は「対象が無い」で残るが、通知の本文は予定の名前なので、出ている分は消す
        if (!targetAlive(s.data, r.target)) return true;
        // 旅行の行が無い（完全削除の途中）。終了（アーカイブ）は行が在るので、ここに入らない
        return rows !== null && s.data === now && !known.has(r.tripId);
      },
      plan: (scheduled) => {
        const s = useProPlusStore.getState();
        const kind = kindNow();
        if (kind === null || (kind === 'sync' && (rows === null || s.data !== now))) return { kind: 'keep' };
        if (kind === 'wipe') return { kind: 'cancel_all', cancel: Object.entries(scheduled).map(([reminderId, e]) => ({ reminderId, osId: e.osId })) };
        return s.planNotifications(scheduled, ended);
      },
    };
  }, [readAllTrips]);

  /** 待っている同期・やり直し（無ければ null） */
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retry = useRef<{ timer: ReturnType<typeof setTimeout> | null; count: number; incomplete: boolean; signals: number; held: boolean; last: Promise<boolean> | null }>({ timer: null, count: 0, incomplete: false, signals: 0, held: false, last: null });
  const cancelRetry = useCallback(() => {
    if (retry.current.timer !== null) clearTimeout(retry.current.timer);
    retry.current.timer = null;
  }, []);
  const cancelWaiting = useCallback(() => {
    if (waiting.current !== null) clearTimeout(waiting.current);
    waiting.current = null;
  }, []);

  const run = useCallback(function start() {
    cancelRetry();
    retry.current.held = false;
    const job = bridge.sync(proPlusPlatform.kv, facts);
    // まとめられた同期は同じ約束が返る。結果は1回だけ扱う
    if (retry.current.last === job) return;
    retry.current.last = job;
    void job.then((done) => {
      if (retry.current.last !== job) return;
      retry.current.last = null;
      retry.current.incomplete = !done;
      if (!done && retry.current.count < NOTIFICATION_RETRY_MAX) {
        retry.current.count++;
        cancelRetry();
        retry.current.timer = setTimeout(start, NOTIFICATION_RETRY_MS);
      }
    });
  }, [bridge, facts, cancelRetry]);

  const poke = useCallback(() => {
    cancelWaiting();
    waiting.current = setTimeout(() => {
      waiting.current = null;
      run();
    }, NOTIFICATION_SYNC_DEBOUNCE_MS);
  }, [cancelWaiting, run]);

  useEffect(() => {
    retry.current.count = 0;
    retry.current.signals = 0;
    poke();
  }, [access, settled, storeAccess, data, loadState, unsure, activeTrip, poke]);

  useEffect(() => {
    const retrying = retry.current; // 中身だけを書き換え、入れ替えない
    let last = AppState.currentState;
    const app = AppState.addEventListener('change', (next) => {
      const back = last !== 'active' && next === 'active';
      last = next;
      if (back) {
        retry.current.count = 0;
        retry.current.signals = 0;
      }
      // 背景へ移ると timer が止まるので、待っている分・済んでいない分を流す
      if (back || (next === 'background' && (waiting.current !== null || retry.current.incomplete || retry.current.held))) {
        cancelWaiting();
        run();
      }
    });
    const stopSignal = onNotificationSyncRequest(() => {
      if (retry.current.signals >= NOTIFICATION_SIGNAL_MAX) {
        retry.current.held = true;
        return;
      }
      retry.current.signals++;
      poke();
    });
    // 行き先は外の道と同じ守り（公開の設定。権利は画面が見る）を通す
    const stopTap = bridge.onTap(() => {
      const to = externalPath('/x/trip/reminders');
      // 行き先がホーム（公開の門が閉）の時は何もしない：`push` は下タブをもう 1 枚積み、`openTab` は上の画面を閉じて書きかけの確認を出す。開いている画面のままにする
      if (to && to !== '/') router.push(to as Href);
    });
    return () => {
      app.remove();
      stopSignal();
      stopTap();
      cancelWaiting();
      cancelRetry();
      retrying.last = null;
    };
  }, [bridge, run, poke, cancelWaiting, cancelRetry]);

  return null;
}
