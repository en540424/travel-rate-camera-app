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

test('onceEach：文が消えてまた出ても同じ文は読まない。文が違えば読み、forget の後はまた 1 回読む', async () => {
  const { said, Announce } = kit();
  const at = (message, forget = false) => h(Announce, { message, onceEach: true, forget });
  const screen = await render(at('未導入'));
  for (const message of [null, '未導入', null, '失敗', null, '未導入']) await screen.rerender(at(message));
  assert.deepEqual(said, ['未導入', '失敗']);
  await screen.rerender(at(null, true));
  await screen.rerender(at('未導入'));
  await screen.rerender(at(null));
  await screen.rerender(at('未導入'));
  assert.deepEqual(said, ['未導入', '失敗', '未導入']);
});

test('onceEach：保留の間は覚えない（外れた後に読む）', async () => {
  const { said, Announce } = kit();
  const screen = await render(h(Announce, { message: '失敗', onceEach: true, hold: true }));
  await screen.rerender(h(Announce, { message: '失敗', onceEach: true }));
  assert.deepEqual(said, ['失敗']);
});

test('離れている間の保留：読んだ文は戻っても読み直さず、離れている間に出た文は戻った時に 1 回読む', async () => {
  const { said, Announce } = kit();
  const at = (message, hold) => h(Announce, { message, hold });
  const screen = await render(at('結果', false));
  await screen.rerender(at('結果', true));
  await screen.rerender(at('結果', false));
  await screen.rerender(at(null, true));
  await screen.rerender(at('次の結果', true));
  assert.deepEqual(said, ['結果']);
  await screen.rerender(at('次の結果', false));
  assert.deepEqual(said, ['結果', '次の結果']);
});

test('onceEach：やり直しで key を替えると、同じ失敗の文をまた 1 回読む', async () => {
  const { said, Announce } = kit();
  const at = (retries, message) => h(Announce, { key: retries, message, onceEach: true });
  const screen = await render(at(0, '失敗'));
  for (const [retries, message] of [[0, null], [0, '失敗'], [1, null], [1, '失敗'], [1, null], [1, '失敗']]) await screen.rerender(at(retries, message));
  assert.deepEqual(said, ['失敗', '失敗']);
});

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

test('hold：外れるまで読まず、外れた後に 1 回。待つ間に消えた文は読まない', async () => {
  const { said, Announce } = kit();
  const show = (message, hold) => h(Announce, { message, hold });
  const screen = await render(show('失敗しました', true));
  await screen.rerender(show('失敗しました', true));
  assert.deepEqual(said, []);
  await screen.rerender(show('失敗しました', false));
  await screen.rerender(show('失敗しました', true));
  await screen.rerender(show('失敗しました', false));
  assert.deepEqual(said, ['失敗しました']);
  await screen.rerender(show('中断されました', true));
  await screen.rerender(show(null, true));
  await screen.rerender(show(null, false));
  assert.deepEqual(said, ['失敗しました']);
});

test('quiet：読まずに済ませる。外れても同じ文は読まず、次の文は読む', async () => {
  const { said, Announce } = kit();
  const show = (message, quiet) => h(Announce, { message, quiet });
  const screen = await render(show('通訳中', true));
  await screen.rerender(show('通訳中', false));
  assert.deepEqual(said, []);
  await screen.rerender(show('終了中', false));
  assert.deepEqual(said, ['終了中']);
});

test('onAppear：出た時に 1 回。出たままで文が変わっても読まず、消えて出たらまた読む', async () => {
  const { said, Announce } = kit();
  const show = (message) => h(Announce, { message, onAppear: true });
  const screen = await render(show('あと 3 文字'));
  await screen.rerender(show('あと 2 文字'));
  await screen.rerender(show(null));
  await screen.rerender(show('あと 1 文字'));
  assert.deepEqual(said, ['あと 3 文字', 'あと 1 文字']);
});

test('once：部品が在る間に 1 回だけ（消えて出直しても読まない）', async () => {
  const { said, Announce } = kit();
  const show = (message) => h(Announce, { message, once: true });
  const screen = await render(show(null));
  await screen.rerender(show('訳が出ました'));
  await screen.rerender(show(null));
  await screen.rerender(show('訳が出ました'));
  assert.deepEqual(said, ['訳が出ました']);
});
