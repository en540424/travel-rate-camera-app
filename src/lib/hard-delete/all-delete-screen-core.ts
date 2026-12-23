/**
 * PX-08 の確認の画面の決め（HD-10。設計書 `design/px07-08-hard-delete-design-2026-12.md` §4・§6-2・§6-3）。React を使わない純粋な部品：
 * 行を押す → 検査 → 1 回目の確認 → シート（語の入力）→ 流れの `confirm` → 案内か結果。1 回目の確認から CSV の一覧へも出られる（H-X55。段は idle へ戻す）。文はキーで持ち、出す・消すは全部呼び手の口。
 *
 * 決まり：
 * - 流れの `confirm` を呼ぶのは、シートの「すべて削除」の 1 か所だけ。語が合う時だけで、同じ確認からは 1 回だけ
 * - それより前（検査・確認・入力・キャンセル）は、何も消さない・何も書かない
 * - `confirm` を呼んだ後は、結果が出るまで戻れない。`reloading` の後は、ずっと案内のまま
 * - ほかの保存・削除・CSV の書き出しが動いている間は、始めない
 */
import type { MessageKey } from '../../i18n/dict/index';
import type { AllDeleteConfirm, AllDeletePrecheck } from './all-delete-flow-core';
import { matchesConfirmWord } from './confirm-word-core';

export type AllDeleteTarget = {
  /** この画面に CSV の書き出しの行がある人（Pro 以上。H-X55）。1 回目の確認に CSV の案内とボタンを出す */
  csv: boolean;
  /** 無料版：閲覧のみの旅行は「旅行の記録」の一番下から 1 件ずつ削除できる（H-X52） */
  readOnlyNote: boolean;
};

export type AllDeleteButton = { label: MessageKey; style?: 'cancel' | 'destructive'; onPress?: () => void };

export type AllDeleteScreenPorts = {
  /** `body` の各要素は段落。`onDismiss` は、ボタンを押さずに閉じられた時（Android） */
  alert(title: MessageKey, body: MessageKey[], buttons: AllDeleteButton[], onDismiss?: () => void): void;
  /** この画面が手前に在る */
  focused(): boolean;
  /** ほかの保存・削除・CSV の書き出しが動いている */
  busy(): boolean;
  /** 手順 0。何も書かない */
  precheck(): Promise<AllDeletePrecheck>;
  /** 手順 0〜2。**シートの「すべて削除」の後だけ呼ばれる** */
  confirm(onSlow: () => void): Promise<AllDeleteConfirm>;
  /** 旅行ごとの CSV の一覧へ移る（H-X55）。戻った後に、確認は出し直さない */
  openCsv(): void;
};

/**
 * `second`：シートで語を入力している。`running`：`confirm` の結果を待っている。`reload`：読み直しを呼んだ。
 * `result`：始められなかった（文と「閉じる」）
 */
export type AllDeletePhase = 'idle' | 'checking' | 'first' | 'second' | 'running' | 'reload' | 'result';
export type AllDeleteScreenState = { phase: AllDeletePhase; input: string; slow: boolean; message: MessageKey | null };

const IDLE: AllDeleteScreenState = { phase: 'idle', input: '', slow: false, message: null };

/** 始められなかった時の文（§4）。`busy`・`reloading` は失敗ではないので、ここに無い */
function refusalText(kind: Exclude<AllDeleteConfirm['kind'], 'reloading' | 'busy'>): MessageKey {
  switch (kind) {
    case 'newer_version': return 'hardDelete.failed.newerVersion';
    case 'unreadable': return 'hardDelete.all.failed.unreadable';
    case 'not_started': return 'hardDelete.failed.notStarted';
    case 'not_started_after': return 'hardDelete.all.failed.notStartedAfter';
    case 'reopen': return 'hardDelete.all.failed.reopen';
    default: {
      const never: never = kind;
      return never;
    }
  }
}

export function firstTexts(target: AllDeleteTarget): MessageKey[] {
  return [
    'hardDelete.all.first.body',
    ...(target.readOnlyNote ? ['hardDelete.all.first.readOnlyTrips' as const] : []),
    ...(target.csv ? ['hardDelete.all.first.csv' as const] : []),
  ];
}

/** シートの中の文（入力の段の語の案内は、部品が語を入れて出す） */
export function sheetTexts(state: AllDeleteScreenState): MessageKey[] {
  switch (state.phase) {
    case 'second':
      return [
        'hardDelete.all.second.body', 'hardDelete.note.subscription', 'hardDelete.note.photos',
        'hardDelete.all.note.outside', 'hardDelete.all.note.plan',
      ];
    case 'running':
      return [state.slow ? 'hardDelete.all.writeSlow' : 'hardDelete.all.reopen'];
    case 'reload':
      return ['hardDelete.all.reopen'];
    case 'result':
      return state.message ? [state.message] : [];
    default:
      return [];
  }
}

