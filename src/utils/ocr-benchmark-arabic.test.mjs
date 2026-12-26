/**
 * H-X79：アラビア文字の認識（`ar-SA`＋`en-US`）は、開発用の比べる画面だけで試す。
 * 製品の認識の言語（`ocr-languages.ts`）には入れない。比べる画面は `__DEV__` の内側にだけ描くので、本番の Build では出ない・使われない。
 * 実機の Vision がこの名前を受けるかは、ここでは確かめない（TEST_CHECKLIST.md）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const bench = await import('./ocr-benchmark.ts');
const { getOcrLanguagesForCurrency } = await import('../config/ocr-languages.ts');
const { CURRENCY_CODES } = await import('../constants/currencies.ts');
const ts = createRequire(import.meta.url)('typescript');

const ROOT = new URL('../../', import.meta.url);
const ARABIC = /^ars?(-|$)/;

/** `src/`・`modules/` の製品のコード（試験は除く） */
function productFiles(dir) {
  return readdirSync(new URL(`${dir}/`, ROOT), { withFileTypes: true }).flatMap((e) => {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return productFiles(path);
    return /\.(tsx?|jsx?|mjs|cjs)$/.test(e.name) && !/\.(test|fixture)\.mjs$/.test(e.name) ? [path] : [];
  });
}
const FILES = [...productFiles('src'), ...productFiles('modules')].map((path) => [path, readFileSync(new URL(path, ROOT), 'utf8')]);

test('比べる画面に、ar-SA＋en-US の組がある（手で 1 件ずつ流す追加の検証の側）', () => {
  const arm = bench.EXTRA_BENCHMARK_ARMS.find((a) => a.id === 'vision_ar_en');
  ok(arm, '追加の検証の組が無い');
  equal(arm.engine, 'vision');
  deepEqual(arm.options, { languages: ['ar-SA', 'en-US'] });
  // 「まとめて実行」には入れない（未対応の端末では失敗する組）
  equal(bench.DEFAULT_BENCHMARK_ARMS.some((a) => a.options?.languages?.some((l) => ARABIC.test(l))), false);
});

test('製品の認識の言語に、アラビア文字の言語は 1 つも無い', () => {
  for (const code of CURRENCY_CODES) equal(getOcrLanguagesForCurrency(code).some((l) => ARABIC.test(l)), false, code);
});

test('ar-SA を書くのは比べる部品だけ・比べる部品を読み込むのはホーム画面だけ', () => {
  deepEqual(FILES.filter(([, s]) => /['"`]ars?-SA['"`]/.test(s)).map(([p]) => p), ['src/utils/ocr-benchmark.ts']);
  deepEqual(FILES.filter(([, s]) => /from ['"][^'"]*\/ocr-benchmark['"]|import\(['"][^'"]*\/ocr-benchmark['"]\)/.test(s)).map(([p]) => p), ['src/app/(tabs)/index.tsx']);
});

test('ホーム画面の比べる部品の使い道は、全部 __DEV__ の内側（本番の Build では描かれず、押せない）', () => {
  const source = readFileSync(new URL('src/app/(tabs)/index.tsx', ROOT), 'utf8');
  const file = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = ['EXTRA_BENCHMARK_ARMS', 'DEFAULT_BENCHMARK_ARMS', 'runBenchmarkArm', 'runOneBenchmarkArm', 'runDefaultBenchmarkArms'];
  const uses = [];
  const isDevGuard = (node) => {
    // `__DEV__ && x` と `__DEV__ && a && x`（左の端が __DEV__ の && の右側）
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return false;
    let left = node.left;
    while (ts.isBinaryExpression(left) && left.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) left = left.left;
    return ts.isIdentifier(left) && left.text === '__DEV__';
  };
  const visit = (node, guarded, fn) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isFunctionDeclaration(node) && node.name) fn = node.name.text;
    if (ts.isIdentifier(node) && names.includes(node.text) && !(ts.isFunctionDeclaration(node.parent) && node.parent.name === node)) uses.push({ name: node.text, guarded, fn });
    if (isDevGuard(node)) {
      visit(node.left, guarded, fn);
      visit(node.right, true, fn);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, guarded, fn));
  };
  visit(file, false, null);
  for (const name of names) ok(uses.some((u) => u.name === name), `${name} の使い道が見つからない`);
  // 内側でない使い道は、__DEV__ の内側からだけ呼ばれる 2 つの関数の中だけ
  deepEqual(
    uses.filter((u) => !u.guarded).map((u) => `${u.fn}: ${u.name}`).sort(),
    ['runDefaultBenchmarkArms: DEFAULT_BENCHMARK_ARMS', 'runDefaultBenchmarkArms: runOneBenchmarkArm', 'runOneBenchmarkArm: runBenchmarkArm'],
  );
});
