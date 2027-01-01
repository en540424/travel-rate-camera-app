/**
 * PX-07 の流れと実体（HD-05。§3-1〜3-5）。落ちる位置の表と故障の総当たりは `trip-delete-flow-table`・`trip-delete-flow-sweep-*`
 * 共通の準備は `trip-delete-flow-harness.test.mjs`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  F, useTripStore, useSettingsStore, DOC, CACHE, LAYOUT, PKEY, AKEY, LKEY, AT, J, makeController, note, photo, wrapDb, device, nextLaunch, launch, run, rows, snapshot, userData, proPlusRows, checkFinal, checkTruth, COMMIT, SWEEP_DELETE, SWEEP_BARE, urlDeletes, setImage, storeId, row, actives, addTrip, onSql, A1, marker, shortened, stuckPhoto,
} from './trip-delete-flow-harness.test.mjs';

// ─── 普通の流れ ────────────────────────────────────────────────────────────────

describe('普通の流れ', () => {
  for (const [title, X, options] of [
    ['使用中の旅行', 1, {}], ['使用中でない旅行', 2, {}], ['終了した旅行', 3, {}],
    ['最後の 1 件（孤児の記録と旅行の無い記録が在る）', 1, { only: [1] }],
  ]) {
    test(`${title}：done → 次の起動で印が消える`, async () => {
      const dev = await device(options);
      const before = snapshot(dev);
      const h = await launch(dev);
      const result = await run(h.ctl, h.flow.deleteTrip(X));
      equal(result.kind, 'done', J(result));
      equal(result.droppedPhotos, X === 1 ? 1 : 0);
      deepEqual(result.left, []);
      checkTruth(dev, before, X, result, title);
      equal(JSON.parse(dev.kv.get(PKEY)).done, true);
      equal(dev.files.has(`${CACHE}travelrate_history.csv`), false);
      equal(dev.files.has(`${CACHE}keep.txt`), true);
      equal(dev.image, 1);
      const store = useTripStore.getState().activeTrip;
      if (title.startsWith('最後')) {
        equal(store, null);
        equal(useSettingsStore.getState().selectedCurrency, 'USD');
      } else {
        equal(store.id, X === 1 ? 2 : 1);
        equal(useSettingsStore.getState().selectedCurrency, store.base_currency);
      }
      // この起動の再試行は、済みの印に触れない
      deepEqual(await h.flow.resume(), { kind: 'nothing' });
      equal(dev.kv.has(PKEY), true);
      const next = await launch(dev);
      equal((await next.flow.resumeFront()).kind, 'front_done');
      equal((await next.flow.resume()).kind, 'swept');
      if (only(options)) equal(dev.kv.has(PKEY), false);
      else checkFinal(dev, before, X, title);
    });
  }
  const only = (o) => Boolean(o.only);

  test('済みの後に飛んでいた保存が記録と Pro+ の行を足した：次の起動の掃きが消す（D1）', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    dev.raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (11, 'USD', 1, 1, 1, 1, ?)").run(photo('late'));
    dev.files.set(photo('late'), { text: 'late', mtimeMs: 0 });
    const main = JSON.parse(dev.files.get(LAYOUT.v2.main).text);
    main.notes.push(note('t1-late', 1));
    dev.files.set(LAYOUT.v2.main, { text: J(main), mtimeMs: 0 });
    const next = await launch(dev);
    equal((await next.flow.resume()).kind, 'swept');
    equal(dev.files.has(photo('late')), false);
    equal(rows(dev, 'conversion_history').some((r) => r.id === 11), false);
    dev.raw.prepare("UPDATE sqlite_sequence SET seq = 10 WHERE name = 'conversion_history'").run();
    checkFinal(dev, before, 1, 'D1');
  });

  test('2 度押しは busy・起動の続きと重なった削除は列で待つ', async () => {
    const dev = await device();
    const h = await launch(dev);
    const first = h.flow.deleteTrip(1);
    deepEqual(await h.flow.deleteTrip(1), { kind: 'busy' });
    deepEqual(await h.flow.deleteTrip(2), { kind: 'busy' });
    equal((await first).kind, 'done');
    const resume = h.flow.resume();
    const second = h.flow.deleteTrip(2);
    deepEqual(await resume, { kind: 'nothing' });
    equal((await second).kind, 'done');
  });

  test('無い旅行・正しくない id は trip_missing（何も変えない）', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    for (const id of [77, 0, -1, 1.5, NaN, '1']) deepEqual(await h.flow.deleteTrip(id), { kind: 'trip_missing' }, String(id));
    deepEqual(userData(snapshot(dev)), userData(before));
    equal(dev.kv.has(PKEY), false);
  });

  test('Pro+ のファイルが無い端末：空振りで done', async () => {
    const dev = await device({ pro: null });
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal([...dev.files.keys()].some((k) => k.startsWith(`${DOC}proplus/`)), false);
  });
});

// ─── 始める前に断る ────────────────────────────────────────────────────────────

describe('コミットの前に断る（I-2）', () => {
  const marker = (o) => J({ v: 1, tripId: 2, startedAt: AT, wasActive: false, photos: [], done: false, ...o });
  const refuses = async (title, kind, setup, options) => {
    test(title, async () => {
      const dev = await device();
      setup(dev);
      const before = snapshot(dev);
      const h = await launch(dev, undefined, options);
      const result = await run(h.ctl, h.flow.deleteTrip(1));
      deepEqual(result, { kind });
      checkTruth(dev, before, 1, result, title);
    });
  };
  refuses('正しい PX-08 の印が在る', 'not_ready', (d) => d.kv.set(AKEY, J({ v: 1, startedAt: AT, stage: 'requested', maxTripId: 3, maxHistoryId: 10 })));
  refuses('Pro+ が壊れている', 'proplus_invalid', (d) => d.files.set(LAYOUT.v2.main, { text: '{', mtimeMs: 0 }));
  refuses('Pro+ の新しい版', 'newer_version', (d) => d.files.set(LAYOUT.v2.tmp, { text: J({ version: 99 }), mtimeMs: 0 }));
  refuses('前の印が新しい版', 'previous_pending', (d) => d.kv.set(PKEY, J({ v: 2 })));
  refuses('ほかの取引が終わらない', 'not_started', (d) => d.raw.exec('BEGIN'));

  for (const mode of ['投げる', '効かない']) {
    test(`印が書けない（${mode}）→ コミットしない`, async () => {
      const dev = await device();
      const before = snapshot(dev);
      const h = await launch(dev);
      if (mode === '投げる') h.ctl.sticky = [{ match: new RegExp(`^kv\\.set:${PKEY}`) }];
      else dev.kv.set = (key, value) => (key === PKEY ? dev.kv : Map.prototype.set.call(dev.kv, key, value));
      const result = await h.flow.deleteTrip(1);
      deepEqual(result, { kind: 'not_started' });
      checkTruth(dev, before, 1, result, mode);
      equal(h.ctl.log.some((op) => COMMIT.test(op)), false);
    });
  }

  test('PX-08 の印が読めない → not_ready', async () => {
    const dev = await device();
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^kv\\.get:${AKEY}`) }];
    deepEqual(await h.flow.deleteTrip(1), { kind: 'not_ready' });
  });

  test('前の印が読めない → previous_pending（印に触れない）', async () => {
    const dev = await device();
    dev.kv.set(PKEY, marker());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^kv\\.get:${PKEY}`) }];
    deepEqual(await h.flow.deleteTrip(1), { kind: 'previous_pending' });
    equal(dev.kv.get(PKEY), marker());
  });

  test('PX-08 の新しい版の印だけなら止めない', async () => {
    const dev = await device();
    dev.kv.set(AKEY, J({ v: 2 }));
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
  });

  test('別の旅行の続き待ち：先に済ませてから始める', async () => {
    const dev = await device();
    dev.raw.prepare('DELETE FROM trips WHERE id = 2').run();
    dev.kv.set(PKEY, marker());
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(rows(dev, 'conversion_history').map((r) => r.id), [6, 8, 9]);
    deepEqual(proPlusRows(dev, 2), []);
    equal(dev.files.has(photo('shared')), false, '両方の旅行が消えた後は、共有の写真も消える');
  });

  test('別の旅行の続きが済まない → previous_pending（今の旅行は変えない）', async () => {
    const dev = await device();
    dev.raw.prepare('DELETE FROM trips WHERE id = 2').run();
    dev.kv.set(PKEY, marker());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^db:DELETE FROM conversion_history/ }];
    // 前の旅行の行は無いと確かめたので、知らせる物が空でも `settled` を付ける（§12 の ②）
    deepEqual(await h.flow.deleteTrip(1), { kind: 'previous_pending', settled: { tripId: 2, droppedPhotos: 0, left: [] } });
    ok(rows(dev, 'trips').some((t) => t.id === 1));
    equal(JSON.parse(dev.kv.get(PKEY)).tripId, 2);
  });

  // 前の旅行（2）の残りの種類ごと：写真・Pro+ のファイルが残った時だけ `filesLeft`
  for (const [title, fault, expected] of [
    ['Pro+ の控えを消せない', { sticky: /^io\.remove/ }, { kind: 'previous_pending', filesLeft: true }],
    ['Pro+ の本体を書けない（purge が止まる。ファイルは試していない）', { sticky: /^io\.(write|move|rename|copy)/ }, { kind: 'previous_pending', filesLeft: undefined }],
    ['Pro+ が残る記録を読めない（history_unreadable）', { sticky: /^db:SELECT h\.id AS id/ }, { kind: 'previous_pending', filesLeft: undefined }],
    ['使用中の付け替えだけが残る', { active: true }, { kind: 'previous_pending', filesLeft: undefined }],
    ['記録（DB）が残る', { sticky: /^db:DELETE FROM conversion_history/ }, { kind: 'previous_pending', filesLeft: undefined }],
    ['写真と付け替えが残る', { sticky: /^fs\.delete:.*\/z\.jpg$/, active: true }, { kind: 'previous_pending', filesLeft: true }],
    // 写真だけなら止めずに始める（名前を引き継ぐ）
    ['写真だけが残る', { sticky: /^fs\.delete:.*\/z\.jpg$/ }, { kind: 'partial', filesLeft: true }],
  ]) {
    test(`前の旅行の残り：${title}`, async () => {
      const dev = await device();
      dev.raw.prepare('DELETE FROM trips WHERE id = 2').run();
      if (fault.active) dev.raw.exec('UPDATE trips SET is_active = 0');
      dev.files.set(photo('z'), { text: 'z', mtimeMs: 0 });
      dev.kv.set(PKEY, marker({ photos: ['z.jpg'], wasActive: Boolean(fault.active) }));
      const hooks = fault.active
        ? { before: (sql, raw) => { if (/^SELECT \* FROM trips WHERE archived_at IS NULL/.test(sql)) raw.exec('UPDATE trips SET is_active = 0'); } }
        : {};
      const h = await launch(dev, makeController(), { hooks });
      h.ctl.sticky = fault.sticky ? [{ match: fault.sticky }] : [];
      const result = await h.flow.deleteTrip(1);
      deepEqual([result.kind, result.settled?.tripId, result.settled?.filesLeft], [expected.kind, 2, expected.filesLeft], J(result));
    });
  }
  test('前の旅行の残り：旅行の在否が途中から分からない（何も試していない）→ 「入れ直し」の条件を付けない', async () => {
    let reads = 0;
    const kv = new Map([[PKEY, marker({ photos: ['z.jpg'] })]]);
    const flow = F.createTripDelete({
      kv: { get: async (k) => kv.get(k) ?? null, set: async (k, v) => void kv.set(k, v), remove: async (k) => void kv.delete(k) },
      now: () => new Date(),
      schedule: (f) => (f(), () => {}),
      db: {
        presence: async (x) => (x !== 2 ? { kind: 'present', isActive: false } : reads++ === 0 ? { kind: 'absent' } : { kind: 'unknown' }),
        sweep: async () => ({ kind: 'done' }),
        surviving: async () => ({ kind: 'ok', records: [] }),
        imageUris: async () => [],
        liveTrips: async () => [],
      },
      activeStore: { activeTripId: () => null, setActiveTrip: () => {}, setSelectedCurrency: () => {} },
      proPlus: { load: async () => {}, view: () => ({ status: 'ok', loadStatus: { status: 'empty' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false }), scan: async () => 'clear', purge: async () => ({ status: 'done' }) },
      files: { docsDir: DOC, removePhoto: async () => {}, clearImageCache: async () => {}, removeCsvTempFiles: async () => {} },
      localLanguage: { remove: async () => true },
      tripRegions: { remove: async () => true },
    }, F.createTripDeleteQueue());
    const result = await flow.deleteTrip(1);
    deepEqual([result.kind, result.settled?.tripId, result.settled?.filesLeft], ['previous_pending', 2, undefined], J(result));
  });

  test('前の旅行の残り：思わぬ失敗（unexpected）は `settled` を付けず、始めない', async () => {
    const dev = await device();
    dev.raw.prepare('DELETE FROM trips WHERE id = 2').run();
    dev.kv.set(PKEY, marker());
    const h = await launch(dev);
    const real = useTripStore.getState;
    useTripStore.getState = () => {
      throw new Error('boom');
    };
    try {
      deepEqual(await h.flow.deleteTrip(1), { kind: 'not_started' });
    } finally {
      useTripStore.getState = real;
    }
  });

  test('前の旅行が在る印・形の違う印は消して始める（I-1）', async () => {
    for (const text of [marker({ done: true }), marker(), '{', J({ v: 1, tripId: 0 })]) {
      const dev = await device();
      dev.kv.set(PKEY, text);
      const h = await launch(dev);
      equal((await h.flow.deleteTrip(1)).kind, 'done', text);
      ok(rows(dev, 'trips').some((t) => t.id === 2), text);
    }
  });
});

describe('起動の続きと印（I-1）', () => {
  test('X が在る・形が違う → 印だけ消す。新しい版・読めない・X が読めない → 何もしない', async () => {
    const good = J({ v: 1, tripId: 2, startedAt: AT, wasActive: true, photos: ['b.jpg'], done: false });
    for (const [text, sticky, expected] of [
      [good, null, 'cleared'], [good.replace('false}', 'true}'), null, 'cleared'], ['{', null, 'cleared'], ['cancelled', null, 'cleared'],
      [J({ v: 2 }), null, 'waiting'], [good, /^kv\.get:trip_delete/, 'waiting'], [good, /^db:SELECT is_active/, 'waiting'],
      [good, /^db:isInTransaction/, 'waiting'], [null, null, 'nothing'],
    ]) {
      const dev = await device();
      if (text !== null) dev.kv.set(PKEY, text);
      const before = snapshot(dev);
      const h = await launch(dev);
      h.ctl.sticky = sticky ? [{ match: sticky }] : [];
      for (const step of ['resumeFront', 'resume']) {
        const r = await h.flow[step]();
        equal(r.kind, expected === 'cleared' && step === 'resume' ? 'nothing' : expected, `${text} ${sticky} ${step}`);
      }
      deepEqual(userData(snapshot(dev)), userData(before), String(text));
      equal(dev.kv.get(PKEY) ?? null, expected === 'waiting' ? text : null);
    }
  });
});

describe('起動の続きが途中で投げた時の id（画面が「消えた」と扱う物）', () => {
  const resumeWith = (override) => {
    const kv = new Map([[PKEY, J({ v: 1, tripId: 2, startedAt: AT, wasActive: false, photos: [], done: false })]]);
    const flow = F.createTripDelete({
      kv: { get: async (k) => kv.get(k) ?? null, set: async (k, v) => void kv.set(k, v), remove: async (k) => void kv.delete(k) },
      now: () => new Date(),
      schedule: (f) => (f(), () => {}),
      db: { presence: async () => ({ kind: 'absent' }), sweep: async () => ({ kind: 'done' }), surviving: async () => ({ kind: 'ok', records: [] }), imageUris: async () => [], liveTrips: async () => [] },
      activeStore: { activeTripId: () => null, setActiveTrip: () => {}, setSelectedCurrency: () => {} },
      proPlus: { load: async () => {}, view: () => ({ status: 'ok', loadStatus: { status: 'empty' } }), scan: async () => 'clear', purge: async () => ({ status: 'done' }) },
      files: null,
      localLanguage: { remove: async () => true },
      tripRegions: { remove: async () => true },
      ...override,
    }, F.createTripDeleteQueue());
    return flow.resume();
  };
  const boom = () => {
    throw new Error('boom');
  };

  test('旅行の行が無いと確かめる前に落ちた：id を返さない', async () => {
    const r = await resumeWith({ db: { presence: async () => boom() } });
    deepEqual([r.kind, r.tripId, r.remaining], ['partial', null, ['unexpected']]);
  });

  test('確かめた後に落ちた：その id を返す', async () => {
    const r = await resumeWith({ activeStore: { activeTripId: boom, setActiveTrip: () => {}, setSelectedCurrency: () => {} } });
    deepEqual([r.kind, r.tripId, r.remaining], ['partial', 2, ['unexpected']]);
  });
});

// ─── 途中で状況が変わった時 ──────────────────────────────────────────────────────

describe('途中で状況が変わった時', () => {
  const once = (pattern, act) => {
    let done = false;
    return (sql, raw) => {
      if (!done && pattern.test(sql)) {
        done = true;
        act(raw);
      }
    };
  };
  const addRecord = (dev, id, tripId, name) => {
    dev.raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (?, 'USD', 1, 1, 1, ?, ?)").run(id, tripId, photo(name));
    dev.files.set(photo(name), { text: name, mtimeMs: 0 });
  };

  test('掃きの後に旅行の行が戻った → 残りを全部やめて印を消す（Pro+・写真・言語に触れない）', async () => {
    const dev = await device();
    const language = dev.kv.get(LKEY);
    const h = await launch(dev, undefined, {
      hooks: { before: once(/^UPDATE trips SET is_active = 1/, (raw) => raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (1, 'back', '', '')")) },
    });
    // 記録は掃きで消えた後なので「始められなかった」とは言わない
    deepEqual(await h.flow.deleteTrip(1), { kind: 'unsettled' });
    equal(rows(dev, 'conversion_history').some((r) => r.trip_id === 1), false);
    ok(proPlusRows(dev, 1).length > 0);
    for (const name of ['a1', 'a2']) equal(dev.files.has(photo(name)), true, name);
    equal(dev.kv.get(LKEY), language);
    equal(dev.kv.has(PKEY), false);
  });

  test('掃きの後に旅行の行が読めない → Pro+・写真・言語は消さずに残す', async () => {
    const dev = await device();
    const language = dev.kv.get(LKEY);
    let broken = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: once(/^UPDATE trips SET is_active = 1/, () => (broken = true)),
        inTransaction: () => {
          if (broken) throw new Error('unknown');
          return undefined;
        },
      },
    });
    const result = await h.flow.deleteTrip(1);
    equal(result.kind, 'partial');
    ok(proPlusRows(dev, 1).length > 0);
    for (const name of ['a1', 'a2']) equal(dev.files.has(photo(name)), true, name);
    equal(dev.kv.get(LKEY), language);
  });

  test('掃きの途中で増えた記録：前の回の写真も後の写真も消す', async () => {
    const dev = await device();
    const h = await launch(dev, undefined, { hooks: { before: once(/^DELETE FROM conversion_history/, () => addRecord(dev, 11, 1, 'late')) } });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    for (const name of ['a1', 'a2', 'late']) equal(dev.files.has(photo(name)), false, name);
  });

  test('写真の手順の後に足された記録：手順 8 がこの回で拾い、写真も消す', async () => {
    const dev = await device();
    const h = await launch(dev);
    const remove = h.language.remove;
    h.language.remove = (id) => {
      addRecord(dev, 11, 1, 'late');
      return remove(id);
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(rows(dev, 'conversion_history').some((r) => r.id === 11), false);
    equal(dev.files.has(photo('late')), false);
  });

  test('写真の一覧を、ほかの処理の取引の中で読んだ → その一覧は使わず、読み直す', async () => {
    const dev = await device();
    let inside = false;
    const h = await launch(dev, undefined, {
      hooks: {
        // 未確定の書き換え（旅行 2 の写真の参照を外す）の中で一覧を読ませる
        before: once(/^SELECT DISTINCT image_uri FROM conversion_history WHERE image_uri/, (raw) => {
          raw.exec('BEGIN');
          raw.exec('UPDATE conversion_history SET image_uri = NULL WHERE id = 3');
          inside = true;
        }),
        inTransaction: (raw) => {
          if (!inside) return undefined;
          inside = false;
          setImmediate(() => raw.exec('ROLLBACK'));
          return true;
        },
      },
    });
    const result = await h.flow.deleteTrip(1);
    // 読み直して、確定した一覧で消す
    equal(result.kind, 'done');
    equal(dev.files.has(photo('shared')), true);
    equal(dev.files.has(photo('a1')), false);
  });

  for (const [title, setup] of [
    ['在る', (dev) => dev.kv.set(AKEY, J({ v: 1, startedAt: AT, stage: 'started', maxTripId: 3, maxHistoryId: 10 }))],
    ['読めない', (_dev, ctl) => (ctl.sticky = [{ match: new RegExp(`^kv\\.get:${AKEY}`) }])],
  ]) {
    test(`起動の続き：PX-08 の印が${title}間は Pro+ に書かない（I-10）`, async () => {
      const dev = await device();
      const h = await launch(dev);
      h.ctl.fault = { match: SWEEP_DELETE, mode: 'crash-before' };
      equal(await run(h.ctl, h.flow.deleteTrip(1)), 'dead');
      const next = await launch(dev);
      setup(dev, next.ctl);
      const result = await next.flow.resume();
      equal(result.kind, 'partial');
      deepEqual(result.remaining, ['proplus']);
      ok(proPlusRows(dev, 1).length > 0);
    });
  }

  test('使用中が 0 件で、消すのが使用中でない旅行 → 使用中も通貨も変えない（I-15）', async () => {
    const dev = await device({ active: 0 });
    const h = await launch(dev);
    const currency = useSettingsStore.getState().selectedCurrency;
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(rows(dev, 'trips').map((t) => t.is_active), [0, 0]);
    equal(useSettingsStore.getState().selectedCurrency, currency);
  });

  test('続きの時に別の使用中が既に在る → DB は変えない（store が別の旅行を見ていても）', async () => {
    const dev = await device({ active: 2 });
    dev.raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (4, 'four', '2026-04-01', '')");
    dev.raw.exec('DELETE FROM trips WHERE id = 1');
    dev.kv.set(PKEY, J({ v: 1, tripId: 1, startedAt: AT, wasActive: true, photos: [], done: false }));
    const h = await launch(dev);
    useTripStore.getState().setActiveTrip({ ...rows(dev, 'trips').find((t) => t.id === 4) });
    equal((await h.flow.resume()).kind, 'done');
    deepEqual(rows(dev, 'trips').filter((t) => t.is_active === 1).map((t) => t.id), [2]);
    equal(useTripStore.getState().activeTrip.id, 4);
  });
});

// ─── 独立検品の直し ────────────────────────────────────────────────────────────

/** 端末の口と同じに、文字列を URL として読んで消す偽のファイル口（`#`・`?` から後ろは落ちる。`/` で終わればフォルダーごと） */

