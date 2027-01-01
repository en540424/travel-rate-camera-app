/**
 * W-04 追加：v8 の守り（設計書 §8-3 の最後の項）。`migrateDatabase(db, options?)` は、呼び出し元が `options.allowV8 === true` を渡した時だけ
 * v8 の段（戻せない列14個）へ進む。渡されない・false・true 以外の時は版 7 のまま・v8 の段は1文も書かない。
 * アプリでは `db-provider.native.tsx` が `extra.appVariant === 'dev-isolated'` の時だけ true を渡す（判定は `v8-guard-core.ts` の `isV8Allowed`）。
 *
 * HX-1-GUARD: merge の時に外す。このファイルは、守りといっしょに `feat/i18n-multicurrency` へ入れる時に消す。
 * （v8 の移行そのものは `schema-migration-v8.test.mjs`。そちらは `allowV8: true` を渡して確かめている）
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const S = await import('./schema.ts');
const G = await import('./v8-guard-core.ts');
const T = await import('./queries/trips.ts');
const H = await import('./queries/history.ts');

const { migrateDatabase, V8_COLUMNS } = S;
const TABLES = ['exchange_rates', 'conversion_history', 'trips'];
const V8_NAMES = V8_COLUMNS.map((s) => s.match(/ADD COLUMN (\w+)/)[1]);

/* ───────────── 古い版の DB（手書き） ───────────── */

const V1_TABLES = `
  CREATE TABLE exchange_rates (id INTEGER PRIMARY KEY AUTOINCREMENT, currency TEXT NOT NULL UNIQUE, rate REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE conversion_history (id INTEGER PRIMARY KEY AUTOINCREMENT, currency TEXT NOT NULL, foreign_amount REAL NOT NULL, jpy_amount REAL NOT NULL, rate_used REAL NOT NULL, trip_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
`;
const V2_TRIPS = `CREATE TABLE trips (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, budget_jpy REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'USD', created_at TEXT NOT NULL DEFAULT (datetime('now')), archived_at TEXT);`;
const V3_TRIPS = `
  CREATE TABLE trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, base_currency TEXT NOT NULL DEFAULT 'USD', target_currency TEXT NOT NULL DEFAULT 'JPY',
    manual_rate REAL NOT NULL DEFAULT 0, budget_jpy REAL NOT NULL DEFAULT 0, started_at TEXT, ended_at TEXT, is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), archived_at TEXT
  );
`;
const V3_ALTERS = [
  'ALTER TABLE conversion_history ADD COLUMN is_purchased INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE conversion_history ADD COLUMN purchased_at TEXT',
  'ALTER TABLE conversion_history ADD COLUMN updated_at TEXT',
];
const V7_ALTERS = [
  'ALTER TABLE conversion_history ADD COLUMN memo TEXT',
  'ALTER TABLE conversion_history ADD COLUMN image_uri TEXT',
  'ALTER TABLE conversion_history ADD COLUMN entry_date TEXT',
  'ALTER TABLE conversion_history ADD COLUMN category TEXT',
];

