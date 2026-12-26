/**
 * 入力を持つ画面を、閉じるまで `unsaved-changes-store` へ登録する。下タブと外からのリンクの確認が、ここを読む。
 */
import { useEffect, useRef, useState } from 'react';

import { useUnsavedChangesStore, type UnsavedScreen } from '@/stores/unsaved-changes-store';

export function useUnsavedScreen(dirty: boolean, actions: Omit<UnsavedScreen, 'dirty'> = {}): void {
  const [key] = useState(() => ({}));
  // 呼ぶ時の最新の関数を使う（描き直しのたびに登録し直さない）
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  const canDiscard = actions.discard !== undefined;
  useEffect(() => {
    useUnsavedChangesStore.getState().setScreen(key, {
      dirty,
      holding: () => latest.current.holding?.() ?? false,
      discard: canDiscard ? () => latest.current.discard?.() : undefined,
    });
  }, [key, dirty, canDiscard]);
  useEffect(() => () => useUnsavedChangesStore.getState().setScreen(key, null), [key]);
}
