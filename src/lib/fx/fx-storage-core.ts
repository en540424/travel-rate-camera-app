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
import { FX_CONSENT_VERSION, FX_STORAGE, FX_VALIDATION } from '../../config/fx';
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

/** 為替の kv を消す口の 1 つ（`fx-storage-erase.ts` と Web の版が返す） */
export type FxKvEraser = { field: keyof typeof FX_KV_KEYS; remove(): Promise<void>; exists(): Promise<boolean> };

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
  /** 保存先の同一性（`createFxStorage` に渡した `KvIo`）。列・取り消しの印・読めなかった試みのメモを、保存先ごとに持つための鍵（同じ保存先から作った別の `FxStorage` と共有する） */
  identity?: object;
  /** 設定。無い・壊れている・保存先が読めない時は null（同意なし）。取得の**前**の門が使う（読めない時は通信しない） */
  readSettings(): Promise<FxSettings | null>;
  /**
   * 設定を、読みの失敗が分かる形で読む（取得の**後**の同意の読み直しが使う）。保存先が投げた時だけ `{ ok: false }`。
   * 読めて無い・壊れている時は `{ ok: true, settings: null }`（＝同意なし。取り消しと同じ）
   */
  readSettingsChecked(): Promise<FxSettingsRead>;
  /** 同意の状態（`present`・`outdated`・`none`・`unreadable`）。画面の同意の出し分け用。置き場が投げた時だけ `unreadable` */
  readConsentStatus(): Promise<FxConsentStatus>;
  /**
   * 保存してある定期更新の値。**設定が無い・読めない・値が無い時は null**（`false` と分ける）。取り消しが書けたと確かめられていない間（メモリの印が効いている間）も null。
   * **2026-12-06：取り消し（`writeConsent(null)`）と、Pro の同意（`writeConsent(同意, null)`）は、定期更新の欄を消す**ので、取り消し・Pro の同意の後は null
   * （Pro+ に上がった時に、選ばないまま定期取得が再開しない。同意の画面は Pro+ の同意を常に明示の選びにするので、この値を初めの選びにしない）
   */
  readPeriodicUpdate(): Promise<boolean | null>;
  /** 状態。無い・壊れている・保存先が読めない時は初期値 */
  readState(): Promise<FxStoredState>;
  /** 最後の成功のスナップショット。無い・壊れている・保存先が読めない時は null */
  readSnapshot(): Promise<FxSnapshot | null>;
  /**
   * 同意の欄を書く（同意を書く・消す専用の入口）。置き場が読めない時は、何も書かず false（読めないまま上書きして定期更新の欄を壊さない）。
   * **`periodicUpdate` を渡すと、同意の欄と定期更新の欄を1回の書き込みで書く**（W-10a3・小-14：2回に分けると、同意の書き込みが打ち切られて後から届いた時に、
   * 定期更新の選択だけが書かれないまま残る）。**2026-12-06：`null` を渡すと定期更新の欄を消す**（Pro の同意＝定期更新の選びが無い同意で、前の値を残さない）。
   * `undefined`（渡さない）は定期更新の欄を置き場の生の値のまま残す。**取り消し（`consent` が `null`）は、同じ書き込みで定期更新の欄も消す**（取り消しても値を残すと、
   * Pro に下がって同意し直し Pro+ に上がった時に、選ばないまま定期取得が再開する）
   * **設定の書き込み（`writeConsent`・`writePeriodicUpdate`）は1本の列に並ぶ**（待たずに続けて呼んでも、順に待った時と同じ結果になる）。
   * **取り消し（`null`）が false になった時**（置き場が読めない・書けない）は、false を返すが、**このアプリが動いている間だけ設定を「同意なし」として返す**
   * （メモリの印。通信を止める側）。置き場に取り消しは書かれていない＝再起動すると元の同意が戻り得る
   */
  writeConsent(consent: FxSettings['consent'], periodicUpdate?: boolean | null): Promise<boolean>;
  /**
   * 定期更新の欄だけを書く。**同意の欄は置き場にある生の値をそのまま残す**（読みの検査で「無効」と判定した値——時計が戻っている・版が違う・
   * 形が崩れている——で上書きしない。上書きすると、検査が直った後も同意が消えたままになる）。置き場が読めない時は何も書かず false
   */
  writePeriodicUpdate(periodicUpdate: boolean): Promise<boolean>;
  writeState(state: FxStoredState): Promise<boolean>;
  writeSnapshot(snapshot: FxSnapshot): Promise<boolean>;
};

