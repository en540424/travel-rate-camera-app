/** 起動の画面の色（Human の決定 2026-12-28：アプリの緑）。OS が出す画面（app.json）と、その上でアプリが消していく板（animated-icon.tsx）の 2 つが、同じ緑である事 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const primary = read('src/theme/tokens.ts').match(/^\s*primary: '(#[0-9A-F]{6})'/m)[1];

test('起動の画面：app.json の背景は、アプリの緑（tokens の primary）と同じ。暗い表示だけの別の色も、iPhone だけの別の色も持たない', () => {
  const plugins = JSON.parse(read('app.json')).expo.plugins;
  const [, splash] = plugins.find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen');
  assert.equal(primary, '#0E9488');
  assert.equal(splash.backgroundColor, primary);
  assert.equal(splash.dark, undefined);
  assert.equal(splash.ios, undefined);
});

test('起動の画面：アプリの中で重ねる板も、同じ緑（違うと、緑の後に別の色が一瞬出る）', () => {
  const overlay = read('src/components/animated-icon.tsx');
  const [, style] = overlay.match(/backgroundSolidColor: \{([^}]*\}?[^}]*)\}/);
  assert.match(overlay, /import \{ color \} from '@\/theme\/tokens';/);
  assert.match(style, /backgroundColor: color\.primary,/);
  assert.match(overlay.slice(0, overlay.indexOf('const keyframe')), /style=\{styles\.backgroundSolidColor\}/);
});
