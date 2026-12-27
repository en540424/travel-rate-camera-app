/**
 * T32「検証用の Build を間違えて審査に出さない」ための検査（scripts/release/）。
 * 一番守る性質：分からない時に「よい」と言わない。
 * 公開の設定を変えたら、決めの表 scripts/release/release-scope.json も直す（下の 1 つ目が見る。承認の有無はここでは見ない）。
 */
import { deepEqual, equal, match, ok, throws } from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

import { checkIpa, openZip, parsePlist } from '../../scripts/release/ipa-lib.mjs';
import { checkBuildNumber, checkReleaseConfig, compareScope, decodeText, FIXED, FIXED_STATEMENTS, gitRunner, readSetting, ROOT, scopeFingerprint, SETTINGS } from '../../scripts/release/release-lib.mjs';
import { run } from '../../scripts/release/report.mjs';

const temps = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'trc-release-'));
  temps.push(dir);
  return dir;
};
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const put = (root, file, text) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const get = (root, file) => readFileSync(join(root, file), 'utf8');
const edit = (root, file, from, to) => {
  const text = get(root, file);
  ok(text.includes(from), `${file} に ${from} がある`);
  put(root, file, text.replace(from, to));
};

/*
 * 以下の試験の土台は、repo の今の値を写さない固定の見本（公開の設定を開ける・版を上げる・Human が承認する、で落ちないように）。
 * repo の実物を見るのは、最初の「決めの表とコードの値が合う」と、最後の命令の合格の 1 件だけ。
 */
const LANGUAGES = ['de', 'en', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'pt', 'th', 'vi', 'zh-Hans', 'zh-Hant'];
const VALUES = {
  SHOW_PRO: true,
  SHOW_PRO_PLUS: false,
  AI_GATEWAY_URL: null,
  SHOW_ITINERARY_IMPORT: false,
  SHOW_AI_ASSISTANT: false,
  AI_CONVERSATION_READY: false,
  AI_VOICE_CAPTURE_READY: false,
  SHOW_MULTILINGUAL_UI: false,
  SHOW_REGIONAL_FORMATS: false,
  FX_RELAY_URL: '',
  OPEN_SPEC_CURRENCIES: ['AUD', 'CAD'],
};
const QA_URL = 'https://qa.example.invalid';
const NEUTRAL = { EXPO_PUBLIC_PRO_PLUS_QA: '0', EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'off' };
const PRODUCTION = { distribution: 'store', autoIncrement: true, env: NEUTRAL, ios: { resourceClass: 'default' } };
const easText = (production = PRODUCTION, cli = {}, url = QA_URL) => JSON.stringify({ cli, build: { production, 'testflight-proplus-qa': { env: { EXPO_PUBLIC_PRO_PLUS_QA: '1', EXPO_PUBLIC_AI_GATEWAY_QA_URL: url } } } });
/** 固定の文の見本は道具の一覧から作る（一覧を直した時に、この試験の土台を直さなくてよい） */
const FIXED_LINES = {};
for (const [name, file, expression] of FIXED) (FIXED_LINES[file] ??= []).push(`export const ${name} = ${expression};`);
for (const [name, file, statement] of FIXED_STATEMENTS) (FIXED_LINES[file] ??= []).push(/^(?:(?:export )?const |export function )/.test(statement) ? statement : `export function ${name}() {\n  ${statement}\n}`);
const devPreview = () => FIXED.find(([name]) => name === 'DEV_PRO_PLUS_PREVIEW')[2];
/** 見本に値の無い設定が足されたら、形に合う「閉じた値」を使う */
const valueOf = (name, shape) => (name in VALUES ? VALUES[name] : { bool: false, url: null, list: ['X'] }[shape]);
const literal = (v) => (Array.isArray(v) ? `[${v.map(literal).join(', ')}]` : typeof v === 'string' ? `'${v}'` : String(v));

function fixture() {
  const root = temp();
  put(root, 'app.json', '{ "expo": { "name": "旅レートカメラ", "version": "1.0.0", "ios": { "bundleIdentifier": "com.estep.travelratecamera" } } }');
  put(root, 'eas.json', easText());
  put(root, 'scripts/release/release-scope.json', JSON.stringify({ version: '1.0.0', humanApproval: { status: '未', by: '', date: '', fingerprint: '' }, allowedExtensions: [], settings: Object.fromEntries(SETTINGS.map(([name, , shape]) => [name, valueOf(name, shape)])) }, null, 1));
  put(root, 'src/config/multilingual-ui-flag.json', '{ "SHOW_MULTILINGUAL_UI": false }');
  for (const file of new Set([...SETTINGS.map(([, f]) => f), ...Object.keys(FIXED_LINES)])) {
    const lines = SETTINGS.filter(([, f]) => f === file).map(([name, , shape]) => `export const ${name} = ${literal(valueOf(name, shape))};`);
    put(root, file, [...lines, ...(FIXED_LINES[file] ?? []), ''].join('\n'));
  }
  for (const lang of LANGUAGES) put(root, `locales/ios/${lang}.json`, '{}');
  return root;
}

const scopeOf = (root) => JSON.parse(get(root, 'scripts/release/release-scope.json'));
const putScope = (root, scope) => put(root, 'scripts/release/release-scope.json', JSON.stringify(scope));
function approve(root, over = {}) {
  const scope = scopeOf(root);
  scope.humanApproval = { status: '済', by: 'えん', date: '2026-12-24', fingerprint: scopeFingerprint(scope), ...over };
  putScope(root, scope);
}

/** git の命令の偽物。上書きしない命令は「きれいで push 済み」。commit の中身は `root` のファイル */
const fakeGit = (over = {}, root = COMMIT) => (args) => {
  const key = args[0] === 'ls-files' && args.includes('--others') ? 'others' : args[0];
  if (key in over) return typeof over[key] === 'string' ? { ok: true, out: over[key] } : { ok: false, out: '' };
  try {
    if (key === 'show') return { ok: true, out: get(root, args[1].slice(args[1].indexOf(':') + 1)) };
    if (key === 'ls-tree') {
      const files = ['src/config', 'src/utils'].flatMap((d) => readdirSync(join(root, d), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(root, join(e.parentPath, e.name)).replaceAll('\\', '/')));
      return { ok: true, out: [...files, ...args.slice(args.indexOf('--') + 1).filter((f) => f.startsWith('app.config.') && existsSync(join(root, f)))].join('\0') };
    }
  } catch {
    return { ok: false, out: '' };
  }
  return { ok: true, out: { status: '', branch: '  origin/main\n', 'ls-files': 'H app.json\0H .env.example\0', others: '', 'cat-file': '' }[key] ?? '' };
};

/** 承認まで済んだ commit の見本。`change` で中身を変える */
function committed(change) {
  const root = fixture();
  approve(root);
  change?.(root);
  return root;
}
const COMMIT = committed();

// ---- 決めの表 ----

test('決めの表とコードの値が合う（公開の設定を変えたら表も直す）', () => {
  deepEqual(compareScope(ROOT).problems, []);
});

