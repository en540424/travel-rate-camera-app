/**
 * Pro+ AI翻訳（テキスト・リアルタイム音声）。既存の翻訳タブ（端末内・無料）とは別の画面で、明示操作でのみ動く。
 * - 利用量はサーバーが正。この画面は残量を表示するだけで、上限の判定をしない
 * - 初回は送信先と内容の同意を取る。同意しなければ送信しない
 * - 枠切れ・停止・通信不可のときは、通常の翻訳（端末内）へ案内する
 * - リアルタイム音声は use-voice-session（マイク → 中継 → 訳の音声の再生）。release では AI_VOICE_CAPTURE_READY が真に
 *   なるまで「準備中」（実機で確かめる前に利用可と見せない）。操作方式（H-P9）は未確定で、今の「始める・終了」は仮の形
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { AccessNotice, Chip, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { AI_VOICE_CAPTURE_READY } from '@/config/ai-gateway';
import { getLanguageDisplayName } from '@/config/translation-language-names';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useVoiceSession } from '@/hooks/use-voice-session';
import { useT, type MessageKey } from '@/i18n';
import { hasAiConsent, saveAiConsent } from '@/lib/ai/ai-consent';
import { getAiGateway } from '@/lib/ai/ai-gateway-client';
import {
  countChars, DEFAULT_TEXT_MAX_CHARS, describeAiError, describeClosedReason, describeVoiceIssue, formatDurationMs, formatQuota, languagePair, mergeQuota,
  keepIdempotencyKey, shouldRetryText, UNKNOWN_QUOTA, validateTextRequest, type AiDirection, type AiErrorCode, type VoicePhase,
} from '@/lib/ai/ai-translation-core';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { newLocalId } from '@/lib/proplus/proplus-store-core';
import { speakText, stopSpeaking } from '@/lib/speech-synthesis-service';

const PARTNER_LANGS = ['en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'fr', 'de', 'es', 'it'];

/** 音声の状態（voice.phase）→ 表示の辞書キー。phase の値そのもの（状態遷移）は変えない */
const VOICE_PHASE_KEYS: Record<VoicePhase, MessageKey> = {
  idle: 'aiTranslate.voice.phase.idle',
  connecting: 'aiTranslate.voice.phase.connecting',
  active: 'aiTranslate.voice.phase.active',
  draining: 'aiTranslate.voice.phase.draining',
  reconnecting: 'aiTranslate.voice.phase.reconnecting',
  closed: 'aiTranslate.voice.phase.closed',
  error: 'aiTranslate.voice.phase.error',
};

