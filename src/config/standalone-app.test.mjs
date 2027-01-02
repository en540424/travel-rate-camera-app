/** PC の配信が要らない DEV旅レートの中身の検査（standalone-app.mjs）が、足りない物を見つける事 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { checkStandaloneApp } from '../../tools/native-check/standalone-app.mjs';

const ID = 'com.estep.travelratecamera.dev';
const plist = (id, version = '2', extra = '') => `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleVersion</key><string>${version}</string>${extra}</dict></plist>`;
const GROUP = `<key>TabirateAppGroup</key><string>group.${ID}</string>`;
const WIDGETS = 'PlugIns/TabirateWidgets.appex/Info.plist';
const WATCH = 'Watch/TabirateWatch.app/Info.plist';
const FACE = 'Watch/TabirateWatch.app/PlugIns/TabirateWatchWidgets.appex/Info.plist';
const CONFIG = { ios: { bundleIdentifier: 'com.estep.travelratecamera.dev' }, extra: { appVariant: 'dev-isolated' } };
function made(change = () => {}) {
  const app = mkdtempSync(join(tmpdir(), 'trc-app-'));
  const files = { 'main.jsbundle': 'x'.repeat(1_000_001), 'EXConstants.bundle/app.config': JSON.stringify(CONFIG), 'Info.plist': plist(ID, '2', GROUP), [WIDGETS]: plist(`${ID}.widgets`), [WATCH]: plist(`${ID}.watchkitapp`), [FACE]: plist(`${ID}.watchkitapp.widgets`) };
  change(files);
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(body === null ? join(app, name) : dirname(join(app, name)), { recursive: true });
    if (body !== null) writeFileSync(join(app, name), body);
  }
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
    [(f) => { f['Info.plist'] = plist('com.estep.travelratecamera', '2', GROUP); }, /Bundle ID が違う/],
    [(f) => { f['Info.plist'] = plist(ID); }, /TabirateAppGroup/],
    [(f) => delete f[WIDGETS], /Bundle ID が違う/],
    [(f) => { delete f[WATCH]; delete f[FACE]; }, /Bundle ID が違う/],
    [(f) => { f[FACE] = plist(`${ID}.watchkitapp.widgets`, '1'); }, /Build 番号/],
    [(f) => { f['PlugIns/Other.appex/Info.plist'] = plist(`${ID}.share`); }, /Bundle ID が違う/],
    [(f) => { f['EXDevMenu.bundle'] = null; }, /開発の部品/],
    [(f) => { f['Frameworks/EXDevLauncher.framework'] = null; }, /開発の部品/],
  ]) {
    const problems = made(change);
    assert.equal(problems.length, 1, problems.join());
    assert.match(problems[0], expected);
  }
  assert.match(checkStandaloneApp(join(tmpdir(), 'trc-no-such-app')).join(), /フォルダーが無い/);
});
