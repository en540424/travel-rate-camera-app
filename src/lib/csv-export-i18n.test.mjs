/**
 * H-GX12（2026-12-01 Human 決定A）：CSV の見出し・状態・分類名はアプリの表示言語（13言語。GX-17 で ja・en・ko・zh-Hant から広げた）。
 * 訳すのは表示用の文言だけで、データ（日時・通貨コード・数値・レート・換算通貨・旅行名・メモ）は言語で変わらない。
 *   - 13言語の CSV を本番と同じ経路（`csvLabelsFromTranslator(t)`＋分類名も同じ `t`）で作り、ja の CSV とセル単位で比べる
 *   - 見出し・状態・円以外の基準通貨の見出しが同じ言語（混在しない）
 *   - 実際の辞書の値でもエスケープ・数式ガードが効く（読み戻すと辞書の値そのもの）
 *   - 多言語が無効な本番では表示言語が常に ja（＝日本語の CSV は以前と同じ。バイト一致は `csv-export-ja-bytes.test.mjs`）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const CSV = await import('./csv-export-core.ts');
const C = await import('../utils/home-currency-core.ts');
const { categoryLabelKey } = await import('../config/categories.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator, decideInitialLanguage } = await import('../i18n/i18n-core.ts');

const LANGS = [...APP_LANGUAGES]; // 13言語（GX-17）。登録表に言語を足すと自動で検査が広がる
const KANA = /[぀-ヿ]/;
const COL = { category: 3, status: 5 };

/** RFC 4180 の CSV を読む（引用符・"" のエスケープ・引用符の中の改行）。行の区切りは CRLF */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  equal(cell, '', '末尾は CRLF で終わる');
  equal(row.length, 0);
  return rows;
}

function optsFor(lang) {
  const t = createTranslator(DICTIONARIES, lang);
  return { t, opts: { tripName: '=ソウル, "2026"', categoryLabelOf: (slug) => t(categoryLabelKey(slug)), ...CSV.csvLabelsFromTranslator(t), roundInHome: C.roundInHomeCurrency } };
}

const CATS = ['food', 'souvenir', 'clothing', 'transport', 'entertainment', 'other', null, 'legacy_removed'];
const MEMOS = [null, '김치', '=SUM(A1)', '+cmd, "x"\nline', 'Coffee, large'];
function rows(homes) {
  const out = [];
  let i = 0;
  for (const category of CATS) {
    for (const isPurchased of [true, false]) {
      out.push({
        createdAt: `2026-11-${String(1 + (i % 9)).padStart(2, '0')} 09:00:00`,
        entryDate: i % 2 ? '2026-11-02' : null,
        category,
        memo: MEMOS[i % MEMOS.length],
        isPurchased,
        currency: ['KRW', 'USD', 'JPY', 'EUR', 'TWD'][i % 5],
        foreignAmount: [12000, 38.5, 1200.5, Number.NaN, 0.005][i % 5],
        jpyAmount: [1320, 5979.05, 1200.5, Infinity, -12.345][i % 5],
        rateUsed: [0.11, 155.3, 1, 201, 0.000123][i % 5],
        homeCurrency: homes[i % homes.length],
      });
      i++;
    }
  }
  return out;
}

const CASES = [
  ['円だけ', ['JPY']],
  ['円以外の基準通貨を含む', ['USD', 'KRW', 'JPY', 'THB']],
];

