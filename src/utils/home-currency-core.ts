/**
 * 記録・旅行の基準通貨と国内の判定（GX-06 段階 a〈読み出し〉・段階 b〈表示側の国内の判定〉・2026-11-28）。
 * 設計書 `design/gx05-home-currency-design.md` §3・§11 C1・C3・§12-2 S2・§13。
 *
 * - 記録の基準通貨＝その記録の旅行の `trips.target_currency`。旅行が無い（`trip_id` が NULL・旅行が見つからない）記録は 'JPY'
 * - 列は TEXT で CHECK 制約が無いので、通貨の表（33通貨）に無い値（空文字・小文字・未知の通貨）も 'JPY' として読む（C3）
 * - `home_currency` は**読み出し専用の列**。DB・localStorage へは書かない（Web は保存の前に `stripHomeCurrency` で落とす）
 *
 * 既存の旅行はすべて `target_currency = 'JPY'`（書く経路がまだ無い）なので、今の利用者の記録はすべて 'JPY' と読まれる。
 */
import { CURRENCIES, type CurrencyCode } from '@/constants/currencies';
import {
  budgetTotalsByTripFromGroupRows,
  sumBudgetTotals,
  sumBudgetTotalsInMinorUnits,
  type BudgetInputRow,
  type BudgetTotals,
  type MinorUnits,
} from '@/utils/budget-core';
import type { EditHomeContext } from '@/utils/edit-amount-core';
import { decimalsOf, fromMinorUnits, isDomestic, roundMoney, toMinorUnits } from '@/utils/money-core';

/** 通貨の表（33通貨）のどれかならその値、それ以外（null・undefined・空文字・小文字・未知の通貨・文字列以外）は 'JPY' */
export function normalizeHomeCurrency(value: unknown): CurrencyCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CURRENCIES, value)
    ? (value as CurrencyCode)
    : 'JPY';
}

/** 行に基準通貨を付ける（既に `home_currency` があれば正規化して上書き。列の並びは変えない） */
export function withHomeCurrency<T extends object>(
  row: T,
  home: unknown,
): Omit<T, 'home_currency'> & { home_currency: CurrencyCode } {
  return { ...row, home_currency: normalizeHomeCurrency(home) };
}

/**
 * Web 版：旅行の一覧から各記録の基準通貨を引いて付ける。
 * 記録の行と同じ同期処理の中で読んだ旅行を渡すこと（React の state や store の `activeTrip` は使わない：
 * 初期値が空の間に 'JPY' と誤読するため。設計書 §11 C1 で `tripMap` 方式を使わない理由と同じ）
 */
export function attachHomeCurrencyFromTrips<T extends { trip_id: number | null }>(
  rows: readonly T[],
  trips: readonly { id: number; target_currency: unknown }[],
): (Omit<T, 'home_currency'> & { home_currency: CurrencyCode })[] {
  const homeById = new Map<number, unknown>();
  for (const t of trips) homeById.set(t.id, t.target_currency);
  return rows.map((r) => withHomeCurrency(r, r.trip_id == null ? undefined : homeById.get(r.trip_id)));
}

/** Web 版：localStorage の旅行（`travelrate:trips` の JSON）から id と基準通貨だけを読む。壊れていれば空 */
export function tripHomesFromJson(raw: string | null): { id: number; target_currency: unknown }[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((t: { id?: number; target_currency?: unknown } | null) => ({
      id: t?.id ?? 0,
      target_currency: t?.target_currency ?? 'JPY',
    }));
  } catch {
    return [];
  }
}

/** 保存の前に読み出し専用の列を落とす（型だけでは余分なキーを止められないので実行時に落とす） */
export function stripHomeCurrency<T extends object>(row: T): Omit<T, 'home_currency'> {
  const { home_currency: _readOnly, ...rest } = row as T & { home_currency?: unknown };
  return rest;
}

/** 旅行の基準通貨（`target_currency` を正規化した値） */
export function tripHomeCurrency(trip: { target_currency: unknown }): CurrencyCode {
  return normalizeHomeCurrency(trip.target_currency);
}

/**
 * 旅行が国内か（現地通貨＝基準通貨。換算しない）。旅行が無い時は false（設計書 §12-2 S2）。
 * 基準通貨が円の旅行（既存の旅行はすべて）では、今の `trip.base_currency === 'JPY'` と同じ値（GX-06 段階 b）
 */
