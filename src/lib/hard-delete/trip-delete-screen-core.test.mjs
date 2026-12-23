/**
 * PX-07 の画面の決め（HD-09）：確認の前に何も呼ばない・二重押し・対象の固定・CSV・結果ごとの文と次の動き・消えたと見せてよい物・13 言語のキー。
 * `trip-delete-screen-core.ts` をそのまま読み込む（口は代役）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const CORE = await import('./trip-delete-screen-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const tick = () => new Promise((r) => setImmediate(r));
const TARGET = { id: 7, name: '台北', archived: false, readOnly: false, recordCount: 3, proPlus: false, canExport: true };

function setup({ results = [], focused = true, exported = 'shared' } = {}) {
  const log = { alerts: [], removed: [], exported: [], gone: [], left: 0, stayed: 0 };
  const env = { focused, exported, pending: [] };
  const screen = CORE.createTripDeleteScreen();
  const ports = {
    alert: (title, body, buttons, onDismiss) => log.alerts.push({ title, body, buttons, onDismiss }),
    focused: () => env.focused,
    remove: (id, onSlow) => {
      log.removed.push(id);
      env.onSlow = onSlow;
      return new Promise((resolve, reject) => env.pending.push({ resolve, reject }));
    },
    exportCsv: async (trip) => {
      log.exported.push(trip);
      if (env.exported === 'throw') throw new Error('x');
      return env.exported;
    },
    markGone: (ids) => log.gone.push(...ids),
    leave: () => {
      log.blockedAtLeave = screen.blocksLeaving();
      log.left += 1;
      if (env.moved === 'throw') throw new Error('boom');
      return env.moved !== false;
    },
    stayed: () => (log.stayed += 1),
  };
  const last = () => log.alerts.at(-1);
  const button = (label, alert = last()) => alert.buttons.find((b) => b.label.key === label);
  const press = (label, alert = last()) => button(label, alert).onPress?.();
  return { screen, ports, log, env, last, button, press };
}

/** 2 回目の確認まで進めて「完全に削除」 */
function confirm(s, target = TARGET) {
  s.screen.open(target, s.ports);
  s.press('hardDelete.next');
  s.press('hardDelete.trip.confirm');
}

test('閲覧のみの旅行（H-X52）：終了していなければアーカイブを案内しない。終了した旅行は今の文のまま', () => {
  for (const [archived, first, second] of [
    [false, 'hardDelete.trip.first.readOnly', 'hardDelete.trip.second.bodyArchived'],
    [true, 'hardDelete.trip.first.archived', 'hardDelete.trip.second.bodyArchived'],
  ]) {
    const s = setup();
    s.screen.open({ ...TARGET, archived, readOnly: true }, s.ports);
    equal(s.last().body[1].key, first);
    s.press('hardDelete.next');
    equal(s.last().body[0].key, second);
  }
});

test('2 回目の確認の「完全に削除」までは、消す口を 1 度も呼ばない。どこでキャンセルしても何も起きない', () => {
  const s = setup();
  s.screen.open(TARGET, s.ports);
  equal(s.log.removed.length, 0);
  s.press('common.cancel');
  equal(s.screen.getState().phase, 'idle');
  s.screen.open(TARGET, s.ports);
  s.press('hardDelete.next');
  equal(s.log.removed.length, 0);
  equal(s.button('hardDelete.trip.confirm').style, 'destructive');
  equal(s.button('common.cancel').style, 'cancel');
  s.press('common.cancel');
  equal(s.screen.getState().phase, 'idle');
  deepEqual([s.log.removed, s.log.gone, s.log.exported, s.log.left], [[], [], [], 0]);
});

