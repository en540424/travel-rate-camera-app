/**
 * PX-07・PX-08 の印（kv の 2 件）の組み立て・検査・読み書き・消し方と、読んだ結果から次の動きを決める表
 * （HD-01。設計書 `design/px07-08-hard-delete-design-2026-12.md` の §3-1・§3-6）。
 * 純粋な部品：kv は引数の `MarkerKv` で受け取り、`expo-sqlite/kv-store` を import しない（Web の `travelrate:` の前置きは実体が足す）。
 * 時間の上限（3 秒×3 回）はここには無い。呼び手が包み、時間切れは `unreadable` として扱う。
 */

export const TRIP_DELETE_MARKER_KEY = 'trip_delete_pending_v1';
export const ALL_DATA_DELETE_MARKER_KEY = 'all_data_delete_pending_v1';
/** 印を消せない時に上書きする、印の形でない値（読むと `invalid`） */
export const CANCELLED_MARKER_VALUE = 'cancelled';

const MARKER_VERSION = 1;

/** kv の口。`get` は無いキーで null（または undefined）。どれも投げてよい */
export type MarkerKv = {
  get(key: string): Promise<string | null | undefined>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

export type TripDeleteMarker = {
  v: 1;
  tripId: number;
  startedAt: string;
  wasActive: boolean;
  /** `photos/` の直下のファイル名（重なりなし） */
  photos: string[];
  done: boolean;
};

export type AllDataDeleteStage = 'requested' | 'started';

export type AllDataDeleteMarker = {
  v: 1;
  startedAt: string;
  stage: AllDataDeleteStage;
  maxTripId: number;
  maxHistoryId: number;
};

export type MarkerRead<T> =
  | { kind: 'none' }
  | { kind: 'ok'; marker: T }
  | { kind: 'invalid' }
  | { kind: 'newer'; version: number }
  | { kind: 'unreadable' };

/** `unknown`：書いた後に読み直せない（書けたかどうか分からない） */
export type MarkerWriteResult = 'written' | 'not_written' | 'unknown';
export type MarkerClearResult = 'removed' | 'overwritten' | 'failed';

// ─── 欄の検査 ──────────────────────────────────────────────────────────────────────

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

function isIsoInstant(value: unknown): value is string {
  return typeof value === 'string' && ISO_INSTANT.test(value) && Number.isFinite(Date.parse(value));
}

function isSafeIntegerFrom(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

/** 空でない・`.` と `..` でない・区切り（`/`・`\`）と制御文字を含まないファイル名 */
export function isPhotoFileName(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value !== '.' && value !== '..' && !/[/\\\u0000-\u001f\u007f-\u009f]/.test(value);
}

function cleanPhotoNames(values: readonly unknown[]): string[] {
  return [...new Set(values.filter(isPhotoFileName))];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 知っている欄だけを取り出す（知らない欄は無視する）。正しくなければ null */
function tripFields(raw: Record<string, unknown>): TripDeleteMarker | null {
  const { tripId, startedAt, wasActive, photos, done } = raw;
  if (!isSafeIntegerFrom(tripId, 1) || !isIsoInstant(startedAt)) return null;
  if (typeof wasActive !== 'boolean' || typeof done !== 'boolean' || !Array.isArray(photos)) return null;
  return { v: MARKER_VERSION, tripId, startedAt, wasActive, photos: cleanPhotoNames(photos), done };
}

function allDataFields(raw: Record<string, unknown>): AllDataDeleteMarker | null {
  const { startedAt, stage, maxTripId, maxHistoryId } = raw;
  if (!isIsoInstant(startedAt) || (stage !== 'requested' && stage !== 'started')) return null;
  if (!isSafeIntegerFrom(maxTripId, 0) || !isSafeIntegerFrom(maxHistoryId, 0)) return null;
  return { v: MARKER_VERSION, startedAt, stage, maxTripId, maxHistoryId };
}

// ─── 組み立て ──────────────────────────────────────────────────────────────────────

/** 欄が 1 つでも正しくなければ null。`photos` の正しくない名前は、その名前だけ捨てる */
export function buildTripDeleteMarker(input: {
  tripId: number;
  startedAt: string;
  wasActive: boolean;
  photos: readonly string[];
  done: boolean;
}): TripDeleteMarker | null {
  return tripFields(input);
}

/** `maxTripId`・`maxHistoryId` は `MAX(id)` の結果をそのまま渡す（行が無い時の null だけを 0 にする） */
export function buildAllDataDeleteMarker(input: {
  startedAt: string;
  stage: AllDataDeleteStage;
  maxTripId: number | null;
  maxHistoryId: number | null;
}): AllDataDeleteMarker | null {
  return allDataFields({
    ...input,
    maxTripId: input.maxTripId === null ? 0 : input.maxTripId,
    maxHistoryId: input.maxHistoryId === null ? 0 : input.maxHistoryId,
  });
}

// ─── 読み書き ──────────────────────────────────────────────────────────────────────

/** `v` を先に見る：2 以上の整数なら、ほかの欄が何でも「新しい版」 */
function parseMarker<T>(text: unknown, fields: (raw: Record<string, unknown>) => T | null): MarkerRead<T> {
  if (text === null || text === undefined) return { kind: 'none' };
  if (typeof text !== 'string') return { kind: 'invalid' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'invalid' };
  }
  if (!isRecord(raw)) return { kind: 'invalid' };
  const { v } = raw;
  if (typeof v === 'number' && Number.isInteger(v) && v > MARKER_VERSION) return { kind: 'newer', version: v };
  if (v !== MARKER_VERSION) return { kind: 'invalid' };
  const marker = fields(raw);
  return marker ? { kind: 'ok', marker } : { kind: 'invalid' };
}

async function readMarker<T>(
  kv: MarkerKv,
  key: string,
  fields: (raw: Record<string, unknown>) => T | null,
): Promise<MarkerRead<T>> {
  let text: unknown;
  try {
    text = await kv.get(key);
  } catch {
    return { kind: 'unreadable' };
  }
  return parseMarker(text, fields);
}

export function readTripDeleteMarker(kv: MarkerKv): Promise<MarkerRead<TripDeleteMarker>> {
  return readMarker(kv, TRIP_DELETE_MARKER_KEY, tripFields);
}

export function readAllDataDeleteMarker(kv: MarkerKv): Promise<MarkerRead<AllDataDeleteMarker>> {
  return readMarker(kv, ALL_DATA_DELETE_MARKER_KEY, allDataFields);
}

/** `set` が投げても必ず読み直し、読んだ値で決める（効いたのに投げる事がある） */
async function writeAndVerify(kv: MarkerKv, key: string, text: string): Promise<MarkerWriteResult> {
  try {
    await kv.set(key, text);
  } catch {
    // 結果は下の読み直しで決める
  }
  try {
    return (await kv.get(key)) === text ? 'written' : 'not_written';
  } catch {
    return 'unknown';
  }
}

/** 正しくない印は書かない（`not_written`。kv に触れない） */
export async function writeTripDeleteMarker(kv: MarkerKv, marker: TripDeleteMarker): Promise<MarkerWriteResult> {
  const checked = buildTripDeleteMarker(marker);
  if (!checked) return 'not_written';
  return writeAndVerify(kv, TRIP_DELETE_MARKER_KEY, JSON.stringify(checked));
}

export async function writeAllDataDeleteMarker(kv: MarkerKv, marker: AllDataDeleteMarker): Promise<MarkerWriteResult> {
  // 組み立て（null を 0 にする）は通さない：書く時の上限の欠けは断る
  const checked = allDataFields(marker);
  if (!checked) return 'not_written';
  return writeAndVerify(kv, ALL_DATA_DELETE_MARKER_KEY, JSON.stringify(checked));
}

/** キーを消して読み直す。残る・読めない時は `cancelled` を上書きして確かめる。どちらも駄目なら `failed` */
async function clearMarker(kv: MarkerKv, key: string): Promise<MarkerClearResult> {
  try {
    await kv.remove(key);
  } catch {
    // 結果は下の読み直しで決める
  }
  try {
    const left = await kv.get(key);
    if (left === null || left === undefined) return 'removed';
  } catch {
    // 読めない：上書きを試す
  }
  return (await writeAndVerify(kv, key, CANCELLED_MARKER_VALUE)) === 'written' ? 'overwritten' : 'failed';
}

export function clearTripDeleteMarker(kv: MarkerKv): Promise<MarkerClearResult> {
  return clearMarker(kv, TRIP_DELETE_MARKER_KEY);
}

export function clearAllDataDeleteMarker(kv: MarkerKv): Promise<MarkerClearResult> {
  return clearMarker(kv, ALL_DATA_DELETE_MARKER_KEY);
}

// ─── PX-07 の読み方の表（§3-1）─────────────────────────────────────────────────────

/**
 * - `nothing`：印が無い
 * - `clear`：何も消さず、印だけ消す（形が違う・X が在る）
 * - `wait`：何も消さず、印にも触れない（新しい版・読めない・X が在るか読めない）
 * - `sweep`：掃きだけ流し、印を消す
 * - `resume`：残りの手順を流す
 *
 * 新しい削除を始める前の片付け（§3-2）も同じ表を使う：`nothing` は始める／`clear` は印を消して始める／
 * `wait` は `previous_pending` で断る／`sweep`・`resume` は先に流す（`resume` が済まなければ `previous_pending`）。
 */
export type TripMarkerAction = 'nothing' | 'clear' | 'wait' | 'sweep' | 'resume';

/** `tripExists`：印の X が `trips` に在るか。読めなければ null（印が正しくない時は見ない） */
export function tripMarkerAction(read: MarkerRead<TripDeleteMarker>, tripExists: boolean | null): TripMarkerAction {
  if (read.kind === 'none') return 'nothing';
  if (read.kind === 'invalid') return 'clear';
  if (read.kind !== 'ok' || tripExists === null) return 'wait';
  if (tripExists) return 'clear';
  return read.marker.done ? 'sweep' : 'resume';
}

// ─── PX-08 の読み方の表（§3-6・§3-7）────────────────────────────────────────────────

/**
 * 起動の門の動き。`open_untouched`（新しい版）は印に触れずに開く。`open_blocked`（読めない）は開くが Pro+ に書かせない
 */
export type AllDataGateAction = 'open' | 'clear_then_open' | 'open_untouched' | 'open_blocked' | 'run';

export function allDataGateAction(read: MarkerRead<AllDataDeleteMarker>): AllDataGateAction {
  switch (read.kind) {
    case 'none': return 'open';
    case 'invalid': return 'clear_then_open';
    case 'newer': return 'open_untouched';
    case 'unreadable': return 'open_blocked';
    case 'ok': return 'run';
  }
}

/** この間は Pro+ に書かず、PX-06・PX-07 も始めない。新しい版の印では止めない（Pro+ は普通に読む） */
export function allDataMarkerHoldsProPlus(read: MarkerRead<AllDataDeleteMarker>): boolean {
  return read.kind === 'ok' || read.kind === 'unreadable';
}

/**
 * もう一度確認した時に書く段階。前の正しい印は引き継ぐ。前の印が読めない時は `started`（実際は消し始めていたかもしれない）。
 * null：新しい版の印が在るので始めない（`newer_version`）
 */
export function stageForAllDataConfirmation(previous: MarkerRead<AllDataDeleteMarker>): AllDataDeleteStage | null {
  switch (previous.kind) {
    case 'ok': return previous.marker.stage;
    case 'unreadable': return 'started';
    case 'newer': return null;
    default: return 'requested';
  }
}

/** 確認の直後の書き込みに失敗した時、印を消してよいのは、前に印が無かった時（形の違う値を含む）だけ */
export function mayClearAfterFailedConfirmation(previous: MarkerRead<AllDataDeleteMarker>): boolean {
  return previous.kind === 'none' || previous.kind === 'invalid';
}

/**
 * 段階の書き換え（§3-7 の 2-3）に失敗した後、今の段階を決め直す。`previous` は書く前の印の段階。
 * 前が `started` なら何を読んでも `started`（聞き直しの後の上限の書き直し。前の回で消している）。
 * 前が `requested` なら読み直した結果で決める。`unknown`（読めない・新しい版）は `requested` と扱わない（「やめる」を出さない側）
 */
export function stageAfterFailedStageWrite(
  previous: AllDataDeleteStage,
  reread: MarkerRead<AllDataDeleteMarker>,
): AllDataDeleteStage | 'unknown' {
  if (previous === 'started') return 'started';
  if (reread.kind === 'ok') return reread.marker.stage;
  return reread.kind === 'none' || reread.kind === 'invalid' ? 'requested' : 'unknown';
}
