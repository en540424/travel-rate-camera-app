/**
 * `utils/analytics-core.ts`の検証（`node --test src/utils/analytics-core.test.mjs`）。
 *
 * 最重要の観点は2つ。
 *   (1) 分析画面の数字（購入済み合計・候補合計・件数・棒グラフ・カテゴリー別）が、2026-10-20の
 *       再設計前に`analytics.tsx`内で計算していた値と同じ絞り込み（期間・購入済み）になること（下の`legacy*`が旧実装の写し）。
 *       **2026-10-25に金額の丸めだけ変更**：旧実装は生値を足していたが、履歴・旅行管理と同じ「1件ずつ円へ丸めてから足す」へ。
 *       整数円だけの記録では旧実装と1円も変わらない（下でそれも固定）。外貨の小数の円換算を含む場合は、
 *       旧実装の写しを1件ずつ丸めた値と比べる
 *   (2) 同じ期間の「購入済み合計＝棒グラフの合計＝カテゴリー別の合計」が常に成り立つこと
 * 画面間（履歴・旅行管理・カレンダー・分析）の合計一致は`record-jpy-total.test.mjs`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { aggregateByCategory, CATEGORIES } from '../config/categories.ts';
import { ja } from '../i18n/dict/ja.ts';
import {
  barHeightPx,
  buildShareLabels,
  findPeakBucket,
  formatAxisLabels,
  formatCompactYen,
  niceAxisMax,
  splitBarHeight,
  summarizePeriodSpending,
  toDisplayPercents,
  toRecordJpy,
} from './analytics-core.ts';
import { matchesPeriod, rowToDateKey } from './history-date-core.ts';

// ─── fixture ───────────────────────────────────────────────────
// 日付は`entry_date`で与える（`created_at`だけだと端末TZで日付がずれ、テストが環境依存になるため）

function row(entryDate, isPurchased, jpyAmount, category = null) {
  return {
    entry_date: entryDate,
    created_at: '2000-01-01 00:00:00',
    is_purchased: isPurchased ? 1 : 0,
    jpy_amount: jpyAmount,
    category,
  };
}

function toEntries(rows) {
  return rows.map((r) => ({
    dateKey: rowToDateKey(r),
    isPurchased: r.is_purchased === 1,
    jpyAmount: r.jpy_amount,
    category: r.category,
  }));
}

/** analytics.tsxと同じ組み立て（期間判定は`matchesPeriod`、棒は今日表示なら無し） */
function summarize(rows, period, year, month, todayKey) {
  return summarizePeriodSpending(
    toEntries(rows),
    (key) => matchesPeriod(key, period, year, month, todayKey),
    period === 'today' ? 'none' : period,
    year,
    month,
  );
}

const sum = (values) => values.reduce((s, v) => s + v, 0);

const ROWS = [
  row('2026-09-01', true, 1200, 'food'),
  row('2026-09-01', false, 3000, 'souvenir'),
  row('2026-09-14', true, 4719, 'clothing'),
  row('2026-09-14', true, 38.5 * 155.3, 'food'), // 外貨：小数の円換算（5979.05 → 1件の円額は¥5,979）
  row('2026-09-14', true, 900, null), // 未分類
  row('2026-09-30', true, 1650, 'transport'),
  row('2026-08-31', true, 9999, 'food'), // 前月
  row('2026-10-01', true, 7777, 'food'), // 翌月
  row('2025-09-14', true, 5555, 'food'), // 前年
  row('2026-02-10', false, 800, 'other'),
  row('2026-12-31', true, 2400, 'entertainment'),
];

// ─── (1) 旧実装と同じ値 ───────────────────────────────────────

/** 2026-10-20以前の`analytics.tsx`の`periodStats`をそのまま写したもの */
function legacyPeriodStats(history, period, anchorYear, anchorMonth, todayKey) {
  let purchasedTotal = 0, candidateTotal = 0, totalCount = 0, purchasedCount = 0;
  for (const r of history) {
    if (!matchesPeriod(rowToDateKey(r), period, anchorYear, anchorMonth, todayKey)) continue;
    totalCount++;
    if (r.is_purchased === 1) { purchasedTotal += r.jpy_amount; purchasedCount++; }
    else { candidateTotal += r.jpy_amount; }
  }
  return { purchasedTotal, candidateTotal, totalCount, purchasedCount };
}

