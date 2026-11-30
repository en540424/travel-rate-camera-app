/**
 * 基準通貨の表示の入口（GX-06 S3・設計書 §12-2 S3 の完了条件）。画面・部品は円の額を `formatJpy` で直接出さず、
 * 基準通貨を受け取る `formatHomeAmount`（円の時は `formatJpy` をそのまま呼ぶ）を通す。
 * まだ置き換えていないファイルは理由つきで下の表に残し、表が増えないこと・表のファイルが実際にまだ使っていることを確かめる
 * （置き換えたら表から消す）。`formatRate(`（円のレートの表示）と、画面・部品の `¥` の直書き（コメントを除く）も同じ方式で見る
 * （Fable 5.2 の監査 S-4）。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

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

/**
 * コメントだけを取り除く。TypeScript のパーサで字句を切り、各字句の前の空白・コメント（同じ行・次の行以降の両方）だけを
 * 消す（文字列・テンプレート・正規表現・JSX の本文の中の `//`・`/*` はコメントにしない。Fable 5.2 の再確認 SF-2・
 * 「,」の監査 S3：自前の走査は正規表現・JSX の本文・入れ子のテンプレートで実際の `¥` を見逃した）
 */
function stripComments(code) {
  const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const ranges = [];
  const visit = (node) => {
    const kids = node.getChildren(sf);
    if (kids.length > 0) {
      kids.forEach(visit);
      return;
    }
    if (node.kind === ts.SyntaxKind.JsxText) return; // JSX の本文の「//」は文字
    for (const r of ts.getTrailingCommentRanges(code, node.pos) ?? []) ranges.push([r.pos, r.end]);
    for (const r of ts.getLeadingCommentRanges(code, node.pos) ?? []) ranges.push([r.pos, r.end]);
  };
  visit(sf);
  ranges.sort((a, b) => a[0] - b[0]);
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    if (start < at) continue;
    out += code.slice(at, start);
    at = end;
  }
  return out + code.slice(at);
}

test('stripComments：文字列・正規表現・JSX の本文・テンプレートの中の // と /* はコメントにしない', () => {
  const yen = (code) => (stripComments(code).match(/¥/g) ?? []).length;
  equal(yen("const a = 'image/*'; const y = '¥'; /* ¥ */ // ¥\nz"), 1);
  equal(yen('const u = "a//b"; f(`¥${1}`); /* ¥ */'), 1);
  equal(yen("const r = /^image\\/*/; const y = '¥';\nconst z = '¥';"), 2);
  equal(yen("const r = /'/g; const y = '¥'; // ¥"), 1);
  equal(yen('const a = <Text>https://example.com ¥100</Text>; // ¥'), 1);
  equal(yen('f(`a${g(`http://x ¥`)}c`); // ¥'), 1);
  equal(yen("f(`${a ? `it's` : ''}`); const y = '¥'; /* ¥ */"), 1);
  equal(yen('const a = <View>{/* ¥ */}<Text>¥</Text></View>;'), 1);
});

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
