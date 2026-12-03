/**
 * Pro+ の画面の「操作の流れ」を React の状態・store の `apply`・画面遷移に結ぶ薄い hook（W-14 の独立検品 中②・小1・小2、再確認の指摘 B1〜B13）。
 * 判断は `lib/proplus/screen-flow-core.ts` の純粋関数にあり、ここは**道具を渡すだけ**：門（同期で二重の押下を止める）・忙しい印（`busy`）・
 * 失敗の理由（`errors`）・削除中の印（`deleting`）・前面にあるかの確かめ（`navigation.isFocused()`）・戻る動き・旅行がまだあるかの確かめ（`useTrips`）。
 *
 * **画面は store の `apply` を持たない**（この hook が持つ。画面で `useProPlusData()` から `apply` を取り出すことも `useProPlusStore` も静的に禁じている）。
 * - `flow.run(op, opts)`：1回の操作。`op` は `buildXxxOp(...)` の返り。**何も返さない**（画面は結果を読めない）。
 *   成功したら（`leaveOnSuccess` なら）前面にある時だけ戻る・失敗したら残って `errors` に理由。前面にない時の成功は、前面に来た時に戻る
 * - `opts` はデータだけ：`leaveOnSuccess`（成功したら離れるか）・`intent: 'delete'`（削除の保存の間 `flow.deleting` を立てる）・
 *   `requireTripId`（この旅行へ書く操作。保存の前に旅行がまだあるかを確かめ、無ければ理由を出して保存しない）。**戻る動き・結果の読み取りは渡せない**
 * - `fallback`：この画面が一覧を経ずに直接開かれた時（Stack の最初の画面）に戻る先。それ以外は `router.back()`
 * - `flow.errors`・`flow.deleting`：**この hook を持つ部品が畳まれない限り残る**。削除の保存の間に項目が一度「無い」状態になっても、
 *   フォームを持つ親が hook を持てば、理由は消えない（`flow.deleting` を状態の決めに渡して、フォームを保つ）
 */
import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { useTrips } from '@/hooks/use-trips';
import { useT } from '@/i18n';
import type { OpResultV2 } from '@/lib/proplus/proplus-engine-core';
import type { OpContext } from '@/lib/proplus/proplus-store-core';
import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import { createBusyGate, createLeaveDeferral, runApplyFlow } from '@/lib/proplus/screen-flow-core';
import { useProPlusStore } from '@/stores/proplus-store';

/** `buildXxxOp(...)` の返り（store の `apply` が受ける形） */
export type ProPlusOp = (s: ProPlusStateV2, c: OpContext) => OpResultV2<unknown>;

export type ApplyFlowOptions = {
  /** 成功したら画面を離れる（保存・削除・写す）。しない（一覧のチェック・固定・並べ替え）なら省く */
  leaveOnSuccess?: boolean;
  /** 削除の保存の間、`flow.deleting` を立てる */
  intent?: 'delete';
  /** この旅行へ書く操作（追加・写す）。保存の前に、その旅行がまだあるかを確かめる */
  requireTripId?: number | null;
};

export function useApplyFlow(args: { fallback?: Href } = {}) {
  const t = useT();
  const navigation = useNavigation();
  const apply = useProPlusStore((s) => s.apply);
  const { loadTrips } = useTrips();
  const fallback: Href = args.fallback ?? '/proplus';
  // 門・預かりは押された時の処理（と前面に来た時の処理）の中でだけ触る（描画中に ref を読まない）
  const gate = useRef(createBusyGate());
  const deferral = useRef(createLeaveDeferral());
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const fallbackError = t('proplus.error.saveFailed');
  const unavailableError = t('proplus.error.tripGone');

  const leave = useCallback(() => {
    // 一覧を経ずに直接開かれた時（この Stack の最初の画面）は、一覧へ置き換える
    if (navigation.getState()?.index === 0) router.replace(fallback);
    else router.back();
  }, [navigation, fallback]);

  // 前面でない間に成功した操作：前面に来た時に戻る（戻れなければ押せる状態へ戻す）
  useFocusEffect(
    useCallback(() => {
      deferral.current.resume({
        leave,
        release: () => {
          gate.current.exit();
          setBusy(false);
          setDeleting(false);
        },
      });
    }, [leave]),
  );

  const run = useCallback(
    (op: ProPlusOp, opts: ApplyFlowOptions = {}): void => {
      const tripId = opts.requireTripId ?? null;
      void runApplyFlow({
        gate: gate.current,
        deferral: deferral.current,
        apply: () => apply(op),
        precheck: tripId === null ? undefined : async () => (await loadTrips()).some((trip) => trip.id === tripId),
        isFocused: () => navigation.isFocused(),
        fallbackError,
        unavailableError,
        leaveOnSuccess: opts.leaveOnSuccess === true,
        onBusy: setBusy,
        onErrors: setErrors,
        onLeave: leave,
        onStart: opts.intent === 'delete' ? () => setDeleting(true) : undefined,
        onStay: opts.intent === 'delete' ? () => setDeleting(false) : undefined,
      });
    },
    [apply, loadTrips, navigation, leave, fallbackError, unavailableError],
  );

  return { busy, errors, deleting, run };
}

export type ApplyFlow = ReturnType<typeof useApplyFlow>;
