/**
 * Pro+ の画面に共通の「操作の流れ」の純粋関数（W-14 の独立検品で出た中②・小1・小2 の直し。React・expo に依らない。`node --test` で検証）。
 * **メモ以外の画面（リスト・リマインダー・添付・検索）もそのまま使う**。
 *
 * 画面（`.tsx`）に分岐を残さない：`apply` の結果を読んで「戻る・残って理由を出す・何もしない」を決める所、二重の押下を止める所、
 * 「いま前面にある画面か」の確かめ、「旅行がまだあるか」の確かめ、前面に来た時の後始末は、すべてここにある。
 *
 * 使い方（画面側。`hooks/use-apply-flow.ts` が下の道具を React の状態・store の `apply`・画面遷移に結ぶ）：
 * ```ts
 * const flow = useApplyFlow({ fallback: '/proplus/notes' });   // store の apply は hook の中。画面は apply を持たない・結果を読まない
 * flow.run(buildPinOp(row.note, data.events));                  // 一覧の固定・並べ替え（成功しても残る）
 * flow.run(buildSaveOp({ ... }), { leaveOnSuccess: true });     // 保存（成功したら戻る。失敗したら入力を残して理由を出す）
 * flow.run(buildRemoveOp(id), { leaveOnSuccess: true, intent: 'delete' });  // 削除（削除の保存の間は flow.deleting が立つ）
 * // 画面は flow.busy（押せない見た目）・flow.errors（理由）・flow.deleting を描くだけ。run は何も返さない
 * ```
 * 画面が渡せるのは「操作（`buildXxxOp(...)` の返り）」と、データだけの設定（`leaveOnSuccess`・`intent`・`requireTripId`）。
 * 戻る動き・削除中の印・結果の読み取りを関数で渡すことは、型でも静的な規則（`proplus-static-sources.mjs`）でもできない
 */

// ─── 二重の押下 ───────────────────────────────────────────────────────────────────

/**
 * 同時に1つだけ通す門。`enter()` が false なら、すでに動いているので何もしない。**同期**で切り替わるので、再描画の前に2回目が来ても通らない
 * （`useState` の `busy` は再描画まで古いままで、続けて2回押すと2回通ってしまう）。画面は `useRef` に持ち、**描画中には触らず、押された時の処理の中でだけ**使う
 */
export type BusyGate = {
  enter: () => boolean;
  exit: () => void;
  /** 旅行の確かめ・保存が流れている間だけ真。門は、前面でない間の成功では閉じたままなので、保存の途中の印には `running` を使う */
  running: () => boolean;
  /** 保存の結果が出た */
  settle: () => void;
};

export function createBusyGate(): BusyGate {
  let held = false;
  let writing = false;
  return {
    enter: () => {
      if (held) return false;
      held = true;
      writing = true;
      return true;
    },
    running: () => writing,
    settle: () => {
      writing = false;
    },
    exit: () => {
      held = false;
      writing = false;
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
      const elapsed = t - last;
      // 端末の時刻が戻った（差が負）時は通す。通さないと、時刻が追いつくまで押せなくなる
      if (elapsed >= 0 && elapsed < windowMs) return false;
      last = t;
      return true;
    },
  };
}

// ─── apply の結果 → 画面の動き ────────────────────────────────────────────────────

/** `OpResultV2`・`AttachmentResult` など、`ok` と（失敗の時の）`errors` を持つ結果の最小の形 */
export type ApplyResultLike = {
  ok: boolean;
  errors?: readonly string[];
  /** 成功だが画面に残る（画像を選ぶのを取り消した時など。`leaveOnSuccess` でも離れない・理由も出さない）。`true` のときだけ効く */
  stay?: boolean;
};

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
  if (!ctx.leaveOnSuccess || result.stay === true) return { action: 'done', errors: [] };
  return { action: ctx.focused ? 'leave' : 'none', errors: [] };
}

/**
 * 「成功したが、いま前面にない」時の、後始末の預かり。`runApplyFlow` が `none` で終わる時に `defer()` し、画面が次に前面に来た時（hook の `useFocusEffect`）に
 * `resume` を呼ぶ。**成功した操作の画面は役目を終えているので、戻る（`leave`）**（門と忙しい印を戻して同じ画面を押し直させると、保存が二重になる）。
 * 戻る動きが投げた時は、押せる状態へ戻す（`release`：門・忙しい印・削除中の印）。判定はここ（純粋関数）で、hook は呼ぶだけ
 */
export type LeaveDeferral = {
  defer: () => void;
  /** 前面に来た時に呼ぶ。預かりが無ければ何もしない（`idle`）。あれば1回だけ `leave` を呼ぶ（`left`）。`leave` が投げたら `release` を呼ぶ（`released`） */
  resume: (deps: { leave: () => void; release: () => void }) => 'idle' | 'left' | 'released';
};