/**
 * 設定（`fx_settings_v1`）の書き込みの列と、取り消しのメモリの印（置き場＝`io` ごと。同じ `io` から作った `createFxStorage` は同じ物を使う）。
 *
 * - **列**：同意の欄・定期更新の欄の書き込みは「読んで → 足して → 書く」なので、待たずに続けて呼ぶと片方がもう片方を上書きして消す
 *   （取り消しが消えて同意ありに戻る・同意が消える）。書き込みを1本の列に並べ、前の書き込みが終わってから読む
 * - **打ち切り（W-10a2・新中-D）**：返らない書き込みが1件あると、後の書き込み（特に取り消し）が永久に実行されない。1件に打ち切り
 *   （`FX_STORAGE.settingsWriteTimeoutMs`）を置き、過ぎたら「書けていない」（false）を返して列を進める
 * - **順の逆転**：打ち切った書き込みが後から返って置き場へ届くと、その後に書けた新しい内容を古い内容で上書きし得る。後から返った時に、
 *   それより新しい書き込みが書けていれば、その内容を書き直す
 * - **取り消しの印**：取り消し（`writeConsent(null)`）は、**列に並ぶ前に**印を立てる（印がある間は設定を「同意なし」として返す＝通信しない・旅行へ書かない）。
 *   置き場へ書けたと確かめられた時（それ以降の取り消しが残っていない時）に消え、置き場の「同意なし」が効く。書けない・返らない間は印が効く
 *   （通信を止める側＝安全な側。再起動で消えるので、置き場が読めるようになれば元の同意が戻り得る）。
 *   同意を書けた時も（取り消しが残っていなければ）消える
 * - **利用者の最後の同意の操作**（W-10a3・中-F。`intent`）：最後が取り消しの間は、列の書き込み（定期更新の切り替え・書き直し）は、読んだ中身に同意が在っても
 *   **必ず `consent: null` で書く**（古い読み・後から届いた中身から同意を拾って書くと、それが「確かめた中身」になり、取り消しが消える）。
 *   取り消しの**印**（`revoked`）は、取り消しが書けた後も、**後の同意の操作が書けたと確かめるまで**メモリに残る（読みは置き場の設定から同意だけ外して返す）。
 *   **取り消しの書き込みは定期更新の欄も消す**（2026-12-06）。印が効いている間（書けたと確かめるまで）の `readPeriodicUpdate` は null。取り消しの保存が**失敗**した時は、置き場の同意・定期更新の欄は
 *   そのまま（取り消しが書かれていない＝再起動すると元の同意と元の選びが戻る）。**`fx-actions-core` の `saveConsent` は、同意を書く時、定期更新の欄を必ず書く（Pro+ の選んだ値）か消す（Pro・選びを渡さない＝`null`）**＝同意が在って定期更新の欄だけが前の値のまま残る状態を作らない（この層の `writeConsent(同意)`＝`undefined` は、定期更新の欄を置き場の生の値のまま残す）
 *   打ち切った書き込みが後から届いた時、最後が取り消しなら、新しく書けた内容が無くても書き直す（置き場の同意を `null` に戻す）
 */
type SettingsLane = {
  queue: Promise<void>;
  /** 利用者の最後の同意の操作（取り消し・同意。まだ無ければ null）。`writeConsent` の呼び出しの時点で決まる */
  intent: 'revoke' | 'consent' | null;
  /** 取り消しの印：最後の取り消し以降、同意が書けたと確かめられていない（書けた後も残る＝設定は同意だけ外して返す） */
  revoked: boolean;
  /** 発行した書き込みの番号 */
  gen: number;
  /** 置き場へ書けたと確かめられた最後の書き込みの番号と、その中身 */
  confirmedGen: number;
  confirmed: Record<string, unknown> | null;
  /** 列に並んでいて、まだ結果が出ていない取り消しの数 */
  pendingRevokes: number;
  /** 書き直し（順の逆転の直し）の途中の数。確かめた中身が「同意なし」の書き直しの間、印を保つ */
  holds: number;
  /** 最後の取り消しを置き場へ書けたと確かめられていない */
  revokeUnconfirmed: boolean;
  /** 打ち切ったが、まだ返っていない書き込みの番号（後から置き場へ届き得る） */
  outstanding: Set<number>;
};

const settingsLanes = new WeakMap<object, SettingsLane>();

function laneOf(io: object): SettingsLane {
  let lane = settingsLanes.get(io);
  if (lane === undefined) {
    lane = { queue: Promise.resolve(), intent: null, revoked: false, gen: 0, confirmedGen: 0, confirmed: null, pendingRevokes: 0, holds: 0, revokeUnconfirmed: false, outstanding: new Set() };
    settingsLanes.set(io, lane);
  }
  return lane;
}

