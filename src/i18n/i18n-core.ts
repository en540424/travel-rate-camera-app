/**
 * 多言語の共通コア（GX-01・2026-11-28）。React・RN・ライブラリに依存しない純粋関数だけを置く。
 *
 * ■ 言語の登録表（`APP_LANGUAGES`）
 *   アプリが画面を表示できる言語。初回は13言語（2026-12-03 の Human 決定）：ja・en・ko・zh-Hans・zh-Hant・th・es・fr・de・pt・id・vi・it。
 *   並びは Human の決定の順（言語の選択肢・iOS の言語のメニューの順）。
 *   **言語を足す時は、ここ（登録表・`FORMAT_LOCALE`・`matchLanguage`・`pluralCategory`）と辞書（`dict/` と `dict/index.ts`）、
 *   iOS の言語のメニュー（`app.config.js` の `IOS_APP_LANGUAGES`）、単位の体系（`utils/analytics-core.ts` の `axisUnitSystemOf`）を足す。**
 *   表示言語は「通貨」「旅行先」と独立（言語と通貨を一対一で結び付けない）。翻訳・OCR・読み上げの言語は画面の言語とは別の範囲。
 *
 * ■ 辞書
 *   キーは平らな文字列（`'trip.create.title'`）。値は文字列か、複数形の `{ one, other }`。
 *   `{name}` は補間。語順は言語ごとに文全体で持つ（文を断片に割らない）。
 *   ja が正本の辞書で、他の言語は同じキーを持つ（`i18n-dict.test.mjs` が一致を検査する）。
 *
 * ■ 欠けたキー
 *   表示言語 → 英語 → 日本語 の順に探し、どれにも無ければキーそのものを返す（画面を壊さない）。
 *   本番で欠けが出ないことは検査（GX-03）で担保する。
 *
 * ■ 複数形
 *   Hermes の `Intl.PluralRules` の対応を確かめていないため使わない。
 *   自前の規則で one か other だけを選ぶ（`pluralCategory`）。
 *   ja・ko・zh-Hans・zh-Hant・th・id・vi は数で語形が変わらない（常に other）。
 *   en・de・es・it・pt は 1 だけ one（pt は CLDR では 0 も one だが採らない。理由は `pluralCategory`）。
 *   fr は 0 と 1 が one（CLDR の規則。one の文も数字を `{count}` で持つ）。
 *   few・many を持つ言語（ロシア語・アラビア語など）は登録していない（足す時は `PluralForms` の拡張が要る）。
 */

export const APP_LANGUAGES = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'] as const;
export type AppLanguage = (typeof APP_LANGUAGES)[number];

/** 端末の言語がどれにも当たらない時の言語（海外の利用者に日本語を出さない） */
export const DEFAULT_LANGUAGE: AppLanguage = 'en';

/** 辞書の正本の言語（欠けたキーの最後の補い先） */
export const SOURCE_LANGUAGE: AppLanguage = 'ja';

export function isAppLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && (APP_LANGUAGES as readonly string[]).includes(value);
}

/** 日付・数値の書式に渡す BCP-47 の地域付きタグ（表示言語ごとに1つ。地域ごとの書式の違い〈en-GB・es-MX・de-CH など〉は GX-18） */
const FORMAT_LOCALE: Record<AppLanguage, string> = {
  ja: 'ja-JP',
  en: 'en-US',
  ko: 'ko-KR',
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  // 年を西暦でそろえる（辞書の日付の文も西暦で書いてある）。`th-TH` だけだと仏暦（2569 年など）になる
  th: 'th-TH-u-ca-gregory',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  pt: 'pt-BR',
  id: 'id-ID',
  vi: 'vi-VN',
  it: 'it-IT',
};

export function formatLocaleOf(language: AppLanguage): string {
  return FORMAT_LOCALE[language];
}

