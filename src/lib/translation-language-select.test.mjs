/**
 * 言語選択の画面（`translation-language-select.tsx`）を、翻訳タブと同じ入れ物（`supported-languages-store`）から読むようにした（GX-09）。
 *
 * 守ること：
 * - **表示 ja の今の利用者は、読めた時の一覧・並び・選べる言語が変更前（`7dc844c`）と1つも違わない**。変更前の画面の式
 *   （`translation-wiring-before.fixture.mjs` の `OLD_SELECT_*`・`git show 7dc844c:src/app/translation-language-select.tsx` の逐語）を実行して突き合わせる
 * - 失敗・一覧が空の時は、変更前の「開くたびに読み直す」と同じか、よりよい（開いた時に読み直す・読み直しの間は読み込み中・読めた一覧は捨てない）
 * - 画面は自分で `getTranslationEnvironment` を呼ばない（翻訳タブの一覧と食い違わない）
 * 試験の出力は t.diagnostic だけ（標準出力へ直接書かない）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import ts from 'typescript';

import { callsOf, declarationCount, findAll, norm, parseSource, variableInitializer } from './ts-source-helpers.mjs';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);

const core = await import('./translation-plan-core.ts');
const { createSupportedLanguagesStore } = await import('./supported-languages-store.ts');
const { APP_LANGUAGES, createTranslator } = await import('../i18n/i18n-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { matchesLanguageQuery, sortLanguageCodesByName } = await import('../config/translation-language-names.ts');
const before = await import('./translation-wiring-before.fixture.mjs');

const { languageListForSelect, selectScreenReloading, shouldReloadSupportedLanguages } = core;

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SELECT = read('../app/translation-language-select.tsx');
// 変更前の式の写しはコメント行を除いてある（日本語の直書きの数に入れないため）。比べる側も同じにする
const SELECT_CODE = SELECT.split('\n')
  .filter((line) => !/^\s*\/\//.test(line))
  .join('\n');
const tick = async () => {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
const run = (names, body, deps) => new Function('deps', `const { ${names.join(', ')} } = deps;\n${body}`)(deps);

function cut(text, startMarker, endMarker) {
  const a = text.indexOf(startMarker);
  ok(a >= 0, `開始 ${startMarker}`);
  const b = text.indexOf(endMarker, a);
  ok(b >= 0, `終了 ${endMarker}`);
  return text.slice(a, b + endMarker.length);
}

// ─── 端末の状態の見本（読めた時） ────────────────────────────────────────────────────
const FULL = ['ar', 'zh', 'zh-TW', 'nl', 'en', 'en-GB', 'fr', 'de', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'es', 'th', 'tr', 'uk', 'vi'];
const SUCCESS_ENVS = [
  ['全部', { osSupported: true, supportedLanguages: FULL }],
  ['地域つき', { osSupported: true, supportedLanguages: ['zh-Hans', 'zh-Hant', 'en-US', 'en-GB', 'ja', 'pt-BR', 'fr-CA', 'es-MX'] }],
  ['ko・en', { osSupported: true, supportedLanguages: ['ko', 'en'] }],
  ['1つ', { osSupported: true, supportedLanguages: ['ja'] }],
  ['重複・順不同', { osSupported: true, supportedLanguages: ['en', 'ja', 'en', 'ko'] }],
  ['未知のコード', { osSupported: true, supportedLanguages: ['xx-Unknown', 'ja', 'cs', 'fil'] }],
];
const OTHER_ENVS = [
  ['OS 非対応（iOS 18 未満）', { osSupported: false, supportedLanguages: [] }],
  ['OS 非対応だが一覧がある（作り物）', { osSupported: false, supportedLanguages: ['en', 'ja'] }],
  ['一覧が空（取得の失敗）', { osSupported: true, supportedLanguages: [] }],
];
const QUERIES = ['', ' ', 'ja', 'en', '日本', '韓国', 'ko', 'zh', 'ポル', 'Portu', 'xx', 'ア', 'cs'];

// ─── 1. 画面のソース：変更前の式をそのまま持ち、自分で端末へ読みに行かない ────────────────────────

test('画面：絞り込みと並び（results）・読み込み中／行／「取得できません」の描き（JSX）は変更前（7dc844c）と逐語で同じ', () => {
  ok(SELECT_CODE.includes(before.OLD_SELECT_RESULTS), 'results の式（コメント行を除く）');
  // UX-03 で行に足した読み上げの役と状態の行だけは除いて比べる（見える描きは変えていない）
  ok(SELECT_CODE.replace(/^ *accessibilityRole="button"\n *accessibilityState=\{\{ selected: isSel \}\}\n/m, '').includes(before.OLD_SELECT_RENDER), '描き（読み込み中・行・取得できません・見つかりません・選択のチェック）');
  // 変更前の読み込み（画面が自分で端末へ読みに行く）はもう無い
  ok(!SELECT.includes('getTranslationEnvironment'));
  ok(!SELECT.includes('text-translation-service'));
  ok(!SELECT_CODE.includes(before.OLD_SELECT_LOAD));
});

test('画面（構文木）：languages は共有の hook の戻り値1つだけ。自分で effect・state を持たない', () => {
  const sf = parseSource(new URL('../app/translation-language-select.tsx', import.meta.url));
  equal(declarationCount(sf, 'languages'), 1);
  equal(norm(variableInitializer(sf, 'languages')), 'useSupportedLanguageList()');
  equal(callsOf(sf, 'useSupportedLanguageList').length, 1);
  equal(callsOf(sf, 'useEffect').length, 0);
  equal(callsOf(sf, 'getTranslationEnvironment').length, 0);
  // state は検索語だけ
  const states = callsOf(sf, 'useState');
  equal(states.length, 1);
  equal(norm(states[0]), "useState('')");
  // import
  const imports = findAll(sf, ts.isImportDeclaration).map((node) => norm(node.moduleSpecifier));
  ok(imports.includes("'@/hooks/use-supported-language-list'"));
  ok(!imports.some((spec) => /text-translation-service|use-translation-target|supported-languages-store/.test(spec)));
});

test('hook（構文木）：翻訳タブと同じ入れ物を使い、開いた時に「失敗・空」の時だけ読み直す（判断は core）。読み直しの間は読み込み中', () => {
  const sf = parseSource(new URL('../hooks/use-supported-language-list.ts', import.meta.url));
  const exportsOf = findAll(sf, (node) => ts.isFunctionDeclaration(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  equal(exportsOf.length, 1);
  equal(exportsOf[0].name.text, 'useSupportedLanguageList');
  const method = (node, object, name) =>
    ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name && (object == null || norm(node.expression.expression).startsWith(object));
  const reload = findAll(sf, (node) => method(node, 'supportedLanguagesStore', 'reloadIfNeeded'));
  equal(reload.length, 1);
  equal(norm(reload[0].arguments[0]), '(current) => shouldReloadSupportedLanguages(current, display, DEV_MULTILINGUAL_PREVIEW)');
  // 初期の「読み直しの最中」は core の判断
  const states = callsOf(sf, 'useState');
  equal(states.length, 1);
  equal(norm(states[0].arguments[0]), '() => selectScreenReloading(supportedLanguagesStore.getSnapshot(), display, DEV_MULTILINGUAL_PREVIEW)');
  // 戻り値は core の関数
  const returns = findAll(sf, ts.isReturnStatement).filter((node) => node.expression && /languageListForSelect/.test(node.expression.getText()));
  equal(returns.length, 1);
  equal(norm(returns[0].expression), 'languageListForSelect(snapshot, reloading)');
  // 読み直しが終わったら（失敗しても）読み込み中を外す。外れた後の更新（離れた画面）はしない
  const fin = findAll(sf, (node) => method(node, null, 'finally'));
  equal(fin.length, 1);
  ok(/if \(!cancelled\) setReloading\(false\)/.test(norm(fin[0].arguments[0])));
  equal(findAll(sf, ts.isAwaitExpression).length, 0);
  // 入れ物は翻訳タブと同じ物（自分で作らない・端末へ直接読みに行かない）
  equal(callsOf(sf, 'createSupportedLanguagesStore').length, 0);
  equal(callsOf(sf, 'getTranslationEnvironment').length, 0);
  const imports = findAll(sf, ts.isImportDeclaration).map((node) => norm(node.moduleSpecifier));
  ok(imports.includes("'@/hooks/use-translation-target'"));
});

// ─── 2. 表示 ja の今の利用者：読めた時の一覧・並び・選べる言語が変更前と同じ ─────────────────────

/** 変更前の画面が開いた時にやること（端末へ読みに行って languages に入れる）を、変更前の式のまま実行して、画面の languages の値を返す */
async function oldLanguagesAfterOpen(env) {
  let effect = null;
  let value = 'unset';
  run(['useState', 'useEffect', 'getTranslationEnvironment'], `${before.OLD_SELECT_LOAD}\nreturn null;`, {
    useState: (initial) => [initial, (next) => { value = next; }],
    useEffect: (callback) => { effect = callback; },
    getTranslationEnvironment: async () => env,
  });
  ok(effect != null);
  equal(value, 'unset');
  effect();
  await tick();
  return value;
}

