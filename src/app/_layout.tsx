import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { DbProvider } from '@/components/db-provider';
import { usePurchasesInit } from '@/hooks/use-purchases';
import { useT } from '@/i18n';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const t = useT();
  // RevenueCat初期化: 通信完了を待たず非同期で実行。失敗しても無料機能は継続利用可能。
  usePurchasesInit();
  return (
    // GestureHandlerRootView: 価格OCRカメラのピンチズーム（react-native-gesture-handler）に必要。
    // 他画面では素通しのViewと同等で挙動に影響しない。
    <GestureHandlerRootView style={{ flex: 1 }}>
    {/* DbProvider:
        iOS/Android → db-provider.native.tsx (SQLiteProvider)
        Web        → db-provider.tsx         (透過ラッパー) */}
    <DbProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AnimatedSplashOverlay />
        <Stack screenOptions={{ headerShown: false, headerBackButtonDisplayMode: 'minimal' }}>
          <Stack.Screen name="(tabs)" options={{ title: '' }} />
          <Stack.Screen
            name="rate-setup"
            options={{
              presentation: 'modal',
              headerShown: true,
              title: t('settings.row.rateSetup'),
            }}
          />
          <Stack.Screen name="data-management" options={{ headerShown: true, title: t('settings.row.dataManagement') }} />
          <Stack.Screen name="help" options={{ headerShown: true, title: t('settings.row.help') }} />
          <Stack.Screen name="app-info" options={{ headerShown: true, title: t('settings.row.about') }} />
          <Stack.Screen name="pro" options={{ headerShown: true, title: t('nav.pro') }} />
          <Stack.Screen name="purchase-confirm" options={{ headerShown: true, title: t('nav.purchaseConfirm') }} />
          {/* item-detail / item-edit は(tabs)/history/配下のネストStackに移動済み（下タブを表示するため）。 */}
          <Stack.Screen name="trip-create" options={{ headerShown: true, title: t('nav.tripCreate') }} />
          <Stack.Screen name="pro-features" options={{ headerShown: true, title: t('proFeatures.lead') }} />
          <Stack.Screen name="trip-list" options={{ headerShown: true, title: t('tripList.title') }} />
          <Stack.Screen name="trip-edit" options={{ headerShown: true, title: t('trip.action.edit') }} />
          <Stack.Screen name="trip-records" options={{ headerShown: true, title: t('nav.tripRecords') }} />
          <Stack.Screen name="trip-record-edit" options={{ headerShown: true, title: t('common.edit'), headerBackTitle: t('nav.tripRecords') }} />
          <Stack.Screen name="currency-select" options={{ headerShown: true, title: t('nav.currencySelect') }} />
          <Stack.Screen name="translation-language-select" options={{ headerShown: true, title: t('nav.languageSelect') }} />
          <Stack.Screen name="trip-created" options={{ headerShown: false }} />
          <Stack.Screen name="purchase-complete" options={{ headerShown: false }} />
          <Stack.Screen name="purchase-restore" options={{ headerShown: true, title: t('plan.restore') }} />
        </Stack>
      </ThemeProvider>
    </DbProvider>
    </GestureHandlerRootView>
  );
}
