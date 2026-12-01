/**
 * PP-Q1（2026-12-01）：プラットフォーム別のファイル（`*.native.tsx`・`*.ios.tsx` 等）が、相対 import で**自分自身**に
 * 解決されないこと。Metro はプラットフォームの拡張子を優先して解決する（iOS：`.ios` → `.native` → 拡張子なし。
 * Android：`.android` → `.native` → なし。Web：`.web` → なし）。以前 `map-canvas.native.tsx` が `./map-canvas` から
 * 代替表示を import しており、iOS ではそれが自分自身になって、地図が読めない時に描画が終わらなくなる経路があった。
 * src/ と modules/*\/src の全ファイルの相対 import を、この解決順で解決して確かめる（新しいファイルにも効く）。
 */
import { equal, ok } from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Expo v56 の Metro の sourceExts の順。Metro は拡張子が外側・プラットフォームが内側の順に試す（Fable 監査 nit1）
const EXTS = ['.ts', '.tsx', '.mjs', '.js', '.jsx', '.json', '.cjs'];
const PLATFORMS = { ios: ['.ios', '.native', ''], android: ['.android', '.native', ''], web: ['.web', ''] };
const PLATFORM_FILE = /\.(ios|android|native|web)\.(tsx|ts|jsx|js)$/;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts|jsx|js|mjs|cjs)$/.test(name) && !/\.d\.[mc]?ts$/.test(name) && !name.endsWith('.test.mjs')) out.push(p);
  }
  return out;
}

/** Metro と同じ順で import（相対・`@/` の別名）を解決する（見つからなければ null） */
function resolveFor(fromFile, spec, platform) {
  // `@/` は tsconfig の paths で `src/`。Expo は別名もプラットフォームの拡張子つきで解決する（Fable 監査 SF1）
  const base = spec.startsWith('@/') ? join(ROOT, 'src', spec.slice(2)) : resolve(dirname(fromFile), spec);
  const candidates = [base];
  for (const ext of EXTS) for (const suffix of PLATFORMS[platform]) candidates.push(base + suffix + ext);
  for (const ext of EXTS) for (const suffix of PLATFORMS[platform]) candidates.push(join(base, 'index' + suffix + ext));
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

/** 相対（`./`・`../`・`.`・`..`）と `@/` の別名の import・export・require を拾う（空白なしの書き方も） */
function relativeImports(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const specs = [];
  for (const m of code.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*|import\s*)['"](\.{1,2}(?:\/[^'"]*)?|@\/[^'"]+)['"]/g)) specs.push(m[1]);
  return specs;
}

const modulesDir = join(ROOT, 'modules');
const files = [
  ...walk(join(ROOT, 'src')),
  ...(existsSync(modulesDir) ? readdirSync(modulesDir).flatMap((m) => walk(join(modulesDir, m, 'src'))) : []),
];

test('プラットフォーム別のファイルの相対 import が、どのプラットフォームでも自分自身に解決されない', () => {
  const platformFiles = files.filter((f) => PLATFORM_FILE.test(f));
  ok(platformFiles.length > 5, `プラットフォーム別のファイルを見つけた（${platformFiles.length}）`);
  const bad = [];
  for (const file of platformFiles) {
    const src = readFileSync(file, 'utf8');
    for (const spec of relativeImports(src)) {
      for (const platform of Object.keys(PLATFORMS)) {
        if (resolveFor(file, spec, platform) === file) bad.push(`${file.slice(ROOT.length + 1)} → '${spec}'（${platform}）`);
      }
    }
  }
  equal(bad.join('\n'), '');
});

test('PP-Q1：地図の代替表示は拡張子の無い共通のファイルで、iOS の地図はそれを使う', () => {
  const nativeFile = join(ROOT, 'src/components/proplus/map-canvas.native.tsx');
  const src = readFileSync(nativeFile, 'utf8');
  ok(relativeImports(src).includes('./map-canvas-fallback'));
  ok(!relativeImports(src).includes('./map-canvas'), '`./map-canvas` は iOS では自分自身');
  equal(resolveFor(nativeFile, './map-canvas', 'ios'), nativeFile, '検査の前提：`./map-canvas` は iOS で .native に解決される');
  equal(resolveFor(nativeFile, './map-canvas-fallback', 'ios'), join(ROOT, 'src/components/proplus/map-canvas-fallback.tsx'));
  // Web の画面（`@/components/proplus/map-canvas`）は代替表示を出す
  const web = resolveFor(join(ROOT, 'src/app/proplus/map.tsx'), '../../components/proplus/map-canvas', 'web');
  equal(web, join(ROOT, 'src/components/proplus/map-canvas.tsx'));
  ok(readFileSync(web, 'utf8').includes("export { MapCanvasFallback as MapCanvas } from './map-canvas-fallback';"));
});

test('検査そのものの確認：`@/` の別名・拡張子つき・空白なし・`.` の自己 import も拾える（Fable 監査 SF1・nit1）', () => {
  const web = join(ROOT, 'src/hooks/use-history.web.ts');
  ok(existsSync(web), '前提：use-history.web.ts がある');
  equal(resolveFor(web, '@/hooks/use-history', 'web'), web);
  equal(resolveFor(web, './use-history.web.ts', 'web'), web);
  ok(relativeImports("import{x}from'@/hooks/use-history';").includes('@/hooks/use-history'));
  ok(relativeImports("export * from './a';").includes('./a'));
  ok(relativeImports("import x from '.';").includes('.'));
});

test('検査そのものの確認：自分自身を import する .native ファイルを見つけられる', () => {
  const fake = join(ROOT, 'src/components/proplus/map-canvas.native.tsx');
  equal(resolveFor(fake, './map-canvas', 'ios'), fake);
  equal(resolveFor(fake, './map-canvas', 'android'), fake);
  equal(resolveFor(fake, './map-canvas', 'web'), join(ROOT, 'src/components/proplus/map-canvas.tsx'));
});
