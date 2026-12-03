/**
 * 為替の静的な検査の部品（W-09・INV-10・設計書 §4-11）。`fx-static-w09.test.mjs` が使う（試験は持たない。名前を `.test.mjs` にしてあるのは、日本語の直書きの数え・HX-1-GUARD が試験を除くため）。TypeScript の構文木で読む（正規表現ではない）。
 *
 * 読むもの：`import … from`・`export … from`・`import x = require()`・`import()`・`require()`・`fetch` の参照・`XMLHttpRequest`・`sendBeacon`。
 * 名前の指定が文字列そのもの（`'…'`・置換のない `` `…` ``）でない動的な `import()`・`require()`（連結・置換つきの逆引用符・変数）は、
 * 何を読むか分からないので、決まった一覧のファイルを除いて違反にする。
 *
 * 規則（`GUARDS`・`NAME_GUARDS`・`FETCH_FILES`・`DYNAMIC_FREE_FILES`）は**一覧で固定**する：許すファイルを名前で書き、一覧に無いファイルが
 * 守られた物を値として import・再 export したら違反。型だけの import（`import type`・`export type`・全部が `type` つきの指定）は許す。
 * 守れない範囲：文字列を `eval`・`Function` で組み立てて実行する・ビルドの設定の別名・`node_modules` の中の物が通信する・画面が
 * 守られていない `stores/fx-store` の関数を呼ぶ（通信しない）・`globalThis['fe' + 'tch']` のような計算した名前（`fetch` の参照の検査は識別子と
 * `.fetch` の形だけ）。これらは本検査の範囲外（レビューで見る）。
 */
import ts from 'typescript';

const posix = (p) => p.split('\\').join('/');

/** 取り込みの種類 */
export const KIND = { import: 'import', export: 'export', dynamic: 'dynamic', require: 'require' };

/** プラットフォームの接尾辞と拡張子を外した「モジュールの鍵」（例 `hooks/use-fx-deps.native.ts` → `hooks/use-fx-deps`） */
export function moduleKey(path) {
  return posix(path).replace(/\.(ts|tsx|mjs|js)$/, '').replace(/\.(native|web|ios|android)$/, '');
}

const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self', 'global']);

/** `(globalThis as X)`・`globalThis!`・`(window)` の包みを外して、グローバルの入れ物か */
function isGlobalObject(expr) {
  let e = expr;
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression?.(e)) e = e.expression;
  return ts.isIdentifier(e) && GLOBAL_OBJECTS.has(e.text);
}

const isStringLike = (n) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);