const newDb = () => openExpoSqliteCompat(':memory:');
async function build(db, stage) {
  if (stage === 2) {
    await db.execAsync(V1_TABLES + V2_TRIPS);
    await db.runAsync("INSERT INTO trips (id, name, budget_jpy, currency, created_at) VALUES (1, 'a', 100, 'USD', '2026-01-01 00:00:00')");
  } else {
    await db.execAsync(V1_TABLES + V3_TRIPS);
    for (const sql of V3_ALTERS) await db.execAsync(sql);
    if (stage === 7) for (const sql of V7_ALTERS) await db.execAsync(sql);
    await db.runAsync("INSERT INTO trips (id, name, base_currency, target_currency, manual_rate, budget_jpy, is_active, created_at, updated_at) VALUES (1, 'a', 'USD', 'EUR', 0.5, 10, 1, '2026-01-01 00:00:00', '2026-01-01 00:00:00')");
    await db.runAsync("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, created_at) VALUES (1, 'USD', 1.5, 225, 150, 1, '2026-01-02 00:00:00')");
  }
  await db.execAsync(`PRAGMA user_version = ${stage}`);
}
const versionOf = async (db) => (await db.getFirstAsync('PRAGMA user_version')).user_version;
const infoOf = (db, t) => db.getAllAsync(`PRAGMA table_info(${t})`);
async function snapshot(db) {
  const out = {};
  for (const t of TABLES) out[t] = await db.getAllAsync(`SELECT *, typeof(id) AS tid FROM ${t} ORDER BY id`);
  out.info = { trips: await infoOf(db, 'trips'), conversion_history: await infoOf(db, 'conversion_history') };
  out.master = await db.getAllAsync('SELECT type, name FROM sqlite_master ORDER BY type, name');
  return out;
}
function logged(db) {
  const log = [];
  const w = { ...db };
  for (const n of ['runAsync', 'getFirstAsync', 'getAllAsync', 'execAsync']) {
    w[n] = (sql, ...rest) => {
      log.push(String(sql).trim());
      return db[n](sql, ...rest);
    };
  }
  return { db: w, log };
}
const hasV8Column = async (db) => {
  const names = [...(await infoOf(db, 'trips')), ...(await infoOf(db, 'conversion_history'))].map((c) => c.name);
  return V8_NAMES.some((n) => names.includes(n));
};

/** 守りが閉じている呼び方（渡さない・空・false・true 以外） */
const CLOSED = [
  ['options なし', undefined],
  ['{}', {}],
  ['allowV8: false', { allowV8: false }],
  ['allowV8: undefined', { allowV8: undefined }],
  ['allowV8: 1（true 以外の真）', { allowV8: 1 }],
  ["allowV8: 'true'（文字列）", { allowV8: 'true' }],
  ['allowV8: null', { allowV8: null }],
];

/* ───────────── 判定の純粋関数（鍵は2つ：開発サーバーの appVariant と、Build に埋め込まれた Bundle ID） ───────────── */

const DEV_ID = 'com.estep.travelratecamera.dev';
const PROD_ID = 'com.estep.travelratecamera';
const ODD_VALUES = [undefined, null, '', 'production', 'development', 'Dev-Isolated', 'DEV-ISOLATED', ' dev-isolated', 'dev-isolated ', '\tdev-isolated\n', 'dev_isolated', 'dev-isolated2', 'dev', 0, 1, true, false, NaN, {}, [], ['dev-isolated'], { appVariant: 'dev-isolated' }, () => 'dev-isolated'];
const ODD_IDS = [undefined, null, '', PROD_ID, DEV_ID.toUpperCase(), 'COM.ESTEP.TRAVELRATECAMERA.DEV', ` ${DEV_ID}`, `${DEV_ID} `, `${DEV_ID}\n`, `${DEV_ID}.x`, 'com.estep.travelratecamera.dev2', 'com.estep.travelratecamera.', 'dev-isolated', 0, 1, true, false, NaN, {}, [], [DEV_ID], { bundleIdentifier: DEV_ID }, () => DEV_ID];

test("isV8Allowed：開発サーバーの値が 'dev-isolated'、かつ埋め込みの Bundle ID が .dev の時だけ true。片方だけ・どちらも違う・読めない・別の型・大文字違い・前後の空白・正式の Bundle ID は全部 false", () => {
  equal(G.isV8Allowed('dev-isolated', DEV_ID), true);
  for (const v of ODD_VALUES) equal(G.isV8Allowed(v, DEV_ID), false, `開発サーバーが ${String(v)} なら false`);
  for (const id of ODD_IDS) {
    equal(G.isV8Allowed('dev-isolated', id), false, `埋め込みが ${String(id)} なら false（開発サーバーの値だけでは開かない）`);
    for (const v of ODD_VALUES) equal(G.isV8Allowed(v, id), false, `${String(v)} / ${String(id)}`);
  }
  // 取り違え：appVariant の位置に Bundle ID・Bundle ID の位置に appVariant
  equal(G.isV8Allowed(DEV_ID, 'dev-isolated'), false);
  equal(G.isV8Allowed('dev-isolated'), false, '引数が1つだけ（埋め込みの値が渡されない）でも false');
  equal(G.isV8Allowed(), false);
  equal(G.V8_ALLOWED_APP_VARIANT, 'dev-isolated');
});