/** 同`chartData`（棒1本ごとに全件を走査していた旧実装） */
function legacyChartAmounts(history, period, anchorYear, anchorMonth) {
  if (period === 'year') {
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
      let amount = 0;
      for (const r of history) {
        const [ry, rm] = rowToDateKey(r).split('-').map(Number);
        if (ry === anchorYear && rm === m && r.is_purchased === 1) amount += r.jpy_amount;
      }
      return amount;
    });
  }
  if (period === 'month') {
    const days = new Date(anchorYear, anchorMonth, 0).getDate();
    return Array.from({ length: days }, (_, i) => i + 1).map((day) => {
      let amount = 0;
      for (const r of history) {
        const [ry, rm, rd] = rowToDateKey(r).split('-').map(Number);
        if (ry === anchorYear && rm === anchorMonth && rd === day && r.is_purchased === 1) amount += r.jpy_amount;
      }
      return amount;
    });
  }
  return [];
}

/** 同`categorySummary`の入力 */
function legacyCategoryInputs(history, period, anchorYear, anchorMonth, todayKey) {
  return history
    .filter((r) => r.is_purchased === 1 && matchesPeriod(rowToDateKey(r), period, anchorYear, anchorMonth, todayKey))
    .map((r) => ({ category: r.category, jpyAmount: r.jpy_amount }));
}

const CASES = [
  ['month', 2026, 9, '2026-09-14'],
  ['month', 2026, 8, '2026-09-14'],
  ['month', 2026, 2, '2026-09-14'],
  ['year', 2026, 9, '2026-09-14'],
  ['year', 2025, 9, '2026-09-14'],
  ['today', 2026, 9, '2026-09-14'],
  ['today', 2026, 9, '2026-09-15'],
];

/** 旧実装の写しへ渡す前に、各記録の円額を1件ずつ丸める（2026-10-25の丸め規則。絞り込みは旧実装のまま比べる） */
const roundedRows = (rows) => rows.map((r) => ({ ...r, jpy_amount: toRecordJpy(r.jpy_amount) }));

/** 整数円だけの記録（外貨の小数を含まない）。旧実装の生値の合計と1円も変わらないことを確かめる */
const INTEGER_ROWS = ROWS.filter((r) => Number.isInteger(r.jpy_amount));

function assertSameAsLegacy(s, legacyRows, period, year, month, todayKey) {
  const legacy = legacyPeriodStats(legacyRows, period, year, month, todayKey);
  equal(s.purchasedTotal, legacy.purchasedTotal);
  equal(s.candidateTotal, legacy.candidateTotal);
  equal(s.totalCount, legacy.totalCount);
  equal(s.purchasedCount, legacy.purchasedCount);
  deepEqual(s.buckets.map((b) => b.amount), legacyChartAmounts(legacyRows, period, year, month));
  deepEqual(
    aggregateByCategory(s.categoryInputs),
    aggregateByCategory(legacyCategoryInputs(legacyRows, period, year, month, todayKey)),
  );
}

for (const [period, year, month, todayKey] of CASES) {
  test(`summarizePeriodSpending: 旧実装と同じ絞り込み・1件ずつ丸めた円額の合計（${period} ${year}-${month} today=${todayKey}）`, () => {
    assertSameAsLegacy(summarize(ROWS, period, year, month, todayKey), roundedRows(ROWS), period, year, month, todayKey);
  });

  test(`summarizePeriodSpending: 整数円だけなら旧実装と1円も変わらない（${period} ${year}-${month} today=${todayKey}）`, () => {
    assertSameAsLegacy(summarize(INTEGER_ROWS, period, year, month, todayKey), INTEGER_ROWS, period, year, month, todayKey);
  });
}

// ─── (2) 合計の一致・期間変更 ─────────────────────────────────