describe('写真の名前（別の物を消さない）', () => {
  for (const bad of ['a.jpg#1', '#x.jpg', '?x', 'b.jpg?v=2']) {
    test(`URL として読むと別の物を指す名前は消さない：${bad}`, async () => {
      const dev = await device();
      setImage(dev, 1, `${DOC}photos/${bad}`);
      urlDeletes(dev);
      const h = await launch(dev);
      const result = await h.flow.deleteTrip(1);
      // 記録 10（photos の外）の 1 件と合わせて 2 件
      deepEqual([result.kind, result.droppedPhotos], ['done', 2]);
      for (const name of ['b', 'c', 'free', 'orphan']) equal(dev.files.has(photo(name)), true, name);
    });
  }

  for (const [mine, other] of [['z.jpg', 'z.jpg?v=1'], ['z.jpg', 'z.jpg#x'], ['Z.jpg', 'z.jpg']]) {
    test(`ほかの記録の似た名前は使っている扱い：${mine} と ${other}`, async () => {
      const dev = await device();
      setImage(dev, 1, `${DOC}photos/${mine}`);
      setImage(dev, 4, `${DOC}photos/${other}`);
      const h = await launch(dev);
      equal((await h.flow.deleteTrip(1)).kind, 'done');
      ok(!h.ctl.log.includes(`fs.delete:${DOC}photos/${mine}`));
    });
  }

  test('写真の場所が分からなければ、始めない', async () => {
    const dev = await device();
    const before = userData(snapshot(dev));
    globalThis.__setDocs('');
    try {
      const h = await launch(dev);
      deepEqual(await h.flow.deleteTrip(1), { kind: 'not_started' });
    } finally {
      globalThis.__setDocs(DOC);
    }
    deepEqual(userData(snapshot(dev)), before);
    equal(dev.kv.has(PKEY), false);
  });

  test('続きで写真の場所が分からなければ、記録を消さない', async () => {
    const dev = await device();
    let h = await launch(dev);
    h.ctl.fault = { match: COMMIT, mode: 'crash-after' };
    await run(h.ctl, h.flow.deleteTrip(1));
    globalThis.__setDocs('');
    try {
      h = await launch(dev);
      equal((await h.flow.resume()).kind, 'partial');
    } finally {
      globalThis.__setDocs(DOC);
    }
    ok(rows(dev, 'conversion_history').some((r) => r.trip_id === 1));
  });
});

