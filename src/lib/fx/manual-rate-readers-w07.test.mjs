/**
 * W-07：`.manual_rate` を読む場所の許可リスト（静的な検査）。設計書 `design/world-data-architecture-2026-12.md` §4-2-3・T-FX-6 ③。
 *
 * 画面・部品・表示の関数が `trip.manual_rate` を直接読むと、自動の旅行（`manual_rate=0`）が「レート未設定」に見え、保存も 0 に落ちる。
 * 使うレートは `resolveTripRate`（W-06）が決めた `resolved` だけから読む。`manual_rate` を読んでよいのは次の場所だけ。
 *   - 手動のレートを入力・編集する画面：**文（statement）の単位で許可**する（`trip-edit.tsx`・`rate-setup.tsx` の入力欄の初期値の1文ずつ。
 *     同じファイルの別の場所〈上の表示など〉に `manual_rate` の読み取りが戻ると落ちる）
 *   - `resolveTripRate` の本体（`lib/fx/trip-rate-core.ts`）・旅行の行を読み書きする層（`db/queries/trips*.ts`・`trip-auto-rate.ts`・
 *     `hooks/use-trips.ts`・`hooks/use-all-history.web.ts` の旅行の読み込み）：ファイル単位
 * 検出は TypeScript の構文木：`.manual_rate`・`?.manual_rate`・`['manual_rate']`・分割代入（`{ manual_rate }`）を数える。
 * コメント・文字列・SQL の中の語は数えない（`manual_rate` が文字列の SQL・型の宣言・オブジェクトの書き込みのキーも数えない）。
 * 加えて、文字列の連結で `manual_rate` を作る書き方（`'manual' + '_rate'`・テンプレート）と、`_rate` だけの文字列の断片を全ファイルで止める。
 *
 * **守れない範囲（これ以上は検出器を広げない）**
 *   - 型が `any` の値や変数を経由した間接の読み取り（`const k = keyOf(x); trip[k]`・`Reflect.get(trip, k)`・`Object.entries(trip)`）。
 *     ただし画面・部品・表示の関数（app・components・utils）は、`manual_rate` の語そのものが（許可の文を除いて）無いことも別の試験で見る
 *   - 切り替えシートなどへ「方式を消した行」（`{ ...t, rate_mode: null }`）を渡す書き換えは、検出器では見つけない。
 *     `tripShortRateText(...)` の引数の並びを `screen-wiring-w07.test.mjs` が構文木で固定して止める
 *   - **自動の旅行の表示を画面ごとに確かめる試験は W-10 で足す**（画面を描画する試験の土台ができてから。設計書 §8-1 の W-10 の行）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ts = (await import('typescript')).default;

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const norm = (s) => s.replace(/\s+/g, ' ').trim();

function parseSource(source, fileName) {
  const kind = /\.tsx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true, kind);
}

/** 読み取りの箇所を含む「いちばん近い文」 */
function enclosingStatement(node) {
  let n = node;
  while (n && !ts.isStatement(n)) n = n.parent;
  return n ?? node;
}

/**
 * ソース文字列の中で `manual_rate` を読んでいる箇所（行番号・種類・その箇所を含む文の出力）。
 * 書き込み（代入の左辺）と、オブジェクトリテラルのキーは数えない
 */
export function findManualRateReads(source, fileName = 'x.tsx') {
  const sf = parseSource(source, fileName);
  const out = [];
  const line = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const push = (node, kind) => out.push({ line: line(node), kind, statement: norm(printer.printNode(ts.EmitHint.Unspecified, enclosingStatement(node), sf)) });
  const isAssignTarget = (node) => {
    const p = node.parent;
    return p && ts.isBinaryExpression(p) && p.left === node && p.operatorToken.kind === ts.SyntaxKind.EqualsToken;
  };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'manual_rate' && !isAssignTarget(node)) {
      push(node, node.questionDotToken ? 'optional-access' : 'access');
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'manual_rate' && !isAssignTarget(node)) {
      push(node, 'element-access');
    } else if (ts.isBindingElement(node)) {
      // `const { manual_rate } = trip` / `const { manual_rate: r } = trip`（引数の分割も）。名前を持つキーが manual_rate の時
      const key = node.propertyName ?? node.name;
      if ((ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && key.text === 'manual_rate') push(node, 'destructuring');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** 文字列の定数の値（リテラル・`+` の連結・式のないテンプレート）。定数でなければ undefined */
function constString(node) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isParenthesizedExpression(node)) return constString(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = constString(node.left);
    const b = constString(node.right);
    return a === undefined || b === undefined ? undefined : a + b;
  }
  return undefined;
}

