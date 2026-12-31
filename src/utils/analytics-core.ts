/**
 * 分析画面（`analytics.tsx`）の集計・グラフ表示用の純粋関数。
 *
 * **react-native・nativeモジュール・`@/`エイリアス・相対の値importを一切持たない自己完結モジュール。**
 * `node --test`から直接importして検証できる状態を保つ（`history-date-core.ts`・`categories.ts`と同じ規律）。
 *
 * ■ 集計の意味は従来の`analytics.tsx`内のuseMemoと同じ（2026-10-20・分析画面再設計で移しただけ）。
 *   2026-10-25に金額の丸め方だけを下のとおり変更した（期間・購入済みの絞り込みは不変）
 *   - 期間の判定は呼び出し側から`isInPeriod`（＝`matchesPeriod(dateKey, ...)`）を受け取る
 *   - 保存件数・候補合計は期間内の全件、購入済み合計・棒グラフ・カテゴリー別は**期間内の購入済みだけ**
 *   - 金額は**1件ずつ円へ丸めてから足す**（`toRecordJpy`。外貨記録の`jpy_amount`は小数を持ち得る）。
 *     履歴・旅行管理・残り予算（`budget-core.ts`の`sumBudgetTotals`・SQL `SUM(ROUND(jpy_amount))`）と同じ規則で、
 *     一覧に並ぶ各記録の円額（`formatJpy`＝`Math.round`）を足した値と合計が一致する。
 *     2026-10-25までは生値を足してから表示時に丸めていたため、$9.99と$1.99（1 USD = ¥163）の
 *     購入済み2件が、履歴では¥1,628＋¥324＝¥1,952、分析・カレンダーでは1,952.74→¥1,953と1円ずれていた
 *   旧実装は棒1本ごとに全件を走査し（月表示で31×件数）、そのたびに日付キーを作り直していた。
 *   ここでは日付キーを呼び出し側で1回だけ作り、1回の走査で合計・棒・カテゴリー入力をまとめて出す。
 *
 * ■ 「購入済み合計＝棒グラフの合計＝カテゴリー別の合計」が常に成り立つ
 *   3つとも同じ走査の同じ条件（期間内かつ購入済み）で足しているため。テストで固定している。
 */

/** 1件の記録（`HistoryRow`から分析に要る列だけを取り出したもの） */
export interface SpendEntry {
  /** `rowToDateKey(row)`の結果（`YYYY-MM-DD`） */
  dateKey: string;
  isPurchased: boolean;
  /** 円換算済み金額（`HistoryRow.jpy_amount`） */
  jpyAmount: number;
  /** `HistoryRow.category`の生値（未設定・未知の値の扱いは`aggregateByCategory`に任せる） */
  category: string | null;
  /**
   * 記録の基準通貨（`HistoryRow.home_currency`を呼び出し側で正規化した値。GX-06 S4・S5）。
   * 未指定は'JPY'として扱う。`summarizePeriodSpending`の`options.homeCurrency`を渡した時だけ使う
   */
  homeCurrency?: string;
}

/**
 * 基準通貨の最小単位への変換（`budget-core.ts`の`MinorUnits`と同じ形。このモジュールは値も型もimportしないので写しを持つ）。
 * 呼び出し側が`home-currency-core.ts`の`budgetUnitsForHome`（`money-core`の`toMinorUnits`・`fromMinorUnits`）を注入する（S8）
 */
export interface SpendMinorUnits {
  /** 1件の額を最小単位の整数へ（USD 12.345 → 1235）。有限でない値は0 */
  toMinor: (amount: number) => number;
  /** 最小単位の整数を額へ（1235 → 12.35） */
  fromMinor: (minor: number) => number;
}

/** `summarizePeriodSpending`の追加の指定（GX-06 S4・S5）。省略時は今の集計と同じ */
export interface SpendSummaryOptions {
  /**
   * 集計する記録の基準通貨（主な基準通貨）。指定した時は、`entry.homeCurrency ?? 'JPY'`がこれと違う記録を
   * **数えない**（件数・合計・棒・カテゴリー別のどれにも入れない。違う通貨の額を足さない）
   */
  homeCurrency?: string;
  /**
   * 小数の基準通貨の最小単位。指定した時は1件ずつ`toMinor`で整数にして足し、最後に`fromMinor`で額へ戻す
   * （0.1+0.2 等の浮動小数の誤差を持ち込まない）。0桁の基準通貨（円等）では指定しない＝今の`toRecordJpy`の足し算
   */
  units?: SpendMinorUnits;
}

