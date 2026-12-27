/**
 * PX-04 案B（A6 §5）：開発用の見本の認識。**開発の Build（`__DEV__`）で、かつ模擬の中継の時だけ**使う（`selectConversationRecognition`）。
 * 端末の認識を使わずに画面と会話の流れを見るための物で、マイクを使わない・許可を求めない・通信しない。release と本物の中継では使わない。
 * 端末内の認識の部品（`modules/on-device-speech`）が入った開発のアプリでも、模擬の中継の間はこちらになる（本物で試す手順は、その README の「準備」）。
 */
import type { StrictRecognitionCallbacks } from './ai-voice-recognition';
import { gateStrictRecognition, type StrictGateResult, type StrictStartResult } from './ai-voice-recognition-core';

export type ConversationRecognitionParts = {
  checkRecognition: (language: string) => Promise<StrictGateResult>;
  requestMicPermission: (stillWanted: () => boolean) => Promise<'granted' | 'denied' | 'unavailable'>;
  recognition: {
    start: (language: string, callbacks: StrictRecognitionCallbacks) => Promise<StrictStartResult>;
    stop: () => Promise<void>;
    abort: () => Promise<void>;
  };
};

/** 見本を使うかを決める唯一の所 */
export function selectConversationRecognition(
  env: { dev: boolean; gatewayKind: string },
  real: ConversationRecognitionParts,
  sample: () => ConversationRecognitionParts,
): { parts: ConversationRecognitionParts; sample: boolean } {
  return env.dev === true && env.gatewayKind === 'mock' ? { parts: sample(), sample: true } : { parts: real, sample: false };
}

/** 途中の文を少しずつ返す間隔 */
export const SAMPLE_STEP_MS = 300;

/** 決まった短い文（翻訳の対象の見本。画面の文ではない） */
export function sampleSentence(language: string): string {
  return `[sample:${language}] where is the station`;
}

export function createSampleRecognition(): ConversationRecognitionParts {
  let current: { callbacks: StrictRecognitionCallbacks; timers: ReturnType<typeof setTimeout>[]; said: string } | null = null;
  const drop = () => {
    const session = current;
    current = null;
    session?.timers.forEach(clearTimeout);
    return session;
  };
  const gate = (language: string) => gateStrictRecognition({ platform: 'ios', languageCode: language, probe: () => true });
  return {
    checkRecognition: gate,
    requestMicPermission: async () => 'granted',
    recognition: {
      async start(language, callbacks) {
        drop();
        const checked = await gate(language);
        if (!checked.ok) return checked;
        const session = { callbacks, timers: [] as ReturnType<typeof setTimeout>[], said: '' };
        current = session;
        const words = sampleSentence(language).split(' ');
        session.timers = words.map((_, i) => setTimeout(() => {
          session.said = words.slice(0, i + 1).join(' ');
          callbacks.onInterim(session.said);
        }, SAMPLE_STEP_MS * (i + 1)));
        return { ok: true, locale: checked.locale };
      },
      async stop() {
        const session = drop();
        if (!session) return;
        if (session.said !== '') session.callbacks.onFinal(session.said);
        session.callbacks.onEnd();
      },
      async abort() {
        drop();
      },
    },
  };
}
