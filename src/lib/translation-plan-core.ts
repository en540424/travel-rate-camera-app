/**
 * 訳先・訳元・翻訳の要否の純粋関数（GX-09 U2・設計書 §4-1〜§4-3・§2-2・§2-3）。
 * 画面・hook・サービスの呼び出しは変えない（まだどこからも呼ばれない。U4 で配線する）。
 *
 * 守ること：
 * - 訳元と訳先が同じ言語の要求を作らない（INV-GX09-07）。比べるのはアプリの言語コード（正規化済み）どうしだけ
 * - 表示 ja × 今の7通貨（legacy）は、今の動きを1文字も変えない（`LEGACY_JA_SOURCE`・今の `resolveSourceLanguageForText`）
 * - 自分の言語の看板を別の言語として訳さない。訳すべき別の現地の言語を落とす組は「現地の言語を選ぶ」の案内で補う
 *
 * このファイルが import するのは、型と、副作用の無い純粋な値（文字種の判定・OCR の言語の表）だけ。
 * 正規表現は後読みを使わない（端末の JavaScript エンジンの対応を当てにしない）。
 */
import type { CurrencyCode } from '@/constants/currencies';
import { getOcrLanguagesForCurrency } from '@/config/ocr-languages';
import type { AppLanguage } from '@/i18n/i18n-core';
import { resolveSourceLanguageForText } from '@/lib/live-text-core';
import { resolveInitialLanguages } from '@/lib/text-translation-core';
import { type ConversionDisplayPlan, type SmartCameraMode, smartCameraMode } from '@/utils/conversion-display-core';
import { ocrPriceReadingEnabled } from '@/utils/extract-prices';

// MARK: - 型

/** アプリの中の言語コード（正規化済み）：表示言語の13＋現地の言語（§4-1）。比べるのはこれどうしだけ */
export type TranslationLanguage = string & { readonly __kind: 'app' };
/** 端末の一覧（getSupportedLanguages）の識別子。翻訳の呼び出しに渡す時だけ使う */
export type DeviceLanguageId = string & { readonly __kind: 'device' };

/** 行の文字種。`none`＝文字が無い（数字・記号だけ） */
export type LineScript =
  | 'hangul'
  | 'thai'
  | 'kana'
  | 'han'
  | 'latin'
  | 'cyrillic'
  | 'arabic'
  | 'hebrew'
  | 'devanagari'
  | 'greek'
  | 'none';

const lang = (code: string): TranslationLanguage => code as TranslationLanguage;

// MARK: - 4-1 表

/**
 * 通貨 → 現地の言語（並び＝値札・メニューに多く書かれる順の推定。Human・実機で見直してよい＝H-GX09-5）。
 * 33通貨すべて（`Record` で網羅を型が強制）。DB は変えない。
 */
export const CURRENCY_LOCAL_LANGUAGES: Readonly<Record<CurrencyCode, readonly TranslationLanguage[]>> = {
  USD: [lang('en')],
  KRW: [lang('ko')],
  TWD: [lang('zh-Hant')],
  THB: [lang('th')],
  EUR: [lang('fr'), lang('es'), lang('it'), lang('de'), lang('nl'), lang('pt')],
  GBP: [lang('en')],
  JPY: [lang('ja')],
  AED: [lang('ar'), lang('en')],
  AUD: [lang('en')],
  BRL: [lang('pt')],
  CAD: [lang('en'), lang('fr')],
  CHF: [lang('de'), lang('fr'), lang('it')],
  CNY: [lang('zh-Hans')],
  CZK: [lang('cs')],
  DKK: [lang('da')],
  EGP: [lang('ar')],
  HKD: [lang('zh-Hant'), lang('en')],
  HUF: [lang('hu')],
  IDR: [lang('id')],
  ILS: [lang('he')],
  INR: [lang('en'), lang('hi')],
  MXN: [lang('es')],
  MYR: [lang('en'), lang('ms'), lang('zh-Hans')],
  NOK: [lang('nb')],
  NZD: [lang('en')],
  PHP: [lang('en'), lang('fil')],
  PLN: [lang('pl')],
  SAR: [lang('ar')],
  SEK: [lang('sv')],
  SGD: [lang('en'), lang('zh-Hans'), lang('ms')],
  TRY: [lang('tr')],
  VND: [lang('vi')],
  ZAR: [lang('en'), lang('af')],
};

/**
 * 表示 ja × 今の7通貨の主な訳元（旧い表 `translation-languages.ts`〈U5 で削除〉の値をそのまま写す。変えない）。
 * 今の利用者の訳を1文字も変えないための固定のデータ（INV-GX09-01）。
 */
