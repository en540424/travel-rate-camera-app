/**
 * 為替の kv の読み書き（W-09・設計書 §4-2-1・§7-3）。**純粋な作りの層**：実際の保存先（`expo-sqlite/kv-store`・Web は localStorage）は
 * `fx-storage.ts`・`fx-storage.web.ts` が `KvIo` として渡す。react-native・expo を import しない（node のテストが偽の `KvIo` で動かす）。
 *
 * - キー：`fx_snapshot_v1`・`fx_state_v1`・`fx_settings_v1`（Web は `travelrate:` を前に付ける＝`fx-storage.web.ts`）
 * - **読みは例外を外へ出さない**：保存先が投げる・JSON でない・形が違う・版が違う時は「無い」（スナップショット・設定は null、状態は初期値）。
 *   スナップショットは `parseStoredSnapshot` を通す（USD の規則・値の範囲。取得日時の未来・日付の古さでは捨てない）
 * - 設定は**厳密に**読む：同意は `{ version: 整数で今の説明の版（FX_CONSENT_VERSION）と一致, acceptedAt: ISO 日時で、端末の今より許容（futureToleranceMs）を
 *   超えて先でない }` の形だけ（それ以外は同意なし。版を上げた時は一致しない古い同意が無効になりまた同意を取る・未来の版も無効）・
 *   `periodicUpdate` は `true` だけが true（`hasFxConsent` は版の大小しか見ないので、形の検査はここでする）
 * - 書きも例外を外へ出さず、成功したかを boolean で返す（失敗は握りつぶして成功にしない）
 * - 状態 `fx_state_v1` は設計書の5項目に、`tripUpdateFailure`（旅行への反映の失敗の記録）を**足した**形。無い・壊れていれば null として読む
 *   （旧い保存・設計書どおりの5項目だけの値も読める）
 */
import { FX_CONSENT_VERSION, FX_VALIDATION } from '../../config/fx';
import {
  INITIAL_FX_STATE,
  type FxFetchError,
  type FxSettings,
  type FxState,
} from './fx-schedule-core';
import { isoInstantToMs } from './fx-staleness-core';
import { parseStoredSnapshot, type FxSnapshot } from './fx-snapshot-core';

export const FX_KV_KEYS = {
  snapshot: 'fx_snapshot_v1',
  state: 'fx_state_v1',
  settings: 'fx_settings_v1',
} as const;

/** kv の入出力（呼び手が渡す。読めない時は投げてよい・存在しないキーは null） */
export type KvIo = {
  get(key: string): Promise<string | null | undefined>;
  set(key: string, value: string): Promise<void>;
};

/** 旅行への反映が失敗した時の理由（取得の失敗 `FxFetchError` とは別。バックオフを始めない） */
export type TripUpdateFailureReason = 'not_applied' | 'invalid_auto_rate' | 'write_error';
const TRIP_UPDATE_REASONS: readonly string[] = ['not_applied', 'invalid_auto_rate', 'write_error'];

/** `tripId` は旅行の一覧が読めなかった時など、旅行が決まらない時は null */
export type TripUpdateFailure = { at: string; tripId: number | null; reason: TripUpdateFailureReason };

/** `fx_state_v1`：設計書の5項目＋旅行への反映の失敗（成功した取得の後に、旅行へ書けなかった記録） */
export type FxStoredState = FxState & { tripUpdateFailure: TripUpdateFailure | null };

export const INITIAL_FX_STORED_STATE: Readonly<FxStoredState> = Object.freeze({
  ...INITIAL_FX_STATE,
  tripUpdateFailure: null,
});

