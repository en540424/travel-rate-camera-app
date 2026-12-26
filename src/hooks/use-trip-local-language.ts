/**
 * 旅行ごとの「現地の言語」の選択の読み込み（GX-09 U8）。入れ物（`trip-local-language-preferences` の store）は1つで、
 * スマートカメラ（メインカメラ）と翻訳タブが同じ選択を見る。判断は core（`trip-local-language-core.ts`）にあり、ここは結ぶだけ。
 * `wanted` が偽の間（legacy・旅行なし・現地の言語が1つ・多言語のフラグが偽）は kv を読まない。
 */
import { useEffect, useSyncExternalStore } from 'react';
import { Alert } from 'react-native';

import { getT } from '@/i18n';

import { tripLocalLanguageStore } from '@/lib/trip-local-language-preferences';
import type { LocalLanguageSnapshot } from '@/lib/trip-local-language-core';

let latestChoice = 0;

/** 選んだ言語を保存できなかった時の知らせ（`choose` の結果を受ける）。続けて選んだ時は、最後の選択の結果だけを知らせる */
export function alertUnsavedLocalLanguage(result: Promise<boolean>): void {
  const mine = ++latestChoice;
  void result.then((saved) => {
    if (saved || mine !== latestChoice) return;
    const t = getT();
    Alert.alert(t('trip.alert.saveFailed.title'), undefined, [{ text: t('common.ok') }]);
  });
}

export function useTripLocalLanguages(wanted: boolean): LocalLanguageSnapshot {
  const snapshot = useSyncExternalStore(tripLocalLanguageStore.subscribe, tripLocalLanguageStore.getSnapshot, tripLocalLanguageStore.getSnapshot);
  useEffect(() => {
    if (wanted) void tripLocalLanguageStore.load();
  }, [wanted]);
  return snapshot;
}
