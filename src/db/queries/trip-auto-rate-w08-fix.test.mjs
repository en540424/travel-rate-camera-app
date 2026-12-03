/**
 * W-08 検品の指摘の修正の試験：自動の値の検査の厳密化（取得日時・日付・通貨の表・各項目を1回だけ読む）と、読む側との整合・
 * 名前つきの引数（`$name`）と SQL の突き合わせ・`HX-1-GUARD` の印・書く関数の試験の穴（updated_at・R3 の行・版の見分け・使わない関数の不変）。
 * 版 8 の DB は `migrateDatabase(db, { allowV8: true })`（HX-1-GUARD）。
 */
import { deepEqual, equal, ok, rejects, throws } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const H = await import('./history.ts');
const A = await import('./trip-auto-rate.ts');
const S = await import('../../lib/fx/fx-snapshot-core.ts');
const SC = await import('../../lib/fx/fx-staleness-core.ts');
const RC = await import('../../lib/fx/trip-rate-core.ts');
const { CURRENCY_CODES } = await import('../../constants/currencies.ts');

async function newV8() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  return db;
}
async function newV7() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  return db;
}

const FETCHED = '2026-12-03T06:10:00.000Z';
const val = (local, home, rate = 152.5, over = {}) => ({ rate, local, home, date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED, ...over });
const V8_KEYS = ['rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at'];
const row = (db, id) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);
const manualTrip = (db, local = 'USD', home = 'JPY', rate = 150) =>
  T.insertTrip(db, { name: `m-${local}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: rate });
const autoTrip = (db, local = 'USD', home = 'JPY', v = val(local, home)) =>
  T.insertTrip(db, { name: `a-${local}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: 0, autoRate: v });

/* ───────────── 取得日時・日付・通貨の表の厳密な検査 ───────────── */

test('取得日時 fetchedAt：YYYY-MM-DDTHH:MM:SS(.sss)?Z だけ。時刻帯 +09:00・秒なし・小数 9 桁・実在しない日付・24:00:00 などは書かない', () => {
  const accepted = [
    '2026-12-03T06:10:00.000Z', '2026-12-03T06:10:00Z', '2024-02-29T23:59:59.999Z', '1970-01-01T00:00:00Z', '2000-02-29T00:00:00Z',
    '2026-12-31T23:59:59Z', '2026-01-01T00:00:00.001Z', '2400-02-29T12:00:00Z', '9999-12-31T23:59:59.999Z',
  ];
  for (const x of accepted) {
    equal(A.isStrictFetchedAt(x), true, x);
    deepEqual(A.assertAutoRateValue(val('USD', 'JPY', 150, { fetchedAt: x })).fetchedAt, x);
  }
  const rejected = [
    '2026-12-03T06:10:00+09:00', '2026-12-03T06:10:00-05:00', '2026-12-03T06:10:00+00:00', '2026-12-03T06:10:00-00:00', '2026-12-03T06:10:00.000+09:00',
    '2026-12-03T06:10Z', '2026-12-03T06:10:00.123456789Z', '2026-12-03T06:10:00.1Z', '2026-12-03T06:10:00.12Z', '2026-12-03T06:10:00.1234Z', '2026-12-03T06:10:00.Z',
    '2026-02-30T00:00:00Z', '2026-02-29T00:00:00Z', '2100-02-29T00:00:00Z', '2026-04-31T00:00:00Z', '2026-13-01T00:00:00Z', '2026-00-10T00:00:00Z',
    '2026-12-00T00:00:00Z', '2026-12-32T00:00:00Z', '2026-12-03T24:00:00Z', '2026-12-03T24:00:00.000Z', '2026-12-03T23:60:00Z', '2026-12-03T23:59:60Z',
    '2026-12-03t06:10:00Z', '2026-12-03T06:10:00z', ' 2026-12-03T06:10:00Z', '2026-12-03T06:10:00Z ', '2026-12-03 06:10:00Z', '2026-12-03T06:10:00',
    '26-12-03T06:10:00Z', '+2026-12-03T06:10:00Z', '2026-12-3T06:10:00Z', '2026-12-03T6:10:00Z', '1969-12-31T23:59:59Z', '0000-01-01T00:00:00Z',
    '2026-12-03T06:10:00Z\n', '２０２６-12-03T06:10:00Z', '', 'x', null, undefined, 0, 1764742200000, new Date(FETCHED), {}, [],
  ];
  for (const x of rejected) {
    equal(A.isStrictFetchedAt(x), false, String(x));
    throws(() => A.assertAutoRateValue(val('USD', 'JPY', 150, { fetchedAt: x })), /invalid/, String(x));
  }
});