export function isDomesticTrip(
  trip: { base_currency: CurrencyCode; target_currency: unknown } | null | undefined,
): boolean {
  return trip != null && isDomestic(trip.base_currency, tripHomeCurrency(trip));
}

/**
 * 円だけを前提にした換算の表示（スマートカメラの「約¥」・翻訳タブの「約¥」とレートの行）を出してよいか。
 * 基準通貨が円の時だけ真。**旅行なしは基準通貨が円なので真**（呼ぶ側が `activeTrip ? tripHomeCurrency(activeTrip) : 'JPY'` を渡す）。
 * 円以外の基準通貨の旅行では、この表示は円の記号で基準通貨の単位の額を出してしまう（USD の $7.30 が「About ¥7」になる）ので、
 * 換算の行・額・レートの行を出さない（設計書 gx05 §12-2 S9「対応するまで出さない」）。スマートカメラ・翻訳そのものは出す。
 * 3つの入口（index.tsx のスマートカメラ・translation.tsx の換算・LiveTranslationCamera のレートの行）がこの1つを通る。
 */
export function yenOnlyConversionEnabled(home: unknown): boolean {
  return home === 'JPY';
}

/**
 * 記録が国内か（記録の通貨＝記録の基準通貨）。記録の基準通貨は読み出し時に付いた `home_currency`（§11 C1）。
 * 基準通貨が円の記録（既存の記録はすべて）では、今の `record.currency === 'JPY'` と同じ値
 */
export function isDomesticRecord(record: { currency: CurrencyCode; home_currency: unknown }): boolean {
  return isDomestic(record.currency, normalizeHomeCurrency(record.home_currency));
}

/**
 * 記録の編集（`edit-amount-core.ts`）に渡す基準通貨と丸め（GX-06 段階 c）。`edit-amount-core` は値の import を
 * 持たない（S8）ので、丸めはここで `roundMoney` を注入する。基準通貨が円の記録では `edit-amount-core` が今の規則の
 * 分岐を通るので、丸め関数は使われない。記録の通貨が通貨の表に無い（壊れた値）時は、記録の通貨の丸めをしない
 */
export function editHomeContextFor(record: { currency: string; home_currency: unknown }): EditHomeContext {
  const home = normalizeHomeCurrency(record.home_currency);
  const local = record.currency;
  const localKnown = Object.prototype.hasOwnProperty.call(CURRENCIES, local);
  return {
    homeCurrency: home,
    roundHome: (amount) => roundMoney(amount, home),
    roundLocal: (amount) => (localKnown ? roundMoney(amount, local as CurrencyCode) : amount),
  };
}

/* ───────────── 旅行ごとの合計（GX-06 段階 c-2・設計書 §12-2 S7） ─────────────
 * 基準通貨が0桁（JPY・KRW・TWD・HUF・IDR・VND・通貨の表に無い値＝JPY と読む値）の旅行は、今の SQL `SUM(ROUND(jpy_amount))`・
 * `sumBudgetTotals` をそのまま使う（同じ値を構造で保証する）。**小数の基準通貨（USD・EUR・GBP・THB など）の旅行だけ**、
 * 行を読み直して最小単位の整数で足した合計に置き換える。1つの合計に違う基準通貨の旅行を混ぜない（旅行ごとに出す）。
 */

/** 基準通貨が小数の通貨ならその通貨、0桁か通貨の表に無い値（＝JPY と読む）なら null。判定は `normalizeHomeCurrency` を通す */
export function fractionalHomeCurrency(value: unknown): CurrencyCode | null {
  const home = normalizeHomeCurrency(value);
  return decimalsOf(home) > 0 ? home : null;
}

/** `budget-core` に注入する最小単位の変換（`money-core` の `toMinorUnits`・`fromMinorUnits`） */
export function minorUnitsFor(home: CurrencyCode): MinorUnits {
  return {
    toMinor: (amount) => toMinorUnits(amount, home),
    fromMinor: (minor) => fromMinorUnits(minor, home),
  };
}

/** 残り予算の計算（`computeBudgetStatsFromTotals` の `units`）に渡す値。0桁の基準通貨なら undefined＝今の式 */
export function budgetUnitsForHome(value: unknown): MinorUnits | undefined {
  const frac = fractionalHomeCurrency(value);
  return frac ? minorUnitsFor(frac) : undefined;
}