test('1 回目・2 回目の確認の中身：件数・アーカイブの案内（終了済みは別の文）・Pro+ の 1 行は在る時だけ・サブスクと写真アプリ', () => {
  for (const archived of [false, true]) {
    for (const proPlus of [false, true]) {
      const s = setup();
      s.screen.open({ ...TARGET, archived, proPlus }, s.ports);
      deepEqual(s.last().title, { key: 'hardDelete.trip.first.title', params: { name: '台北' } });
      deepEqual(s.last().body, [
        { key: 'hardDelete.trip.first.body', params: { count: 3 } },
        { key: archived ? 'hardDelete.trip.first.archived' : 'hardDelete.trip.first.archive' },
        ...(proPlus ? [{ key: 'hardDelete.trip.first.proPlus' }] : []),
      ]);
      s.press('hardDelete.next');
      deepEqual(s.last().body.map((m) => m.key), [
        archived ? 'hardDelete.trip.second.bodyArchived' : 'hardDelete.trip.second.body',
        'hardDelete.note.subscription',
        'hardDelete.note.photos',
      ]);
    }
  }
});

test('二重押し：行を 2 回・「完全に削除」を 2 回・消している間の行は、1 回だけ流れる', () => {
  const s = setup();
  s.screen.open(TARGET, s.ports);
  s.screen.open(TARGET, s.ports);
  equal(s.log.alerts.length, 1);
  s.press('hardDelete.next');
  const second = s.last();
  s.press('hardDelete.trip.confirm', second);
  s.press('hardDelete.trip.confirm', second);
  s.screen.open({ ...TARGET, id: 8 }, s.ports);
  deepEqual(s.log.removed, [7]);
  equal(s.log.alerts.length, 2);
});

test('対象は行を押した時の旅行：古い確認のボタンは、後の確認にも別の旅行にも効かない', () => {
  const s = setup();
  s.screen.open(TARGET, s.ports);
  const oldFirst = s.last();
  s.press('common.cancel');
  s.screen.open({ ...TARGET, id: 8, name: '別' }, s.ports);
  const count = s.log.alerts.length;
  s.press('hardDelete.next', oldFirst);
  equal(s.log.alerts.length, count);
  s.press('hardDelete.next');
  s.press('hardDelete.trip.confirm');
  deepEqual(s.log.removed, [8]);
});

test('画面が外れた・手前でない時の「完全に削除」は何もしない', () => {
  for (const how of ['detach', 'blur']) {
    const s = setup();
    s.screen.open(TARGET, s.ports);
    s.press('hardDelete.next');
    if (how === 'detach') s.screen.detach();
    else s.env.focused = false;
    s.press('hardDelete.trip.confirm');
    deepEqual(s.log.removed, [], how);
    equal(s.screen.getState().phase, 'idle', how);
  }
});

test('CSV：出してよい時だけボタンが在る。書き出し（共有を取り消しても同じ）の後は 1 回目の確認へ戻り、消さない', async () => {
  const none = setup();
  none.screen.open({ ...TARGET, canExport: false }, none.ports);
  deepEqual(none.last().buttons.map((b) => b.label.key), ['common.cancel', 'hardDelete.next']);

  const s = setup();
  s.screen.open(TARGET, s.ports);
  deepEqual(s.last().buttons.map((b) => b.label.key), ['common.cancel', 'hardDelete.exportCsv', 'hardDelete.next']);
  const first = s.last();
  s.press('hardDelete.exportCsv');
  equal(s.screen.getState().phase, 'exporting');
  equal(s.screen.blocksLeaving(), false);
  s.screen.open(TARGET, s.ports);
  s.press('hardDelete.next', first);
  await tick();
  deepEqual(s.log.exported, [{ id: 7, name: '台北' }]);
  equal(s.log.alerts.length, 2);
  deepEqual([s.last().title, s.last().body], [first.title, first.body]);
  ok(s.button('hardDelete.exportCsv'), '書き出し済みと扱わない');
  deepEqual(s.log.removed, []);
});

