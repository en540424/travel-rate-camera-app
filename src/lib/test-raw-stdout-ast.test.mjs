/**
 * 試験のプロセスから標準出力へ直接書かないことを、全部の試験ファイル（と試験が読むヘルパー）で構文木で固定する（単位 2）。
 *
 * 背景：node 24 の test runner は、試験の結果のイベントの直後に続く生の標準出力（`console.log`・`process.stdout.write`）を読み違えて、
 * 「Unable to deserialize cloned data」でファイルごと落ちることがある（負荷が高い時だけ起きる）。GX-09・GX-18 は自分の試験を `t.diagnostic` にした。
 * ここは、リポジトリ全体の試験で同じ事故の元を無くす。出力が要る時は `t.diagnostic(...)`（`test('…', (t) => { … })`）を使う。
 *
 * 見る所：`src/**` の全 `.mjs`・`.cjs`（試験とヘルパー）と、`tools/**` の `*.test.mjs`、`src` の試験が import する `src` の外の `.mjs`（`scripts/i18n/*.mjs` など）。`tools/**` のヘルパー（CLI）は対象外（`src` の試験のプロセスでは読み込まれない）。
 *   - `console.log|info|debug|table|dir|dirxml|group|groupCollapsed|groupEnd|count|time|timeEnd|timeLog`（呼ぶ・参照する・`console['log']` の形）
 *   - `console` を値として渡す・変数へ入れる・分割代入する（`const { log } = console`。`console.warn|error|assert|trace` は標準エラー出力なので許す）
 *   - `process` を値として渡す・変数へ入れる（別名：`const p = process; p.stdout.write()`・`f(process)`・`x = process`）。`process.argv` などの普通の使い方は見ない
 *   - `process.stdout`・`process['stdout']`・`process[<文字列の直書きでないキー>]`（`process[k]`）・`import { stdout } from 'node:process'`・`const { stdout } = process`
 *   - `writeSync(1, …)`・`'/dev/stdout'`
 *   - 子プロセスの `stdio` に `'inherit'`（子の出力が親の標準出力へ出る）
 * **守れない範囲**（静的な構文木では追えない。ここでは止めず、起きたら試験の落ち方〔Unable to deserialize〕で気づく。TEST_CHECKLIST.md の「機械的確認」にも書いた）：
 *   - 計算したキーを経由した先（`process[k]`・`console[k]` の形そのものは「式のキー」として見つかるが、`const k = ['std', 'out'].join(''); const w = process[k];` の `w` を後で使う所までは追わない）
 *   - 動的な読み込み（`await import('node:process')` から取り出した `stdout`・`import('node:console')`）・`require('node:process')`
 *   - `Reflect.get(globalThis, 'con' + 'sole')`・`globalThis['console']`・`globalThis.process` を経由する形（例：`globalThis.process.stdout`）
 *   - 別の関数へ渡された先での書き込み（呼ぶ側の引数の `process.stdout` までは見える）
 * 見ない所（例外）：文字列・テンプレートの**中身**（`spawnSync` の子プロセスで走らせる script の文。子の出力は親が pipe で受け取って判定に使う〔親の標準出力へは出ない〕）。
 *   例外の表 `EXCEPTIONS` は、直接実行した時だけ出力するコマンド（`if (process.argv[1] === このファイル)` の中）。表の行が古くなったら（呼び出しが無くなったら）この試験が落ちる。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 標準出力へ書く console の関数（warn・error・assert・trace は標準エラー出力） */
const CONSOLE_STDOUT = new Set(['log', 'info', 'debug', 'table', 'dir', 'dirxml', 'group', 'groupCollapsed', 'groupEnd', 'count', 'time', 'timeEnd', 'timeLog']);
const CONSOLE_STDERR = new Set(['warn', 'error', 'assert', 'trace']);

