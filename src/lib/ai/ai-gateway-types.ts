/**
 * AI翻訳の中継（tabirate-ai-gateway）とアプリの間の口（型だけ）。
 *
 * 中継の外部入口は tabirate-ai-gateway `src/api/gateway.mjs`（2026-11-25 に突き合わせ済み。変える時は両方を直す）。
 *
 * - テキスト：POST {base}/v1/text/translate  ヘッダ `Idempotency-Key`（再送は同じキー）
 *   本文 { text, source, target } → 200 { translation, quota } ／ 4xx・5xx { error: code, quota? }
 * - 旅程の取り込み（PP-09-A）：POST {base}/v1/itinerary/extract  ヘッダ `Idempotency-Key`・`x-ai-itinerary-consent-version`
 *   本文 { lines, lang, trip?: { start, end } } → 200 { items, more, last_line, quota } ／ 4xx・5xx { error: code, counted? }
 * - AI への相談（PP-09）：POST {base}/v1/assistant/ask  ヘッダ `Idempotency-Key`・`x-ai-assistant-consent-version`
 *   本文 `AssistRequestBody` → 200 { answer, refs, proposals, discarded, quota } ／ 4xx・5xx { error: code, counted? }
 * - 残量：GET {base}/v1/quota → { quota, services, region }（`region` は要求元の国・地域による機能ごとの可否。古い中継は返さない）
 *   任意の `consent_versions: { text?, itinerary?, assistant? }`（受ける同意の版。会話は text）。アプリは会話を始める前に text だけを見る
 * - 要求元の国・地域（2026-12-03）：テキストの要求・音声の接続は、事業者の対応地域の外なら 451 `{ error: 'region_unavailable' }`（利用枠は減らない・再送しても直らない）
 * - 会話（PX-04 案B）：WebSocket {base}/v1/conversation  **文字だけ**（端末内の認識の結果を送り、訳を受ける。ai-conversation-protocol.ts）
 * - 音声：WebSocket {base}/v1/voice?direction=&lang=（旧形式・今の Build）／?target=（新形式・GX-09 U9・中継 GX-10 G2）  上りはPCM（バイナリ）、下りは訳の音声（バイナリ）と制御JSON（`VoiceServerMessage`）
 * - 本人認証：`POST {base}/v1/auth/session` で証拠（StoreKit の署名付き取引）を中継のトークンに換え、各要求に
 *   `Authorization: Bearer` と `x-app-user-id` を付ける（ai-auth-client.ts）。x-app-user-id だけでは中継が通さない。鍵はアプリに入れない
 */
import type { AssistRequestBody } from '@/lib/proplus/assist-contract-core';

import type { ConversationResume, ConversationServerMessage, ConversationUtterance } from './ai-conversation-protocol';
import type { AiErrorCode, AiQuota, AiRegion, TextTranslateRequest, VoiceServerMessage } from './ai-translation-core';

export type TextTranslateResult =
  | { ok: true; translation: string; quota: Partial<AiQuota> }
  /** `sent: false`：中継が受け付けていない（送る前の失敗か、本人の確認で断られた）＝回数に数えていないと分かる */
  /** `resultLost`：成功の応答だが訳文を読めない（中継は回数に数えた後） */
  | { ok: false; code: AiErrorCode; quota?: Partial<AiQuota>; sent?: false; resultLost?: true };

/** 送る物はこの 3 つだけ（旅行の名前・予算・記録・場所の一覧は送らない。設計書 pp09 §5-2） */
export type ItineraryExtractRequest = {
  lines: string[];
  /** 画面の言語（中継の言語の一覧の値） */
  lang: string;
  /** 旅行の開始日と終了日（'YYYY-MM-DD'。無い側は ''） */
  trip?: { start: string; end: string };
};

export type ItineraryExtractResult =
  /** `body` は検査していない値。`parseItineraryResponse`（itinerary-draft-core）に通してから使う */
  | { ok: true; body: unknown; quota: Partial<AiQuota> }
  /** `counted`：`already_processed` の時だけ、中継が回数に数えたか。`sent: false` は `TextTranslateResult` と同じ */
  | { ok: false; code: AiErrorCode; counted?: boolean; quota?: Partial<AiQuota>; sent?: false };

/** 相談 1 回の答え。形は取り込みと同じで、`body` は検査していない値（`readAssistAnswer`〈assist-answer-core〉に通してから使う） */
export type AssistAskResult =
  | { ok: true; body: unknown; quota: Partial<AiQuota> }
  /** `counted`：`already_processed` は中継が回数に数えたか。`out_of_scope`・`need_more` は数えていないと中継が確かめた時だけ false。`sent: false` は `TextTranslateResult` と同じ */
  | { ok: false; code: AiErrorCode; counted?: boolean; quota?: Partial<AiQuota>; sent?: false };

