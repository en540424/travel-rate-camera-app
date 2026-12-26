/**
 * W-07：レートの出所の表示（`format.ts` の `source` 引数・`rate-source-core.ts`・`trip-rate-text.ts`）。
 * 設計書 `design/world-data-architecture-2026-12.md` §4-2-3「自動の値の表示」・§4-2-4（記録の詳細の出所の行）・INV-02・INV-12。
 *
 * 見るもの
 *   ① `source` を省略した `formatShortRate`・`formatManualRate` の出力が、切り出す前の式と1文字も変わらない（手動・基準通貨が円の利用者の表示は変わらない）
 *   ② `source: 'auto'` は基準通貨が円の時だけ数を丸める（`1 USD = ¥152.38`・`¥0.1095`）。円以外は `source` に関係なく同じ
 *   ③ 記録の詳細の出所の行：保存された4列だけから作る。NULL・none・知らない値は行を出さない。知らない出所・読めない日付は捏造しない
 *   ④ 旅行の一覧の短いレート：旅行の行ごとに `resolveTripRate` を通す（自動の旅行が「¥0」に見えない）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const F = await import('./format.ts');
const M = await import('./money-core.ts');
const R = await import('./rate-source-core.ts');
const TT = await import('./trip-rate-text.ts');
const RC = await import('../lib/fx/trip-rate-core.ts');
const { CURRENCIES } = await import('../constants/currencies.ts');

const FETCHED = '2026-12-03T06:10:00.000Z';
const NOW = new Date('2026-12-03T12:00:00.000Z');
const CODES = Object.keys(CURRENCIES);
const RATES = [0, -1, NaN, Infinity, 0.0067, 0.1095, 0.5, 1, 4.8, 99.99, 100, 152.5, 152.37894736842105, 1370.25, 123456.789, 1e12];

/* ───────────── ①② format.ts ───────────── */

test('① source を省略した formatShortRate・formatManualRate は、今までの式と同じ（全通貨×基準通貨×レート）', () => {
  for (const local of ['USD', 'EUR', 'KRW', 'JPY', 'THB']) {
    for (const home of ['JPY', 'USD', 'KRW', 'XXX', null, undefined, '']) {
      for (const rate of RATES) {
        const a = F.formatShortRate(rate, local, home);
        equal(a, F.formatShortRate(rate, local, home, undefined, 'manual'), `${local}/${home}/${rate}`);
        if (home === 'JPY' || !CODES.includes(home)) equal(a, `¥${rate}`, `${local}/${home}/${rate}`);
        const b = F.formatManualRate(rate, local, home);
        equal(b, F.formatManualRate(rate, local, home, undefined, 'manual'));
        if (home === 'JPY' || !CODES.includes(home)) equal(b, `1 ${local} = ¥${rate}`);
        else equal(b, F.formatTripRate(rate, local, home));
      }
    }
  }
  // labels を渡す呼び出し（4番目）も source 省略で同じ
  const labels = { noConversion: 'NC', rateUnset: 'UNSET' };
  equal(F.formatShortRate(0, 'USD', 'KRW', labels), 'UNSET');
  equal(F.formatShortRate(0, 'USD', 'KRW', labels, 'manual'), 'UNSET');
  equal(F.formatManualRate(0, 'USD', 'KRW', labels), 'UNSET');
  equal(F.formatManualRate(5, 'USD', 'USD', labels), 'NC');
});

