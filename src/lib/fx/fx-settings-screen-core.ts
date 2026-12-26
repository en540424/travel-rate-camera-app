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
 * - 定期更新の保存してある値が無い・読めない（`periodicUpdate === null`。**両者は `readView()` では区別できない**）時、設定の画面は値を出さず操作もさせず、「設定されていません」と中立に言って
 *   「定期更新を設定する」（同意の画面へ進む）を出す。同意の画面（Pro+ は常に未選択の「使う」「使わない」から。2026-12-06）は、Pro+ で同意が済んでいて定期更新が未設定の時（Pro で同意した後に Pro+ になった人。H-2）は、
 *   「定期更新の設定」の形（題・説明・「キャンセル」「定期更新を設定する」。同意の画面をそのまま見せない）で選びを見せ、同意と定期更新を1回で書く（`saveConsent` はやはり `accept()` の1か所だけ。W-10c 検品・小-D）
 * - 失敗の文は、読み直した状態と食い違ったら消す（`isSettingsNoticeStale`）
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
import { nextPeriodicAttemptAtMs } from './fx-schedule-core';
import { resolveTripRate, type TripRateInput } from './trip-rate-core';
import { fxText, type FxText } from './fx-trip-screen-core';

const HIDDEN_PERIODIC = { shown: false, on: false, label: null } as const;

/** 「キャンセル」（辞書の共通のキー。同意の画面の「同意しない」の代わりに、定期更新の設定の画面で使う） */
const COMMON_CANCEL_KEY = 'common.cancel';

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
  /**
   * 同意は済んでいるが、定期更新が未設定の Pro+（Pro で同意した後に Pro+ になった人。H-2）が、定期更新を設定しに来た画面。
   * **同意の画面をそのまま見せない**（「同意しない」を押しても同意は残る）：題・説明を「定期更新の設定」に寄せ、「同意しない」の代わりに「キャンセル」、「同意する」の代わりに「定期更新を設定する」。
   * 選び（未選択から）を出し、「定期更新を設定する」で同意と定期更新を1回で書く（`accept()`。同意の日時も書き直す。再同意の一言・出典は出さない）。AI の案・Human の確認待ち（W-10c 検品・小-D）
   */
  periodicSetup: boolean;
  /** 説明の版が上がっての再同意か */
  reconsent: boolean;
  /** 順に出す文（題・再同意の一言・本文・参考値・使い道・使い方の限り）。`already` の時は題と「同意済みです」 */
  lines: FxText[];
  /** Pro+ だけの「旅行中は自動で更新する」。`on`＝今の選び（まだ選んでいない時は偽＝未選択。既定の on は無い） */
  periodic: { shown: boolean; on: boolean; label: FxText | null };
  /**
   * 定期更新を**明示的に選ばせる**形（2026-12-06：Pro+ の同意は常に明示の選び＝H-X42 §3 の同意の管理。Human の決定 2026-12-05：既定で on にしない）。`null`＝定期更新の選びを出さない（Pro・同意済み・出せない時）。
   * 非 null になるのは、**Pro+ で選びを出す時の全部**（初めての同意・説明の版が上がっての再同意・取り消しの後の再同意・「定期更新を設定する」＝同意済みで未設定）。
   * 非 null の間、`periodic.on` は選んだ値（まだ選んでいなければ偽）で、**`chosen` が偽の間は `accept.enabled` が偽**（選ぶまで先へ進めない）。画面は、スイッチの代わりに「使う」「使わない」の2つのボタンを出す。
   * AI の案（UI は実機の後で調整できる形。文は AI の下訳＝母語の確認は H-X08）
   */
  explicitPeriodic: { chosen: boolean; pick: FxText; useLabel: FxText; skipLabel: FxText } | null;
  /** 出典（Frankfurter・ECB）。説明を出す時だけ（設計書 §4-14 (14) の 1・TEST_CHECKLIST #157 ①） */
  attribution: FxText[];
  accept: { label: FxText; enabled: boolean };
  decline: { label: FxText };
};

const HIDDEN_CONSENT: FxConsentScreenView = {
  available: false,
  show: false,
  already: false,
  periodicSetup: false,
  reconsent: false,
  lines: [],
  periodic: { ...HIDDEN_PERIODIC },
  explicitPeriodic: null,
  attribution: [],
  accept: { label: fxText(FX_KEYS.consentAccept), enabled: false },
  decline: { label: fxText(FX_KEYS.consentDecline) },
};

/** 定期更新を明示的に選ばせる形の見え方。選びの案内と、2つの選び（使う・使わない）。選んだか（`chosen`）は、利用者が今の画面で選んだ値があるか */
function explicitPeriodicView(chosen: boolean | null): NonNullable<FxConsentScreenView['explicitPeriodic']> {
  return {
    chosen: chosen !== null,
    pick: fxText(FX_KEYS.consentPeriodicPick),
    useLabel: fxText(FX_KEYS.consentPeriodicUse),
    skipLabel: fxText(FX_KEYS.consentPeriodicSkip),
  };
}