/** 1つの旅行の記録の合計。0桁の基準通貨は今の `sumBudgetTotals` を1文字も変えずに通す */
export function budgetTotalsForHome(rows: readonly BudgetInputRow[], home: unknown): BudgetTotals {
  const frac = fractionalHomeCurrency(home);
  return frac ? sumBudgetTotalsInMinorUnits(rows, minorUnitsFor(frac)) : sumBudgetTotals(rows);
}

/** 旅行の一覧（id と基準通貨）から、その旅行の基準通貨を引く。見つからない・旅行なしは 'JPY'（§11 C1 と同じ） */
export function homeCurrencyOfTrip(
  tripId: number | null | undefined,
  trips: readonly { id: number; target_currency: unknown }[],
): CurrencyCode {
  if (tripId == null) return 'JPY';
  // 同じ id が重なった壊れた一覧では後の旅行を使う（`attachHomeCurrencyFromTrips` の Map と同じ向き）
  let home: unknown;
  for (const t of trips) if (t.id === tripId) home = t.target_currency;
  return normalizeHomeCurrency(home);
}

/**
 * Web 版：記録の全行から旅行ごとの合計（native の `getBudgetTotalsByTrip`〈SQL＋小数の旅行の置き換え〉と同じ値）。
 * 0桁の基準通貨の旅行は変更前の Web のコード（1行ずつ `Math.round` して `budgetTotalsByTripFromGroupRows`）の値のまま。
 * `trip_id` が NULL の記録はどの旅行にも入れない（native と同じ）。旅行は終了済みも含めて渡すこと
 */
export function budgetTotalsByTripFromRows(
  rows: readonly (BudgetInputRow & { trip_id: number | null })[],
  trips: readonly { id: number; target_currency: unknown }[],
): Map<number, BudgetTotals> {
  const map = budgetTotalsByTripFromGroupRows(
    rows.map((r) => ({
      trip_id: r.trip_id,
      is_purchased: r.is_purchased ?? null,
      count: 1,
      total: Number.isFinite(r.jpy_amount) ? Math.round(r.jpy_amount) : 0,
    })),
  );
  // 同じ id が重なった壊れた一覧では後の旅行を使う（`homeCurrencyOfTrip`・`attachHomeCurrencyFromTrips` と同じ向き）
  const homeById = new Map<number, unknown>();
  for (const t of trips) homeById.set(t.id, t.target_currency);
  for (const [tripId, value] of homeById) {
    const frac = fractionalHomeCurrency(value);
    if (!frac) continue;
    const tripRows = rows.filter((r) => r.trip_id === tripId);
    if (tripRows.length === 0) map.delete(tripId);
    else map.set(tripId, sumBudgetTotalsInMinorUnits(tripRows, minorUnitsFor(frac)));
  }
  return map;
}

/**
 * CSV（`csv-export-core.ts` の `roundInHome`）に注入する丸め（GX-06 段階 c-3・S8）。
 * 基準通貨の桁で1件の額を丸める（`roundMoney`）。通貨の表に無い値は 'JPY' と読む（§11 C3）
 */
export function roundInHomeCurrency(amount: number, homeCurrency: string): number {
  return roundMoney(amount, normalizeHomeCurrency(homeCurrency));
}

/* ───────────── 全旅行の横断の集計（GX-06 S4・S5・設計書 §5・§12-2 S5） ─────────────
 * カレンダー・分析は旅行をまたいで記録を集計する。**違う基準通貨の額は足さない**。画面の主な合計・棒・カテゴリー別は
 * 「主な基準通貨」の記録だけで出し、他の基準通貨は通貨ごとの合計として別に示す。今の利用者の記録はすべて 'JPY'
 * なので、主な基準通貨は 'JPY'・他の基準通貨は無し（画面は今と同じ）。
 */

/**
 * 主な基準通貨（S5）。記録の基準通貨（`home_currency` を正規化）が
 * - 無い（記録が0件）→ `fallback`（使用中の旅行の H。旅行も無ければ 'JPY'）を正規化した値
 * - 1種類 → それ
 * - 複数 → 件数が最も多い通貨。同数なら、その中で最も新しい記録（`created_at` の文字列比較。無い記録は負け）の通貨。
 *   それでも決まらない（同数の通貨のどの記録にも `created_at` が無い等）時は通貨コードの小さい方（結果を一定にするため）
 */