/** 直接実行した時だけ出力する、試験ではないコマンド（理由つき）。表にあるファイルは、呼び出しが主ガードの中にあることまで確かめる */
const EXCEPTIONS = {
  'scripts/i18n/ja-literals.mjs': '`node scripts/i18n/ja-literals.mjs` で数え直す時だけ出力する（`if (process.argv[1] === このファイル)` の中。試験は scan・countFile などの関数を import するだけ）',
  'src/lib/proplus/hook-freeze.mjs': '`node src/lib/proplus/hook-freeze.mjs` で固定の表を作り直す時だけ出力する（`if (process.argv[1] === このファイル)` の中。試験は FROZEN_HOOK_PATHS を import するだけ）',
};

const DEV_STDOUT = ['', 'dev', 'stdout'].join('/');
const text = (n, sf) => n.getText(sf);
const isId = (n, name) => ts.isIdentifier(n) && n.text === name;
const nameOf = (n) => {
  if (ts.isPropertyAccessExpression(n)) return n.name.text;
  if (ts.isElementAccessExpression(n) && (ts.isStringLiteral(n.argumentExpression) || ts.isNoSubstitutionTemplateLiteral(n.argumentExpression))) return n.argumentExpression.text;
  return null;
};
const isAccess = (n) => ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);

/** ソースの文字列から、標準出力へ書く箇所を探す（行番号と短い説明） */
export function rawStdoutSites(source, fileName = 'x.mjs') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const out = [];
  const add = (n, why) => out.push({ line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, why, node: n });
  const visit = (n) => {
    // console.<stdout の関数>（呼ぶ・参照する・['log']）／ console を値として使う
    if (isId(n, 'console')) {
      const p = n.parent;
      if (isAccess(p) && p.expression === n) {
        const name = nameOf(p);
        if (name === null) add(n, 'console[式]');
        else if (CONSOLE_STDOUT.has(name)) add(p, `console.${name}`);
        else if (!CONSOLE_STDERR.has(name)) add(p, `console.${name}（知らない関数）`);
      } else if (!(ts.isPropertyAssignment(p) && p.name === n) && !(ts.isImportSpecifier(p)) && !ts.isTypeOfExpression(p)) {
        add(n, 'console を値として使う');
      }
    }
    // process を値として使う（`const p = process; p.stdout.write()`・`f(process)`・`x = process`）。名前の位置（`x.process`・`{ process: 1 }`・`const process = …`・import の名前）と、`process.<名前>`・typeof は見ない
    if (isId(n, 'process')) {
      const p = n.parent;
      const isName = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || ts.isImportSpecifier(p) || ts.isBindingElement(p) && (p.name === n || p.propertyName === n)
        || (ts.isVariableDeclaration(p) && p.name === n) || ts.isParameter(p) || ts.isFunctionLike(p) || ts.isTypeOfExpression(p) || ts.isPropertySignature(p) || ts.isQualifiedName(p);
      const isMember = isAccess(p) && p.expression === n;
      if (!isName && !isMember) add(n, 'process を値として使う（別名）');
    }
    // process.stdout / process['stdout']
    if (isAccess(n) && isId(n.expression, 'process') && nameOf(n) === 'stdout') add(n, 'process.stdout');
    // process[式]（キーが文字列の直書きでない：`process[k]`。`console[k]` と同じく、何が取り出されるか分からないので見つける）
    if (ts.isElementAccessExpression(n) && isId(n.expression, 'process') && nameOf(n) === null) add(n, 'process[式]');
    // const { stdout } = process
    if (ts.isVariableDeclaration(n) && ts.isObjectBindingPattern(n.name) && n.initializer && isId(n.initializer, 'process')) {
      for (const e of n.name.elements) if ((e.propertyName ?? e.name).getText(sf) === 'stdout') add(e, '分割代入 { stdout } = process');
    }
    // import { stdout } from 'node:process'
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && /^(node:)?process$/.test(n.moduleSpecifier.text)) {
      const b = n.importClause?.namedBindings;
      if (b && ts.isNamedImports(b)) for (const e of b.elements) if ((e.propertyName ?? e.name).text === 'stdout') add(e, "import { stdout } from 'node:process'");
    }
    // writeSync(1, …)・'/dev/stdout'
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      const fn = ts.isIdentifier(callee) ? callee.text : nameOf(callee);
      if ((fn === 'writeSync' || fn === 'writeFileSync' || fn === 'appendFileSync') && n.arguments[0] && ts.isNumericLiteral(n.arguments[0]) && n.arguments[0].text === '1') add(n, `${fn}(1, …)`);
    }
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text === DEV_STDOUT) add(n, "'/dev/stdout'");
    // stdio: 'inherit'（子プロセスの出力が親の標準出力へ出る）
    if (ts.isPropertyAssignment(n) && (isId(n.name, 'stdio') || (ts.isStringLiteral(n.name) && n.name.text === 'stdio')) && /['"]inherit['"]/.test(text(n.initializer, sf))) add(n, "stdio: 'inherit'");
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { sf, sites: out };
}

function walk(dir, accept, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, accept, out);
    else if (accept(e.name)) out.push(full);
  }
  return out;
}

