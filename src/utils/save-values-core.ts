/**
 * 記録を保存する時の「4つの値」（通貨・現地通貨の額・基準通貨の額・レート）を作る純粋関数（GX-06 の最初の一手・2026-11-28）。
 *
 * 保存の経路は3つ（設計書 `design/gx05-home-currency-design.md` §12-1 B3）。
 *   - ホーム（ネイティブ）`src/app/(tabs)/index.tsx`
 *   - 換算タブ `src/app/(tabs)/converter.tsx`
 *   - ホーム（Web）`src/app/(tabs)/index.web.tsx`
 *
 * どの関数も、切り出す前に各画面へ直接書かれていた式の写しに、段階 d で基準通貨（`homeCurrency`）を足したもの。
 * 基準通貨が円（未指定を含む）なら切り出す前の式と同じ値になることを `save-values-core.test.mjs` が、
 * 切り出す前の式（commit `1bf69ce`）と `Object.is` で比べて確かめる。
 * 経路ごとの違い（換算タブは旅行のレートが0なら予備のレートで保存する）は今のまま残す。Web が全体の設定の通貨で保存して
 * いた違いは S11（2026-11-30）で直した（`entryLocalCurrency`）。
 */
import { isCurrencyCode, type ConversionDirection, type CurrencyCode } from '@/constants/currencies';
import { isoInstantToMs, ymdToUtcMs } from '@/lib/fx/fx-staleness-core';
import type { RateProvenance, ResolvedTripRate } from '@/lib/fx/trip-rate-core';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';
import { roundMoney } from '@/utils/money-core';

import { convert, normalizeJpyInput } from './currency';

/*
 * ■ 基準通貨（GX-06 段階 d・設計書 §4・§6・§12-1 B3・S1）
 *   `homeCurrency` は旅行の基準通貨（`tripHomeCurrency(activeTrip)`）。型では必須にして、3画面で渡し忘れたら tsc が
 *   止める。実行時に未指定・通貨の表（33通貨）に無い値なら 'JPY' と読む（切り出す前の式と同じ値になる）。
 *   - 引数の `isJpyMode` は「国内（現地通貨＝基準通貨）」の意味（名前は回帰テストの呼び出しを変えないため既存のまま）。
 *     画面は `isDomesticTrip(activeTrip)` を渡す。基準通貨が円の旅行では今の `base_currency === 'JPY'` と同じ値
 *   - **基準通貨が円の時は、今の式を1文字も変えずに通す**（国内の入力の丸めは `normalizeJpyInput`＝`Math.round`。
 *     `roundMoney(x, 'JPY')` で代用しない：負の値・-0 の扱いが違う）。円以外の国内の入力だけ `roundMoney(x, H)`
 *   - 逆換算で入力した基準通貨の額・外貨から換算した基準通貨の額は、今と同じく丸めない
 *   - 予備のレート（`exchange_rates`＝1単位あたりの円）は **基準通貨が円の時だけ**使う（§6・S1）。円以外の旅行で
 *     旅行のレートが0なら「レート未設定」（0）にして保存させない
 */

/** 実行時の基準通貨（未指定・通貨の表に無い値は 'JPY'） */
function homeOf(homeCurrency: CurrencyCode | undefined): CurrencyCode {
  return normalizeHomeCurrency(homeCurrency);
}

/** 国内の入力の丸め：基準通貨が円なら今の `normalizeJpyInput`、それ以外は基準通貨の桁（`roundMoney`） */
function roundDomesticInput(amount: number, home: CurrencyCode): number {
  return home === 'JPY' ? normalizeJpyInput(amount) : roundMoney(amount, home);
}

/** 予備のレート：基準通貨が円の時だけ（円以外は使わない＝0） */
function fallbackRateFor(fallbackRate: number | undefined, home: CurrencyCode): number {
  return home === 'JPY' ? (fallbackRate ?? 0) : 0;
}

