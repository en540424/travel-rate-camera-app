/**
 * 旅行の「自動の値」を書く関数（W-08・設計書 `design/world-data-architecture-2026-12.md` §4-3・§3-3・§4-2-2・INV-08・INV-21・INV-22）。
 *
 * v8 の列（`trips` の `rate_mode` と自動の値の6列）を書く**唯一の場所**（`insertTrip` の自動・C2 の v8 の1文は `trips.ts`、それ以外はここ）。
 * このファイルのどの関数も `conversion_history`・`exchange_rates` を書かない。`manual_rate` を書くのは、利用者の確定（`switchTripToManual`）
 * と、手動→自動・L の変更の時の 0 だけ（INV-21）。保存済みの記録の `rate_used`・出所の列に触れる SQL は無い（INV-01）。
 *
 * - DB の関数（`setTripAutoRate`・`switchTripToAuto`・`switchTripToManual`・`changeAutoTripLocalCurrency`）は**版 8 の DB 専用**。
 *   版 7 の DB（守りが閉じた端末・本番）で明示に呼ぶと「no such column」で投げる（行は変わらない）。**今の旅行の関数（一覧・作成・更新・切り替え・
 *   アーカイブ）はここを経由しないので、版 7 でも今までどおり動く**（`updateTrip`・C2 だけは `hasTripV8Columns` で版を見分ける。下）
 * - SQL は名前つきの引数（`$local`・`$home` ほか）で、組の値と WHERE の照合に同じ1つの値を bind する。条件は全部 SQL の中（読んでから書く2文にしない）
 * - 自動の値 `AutoRateValue` は `pairFromSnapshot` だけが作る。ここでは書く直前にもう一度形を検査する（`assertAutoRateValue`）
 * - Web（localStorage の配列）の同名の関数は、配列を書き換えるだけの純粋な関数（`…InRows`）。同じ条件を JS の比較で書く。呼び手は await を挟まず
 *   「読む→この関数→書く」を行う
 * - この中の v8 の名前（`rate_mode`・`auto_rate*`）は、`trips.ts` の W-05 の関数（版 7 でも通る SQL）に書かない（`trips-w05.test.mjs` が見張る）
 *
 * 時刻の形が2つある：`updated_at` は `'YYYY-MM-DD HH:MM:SS'`（UTC・Z なし）、`auto_rate_fetched_at` は ISO 8601（Z つき）。ここは時刻を比べない。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { isCurrencyCode } from '@/constants/currencies';
import type { TripRow } from '@/db/queries/trips';
import {
  applyTripFieldsToRows,
  assertUpdatableTripFields,
  changeTripHomeInRows,
  planTripHomeChange,
  type TripHomeChangeInput,
  type TripHomeChangeValues,
} from '@/db/queries/trips-core';
import { isCrossRateInRange, isFxCurrencyCode, isFxProvider, type AutoRateValue } from '@/lib/fx/fx-snapshot-core';
import { isoInstantToMs, ymdToUtcMs } from '@/lib/fx/fx-staleness-core';
import { rateModeOf } from '@/lib/fx/trip-rate-core';

export type { AutoRateValue };

/** v8 で `trips` に足した7列（設計書 §7-1 の #1〜#7） */
export const TRIP_V8_COLUMNS = [
  'rate_mode',
  'auto_rate',
  'auto_rate_local',
  'auto_rate_home',
  'auto_rate_date',
  'auto_rate_provider',
  'auto_rate_fetched_at',
] as const;

/* ───────────── 検査 ───────────── */

/**
 * 自動の値として書いてよい形か。レートは有限で >0 かつクロスレートの範囲の中・L と H は英大文字3字で別・出所は知っている値・
 * 日付は実在の `YYYY-MM-DD`・取得日時は時刻帯つきの ISO 8601（読めない値を6列に書かない：全部が有効な時だけ `readAutoRate` が値を返す）。
 */
export function isAutoRateValue(value: unknown): value is AutoRateValue {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isCrossRateInRange(v.rate) &&
    isFxCurrencyCode(v.local) &&
    isFxCurrencyCode(v.home) &&
    v.local !== v.home &&
    isFxProvider(v.provider) &&
    ymdToUtcMs(v.date) !== null &&
    isoInstantToMs(v.fetchedAt) !== null
  );
}

