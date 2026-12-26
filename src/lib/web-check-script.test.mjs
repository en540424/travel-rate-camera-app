// `scripts/web-check/`（PP-19）の純粋な部分の試験。ブラウザは使わない
import { deepEqual, equal, match, ok, throws } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  BROWSER_LOCALES, GROUPS, NOT_FOUND_KEYS, commandLines, exitCodeOf, findRawKeys, normalizePath, parseArgs, partOf, problemsOf, reportLines, reviewOf, routeFiles, screenMismatch,
  summarize, tabsOf, urlPathOf,
} from '../../scripts/web-check/core.mjs';
import { commitOf, fingerprint, APP_LANGUAGES, DICTIONARIES, PROPLUS_LIMITS, resolveAppLanguage, translate } from '../../scripts/web-check/load.mjs';
import { SCREENS, UNSUPPORTED } from '../../scripts/web-check/screens.mjs';
import { SHAPES, shapeRows } from '../../scripts/web-check/shapes.mjs';
import { VARIANTS, applyPatch } from '../../scripts/web-check/variants.mjs';
import { USER_TEXTS, NAMES, SEED_VARIANTS, buildSeed } from '../../scripts/web-check/seed.mjs';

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
  const paths = ['(tabs)/index', '(tabs)/(records)/history/index', '(tabs)/(records)/analytics', 'proplus/index', 'proplus/notes', 'trip-edit'].map(urlPathOf);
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
    .matchAll(/name="([^"]+)"\s*options=\{(?:\(\{ navigation \}\) => \()?\{[^}]*?title: t\((?:hasVoice \? )?'([^']+)'/g)].map((m) => [m[1], m[2]]));
  const proplusTitles = titlesOf('../app/proplus/_layout.tsx');
  const rootTitles = titlesOf('../app/_layout.tsx');
  // `/pro` は、Pro+ の公開の門が開ならプランの画面の題へ画面の中で替える（門が閉の題は `_layout` の物。`P0` の行で見る）
  match(readFileSync(new URL('../app/pro.tsx', import.meta.url), 'utf8'), /title: t\('nav\.plans'\)/);
  equal(shapeRows('P0', SCREENS).rows.find((r) => r.name === 'pro').titleKey, rootTitles.get('pro'));
  for (const s of SCREENS) {
    const titles = s.root ? rootTitles : proplusTitles;
    equal(s.titleKey, s.name === 'pro' ? 'nav.plans' : titles.get(s.file) ?? null, s.name);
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

test('どの画面にも、題の文に含まれない期待が 1 つ以上ある（全言語。題だけで合格にならない）', () => {
  const plain = (v) => v.replace(/\s+/g, ' ').toLowerCase();
  const bad = [];
  for (const sc of SCREENS) {
    for (const lang of APP_LANGUAGES) {
      if (sc.titleKey === null) continue;
      const t = (key, params) => translate(DICTIONARIES, lang, key, params);
      const title = plain(t(sc.titleKey));
      if (sc.expect.every((e) => title.includes(plain(typeof e === 'string' ? e : t(e.key, e.params))))) bad.push(`${lang} ${sc.name}`);
    }
  }
  deepEqual(bad, []);
});

test('持ち主つきの一覧は、持ち主ごとに違う題と副題を待つ・空の持ち物と買い物は違う文を待つ', () => {
  const owners = buildSeed(new Date(2026, 11, 24), 'owners').proplus.attachments.filter((a) => a.owner.type !== 'trip');
  equal(new Set(owners.map((a) => a.title)).size, 3);
  const expectOf = (name) => JSON.stringify(SCREENS.find((s) => s.name === name).expect);
  for (const [name, a] of [['attachments-event', owners[0]], ['attachments-note', owners[1]], ['attachments-item', owners[2]]]) {
    ok(expectOf(name).includes(a.title), name);
    ok(expectOf(name).includes(`proplus.attachments.subtitle.${a.owner.type}`), name);
  }
  ok(expectOf('lists-empty') !== expectOf('lists-shopping-empty'));
});

test('キーの形：名前空間が辞書に在れば、無いキーも数える・URL とファイル名と版の番号は数えない・辞書の文そのものは 0 件', () => {
  const keys = new Set(Object.keys(DICTIONARIES.ja));
  deepEqual(findRawKeys('proplus.lists.category.zzz proplus.map.unknownKey language.name.zh-Hant', keys),
    ['proplus.lists.category.zzz', 'proplus.map.unknownKey', 'language.name.zh-Hant']);
  deepEqual(findRawKeys('https://trip.example.com/proplus.map.add trip.csv trip@proplus.co.jp v1.2 1.0.0 example.com e.g. z.B.', keys), []);
  for (const lang of APP_LANGUAGES) {
    const strings = (v) => (typeof v === 'string' ? [v] : Object.values(v ?? {}).flatMap(strings));
    const found = strings(DICTIONARIES[lang]).flatMap((v) => findRawKeys(v.replace(/\{[A-Za-z0-9_]+\}/g, ''), keys));
    deepEqual(found, [], lang);
  }
});

test('要確認とタブ：名前と下のタブ以外の省略・待ちの時間切れは合格に数えず、失敗とも分ける', () => {
  const omitted = [{ text: 'Änderungen…', name: false, tab: false }, { text: '長い旅行の名前', name: true, tab: false }, { text: 'Kalender', name: false, tab: true }];
  deepEqual([reviewOf(row('ja', 'notes', { omitted, timedOut: true })), tabsOf(row('ja', 'notes', { omitted }))], [['Änderungen…', '(待ちの時間切れ)'], ['Kalender']]);
  const full = matrix.langs.flatMap((l) => matrix.screens.map((sc) => row(l, sc)));
  const s = summarize([...full, row('ja', 'notes', { at: 9, omitted })], matrix);
  deepEqual([s.passed, s.failed.length, s.review.length, s.tabs.length, exitCodeOf(s)], [3, 0, 1, 1, 4]);
  ok(reportLines(s).some((l) => l.startsWith('要確認 ja 393 notes')));
  equal(exitCodeOf(summarize([...full, row('ja', 'notes', { at: 9, hidden: true })], matrix)), 1);
});

test('0 画面は 2・違う commit が混ざれば 3・数えていない行を返す', () => {
  equal(exitCodeOf(summarize([], { langs: ['ja'], widths: [320], screens: [] })), 2);
  const full = matrix.langs.flatMap((l) => matrix.screens.map((sc) => row(l, sc, { tool: 'a', source: 'x' })));
  for (const [key, value] of [['tool', 'b'], ['source', 'y']]) {
    const s = summarize([...full, row('ja', 'notes', { at: 9, tool: 'a', source: 'x', [key]: value })], matrix);
    deepEqual([s.mixed, exitCodeOf(s)], [[key], 3]);
  }
  deepEqual(summarize([...full, row('de', 'gone')], matrix).ignored, ['de|393|gone']);
});

test('見本の旅行と記録は、アプリの行の形の必須の列を全部持つ（列が変われば落ちる）', () => {
  const columns = (file, name) => {
    const body = readFileSync(new URL(file, import.meta.url), 'utf8').split(`export interface ${name} {`)[1].split(/^\}/m)[0];
    const all = [...body.matchAll(/^ {2}([a-z_0-9]+)(\??):/gm)];
    return { required: all.filter((m) => m[2] === '').map((m) => m[1]).sort(), optional: all.filter((m) => m[2] === '?').map((m) => m[1]) };
  };
  const { trips, history } = buildSeed(new Date(2026, 11, 24));
  for (const [rows, shape] of [[trips, columns('../db/queries/trips.ts', 'TripRow')], [history, columns('../db/queries/history.ts', 'StoredHistoryRow')]]) {
    ok(shape.required.length >= 10);
    for (const r of rows) deepEqual(Object.keys(r).filter((k) => !shape.optional.includes(k)).sort(), shape.required);
  }
});

