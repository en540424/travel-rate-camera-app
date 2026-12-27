/**
 * 画面の翻訳の状態（GX-09 U4）。訳先の読み込み（`useTranslationTarget`）と旅行の L から、`resolveScreenTranslation`（core）で決める。
 * 判断は core にあり、ここは結ぶだけ。依存は値そのものでなく文字列・真偽（描くたびに作り直さない）。
 * L が無い（旅行なしの翻訳タブ）時は null を渡す。
 * 旅行ごとの「現地の言語」の選択（GX-09 U8）：選んだ言語は計画の `chosen` に渡す。入れ物（kv）を読むのは、多言語の通貨の旅行で
 * 多言語のフラグが真の時だけ（表示 ja × 今の7通貨では読まない・書かない）。判断は `trip-local-language-core.ts`。
 * 選択が無い時の候補（行く国・地域）は `trip-region-language-core.ts`。
 */
import { useCallback, useMemo } from 'react';

import type { CurrencyCode } from '@/constants/currencies';
import { alertUnsavedLocalLanguage, useTripLocalLanguages } from '@/hooks/use-trip-local-language';
import { useReloadSupportedLanguages, useTranslationTarget } from '@/hooks/use-translation-target';
import { useKeptTripRegions } from '@/hooks/use-trip-regions';
import { localLanguageChoice, localLanguageNeeded, localLanguageState, type LocalLanguageChoice } from '@/lib/trip-local-language-core';
import { LOCAL_LANGUAGE_ACTIVE } from '@/lib/trip-local-language-flag';
import { tripLocalLanguageStore } from '@/lib/trip-local-language-preferences';
import { markRegionChoice, regionLanguageNeeded, withRegionLanguage } from '@/lib/trip-region-language-core';
import { TRIP_REGIONS_ACTIVE } from '@/lib/trip-regions-flag';
import { resolveScreenTranslation, type ScreenTranslation, type TranslationEnvironmentLike } from '@/lib/translation-plan-core';

export type ScreenTranslationState = {
  screen: ScreenTranslation;
  /** 端末の翻訳の対応言語（読めていない・OS 非対応・空は null） */
  supported: readonly string[] | null;
  /** 端末の環境を読んだままの値（読み込み前・読み取りの失敗は null） */
  environment: TranslationEnvironmentLike | null;
  /** 翻訳タブを開いた時に呼ぶ。端末の一覧が失敗・空だった時だけ読み直す（描くたびに呼ばない・重ねて読まない） */
  reloadSupportedLanguages: () => void;
  /** 「現地の言語」の選択の行（多言語の通貨の旅行だけ。出さない時は null） */
  localLanguage: LocalLanguageChoice | null;
  /** 現地の言語を選ぶ（この旅行の選択として覚える。言語のコードだけを保存する） */
  chooseLocalLanguage: (code: string) => void;
};

export function useScreenTranslation(local: CurrencyCode | null, tripId: number | null): ScreenTranslationState {
  const state = useTranslationTarget();
  const { decided, display, supported, environment } = state;
  const language = state.target?.language ?? null;
  const deviceId = state.target?.deviceId ?? null;
  const fallbackFrom = state.target?.fallbackFrom ?? null;
  const wanted = localLanguageNeeded({ local, language, decided, tripId, active: LOCAL_LANGUAGE_ACTIVE });
  const stored = useTripLocalLanguages(wanted);
  const picked = localLanguageState({ wanted, loaded: stored.loaded, stalled: stored.stalled, map: stored.map, tripId, local });
  // 利用者の選択が無い時は、行く国・地域から 1 つに決まる言語を候補にする（保存しない）
  const regionsWanted = regionLanguageNeeded(wanted, TRIP_REGIONS_ACTIVE);
  const regions = useKeptTripRegions(tripId, regionsWanted);
  const { chosen, pending, fromRegions } = withRegionLanguage(picked, { active: regionsWanted, pending: regions.pending, codes: regions.codes, local });
  const screen = useMemo(
    () => resolveScreenTranslation({ local, display, decided, language, deviceId, fallbackFrom, localLanguage: { chosen, pending } }),
    [local, display, decided, language, deviceId, fallbackFrom, chosen, pending],
  );
  const localLanguage = useMemo(() => markRegionChoice(localLanguageChoice(screen.plan, tripId, LOCAL_LANGUAGE_ACTIVE), fromRegions), [screen.plan, tripId, fromRegions]);
  const chooseLocalLanguage = useCallback((code: string) => alertUnsavedLocalLanguage(tripLocalLanguageStore.choose(tripId, code)), [tripId]);
  const reloadSupportedLanguages = useReloadSupportedLanguages();
  return useMemo(
    () => ({ screen, supported, environment, reloadSupportedLanguages, localLanguage, chooseLocalLanguage }),
    [screen, supported, environment, reloadSupportedLanguages, localLanguage, chooseLocalLanguage],
  );
}