/** 今の画面が見る languages（共有の入れ物に1回読んだ後・画面を開いた時の判断を通した後の値） */
async function newLanguagesAfterOpen(env, display = 'ja', dev = false) {
  const store = createSupportedLanguagesStore(async () => env);
  await store.load();
  await store.reloadIfNeeded((snapshot) => shouldReloadSupportedLanguages(snapshot, display, dev));
  return languageListForSelect(store.getSnapshot(), false);
}

const RESULTS_MARKERS = ['  const results = useMemo(() => {', '  }, [languages, query, t, language]);\n'];
const NEW_RESULTS = cut(SELECT, ...RESULTS_MARKERS);
const resultsOf = (source, languages, query, display) => {
  const t = createTranslator(DICTIONARIES, display);
  return run(
    ['useMemo', 'languages', 'query', 't', 'language', 'sortLanguageCodesByName', 'matchesLanguageQuery', 'getSourceT'],
    `${source}\nreturn results;`,
    { useMemo: (fn) => fn(), languages, query, t, language: display, sortLanguageCodesByName, matchesLanguageQuery, getSourceT: () => createTranslator(DICTIONARIES, 'ja') },
  );
};

test('表示 ja × 読めた一覧（6種）× 絞り込み13通り × 選択中3通り：一覧・並び・選べる言語・描きが変更前の式と同じ（OS 非対応・空の時も）', async (t) => {
  let cases = 0;
  let shownRows = 0;
  for (const [name, env] of [...SUCCESS_ENVS, ...OTHER_ENVS]) {
    const oldLanguages = await oldLanguagesAfterOpen(env);
    const newLanguages = await newLanguagesAfterOpen(env);
    deepEqual(newLanguages, oldLanguages, `languages ${name}`);
    for (const query of QUERIES) {
      const oldResults = resultsOf(before.OLD_SELECT_RESULTS, oldLanguages, query, 'ja');
      const newResults = resultsOf(NEW_RESULTS, newLanguages, query, 'ja');
      deepEqual(newResults, oldResults, `${name} 「${query}」`);
      for (const current of [null, 'ko', 'en']) {
        // 選べる言語＝results の各行（pick に渡すコード）・選択中のチェック＝current === code・メッセージ＝空の時の分岐
        const marks = newResults.map((code) => current === code);
        deepEqual(marks, oldResults.map((code) => current === code));
        const message = newLanguages.length === 0 ? 'loadFailed' : 'noResult';
        equal(message, oldLanguages.length === 0 ? 'loadFailed' : 'noResult');
        shownRows += newResults.length;
        cases += 1;
      }
    }
  }
  t.diagnostic(`言語選択（表示 ja）：変更前の式との比較 ${cases} 件・行 ${shownRows} 行・差 0`);
  equal(cases, (SUCCESS_ENVS.length + OTHER_ENVS.length) * QUERIES.length * 3);
  ok(shownRows > 300);
});

