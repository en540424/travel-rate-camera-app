/**
 * 為替の取得の契機の判定と、失敗の間隔（W-06・設計書 §4-9・§4-10）。純粋関数。react-native・expo・辞書を import しない。
 *
 * **更新はアプリを開いている時だけ**（背景の取得は使わない）。通信してよいのは次の契機だけ（INV-09・INV-10）：
 *   create             Pro 以上・同意あり・キャッシュの `receivedAt` から1時間以上・最後の試みから60秒以上
 *                      （失敗が続く間はキャッシュが古いままなので、60秒の間隔が無いと失敗のたびに連続で通信する）
 *   manual             Pro 以上・同意あり・キャッシュから1時間以上・最後の試みから60秒以上
 *   launch/foreground  Pro+・同意あり・`periodicUpdate`・使用中の旅行が自動（R4・R5）・最後の成功から12時間以上・
 *                      `nextAutoAttemptAt` を過ぎた
 *   換算・保存・OCR・表示・カメラ：契機が無い（`shouldFetch` に渡せる値の型に入れない。入れても偽）
 * **無料版・同意なし・設定が読めない時は、どの契機でも偽**（INV-09）。数値は `config/fx.ts`。
 *
 * `activeTripAuto` は呼び手が使用中の旅行の `resolveTripRate(...).mode === 'auto'` で作る（`shouldFetch` は旅行の行を読まない。
 * R3 の手入力・R2 の手動・R1 の国内は `mode: 'auto'` にならない）。
 */
import { FX_CONSENT_VERSION, FX_SCHEDULE, FX_TIME } from '../../config/fx';
import { isTierAtLeast, type PlanTier } from '../plan-tier-core';
import { isoInstantToMs } from './fx-staleness-core';

export type FxTrigger = 'create' | 'manual' | 'launch' | 'foreground';

/** kv `fx_settings_v1` */
export type FxSettings = {
  consent: { version: number; acceptedAt: string } | null;
  periodicUpdate: boolean;
};

export type FxFetchError = 'network' | 'timeout' | 'http' | 'invalid' | 'unconfigured';

/** kv `fx_state_v1` */
export type FxState = {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: FxFetchError | null;
  consecutiveFailures: number;
  nextAutoAttemptAt: string | null;
};

/** 状態の初期値。**凍結してある**（共有の値を書き換えて全体を壊さない。更新は `stateAfter*` が新しいオブジェクトで返す） */
export const INITIAL_FX_STATE: Readonly<FxState> = Object.freeze({
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastError: null,
  consecutiveFailures: 0,
  nextAutoAttemptAt: null,
});

export type ShouldFetchContext = {
  tier: PlanTier;
  settings: FxSettings | null | undefined;
  state: FxState | null | undefined;
  /** 端末の最後の成功のスナップショット（`receivedAt` だけを見る）。無ければ null */
  snapshot: { receivedAt: string } | null | undefined;
  /** 使用中の旅行の `resolveTripRate(...).mode === 'auto'` */
  activeTripAuto: boolean;
  now: Date;
};

/** 同意が今の説明の版で取れているか。`consent` が無い（未選択・取り消し）・版が古い時は偽 */
export function hasFxConsent(settings: FxSettings | null | undefined): boolean {
  const consent = settings?.consent;
  if (consent == null || typeof consent !== 'object') return false;
  return typeof consent.version === 'number' && Number.isFinite(consent.version) && consent.version >= FX_CONSENT_VERSION;
}

/**
 * `since`（ISO）から `minMs` 以上経っているか。`since` が無い・読めない時は経っている（＝制限の根拠が無い）。
 * `since` が `now` より未来（端末の時計のずれ）の時も、制限の根拠にならないので経っている。
 */
function elapsedAtLeast(since: string | null | undefined, minMs: number, nowMs: number): boolean {
  const sinceMs = isoInstantToMs(since);
  if (sinceMs === null) return true;
  const age = nowMs - sinceMs;
  if (age < 0) return true;
  return age >= minMs;
}

/**
 * いま通信してよいか（§4-9 の表）。偽なら通信しない。
 * 通信の呼び出し側（`fx-service`）はこの関数が真の時だけ `FxSource.fetchLatest` を呼ぶ。
 */
export function shouldFetch(trigger: FxTrigger, ctx: ShouldFetchContext): boolean {
  // 例外を投げない：`ctx` が無い・`now` が Date でない・不正な Date の時は偽（通信しない側に倒す）
  if (ctx === null || typeof ctx !== 'object') return false;
  if (!(ctx.now instanceof Date)) return false;
  const nowMs = ctx.now.getTime();
  if (!Number.isFinite(nowMs)) return false;
  // 共通：Pro 以上・同意あり（無料版・未同意・設定なしはどの契機でも偽。INV-09）
  if (!isTierAtLeast(ctx.tier, 'pro')) return false;
  if (!hasFxConsent(ctx.settings)) return false;

  const state = ctx.state ?? INITIAL_FX_STATE;
  const cacheOld = elapsedAtLeast(ctx.snapshot?.receivedAt, FX_SCHEDULE.cacheMinAgeMs, nowMs);

  switch (trigger) {
    case 'create':
      // 失敗が続く間も、`manual` と同じ最小の間隔（60秒）を掛ける（キャッシュが古いままでも連続で通信しない）
      return cacheOld && elapsedAtLeast(state.lastAttemptAt, FX_SCHEDULE.manualMinGapMs, nowMs);
    case 'manual':
      return cacheOld && elapsedAtLeast(state.lastAttemptAt, FX_SCHEDULE.manualMinGapMs, nowMs);
    case 'launch':
    case 'foreground': {
      if (!isTierAtLeast(ctx.tier, 'pro_plus')) return false;
      if (ctx.settings?.periodicUpdate !== true) return false;
      if (ctx.activeTripAuto !== true) return false;
      if (!elapsedAtLeast(state.lastSuccessAt, FX_SCHEDULE.periodicMinAgeMs, nowMs)) return false;
      // `nextAutoAttemptAt` を過ぎた（その時刻ちょうども過ぎたものとして通す）
      const nextMs = isoInstantToMs(state.nextAutoAttemptAt);
      if (nextMs === null || nowMs >= nextMs) return true;
      // 失敗の間隔の最大より先の時刻は、端末の時計が戻った跡（間隔として書いた値ではない）。止め続けない
      const longestBackoffMs = Math.max(...FX_SCHEDULE.failureBackoffHours) * FX_TIME.HOUR_MS;
      return nextMs - nowMs > longestBackoffMs;
    }
    default:
      return false; // 契機の一覧に無いもの（換算・保存・OCR・表示・カメラなど）は常に通信しない
  }
}

