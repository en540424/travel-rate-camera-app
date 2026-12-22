/**
 * 旅行の完全削除（PX-07）と全データの削除（PX-08）の DB の文（HD-02）。設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-1・§3-2・§3-6〜3-8。
 * 画面・流れ・印・Pro+ は持たない。写真のファイルには触らない（消す写真の名前の元になる `image_uri` の文字列を渡すだけ）。
 *
 * 決まり：
 * - 値は全部 bind で渡す。tripId・上限・待つ長さが正しくない時は、何も流さず `invalid` を返す
 * - 成否は `changes` で決めない（iOS は別の文の数が返り得る）。取引の外で行を読み直して決める
 * - 例外は握り潰さず、判別できる型の `error` に載せて返す
 * - schema・索引・`sqlite_sequence` に触らない（id を再利用させない）
 *
 * 限り：「取引の外」は読む前と後の 2 回で確かめる。2 回の間に別の取引が始まって終わった場合は分からない。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { getActiveTrips } from '@/db/queries/trips';

/** 取引の外になるのを待つ時に、見直す間隔 */
export const HARD_DELETE_POLL_MS = 200;
/** 記録の掃きで DELETE を流す回数の上限（§3-2） */
export const HARD_DELETE_SWEEP_MAX_ROUNDS = 10;

export interface WaitOptions {
  /** 取引の外になるのを待つ上限。0 は 1 回だけ見る */
  waitMs: number;
  /** 試験で差し替える */
  sleep?: (ms: number) => Promise<void>;
}

export type Invalid = { kind: 'invalid' };
export type Unknown = { kind: 'unknown'; error?: unknown };

export type TripPresence = { kind: 'present'; isActive: boolean } | { kind: 'absent' } | Unknown | Invalid;

/** 確認した時の `MAX(id)`。行が無ければ 0 */
export interface IdCeiling {
  maxTripId: number;
  maxHistoryId: number;
}

export type IdCeilingResult = { kind: 'ok'; ceiling: IdCeiling } | Unknown | Invalid;

export type DeleteTripRowResult =
  | { kind: 'deleted' }
  /** 旅行は残っている（コミットしていない） */
  | { kind: 'present'; error?: unknown }
  /** DELETE は流したが、成否が分からない */
  | Unknown
  /** 取引の外にならないので、DELETE を流していない */
  | { kind: 'not_started'; error?: unknown }
  | Invalid;

export interface SweepOptions extends WaitOptions {
  /**
   * これから消す記録の `image_uri`（重なりなし・空なら呼ばない）。呼び手は印へ書いて読み直し、**書けた時だけ true** を返す。
   * true でなければ記録を消さない（I-7）
   */
  keepImageUris: (imageUris: string[]) => Promise<boolean>;
}

export type SweepResult =
  /** 取引の外で読んで、`trip_id = X` の記録が 0 件 */
  | { kind: 'done' }
  /** 旅行の行が在る。記録は消していない */
  | { kind: 'trip_present' }
  | Unknown
  | { kind: 'photos_not_kept'; error?: unknown }
  /** `MAX(id)` が前の回以下で、控えていない写真も無い（消したはずの行が残っている） */
  | { kind: 'no_progress'; error?: unknown }
  /** 記録が増え続けて、回数の上限に達した */
  | { kind: 'round_limit' }
  | Invalid;

export interface SurvivingRecord {
  id: number;
  /** 旅行の行がもう無い記録は null（存在しない旅行へ場所を付け替えないため） */
  trip_id: number | null;
}

export type SurvivingRecordsResult = { kind: 'ok'; records: SurvivingRecord[] } | Unknown | Invalid;

export type ClearedCheckResult = { kind: 'cleared' } | { kind: 'not_cleared' } | Unknown | Invalid;

export type DeleteAllDbDataResult =
  | { kind: 'cleared' }
  | { kind: 'not_cleared'; error?: unknown }
  /** `transactionOpen`：自分が始めた取引を閉じられなかった。この接続のこの後の書き込みは残らないので、開き直しを案内する */
  | { kind: 'unknown'; error?: unknown; transactionOpen?: true }
  /** 取引の外にならない・BEGIN できないので、何も消していない */
  | { kind: 'not_started'; error?: unknown }
  | Invalid;

const DELETE_TRIP_SQL = 'DELETE FROM trips WHERE id = ?';

const SWEEP_MAX_SQL = 'SELECT MAX(id) AS maxId FROM conversion_history WHERE trip_id = ?';

