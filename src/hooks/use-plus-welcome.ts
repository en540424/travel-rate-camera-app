/**
 * Pro+ になった時の案内を、旅行タブから 1 回だけ開く。呼ぶのは旅行タブの部品だけ（ほかの画面の入力の途中を覆わない）。
 * `ready` は `plusWelcomeReady`（`lib/proplus/plus-welcome-core.ts`）で作る。
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { plusWelcomeStore } from '@/lib/proplus/plus-welcome';

export function usePlusWelcome({ ready }: { ready: boolean }): void {
  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      let front = true;
      void plusWelcomeStore.claim().then(() => {
        // 待つ間に離れたら開かない（次に前面へ来た時に開く）
        if (front && plusWelcomeStore.takeOpen()) router.push('/proplus/welcome');
      });
      return () => {
        front = false;
      };
    }, [ready]),
  );
}
