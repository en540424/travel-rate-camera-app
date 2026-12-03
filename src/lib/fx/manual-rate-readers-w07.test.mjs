/**
 * W-07：`.manual_rate` を読む場所の許可リスト（静的な検査）。設計書 `design/world-data-architecture-2026-12.md` §4-2-3・T-FX-6 ③。
 *
 * 画面・部品・表示の関数が `trip.manual_rate` を直接読むと、自動の旅行（`manual_rate=0`）が「レート未設定」に見え、保存も 0 に落ちる。
 * 使うレートは `resolveTripRate`（W-06）が決めた `resolved` だけから読む。`manual_rate` を読んでよいのは次のファイルだけ。
 *   - 手動のレートを入力・編集する画面（`trip-edit.tsx`・`rate-setup.tsx`：入力欄の初期値と、書き込みの値）
 *   - `resolveTripRate` の本体（`lib/fx/trip-rate-core.ts`）
 *   - 旅行の行を読み書きする層（`db/queries/trips*.ts`・`trip-auto-rate.ts`・`hooks/use-trips*.ts`・`hooks/use-all-history.web.ts` の旅行の読み込み）
 * 検出は TypeScript の構文木：`.manual_rate`・`?.manual_rate`・`['manual_rate']`・分割代入（`{ manual_rate }`）を数える。
 * コメント・文字列・SQL の中の語は数えない（`manual_rate` が文字列の SQL・型の宣言・オブジェクトの書き込みのキーも数えない）。
 *
 * 確かめない範囲：型が `any` の値を経由した間接の読み取り（`const k = 'manual_rate'; trip[k]`）は見つけられない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ts = (await import('typescript')).default;

/** ソース文字列の中で `manual_rate` を読んでいる箇所（行番号と種類）。書き込み（代入の左辺）と、オブジェクトリテラルのキーは数えない */
export function findManualRateReads(source, fileName = 'x.tsx') {
  const kind = /\.tsx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true, kind);
  const out = [];
  const line = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const isAssignTarget = (node) => {
    const p = node.parent;
    return p && ts.isBinaryExpression(p) && p.left === node && p.operatorToken.kind === ts.SyntaxKind.EqualsToken;
  };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'manual_rate' && !isAssignTarget(node)) {
      out.push({ line: line(node), kind: node.questionDotToken ? 'optional-access' : 'access' });
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'manual_rate' && !isAssignTarget(node)) {
      out.push({ line: line(node), kind: 'element-access' });
    } else if (ts.isBindingElement(node)) {
      // `const { manual_rate } = trip` / `const { manual_rate: r } = trip`（引数の分割も）。名前を持つキーが manual_rate の時
      const key = node.propertyName ?? node.name;
      if ((ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && key.text === 'manual_rate') out.push({ line: line(node), kind: 'destructuring' });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** 読んでよいファイル（`src/` からの相対パス・`/` 区切り） */
const ALLOWED = new Map([
  ['app/trip-edit.tsx', '手動のレートの入力欄の初期値（保存済みの手動の値を編集する）'],
  ['app/rate-setup.tsx', '手動のレートの入力欄の初期値（保存済みの手動の値を編集する）'],
  ['lib/fx/trip-rate-core.ts', 'resolveTripRate の本体（R2・R3 が manual_rate を読む唯一の場所）'],
  ['db/queries/trips.ts', '旅行の行の読み書き'],
  ['db/queries/trips-core.ts', '旅行の書き込みの値の検査'],
  ['db/queries/trip-auto-rate.ts', '自動のレートの行の更新（manual_rate=0 の条件・手動へ切り替える時の値）'],
  ['hooks/use-trips.ts', '旅行の行の読み書き（Web）'],
  ['hooks/use-all-history.web.ts', '旅行の行を localStorage から読んで型に合わせる（Web の読み込み）'],
]);

function srcFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) srcFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}

