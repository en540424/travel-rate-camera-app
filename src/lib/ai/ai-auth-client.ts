/**
 * Pro+ AI 翻訳の本人認証（端末側の通信）。規則は ai-auth-core.ts（純粋・試験済み）、中継は tabirate-ai-gateway `src/api/auth.mjs`。
 *
 * 1. StoreKit 2 の今有効な Pro+ の取引の JWS を `modules/storekit-proof` で取り出す（iOS だけ。購入・復元はしない）
 * 2. `POST {base}/v1/auth/session` へ { proof: { kind: 'storekit_jws', jws, renewal_jws? } } と `x-app-user-id` を送る
 * 3. 中継の短命のトークンをメモリにだけ置く（保存しない）。期限の少し前・401 の後に取り直す
 * 鍵・秘密の値はアプリに入れない。ただし **JWS は期限まで何度でもトークンと交換できる資格情報**として扱う（ログ・保存・送信先は
 * 中継の交換だけ。2026-11-26 検収 S1：再利用の検査・個別の失効は中継に未実装で、Human の判断）。
 * **証拠の方式の採用は Human の判断。実機・Sandbox での取り出しと交換は未確認。**
 */
import { Platform } from 'react-native';

import { REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID, REVENUECAT_PRO_PLUS_MONTHLY_PRODUCT_ID } from '@/config/revenuecat';

import { exchangeOutcome, proofBody, proofUnavailableCode, reexchangeAllowed, reexchangeWaitCode, tokenUsable, type GatewayToken } from './ai-auth-core';
import type { StoreKitProof } from '../../../modules/storekit-proof';
import type { AiErrorCode } from './ai-translation-core';

/** 1 回の交換の全体の上限。証拠の取り出しと通信の合計（以前は証拠の後に通信だけで 20 秒。今は証拠に 9 秒かかれば通信は 11 秒） */
const TIMEOUT_MS = 20_000;
/** 証拠の取り出しの上限。会話のつなぎ直しの上限（6 秒）より長くする（そちらは先に通信の失敗で打ち切って送り直す） */
const PROOF_TIMEOUT_MS = 10_000;

let cached: { appUserId: string; token: GatewayToken } | null = null;
let inflight: { appUserId: string; promise: Promise<TokenResult> } | null = null;
// 交換の通し番号と、最後に保存した番号。それより新しい交換だけが保存する（遅れて届いた古い答えで上書きしない）
let exchangeSeq = 0;
let savedSeq = 0;

/** `unverified`：端末の証拠を確かめられず、交換を送っていない（契約が無いと分かったのではない） */
export type TokenResult = { ok: true; token: string } | { ok: false; code: AiErrorCode; unverified?: true };

type ProofResult = { ok: true; proof: StoreKitProof } | { ok: false; code: AiErrorCode; unverified?: true };

async function readProof(): Promise<ProofResult> {
  if (Platform.OS !== 'ios') return { ok: false, code: proofUnavailableCode('unsupported') };
  try {
    const { currentEntitlementProofs } = await import('../../../modules/storekit-proof');
    const list = await currentEntitlementProofs([REVENUECAT_PRO_PLUS_MONTHLY_PRODUCT_ID, REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID]);
    return list.length > 0 ? { ok: true, proof: list[0] } : { ok: false, code: proofUnavailableCode('no_transaction') };
  } catch {
    return { ok: false, code: proofUnavailableCode('unsupported'), unverified: true };
  }
}

/**
 * 端末の証拠。返って来なければ `unknown`（もう一度押せば直り得る。契約が無いとは言わない・自動では送り直さない）。
 * 遅れて届いた証拠は使わない（通信しないので、後の交換を上書きしない）
 */
async function proofOf(): Promise<ProofResult> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ProofResult>((resolve) => {
    t = setTimeout(() => resolve({ ok: false, code: proofUnavailableCode('error'), unverified: true }), PROOF_TIMEOUT_MS);
  });
  try {
    return await Promise.race([readProof(), late]);
  } finally {
    clearTimeout(t);
  }
}

