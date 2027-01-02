/** PC の配信が要らない DEV旅レートの中身の検査（standalone-app.mjs）が、足りない物を見つける事 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkStandaloneApp } from './standalone-app.mjs';

const CONFIG = { ios: { bundleIdentifier: 'com.estep.travelratecamera.dev' }, extra: { appVariant: 'dev-isolated' } };
function made(change = () => {}) {
  const app = mkdtempSync(join(tmpdir(), 'trc-app-'));
  mkdirSync(join(app, 'EXConstants.bundle'));
  const files = { 'main.jsbundle': 'x'.repeat(1_000_001), 'EXConstants.bundle/app.config': JSON.stringify(CONFIG) };
  change(files);
  for (const [name, body] of Object.entries(files)) if (body === null) mkdirSync(join(app, name), { recursive: true }); else writeFileSync(join(app, name), body);
  try {
    return checkStandaloneApp(app);
  } finally {
    rmSync(app, { recursive: true });
  }
}

test('そろっていれば合格。足りない物・違う物・開発の部品は、それぞれ見つける', () => {
  assert.deepEqual(made(), []);
  const config = (over) => (f) => { f['EXConstants.bundle/app.config'] = JSON.stringify({ ...CONFIG, ...over }); };
  for (const [change, expected] of [
    [(f) => delete f['main.jsbundle'], /main\.jsbundle/],
    [(f) => { f['main.jsbundle'] = 'x'; }, /main\.jsbundle/],
    [(f) => delete f['EXConstants.bundle/app.config'], /app\.config が読めない/],
    [(f) => { f['EXConstants.bundle/app.config'] = '{'; }, /app\.config が読めない/],
    [config({ ios: { bundleIdentifier: 'com.estep.travelratecamera' } }), /Bundle ID/],
    [config({ extra: {} }), /appVariant/],
    [(f) => { f['EXDevMenu.bundle'] = null; }, /開発の部品/],
    [(f) => { f['Frameworks/EXDevLauncher.framework'] = null; }, /開発の部品/],
  ]) {
    const problems = made(change);
    assert.equal(problems.length, 1, problems.join());
    assert.match(problems[0], expected);
  }
  assert.match(checkStandaloneApp(join(tmpdir(), 'trc-no-such-app')).join(), /フォルダーが無い/);
});
