/**
 * 試験の道具（W-10b）：画面（`trip-edit.tsx`・`rate-setup.tsx`）と hook（`use-fx-trip-screen.ts`）の**本物のソース**を TypeScript から CommonJS にして、
 * 偽の React（useState・useEffect・useRef・useCallback・useMemo。effect の後始末も動かす）・偽の部品（文字列の印）・偽の `expo-router`・偽の `Alert` と結んで動かす。
 * 式を試験の中に写さない（画面の中の取り違えを、描画の結果・呼び出しの記録の違いとして見つけるため）。アプリは起動しない・React を描画しない・通信しない。
 *
 * 置き場が `src` の外（`tools/test-helpers`）なのは、`src` の動的 import・require を数える W-09 の静的な試験に、この道具の `new Function` を数えさせないため。
 *
 * 使い方：`const env = await makeEnv(scenario)` → `const s = await loadScreen(text, env, kind)` → `s.render()`／`s.flush()`／`s.snapshot()`。
 * `text` に `git show <旧い版>:src/app/trip-edit.tsx` を渡せば、旧い版を同じ道具で動かせる（旧い版は `@/hooks/use-fx-trip-screen` を取り込まない）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SRC = join(ROOT, 'src');

/** 本物のモジュール（TS）を読む。解決は `ts-resolve-hook.mjs` が登録済みの前提 */
export const real = (rel) => import(pathToFileURL(join(SRC, rel)).href);

/* ───────────── 最小の実行系 ───────────── */

export function makeRuntime() {
  const slots = [];
  let idx = 0;
  let pending = [];
  let dirty = false;
  let component = null;
  let out;
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]));
  const R = {
    useState(init) {
      const i = idx++;
      if (!slots[i]) slots[i] = { v: typeof init === 'function' ? init() : init };
      const s = slots[i];
      // 本物の React と同じく、書き込みの関数は描画をまたいで同じ物（依存の配列に入れても、effect がやり直されない）
      s.set ??= (u) => {
        const nv = typeof u === 'function' ? u(s.v) : u;
        if (!Object.is(nv, s.v)) { s.v = nv; dirty = true; }
      };
      return [s.v, s.set];
    },
    useRef(init) {
      const i = idx++;
      if (!slots[i]) slots[i] = { ref: { current: init } };
      return slots[i].ref;
    },
    useEffect(fn, deps) {
      const i = idx++;
      const prev = slots[i];
      if (!prev) {
        slots[i] = { deps, cleanup: undefined, effect: true };
        pending.push(() => { slots[i].cleanup = fn(); });
      } else if (deps === undefined || changed(prev.deps, deps)) {
        prev.deps = deps;
        pending.push(() => { prev.cleanup?.(); prev.cleanup = fn(); });
      }
    },
    useMemo(fn, deps) {
      const i = idx++;
      const prev = slots[i];
      if (!prev || changed(prev.deps, deps)) slots[i] = { deps, v: fn() };
      return slots[i].v;
    },
    useCallback(fn, deps) {
      return R.useMemo(() => fn, deps);
    },
  };
  const render = (props) => {
    idx = 0;
    dirty = false;
    out = component(props);
    const run = pending;
    pending = [];
    for (const f of run) f();
    return out;
  };
  return {
    R,
    setComponent: (c) => { component = c; },
    render,
    get dirty() { return dirty; },
    /** 外の store が変わった（zustand の購読の代わり）：次の settle で描き直す */
    touch() { dirty = true; },
    get out() { return out; },
    unmount() { for (const s of slots) if (s?.effect) s.cleanup?.(); },
  };
}

/* ───────────── 偽の部品（木） ───────────── */

const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) });
const Fragment = Symbol('Fragment');

