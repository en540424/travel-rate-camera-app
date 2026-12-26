/**
 * AI翻訳の中継への接続。どの実装を使うかを決める唯一の入口（`getAiGateway`）。
 *
 * - 中継の URL（`RESOLVED_AI_GATEWAY_URL`＝公開の `AI_GATEWAY_URL`、null の時だけ開発専用アプリの上書き・Pro+ の検証用 Build の開発用の中継への上書き）が未設定（本番の現状）→ 'unconfigured'：すべての要求が `unconfigured` を返し、画面は通常翻訳へ案内する
 * - development build（__DEV__）で未設定 → 模擬（通信しない・有料APIを呼ばない）
 * - 設定済み → HTTP／WebSocketで中継へ。鍵はアプリに入れない（中継がRevenueCatで権利を確認する）
 *
 * 本人認証（2026-11-25）：要求には中継のトークン（ai-auth-client.ts）を `Authorization: Bearer` で付け、`x-app-user-id` と
 * 合わせて送る。中継が 401 を返したらトークンを取り直して1回だけ送り直す。音声の WebSocket もヘッダで同じものを送る
 * （トークン・再開トークンを URL に載せない）。音声の手順は voice-protocol-core.ts。
 *
 * AI への相談（PP-09）の同意の版は `x-ai-assistant-consent-version`（`ai-assistant-consent.ts`）。
 *
 * 同意の版（2026-12-02）：テキストの翻訳には、この端末が同意した版（`AI_CONSENT_VERSION`）を見出し `x-ai-consent-version` で付ける。
 * 中継は、今の送り先の事業者へ送ってよい版でなければ、事業者を呼ぶ前に `consent_required` で断る（中継の設定だけで事業者を替えても、
 * 古い同意文のままの利用者の文を新しい事業者へ送らない）。同意文の送り先の事業者を変える時は、版を上げる（`ai-consent.ts`）
 */
import { RESOLVED_AI_GATEWAY_URL } from '@/config/ai-gateway-resolved';
import { DEV_PRO_PLUS_PREVIEW } from '@/config/feature-flags';
import { normalizeErrorCode, regionFromJson, textLanguagesOf, toTranslationErrorCode, type AiErrorCode, type AiQuota } from '@/lib/ai/ai-translation-core';
import type { AssistRequestBody } from '@/lib/proplus/assist-contract-core';
import { usePurchasesStore } from '@/stores/purchases-store';

import { AI_ASSISTANT_CONSENT_VERSION, hasAiAssistantConsent } from './ai-assistant-consent';
import { shouldReexchangeAfterDenied, shouldRefreshAfter } from './ai-auth-core';
import { AI_CONSENT_VERSION, hasAiConsent } from './ai-consent';
import { CONVERSATION_SPEAKING_MESSAGE, CONVERSATION_STOP_MESSAGE, conversationHello, conversationUrlFor, createConversationGate, utteranceMessage } from './ai-conversation-protocol';
import { AI_ITINERARY_CONSENT_VERSION, hasAiItineraryConsent } from './ai-itinerary-consent';
import { aiGuardAnyPair } from './ai-language-core';
import { forgetGatewayToken, getGatewayToken, reexchangeAfterDenied } from './ai-auth-client';
import type { AiGateway, AiServices, AssistAskResult, ConversationConnection, ItineraryExtractResult, TextTranslateResult, VoiceConnection } from './ai-gateway-types';
import { createMockGateway } from './ai-gateway-mock';
import { closeEvent, helloMessage, parseServerMessage, STOP_MESSAGE, voiceUrlFor } from './voice-protocol-core';