test('Web だけの画面のファイル（.web.tsx）が増えたら気付く', () => {
  const web = readdirSync(new URL('../app/', import.meta.url), { recursive: true }).map((n) => n.replace(/\\/g, '/')).filter((n) => /\.web\.[jt]sx?$/.test(n)).sort();
  // (tabs)/index.web.tsx は camera-web（実機の画面ではない）・trip-record-add.web.tsx は開けない側。増えたら、実機の画面を表すかを決めて表と README を直す
  deepEqual(web, ['(tabs)/index.web.tsx', 'trip-record-add.web.tsx']);
});

test('省略を数えない見本の文は長い物だけ（短い題・終わった旅の題は要確認に出る）', () => {
  deepEqual(USER_TEXTS, Object.values(NAMES).map((n) => n.long));
  ok(USER_TEXTS.every((s) => s.length >= 30));
  ok(!USER_TEXTS.includes(NAMES.event.ended));
});

test('印：変わった中身が違えば指紋が違う・順は関係ない・消えたファイルも区別する', () => {
  const files = { a: 'x', b: 'y' };
  const read = (map) => (f) => { if (!(f in map)) throw new Error('none'); return map[f]; };
  const base = fingerprint(['a', 'b'], read(files));
  ok(/^[0-9a-f]{7}$/.test(base));
  equal(fingerprint(['b', 'a'], read(files)), base);
  ok(fingerprint(['a', 'b'], read({ a: 'x', b: 'z' })) !== base);
  ok(fingerprint(['a', 'b'], read({ a: 'x' })) !== base);
  ok(/^(不明|[0-9a-f]+(\+未commit:[0-9a-f]{7})?)$/.test(commitOf(['scripts/web-check'])));
});

