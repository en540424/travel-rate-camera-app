/**
 * ホームの「商品の写真を撮る」：カメラの不許可の時は案内を出し、カメラを開かない。
 * ホームは丸ごと描けないので、`(tabs)/index.tsx` の `handleTakeProductPhoto` の本物の本文を取り出して動かす。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { require } from '../../tools/test-helpers/mini-render.mjs';

const ts = require('typescript');
const source = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

function handlerText() {
  const sf = ts.createSourceFile('index.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'handleTakeProductPhoto') found = node.getText(sf);
    else ts.forEachChild(node, visit);
  };
  visit(sf);
  ok(found, 'handleTakeProductPhoto が無い');
  return found;
}

async function run(permission) {
  const log = { denied: [], launched: 0, adopted: 0 };
  const code = ts.transpileModule(handlerText(), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const names = {
    ImagePicker: {
      requestCameraPermissionsAsync: async () => permission,
      launchCameraAsync: async () => ((log.launched += 1), { canceled: false, assets: [{ uri: 'u' }] }),
    },
    showCameraDeniedAlert: (t, canAskAgain) => log.denied.push(canAskAgain),
    t: (key) => key,
    setSavePhoto: () => (log.adopted += 1),
    adoptChosenPhoto: () => null,
    pendingPhotoUri: null,
    setShowManualInput: () => {},
    scrollToInputCard: () => {},
  };
  await new Function(...Object.keys(names), `${code}\nreturn handleTakeProductPhoto();`)(...Object.values(names));
  return log;
}

for (const canAskAgain of [true, false]) {
  test(`ホーム・カメラの不許可（もう一度聞ける=${canAskAgain}）：案内の後はカメラを開かず、写真も採らない`, async () => {
    deepEqual(await run({ granted: false, canAskAgain }), { denied: [canAskAgain], launched: 0, adopted: 0 });
  });
}

test('ホーム・カメラを許可している：案内は出ず、撮った写真を採る', async () => {
  const log = await run({ granted: true, canAskAgain: true });
  equal(log.denied.length, 0);
  deepEqual([log.launched, log.adopted], [1, 1]);
});