describe('旅行の表紙の写真', () => {
  const setCover = (dev, id, name) => dev.raw.prepare('UPDATE trips SET cover_photo = ? WHERE id = ?').run(name, id);

  test('自分だけの表紙は消え、ほかの旅行の表紙にもなっている写真は残る（自分の記録の写真でも）', async () => {
    for (const other of ['cov1.jpg', 'a1.jpg', 'COV1.JPG']) {
      const dev = await device();
      setCover(dev, 2, other);
      const before = snapshot(dev);
      const h = await launch(dev);
      const result = await h.flow.deleteTrip(1);
      equal(result.kind, 'done', other);
      equal(dev.files.has(photo('cov1')), other !== 'a1.jpg', other);
      equal(dev.files.has(photo('a1')), other === 'a1.jpg', other);
      deepEqual(rows(dev, 'trips').find((t) => t.id === 2).cover_photo, other);
      if (other !== 'COV1.JPG') checkFinal(dev, before, 1, other, { markerGone: false });
    }
  });

  test('表紙が記録の写真と同じ：その旅行を消すと 1 枚だけ消える。ほかの旅行の記録も使うなら残る', async () => {
    const dev = await device();
    setCover(dev, 1, 'a1.jpg');
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(dev.files.has(photo('a1')), false);
    const shared = await device();
    setCover(shared, 1, 'b.jpg');
    const h2 = await launch(shared);
    equal((await h2.flow.deleteTrip(1)).kind, 'done');
    equal(shared.files.has(photo('b')), true);
  });

  test('表紙の名前を読めない：何も消さずに断る。次に押せば消える', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^db:SELECT cover_photo FROM trips WHERE id/ }];
    const result = await h.flow.deleteTrip(1);
    equal(result.kind, 'not_started');
    checkTruth(dev, before, 1, result, '読めない');
    equal(dev.kv.has(PKEY), false);
    h.ctl.sticky = [];
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(dev.files.has(photo('cov1')), false);
  });

  test('使っている写真に表紙を数えられない：写真を 1 枚も消さない（印に残して、次に続ける）', async () => {
    const dev = await device();
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^db:SELECT DISTINCT cover_photo/ }];
    equal((await h.flow.deleteTrip(1)).kind, 'partial');
    for (const name of ['a1', 'a2', 'cov1', 'cov2', 'shared']) equal(dev.files.has(photo(name)), true, name);
    ok(JSON.parse(dev.kv.get(PKEY)).photos.includes('cov1.jpg'));
    const next = await launch(dev);
    await next.flow.resumeFront();
    equal((await next.flow.resume()).kind, 'done');
    equal(dev.files.has(photo('cov1')), false);
    equal(dev.files.has(photo('cov2')), true);
  });

  test('変な名前の表紙は印に入れず、消さない', async () => {
    for (const bad of ['../other/b.jpg', 'folder/x.jpg', 'a.jpg#1', '']) {
      const dev = await device();
      setCover(dev, 1, bad);
      const h = await launch(dev);
      equal((await h.flow.deleteTrip(1)).kind, 'done', bad);
      equal(dev.files.has(`${DOC}other/b.jpg`), true, bad);
      // 記録の無い旅行：記録の写真を印へ足す所（名前をもう一度確かめる）を通らない
      const bare = await device();
      bare.raw.prepare('DELETE FROM conversion_history WHERE trip_id = 3').run();
      setCover(bare, 3, bad);
      const h3 = await launch(bare);
      equal((await h3.flow.deleteTrip(3)).kind, 'done', bad);
      deepEqual(h3.ctl.log.filter((op) => op.startsWith('fs.') && /delete/i.test(op) && op.includes('/photos/')), [], bad);
      equal(bare.files.has(`${DOC}other/b.jpg`), true, bad);
    }
  });
});

