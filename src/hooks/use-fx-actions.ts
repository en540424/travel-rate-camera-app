/**
 * 為替の画面の操作（W-10a・設計書 §4-3・§4-10）：同意の保存・取り消し・定期更新の切り替え・確認の決め・端末の状態の読み。
 * 画面は `fx-storage-core`・`fx-service`・`use-fx-deps*` を import せず、**`useFx()`（取得の契機）とこの hook だけ**を使う（INV-10）。
 * 判断・書き込みは `lib/fx/fx-actions-core.ts`（React を使わない核。node のテストが偽の置き場・偽の旅行の書き込みで動かす）。ここは本物の部品を結ぶだけ。
 *
 * - 「新しい値を使う」は **`use-trips` の `confirmTripAutoRate`（W-10a3・W-08 の `setTripAutoRate` の条件に「アーカイブでない・今の値より新しい」を足した1文・書いた後の store の読み直しつき）** で書く。取得の経路の `setActiveTripAutoRate` は使わない
 * - プラン別のファイルは作らない（`use-fx-deps.native.ts`・`use-fx-deps.ts` が置き場の違いを持つ）
 */
import { useMemo } from 'react';

import { useFxDeps } from '@/hooks/use-fx-deps';
import { useHasTier } from '@/hooks/use-purchases';
import { useTrips } from '@/hooks/use-trips';
import { canShowFxEntry, createFxActions, type FxActions } from '@/lib/fx/fx-actions-core';
import type { PlanTier } from '@/lib/plan-tier-core';
import { useFxStore } from '@/stores/fx-store';

export type { FxActions, FxConfirmDecision, FxConfirmOutcome, FxStoredView, FxWriteOutcome } from '@/lib/fx/fx-actions-core';

/**
 * 為替の入口を出してよいか（`useFxActions().canShowFxUi()` と同じ判断）。**`useTrips()` を呼ばない**＝為替の入口の判断だけを、設定のタブへ持ち込む（W-10c 検品・小-1）：
 * 設定のタブは元から `useTrips()` を1回呼ぶので、`useFxActions()` を呼ぶと、入口が出ない本番・無料版でも、使用中の旅行が無い間の DB の読みが1回増えていた。
 * 読み書き・通信はしない（作るだけ）
 */
export function useFxEntryVisible(): boolean {
  const deps = useFxDeps();
  const hasPro = useHasTier('pro');
  const hasProPlus = useHasTier('pro_plus');
  const tier: PlanTier = hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';
  return canShowFxEntry({
    available: () => (deps.available === undefined ? true : deps.available()),
    tier,
    sourceReady: () => deps.source.configured === undefined || deps.source.configured(),
  });
}

export function useFxActions(): FxActions {
  const deps = useFxDeps();
  const hasPro = useHasTier('pro');
  const hasProPlus = useHasTier('pro_plus');
  const tier: PlanTier = hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';
  const { confirmTripAutoRate } = useTrips();
  return useMemo(
    () =>
      createFxActions({
        storage: deps.storage,
        tier,
        now: deps.now,
        available: () => (deps.available === undefined ? true : deps.available()),
        parseValue: (value) => deps.trips.parseValue(value),
        readTrip: (id) => deps.trips.getTrip(id),
        confirmTripAutoRate,
        sourceReady: () => deps.source.configured === undefined || deps.source.configured(),
        allowMock: () => deps.source.id === 'mock',
        pending: {
          get: () => useFxStore.getState().pendingSurge,
          clear: () => useFxStore.getState().clearPendingSurge(),
        },
      }),
    [deps, tier, confirmTripAutoRate],
  );
}
