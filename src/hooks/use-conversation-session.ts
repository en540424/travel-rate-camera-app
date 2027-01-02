/**
 * PX-04 案B（A5）：AI 音声翻訳の会話の hook。**副作用の配線だけ**（状態遷移は `ai-conversation-core.ts`、実行は `ai-conversation-runner.ts`）。
 * PCM の音声の hook（`use-voice-session.ts`）とは別で、音声の口・音声の取り込みは使わない（中継へ送るのは端末内で認識した文字だけ）。
 *
 * - 公開のフラグ `AI_CONVERSATION_READY` が偽の間は、開発の模擬の中継でだけ始まる（模擬は `getAiGateway` が開発の版＝`DEV_PRO_PLUS_PREVIEW` の時だけ選ぶ）
 * - 始める前に、両方の言語の端末内の認識を確かめて返す（`availability`。認識は始めない・許可を求めない）。画面を離れた後・言語を替えた後の答えは使わない
 * - 開発の Build の模擬の中継では、見本の認識（`ai-conversation-dev-recognition.ts`）を使う
 * - 端末内の認識の native（`modules/on-device-speech`・A2）が無い Build では、認識はどの言語も始まらない（`on_device_unverified`）
 * - 画面が隠れた（blur・タブの切り替え・画面を閉じる）・背面に回った：認識を破棄して読み上げを止め、会話を終える。戻っても自動で再開しない
 * **実機での動作は未確認。**
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { AI_CONVERSATION_READY } from '@/config/ai-gateway';
import { STANDALONE_DEV } from '@/config/feature-flags';
import { resolveTtsRate, resolveVoiceSelection } from '@/config/speech-locales';
import { hasAiConsent } from '@/lib/ai/ai-consent';
import { createSampleRecognition, selectConversationRecognition, type ConversationRecognitionParts } from '@/lib/ai/ai-conversation-dev-recognition';
import { createConversationRunner } from '@/lib/ai/ai-conversation-runner';
import { availabilityAfterEnd, type ConversationAvailability } from '@/lib/ai/ai-conversation-screen-core';
import type { AiGateway } from '@/lib/ai/ai-gateway-types';
import type { AiQuota } from '@/lib/ai/ai-translation-core';
import { abortStrictRecognition, checkStrictRecognitionAvailability, startStrictRecognition, stopStrictRecognition } from '@/lib/ai/ai-voice-recognition';
import { monotonicNow } from '@/lib/monotonic-clock';
import { getSpeechSynthesisEnvironment, speakText, stopSpeaking } from '@/lib/speech-synthesis-service';
import { getVoicePreferences } from '@/lib/tts-voice-preferences';

const TICK_MS = 250;

/**
 * 「始める」の後にだけ呼ぶ。マイクの許可に続けて、音声認識の許可を求める（Human 決定 2026-12-25・75）。
 * 音声認識は、許可済みなら求めない。どちらか 1 つでも無ければ `denied`。制限が掛かっている時も同じ。
 * その時は会話の接続を開かず、回数も使わない（始める前の残りの読み取り `getQuota` だけは 1 回呼ぶ）。
 * マイクの窓の間に要らなくなった（`stillWanted` が偽＝離れた・背面・終了・時間切れ）時は、2 つ目の窓を出さない
 */
