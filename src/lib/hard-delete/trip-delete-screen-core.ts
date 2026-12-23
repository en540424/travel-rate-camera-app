/**
 * PX-07 の画面の決め（HD-09。設計書 `design/px07-08-hard-delete-design-2026-12.md` §4・§6-1）。React を使わない純粋な部品：
 * 確認の 2 回・CSV・消している間・結果ごとの文と次の動き。文はキーで持ち、出す・消す・移るは全部呼び手の口。
 *
 * 決まり：
 * - 消す口（`remove`）を呼ぶのは、2 回目の確認の「完全に削除」の 1 か所だけ。同じ確認からは 1 回だけ
 * - 対象は、行を押した時の id・名前に固定する（途中で使用中の旅行が替わっても変えない）
 * - 画面が外れた・手前でない時は、古い確認のボタンは何もしない
 */
import type { MessageKey } from '../../i18n/dict/index';
import type { TripDeleteResult, TripDeleteSlow, TripDeleteStep, TripResumeResult } from './trip-delete-flow-core';

export type TripDeleteTarget = {
  id: number;
  name: string;
  /** 終了（アーカイブ）した旅行 */
  archived: boolean;
  /** 無料版で閲覧のみの旅行（H-X52）。終了していなければアーカイブができないので、案内を替える */
  readOnly: boolean;
  recordCount: number;
  /** この旅行の Pro+ の行が在る（または在るか分からない） */
  proPlus: boolean;
  /** CSV の書き出しを出してよい（Pro 以上で記録が在る。呼び手が決める） */
  canExport: boolean;
};

export type Msg = { key: MessageKey; params?: Record<string, string | number> };
export type AlertButton = { label: Msg; style?: 'cancel' | 'destructive'; onPress?: () => void };
export type ExportStatus = 'shared' | 'unavailable' | 'error';

export type TripDeleteScreenPorts = {
  /** `body` の各要素は改行でつなぐ。`onDismiss` は、ボタンを押さずに閉じられた時（Android） */
  alert(title: Msg, body: Msg[], buttons: AlertButton[], onDismiss?: () => void): void;
  /** この画面が手前に在る */
  focused(): boolean;
  /** 旅行の完全削除。**2 回目の確認の後だけ呼ばれる** */
  remove(tripId: number, onSlow: (state: TripDeleteSlow) => void): Promise<TripDeleteResult>;
  exportCsv(trip: { id: number; name: string }): Promise<ExportStatus>;
  /** 消えた旅行の id（開いたままの記録の画面のため） */
  markGone(tripIds: number[]): void;
  /** 旅行一覧へ移る（この画面も、上下に積まれた画面も外す）。`false` は移れなかった（ほかの画面が止めた） */
  leave(): boolean;
  /** この画面に残る時の読み直し */
  stayed(): void;
};

export type TripDeletePhase = 'idle' | 'first' | 'exporting' | 'second' | 'running' | 'finished';
export type TripDeleteScreenState = { phase: TripDeletePhase; slow: TripDeleteSlow | null };

const msg = (key: MessageKey, params?: Msg['params']): Msg => (params ? { key, params } : { key });
const OK: AlertButton = { label: msg('common.ok') };

/** 覆いの中の文。30 秒を超えた後は、状態ごとの案内を足す */
export function overlayTexts(slow: TripDeleteSlow | null): MessageKey[] {
  if (slow === null) return ['hardDelete.running'];
  // `waiting`・`unsettled`：消えたとも残っているとも言わない
  if (slow === 'partial') return ['hardDelete.running', 'hardDelete.trip.slow.partial', 'hardDelete.all.gate.slow'];
  return ['hardDelete.running', 'hardDelete.all.gate.slow'];
}

/**
 * 旅行が消えた後に残りがある時の文。記録が残り得る時だけ「合計や検索に」と言う。使用中の付け替えだけが残った時は、
 * 残ったデータは無いので、そう言わない。「入れ直す」はここでは言わない（次の起動で消せる事がある。`previous_pending` を参照）
 */
export function partialTexts(remaining: readonly TripDeleteStep[]): Msg[] {
  if (remaining.length > 0 && remaining.every((step) => step === 'active')) return [msg('hardDelete.trip.failed.activeOnly')];
  const records = remaining.includes('history') || remaining.includes('unexpected');
  return [msg(records ? 'hardDelete.trip.failed.partial' : 'hardDelete.trip.failed.partialOther')];
}

