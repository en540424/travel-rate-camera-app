/**
 * 為替の画面の状態の純粋関数（W-10a・設計書 §4-4・§4-5・§4-8・§4-10・§4-2-3「自動の旅行の編集の画面」）：
 * 「状態 → 表示する文の辞書キー・差し込む値・押せるボタン」。react-native・expo・DB・kv・辞書を import しない（画面は W-10b・W-10c が作った）。
 *
 * - **辞書キーは定数の表 `FX_KEYS`（`string`）で持つ**。辞書への追加（13言語）と `MessageKey` への結びつけは W-10b・W-10c で済んでいる。ここに日本語の文は置かない
 *   （キーの案と日本語の文の案は設計書 §4-10 の追補）
 * - **日付・出所の名前・レートの数値は生の値で返す**（画面が `@/utils/format` と辞書で整える）。出所の名前は中継の文字列ではなく**辞書のキー**を返す
 * - 押せるボタンは `enabled`（真偽）で返す。**取得のボタン（`fetchEnabled`）が真になるのは、Pro 以上・同意あり・Web の本番でない・取得中でない・間隔を過ぎた時だけ**
 * - 失敗の文は、手動の契機（`manual`・`create`）の結果にだけ付く。**自動の契機（`launch`・`foreground`）と、通信しない反映（`stored`）の失敗は知らせない**
 *   （黙って記録＝`fx_state_v1`。出所の行に「前回の値」を出すだけ）
 */
import { FX_CONSENT_VERSION, FX_DISPLAY, FX_SCHEDULE, FX_STALENESS, FX_TIME } from '../../config/fx';
import type { CurrencyCode } from '../../constants/currencies';
import { isTierAtLeast, type PlanTier } from '../plan-tier-core';
import { isImplausible, guideRateFor } from './fx-apply-core';
import type { FxConfirmOutcome } from './fx-actions-core';
import type { FxRunResult, FxRefreshTrigger, FxTripUpdate } from './fx-run-types';
import { shouldFetch, type FxFetchError } from './fx-schedule-core';
import { isoInstantToMs, fxStaleness, type FxStaleness } from './fx-staleness-core';
import { decideTripAutoUpdate, isAllowedSnapshot, pairFromSnapshot, type AutoRateValue, type FxProvider, type FxSnapshot } from './fx-snapshot-core';
import type { FxConsentStatus, FxStoredState, TripUpdateFailure } from './fx-storage-core';
import { rateModeOf, resolveTripRate, type ResolvedTripRate, type TripRateInput } from './trip-rate-core';

/* ───────────── 辞書キー（定数の表。値は W-10b・W-10c が辞書へ入れた） ───────────── */

export const FX_KEYS = {
  // 注意の文・帰属（設計書 §4-10）
  noticeReference: 'fx.notice.reference',
  noticeUsage: 'fx.notice.usage',
  attributionFrankfurter: 'fx.attribution.frankfurter',
  attributionEcb: 'fx.attribution.ecb',
  // 出所の行
  provenanceManual: 'fx.provenance.manual',
  provenanceDomestic: 'fx.provenance.domestic',
  provenanceAuto: 'fx.provenance.auto',
  provenanceAutoMissing: 'fx.provenance.autoMissing',
  provenancePreviousValue: 'fx.provenance.previousValue',
  providerFrankfurter: 'fx.provider.frankfurter',
  providerEcb: 'fx.provider.ecb',
  providerMock: 'fx.provider.mock',
  providerUnknown: 'fx.provider.unknown',
  stateFresh: 'fx.state.fresh',
  stateStale: 'fx.state.stale',
  stateNeedsConfirmation: 'fx.state.needsConfirmation',
  stateUnavailable: 'fx.state.unavailable',
  // 古さの注意（◯日前）
  noticeStale: 'fx.staleNotice.stale',
  noticeNeedsConfirmation: 'fx.staleNotice.needsConfirmation',
  noticeUnavailable: 'fx.staleNotice.unavailable',
  noticeUnavailableManual: 'fx.staleNotice.unavailableManual',
  /** 取得日時が端末の今より先（時計のずれ）。「0日前」と見せない（W-10a2・小-8。辞書の文は W-10b で13言語へ入れた） */
  noticeFutureFetched: 'fx.staleNotice.futureFetched',
  staleUse: 'fx.staleNotice.use',
  // 同意
  consentTitle: 'fx.consent.title',
  consentBody: 'fx.consent.body',
  consentUpdated: 'fx.consent.updated',
  consentAccept: 'fx.consent.accept',
  consentDecline: 'fx.consent.decline',
  consentPeriodic: 'fx.consent.periodic',
  /** 定期更新を明示的に選ばせる形（再同意・取り消しの後の再同意・「定期更新を設定する」）の、選びの案内と2つの選び（Human の決定 2026-12-05。文は AI の下訳＝母語の確認は H-X08） */
  consentPeriodicPick: 'fx.consent.periodicPick',
  consentPeriodicUse: 'fx.consent.periodicUse',
  consentPeriodicSkip: 'fx.consent.periodicSkip',
  consentPeriodicTitle: 'fx.consent.periodicTitle',
  consentPeriodicBody: 'fx.consent.periodicBody',
  consentSaveFailed: 'fx.consent.saveFailed',
  consentRevokeFailed: 'fx.consent.revokeFailed',
  consentPeriodicSaveFailed: 'fx.consent.periodicSaveFailed',
  // 設定（N09）
  settingsTitle: 'fx.settings.title',
  settingsFreeGuide: 'fx.settings.freeGuide',
  settingsAutoFetch: 'fx.settings.autoFetch',
  settingsPeriodic: 'fx.settings.periodic',
  settingsPeriodicProPlusOnly: 'fx.settings.periodicProPlusOnly',
  settingsLastFetch: 'fx.settings.lastFetch',
  settingsNextAuto: 'fx.settings.nextAuto',
  settingsProvider: 'fx.settings.provider',
  settingsStatusOk: 'fx.settings.status.ok',
  settingsStatusFailed: 'fx.settings.status.failed',
  settingsStatusNone: 'fx.settings.status.none',
  settingsPlanDropped: 'fx.settings.planDropped',
  settingsPeriodicStopped: 'fx.settings.periodicStopped',
  settingsRevoke: 'fx.settings.revoke',
  // 再取得のボタン
  refetchButton: 'fx.refetch.button',
  refetchFetching: 'fx.refetch.fetching',
  refetchWait: 'fx.refetch.wait',
  refetchAskConsent: 'fx.refetch.askConsent',
  refetchFreeGuide: 'fx.refetch.freeGuide',
  // 取得の結果（手動の契機にだけ出す）
  resultUpdated: 'fx.result.updated',
  resultAppliedOld: 'fx.result.appliedOld',
  resultStoredApplied: 'fx.result.storedApplied',
  resultNoUpdate: 'fx.result.noUpdate',
  resultInterrupted: 'fx.result.interrupted',
  resultNotApplied: 'fx.result.notApplied',
  resultNeedsConfirm: 'fx.result.needsConfirm',
  resultApplyFailed: 'fx.result.applyFailed',
  resultFetchFailed: 'fx.result.fetchFailed',
  resultNotRunRetry: 'fx.result.notRunRetry',
  resultWithinInterval: 'fx.result.withinInterval',
  resultNeedsConsent: 'fx.result.needsConsent',
  resultNeedsPlan: 'fx.result.needsPlan',
  // 確認（急変・目安から外れる・7日超）
  confirmSurge: 'fx.confirm.surge',
  confirmImplausible: 'fx.confirm.implausible',
  confirmUseNew: 'fx.confirm.useNew',
  confirmKeep: 'fx.confirm.keep',
  confirmDismiss: 'fx.confirm.dismiss',
  confirmManual: 'fx.confirm.manual',
  confirmDone: 'fx.confirm.done',
  confirmChanged: 'fx.confirm.changed',
  confirmNotAllowed: 'fx.confirm.notAllowed',
  confirmInvalid: 'fx.confirm.invalid',
  confirmUnusable: 'fx.confirm.unusable',
  confirmWriteError: 'fx.confirm.writeError',
  // 旅行への反映の失敗の記録
  tripUpdateFailed: 'fx.failure.tripUpdate',
  // 手動→自動・R3
  switchToAutoConfirm: 'fx.switch.toAutoConfirm',
  switchToManual: 'fx.switch.toManual',
  /** W-10b：旅行の画面の「自動にする」「手動に切り替える」と、その確認・理由の文（設計書 §4-14 (13)） */
  switchToAutoButton: 'fx.switch.toAutoButton',
  switchToAutoConfirmNoPrevious: 'fx.switch.toAutoConfirmNoPrevious',
  switchToAutoValue: 'fx.switch.toAutoValue',
  switchNeedsConsent: 'fx.switch.needsConsent',
  switchToManualButton: 'fx.switch.toManualButton',
  mixedTitle: 'fx.mixed.title',
  mixedBackToAuto: 'fx.mixed.backToAuto',
  mixedKeepManual: 'fx.mixed.keepManual',
  // 旅行の編集（自動の旅行）
  editAutoSummary: 'fx.edit.autoSummary',
  editToRateSetup: 'fx.edit.toRateSetup',
  editLocalChangeConfirm: 'fx.edit.localChangeConfirm',
  editLocalChangeRefetch: 'fx.edit.localChangeRefetch',
  editLocalChangeLater: 'fx.edit.localChangeLater',
  editLocalNotApplied: 'fx.edit.localNotApplied',
  editToDomestic: 'fx.edit.toDomestic',
  editNotFound: 'fx.edit.notFound',
  editRateLocked: 'fx.edit.rateLocked',
  editNotApplied: 'fx.edit.notApplied',
  editRateNotApplied: 'fx.edit.rateNotApplied',
  editInvalidAutoRate: 'fx.edit.invalidAutoRate',
  editBrokenValue: 'fx.edit.brokenValue',
  // 旅行の作成
  createFreeGuide: 'fx.create.freeGuide',
  createFetch: 'fx.create.fetch',
  createFetching: 'fx.create.fetching',
  createUseValue: 'fx.create.useValue',
  createBecameOld: 'fx.create.becameOld',
  createOldUnused: 'fx.create.oldUnused',
  createConfirmFirst: 'fx.create.confirmFirst',
  createFailed: 'fx.create.failed',
  createNoPair: 'fx.create.noPair',
  createUnusable: 'fx.create.unusable',
  createEnterManually: 'fx.create.enterManually',
  // W-10c：同意の画面・為替の設定の画面・W-10b2 の検品の小の直しで増えた文（設計書 §4-14 (14)）
  /** 同意の画面と設定の画面に出す、用途の注意（GX-14 調査 §6-2 案2・設計書 §4-10「税務・会計・投資の判断には使用しないでください」。文言の確定は Human＝HX-3） */
  noticeNoAdvice: 'fx.notice.noAdvice',
  /** 旅行の画面（rate-setup）から同意の画面へ進む入口 */
  consentOpen: 'fx.consent.open',
  /** 同意の画面を開いた時にもう同意が書かれていた（書いた同意が遅れて届いた時を含む） */
  consentAlready: 'fx.consent.already',
  /** 同意を保存できなかった後の1行（保存が遅れて効くことがある：設計書 §4-14 (12) 開示 9） */
  consentMayApplyLater: 'fx.consent.mayApplyLater',
  /**
   * 定期更新の保存してある値が無い・読めない（`null`）時の設定の1行。**「無い」と「読めない」は `readView()` では区別できない**（どちらも `null`）ので、「設定されていません」と中立に言う。
   * 値は出さず、スイッチも出さない（読めない値を書き戻さない）。Pro で同意した後に Pro+ になった人（H-2）にも出る
   */
  settingsPeriodicUnset: 'fx.settings.periodicUnset',
  /** 定期更新が未設定の時のボタン：同意の画面へ進む（選びは未選択から見せる）。押しただけでは書かない */
  settingsPeriodicSetup: 'fx.settings.periodicSetup',
  /** 同意を取り消した後に何が残るか（設計書 §4-10「同意の取り消し」） */
  settingsRevokeBody: 'fx.settings.revokeBody',
  /** 再取得の「間隔の内側」で、次に押せる時刻が分からない時の文（W-10b2 までの `fx.refetch.wait` の文。`fx.refetch.wait` は `{time}` つきに合わせた） */
  refetchWaitGeneric: 'fx.refetch.waitGeneric',
  /** 取得に失敗して、保存済みの古い（8〜13日前）値で「自動にする」の確認を出す時の、古さの1行 */
  switchToAutoStale: 'fx.switch.toAutoStale',
} as const;