test('11 個を 1 つずつ食い違わせると、その名前で落ちる', () => {
  const other = { bool: (v) => !v, url: (v) => (v ? null : 'https://example.invalid'), list: (v) => v.slice(1) };
  for (const [name, , shape] of SETTINGS) {
    const root = fixture();
    const scope = scopeOf(root);
    scope.settings[name] = other[shape](scope.settings[name]);
    putScope(root, scope);
    const { problems } = compareScope(root);
    equal(problems.length, 1, name);
    match(problems[0], new RegExp(`^${name}：`));
  }
});

test('コードの側を変える・写しだけが違う・表に欠けや余り・読めない形は落ちる', () => {
  const cases = [
    ['src/config/fx.ts', "export const FX_RELAY_URL = '';", "export const FX_RELAY_URL = 'https://relay.example/v1';", /FX_RELAY_URL：決め/],
    ['src/config/feature-flags.ts', 'export const SHOW_PRO_PLUS = false;', 'export const SHOW_PRO_PLUS = !__DEV__;', /SHOW_PRO_PLUS：.*読めません/],
    ['src/config/feature-flags.ts', 'export const SHOW_PRO_PLUS = false;', 'export const SHOW_PRO_PLUS = false\n  || true;', /SHOW_PRO_PLUS：.*読めません/],
    ['src/config/multilingual-ui-flag.json', 'false', 'true', /写し/],
    ['scripts/release/release-scope.json', '"SHOW_PRO": true,', '', /SHOW_PRO：release-scope/],
    ['scripts/release/release-scope.json', '"SHOW_PRO": true,', '"SHOW_PRO": true, "SHOW_NEW": true,', /知らない設定 SHOW_NEW/],
    ['scripts/release/release-scope.json', '"SHOW_PRO": true,', '"SHOW_PRO": "true",', /SHOW_PRO：release-scope/],
  ];
  for (const [file, from, to, expected] of cases) {
    const root = fixture();
    edit(root, file, from, to);
    match(compareScope(root).problems.join('\n'), expected, to);
  }
});

test('為替の中継の URL が入っているのに DB 版 8 の守り（HX-1-GUARD）が残っていれば止める。URL が空の間は見ない', () => {
  const guard = 'src/components/db-provider.native.tsx';
  const run = (url, body) => {
    const root = committed((r) => {
      if (url !== '') edit(r, 'src/config/fx.ts', "export const FX_RELAY_URL = '';", `export const FX_RELAY_URL = '${url}';`);
      if (body !== null) put(r, guard, body);
    });
    return checkReleaseConfig({ root, git: fakeGit({}, root) }).problems.filter((p) => p.includes('HX-1'));
  };
  equal(run('', '// HX-1-GUARD: merge の時に外す\n').length, 0);
  equal(run('https://relay.example/v1', '// HX-1-GUARD: merge の時に外す\n').length, 1);
  equal(run('https://relay.example/v1', 'export const x = 1;\n').length, 0);
  equal(run('https://relay.example/v1', null).length, 1, '読めない時は止める');
  // 印の注釈を消しても、守りの実体が残っていれば止める
  for (const body of ['const ALLOW_V8: boolean = false;\n', "import { isV8Allowed } from '@/db/v8-guard-core';\n", 'await migrateDatabase(db, { allowV8: open });\n']) equal(run('https://relay.example/v1', body).length, 1, body);
});

test('直書きの読み方：型の注釈・文字の中の //・コメントの宣言・2 回の宣言', () => {
  equal(readSetting("export const U: string | null = 'https://a.example/x'; // 注\n", 'U'), 'https://a.example/x');
  equal(readSetting('// export const F = true;\nexport const F = false;\n', 'F'), false);
  equal(readSetting('/*\nexport const F = false;\n*/\n', 'F'), undefined);
  equal(readSetting('export const F = false;\nif (x) {\n  export const F = true;\n}\n', 'F'), undefined);
  equal(readSetting('export let F = false;\n', 'F'), undefined);
  equal(readSetting("export const L: readonly string[] = ['A', B];\n", 'L'), undefined);
  deepEqual(readSetting("export const L: readonly string[] = [\n  'A',\n  'B',\n];\n", 'L'), ['A', 'B']);
});

test('許す拡張の一覧：欄が無い・形が違うと落ちる。承認の後で足すと、古い承認は使えない', () => {
  for (const bad of [undefined, null, 'a', [''], [1], ['a', 'a']]) {
    const root = fixture();
    putScope(root, { ...scopeOf(root), allowedExtensions: bad });
    match(compareScope(root).problems.join('\n'), /allowedExtensions/, JSON.stringify(bad));
  }
  const root = committed();
  putScope(root, { ...scopeOf(root), allowedExtensions: [SHARE] });
  const problems = checkReleaseConfig({ root, git: fakeGit({}, root) }).problems;
  equal(problems.length, 1, problems.join('\n'));
  match(problems[0], /承認が無い/);
  deepEqual(compareScope(root).problems, []);
});

// ---- 版を作る前の検査 ----

const config = (root, over) => checkReleaseConfig({ root, git: fakeGit(over, root) }).problems;

test('承認が未の間は不合格。指紋まで合う承認がある時だけ合格', () => {
  const root = fixture();
  let problems = config(root);
  equal(problems.length, 1);
  match(problems[0], /^合っているが、まだ Human の承認が無い/);
  approve(root);
  deepEqual(config(root), []);
  for (const over of [{ status: '未' }, { status: true }, { by: '' }, { by: ' x ' }, { date: '' }, { date: '2026-02-30' }, { date: '2026-13-01' }, { fingerprint: '' }]) {
    approve(root, over);
    match(config(root).join(), /承認が無い/, JSON.stringify(over));
  }
});

test('承認の後で版か値を変えると、前の承認は使えない', () => {
  const root = fixture();
  approve(root);
  edit(root, 'src/config/feature-flags.ts', 'export const SHOW_PRO_PLUS = false;', 'export const SHOW_PRO_PLUS = true;');
  const scope = scopeOf(root);
  scope.settings.SHOW_PRO_PLUS = true;
  putScope(root, scope);
  match(config(root).join(), /承認が無い/);
});

test('版・bundle ID・git の状態・追跡された .env', () => {
  const root = fixture();
  approve(root);
  match(config(root, { status: ' M a.ts\n' }).join(), /未 commit/);
  match(config(root, { status: '?? new.ts\n' }).join(), /未追跡/);
  match(config(root, { status: null }).join(), /git status が失敗/);
  match(config(root, { branch: '' }).join(), /push 済み/);
  match(config(root, { branch: null }).join(), /push 済み/);
  match(config(root, { 'ls-files': null }).join(), /一覧が読めません/);
  match(config(root, { 'ls-files': '' }).join(), /一覧が読めません/);
  for (const name of ['.env', 'sub/.env.local', '.ENV.production', '.env.example.local', '.env.d/key']) match(config(root, { 'ls-files': `H app.json\0H ${name}\0` }).join(), /追跡されています/, name);
  for (const tag of ['S', 'h', 's']) match(config(root, { 'ls-files': `H app.json\0${tag} src/config/fx.ts\0` }).join(), /隠れ/, tag);
  match(config(root, { others: 'src/config/local.ts\0' }).join(), /除外の設定で隠れた/);
  match(config(root, { others: null }).join(), /隠れたファイル/);
  edit(root, 'app.json', '"version": "1.0.0"', '"version": "1.0.1"');
  match(config(root).join(), /版 1\.0\.1/);
  edit(root, 'app.json', '"com.estep.travelratecamera"', '"com.estep.travelratecamera.dev"');
  match(config(root).join(), /bundle ID/);
});