const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const SRC_FILES = walk(path.join(ROOT, 'src'), (n) => /\.(mjs|cjs)$/.test(n));
const TOOL_TESTS = fs.existsSync(path.join(ROOT, 'tools')) ? walk(path.join(ROOT, 'tools'), (n) => /\.test\.mjs$/.test(n)) : [];
/** 試験が import する、`src` の外の .mjs・.cjs（相対の import だけ。静的な import と、文字列の `import('…')`）。試験のプロセスで読み込まれるので、同じ規則で見る */
function importedOutsideSrc(files) {
  const out = new Set();
  const srcDir = path.join(ROOT, 'src') + path.sep;
  for (const f of files) {
    const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const visit = (n) => {
      let spec = null;
      if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) spec = n.moduleSpecifier.text;
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) spec = n.arguments[0].text;
      if (spec !== null && spec.startsWith('.') && /\.(mjs|cjs)$/.test(spec)) {
        const full = path.resolve(path.dirname(f), spec);
        if (!full.startsWith(srcDir) && fs.existsSync(full) && full.startsWith(ROOT + path.sep)) out.add(full);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return [...out];
}
const SCANNED = [...new Set([...SRC_FILES, ...TOOL_TESTS, ...importedOutsideSrc(SRC_FILES)])].map(rel).sort();

test('全部の試験ファイルとヘルパーが、標準出力へ直接書かない（出力は t.diagnostic）。例外は表の1行だけ', (t) => {
  const testFiles = SCANNED.filter((f) => /\.test\.mjs$/.test(f));
  ok(testFiles.length >= 150, `試験ファイルを全部読んでいる（${testFiles.length}）`);
  ok(SCANNED.length > testFiles.length, 'ヘルパー（試験ではない .mjs）も読んでいる');
  ok(SCANNED.includes('scripts/i18n/ja-literals.mjs') && SCANNED.includes('scripts/i18n/glossary-core.mjs'), '試験が import する src の外の .mjs も読んでいる');
  const found = {};
  for (const f of SCANNED) {
    const { sites } = rawStdoutSites(fs.readFileSync(path.join(ROOT, f), 'utf8'), f);
    if (sites.length > 0) found[f] = sites;
  }
  const unexpected = Object.entries(found).filter(([f]) => !(f in EXCEPTIONS)).map(([f, s]) => `${f}:${s.map((x) => `${x.line} ${x.why}`).join(', ')}`);
  deepEqual(unexpected, [], '標準出力へ直接書いている（t.diagnostic に変える）');
  // 表の行は、まだ要る・主ガードの中だけ
  for (const f of Object.keys(EXCEPTIONS)) {
    ok(SCANNED.includes(f), `表のファイルが無い（古い行）：${f}`);
    ok(found[f]?.length > 0, `表のファイルに呼び出しが無い（古い行）：${f}`);
    for (const s of found[f]) {
      let p = s.node.parent;
      let guarded = false;
      while (p) {
        if (ts.isIfStatement(p)) {
          const c = p.expression.getText(s.node.getSourceFile());
          if (/process\.argv\[1\]/.test(c) && /import\.meta\.url/.test(c)) guarded = true;
        }
        p = p.parent;
      }
      ok(guarded, `${f}:${s.line} は「直接実行した時だけ」の if の中にある`);
    }
  }
  t.diagnostic(`標準出力の直書きの検査：${SCANNED.length} ファイル（試験 ${testFiles.length}）・例外 ${Object.keys(EXCEPTIONS).length}`);
});

test('検出の規則：標準出力へ書く形は全部見つかり、標準エラー出力・文字列の中身・t.diagnostic は見逃さず誤検出もしない', () => {
  const hit = (src) => rawStdoutSites(src).sites.length;
  // 見つかる
  for (const src of [
    "console.log('x');", 'console.info(1);', 'console.debug(1);', 'console.table([]);', 'console.dir({});', 'console.group("g");', 'console.count();', 'console.time("a");', 'console.timeEnd("a");',
    "console['log']('x');", 'console[name]("x");', 'const log = console.log;', 'const { log } = console;', 'const c = console; c.log(1);', 'f(console);',
    "process.stdout.write('x');", "process['stdout'].write('x');", 'const out = process.stdout;', 'const { stdout } = process;', "import { stdout } from 'node:process';",
    "import fs from 'node:fs'; fs.writeSync(1, 'x');", "writeSync(1, 'x');", "fs.writeFileSync('/dev/stdout', 'x');",
    "spawnSync(cmd, args, { stdio: 'inherit' });", "spawn(cmd, args, { stdio: ['ignore', 'inherit', 'pipe'] });",
    // 別名（単位 4・検品）：process・console を値として渡す・変数へ入れる
    'const p = process; p.stdout.write("x");', 'const c = console; c.log("x");', 'const { stdout } = process; stdout.write("x");', 'const { log } = console; log("x");',
    'let p; p = process; p.stdout.write("x");', 'f(process);', 'const o = { p: process };', 'const w = (process).stdout;', 'const { stdout: out } = process;', 'process[k].write("x");', 'const k = "stdout"; process[k].write("x");', 'process[`std${s}`].write("x");', 'process["std" + "out"].write("x");',
    'async () => { console.log(1); };', "test('x', () => { process.stdout.write('y'); });", 'console.foo(1);',
  ]) assert_hit(src, hit(src) > 0);
  // 見つからない（誤検出しない）
  for (const src of [
    "console.warn('x');", "console.error('x');", 'console.assert(true);', 'console.trace();', 'console.warn = () => {};', 'const warn = console.warn; console.warn = warn;',
    "test('x', (t) => { t.diagnostic('y'); });", "const script = `console.log(JSON.stringify({ a: 1 }));`;", "const s = 'process.stdout.write(1)';",
    "spawnSync(cmd, args, { encoding: 'utf8' });", "spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] });", "const consoleLike = { log() {} }; consoleLike.log(1);",
    "const x = { console: 1 };", 'const a = process.argv[1];', 'process.exit(1);', 'process.env.X = "1";', 'const t = typeof process;', 'const o = { process: 1 };', 'x.process = 1;',
    'const process = fake; process.argv;', 'const { process } = obj; process.argv;', 'const { process: p } = obj;', "process['argv'];", 'process[`argv`];', 'process.argv[0];', 'function f(process) { return 1; }', "import { argv } from 'node:process';", 'if (process.argv[1] === fileURLToPath(import.meta.url)) { run(); }', "fs.writeSync(2, 'x');", "writeFileSync('out.txt', 'x');",
  ]) assert_hit(src, hit(src) === 0, false);
  function assert_hit(src, cond, expectFound = true) {
    ok(cond, `${expectFound ? '見つかるはず' : '見つからないはず'}：${src}`);
  }
  // 行番号と説明
  const r = rawStdoutSites("const a = 1;\nconsole.log('x');\n");
  equal(r.sites.length, 1);
  equal(r.sites[0].line, 2);
  equal(r.sites[0].why, 'console.log');
});

test('子プロセスの script の文の中の console.log は、親の標準出力ではないので見ない（スクリプトの文字列は対象外）', () => {
  const src = 'const CHILD = `\nconsole.log(JSON.stringify({ ok: true }));\n`;\nspawnSync(process.execPath, ["-e", CHILD], { encoding: "utf8" });\n';
  equal(rawStdoutSites(src).sites.length, 0);
});
