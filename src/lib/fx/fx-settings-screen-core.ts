/**
 * 為替の「同意の画面」と「為替の設定の画面」の純粋関数（W-10c・設計書 §4-14 (14)）。
 * `fx-screen-core`（状態 → 文のキー・ボタン）の上に、画面の見せ方（何を出すか・押せるか・書いた後の文）を決める。
 * react-native・expo・DB・kv・辞書を import しない（node のテストが直接呼ぶ）。**数値（候補値）をここに書かない**。
 *
 * - 文は `FxText`（辞書のキー・差し込む生の値・訳してから差し込むキー）。日本語の文を置かない
 * - **入口を出してよいのは `enabled`（`FxActions.canShowFxUi()`）の時だけ**。偽の間は何も出さない（画面は空・何も読まず書かず通信しない）
 * - **同意を書くのは同意の画面の「同意する」だけ**。設定の画面は、同意を「取り消す」（`revokeConsent`）と定期更新を切り替える（`setPeriodicUpdate`）だけで、
 *   同意を**書かない**（on にする操作は同意の画面へ進むだけ。読んだ設定をそのまま書き戻さない）
 * - 書き込みの結果は `describeWriteOutcome`（`ok: false` は「書けていない」）。**失敗の文の後も、同意が遅れて効くことがある**（設計書 §4-14 (12) 開示 9）ので、
 *   同意の画面は「同意されていない」と言い切らず、画面は結果に関わらず必ず読み直す（`readView`）
 * - 定期更新の保存してある値が読めない（`periodicUpdate === null`）時、設定の画面は値を出さず操作もさせない（同意の画面は既定の on を見せる）
 */
import { isTierAtLeast, type PlanTier } from '../plan-tier-core';
import {
  describeConsentPrompt,
  describeSettings,
  describeWriteOutcome,
  FX_KEYS,
  type FxConsentState,
  type FxDevice,
  type FxSettingsView,
  type FxSnapshotInfo,
  type FxWriteKind,
} from './fx-screen-core';
import type { FxStoredState } from './fx-storage-core';
import { fxText, type FxText } from './fx-trip-screen-core';

const HIDDEN_PERIODIC = { shown: false, on: false, label: null } as const;

/** 設定の書き込みの結果（`FxWriteOutcome` と同じ形。画面の hook が `fx-actions-core` を型でも取り込まないよう、ここに置く） */
export type FxSettingsWriteOutcome = { ok: true } | { ok: false; reason: string };
/** 端末の状態（`fx_state_v1` の読み。画面の hook が `fx-storage-core` を型でも取り込まないよう、ここから出す） */
export type FxScreenStoredState = FxStoredState | null;

/* ───────────── 同意の画面 ───────────── */

export type FxConsentScreenView = {
  /** 画面を出してよいか（入口が出せる・読み終えた）。偽の間は、他の欄はすべて「出さない」 */
  available: boolean;
  /** 同意の説明と「同意する」「同意しない」を出すか */
  show: boolean;
  /** もう同意がある（書いた同意が遅れて届いた時を含む）。説明は出さず、一言だけ */
  already: boolean;
  /** 説明の版が上がっての再同意か */
  reconsent: boolean;
  /** 順に出す文（題・再同意の一言・本文・参考値・使い道・使い方の限り）。`already` の時は題と「同意済みです」 */
  lines: FxText[];
  /** Pro+ だけの「旅行中は自動で更新する」。`on`＝今の選び（まだ選んでいない時は、保存してある値・無ければ既定の on） */
  periodic: { shown: boolean; on: boolean; label: FxText | null };
  accept: { label: FxText; enabled: boolean };
  decline: { label: FxText };
};

const HIDDEN_CONSENT: FxConsentScreenView = {
  available: false,
  show: false,
  already: false,
  reconsent: false,
  lines: [],
  periodic: { ...HIDDEN_PERIODIC },
  accept: { label: fxText(FX_KEYS.consentAccept), enabled: false },
  decline: { label: fxText(FX_KEYS.consentDecline) },
};

export function describeConsentScreen(input: {
  enabled: boolean;
  loaded: boolean;
  /** 書き込み中（同意を保存している間）。押せない */
  busy: boolean;
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  /** 保存してある定期更新の値。**null＝保存してある値が無い・読めない（既定の on を見せる）** */
  periodicUpdate: boolean | null;
  /** 利用者が今の画面で選んだ値。まだ選んでいない時は null */
  chosenPeriodic: boolean | null;
}): FxConsentScreenView {
  if (!input.enabled || !input.loaded) return HIDDEN_CONSENT;
  if (input.consent === 'present') {
    return { ...HIDDEN_CONSENT, available: true, already: true, lines: [fxText(FX_KEYS.consentTitle), fxText(FX_KEYS.consentAlready)] };
  }
  const prompt = describeConsentPrompt(input.plan, input.consent, input.device, input.periodicUpdate);
  if (!prompt.show) return { ...HIDDEN_CONSENT, available: true };
  const lines: FxText[] = [fxText(FX_KEYS.consentTitle)];
  if (prompt.reconsent) lines.push(fxText(FX_KEYS.consentUpdated));
  lines.push(fxText(FX_KEYS.consentBody), fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice));
  return {
    available: true,
    show: true,
    already: false,
    reconsent: prompt.reconsent,
    lines,
    periodic: {
      shown: prompt.periodicChoice.shown,
      on: input.chosenPeriodic ?? prompt.periodicChoice.defaultOn,
      label: prompt.periodicChoice.shown ? fxText(FX_KEYS.consentPeriodic) : null,
    },
    accept: { label: fxText(FX_KEYS.consentAccept), enabled: !input.busy },
    decline: { label: fxText(FX_KEYS.consentDecline) },
  };
}