describe('消せない写真があっても、次の削除を止めない', () => {
  test('名前を新しい印へ引き継ぐ。キャッシュと CSV は写真の成否に関係なく消す', async () => {
    const { dev, h } = await stuckPhoto();
    ok(dev.image > 0, '画像のキャッシュ');
    ok(h.ctl.log.some((op) => op.startsWith('fs.readDirectory:')), 'CSV の写し');
    const second = await h.flow.deleteTrip(2);
    deepEqual([second.kind, second.remaining, second.settled], ['partial', ['photos'], { tripId: 1, droppedPhotos: 0, left: [], filesLeft: true }]);
    deepEqual([marker(dev).tripId, marker(dev).photos.includes('a1.jpg')], [2, true]);
    equal(dev.files.has(photo('b')), false);
    h.ctl.sticky = [];
    equal((await h.flow.resume()).kind, 'done');
    equal(dev.files.has(photo('a1')), false);
    for (const name of ['c', 'free', 'orphan']) equal(dev.files.has(photo(name)), true, name);
  });

  test('引き継いだ名前も、使っているかを毎回確かめる', async () => {
    const { dev, h } = await stuckPhoto();
    setImage(dev, 6, photo('a1'));
    h.ctl.sticky = [];
    equal((await h.flow.deleteTrip(2)).kind, 'done');
    equal(dev.files.has(photo('a1')), true);
  });

  test('新しい削除がコミットできなければ、前の印を書き戻す', async () => {
    const { dev, h } = await stuckPhoto();
    const before = marker(dev);
    h.ctl.fault = { match: COMMIT, mode: 'throw-before' };
    const second = await h.flow.deleteTrip(2);
    deepEqual([second.kind, second.settled?.tripId], ['not_started', 1]);
    deepEqual(marker(dev), before);
    ok(row(dev, 2));
  });

  test('新しい印が書けなくても、前の印を書き戻す', async () => {
    const { dev, h } = await stuckPhoto();
    const before = marker(dev);
    const set = dev.kv.set.bind(dev.kv);
    let thrown = false;
    dev.kv.set = (key, value) => {
      if (key === PKEY && value.includes('"tripId":2')) {
        thrown = true;
        throw new Error('EIO');
      }
      return set(key, value);
    };
    equal((await h.flow.deleteTrip(2)).kind, 'not_started');
    ok(thrown);
    deepEqual(marker(dev), before);
  });
});