/** カテゴリーの id（`config/categories.ts`。このモジュールは値も型も import 文を持たないので、型は式で引く） */
type PartCategoryId = import('../config/categories').CategoryId;

/** 棒の内訳の並び（下から）。**`config/categories.ts` の `CATEGORIES` の定義順の写し**（一致は`analytics-core.test.mjs`で固定） */
const PART_ORDER: readonly PartCategoryId[] = ['food', 'souvenir', 'clothing', 'transport', 'entertainment', 'other'];

/** 棒1本の中の、カテゴリー1つ分。未分類（未設定・未知の値）は`null` */
export interface SpendBucketPart {
  id: PartCategoryId | null;
  amount: number;
}

/** 棒グラフ1本 */
export interface SpendBucket {
  /** 年表示は`m1`〜`m12`、月表示は`d1`〜`d31` */
  key: string;
  /** 年表示は月（1〜12）、月表示は日（1〜31） */
  index: number;
  /** その期間の購入済み合計（円。1件ずつ丸めた円額の合計＝`toRecordJpy`） */
  amount: number;
  /**
   * `amount`のカテゴリー別の内訳（足すと`amount`。小数の基準通貨は最小単位の整数にして足すと一致する）。
   * 0のカテゴリーは入れない。並びは`CATEGORIES`の定義順で、未分類は最後
   */
  parts: SpendBucketPart[];
  /** 月表示のみ：曜日（0=日〜6=土） */
  weekday?: number;
}

export type SpendChartKind = 'year' | 'month' | 'none';

export interface PeriodSpendSummary {
  /** 期間内の購入済み合計（円。1件ずつ丸めた円額の合計＝`toRecordJpy`） */
  purchasedTotal: number;
  /** 期間内の候補合計（円。1件ずつ丸めた円額の合計＝`toRecordJpy`） */
  candidateTotal: number;
  /** 期間内の保存件数（候補＋購入済み） */
  totalCount: number;
  /** 期間内の購入済み件数 */
  purchasedCount: number;
  /** 棒グラフ。`chartKind === 'none'`（今日表示）は空配列 */
  buckets: SpendBucket[];
  /** カテゴリー別集計（`aggregateByCategory`）へそのまま渡す入力。期間内の購入済みだけ（金額は`toRecordJpy`済み） */
  categoryInputs: { category: string | null; jpyAmount: number }[];
  /**
   * `options.units`を渡した時だけ付く（渡さない時はキー自体が無い＝今の結果と同じ形）。
   * 値は`true`で、**`categoryInputs`の`jpyAmount`が最小単位の整数である**ことを示す。整数のまま`aggregateByCategory`へ
   * 渡せば、カテゴリー別の合計も整数の足し算で正確になる（並び・構成比は正の定数倍で変わらない）。
   * 表示の前に各行の`total`を`categoryTotalsFromMinor`で額へ戻すこと
   */
  categoryInputsInMinorUnits?: true;
}

/**
 * 1件の記録の円額（画面の一覧・詳細に出る円額。`formatJpy`と同じ`Math.round`）。有限でない値は0。
 * **`budget-core.ts`の`toRecordJpy`と同じ規則の写し**（このモジュールは自己完結のため値importしない。
 * 一致は`analytics-core.test.mjs`で固定）。
 */
export function toRecordJpy(jpyAmount: number): number {
  return Number.isFinite(jpyAmount) ? Math.round(jpyAmount) : 0;
}

function partRank(id: PartCategoryId | null): number {
  return id === null ? PART_ORDER.length : PART_ORDER.indexOf(id);
}

/** 棒の額と内訳を同じ`amount`で同時に足す（2つが食い違わないようにする） */
function addToBucket(bucket: SpendBucket, category: string | null, amount: number): void {
  const id = PART_ORDER.find((known) => known === category) ?? null;
  bucket.amount += amount;
  const part = bucket.parts.find((p) => p.id === id);
  if (part) part.amount += amount;
  else bucket.parts.push({ id, amount });
}

