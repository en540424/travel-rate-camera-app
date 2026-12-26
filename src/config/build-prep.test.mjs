/**
 * T32（決定 21）：組み立ての前の検査（scripts/build-prep/check-build.mjs）。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
const NAMES = { development: 'SENTRY_X\n', preview: '\n', production: 'EXPO_PUBLIC_REVENUECAT_IOS_KEY\n' };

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
  bad(run('production', { scope: SCOPE }), /未記入/);
  bad(run('development-isolated', { scope: SCOPE }), /未記入/);
  bad(run('production', { envNames: null }), /--env-names/);
  bad(run('production', { envNames: 'EXPO_PUBLIC_REVENUECAT_IOS_KEY\nOTHER\n' }), /OTHER/);
  bad(run('production', { envNames: '' }), /EXPO_PUBLIC_REVENUECAT_IOS_KEY/);
  const scope = { ...FILLED, expoDevNames: { ...FILLED.expoDevNames, production: ['TABIRATE_APP_VARIANT'] } };
  bad(run('production', { scope, envNames: 'TABIRATE_APP_VARIANT\n' }), /TABIRATE_APP_VARIANT/); // 一覧に書いてあっても止める
});

test('値を出さない：名前だけでない一覧は、中身を出さずに断る。手元に残っている印は名前だけ', () => {
  const leaked = run('production', { envNames: 'EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_SECRET\n' });
  bad(leaked, /名前だけ/);
  assert.doesNotMatch(JSON.stringify(leaked), /SECRET/);
  bad(run('production', { shellNames: ['PATH', 'TABIRATE_SHARE_EXTENSION'] }), /TABIRATE_SHARE_EXTENSION/);
  const secretInEas = clone(EAS);
  secretInEas.build.preview.env.NEW_THING = 'SECRET';
  assert.doesNotMatch(JSON.stringify(run('preview', { eas: secretInEas })), /SECRET/);
  const code = read('scripts/build-prep/check-build.mjs');
  assert.match(code, /Object\.keys\(process\.env\)/);
  assert.doesNotMatch(read('scripts/build-prep/build-lib.mjs'), /^import|process|console/m);
  assert.doesNotMatch(code, /process\.env(?!\))|\.env['"`]|dotenv|\bfetch\(|writeFile/);
});

test('部品：印の在る組み立ては、lock と同じ版の plugin が入った作業フォルダーでだけ作れる', () => {
  bad(run('development-isolated', { installed: null }), /npm ci/);
  bad(run('development-isolated', { installed: '4.0.0' }), /npm ci/);
  assert.deepEqual(run('production', { installed: null }).problems, []);
});

test('命令：profile が無ければ不合格（終了コード 1）。今の一覧は未記入なので、どの profile も止まる', () => {
  for (const args of [[], ['--profile', 'production'], ['--profile', 'development-isolated']]) {
    const r = spawnSync(process.execPath, ['scripts/build-prep/check-build.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /^組み立てない/m);
  }
});
