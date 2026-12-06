/**
 * 為替の「同意の画面」（`app/fx-consent.tsx`）の hook（W-10c・設計書 §4-14 (14)）。**同意を書く道はこの hook の `accept()` だけ**（`saveConsent` はここ1か所）。
 *
 * - **入口を出してよいのは `canShowFxUi()` の時だけ**：この環境で取得を使え・出所が設定されていて・Pro 以上。画面の中でも見る（外からのリンクで直接開かれても、偽なら何も読まず・書かず・通信しない）。
 *   `accept()` は押した時にも見直す（読み込みの後にプランが変わった時）
 * - **「同意する」を押した時だけ書く**（`saveConsent`）。Pro+ は「旅行中は自動で更新する」の選びを一緒に1回で書く（Pro は同意だけ）。「同意しない」は何も書かない（画面が閉じるだけ）。
 *   読んだ設定をそのまま書き戻さない
 * - 書き込みの結果に関わらず、書いた後に必ず `readView()` を読み直す（失敗の後に書き込みが遅れて届くことがある＝同意が書かれていたら「同意済みです」に変わる）。
 *   失敗の文は「同意されていない」と言い切らず、「保存が遅れて反映される場合があります」を足す。失敗の後も同意の画面はもう一度押せる。
 *   読み直した結果が同意済みなら、失敗の文は出さず「同意済みです」だけにする（文と状態を食い違わせない）
 * - Pro+ の定期更新の選びは**常に未選択（使う・使わない）から始め、選ぶまで「同意する」を押せない**（2026-12-06：H-X42 §3 の同意の管理。既定の on は無い。保存してある値も初めの選びにしない）。**同意は済んでいて定期更新が未設定の Pro+**（Pro で同意した後に Pro+ になった人。H-2）が
 *   設定の画面の「定期更新を設定する」から来た時は、「定期更新の設定」の形（題・説明・「キャンセル」「定期更新を設定する」。同意の画面をそのまま見せない）で選び（未選択から）を見せ、押すと同意と定期更新を1回で書く（`saveConsent` はやはり `accept()` の1か所だけ）
 * - 読みは**世代つき**：新しい読みを始めたら、古い読みの結果は捨てる（遅れて届いた古い状態で、書いた直後の状態を上書きしない。W-10c 検品・小-2）
 * - 画面が閉じた後は state を書かない・文を返さない・**`done` を返さない**（画面が閉じていれば、成功しても `router.back()` をもう一度呼ばせない。W-10c 検品・中-1）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useFx } from '@/hooks/use-fx';
import { useFxActions } from '@/hooks/use-fx-actions';
import { consentStateOf, deviceOf, type FxConsentState } from '@/lib/fx/fx-screen-core';
import { consentSaveOptions, describeConsentScreen, describeSettingsWrite, type FxConsentScreenView } from '@/lib/fx/fx-settings-screen-core';
import type { FxText } from '@/lib/fx/fx-trip-screen-core';

export type FxConsentScreen = {
  /** 入口を出してよいか。偽の間、画面は何も出さない */
  enabled: boolean;
  /** 端末の状態を読み終えたか */
  loaded: boolean;
  busy: boolean;
  view: FxConsentScreenView;
  /** 最後に「同意する」を押した結果の文（失敗の時の保存できなかった文と、遅れて効くことがある一言）。無ければ空 */
  notice: { lines: FxText[]; failure: boolean };
  /** 「旅行中は自動で更新する」の選び（Pro+）。書かない（「同意する」を押した時にだけ書く） */
  setPeriodic: (on: boolean) => void;
  /** 「同意する」：同意を1回書く。書けた時だけ `done: true`（画面が閉じる。画面が既に閉じていれば `false`）。失敗の後も押し直せる。投げない */
  accept: () => Promise<{ done: boolean }>;
  /** 端末の状態を読み直す（読むだけ）。入口が出せない間は何もしない。投げない */
  reload: () => Promise<void>;
};

type ConsentStored = { loaded: boolean; consent: FxConsentState; periodicUpdate: boolean | null };
const INITIAL: ConsentStored = { loaded: false, consent: 'none', periodicUpdate: null };
const NO_NOTICE = { lines: [] as FxText[], failure: false };

export function useFxConsentScreen(): FxConsentScreen {
  const actions = useFxActions();
  const fx = useFx();
  const enabled = actions.canShowFxUi();
  const device = deviceOf(Platform.OS, __DEV__);
  const [stored, setStored] = useState<ConsentStored>(INITIAL);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [notice, setNotice] = useState(NO_NOTICE);

  const actionsRef = useRef(actions);
  const viewRef = useRef<FxConsentScreenView | null>(null);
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
      if (!actionsRef.current.canShowFxUi()) return;
      genRef.current += 1;
      const gen = genRef.current;
      const view = await actionsRef.current.readView();
      if (aliveRef.current && gen === genRef.current) setStored({ loaded: true, consent: consentStateOf(view.consent), periodicUpdate: view.periodicUpdate });
    } catch {
      // 読めなくても今の表示のまま
    }
  }, []);

  // 画面を開いた時：端末の状態を読む（入口が出せない間は何もしない）
  useEffect(() => {
    if (!enabled) return;
    void reload();
  }, [enabled, reload]);

  const view = describeConsentScreen({
    enabled,
    loaded: enabled && stored.loaded,
    busy,
    plan: fx.tier,
    consent: stored.consent,
    device,
    periodicUpdate: stored.periodicUpdate,
    chosenPeriodic: chosen,
  });
  // 最新の見え方は、描画の後（commit 後）に差し替える（押した時に見る。描画の最中に ref を書かない）
  useEffect(() => {
    viewRef.current = view;
  });

  async function accept(): Promise<{ done: boolean }> {
    if (busyRef.current) return { done: false };
    const a = actionsRef.current;
    // 押した時にも入口の門・画面の状態を見る（出せない・同意の説明を出していない時は書かない）
    const v = viewRef.current;
    if (!a.canShowFxUi() || v === null || !v.show || !v.accept.enabled) return { done: false };
    busyRef.current = true;
    setBusy(true);
    try {
      let outcome: Awaited<ReturnType<typeof a.saveConsent>>;
      try {
        outcome = await a.saveConsent(consentSaveOptions(v));
      } catch {
        outcome = { ok: false, reason: 'write_failed' };
      }
      const w = describeSettingsWrite('consent', outcome);
      if (aliveRef.current) setNotice({ lines: w.lines, failure: w.failure });
      // 結果に関わらず読み直す（失敗の後に書き込みが遅れて届いていれば「同意済み」に変わる）
      await reload();
      // 書けても、画面がもう閉じていれば閉じさせない（呼び手の `router.back()` を二重に呼ばせない）
      return { done: w.done && aliveRef.current };
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  }

  return {
    enabled,
    loaded: enabled && stored.loaded,
    busy,
    view,
    // 読み直した結果が「同意済み」なら、書けなかったという文は出さない（遅れて届いた同意と文を食い違わせない。必須 3）
    notice: view.already ? NO_NOTICE : notice,
    setPeriodic: (on) => {
      if (enabled) setChosen(on === true);
    },
    accept,
    reload,
  };
}
