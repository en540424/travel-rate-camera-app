/**
 * iPhone の設定を開く道は 1 つ（`lib/open-app-settings.ts`）。開けなければ黙らず 1 回知らせ、投げない。
 *
 * 実行: node --test src/lib/open-app-settings.test.mjs
 */
import { deepEqual, equal } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { load, require } from '../../tools/test-helpers/mini-render.mjs';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('../i18n/i18n-core.ts');
const ts = require('typescript');

function open(openSettings, lang = 'ja') {
  const alerts = [];
  const t = createTranslator(DICTIONARIES, lang);
  const { openAppSettings } = load('lib/open-app-settings.ts', {
    'react-native': { Alert: { alert: (...args) => alerts.push(args) }, Linking: { openSettings } },
    '@/i18n': { getT: () => t },
  });
  return { alerts, t, openAppSettings };
}

test('開けた時：押した同じ回に開きに行き、何も知らせない', async () => {
  let opened = 0;
  const { alerts, openAppSettings } = open(() => { opened += 1; return Promise.resolve(); });
  const done = openAppSettings();
  equal(opened, 1);
  await done;
  deepEqual(alerts, []);
});

const FAILURES = {
  断られた: () => Promise.reject(new Error('x')),
  投げた: () => { throw new Error('x'); },
};
for (const [name, openSettings] of Object.entries(FAILURES)) {
  test(`${name}時：投げずに、今の言語で 1 回だけ知らせる（表示言語の行と同じ形。13 言語）`, async () => {
    for (const lang of APP_LANGUAGES) {
      const { alerts, t, openAppSettings } = open(openSettings, lang);
      await openAppSettings();
      deepEqual(alerts, [[t('plan.alert.openFailed.title'), undefined, [{ text: t('common.ok') }]]], lang);
    }
  });
}

// ─── 静的：道は 1 つ ─────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HELPER = 'src/lib/open-app-settings.ts';

function sources(dir) {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path);
    return /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(path) && !/\.(test|fixture)\.mjs$|\.d\.ts$/.test(path) ? [path] : [];
  });
}

/** `x.openSettings`・`x['openSettings']`・`const { openSettings } = x`（辞書のキーは文字列なので数えない）と、共通の関数の呼び出し */
function scan(path) {
  const file = ts.createSourceFile(path, readFileSync(join(ROOT, path), 'utf8'), ts.ScriptTarget.Latest, true);
  const found = { direct: 0, calls: 0 };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'openSettings') found.direct += 1;
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'openSettings') found.direct += 1;
    if (ts.isBindingElement(node) && (node.propertyName ?? node.name).getText(file) === 'openSettings') found.direct += 1;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'openAppSettings') found.calls += 1;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

test('設定アプリを開くのは共通の関数だけ。8 か所がそれを通る', () => {
  const all = [...sources('src'), ...sources('modules')].map((path) => [relative(ROOT, join(ROOT, path)).replaceAll('\\', '/'), scan(path)]);
  deepEqual(all.filter(([, f]) => f.direct > 0).map(([path, f]) => [path, f.direct]), [[HELPER, 1]]);
  deepEqual(Object.fromEntries(all.filter(([, f]) => f.calls > 0).map(([path, f]) => [path, f.calls])), {
    'src/app/(tabs)/translation.tsx': 2,
    'src/app/proplus/ai-translate.tsx': 1,
    'src/components/camera/CameraPreview.native.tsx': 1,
    'src/components/domain/LanguagePreviewSection.tsx': 1,
    'src/components/live-text/LiveTranslationCamera.tsx': 1,
    'src/components/proplus/notification-permission-notice.tsx': 1,
    'src/lib/camera-denied-alert.ts': 1,
  });
});
