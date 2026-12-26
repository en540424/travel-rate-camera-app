/**
 * W-09：静的な検査（INV-10・INV-01・T-FX-1・T-FX-2・合格の線 2・6）。設計書 §4-11（指摘14で狭めた）・§4-13。
 *
 * INV-10 は **TypeScript の構文木**で読む（部品は `fx-static-kit.test.mjs`。正規表現ではない）。規則は一覧で固定する：
 *   1. 通信の側（`fx-source*`）を値で取り込めるのは `fx-service` と `fx-source*` 同士だけ
 *   2. `fx-service` を値で取り込めるのは `hooks/use-fx`・`hooks/use-fx-deps` だけ。`use-fx-deps` を取り込めるのは `hooks/use-fx` だけ。
 *      `fx-storage`・`fx-trip-access` は `use-fx-deps` だけ（再 export も同じ。型だけの import は別に許す）
 *   3. `src/app`・`src/components` が `hooks/use-fx` から値で取れるのは `useFx` だけ（`runFxAndApply`・`createFxSinks` は取れない）。
 *      camera・live-text・utils は何も取らない
 *   4. `fetch`・`XMLHttpRequest`・`sendBeacon` を呼ぶのは固定した一覧のファイルだけ（為替は `fx-source-http`）
 *   5. 為替の部品・画面に、名前が文字列そのものでない動的 `import()`・`require()` が無い。`FX_RELAY_URL` を取るのは `fx-source-relay` だけ
 * 検査は、わざと違反を入れた合成のファイル群（検品の言い換え15件＋自分で足した形）にも当てて、見つけられることを確かめる（感度）。
 * 守れない範囲は `fx-static-kit.test.mjs` の頭に書いた。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as CORE from './fx-static-kit.test.mjs';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROOT = resolve(SRC, '..');
const posix = (p) => p.split(sep).join('/');

/* ───────────── 部品 ───────────── */

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === 'node_modules') continue;
      walk(full, out);
    } else out.push(full);
  }
  return out;
}