const FETCH_ERRORS: readonly string[] = ['network', 'timeout', 'http', 'invalid', 'unconfigured'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isoOrNull(value: unknown): string | null {
  return isoInstantToMs(value) === null ? null : (value as string);
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** 同意の日時が読め、端末の今より許容を超えて先でない（時計が大きく進んだ端末で取った同意・壊れた値を同意と読まない） */
function isAcceptedAtOk(value: unknown, now: Date): boolean {
  const ms = isoInstantToMs(value);
  return ms !== null && ms <= now.getTime() + FX_VALIDATION.futureToleranceMs;
}

/** `fx_settings_v1` を読む。保存が無い・壊れた値は null（＝同意なし・設定なし） */
export function parseStoredSettings(raw: unknown, now: Date = new Date()): FxSettings | null {
  const value = parseJson(raw);
  if (!isRecord(value)) return null;
  const consentRaw = value.consent;
  let consent: FxSettings['consent'] = null;
  if (
    isRecord(consentRaw) &&
    // 版は今の版（整数の定数）と**一致**する時だけ（一致なので、整数でない値・文字列・今より新しい版・古い版はすべて同意なし）
    consentRaw.version === FX_CONSENT_VERSION &&
    isAcceptedAtOk(consentRaw.acceptedAt, now)
  ) {
    consent = { version: consentRaw.version, acceptedAt: consentRaw.acceptedAt as string };
  }
  return { consent, periodicUpdate: value.periodicUpdate === true };
}

/** `fx_state_v1` を読む。保存が無い・壊れた値は初期値。項目ごとに壊れた値は初期値の項目に戻す */
export function parseStoredState(raw: unknown): FxStoredState {
  const value = parseJson(raw);
  if (!isRecord(value)) return INITIAL_FX_STORED_STATE;
  const failures = value.consecutiveFailures;
  const failRaw = value.tripUpdateFailure;
  let tripUpdateFailure: TripUpdateFailure | null = null;
  if (
    isRecord(failRaw) &&
    isoInstantToMs(failRaw.at) !== null &&
    (failRaw.tripId === null || (typeof failRaw.tripId === 'number' && Number.isInteger(failRaw.tripId))) &&
    typeof failRaw.reason === 'string' &&
    TRIP_UPDATE_REASONS.includes(failRaw.reason)
  ) {
    tripUpdateFailure = { at: failRaw.at as string, tripId: failRaw.tripId as number | null, reason: failRaw.reason as TripUpdateFailureReason };
  }
  return {
    lastAttemptAt: isoOrNull(value.lastAttemptAt),
    lastSuccessAt: isoOrNull(value.lastSuccessAt),
    lastError:
      typeof value.lastError === 'string' && FETCH_ERRORS.includes(value.lastError) ? (value.lastError as FxFetchError) : null,
    consecutiveFailures:
      typeof failures === 'number' && Number.isFinite(failures) && failures >= 0 ? Math.floor(failures) : 0,
    nextAutoAttemptAt: isoOrNull(value.nextAutoAttemptAt),
    tripUpdateFailure,
  };
}

/**
 * 同意の状態（W-10a・画面が「同意を出すか」を決めるための読み）。`present`＝今の説明の版で有効／`outdated`＝版が今と違う（上げた後の古い版・未来の版）で、
 * 再び同意を取る／`none`＝無い・壊れている・日時が先すぎる（初めて・取り消し）／`unreadable`＝置き場が読めない
 */
export type FxConsentStatus = 'present' | 'outdated' | 'none' | 'unreadable';

/** 生の設定から同意の状態を決める（`parseStoredSettings` と同じ規則。違いは、版だけが違う同意を `outdated` と分けること） */
export function consentStatusOf(raw: unknown, now: Date): FxConsentStatus {
  const settings = parseStoredSettings(raw, now);
  if (settings?.consent != null) return 'present';
  const value = parseJson(raw);
  const consentRaw = isRecord(value) ? value.consent : null;
  if (isRecord(consentRaw) && typeof consentRaw.version === 'number' && Number.isInteger(consentRaw.version) && consentRaw.version !== FX_CONSENT_VERSION) {
    return 'outdated';
  }
  return 'none';
}

/** 設定の読みの結果：保存先が読めなかった（`ok: false`）と、読めて同意が無かった（`settings` が null か同意なし）を分ける */
export type FxSettingsRead = { ok: true; settings: FxSettings | null } | { ok: false };

export type FxStorage = {
  /** 設定。無い・壊れている・保存先が読めない時は null（同意なし）。取得の**前**の門が使う（読めない時は通信しない） */
  readSettings(): Promise<FxSettings | null>;
  /**
   * 設定を、読みの失敗が分かる形で読む（取得の**後**の同意の読み直しが使う）。保存先が投げた時だけ `{ ok: false }`。
   * 読めて無い・壊れている時は `{ ok: true, settings: null }`（＝同意なし。取り消しと同じ）
   */
  readSettingsChecked(): Promise<FxSettingsRead>;
  /** 同意の状態（`present`・`outdated`・`none`・`unreadable`）。画面の同意の出し分け用。置き場が投げた時だけ `unreadable` */
  readConsentStatus(): Promise<FxConsentStatus>;
  /** 状態。無い・壊れている・保存先が読めない時は初期値 */
  readState(): Promise<FxStoredState>;
  /** 最後の成功のスナップショット。無い・壊れている・保存先が読めない時は null */
  readSnapshot(): Promise<FxSnapshot | null>;
  /**
   * 同意の欄だけを書く（同意を書く・消す専用の入口。定期更新の欄は置き場の**生の値**のまま残す）。
   * 置き場が読めない時は、何も書かず false（読めないまま上書きして定期更新の欄を壊さない）。
   * **設定の書き込み（`writeConsent`・`writePeriodicUpdate`）は1本の列に並ぶ**（待たずに続けて呼んでも、順に待った時と同じ結果になる）。
   * **取り消し（`null`）が false になった時**（置き場が読めない・書けない）は、false を返すが、**このアプリが動いている間だけ設定を「同意なし」として返す**
   * （メモリの印。通信を止める側）。置き場に取り消しは書かれていない＝再起動すると元の同意が戻り得る
   */
  writeConsent(consent: FxSettings['consent']): Promise<boolean>;
  /**
   * 定期更新の欄だけを書く。**同意の欄は置き場にある生の値をそのまま残す**（読みの検査で「無効」と判定した値——時計が戻っている・版が違う・
   * 形が崩れている——で上書きしない。上書きすると、検査が直った後も同意が消えたままになる）。置き場が読めない時は何も書かず false
   */
  writePeriodicUpdate(periodicUpdate: boolean): Promise<boolean>;
  writeState(state: FxStoredState): Promise<boolean>;
  writeSnapshot(snapshot: FxSnapshot): Promise<boolean>;
};

/**
 * 設定（`fx_settings_v1`）の書き込みの列（置き場＝`io` ごと）。同意の欄・定期更新の欄の書き込みは「読んで → 足して → 書く」なので、
 * 待たずに続けて呼ぶと片方の書き込みがもう片方を上書きして消す（取り消しが消えて同意ありに戻る・同意が消える）。
 * 書き込みを1本の列に並べ、**前の書き込みが終わってから読む**。前の書き込みが失敗しても列は止まらない
 */
const settingsWriteQueues = new WeakMap<object, Promise<void>>();

/**
 * 置き場が読めず、同意の**取り消し**を書けなかった時の、アプリが動いている間だけの印（置き場＝`io` ごと）。
 * 立っている間は、設定を「同意なし」として返す（通信しない側＝安全な側。再起動で消えるので、置き場が読めるようになれば元の同意が戻る）。
 * 次に同意の欄の書き込みが成功したら（同意し直す・取り消しを書けた）消す
 */
const revokedInMemory = new WeakSet<object>();

const settled = (): void => undefined;

export function createFxStorage(
  io: KvIo,
  options: { isKnownCurrency?: (code: string) => boolean; now?: () => Date } = {},
): FxStorage {
  async function read(key: string): Promise<string | null> {
    try {
      const raw = await io.get(key);
      return typeof raw === 'string' ? raw : null;
    } catch {
      return null;
    }
  }
  async function write(key: string, value: unknown): Promise<boolean> {
    try {
      await io.set(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  /** 設定の生のオブジェクト。読めなければ null。無い・壊れている時は空のオブジェクト（上書きしても失う物が無い） */
  async function readRawSettings(): Promise<Record<string, unknown> | null> {
    let raw: unknown;
    try {
      raw = await io.get(FX_KV_KEYS.settings);
    } catch {
      return null;
    }
    const parsed = parseJson(raw);
    return isRecord(parsed) ? { ...parsed } : {};
  }
  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const previous = settingsWriteQueues.get(io) ?? Promise.resolve();
    const run = previous.then(task);
    settingsWriteQueues.set(io, run.then(settled, settled));
    return run;
  }
  return {
    async readSettings() {
      const raw = await read(FX_KV_KEYS.settings);
      if (revokedInMemory.has(io)) return null;
      return parseStoredSettings(raw, options.now?.() ?? new Date());
    },
    async readSettingsChecked() {
      let raw: unknown;
      try {
        raw = await io.get(FX_KV_KEYS.settings);
      } catch {
        return { ok: false };
      }
      if (revokedInMemory.has(io)) return { ok: true, settings: null };
      return { ok: true, settings: parseStoredSettings(typeof raw === 'string' ? raw : null, options.now?.() ?? new Date()) };
    },
    async readConsentStatus() {
      let raw: unknown;
      try {
        raw = await io.get(FX_KV_KEYS.settings);
      } catch {
        return 'unreadable';
      }
      if (revokedInMemory.has(io)) return 'none';
      return consentStatusOf(typeof raw === 'string' ? raw : null, options.now?.() ?? new Date());
    },
    async readState() {
      return parseStoredState(await read(FX_KV_KEYS.state));
    },
    async readSnapshot() {
      return parseStoredSnapshot(parseJson(await read(FX_KV_KEYS.snapshot)), { isKnownCurrency: options.isKnownCurrency });
    },
    writeConsent: (consent) =>
      serialized(async () => {
        const current = await readRawSettings();
        const written = current === null ? false : await write(FX_KV_KEYS.settings, { ...current, consent });
        if (written) revokedInMemory.delete(io);
        else if (consent === null) revokedInMemory.add(io); // 取り消しを書けなかった：このアプリが動いている間は同意なしにする（通信しない側）
        return written;
      }),
    writePeriodicUpdate: (periodicUpdate) =>
      serialized(async () => {
        const current = await readRawSettings();
        if (current === null) return false;
        return write(FX_KV_KEYS.settings, { ...current, periodicUpdate });
      }),
    writeState: (state) => write(FX_KV_KEYS.state, state),
    writeSnapshot: (snapshot) => write(FX_KV_KEYS.snapshot, snapshot),
  };
}