function scriptKind(file) {
  return /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.(mjs|js)$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/**
 * 1ファイルの取り込みと通信の参照を読む。
 * @returns {{ refs: Array<{spec:string, kind:string, typeOnly:boolean, names:string[]}>, nonLiteral: Array<{kind:string, line:number}>, comm: Array<{what:string, line:number}> }}
 */
export function scanSource(file, code) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file));
  const refs = [];
  const nonLiteral = [];
  const comm = [];
  const lineOf = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  const elementNames = (elements) => elements.map((e) => (e.propertyName ?? e.name).text);
  const allTypeElements = (elements) => elements.length > 0 && elements.every((e) => e.isTypeOnly);

  function visit(node) {
    if (ts.isImportDeclaration(node) && isStringLike(node.moduleSpecifier)) {
      const clause = node.importClause;
      let typeOnly = false;
      let names = ['*'];
      if (clause) {
        const nb = clause.namedBindings;
        const named = nb && ts.isNamedImports(nb) ? nb.elements : null;
        typeOnly = clause.isTypeOnly || (clause.name === undefined && named !== null && allTypeElements(named));
        names = [];
        if (clause.name) names.push('default');
        if (nb && ts.isNamespaceImport(nb)) names.push('*');
        if (named) names.push(...elementNames(named));
      }
      refs.push({ spec: node.moduleSpecifier.text, kind: KIND.import, typeOnly, names });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && isStringLike(node.moduleSpecifier)) {
      const ec = node.exportClause;
      const named = ec && ts.isNamedExports(ec) ? ec.elements : null;
      const typeOnly = node.isTypeOnly || (named !== null && allTypeElements(named));
      const names = named ? elementNames(named) : ['*'];
      refs.push({ spec: node.moduleSpecifier.text, kind: KIND.export, typeOnly, names });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const e = node.moduleReference.expression;
      if (isStringLike(e)) refs.push({ spec: e.text, kind: KIND.require, typeOnly: node.isTypeOnly === true, names: ['*'] });
      else nonLiteral.push({ kind: KIND.require, line: lineOf(node) });
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isDyn = callee.kind === ts.SyntaxKind.ImportKeyword;
      const isReq = ts.isIdentifier(callee) && callee.text === 'require';
      if (isDyn || isReq) {
        const arg = node.arguments[0];
        if (arg && isStringLike(arg)) refs.push({ spec: arg.text, kind: isDyn ? KIND.dynamic : KIND.require, typeOnly: false, names: ['*'] });
        else nonLiteral.push({ kind: isDyn ? KIND.dynamic : KIND.require, line: lineOf(node) });
      }
      if ((ts.isIdentifier(callee) && callee.text === 'fetch') || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'fetch')) {
        comm.push({ what: 'fetch(', line: lineOf(node) });
      }
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'sendBeacon') comm.push({ what: 'sendBeacon', line: lineOf(node) });
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'XMLHttpRequest') {
      comm.push({ what: 'XMLHttpRequest', line: lineOf(node) });
    }
    // `fetch` を値として参照する（`const f = fetch`・`globalThis.fetch`・`env.fetch`）。宣言・型・プロパティ名の位置は除く
    if (ts.isIdentifier(node) && node.text === 'fetch') {
      const p = node.parent;
      const isDeclName =
        (ts.isPropertySignature(p) && p.name === node) ||
        (ts.isPropertyAssignment(p) && p.name === node) ||
        (ts.isParameter(p) && p.name === node) ||
        (ts.isBindingElement(p) && p.name === node && p.propertyName !== undefined) ||
        ts.isTypeReferenceNode(p) ||
        ts.isTypeQueryNode(p) ||
        (ts.isMethodDeclaration(p) && p.name === node) ||
        (ts.isMethodSignature(p) && p.name === node) ||
        (ts.isPropertyDeclaration(p) && p.name === node) ||
        (ts.isShorthandPropertyAssignment(p) && p.name === node);
      const isCallee = ts.isCallExpression(p) && p.expression === node;
      // `x.fetch`（x が globalThis・window・self・global 以外）は、渡された関数の参照なので数えない（呼べば上の `.fetch(` で数える）
      const isInjected = ts.isPropertyAccessExpression(p) && p.name === node && !isGlobalObject(p.expression);
      if (!isDeclName && !isCallee && !isInjected) comm.push({ what: 'fetch(参照)', line: lineOf(node) });
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return { refs, nonLiteral, comm };
}

const EXT = ['.ts', '.tsx', '.native.ts', '.native.tsx', '.web.ts', '.web.tsx', '.mjs', '.js'];

