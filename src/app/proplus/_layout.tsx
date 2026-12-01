/**
 * Pro+の画面群。公開フラグが無効（本番の初期値）なら、ディープリンクで来ても最初の画面へ戻す。
 */
import { Redirect, Stack } from 'expo-router';

import { useProPlusAccess } from '@/hooks/use-proplus';
import { useT } from '@/i18n';

export default function ProPlusLayout() {
  const access = useProPlusAccess();
  const t = useT();
  if (access === 'hidden') return <Redirect href="/" />;
  return (
    <Stack screenOptions={{ headerShown: true, headerBackTitle: t('common.back') }}>
      <Stack.Screen name="index" options={{ title: 'Pro+' }} />
      <Stack.Screen name="map" options={{ title: t('proplus.feature.map.title') }} />
      <Stack.Screen name="place-edit" options={{ title: t('nav.proplus.place') }} />
      <Stack.Screen name="schedule" options={{ title: t('proplus.feature.schedule.title') }} />
      <Stack.Screen name="event-edit" options={{ title: t('nav.proplus.event') }} />
      <Stack.Screen name="ai-translate" options={{ title: t('proplus.compare.aiTranslate') }} />
      <Stack.Screen name="plans" options={{ title: t('nav.proplus.plans') }} />
    </Stack>
  );
}
