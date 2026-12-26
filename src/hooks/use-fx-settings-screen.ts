/**
 * 為替の「設定の画面」（`app/fx-settings.tsx`）の hook（W-10c・設計書 §4-14 (14)）。
 *
 * - **画面を出してよいのは `canShowFxSettings()` の時だけ**（この環境で取得を使え・出所が設定されている。**プランを見ない**：Human の決定 2026-12-05＝Free へ下がった後も同意を撤回できる）。
 *   偽の間（Web の本番・出所が設定されていない Build）は何も読まず・書かず・通信しない。**この門へ「同意がある」を入れない**（撤回が書けた瞬間に画面が空になる・
 *   撤回の保存に失敗して同意が none と読まれる間は、`revokeRetry` の再試行ができなくなる）。**Pro 以上の操作（「自動で取得する」を on にする・定期更新）の門は `canShowFxUi()` のまま**（Free は新たに同意しない）
 * - **同意を書かない**（`saveConsent` は同意の画面の「同意する」だけ）。ここで書くのは、同意の**取り消し**（`revokeConsent`）と**定期更新の切り替え**（`setPeriodicUpdate`）だけ。
 *   「自動で取得する」を on にする操作は、書かずに同意の画面へ進ませる（`toggleAutoFetch` が `'consent'` を返す）。読んだ設定をそのまま書き戻さない
 * - 書き込みは1つずつ（`busyRef` で同じ tick の2度押し・書いている間の別の書き込みを止める）。**結果に関わらず、書いた後に必ず `readView()` を読み直す**（失敗の後に書き込みが遅れて届くことがある）
 * - 取り消しが書けなかった時（`none_until_restart`）は `fx.consent.revokeFailed`（「このアプリを開いている間は取得しません」を含む）を出し、画面の同意の状態は読み直した結果（このアプリが動いている間は同意なし）
 * - 保存してある定期更新の値が無い・読めない（`null`。両者は区別できない）時は、値を出さず操作もさせず、「設定されていません」と「定期更新を設定する」（同意の画面へ進むだけ。`openPeriodicSetup`）を出す
 * - **最後の書き込みの文は、読み直した状態と食い違ったら消す**（`isSettingsNoticeStale`。取り消しの失敗の文は、同意し直したら消える・定期更新の失敗の文は、値が変わったら消える。W-10c 検品・中-2・小-3）
 * - **読めない時は文を消さない**（置き場が読めない＝「同意なし」と丸めて、定期更新の失敗の文などを消さない。W-10c 検品・小-A）
 * - **取り消しの保存に失敗した文を出している間は、「同意を取り消す」を出し直す**（文が「もう一度お試しください」と言うので、試す操作を出す。文言は変えない＝H-4。W-10c 検品・小-E）
 * - 「次の自動更新」は使用中の旅行が自動の時だけ（定期更新が実際に動く条件。W-10c 検品・小-B）
 * - 読みは**世代つき**：新しい読みを始めたら、古い読みの結果は捨てる（W-10c 検品・小-2）
 * - 画面が閉じた後は state を書かない
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { useFx } from '@/hooks/use-fx';
import { useFxActions } from '@/hooks/use-fx-actions';
import { useTrips } from '@/hooks/use-trips';
import { consentStateOf, deviceOf, type FxConsentState, type FxSnapshotInfo } from '@/lib/fx/fx-screen-core';
import {
  describeSettingsScreen,
  describeSettingsWrite,
  isSettingsNoticeStale,
  type FxScreenStoredState,
  type FxSettingsNoticeBase,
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
   * 「自動で取得する」の操作。**off（取り消し）は書く**（`revokeConsent`。同意が無い時・書き込み中・出せない時は何も書かず `'blocked'`）。**on は書かずに `'consent'`（同意の画面へ進む）を返す**。
   * 書けた＝`'done'`・書けなかった＝`'failed'`
   */
  toggleAutoFetch: (next: boolean) => Promise<'consent' | 'done' | 'failed' | 'blocked'>;
  /** 定期更新の切り替え（Pro+ で同意がある時・値が読めている時だけ）。書けた＝`'done'` */
  setPeriodic: (on: boolean) => Promise<'done' | 'failed' | 'blocked'>;
  /** 「定期更新を設定する」：書かずに `'consent'`（同意の画面へ進む）を返す。出していない時・書き込み中・入口が出せない時は `'blocked'` */
  openPeriodicSetup: () => 'consent' | 'blocked';
  /** 端末の状態を読み直す（読むだけ）。入口が出せない間は何もしない。投げない */
  reload: () => Promise<void>;
};

type SettingsStored = {
  loaded: boolean;
  consent: FxConsentState;
  /** 置き場が読めなかった（`consent` は「同意なし」へ丸めてあるので、別に持つ） */
  consentUnreadable: boolean;
  periodicUpdate: boolean | null;
  state: FxScreenStoredState;
  snapshot: FxSnapshotInfo | null;
};
const INITIAL: SettingsStored = { loaded: false, consent: 'none', consentUnreadable: false, periodicUpdate: null, state: null, snapshot: null };
type SettingsNotice = { lines: FxText[]; failure: boolean; base: FxSettingsNoticeBase | null };
const NO_NOTICE: SettingsNotice = { lines: [], failure: false, base: null };

