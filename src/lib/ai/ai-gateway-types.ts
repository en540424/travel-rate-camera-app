/**
 * AI翻訳の中継（tabirate-ai-gateway）とアプリの間の口（型だけ）。
 *
 * 中継の外部入口は tabirate-ai-gateway `src/api/gateway.mjs`（2026-11-25 に突き合わせ済み。変える時は両方を直す）。
 *
 * - テキスト：POST {base}/v1/text/translate  ヘッダ `Idempotency-Key`（再送は同じキー）
 *   本文 { text, source, target } → 200 { translation, quota } ／ 4xx・5xx { error: code, quota? }
 * - 残量：GET {base}/v1/quota → { quota, services, region }（`region` は要求元の国・地域による機能ごとの可否。古い中継は返さない）
 * - 要求元の国・地域（2026-12-03）：テキストの要求・音声の接続は、事業者の対応地域の外なら 451 `{ error: 'region_unavailable' }`（利用枠は減らない・再送しても直らない）
 * - 音声：WebSocket {base}/v1/voice?direction=&lang=（旧形式・今の Build）／?target=（新形式・GX-09 U9・中継 GX-10 G2）  上りはPCM（バイナリ）、下りは訳の音声（バイナリ）と制御JSON（`VoiceServerMessage`）
 * - 本人認証：`POST {base}/v1/auth/session` で証拠（StoreKit の署名付き取引）を中継のトークンに換え、各要求に
 *   `Authorization: Bearer` と `x-app-user-id` を付ける（ai-auth-client.ts）。x-app-user-id だけでは中継が通さない。鍵はアプリに入れない
 */
import type { AiErrorCode, AiQuota, AiRegion, TextTranslateRequest, VoiceServerMessage } from './ai-translation-core';

export type TextTranslateResult =
  | { ok: true; translation: string; quota: Partial<AiQuota> }
  | { ok: false; code: AiErrorCode; quota?: Partial<AiQuota> };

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

/**
 * 中継が今その機能を提供できるか（`GET /v1/quota` の `services`。事業者が未設定・停止中なら false）。
 * 値が無い（古い中継・模擬）時は undefined で、画面は提供できるものとして扱い、送った時のエラーで案内する
 */
export type AiServices = { text?: boolean; voice?: boolean };

export interface AiGateway {
  readonly kind: 'http' | 'mock' | 'unconfigured';
  translateText(req: TextTranslateRequest, idempotencyKey: string): Promise<TextTranslateResult>;
  /** `region`：今つないでいる回線の場所から見た機能ごとの可否。無い（古い中継・模擬）時は「分からない」として今までどおり動かす */
  getQuota(): Promise<{ ok: true; quota: Partial<AiQuota>; services?: AiServices; region?: AiRegion } | { ok: false; code: AiErrorCode }>;
  openVoice(opts: VoiceOpenOptions, handlers: VoiceHandlers): Promise<VoiceConnection | { error: AiErrorCode }>;
}
