/**
 * H-X18（2026-12-05 Human 決定）：記録を保存した瞬間の「現地の日時」を復元する2列（`created_utc_offset_min`・`created_time_zone`）の、**書く側**の試験。
 * 設計書 `hx18-design` §3・§6-3。純粋な部分（`history-local-time-core.ts`・`lib/device-time-zone.ts`）と、本物の `insertHistory`・`saveHistoryEntry` を
 * node:sqlite の本物の DB で実行する（試験の中に保存の流れの写しを置かない）。
 *
 *  S-1  `captureSaveTime`：`created_at`・時差・名前が**同じ1つの `Date`** から作られる。時差の符号（東京 +540・ホノルル −600・UTC 0・ネパール +345）・範囲（−720〜+840）・整数
 *  S-2  名前（札）の形の検査：`'UTC'` を補わない・読めない／例外は null・時差とは別々に null になる
 *  S-3  保存の行：v8 の INSERT の13列の並び・保存型（`typeof` が integer／text）・`created_at`＝`purchased_at`（購入）・時差が `created_at` の瞬間の値
 *  S-4  夏時間の切り替えの瞬間：2つの `Date` を作る実装だと、`created_at` と時差の組が食い違う（保存の流れの INSERT が `now` を使わない）
 *  S-5  書かない場合：出所なし・版 7・4列だけの DB・列の確認の失敗 → 10列の今までの INSERT・時差は NULL
 *  S-6  書く側の範囲の検査：`getTimezoneOffset()` が範囲外・NaN・小数・無限大 → NULL（行は保存される）
 *  S-7  静的：INSERT は1か所・`created_at` は明示・`UPDATE`・`DELETE` は2列に触れない・Web の `addEntry` も同じ形・`src/ledger` 等の禁止の import が無い
 *  S-8  保存済みの記録を書き換える本物の関数（購入の切り替え・金額・メモ・カテゴリー・写真・記録日）は、時差・名前・`created_at`・出所の4列を変えない（端末の時刻帯が変わった後でも・NULL の行は NULL のまま）
 *
 * 確かめない範囲：実機（Hermes の `Intl`・端末の時刻帯の設定）。名前が実機で何になるかは【未確認】（時差の復元には影響しない）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const H = await import('./history.ts');
const FLOW = await import('./history-save-flow.ts');
const LT = await import('./history-local-time-core.ts');
const ZONE = await import('../../lib/device-time-zone.ts');
const DC = await import('../../utils/history-date-core.ts');
const { canSaveEntry } = await import('../../config/limits.ts');

const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

/** 端末の時刻帯を一時的に替える（`process.env.TZ` は実行中に替えられる。node:test はファイルごとに別プロセス）。終わったら元に戻す */
async function withTz(zone, fn) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/** `Date` の差し替え：引数なしの `new Date()` が返す瞬間を順に決め、`getTimezoneOffset` を瞬間の関数にする（夏時間の切り替えを再現） */
async function withFakeClock({ instants, offsetOf }, fn) {
  const RealDate = globalThis.Date;
  let calls = 0;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        const at = instants[Math.min(calls, instants.length - 1)];
        calls += 1;
        super(at);
      } else {
        super(...args);
      }
    }
    getTimezoneOffset() {
      return offsetOf(this.getTime());
    }
    static now() {
      return new RealDate(instants[Math.min(calls, instants.length - 1)]).getTime();
    }
  }
  globalThis.Date = FakeDate;
  try {
    return await fn(() => calls);
  } finally {
    globalThis.Date = RealDate;
  }
}

/** `Date` の差し替え（動く時計）：引数なしの `new Date()` は `clock.ms` の瞬間（テストが途中で進める）。`getTimezoneOffset` は瞬間の関数（夏時間の切り替えを再現） */
async function withMovingClock({ clock, offsetOf }, fn) {
  const RealDate = globalThis.Date;
  class MovingDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(clock.ms);
      else super(...args);
    }
    getTimezoneOffset() {
      return offsetOf(this.getTime());
    }
    static now() {
      return clock.ms;
    }
  }
  globalThis.Date = MovingDate;
  try {
    return await fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

/** `Intl` が返す時刻帯の名前を一時的に決める */
async function withIntlZone(zone, fn) {
  const real = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function fake() {
    return { resolvedOptions: () => ({ timeZone: zone }) };
  };
  try {
    return await fn();
  } finally {
    Intl.DateTimeFormat = real;
  }
}

async function newDb() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  const tripId = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  return { db, tripId };
}
const lastRow = (db) => db.getFirstAsync('SELECT *, typeof(created_utc_offset_min) AS t_off, typeof(created_time_zone) AS t_zone FROM conversion_history ORDER BY id DESC LIMIT 1');
const entry = (tripId) => ({ currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: tripId });

