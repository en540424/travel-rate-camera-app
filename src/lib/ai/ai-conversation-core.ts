/**
 * PX-04 案B（A5）：AI 音声翻訳の会話の状態遷移（純粋・`node --test` で検証）。設計 `PX04案B_AI音声翻訳とH-X09暫定枠_設計_2026-12-06` §2・§3-2・§4。
 * `step(state, event) → { state, effects }`。時計（`event.now`）・乱数（`idPrefix`）は引数で、I/O は `effects` を実行する側
 * （`ai-conversation-runner.ts`）が行う。**中身（話した文・訳）はこの状態の中だけに持ち、保存もログもしない。**
 *
 * 状態は 2 軸：`link`（中継との接続）と `turn`（1 発話の流れ）。`turn` は 1 つだけなので、
 * 認識（mic）・訳の待ち（translating）・読み上げ（speaking）は同時に起きない（半二重）。
 *
 * ■ 守ること
 *  - 発話を送るのは、認識が終わった時（`mic_end`）の 1 回だけ。失敗した認識・止めた認識の文は送らない。送り直さない。
 *  - 残りの利用時間の正は中継。端末で減らさない・計算しない。**始める前の `getQuota` が残り 0 なら接続しない。** 接続中の `quota`・`warn` の残りは、
 *    この接続が予約した分（リース）を引いた値なので、0 でもまだ話せる。接続中に止めるのは中継（`draining`・`closed`・`error`）。
 *  - つなぎ直しは、間隔と期限（切断から 25 秒）と回数（接続が開いた再開を会話全体で 6 回）を決め、超えたら終える。自分で新しい会話は始めない
 *    （例外は、最初の開始が `busy` の時の 1 回だけの試し直し）。
 *  - 古い接続・認識・読み上げの答えは、番号（conn・mic・token）と発話の id で捨てる。
 *  - 端末側の期限を必ず置く（どの状態でも、時計だけが進めば `ended` に着く）。
 */
import { CONVERSATION_SPEAKING_INTERVAL_MS, normalizeUtteranceText, trimUtteranceText, utf8Length, utteranceIssue, type ConversationResume, type ConversationServerMessage, type ConversationUtterance } from './ai-conversation-protocol';
import { AI_RELAY_CAPS_NOW, toAiWire, type AiRelayCaps } from './ai-language-core';
import { isAiRelayPair, toTranslationErrorCode, type AiErrorCode, type AiRegionStatus } from './ai-translation-core';
import { accumulateFinalTranscript, EMPTY_TRANSCRIPT_ACCUMULATOR, joinTranscript } from '../speech-transcript-accumulator';
import type { StrictRecognitionErrorCode, StrictStartFailure } from './ai-voice-recognition-core';

/** 中継の台帳の `max_resumes`（会話全体で数える。つなぎ直せても 0 に戻さない） */
export const CONVERSATION_MAX_RESUMES = 6;
/** 試す前の待ち（最後の値を繰り返す）。期限が先に切れるまで試す */
export const CONVERSATION_RESUME_DELAYS_MS = [500, 1_000, 2_000, 4_000] as const;
/** 切断からこの時間を過ぎたら諦める（中継の台帳が再開を待つのは 30 秒） */
export const CONVERSATION_RESUME_WINDOW_MS = 25_000;
/** 期限の手前この時間より後には、新しい接続を始めない */
const RESUME_LAST_START_MS = 1_000;
/** 1 つの窓で、中継へ届いた交換の失敗（混み合い・停止・5xx）はこの回数で諦める */
export const CONVERSATION_RELAY_FAILURE_MAX = 4;
/** 中継へ届いた失敗の後の待ち（事業者側の失敗に続けて当てない） */
const RELAY_FAILURE_DELAYS_MS = [2_000, 4_000, 8_000] as const;
const RESUME_MIN_DELAY_MS = 500;
/** 開始が `busy`（前の会話が中継に残っている）の時、この間を置いて 1 回だけ試し直す */
export const CONVERSATION_BUSY_RETRY_MS = 5_000;
/** つなぎ直しの接続で、試し直す失敗（通信の断・混み合い・回数の上限・一時停止）。ほかの答えは決まった失敗として終える */
const RESUME_TEMPORARY: readonly AiErrorCode[] = ['offline', 'busy', 'rate_limited', 'budget_stop', 'provider_error'];
/** 会話の区切り（中継の 5 分）の残りがこれ以下になったら予告する */
export const CONVERSATION_SESSION_WARN_MS = 60_000;
/** 中継が終えた時の区切りの残りがこれ以下なら、5 分の区切りで終えたとみなす（中継は区切りの 3 秒前に入力を止める） */
const SESSION_LIMIT_MARGIN_MS = 6_000;

/** 端末側の期限と区切り。**どれも暫定の値（実機で確かめていない）** */
export const CONVERSATION_TIMING = Object.freeze({
  checkMs: 45_000,
  permissionMs: 120_000,
  connectMs: 25_000,
  /** つなぎ直しの接続が開くまで（開いた後は、切断からの期限まで返事を待つ） */
  resumeAttemptMs: 8_000,
  drainMs: 20_000,
  /** 訳の待ち（中継の事業者の時間切れ 12 秒より長くする） */
  replyMs: 20_000,
  /** 何も起きないまま待つ上限（中継の放置 60 秒より長くする） */
  idleMs: 90_000,
  micStartMs: 8_000,
  /** 話し終わりとみなす無音 */
  silenceMs: 1_800,
  noSpeechMs: 10_000,
  maxListenMs: 30_000,
  /** 停止の後の `onEnd` の待ち（入口の見張り 5 秒＋1 秒より長くする） */
  micStopMs: 8_000,
  speechMs: 60_000,
});

