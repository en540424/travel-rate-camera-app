/**
 * UX-02 U1：アプリの中の道の静的な試験。`tsc` は道の書き間違いを見つけない（`typedRoutes` の型のファイルが作業ツリーに無い）。
 * `src/app`・`src/components`・`src/hooks`・`src/lib`・`src/utils` の**全部の文字列**のうち `/英字` か `/(` で始まる物と、`router.*`・`href`・`pathname` を
 * 構文木で集め、`src/app` に画面のファイルが在るかを見る（括弧のフォルダーは道から外す。`/x/…` は外の道の一覧と照らす）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ts = createRequire(import.meta.url)('typescript');
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 画面の道でない文字列（通信の窓口・地図の URL の中身・外の道の頭・添付・写真の置き場のフォルダー、道の頭を比べる文字列） */
const NOT_SCREENS = new Set(['/v1/conversation', '/v1/text/translate', '/v1/itinerary/extract', '/v1/assistant/ask', '/v1/quota', '/maps', '/maps/', '/x/', '/proplus/attachments/', '/calendar/', '/proplus/', '/Documents/']);
/**
 * `router.*` に、その場の文字列でない物を渡している所（式の形）。値の元の文字列は、全部の文字列の検査が見る。
 * 増やす時は、値がどの文字列から来るかを確かめてから足す
 */
const DYNAMIC_ARGUMENTS = [
  'href',
  'internalHref(action.href)',
  'internalHref(href)',
  'internalHref(mapHref)',
  'internalHref(proPlusExitFallback(routeName))',
  'internalHref(r.href)',
  'internalHref(route)',
  'internalHref({ pathname: row.target.pathname, params: row.target.params })',
  'itemExitPathFor(pathname)',
  'row.href',
  'to as Href',
  '{ pathname: TRIP_RECORD_ADD_PATHNAME, params: { tripId: String(trip.id) } }',
  '{ pathname: itemEditPathnameFor(pathname), params: { id: String(item.id) } }',
];

/** `openTab` に、その場の文字列でない物を渡している所（`ファイル 式`）。`router.*` の一覧とは分ける */
const DYNAMIC_OPEN_TAB = [
  'app/proplus/lists.tsx internalHref(h)',
  // 転送の部品。行き先は `<ForwardToTab href>` に直に書いた物だけ（下の試験が、下タブの中の画面かを見る）
  'components/navigation/forward-to-tab.tsx href',
];
/** Pro+ の画面・部品から、下タブの中の道を `push`・`navigate`・`replace` で開いてよい所。下タブが下に在る時にこれで開くと、`(tabs)` が 2 枚になる（`openTab` を使う） */
const PROPLUS_TAB_ROUTES = [
  // 戻る先が無い時（`canGoBack` が偽）だけの出口。下に `(tabs)` が無いので、置き換えて 1 枚
  "components/proplus/proplus-trip-gate.tsx replace /",
];
const proPlusTabRoutes = (scans) =>
  scans.filter((s) => /^(app|components)\/proplus\//.test(s.file)).flatMap((s) => s.routes.filter((r) => TAB_SCREENS.has(r.target.split(/[?#]/)[0])).map((r) => `${s.file} ${r.method} ${r.target}`));

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    return e.isDirectory() ? files(path) : /\.tsx?$/.test(e.name) && !/\.(test|d)\./.test(e.name) ? [path] : [];
  });
const slash = (path) => path.replaceAll('\\', '/');

/** 画面の在る道 */
const SCREENS = new Set(
  files(join(SRC, 'app'))
    .map((f) => slash(relative(join(SRC, 'app'), f)).replace(/(\.(web|ios|android|native))?\.tsx?$/, ''))
    .filter((f) => !/(^|\/)(_layout|\+)/.test(f))
    .map((f) => `/${f.split('/').filter((s) => !/^\(.*\)$/.test(s) && s !== 'index').join('/')}`),
);

/** 下タブの中の画面の道（`openTab` に渡してよい行き先） */
const TAB_SCREENS = new Set(
  files(join(SRC, 'app', '(tabs)'))
    .map((f) => slash(relative(join(SRC, 'app'), f)).replace(/(\.(web|ios|android|native))?\.tsx?$/, ''))
    .filter((f) => !/(^|\/)(_layout|\+)/.test(f))
    .map((f) => `/${f.split('/').filter((s) => !/^\(.*\)$/.test(s) && s !== 'index').join('/')}`),
);

