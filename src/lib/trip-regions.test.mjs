/**
 * 旅行の「行く国・地域」（PP-01・H-PP02・Human 決定 2026-12-25）の保存の部分。旅行 id → 国コードの一覧を kv に置く（SQLite の形は変えない）。
 * 守ること：壊れた値・知らないコード・重複・多すぎる数は捨てる／読めない時はほかの旅行の行を上書きしない／書けたかを返す／
 * 表示の名前は辞書だけから引く（端末の Hermes に `Intl.DisplayNames` は無い）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const R = await import('./trip-regions-core.ts');
const { assistHasUrl, assistHasVisible, assistStripInvisible } = await import('./proplus/assist-contract-core.ts');
const { CURRENCIES, CURRENCY_CODES } = await import('../constants/currencies.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { ASSIST_LIMITS } = await import('./proplus/assist-contract-core.ts');

function fakeKv(initial) {
  const data = { value: initial, writes: 0, failGet: false, failSet: false };
  return {
    data,
    kv: {
      async get() {
        if (data.failGet) throw new Error('get');
        return data.value;
      },
      async set(v) {
        if (data.failSet) throw new Error('set');
        data.writes += 1;
        data.value = v;
      },
    },
  };
}

test('壊れた入れ物は空・知らないコード・重複・型違い・キー違いは捨てる', () => {
  for (const raw of [null, undefined, '', '{', '[]', 'null', '1', 'x'.repeat(R.MAX_STORED_LENGTH + 1)]) equal(R.parseTripRegions(raw).size, 0, String(raw).slice(0, 10));
  const map = R.parseTripRegions(JSON.stringify({ 1: ['FR', 'FR', 'XX', 3, null, 'fr', 'IT'], 2: 'FR', 3: [], '-1': ['JP'], a: ['JP'], 4: ['ZZ'] }));
  deepEqual([...map], [['1', ['FR', 'IT']]]);
});

test('件数の上限：読む時も書く時も同じ。上限は相談の regions_max 以下', () => {
  const many = R.REGION_CODES.slice(0, R.MAX_TRIP_REGIONS + 5);
  deepEqual(R.normalizeRegions(many), many.slice(0, R.MAX_TRIP_REGIONS));
  const used = Object.values(ASSIST_LIMITS).map((l) => l.regions_max).filter((n) => n > 0);
  ok(used.length > 0 && used.every((n) => R.MAX_TRIP_REGIONS <= n), `${used}`);
});

test('旅行の数の上限：古い id から捨て、今書いた旅行は残す', async () => {
  const stored = {};
  for (let i = 10; i < 10 + R.MAX_STORED_TRIPS; i += 1) stored[i] = ['FR'];
  const { kv, data } = fakeKv(JSON.stringify(stored));
  equal(await R.createTripRegionsStore(kv).save(1, ['JP']), true);
  const after = JSON.parse(data.value);
  equal(Object.keys(after).length, R.MAX_STORED_TRIPS);
  deepEqual([after[1], after[10], after[11]], [['JP'], undefined, ['FR']]);
});

test('保存：書けたら true・読み直して反映。空の一覧はその旅行の行を消し、ほかの旅行は残す', async () => {
  const { kv, data } = fakeKv(JSON.stringify({ 2: ['KR'] }));
  const store = R.createTripRegionsStore(kv);
  equal(store.getSnapshot().status, 'idle');
  equal(await store.save(1, ['FR', 'IT']), true);
  deepEqual(JSON.parse(data.value), { 1: ['FR', 'IT'], 2: ['KR'] });
  deepEqual(R.regionsOf(store.getSnapshot().map, 1), ['FR', 'IT']);
  equal(await store.save(1, []), true);
  deepEqual(JSON.parse(data.value), { 2: ['KR'] });
  const writes = data.writes;
  equal(await store.remove(1), true, '行が無ければ書かずに true');
  equal(data.writes, writes);
});

test('読めない時は何も書かない（ほかの旅行の行を消さない）・書けない時は false', async () => {
  const { kv, data } = fakeKv(JSON.stringify({ 2: ['KR'] }));
  const store = R.createTripRegionsStore(kv);
  data.failGet = true;
  equal(await store.save(1, ['FR']), false);
  equal(await store.remove(2), false);
  equal(data.writes, 0);
  await store.load();
  equal(store.getSnapshot().status, 'failed');
  data.failGet = false;
  data.failSet = true;
  equal(await store.save(1, ['FR']), false);
  equal(await store.remove(2), false);
  data.failSet = false;
  await store.load();
  equal(store.getSnapshot().status, 'ready');
  deepEqual(R.regionsOf(store.getSnapshot().map, 2), ['KR']);
});

test('重なった保存は順に流れ、後の選択が残る', async () => {
  const { kv, data } = fakeKv(undefined);
  const store = R.createTripRegionsStore(kv);
  await Promise.all([store.save(1, ['FR']), store.save(2, ['KR']), store.save(1, ['IT'])]);
  deepEqual(JSON.parse(data.value), { 1: ['IT'], 2: ['KR'] });
});

test('不正な旅行 id は書かない', async () => {
  const { kv, data } = fakeKv(undefined);
  const store = R.createTripRegionsStore(kv);
  for (const id of [null, undefined, -1, 1.5, NaN]) equal(await store.save(id, ['FR']), false);
  equal(data.writes, 0);
});

test('使い回した id：新しい旅行を空で確定すると、前の旅行の国は出ない', async () => {
  const { kv, data } = fakeKv(JSON.stringify({ 5: ['FR'] }));
  equal(await R.createTripRegionsStore(kv).save(5, []), true);
  deepEqual(JSON.parse(data.value), {});
  equal(R.TRIP_REGIONS_STORAGE_KEY, 'trip_regions_v1');
});

test('一覧は CLDR の今の国と地域。通貨の表の国とユーロ圏の国を含み、まとまり・試験用・古い符号は無い。重複なし', () => {
  const fromCurrencies = CURRENCY_CODES.map((c) => CURRENCIES[c].region).filter((r) => r !== 'EU');
  for (const code of [...fromCurrencies, ...R.EUROZONE_REGIONS, 'KH', 'MO', 'GU', 'PE', 'XK']) ok(R.isRegionCode(code), code);
  for (const code of ['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ', 'AN', 'BU', 'CS', 'DD', 'SU', 'UK', 'YU', 'ZR', 'BV', 'HM', 'AC', 'CP', 'CQ', 'DG', 'TA', 'UM', 'EA', 'IC']) ok(!R.isRegionCode(code), code);
  equal(R.REGION_CODES.length, 244);
  equal(new Set(R.REGION_CODES).size, R.REGION_CODES.length);
});

test('全部の符号の名前（13 言語）が、相談の本文の決まり（中継と同じ判定）を通る', () => {
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const code of R.REGION_CODES) {
      const name = dict[R.regionNameKey(code)];
      ok(name.isWellFormed() && assistStripInvisible(name) === name && assistHasVisible(name) && !assistHasUrl(name) && !/\p{Cc}|[\u2028\u2029]/u.test(name), `${lang} ${code} ${name}`);
    }
  }
});

test('初めの 53 件の時に保存した物は、そのまま読める。知らない符号は捨てる', () => {
  const old = 'AE AT AU BE BG BR CA CH CN CY CZ DE DK EE EG ES FI FR GB GR HK HR HU ID IE IL IN IT JP KR LT LU LV MT MX MY NL NO NZ PH PL PT SA SE SG SI SK TH TR TW US VN ZA'.split(' ');
  equal(old.length, 53);
  for (const code of old) deepEqual([...R.parseTripRegions(JSON.stringify({ 1: [code] }))], [['1', [code]]]);
  deepEqual([...R.parseTripRegions('{"2":["XX","KH"]}')], [['2', ['KH']]]);
});

test('同じ言語の中で、名前が重なる符号は無い', () => {
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    const names = R.REGION_CODES.map((code) => dict[R.regionNameKey(code)]);
    deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], lang);
  }
});

test('名前の順：比べる道具が作れない端末では文字の順で、全部が返る', () => {
  const name = (code) => DICTIONARIES.ja[R.regionNameKey(code)];
  const real = Intl.Collator;
  try {
    Intl.Collator = function () { throw new Error('x'); };
    const out = R.sortRegionsByName(R.REGION_CODES, name, 'ja');
    equal(out.length, R.REGION_CODES.length);
    deepEqual(out.map(name), R.REGION_CODES.map(name).sort());
  } finally {
    Intl.Collator = real;
  }
});

test('名前は 13 言語の辞書に全部ある（Intl.DisplayNames を使わない）', () => {
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const code of R.REGION_CODES) ok(typeof dict[R.regionNameKey(code)] === 'string' && dict[R.regionNameKey(code)] !== '', `${lang} ${code}`);
  }
  equal(DICTIONARIES.ja['region.name.FR'], 'フランス');
  const code = readFileSync(new URL('./trip-regions-core.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  ok(!/DisplayNames/.test(code));
});

test('通貨からの候補：その国。ユーロはユーロ圏。知らない通貨は無し', () => {
  deepEqual(R.suggestedRegions('KRW'), ['KR']);
  deepEqual(R.suggestedRegions('EUR'), [...R.EUROZONE_REGIONS]);
  deepEqual(R.suggestedRegions('XXX'), []);
});

test('検索：名前（表示言語と日本語）とコードで当たる。大文字小文字を見ない', () => {
  const names = (lang) => (code) => DICTIONARIES[lang][R.regionNameKey(code)];
  const by = (q) => R.searchRegions(q, [names('en'), names('ja')]);
  deepEqual(by('fran'), ['FR']);
  deepEqual(by('フランス'), ['FR']);
  ok(by('kr').includes('KR'));
  deepEqual(by('  '), [...R.REGION_CODES]);
  deepEqual(by('zzzz'), []);
});

test('壊れた入れ物は「読めない」：保存でほかの旅行の行を消さない', async () => {
  for (const broken of ['{"2":["KR"],"3":["JP"]', '[1]', 'null', `{"2":["KR"],"9":"${'x'.repeat(R.MAX_STORED_LENGTH)}"}`]) {
    let value = broken;
    const store = R.createTripRegionsStore({ get: async () => value, set: async (next) => { value = next; } });
    await store.load();
    equal(store.getSnapshot().status, 'failed');
    equal(await store.save(1, ['FR']), false);
    equal(await store.save(1, []), false);
    equal(value, broken);
  }
});

/** キーごと消せる偽の kv。`fail` に入れた口は投げる */
function removable(initial) {
  const box = { value: initial, removed: 0, fail: new Set() };
  const must = (name) => { if (box.fail.has(name)) throw new Error(name); };
  box.kv = {
    get: async () => { must('get'); return box.value; },
    set: async (next) => { must('set'); box.value = next; },
    remove: async () => { must('remove'); box.removed += 1; box.value = null; },
  };
  return box;
}