/** 木を、利用者に見える物（文字・押せる物・入力欄）の列にする。style は含める（見た目の違いも見る） */
export function flatten(node, out = [], path = '') {
  if (node === null || node === undefined || node === false || node === true) return out;
  if (typeof node === 'string' || typeof node === 'number') { out.push({ t: 'text', v: String(node) }); return out; }
  if (Array.isArray(node)) { node.forEach((n, i) => flatten(n, out, `${path}[${i}]`)); return out; }
  const { type, props, children } = node;
  const name = typeof type === 'string' ? type : type === Fragment ? 'Fragment' : (type?.displayName ?? 'Component');
  const style = typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
  const interesting = ['Pressable', 'TextInput', 'ThemedText', 'TripLimitSheet', 'CurrencyFlagImage', 'NumberInputError', 'SettingRow', 'Switch'];
  if (interesting.includes(name)) {
    const entry = { t: name, style: JSON.stringify(style ?? null) };
    if (name === 'Pressable') { entry.disabled = props.disabled === true; entry.role = props.accessibilityRole ?? null; entry.hasPress = typeof props.onPress === 'function'; }
    if (name === 'TextInput') { entry.value = props.value ?? ''; entry.placeholder = props.placeholder ?? ''; entry.keyboardType = props.keyboardType ?? null; }
    if (name === 'TripLimitSheet') entry.visible = props.visible === true;
    if (name === 'CurrencyFlagImage') entry.currency = props.currency;
    if (name === 'NumberInputError') entry.text = props.text;
    // W-10c：設定の行（label・value・押せるか）と、スイッチ（値・押せるか）
    if (name === 'SettingRow') { entry.label = props.label ?? null; entry.value = props.value ?? null; entry.hasPress = typeof props.onPress === 'function'; }
    if (name === 'Switch') { entry.value = props.value === true; entry.disabled = props.disabled === true; entry.hasChange = typeof props.onValueChange === 'function'; }
    out.push(entry);
  } else if (name === 'View' || name === 'ScrollView' || name === 'KeyboardAvoidingView' || name === 'Fragment') {
    out.push({ t: `<${name}`, style: JSON.stringify(style ?? null) });
  }
  children.forEach((c, i) => flatten(c, out, `${path}/${name}[${i}]`));
  if (['View', 'ScrollView', 'KeyboardAvoidingView', 'Fragment'].includes(name)) out.push({ t: `${name}>` });
  return out;
}

/** 木から、押せる物（Pressable）と入力欄（TextInput）を順に集める（操作の対象） */
export function collect(node, acc = { pressables: [], inputs: [], texts: [] }) {
  if (node === null || node === undefined || typeof node === 'boolean') return acc;
  if (typeof node === 'string' || typeof node === 'number') return acc;
  if (Array.isArray(node)) { node.forEach((n) => collect(n, acc)); return acc; }
  const name = typeof node.type === 'string' ? node.type : node.type === Fragment ? 'Fragment' : node.type?.displayName;
  if (name === 'Pressable') acc.pressables.push({ props: node.props, label: textOf(node.children) });
  // W-10c：設定の行は押せる物として集める（label が押す目印）。スイッチは別に集める
  if (name === 'SettingRow') acc.pressables.push({ props: node.props, label: String(node.props.label ?? '') });
  if (name === 'Switch') (acc.switches ??= []).push(node.props);
  if (name === 'TextInput') acc.inputs.push(node.props);
  if (name === 'ThemedText') acc.texts.push(textOf(node.children));
  node.children.forEach((c) => collect(c, acc));
  return acc;
}

export function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.children);
}

function component(name) {
  const f = (props) => createElement(f, props, props?.children);
  f.displayName = name;
  return f;
}

/* ───────────── モジュールの読み込み ───────────── */

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

const CACHE = new Map();
function transpile(text, fileName) {
  const key = `${fileName}|${text}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const out = transpileUncached(text, fileName);
  CACHE.set(key, out);
  return out;
}

function transpileUncached(text, fileName) {
  return ts.transpileModule(text, {
    fileName,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: false },
  }).outputText;
}

/** TS／TSX の本文を、`requireMap`（指定子 → モジュール）で動かして exports を返す */
export function loadModuleText(text, fileName, requireMap, React) {
  const js = transpile(text, fileName);
  const module = { exports: {} };
  const req = (spec) => {
    if (!Object.prototype.hasOwnProperty.call(requireMap, spec)) throw new Error(`harness: 未定義のモジュール ${spec}（${fileName}）`);
    return requireMap[spec];
  };
  // eslint-disable-next-line no-new-func
  new Function('require', 'module', 'exports', 'React', js)(req, module, module.exports, React);
  return module.exports;
}

// 改行は LF にそろえて読む（CRLF の checkout でも、試験の文字列の置き換えが同じに動く）
export const readSrc = (rel) => readFileSync(join(SRC, rel), 'utf8').replace(/\r\n/g, '\n');
export const srcExists = (rel) => existsSync(join(SRC, rel));

export { createElement, Fragment, component, dirname };
