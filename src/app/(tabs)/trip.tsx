/**
 * 「旅行」タブ（UX-02 U6・U7a）。現在の旅行のカード・切り替えと、旅行とレートの行。右上の歯車で設定（下タブの外）を開く。
 * Pro+ の契約中で、使用中の旅行が終了していない時は、上の部分が Pro+ の旅行ホーム（`PlusHome`）に替わる（PP-01）。
 */
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { ActiveTripSwitchSheets } from '@/components/domain/ActiveTripSwitchSheets';
import { CurrentTripCard } from '@/components/domain/CurrentTripCard';
import { ProPlusSearchButton } from '@/components/domain/ProPlusSearchButton';
import { SettingsGearButton } from '@/components/domain/SettingsGearButton';
import { PlusHome } from '@/components/proplus/plus-home';
import { TripTabPlus } from '@/components/proplus/trip-tab-plus';
import { useActiveTripSwitch } from '@/hooks/use-active-trip-switch';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { useFxEntryVisible } from '@/hooks/use-fx-actions';
import { useHistory } from '@/hooks/use-history';
import { useProPlusAccess, useProPlusEntryVisible } from '@/hooks/use-proplus';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useTrips } from '@/hooks/use-trips';
import { useT } from '@/i18n';
import { color, settingIconColor } from '@/theme/tokens';
import { formatShortRate } from '@/utils/format';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';
import { registerTabScrollReset } from '@/utils/tab-scroll-reset';

/** これだけ送ると、時計の後ろが旅行の色になりきる */
const CLOCK_SHADE_FULL = 16;