/* ───────────── S-1 captureSaveTime ───────────── */

test('S-1 captureSaveTime：時差の符号と値（東京 +540・ホノルル −600・UTC 0・ネパール +345・ニューヨークの夏冬）。`created_at` は同じ瞬間の UTC', async () => {
  const cases = [
    ['Asia/Tokyo', '2026-12-05T15:00:00Z', '2026-12-05 15:00:00', 540],
    ['Pacific/Honolulu', '2026-12-05T15:00:00Z', '2026-12-05 15:00:00', -600],
    ['UTC', '2026-12-05T15:00:00Z', '2026-12-05 15:00:00', 0],
    ['Asia/Kathmandu', '2026-12-05T15:00:00Z', '2026-12-05 15:00:00', 345],
    ['America/New_York', '2026-12-05T15:00:00Z', '2026-12-05 15:00:00', -300],
    ['America/New_York', '2026-07-05T15:00:00Z', '2026-07-05 15:00:00', -240],
    ['Pacific/Kiritimati', '2026-12-05T15:00:00Z', '2026-12-05 15:00:00', 840],
    ['Etc/GMT+12', '2026-12-05T15:00:00Z', '2026-12-05 15:00:00', -720],
  ];
  for (const [zone, iso, createdAt, offset] of cases) {
    await withTz(zone, () => {
      const saved = LT.captureSaveTime(new Date(iso), () => zone);
      equal(saved.createdAt, createdAt, `${zone} created_at`);
      equal(saved.utcOffsetMin, offset, `${zone} offset`);
      equal(saved.timeZone, zone, `${zone} name`);
      // 復元：created_at（UTC）＋時差＝その場所の日時（保存した場所の壁時計）
      const local = DC.savedLocalDateTimeText({ created_at: saved.createdAt, created_utc_offset_min: saved.utcOffsetMin });
      const wall = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso));
      equal(local, wall, `${zone}: 復元した現地の日時が、その場所の壁時計と同じ`);
    });
  }
});

test('S-1 captureSaveTime：UTC の `-0` は 0 になる・範囲の境目（−720・+840 は通り、−721・+841 は NULL）', () => {
  const at = (tzOffset) => ({ toISOString: () => '2026-12-05T15:00:00.000Z', getTimezoneOffset: () => tzOffset });
  const off = (tzOffset) => LT.captureSaveTime(at(tzOffset), () => 'UTC').utcOffsetMin;
  ok(Object.is(off(0), 0), '0 は +0（-0 を書かない）');
  ok(Object.is(off(-0), 0));
  equal(off(-840), 840);
  equal(off(720), -720);
  equal(off(-841), null);
  equal(off(721), null);
  equal(off(-900), null);
  equal(off(1000), null);
  equal(off(0.5), null);
  equal(off(-1.5), null);
  equal(off(NaN), null);
  equal(off(Infinity), null);
  equal(off(-Infinity), null);
  equal(off(undefined), null);
  // 範囲の検査は書く側と読む側で同じ1つの関数
  equal(LT.isValidUtcOffsetMin, DC.isValidUtcOffsetMin);
  equal(LT.UTC_OFFSET_MIN_LOWER, -720);
  equal(LT.UTC_OFFSET_MIN_UPPER, 840);
});

test('S-1 captureSaveTime：`created_at`・時差・名前は引数の1つの `Date` だけから作る（`new Date()` を作らない）', () => {
  const RealDate = globalThis.Date;
  let constructed = 0;
  class Counting extends RealDate {
    constructor(...args) {
      if (args.length === 0) constructed += 1;
      super(...args);
    }
  }
  globalThis.Date = Counting;
  try {
    const at = new RealDate('2026-12-05T15:00:00Z');
    const before = constructed;
    LT.captureSaveTime(at, () => 'Asia/Tokyo');
    equal(constructed, before, 'captureSaveTime の中で引数なしの new Date() を作らない');
  } finally {
    globalThis.Date = RealDate;
  }
});

/* ───────────── S-2 名前（札） ───────────── */

