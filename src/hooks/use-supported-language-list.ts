/**
 * 言語選択の画面（`translation-language-select.tsx`）が使う、端末の翻訳の対応言語の一覧（GX-09 の言語選択の画面・設計書 §4-2）。
 * 翻訳タブ・メインカメラと**同じ入れ物**（`supportedLanguagesStore`）から読む。画面が自分で `getTranslationEnvironment` を呼ばない
 * （翻訳タブの一覧と食い違わない）。判断は core（`languageListForSelect`・`selectScreenReloading`・`shouldReloadSupportedLanguages`）にあり、ここは結ぶだけ。
 *
 * 戻り値：null＝読み込み中。開いた時、覚えた結果が失敗・一覧が空なら読み直す（翻訳タブと同じ条件。表示 ja でも）。
 * 読み直しの間は読み込み中を出す（古い失敗を「取得できません」として見せない）。読めた一覧がある時は読み直さず、その一覧をすぐ出す。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

import { DEV_MULTILINGUAL_PREVIEW } from '@/config/feature-flags';
import { supportedLanguagesStore } from '@/hooks/use-translation-target';
import { useAppLanguage } from '@/i18n';
import { languageListForSelect, selectScreenReloading, shouldReloadSupportedLanguages } from '@/lib/translation-plan-core';

export function useSupportedLanguageList(): readonly string[] | null {
  const display = useAppLanguage();
  const snapshot = useSyncExternalStore(supportedLanguagesStore.subscribe, supportedLanguagesStore.getSnapshot, supportedLanguagesStore.getSnapshot);
  const [reloading, setReloading] = useState(() => selectScreenReloading(supportedLanguagesStore.getSnapshot(), display, DEV_MULTILINGUAL_PREVIEW));
  useEffect(() => {
    let cancelled = false;
    void supportedLanguagesStore
      .reloadIfNeeded((current) => shouldReloadSupportedLanguages(current, display, DEV_MULTILINGUAL_PREVIEW))
      .finally(() => {
        if (!cancelled) setReloading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [display]);
  return languageListForSelect(snapshot, reloading);
}