export type VoiceHandlers = {
  onMessage: (m: VoiceServerMessage) => void;
  onAudio?: (pcm: ArrayBuffer) => void;
  onSocketLost: () => void;
};

export type VoiceConnection = {
  /** 上りの PCM（32 バイトの倍数）。接続が開く前・閉じた後は捨てる */
  sendAudio: (pcm: ArrayBuffer | Uint8Array) => void;
  /** 接続が開いていて送れる状態か */
  isOpen: () => boolean;
  /** 入力を止めて排出を待つ（サーバーが closed を送る） */
  stop: () => void;
  /** 強制的に閉じる（画面を離れた時） */
  close: () => void;
};

/** 再開には session_id と resume_token の両方が要る（中継の手順。voice-protocol-core.ts） */
export type VoiceOpenOptions = {
  direction: 'from_ja' | 'to_ja';
  partnerLang: string;
  /** 訳す先（GX-09 U9）。付いている時だけ新形式 `?target=` で接続し、direction・partnerLang は URL に入れない。`'ja_pairs'`（今の Build）では付かない */
  target?: string;
  resume?: { sessionId: string | null; resumeToken: string | null } | null;
};

export type ConversationHandlers = {
  /** 接続が開いた（認証まで通った）。開始・再開の返事はこの後に来る */
  onOpen: () => void;
  /** 形と順を確かめた物だけが来る（createConversationGate） */
  onMessage: (m: ConversationServerMessage) => void;
  /** `closed`・`error` を受けないまま接続が閉じた（こちらから閉じた時は呼ばない） */
  onClosed: () => void;
};

export type ConversationConnection = {
  /** 送れたら true。送る形でない・session の前・同じ id の 2 回目・接続が開いていない時は送らず false */
  sendUtterance: (u: ConversationUtterance) => boolean;
  /** 認識の途中の印（中継の放置の時計を戻すだけ） */
  sendSpeaking: () => void;
  /** 入力を止める（中継は訳している発話を返してから closed を送る） */
  stop: () => void;
  close: () => void;
};

/**
 * 中継が今その機能を提供できるか（`GET /v1/quota` の `services`。事業者が未設定・停止中なら false）。
 * 値が無い（古い中継・模擬）時は undefined で、画面は提供できるものとして扱い、送った時のエラーで案内する
 */
export type AiServices = {
  text?: boolean;
  voice?: boolean;
  /** 会話が使えない時の中継の理由（`kill_switch`・`budget`・`unconfigured` など） */
  voiceReason?: string;
  /** 旅程の取り込み。欄が無い（古い中継）時は「使えない」（文章・音声と違い、true の時だけ入口を出す） */
  itinerary?: boolean;
  /** AI への相談。取り込みと同じで、欄が無い時は「使えない」 */
  assistant?: boolean;
  /** 相談 1 回で使う回数（正は中継の `services.assistant.units`）。読めない・形が違う時は欄を作らない（分からない＝送れない） */
  assistantUnits?: number;
};

export interface AiGateway {
  readonly kind: 'http' | 'mock' | 'unconfigured';
  translateText(req: TextTranslateRequest, idempotencyKey: string): Promise<TextTranslateResult>;
  /** 旅程の取り込み 1 回。自動の再送はしない */
  extractItinerary(req: ItineraryExtractRequest, idempotencyKey: string): Promise<ItineraryExtractResult>;
  /** AI への相談 1 回。自動の再送はしない */
  askAssistant(req: AssistRequestBody, idempotencyKey: string): Promise<AssistAskResult>;
  /** `region`：今つないでいる回線の場所から見た機能ごとの可否。無い（古い中継・模擬）時は「分からない」として今までどおり動かす */
  /** `textConsentRefused`：中継が受ける版の一覧に、この端末の同意の版（`AI_CONSENT_VERSION`）が無い。分からない時は欄が無い */
  getQuota(): Promise<{ ok: true; quota: Partial<AiQuota>; services?: AiServices; region?: AiRegion; textConsentRefused?: true } | { ok: false; code: AiErrorCode }>;
  openVoice(opts: VoiceOpenOptions, handlers: VoiceHandlers): Promise<VoiceConnection | { error: AiErrorCode }>;
  /** AI 音声翻訳（PX-04 案B）の会話の口。自動のつなぎ直しはしない（呼ぶ側が決める） */
  openConversation(opts: { resume: ConversationResume | null }, handlers: ConversationHandlers): Promise<ConversationConnection | { error: AiErrorCode }>;
}