test('requireCommit が無いのは注意（合否に入れない）', () => {
  const root = fixture();
  approve(root);
  const r = checkReleaseConfig({ root, git: fakeGit({}, root) });
  deepEqual(r.problems, []);
  match(r.notes.join(), /requireCommit/);
});

test('本物の git：未追跡と push していない HEAD を見つける', () => {
  const root = fixture();
  approve(root);
  const empty = join(temp(), 'gitconfig');
  writeFileSync(empty, '');
  const saved = { ...process.env };
  // git の hook の中などで入る変数があると、-C を越えて本物の repo に当たる
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete process.env[k];
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' });
  try {
    const g = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });
    const run = () => checkReleaseConfig({ root, git: gitRunner(root) }).problems.join('\n');
    g('init', '-q');
    g('add', '--', 'app.json', 'eas.json', 'locales', 'scripts', 'src');
    g('commit', '-q', '-m', 'x');
    match(run(), /push 済み.*git fetch/);
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    equal(run(), '');
    // 本物の git show・ls-tree で、commit の中身に同じ検査が通る
    const head = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    deepEqual(checkBuildNumber({ list: [row({ gitCommitHash: head })], build: '12', version: '1.0.0', git: gitRunner(root) }).problems, []);
    for (const [set, unset] of [['--skip-worktree', '--no-skip-worktree'], ['--assume-unchanged', '--no-assume-unchanged']]) {
      g('update-index', set, 'src/config/fx.ts');
      match(run(), /隠れ/, set);
      g('update-index', unset, 'src/config/fx.ts');
    }
    put(root, 'src/config/sub/note.ts', 'export const A = 1;\n');
    put(root, 'src/utils/price-reading-spec.android.ts', '');
    g('add', '--', 'src');
    g('commit', '-q', '-m', 'y');
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const second = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const inCommit = checkBuildNumber({ list: [row({ gitCommitHash: second })], build: '12', version: '1.0.0', git: gitRunner(root) }).problems.join('\n');
    for (const text of [run(), inCommit]) {
      match(text, /price-reading-spec\.android\.ts：設定の横のファイル/);
      ok(!text.includes('src/config/sub'), text);
    }
    g('rm', '-q', '--', 'src/utils/price-reading-spec.android.ts');
    g('commit', '-q', '-m', 'z');
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    equal(run(), '');
    put(root, '.git/info/exclude', 'hidden.txt\n');
    put(root, 'hidden.txt', 'x');
    match(run(), /除外の設定で隠れた.*hidden\.txt/s);
    rmSync(join(root, 'hidden.txt'));
    equal(run(), '');
    put(root, 'new.txt', 'x');
    match(run(), /未 commit・未追跡の変更/);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  equal(gitRunner(join(root, 'no-such'))(['status']).ok, false);
});

// ---- 11 個の外の、公開の範囲を変える物 ----

test('固定の文を変える・知らない公開フラグ・横のファイル・production の知らない欄は不合格（直す場所も言う）', () => {
  const add = (file, line) => (root) => put(root, file, `${existsSync(join(root, file)) ? get(root, file) : ''}${line}\n`);
  const cases = [
    ...FIXED.map(([name, file, expression]) => (root) => edit(root, file, `export const ${name} = ${expression};`, `export const ${name} = ${expression} || 1;`)),
    ...FIXED_STATEMENTS.map(([, file, statement]) => (root) => edit(root, file, statement, statement.replace(/;( \})?$/, ' || 1;$1'))),
    add('src/config/limits.ts', 'const x = process.env.Y;'),
    add('src/config/limits.ts', 'let y: boolean = __DEV__;'),
    add('src/config/limits.ts', 'export { a, b };'),
    add('src/config/limits.ts', "export * from './other';"),
    add('src/config/limits.ts', 'export default 1;'),
    add('app.config.ts', ''),
    add('app.config.mjs', ''),
    add('app.config.cjs', ''),
    add('app.config.mts', ''),
    add('app.config.cts', ''),
    add('src/config/feature-flags.ts', 'export const SHOW_NEW_THING = false;'),
    add('src/config/limits.ts', 'export const NEW_GATE_OPEN = a || b;'),
    add('src/config/limits.ts', 'export const paywallOff = true;'),
    add('src/config/limits.ts', 'export const another = __DEV__;'),
    add('src/config/limits.ts', 'export const fromEnv = process.env.X;'),
    add('src/config/feature-flags.native.ts', ''),
    add('src/config/fx.js', ''),
    add('src/config/limits.ios.ts', ''),
    add('src/utils/price-reading-spec.android.ts', ''),
  ];
  cases.forEach((change, i) => {
    const root = fixture();
    put(root, 'src/config/limits.ts', 'export const FREE = 1;\n');
    deepEqual(compareScope(root).problems, [], `case ${i} の前`);
    change(root);
    match(compareScope(root).problems.join('\n'), /release-lib\.mjs|export const で書く|app\.config\.js の代わり/, `case ${i}`);
    // commit の中身でも同じ
    approve(root);
    ok(result([row()], root).problems.length > 0, `case ${i} の commit`);
  });
  for (const production of [
    { ...PRODUCTION, developmentClient: true }, { ...PRODUCTION, distribution: 'internal' }, { ...PRODUCTION, extends: 'development' }, { ...PRODUCTION, channel: 'x' },
    { ...PRODUCTION, ios: { simulator: true } }, { ...PRODUCTION, env: { ...NEUTRAL, TABIRATE_APP_VARIANT: 'dev-isolated' } },
  ]) {
    match(config(committed((r) => put(r, 'eas.json', easText(production)))).join(), /eas\.json の production/, JSON.stringify(production));
  }
});

// ---- Build 番号 ----

const HASH = 'a'.repeat(40);
const row = (over = {}) => ({
  id: 'id-1',
  status: 'FINISHED',
  platform: 'IOS',
  distribution: 'STORE',
  buildProfile: 'production',
  appVersion: '1.0.0',
  appBuildVersion: '12',
  gitCommitHash: HASH,
  isForIosSimulator: false,
  completedAt: '2026-12-24T00:00:00.000Z',
  ...over,
});
const qa = (over = {}) => row({ id: 'id-qa', buildProfile: 'testflight-proplus-qa', appBuildVersion: '11', ...over });
const build = (list, git = fakeGit(), want = '12', version = '1.0.0') => checkBuildNumber({ list, build: want, version, git }).problems;
const result = (list, root) => checkBuildNumber({ list, build: '12', version: '1.0.0', git: fakeGit({}, root) });

test('production と検証用が同じ番号の列に並ぶ：production だけよい', () => {
  const list = [row(), qa(), row({ platform: 'ANDROID' })];
  deepEqual(build(list), []);
  match(build(list, fakeGit(), '11').join(), /buildProfile が production ではありません/);
  match(build(list, fakeGit(), '13').join(), /一覧に無い（もっと前の Build かもしれない/);
  match(build([]).join(), /一覧に無い/);
});

