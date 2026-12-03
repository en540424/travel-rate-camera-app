/**
 * 試験の道具（W-07・2回目の検品の後の確認）：`use-history.ts` の**本物のソースの全文**を TypeScript で JS にして、
 * 偽の React（描画ごとに hook の並びで値を引き継ぐ）と偽の `expo-sqlite`・`use-purchases`・`trip-store` で、そのまま動かす。
 * 式を試験の中に写さない（hook の中の取り違え・同じ名前の隠し・印の作り方を、実行の結果の違いとして見つけるため）。
 * アプリは起動しない・React を描画しない（hook の関数を描画の代わりに呼ぶだけ）。
 *
 * 置き場が `src` の外（`tools/test-helpers`）なのは、`src` の動的 import を数える W-09 の静的な試験（`fx-static-w09.test.mjs`）に、この道具の `import(変数)` を数えさせないため。
 * 使い方：`const h = await loadUseHistory({ db, isPro, activeTrip })` → `h.render()` が hook の戻り値（`addEntry` ほか）を返す。
 * `render()` を続けて呼ぶと「再描画」になり、`useRef` は同じ物を返し、`useState` は設定された値を返す（実機の React と同じ引き継ぎ）。
 * `source` を渡すと、別の版のソース（`git show` で得た旧版）を同じ道具で動かせる。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import ts from 'typescript';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const HOOK_PATH = join(SRC, 'hooks', 'use-history.ts');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

function resolveModule(spec, fromFile) {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : join(dirname(fromFile), spec);
  for (const ext of ['.ts', '.tsx', '.mjs', '/index.ts']) if (existsSync(base + ext)) return base + ext;
  throw new Error(`cannot resolve ${spec}`);
}

/** import 文（JS にした後の形）を、`await __imp(spec)` の分割代入へ置き換える */
function rewriteImports(js) {
  return js
    .replace(/import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?/g, (_m, names, spec) => {
      const list = names.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\s+as\s+/, ': '));
      return `const { ${list.join(', ')} } = await __imp(${JSON.stringify(spec)});`;
    })
    .replace(/export\s+function\s+useHistory/, 'function useHistory');
}

export async function loadUseHistory({ db, isPro = false, activeTrip = null, source = null } = {}) {
  const text = source ?? readFileSync(HOOK_PATH, 'utf8');
  const js = ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const ctx = { db, isPro, activeTrip, storeSets: [], setterCalls: 0, onSetter: null };
  // 偽の React：描画の中の呼ぶ順（slot）で値を引き継ぐ
  const slots = [];
  let cursor = 0;
  const react = {
    useState(init) {
      const k = cursor++;
      if (!(k in slots)) slots[k] = { value: typeof init === 'function' ? init() : init };
      const s = slots[k];
      return [
        s.value,
        (next) => {
          s.value = typeof next === 'function' ? next(s.value) : next;
          ctx.setterCalls += 1;
          ctx.onSetter?.(ctx.setterCalls);
        },
      ];
    },
    useRef(init) {
      const k = cursor++;
      if (!(k in slots)) slots[k] = { ref: { current: init } };
      return slots[k].ref;
    },
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  const useTripStore = Object.assign((selector) => selector({ activeTrip: ctx.activeTrip }), {
    getState: () => ({ setActiveTrip: (trip) => ctx.storeSets.push(trip) }),
  });
  const stubs = {
    react,
    'expo-sqlite': { useSQLiteContext: () => ctx.db },
    '@/hooks/use-purchases': { useIsPro: () => ctx.isPro },
    '@/stores/trip-store': { useTripStore },
  };
  const imp = async (spec) => stubs[spec] ?? import(pathToFileURL(resolveModule(spec, HOOK_PATH)).href);
  const hook = await new AsyncFunction('__imp', `${rewriteImports(js)}\nreturn useHistory;`)(imp);
  return {
    ctx,
    slots,
    /** 描画の代わりに hook を1回呼ぶ（続けて呼ぶと再描画） */
    render() {
      cursor = 0;
      return hook();
    },
    /** 保存の印（`useRef(false)` の物）。描画の前は無い */
    get refs() {
      return slots.filter((s) => s && 'ref' in s).map((s) => s.ref);
    },
    /** 状態（描画の中の `useState` の値。history・totalCount・budgetTotals の順） */
    get states() {
      return slots.filter((s) => s && 'value' in s).map((s) => s.value);
    },
  };
}