const ROUTER_METHODS = new Set(['push', 'replace', 'navigate', 'dismissTo', 'prefetch']);
const unwrap = (node) => (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) ? unwrap(node.expression) : node);
/** その場で道が分かる形なら、文字列の並び。分からなければ null */
function literalTargets(node) {
  const n = unwrap(node);
  if (ts.isStringLiteralLike(n)) return [n.text];
  if (ts.isConditionalExpression(n)) {
    const [a, b] = [literalTargets(n.whenTrue), literalTargets(n.whenFalse)];
    return a && b ? [...a, ...b] : null;
  }
  if (ts.isObjectLiteralExpression(n)) {
    const pathname = n.properties.find((p) => p.name?.getText() === 'pathname');
    return pathname && ts.isPropertyAssignment(pathname) ? literalTargets(pathname.initializer) : null;
  }
  return null;
}

/** 1 つのファイルから：`paths`＝道らしい文字列、`dynamic`＝その場で分からない `router.*` の引数、`broken`＝確かめようの無い書き方 */
function scan(file, text) {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out = { paths: [], dynamic: [], broken: [], calls: 0, tabTargets: [], tabDynamic: [], routes: [] };
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) && /^\/[A-Za-z(]/.test(node.text)) out.paths.push(node.text);
    // `/proplus/${x}` のように、道の途中が値の形は確かめられない（`?` より後ろの値はよい）
    if (ts.isTemplateExpression(node) && /^\/[A-Za-z(]/.test(node.head.text)) {
      if (node.head.text.includes('?')) out.paths.push(node.head.text);
      else out.broken.push(node.getText());
    }
    let targets = null;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /router$/i.test(node.expression.expression.getText()) && ROUTER_METHODS.has(node.expression.name.text)) {
      out.calls += 1;
      const [argument] = node.arguments;
      targets = literalTargets(argument);
      if (!targets) out.dynamic.push(argument.getText().replace(/\s+/g, ' '));
      else if (['push', 'navigate', 'replace'].includes(node.expression.name.text)) out.routes.push(...targets.map((target) => ({ method: node.expression.name.text, target })));
    }
    // `openTab(…)`（`components/navigation/open-tab.ts`＝`dismissTo`）は、下タブの中の道だけ
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'openTab') {
      const [argument] = node.arguments;
      targets = literalTargets(argument);
      if (!targets) out.tabDynamic.push(argument.getText().replace(/\s+/g, ' '));
      else out.tabTargets.push(...targets);
    }
    if (ts.isJsxAttribute(node) && node.name.getText() === 'href' && node.initializer) {
      targets = literalTargets(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer);
      // `<ForwardToTab href>` は `openTab` へそのまま渡すので、下タブの中の画面だけ
      if (node.parent.parent.tagName?.getText() === 'ForwardToTab') out.tabTargets.push(...(targets ?? [node.getText()]));
    }
    // 相対の道（`'..'`・`'settings'`）は、書き間違いを見分けられないので使わない
    for (const target of targets ?? []) if (!target.startsWith('/')) out.broken.push(target);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return out;
}