export const LEGACY_JA_SOURCE: Readonly<Record<'USD' | 'KRW' | 'TWD' | 'THB' | 'EUR' | 'GBP' | 'JPY', string | null>> = {
  USD: 'en',
  GBP: 'en',
  EUR: 'en',
  KRW: 'ko',
  TWD: 'zh-Hant',
  THB: 'th',
  JPY: null,
};

function isLegacyLocal(local: CurrencyCode): local is keyof typeof LEGACY_JA_SOURCE {
  return Object.prototype.hasOwnProperty.call(LEGACY_JA_SOURCE, local);
}

// MARK: - 文字種

// 正規表現の範囲は \u の書き方で持つ（日本語の直書きの数に入れない・後読みを使わない）
// かなの範囲。中黒（U+30FB）・長音符（U+30FC）・半角の長音符（U+FF70）は、漢字・ハングルの行にも出る記号なのでかなに数えない
const KANA_PATTERN = /[\u3040-\u30fa\u30fd-\u30ff\u31f0-\u31ff\uff66-\uff6f\uff71-\uff9f]/;
const SCRIPT_PATTERNS: readonly (readonly [Exclude<LineScript, 'kana' | 'none'>, RegExp])[] = [
  ['hangul', /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/g],
  ['thai', /[\u0e00-\u0e7f]/g],
  ['han', /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g],
  ['latin', /[A-Za-z\u00c0-\u024f]/g],
  ['cyrillic', /[\u0400-\u04ff]/g],
  ['arabic', /[\u0600-\u06ff]/g],
  ['hebrew', /[\u0590-\u05ff]/g],
  ['devanagari', /[\u0900-\u097f]/g],
  ['greek', /[\u0370-\u03ff]/g],
];

/**
 * 行の主な文字種。`live-text-core.ts` の `detectDominantScript`（変えない）に、アラビア・ヘブライ・デーヴァナーガリー・ギリシャを足した物。
 * 中黒・長音符を除くかなが1文字でもあれば `kana`（漢字だけでは中国語と区別できないため。`김밥・라면` や `牛肉麵・水餃` をかなの行にしない）。数が同じ時は上の並びの先（`AB 牛肉` は han）
 */
export function detectLineScript(text: string): LineScript {
  if (KANA_PATTERN.test(text)) return 'kana';
  let best: LineScript = 'none';
  let bestCount = 0;
  for (const [script, pattern] of SCRIPT_PATTERNS) {
    const count = text.match(pattern)?.length ?? 0;
    if (count > bestCount) {
      best = script;
      bestCount = count;
    }
  }
  return best;
}

function baseLanguage(code: string): string {
  return code.split('-')[0].toLowerCase();
}

/**
 * 現地の言語の文字種。`ja` は `kana`（漢字の行でも `ja` を使う言語として数える所は `languageUsesScript` が補う）。
 * ko→hangul・th→thai・zh-*→han・ru/uk/bg→cyrillic・ar→arabic・he→hebrew・hi→devanagari・el→greek・それ以外→latin
 */
export function scriptOfLocalLanguage(code: string): LineScript {
  switch (baseLanguage(code)) {
    case 'ko':
      return 'hangul';
    case 'th':
      return 'thai';
    case 'ja':
      return 'kana';
    case 'zh':
      return 'han';
    case 'ru':
    case 'uk':
    case 'bg':
      return 'cyrillic';
    case 'ar':
      return 'arabic';
    case 'he':
      return 'hebrew';
    case 'hi':
      return 'devanagari';
    case 'el':
      return 'greek';
    default:
      return 'latin';
  }
}

/** その言語が、その文字種の行を書く言語か（`ja` は漢字の行も書く） */
function languageUsesScript(code: string, script: LineScript): boolean {
  const own = scriptOfLocalLanguage(code);
  return own === script || (script === 'han' && baseLanguage(code) === 'ja');
}

/** 文字種ごとの既定の言語（現地の言語に無い文字種の行）。漢字・それ以外は null */
function defaultLanguageOfScript(script: LineScript): TranslationLanguage | null {
  switch (script) {
    case 'hangul':
      return lang('ko');
    case 'thai':
      return lang('th');
    case 'kana':
      return lang('ja');
    case 'latin':
      return lang('en');
    default:
      return null;
  }
}