/** 認識の途中の文がここまで来たら区切る（上限の手前） */
const CUT_CHARS = 150;
const CUT_BYTES = 450;
const MAX_ENTRIES = 200;

export type ConversationSide = 'self' | 'partner';
export type ConversationLink = 'idle' | 'preparing' | 'connecting' | 'active' | 'reconnecting' | 'draining' | 'ended';

export type ConversationTurn =
  | { kind: 'none' }
  | {
      kind: 'mic';
      mic: number;
      side: ConversationSide;
      phase: 'starting' | 'listening' | 'stopping';
      deadline: number;
      silenceAt: number | null;
      maxAt: number;
      final: string;
      interim: string;
      /** 認識が失敗した回（`end` が来ても送らない） */
      failed: boolean;
    }
  | { kind: 'translating'; utteranceId: string; deadline: number }
  | { kind: 'speaking'; token: number; utteranceId: string; deadline: number };

export type ConversationEntry = {
  id: string;
  side: ConversationSide;
  source: string;
  target: string;
  text: string;
  translation: string | null;
  /** lost＝答えを受け取れないまま接続が切れた・終わった（中継は訳して数えたかもしれない。送り直さない） */
  status: 'translating' | 'done' | 'failed' | 'lost';
  error: AiErrorCode | null;
  speech: 'pending' | 'spoken' | 'no_voice' | 'failed' | 'skipped';
};

export type ConversationEndReason =
  | 'stopped' | 'background' | 'left' | 'idle' | 'limit' | 'superseded' | 'kill_switch' | 'budget' | 'relay_closed' | 'error' | 'timeout' | 'unavailable'
  /** つなぎ直しの接続は開いたが、返事を受け取れなかった */
  | 'resume_lost';

/** 端末側の理由（中継の語彙ではない） */
export type ConversationIssue =
  | 'disabled' | 'language_pair' | 'no_language_available' | 'mic_denied' | 'speech_unavailable' | 'audio_unavailable' | 'recognition_network'
  /** 接続できない（通信の断か、中継が接続の前に断ったかは端末から区別できない） */
  | 'cannot_connect'
  /** 中継が同意の版を断った・始める前の照会の版の一覧に無い（端末では同意済み＝アプリが古い）。端末の中の同意の検査には付けない */
  | 'update_required'
  /** マイクの許可の答えを待ったまま時間切れ */
  | 'permission_timeout'
  /** 終了の途中で、最後の訳が来ないまま期限 */
  | 'last_reply_missing'
  /** 会話の途中で、両側の認識が使えなくなった */
  | 'languages_lost'
  /** 前の会話が中継に残っている。少し待てば始められる */
  | 'busy_wait';

/** 会話は続くが、直前の回で起きた事（画面の一言） */
export type ConversationNotice =
  | 'no_speech' | 'mic_failed' | 'interrupted' | 'language_unavailable' | 'language_unverified'
  /** 上限を超えた分を切って送った */
  | 'input_trimmed'
  /** 聞き取った文を送らずに捨てた */
  | 'not_sent'
  /** 側を替える操作は、聞いていた文の送信にした（新しい側はもう一度押す） */
  | 'sent_before_switch';

/** 直前の回で、聞くのを区切った理由 */
export type ConversationListenStop = 'user' | 'silence' | 'max_time' | 'length' | 'no_speech' | 'side_switch';
/** `listen` を断った理由 */
export type ConversationListenRefusal = 'not_active' | 'background' | 'language_unavailable' | 'translating' | 'finishing_previous';

/** 上限で終わった時の種類（分けられない物は other） */
export type ConversationLimit = 'session' | 'month' | 'other';

export type ConversationEnd = { reason: ConversationEndReason; code: AiErrorCode | null; issue: ConversationIssue | null; limit: ConversationLimit | null };

export type ConversationState = {
  link: ConversationLink;
  /** 会話・接続・認識・読み上げの番号。会話をやり直しても戻さない（古い答えを捨てる） */
  run: number;
  conn: number;
  mic: number;
  speech: number;
  seq: number;
  idPrefix: string;
  step: 'check' | 'permission' | null;
  /** `link` の期限（preparing・connecting・つなぎ直しの 1 回・draining） */
  deadline: number | null;
  foreground: boolean;
  languages: { self: string; partner: string };
  /** 端末内の認識が使えない側と理由（null＝使える） */
  unavailable: { self: StrictStartFailure | null; partner: StrictStartFailure | null };
  /** この番号の接続を開いている・開こうとしている */
  socket: boolean;
  /** 今の接続が開いた（認証まで通った） */
  opened: boolean;
  /** 開いたのに返事を受け取れなかった再開がある */
  resumeUnanswered: boolean;
  /** つなぎ直しで試し直している一時的な失敗の種類（期限が切れた時の理由にする。通信の断は null） */
  resumeError: AiErrorCode | null;
  /** この窓で、中継へ届いた交換の失敗の回数 */
  relayFailures: number;
  busyRetried: boolean;
  /** 接続は閉じた。読み上げが終わったら、この理由で `ended` にする */
  closing: ConversationEnd | null;
  /** 中継が区切り（終了中）を知らせた時刻 */
  drainAt: number | null;
  /** 今の会話の区切りの時刻（中継の残りから） */
  sessionEndsAt: number | null;
  /** 区切りまで 60 秒以内 */
  sessionEndingSoon: boolean;
  listenStop: ConversationListenStop | null;
  listenRefused: ConversationListenRefusal | null;
  resume: ConversationResume | null;
  resumeCount: number;
  attempt: number;
  lostAt: number | null;
  retryAt: number | null;
  userStopped: boolean;
  lastActivityAt: number;
  lastSpeakingAt: number | null;
  turn: ConversationTurn;
  entries: ConversationEntry[];
  /** 月の枠の残り（中継の値）。**接続中は、この接続が予約した分を引いた値**なので、0 でも話せることがある */
  remainingMs: number | null;
  sessionRemainingMs: number | null;
  periodEnd: string | null;
  warnRemainingMs: number | null;
  provisional: boolean;
  notice: ConversationNotice | null;
  end: ConversationEnd | null;
};

