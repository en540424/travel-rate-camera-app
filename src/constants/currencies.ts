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
 * 追加の26通貨（W-03・設計書 §2-1）はコードのアルファベット順で後ろに足してある。**一度公開した通貨の桁・記号は変えない**
 * （追加の26通貨も、記録が付いた後は変えない。公開の前だけ直してよい）。
 * 行のキーと `code` は同じ値（`currencies.test.mjs` が確かめる）。
 *
 * 追加の通貨の `rateExampleJpy`・`flag` は桁感と表示のための値（実勢ではない）。`decimals` が ISO と違うのは TWD・IDR・HUF
 * （店頭の価格が整数の通貨）。3桁の通貨（KWD など）は初回に入れない（設計書 §2-2）。
 *
 * `rateExampleJpy` は桁感だけの例であり、実勢レートではない。**表には為替の値を持たない**（為替の自動取得を足しても、
 * 取得した値は旅行の自動の値と端末のスナップショットにだけ入り、この表・`manual_rate`・`exchange_rates` には入らない。設計書 §3-7 #7・§4-1）。
 * `manual_rate` は**利用者が入れた**1 L あたりの H（`exchange_rates` テーブルと `trips.manual_rate` はいずれも手入力値の保存先）。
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
  AED: { code: 'AED', name: 'UAE Dirham', symbol: 'AED', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '41', region: 'AE', flag: '🇦🇪' },
  AUD: { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '98', region: 'AU', flag: '🇦🇺' },
  BRL: { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '27', region: 'BR', flag: '🇧🇷' },
  CAD: { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '108', region: 'CA', flag: '🇨🇦' },
  CHF: { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '175', region: 'CH', flag: '🇨🇭' },
  CNY: { code: 'CNY', name: 'Chinese Yuan', symbol: 'CN¥', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '21', region: 'CN', flag: '🇨🇳' },
  CZK: { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč', decimals: 2, isoMinorUnits: 2, placement: 'suffix', rateExampleJpy: '6.5', region: 'CZ', flag: '🇨🇿' },
  DKK: { code: 'DKK', name: 'Danish Krone', symbol: 'DKK', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '22', region: 'DK', flag: '🇩🇰' },
  EGP: { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '3.1', region: 'EG', flag: '🇪🇬' },
  HKD: { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '19', region: 'HK', flag: '🇭🇰' },
  HUF: { code: 'HUF', name: 'Hungarian Forint', symbol: 'Ft', decimals: 0, isoMinorUnits: 2, placement: 'suffix', rateExampleJpy: '0.42', region: 'HU', flag: '🇭🇺' },
  IDR: { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', decimals: 0, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '0.0095', region: 'ID', flag: '🇮🇩' },
  ILS: { code: 'ILS', name: 'Israeli New Shekel', symbol: '₪', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '41', region: 'IL', flag: '🇮🇱' },
  INR: { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '1.8', region: 'IN', flag: '🇮🇳' },
  MXN: { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '8', region: 'MX', flag: '🇲🇽' },
  MYR: { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '34', region: 'MY', flag: '🇲🇾' },
  NOK: { code: 'NOK', name: 'Norwegian Krone', symbol: 'NOK', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '14', region: 'NO', flag: '🇳🇴' },
  NZD: { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '88', region: 'NZ', flag: '🇳🇿' },
  PHP: { code: 'PHP', name: 'Philippine Peso', symbol: '₱', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '2.6', region: 'PH', flag: '🇵🇭' },
  PLN: { code: 'PLN', name: 'Polish Zloty', symbol: 'zł', decimals: 2, isoMinorUnits: 2, placement: 'suffix', rateExampleJpy: '38', region: 'PL', flag: '🇵🇱' },
  SAR: { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '40', region: 'SA', flag: '🇸🇦' },
  SEK: { code: 'SEK', name: 'Swedish Krona', symbol: 'SEK', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '14', region: 'SE', flag: '🇸🇪' },
  SGD: { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '115', region: 'SG', flag: '🇸🇬' },
  TRY: { code: 'TRY', name: 'Turkish Lira', symbol: '₺', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '4', region: 'TR', flag: '🇹🇷' },
  VND: { code: 'VND', name: 'Vietnamese Dong', symbol: '₫', decimals: 0, isoMinorUnits: 0, placement: 'prefix', rateExampleJpy: '0.006', region: 'VN', flag: '🇻🇳' },
  ZAR: { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2, isoMinorUnits: 2, placement: 'prefix', rateExampleJpy: '8.5', region: 'ZA', flag: '🇿🇦' },
} as const satisfies Record<string, CurrencyDefinition>;

export type CurrencyCode = keyof typeof CURRENCY_TABLE;

export interface Currency extends CurrencyDefinition {
  code: CurrencyCode;
}

export const CURRENCIES: Record<CurrencyCode, Currency> = CURRENCY_TABLE;

/** 全通貨コード（JPY 含む）。表のキーの順（先頭の7つは既存の7通貨の今の順）。通貨選択の「すべての通貨」・検索の対象 */
export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

/**
 * 既存の7通貨（表の先頭7つ・順は変えない：INV-06）。この7通貨の既存の表示（レートの桁・記録の詳細の通貨名）は
 * 一度公開した形のまま変えず、追加の通貨（W-03）の時だけ新しい表示にする箇所が使う。
 */
export const LEGACY_CURRENCY_CODES: readonly CurrencyCode[] = CURRENCY_CODES.slice(0, 7);

/** 既存の7通貨か */
export function isLegacyCurrency(code: unknown): boolean {
  return LEGACY_CURRENCY_CODES.includes(code as CurrencyCode);
}

/** 外貨コードのみ（JPY 除く）。表のキーの順。レートの表（`getAllRates`・`DEFAULT_RATES`）の元 */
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
 * 通貨の選択の画面に出す名前（設計書 §2-6）。基準通貨 `home` と同じなら「{name}（国内）」、違えば素の名前。
 * `home` が 'JPY' の時の JPY は、W-03 より前の `currency.name.JPY`（「円（国内）」「Yen (domestic)」ほか）と13言語とも同じ文字列。
 * `t` は画面の `useT()` の `t`。表示専用で、保存・計算には使わない。
 */
export function getCurrencyLabel(
  code: CurrencyCode,
  home: unknown,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): string {
  const name = getCurrencyName(code, t);
  return code === home ? t('currency.label.domestic', { name }) : name;
}

/**
 * 記録の詳細の「通貨」の行（`history/item-detail.tsx`）。
 * - 既存の7通貨：今までと同じ（JPY は「日本円」＝`itemDetail.currencyName.jpy`・それ以外は通貨コード）。
 *   `getCurrencyLabel(JPY, 'JPY')` は「円（国内）」で「日本円」と違い、コードだけの表示とも違うので、7通貨は置き換えない
 * - 追加の通貨：`getCurrencyLabel`（名前。記録の基準通貨と同じなら「（国内）」つき。設計書 §3-7・§2-6）
 * `home` は記録の基準通貨（`home_currency` を正規化した値）。表示専用。
 */
export function getRecordCurrencyText(
  code: CurrencyCode,
  home: unknown,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): string {
  if (isLegacyCurrency(code)) return code === 'JPY' ? t('itemDetail.currencyName.jpy') : code;
  return getCurrencyLabel(code, home, t);
}

/**
 * 手入力レートの画面（`rate-setup.tsx`）の「換算の例」の額（`[小さい額, 大きい額]`）。
 * 桁が通貨の実際の値札に近くなるようにする：小数のある通貨は [4.99, 24]・0桁の通貨は [1000, 5000]（JPY・KRW・TWD・HUF は今までどおり）。
 * レートが小さい 0桁の通貨（IDR・VND：1 単位が約 ¥0.006〜0.01）は [100000, 500000]（1000 では換算が ¥6〜10 で例にならない）。
 */
const RATE_SETUP_EXAMPLE_AMOUNTS_OVERRIDE: Partial<Record<CurrencyCode, readonly [number, number]>> = {
  IDR: [100000, 500000],
  VND: [100000, 500000],
};

export function rateSetupExampleAmounts(code: CurrencyCode): readonly [number, number] {
  return RATE_SETUP_EXAMPLE_AMOUNTS_OVERRIDE[code] ?? (CURRENCIES[code].decimals > 0 ? [4.99, 24.0] : [1000, 5000]);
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
 *   表には為替の値を持たない（自動取得を足しても、取得した値は旅行の自動の値と端末のスナップショットにだけ入る。設計書 §3-7 #7）。
 *   `manual_rate` は利用者が入れた値（`exchange_rates`テーブルと`trips.manual_rate`はいずれも手入力値の保存先）。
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
