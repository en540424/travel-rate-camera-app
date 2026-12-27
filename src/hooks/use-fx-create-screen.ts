/**
 * 旅行の作成画面（`trip-create.tsx`）の「参考レートを取得」の hook（GX-14・設計書 §4-4）。判断は `lib/fx/fx-create-screen-core.ts`。
 *
 * - **取得の入口を出すのは `useFxActions().canShowFxUi()` が真・基準通貨が決まっている・国内でない時だけ**。偽の間は端末の状態を読まず・通信しない
 * - **通信は「参考レートを取得」を押した時の `useFx().refresh('create')` だけ**（同意・間隔はサービスの守り）。通貨や基準通貨を選んだだけでは通信せず、値も入れない
 * - 取得した値は今の（L・H）のもの。**組が変わったら消し**、取得の途中の結果も捨てる（世代の番号）。画面を離れた時・作成を押した時も、途中の結果を捨てる
 * - 選んだ後に Pro が切れても、画面に出ている値は残す（新しい取得だけを止める）
 * - 同意は書かない（同意の画面の「同意する」だけが書く）。戻った時は `reloadStored()`（読み直すだけ。勝手に取得しない）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { CurrencyCode } from '@/constants/currencies';
import { useFx } from '@/hooks/use-fx';
import { useFxActions } from '@/hooks/use-fx-actions';
import { acceptPicked, describePicked, isSamePair, pickedFromValue, takeForCreate, type FxCreateTake, type FxPicked } from '@/lib/fx/fx-create-screen-core';
import {
  consentStateOf,
  describeCreateFlow,
  deviceOf,
  FX_KEYS,
  pairValueForCreate,
  readRefreshResult,
  type FxConsentState,
} from '@/lib/fx/fx-screen-core';
import { fetchStatusAfterRun, fxText, type FxText } from '@/lib/fx/fx-trip-screen-core';

export type FxCreateScreen = {
  /** 「参考レートを取得」のボタン。出さない時は null */
  fetchButton: { enabled: boolean; label: FxText } | null;
  /** 同意が無い間の理由と、同意の画面へ進む入口の文 */
  consent: { reason: FxText; link: FxText } | null;
  /** 今の（L・H）の取得した値。無ければ null */
  picked: { useAuto: boolean; lines: FxText[]; useLabel: FxText; manualLabel: FxText } | null;
  /** 取得の失敗・組が無い・古すぎる */
  notice: FxText | null;
  /** 「自動の値で作る」を選んでいる時のレート（丸めていない値）。手入力の時は null */
  autoRate: number | null;
  /** 「参考レートを取得」を押した（通信はここだけ） */
  requestRate: () => Promise<void>;
  chooseAuto: () => void;
  chooseManual: () => void;
  /** 作る直前の判断。`stop` の時は画面の値・文を直してから返す */
  take: () => FxCreateTake;
  /** 取得の途中の結果を使わない（作成を押した時・画面を離れた時）。identity は変わらない */
  discardPending: () => void;
  /** 端末の状態（同意）を読み直す。読むだけ。identity は変わらない */
  reloadStored: () => Promise<void>;
};

type Result = { pair: string; picked: FxPicked | null; noticeKey: string | null };