export type TripDeleteOutcome = {
  /** 旅行一覧へ移るか、この画面に残るか */
  leave: boolean;
  /** 消えたと分かった旅行 */
  gone: number[];
  alert: { title: Msg; body: Msg[] } | null;
};

/**
 * 結果ごとの次の動き。`null` は「結果が分からない」（口が投げた）で、`unsettled` と同じに扱う。
 * 「消えた」に入れるのは `done`・`partial` の今回の旅行と、`settled` の前の旅行だけ（設計書 §12）
 */
export function tripDeleteOutcome(target: { id: number; name: string }, result: TripDeleteResult | null): TripDeleteOutcome {
  const name: Msg = msg('hardDelete.trip.name', { name: target.name });
  const gone = result?.settled ? [result.settled.tripId] : [];
  const stay = (body: Msg[]): TripDeleteOutcome => ({ leave: false, gone, alert: { title: name, body } });
  const unsettled: TripDeleteOutcome = { leave: true, gone, alert: { title: name, body: [msg('hardDelete.trip.failed.unsettled')] } };
  if (result === null) return unsettled;
  switch (result.kind) {
    case 'done': {
      // 触らなかった写真・片付けられなかった添付と通知。いつ消えるとは言わない
      const left = result.droppedPhotos > 0 || result.left.length > 0;
      return { leave: true, gone: [...gone, target.id], alert: { title: msg('hardDelete.trip.done'), body: left ? [msg('hardDelete.trip.doneLeft')] : [] } };
    }
    case 'partial':
      return { leave: true, gone: [...gone, target.id], alert: { title: name, body: partialTexts(result.remaining) } };
    case 'unsettled':
      return unsettled;
    case 'trip_missing':
      return { leave: true, gone, alert: { title: msg('tripEdit.notFound'), body: [] } };
    case 'not_ready':
      return stay([msg('hardDelete.trip.failed.notReady')]);
    case 'newer_version':
      return stay([msg('hardDelete.failed.newerVersion')]);
    case 'proplus_invalid':
      return stay([msg('hardDelete.trip.failed.invalid')]);
    case 'busy':
      return stay([msg('hardDelete.trip.failed.previous')]);
    case 'previous_pending':
      // 「入れ直す（全部消える）」を足すのは、前の旅行のファイル（写真・Pro+）が残ったと確かめた時だけ。
      // 使用中の付け替え・記録の残りや、印が新しい版・読めない・前の旅行が在るか分からない時は、更新や開き直しで直り得る
      return stay([msg('hardDelete.trip.failed.previous'), ...(result.settled?.filesLeft ? [msg('hardDelete.trip.failed.persist')] : [])]);
    case 'not_started':
      return stay([msg('hardDelete.failed.notStarted')]);
    default: {
      const never: never = result;
      return never;
    }
  }
}

/** 起動の続きの結果のうち、消えたと分かった旅行（`cleared`・`waiting` の id は消えた旅行ではない） */
export function goneByResume(result: TripResumeResult): number[] {
  switch (result.kind) {
    case 'nothing':
    case 'cleared':
    case 'waiting':
      return [];
    case 'front_done':
    case 'done':
    case 'swept':
    case 'partial':
      return result.tripId === null ? [] : [result.tripId];
    default: {
      const never: never = result;
      return never;
    }
  }
}

