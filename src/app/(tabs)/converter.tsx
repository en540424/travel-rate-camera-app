// 手入力換算画面（補助機能）
// カメラで読み取れない場合や、正確な金額を計算したい場合に使う。
// 通貨は常に現在の旅行フォルダの基準通貨に固定する（自由な通貨選択UIは持たない）。
import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRef, useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { SaveLimitSheet } from '@/components/domain/SaveLimitSheet';
import { EmptyState, LineIcon, PrimaryButton } from '@/components/ui';
import type { ConversionDirection, CurrencyCode } from '@/constants/currencies';
import { CURRENCIES } from '@/constants/currencies';
import { FREE_LIMITS, canSaveEntry } from '@/config/limits';
import { tripColorOf } from '@/config/trip-colors';
import { useHistory } from '@/hooks/use-history';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useIsPro } from '@/hooks/use-purchases';
import { useRates } from '@/hooks/use-rates';
import { useTrips } from '@/hooks/use-trips';
import { useSettingsStore } from '@/stores/settings-store';
import { color, onTripBase, radius, shadow, spacing, tripPalette } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import {
  amountInputDecimals,
  amountKeyboard,
  amountTextForInput,
  formatForeign,
  formatHomeAmount,
  formatTripRate,
  homeSymbol,
} from '@/utils/format';
import { useT } from '@/i18n';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { pickSaveFailureMessage } from '@/utils/save-failure-core';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { fallbackRateForResolved } from '@/lib/fx/trip-rate-core';
import { converterAmounts, converterSaveValuesResolved } from '@/utils/save-values-core';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { acceptAmountTextChange, parseNumberInput } from '@/utils/decimal-input';
import { useAmountInputGuard } from '@/hooks/use-amount-input-guard';
import { NumberInputError } from '@/components/number-input-error';

async function copySelectedImageToPhotos(uri: string): Promise<string | undefined> {
  const docsDir = FileSystem.documentDirectory;
  if (!docsDir) return undefined;
  const photosDir = `${docsDir}photos/`;
  await FileSystem.makeDirectoryAsync(photosDir, { intermediates: true });
  const destUri = `${photosDir}${Date.now()}.jpg`;
  await FileSystem.copyAsync({ from: uri, to: destUri });
  return destUri;
}