test('Bundle ID の定数は1か所（v8-guard-core.ts）で、app.config.js の VARIANTS と dev-plan-override-core の DEV_PLAN_BUNDLE_ID と同じ値・正式の Bundle ID（app.json）とは違う', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const dynamic = require('../../app.config.js');
  const appJson = JSON.parse(readRel('../../app.json')).expo;
  const saved = process.env.TABIRATE_APP_VARIANT;
  process.env.TABIRATE_APP_VARIANT = 'dev-isolated';
  let devConfig;
  try {
    devConfig = dynamic({ config: appJson });
  } finally {
    if (saved === undefined) delete process.env.TABIRATE_APP_VARIANT;
    else process.env.TABIRATE_APP_VARIANT = saved;
  }
  equal(devConfig.ios.bundleIdentifier, G.V8_ALLOWED_BUNDLE_ID);
  equal(devConfig.extra.appVariant, G.V8_ALLOWED_APP_VARIANT);
  const plan = await import('../lib/dev-plan-override-core.ts');
  equal(plan.DEV_PLAN_BUNDLE_ID, G.V8_ALLOWED_BUNDLE_ID);
  equal(appJson.ios.bundleIdentifier, PROD_ID);
  notEqual(G.V8_ALLOWED_BUNDLE_ID, appJson.ios.bundleIdentifier);
  // 文字列の定義は v8-guard-core.ts の1か所だけ（db-provider・schema.ts に直書きしない）
  equal(readRel('./v8-guard-core.ts').split(DEV_ID).length - 1 >= 1, true);
  for (const rel of ['../components/db-provider.native.tsx', './schema.ts']) ok(!stripCode(readRel(rel)).includes(DEV_ID), `${rel} に Bundle ID を直書きしている`);
});

test('isV8VariantMismatch：2つの鍵の判定が食い違う時だけ true（開発の警告用。開閉には使わない）', () => {
  equal(G.isV8VariantMismatch('dev-isolated', DEV_ID), false, '両方合う');
  equal(G.isV8VariantMismatch(undefined, null), false, '両方合わない（読めない）');
  equal(G.isV8VariantMismatch(undefined, PROD_ID), false, '正式のアプリ・普通の開発サーバー');
  equal(G.isV8VariantMismatch('dev-isolated', PROD_ID), true, '正式の Bundle ID のアプリを start:dev-isolated につないだ');
  equal(G.isV8VariantMismatch('dev-isolated', null), true);
  equal(G.isV8VariantMismatch(undefined, DEV_ID), true, '開発専用のアプリを、変数なしの開発サーバーにつないだ');
  equal(G.isV8VariantMismatch('production', DEV_ID), true);
});

