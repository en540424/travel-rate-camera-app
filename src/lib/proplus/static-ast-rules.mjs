/**
 * 構文木（TypeScript の AST）で見る静的な規則（独立検品 F：横断検索の画面・記録のメモの hook の「外への出入り」を許可リストで止める）。
 * 文字の形（禁止語の表）は、`Linking`・`expo-web-browser`・`globalThis.fetch`・別名の `db` のように、**表に無い書き方**を見落とす。
 * そこで「使ってよいもの」を列挙し、それ以外を全部止める（許可リスト）：
 *   - import：モジュールごとに、取り出してよい名前を列挙する（`react-native` から `ScrollView`・`View` だけ、など）。列挙に無いモジュール・名前・
 *     名前空間 import（`* as X`）・既定 import・副作用だけの import・`export ... from`・`require(`・動的 `import(` は全部違反
 *   - 識別子：`globalThis`・`fetch`・`XMLHttpRequest`・`WebSocket`・`eval`・`Function`・`global`・`window`・`self`（プロパティ名・別名・どの位置でも）を持たない
 *   - `db`（記録のメモの hook）：`useSQLiteContext()` の宣言・`searchHistoryMemo(` の第1引数・effect の依存配列の要素、の3か所だけ。
 *     `db.` の参照・他の関数へ渡す・別名・分割代入は違反（`withTransactionAsync`・`prepareAsync`・`runSync` も、`db.` を経由するので止まる）
 * 守れない範囲：許可した名前の**中身**は見ない。許可した関数が別のファイルの中で何をするかも見ない（`router.push` で何を開くかは、`routerCallViolations`
 * が **Pro+ の画面（`src/app/proplus/*.tsx`）と Pro+ の部品（`src/components/proplus/*.tsx`）** の引数の形だけを見る。この2か所の外（`src/app/(tabs)`・`src/components` の他の部品・`src/hooks`）は見ない）。
 * `this` 経由のグローバル（`(function () { return this; })()`）は見ない
 * （`search-screen-core`・`history-search` は、それぞれの試験が実行して確かめる）。
 */
import ts from 'typescript';

function parse(source, fileName) {
  const text = source.replace(/\r\n/g, '\n');
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2022, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (c) => walk(c, visit));
}

/** 取り込みの一覧：{ module, names } の並び。`names` は取り出す名前（`default`・`*`・`(side-effect)` を含む） */
export function importedBindings(source, fileName = 'x.tsx') {
  const sf = parse(source, fileName);
  const out = [];
  walk(sf, (n) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const names = [];
      const c = n.importClause;
      if (!c) names.push('(side-effect)');
      else {
        if (c.name) names.push('default');
        if (c.namedBindings) {
          if (ts.isNamespaceImport(c.namedBindings)) names.push('*');
          else for (const e of c.namedBindings.elements) names.push((e.propertyName ?? e.name).text);
        }
      }
      out.push({ module: n.moduleSpecifier.text, names, kind: 'import' });
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      out.push({ module: n.moduleSpecifier.text, names: ['(re-export)'], kind: 'export' });
    } else if (ts.isImportEqualsDeclaration(n)) {
      out.push({ module: '(import =)', names: ['(import =)'], kind: 'equals' });
    } else if (ts.isCallExpression(n)) {
      if (n.expression.kind === ts.SyntaxKind.ImportKeyword) out.push({ module: '(dynamic import)', names: ['(dynamic import)'], kind: 'dynamic' });
      else if (ts.isIdentifier(n.expression) && n.expression.text === 'require') out.push({ module: '(require)', names: ['(require)'], kind: 'require' });
    }
  });
  return out;
}

/**
 * 許可リストに無い取り込みを返す。`allow` は `{ [module]: string[] }`（取り出してよい名前）。
 * @returns {{ rule: 'import', text: string }[]}
 */
export function importAllowViolations(source, allow, fileName = 'x.tsx') {
  const out = [];
  for (const b of importedBindings(source, fileName)) {
    const ok = Object.prototype.hasOwnProperty.call(allow, b.module) ? allow[b.module] : null;
    if (b.kind !== 'import' || ok === null) {
      out.push({ rule: 'import', text: `${b.kind}: ${b.module}` });
      continue;
    }
    for (const name of b.names) {
      if (!ok.includes(name)) out.push({ rule: 'import', text: `${b.module}: ${name}` });
    }
  }
  return out;
}

