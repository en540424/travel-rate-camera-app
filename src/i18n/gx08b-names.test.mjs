/**
 * GX-08 の続き：言語名と通貨名を辞書キーへ。
 * 置き換え前に直書きだった日本語の名前（`LANGUAGE_NAMES_JA`・`nameJa`）を、ここに「前の値」として写しておき、
 *   - ja の翻訳関数で引いた名前が前の値と1文字も違わない
 *   - ja での並び順・検索の結果が前の実装と同じ（前の実装をここへ写して突き合わせる）
 *   - ja 以外の12言語（GX-17 で13言語化）の名前に日本語（仮名）が混ざらない（ラテン文字・タイ文字の言語は漢字も）
 *   - 日本語の名前でも表示言語の名前でも検索できる
 * ことを固定する。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('./i18n-core.ts');
const { KNOWN_LANGUAGE_CODES, getLanguageDisplayName, matchesLanguageQuery, sortLanguageCodesByName } = await import(
  '../config/translation-language-names.ts'
);
const { CURRENCIES, CURRENCY_CODES, getCurrencyName, getCurrencyLabel, matchesCurrencyQuery } = await import('../constants/currencies.ts');
/** W-03 より前の7通貨（前の `nameJa`・検索の前の実装と比べる対象。追加の26通貨は前の値が無い） */
const SEVEN_CODES = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];

const T = Object.fromEntries(APP_LANGUAGES.map((l) => [l, createTranslator(DICTIONARIES, l)]));
/** ja 以外の表示言語（12言語） */
const NON_JA = APP_LANGUAGES.filter((l) => l !== 'ja');
/** 漢字を使わない表示言語（ラテン文字・タイ文字）。ko は名前に漢字が混ざらないが、zh-Hans・zh-Hant は漢字が正しい */
const NO_CJK_LANGS = ['en', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'];

// ─── 置き換え前の値（前の `LANGUAGE_NAMES_JA`・`nameJa`。1文字も変えない）────────────────
const OLD_LANGUAGE_NAMES_JA = {
  ja: '日本語',
  en: '英語',
  ko: '韓国語',
  th: 'タイ語',
  'zh-Hans': '中国語（簡体字）',
  'zh-Hant': '中国語（繁体字）',
  'zh-CN': '中国語（簡体字）',
  'zh-TW': '中国語（繁体字）',
  ar: 'アラビア語',
  de: 'ドイツ語',
  es: 'スペイン語',
  fr: 'フランス語',
  hi: 'ヒンディー語',
  id: 'インドネシア語',
  it: 'イタリア語',
  nl: 'オランダ語',
  pl: 'ポーランド語',
  pt: 'ポルトガル語',
  'pt-BR': 'ポルトガル語（ブラジル）',
  ru: 'ロシア語',
  tr: 'トルコ語',
  uk: 'ウクライナ語',
  vi: 'ベトナム語',
};
const OLD_NAME_JA = {
  USD: '米ドル',
  KRW: '韓国ウォン',
  TWD: '台湾ドル',
  THB: 'タイバーツ',
  EUR: 'ユーロ',
  GBP: '英ポンド',
  JPY: '円（国内）',
};

const OLD_CODES = Object.keys(OLD_LANGUAGE_NAMES_JA);
const oldDisplayName = (code) => OLD_LANGUAGE_NAMES_JA[code] ?? code;
/** 前の `matchesLanguageQuery`（日本語名とコード） */
function oldMatchesLanguageQuery(code, rawQuery) {
  const query = rawQuery.trim();
  if (query === '') return true;
  return code.toLowerCase().includes(query.toLowerCase()) || oldDisplayName(code).includes(query);
}
/** 前の通貨選択の絞り込み */
function oldMatchesCurrency(code, rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  if (q === '') return true;
  const c = CURRENCIES[code];
  return code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || OLD_NAME_JA[code].includes(rawQuery.trim());
}

const KANA = /[぀-ヿ]/;
const CJK = /[぀-ヿ㐀-鿿]/;

// ─── 言語名 ─────────────────────────────────────────────────────────────────────

test('言語名：知っているコードは前の一覧と同じ（過不足なし）', () => {
  deepEqual([...KNOWN_LANGUAGE_CODES].sort(), [...OLD_CODES].sort());
});

test('言語名：ja の名前は全てのコードで前の値と1文字も違わない・未知コードはコードのまま', () => {
  for (const code of OLD_CODES) equal(getLanguageDisplayName(code, T.ja), OLD_LANGUAGE_NAMES_JA[code], code);
  equal(getLanguageDisplayName('xx-Unknown', T.ja), 'xx-Unknown');
  equal(getLanguageDisplayName('', T.ja), '');
  // Object の継承プロパティの名前でも壊れない（コードのまま）
  equal(getLanguageDisplayName('constructor', T.ja), 'constructor');
  equal(getLanguageDisplayName('__proto__', T.en), '__proto__');
});

test('言語名：ja 以外の12言語の名前が全コードにあり、空でなく、日本語の名前のままではない', () => {
  for (const lang of NON_JA) {
    for (const code of OLD_CODES) {
      const name = getLanguageDisplayName(code, T[lang]);
      ok(name.trim().length > 0 && name !== code, `${lang} ${code}: 名前が無い`);
      ok(!KANA.test(name), `${lang} ${code}: 仮名が混ざっている（${name}）`);
      if (NO_CJK_LANGS.includes(lang)) ok(!CJK.test(name), `${lang} ${code}: 日本語が混ざっている（${name}）`);
    }
  }
});

test('言語名：表示言語の名前（language.name.*）は13言語のコードで再利用している', () => {
  for (const lang of APP_LANGUAGES) {
    for (const code of APP_LANGUAGES) {
      equal(getLanguageDisplayName(code, T[lang]), DICTIONARIES[lang][`language.name.${code}`]);
    }
  }
  // 地域付きの識別子は簡体字・繁体字と同じ名前
  for (const lang of APP_LANGUAGES) {
    equal(getLanguageDisplayName('zh-CN', T[lang]), getLanguageDisplayName('zh-Hans', T[lang]));
    equal(getLanguageDisplayName('zh-TW', T[lang]), getLanguageDisplayName('zh-Hant', T[lang]));
  }
});

test('言語名：ja の並び順は前の実装（ja の名前の localeCompare・ja）と全く同じ', () => {
  const lists = [
    OLD_CODES,
    [...OLD_CODES].reverse(),
    ['zh-Hant', 'ko', 'xx-Unknown', 'ja', 'en', 'pt-BR', 'pt', 'zh-Hans', 'th', 'ar', 'fr'],
    ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'th', 'zh-Hans', 'zh-Hant'],
  ];
  for (const list of lists) {
    const before = [...list].sort((a, b) => oldDisplayName(a).localeCompare(oldDisplayName(b), 'ja'));
    deepEqual(sortLanguageCodesByName(list, T.ja, 'ja'), before);
  }
  // 元の配列は変えない
  const input = ['ko', 'ja', 'en'];
  sortLanguageCodesByName(input, T.ja, 'ja');
  deepEqual(input, ['ko', 'ja', 'en']);
});