const SWEEP_IMAGES_SQL = `SELECT DISTINCT image_uri FROM conversion_history
 WHERE trip_id = ? AND id <= ? AND image_uri IS NOT NULL`;

/** 旅行の行が在る間は 0 件になる。写真の在る記録は、この回に控えた名前（JSON の配列で bind）の物だけを消す */
const SWEEP_DELETE_SQL = `DELETE FROM conversion_history
 WHERE trip_id = ? AND id <= ?
   AND NOT EXISTS (SELECT 1 FROM trips WHERE trips.id = conversion_history.trip_id)
   AND (image_uri IS NULL OR image_uri IN (SELECT value FROM json_each(?)))`;

const SURVIVING_SQL = `SELECT h.id AS id, t.id AS trip_id
  FROM conversion_history h LEFT JOIN trips t ON t.id = h.trip_id
 WHERE h.trip_id IS NULL OR h.trip_id <> ?
 ORDER BY h.id`;

/** 全削除で消す記録（旅行の行を消した**後**に流す）。上限以下の記録と、旅行の無くなった記録。`trip_id` が NULL の後の記録は残る */
const ALL_HISTORY_CONDITION = 'id <= ? OR (trip_id IS NOT NULL AND trip_id NOT IN (SELECT id FROM trips))';

/** 終了していない旅行が在るのに、使用中が 1 件も無ければ 1（I-20） */
const MISSING_ACTIVE_SQL = `SELECT EXISTS (SELECT 1 FROM trips WHERE archived_at IS NULL)
   AND NOT EXISTS (SELECT 1 FROM trips WHERE archived_at IS NULL AND is_active = 1) AS missing`;

const isTripId = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 1;
const isCeilingValue = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;
const isCeiling = (c: IdCeiling | null | undefined): boolean => isCeilingValue(c?.maxTripId) && isCeilingValue(c?.maxHistoryId);
const isWaitMs = (v: unknown): boolean => Number.isFinite(v) && (v as number) >= 0;
/** 引数そのものが無くても投げない */
const isWait = (w: WaitOptions | null | undefined): boolean => isWaitMs(w?.waitMs);

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 取引の中か。確かめる口が無い・投げる時は投げる（呼び手は「分からない」にする） */
async function inTransaction(db: SQLiteDatabase): Promise<boolean> {
  if (typeof db.isInTransactionAsync !== 'function') {
    throw new Error('hard delete: isInTransactionAsync is not available');
  }
  return (await db.isInTransactionAsync()) !== false;
}

type Outside<T> = { ok: true; value: T } | { ok: false; error?: unknown };

/** 取引の外で読む。読む前か後に取引の中なら、上限まで読み直す（未確定の行を事実にしない） */
async function readOutsideTransaction<T>(
  db: SQLiteDatabase,
  wait: WaitOptions,
  read: () => Promise<T>,
): Promise<Outside<T>> {
  const sleep = wait.sleep ?? defaultSleep;
  const attempts = Math.floor(wait.waitMs / HARD_DELETE_POLL_MS) + 1;
  try {
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await sleep(HARD_DELETE_POLL_MS);
      if (await inTransaction(db)) continue;
      const value = await read();
      if (await inTransaction(db)) continue;
      return { ok: true, value };
    }
  } catch (error) {
    return { ok: false, error };
  }
  return { ok: false };
}

/** 失敗の時だけ `error` を持たせる */
const failed = <K extends string>(kind: K, error: unknown): { kind: K; error?: unknown } =>
  error === undefined ? { kind } : { kind, error };

/** 旅行の行が在るか（A-4）。開始・続き・各手順の前の読み直しは全部これを使う */
export async function readTripPresence(db: SQLiteDatabase, tripId: number, wait: WaitOptions): Promise<TripPresence> {
  if (!isTripId(tripId) || !isWait(wait)) return { kind: 'invalid' };
  const read = await readOutsideTransaction(db, wait, () =>
    db.getFirstAsync<{ is_active: number }>('SELECT is_active FROM trips WHERE id = ?', tripId),
  );
  if (!read.ok) return failed('unknown', read.error);
  return read.value ? { kind: 'present', isActive: read.value.is_active === 1 } : { kind: 'absent' };
}

/**
 * 旅行と記録の上限を、取引の外で 1 文で読む（A-1）。
 * 限り：読む前と後の確かめの間に取引が始まって ROLLBACK まで終わると、未確定の行が上限に入り得る（ほぼ起きない。そのままにする）。
 */