test('レート日付 date：実在の YYYY-MM-DD だけ（2026-02-30・時刻つき・桁が足りない形は書かない）', () => {
  for (const x of ['2026-12-02', '2024-02-29', '2000-02-29', '1970-01-01', '2026-12-31']) {
    equal(A.isStrictRateDate(x), true, x);
    equal(A.assertAutoRateValue(val('USD', 'JPY', 150, { date: x })).date, x);
  }
  for (const x of ['2026-02-30', '2026-02-29', '2100-02-29', '2026-04-31', '2026-13-01', '2026-00-01', '2026-12-00', '2026-12-32', '2026-12-02T00:00:00Z', '2026-12-02 ',
    '2026-2-3', '2026-12-3', '26-12-02', '2026/12/02', '1969-12-31', '', null, undefined, 20261202, new Date('2026-12-02')]) {
    equal(A.isStrictRateDate(x), false, String(x));
    throws(() => A.assertAutoRateValue(val('USD', 'JPY', 150, { date: x })), /invalid/, String(x));
  }
});

test('通貨：L・H は通貨の表にある通貨だけ（形が合うだけの XYZ・小文字・3桁でない値は書かない）。表の全通貨は通る', () => {
  for (const bad of ['XYZ', 'ZZZ', 'usd', 'US', 'USDX', '', null, undefined, 5]) {
    throws(() => A.assertAutoRateValue(val(bad, 'JPY')), /invalid/, `local=${String(bad)}`);
    throws(() => A.assertAutoRateValue(val('USD', bad)), /invalid/, `home=${String(bad)}`);
  }
  throws(() => A.assertAutoRateValue(val('XYZ', 'ABC')), /invalid/);
  for (const code of CURRENCY_CODES) {
    const other = code === 'JPY' ? 'USD' : 'JPY';
    equal(A.assertAutoRateValue(val(code, other)).local, code);
    equal(A.assertAutoRateValue(val(other, code)).home, code);
    throws(() => A.assertAutoRateValue(val(code, code)), /invalid/, 'L と H が同じ');
  }
  // 書く関数・作成・C2 の計画も、表に無い通貨の値を通さない
  throws(() => A.assertAutoRateForNewTrip(val('USD', 'XYZ'), 'USD', 'XYZ'), /invalid/);
  equal(A.planTripHomeChangeV8({ base_currency: 'USD' }, { target_currency: 'EUR', manual_rate: 0, budget_jpy: 1, autoRate: val('USD', 'XYZ') }).reason, 'invalid_auto_rate');
});

test('assertAutoRateValue・isAutoRateValue・planTripHomeChangeV8：渡されたオブジェクトの各項目を1回だけ読み、検査した値だけの写しを返す（読むたびに変わる値・余分なキーで検査と書く値が食い違わない）', () => {
  const good = val('USD', 'JPY', 150.5);
  const makeProbe = (bad = 'X') => {
    const counts = {};
    const obj = {};
    for (const key of Object.keys(good)) {
      counts[key] = 0;
      Object.defineProperty(obj, key, { enumerable: true, configurable: true, get: () => (++counts[key] === 1 ? good[key] : bad) });
    }
    Object.defineProperty(obj, 'extra', { enumerable: true, get: () => { throw new Error('余分なキーは読まない'); } });
    return { obj, counts };
  };
  for (const bad of ['X', 0, null, undefined, 'KRW']) {
    const a = makeProbe(bad);
    const out = A.assertAutoRateValue(a.obj);
    deepEqual(out, good, `2回目に ${String(bad)} を返すオブジェクトでも、検査した値だけが返る`);
    deepEqual(Object.keys(out).sort(), Object.keys(good).sort());
    ok(Object.values(a.counts).every((n) => n === 1), `各項目を1回だけ読む: ${JSON.stringify(a.counts)}`);
    equal(Object.getOwnPropertyDescriptor(out, 'rate').get, undefined, '写しは getter を持たない');
    const b = makeProbe(bad);
    equal(A.isAutoRateValue(b.obj), true);
    ok(Object.values(b.counts).every((n) => n === 1));
    const c = makeProbe(bad);
    const plan = A.planTripHomeChangeV8({ base_currency: 'USD' }, { target_currency: 'JPY', manual_rate: 0, budget_jpy: 10, autoRate: c.obj });
    equal(plan.ok, true);
    deepEqual(plan.autoRate, good, '計画が返す値も、比べた値と同じ写し');
    ok(Object.values(c.counts).every((n) => n === 1), `C2 の計画も各項目を1回だけ読む: ${JSON.stringify(c.counts)}`);
  }
  // 2回目の読みで不正になる値は、1回目の読みで検査される（通った値だけが使われる）。1回目が不正なら投げる
  const first = makeProbe();
  Object.defineProperty(first.obj, 'rate', { get: () => 0 });
  throws(() => A.assertAutoRateValue(first.obj), /invalid/);
});

