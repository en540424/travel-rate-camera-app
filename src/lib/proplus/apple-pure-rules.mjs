/**
 * 「純粋な core」の静的な規則（AW-01 `apple-projection-core.ts`・AW-02 `deep-link-core.ts` の試験が使う。試験ではない）。
 * 構文木で次を探す：
 *   - `async`・`await`・`Promise`・`setTimeout`・`setInterval`・`fetch`・`XMLHttpRequest`・`WebSocket`（通信・非同期）
 *   - `Date.now`・引数なしの `new Date()`・`Date()`・`performance`・`Math.random`・`crypto`（時計の直読み・乱数）
 *   - 実行環境の時刻帯に頼る読み方：`getHours`・`getMinutes`・`getDate`・`getDay`・`getMonth`・`getFullYear`・`getTimezoneOffset`・`toLocale*String`・
 *     `toString`・`toDateString`・`toTimeString`・`process`（`process.env.TZ` など）・`Intl.DateTimeFormat().resolvedOptions`
 *   - 取り込み：許可リスト（モジュールごとに取り出してよい名前）に無いもの。`react-native`・`expo*` は許可しない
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
  'process', 'globalThis', 'window', 'global', 'eval', 'Function', 'require',
]);

function parse(source, fileName) {
  return ts.createSourceFile(fileName, source.replace(/\r\n/g, '\n'), ts.ScriptTarget.ES2022, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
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
    if (ts.isPropertyAccessExpression(n)) {
      const base = n.expression;
      if (ts.isIdentifier(base) && base.text === 'Date' && n.name.text === 'now') add(n, 'Date.now');
      if (ts.isIdentifier(base) && base.text === 'Math' && n.name.text === 'random') add(n, 'Math.random');
      if (BANNED_CALLS.has(n.name.text)) add(n, `method:${n.name.text}`);
    }
    if (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) && (BANNED_CALLS.has(n.argumentExpression.text) || n.argumentExpression.text === 'now' || n.argumentExpression.text === 'random')) add(n, 'element-access');
    if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'Date' && (n.arguments?.length ?? 0) === 0) add(n, 'new Date()');
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'Date') add(n, 'Date()');
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** 取り込みの許可リスト違反（`static-ast-rules.mjs` の `importAllowViolations` と同じ） */
export function pureCoreImportViolations(source, allow, fileName = 'x.ts') {
  return importAllowViolations(source, allow, fileName);
}
