/**
 * 旅行の作成画面（`trip-create.tsx`）の「参考レートを取得」の hook（GX-14・設計書 §4-4）。判断は `lib/fx/fx-create-screen-core.ts`。
 *
 * - **取得の入口を出すのは `useFxActions().canShowFxUi()` が真・基準通貨が決まっている・国内でない時だけ**。偽の間は端末の状態を読まず・通信しない
 * - **通信は「参考レートを取得」を押した時の `useFx().refresh('create')` だけ**（同意・間隔はサービスの守り）。通貨や基準通貨を選んだだけでは通信せず、値も入れない
 * - 取得した値は今の（L・H）のもの。**組が変わったら消し**、取得の途中の結果も捨てる（世代の番号）。画面を離れた時も、途中の結果を捨てる（取得の途中は作成できない）
 * - 選んだ後に Pro が切れても、画面に出ている値は残す（新しい取得だけを止める）
 * - 同意は書かない（同意の画面の「同意する」だけが書く）。戻った時は `reloadStored()`（読み直すだけ。勝手に取得しない）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { CurrencyCode } from '@/constants/currencies';
import { useFx } from '@/hooks/use-fx';
import { useFxScreenReads } from '@/hooks/use-fx-actions';
import { acceptPicked, createRunObtained, describePicked, isSamePair, isUpToDate, pickedFromValue, takeForCreate, type FxCreateTake, type FxPicked } from '@/lib/fx/fx-create-screen-core';
import {
  consentStateOf,
  describeCreateFlow,
  deviceOf,
  FX_KEYS,
  pairValueForCreate,
  readRefreshResult,
  type FxConsentState,
} from '@/lib/fx/fx-screen-core';
import { fxText, type FxText } from '@/lib/fx/fx-trip-screen-core';

export type FxCreateScreen = {
  /** 「参考レートを取得」のボタン。出さない時は null */
  fetchButton: { enabled: boolean; label: FxText } | null;
  /** 同意が無い間の理由と、同意の画面へ進む入口の文 */
  consent: { reason: FxText; link: FxText } | null;
  /** 今の（L・H）の取得した値。無ければ null */
  picked: { useAuto: boolean; lines: FxText[]; useLabel: FxText; manualLabel: FxText } | null;
  /** 取得の失敗・組が無い・古すぎる・選んだ値が古くなった */
  notice: FxText | null;
  /** 読み上げる文（知らせ・取得できた値）。`sayToken` は起きた回ごとに替わる */
  say: FxText | null;
  sayToken: number;
  /** 取得の途中（作成を押せない） */
  busy: boolean;
  /** `busy` の、描画を待たない版（同じ描画の押下を止める） */
  isFetching: () => boolean;
  /** 「自動の値で作る」を選んでいる時のレート（丸めていない値）。手入力の時は null */
  autoRate: number | null;
  /** 「参考レートを取得」を押した（通信はここだけ） */
  requestRate: () => Promise<void>;
  chooseAuto: () => void;
  chooseManual: () => void;
  /** 作る直前の判断。`stop` の時は画面の値・文を直してから返す */
  take: () => FxCreateTake;
  /** 取得の途中の結果を使わない（画面を離れた時）。identity は変わらない */
  discardPending: () => void;
  /** 端末の状態（同意）を読み直す。読むだけ。identity は変わらない */
  reloadStored: () => Promise<void>;
};

type Result = { pair: string; picked: FxPicked | null; notice: FxText | null; say: FxText | null; sayToken: number };

