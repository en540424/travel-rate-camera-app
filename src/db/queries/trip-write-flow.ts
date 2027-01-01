/**
 * 旅行を書いた後の「書く → 読み直す → store へ入れる」の流れ（W-08・設計書 §4-3 の「書いた後の store の更新」）。
 *
 * hooks（`use-trips.native.ts`・`use-trips.ts`）から切り出した、**依存を渡して動かす純粋な流れ**。react・zustand・expo-sqlite の実体を
 * import しない（DB・localStorage・store は呼び手が渡す）ので、node のテストで偽の DB・偽の store を渡して動かせる
 * （`trip-write-flow-w08.test.mjs`）。hooks は `createDbTripOps`・`createWebTripOps` で作った関数を返すだけ。
 *
 * 規則：
 * - **store へ入れる直前に、store の「今の使用中の旅行」を読む**（`TripStoreDeps.activeTripId()`）。呼び出した時に取った値（描画の時の
 *   closure）では比べない：書き込みの await の間に利用者が別の旅行へ切り替えると、古い値で書いた旅行を store へ戻して、画面と DB の
 *   使用中の旅行が食い違う（保存の記録が別の旅行に付く）。
 * - 読み直すのは**書いた旅行**（`id`）。使用中でなければ store に触れない。
 * - `setSelectedCurrency`（選択中の通貨）は **L（`base_currency`）を変えた時だけ**。`setTripAutoRate`・`switchTripToAuto`・`switchTripToManual`・C2 は
 *   L を変えないので呼ばない。L を変える `changeAutoTripLocalCurrency` と、`base_currency` を書いて成功した `editTrip` だけが呼ぶ。
 * - 書く関数が 0 件（条件に合わなかった）でも読み直す（store が古いために条件に合わなかった時も、最新の行に揃う）。
 * - 拒否（`editTrip` の `auto_trip_rate_locked` ほか）でも store は読み直した行へ揃える（書こうとした値を store へ入れない。選択中の通貨も変えない）。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { TripColorId } from '@/config/trip-colors';
import type { TripCover } from '@/config/trip-cover';
import type { CurrencyCode } from '@/constants/currencies';
import { setTripColor as setTripColorInDb, setTripColorInRows } from '@/db/queries/trip-color';
import { getTripCoverPhoto, hasTripCoverColumns, setTripCover as setTripCoverInDb, setTripCoverInRows } from '@/db/queries/trip-cover';
import {
  changeAutoTripLocalCurrency as changeAutoTripLocalCurrencyInDb,
  changeAutoTripLocalCurrencyInRows,
  changeTripHomeInRowsV8,
  classifyTripEdit,
  editTripInRows,
  planTripHomeChangeV8,
  confirmTripAutoRate as confirmTripAutoRateInDb,
  confirmTripAutoRateInRows,
  setTripAutoRate as setTripAutoRateInDb,
  setTripAutoRateInRows,
  switchTripToAuto as switchTripToAutoInDb,
  switchTripToAutoInRows,
  switchTripToManual as switchTripToManualInDb,
  switchTripToManualInRows,
  type AutoRateValue,
  type EditTripOutcome,
  type TripHomeChangeInputV8,
  type TripRowsResult,
} from '@/db/queries/trip-auto-rate';
import {
  changeTripHomeCurrency as changeTripHomeCurrencyInDb,
  diagnoseHomeChangeFailure,
  getTripById,
  updateTrip,
  type TripRow,
} from '@/db/queries/trips';
import { readHistoryRowsForCount } from '@/db/queries/trips-core';

/** store への出入り（呼び手が渡す。hooks は zustand の `getState()` から作る） */
export type TripStoreDeps = {
  /** store の**今の**使用中の旅行の id（呼ぶたびに store から読む） */
  activeTripId: () => number | null | undefined;
  setActiveTrip: (trip: TripRow) => void;
  setSelectedCurrency: (code: CurrencyCode) => void;
};

export type TripEditFields = Partial<Pick<TripRow, 'name' | 'budget_jpy' | 'base_currency' | 'manual_rate' | 'started_at' | 'ended_at'>>;

