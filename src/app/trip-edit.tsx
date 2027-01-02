import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { CurrencyFlagImage } from '@/components/domain';
import { TripColorField } from '@/components/domain/TripColorField';
import { TripCoverBusy, TripCoverField, TripCoverHint } from '@/components/domain/TripCoverField';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import { TripRegionsField } from '@/components/domain/TripRegionsField';
import { useTripDelete } from '@/components/trip-delete';
import { useDeletedTripsStore } from '@/stores/deleted-trips-store';
import { tripColorOf, type TripColorId } from '@/config/trip-colors';
import type { CurrencyCode } from '@/constants/currencies';
import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';
import { getRateInputExampleForHome, isCurrencyCode } from '@/constants/currencies';
import { popularCurrencyCodes, pushRecentCurrency, requestCurrencyPick, tryBeginPick } from '@/lib/currency-picker-core';
import { getRecentCurrencies } from '@/lib/currency-recent';
import { useAllHistory } from '@/hooks/use-all-history';
import { useAnnounce } from '@/hooks/use-announce';
import { useFxTripScreen } from '@/hooks/use-fx-trip-screen';
import { useIsPro } from '@/hooks/use-purchases';
import { useRates } from '@/hooks/use-rates';
import { useTripHomeChange } from '@/hooks/use-trip-home-change';
import { useTrips } from '@/hooks/use-trips';
import { useTripRegions } from '@/hooks/use-trip-regions';
import { useTripCoverDraft } from '@/hooks/use-trip-cover-draft';
import type { RegionCode } from '@/lib/trip-regions-core';
import { TRIP_REGIONS_ACTIVE } from '@/lib/trip-regions-flag';
import { tripRegionsStore } from '@/lib/trip-regions-preferences';
import { color, radius, shadow } from '@/theme/tokens';
import { homeSymbol } from '@/utils/format';
import { tripHomeCurrency } from '@/utils/home-currency-core';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { formatNumberForInput, localizeForInputField, localizeNumberText, parseEditBudgetText, parseNumberInput } from '@/utils/decimal-input';
import { rateCheckPromptFor, shouldCheckRate } from '@/utils/rate-check-core';
import { NumberInputError } from '@/components/number-input-error';
import { initialRateDrafts, rateTextOnCurrencyChange, type RateDrafts } from '@/utils/trip-rate-input-core';
import { useT } from '@/i18n';
import { fxTextToString } from '@/i18n/fx-text';
import { buildTripEditFields, canSaveTripEdit, describeEditOutcome, FX_KEYS, isAutoTrip } from '@/lib/fx/fx-screen-core';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 保存の前の「このレートで合っていますか」の確認（GX-18 G1b）は、多言語の公開フラグの後ろ。偽（今の本番）の間は確認を出さず、
 * 保存の流れは今までと同じ。確認は値を直さない・保存を止めない（「このまま保存」で今までどおり保存する）
 */
const RATE_CHECK_ENABLED = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;