export async function readIdCeiling(db: SQLiteDatabase, wait: WaitOptions): Promise<IdCeilingResult> {
  if (!isWait(wait)) return { kind: 'invalid' };
  const read = await readOutsideTransaction(db, wait, () =>
    db.getFirstAsync<IdCeiling>(
      `SELECT (SELECT COALESCE(MAX(id),0) FROM trips) AS maxTripId,
              (SELECT COALESCE(MAX(id),0) FROM conversion_history) AS maxHistoryId`,
    ),
  );
  if (!read.ok) return failed('unknown', read.error);
  const row = read.value;
  if (!row || !isCeiling(row)) return { kind: 'unknown' };
  return { kind: 'ok', ceiling: { maxTripId: row.maxTripId, maxHistoryId: row.maxHistoryId } };
}

/**
 * PX-07 のコミット点：旅行の行の DELETE 1 文。取引は自分では始めない。
 * DELETE が投げても投げなくても、取引の外で行を読み直して決める。
 */
export async function deleteTripRow(
  db: SQLiteDatabase,
  tripId: number,
  options: { waitBeforeMs: number; waitAfterMs: number; sleep?: WaitOptions['sleep'] },
): Promise<DeleteTripRowResult> {
  const { waitBeforeMs, waitAfterMs, sleep } = options ?? {};
  if (!isTripId(tripId) || !isWaitMs(waitBeforeMs) || !isWaitMs(waitAfterMs)) return { kind: 'invalid' };
  const before = await readOutsideTransaction(db, { waitMs: waitBeforeMs as number, sleep }, async () => undefined);
  if (!before.ok) return failed('not_started', before.error);

  let failure: unknown;
  try {
    await db.runAsync(DELETE_TRIP_SQL, tripId);
  } catch (error) {
    failure = error;
  }

  const presence = await readTripPresence(db, tripId, { waitMs: waitAfterMs as number, sleep });
  if (presence.kind === 'absent') return { kind: 'deleted' };
  if (presence.kind === 'present') return failed('present', failure);
  return failed('unknown', failure ?? (presence.kind === 'unknown' ? presence.error : undefined));
}

/** 終了していない使用中の旅行が 1 件も無い時だけ、その旅行を使用中にする（1 文。利用者の切り替えを上書きしない） */
const ACTIVATE_IF_NONE_SQL = `UPDATE trips SET is_active = 1, updated_at = datetime('now')
 WHERE id = ? AND archived_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM trips WHERE archived_at IS NULL AND is_active = 1)`;

/**
 * `?1`（終了していない旅行）だけを使用中にして、`?2`（JSON の配列）の旅行を外す（1 文）。
 * `?2` のどれかがまだ使用中の時だけ動く（待つ間に利用者が切り替えて外れていれば、何もしない）。ここに無い旅行の使用中には触れない
 */
const MOVE_ACTIVE_SQL = `UPDATE trips SET is_active = (id = ?1), updated_at = datetime('now')
 WHERE (id = ?1 OR id IN (SELECT value FROM json_each(?2)))
   AND EXISTS (SELECT 1 FROM trips WHERE is_active = 1 AND id IN (SELECT value FROM json_each(?2)))
   AND EXISTS (SELECT 1 FROM trips WHERE id = ?1 AND archived_at IS NULL)`;

/** PX-07 の使用中の付け替え。効いたかは `changes` で決めず、呼び手が読み直す */
export async function activateTripIfNoneActive(db: SQLiteDatabase, tripId: number): Promise<void> {
  if (!isTripId(tripId)) return;
  await db.runAsync(ACTIVATE_IF_NONE_SQL, tripId);
}

/** 使用中を `fromIds` から `toId` へ移す（こちらの付け替えの後始末）。効いたかは呼び手が読み直す */
export async function moveActiveTrip(db: SQLiteDatabase, toId: number, fromIds: readonly number[]): Promise<void> {
  const from = fromIds.filter((id) => isTripId(id) && id !== toId);
  if (!isTripId(toId) || from.length === 0) return;
  await db.runAsync(MOVE_ACTIVE_SQL, toId, JSON.stringify(from));
}