test('言語名：表示言語に合わせて並べられる（en は英語名の ABC 順：English・German・Japanese・Korean）', () => {
  deepEqual(sortLanguageCodesByName(['ko', 'ja', 'en', 'de'], T.en, 'en'), ['en', 'de', 'ja', 'ko']);
});

test('言語名の検索：ja の名前だけで探す時は前の実装と全く同じ結果（コード・名前・空・未知）', () => {
  const queries = ['', '  ', '韓国', '韓国語', 'タイ', 'ポルトガル', '中国語', '中国語（簡体', '繁体', 'ko', 'KO', 'hant', 'zh', 'en', 'EN', 'pt', 'br', 'unknown', 'ー', '語', 'xyz'];
  for (const code of [...OLD_CODES, 'xx-Unknown']) {
    for (const q of queries) equal(matchesLanguageQuery(code, q, T.ja), oldMatchesLanguageQuery(code, q), `${code} / "${q}"`);
  }
});

test('言語名の検索：日本語の名前でも表示言語の名前でも探せる（ja 以外の12言語の表示）', () => {
  for (const lang of NON_JA) {
    for (const code of OLD_CODES) {
      const own = getLanguageDisplayName(code, T[lang]);
      ok(matchesLanguageQuery(code, own, T[lang], T.ja), `${lang} ${code}: 表示言語の名前で探せない`);
      ok(matchesLanguageQuery(code, own.toUpperCase(), T[lang], T.ja), `${lang} ${code}: 大文字で探せない`);
      ok(matchesLanguageQuery(code, OLD_LANGUAGE_NAMES_JA[code], T[lang], T.ja), `${lang} ${code}: 日本語の名前で探せない`);
      ok(matchesLanguageQuery(code, code, T[lang], T.ja), `${lang} ${code}: コードで探せない`);
    }
  }
  // 日本語の名前を渡さなければ、日本語では探せない（日本語の検索が効くのは getSourceT を渡す呼び出し側）
  equal(matchesLanguageQuery('ko', '韓国', T.en), false);
  equal(matchesLanguageQuery('ko', '韓国', T.en, T.ja), true);
  equal(matchesLanguageQuery('ko', 'korean', T.en, T.ja), true);
  equal(matchesLanguageQuery('ko', '한국', T.ko, T.ja), true);
  equal(matchesLanguageQuery('zh-Hant', '繁體', T['zh-Hant'], T.ja), true);
  equal(matchesLanguageQuery('th', 'korean', T.en, T.ja), false);
});

