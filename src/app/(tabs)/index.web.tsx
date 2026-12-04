import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CameraPreview } from '@/components/camera/CameraPreview';
import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { SaveLimitSheet } from '@/components/domain/SaveLimitSheet';
import type { ConversionDirection, CurrencyCode } from '@/constants/currencies';
import { CURRENCIES } from '@/constants/currencies';
import {
  CAMERA_UI as C,
  FALLBACK_BUDGET_JPY,
} from '@/constants/camera-screen';
import { FREE_LIMITS, canSaveEntry } from '@/config/limits';
import { useHistory } from '@/hooks/use-history';
import { useIsPro } from '@/hooks/use-purchases';
import { useRates } from '@/hooks/use-rates';
import { useTrips } from '@/hooks/use-trips';
import { useSettingsStore } from '@/stores/settings-store';
import { remainingAfterSaving } from '@/utils/budget-core';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { amountInputDecimals, amountKeyboard, formatForeign, formatHomeAmount, formatTripRate, homeSymbol } from '@/utils/format';
import { useT } from '@/i18n';
import { budgetUnitsForHome, isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { currencyChipAction } from '@/utils/currency-chip-core';
import { useResolvedTripRate } from '@/hooks/use-resolved-trip-rate';
import { fallbackRateForResolved } from '@/lib/fx/trip-rate-core';
import { deriveEntryAmounts, entryLocalCurrency, webEntryRate, webHomeSaveValuesResolved } from '@/utils/save-values-core';
import { getTripStatsForDisplay, tripStatsHomeCurrency } from '@/utils/trip-stats';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { acceptAmountTextChange, parseNumberInput } from '@/utils/decimal-input';
import { NumberInputError } from '@/components/number-input-error';
import { color } from '@/theme/tokens';
import { pickSaveFailureMessage } from '@/utils/save-failure-core';

export default function CameraScreen() {
  const [nativeAmount, setNativeAmount] = useState('');
  const [scanKey, setScanKey] = useState(0);
  const [inputMode, setInputMode] = useState<ConversionDirection>('TO_JPY');
  const [memo, setMemo] = useState('');
  const [showSaveLimitSheet, setShowSaveLimitSheet] = useState(false);
  // 保存に失敗した時の文（ネイティブの画面の Alert に当たる。Web の Alert は出ないので欄の下に出す）。次の保存・入力の変更で消す
  const [saveFailedMessage, setSaveFailedMessage] = useState<string | null>(null);

  const { rates } = useRates();
  const { selectedCurrency } = useSettingsStore();
  const { totalCount, budgetTotals, addEntry, reload } = useHistory();
  const { activeTrip } = useTrips();
  const t = useT();
  const rateLabels = useRateLabels();
  const isPro = useIsPro();

  const tripName = activeTrip?.name ?? t('home.fallbackTripName');
  const tripBudgetJpy = activeTrip?.budget_jpy ?? FALLBACK_BUDGET_JPY;

  useFocusEffect(
    useCallback(() => {
      reload();
      const { pendingCameraAmount, setPendingCameraAmount } = useSettingsStore.getState();
      if (pendingCameraAmount) {
        setNativeAmount(pendingCameraAmount);
        setPendingCameraAmount(null);
        setInputMode('TO_JPY');
      }
    }, [reload]),
  );

  // 国内（現地通貨＝基準通貨）と基準通貨。レート・額・保存できるかの判定・保存する4つの値に使う（GX-06 段階 d。
  // 基準通貨が円の旅行では今の `base_currency === 'JPY'` と同じ値）
  const isDomestic = isDomesticTrip(activeTrip);
  const homeCurrency: CurrencyCode = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';
  // 使うレートは描画ごとに1回だけ決める（`resolveTripRate`・W-07・設計書 §4-2-3）。換算・保存できるかの判定・保存の4つの値と出所が
  // この同じ `resolved` から出る（保存の時に呼び直さない・時刻を取り直さない：INV-12）。手動・国内の旅行では今の `manual_rate ?? 0` と同じ値
  const resolved = useResolvedTripRate(activeTrip);
  const tripRate = resolved?.rate ?? 0;
  // 記録の現地通貨：旅行があれば旅行の現地通貨（ネイティブと同じ・GX-06 S11）。全体の設定の通貨は旅行が無い時だけ
  const localCurrency = entryLocalCurrency(activeTrip, selectedCurrency);
  // 旅行のレートが0なら予備のレート（rates[localCurrency]＝1単位あたりの円）。基準通貨が円の時だけ使う（§6・S1）
  // 予備のレートに落ちるのは手動の旅行だけ（自動の旅行は落ちない：設計書 §4-2-4）
  const rate = webEntryRate({
    isJpyMode: isDomestic,
    tripRate,
    fallbackRate: resolved == null ? undefined : fallbackRateForResolved(resolved, rates[localCurrency]),
    homeCurrency,
  });
  const isReverse = !isDomestic && inputMode === 'FROM_JPY';
  // 入力の全体を検査して読む（H-GX10：曖昧・不正な入力は 0 として扱い保存できない。欄の下に理由を出す）
  // 小数は入れる通貨の桁まで（ネイティブと同じ。超える入力は丸めずに保存させない・2026-12-02）
  const amountMaxDecimals = amountInputDecimals(isDomestic, homeCurrency, isReverse ? homeCurrency : localCurrency);
  const amountParse = parseNumberInput(nativeAmount, {
    kind: 'amount',
    decimalSeparator: deviceDecimalSeparator(),
    maxFractionDigits: amountMaxDecimals,
  });
  const inputNum = amountParse.ok ? amountParse.value : 0;
  // JPY旅行は入力を整数円へ正規化してから扱う（index.tsxと同じ。小数JPYを新たにDBへ入れない）
  // 式は `utils/save-values-core.ts` の `deriveEntryAmounts`（ネイティブと同じ・GX-06・切り出す前と同じ値を回帰テストで固定）
  const { foreignAmount, jpyAmount } = deriveEntryAmounts({ isJpyMode: isDomestic, rate, inputNum, isReverse, homeCurrency });
  // 有限でない金額（Infinity等）は保存対象にしない（集計側でも0扱いだが、入口で明示的に拒否する）
  const canSave = isDomestic
    ? !!activeTrip && jpyAmount > 0 && Number.isFinite(jpyAmount)
    : !!activeTrip && rate > 0 && foreignAmount > 0 && jpyAmount > 0 && Number.isFinite(jpyAmount);
  const c = CURRENCIES[isDomestic ? homeCurrency : localCurrency];

  const stats = useMemo(
    () => getTripStatsForDisplay(budgetTotals, tripBudgetJpy, activeTrip?.id),
    [budgetTotals, tripBudgetJpy, activeTrip?.id],
  );

  // 小数の基準通貨の旅行だけ最小単位で引く（円の旅行は今の式のまま・GX-06 段階 c-2）。
  // 基準通貨は `stats` と同じ出どころ（localStorage の旅行・旅行の id で引く）にそろえる（GX-06 段階 d・c-2 の Fable N-d）
  const statsHomeCurrency = tripStatsHomeCurrency(activeTrip?.id, activeTrip?.target_currency);
  const remainingIfSaved = canSave
    ? remainingAfterSaving(stats.remainingBudget, jpyAmount, budgetUnitsForHome(statsHomeCurrency))
    : null;
  const budgetUsedRatio = tripBudgetJpy > 0
    ? Math.min(1, stats.purchasedTotalJpy / tripBudgetJpy)
    : 0;

  function switchInputMode(mode: ConversionDirection) {
    setInputMode(mode);
    setNativeAmount('');
  }

  // 通貨チップ（H-GX11・Human 決定B＝A 案）：旅行中は旅行の設定へ案内する（旅行の通貨・全体の設定・保存済みの記録を変えない）。
  // 旅行なしの時は通貨の選択の画面（currency-select・検索つき）を開く（Web のホームは旅行なしでもチップを出す。
  // 通貨が33になり、全体の設定の外貨を順に回す形は使えない：W-03）
  function handleCurrencyChip() {
    const action = currencyChipAction(activeTrip?.id);
    if (action.kind === 'openTripSettings') {
      router.push({ pathname: '/trip-edit', params: { id: String(action.tripId) } });
    } else {
      router.push('/currency-select');
    }
  }

  function handleRescan() {
    setNativeAmount('');
    setScanKey((k) => k + 1);
  }

  async function handleSaveCandidate() {
    if (!canSave) return;
    if (!canSaveEntry(isPro, totalCount)) {
      setShowSaveLimitSheet(true);
      return;
    }
    // 保存する4つの値と出所は、描画で作った `resolved` から `utils/save-values-core.ts` の `webHomeSaveValuesResolved` が作る。
    // 外貨の記録は旅行の現地通貨で保存する（GX-06 S11：以前は全体の設定の通貨で保存し、旅行のレートを別の通貨の記録に使っていた）。
    // レートが保存してよい値でなければ null＝保存しない
    const v = webHomeSaveValuesResolved({ resolved, selectedCurrency: localCurrency, foreignAmount, jpyAmount, rate });
    if (v === null || resolved === null) {
      setSaveFailedMessage(t('home.alert.saveFailed.body'));
      return;
    }
    setSaveFailedMessage(null);
    try {
      // 保存の直前の読み直し（SF4）には、画面が換算に使った基準通貨（`resolved.basis.home`）を渡す
      const result = await addEntry(v.currency, v.foreignAmount, v.jpyAmount, v.rate, memo.trim() || undefined, undefined, undefined, undefined, resolved.basis.home, v.provenance);
      if (result.busy) return; // 別の保存が進行中。成功扱いにしない
      if (result.blocked) {
        setShowSaveLimitSheet(true);
        return;
      }
    } catch (e) {
      // 保存の直前の確認（SF4）の拒否など。ネイティブの画面と同じ扱い：入力を残す・成功扱いにしない・失敗の文を出す（B4・B5）
      console.warn('[save error]', e);
      setSaveFailedMessage(pickSaveFailureMessage(e, t('home.alert.saveFailed.body'), t('homeCurrency.saveBlocked')));
      return;
    }
    setNativeAmount('');
    setMemo('');
  }

  const cameraPreview = (
    <CameraPreview
      key={scanKey}
      currency={localCurrency}
      rate={rate}
      remainingIfSaved={remainingIfSaved}
    />
  );

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">

          <View style={styles.container}>

            {/* 上部：ブランド＋旅行コンテキスト */}
            <View style={styles.topSection}>
              <ThemedText style={styles.appTitle}>{t('app.name')}</ThemedText>
              <ThemedText style={styles.tripName}>{tripName}</ThemedText>

              <View style={styles.contextRow}>
                {isDomestic ? (
                  <View style={[styles.modeChip, styles.modeChipRow]}>
                    <CurrencyFlagImage currency={homeCurrency} size={15} outlined />
                    <ThemedText style={styles.modeChipText}>
                      {homeCurrency === 'JPY' ? t('home.domesticModeChip.jpy') : t('home.domesticModeChip', { currency: homeCurrency })}
                    </ThemedText>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.modeChip, styles.modeChipRow]}
                    onPress={handleCurrencyChip}
                    activeOpacity={0.75}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityHint={activeTrip ? t('home.rateChip.openTripSettingsHint') : t('currency.chip.openSelectHint')}>
                    <CurrencyFlagImage currency={localCurrency} size={15} outlined />
                    <ThemedText style={styles.modeChipText}>
                      {localCurrency} → {homeCurrency}
                    </ThemedText>
                    {/* 旅行中だけ、押すと旅行の設定へ移る印（旅行なしは通貨の選択の画面へ移る：W-03。どちらも画面が移る動き） */}
                    {activeTrip ? (
                      <SymbolView
                        name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                        tintColor={C.textSecondary}
                        weight="semibold"
                        size={12}
                      />
                    ) : null}
                  </TouchableOpacity>
                )}
                <ThemedText style={styles.rateInline} numberOfLines={1}>
                  {isDomestic ? t('home.noConversion') : (rate > 0 ? formatTripRate(rate, localCurrency, homeCurrency, rateLabels) : t('home.web.rateUnset'))}
                </ThemedText>
              </View>
            </View>

            {/* 中央：カメラプレビュー（Web ではモック表示） */}
            <View style={styles.cameraHero}>
              {cameraPreview}
            </View>

            {/* 金額入力カード */}
            <View style={styles.inputCard}>
              {/* 入力モード切り替え（国内では非表示。計算側の `isReverse` と同じ判定・GX-06 段階 d・Fable SF1） */}
              {!isDomestic && (
                <View style={styles.inputModeRow}>
                  <TouchableOpacity
                    style={[styles.inputModeBtn, !isReverse && styles.inputModeBtnActive]}
                    onPress={() => switchInputMode('TO_JPY')}
                    activeOpacity={0.75}>
                    <ThemedText style={[styles.inputModeBtnText, !isReverse && styles.inputModeBtnTextActive]}>
                      {localCurrency} → {homeCurrency}
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.inputModeBtn, isReverse && styles.inputModeBtnActive]}
                    onPress={() => switchInputMode('FROM_JPY')}
                    activeOpacity={0.75}>
                    <ThemedText style={[styles.inputModeBtnText, isReverse && styles.inputModeBtnTextActive]}>
                      {homeCurrency} → {localCurrency}
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.inputAmountRow}>
                <ThemedText style={styles.inputCurrencySymbol}>
                  {isReverse ? homeSymbol(homeCurrency) : c.symbol}
                </ThemedText>
                <TextInput
                  style={[styles.inputAmountField, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
                  value={nativeAmount}
                  onChangeText={(next) => {
                    setSaveFailedMessage(null);
                    setNativeAmount((prev) =>
                      acceptAmountTextChange(prev, next, { decimalSeparator: deviceDecimalSeparator(), maxFractionDigits: amountMaxDecimals })
                        ? next
                        : prev,
                    );
                  }}
                  placeholder="0"
                  placeholderTextColor={C.textMuted}
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  selectTextOnFocus
                />
                {isDomestic
                  ? null
                  : isReverse
                    ? (foreignAmount > 0 && (
                        <ThemedText style={styles.inputJpy}>
                          ≈ {formatForeign(foreignAmount, localCurrency)}
                        </ThemedText>
                      ))
                    : (jpyAmount > 0 && (
                        <ThemedText style={styles.inputJpy}>≈ {formatHomeAmount(jpyAmount, homeCurrency)}</ThemedText>
                      ))
                }
              </View>
              <NumberInputError
                result={amountParse}
                text={nativeAmount}
                integerOnly={amountKeyboard(isDomestic, homeCurrency, isReverse ? homeCurrency : localCurrency).keyboardType === 'number-pad'}
              />
              {saveFailedMessage != null && <ThemedText style={styles.saveFailedText}>{saveFailedMessage}</ThemedText>}
              <View style={styles.memoRow}>
                <ThemedText style={styles.memoLabel}>{t('home.saveSettings.memo')}</ThemedText>
                <TextInput
                  style={[styles.memoInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
                  value={memo}
                  onChangeText={setMemo}
                  placeholder={t('home.web.memoPlaceholder')}
                  placeholderTextColor={C.textMuted}
                  returnKeyType="done"
                  maxLength={100}
                />
              </View>

              <TouchableOpacity
                style={[styles.candidateBtn, !canSave && styles.candidateBtnDisabled]}
                onPress={handleSaveCandidate}
                disabled={!canSave}
                activeOpacity={0.75}>
                <ThemedText
                  style={[
                    styles.candidateBtnText,
                    !canSave && styles.candidateBtnTextDisabled,
                  ]}>
                  {t('home.save.asCandidate')}
                </ThemedText>
              </TouchableOpacity>
            </View>

            {/* 買い物サマリー */}
            {activeTrip ? (
              <View style={styles.summaryCard}>
                <ThemedText style={styles.summaryTitle}>{t('home.web.summary.title')}</ThemedText>

                <View style={styles.summaryRow}>
                  <ThemedText style={styles.summaryLabel}>{t('home.web.summary.candidates')}</ThemedText>
                  <ThemedText style={styles.summaryValue}>{t('count.records', { count: stats.candidateCount })}</ThemedText>
                </View>
                <View style={styles.summaryRow}>
                  <ThemedText style={styles.summaryLabel}>{t('home.web.summary.candidateTotal')}</ThemedText>
                  <ThemedText style={styles.summaryValueAccent}>
                    {formatHomeAmount(stats.candidateTotalJpy, statsHomeCurrency)}
                  </ThemedText>
                </View>
                <View style={styles.summaryRow}>
                  <ThemedText style={styles.summaryLabel}>{t('home.web.summary.purchased')}</ThemedText>
                  <ThemedText style={styles.summaryValue}>
                    {formatHomeAmount(stats.purchasedTotalJpy, statsHomeCurrency)}
                  </ThemedText>
                </View>
                <View style={styles.summaryRow}>
                  <ThemedText style={styles.summaryLabel}>{t('home.web.summary.remainingBudget')}</ThemedText>
                  <ThemedText style={styles.summaryRemaining}>
                    {tripBudgetJpy > 0 ? formatHomeAmount(stats.remainingBudget, statsHomeCurrency) : t('home.web.summary.unset')}
                  </ThemedText>
                </View>

                <View style={styles.budgetBarTrack}>
                  <View
                    style={[
                      styles.budgetBarFill,
                      { width: `${budgetUsedRatio * 100}%` },
                    ]}
                  />
                </View>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.noTripBanner}
                onPress={() => router.push('/settings')}
                activeOpacity={0.75}>
                <ThemedText style={styles.noTripBannerText}>
                  {t('home.web.noTrip.title')}
                </ThemedText>
                <ThemedText style={styles.noTripBannerLink}>
                  {t('home.web.noTrip.link')}
                </ThemedText>
              </TouchableOpacity>
            )}

            {/* 再スキャン */}
            <View style={styles.judgmentSection}>
              <TouchableOpacity
                style={styles.rescanBtn}
                onPress={handleRescan}
                activeOpacity={0.75}>
                <ThemedText style={styles.rescanBtnText}>{t('home.web.rescan')}</ThemedText>
              </TouchableOpacity>
            </View>

            {/* 補助導線 */}
            <View style={styles.auxLinks}>
              <TouchableOpacity
                onPress={() => router.push('/converter')}
                hitSlop={8}>
                <ThemedText style={styles.auxLink}>{t('home.web.convertByHand')}</ThemedText>
              </TouchableOpacity>
              <ThemedText style={styles.auxDot}>·</ThemedText>
              <TouchableOpacity
                onPress={() => router.push('/rate-setup')}
                hitSlop={8}>
                <ThemedText style={styles.auxLink}>{t('home.web.changeRate')}</ThemedText>
              </TouchableOpacity>
            </View>

          </View>
        </ScrollView>
      </SafeAreaView>

      <SaveLimitSheet
        visible={showSaveLimitSheet}
        onClose={() => setShowSaveLimitSheet(false)}
        onUpgrade={() => { setShowSaveLimitSheet(false); router.push('/pro'); }}
        saved={totalCount}
        limit={FREE_LIMITS.saves}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  saveFailedText: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: color.danger, marginTop: 6 },
  screen: {
    flex: 1,
    backgroundColor: C.bg,
  },
  safe: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingTop: 10,
    paddingBottom: 96,
    paddingHorizontal: 18,
  },
  container: {
    width: '100%',
    maxWidth: 430,
    alignSelf: 'center',
    gap: 14,
  },

  topSection: {
    gap: 6,
    paddingTop: 6,
    marginBottom: 2,
  },
  appTitle: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: C.text,
    lineHeight: 32,
  },
  tripName: {
    fontSize: 20,
    fontWeight: '700',
    color: C.text,
    letterSpacing: -0.3,
    marginTop: 2,
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 8,
  },
  modeChip: {
    backgroundColor: C.surface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  modeChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modeChipText: {
    fontSize: 15,
    fontWeight: '700',
    color: C.text,
  },
  rateInline: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: C.textSecondary,
    textAlign: 'right',
  },

  cameraHero: {
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },

  inputCard: {
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  inputModeRow: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
    overflow: 'hidden',
  },
  inputModeBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
  },
  inputModeBtnActive: {
    backgroundColor: C.brand,
  },
  inputModeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.textSecondary,
  },
  inputModeBtnTextActive: {
    color: '#fff',
  },
  inputAmountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputCurrencySymbol: {
    fontSize: 28,
    fontWeight: '700',
    color: C.text,
  },
  inputAmountField: {
    flex: 1,
    // Web の <input> は既定の幅を持ち flex: 1 だけでは縮まないため、横の「≈ 換算額」がカードの外へ押し出される（GX-08 の Web 確認で発見）
    minWidth: 0,
    fontSize: 36,
    fontWeight: '800',
    color: C.text,
    paddingVertical: 0,
  },
  inputJpy: {
    fontSize: 15,
    fontWeight: '600',
    color: C.textSecondary,
    flexShrink: 1,
  },
  memoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 2,
    gap: 8,
  },
  memoLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMuted,
    letterSpacing: 0.4,
    minWidth: 28,
  },
  memoInput: {
    flex: 1,
    fontSize: 14,
    color: C.text,
    paddingVertical: 10,
  },

  summaryCard: {
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 16,
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  summaryTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: C.textMuted,
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    fontSize: 14,
    color: C.textSecondary,
    fontWeight: '500',
  },
  summaryValue: {
    fontSize: 15,
    fontWeight: '600',
    color: C.text,
  },
  summaryValueAccent: {
    fontSize: 16,
    fontWeight: '700',
    color: C.brand,
    letterSpacing: -0.3,
  },
  summaryRemaining: {
    fontSize: 18,
    fontWeight: '700',
    color: C.brand,
    letterSpacing: -0.4,
  },
  budgetBarTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: C.budgetBarTrack,
    marginTop: 6,
    overflow: 'hidden',
  },
  budgetBarFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: C.budgetBar,
    minWidth: 0,
  },

  noTripBanner: {
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: C.brand,
    borderStyle: 'dashed',
  },
  noTripBannerText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.textSecondary,
  },
  noTripBannerLink: {
    fontSize: 14,
    fontWeight: '700',
    color: C.brand,
  },

  judgmentSection: {
    gap: 10,
    alignItems: 'stretch',
  },
  candidateBtn: {
    backgroundColor: C.surface,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: C.brand,
  },
  candidateBtnDisabled: {
    borderColor: C.border,
    opacity: 0.55,
  },
  candidateBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.brand,
  },
  candidateBtnTextDisabled: {
    color: C.textMuted,
  },
  rescanBtn: {
    backgroundColor: C.surface,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  rescanBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.text,
  },

  auxLinks: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    paddingTop: 4,
    paddingBottom: 8,
  },
  auxLink: {
    fontSize: 14,
    fontWeight: '600',
    color: C.brand,
  },
  auxDot: {
    fontSize: 14,
    color: C.textMuted,
  },
});