test('CSV の失敗：その文を出し、OK の後で 1 回目の確認へ戻る', async () => {
  for (const [exported, kind] of [['unavailable', 'unavailable'], ['error', 'exportFailed'], ['throw', 'exportFailed']]) {
    const s = setup({ exported });
    s.screen.open(TARGET, s.ports);
    s.press('hardDelete.exportCsv');
    await tick();
    equal(s.last().title.key, `dataManagement.alert.${kind}.title`, exported);
    s.press('common.ok');
    equal(s.last().title.key, 'hardDelete.trip.first.title');
    deepEqual(s.log.removed, []);
  }
});

const counts = { droppedPhotos: 0, left: [] };
const STAY = {
  not_ready: ['hardDelete.trip.failed.notReady'],
  newer_version: ['hardDelete.failed.newerVersion'],
  proplus_invalid: ['hardDelete.trip.failed.invalid'],
  previous_pending: ['hardDelete.trip.failed.previous'],
  busy: ['hardDelete.trip.failed.previous'],
  not_started: ['hardDelete.failed.notStarted'],
};

test('結果ごとの次の動き・文・消えたと見せる物（全部の種類。`settled` はどれに付いても前の旅行だけ）', async () => {
  const table = [
    [{ kind: 'done', ...counts }, true, [7], 'hardDelete.trip.done', []],
    [{ kind: 'partial', remaining: ['history'], ...counts }, true, [7], 'hardDelete.trip.name', ['hardDelete.trip.failed.partial']],
    [{ kind: 'unsettled' }, true, [], 'hardDelete.trip.name', ['hardDelete.trip.failed.unsettled']],
    [{ kind: 'trip_missing' }, true, [], 'tripEdit.notFound', []],
    ...Object.entries(STAY).map(([kind, body]) => [{ kind }, false, [], 'hardDelete.trip.name', body]),
  ];
  for (const [result, leave, gone, title, body] of table) {
    for (const settled of [undefined, { tripId: 3, ...counts }]) {
      const s = setup();
      confirm(s);
      const before = s.log.alerts.length;
      s.env.pending[0].resolve(settled ? { ...result, settled } : result);
      await tick();
      const label = `${result.kind} ${settled ? '+settled' : ''}`;
      deepEqual([s.log.left, s.log.stayed], leave ? [1, 0] : [0, 1], label);
      deepEqual(s.log.gone, [...(settled ? [3] : []), ...gone], label);
      equal(s.screen.getState().phase, leave ? 'finished' : 'idle', label);
      equal(s.screen.blocksLeaving(), false, label);
      if (leave) equal(s.log.blockedAtLeave, false, '自分の移動は止めない');
      {
        equal(s.log.alerts.length, before + 1, label);
        equal(s.last().title.key, title, label);
        // ここの `settled` はファイルの残りが無い物：入れ直し（全部消える）を案内しない
        deepEqual(s.last().body.map((m) => m.key), body, label);
      }
    }
  }
});

test('入れ直し（全部消える）の案内は、previous_pending で前の旅行のファイルが残ったと分かった時だけ', async () => {
  for (const [result, persist] of [
    [{ kind: 'previous_pending', settled: { tripId: 3, ...counts, filesLeft: true } }, true],
    [{ kind: 'previous_pending', settled: { tripId: 3, ...counts } }, false],
    [{ kind: 'previous_pending' }, false],
    [{ kind: 'not_started', settled: { tripId: 3, ...counts, filesLeft: true } }, false],
  ]) {
    const s = setup();
    confirm(s);
    s.env.pending[0].resolve(result);
    await tick();
    equal(s.last().body.some((m) => m.key === 'hardDelete.trip.failed.persist'), persist, JSON.stringify(result));
  }
});

test('口が投げた時は unsettled と同じ（始められなかったと言わない・消えたと見せない）', async () => {
  const s = setup();
  confirm(s);
  s.env.pending[0].reject(new Error('x'));
  await tick();
  deepEqual(s.last().body, [{ key: 'hardDelete.trip.failed.unsettled' }]);
  deepEqual([s.log.left, s.log.gone], [1, []]);
});