export const CONVERSATION_IDLE: ConversationState = Object.freeze({
  link: 'idle', run: 0, conn: 0, mic: 0, speech: 0, seq: 0, idPrefix: 'u', step: null, deadline: null, foreground: true,
  languages: { self: 'ja', partner: 'en' }, unavailable: { self: null, partner: null }, socket: false, resume: null, resumeCount: 0, attempt: 0,
  lostAt: null, retryAt: null, userStopped: false, lastActivityAt: 0, lastSpeakingAt: null, turn: { kind: 'none' }, entries: [],
  remainingMs: null, sessionRemainingMs: null, periodEnd: null, warnRemainingMs: null, provisional: false, notice: null, end: null,
  opened: false, resumeUnanswered: false, resumeError: null, relayFailures: 0, busyRetried: false, closing: null, drainAt: null, sessionEndsAt: null, sessionEndingSoon: false,
  listenStop: null, listenRefused: null,
} as ConversationState);

/** 始める前の中継への確認（`getQuota`）の結果 */
export type ConversationGateCheck =
  | { ok: true; remainingMs: number | null; periodEnd: string | null; region: AiRegionStatus | undefined; service: boolean | undefined; reason?: string; consentRefused?: boolean }
  | { ok: false; code: AiErrorCode };

type EventBody =
  | { type: 'start'; self: string; partner: string; idPrefix: string; enabled: boolean }
  | { type: 'checked'; run: number; consent: boolean; gate: ConversationGateCheck | null; self: StrictStartFailure | null; partner: StrictStartFailure | null }
  | { type: 'permission'; run: number; result: 'granted' | 'denied' | 'unavailable' }
  | { type: 'open_failed'; conn: number; code: AiErrorCode }
  | { type: 'socket_open'; conn: number }
  | { type: 'server'; conn: number; message: ConversationServerMessage }
  | { type: 'socket_closed'; conn: number }
  | { type: 'send_failed'; conn: number; utteranceId: string }
  | { type: 'listen'; side: ConversationSide }
  | { type: 'done_talking' }
  | { type: 'mic_started'; mic: number }
  | { type: 'mic_refused'; mic: number; reason: StrictStartFailure }
  | { type: 'mic_text'; mic: number; text: string; final: boolean }
  | { type: 'mic_error'; mic: number; code: StrictRecognitionErrorCode }
  | { type: 'mic_end'; mic: number }
  | { type: 'speech_done'; token: number; issue: 'unsupported' | 'failed' | null }
  | { type: 'stop_speech' }
  | { type: 'end' }
  /** 会話の途中で権利が無くなった（アプリの側の判定） */
  | { type: 'revoke'; code?: 'consent_required' }
  | { type: 'consented' }
  | { type: 'leave' }
  | { type: 'app'; app: 'active' | 'inactive' | 'background' }
  | { type: 'tick' }
  | { type: 'reset' };

export type ConversationEvent = EventBody & { now: number };

export type ConversationEffect =
  | { type: 'check'; run: number; self: string; partner: string }
  | { type: 'request_permission'; run: number }
  | { type: 'open'; conn: number; resume: ConversationResume | null }
  | { type: 'send_utterance'; conn: number; utterance: ConversationUtterance }
  | { type: 'send_speaking'; conn: number }
  | { type: 'send_stop'; conn: number }
  | { type: 'close'; conn: number }
  | { type: 'mic_start'; mic: number; language: string }
  | { type: 'mic_stop' }
  | { type: 'mic_abort' }
  | { type: 'speak'; token: number; text: string; language: string }
  | { type: 'speech_stop' };

export type ConversationStep = { state: ConversationState; effects: ConversationEffect[] };

type Draft = { s: ConversationState; fx: ConversationEffect[]; now: number };

const NONE: ConversationTurn = { kind: 'none' };

/** 日本語を含まない組は、文章翻訳と同じ開け閉め（`AI_RELAY_CAPS_NOW`） */
export function conversationPairAllowed(self: string, partner: string, caps: AiRelayCaps = AI_RELAY_CAPS_NOW): boolean {
  return isAiRelayPair({ source: self, target: partner }) && toAiWire(self, partner, 'self_to_partner', caps) !== null;
}

/** 聞き取った文があるのに、まだ送っていない */
function hasHeard(t: ConversationTurn): boolean {
  return t.kind === 'mic' && !t.failed && normalizeUtteranceText(heard(t.final, t.interim)) !== '';
}

function patchEntry(d: Draft, id: string, patch: Partial<ConversationEntry>): void {
  d.s.entries = d.s.entries.map((e) => (e.id === id ? { ...e, ...patch } : e));
}

function addEntry(d: Draft, e: ConversationEntry): void {
  d.s.entries = [...d.s.entries, e].slice(-MAX_ENTRIES);
}

/** 認識を捨てる（送らない） */
function dropMic(d: Draft, notice: ConversationNotice | null = null): void {
  if (d.s.turn.kind !== 'mic') return;
  d.fx.push({ type: 'mic_abort' });
  d.s.turn = NONE;
  d.s.notice = notice;
}

function dropSpeech(d: Draft): void {
  const t = d.s.turn;
  if (t.kind !== 'speaking') return;
  d.fx.push({ type: 'speech_stop' });
  patchEntry(d, t.utteranceId, { speech: 'skipped' });
  d.s.turn = NONE;
}

