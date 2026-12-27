/**
 * 為替の静的な検査の部品（W-09・INV-10・設計書 §4-11）。`fx-static-w09.test.mjs` が使う（試験は持たない。名前を `.test.mjs` にしてあるのは、日本語の直書きの数え・HX-1-GUARD が試験を除くため）。TypeScript の構文木で読む（正規表現ではない）。
 *
 * 読むもの：`import … from`・`export … from`・`import x = require()`・`import()`・`require()`・`fetch` の参照・`XMLHttpRequest`・`sendBeacon`。
 * 名前の指定が文字列そのもの（`'…'`・置換のない `` `…` ``）でない動的な `import()`・`require()`（連結・置換つきの逆引用符・変数）は、
 * 何を読むか分からないので、決まった一覧のファイルを除いて違反にする。
 *
 * 規則（`GUARDS`・`NAME_GUARDS`・`FETCH_FILES`・`DYNAMIC_FREE_FILES`）は**一覧で固定**する：許すファイルを名前で書き、一覧に無いファイルが
 * 守られた物を値として import・再 export したら違反。型だけの import（`import type`・`export type`・全部が `type` つきの指定）は許す。
 * **塞いでいる言い換え**（検品者が見つけた物を含む）：`const g = globalThis; g.fetch`（グローバルの別名は同じ物として数える）・`globalThis['fetch']`・
 * `globalThis[計算した名前]`・`Reflect.get(globalThis, …)`・`const r = require`（`require` を呼ぶ以外の形）・パスの畳み込み
 * （`@/assets/../src/config/fx`・`@/../src/config/fx`）・大文字小文字だけ違うパス・`new WebSocket`・`new EventSource`・`XMLHttpRequest`・`sendBeacon`
 * （`OTHER_COMM_FILES`＝許す一覧は空）・`src/hooks/use-fx*` のプラットフォーム別ファイルの追加（`use-fx-deps.native.ts` だけ許す）・
 * 画面（`app/**`・`components/**`）が `fx-storage-core`・`fx-service`・`fx-storage`・`use-fx-deps*` を取り込むこと。
 * **守れない範囲**（本検査の範囲外。レビューで見る）：文字列を `eval`・`new Function` で組み立てて実行する・`(() => globalThis)()` のように
 * 関数を通してグローバルを取り出す・`Object.getOwnPropertyDescriptor(globalThis, …)` など Reflect 以外の反射・ビルドの設定の別名（`tsconfig` の paths・
 * `babel` の alias）・`node_modules` の中の物が通信する・画面が守られていない `stores/fx-store` の関数を呼ぶ（通信しない）・
 * `.json` や画像の `require` が指す先・`src` の外のファイルから `src` を取り込む物・`import.meta` を通した読み込み。
 */
import ts from 'typescript';

const posix = (p) => p.split('\\').join('/');

/** 取り込みの種類 */
export const KIND = { import: 'import', export: 'export', dynamic: 'dynamic', require: 'require' };

/** プラットフォームの接尾辞と拡張子を外した「モジュールの鍵」（例 `hooks/use-fx-deps.native.ts` → `hooks/use-fx-deps`） */
export function moduleKey(path) {
  return posix(path).replace(/\.(ts|tsx|mjs|js|jsx|cjs)$/, '').replace(/\.(native|web|ios|android)$/, '');
}

const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self', 'global']);

/** 通信の入口になる名前。グローバルから `[名前]` で取る形・`new 名前` を見つける */
const COMM_NAMES = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon']);
/** 通信の入口を `new` で作る名前（`fetch` の許す一覧とは別の、空の一覧で守る） */
const NEW_COMM_NAMES = new Set(['XMLHttpRequest', 'WebSocket', 'EventSource']);

/** 今読んでいるファイルの、グローバルの別名（`const g = globalThis` の `g`）。`scanSource` が最初に集める（同期の関数なので、ここに置いて差し支えない） */
let globalAliases = new Set();

/** `(globalThis as X)`・`globalThis!`・`(window)` の包みを外して、グローバルの入れ物（別名を含む）か */
function isGlobalObject(expr) {
  let e = expr;
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression?.(e)) e = e.expression;
  return ts.isIdentifier(e) && (GLOBAL_OBJECTS.has(e.text) || globalAliases.has(e.text));
}

