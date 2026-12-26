/**
 * PX-04 案B（A5）：会話の状態遷移（`ai-conversation-core.ts`）の effects を、部品の口（ports）で実行する。React・native を import しない
 * （`node --test` で偽の部品を差して検証する。本物の部品をつなぐのは `use-conversation-session.ts`）。
 *
 * 守ること：
 *  - 認識を始めるのは、読み上げの停止・前の認識の破棄が**済んだ後**（`quiet`）。読み上げるのも同じ。
 *  - 遅れて終わった非同期（接続・開始・読み上げの準備）は、番号が今の物でなければ使わずに片付ける。
 *  - 中身（話した文・訳）をログに書かない・保存しない。
 */
import { CONVERSATION_IDLE, stepConversation, type ConversationEffect, type ConversationEvent, type ConversationGateCheck, type ConversationSide, type ConversationState } from './ai-conversation-core';
import type { ConversationConnection, AiGateway } from './ai-gateway-types';
import type { AiQuota } from './ai-translation-core';
import type { StrictRecognitionCallbacks } from './ai-voice-recognition';
import type { StrictGateResult, StrictStartResult } from './ai-voice-recognition-core';

export type ConversationPorts = {
  gateway: Pick<AiGateway, 'kind' | 'openConversation' | 'getQuota'>;
  /** 公開のフラグ（偽の間は始めない） */
  enabled: boolean;
  now: () => number;
  randomId: () => string;
  hasConsent: () => Promise<boolean>;
  /** 始めずに確かめる（`checkStrictRecognitionAvailability`） */
  checkRecognition: (language: string) => Promise<StrictGateResult>;
  /** `stillWanted`＝まだこの許可を待っている（偽なら、次の窓を出さない） */
  requestMicPermission: (stillWanted: () => boolean) => Promise<'granted' | 'denied' | 'unavailable'>;
  recognition: {
    start: (language: string, callbacks: StrictRecognitionCallbacks) => Promise<StrictStartResult>;
    stop: () => Promise<void>;
    abort: () => Promise<void>;
  };
  speech: {
    /** 読み上げる。`done` は終わった時に 1 回（声が無い＝'unsupported'） */
    speak: (text: string, language: string, stillWanted: () => boolean, done: (issue: 'unsupported' | 'failed' | null) => void) => Promise<void>;
    stop: () => Promise<void>;
  };
};

const SPEECH_STOP_MAX_MS = 2_000;

type Body = ConversationEvent extends infer E ? (E extends ConversationEvent ? Omit<E, 'now'> : never) : never;