/** `month`は1〜12 */
function daysInMonthOf(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * 期間内の記録を1回の走査で集計する。
 * `chartYear`／`chartMonth`は棒グラフの対象（年表示は`chartMonth`を使わない）。
 */
export function summarizePeriodSpending(
  entries: readonly SpendEntry[],
  isInPeriod: (dateKey: string) => boolean,
  chartKind: SpendChartKind,
  chartYear: number,
  chartMonth: number,
  options?: SpendSummaryOptions,
): PeriodSpendSummary {
  const homeCurrency = options?.homeCurrency;
  const units = options?.units;
  // 最小単位で足す時は、棒・合計・カテゴリー入力をすべて最小単位の整数で持ち、最後に1回だけ額へ戻す
  const toAmount = units ? (value: number) => units.toMinor(value) : toRecordJpy;

  let buckets: SpendBucket[] = [];
  if (chartKind === 'year') {
    buckets = Array.from({ length: 12 }, (_, i) => ({ key: `m${i + 1}`, index: i + 1, amount: 0, parts: [] }));
  } else if (chartKind === 'month') {
    const days = daysInMonthOf(chartYear, chartMonth);
    buckets = Array.from({ length: days }, (_, i) => ({
      key: `d${i + 1}`,
      index: i + 1,
      amount: 0,
      parts: [],
      weekday: new Date(chartYear, chartMonth - 1, i + 1).getDay(),
    }));
  }

  let purchasedTotal = 0;
  let candidateTotal = 0;
  let totalCount = 0;
  let purchasedCount = 0;
  const categoryInputs: { category: string | null; jpyAmount: number }[] = [];

  for (const entry of entries) {
    if (!isInPeriod(entry.dateKey)) continue;
    if (homeCurrency !== undefined && (entry.homeCurrency ?? 'JPY') !== homeCurrency) continue;
    totalCount++;
    // 合計・棒・カテゴリー別のすべてで同じ丸め済みの円額（`units`がある時は最小単位の整数）を使う（3つの合計が常に一致する）
    const amount = toAmount(entry.jpyAmount);
    if (!entry.isPurchased) {
      candidateTotal += amount;
      continue;
    }
    purchasedTotal += amount;
    purchasedCount++;
    categoryInputs.push({ category: entry.category, jpyAmount: amount });

    if (chartKind === 'none') continue;
    const [y, m, d] = entry.dateKey.split('-').map(Number);
    if (y !== chartYear) continue;
    if (chartKind === 'year') {
      const bucket = buckets[m - 1];
      if (bucket) addToBucket(bucket, entry.category, amount);
    } else if (m === chartMonth) {
      const bucket = buckets[d - 1];
      if (bucket) addToBucket(bucket, entry.category, amount);
    }
  }
  for (const bucket of buckets) {
    bucket.parts = bucket.parts.filter((p) => p.amount !== 0).sort((a, b) => partRank(a.id) - partRank(b.id));
  }

  if (!units) return { purchasedTotal, candidateTotal, totalCount, purchasedCount, buckets, categoryInputs };
  return {
    purchasedTotal: units.fromMinor(purchasedTotal),
    candidateTotal: units.fromMinor(candidateTotal),
    totalCount,
    purchasedCount,
    buckets: buckets.map((b) => ({
      ...b,
      amount: units.fromMinor(b.amount),
      parts: b.parts.map((p) => ({ id: p.id, amount: units.fromMinor(p.amount) })),
    })),
    categoryInputs,
    categoryInputsInMinorUnits: true,
  };
}

/**
 * カテゴリー別の行（`aggregateByCategory`の結果）の`total`を額へ戻す（GX-06 S4）。
 * `summary.categoryInputsInMinorUnits`が無ければ（今の円の集計）**同じ配列をそのまま返す**。
 * ある時は最小単位の整数で集計した`total`を`fromMinor`で戻す（`share`・並びは最小単位のままで正しい）
 */
export function categoryTotalsFromMinor<T extends { total: number }>(
  rows: T[],
  summary: Pick<PeriodSpendSummary, 'categoryInputsInMinorUnits'>,
  units: SpendMinorUnits | undefined,
): T[] {
  if (!summary.categoryInputsInMinorUnits || !units) return rows;
  return rows.map((r) => ({ ...r, total: units.fromMinor(r.total) }));
}

/** 金額が最も大きい棒（同額は先に来た方）。全て0以下ならnull */
export function findPeakBucket(buckets: readonly SpendBucket[]): SpendBucket | null {
  let peak: SpendBucket | null = null;
  for (const bucket of buckets) {
    if (bucket.amount > 0 && (peak === null || bucket.amount > peak.amount)) peak = bucket;
  }
  return peak;
}

/**
 * 縦軸の上端に使う「きりのいい金額」。`max`以上で、1・1.5・2・3・4・5・6・8×10^nのうち最小のもの
 * （刻みを細かくして、いちばん高い棒の上に大きな空きができないようにする）。
 * 2.5は使わない：半分の目盛りが1.25×10^nになり、短い表記（「¥1.3万」等）で不正確になるため。
 * 例：4,719→5,000／12,760→15,000／21,000→30,000／32,400→40,000／84,320→100,000。0以下・非数は0。
 */
export function niceAxisMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 0;
  const exponent = Math.floor(Math.log10(max));
  const base = 10 ** exponent;
  for (const step of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) {
    const candidate = step * base;
    // 浮動小数の誤差（例：0.1+0.2）で1段上へ飛ばないよう、ごく小さい許容差で比べる
    if (candidate >= max - base * 1e-9) return candidate;
  }
  return 10 * base;
}

