/**
 * HD-02・I-5：`trips`・`conversion_history`・`exchange_rates` の id は再び使われない（`AUTOINCREMENT`）。
 * 完全削除は「確認の時の最大の id」を境目にするので、id が再利用されると後から作った物を聞かずに消す。
 *
 * **表を作り直す migration（`DROP TABLE`・`RENAME`）を足す時は、`sqlite_sequence` の `seq` を引き継ぐ事。**
 * 最大の id の行が消えた後に v3 と同じ形（コピーして古い表を DROP）で作り直すと、id が再利用される。
 * 今ある v3 の作り直しは `seq` を引き継がない。ただし版 3 未満の DB でだけ流れ、完全削除が動くのは最新の版へ移行した後なので通らない。
 */
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('./schema.ts');

const code = readFileSync(new URL('./schema.ts', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
const count = (re) => (code.match(re) ?? []).length;

const SEQ_MESSAGE =
  '表を作り直す migration が増えた。作り直す時は sqlite_sequence の seq を引き継ぐ事（id が再利用されると、完全削除が後から作った物を消す）';

test('静的：schema.ts の DROP TABLE・RENAME の数は v3 の作り直しの分だけ', () => {
  equal(count(/\bDROP\s+TABLE\b/gi), 2, SEQ_MESSAGE);
  equal(count(/\bRENAME\b/gi), 1, SEQ_MESSAGE);
  equal(count(/sqlite_sequence/gi), 0, 'sqlite_sequence に触らない');
  equal(count(/\bVACUUM\b/gi), 0);
});

test('静的：3 表の id は INTEGER PRIMARY KEY AUTOINCREMENT（trips は v2 と v3 の 2 つの定義）', () => {
  const defs = [...code.matchAll(/CREATE TABLE(?: IF NOT EXISTS)? (\w+) \(\s*id\s+INTEGER PRIMARY KEY AUTOINCREMENT/g)].map(
    (m) => m[1],
  );
  equal(defs.sort().join(), 'conversion_history,exchange_rates,trips,trips');
  equal(count(/CREATE TABLE/g), 4);
});

const TABLES = {
  trips: "INSERT INTO trips (name) VALUES ('t')",
  conversion_history:
    "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used) VALUES ('USD', 1, 1, 1)",
  exchange_rates: 'INSERT INTO exchange_rates (currency, rate) VALUES (hex(randomblob(8)), 1)',
};

for (const [from, to] of [[false, false], [false, true], [true, true]]) {
  for (const [label, where] of [['最大の id の行', 'id = 3'], ['全部の行', '1']]) {
    test(`版 ${from ? 8 : 7} で${label}を消した後に migration（allowV8=${to}）を流しても、次の id は前より大きい`, async () => {
      const db = openExpoSqliteCompat(':memory:');
      await migrateDatabase(db, { allowV8: from });
      for (const insert of Object.values(TABLES)) for (let i = 0; i < 3; i++) await db.runAsync(insert);
      for (const table of Object.keys(TABLES)) await db.runAsync(`DELETE FROM ${table} WHERE ${where}`);
      await migrateDatabase(db, { allowV8: to });
      equal((await db.getFirstAsync('PRAGMA user_version')).user_version, to ? 8 : 7);
      for (const [table, insert] of Object.entries(TABLES)) {
        const { lastInsertRowId } = await db.runAsync(insert);
        ok(lastInsertRowId > 3, `${table}: ${lastInsertRowId}`);
      }
    });
  }
}