/** `resume`：会話のつなぎ直し。本文を読めない 5xx を一時的な失敗にする */
async function exchange(base: string, appUserId: string, resume = false): Promise<TokenResult> {
  const seq = ++exchangeSeq;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const proof = await proofOf();
    if (!proof.ok) return proof;
    const res = await fetch(`${base}/v1/auth/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-app-user-id': appUserId },
      body: proofBody(proof.proof),
      signal: ctrl.signal,
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const out = exchangeOutcome(res.status, body);
    if (!out.ok) return resume && body === null && res.status >= 500 ? { ok: false, code: 'provider_error' } : out;
    if (seq > savedSeq) {
      savedSeq = seq;
      cached = { appUserId, token: out.token };
    }
    return { ok: true, token: out.token.token };
  } catch {
    return { ok: false, code: 'offline' };
  } finally {
    clearTimeout(t);
  }
}

/** `maxWaitMs` だけ待つ。過ぎたら通信の失敗（交換は止めない：後で届けばトークンは残る） */
function within(promise: Promise<TokenResult>, maxWaitMs: number): Promise<TokenResult> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ ok: false, code: 'offline' }), maxWaitMs);
    void promise
      .catch((): TokenResult => ({ ok: false, code: 'offline' }))
      .then((r) => {
        clearTimeout(t);
        resolve(r);
      });
  });
}

/**
 * 使えるトークン。無い・期限が近い・`force` なら取り直す（同時の要求は1本にまとめる）。
 * `maxWaitMs`（会話のつなぎ直しだけ）：固まった交換を引き継がないように自分の交換をして、この時間で打ち切る
 */
export async function getGatewayToken(base: string, appUserId: string, { force = false, maxWaitMs }: { force?: boolean; maxWaitMs?: number } = {}): Promise<TokenResult> {
  if (!force && cached && cached.appUserId === appUserId && tokenUsable(cached.token, Date.now())) return { ok: true, token: cached.token.token };
  if (force) cached = null;
  if (maxWaitMs !== undefined) return within(exchange(base, appUserId, true), maxWaitMs);
  // 同時の要求は同じ利用者の間だけ1本にまとめる（利用者が変わった直後に前の利用者の結果を使わない）
  if (!inflight || inflight.appUserId !== appUserId) {
    const promise = exchange(base, appUserId).finally(() => {
      if (inflight?.promise === promise) inflight = null;
    });
    inflight = { appUserId, promise };
  }
  return inflight.promise;
}

// 403 not_entitled の後の交換し直し（ai-auth-core の reexchangeAllowed）。確定して断られたトークン・前の時刻・進行中の交換
let deniedFor: string | null = null;
// `failed`：その交換し直しが、確定した拒否でない失敗（通信・一時停止・混雑など）で終わった時の種類
let lastReexchange: { appUserId: string; at: number; deniedToken: string; failed?: { code: AiErrorCode; at: number } } | null = null;
type Reexchanged = { ok: true; token: string } | { ok: false; code: AiErrorCode } | null;
let reinflight: { appUserId: string; promise: Promise<Reexchanged> } | null = null;

/**
 * 中継が 403 `not_entitled` を返したトークンについて、新しい証拠で交換し直す（ai-auth-core の shouldReexchangeAfterDenied）。
 * 成功すれば新しいトークン。null（呼ぶ側は中継の not_entitled を出す）は、確定した拒否（交換が not_entitled）と、交換しない時だけ。
 * 同時の呼び出しは進行中の交換を共有する。
 * `{ ok: false }`（呼ぶ側は中継の not_entitled を出さず、この種類の断りにする）：
 * - 端末の証拠を確かめられず交換を送れなかった。間隔は使わない
 * - 交換が拒否でない失敗（圏外・503・429・時間切れなど）。間隔は使う。間隔の中の呼び出しには reexchangeWaitCode の種類を返す
 */
export async function reexchangeAfterDenied(base: string, appUserId: string, deniedToken: string): Promise<Reexchanged> {
  if (reinflight && reinflight.appUserId === appUserId) return reinflight.promise;
  const now = Date.now();
  // 断られたトークンの後に、別の要求の交換し直しで新しいトークンが既にあれば、それで送り直す（交換しない。再検収 NV-2）
  if (cached && cached.appUserId === appUserId && cached.token.token !== deniedToken && tokenUsable(cached.token, now)) return { ok: true, token: cached.token.token };
  // 間隔は利用者ごと（利用者を切り替えた直後に前の利用者の間隔で止めない。再検収 NV-5）
  const lastAt = lastReexchange && lastReexchange.appUserId === appUserId ? lastReexchange.at : null;
  if (!reexchangeAllowed({ deniedToken, deniedFor, lastAt, now })) {
    const last = lastReexchange;
    return last?.failed && last.deniedToken === deniedToken ? { ok: false, code: reexchangeWaitCode(last.failed.code, now - last.failed.at) } : null;
  }
  const before = lastReexchange;
  const mine: NonNullable<typeof lastReexchange> = { appUserId, at: now, deniedToken };
  lastReexchange = mine;
  const promise = exchange(base, appUserId)
    .then((r): Reexchanged => {
      if (r.ok) return r;
      if (r.unverified) {
        if (lastReexchange === mine) lastReexchange = before;
        return { ok: false, code: proofUnavailableCode('error') };
      }
      if (r.code === 'not_entitled') {
        deniedFor = deniedToken; // 確定した拒否だけ。圏外・503・429 は間隔の後にもう一度許す
        return null;
      }
      mine.failed = { code: r.code, at: Date.now() };
      return { ok: false, code: r.code };
    })
    .finally(() => {
      if (reinflight?.promise === promise) reinflight = null;
    });
  reinflight = { appUserId, promise };
  return promise;
}

/** トークンを捨てる（中継が 401 を返した時・利用者が変わった時） */
export function forgetGatewayToken() {
  cached = null;
}