test('S-2 名前の形：IANA の名前は通す。読めない・空・長すぎる・形の違う・文字でない値は null。`UTC` を補わない', () => {
  for (const ok_ of ['Asia/Tokyo', 'America/Argentina/Buenos_Aires', 'Etc/GMT+9', 'Etc/GMT-14', 'UTC', 'GMT', 'America/Port-au-Prince', 'Asia/Ho_Chi_Minh']) {
    equal(LT.normalizeTimeZoneName(ok_), ok_, ok_);
  }
  const long = `A${'b'.repeat(64)}`;
  for (const bad of ['', ' ', 'Asia Tokyo', 'Asia/Tokyo ', '/Asia', 'Asia//Tokyo', 'a/b/c/d', '1Asia/Tokyo', 'Asia/東京', '日本', long, null, undefined, 540, {}, [], true]) {
    equal(LT.normalizeTimeZoneName(bad), null, JSON.stringify(bad));
  }
  equal(LT.normalizeTimeZoneName(`A${'b'.repeat(63)}`)?.length, 64, '64 文字は通す');
  equal(LT.normalizeTimeZoneName(long), null, '65 文字は通さない');
});

test('S-2 名前を読めない時：例外・undefined・空は名前だけ null（時差は残る）。`readDeviceTimeZoneName` は読めない時に null（`UTC` を補わない）', async () => {
  for (const reader of [() => { throw new Error('boom'); }, () => undefined, () => '', () => null, () => 42]) {
    const saved = LT.captureSaveTime(new Date('2026-12-05T15:00:00Z'), reader);
    equal(saved.timeZone, null);
    equal(typeof saved.utcOffsetMin, 'number', '名前が読めなくても時差は残る');
  }
  const real = Intl.DateTimeFormat;
  try {
    Intl.DateTimeFormat = function broken() { throw new Error('no Intl'); };
    equal(ZONE.readDeviceTimeZoneName(), null);
    Intl.DateTimeFormat = function undef() { return { resolvedOptions: () => ({}) }; };
    equal(ZONE.readDeviceTimeZoneName(), null);
    Intl.DateTimeFormat = function empty() { return { resolvedOptions: () => ({ timeZone: '' }) }; };
    equal(ZONE.readDeviceTimeZoneName(), null);
    Intl.DateTimeFormat = function ok2() { return { resolvedOptions: () => ({ timeZone: 'Asia/Tokyo' }) }; };
    equal(ZONE.readDeviceTimeZoneName(), 'Asia/Tokyo');
  } finally {
    Intl.DateTimeFormat = real;
  }
  // 実機の Intl（この環境）：文字列か null のどちらか（形は normalize が検査する）
  const here = ZONE.readDeviceTimeZoneName();
  ok(here === null || typeof here === 'string');
});

/* ───────────── S-3 保存の行（本物の insertHistory） ───────────── */

test('S-3 v8 の保存：行の2列は integer・text。`created_at`・`purchased_at`・時差・名前が同じ瞬間（東京・ホノルル）', async () => {
  for (const [zone, offset] of [['Asia/Tokyo', 540], ['Pacific/Honolulu', -600], ['Asia/Kathmandu', 345], ['UTC', 0]]) {
    await withTz(zone, async () => {
      await withIntlZone(zone, async () => {
        const { db, tripId } = await newDb();
        await H.insertHistory(db, entry(tripId), 'メモ', undefined, true, 'food', MANUAL);
        const row = await lastRow(db);
        equal(row.created_utc_offset_min, offset, zone);
        equal(row.t_off, 'integer', `${zone}: 時差は INTEGER で保存される`);
        equal(row.created_time_zone, zone);
        equal(row.t_zone, 'text');
        equal(row.purchased_at, row.created_at, '購入した記録は purchased_at と created_at が同じ瞬間');
        equal(row.rate_source, 'manual');
        // 時差は「その行の created_at の瞬間」のその端末の時差と同じ
        const at = new Date(DC.parseStoredUtc(row.created_at));
        equal(row.created_utc_offset_min, 0 - at.getTimezoneOffset()); // 0 - x は UTC の -0 を +0 にする
      });
    });
  }
});

test('S-3 v8 の保存：候補（購入していない）は purchased_at が NULL・時差と名前は入る。他の列（金額・出所・メモ）は今までの通り', async () => {
  await withTz('Asia/Tokyo', async () => {
    await withIntlZone('Asia/Tokyo', async () => {
      const { db, tripId } = await newDb();
      await H.insertHistory(db, { currency: 'EUR', foreign_amount: 12.5, jpy_amount: 2000.125, rate_used: 160.01, trip_id: tripId }, undefined, undefined, false, null, MANUAL);
      const row = await lastRow(db);
      deepEqual(
        [row.currency, row.foreign_amount, row.jpy_amount, row.rate_used, row.is_purchased, row.purchased_at, row.memo, row.category],
        ['EUR', 12.5, 2000.125, 160.01, 0, null, null, null],
      );
      equal(row.created_utc_offset_min, 540);
      equal(row.created_time_zone, 'Asia/Tokyo');
      ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.created_at), row.created_at);
    });
  });
});

