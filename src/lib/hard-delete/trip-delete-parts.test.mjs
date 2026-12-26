/**
 * HD-05 の部品：写真の名前の取り出し・使用中の付け替え（`removeTrip` の後半の切り出し）・現地の言語の 1 行を消す操作・
 * 掃除の部品と、呼び手と DELETE の文の静的な守り（I-13・設計書 §11-2「静的」）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const P = await import('./photo-names-core.ts');
const A = await import('./active-after-removal-core.ts');
const L = await import('../trip-local-language-core.ts');

const DOC = 'file:///var/C/AAAA/Documents/';

describe('写真の名前', () => {
  test('消してよいのは photos/ の直下だけ（旧コンテナは組み直す）', () => {
    for (const [uri, name] of [
      [`${DOC}photos/a.jpg`, 'a.jpg'], ['file:///var/C/OLD/Documents/photos/a.jpg', 'a.jpg'],
      [`${DOC}photos/sub/a.jpg`, null], [`${DOC}other/a.jpg`, null], [`${DOC}photos/`, null], [`${DOC}photos/..`, null],
      [`${DOC}photos/a%20b.jpg`, null], ['a.jpg', null], ['photos/a.jpg', null], ['ph://ABC/L0/001', null], ['data:image/jpeg;base64,AA', null],
      ['file:///elsewhere/photos/a.jpg', null],
    ]) {
      equal(P.photoFileNameInPhotos(uri, DOC), name, uri);
    }
    equal(P.photoFileNameInPhotos(`${DOC}photos/a.jpg`, ''), null);
  });

  test('使っている側は広く守る（どのフォルダーでも末尾の名前・% を戻した名前）', () => {
    const used = P.photoNamesInUse([`${DOC}other/a.jpg`, 'b.jpg', `${DOC}photos/c%20d.jpg`, 'x/%E0%A4%A', `${DOC}photos%2Fe.jpg`]);
    for (const name of ['a.jpg', 'b.jpg', 'c%20d.jpg', 'c d.jpg', '%E0%A4%A', 'e.jpg']) ok(used.has(P.photoNameKey(name)), name);
  });

  test('使っている側：?・# の前で切った名前も・大小文字と正規化の違いは同じ物', () => {
    const used = P.photoNamesInUse([`${DOC}photos/z.jpg?v=1`, `${DOC}photos/y.jpg#p=/other`, `${DOC}photos/Q.JPG`, `${DOC}photos/\u304b\u3099.jpg`, `${DOC}photos/w.jpg%3Fv`]);
    for (const name of ['z.jpg', 'y.jpg', 'q.jpg', '\u304c.jpg', 'w.jpg']) ok(used.has(P.photoNameKey(name)), name);
  });
});

describe('使用中の付け替え（removeTrip の後半）', () => {
  const recorder = () => {
    const log = [];
    return { log, store: { setActiveTrip: (t) => log.push(['trip', t?.id ?? null]), setSelectedCurrency: (c) => log.push(['currency', c]) } };
  };

  test('先頭を付け替えてから store へ。無ければ null と USD。読み直せなければ通貨は変えない', async () => {
    const next = { id: 5, base_currency: 'EUR' };
    let r = recorder();
    await A.activateNextTrip([next, { id: 6, base_currency: 'KRW' }], async (t) => (r.log.push(['activate', t.id]), { ...t }), r.store);
    deepEqual(r.log, [['activate', 5], ['trip', 5], ['currency', 'EUR']]);
    r = recorder();
    await A.activateNextTrip([], async () => { throw new Error('呼ばない'); }, r.store);
    deepEqual(r.log, [['trip', null], ['currency', 'USD']]);
    r = recorder();
    await A.activateNextTrip([next], async () => null, r.store);
    deepEqual(r.log, [['trip', null]]);
  });
});

describe('現地の言語の 1 行を消す', () => {
  function memory(initial) {
    const state = { value: initial, sets: 0, failGet: false, failSet: false, ignoreSet: false, throwAfter: false };
    return {
      state,
      kv: {
        get: async () => { if (state.failGet) throw new Error('get'); return state.value; },
        set: async (v) => {
          state.sets += 1;
          if (state.failSet) throw new Error('set');
          if (!state.ignoreSet) state.value = v;
          if (state.throwAfter) throw new Error('after');
        },
      },
    };
  }
  const BOTH = JSON.stringify({ 1: 'en', 2: 'fr' });

  test('kv・写しから消え、ほかの行は残る。次の選択で書き戻らない', async () => {
    const m = memory(BOTH);
    const store = L.createTripLocalLanguageStore(m.kv);
    await store.load();
    await store.choose(3, 'de');
    await store.choose(1, 'es');
    equal(await store.remove(1), true);
    deepEqual(JSON.parse(m.state.value), { 2: 'fr', 3: 'de' });
    await store.choose(2, 'it');
    deepEqual(JSON.parse(m.state.value), { 2: 'it', 3: 'de' });
    equal(store.getSnapshot().map.has('1'), false);
  });

  test('読みの前に呼んでも、読めた物から消える。行が無ければ書かない', async () => {
    const m = memory(BOTH);
    const store = L.createTripLocalLanguageStore(m.kv);
    equal(await store.remove(1), true);
    deepEqual(JSON.parse(m.state.value), { 2: 'fr' });
    equal(store.getSnapshot().map.has('1'), false);
    equal(await store.remove(9), true);
    equal(m.state.sets, 1);
  });

  test('読めない時は書かず false。書けない・効かないは false。効いたのに投げた時は true', async () => {
    const m = memory(BOTH);
    const store = L.createTripLocalLanguageStore(m.kv);
    m.state.failGet = true;
    equal(await store.remove(1), false);
    equal(m.state.sets, 0);
    m.state.failGet = false;
    m.state.failSet = true;
    equal(await store.remove(1), false);
    m.state.failSet = false;
    m.state.ignoreSet = true;
    equal(await store.remove(1), false);
    m.state.ignoreSet = false;
    m.state.throwAfter = true;
    equal(await store.remove(1), true);
    deepEqual(JSON.parse(m.state.value), { 2: 'fr' }, '最初の読みが失敗していても、ほかの行は残る');
  });

  test('最初の読みが失敗していた時の選択は、消した後の書き直しで戻らない', async () => {
    const m = memory(JSON.stringify({ 2: 'fr' }));
    const store = L.createTripLocalLanguageStore(m.kv);
    m.state.failGet = true;
    await store.choose(1, 'es');
    m.state.failGet = false;
    equal(await store.remove(1), true);
    await store.choose(3, 'de');
    deepEqual(JSON.parse(m.state.value), { 2: 'fr', 3: 'de' });
  });

  test('正しくない id は false。置き場が無い（Web）は true', async () => {
    equal(await L.createTripLocalLanguageStore(memory(BOTH).kv).remove(-1), false);
    equal(await L.createTripLocalLanguageStore(null).remove(1), true);
  });
});

describe('掃除の部品', () => {
  test('cache の直下の .csv のファイルだけ。1 つ失敗しても残りは消して、失敗は投げる', async () => {
    const deleted = [];
    globalThis.__cache = {
      names: ['a.csv', 'B.CSV', 'dir.csv', 'keep.txt', 'bad.csv', 'last.csv'],
      info: (p) => ({ exists: true, isDirectory: p.endsWith('dir.csv') }),
      delete: (p) => {
        if (p.endsWith('bad.csv')) throw new Error('EIO');
        deleted.push(p.slice('file:///c/'.length));
      },
    };
    const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
    register(`data:text/javascript,${encodeURIComponent(`
      const S = ${JSON.stringify({
        'expo-file-system/legacy': stub(`export const cacheDirectory = 'file:///c/';
          export const readDirectoryAsync = async () => globalThis.__cache.names;
          export const getInfoAsync = async (p) => globalThis.__cache.info(p);
          export const deleteAsync = async (p) => globalThis.__cache.delete(p);`),
        'expo-image': stub('export const Image = { clearDiskCache: async () => {}, clearMemoryCache: async () => {} };'),
      })};
      export async function resolve(s, c, next) { return Object.hasOwn(S, s) ? S[s] : next(s, c); }
    `)}`);
    const T = await import('./temp-files.native.ts');
    await T.removeCsvTempFiles().then(() => ok(false, '失敗を投げる'), () => {});
    deepEqual(deleted, ['a.csv', 'B.CSV', 'last.csv']);
  });
});

// ─── 静的な守り ────────────────────────────────────────────────────────────────

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sources(path);
    return /\.(tsx?|jsx?|cjs|mts|cts)$/.test(e.name) && !/\.(test|fixture)\.|\.d\.ts$/.test(e.name) ? [path] : [];
  });
}
/** コメントを外した中身（行の `//` は前が空白か行頭の時だけ） */
const CODE = new Map([...sources(join(ROOT, 'src')), ...sources(join(ROOT, 'modules'))].map((p) => [
  relative(ROOT, p).replace(/\\/g, '/'),
  readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1'),
]));
const filesWith = (re) => [...CODE].filter(([, code]) => re.test(code)).map(([name]) => name).sort();

