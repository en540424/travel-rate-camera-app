/**
 * 起動の門（HD-07。設計書 §3-6・§3-7・§3-11・§4）：`gate-core.ts` の決めと、部品・`_layout.tsx` の静的な守り。
 * 流れは本物の実体（`all-delete.native.ts`。端末の口と時計だけが偽物：`all-delete-harness.test.mjs`）。PX-07 の続きは代役。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { addTrip, device, drive, F, launch, leftovers, makeController, marker, AKEY, TKEY, NOW, wall, flush } from './all-delete-harness.test.mjs';

const G = await import('./gate-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

beforeEach(() => {
  wall.ms = NOW.getTime();
});

const J = JSON.stringify;
const keys = (screen) => screen.texts.map((t) => t.key);
const actionsOf = (screen) => screen.buttons.map((b) => b.action);
const old = (o = {}) => marker({ startedAt: new Date(NOW.getTime() - 121_000).toISOString(), ...o });
const settle = async () => {
  for (let i = 0; i < 6; i++) await flush();
};

/** 流れが出し得る画面の全部（型の欄の全部の組） */
function allViews() {
  const stages = ['requested', 'started'];
  const actions = ['delete_all', 'stop', 'stop_again', 'keep_new', 'retry', 'open_once'];
  const bools = [false, true];
  const views = [{ kind: 'running', slow: false }, { kind: 'running', slow: true }, { kind: 'running', slow: false, preparing: true }, { kind: 'running', slow: true, preparing: true }];
  for (const stage of stages) {
    for (const set of [['delete_all', 'stop'], ['delete_all', 'keep_new'], ['delete_all', 'open_once'], ['delete_all']]) views.push({ kind: 'ask', stage, actions: set });
    for (const newerVersion of bools) {
      for (const reopen of bools) {
        for (const set of [['retry'], ['retry', 'stop'], ['retry', 'open_once']]) views.push({ kind: 'failed', stage, actions: set, newerVersion, cannotStop: false, reopen });
      }
    }
  }
  views.push({ kind: 'failed', stage: 'requested', actions: ['stop_again', 'open_once'], newerVersion: false, cannotStop: true, reopen: false });
  for (const kept of bools) {
    for (const derived of bools) {
      for (const notAttached of [[], ['clearWatchData']]) {
        for (const skippedPhotos of [0, 2]) views.push({ kind: 'done', kept, derived, notAttached, skippedPhotos });
      }
    }
  }
  return { views, actions };
}

describe('画面の決め', () => {
  test('印を読んでいる・開いてよい時は門の画面が無い', () => {
    for (const view of [{ kind: 'checking' }, { kind: 'open' }]) equal(G.gateScreen(view, null), null);
  });

  test('出口：処理中でない画面には必ずボタンが在り、流れの actions と 1 対 1（順も同じ）。処理中はボタンが無い', () => {
    const { views, actions } = allViews();
    const seen = new Set();
    for (const view of views) {
      const screen = G.gateScreen(view, null);
      ok(screen.texts.length > 0, J(view));
      if (view.kind === 'running') {
        deepEqual([screen.busy, screen.buttons], [true, []], J(view));
        continue;
      }
      equal(screen.busy, false);
      deepEqual(actionsOf(screen), view.kind === 'done' ? ['open_app'] : view.actions, J(view));
      actionsOf(screen).forEach((a) => seen.add(a));
    }
    deepEqual([...seen].sort(), [...actions, 'open_app'].sort(), '全部の動作にボタンが在る');
  });

  test('文：§4 の表のとおりに段階で選ぶ', () => {
    const failed = (o) => keys(G.gateScreen({ kind: 'failed', stage: 'requested', actions: ['retry'], newerVersion: false, cannotStop: false, reopen: false, ...o }, null));
    const gate = (k) => `hardDelete.all.gate.${k}`;
    deepEqual(failed({}), [gate('failedBefore')]);
    deepEqual(failed({ newerVersion: true }), ['hardDelete.failed.newerVersion']);
    deepEqual(failed({ stage: 'started' }), [gate('failedAfter')], '「今回だけ開く」が無ければ「このまま開くと」と言わない');
    deepEqual(failed({ stage: 'started', reopen: true }), [gate('failedAfter'), gate('reopenHint')]);
    deepEqual(failed({ stage: 'started', actions: ['retry', 'open_once'] }), [gate('failedAfter'), gate('failedAfterOpen')]);
    deepEqual(failed({ stage: 'started', actions: ['retry', 'open_once'], newerVersion: true }), [gate('failedAfter'), gate('failedAfterOpen'), 'hardDelete.failed.newerVersion']);
    deepEqual(failed({ actions: ['retry', 'open_once'] }), [gate('failedBefore')]);
    deepEqual(failed({ reopen: true }), [gate('failedBefore'), gate('reopenHint')]);
    const ask = (stage) => keys(G.gateScreen({ kind: 'ask', stage, actions: ['delete_all'] }, null));
    deepEqual([ask('requested'), ask('started')], [[gate('askBefore')], [gate('askAfter')]]);
    const done = (o) => G.gateScreen({ kind: 'done', kept: false, derived: false, notAttached: [], skippedPhotos: 0, ...o }, null).texts;
    deepEqual(done({}), [{ key: gate('done') }]);
    deepEqual(done({ kept: true }), [{ key: gate('doneKept') }]);
    deepEqual(done({ derived: true }), [{ key: gate('doneDerived') }]);
    deepEqual(done({ kept: true, derived: true }), [{ key: gate('doneKeptDerived') }]);
    deepEqual(done({ notAttached: ['clearWatchData'], skippedPhotos: 3 }), [{ key: gate('done') }, { key: gate('skippedPhotos'), count: 3 }], 'notAttached は知らせない');
    const running = (o, last = null) => keys(G.gateScreen({ kind: 'running', slow: false, ...o }, last));
    deepEqual(running({}), [gate('running'), gate('keepOpen')]);
    deepEqual(running({ slow: true }), [gate('running'), gate('slow')], '「閉じないでください」と「閉じて、開き直して」を並べない');
    for (const last of ['stop', 'stop_again']) deepEqual(running({}, last), [gate('stopping')], 'やめる間は「削除しています」と出さない');
    deepEqual(running({}, 'retry'), [gate('running'), gate('keepOpen')]);
    for (const view of [{ kind: 'checking' }, { kind: 'open' }]) {
      equal(G.gateScreen(view, null), null);
      deepEqual(keys(G.gateScreen(view, 'stop', true)), [gate('checking')]);
    }
    const opening = G.gateScreen({ kind: 'done', kept: false, derived: false, notAttached: [], skippedPhotos: 0 }, 'open_app');
    deepEqual([opening.busy, keys(opening), opening.buttons], [true, [gate('checking')], []]);
    deepEqual(running({ preparing: true }), [gate('checking')]);
    deepEqual(running({ preparing: true, slow: true }), [gate('checking'), gate('slow')]);
  });

  test('cannotStop：開き直しを勧める文が無く、13 言語に 2 分が書いてある（ALL_DELETE_FRESH_MS と合う）', () => {
    equal(F.ALL_DELETE_FRESH_MS, 120_000);
    const screen = G.gateScreen({ kind: 'failed', stage: 'requested', actions: ['stop_again', 'open_once'], newerVersion: false, cannotStop: true, reopen: false }, null);
    deepEqual(keys(screen), ['hardDelete.all.gate.cannotStop', 'hardDelete.all.gate.storageHint']);
    deepEqual(screen.buttons.map((b) => b.labelKey), ['hardDelete.all.gate.stopAgain', 'hardDelete.all.gate.openOnce']);
    equal(APP_LANGUAGES.length, 13);
    for (const lang of APP_LANGUAGES) {
      const t = createTranslator(DICTIONARIES, lang);
      ok(/(^|[^0-9])2([^0-9]|$)/.test(t('hardDelete.all.gate.cannotStop')), `${lang}: ${t('hardDelete.all.gate.cannotStop')}`);
      for (const hint of ['reopenHint', 'slow']) ok(!t('hardDelete.all.gate.cannotStop').includes(t(`hardDelete.all.gate.${hint}`)), lang);
    }
    equal(DICTIONARIES.ja['hardDelete.all.gate.storageHint'].includes('開き直'), false);
  });

  test('画面に出るキーは 13 言語の全部に在り、件数の文は数が入る', () => {
    const { views } = allViews();
    const used = new Set(['hardDelete.all.gate.stopping', 'hardDelete.all.gate.checking']);
    for (const view of views) {
      const screen = G.gateScreen(view, null);
      screen.texts.forEach((t) => used.add(t.key));
      screen.buttons.forEach((b) => used.add(b.labelKey));
    }
    for (const lang of APP_LANGUAGES) {
      for (const key of used) ok(DICTIONARIES[lang][key], `${lang}: ${key}`);
      const t = createTranslator(DICTIONARIES, lang);
      for (const count of [1, 5]) ok(t('hardDelete.all.gate.skippedPhotos', { count }).includes(String(count)), lang);
    }
  });
});

