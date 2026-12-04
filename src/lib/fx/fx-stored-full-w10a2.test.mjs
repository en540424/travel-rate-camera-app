/**
 * W-10a2 合格線4：通信しない反映（`runFxStored`・`not_due` に付く `stored`）の全組。レビューの s1.mjs と同じ軸（46,200 組）。
 * 軸：契機 5（stored・manual・create・foreground・launch_off）× プラン 3 × 環境 2（使える・Web の本番）× 同意 10 × 旅行 11 × スナップショット 14。
 *
 * 期待は**設計書 §4-14 (2)・§4-9・§4-7 から独立に**書く（実装の `planStoredApply` を呼ばない）。fetch は常に失敗する偽（呼ばれたら数える）。
 * 全組で：通信 0・kv は 1 件も動かない・書く時は自動の 6 欄だけ（ほかの列・行は変わらない）・結果は skipped。
 * 守りの線：無料版・同意が有効でない・Web の本番・自動でない旅行・出所が模擬の値（模擬を許さない Build）は 0 件の書き込み
 * （小-4：模擬の値は、取得の経路の `allowMock` と同じ線で旅行へ入れない）
 */
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { ACC, CUR, SRC, SVC, ST } from './fx-w09-kit.test.mjs';

const NOW = new Date('2026-12-03T12:00:00.000Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const ymd = (ms) => iso(ms).slice(0, 10);
const T = NOW.getTime();
const URL_OK = 'https://relay.example.invalid/v1/fx/latest';
const SET = 'fx_settings_v1';
const STA = 'fx_state_v1';
const SNAP = 'fx_snapshot_v1';
const AUTOCOLS = ['auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at'];

function makeKv(initial) {
  const data = new Map(Object.entries(initial));
  const kv = { data, sets: [], async get(key) { return data.has(key) ? data.get(key) : null; }, async set(key, value) { kv.sets.push(key); data.set(key, value); } };
  return kv;
}
const baseTrip = (over) => ({ id: 7, name: 't', budget_jpy: 1000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, is_active: 1, archived_at: null, created_at: '2026-11-01 00:00:00', updated_at: '2026-11-01 00:00:00', started_at: null, ended_at: null, rate_mode: 'auto', auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null, ...over });
const val = (rate, at, local = 'USD', home = 'JPY') => ({ auto_rate: rate, auto_rate_local: local, auto_rate_home: home, auto_rate_date: ymd(at), auto_rate_provider: 'frankfurter', auto_rate_fetched_at: iso(at) });
const TRIPS = {
  auto_old: () => [baseTrip(val(150, T - 3 * DAY))],
  auto_none: () => [baseTrip({})],
  auto_newer: () => [baseTrip(val(150, T - MIN))],
  auto_other: () => [baseTrip(val(160, T - 3 * DAY, 'EUR', 'JPY'))],
  manual: () => [baseTrip({ rate_mode: 'manual', manual_rate: 150 })],
  legacy: () => [baseTrip({ rate_mode: null, manual_rate: 150 })],
  r3: () => [baseTrip({ manual_rate: 150, ...val(150, T - 3 * DAY) })],
  domestic: () => [baseTrip({ base_currency: 'JPY', rate_mode: null })],
  archived: () => [baseTrip({ archived_at: '2026-12-01 00:00:00', ...val(150, T - 3 * DAY) })],
  inactive: () => [baseTrip({ is_active: 0, ...val(150, T - 3 * DAY) })],
  none: () => [],
};
const snap = (at, jpy, over = {}) => JSON.stringify({ schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(at), receivedAt: iso(Math.min(at, T) + 2000), rates: { USD: { rate: 1, date: ymd(at) }, JPY: { rate: jpy, date: ymd(at) }, EUR: { rate: 0.9, date: ymd(at) } }, suspect: [], ...over });
const SNAPS = {
  fresh: snap(T - 5 * MIN, 152),
  d2: snap(T - 2 * DAY, 152),
  d7: snap(T - 7 * DAY - HOUR, 152),
  d14: snap(T - 14 * DAY, 152),
  d14p: snap(T - 14 * DAY - MIN, 152),
  fut7h: snap(T + 7 * HOUR, 152),
  fut2d: snap(T + 2 * DAY, 152),
  broken: 'not json {',
  missing: null,
  nopair: snap(T - 5 * MIN, 152, { rates: { USD: { rate: 1, date: ymd(T) }, EUR: { rate: 0.9, date: ymd(T) } } }),
  suspect: snap(T - 5 * MIN, 152, { suspect: ['JPY'] }),
  surge: snap(T - 5 * MIN, 200),
  implausible: snap(T - 5 * MIN, 15000),
  mock: snap(T - 5 * MIN, 152, { provider: 'mock', via: 'mock' }),
};
const OKC = { version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' };
const CONSENTS = ['valid', 'absent', 'nullc', 'v0', 'v2', 'future', 'broken', 'revoked', 'flag', 'unreadable'];
const settingsFor = (c, periodic) => {
  if (c === 'absent') return null;
  if (c === 'broken') return '{bad';
  const consent = c === 'nullc' ? null : c === 'v0' ? { ...OKC, version: 0 } : c === 'v2' ? { ...OKC, version: 2 } : c === 'future' ? { version: 1, acceptedAt: iso(T + 7 * HOUR) } : OKC;
  return JSON.stringify({ consent, periodicUpdate: periodic });
};
const ENTRIES = ['stored', 'manual', 'create', 'foreground', 'launch_off'];
const TIERS = ['free', 'pro', 'pro_plus'];

/**
 * 期待（W-10a3・小-23：表にした）。通る線（Pro 以上・使える環境・同意が有効・契機が反映に届く・旅行が自動の 4 種）の中だけ、旅行 × スナップショットの表で決める。
 * 列の順は `SNAP_ORDER`。w＝書く・c＝確認・n＝何もしない
 *   - 旅行が自動でない（manual・legacy・r3・domestic・archived・inactive・none）は、どのスナップショットでも何もしない
 *   - d14p（14 日を超えた）・broken・missing・nopair・mock は旅行に関わらず何もしない。取得日時が先（fut7h・fut2d）は新しさの比べをしない（小-17 と同じ関数）ので auto_newer へも書く
 */
const SNAP_ORDER = ['fresh', 'd2', 'd7', 'd14', 'd14p', 'fut7h', 'fut2d', 'broken', 'missing', 'nopair', 'suspect', 'surge', 'implausible', 'mock'];
const OUTCOME = {
  //           fresh d2  d7  d14 d14p fut7h fut2d broken missing nopair suspect surge implausible mock
  auto_old: 'w w n n n w w n n n w c c n',
  auto_none: 'w w w w n w w n n n c w c n',
  auto_newer: 'n n n n n w w n n n n n n n',
  auto_other: 'w w w w n w w n n n c w c n',
};
const CODE = { w: 'write', c: 'confirm', n: 'none' };
function expected(c) {
  if (!c.avail || c.tier === 'free' || c.consent !== 'valid') return 'none';
  if (c.entry === 'launch_off') return 'none'; // 定期更新 off の起動：最初の not_due（反映しない）
  if (c.entry === 'foreground' && c.tier !== 'pro_plus') return 'none'; // Pro の前面復帰：最初の not_due
  const row = OUTCOME[c.trip];
  if (row === undefined) return 'none';
  return CODE[row.split(' ')[SNAP_ORDER.indexOf(c.snap)]];
}

async function runCase(c) {
  const init = {};
  const periodic = c.entry !== 'launch_off';
  const s = settingsFor(c.consent, periodic);
  if (s !== null) init[SET] = s;
  if (SNAPS[c.snap] !== null) init[SNAP] = SNAPS[c.snap];
  if (c.entry === 'manual' || c.entry === 'create') init[STA] = JSON.stringify({ lastAttemptAt: iso(T - 10_000), lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null });
  if (c.entry === 'foreground' || c.entry === 'launch_off') init[STA] = JSON.stringify({ lastAttemptAt: iso(T - HOUR), lastSuccessAt: iso(T - HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null });
  const kv = makeKv(init);
  let failSettings = false;
  const io = { get: (k) => { if (failSettings && k === SET) return Promise.reject(new Error('x')); return kv.get(k); }, set: (k, v) => kv.set(k, v) };
  const nowFn = () => NOW;
  const st = ST.createFxStorage(io, { isKnownCurrency: CUR.isCurrencyCode, now: nowFn });
  if (c.consent === 'revoked') await st.writeConsent(null);
  if (c.consent === 'flag') { failSettings = true; await st.writeConsent(null); failSettings = false; }
  if (c.consent === 'unreadable') failSettings = true;
  let rows = TRIPS[c.trip]();
  const rows0 = JSON.stringify(rows);
  let persists = 0;
  const fetch = (url, init2) => { fetch.calls++; return Promise.reject(new Error('no network')); };
  fetch.calls = 0;
  const source = SRC.createFxSource('relay', { fetch, now: nowFn, relayUrl: URL_OK, userAgent: 'x/1', quotes: ['JPY', 'EUR'] });
  const deps = SVC.createFxServiceDeps({ storage: st, trips: ACC.createWebFxTripAccess({ load: () => rows, persist: (r) => { persists++; rows = r; } }), now: nowFn, source, available: () => c.avail });
  const sets0 = kv.sets.length; const data0 = JSON.stringify([...kv.data.entries()]);
  const trigger = c.entry === 'launch_off' ? 'launch' : c.entry;
  const r = c.entry === 'stored' ? await SVC.runFxStored(deps, { tier: c.tier }) : await SVC.runFxRefresh(deps, { trigger, tier: c.tier });
  const problems = [];
  if (fetch.calls !== 0) problems.push(`fetch ${fetch.calls}`);
  if (kv.sets.length !== sets0 || JSON.stringify([...kv.data.entries()]) !== data0) problems.push('kv が動いた');
  if (r.status !== 'skipped') problems.push(`status ${r.status}`);
  const changed = JSON.stringify(rows) !== rows0;
  let got = changed ? 'write' : r.stored?.tripUpdate.kind === 'confirm' ? 'confirm' : r.stored?.tripUpdate.kind === 'failed' ? 'failed' : 'none';
  if (changed) {
    const before = JSON.parse(rows0); const after = rows;
    if (before.length !== after.length) problems.push('行の数');
    for (let i = 0; i < after.length; i++) for (const k of Object.keys(after[i])) if (!AUTOCOLS.includes(k) && JSON.stringify(after[i][k]) !== JSON.stringify(before[i][k])) problems.push(`自動の欄以外 ${k}`);
    const sn = JSON.parse(SNAPS[c.snap]);
    const a = after[0];
    if (a.auto_rate !== sn.rates.JPY.rate || a.auto_rate_local !== 'USD' || a.auto_rate_home !== 'JPY' || a.auto_rate_fetched_at !== sn.fetchedAt || a.auto_rate_provider !== sn.provider) problems.push('書いた値がスナップショットと違う');
    if (r.stored?.tripUpdate.kind !== 'applied') problems.push('書いたのに applied でない');
    if (persists !== 1) problems.push(`persist ${persists}`);
  }
  if (r.stored !== undefined && r.reason !== 'not_due') problems.push('stored が not_due 以外に付いた');
  return { got, want: expected(c), problems, r };
}


test('全組（46,200）：通信 0・kv 0 件・自動の 6 欄だけを書く・守りの線（無料版・同意なし・Web の本番・自動でない旅行・模擬の値）は 0 件の書き込み・期待と同じ', { timeout: 600_000 }, async () => {
  const tally = { total: 0, write: 0, confirm: 0, none: 0, failed: 0 };
  const mismatch = new Map();
  const prob = new Map();
  const guard = { freeWrite: 0, noConsentWrite: 0, webWrite: 0, manualWrite: 0, mockWrite: 0 };
  for (const entry of ENTRIES) for (const tier of TIERS) for (const avail of [true, false]) for (const consent of CONSENTS) for (const trip of Object.keys(TRIPS)) for (const sn of Object.keys(SNAPS)) {
    const c = { entry, tier, avail, consent, trip, snap: sn };
    const o = await runCase(c);
    tally.total++;
    tally[o.got]++;
    if (o.got === 'write') {
      if (tier === 'free') guard.freeWrite++;
      if (consent !== 'valid') guard.noConsentWrite++;
      if (!avail) guard.webWrite++;
      if (!trip.startsWith('auto_')) guard.manualWrite++;
      if (sn === 'mock') guard.mockWrite++;
    }
    if (o.got !== o.want) { const k = `${sn}｜${trip}｜期待 ${o.want} → 実際 ${o.got}`; mismatch.set(k, (mismatch.get(k) ?? 0) + 1); }
    for (const p of o.problems) prob.set(p, (prob.get(p) ?? 0) + 1);
  }
  equal(tally.total, 46_200);
  // 数は表から決まる（W-10a3・小-23）：通る（契機・プラン）の組は 7（Pro+ は 4 契機・Pro は 3 契機）。書く＝表の w 21 × 7 = 147・確認＝表の c 6 × 7 = 42・何もしない＝残り
  equal(OUTCOME.auto_old.split(' ').length, SNAP_ORDER.length);
  const cells = Object.values(OUTCOME).flatMap((r) => r.split(' '));
  equal(cells.filter((x) => x === 'w').length * 7, 147);
  equal(cells.filter((x) => x === 'c').length * 7, 42);
  equal(tally.write, 147, '書く');
  equal(tally.confirm, 42, '確認');
  equal(tally.none, 46_011, '何もしない');
  equal(tally.failed, 0);
  equal(JSON.stringify(guard), JSON.stringify({ freeWrite: 0, noConsentWrite: 0, webWrite: 0, manualWrite: 0, mockWrite: 0 }));
  equal(JSON.stringify([...prob]), '[]', '通信・kv・自動の欄以外・値の食い違い');
  equal(JSON.stringify([...mismatch]), '[]', '期待と違う組');
});

/* ───────────── 本物の SQLite：書く SQL は旅行の自動の 6 欄の 1 文だけ ───────────── */

test('本物の DB（stored・Pro+・同意あり）：旅行 11 × スナップショット 14。書く SQL は trips の自動の 6 欄の UPDATE だけ・履歴と為替の表は 1 行も変わらない・期待と同じ', { timeout: 300_000 }, async () => {
  const { newV8, countWrites, allHistory, allRates, tripRow } = await import('./fx-w09-kit.test.mjs');
  const tripsSql = /^\s*UPDATE trips\s+SET auto_rate = \$rate, auto_rate_local = \$local, auto_rate_home = \$home,\s+auto_rate_date = \$date, auto_rate_provider = \$provider, auto_rate_fetched_at = \$fetchedAt\s+WHERE /;
  let cases = 0;
  let wrote = 0;
  for (const trip of Object.keys(TRIPS)) for (const sn of Object.keys(SNAPS)) {
    const db = await newV8();
    const rowsDef = TRIPS[trip]();
    let id = null;
    if (rowsDef.length > 0) {
      const d = rowsDef[0];
      await db.runAsync(
        `INSERT INTO trips (name, budget_jpy, base_currency, target_currency, manual_rate, is_active, archived_at, rate_mode,
           auto_rate, auto_rate_local, auto_rate_home, auto_rate_date, auto_rate_provider, auto_rate_fetched_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        'case', 1000, d.base_currency, d.target_currency, d.manual_rate, d.is_active, d.archived_at, d.rate_mode ?? 'manual',
        d.auto_rate, d.auto_rate_local, d.auto_rate_home, d.auto_rate_date, d.auto_rate_provider, d.auto_rate_fetched_at,
      );
      id = (await db.getFirstAsync('SELECT id FROM trips ORDER BY id DESC LIMIT 1')).id;
    }
    const kv = makeKv({ [SET]: JSON.stringify({ consent: OKC, periodicUpdate: true }), ...(SNAPS[sn] === null ? {} : { [SNAP]: SNAPS[sn] }) });
    const st = ST.createFxStorage(kv, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
    let fetched = 0;
    const source = SRC.createFxSource('relay', { fetch: () => { fetched += 1; return Promise.reject(new Error('no network')); }, now: () => NOW, relayUrl: URL_OK, userAgent: 'x/1', quotes: ['JPY', 'EUR'] });
    const deps = SVC.createFxServiceDeps({ storage: st, trips: ACC.createDbFxTripAccess(db), now: () => NOW, source, available: () => true });
    const beforeRow = id === null ? null : await tripRow(db, id);
    const beforeHistory = JSON.stringify(await allHistory(db));
    const beforeRates = JSON.stringify(await allRates(db));
    const log = countWrites(db);
    const r = await SVC.runFxStored(deps, { tier: 'pro_plus' });
    cases += 1;
    equal(fetched, 0, `${trip}/${sn}: 通信 0`);
    equal(r.status, 'skipped');
    for (const sql of log.writes) ok(tripsSql.test(sql), `${trip}/${sn}: 書く SQL は自動の 6 欄の 1 文だけ：${sql.slice(0, 60)}`);
    equal(JSON.stringify(await allHistory(db)), beforeHistory, `${trip}/${sn}: 履歴は変わらない`);
    equal(JSON.stringify(await allRates(db)), beforeRates, `${trip}/${sn}: exchange_rates は変わらない`);
    equal(kv.sets.length, 0, `${trip}/${sn}: kv は動かない`);
    const want = expected({ entry: 'stored', tier: 'pro_plus', avail: true, consent: 'valid', trip, snap: sn });
    const afterRow = id === null ? null : await tripRow(db, id);
    const changed = beforeRow !== null && JSON.stringify(beforeRow) !== JSON.stringify(afterRow);
    const got = changed ? 'write' : r.stored?.tripUpdate.kind === 'confirm' ? 'confirm' : 'none';
    equal(got, want, `${trip}/${sn}`);
    if (changed) {
      wrote += 1;
      for (const k of Object.keys(afterRow)) if (!AUTOCOLS.includes(k)) equal(JSON.stringify(afterRow[k]), JSON.stringify(beforeRow[k]), `${trip}/${sn}: 自動の欄以外 ${k} は変わらない`);
      equal(log.writes.length, 1);
    } else {
      equal(log.writes.length, 0, `${trip}/${sn}: 書かない時は SQL も 0 件`);
    }
  }
  equal(cases, 154);
  ok(wrote > 10);
});
