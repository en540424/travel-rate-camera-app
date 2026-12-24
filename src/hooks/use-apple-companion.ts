/**
 * ウィジェット・Watch の橋渡しの契機（単位 AW-04・pp12-16 §3-4）：保存の後・権利の変化・起動と前面への復帰・言語と使用中の旅行の切り替え・操作の反映の後。
 * ルートの layout に `<AppleCompanionBoot />` を1つ置く。**橋渡しが無い環境（今の全部の Build）では、何も購読せず・読まず・timer も回さない。**
 */
import { createElement, useCallback, useEffect, useRef, type ReactElement } from 'react';
import { AppState } from 'react-native';

import { APPLE_COMPANION_NATIVE } from '@/config/apple-companion';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useProPlanDetails } from '@/hooks/use-purchases';
import { useTripReader } from '@/hooks/use-trip-reader';
import { useAppLanguage } from '@/i18n';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { canDrainWatchOps } from '@/lib/proplus/proplus-permissions-core';
import { projectionWriteMode } from '@/lib/proplus/proplus-projection-core';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { tripTimeZone } from '@/lib/proplus/schedule-nav-core';
import { tripDate } from '@/lib/proplus/trip-hub-core';
import { appleCompanion, type AppleCompanion, type CompanionFacts } from '@/lib/proplus/widget-bridge';
import { useProPlusStore } from '@/stores/proplus-store';
import { usePurchasesStore } from '@/stores/purchases-store';
import { useTripStore } from '@/stores/trip-store';

/** 権利の確認が終わったか（終わる前は `free` に見える）。通知の予約も同じ条件を使う */
export const rightsSettled = (s: { isInitialized: boolean; customerInfo: unknown; isConfigured: boolean }): boolean =>
  s.isInitialized && (s.customerInfo !== null || !s.isConfigured);

export function AppleCompanionBoot(): ReactElement | null {
  const companion = appleCompanion();
  return companion ? createElement(Running, { companion }) : null;
}

/** store の今の値。削除の途中・保存の結果が分からない間は、データを信用しない（engine と同じく `blocked`） */
function storeNow() {
  const s = useProPlusStore.getState();
  const loadStatus = s.deleteIncomplete || s.saveUnknown ? ({ status: 'blocked', reason: 'read_error' } as const) : s.loadStatus;
  return { state: s.data, loadStatus, drainWatchOps: s.drainWatchOps };
}

function Running({ companion }: { companion: AppleCompanion }): null {
  const access = useProPlusAccess();
  // 権利の確認が終わる前は `free` に見える。`full` でない射影は、確認が終わってから書く（起動の直後に locked を書かない）
  const settled = usePurchasesStore(rightsSettled);
  const { expirationDate } = useProPlanDetails();
  const data = useProPlusStore((s) => s.data);
  const loadState = useProPlusStore((s) => s.loadStatus.status);
  const unsure = useProPlusStore((s) => s.deleteIncomplete || s.saveUnknown);
  const activeTrip = useTripStore((s) => s.activeTrip);
  const language = useAppLanguage();
  const { readAllTrips } = useTripReader();
  const rights = useRef({ access, settled, expirationDate });
  useEffect(() => {
    rights.current = { access, settled, expirationDate };
  }, [access, settled, expirationDate]);

  const facts = useCallback(async (): Promise<CompanionFacts | null> => {
    const writesContent = () => {
      const mode = projectionWriteMode(rights.current.access, storeNow().loadStatus);
      return mode === 'content' || mode === 'empty';
    };
    // 旅行の一覧は中身を書く時だけ読む。読めなければ投げる＝何も書かない（空で代えない）
    const all = writesContent() ? await readAllTrips() : null;
    const now = rights.current;
    if (now.access !== 'full' && !now.settled) return null;
    if (writesContent() && !all) return null; // 読まずに始めた後で中身を書く状態になった：次の契機に任せる
    const { state, loadStatus } = storeNow();
    const chosen = useTripStore.getState().activeTrip;
    const row = all && chosen && all.some((t) => t.id === chosen.id && !t.ended) ? chosen : null;
    // 続いている旅行が在るのに使用中の旅行が決まっていない＝読み込みの途中。旅行の無い中身を書かない
    if (all && !row && all.some((t) => !t.ended)) return null;
    const ended = new Set((all ?? []).filter((t) => t.ended).map((t) => t.id));
    return {
      access: now.access, loadStatus, state, entitlementExpiresAt: now.expirationDate,
      trip: row ? { id: row.id, name: row.name, startDate: tripDate(row.started_at), endDate: tripDate(row.ended_at) } : null,
      tz: tripTimeZone({ events: state.events, tripId: row?.id ?? null, nowMs: Date.now(), deviceTz: deviceTimeZone() }),
      endedTripIds: ended,
    };
  }, [readAllTrips]);

  const publish = useCallback(() => void companion.publish(proPlusPlatform.kv, facts), [companion, facts]);

  const drain = useCallback(async () => {
    const took = await companion.drainOps({
      kv: proPlusPlatform.kv,
      canDrain: () => canDrainWatchOps(rights.current.access, storeNow().loadStatus),
      drain: (ops) => storeNow().drainWatchOps(ops),
    });
    if (took) publish(); // 全部 `stale` でも、`ack` を返す
  }, [companion, publish]);

  /** 待っている書き込み（無ければ null） */
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 中身を出せる間は、保存が続く分をまとめる。出せなくなった時はすぐ書く
  useEffect(() => {
    if (access !== 'full') {
      publish();
      return;
    }
    const timer = setTimeout(() => {
      waiting.current = null;
      publish();
    }, APPLE_COMPANION_NATIVE.saveDebounceMs);
    waiting.current = timer;
    return () => {
      clearTimeout(timer);
      waiting.current = null;
    };
  }, [access, settled, expirationDate, data, loadState, unsure, activeTrip, language, publish]);

  useEffect(() => {
    void drain();
  }, [access, loadState, unsure, drain]);

  useEffect(() => {
    let last = AppState.currentState;
    const app = AppState.addEventListener('change', (next) => {
      const back = last !== 'active' && next === 'active';
      last = next;
      // 背景へ移ると timer が止まるので、待っている分を1回だけ流す
      if (next === 'background' && waiting.current !== null) {
        clearTimeout(waiting.current);
        waiting.current = null;
        publish();
      }
      if (!back) return;
      void drain();
      publish();
    });
    const stopOps = companion.addOpsListener(() => void drain());
    return () => {
      app.remove();
      stopOps();
    };
  }, [companion, drain, publish]);

  return null;
}