test('13の表示言語：一覧・絞り込み・並びの式は変更前と同じ（表示言語を変えても同じ）', async () => {
  for (const display of APP_LANGUAGES) {
    for (const [name, env] of SUCCESS_ENVS) {
      const oldLanguages = await oldLanguagesAfterOpen(env);
      const newLanguages = await newLanguagesAfterOpen(env, display, true);
      deepEqual(newLanguages, oldLanguages, `${display} ${name}`);
      for (const query of QUERIES) deepEqual(resultsOf(NEW_RESULTS, newLanguages, query, display), resultsOf(before.OLD_SELECT_RESULTS, oldLanguages, query, display), `${display} ${name} 「${query}」`);
    }
  }
});

// ─── 3. 開いた時の読み込み：失敗・空は変更前（開くたびに読み直す）と同じか、よりよい ─────────────────────

/** 画面を開く（hook と同じ手順）。開いた直後に画面が見る一覧（null＝読み込み中）と、読み直しが終わった後の一覧 */
async function openNew(store, display = 'ja', dev = false) {
  const first = store.getSnapshot();
  const initial = languageListForSelect(first, selectScreenReloading(first, display, dev));
  await store.reloadIfNeeded((snapshot) => shouldReloadSupportedLanguages(snapshot, display, dev));
  return { initial, settled: languageListForSelect(store.getSnapshot(), false) };
}