function dropTranslating(d: Draft): void {
  const t = d.s.turn;
  if (t.kind !== 'translating') return;
  patchEntry(d, t.utteranceId, { status: 'lost', speech: 'skipped' });
  d.s.turn = NONE;
}

function dropSocket(d: Draft, sendStop: boolean): void {
  if (!d.s.socket) return;
  if (sendStop) d.fx.push({ type: 'send_stop', conn: d.s.conn });
  d.fx.push({ type: 'close', conn: d.s.conn });
  d.s.socket = false;
}

type EndExtra = { code?: AiErrorCode; issue?: ConversationIssue; limit?: ConversationLimit; sendStop?: boolean };

const endOf = (reason: ConversationEndReason, extra: EndExtra): ConversationEnd =>
  ({ reason, code: extra.code ?? null, issue: extra.issue ?? null, limit: extra.limit ?? null });

function finish(d: Draft, reason: ConversationEndReason, extra: EndExtra = {}): void {
  // 利用者が自分で終えたのでない時は、聞いた文を捨てたことを知らせる
  dropMic(d, hasHeard(d.s.turn) && reason !== 'stopped' && reason !== 'left' && reason !== 'background' ? 'not_sent' : null);
  dropSpeech(d);
  dropTranslating(d);
  dropSocket(d, extra.sendStop === true);
  d.s.link = 'ended';
  d.s.step = null;
  d.s.deadline = null;
  d.s.retryAt = null;
  d.s.lostAt = null;
  d.s.resume = null;
  d.s.closing = null;
  d.s.end = endOf(reason, extra);
}

const fail = (d: Draft, code: AiErrorCode, sendStop = false) => finish(d, 'error', { code, sendStop });

/** つなぎ直しを諦める。開いた接続の返事を受け取れなかった時は、そうと分かる理由にする */
function giveUp(d: Draft): void {
  if (d.s.resumeUnanswered || d.s.opened) return finish(d, 'resume_lost', { code: 'offline' });
  fail(d, d.s.resumeError ?? 'offline');
}

/** 次のつなぎ直しを予定する。回数・期限が尽きていれば終える */
function scheduleRetry(d: Draft): void {
  dropSocket(d, false);
  const s = d.s;
  if (s.opened) s.resumeUnanswered = true;
  s.opened = false;
  const room = (s.lostAt ?? d.now) + CONVERSATION_RESUME_WINDOW_MS - RESUME_LAST_START_MS - d.now;
  if (s.resumeCount >= CONVERSATION_MAX_RESUMES || room <= RESUME_MIN_DELAY_MS) return giveUp(d);
  const usual = CONVERSATION_RESUME_DELAYS_MS[Math.min(s.attempt, CONVERSATION_RESUME_DELAYS_MS.length - 1)];
  // 中継へ届いた失敗の後は長く待つ（通信の断に戻ったら、いつもの待ち）
  const delay = s.resumeError !== null ? Math.max(usual, RELAY_FAILURE_DELAYS_MS[Math.min(s.relayFailures, RELAY_FAILURE_DELAYS_MS.length) - 1] ?? 0) : usual;
  s.retryAt = d.now + Math.min(room, delay);
  s.deadline = null;
}

function socketLost(d: Draft): void {
  const s = d.s;
  if (s.link === 'connecting') return finish(d, 'error', { issue: 'cannot_connect' });
  if (s.link === 'draining') return finish(d, s.userStopped ? 'stopped' : 'relay_closed');
  if (s.link === 'reconnecting') {
    s.resumeError = null;
    return scheduleRetry(d);
  }
  if (s.link !== 'active') return;
  // 聞いている途中の文は送らない。訳の途中の発話は、中継が訳して数えたかもしれないので送り直さない
  dropMic(d, 'interrupted');
  dropTranslating(d);
  if (!s.resume) return fail(d, 'offline');
  s.link = 'reconnecting';
  s.lostAt = d.now;
  s.attempt = 0;
  s.resumeError = null;
  s.relayFailures = 0;
  scheduleRetry(d);
}

/** 中継が上限で終えた時の種類。残りの数は中継の値で、端末の時計は区切りの時刻と比べるだけ */
function limitKindOf(d: Draft): ConversationLimit {
  const s = d.s;
  if (s.sessionEndsAt !== null && s.sessionEndsAt - (s.drainAt ?? d.now) <= SESSION_LIMIT_MARGIN_MS) return 'session';
  return s.warnRemainingMs !== null ? 'month' : 'other';
}

function endReasonOf(reason: string | null, userStopped: boolean): ConversationEndReason {
  switch (reason) {
    case 'limit': return 'limit';
    case 'idle': return 'idle';
    case 'superseded': return 'superseded';
    case 'kill_switch': return 'kill_switch';
    case 'budget': return 'budget';
    default: return userStopped ? 'stopped' : 'relay_closed';
  }
}

