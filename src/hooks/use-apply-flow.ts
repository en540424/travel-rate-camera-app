/**
 * Pro+ の画面の「操作の流れ」を React の状態・store の `apply`・画面遷移に結ぶ**薄い**hook（W-14 の独立検品 中②・小1・小2・再確認の指摘 B1〜B13、
 * W-16a の検品 M24〜M27）。**判断は `lib/proplus/screen-flow-core.ts` の純粋関数にあり、ここは道具を渡すだけ**：
 * - `buildApplyFlowDeps`：`opts` → 流れへ渡す値（成功で離れるか・旅行の確かめ・削除中の印）。戻る動きの選び方（`leaveFlow`）・旅行がまだあるかの確かめ（`tripStillExists`）も core
 * - `resumeDeferredLeave`：前面に来た時の後始末（戻る・戻せなければ門を戻す）
 * - `runApplyFlow`：1回の操作（門・忙しい印・確かめ・保存・結果での分岐）
 * hook に残るのは、React の状態（`busy`・`errors`・`deleting`・門の `ref`）・store の `apply`・`router`・`navigation` を「道具」にまとめて渡すこと。
 * 呼び出しは1つずつ・分岐は無い（`proplus-screens-static.test.mjs` が数えて固定する）。
 * **この hook の本文は、構文木から作り直した文で期待値（`lib/proplus/hook-frozen-bodies.mjs`）と文ごとに比べて固定している（空白の違いは無視される）**（同じ名前を別に定義し直す書き換えを止めるため）。
 * **hook を直す時は、その期待値も一緒に直す**（`node src/lib/proplus/hook-freeze.mjs` の出力を見て貼り替える。コメント・空白の違いでは落ちない）
 *
 * **画面は store の `apply` を持たない**（この hook が持つ。画面で `useProPlusData()` から `apply` を取り出すことも `useProPlusStore` も静的に禁じている）。
 * - `flow.run(op, opts)`：1回の操作。`op` は `buildXxxOp(...)` の返り。**何も返さない**（画面は結果を読めない）。
 *   成功したら（`leaveOnSuccess` なら）前面にある時だけ戻る・失敗したら残って `errors` に理由。前面にない時の成功は、前面に来た時に戻る
 * - `opts` はデータだけ（`ApplyFlowOptions`＝core）：`leaveOnSuccess`・`intent: 'delete'`（削除の保存の間 `flow.deleting` を立てる）・
 *   `requireTripId`（この旅行へ書く操作。保存の前に旅行がまだあるかを確かめ、無ければ理由を出して保存しない）。**戻る動き・結果の読み取りは渡せない**
 * - `fallback`：この画面が一覧を経ずに直接開かれた時（Stack の最初の画面）に戻る先。それ以外は `router.back()`。
 *   **描画のたびに作り直した値を渡してよい**（呼ぶ時点の値を使う。前面にある間、描くたびに後始末が走り直さない）
 * - `flow.errors`・`flow.deleting`：**この hook を持つ部品が畳まれない限り残る**。削除の保存の間に項目が一度「無い」状態になっても、
 *   フォームを持つ親が hook を持てば、理由は消えない（`flow.deleting` を状態の決めに渡して、フォームを保つ）
 * - `flow.isRunning()`：操作が流れている間（旅行の確かめ・保存）だけ真。画面の外（`useDiscardGuard` の `holding`）が呼ぶ時点の値を読む
 * - `flow.clearErrors()`：理由の行を消す（一覧で、リストの種類・範囲を切り替えた時に、前のリストの失敗を残さない）
 * - 旅行の確かめは `useTripReader`（旅行の表を読むだけ）。`useTrips()` は使わない（開いただけで使用中の旅行を選び、通貨の設定を変えてしまう）
 */
import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useTripReader } from '@/hooks/use-trip-reader';
import { useT } from '@/i18n';
import type { OpResultV2 } from '@/lib/proplus/proplus-engine-core';
import type { OpContext } from '@/lib/proplus/proplus-store-core';
import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import {
  buildApplyFlowDeps, createBusyGate, createLeaveDeferral, resumeDeferredLeave, runApplyFlow,
  type ApplyFlowOptions, type FlowTools,
} from '@/lib/proplus/screen-flow-core';
import { useProPlusStore } from '@/stores/proplus-store';
import { consumeSharedItem } from '@/stores/share-inbox-store';

export type { ApplyFlowOptions };

/** `buildXxxOp(...)` の返り（store の `apply` が受ける形） */
export type ProPlusOp = (s: ProPlusStateV2, c: OpContext) => OpResultV2<unknown>;

export function useApplyFlow(args: { fallback?: Href } = {}) {
  const t = useT();
  const navigation = useNavigation();
  const apply = useProPlusStore((s) => s.apply);
  const { readAllTrips } = useTripReader();
  // 門・預かり・戻り先は押された時の処理（と前面に来た時の処理）の中でだけ触る（描画中に ref を読まない）
  const gate = useRef(createBusyGate());
  const deferral = useRef(createLeaveDeferral());
  const fallback = useRef<Href>('/proplus');
  useEffect(() => {
    fallback.current = args.fallback ?? '/proplus';
  });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const fallbackError = t('proplus.error.saveFailed');
  const unavailableError = t('proplus.error.tripGone');

  const tools = useCallback((): FlowTools<Href> => ({
    gate: gate.current,
    deferral: deferral.current,
    readTrips: readAllTrips,
    isFocused: () => navigation.isFocused(),
    getStackIndex: () => navigation.getState()?.index,
    getFallback: () => fallback.current,
    back: () => router.back(),
    replace: (href) => router.replace(href),
    fallbackError,
    unavailableError,
    setBusy,
    setErrors,
    setDeleting,
    consumeShared: consumeSharedItem,
  }), [readAllTrips, navigation, fallbackError, unavailableError]);

  // 前面でない間に成功した操作：前面に来た時に戻る（戻れなければ押せる状態へ戻す）
  useFocusEffect(useCallback(() => {
    resumeDeferredLeave(tools());
  }, [tools]));

  const run = useCallback((op: ProPlusOp, opts: ApplyFlowOptions = {}): void => {
    void runApplyFlow(buildApplyFlowDeps(tools(), () => apply(op), opts));
  }, [apply, tools]);

  const clearErrors = useCallback((): void => setErrors([]), []);

  const isRunning = useCallback((): boolean => gate.current.running(), []);

  return { busy, errors, deleting, run, clearErrors, isRunning };
}

export type ApplyFlow = ReturnType<typeof useApplyFlow>;
