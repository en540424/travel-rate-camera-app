/**
 * 旅行の画面（`trip-edit.tsx`・`rate-setup.tsx`）の為替の入口（W-10b・設計書 §4-14 (13)）。画面が使う為替の操作を**この hook 1つに束ねる**
 * （画面は `fx-storage-core`・`fx-service`・`fx-storage`・`use-fx-deps*`・`fx-trip-access`・`fx-actions-core` を型でも取り込まない：INV-10・静的試験 `SCREEN_FORBIDDEN`）。
 *
 * - **入口を出してよいのは `enabled`（`useFxActions().canShowFxUi()`）の時だけ**＝この環境で取得を使え・出所が設定されていて・Pro 以上。偽の間は、
 *   この hook は何も読まず・書かず・通信せず、画面は `ed9b431` と同じ（今の利用者に見える物を変えない）
 * - 取得の契機は `useFx().refresh` だけ（`stored`＝通信しない反映：画面を開いた時・使用中の旅行が変わった時・L を変えた後・旅行を切り替えた後。
 *   手動の取得＝「自動にする」で保存済みの値が使えない時だけ）。**取得を OCR・換算のたびに呼ばない**
 * - 確認の「使う」は `useFxActions().decideConfirm('use')` だけ（`setTripAutoRate`・`confirmTripAutoRate` を画面へ渡さない）。結果が `changed`・`write_error` の時は
 *   `refresh('stored')`。**確認の画面は、確認待ちの旅行が今の使用中の旅行でなくなったら閉じる**（`describeConfirm().shown` を描画ごとに見る）
 * - 同意を書かない（`saveConsent` は W-10c の「同意する」だけ）。**`manual_rate` を読まない**（画面が `manualRate` として渡す：INV-12）
 * - 置き場は `useFxDeps()` の `createDeviceFxStorage()` だけ（ここで `KvIo`・`createFxStorage` を作らない：取り消しの印は `io` ごと）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { CurrencyCode } from '@/constants/currencies';
import { useFx } from '@/hooks/use-fx';
import { useFxActions } from '@/hooks/use-fx-actions';
import {
  consentStateOf,
  describeConfirm,
  describeConfirmOutcome,
  describeCreateFlow,
  describeEditOutcome,
  describeLocalChange,
  describeMixedBanner,
  deviceOf,
  FX_KEYS,
  isAutoTrip,
  pairValueForCreate,
  readRefreshResult,
  type FxConfirmView,
  type FxConsentState,
  type FxCreateFetchStatus,
  type FxLocalChangeView,
  type FxMixedBanner,
} from '@/lib/fx/fx-screen-core';
import {
  describeProvenanceLines,
  describeSwitchEntry,
  describeTripEditAuto,
  fetchStatusAfterRun,
  fxText,
  planSwitchPrepared,
  type FxProvenanceLines,
  type FxSwitchEntry,
  type FxSwitchPrepared,
  type FxText,
  type FxTripEditPlan,
  type FxTripScreenTrip,
} from '@/lib/fx/fx-trip-screen-core';
import type { AutoRateValue, FxSnapshot } from '@/lib/fx/fx-snapshot-core';
import type { ResolvedTripRate } from '@/lib/fx/trip-rate-core';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';
import { useFxStore, useStaleConfirmed } from '@/stores/fx-store';

/** 画面が渡す旅行の書き込み（`useTrips()` の3つ。`setTripAutoRate`・`confirmTripAutoRate` は渡さない） */
export type FxTripScreenOps = {
  switchTripToAuto: (id: number, value: AutoRateValue) => Promise<boolean>;
  switchTripToManual: (id: number, manualRate: number) => Promise<boolean>;
  changeAutoTripLocalCurrency: (id: number, newLocal: CurrencyCode, value: null) => Promise<boolean>;
};

export type FxScreenNotice = { notice: FxText | null; failure: boolean };

export type FxTripScreen = {
  /** 入口を出してよいか。偽の間、他の欄はすべて「出さない」 */
  enabled: boolean;
  /** 端末の状態を読み終えたか */
  loaded: boolean;
  /** 7日超を確かめて使うか（`useResolvedTripRate` の第2引数へ渡す。入口が出せない間は false） */
  staleConfirmed: boolean;
  busy: boolean;
  /** 「自動にする」の入口（手動の旅行）。R3 の「自動に戻す」は `backToAutoEntry` */
  switchEntry: FxSwitchEntry;
  /** 準備：保存済みの値が使えなければ手動で取得し、確認の文と値を返す。何かを書くのは `confirmSwitchToAuto` だけ */
  prepareSwitchToAuto: () => Promise<FxSwitchPrepared>;
  confirmSwitchToAuto: (value: AutoRateValue) => Promise<FxScreenNotice>;
  /** 自動の旅行・R3 の編集の下ごしらえ（trip-edit） */
  editPlan: FxTripEditPlan;
  /** 自動の旅行の L の変更（trip-edit の保存）：旅行の自動の値を消して L を変え、保存済みの値で組み直す */
  changeLocal: (newLocal: CurrencyCode) => Promise<{ view: FxLocalChangeView; changed: boolean; failure: boolean; notice: FxText | null }>;
  /** 手動に切り替える（自動の旅行・R3）。成功なら true */
  switchToManual: (manualRate: number) => Promise<FxScreenNotice>;
  /** 出所の行（rate-setup の自動の旅行） */
  describeProvenance: (resolved: ResolvedTripRate | null) => FxProvenanceLines | null;
  /** 7日超を確かめる（「古いことを承知で使う」）。旅行の取得日時を渡す */
  confirmStale: (fetchedAt: string | null) => void;
  /** R3 のバナー（rate-setup） */
  mixed: (resolved: ResolvedTripRate | null) => FxMixedBanner | null;
  /** 確認（急変・目安から外れる値）。**確認待ちの旅行が今の使用中の旅行の時だけ**。違う旅行・旅行が変わった時は null＝画面は閉じる */
  confirm: FxConfirmView | null;
  decideConfirm: (decision: 'use' | 'keep' | 'manual') => Promise<FxScreenNotice>;
  /** 通信しない反映（保存済みの値で旅行を組み直す）。入口が出せない間は何もしない。投げない */
  refreshStored: () => Promise<void>;
};