/* ───────────── 読む側・取得する側との整合 ───────────── */

test('書く側の形は読む側が通す形の部分集合：書いた値は readAutoRate が必ず読める（取得日時・日付・通貨）。中継が出す toISOString() の形はそのまま書ける', () => {
  // 取得日時：1970 年から 2100 年までの乱数のミリ秒（うるう日・月末を含む）。toISOString() は常に書く側の形
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const stamps = [0, 951782400000, 1709164800000, 1709251199999, 4102444799999];
  for (let i = 0; i < 3000; i++) stamps.push(Math.floor(rnd() * 4102444800000));
  for (const ms of stamps) {
    const iso = new Date(ms).toISOString();
    equal(A.isStrictFetchedAt(iso), true, iso);
    equal(SC.isoInstantToMs(iso), ms, `読む側が同じミリ秒に読む: ${iso}`);
    const noMs = iso.replace('.000Z', 'Z');
    if (noMs !== iso) equal(SC.isoInstantToMs(noMs), ms);
    const ymd = iso.slice(0, 10);
    equal(A.isStrictRateDate(ymd), true);
    ok(SC.ymdToUtcMs(ymd) !== null, `読む側も実在の日付と読む: ${ymd}`);
  }
  // 書く側が通した値は、旅行の6列に入れて readAutoRate に通すと、同じ値で読める
  for (const fetchedAt of ['2026-12-03T06:10:00.000Z', '2026-12-03T06:10:00Z', '2024-02-29T23:59:59.999Z']) {
    const v = A.assertAutoRateValue(val('KRW', 'EUR', 0.000654321, { fetchedAt, date: '2024-02-29' }));
    const stored = RC.readAutoRate({ ...A.autoValueColumns(v) });
    deepEqual(stored && { rate: stored.rate, local: stored.local, home: stored.home, date: stored.date, provider: stored.provider, fetchedAt: stored.fetchedAt },
      { rate: v.rate, local: v.local, home: v.home, date: v.date, provider: v.provider, fetchedAt: v.fetchedAt });
  }
  // 中継の応答の形（fetched_at = toISOString）→ validateSnapshot → pairFromSnapshot → 書く側：落ちずに通る
  const fetchedAt = new Date('2026-12-03T06:10:00.123Z').toISOString();
  const raw = {
    schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt, receivedAt: new Date('2026-12-03T06:11:00.000Z').toISOString(),
    rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' }, KRW: { rate: 1400, date: '2026-12-02' } },
  };
  const validated = S.validateSnapshot(raw, { now: new Date('2026-12-03T07:00:00Z'), isKnownCurrency: (c) => (CURRENCY_CODES).includes(c) });
  ok(validated.ok);
  const pair = S.pairFromSnapshot(validated.snapshot, 'KRW', 'JPY');
  ok(pair);
  deepEqual(A.assertAutoRateValue(pair), pair);
});

test('読む側（validateSnapshot）は +09:00・秒なしも通すが、書く側は通さない：その値の書き込みは SQL の前に投げ、行は変わらない（開いたまま壊れない側）', async () => {
  const loose = ['2026-12-03T15:10:00+09:00', '2026-12-03T06:10Z', '2026-12-03T06:10:00.123456789Z'];
  for (const fetchedAt of loose) {
    ok(SC.isoInstantToMs(fetchedAt) !== null, `読む側は読める（非対称の確認）: ${fetchedAt}`);
    equal(A.isStrictFetchedAt(fetchedAt), false, fetchedAt);
  }
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const before = await row(db, id);
  for (const fetchedAt of loose) {
    await rejects(() => A.setTripAutoRate(db, id, val('USD', 'JPY', 160, { fetchedAt })), /invalid/);
    await rejects(() => A.switchTripToAuto(db, id, val('USD', 'JPY', 160, { fetchedAt })), /invalid/);
    await rejects(() => A.changeAutoTripLocalCurrency(db, id, 'USD', val('USD', 'JPY', 160, { fetchedAt })), /invalid/);
  }
  deepEqual(await row(db, id), before);
});