/** 全キーの一覧（`string`）。試験が「返したキーが表にある」ことを確かめる。辞書へ入れる対象 */
export const FX_KEY_LIST: readonly string[] = Object.values(FX_KEYS);

/** 「失敗」として見せる文のキー。手動の契機の失敗だけが使い、`not_newer`・`trip_changed` など失敗でない結果は使わない */
export const FX_FAILURE_KEYS: readonly string[] = [
  FX_KEYS.resultApplyFailed,
  FX_KEYS.resultFetchFailed,
  FX_KEYS.settingsStatusFailed,
  FX_KEYS.consentSaveFailed,
  FX_KEYS.consentRevokeFailed,
  FX_KEYS.consentPeriodicSaveFailed,
  FX_KEYS.tripUpdateFailed,
  FX_KEYS.createFailed,
  FX_KEYS.editNotApplied,
  FX_KEYS.editInvalidAutoRate,
  FX_KEYS.editBrokenValue,
  FX_KEYS.confirmWriteError,
  FX_KEYS.confirmInvalid,
];

/* ───────────── 入力の型 ───────────── */

/** 入口の使える環境：`web_production`（Web の本番）では為替の入口を一切出さない（§4-12） */
export type FxDevice = 'native' | 'web_production' | 'web_dev';
/** 同意の状態：`old_version`＝説明の版が上がって古い同意（また取る）。`none`＝無い・取り消し・読めない */
export type FxConsentState = 'none' | 'present' | 'old_version';

export function deviceOf(os: string, isDev: boolean): FxDevice {
  if (os !== 'web') return 'native';
  return isDev === true ? 'web_dev' : 'web_production';
}

export function consentStateOf(status: FxConsentStatus): FxConsentState {
  return status === 'present' ? 'present' : status === 'outdated' ? 'old_version' : 'none';
}

export type FxSnapshotInfo = { provider: FxProvider; fetchedAt: string; receivedAt: string };

const DAY = FX_TIME.DAY_MS;

function msOf(iso: string | null | undefined): number | null {
  return isoInstantToMs(iso);
}

function daysAgo(fetchedAt: string | null | undefined, now: Date): number | null {
  const ms = msOf(fetchedAt);
  if (ms === null || !Number.isFinite(now.getTime())) return null;
  return Math.max(0, Math.floor((now.getTime() - ms) / DAY));
}

/* ───────────── 入口の可否（プラン・同意・環境） ───────────── */

export type FxAccess = {
  /** この環境で為替の入口を出してよいか（Web の本番は偽） */
  available: boolean;
  /** 取得・反映をしてよいか（Pro 以上・同意あり・環境が使える） */
  canFetch: boolean;
  /** 同意（または再同意）を取れば取得できる（Pro 以上で、同意が無い・版が古い） */
  mustAskConsent: boolean;
  /** 取得できない理由（無い時は null） */
  blocked: 'web_production' | 'free' | null;
};

export function fxAccess(plan: PlanTier, consent: FxConsentState, device: FxDevice): FxAccess {
  if (device === 'web_production') return { available: false, canFetch: false, mustAskConsent: false, blocked: 'web_production' };
  if (!isTierAtLeast(plan, 'pro')) return { available: true, canFetch: false, mustAskConsent: false, blocked: 'free' };
  const present = consent === 'present';
  return { available: true, canFetch: present, mustAskConsent: !present, blocked: null };
}

