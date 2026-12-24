// `scripts/web-check/`（PP-19）の純粋な部分の試験。ブラウザは使わない
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  BROWSER_LOCALES, NOT_FOUND_KEYS, exitCodeOf, findRawKeys, parseArgs, partOf, routeFiles, screenMismatch, summarize,
} from '../../scripts/web-check/core.mjs';
import { APP_LANGUAGES, DICTIONARIES, PROPLUS_LIMITS, resolveAppLanguage } from '../../scripts/web-check/load.mjs';
import { SCREENS, UNSUPPORTED } from '../../scripts/web-check/screens.mjs';
import { NAMES, buildSeed } from '../../scripts/web-check/seed.mjs';

const files = routeFiles(readdirSync(new URL('../app/proplus/', import.meta.url)));
const none = { missing: [], extra: [], duplicate: [] };

test('画面の表は src/app/proplus/ と一致する（足した画面・消した画面は食い違いになる）', () => {
  deepEqual(screenMismatch(files, SCREENS, UNSUPPORTED), none);
  deepEqual(screenMismatch([...files, 'new-screen'], SCREENS, UNSUPPORTED).missing, ['new-screen']);
  deepEqual(screenMismatch(files.filter((f) => f !== 'notes'), SCREENS, UNSUPPORTED).extra, ['notes']);
  deepEqual(screenMismatch(files, [...SCREENS, SCREENS[0]], UNSUPPORTED).duplicate, [SCREENS[0].name]);
  deepEqual(routeFiles(['_layout.tsx', 'a.tsx', 'a.web.tsx', 'a.test.mjs', 'b.ts']), ['a', 'b']);
});

test('題のキーは _layout の題と同じ・辞書のキーは全部ある', () => {
  const layout = readFileSync(new URL('../app/proplus/_layout.tsx', import.meta.url), 'utf8');
  const titles = new Map([...layout.matchAll(/name="([^"]+)" options=\{\{ title: t\('([^']+)'\)/g)].map((m) => [m[1], m[2]]));
  for (const s of SCREENS) {
    equal(s.titleKey, titles.get(s.file) ?? null, s.name);
    // 題は `_layout` が出すので、題だけでは本体が描けたか分からない
    ok(s.expect.length > 0, `${s.name}: expect が空`);
    const keys = [s.titleKey, ...s.expect.map((e) => e.key)].filter(Boolean);
    for (const key of keys) ok(Object.hasOwn(DICTIONARIES.ja, key), `${s.name}: ${key}`);
  }
  for (const key of [...NOT_FOUND_KEYS, 'proplus.ui.loading']) ok(Object.hasOwn(DICTIONARIES.ja, key), key);
});

test('13 言語のブラウザの locale は、アプリの決め方でその言語になる', () => {
  deepEqual(Object.keys(BROWSER_LOCALES), [...APP_LANGUAGES]);
  for (const lang of APP_LANGUAGES) equal(resolveAppLanguage([BROWSER_LOCALES[lang]]), lang);
});

test('見本：Pro+ の形の検査を通る（通らなければ buildSeed が投げる）・開く id の行がある・長い名前は上限の中', () => {
  const { proplus, storage, trips } = buildSeed(new Date(2026, 11, 24));
  const ids = new Set(Object.values(proplus).filter(Array.isArray).flat().map((r) => r.id));
  for (const s of SCREENS) {
    if (s.query.id) ok(ids.has(s.query.id), s.name);
    if (s.query.tripId) ok(trips.some((t) => String(t.id) === s.query.tripId), s.name);
  }
  deepEqual(Object.keys(storage).sort(), ['travelrate:history', 'travelrate:home_currency_v1', 'travelrate:proplus_v2', 'travelrate:rates', 'travelrate:trips']);
  for (const [kind, n] of Object.entries(NAMES)) ok([...n.long].length >= 30, `${kind} の長い名前`);
  ok([...NAMES.place.long].length <= 60);
  for (const kind of ['event', 'note', 'packing', 'shopping', 'reminder', 'attachment']) ok([...NAMES[kind].long].length <= PROPLUS_LIMITS.listItemTitleMax, kind);
});

const opts = { languages: APP_LANGUAGES, screens: SCREENS.map((s) => s.name) };

test('引数：省くと全部・絞れる・打ち間違いは投げる', () => {
  const all = parseArgs([], opts);
  deepEqual([all.langs.length, all.widths, all.screens.length, all.part, all.limitMs, all.shots], [13, [320, 393], SCREENS.length, null, 55000, false]);
  const some = parseArgs(['--lang', 'en,ja', '--width', '393', '--screens', 'notes,lists', '--part', '2/3', '--shots', '--dist', 'd', '--out', 'o'], opts);
  deepEqual([some.langs, some.widths, some.screens, some.part, some.shots, some.dist, some.out], [['ja', 'en'], [393], ['notes', 'lists'], { index: 2, of: 3 }, true, 'd', 'o']);
  for (const bad of [['--lang', 'jp'], ['--width', '400'], ['--screens', ''], ['--part', '4/3'], ['--part', '0/3'], ['--limit-ms', 'x'], ['--screen', 'notes'], ['--lang']]) {
    throws(() => parseArgs(bad, opts), undefined, bad.join(' '));
  }
});

test('分けた物を合わせると全部（重なり・漏れなし）', () => {
  const names = SCREENS.map((s) => s.name);
  const parts = [1, 2, 3].flatMap((index) => partOf(names, { index, of: 3 }));
  deepEqual([...parts].sort(), [...names].sort());
});

test('訳されていないキーと埋まっていない {名前} を拾う・URL は拾わない', () => {
  const keys = new Set(['proplus.map.add']);
  deepEqual(findRawKeys('A proplus.map.add B {count} https://example.com/a.b', keys), ['proplus.map.add', '{count}']);
  deepEqual(findRawKeys('example.com v1.2', keys), []);
});

const row = (lang, screen, o = {}) => ({
  lang, width: 393, screen, at: 1, build: 'a', crashed: [], notFound: [], external: [], missing: [], wrongPath: null, rawKeys: [], overflow: [], clipped: [], ...o,
});
const matrix = { langs: ['ja', 'en'], widths: [393], screens: ['notes', 'lists'] };

test('まとめ：新しい方を使う・流していない組は未実施（合格にしない）', () => {
  const s = summarize([row('ja', 'notes', { at: 2 }), row('ja', 'notes', { at: 1, crashed: ['x'] }), row('ja', 'lists', { overflow: [{}] })], matrix);
  deepEqual([s.total, s.passed, s.failed, s.notRun.length, s.mixedBuilds], [4, 1, [{ lang: 'ja', width: 393, screen: 'lists', problems: ['overflow'] }], 2, false]);
  equal(exitCodeOf(s), 1);
});

test('終了コード：全部合格 0・未実施や別の書き出しの混ざりは 3・転送や外への通信は失敗', () => {
  const full = matrix.langs.flatMap((l) => matrix.screens.map((sc) => row(l, sc)));
  equal(exitCodeOf(summarize(full, matrix)), 0);
  equal(exitCodeOf(summarize(full.slice(1), matrix)), 3);
  equal(exitCodeOf(summarize([...full.slice(1), row('ja', 'notes', { build: 'b' })], matrix)), 3);
  for (const bad of [{ wrongPath: '/' }, { external: ['https://x'] }, { notFound: ['x'] }, { missing: ['x'] }, { rawKeys: ['x'] }, { clipped: [{}] }]) {
    equal(exitCodeOf(summarize([...full, row('ja', 'notes', { at: 9, ...bad })], matrix)), 1, JSON.stringify(bad));
  }
});