/* ───────────── 名前つきの引数：SQL の $name と bind するキーが一致する（expo-sqlite は食い違いを黙って NULL にする） ───────────── */

test('名前つきの引数：W-08 が流す名前つきの SQL は、SQL の中の $名前 の集合と渡すオブジェクトのキーの集合が完全に一致する（expo-sqlite は余分なキーを無視し、足りないキーを NULL にする）', async () => {
  const db = await newV8();
  const calls = [];
  const spy = new Proxy(db, {
    get(target, prop) {
      const v = target[prop];
      if (prop !== 'runAsync') return typeof v === 'function' ? v.bind(target) : v;
      return (sql, ...params) => {
        calls.push({ sql: String(sql), params });
        return v.call(target, sql, ...params);
      };
    },
  });
  const a = await autoTrip(db, 'USD', 'JPY');
  const m = await manualTrip(db, 'USD', 'JPY');
  const d = await manualTrip(db, 'JPY', 'JPY', 0);
  calls.length = 0;
  await A.setTripAutoRate(spy, a, val('USD', 'JPY', 160));
  await A.switchTripToAuto(spy, m, val('USD', 'JPY', 161));
  await A.changeAutoTripLocalCurrency(spy, a, 'KRW', val('KRW', 'JPY', 0.11));
  await A.changeAutoTripLocalCurrency(spy, a, 'JPY', null);
  await T.changeTripHomeCurrency(spy, d, { target_currency: 'EUR', manual_rate: 0, budget_jpy: 1 }, null);
  await T.changeTripHomeCurrency(spy, m, { target_currency: 'EUR', manual_rate: 0.9, budget_jpy: 1 }, null);
  const e = await autoTrip(db, 'USD', 'JPY');
  await T.changeTripHomeCurrency(spy, e, { target_currency: 'EUR', manual_rate: 0, budget_jpy: 1 }, val('USD', 'EUR', 0.93));
  equal(calls.length, 7);
  for (const { sql, params } of calls) {
    const tokens = [...new Set(sql.match(/\$[A-Za-z_]\w*/g) ?? [])].sort();
    equal(params.length, 1, `オブジェクト1つで渡す: ${sql.slice(0, 40)}`);
    const obj = params[0];
    ok(obj !== null && typeof obj === 'object' && !Array.isArray(obj));
    deepEqual(Object.keys(obj).sort(), tokens, `キーと $名前 が一致: ${sql.replace(/\s+/g, ' ').slice(0, 60)}`);
    ok(Object.keys(obj).every((k) => k.startsWith('$')), 'キーは $ つき（expo-sqlite は名前をそのまま sqlite3_bind_parameter_index に渡す）');
    ok(!/[:@][A-Za-z_]/.test(sql.replace(/'[^']*'/g, '')), ': や @ の形の名前を混ぜない');
    ok(!/\?/.test(sql), '名前つきと ? を混ぜない');
  }
  // 値が undefined のキーは無い（expo-sqlite は undefined を NULL に変えるが、意図しない NULL を書かない）
  for (const { params } of calls) for (const [k, v] of Object.entries(params[0])) ok(v !== undefined, k);
});

/* ───────────── HX-1-GUARD の印 ───────────── */

const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
function listSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) listSources(full, out);
    else if (SOURCE_FILE.test(name) && !/\.test\.mjs$/.test(name)) out.push(full);
  }
  return out;
}

