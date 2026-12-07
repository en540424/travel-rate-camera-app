/**
 * 試験の道具（H-X25 5-B・B6）：hook の**本物のソースの全文**を TypeScript で JS にして、偽の React（描画ごとに hook の並びで値を引き継ぐ・
 * `useEffect` は描画の後に、依存が変わった時だけ動かす）と偽の `expo-sqlite`・購入・レートの hook で、そのまま動かす（`hook-slice-w07.mjs` と同じ考え方で、`use-history.ts` 専用でない形）。
 * 式を試験の中に写さない。アプリは起動しない・React を描画しない（hook の関数を描画の代わりに呼ぶだけ）。
 *
 * 置き場が `src` の外（`tools/test-helpers`）なのは、`src` の動的 import を数える静的な試験に、この道具の `import(変数)` を数えさせないため。
 * 使い方：`const h = await loadTripRecordAddSlice({ db, isPro, now })` → `h.render(rawTripId)` が hook の戻り値、`h.mod` が hook ファイルの export（`submitAddRecord` ほか）。
 * `await h.settle()` は、効果が始めた非同期の読み込みが終わるのを待つ（その後に `render()` を呼ぶと、読み込んだ旅行が見える）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import ts from 'typescript';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const HOOK_PATH = join(SRC, 'hooks', 'use-trip-record-add.ts');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

function resolveModule(spec, fromFile) {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : join(dirname(fromFile), spec);
  for (const ext of ['.ts', '.tsx', '.mjs', '/index.ts']) if (existsSync(base + ext)) return base + ext;
  throw new Error(`cannot resolve ${spec}`);
}

/** import 文（JS にした後の形）を `await __imp(spec)` の分割代入へ、`export` を外して名前を集める */
function rewrite(js) {
  const names = [];
  const body = js
    .replace(/import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?/g, (_m, list, spec) => {
      const parts = list.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\s+as\s+/, ': '));
      return `const { ${parts.join(', ')} } = await __imp(${JSON.stringify(spec)});`;
    })
    .replace(/^export\s+(async\s+function|function|const)\s+([A-Za-z0-9_]+)/gm, (_m, kind, name) => {
      names.push(name);
      return `${kind} ${name}`;
    });
  return `${body}\nreturn { ${names.join(', ')} };`;
}

export async function loadTripRecordAddSlice({ db, isPro = true, now = new Date(), source = null, stubOverrides = {} } = {}) {
  const text = source ?? readFileSync(HOOK_PATH, 'utf8');
  const js = ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const ctx = { db, isPro, now, setterCalls: 0, effectRuns: 0 };
  const slots = [];
  const pendingEffects = [];
  let cursor = 0;
  const sameDeps = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(init) {
      const k = cursor++;
      if (!(k in slots)) slots[k] = { value: typeof init === 'function' ? init() : init };
      const s = slots[k];
      return [s.value, (next) => { s.value = typeof next === 'function' ? next(s.value) : next; ctx.setterCalls += 1; }];
    },
    useRef(init) {
      const k = cursor++;
      if (!(k in slots)) slots[k] = { ref: { current: init } };
      return slots[k].ref;
    },
    useCallback: (fn) => fn,
    useMemo(fn, deps) {
      const k = cursor++;
      if (!(k in slots) || !sameDeps(slots[k].deps, deps)) slots[k] = { memo: fn(), deps };
      return slots[k].memo;
    },
    useEffect(fn, deps) {
      const k = cursor++;
      if (!(k in slots)) slots[k] = { effect: true, deps: undefined, cleanup: undefined };
      const s = slots[k];
      if (s.deps !== undefined && sameDeps(s.deps, deps)) return;
      pendingEffects.push(() => {
        if (typeof s.cleanup === 'function') s.cleanup();
        s.deps = deps;
        ctx.effectRuns += 1;
        s.cleanup = fn();
      });
    },
  };
  const stubs = {
    react,
    'expo-sqlite': { useSQLiteContext: () => ctx.db },
    '@/hooks/use-purchases': { useIsPro: () => ctx.isPro },
    // 本物の `useResolvedTripRate` は React Native の AppState を使う。ここでは、旅行の行から `resolveTripRate` を1回呼ぶだけ（時計は進めない）
    '@/hooks/use-resolved-trip-rate': {
      useResolvedTripRate: (trip) => (trip == null ? null : slotResolve(trip, ctx)),
    },
    ...stubOverrides,
  };
  let resolveTripRate = null;
  function slotResolve(trip, c) {
    return resolveTripRate(trip, c.now, false);
  }
  const trc = await import(pathToFileURL(join(SRC, 'lib', 'fx', 'trip-rate-core.ts')).href);
  resolveTripRate = trc.resolveTripRate;
  const imp = async (spec) => stubs[spec] ?? import(pathToFileURL(resolveModule(spec, HOOK_PATH)).href);
  const mod = await new AsyncFunction('__imp', rewrite(js))(imp);
  const hook = mod.useTripRecordAdd;
  return {
    ctx,
    slots,
    mod,
    /** 描画の代わりに hook を1回呼ぶ（続けて呼ぶと再描画）。描画の後に、依存が変わった効果を動かす */
    render(rawTripId) {
      cursor = 0;
      const out = hook(rawTripId);
      for (const run of pendingEffects.splice(0)) run();
      return out;
    },
    /** 効果が始めた非同期の読み込みの終わりを待つ */
    async settle() {
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    },
    /** 画面を閉じる（効果の後始末を動かす） */
    unmount() {
      for (const s of slots) if (s && s.effect && typeof s.cleanup === 'function') s.cleanup();
    },
  };
}
