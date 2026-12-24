// `scripts/web-check/`（PP-19）の純粋な部分の試験。ブラウザは使わない
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  BROWSER_LOCALES, GROUPS, NOT_FOUND_KEYS, commandLines, exitCodeOf, findRawKeys, normalizePath, parseArgs, partOf, routeFiles, screenMismatch,
  summarize, urlPathOf,
} from '../../scripts/web-check/core.mjs';
import { APP_LANGUAGES, DICTIONARIES, PROPLUS_LIMITS, resolveAppLanguage } from '../../scripts/web-check/load.mjs';
import { SCREENS, UNSUPPORTED } from '../../scripts/web-check/screens.mjs';
import { NAMES, SEED_VARIANTS, buildSeed } from '../../scripts/web-check/seed.mjs';

const files = routeFiles(readdirSync(new URL('../app/', import.meta.url), { recursive: true }));
const none = { missing: [], extra: [], duplicate: [], both: [] };

test('src/app/ の全部の画面が「見る」か「開けない」の片方に在る（足した画面・消した画面は食い違いになる）', () => {
  deepEqual(screenMismatch(files, SCREENS, UNSUPPORTED), none);
  for (const route of ['new-screen', '(tabs)/new-screen', 'proplus/new-screen', '+not-found']) {
    deepEqual(screenMismatch([...files, route], SCREENS, UNSUPPORTED).missing, [route]);
  }
  deepEqual(screenMismatch(files.filter((f) => f !== 'proplus/notes'), SCREENS, UNSUPPORTED).extra, ['proplus/notes']);
  deepEqual(screenMismatch(files, [...SCREENS, SCREENS[0]], UNSUPPORTED).duplicate, [SCREENS[0].name]);
  deepEqual(screenMismatch(files, SCREENS, [...UNSUPPORTED, { file: 'notes' }]).both, ['proplus/notes']);
  for (const u of UNSUPPORTED) ok(u.reason, u.file);
  deepEqual(routeFiles(['_layout.tsx', 'a.tsx', 'a.web.tsx', 'a.test.mjs', 'b.ts']), ['a', 'b']);
  deepEqual(routeFiles(['+native-intent.tsx', '(tabs)\\_layout.tsx', '(tabs)\\index.web.tsx', '(tabs)\\index.tsx', 'x.d.ts', 'proplus']), ['(tabs)/index']);
});

test('経路と URL の道：(tabs) と末尾の index は出ない・最初の画面は /', () => {
  const paths = ['(tabs)/index', '(tabs)/history/index', '(tabs)/analytics', 'proplus/index', 'proplus/notes', 'trip-edit'].map(urlPathOf);
  deepEqual(paths, ['/', '/history', '/analytics', '/proplus', '/proplus/notes', '/trip-edit']);
  deepEqual(['/', '/history/', '/proplus'].map(normalizePath), ['/', '/history', '/proplus']);
});

test('組：proplus は前からの 24 画面の名前と順のまま・どの行も組と見本の種類が正しい', () => {
  deepEqual(SCREENS.filter((s) => s.group === 'proplus').map((s) => s.name), [
    'index', 'trip-hub', 'trip-hub-ended', 'map', 'map-ended', 'place-edit', 'schedule', 'schedule-ended', 'event-edit', 'import', 'notes',
    'notes-edit', 'lists', 'lists-shopping', 'lists-edit', 'lists-copy', 'reminders', 'reminders-edit', 'attachments', 'attachments-add',
    'attachments-detail', 'assist', 'search', 'ai-translate', 'plans',
  ]);
  for (const s of SCREENS) {
    ok(GROUPS.includes(s.group), s.name);
    ok(SEED_VARIANTS.includes(s.seed ?? 'full'), s.name);
    if (s.group === 'proplus') equal(s.seed, undefined, s.name);
  }
});