/** 画面の無い道（`/x/…` は外の道の一覧に在るか） */
function missing(path, external) {
  if (NOT_SCREENS.has(path)) return false;
  const bare = path.split(/[?#]/)[0];
  if (bare.startsWith('/x/')) return !external.includes(bare.slice(3));
  return bare.includes('(') || !SCREENS.has(bare);
}

const scanned = ['app', 'components', 'hooks', 'lib', 'utils'].flatMap((dir) => files(join(SRC, dir))).map((path) => ({ file: slash(relative(SRC, path)), ...scan(path, readFileSync(path, 'utf8')) }));
/** `lib/deep-link-core.ts` の `EXTERNAL_ROUTES`（外の道の名前と行き先） */
const EXTERNAL = [...readFileSync(join(SRC, 'lib/deep-link-core.ts'), 'utf8').matchAll(/\{ path: '([^']+)', to: '([^']+)'/g)].map(([, path, to]) => ({ path, to }));

test('アプリの中の道は、全部 `src/app` に画面がある（`(tabs)` などの括弧のフォルダーを書いた道は 0）', () => {
  const external = EXTERNAL.map((r) => r.path);
  const bad = scanned.flatMap(({ file, paths }) => paths.filter((p) => missing(p, external)).map((p) => `${file} ${p}`));
  deepEqual(bad.sort(), []);
  // 何も集めずに通る事を防ぐ
  ok(scanned.reduce((n, s) => n + s.calls, 0) >= 90, 'router の呼び出しが集まっていない');
  ok(scanned.reduce((n, s) => n + s.paths.length, 0) >= 120, '道の文字列が集まっていない');
});

test('外からの道（`EXTERNAL_ROUTES`）の行き先は、全部画面がある', () => {
  equal(EXTERNAL.length, 10);
  deepEqual(EXTERNAL.filter((r) => r.to !== '/' && missing(r.to, [])), []);
});

test('その場の文字列でない `router.*` の引数は、一覧の形だけ。確かめようの無い書き方は無い', () => {
  deepEqual([...new Set(scanned.flatMap((s) => s.dynamic))].sort(), [...DYNAMIC_ARGUMENTS].sort());
  deepEqual(scanned.flatMap((s) => s.tabDynamic.map((d) => `${s.file} ${d}`)).sort(), [...DYNAMIC_OPEN_TAB].sort());
  // `lib/deep-link-core.ts` の `/x/` を見る正規表現の外に、途中が値の道は無い
  deepEqual(scanned.flatMap((s) => s.broken.map((b) => `${s.file} ${b}`)), []);
});

test('`openTab` に直に書く行き先は、下タブの中の画面だけ（root の画面へ `dismissTo` しない）', () => {
  const tabs = scanned.flatMap((s) => s.tabTargets.map((t) => `${s.file} ${t}`));
  deepEqual(tabs.filter((x) => !TAB_SCREENS.has(x.split(' ')[1].split(/[?#]/)[0])), []);
  ok(tabs.length >= 2, '呼び出しが集まっていない');
  deepEqual(scan('x.tsx', "openTab('/settings'); openTab({ pathname: '/trip' });").tabTargets.filter((t) => !TAB_SCREENS.has(t)), ['/settings']);
  ok(tabs.includes('app/proplus/index.tsx /trip') && tabs.includes('app/proplus/_layout.tsx /'), '転送の行き先が集まっていない');
  deepEqual(scan('x.tsx', 'const a = <ForwardToTab href="/pro" />;').tabTargets.filter((t) => !TAB_SCREENS.has(t)), ['/pro']);
});

test('Pro+ の画面・部品は、下タブの中の道を `push`・`navigate`・`replace` で開かない（`(tabs)` が 2 枚になる）', () => {
  deepEqual(proPlusTabRoutes(scanned).sort(), [...PROPLUS_TAB_ROUTES].sort());
  const sample = "router.push('/translation'); router.navigate({ pathname: '/trip' }); router.replace(a ? '/history?x=1' : '/pro');";
  deepEqual(proPlusTabRoutes([{ file: 'app/proplus/x.tsx', ...scan('x.tsx', sample) }]), ['app/proplus/x.tsx push /translation', 'app/proplus/x.tsx navigate /trip', 'app/proplus/x.tsx replace /history?x=1']);
});

test('検査そのもの：書き間違い・括弧のフォルダー・条件の両側・`pathname`・`Redirect`・相対の道を見つける', () => {
  const found = scan('x.tsx', "router.push(a ? '/histroy' : '/pro'); router.replace({ pathname: '/(records)/history' }); router.dismissTo('trip'); const r = <Redirect href=\"/nowhere\" />; const t = `/proplus/${x}`; const q = `/histroy?id=${x}`;");
  deepEqual(found.paths.filter((p) => missing(p, [])), ['/histroy', '/(records)/history', '/nowhere', '/histroy?id=']);
  deepEqual(found.broken, ['trip', '`/proplus/${x}`']);
  equal(found.calls, 3);
});

test('`utils/item-route-core.ts` が組み立てる道（`${base}/item-edit` は文字列に出ない）も、全部画面がある', () => {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(join(SRC, 'utils/item-route-core.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('module', 'exports', code)(module, module.exports);
  const { itemEditPathnameFor, itemExitPathFor } = module.exports;
  for (const from of ['/history/item-detail', '/calendar/item-detail', '/proplus/item-detail']) {
    for (const to of [itemEditPathnameFor(from), itemExitPathFor(from)]) ok(!missing(to, []), `${from} → ${to}`);
  }
});