export default function TripScreen() {
  const scrollRef = useRef<ScrollView>(null);
  // 写真の帯の時の、時計の後ろの旅行の色の濃さ。送るたびに画面を描き直さないので state にしない
  const [clockShade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    return registerTabScrollReset('trip', () => {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      clockShade.setValue(0);
    });
  }, [clockShade]);

  // 為替の自動取得の入口（W-10c）：偽の間（無料版・出所が無い Build・Web の本番）は行を出さず、読み書きもしない
  // （`useFxActions()` は中で `useTrips()` を呼ぶので使わない：入口が出ない時の DB の読みを W-10b 以前と同じにする）
  const fxEntryVisible = useFxEntryVisible();
  const proPlusEntryVisible = useProPlusEntryVisible();
  const proPlusAccess = useProPlusAccess();
  const { activeTrip, loadTrips, switchTrip, endCurrentAndSwitchTrip, isReadOnlyTrip } = useTrips();
  const t = useT();
  const rateLabels = useRateLabels();
  const { budgetTotals, reload } = useHistory();
  // 前に来た時に読み直す（旅行の記録で購入済みを替えた・消した、カメラで保存した後の残り予算）。開いた直後の 1 回目は hook が読むので重ねない
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      reload();
    }, [reload]),
  );
  const resolvedRate = useActiveTripRate(activeTrip);
  const rateSource = rateFormatSource(resolvedRate);
  const tripSwitch = useActiveTripSwitch({ loadTrips, switchTrip, endCurrentAndSwitchTrip, isReadOnlyTrip });
  const { trips, setShowSwitch } = tripSwitch;
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';

  // 旅行ホームの帯の色（帯が無い時は null）。上の安全域も同じ色にして、時刻などの字は白くする
  const [band, setBand] = useState<string | null>(null);
  // 帯が写真の時だけの上の安全域（色の帯・帯が無い時は null）
  const [photoTop, setPhotoTop] = useState<number | null>(null);
  const onBand = useCallback((next: string | null, top?: number | null) => {
    setBand(next);
    setPhotoTop(top ?? null);
  }, []);
  const focused = useIsFocused();
  const photo = band !== null && photoTop !== null;
  // 写真の帯が出ていない間も追う（送ったまま写真のある旅行へ切り替えた時に、濃さが合う）
  const followScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    clockShade.setValue(Math.min(1, Math.max(0, nativeEvent.contentOffset.y / CLOCK_SHADE_FULL)));
  };

  // 今の見せ方。`PlusHome` も、出せない時はこれをそのまま返す
  const classic = (
    <>
      <View style={styles.titleRow}>
        <ThemedText style={styles.title} accessibilityRole="header">{t('tabs.trip')}</ThemedText>
        <ProPlusSearchButton />
        <SettingsGearButton />
      </View>

      <CurrentTripCard activeTrip={activeTrip} budgetTotals={budgetTotals} resolvedRate={resolvedRate} onSwitch={() => setShowSwitch(true)} />

      {proPlusEntryVisible && <TripTabPlus />}
    </>
  );

  return (
    <View style={styles.screen}>
      <SafeAreaView style={[styles.safe, band !== null && { backgroundColor: band }]} edges={photo ? [] : ['top']}>
        {/* 時刻の字の色は画面をまたいで残るので、この画面が前に出ている間だけ */}
        {band !== null && focused && <StatusBar style="light" />}
        <ScrollView
          ref={scrollRef}
          style={band !== null && styles.scrollOnBand}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          onScroll={proPlusAccess === 'full' ? followScroll : undefined}
          scrollEventThrottle={proPlusAccess === 'full' ? 16 : undefined}>
          {proPlusAccess === 'full' && activeTrip != null && activeTrip.archived_at == null
            ? <PlusHome classic={classic} trip={activeTrip} onSwitch={() => setShowSwitch(true)} onBand={onBand} />
            : classic}

          <SettingSection title={t('settings.section.tripRate')} iconRows>
            <SettingRow
              label={t('settings.row.tripList')}
              value={t('settings.row.tripCount', { count: trips.length })}
              onPress={() => router.push('/trip-list')}
              icon={{ name: { ios: 'list.bullet', android: 'list', web: 'list' }, background: settingIconColor.trip }}
            />
            <SettingRow
              label={t('settings.row.rateSetup')}
              wrapLabel
              value={activeTrip && !isDomesticTrip(activeTrip) && resolvedRate != null && resolvedRate.rate > 0 ? formatShortRate(resolvedRate.rate, activeTrip.base_currency, homeCurrency, rateLabels, rateSource) : undefined}
              onPress={() => router.push('/rate-setup')}
              icon={{ name: { ios: 'arrow.left.arrow.right', android: 'currency_exchange', web: 'currency_exchange' }, background: settingIconColor.rate }}
            />
            {fxEntryVisible && <SettingRow label={t('fx.settings.title')} wrapLabel onPress={() => router.push('/fx-settings')} icon={{ name: { ios: 'arrow.triangle.2.circlepath', android: 'sync', web: 'sync' }, background: settingIconColor.rate }} />}
            {activeTrip != null && (
              <SettingRow
                label={t('nav.tripRecords')}
                wrapLabel
                onPress={() => router.push({ pathname: '/trip-records', params: { id: String(activeTrip.id) } })}
                icon={{ name: { ios: 'list.bullet.rectangle', android: 'receipt_long', web: 'receipt_long' }, background: settingIconColor.trip }}
              />
            )}
            <SettingRow label={t('nav.tripCreate')} wrapLabel onPress={() => router.push('/trip-create')} icon={{ name: { ios: 'plus', android: 'add', web: 'add' }, background: settingIconColor.trip }} />
          </SettingSection>
        </ScrollView>
        {photo && (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.clockBand, { height: photoTop, backgroundColor: band, opacity: clockShade }]}
          />
        )}
      </SafeAreaView>

      <ActiveTripSwitchSheets activeTrip={activeTrip} state={tripSwitch} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  safe: { flex: 1 },
  // 安全域を帯の色にしても、下の地は変えない
  scrollOnBand: { backgroundColor: color.bgScreen },
  clockBand: { position: 'absolute', left: 0, right: 0, top: 0 },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 96,
    gap: 18,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: {
    flexShrink: 1,
    fontSize: 26,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.5,
    lineHeight: 33,
  },
});