/** `const g = globalThis`・`g = window`・`const h = g` で作った別名の名前を集める（別名の別名まで。スコープは見ず、ファイル全体で数える） */
function collectGlobalAliases(sf) {
  globalAliases = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    const walk = (n) => {
      let name = null;
      let init = null;
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) { name = n.name.text; init = n.initializer; }
      else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left)) { name = n.left.text; init = n.right; }
      if (name !== null && init !== null && !globalAliases.has(name) && isGlobalObject(init)) { globalAliases.add(name); grew = true; }
      ts.forEachChild(n, walk);
    };
    walk(sf);
  }
}

const isStringLike = (n) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);

function scriptKind(file) {
  return /\.(tsx)$/.test(file) ? ts.ScriptKind.TSX : /\.jsx$/.test(file) ? ts.ScriptKind.JSX : /\.(mjs|js|cjs)$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/**
 * 1ファイルの取り込みと通信の参照を読む。
 * @returns {{ refs: Array<{spec:string, kind:string, typeOnly:boolean, names:string[]}>, nonLiteral: Array<{kind:string, line:number}>, comm: Array<{what:string, line:number, group:'fetch'|'other'}> }}
 */
export function scanSource(file, code) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, scriptKind(file));
  collectGlobalAliases(sf);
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
        comm.push({ what: 'fetch(', line: lineOf(node), group: 'fetch' });
      }
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'sendBeacon') comm.push({ what: 'sendBeacon', line: lineOf(node), group: 'other' });
      // `Reflect.get(globalThis, …)`・`Reflect.apply(globalThis.…)`：グローバルを反射で読む
      if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'Reflect' && node.arguments[0] && isGlobalObject(node.arguments[0])) {
        comm.push({ what: `Reflect.${callee.name.text}(グローバル)`, line: lineOf(node), group: 'other' });
      }
    }
    // `new XMLHttpRequest`・`new WebSocket`・`new EventSource`（`new globalThis.WebSocket` も）
    if (ts.isNewExpression(node)) {
      const c = node.expression;
      const name = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) && isGlobalObject(c.expression) ? c.name.text : null;
      if (name !== null && NEW_COMM_NAMES.has(name)) comm.push({ what: name, line: lineOf(node), group: 'other' });
    }
    // `const g = globalThis` の別名 `g` は、グローバルと同じに扱う（`g.fetch`・`g['fetch']`・`new g.WebSocket` を数える）
    // `globalThis['fetch']`・`globalThis[name]`
    if (ts.isElementAccessExpression(node) && isGlobalObject(node.expression)) {
      const arg = node.argumentExpression;
      if (isStringLike(arg) && arg.text === 'fetch') comm.push({ what: "fetch(参照)", line: lineOf(node), group: 'fetch' });
      else if (isStringLike(arg) && COMM_NAMES.has(arg.text)) comm.push({ what: `${arg.text}(参照)`, line: lineOf(node), group: 'other' });
      else if (!isStringLike(arg)) comm.push({ what: 'グローバル[計算した名前]', line: lineOf(node), group: 'other' });
    }
    // `const r = require; r('…')`：`require` を呼ぶ以外の形（読み込み先が分からない）
    if (ts.isIdentifier(node) && node.text === 'require') {
      const p = node.parent;
      const isCallee = ts.isCallExpression(p) && p.expression === node;
      const isName =
        (ts.isPropertyAccessExpression(p) && p.name === node) ||
        (ts.isPropertyAssignment(p) && p.name === node) ||
        (ts.isPropertySignature(p) && p.name === node) ||
        (ts.isMethodDeclaration(p) && p.name === node) ||
        (ts.isMethodSignature(p) && p.name === node) ||
        (ts.isPropertyDeclaration(p) && p.name === node) ||
        (ts.isBindingElement(p) && p.propertyName === node) ||
        ts.isTypeQueryNode(p) ||
        ts.isTypeOfExpression(p);
      if (!isCallee && !isName) nonLiteral.push({ kind: KIND.require, line: lineOf(node) });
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
      if (!isDeclName && !isCallee && !isInjected) comm.push({ what: 'fetch(参照)', line: lineOf(node), group: 'fetch' });
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return { refs, nonLiteral, comm };
}

const EXT = ['.ts', '.tsx', '.native.ts', '.native.tsx', '.web.ts', '.web.tsx', '.mjs', '.js', '.jsx', '.cjs'];