test('readEmbeddedBundleId：ネイティブの module の manifest（オブジェクト・JSON の文字列）の ios.bundleIdentifier を取り出す。読めない・形が違う・iOS 以外・例外は全部 null（閉じる）', () => {
  const R = G.readEmbeddedBundleId;
  const manifest = { ios: { bundleIdentifier: DEV_ID } };
  // iOS：オブジェクト／JSON の文字列
  equal(R({ manifest }, 'ios'), DEV_ID);
  equal(R({ manifest: JSON.stringify(manifest) }, 'ios'), DEV_ID);
  equal(R({ manifest: { name: 'x', ios: { bundleIdentifier: PROD_ID, other: 1 } } }, 'ios'), PROD_ID);
  // iOS 以外・platform が文字列でない
  for (const platform of ['android', 'web', 'IOS', 'ios ', '', undefined, null, 1, {}]) equal(R({ manifest }, platform), null, `platform=${String(platform)}`);
  // module が読めない
  for (const mod of [undefined, null, 0, 1, 'string', true, [], () => 1]) equal(R(mod, 'ios'), null, `module=${String(mod)}`);
  // manifest の形が違う
  for (const m of [undefined, null, 0, 1, true, [], '', 'not json', '{', 'null', '1', '[]', '"str"', '{"ios":', '{"ios":null}', '{"ios":[]}', '{"ios":"x"}', '{"ios":{}}', '{"ios":{"bundleIdentifier":1}}', '{}', {}, { ios: null }, { ios: [] }, { ios: 'x' }, { ios: 1 }, { ios: {} }, { ios: { bundleIdentifier: 1 } }, { ios: { bundleIdentifier: null } }]) {
    equal(R({ manifest: m }, 'ios'), null, `manifest=${JSON.stringify(m)}`);
  }
  equal(R({}, 'ios'), null);
  // 最上位の bundleIdentifier は読まない（読むのは ios.bundleIdentifier だけ）：最上位にだけ dev の ID がある → null（閉じる）／最上位に dev・ios に正式 → 正式の値（閉じる）
  equal(R({ manifest: { bundleIdentifier: DEV_ID } }, 'ios'), null);
  equal(R({ manifest: JSON.stringify({ bundleIdentifier: DEV_ID }) }, 'ios'), null);
  equal(R({ manifest: { bundleIdentifier: DEV_ID, ios: { bundleIdentifier: PROD_ID } } }, 'ios'), PROD_ID);
  equal(G.isV8Allowed('dev-isolated', R({ manifest: { bundleIdentifier: DEV_ID, ios: { bundleIdentifier: PROD_ID } } }, 'ios')), false);
  equal(G.isV8Allowed('dev-isolated', R({ manifest: { bundleIdentifier: DEV_ID } }, 'ios')), false);
  // 値そのものは検査しない（大文字違い・前後の空白もそのまま返す。開閉の判定は isV8Allowed が完全一致で行う）
  equal(R({ manifest: { ios: { bundleIdentifier: ` ${DEV_ID}` } } }, 'ios'), ` ${DEV_ID}`);
  // 例外：getter が投げる・Proxy が投げる
  const throwing = {};
  Object.defineProperty(throwing, 'manifest', { get() { throw new Error('boom'); } });
  equal(R(throwing, 'ios'), null);
  equal(R(new Proxy({}, { get() { throw new Error('boom'); } }), 'ios'), null);
  equal(R({ manifest: { get ios() { throw new Error('boom'); } } }, 'ios'), null);
  // 全部を通した判定：片方だけでは開かない
  equal(G.isV8Allowed('dev-isolated', R({ manifest }, 'ios')), true);
  equal(G.isV8Allowed('dev-isolated', R({ manifest: { ios: { bundleIdentifier: PROD_ID } } }, 'ios')), false, '正式の Bundle ID の開発用クライアントを start:dev-isolated につないだ時（サーバーは dev-isolated・埋め込みは正式）');
  equal(G.isV8Allowed('dev-isolated', R({ manifest: { extra: { appVariant: 'dev-isolated' } } }, 'ios')), false, 'extra.appVariant だけでは開かない（Bundle ID を見る）');
  equal(G.isV8Allowed('dev-isolated', R(null, 'ios')), false, 'module が読めない時');
  equal(G.isV8Allowed(undefined, R({ manifest }, 'ios')), false, '開発サーバーの値が無い時');
});

/* ───────────── 守りが閉じている時 ───────────── */

test('守りが閉じている時：v7 の DB は1文も書かれない（流れた SQL は版の読み取りだけ）・版は 7 のまま・列は増えず・行も表も同じ', async () => {
  for (const [label, options] of CLOSED) {
    const raw = newDb();
    await build(raw, 7);
    const before = await snapshot(raw);
    const { db, log } = logged(raw);
    await migrateDatabase(db, options);
    deepEqual(log, ['PRAGMA user_version'], label);
    equal(await versionOf(raw), 7, label);
    equal(await hasV8Column(raw), false, label);
    deepEqual(await snapshot(raw), before, label);
  }
});

