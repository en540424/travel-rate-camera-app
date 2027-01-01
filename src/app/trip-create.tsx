import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { TripColorField } from '@/components/domain/TripColorField';
import { TripCoverBusy, TripCoverField, TripCoverHint } from '@/components/domain/TripCoverField';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import { TripRegionsField } from '@/components/domain/TripRegionsField';
import { nextTripColor, type TripColorId } from '@/config/trip-colors';
import type { CurrencyCode } from '@/constants/currencies';
import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';
import { CURRENCIES, getRateInputExampleForHome, isCurrencyCode } from '@/constants/currencies';
import { popularCurrencyCodes, pushRecentCurrency, requestCurrencyPick, tryBeginPick } from '@/lib/currency-picker-core';
import { getRecentCurrencies } from '@/lib/currency-recent';
import type { RegionCode } from '@/lib/trip-regions-core';
import { TRIP_REGIONS_ACTIVE } from '@/lib/trip-regions-flag';
import { tripRegionsStore } from '@/lib/trip-regions-preferences';
import { saveHomeCurrency } from '@/lib/home-currency-default';
import {
  INITIAL_HOME_LOAD_STATE,
  reduceHomeLoad,
  shouldPersistHome,
  shouldShowHomeChooser,
  watchDefaultHomeLoad,
} from '@/lib/home-currency-default-core';
import { loadDefaultHome } from '@/lib/home-currency-default-load';
import { useAllHistory } from '@/hooks/use-all-history';
import { useAnnounce } from '@/hooks/use-announce';
import { useFxCreateScreen } from '@/hooks/use-fx-create-screen';
import { useTripCoverDraft } from '@/hooks/use-trip-cover-draft';
import { useTrips } from '@/hooks/use-trips';
import { useSettingsStore } from '@/stores/settings-store';
import { color, radius, shadow } from '@/theme/tokens';
import { formatHomeAmount, homeSymbol } from '@/utils/format';
import { joinSymbolAndAmount, roundMoney } from '@/utils/money-core';
import { canCreateTrip, isDomesticNewTrip } from '@/utils/trip-create-core';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { localizeForInputField, localizeNumberText, parseBudgetInput, parseNumberInput } from '@/utils/decimal-input';
import { rateCheckPromptFor } from '@/utils/rate-check-core';
import { rateTextOnCurrencyChange, type RateDrafts } from '@/utils/trip-rate-input-core';
import { hasNumberInputError, NumberInputError } from '@/components/number-input-error';
import { useT } from '@/i18n';
import { useFxLine } from '@/i18n/use-fx-line';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD（ローカル日付。UTC変換によるズレを避けるため手組みする） */
function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 保存の前の「このレートで合っていますか」の確認（GX-18 G1b）は、多言語の公開フラグの後ろ。偽（今の本番）の間は確認を出さず、
 * 保存の流れは今までと同じ。確認は値を直さない・保存を止めない（「このまま保存」で今までどおり保存する）
 */
const RATE_CHECK_ENABLED = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;

