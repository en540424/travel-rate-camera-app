/**
 * PX-04 案B（A4）：AI 音声翻訳の会話の口の手順（純粋ロジック・`node --test` で検証）。**運ぶのは文字だけ**で、音声は送らない。
 * 中継の実物（契約の正）は tabirate-ai-gateway `src/api/conversation.mjs`・`src/api/gateway.mjs`（会話の入口）・README「会話の入口」。変える時は両方を直す。
 *
 *   接続：GET {base}/v1/conversation（WebSocket・引数なし）。ヘッダに `Authorization: Bearer <中継のトークン>`・`x-app-user-id`・
 *         `x-ai-consent-version`。**トークン・再開トークンを URL に載せない**
 *   端末 → 中継：{ type: 'start' }／{ type: 'resume', session_id, resume_token }（10 秒以内に 1 つ）、
 *                { type: 'utterance', id, text, source, target }、{ type: 'speaking' }、{ type: 'stop' }
 *   中継 → 端末：session・quota・translation・utterance_error（その発話だけの失敗。接続は続く）・warn・draining・closed・error
 */
import { isAiRelayLanguage } from './ai-translation-core';

export const CONVERSATION_PATH = '/v1/conversation';

/**
 * 端末が送る前に確かめる上限。中継の暫定の設定（`conversation_max_chars`＝200、`conversation_max_input_tokens − text_prompt_reserve_tokens`＝600 バイト、
 * `conversation_speaking_min_interval_ms`＝3 秒）の写し。**正は中継**（超えた物は中継も `input_too_long` で断る）
 */
export const CONVERSATION_MAX_CHARS = 200;
export const CONVERSATION_MAX_BYTES = 600;
export const CONVERSATION_SPEAKING_INTERVAL_MS = 3_000;
/** 受け取る 1 通の上限（文字）と訳の上限。中継の出力は 1,200 トークンまでなので、それより十分に大きい値 */
export const CONVERSATION_SERVER_MESSAGE_MAX = 32_768;
export const CONVERSATION_TRANSLATION_MAX = 8_000;

const SESSION_ID = /^[A-Za-z0-9-]{4,64}$/;
const RESUME_TOKEN = /^[0-9a-f]{16,128}$/i;
const UTTERANCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const WORD = /^[a-z_]{1,32}$/;

export type ConversationResume = { sessionId: string; resumeToken: string };
export type ConversationUtterance = { id: string; text: string; source: string; target: string };

export type ConversationServerMessage =
  | { type: 'session'; session_id: string; resume_token: string; provisional: boolean }
  | { type: 'quota'; remaining_user_ms: number; session_remaining_ms: number }
  | { type: 'translation'; id: string; text: string }
  | { type: 'utterance_error'; id: string; code: string }
  | { type: 'warn'; remaining_user_ms: number }
  | { type: 'draining' }
  | { type: 'closed'; reason: string | null }
  | { type: 'error'; code: string };

/** 中継の基底 URL（https）から会話の口の URL。引数は付けない。https 以外は null（開発だけ http→ws を許せる） */
export function conversationUrlFor(base: string, { allowInsecure = false } = {}): string | null {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return null;
  }
  if (u.protocol === 'https:') u.protocol = 'wss:';
  else if (u.protocol === 'http:' && allowInsecure) u.protocol = 'ws:';
  else return null;
  u.pathname = `${u.pathname.replace(/\/$/, '')}${CONVERSATION_PATH}`;
  u.search = '';
  return u.toString();
}

export function conversationHello(resume: ConversationResume | null): string {
  return resume ? JSON.stringify({ type: 'resume', session_id: resume.sessionId, resume_token: resume.resumeToken }) : JSON.stringify({ type: 'start' });
}

export const CONVERSATION_SPEAKING_MESSAGE = JSON.stringify({ type: 'speaking' });
export const CONVERSATION_STOP_MESSAGE = JSON.stringify({ type: 'stop' });

/** 単独のサロゲートを除いて NFC にし、前後の空白を落とす（中継は単独のサロゲートを形の誤りとして断る） */
export function normalizeUtteranceText(text: string): string {
  return text
    .replace(/([\uD800-\uDBFF][\uDC00-\uDFFF])|[\uD800-\uDFFF]/g, (_m, pair: string | undefined) => pair ?? '')
    .normalize('NFC')
    .trim();
}