for (const [period, year, month, todayKey] of CASES) {
  test(`合計一致：購入済み合計＝棒の合計＝カテゴリー別の合計（${period} ${year}-${month}）`, () => {
    const s = summarize(ROWS, period, year, month, todayKey);
    const categoryTotal = sum(aggregateByCategory(s.categoryInputs).map((c) => c.total));
    // どれも1件ずつ丸めた整数円の合計なので、誤差なしで一致する
    ok(Number.isInteger(s.purchasedTotal));
    equal(categoryTotal, s.purchasedTotal);
    if (period !== 'today') equal(sum(s.buckets.map((b) => b.amount)), s.purchasedTotal);
    const categoryCount = sum(aggregateByCategory(s.categoryInputs).map((c) => c.count));
    equal(categoryCount, s.purchasedCount);
  });
}

test('期間変更：2026年9月→8月→2026年→今日で、それぞれの期間の記録だけが数えられる', () => {
  const sep = summarize(ROWS, 'month', 2026, 9, '2026-09-14');
  equal(sep.purchasedTotal, 1200 + 4719 + 5979 + 900 + 1650);
  equal(sep.candidateTotal, 3000);
  equal(sep.totalCount, 6);
  equal(sep.purchasedCount, 5);

  const aug = summarize(ROWS, 'month', 2026, 8, '2026-09-14');
  equal(aug.purchasedTotal, 9999);
  equal(aug.buckets.length, 31);
  equal(aug.buckets[30].amount, 9999);

  const y2026 = summarize(ROWS, 'year', 2026, 9, '2026-09-14');
  equal(y2026.buckets.length, 12);
  equal(y2026.buckets[8].amount, sep.purchasedTotal); // 9月の棒＝月表示の合計
  equal(y2026.buckets[7].amount, 9999);
  equal(y2026.buckets[9].amount, 7777);
  equal(y2026.buckets[11].amount, 2400);
  equal(y2026.buckets[1].amount, 0); // 2月は候補だけ
  equal(y2026.candidateTotal, 3000 + 800);

  const today = summarize(ROWS, 'today', 2026, 9, '2026-09-14');
  deepEqual(today.buckets, []);
  equal(today.purchasedTotal, 4719 + 5979 + 900);
  equal(today.purchasedCount, 3);
});

test('月表示の棒：日数どおり（うるう年の2月=29本）・曜日付き', () => {
  const feb = summarizePeriodSpending([], () => false, 'month', 2028, 2);
  equal(feb.buckets.length, 29);
  const sep = summarizePeriodSpending([], () => false, 'month', 2026, 9);
  equal(sep.buckets.length, 30);
  equal(sep.buckets[0].key, 'd1');
  equal(sep.buckets[0].index, 1);
  equal(sep.buckets[0].weekday, 2); // 2026-09-01は火曜
  equal(sep.buckets[13].weekday, 1); // 2026-09-14は月曜
});

test('0件：合計0・棒は全て0・カテゴリー入力は空', () => {
  const s = summarize([], 'month', 2026, 9, '2026-09-14');
  equal(s.purchasedTotal, 0);
  equal(s.candidateTotal, 0);
  equal(s.totalCount, 0);
  equal(s.buckets.length, 30);
  ok(s.buckets.every((b) => b.amount === 0));
  deepEqual(aggregateByCategory(s.categoryInputs), []);
  equal(findPeakBucket(s.buckets), null);
});

test('候補だけの期間：購入済み合計0・カテゴリー別は空（候補はカテゴリー別に入れない）', () => {
  const s = summarize([row('2026-09-02', false, 5000, 'food')], 'month', 2026, 9, '2026-09-14');
  equal(s.purchasedTotal, 0);
  equal(s.candidateTotal, 5000);
  equal(s.totalCount, 1);
  deepEqual(s.categoryInputs, []);
});

// ─── カテゴリー別（期間の購入済みから） ───────────────────────

test('1カテゴリーだけ：100%・バー比1', () => {
  const s = summarize([row('2026-09-02', true, 3200, 'food'), row('2026-09-03', true, 800, 'food')], 'month', 2026, 9, '2026-09-14');
  const cats = aggregateByCategory(s.categoryInputs);
  equal(cats.length, 1);
  equal(ja[cats[0].labelKey], '食事'); // 表示名は辞書のキー経由（GX-07）
  equal(cats[0].total, 4000);
  equal(cats[0].count, 2);
  deepEqual(buildShareLabels(cats.map((c) => c.total)), ['100%']);
});

