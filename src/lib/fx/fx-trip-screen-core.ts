/**
 * 旅行の画面（`trip-edit.tsx`・`rate-setup.tsx`）の為替の入口の純粋関数（W-10b・設計書 §4-14 (13)）。
 * `fx-screen-core`（状態 → 文のキー・ボタン）の上に、画面の流れ（「自動にする」の準備・確認の文・出所の行・自動の旅行の保存）を決める。
 * react-native・expo・DB・kv・辞書を import しない（node のテストが直接呼ぶ）。**数値（候補値）をここに書かない**。
 *
 * - 文は `FxText`（辞書のキー・差し込む生の値・差し込む前に訳すキー）。日本語の文を置かない
 * - **今の利用者に見える物を変えない**：入口を出してよいのは `enabled`（`FxActions.canShowFxUi()`＝この環境で取得を使える・出所が設定されている・Pro 以上）の時だけ。
 *   偽の間は、ここの関数は何も返さない（画面は `ed9b431` と同じ）
 * - 同意が無い時の「自動にする」は**押せない（理由の文つき）**。理由の文からは同意の画面（`/fx-consent`・W-10c）へ進める。旅行の画面は同意を書かない（`saveConsent` は同意の画面の「同意する」だけ）
 */
import { FX_STALENESS, FX_TIME } from '../../config/fx';
import { normalizeHomeCurrency } from '../../utils/home-currency-core';
import { formatRateNumber } from '../../utils/money-core';
import type { AutoRateValue } from './fx-snapshot-core';
import {
  describeProvenance,
  describeRefetch,
  describeSwitchToAuto,
  FX_KEYS,
  isAutoTrip,
  type FxConfirmView,
  type FxConsentState,
  type FxCreateFlowView,
  type FxCreateValue,
  type FxDevice,
  type FxProvenanceView,
  type FxRefetchView,
  type FxResultView,
  type FxSnapshotInfo,
  type FxSwitchToAutoView,
} from './fx-screen-core';
import { isoInstantToMs, rateDateAgeDays } from './fx-staleness-core';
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
  /** 押せない理由（同意が無い間）。無い時は null */
  reason: FxText | null;
  needsConsent: boolean;
  /** 同意の画面へ進む入口の文（同意が無い間だけ。押すと同意の画面〈`/fx-consent`〉へ：W-10c・行き止まりを無くす）。無い時は null */
  consentLink: FxText | null;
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
  const hidden: FxSwitchEntry = { shown: false, enabled: false, label, reason: null, needsConsent: false, consentLink: null, view: HIDDEN_VIEW };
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
    consentLink: view.needsConsent ? fxText(FX_KEYS.consentOpen) : null,
    view,
  };
}

/**
 * 自動の値のレートを、画面の文へ差し込む前に**表示用に丸めた数**にする（W-10b2・小-1・小-2。設計書 §4-2-3「自動の値の表示」と同じ規則＝`formatRateNumber`：
 * 100以上は小数2桁・1以上100未満は小数4桁・1未満は有効数字4桁）。桁区切りは入れない（欄の初期値・`fxTextToString` の `localizeNumberText` に渡す数のため）。
 * **書き込む値（`AutoRateValue`・保存する `manual_rate`）には使わない**＝表示と提案の欄だけ。丸めた結果が使えない数（極端なレート）の時は元の数のまま
 */