/** OCR の言語 → 読む文字種。表に無い言語は `scriptOfLocalLanguage(言語の部分)` */
export const OCR_LANGUAGE_SCRIPTS: Readonly<Record<string, readonly LineScript[]>> = {
  'ja-JP': ['kana', 'han', 'latin'],
  'ko-KR': ['hangul'],
  'zh-Hant': ['han'],
  'zh-Hans': ['han'],
  'th-TH': ['thai'],
  'en-US': ['latin'],
};

/** `getOcrLanguagesForCurrency(local)` の言語の文字種の和 */
export function ocrReadableScripts(local: CurrencyCode): ReadonlySet<LineScript> {
  const scripts = new Set<LineScript>();
  for (const ocrLanguage of getOcrLanguagesForCurrency(local)) {
    const known = Object.prototype.hasOwnProperty.call(OCR_LANGUAGE_SCRIPTS, ocrLanguage) ? OCR_LANGUAGE_SCRIPTS[ocrLanguage] : null;
    for (const script of known ?? [scriptOfLocalLanguage(baseLanguage(ocrLanguage))]) scripts.add(script);
  }
  return scripts;
}

// MARK: - 4-2 端末の識別子とアプリの言語コード・訳先

const ZH_HANT_IDS = new Set(['zh-hant', 'zh-tw', 'zh-hk', 'zh-mo', 'zh-hant-tw', 'zh-hant-hk']);
const ZH_HANS_IDS = new Set(['zh-hans', 'zh-cn', 'zh-sg', 'zh-hans-cn', 'zh']);

/**
 * 端末の識別子 → アプリの言語コード。`zh` は上の表だけ（前方一致しない・表に無い `zh-*` は null）。
 * `pt`・`pt-BR`・`pt-PT`→`pt`。それ以外は言語の部分を小文字にした物（`en-GB`→`en`・`es-MX`→`es`）
 */
export function fromDeviceIdentifier(id: string): TranslationLanguage | null {
  if (typeof id !== 'string') return null;
  const normalized = id.trim().replace(/_/g, '-').toLowerCase();
  if (normalized.length === 0) return null;
  const base = normalized.split('-')[0];
  if (base.length === 0) return null;
  if (base === 'zh') {
    if (ZH_HANT_IDS.has(normalized)) return lang('zh-Hant');
    if (ZH_HANS_IDS.has(normalized)) return lang('zh-Hans');
    return null;
  }
  return lang(base);
}

/**
 * アプリの言語コード → 端末の一覧の中の識別子（一覧の順で最初に写る物）。
 * 一覧が null・空ならコードそのもの。一覧に無ければ null
 */
export function toDeviceIdentifier(code: TranslationLanguage, supported: readonly string[] | null): DeviceLanguageId | null {
  if (supported == null || supported.length === 0) return code as unknown as DeviceLanguageId;
  for (const id of supported) {
    if (fromDeviceIdentifier(id) === code) return id as DeviceLanguageId;
  }
  return null;
}

/** 翻訳の呼び出しに渡す識別子。一覧に無い時もコードそのものを渡す（黙って落とさない。可否の確認が unsupported を返し、案内が出る） */
export function nativeLanguageId(code: TranslationLanguage, supported: readonly string[] | null): string {
  return toDeviceIdentifier(code, supported) ?? code;
}

export type TranslationTarget = { language: TranslationLanguage; deviceId: string; fallbackFrom: TranslationLanguage | null } | null;

/**
 * 訳先。上から順：
 * ①表示言語が `ja` → 常に ja（supported を見ない。今の ja の固定と同じ）②supported が null か空 → 表示言語そのもの
 * ③supported の中で正規化して表示言語と同じ最初の識別子 ④同じく `en` に写る最初の識別子（fallbackFrom に表示言語）⑤それ以外 null（翻訳しない）
 */
export function resolveTranslationTarget(display: AppLanguage, supported: readonly string[] | null): TranslationTarget {
  const displayLanguage = lang(display);
  if (display === 'ja') return { language: displayLanguage, deviceId: 'ja', fallbackFrom: null };
  if (supported == null || supported.length === 0) return { language: displayLanguage, deviceId: display, fallbackFrom: null };
  for (const id of supported) {
    if (fromDeviceIdentifier(id) === displayLanguage) return { language: displayLanguage, deviceId: id, fallbackFrom: null };
  }
  const english = lang('en');
  for (const id of supported) {
    if (fromDeviceIdentifier(id) === english) return { language: english, deviceId: id, fallbackFrom: displayLanguage };
  }
  return null;
}

export type UnsupportedCause = 'source' | 'target' | 'pair' | 'unknown';