export function createTripDeleteScreen() {
  let state: TripDeleteScreenState = { phase: 'idle', slow: null };
  /** 画面が在る。外れた後は、古い確認のボタンは何もしない */
  let alive = true;
  let session = 0;
  const listeners = new Set<() => void>();
  const set = (next: Partial<TripDeleteScreenState>): void => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };

  /** 確認のボタンは、同じ確認・同じ段で、画面が手前の時だけ効く */
  const only = (id: number, phase: TripDeletePhase, ports: TripDeleteScreenPorts, run: () => void) => (): void => {
    if (id !== session || state.phase !== phase) return;
    if (!alive || !ports.focused()) {
      set({ phase: 'idle' });
      return;
    }
    run();
  };

  function first(id: number, target: TripDeleteTarget, ports: TripDeleteScreenPorts): void {
    set({ phase: 'first' });
    const body = [
      msg('hardDelete.trip.first.body', { count: target.recordCount }),
      msg(target.archived ? 'hardDelete.trip.first.archived' : target.readOnly ? 'hardDelete.trip.first.readOnly' : 'hardDelete.trip.first.archive'),
      ...(target.proPlus ? [msg('hardDelete.trip.first.proPlus')] : []),
    ];
    const csv: AlertButton[] = target.canExport
      ? [{ label: msg('hardDelete.exportCsv'), onPress: only(id, 'first', ports, () => void exportThenBack(id, target, ports)) }]
      : [];
    const cancel = only(id, 'first', ports, () => set({ phase: 'idle' }));
    ports.alert(
      msg('hardDelete.trip.first.title', { name: target.name }),
      body,
      [
        { label: msg('common.cancel'), style: 'cancel', onPress: cancel },
        ...csv,
        { label: msg('hardDelete.next'), onPress: only(id, 'first', ports, () => second(id, target, ports)) },
      ],
      cancel,
    );
  }

  /** 書き出しの後は 1 回目の確認へ戻る。共有を取り消しても分からないので、「書き出し済み」とは扱わない */
  async function exportThenBack(id: number, target: TripDeleteTarget, ports: TripDeleteScreenPorts): Promise<void> {
    set({ phase: 'exporting' });
    let status: ExportStatus;
    try {
      status = await ports.exportCsv({ id: target.id, name: target.name });
    } catch {
      status = 'error';
    }
    const back = only(id, 'exporting', ports, () => first(id, target, ports));
    if (status === 'shared' || !alive || !ports.focused()) {
      back();
      return;
    }
    const kind = status === 'unavailable' ? 'unavailable' : 'exportFailed';
    ports.alert(msg(`dataManagement.alert.${kind}.title`), [msg(`dataManagement.alert.${kind}.body`)], [{ ...OK, onPress: back }], back);
  }

  function second(id: number, target: TripDeleteTarget, ports: TripDeleteScreenPorts): void {
    set({ phase: 'second' });
    const cancel = only(id, 'second', ports, () => set({ phase: 'idle' }));
    ports.alert(
      msg('hardDelete.trip.second.title', { name: target.name }),
      [
        msg(target.archived || target.readOnly ? 'hardDelete.trip.second.bodyArchived' : 'hardDelete.trip.second.body'),
        msg('hardDelete.note.subscription'),
        msg('hardDelete.note.photos'),
      ],
      [
        { label: msg('common.cancel'), style: 'cancel', onPress: cancel },
        { label: msg('hardDelete.trip.confirm'), style: 'destructive', onPress: only(id, 'second', ports, () => void run(target, ports)) },
      ],
      cancel,
    );
  }

  async function run(target: TripDeleteTarget, ports: TripDeleteScreenPorts): Promise<void> {
    // 呼ぶ前に同期で進める（同じ確認から 2 回流さない。戻る操作もここから止まる）
    set({ phase: 'running', slow: null });
    let result: TripDeleteResult | null;
    try {
      result = await ports.remove(target.id, (slow) => {
        if (state.phase === 'running') set({ slow });
      });
    } catch {
      result = null;
    }
    const outcome = tripDeleteOutcome(target, result);
    if (outcome.gone.length > 0) ports.markGone(outcome.gone);
    // 移る前に段を進める（自分の移動は止めない）。移れなかった（止められた・投げた）時は覆いを外して、この画面を読み直す
    //（消えた旅行なら「見つかりません」、結果が分からない・旅行が無い時は今の中身）
    set({ phase: outcome.leave ? 'finished' : 'idle', slow: null });
    if (alive) {
      let moved = false;
      if (outcome.leave) {
        try {
          moved = ports.leave();
        } catch {
          moved = false;
        }
        if (!moved) set({ phase: 'idle' });
      }
      if (!moved) ports.stayed();
    }
    if (outcome.alert) ports.alert(outcome.alert.title, outcome.alert.body, [OK]);
  }

  return {
    getState: (): TripDeleteScreenState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** 赤い行を押した。確認の途中・消している間・終わった後は何もしない（二重押し） */
    open(target: TripDeleteTarget, ports: TripDeleteScreenPorts): void {
      if (state.phase !== 'idle' || !alive) return;
      session += 1;
      first(session, target, ports);
    },
    attach(): void {
      alive = true;
    },
    detach(): void {
      alive = false;
    },
    /** 戻る・スワイプを止める間 */
    blocksLeaving: (): boolean => state.phase === 'running',
  };
}