/* ───────────── a. 出所の行・古さ ───────────── */

const STATE_KEY: Record<FxStaleness, string> = {
  fresh: FX_KEYS.stateFresh,
  stale: FX_KEYS.stateStale,
  needs_confirmation: FX_KEYS.stateNeedsConfirmation,
  unavailable: FX_KEYS.stateUnavailable,
};

export function providerKeyOf(provider: FxProvider | string | null | undefined): string {
  if (provider === 'frankfurter') return FX_KEYS.providerFrankfurter;
  if (provider === 'ecb') return FX_KEYS.providerEcb;
  if (provider === 'mock') return FX_KEYS.providerMock;
  return FX_KEYS.providerUnknown;
}

export type FxProvenanceView = {
  /** `domestic`＝国内（L＝H）・`manual`＝手動（R3 を含む）・`auto`＝自動 */
  kind: 'domestic' | 'manual' | 'auto';
  rowKey: string;
  /** 行に差し込む生の値（自動で値がある時だけ入る） */
  date: string | null;
  fetchedAt: string | null;
  providerKey: string | null;
  stateKey: string | null;
  daysAgo: number | null;
  /** 取得日時が端末の今より先（`daysAgo` は null。「0日前」と見せず、別の文 `noticeFutureFetched` を出す） */
  fetchedInFuture: boolean;
  staleness: FxStaleness | null;
  /** 古さの注意の文のキー（最新・手動・国内は null） */
  noticeKey: string | null;
  /** いま使っているレートか（自動で値が使える時だけ真。14日超・確かめていない7日超は偽） */
  usable: boolean;
  /** 7日を超え、まだ確かめていない（「◯日前のレートです。使いますか」を出す） */
  needsConfirmation: boolean;
  /** 7日超を確かめて使っている */
  confirmedStale: boolean;
  /** 14日を超える・値が無い・組が違う（使えない。「再取得」「手動で入力」） */
  unavailable: boolean;
  /** 自動の失敗の後の「前回の値」の注（失敗の記録がある時だけ。生の値は `fetchedAt`） */
  previousValueKey: string | null;
  referenceNoticeKey: string | null;
  actions: {
    /** 「使う」（7日超の確認）を出す */
    confirmStale: boolean;
    /** 「手動に切り替える」（無料版でも出せる：手入力は無料の機能） */
    switchToManual: boolean;
    /** 手動で入れる道（いつもある） */
    enterManually: true;
  };
  /** R3（自動の行に旧 Build の手入力の値）。バナーは `describeMixedBanner` */
  manualEnteredWhileAuto: boolean;
};

/**
 * 出所の行。`resolveTripRate` の結果から作る（画面は描画ごとに1回呼んだ同じ `resolved` を渡す：INV-12）。
 * `lastFailure`＝自動の契機の最後の失敗（あれば「前回の値」の注を付ける。失敗の文は出さない）
 */
export function describeProvenance(
  resolved: Pick<ResolvedTripRate, 'mode' | 'provenance' | 'staleness' | 'manualEnteredWhileAuto' | 'rate'>,
  ctx: { now: Date; staleConfirmed: boolean; lastFailure?: { error: FxFetchError; at: string } | null },
): FxProvenanceView {
  const base = {
    date: null,
    fetchedAt: null,
    providerKey: null,
    stateKey: null,
    daysAgo: null,
    fetchedInFuture: false,
    staleness: null,
    noticeKey: null,
    usable: false,
    needsConfirmation: false,
    confirmedStale: false,
    unavailable: false,
    previousValueKey: null,
    referenceNoticeKey: null,
    manualEnteredWhileAuto: false,
    actions: { confirmStale: false, switchToManual: false, enterManually: true as const },
  };
  if (resolved.mode === 'domestic') return { ...base, kind: 'domestic', rowKey: FX_KEYS.provenanceDomestic };
  if (resolved.mode === 'manual') {
    return { ...base, kind: 'manual', rowKey: FX_KEYS.provenanceManual, manualEnteredWhileAuto: resolved.manualEnteredWhileAuto === true };
  }
  const staleness = resolved.staleness ?? 'unavailable';
  const p = resolved.provenance;
  const hasValue = p.source === 'auto' && p.date !== null && p.fetchedAt !== null;
  const confirmed = staleness === 'needs_confirmation' && ctx.staleConfirmed === true;
  const usable = hasValue && (staleness === 'fresh' || staleness === 'stale' || confirmed);
  const needsConfirmation = hasValue && staleness === 'needs_confirmation' && !confirmed;
  const unavailable = !hasValue || staleness === 'unavailable';
  const fetchedMs = hasValue ? msOf(p.fetchedAt) : null;
  // 端末の今より許容（`FX_DISPLAY.futureNoticeToleranceMs`・候補）を超えて先の時だけ「先」。許容の内は今までどおり古さ（0 日前）を数える
  const fetchedInFuture = fetchedMs !== null && Number.isFinite(ctx.now.getTime()) && fetchedMs > ctx.now.getTime() + FX_DISPLAY.futureNoticeToleranceMs;
  const days = hasValue && !fetchedInFuture ? daysAgo(p.fetchedAt, ctx.now) : null;
  const ageNoticeKey = !hasValue
    ? null
    : staleness === 'stale'
      ? FX_KEYS.noticeStale
      : staleness === 'needs_confirmation'
        ? confirmed
          ? FX_KEYS.noticeStale
          : FX_KEYS.noticeNeedsConfirmation
        : staleness === 'unavailable'
          ? FX_KEYS.noticeUnavailable
          : null;
  const noticeKey = ageNoticeKey ?? (fetchedInFuture ? FX_KEYS.noticeFutureFetched : null);
  return {
    ...base,
    kind: 'auto',
    rowKey: hasValue ? FX_KEYS.provenanceAuto : FX_KEYS.provenanceAutoMissing,
    date: hasValue ? p.date : null,
    fetchedAt: hasValue ? p.fetchedAt : null,
    providerKey: hasValue ? providerKeyOf(p.provider) : null,
    stateKey: hasValue ? STATE_KEY[staleness] : null,
    daysAgo: days,
    fetchedInFuture,
    staleness: hasValue ? staleness : 'unavailable',
    noticeKey,
    usable,
    needsConfirmation,
    confirmedStale: confirmed,
    unavailable,
    previousValueKey: hasValue && ctx.lastFailure != null ? FX_KEYS.provenancePreviousValue : null,
    referenceNoticeKey: FX_KEYS.noticeReference,
    actions: { confirmStale: needsConfirmation, switchToManual: true, enterManually: true },
  };
}

/** 旅行の行から出所の行を作る（`resolveTripRate` を1回呼ぶ） */
export function describeTripProvenance(
  trip: TripRateInput,
  ctx: { now: Date; staleConfirmed: boolean; lastFailure?: { error: FxFetchError; at: string } | null },
): { resolved: ResolvedTripRate; view: FxProvenanceView } {
  const resolved = resolveTripRate(trip, ctx.now, ctx.staleConfirmed === true);
  return { resolved, view: describeProvenance(resolved, ctx) };
}

/* ───────────── b. 同意 ───────────── */

export type FxConsentPrompt = {
  /** 同意の説明を出すか。**Web の本番・無料版・同意済みでは出さない**。断った時は何も保存せず、次に押した時にまた出す */
  show: boolean;
  /** 説明の版が上がっての再同意か */
  reconsent: boolean;
  /**
   * Pro+ だけが「旅行中は自動で更新する」を選べる（Pro・無料版には選びを出さない）。
   * **2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）**。初めての同意・再同意（説明の版が上がった時）・取り消しの後の再同意の全部で、
   * 画面は選び（使う・使わない）を**未選択から**始め、選ぶまで「同意する」を押せない（`describeConsentScreen`）。既定の on は無い
   * （Human の決定 2026-12-05：再同意の時に明示的に選べる。端の場合＝Pro で同意して取り消した後に Pro+ になった人・取り消しの保存を確かめていない間に初めての同意と区別できない事を残さないため、全部を明示にした）。
   * 保存してある値は、初めの選びにしない（取り消し・Pro の同意は定期更新の欄を消すので、取り消しの後の再同意では値が無い。値が在る＝同意の後に選んだ値）
   */
  periodicChoice: { shown: boolean };
  /** 出す文のキー（`show` が偽なら空） */
  keys: readonly string[];
  /** 出さない理由 */
  hiddenReason: 'web_production' | 'free' | 'already' | null;
};

