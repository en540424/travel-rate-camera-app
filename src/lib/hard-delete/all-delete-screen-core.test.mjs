/** `all-delete-screen-core.ts` の試験（HD-10。設計書 §4・§6-2・§6-3）：段 × 操作の表・結果ごとの文・13 言語の辞書 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { describe, test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const { createAllDeleteScreen, firstTexts, sheetTexts } = await import('./all-delete-screen-core.ts');
const { matchesConfirmWord } = await import('./confirm-word-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

function ports(over = {}) {
  const log = { alerts: [], precheck: 0, confirm: 0, onSlow: null, csv: 0 };
  const state = { focused: true, busy: false };
  return {
    log,
    state,
    alert: (title, body, buttons, onDismiss) => log.alerts.push({ title, body, buttons, onDismiss }),
    focused: () => state.focused,
    busy: () => state.busy,
    openCsv: () => void (log.csv += 1),
    precheck: over.precheck ?? (async () => (log.precheck++, 'ok')),
    confirm: over.confirm ?? (async (onSlow) => ((log.confirm++), (log.onSlow = onSlow), { kind: 'reloading' })),
  };
}
const press = (p, label) => p.log.alerts.at(-1).buttons.find((b) => b.label === label).onPress();
const target = { csv: false, readOnlyNote: false };

/** 画面を、その段まで進める */
async function at(phase, p = ports()) {
  const screen = createAllDeleteScreen();
  if (phase === 'idle') return { screen, p };
  if (phase === 'checking') {
    const hang = deferred();
    p.precheck = () => hang.promise;
    void screen.open(target, p);
    return { screen, p, hang };
  }
  await screen.open(target, p);
  if (phase === 'first') return { screen, p };
  press(p, 'hardDelete.next');
  if (phase === 'second') return { screen, p };
  screen.type('削除');
  if (phase === 'running') {
    const hang = deferred();
    p.confirm = (onSlow) => ((p.log.confirm++), (p.log.onSlow = onSlow), hang.promise);
    void screen.submit('削除', p);
    return { screen, p, hang };
  }
  if (phase === 'result') p.confirm = async () => (p.log.confirm++, { kind: 'not_started' });
  await screen.submit('削除', p);
  return { screen, p };
}

describe('段 × 操作', () => {
  const ACTIONS = {
    open: (s, p) => s.open(target, p),
    type: (s) => s.type('x'),
    cancel: (s) => s.cancel(),
    submit: (s, p) => s.submit('削除', p),
    close: (s) => s.close(),
  };
  /** 段ごとに、操作で移る先。書いていない組は、何も変わらない */
  const TABLE = {
    idle: { open: 'first' },
    checking: {},
    first: {},
    second: { cancel: 'idle' },
    running: {},
    reload: {},
    result: { close: 'idle' },
  };
  for (const [phase, row] of Object.entries(TABLE)) {
    for (const [name, run] of Object.entries(ACTIONS)) {
      test(`${phase} で ${name}`, async () => {
        const { screen, p } = await at(phase);
        equal(screen.getState().phase, phase);
        const before = screen.getState();
        const counts = [p.log.confirm, p.log.alerts.length];
        void run(screen, p);
        await tick();
        equal(screen.getState().phase, row[name] ?? phase);
        // 語が合わない入力（'x'）以外で、消す口は呼ばれない
        if (!(phase === 'second' && name === 'submit')) equal(p.log.confirm, counts[0]);
        if (!row[name] && !(phase === 'second' && (name === 'type' || name === 'submit'))) {
          deepEqual(screen.getState(), before);
          equal(p.log.alerts.length, counts[1]);
        }
      });
    }
  }
});

