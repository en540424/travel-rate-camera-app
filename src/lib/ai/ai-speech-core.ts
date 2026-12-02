/**
 * Pro+ AI翻訳の訳文の読み上げの状態（純粋関数・値の import なし）。
 *
 * 2026-12-02 Human 依頼：読み上げを始めた後、途中で即時に止められること。読み上げ中のボタンの状態を明確にし、
 * 連打・再生し直し・画面を戻る操作でも音声が意図せず流れ続けないこと。
 *
 * - 1つのボタンが「読み上げ」と「停止」を切り替える（翻訳タブのスピーカーと同じ考え方）。押した瞬間に「停止」へ変わる
 *   （OS の onStart を待たない。待つと開始までの間にもう一度押すと二重に始めようとする）
 * - 読み上げ1回ごとに番号（token）を持ち、古い読み上げの通知（停止した後に遅れて届く onDone 等）は無視する
 * - 画面を離れる・新しい訳文が出る・向きや言語を変える・リアルタイム音声を始める時は `stop` で止める
 * - 失敗は「この言語の声が端末に無い（unsupported）」と「読み上げできなかった（failed）」だけを区別する
 *
 * 実際の停止（`stopSpeaking`）・開始（`speakText`）は画面が行う。ここは「押したら何をするか」と表示の状態だけを決める。
 */

export type AiSpeechStatus = 'idle' | 'starting' | 'speaking';
export type AiSpeechIssue = 'unsupported' | 'failed';

export type AiSpeechState = {
  status: AiSpeechStatus;
  /** 今の読み上げの番号。止める・始めるたびに進む。古い番号の通知は無視する */
  token: number;
  /** 直前の読み上げが失敗した理由（次に押すか止めると消える） */
  issue: AiSpeechIssue | null;
};

export const AI_SPEECH_IDLE: AiSpeechState = { status: 'idle', token: 0, issue: null };

export type AiSpeechEvent =
  /** 読み上げ／停止のボタン */
  | { type: 'press' }
  /** 読み上げを止めるべき操作（画面を離れる・新しい訳文・向きや言語の変更・リアルタイム音声の開始） */
  | { type: 'stop' }
  /** OS が読み上げを始めた（onStart） */
  | { type: 'started'; token: number }
  /** 読み終わった・止まった（onDone / onStopped） */
  | { type: 'finished'; token: number }
  /** 開始前に止められた（`speakText` の 'cancelled'）。失敗ではない */
  | { type: 'cancelled'; token: number }
  /** 声が無い・読み上げに失敗した */
  | { type: 'failed'; token: number; issue: AiSpeechIssue };

/** ボタンを押した時に画面がすること：'speak'＝読み上げを始める／'stop'＝今の読み上げを止める */
export function aiSpeechPressAction(state: AiSpeechState): 'speak' | 'stop' {
  return state.status === 'idle' ? 'speak' : 'stop';
}

/** 読み上げ中（開始待ちを含む）か。ボタンを「停止」の見た目にする */
export function isAiSpeechActive(state: AiSpeechState): boolean {
  return state.status !== 'idle';
}

export function aiSpeechReducer(state: AiSpeechState, event: AiSpeechEvent): AiSpeechState {
  switch (event.type) {
    case 'press':
      return state.status === 'idle'
        ? { status: 'starting', token: state.token + 1, issue: null }
        : { status: 'idle', token: state.token + 1, issue: null };
    case 'stop':
      // 何も読んでいない時は状態を変えない（失敗の表示も残す。向きを変えただけで案内を消さない）
      return state.status === 'idle' ? state : { status: 'idle', token: state.token + 1, issue: null };
    case 'started':
      return event.token === state.token && state.status === 'starting' ? { ...state, status: 'speaking' } : state;
    case 'finished':
    case 'cancelled':
      return event.token === state.token && state.status !== 'idle' ? { ...state, status: 'idle' } : state;
    case 'failed':
      return event.token === state.token && state.status !== 'idle' ? { status: 'idle', token: state.token, issue: event.issue } : state;
    default:
      return state;
  }
}
