/**
 * 起動の門と PX-07 の起動の続きの結線（HD-07。設計書 §3-11）。決めは `lib/hard-delete/gate-core.ts`、ここは口を結ぶだけ。
 * ルートの `HardDeleteGate` が 1 回だけ使う。削除の確認の口（`confirm`・`precheck`）と、旅行の削除を始める口はここから呼ばない。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { canOpenAtOnce, useHardDeleteDb } from '@/hooks/use-hard-delete-db';
import { allDeleteFor } from '@/lib/hard-delete/all-delete';
import { createGate, type GateAction } from '@/lib/hard-delete/gate-core';
import { tripDeleteFor } from '@/lib/hard-delete/trip-delete';
import { useProPlusStore } from '@/stores/proplus-store';

export function useHardDeleteResume() {
  // Web の型に合わせてある（iOS・Android は Metro が `.native` の実体を読み、DB は必ず在る）
  const db = useHardDeleteDb();
  const [gate] = useState(() => createGate(
    {
      flow: allDeleteFor(db!),
      trip: tripDeleteFor(db!),
      loadProPlus: () => useProPlusStore.getState().load(),
      schedule: (callback, ms) => {
        const id = setTimeout(callback, ms);
        return () => clearTimeout(id);
      },
    },
    { openAtOnce: canOpenAtOnce() },
  ));
  const state = useSyncExternalStore(gate.subscribe, gate.getState, gate.getState);
  useEffect(() => {
    gate.start();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') gate.onForeground();
    });
    return () => {
      subscription.remove();
      gate.stop();
    };
  }, [gate]);
  // 中の部品の effect（`ProPlusBoot` の読み込み）の後に走る：続きの後半は読み込みの後（§3-11 の 5 → 6）
  useEffect(() => {
    if (state.mounted) gate.afterMount();
  }, [gate, state.mounted]);
  return { ...state, press: (action: GateAction) => gate.press(action) };
}