/**
 * 定期更新（`launch`・`foreground`）が通信してよくなる最も早い時刻（ミリ秒）。設定の画面の「次の自動更新」の目安（設計書 §4-14 (14)・W-10c 検品の小-6）。
 * `shouldFetch` の `launch`・`foreground` と同じ規則：「最後の成功から `periodicMinAgeMs` 以上」と「`nextAutoAttemptAt` を過ぎた」の**両方**が揃う時刻。
 * 最後の成功が無い・読めない・未来（端末の時計のずれ）なら、その制限は無い。`nextAutoAttemptAt` が失敗の間隔の最大より先なら、時計が戻った跡として無視する。
 * **範囲**：時計が戻った跡が無い範囲で `shouldFetch` と一致する。`nextAutoAttemptAt` が失敗の間隔の最大より少し先・最後の成功が未来、のように、時間が経つにつれて制限が効き始める場合は、
 * 返す時刻は「早くてもこの時刻」で、実際はもっと後になる事がある（呼び手の文は「…以降」と言うので、嘘にはならない。W-10c 確認の検品・観察-3）
 * **過去の時刻も返す**（呼び手が `now` と比べる：過ぎていれば「次に開いた時に試す」で、時刻は出さない）。制限が1つも無ければ null。投げない
 */
export function nextPeriodicAttemptAtMs(state: Pick<FxState, 'lastSuccessAt' | 'nextAutoAttemptAt'>, nowMs: number): number | null {
  if (!Number.isFinite(nowMs)) return null;
  let at: number | null = null;
  const okMs = isoInstantToMs(state.lastSuccessAt);
  if (okMs !== null && okMs <= nowMs) at = okMs + FX_SCHEDULE.periodicMinAgeMs;
  const nextMs = isoInstantToMs(state.nextAutoAttemptAt);
  const longestBackoffMs = Math.max(...FX_SCHEDULE.failureBackoffHours) * FX_TIME.HOUR_MS;
  if (nextMs !== null && nextMs - nowMs <= longestBackoffMs) at = at === null ? nextMs : Math.max(at, nextMs);
  return at;
}

/** `n` 回連続で失敗した後の自動の契機の間隔（時間）。`[1, 3, 6, 24][min(n−1, 3)]`（`n < 1` は 1 回目と同じ） */
export function failureBackoffHours(consecutiveFailures: number): number {
  const hours = FX_SCHEDULE.failureBackoffHours;
  const n = Number.isFinite(consecutiveFailures) ? Math.max(1, Math.floor(consecutiveFailures)) : 1;
  return hours[Math.min(n - 1, hours.length - 1)];
}

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

/** 入力の状態をそのまま返す（オブジェクトでない時だけ初期値）。`now` が不正で時刻を作れない時の安全な形 */
function unchangedState(state: FxState | null | undefined): FxState {
  return state !== null && typeof state === 'object' ? state : INITIAL_FX_STATE;
}

/**
 * 失敗の後の状態：`consecutiveFailures` を足し、`nextAutoAttemptAt = now + 間隔`（自動の契機だけに効く）。
 * **例外を投げない**：`now` が不正な Date（時刻を作れない）の時は、入力の状態をそのまま返す（失敗を数えず、時刻も書かない）
 */
export function stateAfterFailure(state: FxState, error: FxFetchError, now: Date): FxState {
  if (!isValidDate(now)) return unchangedState(state);
  const base = unchangedState(state);
  const consecutiveFailures = Math.max(0, Math.floor(base.consecutiveFailures) || 0) + 1;
  const next = new Date(now.getTime() + failureBackoffHours(consecutiveFailures) * FX_TIME.HOUR_MS);
  if (!isValidDate(next)) return base; // 日付の範囲の端（時刻を ISO にできない）
  return {
    ...base,
    lastAttemptAt: now.toISOString(),
    lastError: error,
    consecutiveFailures,
    nextAutoAttemptAt: next.toISOString(),
  };
}

/**
 * 成功の後の状態：失敗の数を 0 に戻し、次の自動の試みの制限を外す。
 * **例外を投げない**：`now` が不正な Date の時は、入力の状態をそのまま返す
 */
export function stateAfterSuccess(state: FxState, now: Date): FxState {
  if (!isValidDate(now)) return unchangedState(state);
  const iso = now.toISOString();
  return {
    ...unchangedState(state),
    lastAttemptAt: iso,
    lastSuccessAt: iso,
    lastError: null,
    consecutiveFailures: 0,
    nextAutoAttemptAt: null,
  };
}