test('複数カテゴリー＋未分類：金額の降順、未分類は独立した行で残る', () => {
  const s = summarize(ROWS, 'month', 2026, 9, '2026-09-14');
  const cats = aggregateByCategory(s.categoryInputs);
  deepEqual(cats.map((c) => ja[c.labelKey]), ['食事', '衣類', '交通', '未分類']);
  equal(cats[0].total, 1200 + 5979);
  const labels = buildShareLabels(cats.map((c) => c.total));
  equal(labels.length, 4);
  equal(sum(toDisplayPercents(cats.map((c) => c.total))), 100);
});

test('同額カテゴリー：定義順で並び、%も合計100（33/33/34ではなく前側が多い）', () => {
  const s = summarize(
    [row('2026-09-02', true, 1000, 'transport'), row('2026-09-02', true, 1000, 'food'), row('2026-09-02', true, 1000, 'souvenir')],
    'month', 2026, 9, '2026-09-14',
  );
  const cats = aggregateByCategory(s.categoryInputs);
  deepEqual(cats.map((c) => c.id), ['food', 'souvenir', 'transport']);
  deepEqual(toDisplayPercents(cats.map((c) => c.total)), [34, 33, 33]);
});

// ─── 表示用の%（最大剰余法） ───────────────────────────────────

test('toDisplayPercents：端数があっても合計はちょうど100', () => {
  for (const amounts of [
    [1, 1, 1],
    [32400, 18600, 8200, 3400],
    [5979.15, 4719, 1650, 1200, 900],
    [1, 2, 3, 4, 5, 6, 7],
    [999, 1],
    [0.3, 0.3, 0.4],
  ]) {
    equal(sum(toDisplayPercents(amounts)), 100, `合計が100にならない: ${amounts}`);
  }
  deepEqual(toDisplayPercents([32400, 18600, 8200, 3400]), [52, 30, 13, 5]);
});

test('toDisplayPercents：合計0・空・非数は0（NaNを出さない）', () => {
  deepEqual(toDisplayPercents([0, 0]), [0, 0]);
  deepEqual(toDisplayPercents([]), []);
  deepEqual(toDisplayPercents([Number.NaN, 100]), [0, 100]);
  deepEqual(toDisplayPercents([-50, 50]), [0, 100]);
});

test('buildShareLabels：とても小さい金額は「<1%」、他があるのに100%なら「>99%」', () => {
  deepEqual(buildShareLabels([100000, 30]), ['>99%', '<1%']);
  deepEqual(buildShareLabels([1000, 0]), ['100%', '0%']);
  deepEqual(buildShareLabels([0, 0]), ['0%', '0%']);
  deepEqual(buildShareLabels([3, 1]), ['75%', '25%']);
});

// ─── 縦棒グラフの表示補助 ─────────────────────────────────────

test('niceAxisMax：きりのいい上端（1・1.5・2・3・4・5・6・8×10^n。2.5は使わない）', () => {
  equal(niceAxisMax(4719), 5000);
  equal(niceAxisMax(12760), 15000);
  equal(niceAxisMax(32400), 40000);
  equal(niceAxisMax(62000), 80000);
  equal(niceAxisMax(84320), 100000);
  equal(niceAxisMax(20000), 20000);
  equal(niceAxisMax(21000), 30000);
  equal(niceAxisMax(1), 1);
  equal(niceAxisMax(0.45), 0.5);
  equal(niceAxisMax(0), 0);
  equal(niceAxisMax(-5), 0);
  equal(niceAxisMax(Number.NaN), 0);
});

test('barHeightPx：0円は描かない・小さい金額も最低高さで見える・上端を超えない', () => {
  equal(barHeightPx(0, 5000, 140), 0);
  equal(barHeightPx(5000, 5000, 140), 140);
  equal(barHeightPx(2500, 5000, 140), 70);
  equal(barHeightPx(10, 100000, 140), 4); // 大きい金額と混在しても見える
  equal(barHeightPx(10, 0, 140), 0);
  equal(barHeightPx(6000, 5000, 140), 140);
});