test('どの行も印が不明なら知らせる・数えていない行の失敗の数を返す', () => {
  const full = matrix.langs.flatMap((l) => matrix.screens.map((sc) => row(l, sc)));
  const unmarked = summarize(full, matrix);
  deepEqual(unmarked.unknown, ['tool', 'source']);
  ok(reportLines(unmarked).some((l) => l.includes('不明')));
  const marked = summarize(full.map((r) => ({ ...r, tool: 'a', source: 'b' })), matrix);
  deepEqual([marked.unknown, marked.ignoredFailed], [[], []]);
  const extra = summarize([...full, row('de', 'gone', { hidden: true }), row('de', 'other')], matrix);
  deepEqual([extra.ignored.length, extra.ignoredFailed], [2, ['de|393|gone']]);
});

// 公開する形（`--shape`）

test('写しの書き替え：当て先が今のコードに 1 回だけ在る・AI の相談と旅程の取り込みの印は閉じたまま', () => {
  for (const [kind, { patches, shapes }] of Object.entries(VARIANTS)) {
    const bodies = new Map();
    for (const patch of patches) {
      const before = bodies.get(patch.file) ?? readFileSync(new URL(`../../${patch.file}`, import.meta.url), 'utf8');
      bodies.set(patch.file, applyPatch(before, patch));
    }
    for (const s of shapes) ok(Object.hasOwn(SHAPES, s), `${kind}: ${s}`);
    const flags = bodies.get('src/config/feature-flags.ts') ?? '';
    if (kind === 'public') equal(patches.length, 0);
    else for (const name of ['SHOW_AI_ASSISTANT', 'SHOW_ITINERARY_IMPORT']) ok(flags.includes(`export const ${name} = false;`), `${kind}: ${name}`);
  }
  deepEqual(Object.values(VARIANTS).flatMap((v) => v.shapes).sort(), Object.keys(SHAPES).sort());
  throws(() => applyPatch('a a', { file: 'x', from: 'a', to: 'b' }));
  throws(() => applyPatch('c', { file: 'x', from: 'a', to: 'b' }));
});

