/**
 * 為替の画面の操作（W-10a・設計書 §4-3・§4-10）：同意の保存・取り消し・定期更新の切り替え・確認の決め・端末の状態の読み。
 * 画面は `fx-storage-core`・`fx-service`・`use-fx-deps*` を import せず、**`useFx()`（取得の契機）とこの hook だけ**を使う（INV-10）。
 * 判断・書き込みは `lib/fx/fx-actions-core.ts`（React を使わない核。node のテストが偽の置き場・偽の旅行の書き込みで動かす）。ここは本物の部品を結ぶだけ。
 *
 * - 「新しい値を使う」は **`use-trips` の `confirmTripAutoRate`（W-10a3・W-08 の `setTripAutoRate` の条件に「アーカイブでない・今の値より新しい」を足した1文・書いた後の store の読み直しつき）** で書く。取得の経路の `setActiveTripAutoRate` は使わない
 * - プラン別のファイルは作らない（`use-fx-deps.native.ts`・`use-fx-deps.ts` が置き場の違いを持つ）
 */
import { useEffect, useMemo, useState } from 'react';

import { useFxDeps } from '@/hooks/use-fx-deps';
import { useHasTier } from '@/hooks/use-purchases';
import { useTrips } from '@/hooks/use-trips';
import { createFxActions, fxEntryGate, fxEntryVisibleFor, type FxActions, type FxConsentStatus } from '@/lib/fx/fx-actions-core';
import type { PlanTier } from '@/lib/plan-tier-core';
import { useFxStore } from '@/stores/fx-store';

export type { FxActions, FxConfirmDecision, FxConfirmOutcome, FxStoredView, FxWriteOutcome } from '@/lib/fx/fx-actions-core';

/**
 * 旅行タブの「為替の自動取得」の行を出してよいか（2段の門。Human の決定 2026-12-05：Free へ下がった後も、同意の撤回に届く）。
 * **`useTrips()` を呼ばない**＝為替の入口の判断だけを、旅行タブへ持ち込む（W-10c 検品・小-1）：旅行タブは元から `useTrips()` を1回呼ぶので、`useFxActions()` を呼ぶと、
 * 入口が出ない本番・無料版でも、使用中の旅行が無い間の DB の読みが1回増えていた。
 *
 * 評価の順（`fxEntryGate`）：**available → sourceReady → Pro 以上**。偽になったらそこで止めて**何も読まない**（本番の Build＝出所が設定されていない・Web の本番は、今までと同じく読み 0）。
 * Pro 以上は同意を読まずに出す。ただし**起動の直後は購入の状態を読み終えるまで、プランが 'free'（購入の store の初めの値）**なので、環境が出せる Build ではその間に同意を**1回**読む
 * （読み終えて Pro 以上と分かった後は読み直さない）。出所が設定されていない Build（本番）・Web の本番は、プランに依らず読み 0。
 * **無料版（で環境が出せる Build）の時だけ、同意の状態を1回読み**、同意が残っている（`present`）時に出す。
 * 読み直すのは、門・置き場が変わった時（Pro から無料版へ下がった時を含む）。**撤回の直後に旅行タブへ戻っても、行は次にこの hook が作り直されるまで残る**
 * （撤回した後に開く為替の設定の画面は、無料版の案内だけを出す）。読むだけ・書かない・通信しない
 */
export function useFxEntryVisible(): boolean {
  const deps = useFxDeps();
  const hasPro = useHasTier('pro');
  const hasProPlus = useHasTier('pro_plus');
  const tier: PlanTier = hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';
  const gate = fxEntryGate({
    available: () => (deps.available === undefined ? true : deps.available()),
    tier,
    sourceReady: () => deps.source.configured === undefined || deps.source.configured(),
  });
  const needsConsentRead = gate === 'needs_consent_read';
  const [consent, setConsent] = useState<FxConsentStatus | null>(null);
  useEffect(() => {
    if (!needsConsentRead) return;
    let alive = true;
    deps.storage.readConsentStatus().then(
      (status) => {
        if (alive) setConsent(status);
      },
      () => {
        if (alive) setConsent('unreadable');
      },
    );
    return () => {
      alive = false;
      // 門が閉じた・Pro 以上になった後に無料版へ戻った時、前の読みを残さない（読み直すまで出さない）
      setConsent(null);
    };
  }, [needsConsentRead, deps]);
  return fxEntryVisibleFor(gate, consent);
}

/**
 * 旅行の作成画面が使う分だけ（入口を出してよいか・端末の状態の読み・模擬の値を使ってよいか）。書く操作は持たない。
 * **`useTrips()` を呼ばない**（独立検品の中-1）：呼ぶと、使用中の旅行が無い間、入口の出ない無料版・国内でも旅行の一覧の読みが 1 回増える
 */
export function useFxScreenReads(): Pick<FxActions, 'canShowFxUi' | 'readView' | 'allowMock'> {
  const deps = useFxDeps();
  const hasPro = useHasTier('pro');
  const hasProPlus = useHasTier('pro_plus');
  const tier: PlanTier = hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';
  return useMemo(() => fxActionsFor(deps, tier, async () => false), [deps, tier]);
}

function fxActionsFor(deps: ReturnType<typeof useFxDeps>, tier: PlanTier, confirmTripAutoRate: Parameters<typeof createFxActions>[0]['confirmTripAutoRate']): FxActions {
  return createFxActions({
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
  });
}

export function useFxActions(): FxActions {
  const deps = useFxDeps();
  const hasPro = useHasTier('pro');
  const hasProPlus = useHasTier('pro_plus');
  const tier: PlanTier = hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';
  const { confirmTripAutoRate } = useTrips();
  return useMemo(() => fxActionsFor(deps, tier, confirmTripAutoRate), [deps, tier, confirmTripAutoRate]);
}