test('② source: auto は基準通貨が円の時だけ formatRateNumber で丸める。円以外・国内は source に関係なく同じ。レート 0 は ¥0', () => {
  equal(F.formatShortRate(152.37894736842105, 'USD', 'JPY', undefined, 'auto'), '¥152.38');
  equal(F.formatManualRate(152.37894736842105, 'USD', 'JPY', undefined, 'auto'), '1 USD = ¥152.38');
  equal(F.formatShortRate(0.10949999999999999, 'KRW', 'JPY', undefined, 'auto'), '¥0.1095');
  equal(F.formatManualRate(0.10949999999999999, 'KRW', 'JPY', undefined, 'auto'), '1 KRW = ¥0.1095');
  equal(F.formatShortRate(1370.25, 'USD', 'JPY', undefined, 'auto'), '¥1,370.25');
  equal(F.formatShortRate(0, 'USD', 'JPY', undefined, 'auto'), '¥0');
  equal(F.formatManualRate(0, 'USD', 'JPY', undefined, 'auto'), '1 USD = ¥0');
  equal(F.formatShortRate(NaN, 'USD', 'JPY', undefined, 'auto'), '¥0');
  // 手動の値（旧い表示）は丸めない
  equal(F.formatShortRate(152.37894736842105, 'USD', 'JPY'), '¥152.37894736842105');
  // 円以外は同じ（describeRate が丸める）
  for (const rate of RATES) {
    for (const home of ['USD', 'KRW', 'EUR']) {
      equal(F.formatShortRate(rate, 'THB', home, undefined, 'auto'), F.formatShortRate(rate, 'THB', home), `${home}/${rate}`);
      equal(F.formatManualRate(rate, 'THB', home, undefined, 'auto'), F.formatManualRate(rate, 'THB', home), `${home}/${rate}`);
    }
  }
  // 自動の値で丸めた表示が、手動で同じ値を入れた表示と同じになる（formatRateNumber を共有）
  for (const rate of [0.0067, 0.1095, 4.8, 99.99, 100, 152.5, 152.378947, 1370.25]) {
    equal(F.formatShortRate(rate, 'USD', 'JPY', undefined, 'auto'), `¥${M.formatRateNumber(rate)}`);
  }
});

/* ───────────── ③ rate-source-core ───────────── */

test('③ rateFormatSource：provenance.source が auto の時だけ auto。それ以外・null・壊れた値は manual', () => {
  equal(R.rateFormatSource({ provenance: { source: 'auto' } }), 'auto');
  for (const s of ['manual', 'none', 'AUTO', '', null, undefined, 1]) equal(R.rateFormatSource({ provenance: { source: s } }), 'manual', String(s));
  equal(R.rateFormatSource(null), 'manual');
  equal(R.rateFormatSource(undefined), 'manual');
});

test('③ recordRateSourceView：保存された4列だけから作る。manual・auto は行を出し、NULL・none・知らない値は null', () => {
  const auto = { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'frankfurter', rate_fetched_at: FETCHED };
  const v = R.recordRateSourceView(auto);
  equal(v.kind, 'auto');
  equal(v.date, '2026-12-02');
  equal(v.providerName, 'Frankfurter');
  ok(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(v.fetched));
  equal(R.recordRateSourceView({ ...auto, rate_provider: 'ecb' }).providerName, 'ECB');
  equal(R.recordRateSourceView({ ...auto, rate_provider: 'mock' }).providerName, 'Mock');
  // 知らない出所・出所なしは「出典なし」にするために providerName=null
  for (const p of ['x', '', null, undefined, 5, 'Frankfurter']) equal(R.recordRateSourceView({ ...auto, rate_provider: p }).providerName, null, String(p));
  // 読めない日付・取得日時は null（捏造しない）
  for (const d of ['2026-02-30', '2026/12/02', '', null, undefined, 20261202]) equal(R.recordRateSourceView({ ...auto, rate_date: d }).date, null, String(d));
  for (const f of ['2026-12-03 06:10:00', '2026-12-03T06:10:00', 'x', '', null, undefined]) equal(R.recordRateSourceView({ ...auto, rate_fetched_at: f }).fetched, null, String(f));
  deepEqual(R.recordRateSourceView({ rate_source: 'manual', rate_date: null, rate_provider: null, rate_fetched_at: null }), { kind: 'manual' });
  // 出さない
  for (const s of ['none', null, undefined, '', 'AUTO', 'future', 1, {}]) equal(R.recordRateSourceView({ ...auto, rate_source: s }), null, String(s));
  equal(R.recordRateSourceView({}), null);
});

test('③ formatFetchedAt：端末の時刻帯の MM/DD HH:mm（Z つきの ISO 8601 だけ）', () => {
  const d = new Date(FETCHED);
  const p = (n) => String(n).padStart(2, '0');
  equal(R.formatFetchedAt(FETCHED), `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`);
  for (const bad of ['2026-12-03 06:10:00', '2026-12-03T06:10:00', '', null, undefined, 5, 'x']) equal(R.formatFetchedAt(bad), null, String(bad));
});