/** 「同意する」に渡す選び：定期更新を選べる（Pro+ で出している）時だけ値を渡す（Pro は同意だけ書く。`saveConsent` の側でも Pro+ だけが書ける） */
export function consentSaveOptions(view: Pick<FxConsentScreenView, 'periodic'>): { periodicUpdate?: boolean } {
  return view.periodic.shown ? { periodicUpdate: view.periodic.on } : {};
}

export type FxWriteNotice = {
  /** 出す文（成功した時は空）。失敗の文の後ろに足す一言（同意が遅れて効くことがある）も含む */
  lines: FxText[];
  failure: boolean;
  /** 書けた（成功した）か */
  done: boolean;
  /** 書けなかったが、書き込みが遅れて届くことがある（同意の保存が `write_failed` の時） */
  mayApplyLater: boolean;
  consentAfter: ReturnType<typeof describeWriteOutcome>['consentAfter'];
};

/**
 * 設定の書き込み（同意・取り消し・定期更新）の結果の文。**同意が書けなかった時は、遅れて効くことがある事を一言足す**
 * （「同意を保存できませんでした」だけだと、後で同意が効いた時に利用者の理解と食い違う）。
 * 取り消しが書けなかった時（`none_until_restart`）の文は `fx.consent.revokeFailed`（「このアプリを開いている間は取得しません」を含む）
 */
export function describeSettingsWrite(kind: FxWriteKind, outcome: FxSettingsWriteOutcome): FxWriteNotice {
  const v = describeWriteOutcome(kind, outcome);
  const lines: FxText[] = v.noticeKey === null ? [] : [fxText(v.noticeKey)];
  const mayApplyLater = !outcome.ok && outcome.reason === 'write_failed' && kind === 'consent';
  if (mayApplyLater) lines.push(fxText(FX_KEYS.consentMayApplyLater));
  return { lines, failure: v.failure, done: outcome.ok, mayApplyLater, consentAfter: v.consentAfter };
}

/* ───────────── 為替の設定の画面 ───────────── */

export type FxSettingsScreenView = {
  /** 画面を出してよいか（入口が出せる・読み終えた）。偽の間は、他の欄はすべて「出さない」 */
  available: boolean;
  mode: FxSettingsView['mode'];
  /** 「為替レートを自動で取得する」。on＝同意あり。off にする＝取り消し・on にする＝同意の画面へ進む（書かない） */
  autoFetch: { shown: boolean; on: boolean; enabled: boolean; label: FxText | null; turnsOnWith: FxSettingsView['autoFetch']['turnsOnWith'] };
  /**
   * 定期更新（Pro+ で同意のある時だけスイッチ）。`control`＝`switch`（操作できる）／`none`（行の文だけ）。
   * **保存してある値が読めない時（`periodicUpdate === null`）は値を出さず（`on` は偽・スイッチなし）、操作もさせない**
   */
  periodic: { shown: boolean; control: 'switch' | 'none'; on: boolean; label: FxText | null; hint: FxText | null };
  /** 最終取得・次の自動更新・取得元・状態（Pro+ で同意のある時） */
  statusLines: FxText[];
  /** プランが変わった時の注 */
  planNotice: FxText | null;
  /** 同意がある時：取り消すと何が残るか */
  revokeBody: FxText | null;
  /** 「同意を取り消す」ボタン（同意がある時だけ。プランに依らず出す＝利用者がいつでも止められる） */
  revoke: { shown: boolean; label: FxText };
  /** 無料版の案内（入口が出せない環境では出ない。核が返しうる文として持つ） */
  guide: FxText | null;
  /** 参考値・使い道・使い方の限り */
  notices: FxText[];
  /** 出典（帰属） */
  attribution: FxText[];
};

const HIDDEN_SETTINGS: FxSettingsScreenView = {
  available: false,
  mode: 'hidden',
  autoFetch: { shown: false, on: false, enabled: false, label: null, turnsOnWith: null },
  periodic: { shown: false, control: 'none', on: false, label: null, hint: null },
  statusLines: [],
  planNotice: null,
  revokeBody: null,
  revoke: { shown: false, label: fxText(FX_KEYS.settingsRevoke) },
  guide: null,
  notices: [],
  attribution: [],
};