export function describeConsentPrompt(plan: PlanTier, consent: FxConsentState, device: FxDevice): FxConsentPrompt {
  const none = (hiddenReason: FxConsentPrompt['hiddenReason']): FxConsentPrompt => ({
    show: false,
    reconsent: false,
    periodicChoice: { shown: false },
    keys: [],
    hiddenReason,
  });
  const access = fxAccess(plan, consent, device);
  if (access.blocked === 'web_production') return none('web_production');
  if (access.blocked === 'free') return none('free');
  if (consent === 'present') return none('already');
  const reconsent = consent === 'old_version';
  const keys = [FX_KEYS.consentTitle, ...(reconsent ? [FX_KEYS.consentUpdated] : []), FX_KEYS.consentBody, FX_KEYS.noticeReference, FX_KEYS.noticeUsage, FX_KEYS.consentAccept, FX_KEYS.consentDecline];
  const periodic = isTierAtLeast(plan, 'pro_plus');
  return {
    show: true,
    reconsent,
    periodicChoice: { shown: periodic },
    keys: periodic ? [...keys, FX_KEYS.consentPeriodic] : keys,
    hiddenReason: null,
  };
}

export type FxWriteKind = 'consent' | 'revoke' | 'periodic';

export type FxWriteView = {
  /** 出す文のキー（成功した時は null＝出さなくてよい）。失敗の文は `FX_FAILURE_KEYS` に入っている */
  noticeKey: string | null;
  failure: boolean;
  /**
   * 書いた後に、画面が見せてよい同意の状態。`given`＝同意済み（書けた時だけ）・`none`＝同意なし（取り消しが書けた時だけ）・
   * `none_until_restart`＝取り消しが**置き場へは書けていない**が、このアプリが動いている間は通信を止めている（メモリの印。`fx-storage-core`）＝実際の読みは「同意なし」。
   * 再起動すると置き場の同意が戻り得るので、画面は「取り消しを保存できませんでした」と、止まっているのはこのアプリを閉じるまでである事を見せる（W-10a3・小-16）。
   * `unchanged`＝**書けていない**ので、前の表示のまま（`readView` で読み直す）。
   * **同意を書けなかった時に「同意済み」とは見せない。取り消しを書けなかった時に、置き場へ書けた「同意なし」とも見せない**
   */
  consentAfter: 'given' | 'none' | 'none_until_restart' | 'unchanged';
};

/** 設定の書き込みの結果（`FxWriteOutcome`）を画面の状態にする。`ok: false` は「書けていない」として扱う */
export function describeWriteOutcome(kind: FxWriteKind, outcome: { ok: true } | { ok: false; reason: string }): FxWriteView {
  if (outcome.ok) return { noticeKey: null, failure: false, consentAfter: kind === 'consent' ? 'given' : kind === 'revoke' ? 'none' : 'unchanged' };
  if (outcome.reason === 'not_allowed') return { noticeKey: FX_KEYS.resultNeedsPlan, failure: false, consentAfter: 'unchanged' };
  const noticeKey = kind === 'revoke' ? FX_KEYS.consentRevokeFailed : kind === 'periodic' ? FX_KEYS.consentPeriodicSaveFailed : FX_KEYS.consentSaveFailed;
  // 取り消しが書けなかった時は、メモリの印が通信を止めている（実際の読みは同意なし）。「前の表示のまま（同意済み）」とは見せない
  return { noticeKey, failure: true, consentAfter: kind === 'revoke' ? 'none_until_restart' : 'unchanged' };
}

/** 同意を書く時の値の形（`fx_settings_v1.consent`）。版は今の説明の版・時刻は端末の今 */
export function consentRecordFor(now: Date): { version: number; acceptedAt: string } {
  return { version: FX_CONSENT_VERSION, acceptedAt: now.toISOString() };
}

/* ───────────── d. 再取得のボタン・結果の読み ───────────── */

export type FxRefetchView = {
  /** 再取得の入口（ボタン）を出すか。Web の本番では出さない */
  shown: boolean;
  /**
   * `ready`＝押せる・`fetching`＝取得中・`wait`＝間隔の内側（次に押せる時刻 `nextPressableAt`）・`ask_consent`＝同意が要る（押すと同意の説明）・
   * `free`＝無料版（取得のボタンは出さず、案内だけ）・`hidden`＝Web の本番
   */
  kind: 'ready' | 'fetching' | 'wait' | 'ask_consent' | 'free' | 'hidden';
  /** **通信するボタンを押せるか**。`ready` の時だけ真（無料版・同意なし・Web の本番・取得中・間隔の内側では偽） */
  fetchEnabled: boolean;
  /** 同意の説明を出すボタンを押せるか（`ask_consent` の時だけ真。通信はしない） */
  consentEnabled: boolean;
  /** 次に押せる時刻（ISO・`wait` の時だけ。キャッシュの1時間と最後の試みの60秒の遅い方） */
  nextPressableAt: string | null;
  labelKey: string | null;
  guideKey: string | null;
};

function nextPressableAtIso(snapshot: FxSnapshotInfo | null, state: Pick<FxStoredState, 'lastAttemptAt'> | null): string | null {
  const times: number[] = [];
  const cache = msOf(snapshot?.receivedAt);
  if (cache !== null) times.push(cache + FX_SCHEDULE.cacheMinAgeMs);
  const attempt = msOf(state?.lastAttemptAt);
  if (attempt !== null) times.push(attempt + FX_SCHEDULE.manualMinGapMs);
  if (times.length === 0) return null;
  return new Date(Math.max(...times)).toISOString();
}

export function describeRefetch(input: {
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  fetching: boolean;
  snapshot: FxSnapshotInfo | null;
  state: Pick<FxStoredState, 'lastAttemptAt'> | null;
  now: Date;
}): FxRefetchView {
  const access = fxAccess(input.plan, input.consent, input.device);
  const off = (kind: FxRefetchView['kind'], extra: Partial<FxRefetchView> = {}): FxRefetchView => ({
    shown: kind !== 'hidden',
    kind,
    fetchEnabled: false,
    consentEnabled: false,
    nextPressableAt: null,
    labelKey: null,
    guideKey: null,
    ...extra,
  });
  if (access.blocked === 'web_production') return off('hidden');
  if (access.blocked === 'free') return off('free', { guideKey: FX_KEYS.refetchFreeGuide });
  if (access.mustAskConsent) return off('ask_consent', { consentEnabled: true, labelKey: FX_KEYS.refetchAskConsent });
  if (input.fetching) return off('fetching', { labelKey: FX_KEYS.refetchFetching });
  // 通信してよいかは `shouldFetch`（サービスと同じ判定）で決める：画面の判定とサービスの判定を食い違わせない
  const ready = shouldFetch('manual', {
    tier: input.plan,
    settings: { consent: { version: FX_CONSENT_VERSION, acceptedAt: input.now.toISOString() }, periodicUpdate: false },
    state: input.state === null ? null : { lastAttemptAt: input.state.lastAttemptAt, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null },
    snapshot: input.snapshot,
    activeTripAuto: true,
    now: input.now,
  });
  if (ready) return { ...off('ready'), fetchEnabled: true, labelKey: FX_KEYS.refetchButton };
  return off('wait', { nextPressableAt: nextPressableAtIso(input.snapshot, input.state), labelKey: FX_KEYS.refetchWait });
}

/** 結果の読み：手動の契機かどうか */
export function isNotifyingTrigger(trigger: FxRefreshTrigger): boolean {
  return trigger === 'manual' || trigger === 'create';
}