export function pickPrimaryHomeCurrency(
  rows: readonly { home_currency?: unknown; created_at?: string | null }[],
  fallback: unknown,
): CurrencyCode {
  const stats = new Map<CurrencyCode, { count: number; newest: string | null }>();
  for (const row of rows) {
    const home = normalizeHomeCurrency(row.home_currency);
    const s = stats.get(home) ?? { count: 0, newest: null };
    s.count += 1;
    const at = typeof row.created_at === 'string' && row.created_at !== '' ? row.created_at : null;
    if (at !== null && (s.newest === null || at > s.newest)) s.newest = at;
    stats.set(home, s);
  }
  if (stats.size === 0) return normalizeHomeCurrency(fallback);
  let best: CurrencyCode | null = null;
  let bestStat: { count: number; newest: string | null } | null = null;
  for (const [home, s] of stats) {
    if (best === null || bestStat === null) {
      best = home;
      bestStat = s;
      continue;
    }
    const better =
      s.count !== bestStat.count
        ? s.count > bestStat.count
        : s.newest !== bestStat.newest
          ? bestStat.newest === null || (s.newest !== null && s.newest > bestStat.newest)
          : home < best;
    if (better) {
      best = home;
      bestStat = s;
    }
  }
  return best as CurrencyCode;
}

/** 1つの基準通貨の記録の合計（`budgetTotalsForHome`）と件数 */
export type HomeCurrencyTotals = { currency: CurrencyCode; totals: BudgetTotals; count: number };

/**
 * 記録を基準通貨（`home_currency` を正規化）ごとに分けて、通貨ごとの合計を出す（`exclude` の通貨は除く）。
 * 合計は通貨ごとに `budgetTotalsForHome`（0桁の通貨は今の `sumBudgetTotals`・小数の通貨は最小単位）。違う通貨の額は足さない。
 * 並びは件数の多い順、同数は通貨コード順。記録の基準通貨が1種類で `exclude` と同じなら空（＝今の画面に何も足さない）
 */
export function homeTotalsByCurrency<R extends BudgetInputRow & { home_currency?: unknown }>(
  rows: readonly R[],
  exclude?: CurrencyCode,
): HomeCurrencyTotals[] {
  const groups = new Map<CurrencyCode, R[]>();
  for (const row of rows) {
    const home = normalizeHomeCurrency(row.home_currency);
    if (home === exclude) continue;
    const list = groups.get(home);
    if (list) list.push(row);
    else groups.set(home, [row]);
  }
  return Array.from(groups, ([currency, list]) => ({
    currency,
    totals: budgetTotalsForHome(list, currency),
    count: list.length,
  })).sort((a, b) => (b.count !== a.count ? b.count - a.count : a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0));
}

/**
 * 主な基準通貨以外に、購入済みの記録がある通貨があるか（GX-06 S4・SF3）。
 * 主な基準通貨の購入済みが無い時の「購入済み記録はまだありません」を、別の通貨に購入済みがある時だけ言い換えるのに使う。
 * 記録の基準通貨が1種類（今の利用者はすべて円）なら `others` は空で、常に false
 */
export function otherHomeHasPurchased(others: readonly HomeCurrencyTotals[]): boolean {
  return others.some((o) => o.totals.purchasedCount > 0);
}

/** 指定の基準通貨（正規化して比べる）の記録だけ */
export function rowsInHomeCurrency<R extends { home_currency?: unknown }>(rows: readonly R[], home: CurrencyCode): R[] {
  return rows.filter((r) => normalizeHomeCurrency(r.home_currency) === home);
}

/** 全旅行の横断の集計（分析の期間・カレンダーの月）の基準通貨と合計 */
export type CrossTripHomeTotals = {
  /** 主な基準通貨（`pickPrimaryHomeCurrency`） */
  primary: CurrencyCode;
  /** 主な基準通貨の最小単位（小数の通貨だけ。0桁は undefined＝今の円の足し算） */
  units: MinorUnits | undefined;
  /** 主な基準通貨の記録だけの合計（`budgetTotalsForHome`。記録がすべて円なら今の `sumBudgetTotals(rows)` と同じ） */
  totals: BudgetTotals;
  /** 主な基準通貨以外の通貨ごとの合計（`homeTotalsByCurrency`。記録の基準通貨が1種類なら空） */
  others: HomeCurrencyTotals[];
};