/** 小文字の名前 → 実際の名前（大文字小文字だけ違うパスを同じファイルとして解く。Windows・macOS の既定のファイルシステムはそう解く） */
const lowerCache = new WeakMap();
function lowerIndex(files) {
  let m = lowerCache.get(files);
  if (!m) {
    m = new Map();
    for (const f of files) if (!m.has(f.toLowerCase())) m.set(f.toLowerCase(), f);
    lowerCache.set(files, m);
  }
  return m;
}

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
  // a/../b の畳み込み（@/lib/../lib/fx/x）。src の外へ出てから src/ で戻る形（@/../src/config/fx・@/assets/../../src/config/fx）も同じファイル
  const norm = [];
  let escaped = false;
  for (const seg of base.split('/')) {
    if (seg === '..') {
      if (norm.length === 0) escaped = true;
      else norm.pop();
    } else if (seg !== '.' && seg !== '') norm.push(seg);
  }
  if (escaped && norm[0] === 'src') norm.shift();
  base = norm.join('/');
  const lower = lowerIndex(files);
  const find = (name) => (files.has(name) ? name : lower.get(name.toLowerCase()) ?? null);
  const direct = find(base);
  if (direct !== null) return moduleKey(direct);
  for (const e of EXT) {
    const f = find(base + e);
    if (f !== null) return moduleKey(f);
  }
  for (const e of EXT) {
    const f = find(`${base}/index${e}`);
    if (f !== null) return moduleKey(f);
  }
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
  'lib/fx/fx-storage-core': ['lib/fx/fx-storage', 'lib/fx/fx-storage-erase'], // 画面・hooks から値で取り込まない（型だけの import は fx-service・fx-run-types・stores/fx-store が持つ）
  // 消す口だけ（PX-08）：取り込めるのは全データの削除の実体（起動の門が使う）だけ
  'lib/fx/fx-storage-erase': ['lib/hard-delete/all-delete'],
  'db/queries/fx-trip-access': ['hooks/use-fx-deps'],
  'hooks/use-fx-deps': ['hooks/use-fx', 'hooks/use-fx-actions'],
  'hooks/use-fx-auto-refresh': ['app/_layout'],
  // 旅行の画面の為替の入口（W-10b2・中-4）：取り込めるのは 2 つの画面だけ。カメラ・ライブ文字・utils・ほかの hook・再 export から経由して、
  // `use-fx`・`use-fx-actions` の守り（カメラは取り込めない）を抜けさせない
  'hooks/use-fx-trip-screen': ['app/trip-edit', 'app/rate-setup'],
  // 旅行の作成画面の「参考レートを取得」（GX-14）：取り込めるのは作成画面だけ
  'hooks/use-fx-create-screen': ['app/trip-create'],
  // 基準通貨の変更の画面の状態（GX-06 C2）：旅行の編集だけ
  'hooks/use-trip-home-change': ['app/trip-edit'],
  // 同意の画面・為替の設定の画面（W-10c）：それぞれ自分の画面だけが取り込める（同意を書く道・取り消す道を、別の画面・hook から開けない）
  'hooks/use-fx-consent-screen': ['app/fx-consent'],
  'hooks/use-fx-settings-screen': ['app/fx-settings'],
};

/** 画面の為替の入口を束ねる hook（W-10b・W-10c）。画面と同じ扱い（use-fx・use-fx-actions を値で取り込める・取得・保存の核を型でも取り込まない） */
export const SCREEN_HOOKS = ['hooks/use-fx-trip-screen', 'hooks/use-fx-create-screen', 'hooks/use-trip-home-change', 'hooks/use-fx-consent-screen', 'hooks/use-fx-settings-screen'];