test('番号の頭の 0・数と文字の違い・大文字小文字', () => {
  deepEqual(build([row({ appBuildVersion: 12, status: 'finished', platform: 'ios', distribution: 'store' })], fakeGit(), '012'), []);
  match(build([row(), qa({ appBuildVersion: 12 })]).join(), /2 つあります/);
  match(build([row(), qa({ appBuildVersion: '012' })]).join(), /2 つあります/);
  match(build([row(), qa({ appBuildVersion: '12', appVersion: '1.0' })]).join(), /2 つあります/);
  match(build([row({ appVersion: '1.0' })]).join(), /版の書き方/);
  deepEqual(build([row(), qa({ appBuildVersion: '12', appVersion: '1.1.0' })]), []);
  match(build([row({ appVersion: '1.1.0' })]).join(), /一覧に無い/);
});

test('欄が無い・違う値はどれも不合格', () => {
  for (const key of Object.keys(row())) {
    const r = row();
    delete r[key];
    ok(build([r]).length > 0, `${key} が無い`);
  }
  const bad = [
    { status: 'IN_PROGRESS' }, { status: 'ERRORED' }, { status: 'CANCELED' }, { status: 'NEW' }, { platform: 'ANDROID' },
    { distribution: 'INTERNAL' }, { buildProfile: 'preview' }, { isForIosSimulator: true }, { isForIosSimulator: 'false' },
    { gitCommitHash: 'HEAD' }, { gitCommitHash: HASH.slice(0, 7) },
  ];
  for (const over of bad) ok(build([row(over)]).length > 0, JSON.stringify(over));
});

test('番号か版が読めない別の行があれば不合格（失敗・取り消しの行は除く）', () => {
  for (const over of [{ appBuildVersion: undefined }, { appBuildVersion: '12', appVersion: undefined }, { appBuildVersion: '12a' }, { appBuildVersion: undefined, appVersion: undefined }]) {
    match(build([row(), qa(over)]).join(), /区別できません/, JSON.stringify(over));
  }
  deepEqual(build([row(), qa({ appBuildVersion: undefined, status: 'ERRORED' })]), []);
});

test('commit：repo に無い・中身が読めない・push していない・git の失敗', () => {
  match(build([row()], fakeGit({ 'cat-file': null })).join(), /この repo に在りません/);
  for (const over of [{ show: null }, { show: '{' }, { 'ls-tree': null }, { 'ls-tree': '' }]) ok(build([row()], fakeGit(over)).length > 0, JSON.stringify(over));
  match(build([row()], fakeGit({ branch: '' })).join(), /push 済み.*git fetch/);
  match(build([row()], fakeGit({ branch: null })).join(), /push 済み/);
});

test('commit の中身が決めと違えば不合格（値・写し・版・承認・production の env）', () => {
  const scoped = (change) => (root) => {
    const scope = scopeOf(root);
    change(scope);
    putScope(root, scope);
  };
  const cases = [
    [(r) => edit(r, 'src/config/feature-flags.ts', 'SHOW_PRO_PLUS = false', 'SHOW_PRO_PLUS = true'), /SHOW_PRO_PLUS：決め（scripts\/release\/release-scope\.json）/],
    [(r) => edit(r, 'src/config/multilingual-ui-flag.json', 'false', 'true'), /写し/],
    [scoped((s) => (s.humanApproval.status = '未')), /承認が無い/],
    [scoped((s) => (s.settings.SHOW_PRO = false)), /SHOW_PRO：/],
    [(r) => edit(r, 'app.json', '1.0.0', '1.0.1'), /版 1\.0\.1/],
    [scoped((s) => (s.version = '1.0.1')), /版/],
    [(r) => edit(r, 'src/config/feature-flags.ts', `DEV_PRO_PLUS_PREVIEW = ${devPreview()};`, 'DEV_PRO_PLUS_PREVIEW = Boolean(1);'), /DEV_PRO_PLUS_PREVIEW/],
    [(r) => rmSync(join(r, 'scripts/release/release-scope.json')), /release-scope\.json が読めません/],
  ];
  for (const [change, expected] of cases) match(result([row()], committed(change)).problems.join('\n'), expected);
  // 版も承認も commit の中では合っていても、指定の版と違えば不合格
  const other = committed((r) => {
    edit(r, 'app.json', '1.0.0', '1.0.1');
    scoped((s) => (s.version = '1.0.1'))(r);
    approve(r);
  });
  match(result([row()], other).problems.join(), /--version/);
  for (const env of [undefined, {}, { ...NEUTRAL, EXPO_PUBLIC_PRO_PLUS_QA: '1' }, { ...NEUTRAL, EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'https://x.example' }, { EXPO_PUBLIC_PRO_PLUS_QA: '0' }]) {
    match(result([row()], committed((r) => put(r, 'eas.json', easText({ ...PRODUCTION, env })))).problems.join(), /eas\.json の production/, JSON.stringify(env));
  }
});

test('requireCommit が無い commit は、合格でも目立つ注意を出す', () => {
  const without = result([row()], COMMIT);
  deepEqual(without.problems, []);
  match(without.warnings.join(), /未 commit の変更が入っていない証拠ではない（E10）/);
  const withIt = result([row()], committed((r) => put(r, 'eas.json', easText(PRODUCTION, { requireCommit: true }))));
  deepEqual(withIt.warnings, []);
  match(withIt.notes.join(), /確かめた/);
});

test('STORE の行がちょうど 1 つなら、内部配布・失敗・取り消しの同じ番号は注意にする', () => {
  const dev = (over) => qa({ appBuildVersion: '12', buildProfile: 'development', distribution: 'INTERNAL', ...over });
  for (const other of [qa({ appBuildVersion: '12', isForIosSimulator: true, distribution: 'SIMULATOR' }), qa({ appBuildVersion: '12', isForIosSimulator: true }), qa({ appBuildVersion: undefined, distribution: 'SIMULATOR' }), dev(), qa({ appBuildVersion: '12', status: 'ERRORED' }), qa({ appBuildVersion: '12', status: 'CANCELED' }), dev({ appBuildVersion: undefined })]) {
    const r = result([row(), other], COMMIT);
    deepEqual(r.problems, [], JSON.stringify(other));
    ok(r.notes.length > 0);
  }
  match(build([dev()]).join(), /内部配布・シミュレーター用・失敗・取り消し/);
  match(build([row({ isForIosSimulator: true })]).join(), /内部配布・シミュレーター用/);
  match(build([row({ status: 'ERRORED' }), dev()]).join(), /内部配布・シミュレーター用・失敗・取り消し/);
  match(build([row(), qa({ appBuildVersion: '12' }), dev()]).join(), /2 つあります/);
  match(build([row(), qa({ appBuildVersion: '12', distribution: undefined })]).join(), /2 つあります/);
});

test('一覧がちょうど 10 件か 50 件なら、続きがあるかもしれないと言う', () => {
  const fill = (n) => [row(), ...Array.from({ length: n - 1 }, (_, i) => qa({ appBuildVersion: String(100 + i) }))];
  for (const n of [10, 50]) match(result(fill(n), COMMIT).notes.join(), new RegExp(`${n} 件.*--app-build-version 12`));
  for (const n of [9, 11, 49]) ok(!result(fill(n), COMMIT).notes.join().includes('件です'), String(n));
});

