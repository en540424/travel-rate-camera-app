/**
 * 換算の表示（スマートカメラ・翻訳タブの写真翻訳・カメラ翻訳）を出すか・どう書くかの純粋な関数（GX-09 U1・設計書 §4-4・§4-5）。
 *
 * 旅行の基準通貨（H）で出す。「出す／出さない」は `planConversionDisplay` の1か所で決め、3つの入口がそれを通る
 * （円だけを前提にした今までの門を置き換えた形）。額は「旅行の現地通貨（L）の価格 × その旅行のレート」を H の書式で書いた物だけで、
 * 保存の関数（`runSaveEntryFlow`・`deriveEntryAmounts`）は呼ばない（表示の関数と保存の関数は互いに呼ばない・INV-GX09-02）。
 * react-native・expo・ネイティブの module を import しない（`node --test` から直接読む）。
 */
import { type CurrencyCode, isCurrencyCode } from '@/constants/currencies';
import type { MessageKey } from '@/i18n/dict/index';
import { convert } from '@/utils/currency';
import { type RateLabels, formatHomeAmount, formatTripRate } from '@/utils/format';

export type ConversionContext = {
  /** 旅行の L（旅行なしは画面で選んだ通貨） */
  local: CurrencyCode;
  /** 旅行の `target_currency` の生の値（旅行なしは undefined）。正規化済みの値ではなく生の値を渡す（読めない値を出さないため） */
  homeRaw: unknown;
  /** 画面が保存にも使うレート（1 L あたりの H） */
  rate: number | null | undefined;
  /** 'jpy_table'＝旅行なしの予備の表（円を軸にしたレート）。H が円の時だけ使ってよい */
  rateAxis: 'trip' | 'jpy_table';
};

export type ConversionDisplayPlan =
  | { kind: 'hidden'; reason: 'no_context' | 'domestic' | 'currency_mismatch' | 'unknown_home' | 'axis_mismatch' }
  | { kind: 'no_rate'; local: CurrencyCode; home: CurrencyCode }
  | { kind: 'show'; local: CurrencyCode; home: CurrencyCode; rate: number };

/** 画面の部品へ渡す形（hidden は呼ぶ側で null にする） */
export type ShownConversion = Extract<ConversionDisplayPlan, { kind: 'show' | 'no_rate' }>;

/** 部品へ渡す形に絞る（hidden は null） */
export function shownConversion(plan: ConversionDisplayPlan): ShownConversion | null {
  return plan.kind === 'hidden' ? null : plan;
}

/**
 * 表示用に基準通貨の生の値を読む。null・undefined（旅行なし・列の欠け）は円、通貨の表にある文字列はそのまま、
 * それ以外（空・小文字・空白つき・表に無い値・数・オブジェクト）は null（読めない＝出さない）
 */
export function readDisplayHome(homeRaw: unknown): CurrencyCode | null {
  if (homeRaw === null || homeRaw === undefined) return 'JPY';
  return isCurrencyCode(homeRaw) ? homeRaw : null;
}

/**
 * 換算の表示を出すかどうか。順は上から（最初に当たった物）：
 * 文脈なし → 基準通貨が読めない → 国内（L＝H）→ 価格の通貨が L と違う → 予備の円のレートを円以外に使う → レートが不正 → 出す
 */
export function planConversionDisplay(ctx: ConversionContext | null, priceCurrency: CurrencyCode): ConversionDisplayPlan {
  if (ctx == null || !isCurrencyCode(ctx.local)) return { kind: 'hidden', reason: 'no_context' };
  const home = readDisplayHome(ctx.homeRaw);
  if (home == null) return { kind: 'hidden', reason: 'unknown_home' };
  if (ctx.local === home) return { kind: 'hidden', reason: 'domestic' };
  if (priceCurrency !== ctx.local) return { kind: 'hidden', reason: 'currency_mismatch' };
  if (ctx.rateAxis === 'jpy_table' && home !== 'JPY') return { kind: 'hidden', reason: 'axis_mismatch' };
  const rate = ctx.rate;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return { kind: 'no_rate', local: ctx.local, home };
  return { kind: 'show', local: ctx.local, home, rate };
}

/**
 * 基準通貨の額の文字列（「約」を付ける前）。plan が show でない・額×レートが有限でない・`requirePositive` で 0 以下は null
 * （呼ぶ側が「レート未設定」の文を出す）。基準通貨が円の時は円の書式の関数と同じ文字列
 */
export function formatConversionAmount(amount: number, plan: ConversionDisplayPlan, opts: { requirePositive: boolean }): string | null {
  if (plan.kind !== 'show') return null;
  const value = convert(amount, plan.rate, 'TO_JPY');
  if (!Number.isFinite(value)) return null;
  if (opts.requirePositive && !(value > 0)) return null;
  return formatHomeAmount(value, plan.home);
}

/**
 * レートの行。hidden は null。no_rate は「レート未設定」の文（レートを持たないので書式の関数を呼ばない）。
 * show は旅行のレートの書式（基準通貨が円なら今のレートの行と同じ）
 */
export function formatConversionRateLine(plan: ConversionDisplayPlan, labels: RateLabels): string | null {
  if (plan.kind === 'hidden') return null;
  if (plan.kind === 'no_rate') return labels.rateUnset;
  return formatTripRate(plan.rate, plan.local, plan.home, labels);
}

// MARK: - スマートカメラの形（設計書 §4-5）

export type SmartCameraMode = 'both' | 'translate' | 'convert' | 'off';