/**
 * 端末の言語の一覧（好みの順。例 `['ko-KR', 'en-US']`）から表示言語を決める。
 * - 中国語（`zh`）と広東語（`yue`）は 字体 → 地域 → 既定 の順で決める：`Hans` を含む → 簡体字／`Hant` を含む・地域 TW・HK・MO → 繁体字／
 *   `zh` でそれ以外（`zh`・`zh-CN`・`zh-SG`・`zh-MY` など）→ 簡体字／`yue` で字体も地域も決まらない → 繁体字（簡体字の利用者に繁体字を出さない）
 * - インドネシア語は `id` と古いコード `in`（Android・Java の旧い表記）の両方を `id` に当てる
 * - どれにも当たらなければ次の候補へ。最後まで当たらなければ `DEFAULT_LANGUAGE`
 */
export function resolveAppLanguage(preferredTags: readonly (string | null | undefined)[]): AppLanguage {
  for (const raw of preferredTags) {
    const lang = matchLanguage(raw);
    if (lang) return lang;
  }
  return DEFAULT_LANGUAGE;
}

function matchLanguage(raw: string | null | undefined): AppLanguage | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const parts = raw.trim().replace(/_/g, '-').split('-');
  const base = parts[0].toLowerCase();
  const rest = parts.slice(1).map((p) => p.toLowerCase());
  switch (base) {
    case 'ja':
      return 'ja';
    case 'en':
      return 'en';
    case 'ko':
      return 'ko';
    case 'th':
      return 'th';
    case 'es':
      return 'es';
    case 'fr':
      return 'fr';
    case 'de':
      return 'de';
    case 'pt':
      return 'pt';
    case 'id':
    case 'in': // 古いコード（Android・Java の旧い表記）
      return 'id';
    case 'vi':
      return 'vi';
    case 'it':
      return 'it';
    case 'zh':
    case 'yue': // 広東語（香港・マカオ）は繁体字で読む
      if (rest.includes('hans')) return 'zh-Hans';
      if (rest.includes('hant') || rest.some((p) => p === 'tw' || p === 'hk' || p === 'mo')) return 'zh-Hant';
      return base === 'yue' ? 'zh-Hant' : 'zh-Hans'; // 字体も地域も決まらない：中国語は簡体字・広東語は繁体字
    default:
      return null;
  }
}

export type PluralForms = { one?: string; other: string };
export type DictValue = string | PluralForms;
export type Dictionary = Readonly<Record<string, DictValue>>;
export type Params = Readonly<Record<string, string | number>>;

/**
 * 複数形の区分（自前の規則。上のコメント参照）
 * - en・de・es・it・pt：`Math.abs(count) === 1` の時だけ one（0・2・1.5 は other）。
 *   pt を 1 だけにする理由：ブラジルの実用では「0 itens」「0 dias」が普通。CLDR の pt は 0 も one（「0 item」）だが、採らない
 * - fr：`Math.abs(count) < 2`（0・1・1.5 が one。CLDR の規則）。one の文も数字を `{count}` で持つ
 * - ja・ko・zh-Hans・zh-Hant・th・id・vi：常に other
 */
export function pluralCategory(language: AppLanguage, count: number): 'one' | 'other' {
  switch (language) {
    case 'en':
    case 'de':
    case 'es':
    case 'it':
    case 'pt':
      return Math.abs(count) === 1 ? 'one' : 'other';
    case 'fr':
      return Math.abs(count) < 2 ? 'one' : 'other';
    default:
      return 'other';
  }
}

/** `{name}` を値で置き換える。値が無い名前はそのまま残す（欠けに気づけるように） */
export function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => {
    if (!Object.hasOwn(params, name)) return whole;
    const v = params[name];
    return v === undefined || v === null ? whole : String(v);
  });
}

/** 文の中の補間名（検査で全言語の一致を見るために使う） */
export function placeholdersOf(value: DictValue): string[] {
  const texts = typeof value === 'string' ? [value] : [value.one ?? '', value.other];
  const names = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(/\{([A-Za-z0-9_]+)\}/g)) names.add(m[1]);
  return [...names].sort();
}

export type Dictionaries = Readonly<Record<AppLanguage, Dictionary>>;

function lookup(dicts: Dictionaries, language: AppLanguage, key: string): { value: DictValue; language: AppLanguage } | null {
  for (const lang of [language, DEFAULT_LANGUAGE, SOURCE_LANGUAGE] as const) {
    const dict = dicts[lang];
    if (dict && Object.hasOwn(dict, key)) return { value: dict[key], language: lang };
  }
  return null;
}