function onServer(d: Draft, m: ConversationServerMessage): void {
  const s = d.s;
  switch (m.type) {
    case 'session':
      if (s.link !== 'connecting' && s.link !== 'reconnecting') return;
      s.link = 'active';
      s.deadline = null;
      s.retryAt = null;
      s.lostAt = null;
      s.attempt = 0;
      s.opened = false;
      s.resumeUnanswered = false;
      s.resumeError = null;
      s.relayFailures = 0;
      s.resume = { sessionId: m.session_id, resumeToken: m.resume_token };
      s.provisional = m.provisional;
      s.lastActivityAt = d.now;
      return;
    case 'quota':
      s.remainingMs = m.remaining_user_ms;
      s.sessionRemainingMs = m.session_remaining_ms;
      s.sessionEndsAt = d.now + m.session_remaining_ms;
      return;
    case 'warn':
      s.remainingMs = m.remaining_user_ms;
      s.warnRemainingMs = m.remaining_user_ms;
      return;
    case 'translation': {
      const t = s.turn;
      if (t.kind !== 'translating' || t.utteranceId !== m.id) return;
      const entry = s.entries.find((e) => e.id === m.id);
      s.lastActivityAt = d.now;
      // 読み上げは、通訳中で画面が前面の時だけ。終了中に届いた訳は表示だけ
      if (s.link !== 'active' || !s.foreground || !entry) {
        patchEntry(d, m.id, { status: 'done', translation: m.text, speech: 'skipped' });
        s.turn = NONE;
        return;
      }
      patchEntry(d, m.id, { status: 'done', translation: m.text });
      s.speech += 1;
      s.turn = { kind: 'speaking', token: s.speech, utteranceId: m.id, deadline: d.now + CONVERSATION_TIMING.speechMs };
      d.fx.push({ type: 'speak', token: s.speech, text: m.text, language: entry.target });
      return;
    }
    case 'utterance_error': {
      const t = s.turn;
      if (t.kind !== 'translating' || t.utteranceId !== m.id) return;
      patchEntry(d, m.id, { status: 'failed', error: toTranslationErrorCode(m.code), speech: 'skipped' });
      s.turn = NONE;
      s.lastActivityAt = d.now;
      return;
    }
    case 'draining':
      if (s.link === 'draining') return;
      dropMic(d, hasHeard(s.turn) ? 'not_sent' : null);
      s.link = 'draining';
      s.drainAt = d.now;
      s.retryAt = null;
      s.deadline = d.now + CONVERSATION_TIMING.drainMs;
      return;
    case 'closed': {
      // 中継が端末の切断として閉じた：台帳は再開を待つので、切断と同じに扱う
      if (m.reason === 'client_disconnected' && s.link !== 'draining') {
        socketLost(d);
        return;
      }
      const reason = endReasonOf(m.reason, s.userStopped);
      if (reason !== 'limit') return finish(d, reason);
      const limit = limitKindOf(d);
      if (s.turn.kind !== 'speaking') return finish(d, reason, { limit });
      // 読み上げの途中：接続だけ先に閉じ、読み終えてから ended
      dropSocket(d, false);
      s.link = 'draining';
      s.closing = endOf(reason, { limit });
      s.deadline = s.turn.deadline;
      return;
    }
    case 'error': {
      const code = toTranslationErrorCode(m.code);
      if (code === 'busy' && s.link === 'connecting' && !s.busyRetried) {
        dropSocket(d, false);
        s.opened = false;
        s.busyRetried = true;
        s.retryAt = d.now + CONVERSATION_BUSY_RETRY_MS;
        s.deadline = s.retryAt + CONVERSATION_TIMING.connectMs;
        return;
      }
      if (code === 'resume_rejected' && s.link === 'reconnecting' && s.resumeUnanswered) return finish(d, 'resume_lost', { code });
      finish(d, 'error', { code, issue: code === 'busy' ? 'busy_wait' : code === 'consent_required' ? 'update_required' : undefined });
    }
  }
}

function startListening(d: Draft, side: ConversationSide): void {
  const s = d.s;
  const refuse = (why: ConversationListenRefusal) => {
    s.listenRefused = why;
  };
  if (s.link === 'idle' || s.link === 'ended') return;
  if (s.link !== 'active') return refuse('not_active');
  if (!s.foreground) return refuse('background');
  if (s.unavailable[side] !== null) return refuse('language_unavailable');
  if (s.turn.kind === 'translating') return refuse('translating');
  if (s.turn.kind === 'mic') {
    if (s.turn.side === side) return;
    // 聞いた文がある：側の切り替えは「話し終わり」にして送る
    if (hasHeard(s.turn)) {
      stopListening(d, 'side_switch');
      return refuse('finishing_previous');
    }
    dropMic(d);
  }
  dropSpeech(d);
  s.mic += 1;
  s.notice = null;
  s.listenStop = null;
  s.listenRefused = null;
  s.lastActivityAt = d.now;
  s.turn = {
    kind: 'mic', mic: s.mic, side, phase: 'starting', deadline: d.now + CONVERSATION_TIMING.micStartMs, silenceAt: null,
    maxAt: d.now + CONVERSATION_TIMING.maxListenMs, final: '', interim: '', failed: false,
  };
  d.fx.push({ type: 'mic_start', mic: s.mic, language: s.languages[side] });
}

function stopListening(d: Draft, why: ConversationListenStop): void {
  const t = d.s.turn;
  if (t.kind !== 'mic') return;
  if (t.phase === 'starting') return dropMic(d);
  if (t.phase === 'stopping') return;
  d.s.listenStop = why;
  d.s.turn = { ...t, phase: 'stopping', deadline: d.now + CONVERSATION_TIMING.micStopMs };
  d.fx.push({ type: 'mic_stop' });
}

/**
 * 聞き取った文の全体。確定（入口が組み立てた全文）の後に途中の文が続くことがある。途中の文は、全文の続きのことも、次の断片だけのこともあるので、
 * 翻訳タブと同じ組み立て（前方一致なら置き換え、違えば後ろに足す）で合わせる
 */
export function heard(final: string, interim: string): string {
  return joinTranscript(accumulateFinalTranscript(accumulateFinalTranscript(EMPTY_TRANSCRIPT_ACCUMULATOR, final), interim));
}

