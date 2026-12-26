/**
 * W-07（検品の中-2）：画面の `addEntry(...)` の引数の並びと、出所・レートの書式を選ぶ式を固定する。設計書 §4-2-3・§4-2-4・INV-07・INV-12。
 *
 * これまで通ってしまった書き換え（検品者の変異）
 *   - ホームの `values.rate` を `tripRate` に変える → 国内の旅行の `rate_used` が 1 から `manual_rate` に変わる
 *   - 設定のレートの行を常に自動の書式にする → 手動の表示が丸まる
 *   - `item-detail.tsx` の `rateSourceText != null` を `!== undefined` にする → 今の利用者の全記録に空の「レートの出所」の行が出る
 *   - 旅行の一覧・切り替えシートへ `{ ...t, rate_mode: null }` を渡す／レート設定の上の表示を `manual_rate` に戻す
 *
 * 作り方：TypeScript の構文木で呼び出し（`addEntry`・`formatManualRate`・`formatShortRate`・`tripShortRateText`・`recordRateSourceRowText`）を取り出し、
 * 引数ごとの式（コメント・空白を除いた出力）を固定する。出力の側（`recordRateSourceRowText`・`rateFormatSource`・書式の関数）は純粋関数の試験で確かめる。
 *
 * 確かめない範囲：画面を React として描画しない（式の形を固定するだけ）。固定した式が別の変数経由で同じ値を返す書き換えは見つけない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const R = await import('./rate-source-core.ts');
const F = await import('./format.ts');
const ts = (await import('typescript')).default;

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const print = (n, sf) => norm(printer.printNode(ts.EmitHint.Unspecified, n, sf));
const parse = (rel) => {
  const text = readFileSync(new URL(rel, import.meta.url), 'utf8');
  return ts.createSourceFile(rel, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
};

/** `name(...)` の呼び出しごとの引数（式の出力）。出現順 */
function callArgs(rel, name) {
  const sf = parse(rel);
  const out = [];
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n.arguments.map((a) => print(a, sf)));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
/** `const <name> = <init>` の初期値（出力）。複数あれば全部 */
function constInit(rel, name) {
  const sf = parse(rel);
  const out = [];
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) out.push(print(n.initializer, sf));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const NATIVE = '../app/(tabs)/index.tsx';
const CONVERTER = '../app/(tabs)/converter.tsx';
const WEB = '../app/(tabs)/index.web.tsx';

test('addEntry の引数の並び：3画面とも、4つの値は保存の関数の戻り（values／v）から、SF4 には resolved.basis.home、最後に provenance（画面の値を渡さない）', () => {
  deepEqual(callArgs(NATIVE, 'addEntry'), [[
    'values.currency', 'values.foreignAmount', 'values.jpyAmount', 'values.rate',
    'memo.trim() || undefined', 'savedPhotoUri', 'saveAsPurchased', 'saveCategory', 'resolved.basis.home', 'values.provenance',
  ]]);
  deepEqual(callArgs(CONVERTER, 'addEntry'), [[
    'v.currency', 'v.foreignAmount', 'v.jpyAmount', 'v.rate',
    'undefined', 'savedUri', 'saveAsPurchased', 'undefined', 'resolved.basis.home', 'v.provenance',
  ]]);
  deepEqual(callArgs(WEB, 'addEntry'), [[
    'v.currency', 'v.foreignAmount', 'v.jpyAmount', 'v.rate',
    'memo.trim() || undefined', 'undefined', 'undefined', 'undefined', 'resolved.basis.home', 'v.provenance',
  ]]);
});

