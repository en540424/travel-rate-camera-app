import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { ActiveTripSwitchSheets } from '@/components/domain/ActiveTripSwitchSheets';
import { AiConsentsRow, useAiConsentsRowVisible } from '@/components/domain/AiConsentsRow';
import { CurrentPlanCard } from '@/components/domain/CurrentPlanCard';
import { CurrentTripCard } from '@/components/domain/CurrentTripCard';
import { DevPlanSection } from '@/components/domain/DevPlanSection';
import { LanguagePreviewSection } from '@/components/domain/LanguagePreviewSection';
import { PRO_PLUS_QA, SHOW_PRO } from '@/config/feature-flags';
import { useFeatureStatusLabel } from '@/components/proplus/plan-compare';
import { useProPlusAccess, useProPlusDataDelete, useProPlusFeatures } from '@/hooks/use-proplus';
import { useActiveTripSwitch } from '@/hooks/use-active-trip-switch';
import { useFxEntryVisible } from '@/hooks/use-fx-actions';
import { useHistory } from '@/hooks/use-history';
import { useTrips } from '@/hooks/use-trips';
import { requestCurrencyPick } from '@/lib/currency-picker-core';
import { loadDefaultHome } from '@/lib/home-currency-default-load';
import { saveHomeCurrency } from '@/lib/home-currency-default';
import { defaultHomeAfterSave, type DefaultHome } from '@/lib/home-currency-default-core';
import { useSettingsStore } from '@/stores/settings-store';
import { color } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { formatShortRate } from '@/utils/format';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';
import { useT } from '@/i18n';
import { registerTabScrollReset } from '@/utils/tab-scroll-reset';