test('S-3 保存の流れ（saveHistoryEntry）：時差と名前が行に入る。名前が読めなくても保存でき、時差は残る', async () => {
  await withTz('Pacific/Honolulu', async () => {
    for (const [zone, want] of [['Pacific/Honolulu', 'Pacific/Honolulu'], ['not a zone!', null]]) {
      await withIntlZone(zone, async () => {
        const { db, tripId } = await newDb();
        const deps = {
          db,
          canSave: (count) => canSaveEntry(true, count),
          saving: { current: false },
          setActiveTrip: () => {},
          reloadAfterWrite: async () => {},
        };
        const r = await FLOW.saveHistoryEntry(deps, { id: tripId, target_currency: 'JPY' }, {
          currency: 'USD', foreignAmount: 10, jpyAmount: 1500, rateUsed: 150, memo: 'm', imageUri: undefined, isPurchased: true, category: 'food', expectedHome: 'JPY', provenance: MANUAL,
        });
        deepEqual(r, { blocked: false });
        const row = await lastRow(db);
        equal(row.created_utc_offset_min, -600);
        equal(row.created_time_zone, want);
      });
    }
  });
});

/* ───────────── S-4 夏時間の切り替えの瞬間 ───────────── */

test('S-4 夏時間の切り替えの瞬間：`created_at` と時差の組は同じ瞬間（2つの Date を作ると食い違う実装を止める）', async () => {
  // ニューヨーク 2026-03-08 07:00:00Z に標準時（−300）→ 夏時間（−240）。1回目の new Date() は切り替えの 1 ミリ秒前、2回目以降は 1 ミリ秒後
  const SWITCH = Date.UTC(2026, 2, 8, 7, 0, 0);
  const offsetOf = (ms) => (ms < SWITCH ? 300 : 240); // getTimezoneOffset の符号（西は正）
  await withIntlZone('America/New_York', async () => {
    // DB は時計を差し替える前に作る（準備の `new Date()` が瞬間の列〈1回目・2回目〉を食うと、`now` と保存の瞬間が同じ瞬間になり、2つの Date を使う実装を見逃す）
    const { db, tripId } = await newDb();
    await withFakeClock({ instants: [SWITCH - 1, SWITCH + 1], offsetOf }, async (calls) => {
      equal(calls(), 0, '準備で new Date() を呼んでいない');
      await H.insertHistory(db, entry(tripId), undefined, undefined, true, null, MANUAL);
      equal(calls(), 2, 'insertHistory が作る Date は2つ（関数の先頭の now と、保存の瞬間）');
      const row = await lastRow(db);
      // 固定した期待値：保存の瞬間（2つ目の Date＝切り替えの 1 ミリ秒後）の `created_at` と時差。1つ目（切り替えの前）の瞬間から created_at を作ると 06:59:59 になる
      equal(row.created_at, '2026-03-08 07:00:00', `created_at=${row.created_at}`);
      equal(row.created_utc_offset_min, -240, `offset=${row.created_utc_offset_min}`);
      equal(row.purchased_at, '2026-03-08 07:00:00', '購入した記録は purchased_at も同じ瞬間');
      // 行の組は同じ瞬間：created_at の瞬間で時差を引き直しても同じ
      const at = new Date(DC.parseStoredUtc(row.created_at));
      equal(row.created_utc_offset_min, -offsetOf(at.getTime()));
    });
  });
});