test('守りが閉じている時：v2・v3・版0 の DB は v7 まで進んで止まる（v8 の列は無い・版 7）。v2・v3 の既存の値は今までどおり引き継がれる', async () => {
  // 基準：手書きの v7 の列の形
  const ref = newDb();
  await build(ref, 7);
  const v7Info = { trips: await infoOf(ref, 'trips'), conversion_history: await infoOf(ref, 'conversion_history') };

  for (const stage of [2, 3]) {
    const db = newDb();
    await build(db, stage);
    await migrateDatabase(db, { allowV8: false });
    equal(await versionOf(db), 7, `v${stage}`);
    equal(await hasV8Column(db), false, `v${stage}`);
    deepEqual(await infoOf(db, 'trips'), v7Info.trips, `v${stage} trips`);
    deepEqual(await infoOf(db, 'conversion_history'), v7Info.conversion_history, `v${stage} history`);
    const trip = await db.getFirstAsync('SELECT * FROM trips WHERE id = 1');
    equal(trip.name, 'a');
    equal(trip.target_currency, stage === 3 ? 'EUR' : 'JPY');
  }
  const fresh = newDb();
  await migrateDatabase(fresh);
  equal(await versionOf(fresh), 7);
  equal(await hasV8Column(fresh), false);
  deepEqual(await infoOf(fresh, 'trips'), v7Info.trips);
  deepEqual(await infoOf(fresh, 'conversion_history'), v7Info.conversion_history);
});

test('守りが閉じていても、既に v8 の DB には何もしない（壊さない）。版 9 以上も同じ', async () => {
  const db = newDb();
  await build(db, 7);
  await migrateDatabase(db, { allowV8: true });
  equal(await versionOf(db), 8);
  const before = await snapshot(db);
  for (const [label, options] of CLOSED) {
    const { db: w, log } = logged(db);
    await migrateDatabase(w, options);
    deepEqual(log, ['PRAGMA user_version'], label);
  }
  equal(await versionOf(db), 8);
  deepEqual(await snapshot(db), before);
  await db.execAsync('PRAGMA user_version = 9');
  const { db: w9, log: log9 } = logged(db);
  await migrateDatabase(w9, { allowV8: false });
  deepEqual(log9, ['PRAGMA user_version']);
  equal(await versionOf(db), 9);
});

test('守りを開けてもう一度流すと v8 になる（閉じた状態の v7・v2・版0 のどれからも。2回目の閉じた呼び出しは何もしない）', async () => {
  for (const stage of [0, 2, 7]) {
    const db = newDb();
    if (stage !== 0) await build(db, stage);
    await migrateDatabase(db); // 閉じている
    equal(await versionOf(db), 7, `stage ${stage}`);
    await migrateDatabase(db, { allowV8: false });
    equal(await versionOf(db), 7);
    await migrateDatabase(db, { allowV8: true }); // 開ける
    equal(await versionOf(db), 8, `stage ${stage}`);
    const trips = (await infoOf(db, 'trips')).map((c) => c.name);
    const hist = (await infoOf(db, 'conversion_history')).map((c) => c.name);
    const namesOf = (table) => V8_COLUMNS.filter((s) => s.startsWith(`ALTER TABLE ${table} `)).map((s) => s.match(/ADD COLUMN (\w+)/)[1]);
    deepEqual(trips.slice(-12), namesOf('trips')); // 為替の7列＋旅行の色＋表紙の4列
    deepEqual(hist.slice(-6), namesOf('conversion_history')); // 出所の4列＋H-X18 の2列
    equal(namesOf('trips').length + namesOf('conversion_history').length, V8_NAMES.length);
    equal(trips.length, 24);
    equal(hist.length, 20);
  }
});

test('守りが閉じた v7 の DB でも、この branch のコード（旅行の作成・更新・記録の保存）が v8 の列を書かずに今までどおり読み書きできる', async () => {
  const db = newDb();
  await migrateDatabase(db);
  equal(await versionOf(db), 7);
  const id = await T.insertTrip(db, { name: 't', budget_jpy: 1, base_currency: 'USD', manual_rate: 150, target_currency: 'EUR' });
  await T.updateTrip(db, id, { name: 'u', manual_rate: 151 });
  await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: id }, 'memo', undefined, true, 'food');
  const trip = await T.getTripById(db, id);
  equal(trip.name, 'u');
  equal(trip.target_currency, 'EUR');
  equal((await H.getHistory(db, 10)).length, 1);
  equal(await H.getHistoryCountForTrip(db, id), 1);
  deepEqual(Object.keys(trip).filter((k) => V8_NAMES.includes(k)), []);
  equal(await versionOf(db), 7);
});

/* ───────────── 守りがあること ───────────── */

const readRel = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // CRLF の checkout でも同じに読む
const stripCode = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

