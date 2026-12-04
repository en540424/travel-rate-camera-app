/**
 * 旅行の画面（`trip-edit.tsx`・`rate-setup.tsx`）の為替の入口の純粋関数（W-10b・設計書 §4-14 (13)）。
 * `fx-screen-core`（状態 → 文のキー・ボタン）の上に、画面の流れ（「自動にする」の準備・確認の文・出所の行・自動の旅行の保存）を決める。
 * react-native・expo・DB・kv・辞書を import しない（node のテストが直接呼ぶ）。**数値（候補値）をここに書かない**。
 *
 * - 文は `FxText`（辞書のキー・差し込む生の値・差し込む前に訳すキー）。日本語の文を置かない
 * - **今の利用者に見える物を変えない**：入口を出してよいのは `enabled`（`FxActions.canShowFxUi()`＝この環境で取得を使える・出所が設定されている・Pro 以上）の時だけ。
 *   偽の間は、ここの関数は何も返さない（画面は `ed9b431` と同じ）
 * - 同意が無い時の「自動にする」は、同意の画面（W-10c）が無い間は**押せない（理由の文つき）**。W-10b は同意を書かない（`saveConsent` は W-10c の「同意する」だけ）
 */
import { normalizeHomeCurrency } from '../../utils/home-currency-core';
import type { AutoRateValue } from './fx-snapshot-core';
import {
  describeProvenance,
  describeSwitchToAuto,
  FX_KEYS,
  isAutoTrip,
  type FxConsentState,
  type FxCreateFlowView,
  type FxCreateValue,
  type FxDevice,
  type FxProvenanceView,
  type FxSwitchToAutoView,
} from './fx-screen-core';
import type { FxFetchError } from './fx-schedule-core';
import type { PlanTier } from '../plan-tier-core';
import type { ResolvedTripRate, TripRateInput } from './trip-rate-core';

/** 画面へ渡す文。`params`＝そのまま差し込む値・`keyParams`＝辞書のキー（画面が訳してから差し込む。出所の名前など） */
export type FxText = { key: string; params?: Record<string, string | number>; keyParams?: Record<string, string> };

export const fxText = (key: string, params?: Record<string, string | number>, keyParams?: Record<string, string>): FxText => {
  const out: FxText = { key };
  if (params !== undefined) out.params = params;
  if (keyParams !== undefined) out.keyParams = keyParams;
  return out;
};

/** 旅行の画面が使う旅行の形（`TripRow` の一部）。**`manual_rate` は持たない**（読んでよいのは画面だけ：INV-12） */
export type FxTripScreenTrip = Pick<TripRateInput, 'id' | 'rate_mode' | 'base_currency' | 'target_currency' | 'auto_rate_fetched_at'> & { archived_at?: string | null };

/* ───────────── 「自動にする」の入口 ───────────── */

export type FxSwitchEntry = {
  shown: boolean;
  enabled: boolean;
  label: FxText;
  /** 押せない理由（同意が無い間：同意の画面〈W-10c〉が無い）。無い時は null */
  reason: FxText | null;
  needsConsent: boolean;
  view: FxSwitchToAutoView;
};

const HIDDEN_VIEW: FxSwitchToAutoView = { shown: false, enabled: false, needsConsent: false, confirmKey: null, previousManualRate: null };

/**
 * 「自動にする」（手動の旅行）・「自動に戻す」（R3）の入口。**国内の旅行・自動の旅行（R3 を除く）・アーカイブした旅行・入口が出せない環境では出さない**。
 * L・H は旅行から渡す（`describeSwitchToAuto` が L = H を隠す）。同意が無い（`needsConsent`）間は押せず、理由の文を出す
 */
export function describeSwitchEntry(input: {
  enabled: boolean;
  /** 端末の状態を読み終えたか（読む前は同意の有無が分からないので出さない） */
  loaded: boolean;
  busy: boolean;
  trip: FxTripScreenTrip | null;
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  manualRate: number | null | undefined;
  /** R3（自動の行に手入力の値）の「自動に戻す」か。自動の旅行でも出す */
  allowAutoRow?: boolean;
}): FxSwitchEntry {
  const label = fxText(FX_KEYS.switchToAutoButton);
  const hidden: FxSwitchEntry = { shown: false, enabled: false, label, reason: null, needsConsent: false, view: HIDDEN_VIEW };
  const { trip } = input;
  if (!input.enabled || !input.loaded || trip === null) return hidden;
  if ((trip.archived_at ?? null) !== null) return hidden;
  const home = normalizeHomeCurrency(trip.target_currency);
  // R3 の「自動に戻す」は自動の行でも出す（`describeSwitchToAuto` は自動の行を隠すので、手動の行として渡す）
  const asManual = input.allowAutoRow === true ? { rate_mode: 'manual' as const } : trip;
  const view = describeSwitchToAuto(asManual, {
    plan: input.plan,
    consent: input.consent,
    device: input.device,
    manualRate: input.manualRate,
    local: trip.base_currency,
    home,
  });
  if (!view.shown) return { ...hidden, view };
  return {
    shown: true,
    enabled: !view.needsConsent && !input.busy,
    label,
    reason: view.needsConsent ? fxText(FX_KEYS.switchNeedsConsent) : null,
    needsConsent: view.needsConsent,
    view,
  };
}

