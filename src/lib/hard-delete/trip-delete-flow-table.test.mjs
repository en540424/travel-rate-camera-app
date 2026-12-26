/**
 * PX-07 の落ちる位置の表（§3-5）
 * 共通の準備は `trip-delete-flow-harness.test.mjs`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  F, useTripStore, LAYOUT, PKEY, LKEY, AT, J, realSetTimeout, photo, device, launch, run, recover, rows, snapshot, proPlusRows, RKEY, checkFinal, checkTruth, INSERT_MARKER_WRITE, COMMIT, SWEEP_DELETE,
} from './trip-delete-flow-harness.test.mjs';

describe('落ちる位置の表（§3-5）', () => {
  const cases = [
    ['A1 印を書く前', { match: INSERT_MARKER_WRITE, mode: 'crash-before' }, 'kept'],
    ['A2 印の後・コミットの前', { match: COMMIT, mode: 'crash-before' }, 'kept'],
    ['B1 コミットの直後', { match: COMMIT, mode: 'crash-after' }, 'deleted'],
    ['B2 掃きの途中（写真の名前を書いた後）', { match: SWEEP_DELETE, mode: 'crash-before' }, 'deleted'],
    ['B3 掃きの後・付け替えの前', { match: /^db:UPDATE trips SET is_active = 1/, mode: 'crash-before' }, 'deleted'],
    ['B5 Pro+ の保存の後', { match: new RegExp(`^io\\.remove:${LAYOUT.v2.bak}`), mode: 'crash-before' }, 'deleted'],
    ['B6 添付を消す途中', { match: /^io\.remove:.*t1-a\.pdf/, mode: 'crash-before' }, 'deleted'],
    ['B7 写真の途中', { match: /^fs\.delete:.*photos/, nth: 2, mode: 'crash-before' }, 'deleted'],
    ['B7 言語の行', { match: new RegExp(`^kv\\.set:${LKEY}`), mode: 'crash-before' }, 'deleted'],
    ['B8 済みを書く前', { match: INSERT_MARKER_WRITE, nth: 3, mode: 'crash-before' }, 'deleted'],
  ];
  for (const [title, fault, expected] of cases) {
    test(title, async () => {
      const dev = await device();
      const before = snapshot(dev);
      const h = await launch(dev);
      h.ctl.fault = { ...fault };
      equal(await run(h.ctl, h.flow.deleteTrip(1)), 'dead', '故障の位置に届いていない');
      await recover(dev);
      equal(checkFinal(dev, before, 1, title), expected);
    });
  }

  test('B4 使用中でない旅行：使用中には触れない', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    h.ctl.fault = { match: SWEEP_DELETE, mode: 'crash-after' };
    equal(await run(h.ctl, h.flow.deleteTrip(2)), 'dead');
    await recover(dev);
    equal(checkFinal(dev, before, 2, 'B4'), 'deleted');
    equal(rows(dev, 'trips').find((t) => t.id === 1).updated_at, AT);
  });

  test('A3 コミットがほかの取引に混ざって戻った → not_started・何も変わらない', async () => {
    const dev = await device();
    const before = snapshot(dev);
    let inside = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: (sql, raw) => {
          if (COMMIT.test(`db:${sql}`)) {
            raw.exec('BEGIN');
            inside = true;
          }
        },
        inTransaction: (raw) => {
          if (!inside) return undefined;
          raw.exec('ROLLBACK');
          inside = false;
          return true;
        },
      },
    });
    const result = await h.flow.deleteTrip(1);
    deepEqual(result, { kind: 'not_started' });
    checkTruth(dev, before, 1, result, 'A3');
    equal(dev.kv.has(PKEY), false);
  });

  for (const committed of [true, false]) {
    test(`A4 コミットの確かめが分からない（実際は${committed ? '消えた' : '残った'}）→ unsettled・次の起動で決まる`, async () => {
      const dev = await device();
      const before = snapshot(dev);
      let broken = false;
      const h = await launch(dev, undefined, {
        hooks: {
          before: (sql) => {
            if (COMMIT.test(`db:${sql}`)) {
              broken = true;
              if (!committed) throw new Error('no commit');
            }
          },
          inTransaction: () => {
            if (broken) throw new Error('unknown');
            return undefined;
          },
        },
      });
      const result = await h.flow.deleteTrip(1);
      deepEqual(result, { kind: 'unsettled' });
      equal(JSON.parse(dev.kv.get(PKEY)).done, false);
      await recover(dev);
      equal(checkFinal(dev, before, 1, 'A4'), committed ? 'deleted' : 'kept');
    });
  }

  test('C1 掃きが失敗し続ける → partial。Pro+ の X の行と場所は残らない', async () => {
    const dev = await device();
    const h = await launch(dev);
    h.ctl.sticky = [{ match: SWEEP_DELETE }];
    const result = await h.flow.deleteTrip(1);
    equal(result.kind, 'partial');
    deepEqual(result.remaining, ['history']);
    deepEqual(proPlusRows(dev, 1), []);
    for (const name of ['a1', 'a2', 'shared']) equal(dev.files.has(photo(name)), true, name);
    equal(useTripStore.getState().activeTrip.id, 2, '掃きが失敗しても付け替える');
  });

  test('C2 コミットの後に新しい版の Pro+ が現れた → partial。Pro+ のファイルに触れない（I-9）', async () => {
    const dev = await device();
    const newer = J({ version: 99 });
    const h = await launch(dev, undefined, {
      hooks: { before: (sql) => { if (COMMIT.test(`db:${sql}`)) dev.files.set(LAYOUT.v2.tmp, { text: newer, mtimeMs: 0 }); } },
    });
    const main = dev.files.get(LAYOUT.v2.main).text;
    const result = await h.flow.deleteTrip(1);
    equal(result.kind, 'partial');
    deepEqual(result.remaining, ['proplus']);
    equal(dev.files.get(LAYOUT.v2.main).text, main);
    equal(dev.files.get(LAYOUT.v2.tmp).text, newer);
    equal(rows(dev, 'conversion_history').some((r) => r.trip_id === 1), false);
  });

  test('C3 掃きも Pro+ も失敗し続ける → partial・何度起動しても印が残る → 直れば片付く', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    h.ctl.sticky = [{ match: SWEEP_DELETE }, { match: /^io\.writeText:/ }];
    deepEqual((await h.flow.deleteTrip(1)).remaining, ['history', 'proplus']);
    for (let i = 0; i < 2; i++) {
      const next = await launch(dev);
      next.ctl.sticky = [{ match: SWEEP_DELETE }, { match: /^io\.writeText:/ }];
      equal((await next.flow.resume()).kind, 'partial');
    }
    await recover(dev);
    checkFinal(dev, before, 1, 'C3');
  });

  test('D2 何も残っていない済みの印：空振りして消す。D3 消せなくても害が無く、次の削除は始められる', async () => {
    const dev = await device();
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    const stuck = await launch(dev);
    stuck.ctl.sticky = [{ match: new RegExp(`^kv\\.(set|remove):${PKEY}`) }];
    equal((await stuck.flow.resume()).kind, 'swept');
    equal(dev.kv.has(PKEY), true);
    const next = await launch(dev);
    equal((await next.flow.deleteTrip(2)).kind, 'done');
  });

  test('前の仕事が返らない：onSlow は waiting（まだ何も変えていない）。返れば削除は始まる', async () => {
    const dev = await device();
    dev.raw.exec('DELETE FROM trips WHERE id = 2');
    dev.kv.set(PKEY, J({ v: 1, tripId: 2, startedAt: AT, wasActive: false, photos: [], done: false }));
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: async (sql) => {
          if (!held && SWEEP_DELETE.test(`db:${sql}`)) {
            held = true;
            await gate;
          }
        },
      },
    });
    const resume = h.flow.resume();
    while (!held) await new Promise((resolve) => realSetTimeout(resolve, 1));
    const fire = [];
    const patched = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms) => (ms === F.TRIP_DELETE_SLOW_MS ? fire.push(fn) : patched(fn, ms));
    const slow = [];
    const job = h.flow.deleteTrip(1, { onSlow: (s) => slow.push(s) });
    equal(fire.length, 1, '列で待つ前に時計を掛ける');
    fire[0]();
    deepEqual(slow, ['waiting']);
    ok(rows(dev, 'trips').some((t) => t.id === 1));
    release();
    await resume;
    equal((await job).kind, 'done');
    globalThis.setTimeout = patched;
  });

  test('大きいデータ（記録 3 万件・写真 3 千枚。U-5）：done', async (t) => {
    const dev = await device();
    const insert = dev.raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (?, 'USD', 1, 1, 1, 1, ?)");
    dev.raw.exec('BEGIN');
    for (let i = 0; i < 30_000; i++) {
      const image = i < 3_000 ? photo(`big-${i}`) : null;
      insert.run(100 + i, image);
      if (image) dev.files.set(image, { text: 'x', mtimeMs: 0 });
    }
    dev.raw.exec('COMMIT');
    const h = await launch(dev);
    let longest = 0;
    const set = dev.kv.set.bind(dev.kv);
    dev.kv.set = (key, value) => {
      if (key === PKEY) longest = Math.max(longest, value.length);
      return set(key, value);
    };
    const started = performance.now();
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    t.diagnostic(`時間 ${Math.round(performance.now() - started)}ms・印の最長 ${longest} 文字`);
    equal(rows(dev, 'conversion_history').some((r) => r.trip_id === 1), false);
    equal([...dev.files.keys()].some((k) => k.includes('/photos/big-')), false);
  });

  test('DELETE が返らない：onSlow は unsettled・列は空けない。後から返れば続ける。コミットの後は partial', async () => {
    for (const [pattern, expected] of [[COMMIT, 'unsettled'], [/^db:SELECT MAX\(id\)/, 'partial']]) {
      const dev = await device();
      let release;
      const gate = new Promise((resolve) => (release = resolve));
      let held = false;
      const h = await launch(dev, undefined, {
        hooks: {
          before: async (sql) => {
            if (!held && pattern.test(`db:${sql}`)) {
              held = true;
              await gate;
            }
          },
        },
      });
      const fire = [];
      const patched = globalThis.setTimeout;
      globalThis.setTimeout = (fn, ms) => (ms === F.TRIP_DELETE_SLOW_MS ? fire.push(fn) : patched(fn, ms));
      const slow = [];
      const job = h.flow.deleteTrip(1, { onSlow: (s) => slow.push(s) });
      while (!held) await new Promise((resolve) => realSetTimeout(resolve, 1));
      fire.at(-1)();
      deepEqual(slow, [expected]);
      let resumed = false;
      const resume = h.flow.resume().then(() => (resumed = true));
      await new Promise((resolve) => realSetTimeout(resolve, 5));
      equal(resumed, false, '列を空けない');
      equal(dev.kv.has(PKEY), true);
      release();
      equal((await job).kind, 'done');
      await resume;
      globalThis.setTimeout = patched;
    }
  });
});

test('言語と行く国の入れ物が壊れた JSON・10 万字超でも、旅行の完全な削除は終わり、そのキーが端末に残らない', async () => {
  for (const broken of ['{"1":"en"', `{"1":"en","9":"${'x'.repeat(100_000)}"}`]) {
    const dev = await device();
    dev.kv.set(LKEY, broken);
    dev.kv.set(RKEY, broken);
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done', broken.slice(0, 20));
    deepEqual([dev.kv.has(LKEY), dev.kv.has(RKEY)], [false, false]);
  }
});

test('言語と行く国の入れ物が、良い読みの後に壊れても、旅行の完全な削除はほかの旅行の行を残す', async () => {
  const dev = await device();
  const h = await launch(dev);
  await h.language.load();
  await globalThis.__fake.regions.load();
  dev.kv.set(LKEY, '{broken');
  dev.kv.set(RKEY, '{broken');
  equal((await h.flow.deleteTrip(1)).kind, 'done');
  deepEqual([JSON.parse(dev.kv.get(LKEY)), JSON.parse(dev.kv.get(RKEY))], [{ 2: 'fr', 3: 'ko' }, { 2: ['FR'], 3: ['KR'] }]);
});

test('壊れた入れ物の書き戻しの前後で落ちても、次の起動の後に、消した旅行の言語と国は残らない', async () => {
  for (const key of [LKEY, RKEY]) {
    for (const mode of ['crash-before', 'crash-after']) {
      const dev = await device();
      const h = await launch(dev);
      await h.language.load();
      await globalThis.__fake.regions.load();
      dev.kv.set(LKEY, '{broken');
      dev.kv.set(RKEY, '{broken');
      h.ctl.fault = { match: new RegExp(`^kv\\.set:${key}`), mode };
      equal(await run(h.ctl, h.flow.deleteTrip(1)), 'dead', `${key} ${mode}`);
      await recover(dev);
      for (const k of [LKEY, RKEY]) equal(dev.kv.has(k) ? JSON.parse(dev.kv.get(k))[1] : undefined, undefined, `${key} ${mode} ${k}`);
    }
  }
});