test('旅行の完全な削除：中身が壊れていれば、キーを丸ごと消して成功。後は保存できる', async () => {
  for (const broken of ['{"2":["KR"],"3":["JP"]', '[1]', 'null', `{"2":["KR"],"9":"${'x'.repeat(R.MAX_STORED_LENGTH)}"}`]) {
    const box = removable(broken);
    const store = R.createTripRegionsStore(box.kv);
    equal(await store.remove(2), true, broken.slice(0, 20));
    deepEqual([box.value, box.removed, store.getSnapshot().status], [null, 1, 'ready']);
    equal(await store.save(1, ['FR']), true);
  }
});

test('旅行の完全な削除：kv の例外では消さずに失敗。消せなければ失敗。壊れていなければ、ほかの旅行の行が残る', async () => {
  for (const [initial, fail] of [['{"2":["KR"]}', 'get'], ['{broken', 'get'], ['{broken', 'remove']]) {
    const box = removable(initial);
    box.fail.add(fail);
    equal(await R.createTripRegionsStore(box.kv).remove(2), false, `${initial} ${fail}`);
    deepEqual([box.value, box.removed], [initial, 0]);
  }
  const box = removable('{"2":["KR"],"3":["JP"]}');
  equal(await R.createTripRegionsStore(box.kv).remove(2), true);
  deepEqual([JSON.parse(box.value), box.removed], [{ 3: ['JP'] }, 0]);
});