/** 可否の確認が `unsupported` を返した時の原因（supported が null・空→unknown・訳元が無い→source・訳先が無い→target・両方ある→pair） */
export function unsupportedCause(source: TranslationLanguage, target: TranslationLanguage, supported: readonly string[] | null): UnsupportedCause {
  if (supported == null || supported.length === 0) return 'unknown';
  if (toDeviceIdentifier(source, supported) == null) return 'source';
  if (toDeviceIdentifier(target, supported) == null) return 'target';
  return 'pair';
}

// MARK: - 4-3 訳元と要否

export type TranslationPlan =
  | { kind: 'legacy'; local: CurrencyCode; primary: string | null; target: 'ja' }
  | {
      kind: 'general';
      local: CurrencyCode;
      /** `CURRENCY_LOCAL_LANGUAGES[local]` */
      languages: readonly TranslationLanguage[];
      target: TranslationLanguage;
      /** U8 で選んだ現地の言語（U8 の前・未選択は null） */
      chosen: TranslationLanguage | null;
      /** その旅行の OCR が読む文字種 */
      readableScripts: ReadonlySet<LineScript>;
    };

type GeneralPlan = Extract<TranslationPlan, { kind: 'general' }>;

/**
 * 計画。表示 ja（訳先 ja）かつ L が今の7通貨の時だけ legacy（今の動きの写し）。それ以外は general。
 * local は旅行の L（旅行なしは画面で選んだ通貨）。chosen は legacy では無視する
 */
export function resolveTranslationPlan(local: CurrencyCode, target: TranslationLanguage, chosen?: TranslationLanguage | null): TranslationPlan {
  if (target === 'ja' && isLegacyLocal(local)) {
    return { kind: 'legacy', local, primary: LEGACY_JA_SOURCE[local], target: 'ja' };
  }
  return {
    kind: 'general',
    local,
    languages: CURRENCY_LOCAL_LANGUAGES[local],
    target,
    chosen: chosen ?? null,
    readableScripts: ocrReadableScripts(local),
  };
}

/**
 * general の文字種ごとの訳元（§2-2 の 2 の規則そのもの。上から順）：
 * ①`none`→null ②chosen があり chosen の文字種が script（漢字の行は `ja` も）→ chosen が訳先なら null・違えば chosen
 * ③`same`＝languages のうち文字種が script の言語（漢字の行は `ja` も）④`same` に訳先がある→null（自分の言語の看板を訳さない）
 * ⑤`same` がある→先頭 ⑥`same` が空→文字種の既定（hangul→ko・thai→th・kana→ja・latin→en・他→null）。既定が訳先なら null
 */
export function scriptSource(
  script: LineScript,
  languages: readonly TranslationLanguage[],
  target: TranslationLanguage,
  chosen: TranslationLanguage | null,
): TranslationLanguage | null {
  if (script === 'none') return null;
  if (chosen != null && languageUsesScript(chosen, script)) return chosen === target ? null : chosen;
  const same = languages.filter((language) => languageUsesScript(language, script));
  if (same.includes(target)) return null;
  if (same.length > 0) return same[0];
  const fallback = defaultLanguageOfScript(script);
  return fallback != null && fallback !== target ? fallback : null;
}

/**
 * 1行の訳元。null＝訳さない。legacy は今の `resolveSourceLanguageForText(text, primary, 'ja')` をそのまま返す（primary が null なら null）。
 * general は `scriptSource(detectLineScript(text), …)`
 */
export function resolveLineSource(text: string, plan: TranslationPlan): string | null {
  if (plan.kind === 'legacy') {
    return plan.primary == null ? null : resolveSourceLanguageForText(text, plan.primary, 'ja');
  }
  return scriptSource(detectLineScript(text), plan.languages, plan.target, plan.chosen);
}

/** 現地の言語（＋chosen）の文字種を、languages の並びの順に重複なしで（`ja` は かな と 漢字） */
export function scriptsOf(plan: GeneralPlan): readonly LineScript[] {
  const scripts: LineScript[] = [];
  const add = (script: LineScript) => {
    if (!scripts.includes(script)) scripts.push(script);
  };
  const addLanguage = (code: string) => {
    add(scriptOfLocalLanguage(code));
    if (baseLanguage(code) === 'ja') add('han');
  };
  for (const language of plan.languages) addLanguage(language);
  if (plan.chosen != null) addLanguage(plan.chosen);
  return scripts;
}

/**
 * 翻訳が要るか。legacy：primary != null。
 * general：`scriptsOf` のうち `readableScripts`（その旅行の OCR が読む文字種）にある文字種のどれかで `scriptSource` が null でない（INV-GX09-08）
 */