export function describeSettingsScreen(input: {
  enabled: boolean;
  loaded: boolean;
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  /** 保存してある定期更新の値。**null＝保存してある値が無い・読めない** */
  periodicUpdate: boolean | null;
  state: FxStoredState | null;
  snapshot: FxSnapshotInfo | null;
  now: Date;
}): FxSettingsScreenView {
  if (!input.enabled || !input.loaded) return HIDDEN_SETTINGS;
  const known = input.periodicUpdate !== null;
  const view = describeSettings({
    plan: input.plan,
    consent: input.consent,
    device: input.device,
    // 値が分からない時は「止まっている」として扱う（定期更新の注・次の自動更新の時刻を、読めない値から作らない）
    periodicUpdate: input.periodicUpdate === true,
    state: input.state,
    snapshot: input.snapshot,
    fetching: false,
    now: input.now,
  });
  if (!view.visible) return HIDDEN_SETTINGS;
  const consentOn = input.consent === 'present';
  const proPlus = isTierAtLeast(input.plan, 'pro_plus');
  const statusLines: FxText[] = [];
  if (view.lastFetch.shown) {
    if (view.lastFetch.lastSuccessAt !== null) statusLines.push(fxText(FX_KEYS.settingsLastFetch, { time: view.lastFetch.lastSuccessAt }));
    // 次の自動更新は、定期更新が on と分かっている時だけ（`describeSettings` が `periodicUpdate` が偽なら null にする）
    if (known && view.lastFetch.nextAutoAttemptAt !== null) statusLines.push(fxText(FX_KEYS.settingsNextAuto, { time: view.lastFetch.nextAutoAttemptAt }));
    if (view.lastFetch.providerKey !== null) statusLines.push(fxText(FX_KEYS.settingsProvider, undefined, { provider: view.lastFetch.providerKey }));
    if (view.lastFetch.statusKey !== null) statusLines.push(fxText(view.lastFetch.statusKey));
  }
  const switchable = view.periodic.shown && proPlus && consentOn && known;
  const periodicHint = view.periodic.hintKey !== null ? fxText(view.periodic.hintKey) : view.periodic.shown && proPlus && consentOn && !known ? fxText(FX_KEYS.settingsPeriodicUnknown) : null;
  return {
    available: true,
    mode: view.mode,
    autoFetch: {
      shown: view.autoFetch.shown,
      on: view.autoFetch.on,
      enabled: view.autoFetch.enabled,
      label: view.autoFetch.labelKey === null ? null : fxText(view.autoFetch.labelKey),
      turnsOnWith: view.autoFetch.turnsOnWith,
    },
    periodic: {
      shown: view.periodic.shown && (switchable || periodicHint !== null),
      control: switchable ? 'switch' : 'none',
      // 値が分からない時・スイッチを出さない時は「on」と見せない
      on: switchable && view.periodic.on,
      label: view.periodic.labelKey === null ? null : fxText(view.periodic.labelKey),
      hint: periodicHint,
    },
    statusLines,
    // 「定期更新を止めた」の注は、保存してある値が分かる時だけ（読めない値から作らない）
    planNotice: view.planNoticeKey === null ? null : fxText(view.planNoticeKey),
    revokeBody: consentOn ? fxText(FX_KEYS.settingsRevokeBody) : null,
    revoke: { shown: consentOn, label: fxText(FX_KEYS.settingsRevoke) },
    guide: view.guideKey === null ? null : fxText(view.guideKey),
    notices: [fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice)],
    attribution: view.attributionKeys.map((key) => fxText(key)),
  };
}

/** 画面が出しうる為替の辞書キー（W-10c。辞書の13言語へ入れる対象・試験が表と突き合わせる）。旅行の画面の分は `FX_TRIP_SCREEN_KEYS` */
export const FX_SETTINGS_SCREEN_KEYS: readonly string[] = [
  FX_KEYS.consentTitle,
  FX_KEYS.consentBody,
  FX_KEYS.consentUpdated,
  FX_KEYS.consentAccept,
  FX_KEYS.consentDecline,
  FX_KEYS.consentPeriodic,
  FX_KEYS.consentSaveFailed,
  FX_KEYS.consentRevokeFailed,
  FX_KEYS.consentPeriodicSaveFailed,
  FX_KEYS.consentAlready,
  FX_KEYS.consentMayApplyLater,
  FX_KEYS.noticeNoAdvice,
  FX_KEYS.settingsTitle,
  FX_KEYS.settingsFreeGuide,
  FX_KEYS.settingsAutoFetch,
  FX_KEYS.settingsPeriodic,
  FX_KEYS.settingsPeriodicProPlusOnly,
  FX_KEYS.settingsPeriodicUnknown,
  FX_KEYS.settingsLastFetch,
  FX_KEYS.settingsNextAuto,
  FX_KEYS.settingsProvider,
  FX_KEYS.settingsStatusOk,
  FX_KEYS.settingsStatusFailed,
  FX_KEYS.settingsStatusNone,
  FX_KEYS.settingsPlanDropped,
  FX_KEYS.settingsPeriodicStopped,
  FX_KEYS.settingsRevoke,
  FX_KEYS.settingsRevokeBody,
  FX_KEYS.resultNeedsPlan,
];