/** 形が正しくなければ投げる（何も書かない）。呼び手が渡したオブジェクトの余分なキーは使わない（6つだけを取り出す） */
export function assertAutoRateValue(value: unknown): AutoRateValue {
  if (!isAutoRateValue(value)) throw new Error('auto rate value is invalid');
  return { rate: value.rate, local: value.local, home: value.home, date: value.date, provider: value.provider, fetchedAt: value.fetchedAt };
}

/** 新しい旅行（`insertTrip`・作成の経路）の自動の値：組が作る旅行の（L・H）と同じでなければ投げる。関数の先頭（他の書き込みの前）で呼ぶ */
export function assertAutoRateForNewTrip(value: unknown, local: unknown, home: unknown): AutoRateValue {
  const a = assertAutoRateValue(value);
  if (a.local !== local || a.home !== home) throw new Error('auto rate value does not match the trip currencies');
  return a;
}

/** 方式が自動の行か（`rateModeOf`＝`'auto'` だけが自動。SQL の `rate_mode = 'auto'` と同じ） */
export function isAutoModeRow(row: { rate_mode?: unknown }): boolean {
  return rateModeOf(row.rate_mode) === 'auto';
}

/** `updateTrip` の列のうち、自動の行では拒む列（`base_currency`・`manual_rate`。設計書 §3-3） */
export function touchesTripRate(fields: readonly string[]): boolean {
  return fields.includes('base_currency') || fields.includes('manual_rate');
}

/* ───────────── 版の見分け（版 7 の DB で今の関数を落とさないため） ───────────── */

const V8_READY = new WeakSet<object>();

/**
 * この DB の `trips` に v8 の7列が全部あるか（`PRAGMA table_info`。列名は大文字小文字を区別しない）。
 * `updateTrip`（`base_currency`・`manual_rate` を含む時）と C2 だけが、v8 の SQL と今の（v7 の）SQL を選ぶために呼ぶ。
 * 理由：守りが閉じた端末の DB は版 7 のまま（HX-1-GUARD）で、v8 の列を SQL に書くと、今の `trip-edit`・`rate-setup` の保存が
 * 「no such column」で落ちる。版 7 の DB には自動の行が無いので、拒否の条件を足さない今の SQL と結果が同じ。
 * これは**スキーマの確認**（起動の移行の後は変わらない）で、データの条件ではない（件数・方式・組の条件は SQL の中）。
 * 見つかった時だけ覚える（見つからない時は毎回見る。移行より前に呼んだ接続を後で取り違えない）。
 */
export async function hasTripV8Columns(db: SQLiteDatabase): Promise<boolean> {
  if (V8_READY.has(db)) return true;
  const rows = await db.getAllAsync<{ name: string }>('PRAGMA table_info(trips)');
  const names = new Set(rows.map((r) => String(r.name).toLowerCase()));
  const ready = TRIP_V8_COLUMNS.every((c) => names.has(c));
  if (ready) V8_READY.add(db);
  return ready;
}

/** 版 8 の DB でなければ投げる（自動の旅行を作る経路が、他の書き込みの前に呼ぶ） */
export async function assertTripV8Columns(db: SQLiteDatabase): Promise<void> {
  if (!(await hasTripV8Columns(db))) throw new Error('trips v8 columns are not available (database version is below 8)');
}

/* ───────────── 6列の組み立て（DB の名前つき引数・Web の行で共通） ───────────── */

/** 自動の値の6列（Web の行に書く形） */
export function autoValueColumns(a: AutoRateValue) {
  return {
    auto_rate: a.rate,
    auto_rate_local: a.local,
    auto_rate_home: a.home,
    auto_rate_date: a.date,
    auto_rate_provider: a.provider,
    auto_rate_fetched_at: a.fetchedAt,
  };
}

/** 6列を全部 NULL にする形（手動・国内） */
export const NULL_AUTO_VALUE_COLUMNS = {
  auto_rate: null,
  auto_rate_local: null,
  auto_rate_home: null,
  auto_rate_date: null,
  auto_rate_provider: null,
  auto_rate_fetched_at: null,
} as const;

