import type { MessageKey } from '@/i18n/dict/index';

export type CurrencyCode = 'USD' | 'KRW' | 'TWD' | 'THB' | 'EUR' | 'GBP' | 'JPY';

export interface Currency {
  code: CurrencyCode;
  /** 英語の正式名（検索の対象。表示言語での名前は `getCurrencyName`＝辞書キー `currency.name.<コード>`） */
  name: string;
  symbol: string;
  /** 小数点以下の表示桁数 */
  decimals: number;
  flag: string;
}

export const CURRENCIES: Record<CurrencyCode, Currency> = {
  USD: { code: 'USD', name: 'US Dollar', symbol: '$',  decimals: 2, flag: '🇺🇸' },
  KRW: { code: 'KRW', name: 'Korean Won', symbol: '₩',  decimals: 0, flag: '🇰🇷' },
  TWD: { code: 'TWD', name: 'Taiwan Dollar', symbol: 'NT$', decimals: 0, flag: '🇹🇼' },
  THB: { code: 'THB', name: 'Thai Baht', symbol: '฿',  decimals: 2, flag: '🇹🇭' },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€',  decimals: 2, flag: '🇪🇺' },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£',  decimals: 2, flag: '🇬🇧' },
  JPY: { code: 'JPY', name: 'Japanese Yen', symbol: '¥',  decimals: 0, flag: '🇯🇵' },
};

/** 通貨コード → 表示名の辞書キー（表示言語での名前。`t(CURRENCY_NAME_KEYS[code])`） */
export const CURRENCY_NAME_KEYS: Record<CurrencyCode, MessageKey> = {
  USD: 'currency.name.USD',
  KRW: 'currency.name.KRW',
  TWD: 'currency.name.TWD',
  THB: 'currency.name.THB',
  EUR: 'currency.name.EUR',
  GBP: 'currency.name.GBP',
  JPY: 'currency.name.JPY',
};

/** 通貨の表示名を引く。`t` は画面の `useT()` の `t`（ここでは `useT`/`getT` を呼ばない）。表示専用で、保存・計算には使わない */
export function getCurrencyName(code: CurrencyCode, t: (key: MessageKey) => string): string {
  return t(CURRENCY_NAME_KEYS[code]);
}

/**
 * 通貨選択の検索。コード・英語の正式名・渡した全ての `t` の名前（表示言語の名前と日本語の名前など）の
 * どれかに含まれれば一致（大文字小文字は区別しない）。空の検索は全件。
 */
export function matchesCurrencyQuery(code: CurrencyCode, rawQuery: string, ...translators: ((key: MessageKey) => string)[]): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (q === '') return true;
  return (
    code.toLowerCase().includes(q) ||
    CURRENCIES[code].name.toLowerCase().includes(q) ||
    translators.some((t) => getCurrencyName(code, t).toLowerCase().includes(q))
  );
}

/** 全通貨コード（JPY 含む）。旅行作成・編集の通貨選択に使用 */
export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

/** 外貨コードのみ（JPY 除く）。レート入力・グローバル通貨設定・cycleCurrency に使用 */
export const FOREIGN_CURRENCY_CODES: CurrencyCode[] = CURRENCY_CODES.filter((c) => c !== 'JPY');

/** 将来 JPY→外貨に対応するための換算方向型 */
export type ConversionDirection = 'TO_JPY' | 'FROM_JPY';

/**
 * 手入力レート欄の**入力例**（1通貨あたりの円）。
 *
 * ■ これは「最新レート」ではない
 *   本アプリは為替APIを持たず、レートはユーザーの手入力が正本
 *   （`exchange_rates`テーブルと`trips.manual_rate`はいずれも手入力値の保存先）。
 *   ここの値は**桁感を示すためだけの例**であり、実勢レートとして使わない。
 *   表示側は必ず「例 150」のように例であると分かる形にすること。
 *
 * ■ なぜ通貨ごとに持つのか
 *   以前は全通貨で`148.5`固定のplaceholderだったため、
 *   「1 KRW = 148.5円」「1 THB = 148.5円」のように桁が明確に誤っていた。
 *   桁を間違えた手入力を誘発するため、通貨ごとの桁感に合わせる。
 */
const RATE_INPUT_EXAMPLE: Record<CurrencyCode, string> = {
  USD: '150',
  KRW: '0.11',
  TWD: '4.8',
  THB: '4.5',
  EUR: '175',
  GBP: '200',
  JPY: '1',
};

/** 手入力レート欄のplaceholder用の入力例文字列。実勢レートではない（上のコメント参照） */
export function getRateInputExample(currency: CurrencyCode): string {
  return RATE_INPUT_EXAMPLE[currency] ?? '150';
}

/**
 * 基準通貨ごとの入力例（「1 {local} = ○ {home}」の ○）。`getRateInputExample` は「1単位あたりの円」の例なので、
 * - 基準通貨が円（'JPY'・未指定・7通貨に無い値）：`getRateInputExample(local)` をそのまま返す（今と同じ・1文字も変えない）
 * - 円以外：上の円の例どうしの比（local の円の例 ÷ home の円の例）を有効数字2桁にした桁感だけの例
 *   （例：1 KRW = ○ USD なら 0.11÷150 → 0.00073）。実勢レートではない
 */
export function getRateInputExampleForHome(local: CurrencyCode, homeCurrency: unknown): string {
  if (
    typeof homeCurrency !== 'string' ||
    homeCurrency === 'JPY' ||
    !Object.prototype.hasOwnProperty.call(RATE_INPUT_EXAMPLE, homeCurrency)
  ) {
    return getRateInputExample(local);
  }
  const localYen = Number(getRateInputExample(local));
  const homeYen = Number(RATE_INPUT_EXAMPLE[homeCurrency as CurrencyCode]);
  return String(Number((localYen / homeYen).toPrecision(2)));
}