test('HX-1-GUARD の印：版の見分け（hasTripV8Columns・assertTripV8Columns）の定義と呼び出しの全部の直前に、merge の時に外す印がある（grep で 0 件にする検品が取りこぼさない）', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const files = listSources(join(root, 'src'));
  const MARK = 'HX-1-GUARD: merge の時に外す';
  const found = [];
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
    lines.forEach((line, i) => {
      if (!/\b(hasTripV8Columns|assertTripV8Columns)\(/.test(line)) return;
      if (/^\s*import\b/.test(line)) return;
      const near = lines.slice(Math.max(0, i - 12), i + 1).join('\n');
      found.push({ file: relative(root, file).replace(/\\/g, '/'), line: i + 1, marked: near.includes(MARK) });
    });
  }
  // 見つかる場所：定義2・trips.ts の2か所・native のフック2か所・定義の中の自己呼び出し1
  const byFile = {};
  for (const f of found) (byFile[f.file] ??= []).push(f);
  deepEqual(Object.keys(byFile).sort(), ['src/db/queries/trip-auto-rate.ts', 'src/db/queries/trips.ts', 'src/hooks/use-trips.native.ts']);
  equal(byFile['src/db/queries/trips.ts'].length, 2, 'updateTrip と changeTripHomeCurrency');
  equal(byFile['src/hooks/use-trips.native.ts'].length, 2, '作成の2経路');
  for (const f of found) ok(f.marked, `${f.file}:${f.line} の直前に ${MARK} が無い`);
  // 印を探す grep（HX-1-GUARD）で、この3つのファイルが見つかる
  for (const rel of ['src/db/queries/trips.ts', 'src/db/queries/trip-auto-rate.ts', 'src/hooks/use-trips.native.ts']) {
    ok(readFileSync(join(root, rel), 'utf8').includes('HX-1-GUARD'), rel);
  }
  // 設計書 §8-3 の「守りを外す手順」が、この3か所と試験の書き換えを挙げている
  const design = readFileSync(join(root, 'design/world-data-architecture-2026-12.md'), 'utf8').replace(/\r\n/g, '\n');
  const sec = design.slice(design.indexOf('### 8-3.'), design.indexOf('## 9. 決定'));
  for (const needle of ['hasTripV8Columns', 'assertTripV8Columns', 'updateTrip', 'changeTripHomeCurrency', 'trip-auto-rate.ts', 'trips-w05.test.mjs', 'newDb()']) {
    ok(sec.includes(needle), `§8-3 に ${needle} が無い`);
  }
});

/* ───────────── 試験の穴（検品 8 の生き残り） ───────────── */

const UPDATED_OLD = '2000-01-01 00:00:00';
const UPDATED_FORMAT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
async function ageUpdatedAt(db, id) {
  await db.runAsync('UPDATE trips SET updated_at = ? WHERE id = ?', UPDATED_OLD, id);
}

test('updated_at：switchTripToAuto・switchTripToManual・changeAutoTripLocalCurrency（値あり・なし）は書く。setTripAutoRate は書かない（利用者の編集ではない）', async () => {
  const db = await newV8();
  const cases = [
    ['switchTripToAuto', () => manualTrip(db, 'USD', 'JPY'), (id) => A.switchTripToAuto(db, id, val('USD', 'JPY')), true],
    ['switchTripToManual', () => autoTrip(db, 'USD', 'JPY'), (id) => A.switchTripToManual(db, id, 149), true],
    ['changeAutoTripLocalCurrency/値あり', () => autoTrip(db, 'USD', 'JPY'), (id) => A.changeAutoTripLocalCurrency(db, id, 'KRW', val('KRW', 'JPY', 0.11)), true],
    ['changeAutoTripLocalCurrency/値なし', () => autoTrip(db, 'USD', 'JPY'), (id) => A.changeAutoTripLocalCurrency(db, id, 'KRW', null), true],
    ['changeAutoTripLocalCurrency/国内', () => autoTrip(db, 'USD', 'JPY'), (id) => A.changeAutoTripLocalCurrency(db, id, 'JPY', null), true],
    ['setTripAutoRate', () => autoTrip(db, 'USD', 'JPY'), (id) => A.setTripAutoRate(db, id, val('USD', 'JPY', 170)), false],
  ];
  for (const [name, make, call, writes] of cases) {
    const id = await make();
    await ageUpdatedAt(db, id);
    equal(await call(id), true, name);
    const updated = (await row(db, id)).updated_at;
    if (writes) {
      ok(updated !== UPDATED_OLD && UPDATED_FORMAT.test(updated) && updated >= '2026-01-01', `${name}: updated_at を現在の時刻で書く: ${updated}`);
    } else {
      equal(updated, UPDATED_OLD, `${name}: updated_at を変えない`);
    }
  }
});