test('題のキーは _layout の題と同じ・辞書のキーは全部ある', () => {
  // `options` が複数の行・`title` が後ろの項目でも読む。版で題を選ぶ物（ai-translate）は先の方（開発の Build の Web は音声ありの扱い）
  const titlesOf = (file) => new Map([...readFileSync(new URL(file, import.meta.url), 'utf8')
    .matchAll(/name="([^"]+)"\s*options=\{\{[^}]*?title: t\((?:hasVoice \? )?'([^']+)'/g)].map((m) => [m[1], m[2]]));
  const proplusTitles = titlesOf('../app/proplus/_layout.tsx');
  const rootTitles = titlesOf('../app/_layout.tsx');
  for (const s of SCREENS) {
    const titles = s.root ? rootTitles : proplusTitles;
    equal(s.titleKey, titles.get(s.file) ?? null, s.name);
    // 題は `_layout` が出すので、題だけでは本体が描けたか分からない
    ok(s.expect.length > 0, `${s.name}: expect が空`);
    // 足した組は、題と違う辞書の文を本体で待つ
    if (s.group !== 'proplus') ok(s.expect.some((e) => e.key && e.key !== s.titleKey), `${s.name}: 本体の辞書の文が無い`);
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
    // Pro+ の行の id・旅行の編集の画面は旅行の id
    if (s.query.id) ok(s.root ? trips.some((t) => String(t.id) === s.query.id) : ids.has(s.query.id), s.name);
    if (s.query.owner) ok(ids.has(s.query.owner.split(':')[1]), s.name);
    if (s.query.tripId) ok(trips.some((t) => String(t.id) === s.query.tripId), s.name);
  }
  deepEqual(Object.keys(storage).sort(), ['travelrate:history', 'travelrate:home_currency_v1', 'travelrate:proplus_v2', 'travelrate:rates', 'travelrate:trips']);
  for (const [kind, n] of Object.entries(NAMES)) ok([...n.long].length >= 30, `${kind} の長い名前`);
  ok([...NAMES.place.long].length <= 60);
  for (const kind of ['event', 'note', 'packing', 'shopping', 'reminder', 'attachment']) ok([...NAMES[kind].long].length <= PROPLUS_LIMITS.listItemTitleMax, kind);
});

const opts = { languages: APP_LANGUAGES, screens: SCREENS };

test('見本の種類：owners は添付だけ足す・empty は旅行だけ・noTrip は何も無い', () => {
  const now = new Date(2026, 11, 24);
  const [full, owners, empty, noTrip] = SEED_VARIANTS.map((v) => buildSeed(now, v));
  deepEqual(owners.proplus.attachments.slice(0, full.proplus.attachments.length), full.proplus.attachments);
  deepEqual(owners.proplus.attachments.slice(full.proplus.attachments.length).map((a) => a.owner.type), ['event', 'note', 'listItem']);
  deepEqual([owners.trips, owners.history], [full.trips, full.history]);
  deepEqual([empty.trips, empty.history, empty.proplus.places, empty.proplus.notes], [full.trips, [], [], []]);
  deepEqual([noTrip.trips, noTrip.history, noTrip.proplus.events], [[], [], []]);
  throws(() => buildSeed(now, 'none'));
});

test('引数の組：省くと proplus・all と名指しは全部の組から', () => {
  const namesOf = (group) => SCREENS.filter((s) => s.group === group).map((s) => s.name);
  deepEqual(parseArgs([], opts).screens, namesOf('proplus'));
  deepEqual(parseArgs(['--group', 'core,states'], opts).screens, [...namesOf('core'), ...namesOf('states')]);
  equal(parseArgs(['--group', 'all'], opts).screens.length, SCREENS.length);
  deepEqual(parseArgs(['--screens', 'settings,notes'], opts).screens, ['notes', 'settings']);
  throws(() => parseArgs(['--group', 'none'], opts));
  throws(() => parseArgs(['--group', 'core', '--screens', 'notes'], opts));
});

test('引数：省くと全部・絞れる・打ち間違いは投げる', () => {
  const all = parseArgs([], opts);
  deepEqual([all.langs.length, all.widths, all.screens.length, all.part, all.limitMs, all.shots], [13, [320, 393], 25, null, 55000, false]);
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

test('命令の一覧：言語×組で 1 行（幅はまとめる）・どれも run.mjs の引数として読める', () => {
  const lines = commandLines({ dist: 'd d', out: 'o', langs: ['ja', 'de'], widths: [320, 393], groups: GROUPS });
  equal(lines.length, 6);
  for (const line of lines) {
    const argv = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]).slice(2);
    const got = parseArgs(argv, opts);
    deepEqual([got.dist, got.langs.length, got.widths, got.groups.length, got.limitMs], ['d d', 1, [320, 393], 1, 150000]);
  }
});