export function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) as number;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

export type UtteranceIssue = 'id' | 'language' | 'empty' | 'too_long';

/** 送ってよいか（null＝よい）。`text` は `normalizeUtteranceText` を通した物 */
export function utteranceIssue(u: ConversationUtterance): UtteranceIssue | null {
  if (!UTTERANCE_ID.test(u.id)) return 'id';
  if (!isAiRelayLanguage(u.source) || !isAiRelayLanguage(u.target) || u.source === u.target) return 'language';
  if (u.text.length === 0 || u.text !== normalizeUtteranceText(u.text)) return 'empty';
  if ([...u.text].length > CONVERSATION_MAX_CHARS || utf8Length(u.text) > CONVERSATION_MAX_BYTES) return 'too_long';
  return null;
}

/** 発話の制御メッセージ。送ってはいけない物は null。欄はここで組み直す（余分な欄を送らない） */
export function utteranceMessage(u: ConversationUtterance): string | null {
  if (utteranceIssue(u) !== null) return null;
  return JSON.stringify({ type: 'utterance', id: u.id, text: u.text, source: u.source, target: u.target });
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isId = (v: unknown): v is string => typeof v === 'string' && UTTERANCE_ID.test(v);
const code = (v: unknown): string => (typeof v === 'string' && WORD.test(v) ? v : 'unknown');

/** 中継の 1 通を読む。知らない型・壊れた形・大き過ぎる物は null（状態を進めない） */
export function parseConversationMessage(data: unknown): ConversationServerMessage | null {
  if (typeof data !== 'string' || data.length > CONVERSATION_SERVER_MESSAGE_MAX) return null;
  let m: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(data);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    m = v as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (m.type) {
    case 'session':
      return typeof m.session_id === 'string' && SESSION_ID.test(m.session_id) && typeof m.resume_token === 'string' && RESUME_TOKEN.test(m.resume_token)
        ? { type: 'session', session_id: m.session_id, resume_token: m.resume_token, provisional: m.provisional === true }
        : null;
    case 'quota':
      return isNum(m.remaining_user_ms) && isNum(m.session_remaining_ms)
        ? { type: 'quota', remaining_user_ms: m.remaining_user_ms, session_remaining_ms: m.session_remaining_ms }
        : null;
    case 'translation':
      return isId(m.id) && typeof m.text === 'string' && m.text.length > 0 && m.text.length <= CONVERSATION_TRANSLATION_MAX
        ? { type: 'translation', id: m.id, text: m.text }
        : null;
    case 'utterance_error':
      return isId(m.id) ? { type: 'utterance_error', id: m.id, code: code(m.code) } : null;
    case 'warn':
      return isNum(m.remaining_user_ms) ? { type: 'warn', remaining_user_ms: m.remaining_user_ms } : null;
    case 'draining':
      return { type: 'draining' };
    case 'closed':
      return { type: 'closed', reason: typeof m.reason === 'string' && WORD.test(m.reason) ? m.reason : null };
    case 'error':
      return { type: 'error', code: code(m.code) };
    default:
      return null;
  }
}

/**
 * 1 本の接続の順の守り。`session` が最初（その前は `error`・`closed` だけ）・`session` は 1 回・`closed`／`error` の後は何も通さない・
 * `translation`／`utterance_error` は、この接続で送って答えを待っている id の 1 回目だけ。同じ id は 2 回送らせない
 */
export function createConversationGate() {
  const sent = new Set<string>();
  const waiting = new Set<string>();
  let session = false;
  let finished = false;
  return {
    /** 送ってよい id なら覚えて true */
    registerSend(id: string): boolean {
      if (!session || finished || sent.has(id)) return false;
      sent.add(id);
      waiting.add(id);
      return true;
    },
    accept(data: unknown): ConversationServerMessage | null {
      if (finished) return null;
      const m = parseConversationMessage(data);
      if (!m) return null;
      if (m.type === 'closed' || m.type === 'error') {
        finished = true;
        return m;
      }
      if (m.type === 'session') {
        if (session) return null;
        session = true;
        return m;
      }
      if (!session) return null;
      if (m.type === 'translation' || m.type === 'utterance_error') return waiting.delete(m.id) ? m : null;
      return m;
    },
    get finished() {
      return finished;
    },
    get hasSession() {
      return session;
    },
  };
}