test('partial の中身ごと：記録が残り得る時だけ「合計や検索に」・使用中の付け替えだけなら残ったデータと言わない・入れ直しは言わない', () => {
  const keys = (remaining) => CORE.partialTexts(remaining).map((m) => m.key.replace('hardDelete.trip.failed.', ''));
  deepEqual(keys(['history']), ['partial']);
  deepEqual(keys(['unexpected']), ['partial']);
  deepEqual(keys(['active']), ['activeOnly']);
  deepEqual(keys(['language']), ['partialOther']);
  deepEqual(keys(['photos']), ['partialOther']);
  deepEqual(keys(['proplus']), ['partialOther']);
  deepEqual(keys(['history', 'photos']), ['partial']);
  deepEqual(keys(['history', 'active']), ['partial']);
  deepEqual(keys(['active', 'photos']), ['partialOther']);
});

test('消している間は戻れない。30 秒の知らせは覆いの文を替えるだけで、id は入れない。終わった後の知らせは無視', async () => {
  const s = setup();
  confirm(s);
  equal(s.screen.blocksLeaving(), true);
  deepEqual(CORE.overlayTexts(s.screen.getState().slow), ['hardDelete.running']);
  for (const [slow, keys] of [
    ['waiting', ['hardDelete.running', 'hardDelete.all.gate.slow']],
    ['unsettled', ['hardDelete.running', 'hardDelete.all.gate.slow']],
    ['partial', ['hardDelete.running', 'hardDelete.trip.slow.partial', 'hardDelete.all.gate.slow']],
  ]) {
    s.env.onSlow(slow);
    deepEqual(CORE.overlayTexts(s.screen.getState().slow), keys, slow);
    equal(s.screen.blocksLeaving(), true);
    deepEqual(s.log.gone, []);
  }
  s.env.pending[0].resolve({ kind: 'done', ...counts });
  await tick();
  s.env.onSlow('waiting');
  deepEqual(s.screen.getState(), { phase: 'finished', slow: null });
});

test('消している間に画面が外れても、消えた旅行は覚えて結果を出す（画面の移動はしない）', async () => {
  const s = setup();
  confirm(s);
  s.screen.detach();
  s.env.pending[0].resolve({ kind: 'done', ...counts });
  await tick();
  deepEqual([s.log.gone, s.log.left, s.log.stayed], [[7], 0, 0]);
  equal(s.last().title.key, 'hardDelete.trip.done');
});

test('2 回目の確認の題にも、行を押した時の旅行名（長い名前もそのまま）', () => {
  const s = setup();
  const name = 'とても長い旅行の名前'.repeat(10);
  s.screen.open({ ...TARGET, name }, s.ports);
  s.press('hardDelete.next');
  deepEqual(s.last().title, { key: 'hardDelete.trip.second.title', params: { name } });
});

test('ボタンを押さずに閉じられた（Android の onDismiss）：idle に戻り、もう一度開ける。CSV の失敗の文なら 1 回目の確認へ', async () => {
  const s = setup({ exported: 'error' });
  s.screen.open(TARGET, s.ports);
  s.last().onDismiss();
  equal(s.screen.getState().phase, 'idle');
  s.screen.open(TARGET, s.ports);
  const first = s.last();
  s.press('hardDelete.next');
  // 前の段の遅れた知らせは、今の段を戻さない
  first.onDismiss();
  equal(s.screen.getState().phase, 'second');
  s.last().onDismiss();
  equal(s.screen.getState().phase, 'idle');
  s.screen.open(TARGET, s.ports);
  s.press('hardDelete.exportCsv');
  await tick();
  s.last().onDismiss();
  equal(s.last().title.key, 'hardDelete.trip.first.title');
  equal(s.screen.getState().phase, 'first');
  // 消している間に届いた古い知らせは何もしない
  s.press('hardDelete.next');
  const second = s.last();
  s.press('hardDelete.trip.confirm');
  second.onDismiss();
  equal(s.screen.getState().phase, 'running');
  deepEqual(s.log.removed, [7]);
});

