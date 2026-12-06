/**
 * 為替の画面の操作（W-10a・設計書 §4-3・§4-10）：同意を書く・取り消す・定期更新を切り替える・急変／目安から外れた値の「確認の決め」を受ける。
 * **React・DB・kv の実体を import しない**（置き場・旅行の書き込み・store は呼び手が渡す＝`hooks/use-fx-actions.ts`。node のテストが偽を渡して動かす）。
 *
 * 画面は `fx-storage-core`・`fx-service`・`use-fx-deps*` を import しない（INV-10 の静的テスト）。同意・定期更新の書き込み、確認の決めは、
 * この核を包んだ hook `useFxActions()` だけを通る。
 *
 * - **同意を書く**：`consent = { version: FX_CONSENT_VERSION, acceptedAt: 端末の今の ISO }`。Pro+ が選び（使う・使わない）を渡した時は、同じ1回の書き込みでその値も書く。
 *   **選びの無い同意（Pro の同意・選びを渡さない呼び方）は、定期更新の欄を消す**（2026-12-06：前の値を残すと、Pro で同意し直して Pro+ に上がった時に、選ばないまま定期取得が再開する）。
 *   Web の本番・Pro 未満では書かない（入口が無い）。取り消し（`consent = null`）は、プランに依らずいつでもできる（利用者が止められること）。**取り消しも定期更新の欄を消す**
 * - **定期更新**：`writePeriodicUpdate` だけ（同意の欄は生の値のまま残す）。Pro+ だけが切り替えられる。取り消し・選びの無い同意の後は、保存してある値が無い（`readView().periodicUpdate` は null）。
 *   同意の画面は、保存してある値を初めの選びにしない（Pro+ の同意は常に明示の選び）。同意があって値が null の Pro+ は「定期更新を設定する」の明示の選びに入る
 * - **設定の書き込みは1つずつ `await` する**（置き場の側でも1本の列に並ぶが、画面は待たずに続けて呼ばない）。結果が `ok: false` の書き込みは「書けていない」として扱う
 * - **確認の決め**（`decideConfirm`）：「新しい値を使う」は **`confirmTripAutoRate`（W-10a3・W-08 の `setTripAutoRate` の条件に、アーカイブでない・取得日時が
 *   今の値より新しい、を足した条件つきの1文。使用中でなくても書ける・利用者の確認の操作）** で書く。**取得の経路の `setActiveTripAutoRate` では書かない**
 *   （確認の待ちの間に旅行が使用中でなくなっても、利用者が確かめた値を書けるように）。書く前の読み直し（`isWritableTarget`）は取得の反映と同じ新しさの規則
 *   （`isNewerForTrip`）。読み直しと書くの間に旅行が変わっても、1文の条件が 0 件にする。
 *   結果が false（旅行の組・方式が変わっていた）・投げた時も、確認待ちは**必ず消す**（古い値の確認を残さない）
 */
import { fxStaleness } from './fx-staleness-core';
import { isNewerForTrip } from './fx-apply-core';
import { rateModeOf, type TripRateInput } from './trip-rate-core';
import type { FxTripUpdate } from './fx-run-types';
import type { PlanTier } from '../plan-tier-core';
import { isTierAtLeast } from '../plan-tier-core';
import type { AutoRateValue, FxSnapshot } from './fx-snapshot-core';
import type { FxConsentStatus, FxStorage, FxStoredState } from './fx-storage-core';
import { FX_CONSENT_VERSION } from '../../config/fx';

export type { FxConsentStatus } from './fx-storage-core';

/** 確認待ち（`fx-store` の `pendingSurge` と同じ形） */
export type FxPendingConfirm = Extract<FxTripUpdate, { kind: 'confirm' }>;

/** 書く直前の読み直しで見る旅行の行（`TripRow` の一部） */
export type FxConfirmTripRow = Pick<
  TripRateInput,
  'rate_mode' | 'base_currency' | 'auto_rate' | 'auto_rate_local' | 'auto_rate_home' | 'auto_rate_date' | 'auto_rate_provider' | 'auto_rate_fetched_at'
> & {
  target_currency: string;
  archived_at?: string | null;
};

export type FxConfirmDecision = 'use' | 'keep' | 'manual';

/**
 * 確認の決めの結果。
 * - `ok: true`／`applied: true`＝新しい値を書いた。`applied: false`＝書かずに確認を閉じた（`keep`・`manual`）
 * - `ok: false` の `reason`：`no_pending`（確認待ちが無い）・`not_allowed`（Web の本番・Pro 未満・同意なし・置き場が読めない：書かない）・
 *   `invalid_value`（書く前の検査で落ちた値）・`unusable`（値が14日を超えて古い）・`changed`（旅行の組・方式・値の条件が変わっていた＝0 件）・
 *   `write_error`（書き込みが投げた）。**どの失敗でも確認待ちは消えている**
 */