/** 準備の結果：`confirm`＝確認の文と値を見せて「自動にする」を押させる・`notice`＝文を出して終わる・`blocked`＝何もしない（押せない状態） */
export type FxSwitchPrepared =
  | { kind: 'blocked'; notice: FxText | null }
  | { kind: 'notice'; notice: FxText; failure: boolean }
  | { kind: 'confirm'; value: AutoRateValue; lines: FxText[] };

/**
 * 「自動にする」を押した後、取得（または保存済みの値）の結果から、何を出すかを決める。**判断は `describeCreateFlow` の `phase`**（`need_consent` は押せない状態として止める）。
 * 値は `pairValueForCreate` が作った物（急変の印・目安・模擬の門を通った値。保存済みの値そのものを換算に使わない）
 */
export function planSwitchPrepared(input: {
  flow: FxCreateFlowView;
  value: FxCreateValue | null;
  previousManualRate: number | null;
  local: string;
  home: string;
}): FxSwitchPrepared {
  const { flow, value } = input;
  switch (flow.phase) {
    case 'manual_only':
    case 'need_consent':
    case 'idle':
    case 'fetching':
      return { kind: 'blocked', notice: null };
    case 'failed':
      return { kind: 'notice', notice: fxText(flow.noticeKey ?? FX_KEYS.createFailed), failure: true };
    case 'no_pair':
      return { kind: 'notice', notice: fxText(flow.noticeKey ?? FX_KEYS.createNoPair), failure: false };
    case 'unusable':
      return { kind: 'notice', notice: fxText(flow.noticeKey ?? FX_KEYS.createUnusable), failure: false };
    case 'value_ready':
    case 'confirm': {
      if (value === null || (value.status !== 'ok' && value.status !== 'confirm')) return { kind: 'blocked', notice: null };
      const v = value.value;
      const lines: FxText[] = [];
      if (input.previousManualRate !== null) {
        lines.push(fxText(FX_KEYS.switchToAutoConfirm, { local: input.local, rate: input.previousManualRate, home: input.home }));
      } else {
        lines.push(fxText(FX_KEYS.switchToAutoConfirmNoPrevious));
      }
      lines.push(fxText(FX_KEYS.switchToAutoValue, { local: v.local, rate: v.rate, home: v.home, date: v.date }));
      // 目安から外れる・急変の値は、見せて確かめてから使う（初めての取得の値は必ず利用者に見せてから使う：§4-7-6）
      if (flow.phase === 'confirm' && flow.noticeKey !== null) lines.push(fxText(flow.noticeKey));
      return { kind: 'confirm', value: v, lines };
    }
  }
}

/** 取得の失敗の種類（手動の取得が終わった時、作成の流れの `fetch` に写す）。`failed`・`error` と、値が1つも無い時は `failed` */
export function fetchStatusAfterRun(status: 'fetched' | 'skipped' | 'failed' | 'error', hasSnapshot: boolean): 'value' | 'failed' {
  if (status === 'failed' || status === 'error') return 'failed';
  return hasSnapshot ? 'value' : 'failed';
}

/* ───────────── 出所の行（rate-setup の自動の旅行） ───────────── */

export type FxProvenanceLines = {
  view: FxProvenanceView;
  /** 順に出す文（出所の行・古さ・参考値の注意・出所の帰属） */
  lines: FxText[];
  /** 「古いことを承知で使う」を出すか（7日超を確かめていない時） */
  showStaleUse: boolean;
  /** 「手動に切り替える」を出すか（手入力は無料の機能。自動の旅行ならいつでも出す） */
  showSwitchToManual: boolean;
};

/**
 * 自動の旅行（または国内・手動）の出所の行。`resolved` は画面が描画ごとに1回呼んだ物（INV-12）。**自動のときだけ文を出す**（手動・国内は今までの画面のまま：空）。
 * `{date}` は `YYYY-MM-DD` のまま差し込む（端末の地域に依らず曖昧にならない）
 */
