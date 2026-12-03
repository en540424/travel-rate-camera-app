/**
 * 画面の翻訳の状態（GX-09 U4）。訳先の読み込み（`useTranslationTarget`）と旅行の L から、`resolveScreenTranslation`（core）で決める。
 * 判断は core にあり、ここは結ぶだけ。依存は値そのものでなく文字列・真偽（描くたびに作り直さない）。
 * L が無い（旅行なしの翻訳タブ）時は null を渡す。
 */
import { useMemo } from 'react';

import type { CurrencyCode } from '@/constants/currencies';
import { useReloadSupportedLanguages, useTranslationTarget } from '@/hooks/use-translation-target';
import { resolveScreenTranslation, type ScreenTranslation, type TranslationEnvironmentLike } from '@/lib/translation-plan-core';

export type ScreenTranslationState = {
  screen: ScreenTranslation;
  /** 端末の翻訳の対応言語（読めていない・OS 非対応・空は null） */
  supported: readonly string[] | null;
  /** 端末の環境を読んだままの値（読み込み前・読み取りの失敗は null） */
  environment: TranslationEnvironmentLike | null;
  /** 翻訳タブを開いた時に呼ぶ。端末の一覧が失敗・空だった時だけ読み直す（描くたびに呼ばない・重ねて読まない） */
  reloadSupportedLanguages: () => void;
};

export function useScreenTranslation(local: CurrencyCode | null): ScreenTranslationState {
  const state = useTranslationTarget();
  const { decided, display, supported, environment } = state;
  const language = state.target?.language ?? null;
  const deviceId = state.target?.deviceId ?? null;
  const fallbackFrom = state.target?.fallbackFrom ?? null;
  const screen = useMemo(
    () => resolveScreenTranslation({ local, display, decided, language, deviceId, fallbackFrom }),
    [local, display, decided, language, deviceId, fallbackFrom],
  );
  const reloadSupportedLanguages = useReloadSupportedLanguages();
  return useMemo(() => ({ screen, supported, environment, reloadSupportedLanguages }), [screen, supported, environment, reloadSupportedLanguages]);
}
