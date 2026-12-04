import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';
import { CURRENCIES, type CurrencyCode, getRateInputExampleForHome, isCurrencyCode, rateSetupExampleAmounts } from '@/constants/currencies';
import { useRates } from '@/hooks/use-rates';
import { useResolvedTripRate } from '@/hooks/use-resolved-trip-rate';
import { useTrips } from '@/hooks/use-trips';
import { color, radius, shadow } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatFixed2Amount, formatHomeAmount, formatManualRate, formatPlainAmount } from '@/utils/format';
import { joinSymbolAndAmount } from '@/utils/money-core';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';
import { useT } from '@/i18n';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { formatNumberForInput, localizeForInputField, localizeNumberText, parseNumberInput } from '@/utils/decimal-input';
import { rateCheckPromptFor, shouldCheckRate } from '@/utils/rate-check-core';
import { NumberInputError } from '@/components/number-input-error';

/**
 * 保存の前の「このレートで合っていますか」の確認（GX-18 G1b）は、多言語の公開フラグの後ろ。偽（今の本番）の間は確認を出さず、
 * 保存の流れは今までと同じ。確認は値を直さない・保存を止めない（「このまま保存」で今までどおり保存する）
 */
const RATE_CHECK_ENABLED = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;

export default function RateSetupScreen() {
  const { saveRate } = useRates();
  const { activeTrip, editTrip } = useTrips();
  // ヒーローに出す「今使うレート」。入力欄の初期値（利用者が入れた値）とは別（自動の旅行の編集は W-10）
  const resolvedRate = useResolvedTripRate(activeTrip);

  const currency = activeTrip?.base_currency ?? 'USD';
  const t = useT();
  const rateLabels = useRateLabels();
  // 国内（現地通貨＝基準通貨）と基準通貨（GX-06 旧い国内判定の置き換え。基準通貨が円の旅行では旧い「現地通貨が円か」の判定と同じ値）
  const isJpy = isDomesticTrip(activeTrip);
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';
  const c = CURRENCIES[currency];

  // 初期値は端末の小数点で書く（読み戻すと同じ値。小数点が分からない間は今の String と同じ文字列）
  const [openedRateText] = useState(
    activeTrip && activeTrip.manual_rate > 0 ? formatNumberForInput(activeTrip.manual_rate, deviceDecimalSeparator()) : '',
  );
  const [rate, setRate] = useState(openedRateText);
  // 開いた時の通貨（この画面は通貨を切り替えない。旅行が差し替わった時だけ変わる）。レート欄と通貨が開いた時のままの間は、
  // 保存済みのレートなので桁違いの確認（G1b）は出さない（trip-edit と同じ扱い）
  const [openedCurrency] = useState<string>(currency);

  // 入力の全体を検査して読む（H-GX10：曖昧・不正な入力は保存しない。欄の下に理由を出す）
  const rateParse = parseNumberInput(rate, { kind: 'rate', decimalSeparator: deviceDecimalSeparator() });
  const rateNum = rateParse.ok ? rateParse.value : NaN;
  const validRate = isFinite(rateNum) && rateNum > 0;
  // 換算の例の額：JPY・KRW・TWD（0桁の今の3通貨）は今までどおり [1000, 5000]。レートの小さい 0桁の追加の通貨は大きい額（表の関数）
  const examples = rateSetupExampleAmounts(currency);

  /** 保存のボタン。公開フラグが真の時だけ、レートが入力例と桁違いなら確認を出す（保存は止めない）。偽の間は handleSave をそのまま呼ぶ */
  function handleSavePress() {
    if (activeTrip && !isJpy && validRate && shouldCheckRate({ rateText: rate, openedRateText, currency, openedCurrency })) {
      const prompt = rateCheckPromptFor<CurrencyCode>({
        enabled: RATE_CHECK_ENABLED,
        value: rateNum,
        local: currency,
        home: homeCurrency,
        isKnownCurrency: isCurrencyCode,
        exampleFor: getRateInputExampleForHome,
      });
      if (prompt) {
        Alert.alert(
          t('rateCheck.title'),
          t('rateCheck.body', {
            value: localizeNumberText(String(rateNum), deviceDecimalSeparator()),
            example: localizeNumberText(prompt.example, deviceDecimalSeparator()),
          }),
          [
            { text: t('rateCheck.fix'), style: 'cancel' },
            { text: t('rateCheck.saveAnyway'), onPress: () => { void handleSave(); } },
          ],
        );
        return;
      }
    }
    return handleSave();
  }

  async function handleSave() {
    if (!activeTrip || isJpy || !validRate) {
      router.back();
      return;
    }
    // 保存失敗時に何も表示されない箇所があったため try/catch + Alert を追加（S-08）。
    // 保存ロジック本体（saveRate/editTrip）・保存時レート固定仕様は変更しない（saveRate を呼ぶ条件だけ GX-06 で基準通貨が円の時に限った）。
    try {
      // 予備のレート表（exchange_rates）は「1単位あたりの円」なので、基準通貨が円の旅行の時だけ書く（設計書 §6・S1）
      if (homeCurrency === 'JPY') await saveRate(currency, rateNum);
      await editTrip(activeTrip.id, { manual_rate: rateNum });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      console.warn('[rate-setup save error]', err);
      Alert.alert(
        t('trip.alert.saveFailed.title'),
        t('rateSetup.alert.saveFailed.body'),
        [{ text: t('common.ok') }],
      );
    }
  }

  if (!activeTrip) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>{t('rateSetup.noTrip.title')}</ThemedText>
        <ThemedText style={styles.missingSub}>{t('rateSetup.noTrip.body')}</ThemedText>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* 黒ヒーロー：現在のレート */}
          <View style={styles.hero}>
            <View style={styles.heroTop}>
              <ThemedText style={styles.heroTrip} numberOfLines={1}>{activeTrip.name}</ThemedText>
              {isJpy ? (
                <View style={styles.heroDirRow}>
                  <CurrencyFlagImage currency={homeCurrency} size={13} outlined />
                  <ThemedText style={styles.heroDir}>{t('rateSetup.hero.domestic')}</ThemedText>
                </View>
              ) : (
                <ThemedText style={styles.heroDir}>{`${currency} → ${homeCurrency}`}</ThemedText>
              )}
            </View>
            <ThemedText style={styles.heroLabel}>{t('rateSetup.hero.label')}</ThemedText>
            <ThemedText
              style={styles.heroRate}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.55}>
              {isJpy
                ? homeCurrency === 'JPY'
                  ? t('rateSetup.homeOnlyNoConversion.jpy')
                  : t('rateSetup.homeOnlyNoConversion', { currency: homeCurrency })
                : resolvedRate != null && resolvedRate.rate > 0
                  ? formatManualRate(resolvedRate.rate, currency, homeCurrency, rateLabels, rateFormatSource(resolvedRate))
                  : t('converter.rateUnset')}
            </ThemedText>
          </View>

          {isJpy ? (
            <ThemedText style={styles.jpyNote}>
              {homeCurrency === 'JPY'
                ? t('rateSetup.domesticNote.jpy')
                : t('rateSetup.domesticNote', { currency: homeCurrency })}
            </ThemedText>
          ) : (
            <>
              {/* レート入力 */}
              <View style={styles.field}>
                <ThemedText style={styles.label}>{t('rateSetup.change.label')}</ThemedText>
                <View style={styles.rateRow}>
                  <ThemedText style={styles.ratePrefix}>1 {currency} =</ThemedText>
                  {/* 通貨ごとの桁感に合わせた入力例。実勢レートではないため「例」と明示する */}
                  <TextInput
                    style={styles.rateInput}
                    value={rate}
                    onChangeText={setRate}
                    keyboardType="decimal-pad"
                    placeholder={t('trip.form.rate.example', { example: localizeForInputField(getRateInputExampleForHome(currency, homeCurrency), deviceDecimalSeparator()) })}
                    placeholderTextColor={color.faint2}
                    returnKeyType="done"
                  />
                  <ThemedText style={styles.rateSuffix}>{homeCurrency === 'JPY' ? t('trip.form.rate.suffix.jpy') : homeCurrency}</ThemedText>
                </View>
                <NumberInputError result={rateParse} text={rate} />
              </View>

              {/* 保存済み記録への影響についての注記（仕様であり不具合ではないことを明記） */}
              <View style={styles.noteCard}>
                <ThemedText style={styles.noteCardText}>
                  {homeCurrency === 'JPY'
                    ? t('rateSetup.savedRecordsNote.jpy')
                    : t('rateSetup.savedRecordsNote', { currency: homeCurrency })}
                </ThemedText>
              </View>

              {/* 換算プレビュー */}
              <View style={styles.preview}>
                <ThemedText style={styles.previewTitle}>{t('trip.form.preview.title')}</ThemedText>
                {examples.map((amt) => (
                  <View key={amt} style={styles.previewRow}>
                    <ThemedText style={styles.previewFrom}>
                      {joinSymbolAndAmount(c, c.decimals > 0 ? formatFixed2Amount(amt) : formatPlainAmount(amt))}
                    </ThemedText>
                    <ThemedText style={styles.previewArrow}>→</ThemedText>
                    <ThemedText style={styles.previewTo}>
                      {/* 円は今の式（整数に丸めて formatJpy）。円以外は通貨の桁で丸める formatMoney */}
                      {validRate ? t('calendar.amountApprox', { amount: formatHomeAmount(homeCurrency === 'JPY' ? Math.round(amt * rateNum) : amt * rateNum, homeCurrency) }) : '—'}
                    </ThemedText>
                  </View>
                ))}
              </View>

              <ThemedText style={styles.note}>
                {homeCurrency === 'JPY'
                  ? t('rateSetup.reflectNote.jpy')
                  : t('rateSetup.reflectNote', { currency: homeCurrency })}
              </ThemedText>
            </>
          )}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            onPress={handleSavePress}
            disabled={!isJpy && !validRate}
            style={({ pressed }) => [
              styles.saveBtn,
              !isJpy && !validRate && styles.saveBtnDisabled,
              pressed && (isJpy || validRate) && styles.pressed,
            ]}>
            <ThemedText style={[styles.saveBtnText, !isJpy && !validRate && styles.saveBtnTextDisabled]}>
              {isJpy ? t('common.back') : t('rateSetup.button.save')}
            </ThemedText>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  missingText: { fontSize: 16, fontWeight: '700', color: color.text },
  missingSub: { fontSize: 13, fontWeight: '500', color: color.muted },
  scroll: { padding: 18, paddingBottom: 40, gap: 18, maxWidth: 480, width: '100%', alignSelf: 'center' },
  hero: { backgroundColor: color.dark, borderRadius: radius.cardLg, padding: 18, gap: 6, ...shadow.raised },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 4 },
  heroTrip: { fontSize: 15, fontWeight: '700', color: '#FFFFFF', flexShrink: 1 },
  heroDirRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  heroDir: { fontSize: 12.5, fontWeight: '700', color: color.primaryAccent },
  heroLabel: { fontSize: 12, fontWeight: '700', color: color.primaryAccent },
  heroRate: { fontSize: 26, lineHeight: 32, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  jpyNote: { fontSize: 13.5, fontWeight: '500', color: color.body, lineHeight: 21, paddingHorizontal: 4 },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: color.body },
  rateRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1.5, borderColor: color.primary, borderRadius: radius.chip,
    paddingHorizontal: 14, backgroundColor: color.card,
  },
  ratePrefix: { fontSize: 15, fontWeight: '600', color: color.body },
  rateInput: { flex: 1, fontSize: 22, fontWeight: '700', color: color.text, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  rateSuffix: { fontSize: 15, fontWeight: '600', color: color.body },
  noteCard: {
    backgroundColor: color.candidateSoft,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.candidateBorder,
    padding: 12,
  },
  noteCardText: { fontSize: 12.5, fontWeight: '600', color: color.candidateText, lineHeight: 19 },
  preview: {
    backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line,
    padding: 14, gap: 10, ...shadow.card,
  },
  previewTitle: { fontSize: 12, fontWeight: '700', color: color.muted },
  previewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  previewFrom: { fontSize: 14, fontWeight: '600', color: color.body, fontVariant: ['tabular-nums'] },
  previewArrow: { fontSize: 14, color: color.faint2 },
  previewTo: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  note: { fontSize: 12, fontWeight: '500', color: color.primary, paddingHorizontal: 4 },
  footer: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 28, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line2, backgroundColor: color.card },
  saveBtn: { height: 52, borderRadius: radius.button, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', ...shadow.cta },
  saveBtnDisabled: { backgroundColor: '#EEF1F0', shadowOpacity: 0, elevation: 0 },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  saveBtnTextDisabled: { color: '#A6AEAB' },
  pressed: { opacity: 0.85 },
});
