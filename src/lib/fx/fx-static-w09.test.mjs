/**
 * W-09：静的な検査（INV-10・INV-01・T-FX-1・T-FX-2・合格の線 2・6）。設計書 §4-11（指摘14で狭めた）・§4-13。
 *
 *   1. `lib/fx/fx-source*` を import してよいのは `lib/fx/fx-service.ts`（と `fx-source*` 同士・テスト）だけ
 *   2. `lib/fx/fx-service` を import してよいのは `hooks/use-fx*.ts`（と `fx-service` の型を再び出す `lib/fx` の中・テスト）だけ
 *   3. `src/app/(tabs)/*`・`src/components/camera/*`・`src/components/live-text/*`・`src/utils/*` は
 *      `lib/fx/` の通信の側（`fx-source*`・`fx-service`・`fx-storage`）を import しない（純粋な core は可）
 *
 * 判定はコメントを除いた本文の `import … from`・`export … from`・`import()`・`require()` の名前を取り出し、`@/`・相対を実際のファイルに解く。
 * 検査の関数は、わざと違反を入れた合成のファイル群にも当てて、違反を見つけられることを確かめる（感度）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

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
    if (/\.(ts|tsx|mjs)$/.test(rel)) map.set(rel, readFileSync(full, 'utf8'));
  }
  return map;
}

/* 規則 */
const isFxSource = (f) => /^lib\/fx\/fx-source[^/]*\.ts$/.test(f);
const isFxService = (f) => f === 'lib/fx/fx-service.ts';
const isFxStorage = (f) => /^lib\/fx\/fx-storage(\.web)?\.ts$/.test(f); // core（fx-storage-core）は純粋で可
const isScreenSide = (f) => /^app\/\(tabs\)\//.test(f) || /^components\/(camera|live-text)\//.test(f) || /^utils\//.test(f);