async function requestMicPermission(stillWanted: () => boolean): Promise<'granted' | 'denied' | 'unavailable'> {
  try {
    const { ExpoSpeechRecognitionModule } = await import('expo-speech-recognition');
    const res = await ExpoSpeechRecognitionModule.requestMicrophonePermissionsAsync();
    if (!res.granted) return 'denied';
    if ((await ExpoSpeechRecognitionModule.getSpeechRecognizerPermissionsAsync()).granted) return 'granted';
    if (!stillWanted()) return 'unavailable';
    return (await ExpoSpeechRecognitionModule.requestSpeechRecognizerPermissionsAsync()).granted ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/** 訳の読み上げ。その言語の声が無ければ読まない（別の言語の声で代わりに読まない） */
async function speak(text: string, language: string, stillWanted: () => boolean, done: (issue: 'unsupported' | 'failed' | null) => void): Promise<void> {
  const [env, prefs] = await Promise.all([getSpeechSynthesisEnvironment(), getVoicePreferences()]);
  if (!stillWanted()) return;
  const selection = env.available ? resolveVoiceSelection(language, prefs[language] ?? null, env.voices) : null;
  if (!selection) return done('unsupported');
  const started = await speakText(
    { text, language: selection.language, voiceIdentifier: selection.voiceIdentifier, rate: resolveTtsRate(language) },
    { onStart: () => {}, onFinish: () => done(null), onError: () => done('failed') },
  );
  if (started === 'failed') done('failed');
  else if (started === 'cancelled') done(null);
}

/** 端末の認識の部品（本物） */
const DEVICE_RECOGNITION: ConversationRecognitionParts = {
  checkRecognition: checkStrictRecognitionAvailability,
  requestMicPermission,
  recognition: { start: startStrictRecognition, stop: stopStrictRecognition, abort: abortStrictRecognition },
};

/** 本物の部品をつないだ実行器 */
function createDefaultRunner(gateway: AiGateway, enabled: boolean, parts: ConversationRecognitionParts) {
  return createConversationRunner({
    gateway,
    enabled,
    // 端末の時計を戻しても期限が延びない時計
    now: monotonicNow,
    randomId: () => Math.random().toString(36).slice(2, 10),
    hasConsent: hasAiConsent,
    ...parts,
    speech: { speak, stop: stopSpeaking },
  });
}

export function useConversationSession({ gateway, onQuota, self, partner }: {
  gateway: AiGateway;
  onQuota?: (quota: Partial<AiQuota>) => void;
  /** 画面で選んでいる組（始める前の確認に使う） */
  self: string;
  partner: string;
}) {
  const ready = AI_CONVERSATION_READY || gateway.kind === 'mock';
  const recognizer = useMemo(() => selectConversationRecognition({ dev: __DEV__ || STANDALONE_DEV, gatewayKind: gateway.kind }, DEVICE_RECOGNITION, createSampleRecognition), [gateway]);
  const runner = useMemo(() => createDefaultRunner(gateway, ready, recognizer.parts), [gateway, ready, recognizer]);
  useEffect(() => (onQuota ? runner.subscribeQuota(onQuota) : undefined), [runner, onQuota]);

  // 始める前の可否。答えは確かめた組と一緒に持ち、今の組と違えば「確認中」
  // `endedRun`：会話の外で確かめた時の会話の番号（その会話が終わった後の結果か、を見る）
  const [checked, setChecked] = useState<{ self: string; partner: string; endedRun: number; returned: number; result: ConversationAvailability } | null>(null);
  // アプリが前面に戻った回数（会話の外なら確かめ直す）
  const [returned, setReturned] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!ready) return;
    let stale = false;
    const at = runner.getState();
    const endedRun = at.link === 'ended' || at.link === 'idle' ? at.run : -1;
    const check = (language: string) => recognizer.parts.checkRecognition(language)
      .then((r) => (r.ok ? null : r.reason), () => 'on_device_unverified' as const);
    void Promise.all([check(self), check(partner)]).then(([a, b]) => {
      if (!stale) setChecked({ self, partner, endedRun, returned, result: { self: a, partner: b } });
    });
    return () => {
      stale = true;
      setChecked(null);
    };
  }, [ready, recognizer, runner, self, partner, returned]));

  const state = useSyncExternalStore(runner.subscribe, runner.getState, runner.getState);
  const availability = checked && checked.self === self && checked.partner === partner
    ? availabilityAfterEnd(checked.result, state, checked, checked.endedRun === state.run)
    : null;

  // 期限の時計。会話が動いている間だけ回す
  const live = state.link !== 'idle' && state.link !== 'ended';
  useEffect(() => {
    if (!live) return;
    const t = setInterval(runner.tick, TICK_MS);
    return () => clearInterval(t);
  }, [live, runner]);

  useEffect(() => {
    // 起動直後の 'unknown' などは前面とみなす（以後の change で直る）
    const apply = (next: string) => runner.appState(next === 'background' ? 'background' : next === 'inactive' ? 'inactive' : 'active');
    apply(AppState.currentState);
    const sub = AppState.addEventListener('change', (next) => {
      apply(next);
      const { link } = runner.getState();
      if (next === 'active' && (link === 'idle' || link === 'ended')) setReturned((n) => n + 1);
    });
    return () => sub.remove();
  }, [runner]);

  // 画面を離れた（blur。unmount の時も同じ後片付けが走る）
  useFocusEffect(useCallback(() => () => runner.leave(), [runner]));

  return {
    state,
    ready,
    availability,
    /** 会話の外でアプリが前面に戻った回数 */
    returned,
    devSample: recognizer.sample,
    start: runner.start,
    listen: runner.listen,
    doneTalking: runner.doneTalking,
    stopSpeech: runner.stopSpeech,
    end: runner.end,
    revoke: runner.revoke,
    consented: runner.consented,
    reset: runner.reset,
  };
}