/** 認識が終わった回の文を、1 回だけ送る */
function submit(d: Draft): void {
  const s = d.s;
  const t = s.turn;
  if (t.kind !== 'mic') return;
  s.turn = NONE;
  if (t.failed) return;
  const text = normalizeUtteranceText(heard(t.final, t.interim));
  if (text === '') {
    s.notice = 'no_speech';
    return;
  }
  if (s.link !== 'active' || !s.socket) return;
  s.seq += 1;
  const id = `${s.idPrefix}-${s.seq}`;
  const source = s.languages[t.side];
  const target = s.languages[t.side === 'self' ? 'partner' : 'self'];
  // 上限を超えた分は、切って送り、切ったことを知らせる
  const sent = trimUtteranceText(text, source);
  const utterance = { id, text: sent, source, target };
  const entry: ConversationEntry = { id, side: t.side, source, target, text: sent, translation: null, status: 'translating', error: null, speech: 'pending' };
  s.lastActivityAt = d.now;
  if (utteranceIssue(utterance) !== null) {
    addEntry(d, { ...entry, status: 'failed', error: 'unknown', speech: 'skipped' });
    s.notice = 'mic_failed';
    return;
  }
  if (sent !== text) s.notice = 'input_trimmed';
  else if (s.listenStop === 'side_switch') s.notice = 'sent_before_switch';
  // 側の切り替えで断った一言は、送った後は知らせに替える
  if (s.listenStop === 'side_switch') s.listenRefused = null;
  addEntry(d, entry);
  s.turn = { kind: 'translating', utteranceId: id, deadline: d.now + CONVERSATION_TIMING.replyMs };
  d.fx.push({ type: 'send_utterance', conn: s.conn, utterance });
}

function onMicText(d: Draft, text: string, final: boolean): void {
  const s = d.s;
  const t = s.turn;
  if (t.kind !== 'mic' || t.failed) return;
  const changed = text !== (final ? t.final : t.interim);
  const next = { ...t, ...(final ? { final: text, interim: '' } : { interim: text }) };
  if (next.phase === 'starting') next.phase = 'listening';
  if (changed) next.silenceAt = d.now + CONVERSATION_TIMING.silenceMs;
  s.turn = next;
  s.lastActivityAt = d.now;
  if (s.link === 'active' && s.socket && (s.lastSpeakingAt === null || d.now - s.lastSpeakingAt >= CONVERSATION_SPEAKING_INTERVAL_MS)) {
    s.lastSpeakingAt = d.now;
    d.fx.push({ type: 'send_speaking', conn: s.conn });
  }
  const length = normalizeUtteranceText(heard(next.final, next.interim));
  if ([...length].length >= CUT_CHARS || utf8Length(length) >= CUT_BYTES) stopListening(d, 'length');
}

/** 終了の途中の期限。待っていた訳があれば、受け取れなかったと分かる理由にする */
function finishDrain(d: Draft, reason: 'stopped' | 'timeout', waiting: boolean): void {
  finish(d, reason, waiting ? { issue: 'last_reply_missing', sendStop: true } : {});
}

function onTick(d: Draft): void {
  const s = d.s;
  const due = (at: number | null) => at !== null && d.now >= at;
  const t = s.turn;
  if (t.kind === 'mic') {
    if (t.phase === 'listening') {
      const silent = t.final === '' && t.interim === '' && d.now >= t.maxAt - CONVERSATION_TIMING.maxListenMs + CONVERSATION_TIMING.noSpeechMs;
      if (silent) stopListening(d, 'no_speech');
      else if (due(t.silenceAt)) stopListening(d, 'silence');
      else if (due(t.maxAt)) stopListening(d, 'max_time');
    } else if (due(t.deadline)) dropMic(d, 'mic_failed');
  } else if (t.kind === 'translating') {
    // 答えが来ない：気づかない切断（half-open）かもしれないので、切断と同じに扱う（その発話は送り直さない。stop は送らない）
    if (due(t.deadline)) {
      if (s.link === 'draining') return finishDrain(d, 'timeout', true);
      if (s.link !== 'active') return finish(d, 'timeout', { code: 'offline', sendStop: true });
      dropSocket(d, false);
      return socketLost(d);
    }
  } else if (t.kind === 'speaking') {
    if (due(t.deadline)) dropSpeech(d);
  }

  if (s.link === 'preparing') {
    if (due(s.deadline)) finish(d, 'timeout', s.step === 'permission' ? { issue: 'permission_timeout' } : { code: 'offline' });
  } else if (s.link === 'connecting') {
    if (due(s.deadline)) finish(d, 'timeout', { issue: 'cannot_connect' });
    else if (!s.socket && due(s.retryAt)) {
      s.conn += 1;
      s.socket = true;
      s.retryAt = null;
      d.fx.push({ type: 'open', conn: s.conn, resume: null });
    }
  } else if (s.link === 'reconnecting') {
    if (s.lostAt !== null && d.now - s.lostAt >= CONVERSATION_RESUME_WINDOW_MS) return giveUp(d);
    if (s.socket) {
      if (due(s.deadline)) {
        s.resumeError = null;
        scheduleRetry(d);
      }
    } else if (due(s.retryAt)) {
      s.conn += 1;
      s.socket = true;
      s.attempt += 1;
      s.retryAt = null;
      s.deadline = d.now + CONVERSATION_TIMING.resumeAttemptMs;
      d.fx.push({ type: 'open', conn: s.conn, resume: s.resume });
    }
  } else if (s.link === 'draining') {
    if (!s.closing && due(s.deadline)) finishDrain(d, s.userStopped ? 'stopped' : 'timeout', s.turn.kind === 'translating');
  } else if (s.link === 'active' && s.turn.kind === 'none' && d.now - s.lastActivityAt >= CONVERSATION_TIMING.idleMs) {
    finish(d, 'idle', { sendStop: true });
  }
}

