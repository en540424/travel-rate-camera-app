// 地域の書式（GX-18 G3）：最初の描画の前に1回だけ決める（モジュールの読み込みの時。`SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW` が偽の間は端末の値を読まない）。
import '@/i18n/region-format';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import { HeaderBackButton } from 'expo-router/react-navigation';
import { useEffect } from 'react';
import { Platform, useColorScheme, type ColorValue } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { DbProvider } from '@/components/db-provider';
import { HardDeleteGate } from '@/components/hard-delete-gate';
import { AppleCompanionBoot } from '@/hooks/use-apple-companion';
import { FxAutoRefresh } from '@/hooks/use-fx-auto-refresh';
import { NotificationSyncBoot } from '@/hooks/use-notification-sync';
import { ProPlusBoot } from '@/hooks/use-proplus';
import { usePurchasesInit } from '@/hooks/use-purchases';
import { ShareInboxBoot } from '@/hooks/use-share-inbox';
import { applyDeviceLanguage, useT } from '@/i18n';

/**
 * 設定の上の帯の左。下タブが並びに無い時（リンクで直接開いた等）は行き止まりにならないよう、旅行タブへの戻るを出す。
 * 下タブが在る時は指定しない（標準の戻る）
 */
function settingsHeaderLeft(routes: { name: string }[], label: string) {
  if (routes.some((r) => r.name === '(tabs)')) return undefined;
  return function SettingsBackToTrip({ tintColor }: { tintColor?: ColorValue }) {
    return <HeaderBackButton displayMode="minimal" tintColor={tintColor} accessibilityLabel={label} onPress={() => router.replace('/trip')} />;
  };
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const t = useT();
  // RevenueCat初期化: 通信完了を待たず非同期で実行。失敗しても無料機能は継続利用可能。
  usePurchasesInit();
  // Web はブラウザの言語へマウントの後に切り替える（初回の描画は ja＝静的出力の HTML と同じ・GX-02）。
  // 多言語が無効（本番の今）なら何もしない。ネイティブは起動時に端末の言語で決めている
  useEffect(() => {
    if (Platform.OS === 'web') applyDeviceLanguage();
  }, []);
  return (
    // GestureHandlerRootView: 価格OCRカメラのピンチズーム（react-native-gesture-handler）に必要。
    // 他画面では素通しのViewと同等で挙動に影響しない。
    <GestureHandlerRootView style={{ flex: 1 }}>
    {/* DbProvider:
        iOS/Android → db-provider.native.tsx (SQLiteProvider)
        Web        → db-provider.tsx         (透過ラッパー) */}
    <DbProvider>
      {/* 起動の門（完全削除。設計書 §3-11）：消している間・聞き直し・失敗の時は、開くまで中を描かない。印が無ければ何も出さずに開く */}
      <HardDeleteGate>
        <ProPlusBoot />
        <FxAutoRefresh />
        <AppleCompanionBoot />
        <NotificationSyncBoot />
        <ShareInboxBoot />
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          <AnimatedSplashOverlay />
          <Stack screenOptions={{ headerShown: false, headerBackButtonDisplayMode: 'minimal' }}>
            <Stack.Screen name="(tabs)" options={{ title: '' }} />
            {/* 設定（UX-02 U7a で下タブの外へ）。記録・旅行の右上の歯車から開く */}
            {/* 下タブが並びに無い時（リンクで直接開いた等）は行き止まりにならないよう、旅行タブへの戻るを出す */}
            <Stack.Screen
              name="settings"
              options={({ navigation }) => ({ headerShown: true, title: t('settings.title'), headerLeft: settingsHeaderLeft(navigation.getState().routes, t('common.back')) })}
            />
            <Stack.Screen
              name="rate-setup"
              options={{
                presentation: 'modal',
                headerShown: true,
                title: t('settings.row.rateSetup'),
              }}
            />
            <Stack.Screen name="data-management" options={{ headerShown: true, title: t('settings.row.dataManagement') }} />
            <Stack.Screen name="ai-consents" options={{ headerShown: true, title: t('aiConsents.title') }} />
            <Stack.Screen name="trip-csv-export" options={{ headerShown: true, title: t('hardDelete.exportCsv') }} />
            <Stack.Screen name="help" options={{ headerShown: true, title: t('settings.row.help') }} />
            <Stack.Screen name="app-info" options={{ headerShown: true, title: t('settings.row.about') }} />
            <Stack.Screen name="pro" options={{ headerShown: true, title: t('nav.pro') }} />
            <Stack.Screen name="purchase-confirm" options={{ headerShown: true, title: t('nav.purchaseConfirm') }} />
            {/* item-detail / item-edit は(tabs)/(records)/history/配下のネストStackに移動済み（下タブを表示するため）。 */}
            <Stack.Screen name="trip-create" options={{ headerShown: true, title: t('nav.tripCreate') }} />
            <Stack.Screen name="pro-features" options={{ headerShown: true, title: t('proFeatures.lead') }} />
            <Stack.Screen name="trip-list" options={{ headerShown: true, title: t('tripList.title') }} />
            <Stack.Screen name="trip-edit" options={{ headerShown: true, title: t('trip.action.edit') }} />
            <Stack.Screen name="trip-cover-position" options={{ headerShown: false, gestureEnabled: false }} />
            <Stack.Screen name="trip-records" options={{ headerShown: true, title: t('nav.tripRecords') }} />
            <Stack.Screen name="trip-record-edit" options={{ headerShown: true, title: t('common.edit'), headerBackTitle: t('nav.tripRecords') }} />
            <Stack.Screen name="trip-record-add" options={{ headerShown: true, title: t('nav.tripRecordAdd'), headerBackTitle: t('nav.tripRecords') }} />
            <Stack.Screen name="currency-select" options={{ headerShown: true, title: t('nav.currencySelect') }} />
            <Stack.Screen name="translation-language-select" options={{ headerShown: true, title: t('nav.languageSelect') }} />
            {/* 為替の自動取得（W-10c）：設定の画面と同意の画面。入口を出せない Build・無料版では、画面の中身は空（入口の行も出さない）。同意の画面は、レートの設定（モーダル）からも開くのでモーダルで出す */}
            <Stack.Screen name="fx-settings" options={{ headerShown: true, title: t('fx.settings.title') }} />
            <Stack.Screen name="fx-consent" options={{ presentation: 'modal', headerShown: true, title: t('fx.consent.title') }} />
            <Stack.Screen name="trip-created" options={{ headerShown: false }} />
            <Stack.Screen name="purchase-complete" options={{ headerShown: false }} />
            <Stack.Screen name="purchase-restore" options={{ headerShown: true, title: t('plan.restore') }} />
          </Stack>
        </ThemeProvider>
      </HardDeleteGate>
    </DbProvider>
    </GestureHandlerRootView>
  );
}