export function needsTranslation(plan: TranslationPlan): boolean {
  if (plan.kind === 'legacy') return plan.primary != null;
  return scriptsOf(plan).some(
    (script) => plan.readableScripts.has(script) && scriptSource(script, plan.languages, plan.target, plan.chosen) != null,
  );
}

/**
 * 主な訳元（翻訳タブの初期値）。legacy は primary。general は `scriptsOf` の順で、まず `readableScripts` にある文字種の `scriptSource` の最初の非 null、
 * 無ければ OCR が読まない文字種も含めて最初の非 null、それも無ければ null。要否とは独立（翻訳タブは打ち込み・貼り付けもあるので OCR に縛らない）
 */
export function primarySource(plan: TranslationPlan): string | null {
  if (plan.kind === 'legacy') return plan.primary;
  const scripts = scriptsOf(plan);
  for (const readableOnly of [true, false]) {
    for (const script of scripts) {
      if (readableOnly && !plan.readableScripts.has(script)) continue;
      const source = scriptSource(script, plan.languages, plan.target, plan.chosen);
      if (source != null) return source;
    }
  }
  return null;
}

/**
 * 「現地の言語を選ぶ」の案内を出すか：general・chosen が null・訳先が languages にある・訳先と同じ文字種の別の現地の言語がある・
 * OCR がその文字種を読む（legacy は出さない）
 */
export function offersLocalLanguageChoice(plan: TranslationPlan): boolean {
  if (plan.kind === 'legacy') return false;
  if (plan.chosen != null) return false;
  if (!plan.languages.includes(plan.target)) return false;
  const targetScript = scriptOfLocalLanguage(plan.target);
  if (!plan.readableScripts.has(targetScript)) return false;
  return plan.languages.some((language) => language !== plan.target && scriptOfLocalLanguage(language) === targetScript);
}

export type MemoSourceGroup = { source: string; lineIndexes: readonly number[] };

/**
 * メモ候補の翻訳の組。legacy：primary が null か行が無ければ `[]`、それ以外は全行を primary の1組。
 * general：`needsTranslation` が偽なら `[]`。真なら行ごとの `resolveLineSource` で組に分け（最初に出た訳元の順）、null の行はどの組にも入れない。
 * 行の番号は元の並び
 */
export function memoSourceGroups(lines: readonly string[], plan: TranslationPlan): readonly MemoSourceGroup[] {
  if (lines.length === 0) return [];
  if (plan.kind === 'legacy') {
    if (plan.primary == null) return [];
    return [{ source: plan.primary, lineIndexes: lines.map((_, index) => index) }];
  }
  if (!needsTranslation(plan)) return [];
  const groups: { source: string; lineIndexes: number[] }[] = [];
  lines.forEach((text, index) => {
    const source = resolveLineSource(text, plan);
    if (source == null) return;
    const existing = groups.find((group) => group.source === source);
    if (existing != null) existing.lineIndexes.push(index);
    else groups.push({ source, lineIndexes: [index] });
  });
  return groups;
}

// MARK: - 訳先の読み込み（U3 の hook が結ぶ判断。純粋な関数だけ。読み込みの入れ物は supported-languages-store.ts）

/** 端末の翻訳環境（`getTranslationEnvironment()` の戻り値の形） */
export type TranslationEnvironmentLike = { osSupported: boolean; supportedLanguages: readonly string[] };

/**
 * 端末の翻訳環境 → 対応言語の一覧（`resolveTranslationTarget` の supported）。
 * OS が非対応（iOS 18 未満・native が読めない・iOS 以外）・環境が無い・一覧が空（取得の失敗）は **null**
 * （空の配列を「対応言語が無い」と読まない。null も空もコアでは同じ「まだ読めていない」扱い）
 */
export function supportedFromEnvironment(env: TranslationEnvironmentLike | null | undefined): readonly string[] | null {
  if (env == null || env.osSupported !== true) return null;
  const list = env.supportedLanguages;
  if (!Array.isArray(list)) return null;
  const strings = list.filter((id): id is string => typeof id === 'string' && id.length > 0);
  return strings.length > 0 ? strings : null;
}

/** 読み込みの状態。ready が偽（読み込み中）の間の supported は null */
export type SupportedLanguagesSnapshot =
  | { readonly ready: false; readonly supported: null; readonly environment: null }
  | { readonly ready: true; readonly supported: readonly string[] | null; readonly environment: TranslationEnvironmentLike | null };

