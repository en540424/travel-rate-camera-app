/**
 * AW-03 の残り・AW-10：生成物（`Localizable.xcstrings`・見本の JSON）が、作り直しても差が無い。13 言語がそろう。
 * Xcode が `.xcstrings` を読む事は見ない。
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import { test } from 'node:test';

const { APP_LANGUAGES, DICTIONARIES } = await import('../../../scripts/apple/strings-lib.mjs');
const { buildAppleStrings, TARGET_KEYS } = await import('../../../scripts/apple/gen-strings.mjs');
const { buildFixtures, FIXTURES_DIR, OPS } = await import('../../../scripts/apple/gen-fixtures.mjs');
const { NATIVE_DICT_KEYS } = await import('./apple-labels-core.ts');
const { APPLE_COMPANION } = await import('../../config/apple-companion.ts');

const ROOT = new URL('../../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8').replace(/\r\n/g, '\n');

test('文字：作り直して差が無い・13 言語・差し込みは辞書のまま', () => {
  const built = buildAppleStrings();
  assert.deepEqual(Object.keys(built), ['widgets', 'watch', 'watch-widgets'].map((t) => `targets/${t}/Localizable.xcstrings`));
  for (const [file, text] of Object.entries(built)) {
    assert.equal(read(file), text, `${file}：node scripts/apple/gen-strings.mjs で作り直す`);
    for (const [key, entry] of Object.entries(JSON.parse(text).strings)) {
      assert.deepEqual(Object.keys(entry.localizations), [...APP_LANGUAGES], key);
      for (const lang of APP_LANGUAGES) assert.equal(entry.localizations[lang].stringUnit.value, DICTIONARIES[lang][key], `${lang} ${key}`);
    }
  }
});

test('文字：apple.* はどれかの target に入る・Swift の鍵の一覧と target の鍵の全部が同じ', () => {
  const all = [...new Set(Object.values(TARGET_KEYS).flat())].sort();
  for (const key of NATIVE_DICT_KEYS) assert.ok(all.includes(key), key);
  const swift = read('apple-shared/Logic/TabirateDisplay.swift').match(/enum TabirateStringKey[^\n]*\{\n([\s\S]*?)\n\}/)[1];
  assert.deepEqual([...swift.matchAll(/= "([^"]+)"/g)].map((m) => m[1]).sort(), all);
});

test('見本：作り直して差が無い・余りが無い', () => {
  const built = buildFixtures();
  for (const [file, text] of Object.entries(built)) assert.equal(read(file), text, `${file}：node scripts/apple/gen-fixtures.mjs で作り直す`);
  assert.deepEqual(fs.readdirSync(new URL(`${FIXTURES_DIR}/`, ROOT)).sort(), Object.keys(built).map((f) => f.slice(FIXTURES_DIR.length + 1)).sort());
});

test('見本の中身：狙った状態になっている（上限ちょうど・削り・locked は空・空・ack・新しい版・壊れ・大きさ）', () => {
  const f = (n) => JSON.parse(read(`${FIXTURES_DIR}/${n}.json`));
  const limits = f('widget-count-limits-ja');
  assert.deepEqual([limits.events.length, limits.reminders.length, limits.packing.items.length, limits.shopping.items.length],
    [APPLE_COMPANION.widgetMaxEvents, APPLE_COMPANION.widgetMaxReminders, APPLE_COMPANION.widgetMaxListItems, APPLE_COMPANION.widgetMaxListItems]);
  const big = f('watch-count-limits-ja');
  assert.equal(big.totals.packing.total, APPLE_COMPANION.watchMaxListItems);
  assert.ok(big.trimmed.packing);
  assert.ok(Buffer.byteLength(read(`${FIXTURES_DIR}/watch-count-limits-ja.json`)) <= APPLE_COMPANION.watchMaxBytes);
  for (const n of ['widget-upsell-en', 'widget-read-only-de', 'widget-hidden-ja', 'watch-read-only-ja']) {
    const s = f(n);
    assert.ok(s.locked && s.validUntil === null && s.events.length === 0 && s.trip === null, n);
  }
  assert.ok(!f('watch-empty-ja').locked && f('watch-empty-ja').events.length === 0);
  assert.deepEqual(f('watch-ack-ja').ack.map((a) => a.result).sort(), ['applied', 'missing', 'stale']);
  assert.deepEqual(f('watch-ack-ja').ack.map((a) => a.opId).sort(), OPS.map((o) => o.opId).sort());
  assert.equal(f('widget-newer-version').version, 2);
  assert.throws(() => f('widget-broken'));
});