describe('静的な守り', () => {
  test('trips・記録の DELETE の文は、hard-delete.ts と今までの history.ts の 3 文だけ', () => {
    ok(CODE.size > 200);
    const count = [...CODE].flatMap(([name, code]) => {
      const n = (code.match(/\bDELETE\s+FROM\s+["'`[]?(trips|conversion_history)\b/gi) ?? []).length;
      return n ? [[name, n]] : [];
    }).sort();
    deepEqual(count, [['src/db/queries/hard-delete.ts', 4], ['src/db/queries/history.ts', 3]]);
  });

  test('I-13：消す DB の関数の呼び手は PX-07 の実体と、PX-08 の全削除の実体（HD-06）だけ', () => {
    const only = ['src/db/queries/hard-delete.ts', 'src/lib/hard-delete/trip-delete.native.ts'];
    deepEqual(filesWith(/\bdeleteTripRow\b/), only);
    deepEqual(filesWith(/\bsweepTripHistory\b/), only);
    deepEqual(filesWith(/\bdeleteAllDbData\b/), ['src/db/queries/hard-delete.ts', 'src/lib/hard-delete/all-delete.native.ts']);
  });

  test('I-13：削除の流れを呼ぶのは、起動の続きの結線（HD-07）と旅行の削除の部品（HD-09）だけ。始めるのは部品だけ', () => {
    const impls = ['src/lib/hard-delete/trip-delete.native.ts', 'src/lib/hard-delete/trip-delete.ts'];
    const hook = 'src/hooks/use-hard-delete-resume.ts';
    const screen = 'src/components/trip-delete.tsx';
    deepEqual(filesWith(/\btripDeleteFor\b/), [screen, hook, ...impls]);
    deepEqual(filesWith(/\.deleteTrip\(/), [screen]);
    deepEqual(filesWith(/\bcreateTripDelete\b/), ['src/lib/hard-delete/trip-delete-flow-core.ts', ...impls].sort());
    deepEqual(filesWith(/from\s+['"][^'"]*hard-delete\/trip-delete(\.native)?['"]/), [screen, hook]);
  });

  test('removeTrip と削除の流れは、同じ付け替えの関数を使う', () => {
    ok(CODE.get('src/hooks/use-trips.native.ts').includes('await activateNextTrip('));
    ok(CODE.get('src/hooks/use-trips.ts').includes('applyActiveTrip(next, updatedNext,'));
    ok(CODE.get('src/lib/hard-delete/trip-delete-flow-core.ts').includes('await activateNextTrip('));
  });
});

/** キーごと消せる偽の kv。`fail` に入れた口は投げる */
function removableLanguage(initial) {
  const box = { value: initial, removed: 0, fail: new Set() };
  const must = (name) => { if (box.fail.has(name)) throw new Error(name); };
  box.kv = {
    get: async () => { must('get'); return box.value; },
    set: async (next) => { must('set'); box.value = next; },
    remove: async () => { must('remove'); box.removed += 1; box.value = null; },
  };
  return box;
}
const BROKEN_LANGUAGE = ['{"1":"ko","2":"th"', '[1]', 'null', `{"1":"ko","9":"${'x'.repeat(L.MAX_STORED_LENGTH)}"}`];

test('現地の言語：壊れた入れ物は空と読まない。画面は未選択・選ぶまで触らず、選んだら作り直す', async () => {
  for (const broken of BROKEN_LANGUAGE) {
    const box = removableLanguage(broken);
    const store = L.createTripLocalLanguageStore(box.kv);
    const snapshot = await store.load();
    deepEqual([snapshot.loaded, snapshot.map.size], [true, 0]);
    deepEqual([box.value, box.removed], [broken, 0], broken.slice(0, 20));
    await store.choose(3, 'ko');
    deepEqual([JSON.parse(box.value), box.removed], [{ 3: 'ko' }, 0]);
    equal(store.getSnapshot().map.get('3'), 'ko');
  }
});

test('現地の言語：旅行の完全な削除は、中身が壊れていればキーを丸ごと消して成功。後は保存できる', async () => {
  for (const broken of BROKEN_LANGUAGE) {
    const box = removableLanguage(broken);
    const store = L.createTripLocalLanguageStore(box.kv);
    equal(await store.remove(1), true, broken.slice(0, 20));
    deepEqual([box.value, box.removed], [null, 1]);
    await store.choose(3, 'ko');
    deepEqual(JSON.parse(box.value), { 3: 'ko' });
  }
});

test('現地の言語：kv の例外では消さずに失敗。消せなければ失敗。壊れていなければ、ほかの旅行の行が残る', async () => {
  for (const [initial, fail] of [['{"1":"ko"}', 'get'], ['{broken', 'get'], ['{broken', 'remove']]) {
    const box = removableLanguage(initial);
    box.fail.add(fail);
    equal(await L.createTripLocalLanguageStore(box.kv).remove(1), false, `${initial} ${fail}`);
    deepEqual([box.value, box.removed], [initial, 0]);
  }
  const box = removableLanguage('{"1":"ko","2":"th"}');
  equal(await L.createTripLocalLanguageStore(box.kv).remove(1), true);
  deepEqual([JSON.parse(box.value), box.removed], [{ 2: 'th' }, 0]);
});