/** 保存する4つの値（`addEntry` の最初の4つの引数と同じ並び） */
export interface SaveValues {
  currency: CurrencyCode;
  foreignAmount: number;
  jpyAmount: number;
  rate: number;
}

/**
 * ホーム（ネイティブ・Web 共通）の描画時の額。
 * 元の式：`index.tsx:272-273`・`index.web.tsx:62-63`（どちらも同じ式）
 */
export function deriveEntryAmounts(input: {
  /** 国内（現地通貨＝基準通貨）。画面は `isDomesticTrip(activeTrip)` */
  isJpyMode: boolean;
  rate: number;
  inputNum: number;
  isReverse: boolean;
  homeCurrency: CurrencyCode;
}): { foreignAmount: number; jpyAmount: number } {
  const { isJpyMode, rate, inputNum, isReverse } = input;
  const home = homeOf(input.homeCurrency);
  const foreignAmount = isJpyMode ? roundDomesticInput(inputNum, home) : (isReverse ? convert(inputNum, rate, 'FROM_JPY') : inputNum);
  const jpyAmount = isJpyMode ? roundDomesticInput(inputNum, home) : (isReverse ? inputNum : convert(inputNum, rate, 'TO_JPY'));
  return { foreignAmount, jpyAmount };
}

/**
 * ホーム（ネイティブ）の保存。元の式：`index.tsx:855-857`
 * `manualRate` は `activeTrip.manual_rate` をそのまま渡す（描画用の `?? 0` 付きの値で代用しない）。
 */
export function nativeHomeSaveValues(input: {
  baseCurrency: CurrencyCode;
  manualRate: number;
  foreignAmount: number;
  jpyAmount: number;
  homeCurrency: CurrencyCode;
}): SaveValues {
  const { baseCurrency, manualRate, foreignAmount, jpyAmount } = input;
  const home = homeOf(input.homeCurrency);
  const currencyToSave = baseCurrency;
  // 国内＝現地通貨と基準通貨が同じ（`isDomesticTrip` と同じ判定。基準通貨が円なら今の `=== 'JPY'` と同じ）
  const rateToSave = currencyToSave === home ? 1 : manualRate;
  const foreignAmountToSave = currencyToSave === home ? jpyAmount : foreignAmount;
  return { currency: currencyToSave, foreignAmount: foreignAmountToSave, jpyAmount, rate: rateToSave };
}

/**
 * 換算タブの描画時のレートと換算結果。元の式：`converter.tsx:62-67, 72`
 * `fallbackRate` は `rates[tripCurrency as CurrencyCode]`（予備のレート・無ければ undefined）をそのまま渡す。
 * 予備のレートは基準通貨が円の時だけ使う（円以外で旅行のレートが0なら `effectiveRate` は0＝保存できない。§12-1 B3）。
 */
export function converterAmounts(input: {
  hasTrip: boolean;
  /** 国内（現地通貨＝基準通貨）。画面は `isDomesticTrip(activeTrip)` */
  isJpyMode: boolean;
  tripRate: number;
  fallbackRate: number | undefined;
  amount: number;
  direction: ConversionDirection;
  homeCurrency: CurrencyCode;
}): { effectiveRate: number; result: number } {
  const { hasTrip, isJpyMode, tripRate, fallbackRate, amount, direction } = input;
  const home = homeOf(input.homeCurrency);
  const effectiveRate = !hasTrip
    ? 0
    : isJpyMode
      ? 1
      : (tripRate > 0 ? tripRate : fallbackRateFor(fallbackRate, home));
  const result = !hasTrip ? 0 : isJpyMode ? roundDomesticInput(amount, home) : convert(amount, effectiveRate, direction);
  return { effectiveRate, result };
}

