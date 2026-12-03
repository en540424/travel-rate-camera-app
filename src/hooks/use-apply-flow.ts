/**
 * Pro+ の画面の「操作の流れ」を React の状態に結ぶ薄い hook（W-14 の独立検品 中②・小1・小2）。判断は `lib/proplus/screen-flow-core.ts` の純粋関数にあり、
 * ここは**道具を渡すだけ**：門（`createBusyGate`。同期で二重の押下を止める）・忙しい印（`busy`）・失敗の理由（`errors`）・前面にあるかの確かめ（`navigation.isFocused()`）。
 *
 * - `flow.run(() => apply(op), opts)`：1回の操作。成功したら（`leaveOnSuccess` なら）前面にある時だけ `onLeave`、失敗したら残って `errors` に理由。
 *   **画面は `result.ok` を読まない**（静的テストで固定）
 * - `flow.errors`：画面は理由の行を描く。**この hook を持つ部品が畳まれない限り残る**（保存の途中で一覧の状態が変わっても、理由の部品を畳まない）
 */
import { useNavigation } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { useT } from '@/i18n';
import { createBusyGate, runApplyFlow, type ApplyResultLike } from '@/lib/proplus/screen-flow-core';

export type ApplyFlowOptions = {
  /** 成功したら画面を離れる（保存・削除）。しない（一覧の固定・並べ替え）なら省く */
  leaveOnSuccess?: boolean;
  onLeave?: () => void;
  /** 始める時（門を取った後）。削除中の印を立てる時などに使う */
  onStart?: () => void;
  /** 終わって画面に残る時（一覧の成功・失敗・保存の失敗）。削除中の印を外す時などに使う。離れる時は呼ばない */
  onStay?: () => void;
};

export function useApplyFlow() {
  const t = useT();
  const navigation = useNavigation();
  // 門は押された時の処理の中でだけ触る（描画中に ref を読まない）
  const gate = useRef(createBusyGate());
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const fallbackError = t('proplus.error.saveFailed');

  const run = useCallback(
    (apply: () => Promise<ApplyResultLike>, opts: ApplyFlowOptions = {}) =>
      runApplyFlow({
        gate: gate.current,
        apply,
        isFocused: () => navigation.isFocused(),
        fallbackError,
        leaveOnSuccess: opts.leaveOnSuccess === true,
        onBusy: setBusy,
        onErrors: setErrors,
        onLeave: () => opts.onLeave?.(),
        onStart: opts.onStart,
        onStay: opts.onStay,
      }),
    [navigation, fallbackError],
  );

  return { busy, errors, run };
}