export default function TripEditScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id != null ? parseInt(params.id, 10) : NaN;
  const { tripMap, reload, totalsByTrip, loaded: historyLoaded } = useAllHistory();
  const { activeTrip, editTrip, switchTrip, removeTrip, restoreTrip, isReadOnlyTrip, switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency, changeTripHomeCurrency, setTripColor } = useTrips();
  const isPro = useIsPro();
  const { saveRate } = useRates();
  const t = useT();

  const trip = tripMap.get(id);
  const cover = useTripCoverDraft(trip);
  // 為替の入口（W-10b）。入口を出せない間（無料版・出所が無い Build・Web の本番）は何も読まず・通信せず、手動・国内の旅行の画面は今までと同じ。
  // 自動の旅行は、その間もレートの欄を出し、手で入れたら手動へ切り替えて書く（PX-05・設計 :608）
  const fxManualRate = trip?.manual_rate;
  const fxs = useFxTripScreen({
    trip: trip ?? null,
    activeTripId: activeTrip?.id ?? null,
    manualRate: fxManualRate,
    ops: { switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency },
  });
  const fxLine = (text: Parameters<typeof fxTextToString>[1]) => fxTextToString(t, text, deviceDecimalSeparator());

  const [name, setName] = useState('');
  // 旅行の色：選ぶまでは保存済みを出す。書くのは「保存」の時だけ
  const [pickedTripColor, setPickedTripColor] = useState<TripColorId | null>(null);
  /** この画面で書けた色。保存の途中で画面に残った後、読み直す前の旅行の色と比べないため */
  const writtenTripColorRef = useRef<TripColorId | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [rate, setRate] = useState('');
  const [budget, setBudget] = useState('');
  // 入口が出せない間に開いた画面は、後で出せるようになっても（購入の状態を確かめ終えた）レートの欄を残す（打った値を黙って落とさない）
  const [openedClosed] = useState(() => !fxs.enabled);
  // 開いた時に欄へ入れた予算の文字列。同じ間は D16 を掛けず、保存済みの値をそのまま保存し直せる
  const [savedInitialBudget, setInitialBudget] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [makeActive, setMakeActive] = useState(false);
  // 行く国・地域。触るまでは保存済みを出し、触った時だけ書く（読み込み中・読めない時の空で上書きしない）
  const storedRegions = useTripRegions(Number.isNaN(id) ? null : id, TRIP_REGIONS_ACTIVE);
  const [pickedRegions, setPickedRegions] = useState<RegionCode[] | null>(null);
  // 無料版で再開・切替がブロックされた時のPro案内（trip-create.tsxと同じシートを再利用）
  const [showTripLimitSheet, setShowTripLimitSheet] = useState(false);
  // この画面で旅行を終了した直後（戻る途中）。終了で閲覧のみになった旅行の案内を一瞬出さない
  const [isLeaving, setIsLeaving] = useState(false);
  // 旅行の完全削除（赤い行・確認・覆い）。消している間と消した後は、下の「見つかりません」「閲覧のみ」に切り替えない（覆いが消える）
  const tripDelete = useTripDelete({ reload });
  // 完全に削除した旅行（読み直しの前は `tripMap` に残る）。保存・終了・再開・もう一度の削除をさせない
  const isDeleted = useDeletedTripsStore((s) => s.ids.has(id));
  const deletedNow = () => useDeletedTripsStore.getState().ids.has(id);
  const initedRef = useRef<number | null>(null);
  // 初期値を入れ終えた旅行（描画で読む用。ref は描画中に読めない）：入れ終えるまで、選び中の通貨でなく保存済みの通貨を出す（W-10b2・小-5）
  const [initedTripId, setInitedTripId] = useState<number | null>(null);
  const origCurrencyRef = useRef<CurrencyCode>('USD');
  // 開いた時に欄へ入れたレートの文字列。同じ間（と通貨が同じ間）は保存済みのレートなので、桁違いの確認（G1b）は出さない
  const initialRateTextRef = useRef('');
  // 通貨ごとのレートの入力欄（通貨を切り替えても前の通貨の数値を新しい通貨のレートとして残さない・2026-12-02）
  const rateDraftsRef = useRef<RateDrafts>({});
  // 最近使った通貨（kv の `currency_recent_v1`）と「他の通貨」の受け取り口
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

  useEffect(() => {
    if (trip && initedRef.current !== trip.id) {
      initedRef.current = trip.id;
      setInitedTripId(trip.id);
      setName(trip.name);
      setCurrency(trip.base_currency);
      origCurrencyRef.current = trip.base_currency;
      // 初期値は端末の小数点で書く（読み戻すと同じ値。小数点が分からない間は今の String と同じ文字列）
      const savedRateText = formatNumberForInput(trip.manual_rate, deviceDecimalSeparator());
      setRate(savedRateText);
      initialRateTextRef.current = savedRateText;
      rateDraftsRef.current = initialRateDrafts(trip.base_currency, savedRateText);
      const savedBudgetText = formatNumberForInput(trip.budget_jpy, deviceDecimalSeparator());
      setBudget(savedBudgetText);
      setInitialBudget(savedBudgetText);
      setStartDate(trip.started_at ?? '');
      setEndDate(trip.ended_at ?? '');
      setMakeActive(trip.is_active === 1);
    }
  }, [trip]);

  // 基準通貨の変更（C2・設計書 §3-3）。記録（候補を含む）が 0 件の旅行だけ。選んだだけでは書かない（保存で書く）
  const homeChange = useTripHomeChange({
    trip: trip ?? null,
    savedHome: trip == null ? 'JPY' : tripHomeCurrency(trip),
    autoTrip: trip != null && isAutoTrip(trip),
    currency,
    rate,
    budget,
    setRate,
    setBudget,
    draftsRef: rateDraftsRef,
    // 旅行の保存済みの値（今の基準通貨の単位）の欄の文字列。書けた後に写しへ戻せない時に使う
    saved: {
      rate: fxManualRate == null ? '' : formatNumberForInput(fxManualRate, deviceDecimalSeparator()),
      budget: trip == null ? '' : formatNumberForInput(trip.budget_jpy, deviceDecimalSeparator()),
    },
    storedValueForHome: fxs.storedValueForHome,
  });
  // 保存の 2 度押しを止める（基準通貨を書いて欄を確定した後の押下で、旅行の保存と「戻る」が 2 回にならない）
  const savingRef = useRef(false);
  // 自動の値が使えず手入力の欄に替わった事（保存の直前に使えなくなった時を含む）を読み上げる
  useAnnounce(homeChange.manualNeeded ? t('tripEdit.home.manualNeeded') : null);

  if (!trip || (isDeleted && !tripDelete.leaving)) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>{t('tripEdit.notFound')}</ThemedText>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.missingBtn}>
          <ThemedText style={styles.missingBtnText}>{t('common.back')}</ThemedText>
        </Pressable>
        {/* 消した直後の読み直しで旅行が先に無くなっても、離れるまで覆う */}
        {tripDelete.overlay}
      </View>
    );
  }

  // 無料版で記録対象以外の旅行（終了済み・Proで記録していた他の旅行）は、旅行の編集・再開はさせず記録一覧へ案内する
  // （保存済みの記録の編集は記録一覧から行える）
  if (isReadOnlyTrip(trip.id) && !isLeaving && !tripDelete.leaving) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>{t('tripEdit.readOnly.title')}</ThemedText>
        <ThemedText style={styles.readOnlyBody}>{t('tripEdit.readOnly.body')}</ThemedText>
        <Pressable
          onPress={() => router.replace({ pathname: '/trip-records', params: { id: String(trip.id) } })}
          accessibilityRole="button"
          style={styles.missingBtn}>
          <ThemedText style={styles.missingBtnText}>{t('tripEdit.readOnly.viewRecords')}</ThemedText>
        </Pressable>
      </View>
    );
  }

  // 国内（現地通貨＝基準通貨）。基準通貨は旅行の `target_currency`（記録がある旅行では変えない・H-GX03）。
  // 基準通貨が円の旅行では旧い「現地通貨が円か」の判定と同じ値（GX-06 旧い国内判定の置き換え）
  const savedHome = tripHomeCurrency(trip);
  // 基準通貨を選び直している間は、この画面の金額の単位は新しい基準通貨
  const homeCurrency = homeChange.picked ?? savedHome;
  const savedTripColor = tripColorOf(trip);
  const homeChanged = homeChange.picked !== null;
  const recordCounts = totalsByTrip?.get(trip.id);
  // 件数を読み終えていない間は、変えられない側に倒す
  const records = !historyLoaded ? 'unknown' : recordCounts && recordCounts.candidateCount + recordCounts.purchasedCount > 0 ? 'has' : 'none';
  const isJpy = currency === homeCurrency;
  // 保存の道は旅行の行だけで決める。`autoSummary`（自動の値の1行を出し、レートの欄を出さない）は入口が出せる時だけ
  const autoTrip = isAutoTrip(trip);
  const autoSummary = fxs.editPlan.auto && !openedClosed && !homeChanged;
  // 基準通貨を変えても自動のまま書く時は、値の説明を出してレートの欄を出さない
  const autoKeep = homeChanged && !isJpy && homeChange.autoLines !== null;
  const autoPending = homeChanged && !isJpy && homeChange.autoPending;
  // 入力の全体を検査して読む（H-GX10：曖昧・不正な入力は保存しない。欄の下に理由を出す）
  const decimalSeparator = deviceDecimalSeparator();
  const rateParse = parseNumberInput(rate, { kind: 'rate', decimalSeparator });
  // 基準通貨を選び直した時は、保存済みの文字と同じでも新しい入力として読む（単位が違う）
  const initialBudget = homeChanged ? '' : savedInitialBudget;
  const budgetInput = parseEditBudgetText(budget, initialBudget, decimalSeparator);
  const budgetParse = budgetInput.parsed;
  // 予算は空欄なら 0（今までどおり）。読めない入力の時は作成・保存できない（黙って 0 や途中の値にしない）
  const budgetOk = budgetInput.ok;
  // 自動の旅行でレートの欄を出している時（入口が出せない）：欄を開いた時のまま空にしておけば、レートには触らない。現地通貨を変える時は要る
  const openedRateText = formatNumberForInput(fxManualRate ?? 0, decimalSeparator);
  const currencyChanged = currency !== trip.base_currency;
  const autoInput = autoTrip && !autoSummary && !autoKeep && !isJpy;
  const validRate = rateParse.ok && rateParse.value > 0;
  const autoRateUntouched = rate.trim() === '' && openedRateText === '' && !currencyChanged;
  // 手で入れた値を書くか（開いた時の文字のままなら書かない＝自動に手入力の値が入った行も、触らなければそのまま）
  const manualEntry = autoInput && validRate && (homeChanged || currencyChanged || rate !== openedRateText);
  // 自動の旅行はレートの条件を外す（名前・予算だけ）。手動は今までと同じ
  // 基準通貨を変える時：現地通貨は同時に変えない（組の食い違いを作らない）・前の単位の予算があれば入れ直すまで保存しない
  const budgetMissing = homeChange.budgetRequired && budget.trim() === '';
  const canSave = homeChanged
    ? !currencyChanged && !autoPending && canSaveTripEdit({ auto: autoKeep, name, budgetOk: budgetOk && !budgetMissing, domestic: isJpy, rateOk: validRate })
    : canSaveTripEdit({ auto: autoTrip && !autoInput, name, budgetOk, domestic: isJpy, rateOk: validRate || (autoInput && autoRateUntouched) });
  const isAlreadyActive = activeTrip?.id === trip.id;
  // 「よく使う通貨」：既存の7通貨が今の順で先頭、その後ろに選んでいる通貨・この旅行の通貨・最近使った通貨のうち7通貨に無いもの
  const popularCodes = popularCurrencyCodes({
    selected: currency,
    pinned: [trip.base_currency, trip.target_currency, activeTrip?.base_currency],
    recent: recentCurrencies,
  });

  /** 通貨の切り替え：前の通貨の入力を覚え、切り替え先の通貨の入力（無ければ空欄＝入力例）を出す。DB へは書かない */
  function handleCurrencyChange(code: CurrencyCode) {
    const next = rateTextOnCurrencyChange({ drafts: rateDraftsRef.current, from: currency, to: code, currentText: rate });
    rateDraftsRef.current = next.drafts;
    setCurrency(code);
    setRate(next.text);
  }

  /** 「他の通貨」：検索つきの通貨の選択の画面を開き、選んだ通貨をこの画面の通貨にする（全体の設定の通貨は変えない・DB へは保存で書く） */
  function openCurrencyPicker() {
    // 保存の間は開かない：保存の後の「戻る」が、この画面でなく通貨の画面を閉じる
    if (savingRef.current) return;
    if (!tryBeginPick(pickerOpenRef)) return;
    cancelPickRef.current?.();
    cancelPickRef.current = requestCurrencyPick((code) => {
      setRecentCurrencies((prev) => pushRecentCurrency(prev, code));
      handleCurrencyChange(code);
    });
    // 「（国内）」を付ける通貨は、この旅行の基準通貨（円の旅行は今までと同じ JPY）
    router.push({ pathname: '/currency-select', params: { mode: 'pick', current: currency, home: homeCurrency } });
  }

  /** 基準通貨を選ぶ画面（N10）を開く。選んだ通貨はこの旅行の保存で書く（設定の既定は変えない） */
  function openHomePicker() {
    if (savingRef.current) return;
    if (!tryBeginPick(pickerOpenRef)) return;
    cancelPickRef.current?.();
    cancelPickRef.current = requestCurrencyPick((code) => {
      setRecentCurrencies((prev) => pushRecentCurrency(prev, code));
      homeChange.pick(code);
    });
    router.push({ pathname: '/currency-select', params: { mode: 'pick', purpose: 'home', scope: 'trip', current: homeCurrency, home: homeCurrency } });
  }

  /** 旅行の行を読み直す。読めなければ false（画面は今の表示のまま） */
  async function reloadTrip(): Promise<boolean> {
    try {
      await reload();
      return true;
    } catch (err) {
      console.warn('[trip-edit reload error]', err);
      return false;
    }
  }

  /** 使用中の自動の旅行の基準通貨を書いた後：前の組の確認待ちを捨て、保存済みの値で組み直す（通信しない） */
  async function refreshAfterHomeWrite(): Promise<void> {
    if (autoTrip && activeTrip?.id === id) await fxs.refreshAfterPairChange();
  }

  /**
   * 基準通貨・レート・予算を 1 文で書く（名前・期間より先。断られたら何も書かない）。書けたら true。
   * 書けた後は、欄の数字をそのまま保存済みの値として扱う
   */
  async function writeHomeCurrency(rateToWrite: number, budgetToWrite: number): Promise<boolean> {
    const taken = isJpy ? null : homeChange.take();
    if (taken?.kind === 'stop') return false;
    const autoRate = taken?.kind === 'auto' ? taken.value : null;
    let outcome: Awaited<ReturnType<typeof changeTripHomeCurrency>>;
    try {
      outcome = await changeTripHomeCurrency(id, { target_currency: homeCurrency, manual_rate: rateToWrite, budget_jpy: budgetToWrite, autoRate });
    } catch (err) {
      // 書いた後の読み直しで投げた場合もあるので、「何も保存していない」とは言い切らない。
      // 選んだ通貨と欄は残す（前の単位の数字へ戻さない。もう一度保存しても同じ値の 1 文になる）
      console.warn('[trip-edit home currency error]', err);
      await reloadTrip();
      // 書けた後に投げた形では、使用中の旅行の store が前の行のまま。空の更新は何も書かずに行を読み直して store へ入れる
      try {
        await editTrip(id, {});
        await refreshAfterHomeWrite();
      } catch (readErr) {
        console.warn('[trip-edit store reload error]', readErr);
      }
      Alert.alert(t('tripEdit.home.unconfirmed'), undefined, [{ text: t('common.ok') }]);
      return false;
    }
    if (!outcome.changed) {
      if (outcome.reason === 'has_records') homeChange.revert();
      await reloadTrip();
      const key = outcome.reason === 'has_records' ? 'tripEdit.home.refused.hasRecords' : outcome.reason === 'not_found' ? 'tripEdit.home.refused.notFound' : 'tripEdit.home.refused.other';
      Alert.alert(t(key), undefined, [{ text: t('common.ok') }]);
      return false;
    }
    setInitialBudget(budget);
    initialRateTextRef.current = rate;
    if (await reloadTrip()) homeChange.commit();
    await refreshAfterHomeWrite();
    return true;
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

  async function doSave(rateConfirmed = false) {
    // 開いたままの確認（通貨の変更・レート）の後から押された時
    if (deletedNow()) return;
    const nm = name.trim();
    if (!nm) return;
    const cur = currency;
    const r = cur === homeCurrency || autoKeep ? 0 : rateParse.ok ? rateParse.value : 0;
    if ((!autoTrip || homeChanged) && !autoKeep && cur !== homeCurrency && r <= 0) return;
    if (!budgetOk) return;
    const bud = budgetInput.value;
    const dates = validateDates();
    if (dates == null) return;

    // レートを触った時（開いた時の文字列・通貨から変えた時）だけ、入力例と桁違いなら保存の前に確認（G1b。公開フラグの後ろ。値は直さない・保存は止めない）
    if ((!autoTrip || manualEntry) && !rateConfirmed && cur !== homeCurrency && (homeChanged || shouldCheckRate({ rateText: rate, openedRateText: initialRateTextRef.current, currency: cur, openedCurrency: origCurrencyRef.current }))) {
      const prompt = rateCheckPromptFor<CurrencyCode>({
        enabled: RATE_CHECK_ENABLED,
        value: r,
        local: cur,
        home: homeCurrency,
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
            { text: t('rateCheck.saveAnyway'), onPress: () => { void doSave(true); } },
          ],
        );
        return;
      }
    }

    // 保存失敗時に何も表示されない箇所があったため try/catch + Alert を追加（P0-08）。
    // 予備のレート表（saveRate）は、旅行の保存が通った後にだけ書く（基準通貨が円の時だけ：GX-06）。
    if (savingRef.current) return;
    // 写真を読み込んでいる・位置を決めている間は保存しない。保存の間は選んだ写しを残す
    const release = cover.hold();
    if (release === null) return;
    savingRef.current = true;
    // 画面を離れた（`router.back()`）後は、押せるようにしない
    let left = false;
    // 基準通貨を書いた後に失敗した時は、「保存できませんでした」と言い切らない
    let homeWritten = false;
    try {
      if (homeChanged) {
        homeWritten = await writeHomeCurrency(r, bud);
        if (!homeWritten) return;
      }
      // 自動の旅行は name・budget_jpy・started_at・ended_at だけ送る（manual_rate・base_currency を送ると auto_trip_rate_locked）。手動の旅行は今までの6列
      const outcome = await editTrip(
        id,
        buildTripEditFields({ auto: homeChanged ? autoKeep : autoTrip, name: nm, budget: bud, currency: cur, manualRate: r, startedAt: dates.started_at, endedAt: dates.ended_at }),
      );
      // 保存の結果は、どの旅行でも見る（書けていないのに前の画面へ戻らない）
      const edited = describeEditOutcome(outcome);
      if (edited.noticeKey !== null) {
        if (homeWritten) Alert.alert(t('tripEdit.home.partial'), undefined, [{ text: t('common.ok') }]);
        else Alert.alert(t('trip.alert.saveFailed.title'), fxLine({ key: edited.noticeKey }), [{ text: t('common.ok') }]);
        return;
      }
      // 色は旅行の行のすぐ後に書く：この後のレートの失敗は「名前・予算・期間などの変更は保存しました」と知らせるので、色だけ残さない
      let colorFailed = false;
      if (pickedTripColor !== null && pickedTripColor !== (writtenTripColorRef.current ?? trip?.color)) {
        try {
          colorFailed = !(await setTripColor(id, pickedTripColor));
          if (!colorFailed) writtenTripColorRef.current = pickedTripColor;
        } catch (err) {
          colorFailed = true;
          console.warn('[trip-edit color error]', err);
        }
      }
      const coverFailed = !(await cover.save(id));
      // 旅行の行は保存できた。行く国・地域は待たない・失敗しても止めない
      if (TRIP_REGIONS_ACTIVE && pickedRegions !== null) {
        void tripRegionsStore.save(id, pickedRegions).then((saved) => {
          // 選んだ国も保存済みの国も無ければ、失われる物が無いので知らせない。保存済みの国を読めていない時は知らせる（壊れた入れ物は、空の保存では作り直さない）
          if (!saved && (pickedRegions.length > 0 || storedRegions.codes.length > 0 || storedRegions.failed)) Alert.alert(t('tripRegions.saveFailed'), undefined, [{ text: t('common.ok') }]);
        });
      }
      if (autoTrip && !homeChanged) {
        // L を変えた時：自動の値を消して L を変え、保存済みの値から組み直す（古い L の値を新しい L に使わない）
        if (cur !== origCurrencyRef.current) {
          const local = await fxs.changeLocal(cur, makeActive && activeTrip?.id !== id);
          if (!local.changed) {
            // 名前・予算・期間は保存済み：L の変更だけが書けなかった（「保存できませんでした」と言い切らず、実態の文だけを出す：W-10b2・小-12）
            if (local.notice === null) Alert.alert(t('trip.alert.saveFailed.title'), t('tripEdit.alert.saveFailed.body'), [{ text: t('common.ok') }]);
            else Alert.alert(fxLine(local.notice), undefined, [{ text: t('common.ok') }]);
            return;
          }
          // 手で入れた値をこの後で書く時は、「保存してあるレートから入れ直します」を出さない
          if (local.notice !== null && !manualEntry) Alert.alert(t('tripEdit.alert.currencyChange.title'), fxLine(local.notice), [{ text: t('common.ok') }]);
        }
        if (manualEntry) {
          // 手で入れた値は、手動へ切り替えて書く（L を変える時は、変えた後）
          const switched = await fxs.switchToManual(r);
          if (switched.notice !== null) {
            // 旅行の内容は保存済み：レートだけが書けなかった（「保存できませんでした」と言い切らず、実態の文だけを出す。L の変更の失敗と同じ形）
            Alert.alert(fxLine({ key: FX_KEYS.editRateNotApplied }), undefined, [{ text: t('common.ok') }]);
            return;
          }
        }
      }
      // 予備のレート表（1単位あたりの円）は基準通貨が円の旅行の時だけ書く（設計書 §6・S1）
      if ((!autoTrip || manualEntry) && homeCurrency === 'JPY' && cur !== homeCurrency && r > 0) await saveRate(cur, r);
      // 色だけの失敗として知らせ、残り（切り替え・戻る）は続ける
      if (colorFailed) Alert.alert(t('trip.color.label'), t('trip.alert.saveFailed.title'), [{ text: t('common.ok') }]);
      if (coverFailed) Alert.alert(t('trip.cover.label'), t('trip.alert.saveFailed.title'), [{ text: t('common.ok') }]);
      if (makeActive && activeTrip?.id !== id) {
        const result = await switchTrip(id);
        if (result.blocked) {
          // 旅行の内容は保存済み。切替だけ無料版の上限で止まったので、案内を出して画面に留まる
          setShowTripLimitSheet(true);
          return;
        }
        // 使用中の旅行が変わった：保存済みの値で組み直す（通信しない。入口を出せない間は何もしない）
        void fxs.refreshStored();
      }
      // 戻る先が無い開き方（直リンク・Web の再読み込み）では、旅行の一覧へ移る
      if (router.canGoBack()) router.back();
      else router.replace('/trip');
      left = true;
    } catch (err) {
      console.warn('[trip-edit save error]', err);
      if (homeWritten) Alert.alert(t('tripEdit.home.partial'), undefined, [{ text: t('common.ok') }]);
      else
        Alert.alert(
          t('trip.alert.saveFailed.title'),
          t('tripEdit.alert.saveFailed.body'),
          [{ text: t('common.ok') }],
        );
    } finally {
      release(left);
      if (!left) savingRef.current = false;
    }
  }

  function handleSave() {
    if (!canSave) return;
    if (currency !== origCurrencyRef.current) {
      Alert.alert(
        t('tripEdit.alert.currencyChange.title'),
        autoSummary && fxs.editPlan.summary !== null ? fxLine({ key: FX_KEYS.editLocalChangeConfirm }) : t('tripEdit.alert.currencyChange.body'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('tripEdit.alert.currencyChange.confirm'), onPress: () => { void doSave(); } },
        ],
      );
    } else {
      void doSave();
    }
  }

  function handleArchive() {
    Alert.alert(
      t('tripEdit.alert.archive.title', { name: trip!.name }),
      isPro
        ? t('tripEdit.alert.archive.body.pro')
        : t('tripEdit.alert.archive.body.free'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('tripEdit.alert.archive.confirm'),
          style: 'destructive',
          onPress: async () => {
            if (deletedNow()) return;
            try {
              setIsLeaving(true);
              await removeTrip(id);
              router.back();
            } catch (err) {
              setIsLeaving(false);
              console.warn('[trip-edit archive error]', err);
              Alert.alert(t('tripEdit.alert.archive.failed.title'), t('tripEdit.alert.tryAgain'), [{ text: t('common.ok') }]);
            }
          },
        },
      ],
    );
  }

  function handleRestore() {
    Alert.alert(
      t('tripEdit.alert.restore.title'),
      t('tripEdit.alert.restore.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('tripEdit.alert.restore.confirm'),
          onPress: async () => {
            if (deletedNow()) return;
            try {
              const result = await restoreTrip(id);
              if (result.blocked) {
                // DBは変更されていない。無料版は終了した旅行を再開できないので、アーカイブ済みのままPro導線を案内する
                setShowTripLimitSheet(true);
                return;
              }
              router.back();
            } catch (err) {
              console.warn('[trip-edit restore error]', err);
              Alert.alert(t('tripEdit.alert.restore.failed.title'), t('tripEdit.alert.tryAgain'), [{ text: t('common.ok') }]);
            }
          },
        },
      ],
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView {...tripDelete.behind} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.name.label')}</ThemedText>
          <TextInput style={styles.input} value={name} onChangeText={setName} accessibilityLabel={t('trip.form.name.label')} placeholder={t('trip.form.name.label')} placeholderTextColor={color.faint2} />
        </View>

        <TripCoverField
          cover={cover}
          name={initedTripId === trip.id ? name : trip.name}
          color={pickedTripColor ?? savedTripColor}
          currency={initedTripId === trip.id ? currency : trip.base_currency}
          home={homeCurrency}
          startDate={initedTripId === trip.id ? startDate : (trip.started_at ?? '')}
          endDate={initedTripId === trip.id ? endDate : (trip.ended_at ?? '')}
          saved={{ start: trip.started_at, end: trip.ended_at }}
        />

        <TripColorField value={pickedTripColor ?? savedTripColor} onChange={setPickedTripColor} />
        <TripCoverHint cover={cover} />

        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.currency.label')}</ThemedText>
          <View style={styles.chips}>
            {popularCodes.map((code) => {
              const selected = currency === code;
              return (
                <Pressable key={code} style={[styles.chip, styles.chipRow, selected && styles.chipSelected]} onPress={() => handleCurrencyChange(code)} accessibilityRole="button" accessibilityState={{ selected }}>
                  <CurrencyFlagImage currency={code} size={14} outlined />
                  <ThemedText style={[styles.chipText, selected && styles.chipTextSelected]}>{code}</ThemedText>
                </Pressable>
              );
            })}
            <Pressable style={[styles.chip, styles.chipRow]} onPress={openCurrencyPicker} accessibilityRole="button">
              <ThemedText style={styles.chipText}>{t('currency.picker.more')}</ThemedText>
            </Pressable>
          </View>
        </View>

        {homeChange.visible && (
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('homeCurrency.label')}</ThemedText>
            <View style={styles.chips}>
              <View style={[styles.chip, styles.chipRow, styles.chipSelected]}>
                <CurrencyFlagImage currency={homeCurrency} size={14} outlined />
                <ThemedText style={[styles.chipText, styles.chipTextSelected]}>{homeCurrency}</ThemedText>
              </View>
              {records === 'none' && (
                <Pressable style={[styles.chip, styles.chipRow]} onPress={openHomePicker} accessibilityRole="button">
                  <ThemedText style={styles.chipText}>{t('homeCurrency.change')}</ThemedText>
                </Pressable>
              )}
            </View>
            {records === 'has' && <ThemedText style={styles.dateHint}>{t('tripEdit.home.hasRecords')}</ThemedText>}
            {records === 'unknown' && <ThemedText style={styles.dateHint}>{t('tripEdit.home.unknownRecords')}</ThemedText>}
            {/* レートを聞かない時（自動のまま・国内になる）は、予算だけを言う */}
            {homeChanged && <ThemedText style={styles.dateHint}>{t(isJpy || autoKeep ? 'tripEdit.home.reenterBudget' : 'tripEdit.home.reenter')}</ThemedText>}
            {homeChanged && savedHome !== homeCurrency && trip.budget_jpy > 0 && (
              <ThemedText style={styles.dateHint}>
                {t('tripEdit.home.previousBudget', { amount: `${homeSymbol(savedHome)}${formatNumberForInput(trip.budget_jpy, decimalSeparator)}`, previous: savedHome, home: homeCurrency })}
              </ThemedText>
            )}
            {homeChanged && currencyChanged && <ThemedText style={styles.dateHint}>{t('tripEdit.home.oneAtATime')}</ThemedText>}
            {homeChange.manualNeeded && <ThemedText style={styles.dateHint}>{t('tripEdit.home.manualNeeded')}</ThemedText>}
          </View>
        )}

        {autoKeep && !currencyChanged && (
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('tripCreated.summary.rate')}</ThemedText>
            {homeChange.autoLines?.map((line) => (
              <ThemedText key={line.key} style={styles.autoSummary}>{fxLine(line)}</ThemedText>
            ))}
          </View>
        )}

        {autoSummary && fxs.editPlan.summary !== null && (
          <View style={styles.field}>
            {/* 自動の旅行の1行：「（手入力）」でないラベル・選んでいる現地通貨（選び直した通貨・国内になる通貨・R3 は hook が決める：W-10b2・小-5・小-7） */}
            <ThemedText style={styles.label}>{t('tripCreated.summary.rate')}</ThemedText>
            <ThemedText style={styles.autoSummary}>{fxLine(fxs.editSummaryFor(initedTripId === trip.id ? currency : trip.base_currency) ?? fxs.editPlan.summary)}</ThemedText>
            {fxs.editPlan.toRateSetup !== null && (
              <Pressable onPress={() => { if (!savingRef.current) router.push('/rate-setup'); }} accessibilityRole="button" style={styles.clearDateBtn} hitSlop={{ top: 10, bottom: 10 }}>
                <ThemedText style={styles.clearDateText}>{fxLine(fxs.editPlan.toRateSetup)}</ThemedText>
              </Pressable>
            )}
          </View>
        )}

        {!isJpy && !autoSummary && !autoKeep && !autoPending && (
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('trip.form.rate.label')}</ThemedText>
            <View style={styles.rateRow}>
              <ThemedText style={styles.ratePrefix}>1 {currency} =</ThemedText>
              {/* 通貨ごとの桁感に合わせた入力例。実勢レートではないため「例」と明示する */}
              <TextInput style={styles.rateInput} value={rate} onChangeText={setRate} accessibilityLabel={t('trip.form.rate.label')} placeholder={t('trip.form.rate.example', { example: localizeForInputField(getRateInputExampleForHome(currency, homeCurrency), deviceDecimalSeparator()) })} placeholderTextColor={color.faint2} keyboardType="decimal-pad" />
              <ThemedText style={styles.rateSuffix}>{homeCurrency === 'JPY' ? t('trip.form.rate.suffix.jpy') : homeCurrency}</ThemedText>
            </View>
            <NumberInputError result={rateParse} text={rate} />
            <View style={styles.warnBanner}>
              <LineIcon name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }} color={color.candidateText} size={14} style={styles.warnIcon} />
              <ThemedText style={styles.warnText}>
                {t('tripEdit.rateWarn')}
              </ThemedText>
            </View>
          </View>
        )}

        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.budget.label')}</ThemedText>
          <View style={styles.budgetRow}>
            <ThemedText style={styles.budgetPrefix}>{homeSymbol(homeCurrency)}</ThemedText>
            <TextInput style={styles.budgetInput} value={budget} onChangeText={setBudget} accessibilityLabel={t('trip.form.budget.label')} placeholder={homeChanged && homeCurrency !== 'JPY' ? '' : '60000'} placeholderTextColor={color.faint2} keyboardType="number-pad" />
          </View>
          <NumberInputError result={budgetParse} text={budget} integerOnly />
        </View>

        {TRIP_REGIONS_ACTIVE && (
          <TripRegionsField
            codes={pickedRegions ?? storedRegions.codes}
            currency={initedTripId === trip.id ? currency : trip.base_currency}
            loaded={storedRegions.loaded}
            failed={storedRegions.failed}
            onChange={setPickedRegions}
          />
        )}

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
          <ThemedText style={styles.dateHint}>{t('tripEdit.hint.endDate')}</ThemedText>
        </View>

        {/* アクティブ切替（アーカイブ済みの旅行はis_active整合性のため対象外） */}
        {trip.archived_at == null && (
          <Pressable
            onPress={() => !isAlreadyActive && setMakeActive((v) => !v)}
            style={styles.activeToggle}
            accessibilityRole="switch"
            accessibilityState={{ checked: makeActive || isAlreadyActive, disabled: isAlreadyActive }}>
            <View style={styles.activeToggleText}>
              <ThemedText style={styles.activeToggleTitle}>{t('tripEdit.active.title')}</ThemedText>
              <ThemedText style={styles.activeToggleSub}>{t('tripEdit.active.sub')}</ThemedText>
            </View>
            <View style={[styles.switch, (makeActive || isAlreadyActive) && styles.switchOn]}>
              <View style={[styles.knob, (makeActive || isAlreadyActive) && styles.knobOn]} />
            </View>
          </Pressable>
        )}

        {/* 完全削除の入口は、固定のフッターでなくスクロールの一番下（保存・アーカイブと並べない） */}
        {tripDelete.row(trip)}
      </ScrollView>

      <View {...tripDelete.behind} style={styles.footer}>
        <Pressable
          onPress={handleSave}
          accessibilityRole="button"
          disabled={!canSave}
          style={({ pressed }) => [styles.saveBtn, !canSave && styles.saveBtnDisabled, pressed && canSave && styles.pressed]}>
          <ThemedText style={[styles.saveBtnText, !canSave && styles.saveBtnTextDisabled]}>{t('tripEdit.button.save')}</ThemedText>
        </Pressable>
        {trip.archived_at == null ? (
          <Pressable onPress={handleArchive} accessibilityRole="button" style={styles.archiveBtn} hitSlop={{ top: 4, bottom: 10 }}>
            <LineIcon name={{ ios: 'archivebox', android: 'inventory_2', web: 'inventory_2' }} color={color.muted} size={15} />
            <ThemedText style={styles.archiveText}>{t('tripEdit.button.archive')}</ThemedText>
          </Pressable>
        ) : (
          <Pressable onPress={handleRestore} accessibilityRole="button" style={styles.archiveBtn} hitSlop={{ top: 4, bottom: 10 }}>
            <LineIcon name={{ ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' }} color={color.muted} size={15} />
            <ThemedText style={styles.archiveText}>{t('tripEdit.button.restore')}</ThemedText>
          </Pressable>
        )}
      </View>

      <TripLimitSheet
        visible={showTripLimitSheet}
        onClose={() => setShowTripLimitSheet(false)}
        onUpgrade={() => { setShowTripLimitSheet(false); router.push('/pro'); }}
      />
      <TripCoverBusy cover={cover} />
      {tripDelete.overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  missingText: { fontSize: 15, fontWeight: '600', color: color.muted },
  missingBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.button, borderWidth: 1.5, borderColor: color.inputBorder },
  missingBtnText: { fontSize: 15, fontWeight: '700', color: color.body },
  readOnlyBody: { fontSize: 13, fontWeight: '500', color: color.muted, textAlign: 'center', paddingHorizontal: 32, lineHeight: 20 },
  scroll: { padding: 18, paddingBottom: 40, gap: 18, maxWidth: 480, width: '100%', alignSelf: 'center' },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: color.body },
  input: { borderWidth: 1.5, borderColor: color.inputBorder, borderRadius: radius.chip, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: color.text, backgroundColor: color.card },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.inputBorder, backgroundColor: color.card },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipSelected: { borderColor: color.primary, backgroundColor: color.primarySoft },
  chipText: { fontSize: 13, fontWeight: '600', color: color.body },
  chipTextSelected: { color: color.primaryDark, fontWeight: '700' },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderColor: color.inputBorder, borderRadius: radius.chip, paddingHorizontal: 14, backgroundColor: color.card },
  ratePrefix: { fontSize: 15, fontWeight: '600', color: color.body },
  rateInput: { flex: 1, fontSize: 18, lineHeight: 24, fontWeight: '700', color: color.text, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  rateSuffix: { fontSize: 15, fontWeight: '600', color: color.body },
  warnBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, backgroundColor: color.candidateSoft, borderRadius: radius.chip, padding: 12, borderWidth: 1, borderColor: color.candidateBorder },
  warnIcon: { marginTop: 2.5 },
  warnText: { flexShrink: 1, fontSize: 12.5, fontWeight: '600', color: color.candidateText, lineHeight: 19 },
  budgetRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderColor: color.inputBorder, borderRadius: radius.chip, paddingHorizontal: 14, backgroundColor: color.card },
  budgetPrefix: { fontSize: 18, fontWeight: '700', color: color.body },
  budgetInput: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '600', color: color.text, paddingVertical: 13, fontVariant: ['tabular-nums'] },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateInput: { flex: 1, fontSize: 13 },
  clearDateBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  clearDateText: { fontSize: 12.5, fontWeight: '600', color: color.primaryDark },
  dateHint: { fontSize: 12, fontWeight: '500', color: color.muted },
  autoSummary: { fontSize: 14, fontWeight: '600', color: color.body, lineHeight: 21 },
  activeToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    backgroundColor: color.primarySoft2, borderRadius: radius.card, borderWidth: 1, borderColor: color.primaryBorder, padding: 14,
  },
  activeToggleText: { flex: 1, gap: 2 },
  activeToggleTitle: { fontSize: 14, fontWeight: '700', color: color.primaryDark },
  activeToggleSub: { fontSize: 12, fontWeight: '500', color: color.body },
  switch: { width: 48, height: 28, borderRadius: 14, backgroundColor: color.inputBorder, padding: 3, justifyContent: 'center' },
  switchOn: { backgroundColor: color.primary },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', alignSelf: 'flex-start' },
  knobOn: { alignSelf: 'flex-end' },
  footer: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 28, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line2, backgroundColor: color.card, gap: 8 },
  saveBtn: { minHeight: 52, borderRadius: radius.button, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', ...shadow.cta },
  saveBtnDisabled: { backgroundColor: '#EEF1F0', shadowOpacity: 0, elevation: 0 },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  saveBtnTextDisabled: { color: '#A6AEAB' },
  archiveBtn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 6 },
  archiveText: { fontSize: 13.5, fontWeight: '600', color: color.muted, flexShrink: 1 },
  pressed: { opacity: 0.85 },
});
