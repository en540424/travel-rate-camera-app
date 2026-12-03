/**
 * `lib/fx/fx-snapshot-core.ts`（スナップショットの検査・クロスレート・急変・設計書 §4-2-1・§4-7・INV-11）の検証。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./fx-snapshot-core.ts');

const NOW = new Date('2026-12-03T12:00:00.000Z');
const TODAY = '2026-12-03';
const dayOffset = (days) => new Date(Date.UTC(2026, 11, 3) + days * 86400000).toISOString().slice(0, 10);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const raw = (over = {}) => ({
  schema: 1,
  base: 'USD',
  provider: 'frankfurter',
  via: 'relay',
  fetchedAt: '2026-12-03T10:00:00.000Z',
  receivedAt: '2026-12-03T11:59:00.000Z',
  rates: {
    JPY: { rate: 150, date: TODAY },
    KRW: { rate: 1400, date: '2026-12-02' },
    EUR: { rate: 0.9, date: TODAY },
  },
  ...over,
});

const ANY = () => true; // 形だけを見る（表の判定は呼び手が渡す）
const validate = (r, extra = {}) => S.validateSnapshot(r, { now: NOW, isKnownCurrency: ANY, ...extra });

// ---- 検査（§4-7-1） --------------------------------------------------------------------------------------------------

test('正しい値：USD に 1 が補われ、suspect は空、出所・日時はそのまま', () => {
  const r = validate(raw());
  ok(r.ok);
  equal(r.snapshot.schema, 1);
  equal(r.snapshot.base, 'USD');
  equal(r.snapshot.provider, 'frankfurter');
  equal(r.snapshot.via, 'relay');
  equal(r.snapshot.fetchedAt, '2026-12-03T10:00:00.000Z');
  equal(r.snapshot.receivedAt, '2026-12-03T11:59:00.000Z');
  equal(r.snapshot.rates.USD.rate, 1);
  equal(r.snapshot.rates.USD.date, TODAY); // 残った通貨の最も新しい日付
  deepEqual(r.snapshot.rates.JPY, { rate: 150, date: TODAY });
  deepEqual(r.snapshot.suspect, []);
  deepEqual(r.dropped, []);
});

test('USD の値が 1 でなくても 1 に直す（値の中の USD の日付が使えればそれを使う）', () => {
  const r = validate(raw({ rates: { USD: { rate: 999, date: '2026-12-01' }, JPY: { rate: 150, date: TODAY } } }));
  ok(r.ok);
  deepEqual(r.snapshot.rates.USD, { rate: 1, date: '2026-12-01' });
  const r2 = validate(raw({ rates: { USD: { rate: 1, date: 'junk' }, JPY: { rate: 150, date: TODAY } } }));
  ok(r2.ok);
  deepEqual(r2.snapshot.rates.USD, { rate: 1, date: TODAY });
});

test('全体が invalid になるもの：schema・base・出所・受け取り方・日時・rates の形', () => {
  for (const bad of [
    null,
    undefined,
    'x',
    [],
    raw({ schema: 2 }),
    raw({ schema: undefined }),
    raw({ base: 'EUR' }),
    raw({ provider: 'oanda' }),
    raw({ provider: undefined }),
    raw({ via: 'proxy' }),
    raw({ fetchedAt: 'yesterday' }),
    raw({ fetchedAt: undefined }),
    raw({ receivedAt: '2026-12-03' }),
    raw({ rates: null }),
    raw({ rates: [] }),
    raw({ rates: undefined }),
  ]) {
    deepEqual(validate(bad), { ok: false, error: 'invalid' });
  }
});

test('残りが USD だけなら invalid（rates が空・USD だけ・全部落ちる）', () => {
  deepEqual(validate(raw({ rates: {} })), { ok: false, error: 'invalid' });
  deepEqual(validate(raw({ rates: { USD: { rate: 1, date: TODAY } } })), { ok: false, error: 'invalid' });
  deepEqual(validate(raw({ rates: { JPY: { rate: -1, date: TODAY }, KRW: { rate: NaN, date: TODAY } } })), {
    ok: false,
    error: 'invalid',
  });
});

test('合わない通貨だけを落とす：rate が有限でない・0以下・文字列・date の形・範囲', () => {
  const r = validate(
    raw({
      rates: {
        JPY: { rate: 150, date: TODAY },
        KRW: { rate: 0, date: TODAY }, // 0
        TWD: { rate: -3, date: TODAY }, // 負
        THB: { rate: Infinity, date: TODAY }, // 無限
        EUR: { rate: '0.9', date: TODAY }, // 文字列
        GBP: { rate: 0.8, date: '2026-12-3' }, // 日付の形
        CAD: { rate: 1.3, date: '2026-02-30' }, // 実在しない日付
        AUD: { rate: 1.5 }, // 日付なし
        CHF: null, // 値なし
        SEK: { rate: 10, date: dayOffset(2) }, // 明後日（端末の UTC の翌日より後）
        NOK: { rate: 10, date: dayOffset(-31) }, // 31日前
      },
    }),
  );
  ok(r.ok);
  deepEqual(Object.keys(r.snapshot.rates).sort(), ['JPY', 'USD']);
  deepEqual([...r.dropped].sort(), ['AUD', 'CAD', 'CHF', 'EUR', 'GBP', 'KRW', 'NOK', 'SEK', 'THB', 'TWD']);
});

test('日付の境目：翌日・30日前ちょうどは通し、明後日・31日前は落とす', () => {
  const r = validate(
    raw({
      rates: {
        JPY: { rate: 150, date: dayOffset(1) }, // 翌日：通す
        KRW: { rate: 1400, date: dayOffset(-30) }, // 30日前：通す
        TWD: { rate: 30, date: dayOffset(2) }, // 落とす
        THB: { rate: 35, date: dayOffset(-31) }, // 落とす
      },
    }),
  );
  ok(r.ok);
  deepEqual(Object.keys(r.snapshot.rates).sort(), ['JPY', 'KRW', 'USD']);
});

test('表に無い通貨は捨てる（isKnownCurrency を渡した時）・形が違うキーは通貨ではない', () => {
  const known = new Set(['JPY', 'KRW', 'EUR']);
  const r = validate(
    raw({ rates: { JPY: { rate: 150, date: TODAY }, XYZ: { rate: 2, date: TODAY }, jpy: { rate: 150, date: TODAY }, __proto__x: 1 } }),
    { isKnownCurrency: (c) => known.has(c) },
  );
  ok(r.ok);
  deepEqual(Object.keys(r.snapshot.rates).sort(), ['JPY', 'USD']);
  deepEqual(r.dropped, []); // 表に無い通貨は「落とした」ではなく捨てた
  // 全部通す判定を渡した時は形（英大文字3字）だけ
  const r2 = validate(raw({ rates: { JPY: { rate: 150, date: TODAY }, XYZ: { rate: 2, date: TODAY }, jpy: { rate: 1, date: TODAY } } }));
  ok(r2.ok);
  deepEqual(Object.keys(r2.snapshot.rates).sort(), ['JPY', 'USD', 'XYZ']);
});

test('入力の suspect は信用せず、前回との比較で作り直す', () => {
  const r = validate(raw({ suspect: ['JPY', 'KRW'] }));
  ok(r.ok);
  deepEqual(r.snapshot.suspect, []);
});

// ---- 急変（§4-7-2・3） -----------------------------------------------------------------------------------------------

test('急変の境目：ちょうど30%は急変でない・それを超えると急変（上にも下にも）', () => {
  equal(S.exceedsSurgeThreshold(100, 130), false);
  equal(S.exceedsSurgeThreshold(100, 70), false);
  equal(S.exceedsSurgeThreshold(1000, 1300), false);
  equal(S.exceedsSurgeThreshold(100, 130.0001), true);
  equal(S.exceedsSurgeThreshold(100, 69.9999), true);
  equal(S.exceedsSurgeThreshold(100, 100), false);
  equal(S.exceedsSurgeThreshold(150, 151), false);
});

test('急変：旧が使えない時は比べない（false）・新が使えない時は true', () => {
  for (const prev of [0, -1, NaN, Infinity, undefined, null]) equal(S.exceedsSurgeThreshold(prev, 100), false);
  for (const next of [0, -1, NaN, Infinity, undefined]) equal(S.exceedsSurgeThreshold(100, next), true);
});

test('スナップショットの suspect：前回と比べて急変した通貨だけ（値は捨てない・前回に無い通貨は入れない）', () => {
  const prev = validate(raw()).snapshot;
  const next = validate(
    raw({
      rates: {
        JPY: { rate: 150 * 1.31, date: TODAY }, // +31%
        KRW: { rate: 1400 * 1.3, date: TODAY }, // ちょうど +30%
        EUR: { rate: 0.9 * 0.5, date: TODAY }, // -50%
        GBP: { rate: 0.7, date: TODAY }, // 前回に無い
      },
    }),
    { previous: prev },
  );
  ok(next.ok);
  deepEqual([...next.snapshot.suspect].sort(), ['EUR', 'JPY']);
  deepEqual(Object.keys(next.snapshot.rates).sort(), ['EUR', 'GBP', 'JPY', 'KRW', 'USD']); // 値は残る
  // 前回が無い時は空
  deepEqual(validate(raw({ rates: { JPY: { rate: 1, date: TODAY } } })).snapshot.suspect, []);
});

test('旅行への反映の確認（§4-7-3）：同じ組の有効な値があれば30%で比べる・別の組とは比べない', () => {
  const next = { rate: 150, local: 'USD', home: 'JPY' };
  equal(S.decideTripAutoUpdate({ rate: 150, local: 'USD', home: 'JPY' }, next, []), 'apply');
  equal(S.decideTripAutoUpdate({ rate: 115, local: 'USD', home: 'JPY' }, next, []), 'confirm'); // 旧に対して +30.4%
  equal(S.decideTripAutoUpdate({ rate: 116, local: 'USD', home: 'JPY' }, next, []), 'apply'); // +29.3%
  equal(S.decideTripAutoUpdate({ rate: 200, local: 'USD', home: 'JPY' }, next, []), 'apply'); // -25%
  equal(S.decideTripAutoUpdate({ rate: 100, local: 'USD', home: 'JPY' }, next, []), 'confirm'); // +50%
  // 別の組の値（単位が違う）とは比べない：極端に違っても、suspect でなければ apply
  equal(S.decideTripAutoUpdate({ rate: 0.1095, local: 'KRW', home: 'JPY' }, next, []), 'apply');
  equal(S.decideTripAutoUpdate({ rate: 0.0001, local: 'USD', home: 'KRW' }, next, []), 'apply');
  // 同じ組の有効な値が無い時は suspect だけで決める
  equal(S.decideTripAutoUpdate(null, next, []), 'apply');
  equal(S.decideTripAutoUpdate(undefined, next, ['JPY']), 'confirm');
  equal(S.decideTripAutoUpdate(null, next, ['USD']), 'confirm');
  equal(S.decideTripAutoUpdate(null, next, ['EUR']), 'apply');
  equal(S.decideTripAutoUpdate({ rate: 0, local: 'USD', home: 'JPY' }, next, ['JPY']), 'confirm'); // 旧が無効＝比べるものが無い
  equal(S.decideTripAutoUpdate({ rate: 0, local: 'USD', home: 'JPY' }, next, []), 'apply');
  // 同じ組の有効な値があるなら suspect より比較が先（急変でなければ apply）
  equal(S.decideTripAutoUpdate({ rate: 149, local: 'USD', home: 'JPY' }, next, ['JPY']), 'apply');
});

// ---- 保存した値の読み込み（§4-2-1） ----------------------------------------------------------------------------------

test('保存した値の読み込み：正しい形はそのまま・schema が違う・形が壊れたら null', () => {
  const good = validate(raw()).snapshot;
  deepEqual(S.parseStoredSnapshot(JSON.parse(JSON.stringify(good))), good);
  for (const bad of [
    null,
    'x',
    { ...good, schema: 2 },
    { ...good, base: 'JPY' },
    { ...good, provider: 'x' },
    { ...good, via: 'x' },
    { ...good, fetchedAt: 'x' },
    { ...good, rates: null },
    { ...good, rates: { ...good.rates, JPY: { rate: 0, date: TODAY } } },
    { ...good, rates: { ...good.rates, JPY: { rate: 1, date: 'x' } } },
    { ...good, rates: { ...good.rates, jpy: { rate: 1, date: TODAY } } },
    { ...good, suspect: 'JPY' },
    { ...good, suspect: ['jp'] },
  ]) {
    equal(S.parseStoredSnapshot(bad), null);
  }
  // 古い日付は壊れた値ではない（古さは fxStaleness が決める）
  const old = { ...good, rates: { ...good.rates, JPY: { rate: 150, date: '2020-01-01' } } };
  ok(S.parseStoredSnapshot(old));
});

// ---- クロスレート（INV-11） ------------------------------------------------------------------------------------------

const CODES = ['USD', 'JPY', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'CAD', 'AUD', 'IDR', 'VND'];

function randomSnapshot(rnd, provider = 'frankfurter') {
  const rates = { USD: { rate: 1, date: dayOffset(-Math.floor(rnd() * 5)) } };
  for (const code of CODES) {
    if (code === 'USD') continue;
    if (rnd() < 0.15) continue; // 無い通貨
    rates[code] = { rate: Math.exp((rnd() - 0.5) * 16), date: dayOffset(-Math.floor(rnd() * 20)) }; // 桁が大きく違う値
  }
  return {
    schema: 1,
    base: 'USD',
    provider,
    via: 'relay',
    fetchedAt: new Date(Date.UTC(2026, 11, 3, Math.floor(rnd() * 24), Math.floor(rnd() * 60))).toISOString(),
    receivedAt: '2026-12-03T12:00:00.000Z',
    rates,
    suspect: [],
  };
}

test('性質：crossRate(L,H) × crossRate(H,L) ≈ 1・crossRate(L,L) = 1・組の連鎖（A→B→C ≈ A→C）', () => {
  const rnd = mulberry32(20261203);
  let checked = 0;
  for (let i = 0; i < 300; i++) {
    const snap = randomSnapshot(rnd);
    for (let j = 0; j < 20; j++) {
      const L = CODES[Math.floor(rnd() * CODES.length)];
      const H = CODES[Math.floor(rnd() * CODES.length)];
      const C = CODES[Math.floor(rnd() * CODES.length)];
      const lh = S.crossRate(snap, L, H);
      const hl = S.crossRate(snap, H, L);
      if (!snap.rates[L] || !snap.rates[H]) {
        equal(lh, null);
        equal(hl, null);
        continue;
      }
      ok(Math.abs(lh * hl - 1) < 1e-12, `${L}/${H}: ${lh * hl}`);
      equal(S.crossRate(snap, L, L), 1);
      if (snap.rates[C]) {
        const direct = S.crossRate(snap, L, C);
        const chained = lh * S.crossRate(snap, H, C);
        ok(Math.abs(chained / direct - 1) < 1e-12);
      }
      checked++;
    }
  }
  ok(checked > 3000);
});

test('crossRate：USD は常に 1・1 L あたりの H の向き・使えない値は null', () => {
  const snap = validate(raw()).snapshot;
  equal(S.crossRate(snap, 'USD', 'JPY'), 150);
  equal(S.crossRate(snap, 'JPY', 'USD'), 1 / 150);
  ok(Math.abs(S.crossRate(snap, 'KRW', 'JPY') - 150 / 1400) < 1e-15);
  equal(S.crossRate(snap, 'USD', 'USD'), 1);
  equal(S.crossRate(snap, 'JPY', 'XYZ'), null);
  equal(S.crossRate(snap, 'XYZ', 'JPY'), null);
  equal(S.crossRate(snap, 'jpy', 'KRW'), null);
  equal(S.crossRate(snap, 'constructor', 'JPY'), null);
  equal(S.crossRate({ ...snap, rates: { ...snap.rates, JPY: { rate: 0, date: TODAY } } }, 'USD', 'JPY'), null);
});

test('pairFromSnapshot：組・出所・取得日時は戻り値に入り、スナップショット1つの値だけから作る（INV-11）', () => {
  equal(S.pairFromSnapshot.length, 3); // スナップショットを1つだけ受け取る
  equal(S.crossRate.length, 3);
  const snap = validate(raw()).snapshot;
  const pair = S.pairFromSnapshot(snap, 'KRW', 'JPY');
  deepEqual(pair, {
    rate: 150 / 1400,
    local: 'KRW',
    home: 'JPY',
    date: '2026-12-02', // KRW の日付（前日）と JPY の日付（今日）の古い方
    provider: 'frankfurter',
    fetchedAt: '2026-12-03T10:00:00.000Z',
  });
});

test('pairFromSnapshot：日付は2つの通貨の古い方（USD は USD の日付）', () => {
  const snap = {
    ...validate(raw()).snapshot,
    rates: {
      USD: { rate: 1, date: '2026-12-03' },
      JPY: { rate: 150, date: '2026-12-01' },
      EUR: { rate: 0.9, date: '2026-12-02' },
    },
  };
  equal(S.pairFromSnapshot(snap, 'EUR', 'JPY').date, '2026-12-01');
  equal(S.pairFromSnapshot(snap, 'JPY', 'EUR').date, '2026-12-01');
  equal(S.pairFromSnapshot(snap, 'USD', 'JPY').date, '2026-12-01');
  equal(S.pairFromSnapshot(snap, 'USD', 'EUR').date, '2026-12-02');
});

test('pairFromSnapshot：国内（L＝H）・通貨が無い・形が違うコードは null（取得不可）', () => {
  const snap = validate(raw()).snapshot;
  equal(S.pairFromSnapshot(snap, 'JPY', 'JPY'), null);
  equal(S.pairFromSnapshot(snap, 'USD', 'USD'), null);
  equal(S.pairFromSnapshot(snap, 'JPY', 'XYZ'), null);
  equal(S.pairFromSnapshot(snap, 'XYZ', 'JPY'), null);
  equal(S.pairFromSnapshot(snap, 'jpy', 'KRW'), null);
  equal(S.pairFromSnapshot(snap, '', 'KRW'), null);
  equal(S.pairFromSnapshot(snap, undefined, 'KRW'), null);
});

test('性質：pairFromSnapshot は同じスナップショットの中だけで決まる（別のスナップショットの値が混ざらない）', () => {
  const rnd = mulberry32(7);
  for (let i = 0; i < 400; i++) {
    const a = randomSnapshot(rnd, 'frankfurter');
    const b = randomSnapshot(rnd, 'ecb');
    // b の値を使って a の組を作ったり、その逆をしたりできる口が無い：a の結果は a だけから決まる
    for (let j = 0; j < 10; j++) {
      const L = CODES[Math.floor(rnd() * CODES.length)];
      const H = CODES[Math.floor(rnd() * CODES.length)];
      const pa = S.pairFromSnapshot(a, L, H);
      const pb = S.pairFromSnapshot(b, L, H);
      if (L === H || !a.rates[L] || !a.rates[H]) equal(pa, null);
      else {
        equal(pa.local, L);
        equal(pa.home, H);
        equal(pa.provider, 'frankfurter');
        equal(pa.fetchedAt, a.fetchedAt);
        equal(pa.rate, a.rates[H].rate / a.rates[L].rate);
        const dates = [a.rates[L].date, a.rates[H].date].sort();
        equal(pa.date, dates[0]);
      }
      if (pb) {
        equal(pb.provider, 'ecb');
        equal(pb.fetchedAt, b.fetchedAt);
        equal(pb.rate, b.rates[H].rate / b.rates[L].rate);
      }
      // 入力のスナップショットは変わらない（純粋）
    }
  }
  const frozen = Object.freeze(randomSnapshot(mulberry32(1)));
  S.pairFromSnapshot(frozen, 'JPY', 'KRW');
});