export default function TripCreateScreen() {
  const { activeTrip, createTrip, endCurrentAndCreateTrip, editTrip, hasAnyTripData } = useTrips();
  const t = useT();
  const cover = useTripCoverDraft(null);
  const selectedCurrency = useSettingsStore((s) => s.selectedCurrency);

  const [name, setName] = useState('');
  // 旅行の色：触るまでは「いちばん新しい旅行の次の色」を出す（一覧が後から届けば追いかける）
  const { tripMap, loaded: tripsLoaded } = useAllHistory();
  const [pickedTripColor, setPickedTripColor] = useState<TripColorId | null>(null);
  const tripColor = pickedTripColor ?? nextTripColor([...tripMap.values()]);
  const [currency, setCurrency] = useState<CurrencyCode>(selectedCurrency);
  const [rate, setRate] = useState('');
  // 通貨ごとのレートの入力欄（通貨を切り替えても前の通貨の数値を新しい通貨のレートとして残さない・2026-12-02）
  const rateDraftsRef = useRef<RateDrafts>({});
  const [budget, setBudget] = useState('');
  const [startDate, setStartDate] = useState(todayStr());
  const [endDate, setEndDate] = useState('');
  const [showTripLimitSheet, setShowTripLimitSheet] = useState(false);
  // 行く国・地域（任意）。旅行の保存の後に、別の置き場（kv）へ書く
  const [regions, setRegions] = useState<RegionCode[]>([]);
  // 作成処理中。createTrip内の「件数確認→INSERT」を連打で並行させない（refで即時に弾き、stateでボタンを止める）
  const [isCreating, setIsCreating] = useState(false);
  const creatingRef = useRef(false);

  // 最近使った通貨（kv の `currency_recent_v1`）。「よく使う通貨」の並びに使う（既存の7通貨は常に先頭に今の順で並ぶ）
  const [recentCurrencies, setRecentCurrencies] = useState<CurrencyCode[]>([]);
  const cancelPickRef = useRef<(() => void) | null>(null);
  // 選択の画面を開いている間は、2つ目を開かせない（2枚重なって下の選択が捨てられる）。画面に戻った時に戻す
  const pickerOpenRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      pickerOpenRef.current = false;
    }, []),
  );
  useEffect(() => {
    let alive = true;
    void getRecentCurrencies().then((list) => {
      if (alive) setRecentCurrencies((prev) => (prev.length > 0 ? prev : list));
    });
    return () => {
      alive = false;
      cancelPickRef.current?.();
    };
  }, []);
  // 新しい旅行の基準通貨 H（W-05・設計書 §3-1）。読み込みが終わるまでは今と同じ形（'JPY'）で出し、作成ボタンは押せない。
  // 既存の利用者（旅行か記録がある）で何も選んでいない時は 'JPY'（今の作成画面と同じ。基準通貨の行も出さない）。
  // 新しい利用者は端末の地域の通貨を候補にして選んだ状態で出す（無ければ選ぶまで作成できない）。
  // 読み込みが期限（4秒）までに返らない・失敗した時は「選んでください」（source 'undetermined'）。期限の後に結果が届いた時は、
  // 利用者がまだ選んでいなければそれを使う（選んだ後は使わない）。期限が来て選んだ基準通貨は既定として保存しない。
  // 利用者が選んだ基準通貨（chosen）もこの状態に入れる（判定は `reduceHomeLoad`）
  const [homeLoad, dispatchHomeLoad] = useReducer(reduceHomeLoad, INITIAL_HOME_LOAD_STATE);
  useEffect(
    () => watchDefaultHomeLoad(() => loadDefaultHome(hasAnyTripData), dispatchHomeLoad),
    [hasAnyTripData],
  );
  const home: CurrencyCode | null = homeLoad.chosen ?? homeLoad.home;
  const showHomeChooser = homeLoad.loaded && shouldShowHomeChooser(homeLoad.source);

  const popularCodes = popularCurrencyCodes({
    selected: currency,
    pinned: [activeTrip?.base_currency, activeTrip?.target_currency, home],
    recent: recentCurrencies,
  });

  // 国内（現地通貨＝基準通貨）。基準通貨が円の旅行では今の `currency === 'JPY'` と同じ値（設計書 §3-5）
  const isDomesticNew = isDomesticNewTrip(currency, home);
  // Pro の「参考レートを取得」（GX-14・§4-4）。入口を出せない間（無料・出所が無い Build・Web の本番・国内・基準通貨が未決定）は、今の画面と同じ
  const fxc = useFxCreateScreen({ local: currency, home: homeLoad.loaded ? home : null, domestic: isDomesticNew });
  const fxLine = useFxLine();
  useAnnounce(fxc.say === null ? null : fxLine(fxc.say), { token: fxc.sayToken });
  // 同意の画面などから戻った時は読み直すだけ（勝手に取得しない）。画面を離れる時は、途中の取得の結果を捨てる
  const { reloadStored, discardPending } = fxc;
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) firstFocus.current = false;
      else void reloadStored();
      return discardPending;
    }, [reloadStored, discardPending]),
  );

  // 入力の全体を検査して読む（H-GX10：曖昧・不正な入力は保存しない。欄の下に理由を出す）
  const decimalSeparator = deviceDecimalSeparator();
  const rateParse = parseNumberInput(rate, { kind: 'rate', decimalSeparator });
  // 自動の値を選んでいる間は、その値（手入力の欄の文字は残すが使わない）
  const autoInput = fxc.autoRate;
  const rateNum = autoInput !== null ? autoInput : rateParse.ok ? rateParse.value : NaN;
  const budgetInput = parseBudgetInput(budget, decimalSeparator);
  const budgetParse = budgetInput.parsed;
  // 予算は空欄なら 0（今までどおり）。読めない入力の時は作成・保存できない（黙って 0 や途中の値にしない）
  const budgetOk = budgetInput.ok;
  const canCreate = canCreateTrip({ loaded: homeLoad.loaded, home, name, domestic: isDomesticNew, rateNum, budgetOk });

  // 換算プレビュー（10 単位あたり）。基準通貨が円なら今の `Math.round`、それ以外は基準通貨の桁で丸める
  const previewHome =
    home != null && !isDomesticNew && rateNum > 0
      ? home === 'JPY' ? Math.round(10 * rateNum) : roundMoney(10 * rateNum, home)
      : null;

  /** 通貨の切り替え：前の通貨の入力を覚え、切り替え先の通貨の入力（無ければ空欄＝入力例）を出す */
  function handleCurrencyChange(code: CurrencyCode) {
    const next = rateTextOnCurrencyChange({ drafts: rateDraftsRef.current, from: currency, to: code, currentText: rate });
    rateDraftsRef.current = next.drafts;
    setCurrency(code);
    setRate(next.text);
  }

  /** 「他の通貨」：検索つきの通貨の選択の画面を開き、選んだ通貨をこの画面の通貨にする（全体の設定の通貨は変えない） */
  function openCurrencyPicker() {
    if (!tryBeginPick(pickerOpenRef)) return;
    cancelPickRef.current?.();
    cancelPickRef.current = requestCurrencyPick((code) => {
      setRecentCurrencies((prev) => pushRecentCurrency(prev, code));
      handleCurrencyChange(code);
    });
    router.push({ pathname: '/currency-select', params: { mode: 'pick', current: currency, ...(home != null ? { home } : {}) } });
  }

  /** 基準通貨の切り替え：レートは「1 現地通貨 = x 基準通貨」なので、基準通貨が変わったら入力欄と覚えた入力を空にする */
  function handleHomeChange(code: CurrencyCode) {
    if (code === home) return;
    rateDraftsRef.current = {};
    setRate('');
    dispatchHomeLoad({ type: 'chose', code });
  }

  /** 基準通貨を選ぶ画面（N10）を開き、選んだ通貨をこの旅行の基準通貨にする（既定の保存は作成の後・全体の設定の通貨は変えない） */
  function openHomePicker() {
    if (!tryBeginPick(pickerOpenRef)) return;
    cancelPickRef.current?.();
    cancelPickRef.current = requestCurrencyPick((code) => {
      setRecentCurrencies((prev) => pushRecentCurrency(prev, code));
      handleHomeChange(code);
    });
    router.push({
      pathname: '/currency-select',
      params: home != null ? { mode: 'pick', purpose: 'home', current: home, home } : { mode: 'pick', purpose: 'home' },
    });
  }

  /** 期間の入力チェック。問題があればAlertを出してnullを返す（保存はしない） */
  function validateDates(): { started_at: string | null; ended_at: string | null } | null {
    const s = startDate.trim();
    const e = endDate.trim();
    if (s !== '' && !DATE_RE.test(s)) {
      Alert.alert(t('trip.form.alert.date.title'), t('trip.form.alert.startDate.format'), [{ text: t('common.ok') }]);
      return null;
    }
    if (e !== '' && !DATE_RE.test(e)) {
      Alert.alert(t('trip.form.alert.date.title'), t('trip.form.alert.endDate.format'), [{ text: t('common.ok') }]);
      return null;
    }
    if (e !== '' && s === '') {
      Alert.alert(t('trip.form.alert.startRequired.title'), t('trip.form.alert.startRequired.body'), [{ text: t('common.ok') }]);
      return null;
    }
    if (s !== '' && e !== '' && e < s) {
      Alert.alert(t('trip.form.alert.endBeforeStart.title'), t('trip.form.alert.endBeforeStart.body'), [{ text: t('common.ok') }]);
      return null;
    }
    return { started_at: s === '' ? null : s, ended_at: e === '' ? null : e };
  }

  /**
   * 旅行を作成する。`endCurrent`がtrueなら、無料版の「記録中の旅行は1件まで」シートで終了を確認した後の経路で、
   * 今の記録中の旅行を終了（アーカイブ）してから作成する（入力した内容はそのまま使う）。
   */
  async function handleCreate(endCurrent = false, rateConfirmed = false) {
    if (creatingRef.current) return; // 連打：2回目以降は何もしない
    if (fxc.isFetching()) return; // 参考レートの取得の途中は作らない
    const nm = name.trim();
    if (!nm) return;
    const cur = currency;
    if (!homeLoad.loaded || home == null) return;
    const domestic = isDomesticNewTrip(cur, home);
    // 取得した値で作るか（作る直前に、値の組と古さをもう一度見る）。`auto` の時は手入力の値を渡さない（INV-21）
    const taken = domestic ? null : fxc.take();
    if (taken?.kind === 'stop') return;
    const autoRate = taken?.kind === 'auto' ? taken.value : null;
    const r = domestic || autoRate !== null ? 0 : rateParse.ok ? rateParse.value : 0;
    if (!domestic && autoRate === null && r <= 0) return;
    if (!budgetOk) return;
    const bud = budgetInput.value;

    const dates = validateDates();
    if (dates == null) return;
    // 一覧が届く前で触っていなければ渡さない（保存の側が、全部の旅行から次の色を選ぶ）
    const colorToSave = pickedTripColor ?? (tripsLoaded ? tripColor : null);

    // レートが入力例と桁違いなら、作成の前に確認（G1b。公開フラグの後ろ。値は直さない・作成は止めない）。
    // 確認は手入力の時だけ（取得した値で作る時は r が 0 なので、確認は出ない）
    if (!rateConfirmed && !domestic) {
      const prompt = rateCheckPromptFor<CurrencyCode>({
        enabled: RATE_CHECK_ENABLED,
        value: r,
        local: cur,
        home,
        isKnownCurrency: isCurrencyCode,
        exampleFor: getRateInputExampleForHome,
      });
      if (prompt) {
        Alert.alert(
          t('rateCheck.title'),
          t('rateCheck.body', {
            value: localizeNumberText(String(r), deviceDecimalSeparator()),
            example: localizeNumberText(prompt.example, deviceDecimalSeparator()),
          }),
          [
            { text: t('rateCheck.fix'), style: 'cancel' },
            { text: t('rateCheck.saveAnyway'), onPress: () => { void handleCreate(endCurrent, true); } },
          ],
        );
        return;
      }
    }

    // 写真を読み込んでいる・位置を決めている間は作らない。作る間は選んだ写しを残す
    const release = cover.hold();
    if (release === null) return;
    creatingRef.current = true;
    setIsCreating(true);
    let left = false;
    // 保存失敗時に何も表示されない箇所があったため try/catch + Alert を追加（P0-08）。
    // 保存ロジック本体（createTrip/editTrip）は変更しない。
    try {
      const trip =
        autoRate === null
          ? endCurrent
            ? await endCurrentAndCreateTrip(nm, bud, cur, r, home, null, colorToSave)
            : await createTrip(nm, bud, cur, r, home, null, colorToSave)
          : endCurrent
            ? await endCurrentAndCreateTrip(nm, bud, cur, r, home, autoRate, colorToSave)
            : await createTrip(nm, bud, cur, r, home, autoRate, colorToSave);
      if (trip == null) {
        setShowTripLimitSheet(true);
        return;
      }

      // 選んだ色だけが書けなかった時（旅行は出来ている）
      if (pickedTripColor !== null && trip.color !== pickedTripColor) Alert.alert(t('trip.color.label'), t('trip.alert.saveFailed.title'), [{ text: t('common.ok') }]);

      // 表紙の写真は旅行が出来てから写す。書けなくても旅行の作成は止めない
      if (!(await cover.save(trip.id))) Alert.alert(t('trip.cover.label'), t('trip.alert.saveFailed.title'), [{ text: t('common.ok') }]);

      // 行く国・地域。空でも書く（使い回した id に、前の旅行の国を残さない）。待たない・失敗しても旅行の作成は止めない
      if (TRIP_REGIONS_ACTIVE) {
        void tripRegionsStore.save(trip.id, regions).then((saved) => {
          if (!saved && regions.length > 0) Alert.alert(t('tripRegions.saveFailed'), undefined, [{ text: t('common.ok') }]);
        });
      }

      // 利用者が選んだ基準通貨だけを、次の旅行の既定として保存する（既存の利用者の 'JPY' は保存しない）。保存の失敗は作成を止めない
      if (shouldPersistHome({ source: homeLoad.source, resolved: homeLoad.home, chosen: home })) {
        await saveHomeCurrency(home);
      }

      // 開始日 / 終了日 は既存 editTrip で設定（任意・スキーマ変更なし）
      if (dates.started_at != null || dates.ended_at != null) {
        await editTrip(trip.id, { started_at: dates.started_at, ended_at: dates.ended_at });
      }

      router.replace('/trip-created');
      left = true;
    } catch (err) {
      console.warn('[trip-create save error]', err);
      Alert.alert(
        t('trip.alert.saveFailed.title'),
        t('tripCreate.alert.saveFailed.body'),
        [{ text: t('common.ok') }],
      );
    } finally {
      release(left);
      creatingRef.current = false;
      setIsCreating(false);
    }
  }

  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* 旅行名 */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.name.label')}</ThemedText>
          <TextInput
            style={styles.input}
            value={name}
            accessibilityLabel={t('trip.form.name.label')}
            onChangeText={setName}
            placeholder={t('tripCreate.name.placeholder')}
            placeholderTextColor={color.faint2}
          />
        </View>

        <TripCoverField
          cover={cover}
          name={name}
          color={tripColor}
          currency={currency}
          home={home}
          startDate={startDate}
          endDate={endDate}
          disabled={isCreating}
        />

        <TripColorField value={tripColor} onChange={setPickedTripColor} disabled={isCreating} />
        <TripCoverHint cover={cover} />

        {/* 通貨 */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.currency.label')}</ThemedText>
          <View style={styles.chips}>
            {popularCodes.map((code) => {
              const selected = currency === code;
              return (
                <Pressable
                  key={code}
                  style={[styles.chip, styles.chipRow, selected && styles.chipSelected]}
                  onPress={() => handleCurrencyChange(code)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}>
                  <CurrencyFlagImage currency={code} size={14} outlined />
                  <ThemedText style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {code}
                  </ThemedText>
                </Pressable>
              );
            })}
            <Pressable style={[styles.chip, styles.chipRow]} onPress={openCurrencyPicker} accessibilityRole="button">
              <ThemedText style={styles.chipText}>{t('currency.picker.more')}</ThemedText>
            </Pressable>
          </View>
        </View>

        {/* 基準通貨（新しい利用者・保存した既定のある利用者だけ。既存の利用者で何も選んでいない時は出さない） */}
        {showHomeChooser && (
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('homeCurrency.label')}</ThemedText>
            <View style={styles.chips}>
              {home != null && (
                <View style={[styles.chip, styles.chipRow, styles.chipSelected]}>
                  <CurrencyFlagImage currency={home} size={14} outlined />
                  <ThemedText style={[styles.chipText, styles.chipTextSelected]}>{home}</ThemedText>
                </View>
              )}
              <Pressable style={[styles.chip, styles.chipRow]} onPress={openHomePicker} accessibilityRole="button">
                <ThemedText style={styles.chipText}>
                  {home != null ? t('homeCurrency.change') : t('homeCurrency.choose')}
                </ThemedText>
              </Pressable>
            </View>
            <ThemedText style={styles.hint}>{t('homeCurrency.create.note')}</ThemedText>
          </View>
        )}

        {/* 為替レート＋換算プレビュー */}
        {home != null && !isDomesticNew && (
          <View style={styles.field}>
            {/* 自動の値を選んでいる間は「（手入力）」の見出しにしない */}
            <ThemedText style={styles.label}>{t(autoInput === null ? 'trip.form.rate.label' : 'tripCreated.summary.rate')}</ThemedText>
            {autoInput === null && (
              <View style={styles.rateRow}>
                <ThemedText style={styles.ratePrefix}>1 {currency} =</ThemedText>
                <TextInput
                  style={styles.rateInput}
                  value={rate}
                  accessibilityLabel={t('trip.form.rate.label')}
                  onChangeText={setRate}
                  // 通貨ごとの桁感に合わせた入力例。実勢レートではないため「例」と明示する
                  placeholder={t('trip.form.rate.example', { example: localizeForInputField(getRateInputExampleForHome(currency, home), deviceDecimalSeparator()) })}
                  placeholderTextColor={color.faint2}
                  keyboardType="decimal-pad"
                />
                <ThemedText style={styles.rateSuffix}>{home === 'JPY' ? t('trip.form.rate.suffix.jpy') : home}</ThemedText>
              </View>
            )}
            {autoInput === null && <NumberInputError result={rateParse} text={rate} />}
            <View style={styles.preview}>
              <ThemedText style={styles.previewLabel}>{t('trip.form.preview.title')}</ThemedText>
              <ThemedText style={styles.previewValue}>
                {previewHome != null
                  ? `${joinSymbolAndAmount(CURRENCIES[currency], '10')} = ${formatHomeAmount(previewHome, home)}`
                  : t('tripCreate.preview.empty')}
              </ThemedText>
            </View>
            {fxc.picked !== null && (
              <View style={styles.fxCard}>
                {fxc.picked.lines.map((line, i) => (
                  <ThemedText key={`${line.key}:${i}`} style={styles.hint}>{fxLine(line)}</ThemedText>
                ))}
                <Pressable
                  onPress={fxc.chooseAuto}
                  accessibilityRole="button"
                  accessibilityState={{ selected: fxc.picked.useAuto }}
                  style={[styles.fxButton, fxc.picked.useAuto && styles.chipSelected]}>
                  <ThemedText style={[styles.fxButtonText, fxc.picked.useAuto && styles.chipTextSelected]}>{fxLine(fxc.picked.useLabel)}</ThemedText>
                </Pressable>
                <Pressable
                  onPress={fxc.chooseManual}
                  accessibilityRole="button"
                  accessibilityState={{ selected: !fxc.picked.useAuto }}
                  style={[styles.fxButton, !fxc.picked.useAuto && styles.chipSelected]}>
                  <ThemedText style={[styles.fxButtonText, !fxc.picked.useAuto && styles.chipTextSelected]}>{fxLine(fxc.picked.manualLabel)}</ThemedText>
                </Pressable>
              </View>
            )}
            {fxc.notice !== null && <ThemedText style={styles.hint}>{fxLine(fxc.notice)}</ThemedText>}
            {fxc.fetchButton !== null && (
              <Pressable
                onPress={() => { void fxc.requestRate(); }}
                disabled={!fxc.fetchButton.enabled || isCreating}
                accessibilityRole="button"
                style={[styles.fxButton, (!fxc.fetchButton.enabled || isCreating) && styles.fxButtonDisabled]}>
                <ThemedText style={styles.fxButtonText}>{fxLine(fxc.fetchButton.label)}</ThemedText>
              </Pressable>
            )}
            {fxc.consent !== null && (
              <>
                <ThemedText style={styles.hint}>{fxLine(fxc.consent.reason)}</ThemedText>
                <Pressable onPress={() => router.push('/fx-consent')} accessibilityRole="button" style={styles.fxButton}>
                  <ThemedText style={styles.fxButtonText}>{fxLine(fxc.consent.link)}</ThemedText>
                </Pressable>
              </>
            )}
          </View>
        )}

        {/* 買い物予算 */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.budget.label')}</ThemedText>
          <View style={styles.budgetRow}>
            {/* 基準通貨が未選択の時は記号を出さない（円の記号を黙って出さない） */}
            <ThemedText style={styles.budgetPrefix}>{home != null ? homeSymbol(home) : ''}</ThemedText>
            <TextInput
              style={styles.budgetInput}
              value={budget}
              accessibilityLabel={t('trip.form.budget.label')}
              onChangeText={setBudget}
              // 入力例は基準通貨が円の時だけ（今までどおり 60000）。円以外・未選択では出さない（円の桁の例を別の通貨に出さない）
              placeholder={home === 'JPY' ? '60000' : ''}
              placeholderTextColor={color.faint2}
              keyboardType="number-pad"
            />
          </View>
          <NumberInputError result={budgetParse} text={budget} integerOnly />
          <ThemedText style={styles.hint}>{t('tripCreate.hint.budget')}</ThemedText>
        </View>

        {TRIP_REGIONS_ACTIVE && <TripRegionsField codes={regions} currency={currency} loaded onChange={setRegions} />}

        {/* 期間（任意） */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.period.label')}</ThemedText>
          <View style={styles.dateRow}>
            <TextInput
              style={[styles.input, styles.dateInput]}
              value={startDate}
              accessibilityLabel={t('trip.form.startDate.placeholder')}
              onChangeText={setStartDate}
              placeholder={t('trip.form.startDate.placeholder')}
              placeholderTextColor={color.faint2}
              autoCapitalize="none"
            />
            <TextInput
              style={[styles.input, styles.dateInput]}
              value={endDate}
              accessibilityLabel={t('trip.form.endDate.placeholder')}
              onChangeText={setEndDate}
              placeholder={t('trip.form.endDate.placeholder')}
              placeholderTextColor={color.faint2}
              autoCapitalize="none"
            />
          </View>
          {endDate.trim() !== '' && (
            <Pressable onPress={() => setEndDate('')} accessibilityRole="button" style={styles.clearDateBtn} hitSlop={{ top: 4, bottom: 16 }}>
              <ThemedText style={styles.clearDateText}>{t('trip.form.endDate.clear')}</ThemedText>
            </Pressable>
          )}
          <ThemedText style={styles.hint}>{t('tripCreate.hint.endDate')}</ThemedText>
        </View>
      </ScrollView>

      {/* 固定フッター */}
      <View style={styles.footer}>
        <Pressable
          onPress={() => { void handleCreate(); }}
          accessibilityRole="button"
          disabled={!canCreate || isCreating || fxc.busy}
          style={({ pressed }) => [
            styles.createBtn,
            (!canCreate || isCreating) && styles.createBtnDisabled,
            pressed && canCreate && !isCreating && styles.pressed,
          ]}>
          <ThemedText style={[styles.createBtnText, (!canCreate || isCreating) && styles.createBtnTextDisabled]}>
            {isCreating ? t('tripCreate.button.creating') : t('tripCreate.button.create')}
          </ThemedText>
        </Pressable>
        {homeLoad.loaded && !canCreate && (
          <ThemedText style={styles.footerHint}>
            {/* 読めない入力がある時は「未入力」と言わない（ui 審査 S2） */}
            {homeLoad.loaded && home == null
              ? t('homeCurrency.create.hint.choose')
              : (!isDomesticNew && autoInput === null && hasNumberInputError(rateParse)) || hasNumberInputError(budgetParse)
                ? t('form.checkInput')
                : t('tripCreate.footer.missing')}
          </ThemedText>
        )}
      </View>
      </KeyboardAvoidingView>

      <TripLimitSheet
        visible={showTripLimitSheet}
        onClose={() => setShowTripLimitSheet(false)}
        onUpgrade={() => { setShowTripLimitSheet(false); router.push('/pro'); }}
        currentTripName={activeTrip?.name}
        onEndCurrent={() => { setShowTripLimitSheet(false); void handleCreate(true, true); }}
        endCurrentLabel={t('tripCreate.limit.endCurrent')}
        confirmEndLabel={t('tripCreate.limit.confirmEnd')}
      />
      <TripCoverBusy cover={cover} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  flex: { flex: 1 },
  scroll: {
    padding: 18,
    paddingBottom: 40,
    gap: 18,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: color.body },
  input: {
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    color: color.text,
    backgroundColor: color.card,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    backgroundColor: color.card,
  },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipSelected: { borderColor: color.primary, backgroundColor: color.primarySoft },
  chipText: { fontSize: 13, fontWeight: '600', color: color.body },
  chipTextSelected: { color: color.primaryDark, fontWeight: '700' },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    backgroundColor: color.card,
  },
  ratePrefix: { fontSize: 15, fontWeight: '600', color: color.body },
  rateInput: { flex: 1, fontSize: 18, fontWeight: '700', color: color.text, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  rateSuffix: { fontSize: 15, fontWeight: '600', color: color.body },
  preview: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 4,
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: color.primarySoft,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  previewLabel: { fontSize: 12.5, fontWeight: '700', color: color.primaryDark },
  previewValue: { marginLeft: 'auto', fontSize: 14, lineHeight: 19, fontWeight: '700', color: color.primaryDark, fontVariant: ['tabular-nums'] },
  fxCard: { gap: 8 },
  fxButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    backgroundColor: color.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fxButtonDisabled: { opacity: 0.5 },
  fxButtonText: { fontSize: 13, fontWeight: '700', color: color.primaryDark, textAlign: 'center' },
  budgetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    backgroundColor: color.card,
  },
  budgetPrefix: { fontSize: 18, fontWeight: '700', color: color.body },
  budgetInput: { flex: 1, fontSize: 16, fontWeight: '600', color: color.text, paddingVertical: 13, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12, fontWeight: '500', color: color.muted },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateInput: { flex: 1, fontSize: 13 },
  clearDateBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  clearDateText: { fontSize: 12.5, fontWeight: '600', color: color.primaryDark },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line2,
    backgroundColor: color.card,
    gap: 6,
  },
  createBtn: {
    minHeight: 52,
    borderRadius: radius.button,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.cta,
  },
  createBtnDisabled: { backgroundColor: '#EEF1F0', shadowOpacity: 0, elevation: 0 },
  createBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  createBtnTextDisabled: { color: '#A6AEAB' },
  footerHint: { fontSize: 12, fontWeight: '500', color: color.muted, textAlign: 'center' },
  pressed: { opacity: 0.85 },
});
