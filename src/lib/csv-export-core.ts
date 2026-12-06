/**
 * CSV書き出しの文字列組み立て（純粋関数）。
 *
 * **react-native・nativeモジュール・`@/`エイリアス・相対importを一切持たない。**
 * `node --test`から直接importして検証できる自己完結モジュールにするため
 * （`speech-locales.ts`・`tts-voice-preferences-core.ts`と同じ規律）。
 * ファイル書き込み・共有は`csv-export-service.ts`側が担う。
 *
 * ■ CSV の言語＝アプリの表示言語（H-GX12・2026-12-01 Human 決定A）
 *   見出し・「状態」の値・分類名は**表示言語の同じ1つの翻訳関数**から引く（`csvLabelsFromTranslator`）。
 *   以前は見出し10列・状態・分類名が ja 固定で、円以外の基準通貨の2列の見出しだけが表示言語という混在だった。
 *   表示言語が ja なら出力は以前と1バイトも同じ（`csv-export-ja-bytes.test.mjs`）。多言語が無効な本番では表示言語は常に ja。
 *   **訳すのは表示用の文言だけ**：日時・通貨コード・数値（`String()`・ロケールに依らない「.」）・レート・換算通貨・旅行名・メモは言語で変えない。
 *
 * ■ 保存日時の現地の情報（H-X17・H-X18）
 *   行のどれかに**保存時の時差**（`created_utc_offset_min`）が有効な値で入っている時だけ、最後の列（レート）の後ろに「保存日時(現地)」「UTCとの時差」の2列を足す
 *   （`hasNonJpyHome` と同じ作り）。**この2列を足す時だけ**、既存の「保存日時」（UTC の `created_at` そのまま）の見出しを「保存日時(UTC)」にして2つの日時が読み違えられないようにする（案C。H-X17 の Human 決定〈現地の日時と UTC の両方・既存の CSV と互換・必要に応じて列の追加か見出しの明確化・旧い記録は補わない〉の範囲で AI が選んだ形で、見出しの差し替えは個別に承認された項目ではない）。
 *   全部の行が時差なし（旧い記録だけの旅行・版 7 の DB・Web の旧い行）なら、今と1バイトも同じ（`csv-export-ja-bytes.test.mjs`）。時差が無い行の2セルは空（**補わない・端末の時刻帯を使わない**）。
 *   値は呼び出し側（`data-management.tsx`）が `utils/history-date-core.ts` の `savedLocalCsvCells`（`savedLocalDateTimeText`・`utcOffsetText`）で作って渡す（このモジュールは import を持たない）。
 *   時差の文字は `UTC+09:00`（先頭が `U`＝数式の守りで `'` が付かない）。**時刻帯の名前（IANA）は CSV に出さない**（共有すると地が分かる・H-X17 が求めていない）
 *
 * ■ カテゴリーラベルは注入で受け取る
 *   `config/categories.ts`の`categoryLabelKey`や辞書を直接importすると相対import
 *   （拡張子無し）になり`node --test`のtype strippingで解決できない。
 *   そのため**ラベル解決関数を引数で受け取る**。呼び出し側は必ず
 *   `config/categories.ts`の`categoryLabelKey`で引いた**表示言語の辞書の値**（`t(categoryLabelKey(slug))`）を渡すこと
 *   （別のcategory mapを作らない。見出しと同じ `t` を使う。`data-management.tsx`が注入する）。
 *
 * ■ 見出しの列名と「状態」の値も注入で受け取る（GX-07）
 *   このモジュールに日本語の文言を持たない。`headerLabels`（10列の見出し）・`statusLabels`（購入済み・候補）・
 *   `multiCurrencyHeaders`（円以外の基準通貨の2列）は、`csvLabelsFromTranslator(t)` で表示言語の辞書（`csv.header.*`・`csv.status.*`）から
 *   まとめて作る（画面のキー〈converter.status.* など〉と共用しない）。
 */

/** CSVの区切り・改行。Excel/Numbers/Google Sheetsが揃って解釈できるCRLFを使う */
const DELIMITER = ',';
const NEWLINE = '\r\n';