/**
 * 全旅行の横断の集計の基準通貨と合計（GX-06 S4・S5。分析・カレンダーの画面から使う）。
 * `rows` は対象の期間（分析の期間・カレンダーの表示月）に入る記録（候補＋購入済み）。
 * `fallback` は記録が無い時だけ使う使用中の旅行の基準通貨（旅行が無ければ undefined＝'JPY'）
 */
export function crossTripHomeTotals<R extends BudgetInputRow & { home_currency?: unknown; created_at?: string | null }>(
  rows: readonly R[],
  fallback: unknown,
): CrossTripHomeTotals {
  const primary = pickPrimaryHomeCurrency(rows, fallback);
  return {
    primary,
    units: budgetUnitsForHome(primary),
    totals: budgetTotalsForHome(rowsInHomeCurrency(rows, primary), primary),
    others: homeTotalsByCurrency(rows, primary),
  };
}

/**
 * 同じ旅行の記録の組（カレンダーの日の詳細）の基準通貨と合計。旅行ごとの組なので基準通貨は1つ
 * （旅行が無い・見つからない記録は 'JPY'）。円の組は今の `sumBudgetTotals(rows)` と同じ値
 */
export function tripGroupHomeTotals(
  rows: readonly (BudgetInputRow & { home_currency?: unknown })[],
): { home: CurrencyCode; totals: BudgetTotals } {
  const home = normalizeHomeCurrency(rows[0]?.home_currency);
  return { home, totals: budgetTotalsForHome(rows, home) };
}

/** 分析の旅行別の1行 */
export type TripPurchasedRow<C> = {
  tripId: number;
  name: string;
  /** 旅行の現地通貨（国旗に使う） */
  currency: C;
  /** 旅行の基準通貨（合計の桁と表示） */
  home: CurrencyCode;
  /** 購入済みの合計（旅行の基準通貨。`budgetTotalsForHome`） */
  purchased: number;
  /** 購入済みの件数 */
  count: number;
};

/**
 * 分析の旅行別の購入済み合計（GX-06 S4・S5）。`rows` は期間内の記録（候補・旅行なしを含んでよい。ここで購入済みかつ
 * 旅行が見つかる記録だけを使う）。
 * - 合計はその旅行の基準通貨で出す（`budgetTotalsForHome`：円など0桁は今の「1件ずつ円へ丸めてから足す」、小数は最小単位）
 * - 並び：主な基準通貨の旅行 → 他の基準通貨は通貨ごとにまとめて `homeTotalsByCurrency(rows, primary)` と同じ順
 *   （件数の多い順・同数は通貨コード順）→ 同じ通貨の中は金額の多い順。sort は安定なので同額は記録に最初に出た旅行が先
 * - 旅行の基準通貨がすべて同じ（今の利用者はすべて円）なら、今の「金額の多い順（安定）」と同じ並び
 */
export function tripPurchasedSummary<C, T extends { name: string; base_currency: C; target_currency: unknown }>(
  rows: readonly (BudgetInputRow & { trip_id: number | null; home_currency?: unknown })[],
  trips: ReadonlyMap<number, T>,
  primary: CurrencyCode,
): TripPurchasedRow<C>[] {
  const map = new Map<number, { trip: T; home: CurrencyCode; rows: BudgetInputRow[] }>();
  for (const row of rows) {
    if (row.trip_id === null || row.is_purchased !== 1) continue;
    const trip = trips.get(row.trip_id);
    if (!trip) continue;
    let group = map.get(row.trip_id);
    if (!group) {
      group = { trip, home: tripHomeCurrency(trip), rows: [] };
      map.set(row.trip_id, group);
    }
    group.rows.push(row);
  }
  const order = homeTotalsByCurrency(rows, primary).map((x) => x.currency);
  const rank = (home: CurrencyCode) => (home === primary ? 0 : order.includes(home) ? order.indexOf(home) + 1 : order.length + 1);
  return Array.from(map, ([tripId, g]) => ({
    tripId,
    name: g.trip.name,
    currency: g.trip.base_currency,
    home: g.home,
    purchased: budgetTotalsForHome(g.rows, g.home).purchasedTotalJpy,
    count: g.rows.length,
  })).sort(
    (a, b) =>
      rank(a.home) - rank(b.home) ||
      (a.home < b.home ? -1 : a.home > b.home ? 1 : 0) ||
      b.purchased - a.purchased,
  );
}
