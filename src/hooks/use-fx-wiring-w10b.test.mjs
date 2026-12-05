/**
 * W-10b：為替の入口の「配線」を、本物のソースで固定する（検品の線 3・4）。
 *  - 出所の `configured`：本番の Build（`FX_RELAY_URL` が空）の中継は偽・https の URL なら真・模擬は常に真
 *  - 本物の `use-fx-actions.ts`：`sourceReady` ← `deps.source.configured`（省略なら真）・`allowMock` ← 出所が `mock` の Build だけ・プラン別の `canShowFxUi`
 *  - 本物の `use-fx.ts`：`refresh('stored')` が **プランを付けて** `runFxStored` へ渡る（無料版は書かない・Pro は書く）。`runFxAndApply` も同じ
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { CUR, NOW, RELAY_URL, SRC, ST, SVC, ACC, fakeFetch, manualTrip, memoryKv, newV8, settingsJson, tripRow, iso, HOUR } from '../lib/fx/fx-w09-kit.test.mjs';

const ts = (await import('typescript')).default;
const CONFIG = await import('../config/fx.ts');

async function loadTs(rel, fakes) {
  const url = new URL(rel, import.meta.url);
  const js = ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: false } }).outputText;
  const mods = {};
  for (const sp of [...js.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1])) {
    if (sp in fakes) mods[sp] = fakes[sp];
    else if (sp.startsWith('@/')) mods[sp] = await import(new URL(`../${sp.slice(2)}.ts`, import.meta.url));
    else throw new Error(`想定外のモジュール: ${sp}`);
  }
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (name) => mods[name]);
  return mod.exports;
}

const RANK = { free: 0, pro: 1, pro_plus: 2 };
const noopReact = { useMemo: (fn) => fn(), useCallback: (fn) => fn };

/** `useFxActions` を、指定のプラン・出所・available で読み込んで1回呼ぶ */
async function actionsFor({ tier = 'pro_plus', source, available }) {
  const deps = {
    storage: { readConsentStatus: async () => 'accepted' },
    now: () => NOW,
    source,
    trips: { parseValue: () => null, getTrip: async () => null },
    ...(available === undefined ? {} : { available }),
  };
  const mod = await loadTs('./use-fx-actions.ts', {
    react: noopReact,
    '@/hooks/use-fx-deps': { useFxDeps: () => deps },
    '@/hooks/use-purchases': { useHasTier: (required) => RANK[tier] >= RANK[required] },
    '@/hooks/use-trips': { useTrips: () => ({ confirmTripAutoRate: async () => true }) },
  });
  return mod.useFxActions();
}

test('出所の configured：本番の Build（中継の URL が空）は偽・https の URL なら真・http や空文字は偽・模擬は常に真・設定の既定値は空', () => {
  equal(CONFIG.FX_RELAY_URL, '', 'FX_RELAY_URL は空のまま（HX-2 の確定まで）');
  const mk = (kind, relayUrl) => SRC.createFxSource(kind, { fetch: fakeFetch(), now: () => NOW, relayUrl, userAgent: 'x', quotes: ['JPY'] });
  equal(mk('relay', undefined).configured(), false, '既定（本番の Build）');
  equal(mk('relay', '').configured(), false);
  equal(mk('relay', 'http://relay.example.invalid/v1').configured(), false, 'http は偽');
  equal(mk('relay', RELAY_URL).configured(), true);
  equal(mk('mock').configured(), true);
});

test('直接取得の出所の configured：取りたい通貨が空・URL が https でない・基準と同じ通貨だけの時は偽、通貨があって https なら真（W-10b2・検品 N34）', () => {
  const mk = (env) => SRC.createFxSource('frankfurter_direct', { fetch: fakeFetch(), now: () => NOW, ...env });
  equal(mk({}).configured(), false, '取りたい通貨が空');
  equal(mk({ quotes: [] }).configured(), false);
  equal(mk({ quotes: ['JPY'] }).configured(), true);
  equal(mk({ quotes: ['JPY'], frankfurterUrl: 'http://api.example.invalid/v2/rates' }).configured(), false, 'http は偽');
  equal(mk({ quotes: ['USD'], frankfurterBase: 'USD' }).configured(), false, '基準と同じ通貨だけでは空');
  equal(mk({ quotes: ['jpy'] }).configured(), false, '英大文字3字でない通貨は数えない');
});

test('use-fx-actions の配線：canShowFxUi は Pro 以上・取得を使える環境・出所が設定済みの3つが全部そろった時だけ真。configured が無い偽の出所は真（試験用）', async () => {
  const relayOn = { id: 'relay', configured: () => true };
  const relayOff = { id: 'relay', configured: () => false };
  const noConfigured = { id: 'relay' };
  equal((await actionsFor({ tier: 'pro_plus', source: relayOn })).canShowFxUi(), true);
  equal((await actionsFor({ tier: 'pro', source: relayOn })).canShowFxUi(), true);
  equal((await actionsFor({ tier: 'free', source: relayOn })).canShowFxUi(), false, '無料版');
  equal((await actionsFor({ tier: 'pro_plus', source: relayOff })).canShowFxUi(), false, '出所が未設定（本番の Build）');
  equal((await actionsFor({ tier: 'pro_plus', source: relayOn, available: () => false })).canShowFxUi(), false, 'Web の本番');
  equal((await actionsFor({ tier: 'pro_plus', source: noConfigured })).canShowFxUi(), true);
  equal((await actionsFor({ tier: 'pro_plus', source: { id: 'relay', configured: () => { throw new Error('x'); } } })).canShowFxUi(), false, '投げたら偽（入口を出さない）');
});

