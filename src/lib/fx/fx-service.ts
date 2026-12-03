/**
 * 為替の取得のサービス（W-09・設計書 §4-9・§4-11）：契機 → `shouldFetch` → 取得 → 検査 → 保存 → 使用中の旅行へ反映。
 * **`FxSource`（通信）を呼べるのはここだけ**（INV-10 の静的テスト 1）で、ここを import してよいのは `hooks/use-fx*.ts` だけ（同 2）。
 * `db/queries/history`・`stores/*` を import しない（記録を書き換えない・store を知らない：INV-01・§4-13 の T-FX-2）。
 *
 * 流れ（`runFxRefresh`）：
 *   1. プランが Pro 未満 → 何も読まず終わる（無料版は kv にも触れない）
 *   2. 設定を読む。同意が無い（未選択・取り消し・版が古い）→ 終わる（通信しない・何も書かない：INV-09）
 *   3. 状態・スナップショット（・`launch`/`foreground` は旅行）を読み、`shouldFetch` が偽なら終わる（間隔の内側・定期更新が off・使用中の旅行が自動でない）
 *   4. 取得（`FxSource.fetchLatest`。10秒で打ち切り）。失敗は `stateAfterFailure` を `fx_state_v1` に書く（**最後の成功のスナップショットは消さない・上書きしない**）
 *   5. 検査（`validateSnapshot`。形・値の範囲・日付・未来の取得日時・模擬の出所は `allowMock`＝この Build の出所が `mock` の時だけ）。不合格は `invalid` の失敗
 *   6. 保存（スナップショット）→ 使用中の旅行へ反映（`fx-apply-core.ts` の判断。書くのは `trip-auto-rate.ts` の `setTripAutoRate` だけ）
 *      → 状態（`stateAfterSuccess`）。**書いた旅行の id を返す**（hooks が読み直して store へ入れる：§4-3）
 * 旅行へ書けなかった時（`not_applied`・`invalid_auto_rate`・書き込みの例外）は、**成功にしない**：`fx_state_v1.tripUpdateFailure` に残し、結果にも返す
 * （スナップショットの保存の成功と、旅行への反映の失敗は区別する。取得の失敗ではないので、失敗の間隔〈バックオフ〉は始めない）。
 *
 * - **1回に通信は1本**：実行中に別の契機が来たら同じ Promise を待つ（モジュールの1か所の `inflight`）
 * - 例外を外へ出さない（保存先・旅行の読み書き・出所のどれが投げても `status: 'error'` か各項目の失敗として返す）
 * - 「確認と書き込みの間に別の処理が挟まらない」は `trip-auto-rate.ts` の1文（方式・手入力なし・組の照合が SQL の中）に任せる。ここで同じ確認をやり直さない
 */
import { FX_SOURCE, FX_VALIDATION } from '../../config/fx';
import { CURRENCY_CODES, isCurrencyCode } from '../../constants/currencies';
import { isTierAtLeast } from '../plan-tier-core';
import { isActiveTripAuto, planTripAutoApply, type ApplyTrip } from './fx-apply-core';
import {
  hasFxConsent,
  shouldFetch,
  stateAfterFailure,
  stateAfterSuccess,
  type FxFetchError,
} from './fx-schedule-core';
import { isoInstantToMs } from './fx-staleness-core';
import { validateSnapshot, type AutoRateValue, type FxSnapshot } from './fx-snapshot-core';
import { createFxSource, type FxFetchLike, type FxSource } from './fx-source';
import type { FxRunHooks, FxRunRequest, FxRunResult, FxTripAccess, FxTripUpdate } from './fx-run-types';
import type { FxStorage, FxStoredState, TripUpdateFailure } from './fx-storage-core';

export type FxServiceDeps<Row extends ApplyTrip = ApplyTrip> = {
  source: FxSource;
  storage: FxStorage;
  trips: FxTripAccess<Row>;
  now: () => Date;
  /** 表にある通貨か（検査で表に無い通貨を捨てる） */
  isKnownCurrency: (code: string) => boolean;
  /**
   * この環境で取得を使うか（Web の本番では偽＝通信の入口を隠す・設計書 §4-12）。省略時は使う。
   * **通信を出す関数（`runFxRefresh`）の一番内側で見る**ので、`use-fx` を通らない呼び方でも効く
   */
  available?: () => boolean;
};

