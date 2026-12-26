/**
 * UX-02 U8b：`useProPlusDataOnFocus()`。旅行タブは作ったまま残るので、前に来るたびに、その時の store の値を見て読み直す。
 * 本物の `use-proplus.ts` と本物の判定（`proplus-boot-core.ts`）。store と `useFocusEffect` は偽物。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, React, render, require } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const boot = await import('../lib/proplus/proplus-boot-core.ts');
const { create } = require('zustand');

/** expo-router の `useFocusEffect` の形：前に在る間は、関数が入れ替わるたびに流し直す。`refocus` は別のタブへ行って戻る */
const focused = new Set();
const useFocusEffect = (callback) => {
  React.useEffect(() => {
    const entry = { callback, cleanup: callback() };
    focused.add(entry);
    return () => { focused.delete(entry); entry.cleanup?.(); };
  }, [callback]);
};

async function open(initial, { outcome = 'read_error', showProPlus = true } = {}) {
  const log = { loads: 0 };
  const store = create((set) => ({
    status: 'idle', blockedReason: null, saveUnknown: false, data: {},
    load: async () => {
      log.loads += 1;
      // 読み続ける形は、止まらずに数で落とす
      if (log.loads > 10) return;
      set({ status: 'loading', blockedReason: null });
      await Promise.resolve();
      set(outcome === 'ready' ? { status: 'ready', saveUnknown: false } : { status: 'blocked', blockedReason: outcome });
    },
    ...initial,
  }));
  const hook = load('hooks/use-proplus.ts', {
    'expo-router': { useFocusEffect },
    'react-native': { Alert: {} },
    '@/config/ai-gateway': {}, '@/config/ai-gateway-resolved': {},
    '@/config/feature-flags': { SHOW_PRO_PLUS: showProPlus, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
    '@/config/limits': {}, '@/i18n': {},
    '@/hooks/use-purchases': {}, '@/lib/dev-plan-override': {},
    '@/lib/proplus/proplus-access-core': { resolveProPlusFlags: ({ showProPlus: on }) => ({ flagEnabled: on, simulateEntitlement: false }) },
    '@/lib/proplus/proplus-boot-core': boot,
    '@/lib/proplus/proplus-permissions-core': {}, '@/lib/proplus/proplus-purchase-core': {}, '@/lib/proplus/proplus-store-core': {},
    '@/lib/rights-settled-core': {}, '@/stores/proplus-store': { useProPlusStore: store }, '@/stores/purchases-store': {},
  });
  let got;
  const Probe = () => { got = hook.useProPlusDataOnFocus(); return null; };
  const app = await render(h(Probe));
  const flush = () => app.act(() => new Promise((resolve) => setImmediate(resolve)));
  await flush();
  return {
    log, store, got: () => got, flush,
    refocus: async () => {
      await app.act(() => { for (const e of focused) { e.cleanup?.(); e.cleanup = e.callback(); } });
      await flush();
    },
    close: () => app.unmount(),
  };
}

test('読めないまま：開いた時に 1 回・失敗しても続けて読まない・戻るたびに 1 回だけ読み直す', async () => {
  const app = await open({});
  assert.equal(app.log.loads, 1);
  await app.flush();
  assert.equal(app.log.loads, 1);
  await app.refocus();
  assert.equal(app.log.loads, 2);
  await app.refocus();
  assert.equal(app.log.loads, 3);
  assert.equal(app.got().status, 'blocked', '今の store の値を返す');
  await app.close();
});

test('後から読めなくなった：戻るまでは読まず、戻った時に 1 回', async () => {
  const app = await open({ status: 'ready' }, { outcome: 'ready' });
  assert.equal(app.log.loads, 0);
  await app.refocus();
  assert.equal(app.log.loads, 0, '読めている物は読み直さない');
  app.store.setState({ saveUnknown: true });
  await app.flush();
  assert.equal(app.log.loads, 0, '前に在る間の値の変化では読まない');
  await app.refocus();
  assert.equal(app.log.loads, 1);
  await app.refocus();
  assert.equal(app.log.loads, 1);
  await app.close();
});

test('新しい版の保存・読み込み中は読まない。公開の門が閉の Build は読まない', async () => {
  for (const [initial, options] of [[{ status: 'blocked', blockedReason: 'newer_version' }], [{ status: 'loading' }], [{}, { showProPlus: false }]]) {
    const app = await open(initial, options);
    await app.refocus();
    assert.equal(app.log.loads, 0, JSON.stringify([initial, options]));
    await app.close();
  }
});