/**
 * 端末の対応言語を**読み直すか**（翻訳タブを開いた時の判断。入れ物は覚えた結果を返すだけなので、失敗・空の時だけ読み直す）。
 * 読み込み中（ready が偽）は読み直さない（重ねない・待つ）。読めた一覧がある時・OS が非対応の時（読み直しても変わらない）は読み直さない。
 * 読み取りの失敗（環境が null）・OS は対応しているのに一覧が空の時だけ読み直す。
 * **表示言語では分けない**：ja 以外は読み直しで訳先が途中で英語に替わる・翻訳しない（null）になることがあるが、使えないままにするより読み直す
 * （表示 ja の訳先は常に ja で一覧に左右されない）
 */
export function shouldReloadSupportedLanguages(snapshot: SupportedLanguagesSnapshot): boolean {
  if (!snapshot.ready) return false;
  const environment = snapshot.environment;
  if (environment == null) return true;
  if (environment.osSupported !== true) return false;
  return snapshot.supported == null;
}

/** 翻訳タブが描くための、端末の環境の見え方。読み込み前・読み取りの失敗（null）は「まだ分からない」（どちらも null） */
export function tabEnvironmentView(environment: TranslationEnvironmentLike | null): {
  osSupported: boolean | null;
  supportedLanguages: readonly string[] | null;
} {
  return { osSupported: environment?.osSupported ?? null, supportedLanguages: environment?.supportedLanguages ?? null };
}

/**
 * 言語選択の画面（`translation-language-select.tsx`）の一覧。**翻訳タブと同じ入れ物の読み**を使い、画面が自分で端末へ読みに行かない
 * （一覧が翻訳タブと食い違わない）。null＝読み込み中（画面は読み込み中の表示）。
 * 読み込みが済んだら、端末が答えた一覧そのまま（OS が非対応・取得の失敗・読み取りの失敗は空の配列＝画面が「取得できません」を出す）。
 * `reloading`＝開いた時の読み直しの最中（失敗・空の時に読み直している間に、古い失敗を「取得できません」として見せない）
 */
export function languageListForSelect(snapshot: SupportedLanguagesSnapshot, reloading: boolean): readonly string[] | null {
  if (!snapshot.ready || reloading) return null;
  return snapshot.environment?.supportedLanguages ?? [];
}

/**
 * 言語選択の画面を開いた時、覚えた結果が「読み直す条件」を満たすか（＝読み直しの間は読み込み中を出すか）。
 * 条件は翻訳タブと同じ（`shouldReloadSupportedLanguages`）：失敗・一覧が空の時だけ。読み込みがまだ（ready が偽）なら最初の読みを待つ（読み込み中）
 */
export function selectScreenReloading(snapshot: SupportedLanguagesSnapshot): boolean {
  return snapshot.ready && shouldReloadSupportedLanguages(snapshot);
}

/**
 * hook が返す物：訳先（null＝翻訳しない）・読み込みが済んだか・端末の一覧・**訳先が決まったか**（decided）・表示言語・端末の環境そのもの。
 * decided：表示 ja は読み込みを待たず常に決まっている（今の ja の動きを変えない）。ja 以外は読み込みが済んでから（途中で訳先が英語へ切り替わる事を無くす）。
 * environment：翻訳タブが OS 非対応・一覧が空を別々に描くための、読んだままの値（読み込み前・読み取りの失敗は null）
 */
export type TranslationTargetState = {
  target: TranslationTarget;
  ready: boolean;
  supported: readonly string[] | null;
  decided: boolean;
  display: AppLanguage;
  environment: TranslationEnvironmentLike | null;
};

/**
 * 表示言語と読み込みの状態から訳先を決める。読み込み中（ready が偽）は supported＝null で決める
 * （表示 ja は常に ja。ja 以外は表示言語そのもの。読み込みが済んで英語への切り替え・null になることがある → 呼ぶ側は ready を見る）
 */
export function translationTargetState(display: AppLanguage, snapshot: SupportedLanguagesSnapshot): TranslationTargetState {
  return {
    target: resolveTranslationTarget(display, snapshot.supported),
    ready: snapshot.ready,
    supported: snapshot.supported,
    decided: display === 'ja' || snapshot.ready,
    display,
    environment: snapshot.environment,
  };
}

// MARK: - 画面の配線（U4。画面は下の関数を呼んで結ぶだけ。言語の比較・'ja' の判定は画面に書かない）