/**
 * 消した旅行の記録を消す（PX-07 の手順 3・起動の続き・済みの印の掃き）。何度流してもよい。
 * 毎回、旅行の行が無い事を確かめ、写真の文字列を呼び手が控えてから、その id までを消す。
 * 写真の在る記録は、控えた名前の物だけを消す（控えの後で写真が変わった・付いた記録は、次の回で控えてから消す）。
 * `MAX(id)` が前の回以下で、控えていない写真も無ければ `no_progress`（回数の上限は `HARD_DELETE_SWEEP_MAX_ROUNDS`）。
 */
export async function sweepTripHistory(db: SQLiteDatabase, tripId: number, options: SweepOptions): Promise<SweepResult> {
  if (!isTripId(tripId) || !isWait(options) || typeof options.keepImageUris !== 'function') return { kind: 'invalid' };
  const { keepImageUris } = options;

  let previousMaxId = 0;
  const kept = new Set<string>();
  let failure: unknown;
  for (let round = 0; ; round++) {
    const presence = await readTripPresence(db, tripId, options);
    if (presence.kind === 'present') return { kind: 'trip_present' };
    if (presence.kind !== 'absent') return failed('unknown', presence.kind === 'unknown' ? presence.error : undefined);

    const state = await readOutsideTransaction(db, options, () =>
      db.getFirstAsync<{ maxId: number | null }>(SWEEP_MAX_SQL, tripId),
    );
    if (!state.ok) return failed('unknown', state.error);
    if (!state.value) return { kind: 'unknown' };
    const { maxId } = state.value;
    if (maxId === null) return { kind: 'done' };

    const images = await readOutsideTransaction(db, options, () =>
      db.getAllAsync<{ image_uri: string }>(SWEEP_IMAGES_SQL, tripId, maxId),
    );
    if (!images.ok) return failed('unknown', images.error);
    const uris = images.value.map((r) => r.image_uri);
    if (maxId <= previousMaxId && uris.every((u) => kept.has(u))) return failed('no_progress', failure);
    if (round >= HARD_DELETE_SWEEP_MAX_ROUNDS) return { kind: 'round_limit' };

    // 呼び手が配列を書き換えても、DELETE に渡す一覧は変わらない
    const names = JSON.stringify(uris);
    if (uris.length > 0) {
      try {
        if ((await keepImageUris([...uris])) !== true) return { kind: 'photos_not_kept' };
      } catch (error) {
        return { kind: 'photos_not_kept', error };
      }
      for (const u of uris) kept.add(u);
    }

    failure = undefined;
    try {
      await db.runAsync(SWEEP_DELETE_SQL, tripId, maxId, names);
    } catch (error) {
      // 効いたのに投げる事がある。次の回の読み直しで決める
      failure = error;
    }
    previousMaxId = maxId;
  }
}

/**
 * 消す旅行の記録を除いた、残る記録の全件（`trip_id` が NULL の記録を含む）。Pro+ の紐付けと場所の整理に使う。
 * 呼び手は `ReadonlyMap<記録の id, 旅行の id | null>` を作る。読めなければ Pro+ を書き換えない事。
 */
export async function readSurvivingHistoryRecords(
  db: SQLiteDatabase,
  tripId: number,
  wait: WaitOptions,
): Promise<SurvivingRecordsResult> {
  if (!isTripId(tripId) || !isWait(wait)) return { kind: 'invalid' };
  const read = await readOutsideTransaction(db, wait, () => db.getAllAsync<SurvivingRecord>(SURVIVING_SQL, tripId));
  if (!read.ok) return failed('unknown', read.error);
  return { kind: 'ok', records: read.value.map((r) => ({ id: r.id, trip_id: r.trip_id })) };
}

/** 確かめ ①：3 つの表が全部空（「すべて削除」の後）。取引の外で 1 文で読む */
export async function checkAllTablesEmpty(db: SQLiteDatabase, wait: WaitOptions): Promise<ClearedCheckResult> {
  if (!isWait(wait)) return { kind: 'invalid' };
  const read = await readOutsideTransaction(db, wait, () =>
    db.getFirstAsync<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM trips) + (SELECT COUNT(*) FROM conversion_history)
            + (SELECT COUNT(*) FROM exchange_rates) AS n`,
    ),
  );
  if (!read.ok) return failed('unknown', read.error);
  if (!read.value) return { kind: 'unknown' };
  return { kind: read.value.n === 0 ? 'cleared' : 'not_cleared' };
}

/**
 * 確かめ ②：全削除の条件に当たる行が無く、終了していない旅行が在れば使用中が在る（「後から作った物を残して終える」の後）。
 * 取引の外で 1 文で読む
 */
export async function checkKeptNewer(
  db: SQLiteDatabase,
  ceiling: IdCeiling,
  wait: WaitOptions,
): Promise<ClearedCheckResult> {
  if (!isCeiling(ceiling) || !isWait(wait)) return { kind: 'invalid' };
  const read = await readOutsideTransaction(db, wait, () =>
    db.getFirstAsync<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM trips WHERE id <= ?)
            + (SELECT COUNT(*) FROM conversion_history WHERE ${ALL_HISTORY_CONDITION})
            + (SELECT COUNT(*) FROM exchange_rates)
            + (${MISSING_ACTIVE_SQL}) AS n`,
      ceiling.maxTripId,
      ceiling.maxHistoryId,
    ),
  );
  if (!read.ok) return failed('unknown', read.error);
  if (!read.value) return { kind: 'unknown' };
  return { kind: read.value.n === 0 ? 'cleared' : 'not_cleared' };
}