export function createLeaveDeferral(): LeaveDeferral {
  let pending = false;
  return {
    defer: () => {
      pending = true;
    },
    resume: ({ leave, release }) => {
      if (!pending) return 'idle';
      pending = false;
      try {
        leave();
        return 'left';
      } catch {
        try {
          release();
        } catch {
          // 戻せない時は、もう打つ手が無い（画面は次の操作で作り直される）
        }
        return 'released';
      }
    },
  };
}

/** 結果の形が違う（`undefined`・`ok` が真偽でない・オブジェクトでない）時は失敗として扱う（成功と取り違えない） */
export function normalizeApplyResult(r: unknown): ApplyResultLike {
  if (typeof r !== 'object' || r === null) return { ok: false };
  const o = r as { ok?: unknown; errors?: unknown };
  if (typeof o.ok !== 'boolean') return { ok: false };
  const errors = Array.isArray(o.errors) ? (o.errors as unknown[]).filter((e): e is string => typeof e === 'string') : undefined;
  const base: ApplyResultLike = errors === undefined ? { ok: o.ok } : { ok: o.ok, errors };
  return (o as { stay?: unknown }).stay === true ? { ...base, stay: true } : base;
}

// ─── 画面の中の行き先（`router.push`・`replace`・`navigate` へ渡す値の検査） ───────────────────────────────

/** 画面の外へ出ない行き先の安全な戻り先（検査に通らない値の代わり） */
export const INTERNAL_HREF_FALLBACK = '/proplus';

/** アプリの中のパスか：`/` で始まり、2つ目が `/` でなく、英数字・`-`・`_`・`/`・`[`・`]`・`(`・`)` だけ（`mailto:`・`https:`・`//host`・空・`?`・`#` を通さない） */
export function isInternalPath(p: unknown): p is string {
  return typeof p === 'string' && /^\/(?!\/)[A-Za-z0-9_\-/\[\]()]*$/.test(p);
}

/**
 * `router.push`・`replace`・`navigate` へ渡す前に通す。文字列ならアプリの中のパス、オブジェクトなら `pathname` がアプリの中のパスであるものだけ通し、
 * 通らなければ `INTERNAL_HREF_FALLBACK`。**検索語・入力を外のアプリへ渡す経路（`mailto:`・`https:`・他のスキーム）を作らない**
 * （静的な規則 `routerCallViolations` が、画面の `router` の呼び出しの引数を、リテラルのパスかこの関数の呼び出しだけに限る）
 */
export function internalHref<T extends string | { pathname: string }>(href: T): T | typeof INTERNAL_HREF_FALLBACK {
  if (typeof href === 'string') return isInternalPath(href) ? href : INTERNAL_HREF_FALLBACK;
  return typeof href === 'object' && href !== null && isInternalPath(href.pathname) ? href : INTERNAL_HREF_FALLBACK;
}

export type ApplyFlowDeps = {
  gate: BusyGate;
  deferral: LeaveDeferral;
  /** 実際の保存（`() => apply(op)`）。投げた時・結果の形が違う時は失敗として扱う */
  apply: () => Promise<unknown>;
  /**
   * 保存の前の確かめ（この操作が旅行へ書く時：その旅行がまだあるか）。`false` なら保存せず、`unavailableError` を理由に残って失敗。
   * 確かめが投げた時は確かめられないので通す（旅行の読み取りの失敗で保存を止めない）
   */
  precheck?: () => Promise<boolean>;
  /** いま前面にある画面か（`navigation.isFocused()`）。戻る直前に確かめる */
  isFocused: () => boolean;
  fallbackError: string;
  unavailableError: string;
  leaveOnSuccess: boolean;
  onBusy: (busy: boolean) => void;
  /** 理由の行を画面へ。始める時は `[]`（前の失敗を消す）、失敗した時は理由 */
  onErrors: (errors: string[]) => void;
  onLeave: () => void;
  /** 門を取って始める時（前の失敗を消した後）。削除中の印を立てる時に使う。門が閉じていて何もしない時は呼ばない */
  onStart?: () => void;
  /** 終わって**この画面に残る**時（`done`・`failed`）。削除中の印を外す時に使う。`leave`・`none` では呼ばない（離れる画面の状態を戻して、消えかけの表示を出さない） */
  onStay?: () => void;
};

