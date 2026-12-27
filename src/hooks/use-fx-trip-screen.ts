/**
 * 旅行の画面（`trip-edit.tsx`・`rate-setup.tsx`）の為替の入口（W-10b・設計書 §4-14 (13)）。画面が使う為替の操作を**この hook 1つに束ねる**
 * （画面は `fx-storage-core`・`fx-service`・`fx-storage`・`use-fx-deps*`・`fx-trip-access`・`fx-actions-core` を型でも取り込まない：INV-10・静的試験 `SCREEN_FORBIDDEN`）。
 *
 * - **入口を出してよいのは `enabled`（`useFxActions().canShowFxUi()`）の時だけ**＝この環境で取得を使え・出所が設定されていて・Pro 以上。偽の間は、
 *   この hook は何も読まず・通信しない
 * - **`enabled` に依らない物（PX-05・設計 :608「手動への切り替えは無料版でもできる」）**：自動の旅行（旅行の行の `rate_mode`）の出所の行と「古いことを承知で使う」、
 *   利用者が手で入れた値を書く `switchToManual` と L を変える `changeLocal`。どれも通信しない。手動・国内の旅行では何も増えない
 * - 取得の契機は `useFx().refresh` だけ（`stored`＝通信しない反映：画面を開いた時・使用中の旅行が変わった時・L を変えた後・旅行を切り替えた後。
 *   手動の取得＝「自動にする」で保存済みの値が使えない時（無い・14日超・8〜13日前）と、自動の旅行の「再取得」を押した時だけ）。**取得を OCR・換算のたびに呼ばない**
 * - `stored` の呼び出しは、この hook の中で**直列**にする（前の呼び出しが終わってから次を始める。サービスは動いている `stored` の完了へ合流するので、
 *   「L の変更の後の反映」が動いている間に旅行を切り替えても、新しい使用中の旅行へ反映する呼び出しが取りこぼされない：W-10b2・小-13）
 * - 確認の「使う」は `useFxActions().decideConfirm('use')` だけ（`setTripAutoRate`・`confirmTripAutoRate` を画面へ渡さない）。結果が `changed`・`write_error` の時は
 *   `refresh('stored')`。**確認の画面は、確認待ちの旅行が今の使用中の旅行でなくなったら閉じる**（`describeConfirm().shown` を描画ごとに見る）
 * - **同意を書かない**（`saveConsent` は同意の画面〈`use-fx-consent-screen`〉の「同意する」だけ）。同意の画面から戻った時は `reloadStored()`（読み直すだけ）。**`manual_rate` を読まない**（画面が `manualRate` として渡す：INV-12）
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
  describeRefetch,
  deviceOf,
  FX_KEYS,
  isAutoTrip,
  pairValueForCreate,
  readRefreshResult,
  type FxConfirmView,
  type FxConsentState,
  type FxCreateFetchStatus,
  type FxCreateValue,
  type FxLocalChangeView,
  type FxMixedBanner,
  type FxSnapshotInfo,
} from '@/lib/fx/fx-screen-core';
import {
  describeConfirmSentence,
  describeEditSummary,
  describeLocalChangeNotice,
  describeProvenanceLines,
  describeRefetchEntry,
  describeRefetchNotice,
  oldFetchedAt,
  describeSwitchEntry,
  describeTripEditAuto,
  fetchStatusAfterRun,
  fxText,
  isMixedRow,
  keepsStoredValueOnFetchFailure,
  needsFetchForSwitch,
  planSwitchPrepared,
  staleDaysOfValue,
  type FxProvenanceLines,
  type FxRefetchEntry,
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
  /** 7日超を確かめて使うか（レートを読む画面は `useActiveTripRate` が同じ印を渡す） */
  staleConfirmed: boolean;
  busy: boolean;
  /** 「自動にする」の入口（手動の旅行）。R3 の「自動に戻す」は `backToAutoEntry` */
  switchEntry: FxSwitchEntry;
  /** 準備：保存済みの値が使えなければ手動で取得し、確認の文と値を返す。何かを書くのは `confirmSwitchToAuto` だけ */
  prepareSwitchToAuto: () => Promise<FxSwitchPrepared>;
  confirmSwitchToAuto: (value: AutoRateValue) => Promise<FxScreenNotice>;
  /** 自動の旅行・R3 の編集の下ごしらえ（trip-edit） */
  editPlan: FxTripEditPlan;
  /** 自動の旅行の編集の1行（選んでいる現地通貨で出す：選び直した通貨・国内になる通貨・R3 を区別する）。自動の旅行でなければ null */
  editSummaryFor: (local: string) => FxText | null;
  /**
   * 自動の旅行の L の変更（trip-edit の保存）：旅行の自動の値を消して L を変え、保存済みの値で組み直す。
   * `willBeActive`＝この保存で使用中にする（使用中でない旅行の注は「使用中にした後に入れ直します」）
   */
  changeLocal: (newLocal: CurrencyCode, willBeActive?: boolean) => Promise<{ view: FxLocalChangeView; changed: boolean; failure: boolean; notice: FxText | null }>;
  /** 手動に切り替える（自動の旅行・R3。どのプランでも）。書けなければ理由の文 */
  switchToManual: (manualRate: number) => Promise<FxScreenNotice>;
  /** 出所の行（rate-setup の自動の旅行） */
  describeProvenance: (resolved: ResolvedTripRate | null) => FxProvenanceLines | null;
  /** 7日超を確かめる（「古いことを承知で使う」）。旅行の取得日時を渡す */
  confirmStale: (fetchedAt: string | null) => void;
  /** R3 のバナー（rate-setup） */
  mixed: (resolved: ResolvedTripRate | null) => FxMixedBanner | null;
  /** 確認（急変・目安から外れる値）。**確認待ちの旅行が今の使用中の旅行の時だけ**。違う旅行・旅行が変わった時は null＝画面は閉じる */
  confirm: FxConfirmView | null;
  /** 確認の文（レートは表示用に丸める）。`confirm` が null の時は null */
  confirmSentence: FxText | null;
  decideConfirm: (decision: 'use' | 'keep' | 'manual') => Promise<FxScreenNotice>;
  /** 自動の旅行の「再取得」の入口（rate-setup）。押せるかは `describeRefetch`（サービスの判断と同じ） */
  refetchEntry: FxRefetchEntry;
  /** 「再取得」を押した時：手動の取得を1回（単一実行・間隔はサービスの守り）。結果の文を返す。同じ tick の2度押し・取得中は何もしない */
  refetch: () => Promise<FxScreenNotice>;
  /** 通信しない反映（保存済みの値で旅行を組み直す）。入口が出せない間は何もしない。投げない */
  refreshStored: () => Promise<void>;
  /** 旅行の通貨の組を書き換えた後：この旅行の前の組の確認待ちを捨ててから `refreshStored`。投げない */
  refreshAfterPairChange: () => Promise<void>;
  /**
   * 端末の状態（同意・保存済みの値・最後の試み）を読み直す（W-10c）：同意の画面から戻った時に、同意が書かれたかを見直す。**読むだけ**で書かない・通信しない。
   * 入口が出せない間は何もしない。投げない。identity は変わらない（画面の `useFocusEffect` に渡せる）
   */
  reloadStored: () => Promise<void>;
  /**
   * 基準通貨の変更（trip-edit）：新しい組（旅行の今の L・`home`）の値を、保存してある値から作る。**読むだけ・通信しない**。
   * 入口が出せない・読めない時は null。使ってよい値かは呼び手が決める。投げない
   */
  storedValueForHome: (home: CurrencyCode) => Promise<FxCreateValue | null>;
};