/** コメントを除く（文字列の中の `//` は残す。簡易の走査） */
export function stripComments(code) {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const n = code[i + 1];
    if (c === '/' && n === '/') {
      while (i < code.length && code[i] !== '\n') i += 1;
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i += 1;
      i += 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const q = c;
      out += c;
      i += 1;
      while (i < code.length && code[i] !== q) {
        if (code[i] === '\\') { out += code[i]; i += 1; }
        out += code[i];
        i += 1;
      }
      out += q;
      i += 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** import の名前の一覧（`import x from`・`import 'x'`・`export … from`・`import('x')`・`require('x')`） */
export function importSpecifiers(code) {
  const body = stripComments(code);
  const specs = [];
  for (const re of [
    /\bimport\s+(?:type\s+)?(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/g,
    /\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s*)?from\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]) {
    for (const m of body.matchAll(re)) specs.push(m[1]);
  }
  return [...new Set(specs)];
}

const EXT = ['.ts', '.tsx', '.native.ts', '.native.tsx', '.web.ts', '.web.tsx', '.mjs', '.js'];

/** 名前 → src からの相対の道（見つからなければ null。外部のパッケージも null） */
export function resolveSpec(spec, fromFile, files) {
  let base;
  if (spec.startsWith('@/')) base = join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(fromFile), spec);
  else return null;
  const set = files ?? null;
  const has = (p) => (set ? set.has(posix(p)) : existsSync(p) && statSync(p).isFile());
  if (has(base)) return posix(relative(SRC, base));
  for (const e of EXT) if (has(base + e)) return posix(relative(SRC, base + e));
  for (const e of EXT) if (has(join(base, 'index' + e))) return posix(relative(SRC, join(base, 'index' + e)));
  return null;
}

/** 全部の import を「解いた先」にして返す。{ file(src からの相対), targets: [src からの相対, …], raw: [名前, …] } */
export function importGraph(sources) {
  // sources: Map<src からの相対, 本文>
  const abs = new Set([...sources.keys()].map((k) => posix(join(SRC, k))));
  const g = [];
  for (const [file, code] of sources) {
    const raw = importSpecifiers(code);
    const targets = [];
    for (const spec of raw) {
      const t = resolveSpec(spec, join(SRC, file), abs);
      if (t) targets.push(t);
      else if (spec.startsWith('@/') || spec.startsWith('.')) targets.push(`?unresolved:${spec}`);
    }
    g.push({ file, targets, raw });
  }
  return g;
}

const isTest = (f) => /\.test\.(mjs|ts|tsx)$/.test(f);
const isSource = (f) => /\.(ts|tsx)$/.test(f) && !isTest(f);

function loadSources() {
  const map = new Map();
  for (const full of walk(SRC)) {
    const rel = posix(relative(SRC, full));
    if (/\.(ts|tsx|mjs|js|jsx|cjs)$/.test(rel)) map.set(rel, readFileSync(full, 'utf8'));
  }
  return map;
}

/* 規則 */
const isFxSource = (f) => /^lib\/fx\/fx-source[^/]*\.ts$/.test(f);
const isFxService = (f) => f === 'lib/fx/fx-service.ts';
const isFxStorage = (f) => /^lib\/fx\/fx-storage(\.web)?\.ts$/.test(f); // core（fx-storage-core）は純粋で可
const isScreenSide = (f) => /^app\/\(tabs\)\//.test(f) || /^components\/(camera|live-text)\//.test(f) || /^utils\//.test(f);

const SOURCES = loadSources();
const GRAPH = importGraph(SOURCES);

/* ───────────── INV-10：静的試験 1〜3（構文木・一覧で固定。部品は fx-static-kit.test.mjs） ───────────── */

test('INV-10 静的 1・2・3：実際のソースに違反が無い（取り込みの規則・動的 import・fetch の呼び手）', () => {
  deepEqual(CORE.analyze(SOURCES), []);
  // 対象のファイルが実在して、検査が空振りでない
  ok(GRAPH.some((g) => isFxSource(g.file)), 'fx-source* がある');
  ok(GRAPH.some((g) => isFxService(g.file)));
  ok(GRAPH.some((g) => /^hooks\/use-fx/.test(g.file)));
  ok(GRAPH.filter((g) => isScreenSide(g.file) && !isTest(g.file)).length > 20, '画面側のファイルを実際に走査した');
});

/** 実際のソース全体で、守られた物を値で取り込んでいるファイル（モジュールの鍵）の一覧を取る */
function actualImporters(target) {
  const files = new Set(SOURCES.keys());
  const out = new Set();
  for (const [file, code] of SOURCES) {
    if (!CORE.isSourceFile(file)) continue;
    for (const r of CORE.scanSource(file, code).refs) {
      if (r.typeOnly) continue;
      if (CORE.resolveSpec(r.spec, file, files) === target) out.add(CORE.moduleKey(file));
    }
  }
  return [...out].sort();
}

test('INV-10 静的 1：fx-source*（通信の側）を値で取り込むのは fx-service と fx-source* 同士だけ（実際の一覧）', () => {
  for (const target of ['lib/fx/fx-source', 'lib/fx/fx-source-http', 'lib/fx/fx-source-relay', 'lib/fx/fx-source-direct', 'lib/fx/fx-source-mock']) {
    for (const f of actualImporters(target)) ok(f === 'lib/fx/fx-service' || /^lib\/fx\/fx-source/.test(f), `${f} → ${target}`);
  }
  ok(actualImporters('lib/fx/fx-source').includes('lib/fx/fx-service'), 'fx-service は fx-source を取り込む（空振りでない）');
});

test('INV-10 静的 2：fx-service を値で取り込むのは hooks/use-fx と hooks/use-fx-deps だけ（実際の一覧。固定）', () => {
  deepEqual(actualImporters('lib/fx/fx-service'), ['hooks/use-fx', 'hooks/use-fx-deps']);
});

test('INV-10 静的 2b：hooks/use-fx-deps を取り込むのは hooks/use-fx と hooks/use-fx-actions（W-10a）だけ。fx-storage・fx-trip-access は use-fx-deps だけ（実際の一覧。固定）', () => {
  deepEqual(actualImporters('hooks/use-fx-deps'), ['hooks/use-fx', 'hooks/use-fx-actions']);
  deepEqual(actualImporters('lib/fx/fx-storage'), ['hooks/use-fx-deps']);
  deepEqual(actualImporters('db/queries/fx-trip-access'), ['hooks/use-fx-deps']);
});

test('INV-10 静的 3：画面（src/app・src/components）が hooks/use-fx から値で取るのは useFx だけ。camera・live-text・utils は何も取らない', () => {
  const files = new Set(SOURCES.keys());
  let importers = 0;
  for (const [file, code] of SOURCES) {
    if (!CORE.isSourceFile(file)) continue;
    for (const r of CORE.scanSource(file, code).refs) {
      if (r.typeOnly || CORE.resolveSpec(r.spec, file, files) !== 'hooks/use-fx') continue;
      importers += 1;
      ok(CORE.USE_FX_IMPORTERS(file), `${file} が use-fx を取り込む`);
      deepEqual(r.names.filter((n) => !CORE.USE_FX_NAMES.includes(n)), [], `${file}`);
    }
  }
  ok(importers >= 1,`use-fx の取り込みを実際に見つけた（${importers}）`);
});

test('INV-10 静的 4：fetch を呼ぶのは、固定した一覧のファイルだけ（為替は fx-source-http のみ）。一覧は実際の呼び手と一致する。XMLHttpRequest・WebSocket・EventSource・sendBeacon・グローバルの反射は src に 0 件（許す一覧は空）', () => {
  const actual = new Set();
  const other = [];
  for (const [file, code] of SOURCES) {
    if (!CORE.isSourceFile(file)) continue;
    for (const c of CORE.scanSource(file, code).comm) {
      if (c.group === 'other') other.push(`${file}:${c.line} ${c.what}`);
      else actual.add(CORE.moduleKey(file));
    }
  }
  deepEqual(other, []);
  equal(CORE.OTHER_COMM_FILES.size, 0, '許す一覧は空のまま');
  deepEqual([...actual].sort(), [...CORE.FETCH_FILES].sort());
  deepEqual([...CORE.FETCH_FILES].filter((f) => /^(lib\/fx|hooks|stores|db|config)\//.test(f)), ['lib/fx/fx-source-http']);
});

test('INV-10 静的 5：為替の部品・画面に、名前を文字列で書かない動的 import・require が無い。config/fx の URL を取り込むのは持ち主だけ', () => {
  for (const [file, code] of SOURCES) {
    if (!CORE.isSourceFile(file)) continue;
    const s = CORE.scanSource(file, code);
    deepEqual(s.nonLiteral, [], `${file}`);
    if (CORE.isFxFile(file)) {
      ok(!s.refs.some((r) => r.kind === 'dynamic' || r.kind === 'require'), `${file} が動的 import・require を使う`);
    }
  }
  deepEqual(actualConfigImporters('FX_RELAY_URL'), ['lib/fx/fx-source-relay']);
  deepEqual(actualConfigImporters('FRANKFURTER_RATES_URL'), ['lib/fx/fx-source-direct']);
});

function actualConfigImporters(name) {
  const files = new Set(SOURCES.keys());
  const out = new Set();
  for (const [file, code] of SOURCES) {
    if (!CORE.isSourceFile(file)) continue;
    for (const r of CORE.scanSource(file, code).refs) {
      if (r.typeOnly || CORE.resolveSpec(r.spec, file, files) !== 'config/fx') continue;
      if (r.names.includes(name) || r.names.includes('*')) out.add(CORE.moduleKey(file));
    }
  }
  return [...out].sort();
}

/** 感度の試験の土台：許される形の最小のファイル群 */
function evadeBase() {
  return new Map([
    ['lib/fx/fx-source.ts', 'export const a = 1;'],
    ['lib/fx/fx-source-http.ts', 'export async function fetchJson(f: typeof fetch) { return f("x"); }'],
    ['lib/fx/fx-source-relay.ts', "import { a } from './fx-source';\nimport { fetchJson } from './fx-source-http';\nimport { FX_RELAY_URL } from '../../config/fx';"],
    ['lib/fx/fx-service.ts', "import { a } from './fx-source';\nexport const runFxRefresh = 1;"],
    ['lib/fx/fx-storage.ts', 'export const s = 1;'],
    ['lib/fx/fx-storage-core.ts', 'export const c = 1;'],
    ['db/queries/fx-trip-access.ts', 'export const t = 1;'],
    ['config/fx.ts', "export const FX_RELAY_URL = '';"],
    ['hooks/use-fx.ts', "import { createFxServiceDeps } from '@/lib/fx/fx-service';\nimport { useFxDeps } from '@/hooks/use-fx-deps';\nexport const useFx = 1;"],
    ['hooks/use-fx-deps.ts', "import { createFxServiceDeps } from '@/lib/fx/fx-service';\nimport { s } from '@/lib/fx/fx-storage';\nimport { t } from '@/db/queries/fx-trip-access';\nexport function useFxDeps() { return createFxServiceDeps(); }"],
    ['hooks/use-fx-auto-refresh.ts', "import { useFx } from '@/hooks/use-fx';\nexport function FxAutoRefresh() { return useFx; }"],
    ['hooks/use-fx-actions.ts', "import { useFxDeps } from '@/hooks/use-fx-deps';\nimport { createFxActions } from '@/lib/fx/fx-actions-core';\nexport function useFxActions() { return createFxActions; }"],
    ['lib/fx/fx-actions-core.ts', 'export const createFxActions = 1;'],
    ['app/_layout.tsx', "import { FxAutoRefresh } from '@/hooks/use-fx-auto-refresh';"],
    ['app/(tabs)/index.tsx', "import { useFx } from '@/hooks/use-fx';"],
    ['app/(tabs)/fx-settings.tsx', "import { useFxActions } from '@/hooks/use-fx-actions';\nimport type { FxActions } from '@/hooks/use-fx-actions';\nexport const S = useFxActions;"],
    ['utils/format.ts', 'export const f = 1;'],
  ]);
}

test('INV-10 感度：許される形は通る', () => {
  deepEqual(CORE.analyze(evadeBase(), { fetchFiles: new Set(['lib/fx/fx-source-http']) }), []);
});

/** 検品で見つかった言い換え15件（x-evade.mjs）＋ 自分で足した形。どれも違反として見つかること */
const BT = '`';
const EVASIONS = [
  ['対照：画面が fx-service を直接 import', { 'app/(tabs)/evil.tsx': "import { runFxRefresh } from '@/lib/fx/fx-service';" }],
  ['対照：改行つきの import', { 'app/(tabs)/evil.tsx': "import\n{ a }\nfrom\n'@/lib/fx/fx-source';" }],
  ['対照：拡張子つき', { 'app/(tabs)/evil.tsx': "import { a } from '@/lib/fx/fx-service.ts';" }],
  ['対照：余分な ../', { 'app/(tabs)/evil.tsx': "import { a } from '@/lib/../lib/fx/fx-source-http';" }],
  ['対照：import x = require()', { 'utils/evil.ts': "import m = require('../lib/fx/fx-source-http');" }],
  ['①画面が use-fx-deps から deps を取り、deps.source.fetchLatest() を直接呼ぶ', { 'app/(tabs)/evil.tsx': "import { useFxDeps } from '@/hooks/use-fx-deps';\nexport function E() { const d = useFxDeps(); void d.source.fetchLatest(new AbortController().signal); return null; }" }],
  ['②動的 import を逆引用符の文字列で書く', { 'app/(tabs)/evil.tsx': `const m = await import(${BT}@/lib/fx/fx-service${BT});` }],
  ['③require を逆引用符の文字列で書く', { 'utils/evil.ts': `const m = require(${BT}../lib/fx/fx-source-http${BT});` }],
  ['④動的 import の名前を連結で作る', { 'app/(tabs)/evil.tsx': "const m = await import('@/lib/fx/' + 'fx-source-http');" }],
  ['④b 置換つきの逆引用符', { 'app/(tabs)/evil.tsx': 'const n = "service"; const m = await import(`@/lib/fx/fx-${n}`);' }],
  ['⑤lib/fx の別名のファイルが fx-service を再 export し、画面がそれを import', { 'lib/fx/fx-anything.ts': "export * from './fx-service';", 'app/(tabs)/evil.tsx': "import { runFxRefresh } from '@/lib/fx/fx-anything';" }],
  ['⑥fx-service が fx-source-http を再 export → 別名 → 画面', { 'lib/fx/fx-service.ts': "export * from './fx-source-http';", 'lib/fx/fx-anything.ts': "export * from './fx-service';", 'app/(tabs)/evil.tsx': "import { fetchJson } from '@/lib/fx/fx-anything';" }],
  ['⑦hooks/use-fx-bridge.ts が runFxRefresh・createFxServiceDeps を再 export し、画面がそれを import', { 'hooks/use-fx-bridge.ts': "export { runFxRefresh, createFxServiceDeps } from '@/lib/fx/fx-service';", 'app/(tabs)/evil.tsx': "import { runFxRefresh } from '@/hooks/use-fx-bridge';" }],
  ['⑧c hooks が fx の消す口を import', { 'hooks/use-other.ts': "import { createDeviceFxErasers } from '@/lib/fx/fx-storage-erase';" }],
  ['⑧d 消す口のファイルが別の為替の核を取り込めない場所から core を値で取り込む', { 'lib/fx/fx-erase-more.ts': "import { FX_KV_KEYS } from '@/lib/fx/fx-storage-core';" }],
  ['⑧a components/ui が fx-storage を import', { 'components/ui/evil.tsx': "import { s } from '@/lib/fx/fx-storage';" }],
  ['⑧b (tabs) の外の画面が fx-storage を import', { 'app/trip-create.tsx': "import { s } from '@/lib/fx/fx-storage';" }],
  ['⑧c stores が fx-trip-access を import', { 'stores/evil.ts': "import { t } from '@/db/queries/fx-trip-access';" }],
  ['⑨画面が config の URL で fetch を直接呼ぶ', { 'app/(tabs)/evil.tsx': "import { FX_RELAY_URL } from '@/config/fx';\nexport const go = () => fetch(FX_RELAY_URL);" }],
  ['⑨b 画面が globalThis.fetch を値として取る', { 'app/(tabs)/evil.tsx': 'export const f = globalThis.fetch;' }],
  ['⑨c 画面が XMLHttpRequest を使う', { 'app/(tabs)/evil.tsx': 'export const x = new XMLHttpRequest();' }],
  ['⑩fx-source-open を足して fetchJson を出し、hooks/use-fx-x が取り込む', { 'lib/fx/fx-source-open.ts': "export * from './fx-source-http';", 'hooks/use-fx-x.ts': "import { fetchJson } from '@/lib/fx/fx-source-open';" }],
  ['⑪画面が use-fx から runFxAndApply・createFxSinks を取る', { 'app/(tabs)/evil.tsx': "import { runFxAndApply } from '@/hooks/use-fx';" }],
  ['⑫camera が use-fx を取り込む', { 'components/camera/evil.tsx': "import { useFx } from '@/hooks/use-fx';" }],
  ['⑬config/fx を名前空間で取り込み FX_RELAY_URL を読む', { 'components/ui/evil.tsx': "import * as C from '@/config/fx';\nexport const u = C.FX_RELAY_URL;" }],
  ['⑭config/fx の URL を別ファイルが再 export', { 'utils/evil.ts': "export { FX_RELAY_URL } from '@/config/fx';" }],
  ['⑮import equals で fx-storage を取る', { 'components/ui/evil.tsx': "import s = require('../../lib/fx/fx-storage');" }],
  ['⑯export type でない再 export（型つきの指定の混ぜ物）', { 'utils/evil.ts': "export { type A, s } from '@/lib/fx/fx-storage';" }],
  /* 確認の検品（b243dc5）：言い換え・追加の形 */
  ['⑰const g = globalThis; const f = g.fetch', { 'utils/evil.ts': 'const g = globalThis;\nexport const f = g.fetch;' }],
  ['⑰b 別名の別名（const h = g）で fetch', { 'utils/evil.ts': 'const g = globalThis;\nconst h = g;\nexport const f = h.fetch;' }],
  ['⑰c 別名を as で包む', { 'utils/evil.ts': 'const g = globalThis as unknown as { fetch: typeof fetch };\nexport const f = g.fetch;' }],
  ['⑱Reflect.get(globalThis, "fetch")', { 'utils/evil.ts': "export const f = Reflect.get(globalThis, 'fetch');" }],
  ['⑱b Reflect.get(window, name)', { 'utils/evil.ts': 'export const f = (name: string) => Reflect.get(window, name);' }],
  ['⑲globalThis["fetch"]', { 'utils/evil.ts': "export const f = globalThis['fetch'];" }],
  ['⑲b globalThis[計算した名前]', { 'utils/evil.ts': "export const f = globalThis['fe' + 'tch'];" }],
  ['⑲c window[変数]', { 'utils/evil.ts': 'export const f = (k: string) => window[k];' }],
  ['⑳const r = require; r(…)', { 'utils/evil.ts': "const r = require;\nexport const m = r('../lib/fx/fx-source-http');" }],
  ['⑳b require を引数で渡す', { 'utils/evil.ts': 'export const f = (load: unknown) => load;\nexport const m = f(require);' }],
  ['㉑パス：@/assets/../../src/config/fx（src の外へ出て src/ で戻る）', { 'components/ui/evil.tsx': "import { FX_RELAY_URL } from '@/assets/../../src/config/fx';\nexport const u = FX_RELAY_URL;" }],
  ['㉑b パス：@/../src/lib/fx/fx-service', { 'app/(tabs)/evil.tsx': "import { runFxRefresh } from '@/../src/lib/fx/fx-service';" }],
  ['㉑c 相対：../../../src/lib/fx/fx-service', { 'app/(tabs)/evil.tsx': "import { runFxRefresh } from '../../../src/lib/fx/fx-service';" }],
  ['㉒大文字小文字だけ違うパス（@/lib/FX/Fx-Service）', { 'app/(tabs)/evil.tsx': "import { runFxRefresh } from '@/lib/FX/Fx-Service';" }],
  ['㉒b 大文字小文字だけ違う config（@/Config/FX）', { 'components/ui/evil.tsx': "import { FX_RELAY_URL } from '@/Config/FX';\nexport const u = FX_RELAY_URL;" }],
  ['㉓new WebSocket', { 'utils/evil.ts': "export const w = new WebSocket('wss://example.invalid');" }],
  ['㉓b new globalThis.WebSocket', { 'utils/evil.ts': "export const w = new globalThis.WebSocket('wss://example.invalid');" }],
  ['㉓c new EventSource', { 'utils/evil.ts': "export const w = new EventSource('https://example.invalid');" }],
  ['㉓d 別名経由の new g.EventSource', { 'utils/evil.ts': "const g = window;\nexport const w = new g.EventSource('https://example.invalid');" }],
  ['㉔navigator.sendBeacon（為替の部品の中でも）', { 'lib/fx/fx-beacon.ts': "export const b = () => navigator.sendBeacon('https://example.invalid', 'x');" }],
  ['㉔b new XMLHttpRequest（fetch の一覧にあるファイルでも、一覧が別）', { 'lib/fx/fx-source-http.ts': 'export const x = new XMLHttpRequest();' }],
  ['㉕hooks/use-fx.native.ts（プラットフォーム別の use-fx）', { 'hooks/use-fx.native.ts': 'export const useFx = 1;' }],
  ['㉕b hooks/use-fx.web.tsx', { 'hooks/use-fx.web.tsx': 'export const useFx = 1;' }],
  ['㉕c hooks/use-fx-auto-refresh.native.ts', { 'hooks/use-fx-auto-refresh.native.ts': 'export const a = 1;' }],
  ['㉕d hooks/use-fx-deps.web.ts（許すのは .native.ts だけ）', { 'hooks/use-fx-deps.web.ts': 'export const a = 1;' }],
  ['㉖画面が fx-storage-core を値で取り込む', { 'app/(tabs)/evil.tsx': "import { createFxStorage } from '@/lib/fx/fx-storage-core';" }],
  ['㉖b components が fx-storage-core を型で取り込む（画面は型でも取り込まない）', { 'components/ui/evil.tsx': "import type { FxStorage } from '@/lib/fx/fx-storage-core';" }],
  ['㉖c 画面が fx-service を型で取り込む', { 'app/(tabs)/evil.tsx': "import type { FxServiceDeps } from '@/lib/fx/fx-service';" }],
  ['㉖d 画面が use-fx-deps を型で取り込む', { 'app/(tabs)/evil.tsx': "import type { FxDeps } from '@/hooks/use-fx-deps';" }],
  ['㉖e hooks が fx-storage-core を値で取り込む', { 'hooks/use-other.ts': "import { createFxStorage } from '@/lib/fx/fx-storage-core';" }],
  ['㉘ 画面でないファイル（utils）が use-fx-actions を値で取り込む（W-10a）', { 'utils/evil.ts': "import { useFxActions } from '@/hooks/use-fx-actions';" }],
  ['㉘b 画面が use-fx-actions から useFxActions 以外（createFxActions）を取り込む', { 'app/(tabs)/evil.tsx': "import { useFxActions, createFxActions } from '@/hooks/use-fx-actions';" }],
  ['㉘c 画面が fx-actions-core（核）を型で取り込む', { 'components/ui/evil.tsx': "import type { FxActionsDeps } from '@/lib/fx/fx-actions-core';" }],
  ['㉘d camera の部品が use-fx-actions を取り込む', { 'components/camera/evil.tsx': "import { useFxActions } from '@/hooks/use-fx-actions';" }],
  ['㉘e hooks（use-fx-actions 以外）が use-fx-deps を取り込む', { 'hooks/use-evil.ts': "import { useFxDeps } from '@/hooks/use-fx-deps';" }],
  ['㉗.js のファイルが fx-service を取り込む', { 'utils/evil.js': "import { runFxRefresh } from '../lib/fx/fx-service';" }],
  ['㉗b .jsx のファイルが fetch を使う', { 'utils/evil.jsx': "export const go = () => fetch('https://example.invalid');" }],
  ['㉗c .cjs のファイルが require で fx-service を読む', { 'utils/evil.cjs': "module.exports = require('../lib/fx/fx-service');" }],
];

test(`INV-10 感度：検品の言い換え15件＋自分で足した形（${EVASIONS.length}件）はすべて違反として見つかる`, () => {
  for (const [name, files] of EVASIONS) {
    const map = evadeBase();
    for (const [f, code] of Object.entries(files)) map.set(f, code);
    const v = CORE.analyze(map, { fetchFiles: new Set(['lib/fx/fx-source-http']) });
    ok(v.length > 0, `抜ける：${name}`);
    // 違反は、足したファイルのどれかに結びついている（土台の違反ではない）
    ok(v.some((x) => Object.keys(files).some((f) => x.includes(f))), `${name}：${JSON.stringify(v)}`);
  }
});

test('INV-10 感度：誤検出しない（コメント・型だけの import・fetch を引数で受けるだけ・fx-source-http の fetch）', () => {
  const ok1 = evadeBase();
  ok1.set('utils/z.ts', "// import { a } from '@/lib/fx/fx-source';\n/* import '@/lib/fx/fx-service' */\nexport const z = 1;");
  ok1.set('hooks/use-trips.ts', "import type { T } from '@/lib/fx/fx-service';\nimport { type U } from '@/lib/fx/fx-storage';\nexport type { T };");
  ok1.set('app/(tabs)/types.tsx', "import type { FxRunResult } from '@/lib/fx/fx-run-types';\nimport type { FxSnapshot } from '@/lib/fx/fx-snapshot-core';");
  ok1.set('utils/alias.ts', 'const g = globalThis as { navigator?: unknown };\nexport const n = g.navigator;');
  ok1.set('hooks/use-fx-deps.native.ts', 'export const nativeDeps = 1;');
  ok1.set('lib/fx/fx-STORAGE-core-note.ts', 'export const note = 1;');
  ok1.set('utils/inj.ts', 'export function f(deps: { fetch: typeof fetch }) { return deps; }');
  deepEqual(CORE.analyze(ok1, { fetchFiles: new Set(['lib/fx/fx-source-http']) }), []);
  // 解けない名前（綴りの違い）で素通りしない
  const u = evadeBase();
  u.set('app/(tabs)/x.tsx', "import { a } from '@/lib/fx/fx-service-typo';");
  equal(CORE.analyze(u, { fetchFiles: new Set(['lib/fx/fx-source-http']) }).length, 1);
});


/* ───────────── 置き場のキーの文字列は fx-storage-core の外に出ない（W-10a・W-10a2 小-10） ─────────────
 *
 * 画面・hooks・store が `fx_settings_v1`・`fx_snapshot_v1`・`fx_state_v1`（Web は `travelrate:` つき）を kv に直接書けない事を、**構文木で値を求めて**見る
 * （文字の検索ではない）。キー名は、**求めた文字列の値の中**に `fx_(settings|snapshot|state)_v<数字>` の形で現れたら違反とする。
 *
 * - 見つける（静的にたどれる形）：文字列・テンプレートの文字そのもの（`_` などのエスケープは解いた値で）・`+` の連結・テンプレートの差し込み（同じファイルの
 *   `const` の文字列を解く）・`[…].join(区切り)`・`.concat(…)`・`.toLowerCase()`・`.toUpperCase()`・`.trim()`・`String.fromCharCode(数)`・
 *   `.ts`・`.tsx`・`.js`・`.jsx`・`.mjs`・`.cjs` のどれでも。**`lib/fx` の中も、`fx-storage-core.ts` 以外は対象**（`lib/fx` に足した新しいファイルが画面から取り込まれても、鍵の文字列を持てない）
 * - 誤検出しない：コメント・変数名・識別子（`const fx_state = 1`）・キーの形でない文字列（`'fx_settings_opened'`・`'see fx_snapshot docs'`）・テストのファイル
 * - 小-20（W-10a3）：キーの形は**完全一致**（`^(名前:)?fx_(settings|snapshot|state)_v<数字>$`）。数の連結・数の const・`let`・`var`・代入・`+=`（ソースの上から順に更新）・三項・`||`・`??`・オブジェクトの値（const のリテラルの `o.a`・`o['a']`）・
 *   オブジェクトのキー（識別子・計算した名前）・`.mts`・`.cts` も見つける。型の位置（型の別名・インターフェース・リテラル型）の文字列は数えない
 * - **守れない範囲**（静的にたどれない形。検査は通る）：`+=` の更新はソースの上から順（関数が呼ばれる順ではない）・ループの中で組む文字列・分割代入（`const { a } = o`）・スプレッド・オブジェクトの `const` に後から足した値・
 *   `let` を関数の中から書き換える形・`Reflect`・`Object.entries` で取り出した値の連結／関数の引数・props・環境変数・ネットワーク・ファイルから来る文字列／`eval`・`new Function`／
 *   配列の添字・`replace`・`slice`・`repeat`・`split` などで組み立てる文字列／別のファイルの `const` を import して連結する形／`atob` などの符号化
 *   （これらは、コードレビューで見る。置き場の入口は `fx-storage-core` の `createFxStorage` の 1 か所で、`fx-storage*.ts` が `KvIo` を渡す）
 */

/**
 * 置き場のキーの形（W-10a3・小-20：**完全一致**にした）。`fx_(settings|snapshot|state)_v<数字>` だけの文字列（Web は `travelrate:` のような `名前:` つきも）。
 * W-10a2 までは「値の中に形が現れたら」違反としたので、`'fx_state_v2_notice'`・`'fx_settings_v2_opened'`（分析のイベント名）・
 * `fx_settings_v1` を含む説明の文が誤検出になった。キーそのものは、置き場の入口へ渡す文字列で、前後に何も付かない
 */
const STORAGE_KEY_PATTERN = /^(?:[a-z0-9_-]+:)?fx_(?:settings|snapshot|state)_v\d+$/i;
/** 鍵の定義を持ってよい唯一のファイル */
const STORAGE_KEY_OWNER = 'lib/fx/fx-storage-core.ts';
const isKeyScanned = (f) => /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(f) && !isTest(f) && f !== STORAGE_KEY_OWNER;

const tsMod = (await import('typescript')).default;

function scriptKindOf(file) {
  if (/\.tsx$/.test(file)) return tsMod.ScriptKind.TSX;
  if (/\.jsx$/.test(file)) return tsMod.ScriptKind.JSX;
  if (/\.(js|mjs|cjs)$/.test(file)) return tsMod.ScriptKind.JS;
  return tsMod.ScriptKind.TS;
}

const MAX_VALUES = 64;
/** 候補の集合の直積（`f` で値を作る）。多すぎる時は null（たどらない） */
function product(lists, f) {
  let acc = [[]];
  for (const l of lists) {
    const next = [];
    for (const prefix of acc) for (const v of l) next.push([...prefix, v]);
    if (next.length > MAX_VALUES) return null;
    acc = next;
  }
  const out = [];
  for (const combo of acc) {
    const v = f(combo);
    if (v === undefined) return null;
    out.push(v);
  }
  return out;
}

/**
 * そのファイルで、静的にたどれる文字列（と数）の**取りうる値の集合**（求められない時は null）。
 * 小-20（W-10a3）で足した形：数（`'fx_settings_v' + 1`・`${1}`・数の const）・`let`・`var`・代入（`=`・`+=`。**ソースの上から順に**更新する）・
 * 三項（`c ? a : b` は両方）・`||`・`??`（両方）・オブジェクトの const の値（`o.a`・`o['a']`）
 */
function createStringEvaluator(sf) {
  const consts = new Map(); // 名前 → 初期化の式（同じ名前が 2 つ以上あれば null＝たどらない）
  const objects = new Map(); // const の名前 → オブジェクトリテラル
  const env = new Map(); // let・var・代入：ソースの上から順に更新する、今の値の集合（求められない時は null）
  const collect = (node) => {
    if (tsMod.isVariableDeclaration(node) && tsMod.isIdentifier(node.name) && node.initializer !== undefined
      && (node.parent.flags & tsMod.NodeFlags.Const) !== 0) {
      consts.set(node.name.text, consts.has(node.name.text) ? null : node.initializer);
      const init = unwrap(node.initializer);
      if (tsMod.isObjectLiteralExpression(init)) objects.set(node.name.text, init);
    }
    tsMod.forEachChild(node, collect);
  };
  const unwrap = (n) => {
    let x = n;
    while (tsMod.isParenthesizedExpression(x) || tsMod.isAsExpression(x) || tsMod.isNonNullExpression(x) || tsMod.isTypeAssertionExpression(x) || tsMod.isSatisfiesExpression?.(x)) x = x.expression;
    return x;
  };
  const propKey = (name, depth) => {
    if (tsMod.isIdentifier(name) || tsMod.isStringLiteral(name) || tsMod.isNoSubstitutionTemplateLiteral(name)) return [name.text];
    if (tsMod.isNumericLiteral(name)) return [name.text];
    if (tsMod.isComputedPropertyName(name)) {
      const v = ev(name.expression, depth + 1);
      return v === null ? null : v.map(String);
    }
    return null;
  };
  const ev = (node, depth = 0) => {
    if (depth > 20) return null;
    if (tsMod.isStringLiteral(node) || tsMod.isNoSubstitutionTemplateLiteral(node)) return [node.text];
    if (tsMod.isNumericLiteral(node)) return [Number(node.text)];
    if (tsMod.isParenthesizedExpression(node) || tsMod.isAsExpression(node) || tsMod.isNonNullExpression(node) || tsMod.isTypeAssertionExpression(node) || tsMod.isSatisfiesExpression?.(node)) {
      return ev(node.expression, depth + 1);
    }
    if (tsMod.isTemplateExpression(node)) {
      const parts = node.templateSpans.map((s) => ev(s.expression, depth + 1));
      if (parts.some((p) => p === null)) return null;
      return product(parts, (vals) => node.head.text + vals.map((v, i) => String(v) + node.templateSpans[i].literal.text).join(''));
    }
    if (tsMod.isConditionalExpression(node)) {
      const x = ev(node.whenTrue, depth + 1);
      const y = ev(node.whenFalse, depth + 1);
      return x === null || y === null ? null : [...x, ...y];
    }
    if (tsMod.isBinaryExpression(node)) {
      const k = node.operatorToken.kind;
      if (k === tsMod.SyntaxKind.PlusToken) {
        const l = ev(node.left, depth + 1);
        const r = ev(node.right, depth + 1);
        if (l === null || r === null) return null;
        return product([l, r], ([x, y]) => (typeof x === 'number' && typeof y === 'number' ? x + y : String(x) + String(y)));
      }
      if (k === tsMod.SyntaxKind.BarBarToken || k === tsMod.SyntaxKind.QuestionQuestionToken) {
        // 左が求められない（引数など）時は、右（既定値）だけを候補にする：`(x || 'fx_') + 'state_v1'` を見つける
        const l = ev(node.left, depth + 1);
        const r = ev(node.right, depth + 1);
        return r === null ? null : l === null ? r : [...l, ...r];
      }
      if (k === tsMod.SyntaxKind.AmpersandAmpersandToken) return ev(node.right, depth + 1);
      return null;
    }
    if (tsMod.isIdentifier(node)) {
      if (env.has(node.text)) return env.get(node.text);
      const init = consts.get(node.text);
      return init === undefined || init === null ? null : ev(init, depth + 1);
    }
    if (tsMod.isPropertyAccessExpression(node) || tsMod.isElementAccessExpression(node)) {
      const base = unwrap(node.expression);
      if (!tsMod.isIdentifier(base)) return null;
      const obj = objects.get(base.text);
      if (obj === undefined) return null;
      const keys = tsMod.isPropertyAccessExpression(node) ? [node.name.text] : (() => { const v = ev(node.argumentExpression, depth + 1); return v === null ? null : v.map(String); })();
      if (keys === null) return null;
      const out = [];
      for (const key of keys) {
        let found = null;
        for (const prop of obj.properties) {
          if (tsMod.isPropertyAssignment(prop)) {
            const names = propKey(prop.name, depth);
            if (names !== null && names.includes(key)) found = ev(prop.initializer, depth + 1);
          } else if (tsMod.isShorthandPropertyAssignment(prop) && prop.name.text === key) found = ev(prop.name, depth + 1);
        }
        if (found === null) return null;
        out.push(...found);
      }
      return out;
    }
    if (tsMod.isCallExpression(node)) {
      const callee = node.expression;
      if (tsMod.isIdentifier(callee) && callee.text === 'String' && node.arguments.length === 1) {
        const a = ev(node.arguments[0], depth + 1);
        return a === null ? null : a.map(String);
      }
      if (tsMod.isPropertyAccessExpression(callee)) {
        const method = callee.name.text;
        if (tsMod.isIdentifier(callee.expression) && callee.expression.text === 'String' && method === 'fromCharCode') {
          const args = node.arguments.map((a) => ev(a, depth + 1));
          if (args.some((a) => a === null)) return null;
          return product(args, (codes) => (codes.every((c) => typeof c === 'number') ? String.fromCharCode(...codes) : undefined));
        }
        if (method === 'join') {
          const arr = evArray(callee.expression, depth + 1);
          if (arr === null) return null;
          const seps = node.arguments.length === 0 ? [','] : ev(node.arguments[0], depth + 1);
          if (seps === null) return null;
          return product([...arr, seps], (vals) => vals.slice(0, -1).map(String).join(String(vals[vals.length - 1])));
        }
        if (method === 'toString' && node.arguments.length === 0) {
          const base = ev(callee.expression, depth + 1);
          return base === null ? null : base.map(String);
        }
        if (method === 'toLowerCase' || method === 'toUpperCase' || method === 'trim') {
          const base = ev(callee.expression, depth + 1);
          return base === null ? null : base.map((v) => String(v)[method]());
        }
        if (method === 'concat') {
          const base = ev(callee.expression, depth + 1);
          if (base === null) return null;
          const args = node.arguments.map((a) => ev(a, depth + 1));
          if (args.some((a) => a === null)) return null;
          return product([base, ...args], (vals) => vals.map(String).join(''));
        }
      }
    }
    return null;
  };
  /** 配列：要素ごとの取りうる値の集合の並び（求められない時は null） */
  const evArray = (node, depth) => {
    if (depth > 20) return null;
    const x = unwrap(node);
    if (tsMod.isIdentifier(x)) {
      const init = consts.get(x.text);
      return init === undefined || init === null ? null : evArray(init, depth + 1);
    }
    if (!tsMod.isArrayLiteralExpression(x)) return null;
    const out = [];
    for (const el of x.elements) {
      const v = ev(el, depth + 1);
      if (v === null) return null;
      out.push(v);
    }
    return out;
  };
  return { ev, collect, env };
}

/** 型の位置（型の注釈・型の別名・リテラル型）の中か。型は実行時に鍵を作らないので数えない（小-20：`type K = 'fx_settings_v1'` は誤検出） */
function inTypePosition(node) {
  for (let n = node.parent; n !== undefined; n = n.parent) {
    if (tsMod.isTypeNode(n) || tsMod.isTypeAliasDeclaration(n) || tsMod.isInterfaceDeclaration(n)) return true;
    if (tsMod.isStatement(n) || tsMod.isFunctionLike(n)) return false;
  }
  return false;
}

/** 連結（`+`・テンプレート）の部品か。部品の文字列そのものがキーの形でも、全体が求められて別の文字列になるなら、全体で見る（`'fx_settings_v' + 1 + '_opened'` の途中は鍵でない） */
function partOfEvaluableWhole(node, ev, compound) {
  let n = node;
  let p = n.parent;
  while (p !== undefined && (tsMod.isParenthesizedExpression(p) || tsMod.isAsExpression(p))) { n = p; p = p.parent; }
  if (p === undefined) return false;
  if (tsMod.isBinaryExpression(p) && p.operatorToken.kind === tsMod.SyntaxKind.PlusToken) return ev(p) !== null;
  if (tsMod.isBinaryExpression(p) && p.operatorToken.kind === tsMod.SyntaxKind.PlusEqualsToken) return compound.has(p);
  if (tsMod.isTemplateSpan(p)) return ev(p.parent) !== null;
  if (tsMod.isTemplateExpression(p)) return ev(p) !== null;
  return false;
}

/** ファイルの中で、静的にたどれる値のうち、置き場のキーの形そのものになる物（無ければ空） */
export function storageKeyHits(file, code) {
  const sf = tsMod.createSourceFile(file, code, tsMod.ScriptTarget.ES2022, true, scriptKindOf(file));
  const { ev, collect, env } = createStringEvaluator(sf);
  collect(sf);
  const hits = [];
  const compound = new Set(); // 全体の値が求められた `+=`
  const check = (values) => {
    if (values === null) return;
    for (const v of values) if (typeof v === 'string' && STORAGE_KEY_PATTERN.test(v)) hits.push(v);
  };
  const visit = (node) => {
    if (tsMod.isStringLiteral(node) || tsMod.isNoSubstitutionTemplateLiteral(node)) {
      if (!inTypePosition(node) && !partOfEvaluableWhole(node, ev, compound)) check(ev(node));
    } else if (tsMod.isTemplateExpression(node) || tsMod.isConditionalExpression(node) || tsMod.isCallExpression(node) || tsMod.isElementAccessExpression(node) || tsMod.isPropertyAccessExpression(node)) {
      if (!inTypePosition(node)) check(ev(node));
    } else if (tsMod.isBinaryExpression(node)) {
      const k = node.operatorToken.kind;
      if (k === tsMod.SyntaxKind.PlusToken) {
        if (!partOfEvaluableWhole(node, ev, compound)) check(ev(node));
      } else if (k === tsMod.SyntaxKind.BarBarToken || k === tsMod.SyntaxKind.QuestionQuestionToken) check(ev(node));
      else if (k === tsMod.SyntaxKind.PlusEqualsToken && tsMod.isIdentifier(node.left)) {
        const l = ev(node.left);
        const r = ev(node.right);
        const v = l === null || r === null ? null : product([l, r], ([x, y]) => (typeof x === 'number' && typeof y === 'number' ? x + y : String(x) + String(y)));
        if (v !== null) compound.add(node);
        check(v);
        env.set(node.left.text, v);
      } else if (k === tsMod.SyntaxKind.EqualsToken && tsMod.isIdentifier(node.left)) {
        env.set(node.left.text, ev(node.right));
      }
    } else if (tsMod.isVariableDeclaration(node) && tsMod.isIdentifier(node.name) && node.initializer !== undefined && (node.parent.flags & tsMod.NodeFlags.Const) === 0) {
      env.set(node.name.text, ev(node.initializer));
    } else if (tsMod.isPropertyAssignment(node) || tsMod.isShorthandPropertyAssignment(node) || tsMod.isMethodDeclaration(node)) {
      // オブジェクトのキー（`{ fx_settings_v1: 1 }`・`{ ['fx_' + 'state_v1']: 1 }`）：`Object.keys` などで文字列になる
      if (tsMod.isObjectLiteralExpression(node.parent) && node.name !== undefined) {
        if (tsMod.isIdentifier(node.name)) check([node.name.text]);
        else if (tsMod.isComputedPropertyName(node.name)) check(ev(node.name.expression));
      }
    }
    tsMod.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** 鍵の定義を持たないはずのソース（テストと `fx-storage-core.ts` を除く全部）で、置き場のキーを文字列で持つファイル */
function storageKeyLeaks(sources) {
  const out = [];
  for (const [file, code] of sources) {
    if (!isKeyScanned(file)) continue;
    if (storageKeyHits(file, code).length > 0) out.push(file);
  }
  return out;
}

test('置き場のキー（fx_settings_v1・fx_snapshot_v1・fx_state_v1）の文字列は、fx-storage-core の外のコードに無い（画面・hooks・store・lib/fx の他のファイルが kv を直接読み書きしない）', () => {
  deepEqual(storageKeyLeaks(SOURCES), []);
  ok(SOURCES.size > 100, '全ソースを見た');
  // 本物の持ち主は見つかる（検査が空振りでない）
  ok(storageKeyHits(STORAGE_KEY_OWNER, SOURCES.get(STORAGE_KEY_OWNER)).length >= 3);
});

test('置き場のキーの検査の感度（小-10）：連結・join・テンプレートの差し込み・エスケープ・.js/.mjs・大文字+toLowerCase・lib/fx の新しいファイル・Web の接頭辞つき、をすべて見つける', () => {
  const BT = '`';
  const cases = [
    ['K01 そのまま', 'app/(tabs)/evil.tsx', "import kv from 'expo-sqlite/kv-store';\nkv.setItem('fx_settings_v1', '{}');"],
    ['K02 連結（fx_ の後ろで切る）', 'app/(tabs)/evil.tsx', "kv.setItem('fx_' + 'settings_v1', '{}');"],
    ['K03 join', 'app/(tabs)/evil.tsx', "kv.setItem(['fx', 'settings', 'v1'].join('_'), '{}');"],
    ['K04 テンプレートの差し込み（const）', 'hooks/use-evil.ts', `const part = 'settings';\nexport const K = ${BT}fx_\${part}_v1${BT};`],
    ['K05 エスケープ', 'stores/evil.ts', "export const K = 'fx\\u005fsettings_v1';"],
    ['K06 .js のファイル', 'utils/evil.js', "export const K = 'fx_settings_v1';"],
    ['K07 .mjs のファイル', 'utils/evil.mjs', "export const K = 'fx_state_v1';"],
    ['K08 文字列の中の // の後ろ', 'app/(tabs)/evil.tsx', "const u = 'https://example.invalid'; kv.setItem('fx_settings_v1', '{}');"],
    ['K09 大文字と toLowerCase', 'hooks/use-evil.ts', "export const K = 'FX_SETTINGS_V1'.toLowerCase();"],
    ['K10 lib/fx の新しいファイル', 'lib/fx/fx-anything.ts', "export const wipe = (kv) => kv.setItem('fx_settings_v1', '{}');"],
    ['K11 Web の接頭辞つき', 'app/(tabs)/evil.tsx', "localStorage.setItem('travelrate:fx_settings_v1', '{}');"],
    ['K12 Web：接頭辞と連結', 'app/(tabs)/evil.tsx', "localStorage.setItem('travelrate:fx' + '_settings_v1', '{}');"],
    ['K13 const の連結を重ねる', 'components/evil.tsx', "const a = 'fx_'; const b = a + 'snapshot'; export const K = b + '_v1';"],
    ['K14 配列の const の join', 'hooks/use-evil2.ts', "const parts = ['fx', 'state', 'v1'];\nexport const K = parts.join('_');"],
    ['K15 concat', 'stores/evil2.ts', "export const K = 'fx_'.concat('state', '_v1');"],
    ['K16 String.fromCharCode', 'stores/evil3.ts', "export const K = 'fx' + String.fromCharCode(95) + 'settings_v1';"],
    // 小-20（W-10a3）：検品者が見つけた安い抜け道
    ['N01 数との連結', 'hooks/n01.ts', "export const K = 'fx_settings_v' + 1;"],
    ['N02 テンプレートの中の数', 'hooks/n02.ts', `export const K = ${BT}fx_settings_v\${1}${BT};`],
    ['N03 数の const', 'hooks/n03.ts', "const v = 1;\nexport const K = 'fx_snapshot_v' + v;"],
    ['N04 数の const をテンプレートへ', 'hooks/n04.ts', `const v = 1;\nexport const K = ${BT}fx_state_v\${v}${BT};`],
    ['N05 let', 'hooks/n05.ts', "let a = 'fx_';\nlet b = a + 'settings_v1';\nexport const K = b;"],
    ['N06 let への +=', 'hooks/n06.ts', "let k = 'fx_';\nk += 'settings_v1';\nexport const K = k;"],
    ['N07 += を重ねる', 'hooks/n07.ts', "let k = 'fx_';\nk += 'state_';\nk += 'v1';\nexport const K = k;"],
    ['N08 代入（=）で値を入れてから連結', 'hooks/n08.ts', "let k = '';\nk = 'fx_';\nexport const K = k + 'state_v1';"],
    ['N09 var', 'hooks/n09.js', "var p = 'fx_';\nvar q = p + 'snapshot_v1';\nexport { q };"],
    ['N10 オブジェクトの値の連結', 'hooks/n10.ts', "const o = { a: 'fx_', b: 'settings_v1' };\nexport const K = o.a + o.b;"],
    ['N11 オブジェクトの値（[]）', 'hooks/n11.ts', "const o = { a: 'fx_', b: 'settings_v1' };\nexport const K = o['a'] + o['b'];"],
    ['N12 オブジェクトのキー（識別子）', 'hooks/n12.ts', 'export const KEYS = Object.keys({ fx_settings_v1: 1 });'],
    ['N13 オブジェクトのキー（計算した名前）', 'hooks/n13.ts', "export const O = { ['fx_' + 'state_v1']: 1 };"],
    ['N14 三項', 'hooks/n14.ts', "export const f = (c: boolean) => (c ? 'fx_settings_' : 'fx_state_') + 'v1';"],
    ['N15 三項の中に鍵', 'hooks/n15.ts', "export const f = (c: boolean) => (c ? 'fx_settings_v1' : 'x');"],
    ['N16 || の連結', 'hooks/n16.ts', "export const f = (x?: string) => (x || 'fx_') + 'state_v1';"],
    ['N17 ?? の連結', 'hooks/n17.ts', "export const f = (x?: string) => (x ?? 'fx_settings_') + 'v1';"],
    ['N18 .mts', 'utils/n18.mts', "export const K = 'fx_settings_v1';"],
    ['N19 .cts', 'utils/n19.cts', "export const K = 'fx_snapshot_v1';"],
    ['N20 数の連結（足し算）', 'hooks/n20.ts', "export const K = 'fx_state_v' + (0 + 1);"],
    ['N21 join に数', 'hooks/n21.ts', "export const K = ['fx', 'settings', 'v' + 1].join('_');"],
    ['N22 concat に数', 'hooks/n22.ts', "export const K = 'fx_settings_v'.concat(String(1)) + '';"],
  ];
  for (const [name, file, code] of cases) {
    const m = new Map([[file, code]]);
    deepEqual(storageKeyLeaks(m), [file], `見つかる：${name}`);
  }
  // 全部を 1 つの Map に入れても、足した分だけ見つかる
  const all = new Map(SOURCES);
  for (const [, file, code] of cases) all.set(file, code);
  deepEqual(storageKeyLeaks(all).sort(), [...new Set(cases.map((c) => c[1]))].sort());
});

test('置き場のキーの検査：誤検出しない（コメント・変数名・キーの形でない文字列・テストのファイル・持ち主のファイル）', () => {
  const oks = [
    ['L01 キーの形でない名前（分析のイベント名）', 'utils/analytics.ts', "export const EVENT = 'fx_settings_opened';"],
    ['L02 変数名 fx_state', 'components/ui/ok.tsx', 'const fx_state = 1; export default fx_state;'],
    ['L03 コメントの中', 'app/(tabs)/ok.tsx', '// fx_settings_v1 は触れない\n/* fx_snapshot_v1 */\nexport const ok = 1;'],
    ['L04 文字列の中の説明の文', 'app/(tabs)/ok.tsx', "export const help = 'see fx_snapshot docs';"],
    ['L05 テストのファイル', 'lib/fx/some.test.mjs', "export const K = 'fx_settings_v1';"],
    ['L06 持ち主のファイル', 'lib/fx/fx-storage-core.ts', "export const K = 'fx_settings_v1';"],
    ['L07 たどれない形（関数の引数）は、守れない範囲として通る', 'utils/ok2.ts', "export const f = (part: string) => 'fx_' + part + '_v1';"],
    // 小-20（W-10a3）：検品者が見つけた誤検出 4 つ（完全一致にして直した）
    ['L08 キーの形の後ろに続く名前（分析のイベント名 fx_state_v2_notice）', 'utils/ok3.ts', "export const EVENT = 'fx_state_v2_notice';"],
    ['L09 キーを含む説明の文', 'app/(tabs)/ok4.tsx', "export const help = 'この値は fx_settings_v1 に保存されます（説明の文）';"],
    ['L10 キーの形の後ろに続く名前（fx_settings_v2_opened）', 'utils/ok5.ts', "export const EVENT = 'fx_settings_v2_opened';"],
    ['L11 型のリテラル', 'utils/ok6.ts', "export type KeyName = 'fx_settings_v1' | 'fx_state_v1';\nexport const f = (k: 'fx_snapshot_v1') => k;"],
    ['L12 型の別名・インターフェースの中', 'utils/ok7.ts', "export interface Names { name: 'fx_settings_v1' }\nexport type T = { k: 'fx_state_v1' };"],
    ['L13 数の const を使った、キーの形でない名前', 'utils/ok8.ts', "const v = 1;\nexport const E = 'fx_settings_v' + v + '_opened';"],
    ['L14 キーを含む文を let で組む', 'utils/ok9.ts', "let s = 'keys: ';\ns += 'fx_settings_v1';\nexport const T = s;"],
  ];
  for (const [name, file, code] of oks) deepEqual(storageKeyLeaks(new Map([[file, code]])), [], `誤検出しない：${name}`);
});

/* ───────────── INV-01・T-FX-1・T-FX-2 ───────────── */

const WRITE_SQL = /(UPDATE|INSERT\s+(?:OR\s+\w+\s+)?INTO|DELETE\s+FROM)\s+conversion_history/i;

test('T-FX-2（静的）：lib/fx/**・hooks/use-fx*・stores/fx-store・db/queries/trip-auto-rate・fx-trip-access は db/queries/history を import せず、conversion_history を書く SQL を含まない', () => {
  const targets = GRAPH.filter((g) => !isTest(g.file) && (/^lib\/fx\//.test(g.file) || /^hooks\/use-fx/.test(g.file) || g.file === 'stores/fx-store.ts' || g.file === 'db/queries/trip-auto-rate.ts' || g.file === 'db/queries/fx-trip-access.ts'));
  ok(targets.length >= 20, `対象 ${targets.length}`);
  for (const g of targets) {
    ok(!g.targets.some((t) => /^db\/queries\/history/.test(t)), `${g.file} が history を import`);
    ok(!g.raw.some((r) => /db\/queries\/history|use-history|use-all-history/.test(r)), `${g.file} が history 系を import（${g.raw}）`);
    const body = stripComments(SOURCES.get(g.file));
    ok(!WRITE_SQL.test(body), `${g.file} が conversion_history を書く SQL を含む`);
  }
});

test('T-FX-1（静的）：src の全 .ts・.tsx で、UPDATE conversion_history の SQL に rate_used・rate_source・rate_date・rate_provider・rate_fetched_at が現れない（fx 関係は conversion_history を書かない）', () => {
  let found = 0;
  for (const [file, code] of SOURCES) {
    if (!isSource(file)) continue;
    const body = stripComments(code);
    for (const m of body.matchAll(/UPDATE\s+conversion_history[\s\S]*?(?:`|'|")/gi)) {
      found += 1;
      ok(!/rate_used|rate_source|rate_date|rate_provider|rate_fetched_at/.test(m[0]), `${file}: ${m[0]}`);
    }
  }
  ok(found >= 5, `history.ts の UPDATE を実際に見つけた（${found}）`);
});

test('T-FX-1 感度：検査の正規表現は、rate_used を SET する UPDATE を見つける', () => {
  const bad = 'await db.runAsync(`UPDATE conversion_history SET rate_used = ? WHERE id = ?`, [1, 2]);';
  const m = [...stripComments(bad).matchAll(/UPDATE\s+conversion_history[\s\S]*?(?:`|'|")/gi)];
  ok(m.length === 1 && /rate_used/.test(m[0][0]));
  ok(WRITE_SQL.test('INSERT INTO conversion_history (a) VALUES (1)'));
  ok(WRITE_SQL.test('delete from conversion_history'));
  ok(!WRITE_SQL.test('SELECT * FROM conversion_history'));
});

/* ───────────── そのほかの構造 ───────────── */

test('_layout.tsx に足したのは import 1 行と <FxAutoRefresh /> 1 行だけ（要素は1つ・DbProvider の中・ProPlusBoot の直後）', () => {
  const code = SOURCES.get('app/_layout.tsx');
  equal((code.match(/FxAutoRefresh/g) ?? []).length, 2);
  equal((code.match(/<FxAutoRefresh \/>/g) ?? []).length, 1);
  equal((code.match(/import \{ FxAutoRefresh \} from '@\/hooks\/use-fx-auto-refresh';/g) ?? []).length, 1);
  const lines = code.split(/\r?\n/);
  const i = lines.findIndex((l) => l.includes('<FxAutoRefresh />'));
  ok(lines[i - 1].includes('<ProPlusBoot />'));
  ok(lines.slice(0, i).some((l) => l.includes('<DbProvider>')) && lines.slice(i).some((l) => l.includes('</DbProvider>')));
});

test('use-resolved-trip-rate（条件①）：hook の中で fx-store・staleConfirmed を読まない。第2引数で受ける', () => {
  const body = stripComments(SOURCES.get('hooks/use-resolved-trip-rate.ts'));
  ok(!/fx-store|useFxStore|useStaleConfirmed/.test(body));
  ok(/staleConfirmed:\s*boolean\s*=\s*false/.test(body), '第2引数（既定 false）');
});

test('取得を背景で動かす部品を入れていない：package.json の依存・Info の背景モードに background-fetch 系が無い。FX_RELAY_URL は空', () => {
  const pkg = readFileSync(join(ROOT, 'package.json'), 'utf8');
  // 通知の部品（expo-notifications・H-X04）は端末の中の予約だけなので在ってよい。背景で取得を動かす部品は断る
  ok(!/background-fetch|background-task|task-manager|background-actions|background-geolocation/.test(pkg));
  for (const file of ['app.json', 'app.config.js']) ok(!/UIBackgroundModes|enableBackgroundRemoteNotifications/.test(readFileSync(join(ROOT, file), 'utf8')), file);
  const cfg = readFileSync(join(SRC, 'config', 'fx.ts'), 'utf8');
  ok(/export const FX_RELAY_URL = '';/.test(cfg), '中継の URL は空のまま（Human が決める）');
  for (const [file, code] of SOURCES) {
    if (!isSource(file)) continue;
    ok(!/registerTaskAsync|BackgroundFetch|BackgroundTask/.test(stripComments(code)), file);
  }
});

test('fx-store・fx-run-types は通信の側を import しない。use-fx・use-fx-auto-refresh は DB・fetch を直接触らない', () => {
  for (const f of ['stores/fx-store.ts', 'lib/fx/fx-run-types.ts']) {
    const g = GRAPH.find((x) => x.file === f);
    ok(g, f);
    for (const t of g.targets) ok(!isFxSource(t) && !isFxService(t) && !isFxStorage(t), `${f} → ${t}`);
  }
  for (const f of ['hooks/use-fx.ts', 'hooks/use-fx-auto-refresh.ts']) {
    const body = stripComments(SOURCES.get(f));
    ok(!/\bfetch\s*\(/.test(body), `${f} が fetch を呼ぶ`);
    ok(!/runAsync|getAllAsync|getFirstAsync|execAsync/.test(body), `${f} が DB を直接触る`);
  }
});

test('fx-source* は fx-storage・db・stores・fx-service を取り込まない', () => {
  for (const g of GRAPH.filter((x) => isFxSource(x.file) && !isTest(x.file))) {
    for (const t of g.targets) ok(!/fx-storage|db\/|stores\//.test(t) && !/^lib\/fx\/fx-service/.test(t), `${g.file} → ${t}`);
  }
});

test('Secret・URL の値をコードに書かない：中継の URL・鍵の形の文字列が fx のソースに無い', () => {
  for (const [file, code] of SOURCES) {
    if (!isSource(file) || !(/^lib\/fx\//.test(file) || /^hooks\/use-fx/.test(file) || file === 'stores/fx-store.ts')) continue;
    const body = stripComments(code);
    ok(!/https?:\/\/(?!api\.frankfurter\.dev)[\w.-]+/.test(body.replace(/'https:\/\/'/g, '')) || /frankfurter|example\.invalid/.test(body), file);
    ok(!/(api[_-]?key|secret|bearer|authorization)\s*[:=]/i.test(body), `${file} に鍵らしい値`);
  }
});

test('条件③：fallbackRateForResolved を外さない（換算タブ・Web のホームの予備は、手動の旅行だけ予備を使う）', () => {
  for (const f of ['app/(tabs)/converter.tsx', 'app/(tabs)/index.web.tsx']) {
    const body = stripComments(SOURCES.get(f));
    ok(/fallbackRateForResolved\(/.test(body), `${f} が fallbackRateForResolved を呼ぶ`);
    ok(/import \{ fallbackRateForResolved \} from '@\/lib\/fx\/trip-rate-core';/.test(body), `${f} の import`);
  }
});