const PRO_PLUS_OPEN = SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;

export function useFxSettingsScreen(): FxSettingsScreen {
  const actions = useFxActions();
  const fx = useFx();
  const { activeTrip } = useTrips();
  const enabled = actions.canShowFxSettings();
  const device = deviceOf(Platform.OS, __DEV__);
  const [stored, setStored] = useState<SettingsStored>(INITIAL);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<SettingsNotice>(NO_NOTICE);

  const actionsRef = useRef(actions);
  const viewRef = useRef<FxSettingsScreenView | null>(null);
  const storedRef = useRef<SettingsStored>(INITIAL);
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
  // 読みの世代：新しい読みを始めるたびに進め、古い読みの結果は捨てる
  const genRef = useRef(0);

  const reload = useCallback(async (): Promise<void> => {
    try {
      if (!actionsRef.current.canShowFxSettings()) return;
      genRef.current += 1;
      const gen = genRef.current;
      const view = await actionsRef.current.readView();
      if (!aliveRef.current || gen !== genRef.current) return;
      setStored({
        loaded: true,
        consent: consentStateOf(view.consent),
        consentUnreadable: view.consent === 'unreadable',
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

  // 取り消しの失敗の文を、読み直した状態と食い違わずに出している間だけ、取り消しの操作を出し直す（文は「もう一度お試しください」）
  const revokeRetry =
    notice.base !== null &&
    notice.base.kind === 'revoke' &&
    notice.base.failure &&
    !isSettingsNoticeStale(notice.base, { consent: stored.consent, periodicUpdate: stored.periodicUpdate, periodicControl: 'none', consentUnreadable: stored.consentUnreadable });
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
    activeTrip,
    revokeRetry,
    proPlusOpen: PRO_PLUS_OPEN,
  });
  // 最新の見え方は、描画の後（commit 後）に差し替える（押した時に見る。描画の最中に ref を書かない）
  useEffect(() => {
    viewRef.current = view;
    storedRef.current = stored;
  });

  // 最後の書き込みの文が、読み直した状態と食い違ったら出さない
  const noticeStale =
    notice.base !== null &&
    isSettingsNoticeStale(notice.base, {
      consent: stored.consent,
      periodicUpdate: stored.periodicUpdate,
      periodicControl: view.periodic.control,
      consentUnreadable: stored.consentUnreadable,
    });

  /** 設定の書き込み1回。結果の文を出し、結果に関わらず読み直す */
  async function runWrite(kind: 'revoke' | 'periodic', write: () => Promise<FxSettingsWriteOutcome>): Promise<'done' | 'failed'> {
    busyRef.current = true;
    setBusy(true);
    // 書く前に保存されていた定期更新の値（文が「値が変わった」で消えるかの基準）
    const periodicBefore = storedRef.current.periodicUpdate;
    try {
      if (aliveRef.current) setNotice(NO_NOTICE);
      let outcome: FxSettingsWriteOutcome;
      try {
        outcome = await write();
      } catch {
        outcome = { ok: false, reason: 'write_failed' };
      }
      const w = describeSettingsWrite(kind, outcome, PRO_PLUS_OPEN);
      // 結果に関わらず読み直し、**読み直した後に**文を出す（文は読み直した状態と食い違えば消える。読む前の古い状態と比べて一瞬だけ消えるのを避ける）
      await reload();
      const proPlusOnly = kind === 'periodic' && !outcome.ok && outcome.reason === 'not_allowed';
      if (aliveRef.current) setNotice({ lines: w.lines, failure: w.failure, base: { kind, failure: w.failure, periodicBefore, proPlusOnly } });
      return w.done ? 'done' : 'failed';
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  }

  async function toggleAutoFetch(next: boolean): Promise<'consent' | 'done' | 'failed' | 'blocked'> {
    const a = actionsRef.current;
    const v = viewRef.current;
    if (busyRef.current || !a.canShowFxSettings() || v === null || !v.available) return 'blocked';
    // on にする操作は同意を書かない：同意の画面へ進むだけ（同意は「同意する」だけが書く）。**Pro 以上の操作**（Free は新たに同意しない）なので、入口の門（`canShowFxUi()`）も見る
    if (next) return a.canShowFxUi() && v.autoFetch.shown && v.autoFetch.enabled ? 'consent' : 'blocked';
    // off（取り消し）は**プランに依らず**書ける：取り消しの操作（`revoke.shown`）を出している間だけ。
    // 同意が無い時の off は何も書かない（取り消す物が無い）。例外：取り消しの失敗の文を出している間は、取り消しの操作を出し直しているので、もう一度書ける（小-E。Free でも）
    if (!v.revoke.shown) return 'blocked';
    return runWrite('revoke', () => a.revokeConsent());
  }

  function openPeriodicSetup(): 'consent' | 'blocked' {
    const v = viewRef.current;
    if (busyRef.current || !actionsRef.current.canShowFxUi() || v === null || !v.available || !v.periodic.setup.shown) return 'blocked';
    return 'consent';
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
    notice: noticeStale ? { lines: NO_NOTICE.lines, failure: false } : { lines: notice.lines, failure: notice.failure },
    toggleAutoFetch,
    setPeriodic,
    openPeriodicSetup,
    reload,
  };
}
