/**
 * PX-08 の流れと実体（HD-06。設計書 §3-6〜3-9・§11-2「PX-08 の流れ」「時間」「やめる意思」「印の上書き」）。
 * 端末の口と時計だけが偽物（`all-delete-harness.test.mjs`）。故障の総当たりは `all-delete-sweep.test.mjs`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  addNewer, addRecord, addTrip, AKEY, AT, CACHE, CONSENT, device, drive, E, F, GATE_KEYS, FX_KEYS, launch, LAYOUT, leftovers,
  makeController, marker, newerIntact, NKEY, NOW, photo, runGate, seq, snapshot, TKEY, tick, flush, wall,
} from './all-delete-harness.test.mjs';

beforeEach(() => {
  wall.ms = NOW.getTime();
});

const J = JSON.stringify;
const last = (h) => h.flow.view();
const stored = (dev) => (dev.kv.has(AKEY) ? JSON.parse(dev.kv.get(AKEY)) : null);
const started = (o = {}) => marker({ stage: 'started', ...o });
const old = (o = {}) => marker({ startedAt: new Date(NOW.getTime() - 121_000).toISOString(), ...o });
const DELETES = /^db:DELETE|^fs\.delete|^io\.remove|^kv\.remove/;

describe('普通の流れ', () => {
  for (const [title, stored0] of [['requested（確認の直後）', marker()], ['started（続き）', started()], ['started・古い印', started({ startedAt: AT })]]) {
    test(`${title}：聞かずに全部消えて done`, async () => {
      const dev = device(stored0);
      const before = seq(dev);
      const h = await launch(dev);
      const { views, end } = await runGate(h, () => null);
      equal(end, 'done');
      deepEqual(last(h), { kind: 'done', kept: false, derived: false, notAttached: ['replaceProjection', 'clearWatchData'], skippedPhotos: 2 });
      ok(views.every((v) => v.kind !== 'ask' && v.kind !== 'failed'));
      deepEqual(leftovers(dev), []);
      deepEqual(seq(dev), before, 'sqlite_sequence を下げない');
      equal(dev.cancelledAll, 1);
      // もう一度起動しても、印が無いので何もしない
      const again = await launch(dev);
      equal((await runGate(again)).end, 'open');
      deepEqual(again.ctl.log, [`kv.get:${AKEY}`]);
    });
  }

  test('相談の同意の記録（PP-09）も消える', async () => {
    const dev = device(started());
    const consent = CONSENT.replace('ai-consent-v1', 'ai-assistant-consent-v1');
    dev.files.set(consent, { text: J({ version: 1 }), mtimeMs: Date.parse(AT) });
    const h = await launch(dev);
    equal((await runGate(h)).end, 'done');
    ok(!dev.files.has(consent));
    deepEqual(leftovers(dev), []);
  });

  test('旅行 0 件・記録 0 件・上限 0 でも通る', async () => {
    const dev = device(marker({ maxTripId: 0, maxHistoryId: 0 }));
    dev.raw.exec('DELETE FROM trips; DELETE FROM conversion_history');
    const h = await launch(dev);
    equal((await runGate(h)).end, 'done');
    deepEqual(leftovers(dev), []);
  });

  test('2 回目の start・出ていないボタンは何もしない', async () => {
    const dev = device(old());
    const h = await launch(dev);
    await drive(h.ctl, h.flow.start());
    equal(last(h).kind, 'ask');
    const n = h.ctl.log.length;
    await h.flow.start();
    for (const action of ['retry', 'open_once', 'keep_new']) await h.flow.choose(action);
    equal(h.ctl.log.length, n);
  });

  test('手順の順：印を started に書けるまで何も消さない・印は最後・確認は engine の reset より後', async () => {
    const dev = device();
    const h = await launch(dev);
    await runGate(h);
    const log = h.ctl.log;
    const at = (re) => log.findIndex((op) => re.test(op));
    const lastAt = (re) => log.findLastIndex((op) => re.test(op));
    ok(at(DELETES) > at(new RegExp(`^kv\\.set:${AKEY}`)) && at(new RegExp(`^kv\\.set:${AKEY}`)) >= 0);
    ok(at(/^db:DELETE FROM trips/) < at(/^io\.remove/), 'SQLite は Pro+ より先');
    ok(at(/^io\.remove/) < at(/^fs\.delete:.*photos/), 'Pro+ は写真より先');
    ok(lastAt(/^fs\.delete/) < at(new RegExp(`^kv\\.remove:${TKEY}`)), 'ファイルは kv より先');
    equal(lastAt(/^kv\.remove/), lastAt(new RegExp(`^kv\\.remove:${AKEY}`)), '印が一番最後');
    for (const key of [...GATE_KEYS, ...FX_KEYS]) ok(at(new RegExp(`^kv\\.remove:${key}$`)) >= 0, key);
  });
});

describe('聞き直し（2-1）', () => {
  const cases = [
    ['requested・2 分ちょうど', marker({ startedAt: new Date(NOW.getTime() - 120_000).toISOString() }), false, null],
    ['requested・2 分超え', old(), false, ['delete_all', 'stop']],
    ['requested・未来', marker({ startedAt: new Date(NOW.getTime() + 1_000).toISOString() }), false, ['delete_all', 'stop']],
    ['requested・後の物', marker(), true, ['delete_all', 'stop']],
    ['started・後の物', started(), true, ['delete_all', 'keep_new']],
  ];
  for (const [title, stored0, newer, actions] of cases) {
    test(title, async () => {
      const dev = device(stored0);
      if (newer) addNewer(dev);
      const before = snapshot(dev);
      const h = await launch(dev);
      await drive(h.ctl, h.flow.start());
      if (actions === null) return equal(last(h).kind, 'done');
      deepEqual(last(h), { kind: 'ask', stage: JSON.parse(stored0).stage, actions });
      deepEqual(snapshot(dev), before, '答える前に何も消さない');
    });
  }

  for (const [title, image, tripId] of [['後の旅行だけ', null, 10], ['前の旅行への後の記録だけ', 'new.jpg', 1]]) {
    test(`${title}でも聞く`, async () => {
      const dev = device(started());
      if (tripId === 10) addTrip(dev, 10);
      else addRecord(dev, 30, 1, image && photo(image));
      const h = await launch(dev);
      await drive(h.ctl, h.flow.start());
      equal(last(h).kind, 'ask');
    });
  }

  test('「やめる」：印を消して開く。何も消えていない', async () => {
    const dev = device(old());
    const before = snapshot(dev);
    const h = await launch(dev);
    equal((await runGate(h, () => 'stop')).end, 'open');
    equal(dev.kv.has(AKEY), false);
    deepEqual(snapshot(dev), before);
  });

  test('「すべて削除」：読み直した値が上限。段階と 1 回で書き、後の物も消える', async () => {
    const dev = device(old());
    addNewer(dev);
    const writes = [];
    const h = await launch(dev);
    const set = dev.kv.set.bind(dev.kv);
    dev.kv.set = (k, v) => (k === AKEY && writes.push(JSON.parse(v)), set(k, v));
    equal((await runGate(h, () => 'delete_all')).end, 'done');
    deepEqual(writes.map((w) => [w.stage, w.maxTripId, w.maxHistoryId]), [['started', 10, 21]]);
    deepEqual(leftovers(dev), []);
  });

  test('「残して終える」：上限より後の旅行・記録・写真は残り、前の旅行への後の記録は旅行と一緒に消える。設定は初期', async () => {
    const dev = device(started());
    addNewer(dev);
    const h = await launch(dev);
    equal((await runGate(h, () => 'keep_new')).end, 'done');
    equal(last(h).kept, true);
    deepEqual(dev.raw.prepare('SELECT id, is_active FROM trips').all().map((r) => ({ ...r })), [{ id: 10, is_active: 1 }]);
    deepEqual(dev.raw.prepare('SELECT id FROM conversion_history').all().map((r) => r.id), [20]);
    ok(dev.files.has(photo('new.jpg')));
    ok(!dev.files.has(photo('new-old-trip.jpg')));
    ok(!dev.files.has(photo('a.jpg')) && !dev.files.has(photo('orphan.jpg')));
    for (const key of [...GATE_KEYS, AKEY]) ok(!dev.kv.has(key), key);
  });

  test('残した記録が使っている写真は消さない（大小文字の違いも同じ物）', async () => {
    const dev = device(started());
    addTrip(dev, 10);
    addRecord(dev, 20, 10, photo('A.JPG'));
    const h = await launch(dev);
    equal((await runGate(h, () => 'keep_new')).end, 'done');
    ok(dev.files.has(photo('a.jpg')));
  });
});

describe('印の読み方（門）', () => {
  const cases = [
    ['印が無い', null, 'none'], ['形が違う', '{', 'cleared'], ['cancelled', 'cancelled', 'cleared'], ['新しい版', J({ v: 2 }), 'kept'],
  ];
  for (const [title, value, expected] of cases) {
    test(`${title}：普通に開く`, async () => {
      const dev = device(value);
      const before = snapshot(dev);
      const h = await launch(dev);
      equal((await runGate(h)).end, 'open');
      deepEqual(snapshot(dev), before);
      equal(dev.kv.get(AKEY) ?? null, expected === 'kept' ? value : null);
    });
  }

  for (const mode of ['throw', 'hang']) {
    test(`読めない（${mode}）：3 回試して開く。Pro+ には書けない`, async () => {
      const dev = device();
      const before = snapshot(dev);
      const ctl = makeController();
      ctl.sticky = [{ match: new RegExp(`^kv\\.get:${AKEY}`), mode }];
      const h = await launch(dev, { ctl });
      equal((await runGate(h)).end, 'open');
      equal(h.ctl.log.filter((op) => op === `kv.get:${AKEY}`).length, 3);
      deepEqual(snapshot(dev), before);
    });
  }
});

describe('失敗の画面と出口', () => {
  const newerFile = (dev) => dev.files.set(LAYOUT.v2.tmp, { text: J({ version: 99 }), mtimeMs: 0 });

  for (const [title, stored0, actions] of [['requested', marker(), ['retry', 'stop']], ['started', started(), ['retry', 'open_once']]]) {
    test(`2-2 で新しい版（${title}）：何も消さない`, async () => {
      const dev = device(stored0);
      newerFile(dev);
      const before = snapshot(dev);
      const h = await launch(dev);
      await drive(h.ctl, h.flow.start());
      deepEqual(last(h), { kind: 'failed', stage: title, actions, newerVersion: true, cannotStop: false, reopen: false });
      deepEqual(snapshot(dev), before);
    });
  }

  test('2-2 で読めないファイル：requested は止まり、started は進む', async () => {
    for (const [stored0, end] of [[marker(), 'waiting'], [started(), 'done']]) {
      const dev = device(stored0);
      const ctl = makeController();
      ctl.sticky = [{ match: new RegExp(`^io\\.readText:${LAYOUT.v2.main}$`) }];
      const h = await launch(dev, { ctl });
      equal((await runGate(h, () => null)).end, end);
    }
  });

  test('2-1 の上限を読めない：後の物は無いと扱わず、失敗の画面', async () => {
    for (const stored0 of [marker(), started()]) {
      const dev = device(stored0);
      const before = snapshot(dev);
      const ctl = makeController();
      ctl.sticky = [{ match: /^db:SELECT \(SELECT COALESCE/ }];
      const h = await launch(dev, { ctl });
      await drive(h.ctl, h.flow.start());
      equal(last(h).kind, 'failed');
      deepEqual(snapshot(dev), before);
    }
  });

  test('聞き直しの「すべて削除」で上限を読めない：失敗の画面。印は変えない', async () => {
    const dev = device(started());
    addNewer(dev);
    const h = await launch(dev);
    await drive(h.ctl, h.flow.start());
    h.ctl.sticky = [{ match: /^db:SELECT \(SELECT COALESCE/ }];
    await drive(h.ctl, h.flow.choose('delete_all'));
    equal(last(h).kind, 'failed');
    newerIntact(dev);
    equal(stored(dev).maxTripId, 3);
  });

  for (const [title, fault, expected] of [
    ['2-3 が投げた（効いていない）', { mode: 'throw' }, { stage: 'requested', actions: ['retry', 'stop'] }],
    ['2-3 が効かず読み直しもできない', { mode: 'throw', reread: true }, { stage: 'started', actions: ['retry', 'open_once'] }],
  ]) {
    test(title, async () => {
      const dev = device();
      const before = snapshot(dev);
      const h = await launch(dev);
      h.ctl.sticky = [{ match: new RegExp(`^kv\\.set:${AKEY}`) }];
      if (fault.reread) {
        const call = h.ctl.call.bind(h.ctl);
        h.ctl.call = (op, effect) => {
          if (op === `kv.set:${AKEY}`) h.ctl.sticky.push({ match: new RegExp(`^kv\\.get:${AKEY}`) });
          return call(op, effect);
        };
      }
      await drive(h.ctl, h.flow.start());
      deepEqual({ stage: last(h).stage, actions: last(h).actions }, expected);
      deepEqual(snapshot(dev), before);
    });
  }

  test('2-3 が効いたのに投げた：そのまま進んで done', async () => {
    const dev = device();
    const h = await launch(dev);
    h.ctl.fault = { match: new RegExp(`^kv\\.set:${AKEY}`), mode: 'throw-after' };
    equal((await runGate(h, () => null)).end, 'done');
  });

  test('3 が取引を戻せない：今回だけ開くを出さず、開き直しを案内する。この起動の間は続く', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^db:(DELETE FROM exchange_rates|ROLLBACK)/ }];
    await drive(h.ctl, h.flow.start());
    deepEqual(last(h), { kind: 'failed', stage: 'started', actions: ['retry'], newerVersion: false, cannotStop: false, reopen: true });
    h.ctl.sticky = [];
    await drive(h.ctl, h.flow.choose('retry'));
    deepEqual([last(h).kind, last(h).actions, last(h).reopen], ['failed', ['retry'], true]);
    // 開き直すと（取引は戻っている）続きが流れる
    dev.raw.exec('ROLLBACK');
    equal((await runGate(await launch(dev))).end, 'done');
    deepEqual(leftovers(dev), []);
  });

  test('3 が失敗して戻せた：出口は 試す／今回だけ開く。データは元のまま', async () => {
    const dev = device(started());
    const before = snapshot(dev);
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^db:DELETE FROM exchange_rates/ }];
    await drive(h.ctl, h.flow.start());
    deepEqual(last(h).actions, ['retry', 'open_once']);
    deepEqual(snapshot(dev), before);
  });

  test('4 が失敗（PX-06 の手順）：失敗の画面。やり直すと終わる', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^io\\.remove:${LAYOUT.v2.main}$`) }];
    await drive(h.ctl, h.flow.start());
    equal(last(h).kind, 'failed');
    h.ctl.sticky = [];
    await drive(h.ctl, h.flow.choose('retry'));
    equal(last(h).kind, 'done');
    deepEqual(leftovers(dev), []);
  });

  test('4 が derived_left：先へ進んで done。PX-06 の kv は残ってよく、門は触れない', async () => {
    const dev = device();
    const h = await launch(dev, { engineHooks: { cancelAllNotifications: async () => { throw new Error('os'); } } });
    equal((await runGate(h)).end, 'done');
    equal(last(h).derived, true);
    ok(dev.kv.has('proplus_delete_pending_v1') && dev.kv.has(NKEY));
    ok(!h.ctl.log.some((op) => op === `kv.remove:${NKEY}` || op === 'kv.remove:proplus_delete_pending_v1'));
    deepEqual(leftovers(dev).sort(), ['kv:proplus_delete_pending_v1', 'kv:proplus_notifications_v1']);
  });

  for (const [title, match] of [
    ['5 同意のファイル', new RegExp(`^fs\\.delete:${CONSENT}`)],
    ['6 写真', new RegExp(`^fs\\.delete:${photo('c.jpg')}`)],
    ['8 kv', /^kv\.remove:fx_settings_v1/],
    ['9 確かめ（消えたと言うのに在る）', /^kv\.remove:home_currency_v1/],
    ['10 印', new RegExp(`^kv\\.(remove|set):${AKEY}`)],
  ]) {
    test(`${title}の失敗：失敗の画面（試す／今回だけ開く）。直れば続きで終わる`, async () => {
      const dev = device(started());
      const h = await launch(dev);
      h.ctl.sticky = [{ match, ...(title.startsWith('9') ? { mode: 'ignore' } : {}) }];
      await drive(h.ctl, h.flow.start());
      deepEqual([last(h).kind, last(h).actions], ['failed', ['retry', 'open_once']]);
      h.ctl.sticky = [];
      await drive(h.ctl, h.flow.choose('retry'));
      equal(last(h).kind, 'done');
      deepEqual(leftovers(dev), []);
    });
  }

  test('6 は 1 枚消せなくても残りを消す・写真の置き場が分からなければ失敗にする', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^fs\\.delete:${photo('a.jpg')}`) }];
    await drive(h.ctl, h.flow.start());
    deepEqual(['a.jpg', 'e.jpg', 'orphan.jpg'].map((n) => dev.files.has(photo(n))), [true, false, false]);
  });

  test('7 の写しの掃除は、失敗しても返らなくても続ける', async () => {
    for (const mode of ['throw', 'hang']) {
      const dev = device();
      const ctl = makeController();
      ctl.sticky = [{ match: /^image\.|^fs\.delete:.*Library\/Caches/, mode }];
      const h = await launch(dev, { ctl });
      equal((await runGate(h, () => null)).end, 'done');
    }
  });

  test('残して終える で、後の旅行の使用中が欠けていたら、確かめが止める', async () => {
    const dev = device(started());
    addTrip(dev, 10);
    const h = await launch(dev, { hooks: { before: (sql, raw) => { if (/^SELECT \(SELECT COUNT\(\*\) FROM trips WHERE/.test(sql)) raw.exec('UPDATE trips SET is_active = 0'); } } });
    await drive(h.ctl, h.flow.start());
    await drive(h.ctl, h.flow.choose('keep_new'));
    equal(last(h).kind, 'failed');
  });
});

describe('時間（§3-9）', () => {
  test('通知の口が返らない → 10 秒で derived_left', async () => {
    const dev = device();
    const h = await launch(dev, { engineHooks: { cancelAllNotifications: () => new Promise(() => {}) } });
    equal((await runGate(h, () => null)).end, 'done');
    equal(last(h).derived, true);
  });

  for (const [title, match] of [
    ['2-2 の検査', new RegExp(`^io\\.readText:${LAYOUT.v2.main}$`)],
    ['4 Pro+', new RegExp(`^io\\.remove:${LAYOUT.v1.tmp}`)],
    ['6 写真の一覧', /^fs\.readDirectory:.*photos/],
    ['6 記録の読み取り', /^db:SELECT DISTINCT image_uri/],
    ['8 kv', /^kv\.remove:csv_format_v1/],
    ['9 確かめ', /^db:SELECT \(SELECT COUNT\(\*\) FROM trips\)/],
  ]) {
    test(`${title}が返らない → 30 秒で失敗の画面（開き直しを案内）。開いた後に返っても、新しい記録・写真が残る`, async () => {
      const dev = device(title.startsWith('2') ? marker() : started());
      const h = await launch(dev);
      h.ctl.fault = { match, mode: 'hang' };
      await drive(h.ctl, h.flow.start());
      const view = last(h);
      deepEqual([view.kind, view.reopen], ['failed', true]);
      await drive(h.ctl, h.flow.choose(view.actions.at(-1)));
      equal(last(h).kind, 'open');
      addNewer(dev);
      const log = h.ctl.log.length;
      for (const release of h.ctl.releases) void release();
      for (let i = 0; i < 50; i++) await flush();
      newerIntact(dev);
      // 中止の後の流れは、次の手順の削除を始めない
      if (!title.startsWith('4')) deepEqual(h.ctl.log.slice(log).filter((op) => /^fs\.delete|^kv\.remove|^db:DELETE/.test(op)), []);
      equal(last(h).kind, 'open');
    });
  }

  test('時間切れの直後（ボタンを押す前）に返っても、次の削除を始めない', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.fault = { match: /^kv\.remove:csv_format_v1/, mode: 'hang' };
    await drive(h.ctl, h.flow.start());
    equal(last(h).kind, 'failed');
    const n = h.ctl.log.length;
    for (const release of h.ctl.releases) void release();
    for (let i = 0; i < 50; i++) await flush();
    deepEqual(h.ctl.log.slice(n).filter((op) => DELETES.test(op)), []);
    equal(last(h).kind, 'failed');
  });

  // 2-3 はまだ消し始めていない（`preparing`）。SQLite は消し始めた後
  for (const [title, match, preparing] of [['2-3 の書き換え', new RegExp(`^kv\\.set:${AKEY}`), { preparing: true }], ['3 SQLite', /^db:DELETE FROM trips/, {}]]) {
    test(`${title}が返らない：出口を出さず slow を知らせる。後から返れば続ける`, async () => {
      const dev = device();
      const h = await launch(dev);
      h.ctl.fault = { match, mode: 'hang' };
      const job = h.flow.start();
      equal((await drive(h.ctl, job)).state, 'stuck');
      deepEqual(last(h), { kind: 'running', slow: true, ...preparing });
      await h.flow.choose('open_once');
      await h.flow.choose('stop');
      equal(last(h).kind, 'running');
      for (const release of h.ctl.releases) void release();
      equal((await drive(h.ctl, job)).state, 'settled');
      equal(last(h).kind, 'done');
      deepEqual(leftovers(dev), []);
    });
  }
});

describe('やめる意思（A6・A6-2・A7）', () => {
  const CLEAR = new RegExp(`^kv\\.(remove|set):${AKEY}`);
  const cannot = async (dev) => {
    const h = await launch(dev);
    await drive(h.ctl, h.flow.start());
    h.ctl.sticky = [{ match: CLEAR }];
    await drive(h.ctl, h.flow.choose('stop'));
    deepEqual(last(h), { kind: 'failed', stage: 'requested', actions: ['stop_again', 'open_once'], newerVersion: false, cannotStop: true, reopen: false });
    return h;
  };
  const open = async (h) => {
    await drive(h.ctl, h.flow.choose('open_once'));
    equal(last(h).kind, 'open');
  };
  const settle = async () => {
    for (let i = 0; i < 50; i++) await flush();
  };

  test('印を消せない → 今回だけ開く → 前面へ戻った時に消せたら、Pro+ も読み込み直す。次の起動は何も消さない', async () => {
    const dev = device(old());
    const before = snapshot(dev);
    const h = await cannot(dev);
    await open(h);
    await settle();
    ok(dev.kv.has(AKEY));
    h.ctl.sticky = [];
    await drive(h.ctl, h.flow.onForeground());
    equal(dev.kv.has(AKEY), false);
    equal(h.engine.getState().status, 'ready');
    const n = h.ctl.log.length;
    await drive(h.ctl, h.flow.onForeground());
    equal(h.ctl.log.length, n, '消せた後は何もしない');
    equal((await runGate(await launch(dev))).end, 'open');
    deepEqual(snapshot(dev), before);
  });

  test('開いた直後にも 1 回やり直す', async () => {
    const dev = device(old());
    const h = await cannot(dev);
    const call = h.ctl.call.bind(h.ctl);
    h.ctl.call = (op, effect) => (CLEAR.test(op) ? ((h.ctl.sticky = []), call(op, effect)) : call(op, effect));
    // 出口の押下の後は消せる
    await open(h);
    await settle();
    equal(dev.kv.has(AKEY), false);
  });

  for (const [title, minutes, expected] of [['1 分', 1, ['delete_all', 'stop']], ['3 分', 3, ['delete_all', 'stop']]]) {
    test(`消せないまま ${title}で開き直した`, async () => {
      const dev = device(marker());
      // 確認の直後に「やめる」（聞き直しに出すため、後の物を作る）
      addNewer(dev);
      const h = await cannot(dev);
      await open(h);
      wall.ms += minutes * 60_000;
      const again = await launch(dev);
      await drive(again.ctl, again.flow.start());
      deepEqual(last(again).actions, expected);
      newerIntact(dev);
    });
  }

  test('消せないまま開き直した（後の物なし）：2 分以内は流し、過ぎれば聞く', async () => {
    for (const [minutes, kind] of [[1, 'done'], [3, 'ask']]) {
      wall.ms = NOW.getTime();
      const dev = device(marker({ startedAt: AT }));
      dev.kv.set(AKEY, marker());
      const h = await launch(dev, {});
      h.ctl.sticky = [{ match: new RegExp(`^kv\\.set:${AKEY}`) }];
      await drive(h.ctl, h.flow.start());
      h.ctl.sticky = [{ match: CLEAR }];
      await drive(h.ctl, h.flow.choose('stop'));
      await open(h);
      wall.ms += minutes * 60_000;
      const again = await launch(dev);
      await drive(again.ctl, again.flow.start());
      equal(last(again).kind, kind);
    }
  });

  test('2-3 の失敗の後の「今回だけ開く」（started の側）は、取り消しをやり直さない', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^db:DELETE FROM exchange_rates/ }];
    await drive(h.ctl, h.flow.start());
    await open(h);
    h.ctl.sticky = [];
    await drive(h.ctl, h.flow.onForeground());
    ok(dev.kv.has(AKEY));
  });

  test('取り消しのやり直しは、やめると言った確認の印だけを消す（別の確認の印は残す）', async () => {
    const dev = device(old());
    const h = await cannot(dev);
    await open(h);
    await settle();
    h.ctl.sticky = [];
    const other = marker();
    dev.kv.set(AKEY, other);
    await drive(h.ctl, h.flow.onForeground());
    equal(dev.kv.get(AKEY), other);
  });

  test('やり直しの途中で新しい確認：返るのを待ってから書くので、新しい印が残る', async () => {
    const dev = device(old());
    const h = await cannot(dev);
    h.ctl.sticky = [];
    h.ctl.fault = { match: new RegExp(`^kv\\.remove:${AKEY}`), mode: 'hang' };
    await open(h);
    await settle();
    equal(h.ctl.releases.length, 1);
    const job = h.flow.confirm();
    await settle();
    equal(dev.reloads, 0, '返る前に書かない');
    void h.ctl.releases[0]();
    deepEqual((await drive(h.ctl, job)).value, { kind: 'reloading' });
    for (let i = 0; i < 20; i++) tick();
    await settle();
    equal(stored(dev).startedAt, NOW.toISOString());
    await drive(h.ctl, h.flow.onForeground());
    ok(dev.kv.has(AKEY), '新しい印を消さない');
  });

  test('やり直しが返らないままの新しい確認は、書かずに断る（開き直しを案内）', async () => {
    const dev = device(old());
    const h = await cannot(dev);
    h.ctl.sticky = [];
    h.ctl.fault = { match: new RegExp(`^kv\\.remove:${AKEY}`), mode: 'hang' };
    await open(h);
    await settle();
    const before = dev.kv.get(AKEY);
    deepEqual((await drive(h.ctl, h.flow.confirm())).value, { kind: 'reopen' });
    equal(dev.kv.get(AKEY), before);
    equal(dev.reloads, 0);
  });

  test('新しい確認が書く前に断られたら、やり直しを戻す', async () => {
    const dev = device(old());
    const h = await cannot(dev);
    await open(h);
    await settle();
    dev.files.set(LAYOUT.v2.tmp, { text: J({ version: 99 }), mtimeMs: 0 });
    h.ctl.sticky = [];
    deepEqual((await drive(h.ctl, h.flow.confirm())).value, { kind: 'newer_version' });
    await settle();
    equal(dev.kv.has(AKEY), false);
  });
});

describe('確認の画面（手順 0〜2）と印の上書き', () => {
  const PREVIOUS = [
    ['無い', null], ['requested', marker({ startedAt: AT, maxTripId: 1 })], ['started', started({ startedAt: AT, maxTripId: 1 })],
    ['読めない', marker({ stage: 'started', startedAt: AT })], ['形が違う', '{'], ['新しい版', J({ v: 2 })],
  ];
  const WRITES = [
    ['書けた', null], ['書けない', 'throw-before'], ['効いたのに投げた', 'throw-after'], ['上限を読めない', 'ceiling'],
  ];
  for (const [p, value] of PREVIOUS) {
    for (const [w, mode] of WRITES) {
      test(`前の印が${p} × ${w}`, async () => {
        const dev = device(value);
        const h = await launch(dev);
        if (p === '読めない') h.ctl.sticky = [{ match: new RegExp(`^kv\\.get:${AKEY}`) }];
        // 読めない印：読み直しだけは通す（書けたかの確かめ）
        if (p === '読めない') {
          const call = h.ctl.call.bind(h.ctl);
          h.ctl.call = (op, effect) => (op === `kv.set:${AKEY}` ? ((h.ctl.sticky = []), call(op, effect)) : call(op, effect));
        }
        if (mode === 'ceiling') h.ctl.sticky.push({ match: /^db:SELECT \(SELECT COALESCE/ });
        else if (mode) h.ctl.fault = { match: new RegExp(`^kv\\.set:${AKEY}`), mode };
        const before = snapshot(dev);
        const { value: result } = await drive(h.ctl, h.flow.confirm());
        deepEqual(snapshot(dev), before, '画面は何も消さない');
        // 読み直しを呼んだ時だけ覆ったまま。始めなかった時は、元の画面に戻る
        equal(last(h).kind, result.kind === 'reloading' ? 'handoff' : 'checking');
        if (p === '新しい版') {
          equal(result.kind, 'newer_version');
          return equal(dev.kv.get(AKEY), value);
        }
        const carried = p === 'started' || p === '読めない';
        if (mode === null || mode === 'throw-after') {
          deepEqual(result, { kind: 'reloading' });
          deepEqual([stored(dev).stage, stored(dev).maxTripId, stored(dev).maxHistoryId], [carried ? 'started' : 'requested', 3, 6]);
          equal(dev.reloads, 1);
          return;
        }
        equal(dev.reloads, 0);
        equal(result.kind, carried ? 'not_started_after' : 'not_started');
        if (!carried) {
          // 「始められなかった」の後に開き直しても、何も消えない
          const again = await launch(dev);
          equal((await runGate(again)).end, 'open');
          deepEqual(snapshot(dev), before);
        } else if (p === 'started') {
          equal(dev.kv.get(AKEY), value, '途中の削除の印を残す');
        }
      });
    }
  }

  test('requested の前の印を消せなければ、読み直しへ進む', async () => {
    const dev = device(marker({ startedAt: AT }));
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^kv\\.(set|remove):${AKEY}`) }];
    deepEqual((await drive(h.ctl, h.flow.confirm())).value, { kind: 'reloading' });
    // 印が残り得るので、中を使わせない
    deepEqual(last(h), { kind: 'handoff', slow: false });
    deepEqual((await drive(h.ctl, h.flow.confirm())).value, { kind: 'reloading' });
  });

  test('前の画面が done の時に断られたら、done に戻る', async () => {
    const dev = device(marker());
    const h = await launch(dev);
    await runGate(h);
    equal(last(h).kind, 'done');
    const done = last(h);
    dev.files.set(LAYOUT.v2.tmp, { text: J({ version: 99 }), mtimeMs: 0 });
    deepEqual((await drive(h.ctl, h.flow.confirm())).value, { kind: 'newer_version' });
    equal(last(h), done);
  });

  test('手順 0：新しい版・読めないファイルは始めない。読み直しが投げても reloading。二重押しは busy', async () => {
    for (const [sticky, text, kind] of [[[], J({ version: 99 }), 'newer_version'], [[{ match: /^io\.readText/ }], null, 'unreadable']]) {
      const dev = device(null);
      if (text) dev.files.set(LAYOUT.v2.tmp, { text, mtimeMs: 0 });
      const h = await launch(dev);
      h.ctl.sticky = sticky;
      equal((await drive(h.ctl, h.flow.precheck())).value, kind);
      equal((await drive(h.ctl, h.flow.confirm())).value.kind, kind);
      equal(dev.kv.has(AKEY), false);
    }
    const dev = device(null);
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^reload$/ }];
    const first = h.flow.confirm();
    deepEqual(await h.flow.confirm(), { kind: 'busy' });
    deepEqual((await drive(h.ctl, first)).value, { kind: 'reloading' });
  });

  test('確認 → 読み直し → 門：新しい利用者と同じ状態になる', async () => {
    const dev = device(null);
    const h = await launch(dev);
    equal((await drive(h.ctl, h.flow.confirm())).value.kind, 'reloading');
    equal((await runGate(await launch(dev))).end, 'done');
    deepEqual(leftovers(dev), []);
  });
});

describe('独立検品の直し', () => {
  const CLEAR = new RegExp(`^kv\\.(remove|set):${AKEY}`);
  const REMOVE = new RegExp(`^kv\\.remove:${AKEY}`);
  const SET = new RegExp(`^kv\\.set:${AKEY}`);
  const settle = async () => {
    for (let i = 0; i < 50; i++) await flush();
  };
  /** 仮想の時計を、残りが無くなるまで進める */
  const runOut = async () => {
    for (let i = 0; i < 40; i++) {
      await settle();
      if (!tick()) return;
    }
  };

  for (const [title, mode] of [['投げる', 'throw'], ['返らない', 'hang']]) {
    test(`重大 1：「やめる」を保存できない画面（${title}）で、開く以外のボタンを押しても何も消えない`, async () => {
      const dev = device(marker());
      addNewer(dev);
      dev.raw.exec('DELETE FROM trips WHERE id = 10; DELETE FROM conversion_history WHERE id IN (20, 21)');
      const h = await launch(dev);
      h.ctl.fault = { match: new RegExp(`^io\\.remove|^kv\\.set:${AKEY}`), mode: 'throw-before' };
      await drive(h.ctl, h.flow.start());
      equal(last(h).actions.includes('stop'), true);
      const before = snapshot(dev);
      h.ctl.sticky = [{ match: CLEAR, mode }];
      await drive(h.ctl, h.flow.choose('stop'));
      for (let i = 0; i < 2; i++) {
        deepEqual([last(h).kind, last(h).cannotStop], ['failed', true]);
        await drive(h.ctl, h.flow.choose(last(h).actions.find((a) => a !== 'open_once')));
        deepEqual(snapshot(dev), before, '聞かずに消した');
      }
    });
  }

  for (const mode of ['throw', 'hang']) {
    test(`「やめる」が${mode === 'hang' ? '返らない' : '投げる'}時の画面は、開き直しを勧めない（reopen は false）`, async () => {
      const dev = device(old());
      const h = await launch(dev);
      await drive(h.ctl, h.flow.start());
      h.ctl.sticky = [{ match: CLEAR, mode }];
      await drive(h.ctl, h.flow.choose('stop'));
      deepEqual([last(h).kind, last(h).cannotStop, last(h).reopen], ['failed', true, false]);
    });
  }

  test('重大 1：保存できるようになってから「試す」（stop_again）を押すと、印を消して開く。何も消えない', async () => {
    const dev = device(old());
    const before = snapshot(dev);
    const h = await launch(dev);
    await drive(h.ctl, h.flow.start());
    h.ctl.sticky = [{ match: CLEAR }];
    await drive(h.ctl, h.flow.choose('stop'));
    deepEqual(last(h).actions, ['stop_again', 'open_once']);
    await h.flow.choose('retry');
    equal(last(h).cannotStop, true);
    h.ctl.sticky = [];
    await drive(h.ctl, h.flow.choose('stop_again'));
    equal(last(h).kind, 'open');
    equal(dev.kv.has(AKEY), false);
    deepEqual(snapshot(dev), before);
  });

  test('中 1：「やめる」の消しが返らないまま開いた後の新しい確認は、返るのを待って書く。遅れた消しは新しい印を消さない', async () => {
    const dev = device(old());
    const h = await launch(dev);
    await drive(h.ctl, h.flow.start());
    h.ctl.fault = { match: REMOVE, mode: 'hang' };
    await drive(h.ctl, h.flow.choose('stop'));
    deepEqual([last(h).cannotStop, last(h).reopen], [true, false]);
    await drive(h.ctl, h.flow.choose('open_once'));
    const job = h.flow.confirm();
    await settle();
    for (const release of h.ctl.releases) void release();
    deepEqual((await drive(h.ctl, job)).value, { kind: 'reloading' });
    await runOut();
    equal(stored(dev)?.startedAt, NOW.toISOString());
  });

  test('中 1：手順 10 の消しが返らないまま開いた後の新しい確認も同じ', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.fault = { match: REMOVE, mode: 'hang' };
    await drive(h.ctl, h.flow.start());
    deepEqual([last(h).kind, last(h).reopen], ['failed', true]);
    await drive(h.ctl, h.flow.choose('open_once'));
    addNewer(dev);
    const job = h.flow.confirm();
    await settle();
    for (const release of h.ctl.releases) void release();
    deepEqual((await drive(h.ctl, job)).value, { kind: 'reloading' });
    await runOut();
    equal(stored(dev)?.startedAt, NOW.toISOString());
    newerIntact(dev);
  });

  test('中 1：前の消しが返らなければ、確認は何も書かずに開き直しを案内し、「試す」も読まずに失敗の画面', async () => {
    for (const next of ['confirm', 'retry']) {
      const dev = device(started());
      const h = await launch(dev);
      h.ctl.fault = { match: REMOVE, mode: 'hang' };
      await drive(h.ctl, h.flow.start());
      const n = h.ctl.log.length;
      if (next === 'confirm') {
        const shown = last(h);
        deepEqual((await drive(h.ctl, h.flow.confirm())).value, { kind: 'reopen' });
        equal(dev.reloads, 0);
        equal(last(h), shown, '元の画面に戻る');
      } else {
        await drive(h.ctl, h.flow.choose('retry'));
        deepEqual([last(h).kind, last(h).reopen], ['failed', true]);
      }
      deepEqual(h.ctl.log.slice(n), []);
    }
  });

  for (const [title, match] of [['印の書き込み', SET], ['書けなかった後の消し', REMOVE]]) {
    test(`確認の${title}が 30 秒返らない：onSlow を呼んで待ち続け、返った結果に従う`, async () => {
      const dev = device(null);
      const h = await launch(dev);
      if (match === REMOVE) h.ctl.sticky = [{ match: SET }];
      h.ctl.fault = { match, mode: 'hang' };
      let slow = 0;
      const job = h.flow.confirm(() => (slow += 1));
      equal((await drive(h.ctl, job)).state, 'stuck');
      equal(slow, 1);
      equal(dev.reloads, 0);
      deepEqual(await h.flow.confirm(), { kind: 'busy' });
      for (const release of h.ctl.releases) void release();
      deepEqual((await drive(h.ctl, job)).value, { kind: match === SET ? 'reloading' : 'not_started' });
    });
  }

  test('中 2：消したと答えても写真が残っていれば、done にしない', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^fs\\.delete:${photo('c.jpg')}`), mode: 'ignore' }];
    await drive(h.ctl, h.flow.start());
    deepEqual([last(h).kind, stored(dev)?.stage], ['failed', 'started']);
    h.ctl.sticky = [];
    await drive(h.ctl, h.flow.choose('retry'));
    equal(last(h).kind, 'done');
  });

  test('小 8：写真は 1 枚ごとに 30 秒。合わせて超えても、進んでいれば done', async () => {
    const dev = device(started());
    const h = await launch(dev);
    const call = h.ctl.call.bind(h.ctl);
    let slow = 0;
    h.ctl.call = (op, effect) => {
      if (!/^fs\.delete:.*\/photos\//.test(op)) return call(op, effect);
      slow += 1;
      return new Promise((resolve) => setTimeout(() => resolve(call(op, effect)), 20_000));
    };
    await drive(h.ctl, h.flow.start());
    equal(last(h).kind, 'done');
    ok(slow >= 5);
  });

  test('小 8：止まった 1 枚は 30 秒で失敗。後から返っても次の写真は消さない', async () => {
    const dev = device(started());
    const h = await launch(dev);
    h.ctl.fault = { match: new RegExp(`^fs\\.delete:${photo('a.jpg')}`), mode: 'hang' };
    await drive(h.ctl, h.flow.start());
    deepEqual([last(h).kind, last(h).reopen], ['failed', true]);
    for (const release of h.ctl.releases) void release();
    await settle();
    ok(dev.files.has(photo('e.jpg')));
  });

  test('項目 3：started で新しい版のファイルがその時だけ読めなくても、SQLite を消さない', async () => {
    for (const nth of [1, 2]) {
      const dev = device(started());
      dev.files.set(LAYOUT.v2.tmp, { text: J({ version: 99 }), mtimeMs: 0 });
      const before = snapshot(dev);
      const h = await launch(dev);
      h.ctl.fault = { match: new RegExp(`^io\\.[a-zA-Z]+:${LAYOUT.v2.tmp}$`), mode: 'throw-before', nth };
      await drive(h.ctl, h.flow.start());
      deepEqual([last(h).kind, last(h).newerVersion], ['failed', true]);
      deepEqual(snapshot(dev), before);
    }
  });

  test('小 2：時間切れの後に返った CSV の掃除は、開いた後の新しい CSV を消さない', async () => {
    const dev = device();
    const h = await launch(dev);
    h.ctl.fault = { match: new RegExp(`^fs\\.readDirectory:${CACHE}$`), mode: 'hang' };
    await drive(h.ctl, h.flow.start());
    equal(last(h).kind, 'done');
    dev.files.set(`${CACHE}new.csv`, { text: 'new', mtimeMs: 0 });
    for (const release of h.ctl.releases) void release();
    await settle();
    ok(dev.files.has(`${CACHE}new.csv`));
  });

  test('小 3：取り消しのやり直しが「印はもう無い・形が違う」を見たら、Pro+ を読み込み直す', async () => {
    for (const value of [null, '{']) {
      const dev = device(old());
      const h = await launch(dev);
      await drive(h.ctl, h.flow.start());
      h.ctl.sticky = [{ match: CLEAR }];
      await drive(h.ctl, h.flow.choose('stop'));
      await drive(h.ctl, h.flow.choose('open_once'));
      await settle();
      h.ctl.sticky = [];
      if (value === null) dev.kv.delete(AKEY);
      else dev.kv.set(AKEY, value);
      await drive(h.ctl, h.flow.onForeground());
      equal(h.engine.getState().status, 'ready');
    }
  });

  test('小 3：確認の失敗で印を消した後も、Pro+ を読み込み直す', async () => {
    const dev = device(null);
    const h = await launch(dev);
    h.ctl.fault = { match: SET, mode: 'throw-before' };
    deepEqual((await drive(h.ctl, h.flow.confirm())).value, { kind: 'not_started' });
    await settle();
    equal(h.engine.getState().status, 'ready');
  });

  test('小 5：写真の置き場が分からなければ、一覧も読まずに失敗にする', async () => {
    const calls = [];
    const ok_ = async () => {};
    let value = marker({ stage: 'started' });
    const flow = F.createAllDelete({
      kv: { get: async () => value, set: async (k, v) => void (value = v), remove: async () => void (value = null) },
      now: () => NOW,
      schedule: () => () => {},
      db: {
        ceiling: async () => ({ kind: 'ok', ceiling: { maxTripId: 3, maxHistoryId: 6 } }),
        deleteAll: async () => ({ kind: 'cleared' }), allEmpty: async () => ({ kind: 'cleared' }),
        keptNewer: async () => ({ kind: 'cleared' }), imageUris: async () => [],
      },
      proPlus: { scan: async () => 'clear', anyNewer: async () => false, reset: async () => ({ status: 'done', notAttached: [] }), anyFile: async () => false, load: ok_ },
      files: [],
      photos: { docsDir: '', list: async () => (calls.push('list'), []), remove: async () => 'removed', isFolder: async () => false },
      caches: [], kvItems: [], px06Items: [], reload: ok_,
    });
    await flow.start();
    equal(flow.view().kind, 'failed');
    deepEqual(calls, []);
  });

  test('小 5：取引の中で読んだ写真の名前は使わない', async () => {
    const dev = device(started());
    addTrip(dev, 10);
    addRecord(dev, 20, 10, photo('a.jpg'));
    let dirty = false;
    const h = await launch(dev, {
      hooks: {
        before: (sql, raw) => {
          if (dirty || !/^SELECT DISTINCT image_uri/.test(sql)) return;
          dirty = true;
          raw.exec('BEGIN; UPDATE conversion_history SET image_uri = NULL');
        },
        inTransaction: (raw) => {
          const inside = raw.isTransaction;
          if (inside) raw.exec('ROLLBACK');
          return inside;
        },
      },
    });
    await drive(h.ctl, h.flow.start());
    await drive(h.ctl, h.flow.choose('keep_new'));
    equal(last(h).kind, 'done');
    ok(dev.files.has(photo('a.jpg')), '使っている写真を消した');
  });

  test('小 6：done の Pro+ なのに PX-06 の控えが残っていれば、done にしない', async () => {
    const dev = device(started());
    const h = await launch(dev);
    const call = h.ctl.call.bind(h.ctl);
    h.ctl.call = (op, effect) => {
      if (op === 'kv.remove:home_currency_v1') dev.kv.set('proplus_delete_pending_v1', '{}');
      return call(op, effect);
    };
    await drive(h.ctl, h.flow.start());
    equal(last(h).kind, 'failed');
  });

  test('小 6：撮影の写しの掃除は、名前が空・区切りを持つ物には触らない', async () => {
    const { removeCaptureCache } = await import('./temp-files.native.ts');
    const deleted = [];
    globalThis.__fake = { fs: { delete: async (p) => void deleted.push(p) } };
    for (const name of ['', '.', '..', 'a/b', '../Documents', 'a.b']) await removeCaptureCache(name);
    deepEqual(deleted, []);
    await removeCaptureCache('Camera');
    deepEqual(deleted, [`${CACHE}Camera`]);
  });
});

describe('呼び手と登録簿', () => {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sources(path);
    return /\.(tsx?|jsx?|cjs|mts|cts)$/.test(e.name) && !/\.(test|fixture)\.|\.d\.ts$/.test(e.name) ? [path] : [];
  });
  const CODE = new Map(sources(join(ROOT, 'src')).map((p) => [
    relative(ROOT, p).replace(/\\/g, '/'), readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1'),
  ]));
  const filesWith = (re) => [...CODE].filter(([, code]) => re.test(code)).map(([name]) => name).sort();
  const impls = ['src/lib/hard-delete/all-delete.native.ts', 'src/lib/hard-delete/all-delete.ts'];

  test('I-13：流れを呼ぶのは起動の門の結線（HD-07）と確認の画面の部品（HD-10）だけ', () => {
    ok(CODE.size > 200);
    const hook = 'src/hooks/use-hard-delete-resume.ts';
    const sheet = 'src/components/domain/AllDataDeleteSheet.tsx';
    deepEqual(filesWith(/\ballDeleteFor\b/), [sheet, hook, ...impls]);
    deepEqual(filesWith(/\bcreateAllDelete\b/), ['src/lib/hard-delete/all-delete-flow-core.ts', ...impls].sort());
    deepEqual(filesWith(/from\s+['"][^'"]*hard-delete\/all-delete(\.native)?['"]/), [sheet, hook]);
    deepEqual(filesWith(/\bresetAllData\(\{ confirmed: true, keepNewShared \}\)/), impls);
  });

  test('為替の消す口は、消すと在るかだけ（書かない・中身を返さない）。欄は FX_KV_KEYS の全部', () => {
    for (const file of ['src/lib/fx/fx-storage-erase.ts', 'src/lib/fx/fx-storage-erase.web.ts']) {
      ok(!/setItem|writeText|\bset\(/.test(CODE.get(file)), file);
      ok(/Object\.keys\(FX_KV_KEYS\)/.test(CODE.get(file)), file);
    }
  });
});

describe('Web の実体', () => {
  test('travelrate: の登録簿のキーだけを消す。ほかの物は残る。残して終える も', async () => {
    for (const [stage, keep] of [['requested', false], ['started', true]]) {
      const ls = new Map([
        ['travelrate:trips', J([{ id: 1, is_active: 1 }, ...(keep ? [{ id: 10, is_active: 0 }] : [])])],
        ['travelrate:history', J([{ id: 1, trip_id: 1 }, ...(keep ? [{ id: 20, trip_id: 10 }] : [])])],
        ['travelrate:rates', '{}'], ['travelrate:home_currency_v1', 'x'], ['travelrate:fx_settings_v1', 'x'], ['travelrate:fx_state_v1', 'x'],
        ['travelrate:trip_delete_pending_v1', 'x'], ['travelrate:other', 'keep'], ['elsewhere', 'keep'],
        [`travelrate:${AKEY}`, marker({ stage, maxTripId: 1, maxHistoryId: 1 })],
      ]);
      globalThis.localStorage = {
        getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => void ls.set(k, String(v)), removeItem: (k) => void ls.delete(k),
      };
      const dev = device(null);
      // `travelrate:` の写しを持たないキーは、Web でも kv-store に在る
      const kvOnly = ['currency_recent_v1', 'csv_format_v1', 'smart_camera_enabled_v1', 'tts_voice_preferences_v1', 'translation_local_language_v1'];
      for (const key of kvOnly) dev.kv.set(key, 'x');
      dev.kv.set('dev_plan_override_v1', 'keep');
      await launch(dev);
      const webPlatform = await import('../proplus/proplus-storage.web.ts');
      const engine = E.createProPlusEngine({
        ...webPlatform.proPlusPlatform, now: () => NOW, newId: () => 'id', getT: () => (k) => k,
      });
      globalThis.__fake.io = webPlatform.proPlusPlatform.io;
      globalThis.__fake.layout = webPlatform.proPlusPlatform.layout;
      globalThis.__fake.proPlusState = () => ({ load: () => engine.load(), resetAllData: (c) => engine.resetAll(c) });
      const { allDeleteFor } = await import(`./all-delete.ts?stage=${stage}`);
      const flow = allDeleteFor(null);
      const ctl = makeController();
      await drive(ctl, flow.start());
      if (keep) await drive(ctl, flow.choose('keep_new'));
      equal(flow.view().kind, 'done', J(flow.view()));
      deepEqual([...ls.keys()].sort(), ['elsewhere', 'travelrate:history', 'travelrate:other', 'travelrate:trips']);
      // 残った旅行の色は、消す前の順位（2 件目）の色のまま
      deepEqual(JSON.parse(ls.get('travelrate:trips')), keep ? [{ id: 10, is_active: 1, color: 'sunset' }] : []);
      deepEqual(JSON.parse(ls.get('travelrate:history')), keep ? [{ id: 20, trip_id: 10 }] : []);
      deepEqual(kvOnly.filter((k) => dev.kv.has(k)), []);
      equal(dev.kv.get('dev_plan_override_v1'), 'keep');
      delete globalThis.localStorage;
    }
  });
});

describe('PP-09-C 新-1：後から共有した物を残すかは、利用者の選びで決まる', () => {
  const gate = (initial, { ceiling = { maxTripId: 3, maxHistoryId: 6 }, failFirst = false } = {}) => {
    const asked = [];
    let value = initial;
    let fail = failFirst;
    const ok_ = async () => {};
    const flow = F.createAllDelete({
      kv: { get: async (k) => (k === 'all_data_delete_pending_v1' ? value : null), set: async (_k, v) => void (value = v), remove: async () => void (value = null) },
      now: () => NOW,
      schedule: () => () => {},
      db: {
        ceiling: async () => ({ kind: 'ok', ceiling }),
        deleteAll: async () => ({ kind: 'cleared' }), allEmpty: async () => ({ kind: 'cleared' }),
        keptNewer: async () => ({ kind: 'cleared' }), imageUris: async () => [],
      },
      proPlus: {
        scan: async () => 'clear', anyNewer: async () => false, anyFile: async () => false, load: ok_,
        reset: async (keepNewShared) => {
          asked.push(keepNewShared);
          if (!fail) return { status: 'done', notAttached: [] };
          fail = false;
          return { status: 'failed', reason: 'files_left' };
        },
      },
      files: [],
      photos: { docsDir: 'file:///d/', list: async () => [], remove: async () => 'removed', isFolder: async () => false },
      caches: [], kvItems: [], px06Items: [], reload: ok_,
    });
    return { flow, asked };
  };

  test('1 回目（確認の直後の起動）は全部。始まっていた削除の自動の続きは残す', async () => {
    const first = gate(marker({ stage: 'requested' }));
    await first.flow.start();
    deepEqual(first.asked, [false]);
    const resumed = gate(started());
    await resumed.flow.start();
    deepEqual(resumed.asked, [true]);
  });

  test('聞き直しの「すべて削除」は全部・「残して終える」は残す・「もう一度」は全部', async () => {
    for (const [action, want] of [['delete_all', false], ['keep_new', true]]) {
      const g = gate(started(), { ceiling: { maxTripId: 99, maxHistoryId: 99 } });
      await g.flow.start();
      deepEqual(g.asked, []);
      await g.flow.choose(action);
      deepEqual(g.asked, [want], action);
    }
    const again = gate(started(), { failFirst: true });
    await again.flow.start();
    await again.flow.choose('retry');
    deepEqual(again.asked, [true, false]);
  });
});
