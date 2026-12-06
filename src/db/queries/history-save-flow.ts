/**
 * 記録を1件保存する流れ（`addEntry` の本体。W-07 独立検品の新中-1・設計書 §4-2-4）。
 *
 * `hooks/use-history.ts` の `addEntry` から切り出した、**依存を引数で受け取る関数**（W-08 の `trip-write-flow.ts` と同じ形）。
 * react・zustand・expo-sqlite の実体を import しない（DB・上限の判定・store への入れ方は呼び手が渡す）ので、node の試験で
 * 版 7・版 8 の本物の DB（node:sqlite）に対して、本物の関数をそのまま動かして確かめられる（`history-save-flow-w07.test.mjs`）。hook は結ぶだけ。
 *
 * 順（SQL の発行の順。版 7 の保存は変更前〈`4f64935`〉と同じ）：
 *   ①列の確認（`PRAGMA table_info`。出所を渡された時だけ）→ ②件数 → ③旅行の基準通貨の読み直し（SF4）→ ④INSERT → ⑤再読み込み
 *   **③と④の間に await を増やさない**（列の確認を②の前に置くのはそのため。W-07 検品の小-3）。
 *
 * 規則：
 * - 保存の直列化：実行中にもう一度呼ばれたら DB に触れず `{ blocked: false, busy: true }`。例外の時も直列化の印は戻す
 * - 件数の上限は INSERT 直前に DB から読み直した件数で判定する（React の state は使わない）。上限なら `{ blocked: true }`・記録は増えない
 * - 基準通貨が食い違う・旅行の行が読めない時は INSERT せず `TripHomeCurrencyChangedError`（`use-history-core.ts` の `runSaveEntryFlow`）
 * - 書き込みが成功した後の再読み込みの失敗は呼び手（`reloadAfterWrite`）が握る（ここは書き込みの成否だけを返す）
 * - 出所（`provenance`）は**受け取って `insertHistory` に渡すだけ**。`resolveTripRate` を呼ばず、時刻も取らない（INV-12）
 *
 * `saveHistoryEntryToTrip`（H-X25 5-B・B5。ファイルの後ろ）：**旅行を引数で明示して**1件保存する別の入口（終了した旅行へ記録を足す）。`saveHistoryEntry` とは別の関数で、そちらの本文・振る舞いは変えない。
 *   順：直列化の印 → ①旅行の行の読み直し（無ければ投げる）→ ②Free の「読むだけ」の判定（読むだけなら `{ blocked: true }`）→ ③列の確認（出所を渡された時だけ）
 *   → ④件数 → ⑤基準通貨の読み直し → ⑥INSERT → 再読み込み。**⑤と⑥の間に await を増やさない**（④〜⑥は `runSaveEntryFlow`）。
 *   使用中の旅行を選ばない：依存に store の setter を持たず、基準通貨が食い違っても理由を返す（投げる）だけで store に触れない。旅行の行（使用中の印・終了の印・レート）は一切書かない。
 *   買った日（`entryDate`）は同じ INSERT に書く。`created_at`・時差・名前は保存した瞬間の端末の値のまま（H-X18）
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { isTripReadOnly } from '@/config/limits';
import type { CurrencyCode } from '@/constants/currencies';
import { getHistoryCountForTrip, hasHistoryV8Columns, insertHistory } from '@/db/queries/history';
import { getActiveTrips, getTripById, getTripHomeCurrency, type TripRow } from '@/db/queries/trips';
import { TripHomeCurrencyChangedError } from '@/db/queries/trips-core';
import { runSaveEntryFlow } from '@/hooks/use-history-core';
import type { RateProvenance } from '@/lib/fx/trip-rate-core';
import { resolveRecordingTripId } from '@/utils/trip-recording-core';

/** 呼び手（hook）が渡す依存 */
export interface HistorySaveDeps {
  db: SQLiteDatabase;
  /** 件数で保存してよいか（無料版の上限。hook は `canSaveEntry(isPro, count)` を渡す） */
  canSave: (count: number) => boolean;
  /** 保存の直列化の印（hook は `useRef(false)` を渡す） */
  saving: { current: boolean };
  /** 基準通貨が食い違った時に、読み直した旅行の行を使用中の旅行の store へ入れる（失敗しても保存の拒否は変わらない） */
  setActiveTrip: (trip: TripRow) => void;
  /** 書き込み成功後の再読み込み（失敗は呼び手が握る） */
  reloadAfterWrite: () => Promise<void>;
}