/** 自動で作る旅行の v8 の7列（`rate_mode='auto'`＋6列）。Web の新しい行・`insertTrip` の自動 */
export function autoTripColumns(a: AutoRateValue) {
  return { rate_mode: 'auto' as const, ...autoValueColumns(a) };
}

function autoParams(a: AutoRateValue): Record<string, string | number> {
  return { $rate: a.rate, $local: a.local, $home: a.home, $date: a.date, $provider: a.provider, $fetchedAt: a.fetchedAt };
}

/* ───────────── DB：自動の値を書く関数（1文ずつ） ───────────── */

/**
 * 自動の値の更新（再取得・定期の更新・急変の確認）。**組と方式の条件つきの1文**：自動の行で、`manual_rate = 0`（R3 の行＝旧 Build の手入力を
 * 黙って上書きしない）・旅行の今の L が `$local`・H が `$home`（生の値の一致）の時だけ書く。`updated_at` は変えない（利用者の編集ではない）。
 * 条件に合わなければ 0 件で、行は1文字も変わらない（false）。
 */
export async function setTripAutoRate(db: SQLiteDatabase, id: number, value: AutoRateValue): Promise<boolean> {
  const a = assertAutoRateValue(value);
  const result = await db.runAsync(
    `UPDATE trips
        SET auto_rate = $rate, auto_rate_local = $local, auto_rate_home = $home,
            auto_rate_date = $date, auto_rate_provider = $provider, auto_rate_fetched_at = $fetchedAt
      WHERE id = $id
        AND rate_mode = 'auto'
        AND manual_rate = 0
        AND base_currency = $local
        AND target_currency = $home`,
    { ...autoParams(a), $id: id },
  );
  return result.changes === 1;
}

/**
 * 手動→自動・R3 の「自動に戻す」（利用者の操作）。`rate_mode='auto'`・`manual_rate=0`（INV-21。前に入れた値は消える）・6列を1文で書く。
 * 旅行の今の（L・H）が値の組と同じで、L≠H の時だけ書く（国内の旅行は自動にしない）。条件に合わなければ false。
 */
export async function switchTripToAuto(db: SQLiteDatabase, id: number, value: AutoRateValue): Promise<boolean> {
  const a = assertAutoRateValue(value);
  const result = await db.runAsync(
    `UPDATE trips
        SET rate_mode = 'auto', manual_rate = 0,
            auto_rate = $rate, auto_rate_local = $local, auto_rate_home = $home,
            auto_rate_date = $date, auto_rate_provider = $provider, auto_rate_fetched_at = $fetchedAt,
            updated_at = datetime('now')
      WHERE id = $id
        AND base_currency = $local
        AND target_currency = $home
        AND base_currency <> target_currency`,
    { ...autoParams(a), $id: id },
  );
  return result.changes === 1;
}

/**
 * 自動→手動（利用者がレートを確定した時）・R3 の「手動のまま使う」。`rate_mode='manual'`・`manual_rate`＝利用者の値・6列を全部 NULL（INV-21 ③）。
 * `manualRate` が有限で >0 でなければ SQL を流さず投げる。
 */
export async function switchTripToManual(db: SQLiteDatabase, id: number, manualRate: number): Promise<boolean> {
  assertManualRate(manualRate);
  const result = await db.runAsync(
    `UPDATE trips
        SET rate_mode = 'manual', manual_rate = ?,
            auto_rate = NULL, auto_rate_local = NULL, auto_rate_home = NULL,
            auto_rate_date = NULL, auto_rate_provider = NULL, auto_rate_fetched_at = NULL,
            updated_at = datetime('now')
      WHERE id = ?`,
    manualRate,
    id,
  );
  return result.changes === 1;
}

/**
 * 自動の旅行の L の変更（`trip-edit` の通貨の操作）。`base_currency` と自動の値の組を**同じ1文で**書く。自動の行の時だけ（`rate_mode = 'auto'`）。
 * - `value` あり（新しい L≠H）：`manual_rate=0`・6列に新しい組。旅行の今の H が `$home` の時だけ
 * - `value` が null（スナップショットに無い）：6列を NULL（R4＝取得不可）。新しい L が今の H と同じなら国内になり `rate_mode` も NULL
 *   （H との比較は SQL の中の `target_currency`。読んでから書く2文にしない）
 */