function apply(d: Draft, e: ConversationEvent): void {
  const s = d.s;
  const live = s.link !== 'idle' && s.link !== 'ended';
  switch (e.type) {
    case 'start': {
      if (live) return;
      const next: ConversationState = {
        ...CONVERSATION_IDLE,
        run: s.run + 1, conn: s.conn, mic: s.mic, speech: s.speech, seq: s.seq, foreground: s.foreground,
        idPrefix: `${e.idPrefix.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'u'}-${s.run + 1}`,
        languages: { self: e.self, partner: e.partner },
        // 同じ組なら、前の回で使えなかった側を引き継ぐ（端末の確認の前に終わっても消さない。確認の結果が来れば置き換わる）
        unavailable: e.self === s.languages.self && e.partner === s.languages.partner ? s.unavailable : CONVERSATION_IDLE.unavailable,
        // 前の会話の行は残して下に続ける（id は run と seq で重ならない）
        entries: s.entries,
        link: 'preparing', step: 'check', deadline: d.now + CONVERSATION_TIMING.checkMs,
      };
      d.s = next;
      if (!e.enabled) return finish(d, 'unavailable', { issue: 'disabled' });
      if (!conversationPairAllowed(e.self, e.partner)) return finish(d, 'unavailable', { issue: 'language_pair' });
      if (!next.foreground) return finish(d, 'background');
      d.fx.push({ type: 'check', run: next.run, self: e.self, partner: e.partner });
      return;
    }
    case 'checked': {
      if (s.link !== 'preparing' || s.step !== 'check' || e.run !== s.run) return;
      if (!e.consent) return fail(d, 'consent_required');
      const g = e.gate;
      if (!g) return fail(d, 'unknown');
      if (!g.ok) return fail(d, g.code);
      s.remainingMs = g.remainingMs;
      s.periodEnd = g.periodEnd;
      if (g.region === 'unavailable') return fail(d, 'region_unavailable');
      // 中継が「会話を提供できる」と答えた時だけ進む（分からない時も始めない）
      // 中継が理由を言った時は停止の文（停止・予算・予算の未設定・単価・知らない理由）。「準備中」は、理由が無い時と `unconfigured` だけ
      if (g.service !== true) return fail(d, g.reason === undefined || g.reason === 'unconfigured' ? 'unconfigured' : 'budget_stop');
      // 接続の断りはアプリに「切断」としか届かないので、版はここで見る（中継も枠より先に版を見る）
      if (g.consentRefused) return finish(d, 'error', { code: 'consent_required', issue: 'update_required' });
      if (g.remainingMs === 0) return fail(d, 'quota_exceeded');
      s.unavailable = { self: e.self, partner: e.partner };
      if (e.self !== null && e.partner !== null) return finish(d, 'unavailable', { issue: 'no_language_available' });
      s.step = 'permission';
      s.deadline = d.now + CONVERSATION_TIMING.permissionMs;
      d.fx.push({ type: 'request_permission', run: s.run });
      return;
    }
    case 'permission': {
      if (s.link !== 'preparing' || s.step !== 'permission' || e.run !== s.run) return;
      if (e.result !== 'granted') return finish(d, 'unavailable', { issue: e.result === 'denied' ? 'mic_denied' : 'audio_unavailable' });
      s.link = 'connecting';
      s.step = null;
      s.deadline = d.now + CONVERSATION_TIMING.connectMs;
      s.conn += 1;
      s.socket = true;
      d.fx.push({ type: 'open', conn: s.conn, resume: null });
      return;
    }
    case 'socket_open':
      if (!s.socket || e.conn !== s.conn || s.opened) return;
      s.opened = true;
      // 開いた再開だけを数える（開かなければ、中継へ再開は届かない）。返事は切断からの期限まで待つ
      if (s.link === 'reconnecting') {
        s.resumeCount += 1;
        s.deadline = null;
      }
      return;
    case 'open_failed':
      if (!s.socket || e.conn !== s.conn) return;
      s.socket = false;
      if (s.link === 'reconnecting' && RESUME_TEMPORARY.includes(e.code)) {
        s.resumeError = e.code === 'offline' ? null : e.code;
        if (e.code !== 'offline' && (s.relayFailures += 1) >= CONVERSATION_RELAY_FAILURE_MAX) return giveUp(d);
        return scheduleRetry(d);
      }
      return fail(d, e.code);
    case 'server':
      if (!s.socket || e.conn !== s.conn || !live) return;
      return onServer(d, e.message);
    case 'socket_closed':
      if (!s.socket || e.conn !== s.conn) return;
      s.socket = false;
      return socketLost(d);
    case 'send_failed': {
      const t = s.turn;
      if (e.conn !== s.conn || t.kind !== 'translating' || t.utteranceId !== e.utteranceId) return;
      patchEntry(d, e.utteranceId, { status: 'failed', error: 'offline', speech: 'skipped' });
      s.turn = NONE;
      // 送れなかったので、「送りました」の知らせは取り下げる
      if (s.notice === 'sent_before_switch' || s.notice === 'input_trimmed') s.notice = null;
      return;
    }
    case 'listen':
      return startListening(d, e.side);
    case 'done_talking':
      return stopListening(d, 'user');
    case 'mic_started':
      if (s.turn.kind === 'mic' && s.turn.mic === e.mic && s.turn.phase === 'starting') s.turn = { ...s.turn, phase: 'listening' };
      return;
    case 'mic_refused': {
      const t = s.turn;
      if (t.kind !== 'mic' || t.mic !== e.mic) return;
      s.turn = NONE;
      if (e.reason === 'cancelled') return;
      if (e.reason === 'start_failed') {
        s.notice = 'mic_failed';
        return;
      }
      // この言語は端末内で認識できない：その側を止める。**別の方式へは行かない**
      s.unavailable = { ...s.unavailable, [t.side]: e.reason };
      s.notice = e.reason === 'on_device_unverified' || e.reason === 'native_unavailable' ? 'language_unverified' : 'language_unavailable';
      return endIfNoLanguage(d);
    }
    case 'mic_text':
      if (s.turn.kind === 'mic' && s.turn.mic === e.mic) onMicText(d, e.text, e.final);
      return;
    case 'mic_error': {
      const t = s.turn;
      if (t.kind !== 'mic' || t.mic !== e.mic) return;
      if (e.code === 'permission_denied') return finish(d, 'unavailable', { issue: 'mic_denied', sendStop: true });
      if (e.code === 'service_unavailable') return finish(d, 'unavailable', { issue: 'speech_unavailable', sendStop: true });
      // 端末内の指定では出ないはずの通信の失敗：外へ出る道に入った疑いがあるので、会話を終える
      if (e.code === 'network') return finish(d, 'unavailable', { issue: 'recognition_network', sendStop: true });
      // 聞き取れた文が既にある時の「声が無い」は、普通の終わりとして送る
      if (e.code === 'no_speech' && hasHeard(t)) {
        s.turn = { ...t, phase: 'stopping', deadline: d.now + CONVERSATION_TIMING.micStopMs };
        s.listenStop = 'silence';
        return;
      }
      s.turn = { ...t, phase: 'stopping', failed: true, deadline: d.now + CONVERSATION_TIMING.micStopMs };
      if (e.code === 'language_not_supported') {
        s.unavailable = { ...s.unavailable, [t.side]: 'on_device_unsupported' };
        s.notice = 'language_unavailable';
        return endIfNoLanguage(d);
      } else s.notice = e.code === 'no_speech' ? 'no_speech' : e.code === 'interrupted' ? 'interrupted' : 'mic_failed';
      return;
    }
    case 'mic_end':
      if (s.turn.kind === 'mic' && s.turn.mic === e.mic) submit(d);
      return;
    case 'speech_done': {
      const t = s.turn;
      if (t.kind !== 'speaking' || t.token !== e.token) return;
      patchEntry(d, t.utteranceId, { speech: e.issue === null ? 'spoken' : e.issue === 'unsupported' ? 'no_voice' : 'failed' });
      s.turn = NONE;
      s.lastActivityAt = d.now;
      return;
    }
    case 'stop_speech':
      return dropSpeech(d);
    case 'end':
      // 接続を閉じて読み上げている途中：すぐ終える
      if (s.closing) return finish(d, s.closing.reason, { limit: s.closing.limit ?? undefined });
      if (!live || s.link === 'draining') return;
      s.userStopped = true;
      if (s.link !== 'active') return finish(d, 'stopped', { sendStop: true });
      dropMic(d);
      dropSpeech(d);
      s.link = 'draining';
      s.deadline = d.now + CONVERSATION_TIMING.drainMs;
      d.fx.push({ type: 'send_stop', conn: s.conn });
      return;
    case 'revoke':
      if (live && s.link !== 'draining') finish(d, 'error', { code: e.code ?? 'not_entitled', sendStop: true });
      return;
    case 'consented':
      // 同意が要るという終わりの知らせだけを消す（中継の版の断り＝`issue` 付きは残す）
      if (s.link === 'ended' && s.end?.code === 'consent_required' && !s.end.issue) s.end = null;
      return;
    case 'leave':
      if (live) finish(d, 'left', { sendStop: true });
      // 画面を離れたら行は消える（保存しない）
      if (d.s.entries.length > 0) d.s.entries = [];
      return;
    case 'app':
      s.foreground = e.app === 'active';
      if (e.app === 'background') {
        if (live) finish(d, 'background', { sendStop: true });
      } else if (e.app === 'inactive') {
        // 着信・通知センターなど：聞くのと読むのを止める（権限の確認でも起きるので、会話は終えない）
        dropMic(d, 'interrupted');
        dropSpeech(d);
      }
      return;
    case 'tick':
      if (live) onTick(d);
      return;
    case 'reset':
      if (s.link !== 'ended') return;
      d.s = { ...CONVERSATION_IDLE, run: s.run, conn: s.conn, mic: s.mic, speech: s.speech, seq: s.seq, foreground: s.foreground };
  }
}

