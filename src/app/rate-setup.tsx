import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';
import { CURRENCIES, type CurrencyCode, getRateInputExampleForHome, isCurrencyCode, rateSetupExampleAmounts } from '@/constants/currencies';
import { useFxTripScreen } from '@/hooks/use-fx-trip-screen';
import { useRates } from '@/hooks/use-rates';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { useTrips } from '@/hooks/use-trips';
import { color, radius, shadow } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatFixed2Amount, formatHomeAmount, formatManualRate, formatPlainAmount } from '@/utils/format';
import { joinSymbolAndAmount } from '@/utils/money-core';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';
import { useT } from '@/i18n';
import { useFxLine } from '@/i18n/use-fx-line';
import { describeEditOutcome, FX_KEYS, isAutoTrip, suggestedManualRate } from '@/lib/fx/fx-screen-core';
import { fxText, roundRateForDisplay, type FxText } from '@/lib/fx/fx-trip-screen-core';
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
  const { activeTrip, editTrip, switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency } = useTrips();
  // 為替の入口（W-10b）。入口を出せない間（無料版・出所が無い Build・Web の本番）は何も読まず・通信せず、手動・国内の旅行の画面は今までと同じ。
  // 自動の旅行は、どのプランでも手で入れて手動へ切り替えられる（PX-05・設計 :608）
  const fxManualRate = activeTrip?.manual_rate;
  const fxs = useFxTripScreen({
    trip: activeTrip ?? null,
    activeTripId: activeTrip?.id ?? null,
    manualRate: fxManualRate,
    ops: { switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency },
  });
  // 同意の画面から戻った時：同意が書かれたかを読み直す（読むだけ。入口を出せない間は何もしない）。開いた直後の1回目は hook が読むので重ねない（W-10c）
  const { reloadStored } = fxs;
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void reloadStored();
    }, [reloadStored]),
  );
  // ヒーローに出す「今使うレート」。入力欄の初期値（利用者が入れた値）とは別。7日超を確かめた印は `useActiveTripRate` が渡す
  const resolvedRate = useActiveTripRate(activeTrip);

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
  // 自動の旅行で「手動に切り替える」を押した後だけ、手入力の欄を出す（保存は `switchTripToManual`）
  const [manualMode, setManualMode] = useState(false);
  // 入口が出せない間に自動の旅行で開いた画面は、後で出せるようになっても（購入の状態を確かめ終えた）欄を残す（打った値を黙って落とさない）
  const [openedClosedAuto] = useState(() => !fxs.enabled && activeTrip != null && isAutoTrip(activeTrip));
  const fxLine = useFxLine();
  // R3「手動のまま使う」の同じ tick の2度押しを止める（W-10c・小-5）。state は同じ tick の2度押しを止められない
  const keepManualBusy = useRef(false);
  const autoTrip = activeTrip != null && isAutoTrip(activeTrip);
  // R3（自動の行に手入力の値）は手入力の欄を出す。自動の値だけの旅行は、入口が出せる時は切り替えるまで欄を出さない（出せない時は初めから出す）
  const showManualInput = !autoTrip || !fxs.enabled || resolvedRate?.mode === 'manual' || manualMode || openedClosedAuto;
  const backOnly = isJpy || (autoTrip && !showManualInput);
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
    // 手入力の欄が無い間（「戻る」だけの間）は、欄に残った文字で桁違いの確認を出さない（W-10b2・小-15）。入口を出せない間は `backOnly` が `isJpy` と同じ
    if (activeTrip && !isJpy && !backOnly && validRate && shouldCheckRate({ rateText: rate, openedRateText, currency, openedCurrency })) {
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
    if (!activeTrip || isJpy || !validRate || backOnly) {
      router.back();
      return;
    }
    // 保存失敗時に何も表示されない箇所があったため try/catch + Alert を追加（S-08）。
    // 保存時レート固定仕様は変更しない（saveRate を呼ぶ条件だけ GX-06 で基準通貨が円の時に限った）。
    try {
      // 予備のレート表（exchange_rates）は「1単位あたりの円」なので、基準通貨が円の旅行の時だけ書く（設計書 §6・S1）
      if (autoTrip) {
        // 自動の旅行・R3：手動へ切り替えて入力した値を書く（`editTrip` の manual_rate は自動の行では拒まれる）。予備の表は旅行が書けた後だけ
        const switched = await fxs.switchToManual(rateNum);
        if (switched.notice !== null) {
          showNotice(switched.notice, switched.failure);
          return;
        }
      }
      if (homeCurrency === 'JPY') await saveRate(currency, rateNum);
      if (!autoTrip) {
        const edited = describeEditOutcome(await editTrip(activeTrip.id, { manual_rate: rateNum }));
        if (edited.noticeKey !== null) {
          Alert.alert(t('trip.alert.saveFailed.title'), fxLine(fxText(edited.noticeKey)), [{ text: t('common.ok') }]);
          return;
        }
      }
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

  /** 同意の画面を開く（書かない。同意は「同意する」だけが書く） */
  function openConsent() {
    router.push('/fx-consent');
  }

  /** 文の出し方：失敗は「保存できませんでした」の題つき・それ以外は文だけ */
  function showNotice(notice: FxText | null, failure: boolean) {
    if (notice === null) return;
    // 「先に同意が必要です」は行き止まりにしない：同意の画面へ進めるボタンを付ける（W-10c）
    if (notice.key === FX_KEYS.switchNeedsConsent) {
      Alert.alert(fxLine(notice), undefined, [{ text: t('common.ok'), style: 'cancel' }, { text: fxLine(fxText(FX_KEYS.consentOpen)), onPress: openConsent }]);
      return;
    }
    if (failure) Alert.alert(t('trip.alert.saveFailed.title'), fxLine(notice), [{ text: t('common.ok') }]);
    else Alert.alert(fxLine(notice), undefined, [{ text: t('common.ok') }]);
  }

  /** 「自動にする」「自動に戻す」：保存済みの値（無ければ手動で1回取得）を見せて、確かめてから切り替える */
  async function handleSwitchToAuto() {
    const prepared = await fxs.prepareSwitchToAuto();
    if (prepared.kind === 'blocked') {
      showNotice(prepared.notice, false);
      return;
    }
    if (prepared.kind === 'notice') {
      showNotice(prepared.notice, prepared.failure);
      return;
    }
    const label = fxLine(fxText(FX_KEYS.switchToAutoButton));
    Alert.alert(label, prepared.lines.map(fxLine).join('\n'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: label,
        onPress: () => {
          void fxs.confirmSwitchToAuto(prepared.value).then((r) => showNotice(r.notice, r.failure));
        },
      },
    ]);
  }

  /** R3 の「手動のまま使う」：手入力の値のまま手動の旅行にする（`switchTripToManual(今の manual_rate)`。設計 §4-2-3。値は画面が読んで渡す：INV-12） */
  async function handleKeepManual() {
    const current = typeof fxManualRate === 'number' && Number.isFinite(fxManualRate) && fxManualRate > 0 ? fxManualRate : null;
    if (current === null) {
      setManualMode(true);
      return;
    }
    if (keepManualBusy.current) return;
    keepManualBusy.current = true;
    try {
      const r = await fxs.switchToManual(current);
      showNotice(r.notice, r.failure);
    } finally {
      keepManualBusy.current = false;
    }
  }

  /** 自動の旅行の「再取得」：手動の取得を1回（押せる時だけ。結果の文を出す） */
  async function handleRefetch() {
    const r = await fxs.refetch();
    showNotice(r.notice, r.failure);
  }

  /** 確認（急変・目安から外れる値）の決め：使う・今のまま・手動で入れる。書くのは hook の `decideConfirm`（条件つきの1文）だけ */
  async function handleDecide(decision: 'use' | 'keep' | 'manual') {
    const r = await fxs.decideConfirm(decision);
    if (decision === 'manual') {
      setManualMode(true);
      setRate('');
    }
    showNotice(r.notice, r.failure);
  }

  /** 「手動に切り替える」：自動の値を入力欄の初期値へ提案して、手入力の欄を出す */
  function handleShowManual() {
    const suggested = resolvedRate != null ? suggestedManualRate(resolvedRate) : null;
    // 提案は表示用に丸めた値（`152.37894736842105` を欄へ入れない：W-10b2・小-2）
    setRate(suggested === null ? '' : formatNumberForInput(roundRateForDisplay(suggested), deviceDecimalSeparator()));
    setManualMode(true);
  }

  if (!activeTrip) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>{t('rateSetup.noTrip.title')}</ThemedText>
        <ThemedText style={styles.missingSub}>{t('rateSetup.noTrip.body')}</ThemedText>
      </View>
    );
  }

  // 出所の行・R3 のバナーは描画ごとに1回（同じ `resolvedRate` から）。入口を出せない間は null
  const prov = fxs.describeProvenance(resolvedRate);
  const mixed = fxs.mixed(resolvedRate);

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

          {/* 為替の入口（W-10b）：出所の行・R3 のバナー・確認。入口を出せない間は何も出ない */}
          {prov !== null && prov.lines.length > 0 && (
            <View style={styles.fxCard}>
              {prov.lines.map((line, i) => (
                <ThemedText key={`${line.key}:${i}`} style={styles.fxLine}>{fxLine(line)}</ThemedText>
              ))}
              {prov.showStaleUse && (
                <Pressable onPress={() => fxs.confirmStale(resolvedRate?.provenance.fetchedAt ?? null)} accessibilityRole="button" style={styles.fxButton}>
                  <ThemedText style={styles.fxButtonText}>{fxLine(fxText(FX_KEYS.staleUse))}</ThemedText>
                </Pressable>
              )}
              {!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.label !== null && (
                <Pressable
                  onPress={() => { void handleRefetch(); }}
                  disabled={!fxs.refetchEntry.enabled}
                  accessibilityRole="button"
                  style={[styles.fxButton, !fxs.refetchEntry.enabled && styles.fxButtonDisabled]}>
                  <ThemedText style={styles.fxButtonText}>{fxLine(fxs.refetchEntry.label)}</ThemedText>
                </Pressable>
              )}
              {!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.hint !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.refetchEntry.hint)}</ThemedText>}
              {!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.consentLink !== null && (
                <Pressable onPress={openConsent} accessibilityRole="button" style={styles.fxButton}>
                  <ThemedText style={styles.fxButtonText}>{fxLine(fxs.refetchEntry.consentLink)}</ThemedText>
                </Pressable>
              )}
            </View>
          )}
          {mixed !== null && (
            <View style={styles.fxCard}>
              <ThemedText style={styles.fxLine}>{fxLine(fxText(FX_KEYS.mixedTitle))}</ThemedText>
              <Pressable
                onPress={() => { void handleSwitchToAuto(); }}
                disabled={!fxs.switchEntry.enabled || mixed.buttons === null || !mixed.buttons.backToAuto.enabled}
                accessibilityRole="button"
                style={styles.fxButton}>
                <ThemedText style={styles.fxButtonText}>{fxLine(fxText(FX_KEYS.mixedBackToAuto))}</ThemedText>
              </Pressable>
              <Pressable onPress={() => { void handleKeepManual(); }} accessibilityRole="button" style={styles.fxButton}>
                <ThemedText style={styles.fxButtonText}>{fxLine(fxText(FX_KEYS.mixedKeepManual))}</ThemedText>
              </Pressable>
              {fxs.switchEntry.reason !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.switchEntry.reason)}</ThemedText>}
              {fxs.switchEntry.consentLink !== null && (
                <Pressable onPress={openConsent} accessibilityRole="button" style={styles.fxButton}>
                  <ThemedText style={styles.fxButtonText}>{fxLine(fxs.switchEntry.consentLink)}</ThemedText>
                </Pressable>
              )}
            </View>
          )}
          {fxs.confirm !== null && fxs.confirmSentence !== null && (
            <View style={styles.fxCard}>
              <ThemedText style={styles.fxLine}>{fxLine(fxs.confirmSentence)}</ThemedText>
              <Pressable
                onPress={() => { void handleDecide('use'); }}
                disabled={!fxs.confirm.buttons.useNew.enabled}
                accessibilityRole="button"
                style={styles.fxButton}>
                <ThemedText style={styles.fxButtonText}>{fxLine(fxText(fxs.confirm.buttons.useNew.labelKey))}</ThemedText>
              </Pressable>
              <Pressable onPress={() => { void handleDecide('keep'); }} accessibilityRole="button" style={styles.fxButton}>
                <ThemedText style={styles.fxButtonText}>{fxLine(fxText(fxs.confirm.buttons.keep.labelKey))}</ThemedText>
              </Pressable>
              <Pressable onPress={() => { void handleDecide('manual'); }} accessibilityRole="button" style={styles.fxButton}>
                <ThemedText style={styles.fxButtonText}>{fxLine(fxText(fxs.confirm.buttons.manual.labelKey))}</ThemedText>
              </Pressable>
            </View>
          )}

          {isJpy ? (
            <ThemedText style={styles.jpyNote}>
              {homeCurrency === 'JPY'
                ? t('rateSetup.domesticNote.jpy')
                : t('rateSetup.domesticNote', { currency: homeCurrency })}
            </ThemedText>
          ) : !showManualInput ? (
            prov?.showSwitchToManual === true ? (
              <Pressable onPress={handleShowManual} accessibilityRole="button" style={styles.fxButton}>
                <ThemedText style={styles.fxButtonText}>{fxLine(fxText(FX_KEYS.switchToManualButton))}</ThemedText>
              </Pressable>
            ) : null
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
                    accessibilityLabel={t('rateSetup.change.label')}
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

              {/* 手動の旅行を自動にする（入口を出せる時だけ。同意が無い間は押せず、理由を出す） */}
              {!autoTrip && fxs.switchEntry.shown && (
                <View style={styles.fxCard}>
                  <Pressable
                    onPress={() => { void handleSwitchToAuto(); }}
                    disabled={!fxs.switchEntry.enabled}
                    accessibilityRole="button"
                    style={[styles.fxButton, !fxs.switchEntry.enabled && styles.fxButtonDisabled]}>
                    <ThemedText style={styles.fxButtonText}>{fxLine(fxs.switchEntry.label)}</ThemedText>
                  </Pressable>
                  {fxs.switchEntry.reason !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.switchEntry.reason)}</ThemedText>}
                  {fxs.switchEntry.consentLink !== null && (
                    <Pressable onPress={openConsent} accessibilityRole="button" style={styles.fxButton}>
                      <ThemedText style={styles.fxButtonText}>{fxLine(fxs.switchEntry.consentLink)}</ThemedText>
                    </Pressable>
                  )}
                </View>
              )}
            </>
          )}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            onPress={handleSavePress}
            accessibilityRole="button"
            disabled={!backOnly && !validRate}
            style={({ pressed }) => [
              styles.saveBtn,
              !backOnly && !validRate && styles.saveBtnDisabled,
              pressed && (backOnly || validRate) && styles.pressed,
            ]}>
            <ThemedText style={[styles.saveBtnText, !backOnly && !validRate && styles.saveBtnTextDisabled]}>
              {backOnly ? t('common.back') : t('rateSetup.button.save')}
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
  saveBtn: { minHeight: 52, borderRadius: radius.button, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', ...shadow.cta },
  saveBtnDisabled: { backgroundColor: '#EEF1F0', shadowOpacity: 0, elevation: 0 },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  saveBtnTextDisabled: { color: '#A6AEAB' },
  pressed: { opacity: 0.85 },
  fxCard: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 14, gap: 8 },
  fxLine: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 19 },
  fxButton: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.primary, backgroundColor: color.card },
  fxButtonDisabled: { opacity: 0.45 },
  fxButtonText: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
});
