import type { MessageKey } from '@/i18n/dict/index';

/**
 * 通貨の定義（1行）。`CURRENCY_TABLE` の各行はこの形を満たす。
 * 設計書 `design/world-data-architecture-2026-12.md` §2-3。
 */
export interface CurrencyDefinition {
  code: string;
  /** 英語の正式名（検索の対象。表示言語での名前は `getCurrencyName`＝辞書キー `currency.name.<コード>`） */
  name: string;
  symbol: string;
  /** 小数点以下の表示桁数（アプリの桁。記録の丸め・入力のキーボード・合計の経路を決める）。ISO と違ってよい（TWD は 0） */
  decimals: 0 | 2 | 3;
  /** ISO 4217 の小数の桁（照合用。`decimals` とは別。TWD は ISO 2・アプリ 0） */
  isoMinorUnits: 0 | 2 | 3;
  /** 記号の位置。'prefix'＝数の前（`$12.99`）、'suffix'＝数の後（`1,234 zł`）。表示への反映は書式の関数の側（W-03） */
  placement: 'prefix' | 'suffix';
  /** 手入力レート欄の入力例（1単位あたりの円）。桁感だけの例で実勢レートではない（`getRateInputExample`） */
  rateExampleJpy: string;
  /** ISO 3166 の国コード（EUR は 'EU'）。ECB の有無や国旗の代わりの表示に使う */
  region: string;
  flag: string;
}

/**
 * 通貨の表（正本）。`CurrencyCode` はこの表のキーから導く（通貨を足す＝表に1行）。
 *
 * 並び＝`CURRENCY_CODES` の並び（INV-06）。既存の7通貨を今の順（USD・KRW・TWD・THB・EUR・GBP・JPY）のまま先頭に置き、
 * 追加の通貨はコードのアルファベット順で後ろに足す（W-03）。**一度公開した通貨の桁・記号は変えない**。
 * 行のキーと `code` は同じ値（`currencies.test.mjs` が確かめる）。
 *
 * `rateExampleJpy` は桁感だけの例であり、実勢レートではない。本アプリは為替APIの値を表に持たず、
 * レートはユーザーの手入力が正本（`exchange_rates` テーブルと `trips.manual_rate` はいずれも手入力値の保存先）。
 * 表示側は必ず「例 150」のように例であると分かる形にすること。以前は全通貨で `148.5` 固定の placeholder で
 * 「1 KRW = 148.5円」のように桁が明確に誤っていたため、通貨ごとの桁感に合わせている。
 */
export const CURRENCY_TABLE = {
  USD: { code: 'USD', name: 'US Dollar', symbol: '$',  decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '150',  region: 'US', flag: '🇺🇸' },
  KRW: { code: 'KRW', name: 'Korean Won', symbol: '₩',  decimals: 0, isoMinorUnits: 0, placement: 'prefix', rateExampleJpy: '0.11', region: 'KR', flag: '🇰🇷' },
  TWD: { code: 'TWD', name: 'Taiwan Dollar', symbol: 'NT$', decimals: 0, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '4.8',  region: 'TW', flag: '🇹🇼' },
  THB: { code: 'THB', name: 'Thai Baht', symbol: '฿',  decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '4.5',  region: 'TH', flag: '🇹🇭' },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€',  decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '175',  region: 'EU', flag: '🇪🇺' },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£',  decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '200',  region: 'GB', flag: '🇬🇧' },
  JPY: { code: 'JPY', name: 'Japanese Yen', symbol: '¥',  decimals: 0, isoMinorUnits: 0, placement: 'prefix', rateExampleJpy: '1',    region: 'JP', flag: '🇯🇵' },
} as const satisfies Record<string, CurrencyDefinition>;

export type CurrencyCode = keyof typeof CURRENCY_TABLE;

export interface Currency extends CurrencyDefinition {
  code: CurrencyCode;
}

export const CURRENCIES: Record<CurrencyCode, Currency> = CURRENCY_TABLE;