/** 端末の答えの列（開くたびに次の答え）。読み取りの回数を数える */
function sequencedRead(answers) {
  const counter = { reads: 0 };
  const read = async () => {
    const answer = answers[Math.min(counter.reads, answers.length - 1)];
    counter.reads += 1;
    if (answer === 'throw') throw new Error('read failed');
    return answer;
  };
  return { read, counter };
}

const OK = { osSupported: true, supportedLanguages: ['en', 'ja', 'ko'] };
const EMPTY = { osSupported: true, supportedLanguages: [] };
const NO_OS = { osSupported: false, supportedLanguages: [] };

/** 変更前：開くたびに読み直す。開いた直後は読み込み中（null）・読み終わると端末の答えの一覧 */
async function oldOpens(answers, opens) {
  const { read, counter } = sequencedRead(answers);
  const lists = [];
  for (let i = 0; i < opens; i += 1) {
    const env = await read();
    lists.push(env.supportedLanguages);
  }
  return { lists, reads: counter.reads };
}

test('表示 ja：最初の読みが失敗・空・読み取りの失敗でも、開いた時の読み直しで読めた一覧が出る（変更前と同じ結果）。読み直しの間は読み込み中で、失敗の文を見せない', async () => {
  for (const [name, first] of [['空', EMPTY], ['読み取りの失敗（例外）', 'throw']]) {
    const { read, counter } = sequencedRead([first, OK]);
    const store = createSupportedLanguagesStore(read);
    await store.load();
    const opened = await openNew(store);
    equal(opened.initial, null, `${name}：読み直しの間は読み込み中`);
    deepEqual(opened.settled, OK.supportedLanguages, name);
    equal(counter.reads, 2, name);
    const old = await oldOpens([first === 'throw' ? EMPTY : first, OK], 2);
    // 変更前は「開くたびに読む」：最初に開いた時（最初の読みの結果）が失敗でも、2回目に開けば読めた一覧
    deepEqual(old.lists[1], opened.settled, name);
    // 読めた後に開き直しても読まない（一覧をすぐ出す）
    const again = await openNew(store);
    deepEqual(again.initial, OK.supportedLanguages);
    equal(counter.reads, 2);
  }
});

test('表示 ja：読めた一覧は、後で読みが失敗しても捨てない（変更前は開くたびに読むので失敗で空になった＝よりよい）。読めた時の読み取りは増えない', async () => {
  const { read, counter } = sequencedRead([OK, EMPTY]);
  const store = createSupportedLanguagesStore(read);
  await store.load();
  for (let i = 0; i < 3; i += 1) {
    const opened = await openNew(store);
    deepEqual(opened.initial, OK.supportedLanguages, `開いた直後から一覧（${i + 1}回目）`);
    deepEqual(opened.settled, OK.supportedLanguages);
  }
  equal(counter.reads, 1, '読めた後は読み直さない（変更前は開くたびに1回＝3回）');
  const old = await oldOpens([OK, EMPTY], 3);
  equal(old.reads, 3);
  deepEqual(old.lists, [OK.supportedLanguages, [], []]);
});