/** 外へ出る入口になる識別子（通信・グローバルの経由）。どの位置の出現も違反（プロパティ名・別名を含む） */
export const BANNED_IDENTIFIERS = [
  'globalThis', 'fetch', 'XMLHttpRequest', 'WebSocket',
  // グローバルの別の取り方（独立検品 P2b）：`(0, eval)('this')`・`new Function('return this')()`・`global['fe' + 'tch']`・`window`・`self`
  'eval', 'Function', 'global', 'window', 'self',
];

/** @returns {{ rule: 'ident', text: string }[]} */
export function bannedIdentifierViolations(source, fileName = 'x.tsx') {
  const out = [];
  walk(parse(source, fileName), (n) => {
    if (ts.isIdentifier(n) && BANNED_IDENTIFIERS.includes(n.text)) out.push({ rule: 'ident', text: n.text });
  });
  return out;
}

function isUseEffectDeps(n) {
  const p = n.parent;
  return ts.isArrayLiteralExpression(n) && ts.isCallExpression(p) && ts.isIdentifier(p.expression) && p.expression.text === 'useEffect' && p.arguments[1] === n;
}

/**
 * 記録のメモの hook の `db`：許す使い方は
 *   ① `const db = useSQLiteContext();`（引数なし。`useSQLiteContext` の呼び出しはファイルに1つだけ）
 *   ② `searchHistoryMemo(db, ...)` の第1引数（`db` そのもの）
 *   ③ `useEffect(..., [..., db, ...])` の依存配列の要素
 * の3か所だけ（①②③をそれぞれ1回）。`requireDb` が偽（Web の hook）なら、`db` の出現も `useSQLiteContext` も 0。
 * @returns {{ rule: 'db', text: string }[]}
 */
export function dbUseViolations(source, fileName = 'x.ts', requireDb = true) {
  const sf = parse(source, fileName);
  const out = [];
  const seen = { decl: 0, arg: 0, deps: 0, ctx: 0 };
  const add = (text) => out.push({ rule: 'db', text });
  walk(sf, (n) => {
    if (ts.isIdentifier(n) && n.text === 'useSQLiteContext') {
      const p = n.parent;
      if (ts.isImportSpecifier(p)) return;
      if (ts.isCallExpression(p) && p.expression === n && p.arguments.length === 0
        && ts.isVariableDeclaration(p.parent) && ts.isIdentifier(p.parent.name) && p.parent.name.text === 'db' && p.parent.initializer === p
        && ts.isVariableDeclarationList(p.parent.parent) && (p.parent.parent.flags & ts.NodeFlags.Const) !== 0) { seen.ctx++; return; }
      add('useSQLiteContext misuse');
      return;
    }
    if (!ts.isIdentifier(n) || n.text !== 'db') return;
    const p = n.parent;
    if (ts.isVariableDeclaration(p) && p.name === n) {
      if (ts.isCallExpression(p.initializer ?? n) && ts.isIdentifier(p.initializer.expression) && p.initializer.expression.text === 'useSQLiteContext') { seen.decl++; return; }
      add('db declaration');
      return;
    }
    if (ts.isCallExpression(p) && p.arguments[0] === n && ts.isIdentifier(p.expression) && p.expression.text === 'searchHistoryMemo') { seen.arg++; return; }
    if (ts.isArrayLiteralExpression(p) && isUseEffectDeps(p)) { seen.deps++; return; }
    add(`db use: ${p.getText(sf).replace(/\s+/g, ' ').slice(0, 60)}`);
  });
  if (requireDb) {
    if (seen.decl !== 1 || seen.ctx !== 1) add(`db declaration count (${seen.decl}, useSQLiteContext ${seen.ctx})`);
    if (seen.arg !== 1) add(`searchHistoryMemo first-arg db count (${seen.arg})`);
    if (seen.deps !== 1) add(`effect deps db count (${seen.deps})`);
  } else if (seen.decl + seen.arg + seen.deps + seen.ctx > 0) add('db in the web hook');
  return out;
}

/** `useEffect` の依存配列（第2引数）の要素名の一覧（最初の `useEffect` 1つ）。無ければ null */
export function effectDependencyNames(source, fileName = 'x.ts') {
  let found = null;
  walk(parse(source, fileName), (n) => {
    if (found === null && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'useEffect') {
      const deps = n.arguments[1];
      found = deps && ts.isArrayLiteralExpression(deps) ? deps.elements.map((e) => e.getText()) : null;
    }
  });
  return found;
}

