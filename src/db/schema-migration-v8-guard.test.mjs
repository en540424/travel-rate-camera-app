/**
 * W-04 追加：v8 の守り（設計書 §8-3 の最後の項）。`migrateDatabase(db, options?)` は、呼び出し元が `options.allowV8 === true` を渡した時だけ
 * v8 の段（戻せない列11個）へ進む。渡されない・false・true 以外の時は版 7 のまま・v8 の段は1文も書かない。
 * アプリでは `db-provider.native.tsx` が `extra.appVariant === 'dev-isolated'` の時だけ true を渡す（判定は `v8-guard-core.ts` の `isV8Allowed`）。
 *
 * HX-1-GUARD: merge の時に外す。このファイルは、守りといっしょに `feat/i18n-multicurrency` へ入れる時に消す。
 * （v8 の移行そのものは `schema-migration-v8.test.mjs`。そちらは `allowV8: true` を渡して確かめている）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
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

/* ───────────── 判定の純粋関数（鍵は2つ：開発サーバーの値と、Build に埋め込まれた値） ───────────── */

const ODD_VALUES = [undefined, null, '', 'production', 'development', 'testflight-proplus-qa', 'preview', 'Dev-Isolated', 'DEV-ISOLATED', ' dev-isolated', 'dev-isolated ', '\tdev-isolated\n', 'dev_isolated', 'dev-isolated2', 'dev', 0, 1, true, false, NaN, {}, [], ['dev-isolated'], { appVariant: 'dev-isolated' }, () => 'dev-isolated'];

test("isV8Allowed：両方が 'dev-isolated' の時だけ true。片方だけ・どちらも違う・読めない（undefined）・別の型・空文字・大文字違い・前後の空白は全部 false", () => {
  equal(G.isV8Allowed('dev-isolated', 'dev-isolated'), true);
  for (const v of ODD_VALUES) {
    equal(G.isV8Allowed('dev-isolated', v), false, `埋め込みが ${String(v)} なら false（開発サーバーの値だけでは開かない）`);
    equal(G.isV8Allowed(v, 'dev-isolated'), false, `開発サーバーが ${String(v)} なら false`);
    for (const w of ODD_VALUES) equal(G.isV8Allowed(v, w), false, `${String(v)} / ${String(w)}`);
  }
  equal(G.isV8Allowed('dev-isolated'), false, '引数が1つだけ（埋め込みの値が渡されない）でも false');
  equal(G.isV8Allowed(), false);
  equal(G.V8_ALLOWED_APP_VARIANT, 'dev-isolated');
});

test('isV8VariantMismatch：2つの値が違う時だけ true（開発の警告用。開閉には使わない）', () => {
  equal(G.isV8VariantMismatch('dev-isolated', undefined), true);
  equal(G.isV8VariantMismatch(undefined, 'dev-isolated'), true);
  equal(G.isV8VariantMismatch('dev-isolated', 'production'), true);
  equal(G.isV8VariantMismatch('dev-isolated', 'dev-isolated'), false);
  equal(G.isV8VariantMismatch(undefined, undefined), false, '正式の Bundle ID のアプリ・開発サーバーも同じ（どちらも印なし）なら警告しない');
  equal(G.isV8VariantMismatch(null, undefined), true);
});