/**
 * 訳を引く。複数形の値は `params.count` で語形を選ぶ（count が無ければ other）。
 * 見つからなければキーそのもの（画面を壊さない・検査で欠けを止める）。
 */
export function translate(dicts: Dictionaries, language: AppLanguage, key: string, params?: Params): string {
  const hit = lookup(dicts, language, key);
  if (!hit) return key;
  const { value } = hit;
  if (typeof value === 'string') return interpolate(value, params);
  const count = params?.count === undefined ? NaN : Number(params.count);
  const form = Number.isFinite(count) && pluralCategory(hit.language, count) === 'one' && value.one !== undefined ? value.one : value.other;
  return interpolate(form, params);
}

/**
 * 起動時の表示言語。
 * - 多言語の画面が無効（`SHOW_MULTILINGUAL_UI` も開発のプレビューも無い）なら常に日本語（本番の今の挙動）
 * - Web（静的出力のサーバー描画とブラウザの初回描画）は日本語。ビルド機の言語で HTML を作らず、
 *   初回の描画を HTML と揃える（ハイドレーションの食い違いを防ぐ）。ブラウザの言語へはマウントの後に切り替える
 *   （`index.ts` の `applyDeviceLanguage`）
 * - それ以外（iPhone のアプリ）は端末の言語の一覧から決める
 */
export function decideInitialLanguage(input: {
  multilingual: boolean;
  isWeb: boolean;
  preferredTags: readonly (string | null | undefined)[];
}): AppLanguage {
  if (!input.multilingual || input.isWeb) return SOURCE_LANGUAGE;
  return resolveAppLanguage(input.preferredTags);
}

/** 端末の言語の一覧：`navigator.languages` → `navigator.language` → 無い時だけ `Intl` の既定のロケール */
export function collectPreferredTags(nav: { languages?: readonly string[]; language?: string } | undefined, intlLocale: string | undefined): string[] {
  if (nav?.languages?.length) return [...nav.languages];
  if (nav?.language) return [nav.language];
  return intlLocale ? [intlLocale] : [];
}

/**
 * アプリ内で表示言語を切り替えられるか（H-GX02 の仮決定・GX-02）。本番の iPhone は iOS のアプリ別の言語に従い、
 * アプリ内では変えない（権限ダイアログ・StoreKit・通知と食い違わないため）。切り替えるのは開発のプレビューと、
 * 多言語を有効にした後の Web だけ
 */
export function canSwitchLanguageInApp(input: { devPreview: boolean; multilingualUi: boolean; isWeb: boolean }): boolean {
  return input.devPreview || (input.multilingualUi && input.isWeb);
}

export type Translator = (key: string, params?: Params) => string;

/**
 * 翻訳関数。`keyAlias`（元のキー → 置き換え先のキー）があれば、引く前にキーを置き換える（GX-18 G6・設計書 §4-6。英語の日付の並びを地域で
 * 月/日 ↔ 日/月 に切り替えるため。画面は変えない）。**`keyAlias` が無い（フラグが無効・並びが default の）時は、変更前と同じく `translate` を呼ぶだけ**。
 */
export function createTranslator(dicts: Dictionaries, language: AppLanguage, keyAlias?: Readonly<Record<string, string>>): Translator {
  if (!keyAlias) return (key, params) => translate(dicts, language, key, params);
  return (key, params) => translate(dicts, language, Object.hasOwn(keyAlias, key) ? keyAlias[key] : key, params);
}

/**
 * 設定の「表示言語」の区画の形（GX-02）。`switch`＝アプリの中で切り替える（開発・Web）。`system`＝今の言語と「iOS の設定を開く」（多言語を出す iPhone）。
 * `none`＝出さない（多言語を出していない・Android。iOS の案内を他の OS に出さない）
 */
export function decideLanguageSetting(input: { devPreview: boolean; multilingualUi: boolean; isWeb: boolean; isIos: boolean }): 'switch' | 'system' | 'none' {
  if (canSwitchLanguageInApp(input)) return 'switch';
  return input.multilingualUi && input.isIos ? 'system' : 'none';
}