test('HX-1-GUARD（feat/i18n-multicurrency へ入れる時に、守りとこのテストを外す）：守りがあること（schema.ts の条件・アプリの呼び出し元の守りの行を完全一致で・expo を import しない・印）', () => {
  const schema = stripCode(readRel('./schema.ts'));
  // v8 の段は allowV8 === true の時だけ
  ok(schema.includes('if (currentVersion <= 8 && options?.allowV8 === true) {'), 'schema.ts の v8 の段に守りが無い');
  equal((schema.match(/migrateToV8\(db, currentVersion\)/g) ?? []).length, 1, 'migrateToV8 を呼ぶ所は守りの中の1か所だけ');
  ok(/export function migrateDatabase\(db: SQLiteDatabase, options\?: MigrateOptions\)/.test(schema));
  // schema.ts・判定の core は expo の物を import しない
  for (const [name, code] of [['schema.ts', schema], ['v8-guard-core.ts', stripCode(readRel('./v8-guard-core.ts'))]]) {
    ok(!/from ['"](expo-constants|react-native|expo)[^'"]*['"]/.test(code.replace(/from 'expo-sqlite'/g, '')), `${name} が expo の物を import している`);
    ok(!/expo-constants|Constants/.test(code), `${name} が Constants を参照している`);
  }
  // アプリの呼び出し元：守りの行を完全一致で（`|| true`・`|| __DEV__`・`!isV8Allowed`・直接の migrateToV8・allowV8: true の固定を通さない）
  const lines = stripCode(readRel('../components/db-provider.native.tsx')).split('\n').map((l) => l.trim()).filter(Boolean);
  const mustHave = [
    "import Constants from 'expo-constants';",
    "import { requireOptionalNativeModule } from 'expo';",
    "import { Platform } from 'react-native';",
    "import { isV8Allowed, isV8VariantMismatch, readEmbeddedBundleId } from '@/db/v8-guard-core';",
    'function loadEmbeddedBundleId(): string | null {',
    "return readEmbeddedBundleId(requireOptionalNativeModule('ExponentConstants'), Platform.OS);",
    'const SERVER_VARIANT: unknown = Constants.expoConfig?.extra?.appVariant;',
    'const EMBEDDED_BUNDLE_ID: string | null = loadEmbeddedBundleId();',
    'const ALLOW_V8: boolean = isV8Allowed(SERVER_VARIANT, EMBEDDED_BUNDLE_ID);',
    'if (__DEV__ && isV8VariantMismatch(SERVER_VARIANT, EMBEDDED_BUNDLE_ID)) {',
    'await migrateDatabase(db, { allowV8: ALLOW_V8 });',
    '<SQLiteProvider databaseName="travelrate.db" onInit={onInit}>',
  ];
  for (const l of mustHave) ok(lines.includes(l), `db-provider.native.tsx に守りの行が無い: ${l}`);
  const code = lines.join('\n');
  // ALLOW_V8 の出てよい所：定義・渡す所・開発のログの2か所だけ（別の使い方・上書きを通さない）
  const rest = code
    .replace('const ALLOW_V8: boolean = isV8Allowed(SERVER_VARIANT, EMBEDDED_BUNDLE_ID);', '')
    .replace('await migrateDatabase(db, { allowV8: ALLOW_V8 });', '')
    .split("${ALLOW_V8 ? '開' : '閉'}").join('');
  ok(!rest.includes('ALLOW_V8'), 'ALLOW_V8 が想定の所以外にある');
  equal((code.match(/allowV8/g) ?? []).length, 1);
  // 埋め込みの Bundle ID を読む関数は、失敗したら null（開く値を返さない）
  const fnBlock = code.match(/function loadEmbeddedBundleId[\s\S]*?\n\}\n\}\n/);
  ok(fnBlock, 'loadEmbeddedBundleId が見つからない');
  equal(
    fnBlock[0],
    "function loadEmbeddedBundleId(): string | null {\ntry {\nreturn readEmbeddedBundleId(requireOptionalNativeModule('ExponentConstants'), Platform.OS);\n} catch {\nreturn null;\n}\n}\n",
  );
  // 開発専用の版のログ：onInit の中で、移行の後に、`__DEV__` の時だけ（本番の Build では出ない）
  const onInitBlock = code.match(/const onInit = async \(db: SQLiteDatabase\) => \{[\s\S]*?\n\};\n/);
  ok(onInitBlock, 'onInit が見つからない');
  const infoAt = onInitBlock[0].indexOf('console.info');
  ok(onInitBlock[0].indexOf('await migrateDatabase(db, { allowV8: ALLOW_V8 });') >= 0 && onInitBlock[0].indexOf('await migrateDatabase') < onInitBlock[0].indexOf('if (__DEV__) {'), '移行の後に出す');
  ok(onInitBlock[0].indexOf('if (__DEV__) {') < infoAt, 'console.info は if (__DEV__) の中');
  equal((code.match(/console\.info/g) ?? []).length, 2, 'console.info は try と catch の2か所だけ');
  equal((code.match(/\[HX-1 guard\] DB の版 = /g) ?? []).length, 2);
  ok(onInitBlock[0].endsWith('}\n};\n'), '__DEV__ の if は onInit の最後で閉じる（その後に本番でも走る処理が無い）');
  equal((code.match(/isV8Allowed\(/g) ?? []).length, 1);
  equal((code.match(/console\.warn/g) ?? []).length, 1, '警告は1か所');
  ok(!/migrateToV8|__unsafeNoWarnManifest|__rawManifest_TEST|\bConstants\.manifest/.test(code), '直に移行を呼ぶ／開発サーバーの値で上書きされる読み方');
  ok(!/\|\||&&\s*true|!\s*isV8Allowed/.test(code.replace('if (__DEV__ && isV8VariantMismatch', '')), '守りの行に || や否定');
  // 印：merge の時に外す箇所が grep で見つかる
  for (const rel of ['./schema.ts', './v8-guard-core.ts', '../components/db-provider.native.tsx']) {
    ok(readRel(rel).includes('HX-1-GUARD: merge の時に外す'), `${rel} に HX-1-GUARD の印が無い`);
  }
});