export function describeConsentScreen(input: {
  enabled: boolean;
  loaded: boolean;
  /** 書き込み中（同意を保存している間）。押せない */
  busy: boolean;
  plan: PlanTier;
  consent: FxConsentState;
  device: FxDevice;
  /**
   * 保存してある定期更新の値。**null＝保存してある値が無い・読めない（両者は区別できない）**。
   * 初めの選びには使わない（2026-12-06：Pro+ の同意は常に未選択から）。「同意済みで定期更新が未設定の Pro+」（`periodicSetup`）かの判断にだけ使う
   */
  periodicUpdate: boolean | null;
  /** 利用者が今の画面で選んだ値。まだ選んでいない時は null */
  chosenPeriodic: boolean | null;
}): FxConsentScreenView {
  if (!input.enabled || !input.loaded) return HIDDEN_CONSENT;
  // 同意は済んでいるが定期更新が未設定の Pro+（H-2）：説明と選びをもう一度見せる（同意が無い時と同じ画面。再同意の一言は出さない）
  const periodicSetup = input.consent === 'present' && isTierAtLeast(input.plan, 'pro_plus') && input.periodicUpdate === null;
  if (input.consent === 'present' && !periodicSetup) {
    return { ...HIDDEN_CONSENT, available: true, already: true, lines: [fxText(FX_KEYS.consentTitle), fxText(FX_KEYS.consentAlready)] };
  }
  const prompt = describeConsentPrompt(input.plan, periodicSetup ? 'none' : input.consent, input.device);
  if (!prompt.show) return { ...HIDDEN_CONSENT, available: true };
  // 2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）。定期更新の選び（Pro+ だけ）は、初めての同意・再同意・取り消しの後の再同意・「定期更新を設定する」の全部で、
  // 未選択（使う・使わない）から始め、選ぶまで「同意する」を押せない。既定の on のスイッチは無い。Pro には選びを出さない（同意だけ）
  const explicitPeriodic = prompt.periodicChoice.shown ? explicitPeriodicView(input.chosenPeriodic) : null;
  const periodicOn = input.chosenPeriodic ?? false;
  const acceptEnabled = !input.busy && (explicitPeriodic === null || explicitPeriodic.chosen);
  // 同意は済んでいて定期更新だけが未設定の Pro+：同意の画面をそのまま見せない（「同意しない」を押しても同意は残る）。
  // 題・説明を「定期更新の設定」に寄せ、「同意しない」の代わりに「キャンセル」、「同意する」の代わりに「定期更新を設定する」（W-10c 検品・小-D。AI の案・H-2）
  if (periodicSetup) {
    return {
      available: true,
      show: true,
      already: false,
      periodicSetup: true,
      reconsent: false,
      lines: [fxText(FX_KEYS.consentPeriodicTitle), fxText(FX_KEYS.consentPeriodicBody)],
      periodic: {
        shown: prompt.periodicChoice.shown,
        on: periodicOn,
        label: prompt.periodicChoice.shown ? fxText(FX_KEYS.consentPeriodic) : null,
      },
      explicitPeriodic,
      attribution: [],
      accept: { label: fxText(FX_KEYS.settingsPeriodicSetup), enabled: acceptEnabled },
      decline: { label: fxText(COMMON_CANCEL_KEY) },
    };
  }
  const lines: FxText[] = [fxText(FX_KEYS.consentTitle)];
  if (prompt.reconsent) lines.push(fxText(FX_KEYS.consentUpdated));
  lines.push(fxText(FX_KEYS.consentBody), fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice));
  return {
    available: true,
    show: true,
    already: false,
    periodicSetup,
    reconsent: prompt.reconsent,
    lines,
    periodic: {
      shown: prompt.periodicChoice.shown,
      on: periodicOn,
      label: prompt.periodicChoice.shown ? fxText(FX_KEYS.consentPeriodic) : null,
    },
    explicitPeriodic,
    attribution: [fxText(FX_KEYS.attributionFrankfurter), fxText(FX_KEYS.attributionEcb)],
    accept: { label: fxText(FX_KEYS.consentAccept), enabled: acceptEnabled },
    decline: { label: fxText(FX_KEYS.consentDecline) },
  };
}