/** 本物の流れに門を載せる。`front`・`back`：PX-07 の続きの代役の返り値（関数なら呼ぶ） */
async function boot(dev, { front = { kind: 'nothing' }, back = { kind: 'done' }, ctl, openAtOnce, flowPorts } = {}) {
  const h = await launch(dev, ctl ? { ctl } : {});
  const calls = [];
  const timers = new Set();
  let job = Promise.resolve();
  const reply = (value) => (typeof value === 'function' ? value() : Promise.resolve(value));
  const flow = flowPorts ?? {
    view: h.flow.view,
    subscribe: h.flow.subscribe,
    start: () => (job = h.flow.start()),
    choose: (a) => (calls.push(`choose:${a}`), (job = h.flow.choose(a))),
    onForeground: () => (calls.push('flow.onForeground'), h.flow.onForeground()),
  };
  const gate = G.createGate({
    flow,
    trip: {
      resumeFront: () => (calls.push('front'), reply(front)),
      resume: () => (calls.push('back'), reply(back)),
    },
    loadProPlus: async () => void calls.push('loadProPlus'),
    schedule: (callback, ms) => {
      const timer = { callback, ms };
      timers.add(timer);
      return () => timers.delete(timer);
    },
  }, { openAtOnce });
  const states = [];
  gate.subscribe(() => {
    const s = gate.getState();
    states.push(s);
    if (s.mounted && !calls.includes('mounted')) calls.push('mounted');
  });
  const run = async () => {
    await drive(h.ctl, job);
    await settle();
  };
  const screen = () => G.gateScreen(gate.getState().view, gate.getState().lastAction);
  /** 掛かっている時計（ms で選ぶ） */
  const timer = (ms) => [...timers].filter((t) => t.ms === ms);
  return { h, gate, calls, timers, timer, states, run, screen };
}

const screensIn = (states) => states.filter((s) => !s.mounted && G.gateScreen(s.view, s.lastAction) !== null);