export type FxConfirmOutcome =
  | { ok: true; applied: boolean }
  | { ok: false; reason: 'no_pending' | 'not_allowed' | 'invalid_value' | 'unusable' | 'changed' | 'write_error' };

/**
 * 設定の書き込みの結果。`write_failed`＝**書けていない**（置き場が読めない・書けない。画面は、同意を書けなかったなら「同意済み」と、取り消しを書けなかったなら
 * 「同意なし」と見せない）。同意と定期更新の選択は 1 回で書く（W-10a3・小-14）ので、「同意だけ書けて選択が書けていない」は無い（`periodic_write_failed` は W-10a3 で外した）。
 * 取り消しが `write_failed` でも、置き場が読めない・書けない時は、このアプリが動いている間だけ通信を止める（`fx-storage-core` のメモリの印）
 */
export type FxWriteOutcome = { ok: true } | { ok: false; reason: 'not_allowed' | 'write_failed' };

/** 設定の画面・作成の画面が読む、端末の状態（kv の読みをまとめた物） */
export type FxStoredView = {
  consent: FxConsentStatus;
  /** 保存してある定期更新の値。**保存してある値が無い時（設定が無い・読めない・取り消しと選びの無い同意の後）は null**（`false` と分ける）。同意の画面は初めの選びにしない（2026-12-06） */
  periodicUpdate: boolean | null;
  state: FxStoredState;
  snapshot: FxSnapshot | null;
};

export type FxActionsDeps = {
  storage: Pick<FxStorage, 'readConsentStatus' | 'readPeriodicUpdate' | 'readState' | 'readSnapshot' | 'writeConsent' | 'writePeriodicUpdate'>;
  tier: PlanTier;
  now: () => Date;
  /** この環境で取得を使うか（Web の本番では偽） */
  available: () => boolean;
  /** 書く直前の検査（`FxTripAccess.parseValue` と同じ）。通らなければ null */
  parseValue: (value: unknown) => AutoRateValue | null;
  /**
   * 書く直前に旅行を読み直す（`FxTripAccess.getTrip`）。確認待ちの後に旅行がアーカイブ・削除・手動へ切り替え・L の変更・より新しい値の書き込みを受けていたら、書かない。
   * 投げた時は `write_error`
   */
  readTrip: (id: number) => Promise<FxConfirmTripRow | null>;
  /**
   * 確認の「使う」の書き込み（`use-trips` の `confirmTripAutoRate`・W-10a3・小-18）。条件つきの1文：自動のまま・`manual_rate = 0`・L と H が値と同じ・
   * アーカイブでない・取得日時が今の値より新しい（`isNewerForTrip` と同じ規則・`now` を渡す）の時だけ書く。使用中でなくても書ける。
   * 書けた＝true・条件に合わず0件＝false・DB の失敗は投げる
   */
  confirmTripAutoRate: (id: number, value: AutoRateValue, now: Date) => Promise<boolean>;
  pending: { get: () => FxPendingConfirm | null; clear: () => void };
  /**
   * この Build の出所が値を返せる状態か（W-10b。`deps.source.configured`）。省略時は真。偽の間、画面は為替の入口を一切出さない
   * （本番の Build は中継の URL が空＝偽。今の利用者の画面は `ed9b431` と同じ）
   */
  sourceReady?: () => boolean;
  /** 保存済みの模擬の値を使ってよいか（出所が `mock` の Build だけ。`pairValueForCreate` の `allowMock`）。省略時は偽 */
  allowMock?: () => boolean;
};