/**
 * boot の hook の「通貨」（単位 G）：`setSelectedCurrency` の呼び出しは **ちょうど1回**で、
 *   `setStored: (trip, currency) => { ...setActiveTrip(trip); ...setSelectedCurrency(currency); }` の形（`setStored` の本文の中・`setActiveTrip(trip)` の直後の文・
 *   引数は `setStored` の第2引数 `currency`＝core が決めた「入れる旅行の通貨」）。`useSettingsStore` は `useSettingsStore.getState().setSelectedCurrency(` の形でだけ使い、
 *   通貨の値（`selectedCurrency`）を読まない。条件の外・別の関数・別の引数・順の入れ替えは違反（旅行が入る時にだけ呼ばれることは、`setStored` が core の `set` の時にだけ呼ばれることと、
 *   core の試験で確かめる）
 * @returns {{ rule: 'currency', text: string }[]}
 */
export function bootCurrencyViolations(source, fileName = 'x.ts') {
  const sf = parse(source, fileName);
  const out = [];
  const add = (text) => out.push({ rule: 'currency', text });
  let calls = 0;
  let settingsUses = 0;
  walk(sf, (n) => {
    if (ts.isIdentifier(n) && n.text === 'selectedCurrency') add('reads selectedCurrency');
    if (ts.isIdentifier(n) && n.text === 'useSettingsStore') {
      if (ts.isImportSpecifier(n.parent)) return;
      settingsUses++;
      const g = n.parent; // useSettingsStore.getState
      const c = g && ts.isPropertyAccessExpression(g) && g.expression === n && g.name.text === 'getState' ? g.parent : null;
      const m = c && ts.isCallExpression(c) && c.expression === g ? c.parent : null;
      if (!(m && ts.isPropertyAccessExpression(m) && m.expression === c && m.name.text === 'setSelectedCurrency')) add('useSettingsStore used outside .getState().setSelectedCurrency');
    }
    if (ts.isIdentifier(n) && n.text === 'setSelectedCurrency') {
      calls++;
      const call = n.parent?.parent;
      const ok = ts.isPropertyAccessExpression(n.parent) && call && ts.isCallExpression(call) && call.expression === n.parent;
      if (!ok) { add('setSelectedCurrency is not called'); return; }
      const stmt = call.parent;
      const block = stmt && ts.isExpressionStatement(stmt) ? stmt.parent : null;
      const fn = block && ts.isBlock(block) ? block.parent : null;
      const prop = fn && ts.isArrowFunction(fn) ? fn.parent : null;
      if (!(prop && ts.isPropertyAssignment(prop) && prop.name.getText(sf) === 'setStored')) { add('setSelectedCurrency is outside the setStored body'); return; }
      const params = fn.parameters.map((p) => p.name.getText(sf));
      const idx = block.statements.indexOf(stmt);
      const prev = idx > 0 ? block.statements[idx - 1] : null;
      const prevText = prev ? prev.getText(sf).replace(/\s+/g, '') : '';
      if (params.length !== 2 || !/^useTripStore\.getState\(\)\.setActiveTrip\(trip\);?$/.test(prevText)) add('setSelectedCurrency does not directly follow setActiveTrip(trip)');
      if (call.arguments.length !== 1 || call.arguments[0].getText(sf) !== params[1] || params[1] !== 'currency') add('setSelectedCurrency argument is not the second parameter currency');
      if (block.statements.length !== 2) add('setStored body has other statements');
    }
  });
  if (calls !== 1) add(`setSelectedCurrency call count (${calls})`);
  if (settingsUses !== 1) add(`useSettingsStore use count (${settingsUses})`);
  return out;
}

const INTERNAL_PATH = /^\/(?!\/)[A-Za-z0-9_\-/\[\]()]*$/;
const ROUTER_NAV = ['push', 'replace', 'navigate'];
const ROUTER_FREE = ['back', 'canGoBack'];

/**
 * Pro+ の画面の `router` の使い方（独立検品 P4b：`router.push(('mailto:?body=' + query) as never)` で検索語が外へ出る経路を止める）。許すのは：
 *   - `router.back()`・`router.canGoBack()`（引数なし）
 *   - `router.push|replace|navigate(X)`（引数は1つ）。`X` は次のどれかだけ：
 *     ① アプリの中のパスの文字列リテラル（`/` で始まり、2つ目が `/` でない。`:`・`?`・`#`・空白を含まない）
 *     ② `{ pathname: '<①の文字列リテラル>', params: … }`（キーは `pathname`・`params` だけ。展開 `...` なし）
 *     ③ `internalHref(…)` の呼び出し（`screen-flow-core.ts` が検べて、外へ出る値を `/proplus` に替える。ファイルが `screen-flow-core` から import していること）
 * それ以外（式の連結・`as` による型の誤魔化し・変数・三項・別名）は違反。`router` は `router.<名前>` の形でしか使えない（別名・分割代入・`router[...]`・引数に渡す、は違反）
 * @returns {{ rule: 'router', text: string }[]}
 */