describe('起動の順', () => {
  test('印が無い普通の起動：門の画面は 1 度も出ず、印を 1 回読んで前半を流してから中を描く。Pro+ の読み込みも後半も足さない', async () => {
    const dev = device(null);
    const b = await boot(dev);
    b.gate.start();
    equal(b.gate.getState().mounted, false, '印を読むまで中を描かない');
    await b.run();
    equal(b.gate.getState().mounted, true);
    b.gate.afterMount();
    b.gate.afterMount();
    await settle();
    deepEqual(screensIn(b.states), []);
    deepEqual(b.calls, ['front', 'mounted']);
    deepEqual(b.h.ctl.log, [`kv.get:${AKEY}`]);
    equal(b.timers.size, 0, '1 秒の時計も前半の時計も消す');
  });

  test('消す間は中を描かず、続きも流さない。「アプリを開く」の後に 前半 → 中 → Pro+ の読み込み の順', async () => {
    const dev = device();
    const b = await boot(dev);
    b.gate.start();
    await b.run();
    equal(b.gate.getState().view.kind, 'done');
    deepEqual(leftovers(dev), []);
    equal(b.gate.getState().mounted, false);
    deepEqual(b.calls, [], '門の中では続きも中も動かない');
    ok(screensIn(b.states).some((s) => s.view.kind === 'running'));
    deepEqual(actionsOf(b.screen()), ['open_app']);
    b.gate.press('open_app');
    b.gate.press('open_app');
    await settle();
    b.gate.afterMount();
    await settle();
    deepEqual(b.calls, ['front', 'mounted', 'loadProPlus']);
  });

  test('聞き直し → やめる：中を描くのは印が消えた後。二重押しは 1 回だけ消える', async () => {
    const dev = device(old());
    const b = await boot(dev);
    b.gate.start();
    await b.run();
    deepEqual(actionsOf(b.screen()), ['delete_all', 'stop']);
    b.gate.press('retry');
    b.gate.press('keep_new');
    deepEqual(b.calls, [], '出ていないボタンは流れへ渡さない');
    b.gate.press('stop');
    b.gate.press('stop');
    b.gate.press('delete_all');
    deepEqual(b.calls, ['choose:stop']);
    await b.run();
    deepEqual(b.calls, ['choose:stop', 'front', 'mounted']);
    equal(dev.kv.has(AKEY), false);
    ok(screensIn(b.states).every((s) => keys(G.gateScreen(s.view, s.lastAction))[0] !== 'hardDelete.all.gate.running' || s.lastAction !== 'stop'));
  });

  test('ボタンは choose と 1 対 1：すべて削除の二重押しは 1 回の削除', async () => {
    const dev = device(old());
    const b = await boot(dev);
    b.gate.start();
    await b.run();
    b.gate.press('delete_all');
    b.gate.press('delete_all');
    await b.run();
    deepEqual(b.calls, ['choose:delete_all']);
    equal(b.gate.getState().view.kind, 'done');
    equal(b.h.ctl.log.filter((op) => /^db:DELETE FROM trips/.test(op)).length, 1);
  });

  for (const result of ['front_done', 'partial', 'waiting']) {
    test(`前半が ${result}：中を描いた後に後半を流す`, async () => {
      const b = await boot(device(null), { front: { kind: result } });
      b.gate.start();
      await b.run();
      deepEqual(b.calls, ['front', 'mounted']);
      b.gate.afterMount();
      await settle();
      deepEqual(b.calls, ['front', 'mounted', 'back']);
    });
  }

  test('前半が cleared なら後半を流さない。前半が投げても開き、後半を流す', async () => {
    for (const [front, tail] of [[{ kind: 'cleared' }, []], [() => Promise.reject(new Error('x')), ['back']]]) {
      const b = await boot(device(null), { front });
      b.gate.start();
      await b.run();
      b.gate.afterMount();
      await settle();
      deepEqual(b.calls, ['front', 'mounted', ...tail]);
    }
  });

  test('前半が返らない：10 秒で中を描き、後半を流す', async () => {
    const b = await boot(device(null), { front: () => new Promise(() => {}) });
    b.gate.start();
    await b.run();
    equal(b.gate.getState().mounted, false);
    const [timer] = b.timer(10_000);
    timer.callback();
    await settle();
    equal(b.gate.getState().mounted, true);
    b.gate.afterMount();
    await settle();
    deepEqual(b.calls, ['front', 'mounted', 'back']);
  });

  test('前面へ戻る：「やめる」のやり直しは毎回・PX-07 の残りは 1 回だけ。残りが無ければやり直さない', async () => {
    for (const [back, extra] of [[{ kind: 'partial' }, ['back']], [{ kind: 'waiting' }, ['back']], [() => Promise.reject(new Error('x')), ['back']], [{ kind: 'done' }, []]]) {
      const b = await boot(device(null), { front: { kind: 'front_done' }, back });
      b.gate.start();
      await b.run();
      b.gate.afterMount();
      await settle();
      b.calls.length = 0;
      b.gate.onForeground();
      await settle();
      b.gate.onForeground();
      await settle();
      deepEqual(b.calls, ['flow.onForeground', ...extra, 'flow.onForeground']);
    }
  });

  test('「やめる」を保存できず「今回だけ開く」：中を描き、前面へ戻ると取り消しがもう一度走る', async () => {
    const dev = device(old());
    const ctl = makeController();
    const b = await boot(dev, { ctl });
    b.gate.start();
    await b.run();
    ctl.sticky = [{ match: new RegExp(`^kv\\.(set|remove):${AKEY}`), mode: 'throw-before' }];
    b.gate.press('stop');
    await b.run();
    deepEqual(actionsOf(b.screen()), ['stop_again', 'open_once']);
    b.gate.press('open_once');
    await b.run();
    equal(b.gate.getState().mounted, true);
    equal(dev.kv.has(AKEY), true);
    ctl.sticky = [];
    b.gate.onForeground();
    await settle();
    equal(dev.kv.has(AKEY), false);
  });

  test('一度描いた中は、後から画面が替わっても外さない', async () => {
    let listener;
    let view = { kind: 'open' };
    const b = await boot(device(null), {
      flowPorts: { view: () => view, subscribe: (l) => ((listener = l), () => {}), start: async () => {}, choose: async () => {}, onForeground: async () => {} },
    });
    b.gate.start();
    await settle();
    equal(b.gate.getState().mounted, true);
    view = { kind: 'running', slow: false };
    listener();
    equal(b.gate.getState().mounted, true);
  });

  test('流れの start が投げても、印を読んでいる画面に閉じ込めない', async () => {
    const b = await boot(device(null), {
      flowPorts: { view: () => ({ kind: 'checking' }), subscribe: () => () => {}, start: () => Promise.reject(new Error('x')), choose: async () => {}, onForeground: async () => {} },
    });
    b.gate.start();
    await settle();
    equal(b.gate.getState().mounted, true);
  });

  test('1 秒の時計は 1 本：印を読む間から中を描くまで掛け直さず、鳴れば中を描くまで「確認しています。」', async () => {
    let listener;
    let view = { kind: 'checking' };
    const b = await boot(device(null), {
      front: () => new Promise(() => {}),
      flowPorts: { view: () => view, subscribe: (l) => ((listener = l), () => {}), start: async () => {}, choose: async () => {}, onForeground: async () => {} },
    });
    b.gate.start();
    const [first] = b.timer(G.GATE_NOTICE_MS);
    equal(G.GATE_NOTICE_MS, 1_000);
    view = { kind: 'open' };
    listener();
    listener();
    deepEqual(b.timer(G.GATE_NOTICE_MS), [first]);
    equal(b.gate.getState().notice, false);
    first.callback();
    equal(b.gate.getState().notice, true);
    b.timer(10_000)[0].callback();
    await settle();
    equal(b.gate.getState().mounted, true);
    equal(b.timers.size, 0);
  });

  test('中を描いた後の afterMount は 1 回だけ：Pro+ の読み込みも続きの後半も 1 回', async () => {
    const dev = device();
    const b = await boot(dev, { front: { kind: 'front_done' }, back: { kind: 'partial' } });
    b.gate.start();
    await b.run();
    b.gate.press('open_app');
    await settle();
    b.gate.afterMount();
    b.gate.afterMount();
    await settle();
    b.gate.afterMount();
    await settle();
    deepEqual(b.calls, ['front', 'mounted', 'loadProPlus', 'back']);
  });

  for (const [what, fail] of [['投げる', () => { throw new Error('x'); }], ['失敗で返る', () => Promise.reject(new Error('x'))]]) {
    test(`choose が${what}：ボタンの在る画面はボタンが残って押し直せる。ボタンの無い画面なら開く`, async () => {
      for (const after of [null, { kind: 'running', slow: false }]) {
        let listener;
        let view = { kind: 'ask', stage: 'requested', actions: ['delete_all', 'stop'] };
        const chosen = [];
        const b = await boot(device(null), {
          flowPorts: {
            view: () => view,
            subscribe: (l) => ((listener = l), () => {}),
            start: async () => {},
            choose: (a) => {
              chosen.push(a);
              if (after) {
                view = after;
                listener();
              }
              return fail();
            },
            onForeground: async () => {},
          },
        });
        b.gate.start();
        b.gate.press('stop');
        await settle();
        equal(b.gate.getState().lastAction, after ? 'stop' : null);
        equal(b.gate.getState().mounted, Boolean(after), J(after));
        if (!after) {
          deepEqual(actionsOf(b.screen()), ['delete_all', 'stop']);
          b.gate.press('stop');
          await settle();
          deepEqual(chosen, ['stop', 'stop']);
        }
      }
    });
  }

  /** 同じ流れの上の門（Android の Activity の作り直し）。呼ばれた物は `calls` に門の名前つきで残る */
  const gateOn = (flow, name, calls, front = async () => ({ kind: 'nothing' })) => G.createGate({
    flow,
    trip: { resumeFront: () => (calls.push(`${name}:front`), front()), resume: async () => ({ kind: 'done' }) },
    loadProPlus: async () => void calls.push(`${name}:load`),
    schedule: () => () => {},
  });

  test('作り直し：「アプリを開く」の前は完了の画面を出し、押した後の門は出し直さない', async () => {
    const { flow, ctl } = await launch(device());
    const calls = [];
    const first = gateOn(flow, 'a', calls);
    first.start();
    await drive(ctl, flow.start());
    await settle();
    first.stop();
    const second = gateOn(flow, 'b', calls);
    second.start();
    await settle();
    deepEqual([second.getState().view.kind, second.getState().mounted], ['done', false]);
    second.press('open_app');
    await settle();
    second.afterMount();
    second.stop();
    const third = gateOn(flow, 'c', calls);
    equal(G.gateScreen(third.getState().view, null, third.getState().notice), null);
    third.start();
    await settle();
    third.afterMount();
    equal(third.getState().mounted, true);
    deepEqual(calls, ['b:front', 'b:load', 'c:front']);
  });

  test('作り直し：「アプリを開く」の後の前半を待つ間なら、後の門が Pro+ を 1 回読み込む', async () => {
    const { flow, ctl } = await launch(device());
    const calls = [];
    const first = gateOn(flow, 'a', calls, () => new Promise(() => {}));
    first.start();
    await drive(ctl, flow.start());
    await settle();
    first.press('open_app');
    await settle();
    first.stop();
    for (const name of ['b', 'c']) {
      const next = gateOn(flow, name, calls);
      next.start();
      await settle();
      next.afterMount();
      next.stop();
    }
    deepEqual(calls, ['a:front', 'b:front', 'b:load', 'c:front']);
  });

  test('作り直し：外れた門は流れを聞かない（聞き直しの答えの後、続きを流すのは新しい門だけ）。同じ門を始め直すと聞き直す', async () => {
    const { flow, ctl } = await launch(device(old()));
    const calls = [];
    const first = gateOn(flow, 'a', calls);
    first.start();
    await drive(ctl, flow.start());
    first.stop();
    const second = gateOn(flow, 'b', calls);
    second.start();
    second.stop();
    second.start();
    await settle();
    equal(second.getState().view.kind, 'ask');
    second.press('stop');
    for (let i = 0; i < 8; i++) await settle();
    equal(second.getState().mounted, true);
    deepEqual(calls, ['b:front']);
    equal(first.getState().mounted, false);
  });

  test('DB の接続が替わっても「やめる」の記憶が残る：保存できなかった取り消しを、同じ流れがやり直す', async () => {
    const dev = device(old());
    const ctl = makeController();
    const h = await launch(dev, { ctl });
    await drive(ctl, h.flow.start());
    ctl.sticky = [{ match: new RegExp(`^kv\\.(set|remove):${AKEY}`), mode: 'throw-before' }];
    await drive(ctl, h.flow.choose('stop'));
    await drive(ctl, h.flow.choose('open_once'));
    equal(dev.kv.has(AKEY), true);
    ctl.sticky = [];
    await drive(ctl, h.allDeleteFor({ ...h.db }).onForeground());
    equal(dev.kv.has(AKEY), false);
  });

  test('DB の接続が替わっても（Android の Activity の作り直し）流れは 1 つで、新しい接続を使う', async () => {
    const dev = device(old());
    const ctl = makeController();
    const h = await launch(dev, { ctl });
    let used = 0;
    const closed = () => { throw new Error('closed'); };
    const next = Object.fromEntries(Object.entries(h.db).map(([k, f]) => [k, (...a) => ((used += 1), f(...a))]));
    Object.assign(h.db, { execAsync: closed, runAsync: closed, getFirstAsync: closed, getAllAsync: closed, isInTransactionAsync: closed });
    equal(h.allDeleteFor(next), h.flow);
    await drive(ctl, h.flow.start());
    equal(h.flow.view().kind, 'ask');
    await drive(ctl, h.flow.choose('delete_all'));
    equal(h.flow.view().kind, 'done', J(h.flow.view()));
    ok(used > 0);
  });

  test('印を読めない：3 回試した後に普通に開く（画面は出さない）', async () => {
    const dev = device(null);
    const ctl = makeController();
    ctl.sticky = [{ match: new RegExp(`^kv\\.get:${AKEY}`), mode: 'throw-before' }];
    const b = await boot(dev, { ctl });
    b.gate.start();
    await b.run();
    equal(b.gate.getState().mounted, true);
    deepEqual(screensIn(b.states), []);
  });

  test('Web で印が無いと先に分かる時：初めから中を描き、続きは流さない', async () => {
    const b = await boot(device(null), { openAtOnce: true });
    equal(b.gate.getState().mounted, true);
    b.gate.start();
    await b.run();
    b.gate.afterMount();
    await settle();
    deepEqual(b.calls.filter((c) => c !== 'mounted'), []);
  });
});

