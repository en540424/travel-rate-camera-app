// アプリの TypeScript（辞書・言語の決め・Pro+ の検査）を Node から読むための入口。拡張子なしの import と `@/` は、試験と同じ解決フックで解く
import { register } from 'node:module';

register('../../src/lib/proplus/ts-resolve-hook.mjs', import.meta.url);

export const { APP_LANGUAGES, resolveAppLanguage, translate } = await import('../../src/i18n/i18n-core.ts');
export const { DICTIONARIES } = await import('../../src/i18n/dict/index.ts');
export const V2 = await import('../../src/lib/proplus/proplus-v2-core.ts');
export const { PROPLUS_LIMITS } = await import('../../src/config/proplus-limits.ts');