describe('結果に渡す物', () => {
  test('同じ旅行をもう一度：続きを流して partial／done。片付いた後は trip_missing。ほかの id は前の印があっても trip_missing', async () => {
    const dev = await device();
    let h = await launch(dev);
    h.ctl.sticky = [{ match: SWEEP_DELETE }];
    equal((await h.flow.deleteTrip(1)).kind, 'partial');
    equal((await h.flow.deleteTrip(1)).kind, 'partial');
    deepEqual(await h.flow.deleteTrip(9), { kind: 'trip_missing' });
    h.ctl.sticky = [];
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    h = await launch(dev);
    await h.flow.resume();
    deepEqual(await h.flow.deleteTrip(1), { kind: 'trip_missing' });
  });

  test('続きの結果と、片付けた前の旅行に id が付く', async () => {
    const dev = await device();
    let h = await launch(dev);
    h.ctl.fault = { match: COMMIT, mode: 'crash-after' };
    await run(h.ctl, h.flow.deleteTrip(1));
    h = await launch(dev);
    const front = await h.flow.resumeFront();
    deepEqual([front.kind, front.tripId], ['front_done', 1]);
    const next = await h.flow.deleteTrip(2);
    deepEqual([next.kind, next.settled?.tripId], ['done', 1]);
  });
});

