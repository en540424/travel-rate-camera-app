import type { CurrencyCode } from '@/constants/currencies';
import { CURRENCIES, isLegacyCurrency } from '@/constants/currencies';
import { type AxisUnits, formatAxisLabels } from '@/utils/analytics-core';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';
import { decimalsOf, describeRate, formatMoney, formatRateNumber, joinSymbolAndAmount, roundMoney } from '@/utils/money-core';
import {
  applySeparators,
  DEFAULT_SEPARATORS,
  GROUPING_CHARS,
  type NumberSeparators,
  normalizeSeparators,
} from '@/utils/region-format-core';

const NO_CONVERSION = '変換なし';
const RATE_UNSET = 'レート未設定';

/**
 * レートの表示の文言（GX-08）。画面は `useRateLabels()`（表示言語の辞書）を渡す。省略時は今の日本語
 * （このモジュールは辞書を import しない。node のテストから直接読むため）
 */
export type RateLabels = { noConversion: string; rateUnset: string };
const JA_RATE_LABELS: RateLabels = { noConversion: NO_CONVERSION, rateUnset: RATE_UNSET };

/* ───────────── 表示の桁区切り・小数点（GX-18 G3・2026-12-03） ─────────────
 * 設計書 `design/gx18-locale-formats-design-2026-12.md` §4-5・D15。金額・レートの表示は、今の `en-US`・`ja-JP` の出力（`,` が桁区切り・
 * `.` が小数点）の数の部分だけを `applySeparators` で地域の区切りへ置き換える（記号・単位・`NaN` には触れない）。
 * **区切りを決めるのは `src/i18n/region-format.ts` がモジュールの読み込みの時に1回だけ呼ぶ `setDisplaySeparators`**（`SHOW_REGIONAL_FORMATS ||
 * DEV_MULTILINGUAL_PREVIEW` が真の時だけ端末の値。偽の間は呼ばれない＝既定の `.`・`,` のまま＝変更前と1文字も変わらない：INV-GX18-03）。
 * 動いている間には呼ばない（React Compiler が `formatJpy(amount)` を引数だけでメモ化するので、後から変えても画面が古いまま残る）。
 */
let displaySeparators: NumberSeparators = DEFAULT_SEPARATORS;

/** 表示の区切りを決める（`region-format.ts` のモジュールの最上位から1回だけ。他から呼ばない）。不正な値は既定へ */
export function setDisplaySeparators(separators: NumberSeparators): void {
  displaySeparators = normalizeSeparators(separators?.decimal, separators?.grouping);
}

/** 今の表示の区切り（既定は `.`・`,`） */
export function getDisplaySeparators(): NumberSeparators {
  return displaySeparators;
}

/* ───────────── 書式の関数を通らない数字（GX-18 G3b・2026-12-04） ─────────────
 * 設計書 §5 G3b・INV-GX18-03 (a)。カレンダーの外貨・レートの設定の換算の例・OCR の価格の候補・Pro+ の地図の距離は、書式の関数を通らず
 * 数を直に文字へしていた。**公開フラグ（`SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`）が偽の間は、今の式をそのまま使う**
 * （引数なしの `toLocaleString()` を含む＝端末の既定のロケールに任せる今の動きのまま。日本以外の地域の今の利用者の表示を変えない）。
 * 真の時だけ、`en-US` の出力（小数3桁まで）の数の部分を表示の区切りへ置き換える（ロケールを渡さない `toLocaleString()` を残さない）。
 * 真かどうかは `region-format.ts` がモジュールの読み込みの時に1回だけ `setRegionalFormatsEnabled(true)` で伝える（偽の間は呼ばれない）。
 * `format.ts` が `@/config/feature-flags`（`__DEV__` を使う）を import すると、node のテストから直接読めなくなるため、フラグは引数でなくここで受ける。
 */
let regionalFormatsEnabled = false;

/** 地域の書式が有効か（`region-format.ts` のモジュールの最上位から、有効の時に1回だけ。他から呼ばない） */
export function setRegionalFormatsEnabled(enabled: boolean): void {
  regionalFormatsEnabled = enabled === true;
}

/** 地域の書式が有効か */
export function getRegionalFormatsEnabled(): boolean {
  return regionalFormatsEnabled;
}

/**
 * 通貨の桁にそろえない、数だけの表示（カレンダーの記録の外貨）。例：`12.5`・`15,000`・`1234.568`
 * - フラグが偽：`n.toLocaleString()`（**引数なし**＝今の式のまま）
 * - フラグが真：`n.toLocaleString('en-US', { maximumFractionDigits: 3 })` の数の部分を表示の区切りへ
 * 記号は呼ぶ側が `joinSymbolAndAmount` でつなぐ。
 */