test('形の表：どの行も「見る」か「見ない・理由」・文のキーは在る・「出るはず」と「出てはいけない」が重ならない', () => {
  for (const shape of Object.keys(SHAPES)) {
    const { rows, skipped } = shapeRows(shape, SCREENS);
    deepEqual([...rows, ...skipped].map((r) => r.name).sort(), SCREENS.map((s) => s.name).sort(), shape);
    for (const s of skipped) ok(s.reason, `${shape} ${s.name}`);
    for (const row of rows) {
      const at = `${shape} ${row.name}`;
      ok(row.expect.length > 0, at);
      ok(SEED_VARIANTS.includes(row.seed ?? 'full'), at);
      const keys = [...row.expect, ...row.forbid].map((e) => e.key).filter(Boolean).concat(row.forbidControls, row.titleKey ?? []);
      for (const lang of SHAPES[shape].lang ? [SHAPES[shape].lang] : ['ja', 'en', 'de']) {
        for (const key of keys) ok(Object.hasOwn(DICTIONARIES[lang], key), `${at}: ${lang} ${key}`);
        const text = (e) => (typeof e === 'string' ? e : translate(DICTIONARIES, lang, e.key, e.params)).toLowerCase();
        for (const e of row.expect) for (const f of row.forbid) ok(!text(e).includes(text(f)), `${at}: ${lang} ${text(e)} ⊇ ${text(f)}`);
      }
    }
  }
  const p0 = shapeRows('P0', SCREENS).rows;
  for (const row of p0.filter((r) => !r.root)) equal(row.expectPath, '/', row.name);
  throws(() => shapeRows('P9', SCREENS));
});

test('形の表：契約切れの編集の画面は、編集・長押し・紐付けの文を出さず、編集の札を押せない物に数える', () => {
  const rows = shapeRows('P2', SCREENS).rows.filter((r) => ['map', 'event-edit', 'notes-edit', 'place-edit'].includes(r.file) && !r.root && r.group !== 'states');
  deepEqual([...new Set(rows.map((r) => r.file))].sort(), ['event-edit', 'map', 'notes-edit', 'place-edit']);
  for (const row of rows) {
    const forbidden = row.forbid.map((e) => e.key);
    for (const key of ['proplus.map.card.edit', 'proplus.place.coord.set', 'proplus.place.records.help']) ok(forbidden.includes(key), `${row.name} ${key}`);
    for (const key of ['proplus.event.place.none', 'proplus.event.endTz.same', 'proplus.notes.event.none']) ok(row.forbidControls.includes(key), `${row.name} ${key}`);
  }
});

test('形の引数と合否：--shape は全部の組が既定・出てはいけない物は失敗・行き止まりと書き込める欄は要確認', () => {
  const withShapes = { ...opts, shapeRows };
  const args = parseArgs(['--shape', 'P3'], withShapes);
  deepEqual([args.shape, args.screens], ['P3', shapeRows('P3', SCREENS).rows.map((r) => r.name)]);
  throws(() => parseArgs(['--shape', 'P3', '--screens', 'history'], withShapes));
  deepEqual([parseArgs([], withShapes).shape, parseArgs([], withShapes).screens.length], [null, 25]);
  const row = { crashed: [], notFound: [], external: [], missing: [], wrongPath: null, rawKeys: [], overflow: [], clipped: [], hidden: false };
  deepEqual(problemsOf({ ...row, forbidden: ['Pro+'] }), ['forbidden']);
  deepEqual(problemsOf({ ...row, forbidden: [] }), []);
  deepEqual(reviewOf({ ...row, deadEnd: true, editableInputs: ['名前'] }), ['(押せる物が無い)', '(書き込める入力欄: 名前)']);
});