export type { FxRunHooks, FxRunRequest, FxRunResult, FxTripAccess, FxTripUpdate } from './fx-run-types';

/**
 * 状態を kv へ書けなかった時の、アプリが動いている間だけのメモ（保存先ごと）。次の契機が「最後に試した時刻」・失敗の回数・次の自動の試みを
 * 守れるように、読んだ状態より新しければ、こちらを使う（kv が書けない端末で、前面復帰のたびに通信しない）。書けたら消す
 */
const unsavedStates = new WeakMap<object, FxStoredState>();

function attemptMs(state: FxStoredState | undefined): number {
  const ms = state ? isoInstantToMs(state.lastAttemptAt) : null;
  return ms === null ? -Infinity : ms;
}

function withUnsaved(storage: FxStorage, stored: FxStoredState): FxStoredState {
  const memo = unsavedStates.get(storage);
  return memo !== undefined && attemptMs(memo) > attemptMs(stored) ? memo : stored;
}

async function saveState(storage: FxStorage, state: FxStoredState): Promise<boolean> {
  const saved = await storage.writeState(state);
  if (saved) unsavedStates.delete(storage);
  else unsavedStates.set(storage, state);
  return saved;
}

/** 応答の取得日時が、保存済みのスナップショットより古いか（同じは偽。保存済みが端末の今より許容を超えて先なら比べない） */
function isOlderThanStored(incoming: FxSnapshot, stored: FxSnapshot | null, now: Date): boolean {
  if (stored === null) return false;
  const inMs = isoInstantToMs(incoming.fetchedAt);
  const storedMs = isoInstantToMs(stored.fetchedAt);
  if (inMs === null || storedMs === null) return false;
  if (storedMs > now.getTime() + FX_VALIDATION.futureToleranceMs) return false;
  return inMs < storedMs;
}

const UPDATE_FAILURE_AT = (now: Date): string => now.toISOString();

/** 取得の後の同意の読み直しの結果：`given`＝同意が今もある／`revoked`＝読めて同意が無い（取り消し）／`unreadable`＝置き場が読めなかった */
type ConsentCheck = 'given' | 'revoked' | 'unreadable';

/** 旅行へ書く直前の同意の読み直しで書かずに終えた時の印（`FxTripUpdate` ではない） */
type ApplyAbort = { abort: 'revoked' | 'unreadable' };

/**
 * 書こうとした旅行が、書く前に変わっていた（別の旅行へ切り替え・アーカイブ・手動へ切り替え・削除・L や H の変更）かを、読み直して見分ける。
 * 読み直した旅行に同じ組の値をまだ書く計画が立つなら、本当の失敗（条件が合っているのに 0 件）。そうでなければ割り込み
 */
async function classifyNoWrite(deps: FxServiceDeps, plan: { tripId: number; value: AutoRateValue }, snapshot: FxSnapshot, now: Date): Promise<FxTripUpdate> {
  const failed: FxTripUpdate = { kind: 'failed', tripId: plan.tripId, reason: 'not_applied' };
  try {
    const row = await deps.trips.getTrip(plan.tripId);
    if (row === null) return { kind: 'skipped', reason: 'trip_changed', tripId: plan.tripId };
    const again = planTripAutoApply([row], snapshot, now);
    const stillWritable = again.action === 'write' && again.value.local === plan.value.local && again.value.home === plan.value.home;
    return stillWritable ? failed : { kind: 'skipped', reason: 'trip_changed', tripId: plan.tripId };
  } catch {
    return failed;
  }
}