export default function AiTranslateScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const gateway = getAiGateway();
  const usable = canEditProPlusData(access);
  const [consent, setConsent] = useState<boolean | null>(null);
  const [direction, setDirection] = useState<AiDirection>('from_ja');
  const [partner, setPartner] = useState('en');
  const [text, setText] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<AiErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [quota, setQuota] = useState(UNKNOWN_QUOTA);
  const session = useVoiceSession({
    gateway, direction, partnerLang: partner,
    onQuota: (m) => setQuota((q) => mergeQuota(q, { voiceRemainingMs: m.remaining_user_ms, periodEnd: m.period_end })),
  });
  const voice = session.voice;
  // release では実機で確かめるまで音声を出さない（開発の build と模擬の中継では状態を確かめられる）
  const voiceReady = AI_VOICE_CAPTURE_READY || __DEV__;
  // 同じ本文の再送は同じキー（サーバーで二重に消費されない）。本文が変わったら新しいキー
  const keyRef = useRef<{ body: string; key: string } | null>(null);

  useEffect(() => {
    void hasAiConsent().then(setConsent);
    return () => { void stopSpeaking(); };
  }, []);

  // 残量の照会も利用者のIDを中継へ送るため、同意の後で、Pro+ を使える時だけ行う
  // （契約の無い利用者が照会すると、中継に「Pro+ でない」と覚えさせる経路になる。2026-11-25 検収 S4）
  useEffect(() => {
    if (consent && usable) void gateway.getQuota().then((r) => { if (r.ok) setQuota((q) => mergeQuota(q, r.quota)); });
  }, [consent, usable, gateway]);

  async function agree() {
    if (await saveAiConsent()) setConsent(true);
    else Alert.alert(t('aiTranslate.alert.saveFailed.title'), t('aiTranslate.alert.saveFailed.body'));
  }

  async function translate() {
    const req = { text, direction, partnerLang: partner };
    const errs = validateTextRequest(req, t);
    if (errs.length) { Alert.alert(t('aiTranslate.alert.invalid.title'), errs.join('\n')); return; }
    if (!consent) { setError('consent_required'); return; }
    const body = `${direction}|${partner}|${text}`;
    if (keyRef.current?.body !== body) keyRef.current = { body, key: newLocalId() };
    setBusy(true);
    setError(null);
    let attempt = 0;
    for (;;) {
      const r = await gateway.translateText(req, keyRef.current.key);
      if (r.quota) setQuota((q) => mergeQuota(q, r.quota!));
      // 同じキーを使い続けるのは、届いたか分からない時（offline）と中継で処理中の時（busy）だけ。答えが返った後は新しいキーにする
      // （中継は同じキーの再送に 409 を返すので、失敗の後に同じキーでは二度と通らない。2026-11-25 検収 B2）
      if (!keepIdempotencyKey(r.ok ? 'success' : r.code)) keyRef.current = { body, key: newLocalId() };
      if (r.ok) { setResult(r.translation); break; }
      if (!shouldRetryText(r.code, attempt)) { setError(r.code); break; }
      attempt += 1;
    }
    setBusy(false);
  }

  async function speak() {
    if (!result) return;
    const { target } = languagePair({ direction, partnerLang: partner });
    await speakText({ text: result, language: target === 'ja' ? 'ja-JP' : target }, { onStart: () => {}, onFinish: () => {}, onError: () => {} });
  }

  function startVoice() {
    if (!consent) { setError('consent_required'); return; }
    void stopSpeaking();
    void session.start();
  }

  const err = error ? describeAiError(error, t) : voice.localIssue ? describeVoiceIssue(voice.localIssue, t) : voice.error ? describeAiError(voice.error, t) : null;
  const voiceActive = voice.phase === 'active' || voice.phase === 'connecting' || voice.phase === 'reconnecting' || voice.phase === 'draining';
  const n = countChars(text.trim());

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content} keyboardShouldPersistTaps="handled">
      <AccessNotice access={access} />
      {gateway.kind === 'mock' && <Notice>{t('aiTranslate.dev.mock')}</Notice>}
      {gateway.kind === 'unconfigured' && <Notice>{t('aiTranslation.error.unconfigured')}</Notice>}
      <ThemedText style={pp.muted}>{formatQuota(quota, t)}</ThemedText>

      {consent === false && (
        <SectionCard>
          <ThemedText style={pp.h2}>{t('aiTranslate.consent.title')}</ThemedText>
          <ThemedText style={pp.muted}>{t('aiTranslate.consent.body', { app: t('app.name') })}</ThemedText>
          <PrimaryButton title={t('aiTranslate.consent.agree')} onPress={agree} disabled={!usable} />
        </SectionCard>
      )}

      <View style={pp.chips}>
        <Chip label={t('aiTranslate.direction.fromJa')} selected={direction === 'from_ja'} onPress={() => { if (!voiceActive) setDirection('from_ja'); }} />
        <Chip label={t('aiTranslate.direction.toJa')} selected={direction === 'to_ja'} onPress={() => { if (!voiceActive) setDirection('to_ja'); }} />
      </View>
      <View style={pp.chips}>
        {PARTNER_LANGS.map((l) => <Chip key={l} label={getLanguageDisplayName(l, t)} selected={partner === l} onPress={() => { if (!voiceActive) setPartner(l); }} />)}
      </View>

      <ThemedText style={pp.h2}>{t('aiTranslate.text.heading')}</ThemedText>
      <FormInput label={t('aiTranslate.text.label', { count: n, max: DEFAULT_TEXT_MAX_CHARS })} value={text} onChangeText={setText} multiline editable={usable} />
      <PrimaryButton title={t('aiTranslate.text.translate')} onPress={translate} loading={busy} disabled={!usable || busy || n === 0} />
      {result && (
        <SectionCard>
          <ThemedText selectable>{result}</ThemedText>
          <GhostButton title={t('translation.speak.label')} tone="primary" onPress={speak} />
        </SectionCard>
      )}

      <ThemedText style={pp.h2}>{t('aiTranslate.voice.heading')}</ThemedText>
      <ThemedText style={pp.muted}>
        {voice.sessionRemainingMs != null && voiceActive
          ? t('aiTranslate.voice.statusRemaining', { phase: t(VOICE_PHASE_KEYS[voice.phase]), remaining: formatDurationMs(voice.sessionRemainingMs, t) })
          : t('aiTranslate.voice.status', { phase: t(VOICE_PHASE_KEYS[voice.phase]) })}
      </ThemedText>
      {!voiceReady && <Notice>{t('aiTranslate.voice.notReady')}</Notice>}
      {voice.phase === 'active' && <ThemedText style={pp.muted}>{voice.playing ? t('aiTranslate.voice.playing') : t('aiTranslate.voice.listening')}</ThemedText>}
      {voice.provisional && voiceActive && <Notice>{t('aiTranslate.voice.provisional')}</Notice>}
      {voice.warningRemainingMs != null && <Notice>{t('aiTranslation.voice.warn', { remaining: formatDurationMs(voice.warningRemainingMs, t) })}</Notice>}
      {voice.phase === 'closed' && <ThemedText style={pp.muted}>{describeClosedReason(voice.closedReason, t)}</ThemedText>}
      {voiceActive ? (
        <SecondaryButton title={t('aiTranslate.voice.stop')} onPress={session.stop} disabled={voice.phase === 'draining'} />
      ) : (
        <PrimaryButton title={t('aiTranslate.voice.start')} onPress={startVoice} disabled={!usable || !voiceReady} />
      )}
      {voice.playing && <GhostButton title={t('aiTranslate.voice.stopPlayback')} tone="primary" onPress={session.stopPlayback} />}

      {err && (
        <SectionCard>
          <ThemedText style={pp.error}>{err.message}</ThemedText>
          {err.recovery === 'use_device_translation' && <GhostButton title={t('aiTranslate.recovery.openTranslation')} tone="primary" onPress={() => router.push('/translation')} />}
          {err.recovery === 'restore_purchase' && <GhostButton title={t('plan.restore')} tone="primary" onPress={() => router.push('/purchase-restore')} />}
          {(err.recovery === 'retry' || err.recovery === 'retry_later') && <GhostButton title={t('aiTranslate.recovery.retry')} tone="primary" onPress={() => { setError(null); session.reset(); }} />}
        </SectionCard>
      )}
    </ScrollView>
  );
}