export type FxActions = {
  /** 端末の状態を読む（同意の状態・定期更新・状態・スナップショット）。投げない */
  readView(): Promise<FxStoredView>;
  /**
   * 同意を書く（`periodicUpdate` を渡せば、同じ1回の書き込みで定期更新も書く＝Pro+ の同意の画面の選択）。投げない。
   * **選びの無い同意（Pro・選びを渡さない呼び方）は、定期更新の欄を消す**（2026-12-06：前の値を残すと、Pro+ に上がった時に選ばないまま定期取得が再開する）
   */
  saveConsent(options?: { periodicUpdate?: boolean }): Promise<FxWriteOutcome>;
  /** 同意を取り消す（`consent = null`。プランに依らずできる）。**定期更新の欄も消える**（2026-12-06）。投げない */
  revokeConsent(): Promise<FxWriteOutcome>;
  /** 定期更新を切り替える（Pro+ だけ）。投げない */
  setPeriodicUpdate(on: boolean): Promise<FxWriteOutcome>;
  /** 確認の決め（新しい値を使う・今の値のまま・手動で入れる）。投げない */
  decideConfirm(decision: FxConfirmDecision): Promise<FxConfirmOutcome>;
  /**
   * 旅行の画面（`trip-edit`・`rate-setup`）が為替の入口を出してよいか（W-10b）：**この環境で取得を使え・出所が設定されていて・Pro 以上**の時だけ真。
   * 偽（無料版・出所が無い Build・Web の本番）の間、画面の見た目と動きは W-10a3 までと同じ。読み書き・通信はしない。投げない
   */
  canShowFxUi(): boolean;
  /**
   * 為替の**設定の画面**（`fx-settings`）を出してよいか：**この環境で取得を使え・出所が設定されている**時だけ真。**プランを見ない**（Human の決定 2026-12-05：同意の撤回は、Free へ下がった後もいつでもできる）。
   * 偽（出所が無い Build・Web の本番）の間は、画面は何も読まず・書かない。**「同意がある」をここへ入れない**（撤回が書けた瞬間に画面が空になる・撤回の保存に失敗した後の再試行が届かなくなる）。投げない
   */
  canShowFxSettings(): boolean;
  /** 保存済みの模擬の値を使ってよいか（出所が `mock` の Build だけ）。**Build の設定から決まる**（呼び手が真を直に書かない） */
  allowMock(): boolean;
};

const EMPTY_STATE: FxStoredState = {
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastError: null,
  consecutiveFailures: 0,
  nextAutoAttemptAt: null,
  tripUpdateFailure: null,
};

/**
 * 為替の入口を出してよいか（`FxActions.canShowFxUi()` と同じ判断）：この環境で取得を使え・Pro 以上・出所が設定されている。投げない。
 * **設定のタブ（毎回描画される）が、為替の部品（`useTrips()` を持つ `useFxActions()`）を持ち込まずに門だけ見られるよう、核から出している**（W-10c 検品・小-1）
 */
export function canShowFxEntry(deps: { available: () => boolean; tier: PlanTier; sourceReady?: () => boolean }): boolean {
  try {
    return deps.available() && isTierAtLeast(deps.tier, 'pro') && (deps.sourceReady === undefined || deps.sourceReady() === true);
  } catch {
    return false;
  }
}

/**
 * 為替の設定の画面を出してよいか（`FxActions.canShowFxSettings()` と同じ判断）：この環境で取得を使え・出所が設定されている。**プランを見ない**。投げない。
 * `canShowFxEntry` の1段目（Pro 以上を要る旅行の画面・同意の画面の門）から、プランの条件だけを外した物
 */
export function canShowFxSettings(deps: { available: () => boolean; sourceReady?: () => boolean }): boolean {
  try {
    return deps.available() && (deps.sourceReady === undefined || deps.sourceReady() === true);
  } catch {
    return false;
  }
}

/**
 * 設定のタブの「為替の自動取得」の行の門（2段。Human の決定 2026-12-05）。**評価の順は available → sourceReady → Pro 以上**で、偽になったらそこで止める：
 * - `closed`：この環境で為替の画面を出せない（Web の本番・出所が設定されていない＝本番の Build）。**何も読まない**（今の利用者の画面・DB の読みは変わらない）
 * - `open`：Pro 以上。**読まずに**出す（今までと同じ）
 * - `needs_consent_read`：無料版。**同意が残っている時だけ**出す（Pro から下がった人が撤回へ届くため）＝呼び手が同意の状態を**1回読んで**決める（`fxEntryVisibleFor`）
 * 投げた時は `closed`
 */
export type FxEntryGate = 'closed' | 'open' | 'needs_consent_read';

export function fxEntryGate(deps: { available: () => boolean; tier: PlanTier; sourceReady?: () => boolean }): FxEntryGate {
  try {
    if (!canShowFxSettings(deps)) return 'closed';
    return isTierAtLeast(deps.tier, 'pro') ? 'open' : 'needs_consent_read';
  } catch {
    return 'closed';
  }
}

/** 門と、（無料版の時だけ読んだ）同意の状態から、設定のタブの行を出すか。読んでいない（`null`）・読めなかった（`unreadable`）・版が古い（`outdated`）時は、無料版には出さない */
export function fxEntryVisibleFor(gate: FxEntryGate, consent: FxConsentStatus | null): boolean {
  return gate === 'open' || (gate === 'needs_consent_read' && consent === 'present');
}