export type FxResultView = {
  /**
   * `updated`＝書いた・`restored`＝保存してある値を反映した・`no_update`＝新しい値が無い（失敗でない）・`interrupted`＝書く直前に旅行が変わった（失敗でない）・
   * `confirm`＝確認が要る・`apply_failed`＝取得できたが旅行へ反映できなかった・`fetch_failed`＝取得の失敗・`not_run`＝通信しなかった・`silent`＝何も言わない
   */
  outcome: 'updated' | 'restored' | 'no_update' | 'interrupted' | 'confirm' | 'apply_failed' | 'fetch_failed' | 'not_run' | 'silent';
  /** 利用者へ知らせる文のキー（知らせない時は null）。**失敗の文（`FX_FAILURE_KEYS`）は手動の契機の失敗にだけ付く** */
  noticeKey: string | null;
  /** 失敗として見せるか（`not_newer`・`trip_changed` などは偽） */
  failure: boolean;
  /** 確認の画面へ進むか（`pendingSurge` が立った時。自動の契機〈起動・前面復帰〉は黙って記録するだけなので偽） */
  goConfirm: boolean;
  /** 同意の説明を出すか（手動の契機が同意なしで終わった時） */
  askConsent: boolean;
  /** 生の値（`failed` の理由など） */
  fetchError: FxFetchError | null;
};

const SILENT: FxResultView = { outcome: 'silent', noticeKey: null, failure: false, goConfirm: false, askConsent: false, fetchError: null };

function readTripUpdate(update: FxTripUpdate, stored: boolean): Omit<FxResultView, 'fetchError'> {
  switch (update.kind) {
    case 'applied':
      return { outcome: stored ? 'restored' : 'updated', noticeKey: stored ? FX_KEYS.resultStoredApplied : FX_KEYS.resultUpdated, failure: false, goConfirm: false, askConsent: false };
    case 'confirm':
      return { outcome: 'confirm', noticeKey: FX_KEYS.resultNeedsConfirm, failure: false, goConfirm: true, askConsent: false };
    case 'failed':
      return { outcome: 'apply_failed', noticeKey: FX_KEYS.resultApplyFailed, failure: true, goConfirm: false, askConsent: false };
    case 'skipped':
      if (update.reason === 'not_newer') return { outcome: 'no_update', noticeKey: FX_KEYS.resultNoUpdate, failure: false, goConfirm: false, askConsent: false };
      if (update.reason === 'trip_changed') return { outcome: 'interrupted', noticeKey: FX_KEYS.resultInterrupted, failure: false, goConfirm: false, askConsent: false };
      // 使用中の旅行が無い・自動でない・組が作れない・値が読めない・値が古すぎる：取得は成功しているが、旅行は変えていない（失敗ではない）
      return { outcome: 'no_update', noticeKey: FX_KEYS.resultNotApplied, failure: false, goConfirm: false, askConsent: false };
  }
}

/**
 * 契機（**画面が要求した契機**）と結果から、何を知らせるかを決める。
 * 手動の再取得が、動いている自動の取得（起動・前面復帰）の結果を受け取る場合がある（実行は1本。結果は契機を持たない）ので、
 * **知らせるかは、結果の契機ではなく画面が要求した契機で決める**：`manual`・`create` が要求した時だけ文を出す。
 * その場合の `skipped`／`not_due` は「今は取得しなかった。しばらくして押す」（`resultNotRunRetry`）。
 */
export function readRefreshResult(trigger: FxRefreshTrigger, result: FxRunResult): FxResultView {
  const notify = isNotifyingTrigger(trigger);
  const silentOr = (v: FxResultView): FxResultView =>
    notify
      ? v
      : {
          // 自動の契機・通信しない反映の失敗は知らせない（黙って記録）。確認が要る時の遷移だけは、起動・前面復帰では行わない
          ...v,
          noticeKey: null,
          failure: false,
          askConsent: false,
          goConfirm: v.goConfirm && trigger === 'stored',
        };
  switch (result.status) {
    case 'fetched': {
      const view = readTripUpdate(result.tripUpdate, false);
      return silentOr({ ...view, fetchError: null });
    }
    case 'failed':
      return silentOr({ outcome: 'fetch_failed', noticeKey: FX_KEYS.resultFetchFailed, failure: true, goConfirm: false, askConsent: false, fetchError: result.error });
    case 'error':
      return silentOr({ outcome: 'fetch_failed', noticeKey: FX_KEYS.resultFetchFailed, failure: true, goConfirm: false, askConsent: false, fetchError: null });
    case 'skipped': {
      if (result.stored !== undefined) {
        const view = readTripUpdate(result.stored.tripUpdate, true);
        return silentOr({ ...view, fetchError: null });
      }
      switch (result.reason) {
        case 'consent':
          return silentOr({ ...SILENT, outcome: 'not_run', noticeKey: FX_KEYS.resultNeedsConsent, askConsent: true });
        case 'tier':
          return silentOr({ ...SILENT, outcome: 'not_run', noticeKey: FX_KEYS.resultNeedsPlan });
        case 'not_due':
          return silentOr({ ...SILENT, outcome: 'not_run', noticeKey: trigger === 'manual' ? FX_KEYS.resultNotRunRetry : FX_KEYS.resultWithinInterval });
        // 置き場が読めなくなった（試みは記録済み）・Web の本番：失敗として出さない
        case 'storage':
        case 'platform':
          return SILENT;
      }
    }
  }
  return SILENT;
}

/* ───────────── e. 確認（急変・目安から外れる・7日超） ───────────── */

export type FxConfirmPending = Extract<FxTripUpdate, { kind: 'confirm' }>;

export type FxConfirmView = {
  /**
   * 確認を見せるか。**確認待ちの旅行 `tripId` が、今の使用中の旅行（`activeTripId`）と違う時は見せない**（別の旅行の確認を、今の旅行の画面に出さない：W-10a2・新中-E）。
   * 見せない時も値は返す（キーは表にある）が、画面は出さない
   */
  shown: boolean;
  /** 文のキー（`surge`＝急変・`implausible`＝目安から大きく外れる） */
  sentenceKey: string;
  reason: 'surge' | 'implausible';
  /** 生の値：前の値（目安での確認は null）・新しい値・目安（急変は null）・組・日付・取得日時・出所のキー */
  values: {
    previous: number | null;
    next: number;
    guide: number | null;
    local: string;
    home: string;
    date: string;
    fetchedAt: string;
    providerKey: string;
  };
  /** 確認の最中に「新しい値を使っている」と見せてはならない（常に偽。使うのは「新しい値を使う」を押して書けた後） */
  newValueInUse: false;
  buttons: {
    useNew: { labelKey: string; enabled: boolean };
    keep: { labelKey: string; enabled: boolean };
    manual: { labelKey: string; enabled: boolean };
  };
  /** 「新しい値を使う」は W-08 の `setTripAutoRate` で書く（`setActiveTripAutoRate` ではない）。`useFxActions().decideConfirm('use')` */
  writesVia: 'setTripAutoRate';
};

export function describeConfirm(
  pending: FxConfirmPending,
  ctx: { plan: PlanTier; consent: FxConsentState; device: FxDevice; now: Date; activeTripId: number | null },
): FxConfirmView {
  const access = fxAccess(ctx.plan, ctx.consent, ctx.device);
  const unusable = fxStaleness(pending.value.fetchedAt, pending.value.date, ctx.now) === 'unavailable';
  // 値が14日を超えて古いなら、使うボタンは押せない（確認してもその値は使えない）
  const useEnabled = access.canFetch && !unusable;
  const hasPrevious = pending.previousRate !== null;
  return {
    shown: ctx.activeTripId !== null && pending.tripId === ctx.activeTripId,
    sentenceKey: pending.reason === 'surge' ? FX_KEYS.confirmSurge : FX_KEYS.confirmImplausible,
    reason: pending.reason,
    values: {
      previous: pending.previousRate,
      next: pending.value.rate,
      guide: pending.reason === 'implausible' ? pending.guideRate : null,
      local: pending.value.local,
      home: pending.value.home,
      date: pending.value.date,
      fetchedAt: pending.value.fetchedAt,
      providerKey: providerKeyOf(pending.value.provider),
    },
    newValueInUse: false,
    buttons: {
      useNew: { labelKey: FX_KEYS.confirmUseNew, enabled: useEnabled },
      // 今の値が無い（目安での確認・値なしの旅行）時の「そのまま」は「あとで」の意味
      keep: { labelKey: hasPrevious ? FX_KEYS.confirmKeep : FX_KEYS.confirmDismiss, enabled: true },
      manual: { labelKey: FX_KEYS.confirmManual, enabled: true },
    },
    writesVia: 'setTripAutoRate',
  };
}