describe('Pro+ の読み込み中', () => {
  test('走っている読み込みは待ってから判定する', async () => {
    const dev = await device();
    const h = await launch(dev);
    const loading = h.engine.load();
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    await loading;
  });

  const stubbed = async (view) => {
    const dev = await device();
    const h = await launch(dev);
    const state = globalThis.__fake.proPlusState;
    globalThis.__fake.proPlusState = () => ({ ...state(), load: async () => {}, ...view });
    return h;
  };

  test('読み込みが始まらない状態（idle）は待たない', async () => {
    const h = await stubbed({ status: 'idle', loadStatus: { status: 'loading' } });
    const started = Date.now();
    deepEqual(await h.flow.deleteTrip(1), { kind: 'not_ready' });
    ok(Date.now() - started < 3_000);
  });

  test('終わらない読み込みは上限で not_ready', async () => {
    const h = await stubbed({ status: 'loading', loadStatus: { status: 'loading' }, load: () => new Promise(() => {}) });
    deepEqual(await shortened(F.TRIP_DELETE_LOAD_WAIT_MS, () => h.flow.deleteTrip(1)), { kind: 'not_ready' });
  });
});

describe('使用中の付け替え（取引の外で確かめる）', () => {
  test('付け替えの途中に利用者が切り替えた：利用者の旅行が勝ち、使用中は 1 件', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^UPDATE trips SET is_active = 1/, (raw) => {
          raw.exec('UPDATE trips SET is_active = 0');
          raw.exec('UPDATE trips SET is_active = 1 WHERE id = 4');
          useTripStore.getState().setActiveTrip({ ...row(dev, 4) });
          useSettingsStore.getState().setSelectedCurrency('GBP');
        }),
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId(), useSettingsStore.getState().selectedCurrency], [[4], 4, 'GBP']);
  });

  test('付け替えが巻き戻された：読み直してもう一度', async () => {
    const dev = await device();
    let undo = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT \* FROM trips WHERE id/, () => { undo = true; }),
      },
    });
    const call = h.ctl.call.bind(h.ctl);
    let undone = false;
    h.ctl.call = async (op, effect) => {
      const value = await call(op, effect);
      if (undo && !undone) {
        undone = true;
        dev.raw.exec('UPDATE trips SET is_active = 0');
      }
      return value;
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[2], 2]);
  });

  test('何度直しても 1 件にならなければ active を残す', async () => {
    const dev = await device();
    const h = await launch(dev, undefined, {
      hooks: { before: (sql, raw) => { if (/^SELECT \* FROM trips WHERE archived_at IS NULL/.test(sql)) raw.exec('UPDATE trips SET is_active = 0'); } },
    });
    const result = await h.flow.deleteTrip(1);
    deepEqual([result.kind, result.remaining], ['partial', ['active']]);
  });

  test('済みの印の掃き：使用中が 2 件になっていたら、新しい方に直す', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    let h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    dev.raw.exec("UPDATE trips SET is_active = 1, updated_at = '9999-01-01 00:00:00' WHERE id = 4");
    equal(actives(dev).length, 2);
    h = await launch(dev);
    useTripStore.getState().setActiveTrip(null);
    equal((await h.flow.resume()).kind, 'swept');
    deepEqual([actives(dev), storeId()], [[4], 4]);
  });

  test('使用中が 1 件で store が別の生きた旅行なら触らない（切り替えは DB が先）', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: { before: onSql(SWEEP_BARE, (raw) => { raw.exec('UPDATE trips SET is_active = 1 WHERE id = 4'); useTripStore.getState().setActiveTrip({ ...row(dev, 2) }); }) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[4], 2]);
  });

  test('付け替えの途中に選んだ旅行が終了された：次の旅行を選び、store もそれにする', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      // 付ける 1 文の直前に終了される（終了した旅行には付かない）
      hooks: { before: onSql(/^UPDATE trips SET is_active = 1/, (raw) => raw.exec("UPDATE trips SET archived_at = 'x', is_active = 0 WHERE id = 2")) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId(), useSettingsStore.getState().selectedCurrency], [[4], 4, 'THB']);
  });

  test('使用中が 2 件なら、古くても store が出している旅行が勝つ', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(SWEEP_BARE, (raw) => {
          raw.exec("UPDATE trips SET is_active = 1, updated_at = '9999-01-01 00:00:00' WHERE id = 4");
          raw.exec('UPDATE trips SET is_active = 1 WHERE id = 2');
          useTripStore.getState().setActiveTrip({ ...row(dev, 2) });
        }),
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[2], 2]);
    // 利用者の旅行を一度で選ぶ（いったん別の旅行にしない）
    equal(h.ctl.log.filter((op) => op.startsWith('db:UPDATE trips SET is_active')).length, 1);
  });

  test('こちらの付け替えが利用者の選択を上書きしたら、利用者の旅行に直す', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: { before: onSql(/^SELECT \* FROM trips WHERE id/, () => useTripStore.getState().setActiveTrip({ ...row(dev, 4) })) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[4], 4]);
  });

  test('旅行の一覧を、ほかの処理の取引の中で読んだ → その一覧は使わず、読み直す', async () => {
    const dev = await device();
    let open = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT \* FROM trips WHERE archived_at IS NULL/, (raw) => {
          raw.exec('BEGIN');
          raw.exec('UPDATE trips SET is_active = 1 WHERE id = 2');
          open = true;
        }),
        inTransaction: (raw) => {
          if (!open) return undefined;
          open = false;
          raw.exec('ROLLBACK');
          return true;
        },
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(actives(dev), [2]);
  });

  test('使用中が 0 件なら、store が出している旅行を選ぶ', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-09-15');
    const h = await launch(dev, undefined, { hooks: { before: onSql(SWEEP_BARE, () => useTripStore.getState().setActiveTrip({ ...row(dev, 2) })) } });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(actives(dev), [2]);
  });

  test('使用中が別に在って store が X なら、store をその旅行へ', async () => {
    const dev = await device({ active: 2 });
    const h = await launch(dev);
    useTripStore.getState().setActiveTrip({ ...row(dev, 1) });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([storeId(), useSettingsStore.getState().selectedCurrency], [2, 'EUR']);
  });

  test('旅行が 0 件で store が別の物なら触らない', async () => {
    const dev = await device({ only: [1, 3] });
    const h = await launch(dev, undefined, { hooks: { before: onSql(SWEEP_BARE, () => useTripStore.getState().setActiveTrip({ ...row(dev, 3) })) } });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(storeId(), 3);
  });

  test('旅行が 0 件で store が null の再試行は、選んだ通貨を戻さない', async () => {
    const dev = await device({ only: [1] });
    const h = await launch(dev);
    h.ctl.sticky = [A1];
    equal((await h.flow.deleteTrip(1)).kind, 'partial');
    useSettingsStore.getState().setSelectedCurrency('THB');
    h.ctl.sticky = [];
    equal((await h.flow.resume()).kind, 'done');
    equal(useSettingsStore.getState().selectedCurrency, 'THB');
  });

  test('一覧に X が戻っていたら、付け替えない', async () => {
    const dev = await device();
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT \* FROM trips WHERE archived_at IS NULL/, (raw) => {
          raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (1, 'back', '', '')");
          useTripStore.getState().setActiveTrip({ ...row(dev, 1) });
        }),
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'unsettled');
    equal(row(dev, 1).is_active, 0);
  });

  test('手順 8：store が X へ戻っていたら付け替え直す', async () => {
    const dev = await device();
    const h = await launch(dev);
    const call = h.ctl.call.bind(h.ctl);
    let back = false;
    h.ctl.call = (op, effect) => {
      if (!back && op === `kv.get:${LKEY}`) {
        back = true;
        useTripStore.getState().setActiveTrip({ id: 1, base_currency: 'USD' });
      }
      return call(op, effect);
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(storeId(), 2);
  });
});

