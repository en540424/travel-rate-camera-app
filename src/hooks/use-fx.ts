/**
 * 為替の取得の操作（W-09・設計書 §4-3・§4-9・§4-11）：契機を受けて `fx-service` を動かし、結果を `fx-store` と使用中の旅行の store へ写す。
 * **`fx-service` を import してよいのは `hooks/use-fx*.ts` だけ**（INV-10 の静的テスト 2）。画面は取得の操作を **この hook 経由でだけ**呼ぶ
 * （W-10 が呼ぶ。今の画面は呼ばない＝今の利用者に何も起きない）。
 *
 * - 判断（通信してよいか・旅行へ何を書くか）は `fx-service`・core。ここは結ぶだけ
 * - **DB を書いた後の `getTripById` → `setActiveTrip`**：`fx-service` は書いた旅行の id を返すだけで store を知らない。ここで `reloadTripAfterWrite`
 *   （`trip-write-flow.ts`）に渡し、**store の「今の使用中の旅行」を入れる直前に読んで**、書いた旅行が使用中の時だけ入れる（書き込みの await の間に
 *   別の旅行へ切り替えられても、古い旅行を store へ戻さない）
 * - 例外を外へ出さない（`runFxAndApply` は投げない）。結果が `skipped`（無料版・同意なし・間隔の内側）の時は、store も触らない
 */
import { useCallback } from 'react';

import type { CurrencyCode } from '@/constants/currencies';
import { reloadTripAfterWrite, type TripStoreDeps } from '@/db/queries/trip-write-flow';
import type { TripRow } from '@/db/queries/trips';
import { useFxDeps } from '@/hooks/use-fx-deps';
import { useHasTier } from '@/hooks/use-purchases';
import type { FxRefreshTrigger, FxRunResult } from '@/lib/fx/fx-run-types';
import { runFxRefresh, runFxStored, type FxServiceDeps } from '@/lib/fx/fx-service';
import type { PlanTier } from '@/lib/plan-tier-core';
import { useFxStore } from '@/stores/fx-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useTripStore } from '@/stores/trip-store';

/** 結果の写し先（テストは偽を渡す） */
export type FxSinks = {
  setFetching: (fetching: boolean) => void;
  applyRunResult: (result: FxRunResult) => void;
  /** 書いた旅行を読み直して、使用中の旅行なら store へ入れる */
  reloadTrip: (id: number) => Promise<void>;
};

function swallow(fn: () => void): void {
  try {
    fn();
  } catch {
    // 画面の状態を写せなくても、取得の結果は変えない
  }
}

/**
 * 契機を受けて取得し、結果を写す。**投げない**。`skipped`・`error` の時は何も写さない（W-10a：`skipped` に `stored`＝通信せず端末のスナップショットを
 * 旅行へ反映した結果が付く時だけ、写して書いた旅行を読み直す）。
 * 「取得中」の印は、通信を始める時だけ付ける（通信しない契機では store を変えない）。
 * 契機 `stored`（W-10a）は**通信しない**：端末のスナップショットだけを、使用中の自動の旅行へ反映する（`runFxStored`。門は取得と同じ）。
 */
export async function runFxAndApply(
  deps: FxServiceDeps,
  request: { trigger: FxRefreshTrigger; tier: PlanTier },
  sinks: FxSinks,
): Promise<FxRunResult> {
  let fetching = false;
  try {
    const result =
      request.trigger === 'stored'
        ? await runFxStored(deps, { tier: request.tier })
        : await runFxRefresh(deps, { trigger: request.trigger, tier: request.tier }, {
            onFetchStart: () => {
              fetching = true;
              swallow(() => sinks.setFetching(true));
            },
          });
    if ((result.status === 'skipped' && result.stored === undefined) || result.status === 'error') return result;
    swallow(() => sinks.applyRunResult(result));
    const updated = result.status === 'fetched' ? result.updatedTripIds : result.status === 'skipped' ? (result.stored?.updatedTripIds ?? []) : [];
    for (const id of updated) {
      try {
        await sinks.reloadTrip(id);
      } catch {
        // 読み直せなくても、DB の値は書けている。次の読み込みで揃う
      }
    }
    return result;
  } catch {
    return { status: 'error' };
  } finally {
    if (fetching) swallow(() => sinks.setFetching(false));
  }
}

/** 書いた後の store への出入り（`use-trips.native.ts` と同じ。使用中の旅行は**入れる直前に** store から読む） */
const tripStore: TripStoreDeps = {
  activeTripId: () => useTripStore.getState().activeTrip?.id ?? null,
  setActiveTrip: (trip) => useTripStore.getState().setActiveTrip(trip),
  setSelectedCurrency: (code: CurrencyCode) => useSettingsStore.getState().setSelectedCurrency(code),
};

/** 本物の store へ写す先。L は変わらないので、選択中の通貨は触らない（`syncCurrency: false`） */
export function createFxSinks(deps: FxServiceDeps<TripRow>): FxSinks {
  return {
    setFetching: (fetching) => useFxStore.getState().setFetching(fetching),
    applyRunResult: (result) => useFxStore.getState().applyRunResult(result),
    reloadTrip: async (id) => {
      await reloadTripAfterWrite(() => deps.trips.getTrip(id), tripStore, id, { syncCurrency: false });
    },
  };
}

export type FxHandle = {
  tier: PlanTier;
  /**
   * 契機を渡して取得する（無料版・同意なし・間隔の内側・Web の本番では通信しない）。投げない。
   * 間隔の内側で終わった時は、端末のスナップショットを旅行へ反映する（結果の `stored`）。契機 `stored` は**通信しない**反映だけ（W-10a）
   */
  refresh: (trigger: FxRefreshTrigger) => Promise<FxRunResult>;
};

/**
 * 型の固定：`FxHandle` に tier と refresh 以外の欄（`deps` など）を足すと、型の検査（tsc）が通らない。
 * 画面へ `deps`（`deps.source.fetchLatest` を直接呼べる）を渡さない（INV-10。実行時の形は use-fx-w09.test.mjs の U01 が固定する）
 */
type FxHandleOnlyTierAndRefresh<T extends { tier: PlanTier; refresh: unknown } & Record<Exclude<keyof T, 'tier' | 'refresh'>, never>> = T;
export type FxHandleChecked = FxHandleOnlyTierAndRefresh<FxHandle>;

/** 実効のプランから `PlanTier` を作る（DEV のプランの切り替えを反映する `useHasTier` と同じ判定） */
function tierOf(hasPro: boolean, hasProPlus: boolean): PlanTier {
  return hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';
}

export function useFx(): FxHandle {
  const deps = useFxDeps();
  const hasPro = useHasTier('pro');
  const hasProPlus = useHasTier('pro_plus');
  const tier = tierOf(hasPro, hasProPlus);
  const refresh = useCallback(
    (trigger: FxRefreshTrigger): Promise<FxRunResult> => {
      return runFxAndApply(deps, { trigger, tier }, createFxSinks(deps));
    },
    [deps, tier],
  );
  return { tier, refresh };
}
