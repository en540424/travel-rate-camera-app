/**
 * 多言語の入口（GX-01・2026-11-28）。画面は `useT()`、画面の外（Alert の組み立て等）は `getT()` を使う。
 *
 * ■ 表示言語の決め方（H-GX02 の仮決定：iOS のアプリ別言語を基準にする）
 *   - 端末の言語の一覧から `resolveAppLanguage` で決める。iOS ではアプリ別の言語を変えるとアプリが再起動されるので、
 *     起動時に1回読めば足りる（Expo v56 localization の文書）
 *   - 端末の言語：iOS・Android は `expo-localization` の `getLocales()`（GX-02・`device-locales.native.ts`。iOS のアプリ別の言語が先頭）、
 *     Web は `navigator`。どちらも取れない時だけ `Intl` の既定のロケール。多言語が無効な間は端末の言語を読まない
 *   - アプリ内の切り替え（`setLanguage`）は Web と開発画面のためのもの。iOS では権限ダイアログ・StoreKit・通知が
 *     iOS 側の言語に従うので、本番はアプリ内で言語を変えない
 *   - `SHOW_MULTILINGUAL_UI` が false の間は常に日本語（`DEV_MULTILINGUAL_PREVIEW` の時だけ端末の言語・切り替え）
 */
import { create } from 'zustand';

import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';
import { DATE_ORDER_KEY_ALIASES, dateOrderOf } from '@/utils/locale-date-core';

import { nativePreferredTags } from './device-locales';
import { DICTIONARIES, type MessageKey } from './dict/index';
import {
  type AppLanguage,
  collectPreferredTags,
  createTranslator,
  decideLanguageSetting,
  decideInitialLanguage,
  formatLocaleOf,
  type Params,
  resolveAppLanguage,
  SOURCE_LANGUAGE,
} from './i18n-core';
import { REGION_FORMAT } from './region-format';

export type { AppLanguage, MessageKey, Params };
export { APP_LANGUAGES, formatLocaleOf, isAppLanguage } from './i18n-core';

const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;

function intlLocale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined; // Intl が無い環境では端末の言語を使わない
  }
}

type Globals = { navigator?: { languages?: readonly string[]; language?: string }; window?: unknown; document?: unknown };

function deviceTags(): string[] {
  // 多言語が無効（本番の今）なら端末の言語は読まない（どの入口も ja に留まる）。iOS・Android は getLocales() を先に使う
  const native = MULTILINGUAL ? nativePreferredTags() : [];
  return native.length > 0 ? native : collectPreferredTags((globalThis as Globals).navigator, intlLocale());
}

function isWebRuntime(): boolean {
  const g = globalThis as Globals;
  // React Native は window を定義するが document は無い。window が無い（Web の静的出力）か document がある（ブラウザ）なら Web
  return typeof g.window === 'undefined' || typeof g.document !== 'undefined';
}

function initialLanguage(): AppLanguage {
  return decideInitialLanguage({ multilingual: MULTILINGUAL, isWeb: isWebRuntime(), preferredTags: deviceTags() });
}

/** 設定の「表示言語」の区画の形（`decideLanguageSetting`）。OS は呼ぶ側が渡す */
export function languageSettingMode(isIos: boolean): 'switch' | 'system' | 'none' {
  return decideLanguageSetting({ devPreview: DEV_MULTILINGUAL_PREVIEW, multilingualUi: SHOW_MULTILINGUAL_UI, isWeb: isWebRuntime(), isIos });
}

interface I18nStore {
  language: AppLanguage;
  /** Web と開発画面のための切り替え（本番の iOS は iOS の設定に従う） */
  setLanguage: (language: AppLanguage) => void;
}

export const useI18nStore = create<I18nStore>((set) => ({
  language: initialLanguage(),
  setLanguage: (language) => set({ language: MULTILINGUAL ? language : SOURCE_LANGUAGE }),
}));

/**
 * 端末（ブラウザ）の言語へ切り替える。Web はルートのレイアウトのマウントの後に1回呼ぶ（`app/_layout.tsx`・2026-12-01 に配線）。
 * 多言語が無効なら何もしない（日本語のまま）。
 */
export function applyDeviceLanguage(): void {
  if (!MULTILINGUAL) return;
  useI18nStore.setState({ language: resolveAppLanguage(deviceTags()) });
}

export type TypedTranslator = (key: MessageKey, params?: Params) => string;

const translators = new Map<AppLanguage, TypedTranslator>();

/**
 * 言語ごとに1つの関数を使い回す（`useT()` の戻り値を依存配列に入れても描き直しが続かない）。
 * 日付の並びは起動の時に決まる定数（`REGION_FORMAT.regionCode`）だけで決まる＝言語ごとに1つに決まるので、キャッシュのキーは言語だけ
 * （呼ばれるたびに並びの判定をしない。無い時だけ `dateOrderOf` を呼ぶ）。日付の並び（GX-18 G6・設計書 §4-6）：**英語だけ**、起動の時に決まる地域（`REGION_FORMAT.regionCode`）で 月/日 ↔ 日/月 を切り替える
 * （7つの辞書キーを `date.dmy.*` に置き換える）。公開フラグが偽の間は `regionCode` が `null` なので、どの言語も `default`＝置き換えの表なし＝変更前と同じ
 */
function translatorFor(language: AppLanguage): TypedTranslator {
  let t = translators.get(language);
  if (!t) {
    const order = dateOrderOf(language, REGION_FORMAT.regionCode);
    t = createTranslator(DICTIONARIES, language, order === 'dmy' ? DATE_ORDER_KEY_ALIASES : undefined) as TypedTranslator;
    translators.set(language, t);
  }
  return t;
}

/** 画面用。表示言語が変わると描き直す */
export function useT(): TypedTranslator {
  const language = useI18nStore((s) => s.language);
  return translatorFor(language);
}

export function useAppLanguage(): AppLanguage {
  return useI18nStore((s) => s.language);
}

/** 画面の外用（呼んだ時点の表示言語） */
export function getT(): TypedTranslator {
  return translatorFor(useI18nStore.getState().language);
}

/** 指定した言語の翻訳関数（言語の切り替えで、各言語の名前をその言語で出す時に使う） */
export function getTranslatorFor(language: AppLanguage): TypedTranslator {
  return translatorFor(language);
}

/** 日本語（ソース言語）の翻訳関数。表示言語に依らず ja の名前で突き合わせたい時（検索）に使う。固定なので依存配列に入れてよい */
export function getSourceT(): TypedTranslator {
  return translatorFor(SOURCE_LANGUAGE);
}

export function getAppLanguage(): AppLanguage {
  return useI18nStore.getState().language;
}

/** 日付・数値の書式に渡すロケール（表示言語から決める。端末の地域ではない） */
export function getFormatLocale(): string {
  return formatLocaleOf(getAppLanguage());
}