describe('聞き直しの前は「削除しています」と出さない', () => {
  const newer = (dev) => addTrip(dev, 9);
  const failOnce = (ctl, match) => (ctl.sticky = [{ match, mode: 'throw-before' }]);
  /** 画面の列に、消している文が 1 つも無い */
  const quiet = (views, what) => {
    ok(views.some((v) => v.kind === 'running'), what);
    for (const view of views) {
      for (const text of ['running', 'keepOpen']) ok(!keys(G.gateScreen(view, null) ?? { texts: [] }).includes(`hardDelete.all.gate.${text}`), `${what}: ${J(view)}`);
    }
  };
  for (const [what, stored, prepare] of [
    ['requested の古い印', old(), () => {}],
    ['requested の新しい印と後の旅行', marker(), newer],
    ['started と後の旅行', marker({ stage: 'started' }), newer],
  ]) {
    test(`起動から：${what}`, async () => {
      const dev = device(stored);
      prepare(dev);
      const h = await launch(dev);
      const views = [];
      h.flow.subscribe(() => views.push(h.flow.view()));
      await drive(h.ctl, h.flow.start());
      equal(h.flow.view().kind, 'ask', J(h.flow.view()));
      quiet(views, what);
    });
  }

  for (const [what, stored, match, prepare] of [
    ['上限の読み取りに失敗してから（requested）', old(), /^db:SELECT/, () => {}],
    ['検査に失敗してから聞き直す（started）', marker({ stage: 'started' }), /^db:SELECT/, newer],
    ['消す途中で失敗し、後の旅行が増えてから', marker(), /^db:DELETE FROM trips/, newer],
  ]) {
    test(`「もう一度試す」から：${what}`, async () => {
      const dev = device(stored);
      const ctl = makeController();
      const h = await launch(dev, { ctl });
      failOnce(ctl, match);
      await drive(h.ctl, h.flow.start());
      equal(h.flow.view().kind, 'failed', J(h.flow.view()));
      ctl.sticky = [];
      prepare(dev);
      wall.ms = NOW.getTime() + 121_000;
      const views = [];
      h.flow.subscribe(() => views.push(h.flow.view()));
      await drive(h.ctl, h.flow.choose('retry'));
      equal(h.flow.view().kind, 'ask', J(h.flow.view()));
      quiet(views, what);
    });
  }
});

