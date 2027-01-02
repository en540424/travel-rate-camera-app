/**
 * シミュレーターで開いて確かめる台本（tools/native-check/standalone-launch.sh）の中身の検査。Mac でしか動かないので、
 * SQL は本物の移行（migrateDatabase・版 8）で作った DB に流し、確かめの順と、違う時に止まる事は文で見る。
 */
import { equal, match, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const { assignTripColorsOnStartup } = await import('../db/queries/trip-color.ts');

const SH = readFileSync(new URL('../../tools/native-check/standalone-launch.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^\s*#.*$/gm, '');
const INSERTS = [...SH.matchAll(/^sqlite3 "\$\{DB\}" "(INSERT [^"]+)"$/gm)].map((m) => m[1]);
/** 確かめの行：題・SQL・合う値 */
const CHECKS = [...SH.matchAll(/^same "([^"]+)" "\$\(sqlite3 "\$\{DB\}" ["']([^"\n]+?)["']\)" (\d+)$/gm)].map((m) => ({ title: m[1], sql: m[2], want: Number(m[3]) }));

test('台本の SQL が、版 8 の本物の形で通り、入れた物が在る時だけ合う', async () => {
  const db = openExpoSqliteCompat(':memory:');
  const got = async (c) => Number(Object.values(await db.getFirstAsync(c.sql))[0]);
  equal(INSERTS.length, 2);
  equal(CHECKS.length, 5);
  const [version, columns, trip, record, painted] = CHECKS;
  equal(await got(version), 0);
  await migrateDatabase(db, { allowV8: false });
  ok((await got(version)) !== version.want && (await got(columns)) !== columns.want, '守りが閉じた時は、合格にならない');
  await migrateDatabase(db, { allowV8: true });
  for (const c of [version, columns]) equal(await got(c), c.want, c.title);
  for (const sql of INSERTS) await db.execAsync(sql);
  for (const c of [trip, record]) equal(await got(c), c.want, c.title);
  equal(await got(painted), 0, '色は、アプリを開いた時に付く');
  await assignTripColorsOnStartup(db);
  equal(await got(painted), painted.want, painted.title);
  await db.execAsync('UPDATE trips SET cover_photo = NULL');
  equal(await got(trip), 0, '表紙が消えたら合わない');
  await db.execAsync('DELETE FROM conversion_history; DELETE FROM trips');
  for (const c of [trip, record, painted]) equal(await got(c), 0, c.title);
});

test('台本の順と止まり方：入れる → 開く → 版と欄 → 中身を入れる → 消さずに上から入れる → 開く → 全部が残る。違えば 1 で終わる', () => {
  const order = [
    'xcrun simctl install "${DEV}" "${APP}"\nopen_and_wait 1回目', 'same "DB が版 8"', 'same "表紙と色の欄が在る"', '> "${DATA}/Documents/photos/standalone-check.jpg"', 'INSERT INTO trips', 'INSERT INTO conversion_history',
    'xcrun simctl install "${DEV}" "${APP}"\nopen_and_wait 上から入れ直した後\nDATA=$(xcrun simctl get_app_container "${DEV}" "${BID}" data)\nDB=$(find "${DATA}" -name travelrate.db | head -1)',
    'same "上から入れ直しても、旅行と表紙が残る"', 'same "上から入れ直しても、記録が残る"', 'same "写真のファイルが残る" "$(cat "${DATA}/Documents/photos/standalone-check.jpg")" standalone-check', 'same "その旅行に色が付いた',
  ];
  let at = -1;
  for (const text of order) {
    const next = SH.indexOf(text, at + 1);
    ok(next > at, text);
    at = next;
  }
  match(SH, /^same\(\) \{\n {2}\[ "\$\{2\}" = "\$\{3\}" \] \|\| \{ echo "[^"]+"; exit 1; \}$/m);
  match(SH, /^ {4}kill -0 "\$\{PID\}" 2>\/dev\/null \|\| \{\n[\s\S]*?\n {6}exit 1\n {4}\}$/m);
  match(SH, /for _ in \$\(seq 1 25\); do\n {4}sleep 1$/m);
});