export function formatPlainAmount(n: number): string {
  if (!regionalFormatsEnabled) return n.toLocaleString();
  return applySeparators(n.toLocaleString('en-US', { maximumFractionDigits: 3 }), displaySeparators);
}

/**
 * 小数2桁の例の表示（レートの設定の換算の例の外貨）。例：`12.50`。フラグが偽の間は表示の区切りが既定（恒等）なので `n.toFixed(2)` と同じ。
 */
export function formatFixed2Amount(n: number): string {
  return applySeparators(n.toFixed(2), displaySeparators);
}

/**
 * すでに文字になった数（OCR の価格の候補 `12.50`・Pro+ の地図の距離 `1.2 km`）の数の部分だけを表示の区切りへ置き換える。
 * 形が「記号など ＋ 数字（と小数点）の連なり ＋ 単位など」でなければ何もしない（`1,234` のように桁区切りを含む文字は触らない）。
 * 既定の区切りの間（フラグが偽の間を含む）は恒等写像で、文字列は変わらない。
 */
export function formatDisplayNumberText(text: string): string {
  const m = /^([^\d.,]*)(\d+(?:\.\d+)?)([^\d.,]*)$/.exec(text);
  if (!m) return text;
  return `${m[1]}${applySeparators(m[2], displaySeparators)}${m[3]}`;
}

/**
 * JPY金額を日本円表示にフォーマット
 * 例: 1980 → "¥1,980"
 */
export function formatJpy(amount: number): string {
  const rounded = Math.round(amount);
  return `¥${applySeparators(rounded.toLocaleString('ja-JP'), displaySeparators)}`;
}

/**
 * 外貨金額を通貨記号付きでフォーマット
 * 例: formatForeign(12.99, 'USD') → "$12.99"
 */
export function formatForeign(amount: number, code: CurrencyCode): string {
  const currency = CURRENCIES[code];
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: currency.decimals,
    maximumFractionDigits: currency.decimals,
  });
  return joinSymbolAndAmount(currency, applySeparators(formatted, displaySeparators));
}

/**
 * 追加の通貨（表の先頭7つ以外）で、小数2桁だと有効数字が足りなくなる小さいレートの上限。
 * VND（約 0.0062）・IDR（約 0.0095）の「1 VND = ¥0.01」を「¥0.0062」と出すため。
 * 今の7通貨は対象外（KRW→JPY は約 0.1 で、0.1 未満〈0.0915 など〉も今の表示〈2桁〉のまま。currencies-golden.json が固定している）
 */
const EXTRA_CURRENCY_SMALL_RATE_BELOW = 0.1;

/**
 * レート表示
 * 例: formatRate(152.5, 'USD') → "1 USD = ¥152.50"
 */
export function formatRate(ratePerUnit: number, code: CurrencyCode, labels: RateLabels = JA_RATE_LABELS): string {
  if (code === 'JPY') return labels.noConversion;
  if (ratePerUnit <= 0) return labels.rateUnset;
  // 小数2桁で 0.00 になる小さいレート（0.005 未満）だけ有効数字3桁で出す（Human 決定 H-GX10 の条件8：表示の丸めで 0 にしない）。
  // 0.005 以上は今の表示のまま。ただし追加の通貨（VND・IDR など）は 0.1 未満を有効数字3桁で出す
  // （2桁だと 0.0062 が「¥0.01」と粗くなる。W-03 独立検品の指摘 C1）。今の7通貨は 0.005 以上は今のまま
  if (ratePerUnit < 0.005 || (!isLegacyCurrency(code) && ratePerUnit < EXTRA_CURRENCY_SMALL_RATE_BELOW)) {
    return `1 ${code} = ¥${applySeparators(ratePerUnit.toLocaleString('ja-JP', { maximumSignificantDigits: 3 }), displaySeparators)}`;
  }
  return `1 ${code} = ¥${applySeparators(ratePerUnit.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), displaySeparators)}`;
}

/**
 * 数字入力文字列を数値にパース（不正値は0）
 */
export function parseInputAmount(input: string): number {
  const n = parseFloat(input);
  return isFinite(n) && n >= 0 ? n : 0;
}