test('一覧や指定の形が違う・文字の形', () => {
  ok(build({ builds: [row()] }).length > 0);
  ok(build([row(), null]).length > 0);
  ok(build([row()], fakeGit(), 'abc').length > 0);
  ok(build([row()], fakeGit(), '12', '').length > 0);
  const text = JSON.stringify([row({ gitCommitMessage: '日本語' })]);
  for (const buf of [Buffer.from(text), Buffer.from(`\ufeff${text}`), Buffer.from(`\ufeff${text}`, 'utf16le')]) equal(decodeText(buf), text);
  throws(() => decodeText(Buffer.from([0x5b, 0x93, 0xfa, 0x5d])));
});

// ---- ipa ----

function zip(files, { method = 8 } = {}) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content);
    const packed = method === 8 ? deflateRawSync(data) : data;
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc32(data), 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(local, n, packed);
    central.push(c, n);
    offset += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const xml = (v) =>
  typeof v === 'string'
    ? `<string>${v.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>`
    : typeof v === 'boolean'
      ? `<${v}/>`
      : Array.isArray(v)
        ? `<array>${v.map(xml).join('')}</array>`
        : `<dict>${Object.entries(v).map(([k, x]) => `<key>${k}</key>${xml(x)}`).join('')}</dict>`;
const xmlPlist = (v) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${xml(v)}\n</plist>\n`;

/** bplist00 の小さい書き手（文字・真偽・配列・dict） */
function binaryPlist(value) {
  const objects = [];
  const head = (type, n) => (n < 15 ? [(type << 4) | n] : [(type << 4) | 15, 0x11, n >> 8, n & 255]);
  const add = (v) => {
    const i = objects.push(null) - 1;
    if (typeof v === 'boolean') objects[i] = Buffer.from([v ? 9 : 8]);
    else if (typeof v === 'string') {
      const wide = /[^\x00-\x7f]/.test(v);
      objects[i] = Buffer.concat([Buffer.from(head(wide ? 6 : 5, v.length)), wide ? Buffer.from(v, 'utf16le').swap16() : Buffer.from(v)]);
    } else {
      const list = Array.isArray(v);
      const refs = (list ? v : [...Object.keys(v), ...Object.values(v)]).map(add);
      objects[i] = Buffer.from([...head(list ? 10 : 13, list ? refs.length : refs.length / 2), ...refs]);
    }
    return i;
  };
  add(value);
  const offsets = [];
  let at = 8;
  for (const o of objects) {
    offsets.push(at >> 8, at & 255);
    at += o.length;
  }
  const trailer = Buffer.alloc(32);
  trailer[6] = 2;
  trailer[7] = 1;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(BigInt(at), 24);
  return Buffer.concat([Buffer.from('bplist00'), ...objects, Buffer.from(offsets), trailer]);
}

const APP = 'Payload/app.app/';
const SHARE = 'com.estep.travelratecamera.share';
const BASE = fixture();
const info = (over = {}) => ({
  CFBundleIdentifier: 'com.estep.travelratecamera',
  CFBundleShortVersionString: '1.0.0',
  CFBundleVersion: '12',
  CFBundleDisplayName: '旅レートカメラ',
  CFBundleExecutable: 'app',
  ...over,
});
/** 署名の権利を持つ実行ファイルの見本（`checkPushEntitlement` が読める形） */
const SIGNED = '<key>application-identifier</key>';
function ipa({ plist = info(), encode = binaryPlist, appConfig = { extra: {} }, bundle = 'hermes', extra = [], method } = {}) {
  const files = [[`${APP}Info.plist`, encode(plist)]];
  if (appConfig !== null) files.push([`${APP}EXConstants.bundle/app.config`, typeof appConfig === 'string' ? appConfig : JSON.stringify(appConfig)]);
  if (bundle !== null) files.push([`${APP}main.jsbundle`, bundle]);
  // 束ごとの署名の済んだ実行ファイル。試験が同じ path を渡した時はそちらを使う
  const given = new Set(extra.map(([name]) => name));
  const executables = [[`${APP}app`, SIGNED], ...extra.flatMap(([name]) => (/\.(?:appex|app)\/Info\.plist$/i.test(name) ? [[name.replace(/Info\.plist$/, 'x'), SIGNED]] : []))];
  return zip([...files, ...extra, ...executables.filter(([name]) => !given.has(name))], { method });
}
const inspect = (buf, root = BASE) => checkIpa({ buf, root });

test('正しい ipa は二進でも XML でもよい（値も読める）', () => {
  for (const encode of [binaryPlist, xmlPlist]) {
    const r = inspect(ipa({ encode, plist: info({ UIBackgroundModes: [] }) }));
    deepEqual(r.problems, []);
    equal(r.info.CFBundleDisplayName, '旅レートカメラ');
    equal(r.info.CFBundleVersion, '12');
  }
  deepEqual(parsePlist(binaryPlist({ a: 'x'.repeat(300), 'b&<': [true, false] })), { a: 'x'.repeat(300), 'b&<': [true, false] });
  deepEqual(parsePlist(Buffer.from(xmlPlist({ 'k&amp;': 'a&<b' }))), { 'k&': 'a&<b' });
});

test('plist の値が違う・無いと不合格', () => {
  const bad = [
    info({ CFBundleIdentifier: 'com.estep.travelratecamera.dev' }),
    info({ CFBundleDisplayName: 'DEV旅レート' }),
    info({ CFBundleShortVersionString: '0.9.0' }),
    info({ CFBundleVersion: '' }),
    info({ CFBundleLocalizations: ['ja', 'en'] }),
    info({ UIBackgroundModes: ['audio'] }),
  ];
  for (const key of Object.keys(info())) {
    const p = info();
    delete p[key];
    bad.push(p);
  }
  for (const plist of bad) for (const encode of [binaryPlist, xmlPlist]) ok(inspect(ipa({ plist, encode })).problems.length > 0, JSON.stringify(plist));
});

test('言語：閉じている時は宣言も lproj も無い。開いた時は 13 言語の lproj がそろい、宣言は無いか 13 言語', () => {
  for (const lang of ['en', 'ja']) match(inspect(ipa({ extra: [[`${APP}${lang}.lproj/InfoPlist.strings`, 'x']] })).problems.join(), /InfoPlist\.strings/);
  match(inspect(ipa({ plist: info({ CFBundleLocalizations: ['ja'] }) })).problems.join(), /言語の宣言/);
  const root = fixture();
  const scope = scopeOf(root);
  scope.settings.SHOW_MULTILINGUAL_UI = true;
  putScope(root, scope);
  const lproj = (list) => list.map((l) => [`${APP}${l}.lproj/InfoPlist.strings`, 'x']);
  const check = (localizations, list) => inspect(ipa({ plist: localizations ? info({ CFBundleLocalizations: localizations }) : info(), extra: lproj(list) }), root).problems;
  deepEqual(check(undefined, LANGUAGES), []);
  deepEqual(check(LANGUAGES, LANGUAGES), []);
  for (const [localizations, list] of [[undefined, []], [LANGUAGES, []], [undefined, LANGUAGES.slice(1)], [undefined, [...LANGUAGES, 'ar']], [['ja'], LANGUAGES], [LANGUAGES.slice(1), LANGUAGES]]) {
    ok(check(localizations, list).length > 0, JSON.stringify([localizations, list]));
  }
});

test('埋め込みの設定と JS の束', () => {
  match(inspect(ipa({ appConfig: { extra: { appVariant: 'dev-isolated' } } })).problems.join(), /appVariant/);
  ok(inspect(ipa({ appConfig: '{' })).problems.length > 0);
  ok(inspect(ipa({ appConfig: 'null' })).problems.length > 0);
  const none = inspect(ipa({ appConfig: null }));
  deepEqual(none.problems, []);
  match(none.notes.join(), /app\.config はありません/);
  match(inspect(ipa({ bundle: null })).problems.join(), /main\.jsbundle/);
  for (const bundle of [`..${QA_URL}..`, Buffer.from(QA_URL, 'utf16le')]) match(inspect(ipa({ bundle })).problems.join(), /束に見つかった/);
  match(inspect(ipa()).notes.join(), /見つからない/);
  for (const url of ['off', null]) {
    const root = fixture();
    put(root, 'eas.json', easText(PRODUCTION, {}, url));
    match(inspect(ipa(), root).problems.join(), /接続先が読めない/);
  }
  const adhoc = inspect(ipa({ extra: [[`${APP}embedded.mobileprovision`, 'junk<key>ProvisionedDevices</key>junk']] }));
  match(adhoc.problems.join(), /ad hoc/);
  deepEqual(inspect(ipa({ extra: [[`${APP}embedded.mobileprovision`, 'store']] })).problems, []);
});

test('壊れた zip・不審な名前・大きすぎる物・2 つの app', () => {
  const good = ipa();
  const broken = Buffer.from(good);
  broken[30 + `${APP}Info.plist`.length + 4] ^= 0xff;
  // 無圧縮の中身の 1 byte 違い（CRC だけが見つける）
  const flipped = zip([[`${APP}Info.plist`, binaryPlist(info())], [`${APP}main.jsbundle`, 'hermes'], [`${APP}app`, SIGNED]], { method: 0 });
  deepEqual(inspect(flipped).problems, []);
  flipped[flipped.indexOf('hermes')] ^= 1;
  const huge = Buffer.from(good);
  huge.writeUInt32LE(0x7fffffff, huge.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24);
  const cases = [
    broken,
    flipped,
    huge,
    good.subarray(0, good.length - 1),
    good.subarray(10),
    Buffer.concat([good, Buffer.from('x')]),
    Buffer.from('not a zip'),
    Buffer.alloc(0),
    ipa({ extra: [['Payload/../x', 'x']] }),
    ipa({ extra: [['/abs', 'x']] }),
    ipa({ extra: [['a\\b', 'x']] }),
    ipa({ extra: [[`${APP}Info.plist`, binaryPlist(info())]] }),
    zip([['x', 'y']]),
  ];
  cases.forEach((buf, i) => ok(inspect(buf).problems.length > 0, `case ${i}`));
  // 2 つ目の app は、署名の権利が読めない事とは別の理由で落ちる
  const second = inspect(ipa({ extra: [['Payload/two.app/Info.plist', binaryPlist(info())], ['Payload/two.app/app', SIGNED]] })).problems.join();
  ok(second.length > 0);
  ok(!second.includes('署名の権利'), second);
  deepEqual(inspect(zip([[`${APP}Info.plist`, binaryPlist(info())], [`${APP}main.jsbundle`, 'x'], [`${APP}app`, SIGNED]], { method: 0 })).problems, []);
  throws(() => openZip(good).read(`${APP}Info.plist`, 4), /大きすぎ/);
});

test('壊れた plist は読まない', () => {
  const loop = binaryPlist(['a']);
  loop[9] = 0; // 配列が自分を指す
  throws(() => parsePlist(loop));
  throws(() => parsePlist(binaryPlist({ a: 'b' }).subarray(0, 30)));
  throws(() => parsePlist(Buffer.from('<plist><dict><key>a</key><string>1</string><key>a</key><string>2</string></dict></plist>')), /key/);
  throws(() => parsePlist(Buffer.from('<plist><dict><key>a</key><string>1</string></plist>')));
  throws(() => parsePlist(Buffer.from('<plist><string>a</string></plist>')), /dict/);
});

const ext = (path, id, over = {}) => [`${path}Info.plist`, binaryPlist({ CFBundleIdentifier: id, CFBundleShortVersionString: '1.0.0', CFBundleVersion: '12', CFBundleExecutable: 'x', ...over })];
const allowing = (...ids) => {
  const root = fixture();
  putScope(root, { ...scopeOf(root), allowedExtensions: ids });
  return root;
};

test('拡張：許す一覧が空の時は、どこに在っても不合格（名前を並べる）', () => {
  const paths = ['PlugIns/Share.appex/', 'Watch/W.app/', 'Extensions/E.appex/', 'AppClips/C.app/', 'plugins/share.APPEX/', 'PlugIns/A.appex/PlugIns/B.appex/', 'Other/D.appex/', 'Watch/W.app/PlugIns/Widget.appex/'];
  for (const path of paths) {
    match(inspect(ipa({ extra: [ext(`${APP}${path}`, SHARE)] })).problems.join(), /許していない拡張/, path);
    match(inspect(ipa({ extra: [[`${APP}${path}binary`, 'x']] })).problems.join(), /Info\.plist/, path);
  }
  const two = inspect(ipa({ extra: [ext(`${APP}PlugIns/One.appex/`, 'a.one'), ext(`${APP}PlugIns/Two.appex/`, 'a.two')] })).problems.join();
  match(two, /One\.appex.*a\.one[\s\S]*Two\.appex.*a\.two/);
  for (const loose of ['PlugIns/x.bundle/a', 'Watch/a', 'extensions/a', 'AppClips/x.appex']) match(inspect(ipa({ extra: [[`${APP}${loose}`, 'x']] })).problems.join(), /拡張の置き場/, loose);
  deepEqual(inspect(ipa({ extra: [[`${APP}PlugIns/`, ''], [`${APP}Frameworks/x.framework/x`, 'x']] })).problems, []);
  // 本体の外の束と、フォルダーの項目だけの束も見る
  match(inspect(ipa({ extra: [['Payload/two.app/x', 'x']] })).problems.join(), /Info\.plist が読めません：Payload\/two\.app\//);
  match(inspect(ipa({ extra: [ext('Extra/three.app/', 'a.three')] })).problems.join(), /許していない拡張.*Extra\/three\.app\/.*a\.three/);
  match(inspect(ipa({ extra: [[`${APP}PlugIns/A.appex/`, '']] })).problems.join(), /Info\.plist が読めません：.*A\.appex/);
});

test('拡張：一覧の物だけを許す。一覧に在るのに無い・大文字小文字の違い・読めない Info.plist・同じ ID が 2 つは不合格', () => {
  const root = allowing(SHARE);
  const share = ext(`${APP}PlugIns/Share.appex/`, SHARE);
  deepEqual(inspect(ipa({ extra: [share] }), root).problems, []);
  match(inspect(ipa(), root).problems.join(), /ipa にありません.*travelratecamera\.share/);
  match(inspect(ipa({ extra: [ext(`${APP}PlugIns/Share.appex/`, SHARE.toUpperCase())] }), root).problems.join(), /許していない拡張/);
  match(inspect(ipa({ extra: [share, ext(`${APP}PlugIns/Share.appex/PlugIns/In.appex/`, 'a.in')] }), root).problems.join(), /In\.appex.*a\.in/);
  match(inspect(ipa({ extra: [share, ext(`${APP}Extensions/Copy.appex/`, SHARE)] }), root).problems.join(), /2 つ/);
  for (const plist of ['broken', binaryPlist({}), binaryPlist({ CFBundleIdentifier: ['x'] })]) {
    const problems = inspect(ipa({ extra: [share, [`${APP}PlugIns/Bad.appex/Info.plist`, plist]] }), root).problems.join();
    match(problems, /Bad\.appex/);
  }
  const broken = fixture();
  putScope(broken, { ...scopeOf(broken), allowedExtensions: undefined });
  match(inspect(ipa(), broken).problems.join(), /allowedExtensions/);
});

test('App Group の権限：拡張が無い時だけ参考に書く（不合格にしない）', () => {
  const KEY = '<key>com.apple.security.application-groups</key>';
  const plist = info({ CFBundleExecutable: 'app' });
  for (const file of ['embedded.mobileprovision', 'app']) {
    const r = inspect(ipa({ plist, extra: [[`${APP}${file}`, `junk${KEY}junk${file === 'app' ? SIGNED : ''}`]] }));
    deepEqual(r.problems, []);
    match(r.notes.join(), /application-groups/, file);
  }
  ok(!inspect(ipa({ plist })).notes.join().includes('application-groups'));
  const shared = inspect(ipa({ extra: [ext(`${APP}PlugIns/Share.appex/`, SHARE), [`${APP}embedded.mobileprovision`, KEY]] }), allowing(SHARE));
  ok(!shared.notes.join().includes('application-groups'));
  // 読めなくても止めない（壊せるように無圧縮）
  const bad = ipa({ plist, extra: [[`${APP}app`, 'executable-bytes']], method: 0 });
  const at = bad.indexOf('executable-bytes');
  ok(at >= 0);
  bad[at] ^= 1;
  const r = inspect(bad);
  // 実行ファイルが読めないと署名の権利も読めないので、そちらでは不合格
  equal(r.problems.length, 1);
  match(r.problems.join(), /署名の権利が読めない/);
  match(r.notes.join(), /app が読めないので、App Group の権限は見ていません/);
});

test('許した拡張の版と Build 番号は本体と同じ。違う・無いは不合格（文字列どうしで比べる）', () => {
  const root = allowing(SHARE);
  const check = (over, plist) => inspect(ipa({ plist, extra: [ext(`${APP}PlugIns/Share.appex/`, SHARE, over)] }), root).problems;
  deepEqual(check({}), []);
  for (const key of ['CFBundleVersion', 'CFBundleShortVersionString']) {
    for (const value of ['1', ['12']]) match(check({ [key]: value }).join(), new RegExp(`本体と違います.*Share\\.appex.*${key}`), `${key} ${value}`);
    const missing = { CFBundleIdentifier: SHARE, CFBundleShortVersionString: '1.0.0', CFBundleVersion: '12' };
    delete missing[key];
    match(inspect(ipa({ extra: [[`${APP}PlugIns/Share.appex/Info.plist`, binaryPlist(missing)]] }), root).problems.join(), new RegExp(key));
  }
});

// ---- 命令の終了コード ----

test('命令は、引数なし・読めないファイル・余分な引数で終了コード 1', () => {
  const dir = temp();
  put(dir, 'broken.json', '{');
  put(dir, 'empty.json', '[]');
  const cli = (name, ...args) => spawnSync(process.execPath, [join(ROOT, 'scripts/release', name), ...args], { encoding: 'utf8' });
  const cases = [
    ['check-build-number.mjs'],
    ['check-build-number.mjs', join(dir, 'broken.json'), '--build', '1', '--version', '1.0.0'],
    ['check-build-number.mjs', join(dir, 'empty.json'), '--build', '1', '--version', '1.0.0'],
    ['check-build-number.mjs', join(dir, 'empty.json'), '--build', '1', '--build', '2', '--version', '1.0.0'],
    ['check-release-config.mjs', '--force'],
    ['check-ipa.mjs'],
    ['check-ipa.mjs', join(dir, 'none.ipa')],
    ['check-ipa.mjs', join(dir, 'broken.json')],
  ];
  for (const [name, ...args] of cases) {
    const r = cli(name, ...args);
    equal(r.status, 1, `${name} ${args.join(' ')}`);
    match(r.stdout, /不合格/);
  }
  // 命令は repo の実物を読むので、合格の見本は今の版・名前・言語の公開に合わせて作る
  const app = JSON.parse(get(ROOT, 'app.json')).expo;
  const real = JSON.parse(get(ROOT, 'scripts/release/release-scope.json'));
  const open = real.settings.SHOW_MULTILINGUAL_UI;
  const plist = info({ CFBundleShortVersionString: app.version, CFBundleDisplayName: app.name, ...(open ? { CFBundleLocalizations: LANGUAGES } : {}) });
  const extra = open ? LANGUAGES.map((l) => [`${APP}${l}.lproj/InfoPlist.strings`, 'x']) : [];
  extra.push(...real.allowedExtensions.map((id, n) => ext(`${APP}PlugIns/${n}.appex/`, id, { CFBundleShortVersionString: app.version })));
  writeFileSync(join(dir, 'good.ipa'), ipa({ plist, extra }));
  equal(cli('check-ipa.mjs', join(dir, 'good.ipa')).status, 0);
  // 署名の権利が読めないだけでも、終了コードは 1
  writeFileSync(join(dir, 'unsigned.ipa'), ipa({ plist, extra: [...extra, [`${APP}app`, 'no entitlements here']] }));
  const unsigned = cli('check-ipa.mjs', join(dir, 'unsigned.ipa'));
  equal(unsigned.status, 1);
  match(unsigned.stdout, /署名の権利が読めない/);
});

test('合格でも warnings は画面に目立つ形で出る。problems があれば合格の文を出さない', async () => {
  const printed = [];
  const print = (line) => printed.push(line);
  const before = process.exitCode;
  await run(() => ({ problems: [], notes: [], warnings: ['証拠ではない'] }), '合格', print);
  const passed = { code: process.exitCode, text: printed.splice(0).join('\n') };
  await run(() => ({ problems: ['だめ'], notes: [] }), '合格', print);
  const failed = { code: process.exitCode, text: printed.join('\n') };
  process.exitCode = before;
  equal(passed.code, 0);
  match(passed.text, /合格\n[\s\S]*注意[\s\S]*証拠ではない/);
  equal(failed.code, 1);
  ok(!failed.text.includes('合格：') && !/^合格$/m.test(failed.text));
});

test('承認の後で道具の固定の一覧を変えると、古い承認は使えない', async () => {
  const lib = readFileSync(join(ROOT, 'scripts/release/release-lib.mjs'), 'utf8').replace(/\r\n/g, '\n');
  const flags = 'src/config/feature-flags.ts';
  const cases = [
    // 新しい公開フラグを作って、一覧に足す（名前は、実際には作らない物）
    [(r) => put(r, flags, `${get(r, flags)}export const SHOW_RELEASE_CHECK_SAMPLE = true;\n`), /export const FIXED = \[\n/, "export const FIXED = [\n  ['SHOW_RELEASE_CHECK_SAMPLE', FLAGS, 'true'],\n"],
    // 固定の式をコードと一覧の両方で変える
    [(r) => edit(r, flags, `DEV_PRO_PLUS_PREVIEW = ${devPreview()};`, 'DEV_PRO_PLUS_PREVIEW = Boolean(1);'), /\['DEV_PRO_PLUS_PREVIEW', FLAGS, [^\]]*\]/, "['DEV_PRO_PLUS_PREVIEW', FLAGS, 'Boolean(1)']"],
  ];
  for (const [change, from, to] of cases) {
    match(lib, from);
    const tool = temp();
    put(tool, 'scripts/release/release-lib.mjs', lib.replace(from, () => to));
    const next = await import(pathToFileURL(join(tool, 'scripts/release/release-lib.mjs')).href);
    const root = committed();
    change(root);
    const { problems } = next.checkReleaseConfig({ root, git: fakeGit({}, root) });
    equal(problems.length, 1, problems.join('\n'));
    match(problems[0], /承認が無い.*その commit から Build を作る/);
  }
});

test('requireCommit が true でない・commit の src/utils の横のファイル・BOM つきの commit', () => {
  for (const requireCommit of [false, 'true', 1]) {
    const r = result([row()], committed((root) => put(root, 'eas.json', easText(PRODUCTION, { requireCommit }))));
    deepEqual(r.problems, []);
    match(r.warnings.join(), /E10/, String(requireCommit));
  }
  match(result([row()], committed((r) => put(r, 'src/utils/price-reading-spec.native.ts', ''))).problems.join(), /price-reading-spec\.native\.ts/);
  const bom = committed((root) => {
    for (const file of ['eas.json', 'app.json', 'scripts/release/release-scope.json', 'src/config/multilingual-ui-flag.json', 'src/config/feature-flags.ts']) put(root, file, `\ufeff${get(root, file)}`);
  });
  deepEqual(result([row()], bom).problems, []);
});

test('値札の読み取りの入口：実物の extract-prices.ts は固定の式と合い、通貨を直接足す・外す・横のファイルは不合格', () => {
  const file = 'src/utils/extract-prices.ts';
  const real = get(ROOT, file).replace(/\r\n/g, '\n');
  const check = (change) => {
    const root = fixture();
    put(root, file, change(real));
    return compareScope(root).problems.join('\n');
  };
  equal(check((s) => s), '');
  const line = "'USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY',\n  ...OPEN_SPEC_CURRENCIES,";
  ok(real.includes(line));
  for (const to of ["'USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY', 'IDR',\n  ...OPEN_SPEC_CURRENCIES,", "'USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY',"]) {
    match(check((s) => s.replace(line, to)), /OCR_PRICE_READING_CURRENCIES/);
  }
  // 一覧から Set にする文と、入口の判定の本体
  for (const [from, to, name] of [
    ['new Set(OCR_PRICE_READING_CURRENCIES);', "new Set([...OCR_PRICE_READING_CURRENCIES, 'IDR']);", /OCR_PRICE_READING_SET/],
    ["return typeof currency === 'string' && OCR_PRICE_READING_SET.has(currency);", "return currency === 'IDR' || (typeof currency === 'string' && OCR_PRICE_READING_SET.has(currency));", /ocrPriceReadingEnabled/],
  ]) {
    ok(real.includes(from), from);
    match(check((s) => s.replace(from, to)), name);
  }
  const side = fixture();
  put(side, file, real);
  put(side, 'src/utils/extract-prices.native.ts', '');
  match(compareScope(side).problems.join('\n'), /extract-prices\.native\.ts/);
});

test('プッシュ通知の印（aps-environment）：署名の権利の形があれば不合格。プロファイルだけは参考。文字の名前だけでは落とさない', () => {
  const KEY = '<key>aps-environment</key>';
  const signed = '<key>application-identifier</key>';
  const plist = info({ CFBundleExecutable: 'app' });
  const check = (files, over = {}) => inspect(ipa({ plist, extra: files, ...over }));
  const bad = check([[`${APP}app`, `junk${signed}${KEY}<string>production</string>`]]);
  match(bad.problems.join(), /aps-environment/);
  equal(bad.problems.length, 1);
  // expo-application などは、プロファイルを読むために名前の文字を持つ
  const ok1 = check([[`${APP}app`, `junk aps-environment junk${signed}`]]);
  deepEqual(ok1.problems, []);
  ok(!ok1.notes.join().includes('aps-environment'), ok1.notes.join());
  const profile = check([[`${APP}app`, signed], [`${APP}embedded.mobileprovision`, `junk${KEY}junk`]]);
  deepEqual(profile.problems, []);
  match(profile.notes.join(), /embedded\.mobileprovision.*aps-environment/);
  // 署名の権利が読めない物は、確かめていないので不合格（本体・拡張。実行ファイルが無い・名前が無いも同じ）
  const UNREAD = /署名の権利が読めないので.*aps-environment.*確かめられません/;
  match(check([[`${APP}app`, 'no entitlements here']]).problems.join(), UNREAD);
  match(inspect(ipa({ plist: info({ CFBundleExecutable: 'none' }) })).problems.join(), UNREAD);
  match(inspect(ipa({ plist: info({ CFBundleExecutable: 7 }) })).problems.join(), UNREAD);
  // XML に印が無くても、DER の形（UTF8String の key と、続く UTF8String の値）で在れば不合格
  const der = Buffer.concat([Buffer.from(signed), Buffer.from([0x30, 0x1f, 0x0c, 0x0f]), Buffer.from('aps-environment'), Buffer.from([0x0c, 0x0a]), Buffer.from('production')]);
  const onlyDer = check([[`${APP}app`, der]]);
  equal(onlyDer.problems.length, 1);
  match(onlyDer.problems.join(), /プッシュ通知の印（aps-environment）が付いています/);
  // 実行ファイルが持つ名前の文字（C の文字列・NUL 区切り）は DER と数えない
  deepEqual(check([[`${APP}app`, `junk\0aps-environment\0junk${signed}`]]).problems, []);
  // 拡張の実行ファイルも見る
  const appex = `${APP}PlugIns/Share.appex/`;
  const [path, text] = ext(appex, SHARE, { CFBundleExecutable: 'Share' });
  const withShare = inspect(ipa({ plist, extra: [[path, text], [`${appex}Share`, `${signed}${KEY}`], [`${APP}app`, signed]] }), allowing(SHARE));
  match(withShare.problems.join(), /aps-environment.*Share\.appex\/Share/);
  const bare = inspect(ipa({ extra: [[path, text], [`${appex}Share`, 'no entitlements here']] }), allowing(SHARE));
  equal(bare.problems.length, 1);
  match(bare.problems.join(), /署名の権利が読めないので.*Share\.appex/);
});