export function createFxActions(deps: FxActionsDeps): FxActions {
  const { storage } = deps;
  const allowedToFetch = (): boolean => deps.available() && isTierAtLeast(deps.tier, 'pro');

  async function writeSafe(fn: () => Promise<boolean>): Promise<boolean> {
    try {
      return await fn();
    } catch {
      return false;
    }
  }

  return {
    canShowFxUi() {
      return canShowFxEntry(deps);
    },

    canShowFxSettings() {
      return canShowFxSettings(deps);
    },

    allowMock() {
      try {
        return deps.allowMock?.() === true;
      } catch {
        return false;
      }
    },

    async readView() {
      const [consent, periodicUpdate, state, snapshot] = await Promise.all([
        storage.readConsentStatus().catch((): FxConsentStatus => 'unreadable'),
        storage.readPeriodicUpdate().catch((): boolean | null => null),
        storage.readState().catch(() => EMPTY_STATE),
        storage.readSnapshot().catch(() => null),
      ]);
      return { consent, periodicUpdate, state, snapshot };
    },

    async saveConsent(options) {
      if (!allowedToFetch()) return { ok: false, reason: 'not_allowed' };
      const acceptedAt = deps.now().toISOString();
      // 同意と定期更新の選択は 1 回の書き込みで書く（2 回に分けると、打ち切った同意が後から届いた時に、選択だけが書かれないまま残る：W-10a3・小-14）。
      // 定期更新を切り替えられるのは Pro+ だけ。**2026-12-06：選びが無い同意（Pro・選びを渡さない呼び方）は、定期更新の欄を消す**（`null`）。
      // 前の定期更新の値を残すと、Pro で同意し直して Pro+ に上がった時に、選ばないまま定期取得が再開する
      const periodic = options?.periodicUpdate !== undefined && isTierAtLeast(deps.tier, 'pro_plus') ? options.periodicUpdate === true : null;
      const saved = await writeSafe(() => storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt }, periodic));
      return saved ? { ok: true } : { ok: false, reason: 'write_failed' };
    },

    async revokeConsent() {
      const saved = await writeSafe(() => storage.writeConsent(null));
      return saved ? { ok: true } : { ok: false, reason: 'write_failed' };
    },

    async setPeriodicUpdate(on) {
      if (!deps.available() || !isTierAtLeast(deps.tier, 'pro_plus')) return { ok: false, reason: 'not_allowed' };
      const saved = await writeSafe(() => storage.writePeriodicUpdate(on === true));
      return saved ? { ok: true } : { ok: false, reason: 'write_failed' };
    },

    async decideConfirm(decision) {
      const pending = deps.pending.get();
      if (pending === null) return { ok: false, reason: 'no_pending' };
      // 確認待ちは、受け取った直後に消す（二重に押した時の 2 回目は `no_pending`＝書かない。どの結果でも確認待ちは残らない）
      deps.pending.clear();
      if (decision !== 'use') return { ok: true, applied: false };
      // 取得と同じ門（Web の本番・Pro 未満・同意なし）。通らなければ旅行へ書かない
      if (!allowedToFetch()) return { ok: false, reason: 'not_allowed' };
      let consent: FxConsentStatus;
      try {
        consent = await storage.readConsentStatus();
      } catch {
        consent = 'unreadable';
      }
      if (consent !== 'present') return { ok: false, reason: 'not_allowed' };
      const value = deps.parseValue(pending.value);
      if (value === null) return { ok: false, reason: 'invalid_value' };
      if (fxStaleness(value.fetchedAt, value.date, deps.now()) === 'unavailable') return { ok: false, reason: 'unusable' };
      try {
        // 書く直前に旅行を読み直す：アーカイブ済み・削除済み・手動へ切り替え済み・L か H が変わった・確認待ちの値より新しい値が既に入っている旅行へは書かない
        // （使用中でない・アーカイブしていない旅行へ書けるのは設計どおり）
        const now = deps.now();
        const row = await deps.readTrip(pending.tripId);
        if (!isWritableTarget(row, value, now)) return { ok: false, reason: 'changed' };
        const changed = await deps.confirmTripAutoRate(pending.tripId, value, now);
        return changed ? { ok: true, applied: true } : { ok: false, reason: 'changed' };
      } catch {
        return { ok: false, reason: 'write_error' };
      }
    },
  };
}

/**
 * 確認の「使う」を書いてよい旅行か（W-10a2・新中-E。設計書 §4-9「アーカイブした旅行は更新しない」・小-11）。
 * 新しさは取得の反映と**同じ関数**（`isNewerForTrip`・W-10a3・小-17。同じ・古い値は書かない・端末の今より先の値は比べない）
 */
function isWritableTarget(row: FxConfirmTripRow | null, value: AutoRateValue, now: Date): boolean {
  if (row === null) return false;
  if ((row.archived_at ?? null) !== null) return false;
  if (rateModeOf(row.rate_mode) !== 'auto') return false;
  if (row.base_currency !== value.local || row.target_currency !== value.home) return false;
  return isNewerForTrip(row, value, now);
}