export function roundRateForDisplay(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return rate;
  const shown = Number(formatRateNumber(rate, { decimal: '.', grouping: '' }));
  return Number.isFinite(shown) && shown > 0 ? shown : rate;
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
  /** 取得に失敗して、保存済みの古い（8〜13日前）値で確認を出す時の、その値の古さ（日）。あれば確認の文に古さの1行を足す（W-10c・小-3）。省略・null は足さない */
  staleDays?: number | null;
}): FxSwitchPrepared {
  const { flow, value } = input;
  switch (flow.phase) {
    // 開いた後に同意が無くなった・押した時点で同意が無い：何も起きないように見せず、理由の文を出す（W-10b2・小-4。同意を取る道は同意の画面：W-10c）
    case 'need_consent':
      return { kind: 'blocked', notice: fxText(FX_KEYS.switchNeedsConsent) };
    case 'manual_only':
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
      // 取得したレートは表示用に丸める（利用者が入れた前のレートは入れた桁のまま）。旅行へ渡す値 `v` は丸めない
      lines.push(fxText(FX_KEYS.switchToAutoValue, { local: v.local, rate: roundRateForDisplay(v.rate), home: v.home, date: v.date }));
      // 取り直せなかった古い値で確認を出す時は、その古さを1行で言う（確認の文だけでは、取得できたばかりの値に見える：W-10c・小-3）
      if (typeof input.staleDays === 'number' && Number.isFinite(input.staleDays) && input.staleDays >= 0) {
        lines.push(fxText(FX_KEYS.switchToAutoStale, { count: input.staleDays }));
      }
      // 目安から外れる・急変の値は、見せて確かめてから使う（初めての取得の値は必ず利用者に見せてから使う：§4-7-6）
      if (flow.phase === 'confirm' && flow.noticeKey !== null) lines.push(fxText(flow.noticeKey));
      return { kind: 'confirm', value: v, lines };
    }
  }
}

/**
 * 「自動にする」で、手動の取得（通信は1回）が要るか（W-10b2・中-3）：保存済みの値が**無い**・**古すぎる**（14日超）・**古いことの確認が要る**（8〜13日前＝`needs_confirmation`）時。
 * 1〜7日前（`stale`）・最新の値は取得しない（通信しない）。8〜13日前の値のまま自動へ切り替えると、切り替えた後の行は「古いことを承知で使う」を押すまで使えるレートが無い
 * （手動の値は使われなくなる）ので、切り替える前に1回取り直す。**AI の決め**（設計 §4-14 (13) の 7・Human が変えられる）
 */
export function needsFetchForSwitch(value: FxCreateValue | null): boolean {
  if (value === null || value.status === 'unusable') return true;
  return (value.status === 'ok' || value.status === 'confirm') && value.staleness === 'needs_confirmation';
}

/** 手動の取得が失敗した時に、取得の前の保存済みの値（8〜13日前）で確認を出すか：取得の前に使える値があった時（今までの動き＝取得しなかった時と同じ） */
export function keepsStoredValueOnFetchFailure(before: FxCreateValue | null): boolean {
  return before !== null && (before.status === 'ok' || before.status === 'confirm');
}

/**
 * 保存済みの値の古さ（日）：取得日時とレート日付の**古い方**（出所の行の「◯日前」と同じ決め方＝`describeProvenanceLines` の `noticeDays`）。
 * 取り直せなかった古い値の確認（W-10c・小-3）の1行に使う。値が無い・使えない値・読めない日時は null
 */
