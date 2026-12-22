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
 * 完了の文（§3-7 の表）と、触らなかった写真の知らせ。`notAttached` は出さない：この版には通知・ウィジェット・Watch が無く、残る物が無い
 * （どれかを入れる時は、口をつなぐか知らせを戻す。`gate-core.test.mjs` の静的な試験が落ちる）
 */
function doneTexts(view: Extract<AllDeleteView, { kind: 'done' }>): GateText[] {
  const key: MessageKey = view.kept
    ? (view.derived ? 'hardDelete.all.gate.doneKeptDerived' : 'hardDelete.all.gate.doneKept')
    : (view.derived ? 'hardDelete.all.gate.doneDerived' : 'hardDelete.all.gate.done');
  const texts: GateText[] = [{ key }];
  if (view.skippedPhotos > 0) texts.push({ key: 'hardDelete.all.gate.skippedPhotos', count: view.skippedPhotos });
  return texts;
}

/** 門の画面。`null`：門の画面は無い（印を読んでいる・開いてよい）。`lastAction`：直前に押したボタン */
export function gateScreen(view: AllDeleteView, lastAction: GateAction | null): GateScreen | null {
  if (view.kind === 'checking' || view.kind === 'open') return null;
  if (view.kind === 'running') {
    // 「やめる」を保存している間は「削除しています」と出さない
    if (lastAction === 'stop' || lastAction === 'stop_again') return { busy: true, texts: [{ key: 'hardDelete.all.gate.stopping' }], buttons: [] };
    // まだ消し始めていない間は「削除しています」と出さない
    const texts: GateText[] = [{ key: view.preparing ? 'hardDelete.all.gate.checking' : 'hardDelete.all.gate.running' }];
    if (view.slow) texts.push({ key: 'hardDelete.all.gate.slow' });
    return { busy: true, texts, buttons: [] };
  }
  if (view.kind === 'ask') {
    const key: MessageKey = view.stage === 'requested' ? 'hardDelete.all.gate.askBefore' : 'hardDelete.all.gate.askAfter';
    return { busy: false, texts: [{ key }], buttons: buttonsOf(view.actions) };
  }
  if (view.kind === 'failed') return { busy: false, texts: failedTexts(view), buttons: buttonsOf(view.actions) };
  return { busy: false, texts: doneTexts(view), buttons: [{ action: 'open_app', labelKey: 'hardDelete.all.gate.open', tone: 'primary' }] };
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
};

/**
 * `openAtOnce`：印がどちらも無いと、描く前に分かる所（Web）。初めから中を描き、続きは流さない。
 */
export function createGate(ports: GatePorts, { openAtOnce = false }: { openAtOnce?: boolean } = {}) {
  const { flow, trip } = ports;
  let state: GateState = { view: flow.view(), lastAction: null, mounted: openAtOnce };
  const listeners = new Set<() => void>();
  const set = (next: Partial<GateState>): void => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };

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
    set({ view: flow.view() });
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
    /** 門を始める。2 回目は何もしない */
    start(): void {
      if (started) return;
      started = true;
      flow.subscribe(refresh);
      // 流れは投げない作りだが、万一投げた時に印を読んでいる画面のまま閉じ込めない
      void flow.start().catch(() => {
        if (flow.view().kind === 'checking') void enter();
      });
      refresh();
    },
    /** 画面のボタン。`open_app` は完了の画面の「アプリを開く」（中を描くのは門が持つ） */
    press(action: GateAction): void {
      const { view } = state;
      if (action === 'open_app') {
        if (view.kind === 'done') void enter();
        return;
      }
      if ((view.kind !== 'ask' && view.kind !== 'failed') || !view.actions.includes(action)) return;
      set({ lastAction: action });
      void flow.choose(action);
    },
    /** 中を描いた後に 1 回：削除を流した起動は Pro+ を読み込み（公開フラグに依らない。PX-06 の印の続きのため）、PX-07 の続きの後半を流す */
    afterMount(): void {
      if (!state.mounted || afterMountDone) return;
      afterMountDone = true;
      if (state.view.kind === 'done') void ports.loadProPlus().catch(() => undefined);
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