for (const [name, homes] of CASES) {
  test(`H-GX12：${name}の CSV は13言語とも列が同じで、見出し・分類名・状態の列のほかは ja と1文字も違わない`, () => {
    const jaRows = parseCsv(CSV.buildHistoryCsv(rows(homes), optsFor('ja').opts));
    for (const lang of LANGS) {
      const { t, opts } = optsFor(lang);
      const csv = CSV.buildHistoryCsv(rows(homes), opts);
      const got = parseCsv(csv);
      equal(got.length, jaRows.length, `${lang} 行数`);
      for (let r = 0; r < got.length; r++) equal(got[r].length, jaRows[r].length, `${lang} ${r}行目の列数`);
      // 見出し：すべてその言語の辞書の値（円以外の基準通貨の2列も同じ言語＝混在しない）
      const labels = CSV.csvLabelsFromTranslator(t);
      const expectedHeader = homes.every((h) => h === 'JPY')
        ? CSV.CSV_HEADER_KEYS.map((k) => labels.headerLabels[k])
        : CSV.CSV_HEADER_KEYS.flatMap((k, i) =>
            i === CSV.CONVERTED_AMOUNT_COLUMN
              ? [labels.multiCurrencyHeaders.convertedAmount, labels.multiCurrencyHeaders.convertedCurrency]
              : [labels.headerLabels[k]],
          );
      deepEqual(got[0], expectedHeader, `${lang} 見出し`);
      // データ行：分類名・状態はその言語、ほかのセル（日時・旅行名・メモ・通貨コード・数値・換算通貨・レート）は ja と同じ
      const src = rows(homes);
      for (let r = 1; r < got.length; r++) {
        const row = src[r - 1];
        equal(got[r][COL.category], t(categoryLabelKey(row.category)), `${lang} ${r}行目の分類名`);
        equal(got[r][COL.status], row.isPurchased ? t('csv.status.purchased') : t('csv.status.candidate'), `${lang} ${r}行目の状態`);
        for (let c = 0; c < got[r].length; c++) {
          if (c === COL.category || c === COL.status) continue;
          equal(got[r][c], jaRows[r][c], `${lang} ${r}行目 ${c}列目はデータなので言語で変わらない`);
        }
      }
      // ja 以外の12言語の文言（見出し・分類名・状態）に日本語のかなが混ざらない（メモ・旅行名は利用者のデータなので見ない）
      if (lang !== 'ja') {
        for (const cell of got[0]) ok(!KANA.test(cell), `${lang} 見出し「${cell}」`);
        for (let r = 1; r < got.length; r++) {
          ok(!KANA.test(got[r][COL.category]) && !KANA.test(got[r][COL.status]), `${lang} ${r}行目`);
        }
      }
    }
  });
}

test('H-GX12：数値のセルはロケールに依らない（小数点は「.」・桁区切りなし・指数表記も String のまま）', () => {
  for (const lang of LANGS) {
    const got = parseCsv(CSV.buildHistoryCsv(rows(['USD', 'JPY']), optsFor(lang).opts));
    for (let r = 1; r < got.length; r++) {
      const numeric = got[r].slice(7, 9).concat(got[r][got[r].length - 1]);
      for (const cell of numeric) ok(cell === '' || /^-?[0-9.]+(e-?[0-9]+)?$/.test(cell), `${lang} 「${cell}」`);
    }
  }
});

test('H-GX12：空のデータは13言語とも見出しの1行だけ（その言語の見出し・末尾は CRLF）', () => {
  for (const lang of LANGS) {
    const { t, opts } = optsFor(lang);
    const csv = CSV.buildHistoryCsv([], opts);
    const got = parseCsv(csv);
    equal(got.length, 1, lang);
    deepEqual(got[0], CSV.CSV_HEADER_KEYS.map((k) => t(`csv.header.${k}`)), lang);
    ok(csv.endsWith('\r\n'));
  }
});

test('H-GX12：辞書の値はエスケープ・数式ガードを通る（読み戻すと辞書の値・BOM は1つ）', () => {
  for (const lang of LANGS) {
    const { opts } = optsFor(lang);
    const csv = CSV.withUtf8Bom(CSV.buildHistoryCsv(rows(['JPY']), opts));
    ok(csv.startsWith(CSV.UTF8_BOM) && !csv.slice(1).startsWith(CSV.UTF8_BOM));
    const [header] = parseCsv(csv.slice(1));
    // 実際の辞書の値はどれも数式の先頭文字で始まらない（始まるなら ' が前置されて読み戻しが一致しない）
    deepEqual(header, CSV.CSV_HEADER_KEYS.map((k) => opts.headerLabels[k]), lang);
  }
  // 訳に「,」「"」・数式の先頭文字が入っても CSV が壊れない（注入される文言は escapeCsvField を必ず通る）
  const evil = (key) => (key.endsWith('rate') ? '=1+1' : key.endsWith('memo') ? 'Note, "quoted"' : key);
  const labels = CSV.csvLabelsFromTranslator(evil);
  const csv = CSV.buildHistoryCsv([], { tripName: 't', categoryLabelOf: () => '', ...labels });
  const [header] = parseCsv(csv);
  equal(header[4], 'Note, "quoted"');
  equal(header[9], "'=1+1");
});

test('H-GX12：csvLabelsFromTranslator は csv.* の17キーだけを引き、13言語の辞書のすべてに値がある', () => {
  const asked = new Set();
  CSV.csvLabelsFromTranslator((key) => { asked.add(key); return key; });
  const jaKeys = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('csv.')).sort();
  deepEqual([...asked].sort(), jaKeys);
  equal(jaKeys.length, 17); // 14 + H-X18 の3つ
  for (const lang of LANGS) for (const k of jaKeys) ok(typeof DICTIONARIES[lang][k] === 'string' && DICTIONARIES[lang][k] !== '', `${lang} ${k}`);
});

