import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, Modal, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { CameraPreview } from '@/components/camera/CameraPreview';
import { FitPhoto } from '@/components/fit-photo';
import { ThemedText } from '@/components/themed-text';
import { Announce } from '@/hooks/use-announce';
import {
  CategorySelector,
  CurrencyFlagImage,
  SaveLimitBanner,
} from '@/components/domain';
import { SaveLimitSheet } from '@/components/domain/SaveLimitSheet';
import { isTranslationPlatformSupported, TranslationHost } from '@/components/translation-host';
import { ActionSheet, LineIcon, SectionCard, SecondaryButton, PrimaryButton, Toast } from '@/components/ui';
import type { ConversionDirection, CurrencyCode } from '@/constants/currencies';
import { CURRENCIES } from '@/constants/currencies';
import {
  FALLBACK_BUDGET_JPY,
} from '@/constants/camera-screen';
import { DT } from '@/constants/designTokens';
import type { CategoryId } from '@/config/categories';
import { FREE_LIMITS, canSaveEntry } from '@/config/limits';
import { SHOW_PRO } from '@/config/feature-flags';
import { translateMemoLines } from '@/lib/translation-service';
import { runMemoTranslation } from '@/lib/memo-translation-flow';
import { showCameraDeniedAlert } from '@/lib/camera-denied-alert';
import { memoTranslationRequests, resolveSmartCameraWiring } from '@/lib/translation-plan-core';
import { getSmartCameraEnabled, SMART_CAMERA_DEFAULT_ENABLED, setSmartCameraEnabled } from '@/lib/smart-camera-preferences';
import type { MemoCandidate } from '@/lib/translation-types';
import { useHistory } from '@/hooks/use-history';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useScreenTranslation } from '@/hooks/use-screen-translation';
import { useIsPro } from '@/hooks/use-purchases';
import { useRates } from '@/hooks/use-rates';
import { useStackWhenWrapped } from '@/hooks/use-stack-when-wrapped';
import { useTrips } from '@/hooks/use-trips';
import { takeRecordName } from '@/stores/record-name-handoff';
import { useSettingsStore } from '@/stores/settings-store';
import { button, color, radius, shadow, spacing, statusColor, typography } from '@/theme/tokens';
import { convert } from '@/utils/currency';
import { extractMemoLines, extractPriceCandidates } from '@/utils/extract-prices';
import { blankForeignCurrencyLines } from '@/lib/live-text-core';
import { ocrFailView } from '@/utils/ocr-fail-view';
import { useRateLabels } from '@/hooks/use-rate-labels';
import {
  amountInputCurrency,
  amountKeyboard,
  formatDisplayNumberText,
  formatForeign,
  formatHomeAmount,
  formatTripRate,
  homeSymbol,
  isLargeHomeAmount,
} from '@/utils/format';
import { joinSymbolAndAmount } from '@/utils/money-core';
import { useT } from '@/i18n';
import { mergeMemoCandidates, resolveMemoCandidateDisplay } from '@/utils/memo-candidate-display';
import { resolveMemoInsertText } from '@/utils/memo-candidate-insert';
import { appendMemoText, MEMO_MAX_LENGTH, removeMemoText, replaceMemoText } from '@/utils/memo-text';
import { applyHandoffToMemo } from '@/utils/record-name-handoff-core';
import { currencyChipAction } from '@/utils/currency-chip-core';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { deviceOffsetMinutesAt, isSameDateKey, recordDateKey, toDateKey } from '@/utils/history-date-core';
import { deriveEntryAmounts, entryLocalCurrency, nativeHomeSaveValuesResolved } from '@/utils/save-values-core';
import {
  DEFAULT_BENCHMARK_ARMS,
  EXTRA_BENCHMARK_ARMS,
  fetchSupportedLanguages,
  runBenchmarkArm,
} from '@/utils/ocr-benchmark';
import type { VisionOcrBenchmarkArmDefinition, VisionOcrBenchmarkArmId, VisionOcrBenchmarkResult } from '@/utils/ocr-benchmark';
import { registerTabScrollReset } from '@/utils/tab-scroll-reset';
import { remainingAfterSaving, remainingSaveSlots, shouldShowNearSaveLimit } from '@/utils/budget-core';
import { pickSaveFailureMessage } from '@/utils/save-failure-core';
import { planConversionDisplay, shownConversion } from '@/utils/conversion-display-core';
import { budgetUnitsForHome, isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import {
  adoptChosenPhoto,
  adoptNewReadingPhoto,
  captureFirstScanPhoto,
  EMPTY_SAVE_PHOTO_STATE,
  hasComparableReading,
  isFirstScanCapture,
  keepCurrentPhoto,
  photoUriToSave,
  removeSavePhoto,
  type SavePhotoState,
  selectNewPhotoCandidate,
  selectReadingPhoto,
  showReadingPhoto,
  toggleExcludePhoto,
} from '@/utils/save-photo-state';
import { getTripStatsForDisplay } from '@/utils/trip-stats';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { acceptAmountTextChange, localizeForInputField, parseNumberInput } from '@/utils/decimal-input';
import { useAmountInputGuard } from '@/hooks/use-amount-input-guard';
import { hasNumberInputError, NumberInputError } from '@/components/number-input-error';

const MEMO_PREVIEW_COUNT = 3;
const PRICE_PREVIEW_COUNT = 3;
// 上限の何件手前から「残りN件」案内を出すか（上限10件なら7件目から）。
// 5件目（50%消費）からの表示は課金圧が強すぎるため3へ緩和した（2026-08-28）。
const NEAR_SAVE_LIMIT_OFFSET = 3;

/** 撮影前メイン画面の撮影モード。価格OCR（既定）/ 商品写真（補助） */
type CaptureMode = 'ocr' | 'photo';

/** 価格OCRモードの表示フェーズ。scanning は CameraPreview 内部 state のため camera に含める。 */
type Phase = 'camera' | 'scanning' | 'result';

export default function CameraScreen() {
  const insets = useSafeAreaInsets();
  const [scrollViewHeight, setScrollViewHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  // 保存成功トースト（Alertではない軽量通知）。文言が入ると表示、Toast側で自動的にnullへ戻す。
  // hideToastはuseCallbackで参照を固定し、他state変化での再renderでToast内部のuseEffectが
  // 毎回再始動してフェードが終わらなくなる事態を防ぐ。
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // 補足行はトーストごとに変わる（保存＝「履歴で確認できます」／メモ上限＝案内文）。
  // 文言を出し分けるためmessageと対で持ち、必ず同じ場所で両方セットする。
  const [toastCaption, setToastCaption] = useState<string | null>(null);
  // depsは空のまま（toastCaptionを足すと参照が変わりフェードが終わらなくなる。上のコメント参照）
  const hideToast = useCallback(() => {
    setToastMessage(null);
    setToastCaption(null);
  }, []);
  const [nativeAmount, setNativeAmount] = useState('');
  const [scanKey, setScanKey] = useState(0);
  const [inputMode, setInputMode] = useState<ConversionDirection>('TO_JPY');
  const [memo, setMemo] = useState('');
  // currency：この読み取りに使った通貨（読み取った時点の `currencyForDisplay`）。案内の文・「もう一度読み取る」の出し分けはこの値で決める
  // （描くたびの `currencyForDisplay` は、読み取りの後に通貨が変わると、読み取った通貨とずれる）
  const [ocrResult, setOcrResult] = useState<{
    raw: string;
    prices: string[];
    memoLines: string[];
    currency: CurrencyCode;
  } | null>(null);
  const [ocrRawExpanded, setOcrRawExpanded] = useState(false);
  // 保存する写真の状態（保存対象pendingPhotoUri・出どころ・「写真なしで保存」・読み取った値札ocrPhotoUri・保存欄の候補）。
  // 「履歴に残す写真」の表示＝保存時にコピーする写真、Humanが「使う」と選んだ写真＝保存対象、を
  // utils/save-photo-state.ts の純関数（テスト済み）だけで保つ。非同期の後でも古い値を使わないよう、更新は関数形式で行う。
  const [savePhoto, setSavePhoto] = useState<SavePhotoState>(EMPTY_SAVE_PHOTO_STATE);
  const { pendingPhotoUri, pendingPhotoSource, excludePhotoFromSave, ocrPhotoUri, newPhotoCandidate } = savePhoto;
  // 読み上げ用：読み取りが 1 回終わるたびに番号を進める（同じ文が続いても読む。候補を使う・残すでは読まない）
  const [scanSpoken, setScanSpoken] = useState<{ id: number; prices: number; currency: CurrencyCode } | null>(null);
  // 再読み取りで得た新しい結果（写真込み）。「新しい読み取りを使う」を選ぶまでocrResult・保存写真へは反映しない
  const [ocrResultCandidate, setOcrResultCandidate] = useState<{
    photoUri: string | null;
    ocrResult: { raw: string; prices: string[]; memoLines: string[]; currency: CurrencyCode };
  } | null>(null);
  const [saveAsPurchased, setSaveAsPurchased] = useState(false);
  /** 保存時に付けるカテゴリー。`null`は未分類（未選択のままでも保存できる） */
  const [saveCategory, setSaveCategory] = useState<CategoryId | null>(null);
  const [selectedPrice, setSelectedPrice] = useState<string | null>(null);
  // 追加済みメモ候補。key = 候補のoriginalText（選択状態のidentity）、
  // value = **実際にメモ本文へ挿入した文字列**。
  // Phase 3Aではvalue === originalTextだが、Phase 3Cで訳文を挿入するようになると両者が分かれる。
  // 削除時に「訳文 or 原文」を再計算するとpending中にタップされた候補で食い違うため、
  // 挿入した文字列そのものをここへ記録しておく必要がある。
  const [addedMemoEntries, setAddedMemoEntries] = useState<Map<string, string>>(new Map());
  const [memoExpanded, setMemoExpanded] = useState(false);
  const [pricesExpanded, setPricesExpanded] = useState(false);
  // 候補一覧セクション自体の開閉（タップでは閉じない・手動操作のみ）。OCR成功直後は開いている。
  const [pricesSectionOpen, setPricesSectionOpen] = useState(true);
  const [memoSectionOpen, setMemoSectionOpen] = useState(true);
  const [manualAdjustExpanded, setManualAdjustExpanded] = useState(false);
  const [photoPreviewVisible, setPhotoPreviewVisible] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode>('ocr');
  const [showManualInput, setShowManualInput] = useState(false);
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);
  const [showSaveLimitSheet, setShowSaveLimitSheet] = useState(false);
  // 保存処理中（写真copy〜DB INSERT〜reload）。連打で同じ記録が二重保存されないよう、
  // refで即時に弾き、stateでボタンをloading表示にする（購入処理と同じ二段構え）。
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  // カメラ表示の切替：true=大きいライブカメラ / false=撮影済みOCR写真プレビュー（表示専用）
  const [cameraLive, setCameraLive] = useState(true);
  // 撮影済みOCR写真を拡大表示するモーダル
  const [ocrPhotoZoomVisible, setOcrPhotoZoomVisible] = useState(false);
  // [診断] OCRデバッグパネル開閉 — リリース前に削除
  const [showOcrDebug, setShowOcrDebug] = useState(false);
  // [検証] Apple Vision OCR比較パネル開閉・結果。本番ビルドには一切含めない開発用検証基盤（AGENTS.md参照）。
  const [showVisionBenchmark, setShowVisionBenchmark] = useState(false);
  const [benchmarkResults, setBenchmarkResults] = useState<
    Partial<Record<VisionOcrBenchmarkArmId, VisionOcrBenchmarkResult>>
  >({});
  const [isRunningAllBenchmarks, setIsRunningAllBenchmarks] = useState(false);
  const [supportedLanguagesInfo, setSupportedLanguagesInfo] = useState<{
    languages: string[];
    errorMessage?: string;
  } | null>(null);
  // 翻訳候補。メモ候補チップの表示（訳文＝主表示／原文＝補助表示）と挿入文字列の決定に使う。
  // 生成はiOS・翻訳対象通貨のときだけで、それ以外（Android/Web・JPY旅行）はnullのまま
  // （＝チップは原文1段で表示され、タップすると原文がメモへ入る）。
  const [memoCandidates, setMemoCandidates] = useState<MemoCandidate[] | null>(null);
  // 翻訳ホストViewはこの画面にフォーカスがある間だけマウントする。
  const [isScreenFocused, setIsScreenFocused] = useState(false);
  // カメラのsessionを動かすか（全プラットフォーム共通）。下タブ画面はアンマウントされないため、
  // 他タブ（翻訳タブのカメラ等）表示中はカメラを止める。isScreenFocusedはiOS限定で立つので流用しない。
  const [isCameraFocused, setIsCameraFocused] = useState(true);
  // スマートカメラ（かざして翻訳・円換算）のON/OFF。端末に保存し、既定はON
  const [smartCameraEnabled, setSmartCameraEnabledState] = useState(SMART_CAMERA_DEFAULT_ENABLED);

  const scrollViewRef = useRef<ScrollView>(null);
  // 下タブでこのタブ（カメラ）を押した時（＝タブ切替で入ってきた時）だけ先頭へ戻す。
  // (tabs)/_layout.tsxのtabPress（タブバー押下）からtriggerTabScrollResetで呼ばれる。
  // 通常のフォーカス（チップから旅行の編集へ移って戻る時を含む）では呼ばれないので、スクロール位置は保たれる。
  useEffect(() => {
    return registerTabScrollReset('index', () => {
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    });
  }, []);
  const inputCardYRef = useRef(0);
  // 「金額を修正」展開時のスクロール先（編集パネルのSectionCard内オフセット）
  const manualAdjustYRef = useRef(0);
  // メモ欄フォーカス時のスクロール先（保存の設定セクションのSectionCard内オフセット）
  const memoRowYRef = useRef(0);
  // 保存の設定内メモ欄のref（フォーカス制御用）
  const memoInputRef = useRef<TextInput>(null);
  // 手入力金額フィールドのref（openManualInput時のフォーカス制御用）
  const amountInputRef = useRef<TextInput>(null);
  // 再読み取りで撮影した直後の写真URI。OCR処理が終わりhandleOcrResultが呼ばれるまでocrPhotoUriへは反映しない
  const lastScannedPhotoUriRef = useRef<string | null>(null);
  // 保存（入力のリセット）ごとに進める番号。refは今の番号、stateは描画時点の番号。
  // 「読み取る」を押した時点の描画のハンドラ（handlePhotoCapture／handleOcrResult）が、撮影・読み取りの途中で
  // 保存が済んだ後に呼ばれた場合（＝番号が違う）、その写真・読み取り結果は前の記録のものなので使わない。
  const photoSessionRef = useRef(0);
  const [photoSession, setPhotoSession] = useState(0);
  // [検証] Phase 2：OCR結果の世代。翻訳結果が古い世代のものなら破棄する。
  // scanKeyはCameraPreviewの再マウント専用のkeyであり、非同期リクエストの世代管理には流用しない。
  const translationGenerationRef = useRef(0);

  const { rates } = useRates();
  const { selectedCurrency } = useSettingsStore();
  const isPro = useIsPro();
  const { history, totalCount, budgetTotals, addEntry, reload } = useHistory();
  const discardUnsavedPhoto = useDiscardUnsavedPhoto();
  const { activeTrip } = useTrips();
  const t = useT();
  const ocrFailStack = useStackWhenWrapped([t('home.ocrFail.rescan'), t('home.ocrFail.savePhoto')]);
  const rateLabels = useRateLabels();

  const tripName = activeTrip?.name ?? t('home.fallbackTripName');
  const tripBudgetJpy = activeTrip?.budget_jpy ?? FALLBACK_BUDGET_JPY;

  useFocusEffect(
    useCallback(() => {
      reload();
      const { pendingCameraAmount, setPendingCameraAmount } = useSettingsStore.getState();
      if (pendingCameraAmount) {
        // 換算タブから渡された値（「.」の形）を、入力欄には端末の小数点で入れる（「,」の端末だけ。フラグが偽なら今と同じ文字列）
        setNativeAmount(localizeForInputField(pendingCameraAmount, deviceDecimalSeparator()));
        setPendingCameraAmount(null);
        setInputMode('TO_JPY');
      }
      // 「記録として保存」（Pro+ の買い物リスト）から名前が渡されていれば、メモの欄へ入れる（1回で読み捨て・入力済みなら上書きしない）
      const handoffName = takeRecordName();
      if (handoffName !== null) setMemo((cur) => applyHandoffToMemo(cur, handoffName));
    }, [reload]),
  );

  // 翻訳ホストViewの寿命管理。
  // フォーカス中だけホストViewをマウントし、離脱時はアンマウント＋世代を進めて結果を破棄する。
  //
  // ここで cancelTranslation()（= native cancelAll()）は呼ばない。
  // ホストViewのアンマウントで走る`hostDidDisappear()`が、isHostAlive=false・configuration=nil・
  // 未処理jobのfailAll(HOST_UNMOUNTED)をすべて行うため上位互換であり、
  // 一方でcancelAllはReactのアンマウントより先に走りうる。その場合coordinatorが生きたまま
  // `configuration == nil`で残り、次のsubmitがinvalidate()経由の再トリガを使えなくなる
  // （＝pending固定の再発）。キャンセルはアンマウントに一本化する。
  //
  // 世代を進めるため、離脱中に返ってきた翻訳結果はstateへ反映されない
  // （＝画面へ戻ると候補は「翻訳中…」のまま残る。次のOCR結果確定で正常に翻訳し直される）。
  useFocusEffect(
    useCallback(() => {
      if (!isTranslationPlatformSupported) return;
      setIsScreenFocused(true);
      return () => {
        setIsScreenFocused(false);
        translationGenerationRef.current += 1;
      };
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      setIsCameraFocused(true);
      return () => setIsCameraFocused(false);
    }, []),
  );

  useEffect(() => {
    let cancelled = false;
    void getSmartCameraEnabled().then((enabled) => {
      if (!cancelled) setSmartCameraEnabledState(enabled);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 国内（現地通貨＝基準通貨）と基準通貨。額の計算・保存できるかの判定・保存する4つの値に使う（GX-06 段階 d。
  // 基準通貨が円の旅行では今の `base_currency === 'JPY'` と同じ値）。handleSave も同じ描画の activeTrip から作った値を使う
  const isDomestic = isDomesticTrip(activeTrip);
  const homeCurrency: CurrencyCode = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';
  const currencyForDisplay = entryLocalCurrency(activeTrip, selectedCurrency);
  // 翻訳の訳先・計画（訳先は表示言語・端末の対応言語から。決め方は `translation-plan-core.ts`。表示 ja × 今の7通貨は今までと同じ）
  const { screen: translationScreen, supported: supportedLanguages, localLanguage, chooseLocalLanguage } = useScreenTranslation(currencyForDisplay, activeTrip?.id ?? null);
  // 使うレートは描画ごとに1回だけ決める（`resolveTripRate`・W-07・設計書 §4-2-3）。換算の表示・保存できるかの判定・保存の4つの値と出所が、
  // この同じ `resolved` から出る（保存の時に呼び直さない・時刻を取り直さない：INV-12）。手動・国内の旅行では今の `manual_rate ?? 0` と同じ値
  const resolved = useActiveTripRate(activeTrip);
  const tripRate = resolved?.rate ?? 0;
  // 旅行が無い時だけ予備のレート（canSave が旅行を必須にするので保存には届かない）
  const globalRate = rates[currencyForDisplay] ?? 0;
  const rate = activeTrip ? (isDomestic ? 1 : tripRate) : globalRate;
  const isReverse = !isDomestic && inputMode === 'FROM_JPY';
  // 入力の全体を検査して読む（H-GX10：曖昧・不正な入力は 0 として扱い保存できない。欄の下に理由を出す）。
  // 小数は入れる通貨の桁まで（順方向は現地通貨・逆換算と国内は基準通貨）。超える入力（12.345 USD）は丸めずに保存させない
  // （2026-12-02 実機：12.345 USD を入れると換算は 2,000円・表示は $12.34 で、保存した外貨額と円の額が合わなかった）
  const amountInputCurrencyCode = amountInputCurrency(isDomestic, homeCurrency, isReverse ? homeCurrency : currencyForDisplay);
  const amountMaxDecimals = CURRENCIES[amountInputCurrencyCode].decimals;
  // 桁の上限に達した時は端末側で入力を止める（iOS で受け付けない数字が一瞬出て消えるのを防ぐ・2026-12-02）
  const amountGuard = useAmountInputGuard(nativeAmount, { decimalSeparator: deviceDecimalSeparator(), maxFractionDigits: amountMaxDecimals });
  const amountParse = parseNumberInput(nativeAmount, {
    kind: 'amount',
    decimalSeparator: deviceDecimalSeparator(),
    maxFractionDigits: amountMaxDecimals,
  });
  const inputNum = amountParse.ok ? amountParse.value : 0;
  // JPY旅行は入力を整数円へ正規化してから扱う（`normalizeJpyInput`）。decimal-pad＋parseFloatで小数が入っても
  // 表示（formatJpy）と同じ値を保存し、小数JPYを新たにDBへ入れない。外貨→円の換算値はここでは丸めない（従来どおり）
  // 式は `utils/save-values-core.ts` の `deriveEntryAmounts`（GX-06・切り出す前と同じ値を回帰テストで固定）
  const { foreignAmount, jpyAmount } = deriveEntryAmounts({ isJpyMode: isDomestic, rate, inputNum, isReverse, homeCurrency });
  // 有限でない金額（Infinity等）は保存対象にしない（集計側でも0扱いだが、入口で明示的に拒否する）
  // JPYは正規化後の値で判定する（"0.4"→0円は保存不可）
  const canSave = isDomestic
    ? !!activeTrip && jpyAmount > 0 && Number.isFinite(jpyAmount)
    : !!activeTrip && rate > 0 && foreignAmount > 0 && jpyAmount > 0 && Number.isFinite(jpyAmount);
  const c = CURRENCIES[currencyForDisplay];

  // 価格候補セクションを畳んだときの見出しサブ情報用（選択済み金額の円換算・表示専用）
  const selectedPriceNum = selectedPrice != null ? Number(selectedPrice) : NaN;
  const selectedPriceJpy = rate > 0 && isFinite(selectedPriceNum) ? convert(selectedPriceNum, rate, 'TO_JPY') : 0;

  // 円ヒーローの外貨額・レート表示用：6桁（10万円）以上は縦を使う2段ではなく1行にまとめる（表示判定のみ）。
  // 円以外の基準通貨は書式化した文字列の長さで決める（`isLargeHomeAmount`・GX-06 S2）
  const isLargeHeroAmount = isLargeHomeAmount(jpyAmount, homeCurrency);

  // 価格候補の初期プレビュー（最大PRICE_PREVIEW_COUNT件）。選択済みが4件目以降でも、
  // 最後の1件と入れ替えて必ず含める（選択状態が隠れないようにする・表示専用、並び替えは保存に影響しない）
  const pricePreviewBase = ocrResult != null ? ocrResult.prices.slice(0, PRICE_PREVIEW_COUNT) : [];
  const pricePreview =
    selectedPrice != null && !pricePreviewBase.includes(selectedPrice)
      ? [...pricePreviewBase.slice(0, PRICE_PREVIEW_COUNT - 1), selectedPrice]
      : pricePreviewBase;

  // メモ候補チップの描画元。並び・件数はocrResult.memoLinesのままで、翻訳結果は原文をキーに
  // 引き当てるだけ（翻訳の有無でMEMO_PREVIEW_COUNTの折りたたみ条件・選択状態が変わらないようにする）
  const memoChipCandidates = useMemo(
    () => mergeMemoCandidates(ocrResult?.memoLines ?? [], memoCandidates),
    [ocrResult?.memoLines, memoCandidates],
  );

  // 「入力をリセット」は入力欄だけを消す操作なので、入力系の有無だけで判定する
  // （OCR結果・保存写真だけが残っている状態ではボタンを出さない）
  const hasInputToReset = !!(
    nativeAmount ||
    memo ||
    selectedPrice ||
    addedMemoEntries.size > 0
  );

  const stats = useMemo(
    // 第4引数：旅行の基準通貨（小数の基準通貨だけ残り予算を最小単位で引く。円の旅行は今の式のまま・GX-06 段階 c-2）
    () => getTripStatsForDisplay(budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency),
    [budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency],
  );

  // 小数の基準通貨の旅行だけ最小単位で引く（円の旅行は今の式のまま・GX-06 段階 c-2）
  const remainingIfSaved = canSave
    ? remainingAfterSaving(stats.remainingBudget, jpyAmount, budgetUnitsForHome(activeTrip?.target_currency))
    : null;

  /**
   * 無料枠の残りが少ないことを知らせるか。
   *
   * `totalCount`は`getHistoryCountForTrip`（現在の旅行スコープ）で、
   * `canSaveEntry`が使う件数と同じ値。保存ブロックの判定と案内の基準を一致させる。
   * 入力カード内のバナーと、下部の常設サマリーの両方でこの判定を共有する
   * （入力カードは撮影・手入力中しか出ないため、それだけでは気付けない）。
   */
  const showNearSaveLimit =
    SHOW_PRO && !isPro && shouldShowNearSaveLimit(totalCount, FREE_LIMITS.saves, NEAR_SAVE_LIMIT_OFFSET);
  const saveSlotsLeft = remainingSaveSlots(totalCount, FREE_LIMITS.saves);

  // 下部サマリー「今日」用。既存の history を読むだけ（新規クエリなし）
  const todayCount = useMemo(() => {
    const todayKey = toDateKey(new Date());
    // 記録の日付キーは `history-date-core.ts` の1か所（GX-18 G4）
    return history.filter((row) => isSameDateKey(recordDateKey(row, deviceOffsetMinutesAt), todayKey)).length;
  }, [history]);

  // 入力カードは「OCR後」または「手入力で記録を開いたとき」だけ前面に出す（撮影前は主役＝カメラ）
  const showInputCard = ocrResult != null || showManualInput;

  const isWeb = Platform.OS === 'web';

  // 撮影後に見せる「読み取った値札」プレビュー画像（ヘッダー小サムネ／拡大モーダル用）。
  // 値札写真が保存対象のときはpendingPhotoUri（＝「履歴に残す写真」と同じ写真）。保存対象が値札写真でない間
  // （商品写真・ライブラリ写真を選んだ／写真を外した）だけ、値札写真を別にocrPhotoUriで持つ（utils/save-photo-state.ts）。
  const ocrPreviewUri = ocrPhotoUri ?? pendingPhotoUri;
  // 撮影後はライブカメラの代わりに「読み取った値札」プレビュー（ドラッグ/ズーム/拡大）を出す
  const showOcrPhotoPreview =
    !isWeb &&
    captureMode === 'ocr' &&
    !cameraLive &&
    ocrResult != null &&
    ocrPreviewUri != null;
  // 手入力で調整：OCR失敗 or 手入力モードは既定で開く / OCR成功時は折りたたむ
  const manualOpenByDefault = ocrResult == null || ocrResult.prices.length === 0;
  // 金額に読めない入力がある間は畳まない（読み取った値が通貨の桁を超える等で保存ボタンだけ押せず、理由が見えなくなるのを防ぐ）
  const manualOpen = manualOpenByDefault || manualAdjustExpanded || hasNumberInputError(amountParse);
  const ocrSuccess = ocrResult != null && ocrResult.prices.length > 0;

  // 表示フェーズ（価格OCRモードのカメラ↔結果確認）。
  // 'scanning' は CameraPreview 内部 state のため index 側からは観測せず 'camera' に含める
  // （カメラ表示中＝フッター非表示なので、読み取るCTAを隠す問題は起きない）。
  // result = ライブカメラを撮影済みプレビューに切替済み（cameraLive=false）かつ OCR結果あり。
  const phase: Phase = !cameraLive && ocrResult != null ? 'result' : 'camera';
  const isPriceOcrMode = captureMode === 'ocr';
  // 固定フッターは「価格OCRモードで結果確認中、かつOCR成功（価格候補あり）」のときだけ。
  // → カメラ表示中・スキャン中・商品写真モード中・OCR失敗時は出さない。
  const showFooter = !isWeb && isPriceOcrMode && phase === 'result' && ocrSuccess;
  // 価格未選択（＝金額未確定）なら保存ボタンだけ disabled。手入力で金額が入れば canSave で有効化される。
  // 保存処理中も押せない（二重保存防止）。
  const saveDisabled = !canSave || isSaving;

  /** 金額欄の1文字の入力で、通貨の桁を超える小数を受け付けない（貼り付けは入れて欄の下に理由を出す） */
  function handleAmountTextChange(next: string) {
    setNativeAmount((prev) =>
      acceptAmountTextChange(prev, next, { decimalSeparator: deviceDecimalSeparator(), maxFractionDigits: amountMaxDecimals })
        ? next
        : prev,
    );
  }

  function switchInputMode(mode: ConversionDirection) {
    setInputMode(mode);
    setNativeAmount('');
  }

  function handlePhotoCapture(uri: string) {
    if (photoSession !== photoSessionRef.current) return; // 撮影中に保存が済んだ（前の記録の撮影）
    if (isFirstScanCapture(savePhoto, ocrResult != null)) {
      // 最初の読み取り（読み取り結果も保存写真もまだ無い）だけ、撮った写真をそのまま保存対象にする
      setSavePhoto((s) => captureFirstScanPhoto(s, uri));
    } else {
      // 再読み取り（写真を外した後も含む）の撮影分は、OCR処理(handleOcrResult)が完了し
      // 「新しい読み取りを使う」が選ばれるまで保存対象にしない
      lastScannedPhotoUriRef.current = uri;
    }
  }

  async function handlePickPhotoFromLibrary() {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
      });
      if (!picked.canceled && picked.assets[0]) {
        const pickedUri = picked.assets[0].uri;
        setSavePhoto((s) => adoptChosenPhoto(s, pickedUri, 'library'));
        // 写真選択後は手入力カードを開き、サムネ位置（入力カード）へスクロールして変化を示す
        setShowManualInput(true);
        scrollToInputCard();
      }
    } catch (e) {
      console.warn('[photo library]', e);
    }
  }

  // 商品写真を撮る。カメラ画面の「写真を使用」で返ってきた写真（再撮影した場合は最後の1枚）を、そのまま保存対象にする。
  // 旧：既に保存写真があると「履歴に残す写真」欄でもう一度選ぶまで候補にしていたため、選ばずに保存すると
  // 前の写真が保存されていた。前の値札写真は「読み取った値札」とシートの「値札写真を使う」で戻せる。
  async function handleTakeProductPhoto() {
    try {
      // 撮影前にカメラ権限を確認する（未許可のままlaunchCameraAsyncを呼ぶとSDK側で拒否され、無反応に見える）。
      // 拒否時は設定アプリへの導線を出す（item-edit.tsx・trip-record-add.tsxのtakePhotoと同じ案内）
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showCameraDeniedAlert(t, perm.canAskAgain);
        return;
      }
      const captured = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
      });
      if (captured.canceled || !captured.assets[0]) return;
      const newUri = captured.assets[0].uri;
      setSavePhoto((s) => adoptChosenPhoto(s, newUri, 'product'));
      // 最初の写真なら手入力カードを開く（従来どおり）。サムネ位置（入力カード）へスクロールして変化を示す
      if (pendingPhotoUri == null) setShowManualInput(true);
      scrollToInputCard();
    } catch (e) {
      console.warn('[camera]', e);
    }
  }

  function handleChangePhoto() {
    setPhotoSheetVisible(true);
  }

  function handleAddPhoto() {
    setPhotoSheetVisible(true);
  }

  // iOS では ActionSheet(Modal) が閉じきる前に native picker / Alert を呼ぶと
  // カメラが即終了・固まることがあるため、シートを閉じてから実行する。
  function closeSheetThen(action: () => void) {
    setPhotoSheetVisible(false);
    setTimeout(action, 250);
  }

  // シートの「値札写真を使う」：読み取った値札写真を保存対象にする（同じ写真を指す保存欄の候補も消える）
  function handleUseOcrPhoto() {
    if (!ocrPhotoUri) return;
    setSavePhoto(selectReadingPhoto);
    scrollToInputCard(); // 反映先（入力カードのサムネ）へスクロールして変化を示す
  }

  // 「履歴に残す写真」欄の「新しい写真を使う」：候補の値札写真を保存対象写真へ反映する
  function handleUseNewPhotoCandidate() {
    if (!newPhotoCandidate) return;
    setSavePhoto(selectNewPhotoCandidate);
    scrollToInputCard();
  }

  // 「履歴に残す写真」欄の「今の保存写真を使う」：候補を消すだけで保存対象写真は変えない
  function handleKeepCurrentPhoto() {
    setSavePhoto(keepCurrentPhoto);
  }

  function handleRemovePhoto() {
    Alert.alert(
      t('home.alert.removePhoto.title'),
      t('home.alert.removePhoto.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => {
            setSavePhoto(removeSavePhoto);
            setPhotoPreviewVisible(false);
          },
        },
      ],
    );
  }

  // OCR結果が確定した瞬間に世代を進める。
  // 進行中だった翻訳の結果は、返ってきても世代不一致で破棄される（stale result対策の本体）。
  // iOS以外・翻訳非対象通貨（JPY）では世代を進めるだけで何も起こさない
  // （＝memoCandidatesはnullのままで、メモ候補チップは原文1段で表示される）。
  function startMemoTranslation(memoLines: string[]) {
    const generation = translationGenerationRef.current + 1;
    translationGenerationRef.current = generation;
    if (!isTranslationPlatformSupported) return;

    // 訳元の組ごとの要求（翻訳しない・訳先が決まっていない時は空）。訳元の無い行は原文1段のまま。
    // 組は1つずつ順に送り（`Promise.all` を使わない）、組ごとに世代を確かめる（`runMemoTranslation`）
    const requests = memoTranslationRequests(
      memoLines,
      translationScreen.translate ? translationScreen.plan : null,
      translationScreen.targetLanguage,
      supportedLanguages,
    );
    if (requests.length === 0) {
      setMemoCandidates(null);
      return;
    }
    if (__DEV__) {
      console.log('[Translation] start', `gen=${generation} lines=${memoLines.length} groups=${requests.length}`);
    }

    // ここで cancelTranslation()（= native cancelAll()）を呼んではいけない。
    // cancelAllはcoordinatorの`configuration`をnilにするが、`applyConfiguration`の
    // 「同じ言語ペアならinvalidate()で再実行」という再トリガ経路は
    // `if var current = configuration`に守られており、nilのときは到達できない。
    // その結果、直後のsubmitはinvalidate()を経ずに等価なConfigurationを作るだけになり、
    // jobがnative側のpendingに積まれたままdrainされず、Promiseが永久にsettleしない
    // （＝候補が「翻訳中…」で固定される）。
    // 古い結果は世代不一致で捨てれば足りるため、新翻訳の前段でのcancelは行わない。
    void runMemoTranslation({
      memoLines,
      requests,
      generation,
      currentGeneration: () => translationGenerationRef.current,
      translate: translateMemoLines,
      publish: setMemoCandidates,
      // [診断ログ] 破棄する結果もここまでは見えるようにする（race・cancelの実機確認に必要）。
      // 開発ビルドのみ出力する（Release正式接続後は毎回のOCRで走るため）。
      onResult: (result, isStale) => {
        if (__DEV__) {
          console.log(
            '[Translation] result',
            `gen=${result.generation} current=${translationGenerationRef.current}${isStale ? ' stale-discard' : ''}`,
            result.candidates
              .map((c) => c.translationStatus + (c.errorCode ? `:${c.errorCode}` : ''))
              .join(','),
          );
        }
      },
      onError: (error) => {
        if (__DEV__) console.warn('[Translation] error', error);
      },
    });
  }

  function handleOcrResult(rawText: string | null) {
    if (isWeb) return;
    const raw = rawText ?? ''; // 失敗・文字なしは空（読み取った文字・価格とメモの候補にしない。H-X80）
    // [診断ログ] 開発ビルドのみ出力。本番では実行されない（P0-06）
    if (__DEV__) {
      console.log('[OCR Raw Text]', raw);
      console.log('[OCR Lines]', raw.split('\n').map((l, i) => `${i + 1}: ${l.trim()}`).filter((l) => l.length > 3));
      console.log('[EUR Debug Active Trip] name:', activeTrip?.name ?? '(none)', '/ base_currency:', activeTrip?.base_currency ?? '(none)', '/ rate:', tripRate);
      console.log('[EUR Debug Extract Call] currencyForDisplay:', currencyForDisplay, '/ raw.length:', raw.length);
    }
    // 撮影・読み取りの途中で保存（入力のリセット）が済んでいたら、この読み取り結果は前の記録のものなので使わない
    // （遅れて届いた結果が、次の記録の画面へ候補や写真として紛れ込まないようにする）。
    // 撮影写真のrefは、次の記録の撮影分を取らないよう、この確認の後で受け取る
    if (photoSession !== photoSessionRef.current) return;
    const newPhotoUri = lastScannedPhotoUriRef.current;
    lastScannedPhotoUriRef.current = null;
    const readCurrency = currencyForDisplay; // 読み取りに使う通貨。結果に持たせ、案内の文の出し分けでも同じ値を使う
    const newResult = {
      raw,
      // 旅行の現地通貨ではありえない通貨の印（€・US$・CHF など）のある行は価格の候補にしない（押して保存する誤りを防ぐ）。メモの候補は変えない
      prices: extractPriceCandidates(blankForeignCurrencyLines(raw, readCurrency), readCurrency),
      memoLines: extractMemoLines(raw, readCurrency),
      currency: readCurrency,
    };

    setScanSpoken((last) => ({ id: (last?.id ?? 0) + 1, prices: newResult.prices.length, currency: readCurrency }));

    setCameraLive(false); // 読み取り完了→ライブカメラを撮影済みプレビューに切替（表示専用）

    if (hasComparableReading(savePhoto, ocrResult != null)) {
      // 再読み取り：新しい結果は即反映せず、現在の結果（とその写真）と比較して選べる候補として保持する。
      // 写真の無い読み取り結果（最初の撮影の失敗等）は見比べられないので、下の初回と同じく置き換える
      setOcrResultCandidate({ photoUri: newPhotoUri, ocrResult: newResult });
      return;
    }

    // 初回スキャン：比較対象がまだ無いため即反映する（先に商品写真等を選んでいれば、値札写真は「読み取った値札」に出す）
    if (newPhotoUri != null) setSavePhoto((s) => showReadingPhoto(s, newPhotoUri));
    setOcrResultCandidate(null); // 写真の無い読み取り結果を置き換える場合に、前の候補を残さない
    setOcrResult(newResult);
    startMemoTranslation(newResult.memoLines);
    setSelectedPrice(null);
    setAddedMemoEntries(new Map());
    setMemoExpanded(false);
    setPricesExpanded(false); // 価格候補も初期は4件まで
    setPricesSectionOpen(true); // 新しいOCR結果では候補セクションを開いた状態に戻す
    setMemoSectionOpen(true);
    setManualAdjustExpanded(false); // 成功時は手入力を畳む
  }

  // [検証] Vision OCR比較の1アーム実行。旧OCRと同じ撮影画像(ocrPreviewUri)に対して実行し、
  // 既存extractPriceCandidates/extractMemoLinesへ通した結果を比較パネル用stateへ格納する。
  async function runOneBenchmarkArm(arm: VisionOcrBenchmarkArmDefinition) {
    if (!ocrPreviewUri) return;
    setBenchmarkResults((prev) => ({ ...prev, [arm.id]: { status: 'running' } }));
    const result = await runBenchmarkArm(arm, ocrPreviewUri, currencyForDisplay);
    setBenchmarkResults((prev) => ({ ...prev, [arm.id]: result }));
  }

  // [検証] デフォルト比較アーム（旧方式＋新方式8件）を順番に実行する。並列実行はせず、実機の処理時間・発熱を抑える。
  async function runDefaultBenchmarkArms() {
    if (!ocrPreviewUri || isRunningAllBenchmarks) return;
    setIsRunningAllBenchmarks(true);
    try {
      setSupportedLanguagesInfo(await fetchSupportedLanguages('accurate'));
      for (const arm of DEFAULT_BENCHMARK_ARMS) {
        await runOneBenchmarkArm(arm);
      }
    } finally {
      setIsRunningAllBenchmarks(false);
    }
  }

  // 「新しい読み取りを使う」：候補だった結果を反映し、新しい値札写真を保存対象写真にする。
  // 旧：写真だけは「履歴に残す写真」欄でもう一度選ぶまで候補のままで、選ばずに保存すると最初の写真が保存されていた
  // （金額・メモは新しい読み取り、写真は古いまま）。商品写真等を選んでいる／写真を外している場合だけ、
  // それを黙って置き換えず欄の候補にする（utils/save-photo-state.ts adoptNewReadingPhoto）。
  function handleUseOcrResultCandidate() {
    if (!ocrResultCandidate) return;
    const { photoUri, ocrResult: newResult } = ocrResultCandidate;
    setSavePhoto((s) => adoptNewReadingPhoto(s, photoUri));
    setOcrResult(newResult);
    startMemoTranslation(newResult.memoLines);
    setSelectedPrice(null);
    setAddedMemoEntries(new Map());
    setMemoExpanded(false);
    setPricesExpanded(false);
    setPricesSectionOpen(true);
    setMemoSectionOpen(true);
    setManualAdjustExpanded(false);
    setOcrResultCandidate(null);
  }

  // 「前の読み取りを残す」：候補を捨てて現在のOCR結果を維持する
  function handleKeepCurrentOcrResult() {
    setOcrResultCandidate(null);
  }

  function scrollToInputCard() {
    // レイアウト確定後にスクロールするため、少し長めのタイマーで待つ
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        y: Math.max(inputCardYRef.current - 16, 0),
        animated: true,
      });
    }, 250);
  }

  // 「金額を修正」展開時に編集パネルまでスクロール。
  // manualAdjustYRefはSectionCard内オフセット（resultPanelの padding=spacing.lg 分を加算）。
  function scrollToManualAdjust() {
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        y: Math.max(inputCardYRef.current + spacing.lg + manualAdjustYRef.current - 16, 0),
        animated: true,
      });
    }, 250);
  }

  // メモ欄フォーカス時にキーボードへ隠れないようスクロール。
  // キーボード表示アニメーション中にスクロールが効くよう、少し長めのタイマーで待つ（他のスクロール先と同じ250ms）。
  // memoRowYRefはSectionCard内オフセット（同上）。
  function scrollToMemoInput() {
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        y: Math.max(inputCardYRef.current + spacing.lg + memoRowYRef.current - 16, 0),
        animated: true,
      });
    }, 250);
  }

  // 上部のカメラ位置へ戻す（「もう一度読み取る」で撮り直し先を示す）
  function scrollToCamera() {
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  }

  function handlePickPrice(price: string) {
    // 入力欄には端末の小数点で入れる。`selectedPrice` は OCR の候補の文字列との比較・Number() に使うので「.」の形のまま（包まない）
    setNativeAmount(localizeForInputField(price, deviceDecimalSeparator()));
    setInputMode('TO_JPY');
    // OCRカードは閉じない（全文を見ながらメモを書けるようにする）
    setSelectedPrice(price);
    scrollToInputCard();
  }

  // メモ候補のトグル：未追加→追加してチェック、追加済み→メモから取り除いてチェック解除。
  // 選択状態のidentityは常にcandidate.originalText（訳文をキーにしない：
  // 會員價／会员价のように別の原文が同じ訳文になることがあるため）。
  function handleToggleMemoLine(candidate: MemoCandidate) {
    const originalText = candidate.originalText;
    if (!originalText.trim()) return;

    const insertedText = addedMemoEntries.get(originalText);
    if (insertedText !== undefined) {
      // 削除：**タップ時に実際に挿入した文字列**だけを取り除く。
      // 現在のcandidate.translatedTextから計算し直してはいけない
      //（pending中に原文で追加→後から訳文が届いた場合、消す対象がずれる）。
      setMemo((prev) => removeMemoText(prev, insertedText));
      setAddedMemoEntries((prev) => {
        const next = new Map(prev);
        next.delete(originalText);
        return next;
      });
      return;
    }

    // 追加：挿入文字列は**このタップ時点の候補**で確定する（訳文があれば訳文、無ければ原文）。
    // 後から翻訳が届いても、既にメモへ入れた文字列は書き換えない。
    const textToInsert = resolveMemoInsertText(candidate);
    // 上限判定はappendMemoText側の責務。ここでlength判定やsliceを再実装しない。
    // 関数型更新ではなく現在のmemoを直接読むのは、追加できたときだけMap更新・
    // できなかったときだけトーストという分岐が必要なため（更新関数内で副作用を起こさない）。
    const result = appendMemoText(memo, textToInsert);
    if (!result.ok) {
      // 上限超過は「押したのに何も起きない」に見えるため、既存の軽量トーストで案内する。
      // 途中で切って入れることはしない（Phase 3C正式仕様）。
      if (result.reason === 'too_long') {
        setToastMessage(t('home.toast.memoTooLong', { max: MEMO_MAX_LENGTH }));
        setToastCaption(t('home.toast.memoTooLong.candidate'));
      }
      return;
    }
    setMemo(result.memo);
    // valueはメモ本文に実際に入った文字列そのもの（削除時はこれだけを消す）
    setAddedMemoEntries((prev) => new Map(prev).set(originalText, textToInsert));
    // 自動スクロールしない：チェック表示・選択色の変化で追加を確認できるため、
    // 複数候補を連続タップできることを優先する（実機確認で正式採用）。
  }

  // 入力をリセット（軽量）：入力欄だけを消す。
  // OCR結果・候補カード・保存写真・入力カードは残す（完全クリアではない）。
  function handleResetInput() {
    setNativeAmount('');
    setSelectedPrice(null);
    setMemo('');
    setAddedMemoEntries(new Map());
    setSaveAsPurchased(false);
    setCameraLive(true); // 入力リセット後は撮影前のライブカメラ表示に戻す
  }

  function openManualInput() {
    setShowManualInput(true);
    scrollToManualAdjust();
    setTimeout(() => { amountInputRef.current?.focus(); }, 350);
  }

  function handleCopyRawToMemo() {
    if (!ocrResult) return;
    // memo候補と同じ100文字仕様（入るなら丸ごと・入らないなら何もしない、途中で切らない）。
    // OCR全文は実質常に100文字を超えるため、この経路では超過案内が出るのが通常の結果になる。
    const result = replaceMemoText(ocrResult.raw);
    if (!result.ok) {
      setToastMessage(t('home.toast.memoTooLong', { max: MEMO_MAX_LENGTH }));
      setToastCaption(t('home.toast.memoTooLong.raw', { max: MEMO_MAX_LENGTH }));
      return;
    }
    setMemo(result.memo);
  }

  // 保存用メモの削除：確認Alertで確定した時だけメモ本文を空にする（候補抽出・追加処理には触らない）。
  function handleDeleteMemo() {
    Alert.alert(
      t('home.alert.deleteMemo.title'),
      t('home.alert.deleteMemo.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.delete'), style: 'destructive', onPress: () => setMemo('') },
      ],
    );
  }

  // 通貨チップ（H-GX11・Human 決定B＝A 案）：旅行中は旅行の設定へ案内する（旅行の通貨・全体の設定・保存済みの記録を変えない）。
  // ネイティブのチップは旅行中だけ出る。旅行なしの分岐は Web と同じ関数の念のための経路（旅行なしは通貨の選択の画面〈currency-select・検索つき〉を開く。
  // 通貨が33になり、全体の設定の外貨を順に回す形は使えない：W-03）
  function handleCurrencyChip() {
    const action = currencyChipAction(activeTrip?.id);
    if (action.kind === 'openTripSettings') {
      router.push({ pathname: '/trip-edit', params: { id: String(action.tripId) } });
    } else {
      router.push('/currency-select');
    }
  }

  // もう一度読み取る：価格OCRだけ撮り直す。
  // 保存写真(pendingPhotoUri)・入力中の金額/メモ・入力カードは残す。
  // 既存のOCR写真・結果はここでは消さない（新しい結果はhandleOcrResultで候補として保持し、選ぶまで反映しない）。
  function handleRescan() {
    setScanKey((k) => k + 1);
    setCameraLive(true); // 再撮影＝大きいライブカメラへ戻す（表示専用）
    setPhotoPreviewVisible(false);
    scrollToCamera(); // 上のカメラで撮り直すことを示す
  }

  async function handleSaveCandidate() {
    if (!canSave || !activeTrip) return;
    if (savingRef.current) return; // 連打：2回目以降は何もしない
    if (!canSaveEntry(isPro, totalCount)) {
      setShowSaveLimitSheet(true);
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    try {
      await doSaveCandidate();
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  async function doSaveCandidate() {
    if (!activeTrip) return;
    // 保存する4つの値と出所は、描画で作った `resolved` から `utils/save-values-core.ts` の `nativeHomeSaveValuesResolved` が作る
    // （切り出す前と同じ値を回帰テストで固定。レートが保存してよい値でなければ null＝保存しない）。写真を書く前に決める（保存しないなら写真も作らない）
    const values = nativeHomeSaveValuesResolved({ resolved, foreignAmount, jpyAmount });
    if (values === null || resolved === null) {
      Alert.alert(t('home.alert.saveFailed.title'), t('home.alert.saveFailed.body'), [{ text: t('common.ok') }]);
      return;
    }
    let savedPhotoUri: string | undefined;
    // 写真のcopyに失敗した場合、記録自体は写真なしで保存する（従来どおり）が、
    // 「写真付きで保存できた」と誤認させないようトーストで明示する。
    let photoSaveFailed = false;
    // 「写真なしで保存」が選ばれている時は、保存対象写真があってもコピーしない（既存の写真なし保存と同じ扱い）。
    // コピー元は「履歴に残す写真」に表示している写真と同じ（photoUriToSave）。
    const photoToSave = photoUriToSave(savePhoto);
    if (photoToSave && Platform.OS !== 'web') {
      try {
        const FileSystem = await import('expo-file-system/legacy');
        const docsDir = FileSystem.documentDirectory;
        if (docsDir) {
          const photosDir = `${docsDir}photos/`;
          await FileSystem.makeDirectoryAsync(photosDir, { intermediates: true });
          const destUri = `${photosDir}${Date.now()}.jpg`;
          await FileSystem.copyAsync({ from: photoToSave, to: destUri });
          savedPhotoUri = destUri;
        }
      } catch (e) {
        console.warn('[photo save]', e);
        photoSaveFailed = true;
      }
    }
    try {
      const result = await addEntry(
        values.currency,
        values.foreignAmount,
        values.jpyAmount,
        values.rate,
        memo.trim() || undefined,
        savedPhotoUri,
        saveAsPurchased,
        saveCategory,
        resolved.basis.home, // 保存の直前の読み直し（SF4）に渡す「画面が換算に使った基準通貨」
        values.provenance,
      );
      if (result.blocked) {
        setShowSaveLimitSheet(true);
        await discardUnsavedPhoto(savedPhotoUri); // 保存されなかった写しは残さない（H-X66）
        return; // 入力値を保持したまま終了
      }
      if (result.busy) {
        await discardUnsavedPhoto(savedPhotoUri);
        return; // 別の保存が進行中。成功扱いにせず入力値を保持する
      }
    } catch (e) {
      console.warn('[save error]', e);
      Alert.alert(
        t('home.alert.saveFailed.title'),
        // 保存の直前の確認（SF4）で基準通貨が食い違った時は、理由が分かる文（B5）
        pickSaveFailureMessage(e, t('home.alert.saveFailed.body'), t('homeCurrency.saveBlocked')),
        [{ text: t('common.ok') }],
      );
      await discardUnsavedPhoto(savedPhotoUri); // 記録が入っていれば消さない（中で確かめる）
      return; // 入力値を保持したまま終了
    }
    // 保存成功トースト（候補/購入済みの文言はリセット前のsaveAsPurchasedで決める）
    setToastMessage(saveAsPurchased ? t('home.toast.savedPurchased') : t('home.toast.savedCandidate'));
    setToastCaption(photoSaveFailed ? t('home.toast.caption.photoFailed') : t('home.toast.caption.history'));
    // 保存成功時のみリセット
    setNativeAmount('');
    setMemo('');
    // カテゴリーも必ずリセットする。残すと次の商品が前回のカテゴリーを
    // 黙って引き継ぎ、「選んでいないのに分類されている」データ不整合になる。
    setSaveCategory(null);
    // メモ本文を空にするので追加済み候補も必ず一緒に消す
    // （残すと「メモは空なのに追加済み扱い」の不整合が残る）
    setAddedMemoEntries(new Map());
    setOcrResult(null);
    startMemoTranslation([]); // OCR結果を消したので世代を進め、遅れて届く翻訳結果を破棄する
    setCameraLive(true); // 保存後は撮影前のライブカメラ表示に戻す
    setOcrRawExpanded(false);
    setSavePhoto(EMPTY_SAVE_PHOTO_STATE);
    // 保存前に始まった読み取りの結果・写真が、遅れて次の記録の画面へ入らないようにする（handleOcrResult参照）
    photoSessionRef.current += 1;
    setPhotoSession(photoSessionRef.current);
    lastScannedPhotoUriRef.current = null;
    setOcrResultCandidate(null);
    setPhotoPreviewVisible(false);
    setSaveAsPurchased(false);
    setShowManualInput(false);
    if (Platform.OS !== 'web') {
      try {
        const { notificationAsync, NotificationFeedbackType } = await import('expo-haptics');
        await notificationAsync(NotificationFeedbackType.Success);
      } catch (e) {
        console.warn('Haptics not available:', e);
      }
    }
  }

  function handleToggleSmartCamera() {
    const next = !smartCameraEnabled;
    setSmartCameraEnabledState(next);
    void setSmartCameraEnabled(next);
  }

  // スマートカメラ（iOSのみ）。翻訳の訳先・訳元・要否は `translationScreen`（`translation-plan-core.ts`）で決める（メモ候補の翻訳と同じ計画）。
  // 出す形は `resolveSmartCameraWiring`：翻訳と換算・翻訳だけ・換算だけ。訳先が決まるまで（読み込み中）は換算だけ。
  // 換算の行は `planConversionDisplay` の1か所で決める（旅行の基準通貨で出す。国内・基準通貨が読めない旅行は出さない）。
  // 渡すレートは保存と同じ `rate`、基準通貨は生の `target_currency`（正規化した `homeCurrency` ではない。読めない値を出さないため）
  const smartCameraConversion = shownConversion(
    planConversionDisplay(
      {
        local: currencyForDisplay,
        homeRaw: activeTrip ? activeTrip.target_currency : undefined,
        rate,
        rateAxis: activeTrip ? 'trip' : 'jpy_table',
      },
      currencyForDisplay,
    ),
  );
  const smartCameraWiring = resolveSmartCameraWiring(
    translationScreen,
    smartCameraConversion?.kind ?? null,
    currencyForDisplay,
  );
  const smartCamera =
    Platform.OS === 'ios' && smartCameraWiring.mode !== 'off'
      ? {
          plan: smartCameraWiring.plan,
          supported: supportedLanguages,
          targetLanguage: smartCameraWiring.targetLanguage,
          unsupportedTarget: smartCameraWiring.unsupportedTarget,
          fallbackFrom: smartCameraWiring.fallbackFrom,
          localLanguage,
          onChooseLocalLanguage: chooseLocalLanguage,
          enabled: smartCameraEnabled,
          onToggle: handleToggleSmartCamera,
          conversion: smartCameraWiring.showConversion ? smartCameraConversion : null,
        }
      : null;

  const cameraPreview = (
    <CameraPreview
      key={scanKey}
      currency={currencyForDisplay}
      rate={rate}
      remainingIfSaved={remainingIfSaved}
      onOcrResult={Platform.OS !== 'web' ? handleOcrResult : undefined}
      onPhotoCapture={Platform.OS !== 'web' ? handlePhotoCapture : undefined}
      active={isCameraFocused}
      smartCamera={smartCamera}
    />
  );

  // 下の余白（`paddingBottom`）は数えない：中身そのものが画面より長い時だけ
  const startOverflows = scrollViewHeight > 0 && styles.scroll.paddingTop + contentHeight > scrollViewHeight + 1;

  return (
    <View style={styles.screen}>
      {/* 翻訳ホストView（透明・絶対配置・タッチ透過）。これがマウントされている間だけ
          translateBatchが成功する。iOS 18未満・iOS以外では何も描画されない。 */}
      <TranslationHost active={isScreenFocused} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollView}
          contentContainerStyle={[styles.scroll, showFooter && styles.scrollWithFooter]}
          showsVerticalScrollIndicator={false}
          // 撮影前の純粋なスタート画面（OCR結果なし・手入力/保存設定が未展開）は1画面に収まるため、
          // 上下スワイプで動いてしまわないようスクロールそのものを止める。結果・保存設定表示中は通常通り有効。
          // 旅行が無い時も、小さい画面・大きな文字で「読み取る」へ届くようにスクロールできる（旅行がある時は今のまま）
          // 開始画面の中身が画面より長い時（大きな文字・小さい画面）も届くように、その時だけ許す
          scrollEnabled={showInputCard || !activeTrip || startOverflows}
          onLayout={(e) => setScrollViewHeight(e.nativeEvent.layout.height)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>

          <View style={styles.container} onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}>

            {/* 上部：旅行名 ＋ 小さいレートチップ（v4撮影前ヘッダー） */}
            {activeTrip ? (
              <View style={styles.header}>
                <ThemedText style={styles.headerTripName} numberOfLines={1}>
                  {tripName}
                </ThemedText>
                {isDomestic ? (
                  <View style={[styles.rateChip, styles.rateChipRow]}>
                    <CurrencyFlagImage currency={homeCurrency} size={14} outlined />
                    <ThemedText style={styles.rateChipText}>
                      {homeCurrency === 'JPY' ? t('home.domesticChip.jpy') : t('home.domesticChip', { currency: homeCurrency })}
                    </ThemedText>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.rateChip, styles.rateChipRow]}
                    onPress={handleCurrencyChip}
                    activeOpacity={0.75}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityHint={t('home.rateChip.openTripSettingsHint')}>
                    <CurrencyFlagImage currency={currencyForDisplay} size={14} outlined />
                    <ThemedText style={styles.rateChipText} numberOfLines={1}>
                      {rate > 0 ? formatTripRate(rate, currencyForDisplay, homeCurrency, rateLabels) : t('converter.rateUnset')}
                    </ThemedText>
                    {/* 押すと旅行の設定へ移る印（以前は押すと通貨が回るように見えて、実際は全体の設定だけが変わっていた） */}
                    <SymbolView
                      name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                      tintColor={color.primaryDark}
                      weight="semibold"
                      size={10}
                    />
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              // 旅行が無い（0件・あっても未選択）時の案内。旅行がある時のヘッダーと同じ1行の高さに収める
              // （2026-12-02 実機：大きな案内カードでカメラと「読み取る」が下タブの裏へ押し出された。開始画面はスクロールしない）
              <View style={styles.header}>
                <ThemedText style={styles.noTripTitle} numberOfLines={2}>
                  {t('home.noTrip.title')}
                </ThemedText>
                <TouchableOpacity
                  style={[styles.rateChip, styles.rateChipRow]}
                  onPress={() => router.push('/trip')}
                  activeOpacity={0.75}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('home.noTrip.action')}
                  accessibilityHint={t('home.noTrip.body')}>
                  <ThemedText style={styles.rateChipText} numberOfLines={1}>
                    {t('home.noTrip.chip')}
                  </ThemedText>
                  <SymbolView
                    name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                    tintColor={color.primaryDark}
                    weight="semibold"
                    size={10}
                  />
                </TouchableOpacity>
              </View>
            )}

            {/* モード切替セグメント（価格OCR / 商品写真）。選択中＝白背景＋少し強めの影＋tealアイコン */}
            <View style={styles.modeSegment}>
              <TouchableOpacity
                style={[styles.modeSegmentBtn, captureMode === 'ocr' && styles.modeSegmentBtnActive]}
                onPress={() => setCaptureMode('ocr')}
                accessibilityRole="button"
                hitSlop={{ top: 3, bottom: 3 }}
                accessibilityState={{ selected: captureMode === 'ocr' }}
                activeOpacity={0.8}>
                <View style={styles.modeSegmentBtnContent}>
                  <SymbolView
                    name={{ ios: 'text.viewfinder', android: 'document_scanner', web: 'document_scanner' }}
                    tintColor={captureMode === 'ocr' ? color.primaryDark : color.muted}
                    weight="semibold"
                    size={16}
                  />
                  <ThemedText
                    style={[styles.modeSegmentText, captureMode === 'ocr' && styles.modeSegmentTextActive]}>
                    {t('home.mode.ocr')}
                  </ThemedText>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeSegmentBtn, captureMode === 'photo' && styles.modeSegmentBtnActive]}
                onPress={() => setCaptureMode('photo')}
                accessibilityRole="button"
                hitSlop={{ top: 3, bottom: 3 }}
                accessibilityState={{ selected: captureMode === 'photo' }}
                activeOpacity={0.8}>
                <View style={styles.modeSegmentBtnContent}>
                  <SymbolView
                    name={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }}
                    tintColor={captureMode === 'photo' ? color.primaryDark : color.muted}
                    weight="semibold"
                    size={16}
                  />
                  <ThemedText
                    style={[styles.modeSegmentText, captureMode === 'photo' && styles.modeSegmentTextActive]}>
                    {t('home.mode.photo')}
                  </ThemedText>
                </View>
              </TouchableOpacity>
            </View>

            {/* 中央：価格OCR=ライブカメラ / 撮影後=読み取った値札プレビュー（実用：元画像と候補を見比べる） / 商品写真=商品パネル */}
            {captureMode === 'ocr' ? (
              showOcrPhotoPreview && ocrPreviewUri != null ? (
                <View style={styles.ocrPhotoPreview}>
                  {/* 見出し（左）＋ 拡大・再読み取り（右上に集約） */}
                  <View style={styles.ocrPhotoPreviewHeader}>
                    <ThemedText style={styles.ocrPhotoPreviewLabel}>{t('home.ocrPreview.label')}</ThemedText>
                    <View style={styles.ocrPhotoPreviewActions}>
                      <TouchableOpacity
                        onPress={() => setOcrPhotoZoomVisible(true)}
                        accessibilityRole="button"
                        hitSlop={8}
                        activeOpacity={0.7}>
                        <ThemedText style={styles.ocrPhotoPreviewZoom}>{t('home.ocrPreview.zoom')}</ThemedText>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={handleRescan} accessibilityRole="button" hitSlop={8} activeOpacity={0.7}>
                        <ThemedText style={styles.ocrPhotoPreviewRescan}>{t('home.ocrPreview.rescan')}</ThemedText>
                      </TouchableOpacity>
                    </View>
                  </View>
                  {/* 再読み取り直後だけ表示。新しい結果はまだ未反映で、選ぶまで現在の結果を維持する */}
                  {ocrResultCandidate != null && (
                    <View style={styles.newPhotoCandidateBanner}>
                      <View style={styles.newPhotoCandidateCompareRow}>
                        <View style={styles.newPhotoCandidateCompareCol}>
                          <View style={styles.newPhotoCandidateThumbWrap}>
                            {ocrPreviewUri != null ? (
                              <FitPhoto uri={ocrPreviewUri} surface="compareThumb" borderRadius={radius.chip} />
                            ) : (
                              <View style={styles.newPhotoCandidateThumbEmpty}>
                                <SymbolView
                                  name={{ ios: 'photo', android: 'image', web: 'image' }}
                                  tintColor={color.muted}
                                  size={20}
                                />
                              </View>
                            )}
                          </View>
                          <ThemedText style={styles.newPhotoCandidateCompareLabel}>
                            {t('home.ocrPreview.current')}
                          </ThemedText>
                        </View>
                        <View style={styles.newPhotoCandidateCompareCol}>
                          <View style={styles.newPhotoCandidateThumbWrap}>
                            {ocrResultCandidate.photoUri != null ? (
                              <FitPhoto
                                uri={ocrResultCandidate.photoUri}
                                surface="compareThumb"
                                borderRadius={radius.chip}
                              />
                            ) : (
                              <View style={styles.newPhotoCandidateThumbEmpty}>
                                <SymbolView
                                  name={{ ios: 'photo', android: 'image', web: 'image' }}
                                  tintColor={color.muted}
                                  size={20}
                                />
                              </View>
                            )}
                          </View>
                          <ThemedText style={styles.newPhotoCandidateCompareLabel}>
                            {t('home.ocrPreview.new')}
                          </ThemedText>
                        </View>
                      </View>
                      {/* サムネ表示は左:現在の読み取り結果／右:新しい読み取り結果。ボタンの左右も同じ並びに揃える */}
                      <View style={styles.photoSettingsActionsRow}>
                        <TouchableOpacity
                          style={[styles.photoSettingsActionBtn, styles.photoSettingsActionBtnGhost]}
                          onPress={handleKeepCurrentOcrResult}
                          accessibilityRole="button"
                          hitSlop={{ top: 4, bottom: 4 }}
                          activeOpacity={0.7}>
                          <ThemedText style={styles.photoSettingsActionBtnGhostText}>
                            {t('home.ocrPreview.keepPrevious')}
                          </ThemedText>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.photoSettingsActionBtn}
                          onPress={handleUseOcrResultCandidate}
                          accessibilityRole="button"
                          hitSlop={{ top: 4, bottom: 4 }}
                          activeOpacity={0.7}>
                          <ThemedText style={styles.photoSettingsActionBtnText}>
                            {t('home.ocrPreview.useNew')}
                          </ThemedText>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                  {/* 写真全体を、写真そのものの縦横比の枠で表示（切り抜かない・大きな余白を出さない）。
                      保存されるのは撮影画像そのものなので、ここで見えている範囲＝保存される範囲。
                      旧：110ptの帯（中央約1/4）→ 固定の横長枠（縦撮りは左右に大きな余白）。
                      大きさの上限は utils/photo-preview-layout.ts。タップで拡大（「拡大」と同じモーダル）。 */}
                  <FitPhoto
                    uri={ocrPreviewUri}
                    surface="ocrResult"
                    borderRadius={radius.chip}
                    onPress={() => setOcrPhotoZoomVisible(true)}
                    accessibilityLabel={t('photoTranslation.zoom.a11y')}
                  />
                </View>
              ) : (
                cameraPreview
              )
            ) : (
              <View style={styles.productPanel}>
                <View style={styles.productPurposeBanner}>
                  <ThemedText style={styles.productPurposeText}>
                    {t('home.product.purpose')}
                  </ThemedText>
                </View>
                {Platform.OS !== 'web' && (
                  <TouchableOpacity
                    style={styles.productShutterBtn}
                    onPress={handleTakeProductPhoto}
                    accessibilityRole="button"
                    activeOpacity={0.85}>
                    <ThemedText style={styles.productShutterText}>{t('home.product.shoot')}</ThemedText>
                  </TouchableOpacity>
                )}
                <SecondaryButton
                  title={t('home.product.pickFromLibrary')}
                  icon={<LineIcon name={{ ios: 'photo', android: 'image', web: 'image' }} color={button.secondary.fg} size={18} />}
                  onPress={handlePickPhotoFromLibrary}
                />
              </View>
            )}

            {/* OCR結果＋保存を1枚にまとめた結果パネル（v2：1枚で完結） */}
            {showInputCard && (
            <View onLayout={(e) => { inputCardYRef.current = e.nativeEvent.layout.y; }}>
            <SectionCard style={styles.resultPanel}>
              {/* 円換算ヒーロー（確認画面の主役）。「金額を修正」はヒーロー右上の自然なアクション
                  （手入力パネルの開閉）。読み取りステータスはヒーロー＝成功 / 下の失敗ブロック＝失敗で表現。 */}
              {(jpyAmount > 0 || (ocrResult != null && ocrResult.prices.length > 0)) && (
                <View style={styles.heroBlock}>
                  {ocrSuccess && (
                    <TouchableOpacity
                      style={styles.heroEditLink}
                      onPress={() => {
                        // 開く時だけ編集パネルへスクロール（閉じる時は無理にスクロールしない）
                        const opening = !manualAdjustExpanded;
                        setManualAdjustExpanded(opening);
                        if (opening) scrollToManualAdjust();
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: manualAdjustExpanded }}
                      hitSlop={8}
                      activeOpacity={0.7}>
                      {!manualOpen && <LineIcon name={{ ios: 'pencil', android: 'edit', web: 'edit' }} color={color.primary} size={14} />}
                      <ThemedText style={styles.heroEditLinkText}>
                        {manualOpen ? t('common.close') : t('home.hero.editAmount')}
                      </ThemedText>
                    </TouchableOpacity>
                  )}
                  {/* 円換算ヒーロー：円金額は左、外貨額＋レートはヒーロー右端へ逃がす。
                      小さい金額＝右端に2段、大きい金額（6桁以上）＝縦を使わず1行にまとめる。
                      狭い画面・長い文字列は自然に折り返す。保存時のcurrency/rate計算には触れない（表示のみ）。 */}
                  <View style={styles.heroJpy}>
                    <ThemedText style={styles.heroJpyLabel}>
                      {homeCurrency === 'JPY' ? t('home.inHomeCurrency.jpy') : t('home.inHomeCurrency', { currency: homeCurrency })}
                    </ThemedText>
                    <View style={styles.heroValueRow}>
                      <ThemedText style={jpyAmount > 0 ? styles.heroJpyValue : styles.heroPlaceholderValue}>
                        {jpyAmount > 0 ? formatHomeAmount(jpyAmount, homeCurrency) : `${homeSymbol(homeCurrency)}—`}
                      </ThemedText>
                      {jpyAmount > 0 && !isDomestic && rate > 0 && (
                        isLargeHeroAmount ? (
                          <ThemedText style={styles.heroRateSubInline} numberOfLines={1}>
                            {t('home.hero.foreignWithRate', {
                              foreign: formatForeign(foreignAmount, currencyForDisplay),
                              rate: formatTripRate(rate, currencyForDisplay, homeCurrency, rateLabels),
                            })}
                          </ThemedText>
                        ) : (
                          <View style={styles.heroRateSubWrap}>
                            <ThemedText style={styles.heroRateSub} numberOfLines={1}>
                              {formatForeign(foreignAmount, currencyForDisplay)}
                            </ThemedText>
                            <ThemedText style={styles.heroRateSub} numberOfLines={1}>
                              {formatTripRate(rate, currencyForDisplay, homeCurrency, rateLabels)}
                            </ThemedText>
                          </View>
                        )
                      )}
                    </View>
                    {jpyAmount <= 0 && (
                      <ThemedText style={styles.heroPlaceholderHint}>{t('home.hero.pickPriceHint')}</ThemedText>
                    )}
                  </View>
                  {tripBudgetJpy > 0 && (
                    <View style={styles.budgetPill}>
                      <ThemedText style={styles.budgetPillText}>
                        {t('home.hero.remaining', { amount: formatHomeAmount(remainingIfSaved != null ? remainingIfSaved : stats.remainingBudget, homeCurrency) })}
                      </ThemedText>
                    </View>
                  )}
                </View>
              )}

              {/* 読み取り結果セクション（Web非表示）。価格候補をヒーロー直下に置く（独立した「候補を少なく表示」行は撤去） */}
              {!isWeb && ocrResult != null && (
              <View style={styles.ocrSectionWrap}>
                {/* 価格候補（ヒーロー直下）。見出し右に「さらに表示」＋セクション自体の開閉（手動のみ・タップでは閉じない） */}
                <View style={styles.ocrSection}>
                  <View style={styles.ocrSectionHeader}>
                    <View style={styles.ocrSectionLabelGroup}>
                      <ThemedText style={styles.ocrSectionLabel}>{t('home.prices.label')}</ThemedText>
                    </View>
                    {ocrResult.prices.length > 0 && (
                      <View style={styles.ocrSectionActions}>
                        {pricesSectionOpen && ocrResult.prices.length > PRICE_PREVIEW_COUNT && (
                          <TouchableOpacity
                            onPress={() => setPricesExpanded((v) => !v)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: pricesExpanded }}
                            hitSlop={8}
                            activeOpacity={0.6}>
                            <ThemedText style={styles.ocrSectionMore}>
                              {pricesExpanded ? t('home.candidates.showLess') : t('home.candidates.showMore', { count: ocrResult.prices.length - PRICE_PREVIEW_COUNT })}
                            </ThemedText>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() => setPricesSectionOpen((v) => !v)}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: pricesSectionOpen }}
                          hitSlop={8}
                          activeOpacity={0.6}>
                          <ThemedText style={styles.ocrSectionMore}>
                            {pricesSectionOpen ? t('common.close') : t('home.candidates.view')}
                          </ThemedText>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                  {/* 閉じている時は選択中の価格を「ボックス」で見せる（文字行だけで終わらせない） */}
                  {!pricesSectionOpen && ocrResult.prices.length > 0 && selectedPrice != null && (
                    <View style={styles.priceSelectedBox}>
                      <ThemedText style={styles.priceSelectedBoxLabel}>{t('home.prices.selected')}</ThemedText>
                      <ThemedText style={styles.priceSelectedBoxValue} numberOfLines={1}>
                        {joinSymbolAndAmount(c, formatDisplayNumberText(selectedPrice))}
                        {!isDomestic && selectedPriceJpy > 0 ? ` → ${formatHomeAmount(selectedPriceJpy, homeCurrency)}` : ''}
                      </ThemedText>
                    </View>
                  )}
                  {ocrResult.prices.length === 0 ? (
                    <View style={styles.ocrFailBlock}>
                      <View style={styles.ocrFailIconWrap}>
                        <LineIcon name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} color={color.candidateStrong} size={24} />
                      </View>
                      <ThemedText style={styles.ocrFailTitle}>
                        {ocrFailView(ocrResult.currency).unsupported ? t('camera.ocrUnsupported.title') : t('home.ocrFail.title')}
                      </ThemedText>
                      <ThemedText style={styles.ocrFailDesc}>
                        {ocrFailView(ocrResult.currency).unsupported ? t('camera.ocrUnsupported.desc') : t('home.ocrFail.desc')}
                      </ThemedText>
                      <PrimaryButton
                        title={t('home.ocrFail.manual')}
                        icon={<LineIcon name={{ ios: 'pencil', android: 'edit', web: 'edit' }} color={button.primary.fg} size={18} />}
                        onPress={openManualInput}
                        style={styles.ocrFailPrimary}
                      />
                      <View style={[styles.ocrFailSubRow, ocrFailStack.rowStyle]}>
                        {/* 読み取りに対応していない通貨は、撮り直しても読めないので出さない（手入力・写真を残す導線は残す） */}
                        {ocrFailView(ocrResult.currency).showRescan && (
                          <SecondaryButton
                            title={t('home.ocrFail.rescan')}
                            onPress={handleRescan}
                            style={ocrFailStack.buttonStyle(styles.ocrFailSubBtn)}
                            onTitleLayout={ocrFailStack.onTitleLayout}
                          />
                        )}
                        <SecondaryButton
                          title={t('home.ocrFail.savePhoto')}
                          onPress={handleTakeProductPhoto}
                          style={ocrFailStack.buttonStyle(styles.ocrFailSubBtn)}
                          onTitleLayout={ocrFailStack.onTitleLayout}
                        />
                      </View>
                    </View>
                  ) : pricesSectionOpen ? (
                    <View style={styles.ocrPriceRow}>
                      {(pricesExpanded ? ocrResult.prices : pricePreview).map((p) => {
                        const isSelected = p === selectedPrice;
                        const numP = Number(p);
                        const jpyForP = rate > 0 && isFinite(numP) ? convert(numP, rate, 'TO_JPY') : 0;
                        return (
                          <TouchableOpacity
                            key={p}
                            style={[styles.priceCard, isSelected && styles.priceCardSelected]}
                            onPress={() => handlePickPrice(p)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isSelected }}
                            activeOpacity={0.8}>
                            <ThemedText
                              style={[styles.priceCardForeign, isSelected && styles.priceCardForeignSelected]}>
                              {isSelected ? '✓ ' : ''}{joinSymbolAndAmount(c, formatDisplayNumberText(p))}
                            </ThemedText>
                            {!isDomestic && jpyForP > 0 && (
                              <ThemedText
                                style={[styles.priceCardJpy, isSelected && styles.priceCardJpySelected]}>
                                {formatHomeAmount(jpyForP, homeCurrency)}
                              </ThemedText>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}
                </View>

                {/* メモ候補（行全体タップで追加。右端は状態表示。見出し右にさらに◯件＋セクション開閉） */}
                {ocrResult.memoLines.length > 0 && (
                  <View style={styles.ocrSection}>
                    <View style={styles.ocrSectionHeader}>
                      <View style={styles.ocrSectionLabelGroup}>
                        <ThemedText style={styles.ocrSectionLabel}>{t('home.memo.candidatesLabel')}</ThemedText>
                      </View>
                      <View style={styles.ocrSectionActions}>
                        {memoSectionOpen && ocrResult.memoLines.length > MEMO_PREVIEW_COUNT && (
                          <TouchableOpacity
                            onPress={() => setMemoExpanded((v) => !v)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: memoExpanded }}
                            hitSlop={8}
                            activeOpacity={0.6}>
                            <ThemedText style={styles.ocrSectionMore}>
                              {memoExpanded ? t('home.candidates.showLess') : t('home.candidates.showMore', { count: ocrResult.memoLines.length - MEMO_PREVIEW_COUNT })}
                            </ThemedText>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() => setMemoSectionOpen((v) => !v)}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: memoSectionOpen }}
                          hitSlop={8}
                          activeOpacity={0.6}>
                          <ThemedText style={styles.ocrSectionMore}>
                            {memoSectionOpen ? t('common.close') : t('home.candidates.view')}
                          </ThemedText>
                        </TouchableOpacity>
                      </View>
                    </View>
                    {/* 閉じている時は追加済みメモの中身をチップで見せる（「追加済みN件」だけで終わらせない） */}
                    {!memoSectionOpen && addedMemoEntries.size > 0 && (
                      <View style={styles.addedMemoBox}>
                        <ThemedText style={styles.addedMemoBoxLabel}>{t('home.memo.addedLabel')}</ThemedText>
                        <View style={styles.addedMemoChipRow}>
                          {/* keyは原文（identity）、表示はメモ本文へ実際に入れた文字列 */}
                          {Array.from(addedMemoEntries.entries())
                            .slice(0, MEMO_PREVIEW_COUNT)
                            .map(([originalText, insertedText]) => (
                              <View key={originalText} style={styles.addedMemoChip}>
                                <ThemedText style={styles.addedMemoChipText} numberOfLines={1}>
                                  {insertedText}
                                </ThemedText>
                              </View>
                            ))}
                          {addedMemoEntries.size > MEMO_PREVIEW_COUNT && (
                            <ThemedText style={styles.addedMemoMore}>
                              +{addedMemoEntries.size - MEMO_PREVIEW_COUNT}
                            </ThemedText>
                          )}
                        </View>
                      </View>
                    )}
                    {memoSectionOpen && (
                      <View style={styles.ocrMemoChipRow}>
                        {(memoExpanded
                          ? memoChipCandidates
                          : memoChipCandidates.slice(0, MEMO_PREVIEW_COUNT)
                        ).map((candidate) => {
                          // 選択状態・タップ対象は常に原文（identity）。表示だけが訳文になる
                          const line = candidate.originalText;
                          const added = addedMemoEntries.has(line);
                          const { primaryText, secondaryText } = resolveMemoCandidateDisplay(candidate);
                          return (
                            <TouchableOpacity
                              key={line}
                              style={[styles.memoChip, added && styles.memoChipAdded]}
                              onPress={() => handleToggleMemoLine(candidate)}
                              accessibilityRole="button"
                              hitSlop={{ top: 4, bottom: 4 }}
                              accessibilityState={{ selected: added }}
                              activeOpacity={0.75}>
                              <ThemedText
                                style={[styles.memoChipText, added && styles.memoChipTextAdded]}
                                numberOfLines={1}>
                                {added ? '✓ ' : '+ '}{primaryText}
                              </ThemedText>
                              {/* 補助表示の原文。訳文が主表示のときだけ2段になる（最大2行に収める） */}
                              {secondaryText != null && (
                                <ThemedText
                                  style={[styles.memoChipSubText, added && styles.memoChipSubTextAdded]}
                                  numberOfLines={1}>
                                  {secondaryText}
                                </ThemedText>
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}
              {/* ===== 開発用OCR診断パネル =====
                  本番ユーザーには一切表示しない（P0-05）。__DEV__ビルドでのみ表示・操作可能。 */}
              {__DEV__ && (
              <TouchableOpacity
                onPress={() => setShowOcrDebug((v) => !v)}
                accessibilityRole="button"
                style={{ padding: 8, marginTop: 10, backgroundColor: '#1a1a2e', borderRadius: 6 }}
                activeOpacity={0.8}>
                <ThemedText style={{ fontSize: 11, color: '#6cb6ff', textAlign: 'center' }}>
                  {showOcrDebug ? '▲ OCRデバッグ 閉じる' : '▼ OCRデバッグ 表示'}
                </ThemedText>
              </TouchableOpacity>
              )}
              {__DEV__ && showOcrDebug && (() => {
                const raw = ocrResult.raw;
                const rawLines = raw.split('\n');
                const hasEur     = /€/.test(raw);
                const hasEurWord = /EUR/i.test(raw);
                const hasDot     = /\d+\.\d+/.test(raw);
                const hasComma   = /\d+,\d+/.test(raw);
                const hasNum     = /\d/.test(raw);
                const hasPct     = /%/.test(raw);
                const hasSpace   = /^\d{1,3}\s+\d{2}$/m.test(raw);
                const hasSplitDec = (() => {
                  const ls = raw.split('\n').map(l => l.trim()).filter(l => l.length > 0);
                  return ls.some((l, i) => /^\d{1,3}[.,]$/.test(l) && i + 1 < ls.length && /^\d{2}$/.test(ls[i + 1]));
                })();
                const hasSplitNum = (() => {
                  const ls = raw.split('\n').map(l => l.trim()).filter(l => l.length > 0);
                  return ls.some((l, i) => /^\d{1,2}$/.test(l) && i + 1 < ls.length && /^\d{2}$/.test(ls[i + 1]));
                })();
                const cands      = ocrResult.prices;
                let reason: string;
                if (cands.length > 0)              { reason = '候補あり (' + cands.length + '件)'; }
                else if (!hasNum)                  { reason = 'rawに数字なし'; }
                else if ((hasEur || hasEurWord) && !hasDot && !hasComma) { reason = '€/EUR記号あり・数値形式不一致'; }
                else if (hasPct && !hasDot && !hasComma) { reason = '%のみ確認・価格形式なし'; }
                else                               { reason = '数字あり・regex不一致'; }
                const monoFont = Platform.OS === 'ios' ? 'Courier New' : 'monospace';
                return (
                  <ScrollView
                    nestedScrollEnabled
                    style={{ maxHeight: 320, backgroundColor: '#0d1117', borderRadius: 6, marginTop: 4 }}>
                    <ThemedText
                      selectable
                      style={{ fontSize: 10, color: '#e6edf3', fontFamily: monoFont, padding: 8, lineHeight: 16 }}>
                      {'[Currency]\n'}
                      {'  base:    ' + (activeTrip?.base_currency ?? '(none)') + '\n'}
                      {'  display: ' + currencyForDisplay + '\n'}
                      {'  passed:  ' + currencyForDisplay + '\n\n'}
                      {'[Raw] len=' + raw.length + '\n'}
                      {raw + '\n\n'}
                      {'[Lines]\n'}
                      {rawLines.map((l, i) => i + ': ' + l).join('\n') + '\n\n'}
                      {'[Search]\n'}
                      {'  €:           ' + (hasEur     ? 'true' : 'false') + '\n'}
                      {'  EUR:         ' + (hasEurWord ? 'true' : 'false') + '\n'}
                      {'  dot(1.99):   ' + (hasDot     ? 'true' : 'false') + '\n'}
                      {'  comma(1,99): ' + (hasComma   ? 'true' : 'false') + '\n'}
                      {'  number:      ' + (hasNum     ? 'true' : 'false') + '\n'}
                      {'  %:           ' + (hasPct     ? 'true' : 'false') + '\n'}
                      {'  space(1 99): ' + (hasSpace    ? 'true' : 'false') + '\n'}
                      {'  split dec:   ' + (hasSplitDec ? 'true' : 'false') + '\n'}
                      {'  split num:   ' + (hasSplitNum ? 'true' : 'false') + '\n\n'}
                      {'[Candidates] count=' + cands.length + '\n'}
                      {JSON.stringify(cands) + '\n\n'}
                      {'[UI decision]\n'}
                      {'  prices.length: ' + cands.length + '\n'}
                      {'  ocrResult:     set\n'}
                      {'  reason:        ' + reason}
                    </ThemedText>
                  </ScrollView>
                );
              })()}
              {/* ===== [検証] Apple Vision OCR比較パネル =====
                  現行expo-text-extractorとの比較検証用。本番ユーザーには一切表示しない。__DEV__ビルドでのみ表示・操作可能。
                  新OCR結果はここでのみ保持し、本番のonOcrResult・保存フローへは一切接続しない。 */}
              {__DEV__ && (
              <TouchableOpacity
                onPress={() => setShowVisionBenchmark((v) => !v)}
                accessibilityRole="button"
                style={{ padding: 8, marginTop: 6, backgroundColor: '#1a2e1a', borderRadius: 6 }}
                activeOpacity={0.8}>
                <ThemedText style={{ fontSize: 11, color: '#7ee6a8', textAlign: 'center' }}>
                  {showVisionBenchmark ? '▲ Vision OCR比較 閉じる' : '▼ Vision OCR比較 表示（開発検証用）'}
                </ThemedText>
              </TouchableOpacity>
              )}
              {__DEV__ && showVisionBenchmark && (() => {
                const monoFont = Platform.OS === 'ios' ? 'Courier New' : 'monospace';
                return (
                  <View style={{ marginTop: 4, backgroundColor: '#0d1117', borderRadius: 6, padding: 8 }}>
                    <ThemedText
                      selectable
                      style={{ fontSize: 10, color: '#e6edf3', fontFamily: monoFont, marginBottom: 6 }}>
                      {'[対象画像] ' + (ocrPreviewUri ?? '(なし・先に値札を撮影してください)')}
                    </ThemedText>

                    <TouchableOpacity
                      disabled={!ocrPreviewUri || isRunningAllBenchmarks}
                      onPress={runDefaultBenchmarkArms}
                      accessibilityRole="button"
                      style={{
                        backgroundColor: !ocrPreviewUri || isRunningAllBenchmarks ? '#333' : '#0e9488',
                        borderRadius: 6,
                        paddingVertical: 8,
                        marginBottom: 8,
                        alignItems: 'center',
                      }}
                      activeOpacity={0.8}>
                      <ThemedText style={{ fontSize: 12, color: '#fff', fontWeight: '700' }}>
                        {isRunningAllBenchmarks
                          ? '実行中…（順次実行のため数十秒かかります）'
                          : 'デフォルト比較アームをまとめて実行（旧OCR + Vision8件・順次）'}
                      </ThemedText>
                    </TouchableOpacity>

                    {supportedLanguagesInfo && (
                      <ThemedText
                        selectable
                        style={{ fontSize: 10, color: '#e6edf3', fontFamily: monoFont, marginBottom: 8 }}>
                        {'[実機 supportedLanguages / accurate]\n' +
                          (supportedLanguagesInfo.errorMessage
                            ? 'エラー: ' + supportedLanguagesInfo.errorMessage
                            : JSON.stringify(supportedLanguagesInfo.languages))}
                      </ThemedText>
                    )}

                    <ThemedText style={{ fontSize: 10, color: '#8b949e', marginBottom: 4 }}>
                      デフォルト比較アーム（基準＝旧OCR + Vision新方式8件）
                    </ThemedText>
                    {DEFAULT_BENCHMARK_ARMS.map((arm) => (
                      <VisionBenchmarkArmRow
                        key={arm.id}
                        arm={arm}
                        result={benchmarkResults[arm.id]}
                        disabled={!ocrPreviewUri}
                        monoFont={monoFont}
                        onRun={() => runOneBenchmarkArm(arm)}
                      />
                    ))}

                    <ThemedText style={{ fontSize: 10, color: '#8b949e', marginTop: 10, marginBottom: 4 }}>
                      追加検証アーム（手動実行のみ・まとめて実行には含めない）
                    </ThemedText>
                    {EXTRA_BENCHMARK_ARMS.map((arm) => (
                      <VisionBenchmarkArmRow
                        key={arm.id}
                        arm={arm}
                        result={benchmarkResults[arm.id]}
                        disabled={!ocrPreviewUri}
                        monoFont={monoFont}
                        onRun={() => runOneBenchmarkArm(arm)}
                      />
                    ))}
                  </View>
                );
              })()}
              </View>
              )}

              {/* 読み取り結果（OCR）と保存確認の区切り */}
              {ocrResult != null && <View style={styles.cardDivider} />}

              {/* ===== 金額の手入力（コンパクト編集パネル） =====
                  OCR成功時はヒーロー右上の「金額を修正」で開閉。失敗・手入力主導時は既定で開く。
                  入力state（nativeAmount）・切替（switchInputMode）・計算ロジックは一切変更しない。 */}
              {manualOpen && (
                <View
                  style={styles.editPanel}
                  onLayout={(e) => { manualAdjustYRef.current = e.nativeEvent.layout.y; }}>
                  <View style={styles.editPanelHead}>
                    <ThemedText style={styles.editPanelTitle}>{t('home.manual.title')}</ThemedText>
                    <View style={styles.editPanelHeadActions}>
                      {/* 数字キーボードには分かりやすい完了導線がないため、確実に見える位置に常設する */}
                      <TouchableOpacity
                        onPress={() => Keyboard.dismiss()}
                        accessibilityRole="button"
                        hitSlop={8}
                        activeOpacity={0.7}>
                        <ThemedText style={styles.editPanelClose}>{t('home.manual.dismissKeyboard')}</ThemedText>
                      </TouchableOpacity>
                      {ocrSuccess && (
                        <TouchableOpacity
                          onPress={() => setManualAdjustExpanded(false)}
                          accessibilityRole="button"
                          hitSlop={8}
                          activeOpacity={0.7}>
                          <ThemedText style={styles.editPanelClose}>{t('common.close')}</ThemedText>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  {/* 入力モード切替（国内＝現地通貨と基準通貨が同じ旅行では非表示）。失敗・手入力主導は2ボタン / OCR成功は逆換算リンク。
                      計算側の `isReverse`（`!isDomestic`）と同じ判定にそろえる（GX-06 段階 d・Fable SF1） */}
                  {!isDomestic && (
                    manualOpenByDefault ? (
                      <View style={styles.inputModeRow}>
                        <TouchableOpacity
                          style={[styles.inputModeBtn, !isReverse && styles.inputModeBtnActive]}
                          onPress={() => switchInputMode('TO_JPY')}
                          accessibilityRole="button"
                          accessibilityState={{ selected: !isReverse }}
                          activeOpacity={0.75}>
                          <ThemedText style={[styles.inputModeBtnText, !isReverse && styles.inputModeBtnTextActive]}>
                            {currencyForDisplay} → {homeCurrency}
                          </ThemedText>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.inputModeBtn, isReverse && styles.inputModeBtnActive]}
                          onPress={() => switchInputMode('FROM_JPY')}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isReverse }}
                          activeOpacity={0.75}>
                          <ThemedText style={[styles.inputModeBtnText, isReverse && styles.inputModeBtnTextActive]}>
                            {homeCurrency} → {currencyForDisplay}
                          </ThemedText>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={styles.reverseLink}
                        onPress={() => switchInputMode(isReverse ? 'TO_JPY' : 'FROM_JPY')}
                        accessibilityRole="button"
                        hitSlop={8}
                        activeOpacity={0.7}>
                        <ThemedText style={styles.reverseLinkText}>
                          {isReverse
                            ? homeCurrency === 'JPY'
                              ? t('home.inputFromForeign.jpy', { currency: currencyForDisplay })
                              : t('home.inputFromHome', { currency: currencyForDisplay })
                            : homeCurrency === 'JPY'
                              ? t('home.inputFromHome.jpy')
                              : t('home.inputFromHome', { currency: homeCurrency })}
                        </ThemedText>
                      </TouchableOpacity>
                    )
                  )}

                  {/* 金額入力（外貨/円）。記号＋数字で「読み取った値の調整」として見せる。
                      キーボードを閉じる導線はeditPanelHead内の「キーボードを閉じる」テキストボタンが主役。 */}
                  <View style={styles.inputAmountRow}>
                    <ThemedText style={styles.inputCurrencySymbol}>
                      {isReverse ? homeSymbol(homeCurrency) : c.symbol}
                    </ThemedText>
                    <TextInput
                      ref={amountInputRef}
                      accessibilityLabel={t('home.manual.title')}
                      style={styles.inputAmountField}
                      value={nativeAmount}
                      onChangeText={handleAmountTextChange}
                      maxLength={amountGuard.maxLength}
                      onSelectionChange={amountGuard.onSelectionChange}
                      placeholder="0"
                      placeholderTextColor={DT.colors.textMuted}
                      keyboardType={amountKeyboard(isDomestic, homeCurrency, isReverse ? homeCurrency : currencyForDisplay).keyboardType}
                      selectTextOnFocus
                      returnKeyType="done"
                      onSubmitEditing={() => Keyboard.dismiss()}
                    />
                  </View>
                  <NumberInputError
                    result={amountParse}
                    text={nativeAmount}
                    integerOnly={amountKeyboard(isDomestic, homeCurrency, isReverse ? homeCurrency : currencyForDisplay).keyboardType === 'number-pad'}
                  />
                </View>
              )}

              {/* 保存の設定パネル（商品名・円金額・外貨金額はここに出さない。保存写真は全体が分かる中サイズ枠のみ）。
                  メモ／写真／保存先を1枚のカードにまとめ、区切り線で行を整理する。
                  メモはiOS標準の「完了」キーで閉じられるため独自バーは出さない。
                  写真は「商品写真を撮る」を直接アクション、「他から」でphotoSheet(ActionSheet)に委ねる構成。
                  state・onPress・保存ロジック・メモ編集ロジックは既存のまま、UI構造のみ作り直し。
                  onLayoutのYはmemoRowYRef（メモ欄フォーカス時のスクロール先）に保持する。 */}
              <View onLayout={(e) => { memoRowYRef.current = e.nativeEvent.layout.y; }}>
                <ThemedText style={styles.saveSettingsHeading}>{t('home.saveSettings.title')}</ThemedText>

                <View style={styles.saveSettingsCard}>
                  <View style={styles.saveSettingsSection}>
                    <View style={styles.saveSettingsSectionLabelRow}>
                      <ThemedText style={styles.saveSettingsSectionLabel}>{t('home.saveSettings.memo')}</ThemedText>
                      {memo.trim().length > 0 && (
                        <TouchableOpacity
                          style={styles.saveSettingsSectionLabelEnd}
                          onPress={handleDeleteMemo}
                          accessibilityRole="button"
                          accessibilityLabel={t('common.actionFor', { action: t('common.delete'), name: t('home.saveSettings.memo') })}
                          hitSlop={8}
                          activeOpacity={0.6}>
                          <ThemedText style={styles.memoDeleteBtnText}>{t('common.delete')}</ThemedText>
                        </TouchableOpacity>
                      )}
                    </View>
                    <TextInput
                      ref={memoInputRef}
                      accessibilityLabel={t('home.saveSettings.memo')}
                      style={styles.memoInputInline}
                      value={memo}
                      onChangeText={setMemo}
                      placeholder={t('home.saveSettings.memoPlaceholder')}
                      placeholderTextColor={DT.colors.textMuted}
                      returnKeyType="done"
                      onSubmitEditing={() => Keyboard.dismiss()}
                      onFocus={scrollToMemoInput}
                      maxLength={100}
                    />
                  </View>

                  {/* カテゴリー（任意）。無料版でも選択・保存できる。
                      編集画面と同じCategorySelectorを使い、定義もUIも二重管理しない。 */}
                  <View>
                    <View style={styles.saveSettingsDivider} />
                    <View style={styles.saveSettingsSection}>
                      <View style={styles.saveSettingsSectionLabelRow}>
                        <ThemedText style={styles.saveSettingsSectionLabel}>{t('home.saveSettings.category')}</ThemedText>
                        <ThemedText style={[styles.saveSettingsOptionalHint, styles.saveSettingsSectionLabelEnd]}>{t('home.saveSettings.optional')}</ThemedText>
                      </View>
                      <CategorySelector value={saveCategory} onChange={setSaveCategory} />
                    </View>
                  </View>

                  {Platform.OS !== 'web' && (
                    <View>
                      <View style={styles.saveSettingsDivider} />
                      <View style={styles.saveSettingsSection}>
                        <View style={styles.saveSettingsSectionLabelRow}>
                          <ThemedText style={styles.saveSettingsSectionLabel}>{t('home.saveSettings.photoLabel')}</ThemedText>
                          {pendingPhotoUri != null && (
                            <TouchableOpacity
                              style={styles.saveSettingsSectionLabelEnd}
                              onPress={() => setSavePhoto(toggleExcludePhoto)}
                              accessibilityRole="button"
                              hitSlop={8}
                              activeOpacity={0.6}>
                              <ThemedText style={styles.photoExcludeLinkText}>
                                {excludePhotoFromSave ? t('home.photo.keep') : t('home.photo.saveWithout')}
                              </ThemedText>
                            </TouchableOpacity>
                          )}
                        </View>
                        <View style={styles.photoSettingsRow}>
                          {/* 保存される写真は撮影画像そのもの（crop/resizeなし）のため、切り抜かず写真全体を、
                              写真そのものの縦横比の枠で見せる。写真なしの時は従来の小枠（タップで写真を追加）。
                              タップで拡大（既存の保存写真プレビューModal）。 */}
                          {pendingPhotoUri != null && !excludePhotoFromSave ? (
                            <FitPhoto
                              uri={pendingPhotoUri}
                              surface="savePhoto"
                              borderRadius={radius.chip}
                              onPress={() => setPhotoPreviewVisible(true)}
                              accessibilityLabel={t('photoTranslation.zoom.a11y')}
                            />
                          ) : (
                            <TouchableOpacity
                              style={styles.photoSettingsThumbWrap}
                              onPress={handleAddPhoto}
                              accessibilityRole="button"
                              accessibilityLabel={t('itemEdit.photo.add')}
                              activeOpacity={0.8}>
                              <SymbolView
                                name={{ ios: 'photo', android: 'image', web: 'image' }}
                                tintColor={color.muted}
                                size={26}
                              />
                            </TouchableOpacity>
                          )}
                          <View style={styles.photoSettingsInfo}>
                            <ThemedText style={styles.photoSettingsRowText}>
                              {excludePhotoFromSave
                                ? t('home.photo.status.excluded')
                                : pendingPhotoUri == null
                                  ? t('home.photo.status.none')
                                  : pendingPhotoSource === 'ocr'
                                    ? t('home.photo.status.ocr')
                                    : t('home.photo.status.product')}
                            </ThemedText>
                            {pendingPhotoUri != null && !excludePhotoFromSave && (
                              <ThemedText style={styles.photoSettingsHint}>
                                {t('home.photo.hint.whole')}
                              </ThemedText>
                            )}
                            {pendingPhotoUri != null && !excludePhotoFromSave && pendingPhotoSource === 'ocr' && (
                              <ThemedText style={styles.photoSettingsHint}>
                                {t('home.photo.hint.canChange')}
                              </ThemedText>
                            )}
                          </View>
                        </View>
                        {/* 商品写真・ライブラリ写真を選んでいる／写真を外した後に「新しい読み取りを使う」を選んだ時だけ出る。
                            保存対象（上の写真）は変えず、新しい値札写真を使うかをここで選んでもらう（utils/save-photo-state.ts）。 */}
                        {newPhotoCandidate != null && (
                          <View style={styles.newPhotoCandidateBanner}>
                            <ThemedText style={styles.newPhotoCandidateText}>
                              {t('home.photo.newCandidate.banner')}
                            </ThemedText>
                            <View style={styles.photoSettingsActionsRow}>
                              <TouchableOpacity
                                style={styles.photoSettingsActionBtn}
                                onPress={handleUseNewPhotoCandidate}
                                accessibilityRole="button" hitSlop={{ top: 4, bottom: 4 }}
                                activeOpacity={0.7}>
                                <ThemedText style={styles.photoSettingsActionBtnText}>
                                  {t('home.photo.newCandidate.use')}
                                </ThemedText>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[styles.photoSettingsActionBtn, styles.photoSettingsActionBtnGhost]}
                                onPress={handleKeepCurrentPhoto}
                                accessibilityRole="button" hitSlop={{ top: 4, bottom: 4 }}
                                activeOpacity={0.7}>
                                <ThemedText style={styles.photoSettingsActionBtnGhostText}>
                                  {t('home.photo.newCandidate.keep')}
                                </ThemedText>
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}
                        <View style={styles.photoSettingsActionsRow}>
                          <TouchableOpacity
                            style={styles.photoSettingsActionBtn}
                            onPress={handleTakeProductPhoto}
                            accessibilityRole="button"
                            activeOpacity={0.7}>
                            <ThemedText style={styles.photoSettingsActionBtnText}>
                              {t('home.photo.take')}
                            </ThemedText>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.photoSettingsActionBtn, styles.photoSettingsActionBtnGhost]}
                            onPress={handleChangePhoto}
                            accessibilityRole="button" hitSlop={{ top: 4, bottom: 4 }}
                            activeOpacity={0.7}>
                            <ThemedText style={styles.photoSettingsActionBtnGhostText}>{t('home.photo.other')}</ThemedText>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  )}

                  <View style={styles.saveSettingsDivider} />

                  <View style={styles.saveSettingsSection}>
                    <ThemedText style={styles.saveSettingsSectionLabel}>{t('home.saveTarget.label')}</ThemedText>
                    <View style={styles.saveTargetSegment}>
                      <TouchableOpacity
                        style={[
                          styles.saveTargetSegmentBtn,
                          !saveAsPurchased && styles.saveTargetSegmentBtnCandidateActive,
                        ]}
                        onPress={() => setSaveAsPurchased(false)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: !saveAsPurchased }}
                        activeOpacity={0.8}>
                        <ThemedText
                          style={[
                            styles.saveTargetSegmentText,
                            !saveAsPurchased && styles.saveTargetSegmentTextCandidateActive,
                          ]}>
                          {t('home.saveTarget.candidate')}
                        </ThemedText>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.saveTargetSegmentBtn,
                          saveAsPurchased && styles.saveTargetSegmentBtnPurchasedActive,
                        ]}
                        onPress={() => setSaveAsPurchased(true)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: saveAsPurchased }}
                        activeOpacity={0.8}>
                        <ThemedText
                          style={[
                            styles.saveTargetSegmentText,
                            saveAsPurchased && styles.saveTargetSegmentTextPurchasedActive,
                          ]}>
                          {t('home.saveTarget.purchased')}
                        </ThemedText>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </View>

              {/* 読み取った文字（折りたたみ・全文コピーはここに）。確認用のため保存導線より下に置く。 */}
              {!isWeb && ocrResult != null && (
                <View>
                  <TouchableOpacity
                    style={styles.ocrRawToggle}
                    onPress={() => setOcrRawExpanded((v) => !v)}
                    accessibilityRole="button"
                    hitSlop={{ top: 5, bottom: 5 }}
                    accessibilityState={{ expanded: ocrRawExpanded }}
                    activeOpacity={0.7}>
                    {ocrRawExpanded
                      ? <LineIcon name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }} color={color.muted} size={12} />
                      : <LineIcon name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} color={color.muted} size={12} />}
                    <ThemedText style={styles.ocrRawToggleText}>
                      {ocrRawExpanded ? t('home.ocrRaw.expanded') : t('home.ocrRaw.collapsed')}
                    </ThemedText>
                  </TouchableOpacity>
                  {ocrRawExpanded && (
                    <View style={styles.ocrSection}>
                      <ThemedText style={styles.ocrRawText} selectable>
                        {ocrResult.raw || t('home.ocrRaw.none')}
                      </ThemedText>
                      {/* 読み取った文字が無い時はコピーを出さない（空を写すと、入力済みのメモが消えるため。H-X80） */}
                      {ocrResult.raw.trim() !== '' && (
                        <TouchableOpacity
                          style={styles.ocrCopyBtn}
                          onPress={handleCopyRawToMemo}
                          accessibilityRole="button"
                          hitSlop={{ top: 7, bottom: 7 }}
                          activeOpacity={0.75}>
                          <ThemedText style={styles.ocrCopyBtnText}>
                            {t('home.ocrRaw.copyToMemo')}
                          </ThemedText>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              )}

              {/* 保存上限（無料版）。初回MVPは上限を露出しないためSHOW_PROで非表示（P0-03） */}
              {showNearSaveLimit && (
                <SaveLimitBanner currentCount={totalCount} isPro={isPro} />
              )}

              {/* 保存ボタン（カードの主役アクション）。
                  OCR成功時は固定フッターへ移すため、ここでは非表示（重複回避）。 */}
              {!showFooter && (
                <PrimaryButton
                  title={
                    canSave
                      ? t(saveAsPurchased ? 'home.save.purchasedWithAmount' : 'home.save.candidateWithAmount', { amount: formatHomeAmount(jpyAmount, homeCurrency) })
                      : saveAsPurchased
                        ? t('home.save.asPurchased')
                        : t('home.save.asCandidate')
                  }
                  onPress={handleSaveCandidate}
                  disabled={saveDisabled}
                  loading={isSaving}
                />
              )}

              {/* 保存しないで次を撮る（v2 secondary・撮影に戻る）。
                  固定フッター表示時はフッター内に置くため、ここでは非表示。 */}
              {ocrResult != null && !showFooter && (
                <TouchableOpacity
                  style={styles.nextShotBtn}
                  onPress={handleRescan}
                  hitSlop={{ top: 5, bottom: 5 }}
                  accessibilityRole="button"
                  activeOpacity={0.7}>
                  <ThemedText style={styles.nextShotText}>{t('home.save.skipNext')}</ThemedText>
                </TouchableOpacity>
              )}
            </SectionCard>
            </View>
            )}

            {/* 下部：小さな予算サマリー ＋ 手入力サブ導線（撮影前のみ。結果パネル表示中は隠す）。
                横1列のコンパクトバー（見本準拠）。カード化はせず、テキストのみで構成する。 */}
            {activeTrip && !showInputCard && (
              <View style={styles.bottomSummary}>
                <View style={styles.bottomSummaryLeft}>
                  <ThemedText style={styles.bottomSummaryText} numberOfLines={1}>
                    {t('home.summary.remainingLabel')}{' '}
                    <ThemedText style={styles.bottomSummaryValue}>
                      {tripBudgetJpy > 0 ? formatHomeAmount(stats.remainingBudget, homeCurrency) : '—'}
                    </ThemedText>
                  </ThemedText>
                  <ThemedText style={styles.bottomSummarySep}>|</ThemedText>
                  {/* 無料枠が残り少ない時は「今日N件」より残り保存件数を優先して見せる。
                      入力カード内のバナーは撮影・手入力中しか出ないため、
                      通常のホーム画面でも7件目以降に気付けるようにする。 */}
                  {showNearSaveLimit ? (
                    <ThemedText style={styles.bottomSummaryText} numberOfLines={1}>
                      {t('home.summary.saveLabel')}{' '}
                      <ThemedText style={[styles.bottomSummaryValue, styles.bottomSummaryWarn]}>
                        {t('home.summary.slotsLeft', { count: saveSlotsLeft })}
                      </ThemedText>
                    </ThemedText>
                  ) : (
                    <ThemedText style={styles.bottomSummaryText} numberOfLines={1}>
                      {t('home.summary.todayLabel')}{' '}
                      <ThemedText style={styles.bottomSummaryValue}>{t('count.records', { count: todayCount })}</ThemedText>
                    </ThemedText>
                  )}
                </View>
                <TouchableOpacity style={styles.bottomSummaryActionBox} onPress={openManualInput} accessibilityRole="button" hitSlop={8} activeOpacity={0.7}>
                  <LineIcon name={{ ios: 'pencil', android: 'edit', web: 'edit' }} color={color.primary} size={14} />
                  <ThemedText style={styles.bottomSummaryAction} numberOfLines={1}>
                    {t('home.summary.manualEntry')}
                  </ThemedText>
                </TouchableOpacity>
              </View>
            )}

          </View>
        </ScrollView>
      </SafeAreaView>

      {/* 価格OCR・結果確認中のみ表示する画面下固定の保存フッター（縦長緩和）。
          下タブの上に収まる位置。価格未選択でも消さず保存ボタンだけ disabled。保存処理は既存ハンドラを呼ぶだけ。 */}
      {showFooter && (
        <View style={styles.saveFooter}>
          <PrimaryButton
            title={
              canSave
                ? t(saveAsPurchased ? 'home.save.purchasedWithAmount' : 'home.save.candidateWithAmount', { amount: formatHomeAmount(jpyAmount, homeCurrency) })
                : saveAsPurchased
                  ? t('home.save.asPurchased')
                  : t('home.save.asCandidate')
            }
            onPress={handleSaveCandidate}
            disabled={saveDisabled}
            loading={isSaving}
          />
          {ocrResult != null && (
            <TouchableOpacity
              style={styles.footerNextShot}
              onPress={handleRescan}
              accessibilityRole="button"
              hitSlop={{ top: 2, bottom: 12 }}
              activeOpacity={0.7}>
              <ThemedText style={styles.footerNextShotText}>{t('home.save.skipNext')}</ThemedText>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* 保存写真プレビュー */}
      {pendingPhotoUri != null && Platform.OS !== 'web' && (
        <Modal
          visible={photoPreviewVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setPhotoPreviewVisible(false)}>
          <View style={styles.photoPreviewOverlay}>
            <ScrollView
              key={photoPreviewVisible ? 'preview-open' : 'preview-closed'}
              style={styles.photoPreviewScroll}
              contentContainerStyle={styles.photoPreviewScrollContent}
              minimumZoomScale={1}
              maximumZoomScale={3}
              centerContent
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}>
              <Image
                source={{ uri: pendingPhotoUri }}
                style={styles.photoPreviewImage}
                contentFit="contain"
              />
            </ScrollView>
            <TouchableOpacity
              style={styles.photoPreviewCloseBtn}
              onPress={() => setPhotoPreviewVisible(false)}
              accessibilityRole="button"
              hitSlop={{ top: 6, bottom: 6 }}
              activeOpacity={0.75}>
              <ThemedText style={styles.photoPreviewCloseBtnText}>{t('common.close')}</ThemedText>
            </TouchableOpacity>
          </View>
        </Modal>
      )}

      {/* 読み取った値札の拡大表示（OCR確認用・contain・暗背景）。
          ※ピンチズーム/ドラッグは将来TODO。今回は contain 表示と閉じる導線のみ。 */}
      {ocrPreviewUri != null && Platform.OS !== 'web' && (
        <Modal
          visible={ocrPhotoZoomVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setOcrPhotoZoomVisible(false)}>
          <View style={styles.photoPreviewOverlay}>
            <ScrollView
              key={ocrPhotoZoomVisible ? 'ocr-zoom-open' : 'ocr-zoom-closed'}
              style={styles.photoPreviewScroll}
              contentContainerStyle={styles.photoPreviewScrollContent}
              minimumZoomScale={1}
              maximumZoomScale={3}
              centerContent
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}>
              <Image
                source={{ uri: ocrPreviewUri }}
                style={styles.photoPreviewImage}
                contentFit="contain"
              />
            </ScrollView>
            <TouchableOpacity
              style={styles.photoPreviewCloseBtn}
              onPress={() => setOcrPhotoZoomVisible(false)}
              accessibilityRole="button"
              hitSlop={{ top: 6, bottom: 6 }}
              activeOpacity={0.75}>
              <ThemedText style={styles.photoPreviewCloseBtnText}>{t('common.close')}</ThemedText>
            </TouchableOpacity>
          </View>
        </Modal>
      )}

      {/* 保存写真アクションシート（メイン画面・Alert置換）。
          閉じている時は描画しない＝透明Modal/backdropがタップを奪わないようにする。 */}
      {photoSheetVisible && (
      <ActionSheet visible={photoSheetVisible} onClose={() => setPhotoSheetVisible(false)} scroll>
        <View style={styles.photoSheetGrabber} />
        <ThemedText style={styles.photoSheetTitle}>{t('home.photoSheet.title')}</ThemedText>
        <ThemedText style={styles.photoSheetSubtitle}>
          {t('home.photoSheet.subtitle')}
        </ThemedText>
        <View style={styles.photoSheetList}>
          <TouchableOpacity
            style={styles.photoSheetRow}
            onPress={() => closeSheetThen(handlePickPhotoFromLibrary)}
            accessibilityRole="button"
            activeOpacity={0.7}>
            <ThemedText style={styles.photoSheetRowText}>{t('home.photoSheet.pickFromLibrary')}</ThemedText>
          </TouchableOpacity>
          {ocrPhotoUri != null && (
            <TouchableOpacity
              style={styles.photoSheetRow}
              onPress={() => closeSheetThen(handleUseOcrPhoto)}
              accessibilityRole="button"
              activeOpacity={0.7}>
              <ThemedText style={styles.photoSheetRowText}>{t('home.photoSheet.useOcrPhoto')}</ThemedText>
            </TouchableOpacity>
          )}
          {pendingPhotoUri != null && (
            <TouchableOpacity
              style={styles.photoSheetRow}
              onPress={() => closeSheetThen(handleRemovePhoto)}
              accessibilityRole="button"
              activeOpacity={0.7}>
              <ThemedText style={styles.photoSheetRowText}>{t('home.photoSheet.removePhoto')}</ThemedText>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.photoSheetRow, styles.photoSheetRowCancel]}
            onPress={() => setPhotoSheetVisible(false)}
            accessibilityRole="button"
            activeOpacity={0.7}>
            <ThemedText style={[styles.photoSheetRowText, styles.photoSheetRowTextCancel]}>
              {t('common.cancel')}
            </ThemedText>
          </TouchableOpacity>
        </View>
      </ActionSheet>
      )}

      {/* 保存成功トースト（Alertではない軽量通知・1.5秒程度で自動的に消える）。
          画面のリセット・スクロールとは無関係に最前面へ固定表示する。 */}
      {/* 値札の読み取りの結果と失敗を 1 回ずつ（始まりはカメラの側） */}
      {scanSpoken != null && (
        <Announce
          key={scanSpoken.id}
          // 他のタブへ移った後に終わった結果は読まず、戻った時（結果は画面に残っている）に 1 回読む
          hold={!isCameraFocused}
          message={scanSpoken.prices > 0
            ? t('camera.done')
            : ocrFailView(scanSpoken.currency).unsupported ? t('camera.ocrUnsupported.title') : t('home.ocrFail.title')}
        />
      )}
      <Toast
        message={toastMessage}
        caption={toastCaption ?? undefined}
        onHide={hideToast}
        style={{ top: insets.top + 8 }}
        quiet={!isCameraFocused}
      />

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

// [検証] Vision OCR比較パネルの1アーム行。__DEV__限定。本番ビルドのUI・保存フローとは無関係。
function VisionBenchmarkArmRow({
  arm,
  result,
  disabled,
  monoFont,
  onRun,
}: {
  arm: VisionOcrBenchmarkArmDefinition;
  result: VisionOcrBenchmarkResult | undefined;
  disabled: boolean;
  monoFont: string;
  onRun: () => void;
}) {
  const status = result?.status ?? 'idle';
  const statusLabel =
    status === 'idle' ? '未実行'
    : status === 'running' ? '実行中…'
    : status === 'success' ? '成功'
    : '失敗';
  const statusColor =
    status === 'idle' ? '#8b949e'
    : status === 'running' ? '#e6c15c'
    : status === 'success' ? '#7ee6a8'
    : '#f28b82';

  const detailText = (() => {
    if (status === 'error') {
      return '[Error] ' + (result?.errorCode ? result.errorCode + ': ' : '') + (result?.errorMessage ?? '');
    }
    if (status !== 'success') return '';
    const lineConfLines =
      result?.lineConfidences && result.lineConfidences.length > 0
        ? '[LineConfidence]\n' +
          result.lineConfidences.map((l) => `${l.confidence.toFixed(2)}  ${l.text}`).join('\n')
        : '';
    return [
      '[Settings] level=' + (result?.recognitionLevel ?? '-') +
        ' correction=' + String(result?.usesLanguageCorrection) +
        ' autoDetect=' + String(result?.automaticallyDetectsLanguage) +
        ' minHeight=' + String(result?.minimumTextHeight),
      '[Languages] requested=' + JSON.stringify(result?.requestedLanguages ?? []),
      '[elapsedMs] js=' + result?.elapsedMs +
        (result?.nativeElapsedMs != null ? ' native=' + result.nativeElapsedMs.toFixed(1) : ''),
      '[FullText]\n' + (result?.fullText || '(空)'),
      '[PriceCandidates] ' + JSON.stringify(result?.priceCandidates ?? []),
      '[MemoLines] ' + JSON.stringify(result?.memoLines ?? []),
      lineConfLines,
    ].filter(Boolean).join('\n\n');
  })();

  return (
    <View style={{ marginBottom: 8, borderTopWidth: 1, borderTopColor: '#21262d', paddingTop: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <ThemedText style={{ fontSize: 11, color: '#e6edf3', flex: 1 }} numberOfLines={1}>
          {arm.label}
        </ThemedText>
        <ThemedText style={{ fontSize: 10, color: statusColor, marginRight: 8 }}>{statusLabel}</ThemedText>
        <TouchableOpacity
          disabled={disabled || status === 'running'}
          onPress={onRun}
          accessibilityRole="button"
          style={{
            backgroundColor: disabled || status === 'running' ? '#333' : '#30363d',
            borderRadius: 4,
            paddingHorizontal: 8,
            paddingVertical: 4,
          }}
          activeOpacity={0.75}>
          <ThemedText style={{ fontSize: 10, color: '#fff' }}>実行</ThemedText>
        </TouchableOpacity>
      </View>
      {arm.note && (
        <ThemedText style={{ fontSize: 9, color: '#8b949e', marginTop: 2 }}>{arm.note}</ThemedText>
      )}
      {detailText.length > 0 && (
        <ScrollView
          nestedScrollEnabled
          style={{ maxHeight: 160, marginTop: 4, backgroundColor: '#0a0c10', borderRadius: 4 }}>
          <ThemedText
            selectable
            style={{ fontSize: 9, color: '#e6edf3', fontFamily: monoFont, padding: 6, lineHeight: 13 }}>
            {detailText}
          </ThemedText>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bgScreen, // v2 地色（#F4F6F5）
  },
  safe: { flex: 1 },
  scrollView: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingTop: 10,
    // 手入力時、下部の保存ボタンが下タブ/ホームインジケータに隠れないための余白。
    // 64だと下タブの実高さを下回り、保存ボタンが隠れてスクロールでも逃げ場がなかったため引き上げた。
    paddingBottom: 120,
    paddingHorizontal: 15, // v2 基準の画面左右余白
  },
  scrollWithFooter: {
    paddingBottom: 150, // 固定フッター（保存CTA＋次を撮る）に隠れないための余白
  },
  container: {
    width: '100%',
    maxWidth: 430,
    alignSelf: 'center',
    gap: 14,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 8, // v2 ヘッダー上余白
  },
  // 旅行が無い時の見出し（旅行名と同じ位置・少し小さく。案内の操作は右のピル）
  noTripTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: color.text,
  },
  headerTripName: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.3,
  },
  rateChip: {
    maxWidth: '60%',
    backgroundColor: color.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  rateChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rateChipText: {
    // 長いレートの文・大きい文字でも末尾の chevron をピルの外へ押し出さない（文字のほうを省略する）
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: color.primaryDark,
    fontVariant: ['tabular-nums'],
  },
  modeSegment: {
    flexDirection: 'row',
    backgroundColor: color.line2,
    borderRadius: radius.chip,
    padding: 3,
    gap: 3,
  },
  modeSegmentBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: DT.radius.sm,
  },
  modeSegmentBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modeSegmentBtnActive: {
    backgroundColor: color.card,
    shadowColor: '#10211F',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  modeSegmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: color.muted,
  },
  modeSegmentTextActive: {
    color: color.text,
    fontWeight: '700',
  },
  // 撮影後の「読み取った値札」静止プレビュー（OCR確認用・指でドラッグ可・保存写真とは別）
  ocrPhotoPreview: {
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: radius.card,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  ocrPhotoPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
  },
  ocrPhotoPreviewLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
  },
  ocrPhotoPreviewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  ocrPhotoPreviewZoom: {
    fontSize: 13,
    fontWeight: '700',
    color: color.primary,
  },
  ocrPhotoPreviewRescan: {
    fontSize: 13,
    fontWeight: '700',
    color: color.primary,
  },
  // 商品写真モード（captureMode==='photo'）のパネル
  productPanel: {
    gap: spacing.md,
  },
  productPurposeBanner: {
    flexDirection: 'row',
    backgroundColor: color.candidateSoft2,
    borderWidth: 1,
    borderColor: color.candidateBorder,
    borderRadius: radius.chip,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  productPurposeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    color: color.candidateText,
  },
  productShutterBtn: {
    minHeight: 52,
    borderRadius: radius.button,
    backgroundColor: color.productShutter, // チャコール（teal CTAと区別・純黒不可）
    alignItems: 'center',
    justifyContent: 'center',
    // 弱い影（CTAグローは使わない）
    shadowColor: '#10211F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 3,
  },
  productShutterText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#fff',
  },

  ocrCard: {
    gap: spacing.md,
  },
  // OCR結果＋保存を1枚にまとめた結果パネル
  resultPanel: {
    gap: 10,
  },
  // ヒーロー右上の「金額を修正」（手入力パネルの開閉）
  heroEditLink: {
    position: 'absolute',
    top: 0,
    right: 0,
    zIndex: 2,
    paddingVertical: 2,
    paddingLeft: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heroEditLinkText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: color.primary,
  },
  // 円換算ヒーロー（パネル最上部の主役）＋ 残予算pill
  heroBlock: {
    gap: 6,
    position: 'relative',
    marginBottom: -6,
  },
  heroJpy: {
    alignItems: 'flex-start',
  },
  heroJpyLabel: {
    ...typography.overline,
    color: color.muted,
    marginBottom: spacing.xs,
  },
  // 円価格（主役・左）とレート補足情報（右端）を分ける。alignSelf:'stretch'でヒーロー全幅を確保し、
  // justifyContent:'space-between'で右端へ逃がす（stretchがないとrowが内容幅にしか広がらず右に逃げない）
  heroValueRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
  },
  heroJpyValue: {
    fontSize: 44,
    lineHeight: 46,
    fontWeight: '700',
    letterSpacing: -1.6,
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  // 小さい金額用：外貨額・レートの2行を右端でまとめる（主役の円価格と窮屈に並べない）
  heroRateSubWrap: {
    alignItems: 'flex-end',
    flexShrink: 1,
    paddingLeft: 12,
    paddingBottom: 2,
  },
  heroRateSub: {
    fontSize: 13,
    fontWeight: '500',
    color: color.muted,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  // 大きい金額用：外貨額＋レートを1行にまとめ、縦を無駄に使わない
  heroRateSubInline: {
    fontSize: 13,
    fontWeight: '500',
    color: color.muted,
    paddingLeft: 12,
    paddingBottom: 2,
    fontVariant: ['tabular-nums'],
  },
  heroPlaceholderValue: {
    fontSize: 44,
    lineHeight: 46,
    fontWeight: '700',
    color: color.faint2,
    letterSpacing: -1.6,
  },
  heroPlaceholderHint: {
    fontSize: 12,
    fontWeight: '500',
    color: color.muted,
    marginTop: 2,
  },
  budgetPill: {
    alignSelf: 'flex-start',
    backgroundColor: color.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  budgetPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: color.primaryDark,
    fontVariant: ['tabular-nums'],
  },
  // 金額の手入力（コンパクト編集パネル）。淡背景の囲みで「フォーム」ではなく「調整パネル」に見せる
  editPanel: {
    backgroundColor: color.bgScreen,
    borderRadius: radius.chip,
    padding: spacing.md,
    gap: spacing.sm,
  },
  editPanelHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 6,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  editPanelTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.4,
  },
  // 「キーボードを閉じる」「閉じる」を並べる（両方出る場合のみ間隔をあける）
  editPanelHeadActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginLeft: 'auto',
    alignItems: 'center',
    gap: 12,
  },
  editPanelClose: {
    fontSize: 12.5,
    fontWeight: '700',
    color: color.primary,
  },
  // OCR成功時の逆換算への補助リンク（円から入力する / 外貨から入力する）
  reverseLink: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  reverseLinkText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: color.primary,
  },
  // OCR成功時の画面下固定 保存フッター
  saveFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    paddingHorizontal: 15,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 4,
    ...shadow.card,
  },
  footerNextShot: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  footerNextShotText: {
    fontSize: 13,
    fontWeight: '700',
    color: color.body,
  },
  nextShotBtn: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  nextShotText: {
    fontSize: 13,
    fontWeight: '700',
    color: color.body,
  },
  ocrSectionWrap: {
    gap: 4,
  },
  ocrSection: {
    gap: 6,
  },
  ocrSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.5,
  },
  ocrSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  // 見出しラベル＋畳んだ時のサブ情報（選択中の金額／追加済み件数）
  ocrSectionLabelGroup: {
    flex: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  // 「さらに◯件」と「閉じる／候補を見る」を並べる
  ocrSectionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  ocrSectionMore: {
    fontSize: 12,
    fontWeight: '700',
    color: color.primary,
  },
  ocrPriceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: -4,
  },
  // 価格候補カード：未選択＝白地+薄いグレー枠、選択中＝淡いミント地+ティール枠+チェック（塗りつぶしは使わない）
  priceCard: {
    flexBasis: '31%',
    flexGrow: 0,
    alignItems: 'center',
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.line,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 2,
  },
  priceCardSelected: {
    backgroundColor: color.primarySoft,
    borderColor: color.primary,
  },
  priceCardForeign: {
    color: color.text,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  priceCardForeignSelected: {
    color: color.primaryDark,
  },
  priceCardJpy: {
    color: color.body,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  priceCardJpySelected: {
    color: color.primaryDark,
  },
  // 価格候補を閉じている時の「選択中ボックス」。保存ボタン(primary/teal)と区別するため青系で統一する
  priceSelectedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#EAF4FF',
    borderRadius: radius.chip,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  priceSelectedBoxLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1C6EA6',
  },
  priceSelectedBoxValue: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    color: '#1C6EA6',
    fontVariant: ['tabular-nums'],
  },
  ocrFailBlock: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  ocrFailIconWrap: {
    width: 56,
    height: 56,
    borderRadius: radius.card,
    backgroundColor: color.candidateSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ocrFailTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: color.text,
    textAlign: 'center',
  },
  ocrFailDesc: {
    fontSize: 12.5,
    lineHeight: 19,
    fontWeight: '500',
    color: color.muted,
    textAlign: 'center',
  },
  ocrFailPrimary: {
    alignSelf: 'stretch',
    marginTop: spacing.xs,
  },
  ocrFailSubRow: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    gap: spacing.sm,
  },
  ocrFailSubBtn: {
    flex: 1,
  },
  // メモ候補（横並びチップ）。未選択＝淡teal地に＋、選択済み＝濃teal地に白文字✓。価格候補カードと同系統の見せ方
  // alignItems: 'flex-start' … 訳文付き（2段）と原文のみ（1段）のチップが同じ行に並んでも、
  // 1段側が2段側の高さへ引き伸ばされないようにする
  ocrMemoChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 8,
  },
  memoChip: {
    maxWidth: '70%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.chip,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
  },
  memoChipAdded: {
    backgroundColor: color.primaryDark,
    borderColor: color.primaryDark,
  },
  memoChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: color.primaryDark,
  },
  memoChipTextAdded: {
    color: '#fff',
  },
  // 訳文を主表示にしたときの補助行（OCR原文）。主表示より一段小さく・弱くして高さを増やしすぎない
  memoChipSubText: {
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 15,
    color: color.muted,
  },
  memoChipSubTextAdded: {
    color: color.primaryAccent,
  },
  // メモ候補を閉じている時の「追加済みメモ」ボックス（「追加済みN件」だけで終わらせず中身を見せる）
  addedMemoBox: {
    backgroundColor: color.candidateSoft,
    borderRadius: radius.chip,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  addedMemoBoxLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: color.candidateText,
  },
  addedMemoChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  addedMemoChip: {
    maxWidth: '70%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.chip,
    backgroundColor: color.candidateStrong,
  },
  addedMemoChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#fff',
  },
  addedMemoMore: {
    fontSize: 12,
    fontWeight: '700',
    color: color.candidateText,
  },
  ocrRawToggle: {
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ocrRawToggleText: {
    flexShrink: 1,
    fontSize: 12,
    color: color.muted,
    fontWeight: '600',
  },
  ocrRawText: {
    fontSize: 12,
    color: color.body,
    lineHeight: 18,
  },
  ocrCopyBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: color.primary,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 4,
  },
  ocrCopyBtnText: {
    fontSize: 12,
    color: color.primary,
    fontWeight: '600',
  },

  cardDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.line2,
  },
  inputModeRow: {
    flexDirection: 'row',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: color.line,
    overflow: 'hidden',
  },
  inputModeBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
  },
  inputModeBtnActive: {
    backgroundColor: color.primary,
  },
  inputModeBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: color.body,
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
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '700',
    color: color.text,
  },
  inputAmountField: {
    flex: 1,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '800',
    letterSpacing: -0.5,
    color: color.text,
    paddingVertical: 0,
  },
  // 保存の設定パネルの見出し（カードの外、上に置く）
  saveSettingsHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.4,
  },
  // 保存の設定カード（メモ／写真／保存先を1枚にまとめ、区切り線で行を整理する）
  saveSettingsCard: {
    backgroundColor: color.bgScreen,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.md,
  },
  saveSettingsDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.line2,
  },
  saveSettingsSection: {
    paddingVertical: spacing.sm,
    gap: 6,
  },
  saveSettingsSectionLabelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 4,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // 下の行へ回った時も右端
  saveSettingsSectionLabelEnd: { marginLeft: 'auto' },
  saveSettingsSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.4,
  },
  // 「任意」であることを見出し右に添え、未選択のまま保存してよいと分かるようにする
  saveSettingsOptionalHint: {
    fontSize: 11.5,
    fontWeight: '600',
    color: color.faint2,
  },
  memoDeleteBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: color.muted,
  },
  memoInputInline: {
    fontSize: 14,
    color: color.text,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.inputBorder,
    borderRadius: radius.chip,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  photoSettingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  photoSettingsThumbWrap: {
    width: 72,
    height: 72,
    borderRadius: radius.chip,
    backgroundColor: color.line2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoSettingsInfo: {
    flex: 1,
    gap: 4,
  },
  photoSettingsRowText: {
    fontSize: 14,
    fontWeight: '700',
    color: color.text,
  },
  photoSettingsHint: {
    fontSize: 11.5,
    fontWeight: '500',
    color: color.muted,
  },
  photoExcludeLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: color.muted,
  },
  photoSettingsActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  photoSettingsActionBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: radius.chip,
    backgroundColor: color.primarySoft,
  },
  photoSettingsActionBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: color.primaryDark,
  },
  photoSettingsActionBtnGhost: {
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.line,
  },
  photoSettingsActionBtnGhostText: {
    fontSize: 13,
    fontWeight: '700',
    color: color.body,
  },
  newPhotoCandidateBanner: {
    backgroundColor: color.candidateSoft2,
    borderWidth: 1,
    borderColor: color.candidateBorder,
    borderRadius: radius.chip,
    padding: spacing.md,
    gap: spacing.sm,
  },
  newPhotoCandidateText: {
    fontSize: 12,
    fontWeight: '600',
    color: color.candidateText,
  },
  newPhotoCandidateCompareRow: {
    flexDirection: 'row',
    gap: 12,
  },
  newPhotoCandidateCompareCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  // 比較サムネの置き場（56×56）。写真は写真の形の枠（FitPhoto）で中央に置くので、左右の列で高さが揃う
  newPhotoCandidateThumbWrap: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 写真が無いときのアイコン枠
  newPhotoCandidateThumbEmpty: {
    width: 56,
    height: 56,
    borderRadius: radius.chip,
    backgroundColor: color.line2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newPhotoCandidateCompareLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: color.candidateText,
    textAlign: 'center',
  },

  // 横1列のコンパクトバー（カード化しない・見本準拠）。camera-stage直下の間隔も少し詰める。
  bottomSummary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 4,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 3,
    paddingVertical: 4,
    marginTop: -6,
  },
  bottomSummaryLeft: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  bottomSummarySep: {
    fontSize: 12,
    color: color.inputBorder,
  },
  bottomSummaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  bottomSummaryValue: {
    fontSize: 12,
    fontWeight: '700',
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  // 残り保存件数は候補色（アンバー系）で軽く注意を引く。赤（danger）は使わず煽らない
  bottomSummaryWarn: { color: color.candidateStrong },
  // 下の行へ回った時も右端
  bottomSummaryActionBox: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 },
  bottomSummaryAction: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: color.primary,
  },

  judgmentSection: {
    gap: 10,
    alignItems: 'stretch',
  },
  // 保存先（候補/購入済みの2択を大きめセグメントで切り替える）
  saveTargetSegment: {
    flexDirection: 'row',
    backgroundColor: color.line2,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  saveTargetSegmentBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.pill,
    backgroundColor: 'transparent',
  },
  saveTargetSegmentBtnCandidateActive: {
    backgroundColor: statusColor.candidate.badgeBg,
    ...shadow.card,
  },
  saveTargetSegmentBtnPurchasedActive: {
    backgroundColor: statusColor.purchased.badgeBg,
    ...shadow.card,
  },
  saveTargetSegmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: color.muted,
  },
  saveTargetSegmentTextCandidateActive: {
    color: statusColor.candidate.text,
    fontWeight: '700',
  },
  saveTargetSegmentTextPurchasedActive: {
    color: statusColor.purchased.text,
    fontWeight: '700',
  },
  // 保存内容カードの外に置く弱いテキストリンク（区切り線は付けず目立たせない）
  resetInputBtn: {
    alignSelf: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  resetInputBtnText: {
    fontSize: 11,
    fontWeight: '500',
    color: color.faint,
  },

  // 保存写真アクションシート
  photoSheetGrabber: {
    alignSelf: 'center',
    width: 38,
    height: 5,
    borderRadius: radius.pill,
    backgroundColor: color.line2,
    marginBottom: spacing.xs,
  },
  photoSheetTitle: {
    ...typography.title,
    color: color.text,
    textAlign: 'center',
  },
  photoSheetSubtitle: {
    ...typography.body,
    color: color.muted,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: spacing.md,
  },
  photoSheetList: {
    gap: spacing.sm,
  },
  photoSheetRow: {
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.card,
    paddingVertical: 15,
    alignItems: 'center',
  },
  photoSheetRowCancel: {
    borderColor: color.inputBorder,
    marginTop: 2,
  },
  photoSheetRowText: {
    fontSize: 15,
    fontWeight: '700',
    color: color.text,
  },
  photoSheetRowTextCancel: {
    color: color.body,
  },

  photoPreviewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: DT.spacing.xl,
  },
  photoPreviewScroll: {
    width: '100%',
    height: '75%',
  },
  photoPreviewScrollContent: {
    flexGrow: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPreviewImage: {
    width: '100%',
    height: '100%',
  },
  photoPreviewCloseBtn: {
    marginTop: DT.spacing.xl,
    paddingHorizontal: DT.spacing.xl,
    paddingVertical: DT.spacing.sm,
    borderRadius: DT.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  photoPreviewCloseBtnText: {
    fontSize: DT.fontSize.md,
    fontWeight: DT.fontWeight.semibold,
    color: '#fff',
  },
});