/** 使用中の旅行（`id` と、画面が換算に使った基準通貨の既定） */
export interface HistorySaveTrip {
  id: number;
  target_currency: string;
}

/** 保存する値。`addEntry` の引数と同じ並びの名前つき */
export interface HistorySaveInput {
  currency: CurrencyCode;
  foreignAmount: number;
  jpyAmount: number;
  rateUsed: number;
  memo?: string;
  imageUri?: string;
  isPurchased?: boolean;
  category?: string | null;
  /** 画面が換算に使った基準通貨（`resolved.basis.home`）。渡さなければ使用中の旅行の基準通貨 */
  expectedHome?: string;
  provenance?: RateProvenance;
}

export async function saveHistoryEntry(
  deps: HistorySaveDeps,
  activeTrip: HistorySaveTrip | null | undefined,
  input: HistorySaveInput,
): Promise<{ blocked: boolean; busy?: boolean }> {
  if (!activeTrip) return { blocked: false };
  if (deps.saving.current) return { blocked: false, busy: true };
  deps.saving.current = true;
  try {
    const { db } = deps;
    const tripId = activeTrip.id;
    // 出所を書く列があるか（版 7 の DB〈本番〉にはまだ無い）は、件数・SF4 の確認の**前**に確かめて `insertHistory` へ渡す。
    // SF4 の読み直しと INSERT の間に await を増やさない。出所なしの保存は何も増えない。失敗は「列なし」
    const v8Columns = input.provenance === undefined ? undefined : await hasHistoryV8Columns(db);
    const result = await runSaveEntryFlow(
      {
        countForTrip: () => getHistoryCountForTrip(db, tripId),
        canSave: deps.canSave,
        readTripHome: () => getTripHomeCurrency(db, tripId),
        insert: () =>
          insertHistory(
            db,
            {
              currency: input.currency,
              foreign_amount: input.foreignAmount,
              jpy_amount: input.jpyAmount,
              rate_used: input.rateUsed,
              trip_id: tripId,
            },
            input.memo,
            input.imageUri,
            input.isPurchased,
            input.category,
            input.provenance,
            v8Columns,
          ),
        onHomeChanged: async () => {
          const fresh = await getTripById(db, tripId);
          if (fresh) deps.setActiveTrip(fresh);
        },
      },
      { expectedHome: input.expectedHome, activeTripHome: activeTrip.target_currency, whenTripMissing: 'reject' },
    );
    if (result.blocked) return { blocked: true };
  } finally {
    deps.saving.current = false;
  }
  await deps.reloadAfterWrite();
  return { blocked: false };
}

/**
 * 旅行を明示して保存する流れの依存（H-X25 5-B・B5）。`HistorySaveDeps` と違い、**使用中の旅行の store へ入れる関数を持たない**
 * （この流れは旅行を選ばない。基準通貨が食い違っても store に触れず、理由を投げるだけ）。
 */
export interface HistorySaveToTripDeps {
  db: SQLiteDatabase;
  /** Pro か。Free の「読むだけ」（記録対象の旅行以外へは記録を足せない）の判定に使う（hook は `isPro` を渡す） */
  isPro: boolean;
  /** 件数で保存してよいか（無料版の上限。hook は `canSaveEntry(isPro, count)` を渡す） */
  canSave: (count: number) => boolean;
  /** 保存の直列化の印（`saveHistoryEntry` と同じ印を共有してよい） */
  saving: { current: boolean };
  /** 書き込み成功後の再読み込み（失敗は呼び手が握る） */
  reloadAfterWrite: () => Promise<void>;
}