/* ───────────── 基準通貨の表示（GX-06 S2・S3・2026-11-30） ─────────────
 * 設計書 `design/gx05-home-currency-design.md` §6・§12-2 S2・S3。基準通貨（旅行の `target_currency`・記録の
 * `home_currency`）を受け取り、**円の時は今の関数をそのまま呼ぶ**（円の表示は1文字も変わらない。TEST_CHECKLIST #106 は
 * 円以外の表示を利用者に出す C4 の前提）。円以外の時だけ `money-core` の `formatMoney`・`describeRate` を使う。
 * 基準通貨は `normalizeHomeCurrency` を通す（通貨の表〈33通貨〉に無い値・未指定は 'JPY'）。表示だけの関数で、保存値・レートは変えない。
 */

/** 基準通貨の額。円は `formatJpy`（`¥1,980`）、それ以外は `formatMoney`（`$12.99`・`₩15,000`・`NT$120`） */
export function formatHomeAmount(amount: number, homeCurrency: unknown): string {
  const home = normalizeHomeCurrency(homeCurrency);
  return home === 'JPY' ? formatJpy(amount) : formatMoney(amount, home, displaySeparators);
}

/**
 * ホームの換算ヒーローで、外貨額とレートを1行にまとめる大きさか（S2・表示の判定だけ）。
 * 円は今の式のまま（整数に丸めて6桁以上＝10万円以上）。円以外は書式化した文字列が `¥100,000` と同じ8文字以上
 * （`$1,234.56`・`₩100,000`）。額が0以下・不正なら false
 */
export function isLargeHomeAmount(amount: number, homeCurrency: unknown): boolean {
  if (!(amount > 0)) return false;
  const home = normalizeHomeCurrency(homeCurrency);
  if (home === 'JPY') return Math.round(amount).toString().length >= 6;
  return formatMoney(amount, home).length >= 8;
}

/** 基準通貨の記号（円は '¥'）。円の記号の直書き（`'¥'`・`'¥—'`）の置き換えに使う */
export function homeSymbol(homeCurrency: unknown): string {
  return CURRENCIES[normalizeHomeCurrency(homeCurrency)].symbol;
}

/**
 * 旅行・記録のレートの表示。基準通貨が円なら今の `formatRate`（`1 USD = ¥152.50`・JPY は「変換なし」）。
 * 円以外は、国内（現地通貨＝基準通貨）なら「変換なし」、レートが0以下・不正なら「レート未設定」、
 * それ以外は `describeRate` の数が1以上になる向き（`1 USD = 1,370 KRW`）
 */
export function formatTripRate(rate: number, local: CurrencyCode, homeCurrency: unknown, labels: RateLabels = JA_RATE_LABELS): string {
  const home = normalizeHomeCurrency(homeCurrency);
  if (home === 'JPY') return formatRate(rate, local, labels);
  if (local === home) return labels.noConversion;
  return describeRate(local, home, rate, 'readable', displaySeparators)?.text ?? labels.rateUnset;
}

/**
 * 旅行一覧・切り替えの短いレート表示（今の `¥${manual_rate}` の直書き）。基準通貨が円なら今の形のまま（`¥152.5`・
 * レート0は `¥0`）。円以外は `describeRate` の文（説明できないレートは「レート未設定」）。国内の判定は呼ぶ側（「国内」の表示）
 *
 * `source`（W-07・設計書 §4-2-3「自動の値の表示」）：`'auto'`（`resolved.provenance.source === 'auto'`）かつ基準通貨が円の時だけ、
 * 数を `formatRateNumber` で丸める（自動の値＝クロスレートは `152.37894736842105` のように長いため）。**省略（`'manual'`）の出力は今までと1文字も変わらない**
 */
export function formatShortRate(
  rate: number,
  local: CurrencyCode,
  homeCurrency: unknown,
  labels: RateLabels = JA_RATE_LABELS,
  source: 'manual' | 'auto' = 'manual',
): string {
  const home = normalizeHomeCurrency(homeCurrency);
  if (home === 'JPY') return `¥${source === 'auto' ? formatRateNumber(rate, displaySeparators) : applySeparators(String(rate), displaySeparators)}`;
  return describeRate(local, home, rate, 'readable', displaySeparators)?.text ?? labels.rateUnset;
}

/**
 * 旅行の作成完了・設定のレートの行（今の `` `1 ${local} = ¥${manual_rate}` ``）。基準通貨が円なら今の形のまま
 * （`manual_rate` を丸めずに出す）。円以外は `formatTripRate`（設計書 §6：`¥${manual_rate}` の直書きを1つの関数へ）。
 * `source: 'auto'` の扱いは `formatShortRate` と同じ（円の時だけ `formatRateNumber` で丸める。省略の出力は今までと同じ）
 */