async function applyToTrips(
  deps: FxServiceDeps,
  snapshot: FxSnapshot,
  now: Date,
  checkConsent: () => Promise<ConsentCheck>,
): Promise<FxTripUpdate | ApplyAbort> {
  let trips: ApplyTrip[];
  try {
    trips = await deps.trips.listTrips();
  } catch {
    return { kind: 'failed', tripId: null, reason: 'write_error' };
  }
  const plan = planTripAutoApply(trips, snapshot, now);
  if (plan.action === 'skip') return { kind: 'skipped', reason: plan.reason, tripId: plan.tripId };
  if (plan.action === 'confirm') return {
      kind: 'confirm',
      tripId: plan.tripId,
      value: plan.value,
      previousRate: plan.previousRate,
      reason: plan.reason,
      guideRate: plan.guideRate,
    };
  // 書く直前の最後の検査（`trip-auto-rate.ts` と同じ規則）。通らない値は書かない
  const value = deps.trips.parseValue(plan.value);
  if (value === null) return { kind: 'failed', tripId: plan.tripId, reason: 'invalid_auto_rate' };
  // 旅行を読んだ後も同意を取り消せるので、書く直前にもう一度見る（取り消されていたら書かない）
  const consent = await checkConsent();
  if (consent !== 'given') return { abort: consent };
  try {
    const changed = await deps.trips.setTripAutoRate(plan.tripId, value);
    // 0 件：割り込み（書く相手が変わった）か、条件が合っているのに書けない本当の失敗かを見分ける（画面が「失敗」と見せない）
    return changed ? { kind: 'applied', tripId: plan.tripId } : await classifyNoWrite(deps, plan, snapshot, now);
  } catch {
    return { kind: 'failed', tripId: plan.tripId, reason: 'write_error' };
  }
}

async function execute(deps: FxServiceDeps, req: FxRunRequest, hooks: FxRunHooks): Promise<FxRunResult> {
  const { trigger, tier } = req;
  // 0. この環境で使わない（Web の本番）なら、何もしない
  if (deps.available !== undefined && !deps.available()) return { status: 'skipped', reason: 'platform' };
  // 1. Pro 未満は何も読まない
  if (!isTierAtLeast(tier, 'pro')) return { status: 'skipped', reason: 'tier' };
  const now = deps.now();
  // 2. 同意が無ければ通信しない・何も書かない
  const settings = await deps.storage.readSettings();
  if (!hasFxConsent(settings)) return { status: 'skipped', reason: 'consent' };
  // 3. 契機の判定。設定・プランだけで決まる部分を先に見て（旅行は読まない）、通らなければ DB を読まずに終わる
  const base = { tier, settings, now } as const;
  if (!shouldFetch(trigger, { ...base, state: null, snapshot: null, activeTripAuto: true })) {
    return { status: 'skipped', reason: 'not_due' };
  }
  const prevState = withUnsaved(deps.storage, await deps.storage.readState());
  const prevSnapshot = await deps.storage.readSnapshot();
  let activeTripAuto = false;
  if (trigger === 'launch' || trigger === 'foreground') {
    try {
      activeTripAuto = isActiveTripAuto(await deps.trips.listTrips(), now);
    } catch {
      activeTripAuto = false; // 旅行が読めなければ通信しない側に倒す
    }
  }
  if (!shouldFetch(trigger, { ...base, state: prevState, snapshot: prevSnapshot, activeTripAuto })) {
    return { status: 'skipped', reason: 'not_due' };
  }

  // 4. 取得（1回に1本）
  hooks.onFetchStart?.();
  let fetched: Awaited<ReturnType<FxSource['fetchLatest']>>;
  try {
    fetched = await deps.source.fetchLatest(new AbortController().signal);
  } catch {
    fetched = { ok: false, error: 'network' };
  }
  const after = deps.now();

  // 通信している間に同意が取り消されたら、何も書かない（スナップショット・状態・旅行）。
  // 置き場が**読めなかった**時も結果は捨てる（書かない側）が、取り消しではないので、**試みはメモリのメモへ残し**、次の契機は失敗の間隔に従わせる
  const checkConsent = async (): Promise<ConsentCheck> => {
    const read = await deps.storage.readSettingsChecked();
    if (!read.ok) return 'unreadable';
    return hasFxConsent(read.settings) ? 'given' : 'revoked';
  };
  const abortRun = (why: 'revoked' | 'unreadable'): FxRunResult => {
    if (why === 'unreadable') {
      unsavedStates.set(deps.storage, { ...stateAfterFailure(prevState, 'network', after), tripUpdateFailure: prevState.tripUpdateFailure });
      return { status: 'skipped', reason: 'storage' };
    }
    return { status: 'skipped', reason: 'consent' };
  };

  const fail = async (error: FxFetchError): Promise<FxRunResult> => {
    const consent = await checkConsent();
    if (consent !== 'given') return abortRun(consent);
    // 最後の成功のスナップショットには触れない。状態だけ書く（旅行への反映の失敗の記録は引き継ぐ）
    const state: FxStoredState = { ...stateAfterFailure(prevState, error, after), tripUpdateFailure: prevState.tripUpdateFailure };
    const stateSaved = await saveState(deps.storage, state);
    return { status: 'failed', error, state, stateSaved };
  };
  if (!fetched.ok) return fail(fetched.error);

  // 5. 検査（模擬の出所は、この Build が選んだ出所が mock の時だけ通す）
  const validated = validateSnapshot(fetched.snapshot, {
    now: after,
    previous: prevSnapshot,
    isKnownCurrency: deps.isKnownCurrency,
    allowMock: deps.source.id === 'mock',
  });
  if (!validated.ok) return fail('invalid');
  const consentAfter = await checkConsent();
  if (consentAfter !== 'given') return abortRun(consentAfter);

  // 6. 保存 → 旅行へ反映 → 状態。応答の取得日時が保存済みより古ければ、保存せず（上書きせず）、保存済みのものを旅行へ反映する（INV-11）
  const snapshotOutdated = isOlderThanStored(validated.snapshot, prevSnapshot, after);
  const snapshot = snapshotOutdated && prevSnapshot !== null ? prevSnapshot : validated.snapshot;
  const snapshotSaved = snapshotOutdated ? false : await deps.storage.writeSnapshot(snapshot);
  const applied = await applyToTrips(deps, snapshot, after, checkConsent);
  if ('abort' in applied) return abortRun(applied.abort);
  const tripUpdate = applied;
  let tripUpdateFailure: TripUpdateFailure | null = null;
  if (tripUpdate.kind === 'failed') {
    tripUpdateFailure = { at: UPDATE_FAILURE_AT(after), tripId: tripUpdate.tripId, reason: tripUpdate.reason };
  }
  const state: FxStoredState = { ...stateAfterSuccess(prevState, after), tripUpdateFailure };
  const stateSaved = await saveState(deps.storage, state);
  return {
    status: 'fetched',
    snapshot,
    snapshotSaved,
    snapshotOutdated,
    state,
    stateSaved,
    tripUpdate,
    updatedTripIds: tripUpdate.kind === 'applied' ? [tripUpdate.tripId] : [],
  };
}