/**
 * `manual_rate` を文字列の連結で作る書き方・`_rate` だけの断片。
 * 連結の結果が `manual_rate` を含む（`'manual' + '_rate'`）／文字列のリテラルが `_rate` に等しい（`'manual'.concat('_rate')`・配列の join の断片）
 */
export function findManualRateFragments(source, fileName = 'x.ts') {
  const sf = parseSource(source, fileName);
  const out = [];
  const line = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const v = constString(node);
      if (v !== undefined && v.includes('manual_rate') && !(ts.isBinaryExpression(node.parent) && constString(node.parent) !== undefined)) out.push({ line: line(node), kind: 'concat' });
    } else if (ts.isStringLiteralLike(node) && node.text === '_rate') {
      out.push({ line: line(node), kind: 'fragment' });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** 文の単位で許可する読み取り（`src/` からの相対パス → 許可する文の出力）。同じ文が複数の読み取りを含んでもよい */
const ALLOWED_STATEMENTS = new Map([
  ['app/trip-edit.tsx', [
    'const savedRateText = formatNumberForInput(trip.manual_rate, deviceDecimalSeparator());',
    // W-10b：R3 の「自動に戻す」を出すかを決めるために hook へ渡す（hook は manual_rate を読まない）
    'const fxManualRate = trip?.manual_rate;',
  ]],
  ['app/rate-setup.tsx', [
    "const [openedRateText] = useState(activeTrip && activeTrip.manual_rate > 0 ? formatNumberForInput(activeTrip.manual_rate, deviceDecimalSeparator()) : '');",
    // W-10b：同上（rate-setup）
    'const fxManualRate = activeTrip?.manual_rate;',
  ]],
]);

/** ファイル単位で許可する場所（`src/` からの相対パス・`/` 区切り） */
const ALLOWED_FILES = new Map([
  ['lib/fx/trip-rate-core.ts', 'resolveTripRate の本体（R2・R3 が manual_rate を読む唯一の場所）'],
  ['db/queries/trips.ts', '旅行の行の読み書き'],
  ['db/queries/trips-core.ts', '旅行の書き込みの値の検査'],
  ['db/queries/trip-auto-rate.ts', '自動のレートの行の更新（manual_rate=0 の条件・手動へ切り替える時の値）'],
  ['hooks/use-trips.ts', '旅行の行の読み書き（Web）'],
  ['hooks/use-all-history.web.ts', '旅行の行を localStorage から読んで型に合わせる（Web の読み込み）'],
  ['hooks/use-active-trip-reader.ts', '旅行の行を localStorage から読んで型に合わせる（Web の読み込み・読むだけ）'],
  ['hooks/use-trip-hub.ts', '旅行の行を localStorage から読んで型に合わせる（Web の読み込み・読むだけ）'],
]);

function srcFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) srcFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}
const SRC_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const relOf = (file) => relative(SRC_ROOT, file).split(sep).join('/');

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
  // 行番号と、読み取りを含む文
  const r = findManualRateReads('const a = 1;\nconst b = t.manual_rate;\n');
  equal(r[0].line, 2);
  equal(r[0].statement, 'const b = t.manual_rate;');
  // TSX
  deepEqual(findManualRateReads('const C = () => <div>{trip.manual_rate}</div>;', 'c.tsx').map((x) => x.kind), ['access']);
  // JSX の中の読み取りを含む文は、その JSX を含む文（許可の文と一致しない＝許可されない）
  const jsx = findManualRateReads('function C() {\n  return <div>{formatManualRate(activeTrip.manual_rate, c)}</div>;\n}', 'c.tsx');
  equal(jsx.length, 1);
  equal(jsx[0].statement, 'return <div>{formatManualRate(activeTrip.manual_rate, c)}</div>;');
});

