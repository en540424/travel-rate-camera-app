/**
 * 起動の門（HD-07。設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-6・§3-7・§3-11）の決め。
 * 純粋な部品：流れ・PX-07 の続き・Pro+ の読み込み・時計は全部引数の口。部品（`hard-delete-gate.tsx`）は、ここの結果を描くだけ。
 *
 * 起動の順：PX-08 の門（`flow.start`）→ PX-07 の続きの前半（10 秒まで待つ）→ 中を描く（`mounted`）→ `afterMount` で続きの後半。
 * **`mounted` は一度真にしたら戻さない**（中の部品を付け外しして作り直さない）。真になるまで中は描かないので、消している間に動く物は無い。
 */
import type { MessageKey } from '../../i18n/dict/index';
import type { AllDeleteAction, AllDeleteView } from './all-delete-flow-core';
import type { TripResumeResult } from './trip-delete-flow-core';

/** 中をまだ描けず、出す画面も無いまま、この時間を超えたら「確認しています。」と回る印を出す（1 秒以内に開く普通の起動は何も出さない） */
export const GATE_NOTICE_MS = 1_000;
/** PX-07 の続きの前半を待つ上限（§3-11 の 3） */
export const RESUME_FRONT_WAIT_MS = 10_000;

export type GateAction = AllDeleteAction | 'open_app';
export type GateTone = 'primary' | 'secondary' | 'danger';
export type GateText = { key: MessageKey; count?: number };
export type GateButton = { action: GateAction; labelKey: MessageKey; tone: GateTone };
export type GateScreen = { busy: boolean; texts: GateText[]; buttons: GateButton[] };

const BUTTONS: Record<AllDeleteAction, Omit<GateButton, 'action'>> = {
  delete_all: { labelKey: 'hardDelete.all.gate.deleteAll', tone: 'danger' },
  keep_new: { labelKey: 'hardDelete.all.gate.keepNew', tone: 'secondary' },
  stop: { labelKey: 'hardDelete.all.gate.stop', tone: 'primary' },
  stop_again: { labelKey: 'hardDelete.all.gate.stopAgain', tone: 'primary' },
  retry: { labelKey: 'hardDelete.all.gate.retry', tone: 'primary' },
  open_once: { labelKey: 'hardDelete.all.gate.openOnce', tone: 'secondary' },
};

const buttonsOf = (actions: readonly AllDeleteAction[]): GateButton[] => actions.map((action) => ({ action, ...BUTTONS[action] }));

/** 失敗の画面の文（§3-7・§4）。「やめる」を保存できない画面には、開き直しを勧める文を足さない */
function failedTexts(view: Extract<AllDeleteView, { kind: 'failed' }>): GateText[] {
  if (view.cannotStop) return [{ key: 'hardDelete.all.gate.cannotStop' }, { key: 'hardDelete.all.gate.storageHint' }];
  const newer: GateText = { key: 'hardDelete.failed.newerVersion' };
  // 「このまま開くと…」は、「今回だけ開く」が在る時だけ
  const openNote: GateText[] = view.actions.includes('open_once') ? [{ key: 'hardDelete.all.gate.failedAfterOpen' }] : [];
  const texts: GateText[] = view.stage === 'requested'
    ? [view.newerVersion ? newer : { key: 'hardDelete.all.gate.failedBefore' }]
    : [{ key: 'hardDelete.all.gate.failedAfter' }, ...openNote, ...(view.newerVersion ? [newer] : [])];
  if (view.reopen) texts.push({ key: 'hardDelete.all.gate.reopenHint' });
  return texts;
}

/**
 * 完了の文（§3-7 の表）と、触らなかった写真の知らせ。`notAttached` は出さない：通知・ウィジェット・Watch は、部品の在る組み立てでは
 * 消す口をつないであり（`proplus-store.ts`）、部品の無い組み立てには残る物が無い（通知の部品は次の組み立てから。Pro+ の公開の門は閉）。
 * 口の無いまま部品を足すと、口をつなぐか知らせを戻すまで、`gate-core.test.mjs` の静的な試験が落ちる
 */
function doneTexts(view: Extract<AllDeleteView, { kind: 'done' }>): GateText[] {
  const key: MessageKey = view.kept
    ? (view.derived ? 'hardDelete.all.gate.doneKeptDerived' : 'hardDelete.all.gate.doneKept')
    : (view.derived ? 'hardDelete.all.gate.doneDerived' : 'hardDelete.all.gate.done');
  const texts: GateText[] = [{ key }];
  if (view.skippedPhotos > 0) texts.push({ key: 'hardDelete.all.gate.skippedPhotos', count: view.skippedPhotos });
  return texts;
}