export type TripHomeChangeOutcome =
  | { changed: true }
  | {
      changed: false;
      reason: 'not_found' | 'has_records' | 'invalid_currency' | 'invalid_rate' | 'invalid_budget' | 'invalid_auto_rate';
    };

/**
 * 旅行 `id` を store の使用中の旅行へ入れる。**入れる直前に** `store.activeTripId()` を読み、`id` と同じ時だけ入れる。
 * `syncCurrency` が真なら選択中の通貨も `trip.base_currency` に揃える。入れたら true。
 */
export function applyTripToStoreIfActive(store: TripStoreDeps, id: number, trip: TripRow, syncCurrency: boolean): boolean {
  if (trip.id !== id) return false; // 読み直した行が書いた旅行でなければ入れない
  if (store.activeTripId() !== id) return false; // 今の使用中の旅行が書いた旅行でなければ入れない
  store.setActiveTrip(trip);
  if (syncCurrency) store.setSelectedCurrency(trip.base_currency);
  return true;
}

/** 書いた後の読み直し：`readTrip`（書いた旅行 `id` を読む）の結果を、使用中の旅行なら store へ入れる。読んだ行を返す（無ければ null） */
export async function reloadTripAfterWrite(
  readTrip: () => Promise<TripRow | null>,
  store: TripStoreDeps,
  id: number,
  options: { syncCurrency: boolean },
): Promise<TripRow | null> {
  const trip = await readTrip();
  if (trip !== null) applyTripToStoreIfActive(store, id, trip, options.syncCurrency);
  return trip;
}

/** 旅行の更新の後の store：行があれば読み直した行へ揃える。選択中の通貨は、成功して `base_currency` を書いた時だけ揃える（拒否では変えない） */
function applyEditToStore(store: TripStoreDeps, id: number, updated: TripRow | null, outcome: EditTripOutcome, fields: TripEditFields): void {
  if (updated === null) return;
  applyTripToStoreIfActive(store, id, updated, outcome.ok && Boolean(fields.base_currency));
}

/* ───────────── DB（ネイティブ） ───────────── */

/**
 * ネイティブの旅行の書き込み（DB の関数を呼び、書いた旅行を読み直して store へ入れる）。
 * `editTrip`・`changeTripHomeCurrency`・自動の値を書く4つ。
 */