export type FxConfirmOutcomeView = {
  noticeKey: string | null;
  failure: boolean;
  closeConfirm: true;
  /**
   * 保存済みのスナップショットで組み直す（`useFx().refresh('stored')`）。**`write_error`・`changed` の時は true**：確認を閉じた後、旅行が値の無い・古い値のままなら、
   * 保存済みの値から判断し直す（確認待ちは `stored` が、必要ならまた立てる）
   */
  refreshStored: boolean;
};

/** 確認の決めの結果の文。**どの結果でも確認は閉じる**（false・投げたでも確認待ちは消えている） */
export function describeConfirmOutcome(outcome: FxConfirmOutcome): FxConfirmOutcomeView {
  if (outcome.ok) return { noticeKey: outcome.applied ? FX_KEYS.confirmDone : null, failure: false, closeConfirm: true, refreshStored: false };
  switch (outcome.reason) {
    case 'no_pending':
      return { noticeKey: null, failure: false, closeConfirm: true, refreshStored: false };
    case 'changed':
      // 旅行の組・方式・アーカイブ・値が変わっていた：失敗ではなく「確認を閉じた」。保存済みの値で組み直す
      return { noticeKey: FX_KEYS.confirmChanged, failure: false, closeConfirm: true, refreshStored: true };
    case 'not_allowed':
      return { noticeKey: FX_KEYS.confirmNotAllowed, failure: false, closeConfirm: true, refreshStored: false };
    case 'unusable':
      return { noticeKey: FX_KEYS.confirmUnusable, failure: false, closeConfirm: true, refreshStored: false };
    case 'invalid_value':
      return { noticeKey: FX_KEYS.confirmInvalid, failure: true, closeConfirm: true, refreshStored: false };
    case 'write_error':
      return { noticeKey: FX_KEYS.confirmWriteError, failure: true, closeConfirm: true, refreshStored: true };
  }
}

/** 旅行への反映の失敗の記録を出すか：**記録の `tripId` が今の使用中の自動の旅行の時だけ**（別の旅行・旅行が決まらない記録は出さない） */
export function describeTripUpdateFailure(
  failure: TripUpdateFailure | null,
  activeTrip: Pick<TripRateInput, 'id' | 'rate_mode'> | null,
): { noticeKey: string; at: string; reason: TripUpdateFailure['reason'] } | null {
  if (failure === null || activeTrip === null) return null;
  if (typeof failure.tripId !== 'number' || failure.tripId !== activeTrip.id) return null;
  if (rateModeOf(activeTrip.rate_mode) !== 'auto') return null;
  return { noticeKey: FX_KEYS.tripUpdateFailed, at: failure.at, reason: failure.reason };
}

/* ───────────── f. R3 のバナー ───────────── */

export type FxMixedBanner = {
  show: boolean;
  titleKey: string | null;
  buttons: {
    /** 「自動に戻す」（`switchTripToAuto`。手入力の値は使わなくなる）。取得できる状態でだけ押せる */
    backToAuto: { labelKey: string; enabled: boolean; confirmKey: string };
    /** 「手動のまま使う」（`switchTripToManual(今の manual_rate)`）。いつでも押せる */
    keepManual: { labelKey: string; enabled: boolean };
  } | null;
};

/**
 * R3（自動の旅行に旧 Build の手入力の値）のバナー。**出す条件：`resolveTripRate` が `manualEnteredWhileAuto`**（自動の行・国内でない・`manual_rate` が有限で >0）。
 * どちらかを押すまで毎回出す（保存は止めない）。Web の本番・無料版・同意なしでも出す（利用者が入れた値の出所を黙って隠さない）。
 * 「自動に戻す」は、取得してよい時だけ押せる（無料版・Web の本番では押せない。「手動のまま使う」は押せる）
 */
export function describeMixedBanner(
  resolved: Pick<ResolvedTripRate, 'manualEnteredWhileAuto'>,
  ctx: { plan: PlanTier; consent: FxConsentState; device: FxDevice },
): FxMixedBanner {
  if (resolved.manualEnteredWhileAuto !== true) return { show: false, titleKey: null, buttons: null };
  const access = fxAccess(ctx.plan, ctx.consent, ctx.device);
  return {
    show: true,
    titleKey: FX_KEYS.mixedTitle,
    buttons: {
      backToAuto: { labelKey: FX_KEYS.mixedBackToAuto, enabled: access.canFetch, confirmKey: FX_KEYS.switchToAutoConfirm },
      keepManual: { labelKey: FX_KEYS.mixedKeepManual, enabled: true },
    },
  };
}

export type FxSwitchToAutoView = {
  /** 「自動にする」を出すか（手動の旅行・国内でない・取得できる環境。無料版・Web の本番では出さない） */
  shown: boolean;
  /** 押せるか（同意が要る時は押すと同意の説明＝`needsConsent`） */
  enabled: boolean;
  needsConsent: boolean;
  /** 確認の文のキー（「前に入力したレート（◯◯）は使わなくなります」。INV-21：`manual_rate` は 0 になる） */
  confirmKey: string | null;
  /** 確認の文に差し込む、前に入力したレートの生の値 */
  previousManualRate: number | null;
};

/**
 * 手動→自動（§4-10「手動→自動の確認」）。`switchTripToAuto` は値（`pairValueForCreate` と同じ作り方）を渡して呼ぶ。
 * **旅行の `manual_rate` はここで読まない**（`.manual_rate` を読んでよいファイルは許可リストで固定：INV-12・W-07）。
 * 確認の文に出す「前に入力したレート」は、許可された画面（`trip-edit.tsx`・`rate-setup.tsx`）が `manualRate` として渡す
 */
export function describeSwitchToAuto(
  trip: Pick<TripRateInput, 'rate_mode'>,
  ctx: { plan: PlanTier; consent: FxConsentState; device: FxDevice; manualRate: number | null | undefined; local: string; home: string },
): FxSwitchToAutoView {
  const hidden: FxSwitchToAutoView = { shown: false, enabled: false, needsConsent: false, confirmKey: null, previousManualRate: null };
  if (isAutoTrip(trip)) return hidden;
  // 国内の旅行（L = H）は為替の値が要らない（レートは常に 1）。自動へ切り替える入口を出さない（W-10a2・小-6）
  if (ctx.local === ctx.home) return hidden;
  const access = fxAccess(ctx.plan, ctx.consent, ctx.device);
  if (!access.canFetch && !access.mustAskConsent) return hidden;
  const manual = ctx.manualRate;
  const previous = typeof manual === 'number' && Number.isFinite(manual) && manual > 0 ? manual : null;
  return { shown: true, enabled: true, needsConsent: access.mustAskConsent, confirmKey: FX_KEYS.switchToAutoConfirm, previousManualRate: previous };
}

/* ───────────── c. 設定（N09） ───────────── */

