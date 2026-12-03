/**
 * 訳先（翻訳先の言語）の読み込み（GX-09 U3・設計書 §4-2・§5）。端末の対応言語を1回だけ読んで覚え、
 * 表示言語と合わせて `translationTargetState`（core）で訳先を決める。判断は core（`translation-plan-core.ts`）にあり、ここは結ぶだけ。
 * まだどの画面にもつながない（U4 で配線する）。
 *
 * 呼ぶ側の注意：`ready` が偽の間は端末の一覧が未取得で、ja 以外の訳先は表示言語そのもの。
 * 読み込みが済むと英語への切り替え（`fallbackFrom`）や null（翻訳しない）に変わることがある。
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { useAppLanguage } from '@/i18n';
import { createSupportedLanguagesStore } from '@/lib/supported-languages-store';
import { getTranslationEnvironment } from '@/lib/text-translation-service';
import { translationTargetState, type TranslationTargetState } from '@/lib/translation-plan-core';

/** アプリの中で1つ。端末の対応言語を1回だけ読む（複数の画面が使っても読みは1回） */
const supportedLanguagesStore = createSupportedLanguagesStore(getTranslationEnvironment);

export function useTranslationTarget(): TranslationTargetState {
  const display = useAppLanguage();
  const snapshot = useSyncExternalStore(supportedLanguagesStore.subscribe, supportedLanguagesStore.getSnapshot, supportedLanguagesStore.getSnapshot);
  useEffect(() => {
    void supportedLanguagesStore.load();
  }, []);
  return useMemo(() => translationTargetState(display, snapshot), [display, snapshot]);
}