async function computeOutcome(d: ApplyFlowDeps): Promise<{ action: FlowAction; errors: string[] }> {
  const failed = (errors?: readonly string[]) => ({ action: 'failed' as const, errors: failureLines(errors, d.fallbackError) });
  try {
    d.onBusy(true);
    d.onErrors([]);
    d.onStart?.();
  } catch {
    return failed(); // 始める道具が投げた：保存しない
  }
  if (d.precheck) {
    let ok = true;
    try {
      ok = (await d.precheck()) !== false;
    } catch {
      ok = true;
    }
    if (!ok) return failed([d.unavailableError]);
  }
  let result: ApplyResultLike;
  try {
    result = normalizeApplyResult(await d.apply());
  } catch {
    result = { ok: false };
  }
  let focused = true;
  try {
    focused = d.isFocused();
  } catch {
    // 確かめられない時は前面として扱う（成功を失敗と見せない）
  }
  return settleApply(result, { focused, leaveOnSuccess: d.leaveOnSuccess, fallbackError: d.fallbackError });
}

/**
 * 1回の操作を流す：門を取る（取れなければ何もしない）→ 忙しい印 → 保存の前の確かめ → 保存 → 結果で分岐。
 * **離れる時（`leave`）は門も忙しい印も戻さない**（画面が畳まれるまで押せないまま。戻る動きの間に、もう一度押されて二重に保存しないため）。
 * 前面にない時の成功（`none`）は、戻る動きを預かり（`deferral`）、前面に来た時に戻る。残る時（`done`・`failed`）は戻して、また押せるようにする。
 * **道具（`onBusy`・`onErrors`・`onStart`・`onLeave`・`onStay`）が投げても、門は必ず開ける**（開けるのは道具を呼ぶ前）。
 * 返り値は、動いたなら最後の動き、門が閉じていて何もしなかったなら `'busy'`
 */
export async function runApplyFlow(d: ApplyFlowDeps): Promise<FlowAction | 'busy'> {
  if (!d.gate.enter()) return 'busy';
  let outcome: { action: FlowAction; errors: string[] };
  try {
    outcome = await computeOutcome(d);
  } catch {
    outcome = { action: 'failed', errors: failureLines(undefined, d.fallbackError) };
  }
  d.gate.settle();
  const stays = (a: FlowAction) => a === 'done' || a === 'failed';
  if (stays(outcome.action)) d.gate.exit(); // 道具を呼ぶ前に開ける（道具が投げても閉じたままにならない）
  const guarded = (f: (() => void) | undefined) => {
    try {
      f?.();
    } catch {
      // 画面の道具の失敗は握りつぶす（残りの後始末を止めない）
    }
  };
  let action = outcome.action;
  if (action === 'leave') {
    try {
      d.onLeave();
    } catch {
      // 戻る動きが投げた：画面に残る。押せる状態へ戻して、理由を出す
      action = 'failed';
      d.gate.exit();
      outcome = { action, errors: failureLines(undefined, d.fallbackError) };
    }
  }
  if (action === 'none') d.deferral.defer();
  if (stays(action)) {
    guarded(() => d.onBusy(false));
    if (action === 'failed') guarded(() => d.onErrors(outcome.errors));
    guarded(d.onStay);
  }
  return action;
}

// ─── hook の判断（opts → 流れへ渡す値・戻る動き・旅行の確かめ・前面に来た時の後始末）──────────────────────────────
//
// `hooks/use-apply-flow.ts` は React の状態・store の `apply`・画面遷移の道具（`FlowTools`）を**渡すだけ**で、判断は下の関数が持つ
// （W-14 の独立検品 M24〜M27：判断が hook にあると、`node --test` で実行できず、書き換えが試験・型の検査を通り抜けた）。
// 依存（router の動き・旅行の読み取り・前面かの確かめ）は引数で受け、React・expo に依らない。

/** `flow.run(op, opts)` の `opts`。データだけ（戻る動き・結果の読み取りは渡せない） */
export type ApplyFlowOptions = {
  /** 成功したら画面を離れる（保存・削除・写す）。しない（一覧のチェック・固定・並べ替え）なら省く */
  leaveOnSuccess?: boolean;
  /** 削除の保存の間、`deleting` を立てる */
  intent?: 'delete';
  /** この旅行へ書く操作（追加・写す）。保存の前に、その旅行がまだあるかを確かめる */
  requireTripId?: number | null;
  /** この保存が成功したら消す、共有の受け箱の 1 件（PP-09-C）。画面を離れた後に保存が終わっても消す */
  sharedItemId?: string | null;
  /** その保存の地図のリンク（受け箱の 1 件にリンクが 2 つ以上ある時、そろうまで消さないため） */
  sharedLink?: string | null;
};

