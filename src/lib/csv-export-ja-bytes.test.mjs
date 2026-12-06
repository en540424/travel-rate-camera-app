/**
 * GX-07：CSV の見出しの列名と「状態」の値を辞書（csv.header.*・csv.status.*）へ移した後も、
 * CSV の出力が今まで（辞書化の前＝HEAD c2770d1）と1バイトも変わらないことを固定する。
 *   - 期待値の CSV は、辞書化の前の buildHistoryCsv で同じ入力から作った出力（行の配列）をそのまま埋め込んでいる
 *   - 注入するのは ja の辞書の値。2026-12-01 の H-GX12（Human 決定A）で CSV の言語は表示言語になった（本番は
 *     `csvLabelsFromTranslator(t)`＋分類名も同じ `t`）。表示言語が ja の時に、その本番と同じ経路でも1バイトも違わないことを末尾のテストで固定する
 *     （他の3言語の形は `csv-export-i18n.test.mjs`）
 *   - 全カテゴリー（未分類・不明な ID を含む）・購入済み/候補・基準通貨 JPY/USD/KRW・数式や引用符や改行のメモ・NaN/Infinity
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const CSV = await import('./csv-export-core.ts');
const C = await import('../utils/home-currency-core.ts');
const { categoryLabelKey } = await import('../config/categories.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { ja } = await import('../i18n/dict/ja.ts');

const HEADER_LABELS = {
  savedAt: ja['csv.header.savedAt'],
  entryDate: ja['csv.header.entryDate'],
  tripName: ja['csv.header.tripName'],
  category: ja['csv.header.category'],
  memo: ja['csv.header.memo'],
  status: ja['csv.header.status'],
  currency: ja['csv.header.currency'],
  amount: ja['csv.header.amount'],
  convertedAmountJpy: ja['csv.header.convertedAmountJpy'],
  rate: ja['csv.header.rate'],
};
const STATUS_LABELS = { purchased: ja['csv.status.purchased'], candidate: ja['csv.status.candidate'] };
const MULTI = { convertedAmount: '換算金額', convertedCurrency: '換算通貨' };
const OPTS = { tripName: '=韓国, "旅行"', categoryLabelOf: (slug) => ja[categoryLabelKey(slug)], headerLabels: HEADER_LABELS, statusLabels: STATUS_LABELS };

const CATS = ['food', 'souvenir', 'clothing', 'transport', 'entertainment', 'other', null, 'legacy_removed'];
const MEMOS = [null, 'キムチ', '=SUM(A1)', '+cmd, "x"\nline'];
function rows() {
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
        currency: ['KRW', 'USD', 'JPY', 'EUR'][i % 4],
        foreignAmount: [12000, 38.5, 1200.5, Number.NaN][i % 4],
        jpyAmount: [1320, 5979.05, 1200.5, Infinity][i % 4],
        rateUsed: [0.11, 155.3, 1, 201][i % 4],
      });
      i++;
    }
  }
  return out;
}

// 辞書化の前の buildHistoryCsv の出力（HEAD c2770d1 で生成）
const EXPECTED_JPY = [
  "保存日時,記録日,旅行名,カテゴリー,メモ,状態,元通貨,元金額,換算金額(円),レート",
  "2026-11-01 09:00:00,,\"'=韓国, \"\"旅行\"\"\",食事,,購入済み,KRW,12000,1320,0.11",
  "2026-11-02 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",食事,キムチ,候補,USD,38.5,5979.05,155.3",
  "2026-11-03 09:00:00,,\"'=韓国, \"\"旅行\"\"\",お土産,'=SUM(A1),購入済み,JPY,1201,1201,1",
  "2026-11-04 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",お土産,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,201",
  "2026-11-05 09:00:00,,\"'=韓国, \"\"旅行\"\"\",衣類,,購入済み,KRW,12000,1320,0.11",
  "2026-11-06 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",衣類,キムチ,候補,USD,38.5,5979.05,155.3",
  "2026-11-07 09:00:00,,\"'=韓国, \"\"旅行\"\"\",交通,'=SUM(A1),購入済み,JPY,1201,1201,1",
  "2026-11-08 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",交通,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,201",
  "2026-11-09 09:00:00,,\"'=韓国, \"\"旅行\"\"\",娯楽,,購入済み,KRW,12000,1320,0.11",
  "2026-11-01 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",娯楽,キムチ,候補,USD,38.5,5979.05,155.3",
  "2026-11-02 09:00:00,,\"'=韓国, \"\"旅行\"\"\",その他,'=SUM(A1),購入済み,JPY,1201,1201,1",
  "2026-11-03 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",その他,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,201",
  "2026-11-04 09:00:00,,\"'=韓国, \"\"旅行\"\"\",未分類,,購入済み,KRW,12000,1320,0.11",
  "2026-11-05 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",未分類,キムチ,候補,USD,38.5,5979.05,155.3",
  "2026-11-06 09:00:00,,\"'=韓国, \"\"旅行\"\"\",未分類,'=SUM(A1),購入済み,JPY,1201,1201,1",
  "2026-11-07 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",未分類,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,201",
  "",
];

const EXPECTED_MIXED = [
  "保存日時,記録日,旅行名,カテゴリー,メモ,状態,元通貨,元金額,換算金額,換算通貨,レート",
  "2026-11-01 09:00:00,,\"'=韓国, \"\"旅行\"\"\",食事,,購入済み,KRW,12000,1320,USD,0.11",
  "2026-11-02 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",食事,キムチ,候補,USD,38.5,5979.05,KRW,155.3",
  "2026-11-03 09:00:00,,\"'=韓国, \"\"旅行\"\"\",お土産,'=SUM(A1),購入済み,JPY,1201,1201,JPY,1",
  "2026-11-04 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",お土産,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,USD,201",
  "2026-11-05 09:00:00,,\"'=韓国, \"\"旅行\"\"\",衣類,,購入済み,KRW,12000,1320,KRW,0.11",
  "2026-11-06 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",衣類,キムチ,候補,USD,38.5,5979.05,JPY,155.3",
  "2026-11-07 09:00:00,,\"'=韓国, \"\"旅行\"\"\",交通,'=SUM(A1),購入済み,JPY,1200.5,1200.5,USD,1",
  "2026-11-08 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",交通,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,KRW,201",
  "2026-11-09 09:00:00,,\"'=韓国, \"\"旅行\"\"\",娯楽,,購入済み,KRW,12000,1320,JPY,0.11",
  "2026-11-01 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",娯楽,キムチ,候補,USD,38.5,5979.05,USD,155.3",
  "2026-11-02 09:00:00,,\"'=韓国, \"\"旅行\"\"\",その他,'=SUM(A1),購入済み,JPY,1200.5,1200.5,KRW,1",
  "2026-11-03 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",その他,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,JPY,201",
  "2026-11-04 09:00:00,,\"'=韓国, \"\"旅行\"\"\",未分類,,購入済み,KRW,12000,1320,USD,0.11",
  "2026-11-05 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",未分類,キムチ,候補,USD,38.5,5979.05,KRW,155.3",
  "2026-11-06 09:00:00,,\"'=韓国, \"\"旅行\"\"\",未分類,'=SUM(A1),購入済み,JPY,1201,1201,JPY,1",
  "2026-11-07 09:00:00,2026-11-02,\"'=韓国, \"\"旅行\"\"\",未分類,\"'+cmd, \"\"x\"\"\nline\",候補,EUR,,,USD,201",
  "",
];

test('GX-07：基準通貨が全部 JPY の CSV は、辞書化の前の出力と1バイトも違わない（全カテゴリー・状態・特殊文字・NaN）', () => {
  const csv = CSV.buildHistoryCsv(rows().map((r) => ({ ...r, homeCurrency: 'JPY' })), OPTS);
  equal(csv, EXPECTED_JPY.join('\r\n'));
  // BOM 付きの実バイトでも同じ（先頭 EF BB BF）
  const bytes = Buffer.from(CSV.withUtf8Bom(csv), 'utf8');
  deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  equal(bytes.subarray(3).toString('utf8'), EXPECTED_JPY.join('\r\n'));
});

test('GX-07：基準通貨が USD・KRW・JPY の混在 CSV（円以外あり）も、辞書化の前の出力と1バイトも違わない', () => {
  const csv = CSV.buildHistoryCsv(
    rows().map((r, k) => ({ ...r, homeCurrency: ['USD', 'KRW', 'JPY'][k % 3] })),
    { ...OPTS, roundInHome: C.roundInHomeCurrency, multiCurrencyHeaders: MULTI },
  );
  equal(csv, EXPECTED_MIXED.join('\r\n'));
});

test('GX-07：「状態」の値は候補・購入済みの2つだけで、画面のキー（converter.status.*）とは別のキー', () => {
  equal(ja['csv.status.purchased'], '購入済み');
  equal(ja['csv.status.candidate'], '候補');
  // 13言語のすべてに csv.* のキーがある（ja 以外の訳は母語話者の確認が未だが、キーの欠けは無い）
  const keys = Object.keys(ja).filter((k) => k.startsWith('csv.'));
  equal(keys.length, 17); // 14 + H-X18 の3つ（csv.header.savedAtUtc・savedAtLocal・utcOffset。保存時の時差のある行がある時だけ使う）
  for (const lang of Object.keys(DICTIONARIES).filter((l) => l !== 'ja')) {
    for (const k of keys) ok(typeof DICTIONARIES[lang][k] === 'string' && DICTIONARIES[lang][k] !== '', `${lang} ${k}`);
  }
});

test('GX-07：csv-export-core.ts は日本語を持たず、注入が欠けたら書き出さない（空の見出し・空の状態を黙って出さない）', () => {
  const core = readFileSync(new URL('./csv-export-core.ts', import.meta.url), 'utf8');
  // コメントを除いたコードに日本語の文字列が残っていない
  const code = core.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(code), '日本語の直書きが残っている');
  const one = [{ ...rows()[0], homeCurrency: 'JPY' }];
  const base = { tripName: 't', categoryLabelOf: OPTS.categoryLabelOf };
  const throwsMsg = (opts, re) => { try { CSV.buildHistoryCsv(one, opts); } catch (e) { return re.test(String(e.message)); } return false; };
  ok(throwsMsg(base, /headerLabels and statusLabels are required/));
  ok(throwsMsg({ ...base, headerLabels: HEADER_LABELS }, /headerLabels and statusLabels are required/));
  ok(throwsMsg({ ...base, statusLabels: STATUS_LABELS }, /headerLabels and statusLabels are required/));
  ok(throwsMsg({ ...base, headerLabels: { ...HEADER_LABELS, rate: undefined }, statusLabels: STATUS_LABELS }, /headerLabels\.rate is required/));
  ok(throwsMsg({ ...base, headerLabels: HEADER_LABELS, statusLabels: { purchased: 'x' } }, /statusLabels\.purchased and statusLabels\.candidate/));
});

test('H-GX12：本番と同じ経路（csvLabelsFromTranslator(ja の t)・分類名も同じ t）でも、円だけ・混在とも以前の出力と1バイトも違わない', async () => {
  const { createTranslator } = await import('../i18n/i18n-core.ts');
  const t = createTranslator(DICTIONARIES, 'ja');
  const prodOpts = { tripName: OPTS.tripName, categoryLabelOf: (slug) => t(categoryLabelKey(slug)), ...CSV.csvLabelsFromTranslator(t), roundInHome: C.roundInHomeCurrency };
  equal(CSV.buildHistoryCsv(rows().map((r) => ({ ...r, homeCurrency: 'JPY' })), prodOpts), EXPECTED_JPY.join('\r\n'));
  equal(
    CSV.buildHistoryCsv(rows().map((r, k) => ({ ...r, homeCurrency: ['USD', 'KRW', 'JPY'][k % 3] })), prodOpts),
    EXPECTED_MIXED.join('\r\n'),
  );
  // 空のデータは見出しの1行だけ（以前と同じ）
  equal(CSV.buildHistoryCsv([], prodOpts), EXPECTED_JPY[0] + '\r\n');
});