export function createAllDeleteScreen() {
  let state: AllDeleteScreenState = IDLE;
  /** 画面が在る。外れた後は、古い確認のボタンは何もしない */
  let alive = true;
  let session = 0;
  const listeners = new Set<() => void>();
  const set = (next: Partial<AllDeleteScreenState>): void => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };

  /** 確認のボタンは、同じ確認・同じ段で、画面が手前の時だけ効く */
  const only = (id: number, phase: AllDeletePhase, ports: AllDeleteScreenPorts, run: () => void) => (): void => {
    if (id !== session || state.phase !== phase) return;
    if (!alive || !ports.focused()) {
      set(IDLE);
      return;
    }
    run();
  };

  /** 待っている間に段が替わり得るので、型を絞らずに読む */
  const phaseNow = (): AllDeletePhase => state.phase;

  const tell = (ports: AllDeleteScreenPorts, message: MessageKey): void =>
    ports.alert('hardDelete.all.row', [message], [{ label: 'common.ok' }]);

  function first(id: number, target: AllDeleteTarget, ports: AllDeleteScreenPorts): void {
    set({ phase: 'first' });
    const cancel = only(id, 'first', ports, () => set(IDLE));
    ports.alert(
      'hardDelete.all.first.title',
      firstTexts(target),
      [
        { label: 'common.cancel', style: 'cancel', onPress: cancel },
        ...(target.csv
          ? [{
              label: 'hardDelete.exportCsv' as const,
              onPress: only(id, 'first', ports, () => {
                set(IDLE);
                ports.openCsv();
              }),
            }]
          : []),
        { label: 'hardDelete.next', onPress: only(id, 'first', ports, () => set({ ...IDLE, phase: 'second' })) },
      ],
      cancel,
    );
  }

  return {
    getState: (): AllDeleteScreenState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** 赤い行を押した。確認の途中は何もしない（二重押し） */
    async open(target: AllDeleteTarget, ports: AllDeleteScreenPorts): Promise<void> {
      if (state.phase !== 'idle' || !alive) return;
      if (ports.busy()) return tell(ports, 'hardDelete.all.failed.busy');
      session += 1;
      const id = session;
      set({ phase: 'checking' });
      let checked: AllDeletePrecheck;
      try {
        checked = await ports.precheck();
      } catch {
        checked = 'unreadable';
      }
      if (id !== session || phaseNow() !== 'checking') return;
      if (!alive || !ports.focused()) return set(IDLE);
      // 知らない結果は、通したと扱わない
      if (checked !== 'ok') {
        set(IDLE);
        return tell(ports, refusalText(checked === 'newer_version' ? 'newer_version' : 'unreadable'));
      }
      first(id, target, ports);
    },

    /** 入力欄。値は直さない（変換の途中の文字を壊さない） */
    type(text: string): void {
      if (state.phase === 'second') set({ input: text });
    },

    /** 入力の段の「キャンセル」。入力は消す */
    cancel(): void {
      if (state.phase === 'second') set(IDLE);
    },

    /** 「すべて削除」。`word`：今の表示言語の語 */
    async submit(word: string, ports: AllDeleteScreenPorts): Promise<void> {
      if (state.phase !== 'second' || !alive || !ports.focused() || !matchesConfirmWord(state.input, word)) return;
      if (ports.busy()) return set({ phase: 'result', input: '', message: 'hardDelete.all.failed.busy' });
      // 呼ぶ前に同期で進める（連打で 2 回流さない。ここから戻れない）
      set({ phase: 'running', input: '', slow: false, message: null });
      let result: AllDeleteConfirm;
      try {
        result = await ports.confirm(() => {
          if (phaseNow() === 'running') set({ slow: true });
        });
      } catch {
        // 投げた：始めたかどうか分からない（始めていれば、門が覆ったままになる）
        set({ phase: 'result', message: 'hardDelete.all.gate.reopenHint' });
        return;
      }
      // `busy`：別の確認が進んでいる（失敗ではない）。案内は門の覆いが出すので、シートは閉じる（出口の無いシートを残さない）
      if (result.kind === 'busy') return set(IDLE);
      if (result.kind === 'reloading') return set({ phase: 'reload' });
      const message = refusalText(result.kind);
      // シートが外れていても、結果は知らせる
      if (!alive) {
        set(IDLE);
        return tell(ports, message);
      }
      set({ phase: 'result', message });
    },

    /** 結果の「閉じる」 */
    close(): void {
      if (state.phase === 'result') set(IDLE);
    },

    attach(): void {
      alive = true;
    },
    detach(): void {
      alive = false;
    },
  };
}