export function useFxCreateScreen(input: {
  local: CurrencyCode;
  /** 基準通貨。読み込みの前・未選択は null */
  home: CurrencyCode | null;
  domestic: boolean;
}): FxCreateScreen {
  const { local, home, domestic } = input;
  const actions = useFxActions();
  const fx = useFx();
  const device = deviceOf(Platform.OS, __DEV__);
  const available = home !== null && !domestic;
  const enabled = actions.canShowFxUi() && available;
  const pair = `${local}/${home ?? ''}`;

  const [stored, setStored] = useState<{ loaded: boolean; consent: FxConsentState }>({ loaded: false, consent: 'none' });
  const [result, setResult] = useState<Result>({ pair, picked: null, noticeKey: null });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // 取得の世代：組の変化・画面を離れる・作成で進め、古い世代の結果は使わない
  const genRef = useRef(0);
  const aliveRef = useRef(true);
  const actionsRef = useRef(actions);
  const availableRef = useRef(available);
  useEffect(() => {
    actionsRef.current = actions;
    availableRef.current = available;
  });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const reloadStored = useCallback(async (): Promise<void> => {
    try {
      // 国内・基準通貨が未決定の画面では、戻って来ても読まない
      if (!availableRef.current || !actionsRef.current.canShowFxUi()) return;
      const view = await actionsRef.current.readView();
      if (aliveRef.current) setStored({ loaded: true, consent: consentStateOf(view.consent) });
    } catch {
      // 読めない間は、取得のボタンを出さない
    }
  }, [setStored]);
  useEffect(() => {
    if (enabled) void reloadStored();
  }, [enabled, reloadStored]);

  // 組が変わったら、値を消して、途中の取得も捨てる（元の組へ戻しても、前の値は戻らない）
  if (result.pair !== pair) setResult({ pair, picked: null, noticeKey: null });
  useEffect(() => {
    genRef.current += 1;
  }, [pair]);

  const discardPending = useCallback(() => {
    genRef.current += 1;
  }, []);

  // 描画の時にも組を見る（effect が消すより前の描画で、前の組の値を使わない）
  const current = result.pair === pair && available ? result : null;
  const picked = current !== null && current.picked !== null && isSamePair(current.picked, local, home) ? current.picked : null;

  const flow = describeCreateFlow({ plan: fx.tier, consent: stored.consent, device, fetch: busy ? 'fetching' : 'none', value: null });
  const shown = enabled && stored.loaded && flow.fetchButton.shown;
  const needsConsent = shown && flow.phase === 'need_consent';

  async function requestRate(): Promise<void> {
    if (!shown || needsConsent || home === null || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    genRef.current += 1;
    const gen = genRef.current;
    const stale = (): boolean => !aliveRef.current || gen !== genRef.current;
    setResult({ pair, picked: null, noticeKey: null });
    try {
      const run = await fx.refresh('create');
      if (stale()) return;
      // 使用中の旅行への反映の結果は、この画面では知らせない（別の旅行の話）
      const read = readRefreshResult('create', run);
      const view = await actions.readView();
      if (stale()) return;
      const consent = consentStateOf(view.consent);
      setStored({ loaded: true, consent });
      if (read.askConsent || consent !== 'present') return;
      const now = new Date();
      const value = view.snapshot === null ? null : pairValueForCreate(view.snapshot, local, home, now, { allowMock: actions.allowMock() });
      // 失敗の直後（60秒以内）の押し直しは `skipped`／`not_due` になる。失敗が残っている間は、取り直せていない扱いにする（成功で 0 に戻る）
      const failed =
        fetchStatusAfterRun(run.status, view.snapshot !== null) === 'failed' || (run.status === 'skipped' && view.state.consecutiveFailures > 0);
      const next = pickedFromValue(value, failed);
      const noticeKey = failed
        ? FX_KEYS.createFailed
        : value?.status === 'no_pair'
          ? FX_KEYS.createNoPair
          : value?.status === 'unusable'
            ? FX_KEYS.createUnusable
            : null;
      setResult({ pair, picked: next, noticeKey });
    } catch {
      if (!stale()) setResult({ pair, picked: null, noticeKey: FX_KEYS.createFailed });
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  }

  function chooseAuto(): void {
    if (picked === null) return;
    const next = acceptPicked(picked, new Date());
    setResult({ pair, picked: next, noticeKey: next === null ? FX_KEYS.createUnusable : (current?.noticeKey ?? null) });
  }

  function chooseManual(): void {
    if (picked === null) return;
    setResult({ pair, picked: { ...picked, useAuto: false }, noticeKey: current?.noticeKey ?? null });
  }

  function take(): FxCreateTake {
    if (home === null) return { kind: 'manual' };
    const taken = takeForCreate(picked, local, home, new Date());
    if (taken.kind === 'stop') setResult({ pair, picked: taken.next, noticeKey: taken.noticeKey });
    return taken;
  }

  const lines = picked === null ? [] : describePicked(picked, new Date());
  return {
    fetchButton: shown ? { enabled: !busy && !needsConsent, label: fxText(busy ? FX_KEYS.createFetching : FX_KEYS.createFetch) } : null,
    consent: needsConsent ? { reason: fxText(FX_KEYS.switchNeedsConsent), link: fxText(FX_KEYS.consentOpen) } : null,
    picked:
      picked === null
        ? null
        : {
            useAuto: picked.useAuto,
            lines,
            useLabel: fxText(FX_KEYS.createUseValue, { local: picked.value.local, rate: lines[0]?.params?.rate ?? picked.value.rate, home: picked.value.home, date: picked.value.date }),
            manualLabel: fxText(FX_KEYS.createEnterManually),
          },
    notice: current !== null && current.noticeKey !== null ? fxText(current.noticeKey) : null,
    autoRate: picked !== null && picked.useAuto ? picked.value.rate : null,
    requestRate,
    chooseAuto,
    chooseManual,
    take,
    discardPending,
    reloadStored,
  };
}
