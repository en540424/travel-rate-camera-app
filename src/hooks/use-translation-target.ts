/**
 * 訳先（翻訳先の言語）の読み込み（GX-09 U3・設計書 §4-2・§5）。端末の対応言語を最初に1回だけ読んで覚え、
 * 表示言語と合わせて `translationTargetState`（core）で訳先を決める。判断は core（`translation-plan-core.ts`）にあり、ここは結ぶだけ。
 *
 * 呼ぶ側の注意：`ready` が偽の間は端末の一覧が未取得で、ja 以外の訳先は表示言語そのもの。
 * 読み込みが済むと英語への切り替え（`fallbackFrom`）や null（翻訳しない）に変わることがある。
 */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';

import { DEV_MULTILINGUAL_PREVIEW } from '@/config/feature-flags';
import { useAppLanguage } from '@/i18n';
import { createSupportedLanguagesStore } from '@/lib/supported-languages-store';
import { getTranslationEnvironment } from '@/lib/text-translation-service';
import { shouldReloadSupportedLanguages, translationTargetState, type TranslationTargetState } from '@/lib/translation-plan-core';

/** アプリの中で1つ。端末の対応言語を覚える（複数の画面が使っても最初の読みは1回。言語選択の画面の hook も同じ入れ物を使う） */
export const supportedLanguagesStore = createSupportedLanguagesStore(getTranslationEnvironment);

export function useTranslationTarget(): TranslationTargetState {
  const display = useAppLanguage();
  const snapshot = useSyncExternalStore(supportedLanguagesStore.subscribe, supportedLanguagesStore.getSnapshot, supportedLanguagesStore.getSnapshot);
  useEffect(() => {
    void supportedLanguagesStore.load();
  }, []);
  return useMemo(() => translationTargetState(display, snapshot), [display, snapshot]);
}

/**
 * 翻訳タブを開いた時に呼ぶ読み直し。覚えた結果が「失敗」「一覧が空」の時だけ読み直す（判断は core の `shouldReloadSupportedLanguages`）。
 * 読み直しの間も `ready` は変わらない（表示 ja のスマートカメラ・メモの翻訳を止めない）
 */
export function useReloadSupportedLanguages(): () => void {
  const display = useAppLanguage();
  return useCallback(() => {
    void supportedLanguagesStore.reloadIfNeeded((snapshot) => shouldReloadSupportedLanguages(snapshot, display, DEV_MULTILINGUAL_PREVIEW));
  }, [display]);
}