/** 実行中の1本（モジュールの1か所）。全部の呼び手が同じ Promise を待つ */
let inflight: Promise<FxRunResult> | null = null;

/**
 * 契機を受けて、必要なら取得して旅行へ反映する。**投げない**。実行中なら、その実行の結果を返す（通信は1本）。
 */
export function runFxRefresh(deps: FxServiceDeps, req: FxRunRequest, hooks: FxRunHooks = {}): Promise<FxRunResult> {
  if (inflight !== null) return inflight;
  const promise: Promise<FxRunResult> = Promise.resolve()
    .then(() => execute(deps, req, hooks))
    .catch((): FxRunResult => ({ status: 'error' }))
    .finally(() => {
      inflight = null;
    });
  inflight = promise;
  return promise;
}

/** この Build の出所（`config/fx.ts` の `FX_SOURCE`）で、依存を作る。`source` を渡せば、それを使う（テスト） */
export function createFxServiceDeps<Row extends ApplyTrip = ApplyTrip>(args: {
  storage: FxStorage;
  trips: FxTripAccess<Row>;
  userAgent?: string;
  fetch?: FxFetchLike;
  now?: () => Date;
  source?: FxSource;
  available?: () => boolean;
}): FxServiceDeps<Row> {
  const now = args.now ?? (() => new Date());
  const source =
    args.source ??
    createFxSource(FX_SOURCE, {
      fetch: args.fetch,
      now,
      userAgent: args.userAgent,
      quotes: CURRENCY_CODES.filter((code) => code !== 'USD'),
    });
  return { source, storage: args.storage, trips: args.trips, now, isKnownCurrency: isCurrencyCode, available: args.available };
}