/**
 * スマートカメラの切り替え・案内の形。translate＝翻訳を出す形か、conversion＝換算の表示の可否の種類
 * （show・no_rate は「換算あり」、hidden・null は「なし」。値札を読めない通貨は呼ぶ側が null を渡す）
 */
export function smartCameraMode(input: {
  translate: boolean;
  conversion: ConversionDisplayPlan['kind'] | null;
}): SmartCameraMode {
  const convertible = input.conversion === 'show' || input.conversion === 'no_rate';
  if (input.translate) return convertible ? 'both' : 'translate';
  return convertible ? 'convert' : 'off';
}

export type SmartCameraLabels = {
  a11y: MessageKey;
  on: MessageKey;
  off: MessageKey;
  hint: MessageKey;
  params: { currency?: string };
};

/**
 * 形に合った切り替え・案内の文言のキー。翻訳と換算の形で基準通貨が円なら今のキー（円の文言を変えない）、
 * 円以外なら `{currency}`（通貨コード）入りのキー。翻訳だけの形は通貨を入れない。
 * 換算だけの形（`convert`）は専用のキー（`*.convertOnly`）で、基準通貨が円でも `{currency}`（通貨コード）を入れる
 * （「翻訳と換算」の形だけが今の円のキーを使う・設計書 §2-5 の 1）
 */
export function smartCameraLabels(mode: 'both' | 'translate' | 'convert', home: CurrencyCode): SmartCameraLabels {
  if (mode === 'convert') {
    return {
      a11y: 'smartCamera.toggle.a11y.convertOnly',
      on: 'smartCamera.toggle.on.convertOnly',
      off: 'smartCamera.toggle.off.convertOnly',
      hint: 'smartCamera.hint.convertOnly',
      params: { currency: home },
    };
  }
  if (mode === 'translate') {
    return {
      a11y: 'smartCamera.toggle.a11y.translateOnly',
      on: 'smartCamera.toggle.on.translateOnly',
      off: 'smartCamera.toggle.off.translateOnly',
      hint: 'smartCamera.hint.translateOnly',
      params: {},
    };
  }
  if (home === 'JPY') {
    return {
      a11y: 'smartCamera.toggle.a11y',
      on: 'smartCamera.toggle.on',
      off: 'smartCamera.toggle.off',
      hint: 'smartCamera.hint',
      params: {},
    };
  }
  return {
    a11y: 'smartCamera.toggle.a11y.home',
    on: 'smartCamera.toggle.on.home',
    off: 'smartCamera.toggle.off.home',
    hint: 'smartCamera.hint.home',
    params: { currency: home },
  };
}

/**
 * スマートカメラの層が使う切り替え・案内の文言。形（`smartCameraMode`）で選ぶ：
 * 翻訳と換算（both）・換算だけ（convert・専用のキー）・翻訳だけ（translate。換算なしの時と、層を出さない off の時の既定）。
 * 基準通貨が無い時の既定は円（画面側に通貨コードを書かない）
 */
export function smartCameraToggleLabels(conversion: ShownConversion | null, translate = true): SmartCameraLabels {
  const mode = smartCameraMode({ translate, conversion: conversion?.kind ?? null });
  return smartCameraLabels(mode === 'both' ? 'both' : mode === 'convert' ? 'convert' : 'translate', conversion?.home ?? 'JPY');
}

// MARK: - 表示の文字列（画面は組み立てず、ここで作った文字列を出すだけ・GX-09 U1 の検品の指摘 U1-1）

/** 辞書を引く関数（アプリの `t` と同じ形。画面の部品が渡す） */
export type ConversionTranslate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/**
 * 換算の表示の面。額が 0 以下の時の扱いと、文の包み方が違う：
 * - `smartCamera`：有限なら出す（0 も出す）・「約¥2,038」／「レート未設定」
 * - `liveTranslation`：額が正の時だけ出す・「約¥2,038」／「レート未設定」
 * - `photo`：額が正の時だけ出す・「（約¥2,038）」／「（レート未設定）」
 */
export type ConversionSurface = 'smartCamera' | 'liveTranslation' | 'photo';

export type ConversionText = {
  /** 画面に出す文（「約」・括弧・「レート未設定」を含む） */
  text: string;
  /** 額を書けたか（false は「レート未設定」の文。見た目を変える） */
  resolved: boolean;
};

/**
 * 1つの価格に付ける換算の文。換算の表示を出さない（conversion が null）時は null（行ごと出さない）。
 * 額を書けない時（レート未設定・額が不正）は「レート未設定」の文。「約」は辞書のキー（`smartCamera.approxJpy`）で付ける
 */
export function conversionText(
  amount: number,
  conversion: ShownConversion | null,
  surface: ConversionSurface,
  tr: ConversionTranslate,
): ConversionText | null {
  if (conversion == null) return null;
  const home = formatConversionAmount(amount, conversion, { requirePositive: surface !== 'smartCamera' });
  if (home == null) return { text: tr(surface === 'photo' ? 'photoTranslation.price.noRate' : 'converter.rateUnset'), resolved: false };
  const approx = tr('smartCamera.approxJpy', { amount: home });
  return { text: surface === 'photo' ? tr('photoTranslation.price.jpyWrap', { jpy: approx }) : approx, resolved: true };
}

/** カメラ翻訳の「見えている価格」の一覧の見出し。基準通貨が円なら今の文、円以外は `{currency}` 入りの文 */
export function conversionListTitle(conversion: ShownConversion, tr: ConversionTranslate): string {
  return conversion.home === 'JPY' ? tr('liveTranslation.list.prices') : tr('liveTranslation.list.pricesHome', { currency: conversion.home });
}