/**
 * 縦棒の高さ（px）。0円は0（描かない）。0円より大きければ`minPx`以上にして、
 * 大きい金額と混在しても「記録がある」ことが見えるようにする。
 */
export function barHeightPx(amount: number, axisMax: number, chartHeight: number, minPx = 4): number {
  if (!(amount > 0) || !(axisMax > 0)) return 0;
  const raw = Math.round((amount / axisMax) * chartHeight);
  return Math.min(chartHeight, Math.max(minPx, raw));
}

/**
 * 積み上げの棒1本の中の高さの配り方（px の整数）。返す`segments`は`parts`と同じ順（下から）で、
 * 高さの合計＋`gap`×（本数−1）が`barHeight`に一致する（棒全体の高さは`barHeightPx`のまま）。
 * - 部分の間に1pxの隙間を置く。隙間を引くと各部分に1pxずつ残らない時は、隙間を省く
 * - 金額のある部分は最低1px。棒が部分の数より低い時は、金額の大きい順に入る分だけ描く
 */
export function splitBarHeight<T extends { amount: number }>(
  parts: readonly T[],
  barHeight: number,
): { gap: number; segments: (T & { height: number })[] } {
  const shown = parts.filter((p) => p.amount > 0);
  if (!(barHeight > 0) || shown.length === 0) return { gap: 0, segments: [] };
  const gap = shown.length > 1 && barHeight >= shown.length * 2 - 1 ? 1 : 0;
  const available = barHeight - gap * (shown.length - 1);
  const total = shown.reduce((sum, p) => sum + p.amount, 0);
  const exact = shown.map((p) => (p.amount / total) * available);
  const heights = exact.map((e) => Math.floor(e));
  const byRemainder = exact.map((_, i) => i).sort((a, b) => exact[b] - heights[b] - (exact[a] - heights[a]) || a - b);
  for (let i = 0, rest = available - heights.reduce((sum, h) => sum + h, 0); i < rest; i++) heights[byRemainder[i]] += 1;
  // 0pxに丸まった部分へ、金額の大きい順に、いちばん高い部分から1pxずつ移す
  const zeros = heights
    .map((_, i) => i)
    .filter((i) => heights[i] === 0)
    .sort((a, b) => shown[b].amount - shown[a].amount || a - b);
  for (const zero of zeros) {
    const tallest = heights.indexOf(Math.max(...heights));
    if (heights[tallest] <= 1) break;
    heights[tallest] -= 1;
    heights[zero] = 1;
  }
  return { gap, segments: shown.map((p, i) => ({ ...p, height: heights[i] })).filter((s) => s.height > 0) };
}