export type FxSettingsView = {
  /** 設定の節を出すか（Web の本番は出さない） */
  visible: boolean;
  mode: 'hidden' | 'free' | 'pro' | 'pro_plus';
  /** 無料版の案内（手動のみ・Pro で自動取得） */
  guideKey: string | null;
  /** 「為替レートの自動取得」。on＝同意あり。off にすると取り消し（`revokeConsent`）・on にすると同意の説明 */
  autoFetch: { shown: boolean; on: boolean; enabled: boolean; labelKey: string | null; turnsOnWith: 'consent' | null };
  /** 定期の自動更新（Pro+ だけ。同意があるときだけ切り替えられる）。Pro は説明だけ */
  periodic: { shown: boolean; on: boolean; enabled: boolean; labelKey: string | null; hintKey: string | null };
  refetch: FxRefetchView;
  /** 最終取得日時・次の自動更新の目安・最後の失敗の理由（Pro+ で同意のある時） */
  lastFetch: {
    shown: boolean;
    lastSuccessAt: string | null;
    nextAutoAttemptAt: string | null;
    providerKey: string | null;
    statusKey: string | null;
    lastError: FxFetchError | null;
  };
  /** プランが下がった時の注（§4-5。DB・kv は書かない。最後の値は古さの規則で使える） */
  planNoticeKey: string | null;
  /** 設定の「為替レートについて」に出す物：注意の文・出典（帰属） */
  noticeKeys: readonly string[];
  attributionKeys: readonly string[];
};

export function describeSettings(input: {
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  periodicUpdate: boolean;
  state: FxStoredState | null;
  snapshot: FxSnapshotInfo | null;
  fetching: boolean;
  now: Date;
}): FxSettingsView {
  const access = fxAccess(input.plan, input.consent, input.device);
  const refetch = describeRefetch({
    plan: input.plan,
    consent: input.consent,
    device: input.device,
    fetching: input.fetching,
    snapshot: input.snapshot,
    state: input.state,
    now: input.now,
  });
  if (!access.available) {
    return {
      visible: false,
      mode: 'hidden',
      guideKey: null,
      autoFetch: { shown: false, on: false, enabled: false, labelKey: null, turnsOnWith: null },
      periodic: { shown: false, on: false, enabled: false, labelKey: null, hintKey: null },
      refetch,
      lastFetch: { shown: false, lastSuccessAt: null, nextAutoAttemptAt: null, providerKey: null, statusKey: null, lastError: null },
      planNoticeKey: null,
      noticeKeys: [],
      attributionKeys: [],
    };
  }
  const isPro = isTierAtLeast(input.plan, 'pro');
  const isProPlus = isTierAtLeast(input.plan, 'pro_plus');
  const mode = isProPlus ? 'pro_plus' : isPro ? 'pro' : 'free';
  const consentOn = input.consent === 'present';
  // プランが下がった後の注：無料版で同意が残る／Pro で定期更新の設定が残る（どちらも止まっている。値は古さの規則で使い続ける）
  const planNoticeKey = !isPro && consentOn ? FX_KEYS.settingsPlanDropped : isPro && !isProPlus && input.periodicUpdate ? FX_KEYS.settingsPeriodicStopped : null;
  const state = input.state;
  const error = state?.lastError ?? null;
  const lastFetchShown = isProPlus && consentOn;
  const providerKey = lastFetchShown && input.snapshot !== null ? providerKeyOf(input.snapshot.provider) : null;
  const statusKey = !lastFetchShown
    ? null
    : error !== null && state !== null && state.consecutiveFailures > 0
      ? FX_KEYS.settingsStatusFailed
      : state?.lastSuccessAt != null
        ? FX_KEYS.settingsStatusOk
        : FX_KEYS.settingsStatusNone;
  return {
    visible: true,
    mode,
    guideKey: !isPro ? FX_KEYS.settingsFreeGuide : null,
    autoFetch: {
      shown: isPro || consentOn,
      on: consentOn,
      // 無料版は切り替えられない（同意が残っていれば、取り消し＝off にはできる）
      enabled: isPro || consentOn,
      labelKey: isPro || consentOn ? FX_KEYS.settingsAutoFetch : null,
      turnsOnWith: isPro && !consentOn ? 'consent' : null,
    },
    periodic: {
      shown: isPro,
      on: isProPlus && input.periodicUpdate,
      enabled: isProPlus && consentOn,
      labelKey: isPro ? FX_KEYS.settingsPeriodic : null,
      hintKey: isPro && !isProPlus ? FX_KEYS.settingsPeriodicProPlusOnly : null,
    },
    refetch,
    lastFetch: {
      shown: lastFetchShown,
      lastSuccessAt: lastFetchShown ? (state?.lastSuccessAt ?? null) : null,
      nextAutoAttemptAt: lastFetchShown && input.periodicUpdate ? (state?.nextAutoAttemptAt ?? null) : null,
      providerKey,
      statusKey,
      lastError: lastFetchShown ? error : null,
    },
    planNoticeKey,
    noticeKeys: [FX_KEYS.noticeReference, FX_KEYS.noticeUsage],
    attributionKeys: [FX_KEYS.attributionFrankfurter, FX_KEYS.attributionEcb],
  };
}

/* ───────────── g. 自動の旅行の編集（trip-edit.tsx・rate-setup.tsx の下ごしらえ） ───────────── */

export type FxEditFields = {
  name?: string;
  budget_jpy?: number;
  base_currency?: CurrencyCode;
  manual_rate?: number;
  started_at?: string | null;
  ended_at?: string | null;
};

/** 自動の旅行か（**`rate_mode` が 'auto'**＝R3 を含む。`resolved.mode` では判定しない：R3 は `manual` に見えても `updateTrip` が `base_currency`・`manual_rate` を拒む） */
export function isAutoTrip(trip: Pick<TripRateInput, 'rate_mode'>): boolean {
  return rateModeOf(trip.rate_mode) === 'auto';
}

export type FxTripEditRateView = {
  /** `manual_input`＝今までのレートの入力欄・`auto_summary`＝入力欄を出さず、自動の値の1行と「レートの設定へ」 */
  field: 'manual_input' | 'auto_summary';
  summaryKey: string | null;
  toRateSetupKey: string | null;
  /** 「手動に切り替える」（`rate-setup.tsx` が持つ。ここは出す印だけ） */
  canSwitchToManual: boolean;
};

export function describeTripEditRate(trip: Pick<TripRateInput, 'rate_mode'>): FxTripEditRateView {
  if (!isAutoTrip(trip)) return { field: 'manual_input', summaryKey: null, toRateSetupKey: null, canSwitchToManual: false };
  return { field: 'auto_summary', summaryKey: FX_KEYS.editAutoSummary, toRateSetupKey: FX_KEYS.editToRateSetup, canSwitchToManual: true };
}

/**
 * 保存できるか。**自動の旅行はレートの条件を外す**（名前・予算だけ）。手動は今のまま（国内ならレート不要・それ以外はレートが読めて >0）。
 * `budgetOk` は予算の入力が読める（空欄を含む）こと
 */
export function canSaveTripEdit(input: { auto: boolean; name: string; budgetOk: boolean; domestic: boolean; rateOk: boolean }): boolean {
  const named = input.name.trim() !== '';
  if (input.auto) return named && input.budgetOk;
  return named && (input.domestic || input.rateOk) && input.budgetOk;
}

/**
 * 保存で `editTrip` に送る列。**自動の旅行は `name`・`budget_jpy`・`started_at`・`ended_at` だけ**（`manual_rate`・`base_currency` を送らない・`saveRate` を呼ばない：
 * 送ると `auto_trip_rate_locked` で、名前だけの変更も保存できなくなる）。手動の旅行は今までの6列。
 */
export function buildTripEditFields(input: {
  auto: boolean;
  name: string;
  budget: number;
  currency: CurrencyCode;
  manualRate: number;
  startedAt: string | null;
  endedAt: string | null;
}): FxEditFields {
  const common: FxEditFields = { name: input.name, budget_jpy: input.budget, started_at: input.startedAt, ended_at: input.endedAt };
  if (input.auto) return common;
  return { ...common, base_currency: input.currency, manual_rate: input.manualRate };
}

export type FxLocalChangeView = {
  kind: 'to_domestic' | 'auto_erase';
  /** `changeAutoTripLocalCurrency(id, newLocal, value)` に渡す値。**常に null＝自動の値を消す**（古い L の値を新しい L に使わない）。
   *  保存してあるスナップショットがあれば、直後の `refresh('stored')` が新しい組の値を（確認の規則を通して）入れる */
  value: null;
  confirmKey: string;
  /** 変更の後に出す「再取得してください」の注（国内になる時は出さない） */
  noticeKey: string | null;
  /** 変更の後に `refresh('stored')` を呼ぶか（国内になる時は呼ばない） */
  refreshStored: boolean;
};