// ─── 通貨名 ─────────────────────────────────────────────────────────────────────

test('通貨名：ja の名前は既存の7通貨で前の nameJa と1文字も違わない（JPY は getCurrencyLabel で「円（国内）」）・通貨の先頭の7つは前の順', () => {
  deepEqual([...CURRENCY_CODES].slice(0, 7), SEVEN_CODES);
  equal(CURRENCY_CODES.length, 33);
  for (const code of SEVEN_CODES) {
    // 前の画面は JPY を「円（国内）」で出していた（基準通貨は円）。W-03 で素の名前（円）と「（国内）」を分けた（設計書 §2-6）
    equal(getCurrencyLabel(code, 'JPY', T.ja), OLD_NAME_JA[code], code);
    if (code !== 'JPY') equal(getCurrencyName(code, T.ja), OLD_NAME_JA[code], code);
  }
  equal(getCurrencyName('JPY', T.ja), '円');
});

test('通貨名：nameJa の項目は無くなり、英語の正式名・記号・桁数・旗は不変', () => {
  for (const code of CURRENCY_CODES) {
    ok(!('nameJa' in CURRENCIES[code]), `${code}: nameJa が残っている`);
  }
  deepEqual(
    SEVEN_CODES.map((c) => [CURRENCIES[c].name, CURRENCIES[c].symbol, CURRENCIES[c].decimals, CURRENCIES[c].flag]),
    [
      ['US Dollar', '$', 2, '🇺🇸'],
      ['Korean Won', '₩', 0, '🇰🇷'],
      ['Taiwan Dollar', 'NT$', 0, '🇹🇼'],
      ['Thai Baht', '฿', 2, '🇹🇭'],
      ['Euro', '€', 2, '🇪🇺'],
      ['British Pound', '£', 2, '🇬🇧'],
      ['Japanese Yen', '¥', 0, '🇯🇵'],
    ],
  );
});

test('通貨名：ja 以外の12言語の名前が全通貨にあり、日本語（仮名）が混ざらない・ラテン文字・タイ文字の言語は漢字も', () => {
  for (const lang of NON_JA) {
    for (const code of CURRENCY_CODES) {
      const name = getCurrencyName(code, T[lang]);
      ok(name.trim().length > 0, `${lang} ${code}: 名前が無い`);
      ok(!KANA.test(name), `${lang} ${code}: 仮名が混ざっている（${name}）`);
      if (NO_CJK_LANGS.includes(lang)) ok(!CJK.test(name), `${lang} ${code}: 日本語が混ざっている（${name}）`);
    }
  }
});

test('通貨名の検索：ja の名前だけで探す時は既存の7通貨で前の実装と同じ結果（「国内」だけは素の名前になったので引けない：§2-6）', () => {
  const queries = ['', '  ', '米', 'ドル', 'ウォン', '台湾ドル', 'バーツ', 'ユーロ', 'ポンド', '円', 'usd', 'USD', 'won', 'Dollar', 'euro', 'jpy', 'yen', 'x', ' ド '];
  for (const code of SEVEN_CODES) {
    for (const q of queries) equal(matchesCurrencyQuery(code, q, T.ja), oldMatchesCurrency(code, q), `${code} / "${q}"`);
  }
  // 「国内」で引けたのは JPY の名前に含まれていたから。素の名前にしたので、どの通貨も「国内」では当たらない（影響は小さい：設計書 §2-6）
  for (const code of CURRENCY_CODES) equal(matchesCurrencyQuery(code, '国内', T.ja), false, code);
  // 追加の26通貨も、ja の名前・コード・英語名で引ける
  equal(matchesCurrencyQuery('CNY', '人民', T.ja), true);
  equal(matchesCurrencyQuery('CHF', 'フラン', T.ja), true);
  equal(matchesCurrencyQuery('PLN', 'pln', T.ja), true);
  equal(matchesCurrencyQuery('PLN', 'zloty', T.ja), true);
});