/**
 * 換算タブの保存。元の式：`converter.tsx:121`（`addEntry` の最初の4つの引数）。
 * 基準通貨には依存しない（国内の判定は `converterAmounts` と同じ `isJpyMode` を受け取り、国内の額は `converterAmounts` の
 * `result` が基準通貨の桁で丸め済み）
 */
export function converterSaveValues(input: {
  tripCurrency: CurrencyCode;
  isJpyMode: boolean;
  amount: number;
  result: number;
  effectiveRate: number;
}): SaveValues {
  const { tripCurrency, isJpyMode, amount, result, effectiveRate } = input;
  return { currency: tripCurrency, foreignAmount: isJpyMode ? result : amount, jpyAmount: result, rate: effectiveRate };
}

/**
 * ホーム（Web）の描画時のレート。元の式：`index.web.tsx:58-60`（`globalRate = rates[selectedCurrency] ?? 0`）
 * `fallbackRate` は `rates[記録の現地通貨]`（`entryLocalCurrency`・S11）を渡す。予備のレートは基準通貨が円の時だけ使う（§6・S1）
 */
export function webEntryRate(input: {
  /** 国内（現地通貨＝基準通貨）。画面は `isDomesticTrip(activeTrip)` */
  isJpyMode: boolean;
  tripRate: number;
  fallbackRate: number | undefined;
  homeCurrency: CurrencyCode;
}): number {
  const { isJpyMode, tripRate, fallbackRate } = input;
  const home = homeOf(input.homeCurrency);
  return isJpyMode ? 1 : (tripRate > 0 ? tripRate : fallbackRateFor(fallbackRate, home));
}

/**
 * 記録の現地通貨（ホームの換算・保存に使う通貨）。旅行があれば旅行の現地通貨（`base_currency`）、無ければ全体の設定の通貨。
 * ネイティブのホーム（`index.tsx` の `currencyForDisplay`）と Web のホームで同じ規則にする（設計書 §8・§12-2 S11）。
 * Web は以前、旅行があっても全体の設定の通貨（`selectedCurrency`）で保存し、旅行のレートを別の通貨の記録に使っていた
 */
export function entryLocalCurrency(
  activeTrip: { base_currency: CurrencyCode } | null | undefined,
  selectedCurrency: CurrencyCode,
): CurrencyCode {
  return activeTrip?.base_currency ?? selectedCurrency;
}

/**
 * ホーム（Web）の保存。元の式：`index.web.tsx:105-106`
 * 引数の `selectedCurrency` には、画面が `entryLocalCurrency`（旅行の現地通貨）を渡す（S11・2026-11-30。以前は全体の設定の
 * 通貨だった）。国内の時は基準通貨で保存する（基準通貨が円なら今の 'JPY'）
 */
export function webHomeSaveValues(input: {
  /** 国内（現地通貨＝基準通貨）。画面は `isDomesticTrip(activeTrip)` */
  isJpyMode: boolean;
  selectedCurrency: CurrencyCode;
  foreignAmount: number;
  jpyAmount: number;
  rate: number;
  homeCurrency: CurrencyCode;
}): SaveValues {
  const { isJpyMode, selectedCurrency, foreignAmount, jpyAmount, rate } = input;
  const home = homeOf(input.homeCurrency);
  const currencyToSave: CurrencyCode = isJpyMode ? home : selectedCurrency;
  return { currency: currencyToSave, foreignAmount, jpyAmount, rate };
}