const NONE: FxScreenNotice = { notice: null, failure: false };

export function useFxTripScreen(input: {
  /** この画面が扱う旅行（trip-edit＝編集中の旅行・rate-setup＝使用中の旅行） */
  trip: FxTripScreenTrip | null;
  /** 今の使用中の旅行（確認の画面を出す旅行・「レートの設定へ」を出す旅行の判定） */
  activeTripId: number | null;
  /** R3 の「自動に戻す」を出す旅行の `manual_rate`（画面が読んで渡す） */
  manualRate: number | null | undefined;
  ops: FxTripScreenOps;
}): FxTripScreen {
  const { trip, activeTripId, manualRate, ops } = input;
  const actions = useFxActions();
  const fx = useFx();
  const enabled = actions.canShowFxUi();
  const device = deviceOf(Platform.OS, __DEV__);
  const [stored, setStored] = useState<{ loaded: boolean; consent: FxConsentState }>({ loaded: false, consent: 'none' });
  const [busy, setBusy] = useState(false);
  const pending = useFxStore((s) => s.pendingSurge);
  const lastFailure = useFxStore((s) => s.lastFailure);
  const confirmedStale = useStaleConfirmed(trip);
  const staleConfirmed = enabled && confirmedStale;

  // 最新の関数を effect から呼ぶ（effect の依存に入れて、描画のたびに通信し直さない）
  const refreshRef = useRef(fx.refresh);
  const actionsRef = useRef(actions);
  // 描画の最中でなく、描画の後（commit 後）に最新へ差し替える。下の effect より前に置く（同じ描画の中で先に走る）
  useEffect(() => {
    refreshRef.current = fx.refresh;
    actionsRef.current = actions;
  });

  const tripId = trip?.id ?? null;
  // 画面を開いた時・旅行（使用中）が変わった時：端末の状態を読み、保存済みの値で旅行を組み直す（通信しない）。入口が出せない間は何もしない
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    void (async () => {
      try {
        const view = await actionsRef.current.readView();
        if (alive) setStored({ loaded: true, consent: consentStateOf(view.consent) });
        await refreshRef.current('stored');
      } catch {
        // 読めなくても画面は今までどおり（入口を出さないだけ）
      }
    })();
    return () => {
      alive = false;
    };
  }, [enabled, tripId]);

  const refreshStored = useCallback(async (): Promise<void> => {
    if (!actionsRef.current.canShowFxUi()) return;
    try {
      await refreshRef.current('stored');
    } catch {
      // 投げない
    }
  }, []);

  const loaded = enabled && stored.loaded;
  const switchEntry = describeSwitchEntry({
    enabled,
    loaded,
    busy,
    trip,
    plan: fx.tier,
    consent: stored.consent,
    device,
    manualRate,
    // R3（自動の行に手入力の値）：「自動に戻す」を出せる
    allowAutoRow: trip !== null && isAutoTrip(trip) && typeof manualRate === 'number' && Number.isFinite(manualRate) && manualRate > 0,
  });
  const editPlan: FxTripEditPlan =
    trip === null ? { auto: false, showAutoSummary: false, summary: null, toRateSetup: null } : describeTripEditAuto({ enabled, trip, isActive: trip.id === activeTripId });

  async function prepareSwitchToAuto(): Promise<FxSwitchPrepared> {
    if (!enabled || trip === null || !switchEntry.enabled) return { kind: 'blocked', notice: switchEntry.reason };
    setBusy(true);
    try {
      const local = trip.base_currency;
      const home = normalizeHomeCurrency(trip.target_currency);
      const now = (): Date => new Date();
      const allowMock = actions.allowMock();
      let view = await actions.readView();
      const consent = consentStateOf(view.consent);
      const makeValue = (snapshot: FxSnapshot | null) => pairValueForCreate(snapshot, local, home, now(), { allowMock });
      let value = view.snapshot === null ? null : makeValue(view.snapshot);
      let fetchStatus: FxCreateFetchStatus = 'value';
      // 保存済みの値が無い・古すぎる時だけ、利用者が押した手動の取得（通信は1回）
      if (value === null || value.status === 'unusable') {
        const result = await fx.refresh('manual');
        const read = readRefreshResult('manual', result);
        view = await actions.readView();
        value = view.snapshot === null ? null : makeValue(view.snapshot);
        fetchStatus = fetchStatusAfterRun(result.status, view.snapshot !== null);
        if (read.askConsent) return { kind: 'blocked', notice: fxText(FX_KEYS.switchNeedsConsent) };
      }
      const flow = describeCreateFlow({ plan: fx.tier, consent, device, fetch: fetchStatus, value });
      return planSwitchPrepared({ flow, value, previousManualRate: switchEntry.view.previousManualRate, local, home });
    } catch {
      return { kind: 'notice', notice: fxText(FX_KEYS.createFailed), failure: true };
    } finally {
      setBusy(false);
    }
  }

  async function confirmSwitchToAuto(value: AutoRateValue): Promise<FxScreenNotice> {
    if (!enabled || trip === null) return NONE;
    try {
      const changed = await ops.switchTripToAuto(trip.id, value);
      if (changed) return NONE;
      const v = describeEditOutcome({ ok: false, reason: 'not_applied' });
      return { notice: v.noticeKey === null ? null : fxText(v.noticeKey), failure: v.failure };
    } catch {
      const v = describeEditOutcome({ ok: false, reason: 'not_applied' });
      return { notice: v.noticeKey === null ? null : fxText(v.noticeKey), failure: true };
    }
  }

  async function changeLocal(newLocal: CurrencyCode) {
    const home = trip === null ? 'JPY' : normalizeHomeCurrency(trip.target_currency);
    const view = describeLocalChange({ newLocal, home });
    if (!enabled || trip === null) return { view, changed: false, failure: false, notice: null };
    try {
      const changed = await ops.changeAutoTripLocalCurrency(trip.id, newLocal, view.value);
      if (!changed) {
        const v = describeEditOutcome({ ok: false, reason: 'not_applied' });
        return { view, changed: false, failure: v.failure, notice: v.noticeKey === null ? null : fxText(v.noticeKey) };
      }
      // L を変えた後：保存済みの値から組み直す（国内になる時は呼ばない）
      if (view.refreshStored) void refreshStored();
      return { view, changed: true, failure: false, notice: view.noticeKey === null ? null : fxText(view.noticeKey) };
    } catch {
      const v = describeEditOutcome({ ok: false, reason: 'not_applied' });
      return { view, changed: false, failure: true, notice: v.noticeKey === null ? null : fxText(v.noticeKey) };
    }
  }

  async function switchToManual(manualRateValue: number): Promise<FxScreenNotice> {
    if (!enabled || trip === null) return NONE;
    try {
      const changed = await ops.switchTripToManual(trip.id, manualRateValue);
      if (changed) return NONE;
      const v = describeEditOutcome({ ok: false, reason: 'not_applied' });
      return { notice: v.noticeKey === null ? null : fxText(v.noticeKey), failure: v.failure };
    } catch {
      const v = describeEditOutcome({ ok: false, reason: 'not_applied' });
      return { notice: v.noticeKey === null ? null : fxText(v.noticeKey), failure: true };
    }
  }

  const confirmShown: FxConfirmView | null =
    // 確認待ちは自動の旅行のもの：手動に切り替えた後に残った古い待ちは出さない（出せば「使う」が変更なしで閉じるだけの確認になる）
    enabled && loaded && pending !== null && trip !== null && isAutoTrip(trip)
      ? (() => {
          const v = describeConfirm(pending, { plan: fx.tier, consent: stored.consent, device, now: new Date(), activeTripId });
          return v.shown ? v : null;
        })()
      : null;

  async function decideConfirm(decision: 'use' | 'keep' | 'manual'): Promise<FxScreenNotice> {
    if (!enabled) return NONE;
    const outcome = await actions.decideConfirm(decision);
    const view = describeConfirmOutcome(outcome);
    if (view.refreshStored) void refreshStored();
    return { notice: view.noticeKey === null ? null : fxText(view.noticeKey), failure: view.failure };
  }

  return {
    enabled,
    loaded,
    staleConfirmed,
    busy,
    switchEntry,
    prepareSwitchToAuto,
    confirmSwitchToAuto,
    editPlan,
    changeLocal,
    switchToManual,
    describeProvenance: (resolved) =>
      enabled && resolved !== null ? describeProvenanceLines(resolved, { now: new Date(), staleConfirmed, lastFailure }) : null,
    confirmStale: (fetchedAt) => {
      if (!enabled || trip === null || fetchedAt === null) return;
      useFxStore.getState().confirmStale(trip.id, fetchedAt);
    },
    mixed: (resolved) => {
      if (!enabled || resolved === null) return null;
      const banner = describeMixedBanner(resolved, { plan: fx.tier, consent: stored.consent, device });
      return banner.show ? banner : null;
    },
    confirm: confirmShown,
    decideConfirm,
    refreshStored,
  };
}