export function createDbTripOps(db: SQLiteDatabase, store: TripStoreDeps) {
  const reload = (id: number, syncCurrency: boolean) =>
    reloadTripAfterWrite(() => getTripById(db, id), store, id, { syncCurrency });

  /**
   * 旅行を更新する。**自動の旅行へ `base_currency`・`manual_rate` を書く要求は何も書かずに拒む**（設計書 §3-3。`auto_trip_rate_locked`）。
   * 行が無い・書かれていない時も成功にしない（`not_found`・`not_applied`）。結果にかかわらず、書いた旅行を読み直して store を揃える。
   */
  async function editTrip(id: number, fields: TripEditFields): Promise<EditTripOutcome> {
    const changes = await updateTrip(db, id, fields);
    const updated = await getTripById(db, id);
    const outcome = classifyTripEdit(updated, fields, changes);
    applyEditToStore(store, id, updated, outcome, fields);
    return outcome;
  }

  /**
   * 旅行の基準通貨を変える（C2・決定C）。その旅行の記録が0件の時だけ変わる（判定と更新は DB の1文）。書かなかった時の理由は、
   * 0件の後で行・記録・L を読んで決める（`not_found`・`has_records`・自動の値の L が旅行の今の L と違えば `invalid_auto_rate`）。
   * 書いても書かなくても読み直して store を揃える（使用中の旅行なら。C2 は L を変えないので選択中の通貨は触らない）。
   */
  async function changeTripHomeCurrency(id: number, input: TripHomeChangeInputV8): Promise<TripHomeChangeOutcome> {
    const trip = await getTripById(db, id);
    if (!trip) return { changed: false, reason: 'not_found' };
    const plan = planTripHomeChangeV8(trip, input);
    if (!plan.ok) return { changed: false, reason: plan.reason };
    const changed = await changeTripHomeCurrencyInDb(db, id, plan.values, plan.autoRate);
    if (!changed) {
      const reason = await diagnoseHomeChangeFailure(db, id, plan.autoRate?.local ?? null);
      await reload(id, false);
      return { changed: false, reason };
    }
    await reload(id, false);
    return { changed: true };
  }

  /** 自動の値の更新（再取得・定期の更新・急変の確認）。L は変わらない */
  async function setTripAutoRate(id: number, value: AutoRateValue): Promise<boolean> {
    const changed = await setTripAutoRateInDb(db, id, value);
    await reload(id, false);
    return changed;
  }

  /** 確認の「使う」（W-10a3・小-18）：アーカイブでない・取得日時が今の値より新しい、を足した条件つきの1文。L は変わらない */
  async function confirmTripAutoRate(id: number, value: AutoRateValue, now: Date): Promise<boolean> {
    const changed = await confirmTripAutoRateInDb(db, id, value, now);
    await reload(id, false);
    return changed;
  }

  /** 手動→自動・R3 の「自動に戻す」。L は変わらない */
  async function switchTripToAuto(id: number, value: AutoRateValue): Promise<boolean> {
    const changed = await switchTripToAutoInDb(db, id, value);
    await reload(id, false);
    return changed;
  }

  /** 自動→手動・R3 の「手動のまま使う」。L は変わらない */
  async function switchTripToManual(id: number, manualRate: number): Promise<boolean> {
    const changed = await switchTripToManualInDb(db, id, manualRate);
    await reload(id, false);
    return changed;
  }

  /** 自動の旅行の L の変更。**L を変える**ので、書けた時は読み直しの後に選択中の通貨も揃える（0件なら L は変わっていないので通貨は触らない） */
  async function changeAutoTripLocalCurrency(id: number, newLocal: CurrencyCode, value: AutoRateValue | null): Promise<boolean> {
    const changed = await changeAutoTripLocalCurrencyInDb(db, id, newLocal, value);
    await reload(id, changed);
    return changed;
  }

  /** 旅行の色（列の無い版 7 の DB では false）。L は変わらない */
  async function setTripColor(id: number, color: TripColorId): Promise<boolean> {
    const changed = await setTripColorInDb(db, id, color);
    // 色はもう書けている。読み直しの失敗を「保存できませんでした」にせず、もう一度だけ読む
    await reload(id, false).catch(() => reload(id, false)).catch((error) => console.warn('[trip color reload]', error));
    return changed;
  }

  /**
   * 旅行の表紙（null は外す。列の無い版 7 の DB では false）。L は変わらない。読み直しの失敗の扱いは色と同じ。
   * 書けた後に投げる事があるので、投げた時も読み直す（呼び手が前の写真を片付けるので、古い名前を持つと表紙が出ない）
   */
  async function setTripCover(id: number, cover: TripCover | null): Promise<boolean> {
    try {
      return await setTripCoverInDb(db, id, cover);
    } finally {
      await reload(id, false).catch(() => reload(id, false)).catch((error) => console.warn('[trip cover reload]', error));
    }
  }

  /** 今の表紙の写真の名前（替えた・外した後に、前のファイルを片付けるため。画面の行は古い事がある） */
  const readTripCoverPhoto = (id: number): Promise<string | null> => getTripCoverPhoto(db, id);

  /** 表紙を持てる DB か（版 7 の DB では「表紙」の欄を出さない） */
  const tripCoverSupported = (): Promise<boolean> => hasTripCoverColumns(db);

  return {
    editTrip, changeTripHomeCurrency, setTripAutoRate, confirmTripAutoRate, switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency, setTripColor,
    setTripCover, readTripCoverPhoto, tripCoverSupported,
  };
}

/* ───────────── Web（localStorage の配列） ───────────── */

/** Web の保存先への出入り（hooks の `loadAll`・`persistAll` ほか） */
export type WebTripIo = {
  load: () => TripRow[];
  persist: (rows: TripRow[]) => void;
  /** `updated_at` の形（`YYYY-MM-DD HH:MM:SS`・UTC） */
  now: () => string;
  /** 記録の保存先の生の文字列（C2 が記録を数えるためだけに読む。読めなければ投げてよい） */
  readHistoryRaw: () => string | null;
};

