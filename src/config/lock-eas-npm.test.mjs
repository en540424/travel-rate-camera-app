// package-lock.json を、EAS の Mac の npm（10 系）でも読めるか。2026-12-30 の組み立て（EAS ad2fc926）は、ここで落ちた：
// npm 11 は「在れば使う部品（optional の peer）」の版が合わなくても黙って lock を書くが、npm 10 の `npm ci` は「抜けている」と断る。
// 直し方：`npx npm@10.9.4 install --package-lock-only`（その後に、npm 11 の `npm ci --dry-run` も通る事を見る）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const semver = createRequire(import.meta.url)('semver');
const lock = JSON.parse(readFileSync(fileURLToPath(new URL('../../package-lock.json', import.meta.url)), 'utf8')).packages;

/** node の探し方と同じ順（自分の中 → 1 つ上の node_modules → … → 一番上）で、見つかった物の置き場所。無ければ null */
function locate(packages, from, name) {
  for (let at = from; ; at = at.slice(0, Math.max(at.lastIndexOf('/node_modules/'), 0))) {
    const place = `${at === '' ? '' : `${at}/`}node_modules/${name}`;
    if (Object.hasOwn(packages, place)) return place;
    if (at === '') return null;
  }
}

/** peer（optional も含む）が、範囲の合わない版に当たっている所。無いだけの optional は数えない */
function mismatchedPeers(packages) {
  const found = [];
  for (const [from, pkg] of Object.entries(packages)) {
    for (const [name, range] of Object.entries(pkg.peerDependencies ?? {})) {
      const place = locate(packages, from, name);
      if (place === null ? !pkg.peerDependenciesMeta?.[name]?.optional : !semver.satisfies(packages[place].version, range)) found.push(`${from} → ${name}@${range}`);
    }
  }
  return found;
}

test('package-lock.json：peer の版が合わない所が無い（在ると、EAS の npm ci が始めで落ちる）', () => {
  assert.deepEqual(mismatchedPeers(lock), []);
});

test('この試験が、2026-12-30 に落ちた形を見つける', () => {
  const nested = 'node_modules/@bacons/apple-targets/node_modules/typescript';
  assert.ok(lock[nested], '組み立ての道具の中の typescript（無くなったら、この試験を今の形に合わせて直す）');
  const { [nested]: _removed, ...before } = lock;
  assert.deepEqual(mismatchedPeers(before), ['node_modules/@bacons/apple-targets/node_modules/@expo/require-utils → typescript@^5.0.0 || ^5.0.0-0']);
});