export default function SettingsScreen() {
  // 下タブでこのタブ（設定）を押した時（＝タブ切替で入ってきた時）だけ先頭へ戻す。
  // (tabs)/_layout.tsxのtabPressからtriggerTabScrollResetで呼ばれる。
  const scrollRef = useRef<ScrollView>(null);
  const proPlusAccess = useProPlusAccess();
  const proPlusDelete = useProPlusDataDelete();
  const { features: proPlusFeatureList, hasVoice: proPlusHasVoice } = useProPlusFeatures();
  const aiTextFeature = proPlusFeatureList.find((f) => f.key === 'aiText');
  const featureStatusLabel = useFeatureStatusLabel();
  useEffect(() => {
    return registerTabScrollReset('settings', () => {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    });
  }, []);

  // 為替の自動取得の入口（W-10c）：偽の間（無料版・出所が無い Build・Web の本番）は行を出さず、読み書きもしない
  // （`useFxActions()` は中で `useTrips()` を呼ぶので使わない：入口が出ない時の DB の読みを W-10b 以前と同じにする）
  const fxEntryVisible = useFxEntryVisible();
  const { selectedCurrency } = useSettingsStore();
  const { activeTrip, loadTrips, switchTrip, endCurrentAndSwitchTrip, isReadOnlyTrip, hasAnyTripData } = useTrips();
  const t = useT();
  const showAiConsents = useAiConsentsRowVisible();
  const rateLabels = useRateLabels();
  const { totalCount, budgetTotals } = useHistory();
  // 使うレート（自動の旅行は自動の値。手動・国内の旅行は今の `manual_rate` と同じ値。設計書 §4-2-3）。自動の値は丸めて出す（`source: 'auto'`）
  const resolvedRate = useActiveTripRate(activeTrip);
  const rateSource = rateFormatSource(resolvedRate);

  // 旅行の切り替えの状態と処理（旅行の一覧の読み込みも中で行う。`trips` は「旅行管理」の件数にも使う）
  const tripSwitch = useActiveTripSwitch({ loadTrips, switchTrip, endCurrentAndSwitchTrip, isReadOnlyTrip });
  const { trips, setShowSwitch } = tripSwitch;

  // 新しい旅行の既定の基準通貨（W-05・設計書 §3-1）。変えても今ある旅行の基準通貨は変わらない（次に作る旅行だけ）
  const [defaultHome, setDefaultHome] = useState<DefaultHome | null>(null);
  const cancelHomePickRef = useRef<(() => void) | null>(null);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadDefaultHome(hasAnyTripData)
        .then((h) => {
          if (alive) setDefaultHome(h);
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, [hasAnyTripData]),
  );
  useEffect(() => () => cancelHomePickRef.current?.(), []);
  /** 基準通貨を選ぶ画面（N10）を開く。選んだ通貨は既定として保存する（利用者が選んだ時だけ書く） */
  function openHomePicker() {
    cancelHomePickRef.current?.();
    cancelHomePickRef.current = requestCurrencyPick((code) => {
      void saveHomeCurrency(code).then((saved) => {
        // 保存できた時だけ選んだ通貨を出す（失敗した時は今の表示のまま・成功に見せない）
        setDefaultHome((cur) => defaultHomeAfterSave(saved, code, cur));
      });
    });
    const current = defaultHome?.home;
    router.push({
      pathname: '/currency-select',
      params: current != null ? { mode: 'pick', purpose: 'home', current, home: current } : { mode: 'pick', purpose: 'home' },
    });
  }

  // 表示の基準通貨（円の旅行は今と同じ円の表示）
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <ThemedText style={styles.title}>{t('settings.title')}</ThemedText>

          {/* 現在の旅行 */}
          <CurrentTripCard activeTrip={activeTrip} budgetTotals={budgetTotals} resolvedRate={resolvedRate} onSwitch={() => setShowSwitch(true)} />

          {/* 旅行とレート */}
          <View style={styles.group}>
            <SettingSection title={t('settings.section.tripRate')}>
              <SettingRow
                label={t('settings.row.tripList')}
                value={t('settings.row.tripCount', { count: trips.length })}
                onPress={() => router.push('/trip-list')}
              />
              <SettingRow
                label={t('settings.row.rateSetup')}
                wrapLabel
                value={activeTrip && !isDomesticTrip(activeTrip) && resolvedRate != null && resolvedRate.rate > 0 ? formatShortRate(resolvedRate.rate, activeTrip.base_currency, homeCurrency, rateLabels, rateSource) : undefined}
                onPress={() => router.push('/rate-setup')}
              />
              <SettingRow
                label={t('homeCurrency.label')}
                value={defaultHome == null ? undefined : (defaultHome.home ?? t('tripCreated.unset'))}
                onPress={openHomePicker}
              />
              <SettingRow
                label={t('settings.row.currencySelect')}
                value={selectedCurrency}
                onPress={() => router.push('/currency-select')}
              />
              {/* 為替の自動取得（W-10c）。この環境で取得を使え・出所が設定されていて・Pro 以上の時だけ出す（それ以外は今までと同じ行だけ） */}
              {fxEntryVisible && <SettingRow label={t('fx.settings.title')} wrapLabel onPress={() => router.push('/fx-settings')} />}
            </SettingSection>
            <ThemedText style={styles.groupCaption}>
              {t('settings.tripRate.caption')}
            </ThemedText>
          </View>

          {/* データ */}
          <SettingSection title={t('settings.section.data')}>
            <SettingRow
              label={t('settings.row.dataManagement')}
              wrapLabel
              value={t('settings.row.savedCount', { count: totalCount })}
              onPress={() => router.push('/data-management')}
            />
            {/* AI の同意の取り消し（H-X87）。同意が残っている人か AI の機能が開いている人にだけ出る */}
            {showAiConsents && <AiConsentsRow />}
          </SettingSection>

          {/* Pro+（買い物マップ・旅行の予定・AI翻訳）。公開フラグが無効の間は出さない（本番の初期値）。 */}
          {proPlusAccess !== 'hidden' && (
            <SettingSection title="Pro+">
              {/* Pro+ の機能へ直接（2026-12-02 Pro+ の総点検：以前は「買い物マップ・旅行の予定」の1行だけで見つけにくかった） */}
              <SettingRow label={t('proplus.feature.map.title')} onPress={() => router.push('/proplus/map')} />
              <SettingRow label={t('proplus.feature.schedule.title')} onPress={() => router.push('/proplus/schedule')} />
              {/* 公開用の Build では、AI テキスト翻訳が準備中の間は行が無い */}
              {aiTextFeature && (
                <SettingRow
                  label={proPlusHasVoice ? t('proplus.compare.aiTranslate') : aiTextFeature.label}
                  value={aiTextFeature.status === 'available' ? undefined : featureStatusLabel(aiTextFeature.status)}
                  onPress={() => router.push('/proplus/ai-translate')}
                />
              )}
              <SettingRow label={t('proplusHome.compare')} onPress={() => router.push('/proplus/plans')} />
              <SettingRow
                label={t('settings.row.proPlus')}
                value={PRO_PLUS_QA ? t('settings.row.proPlusQa') : undefined}
                onPress={() => router.push('/proplus')}
              />
              {proPlusDelete.visible && <SettingRow label={t('proplus.dataDelete.row')} onPress={proPlusDelete.run} />}
            </SettingSection>
          )}

          {/* サポート */}
          <SettingSection title={t('settings.section.support')}>
            <SettingRow label={t('settings.row.help')} onPress={() => router.push('/help')} />
          </SettingSection>

          {/* 表示言語（開発のプレビューと多言語を有効にした後の Web だけ。本番の iPhone では出さない・GX-02） */}
          <LanguagePreviewSection />

          {/* アプリ情報 */}
          <SettingSection title={t('settings.section.appInfo')}>
            <SettingRow label={t('settings.row.about')} onPress={() => router.push('/app-info')} />
          </SettingSection>

          {/* [検証] 開発用。本番ユーザーには一切表示しない（__DEV__ビルドのみ）。
              Apple Translation Frameworkの実機PoC画面への入口。本番のOCR・保存処理とは無関係。 */}
          {__DEV__ && (
            <SettingSection title="開発用">
              <SettingRow label="翻訳PoC（開発用）" onPress={() => router.push('/translation-poc')} />
            </SettingSection>
          )}

          {/* DEV版のプランの切り替え（DEV旅レートの開発の Build だけ。それ以外では何も描かない・2026-12-02） */}
          <DevPlanSection />

          {/* 現在のプラン（無料/Pro）。設定一覧の最下部＝従来のPro導線と同じ位置。無料/Proとも同じ場所・単一表示。 */}
          {SHOW_PRO && <CurrentPlanCard />}
        </ScrollView>
      </SafeAreaView>

      <ActiveTripSwitchSheets activeTrip={activeTrip} state={tripSwitch} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 96,
    gap: 18,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.5,
    lineHeight: 33,
  },

  // ── セクションのまとまり（見出し／カード／補足文を1ブロックとして扱う） ──
  group: { gap: 8 },
  groupCaption: {
    fontSize: 12,
    fontWeight: '500',
    color: color.muted,
    lineHeight: 17,
    paddingHorizontal: 4,
  },
});