test('③ recordRateSourceText：manual は manual の文・auto は日付と取得日時が揃う時だけ詳細（出所なしは noProvider）・揃わなければ「自動」だけ', () => {
  const labels = {
    manual: 'M', auto: 'A', noProvider: 'NP',
    autoDetail: ({ date, provider, fetched }) => `D|${date}|${provider}|${fetched}`,
  };
  equal(R.recordRateSourceText({ kind: 'manual' }, labels), 'M');
  equal(R.recordRateSourceText({ kind: 'auto', date: '2026-12-02', providerName: 'ECB', fetched: '12/03 15:10' }, labels), 'D|2026-12-02|ECB|12/03 15:10');
  equal(R.recordRateSourceText({ kind: 'auto', date: '2026-12-02', providerName: null, fetched: '12/03 15:10' }, labels), 'D|2026-12-02|NP|12/03 15:10');
  equal(R.recordRateSourceText({ kind: 'auto', date: null, providerName: 'ECB', fetched: '12/03 15:10' }, labels), 'A');
  equal(R.recordRateSourceText({ kind: 'auto', date: '2026-12-02', providerName: 'ECB', fetched: null }, labels), 'A');
});

test('③（静的）：記録の詳細は、保存された4列だけから出所の行を作る（旅行・今の為替・resolveTripRate を見ない）。rate_used の表示は変わらない', () => {
  const src = readFileSync(new URL('../app/(tabs)/(records)/history/item-detail.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  ok(/recordRateSourceRowText\(item, \{/.test(src));
  ok(!/resolveTripRate|useResolvedTripRate|useRates|manual_rate/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
  ok(/formatTripRate\(item\.rate_used/.test(src), 'rate_used の表示（formatTripRate）が残っている');
  for (const k of ['label', 'manual', 'auto', 'autoDetail', 'noProvider']) ok(src.includes(`record.rateSource.${k}`), k);
});

/* ───────────── ④ trip-rate-text ───────────── */

const autoTrip = (over = {}) => ({
  id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0,
  rate_mode: 'auto', auto_rate: 152.37894736842105, auto_rate_local: 'USD', auto_rate_home: 'JPY',
  auto_rate_date: '2026-12-02', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: FETCHED, ...over,
});

test('④ tripShortRateText：手動・国内の旅行は今の formatShortRate(manual_rate, …) と同じ。自動の旅行は丸めた値（R4・古すぎる値は ¥0）', () => {
  for (const [local, home, rate] of [['USD', 'JPY', 150], ['USD', 'JPY', 152.5], ['EUR', 'JPY', 0], ['KRW', 'JPY', 0.1095], ['USD', 'KRW', 1370.25], ['USD', 'KRW', 0], ['THB', 'XXX', 4.5]]) {
    const trip = { id: 1, base_currency: local, target_currency: home, manual_rate: rate };
    equal(TT.tripShortRateText(trip, NOW), F.formatShortRate(rate, local, home), `${local}/${home}/${rate}`);
  }
  equal(TT.tripShortRateText(autoTrip(), NOW), '¥152.38');
  equal(TT.tripShortRateText(autoTrip({ base_currency: 'KRW', auto_rate_local: 'KRW', auto_rate: 0.1095 }), NOW), '¥0.1095');
  // 組が違う（R4）・値なし・14日超は、レートなし（円の旅行は ¥0）
  equal(TT.tripShortRateText(autoTrip({ auto_rate_local: 'KRW' }), NOW), '¥0');
  equal(TT.tripShortRateText(autoTrip({ auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }), NOW), '¥0');
  equal(TT.tripShortRateText(autoTrip(), new Date('2026-12-30T00:00:00.000Z')), '¥0');
  // 円以外の基準通貨の自動の旅行は describeRate の文
  equal(TT.tripShortRateText(autoTrip({ target_currency: 'KRW', auto_rate_home: 'KRW', auto_rate: 1370.25 }), NOW), '1 USD = 1,370.25 KRW');
  // 手動の値の自動の旅行（R3：auto の行に manual_rate>0）は手動として丸めない
  equal(TT.tripShortRateText(autoTrip({ manual_rate: 151.123456 }), NOW), '¥151.123456');
  // resolveTripRate と同じ値（今の rate）を使う
  const t = autoTrip();
  equal(TT.tripShortRateText(t, NOW), F.formatShortRate(RC.resolveTripRate(t, NOW, false).rate, 'USD', 'JPY', undefined, 'auto'));
});

test('④（静的）：旅行の一覧・切り替えシートは tripShortRateText を使い、manual_rate を読まない。formatShortRate の直接の呼び出しが残らない', () => {
  for (const f of ['../app/trip-list.tsx', '../components/domain/ActiveTripSwitchSheet.tsx']) {
    const code = readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    ok(/tripShortRateText\(/.test(code), f);
    ok(!/\bformatShortRate\b|manual_rate/.test(code), f);
  }
});