export async function changeAutoTripLocalCurrency(
  db: SQLiteDatabase,
  id: number,
  newLocal: string,
  value: AutoRateValue | null,
): Promise<boolean> {
  if (!isCurrencyCode(newLocal)) throw new Error('changeAutoTripLocalCurrency: local currency is not a supported currency');
  if (value !== null) {
    const a = assertAutoRateValue(value);
    if (a.local !== newLocal) throw new Error('changeAutoTripLocalCurrency: auto rate value does not match the new local currency');
    const result = await db.runAsync(
      `UPDATE trips
          SET base_currency = $local, manual_rate = 0, rate_mode = 'auto',
              auto_rate = $rate, auto_rate_local = $local, auto_rate_home = $home,
              auto_rate_date = $date, auto_rate_provider = $provider, auto_rate_fetched_at = $fetchedAt,
              updated_at = datetime('now')
        WHERE id = $id
          AND rate_mode = 'auto'
          AND target_currency = $home`,
      { ...autoParams(a), $id: id },
    );
    return result.changes === 1;
  }
  const result = await db.runAsync(
    `UPDATE trips
        SET base_currency = $local, manual_rate = 0,
            rate_mode = CASE WHEN target_currency = $local THEN NULL ELSE 'auto' END,
            auto_rate = NULL, auto_rate_local = NULL, auto_rate_home = NULL,
            auto_rate_date = NULL, auto_rate_provider = NULL, auto_rate_fetched_at = NULL,
            updated_at = datetime('now')
      WHERE id = $id
        AND rate_mode = 'auto'`,
    { $local: newLocal, $id: id },
  );
  return result.changes === 1;
}

function assertManualRate(manualRate: unknown): asserts manualRate is number {
  if (typeof manualRate !== 'number' || !Number.isFinite(manualRate) || manualRate <= 0) {
    throw new Error('switchTripToManual: manual rate must be a finite number greater than 0');
  }
}

/* ───────────── 基準通貨の変更（C2）の計画（v8 の列つき） ───────────── */

export type TripHomeChangeInputV8 = TripHomeChangeInput & {
  /** 自動で続ける時：新しい組（L＝旅行の今の L・H＝新しい基準通貨）の値。無い・null なら手動（または国内）にする */
  autoRate?: AutoRateValue | null;
};

export type TripHomeChangePlanV8 =
  | { ok: true; values: TripHomeChangeValues; autoRate: AutoRateValue | null }
  | { ok: false; reason: 'invalid_currency' | 'invalid_rate' | 'invalid_budget' | 'invalid_auto_rate' };

/**
 * C2 の入力を検査して書く値を作る。手動・国内は `planTripHomeChange` のまま（手動は `manual_rate`＝利用者の入力・国内は 0）。
 * 自動で続ける時（`autoRate` あり）：`manual_rate` は 0（INV-21。入力の `manual_rate` は使わない）で、値の組が（旅行の今の L・新しい H）と
 * 同じで L≠H でなければ `invalid_auto_rate`。
 */
export function planTripHomeChangeV8(trip: { base_currency: unknown }, input: TripHomeChangeInputV8): TripHomeChangePlanV8 {
  const autoRate = input.autoRate ?? null;
  if (autoRate === null) {
    const plan = planTripHomeChange(trip, input);
    return plan.ok ? { ok: true, values: plan.values, autoRate: null } : plan;
  }
  const home = input.target_currency;
  if (!isCurrencyCode(home)) return { ok: false, reason: 'invalid_currency' };
  if (typeof input.budget_jpy !== 'number' || !Number.isFinite(input.budget_jpy) || input.budget_jpy < 0) {
    return { ok: false, reason: 'invalid_budget' };
  }
  if (!isAutoRateValue(autoRate) || autoRate.local !== trip.base_currency || autoRate.home !== home) {
    return { ok: false, reason: 'invalid_auto_rate' };
  }
  return {
    ok: true,
    values: { target_currency: home, manual_rate: 0, budget_jpy: input.budget_jpy },
    autoRate: assertAutoRateValue(autoRate),
  };
}