/** 旅行を明示して保存する値。`HistorySaveInput` に買った日（`entry_date`）を足した物 */
export interface HistorySaveToTripInput extends HistorySaveInput {
  /** 買った日（`YYYY-MM-DD`・暦に実在する日）。省略すれば `entry_date` は NULL。形が違えば何も書かずに投げる */
  entryDate?: string;
}

/**
 * 記録を、**引数で明示した旅行**へ1件保存する（終了した旅行へも。終了を解かず・使用中の旅行も選ばない）。
 * - 旅行の行（`is_active`・`archived_at`・`rate_mode`・`auto_rate_*`・`manual_rate`）は読むだけで、**一切書かない**
 * - ①INSERT の前に旅行の行を読み直し、無ければ `TripHomeCurrencyChangedError('missing')`（記録は増えない。Free の判定より先）
 * - ②Free（`isPro` が偽）は、DB の生きている旅行から作った記録対象（`resolveRecordingTripId`）以外の旅行＝終了した旅行・記録対象でない旅行へは足せない
 *   （`isTripReadOnly`）→ `{ blocked: true }`。**生きている旅行を読めなければ Free は `{ blocked: true }`**（許す向きに倒さない）。Pro はこの読み取りをしない
 * - ④件数の上限（`canSave`）・⑤基準通貨の確認・⑥INSERT は `saveHistoryEntry` と同じ流れ（`runSaveEntryFlow`。**⑤と⑥の間に await を増やさない**）。
 *   基準通貨が食い違えば `TripHomeCurrencyChangedError('changed')`。使用中の旅行の store へは何も入れない（依存に無い）
 * - `trip.target_currency` は画面が換算に使った基準通貨の既定（`input.expectedHome` が優先）。読み直した行の値で置き換えない（置き換えると確認が常に通る）
 * - 限界：①②の判定は⑤の読み直しより前。その間（数ミリ秒）に旅行が終了・記録対象でなくなっても、Free の判定は取り直さない（⑤〜⑥の間に await を作れないため）。旅行の削除・基準通貨の変更は⑤が止める
 */
export async function saveHistoryEntryToTrip(
  deps: HistorySaveToTripDeps,
  trip: HistorySaveTrip,
  input: HistorySaveToTripInput,
): Promise<{ blocked: boolean; busy?: boolean }> {
  if (deps.saving.current) return { blocked: false, busy: true };
  deps.saving.current = true;
  try {
    const { db } = deps;
    const tripId = trip.id;
    // ①旅行の行の読み直し（無ければ保存しない。件数・読むだけの判定より先）
    if ((await getTripById(db, tripId)) == null) throw new TripHomeCurrencyChangedError('missing');
    // ②Free の読むだけ（Pro は読まない。読めない時は blocked）
    let recordingTripId: number | null = null;
    if (!deps.isPro) {
      try {
        recordingTripId = resolveRecordingTripId(await getActiveTrips(db));
      } catch {
        return { blocked: true };
      }
    }
    if (isTripReadOnly(deps.isPro, tripId, recordingTripId)) return { blocked: true };
    // ③列の確認（出所を渡された時だけ。④〜⑥の前に済ませる）
    const v8Columns = input.provenance === undefined ? undefined : await hasHistoryV8Columns(db);
    const result = await runSaveEntryFlow(
      {
        countForTrip: () => getHistoryCountForTrip(db, tripId),
        canSave: deps.canSave,
        readTripHome: () => getTripHomeCurrency(db, tripId),
        insert: () =>
          insertHistory(
            db,
            {
              currency: input.currency,
              foreign_amount: input.foreignAmount,
              jpy_amount: input.jpyAmount,
              rate_used: input.rateUsed,
              trip_id: tripId,
            },
            input.memo,
            input.imageUri,
            input.isPurchased,
            input.category,
            input.provenance,
            v8Columns,
            input.entryDate,
          ),
      },
      { expectedHome: input.expectedHome, activeTripHome: trip.target_currency, whenTripMissing: 'reject' },
    );
    if (result.blocked) return { blocked: true };
  } finally {
    deps.saving.current = false;
  }
  await deps.reloadAfterWrite();
  return { blocked: false };
}
