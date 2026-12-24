/** UX-03 A3：知らせの hook（`use-announce.ts`）の実物を、偽の読み上げの部品で描いて動かす */
import assert from 'node:assert/strict';
import test from 'node:test';

import { h, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

function kit({ os = 'ios', fails = false } = {}) {
  const said = [];
  const api = load('hooks/use-announce.ts', {
    'react-native': {
      Platform: { OS: os },
      AccessibilityInfo: { announceForAccessibility: (text) => { said.push(text); if (fails) throw new Error('native'); } },
    },
  });
  const show = (message) => h(api.Announce, { message });
  return { said, show, ...api };
}

test('描いた時に 1 回・同じ文の描き直しでは読まない・文が変われば読む', async () => {
  const { said, show } = kit();
  const screen = await render(show('保存しました'));
  await screen.rerender(show('保存しました'));
  await screen.rerender(show('  保存しました  '));
  assert.deepEqual(said, ['保存しました']);
  await screen.rerender(show('失敗しました'));
  assert.deepEqual(said, ['保存しました', '失敗しました']);
});

test('空の文は読まない。一度消えた後は、同じ文でもまた読む', async () => {
  const { said, show } = kit();
  const screen = await render(show(null));
  for (const empty of [undefined, '', '  \n ']) await screen.rerender(show(empty));
  assert.deepEqual(said, []);
  await screen.rerender(show('コピーしました'));
  await screen.rerender(show(null));
  await screen.rerender(show('コピーしました'));
  assert.deepEqual(said, ['コピーしました', 'コピーしました']);
});

test('StrictMode の効果の 2 回流しでも 1 回。閉じた後は呼ばない', async () => {
  const { said, show } = kit();
  const screen = await render(h(React.StrictMode, null, show('結果')));
  await screen.unmount();
  assert.deepEqual(said, ['結果']);
});

test('iOS 以外では呼ばない（Android は accessibilityLiveRegion が読む・Web は何もしない）', async () => {
  for (const os of ['web', 'android']) {
    const { said, show } = kit({ os });
    await render(show('結果'));
    assert.deepEqual(said, [], os);
  }
});

test('読み上げの呼び出しが失敗しても、描画は落ちず、次の文は読む', async () => {
  const { said, show } = kit({ fails: true });
  const screen = await render(show('a'));
  await screen.rerender(show('b'));
  assert.deepEqual(said, ['a', 'b']);
});