test('H-GX12：多言語が無効な本番では表示言語は常に ja（日本語の CSV の互換の前提）', () => {
  // 起動時の言語：端末が en・ko・zh-Hant・簡体字・fr でも、iPhone・Web とも ja
  for (const isWeb of [false, true]) {
    for (const tags of [['en-US'], ['ko-KR'], ['zh-Hant-TW'], ['zh-Hans-CN'], ['th-TH'], ['de-DE'], [], ['fr-FR']]) {
      equal(decideInitialLanguage({ multilingual: false, isWeb, preferredTags: tags }), 'ja', `${isWeb} ${tags}`);
    }
  }
  // 本番のフラグと、言語を決める3つの入口（起動時・setLanguage・applyDeviceLanguage）が多言語の無効で ja に留まる書き方
  const flags = readFileSync(new URL('../config/feature-flags.ts', import.meta.url), 'utf8');
  ok(/export const SHOW_MULTILINGUAL_UI = false;/.test(flags), 'SHOW_MULTILINGUAL_UI は false');
  ok(/export const DEV_MULTILINGUAL_PREVIEW = __DEV__ \|\| STANDALONE_DEV;/.test(flags), 'DEV_MULTILINGUAL_PREVIEW は開発の版（__DEV__ か、PC の要らない DEV旅レート）だけ');
  const index = readFileSync(new URL('../i18n/index.ts', import.meta.url), 'utf8');
  ok(/const MULTILINGUAL = SHOW_MULTILINGUAL_UI \|\| DEV_MULTILINGUAL_PREVIEW;/.test(index));
  // 起動時の言語（iPhone で効く入口）も MULTILINGUAL で決める・ほかに言語を書き換える入口が無い（Fable 監査 SF3）
  ok(index.includes('return decideInitialLanguage({ multilingual: MULTILINGUAL, isWeb: isWebRuntime(), preferredTags: deviceTags() });'), '起動時の言語');
  ok(index.includes('language: initialLanguage(),'), 'store の初期値は initialLanguage()');
  equal((index.match(/useI18nStore\.setState\(/g) ?? []).length, 1, 'setState は applyDeviceLanguage の1か所だけ');
  ok(/set\(\{ language: MULTILINGUAL \? language : SOURCE_LANGUAGE \}\)/.test(index), 'setLanguage は無効なら ja');
  ok(/export function applyDeviceLanguage\(\): void \{\s*if \(!MULTILINGUAL\) return;/.test(index), 'applyDeviceLanguage は無効なら何もしない');
});

test('H-GX12：書き出しの画面は見出し・状態・分類名を同じ表示言語の t から引く（ja 固定の辞書の値を混ぜない）', () => {
  const screen = readFileSync(new URL('./trip-csv-export.ts', import.meta.url), 'utf8');
  ok(/\.\.\.csvLabelsFromTranslator\(t\)/.test(screen), 'csvLabelsFromTranslator(t)');
  ok(/categoryLabelOf: \(slug\) => t\(categoryLabelKey\(slug\)\)/.test(screen), '分類名も同じ t');
  // データは DB の行をそのまま写す（換算し直さない・保存額とレートを変えない。Fable 監査 SF3）
  for (const line of ['currency: row.currency,', 'foreignAmount: row.foreign_amount,', 'jpyAmount: row.jpy_amount,', 'rateUsed: row.rate_used,', 'homeCurrency: row.home_currency,', 'createdAt: row.created_at,', 'entryDate: row.entry_date,', 'memo: row.memo,', 'category: row.category,', 'isPurchased: (row.is_purchased ?? 0) === 1,']) {
    ok(screen.includes(line), line);
  }
  ok(!/from '@\/i18n\/dict\/ja'/.test(screen), 'ja の辞書を直接 import しない');
  ok(!/headerLabels:\s*\{/.test(screen) && !/statusLabels:\s*\{/.test(screen), '見出し・状態を個別に組み立てない');
  const t = (k) => k;
  const once = CSV.csvLabelsFromTranslator(t);
  deepEqual(Object.keys(once).sort(), ['headerLabels', 'localTimeHeaders', 'multiCurrencyHeaders', 'statusLabels']);
});