/** C2 の v8 の SET に入れる `rate_mode`：自動＝'auto'・手動（レート>0）＝'manual'・国内（レート 0）＝NULL */
export function homeChangeRateMode(values: TripHomeChangeValues, autoRate: AutoRateValue | null): 'auto' | 'manual' | null {
  if (autoRate !== null) return 'auto';
  return values.manual_rate > 0 ? 'manual' : null;
}

/** DB の C2 が自動で続ける時の最後の検査（`planTripHomeChangeV8` を通した値でなければ投げる） */
export function assertAutoRateForHomeChange(value: unknown, values: TripHomeChangeValues): AutoRateValue {
  const a = assertAutoRateValue(value);
  if (a.home !== values.target_currency || values.manual_rate !== 0) {
    throw new Error('changeTripHomeCurrency: auto rate value does not match the new home currency');
  }
  return a;
}

/* ───────────── Web（localStorage の配列）：同じ条件を JS で書く ───────────── */

export type TripRowsResult = { changed: boolean; rows: TripRow[] };

/** `updateTrip`・Web の `editTrip` の結果。`auto_trip_rate_locked`＝自動の旅行では通貨とレートを専用の操作でしか変えられない（§3-3） */
export type EditTripOutcome = { ok: true } | { ok: false; reason: 'not_found' | 'auto_trip_rate_locked' };

/**
 * 旅行の更新の結果を分類する（`updateTrip` の件数と、読み直した行から）。件数が 0 で、渡した列に `base_currency`・`manual_rate` があり、
 * 行が自動の行なら、自動の行の拒否（`auto_trip_rate_locked`）。行が無ければ `not_found`。
 */
export function classifyTripEdit(row: { rate_mode?: unknown } | null, fields: object, changes: number): EditTripOutcome {
  const keys = Object.keys(fields);
  if (keys.length === 0) return { ok: true };
  if (row === null) return { ok: false, reason: 'not_found' };
  if (changes === 0 && touchesTripRate(keys) && isAutoModeRow(row)) return { ok: false, reason: 'auto_trip_rate_locked' };
  return { ok: true };
}

/**
 * Web の `editTrip`（許可リスト＋自動の行の拒否）。許可リストに無い列は投げる（何も書かない）。
 * 自動の行へ `base_currency`・`manual_rate` を書く要求は、他の列も含めて**何も書かず**拒む（DB の1文と同じ）。
 */
export function editTripInRows(
  rows: readonly TripRow[],
  id: number,
  fields: object,
  now: string,
): { outcome: EditTripOutcome; rows: TripRow[] } {
  const keys = assertUpdatableTripFields(fields);
  const row = rows.find((r) => r.id === id);
  if (!row) return { outcome: { ok: false, reason: 'not_found' }, rows: [...rows] };
  if (touchesTripRate(keys) && isAutoModeRow(row)) {
    return { outcome: { ok: false, reason: 'auto_trip_rate_locked' }, rows: [...rows] };
  }
  return { outcome: { ok: true }, rows: applyTripFieldsToRows(rows, id, fields, now) };
}