describe('ほかの守り', () => {
  test('写真の手順の前に旅行の行が戻っていたら、写真に触らない', async () => {
    const dev = await device();
    const purged = () => proPlusRows(dev, 1).length === 0;
    const h = await launch(dev, undefined, {
      hooks: { before: onSql(/^SELECT is_active FROM trips/, (raw) => raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (1, 'back', '', '')"), purged) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'unsettled');
    equal(dev.files.has(photo('a1')), true);
  });

  test('写真の一覧は、読む前にも取引の外を確かめる', async () => {
    const dev = await device();
    const h = await launch(dev);
    const call = h.ctl.call.bind(h.ctl);
    const purged = () => proPlusRows(dev, 1).length === 0;
    let armed = false;
    let state = 'idle';
    const rollback = () => { dev.raw.exec('ROLLBACK'); state = 'done'; };
    h.ctl.call = async (op, effect) => {
      // 写真の手順の `gone` の後の確かめが終わった所で、未確定の書き換えを始める
      if (state === 'open' && op === 'db:isInTransaction') {
        const value = await call(op, effect);
        rollback();
        return value;
      }
      const value = await call(op, effect);
      if (state === 'idle' && op.startsWith('db:SELECT is_active') && purged()) armed = true;
      else if (state === 'idle' && armed && op === 'db:isInTransaction') {
        dev.raw.exec('BEGIN');
        dev.raw.exec('UPDATE conversion_history SET image_uri = NULL WHERE id = 3');
        state = 'open';
      }
      if (state === 'open' && op.startsWith('db:SELECT DISTINCT image_uri')) rollback();
      return value;
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(state, 'done');
    equal(dev.files.has(photo('shared')), true);
  });

  test('写真の一覧が短い取引と 1 回重なっただけなら、読み直して消す', async () => {
    const dev = await device();
    let on = false;
    let used = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT DISTINCT image_uri FROM conversion_history WHERE image_uri/, () => { on = true; }),
        inTransaction: () => {
          if (!on || used) return undefined;
          used = true;
          return true;
        },
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
  });

  test('キャッシュの掃除が返らなくても、上限で先へ進む', async () => {
    const dev = await device();
    const h = await launch(dev);
    globalThis.__fake.fs.clearDisk = () => new Promise(() => {});
    equal((await shortened(F.TRIP_DELETE_TEMP_FILES_MS, () => h.flow.deleteTrip(1))).kind, 'done');
  });
});

describe('通知の合図（W-16b）', () => {
  test('旅行の行を消した後に1回。Pro+ の手順で止まっても出る。聞き手が投げても削除は止まらない。行を消せなければ出さない', async () => {
    const Signal = await import('../proplus/notification-signal.ts');
    const dev = await device();
    await launch(dev);
    const { tripDeleteFor } = await import(`./trip-delete.native.ts?launch=${nextLaunch()}`);
    globalThis.__fake.proPlusState = () => ({
      loadStatus: { status: 'ok' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false,
      load: async () => {},
      purgeTrip: async () => ({ status: 'stopped', reason: 'history_unreadable' }),
    });
    const ctl = makeController();
    const flow = tripDeleteFor(wrapDb(dev.raw, ctl, {}));
    const seen = [];
    const offThrow = Signal.onNotificationSyncRequest(() => {
      throw new Error('listener');
    });
    const off = Signal.onNotificationSyncRequest(() => seen.push(rows(dev, 'trips').some((t) => t.id === 2)));
    try {
      // 先に、行の DELETE が失敗する時（合図を出さない）
      ctl.sticky = [{ match: COMMIT }];
      const failed = await flow.deleteTrip(2);
      ok(ctl.log.some((op) => COMMIT.test(op)), '行の削除の文まで行っている');
      ok(failed.kind !== 'done' && rows(dev, 'trips').some((t) => t.id === 2), failed.kind);
      deepEqual(seen, []);
      ctl.sticky = [];
      deepEqual((await flow.deleteTrip(2)).remaining, ['proplus']);
      deepEqual(seen, [false]);
    } finally {
      offThrow();
      off();
    }
  });
});

// ─── Pro+ の結果の扱い ─────────────────────────────────────────────────────────

describe('Pro+ の結果', () => {
  async function withPurge(results) {
    const dev = await device();
    const calls = { load: 0, purge: 0 };
    const state = { loadStatus: { status: 'ok' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false };
    await launch(dev);
    const { tripDeleteFor } = await import(`./trip-delete.native.ts?launch=${nextLaunch()}`);
    const purgeTrip = async (id, read) => {
      deepEqual((await read(id)).records.map((r) => [r.id, r.trip_id]), [[3, 2], [4, 2], [6, 3], [8, null], [9, null]]);
      return results[Math.min(calls.purge++, results.length - 1)];
    };
    globalThis.__fake.proPlusState = () => ({ ...state, load: async () => void (calls.load += 1), purgeTrip });
    const flow = tripDeleteFor(wrapDb(dev.raw, makeController(), {}));
    return { dev, calls, result: await flow.deleteTrip(1) };
  }

  test('stale_memory は load してからもう 1 回だけ', async () => {
    const stale = { status: 'stopped', reason: 'stale_memory' };
    const once = await withPurge([stale, { status: 'done' }]);
    equal(once.result.kind, 'done');
    deepEqual(once.calls, { load: 3, purge: 2 });
    const twice = await withPurge([stale]);
    equal(twice.result.kind, 'partial');
    equal(twice.calls.purge, 2);
  });

  test('ほかの理由の stopped と copies は残す・通知と添付の残りは done で知らせる', async () => {
    for (const reason of ['not_ready', 'save_failed', 'history_unreadable']) {
      const r = await withPurge([{ status: 'stopped', reason }]);
      deepEqual(r.result.remaining, ['proplus'], reason);
      equal(r.calls.purge, 1);
    }
    deepEqual((await withPurge([{ status: 'left', left: ['copies'] }])).result.remaining, ['proplus']);
    const left = await withPurge([{ status: 'left', left: ['notifications', 'attachments'] }]);
    equal(left.result.kind, 'done');
    deepEqual(left.result.left, ['notifications', 'attachments']);
  });

  test('proPlusTripState（§5 の表）', () => {
    const v = (o) => F.proPlusTripState({ loadStatus: { status: 'ok' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false, ...o });
    equal(v({}), 'ready');
    equal(v({ loadStatus: { status: 'empty' } }), 'ready');
    equal(v({ loadStatus: { status: 'loading' } }), 'not_ready');
    equal(v({ loadStatus: { status: 'blocked', reason: 'read_error' }, blockedReason: 'read_error' }), 'not_ready');
    equal(v({ blockedReason: 'invalid' }), 'proplus_invalid');
    equal(v({ blockedReason: 'newer_version' }), 'newer_version');
    equal(v({ deleteIncomplete: true }), 'not_ready');
    equal(v({ saveUnknown: true }), 'not_ready');
  });
});

// ─── Web の実体 ────────────────────────────────────────────────────────────────

describe('Web の実体', () => {
  async function web({ broken } = {}) {
    const items = new Map([
      ['travelrate:trips', J([
        { id: 1, name: 'a', base_currency: 'USD', is_active: 1, archived_at: null },
        { id: 2, name: 'b', currency: 'EUR', is_active: 0, archived_at: null },
      ])],
      ['travelrate:history', broken ?? J([{ id: 1, trip_id: 1 }, { id: 2, trip_id: 2 }, { id: 3, trip_id: null }])],
    ]);
    const dev = await device({ pro: null });
    await launch(dev);
    globalThis.localStorage = {
      getItem: (k) => items.get(k) ?? null,
      setItem: (k, v) => void items.set(k, v),
      removeItem: (k) => void items.delete(k),
    };
    const { tripDeleteFor } = await import(`./trip-delete.ts?launch=${nextLaunch()}`);
    useTripStore.getState().setActiveTrip({ id: 1, base_currency: 'USD' });
    const flow = tripDeleteFor(null);
    return { flow, items };
  }

  test('旅行の 1 件と記録だけを消し、次の旅行へ付け替える。印は travelrate: の下', async () => {
    const { flow, items } = await web();
    equal((await flow.deleteTrip(1)).kind, 'done');
    deepEqual(JSON.parse(items.get('travelrate:trips')).map((t) => [t.id, t.is_active]), [[2, 1]]);
    deepEqual(JSON.parse(items.get('travelrate:history')).map((r) => r.id), [2, 3]);
    equal(JSON.parse(items.get(`travelrate:${PKEY}`)).done, true);
    equal(useSettingsStore.getState().selectedCurrency, 'EUR');
  });

  test('壊れた記録の入れ物には書かない → partial', async () => {
    const { flow, items } = await web({ broken: '{' });
    const result = await flow.deleteTrip(1);
    equal(result.kind, 'partial');
    equal(items.get('travelrate:history'), '{');
  });
});
