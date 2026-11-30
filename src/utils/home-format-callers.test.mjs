/**
 * 基準通貨の表示の入口（GX-06 S3・設計書 §12-2 S3 の完了条件）。画面・部品は円の額を `formatJpy` で直接出さず、
 * 基準通貨を受け取る `formatHomeAmount`（円の時は `formatJpy` をそのまま呼ぶ）を通す。
 * まだ置き換えていないファイルは理由つきで下の表に残し、表が増えないこと・表のファイルが実際にまだ使っていることを確かめる
 * （置き換えたら表から消す）。`formatRate(`（円のレートの表示）と、画面・部品の `¥` の直書き（コメントを除く）も同じ方式で見る
 * （Fable 5.2 の監査 S-4）。
 */
import { deepEqual } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('..', import.meta.url));

/** まだ `formatJpy(` を直接呼んでよいファイル（src からの相対パス）と、置き換える工程 */
const PENDING = {
  'utils/format.ts': '定義（formatHomeAmount の円の分岐）',
  'app/(tabs)/analytics.tsx': 'S4・S5（全旅行の横断の合計）',
  'app/(tabs)/calendar/index.tsx': 'S4・S5（月・日の合計。1件ずつの額は置き換え済み）',
  'components/domain/AnalysisSummaryCard.tsx': 'S4・S5',
  'components/domain/CategorySpendCard.tsx': 'S4・S5',
  'components/domain/SpendBarChart.tsx': 'S4・S5',
  'app/trip-create.tsx': 'C4（旅行の作成時の基準通貨。今は常に円で作る）',
  'app/rate-setup.tsx': 'C4（レートの初期設定。今は常に円）',
  'components/live-text/SmartCameraLayer.tsx': 'GX-09（S9：訪日客の換算はそれまで出さない）',
  'components/live-text/translation-price-format.ts': 'GX-09（S9）',
};

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

test('formatJpy( を直接呼ぶファイルは、置き換え待ちの表のファイルと一致する', () => {
  const callers = walk(SRC)
    .filter((p) => readFileSync(p, 'utf8').includes('formatJpy('))
    .map((p) => relative(SRC, p).split(sep).join('/'))
    .sort();
  deepEqual(callers, Object.keys(PENDING).sort());
});

/** まだ `formatRate(` を直接呼んでよいファイル */
const PENDING_RATE = {
  'utils/format.ts': '定義（formatTripRate の円の分岐）',
  'components/live-text/LiveTranslationCamera.tsx': 'GX-09（S9：翻訳の価格の換算）',
};

/** 画面・部品（src/app・src/components）で、まだ `¥` を直書きしてよいファイル（コメントは数えない） */
const PENDING_YEN = {
  'app/rate-setup.tsx': 'C4',
  'app/trip-create.tsx': 'C4',
};

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function filesContaining(dirs, needle, transform = (c) => c) {
  return dirs
    .flatMap((d) => walk(join(SRC, d)))
    .filter((p) => transform(readFileSync(p, 'utf8')).includes(needle))
    .map((p) => relative(SRC, p).split(sep).join('/'))
    .sort();
}

test('formatRate( を直接呼ぶファイルは、置き換え待ちの表のファイルと一致する', () => {
  deepEqual(filesContaining(['.'], 'formatRate('), Object.keys(PENDING_RATE).sort());
});

test('画面・部品で ¥ を直書きするファイル（コメントを除く）は、置き換え待ちの表のファイルと一致する', () => {
  deepEqual(filesContaining(['app', 'components'], '¥', stripComments), Object.keys(PENDING_YEN).sort());
});