describe('確認の前に何も呼ばない', () => {
  test('検査 → 1 回目 → シート → 語 → confirm の順。confirm は 1 回だけ', async () => {
    const order = [];
    const p = ports({ precheck: async () => (order.push('precheck'), 'ok'), confirm: async () => (order.push('confirm'), { kind: 'reloading' }) });
    const screen = createAllDeleteScreen();
    await screen.open(target, p);
    equal(p.log.alerts[0].title, 'hardDelete.all.first.title');
    deepEqual(order, ['precheck']);
    press(p, 'hardDelete.next');
    screen.type('削');
    await screen.submit('削除', p);
    deepEqual(order, ['precheck']);
    screen.type('削除');
    deepEqual(order, ['precheck']);
    await Promise.all([screen.submit('削除', p), screen.submit('削除', p), screen.submit('削除', p)]);
    deepEqual(order, ['precheck', 'confirm']);
    equal(screen.getState().phase, 'reload');
    equal(screen.getState().input, '');
  });

  test('二度押し：検査の間・確認の間の open は何もしない', async () => {
    const hang = deferred();
    let calls = 0;
    const p = ports({ precheck: () => (calls++, hang.promise) });
    const screen = createAllDeleteScreen();
    void screen.open(target, p);
    await screen.open(target, p);
    hang.resolve('ok');
    await tick();
    await screen.open(target, p);
    equal(calls, 1);
    equal(p.log.alerts.length, 1);
  });

  test('1 回目のキャンセル・Android で閉じた：何も起きず、古い「次へ」は効かない', async () => {
    for (const way of ['cancel', 'dismiss']) {
      const { screen, p } = await at('first');
      const old = p.log.alerts.at(-1);
      if (way === 'cancel') press(p, 'common.cancel');
      else old.onDismiss();
      equal(screen.getState().phase, 'idle');
      old.buttons.find((b) => b.label === 'hardDelete.next').onPress();
      equal(screen.getState().phase, 'idle');
      // 次の確認が始まった後の、古いボタンも効かない
      await screen.open(target, p);
      old.buttons.find((b) => b.label === 'hardDelete.next').onPress();
      equal(screen.getState().phase, 'first');
    }
  });

  test('シートのキャンセルは入力を消す', async () => {
    const { screen, p } = await at('second');
    screen.type('削除');
    screen.cancel();
    deepEqual([screen.getState().phase, screen.getState().input], ['idle', '']);
    await screen.open(target, p);
    press(p, 'hardDelete.next');
    equal(screen.getState().input, '');
    equal(p.log.confirm, 0);
  });

  test('手前でない・外れた画面では、ボタンも検査の結果も効かない', async () => {
    for (const lose of [(s, p) => void (p.state.focused = false), (s) => s.detach()]) {
      const a = await at('checking');
      lose(a.screen, a.p);
      a.hang.resolve('ok');
      await tick();
      deepEqual([a.screen.getState().phase, a.p.log.alerts.length], ['idle', 0]);
      const b = await at('first');
      lose(b.screen, b.p);
      press(b.p, 'hardDelete.next');
      equal(b.screen.getState().phase, 'idle');
      const c = await at('second');
      c.screen.type('削除');
      lose(c.screen, c.p);
      await c.screen.submit('削除', c.p);
      equal(c.p.log.confirm, 0);
    }
  });

  test('ほかの処理が動いている間は始めない（行を押した時と、「すべて削除」の時の両方）', async () => {
    const a = ports();
    a.state.busy = true;
    const screen = createAllDeleteScreen();
    await screen.open(target, a);
    deepEqual([screen.getState().phase, a.log.precheck, a.log.alerts[0].body], ['idle', 0, ['hardDelete.all.failed.busy']]);
    const b = await at('second');
    b.screen.type('削除');
    b.p.state.busy = true;
    await b.screen.submit('削除', b.p);
    deepEqual([b.screen.getState().phase, b.screen.getState().message, b.p.log.confirm], ['result', 'hardDelete.all.failed.busy', 0]);
  });
});