const TIMEOUT_MS = 20_000;
/** 旅程の取り込みだけの時間切れ。中継の事業者の時間切れ（25 秒）より長くする（設計書 pp09 §5-2） */
const ITINERARY_TIMEOUT_MS = 35_000;
/** 会話のつなぎ直しだけの、トークンの交換の待ちの上限（核の 1 回の接続の期限 `resumeAttemptMs` より短くする） */
const RESUME_TOKEN_WAIT_MS = 6_000;
/** 相談だけの時間切れ。中継の締め切り（27 秒）より長くする（取り込みと同じ考え） */
const ASSISTANT_TIMEOUT_MS = 35_000;
// session を受ける前に閉じた接続が続いた回数。upgrade の 401（トークンの期限・失効）と通信の断は端末から区別できないので、
// 2回続いた時だけトークンを捨てる（1回の通信の断でトークンの交換を挟み、圏外で再開が尽きないように。2026-11-26 検収）
let sessionlessCloses = 0;
// 会話の口：**開かないまま**閉じた接続が続いた回数（開けば認証は通っている）。2 回目の 1 度だけトークンを捨てる（音声の口の数えとは混ぜない）
let unopenedConversationCloses = 0;

function appUserId(): string | null {
  return usePurchasesStore.getState().customerInfo?.originalAppUserId ?? null;
}

