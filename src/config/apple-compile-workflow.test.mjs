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

test('Mac の検査：コンパイルする target の名前と sdk が、設定ファイルと同じ', () => {
  const built = [...flow.matchAll(/^\s*build (Tabirate\w+) (\w+)$/gm)].map((m) => [m[1], m[2]]);
  const names = ['widgets', 'watch-widgets', 'watch'].map((dir) => read(`targets/${dir}/expo-target.config.js`).match(/name: '(\w+)'/)[1]);
  assert.deepEqual(built, [[names[0], 'iphonesimulator'], [names[1], 'watchsimulator'], [names[2], 'watchsimulator']]);
  assert.match(flow, /TABIRATE_APPLE_TESTS/);
});