export function describeProvenanceLines(
  resolved: Pick<ResolvedTripRate, 'mode' | 'provenance' | 'staleness' | 'manualEnteredWhileAuto' | 'rate'>,
  ctx: { now: Date; staleConfirmed: boolean; lastFailure: { error: FxFetchError; at: string } | null },
): FxProvenanceLines {
  const view = describeProvenance(resolved, ctx);
  if (view.kind !== 'auto') return { view, lines: [], showStaleUse: false, showSwitchToManual: false };
  const lines: FxText[] = [];
  if (view.date !== null && view.providerKey !== null) lines.push(fxText(view.rowKey, { date: view.date }, { provider: view.providerKey }));
  else lines.push(fxText(view.rowKey));
  if (view.stateKey !== null) lines.push(fxText(view.stateKey));
  if (view.noticeKey !== null) {
    lines.push(view.daysAgo !== null ? fxText(view.noticeKey, { count: view.daysAgo }) : fxText(view.noticeKey));
  }
  if (view.referenceNoticeKey !== null) lines.push(fxText(view.referenceNoticeKey));
  lines.push(fxText(FX_KEYS.noticeUsage));
  if (view.providerKey === FX_KEYS.providerFrankfurter) lines.push(fxText(FX_KEYS.attributionFrankfurter));
  if (view.providerKey === FX_KEYS.providerEcb) lines.push(fxText(FX_KEYS.attributionEcb));
  return { view, lines, showStaleUse: view.actions.confirmStale, showSwitchToManual: view.actions.switchToManual };
}

/* ───────────── 自動の旅行の編集（trip-edit） ───────────── */

export type FxTripEditPlan = {
  /** 自動の旅行として扱うか（入口が出せる環境で、`rate_mode` が自動） */
  auto: boolean;
  /** レートの入力欄を出さず、自動の値の1行と「レートの設定へ」を出す */
  showAutoSummary: boolean;
  summary: FxText | null;
  /** 「レートの設定へ」は使用中の旅行だけ（rate-setup は使用中の旅行の画面） */
  toRateSetup: FxText | null;
};

export function describeTripEditAuto(input: { enabled: boolean; trip: FxTripScreenTrip; isActive: boolean }): FxTripEditPlan {
  const auto = input.enabled && isAutoTrip(input.trip);
  if (!auto) return { auto: false, showAutoSummary: false, summary: null, toRateSetup: null };
  const home = normalizeHomeCurrency(input.trip.target_currency);
  return {
    auto: true,
    showAutoSummary: true,
    summary: fxText(FX_KEYS.editAutoSummary, { local: input.trip.base_currency, home }),
    toRateSetup: input.isActive ? fxText(FX_KEYS.editToRateSetup) : null,
  };
}

/** 画面が出しうる為替の辞書キー（W-10b。辞書の13言語へ入れる対象・試験が表と突き合わせる） */
export const FX_TRIP_SCREEN_KEYS: readonly string[] = [
  FX_KEYS.noticeReference,
  FX_KEYS.noticeUsage,
  FX_KEYS.attributionFrankfurter,
  FX_KEYS.attributionEcb,
  FX_KEYS.provenanceAuto,
  FX_KEYS.provenanceAutoMissing,
  FX_KEYS.providerFrankfurter,
  FX_KEYS.providerEcb,
  FX_KEYS.providerMock,
  FX_KEYS.providerUnknown,
  FX_KEYS.stateFresh,
  FX_KEYS.stateStale,
  FX_KEYS.stateNeedsConfirmation,
  FX_KEYS.stateUnavailable,
  FX_KEYS.noticeStale,
  FX_KEYS.noticeNeedsConfirmation,
  FX_KEYS.noticeUnavailable,
  FX_KEYS.noticeFutureFetched,
  FX_KEYS.staleUse,
  FX_KEYS.confirmSurge,
  FX_KEYS.confirmImplausible,
  FX_KEYS.confirmUseNew,
  FX_KEYS.confirmKeep,
  FX_KEYS.confirmDismiss,
  FX_KEYS.confirmManual,
  FX_KEYS.confirmDone,
  FX_KEYS.confirmChanged,
  FX_KEYS.confirmNotAllowed,
  FX_KEYS.confirmInvalid,
  FX_KEYS.confirmUnusable,
  FX_KEYS.confirmWriteError,
  FX_KEYS.switchToAutoConfirm,
  FX_KEYS.switchToAutoButton,
  FX_KEYS.switchToAutoConfirmNoPrevious,
  FX_KEYS.switchToAutoValue,
  FX_KEYS.switchNeedsConsent,
  FX_KEYS.switchToManualButton,
  FX_KEYS.mixedTitle,
  FX_KEYS.mixedBackToAuto,
  FX_KEYS.mixedKeepManual,
  FX_KEYS.editAutoSummary,
  FX_KEYS.editToRateSetup,
  FX_KEYS.editLocalChangeConfirm,
  FX_KEYS.editLocalChangeRefetch,
  FX_KEYS.editToDomestic,
  FX_KEYS.editNotFound,
  FX_KEYS.editRateLocked,
  FX_KEYS.editNotApplied,
  FX_KEYS.editInvalidAutoRate,
  FX_KEYS.editBrokenValue,
  FX_KEYS.createConfirmFirst,
  FX_KEYS.createFailed,
  FX_KEYS.createNoPair,
  FX_KEYS.createUnusable,
];