test('R3 の行（自動で manual_rate>0。旧 Build が書いた）：changeAutoTripLocalCurrency（値あり・なし）は manual_rate を 0 に直す。DB も Web も同じ', async () => {
  for (const withValue of [true, false]) {
    const db = await newV8();
    const id = await autoTrip(db, 'USD', 'JPY');
    await db.runAsync('UPDATE trips SET manual_rate = 162 WHERE id = ?', id);
    equal((await row(db, id)).manual_rate, 162);
    equal(await A.changeAutoTripLocalCurrency(db, id, 'KRW', withValue ? val('KRW', 'JPY', 0.11) : null), true);
    const r = await row(db, id);
    equal(r.manual_rate, 0, `DB/${withValue ? '値あり' : '値なし'}: manual_rate は 0`);
    equal(r.rate_mode, 'auto');
    equal(r.auto_rate !== null, withValue);
    // Web
    const base = { id: 1, name: 'w', base_currency: 'USD', target_currency: 'JPY', manual_rate: 162, budget_jpy: 0, started_at: null, ended_at: null, is_active: 1,
      created_at: '2026-12-01 00:00:00', updated_at: '2026-12-01 00:00:00', archived_at: null, ...A.autoTripColumns(val('USD', 'JPY')) };
    const web = A.changeAutoTripLocalCurrencyInRows([base], 1, 'KRW', withValue ? val('KRW', 'JPY', 0.11) : null, '2026-12-03 06:00:00');
    equal(web.changed, true);
    equal(web.rows[0].manual_rate, 0, `Web/${withValue ? '値あり' : '値なし'}: manual_rate は 0`);
    equal(web.rows[0].rate_mode, 'auto');
  }
});

test('hasTripV8Columns：7列が全部ある時だけ true（一部の列だけ・列名の大文字小文字違い・見つかった時だけ覚える）', async () => {
  const mk = (names) => {
    const state = { calls: 0 };
    const db = {
      getAllAsync: async (sql) => {
        state.calls += 1;
        equal(sql, 'PRAGMA table_info(trips)');
        return names.map((name) => ({ name }));
      },
    };
    return { db, state };
  };
  const base = ['id', 'name', 'base_currency', 'target_currency', 'manual_rate'];
  // 一部の列だけ（1列でも欠ければ false）
  for (let missing = 0; missing < A.TRIP_V8_COLUMNS.length; missing++) {
    const names = [...base, ...A.TRIP_V8_COLUMNS.filter((_, i) => i !== missing)];
    equal(await A.hasTripV8Columns(mk(names).db), false, `${A.TRIP_V8_COLUMNS[missing]} が無い`);
  }
  equal(await A.hasTripV8Columns(mk(base).db), false, '7列とも無い');
  for (const only of A.TRIP_V8_COLUMNS) equal(await A.hasTripV8Columns(mk([...base, only]).db), false, `${only} だけ`);
  // 大文字小文字：全部大文字でも・混ざっていても true
  equal(await A.hasTripV8Columns(mk([...base, ...A.TRIP_V8_COLUMNS.map((c) => c.toUpperCase())]).db), true, '全部大文字');
  equal(await A.hasTripV8Columns(mk([...base, ...A.TRIP_V8_COLUMNS.map((c, i) => (i % 2 ? c.toUpperCase() : c))]).db), true, '混在');
  // 見つかった時だけ覚える：true の後は PRAGMA を流さない・false の間は毎回流す
  const ok1 = mk([...base, ...A.TRIP_V8_COLUMNS]);
  equal(await A.hasTripV8Columns(ok1.db), true);
  equal(await A.hasTripV8Columns(ok1.db), true);
  equal(ok1.state.calls, 1, '見つかった後は覚える');
  const no = mk(base);
  equal(await A.hasTripV8Columns(no.db), false);
  equal(await A.hasTripV8Columns(no.db), false);
  equal(no.state.calls, 2, '見つからない時は毎回見る');
  // 本物の DB：版 7 は false・版 8 は true
  equal(await A.hasTripV8Columns(await newV7()), false);
  equal(await A.hasTripV8Columns(await newV8()), true);
  await rejects(() => A.assertTripV8Columns(mk(base).db), /below 8/);
  await A.assertTripV8Columns(mk([...base, ...A.TRIP_V8_COLUMNS]).db);
});