/** 全通貨コード（JPY 含む）。表のキーの順。旅行作成・編集の通貨選択に使用 */
export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

/** 外貨コードのみ（JPY 除く）。レート入力・グローバル通貨設定・cycleCurrency に使用 */
export const FOREIGN_CURRENCY_CODES: CurrencyCode[] = CURRENCY_CODES.filter((c) => c !== 'JPY');

/**
 * 実行時の判定：表にある通貨コードか（文字列以外・大文字小文字の違い・`'toString'` などの組み込みの名前は偽）。
 * `normalizeHomeCurrency`（`home-currency-core.ts`）と同じ書き方。
 */
export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CURRENCIES, value);
}

/**
 * 表示の入口：表の定義を返す。表に無いコード（版を戻した端末の旅行など）は落とさず、コードの文字だけを記号にした
 * 仮の定義（桁 2・記号は前・英語名もコード）を返す。その旅行・記録では保存させない（呼び手が `isCurrencyCode` で判定する）。
 * 仮の定義は表示専用で、保存・計算の根拠にしない。
 */
export function currencyOf(code: unknown): CurrencyDefinition {
  if (isCurrencyCode(code)) return CURRENCIES[code];
  const text = typeof code === 'string' && code !== '' ? code : '?';
  return {
    code: text,
    name: text,
    symbol: text,
    decimals: 2,
    isoMinorUnits: 2,
    placement: 'prefix',
    rateExampleJpy: '150',
    region: '',
    flag: '',
  };
}

/**
 * 通貨コード → 表示名の辞書キー（表示言語での名前。`t(CURRENCY_NAME_KEYS[code])`）。
 * 型は `currency.name.<コード>` の全コード分。辞書に全コードのキーが無いと `getCurrencyName` の `t(...)` の所で tsc が止める
 * （通貨を表に足したら辞書の13言語にも `currency.name.<コード>` が要る）
 */
export const CURRENCY_NAME_KEYS = Object.fromEntries(
  CURRENCY_CODES.map((code) => [code, `currency.name.${code}`]),
) as { [C in CurrencyCode]: `currency.name.${C}` };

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

/** 将来 JPY→外貨に対応するための換算方向型 */
export type ConversionDirection = 'TO_JPY' | 'FROM_JPY';

/**
 * 手入力レート欄の**入力例**（1通貨あたりの円）。値は表の `rateExampleJpy`。
 *
 * ■ これは「最新レート」ではない
 *   本アプリは為替APIの値を実勢として表に持たず、レートはユーザーの手入力が正本
 *   （`exchange_rates`テーブルと`trips.manual_rate`はいずれも手入力値の保存先）。
 *   表の値は**桁感を示すためだけの例**であり、実勢レートとして使わない。
 *   表示側は必ず「例 150」のように例であると分かる形にすること。
 */
export function getRateInputExample(currency: CurrencyCode): string {
  return CURRENCIES[currency]?.rateExampleJpy ?? '150';
}

/**
 * 基準通貨ごとの入力例（「1 {local} = ○ {home}」の ○）。`getRateInputExample` は「1単位あたりの円」の例なので、
 * - 基準通貨が円（'JPY'・未指定・表に無い値）：`getRateInputExample(local)` をそのまま返す（今と同じ・1文字も変えない）
 * - 円以外：上の円の例どうしの比（local の円の例 ÷ home の円の例）を有効数字2桁にした桁感だけの例
 *   （例：1 KRW = ○ USD なら 0.11÷150 → 0.00073）。実勢レートではない
 */
export function getRateInputExampleForHome(local: CurrencyCode, homeCurrency: unknown): string {
  if (homeCurrency === 'JPY' || !isCurrencyCode(homeCurrency)) {
    return getRateInputExample(local);
  }
  const localYen = Number(getRateInputExample(local));
  const homeYen = Number(CURRENCIES[homeCurrency].rateExampleJpy);
  return String(Number((localYen / homeYen).toPrecision(2)));
}