/**
 * 「同意する」に渡す選び：定期更新を選べる（Pro+ で出している）時だけ値を渡す（Pro は同意だけ書く。`saveConsent` の側でも Pro+ だけが書ける）。値は常に真偽（`null` を渡さない）。
 * 明示的に選ばせる形では、選ぶまで `accept.enabled` が偽なので、選んでいない値（既定の on）が書かれることは無い
 */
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
export function describeSettingsWrite(kind: FxWriteKind, outcome: FxSettingsWriteOutcome, proPlusOpen = false): FxWriteNotice {
  const v = describeWriteOutcome(kind, outcome);
  // 定期更新の `not_allowed`（Pro+ でなくなった）は、「自動取得は Pro 以上で使えます」（その人は Pro）ではなく、「定期更新は Pro+ だけ」と言う（W-10c 検品・小-8）
  // Pro+ の公開の門が閉じている間は、その文を出さない（代わりに「Pro 以上」とも言わない。質問票 74-7）
  const noticeKey = kind === 'periodic' && !outcome.ok && outcome.reason === 'not_allowed' ? (proPlusOpen ? FX_KEYS.settingsPeriodicProPlusOnly : null) : v.noticeKey;
  const lines: FxText[] = noticeKey === null ? [] : [fxText(noticeKey)];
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
   * **保存してある値が無い・読めない時（`periodicUpdate === null`）は値を出さず（`on` は偽・スイッチなし）、操作もさせない**。
   * 代わりに「設定されていません」の一言（`hint`）と「定期更新を設定する」（`setup`。同意の画面へ進む＝書かない）を出す
   */
  periodic: { shown: boolean; control: 'switch' | 'none'; on: boolean; label: FxText | null; hint: FxText | null; setup: { shown: boolean; label: FxText | null } };
  /** 最終取得・次の自動更新（これから先の時刻だけ）・取得元・状態（Pro+ で同意のある時） */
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
  periodic: { shown: false, control: 'none', on: false, label: null, hint: null, setup: { shown: false, label: null } },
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
  /** 使用中の旅行（無ければ null）。「次の自動更新」は、定期更新が実際に動く条件（使用中の旅行が自動）の時だけ出す（W-10c 検品・小-B） */
  activeTrip: TripRateInput | null;
  /** 取り消しの保存に失敗した文を出している間は true：「もう一度お試しください」に応えて、取り消しの操作をもう一度出す（W-10c 検品・小-E） */
  revokeRetry: boolean;
  /** Pro+ の入口が有効な Build か。閉じている間は「Pro+ で使えます」の一言を出さない（省いた時も出さない。質問票 74-7） */
  proPlusOpen?: boolean;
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
  // 定期更新が実際に通信するのは、使用中の旅行が自動の時だけ（`shouldFetch` の `activeTripAuto`。`resolveTripRate` が自動と言う旅行）
  const activeTripAuto = input.activeTrip !== null && resolveTripRate(input.activeTrip, input.now, false).mode === 'auto';
  const statusLines: FxText[] = [];
  if (view.lastFetch.shown) {
    if (view.lastFetch.lastSuccessAt !== null) statusLines.push(fxText(FX_KEYS.settingsLastFetch, { time: view.lastFetch.lastSuccessAt }));
    // 次の自動更新の目安：定期更新が on と分かっている時だけ。`shouldFetch` の自動の契機と同じ規則（最後の成功から12時間・失敗の後の間隔）で、**これから先の時刻だけ**出す
    // （過ぎた時刻は「次に開いた時に試す」ので出さない。失敗が無い普通の状態でも、最後の成功から数えた目安が出る）
    if (known && input.periodicUpdate === true && input.state !== null && activeTripAuto) {
      const nowMs = input.now.getTime();
      const at = nextPeriodicAttemptAtMs(input.state, nowMs);
      if (at !== null && at > nowMs) statusLines.push(fxText(FX_KEYS.settingsNextAuto, { time: new Date(at).toISOString() }));
    }
    if (view.lastFetch.providerKey !== null) statusLines.push(fxText(FX_KEYS.settingsProvider, undefined, { provider: view.lastFetch.providerKey }));
    if (view.lastFetch.statusKey !== null) statusLines.push(fxText(view.lastFetch.statusKey));
  }
  const switchable = view.periodic.shown && proPlus && consentOn && known;
  // 保存してある値が無い・読めない（両者は区別できない）Pro+：「設定されていません」と、設定へ進むボタン
  const unset = view.periodic.shown && proPlus && consentOn && !known;
  const hintKey = view.periodic.hintKey === FX_KEYS.settingsPeriodicProPlusOnly && !input.proPlusOpen ? null : view.periodic.hintKey;
  const periodicHint = hintKey !== null ? fxText(hintKey) : unset ? fxText(FX_KEYS.settingsPeriodicUnset) : null;
  return {
    available: true,
    mode: view.mode,
    autoFetch: {
      // 無料版で取り消しの保存に失敗した（同意は none と読まれる）間も、取り消しのボタンが載るこの枠を出す（再試行に届く。Human の決定 2026-12-05）。スイッチは操作できない（`enabled` は偽のまま）
      shown: view.autoFetch.shown || input.revokeRetry,
      on: view.autoFetch.on,
      enabled: view.autoFetch.enabled,
      label: view.autoFetch.labelKey !== null ? fxText(view.autoFetch.labelKey) : input.revokeRetry ? fxText(FX_KEYS.settingsAutoFetch) : null,
      turnsOnWith: view.autoFetch.turnsOnWith,
    },
    periodic: {
      shown: view.periodic.shown && (switchable || periodicHint !== null),
      control: switchable ? 'switch' : 'none',
      // 値が分からない時・スイッチを出さない時は「on」と見せない
      on: switchable && view.periodic.on,
      label: view.periodic.labelKey === null ? null : fxText(view.periodic.labelKey),
      hint: periodicHint,
      setup: { shown: unset, label: unset ? fxText(FX_KEYS.settingsPeriodicSetup) : null },
    },
    statusLines,
    // 「定期更新を止めた」の注は、保存してある値が分かる時だけ（読めない値から作らない）
    planNotice: view.planNoticeKey === null ? null : fxText(view.planNoticeKey),
    revokeBody: consentOn ? fxText(FX_KEYS.settingsRevokeBody) : null,
    revoke: { shown: consentOn || input.revokeRetry, label: fxText(FX_KEYS.settingsRevoke) },
    guide: view.guideKey === null ? null : fxText(view.guideKey),
    notices: [fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice)],
    attribution: view.attributionKeys.map((key) => fxText(key)),
  };
}