test('検出器：文字列の連結で manual_rate を作る書き方と、_rate の断片を数える（通常の文字列・SQL・manual は数えない）', () => {
  const frag = (s) => findManualRateFragments(s).map((r) => r.kind);
  deepEqual(frag("const k = 'manual' + '_rate';"), ['concat', 'fragment']);
  deepEqual(frag("const k = ('manual' + '_' + 'rate');"), ['concat']);
  deepEqual(frag("const v = (t as Record<string, number>)['manual' + '_rate'];"), ['concat', 'fragment']);
  deepEqual(frag("const k = 'manual_' + 'rate';"), ['concat']);
  deepEqual(frag("const k = 'manual'.concat('_rate');"), ['fragment']);
  deepEqual(frag("const parts = ['manual', '_rate'];"), ['fragment']);
  deepEqual(frag("const k = 'manual';"), []);
  deepEqual(frag("const sql = 'SET manual_rate = ?';"), []);
  deepEqual(frag('// manual + _rate'), []);
  deepEqual(frag("const s = 'abc' + 'def';"), []);
});

test('静的：src の（テストでない）ファイルで .manual_rate を読むのは、許可の文・許可のファイルだけ。レート設定の上の表示などが manual_rate に戻ると落ちる', () => {
  const violations = [];
  const seenFiles = new Set();
  const seenStatements = new Map();
  for (const file of srcFiles(SRC_ROOT)) {
    const rel = relOf(file);
    const reads = findManualRateReads(readFileSync(file, 'utf8'), file);
    if (reads.length === 0) continue;
    if (ALLOWED_FILES.has(rel)) { seenFiles.add(rel); continue; }
    const allowed = ALLOWED_STATEMENTS.get(rel) ?? [];
    for (const r of reads) {
      const i = allowed.indexOf(r.statement);
      if (i < 0) violations.push(`${rel}:${r.line}(${r.kind}) ${r.statement.slice(0, 100)}`);
      else seenStatements.set(`${rel}#${i}`, true);
    }
  }
  deepEqual(violations, [], `許可の外で manual_rate を読んでいる:\n${violations.join('\n')}`);
  // 許可リストが古くならない（読んでいないファイル・文を許可し続けない）
  for (const rel of ALLOWED_FILES.keys()) ok(seenFiles.has(rel), `許可の ${rel} は manual_rate を読んでいない（リストから外す）`);
  for (const [rel, list] of ALLOWED_STATEMENTS) list.forEach((s, i) => ok(seenStatements.has(`${rel}#${i}`), `許可の文が見つからない: ${rel}: ${s}`));
});

test('静的：文字列の連結で manual_rate を作る書き方・_rate の断片が、src の（テストでない）どのファイルにも無い', () => {
  const found = [];
  for (const file of srcFiles(SRC_ROOT)) {
    const rel = relOf(file);
    for (const f of findManualRateFragments(readFileSync(file, 'utf8'), file)) found.push(`${rel}:${f.line}(${f.kind})`);
  }
  deepEqual(found, []);
});

test('静的：画面（app・components・表示の関数 utils）に manual_rate の語が、許可の2画面の入力欄の初期値・書き込み以外で残らない（旧い読み取りの置き換え漏れ）', () => {
  const screens = [];
  for (const dir of ['app', 'components', 'utils']) screens.push(...srcFiles(join(SRC_ROOT, dir)));
  const remaining = [];
  for (const file of screens) {
    const rel = relOf(file);
    if (ALLOWED_STATEMENTS.has(rel)) continue; // 2画面は文の単位の許可（上の試験）で見る
    const code = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\s\/\/.*$/gm, '');
    if (/manual_rate/.test(code)) remaining.push(rel);
  }
  // 型・SQL・保存の関数の入力の名前（`manualRate`）は camelCase なので数えない。
  // utils/money-core.ts と utils/format.ts は説明のコメント以外に manual_rate を持たない（上の strip 後）
  deepEqual(remaining, [], remaining.join(', '));
});