test('C2：自動の値の L が旅行の今の L と違えば書かない（DB は WHERE の base_currency = $local・Web は行の L の照合）。行は1文字も変わらず、Web は理由 invalid_auto_rate', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY');
  const before = await row(db, id);
  const values = { target_currency: 'EUR', manual_rate: 0, budget_jpy: 5 };
  equal(await T.changeTripHomeCurrency(db, id, values, val('KRW', 'EUR', 0.001)), false, 'DB：L の食い違い');
  deepEqual(await row(db, id), before);
  equal(await T.changeTripHomeCurrency(db, id, values, val('USD', 'EUR', 0.93)), true, '条件を満たせば書ける（上の拒否が L のせいだったこと）');
  // Web
  const webRow = { id: 1, name: 'w', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, budget_jpy: 0, started_at: null, ended_at: null, is_active: 1,
    created_at: '2026-12-01 00:00:00', updated_at: '2026-12-01 00:00:00', archived_at: null, ...A.autoTripColumns(val('USD', 'JPY')) };
  const mismatch = A.changeTripHomeInRowsV8([webRow], [], 1, values, val('KRW', 'EUR', 0.001), '2026-12-03 06:00:00');
  deepEqual([mismatch.changed, mismatch.reason], [false, 'invalid_auto_rate']);
  deepEqual(mismatch.trips, [webRow]);
  const okRes = A.changeTripHomeInRowsV8([webRow], [], 1, values, val('USD', 'EUR', 0.93), '2026-12-03 06:00:00');
  equal(okRes.changed, true);
  equal(okRes.trips[0].target_currency, 'EUR');
  equal(okRes.trips[0].auto_rate_home, 'EUR');
});

test('X8：W-08 が触らない旅行の関数（使用中にする・アーカイブ・復元・一覧・読み取り・名前や予算だけの更新）は、版 8 の自動・手動・R3・国内の行の通貨・レート・v8 の7列を変えない', async () => {
  const db = await newV8();
  const ids = [
    await autoTrip(db, 'USD', 'JPY'),
    await autoTrip(db, 'KRW', 'EUR'),
    await manualTrip(db, 'USD', 'JPY', 150),
    await manualTrip(db, 'JPY', 'JPY', 0),
    await autoTrip(db, 'USD', 'JPY'), // R3
    await autoTrip(db, 'USD', 'JPY'), // 6列 NULL（R4）
  ];
  await db.runAsync('UPDATE trips SET manual_rate = 162 WHERE id = ?', ids[4]);
  await A.changeAutoTripLocalCurrency(db, ids[5], 'THB', null);
  for (const id of ids) await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: id });
  const KEEP = ['id', 'base_currency', 'target_currency', 'manual_rate', ...V8_KEYS];
  const snap = async () => (await db.getAllAsync('SELECT * FROM trips ORDER BY id')).map((r) => Object.fromEntries(KEEP.map((k) => [k, r[k]])));
  const before = await snap();
  const hist = await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
  const ops = [
    ['setActiveTrip', (id) => T.setActiveTrip(db, id)],
    ['archiveTrip', (id) => T.archiveTrip(db, id)],
    ['restoreTrip', (id) => T.restoreTrip(db, id)],
    ['getActiveTrips', () => T.getActiveTrips(db)],
    ['getAllTrips', () => T.getAllTrips(db)],
    ['getTripById', (id) => T.getTripById(db, id)],
    ['getTripHomeCurrency', (id) => T.getTripHomeCurrency(db, id)],
    ['checkTripHomeBeforeSave', (id) => T.checkTripHomeBeforeSave(db, id, 'JPY')],
    ['hasAnyTripData', () => T.hasAnyTripData(db)],
    ['updateTrip/名前', (id) => T.updateTrip(db, id, { name: 'renamed' })],
    ['updateTrip/予算・期間', (id) => T.updateTrip(db, id, { budget_jpy: 9, started_at: '2026-12-01', ended_at: null })],
    ['updateTrip/is_active', (id) => T.updateTrip(db, id, { is_active: 0 })],
  ];
  for (const [name, call] of ops) {
    for (const id of [...ids, 99999]) {
      await call(id);
      deepEqual(await snap(), before, `${name}(${id})`);
    }
  }
  deepEqual(await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id'), hist);
  // 読む側の結果（使うレート・出所）も同じ
  const now = new Date('2026-12-03T07:00:00Z');
  const resolved = (await T.getAllTrips(db)).sort((a, b) => a.id - b.id).map((t) => RC.resolveTripRate(t, now, false));
  equal(resolved[0].provenance.source, 'auto');
});