test('findPeakBucket：最大の棒（同額は先の方）', () => {
  const peak = findPeakBucket([
    { key: 'd1', index: 1, amount: 100 },
    { key: 'd2', index: 2, amount: 300 },
    { key: 'd3', index: 3, amount: 300 },
  ]);
  equal(peak.key, 'd2');
});

test('formatAxisLabels：上端・半分・0は同じ単位（10万円未満は桁区切りの円、以上は万・億）', () => {
  deepEqual(formatAxisLabels(40000), { top: '¥40,000', half: '¥20,000', zero: '¥0' });
  deepEqual(formatAxisLabels(30000), { top: '¥30,000', half: '¥15,000', zero: '¥0' });
  deepEqual(formatAxisLabels(80000), { top: '¥80,000', half: '¥40,000', zero: '¥0' });
  deepEqual(formatAxisLabels(15000), { top: '¥15,000', half: '¥7,500', zero: '¥0' });
  deepEqual(formatAxisLabels(5000), { top: '¥5,000', half: '¥2,500', zero: '¥0' });
  deepEqual(formatAxisLabels(500), { top: '¥500', half: '¥250', zero: '¥0' });
  deepEqual(formatAxisLabels(100000), { top: '¥10万', half: '¥5万', zero: '¥0' });
  deepEqual(formatAxisLabels(150000), { top: '¥15万', half: '¥7.5万', zero: '¥0' });
  deepEqual(formatAxisLabels(1000000), { top: '¥100万', half: '¥50万', zero: '¥0' });
  deepEqual(formatAxisLabels(80000000), { top: '¥8,000万', half: '¥4,000万', zero: '¥0' });
  deepEqual(formatAxisLabels(300000000), { top: '¥3億', half: '¥1.5億', zero: '¥0' });
  deepEqual(formatAxisLabels(1.5), { top: '¥1.5', half: '¥0.75', zero: '¥0' });
});

test('formatAxisLabels：0円・非数でも「¥NaN」等にならない（記録がない期間はグラフ自体を出さない）', () => {
  deepEqual(formatAxisLabels(niceAxisMax(0)), { top: '¥0', half: '¥0', zero: '¥0' });
  deepEqual(formatAxisLabels(Number.NaN), { top: '¥0', half: '¥0', zero: '¥0' });
  deepEqual(formatAxisLabels(-100), { top: '¥0', half: '¥0', zero: '¥0' });
  equal(barHeightPx(0, niceAxisMax(0), 148), 0);
});

/** 目盛りの表記を円の数値へ戻す（「¥7.5万」→75000）。表記方式も返す */
function parseAxisLabel(label) {
  const unit = label.endsWith('億') ? 'oku' : label.endsWith('万') ? 'man' : 'yen';
  const value = Number(label.replace(/[¥,万億]/g, ''));
  return { unit, yen: value * (unit === 'oku' ? 1e8 : unit === 'man' ? 1e4 : 1) };
}

test('縦軸：少額〜非常に大きな金額で、上端は最大の棒以上・3つの目盛りの値が正確・単位が混ざらない', () => {
  const cases = [
    // [最大の棒の金額, 期待する上端]
    [1, 1],
    [380, 400], // 少額
    [4719, 5000],
    [33000, 40000], // 33,000円前後（2026-10-20 Human実機確認の例）
    [33120, 40000],
    [99999, 100000],
    [100000, 100000],
    [128000, 150000], // 10万円以上
    [1000000, 1000000],
    [1200000000, 1500000000], // 非常に大きな金額
  ];
  for (const [max, expectedAxisMax] of cases) {
    const axisMax = niceAxisMax(max);
    equal(axisMax, expectedAxisMax, `上端: max=${max}`);
    ok(axisMax >= max, `上端が最大の棒より低い: max=${max} axisMax=${axisMax}`);

    const labels = formatAxisLabels(axisMax);
    const top = parseAxisLabel(labels.top);
    const half = parseAxisLabel(labels.half);
    equal(top.yen, axisMax, `上端の目盛りが不正確: max=${max} top=${labels.top}`);
    equal(half.yen, axisMax / 2, `半分の目盛りが不正確: max=${max} half=${labels.half}`);
    equal(labels.zero, '¥0');
    equal(top.unit, half.unit, `上端と半分で単位が違う: ${labels.top} / ${labels.half}`);
    // 10万円未満は「¥40,000」の書き方（読み取り欄の金額と同じ）。万表記を混ぜない
    if (axisMax < 100000) equal(top.unit, 'yen', `10万円未満なのに万・億表記: ${labels.top}`);

    // 最大の棒は上端の線を超えない（棒の高さ＝目盛りの比率どおり）
    ok(barHeightPx(max, axisMax, 148) <= 148);
  }
  // niceAxisMaxが返しうる上端なら、半分の目盛りは常に丸めのない正確な値
  for (const max of [3, 77, 640, 12760, 21000, 32400, 62000, 84320, 140000, 2600000, 51000000, 0.12]) {
    const axisMax = niceAxisMax(max);
    const { half } = formatAxisLabels(axisMax);
    const parsed = parseAxisLabel(half).yen;
    ok(Math.abs(parsed - axisMax / 2) < 1e-9 * Math.max(1, axisMax), `半分の目盛りが不正確: max=${max} half=${half}`);
  }
});