test('読みが返らなければ、10 秒で「読めない」にする。後で返れば読めた物になる', async () => {
  let release;
  let stall;
  let cancelled = 0;
  const store = R.createTripRegionsStore(
    { get: () => new Promise((resolve) => { release = resolve; }), set: async () => {} },
    (callback, ms) => { equal(ms, 10_000); stall = callback; return () => { cancelled += 1; }; },
  );
  const loading = store.load();
  await new Promise((resolve) => setTimeout(resolve, 0));
  equal(store.getSnapshot().status, 'idle');
  stall();
  equal(store.getSnapshot().status, 'failed');
  release('{"1":["FR"]}');
  await loading;
  equal(store.getSnapshot().status, 'ready');
  equal(cancelled, 1);
});

test('検索：記号と全角の違いを当てる。別の呼び方で当たる。丸ごと一致した国は先頭', () => {
  const names = (lang) => (code) => DICTIONARIES[lang][R.regionNameKey(code)];
  const by = (lang, q) => R.searchRegions(q, [names(lang), names('ja')]);
  for (const [lang, q, code] of [
    ['es', 'mexico', 'MX'], ['es', 'japon', 'JP'], ['es', 'peru', 'PE'], ['fr', 'egypte', 'EG'], ['pt', 'japao', 'JP'], ['ja', 'ＫＨ', 'KH'], ['en', "cote d'ivoire", 'CI'],
    ['ja', '英国', 'GB'], ['ja', '米国', 'US'], ['en', 'UK', 'GB'], ['en', 'USA', 'US'], ['en', 'UAE', 'AE'], ['ko', '한국', 'KR'], ['vi', 'Mỹ', 'US'], ['en', 'Herzegovina', 'BA'],
  ]) ok(by(lang, q).includes(code), `${lang} ${q}`);
  equal(by('en', 'UK')[0], 'GB');
  ok(by('en', 'UK').includes('UA'));
  equal(by('vi', 'Mỹ')[0], 'US');
});
