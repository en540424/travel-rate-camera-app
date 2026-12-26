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
const ARABIC = /^ars?([-_]|$)/;
const { getVisionLanguagesForSource } = await import('../lib/live-text-core.ts');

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

/** コードの中の文字列のうち、アラビア文字の言語の名前（`ar`・`ars`・`ar-AE` など。コメントは数えない） */
function arabicLiterals(path, source) {
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) && ARABIC.test(node.text)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
  return found;
}

test('Vision へ言語を渡すコードに、アラビア文字の言語の名前（ar・ar-AE などの短い形も）を書かない', () => {
  // Vision・ライブの認識を呼ぶ所、言語の並びを作る所、認識の部品へ languages を渡す所
  const speaks = /modules\/(vision-ocr|live-text)|languages=\{|getVisionLanguagesForSource|getOcrLanguagesForCurrency\(currency: CurrencyCode\)/;
  const callers = FILES.filter(([p, s]) => p.startsWith('src/') && speaks.test(s));
  for (const path of ['src/config/ocr-languages.ts', 'src/components/camera/CameraPreview.native.tsx', 'src/components/live-text/SmartCameraLayer.tsx', 'src/components/live-text/LiveTranslationCamera.tsx', 'src/lib/photo-text-recognition.ts', 'src/lib/live-text-core.ts', 'src/utils/ocr-benchmark.ts']) {
    ok(callers.some(([p]) => p === path), `${path} を見ていない`);
  }
  for (const [path, source] of callers) deepEqual(arabicLiterals(path, source), path === 'src/utils/ocr-benchmark.ts' ? ['ar-SA'] : [], path);
  // 翻訳の元がアラビア語でも、認識の言語は英語だけ
  for (const source of ['ar', 'ar-SA', 'ar-AE', 'ars']) deepEqual(getVisionLanguagesForSource(source), ['en-US'], source);
  // 比べる画面でも、アラビア文字の言語を使うのは 1 つの組だけ
  const arms = [...bench.DEFAULT_BENCHMARK_ARMS, ...bench.EXTRA_BENCHMARK_ARMS];
  deepEqual(arms.filter((a) => a.options?.languages?.some((l) => ARABIC.test(l))).map((a) => a.id), ['vision_ar_en']);
});

test('ar-SA を書くのは比べる部品だけ・比べる部品を読み込むのはホーム画面だけ', () => {
  deepEqual(FILES.filter(([, s]) => /['"`]ars?-SA['"`]/.test(s)).map(([p]) => p), ['src/utils/ocr-benchmark.ts']);
  deepEqual(FILES.filter(([, s]) => /(\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"`][^'"`]*\/ocr-benchmark(\.ts)?['"`]/.test(s)).map(([p]) => p), ['src/app/(tabs)/index.tsx']);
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
