import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { ActiveTripSwitchSheet } from '@/components/domain/ActiveTripSwitchSheet';
import { AiConsentsRow, useAiConsentsRowVisible } from '@/components/domain/AiConsentsRow';
import { CurrencyFlagImage } from '@/components/domain/CurrencyFlagImage';
import { CurrentPlanCard } from '@/components/domain/CurrentPlanCard';
import { DevPlanSection } from '@/components/domain/DevPlanSection';
import { LanguagePreviewSection } from '@/components/domain/LanguagePreviewSection';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import { FALLBACK_BUDGET_JPY } from '@/constants/camera-screen';
import { PRO_PLUS_QA, SHOW_PRO } from '@/config/feature-flags';
import { useFeatureStatusLabel } from '@/components/proplus/plan-compare';
import { useProPlusAccess, useProPlusDataDelete, useProPlusFeatures } from '@/hooks/use-proplus';
import type { TripRow } from '@/db/queries/trips';
import { useFxEntryVisible } from '@/hooks/use-fx-actions';
import { useHistory } from '@/hooks/use-history';
import { useTrips } from '@/hooks/use-trips';
import { requestCurrencyPick } from '@/lib/currency-picker-core';
import { loadDefaultHome } from '@/lib/home-currency-default-load';
import { saveHomeCurrency } from '@/lib/home-currency-default';
import { defaultHomeAfterSave, type DefaultHome } from '@/lib/home-currency-default-core';
import { useSettingsStore } from '@/stores/settings-store';
import { color, radius, shadow } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { formatHomeAmount, formatManualRate, formatShortRate } from '@/utils/format';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';
import { useT } from '@/i18n';
import { formatTripPeriod } from '@/utils/trip-period-core';
import { registerTabScrollReset } from '@/utils/tab-scroll-reset';
import { getTripStatsForDisplay } from '@/utils/trip-stats';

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

  const [trips, setTrips] = useState<TripRow[]>([]);
  const [showSwitch, setShowSwitch] = useState(false);
  /** 無料版で切替がブロックされた切替先（「記録中の旅行は1件まで」シートを出す） */
  const [limitTargetId, setLimitTargetId] = useState<number | null>(null);
  /**
   * 切替シートが閉じ切ってから上限シートを出すための保留（iOS）。閉じかけのModalの上に別のModalを
   * presentすると無言で失敗することがあるため（PhotoChangeSheetと同じ理由）、`onDismiss`で出す。
   */
  const pendingLimitTargetRef = useRef<number | null>(null);
  // 終了＋切替の処理中。連打で同じ処理を並行させない
  const endingRef = useRef(false);

  // 一覧件数を表示するため、フォーカス時に旅行リストを読み込む
  useFocusEffect(
    useCallback(() => {
      loadTrips().then(setTrips).catch(() => {});
    }, [loadTrips]),
  );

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

  const tripBudgetJpy = activeTrip?.budget_jpy ?? FALLBACK_BUDGET_JPY;
  // 表示の基準通貨（円の旅行は今と同じ円の表示）
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';
  const stats = useMemo(
    // 第4引数：旅行の基準通貨（小数の基準通貨だけ残り予算を最小単位で引く。円の旅行は今の式のまま・GX-06 段階 c-2）
    () => getTripStatsForDisplay(budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency),
    [budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency],
  );

  // 旅行切替失敗時に無言で終わらないよう try/catch + Alert を追加（S-08）。切替処理本体は変更しない。
  async function handleSwitch(id: number) {
    try {
      const result = await switchTrip(id);
      setShowSwitch(false);
      if (result.blocked) setLimitTargetId(id);
    } catch (err) {
      console.warn('[settings switch error]', err);
      Alert.alert(
        t('trip.alert.switchFailed.title'),
        t('tripEdit.alert.tryAgain'),
        [{ text: t('common.ok') }],
      );
    }
  }

  /** 切替シートで旅行を選んだ時。無料版で記録対象以外の旅行なら、切り替えずに上限シートを出す */
  function handleSelectTrip(id: number) {
    if (isReadOnlyTrip(id)) {
      if (Platform.OS === 'ios') {
        pendingLimitTargetRef.current = id;
        setShowSwitch(false);
      } else {
        setShowSwitch(false);
        setLimitTargetId(id);
      }
      return;
    }
    setShowSwitch(false);
    handleSwitch(id);
  }

  function handleSwitchSheetDismiss() {
    const id = pendingLimitTargetRef.current;
    pendingLimitTargetRef.current = null;
    if (id != null) setLimitTargetId(id);
  }

  /** 上限シートで「今の旅行を終了して切り替える」を確認した後。終了した旅行の記録はそのまま残る */
  async function handleEndCurrentAndSwitch(id: number) {
    if (endingRef.current) return;
    endingRef.current = true;
    setLimitTargetId(null);
    try {
      await endCurrentAndSwitchTrip(id);
      setTrips(await loadTrips());
    } catch (err) {
      console.warn('[settings end and switch error]', err);
      Alert.alert(t('trip.alert.switchFailed.title'), t('tripEdit.alert.tryAgain'), [{ text: t('common.ok') }]);
    } finally {
      endingRef.current = false;
    }
  }

  // 月日の並びは辞書（date.monthDayShort）が持つ（GX-17）
  const dateRange = activeTrip ? formatTripPeriod(activeTrip.started_at, activeTrip.ended_at, t) : null;

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <ThemedText style={styles.title}>{t('settings.title')}</ThemedText>

          {/* 現在の旅行 */}
          <View style={styles.group}>
            <ThemedText style={styles.groupLabel}>{t('settings.currentTrip.label')}</ThemedText>
            {activeTrip ? (
              <View style={styles.hero}>
                <View style={styles.heroTopRow}>
                  <View style={styles.heroNameWrap}>
                    <ThemedText style={styles.heroName} numberOfLines={1}>
                      {activeTrip.name}
                    </ThemedText>
                    <View style={styles.heroBadge}>
                      <ThemedText style={styles.heroBadgeText}>{t('trip.badge.inUse')}</ThemedText>
                    </View>
                  </View>
                  {isDomesticTrip(activeTrip) ? (
                    <View style={styles.heroCurrencyRow}>
                      <CurrencyFlagImage currency={homeCurrency} size={13} outlined />
                      <ThemedText style={styles.heroCurrency}>{t('rateSetup.hero.domestic')}</ThemedText>
                    </View>
                  ) : (
                    <ThemedText style={styles.heroCurrency}>
                      {`${activeTrip.base_currency} → ${homeCurrency}`}
                    </ThemedText>
                  )}
                </View>

                <View style={styles.heroBudgetRow}>
                  <View style={styles.heroBudgetCol}>
                    <ThemedText style={styles.heroBudgetLabel}>{t('history.summary.remainingBudget')}</ThemedText>
                    <ThemedText
                      style={styles.heroBudgetValue}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.6}>
                      {tripBudgetJpy > 0 ? formatHomeAmount(stats.remainingBudget, homeCurrency) : t('trip.budgetUnset')}
                    </ThemedText>
                  </View>
                  <View style={styles.heroRateCol}>
                    <ThemedText style={styles.heroRate}>
                      {isDomesticTrip(activeTrip)
                        ? homeCurrency === 'JPY'
                          ? t('trip.homeOnly.jpy')
                          : t('trip.homeOnly', { currency: homeCurrency })
                        : resolvedRate != null && resolvedRate.rate > 0
                          ? formatManualRate(resolvedRate.rate, activeTrip.base_currency, homeCurrency, rateLabels, rateSource)
                          : t('converter.rateUnset')}
                    </ThemedText>
                    {dateRange != null && <ThemedText style={styles.heroDate}>{dateRange}</ThemedText>}
                  </View>
                </View>

                <View style={styles.heroActions}>
                  <TouchableOpacity
                    style={styles.heroBtn}
                    onPress={() => router.push({ pathname: '/trip-edit', params: { id: String(activeTrip.id) } })}
                    accessibilityRole="button"
                    activeOpacity={0.8}>
                    <ThemedText style={styles.heroBtnText}>{t('trip.action.edit')}</ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.heroBtn}
                    onPress={() => setShowSwitch(true)}
                    accessibilityRole="button"
                    activeOpacity={0.8}>
                    <ThemedText style={styles.heroBtnText}>{t('settings.hero.switch')}</ThemedText>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.hero}>
                <ThemedText style={styles.heroName}>{t('settings.hero.empty.title')}</ThemedText>
                <ThemedText style={styles.heroEmptyBody}>
                  {t('settings.hero.empty.body')}
                </ThemedText>
                <TouchableOpacity
                  style={styles.heroBtn}
                  onPress={() => router.push('/trip-create')}
                  accessibilityRole="button"
                  activeOpacity={0.8}>
                  <ThemedText style={styles.heroBtnText}>{t('settings.hero.empty.create')}</ThemedText>
                </TouchableOpacity>
              </View>
            )}
            {activeTrip != null && (
              <ThemedText style={styles.groupCaption}>
                {t('settings.hero.caption')}
              </ThemedText>
            )}
          </View>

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

      <ActiveTripSwitchSheet
        visible={showSwitch}
        onClose={() => setShowSwitch(false)}
        trips={trips}
        activeTripId={activeTrip?.id ?? null}
        onSelect={handleSelectTrip}
        onDismiss={handleSwitchSheetDismiss}
      />

      <TripLimitSheet
        visible={limitTargetId != null}
        onClose={() => setLimitTargetId(null)}
        onUpgrade={() => { setLimitTargetId(null); router.push('/pro'); }}
        currentTripName={activeTrip?.name}
        onEndCurrent={() => { if (limitTargetId != null) void handleEndCurrentAndSwitch(limitTargetId); }}
        endCurrentLabel={t('trip.limit.endAndSwitch')}
        confirmEndLabel={t('trip.limit.confirmEndAndSwitch')}
      />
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
  groupLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.3,
    paddingHorizontal: 4,
  },
  groupCaption: {
    fontSize: 12,
    fontWeight: '500',
    color: color.muted,
    lineHeight: 17,
    paddingHorizontal: 4,
  },

  // ── 黒ヒーロー（現在の旅行） ──
  hero: {
    backgroundColor: color.dark,
    borderRadius: radius.cardLg,
    padding: 18,
    gap: 16,
    ...shadow.raised,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  heroName: {
    fontSize: 19,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  heroBadge: {
    backgroundColor: color.primaryAccent,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  heroBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: color.dark,
  },
  heroCurrencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroCurrency: {
    fontSize: 13,
    fontWeight: '700',
    color: color.primaryAccent,
    flexShrink: 0,
  },
  heroEmptyBody: {
    fontSize: 13,
    fontWeight: '500',
    color: color.darkSub,
    lineHeight: 20,
  },
  heroBudgetRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroBudgetCol: { flexShrink: 1 },
  heroBudgetLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: color.primaryAccent,
    marginBottom: 2,
  },
  heroBudgetValue: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  heroRateCol: { alignItems: 'flex-end', gap: 2 },
  heroRate: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: color.darkSub,
    fontVariant: ['tabular-nums'],
  },
  heroDate: {
    fontSize: 12,
    fontWeight: '500',
    color: color.darkMuted,
    fontVariant: ['tabular-nums'],
  },
  heroActions: {
    flexDirection: 'row',
    gap: 10,
  },
  heroBtn: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: radius.button,
    paddingVertical: 12,
    alignItems: 'center',
  },
  heroBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
