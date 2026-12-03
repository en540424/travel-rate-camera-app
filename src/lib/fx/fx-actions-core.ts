/**
 * 為替の画面の操作（W-10a・設計書 §4-3・§4-10）：同意を書く・取り消す・定期更新を切り替える・急変／目安から外れた値の「確認の決め」を受ける。
 * **React・DB・kv の実体を import しない**（置き場・旅行の書き込み・store は呼び手が渡す＝`hooks/use-fx-actions.ts`。node のテストが偽を渡して動かす）。
 *
 * 画面は `fx-storage-core`・`fx-service`・`use-fx-deps*` を import しない（INV-10 の静的テスト）。同意・定期更新の書き込み、確認の決めは、
 * この核を包んだ hook `useFxActions()` だけを通る。
 *
 * - **同意を書く**：`consent = { version: FX_CONSENT_VERSION, acceptedAt: 端末の今の ISO }`。**同意の欄だけ**（`writeConsent`＝定期更新の欄は置き場の生の値のまま残す）。
 *   Web の本番・Pro 未満では書かない（入口が無い）。取り消し（`consent = null`）は、プランに依らずいつでもできる（利用者が止められること）
 * - **定期更新**：`writePeriodicUpdate` だけ（同意の欄は生の値のまま残す）。Pro+ だけが切り替えられる。**取り消しても `periodicUpdate` は残る**
 *   （同意し直した直後に、起動の契機で通信し得る）ので、同意の画面は `readView().periodicUpdate`（今の値）を見せる
 * - **設定の書き込みは1つずつ `await` する**（置き場の側でも1本の列に並ぶが、画面は待たずに続けて呼ばない）。結果が `ok: false` の書き込みは「書けていない」として扱う
 * - **確認の決め**（`decideConfirm`）：「新しい値を使う」は **W-08 の `setTripAutoRate`（使用中でなくても書ける・利用者の確認の操作）** で書く。
 *   **取得の経路の `setActiveTripAutoRate` では書かない**（確認の待ちの間に旅行が使用中でなくなっても、利用者が確かめた値を書けるように）。
 *   結果が false（旅行の組・方式が変わっていた）・投げた時も、確認待ちは**必ず消す**（古い値の確認を残さない）
 */
import { fxStaleness } from './fx-staleness-core';
import type { FxTripUpdate } from './fx-run-types';
import type { PlanTier } from '../plan-tier-core';
import { isTierAtLeast } from '../plan-tier-core';
import type { AutoRateValue, FxSnapshot } from './fx-snapshot-core';
import type { FxConsentStatus, FxStorage, FxStoredState } from './fx-storage-core';
import { FX_CONSENT_VERSION } from '../../config/fx';

/** 確認待ち（`fx-store` の `pendingSurge` と同じ形） */
export type FxPendingConfirm = Extract<FxTripUpdate, { kind: 'confirm' }>;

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
 * 「同意なし」と見せない）。`periodic_write_failed`＝同意は書けた（定期更新の欄だけ書けていない）。
 * 取り消しが `write_failed` でも、置き場が読めない・書けない時は、このアプリが動いている間だけ通信を止める（`fx-storage-core` のメモリの印）
 */
export type FxWriteOutcome = { ok: true } | { ok: false; reason: 'not_allowed' | 'write_failed' | 'periodic_write_failed' };

/** 設定の画面・作成の画面が読む、端末の状態（kv の読みをまとめた物） */
export type FxStoredView = {
  consent: FxConsentStatus;
  periodicUpdate: boolean;
  state: FxStoredState;
  snapshot: FxSnapshot | null;
};