/*
 * ■ 出所つきの保存（W-07・設計書 §4-2-4・§4-2-3・INV-12・T-FX-6）
 *   上の4つの関数は、切り出す前の式と同じ値を返すまま残す（`save-values-core.test.mjs` が `Object.is` で固定している）。
 *   画面の保存は、下の `…Resolved` を使う：**画面が描画で作った1つの `resolved`**（`resolveTripRate` の結果）を受け取り、
 *   4つの値と `provenance`（記録の出所の4列の元）を1つの戻り値で返す。
 *   - **この中で `resolveTripRate` を呼ばない・`now` を取らない**（型で固定：`now` を受け取る引数が無い。静的テストがこのファイルの import を見る）
 *   - **保存してよくなければ `null`**（呼び手は保存しない）：国内でなく、レートが `typeof rate === 'number' && Number.isFinite(rate) && rate > 0`
 *     でない時（`NaN`・`Infinity`・0・負・文字列。`rate <= 0` の比べ方では `NaN`・文字列が通る）、
 *     `resolved` の中が矛盾している時（`mode` と `provenance.source` が合わない・自動で日付か取得日時が無い）、
 *     記録の現地通貨が `resolved.basis.local` と違う時・`basis.local` が通貨の表に無い時（§4-2-1：`isCurrencyCode(basis.local)`）
 *   - 国内（`mode: 'domestic'`）の `provenance` は `{ source: 'none', … null }`・レートは 1（今の式と同じ）。
 *     手動は `resolved.provenance`（`manual`）。自動は `resolved.provenance`（`auto`・日付・出所・取得日時）。
 *     **別の組（L・H）の自動の値は `resolveTripRate` の R4 が 0・日付なしにする**ので、ここへ届いても `rate` が 0＝`null`（O-14・O-15）
 */

/** 4つの値と、記録の出所（`insertHistory` の `provenance`）。`addEntry` の最初の4つの引数と同じ並び＋出所 */
export interface SaveValuesWithProvenance extends SaveValues {
  provenance: RateProvenance;
}

/** レートとして保存してよい値か。**`rate <= 0` の比べ方では `NaN`・文字列が通ってしまう**ので、この形で書く（INV-12） */
export function isSavableRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0;
}

const NONE_PROVENANCE: RateProvenance = { source: 'none', date: null, provider: null, fetchedAt: null };
const MANUAL_PROVENANCE: RateProvenance = { source: 'manual', date: null, provider: null, fetchedAt: null };

/**
 * 保存する出所。`resolved` の中が矛盾していれば null。
 * 手動：`provenance.source === 'manual'` で細部が無い／自動：`source === 'auto'` で日付が実在・取得日時が時刻帯つき（出所は知らない値なら null）
 */
function provenanceFromResolved(resolved: ResolvedTripRate): RateProvenance | null {
  const p = resolved.provenance;
  if (resolved.mode === 'manual') {
    return p.source === 'manual' && p.date === null && p.provider === null && p.fetchedAt === null ? { ...MANUAL_PROVENANCE } : null;
  }
  if (resolved.mode === 'auto') {
    if (p.source !== 'auto' || ymdToUtcMs(p.date) === null || isoInstantToMs(p.fetchedAt) === null) return null;
    return { source: 'auto', date: p.date, provider: p.provider ?? null, fetchedAt: p.fetchedAt };
  }
  return null;
}

/**
 * 保存する出所を決める。`rate` は保存する（予備のレートを含む）レート。
 * - 国内：`rate` は見ない（保存の関数が 1 を使う）。出所は `none`
 * - それ以外：`rate` が保存してよい値でなければ null。`resolved.rate` が有効なら `rate` はそれと同じ値でなければ null（別の値を渡させない）。
 *   `resolved.rate` が無効（0）で `rate` が有効な時は、予備のレート（`exchange_rates`）を使った保存＝手動の旅行だけ（`fallbackRateForResolved`）。出所は `manual`
 */
function provenanceForSave(resolved: ResolvedTripRate, rate: unknown): RateProvenance | null {
  if (resolved.mode === 'domestic') return { ...NONE_PROVENANCE };
  if (!isSavableRate(rate)) return null;
  if (isSavableRate(resolved.rate)) return Object.is(rate, resolved.rate) ? provenanceFromResolved(resolved) : null;
  return resolved.mode === 'manual' && provenanceFromResolved(resolved) !== null ? { ...MANUAL_PROVENANCE } : null;
}