test('formatCompactYen：短い円表記', () => {
  equal(formatCompactYen(0), '¥0');
  equal(formatCompactYen(500), '¥500');
  equal(formatCompactYen(2500), '¥2,500');
  equal(formatCompactYen(5000), '¥5,000');
  equal(formatCompactYen(10000), '¥1万');
  equal(formatCompactYen(25000), '¥2.5万');
  equal(formatCompactYen(100000), '¥10万');
  equal(formatCompactYen(1250000), '¥125万');
  equal(formatCompactYen(150000000), '¥1.5億');
});

// ─── 棒の内訳と高さの配り方（積み上げの棒） ─────────────────────

const PART_IDS = [...CATEGORIES.map((c) => c.id), null];
const partSum = (b) => b.parts.reduce((s, p) => s + p.amount, 0);

test('内訳：並びは CATEGORIES の定義順の写し（未分類は最後）。入力の順・金額の順に左右されない', () => {
  const rows = [null, ...CATEGORIES.map((c) => c.id).reverse()].map((id, i) => row('2026-09-02', true, 100 + i, id));
  const s = summarize(rows, 'month', 2026, 9, '2026-09-30');
  deepEqual(s.buckets[1].parts.map((p) => p.id), PART_IDS);
  deepEqual(s.buckets[0].parts, []);
});

test('内訳：未知の値・空・未設定は未分類に寄せる。候補・期間の外・0円は入れない', () => {
  const rows = [
    row('2026-09-02', true, 10, 'gadgets'),
    row('2026-09-02', true, 20, ''),
    row('2026-09-02', true, 30, undefined),
    row('2026-09-02', true, 0, 'food'),
    row('2026-09-02', false, 500, 'food'),
    row('2026-08-31', true, 700, 'food'),
    row('2026-09-30', true, 40, 'other'),
  ];
  const s = summarize(rows, 'month', 2026, 9, '2026-09-30');
  deepEqual(s.buckets[1].parts, [{ id: null, amount: 60 }]);
  deepEqual(s.buckets[29].parts, [{ id: 'other', amount: 40 }]);
});

test('内訳：円は1件ずつ丸めてから足し、棒の額と一致する（年・月）', () => {
  const rows = [row('2026-09-02', true, 0.5, 'food'), row('2026-09-02', true, 0.5, 'food'), row('2026-09-02', true, 1.4, 'other')];
  for (const [kind, index] of [['month', 1], ['year', 8]]) {
    const b = summarize(rows, kind, 2026, 9, '2026-09-30').buckets[index];
    deepEqual([b.amount, b.parts], [3, [{ id: 'food', amount: 2 }, { id: 'other', amount: 1 }]], kind);
  }
});