/** `hooks/use-fx` は画面（`app/**`・`components/**`〈camera・live-text を除く〉）と `use-fx-auto-refresh` だけが値で取り込める。取り込める名前は `useFx` だけ */
export const USE_FX_KEY = 'hooks/use-fx';
export const USE_FX_NAMES = ['useFx'];
export const USE_FX_IMPORTERS = (file) =>
  (/^(app|components)\//.test(file) && !/^components\/(camera|live-text)\//.test(file)) || moduleKey(file) === 'hooks/use-fx-auto-refresh' || SCREEN_HOOKS.includes(moduleKey(file));
/**
 * `hooks/use-fx-actions`（W-10a：同意・定期更新・確認の決め・端末の状態の読み）は画面だけが値で取り込める。取り込める名前は `useFxActions` だけ。
 * `lib/fx/fx-actions-core`（核）は画面から型でも取り込まない（`SCREEN_FORBIDDEN`）。画面は `useFx()` とこの hook だけを使う
 */
export const USE_FX_ACTIONS_KEY = 'hooks/use-fx-actions';
export const USE_FX_ACTIONS_NAMES = ['useFxActions', 'useFxEntryVisible', 'useFxScreenReads'];
export const USE_FX_ACTIONS_IMPORTERS = (file) =>
  (/^(app|components)\//.test(file) && !/^components\/(camera|live-text)\//.test(file)) || SCREEN_HOOKS.includes(moduleKey(file));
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

/**
 * new XMLHttpRequest・new WebSocket・new EventSource・sendBeacon・Reflect.get(globalThis)・globalThis[計算] を使ってよいファイル（モジュールの鍵）。
 * **今は 0 件**（実測）。為替の出所は fetch だけで足りるので、増やす時は設計の変更として扱う
 */
export const OTHER_COMM_FILES = new Set([]);

/**
 * 画面（app/**・components/**）が、型だけでも取り込んではならない物（モジュールの鍵）。lib/fx/fx-run-types と stores/fx-store の型は読んでよい。
 * use-fx-deps は .native つきの別ファイルも同じ鍵
 */
export const SCREEN_FORBIDDEN = ['lib/fx/fx-storage-core', 'lib/fx/fx-service', 'lib/fx/fx-storage', 'hooks/use-fx-deps', 'db/queries/fx-trip-access', 'lib/fx/fx-actions-core'];
export const isScreenFile = (f) => /^(app|components)\//.test(f);
/** 画面の為替の入口を束ねる hook（W-10b）は、画面と同じく取得・保存の核を型でも取り込まない（`SCREEN_FORBIDDEN`） */
export const isScreenOrScreenHook = (f) => isScreenFile(f) || SCREEN_HOOKS.includes(moduleKey(f));

/** hooks/use-fx* のプラットフォーム別ファイル（.native・.web・.ios・.android）。許すのは use-fx-deps.native.ts だけ（既にある組） */
export const PLATFORM_FX_HOOK_ALLOWED = new Set(['hooks/use-fx-deps.native.ts']);
export const isPlatformFxHook = (f) => /^hooks\/use-fx[^/]*\.(native|web|ios|android)\.(ts|tsx|js|jsx)$/.test(f);

/** 名前が文字列そのものでない動的な `import()`・`require()` を持ってよいファイル（実測して固定。為替の物は入れない） */
export const DYNAMIC_FREE_FILES = new Set([]);

/** テスト・道具のファイルは検査の対象から外す */
export const isTestFile = (f) => /\.test\.(mjs|js|cjs|ts|tsx)$/.test(f);
export const isSourceFile = (f) => /\.(ts|tsx|js|jsx|cjs|mjs)$/.test(f) && !isTestFile(f) && !/\.d\.ts$/.test(f);

/**
 * `sources`（src からの相対 → 本文）を検査して、違反の一覧（文字列）を返す。
 * @param {Map<string,string>} sources
 * @param {{ fetchFiles?: Set<string>, dynamicFree?: Set<string>, otherComm?: Set<string> }} [opts] 一覧を差し替える（感度の試験）
 */
export function analyze(sources, opts = {}) {
  const fetchFiles = opts.fetchFiles ?? FETCH_FILES;
  const dynamicFree = opts.dynamicFree ?? DYNAMIC_FREE_FILES;
  const otherComm = opts.otherComm ?? OTHER_COMM_FILES;
  const files = new Set(sources.keys());
  const out = [];
  for (const [file, code] of sources) {
    if (!isSourceFile(file)) continue;
    const key = moduleKey(file);
    const { refs, nonLiteral, comm } = scanSource(file, code);

    if (isPlatformFxHook(file) && !PLATFORM_FX_HOOK_ALLOWED.has(file)) out.push(`別ファイル：${file} は hooks/use-fx* のプラットフォーム別ファイル（use-fx-deps.native.ts だけ許す）`);
    for (const c of comm) {
      const allowed = c.group === 'other' ? otherComm : fetchFiles;
      if (!allowed.has(key)) out.push(`通信：${file}:${c.line} が ${c.what} を使う（一覧に無い）`);
    }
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
      if (isScreenOrScreenHook(file) && SCREEN_FORBIDDEN.includes(target)) out.push(`画面：${file} が ${target} を取り込む（画面は型でも取り込まない）`);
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
      if (target === USE_FX_ACTIONS_KEY) {
        if (!USE_FX_ACTIONS_IMPORTERS(file)) out.push(`守り：${file} が ${target} を値で取り込む（画面だけ）`);
        else {
          const bad = r.names.filter((n) => !USE_FX_ACTIONS_NAMES.includes(n));
          if (bad.length > 0) out.push(`名前：${file} が ${target} から ${bad.join('・')} を取り込む（許すのは ${USE_FX_ACTIONS_NAMES.join('・')}）`);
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