describe('結果ごとの文', () => {
  const RESULTS = {
    newer_version: 'hardDelete.failed.newerVersion',
    unreadable: 'hardDelete.all.failed.unreadable',
    not_started: 'hardDelete.failed.notStarted',
    not_started_after: 'hardDelete.all.failed.notStartedAfter',
    reopen: 'hardDelete.all.failed.reopen',
  };
  for (const [kind, message] of Object.entries(RESULTS)) {
    test(`confirm が ${kind}`, async () => {
      const { screen, p } = await at('second', ports({ confirm: async () => ({ kind }) }));
      screen.type('削除');
      await screen.submit('削除', p);
      deepEqual([screen.getState().phase, sheetTexts(screen.getState())], ['result', [message]]);
      screen.close();
      equal(screen.getState().phase, 'idle');
    });
    test(`シートが外れた後の ${kind} も知らせる`, async () => {
      const { screen, p, hang } = await at('running');
      screen.detach();
      hang.resolve({ kind });
      await tick();
      deepEqual(p.log.alerts.at(-1).body, [message]);
      equal(screen.getState().phase, 'idle');
    });
  }
  test('confirm が busy：失敗と言わず、シートを閉じる（案内は門の覆い）', async () => {
    const { screen, p } = await at('second', ports({ confirm: async () => ({ kind: 'busy' }) }));
    const alerts = p.log.alerts.length;
    screen.type('削除');
    await screen.submit('削除', p);
    deepEqual([screen.getState().phase, p.log.alerts.length], ['idle', alerts]);
  });
  for (const kind of ['reloading']) {
    test(`confirm が ${kind}：案内のまま（閉じる口は無い）`, async () => {
      const { screen, p } = await at('second', ports({ confirm: async () => ({ kind }) }));
      screen.type('削除');
      await screen.submit('削除', p);
      deepEqual([screen.getState().phase, sheetTexts(screen.getState())], ['reload', ['hardDelete.all.reopen']]);
      screen.close();
      screen.cancel();
      equal(screen.getState().phase, 'reload');
    });
  }
  test('confirm が投げた：成功と扱わず、開き直しを案内する', async () => {
    const { screen, p, hang } = await at('running');
    hang.reject(new Error('x'));
    await tick();
    deepEqual([screen.getState().phase, screen.getState().message], ['result', 'hardDelete.all.gate.reopenHint']);
    equal(p.log.confirm, 1);
  });
  test('30 秒返らない知らせで、writeSlow の文に替わる（保留のまま）', async () => {
    const { screen, p } = await at('running');
    deepEqual(sheetTexts(screen.getState()), ['hardDelete.all.reopen']);
    p.log.onSlow();
    deepEqual([screen.getState().phase, sheetTexts(screen.getState())], ['running', ['hardDelete.all.writeSlow']]);
  });
  test('precheck の結果：ok の時だけ確認を出す。知らない結果・投げた時も通さない', async () => {
    for (const [value, message] of [
      ['newer_version', 'hardDelete.failed.newerVersion'], ['unreadable', 'hardDelete.all.failed.unreadable'],
      ['something_else', 'hardDelete.all.failed.unreadable'], [null, 'hardDelete.all.failed.unreadable'],
    ]) {
      const p = ports({ precheck: async () => {
        if (value === null) throw new Error('x');
        return value;
      } });
      const screen = createAllDeleteScreen();
      await screen.open(target, p);
      deepEqual([screen.getState().phase, p.log.alerts.map((a) => a.body), p.log.confirm], ['idle', [[message]], 0]);
    }
  });
});

test('1 回目の文：CSV の案内は書き出せる人だけ、閲覧のみの注記は無料版だけ', () => {
  deepEqual(firstTexts({ csv: false, readOnlyNote: false }), ['hardDelete.all.first.body']);
  deepEqual(firstTexts({ csv: true, readOnlyNote: false }), ['hardDelete.all.first.body', 'hardDelete.all.first.csv']);
  deepEqual(firstTexts({ csv: false, readOnlyNote: true }), ['hardDelete.all.first.body', 'hardDelete.all.first.readOnlyTrips']);
});

