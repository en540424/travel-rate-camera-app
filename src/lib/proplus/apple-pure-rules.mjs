/**
 * 「純粋な core」の静的な規則（AW-01 `apple-projection-core.ts`・AW-02 `deep-link-core.ts` の試験が使う。試験ではない）。
 * 構文木で次を探す：
 *   - `async`・`await`・`Promise`・`setTimeout`・`setInterval`・`fetch`・`XMLHttpRequest`・`WebSocket`・`console`・`navigator`・`document`・`requestAnimationFrame`
 *     （通信・非同期・出力・実行環境）
 *   - `Date.now`・引数なしの `new Date()`・`Date()`・`performance`・`Math.random`・`crypto`・`Temporal`（時計の直読み・乱数）
 *   - 実行環境の時刻帯に頼る読み方：`getHours`・`getMinutes`・`getDate`・`getDay`・`getMonth`・`getFullYear`・`getTimezoneOffset`・`toLocale*String`・
 *     `toString`・`toDateString`・`toTimeString`・`process`（`process.env.TZ` など）・`Intl.DateTimeFormat().resolvedOptions`・
 *     引数が2つ以上の `new Date(y, m, ...)`（実行環境の時刻帯で読む形）・展開（`...`）した引数の `new Date`
 *   - **別名・分割代入・引数渡し**（静的に追える形）：`Date`・`Math` を値として持ち回る書き方（`const D = Date`・`const { now } = Date`・`const { random } = Math`・
 *     `new (Date)()`・`Reflect.construct(Date, [])`）。`Date` は `new Date(x)`・`Date.UTC`・`Date.parse`・`Date.prototype`・`instanceof Date`・型の位置だけ、
 *     `Math` は `Math.<名前>`（`random` 以外）だけを許す。`Date`・`Math` への計算した名前の `[ ]` アクセスも止める
 *   - `Intl.DateTimeFormat`：第1引数が文字の定数（地域）・第2引数が `timeZone` を持つ書き（無い・`undefined`・展開だけの形は、実行環境の時刻帯・地域に頼る）。
 *     `Intl` のそれ以外の使い方（別名など）は止める
 *   - 動的な `import()`
 *   - 取り込み：許可リスト（モジュールごとに取り出してよい名前）に無いもの。`react-native`・`expo*` は許可しない
 *
 * ■ 守れない範囲（構文木では追えない形。ここを通る書き方は試験で止まらない）
 *   - 文字を組み立てた名前（`(Date as any)['n' + 'ow']()`・`d['get' + 'Hours']()`）。定数の文字の `[ ]` だけ止める
 *   - `constructor.constructor('return Date.now()')()` のような、実行時に作る関数。`globalThis` 経由は識別子で止める
 *   - 時刻を文字にする暗黙の変換（`String(new Date(0))`・`` `${new Date(0)}` ``・`new Date(0) + ''`）：実行環境の時刻帯で出る文字になる
 *   - 時刻帯の無い文字の `Date.parse('2026-01-01T00:00')`（実行環境の時刻帯で読む）
 *   - 地域を引数に取らない `localeCompare`・`toLocaleUpperCase`（実行環境の並び・大文字小文字の規則に頼る。id の比較など ASCII だけに使う前提）
 *   - `.then()` の連鎖だけ（`Promise` を書かない形）。外から渡された関数・オブジェクトの中身（引数の関数が何をするか）
 * 見ない所：許可した名前の中身。コメント・文字列の中身。
 */
import ts from 'typescript';

import { importAllowViolations } from './static-ast-rules.mjs';

const BANNED_CALLS = new Set([
  'getHours', 'getMinutes', 'getSeconds', 'getMilliseconds', 'getDate', 'getDay', 'getMonth', 'getFullYear', 'getTimezoneOffset',
  'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toDateString', 'toTimeString', 'resolvedOptions', 'setHours', 'setDate',
]);
const BANNED_IDENTIFIERS = new Set([
  'Promise', 'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'fetch', 'XMLHttpRequest', 'WebSocket', 'performance', 'crypto',
  'process', 'globalThis', 'window', 'global', 'eval', 'Function', 'require', 'Temporal', 'console', 'navigator', 'document', 'requestAnimationFrame',
]);
/** `Date.<名前>` で使ってよい名前（`now` は別の規則で止める） */
const DATE_STATICS = new Set(['UTC', 'parse', 'prototype']);

function parse(source, fileName) {
  return ts.createSourceFile(fileName, source.replace(/\r\n/g, '\n'), ts.ScriptTarget.ES2022, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** 括弧・型の断定（`as`・`!`・`<T>`）を外した中身 */
function unwrap(n) {
  let x = n;
  while (x && (ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x) || ts.isTypeAssertionExpression(x) || ts.isSatisfiesExpression(x))) x = x.expression;
  return x;
}

const isNamed = (n, name) => { const x = unwrap(n); return !!x && ts.isIdentifier(x) && x.text === name; };

/** 識別子が「値として」使われている位置か（型・プロパティ名・宣言の名前は除く） */
function isValueUse(n) {
  const p = n.parent;
  if (!p) return false;
  if (ts.isTypeReferenceNode(p) || ts.isTypeQueryNode(p) || ts.isExpressionWithTypeArguments(p) || ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === n) return false;
  if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isBindingElement(p) && p.propertyName === n) && p.name === n) return false;
  if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p)) && p.name === n) return false;
  return true;
}