function withThousandsSeparator(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 1桁小数まで。末尾の`.0`は付けない（2.5→"2.5"、12→"12"） */
function trimOneDecimal(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

type YenUnit = 'yen' | 'man' | 'oku';

function formatYenIn(amount: number, unit: YenUnit): string {
  if (!Number.isFinite(amount) || amount <= 0) return '¥0';
  if (unit === 'oku') return `¥${trimOneDecimal(amount / 100_000_000)}億`;
  if (unit === 'man') return `¥${trimOneDecimal(amount / 10_000)}万`;
  // 1円未満の端数は通常出ないが、10円未満の端数（例 ¥1.5）は整数に丸めずに出す
  if (!Number.isInteger(amount) && amount < 10) return `¥${trimOneDecimal(amount)}`;
  return `¥${withThousandsSeparator(Math.round(amount))}`;
}

/**
 * 短い円表記。1万未満はそのまま（¥5,000）、1万以上は「万」、1億以上は「億」。
 * 例：0→"¥0"、2500→"¥2,500"、20000→"¥2万"、25000→"¥2.5万"、150000000→"¥1.5億"
 */
export function formatCompactYen(amount: number): string {
  return formatYenIn(amount, amount >= 100_000_000 ? 'oku' : amount >= 10_000 ? 'man' : 'yen');
}

/** 縦軸の目盛りを桁区切りの円で出す上限（上端がこれ未満なら「¥40,000」、以上なら「¥15万」） */
const AXIS_FULL_YEN_LIMIT = 100_000;

/**
 * 縦軸の円の短縮の単位（GX-08）。単位の文字は表示言語の辞書から注入する（このモジュールは辞書を import しない）。
 * - `myriad`：4桁ごとの単位（small＝1万・medium＝1億）。ja「万・億」・ko「만・억」・zh-Hans「万・亿」・zh-Hant「萬・億」
 * - `thousands`：3桁ごとの単位（small＝1千・medium＝100万）。en「K・M」
 */
export type AxisUnits = { system: 'myriad' | 'thousands'; small: string; medium: string };

/** 省略時の単位（今の日本語の表示。ja の目盛りはこれと1文字も変わらない） */
export const JA_AXIS_UNITS: AxisUnits = { system: 'myriad', small: '万', medium: '億' };

/** 表示言語の単位の体系。漢字圏（ja・ko・zh-Hans・zh-Hant）は4桁ごと、それ以外（en・th・es・fr・de・pt・id・vi・it）は3桁ごと */
export function axisUnitSystemOf(language: string): AxisUnits['system'] {
  return language === 'ja' || language === 'ko' || language === 'zh-Hans' || language === 'zh-Hant' ? 'myriad' : 'thousands';
}

/**
 * 縦軸の数の部分（`¥`・単位を除いた `en-US` 形式の `1,234.5`）を地域の桁区切り・小数点へ写す関数（GX-18 G3・設計書 §4-5）。
 * このファイルは値の import を持たない規律なので、写す関数は呼ぶ側（`format.ts`）が渡す。省略時は恒等（今の出力と1文字も変わらない）
 */
export type AxisNumberMapper = (numberText: string) => string;
const identityNumber: AxisNumberMapper = (numberText) => numberText;

/**
 * 縦軸の目盛り1つ分の表記。`formatYenIn`と違い、短縮した数字にも桁区切りを付け（「¥8,000万」）、
 * 1円未満の端数は有効数字3桁まで出す（`niceAxisMax`の刻みの半分は有効数字2桁以内なので丸めにならない）。
 */
function formatAxisValue(amount: number, unit: YenUnit, units: AxisUnits, mapNumber: AxisNumberMapper): string {
  if (!Number.isFinite(amount) || amount <= 0) return '¥0';
  if (unit === 'oku' || unit === 'man') {
    const step = units.system === 'myriad' ? 10_000 : 1_000;
    const scaled = amount / (unit === 'oku' ? step * step : step);
    const rounded = Math.round(scaled * 10) / 10;
    const [int, frac] = String(rounded).split('.');
    return `¥${mapNumber(`${withThousandsSeparator(Number(int))}${frac ? `.${frac}` : ''}`)}${unit === 'oku' ? units.medium : units.small}`;
  }
  if (amount < 10 && !Number.isInteger(amount)) return `¥${mapNumber(String(Number(amount.toPrecision(3))))}`;
  return `¥${mapNumber(withThousandsSeparator(Math.round(amount)))}`;
}

/**
 * 縦軸の目盛り（上端・半分・0）の表記。**同じ軸の3つは同じ単位にそろえる**
 * （「¥4万」と「¥20,000」のように万表記と桁区切りが混ざらないようにする）。
 * - 上端が10万円未満：桁区切りの円（読み取り欄の金額「¥33,120」と同じ書き方）。例：40,000→"¥40,000"/"¥20,000"/"¥0"
 * - 上端が10万円以上：「万」。例：150,000→"¥15万"/"¥7.5万"/"¥0"、1,000,000→"¥100万"/"¥50万"/"¥0"
 * - 半分が1億円以上：「億」。例：300,000,000→"¥3億"/"¥1.5億"/"¥0"
 * `niceAxisMax`の刻みなら、上端・半分とも丸めずに正確な値を表せる。上端が0（棒がない）なら3つとも"¥0"。
 *
 * `units`（GX-08）：省略時は今の日本語（`JA_AXIS_UNITS`）。`thousands`（en）は同じ規則を3桁ごとにしたもの：
 * 上端が10万円未満は桁区切りの円、以上は「K」、半分が100万円以上は「M」。例：150,000→"¥150K"/"¥75K"/"¥0"、
 * 2,000,000→"¥2M"/"¥1M"/"¥0"（半分が1以上なので小数は1桁で足りる）
 */
export function formatAxisLabels(
  axisMax: number,
  units: AxisUnits = JA_AXIS_UNITS,
  mapNumber: AxisNumberMapper = identityNumber,
): { top: string; half: string; zero: string } {
  const top = Number.isFinite(axisMax) && axisMax > 0 ? axisMax : 0;
  const half = top / 2;
  const step = units.system === 'myriad' ? 10_000 : 1_000;
  const unit: YenUnit = half >= step * step ? 'oku' : top >= AXIS_FULL_YEN_LIMIT ? 'man' : 'yen';
  return { top: formatAxisValue(top, unit, units, mapNumber), half: formatAxisValue(half, unit, units, mapNumber), zero: '¥0' };
}

/**
 * 構成比の表示用の整数%。最大剰余法で丸め、合計がちょうど100になるようにする
 * （四捨五入だけだと33+33+33=99%のように合計がずれて見えるため）。
 * 剰余が同じ場合は配列の前（＝金額の大きい側。呼び出し側で降順に並べてある）を優先する。
 * 合計が0以下なら全て0。負・非数の金額は0として扱う。
 */
export function toDisplayPercents(amounts: readonly number[]): number[] {
  const values = amounts.map((a) => (Number.isFinite(a) && a > 0 ? a : 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return values.map(() => 0);

  const exact = values.map((v) => (v / total) * 100);
  const floors = exact.map((e) => Math.floor(e));
  let remaining = 100 - floors.reduce((sum, f) => sum + f, 0);

  const order = exact
    .map((e, i) => ({ i, remainder: e - floors[i] }))
    .sort((a, b) => (b.remainder !== a.remainder ? b.remainder - a.remainder : a.i - b.i));
  for (const { i } of order) {
    if (remaining <= 0) break;
    floors[i] += 1;
    remaining -= 1;
  }
  return floors;
}

/**
 * 構成比のラベル。0%に丸まっても金額があれば「<1%」、他に金額のある行があるのに
 * 100%に丸まった場合は「>99%」にして、「0円ではないのに0%」「他もあるのに100%」と見えないようにする。
 */
export function buildShareLabels(amounts: readonly number[]): string[] {
  const percents = toDisplayPercents(amounts);
  const positiveCount = amounts.filter((a) => Number.isFinite(a) && a > 0).length;
  return percents.map((pct, i) => {
    const amount = amounts[i];
    const hasAmount = Number.isFinite(amount) && amount > 0;
    if (hasAmount && pct === 0) return '<1%';
    if (pct === 100 && positiveCount > 1) return '>99%';
    return `${pct}%`;
  });
}

/**
 * 期間内の記録だけを残す（GX-06 S5）。`entries[i]` は `rows[i]` から作った記録（`dateKey` を作り直さないため）。
 * 分析の主な基準通貨・旅行別・他の通貨の合計は、まとめと同じ期間の判定（`isInPeriod`）で絞ったこの行から出す
 */
export function rowsInPeriod<T>(
  rows: readonly T[],
  entries: readonly { dateKey: string }[],
  isInPeriod: (dateKey: string) => boolean,
): T[] {
  return rows.filter((_, i) => entries[i] !== undefined && isInPeriod(entries[i].dateKey));
}