test('保存の値の変数（values／v）は、描画で作った resolved を受ける …Resolved の関数の戻りだけ。画面の tripRate・effectiveRate・rate を渡さない箇所の固定', () => {
  deepEqual(constInit(NATIVE, 'values'), ['nativeHomeSaveValuesResolved({ resolved, foreignAmount, jpyAmount })']);
  deepEqual(constInit(CONVERTER, 'v'), ['converterSaveValuesResolved({ resolved, tripCurrency, amount, result, effectiveRate })']);
  deepEqual(constInit(WEB, 'v'), ['webHomeSaveValuesResolved({ resolved, selectedCurrency: localCurrency, foreignAmount, jpyAmount, rate })']);
  for (const f of [NATIVE, CONVERTER, WEB]) deepEqual(constInit(f, 'resolved'), ['useActiveTripRate(activeTrip)'], f);
  deepEqual(constInit(NATIVE, 'tripRate'), ['resolved?.rate ?? 0']);
  deepEqual(constInit(CONVERTER, 'tripRate'), ['resolved?.rate ?? 0']);
  deepEqual(constInit(WEB, 'tripRate'), ['resolved?.rate ?? 0']);
});

test('レートの行の書式：設定・レート設定・旅行作成は、resolved のレートと rateFormatSource(resolved) の出力で書式を選ぶ（常に auto／常に manual にしない）', () => {
  const S = '../app/(tabs)/settings.tsx';
  // 現在の旅行のカードの行は部品にある（値の `resolvedRate` は設定の画面が読んで渡す）
  const CARD = '../components/domain/CurrentTripCard.tsx';
  for (const f of [S, CARD]) {
    deepEqual(callArgs(f, 'rateFormatSource'), [['resolvedRate']], f);
    deepEqual(constInit(f, 'rateSource'), ['rateFormatSource(resolvedRate)'], f);
  }
  deepEqual(callArgs(CARD, 'formatManualRate'), [['resolvedRate.rate', 'activeTrip.base_currency', 'homeCurrency', 'rateLabels', 'rateSource']]);
  ok(readFileSync(new URL(S, import.meta.url), 'utf8').includes('resolvedRate={resolvedRate}'), 'カードへ resolved を渡す');
  deepEqual(callArgs(S, 'formatShortRate'), [['resolvedRate.rate', 'activeTrip.base_currency', 'homeCurrency', 'rateLabels', 'rateSource']]);
  deepEqual(constInit(S, 'resolvedRate'), ['useActiveTripRate(activeTrip)']);

  deepEqual(callArgs('../app/rate-setup.tsx', 'formatManualRate'), [['resolvedRate.rate', 'currency', 'homeCurrency', 'rateLabels', 'rateFormatSource(resolvedRate)']]);
  deepEqual(callArgs('../app/trip-created.tsx', 'formatManualRate'), [['tripRate', 'activeTrip.base_currency', 'homeCurrency', 'rateLabels', 'rateFormatSource(resolvedRate)']]);
  deepEqual(constInit('../app/trip-created.tsx', 'tripRate'), ['resolvedRate?.rate ?? 0']);
  deepEqual(constInit('../app/trip-created.tsx', 'resolvedRate'), ['useActiveTripRate(activeTrip)']);
  // PX-05：7日超を確かめた印は `useActiveTripRate` が渡す（画面ごとに第2引数を書き写さない）
  deepEqual(constInit('../app/rate-setup.tsx', 'resolvedRate'), ['useActiveTripRate(activeTrip)']);
});

test('旅行の一覧・切り替えシート：tripShortRateText に旅行の行をそのまま渡す（{ ...t, rate_mode: null } のように方式を消した行を渡さない）', () => {
  deepEqual(callArgs('../app/trip-list.tsx', 'tripShortRateText'), [['active', 'rateNow', 'rateLabels', 'isStaleOk(active)'], ['t', 'rateNow', 'rateLabels', 'isStaleOk(t)']]);
  deepEqual(callArgs('../components/domain/ActiveTripSwitchSheet.tsx', 'tripShortRateText'), [['t', 'rateNow', 'rateLabels', 'isStaleOk(t)']]);
});