const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
function listNonTestSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) listNonTestSources(full, out);
    else if (SOURCE_FILE.test(name) && !/\.test\.mjs$/.test(name)) out.push(full);
  }
  return out;
}

test('HX-1-GUARD（feat/i18n-multicurrency へ入れる時に、守りとこのテストを外す）：`allowV8`・`migrateToV8` を使うのは schema.ts と db-provider.native.tsx（allowV8 だけ）だけ（src・tools・scripts・modules の全体。テストは除く）', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const files = ['src', 'tools', 'scripts', 'modules'].flatMap((d) => listNonTestSources(join(root, d)));
  ok(files.length > 100, `走査したファイルが少なすぎる: ${files.length}`);
  // 公開前の検査は、守りの名前を文字として探すだけ（使わない）。その 1 つの式だけを除いて見る
  const CHECKER = 'scripts/release/release-lib.mjs';
  const NAMES = '/HX-1-GUARD|ALLOW_V8|isV8Allowed|allowV8|v8-guard-core/.test(source.read(guard))';
  equal(readFileSync(join(root, CHECKER), 'utf8').split(NAMES).length, 2, '公開前の検査の式が 1 つ');
  const codeOf = (f) => {
    const src = readFileSync(f, 'utf8');
    return stripCode(relative(root, f).replace(/\\/g, '/') === CHECKER ? src.replace(NAMES, '') : src);
  };
  const hits = (re) =>
    files
      .filter((f) => re.test(codeOf(f)))
      .map((f) => relative(root, f).replace(/\\/g, '/'))
      .sort();
  deepEqual(hits(/\bmigrateToV8\b/), ['src/db/schema.ts']);
  deepEqual(hits(/\ballowV8\b/), ['src/components/db-provider.native.tsx', 'src/db/schema.ts']);
  // v8 の段を通す呼び出し（migrateDatabase に options を渡す）はアプリの1か所だけ
  deepEqual(hits(/migrateDatabase\(\w+, \{/), ['src/components/db-provider.native.tsx']);
  // 判定の core を import するのも db-provider だけ
  deepEqual(hits(/v8-guard-core/), ['src/components/db-provider.native.tsx']);
});