export function staleDaysOfValue(value: FxCreateValue | null, now: Date): number | null {
  if (value === null || (value.status !== 'ok' && value.status !== 'confirm')) return null;
  const fetched = isoInstantToMs(value.value.fetchedAt);
  if (fetched === null || !Number.isFinite(now.getTime())) return null;
  const fetchedDays = Math.max(0, Math.floor((now.getTime() - fetched) / FX_TIME.DAY_MS));
  const rateDays = rateDateAgeDays(value.value.date, now);
  return rateDays === null ? fetchedDays : Math.max(fetchedDays, rateDays);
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

function noticeDays(view: Pick<FxProvenanceView, 'daysAgo' | 'date'>, now: Date): number | null {
  const rateDateDays = rateDateAgeDays(view.date, now);
  // 取得日時が端末の今より先（時計が戻った）：取得からの日数は言えないので、レートの日付が前ならその日数
  if (view.daysAgo === null) return rateDateDays !== null && rateDateDays > 0 ? rateDateDays : null;
  return rateDateDays === null ? view.daysAgo : Math.max(view.daysAgo, rateDateDays);
}

/**
 * 自動の旅行（または国内・手動）の出所の行。`resolved` は画面が描画ごとに1回呼んだ物（INV-12）。**自動のときだけ文を出す**（手動・国内は今までの画面のまま：空）。
 * `{date}` は `YYYY-MM-DD` のまま差し込む（端末の地域に依らず曖昧にならない）
 */
export function describeProvenanceLines(
  resolved: Pick<ResolvedTripRate, 'mode' | 'provenance' | 'staleness' | 'manualEnteredWhileAuto' | 'rate'>,
  /** `canFetch: false`＝取得の入口が出せない（無料など）。使えない値の文は、手で入れる事だけを言う */
  ctx: { now: Date; staleConfirmed: boolean; canFetch?: boolean },
): FxProvenanceLines {
  const view = describeProvenance(resolved, ctx);
  if (view.kind !== 'auto') return { view, lines: [], showStaleUse: false, showSwitchToManual: false };
  const lines: FxText[] = [];
  if (view.date !== null && view.providerKey !== null) lines.push(fxText(view.rowKey, { date: view.date }, { provider: view.providerKey }));
  else lines.push(fxText(view.rowKey));
  if (view.stateKey !== null) lines.push(fxText(view.stateKey));
  if (view.noticeKey !== null) {
    // 日数は取得日時とレート日付の**古い方**（取得は1時間前でも、レート日付が6日前なら「6日前」。「0日前」と出さない：W-10b2・小-8）
    const count = noticeDays(view, ctx.now);
    const key = view.noticeKey === FX_KEYS.noticeUnavailable && ctx.canFetch === false ? FX_KEYS.noticeUnavailableManual : view.noticeKey;
    // 古さの文は日数が要る。日数が出せない時は、日数の要らない「取得日時が端末の日時より先」の文にする（「{count}」を画面に出さない）
    lines.push(count !== null ? fxText(key, { count }) : fxText(FX_KEYS.noticeFutureFetched));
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
  /** R3（自動の行に旧 Build の手入力の値）か。1行は「自動で取得します」でなく、手入力の値を使っている事を言う（W-10b2・小-7） */
  mixed: boolean;
  /** 「レートの設定へ」は使用中の旅行だけ（rate-setup は使用中の旅行の画面） */
  toRateSetup: FxText | null;
};

/** R3＝自動の行で `manual_rate` が有限で正（旧 Build が手入力の値を書いた行。設計 §4-2-3）。`manualRate` は画面が読んで渡す（INV-12） */
export function isMixedRow(trip: Pick<TripRateInput, 'rate_mode'>, manualRate: number | null | undefined): boolean {
  return isAutoTrip(trip) && typeof manualRate === 'number' && Number.isFinite(manualRate) && manualRate > 0;
}

/**
 * 自動の旅行の編集の1行（trip-edit）。`local` は**画面で選んでいる現地通貨**（選び直した時は保存済みの L でなく、選んだ通貨を出す：W-10b2・小-5）。
 * R3 は手入力の値を使っている事（`fx.mixed.title`）・選んだ通貨が基準通貨と同じ（国内になる）時は「レートは不要」（`fx.edit.toDomestic`）
 */
export function describeEditSummary(input: { local: string; home: string; mixed: boolean }): FxText {
  if (input.mixed) return fxText(FX_KEYS.mixedTitle);
  if (input.local === input.home) return fxText(FX_KEYS.editToDomestic);
  return fxText(FX_KEYS.editAutoSummary, { local: input.local, home: input.home });
}

export function describeTripEditAuto(input: { enabled: boolean; trip: FxTripScreenTrip; isActive: boolean; manualRate?: number | null }): FxTripEditPlan {
  const auto = input.enabled && isAutoTrip(input.trip);
  if (!auto) return { auto: false, showAutoSummary: false, summary: null, mixed: false, toRateSetup: null };
  const home = normalizeHomeCurrency(input.trip.target_currency);
  const mixed = isMixedRow(input.trip, input.manualRate);
  return {
    auto: true,
    showAutoSummary: true,
    summary: describeEditSummary({ local: input.trip.base_currency, home, mixed }),
    mixed,
    toRateSetup: input.isActive ? fxText(FX_KEYS.editToRateSetup) : null,
  };
}

/**
 * 自動の旅行の L を変えた後の注（W-10b2・小-6）。「保存してあるレートから入れ直します」は、**使用中の旅行**（か、この保存で使用中にする旅行）にだけ効く
 * （通信しない反映は使用中の旅行にだけ書く）。使用中でない旅行は、使用中にした後に入れ直す事を言う。国内になる変更の文は変えない
 */
export function describeLocalChangeNotice(noticeKey: string | null, willBeActive: boolean): FxText | null {
  if (noticeKey === null) return null;
  if (noticeKey === FX_KEYS.editLocalChangeRefetch && !willBeActive) return fxText(FX_KEYS.editLocalChangeLater);
  return fxText(noticeKey);
}

/** 確認（急変・目安から外れる値）の文。レートは表示用に丸める（W-10b2・小-1）。旅行へ書く値は `decideConfirm` が持つ元の値 */
export function describeConfirmSentence(view: Pick<FxConfirmView, 'sentenceKey' | 'values'>): FxText {
  return fxText(view.sentenceKey, { local: view.values.local, rate: roundRateForDisplay(view.values.next), home: view.values.home });
}

/* ───────────── 再取得（rate-setup の自動の旅行・W-10b2 中-5） ───────────── */

export type FxRefetchEntry = {
  shown: boolean;
  /** 通信するボタンを押せるか（`describeRefetch` の `fetchEnabled`＝`shouldFetch('manual')` と同じ判断） */
  enabled: boolean;
  label: FxText | null;
  /** ボタンの下の1行（間隔の内側・同意が無い間の理由） */
  hint: FxText | null;
  /** 同意の画面へ進む入口の文（同意が無い間〈`ask_consent`〉だけ。W-10c）。無い時は null */
  consentLink: FxText | null;
  kind: FxRefetchView['kind'] | 'hidden_trip';
};

/**
 * 間隔の内側の1行（W-10c・小-2）：次に押せる時刻が分かる時は「{time}以降に再取得できます」（時刻は `describeRefetch` の `nextPressableAt`＝サービスの `shouldFetch` と同じ間隔）。
 * 分からない時（`nextPressableAt` が null）は時刻なしの文（`fx.refetch.waitGeneric`）。時刻は ISO のまま渡し、画面が端末の書き方にする（`fxTextToString` の `time`）
 */
export function describeRefetchWaitText(nextPressableAt: string | null): FxText {
  return nextPressableAt === null ? fxText(FX_KEYS.refetchWaitGeneric) : fxText(FX_KEYS.refetchWait, { time: nextPressableAt });
}

/**
 * 自動の旅行の「再取得」の入口。**入口が出せる・読み終えた・自動の旅行（アーカイブでない）時だけ**出す。通信は押した時の1回（`useFx().refresh('manual')`）だけで、
 * 押せるかは `describeRefetch`（サービスの `shouldFetch` と同じ判断）で決める。同意が無い間は押せない（理由つき。同意の画面へ進める：W-10c）
 */
export function describeRefetchEntry(input: {
  enabled: boolean;
  loaded: boolean;
  busy: boolean;
  trip: FxTripScreenTrip | null;
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  snapshot: FxSnapshotInfo | null;
  lastAttemptAt: string | null;
  now: Date;
}): FxRefetchEntry {
  const hidden: FxRefetchEntry = { shown: false, enabled: false, label: null, hint: null, consentLink: null, kind: 'hidden_trip' };
  const { trip } = input;
  if (!input.enabled || !input.loaded || trip === null || !isAutoTrip(trip) || (trip.archived_at ?? null) !== null) return hidden;
  const view = describeRefetch({
    plan: input.plan,
    consent: input.consent,
    device: input.device,
    fetching: input.busy,
    snapshot: input.snapshot,
    state: { lastAttemptAt: input.lastAttemptAt },
    now: input.now,
  });
  switch (view.kind) {
    case 'ready':
      return { shown: true, enabled: view.fetchEnabled, label: fxText(FX_KEYS.refetchButton), hint: null, consentLink: null, kind: 'ready' };
    case 'fetching':
      return { shown: true, enabled: false, label: fxText(FX_KEYS.refetchFetching), hint: null, consentLink: null, kind: 'fetching' };
    case 'wait':
      return { shown: true, enabled: false, label: fxText(FX_KEYS.refetchButton), hint: describeRefetchWaitText(view.nextPressableAt), consentLink: null, kind: 'wait' };
    case 'ask_consent':
      return { shown: true, enabled: false, label: fxText(FX_KEYS.refetchButton), hint: fxText(FX_KEYS.switchNeedsConsent), consentLink: fxText(FX_KEYS.consentOpen), kind: 'ask_consent' };
    case 'free':
    case 'hidden':
      return { ...hidden, kind: view.kind };
  }
}

/**
 * 返ってきた値が古い時の、その取得日時（知らせの文に出す。H-X87）。古さの区切りは既にある `FX_STALENESS.staleAfterMs`。古くない・読めない時は null。
 * **知らせの文だけに使う**（旅行へ書く値と条件〈`fx-apply-core`〉は変えない）
 */
export function oldFetchedAt(result: { status: string; snapshot?: { fetchedAt: string }; stored?: { snapshot: { fetchedAt: string } } }, now: Date): string | null {
  const fetchedAt = result.status === 'fetched' ? result.snapshot?.fetchedAt : result.stored?.snapshot.fetchedAt;
  if (fetchedAt === undefined) return null;
  return now.getTime() - Date.parse(fetchedAt) > FX_STALENESS.staleAfterMs ? fetchedAt : null;
}

/**
 * 再取得の結果の文（`readRefreshResult('manual', …)` の読みから）。確認が要る時は文を出さない（確認のカードが出る）。
 * 同意が無かった時は「同意が要る」・間隔の内側で通信しなかった時は「{time}以降に再取得できます」（`nextPressableAt` が無ければ時刻なしの文）。
 * 失敗は「保存できませんでした」の題で出す（`failure`）。**取得できたが旅行へ反映できなかった時は、題（保存できませんでした）と別の本文**（`fx.result.applyFailed`：W-10c・小-7）
 */
export function describeRefetchNotice(
  result: Pick<FxResultView, 'outcome' | 'askConsent' | 'noticeKey'>,
  nextPressableAt: string | null = null,
  /** 反映した値が古い時の、その取得日時（`oldFetchedAt`）。「更新しました」の代わりに、いつの値かを出す */
  oldAt: string | null = null,
): { notice: FxText | null; failure: boolean } {
  switch (result.outcome) {
    case 'updated':
    case 'restored':
      if (oldAt !== null) return { notice: fxText(FX_KEYS.resultAppliedOld, { time: oldAt }), failure: false };
      return { notice: fxText(FX_KEYS.resultUpdated), failure: false };
    case 'no_update':
    case 'interrupted':
      return { notice: fxText(FX_KEYS.resultNoUpdate), failure: false };
    case 'apply_failed':
      return { notice: fxText(FX_KEYS.resultApplyFailed), failure: true };
    case 'fetch_failed':
      return { notice: fxText(FX_KEYS.createFailed), failure: true };
    case 'not_run':
      if (result.askConsent) return { notice: fxText(FX_KEYS.switchNeedsConsent), failure: false };
      if (result.noticeKey === FX_KEYS.resultNotRunRetry) return { notice: describeRefetchWaitText(nextPressableAt), failure: false };
      return { notice: null, failure: false };
    case 'confirm':
    case 'silent':
      return { notice: null, failure: false };
  }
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
  FX_KEYS.noticeUnavailableManual,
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
  FX_KEYS.editLocalChangeLater,
  FX_KEYS.editLocalNotApplied,
  FX_KEYS.editToDomestic,
  FX_KEYS.editNotFound,
  FX_KEYS.editRateLocked,
  FX_KEYS.editNotApplied,
  FX_KEYS.editRateNotApplied,
  FX_KEYS.editInvalidAutoRate,
  FX_KEYS.editBrokenValue,
  FX_KEYS.createConfirmFirst,
  FX_KEYS.createFailed,
  FX_KEYS.createNoPair,
  FX_KEYS.createUnusable,
  // W-10b2：自動の旅行の「再取得」（rate-setup）
  FX_KEYS.refetchButton,
  FX_KEYS.refetchFetching,
  FX_KEYS.refetchWait,
  FX_KEYS.resultUpdated,
  FX_KEYS.resultAppliedOld,
  FX_KEYS.resultNoUpdate,
  // W-10c：検品の小の直し（`{time}` つきの再取得の間隔・反映できなかった時の本文・取り直せなかった古い値の1行）と、同意の画面への入口
  FX_KEYS.refetchWaitGeneric,
  FX_KEYS.resultApplyFailed,
  FX_KEYS.switchToAutoStale,
  FX_KEYS.consentOpen,
  // GX-14：旅行の作成画面の「参考レートを取得」（§4-4）
  FX_KEYS.createFetch,
  FX_KEYS.createFetching,
  FX_KEYS.createUseValue,
  FX_KEYS.createEnterManually,
  FX_KEYS.createBecameOld,
  FX_KEYS.createOldUnused,
];
