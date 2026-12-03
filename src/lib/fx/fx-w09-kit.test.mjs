/**
 * W-09 の試験の共通の道具（試験は持たない。HX-1-GUARD の「テストは除く」に入るよう `.test.mjs` の名前にしてある）。**本物のネットワークへ出ない**：`fetch` は偽、時計は渡した値、
 * kv は偽の保存先（読み書きの回数を数える）。DB は node:sqlite の本物（`openExpoSqliteCompat`・本物の `migrateDatabase`）。
 */
import { register } from 'node:module';

globalThis.__DEV__ = false;
register('../proplus/ts-resolve-hook.mjs', import.meta.url);

export const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
export const { migrateDatabase } = await import('../../db/schema.ts');
export const T = await import('../../db/queries/trips.ts');
export const A = await import('../../db/queries/trip-auto-rate.ts');
export const H = await import('../../db/queries/history.ts');
export const SVC = await import('./fx-service.ts');
export const ACC = await import('../../db/queries/fx-trip-access.ts');
export const SRC = await import('./fx-source.ts');
export const MOCK = await import('./fx-source-mock.ts');
export const ST = await import('./fx-storage-core.ts');
export const SCH = await import('./fx-schedule-core.ts');
export const SNAP = await import('./fx-snapshot-core.ts');
export const RC = await import('./trip-rate-core.ts');
export const CUR = await import('../../constants/currencies.ts');

export const NOW = new Date('2026-12-03T12:00:00.000Z');
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const RELAY_URL = 'https://relay.example.invalid/v1/fx/latest';
export const iso = (ms) => new Date(ms).toISOString();

/** 偽の kv：読み書きの回数と中身を持つ */
export function memoryKv(initial = {}) {
  const data = new Map(Object.entries(initial));
  const kv = {
    data,
    gets: 0,
    sets: 0,
    failGet: false,
    failSet: false,
    io: {
      async get(key) {
        kv.gets += 1;
        if (kv.failGet) throw new Error('kv get failed');
        return data.has(key) ? data.get(key) : null;
      },
      async set(key, value) {
        kv.sets += 1;
        if (kv.failSet) throw new Error('kv set failed');
        data.set(key, value);
      },
    },
  };
  return kv;
}

export const CONSENT = { version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' };
export const settingsJson = (over = {}) => JSON.stringify({ consent: CONSENT, periodicUpdate: true, ...over });

/** 中継の応答（200 の本文）。33通貨の値と日付は `now` から作る */
export function relayBody(over = {}, now = NOW) {
  const rates = MOCK.mockPerUsdRates(now);
  return {
    schema: 1,
    base: 'USD',
    provider: 'frankfurter',
    fetched_at: iso(now.getTime() - 5 * 60_000),
    next_update_after: iso(now.getTime() + HOUR),
    status: 'ok',
    rates,
    ...over,
  };
}

/** 偽の fetch：呼び出しを記録し、`handler(url, init, n)` が返す Response（か投げる）を返す。本物のネットワークへは出ない */
export function fakeFetch(handler = () => Response.json(relayBody())) {
  const f = async (url, init) => {
    f.calls.push({ url, init });
    return handler(url, init, f.calls.length);
  };
  f.calls = [];
  return f;
}

export const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** 版 8 の DB（守りを開けて作る。HX-1-GUARD） */
export async function newV8() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  return db;
}
/** 版 7 の DB（守りが閉じた端末＝本番と同じ） */
export async function newV7() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  return db;
}

/** DB の書き込みを数える（`runAsync`・`execAsync`・`withTransactionAsync`） */
export function countWrites(db) {
  const log = { writes: [], reads: 0 };
  for (const name of ['runAsync', 'execAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.writes.push(String(sql));
      return orig(sql, ...rest);
    };
  }
  for (const name of ['getFirstAsync', 'getAllAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.reads += 1;
      return orig(sql, ...rest);
    };
  }
  return log;
}

export const FETCHED = '2026-12-03T11:55:00.000Z';
export const RATE_USD_JPY = 150;
export const autoVal = (local, home, rate = 150, over = {}) => ({
  rate,
  local,
  home,
  date: '2026-12-03',
  provider: 'frankfurter',
  fetchedAt: FETCHED,
  ...over,
});

export async function manualTrip(db, local = 'USD', home = 'JPY', rate = 150, active = true) {
  const id = await T.insertTrip(db, { name: `m-${local}-${home}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: rate });
  if (active) await db.runAsync('UPDATE trips SET is_active = 1 WHERE id = ?', id);
  return id;
}
export async function autoTrip(db, local = 'USD', home = 'JPY', v = autoVal(local, home), active = true) {
  const id = await T.insertTrip(db, { name: `a-${local}-${home}`, budget_jpy: 1000, base_currency: local, target_currency: home, manual_rate: 0, autoRate: v });
  if (active) await db.runAsync('UPDATE trips SET is_active = 1 WHERE id = ?', id);
  else await db.runAsync('UPDATE trips SET is_active = 0 WHERE id = ?', id);
  return id;
}
export const tripRow = (db, id) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);
export const allTrips = (db) => db.getAllAsync('SELECT * FROM trips ORDER BY id');
export const allHistory = (db) => db.getAllAsync('SELECT * FROM conversion_history ORDER BY id');
export const allRates = (db) => db.getAllAsync('SELECT * FROM exchange_rates ORDER BY id');

/** この Build の中継で動くサービスの依存（偽の fetch・偽の kv・本物の DB） */
export function makeDeps({ db, kv, fetch, now = NOW, relayUrl = RELAY_URL, sourceKind = 'relay', userAgent = 'TravelRateCamera/1.0.0', trips, nowFn, available }) {
  const clock = nowFn ?? (() => now);
  const source = SRC.createFxSource(sourceKind, {
    fetch,
    now: clock,
    relayUrl,
    userAgent,
    quotes: CUR.CURRENCY_CODES.filter((c) => c !== 'USD'),
  });
  return SVC.createFxServiceDeps({
    storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: clock }),
    trips: trips ?? ACC.createDbFxTripAccess(db),
    now: clock,
    source,
    available,
  });
}

/** 取得が通る状態の kv（Pro+・同意あり・定期更新 on・状態なし） */
export const readyKv = (extra = {}) => memoryKv({ fx_settings_v1: settingsJson(), ...extra });
