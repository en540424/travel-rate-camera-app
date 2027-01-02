/**
 * 開発用の模擬の中継（通信しない・有料APIを呼ばない）。development buildの画面確認とテストのためだけに使う。
 * 本番では使わない（`ai-gateway-client.ts` の `getAiGateway` が `DEV_PRO_PLUS_PREVIEW` のときだけ選ぶ）。
 *
 * 中継の規則のうち、アプリの表示に関わるものだけを真似る：
 * - 残量はサーバー側（ここ）で数える。同じ Idempotency-Key の再送は二重に数えない。別の本文に同じキーは拒否
 * - 枠を使い切ったら quota_exceeded
 * 訳文は「［模擬］」を付けた入力の写しで、翻訳ではない（実翻訳と誤認させない）。
 * 旅程の取り込みの予定は、時刻が書いてある行を「[mock] 」付きで写すだけで、読み取りではない。回数は文章翻訳と同じ枠から 2 回分を使い、
 * 処理済みのキーには本物の中継と同じく結果を返し直さず `already_processed` を返す。
 * 相談（PP-09）の答えは、用途ごとの形だけを合わせた「[mock] 」付きの見本で、相談ではない。`failNext` で `out_of_scope`・`need_more` などを起こせる。
 */
import { ASSIST_LIMITS, assistBodyBytes, assistCharCount, type AssistProposal, type AssistRequestBody } from '../proplus/assist-contract-core';
import { createConversationGate, utteranceMessage, type ConversationServerMessage } from './ai-conversation-protocol';
import { countChars, isAiRelayPair, isSupportedPartnerLang, ITINERARY_TEXT_UNITS, languagePair, textRequestIssues, toTranslationErrorCode, type AiQuota } from './ai-translation-core';
import type { AiGateway, ConversationConnection, ConversationHandlers, ItineraryExtractRequest, TextTranslateResult, VoiceConnection, VoiceHandlers, VoiceOpenOptions } from './ai-gateway-types';

export type MockOptions = {
  textLimit?: number;
  voiceLimitMs?: number;
  periodEnd?: string;
  /** 次の要求で返すエラー（テスト用） */
  failNext?: () => string | null;
  /** 音声の模擬の時計（テストで差し替える） */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  /** 会話の模擬が答えを届ける順送り（テストで差し替える） */
  defer?: (fn: () => void) => void;
};

/** 相談 1 回で使う回数の**模擬だけの仮の数**。本当の数は未定（約束の `units` は null のまま。H-X09） */
export const MOCK_ASSISTANT_UNITS = 1;