test('use-fx-actions の配線：allowMock は出所が mock の Build だけ真（Build の設定から決まる）', async () => {
  equal((await actionsFor({ source: { id: 'mock', configured: () => true } })).allowMock(), true);
  equal((await actionsFor({ source: { id: 'relay', configured: () => true } })).allowMock(), false);
  equal((await actionsFor({ source: { id: 'direct', configured: () => true } })).allowMock(), false);
});

/* ───────────── 線4：runFxAndApply・useFx().refresh('stored') が plan を渡す ───────────── */

function snapJson() {
  const at = NOW.getTime() - 10 * 60_000;
  return JSON.stringify({
    schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(at), receivedAt: iso(at),
    rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' }, EUR: { rate: 0.92, date: '2026-12-03' } }, suspect: [],
  });
}
const stateJson = () => JSON.stringify({ lastAttemptAt: iso(NOW.getTime() - 10 * 60_000), lastSuccessAt: iso(NOW.getTime() - HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null });

async function valuelessAutoTrip(db) {
  const id = await manualTrip(db, 'USD', 'JPY', 150, true);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0 WHERE id = ?", id);
  return id;
}
function depsFor(db) {
  const kv = memoryKv({ fx_settings_v1: settingsJson({ periodicUpdate: false }), fx_state_v1: stateJson(), fx_snapshot_v1: snapJson() });
  const fetch = fakeFetch(() => { throw new Error('通信しない'); });
  const source = SRC.createFxSource('relay', { fetch, now: () => NOW, relayUrl: RELAY_URL, userAgent: 'x', quotes: CUR.CURRENCY_CODES.filter((c) => c !== 'USD') });
  const deps = SVC.createFxServiceDeps({
    storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
    trips: ACC.createDbFxTripAccess(db), now: () => NOW, source,
  });
  return { deps, kv, fetch };
}

test('線4-a runFxAndApply は stored に plan を渡す：無料版は旅行へ書かない（skipped・値は付かない）・Pro は保存済みの値を旅行へ書く。どちらも通信しない', async () => {
  const U = await loadTs('./use-fx.ts', { react: { useCallback: (fn) => fn }, '@/hooks/use-fx-deps': { useFxDeps: () => { throw new Error('使わない'); } }, '@/hooks/use-purchases': { useHasTier: () => false } });
  const sinks = () => ({ calls: { applied: [], reloaded: [], fetching: [] }, setFetching(v) { this.calls.fetching.push(v); }, applyRunResult(r) { this.calls.applied.push(r); }, async reloadTrip(id) { this.calls.reloaded.push(id); } });
  for (const [tier, writes] of [['free', false], ['pro', true], ['pro_plus', true]]) {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const { deps, fetch } = depsFor(db);
    const k = sinks();
    const r = await U.runFxAndApply(deps, { trigger: 'stored', tier }, k);
    const row = await tripRow(db, id);
    equal(row.auto_rate !== null, writes, `${tier}：旅行へ書く=${writes}`);
    equal(k.calls.reloaded.length, writes ? 1 : 0, tier);
    equal(fetch.calls?.length ?? 0, 0, `${tier}：通信しない`);
    deepEqual(k.calls.fetching, [], `${tier}：取得中の印を付けない`);
    if (!writes) equal(r.status, 'skipped', tier);
  }
});

test('線4-b use-fx の refresh(stored) は、useHasTier から決めたプランを runFxAndApply へ渡す：無料版は書かず・Pro は書く（hook の配線）', async () => {
  for (const [tier, writes] of [['free', false], ['pro', true], ['pro_plus', true]]) {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const { deps } = depsFor(db);
    const mod = await loadTs('./use-fx.ts', {
      react: { useCallback: (fn) => fn },
      '@/hooks/use-fx-deps': { useFxDeps: () => deps },
      '@/hooks/use-purchases': { useHasTier: (required) => RANK[tier] >= RANK[required] },
    });
    const fx = mod.useFx();
    equal(fx.tier, tier);
    await fx.refresh('stored');
    equal((await tripRow(db, id)).auto_rate !== null, writes, tier);
  }
});

test('線4-c 画面の使う hook は useFx().refresh と useFxActions だけ：use-fx-trip-screen は runFxAndApply・createFxSinks・runFxStored を取り込まない', () => {
  const hook = readFileSync(new URL('./use-fx-trip-screen.ts', import.meta.url), 'utf8');
  ok(!/runFxAndApply|createFxSinks|runFxStored|runFxRefresh/.test(hook));
  ok(/from '@\/hooks\/use-fx'/.test(hook) && /from '@\/hooks\/use-fx-actions'/.test(hook));
});