test('通貨名の検索：日本語の名前でも表示言語の名前でも英語の名前でもコードでも探せる（ja 以外の12言語の表示）', () => {
  for (const lang of NON_JA) {
    for (const code of CURRENCY_CODES) {
      ok(matchesCurrencyQuery(code, getCurrencyName(code, T[lang]), T[lang], T.ja), `${lang} ${code}: 表示言語の名前`);
      ok(matchesCurrencyQuery(code, getCurrencyName(code, T.ja), T[lang], T.ja), `${lang} ${code}: 日本語の名前`);
      ok(matchesCurrencyQuery(code, CURRENCIES[code].name, T[lang], T.ja), `${lang} ${code}: 英語の正式名`);
      ok(matchesCurrencyQuery(code, code.toLowerCase(), T[lang], T.ja), `${lang} ${code}: コード`);
    }
  }
  equal(matchesCurrencyQuery('KRW', '원', T.ko, T.ja), true);
  equal(matchesCurrencyQuery('KRW', '韓国', T.ko, T.ja), true);
  equal(matchesCurrencyQuery('USD', '美元', T['zh-Hant'], T.ja), true);
  equal(matchesCurrencyQuery('USD', '원', T.ko, T.ja), false);
});

// ─── 配線（呼び出し側が t を渡し、データの経路には名前を流さない）──────────────────────

const src = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('配線：getLanguageDisplayName の呼び出しは全て t を渡している（引数1つの呼び出しが無い）', () => {
  for (const rel of [
    '../app/(tabs)/translation.tsx',
    '../app/proplus/ai-translate.tsx',
    '../app/translation-language-select.tsx',
    '../components/live-text/LiveTranslationCamera.tsx',
    '../components/live-text/SmartCameraLayer.tsx',
  ]) {
    const calls = [...src(rel).matchAll(/getLanguageDisplayName\(([^()]*(?:\([^()]*\))?[^()]*)\)/g)].filter((m) => !m[0].includes('import'));
    ok(calls.length > 0, `${rel}: 呼び出しが見つからない`);
    for (const m of calls) ok(/,\s*t$/.test(m[1].trim()), `${rel}: t を渡していない（${m[0]}）`);
  }
});