/** 両方の言語が端末内で認識できなければ、会話を終える */
function endIfNoLanguage(d: Draft): void {
  const u = d.s.unavailable;
  if (u.self !== null && u.partner !== null) finish(d, 'unavailable', { issue: 'languages_lost', sendStop: true });
}

/** どの出来事の後にも確かめること */
function settle(d: Draft): void {
  const s = d.s;
  // 接続を閉じた後の読み上げが終わった
  if (s.closing && s.turn.kind !== 'speaking') finish(d, s.closing.reason, { limit: s.closing.limit ?? undefined });
  if (d.s.link === 'active' && s.sessionEndsAt !== null && s.sessionEndsAt - d.now <= CONVERSATION_SESSION_WARN_MS) s.sessionEndingSoon = true;
}

export function stepConversation(state: ConversationState, event: ConversationEvent): ConversationStep {
  const d: Draft = { s: { ...state }, fx: [], now: event.now };
  apply(d, event);
  settle(d);
  // 何も変わらない時は同じ物を返す（時計のたびに画面を描き直さない）
  const keys = Object.keys(d.s) as (keyof ConversationState)[];
  const same = d.fx.length === 0 && keys.every((k) => d.s[k] === state[k]);
  return { state: same ? state : d.s, effects: d.fx };
}
