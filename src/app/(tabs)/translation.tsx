/**
 * 専用翻訳ページ（初版）。自由入力テキストを任意のsource→targetで翻訳する。
 *
 * 既存のOCRメモ候補翻訳（`(tabs)/index.tsx` → `translation-service.ts`）とは
 * **完全に独立した並列経路**で、あちらのコードには一切触れていない。
 *
 * ■ TranslationHostの安全規約（最重要）
 * native側の`TabirateTranslationRegistry`は**weak参照を1つだけ**保持し（last-register-wins）、
 * 一度マウントされたホストViewは再registerされない。そのため、カメラ画面のホストが生きたまま
 * この画面のホストが登録を奪い、こちらが先にアンマウントされると、カメラ側のホストが
 * registryから外れたまま（orphan）になり、以後の翻訳がすべて`host_unavailable`で
 * 静かに失敗し続ける。
 * これを避けるため、
 *   - `@/components/translation-host`の`TranslationHost`だけを使う（nativeのホストを直importしない）
 *   - `active`を`useFocusEffect`に厳密に紐づけ、フォーカスが外れたら必ずアンマウントする
 * の2点を守る。カメラ画面（`index.tsx:848`）も同じ規律なので、タブ往復では
 * 常にどちらか一方だけがマウントされた状態になる。
 *
 * ■ 呼んではいけないAPI
 *   - `cancelAll()` / `cancelTranslation()` … nativeの`configuration`がnilのまま残り、
 *     以後の要求がdrainされずPromiseが永久にsettleしなくなる既知の事象がある
 *   - `clearTranslationCaches()` … カメラ画面と共有しているcacheまで消える
 *   - `translateBatch`への独自timeout … 初回のモデルDLは正当に数十秒かかりうる
 * stale結果の遮断は`generationRef`の一致判定のみで行う。
 *
 * ■ 入力方法（2026-10-05 写真・カメラを追加）
 *   - テキスト／音声 … 従来どおり（入力カード＋マイク）
 *   - 写真 … 写真を撮る／選ぶ → 静止画OCR → 段落ごとに翻訳（長文・メニューを落ち着いて読む）
 *   - カメラ … かざした文字をその場で翻訳し、元の文字付近へ重ねる。シャッターで写真翻訳へ
 * 写真・カメラも同じApple Translation（同じ`TranslationHost`）を使い、翻訳処理を別実装しない。
 * カメラはフォーカス中かつカメラ選択中だけマウントする（メインカメラとsessionを同時に動かさない）。
 */
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { isLiveTextPlatformSupported } from '@/components/live-text/LiveTextScanner';
import { LiveTranslationCamera } from '@/components/live-text/LiveTranslationCamera';
import { LocalLanguageRow } from '@/components/live-text/LocalLanguageRow';
import { PhotoTranslationPanel } from '@/components/live-text/PhotoTranslationPanel';
import { PhotoZoomViewer } from '@/components/live-text/PhotoZoomViewer';
import { TranslationHost, isTranslationPlatformSupported } from '@/components/translation-host';
import { EmptyState, ErrorMessage, GhostButton, PrimaryButton, SectionCard, Toast } from '@/components/ui';
import { VoiceSelectSheet } from '@/components/domain/VoiceSelectSheet';
import { AiTranslateEntry } from '@/components/domain/AiTranslateEntry';
import { ColorIcon } from '@/components/domain/ColorIcon';
import { TripTag } from '@/components/domain/TripTag';
import { Announce } from '@/hooks/use-announce';
import { openAppSettings } from '@/lib/open-app-settings';
import { canRetryPhotoTranslation } from '@/lib/photo-translation-core';
import {
  resolveSpeechLocale,
  resolveTtsRate,
  resolveTtsVoiceLanguage,
  resolveVoiceSelection,
  type VoiceLike,
} from '@/config/speech-locales';
import { getLanguageDisplayName } from '@/config/translation-language-names';
import { usePhotoTranslation } from '@/hooks/use-photo-translation';
import { useScreenTranslation } from '@/hooks/use-screen-translation';
import { noticeText, tabFallbackNotice } from '@/lib/translation-notice-core';
import { resolveTabInitialLanguages, tabEnvironmentView } from '@/lib/translation-plan-core';
import { planConversionDisplay, shownConversion } from '@/utils/conversion-display-core';
import { openPhotoViewerUri, shouldReopenPhotoViewer } from '@/lib/photo-zoom-core';
import { useTrips } from '@/hooks/use-trips';
import type { SpeechRecognitionErrorCode } from '@/lib/speech-recognition-service';
import {
  abortRecognition,
  getSpeechRecognitionEnvironment,
  requestSpeechPermissions,
  startRecognition,
  stopRecognition,
} from '@/lib/speech-recognition-service';
import {
  getSpeechSynthesisEnvironment,
  speakText,
  stopSpeaking,
} from '@/lib/speech-synthesis-service';
import {
  MAX_TRANSLATION_INPUT_LENGTH,
  SLOW_TRANSLATION_HINT_MS,
  applyLanguagePick,
  clampInputLength,
  hasTranslatableInput,
  isSameLanguage,
  swapLanguages,
} from '@/lib/text-translation-core';
import { translateFreeText } from '@/lib/text-translation-service';
import type { MemoTranslationErrorCode } from '@/lib/translation-types';
import { getVoicePreferences, setVoicePreference, type VoicePreferences } from '@/lib/tts-voice-preferences';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { type MessageKey, useT } from '@/i18n';
import { color, featureColor, radius, shadow, spacing, translationColor } from '@/theme/tokens';

/** `host_unavailable`の自動リトライまでの待ち時間(ms)。ホストViewの登録が間に合わない一瞬の窓を吸収する */
const HOST_RETRY_DELAY_MS = 250;

/** 訳文がこの長さを超えたら一段小さくする（長文で画面が伸びすぎないように） */
const LONG_RESULT_LENGTH = 120;

/** エラー種別ごとのユーザー向け文言のキー（`cancelled`は利用者に見せないので持たない） */
const ERROR_MESSAGE_KEYS: Record<Exclude<MemoTranslationErrorCode, 'cancelled'>, MessageKey> = {
  unsupported_os: 'translation.error.unsupportedOs',
  unsupported_language: 'translation.error.unsupportedLanguage',
  host_unavailable: 'translation.error.hostUnavailable',
  translation_failed: 'translation.error.failed',
};

/** 音声入力の失敗をユーザー向け文言のキーへ。`aborted`（利用者の停止操作）はここへ来ない */
const SPEECH_ERROR_MESSAGE_KEYS: Record<SpeechRecognitionErrorCode, MessageKey> = {
  permission_denied: 'translation.speechError.permissionDenied',
  service_unavailable: 'translation.speechError.serviceUnavailable',
  network: 'translation.speechError.network',
  no_speech: 'translation.speechError.noSpeech',
  audio_capture: 'translation.speechError.audioCapture',
  language_not_supported: 'translation.speechError.languageNotSupported',
  interrupted: 'translation.speechError.interrupted',
  failed: 'translation.speechError.failed',
};

/**
 * 画面が扱う音声入力エラー。
 * `permission_blocked`だけは設定アプリへの導線を出す（iOSは一度拒否すると
 * アプリ内から再度ダイアログを出せないため、再試行ボタンを置いても必ず失敗する）。
 */