test('配線：名前を返す処理部は useT・getT を呼ばない（言語の切替に追随させるため t を引数で受ける）', () => {
  for (const rel of ['../config/translation-language-names.ts', '../constants/currencies.ts']) {
    const s = src(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // コメントは除く
    ok(!/\b(useT|getT|useAppLanguage|getAppLanguage)\s*\(/.test(s), `${rel}: 表示言語を直接読んでいる`);
  }
});

test('配線：言語名・通貨名は、翻訳 API・読み上げ・保存へ流れる所に渡していない', () => {
  // translation.tsx：名前を渡している所は画面の文字・部品の表示用の prop だけ（言語コードの変数は別の経路でコードのまま渡る）
  const tr = src('../app/(tabs)/translation.tsx');
  for (const m of tr.matchAll(/^.*getLanguageDisplayName\(.*$/gm)) {
    ok(/\{\s*source \?|\{\s*target \?|language: getLanguageDisplayName|languageDisplayName=/.test(m[0]), `想定外の使い方: ${m[0].trim()}`);
  }
  const ai = src('../app/proplus/ai-translate.tsx');
  ok(/<Chip key=\{l\} label=\{getLanguageDisplayName\(l, t\)\}/.test(ai), 'ai-translate：名前はチップの label だけ');
  ok(/setUiPartner\(l\)/.test(ai), 'ai-translate：選択値は言語コード l のまま');
});

test('配線：通貨選択は、ja の名前でも探せる（getSourceT）・名前は表示だけで選択値はコード', () => {
  const sel = src('../app/currency-select.tsx');
  // W-03：検索は searchCurrencyCodes（コード・英語名・表示言語の名前・日本語の名前・地域）。全体の設定の書き込みは通常のモードだけ
  ok(/searchCurrencyCodes\(CURRENCY_CODES, query, \{ translators: \[t, getSourceT\(\)\]/.test(sel));
  ok(/setSelected\(code\)/.test(sel));
  ok(/if \(pickMode\) \{[^}]*used = deliverCurrencyPick\(code\);\s*\} else \{\s*setSelected\(code\);\s*\}/.test(sel), '旅行の作成・編集から開いた時は全体の設定を書かない');
  const lang = src('../app/translation-language-select.tsx');
  ok(/matchesLanguageQuery\(code, query, t, getSourceT\(\)\)/.test(lang));
  ok(/sortLanguageCodesByName\(list, t, language\)/.test(lang));
  ok(/picked: code/.test(lang));
});

test('並べ替えは渡した locale で並べる（端末の既定のロケールに左右されない・Opus 5.5 の監査 should-fix 1）', () => {
  // 漢字の名前は ja では読みの順、ko ではコードポイントの順になる（アラビア語＝あ…、日本語＝に…）
  deepEqual(sortLanguageCodesByName(['ar', 'ja'], T.ja, 'ja'), ['ar', 'ja']);
  deepEqual(sortLanguageCodesByName(['ar', 'ja'], T.ja, 'ko'), ['ja', 'ar']);
});

test('表示言語への追随の配線：通貨名の表示は useT の t・getSourceT は ja に固定・言語の一覧は言語で並べ直す（Opus 5.5 の監査 should-fix 2）', () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  // W-03：「国内」つきの名前（getCurrencyLabel）に変えた。素の名前の組み立ては getCurrencyName のまま（getCurrencyLabel の中）
  // W-05：「国内」にする通貨は固定の JPY ではなく実際の基準通貨（labelHome＝画面が渡した基準通貨・保存した既定・無ければ JPY）
  ok(read('../app/currency-select.tsx').includes('{getCurrencyLabel(code, labelHome, t)}'));
  ok(read('../constants/currencies.ts').includes('const name = getCurrencyName(code, t);'));
  const index = read('./index.ts');
  ok(/export function getSourceT\(\): TypedTranslator \{\s*return translatorFor\(SOURCE_LANGUAGE\);/.test(index));
  const sel = read('../app/translation-language-select.tsx');
  ok(sel.includes('sortLanguageCodesByName(list, t, language)'));
  ok(sel.includes('}, [languages, query, t, language]);'));
});

// ─── GX-09 U5：世界の通貨の現地の言語に出る言語の名前（名前の無かった9コード）────────────────────────

const NEW_NAME_CODES_JA = {
  cs: 'チェコ語',
  da: 'デンマーク語',
  he: 'ヘブライ語',
  hu: 'ハンガリー語',
  ms: 'マレー語',
  nb: 'ノルウェー語',
  sv: 'スウェーデン語',
  fil: 'フィリピノ語',
  af: 'アフリカーンス語',
};

test('言語名（U5）：現地の言語として表に出る全言語（CURRENCY_LOCAL_LANGUAGES）に language.name.* が13言語すべてにある。名前の無かった9コードの ja の名前は設計書のとおり', async () => {
  const { CURRENCY_LOCAL_LANGUAGES } = await import('../lib/translation-plan-core.ts');
  const shown = new Set();
  for (const code of CURRENCY_CODES) for (const language of CURRENCY_LOCAL_LANGUAGES[code]) shown.add(language);
  ok(shown.size >= 27, '表に出る言語は27以上');
  for (const language of shown) {
    for (const lang of APP_LANGUAGES) {
      const name = DICTIONARIES[lang][`language.name.${language}`];
      ok(typeof name === 'string' && name.trim().length > 0, `${lang} language.name.${language}`);
    }
  }
  for (const [code, ja] of Object.entries(NEW_NAME_CODES_JA)) {
    ok(shown.has(code), code);
    equal(DICTIONARIES.ja[`language.name.${code}`], ja, code);
    for (const lang of NON_JA) {
      const name = DICTIONARIES[lang][`language.name.${code}`];
      ok(name !== code || code === 'fil', `${lang} ${code}: コードのまま`);
      ok(!KANA.test(name), `${lang} ${code}: 仮名が混ざっている（${name}）`);
      if (NO_CJK_LANGS.includes(lang)) ok(!CJK.test(name), `${lang} ${code}: 日本語が混ざっている（${name}）`);
    }
  }
  // 前の22コードの ja の名前は1文字も変えない（上の「ja の名前は全てのコードで前の値と1文字も違わない」が見る）
  for (const code of OLD_CODES) equal(getLanguageDisplayName(code, T.ja), OLD_LANGUAGE_NAMES_JA[code], code);
});

// 登録（`src/config/translation-language-names.ts` の LANGUAGE_NAME_KEYS への9行）は、`src/config` を触らない指示のため未実施
// （設計書 §5 の U5 は登録を含む。実施する時は、この試験の todo を外し、上の「知っているコードは前の一覧と同じ」の期待に9コードを足す）
test('言語名（U5）：名前の無かった9コードが KNOWN_LANGUAGE_CODES に登録され、getLanguageDisplayName で表示言語の名前になる', { todo: 'src/config/translation-language-names.ts への登録は Human の許可待ち' }, () => {
  for (const code of Object.keys(NEW_NAME_CODES_JA)) {
    ok(KNOWN_LANGUAGE_CODES.includes(code), code);
    for (const lang of APP_LANGUAGES) equal(getLanguageDisplayName(code, T[lang]), DICTIONARIES[lang][`language.name.${code}`], `${lang} ${code}`);
  }
});