/**
 * 設定を「同意なし」として扱う間。取り消しが並んでいる・書けたと確かめられていない間に加え、
 * **新しく書けた中身が「同意なし」で、それより古い打ち切った書き込みがまだ返っていない間**（古い同意が後から届き得る）
 */
function isRevoked(lane: SettingsLane): boolean {
  if (lane.pendingRevokes > 0 || lane.holds > 0 || lane.revokeUnconfirmed) return true;
  if (lane.confirmed === null || (lane.confirmed.consent ?? null) !== null) return false;
  for (const gen of lane.outstanding) if (gen < lane.confirmedGen) return true;
  return false;
}

/** 読んだ設定に取り消しの印を当てる：同意だけ外す（定期更新の欄は置き場の値のまま）。設定が無ければ無いまま */
function stripConsent(settings: FxSettings | null): FxSettings | null {
  return settings === null ? null : { ...settings, consent: null };
}

const settled = (): void => undefined;

/** 設定の生のオブジェクトから定期更新の欄を外した物（取り消し・Pro の同意が消す） */
function withoutPeriodic(settings: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...settings };
  delete rest.periodicUpdate;
  return rest;
}

export function createFxStorage(
  io: KvIo,
  options: { isKnownCurrency?: (code: string) => boolean; now?: () => Date; writeTimeoutMs?: number } = {},
): FxStorage {
  const writeTimeoutMs = options.writeTimeoutMs ?? FX_STORAGE.settingsWriteTimeoutMs;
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
  /**
   * 設定の書き込みを列に並べる。`build` は読んだ生の設定から、書く中身を作る。打ち切りを過ぎたら false（書けていない）。
   * 投げない
   */
  function enqueueSettingsWrite(build: (current: Record<string, unknown>) => Record<string, unknown>): Promise<boolean> {
    const lane = laneOf(io);
    lane.gen += 1;
    const gen = lane.gen;
    /** この書き込みが置き場へ書いた中身（届いたかどうかは written で決まる）。書き直しの要否を決める */
    let delivered: Record<string, unknown> | null = null;
    const execute = async (): Promise<boolean> => {
      const current = await readRawSettings();
      if (current === null) return false;
      const built = build(current);
      // 最後の同意の操作が取り消しなら、何を書く時も同意を入れない（古い読みから拾った同意を書いて、取り消しを消さない）
      const next = lane.intent === 'revoke' ? { ...built, consent: null } : built;
      const written = await write(FX_KV_KEYS.settings, next);
      if (written) delivered = next;
      if (written && gen > lane.confirmedGen) {
        lane.confirmedGen = gen;
        lane.confirmed = next;
      }
      return written;
    };
    const guarded = (): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          lane.outstanding.add(gen);
          resolve(false);
        }, writeTimeoutMs);
        execute().then(
          (written) => {
            clearTimeout(timer);
            if (!timedOut) {
              resolve(written);
              return;
            }
            const newer = lane.confirmedGen > gen && lane.confirmed !== null;
            // 最後の同意の操作が取り消しで新しく書けた内容が無い時は、届いた中身に同意が在る時だけ書き直す（W-10a3・小-27：
            // 同意の無い中身を書き直すと、書き込みが打ち切りより遅い置き場で、同じ中身の書き直しが止まらない）
            const staleConsent = lane.intent === 'revoke' && delivered !== null && (delivered.consent ?? null) !== null;
            if (written && (newer || staleConsent)) {
              // 打ち切った書き込みが後から置き場へ届いた：それより新しく書けた内容を、古い内容で上書きしたままにしない（書き直す）。
              // 最後の同意の操作が取り消しなら、新しく書けた内容が無くても、届いた中身に同意が在れば書き直す（置き場に同意を残さない）。
              // 書き直している間も、確かめた中身が「同意なし」なら印を立てておく（古い同意が一瞬でも効かないように）
              const holdMark = newer && (lane.confirmed?.consent ?? null) === null;
              if (holdMark) lane.holds += 1;
              lane.outstanding.delete(gen);
              void enqueueSettingsWrite((current) => (newer ? { ...lane.confirmed } : { ...current })).then((repaired) => {
                if (!holdMark) return;
                lane.holds -= 1;
                // 書き直しが書けなかった：印を立てる。ただし最後の操作が同意で、その同意が書けたと確かめてあれば立てない（W-10a3・小-25）
                if (!repaired) {
                  if (!(lane.intent === 'consent' && (lane.confirmed?.consent ?? null) !== null)) lane.revokeUnconfirmed = true;
                } else if (lane.pendingRevokes === 0) lane.revokeUnconfirmed = false;
              });
            } else {
              lane.outstanding.delete(gen);
            }
          },
          () => {
            clearTimeout(timer);
            if (timedOut) lane.outstanding.delete(gen);
            else resolve(false);
          },
        );
      });
    const run = lane.queue.then(guarded);
    lane.queue = run.then(settled, settled);
    return run;
  }
  return {
    identity: io,
    async readSettings() {
      const raw = await read(FX_KV_KEYS.settings);
      const lane = laneOf(io);
      if (isRevoked(lane)) return null;
      const settings = parseStoredSettings(raw, options.now?.() ?? new Date());
      return lane.revoked ? stripConsent(settings) : settings;
    },
    async readSettingsChecked() {
      let raw: unknown;
      try {
        raw = await io.get(FX_KV_KEYS.settings);
      } catch {
        return { ok: false };
      }
      const lane = laneOf(io);
      if (isRevoked(lane)) return { ok: true, settings: null };
      const settings = parseStoredSettings(typeof raw === 'string' ? raw : null, options.now?.() ?? new Date());
      return { ok: true, settings: lane.revoked ? stripConsent(settings) : settings };
    },
    async readConsentStatus() {
      let raw: unknown;
      try {
        raw = await io.get(FX_KV_KEYS.settings);
      } catch {
        return 'unreadable';
      }
      const lane = laneOf(io);
      if (isRevoked(lane) || lane.revoked) return 'none';
      return consentStatusOf(typeof raw === 'string' ? raw : null, options.now?.() ?? new Date());
    },
    async readPeriodicUpdate() {
      // 保存してある定期更新の値。無い・読めない・形が違う時は null（保存してある値が無い）。
      // 取り消しが書けたと確かめられていない間（印が効いて設定を返さない間）も null（W-10a3・小-16：同意なしの間は選択を見せない）。
      // 取り消し・Pro の同意の書き込みは定期更新の欄を消すので、その後は null（同意の画面は Pro+ の同意を常に明示の選びにする。保存してある値を初めの選びにしない）
      let raw: unknown;
      try {
        raw = await io.get(FX_KV_KEYS.settings);
      } catch {
        return null;
      }
      if (isRevoked(laneOf(io))) return null;
      const parsed = parseJson(raw);
      if (!isRecord(parsed)) return null;
      return typeof parsed.periodicUpdate === 'boolean' ? parsed.periodicUpdate : null;
    },
    async readState() {
      return parseStoredState(await read(FX_KV_KEYS.state));
    },
    async readSnapshot() {
      return parseStoredSnapshot(parseJson(await read(FX_KV_KEYS.snapshot)), { isKnownCurrency: options.isKnownCurrency });
    },
    async writeConsent(consent, periodicUpdate) {
      const lane = laneOf(io);
      lane.intent = consent === null ? 'revoke' : 'consent';
      // 取り消しは、列に並ぶ前に印を立てる（返らない書き込みの後ろで、取り消しが永久に実行されないことがあっても、通信は止まる）
      if (consent === null) {
        lane.pendingRevokes += 1;
        lane.revoked = true;
      }
      let written = false;
      try {
        // 同意と定期更新の選択は 1 回の書き込みで書く（2 回に分けない）
        written = await enqueueSettingsWrite((current) => ({
          // 取り消し・Pro の同意（`null`）は定期更新の欄を消す。boolean は書く。`undefined` は置き場の生の値のまま
          ...(consent === null || periodicUpdate === null ? withoutPeriodic(current) : current),
          consent,
          ...(typeof periodicUpdate === 'boolean' ? { periodicUpdate } : {}),
        }));
      } finally {
        if (consent === null) lane.pendingRevokes -= 1;
      }
      if (consent === null) lane.revokeUnconfirmed = !written || (lane.pendingRevokes > 0 && lane.revokeUnconfirmed);
      else if (written && lane.pendingRevokes === 0) {
        lane.revokeUnconfirmed = false;
        // 印を下ろすのは、後の同意の操作が書けたと確かめた時だけ（取り消しが書けた事では下ろさない。その同意の後に取り消しが呼ばれていれば、下ろさない）
        if (lane.intent === 'consent') lane.revoked = false;
      }
      return written;
    },
    writePeriodicUpdate: (periodicUpdate) => enqueueSettingsWrite((current) => ({ ...current, periodicUpdate })),
    writeState: (state) => write(FX_KV_KEYS.state, state),
    writeSnapshot: (snapshot) => write(FX_KV_KEYS.snapshot, snapshot),
  };
}