export function violations(graph) {
  const v = [];
  for (const { file, targets } of graph) {
    if (isTest(file)) continue;
    for (const t of targets) {
      if (isFxSource(t) && !isFxService(file) && !isFxSource(file)) v.push(`規則1：${file} が ${t} を import`);
      if (isFxService(t) && !/^hooks\/use-fx[^/]*\.(native\.)?ts$/.test(file) && !/^lib\/fx\//.test(file)) v.push(`規則2：${file} が ${t} を import`);
      if (isScreenSide(file) && (isFxSource(t) || isFxService(t) || isFxStorage(t))) v.push(`規則3：${file} が ${t} を import`);
      if (t.startsWith('?unresolved:') && /fx-(source|service|storage)/.test(t)) v.push(`解けない：${file} が ${t}`);
    }
  }
  return v;
}

const SOURCES = loadSources();
const GRAPH = importGraph(SOURCES);

/* ───────────── INV-10：静的試験 1〜3 ───────────── */

test('INV-10 静的 1・2・3：実際のソースに違反が無い（解けない import も無い）', () => {
  deepEqual(violations(GRAPH), []);
  // 対象のファイルが実在して、検査が空振りでない
  ok(GRAPH.some((g) => isFxSource(g.file)), 'fx-source* がある');
  ok(GRAPH.some((g) => isFxService(g.file)));
  ok(GRAPH.some((g) => /^hooks\/use-fx/.test(g.file)));
  ok(GRAPH.filter((g) => isScreenSide(g.file) && !isTest(g.file)).length > 20, '画面側のファイルを実際に走査した');
});

test('INV-10 静的 1：fx-source* を import しているのは fx-service.ts と fx-source* だけ（実際の一覧）', () => {
  const importers = GRAPH.filter((g) => !isTest(g.file) && g.targets.some(isFxSource)).map((g) => g.file).sort();
  deepEqual(importers.filter((f) => !isFxSource(f)), ['lib/fx/fx-service.ts']);
});

test('INV-10 静的 2：fx-service を import しているのは hooks/use-fx*.ts だけ（lib/fx の中の型の再利用は除く）', () => {
  const importers = GRAPH.filter((g) => !isTest(g.file) && g.targets.some(isFxService)).map((g) => g.file).sort();
  ok(importers.length >= 3);
  for (const f of importers) ok(/^hooks\/use-fx[^/]*\.ts$/.test(f) || /^hooks\/use-fx[^/]*\.native\.ts$/.test(f), f);
});

test('INV-10 静的 3：画面側（(tabs)・camera・live-text・utils）は fx-source*・fx-service・fx-storage を import しない（core は可）', () => {
  const bad = GRAPH.filter((g) => isScreenSide(g.file) && !isTest(g.file)).flatMap((g) => g.targets.filter((t) => isFxSource(t) || isFxService(t) || isFxStorage(t)).map((t) => `${g.file} → ${t}`));
  deepEqual(bad, []);
});

test('INV-10 感度：違反を入れた合成のファイル群で、規則 1・2・3 とすり抜けの書き方をすべて見つける', () => {
  const base = new Map([
    ['lib/fx/fx-source.ts', 'export const a = 1;'],
    ['lib/fx/fx-source-relay.ts', "import { a } from './fx-source';"],
    ['lib/fx/fx-service.ts', "import { a } from './fx-source';"],
    ['lib/fx/fx-storage.ts', 'export const s = 1;'],
    ['lib/fx/fx-storage-core.ts', 'export const c = 1;'],
    ['hooks/use-fx.ts', "import { x } from '@/lib/fx/fx-service';"],
    ['app/(tabs)/index.tsx', "import { c } from '@/lib/fx/fx-storage-core';"],
    ['utils/format.ts', 'export const f = 1;'],
  ]);
  deepEqual(violations(importGraph(base)), [], '許される形は通る');
  const cases = [
    ['hooks/use-fx-extra.ts', "import { a } from '@/lib/fx/fx-source';", '規則1'],
    ['stores/fx-store.ts', "import('@/lib/fx/fx-source-relay');", '規則1'],
    ['components/x.tsx', "export * from '../lib/fx/fx-source';", '規則1'],
    ['utils/y.ts', "const m = require('../lib/fx/fx-source');", '規則1'],
    ['app/trip-create.tsx', "import { runFxRefresh } from '@/lib/fx/fx-service';", '規則2'],
    ['hooks/use-trips.ts', "import type { T } from '@/lib/fx/fx-service';", '規則2'],
    ['app/(tabs)/converter.tsx', "import { s } from '@/lib/fx/fx-storage';", '規則3'],
    ['components/camera/cam.tsx', "import { s } from '../../lib/fx/fx-storage';", '規則3'],
    ['components/live-text/lt.tsx', "import '@/lib/fx/fx-service';", '規則3'],
    ['utils/money.ts', "export { s } from '@/lib/fx/fx-storage';", '規則3'],
  ];
  for (const [file, code, rule] of cases) {
    const map = new Map(base);
    map.set(file, code);
    const v = violations(importGraph(map));
    ok(v.some((x) => x.startsWith(rule) && x.includes(file)), `${file}（${code}）が ${rule} で見つかる：${JSON.stringify(v)}`);
  }
  // コメントの中の import は拾わない（誤検出しない）
  const c = new Map(base);
  c.set('utils/z.ts', "// import { a } from '@/lib/fx/fx-source';\n/* import '@/lib/fx/fx-service' */\nexport const z = 1;");
  deepEqual(violations(importGraph(c)), []);
  // 解けない名前（綴りの違い）で素通りしない
  const u = new Map(base);
  u.set('app/(tabs)/x.tsx', "import { a } from '@/lib/fx/fx-service-typo';");
  equal(violations(importGraph(u)).length, 1, '綴りの違いで解けない fx の名前は、見逃さず違反にする');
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
  ok(!/background-fetch|background-task|task-manager|expo-notifications/.test(pkg));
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

test('fx-source* だけが fetch を呼ぶ：lib/fx の中で fetch( を書くのは fx-source-http だけ。fx-source* は fx-storage・db を import しない', () => {
  for (const [file, code] of SOURCES) {
    if (!isSource(file)) continue;
    const body = stripComments(code);
    const calls = /(^|[^.\w])fetch\s*\(/.test(body) || /globalThis\.fetch|\bfetchImpl\s*\(/.test(body);
    if (/^lib\/fx\//.test(file) && calls) ok(file === 'lib/fx/fx-source-http.ts', `${file} が fetch を呼ぶ`);
  }
  for (const g of GRAPH.filter((x) => isFxSource(x.file))) {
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