function quotaFromJson(q: Record<string, unknown> | undefined): Partial<AiQuota> {
  if (!q) return {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return {
    textRemaining: num(q.text_remaining), textLimit: num(q.text_limit),
    voiceRemainingMs: num(q.voice_remaining_ms), voiceLimitMs: num(q.voice_limit_ms),
    periodEnd: typeof q.period_end === 'string' ? q.period_end : undefined,
    trial: typeof q.trial === 'boolean' ? q.trial : undefined,
  };
}

/**
 * `consent_versions.text`（中継が受ける同意の版。会話もこの版）に、この端末の版が無いと分かる時だけ true。
 * 欄が無い（古い中継）・形が違う・空の時は false（今までどおり進め、中継の断りに任せる）
 */
function textConsentRefused(v: unknown): boolean {
  const list = (v as { text?: unknown } | null | undefined)?.text;
  return Array.isArray(list) && list.length > 0 && list.every((n) => Number.isSafeInteger(n) && n > 0) && !list.includes(AI_CONSENT_VERSION);
}

/** `services: { text: { available }, voice: { available } }` → 真偽だけ（形が違えば undefined＝不明） */
function servicesFromJson(v: unknown): AiServices {
  const s = (v && typeof v === 'object' ? v : {}) as Record<string, { available?: unknown; reason?: unknown } | undefined>;
  const flag = (x: { available?: unknown } | undefined) => (typeof x?.available === 'boolean' ? x.available : undefined);
  const itinerary = flag(s.itinerary);
  const why = s.voice?.available === false && typeof s.voice.reason === 'string' ? s.voice.reason : undefined;
  const assistant = flag(s.assistant);
  const units = (s.assistant as { units?: unknown } | undefined)?.units;
  return {
    text: flag(s.text), voice: flag(s.voice),
    ...(why === undefined ? {} : { voiceReason: why }),
    ...(itinerary === undefined ? {} : { itinerary }),
    ...(assistant === undefined ? {} : { assistant }),
    ...(typeof units === 'number' && Number.isSafeInteger(units) && units > 0 ? { assistantUnits: units } : {}),
  };
}

/** `unreadable`：本文を読めなかった（受信の途中の切断・時間切れ・JSON でない）。body は {} */
type HttpReply = { status: number; body: Record<string, unknown>; unreadable?: true };

async function fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<HttpReply | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    let unreadable = false;
    const body = (await res.json().catch(() => {
      unreadable = true;
      return {};
    })) as Record<string, unknown>;
    return { status: res.status, body, ...(unreadable ? { unreadable: true as const } : {}) };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * 相談の本文を、約束の欄だけで組み直す（呼ぶ側の値に余分な欄があっても送らない）。
 * 中継は欄の過不足を断るので、空の欄も省かない
 */
function assistRequestOf(r: AssistRequestBody): AssistRequestBody {
  return {
    use: r.use,
    lang: r.lang,
    question: r.question,
    trip: { start: r.trip.start, end: r.trip.end, today: r.trip.today, tz: r.trip.tz, currency: r.trip.currency, regions: r.trip.regions.map((x) => x) },
    events: r.events.map((e) => ({ n: e.n, title: e.title, kind: e.kind, start: e.start, end: e.end, all_day: e.all_day, tz: e.tz, place: e.place })),
    items: r.items.map((i) => ({ n: i.n, list: i.list, title: i.title, category: i.category, checked: i.checked })),
    places: r.places.map((p) => ({ n: p.n, name: p.name })),
    note: { title: r.note.title, body: r.note.body },
    records: r.records.map((x) => ({ n: x.n, memo: x.memo })),
  };
}

/**
 * 回数を数える口（取り込み・相談）の応答の読み方。
 * 本文を読めなかった（どの状態でも）：中継の答えは必ず JSON なので、手前の層の画面か受信の途中の切断。中継は数えた後かもしれない。
 * 「届いたか分からない」として同じキーで送り直せるようにする（新しいキーにすると 2 回目の分を使う）
 */
function countedResult(r: HttpReply | null): AssistAskResult {
  if (!r || r.unreadable) return { ok: false, code: 'offline' };
  const body = r.body as Record<string, unknown> | null;
  const quota = quotaFromJson(body?.quota as Record<string, unknown> | undefined);
  if (r.status === 200) return { ok: true, body, quota };
  // 中継の断りは必ず `error` の文字列を持つ。無い JSON は手前の層の答えで、中継が数えたかは分からない
  if (typeof body?.error !== 'string') return { ok: false, code: 'offline' };
  const counted = body.counted;
  return { ok: false, code: normalizeErrorCode(body.error), ...(typeof counted === 'boolean' ? { counted } : {}), quota };
}

function createHttpGateway(base: string): AiGateway {
  /**
   * トークン付きで送る。401 ならトークンを取り直して1回だけ送り直す。
   * @returns 応答、または送る前の失敗（利用者のIDが無い・証拠が取れない）の語彙
   */
  type Authed = { early: AiErrorCode } | { response: HttpReply | null };
  async function authed(path: string, init: RequestInit & { headers?: Record<string, string> }, timeoutMs: number = TIMEOUT_MS, consented?: () => Promise<boolean>): Promise<Authed> {
    const id = appUserId();
    if (!id) return { early: 'not_entitled' };
    for (let attempt = 0; ; attempt += 1) {
      // 本人確認の交換（`/v1/auth/session`）も通信なので、同意が無ければその前に止める（H-X87）
      if (consented && !(await consented())) return { early: 'consent_required' };
      const tok = await getGatewayToken(base, id, { force: attempt > 0 });
      if (!tok.ok) return { early: tok.code };
      // 本文を送る直前に同意を読み直す（トークンの待ちの間・401 の後の送り直しの前に取り消され得る。H-X87）
      if (consented && !(await consented())) return { early: 'consent_required' };
      const r = await fetchJson(`${base}${path}`, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init.headers ?? {}), 'x-app-user-id': id, authorization: `Bearer ${tok.token}` },
      }, timeoutMs);
      // 中継の答えは必ず `error` の文字列を持つ。無い 401 は手前の層の断り（画面や JSON）。送り直さない
      if (r && typeof r.body?.error === 'string' && shouldRefreshAfter(r.status, attempt)) {
        forgetGatewayToken();
        continue;
      }
      // 403 not_entitled：商品の変更・再購読の後の古い取引のトークンかもしれない。そのトークンにつき1回だけ交換し直して送り直す
      if (r && shouldReexchangeAfterDenied(r.status, r.body?.error, attempt)) {
        if (consented && !(await consented())) return { early: 'consent_required' };
        const fresh = await reexchangeAfterDenied(base, id, tok.token);
        // 交換し直せなかったが、拒否と確定していない（証拠・通信・一時停止など）：中継の「契約が無い」をそのまま出さない
        if (fresh?.ok === false) return { early: fresh.code };
        if (fresh) {
          if (consented && !(await consented())) return { early: 'consent_required' };
          const again = await fetchJson(`${base}${path}`, {
            ...init,
            headers: { 'content-type': 'application/json', ...(init.headers ?? {}), 'x-app-user-id': id, authorization: `Bearer ${fresh.token}` },
          }, timeoutMs);
          return { response: again };
        }
      }
      return { response: r };
    }
  }

  return {
    kind: 'http',
    async translateText(req, key): Promise<TextTranslateResult> {
      // 守り（U9b）：caps が 'any_pair' でなければ組は捨てる（今の Build は direction・partnerLang だけで送る）
      const langs = textLanguagesOf({ direction: req.direction, partnerLang: req.partnerLang, pair: aiGuardAnyPair(req.pair) });
      // 組が付いていて一覧の外・同じ言語（`'any_pair'` の時だけ起きる）：送る前に止める（中継も unsupported_language で断る）
      if (!langs) return { ok: false, code: 'unsupported_language' };
      const { source, target } = langs;
      const a = await authed('/v1/text/translate', {
        method: 'POST',
        headers: { 'idempotency-key': key, 'x-ai-consent-version': String(AI_CONSENT_VERSION) },
        body: JSON.stringify({ text: req.text, source, target }),
      }, TIMEOUT_MS, hasAiConsent);
      if ('early' in a) return { ok: false, code: a.early, sent: false };
      const r = a.response;
      if (!r) return { ok: false, code: 'offline' };
      if (r.status === 200 && typeof r.body.translation === 'string') {
        return { ok: true, translation: r.body.translation, quota: quotaFromJson(r.body.quota as Record<string, unknown>) };
      }
      // 成功の応答なのに訳文を読めない（受信の途中の切断など）：中継は回数に数えた後
      if (r.status === 200) return { ok: false, code: 'unknown', resultLost: true, quota: quotaFromJson(r.body.quota as Record<string, unknown>) };
      // 中継の答えは必ず JSON。読めない本文は手前の層の画面か途中の切断で、中継は数えた後かもしれない：同じキーで送り直せるようにする（`countedResult` と同じ）
      // 手前の層が本文を通さずに断った（`error` の文字列が無い 401・403・429。JSON でない時も）：受け付けていないので送り直さない
      if (typeof r.body?.error !== 'string' && [401, 403, 429].includes(r.status)) return { ok: false, code: 'unknown', sent: false };
      // 同じキーで送り直すのは 502・503・504・524（中継は数えた後かもしれない）と、`error` の文字列が無い JSON（`countedResult` と同じ）
      if (r.unreadable) return { ok: false, code: [502, 503, 504, 524].includes(r.status) ? 'offline' : 'unknown' };
      if (typeof r.body?.error !== 'string') return { ok: false, code: 'offline' };
      return { ok: false, code: toTranslationErrorCode(r.body.error), quota: quotaFromJson(r.body.quota as Record<string, unknown>) };
    },
    async extractItinerary(req, key): Promise<ItineraryExtractResult> {
      // 送る欄はここで組み直す（呼ぶ側の値に余分な欄があっても送らない）
      const trip = req.trip ? { start: req.trip.start, end: req.trip.end } : undefined;
      const a = await authed('/v1/itinerary/extract', {
        method: 'POST',
        headers: { 'idempotency-key': key, 'x-ai-itinerary-consent-version': String(AI_ITINERARY_CONSENT_VERSION) },
        body: JSON.stringify({ lines: req.lines, lang: req.lang, ...(trip ? { trip } : {}) }),
      }, ITINERARY_TIMEOUT_MS, hasAiItineraryConsent);
      if ('early' in a) return { ok: false, code: a.early, sent: false };
      return countedResult(a.response);
    },
    async askAssistant(req, key): Promise<AssistAskResult> {
      const a = await authed('/v1/assistant/ask', {
        method: 'POST',
        headers: { 'idempotency-key': key, 'x-ai-assistant-consent-version': String(AI_ASSISTANT_CONSENT_VERSION) },
        body: JSON.stringify(assistRequestOf(req)),
      }, ASSISTANT_TIMEOUT_MS, hasAiAssistantConsent);
      if ('early' in a) return { ok: false, code: a.early, sent: false };
      return countedResult(a.response);
    },
    async getQuota() {
      const a = await authed('/v1/quota', { method: 'GET' });
      if ('early' in a) return { ok: false, code: a.early };
      const r = a.response;
      if (!r) return { ok: false, code: 'offline' };
      if (r.status !== 200) return { ok: false, code: normalizeErrorCode(r.body.error) };
      return {
        ok: true, quota: quotaFromJson(r.body.quota as Record<string, unknown>), services: servicesFromJson(r.body.services), region: regionFromJson(r.body.region),
        ...(textConsentRefused(r.body.consent_versions) ? { textConsentRefused: true as const } : {}),
      };
    },
    async openVoice(opts, h) {
      const id = appUserId();
      if (!id) return { error: 'not_entitled' };
      const url = voiceUrlFor(base, { direction: opts.direction, partnerLang: opts.partnerLang, target: aiGuardAnyPair(opts.target) }, { allowInsecure: __DEV__ });
      if (!url) return { error: 'unknown' };
      const tok = await getGatewayToken(base, id);
      if (!tok.ok) return { error: tok.code };
      // RN の WebSocket は第3引数の headers を upgrade の要求に付ける（中継は upgrade の前にトークンを確かめる）
      const ws = new (WebSocket as unknown as new (u: string, p: string[] | undefined, o: { headers: Record<string, string> }) => WebSocket)(
        url, undefined, { headers: { authorization: `Bearer ${tok.token}`, 'x-app-user-id': id } },
      );
      ws.binaryType = 'arraybuffer';
      let open = false;
      let sawSession = false;
      let sawFinal = false;
      let closedByUs = false;
      ws.onopen = () => {
        open = true;
        ws.send(helloMessage(opts.resume ?? null));
      };
      ws.onmessage = (ev: MessageEvent) => {
        if (typeof ev.data === 'string') {
          const m = parseServerMessage(ev.data);
          if (!m) return;
          if (m.type === 'session') {
            sawSession = true;
            sessionlessCloses = 0;
          }
          if (m.type === 'closed' || m.type === 'error') sawFinal = true;
          h.onMessage(m);
        } else if (ev.data instanceof ArrayBuffer) {
          h.onAudio?.(ev.data);
        }
      };
      ws.onerror = () => {
        // onclose が続く。ここでは何もしない
      };
      ws.onclose = () => {
        open = false;
        // session を受ける前に閉じた：upgrade で断られた（トークンの期限・失効）かもしれない。続いたらトークンを取り直す。
        // 中継が error・closed を送って閉じた（残量0・busy・停止など正常な拒否）はトークンの問題ではないので捨てない
        // （捨てると開始の連打のたびに証拠の交換をやり直し、中継の交換の回数の上限に当たる。2026-11-26 再確認 N1）
        if (!sawSession && !sawFinal && !closedByUs) {
          sessionlessCloses += 1;
          // 新規の開始なら1回で捨てる（期限切れ・鍵の切り替えの直後に2回「通信不可」にしない）。再開は2回続いた時だけ
          if (!opts.resume || sessionlessCloses >= 2) forgetGatewayToken();
        }
        if (closedByUs) return;
        if (closeEvent(sawFinal) === 'socket_lost') h.onSocketLost();
      };
      const conn: VoiceConnection = {
        sendAudio: (pcm) => {
          if (open && ws.readyState === WebSocket.OPEN) ws.send(pcm instanceof Uint8Array ? pcm.slice().buffer : pcm);
        },
        isOpen: () => open && ws.readyState === WebSocket.OPEN,
        stop: () => {
          if (ws.readyState === WebSocket.OPEN) ws.send(STOP_MESSAGE);
          else {
            // まだ開いていない（または閉じかけ）：中継の closed は来ないので、切断として伝える（画面が「終了中…」で詰まらない）
            closedByUs = true;
            ws.close();
            h.onSocketLost();
          }
        },
        close: () => {
          closedByUs = true;
          try {
            ws.close(1000);
          } catch {
            // 既に閉じている
          }
        },
      };
      return conn;
    },
    async openConversation(opts, h) {
      const id = appUserId();
      if (!id) return { error: 'not_entitled' };
      const url = conversationUrlFor(base, { allowInsecure: __DEV__ });
      if (!url) return { error: 'unknown' };
      const tok = await getGatewayToken(base, id, opts.resume ? { maxWaitMs: RESUME_TOKEN_WAIT_MS } : undefined);
      if (!tok.ok) return { error: tok.code };
      const gate = createConversationGate();
      let ws: WebSocket;
      try {
        ws = new (WebSocket as unknown as new (u: string, p: string[] | undefined, o: { headers: Record<string, string> }) => WebSocket)(
          url, undefined, { headers: { authorization: `Bearer ${tok.token}`, 'x-app-user-id': id, 'x-ai-consent-version': String(AI_CONSENT_VERSION) } },
        );
      } catch {
        return { error: 'offline' };
      }
      let closedByUs = false;
      const send = (text: string): boolean => {
        if (closedByUs || gate.finished || ws.readyState !== WebSocket.OPEN) return false;
        try {
          ws.send(text);
          return true;
        } catch {
          return false;
        }
      };
      let opened = false;
      ws.onopen = () => {
        if (closedByUs) return;
        opened = true;
        unopenedConversationCloses = 0;
        send(conversationHello(opts.resume));
        h.onOpen();
      };
      ws.onmessage = (ev: MessageEvent) => {
        if (closedByUs) return;
        const m = gate.accept(ev.data);
        if (!m) return;
        h.onMessage(m);
      };
      ws.onerror = () => {
        // onclose が続く
      };
      ws.onclose = () => {
        // upgrade で断られた（451・401・403・503）か通信の断かは端末から区別できない。開かないまま 2 回続いた時だけトークンを捨てる（始める前の getQuota の 401 は別に取り直す）
        if (!opened && !closedByUs) {
          unopenedConversationCloses += 1;
          if (unopenedConversationCloses === 2) forgetGatewayToken();
        }
        if (!closedByUs && !gate.finished) h.onClosed();
      };
      const conn: ConversationConnection = {
        sendUtterance: (u) => {
          const text = utteranceMessage(u);
          if (text === null || closedByUs || ws.readyState !== WebSocket.OPEN || !gate.registerSend(u.id)) return false;
          return send(text);
        },
        sendSpeaking: () => {
          if (gate.hasSession) send(CONVERSATION_SPEAKING_MESSAGE);
        },
        stop: () => {
          send(CONVERSATION_STOP_MESSAGE);
        },
        close: () => {
          closedByUs = true;
          try {
            ws.close(1000);
          } catch {
            // 既に閉じている
          }
        },
      };
      return conn;
    },
  };
}

const unconfigured: AiGateway = {
  kind: 'unconfigured',
  async translateText() { return { ok: false, code: 'unconfigured' }; },
  async extractItinerary() { return { ok: false, code: 'unconfigured' }; },
  async askAssistant() { return { ok: false, code: 'unconfigured' }; },
  async getQuota() { return { ok: false, code: 'unconfigured' }; },
  async openVoice() { return { error: 'unconfigured' }; },
  async openConversation() { return { error: 'unconfigured' }; },
};

let cached: AiGateway | null = null;

export function getAiGateway(): AiGateway {
  if (cached) return cached;
  if (RESOLVED_AI_GATEWAY_URL) cached = createHttpGateway(RESOLVED_AI_GATEWAY_URL.replace(/\/$/, ''));
  else if (DEV_PRO_PLUS_PREVIEW) cached = createMockGateway();
  else cached = unconfigured;
  return cached;
}