/** 用途ごとの見本の形の答え。番号は送られた行から取る */
function mockAssistAnswer(req: AssistRequestBody) {
  const limits = ASSIST_LIMITS[req.use];
  const row = (over: Partial<AssistProposal> & Pick<AssistProposal, 'kind'>): AssistProposal => ({
    ref: 0, ref2: 0, title: '', date: '', start: '', end: '', category: '', text: '', reason: '[mock]', ...over,
  });
  const proposals: AssistProposal[] = [];
  const event = req.events[0];
  switch (req.use) {
    case 'packing_missing':
    case 'packing_destination':
      proposals.push(row({ kind: 'add_item', title: '[mock] item', category: 'other' }));
      break;
    case 'schedule_improve': {
      if (!event) break;
      // 時刻のある予定は始まりを 1 時間ずらす。終日は次の日へ
      if (event.all_day) {
        const next = new Date(Date.parse(`${event.start}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
        proposals.push(row({ kind: 'move_event', ref: event.n, date: next }));
      } else {
        const hour = Number(event.start.slice(11, 13));
        const start = `${String(hour < 23 ? hour + 1 : hour - 1).padStart(2, '0')}${event.start.slice(13, 16)}`;
        proposals.push(row({ kind: 'move_event', ref: event.n, start }));
      }
      break;
    }
    case 'note_tidy': {
      const text = `[mock] ${Array.from(req.note.body).slice(0, limits.text_max_chars - 10).join('')}`;
      proposals.push(row({ kind: 'add_note', title: '[mock] note', text }));
      break;
    }
    case 'place_link':
      if (event && req.places[0]) proposals.push(row({ kind: 'link_place', ref: event.n, ref2: req.places[0].n }));
      break;
    case 'record_category':
      for (const r of req.records) proposals.push(row({ kind: 'set_category', ref: r.n, category: 'other' }));
      break;
    case 'trip_question':
      break;
  }
  const first = event?.n ?? req.items[0]?.n;
  return { answer: `[mock] ${req.use}`, refs: first === undefined ? [] : [first], proposals: proposals.slice(0, limits.proposals_max), discarded: 0 };
}

/** 時刻が書いてある行だけを予定にする。日付は行にある「月/日」だけ（読めなければ 0＝画面で入れる） */
function mockItineraryItems(req: ItineraryExtractRequest) {
  return req.lines.flatMap((line, i) => {
    const time = /(\d{1,2}):(\d{2})/.exec(line);
    if (!time) return [];
    const date = /(\d{1,2})\s*[/月]\s*(\d{1,2})/.exec(line);
    const n = i + 1;
    return [{
      kind: 'other', title: `[mock] ${[...line.trim()].slice(0, 50).join('')}`,
      year: 0, month: date ? Number(date[1]) : 0, day: date ? Number(date[2]) : 0, day_number: 0, date_line: date ? n : 0,
      start: `${time[1].padStart(2, '0')}:${time[2]}`, end: '', zone_text: '', zone_line: 0, zone: '',
      place: '', memo_from: 0, memo_to: 0, from: n, to: n,
    }];
  });
}

export function createMockGateway(opts: MockOptions = {}): AiGateway & { state: { textUsed: number; voiceUsedMs: number } } {
  // 候補値（H-P3）。中継の text_quota.paid（2026-12-02 に 100 回へ）と同じ
  const textLimit = opts.textLimit ?? 100;
  const voiceLimitMs = opts.voiceLimitMs ?? 15 * 60_000;
  const periodEnd = opts.periodEnd ?? '2026-12-01T00:00:00.000Z';
  const state = { textUsed: 0, voiceUsedMs: 0 };
  const done = new Map<string, { bodyKey: string; result: TextTranslateResult }>();
  const extracted = new Set<string>();
  const asked = new Set<string>();
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearInterval(h as ReturnType<typeof setInterval>));

  const defer = opts.defer ?? ((fn: () => void) => { setTimeout(fn, 0); });
  let conversations = 0;

  const quota = (): Partial<AiQuota> => ({
    textRemaining: Math.max(0, textLimit - state.textUsed), textLimit,
    voiceRemainingMs: Math.max(0, voiceLimitMs - state.voiceUsedMs), voiceLimitMs, periodEnd, trial: false,
  });

  return {
    kind: 'mock',
    state,
    async translateText(req, key) {
      const bodyKey = req.pair ? `${req.pair.source}|${req.pair.target}|${req.text}` : `${req.direction}|${req.partnerLang}|${req.text}`;
      const prev = done.get(key);
      if (prev) return prev.bodyKey === bodyKey ? prev.result : { ok: false, code: 'unknown', quota: quota() };
      const injected = opts.failNext?.();
      if (injected) return { ok: false, code: toTranslationErrorCode(injected), quota: quota() };
      // 中継と同じ：一覧の外の言語は unsupported_language（成功したふりをしない）、それ以外の入力の問題は input_too_long
      if (req.pair ? !isAiRelayPair(req.pair) : !isSupportedPartnerLang(req.partnerLang)) return { ok: false, code: 'unsupported_language', quota: quota() };
      if (textRequestIssues(req).length) return { ok: false, code: 'input_too_long', quota: quota() };
      if (state.textUsed >= textLimit) return { ok: false, code: 'quota_exceeded', quota: quota() };
      state.textUsed += 1;
      const { target } = languagePair(req);
      const result: TextTranslateResult = {
        ok: true, translation: `［模擬・${target}］${req.text.trim()}（${countChars(req.text.trim())}文字）`, quota: quota(),
      };
      done.set(key, { bodyKey, result });
      return result;
    },
    async extractItinerary(req, key) {
      if (extracted.has(key)) return { ok: false, code: 'already_processed', counted: true, quota: quota() };
      const injected = opts.failNext?.();
      if (injected) return { ok: false, code: injected as never, quota: quota() };
      if (textLimit - state.textUsed < ITINERARY_TEXT_UNITS) return { ok: false, code: 'quota_exceeded', quota: quota() };
      const all = mockItineraryItems(req);
      // 予定が無ければ数えない（中継と同じ）
      if (all.length === 0) return { ok: false, code: 'no_items', quota: quota() };
      const items = all.slice(0, 20);
      state.textUsed += ITINERARY_TEXT_UNITS;
      extracted.add(key);
      const more = all.length > items.length;
      return {
        ok: true,
        body: { items, more, last_line: more ? items[items.length - 1].to : req.lines.length, quota: { text_remaining: quota().textRemaining } },
        quota: quota(),
      };
    },
    async askAssistant(req, key) {
      if (asked.has(key)) return { ok: false, code: 'already_processed', counted: true, quota: quota() };
      const injected = opts.failNext?.();
      // 対象外・情報不足は、中継が数えていないと確かめた形（`counted: false`）
      if (injected) return { ok: false, code: injected as never, ...(injected === 'out_of_scope' || injected === 'need_more' ? { counted: false } : {}), quota: quota() };
      const limits = ASSIST_LIMITS[req.use];
      if (assistCharCount(req.question) > limits.question_max_chars || assistBodyBytes(req) > limits.max_bytes) {
        return { ok: false, code: 'input_too_long', quota: quota() };
      }
      if (textLimit - state.textUsed < MOCK_ASSISTANT_UNITS) return { ok: false, code: 'quota_exceeded', quota: quota() };
      state.textUsed += MOCK_ASSISTANT_UNITS;
      asked.add(key);
      return { ok: true, body: { ...mockAssistAnswer(req), quota: { text_remaining: quota().textRemaining } }, quota: quota() };
    },
    async getQuota() {
      return { ok: true, quota: quota(), services: { text: true, voice: true, itinerary: true, assistant: true, assistantUnits: MOCK_ASSISTANT_UNITS }, region: { itinerary: 'available', assistant: 'available' } };
    },
    async openVoice(_o: VoiceOpenOptions, h: VoiceHandlers): Promise<VoiceConnection | { error: 'quota_exceeded' }> {
      if (state.voiceUsedMs >= voiceLimitMs) return { error: 'quota_exceeded' };
      const TICK = 1000;
      let sessionRemaining = 5 * 60_000;
      let open = true;
      h.onMessage({ type: 'session', session_id: `mock-${Date.now()}`, resume_token: 'mock-resume' });
      const timer = setTimer(() => {
        if (!open) return;
        state.voiceUsedMs += TICK;
        sessionRemaining -= TICK;
        const remaining = Math.max(0, voiceLimitMs - state.voiceUsedMs);
        h.onMessage({ type: 'quota', remaining_user_ms: remaining, session_remaining_ms: sessionRemaining, period_end: periodEnd });
        if (remaining === 60_000) h.onMessage({ type: 'warn', remaining_user_ms: remaining });
        if (remaining <= 0 || sessionRemaining <= 0) finish(remaining <= 0 ? 'quota_exceeded' : 'session_limit');
      }, TICK);
      const finish = (reason: string) => {
        if (!open) return;
        open = false;
        clearTimer(timer);
        h.onMessage({ type: 'draining' });
        h.onMessage({ type: 'closed', reason });
      };
      // 模擬：上りの音声は数えず捨てる（訳の音声は返さない。再生の経路の確認は実機の中継で行う）
      return { sendAudio: () => {}, isOpen: () => open, stop: () => finish('stopped'), close: () => { open = false; clearTimer(timer); } };
    },
    // 会話の模擬：中継と同じ順（session → quota、発話ごとに translation か utterance_error）。訳は入力の写しで、翻訳ではない。
    // 利用の時間は、受け付けた発話ごとに 5 秒だけ引く（中継の時計の代わり）
    async openConversation(_o: { resume: unknown }, h: ConversationHandlers): Promise<ConversationConnection> {
      const gate = createConversationGate();
      let open = true;
      const remaining = () => Math.max(0, voiceLimitMs - state.voiceUsedMs);
      const deliver = (m: ConversationServerMessage) => defer(() => {
        if (!open) return;
        const accepted = gate.accept(JSON.stringify(m));
        if (accepted) h.onMessage(accepted);
      });
      const sendQuota = () => deliver({ type: 'quota', remaining_user_ms: remaining(), session_remaining_ms: 5 * 60_000 });
      defer(() => {
        if (open) h.onOpen();
      });
      if (remaining() <= 0) deliver({ type: 'error', code: 'quota_exceeded' });
      else {
        conversations += 1;
        deliver({ type: 'session', session_id: `mock-conv-${conversations}`, resume_token: '0123456789abcdef', provisional: false });
        sendQuota();
      }
      return {
        sendUtterance: (u) => {
          if (!open || utteranceMessage(u) === null || !gate.registerSend(u.id)) return false;
          const injected = opts.failNext?.();
          if (injected) deliver({ type: 'utterance_error', id: u.id, code: injected });
          else {
            state.voiceUsedMs += 5_000;
            deliver({ type: 'translation', id: u.id, text: `[mock:${u.target}] ${u.text}` });
            sendQuota();
          }
          return true;
        },
        sendSpeaking: () => {},
        stop: () => {
          deliver({ type: 'draining' });
          deliver({ type: 'closed', reason: 'normal' });
        },
        close: () => { open = false; },
      };
    },
  };
}