test('CSV のボタンは書き出せる人だけ。押すと段は idle に戻って一覧を開き、確認は出し直さず、古いボタンは効かない', async () => {
  const labels = (p) => p.log.alerts.at(-1).buttons.map((b) => b.label);
  const without = ports();
  await createAllDeleteScreen().open(target, without);
  deepEqual(labels(without), ['common.cancel', 'hardDelete.next']);

  const p = ports();
  const screen = createAllDeleteScreen();
  await screen.open({ csv: true, readOnlyNote: false }, p);
  deepEqual(labels(p), ['common.cancel', 'hardDelete.exportCsv', 'hardDelete.next']);
  const old = p.log.alerts.at(-1);
  press(p, 'hardDelete.exportCsv');
  deepEqual([screen.getState().phase, p.log.csv, p.log.alerts.length, p.log.confirm], ['idle', 1, 1, 0]);
  for (const b of old.buttons) b.onPress();
  deepEqual([screen.getState().phase, p.log.csv], ['idle', 1]);

  // 手前でない時は開かない
  await screen.open({ csv: true, readOnlyNote: false }, p);
  p.state.focused = false;
  press(p, 'hardDelete.exportCsv');
  deepEqual([screen.getState().phase, p.log.csv], ['idle', 1]);
});

test('辞書 13 言語：CSV の案内はボタンの語を、閲覧のみの注記は記録の画面の名前を、そのまま含む', () => {
  for (const [language, dict] of Object.entries(DICTIONARIES)) {
    ok(dict['hardDelete.all.first.csv'].includes(dict['hardDelete.exportCsv']), `${language} csv`);
    ok(dict['hardDelete.all.first.readOnlyTrips'].includes(dict['nav.tripRecords']), `${language} readOnly`);
    for (const key of ['hardDelete.trip.first.readOnly', 'tripCsvExport.note', 'tripCsvExport.empty', 'tripCsvExport.orphan', 'tripCsvExport.failed', 'tripCsvExport.retry']) {
      ok(typeof dict[key] === 'string' && dict[key] !== '', `${language} ${key}`);
    }
  }
});

test('辞書 13 言語：画面の全部のキーが在り、語は設計書 §6-3 の表のとおりで、案内の {word} に入る', () => {
  const WORDS = {
    ja: '削除', en: 'DELETE', ko: '삭제', 'zh-Hans': '删除', 'zh-Hant': '刪除', th: 'ลบ', vi: 'XÓA',
    id: 'HAPUS', fr: 'SUPPRIMER', de: 'LÖSCHEN', es: 'ELIMINAR', it: 'ELIMINA', pt: 'APAGAR',
  };
  const keys = [
    ...['section', 'row', 'first.title', 'first.body', 'first.readOnlyTrips', 'first.csv', 'second.title', 'second.body', 'note.outside',
      'note.plan', 'prompt', 'word', 'confirm', 'reopen', 'failed.unreadable', 'failed.notStartedAfter', 'failed.reopen', 'failed.busy', 'writeSlow']
      .map((k) => `hardDelete.all.${k}`),
    'hardDelete.note.subscription', 'hardDelete.note.photos', 'hardDelete.next', 'hardDelete.failed.notStarted', 'hardDelete.failed.newerVersion',
    'hardDelete.all.gate.reopenHint', 'common.cancel', 'common.close', 'common.ok',
  ];
  deepEqual(Object.keys(DICTIONARIES).sort(), Object.keys(WORDS).sort());
  for (const [language, dict] of Object.entries(DICTIONARIES)) {
    for (const key of keys) ok(typeof dict[key] === 'string' && dict[key] !== '', `${language} ${key}`);
    equal(dict['hardDelete.all.word'], WORDS[language], language);
    ok(dict['hardDelete.all.prompt'].includes('{word}'), language);
    ok(matchesConfirmWord(dict['hardDelete.all.word'], dict['hardDelete.all.word']), language);
    // 削除を始める前の入口の名前は、門の聞き直しが引く名前と同じ
    ok(dict['hardDelete.all.gate.askBefore'].includes(dict['hardDelete.all.row']), `${language} row`);
    // 日本語の「終了」は旅行の終了なので、開き直しの案内は「閉じて」
    if (language === 'ja') for (const k of ['reopen', 'failed.reopen', 'failed.busy', 'writeSlow']) ok(!dict[`hardDelete.all.${k}`].includes('終了'), k);
  }
});