describe('Web の先読み', () => {
  test('2 つの印のキーが無ければ最初から開く。どちらかが在る・読めなければ門を通る。サーバーの出力は中を描く', async () => {
    const web = await import('../../hooks/use-hard-delete-db.ts');
    equal(web.useHardDeleteDb(), null);
    equal(web.canOpenAtOnce(), true, 'window が無い（静的な出力）');
    const set = new Set();
    globalThis.window = {};
    globalThis.localStorage = { getItem: (k) => (set.has(k) ? 'x' : null) };
    try {
      equal(web.canOpenAtOnce(), true);
      for (const key of [AKEY, TKEY]) {
        set.add(`travelrate:${key}`);
        equal(web.canOpenAtOnce(), false, key);
        set.clear();
      }
      globalThis.localStorage = { getItem: () => { throw new Error('denied'); } };
      equal(web.canOpenAtOnce(), false);
    } finally {
      delete globalThis.window;
      delete globalThis.localStorage;
    }
  });
});

// ─── 静的な守り ────────────────────────────────────────────────────────────────

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const strip = (code) => code.replace(/\r\n/g, '\n').replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const read = (path) => strip(readFileSync(join(ROOT, path), 'utf8'));
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const path = join(dir, e.name);
  if (e.isDirectory()) return sources(path);
  return /\.(tsx?|jsx?)$/.test(e.name) && !/\.(test|fixture)\.|\.d\.ts$/.test(e.name) ? [path] : [];
});
const CODE = new Map(sources(join(ROOT, 'src')).map((p) => [relative(ROOT, p).replace(/\\/g, '/'), strip(readFileSync(p, 'utf8'))]));
const filesWith = (re) => [...CODE].filter(([, code]) => re.test(code)).map(([name]) => name).sort();