/**
 * Web の旅行の書き込み（配列を書き換える純粋な関数を呼び、保存し、保存した行を読み直して store へ入れる）。
 * 「読む→書き換え→保存」の間に await を挟まない（読み直しだけが await の後）。保存するのは、書いた時だけ（0件・拒否・空の更新では保存しない）。
 */
export function createWebTripOps(io: WebTripIo, store: TripStoreDeps) {
  const readTrip = (id: number) => async (): Promise<TripRow | null> => io.load().find((t) => t.id === id) ?? null;
  const reload = (id: number, syncCurrency: boolean) => reloadTripAfterWrite(readTrip(id), store, id, { syncCurrency });

  async function writeAutoRows(
    id: number,
    write: (rows: TripRow[], now: string) => TripRowsResult,
    syncCurrency: boolean,
  ): Promise<boolean> {
    const result = write(io.load(), io.now());
    if (result.changed) io.persist(result.rows);
    await reload(id, syncCurrency && result.changed); // L を変える操作でも、書けなかった（0件）なら選択中の通貨は触らない
    return result.changed;
  }

  /** 許可リストの列だけ・自動の行への `base_currency`・`manual_rate` は何も書かずに拒否（native 版と同じ契約・同じ結果の分類） */
  async function editTrip(id: number, fields: TripEditFields): Promise<EditTripOutcome> {
    const result = editTripInRows(io.load(), id, fields, io.now());
    if (result.changed) io.persist(result.rows);
    const updated = io.load().find((t) => t.id === id) ?? null;
    applyEditToStore(store, id, updated, result.outcome, fields);
    return result.outcome;
  }

  /** 基準通貨を変える（C2。native 版と同じ契約）。旅行と記録を読んで書くまでの間に await を挟まない。記録を読めなかった時は変えない */
  async function changeTripHomeCurrency(id: number, input: TripHomeChangeInputV8): Promise<TripHomeChangeOutcome> {
    const trips = io.load();
    const trip = trips.find((t) => t.id === id);
    if (!trip) return { changed: false, reason: 'not_found' };
    const plan = planTripHomeChangeV8(trip, input);
    if (!plan.ok) return { changed: false, reason: plan.reason };
    let historyRows: { trip_id: number | null }[] | null = null;
    try {
      historyRows = readHistoryRowsForCount(io.readHistoryRaw());
    } catch {
      historyRows = null;
    }
    const result = changeTripHomeInRowsV8(trips, historyRows, id, plan.values, plan.autoRate, io.now()); // 方式と6列も同じ同期の処理の中で書く
    if (!result.changed) {
      await reload(id, false);
      return { changed: false, reason: result.reason };
    }
    io.persist(result.trips);
    await reload(id, false);
    return { changed: true };
  }

  const setTripAutoRate = (id: number, value: AutoRateValue): Promise<boolean> =>
    writeAutoRows(id, (rows) => setTripAutoRateInRows(rows, id, value), false);

  const confirmTripAutoRate = (id: number, value: AutoRateValue, now: Date): Promise<boolean> =>
    writeAutoRows(id, (rows) => confirmTripAutoRateInRows(rows, id, value, now), false);

  const switchTripToAuto = (id: number, value: AutoRateValue): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => switchTripToAutoInRows(rows, id, value, now), false);

  const switchTripToManual = (id: number, manualRate: number): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => switchTripToManualInRows(rows, id, manualRate, now), false);

  const changeAutoTripLocalCurrency = (id: number, newLocal: CurrencyCode, value: AutoRateValue | null): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => changeAutoTripLocalCurrencyInRows(rows, id, newLocal, value, now), true);

  const setTripColor = (id: number, color: TripColorId): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => setTripColorInRows(rows, id, color, now), false);

  const setTripCover = (id: number, cover: TripCover | null): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => setTripCoverInRows(rows, id, cover, now), false);

  const readTripCoverPhoto = async (id: number): Promise<string | null> => io.load().find((t) => t.id === id)?.cover_photo ?? null;
  const tripCoverSupported = async (): Promise<boolean> => true;

  return {
    editTrip, changeTripHomeCurrency, setTripAutoRate, confirmTripAutoRate, switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency, setTripColor,
    setTripCover, readTripCoverPhoto, tripCoverSupported,
  };
}