export function describeLocalChange(input: { newLocal: string; home: string }): FxLocalChangeView {
  if (input.newLocal === input.home) {
    return { kind: 'to_domestic', value: null, confirmKey: FX_KEYS.editLocalChangeConfirm, noticeKey: FX_KEYS.editToDomestic, refreshStored: false };
  }
  return { kind: 'auto_erase', value: null, confirmKey: FX_KEYS.editLocalChangeConfirm, noticeKey: FX_KEYS.editLocalChangeRefetch, refreshStored: true };
}

export type FxEditOutcomeInput = { ok: true } | { ok: false; reason: 'not_found' | 'auto_trip_rate_locked' | 'not_applied' | 'invalid_auto_rate' };

/**
 * 保存の結果の文。`null`（保存の関数が null を返した＝壊れた値で保存できない）は、**既存の `saveFailed` と別のキー**（`editBrokenValue`）。
 * 成功は文なし
 */
export function describeEditOutcome(outcome: FxEditOutcomeInput | null): { noticeKey: string | null; failure: boolean } {
  if (outcome === null) return { noticeKey: FX_KEYS.editBrokenValue, failure: true };
  if (outcome.ok) return { noticeKey: null, failure: false };
  switch (outcome.reason) {
    case 'not_found':
      return { noticeKey: FX_KEYS.editNotFound, failure: true };
    case 'auto_trip_rate_locked':
      return { noticeKey: FX_KEYS.editRateLocked, failure: false };
    case 'not_applied':
      return { noticeKey: FX_KEYS.editNotApplied, failure: true };
    case 'invalid_auto_rate':
      return { noticeKey: FX_KEYS.editInvalidAutoRate, failure: true };
  }
}

/** rate-setup（自動）：手動に切り替える時に入力欄の初期値へ提案する値（表示用に丸めるのは画面）。使えない値・値なしは null */
export function suggestedManualRate(resolved: Pick<ResolvedTripRate, 'mode' | 'rate'>): number | null {
  return resolved.mode === 'auto' && Number.isFinite(resolved.rate) && resolved.rate > 0 ? resolved.rate : null;
}

/* ───────────── h. 旅行の作成の流れ ───────────── */

export type FxCreateFetchStatus = 'none' | 'fetching' | 'value' | 'failed';

export type FxCreateValue =
  | { status: 'ok'; value: AutoRateValue; staleness: FxStaleness }
  /** 目安から大きく外れる：見せて「使う」と確かめてから（初めての取得の値は必ず利用者に見せてから使う：§4-7-6） */
  | { status: 'confirm'; value: AutoRateValue; guideRate: number | null; staleness: FxStaleness }
  | { status: 'no_pair' }
  | { status: 'unusable' };

/**
 * 作成の画面が取得の後に、保存してあるスナップショットから新しい旅行の値を作る。組は `pairFromSnapshot`（INV-11）。値の古さが `unavailable` なら使わない。
 * 目安から大きく外れる値は `confirm`（`isImplausible`＝取得の経路と同じ規則）。画面は `ok` でも値を見せてから「この値で作成」を押させる
 */
export function pairValueForCreate(snapshot: FxSnapshot | null, local: string, home: string, now: Date, options: { allowMock?: boolean } = {}): FxCreateValue {
  if (snapshot === null) return { status: 'no_pair' };
  // 取得の経路の `allowMock` と同じ門：模擬の値は、模擬を許す Build だけが使える（W-10a2・小-4。省略時は許さない）
  if (!isAllowedSnapshot(snapshot, options.allowMock === true)) return { status: 'no_pair' };
  const value = pairFromSnapshot(snapshot, local, home);
  if (value === null) return { status: 'no_pair' };
  const staleness = fxStaleness(value.fetchedAt, value.date, now);
  if (staleness === 'unavailable') return { status: 'unusable' };
  const guide = guideRateFor(local, home);
  // 急変の印（`suspect`）が付いた通貨は、旅行の値なしの判断（`planTripAutoApply`）と同じく確認へ回す（W-10a2・小-5）
  if (decideTripAutoUpdate(null, value, snapshot.suspect) === 'confirm') return { status: 'confirm', value, guideRate: guide, staleness };
  if (isImplausible(value.rate, guide)) return { status: 'confirm', value, guideRate: guide, staleness };
  return { status: 'ok', value, staleness };
}

export type FxCreateFlowView = {
  /**
   * `manual_only`＝手入力だけ（Web の本番・無料版〈案内つき〉）・`idle`＝取得を押せる・`need_consent`＝押すと同意の説明・`fetching`・
   * `value_ready`＝値を見せて「この値で作成」・`confirm`＝目安から外れる値の確認・`failed`・`no_pair`・`unusable`
   */
  phase: 'manual_only' | 'idle' | 'need_consent' | 'fetching' | 'value_ready' | 'confirm' | 'failed' | 'no_pair' | 'unusable';
  fetchButton: { shown: boolean; enabled: boolean; labelKey: string | null };
  useValue: { shown: boolean; enabled: boolean; labelKey: string | null };
  /** 文のキー（無料版の案内・失敗・確認など） */
  noticeKey: string | null;
  /** 「手動で入力」の道。**どの段階でも必ずある**（取得の失敗・同意の拒否・無料版でも手入力で作れる） */
  manualEntry: { available: true; labelKey: string };
};

export function describeCreateFlow(input: {
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  fetch: FxCreateFetchStatus;
  value: FxCreateValue | null;
}): FxCreateFlowView {
  const access = fxAccess(input.plan, input.consent, input.device);
  const manualEntry = { available: true as const, labelKey: FX_KEYS.createEnterManually };
  const view = (phase: FxCreateFlowView['phase'], extra: Partial<Omit<FxCreateFlowView, 'phase' | 'manualEntry'>> = {}): FxCreateFlowView => ({
    phase,
    fetchButton: { shown: false, enabled: false, labelKey: null },
    useValue: { shown: false, enabled: false, labelKey: null },
    noticeKey: null,
    manualEntry,
    ...extra,
  });
  if (access.blocked === 'web_production') return view('manual_only');
  if (access.blocked === 'free') return view('manual_only', { noticeKey: FX_KEYS.createFreeGuide });
  if (input.fetch === 'fetching') return view('fetching', { fetchButton: { shown: true, enabled: false, labelKey: FX_KEYS.createFetching } });
  const fetchButton = { shown: true, enabled: true, labelKey: FX_KEYS.createFetch };
  if (access.mustAskConsent) return view('need_consent', { fetchButton });
  if (input.fetch === 'failed') return view('failed', { fetchButton, noticeKey: FX_KEYS.createFailed });
  if (input.fetch === 'value' && input.value !== null) {
    const v = input.value;
    if (v.status === 'no_pair') return view('no_pair', { fetchButton, noticeKey: FX_KEYS.createNoPair });
    if (v.status === 'unusable') return view('unusable', { fetchButton, noticeKey: FX_KEYS.createUnusable });
    if (v.status === 'confirm') {
      return view('confirm', { fetchButton, noticeKey: FX_KEYS.createConfirmFirst, useValue: { shown: true, enabled: true, labelKey: FX_KEYS.createUseValue } });
    }
    return view('value_ready', { fetchButton, useValue: { shown: true, enabled: true, labelKey: FX_KEYS.createUseValue } });
  }
  return view('idle', { fetchButton });
}

/** 7日の境目などを画面が使う時の定数（`config/fx.ts` の値をそのまま返す。数値を core に書かない） */
export const FX_SCREEN_THRESHOLDS = {
  staleAfterMs: FX_STALENESS.staleAfterMs,
  needsConfirmationAfterMs: FX_STALENESS.needsConfirmationAfterMs,
  unavailableAfterMs: FX_STALENESS.unavailableAfterMs,
} as const;