/** `setTripAutoRate` の Web 版（条件は同じ。`updated_at` を変えない） */
export function setTripAutoRateInRows(rows: readonly TripRow[], id: number, value: AutoRateValue): TripRowsResult {
  const a = assertAutoRateValue(value);
  let changed = false;
  const next = rows.map((r) => {
    if (r.id !== id || !isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;
    changed = true;
    return { ...r, ...autoValueColumns(a) };
  });
  return { changed, rows: next };
}

/** `switchTripToAuto` の Web 版 */
export function switchTripToAutoInRows(rows: readonly TripRow[], id: number, value: AutoRateValue, now: string): TripRowsResult {
  const a = assertAutoRateValue(value);
  let changed = false;
  const next = rows.map((r) => {
    if (r.id !== id || r.base_currency !== a.local || r.target_currency !== a.home || r.base_currency === r.target_currency) return r;
    changed = true;
    return { ...r, manual_rate: 0, ...autoTripColumns(a), updated_at: now };
  });
  return { changed, rows: next };
}

/** `switchTripToManual` の Web 版 */
export function switchTripToManualInRows(rows: readonly TripRow[], id: number, manualRate: number, now: string): TripRowsResult {
  assertManualRate(manualRate);
  let changed = false;
  const next = rows.map((r) => {
    if (r.id !== id) return r;
    changed = true;
    return { ...r, rate_mode: 'manual', manual_rate: manualRate, ...NULL_AUTO_VALUE_COLUMNS, updated_at: now };
  });
  return { changed, rows: next };
}

/** `changeAutoTripLocalCurrency` の Web 版 */
export function changeAutoTripLocalCurrencyInRows(
  rows: readonly TripRow[],
  id: number,
  newLocal: string,
  value: AutoRateValue | null,
  now: string,
): TripRowsResult {
  if (!isCurrencyCode(newLocal)) throw new Error('changeAutoTripLocalCurrency: local currency is not a supported currency');
  const a = value === null ? null : assertAutoRateValue(value);
  if (a !== null && a.local !== newLocal) {
    throw new Error('changeAutoTripLocalCurrency: auto rate value does not match the new local currency');
  }
  let changed = false;
  const next = rows.map((r) => {
    if (r.id !== id || !isAutoModeRow(r)) return r;
    if (a !== null && r.target_currency !== a.home) return r;
    changed = true;
    return {
      ...r,
      base_currency: newLocal as TripRow['base_currency'],
      manual_rate: 0,
      ...(a !== null
        ? autoTripColumns(a)
        : { rate_mode: newLocal === r.target_currency ? null : 'auto', ...NULL_AUTO_VALUE_COLUMNS }),
      updated_at: now,
    };
  });
  return { changed, rows: next };
}

/**
 * Web の C2（基準通貨の変更）。`changeTripHomeInRows`（記録0件の時だけ・`target_currency`・`manual_rate`・`budget_jpy`・`updated_at`）の
 * 結果の行に、同じ同期の処理の中で `rate_mode` と6列を書く（自動の旅行の旧い組・方式を残さない。DB の1文と同じ）。
 * 自動で続ける時は、行の今の L が値の組の L と同じでなければ何も変えない（DB の `base_currency = $local` と同じ）。
 */
export function changeTripHomeInRowsV8(
  trips: readonly TripRow[],
  historyRows: readonly { trip_id: number | null }[] | null,
  id: number,
  values: TripHomeChangeValues,
  autoRate: AutoRateValue | null,
  now: string,
): { changed: boolean; trips: TripRow[] } {
  const auto = autoRate === null ? null : assertAutoRateForHomeChange(autoRate, values);
  if (auto !== null && trips.find((t) => t.id === id)?.base_currency !== auto.local) {
    return { changed: false, trips: [...trips] };
  }
  const result = changeTripHomeInRows(trips, historyRows, id, values, now);
  if (!result.changed) return result;
  return {
    changed: true,
    trips: result.trips.map((t) =>
      t.id === id
        ? {
            ...t,
            rate_mode: homeChangeRateMode(values, auto),
            ...(auto !== null ? autoValueColumns(auto) : NULL_AUTO_VALUE_COLUMNS),
          }
        : t,
    ),
  };
}

/* ───────────── 書いた後の読み直し（hooks 共通・設計書 §4-3 の指摘4） ───────────── */

/**
 * 書いた後の store の更新：同じ処理の中で旅行を読み直し、使用中の旅行なら `apply`（`setActiveTrip` ほか）で store へ反映する。
 * 読み直さないと、手動へ切り替えた直後の保存が古い自動の値と `rate_source='auto'` で入る（画面は store の行から `resolved` を作る）。
 * hooks には旅行の一覧の状態が無い（一覧は呼ぶたびに `loadTrips` で読む）ので、読み直す対象は使用中の旅行1件。
 * 書く関数が 0 件（条件に合わなかった）でも読み直す（store が古いために条件に合わなかった時も、最新の行に揃う）。
 */
export async function reloadTripAfterWrite(
  reload: () => Promise<TripRow | null>,
  activeTripId: number | null | undefined,
  id: number,
  apply: (trip: TripRow) => void,
): Promise<TripRow | null> {
  const trip = await reload();
  if (trip !== null && activeTripId === id) apply(trip);
  return trip;
}
