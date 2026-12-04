/**
 * Pro+ の layout の中身を包む門：使用中の旅行を読み終えるまで、画面（`children`＝Stack）を出さず「読み込み中」を出す。
 * 読めなかった時は、止まったままにせず「読めなかった」と、やり直し・戻る動きを出す（Stack の外なので、ヘッダーの戻るボタンが無い）。
 * 公開フラグが偽の時は、layout が先に最初の画面へ戻すので、この部品は描かれず、旅行の表も読まない（今の利用者から見て何も変わらない）。
 * 画面ごとの状態の決め（`resolveXxxScreen`）には触れない：旅行の読み込みは、画面が描かれる前に終わっている。
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useTripBoot } from '@/hooks/use-trip-boot';
import { useT } from '@/i18n';
import { tripGateView } from '@/lib/proplus/active-trip-boot-core';

export function ProPlusTripGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { status, retry } = useTripBoot();
  const view = tripGateView(status);
  if (view === 'content') return <>{children}</>;
  if (view === 'loading') {
    return <SafeAreaView style={pp.screen}><View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View></SafeAreaView>;
  }
  return (
    <SafeAreaView style={pp.screen}>
      <View style={pp.content}>
        <Notice tone="danger">{t('proplus.ui.tripLoadFailed')}</Notice>
        <PrimaryButton title={t('proplus.ui.tripLoadRetry')} onPress={retry} />
        <SecondaryButton title={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
    </SafeAreaView>
  );
}
