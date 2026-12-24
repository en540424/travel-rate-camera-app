/**
 * HD-09 の描く試験の土台：本物の react と react-dom で、TS の実物を読み込んで描く（`hard-delete-gate-render.test.mjs` と同じやり方）。
 * DOM は描くのに要る分だけの自前の物。`load` は、代役の無い import があれば落ちる。
 */
import { ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const require = createRequire(import.meta.url);
const ts = require('typescript');
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');

class Node_ {
  constructor(type, name, ownerDocument) {
    Object.assign(this, { nodeType: type, nodeName: name.toUpperCase(), tagName: name.toUpperCase(), childNodes: [], parentNode: null, style: {}, ownerDocument, namespaceURI: 'http://www.w3.org/1999/xhtml' });
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { const c = this.parentNode?.childNodes; return c ? c[c.indexOf(this) + 1] ?? null : null; }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, ref) {
    child.parentNode?.removeChild(child);
    this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child) { this.childNodes.splice(this.childNodes.indexOf(child), 1); child.parentNode = null; return child; }
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
  removeEventListener() {}
  set textContent(value) { this.childNodes = []; if (value !== '') { const t = new Node_(3, '#text', this.ownerDocument); t.nodeValue = value; this.appendChild(t); } }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map((c) => c.textContent).filter(Boolean).join('|'); }
}
const doc = new Node_(9, '#document', null);
doc.createElement = (name) => new Node_(1, name, doc);
doc.createElementNS = (_, name) => new Node_(1, name, doc);
doc.createTextNode = (value) => Object.assign(new Node_(3, '#text', doc), { nodeValue: value });
Object.assign(doc, { documentElement: doc.createElement('html'), body: doc.createElement('body'), defaultView: globalThis });
doc.activeElement = doc.body;
Object.assign(globalThis, { document: doc, window: globalThis, HTMLIFrameElement: class {}, HTMLElement: Node_, IS_REACT_ACT_ENVIRONMENT: true });

export const React = require('react');
const { createRoot } = require('react-dom/client');
export const h = React.createElement;

/** `src/` の下の TS を読み込む。`react`・`zustand` は本物、ほかは `stubs`。`text` を渡すと、その中身を `path` の版として読み込む（旧い版との比べ） */
export function load(path, stubs = {}, text = readFileSync(join(SRC, path), 'utf8')) {
  const code = ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)((name) => {
    if (name === 'react' || name === 'react/jsx-runtime' || name === 'zustand') return require(name);
    ok(name in stubs, `${path} が、代役の無い物を読んでいる：${name}`);
    return stubs[name];
  }, module, module.exports);
  return module.exports;
}

/** 子だけを描く部品 */
export const host = (name) => function Host({ children }) { return h(name, null, typeof children === 'function' ? children({ pressed: false }) : children); };

export async function render(element) {
  const box = doc.createElement('div');
  const root = createRoot(box);
  await React.act(async () => root.render(element));
  return {
    text: () => box.textContent,
    act: (run) => React.act(async () => run()),
    rerender: (next) => React.act(async () => root.render(next)),
    unmount: () => React.act(async () => root.unmount()),
  };
}