/** @returns {{ rule: string, text: string, line: number }[]} */
export function pureCoreViolations(source, fileName = 'x.ts') {
  const sf = parse(source, fileName);
  const out = [];
  const add = (n, rule) => out.push({ rule, text: n.getText(sf).slice(0, 80), line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1 });
  const visit = (n) => {
    if (n.kind === ts.SyntaxKind.AwaitExpression) add(n, 'await');
    if ((ts.canHaveModifiers(n) ? ts.getModifiers(n) ?? [] : []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) add(n, 'async');
    if (ts.isIdentifier(n) && BANNED_IDENTIFIERS.has(n.text) && !ts.isPropertyAccessExpression(n.parent)) add(n, `identifier:${n.text}`);
    if (ts.isIdentifier(n) && BANNED_IDENTIFIERS.has(n.text) && ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n) add(n, `identifier:${n.text}`);
    if (ts.isIdentifier(n) && n.text === 'Date' && isValueUse(n)) {
      const p = n.parent;
      const okUse = (ts.isNewExpression(p) && p.expression === n)
        || (ts.isCallExpression(p) && p.expression === n) // `Date()` は別の規則で止める
        || (ts.isPropertyAccessExpression(p) && p.expression === n && (DATE_STATICS.has(p.name.text) || p.name.text === 'now')) // `now` は別の規則で止める
        || (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && p.right === n);
      if (!okUse) add(n, 'date-value');
    }
    if (ts.isIdentifier(n) && n.text === 'Math' && isValueUse(n)) {
      const p = n.parent;
      if (!(ts.isPropertyAccessExpression(p) && p.expression === n) && !(ts.isElementAccessExpression(p) && p.expression === n && ts.isStringLiteralLike(p.argumentExpression))) add(n, 'math-value');
    }
    if (ts.isElementAccessExpression(n) && (isNamed(n.expression, 'Date') || isNamed(n.expression, 'Math')) && !ts.isStringLiteralLike(n.argumentExpression)) add(n, 'computed-access');
    if (ts.isPropertyAccessExpression(n)) {
      const base = n.expression;
      if (ts.isIdentifier(base) && base.text === 'Date' && n.name.text === 'now') add(n, 'Date.now');
      if (ts.isIdentifier(base) && base.text === 'Math' && n.name.text === 'random') add(n, 'Math.random');
      if (BANNED_CALLS.has(n.name.text)) add(n, `method:${n.name.text}`);
    }
    if (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) && (BANNED_CALLS.has(n.argumentExpression.text) || n.argumentExpression.text === 'now' || n.argumentExpression.text === 'random')) add(n, 'element-access');
    if (ts.isNewExpression(n) && isNamed(n.expression, 'Date')) {
      const args = n.arguments ?? [];
      if (args.length === 0) add(n, 'new Date()');
      else if (args.length >= 2) add(n, 'new Date(y, m, ...)');
      else if (ts.isSpreadElement(args[0])) add(n, 'new Date(...spread)');
    }
    if (ts.isCallExpression(n) && isNamed(n.expression, 'Date')) add(n, 'Date()');
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) add(n, 'dynamic-import');
    if (ts.isIdentifier(n) && n.text === 'Intl' && isValueUse(n)) {
      const p = n.parent;
      if (!(ts.isPropertyAccessExpression(p) && p.expression === n && p.name.text === 'DateTimeFormat')) add(n, 'intl-value');
      else {
        // `Intl.DateTimeFormat(地域の文字, { timeZone: ... })` の形だけ
        const call = p.parent;
        const args = (ts.isNewExpression(call) || ts.isCallExpression(call)) && call.expression === p ? call.arguments ?? [] : null;
        const hasZone = !!args && args.length >= 2 && ts.isStringLiteralLike(args[0]) && ts.isObjectLiteralExpression(args[1])
          && args[1].properties.some((x) => (ts.isPropertyAssignment(x) || ts.isShorthandPropertyAssignment(x)) && x.name && (ts.isIdentifier(x.name) || ts.isStringLiteralLike(x.name)) && x.name.text === 'timeZone');
        if (!hasZone) add(n, 'Intl.DateTimeFormat-without-timeZone');
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** 取り込みの許可リスト違反（`static-ast-rules.mjs` の `importAllowViolations` と同じ） */
export function pureCoreImportViolations(source, allow, fileName = 'x.ts') {
  return importAllowViolations(source, allow, fileName);
}