test('readEmbeddedAppVariant：ネイティブの module の manifest（オブジェクト・JSON の文字列）から extra.appVariant を取り出す。読めない・形が違う・例外は全部 undefined（閉じる）', () => {
  const R = G.readEmbeddedAppVariant;
  // iOS：オブジェクト
  equal(R({ manifest: { extra: { appVariant: 'dev-isolated' } } }), 'dev-isolated');
  equal(R({ manifest: { name: 'x', extra: { appVariant: 'production', other: 1 } } }), 'production');
  // Android：JSON の文字列
  equal(R({ manifest: JSON.stringify({ extra: { appVariant: 'dev-isolated' } }) }), 'dev-isolated');
  // 値は検査せずそのまま返す（開閉の判定は isV8Allowed）
  equal(R({ manifest: { extra: { appVariant: 1 } } }), 1);
  // 読めない・形が違う
  for (const mod of [undefined, null, 0, 1, 'string', true, [], () => 1]) equal(R(mod), undefined, `module=${String(mod)}`);
  for (const manifest of [undefined, null, 0, 1, true, [], '', 'not json', '{', 'null', '1', '[]', '"str"', '{"extra":', '{"extra":null}', '{"extra":[]}', '{"extra":"x"}', '{}', { }, { extra: null }, { extra: [] }, { extra: 'x' }, { extra: 1 }, []]) {
    equal(R({ manifest }), undefined, `manifest=${JSON.stringify(manifest)}`);
  }
  equal(R({}), undefined);
  equal(R({ manifest: { extra: {} } }), undefined);
  // 例外：getter が投げる・JSON.parse が投げる
  const throwing = {};
  Object.defineProperty(throwing, 'manifest', { get() { throw new Error('boom'); } });
  equal(R(throwing), undefined);
  equal(R(new Proxy({}, { get() { throw new Error('boom'); } })), undefined);
  const extraThrows = { manifest: { get extra() { throw new Error('boom'); } } };
  equal(R(extraThrows), undefined);
  // 全部を通した判定：片方だけでは開かない
  equal(G.isV8Allowed('dev-isolated', R({ manifest: { extra: { appVariant: 'dev-isolated' } } })), true);
  equal(G.isV8Allowed('dev-isolated', R({ manifest: { extra: {} } })), false, '正式の Bundle ID の開発用クライアントを start:dev-isolated につないだ時（サーバーは dev-isolated・埋め込みは印なし）');
  equal(G.isV8Allowed('dev-isolated', R(null)), false, 'module が読めない時');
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
    deepEqual(trips.slice(-7), V8_NAMES.slice(0, 7));
    deepEqual(hist.slice(-4), V8_NAMES.slice(7));
    equal(trips.length, 19);
    equal(hist.length, 18);
  }
});

test('守りが閉じた v7 の DB でも、この branch のコード（v8 の列を使う SQL は1つも無い）が今までどおり読み書きできる', async () => {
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
  ok(schema.includes('if (currentVersion < 8 && options?.allowV8 === true) {'), 'schema.ts の v8 の段に守りが無い');
  equal((schema.match(/migrateToV8\(db\)/g) ?? []).length, 1, 'migrateToV8 を呼ぶ所は守りの中の1か所だけ');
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
    "import { isV8Allowed, isV8VariantMismatch, readEmbeddedAppVariant } from '@/db/v8-guard-core';",
    "return readEmbeddedAppVariant(requireOptionalNativeModule('ExponentConstants'));",
    'const SERVER_VARIANT: unknown = Constants.expoConfig?.extra?.appVariant;',
    'const EMBEDDED_VARIANT: unknown = loadEmbeddedVariant();',
    'const ALLOW_V8: boolean = isV8Allowed(SERVER_VARIANT, EMBEDDED_VARIANT);',
    'if (__DEV__ && isV8VariantMismatch(SERVER_VARIANT, EMBEDDED_VARIANT)) {',
    'const onInit = (db: SQLiteDatabase) => migrateDatabase(db, { allowV8: ALLOW_V8 });',
    '<SQLiteProvider databaseName="travelrate.db" onInit={onInit}>',
  ];
  for (const l of mustHave) ok(lines.includes(l), `db-provider.native.tsx に守りの行が無い: ${l}`);
  const code = lines.join('\n');
  equal((code.match(/ALLOW_V8/g) ?? []).length, 2, 'ALLOW_V8 は「定義」と「渡す所」の2か所だけ');
  equal((code.match(/allowV8/g) ?? []).length, 1);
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
  const hits = (re) =>
    files
      .filter((f) => re.test(stripCode(readFileSync(f, 'utf8'))))
      .map((f) => relative(root, f).replace(/\\/g, '/'))
      .sort();
  deepEqual(hits(/\bmigrateToV8\b/), ['src/db/schema.ts']);
  deepEqual(hits(/\ballowV8\b/), ['src/components/db-provider.native.tsx', 'src/db/schema.ts']);
  // v8 の段を通す呼び出し（migrateDatabase に options を渡す）はアプリの1か所だけ
  deepEqual(hits(/migrateDatabase\(\w+, \{/), ['src/components/db-provider.native.tsx']);
  // 判定の core を import するのも db-provider だけ
  deepEqual(hits(/v8-guard-core/), ['src/components/db-provider.native.tsx']);
});