const CHECKING: GateScreen = { busy: true, texts: [{ key: 'hardDelete.all.gate.checking' }], buttons: [] };

/**
 * 中を描くまでの門の画面。`null`：出す物が無い（`notice` の前の、印を読んでいる・開いてよい）。`lastAction`：直前に押したボタン。
 * `notice`：1 秒を超えた、または門の画面を一度出した（その後は、空の画面に戻さない）
 */
export function gateScreen(view: AllDeleteView, lastAction: GateAction | null, notice = false): GateScreen | null {
  // 確認の後（HD-10）：印を書いている・読み直しを呼んだ。出口は無い（読み直すか、閉じて開き直す）
  if (view.kind === 'handoff') {
    return { busy: true, texts: [{ key: view.slow ? 'hardDelete.all.writeSlow' : 'hardDelete.all.reopen' }], buttons: [] };
  }
  if (view.kind === 'checking' || view.kind === 'open') return notice ? CHECKING : null;
  // 「アプリを開く」を押した後は、中を描くまで回る印
  if (view.kind === 'done' && lastAction === 'open_app') return CHECKING;
  if (view.kind === 'running') {
    // 「やめる」を保存している間は「削除しています」と出さない
    if (lastAction === 'stop' || lastAction === 'stop_again') return { busy: true, texts: [{ key: 'hardDelete.all.gate.stopping' }], buttons: [] };
    // まだ消し始めていない間は「削除しています」と出さない
    const texts: GateText[] = [{ key: view.preparing ? 'hardDelete.all.gate.checking' : 'hardDelete.all.gate.running' }];
    // `slow` の「閉じて、開き直してください」と「閉じないでください」は並べない
    if (view.slow) texts.push({ key: 'hardDelete.all.gate.slow' });
    else if (!view.preparing) texts.push({ key: 'hardDelete.all.gate.keepOpen' });
    return { busy: true, texts, buttons: [] };
  }
  if (view.kind === 'ask') {
    const key: MessageKey = view.stage === 'requested' ? 'hardDelete.all.gate.askBefore' : 'hardDelete.all.gate.askAfter';
    return { busy: false, texts: [{ key }], buttons: buttonsOf(view.actions) };
  }
  if (view.kind === 'failed') return { busy: false, texts: failedTexts(view), buttons: buttonsOf(view.actions) };
  return { busy: false, texts: doneTexts(view), buttons: [{ action: 'open_app', labelKey: 'hardDelete.all.gate.open', tone: 'primary' }] };
}

/**
 * 部品が今出す門の画面。中を描く前は `gateScreen`。**中を描いた後も、確認の後（`handoff`）だけは覆いとして出す**
 * （確認のシートが外れても、中を操作させない。中は外さない）
 */
export function gateShown(state: Pick<GateState, 'view' | 'lastAction' | 'mounted' | 'notice'>): GateScreen | null {
  if (state.mounted && state.view.kind !== 'handoff') return null;
  return gateScreen(state.view, state.lastAction, state.notice);
}

export type GatePorts = {
  flow: {
    view(): AllDeleteView;
    subscribe(listener: () => void): () => void;
    start(): Promise<void>;
    choose(action: AllDeleteAction): Promise<void>;
    onForeground(): Promise<void>;
  };
  /** PX-07 の起動の続き */
  trip: {
    resumeFront(): Promise<TripResumeResult>;
    resume(): Promise<TripResumeResult>;
  };
  loadProPlus(): Promise<void>;
  /** `ms` の後に `callback`。返す関数で取り消す */
  schedule(callback: () => void, ms: number): () => void;
};

export type GateState = {
  view: AllDeleteView;
  lastAction: GateAction | null;
  /** 中を描く */
  mounted: boolean;
  /** 1 秒を超えた、または門の画面を一度出した（`gateScreen` の 3 つ目） */
  notice: boolean;
};

/**
 * 「アプリを開く」を押した流れ。流れは JS が生きている間 1 つで `done` のままなので、後から作る門（Android の Activity の作り直し）は
 * 完了の画面を出し直さない
 */
const opened = new WeakSet<object>();
/** 削除を流した後の Pro+ の読み込みを呼んだ流れ（どの門が呼んでも 1 回） */
const reloaded = new WeakSet<object>();

/**
 * `openAtOnce`：印がどちらも無いと、描く前に分かる所（Web）。初めから中を描き、続きは流さない。
 */