/** 画面ごとの翻訳の状態（旅行の L と訳先の状態から決める） */
export type ScreenTranslation = {
  /** 訳先が決まったか。偽の間（ja 以外で読み込み中）は何も出さない・送らない */
  decided: boolean;
  /** 訳先（決まっていない・翻訳しない時は null） */
  target: NonNullable<TranslationTarget> | null;
  /** L と訳先が決まっている時の計画（L が無い・訳先が無い時は null） */
  plan: TranslationPlan | null;
  /** 翻訳を出すか（plan があり needsTranslation が真） */
  translate: boolean;
  /** 翻訳の呼び出しに渡す訳先の識別子（legacy は常に 'ja'）。訳先が無い時は null */
  targetLanguage: string | null;
  /** 訳先が決まったが、端末が表示言語も英語も持たない時の表示言語（今ある「対応していません」の案内に使う）。それ以外は null */
  unsupportedTarget: TranslationLanguage | null;
};

/**
 * 引数は文字列と真偽だけ（描くたびに作り直さないため、画面は値そのものでなく文字列を依存に使う）。
 * `localLanguage`（GX-09 U8）：旅行ごとに選んだ現地の言語。`chosen` は、その旅行の現地の言語の表（`CURRENCY_LOCAL_LANGUAGES[local]`）にある時だけ
 * 計画の `chosen` に渡す（表に無い物・legacy は無視）。`pending`＝選択の読み込み中は、訳先が決まっていない時と同じ（何も出さない・送らない）。
 * 渡さない（旅行なし・読む必要が無い）時は今までと同じ
 */
export function resolveScreenTranslation(input: {
  local: CurrencyCode | null;
  display: AppLanguage;
  decided: boolean;
  language: string | null;
  deviceId: string | null;
  fallbackFrom: string | null;
  localLanguage?: { chosen: string | null; pending: boolean };
}): ScreenTranslation {
  if (!input.decided || input.localLanguage?.pending === true) return { decided: false, target: null, plan: null, translate: false, targetLanguage: null, unsupportedTarget: null };
  if (input.language == null || input.deviceId == null) {
    return { decided: true, target: null, plan: null, translate: false, targetLanguage: null, unsupportedTarget: lang(input.display) };
  }
  const target = {
    language: lang(input.language),
    deviceId: input.deviceId,
    fallbackFrom: input.fallbackFrom == null ? null : lang(input.fallbackFrom),
  };
  if (input.local == null) {
    return { decided: true, target, plan: null, translate: false, targetLanguage: target.deviceId, unsupportedTarget: null };
  }
  const chosen = input.localLanguage?.chosen ?? null;
  const plan = resolveTranslationPlan(input.local, target.language, chosen != null && CURRENCY_LOCAL_LANGUAGES[input.local].includes(lang(chosen)) ? lang(chosen) : null);
  return {
    decided: true,
    target,
    plan,
    translate: needsTranslation(plan),
    targetLanguage: plan.kind === 'legacy' ? plan.target : target.deviceId,
    unsupportedTarget: null,
  };
}

/** 翻訳の呼び出しに渡す訳元の識別子。legacy は今の値のまま（今の呼び出しと同じ）・general は端末の一覧の識別子 */
export function nativeSourceLanguage(plan: TranslationPlan, source: string, supported: readonly string[] | null): string {
  return plan.kind === 'legacy' ? source : nativeLanguageId(lang(source), supported);
}

/** 1行の訳元（翻訳の呼び出しに渡す識別子。訳さない行は null） */
export function lineSourceForNative(text: string, plan: TranslationPlan, supported: readonly string[] | null): string | null {
  const source = resolveLineSource(text, plan);
  return source == null ? null : nativeSourceLanguage(plan, source, supported);
}

export type SmartCameraWiring = {
  mode: SmartCameraMode;
  /** 翻訳する計画（翻訳しない形は null） */
  plan: TranslationPlan | null;
  targetLanguage: string | null;
  unsupportedTarget: TranslationLanguage | null;
  /** 英語へ切り替えた時の元の表示言語（翻訳する形で端末が表示言語へ訳せない時だけ。それ以外は null・表示 ja は常に null） */
  fallbackFrom: TranslationLanguage | null;
  /** 換算の行を出すか（値札を読めない通貨では出さない・INV-GX09-08b） */
  showConversion: boolean;
};

/**
 * スマートカメラの形。訳先が決まるまで（読み込み中）は換算だけ（換算が無ければ出さない）。
 * **legacy（表示 ja × 今の7通貨）は今の規則のまま**：翻訳する通貨（訳元がある）だけ出し、翻訳しない通貨（円）では換算だけの形にもしない
 * （換算だけの形の文言のキーが無いため。今の利用者の見え方を変えない）
 */
