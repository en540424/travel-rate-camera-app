/** AW-11：ウィジェット・Watch・手元の部品の Swift をコンパイルする、手で押した時だけ動く Mac の検査（.github/workflows/apple-companion-compile.yml）。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const FLOW = read('.github/workflows/apple-companion-compile.yml');
const flow = FLOW.replace(/^\s*#.*$/gm, '');

test('Mac の検査：手で押した時だけ動く・秘密を使わない・時間の上限が在る・標準のランナーだけ', () => {
  assert.match(FLOW.slice(0, 900), /動かしてよいのは Human の決定（2026-12-28）/);
  assert.match(flow, /^on:\n  workflow_dispatch:\n/m);
  assert.doesNotMatch(flow, /^\s*(?:push|pull_request(?:_target)?|schedule|workflow_run|repository_dispatch|workflow_call):/m);
  assert.doesNotMatch(flow, /secrets\.|EXPO_TOKEN|github\.token|id-token|: write/);
  assert.match(flow, /^permissions:\n  contents: read\n/m);
  assert.deepEqual([...flow.matchAll(/^ {4}timeout-minutes: (\d+)$/gm)].map((m) => m[1]), ['10', '25', '25', '75', '75']);
  assert.deepEqual([...flow.matchAll(/runs-on: (.+)/g)].map((m) => m[1]), Array(5).fill('macos-26'));
  for (const [, ref] of flow.matchAll(/uses: \S+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/);
  assert.doesNotMatch(flow, /\beas(?:-cli)?\b (?:build|submit|update)|upload-artifact/);
});

test('Mac の検査：private にした repo（有料になる）と fork では動かない。5 つの job の全部に、その守りが付いている（同時に流すので、1 つが落ちても、ほかの誤りが見える）', () => {
  const jobs = flow.slice(flow.indexOf('\njobs:\n') + 7);
  assert.deepEqual([...jobs.matchAll(/^ {2}(\S+):$/gm)].map((m) => m[1]), ['logic', 'targets', 'share', 'app', 'standalone']);
  const guard = '!github.event.repository.fork && !github.event.repository.private }}';
  assert.deepEqual([...jobs.matchAll(/^ {4}if: (.+)$/gm)].map((m) => m[1]), [`\${{ ${guard}`, `\${{ ${guard}`, `\${{ ${guard}`, `\${{ inputs.full_app && ${guard}`, `\${{ inputs.standalone && ${guard}`]);
  assert.doesNotMatch(jobs, /^ {4}needs:/m);
});

test('Mac の検査：本体の段は `-destination` だけ（`-sdk` を付けると、中の Watch アプリも iPhone の sdk で作ろうとする）。誤りの行を、注意の行より先に出す', () => {
  const app = flow.slice(flow.indexOf('xcodebuild -workspace'), flow.indexOf('\n  standalone:\n'));
  assert.match(app, /-destination 'generic\/platform=iOS' /); // 実機向け（EAS と同じ）
  assert.doesNotMatch(app, /-sdk\b/);
  // 誤りの行が 1 つも無い失敗でも、ログの終わりを出してから止まる
  assert.match(app, /head -n 80 \|\| true; tail -n 40 "\$LOG"; exit 1; \}/);
  // 起動の瞬間に落ちる組み合わせ（事前コンパイル版の記号の食い違い）を、組む前に見つける。組む形（debug）と公開用の形（release）の両方
  const before = flow.slice(flow.indexOf('\n  app:\n'), flow.indexOf('xcodebuild -workspace'));
  for (const config of ['debug', 'release']) assert.match(before, new RegExp(`^ {10}node tools/native-check/expo-prebuilt-abi\\.mjs --config ${config}$`, 'm'));
  const greps = [...flow.slice(0, flow.indexOf('xcodebuild -workspace')).matchAll(/grep -E '([^']+)' "\$LOG"/g)].map((m) => m[1]);
  assert.deepEqual(greps, ['error: ', 'warning: ', 'error: ', 'warning: ']);
});

test('Mac の検査：コンパイルする target の名前と sdk が、設定ファイルと同じ', () => {
  const built = [...flow.matchAll(/^\s*build (Tabirate\w+) (\w+)$/gm)].map((m) => [m[1], m[2]]);
  const names = ['widgets', 'watch-widgets', 'watch'].map((dir) => read(`targets/${dir}/expo-target.config.js`).match(/name: '(\w+)'/)[1]);
  // シミュレーターと実機の両方（Apple Watch Ultra 初代は arm64_32 なので、シミュレーターだけでは足りない）
  assert.deepEqual(built, [[names[0], 'iphonesimulator'], [names[1], 'watchsimulator'], [names[2], 'watchsimulator'], [names[0], 'iphoneos'], [names[1], 'watchos'], [names[2], 'watchos']]);
  assert.ok(flow.includes(`Debug-watchos/${names[2]}.app/${names[2]}`));
  // EAS の SDK 56 の既定（Xcode 26.4・17E202）と同じ版で組む。SDK を上げる時は、ここも見直す
  assert.match(flow, /^ {2}DEVELOPER_DIR: \/Applications\/Xcode_26\.4\.1\.app\/Contents\/Developer$/m);
  assert.match(JSON.parse(read('package.json')).dependencies.expo, /^[~^]?56\./);
  assert.match(flow, /TABIRATE_APPLE_TESTS/);
  // 共有メニューの印は、その仕事の 1 行だけで足す（ほかの仕事は、組み立てと同じ印のまま）
  const share = flow.slice(flow.indexOf('\n  share:\n'), flow.indexOf('\n  app:\n'));
  assert.ok(share.includes(`-target ${read('targets/share/expo-target.config.js').match(/name: '(\w+)'/)[1]} -sdk iphonesimulator`));
  assert.match(share, /^ {10}TABIRATE_SHARE_EXTENSION=1 npx expo prebuild --platform ios --no-install$/m);
  assert.equal(flow.match(/TABIRATE_SHARE_EXTENSION/g).length, 1);
  assert.match(share, /build > "\$LOG" 2>&1 \\\n {12}\|\| \{ [^\n]+; exit 1; \}\n {10}echo "通った：TabirateShare"$/m);
});

test('Mac の検査：失敗を合格に見せる道が無い（続ける設定・段ごとの条件・終わりの番号を捨てる所・0 件の試験・抜けた部品）', () => {
  assert.doesNotMatch(flow, /continue-on-error|^ {6,}if:|^ {6}- if:|\bset \+e\b|\bexit 0\b/m);
  // 失敗を数える所は 2 つ（始めの 0 と、落ちた時の 1）。終わりはその値で止まる
  assert.deepEqual([...flow.matchAll(/FAILED=(\S+)/g)].map((m) => m[1]), ['0', '1', '1']);
  assert.match(flow, /^ {10}case " \$ARCHS_BUILT " in \*" arm64_32 "\*\) ;; \*\) echo "[^"]+"; FAILED=1 ;; esac\n {10}exit "\$FAILED"$/m);
  // 失敗を見ない「|| true」は、画面に行を出すだけの所（head の後）だけ
  for (const line of flow.split('\n').filter((l) => l.includes('|| true'))) assert.match(line, /head -n \d+ \|\| true/);
  const scripts = flow.split(/^ {6}- /m).filter((step) => /run: \|\n/.test(step));
  assert.equal(scripts.length, 8);
  for (const step of scripts) assert.match(step, /run: \|\n {10}set -(?:euo|uo) pipefail\n/);
  assert.equal(scripts.filter((step) => /set -uo pipefail/.test(step)).length, 1); // 3 つとも試してから止める段だけ
  const tight = flow.replace(/\n{2,}/g, '\n');
  assert.match(tight, /swift test [^\n]+\| tee "\$RUNNER_TEMP\/logic\.log"\n {10}grep -qE 'Executed \[1-9\]\[0-9\]\* tests\?, with 0 failures' "\$RUNNER_TEMP\/logic\.log"$/m);
  assert.match(tight, /pod install\)\n {10}for SPEC in \$\(find modules -name '\*\.podspec'\); do\n[^\n]+ios\/Podfile\.lock \|\| \{ [^\n]+exit 1; \}\n {10}done$/m);
});

test('Mac の検査：PC の要らない DEV旅レートは、その profile の印・Release で、実機とシミュレーターの両方を組み、シミュレーターで開く', () => {
  const job = flow.slice(flow.indexOf('\n  standalone:\n'));
  assert.match(job, /^ {6}fail-fast: false\n {6}matrix:\n {8}target: \[iOS, iOS Simulator\]$/m);
  assert.match(job, /require\('\.\/eas\.json'\)\.build\['standalone-isolated'\]\.env/);
  assert.match(job, /-configuration Release -IDEBuildingContinueBuildingAfterErrors=YES \\\n {12}-destination "generic\/platform=\$TARGET" /);
  assert.doesNotMatch(job, /-sdk\b|-configuration Debug/);
  assert.match(job, /head -n 80 \|\| true; tail -n 40 "\$LOG"; exit 1; \}/);
  assert.match(job, /^ {10}node tools\/native-check\/standalone-app\.mjs "\$APP"$/m);
  assert.match(job, /if \[ "\$TARGET" = iOS \]; then echo "[^"]+"; else bash tools\/native-check\/standalone-launch\.sh "\$APP"; fi$/m);
  const launch = read('tools/native-check/standalone-launch.sh');
  assert.match(launch, /^set -euo pipefail$/m);
  // 実際に起きた形（2027-01-02）：`（$TARGET）` が「unbound variable」で止まった（組み立ては通っていた）
  assert.doesNotMatch(flow, /\$[A-Za-z_]\w*[^\x00-\x7f]/);
  assert.doesNotMatch(launch, /\|\| true|set \+e|exit 0|uninstall|erase/);
  // macOS の古い bash は、全角の文字の頭を変数の名前に含める事がある。変数は必ず ${名前} で書く
  assert.doesNotMatch(launch.replace(/^\s*#.*$/gm, ''), /\$[A-Za-z_]/);
});