export type FxActionsDeps = {
  storage: Pick<FxStorage, 'readConsentStatus' | 'readSettings' | 'readState' | 'readSnapshot' | 'writeConsent' | 'writePeriodicUpdate'>;
  tier: PlanTier;
  now: () => Date;
  /** この環境で取得を使うか（Web の本番では偽） */
  available: () => boolean;
  /** 書く直前の検査（`FxTripAccess.parseValue` と同じ）。通らなければ null */
  parseValue: (value: unknown) => AutoRateValue | null;
  /** W-08 の `setTripAutoRate`（`use-trips` の物。条件つきの1文・使用中でなくても書ける）。書けた＝true・条件に合わず0件＝false・DB の失敗は投げる */
  setTripAutoRate: (id: number, value: AutoRateValue) => Promise<boolean>;
  pending: { get: () => FxPendingConfirm | null; clear: () => void };
};

export type FxActions = {
  /** 端末の状態を読む（同意の状態・定期更新・状態・スナップショット）。投げない */
  readView(): Promise<FxStoredView>;
  /** 同意を書く（`periodicUpdate` を渡せば、同意の後に定期更新も書く＝Pro+ の同意の画面の選択）。投げない */
  saveConsent(options?: { periodicUpdate?: boolean }): Promise<FxWriteOutcome>;
  /** 同意を取り消す（`consent = null`。プランに依らずできる）。投げない */
  revokeConsent(): Promise<FxWriteOutcome>;
  /** 定期更新を切り替える（Pro+ だけ）。投げない */
  setPeriodicUpdate(on: boolean): Promise<FxWriteOutcome>;
  /** 確認の決め（新しい値を使う・今の値のまま・手動で入れる）。投げない */
  decideConfirm(decision: FxConfirmDecision): Promise<FxConfirmOutcome>;
};

const EMPTY_STATE: FxStoredState = {
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastError: null,
  consecutiveFailures: 0,
  nextAutoAttemptAt: null,
  tripUpdateFailure: null,
};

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
    async readView() {
      const [consent, settings, state, snapshot] = await Promise.all([
        storage.readConsentStatus().catch((): FxConsentStatus => 'unreadable'),
        storage.readSettings().catch(() => null),
        storage.readState().catch(() => EMPTY_STATE),
        storage.readSnapshot().catch(() => null),
      ]);
      return { consent, periodicUpdate: settings?.periodicUpdate === true, state, snapshot };
    },

    async saveConsent(options) {
      if (!allowedToFetch()) return { ok: false, reason: 'not_allowed' };
      const acceptedAt = deps.now().toISOString();
      const saved = await writeSafe(() => storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt }));
      if (!saved) return { ok: false, reason: 'write_failed' };
      if (options?.periodicUpdate !== undefined && isTierAtLeast(deps.tier, 'pro_plus')) {
        const periodic = await writeSafe(() => storage.writePeriodicUpdate(options.periodicUpdate === true));
        if (!periodic) return { ok: false, reason: 'periodic_write_failed' };
      }
      return { ok: true };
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
      // どの結果でも、確認待ちは消す（古い値の確認を残さない。次の取得・反映が必要なら組み直す）
      const finish = <T extends FxConfirmOutcome>(outcome: T): T => {
        deps.pending.clear();
        return outcome;
      };
      if (decision !== 'use') return finish({ ok: true, applied: false });
      // 取得と同じ門（Web の本番・Pro 未満・同意なし）。通らなければ旅行へ書かない
      if (!allowedToFetch()) return finish({ ok: false, reason: 'not_allowed' });
      let consent: FxConsentStatus;
      try {
        consent = await storage.readConsentStatus();
      } catch {
        consent = 'unreadable';
      }
      if (consent !== 'present') return finish({ ok: false, reason: 'not_allowed' });
      const value = deps.parseValue(pending.value);
      if (value === null) return finish({ ok: false, reason: 'invalid_value' });
      if (fxStaleness(value.fetchedAt, value.date, deps.now()) === 'unavailable') return finish({ ok: false, reason: 'unusable' });
      try {
        const changed = await deps.setTripAutoRate(pending.tripId, value);
        return finish(changed ? { ok: true, applied: true } : { ok: false, reason: 'changed' });
      } catch {
        return finish({ ok: false, reason: 'write_error' });
      }
    },
  };
}
