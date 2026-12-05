/**
 * 為替の「設定の画面」（`app/fx-settings.tsx`）の hook（W-10c・設計書 §4-14 (14)）。
 *
 * - **入口を出してよいのは `canShowFxUi()` の時だけ**（この環境で取得を使え・出所が設定されていて・Pro 以上）。偽の間は何も読まず・書かず・通信しない
 * - **同意を書かない**（`saveConsent` は同意の画面の「同意する」だけ）。ここで書くのは、同意の**取り消し**（`revokeConsent`）と**定期更新の切り替え**（`setPeriodicUpdate`）だけ。
 *   「自動で取得する」を on にする操作は、書かずに同意の画面へ進ませる（`toggleAutoFetch` が `'consent'` を返す）。読んだ設定をそのまま書き戻さない
 * - 書き込みは1つずつ（`busyRef` で同じ tick の2度押し・書いている間の別の書き込みを止める）。**結果に関わらず、書いた後に必ず `readView()` を読み直す**（失敗の後に書き込みが遅れて届くことがある）
 * - 取り消しが書けなかった時（`none_until_restart`）は `fx.consent.revokeFailed`（「このアプリを開いている間は取得しません」を含む）を出し、画面の同意の状態は読み直した結果（このアプリが動いている間は同意なし）
 * - 保存してある定期更新の値が読めない（`null`）時は、値を出さず操作もさせない（`describeSettingsScreen`）
 * - 画面が閉じた後は state を書かない
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useFx } from '@/hooks/use-fx';
import { useFxActions } from '@/hooks/use-fx-actions';
import { consentStateOf, deviceOf, type FxConsentState, type FxSnapshotInfo } from '@/lib/fx/fx-screen-core';
import {
  describeSettingsScreen,
  describeSettingsWrite,
  type FxScreenStoredState,
  type FxSettingsScreenView,
  type FxSettingsWriteOutcome,
} from '@/lib/fx/fx-settings-screen-core';
import type { FxText } from '@/lib/fx/fx-trip-screen-core';

export type FxSettingsScreen = {
  enabled: boolean;
  loaded: boolean;
  busy: boolean;
  view: FxSettingsScreenView;
  /** 最後の書き込みの文（失敗の文など）。無ければ空 */
  notice: { lines: FxText[]; failure: boolean };
  /**
   * 「自動で取得する」の操作。**off（取り消し）は書く**（`revokeConsent`）。**on は書かずに `'consent'`（同意の画面へ進む）を返す**。
   * 書き込み中・出せない時は `'blocked'`。書けた＝`'done'`・書けなかった＝`'failed'`
   */
  toggleAutoFetch: (next: boolean) => Promise<'consent' | 'done' | 'failed' | 'blocked'>;
  /** 定期更新の切り替え（Pro+ で同意がある時・値が読めている時だけ）。書けた＝`'done'` */
  setPeriodic: (on: boolean) => Promise<'done' | 'failed' | 'blocked'>;
  /** 端末の状態を読み直す（読むだけ）。入口が出せない間は何もしない。投げない */
  reload: () => Promise<void>;
};

type SettingsStored = {
  loaded: boolean;
  consent: FxConsentState;
  periodicUpdate: boolean | null;
  state: FxScreenStoredState;
  snapshot: FxSnapshotInfo | null;
};
const INITIAL: SettingsStored = { loaded: false, consent: 'none', periodicUpdate: null, state: null, snapshot: null };
const NO_NOTICE = { lines: [] as FxText[], failure: false };

export function useFxSettingsScreen(): FxSettingsScreen {
  const actions = useFxActions();
  const fx = useFx();
  const enabled = actions.canShowFxUi();
  const device = deviceOf(Platform.OS, __DEV__);
  const [stored, setStored] = useState<SettingsStored>(INITIAL);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(NO_NOTICE);

  const actionsRef = useRef(actions);
  const viewRef = useRef<FxSettingsScreenView | null>(null);
  useEffect(() => {
    actionsRef.current = actions;
  });
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const busyRef = useRef(false);

  const reload = useCallback(async (): Promise<void> => {
    try {
      if (!actionsRef.current.canShowFxUi()) return;
      const view = await actionsRef.current.readView();
      if (!aliveRef.current) return;
      setStored({
        loaded: true,
        consent: consentStateOf(view.consent),
        periodicUpdate: view.periodicUpdate,
        state: view.state,
        snapshot: view.snapshot === null ? null : { provider: view.snapshot.provider, fetchedAt: view.snapshot.fetchedAt, receivedAt: view.snapshot.receivedAt },
      });
    } catch {
      // 読めなくても今の表示のまま
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void reload();
  }, [enabled, reload]);

  const view = describeSettingsScreen({
    enabled,
    loaded: enabled && stored.loaded,
    plan: fx.tier,
    consent: stored.consent,
    device,
    periodicUpdate: stored.periodicUpdate,
    state: stored.state,
    snapshot: stored.snapshot,
    now: new Date(),
  });
  // 最新の見え方は、描画の後（commit 後）に差し替える（押した時に見る。描画の最中に ref を書かない）
  useEffect(() => {
    viewRef.current = view;
  });

  /** 設定の書き込み1回。結果の文を出し、結果に関わらず読み直す */
  async function runWrite(kind: 'revoke' | 'periodic', write: () => Promise<FxSettingsWriteOutcome>): Promise<'done' | 'failed'> {
    busyRef.current = true;
    setBusy(true);
    try {
      if (aliveRef.current) setNotice(NO_NOTICE);
      let outcome: FxSettingsWriteOutcome;
      try {
        outcome = await write();
      } catch {
        outcome = { ok: false, reason: 'write_failed' };
      }
      const w = describeSettingsWrite(kind, outcome);
      if (aliveRef.current) setNotice({ lines: w.lines, failure: w.failure });
      await reload();
      return w.done ? 'done' : 'failed';
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  }

  async function toggleAutoFetch(next: boolean): Promise<'consent' | 'done' | 'failed' | 'blocked'> {
    const a = actionsRef.current;
    const v = viewRef.current;
    if (busyRef.current || !a.canShowFxUi() || v === null || !v.available || !v.autoFetch.shown || !v.autoFetch.enabled) return 'blocked';
    // on にする操作は同意を書かない：同意の画面へ進むだけ（同意は「同意する」だけが書く）
    if (next) return 'consent';
    return runWrite('revoke', () => a.revokeConsent());
  }

  async function setPeriodic(on: boolean): Promise<'done' | 'failed' | 'blocked'> {
    const a = actionsRef.current;
    const v = viewRef.current;
    if (busyRef.current || !a.canShowFxUi() || v === null || v.periodic.control !== 'switch') return 'blocked';
    return runWrite('periodic', () => a.setPeriodicUpdate(on === true));
  }

  return {
    enabled,
    loaded: enabled && stored.loaded,
    busy,
    view,
    notice,
    toggleAutoFetch,
    setPeriodic,
    reload,
  };
}