const NONE: FxScreenNotice = { notice: null, failure: false };

type StoredState = { loaded: boolean; consent: FxConsentState; snapshot: FxSnapshotInfo | null; lastAttemptAt: string | null };
const INITIAL_STORED: StoredState = { loaded: false, consent: 'none', snapshot: null, lastAttemptAt: null };

/** 端末の状態の読み（`readView()`）から、この hook が持つ分（同意・保存済みの値の出所と日時・最後の試み）を取る */
function storedFrom(view: { consent: Parameters<typeof consentStateOf>[0]; snapshot: FxSnapshot | null; state: { lastAttemptAt: string | null } }): StoredState {
  return {
    loaded: true,
    consent: consentStateOf(view.consent),
    snapshot: view.snapshot === null ? null : { provider: view.snapshot.provider, fetchedAt: view.snapshot.fetchedAt, receivedAt: view.snapshot.receivedAt },
    lastAttemptAt: view.state.lastAttemptAt,
  };
}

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
  const [stored, setStored] = useState<StoredState>(INITIAL_STORED);
  const [busy, setBusy] = useState(false);
  const pending = useFxStore((s) => s.pendingSurge);
  const staleConfirmed = useStaleConfirmed(trip);
  // 手入力と「古いことを承知で使う」は、プランでなく旅行の行だけで決める（通信する物だけが `enabled`）
  const autoRow = trip !== null && isAutoTrip(trip);

  // 最新の関数を effect から呼ぶ（effect の依存に入れて、描画のたびに通信し直さない）
  const refreshRef = useRef(fx.refresh);
  const actionsRef = useRef(actions);
  // 描画の最中でなく、描画の後（commit 後）に最新へ差し替える。下の effect より前に置く（同じ描画の中で先に走る）
  useEffect(() => {
    refreshRef.current = fx.refresh;
    actionsRef.current = actions;
  });

  // 画面が閉じた後は、state を書かない・文を返さない（閉じた画面に Alert を出さない：W-10b2・小-10）
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  // 取得を伴う操作（「自動にする」の準備・「再取得」）の再入を止める。`busy` は state で同じ tick の2度押しを止められない（W-10b2・小-3）
  const busyRef = useRef(false);

  // 通信しない反映（`stored`）の呼び出しは直列にする：前の呼び出しが終わってから次を始める（W-10b2・小-13）。入口が出せない間は何もしない。投げない
  const storedChain = useRef<Promise<void>>(Promise.resolve());
  const runStored = useCallback((): Promise<void> => {
    const next = storedChain.current.then(async () => {
      try {
        // `canShowFxUi()` も try の中（投げても列を止めない・呼び手へ漏らさない：W-10c・小-4）
        if (!actionsRef.current.canShowFxUi()) return;
        await refreshRef.current('stored');
      } catch {
        // 投げない
      }
    });
    storedChain.current = next;
    return next;
  }, []);

  const tripId = trip?.id ?? null;
  // 画面を開いた時・旅行（使用中）が変わった時：端末の状態を読み、保存済みの値で旅行を組み直す（通信しない）。入口が出せない間は何もしない
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    void (async () => {
      try {
        const view = await actionsRef.current.readView();
        if (alive) setStored(storedFrom(view));
        await runStored();
      } catch {
        // 読めなくても画面は今までどおり（入口を出さないだけ）
      }
    })();
    return () => {
      alive = false;
    };
  }, [enabled, tripId, runStored]);

  const refreshStored = runStored;
  const refreshAfterPairChange = useCallback(async (): Promise<void> => {
    if (useFxStore.getState().pendingSurge?.tripId === tripId) useFxStore.getState().clearPendingSurge();
    await runStored();
  }, [tripId, runStored]);

  // 端末の状態の読み直し（読むだけ）。画面を閉じた後・入口が出せない間は何もしない
  const reloadStored = useCallback(async (): Promise<void> => {
    try {
      if (!actionsRef.current.canShowFxUi()) return;
      const view = await actionsRef.current.readView();
      if (aliveRef.current) setStored(storedFrom(view));
    } catch {
      // 読めなくても今の表示のまま
    }
  }, []);

  async function storedValueForHome(home: CurrencyCode): Promise<FxCreateValue | null> {
    if (!enabled || trip === null) return null;
    try {
      const view = await actions.readView();
      return pairValueForCreate(view.snapshot, trip.base_currency, home, new Date(), { allowMock: actions.allowMock() });
    } catch {
      return null;
    }
  }

  const loaded = enabled && stored.loaded;
  const mixedRow = trip !== null && isMixedRow(trip, manualRate);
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
    allowAutoRow: mixedRow,
  });
  const editPlan: FxTripEditPlan =
    trip === null
      ? { auto: false, showAutoSummary: false, summary: null, mixed: false, toRateSetup: null }
      : describeTripEditAuto({ enabled, trip, isActive: trip.id === activeTripId, manualRate: typeof manualRate === 'number' ? manualRate : null });
  const refetchEntry = describeRefetchEntry({
    enabled,
    loaded,
    busy,
    trip,
    plan: fx.tier,
    consent: stored.consent,
    device,
    snapshot: stored.snapshot,
    lastAttemptAt: stored.lastAttemptAt,
    now: new Date(),
  });

  async function prepareSwitchToAuto(): Promise<FxSwitchPrepared> {
    if (!enabled || trip === null || !switchEntry.enabled) return { kind: 'blocked', notice: switchEntry.reason };
    if (busyRef.current) return { kind: 'blocked', notice: null };
    busyRef.current = true;
    setBusy(true);
    const closed = (): FxSwitchPrepared => ({ kind: 'blocked', notice: null });
    try {
      const local = trip.base_currency;
      const home = normalizeHomeCurrency(trip.target_currency);
      const now = (): Date => new Date();
      const allowMock = actions.allowMock();
      let view = await actions.readView();
      let consent = consentStateOf(view.consent);
      const makeValue = (snapshot: FxSnapshot | null) => pairValueForCreate(snapshot, local, home, now(), { allowMock });
      let value = view.snapshot === null ? null : makeValue(view.snapshot);
      let fetchStatus: FxCreateFetchStatus = 'value';
      let staleDays: number | null = null;
      // 保存済みの値が無い・古すぎる（14日超）・古いことの確認が要る（8〜13日前）時だけ、利用者が押した手動の取得（通信は1回）。
      // 取得が失敗した時、8〜13日前の保存済みの値があれば、今までどおりその値で確認を出す（W-10b2・中-3）
      if (needsFetchForSwitch(value)) {
        const before = value;
        const result = await fx.refresh('manual');
        const read = readRefreshResult('manual', result);
        view = await actions.readView();
        if (!aliveRef.current) return closed();
        // 取得の後の端末の状態を、この画面の状態へ写す（同意が取り消された・保存済みの値が入れ替わった後も、入口の表示が古いままにならない：W-10c・小-1）
        setStored(storedFrom(view));
        consent = consentStateOf(view.consent);
        value = view.snapshot === null ? null : makeValue(view.snapshot);
        fetchStatus = fetchStatusAfterRun(result.status, view.snapshot !== null);
        if (read.askConsent) return { kind: 'blocked', notice: fxText(FX_KEYS.switchNeedsConsent) };
        if (fetchStatus === 'failed' && keepsStoredValueOnFetchFailure(before)) {
          value = before;
          fetchStatus = 'value';
          // 取り直せなかった古い値で確認を出す時は、確認の文にその古さを1行足す（W-10c・小-3）
          staleDays = staleDaysOfValue(before, now());
        }
      }
      if (!aliveRef.current) return closed();
      const flow = describeCreateFlow({ plan: fx.tier, consent, device, fetch: fetchStatus, value });
      return planSwitchPrepared({ flow, value, previousManualRate: switchEntry.view.previousManualRate, local, home, staleDays });
    } catch {
      return aliveRef.current ? { kind: 'notice', notice: fxText(FX_KEYS.createFailed), failure: true } : closed();
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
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

  async function changeLocal(newLocal: CurrencyCode, willBeActive = false) {
    const home = trip === null ? 'JPY' : normalizeHomeCurrency(trip.target_currency);
    const view = describeLocalChange({ newLocal, home });
    if (!(enabled || autoRow) || trip === null) return { view, changed: false, failure: false, notice: null };
    try {
      const changed = await ops.changeAutoTripLocalCurrency(trip.id, newLocal, view.value);
      if (!changed) {
        // 名前・予算・日付は先に保存済み：L の変更だけが書けなかった（「保存できませんでした」と言い切らない：W-10b2・小-12）
        return { view, changed: false, failure: true, notice: fxText(FX_KEYS.editLocalNotApplied) };
      }
      // L を変えた後：保存済みの値から組み直す（国内になる時は呼ばない）
      if (view.refreshStored) void refreshStored();
      return { view, changed: true, failure: false, notice: describeLocalChangeNotice(view.noticeKey, trip.id === activeTripId || willBeActive) };
    } catch {
      return { view, changed: false, failure: true, notice: fxText(FX_KEYS.editLocalNotApplied) };
    }
  }

  async function switchToManual(manualRateValue: number): Promise<FxScreenNotice> {
    if (!(enabled || autoRow) || trip === null) return NONE;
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

  async function refetch(): Promise<FxScreenNotice> {
    if (!enabled || trip === null || !refetchEntry.enabled || busyRef.current) return NONE;
    busyRef.current = true;
    setBusy(true);
    try {
      // 通信は押した時の1回だけ。単一実行・間隔（キャッシュ1時間・最後の試みから60秒）はサービスの守りを通す
      const result = await fx.refresh('manual');
      const read = readRefreshResult('manual', result);
      const view = await actions.readView();
      if (!aliveRef.current) return NONE;
      setStored(storedFrom(view));
      // 間隔の内側で通信しなかった時の「{time}以降に再取得できます」：読み直した最新の状態から、サービスと同じ間隔で次に押せる時刻を出す（W-10c・小-2）
      const next = describeRefetch({
        plan: fx.tier,
        consent: consentStateOf(view.consent),
        device,
        fetching: false,
        snapshot: storedFrom(view).snapshot,
        state: view.state,
        now: new Date(),
      });
      const n = describeRefetchNotice(read, next.nextPressableAt, oldFetchedAt(result, new Date()));
      return { notice: n.notice, failure: n.failure };
    } catch {
      return aliveRef.current ? { notice: fxText(FX_KEYS.createFailed), failure: true } : NONE;
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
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
    editSummaryFor: (local) =>
      trip !== null && editPlan.auto ? describeEditSummary({ local, home: normalizeHomeCurrency(trip.target_currency), mixed: editPlan.mixed }) : null,
    changeLocal,
    switchToManual,
    describeProvenance: (resolved) => ((enabled || autoRow) && resolved !== null ? describeProvenanceLines(resolved, { now: new Date(), staleConfirmed, canFetch: enabled }) : null),
    confirmStale: (fetchedAt) => {
      if (!(enabled || autoRow) || trip === null || fetchedAt === null) return;
      useFxStore.getState().confirmStale(trip.id, fetchedAt);
    },
    mixed: (resolved) => {
      if (!enabled || resolved === null) return null;
      const banner = describeMixedBanner(resolved, { plan: fx.tier, consent: stored.consent, device });
      return banner.show ? banner : null;
    },
    confirm: confirmShown,
    confirmSentence: confirmShown === null ? null : describeConfirmSentence(confirmShown),
    decideConfirm,
    refetchEntry,
    refetch,
    refreshStored,
    refreshAfterPairChange,
    reloadStored,
    storedValueForHome,
  };
}