export function createConversationRunner(ports: ConversationPorts) {
  let state: ConversationState = CONVERSATION_IDLE;
  const listeners = new Set<() => void>();
  const queue: Body[] = [];
  let draining = false;
  const connections = new Map<number, ConversationConnection>();
  let quiet: Promise<unknown> = Promise.resolve();
  const quotaListeners = new Set<(quota: Partial<AiQuota>) => void>();

  const silence = (p: Promise<unknown>) => {
    quiet = Promise.all([quiet, p.catch(() => {})]);
  };
  /** 読み上げの停止を待つ上限。実時間の timer は持たず、`tick` が `ports.now()` で切る */
  const stopWaits = new Set<{ at: number; release: () => void }>();
  const capped = (p: Promise<unknown>) =>
    new Promise<void>((resolve) => {
      const wait = {
        at: ports.now() + SPEECH_STOP_MAX_MS,
        release: () => {
          stopWaits.delete(wait);
          resolve();
        },
      };
      stopWaits.add(wait);
      void p.catch(() => {}).then(wait.release);
    });

  function dispatch(event: Body): void {
    queue.push(event);
    if (draining) return;
    draining = true;
    try {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const before = state;
        const out = stepConversation(state, { ...next, now: ports.now() } as ConversationEvent);
        state = out.state;
        for (const effect of out.effects) run(effect);
        if (state !== before) for (const l of listeners) l();
      }
    } finally {
      draining = false;
    }
  }

  async function check(run_: number, self: string, partner: string): Promise<void> {
    const consent = await ports.hasConsent().catch(() => false);
    if (state.run !== run_ || state.link !== 'preparing') return;
    let gate: ConversationGateCheck | null = null;
    let a: StrictGateResult | null = null;
    let b: StrictGateResult | null = null;
    // 同意が無ければ、中継へは何も尋ねない
    if (consent) {
      const q = await ports.gateway.getQuota().catch(() => ({ ok: false as const, code: 'offline' as const }));
      if (state.run !== run_ || state.link !== 'preparing') return;
      if (q.ok) {
        for (const l of quotaListeners) l(q.quota);
        gate = { ok: true, remainingMs: q.quota.voiceRemainingMs ?? null, periodEnd: q.quota.periodEnd ?? null, region: q.region?.voice, service: q.services?.voice, reason: q.services?.voiceReason, consentRefused: q.textConsentRefused };
      } else gate = { ok: false, code: q.code };
      const unverified: StrictGateResult = { ok: false, reason: 'on_device_unverified' };
      [a, b] = await Promise.all([self, partner].map((l) => ports.checkRecognition(l).catch(() => unverified)));
    }
    dispatch({ type: 'checked', run: run_, consent, gate, self: a && !a.ok ? a.reason : null, partner: b && !b.ok ? b.reason : null });
  }

  async function open(conn: number, resume: ConversationState['resume']): Promise<void> {
    const wanted = () => state.conn === conn && state.socket;
    const made = await ports.gateway
      .openConversation({ resume }, {
        onOpen: () => dispatch({ type: 'socket_open', conn }),
        onMessage: (message) => dispatch({ type: 'server', conn, message }),
        onClosed: () => dispatch({ type: 'socket_closed', conn }),
      })
      .catch(() => ({ error: 'offline' as const }));
    if ('error' in made) {
      dispatch({ type: 'open_failed', conn, code: made.error });
      return;
    }
    // 開いている途中に終わった・次の接続へ移った：使わずに閉じる
    if (!wanted()) {
      made.stop();
      made.close();
      return;
    }
    connections.set(conn, made);
  }

  async function startMic(mic: number, language: string): Promise<void> {
    await quiet;
    const current = () => state.turn.kind === 'mic' && state.turn.mic === mic;
    if (!current()) return;
    const result = await ports.recognition
      .start(language, {
        onInterim: (text) => dispatch({ type: 'mic_text', mic, text, final: false }),
        onFinal: (text) => dispatch({ type: 'mic_text', mic, text, final: true }),
        onError: (code) => dispatch({ type: 'mic_error', mic, code }),
        onEnd: () => dispatch({ type: 'mic_end', mic }),
      })
      .catch((): StrictStartResult => ({ ok: false, reason: 'start_failed' }));
    if (!result.ok) {
      dispatch({ type: 'mic_refused', mic, reason: result.reason });
      return;
    }
    if (current()) dispatch({ type: 'mic_started', mic });
    // 始まった時には要らなくなっていた（次の回が始まっていれば、その開始が前の回を畳む）
    else if (state.turn.kind !== 'mic') silence(ports.recognition.abort());
  }

  async function speak(token: number, text: string, language: string): Promise<void> {
    await quiet;
    const wanted = () => state.turn.kind === 'speaking' && state.turn.token === token;
    if (!wanted()) return;
    await ports.speech
      .speak(text, language, wanted, (issue) => dispatch({ type: 'speech_done', token, issue }))
      .catch(() => dispatch({ type: 'speech_done', token, issue: 'failed' }));
  }

  function run(effect: ConversationEffect): void {
    switch (effect.type) {
      case 'check':
        void check(effect.run, effect.self, effect.partner);
        return;
      case 'request_permission':
        void ports.requestMicPermission(() => state.link === 'preparing' && state.step === 'permission' && state.run === effect.run)
          .catch(() => 'unavailable' as const)
          .then((result) => dispatch({ type: 'permission', run: effect.run, result }));
        return;
      case 'open':
        void open(effect.conn, effect.resume);
        return;
      case 'send_utterance':
        if (!connections.get(effect.conn)?.sendUtterance(effect.utterance)) dispatch({ type: 'send_failed', conn: effect.conn, utteranceId: effect.utterance.id });
        return;
      case 'send_speaking':
        connections.get(effect.conn)?.sendSpeaking();
        return;
      case 'send_stop':
        connections.get(effect.conn)?.stop();
        return;
      case 'close':
        connections.get(effect.conn)?.close();
        connections.delete(effect.conn);
        return;
      case 'mic_start':
        void startMic(effect.mic, effect.language);
        return;
      case 'mic_stop':
        void ports.recognition.stop().catch(() => {});
        return;
      case 'mic_abort':
        silence(ports.recognition.abort());
        return;
      case 'speak':
        void speak(effect.token, effect.text, effect.language);
        return;
      case 'speech_stop':
        silence(capped(ports.speech.stop()));
    }
  }

  /** 認識を一度でも始めていれば、破棄を頼む（冪等） */
  function releaseMic(): void {
    if (state.mic > 0) silence(ports.recognition.abort());
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** 始める前の確認で中継が返した枠（画面の残りの表示用） */
    subscribeQuota(listener: (quota: Partial<AiQuota>) => void) {
      quotaListeners.add(listener);
      return () => {
        quotaListeners.delete(listener);
      };
    },
    start: (self: string, partner: string) =>
      dispatch({ type: 'start', self, partner, idPrefix: ports.randomId(), enabled: ports.enabled }),
    listen: (side: ConversationSide) => dispatch({ type: 'listen', side }),
    doneTalking: () => dispatch({ type: 'done_talking' }),
    stopSpeech: () => dispatch({ type: 'stop_speech' }),
    end: () => dispatch({ type: 'end' }),
    /** 権利か同意が無くなった：会話を終える */
    revoke: (code?: 'consent_required') => dispatch({ type: 'revoke', ...(code ? { code } : {}) }),
    /** 同意した：同意が要るという知らせを消す */
    consented: () => dispatch({ type: 'consented' }),
    /** 画面を離れた。認識の入口は、JS の上で閉じた後も動いていることがあるので、必ず破棄する */
    leave() {
      dispatch({ type: 'leave' });
      releaseMic();
    },
    reset: () => dispatch({ type: 'reset' }),
    appState(app: 'active' | 'inactive' | 'background') {
      dispatch({ type: 'app', app });
      if (app === 'background') releaseMic();
    },
    tick() {
      for (const wait of [...stopWaits]) if (ports.now() >= wait.at) wait.release();
      dispatch({ type: 'tick' });
    },
  };
}

export type ConversationRunner = ReturnType<typeof createConversationRunner>;
