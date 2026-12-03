/**
 * Pro+ の画面に共通の「操作の流れ」の純粋関数（W-14 の独立検品で出た中②・小1・小2 の直し。React・expo に依らない。`node --test` で検証）。
 * **メモ以外の画面（リスト・リマインダー・添付・検索）もそのまま使う**。
 *
 * 画面（`.tsx`）に分岐を残さない：`apply` の結果を読んで「戻る・残って理由を出す・何もしない」を決める所、二重の押下を止める所、
 * 「いま前面にある画面か」の確かめは、すべてここにある。画面は `runApplyFlow` に**道具（画面の状態を変える関数・戻る関数）を渡すだけ**で、
 * `result.ok` を読まない（静的テストで固定：`proplus-static-sources.mjs` の `readsResultOk`）。
 *
 * 使い方（画面側。`hooks/use-apply-flow.ts` が下の道具を React の状態に結ぶ）：
 * ```ts
 * const flow = useApplyFlow();
 * // 一覧の固定・並べ替え（成功しても残る）
 * void flow.run(() => apply(buildPinOp(row.note, data.events)));
 * // 保存・削除（成功したら戻る。失敗したら入力を残して理由を出す）
 * void flow.run(() => apply(buildSaveOp(...)), { leaveOnSuccess: true, onLeave: leave });
 * // 画面は flow.busy（押せない見た目）と flow.errors（理由）を描くだけ
 * ```
 */

// ─── 二重の押下 ───────────────────────────────────────────────────────────────────

/**
 * 同時に1つだけ通す門。`enter()` が false なら、すでに動いているので何もしない。**同期**で切り替わるので、再描画の前に2回目が来ても通らない
 * （`useState` の `busy` は再描画まで古いままで、続けて2回押すと2回通ってしまう）。画面は `useRef` に持ち、**描画中には触らず、押された時の処理の中でだけ**使う
 */
export type BusyGate = { enter: () => boolean; exit: () => void };

export function createBusyGate(): BusyGate {
  let held = false;
  return {
    enter: () => {
      if (held) return false;
      held = true;
      return true;
    },
    exit: () => {
      held = false;
    },
  };
}

/**
 * 画面を開く操作（追加・行を開く）の連打を止める：直前に通してから `windowMs` の間は通さない（同じ画面が2枚重なるのを防ぐ）。
 * 時計は呼び手が渡す（テストでは偽の時計）
 */
export type TapGate = { tap: () => boolean };

export function createTapGate(now: () => number, windowMs = 700): TapGate {
  let last = Number.NEGATIVE_INFINITY;
  return {
    tap: () => {
      const t = now();
      if (t - last < windowMs) return false;
      last = t;
      return true;
    },
  };
}

// ─── apply の結果 → 画面の動き ────────────────────────────────────────────────────

/** `OpResultV2`・`AttachmentResult` など、`ok` と（失敗の時の）`errors` を持つ結果の最小の形 */
export type ApplyResultLike = { ok: boolean; errors?: readonly string[] };

export type FlowAction =
  /** 成功して戻る（前面にある時だけ） */
  | 'leave'
  /** 成功して残る（一覧の固定・並べ替え） */
  | 'done'
  /** 失敗：残って理由を出す（入力は残す） */
  | 'failed'
  /** 何もしない（成功したが、もう前面にない＝利用者が戻る操作をした後。ここで戻ると2画面ぶん戻ってしまう） */
  | 'none';

/** 失敗の理由の行：空・空白だけの行を捨て、同じ文は1つにする。1行も残らなければ `fallback`（失敗なのに何も出さない画面を作らない） */
export function failureLines(errors: readonly string[] | undefined, fallback: string): string[] {
  const lines = [...new Set((errors ?? []).filter((e) => typeof e === 'string' && e.trim() !== ''))];
  return lines.length > 0 ? lines : [fallback];
}

export function settleApply(
  result: ApplyResultLike,
  ctx: { focused: boolean; leaveOnSuccess: boolean; fallbackError: string },
): { action: FlowAction; errors: string[] } {
  if (result.ok !== true) return { action: 'failed', errors: failureLines(result.errors, ctx.fallbackError) };
  if (!ctx.leaveOnSuccess) return { action: 'done', errors: [] };
  return { action: ctx.focused ? 'leave' : 'none', errors: [] };
}

export type ApplyFlowDeps = {
  gate: BusyGate;
  /** 実際の保存（`() => apply(op)`）。投げた時は失敗として扱う */
  apply: () => Promise<ApplyResultLike>;
  /** いま前面にある画面か（`navigation.isFocused()`）。戻る直前に確かめる */
  isFocused: () => boolean;
  fallbackError: string;
  leaveOnSuccess: boolean;
  onBusy: (busy: boolean) => void;
  /** 理由の行を画面へ。始める時は `[]`（前の失敗を消す）、失敗した時は理由 */
  onErrors: (errors: string[]) => void;
  onLeave: () => void;
  /** 門を取って始める時（前の失敗を消した後）。削除中の印を立てる時などに使う。門が閉じていて何もしない時は呼ばない */
  onStart?: () => void;
  /** 終わって**この画面に残る**時（`done`・`failed`）。削除中の印を外す時などに使う。`leave`・`none` では呼ばない（離れる画面の状態を戻して、消えかけの表示を出さない） */
  onStay?: () => void;
};

/**
 * 1回の操作を流す：門を取る（取れなければ何もしない）→ 忙しい印 → 保存 → 結果で分岐。
 * **離れる時（`leave`・`none`）は門も忙しい印も戻さない**（画面が畳まれるまで押せないまま。戻る動きの間に、もう一度押されて二重に保存しないため）。
 * 残る時（`done`・`failed`）は戻して、また押せるようにする。返り値は、動いたなら最後の動き、門が閉じていて何もしなかったなら `'busy'`
 */
export async function runApplyFlow(d: ApplyFlowDeps): Promise<FlowAction | 'busy'> {
  if (!d.gate.enter()) return 'busy';
  d.onBusy(true);
  d.onErrors([]);
  d.onStart?.();
  let result: ApplyResultLike;
  try {
    result = await d.apply();
  } catch {
    result = { ok: false };
  }
  let focused = true;
  try {
    focused = d.isFocused();
  } catch {
    // 確かめられない時は前面として扱う（成功を失敗と見せない）
  }
  const outcome = settleApply(result, { focused, leaveOnSuccess: d.leaveOnSuccess, fallbackError: d.fallbackError });
  if (outcome.action === 'done' || outcome.action === 'failed') {
    d.gate.exit();
    d.onBusy(false);
  }
  if (outcome.action === 'failed') d.onErrors(outcome.errors);
  if (outcome.action === 'leave') d.onLeave();
  if (outcome.action === 'done' || outcome.action === 'failed') d.onStay?.();
  return outcome.action;
}