export function createGate(ports: GatePorts, { openAtOnce = false }: { openAtOnce?: boolean } = {}) {
  const { flow, trip } = ports;
  /** 作る時に 1 回だけ見る：押した門そのものは `done` を見続ける（Pro+ の読み込みの判定） */
  const acknowledged = opened.has(flow);
  const viewOf = (): AllDeleteView => {
    const view = flow.view();
    return acknowledged && view.kind === 'done' ? { kind: 'open' } : view;
  };
  let unsubscribe: (() => void) | null = null;
  /** 門の画面を一度出したら、後は「印を読んでいる・開いてよい」の間も空にしない */
  const latch = (s: GateState): GateState => (s.notice || s.mounted || !gateScreen(s.view, s.lastAction) ? s : { ...s, notice: true });
  let state: GateState = latch({ view: viewOf(), lastAction: null, mounted: openAtOnce, notice: false });
  const listeners = new Set<() => void>();
  const set = (next: Partial<GateState>): void => {
    state = latch({ ...state, ...next });
    listeners.forEach((l) => l());
  };
  let cancelNotice = () => {};

  let started = false;
  let entering = openAtOnce;
  let afterMountDone = false;
  /** 前半の後に、後半が残っている */
  let backNeeded = false;
  /** 後半の後も残っている */
  let remaining = false;
  let retried = false;

  /** 前半（DB だけ）。10 秒を超えたら待たない（仕事は列に残り、後半が続きを流す）。失敗しても開く */
  async function front(): Promise<boolean> {
    let cancel = () => {};
    const limit = new Promise<null>((resolve) => {
      cancel = ports.schedule(() => resolve(null), RESUME_FRONT_WAIT_MS);
    });
    try {
      const result = await Promise.race([(async () => trip.resumeFront())(), limit]);
      return result === null || (result.kind !== 'nothing' && result.kind !== 'cleared');
    } catch {
      return true;
    } finally {
      cancel();
    }
  }

  async function enter(): Promise<void> {
    if (entering) return;
    entering = true;
    backNeeded = await front();
    cancelNotice();
    set({ mounted: true });
  }

  async function back(): Promise<void> {
    try {
      const result = await trip.resume();
      remaining = result.kind === 'partial' || result.kind === 'waiting';
    } catch {
      remaining = true;
    }
  }

  const refresh = (): void => {
    set({ view: viewOf() });
    if (state.view.kind === 'open') void enter();
  };

  return {
    getState: (): GateState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** 門を始める。2 回目は、流れを聞き直すだけ（`stop` の後） */
    start(): void {
      unsubscribe ??= flow.subscribe(refresh);
      if (started) {
        refresh();
        return;
      }
      started = true;
      // 時計は 1 本：印を読んでいる間から、中を描くまで（段ごとに掛け直さない）
      if (!state.mounted) cancelNotice = ports.schedule(() => set({ notice: true }), GATE_NOTICE_MS);
      // 流れは投げない作りだが、万一投げた時に印を読んでいる画面のまま閉じ込めない
      void flow.start().catch(() => {
        if (viewOf().kind === 'checking') void enter();
      });
      refresh();
    },
    /** 部品が外れた時：共有の流れを聞くのをやめる（外れた門が、閉じた接続で PX-07 の続きを流さない） */
    stop(): void {
      unsubscribe?.();
      unsubscribe = null;
    },
    /** 画面のボタン。`open_app` は完了の画面の「アプリを開く」（中を描くのは門が持つ） */
    press(action: GateAction): void {
      const { view } = state;
      if (action === 'open_app') {
        if (view.kind !== 'done') return;
        opened.add(flow);
        set({ lastAction: action });
        void enter();
        return;
      }
      if ((view.kind !== 'ask' && view.kind !== 'failed') || !view.actions.includes(action)) return;
      set({ lastAction: action });
      // 流れは投げない作りだが、万一投げた時に閉じ込めない：ボタンの在る画面ならそのまま、無ければ開く
      void (async () => flow.choose(action))().catch(() => {
        const now = viewOf();
        if (now.kind === 'ask' || now.kind === 'failed' || now.kind === 'done') set({ view: now, lastAction: null });
        else void enter();
      });
    },
    /** 中を描いた後に 1 回：削除を流した起動は Pro+ を読み込み（公開フラグに依らない。PX-06 の印の続きのため）、PX-07 の続きの後半を流す */
    afterMount(): void {
      if (!state.mounted || afterMountDone) return;
      afterMountDone = true;
      // 流れの生の値を見る：「アプリを開く」の後の前半を待つ間に作り直されると、後の門には `done` が `open` に見える
      if (flow.view().kind === 'done' && !reloaded.has(flow)) {
        reloaded.add(flow);
        void ports.loadProPlus().catch(() => undefined);
      }
      if (backNeeded) void back();
    },
    /** 前面へ戻った時：「やめる」の取り消しのやり直しは毎回。PX-07 の残りは 1 回だけ */
    onForeground(): void {
      void flow.onForeground().catch(() => undefined);
      if (remaining && !retried) {
        retried = true;
        void back();
      }
    },
  };
}