test('S-4 夏時間：秋の切り替え（2026-11-01 06:00:00Z・夏時間 −240 → 標準時 −300）の前後でも組が同じ瞬間', async () => {
  const SWITCH = Date.UTC(2026, 10, 1, 6, 0, 0);
  const offsetOf = (ms) => (ms < SWITCH ? 240 : 300);
  for (const [first, second, wantAt, wantOff] of [
    [SWITCH - 1, SWITCH - 1, '2026-11-01 05:59:59', -240],
    [SWITCH + 1, SWITCH + 1, '2026-11-01 06:00:00', -300],
    [SWITCH - 1, SWITCH + 1, '2026-11-01 06:00:00', -300],
    [SWITCH + 1, SWITCH - 1, '2026-11-01 05:59:59', -240],
  ]) {
    // 固定した期待値（`first`・`second` の瞬間そのもの。式を実装と同じにしない）
    const stored = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
    await withFakeClock({ instants: [first, second], offsetOf }, async () => {
      const saved = LT.captureSaveTime(new Date(), () => 'America/New_York'); // 1つの Date（1回目の瞬間）から作る
      equal(saved.createdAt, stored(first), `1つの Date の瞬間：${saved.createdAt}`);
      equal(saved.utcOffsetMin, -offsetOf(first), `同じ瞬間の時差：${saved.utcOffsetMin}`);
      const at = new Date(DC.parseStoredUtc(saved.createdAt));
      equal(saved.utcOffsetMin, -offsetOf(at.getTime()), `組が揃う：${saved.createdAt} / ${saved.utcOffsetMin}`);
    });
    // 本物の insertHistory：保存に使った瞬間（`now` の次の Date＝2 回目以降）で、created_at と時差が**同じ瞬間**から。固定した期待値で比べる
    // （created_at と時差が別の瞬間からなら、2つの Date を使う実装でここが食い違う）
    const { db, tripId } = await newDb(); // 時計を差し替える前に作る（準備の new Date() が瞬間の列を食わない）
    await withFakeClock({ instants: [first, second], offsetOf }, async (calls) => {
      equal(calls(), 0, '準備で new Date() を呼んでいない');
      await H.insertHistory(db, entry(tripId), undefined, undefined, true, null, MANUAL);
      equal(calls(), 2, 'insertHistory が作る Date は2つ（関数の先頭の now と、保存の瞬間）');
      const row = await lastRow(db);
      equal(row.created_at, wantAt, `created_at=${row.created_at}`);
      equal(row.created_utc_offset_min, wantOff, `offset=${row.created_utc_offset_min}`);
      equal(row.purchased_at, wantAt, '購入した記録は purchased_at も同じ瞬間');
      const at = new Date(DC.parseStoredUtc(row.created_at));
      equal(row.created_utc_offset_min, -offsetOf(at.getTime()), `組が揃う：${row.created_at} / ${row.created_utc_offset_min}`);
    });
  }
});