/** 名前 → モジュールの鍵（src からの相対）。`files` は src からの相対のファイル名の集合。外部のパッケージ・解けない物は null */
export function resolveSpec(spec, fromFile, files) {
  let base;
  if (spec.startsWith('@/')) base = spec.slice(2);
  else if (spec.startsWith('.')) {
    const parts = posix(fromFile).split('/').slice(0, -1);
    for (const seg of spec.split('/')) {
      if (seg === '.' || seg === '') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    base = parts.join('/');
  } else return null;
  // `a/../b` の畳み込み（`@/lib/../lib/fx/x`）
  const norm = [];
  for (const seg of base.split('/')) {
    if (seg === '..') norm.pop();
    else if (seg !== '.' && seg !== '') norm.push(seg);
  }
  base = norm.join('/');
  if (files.has(base)) return moduleKey(base);
  for (const e of EXT) if (files.has(base + e)) return moduleKey(base + e);
  for (const e of EXT) if (files.has(`${base}/index${e}`)) return moduleKey(`${base}/index${e}`);
  return null;
}

/* ───────────── 規則（一覧で固定） ───────────── */

/** 値として import・再 export してよい相手（モジュールの鍵）。ここに無い鍵が守られた物を値で取り込んだら違反 */
export const GUARDS = {
  'lib/fx/fx-service': ['hooks/use-fx', 'hooks/use-fx-deps'],
  'lib/fx/fx-source': ['lib/fx/fx-service', 'lib/fx/fx-source-http', 'lib/fx/fx-source-relay', 'lib/fx/fx-source-direct', 'lib/fx/fx-source-mock'],
  'lib/fx/fx-source-http': ['lib/fx/fx-source-relay', 'lib/fx/fx-source-direct'],
  'lib/fx/fx-source-relay': ['lib/fx/fx-source'],
  'lib/fx/fx-source-direct': ['lib/fx/fx-source'],
  'lib/fx/fx-source-mock': ['lib/fx/fx-source'],
  'lib/fx/fx-storage': ['hooks/use-fx-deps'],
  'db/queries/fx-trip-access': ['hooks/use-fx-deps'],
  'hooks/use-fx-deps': ['hooks/use-fx'],
  'hooks/use-fx-auto-refresh': ['app/_layout'],
};

/** `hooks/use-fx` は画面（`app/**`・`components/**`〈camera・live-text を除く〉）と `use-fx-auto-refresh` だけが値で取り込める。取り込める名前は `useFx` だけ */
export const USE_FX_KEY = 'hooks/use-fx';
export const USE_FX_NAMES = ['useFx'];
export const USE_FX_IMPORTERS = (file) =>
  (/^(app|components)\//.test(file) && !/^components\/(camera|live-text)\//.test(file)) || moduleKey(file) === 'hooks/use-fx-auto-refresh';
/** 取り込める名前の限定（キー＝モジュールの鍵） */
export const NAME_LIMITS = {
  'hooks/use-fx-auto-refresh': ['FxAutoRefresh'],
};

/** `config/fx` の名前ごとの持ち主（その名前を値で取り込める鍵）。名前空間 `* as` や `export *` は、一覧に無いファイルでは禁じる */
export const NAME_GUARDS = {
  FX_RELAY_URL: ['lib/fx/fx-source-relay'],
  FRANKFURTER_RATES_URL: ['lib/fx/fx-source-direct'],
  FRANKFURTER_BASE: ['lib/fx/fx-source-direct'],
  FX_SOURCE: ['lib/fx/fx-service'],
};
export const CONFIG_FX_KEY = 'config/fx';

/** 為替の部品（動的な `import()`・`require()` を、文字列そのものでも一切使わない範囲） */
export const isFxFile = (file) =>
  /^lib\/fx\//.test(file) || /^hooks\/use-fx/.test(file) || file === 'stores/fx-store.ts' || file === 'db/queries/fx-trip-access.ts' || file === 'config/fx.ts';

/** `fetch`・`XMLHttpRequest`・`sendBeacon` を呼んでよいファイル（モジュールの鍵）。為替は `fx-source-http` だけ。ほかは今ある呼び手（実測して固定） */
export const FETCH_FILES = new Set(['lib/fx/fx-source-http', 'lib/ai/ai-auth-client', 'lib/ai/ai-gateway-client']);

/** 名前が文字列そのものでない動的な `import()`・`require()` を持ってよいファイル（実測して固定。為替の物は入れない） */
export const DYNAMIC_FREE_FILES = new Set([]);

/** テスト・道具のファイルは検査の対象から外す */
export const isTestFile = (f) => /\.test\.(mjs|ts|tsx)$/.test(f);
export const isSourceFile = (f) => /\.(ts|tsx|js|mjs)$/.test(f) && !isTestFile(f) && !/\.d\.ts$/.test(f);

/**
 * `sources`（src からの相対 → 本文）を検査して、違反の一覧（文字列）を返す。
 * @param {Map<string,string>} sources
 * @param {{ fetchFiles?: Set<string>, dynamicFree?: Set<string> }} [opts] 一覧を差し替える（感度の試験）
 */
export function analyze(sources, opts = {}) {
  const fetchFiles = opts.fetchFiles ?? FETCH_FILES;
  const dynamicFree = opts.dynamicFree ?? DYNAMIC_FREE_FILES;
  const files = new Set(sources.keys());
  const out = [];
  for (const [file, code] of sources) {
    if (!isSourceFile(file)) continue;
    const key = moduleKey(file);
    const { refs, nonLiteral, comm } = scanSource(file, code);

    for (const c of comm) if (!fetchFiles.has(key)) out.push(`通信：${file}:${c.line} が ${c.what} を使う（一覧に無い）`);
    for (const d of nonLiteral) {
      if (isFxFile(file) || !dynamicFree.has(key)) out.push(`動的：${file}:${d.line} が名前を文字列で書かない ${d.kind} を使う`);
    }
    for (const r of refs) {
      if ((r.kind === KIND.dynamic || r.kind === KIND.require) && isFxFile(file)) out.push(`動的：${file} が為替の部品なのに ${r.kind}（${r.spec}）を使う`);
      const target = resolveSpec(r.spec, file, files);
      if (target === null) {
        if (/fx-(source|service|storage)|use-fx|fx-trip-access/.test(r.spec) && (r.spec.startsWith('@/') || r.spec.startsWith('.'))) {
          out.push(`解けない：${file} が ${r.spec} を取り込む`);
        }
        continue;
      }
      if (r.typeOnly) continue;
      if (Object.prototype.hasOwnProperty.call(GUARDS, target) && !GUARDS[target].includes(key)) {
        out.push(`守り：${file} が ${target} を値で${r.kind === KIND.export ? '再 export' : '取り込む'}（許すのは ${GUARDS[target].join('・')}）`);
      }
      if (Object.prototype.hasOwnProperty.call(NAME_LIMITS, target) && GUARDS[target]?.includes(key)) {
        const bad = r.names.filter((n) => !NAME_LIMITS[target].includes(n));
        if (bad.length > 0) out.push(`名前：${file} が ${target} から ${bad.join('・')} を取り込む（許すのは ${NAME_LIMITS[target].join('・')}）`);
      }
      if (target === USE_FX_KEY) {
        if (!USE_FX_IMPORTERS(file)) out.push(`守り：${file} が ${target} を値で取り込む（画面と use-fx-auto-refresh だけ）`);
        else {
          const bad = r.names.filter((n) => !USE_FX_NAMES.includes(n));
          if (bad.length > 0) out.push(`名前：${file} が ${target} から ${bad.join('・')} を取り込む（許すのは ${USE_FX_NAMES.join('・')}。runFxAndApply・createFxSinks は画面から使わない）`);
        }
      }
      if (target === CONFIG_FX_KEY) {
        for (const n of r.names) {
          if (n === '*') {
            if (!/^config\//.test(file)) out.push(`config：${file} が config/fx を名前空間・全部の再 export で取り込む`);
          } else if (Object.prototype.hasOwnProperty.call(NAME_GUARDS, n) && !NAME_GUARDS[n].includes(key)) {
            out.push(`config：${file} が config/fx の ${n} を取り込む（許すのは ${NAME_GUARDS[n].join('・')}）`);
          }
        }
      }
    }
  }
  return out;
}