describe('静的な守り', () => {
  const layout = read('src/app/_layout.tsx');

  test('_layout：門が DbProvider の中で ProPlusBoot・FxAutoRefresh・Stack をまとめて包む。並びは今までと同じ', () => {
    const body = layout.slice(layout.indexOf('<DbProvider>'), layout.indexOf('</DbProvider>'));
    const tags = [...body.matchAll(/<\/?([A-Z]\w*)(?:\.\w+)?/g)].map((m) => m[0]).filter((t) => !t.includes('Stack.Screen') && t !== '<Stack.Screen');
    deepEqual(tags.filter((t, i) => !(t === '<Stack' && tags[i - 1] === '<Stack')), [
      '<DbProvider', '<HardDeleteGate', '<ProPlusBoot', '<FxAutoRefresh', '<AppleCompanionBoot', '<NotificationSyncBoot', '<ShareInboxBoot', '<ThemeProvider', '<AnimatedSplashOverlay', '<Stack', '</Stack', '</ThemeProvider', '</HardDeleteGate',
    ]);
    ok(!/&&|\?\s*\(/.test(body), '条件で付け外ししない');
    equal((layout.match(/<HardDeleteGate>/g) ?? []).length, 1);
  });

  test('_layout：門の中の部品は、条件つきで描かない（子は要素とコメントだけ・return は 1 つ）', () => {
    const file = ts.createSourceFile('_layout.tsx', readFileSync(join(ROOT, 'src/app/_layout.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const root = file.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'RootLayout');
    const conditional = [];
    let returns = 0;
    let gates = 0;
    const inGate = (node) => {
      if (ts.isJsxSelfClosingElement(node) || (ts.isJsxText(node) && node.containsOnlyTriviaWhiteSpaces) || (ts.isJsxExpression(node) && !node.expression)) return;
      if (ts.isJsxElement(node)) node.children.forEach(inGate);
      else conditional.push(node.getText(file));
    };
    const visit = (node) => {
      if (ts.isReturnStatement(node) && node.parent === root.body) returns += 1;
      else if (ts.isIfStatement(node) && node.getText(file).includes('return')) conditional.push(node.getText(file));
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === 'HardDeleteGate') {
        gates += 1;
        inGate(node);
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(root);
    deepEqual([gates, returns, conditional], [1, 1, []]);
  });

  test('_layout：Stack の画面の一覧と順（`settings` は UX-02 U7a で足した）', () => {
    deepEqual([...layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]), [
      '(tabs)', 'settings', 'rate-setup', 'data-management', 'ai-consents', 'trip-csv-export', 'help', 'app-info', 'pro', 'purchase-confirm', 'trip-create', 'pro-features', 'trip-list', 'trip-edit',
      'trip-cover-position', 'trip-records', 'trip-record-edit', 'trip-record-add', 'currency-select', 'translation-language-select', 'fx-settings', 'fx-consent',
      'trip-created', 'purchase-complete', 'purchase-restore',
    ]);
  });

  const gate = read('src/components/hard-delete-gate.tsx');

  test('部品：中は mounted の時だけ。出す画面が無い間は何も描かない。Modal を使わない', () => {
    ok(/if \(!mounted\) return face;/.test(gate));
    // 中の包みは 1 つで、いつも同じ形（覆う時も中を外さない）
    ok(/<View\s+style=\{styles\.inner\}[^>]*>\s*\{children\}\s*<\/View>\s*\{screen && \(/.test(gate));
    equal((gate.match(/\{children\}/g) ?? []).length, 1);
    ok(!/\bModal\b/.test(gate));
  });

  test('部品：中の包みは平らにさせない（覆う時に native の木を付け直さない）', () => {
    ok(/<View\s+style=\{styles\.inner\}(\s*\/\/[^\n]*\n)*\s*collapsable=\{false\}/.test(gate));
  });

  test('部品：スプラッシュを消す・戻るを止めるのは、門の画面を出した時だけ', () => {
    ok(/const blocking = screen !== null;/.test(gate));
    ok(/if \(blocking\) void SplashScreen\.hideAsync\(\);/.test(gate));
    equal((gate.match(/hideAsync/g) ?? []).length, 1);
    ok(/if \(!blocking \|\| Platform\.OS !== 'android'\) return undefined;\s*const subscription = BackHandler\.addEventListener\('hardwareBackPress', \(\) => true\);\s*return \(\) => subscription\.remove\(\);/.test(gate));
  });

  test('部品：読み上げ・ボタンの名前・スクロールの中・文は折り返す（色と数字の直書きなし）', () => {
    ok(/AccessibilityInfo\.announceForAccessibility\(message\)/.test(gate));
    ok(/accessibilityRole="button"\s*accessibilityLabel=\{title\}/.test(gate));
    ok(gate.indexOf('<ScrollView') < gate.indexOf('<GateButton') && gate.indexOf('<GateButton') < gate.indexOf('</ScrollView>'));
    ok(!/numberOfLines|allowFontScaling|maxFontSizeMultiplier|#[0-9A-Fa-f]{3,8}\b|\bheight:\s*\d/.test(gate));
  });

  /** `RootLayout` の中で、門の外に在る部品と、本体が呼ぶ hook。増えたら「全データを消している間に動いてよい物か」を問う */
  test('_layout：門の外の部品と、RootLayout の hook は決まった物だけ', () => {
    const file = ts.createSourceFile('_layout.tsx', readFileSync(join(ROOT, 'src/app/_layout.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const root = file.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'RootLayout');
    const outside = [];
    const hooks = [];
    const visit = (node, inside) => {
      const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
      const tag = opening?.tagName.getText(file);
      if (tag && !inside) outside.push(tag);
      if (ts.isCallExpression(node) && /(^|\.)use([A-Z]\w*)?$/.test(node.expression.getText(file))) hooks.push(node.expression.getText(file));
      ts.forEachChild(node, (child) => visit(child, inside || tag === 'HardDeleteGate'));
    };
    visit(root, false);
    const ask = 'この物は、全データを消している間・聞き直しの間に動いてよいか（DB・kv・ファイル・通知へ書かないか）。書き得るなら HardDeleteGate の中へ置く';
    // GestureHandlerRootView：素通しの View ／ DbProvider：DB を開いて移行するだけ（門が DB を使う） ／ HardDeleteGate：門
    deepEqual(outside, ['GestureHandlerRootView', 'DbProvider', 'HardDeleteGate'], ask);
    // useColorScheme・useT：読むだけ ／ usePurchasesInit：RevenueCat の SDK と課金の store（門が消す物ではない） ／ useEffect：Web の言語の切り替えだけ
    deepEqual(hooks, ['useColorScheme', 'useT', 'usePurchasesInit', 'useEffect'], ask);
    const effect = /useEffect\(\(\) => \{\s*if \(Platform\.OS === 'web'\) applyDeviceLanguage\(\);\s*\}, \[\]\);/;
    ok(effect.test(layout), ask);
  });

  const hook = read('src/hooks/use-hard-delete-resume.ts');

  test('hook：前面へ戻った時を門へ渡し、後半は中を描いた後。useSyncExternalStore は静的な出力の口も渡す', () => {
    ok(/AppState\.addEventListener\('change', \(next\) => \{\s*if \(next === 'active'\) gate\.onForeground\(\);/.test(hook));
    ok(/return \(\) => \{\s*subscription\.remove\(\);\s*gate\.stop\(\);\s*\};/.test(hook));
    ok(/if \(state\.mounted\) gate\.afterMount\(\);/.test(hook));
    ok(/useSyncExternalStore\(gate\.subscribe, gate\.getState, gate\.getState\)/.test(hook));
  });

  test('旅行の削除を始める口は旅行の削除の部品だけ（HD-09）。全データの確認の口を呼ぶのは確認の部品だけ（HD-10）', () => {
    ok(CODE.size > 200);
    deepEqual(filesWith(/\.deleteTrip\(/), ['src/components/trip-delete.tsx']);
    // 分割代入（`const { deleteTrip } = tripDeleteFor(db)`）も：削除の実体を手にするファイルには、この名前を書かない
    const holders = filesWith(/\btripDeleteFor\b|from\s+['"][^'"]*hard-delete\/trip-delete(\.native)?['"]/);
    ok(holders.includes('src/hooks/use-hard-delete-resume.ts'));
    deepEqual(holders.filter((f) => /\bdeleteTrip\b/.test(CODE.get(f))), ['src/components/trip-delete.tsx']);
    // 確認の後の 1 か所だけ（I-13）：部品の中の呼び出しは 1 つで、2 回目の確認の後の口 `remove` の中
    equal(CODE.get('src/components/trip-delete.tsx').match(/\bdeleteTrip\b/g).length, 1);
    ok(/remove: \(tripId, onSlow\) => tripDeleteFor\(db!\)\.deleteTrip\(tripId, \{ onSlow \}\)/.test(CODE.get('src/components/trip-delete.tsx')));
    equal(CODE.get('src/lib/hard-delete/trip-delete-screen-core.ts').match(/ports\.remove\(/g).length, 1);
    // 流れを手にするのは結線の hook だけ（下）。その先（門の決め・部品）にも確認の口は無い
    for (const file of ['src/hooks/use-hard-delete-resume.ts', 'src/lib/hard-delete/gate-core.ts', 'src/components/hard-delete-gate.tsx']) {
      ok(!/\b(confirm|precheck|deleteTrip)\b/.test(CODE.get(file)), file);
    }
    // 全データの確認の口：呼ぶのは部品の 1 つで、呼び出しは口 `confirm` の 1 か所。画面の決めがそれを呼ぶのも 1 か所
    deepEqual(filesWith(/\ballDeleteFor\([^)]*\)\.(confirm|precheck)\(/), ['src/components/domain/AllDataDeleteSheet.tsx']);
    equal(CODE.get('src/components/domain/AllDataDeleteSheet.tsx').match(/\.confirm\(/g).length, 1);
    equal(CODE.get('src/lib/hard-delete/all-delete-screen-core.ts').match(/ports\.confirm\(/g).length, 1);
    deepEqual(filesWith(/\b(allDeleteFor|tripDeleteFor)\b/), [
      'src/components/domain/AllDataDeleteSheet.tsx', 'src/components/trip-delete.tsx', 'src/hooks/use-hard-delete-resume.ts', 'src/lib/hard-delete/all-delete.native.ts', 'src/lib/hard-delete/all-delete.ts',
      'src/lib/hard-delete/trip-delete.native.ts', 'src/lib/hard-delete/trip-delete.ts',
    ]);
    deepEqual(filesWith(/\bHardDeleteGate\b/), ['src/app/_layout.tsx', 'src/components/hard-delete-gate.tsx']);
  });
});

/** オブジェクトの項目として書かれた名前（型の宣言・コメント・文字列は数えない） */
function wiredNames(source) {
  const file = ts.createSourceFile('wiring.ts', source, ts.ScriptTarget.Latest, true);
  const names = new Set();
  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) for (const p of node.properties) if (p.name) names.add(p.name.getText(file));
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

/**
 * 通知・ウィジェット・Watch の見張り：門は `notAttached` を知らせない（この版に無いので）。入れた時に、消す口も知らせも無いままにしない。
 * `sources`：`pkg`（package.json）・`config`（app.json・app.config.js の文）・`natives`（modules・targets の下の名前と設定の文）・
 * `wiring`（Pro+ の engine に口を渡すファイルの文の配列）・`gate`（`gate-core.ts`）・`swift`（repo の `.swift` の文）
 * 残る抜け道：名前に notif・messaging・onesignal の無い通知の部品、口の名前の項目を engine の hooks でない所に書いた時
 */
function unwiredPorts({ pkg, config, natives, wiring, gate, swift = [] }) {
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies });
  const target = [...deps, config, ...natives].join('\n');
  const needed = [
    ...(deps.some((d) => /notif(ee|ication)|onesignal|messaging/i.test(d)) ? ['cancelNotifications', 'cancelAllNotifications'] : []),
    ...(/widget/i.test(target) || swift.some((code) => /^\s*(@\w+\s+)?import\s+WidgetKit\b/m.test(code)) ? ['replaceProjection'] : []),
    ...(/watch(?!er|man|ing)/i.test(target) || swift.some((code) => /^\s*(@\w+\s+)?import\s+WatchConnectivity\b/m.test(code)) ? ['clearWatchData'] : []),
  ];
  if (/hardDelete\.all\.gate\.notAttached/.test(gate) && /view\.notAttached/.test(gate)) return [];
  const wired = new Set(wiring.flatMap((code) => [...wiredNames(code)]));
  return needed.filter((port) => !wired.has(port));
}

describe('通知・ウィジェット・Watch を入れた時の見張り', () => {
  const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []).flatMap((e) => {
    if (e.name === 'node_modules') return [];
    const path = join(dir, e.name);
    const name = relative(ROOT, path).replace(/\\/g, '/');
    if (e.isDirectory()) return [name, ...walk(path)];
    return /\.(json|podspec|rb|js)$/.test(e.name) ? [name, readFileSync(path, 'utf8')] : [name];
  });
  const swiftIn = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []).flatMap((e) => {
    if (e.name === 'node_modules') return [];
    const path = join(dir, e.name);
    if (e.isDirectory()) return swiftIn(path);
    return e.name.endsWith('.swift') ? [readFileSync(path, 'utf8')] : [];
  });
  const none = { pkg: { dependencies: { expo: '1' }, scripts: { dev: 'node --watch' } }, config: '{"plugins":["expo-router"]}', natives: ['modules/translation'], wiring: [], gate: '' };

  test('今のコード：消す口の無いまま、通知・ウィジェット・Watch が入っていない', () => {
    const engine = read('src/lib/proplus/proplus-engine-core.ts');
    deepEqual([...engine.match(/const DELETE_PORTS[^=]*= \[([^\]]*)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]),
      ['cancelNotifications', 'cancelAllNotifications', 'replaceProjection', 'clearWatchData'], '口が増えたら、下の判定にも足す');
    const sources = {
      pkg: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')),
      config: ['app.json', 'app.config.js'].map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n'),
      natives: [...walk(join(ROOT, 'modules')), ...walk(join(ROOT, 'targets'))],
      wiring: ['src/stores/proplus-store.ts', 'src/lib/proplus/proplus-storage.ts', 'src/lib/proplus/proplus-storage.web.ts'].map(read),
      swift: ['modules', 'targets', 'plugins', 'ios'].flatMap((d) => swiftIn(join(ROOT, d))),
      gate: read('src/lib/hard-delete/gate-core.ts'),
    };
    ok(sources.natives.length > 4);
    ok(sources.swift.length > 5);
    deepEqual(unwiredPorts(sources), [], 'する事：`src/stores/proplus-store.ts` の createProPlusEngine の hooks に、この口（全データ・Pro+ の削除が呼ぶ消す処理）をつなぐ。'
      + 'つなげない版を出すなら、門の完了の画面の知らせ（`gate-core.ts` の view.notAttached と `hardDelete.all.gate.notAttached`・13 言語・設計書 §13）を戻す');
  });

  test('判定は落ちる側も働く', () => {
    deepEqual(unwiredPorts(none), []);
    const dep = (name) => ({ ...none, pkg: { dependencies: { [name]: '1' } } });
    deepEqual(unwiredPorts(dep('expo-notifications')), ['cancelNotifications', 'cancelAllNotifications']);
    deepEqual(unwiredPorts({ ...dep('expo-notifications'), wiring: ['create({ hooks: { cancelNotifications } })'] }), ['cancelAllNotifications']);
    deepEqual(unwiredPorts({ ...dep('expo-notifications'), wiring: ['create({ hooks: { cancelNotifications, async cancelAllNotifications() {} } })'] }), []);
    const typesOnly = 'type Hooks = { cancelNotifications(): void; cancelAllNotifications: () => void }; const s = "cancelNotifications"; // cancelAllNotifications';
    deepEqual(unwiredPorts({ ...dep('expo-notifications'), wiring: [typesOnly] }), ['cancelNotifications', 'cancelAllNotifications']);
    for (const name of ['@notifee/react-native', 'react-native-push-notification', 'react-native-onesignal', '@react-native-firebase/messaging']) {
      deepEqual(unwiredPorts(dep(name)), ['cancelNotifications', 'cancelAllNotifications'], name);
    }
    deepEqual(unwiredPorts({ ...none, swift: ['import SwiftUI\nimport WidgetKit\n'] }), ['replaceProjection']);
    deepEqual(unwiredPorts({ ...none, swift: ['@preconcurrency import WatchConnectivity'] }), ['clearWatchData']);
    deepEqual(unwiredPorts({ ...none, swift: ['// import WidgetKit はしない\nimport Vision'] }), []);
    deepEqual(unwiredPorts(dep('expo-widgets')), ['replaceProjection']);
    deepEqual(unwiredPorts(dep('react-native-watch-connectivity')), ['clearWatchData']);
    deepEqual(unwiredPorts({ ...none, config: '{"plugins":["./plugins/with-home-widget"]}' }), ['replaceProjection']);
    deepEqual(unwiredPorts({ ...none, natives: ['targets/watch', 'targets/watch/expo-target.config.js'] }), ['clearWatchData']);
    deepEqual(unwiredPorts({ ...none, natives: ['modules/WatchBridge'] }), ['clearWatchData']);
    deepEqual(unwiredPorts({ ...none, natives: ['targets/widget', "module.exports = { type: 'widget' };"] }), ['replaceProjection']);
    const gate = "if (view.notAttached.length > 0) texts.push({ key: 'hardDelete.all.gate.notAttached' });";
    deepEqual(unwiredPorts({ ...dep('expo-notifications'), gate }), []);
  });
});
