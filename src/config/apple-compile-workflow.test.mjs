/** AW-11：ウィジェット・Watch の Swift をコンパイルする、手で押した時だけ動く Mac の検査（.github/workflows/apple-companion-compile.yml）。中身は流していない。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const FLOW = read('.github/workflows/apple-companion-compile.yml');
const flow = FLOW.replace(/^\s*#.*$/gm, '');

test('Mac の検査：手で押した時だけ動く・秘密を使わない・時間の上限が短い・まだ動かさないと書いてある', () => {
  assert.match(FLOW.slice(0, 900), /無料枠と課金の上限を確かめるまで動かさない/);
  assert.match(flow, /^on:\n  workflow_dispatch:\n/m);
  assert.doesNotMatch(flow, /^\s*(?:push|pull_request(?:_target)?|schedule|workflow_run|repository_dispatch|workflow_call):/m);
  assert.doesNotMatch(flow, /secrets\.|EXPO_TOKEN|github\.token|id-token|: write/);
  assert.match(flow, /^permissions:\n  contents: read\n/m);
  assert.match(flow, /timeout-minutes: 40/);
  assert.deepEqual([...flow.matchAll(/runs-on: (.+)/g)].map((m) => m[1]), ['macos-26']);
  for (const [, ref] of flow.matchAll(/uses: \S+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/);
  assert.doesNotMatch(flow, /\beas(?:-cli)?\b (?:build|submit|update)|upload-artifact/);
});

test('Mac の検査：private にした repo（有料になる）と fork では動かない。job は 1 つで、その守りが付いている', () => {
  const jobs = flow.slice(flow.indexOf('\njobs:\n') + 7);
  assert.deepEqual([...jobs.matchAll(/^ {2}(\S+):$/gm)].map((m) => m[1]), ['compile']);
  assert.match(jobs, /^ {2}compile:\n {4}if: \$\{\{ !github\.event\.repository\.fork && !github\.event\.repository\.private \}\}\n/m);
});

test('Mac の検査：本体の段は `-destination` だけ（`-sdk` を付けると、中の Watch アプリも iPhone の sdk で作ろうとする）。誤りの行を、注意の行より先に出す', () => {
  const app = flow.slice(flow.indexOf('xcodebuild -workspace'));
  assert.match(app, /-destination 'generic\/platform=iOS Simulator'/);
  assert.doesNotMatch(app, /-sdk\b/);
  // 誤りの行が 1 つも無い失敗でも、ログの終わりを出してから止まる
  assert.match(app, /head -n 80 \|\| true; tail -n 40 "\$LOG"; exit 1; \}/);
  const greps = [...flow.slice(0, flow.indexOf('xcodebuild -workspace')).matchAll(/grep -E '([^']+)' "\$LOG"/g)].map((m) => m[1]);
  assert.deepEqual(greps, ['error: ', 'warning: ']);
});

test('Mac の検査：コンパイルする target の名前と sdk が、設定ファイルと同じ', () => {
  const built = [...flow.matchAll(/^\s*build (Tabirate\w+) (\w+)$/gm)].map((m) => [m[1], m[2]]);
  const names = ['widgets', 'watch-widgets', 'watch'].map((dir) => read(`targets/${dir}/expo-target.config.js`).match(/name: '(\w+)'/)[1]);
  assert.deepEqual(built, [[names[0], 'iphonesimulator'], [names[1], 'watchsimulator'], [names[2], 'watchsimulator']]);
  assert.match(flow, /TABIRATE_APPLE_TESTS/);
});
