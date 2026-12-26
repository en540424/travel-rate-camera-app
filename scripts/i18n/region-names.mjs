/**
 * 辞書の `region.name.<符号>`（13 言語）を、Node の CLDR の短い名前から作り直す。通信しない。
 * 符号の一覧は `src/lib/trip-regions-core.ts` の `REGION_CODES`（一覧を変えたら、これを流す）。
 *
 *   node scripts/i18n/region-names.mjs          辞書を書き直す
 *   node scripts/i18n/region-names.mjs --check  違いを出すだけ（違いがあれば終了コード 1）
 *
 * Node（CLDR）の版で名前が変わる事があるので、試験では比べない。流した後は差分を読む（作った時：CLDR 48）。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
const LANGUAGES = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'];

/** CLDR の短い名前と違うまま残す物（初めの 53 件を作った時の名前。略語〈UK・R.-U. など〉にしない） */
const KEEP = {
  ja: { GB: 'イギリス', US: 'アメリカ合衆国' },
  en: { GB: 'United Kingdom', US: 'United States' },
  ko: { KR: '대한민국' },
  th: { US: 'สหรัฐอเมริกา' },
  es: { GB: 'Reino Unido', US: 'Estados Unidos' },
  fr: { GB: 'Royaume-Uni', US: 'États-Unis' },
  de: { GB: 'Vereinigtes Königreich', US: 'Vereinigte Staaten' },
  pt: { US: 'Estados Unidos' },
  id: { GB: 'Inggris Raya', US: 'Amerika Serikat' },
  vi: { US: 'Hoa Kỳ' },
  it: { GB: 'Regno Unito', US: 'Stati Uniti' },
};

const source = readFileSync(new URL('src/lib/trip-regions-core.ts', ROOT), 'utf8');
const list = source.match(/export const REGION_CODES = \[([\s\S]*?)\] as const;/);
if (!list) throw new Error('REGION_CODES が読めない');
const codes = [...list[1].matchAll(/'([A-Z]{2})'/g)].map((m) => m[1]);

const check = process.argv.includes('--check');
let changed = 0;
for (const language of LANGUAGES) {
  const file = new URL(`src/i18n/dict/${language}.ts`, ROOT);
  const text = readFileSync(file, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const names = new Intl.DisplayNames(language, { type: 'region', style: 'short', fallback: 'none' });
  const lines = codes.map((code) => {
    const name = KEEP[language]?.[code] ?? names.of(code);
    if (name === undefined) throw new Error(`${language} ${code}: CLDR に名前が無い`);
    return `  'region.name.${code}': '${name.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}',${eol}`;
  });
  const block = /(?:^ {2}'region\.name\.[A-Z]{2}': .*\r?\n)+/m;
  if (!block.test(text)) throw new Error(`${language}: region.name の並びが無い`);
  const next = text.replace(block, () => lines.join(''));
  if (next === text) continue;
  changed += 1;
  if (!check) writeFileSync(file, next);
}
console.log(`${codes.length} 件 × ${LANGUAGES.length} 言語：${check ? '違いのある' : '書き直した'}辞書 ${changed} 個`);
if (check && changed > 0) process.exitCode = 1;