export function formatManualRate(
  rate: number,
  local: CurrencyCode,
  homeCurrency: unknown,
  labels: RateLabels = JA_RATE_LABELS,
  source: 'manual' | 'auto' = 'manual',
): string {
  const home = normalizeHomeCurrency(homeCurrency);
  if (home === 'JPY') return `1 ${local} = ¥${source === 'auto' ? formatRateNumber(rate, displaySeparators) : applySeparators(String(rate), displaySeparators)}`;
  return formatTripRate(rate, local, home, labels);
}

/**
 * 金額の入力欄に入れる通貨（`amountKeyboard` と小数の桁の検査で同じ通貨を使う・2026-12-02）。
 * 国内・`inputCurrency` が無い・通貨の表に無い時は基準通貨、それ以外は `inputCurrency`
 * （画面は順方向なら現地通貨、逆換算なら基準通貨を渡す）
 */
export function amountInputCurrency(isDomestic: boolean, homeCurrency: unknown, inputCurrency?: string): CurrencyCode {
  const home = normalizeHomeCurrency(homeCurrency);
  return isDomestic || inputCurrency == null || !Object.prototype.hasOwnProperty.call(CURRENCIES, inputCurrency)
    ? home
    : (inputCurrency as CurrencyCode);
}

/** 金額の入力欄で許す小数の桁（入れる通貨の桁。USD 2・JPY/KRW/TWD 0） */
export function amountInputDecimals(isDomestic: boolean, homeCurrency: unknown, inputCurrency?: string): number {
  return decimalsOf(amountInputCurrency(isDomestic, homeCurrency, inputCurrency));
}

/**
 * 金額を、その通貨の金額欄へ入れる文字列にする（通貨の桁で四捨五入・「.」の小数。例 KRW 9090.909… → "9091"、USD 12.3456 → "12.35"）。
 * 換算タブの「この金額をカメラ入力に使う」が使う（以前は通貨によらず小数2桁で、0桁の通貨はカメラで桁超過の入力になった・2026-12-02 監査 B1）
 */
export function amountTextForInput(amount: number, code: CurrencyCode): string {
  return roundMoney(Number.isFinite(amount) ? amount : 0, code).toFixed(decimalsOf(code));
}

/**
 * 金額の入力欄のキーボード（S2）。入れる通貨（国内・逆換算は基準通貨、順方向は現地通貨＝`inputCurrency`）の桁で決める：
 * 0桁の通貨（JPY・KRW・TWD・HUF・IDR・VND）は数字だけ、それ以外は小数点付き。`inputCurrency` が無い・通貨の表に無い時は基準通貨。
 * 2026-12-02（DEV旅レートの実機）：以前は基準通貨が円の旅行だけ「外貨の旅行は順方向も逆換算も小数点付き」の旧式のままだったが、
 * 同日から小数は入れる通貨の桁までになり（`amountInputDecimals`）、円の逆換算・KRW・TWD では「.」を押しても数字が入らない
 * （押すと一瞬出て消える）状態だった。キーボードも小数の桁と同じ通貨で決める（基準通貨が円以外と同じ式）
 */
export function amountKeyboard(
  isDomestic: boolean,
  homeCurrency: unknown,
  inputCurrency?: string,
): { keyboardType: 'number-pad' | 'decimal-pad'; inputMode: 'numeric' | 'decimal' } {
  const integer = decimalsOf(amountInputCurrency(isDomestic, homeCurrency, inputCurrency)) === 0;
  return integer
    ? { keyboardType: 'number-pad', inputMode: 'numeric' }
    : { keyboardType: 'decimal-pad', inputMode: 'decimal' };
}

/**
 * 分析の縦棒グラフの縦軸の目盛り（上端・半分・0）を基準通貨で（GX-06 S4）。
 * - 円：今の `formatAxisLabels`（`¥40,000`・`¥15万`・`¥3億`）をそのまま返す（円の表示は1文字も変わらない）
 * - 円以外：記号＋桁区切りの数（小数は通貨の桁まで・末尾の0は付けない。万・億の短縮はしない）。例：USD 15 → `$15`/`$7.5`/`$0`。
 *   0桁の通貨（KRW・TWD）は半分の目盛りが整数に丸まることがある（₩15 の半分 → `₩8`）
 */
