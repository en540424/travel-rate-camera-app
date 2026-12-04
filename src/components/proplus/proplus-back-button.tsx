/**
 * Pro+ の画面群の最初の画面に出す戻るボタン（判定と戻り先は `lib/proplus/proplus-nav-core.ts`）。
 * 見た目は標準の戻るボタン（`HeaderBackButton`）と同じ。外側に戻れる履歴があれば直前の画面へ戻り、
 * 無ければ（直接開かれた時）その機能に近い下タブへ置き換える。保存済みのデータ・選択中の旅行は store にあり、戻っても消えない
 */
import { router } from 'expo-router';
import { HeaderBackButton } from 'expo-router/react-navigation';
import type { ColorValue } from 'react-native';

import { useT } from '@/i18n';
import { proPlusExitFallback } from '@/lib/proplus/proplus-nav-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';

export function ProPlusBackButton({ routeName, tintColor }: { routeName: string; tintColor?: ColorValue }) {
  const t = useT();
  return (
    <HeaderBackButton
      label={t('common.back')}
      displayMode="default"
      tintColor={tintColor}
      accessibilityLabel={t('common.back')}
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace(internalHref(proPlusExitFallback(routeName)));
      }}
    />
  );
}