export function routerCallViolations(source, fileName = 'x.tsx') {
  const sf = parse(source, fileName);
  const out = [];
  const add = (text) => out.push({ rule: 'router', text: String(text).replace(/\s+/g, ' ').slice(0, 90) });
  const internalHrefImported = importedBindings(source, fileName).some((b) => b.kind === 'import' && b.module === '@/lib/proplus/screen-flow-core' && b.names.includes('internalHref'));
  const isInternalLiteral = (n) => (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && INTERNAL_PATH.test(n.text);
  const okArg = (a) => {
    if (isInternalLiteral(a)) return true;
    if (ts.isObjectLiteralExpression(a)) {
      let pathnameOk = false;
      for (const p of a.properties) {
        if (!ts.isPropertyAssignment(p) || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) return false;
        const key = p.name.text;
        if (key === 'pathname') pathnameOk = isInternalLiteral(p.initializer);
        else if (key !== 'params') return false;
      }
      return pathnameOk;
    }
    return internalHrefImported && ts.isCallExpression(a) && ts.isIdentifier(a.expression) && a.expression.text === 'internalHref' && a.arguments.length === 1;
  };
  walk(sf, (n) => {
    if (!ts.isIdentifier(n) || n.text !== 'router') return;
    const p = n.parent;
    if (ts.isImportSpecifier(p)) {
      if (p.propertyName) add(`import alias: ${p.getText(sf)}`);
      return;
    }
    if (ts.isPropertyAccessExpression(p) && p.expression === n) {
      const name = p.name.text;
      const call = ts.isCallExpression(p.parent) && p.parent.expression === p ? p.parent : null;
      if (call && ROUTER_FREE.includes(name) && call.arguments.length === 0) return;
      if (call && ROUTER_NAV.includes(name) && call.arguments.length === 1 && okArg(call.arguments[0])) return;
      add(call ? call.getText(sf) : p.getText(sf));
      return;
    }
    add(`router used as: ${p.getText(sf)}`);
  });
  return out;
}

/**
 * `openTab`（`components/navigation/open-tab.ts`＝`dismissTo`）の使い方。許すのは、名前のままの import・下タブの中の道（`tabPaths`）の直書きでの呼び出しと、
 * `handoff`（リストの画面）の `openTab(internalHref(h))` 1 回だけ。別名・呼び出さない参照・組み立てた文字列・テンプレート・`as` は止める
 */
export function openTabViolations(source, tabPaths, { handoff = false } = {}, fileName = 'x.tsx') {
  const sf = parse(source, fileName);
  const out = [];
  const add = (node) => out.push({ rule: 'openTab', text: node.getText(sf).replace(/\s+/g, ' ').slice(0, 90) });
  const internalHrefImported = importedBindings(source, fileName).some((b) => b.kind === 'import' && b.module === '@/lib/proplus/screen-flow-core' && b.names.includes('internalHref'));
  let handoffs = 0;
  const isHandoff = (a) =>
    handoff && internalHrefImported && ts.isCallExpression(a) && ts.isIdentifier(a.expression) && a.expression.text === 'internalHref' &&
    a.arguments.length === 1 && ts.isIdentifier(a.arguments[0]) && a.arguments[0].text === 'h' && ++handoffs === 1;
  walk(sf, (n) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && /(^|\/)open-tab(\.ts)?$/.test(n.moduleSpecifier.text)) {
      const bindings = ts.isImportDeclaration(n) && !n.importClause?.name ? n.importClause?.namedBindings : undefined;
      if (!bindings || !ts.isNamedImports(bindings) || bindings.elements.some((e) => e.propertyName || e.name.text !== 'openTab')) add(n);
    }
    if (!ts.isIdentifier(n) || n.text !== 'openTab') return;
    const p = n.parent;
    if (ts.isImportSpecifier(p)) {
      if (p.propertyName) add(p);
      return;
    }
    if (ts.isCallExpression(p) && p.expression === n && p.arguments.length === 1) {
      const [a] = p.arguments;
      if ((ts.isStringLiteral(a) && tabPaths.has(a.text)) || isHandoff(a)) return;
      add(p);
      return;
    }
    add(p);
  });
  return out;
}