type SpeechScreenError =
  | { kind: 'permission_blocked' }
  | { kind: 'permission_prompt_denied' }
  | { kind: 'recognition'; code: SpeechRecognitionErrorCode };

/** 翻訳の入力方法。音声はテキスト入力カードのマイクから使う */
type InputMode = 'text' | 'photo' | 'camera';

const INPUT_MODE_ITEMS: {
  mode: InputMode;
  labelKey: MessageKey;
  icon: NonNullable<SymbolViewProps['name']>;
}[] = [
  { mode: 'text', labelKey: 'translation.mode.text', icon: { ios: 'keyboard', android: 'keyboard', web: 'keyboard' } },
  { mode: 'photo', labelKey: 'translation.mode.photo', icon: { ios: 'photo.on.rectangle', android: 'image', web: 'image' } },
  { mode: 'camera', labelKey: 'translation.mode.camera', icon: { ios: 'camera.viewfinder', android: 'photo_camera', web: 'photo_camera' } },
];

const INPUT_MODE_SUBTITLE_KEYS: Record<InputMode, MessageKey> = {
  text: 'translation.subtitle.text',
  photo: 'translation.subtitle.photo',
  // 375pt幅（ライブ翻訳が動く最小のiPhone）でも1行に収める。2行になると切替のたびに下の表示がずれる
  camera: 'translation.subtitle.camera',
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function TranslationScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { activeTrip } = useTrips();
  const params = useLocalSearchParams<{ picked?: string; field?: string; other?: string }>();

  /**
   * ユーザーが明示的に選んだ言語。nullの間は旅行設定由来の初期値が使われる。
   * 「旅行設定は初期値としてのみ使う」を、effectでの後追い上書きではなく
   * 優先順位（override → 初期値）で表現している。
   * 一度overrideが入れば、あとから旅行が読み込まれても上書きされない。
   *
   * source/targetを別々のstateにすると、片方だけ選び直した直後は
   * 「触っていない側」がinitialLanguages側の値へ暗黙に結合されたままになる。
   * この状態でswapすると、その「暗黙に結合されたまま」の値を巻き込んで
   * 入れ替えることになり、意図せず旅行設定側の値が re-adopt されうる。
   * 1つのオブジェクトとして持ち、どちらか一方でも触られた時点で
   * 両方を現在の実効値として同時に確定させることで、この結合を断つ。
   */
  const [languageOverride, setLanguageOverride] = useState<{
    source: string | null;
    target: string | null;
  } | null>(null);

  // 入力・結果
  const [inputText, setInputText] = useState('');
  const [resultText, setResultText] = useState<string | null>(null);
  const [resolvedSourceLanguage, setResolvedSourceLanguage] = useState<string | null>(null);

  // 実行状態
  const [isTranslating, setIsTranslating] = useState(false);
  const [errorCode, setErrorCode] = useState<MemoTranslationErrorCode | null>(null);
  const [showSlowHint, setShowSlowHint] = useState(false);

  // 環境（OS可否 → 対応言語）。端末の対応言語はアプリで覚える（メインカメラと同じ入れ物）。読み込み前・読み取りの失敗は null（見え方は core の `tabEnvironmentView`）
  const { screen: translationScreen, environment, reloadSupportedLanguages, localLanguage, chooseLocalLanguage } = useScreenTranslation(
    activeTrip?.base_currency ?? null,
    activeTrip?.id ?? null,
  );
  const { osSupported, supportedLanguages } = tabEnvironmentView(environment);
  // 最初の読みが失敗・一覧が空だった時は、翻訳タブを開いた時に読み直す（成功して一覧がある時は読み直さない）
  useFocusEffect(
    useCallback(() => {
      reloadSupportedLanguages();
    }, [reloadSupportedLanguages]),
  );
  const [isScreenFocused, setIsScreenFocused] = useState(false);
  // 読み上げ用：このタブを離れている間は知らせを読まず、戻った時にまだ出ていれば 1 回読む（isScreenFocused は翻訳の使える端末だけで立つので流用しない）
  const [away, setAway] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setAway(false);
      return () => setAway(true);
    }, []),
  );

  // UI
  const [toast, setToast] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<InputMode>('text');

  // 音声入力（STT）。翻訳のstate群とは独立して持ち、既存の翻訳フローへ影響させない
  const [speechAvailable, setSpeechAvailable] = useState(false);
  const [supportedSpeechLocales, setSupportedSpeechLocales] = useState<string[]>([]);
  const [supportsOnDevice, setSupportsOnDevice] = useState(false);
  const [isListening, setIsListening] = useState(false);
  /** 認識途中の文字列。**inputTextへは書かない**（確定時のみ反映する） */
  const [interimText, setInterimText] = useState('');
  const [speechError, setSpeechError] = useState<SpeechScreenError | null>(null);

  // 読み上げ（TTS）
  const [voices, setVoices] = useState<VoiceLike[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakFailed, setSpeakFailed] = useState(false);
  /** 言語別のmanual voice設定（`tts-voice-preferences.ts`で永続化）。キーが無い言語は自動 */
  const [voicePrefs, setVoicePrefs] = useState<VoicePreferences>({});
  const [voiceSheetVisible, setVoiceSheetVisible] = useState(false);

  /**
   * 非同期翻訳の世代。`index.tsx`の`translationGenerationRef`とは別物（画面ごとに独立）。
   * 遅れて届いた結果を捨てる唯一の手段であり、nativeのcancelには依存しない。
   *
   * **音声機能はこの世代値を使わない・意味を変えない。** STTの stale 遮断は
   * service層のセッションID（`speech-recognition-service.ts`）が担当する。
   */
  const generationRef = useRef(0);
  const slowHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * マイク開始要求の世代。権限ダイアログ（`requestSpeechPermissions`のawait）中に画面を離れた場合、
   * 戻ってきた権限結果で認識を開始しない（離脱後にマイクが勝手に立ち上がる競合の防止）。
   * 翻訳の`generationRef`は翻訳・クリアでも進むため流用せず、マイク専用に持つ
   * （流用すると権限確認中の正当な翻訳操作でマイク開始が捨てられる）。
   */
  const micRequestRef = useRef(0);

  // MARK: - フォーカス連動（TranslationHostのマウント条件）

  useFocusEffect(
    useCallback(() => {
      if (!isTranslationPlatformSupported) return;
      setIsScreenFocused(true);
      return () => {
        setIsScreenFocused(false);
        // 離脱中に返る結果を破棄する（カメラ画面と同じ規律）
        generationRef.current += 1;
        // 世代を進めた結果、実行中だった要求は破棄される。下タブ画面はアンマウントされないため、
        // ここでローディング状態も畳まないと「CTAがspinnerのまま固定」になり、
        // クリア（＝入力も消える）以外に復帰手段が無くなる。入力は残したままidleへ戻す。
        setIsTranslating(false);
        if (slowHintTimerRef.current) {
          clearTimeout(slowHintTimerRef.current);
          slowHintTimerRef.current = null;
        }
        setShowSlowHint(false);

        // 音声入力・読み上げを確実に畳む。`abortRecognition()`はAVAudioSessionの非活性化まで行う
        // （翻訳→カメラ遷移でマイクindicatorやaudio sessionを残さないための要）。
        // どちらも冪等なので、`end`イベント側の後片付けと二重に走っても問題ない。
        setIsListening(false);
        setInterimText('');
        setIsSpeaking(false);
        // 権限確認のawait中に離脱した場合、戻ってきた結果で開始させない
        micRequestRef.current += 1;
        void abortRecognition();
        void stopSpeaking();
      };
    }, []),
  );

  // MARK: - 音声環境の取得（STT可否・認識locale一覧 / TTS voice一覧）

  /*
   * 翻訳の対応言語とは**別の集合**なので、別々に取得して別々に判定する。
   * 「翻訳はできるが音声認識できない言語」が存在するため、翻訳側のsupportedを流用しない。
   * 取得に失敗しても翻訳機能そのものは成立するので、画面は止めずマイク/スピーカーだけ出さない。
   */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [speech, synthesis, savedVoicePrefs] = await Promise.all([
        getSpeechRecognitionEnvironment(),
        getSpeechSynthesisEnvironment(),
        getVoicePreferences(),
      ]);
      if (cancelled) return;
      setSpeechAvailable(speech.available);
      setSupportedSpeechLocales(speech.supportedLocales);
      setSupportsOnDevice(speech.supportsOnDevice);
      setVoices(synthesis.voices);
      setVoicePrefs(savedVoicePrefs);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // MARK: - 初期言語（旅行設定は「初期値」としてのみ使う）

  /**
   * 旅行設定由来の初期言語。通貨hintは実機のsupportedに存在する場合だけ採用される
   * （存在しない値を初期値にすると、言語ピッカーのリストに無い値が選択済みとして表示されてしまう）。
   */
  // 訳元の hint は計画の主な訳元（旅行なしは null）。訳先は表示言語から決めた物（表示 ja は常に ja）で、端末の一覧の先頭へ降りた言語では決めない
  const planTargetLanguage = translationScreen.target?.language ?? null;
  // 訳先が決まるまで（現地の言語の選択・行く国の読み込み中）は言語も決めない（日本語の利用者の式へ落として、そのまま送らせない）
  const { decided } = translationScreen;
  const initialLanguages = useMemo(
    () => (decided ? resolveTabInitialLanguages({ supported: supportedLanguages, plan: translationScreen.plan, targetLanguage: planTargetLanguage }) : null),
    [decided, supportedLanguages, translationScreen.plan, planTargetLanguage],
  );

  const source = languageOverride?.source ?? initialLanguages?.source ?? null;
  const target = languageOverride?.target ?? initialLanguages?.target ?? null;
  // 端末が表示言語へ訳せず訳先を英語にした時の1行（別の訳先を選んだら出さない）
  const fallbackNote = tabFallbackNotice(translationScreen.target, target);

  // 写真翻訳（写真を撮る／選ぶ → 静止画OCR → 段落ごとに翻訳）。翻訳元・翻訳先を変えると同じ写真で訳し直す。
  // やり直し時は翻訳ホストを作り直す（応答が返らない要求の後ろに並び続けないように）
  const [translationHostKey, setTranslationHostKey] = useState(0);
  const resetTranslationHost = useCallback(() => setTranslationHostKey((key) => key + 1), []);
  // 写真翻訳・カメラ翻訳の換算の表示（保存と同じ`resolved.rate`（`resolveTripRate`・設計書 §4-2-3）・旅行の基準通貨。為替の取得はしない）。
  // 出すかどうかは `planConversionDisplay` の1か所で決める。旅行なし・国内（現地通貨＝基準通貨）・基準通貨が読めない旅行は
  // null＝換算を出さない。レートが無い旅行は「レート未設定」（額は出さない）。翻訳そのものは出す
  const tripCurrency = activeTrip?.base_currency;
  const tripRate = useActiveTripRate(activeTrip)?.rate;
  const tripTargetCurrency = activeTrip?.target_currency;
  const conversion = useMemo(
    () =>
      tripCurrency == null
        ? null
        : shownConversion(
            planConversionDisplay(
              { local: tripCurrency, homeRaw: tripTargetCurrency, rate: tripRate, rateAxis: 'trip' },
              tripCurrency,
            ),
          ),
    [tripCurrency, tripRate, tripTargetCurrency],
  );

  const photo = usePhotoTranslation({
    sourceLanguage: source,
    targetLanguage: target,
    priceCurrency: conversion?.local ?? null,
    onResetTranslationHost: resetTranslationHost,
  });

  // 写真翻訳の拡大表示で開いている写真。拡大表示（PhotoZoomViewer）は画面のいちばん外側に置く
  // （写真翻訳パネル＝ScrollViewの中でModalを開くと、TestFlight 1.0.0 (4) の実機で開かなかったため）。
  // 写真を撮り直した・選び直した・クリアした時、写真翻訳以外の入力方法の時は開かない
  const [photoViewerUri, setPhotoViewerUri] = useState<string | null>(null);
  const currentPhotoUri = photo.state.phase === 'idle' ? null : photo.state.uri;
  const openViewerUri = inputMode === 'photo' ? openPhotoViewerUri(photoViewerUri, currentPhotoUri) : null;

  /** 写真のタップ。開いているはずなのに写真をタップできた（＝iOSが表示を断った）時は、閉じてから開き直す */
  function handleOpenPhoto(uri: string) {
    if (shouldReopenPhotoViewer(photoViewerUri, uri)) {
      setPhotoViewerUri(null);
      requestAnimationFrame(() => setPhotoViewerUri(uri));
      return;
    }
    setPhotoViewerUri(uri);
  }

  // MARK: - 言語選択画面からの戻り値（route params）を消費する

  /*
   * route paramsはナビゲーション側が持つ外部状態であり、画面のstateへ取り込むには
   * effect内でのsetStateが避けられない（レンダー中に消費すると`router.setParams`という
   * 副作用をレンダー中に呼ぶことになる）。同期は選択直後の1回だけで、消費後すぐparamsを
   * クリアするため、このルールが警告する連鎖レンダーは発生しない。
   *
   * 「触られなかった側」の値は、この画面のstate/refを一切参照せず、`other`として
   * paramsで往復させて取得する（`openLanguageSelect`→`translation-language-select.tsx`
   * →ここ、という一本の経路）。過去にrefで「直近の実効値」を保持する方式にしたところ、
   * 2回目以降の言語選択（例: sourceをth に変えた後、続けてtargetを選び直す）で、
   * 戻ってきたタイミングによってはrefが旅行設定由来の初期値を指したままになり、
   * 触っていないはずのsourceが巻き戻る不具合が実機で再現した。route paramsという
   * ナビゲーション自体が運ぶデータに乗せることで、どのコンポーネントインスタンスが
   * 戻り値を受け取っても値が一致するようにし、この経路依存の不具合を構造的になくす。
   *
   * 戻り先は、開いた元のこの画面（`dismissTo`）。入力中の文・写真・入力方法は残る。
   * この画面が新しく作られるのは、言語選択の画面を直に開いた時だけで、その時も`other`で触っていない側が届く。
   */
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const picked = params.picked;
    const field = params.field;
    if (typeof picked !== 'string' || picked === '') return;
    if (field !== 'source' && field !== 'target') return;
    const other = typeof params.other === 'string' && params.other !== '' ? params.other : null;

    setLanguageOverride(
      applyLanguagePick(field, picked, field === 'source' ? { source: null, target: other } : { source: other, target: null }),
    );
    // 言語が変わった時点で既存の訳文は古い条件の結果になるため破棄する
    clearResult();
    // 同じ画面へ戻るので、前の言語の音声認識の失敗も下げる（権限の知らせは言語に関係ないので残す）
    setSpeechError((current) => (current?.kind === 'recognition' ? null : current));
    // 消費済みparamsを消し、再フォーカス時に同じ選択が再適用されるのを防ぐ
    router.setParams({ picked: undefined, field: undefined, other: undefined });
  }, [params.picked, params.field, params.other]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // MARK: - 後片付け

  useEffect(() => {
    return () => {
      if (slowHintTimerRef.current) clearTimeout(slowHintTimerRef.current);
      // アンマウント経路でも音声とaudio sessionを残さない（focus cleanupと二重でも冪等）
      void abortRecognition();
      void stopSpeaking();
    };
  }, []);

  /** `stopVoice` が偽の時は読み上げを止めない（読み上げは 1 つを画面どうしで使うので、この画面が読んでいない時は、ほかの画面の分） */
  function clearResult(stopVoice = true) {
    setResultText(null);
    setResolvedSourceLanguage(null);
    setErrorCode(null);
    setShowSlowHint(false);
    // 読み上げ対象の訳文が消えるので、鳴っていれば止める（冪等）
    setIsSpeaking(false);
    setSpeakFailed(false);
    if (stopVoice) void stopSpeaking();
  }

  function stopSlowHintTimer() {
    if (slowHintTimerRef.current) {
      clearTimeout(slowHintTimerRef.current);
      slowHintTimerRef.current = null;
    }
    setShowSlowHint(false);
  }

  // 訳元・訳先の実効値が変わったら（旅行の切り替え・行く国の変更・現地の言語の選び直し）、前の条件の訳を消し、途中の結果も捨てる。
  // 打った原文は残す
  const languagePairKey = `${source}>${target}`;
  const shownPairRef = useRef(languagePairKey);
  useEffect(() => {
    if (shownPairRef.current === languagePairKey) return;
    shownPairRef.current = languagePairKey;
    generationRef.current += 1;
    stopSlowHintTimer();
    setIsTranslating(false);
    clearResult(isSpeaking);
  }, [languagePairKey, isSpeaking]);

  // MARK: - 操作

  function handleChangeInput(next: string) {
    // maxLengthで止まるが、貼り付け経路の取りこぼしに備えて保険をかける
    setInputText(clampInputLength(next));
  }

  function handleSwap() {
    if (source == null || target == null) return;
    // 言語の選択と同じく、前の言語の聞き取りを止める（許可の確認を待っている分も始めない）
    micRequestRef.current += 1;
    setIsListening(false);
    setInterimText('');
    setSpeechError((current) => (current?.kind === 'recognition' ? null : current));
    void abortRecognition();
    // 明示操作なので、以後は旅行設定由来の初期値へ戻さない（両方を同時に確定させる）
    setLanguageOverride(swapLanguages({ source, target }));
    // 入れ替え後の訳文は古い条件の結果なので破棄する
    clearResult();
  }

  function handleClear() {
    generationRef.current += 1; // 実行中の結果が後から入らないようにする
    stopSlowHintTimer();
    setIsTranslating(false);
    setInputText('');
    clearResult();
    // 認識中なら破棄する（入力を消すのに認識だけ走り続けるのを防ぐ）
    setIsListening(false);
    setInterimText('');
    setSpeechError(null);
    void abortRecognition();
  }

  function openLanguageSelect(field: 'source' | 'target') {
    const current = field === 'source' ? source : target;
    // 触っていない側の現在値をotherとして渡す。戻りのroute paramsでそのまま持ち帰ってもらう
    const other = field === 'source' ? target : source;
    router.push({
      pathname: '/translation-language-select',
      params: { field, current: current ?? '', other: other ?? '' },
    });
  }

  async function handleTranslate() {
    if (!canTranslate || source == null || target == null) return;

    const generation = generationRef.current + 1;
    generationRef.current = generation;

    setIsTranslating(true);
    clearResult();

    stopSlowHintTimer();
    slowHintTimerRef.current = setTimeout(() => setShowSlowHint(true), SLOW_TRANSLATION_HINT_MS);

    const request = {
      text: inputText,
      sourceLanguage: source,
      targetLanguage: target,
      generation,
    };

    let result = await translateFreeText(request);

    // ホストViewの登録が間に合わなかっただけの可能性があるため、1回だけ自動リトライする。
    // （タブ画面はアンマウントされないので、復帰直後にCTAを押せる一瞬の窓がある）
    if (result.errorCode === 'host_unavailable' && generationRef.current === generation) {
      await delay(HOST_RETRY_DELAY_MS);
      if (generationRef.current === generation) {
        result = await translateFreeText(request);
      }
    }

    // 世代が進んでいれば、この結果は捨てる（画面離脱・クリア・再実行の後）
    if (result.generation !== generationRef.current) return;

    stopSlowHintTimer();
    setIsTranslating(false);

    if (result.status === 'done') {
      setResultText(result.translatedText ?? '');
      setResolvedSourceLanguage(result.resolvedSourceLanguage ?? null);
      setErrorCode(null);
      return;
    }
    if (result.status === 'cancelled') return; // ユーザーへ見せるエラーではない
    setErrorCode(result.errorCode ?? 'translation_failed');
  }

  async function handleCopy(text: string | null = resultText) {
    if (text == null || text === '') return;
    try {
      const Clipboard = await import('expo-clipboard');
      await Clipboard.setStringAsync(text);
      setToast(t('translation.toast.copied'));
    } catch {
      // native module未搭載のBuild等でも画面をクラッシュさせない
    }
  }

  // MARK: - 入力方法（テキスト・音声／写真／カメラ）

  function handleChangeInputMode(next: InputMode) {
    if (next === inputMode) return;
    // 音声入力中・読み上げ中のまま別の入力方法へ移らない（マイク・audio sessionを残さない）
    if (isListening) {
      setIsListening(false);
      setInterimText('');
      micRequestRef.current += 1;
      void abortRecognition();
    }
    if (isSpeaking) {
      setIsSpeaking(false);
      void stopSpeaking();
    }
    setInputMode(next);
  }

  /** 写真翻訳：カメラで撮る（OSのカメラ画面）。写真はアプリのキャッシュにだけ置き、保存しない */
  async function handleTakePhotoForTranslation() {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          t('home.alert.cameraDenied.title'),
          t('translation.alert.cameraDenied.body'),
          permission.canAskAgain
            ? [{ text: t('common.ok') }]
            : [{ text: t('home.alert.cameraDenied.later'), style: 'cancel' }, { text: t('home.alert.cameraDenied.openSettings'), onPress: () => { void openAppSettings(); } }],
        );
        return;
      }
      const captured = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, allowsEditing: false });
      if (captured.canceled || !captured.assets[0]) return;
      setInputMode('photo');
      photo.start(captured.assets[0].uri);
    } catch (error) {
      if (__DEV__) console.warn('[PhotoTranslation] camera', error);
    }
  }

  /** 写真翻訳：写真ライブラリから選ぶ（選んだ写真のコピーを読むだけで、元の写真は変更しない） */
  async function handlePickPhotoForTranslation() {
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsEditing: false });
      if (picked.canceled || !picked.assets[0]) return;
      setInputMode('photo');
      photo.start(picked.assets[0].uri);
    } catch (error) {
      if (__DEV__) console.warn('[PhotoTranslation] library', error);
    }
  }

  /** カメラ翻訳のシャッター：撮った写真を写真翻訳へ渡す */
  function handleLiveCameraCapture(uri: string) {
    setInputMode('photo');
    photo.start(uri);
  }

  /** 写真から読み取った原文をテキスト入力へ移す（誤読を直してから翻訳し直せるように） */
  function handleUsePhotoTextAsInput(text: string) {
    generationRef.current += 1;
    stopSlowHintTimer();
    setIsTranslating(false);
    clearResult();
    setInputText(clampInputLength(text));
    setInputMode('text');
  }

  // MARK: - 音声入力（STT）

  /**
   * マイクtap。録音中なら停止、そうでなければ権限確認のうえ開始する（toggle）。
   * push-to-talkは採用しない（値札を見ながら話す場面で誤リリースしやすいため）。
   */
  async function handleMicPress() {
    if (isListening) {
      // 停止要求。確定結果は`onFinal`で受け取る
      await stopRecognition();
      return;
    }
    if (speechLocale.status === 'unsupported') return;

    setSpeechError(null);

    const micRequest = micRequestRef.current + 1;
    micRequestRef.current = micRequest;
    const permission = await requestSpeechPermissions();
    // 権限ダイアログ中に画面を離れた／別のマイク操作があった場合は、この要求を破棄する
    if (micRequestRef.current !== micRequest) return;
    if (permission.status === 'unavailable') {
      setSpeechError({ kind: 'recognition', code: 'failed' });
      return;
    }
    if (permission.status === 'denied') {
      // 再度ダイアログを出せるかで文言と導線を変える（出せないのに再試行を促さない）
      setSpeechError(
        permission.canAskAgain ? { kind: 'permission_prompt_denied' } : { kind: 'permission_blocked' },
      );
      return;
    }

    setInterimText('');
    setIsListening(true);

    const started = await startRecognition(
      { locale: speechLocale.locale, preferOnDevice: supportsOnDevice },
      {
        // 途中経過は補助表示のみ。inputTextへは書かない
        onInterim: setInterimText,
        onFinal: (text) => {
          setInterimText('');
          // 確定時だけ入力欄を置換する。1000文字は既存の`clampInputLength`へ載せる
          // （STT専用の上限ロジック・専用警告は作らない）
          setInputText(clampInputLength(text));
        },
        onEnd: () => {
          setIsListening(false);
          setInterimText('');
        },
        onError: (code) => {
          // 権限起因は設定アプリ導線へ寄せる（アプリ内で再要求しても必ず失敗するため）
          setSpeechError(
            code === 'permission_denied'
              ? { kind: 'permission_blocked' }
              : { kind: 'recognition', code },
          );
        },
      },
    );

    if (!started) {
      setIsListening(false);
      setSpeechError({ kind: 'recognition', code: 'failed' });
    }
  }

  function handleOpenSettings() {
    void openAppSettings();
  }

  // MARK: - 読み上げ（TTS）

  /** スピーカーtap。読み上げ中なら停止（同じアイコンでtoggle。専用stopボタンは増やさない） */
  async function handleSpeakerPress(text: string | null = resultText) {
    if (isSpeaking) {
      await stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    if (text == null || text === '') return;

    // manual設定（保存identifier）を優先し、現在のvoices一覧に無ければ自動選択（Enhanced優先）へ
    // fallbackする。試聴（VoiceSelectSheet）と同じ関数を経由し、解決結果を一致させる。
    const manualIdentifier = target != null ? voicePrefs[target] ?? null : null;
    const selection = resolveVoiceSelection(target, manualIdentifier, voices);
    if (selection == null) return;

    setSpeakFailed(false);
    // 言語別の体感速度差をrateで補正する（Human実機確認ベース。voice選択とは独立）
    const rate = resolveTtsRate(target);
    const started = await speakText(
      { text, language: selection.language, voiceIdentifier: selection.voiceIdentifier, rate },
      {
        onStart: () => setIsSpeaking(true),
        onFinish: () => setIsSpeaking(false),
        onError: () => {
          setIsSpeaking(false);
          setSpeakFailed(true);
        },
      },
    );
    if (started === 'failed') {
      setIsSpeaking(false);
      setSpeakFailed(true);
    } else if (started === 'cancelled') {
      // 開始前に停止操作・離脱があった。失敗ではないのでエラー表示しない
      setIsSpeaking(false);
    }
  }

  /**
   * 「読み上げ設定」button押下。シートを開く前にvoices一覧を再取得する。
   * mount時の1回きりの取得のままだと、iOS設定でユーザーがvoiceを追加/削除しても
   * アプリ再起動までピッカーへ反映されないため（シートを開くたびの再取得に留め、
   * 継続的なポーリングは行わない）。
   */
  async function handleOpenVoiceSettings() {
    const synthesis = await getSpeechSynthesisEnvironment();
    setVoices(synthesis.voices);
    setVoiceSheetVisible(true);
  }

  /** VoiceSelectSheetでの選択（`null`＝自動）。画面stateを即時更新し、永続化は非同期で行う */
  function handleSelectVoice(identifier: string | null) {
    if (target == null) return;
    const lang = target;
    setVoicePrefs((prev) => {
      if (identifier == null) {
        return Object.fromEntries(Object.entries(prev).filter(([key]) => key !== lang));
      }
      return { ...prev, [lang]: identifier };
    });
    void setVoicePreference(lang, identifier);
  }

  const handleToastHide = useCallback(() => setToast(null), []);

  // MARK: - 派生値

  const sameLanguage = isSameLanguage(source, target);
  const canTranslate =
    osSupported === true &&
    supportedLanguages != null &&
    supportedLanguages.length > 0 &&
    source != null &&
    target != null &&
    !sameLanguage &&
    hasTranslatableInput(inputText) &&
    !isTranslating;

  /**
   * 音声認識locale。**実機の`getSupportedLocales()`との突き合わせで決まる**
   * （`speech-locales.ts`の静的表は候補を作るだけで、対応可否の正本ではない）。
   * 翻訳の対応言語とは別集合なので、翻訳できてもここがunsupportedになることがある。
   * その場合も**言語選択自体は変更せず、マイクだけを無効化する**。
   */
  const speechLocale = useMemo(
    () => resolveSpeechLocale(source, supportedSpeechLocales),
    [source, supportedSpeechLocales],
  );
  const micUnsupported = speechAvailable && speechLocale.status === 'unsupported' && source != null;
  const canUseMic = speechAvailable && speechLocale.status !== 'unsupported' && !isTranslating;

  /** 読み上げvoice。実機のvoice一覧と突き合わせる（別言語のvoiceへは落とさない） */
  const ttsVoice = useMemo(() => resolveTtsVoiceLanguage(target, voices), [target, voices]);
  const hasResult = resultText != null && resultText !== '';
  const canSpeak = hasResult && ttsVoice.status !== 'unsupported' && !isTranslating;

  // MARK: - 非対応環境

  if (osSupported === false) {
    return (
      <View style={styles.screen}>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <View style={styles.emptyWrap}>
            <EmptyState
              tone="neutral"
              title={t('translation.unavailable.title')}
              body={t('translation.unavailable.body')}
            />
            {/* AI 翻訳は端末の翻訳が無くても使える */}
            <AiTranslateEntry style={styles.aiEntryUnavailable} />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {/* 描画物を持たない透明View。フォーカス中だけマウントする（冒頭の安全規約を参照） */}
      <TranslationHost active={isScreenFocused} instanceKey={translationHostKey} />

      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          // 複数行入力のため、キーボードでCTAが隠れないようinsetを自動調整する（iOS）
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled">

          {/* タイトル（下タブ画面はheaderShown:falseのため画面内に描く） */}
          <View style={styles.titleBlock}>
            {/* 右の札は、入らなければ次の行へ下がる */}
            <View style={styles.titleRow}>
              <View style={styles.titleHead}>
                <ColorIcon
                  name={{ ios: 'character.bubble', android: 'translate', web: 'translate' }}
                  background={featureColor.translation.strong}
                  size={32}
                />
                <ThemedText style={styles.title}>{t('translation.title')}</ThemedText>
              </View>
              {/* 旅行の札。国名は推測で作らず、旅行名と通貨コードだけを出す */}
              {activeTrip && (
                <View style={styles.tripTagWrap}>
                  <TripTag
                    trip={activeTrip}
                    label={t('translation.tripBadge', { name: activeTrip.name, currency: activeTrip.base_currency })}
                    maxWidth={444}
                  />
                </View>
              )}
            </View>
            <ThemedText style={styles.subtitle}>{t(INPUT_MODE_SUBTITLE_KEYS[inputMode])}</ThemedText>
          </View>
          {/* 「現地の言語」の選択（多言語の通貨の旅行だけ。表示 ja × 今の7通貨では出さない） */}
          {localLanguage != null && <LocalLanguageRow choice={localLanguage} onChoose={chooseLocalLanguage} variant="tab" />}

          {/* 言語選択バー（国旗は使わない） */}
          <View style={styles.langBar}>
            <Pressable
              style={({ pressed }) => [styles.langCard, pressed && styles.pressed]}
              onPress={() => openLanguageSelect('source')}
              accessibilityRole="button">
              <ThemedText style={styles.langLabel}>{t('translation.lang.source')}</ThemedText>
              <ThemedText style={styles.langName} numberOfLines={1}>
                {source ? getLanguageDisplayName(source, t) : '—'}
              </ThemedText>
              <ThemedText style={styles.langCode}>{source ?? ''}</ThemedText>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.swapBtn, pressed && styles.pressed]}
              onPress={handleSwap}
              accessibilityRole="button"
              accessibilityLabel={t('translation.lang.swap')}
              hitSlop={6}>
              <SymbolView
                name={{ ios: 'arrow.left.arrow.right', android: 'swap_horiz', web: 'swap_horiz' }}
                tintColor={featureColor.translation.strong}
                size={18}
              />
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.langCard, styles.langCardTarget, pressed && styles.pressed]}
              onPress={() => openLanguageSelect('target')}
              accessibilityRole="button">
              <ThemedText style={[styles.langLabel, styles.langTextTarget]}>{t('translation.lang.target')}</ThemedText>
              <ThemedText style={styles.langName} numberOfLines={1}>
                {target ? getLanguageDisplayName(target, t) : '—'}
              </ThemedText>
              <ThemedText style={[styles.langCode, styles.langTextTarget]}>{target ?? ''}</ThemedText>
            </Pressable>
          </View>

          {sameLanguage && (
            <ThemedText style={styles.sameLangNote}>
              {t('translation.lang.same')}
            </ThemedText>
          )}

          {fallbackNote != null && <ThemedText style={styles.sameLangNote}>{noticeText(fallbackNote, t)}</ThemedText>}

          {/* OSは対応しているが対応言語一覧を取得できなかった場合。CTAが無効な理由を示す */}
          {osSupported === true && supportedLanguages != null && supportedLanguages.length === 0 && (
            <ErrorMessage message={t('translation.lang.loadFailed')} hold={away} />
          )}

          {/* 入力方法の切替（テキスト・音声／写真／ライブ翻訳）。メインカメラのモード切替と同じ見た目 */}
          <View style={styles.modeSegment}>
            {INPUT_MODE_ITEMS.map((item) => {
              const selected = inputMode === item.mode;
              return (
                <Pressable
                  key={item.mode}
                  style={[styles.modeSegmentBtn, selected && styles.modeSegmentBtnActive]}
                  onPress={() => handleChangeInputMode(item.mode)}
                  hitSlop={{ top: 2, bottom: 2 }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}>
                  <SymbolView
                    name={item.icon}
                    tintColor={selected ? color.primaryDark : color.muted}
                    weight="semibold"
                    size={15}
                  />
                  <ThemedText
                    style={[styles.modeSegmentText, selected && styles.modeSegmentTextActive]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}>
                    {t(item.labelKey)}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          {inputMode === 'text' && (
            <>
            {/* 入力カード */}
            <SectionCard padding={0} style={styles.inputCard}>
              <TextInput
                style={[styles.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
                value={inputText}
                onChangeText={handleChangeInput}
                placeholder={t('translation.input.placeholder')}
                accessibilityLabel={t('translation.input.placeholder')}
                placeholderTextColor={color.faint2}
                multiline
                textAlignVertical="top"
                maxLength={MAX_TRANSLATION_INPUT_LENGTH}
                scrollEnabled={false}
              />
              <View style={styles.inputFooter}>
                {/*
                  音声入力。非対応環境（native未搭載・iOS以外）では描かない。
                  認識中は同じボタンが停止になる（push-to-talkではなくtoggle）。
                */}
                {speechAvailable ? (
                  <Pressable
                    style={({ pressed }) => [
                      styles.micBtn,
                      isListening && styles.micBtnActive,
                      !canUseMic && !isListening && styles.micBtnDisabled,
                      pressed && styles.pressed,
                    ]}
                    onPress={() => void handleMicPress()}
                    hitSlop={{ bottom: 8 }}
                    disabled={!canUseMic && !isListening}
                    accessibilityRole="button"
                    accessibilityLabel={isListening ? t('translation.mic.stopLabel') : t('translation.mic.startLabel')}
                    accessibilityState={{ disabled: !canUseMic && !isListening }}>
                    <SymbolView
                      name={{
                        ios: isListening ? 'stop.fill' : 'mic.fill',
                        android: 'mic',
                        web: 'mic',
                      }}
                      tintColor={isListening ? '#fff' : canUseMic ? color.primaryDark : color.faint2}
                      size={15}
                    />
                    <ThemedText
                      style={[
                        styles.micBtnText,
                        isListening && styles.micBtnTextActive,
                        !canUseMic && !isListening && styles.micBtnTextDisabled,
                      ]}>
                      {isListening ? t('translation.stop') : t('translation.mic.start')}
                    </ThemedText>
                  </Pressable>
                ) : (
                  <View />
                )}

                <ThemedText style={styles.counter}>
                  {inputText.length} / {MAX_TRANSLATION_INPUT_LENGTH}
                </ThemedText>
              </View>
            </SectionCard>

            {/*
              認識中の補助表示。**interimはここにだけ出し、入力欄へは書き込まない**
              （確定時のみ`clampInputLength`を通してinputTextへ反映する）。
            */}
            {isListening && (
              <View style={styles.listeningBox}>
                <View style={styles.listeningHeader}>
                  <ActivityIndicator size="small" color={color.primaryDark} />
                  <ThemedText style={styles.listeningLabel}>{t('translation.listening.label')}</ThemedText>
                </View>
                <ThemedText style={styles.interimText} numberOfLines={3}>
                  {interimText === '' ? t('translation.listening.prompt') : interimText}
                </ThemedText>
              </View>
            )}

            {/* 翻訳はできるが音声認識に対応しない言語。言語選択は変えずマイクだけ無効化する */}
            {micUnsupported && !isListening && (
              <ThemedText style={styles.micNote}>
                {t('translation.mic.unsupported', { language: getLanguageDisplayName(source ?? '', t) })}
              </ThemedText>
            )}

            {speechError != null && (
              <View style={styles.errorWrap}>
                <ErrorMessage
                  hold={away || isListening || isSpeaking}
                  message={
                    speechError.kind === 'permission_blocked'
                      ? t('translation.speechError.permissionDenied')
                      : speechError.kind === 'permission_prompt_denied'
                        ? t('translation.speechError.promptDenied')
                        : t(SPEECH_ERROR_MESSAGE_KEYS[speechError.code])
                  }
                />
                {/* 一度拒否されるとアプリ内から再要求できないため、設定アプリへ送るしかない */}
                {speechError.kind === 'permission_blocked' && (
                  <GhostButton title={t('translation.openSettings')} tone="primary" onPress={handleOpenSettings} />
                )}
              </View>
            )}

            {/* アクション */}
            <View style={styles.actionRow}>
              <GhostButton
                title={t('translation.clear')}
                onPress={handleClear}
                disabled={inputText === '' && resultText == null}
              />
            </View>

            <PrimaryButton title={t('translation.translate')} onPress={handleTranslate} disabled={!canTranslate} loading={isTranslating} />

            {showSlowHint && isTranslating && (
              <ThemedText style={styles.slowHint}>
                {t('translation.slowHint')}
              </ThemedText>
            )}

            {errorCode != null && errorCode !== 'cancelled' && (
              <View style={styles.errorWrap}>
                <ErrorMessage message={t(ERROR_MESSAGE_KEYS[errorCode])} hold={away || isListening || isSpeaking} />
                {(errorCode === 'host_unavailable' || errorCode === 'translation_failed') && (
                  <GhostButton title={t('translation.retry')} tone="primary" onPress={handleTranslate} />
                )}
              </View>
            )}

            {/* 訳文カード */}
            <View style={styles.resultCard}>
              <View style={styles.resultHeader}>
                <ThemedText style={styles.resultLabel}>{t('translation.result.label')}</ThemedText>
                {resolvedSourceLanguage != null && (
                  <ThemedText style={styles.resolvedLang}>
                    {t('translation.result.detected', { language: getLanguageDisplayName(resolvedSourceLanguage, t) })}
                  </ThemedText>
                )}
              </View>

              {isTranslating ? (
                <View style={styles.resultLoading}>
                  <ActivityIndicator color={featureColor.translation.strong} />
                </View>
              ) : resultText != null && resultText !== '' ? (
                <ThemedText style={[styles.resultText, resultText.length > LONG_RESULT_LENGTH && styles.resultTextLong]} selectable>
                  {resultText}
                </ThemedText>
              ) : (
                <ThemedText style={styles.resultPlaceholder}>{t('translation.result.placeholder')}</ThemedText>
              )}

              {hasResult && !isTranslating && (
                <View style={styles.resultActions}>
                  {/* 読み上げ。target側の訳文のみ。同じアイコンで再生/停止をtoggleする */}
                  {voices.length > 0 && (
                    <Pressable
                      style={({ pressed }) => [
                        styles.copyBtn,
                        styles.speakBtn,
                        isSpeaking && styles.speakBtnActive,
                        !canSpeak && !isSpeaking && styles.copyBtnDisabled,
                        pressed && styles.pressed,
                      ]}
                      onPress={() => void handleSpeakerPress()}
                      hitSlop={{ top: 2, bottom: 2 }}
                      disabled={!canSpeak && !isSpeaking}
                      accessibilityRole="button"
                      accessibilityLabel={isSpeaking ? t('translation.speak.stopLabel') : t('translation.speak.startLabel')}
                      accessibilityState={{ disabled: !canSpeak && !isSpeaking }}>
                      <SymbolView
                        name={{
                          ios: isSpeaking ? 'stop.fill' : 'speaker.wave.2.fill',
                          android: 'volume_up',
                          web: 'volume_up',
                        }}
                        tintColor={isSpeaking || canSpeak ? color.card : color.faint2}
                        size={16}
                      />
                      <ThemedText
                        style={[
                          styles.copyBtnText,
                          styles.speakBtnText,
                          !canSpeak && !isSpeaking && styles.copyBtnTextDisabled,
                        ]}>
                        {isSpeaking ? t('translation.stop') : t('translation.speak.label')}
                      </ThemedText>
                    </Pressable>
                  )}

                  {/* 言語別voice選択（自動/manual）。voicesが取得できる端末でのみ表示する */}
                  {voices.length > 0 && (
                    <Pressable
                      style={({ pressed }) => [styles.voiceSettingsBtn, pressed && styles.pressed]}
                      onPress={() => void handleOpenVoiceSettings()}
                      hitSlop={4}
                      accessibilityRole="button"
                      accessibilityLabel={t('translation.voiceSettings')}>
                      <SymbolView
                        name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
                        tintColor={color.primaryDark}
                        size={16}
                      />
                    </Pressable>
                  )}

                  <Pressable
                    style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]}
                    onPress={() => void handleCopy()}
                    hitSlop={{ top: 2, bottom: 2 }}
                    accessibilityRole="button">
                    <SymbolView
                      name={{ ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }}
                      tintColor={color.primaryDark}
                      size={16}
                    />
                    <ThemedText style={styles.copyBtnText}>{t('translation.copy')}</ThemedText>
                  </Pressable>
                </View>
              )}

              {/* voice非対応は明示する（別言語のvoiceで代読せず、無音で失敗もさせない） */}
              {hasResult && !isTranslating && voices.length > 0 && ttsVoice.status === 'unsupported' && (
                <ThemedText style={styles.ttsNote}>{t('translation.tts.unsupported')}</ThemedText>
              )}
              {speakFailed && <ThemedText style={styles.ttsNote}>{t('translation.tts.failed')}</ThemedText>}
            </View>
            </>
          )}

          {inputMode === 'photo' && (
            <PhotoTranslationPanel
              state={photo.state}
              onTakePhoto={() => void handleTakePhotoForTranslation()}
              onPickPhoto={() => void handlePickPhotoForTranslation()}
              onRetry={photo.retry}
              onClear={photo.clear}
              onCopy={(text) => void handleCopy(text)}
              onUseAsInput={handleUsePhotoTextAsInput}
              onSpeak={
                voices.length > 0 && ttsVoice.status !== 'unsupported'
                  ? (text) => void handleSpeakerPress(text)
                  : undefined
              }
              isSpeaking={isSpeaking}
              away={away}
              speakFailed={speakFailed}
              conversion={conversion}
              onOpenPhoto={handleOpenPhoto}
            />
          )}

          {/* カメラはこの画面にフォーカスがある間だけマウントする（メインカメラとsessionを同時に動かさない） */}
          {inputMode === 'camera' && !isLiveTextPlatformSupported && (
            <ErrorMessage message={t('translation.camera.iphoneOnly')} />
          )}
          {inputMode === 'camera' && isLiveTextPlatformSupported && isScreenFocused && source != null && target != null && (
            <LiveTranslationCamera
              sourceLanguage={source}
              targetLanguage={target}
              onCapture={handleLiveCameraCapture}
              conversion={conversion}
            />
          )}

          {/* 一番下に置く（言語の選択と入力の位置を動かさない） */}
          <AiTranslateEntry />
        </ScrollView>
      </SafeAreaView>

      <Toast message={toast} onHide={handleToastHide} style={{ top: insets.top + 8 }} quiet={away || isListening || isSpeaking} />
      {/* 始まりと結果を 1 回ずつ（失敗は ErrorMessage が読む）。結果の文そのものは読まない */}
      <Announce
        message={isTranslating ? t('translation.translating') : resultText && errorCode == null ? t('translation.done') : null}
        quiet={isListening || isSpeaking}
        hold={away}
      />
      <Announce
        message={photo.state.phase === 'recognizing'
          ? t('photoTranslation.recognizing')
          : photo.state.phase === 'done' && photo.state.errorCode == null && !canRetryPhotoTranslation(photo.state.errorCode, photo.state.blocks) && photo.state.blocks.some((block) => block.translated != null) ? t('translation.done') : null}
        quiet={isListening || isSpeaking}
        hold={away}
      />
      <Announce message={speakFailed ? t('translation.tts.failed') : null} hold={away || isListening || isSpeaking} />

      <VoiceSelectSheet
        visible={voiceSheetVisible}
        onClose={() => setVoiceSheetVisible(false)}
        languageCode={target}
        languageDisplayName={target ? getLanguageDisplayName(target, t) : ''}
        voices={voices}
        selectedIdentifier={target != null ? voicePrefs[target] ?? null : null}
        onSelect={handleSelectVoice}
      />

      {/* 写真翻訳の拡大表示。ScrollViewの外に置き、写真がある間はマウントしたままvisibleで開閉する
          （メインカメラ・商品詳細の、実機で動いている拡大表示と同じ形。PhotoZoomViewer参照） */}
      {currentPhotoUri != null && (
        <PhotoZoomViewer
          uri={currentPhotoUri}
          visible={openViewerUri != null}
          onClose={() => setPhotoViewerUri(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  safe: { flex: 1 },
  scrollView: { flex: 1 },
  scroll: {
    padding: 18,
    paddingBottom: 40,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  aiEntryUnavailable: { alignSelf: 'stretch', marginTop: 16 },

  titleBlock: { gap: 3 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  titleHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  tripTagWrap: { marginLeft: 'auto', flexShrink: 1, maxWidth: '100%' },
  title: { flexShrink: 1, fontSize: 20, fontWeight: '700', color: color.text },
  subtitle: { fontSize: 13, fontWeight: '500', color: color.muted },

  langBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },

  // 入力方法の切替（メインカメラの価格OCR／商品写真の切替と同じ見た目）
  modeSegment: {
    flexDirection: 'row',
    backgroundColor: color.line2,
    borderRadius: radius.chip,
    padding: 3,
    gap: 3,
  },
  modeSegmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
  },
  modeSegmentBtnActive: {
    backgroundColor: color.card,
    shadowColor: '#10211F',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  // 小さいiPhone・大きい文字設定でも折り返さず縮める（アイコンの横で幅を譲れるようflexShrink）
  modeSegmentText: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: color.muted },
  modeSegmentTextActive: { color: color.text, fontWeight: '700' },
  langCard: {
    flex: 1,
    gap: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
    ...shadow.card,
  },
  langLabel: { fontSize: 10.5, fontWeight: '600', color: color.faint2 },
  langName: { fontSize: 15, fontWeight: '700', color: color.text },
  langCode: { fontSize: 11.5, fontWeight: '500', color: color.muted },
  langCardTarget: { backgroundColor: featureColor.translation.soft, borderColor: translationColor.border },
  langTextTarget: { color: featureColor.translation.onSoft },
  swapBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: featureColor.translation.soft,
    borderWidth: 1,
    borderColor: translationColor.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sameLangNote: { fontSize: 12.5, fontWeight: '500', color: color.muted, marginTop: -6 },

  inputCard: { overflow: 'hidden' },
  input: {
    minHeight: 140,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 4,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
    color: color.text,
  },
  // マイクを左・文字数カウンタを右に置く（カウンタの見た目・位置は従来どおり右端）
  inputFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  counter: { fontSize: 12, fontWeight: '500', color: color.faint2, fontVariant: ['tabular-nums'] },

  micBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    backgroundColor: color.primarySoft,
  },
  micBtnActive: { backgroundColor: color.primary, borderColor: color.primary },
  micBtnDisabled: { backgroundColor: color.card, borderColor: color.line },
  micBtnText: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
  micBtnTextActive: { color: '#fff' },
  micBtnTextDisabled: { color: color.faint2 },

  listeningBox: {
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    backgroundColor: color.primarySoft,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 6,
    marginTop: -6,
  },
  listeningHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  listeningLabel: { fontSize: 12.5, fontWeight: '700', color: color.primaryDark },
  /** 認識途中の文字列。確定するまで入力欄には入らない旨が分かるよう控えめに出す */
  interimText: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: color.muted },
  micNote: { fontSize: 12.5, fontWeight: '500', color: color.muted, marginTop: -6 },

  actionRow: { flexDirection: 'row', justifyContent: 'flex-start', marginTop: -6 },

  slowHint: { fontSize: 12.5, fontWeight: '500', color: color.muted, textAlign: 'center' },
  errorWrap: { gap: 4 },

  resultCard: {
    borderRadius: radius.cardLg,
    backgroundColor: featureColor.translation.soft,
    borderWidth: 1,
    borderColor: translationColor.border,
    padding: 16,
    minHeight: 140,
    gap: 10,
    ...shadow.card,
  },
  resultHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resultLabel: { fontSize: 13, fontWeight: '700', color: featureColor.translation.onSoft },
  resolvedLang: { flexShrink: 1, fontSize: 11.5, fontWeight: '500', color: color.body },
  resultLoading: { paddingVertical: 24, alignItems: 'center' },
  resultText: { fontSize: 22, lineHeight: 31, fontWeight: '600', color: translationColor.ink },
  resultTextLong: { fontSize: 18, lineHeight: 28 },
  resultPlaceholder: { fontSize: 14, fontWeight: '500', color: color.body, paddingVertical: 8 },
  copyBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.button,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: translationColor.border,
  },
  copyBtnText: { fontSize: 14, fontWeight: '700', color: color.primaryDark },
  copyBtnDisabled: { borderColor: color.line, backgroundColor: color.card },
  copyBtnTextDisabled: { color: color.faint2 },
  // 「読み上げ設定」button。アイコンのみ・正方形（読み上げ/コピーと同じ高さ感）
  voiceSettingsBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.button,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: translationColor.border,
  },

  // 読み上げ・コピーを横並びにする（専用stopボタンは増やさずアイコンをtoggleする）
  resultActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  speakBtn: { backgroundColor: featureColor.translation.strong, borderColor: featureColor.translation.strong },
  speakBtnText: { color: color.card },
  // 読み上げ中は濃い藍にする（文と停止の印も変わる）
  speakBtnActive: { backgroundColor: translationColor.ink, borderColor: translationColor.ink },
  ttsNote: { fontSize: 12, fontWeight: '500', color: color.body },

  pressed: { opacity: 0.85 },
});