test('移れなかった（leave が false・投げる）：idle（覆いを外す）で読み直し、結果の文は出す', async () => {
  for (const moved of [false, 'throw']) {
    for (const [result, title] of [
      [{ kind: 'done', ...counts }, 'hardDelete.trip.done'],
      [{ kind: 'unsettled' }, 'hardDelete.trip.name'],
      [{ kind: 'trip_missing' }, 'tripEdit.notFound'],
    ]) {
      const s = setup();
      s.env.moved = moved;
      confirm(s);
      s.env.pending[0].resolve(result);
      await tick();
      const label = `${moved} ${result.kind}`;
      equal(s.screen.getState().phase, 'idle', label);
      equal(s.screen.blocksLeaving(), false, label);
      equal(s.log.stayed, 1, label);
      equal(s.last().title.key, title, label);
    }
  }
});

test('起動の続き：消えたと分かった旅行だけを返す', () => {
  for (const [result, ids] of [
    [{ kind: 'nothing' }, []],
    [{ kind: 'cleared', tripId: 4 }, []],
    [{ kind: 'waiting', tripId: 4 }, []],
    [{ kind: 'front_done', tripId: 4, ...counts }, [4]],
    [{ kind: 'done', tripId: 4, ...counts }, [4]],
    [{ kind: 'swept', tripId: 4, ...counts }, [4]],
    [{ kind: 'partial', tripId: 4, remaining: ['photos'], ...counts }, [4]],
    [{ kind: 'partial', tripId: null, remaining: ['unexpected'], ...counts }, []],
  ]) deepEqual(CORE.goneByResume(result), ids, result.kind);
});

test('13 言語：この画面が使うキーが全部在り、差し込みの名前がそろう。引用するボタンの名前は、その言語のボタンと同じ', () => {
  const keys = Object.keys(DICTIONARIES.ja).filter((k) => /^hardDelete\.(trip|note)\.|^hardDelete\.(exportCsv|next|running)$/.test(k));
  equal(keys.length, 28);
  equal(Object.keys(DICTIONARIES).length, 13);
  const text = (v) => (typeof v === 'string' ? v : v.other);
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const key of keys) ok(dict[key] && text(dict[key]).length > 0, `${lang} ${key}`);
    ok(text(dict['hardDelete.trip.name']).includes('{name}'), lang);
    ok(dict['hardDelete.trip.first.title'].includes('{name}'), lang);
    ok(dict['hardDelete.trip.second.title'].includes('{name}'), lang);
    ok(text(dict['hardDelete.trip.first.body']).includes('{count}'), lang);
    const archiveLabel = dict['tripEdit.button.archive'].replace('🗄 ', '');
    ok(dict['hardDelete.trip.first.archive'].includes(archiveLabel), `${lang} ${archiveLabel}`);
    ok(dict['hardDelete.trip.failed.invalid'].includes(dict['proplus.dataDelete.row']), lang);
    ok(dict['hardDelete.trip.second.body'].includes(dict['common.cancel']), lang);
    ok(dict['hardDelete.trip.second.bodyArchived'].includes(dict['common.cancel']), lang);
  }
});

test('done でも、触らなかった写真・片付けられなかった物が在れば 1 行足す。無ければ足さない', () => {
  const body = (over) => CORE.tripDeleteOutcome({ id: 7, name: 'A' }, { kind: 'done', droppedPhotos: 0, left: [], ...over }).alert.body.map((m) => m.key);
  deepEqual(body({}), []);
  deepEqual(body({ droppedPhotos: 1 }), ['hardDelete.trip.doneLeft']);
  deepEqual(body({ left: ['attachments'] }), ['hardDelete.trip.doneLeft']);
  deepEqual(body({ left: ['notifications'] }), ['hardDelete.trip.doneLeft']);
});
