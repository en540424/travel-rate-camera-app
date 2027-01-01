/**
 * Pro+ AI翻訳（テキスト・リアルタイム音声＝会話）。既存の翻訳タブ（端末内・無料）とは別の画面で、明示操作でのみ動く。
 * - 利用量はサーバーが正。この画面は残量を表示するだけで、上限の判定をしない
 * - 初回は送信先と内容の同意を取る。同意しなければ送信しない
 * - 枠切れ・停止・通信不可のときは、通常の翻訳（端末内）へ案内する
 * - リアルタイム音声は会話（use-conversation-session：端末内の認識の文字だけを中継へ送る）。出す物は
 *   ai-conversation-screen-core が決める。実機で確かめるまで（AI_CONVERSATION_READY）は、模擬の中継以外では「準備中」
 */
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, ScrollView, StyleSheet, View } from 'react-native';

import { openTab } from '@/components/navigation/open-tab';
import { ConversationPanel } from '@/components/proplus/conversation-panel';
import { AccessNotice, Chip, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { EXTERNAL_LINKS } from '@/config/external-links';
import { resolveTtsRate, resolveVoiceSelection } from '@/config/speech-locales';
import { getLanguageDisplayName } from '@/config/translation-language-names';
import { Announce } from '@/hooks/use-announce';
import { useConversationSession } from '@/hooks/use-conversation-session';
import { useProPlusAccess, useProPlusFeatures, useRightsState } from '@/hooks/use-proplus';
import { useTranslationTarget } from '@/hooks/use-translation-target';
import { useAppLanguage, useT } from '@/i18n';
import { hasAiConsent, saveAiConsent } from '@/lib/ai/ai-consent';
import { buildConversationView, conversationQuotaLine, isConnectionLoss, isConversationLive, shouldEndConversationOnLanguageChange } from '@/lib/ai/ai-conversation-screen-core';
import { getAiGateway } from '@/lib/ai/ai-gateway-client';
import {
  AI_RELAY_CAPS_NOW, aiIdempotencyBody, aiPartnerChoices, aiRequestPair, aiResultRequest, aiSelfLanguage, aiWayPair, effectiveAiPartner, initialAiPartner, toAiWire, type AiWay,
} from '@/lib/ai/ai-language-core';
import { AI_SPEECH_IDLE, aiSpeechPressAction, aiSpeechReducer, isAiSpeechActive, type AiSpeechEvent } from '@/lib/ai/ai-speech-core';
import {
  countChars, DEFAULT_TEXT_MAX_CHARS, describeAiError, languagePair, mergeQuota,
  keepIdempotencyKey, shouldRecheckService, shouldRetryText, speechForResult, textAvailability, textRetryDelayMs, speechVoiceCode, UNKNOWN_QUOTA, validateTextRequest, type AiDirection, type AiErrorCode, type AiPair, type AiQuota, type AiRegionStatus,
} from '@/lib/ai/ai-translation-core';
import { openAppSettings } from '@/lib/open-app-settings';
import { openExternalUrl } from '@/lib/proplus/device-services';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { newLocalId } from '@/lib/proplus/proplus-store-core';
import { getSpeechSynthesisEnvironment, speakText, stopSpeaking } from '@/lib/speech-synthesis-service';
import { getVoicePreferences } from '@/lib/tts-voice-preferences';
import { color, featureColor, translationColor } from '@/theme/tokens';

const KEYBOARD_BAR_ID = 'proplus-ai-translate';
/** 会話の終わった理由の読み上げを、地域の見分けの答えのために待たせる上限 */
const LOSS_SPEECH_HOLD_MS = 3_000;

/** 音声の残りを除いた枠（`mergeQuota` は undefined の欄を前のまま残す） */
const withoutVoice = (q: Partial<AiQuota>): Partial<AiQuota> => ({ ...q, voiceRemainingMs: undefined });

/**
 * 「AI翻訳」の行（AIテキスト翻訳）が出ない Build では、直の URL で開いても `/proplus`（旅行タブへ移る）へ戻す（行と同じ `useProPlusFeatures` の一覧で見る）。
 * 画面の本体を分けるのは、戻す時に同意の読み込み・残量の照会・会話の hook を動かさないため
 */
export default function AiTranslateRoute() {
  const { features } = useProPlusFeatures();
  if (!features.some((f) => f.key === 'aiText')) return <Redirect href="/proplus" />;
  return <AiTranslateScreen />;
}

function AiTranslateScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const rights = useRightsState();
  // 翻訳タブと同じ判定（`osSupported`。iOS 18 から・iOS 以外は偽）。読み込み前・読み取りの失敗は偽
  const deviceTranslation = useTranslationTarget().environment?.osSupported === true;
  // 公開用の Build で音声が準備中の間は、音声の節と音声の残りを出さない（判定は Pro+ の機能一覧と同じ1か所）
  const { hasVoice } = useProPlusFeatures();
  const gateway = getAiGateway();
  const usable = canEditProPlusData(access);
  // 送り直しの待ちの後に使う今の権利（`translate` は押した時の描画の値を持ち続けるので、ref で引き直す）
  const usableRef = useRef(usable);
  useEffect(() => {
    usableRef.current = usable;
  }, [usable]);
  // 中継が未設定（release で AI_GATEWAY_URL=null）の間は「準備中」で、入力・同意・翻訳・音声を押せない（2026-12-02 公開準備：
  // 以前は押すと「準備中」のエラーが出るだけで、存在しない送信先への同意も求めていた）。模擬（開発の Build）と本物の中継では今までどおり
  const offered = gateway.kind !== 'unconfigured';
  const [consent, setConsent] = useState<boolean | null>(null);
  // 自分の言語＝表示言語。向きは「自分 → 相手」「相手 → 自分」の選択（way）と、相手の言語の選択（uiPartner）。
  // 中継へ送る direction・partner は、毎回 toAiWire で決める（GX-10 の前は、片方が日本語の組だけ。§4-6）
  const self = aiSelfLanguage(useAppLanguage());
  const [way, setWay] = useState<AiWay>('self_to_partner');
  const [chosenPartner, setUiPartner] = useState(() => initialAiPartner(self));
  const uiPartner = effectiveAiPartner(self, chosenPartner);
  const partnerChoices = aiPartnerChoices(self, AI_RELAY_CAPS_NOW);
  const wire = toAiWire(self, uiPartner, way);
  // wire が null（pt・id・GX-10 の前の組）の時も落とさず、既定の値で描く（送らないので値は使われない。型と既存の行を保つため）
  const direction: AiDirection = wire?.direction ?? 'from_ja';
  const partner: string = wire?.partnerLang ?? 'en';
  const aiBlocked = wire == null;
  // 訳す元・先の組。`'any_pair'` の時だけ付く（`'ja_pairs'` の今の Build では null＝今までの direction・partner だけで送る）
  const requestPair = aiRequestPair(wire, AI_RELAY_CAPS_NOW);
  const [text, setText] = useState('');
  // 結果は、訳した時の向き・言語・原文と一緒に持つ（訳した後に向きや欄を変えても、表示と読み上げが結果と食い違わない）
  const [result, setResult] = useState<{ text: string; source: string; direction: AiDirection; partner: string; pair?: AiPair } | null>(null);
  // 'region_uncounted'＝届いたか分からない送信の後に地域で断られた（前の送信が数えられたかもしれないので、回数に触れない文を出す）
  // 'update_required'＝中継が同意の版を断った（端末では同意済み）。端末の未同意の 'consent_required' と分ける
  const [error, setError] = useState<AiErrorCode | 'region_uncounted' | 'update_required' | 'result_lost' | null>(null);
  const [busy, setBusy] = useState(false);
  // 送信中の印（押した瞬間に判定する。state の busy は再描画を待つので、すばやい2回押しで2回送らないように ref で止める）
  const inFlightRef = useRef(false);
  // 中継が今テキストを提供できるか（`/v1/quota` の services.text）。false＝事業者が未設定・停止中。不明（undefined）は送って確かめる
  const [textService, setTextService] = useState<boolean | undefined>(undefined);
  // 今つないでいる回線の場所から見た可否（`/v1/quota` の region。2026-12-03）。'unavailable'＝事業者の対応地域の外。分からない（undefined）・'available' は今までどおり。
  // 旅行先から戻った後は、次に quota を読んだ時の値で上書きされる（古い値を残さない）
  const [textRegion, setTextRegion] = useState<AiRegionStatus | undefined>(undefined);
  // 戻った時の取り直しの判断に使う今の値（依存に入れると、'unavailable' になった瞬間にも照会してしまう）と、答えを待っている照会の数
  const regionRef = useRef<AiRegionStatus | undefined>(undefined);
  const pendingRef = useRef(0);
  // 直近の残量の答えで、中継がこの版の同意を受けないと分かっている（分からない時は false：今までどおり送る）
  // 'by_send'＝文の送信を中継が断った。照会の失敗では下ろさず、照会が成功して「合う」と分かれば下ろす
  const consentRefusedRef = useRef<boolean | 'by_send'>(false);
  const [quota, setQuota] = useState(UNKNOWN_QUOTA);
  const onVoiceQuota = useCallback((q: Partial<AiQuota>) => setQuota((prev) => mergeQuota(prev, q)), []);
  const conversation = useConversationSession({ gateway, onQuota: onVoiceQuota, self, partner: uiPartner });
  const link = conversation.state.link;
  const voiceActive = isConversationLive(link);
  const run = conversation.state.run;
  // 会話を始めたら音声の残りは「分からない」。終わった後に始めた照会の答えだけで出す（会話中の値は予約を引いた値）
  const [voiceUnknown, setVoiceUnknown] = useState(false);
  const conversationRef = useRef({ started: 0, live: false });
  // 照会の通し番号と、最後に反映した番号（後の照会が失敗しても、先の良い答えは使う）
  const quotaSeqRef = useRef({ sent: 0, applied: 0 });
  // 会話が通信の失敗で終わった時は、終わった後の照会で「地域の断り」かを見分ける（WebSocket は状態の番号を受け取れない）。`run`＝会話の番号
  const [lossCheck, setLossCheck] = useState<{ run: number; refused: boolean; outdated: boolean } | null>(null);
  // 見分けを待つ上限が過ぎた会話の番号（終わった理由の読み上げを、それ以上は待たせない）
  const [lossWaited, setLossWaited] = useState<number | null>(null);
  const lossRunRef = useRef<number | null>(null);
  const lossAskedRef = useRef<number | null>(null);
  // 地域が使えるに戻った時の会話の番号（その回の「使えません」は出したままにしない）
  const [regionBackRun, setRegionBackRun] = useState<number | null>(null);
  const runRef = useRef(run);
  useEffect(() => {
    conversationRef.current.live = voiceActive;
    runRef.current = run;
  }, [voiceActive, run]);
  // 会話の最中に権利か同意が無くなった：アプリの側でも終える
  const revokeVoice = conversation.revoke;
  useEffect(() => {
    if (voiceActive && (!usable || consent === false)) revokeVoice(usable ? 'consent_required' : undefined);
  }, [voiceActive, usable, consent, revokeVoice]);
  // 会話を始めた時の自分の言語。会話の最中に表示言語が変わった時・使えない組（aiBlocked）になった時は、会話を終える。チップは会話中は押せない
  const startedSelfRef = useRef<string | null>(null);
  const stopVoice = conversation.end;
  useEffect(() => {
    if (shouldEndConversationOnLanguageChange({ link, startedSelf: startedSelfRef.current, self, blocked: aiBlocked })) stopVoice();
  }, [link, self, aiBlocked, stopVoice]);
  // 同じ本文の再送は同じキー（サーバーで二重に消費されない）。本文が変わったら新しいキー
  // `lost`＝このキーの送信が、届いたか分からないまま（中継が処理して数えたかもしれない）
  const keyRef = useRef<{ body: string; key: string; lost?: boolean } | null>(null);
  // 訳文の読み上げ（ai-speech-core）。押した瞬間の判定に使うため、最新の状態は ref に持ち、表示用に state へ写す
  const speechRef = useRef(AI_SPEECH_IDLE);
  const [speech, setSpeech] = useState(AI_SPEECH_IDLE);
  const sendSpeech = useCallback((event: AiSpeechEvent) => {
    const next = aiSpeechReducer(speechRef.current, event);
    speechRef.current = next;
    setSpeech(next);
    return next;
  }, []);
  /** 読み上げを止める（画面を離れる・新しい訳文・リアルタイム音声の開始）。何も読んでいなくても OS の停止は呼ぶ（冪等） */
  const stopSpeech = useCallback(() => {
    sendSpeech({ type: 'stop' });
    void stopSpeaking();
  }, [sendSpeech]);

  // 画面へ戻るたびに同意の記録を読み直す（別の画面の「AIの同意」で取り消した後は、同意のカードへ戻す。H-X87）
  useFocusEffect(useCallback(() => {
    let alive = true;
    void hasAiConsent().then((ok) => { if (alive) setConsent(ok); });
    return () => { alive = false; };
  }, []));

  // 別の画面へ進む・戻る（画面がフォーカスを失う）・画面を閉じる時は読み上げを止める（2026-12-02 Human 依頼）
  useFocusEffect(useCallback(() => () => stopSpeech(), [stopSpeech]));

  // 残量の照会も利用者のIDを中継へ送るため、同意の後で、Pro+ を使える時だけ行う
  // （契約の無い利用者が照会すると、中継に「Pro+ でない」と覚えさせる経路になる。2026-11-25 検収 S4）
  const refreshQuota = useCallback(() => {
    if (!consent || !usable) return;
    const seq = ++quotaSeqRef.current.sent;
    const { started, live } = conversationRef.current;
    const lossRun = lossRunRef.current;
    if (lossRun !== null) lossAskedRef.current = lossRun;
    pendingRef.current += 1;
    // 照会は利用者の記号を送るので、直前に同意の記録を読み直す。無ければ照会せず、同意のカードへ戻す（H-X87）
    void hasAiConsent().then((agreed) => {
      if (!agreed) { setConsent(false); return undefined; }
      if (!usableRef.current) return undefined;
      return gateway.getQuota().then((r) => {
        // 照会も失敗したら、通信の失敗の文のまま
        // 次の回を始めた後に届いた前の回の答えは使わない
        if (lossRun !== null && lossRun === runRef.current) setLossCheck({ run: lossRun, refused: r.ok && r.region?.text === 'unavailable', outdated: r.ok && r.textConsentRefused === true });
        // 版の印は、照会が失敗したら下ろす（分からない時は送り、中継の断りに任せる）
        if (seq >= quotaSeqRef.current.applied && (r.ok || consentRefusedRef.current !== 'by_send')) consentRefusedRef.current = r.ok && r.textConsentRefused === true;
        // 最後に反映した番号より新しい答えだけを使う（古い答えで上書きしない）
        if (!r.ok || seq < quotaSeqRef.current.applied) return;
        quotaSeqRef.current.applied = seq;
        const knowsVoice = !live && started === conversationRef.current.started;
        setQuota((q) => mergeQuota(q, knowsVoice ? r.quota : withoutVoice(r.quota)));
        if (knowsVoice && r.quota.voiceRemainingMs !== undefined) setVoiceUnknown(false);
        setTextService(r.services?.text);
        const back = regionRef.current === 'unavailable' && r.region?.text !== 'unavailable';
        regionRef.current = r.region?.text;
        setTextRegion(r.region?.text);
        if (!back) return;
        setError((e) => (e === 'region_unavailable' || e === 'region_uncounted' ? null : e));
        // 動いている会話には付けない（この後で断られて終わった時に、理由の文まで消える）
        if (!conversationRef.current.live) setRegionBackRun(runRef.current);
      });
    }).finally(() => { pendingRef.current -= 1; });
  }, [consent, usable, gateway]);
  useEffect(() => {
    refreshQuota();
  }, [refreshQuota]);
  // 終わった後に取り直して「今月の残り」を出す（すぐ終わった回も取り直せるように会話の番号も見る）
  const end = conversation.state.end;
  useEffect(() => {
    // 見分けに使うのは、終わった直後の 1 回の照会だけ（後で場所が変わった時の答えで、前の回の文を替えない）
    lossRunRef.current = link === 'ended' && isConnectionLoss(end) && lossAskedRef.current !== run ? run : null;
    if (link === 'ended') refreshQuota();
    lossRunRef.current = null;
  }, [link, run, end, refreshQuota]);
  // 画面へ戻った時・前面に戻った時の取り直し：
  // - 地域が 'unavailable' の間（対応する国へ移ったら、開き直さずに直る）。答えを待っている照会があれば足さない
  // - 会話を 1 回でもした後（終わった直後の答えは、中継が予約を戻す前の値のことがある）
  const onReturn = useCallback(() => {
    if (conversationRef.current.live) return;
    if (regionRef.current === 'unavailable') {
      if (pendingRef.current === 0) refreshQuota();
    } else if (conversationRef.current.started > 0) refreshQuota();
  }, [refreshQuota]);
  useFocusEffect(useCallback(() => { onReturn(); }, [onReturn]));
  const returned = conversation.returned;
  useEffect(() => {
    if (returned > 0) onReturn();
  }, [returned, onReturn]);

  async function agree() {
    if (!(await saveAiConsent())) { Alert.alert(t('aiTranslate.alert.saveFailed.title'), t('aiTranslate.alert.saveFailed.body')); return; }
    setConsent(true);
    // 「送信する内容の確認が必要です」の知らせだけを消す（ほかの知らせと会話の行は残す）
    setError((e) => (e === 'consent_required' ? null : e));
    conversation.consented();
  }

  async function translate() {
    if (aiBlocked) return;
    const req = { text, direction, partnerLang: partner, ...(requestPair ? { pair: requestPair } : {}) };
    const errs = validateTextRequest(req, t);
    if (errs.length) { Alert.alert(t('aiTranslate.alert.invalid.title'), errs.join('\n')); return; }
    if (!consent) { setError('consent_required'); return; }
    // 翻訳の要求中は次の要求を送らない（二重送信の防止。中継も利用者ごとに同時1件・短時間の回数で断る）
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const body = aiIdempotencyBody({ text, direction, partnerLang: partner, pair: requestPair });
    if (keyRef.current?.body !== body) keyRef.current = { body, key: newLocalId() };
    // 前の訳文の読み上げは止める（新しい訳文が出た後に前の文を読み続けない）。会話の間は止めない（同じ OS の口で会話の訳を読んでいる。訳文の読み上げは始められない）
    if (!voiceActive) stopSpeech();
    setBusy(true);
    setError(null);
    // 前の訳文は消す（失敗した時に前の訳文を今回の結果と取り違えない。成功・失敗・枠切れを画面で区別する）
    setResult(null);
    const before = { ...conversationRef.current };
    try {
      let attempt = 0;
      // この押しの最初の失敗の種類
      let firstCode: AiErrorCode | null = null;
      for (;;) {
        // 送る直前に同意の記録を読み直す（設定の「AIの同意」で取り消した後は送らない。送り直しの待ちの間の取り消しも。H-X87）
        if (!(await hasAiConsent())) { setConsent(false); break; }
        // 送る直前に今の権利を引き直す（送り直しの待ちの間に失効したら送らない。PX-05 A-6）
        if (!usableRef.current) { setError('not_entitled'); break; }
        // 版が合わないと分かっていれば文を送らない（会話と同じ文）。取り直して、中継が直れば次の押しで送る
        if (consentRefusedRef.current) { setError('update_required'); if (pendingRef.current === 0) refreshQuota(); break; }
        const r = await gateway.translateText(req, keyRef.current.key);
        if (r.quota) {
          // 会話にかかった間の音声の残りは使わない
          const clear = !before.live && !conversationRef.current.live && before.started === conversationRef.current.started;
          const got = clear ? r.quota : withoutVoice(r.quota);
          setQuota((q) => mergeQuota(q, got));
        }
        // 同じキーを使い続けるのは、届いたか分からない時（offline）と中継で処理中の時（busy）だけ。答えが返った後は新しいキーにする
        // （中継は同じキーの再送に 409 を返すので、失敗の後に同じキーでは二度と通らない。2026-11-25 検収 B2）
        const sent: { body: string; key: string; lost?: boolean } = keyRef.current;
        // 中継が受け付けていないと分かる失敗は、結果を失った扱いにしない。前に失っていれば、そのキーは捨てない（捨てると 2 回数えられ得る）
        const unsent = !r.ok && r.sent === false;
        if (!r.ok && !unsent && keepIdempotencyKey(r.code)) sent.lost = true;
        // 届いたか分からない送信の後の地域の断りは、前の送信の結果が分からないまま。キーは捨てない（同じ文は同じキーで送る）
        const uncounted = !r.ok && r.code === 'region_unavailable' && sent.lost === true;
        if (!keepIdempotencyKey(r.ok ? 'success' : r.code)) keyRef.current = { body, key: newLocalId() };
        if (uncounted || (unsent && sent.lost)) keyRef.current = sent;
        if (r.ok) { setResult({ text: r.translation, source: text.trim(), direction, partner, ...(requestPair ? { pair: requestPair } : {}) }); break; }
        firstCode ??= r.code;
        if (!shouldRetryText(r.code, attempt)) {
          setError(r.code);
          if (uncounted) setError('region_uncounted');
          // 端末はいつも今のアプリの同意の版を送る。断られるのは版が古い時か、中継の登録表が新しい版をまだ知らない時（中継を先に出す：ai-consent.ts の冒頭）。同意し直しでは通らない
          if (r.code === 'consent_required') setError('update_required');
          // 端末が送る直前に止めた（同意が取り消された）時は、同意の画面へ戻す
          if (r.code === 'consent_required' && r.sent === false) { setConsent(false); setError(null); }
          // 中継の断り（送る前の端末の失敗 `sent: false` は除く。端末の未同意は、上の送る前の検査で別の印）
          if (r.code === 'consent_required' && r.sent !== false) consentRefusedRef.current = 'by_send';
          // 送り直しが端末の交換の間隔に当たった「少し待って」（送っていない）は、最初の失敗のまま出す。中継の 429 はそのまま
          if (r.sent === false && r.code === 'rate_limited') setError(firstCode);
          // 中継へ届いた後に答えを受け取れなかった（H-X87）：届いたか分からない送信の後の「分からない」答え（同じキーの再送に中継は結果を返さない）か、訳文の無い成功の応答。
          // 次の押しは新しいキー＝あらためて回数を使う。送っていないと分かる失敗では出さない
          if (r.code === 'unknown' && !unsent && (sent.lost === true || r.resultLost === true)) setError('result_lost');
          // 停止・予算・未設定の後は、テキストを提供できるかを取り直す（停止の切り替えの後もボタンが前のまま残らない。N-5）
          if (shouldRecheckService(r.code)) refreshQuota();
          break;
        }
        // 待ってから送り直す（障害の間に続けて送らない。SF-3）
        await new Promise((resolve) => setTimeout(resolve, textRetryDelayMs(attempt)));
        attempt += 1;
      }
    } catch {
      // 想定外の例外（中継の口は例外を投げない作りだが、画面が「翻訳中」で止まらないように）
      setError('unknown');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  /** 読み上げ／停止のボタン。読み上げ中（開始待ちを含む）に押すと即時に止める */
  async function pressSpeech() {
    if (aiSpeechPressAction(speechRef.current) === 'stop') {
      sendSpeech({ type: 'press' });
      await stopSpeaking();
      return;
    }
    if (!result) return;
    const { token } = sendSpeech({ type: 'press' });
    const mock = gateway.kind === 'mock';
    const req = aiResultRequest(result);
    // 模擬の時は印を除いた本文を入力の言語の声で読む（`speechForResult`・2026-12-02 実機：日本語の文を英語の声で読んでいた）
    const s = speechForResult(result.text, req, mock);
    // 声は翻訳タブと同じ入口で選ぶ（利用者が選んだ声 → Enhanced → OS の既定。'zh-Hans'→'zh-CN' 等の地域付きへ寄せる）
    const code = speechVoiceCode(req, mock);
    const [env, prefs] = await Promise.all([getSpeechSynthesisEnvironment(), getVoicePreferences()]);
    if (speechRef.current.token !== token) return; // 準備の間に止められた・画面を離れた
    const selection = env.available ? resolveVoiceSelection(code, prefs[code] ?? null, env.voices) : null;
    if (!selection) { sendSpeech({ type: 'failed', token, issue: 'unsupported' }); return; }
    const started = await speakText(
      { text: s.text, language: selection.language, voiceIdentifier: selection.voiceIdentifier, rate: resolveTtsRate(code) },
      {
        onStart: () => sendSpeech({ type: 'started', token }),
        onFinish: () => sendSpeech({ type: 'finished', token }),
        onError: () => sendSpeech({ type: 'failed', token, issue: 'failed' }),
      },
    );
    if (started === 'failed') sendSpeech({ type: 'failed', token, issue: 'failed' });
    else if (started === 'cancelled') sendSpeech({ type: 'cancelled', token });
  }

  function startVoice() {
    if (aiBlocked) return;
    if (!consent) { setError('consent_required'); return; }
    stopSpeech();
    conversationRef.current = { started: conversationRef.current.started + 1, live: true };
    setVoiceUnknown(true);
    startedSelfRef.current = self;
    // 相手は画面の選択（partner は中継の向きで入れ替わるので使わない）
    conversation.start(self, uiPartner);
  }

  const err = error === 'region_uncounted' ? { message: t('aiTranslate.text.regionUnavailable'), recovery: 'use_device_translation' as const }
    : error === 'update_required' ? { message: t('apple.newerVersion'), recovery: 'use_device_translation' as const }
    : error === 'result_lost' ? { message: t('proplus.assist.error.resultLost'), recovery: 'retry' as const }
    // 送ろうとして「未設定」になった（公開の後に中継の鍵を外して止めた時・この端末で StoreKit が使えない時）：「提供開始の準備中」は事実と違い得るので
    // 「現在使えません」と言う。準備中の案内は、中継の送り先が無い Build の行（gateway.kind）だけ
    : error === 'unconfigured' ? { message: t('aiTranslate.text.serviceUnavailable'), recovery: 'use_device_translation' as const }
    : error ? describeAiError(error, t) : null;
  const shownQuota = voiceUnknown || !hasVoice ? { ...quota, voiceRemainingMs: null } : quota;
  const quotaLine = conversationQuotaLine(shownQuota, link, t);
  const conversationView = buildConversationView({
    state: conversation.state, availability: conversation.availability, devSample: conversation.devSample, ready: conversation.ready,
    self, partner: uiPartner, usable, offered, blocked: aiBlocked, consent, quota: shownQuota,
    regionRefused: lossCheck?.run === run && lossCheck.refused, regionBack: regionBackRun === run,
    updateRefused: lossCheck?.run === run && lossCheck.outdated,
  }, t);
  // 通信の文と地域の文の 2 回読まないための印
  const checkingLoss = consent === true && usable && link === 'ended' && isConnectionLoss(end) && lossCheck?.run !== run && lossWaited !== run;
  useEffect(() => {
    if (!checkingLoss) return;
    const id = setTimeout(() => setLossWaited(run), LOSS_SPEECH_HOLD_MS);
    return () => clearTimeout(id);
  }, [checkingLoss, run]);
  const n = countChars(text.trim());
  const speaking = isAiSpeechActive(speech);
  // テキストを送れるか：中継が設定済みで、中継が「テキストは提供できない」「今の場所では使えない」と答えていない（規則は textAvailability）
  const textGate = textAvailability({ offered, service: textService, region: textRegion });
  const textOffered = textGate.canSend;

  return (
    <>
    <ScrollView
      style={pp.screen}
      contentContainerStyle={pp.content}
      keyboardShouldPersistTaps="handled"
      // キーボードで入力欄・ボタンが隠れないように（iOS）。下へ引くとキーボードが閉じる（2026-12-02 実機）
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive">
      <AccessNotice access={access} />
      {offered && <ThemedText style={pp.muted}>{t('aiTranslate.intro')}</ThemedText>}
      {/* 通常の翻訳との違い（PX-03）。通常の翻訳の行とボタンは、端末の翻訳が使える時だけ。行く道のボタンは、契約していない事が確かめられた人にだけ
          出す（確認中・確認の失敗は、上の `AccessNotice` と同じく道を出さない） */}
      {offered && (
        <View>
          {deviceTranslation && <ThemedText style={pp.muted}>{t('aiTranslate.diff.device')}</ThemedText>}
          <ThemedText style={pp.muted}>{t('aiTranslate.diff.ai')}</ThemedText>
          {deviceTranslation && access !== 'full' && rights !== 'checking' && rights !== 'failed' && (
            <GhostButton title={t('aiTranslate.recovery.openTranslation')} tone="primary" onPress={() => openTab('/translation')} />
          )}
        </View>
      )}
      {gateway.kind === 'mock' && <Notice>{t('aiTranslate.dev.mock')}</Notice>}
      {gateway.kind === 'unconfigured' && <Notice>{t('aiTranslation.error.unconfigured')}</Notice>}
      {quotaLine && <ThemedText style={pp.muted}>{quotaLine}</ThemedText>}

      {consent === false && offered && (
        <SectionCard>
          <ThemedText style={[pp.h2, styles.heading]} accessibilityRole="header">{t('aiTranslate.consent.title')}</ThemedText>
          <ThemedText style={pp.muted}>{t('aiTranslate.consent.body', { app: t('app.name') })}</ThemedText>
          <PrimaryButton title={t('aiTranslate.consent.agree')} onPress={agree} disabled={!usable} />
        </SectionCard>
      )}

      {/* 向き：自分が ja の時は今のキー（日本語 → 相手／相手 → 日本語）。それ以外は「自分 → 相手」を言語の名前で出す */}
      <View style={pp.chips}>
        {self === 'ja' ? (
          <>
            <Chip label={t('aiTranslate.direction.fromJa')} selected={way === 'self_to_partner'} onPress={() => { if (!voiceActive) { stopSpeech(); setWay('self_to_partner'); } }} />
            <Chip label={t('aiTranslate.direction.toJa')} selected={way === 'partner_to_self'} onPress={() => { if (!voiceActive) { stopSpeech(); setWay('partner_to_self'); } }} />
          </>
        ) : (
          (['self_to_partner', 'partner_to_self'] as const).map((w) => {
            const pair = aiWayPair(self, uiPartner, w);
            return (
              <Chip key={w} label={t('aiTranslate.result.pair', { source: getLanguageDisplayName(pair.source, t), target: getLanguageDisplayName(pair.target, t) })} selected={way === w} onPress={() => { if (!voiceActive) { stopSpeech(); setWay(w); } }} />
            );
          })
        )}
      </View>
      <View style={pp.chips}>
        {partnerChoices.map((l) => <Chip key={l} label={getLanguageDisplayName(l, t)} selected={uiPartner === l} onPress={() => { if (!voiceActive) { stopSpeech(); setUiPartner(l); } }} />)}
      </View>
      {aiBlocked && <Notice>{t('aiTranslate.selfUnsupported')}</Notice>}

      <ThemedText style={[pp.h2, styles.heading]} accessibilityRole="header">{t('aiTranslate.text.heading')}</ThemedText>
      <FormInput
        label={t('aiTranslate.text.label', { count: n, max: DEFAULT_TEXT_MAX_CHARS })}
        value={text}
        onChangeText={setText}
        multiline
        editable={usable && offered}
        placeholder={t('aiTranslate.text.placeholder')}
        inputAccessoryViewID={KEYBOARD_BAR_ID}
        // 入力中の文を見ながら打てるように、数行の高さを取る（長い時は欄の中で送る）
        inputStyle={{ minHeight: 96, maxHeight: 200, textAlignVertical: 'top' }}
      />
      {textGate.notice === 'region' && <Notice>{t('aiTranslate.text.regionUnavailable')}</Notice>}
      {/* 同じ文は 1 つだけ：送って「未設定」になった後は、通常の翻訳を開くボタンのある下の枠に出す */}
      {error !== 'unconfigured' && textGate.notice === 'service' && <Notice>{t('aiTranslate.text.serviceUnavailable')}</Notice>}
      <PrimaryButton title={t('aiTranslate.text.translate')} onPress={() => { Keyboard.dismiss(); void translate(); }} loading={busy} disabled={!usable || !textOffered || busy || n === 0 || aiBlocked} />
      {busy && <ThemedText style={pp.muted} accessibilityLiveRegion="polite">{t('aiTranslate.text.translating')}</ThemedText>}
      {busy && <Announce message={t('aiTranslate.text.translating')} quiet={conversationView.voiceBusy} />}
      {result && (
        <SectionCard style={styles.resultCard}>
          {/* 結果の見出し：向き（日本語 → 英語 等）。模擬の時は「翻訳ではない」ことを本文と分けて先に出す */}
          <ThemedText style={[pp.muted, styles.resultNote]}>
            {t('aiTranslate.result.pair', {
              source: getLanguageDisplayName(languagePair(aiResultRequest(result)).source, t),
              target: getLanguageDisplayName(languagePair(aiResultRequest(result)).target, t),
            })}
          </ThemedText>
          {gateway.kind === 'mock' && <Notice>{t('aiTranslate.result.mockNote')}</Notice>}
          <ThemedText style={[pp.h2, styles.heading]} accessibilityRole="header">{gateway.kind === 'mock' ? t('aiTranslate.result.mockHeading') : t('aiTranslate.result.heading')}</ThemedText>
          <ThemedText selectable style={styles.resultText}>
            {gateway.kind === 'mock' ? speechForResult(result.text, aiResultRequest(result), true).text : result.text}
          </ThemedText>
          <ThemedText style={[pp.muted, styles.resultNote]}>{t('aiTranslate.result.original', { text: result.source })}</ThemedText>
          {gateway.kind !== 'mock' && (
            <>
              <ThemedText style={[pp.muted, styles.resultNote]}>{t('aiTranslate.result.aiNote')}</ThemedText>
              <GhostButton title={t('aiTranslate.report')} tone="primary" onPress={() => { void openExternalUrl(EXTERNAL_LINKS.contact); }} />
            </>
          )}
          {/* 読み上げ中は「停止」のボタン（塗り）と状態の行に変わる。押すと即時に止まる */}
          {speaking ? (
            <>
              <ThemedText style={[pp.muted, styles.resultNote]} accessibilityLiveRegion="polite">{t('aiTranslate.speech.speaking')}</ThemedText>
              <PrimaryButton title={t('translation.speak.stopLabel')} onPress={() => { void pressSpeech(); }} style={styles.speakActive} />
            </>
          ) : (
            <PrimaryButton
              title={t('translation.speak.label')}
              onPress={() => { void pressSpeech(); }}
              // リアルタイム音声の間は読み上げを始めない（音が重なる）
              disabled={voiceActive}
              // 翻訳のタブの読み上げと同じ藍。押せない間は部品の灰色のまま
              style={voiceActive ? undefined : styles.speak}
            />
          )}
          {/* 読み上げの失敗は、声が止まった後に 1 回読む */}
          <Announce message={!speaking && speech.issue ? t(speech.issue === 'unsupported' ? 'translation.tts.unsupported' : 'translation.tts.failed') : null} hold={conversationView.voiceBusy} />
          {!speaking && speech.issue && (
            <ThemedText style={[pp.muted, styles.resultNote]}>{t(speech.issue === 'unsupported' ? 'translation.tts.unsupported' : 'translation.tts.failed')}</ThemedText>
          )}
        </SectionCard>
      )}

      {hasVoice && <ThemedText style={[pp.h2, styles.heading]} accessibilityRole="header">{t('aiTranslate.voice.heading')}</ThemedText>}
      {hasVoice && <ConversationPanel
        // 地域の断りかを確かめている間は、終わった理由を読まない（終わった後の節で voiceBusy が効くのは、終わった理由の知らせだけ）
        view={checkingLoss ? { ...conversationView, voiceBusy: true } : conversationView}
        onStart={startVoice}
        onEnd={conversation.end}
        onTalk={conversation.listen}
        onDoneTalking={conversation.doneTalking}
        onStopSpeech={conversation.stopSpeech}
        onRecovery={(kind) => {
          if (kind === 'settings') void openAppSettings();
          else if (kind === 'translation') openTab('/translation');
          else if (kind === 'restore') router.push('/purchase-restore');
          // 「もう一度」は始めるのと同じ（同じ門。始められない時はボタンを出さない）
          else if (conversationView.start && !conversationView.start.disabled) startVoice();
        }}
      />}

      {/* 訳せた・失敗を 1 回ずつ（訳の文そのものは読まない） */}
      <Announce message={result ? t('translation.done') : null} quiet={conversationView.voiceBusy} />
      <Announce message={err?.message ?? null} hold={conversationView.voiceBusy} />
      {err && (
        <SectionCard>
          <ProPlusError quiet>{err.message}</ProPlusError>
          {err.recovery === 'use_device_translation' && <GhostButton title={t('aiTranslate.recovery.openTranslation')} tone="primary" onPress={() => openTab('/translation')} />}
          {err.recovery === 'restore_purchase' && <GhostButton title={t('plan.restore')} tone="primary" onPress={() => router.push('/purchase-restore')} />}
          {(err.recovery === 'retry' || err.recovery === 'retry_later') && <GhostButton title={t('aiTranslate.recovery.retry')} tone="primary" onPress={() => setError(null)} />}
        </SectionCard>
      )}
    </ScrollView>
    <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}

const styles = StyleSheet.create({
  heading: { color: featureColor.translation.onSoft },
  resultCard: { backgroundColor: featureColor.translation.soft, borderColor: translationColor.border },
  resultText: { fontSize: 18, lineHeight: 26, color: translationColor.ink },
  // 淡い藍の地なので `pp.muted` の色は使わない
  resultNote: { color: color.body },
  // 緑の影は付けない（翻訳のタブの読み上げと同じ）
  speak: { backgroundColor: featureColor.translation.strong, shadowOpacity: 0, elevation: 0 },
  speakActive: { backgroundColor: translationColor.ink, shadowOpacity: 0, elevation: 0 },
});