export function useFxCreateScreen(input: {
  local: CurrencyCode;
  /** 基準通貨。読み込みの前・未選択は null */
  home: CurrencyCode | null;
  domestic: boolean;
}): FxCreateScreen {
  const { local, home, domestic } = input;
  const actions = useFxScreenReads();
  const fx = useFx();
  const device = deviceOf(Platform.OS, __DEV__);
  const available = home !== null && !domestic;
  const enabled = actions.canShowFxUi() && available;
  const pair = `${local}/${home ?? ''}`;

  const [stored, setStored] = useState<{ loaded: boolean; consent: FxConsentState }>({ loaded: false, consent: 'none' });
  const [result, setResult] = useState<Result>({ pair, picked: null, notice: null, say: null, sayToken: 0 });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // 取得の世代：組の変化・画面を離れる・次の取得で進め、古い世代の結果は使わない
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
  if (result.pair !== pair) {
    setResult({ pair, picked: null, notice: null, say: null, sayToken: result.sayToken });
    setBusy(false);
  }
  /** 途中の取得を捨てる。取得の途中の扱いも解く（もう一度押せる・作成を止めない） */
  const discardPending = useCallback(() => {
    genRef.current += 1;
    busyRef.current = false;
    setBusy(false);
  }, [setBusy]);
  // 組の変化：表示（値と `busy`）は上の描画の時の置き直しが解く。ここは世代と ref だけ
  useEffect(() => {
    genRef.current += 1;
    busyRef.current = false;
  }, [pair]);
  const isFetching = useCallback(() => busyRef.current, []);

  /** 結果を置く。`say` を渡した時だけ読み上げる（選び直しだけでは読み直さない） */
  function put(next: FxPicked | null, notice: FxText | null, say: FxText | null = null): void {
    setResult((prev) => ({
      pair,
      picked: next,
      notice,
      say: say ?? (notice === null ? prev.say : null),
      sayToken: say === null ? prev.sayToken : prev.sayToken + 1,
    }));
  }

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
    const pressedAt = Date.now();
    setResult((prev) => ({ pair, picked: null, notice: null, say: null, sayToken: prev.sayToken }));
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
      const failed = !createRunObtained(run, { consecutiveFailures: view.state.consecutiveFailures, receivedAt: view.snapshot?.receivedAt ?? null }, pressedAt);
      const next = pickedFromValue(value, failed);
      const noticeKey = failed
        ? FX_KEYS.createFailed
        : value?.status === 'no_pair'
          ? FX_KEYS.createNoPair
          : // 値はあるのに出せない（取得日時が DB へ書けない形）も「使えない」
            value !== null && next === null
            ? FX_KEYS.createUnusable
            : null;
      const notice = noticeKey === null ? null : fxText(noticeKey);
      put(next, notice, notice ?? (next === null ? null : describePicked(next, now)[0]));
    } catch {
      const notice = fxText(FX_KEYS.createFailed);
      if (!stale()) put(null, notice, notice);
    } finally {
      // 捨てた取得は、`discardPending` が解いてある（後から押した取得の途中を消さない）
      if (!stale()) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  function chooseAuto(): void {
    if (picked === null) return;
    const next = acceptPicked(picked, new Date());
    if (next === null) {
      const notice = fxText(FX_KEYS.createUnusable);
      put(null, notice, notice);
      return;
    }
    // 7日超を承知で選んだ時は、作った後に確かめるまで使われない事を読み上げる
    put(next, current?.notice?.key === FX_KEYS.createBecameOld ? null : (current?.notice ?? null), next.acceptedOld ? (describePicked(next, new Date()).find((l) => l.key === FX_KEYS.createOldUnused) ?? null) : null);
  }

  function chooseManual(): void {
    if (picked === null) return;
    put({ ...picked, useAuto: false }, current?.notice ?? null);
  }

  function take(): FxCreateTake {
    if (home === null) return { kind: 'manual' };
    const taken = takeForCreate(picked, local, home, new Date());
    if (taken.kind === 'stop') put(taken.next, taken.notice, taken.notice);
    return taken;
  }

  const lines = picked === null ? [] : describePicked(picked, new Date());
  // 目安の中の新しい値が出ている間は、取り直しても同じ値なので、ボタンを出さない（ボタンと文を増やさない）
  const upToDate = picked !== null && isUpToDate(picked, new Date());
  return {
    fetchButton: shown && !upToDate ? { enabled: !busy && !needsConsent, label: fxText(busy ? FX_KEYS.createFetching : FX_KEYS.createFetch) } : null,
    consent: needsConsent ? { reason: fxText(FX_KEYS.switchNeedsConsent), link: fxText(FX_KEYS.consentOpen) } : null,
    picked:
      picked === null
        ? null
        : {
            useAuto: picked.useAuto,
            lines,
            useLabel: fxText(FX_KEYS.createUseValue),
            manualLabel: fxText(FX_KEYS.createEnterManually),
          },
    notice: current?.notice ?? null,
    say: current?.say ?? null,
    sayToken: result.sayToken,
    busy,
    isFetching,
    autoRate: picked !== null && picked.useAuto ? picked.value.rate : null,
    requestRate,
    chooseAuto,
    chooseManual,
    take,
    discardPending,
    reloadStored,
  };
}