export default function ConverterScreen() {
  const t = useT();
  const rateLabels = useRateLabels();
  const [amountText, setAmountText] = useState('');
  const [direction, setDirection] = useState<ConversionDirection>('TO_JPY');
  const [selectedImageUri, setSelectedImageUri] = useState<string | null>(null);
  const [saveAsPurchased, setSaveAsPurchased] = useState(false);
  const [showSaveLimitSheet, setShowSaveLimitSheet] = useState(false);
  const { rates } = useRates();
  const { setPendingCameraAmount } = useSettingsStore();
  const { totalCount, addEntry } = useHistory();
  const discardUnsavedPhoto = useDiscardUnsavedPhoto();
  // 保存処理中（連打防止）。refで即時に弾き、stateでボタンを止める
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const { activeTrip } = useTrips();
  const isPro = useIsPro();

  // 以前は「1画面に収まる想定」でscrollEnabledをキーボード表示状態に紐付け、
  // キーボードを閉じると強制的にトップへ戻していたが、端末サイズによっては
  // 画面が収まらず保存ボタンへスクロール到達できなくなる実機不具合があったため、
  // ScrollViewは常時スクロール可能な標準状態に戻す（キーボード監視自体をやめる）。
  const scrollViewRef = useRef<ScrollView>(null);

  // 通貨は常に現在の旅行の基準通貨。ここでは選ばせない。
  const tripCurrency = activeTrip?.base_currency ?? null;
  // 国内（現地通貨＝基準通貨）と基準通貨。レート・換算結果・保存できるかの判定・保存する4つの値に使う（GX-06 段階 d。
  // 基準通貨が円の旅行では今の `tripCurrency === 'JPY'` と同じ値）
  const isDomestic = isDomesticTrip(activeTrip);
  const homeCurrency: CurrencyCode = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';
  // 使うレートは描画ごとに1回だけ決める（`resolveTripRate`・W-07・設計書 §4-2-3）。換算・保存できるかの判定・保存の4つの値と出所が
  // この同じ `resolved` から出る（保存の時に呼び直さない・時刻を取り直さない：INV-12）。手動・国内の旅行では今の `manual_rate ?? 0` と同じ値
  const resolved = useActiveTripRate(activeTrip);
  const tripRate = resolved?.rate ?? 0;
  // 入力の全体を検査して読む（H-GX10：曖昧・不正な入力は 0 として扱い保存できない。欄の下に理由を出す）
  // 小数は入れる通貨の桁まで（ホームと同じ。超える入力は丸めずに保存させない・2026-12-02）
  const isReverse = !!activeTrip && !isDomestic && direction === 'FROM_JPY';
  const amountMaxDecimals = amountInputDecimals(isDomestic, homeCurrency, isReverse ? homeCurrency : (tripCurrency ?? undefined));
  const amountParse = parseNumberInput(amountText, {
    kind: 'amount',
    decimalSeparator: deviceDecimalSeparator(),
    maxFractionDigits: amountMaxDecimals,
  });
  const amount = amountParse.ok ? amountParse.value : 0;
  // 桁の上限に達した時は端末側で入力を止める（3桁目の数字が一瞬出て消えるちらつきの修正・2026-12-02 DEV旅レートの実機）
  const amountGuard = useAmountInputGuard(amountText, { decimalSeparator: deviceDecimalSeparator(), maxFractionDigits: amountMaxDecimals });
  // JPY旅行は入力を整数円へ正規化する（`normalizeJpyInput`）。保存する`foreign_amount`/`jpy_amount`も
  // この値を使い、小数JPYを新たにDBへ入れない。外貨→円の換算値はここでは丸めない（従来どおり）
  // レート（旅行のレートが0なら予備のレート）と換算結果の式は `utils/save-values-core.ts` の `converterAmounts`
  // （GX-06・切り出す前と同じ値を回帰テストで固定）
  const { effectiveRate, result } = converterAmounts({
    hasTrip: !!activeTrip,
    isJpyMode: isDomestic,
    tripRate,
    // 予備のレート（exchange_rates）に落ちるのは手動の旅行だけ（自動の旅行は落ちない：設計書 §4-2-4）
    fallbackRate: resolved == null ? undefined : fallbackRateForResolved(resolved, rates[tripCurrency as CurrencyCode]),
    amount,
    direction,
    homeCurrency,
  });
  const hasRate = isDomestic || effectiveRate > 0;
  // 有限でない金額（Infinity等）は保存対象にしない。JPYは正規化後の値が0（"0.4"等）でも保存対象にしない
  // （外貨側の判定は従来どおり。逆方向表示を含め挙動を変えない）
  const hasResult = !!activeTrip && amount > 0 && (!isDomestic || result > 0) && hasRate && Number.isFinite(result);

  function switchDirection(next: ConversionDirection) {
    setDirection(next);
    setAmountText('');
  }

  async function pickImage() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsEditing: false,
    });
    if (!picked.canceled && picked.assets[0]) {
      setSelectedImageUri(picked.assets[0].uri);
    }
  }

  async function handleSave() {
    if (!hasResult || isReverse || !tripCurrency) return;
    if (savingRef.current) return; // 連打：2回目以降は何もしない
    if (!canSaveEntry(isPro, totalCount)) {
      setShowSaveLimitSheet(true);
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    try {
      await doSave();
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  async function doSave() {
    if (!tripCurrency) return;
    // 保存する4つの値と出所は、描画で作った `resolved` から `utils/save-values-core.ts` の `converterSaveValuesResolved` が作る
    // （JPY旅行は foreign_amount にも正規化後の整数円（result）を入れる・切り出す前と同じ値を回帰テストで固定。レートが保存してよい値でなければ null＝保存しない）。
    // 写真をコピーする前に決める（保存しないなら写真も作らない）
    const v = converterSaveValuesResolved({ resolved, tripCurrency, amount, result, effectiveRate });
    if (v === null || resolved === null) {
      Alert.alert(t('converter.alert.saveFailed.title'), t('converter.alert.saveFailed.body'), [{ text: t('common.ok') }]);
      return;
    }
    let savedUri: string | undefined;
    // 保存失敗時に何も表示されない箇所があったため try/catch + Alert を追加（P0-08）。
    // 保存ロジック本体（addEntry）は変更しない。
    try {
      // 写真の写しの失敗も「保存できませんでした」で知らせ、入力は残す（記録は作らない。H-X81）
      if (selectedImageUri && Platform.OS !== 'web') {
        savedUri = await copySelectedImageToPhotos(selectedImageUri);
      }
      // 保存の直前の読み直し（SF4）には、画面が換算に使った基準通貨（`resolved.basis.home`）を渡す
      const saveOutcome = await addEntry(v.currency, v.foreignAmount, v.jpyAmount, v.rate, undefined, savedUri, saveAsPurchased, undefined, resolved.basis.home, v.provenance);
      if (saveOutcome.blocked) {
        setShowSaveLimitSheet(true);
        await discardUnsavedPhoto(savedUri); // 保存されなかった写しは残さない（H-X66）
        return; // 入力値を保持したまま終了
      }
      if (saveOutcome.busy) {
        await discardUnsavedPhoto(savedUri);
        return; // 別の保存が進行中。成功扱いにしない
      }
    } catch (e) {
      console.warn('[converter save error]', e);
      Alert.alert(
        t('converter.alert.saveFailed.title'),
        // 保存の直前の確認（SF4）で基準通貨が食い違った時は、理由が分かる文（B5）
        pickSaveFailureMessage(e, t('converter.alert.saveFailed.body'), t('homeCurrency.saveBlocked')),
        [{ text: t('common.ok') }],
      );
      await discardUnsavedPhoto(savedUri); // 記録が入っていれば消さない（中で確かめる）
      return; // 入力値を保持したまま終了
    }
    if (Platform.OS !== 'web') {
      try {
        const { notificationAsync, NotificationFeedbackType } = await import('expo-haptics');
        await notificationAsync(NotificationFeedbackType.Success);
      } catch (e) {
        console.warn('Haptics not available:', e);
      }
    }
    setAmountText('');
    setSelectedImageUri(null);
    setSaveAsPurchased(false);
  }

  if (!activeTrip) {
    return (
      <View style={styles.screen}>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <View style={styles.emptyWrap}>
            <EmptyState
              tone="neutral"
              title={t('converter.empty.title')}
              body={t('converter.empty.body')}
              primary={{ title: t('converter.empty.action'), onPress: () => router.push('/trip') }}
            />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  const currency = tripCurrency as CurrencyCode;
  const currencyInfo = CURRENCIES[currency];
  // 基準通貨の呼び名（円の時だけ「円」。それ以外は通貨コード）
  const homeLabel = homeCurrency === 'JPY' ? t('converter.yen') : homeCurrency;
  const tripCardColor = { backgroundColor: tripPalette[tripColorOf(activeTrip)].base };
  // 国旗の色が旅行の色の地に沈まないよう、白い枠に載せる
  const flag = (
    <View style={styles.flagFrame}>
      <CurrencyFlagImage currency={currency} size={20} outlined />
    </View>
  );

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollView}
          contentContainerStyle={styles.scroll}
          bounces={false}
          alwaysBounceVertical={false}
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">

          {/* タイトル */}
          <View style={styles.titleRow}>
            <ThemedText style={styles.title}>
              {isDomestic ? t('converter.title.record') : t('converter.title.convert')}
            </ThemedText>
            <ThemedText style={styles.subtitle}>
              {isDomestic
                ? homeCurrency === 'JPY'
                  ? t('converter.domesticSubtitle.jpy')
                  : t('converter.domesticSubtitle', { currency: homeCurrency })
                : isReverse
                  ? homeCurrency === 'JPY'
                    ? t('converter.reverseSubtitle.jpy')
                    : t('converter.reverseSubtitle', { currency: homeCurrency })
                  : t('converter.subtitle.camera')}
            </ThemedText>
          </View>

          {/* 旅行カード（旅行名・通貨・レートをまとめて表示） */}
          {isDomestic ? (
            <View style={[styles.tripCard, tripCardColor]}>
              {flag}
              <View style={styles.tripTextWrap}>
                <ThemedText style={styles.tripName} numberOfLines={1}>
                  {activeTrip.name}
                </ThemedText>
                <ThemedText style={styles.tripSub}>
                  {homeCurrency === 'JPY' ? t('converter.domesticTripSub.jpy') : t('converter.domesticTripSub', { currency: homeCurrency })}
                </ThemedText>
              </View>
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [styles.tripCard, tripCardColor, pressed && styles.pressed]}
              onPress={() => router.push('/rate-setup')}
              accessibilityRole="button">
              {flag}
              <View style={styles.tripTextWrap}>
                <ThemedText style={styles.tripName} numberOfLines={1}>
                  {activeTrip.name}
                </ThemedText>
                <ThemedText style={styles.tripSub}>
                  {t('converter.tripSub', {
                    currency,
                    rate: hasRate ? formatTripRate(effectiveRate, currency, homeCurrency, rateLabels) : t('converter.rateUnset'),
                  })}
                </ThemedText>
              </View>
              <ThemedText style={styles.editLink}>
                {hasRate ? t('converter.editLink.trip') : t('converter.editLink.rate')}
              </ThemedText>
            </Pressable>
          )}

          {/* 換算方向切り替え（国内では非表示。計算側の `isReverse` と同じ判定・GX-06 段階 d・Fable SF1） */}
          {!isDomestic && (
            <View style={styles.segment}>
              <Pressable
                style={[styles.segBtn, !isReverse && styles.segBtnActive]}
                onPress={() => switchDirection('TO_JPY')}
                accessibilityRole="button"
                accessibilityState={{ selected: !isReverse }}>
                <ThemedText style={[styles.segBtnText, !isReverse && styles.segBtnTextActive]}>
                  {t('converter.direction', { a: currency, b: homeLabel })}
                </ThemedText>
              </Pressable>
              <Pressable
                style={[styles.segBtn, isReverse && styles.segBtnActive]}
                onPress={() => switchDirection('FROM_JPY')}
                accessibilityRole="button"
                accessibilityState={{ selected: isReverse }}>
                <ThemedText style={[styles.segBtnText, isReverse && styles.segBtnTextActive]}>
                  {t('converter.direction', { a: homeLabel, b: currency })}
                </ThemedText>
              </Pressable>
            </View>
          )}

          {/* 金額入力 */}
          <ThemedText style={styles.sectionLabel}>
            {isReverse
              ? homeCurrency === 'JPY'
                ? t('converter.reverseInputLabel.jpy')
                : t('converter.reverseInputLabel', { currency: homeCurrency })
              : t('converter.inputLabel')}
          </ThemedText>
          <View style={styles.inputRow}>
            {/* testID：ストア素材の撮影で、金額を実際の画面操作で入力するための目印（tools/store-assets。表示・動作は変わらない） */}
            <TextInput
              testID="converter-amount-input"
              accessibilityLabel={isReverse
                ? homeCurrency === 'JPY'
                  ? t('converter.reverseInputLabel.jpy')
                  : t('converter.reverseInputLabel', { currency: homeCurrency })
                : t('converter.inputLabel')}
              style={[
                styles.amountInput,
                Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
              ]}
              value={amountText}
              onChangeText={(next) =>
                setAmountText((prev) =>
                  acceptAmountTextChange(prev, next, { decimalSeparator: deviceDecimalSeparator(), maxFractionDigits: amountMaxDecimals })
                    ? next
                    : prev,
                )
              }
              maxLength={amountGuard.maxLength}
              onSelectionChange={amountGuard.onSelectionChange}
              placeholder="0"
              placeholderTextColor={color.faint2}
              {...amountKeyboard(isDomestic, homeCurrency, isReverse ? homeCurrency : currency)}
              returnKeyType="done"
              selectTextOnFocus
            />
            <ThemedText style={styles.unit}>
              {isReverse ? `${homeSymbol(homeCurrency)} ${homeCurrency}` : `${currencyInfo.symbol} ${currency}`}
            </ThemedText>
          </View>
          <NumberInputError
            result={amountParse}
            text={amountText}
            integerOnly={amountKeyboard(isDomestic, homeCurrency, isReverse ? homeCurrency : currency).keyboardType === 'number-pad'}
          />

          {/* 換算結果カード */}
          <View style={styles.resultBox}>
            {hasResult ? (
              isReverse ? (
                <View style={styles.resultReverse}>
                  <ThemedText style={styles.resultLabel}>{t('converter.result.foreign')}</ThemedText>
                  <ThemedText
                    style={styles.resultAmount}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.5}>
                    {/* 現地通貨の表示（通貨の桁・桁区切り。順方向の外貨の表示と同じ `formatForeign`）。カメラへ渡す値は下の amountTextForInput */}
                    {formatForeign(result, currency)}
                  </ThemedText>
                  <ThemedText style={styles.resultRate} numberOfLines={1}>
                    {formatTripRate(effectiveRate, currency, homeCurrency, rateLabels)}
                  </ThemedText>
                </View>
              ) : (
                // 金額未入力時のプレースホルダーと高さを揃えるため、PriceResultCard（48pxの
                // 大きな共通表示）は使わず、逆算モードと同じ圧縮済みstyle（resultAmount等）で表示する。
                <View style={styles.resultReverse}>
                  <ThemedText style={styles.resultLabel}>
                    {isDomestic
                      ? t('converter.result.asIs')
                      : homeCurrency === 'JPY'
                        ? t('converter.result.jpy')
                        : t('home.convertedLabel', { currency: homeCurrency })}
                  </ThemedText>
                  <ThemedText
                    style={styles.resultAmount}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.5}>
                    {formatHomeAmount(result, homeCurrency)}
                  </ThemedText>
                  {!isDomestic && (
                    <ThemedText style={styles.resultRate} numberOfLines={1}>
                      {effectiveRate > 0
                        ? t('converter.result.foreignWithRate', {
                            foreign: formatForeign(amount, currency),
                            rate: formatTripRate(effectiveRate, currency, homeCurrency, rateLabels),
                          })
                        : formatForeign(amount, currency)}
                    </ThemedText>
                  )}
                </View>
              )
            ) : (
              <ThemedText style={styles.resultPlaceholder}>
                {!hasRate ? t('converter.result.needRate') : t('converter.result.needAmount')}
              </ThemedText>
            )}
          </View>

          {/* この金額をカメラ入力に使う（円→外貨 モードのみ） */}
          {isReverse && hasResult && (
            <Pressable
              style={({ pressed }) => [styles.useToCameraBtn, pressed && styles.pressed]}
              onPress={() => {
                // カメラの金額欄は現地通貨の桁まで（0桁の通貨〈KRW・TWD〉に小数を渡さない・監査 B1）
                setPendingCameraAmount(amountTextForInput(result, currency));
                router.navigate('/');
              }}
              accessibilityRole="button">
              <ThemedText style={styles.useToCameraBtnText}>
                {t('converter.useInCamera')}
              </ThemedText>
            </Pressable>
          )}

          {/* 画像追加（外貨→円 モードのみ、Web以外） */}
          {!isReverse && Platform.OS !== 'web' && (
            selectedImageUri ? (
              <View style={styles.imagePreviewRow}>
                <Image
                  source={{ uri: selectedImageUri }}
                  style={styles.converterThumb}
                  contentFit="cover"
                />
                <Pressable onPress={() => setSelectedImageUri(null)} accessibilityRole="button" hitSlop={8} style={styles.removeImageBtn}>
                  <LineIcon name={{ ios: 'xmark', android: 'close', web: 'close' }} color={color.danger} size={14} />
                  <ThemedText style={styles.removeImageText}>{t('converter.image.remove')}</ThemedText>
                </Pressable>
              </View>
            ) : (
              <Pressable style={({ pressed }) => [styles.imagePickerBtn, pressed && styles.pressed]} onPress={pickImage} accessibilityRole="button" hitSlop={{ top: 6, bottom: 6 }}>
                <LineIcon name={{ ios: 'photo', android: 'image', web: 'image' }} color={color.primary} size={16} />
                <ThemedText style={styles.imagePickerBtnText}>{t('converter.image.add')}</ThemedText>
              </Pressable>
            )
          )}

          {/* 保存状態セグメント + 保存ボタン（外貨→円 モードのみ） */}
          {!isReverse && (
            <>
              <ThemedText style={styles.sectionLabel}>{t('converter.saveState.label')}</ThemedText>
              <View style={styles.segment}>
                <Pressable
                  style={[styles.segBtn, styles.saveBtn, !saveAsPurchased && styles.segBtnCandidate]}
                  onPress={() => setSaveAsPurchased(false)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: !saveAsPurchased }}>
                  <ThemedText style={[styles.segBtnText, styles.saveBtnText, !saveAsPurchased && styles.segBtnTextCandidate]}>
                    {t('converter.status.candidate')}
                  </ThemedText>
                </Pressable>
                <Pressable
                  style={[styles.segBtn, styles.saveBtn, saveAsPurchased && styles.segBtnPurchased]}
                  onPress={() => setSaveAsPurchased(true)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: saveAsPurchased }}>
                  <ThemedText style={[styles.segBtnText, styles.saveBtnText, saveAsPurchased && styles.segBtnTextPurchased]}>
                    {t('converter.status.purchased')}
                  </ThemedText>
                </Pressable>
              </View>
              <ThemedText style={styles.segmentCaption}>
                {saveAsPurchased ? t('converter.saveState.captionPurchased') : t('converter.saveState.captionCandidate')}
              </ThemedText>
              <PrimaryButton
                title={t(saveAsPurchased ? 'converter.save.asPurchased' : 'converter.save.asCandidate', {
                  amount: formatHomeAmount(result, homeCurrency),
                })}
                onPress={handleSave}
                disabled={!hasResult || isSaving}
                loading={isSaving}
              />
            </>
          )}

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
  screen: { flex: 1, backgroundColor: color.bgScreen },
  safe: { flex: 1 },
  scrollView: { flex: 1 },
  scroll: {
    padding: 18,
    // 結果カード圧縮後は80だと余分にスクロールできる余地が大きすぎたため、
    // 保存ボタンへ確実に届く程度の余白を残しつつ縮小する（scrollEnabledは
    // 端末サイズ差の安全弁として常時有効のまま変更しない）。
    paddingBottom: 32,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  titleRow: { gap: 3 },
  title: { fontSize: 20, fontWeight: '700', color: color.text },
  subtitle: { fontSize: 13, fontWeight: '500', color: color.muted },
  sectionLabel: { fontSize: 13, fontWeight: '600', color: color.body },
  // 換算方向 / 候補・購入済み 共通セグメント
  segment: {
    flexDirection: 'row',
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    overflow: 'hidden',
  },
  segBtn: { flex: 1, paddingVertical: 9, alignItems: 'center' },
  segBtnActive: { backgroundColor: color.primary },
  // 候補・購入済み：選んだ側は地と枠の両方に色を付ける（枠の幅は選ぶ前から取り、切り替えで文字が動かない）
  saveBtn: { minHeight: 44, justifyContent: 'center', borderWidth: 2, borderColor: 'transparent', borderRadius: radius.chip - 2 },
  saveBtnText: { color: color.body, textAlign: 'center' },
  segBtnCandidate: { backgroundColor: color.candidateSoft, borderColor: color.candidateText },
  segBtnPurchased: { backgroundColor: color.primarySoft, borderColor: color.purchasedText },
  segBtnText: { fontSize: 14, fontWeight: '700', color: color.muted },
  segBtnTextActive: { color: '#fff' },
  segBtnTextCandidate: { color: color.candidateTextOnSoft, fontWeight: '800' },
  segBtnTextPurchased: { color: color.purchasedText, fontWeight: '800' },
  tripCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    minHeight: 44,
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.chip,
    ...shadow.card,
  },
  flagFrame: { padding: 2, borderRadius: 3, backgroundColor: color.card },
  // 狭い幅・長い言語では「旅行設定」が次の行へ下がり、レートの行を縮めない
  tripTextWrap: { flexGrow: 1, flexShrink: 1, flexBasis: 150, gap: 1 },
  tripName: { fontSize: 14, fontWeight: '700', color: onTripBase.text },
  tripSub: { fontSize: 12.5, fontWeight: '500', color: onTripBase.text },
  editLink: { marginLeft: 'auto', fontSize: 13, fontWeight: '700', color: onTripBase.text },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: radius.chip,
    borderColor: color.inputBorder,
    paddingHorizontal: 16,
    backgroundColor: color.card,
    overflow: 'hidden',
  },
  amountInput: {
    flex: 1,
    // Web の <input> は既定の幅を持ち flex: 1 だけでは縮まないため、右の通貨の単位が枠で切れる（GX-08 の Web 確認で発見。ネイティブは元から0）
    minWidth: 0,
    fontSize: 32,
    fontWeight: '700',
    paddingVertical: 10,
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  unit: { fontSize: 14, fontWeight: '600', color: color.muted },
  resultBox: {
    borderRadius: radius.cardLg,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    paddingVertical: 16,
    paddingHorizontal: 20,
    minHeight: 108,
    justifyContent: 'center',
    ...shadow.card,
  },
  resultReverse: { alignItems: 'center', gap: 2 },
  resultLabel: { fontSize: 13, fontWeight: '600', color: color.primaryDark },
  resultAmount: {
    fontSize: 26,
    fontWeight: '700',
    lineHeight: 32,
    color: color.primaryDark,
    fontVariant: ['tabular-nums'],
  },
  resultRate: { fontSize: 12, fontWeight: '500', color: color.primaryDark, opacity: 0.7 },
  resultPlaceholder: { fontSize: 13, fontWeight: '500', color: color.muted, textAlign: 'center' },
  useToCameraBtn: {
    minHeight: 48,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: color.primary,
  },
  useToCameraBtnText: { fontSize: 15, fontWeight: '600', color: color.primary },
  imagePickerBtn: {
    borderRadius: radius.chip,
    paddingVertical: 8,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: color.inputBorder,
    backgroundColor: color.bgScreen,
  },
  imagePickerBtnText: { fontSize: 14, fontWeight: '600', color: color.primary, flexShrink: 1 },
  imagePreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.chip,
    padding: 10,
    backgroundColor: color.line2,
  },
  converterThumb: {
    width: 64,
    height: 48,
    borderRadius: 8,
    backgroundColor: color.line,
  },
  removeImageBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  removeImageText: { fontSize: 14, fontWeight: '500', color: color.danger, flexShrink: 1 },
  segmentCaption: { fontSize: 11.5, fontWeight: '500', color: color.muted, marginTop: -3 },
  pressed: { opacity: 0.85 },
});