export function formatAxisLabelsForHome(
  axisMax: number,
  homeCurrency: unknown,
  /** 円の短縮の単位（GX-08・表示言語の辞書から）。省略時は日本語の「万・億」。円以外では使わない */
  units?: AxisUnits,
): { top: string; half: string; zero: string } {
  const home = normalizeHomeCurrency(homeCurrency);
  if (home === 'JPY') return formatAxisLabels(axisMax, units, (numberText) => applySeparators(numberText, displaySeparators));
  const currency = CURRENCIES[home];
  const label = (value: number) =>
    joinSymbolAndAmount(
      currency,
      applySeparators(
        (Number.isFinite(value) && value > 0 ? value : 0).toLocaleString('en-US', {
          minimumFractionDigits: 0,
          maximumFractionDigits: currency.decimals,
        }),
        displaySeparators,
      ),
    );
  const top = Number.isFinite(axisMax) && axisMax > 0 ? axisMax : 0;
  return { top: label(top), half: label(top / 2), zero: label(0) };
}

/** 縦軸の目盛りの幅の基準（円・今の幅）。`SpendBarChart` の縦軸と同じ値 */
export const AXIS_BASE_WIDTH = 52;
/** 円以外で目盛りが長い時に広げる幅の上限（これを超える分は `adjustsFontSizeToFit` で縮める） */
const AXIS_MAX_WIDTH = 96;
/** 目盛りの文字の左の余白（`yLabel.left`）と右の余裕 */
const AXIS_LABEL_PADDING = 6 + 4;

const isDigit = (ch: string | undefined): boolean => ch != null && ch >= '0' && ch <= '9';

/**
 * 10pt・太さ600・等幅数字の目盛りの文字の幅の見積もり（数字 6.2・「,」「.」 3・記号などその他 7。やや多めに見る）。
 * （GX-18 G3・M6）桁区切りに使う他の文字（細い空白・改行しない空白・アポストロフィなど。`GROUPING_CHARS`）も、**数字と数字の間にある時は**
 * 「,」「.」と同じ幅 3 と数える。区切りを変えても幅の見積もりが変わらないようにするため（空白の `₩1 500 000` が `₩1,500,000` より広く見積もられない）。
 * 数字の間でない改行しない空白（`CHF 12.50` の記号と数の間・`1,234 zł` の数と記号の間）は今のまま 7（既定の書式の幅を変えない）。
 */
function estimateAxisLabelWidth(label: string): number {
  const chars = [...label];
  let width = 0;
  chars.forEach((ch, i) => {
    if (isDigit(ch)) width += 6.2;
    else if (ch === ',' || ch === '.') width += 3;
    else if (GROUPING_CHARS.includes(ch) && isDigit(chars[i - 1]) && isDigit(chars[i + 1])) width += 3;
    else width += 7;
  });
  return width;
}

/**
 * 縦軸の目盛りの列の幅（GX-06 S4・SF2）。
 * - 円（未指定・通貨の表〈33通貨〉に無い値を含む）：今の `AXIS_BASE_WIDTH`（52）のまま。ラベルの長さを見ない
 * - 円以外：最も長い目盛りが収まる幅へ広げる（`₩1,500,000`・`NT$150,000` など）。基準より狭くはしない・上限あり
 */
export function axisWidthForHome(
  labels: { top: string; half: string; zero: string },
  homeCurrency: unknown,
): number {
  if (normalizeHomeCurrency(homeCurrency) === 'JPY') return AXIS_BASE_WIDTH;
  const longest = Math.max(
    estimateAxisLabelWidth(labels.top),
    estimateAxisLabelWidth(labels.half),
    estimateAxisLabelWidth(labels.zero),
  );
  return Math.min(AXIS_MAX_WIDTH, Math.max(AXIS_BASE_WIDTH, Math.ceil(longest + AXIS_LABEL_PADDING)));
}

/**
 * 縦軸の上端（`niceAxisMax` の結果）を基準通貨に合わせる（GX-06 S4・SF2）。
 * 0桁の通貨（円以外：KRW・TWD）で上端が奇数の整数（1・3・5・15）だと、半分の目盛りが整数に丸まる（₩15 の半分 → ₩8）ので、
 * 偶数へ切り上げて半分を整数にする（1→2・3→4・5→6・15→16）。円・小数の通貨・偶数・整数でない値はそのまま
 */
export function axisMaxForHome(axisMax: number, homeCurrency: unknown): number {
  const home = normalizeHomeCurrency(homeCurrency);
  if (home === 'JPY' || CURRENCIES[home].decimals !== 0) return axisMax;
  return Number.isInteger(axisMax) && axisMax > 0 && axisMax % 2 === 1 ? axisMax + 1 : axisMax;
}
