/**
 * 入力を持つ画面を、閉じるまで `unsaved-changes-store` へ登録する。下タブと外からのリンクの確認が、ここを読む。
 * 返す関数は、保存・削除が成功した画面の印を今すぐ下ろす（画面が残っても聞かないように）。その後で `dirty` が偽から真になれば、また登録する。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { useUnsavedChangesStore, type UnsavedScreen } from '@/stores/unsaved-changes-store';

/** 下タブの印を、登録している値から数え直す（「破棄」で印を下ろしたのに、下書きが残った時） */
export const recountUnsaved = (): void => useUnsavedChangesStore.getState().recount();

export function useUnsavedScreen(dirty: boolean, actions: Omit<UnsavedScreen, 'dirty'> = {}): () => void {
  const [key] = useState(() => ({}));
  // 呼ぶ時の最新の関数を使う（描き直しのたびに登録し直さない）
  const latest = useRef(actions);
  const registered = useRef<string | null>(null);
  const { tab = false } = actions;
  const canDiscard = actions.discard !== undefined;

  const register = useCallback(
    (value: boolean) => {
      useUnsavedChangesStore.getState().setScreen(key, {
        dirty: value,
        tab,
        holding: () => latest.current.holding?.() ?? false,
        discard: canDiscard ? () => latest.current.discard?.() : undefined,
      });
    },
    [key, tab, canDiscard],
  );
  useEffect(() => {
    latest.current = actions;
    // 渡された値が変わった時だけ登録する（下ろした印を、同じ値の描き直しで戻さない）
    const next = `${dirty} ${tab} ${canDiscard}`;
    if (registered.current === next) return;
    registered.current = next;
    register(dirty);
  });
  useEffect(
    () => () => {
      registered.current = null;
      useUnsavedChangesStore.getState().setScreen(key, null);
    },
    [key],
  );
  return useCallback(() => register(false), [register]);
}
