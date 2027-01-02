/**
 * T32（決定 21）：組み立ての前の検査（scripts/build-prep/check-build.mjs）。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { checkBuild } from '../../scripts/build-prep/build-lib.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(`${ROOT}${file}`, 'utf8').replaceAll('\r\n', '\n');
const EAS = JSON.parse(read('eas.json'));
const SCOPE = JSON.parse(read('scripts/build-prep/build-scope.json'));
const clone = (x) => JSON.parse(JSON.stringify(x));
const FILLED = { ...SCOPE, expoDevNames: { development: ['SENTRY_X'], preview: [], production: ['EXPO_PUBLIC_REVENUECAT_IOS_KEY'] } };
const LOCK = { packages: { 'node_modules/@bacons/apple-targets': { version: '5.0.0' } } };
const NAMES = { development: 'SENTRY_X\n', preview: 'なし\n', production: 'EXPO_PUBLIC_REVENUECAT_IOS_KEY\n' };

const git = ({ status = '', pushed = 'origin/x\n', fail = null } = {}) => (args) => {
  if (args[0] === fail) return { ok: false, out: '' };
  if (args[0] === 'status') return { ok: true, out: status };
  if (args[0] === 'branch') return { ok: true, out: pushed };
  return { ok: true, out: args.includes('--abbrev-ref') ? 'feat/x\n' : 'abc1234\n' };
};
const run = (profile, o = {}) => checkBuild({
  profile, eas: EAS, scope: FILLED, git: git(), shellNames: ['PATH'], envNames: NAMES[FILLED.profiles[profile]?.expoDev] ?? '', lock: LOCK, installed: '5.0.0', ...o,
});
const bad = (result, pattern) => assert.ok(result.problems.some((p) => pattern.test(p)), JSON.stringify(result.problems));

test('今の eas.json は、全部の profile が一覧と合う（値が埋まり、作業フォルダーがきれいな時）', () => {
  assert.deepEqual(Object.keys(SCOPE.profiles).sort(), Object.keys(EAS.build).sort());
  for (const profile of Object.keys(EAS.build)) assert.deepEqual(run(profile).problems, [], profile);
});

test('保存していない変更・git が読めない時は止める。push していない時は知らせる', () => {
  bad(run('development-isolated', { git: git({ status: ' M app.config.js\n?? x.ts\n' }) }), /保存していない変更が 2 件/);
  for (const fail of ['status', 'rev-parse']) bad(run('development-isolated', { git: git({ fail }) }), /git/);
  const unpushed = run('development-isolated', { git: git({ pushed: '' }) });
  assert.deepEqual(unpushed.problems, []);
  assert.ok(unpushed.notes.some((n) => /push/.test(n)));
});

test('印の組み合わせ：検証用の印が公開用に入る・要る印が無い・知らない変数・配り方が違う・知らない profile は止める', () => {
  const change = (fn) => { const eas = clone(EAS); fn(eas.build); return eas; };
  bad(run('production', { eas: change((b) => { b.production.env.TABIRATE_APPLE_COMPANION = '1'; }) }), /TABIRATE_APPLE_COMPANION/);
  bad(run('testflight-proplus-qa', { eas: change((b) => { b.production.env.TABIRATE_APP_VARIANT = 'dev-isolated'; }) }), /TABIRATE_APP_VARIANT/); // extends で受け継ぐ
  bad(run('development-isolated', { eas: change((b) => { delete b['development-isolated'].env.TABIRATE_APP_VARIANT; }) }), /TABIRATE_APP_VARIANT/);
  bad(run('development-isolated', { eas: change((b) => { b['development-isolated'].env.TABIRATE_SHARE_EXTENSION = '1'; }) }), /TABIRATE_SHARE_EXTENSION/);
  bad(run('preview', { eas: change((b) => { b.preview.env.NEW_THING = '0'; }) }), /NEW_THING/);
  bad(run('development-isolated', { eas: change((b) => { b['development-isolated'].distribution = 'store'; }) }), /配り方/);
  bad(run('preview', { eas: change((b) => { b.preview.environment = 'production'; }) }), /expo\.dev の環境/);
  for (const name of ['nothing', '', undefined, 'toString']) bad(run(name), /profile/);
});

test('expo.dev に置く名前：未記入・一覧に無い名前・置いてはいけない名前・足りない名前は止める', () => {
  const blank = { ...SCOPE, expoDevNames: { development: null, preview: null, production: null } };
  bad(run('production', { scope: blank }), /未記入/);
  bad(run('development-isolated', { scope: blank }), /未記入/);
  // 今の一覧：検証用（development）は 0 個と確かめた（2026-12-29）。公開用は、公開の組み立ての前に決めるまで未記入のまま止まる
  assert.deepEqual(run('development-isolated', { scope: SCOPE, envNames: 'なし\n' }).problems, []);
  // 空のファイルは、確かめた 0 個と見分けられないので止める。「なし」とほかの行が一緒でも止める
  for (const empty of ['', '\n', ' \r\n']) bad(run('development-isolated', { scope: SCOPE, envNames: empty }), /空です/);
  bad(run('development-isolated', { scope: SCOPE, envNames: 'なし\nTABIRATE_SHARE_EXTENSION\n' }), /TABIRATE_SHARE_EXTENSION/);
  bad(run('development-isolated', { envNames: 'なし\nSENTRY_X\n' }), /一緒に/);
  // PC の要らない DEV旅レートの印（だれでも Pro+ が開く）は、どの環境にも置かない
  for (const profile of Object.keys(EAS.build)) {
    bad(run(profile, { envNames: `${NAMES[FILLED.profiles[profile].expoDev].replace('なし\n', '')}EXPO_PUBLIC_TABIRATE_STANDALONE\n` }), /置いてはいけない変数があります：EXPO_PUBLIC_TABIRATE_STANDALONE/);
  }
  bad(run('production', { envNames: 'なし\n' }), /EXPO_PUBLIC_REVENUECAT_IOS_KEY/);
  bad(run('development-isolated', { scope: SCOPE, envNames: 'ANY\n' }), /1 行目/);
  bad(run('production', { scope: SCOPE }), /未記入/);
  bad(run('production', { envNames: null }), /--env-names/);
  bad(run('production', { envNames: 'EXPO_PUBLIC_REVENUECAT_IOS_KEY\nOTHER\n' }), /2 行目/);
  bad(run('production', { envNames: '' }), /EXPO_PUBLIC_REVENUECAT_IOS_KEY/);
  const scope = { ...FILLED, expoDevNames: { ...FILLED.expoDevNames, production: ['TABIRATE_APP_VARIANT'] } };
  bad(run('production', { scope, envNames: 'TABIRATE_APP_VARIANT\n' }), /TABIRATE_APP_VARIANT/); // 一覧に書いてあっても止める
});

test('値を出さない：名前だけでない一覧は、中身を出さずに断る。手元に残っている印は名前だけ', () => {
  for (const name of ['TABIRATE_SHARE_EXTENSION', 'tabirate_share_extension', 'Expo_Public_X']) bad(run('production', { shellNames: ['PATH', name] }), new RegExp(name)); // Windows は大文字小文字を区別しない
  assert.deepEqual(run('production', { shellNames: ['PATH', 'MY_TABIRATE_X'] }).problems, []);
  const secretInEas = clone(EAS);
  secretInEas.build.preview.env.NEW_THING = 'SECRET';
  assert.doesNotMatch(JSON.stringify(run('preview', { eas: secretInEas })), /SECRET/);
  const code = read('scripts/build-prep/check-build.mjs');
  assert.match(code, /Object\.keys\(process\.env\)/);
  assert.doesNotMatch(read('scripts/build-prep/build-lib.mjs'), /^import|process|console/m);
  assert.doesNotMatch(code, /process\.env(?!\))|\.env['"`]|dotenv|\bfetch\(|writeFile/);
});

/** 名前の一覧に、間違えて値を貼った形（`v` は偽の値）と、断る行 */
const PASTED = [
  ['名前=値', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY=${v}\n`, [1]],
  ['知らない名前=値', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY\nOTHER=${v}\n`, [2]],
  ['値だけ', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY\n${v}\n`, [2]],
  ['前後の空白', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY\n\t  ${v}  \n`, [2]],
  ['引用符', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY\n"${v}"\n'${v}'\n`, [2, 3]],
  ['名前と引用符', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY="${v}"`, [1]],
  ['改行の途中', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY=${v.slice(0, 9)}\n${v.slice(9)}\n`, [1, 2]],
  ['古い改行と空の行', (v) => `EXPO_PUBLIC_REVENUECAT_IOS_KEY\r\r${v}\r`, [3]],
];
const FAKES = ['appl_ZQXJKVWZQXJKVW9073', 'sk_live_0000_WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW'];

test('値を 1 文字も出さない：貼られた値が何でも、結果の文は同じ（行の番号だけ）', () => {
  for (const [name, paste, lines] of PASTED) {
    for (const scope of [FILLED, SCOPE]) {
      const [a, b] = FAKES.map((v) => run('production', { scope, envNames: paste(v) }));
      assert.deepEqual(a, b, name); // 値で変わる所が無い＝値は 1 文字も入っていない
      if (scope === FILLED) assert.deepEqual(a.problems.join('\n').match(/\d+(?= 行目)/g).map(Number), lines, name);
    }
  }
  assert.deepEqual(run('production', { envNames: ' EXPO_PUBLIC_REVENUECAT_IOS_KEY \r\n\r\n' }).problems, []);
});

test('値を 1 文字も出さない：命令の画面にも出ない。ファイルの名前の所へ値を貼った時も同じ', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-prep-'));
  try {
    const file = join(dir, 'names.txt');
    const show = (names) => {
      const r = spawnSync(process.execPath, ['scripts/build-prep/check-build.mjs', '--profile', 'production', '--env-names', names], { cwd: ROOT, encoding: 'utf8' });
      assert.equal(r.status, 1);
      return r.stdout + r.stderr;
    };
    const pasted = FAKES.map((v) => { writeFileSync(file, `A=${v}\n${v}\n`); return show(file); });
    assert.equal(pasted[0], pasted[1]);
    assert.match(pasted[0], /1 行目/);
    const asPath = FAKES.map(show);
    assert.equal(asPath[0], asPath[1]);
    assert.match(asPath[0], /--env-names/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('部品：印の在る組み立ては、lock と同じ版の plugin が入った作業フォルダーでだけ作れる', () => {
  bad(run('development-isolated', { installed: null }), /npm ci/);
  bad(run('development-isolated', { installed: '4.0.0' }), /npm ci/);
  assert.deepEqual(run('production', { installed: null }).problems, []);
});

test('いつものアプリに上書きになる検証用の profile は、そう知らせる（並べて入れる物には出さない）', () => {
  const warned = (profile) => run(profile).notes.some((n) => /上書き/.test(n));
  assert.deepEqual(Object.keys(EAS.build).filter(warned).sort(), ['development', 'preview', 'testflight-proplus-qa']);
});

test('命令：profile が無い・名前の一覧を渡していない時は不合格（終了コード 1）', () => {
  for (const args of [[], ['--profile', 'production'], ['--profile', 'development-isolated']]) {
    const r = spawnSync(process.execPath, ['scripts/build-prep/check-build.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /^組み立てない/m);
  }
});