/** `resolved` の組（L・H）が、画面が保存しようとしている通貨と合うか。合わなければ null。国内かどうかも `basis` と `mode` で突き合わせる */
function basisFor(resolved: ResolvedTripRate | null | undefined, localToSave: unknown): { local: CurrencyCode; home: CurrencyCode } | null {
  if (resolved == null || typeof resolved !== 'object' || resolved.basis == null) return null;
  const local = resolved.basis.local;
  if (!isCurrencyCode(local) || localToSave !== local) return null;
  const home = homeOf(resolved.basis.home);
  if ((resolved.mode === 'domestic') !== (local === home)) return null;
  return { local, home };
}

/**
 * ホーム（ネイティブ）の保存（出所つき）。`resolved` は画面が描画で作った値。記録の現地通貨は `resolved.basis.local`（＝使用中の旅行の `base_currency`）。
 * 4つの値は `nativeHomeSaveValues` と同じ（レートには `resolved.rate` を入れる）。
 */
export function nativeHomeSaveValuesResolved(input: {
  resolved: ResolvedTripRate | null | undefined;
  foreignAmount: number;
  jpyAmount: number;
}): SaveValuesWithProvenance | null {
  const { resolved, foreignAmount, jpyAmount } = input;
  const local = resolved?.basis?.local;
  const b = basisFor(resolved, local);
  if (resolved == null || b === null) return null;
  const provenance = provenanceForSave(resolved, resolved.rate);
  if (provenance === null) return null;
  const values = nativeHomeSaveValues({ baseCurrency: b.local, manualRate: resolved.rate, foreignAmount, jpyAmount, homeCurrency: b.home });
  return { ...values, provenance };
}

/**
 * 換算タブの保存（出所つき）。`effectiveRate` は `converterAmounts` の結果（旅行のレートが 0 の手動の旅行は予備のレート）。
 * 国内の保存のレートは 1（`effectiveRate` が違っても 1）。
 */
export function converterSaveValuesResolved(input: {
  resolved: ResolvedTripRate | null | undefined;
  tripCurrency: CurrencyCode;
  amount: number;
  result: number;
  effectiveRate: number;
}): SaveValuesWithProvenance | null {
  const { resolved, tripCurrency, amount, result, effectiveRate } = input;
  const b = basisFor(resolved, tripCurrency);
  if (resolved == null || b === null) return null;
  const isDomestic = resolved.mode === 'domestic';
  const provenance = provenanceForSave(resolved, effectiveRate);
  if (provenance === null) return null;
  const values = converterSaveValues({ tripCurrency, isJpyMode: isDomestic, amount, result, effectiveRate: isDomestic ? 1 : effectiveRate });
  return { ...values, provenance };
}

/**
 * ホーム（Web）の保存（出所つき）。`rate` は `webEntryRate` の結果（旅行のレートが 0 の手動の旅行は予備のレート）。
 * `selectedCurrency` は `entryLocalCurrency`（旅行があれば旅行の現地通貨）で、`resolved.basis.local` と同じでなければ null。
 */
export function webHomeSaveValuesResolved(input: {
  resolved: ResolvedTripRate | null | undefined;
  selectedCurrency: CurrencyCode;
  foreignAmount: number;
  jpyAmount: number;
  rate: number;
}): SaveValuesWithProvenance | null {
  const { resolved, selectedCurrency, foreignAmount, jpyAmount, rate } = input;
  const b = basisFor(resolved, selectedCurrency);
  if (resolved == null || b === null) return null;
  const isDomestic = resolved.mode === 'domestic';
  const provenance = provenanceForSave(resolved, rate);
  if (provenance === null) return null;
  const values = webHomeSaveValues({ isJpyMode: isDomestic, selectedCurrency, foreignAmount, jpyAmount, rate: isDomestic ? 1 : rate, homeCurrency: b.home });
  return { ...values, provenance };
}