test('内訳：小数の基準通貨は最小単位で足して額へ戻す。違う基準通貨の記録は入れない', () => {
  const units = { toMinor: (a) => Math.round(a * 100), fromMinor: (m) => m / 100 };
  const entry = (jpyAmount, category, homeCurrency) => ({ dateKey: '2026-09-02', isPurchased: true, jpyAmount, category, homeCurrency });
  const s = summarizePeriodSpending(
    [entry(0.1, 'food', 'USD'), entry(0.2, 'food', 'USD'), entry(1.005e3, 'other', 'JPY'), entry(2.02, null, 'USD')],
    () => true,
    'month',
    2026,
    9,
    { homeCurrency: 'USD', units },
  );
  deepEqual(s.buckets[1].parts, [{ id: 'food', amount: 0.3 }, { id: null, amount: 2.02 }]);
  equal(s.buckets[1].amount, 2.32);
});

test('内訳：無作為の多数の組で、どの棒も内訳の合計＝棒の額（円・小数の基準通貨）', () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const units = { toMinor: (a) => Math.round(a * 100), fromMinor: (m) => m / 100 };
  const categories = [...PART_IDS, 'unknown'];
  for (let run = 0; run < 200; run++) {
    const entries = Array.from({ length: random(60) }, () => ({
      dateKey: `2026-${String(8 + random(3)).padStart(2, '0')}-${String(1 + random(28)).padStart(2, '0')}`,
      isPurchased: random(3) > 0,
      jpyAmount: random(1000000) / 1000,
      category: categories[random(categories.length)],
      homeCurrency: random(4) === 0 ? 'JPY' : 'USD',
    }));
    for (const [kind, options] of [['year', undefined], ['month', undefined], ['month', { homeCurrency: 'USD', units }]]) {
      const s = summarizePeriodSpending(entries, () => true, kind, 2026, 9, options);
      for (const b of s.buckets) {
        if (options) equal(b.parts.reduce((t, p) => t + units.toMinor(p.amount), 0), units.toMinor(b.amount));
        else equal(partSum(b), b.amount);
        const ids = b.parts.map((p) => PART_IDS.indexOf(p.id));
        deepEqual(ids, [...new Set(ids)].sort((x, y) => x - y));
      }
    }
  }
});

const amounts = (...list) => list.map((amount, i) => ({ id: i, amount }));
const heightsOf = (r) => r.segments.map((s) => s.height);

test('高さの配り方：高さ＋隙間が棒の高さに一致する。金額のある部分は最低1px', () => {
  deepEqual(splitBarHeight(amounts(100), 40), { gap: 0, segments: [{ id: 0, amount: 100, height: 40 }] });
  deepEqual([splitBarHeight(amounts(1, 1), 41).gap, heightsOf(splitBarHeight(amounts(1, 1), 41))], [1, [20, 20]]);
  deepEqual(heightsOf(splitBarHeight(amounts(100000, 1, 1), 100)), [96, 1, 1]);
  deepEqual(splitBarHeight(amounts(1, 2), 0), { gap: 0, segments: [] });
  deepEqual(splitBarHeight([], 30), { gap: 0, segments: [] });
  deepEqual(splitBarHeight(amounts(0), 30), { gap: 0, segments: [] });
});

test('高さの配り方：隙間の分が足りなければ省き、部分の数より低ければ大きい順に入る分だけ', () => {
  const tight = splitBarHeight(amounts(1, 1, 1, 1), 6);
  deepEqual([tight.gap, heightsOf(tight).reduce((a, b) => a + b, 0)], [0, 6]);
  deepEqual(splitBarHeight(amounts(1, 5, 1, 4, 3, 2, 1), 4).segments.map((s) => s.id), [1, 3, 4, 5]);
  deepEqual(splitBarHeight(amounts(9000, 1, 1, 1, 500), 4).segments.map((s) => s.id), [0, 1, 2, 4]);
  for (let height = 1; height <= 148; height++) {
    for (const parts of [amounts(1), amounts(3, 1), amounts(1, 1, 1), amounts(9000, 3, 500, 1, 1, 1, 2)]) {
      const r = splitBarHeight(parts, height);
      equal(heightsOf(r).reduce((a, b) => a + b, 0) + r.gap * (r.segments.length - 1), height, `${height}/${parts.length}`);
      ok(heightsOf(r).every((h) => h >= 1));
      if (height >= parts.length) equal(r.segments.length, parts.length);
    }
  }
});