/**
 * 設定の画面の「最後の書き込みの文」を出した時の控え（`isSettingsNoticeStale` が、読み直した状態と食い違うかを決める）。
 * `periodicBefore`＝書き込みを始める前に保存されていた定期更新の値。`proPlusOnly`＝文が「定期更新は Pro+ だけ」の時
 */
export type FxSettingsNoticeBase = { kind: 'revoke' | 'periodic'; failure: boolean; periodicBefore: boolean | null; proPlusOnly: boolean };

/**
 * 最後の書き込みの文が、**今読んでいる状態と食い違う**（もう言ってはいけない）か。同意の画面の「同意済みなら失敗の文を出さない」と同じ考え方（W-10c 検品・中-2・小-3）。
 * - 取り消しの失敗の文（「取り消しを保存できませんでした。このアプリを開いている間は取得しません」）：読み直した同意が**ある**（同意の画面から戻って同意し直した時など）なら消す
 * - 定期更新の文（失敗・「Pro+ だけ」）：同意が無くなった・保存してある値が書く前から**変わった**（遅れて書き込みが届いた・別の道で変わった）なら消す。
 *   「Pro+ だけ」の文は、Pro+ に戻って切り替えられる（`control === 'switch'`）ようになったら消す
 * 置き場が読めない時（`consentUnreadable`）は、どの文も消さない（読めない状態から「変わった」とは言えない）
 * 失敗でない文（空）は食い違わない。言い換えない（文は変えず、出すか消すかだけ）
 */
export function isSettingsNoticeStale(
  base: FxSettingsNoticeBase,
  now: { consent: FxConsentState; periodicUpdate: boolean | null; periodicControl: 'switch' | 'none'; consentUnreadable: boolean },
): boolean {
  // 置き場が読めない時は、状態が変わったとは言えない（「読めない」を「同意なし」と丸めて文を消さない。W-10c 検品・小-A）
  if (now.consentUnreadable) return false;
  if (base.kind === 'revoke') return base.failure && now.consent === 'present';
  if (now.consent !== 'present') return true;
  if (base.proPlusOnly) return now.periodicControl === 'switch';
  return now.periodicUpdate !== base.periodicBefore;
}

/** 画面が出しうる為替の辞書キー（W-10c。辞書の13言語へ入れる対象・試験が表と突き合わせる）。旅行の画面の分は `FX_TRIP_SCREEN_KEYS` */
export const FX_SETTINGS_SCREEN_KEYS: readonly string[] = [
  FX_KEYS.consentTitle,
  FX_KEYS.consentBody,
  FX_KEYS.consentUpdated,
  FX_KEYS.consentAccept,
  FX_KEYS.consentDecline,
  FX_KEYS.consentPeriodic,
  FX_KEYS.consentPeriodicPick,
  FX_KEYS.consentPeriodicUse,
  FX_KEYS.consentPeriodicSkip,
  FX_KEYS.consentPeriodicTitle,
  FX_KEYS.consentPeriodicBody,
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
  FX_KEYS.settingsPeriodicUnset,
  FX_KEYS.settingsPeriodicSetup,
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