/**
 * 自分が始めた取引を戻す。戻らなければもう一度だけ。まだ取引の中（か分からない）なら true。
 * 戻せた後と「取引が無い」と言われた後は、確かめも再試行もしない（その間に他の処理が始めた取引を戻さない）。
 * 限り：自分の取引が消え、最初の ROLLBACK より前に他の処理が BEGIN した時は見分けられない（門の中にほかの書き手が無い前提）。
 */
async function rollbackOwnTransaction(db: SQLiteDatabase): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await db.execAsync('ROLLBACK');
      return false;
    } catch (error) {
      // 元の失敗は呼び手へ返す。ここでは取引が残っているかだけを見る
      if (String((error as Error | undefined)?.message).includes('no transaction is active')) return false;
    }
    try {
      if (!(await inTransaction(db))) return false;
    } catch {
      // 分からない時も、もう一度だけ試す
    }
  }
  return true;
}

/**
 * PX-08 の SQLite の手順：1 つの取引で、上限までの旅行・記録と予備のレートを消す。門の中（ほかに DB を書く物が無い時）でだけ呼ぶ。
 * 「すべて削除」は、呼び手が上限を取り直して同じ関数を呼び、続けて `checkAllTablesEmpty` を見る。
 * 消した後に、終了していない旅行が在って使用中が 0 件なら、同じ取引の中で付け替える（I-20。やり直しでも守る）。順は `getActiveTrips`。
 * `withTransactionAsync` は BEGIN の失敗でも ROLLBACK を流すので使わない（他の処理の取引を消さない）。
 * 返り値の `cleared` は確かめ ②（`checkKeptNewer`）の結果。
 */
export async function deleteAllDbData(
  db: SQLiteDatabase,
  ceiling: IdCeiling,
  wait: WaitOptions,
): Promise<DeleteAllDbDataResult> {
  if (!isCeiling(ceiling) || !isWait(wait)) return { kind: 'invalid' };

  const before = await readOutsideTransaction(db, wait, async () => undefined);
  if (!before.ok) return failed('not_started', before.error);
  try {
    await db.execAsync('BEGIN');
  } catch (error) {
    // 他の処理が先に取引を始めた。それは戻さない
    return { kind: 'not_started', error };
  }

  const assertInTransaction = async () => {
    if (!(await inTransaction(db))) throw new Error('hard delete: the transaction was lost');
  };

  let failure: unknown;
  try {
    await assertInTransaction();
    await db.runAsync('DELETE FROM trips WHERE id <= ?', ceiling.maxTripId);
    await db.runAsync(`DELETE FROM conversion_history WHERE ${ALL_HISTORY_CONDITION}`, ceiling.maxHistoryId);
    await db.runAsync('DELETE FROM exchange_rates');
    const active = await db.getFirstAsync<{ missing: number }>(MISSING_ACTIVE_SQL);
    if (active?.missing) {
      const [next] = await getActiveTrips(db);
      await db.runAsync("UPDATE trips SET is_active = 1, updated_at = datetime('now') WHERE id = ?", next.id);
    }
    await assertInTransaction();
    await db.execAsync('COMMIT');
  } catch (error) {
    failure = error;
    if (await rollbackOwnTransaction(db)) return { kind: 'unknown', error, transactionOpen: true };
  }

  const check = await checkKeptNewer(db, ceiling, wait);
  if (check.kind === 'cleared') return { kind: 'cleared' };
  if (check.kind === 'not_cleared') return failed('not_cleared', failure);
  return failed('unknown', failure ?? (check.kind === 'unknown' ? check.error : undefined));
}
