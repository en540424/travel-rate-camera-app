/**
 * 画面の代わりに置き、前に来たら下タブの中へ移る（UX-02 U9b・計画 §2-3）。`/proplus`（Pro+ のホームは無い）と、公開の門が閉の時の `/proplus/*` が使う。
 * `<Redirect>`・`replace` は `(tabs)` を新しく積んで 2 枚（カメラが 2 つ）になるので、`openTab`（`dismissTo`）で移る。下に `(tabs)` が無ければ、この画面が置き換わる。
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { openTab } from '@/components/navigation/open-tab';
import { useUnsavedChangesStore } from '@/stores/unsaved-changes-store';

export function ForwardToTab({ href }: { href: '/' | '/trip' }) {
  useFocusEffect(
    useCallback(() => {
      // 下に未保存の入力の画面（下タブの外）が在る時は、移らずに自分だけ閉じて入力へ返す。下タブの中の未保存は、移っても閉じないので数えない。
      // まとめて閉じる移り方は確認に止められ、「続ける」でこの空の画面が前に残る
      const unsaved = useUnsavedChangesStore.getState();
      if (unsaved.hasDirtyScreen() && !unsaved.hasUnsavedChanges && router.canGoBack()) router.back();
      else openTab(href);
    }, [href]),
  );
  return null;
}