test('表示 ja：OS 非対応（iOS 18 未満）は読み直さず空の一覧（変更前も開くたびに読んで空）。失敗が続く時は開くたびに読み直す（変更前と同じ）', async () => {
  const { read, counter } = sequencedRead([NO_OS]);
  const store = createSupportedLanguagesStore(read);
  await store.load();
  for (let i = 0; i < 3; i += 1) deepEqual((await openNew(store)).settled, []);
  equal(counter.reads, 1);
  const failing = sequencedRead([EMPTY]);
  const failStore = createSupportedLanguagesStore(failing.read);
  await failStore.load();
  for (let i = 0; i < 3; i += 1) {
    const opened = await openNew(failStore);
    equal(opened.initial, null);
    deepEqual(opened.settled, []);
  }
  equal(failing.counter.reads, 4, '最初の1回＋開いた3回（変更前は開いた3回）');
});

test('読み込み中に開いた時：最初の読みを待ち（重ねて読まない）、その結果を出す。読み込みがまだなら読み込み中', async () => {
  const { read, counter } = sequencedRead([OK]);
  const store = createSupportedLanguagesStore(read);
  const first = store.getSnapshot();
  equal(languageListForSelect(first, selectScreenReloading(first, 'ja', false)), null, '読み込み前は読み込み中');
  const [a, b] = await Promise.all([openNew(store), openNew(store)]);
  equal(counter.reads, 1);
  deepEqual(a.settled, OK.supportedLanguages);
  deepEqual(b.settled, OK.supportedLanguages);
});

test('表示 ja 以外：正式の版では読み直さない（訳先が途中で変わらない）。開発の版だけ読み直す。どちらも翻訳タブと同じ判断', async () => {
  for (const display of APP_LANGUAGES.filter((language) => language !== 'ja')) {
    for (const dev of [false, true]) {
      const { read, counter } = sequencedRead([EMPTY, OK]);
      const store = createSupportedLanguagesStore(read);
      await store.load();
      const opened = await openNew(store, display, dev);
      equal(counter.reads, dev ? 2 : 1, `${display} dev=${dev}`);
      deepEqual(opened.settled, dev ? OK.supportedLanguages : [], `${display} dev=${dev}`);
      if (dev) equal(opened.initial, null, `${display} 開発の版：読み直しの間は読み込み中`);
      else deepEqual(opened.initial, [], `${display} 正式の版：読み直さないので空の一覧のまま`);
    }
  }
});

test('core：言語選択の一覧は端末が答えた一覧そのまま（OS 非対応・空・読み取りの失敗は空）。読み込み中・読み直し中は null', () => {
  const ready = (environment) => ({ ready: true, supported: core.supportedFromEnvironment(environment), environment });
  equal(languageListForSelect({ ready: false, supported: null, environment: null }, false), null);
  equal(languageListForSelect(ready(OK), true), null);
  deepEqual(languageListForSelect(ready(OK), false), OK.supportedLanguages);
  deepEqual(languageListForSelect(ready({ osSupported: false, supportedLanguages: ['en', 'ja'] }), false), ['en', 'ja'], 'OS 非対応でも端末の答えのまま（変更前と同じ）');
  deepEqual(languageListForSelect(ready(EMPTY), false), []);
  deepEqual(languageListForSelect(ready(null), false), []);
  // 読み直しの最中か
  equal(selectScreenReloading({ ready: false, supported: null, environment: null }, 'ja', false), false);
  equal(selectScreenReloading(ready(OK), 'ja', false), false);
  equal(selectScreenReloading(ready(NO_OS), 'ja', false), false);
  equal(selectScreenReloading(ready(EMPTY), 'ja', false), true);
  equal(selectScreenReloading(ready(null), 'ja', false), true);
  equal(selectScreenReloading(ready(EMPTY), 'en', false), false);
  equal(selectScreenReloading(ready(EMPTY), 'en', true), true);
});