test('検出器：.x・?.x・[\'x\']・分割代入を数え、コメント・文字列・SQL・書き込み・オブジェクトのキーは数えない', () => {
  const reads = (s) => findManualRateReads(s).map((r) => r.kind);
  deepEqual(reads('const a = trip.manual_rate;'), ['access']);
  deepEqual(reads('const a = trip?.manual_rate ?? 0;'), ['optional-access']);
  deepEqual(reads("const a = trip['manual_rate'];"), ['element-access']);
  deepEqual(reads('const { manual_rate } = trip;'), ['destructuring']);
  deepEqual(reads('const { manual_rate: r } = trip;'), ['destructuring']);
  deepEqual(reads('function f({ manual_rate }: T) {}'), ['destructuring']);
  deepEqual(reads('const a = (await getTrip()).manual_rate > 0;'), ['access']);
  deepEqual(reads('formatShortRate(t.manual_rate, t.base_currency, t.target_currency);'), ['access']);
  // 数えないもの
  deepEqual(reads('// trip.manual_rate は読まない'), []);
  deepEqual(reads('/* trip.manual_rate */ const a = 1;'), []);
  deepEqual(reads("const sql = 'UPDATE trips SET manual_rate = ?';"), []);
  deepEqual(reads('const sql = `SET manual_rate = ${x}`;'), []);
  deepEqual(reads('const o = { manual_rate: 5 };'), []);
  deepEqual(reads('type T = { manual_rate: number };'), []);
  deepEqual(reads('row.manual_rate = 0;'), []);
  deepEqual(reads("row['manual_rate'] = 0;"), []);
  deepEqual(reads("const a = trip['rate'];"), []);
  deepEqual(reads('const a = trip.manual_rate_x;'), []);
  // 行番号
  equal(findManualRateReads('const a = 1;\nconst b = t.manual_rate;\n')[0].line, 2);
  // TSX
  deepEqual(findManualRateReads('const C = () => <div>{trip.manual_rate}</div>;', 'c.tsx').map((r) => r.kind), ['access']);
});

test('静的：src の（テストでない）ファイルで .manual_rate を読むのは、許可リストのファイルだけ。画面・部品・表示の関数は resolved を使う', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const violations = [];
  const seen = new Set();
  for (const file of srcFiles(root)) {
    const rel = relative(root, file).split(sep).join('/');
    const reads = findManualRateReads(readFileSync(file, 'utf8'), file);
    if (reads.length === 0) continue;
    seen.add(rel);
    if (!ALLOWED.has(rel)) violations.push(`${rel}: ${reads.map((r) => `${r.line}(${r.kind})`).join(', ')}`);
  }
  deepEqual(violations, [], `許可リストの外で manual_rate を読んでいる:\n${violations.join('\n')}`);
  // 許可リストが古くならない（読んでいないファイルを許可し続けない）
  for (const rel of ALLOWED.keys()) ok(seen.has(rel), `許可リストの ${rel} は manual_rate を読んでいない（リストから外す）`);
});

test('静的：画面（app・components・表示の関数 utils・lib の resolved を使う側）に manual_rate の語が書き込み以外で残らない（旧い読み取りの置き換え漏れ）', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const screens = [];
  for (const dir of ['app', 'components', 'utils']) screens.push(...srcFiles(join(root, dir)));
  const remaining = [];
  for (const file of screens) {
    const rel = relative(root, file).split(sep).join('/');
    if (ALLOWED.has(rel)) continue;
    const code = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\s\/\/.*$/gm, '');
    if (/manual_rate/.test(code)) remaining.push(rel);
  }
  // 型・SQL・保存の関数の入力の名前（`manualRate`）は camelCase なので数えない。画面が snake_case の manual_rate を持つのは許可リストの2画面だけ
  // utils/money-core.ts と utils/format.ts は説明のコメント以外に manual_rate を持たない（上の strip 後）
  deepEqual(remaining, [], remaining.join(', '));
});