test('S-4 列の確認の await の間に時計が進んでも、created_at と時差は確認の後（INSERT の直前）の瞬間：確認の前に Date を取ると古い瞬間が書かれる', async () => {
  // ニューヨーク 2026-03-08 07:00:00Z に標準時（−300）→ 夏時間（−240）。列の確認（PRAGMA table_info）が終わった時に時計が切り替えの後へ進む
  const SWITCH = Date.UTC(2026, 2, 8, 7, 0, 0);
  const offsetOf = (ms) => (ms < SWITCH ? 300 : 240);
  const clock = { ms: SWITCH - 1000 };
  await withIntlZone('America/New_York', async () => {
    await withMovingClock({ clock, offsetOf }, async () => {
      const { db, tripId } = await newDb();
      clock.ms = SWITCH - 1000; // 準備で時計が動かない（動かさない）が、念のため戻す
      let pragmaCalls = 0;
      // 列の確認を遅らせる db：確認の結果を返す時に時計を 2 秒進める（実機で await が実時間を食う状況）
      const slow = new Proxy(db, {
        get(target, prop) {
          if (prop === 'getAllAsync') {
            return async (sql, ...rest) => {
              const rows = await target.getAllAsync(sql, ...rest);
              if (/PRAGMA table_info\(conversion_history\)/.test(String(sql))) {
                pragmaCalls += 1;
                clock.ms = SWITCH + 1000;
              }
              return rows;
            };
          }
          const v = target[prop];
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
      // v8Columns を渡さない：insertHistory 自身が列を確かめる（await が入る）
      await H.insertHistory(slow, entry(tripId), undefined, undefined, true, null, MANUAL);
      equal(pragmaCalls, 1, '列の確認が1回走った');
      const row = await lastRow(db);
      equal(row.created_at, '2026-03-08 07:00:01', `確認の後の瞬間：${row.created_at}`);
      equal(row.created_utc_offset_min, -240, `確認の後の瞬間の時差：${row.created_utc_offset_min}`);
      equal(row.purchased_at, row.created_at);
    });
  });
});

/* ───────────── S-5 書かない場合（今までの INSERT・時差は NULL） ───────────── */

test('S-5 出所を渡さない保存・版 7 の DB・4列だけの DB・列の確認の失敗：10列の今までの INSERT で、時差と名前は NULL（書かない）', async () => {
  await withTz('Asia/Tokyo', async () => {
    await withIntlZone('Asia/Tokyo', async () => {
      // 出所なし（v8 の DB でも古い呼び出しは 10 列の INSERT）
      {
        const { db, tripId } = await newDb();
        await H.insertHistory(db, entry(tripId), undefined, undefined, true, null);
        const row = await lastRow(db);
        equal(row.created_utc_offset_min, null);
        equal(row.created_time_zone, null);
        equal(row.rate_source, null);
      }
      // 版 7（列そのものが無い）：10 列の INSERT が通る
      {
        const db = openExpoSqliteCompat(':memory:');
        await migrateDatabase(db);
        const tripId = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
        await H.insertHistory(db, entry(tripId), undefined, undefined, true, null, MANUAL);
        const row = await db.getFirstAsync('SELECT * FROM conversion_history ORDER BY id DESC LIMIT 1');
        ok(!('created_utc_offset_min' in row), '版 7 の行に列が無い');
        equal(await H.hasHistoryV8Columns(db), false);
      }
      // 4列だけの DB（出所の4列はあるが時差・名前の2列が無い）：v8 の INSERT は使わない（no such column で落ちない）
      {
        const { db, tripId } = await newDb();
        await db.runAsync('ALTER TABLE conversion_history DROP COLUMN created_utc_offset_min');
        await db.runAsync('ALTER TABLE conversion_history DROP COLUMN created_time_zone');
        equal(await H.hasHistoryV8Columns(db), false, '2列が無ければ v8 の列がそろっていない扱い');
        await H.insertHistory(db, entry(tripId), undefined, undefined, true, null, MANUAL);
        const row = await db.getFirstAsync('SELECT * FROM conversion_history ORDER BY id DESC LIMIT 1');
        ok(!('created_utc_offset_min' in row));
        equal(row.rate_source, null, '4列だけの DB では出所も書かない（今までの INSERT）');
      }
      // 列の確認（PRAGMA）が失敗：保存は成功し、今までの INSERT
      {
        const { db, tripId } = await newDb();
        const orig = db.getAllAsync.bind(db);
        db.getAllAsync = (sql, ...r) => (String(sql).startsWith('PRAGMA table_info(conversion_history)') ? Promise.reject(new Error('pragma failed')) : orig(sql, ...r));
        await H.insertHistory(db, entry(tripId), undefined, undefined, true, null, MANUAL);
        db.getAllAsync = orig;
        const row = await lastRow(db);
        equal(row.created_utc_offset_min, null);
        equal(row.created_time_zone, null);
      }
    });
  });
});

test('S-5 保存済みの行を書き換える関数（購入の切り替え・編集）は、時差・名前に触れない（保存した値のまま）', async () => {
  await withTz('Asia/Tokyo', async () => {
    await withIntlZone('Asia/Tokyo', async () => {
      const { db, tripId } = await newDb();
      await H.insertHistory(db, entry(tripId), 'a', undefined, false, 'food', MANUAL);
      const before = await lastRow(db);
      await withTz('Pacific/Honolulu', async () => {
        await withIntlZone('Pacific/Honolulu', async () => {
          await H.markPurchased(db, before.id, true);
        });
      });
      const after = await lastRow(db);
      equal(after.created_utc_offset_min, 540, '端末の時刻帯が変わっても保存した時差のまま');
      equal(after.created_time_zone, 'Asia/Tokyo');
      equal(after.created_at, before.created_at);
      equal(after.is_purchased, 1);
    });
  });
});

/* ───────────── S-6 書く側の範囲の検査 ───────────── */

test('S-6 時差が範囲外・NaN・小数・無限大の端末でも、行は保存される（時差は NULL・名前は別に決まる）', async () => {
  const RealDate = globalThis.Date;
  for (const bad of [-841, 721, NaN, 1.5, Infinity, -Infinity]) {
    class Odd extends RealDate {
      getTimezoneOffset() {
        return bad;
      }
    }
    await withIntlZone('Asia/Tokyo', async () => {
      globalThis.Date = Odd;
      try {
        const { db, tripId } = await newDb();
        await H.insertHistory(db, entry(tripId), undefined, undefined, true, null, MANUAL);
        const row = await lastRow(db);
        equal(row.created_utc_offset_min, null, `getTimezoneOffset=${bad}`);
        equal(row.t_off, 'null');
        equal(row.created_time_zone, 'Asia/Tokyo', '名前は時差とは別に書く');
        equal(row.rate_source, 'manual', '保存そのものは成功している');
      } finally {
        globalThis.Date = RealDate;
      }
    });
  }
});

test('S-6 時差の境目（−720・+840）は書かれる。読む側も同じ範囲（−720・+840 は復元に使い、−721・+841 は使わない）', async () => {
  const RealDate = globalThis.Date;
  for (const [tzOffset, want] of [[720, -720], [-840, 840], [-345, 345], [0, 0]]) {
    class Fixed extends RealDate {
      getTimezoneOffset() {
        return tzOffset;
      }
    }
    globalThis.Date = Fixed;
    try {
      const { db, tripId } = await newDb();
      await H.insertHistory(db, entry(tripId), undefined, undefined, true, null, MANUAL);
      const row = await lastRow(db);
      equal(row.created_utc_offset_min, want);
      equal(row.t_off, 'integer');
      equal(DC.savedUtcOffsetMin(row), want, '読む側も同じ値を使う');
    } finally {
      globalThis.Date = RealDate;
    }
  }
  for (const bad of [-721, 841, 1.5, NaN, '540', null, undefined, Infinity]) equal(DC.savedUtcOffsetMin({ created_utc_offset_min: bad }), null, String(bad));
});

/* ───────────── S-8 保存済みの記録の書き換え ───────────── */

test('S-8 保存済みの記録を書き換える本物の関数（markPurchased・updateAmount・updateMemo・updateCategory・updateImageUri・updateEntryDate）：時差・名前・created_at・出所の4列を変えない。帰国後（端末の時刻帯が変わった後）でも。出所なしの行（NULL）は NULL のまま', async () => {
  const { db, tripId } = await newDb();
  // 東京の端末で保存した行（出所あり＝時差 +540・名前あり）と、出所なしで保存した行（NULL）
  await withTz('Asia/Tokyo', () => withIntlZone('Asia/Tokyo', () => H.insertHistory(db, entry(tripId), undefined, undefined, false, null, MANUAL)));
  await withTz('Asia/Tokyo', () => withIntlZone('Asia/Tokyo', () => H.insertHistory(db, entry(tripId), undefined, undefined, false, null)));
  const rows = await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
  equal(rows.length, 2);
  const [tokyo, noProv] = rows;
  equal(tokyo.created_utc_offset_min, 540);
  equal(tokyo.created_time_zone, 'Asia/Tokyo');
  equal(noProv.created_utc_offset_min, null);
  equal(noProv.created_time_zone, null);
  const KEEP = ['created_at', 'created_utc_offset_min', 'created_time_zone', 'rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at', 'currency', 'rate_used', 'trip_id'];
  const pick = (r) => Object.fromEntries(KEEP.map((k) => [k, r[k]]));

  // 帰国後：端末の時刻帯が変わった状態で、全部の書き換えを流す
  await withTz('Pacific/Honolulu', async () => {
    for (const id of [tokyo.id, noProv.id]) {
      await H.markPurchased(db, id, true);
      await H.updateAmount(db, id, 20, 3000);
      await H.updateMemo(db, id, 'memo');
      await H.updateCategory(db, id, 'food');
      await H.updateImageUri(db, id, 'file:///a.jpg');
      await H.updateEntryDate(db, id, '2026-12-01');
    }
  });
  for (const before of [tokyo, noProv]) {
    const after = await db.getFirstAsync('SELECT * FROM conversion_history WHERE id = ?', before.id);
    deepEqual(pick(after), pick(before), `id=${before.id}: 時差・名前・created_at・出所の4列は書き換えの前と同じ`);
    // 書き換えが実際に効いている（空の試験にしない）
    deepEqual(
      [after.is_purchased, after.foreign_amount, after.jpy_amount, after.memo, after.category, after.image_uri, after.entry_date],
      [1, 20, 3000, 'memo', 'food', 'file:///a.jpg', '2026-12-01'],
    );
  }
  // 記録日を消しても（null）、時差は同じ
  await H.updateEntryDate(db, tokyo.id, null);
  const cleared = await db.getFirstAsync('SELECT * FROM conversion_history WHERE id = ?', tokyo.id);
  equal(cleared.entry_date, null);
  equal(cleared.created_utc_offset_min, 540);
  equal(cleared.created_time_zone, 'Asia/Tokyo');
});

/* ───────────── S-7 静的（書く場所・同じ瞬間・禁止） ───────────── */

test('S-7 静的：v8 の INSERT は1か所・`captureSaveTime` は INSERT の直前で1回・`created_at` を明示・2列を書く UPDATE が無い', () => {
  const src = strip(read('./history.ts'));
  const inserts = src.match(/INSERT INTO conversion_history/g) ?? [];
  equal(inserts.length, 2, '10 列の INSERT と 17 列の INSERT の2つだけ');
  equal((src.match(/captureSaveTime\(/g) ?? []).length, 1);
  ok(src.includes('const saved = captureSaveTime(new Date(), readDeviceTimeZoneName);'));
  // 17 列の INSERT は created_at・時差・名前を明示し、値は同じ `saved` から
  ok(/rate_fetched_at, created_at, created_utc_offset_min, created_time_zone\)/.test(src));
  ok(src.includes('saved.createdAt,\n      saved.utcOffsetMin,\n      saved.timeZone,'));
  // INSERT の直前に await が無い（SF4 の読み直しから INSERT の間に await を作らない）
  // 列の確認（await）と出所の検査の後で INSERT の直前（確認より前に取ると、確認の await の分だけ古い瞬間になる）
  const check = src.indexOf('(await hasHistoryV8Columns(db))');
  ok(check > 0 && src.indexOf('const saved = captureSaveTime(') > check, 'captureSaveTime は列の確認の後');
  const from = src.indexOf('const saved = captureSaveTime(');
  const to = src.indexOf('INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category, rate_source');
  ok(from > 0 && to > from);
  ok(!/\bawait\b/.test(src.slice(from, to).replace('await db.runAsync(', '')), 'captureSaveTime から INSERT までに別の await が無い');
  // 2列を書く UPDATE・DELETE が無い
  for (const m of src.matchAll(/UPDATE\s+conversion_history[\s\S]*?(?:`|')/g)) {
    ok(!/created_utc_offset_min|created_time_zone/.test(m[0]), m[0]);
  }
  ok(!/created_utc_offset_min\s*=|created_time_zone\s*=/.test(src), '2列へ代入する SQL が無い');
});

test('S-7 静的：Web の保存の組み立て（共有の buildWebHistoryRow）も1つの Date から created_at・時差・名前を作る。2つのフックは共有の関数を呼ぶだけ（振る舞いは `use-history-web-rows-hx18.test.mjs` の W-1〜W-5 が実行して固定する）', () => {
  const core = strip(read('../../hooks/use-history-web-rows-core.ts'));
  ok(core.includes('const saved = captureSaveTime(at, readZone);'));
  ok(core.includes('const now = saved.createdAt;'));
  ok(core.includes('created_utc_offset_min: cols === null ? null : saved.utcOffsetMin'));
  ok(core.includes('created_time_zone: cols === null ? null : saved.timeZone'));
  equal((core.match(/captureSaveTime\(/g) ?? []).length, 1);
  ok(/created_utc_offset_min: r\.created_utc_offset_min \?\? null/.test(core), '読み込みが2列を保つ');
  ok(/created_time_zone: r\.created_time_zone \?\? null/.test(core));
  // 2つのフックは共有の読み込みを呼び、2欄の写しを自前で持たない（持つと片方だけ落とす変更が通る）
  const web = strip(read('../../hooks/use-history.web.ts'));
  const all = strip(read('../../hooks/use-all-history.web.ts'));
  ok(web.includes('storedHistoryRowFromJson(r)') && all.includes('storedHistoryRowFromJson(r)'));
  ok(!/created_utc_offset_min|created_time_zone/.test(web) && !/created_utc_offset_min|created_time_zone/.test(all));
  ok(/buildWebHistoryRow\(\s*\{[^}]*\},\s*new Date\(\),\s*readDeviceTimeZoneName,?\s*\)/.test(web),'addEntry は1つの new Date() と端末の名前の読み取りを渡す');
});

test('S-7 静的：純粋な部分は react-native・expo・DB を import しない（値の import は history-date-core の検査の1つだけ）。device-time-zone は何も import しない', () => {
  const core = read('./history-local-time-core.ts');
  const imports = [...core.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
  deepEqual(imports, ['@/utils/history-date-core']);
  const zone = read('../../lib/device-time-zone.ts');
  ok(!/^import /m.test(zone));
  ok(!/\basync\b|\bawait\b/.test(strip(core)) && !/\basync\b|\bawait\b/.test(strip(zone)), '同期の関数（保存の途中に await を作らない）');
  ok(!/Intl\.DateTimeFormat\(\)\.resolvedOptions\(\)\.timeZone\s*\|\|\s*'UTC'/.test(zone), "'UTC' を補わない");
  ok(!/'UTC'/.test(strip(zone)));
  // 名前は計算に使わない：復元の関数は created_time_zone を読まない
  const dc = strip(read('../../utils/history-date-core.ts'));
  ok(!dc.includes('created_time_zone'), 'history-date-core は名前（札）を見ない');
});