test('記録の詳細：出所の行は recordRateSourceRowText の結果が null でない時だけ描く（!= null）。引数は記録の行と辞書の文', () => {
  const D = '../app/(tabs)/(records)/history/item-detail.tsx';
  const args = callArgs(D, 'recordRateSourceRowText');
  equal(args.length, 1);
  equal(args[0][0], 'item');
  equal(
    args[0][1],
    norm(`{ manual: t('record.rateSource.manual'), auto: t('record.rateSource.auto'), noProvider: t('record.rateSource.noProvider'),
      autoDetail: ({ date, provider, fetched }) => t('record.rateSource.autoDetail', { date, provider, fetched }), }`),
  );
  const sf = parse(D);
  const conds = [];
  const visit = (n) => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && /rateSourceText/.test(print(n.left, sf))) {
      conds.push([print(n.left, sf), /record\.rateSource\.label/.test(print(n.right, sf)), /\{rateSourceText\}/.test(print(n.right, sf))]);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  deepEqual(conds, [['rateSourceText != null', true, true]]);
  deepEqual(constInit(D, 'rateSourceText').length, 1);
  // 行を出す条件で rateSourceText を使うのはここだけ（別の変数に置き換えて空の行を出さない）
  const code = readFileSync(new URL(D, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  equal((code.match(/rateSourceText/g) ?? []).length, 3); // 宣言・条件・値の3か所
});

/* ───────────── 出力の側（純粋関数） ───────────── */

const LABELS = { manual: 'M', auto: 'A', noProvider: 'NP', autoDetail: ({ date, provider, fetched }) => `D|${date}|${provider}|${fetched}` };
const AUTO_ROW = { rate_source: 'auto', rate_date: '2026-12-02', rate_provider: 'frankfurter', rate_fetched_at: '2026-12-03T06:10:00.000Z' };

test('recordRateSourceRowText：今の利用者の記録（出所が NULL・欠け・none・知らない値）は null＝行を出さない。manual・auto だけ行の文を返す', () => {
  // 今の利用者の全記録：版 7 の DB の行（列が無い）・v8 より前の行（NULL）・出所なしで保存した行
  for (const row of [
    {}, { rate_source: null }, { rate_source: undefined }, { rate_source: null, rate_date: null, rate_provider: null, rate_fetched_at: null },
    { rate_source: 'none' }, { rate_source: '' }, { rate_source: 'AUTO' }, { rate_source: 'future' }, { rate_source: 0 }, { rate_source: false },
  ]) equal(R.recordRateSourceRowText(row, LABELS), null, JSON.stringify(row));
  equal(R.recordRateSourceRowText({ rate_source: 'manual' }, LABELS), 'M');
  const d = R.recordRateSourceRowText(AUTO_ROW, LABELS);
  ok(d.startsWith('D|2026-12-02|Frankfurter|'));
  equal(R.recordRateSourceRowText({ ...AUTO_ROW, rate_date: null }, LABELS), 'A');
  // 空文字の行（出さない行が空の文字列で出る）にならない：null か、中身のある文だけ
  for (const row of [{}, { rate_source: 'manual' }, AUTO_ROW]) {
    const v = R.recordRateSourceRowText(row, LABELS);
    ok(v === null || v.length > 0);
  }
});

test('書式の選び方：手動・国内の旅行（source が manual）は丸めず、自動の値（source が auto）だけ円の旅行で丸める。rateFormatSource の出力で決まる', () => {
  const resolvedOf = (source) => ({ provenance: { source } });
  equal(R.rateFormatSource(resolvedOf('manual')), 'manual');
  equal(R.rateFormatSource(resolvedOf('none')), 'manual');
  equal(R.rateFormatSource(resolvedOf('auto')), 'auto');
  const rate = 152.37894736842105;
  equal(F.formatManualRate(rate, 'USD', 'JPY', undefined, R.rateFormatSource(resolvedOf('manual'))), `1 USD = ¥${rate}`);
  equal(F.formatManualRate(rate, 'USD', 'JPY', undefined, R.rateFormatSource(resolvedOf('auto'))), '1 USD = ¥152.38');
  equal(F.formatShortRate(rate, 'USD', 'JPY', undefined, R.rateFormatSource(resolvedOf('manual'))), `¥${rate}`);
  equal(F.formatShortRate(rate, 'USD', 'JPY', undefined, R.rateFormatSource(resolvedOf('auto'))), '¥152.38');
});
