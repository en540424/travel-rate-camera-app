/**
 * PX-04 案B（A5）：AI 音声翻訳の会話の hook。**副作用の配線だけ**（状態遷移は `ai-conversation-core.ts`、実行は `ai-conversation-runner.ts`）。
 * PCM の音声の hook（`use-voice-session.ts`）とは別で、音声の口・音声の取り込みは使わない（中継へ送るのは端末内で認識した文字だけ）。
 *
 * - 公開のフラグ `AI_CONVERSATION_READY` が偽の間は、開発の模擬の中継でだけ始まる（模擬は `getAiGateway` が __DEV__ の時だけ選ぶ）
 * - 端末内の認識の確認（A2）が入るまで、認識はどの言語も始まらない（`on_device_unverified`）
 * - 画面が隠れた（blur・タブの切り替え・画面を閉じる）・背面に回った：認識を破棄して読み上げを止め、会話を終える。戻っても自動で再開しない
 * **実機での動作は未確認。**
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { AI_CONVERSATION_READY } from '@/config/ai-gateway';
import { resolveTtsRate, resolveVoiceSelection } from '@/config/speech-locales';
import { hasAiConsent } from '@/lib/ai/ai-consent';
import { createConversationRunner } from '@/lib/ai/ai-conversation-runner';
import type { AiGateway } from '@/lib/ai/ai-gateway-types';
import type { AiQuota } from '@/lib/ai/ai-translation-core';
import { abortStrictRecognition, checkStrictRecognitionAvailability, startStrictRecognition, stopStrictRecognition } from '@/lib/ai/ai-voice-recognition';
import { monotonicNow } from '@/lib/monotonic-clock';
import { getSpeechSynthesisEnvironment, speakText, stopSpeaking } from '@/lib/speech-synthesis-service';
import { getVoicePreferences } from '@/lib/tts-voice-preferences';

const TICK_MS = 250;

/** マイクの許可だけを求める（端末内の認識の指定では、音声認識の許可は使わない） */
async function requestMicPermission(): Promise<'granted' | 'denied' | 'unavailable'> {
  try {
    const { ExpoSpeechRecognitionModule } = await import('expo-speech-recognition');
    const res = await ExpoSpeechRecognitionModule.requestMicrophonePermissionsAsync();
    return res.granted ? 'granted' : 'denied';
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

/** 本物の部品をつないだ実行器 */
function createDefaultRunner(gateway: AiGateway) {
  return createConversationRunner({
    gateway,
    enabled: AI_CONVERSATION_READY || gateway.kind === 'mock',
    // 端末の時計を戻しても期限が延びない時計
    now: monotonicNow,
    randomId: () => Math.random().toString(36).slice(2, 10),
    hasConsent: hasAiConsent,
    checkRecognition: checkStrictRecognitionAvailability,
    requestMicPermission,
    recognition: { start: startStrictRecognition, stop: stopStrictRecognition, abort: abortStrictRecognition },
    speech: { speak, stop: stopSpeaking },
  });
}

export function useConversationSession({ gateway, onQuota }: { gateway: AiGateway; onQuota?: (quota: Partial<AiQuota>) => void }) {
  const runner = useMemo(() => createDefaultRunner(gateway), [gateway]);
  useEffect(() => (onQuota ? runner.subscribeQuota(onQuota) : undefined), [runner, onQuota]);

  const state = useSyncExternalStore(runner.subscribe, runner.getState, runner.getState);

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
    const sub = AppState.addEventListener('change', apply);
    return () => sub.remove();
  }, [runner]);

  // 画面を離れた（blur。unmount の時も同じ後片付けが走る）
  useFocusEffect(useCallback(() => () => runner.leave(), [runner]));

  return {
    state,
    start: runner.start,
    listen: runner.listen,
    doneTalking: runner.doneTalking,
    stopSpeech: runner.stopSpeech,
    end: runner.end,
    reset: runner.reset,
  };
}