export function resolveSmartCameraWiring(
  screen: ScreenTranslation,
  conversionKind: ConversionDisplayPlan['kind'] | null,
  local: CurrencyCode,
): SmartCameraWiring {
  const priceReadable = ocrPriceReadingEnabled(local);
  const off: SmartCameraWiring = { mode: 'off', plan: null, targetLanguage: null, unsupportedTarget: null, fallbackFrom: null, showConversion: false };
  // 訳先が決まるまでは換算だけ（訳は出さない・送らない。層と換算の行・切り替えは消さない）
  if (!screen.decided) {
    const waiting = smartCameraMode({ translate: false, conversion: priceReadable ? conversionKind : null });
    return waiting === 'off' ? off : { ...off, mode: waiting, showConversion: true };
  }
  const mode = smartCameraMode({ translate: screen.translate, conversion: priceReadable ? conversionKind : null });
  if (screen.plan?.kind === 'legacy' && !screen.translate) return off;
  if (mode === 'off') return off;
  return {
    mode,
    plan: screen.translate ? screen.plan : null,
    targetLanguage: screen.targetLanguage,
    unsupportedTarget: screen.unsupportedTarget,
    fallbackFrom: screen.translate ? (screen.target?.fallbackFrom ?? null) : null,
    showConversion: priceReadable,
  };
}

/** メモ候補の翻訳の1組の要求（`translateMemoLines` へ渡す物から generation を除いた形） */
export type MemoTranslationRequest = {
  source: string;
  lineIndexes: readonly number[];
  params: { lines: string[]; sourceLanguage: string; targetLanguage?: string };
};

/**
 * メモ候補の翻訳の要求を、訳元の組ごとに（最初に出た訳元の順に）作る。翻訳しない（計画が無い・要否が偽・組が無い）時は [] 。
 * legacy は今の呼び出しと同じ形（`{ lines: メモの全行, sourceLanguage }`・`targetLanguage` を持たない＝既定の ja）の1組
 */
export function memoTranslationRequests(
  memoLines: string[],
  plan: TranslationPlan | null,
  targetLanguage: string | null,
  supported: readonly string[] | null,
): MemoTranslationRequest[] {
  if (plan == null) return [];
  return memoSourceGroups(memoLines, plan).map((group) => {
    if (plan.kind === 'legacy') {
      return { source: group.source, lineIndexes: group.lineIndexes, params: { lines: memoLines, sourceLanguage: group.source } };
    }
    return {
      source: group.source,
      lineIndexes: group.lineIndexes,
      params: {
        lines: group.lineIndexes.map((index) => memoLines[index]),
        sourceLanguage: nativeSourceLanguage(plan, group.source, supported),
        targetLanguage: targetLanguage ?? plan.target,
      },
    };
  });
}

function sameDeviceLanguage(a: string, b: string): boolean {
  return (fromDeviceIdentifier(a) ?? a) === (fromDeviceIdentifier(b) ?? b);
}

/**
 * 翻訳タブの初期の訳元・訳先。`targetLanguage` は `resolveTranslationTarget` の language（表示 ja なら常に ja）。
 * **`ja`・訳先なしの時は今の `resolveInitialLanguages` の式そのもの**（今の動きを変えない）。ja 以外は訳先を端末の一覧の識別子に写し、
 * 訳元は hint（計画の主な訳元）→ en → 一覧のうち訳先と違う最初の物（正規化して比べる）の順（§4-3）。
 * 端末の一覧が読めていない（null）なら null。`plan` が無い（旅行なし）時は hint を null のまま
 */
export function resolveTabInitialLanguages(input: {
  supported: readonly string[] | null;
  plan: TranslationPlan | null;
  targetLanguage: string | null;
}): { source: string; target: string } | null {
  const { supported, plan, targetLanguage } = input;
  if (supported == null) return null;
  const hint = plan == null ? null : primarySource(plan);
  if (targetLanguage == null || targetLanguage === 'ja') return resolveInitialLanguages(hint, supported);
  const preferred = lang(targetLanguage);
  const target = toDeviceIdentifier(preferred, supported) ?? toDeviceIdentifier(lang('en'), supported) ?? supported[0] ?? targetLanguage;
  const mappedHint = hint == null ? null : toDeviceIdentifier(lang(hint), supported);
  let source: string;
  if (mappedHint != null && !sameDeviceLanguage(mappedHint, target)) {
    source = mappedHint;
  } else {
    const english = toDeviceIdentifier(lang('en'), supported);
    if (english != null && !sameDeviceLanguage(english, target)) source = english;
    else source = supported.find((id) => !sameDeviceLanguage(id, target)) ?? 'en';
  }
  return { source, target };
}