/**
 * CSV の形式（GX-18 G7・設計書 §4-8）。`comma`＝区切り「,」・小数点「.」（今のバイト。**既定・`format` を省略した時**）、
 * `semicolon`＝区切り「;」・小数点「,」（「,」を小数点にする地域の Excel で列に分かれる形）。
 * **CSV の中身は表示用の書式を使わない**：日付は保存のまま（ISO）・時刻は保存のまま（24時間）・数の小数点は形式だけで決まる
 * （画面の地域の書式 `formatPlainAmount`・`formatClockTime`・`date.*` の辞書キーなどは使わない。静的な試験で固定）
 */
export type CsvFormat = 'comma' | 'semicolon';

/**
 * 書き出しの形式を決める（設計書 §4-8 の表）。フラグが無効なら `comma`（今のバイト）。有効なら、選んだ値（`comma`・`semicolon`）を優先し、
 * 無い・壊れた・知らない値は端末の小数点で決める（「,」の地域は `semicolon`・「.」・読めない時は `comma`）
 */
export function resolveCsvFormat(input: {
  enabled: boolean;
  saved: unknown;
  decimalSeparator: '.' | ',' | null;
}): CsvFormat {
  if (input.enabled !== true) return 'comma';
  if (input.saved === 'comma' || input.saved === 'semicolon') return input.saved;
  return input.decimalSeparator === ',' ? 'semicolon' : 'comma';
}

/**
 * UTF-8 BOM。
 *
 * Windows版Excelは BOM 無しUTF-8 CSVをShift_JISとして開くため日本語が文字化けする。
 * BOMを先頭に置くとUTF-8として認識される。macOS Numbers・Google Sheets・
 * macOS Excelはいずれも BOM 付きUTF-8を正しく読むため、付けて困る環境が無い。
 * （U+FEFF はUTF-8へエンコードされると EF BB BF の3バイトになる）
 * 不可視文字を生で埋め込まず、エスケープ表記で明示する（editor・diff・レビューで見えなくなるのを防ぐ）。
 */
export const UTF8_BOM = '\uFEFF';

/**
 * Excel等がセル内容を数式として解釈しうる先頭文字。
 *
 * `=SUM(...)`のような文字列がメモに入っていた場合、CSVを開いただけで数式として
 * 評価されうる（CSV injection）。`\t`と`\r`も一部の実装で数式行の起点になる。
 */
const FORMULA_TRIGGERS = ['=', '+', '-', '@', '\t', '\r'];

/**
 * 文字列セルを安全な形へ整える。
 *
 * 1. 数式として解釈されうる先頭文字を持つ場合、`'`を前置する
 *    （Excel/Google Sheetsの「以降はテキスト」マーカー。セル表示上は`'`が出ない）
 * 2. `"`・区切り（`delimiter`。既定は`,`・`semicolon`の形式では`;`）・改行のいずれかを含む場合、全体を`"`で囲み内部の`"`を`""`へエスケープ。
 *    区切りでない方の文字（`semicolon`の時の`,`）では囲まない
 *
 * **数式ガードは文字列セル専用。** 数値セルは`formatNumberCell`を通すため、
 * 負数（`-500`）が`'-500`になって数値として読めなくなる事故は起きない。
 * `null`・`undefined`は空セルにする（`"null"`という文字列を書き出さない）。
 */