/** hook が渡す道具。`H` は遷移先の型（expo-router の `Href`）。この関数群は遷移先の中身を見ない */
export type FlowTools<H> = {
  gate: BusyGate;
  deferral: LeaveDeferral;
  /** 旅行の一覧を読む（**アーカイブ済みを含む**。読むだけで、使用中の旅行を選ばない・変えない） */
  readTrips: () => Promise<readonly { id: number }[]>;
  isFocused: () => boolean;
  /** この画面の Stack での位置（`navigation.getState()?.index`）。0 は「最初の画面＝戻り先が無い」 */
  getStackIndex: () => number | undefined;
  /** 戻り先が無い時に置き換える先（描画のたびに作り直されても、呼ぶ時点の値を使う） */
  getFallback: () => H;
  back: () => void;
  replace: (href: H) => void;
  fallbackError: string;
  unavailableError: string;
  setBusy: (busy: boolean) => void;
  setErrors: (errors: string[]) => void;
  setDeleting: (deleting: boolean) => void;
  /** 受け箱の 1 件を消す（保存が成功した時だけ呼ぶ） */
  consumeShared: (id: string, link?: string | null) => void;
};

/**
 * 画面を離れる動きの選び方：戻れる時（Stack の最初の画面でない・位置が分からない）は `back`、戻れない時（一覧を経ずに直接開かれた＝位置 0）は
 * 戻り先（`fallback`）へ `replace`
 */
export function leaveFlow<H>(t: Pick<FlowTools<H>, 'getStackIndex' | 'getFallback' | 'back' | 'replace'>): void {
  if (t.getStackIndex() === 0) t.replace(t.getFallback());
  else t.back();
}

/**
 * 保存の前の旅行の確かめ：その旅行が**まだあるか**。読んだ一覧（アーカイブ済みを含む）に `tripId` があれば真。
 * アーカイブ済み（終了した）旅行は「ある」と扱う：Pro+ のデータの核は旅行の状態を見ず（`tripId` が有限の数かだけ）、終了した旅行のメモ・持ち物・
 * リマインダーを書ける。「見つかりません」と出すのは、旅行が一覧から消えた時だけ。読み取りが投げたら、そのまま投げる（`runApplyFlow` が通す）
 */
export async function tripStillExists(tripId: number, readTrips: FlowTools<unknown>['readTrips']): Promise<boolean> {
  return (await readTrips()).some((trip) => trip.id === tripId);
}

/** 保存が成功した時だけ、受け箱の 1 件を消す。消すのに失敗しても、保存の結果は変えない */
function consumingApply(tools: Pick<FlowTools<unknown>, 'consumeShared'>, apply: () => Promise<unknown>, id: string | null, link: string | null): () => Promise<unknown> {
  if (id === null) return apply;
  return async () => {
    const result = await apply();
    if (normalizeApplyResult(result).ok) {
      try {
        tools.consumeShared(id, link);
      } catch {
        // 受け箱に残るだけ
      }
    }
    return result;
  };
}

/**
 * `opts` と道具から、`runApplyFlow` へ渡す値を作る。hook の `run` はこれを呼んで `runApplyFlow` へ渡すだけ。
 * - 成功で離れるのは `leaveOnSuccess === true` の時だけ
 * - 旅行の確かめ（`precheck`）は `requireTripId` が数の時だけ（`null`・省略なら確かめない）
 * - 削除（`intent: 'delete'`）の時だけ、始める時に `deleting` を立て、残る時に外す
 */
export function buildApplyFlowDeps<H>(tools: FlowTools<H>, apply: () => Promise<unknown>, opts: ApplyFlowOptions): ApplyFlowDeps {
  const tripId = opts.requireTripId ?? null;
  const deleting = opts.intent === 'delete';
  return {
    gate: tools.gate,
    deferral: tools.deferral,
    apply: consumingApply(tools, apply, opts.sharedItemId ?? null, opts.sharedLink ?? null),
    precheck: tripId === null ? undefined : () => tripStillExists(tripId, tools.readTrips),
    isFocused: tools.isFocused,
    fallbackError: tools.fallbackError,
    unavailableError: tools.unavailableError,
    leaveOnSuccess: opts.leaveOnSuccess === true,
    onBusy: tools.setBusy,
    onErrors: tools.setErrors,
    onLeave: () => leaveFlow(tools),
    onStart: deleting ? () => tools.setDeleting(true) : undefined,
    onStay: deleting ? () => tools.setDeleting(false) : undefined,
  };
}

/**
 * 画面が前面に来た時の後始末：前面でない間に成功した操作があれば、戻る（`leaveFlow`）。戻る動きが投げたら、押せる状態へ戻す
 * （門・忙しい印・削除中の印。**戻せないまま門を閉じておくと、画面が押せなくなる**）
 */
export function resumeDeferredLeave<H>(tools: FlowTools<H>): ReturnType<LeaveDeferral['resume']> {
  return tools.deferral.resume({
    leave: () => leaveFlow(tools),
    release: () => {
      tools.gate.exit();
      tools.setBusy(false);
      tools.setDeleting(false);
    },
  });
}