export function escapeCsvField(value: string | null | undefined, delimiter: ',' | ';' = DELIMITER): string {
  if (value == null) return '';
  const separator = delimiter === ';' ? ';' : DELIMITER;

  let text = value;
  if (text.length > 0 && FORMULA_TRIGGERS.includes(text[0])) {
    text = `'${text}`;
  }

  if (text.includes('"') || text.includes(separator) || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * 数値セルを整える。数式ガードは通さない（負数をそのまま数値として書き出すため）。
 * 有限でない値（NaN・Infinity）は空セルにする（`NaN`という文字列を残さない）。
 */
export function formatNumberCell(value: number | null | undefined, decimal: '.' | ',' = '.'): string {
  if (value == null || !Number.isFinite(value)) return '';
  const text = String(value);
  // `.`（既定）は今の `String(value)`（指数表記もそのまま＝今のバイト）
  if (decimal !== ',') return text;
  // `,`（semicolon の形式）：指数表記（`1e-7`）は Excel が数として読めないことがあるので小数に展開してから、小数点を「,」にする。
  // `expandExponent` の正規表現は符号を受けないので、先頭の `-` を外して展開し、付け直す
  const negative = text.startsWith('-');
  const body = expandExponent(negative ? text.slice(1) : text);
  return `${negative ? '-' : ''}${body.replace('.', ',')}`;
}

/**
 * `String(x)` の指数表記（`2.97e-7`・`1e+21`）を、同じ桁の並びの小数の文字列にする（桁を丸めない）。
 * `utils/decimal-input.ts` の `expandExponent` と同じ処理の写し（このファイルは import を持たない規律なので写す。同じ結果になることは
 * `csv-export-core.test.mjs` に並ぶ新しい試験が、指数の値の一覧で比べる）
 */
function expandExponent(s: string): string {
  const m = /^(\d+)(?:\.(\d+))?e([+-]\d+)$/i.exec(s);
  if (!m) return s;
  const digits = `${m[1]}${m[2] ?? ''}`;
  // 小数点の位置（digits の先頭から）
  const point = m[1].length + Number(m[3]);
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${digits}${'0'.repeat(point - digits.length)}`;
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

/**
 * JPY建て記録の金額を整数円へ丸める（表示の`formatJpy`と同じ`Math.round`）。
 * 非有限値はそのまま返し、空セル化の判断は`formatNumberCell`に任せる（`Math.round(NaN)`もNaNのまま）。
 * `utils/currency.ts`の`normalizeJpyInput`は非有限を0にするため、ここでは流用しない（0を書き出さない）。
 */
function roundJpy(value: number): number {
  return Number.isFinite(value) ? Math.round(value) : value;
}

/** 1行分のセル配列をCSVの1行にする（各セルは整形済みであること） */
export function toCsvLine(cells: readonly string[], delimiter: ',' | ';' = DELIMITER): string {
  return cells.join(delimiter === ';' ? ';' : DELIMITER);
}

/** CSV書き出し1件分。`HistoryRow`から必要な列だけを写した形 */
export type CsvHistoryRow = {
  /** `created_at`（DBの保存日時。"YYYY-MM-DD HH:MM:SS"想定） */
  createdAt: string;
  /** `entry_date`（カレンダー上の記録日。未設定はnull） */
  entryDate: string | null;
  /** `category`の生値（slug）。ラベル変換は`categoryLabelOf`が行う */
  category: string | null;
  memo: string | null;
  /** `is_purchased === 1` */
  isPurchased: boolean;
  currency: string;
  foreignAmount: number;
  jpyAmount: number;
  rateUsed: number;
  /**
   * 記録の基準通貨（`HistoryRow.home_currency`。GX-06 段階 c-3）。未指定は 'JPY'。
   * 全行が 'JPY' なら CSV は今と同じ列・見出し・値（設計書 `design/gx05-home-currency-design.md` §7）。
   * 型では必須（渡し忘れると円以外の記録が「換算金額(円)」のまま出るので tsc で止める）。実行時の未指定は 'JPY'
   */
  homeCurrency: string;
  /**
   * 「保存日時(現地)」のセル（`YYYY-MM-DD HH:MM:SS`。`created_at`＋保存時の時差）。保存時の時差が無い・無効な行は null（空のセル）。
   * 型では必須（渡し忘れを tsc で止める）。実行時の未指定は null
   */
  savedAtLocal: string | null;
  /** 「UTCとの時差」のセル（`UTC+09:00`・`UTC-10:00`）。保存時の時差が無い・無効な行は null（空のセル）。型では必須。実行時の未指定は null */
  utcOffset: string | null;
};

/** CSVの見出し行の列。**列の順序はここが正**（文言は`headerLabels`で注入。このモジュールは日本語を持たない） */
export const CSV_HEADER_KEYS = [
  'savedAt',
  'entryDate',
  'tripName',
  'category',
  'memo',
  'status',
  'currency',
  'amount',
  'convertedAmountJpy',
  'rate',
] as const;

export type CsvHeaderKey = (typeof CSV_HEADER_KEYS)[number];

/** 見出し10列の文言（列ごと）。呼び出し側は表示言語の辞書の `csv.header.*` の値を渡す（`csvLabelsFromTranslator`） */
export type CsvHeaderLabels = Record<CsvHeaderKey, string>;

/** 「状態」列の値。呼び出し側は表示言語の辞書の `csv.status.*` の値を渡す（画面の `converter.status.*` とは共用しない） */
export type CsvStatusLabels = { purchased: string; candidate: string };

export type BuildHistoryCsvOptions = {
  /**
   * CSV の形式（G7）。**省略した時と `'comma'` の時のバイトは今と完全に同じ**。`'semicolon'` は区切り「;」・数の小数点「,」
   * （日時・通貨コード・旅行名・分類名・メモの中身は変えない）
   */
  format?: CsvFormat;
  /** 全行に入る旅行名（書き出し対象は1旅行なので行ごとには持たない） */
  tripName: string;
  /**
   * カテゴリーslug→表示ラベルの変換。
   * **必ず`config/categories.ts`の`categoryLabelKey`で引いた表示言語の辞書の値（見出しと同じ `t`）を渡すこと。**
   * ここで別のcategory mapを新設しないための注入点。
   */
  categoryLabelOf: (slug: string | null) => string;
  /**
   * 見出し行の10列の文言。**必ず表示言語の辞書の `csv.header.*` の値を渡すこと**（GX-07。列の順序は`CSV_HEADER_KEYS`が正）。
   * 型でも実行時でも必須（渡し忘れて見出しが空のCSVを書き出さない）
   */
  headerLabels: CsvHeaderLabels;
  /** 「状態」列の値（購入済み・候補）。**必ず表示言語の辞書の `csv.status.*` の値を渡すこと**（GX-07）。必須 */
  statusLabels: CsvStatusLabels;
  /**
   * 基準通貨の桁で1件の額を丸める（GX-06 段階 c-3・S8：このモジュールは値の import を持たないので注入する）。
   * 呼び出し側は `home-currency-core.ts` の `roundInHomeCurrency`（`money-core` の `roundMoney`）を渡すこと。
   * 'JPY' 以外の基準通貨の記録がある時だけ使う
   */
  roundInHome?: (amount: number, homeCurrency: string) => number;
  /**
   * 'JPY' 以外の基準通貨の記録がある時の見出し（表示言語の文言。辞書 `csv.header.*` から渡す）。
   * 「換算金額(円)」の位置を `convertedAmount` に替え、その右に `convertedCurrency` の列を足す
   */
  multiCurrencyHeaders?: { convertedAmount: string; convertedCurrency: string };
  /**
   * 保存時の時差のある行がある時の見出し（表示言語の文言。辞書 `csv.header.*` から渡す）。
   * 既存の「保存日時」を `savedAtUtc`（「保存日時(UTC)」）に替え、最後の列の後ろに `savedAtLocal`・`utcOffset` の2列を足す（案C）。
   * 全部の行が時差なしなら使わない（今と同じ見出し）
   */
  localTimeHeaders?: { savedAtUtc: string; savedAtLocal: string; utcOffset: string };
};

/** 見出し・状態の文言がすべて文字列で渡されているか（欠けたまま空の見出し・空の状態を書き出さない） */
function assertCsvLabels(options: BuildHistoryCsvOptions): void {
  const { headerLabels, statusLabels } = options;
  if (!headerLabels || !statusLabels) {
    throw new Error('buildHistoryCsv: headerLabels and statusLabels are required');
  }
  for (const key of CSV_HEADER_KEYS) {
    if (typeof headerLabels[key] !== 'string') throw new Error(`buildHistoryCsv: headerLabels.${key} is required`);
  }
  if (typeof statusLabels.purchased !== 'string' || typeof statusLabels.candidate !== 'string') {
    throw new Error('buildHistoryCsv: statusLabels.purchased and statusLabels.candidate are required');
  }
}

/** CSV の文言の辞書キー（見出し10列・円以外の基準通貨の2列・状態の2値）。値は各言語の辞書にある */
export type CsvLabelKey =
  | `csv.header.${CsvHeaderKey}`
  | 'csv.header.convertedAmount'
  | 'csv.header.convertedCurrency'
  | 'csv.header.savedAtUtc'
  | 'csv.header.savedAtLocal'
  | 'csv.header.utcOffset'
  | 'csv.status.purchased'
  | 'csv.status.candidate';

/** CSV の見出し・状態・円以外の基準通貨の見出しを、1つの翻訳関数から作った組 */
export type CsvLabels = Required<Pick<BuildHistoryCsvOptions, 'headerLabels' | 'statusLabels' | 'multiCurrencyHeaders' | 'localTimeHeaders'>>;

/**
 * CSV の文言を表示言語の翻訳関数1つから作る（H-GX12）。見出し・状態・円以外の基準通貨の見出しが
 * 同じ言語になる（混在させない）。呼び出し側は分類名も同じ `t` で引くこと（`t(categoryLabelKey(slug))`）。
 */
export function csvLabelsFromTranslator(t: (key: CsvLabelKey) => string): CsvLabels {
  const headerLabels = {} as CsvHeaderLabels;
  for (const key of CSV_HEADER_KEYS) headerLabels[key] = t(`csv.header.${key}`);
  return {
    headerLabels,
    statusLabels: { purchased: t('csv.status.purchased'), candidate: t('csv.status.candidate') },
    multiCurrencyHeaders: {
      convertedAmount: t('csv.header.convertedAmount'),
      convertedCurrency: t('csv.header.convertedCurrency'),
    },
    localTimeHeaders: {
      savedAtUtc: t('csv.header.savedAtUtc'),
      savedAtLocal: t('csv.header.savedAtLocal'),
      utcOffset: t('csv.header.utcOffset'),
    },
  };
}

/** 'JPY' 以外の基準通貨の記録があるか（あれば見出しと列を変える。無ければ今と同じ CSV） */
export function hasNonJpyHome(rows: readonly CsvHistoryRow[]): boolean {
  return (rows ?? []).some((row) => (row.homeCurrency ?? 'JPY') !== 'JPY');
}

/**
 * 保存時の時差のある行があるか（あれば見出しの「保存日時」を「保存日時(UTC)」に替え、最後に2列を足す。無ければ今と同じ CSV）。
 * 「あるか」は2つのセルのどちらかが空でない行（`data-management.tsx` が時差の有効な行にだけ値を入れる）
 */
export function hasSavedLocalTime(rows: readonly CsvHistoryRow[]): boolean {
  return (rows ?? []).some((row) => cellPresent(row.utcOffset) || cellPresent(row.savedAtLocal));
}

function cellPresent(value: string | null | undefined): boolean {
  return typeof value === 'string' && value !== '';
}

/** 'JPY' 以外の基準通貨を含む CSV の見出し（「換算金額(円)」を置き換え、その右に「換算通貨」） */
function multiCurrencyHeaderRow(
  headerLabels: CsvHeaderLabels,
  labels: { convertedAmount: string; convertedCurrency: string },
): string[] {
  const headers: string[] = [];
  CSV_HEADER_KEYS.forEach((key, i) => {
    if (i === CONVERTED_AMOUNT_COLUMN) headers.push(labels.convertedAmount, labels.convertedCurrency);
    else headers.push(headerLabels[key]);
  });
  return headers;
}

/** `CSV_HEADER_KEYS` の「換算金額(円)」（`convertedAmountJpy`）の位置（テストで一致を固定） */
export const CONVERTED_AMOUNT_COLUMN = 8;

/** `CSV_HEADER_KEYS` の「保存日時」（`savedAt`）の位置（テストで一致を固定。案C で見出しだけを「保存日時(UTC)」に替える位置） */
export const SAVED_AT_COLUMN = 0;

/**
 * 履歴行からCSV本文を組み立てる（BOMは付けない。付与は`withUtf8Bom`の責務）。
 *
 * ■ 絞り込みはしない
 *   分析画面は「購入済みかつ期間内」で絞るが、CSVは**保存履歴の書き出し**であり
 *   目的が違う。対象旅行の保存データをそのまま全件出し、購入/候補は「状態」列で表す
 *   （受け取った側がExcel/Sheets上で自由に絞れる形にする）。
 *
 * 0件でも見出し行だけのCSVを返す。「書き出せる記録がありません」の判定は
 * 呼び出し側（UI）が行い、ここでは文字列組み立てに徹する。
 *
 * ■ 基準通貨（GX-06 段階 c-3・設計書 §7）
 *   全行の基準通貨が 'JPY' なら今と同じ列・見出し・値。'JPY' 以外を含む時だけ、見出しの「換算金額(円)」を
 *   注入した文言（`multiCurrencyHeaders`）に替え、その右に「換算通貨」の列を足す。丸めるのは**国内の記録（記録の通貨＝その記録の基準通貨）だけ**で、
 *   基準通貨が 'JPY' なら今と同じ `Math.round`、それ以外は注入した `roundInHome`（基準通貨の桁）。
 *   外貨の記録は元金額・換算金額とも生値のまま（訪日客の JPY の記録を円として丸めない）。
 */
export function buildHistoryCsv(
  rows: readonly CsvHistoryRow[],
  options: BuildHistoryCsvOptions,
): string {
  assertCsvLabels(options);
  // 形式は `'semicolon'` の時だけ変わる（省略・`'comma'`・知らない値は今のバイト）
  const delimiter: ',' | ';' = options.format === 'semicolon' ? ';' : ',';
  const decimal: '.' | ',' = options.format === 'semicolon' ? ',' : '.';
  const multiCurrency = hasNonJpyHome(rows);
  const localTime = hasSavedLocalTime(rows);
  const { roundInHome, multiCurrencyHeaders, localTimeHeaders, headerLabels, statusLabels } = options;
  if (multiCurrency && (!roundInHome || !multiCurrencyHeaders)) {
    // 円以外の基準通貨の記録を、丸めと見出しの文言なしに書き出さない（呼び出し側の配線漏れを黙って通さない）
    throw new Error('buildHistoryCsv: roundInHome and multiCurrencyHeaders are required for non-JPY home currencies');
  }
  if (localTime && !localTimeHeaders) {
    // 保存時の時差のある記録を、見出しの文言なしに書き出さない（「保存日時」が UTC と分からないまま2列を足さない）
    throw new Error('buildHistoryCsv: localTimeHeaders are required when a row has a saved local time');
  }
  const headers: string[] =
    multiCurrency && multiCurrencyHeaders
      ? multiCurrencyHeaderRow(headerLabels, multiCurrencyHeaders)
      : CSV_HEADER_KEYS.map((key) => headerLabels[key]);
  if (localTime && localTimeHeaders) {
    // 案C：2列を足す時だけ、先頭の「保存日時」を UTC と明示する（列の位置は変わらない）。足す2列は最後（レートの後ろ）
    headers[SAVED_AT_COLUMN] = localTimeHeaders.savedAtUtc;
    headers.push(localTimeHeaders.savedAtLocal, localTimeHeaders.utcOffset);
  }
  const lines: string[] = [toCsvLine(headers.map((header) => escapeCsvField(header, delimiter)), delimiter)];

  for (const row of rows ?? []) {
    // JPY建て記録は整数円が正本（`formatJpy`・`normalizeJpyInput`・SQL `ROUND(jpy_amount)`と同じ`Math.round`）。
    // 2026-09-18以前に保存された小数JPY（例: 1200.5）がDBに残り得るが、画面は常に¥1,201なので
    // CSVも同じ値にする（DBは書き換えない。書き出し時の表現だけ）。JPY記録は`foreign_amount`にも同じ円が
    // 入っているため「元金額」も揃えて丸める。**外貨記録は元金額・換算円とも生値のまま**（内部換算値の契約は変えない）。
    // 基準通貨が 'JPY' の記録では「国内の記録」＝`row.currency === 'JPY'` で、今と同じ判定・同じ丸め。
    const home = row.homeCurrency ?? 'JPY';
    const isDomesticRecord = row.currency === home;
    // 有限でない額は丸めずに空セルにする（`roundMoney` は NaN を 0 にするので、先に除く。`roundJpy` は NaN のまま返す）
    const roundHome = (value: number) =>
      home === 'JPY' || !roundInHome || !Number.isFinite(value) ? roundJpy(value) : roundInHome(value, home);
    const foreignAmount = isDomesticRecord ? roundHome(row.foreignAmount) : row.foreignAmount;
    const homeAmount = isDomesticRecord ? roundHome(row.jpyAmount) : row.jpyAmount;
    const cells = [
      escapeCsvField(row.createdAt, delimiter),
      escapeCsvField(row.entryDate, delimiter),
      escapeCsvField(options.tripName, delimiter),
      escapeCsvField(options.categoryLabelOf(row.category), delimiter),
      escapeCsvField(row.memo, delimiter),
      escapeCsvField(row.isPurchased ? statusLabels.purchased : statusLabels.candidate, delimiter),
      escapeCsvField(row.currency, delimiter),
      formatNumberCell(foreignAmount, decimal),
      formatNumberCell(homeAmount, decimal),
    ];
    if (multiCurrency) cells.push(escapeCsvField(home, delimiter));
    cells.push(formatNumberCell(row.rateUsed, decimal));
    // 時差の無い行は空のセル（補わない）。値は呼び出し側が作った文字（`UTC+09:00` は先頭が U なので数式の守りに当たらない）
    if (localTime) cells.push(escapeCsvField(row.savedAtLocal ?? null, delimiter), escapeCsvField(row.utcOffset ?? null, delimiter));
    lines.push(toCsvLine(cells, delimiter));
  }

  // 末尾にも改行を置く（POSIXのテキストファイル慣習。Excel/Sheetsとも空行として読まない）
  return lines.join(NEWLINE) + NEWLINE;
}

/** 先頭にUTF-8 BOMを付ける。既に付いていれば二重に付けない */
export function withUtf8Bom(csv: string): string {
  return csv.startsWith(UTF8_BOM) ? csv : `${UTF8_BOM}${csv}`;
}

/**
 * ファイル名に使えない文字（Windows/macOS/iOSの和集合）と、制御文字の範囲。
 * ハイフンと半角スペースは対象外（日付`2026-08-28`や旅行名中のハイフンを壊さないため）。
 */
const UNSAFE_FILENAME_CHARS = /[/\\:*?"<>|\u0000-\u001f]/g;

/**
 * ファイル名の一部として安全な文字列にする。
 *
 * 使えない文字を`_`へ、空白の連続を1つへ、前後の空白と`.`を落とす
 * （先頭の`.`は隠しファイル扱い、末尾の`.`はWindowsで無効なため）。
 * 空になった場合は呼び出し側がfallbackできるよう空文字を返す。
 * 長さは40文字で切る（旅行名が長くても共有シートで読めるファイル名に収める）。
 */
export function sanitizeFilenamePart(value: string | null | undefined, maxLength = 40): string {
  if (value == null) return '';
  const cleaned = value
    .replace(UNSAFE_FILENAME_CHARS, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .trim();
  return cleaned.slice(0, maxLength);
}

/**
 * 共有時に分かりやすいCSVファイル名を作る。
 * 例: `travel-rate-camera_韓国旅行_2026-08-28.csv`
 *
 * 旅行名がsanitize後に空になった場合は旅行名部分を省く
 * （`travel-rate-camera__2026-08-28.csv`のような二重区切りを作らない）。
 */
export function buildCsvFilename(tripName: string | null | undefined, dateKey: string): string {
  const safeTrip = sanitizeFilenamePart(tripName);
  const safeDate = sanitizeFilenamePart(dateKey, 10);
  const parts = ['travel-rate-camera', safeTrip, safeDate].filter((part) => part !== '');
  return `${parts.join('_')}.csv`;
}
