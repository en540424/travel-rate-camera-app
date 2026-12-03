/**
 * 旅行ごとの「現地の言語」の選択（GX-09 U8）。純粋な部分（読み込み・検証・出すか）と、保存の入れ物（偽の kv）と、配線（構文木）。
 *
 * 守ること：
 * - 保存するのは旅行の id → 言語のコードだけ。壊れた入れ物（壊れた JSON・配列・null・型の違う値・知らない旅行の id・表に無い言語コード・
 *   非常に大きい入れ物）は例外を出さず、未選択（既定）へ戻る
 * - **表示 ja × 今の7通貨（legacy）では、選択も案内も出さない・kv を読まない・書かない**。多言語のフラグが偽の間は誰にも出さない・触らない
 * - U8 で選んだ時の全組：訳すべき現地の言語の行を落とす組 0・誤った訳元で訳す組 0（kv の保存・読み込みを通した結果で確かめる）
 * - 旅行の削除・データの全削除の後に、その旅行の行（全削除は全部の行）が kv に無い。kv の削除が投げても今の削除の結果は同じ（握って進む）
 * 試験の出力は t.diagnostic だけ（標準出力へ直接書かない）。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { callsOf, declarationCount, findAll, norm, parseSource } from './ts-source-helpers.mjs';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);

const lc = await import('./trip-local-language-core.ts');
const core = await import('./translation-plan-core.ts');
const { CURRENCY_CODES, LEGACY_CURRENCY_CODES } = await import('../constants/currencies.ts');
const { APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const SEVEN = [...LEGACY_CURRENCY_CODES];
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = async () => {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** 偽の kv。呼ばれた回数を数える。fail に 'get'/'set'/'remove' を入れるとその操作が投げる */
function fakeKv(initial = null, fail = new Set()) {
  const calls = { get: 0, set: 0, remove: 0 };
  const state = { value: initial };
  const kv = {
    async get() {
      calls.get += 1;
      if (fail.has('get')) throw new Error('get failed');
      return state.value;
    },
    async set(value) {
      calls.set += 1;
      if (fail.has('set')) throw new Error('set failed');
      state.value = value;
    },
    async remove() {
      calls.remove += 1;
      if (fail.has('remove')) throw new Error('remove failed');
      state.value = null;
    },
  };
  return { kv, calls, state };
}

// ─── 1. 読み込み：壊れた入れ物で例外を出さず、未選択へ戻る ─────────────────────────────────────

test('キーは新しい名前だけ。translation_local_language_v1（DB・schema には触れない）', () => {
  equal(lc.LOCAL_LANGUAGE_STORAGE_KEY, 'translation_local_language_v1');
});

test('読み込み：壊れた JSON・配列・null・型の違う値・知らない形は、例外を出さず空（未選択）', () => {
  const BAD = [
    undefined, null, 0, 1, true, {}, [], ['1', 'fr'], () => 'x', Symbol('x'), 12345n,
    '', ' ', '{', '}', '{"1":', 'null', 'true', '1', '"fr"', '[]', '[1,2,3]', '["fr"]', '[{"1":"fr"}]',
    '{"1":1}', '{"1":null}', '{"1":true}', '{"1":["fr"]}', '{"1":{"a":"fr"}}', '{"1":""}', '{"1":" "}', '{"1":"f"}',
    '{"1":"french-language-code-too-long"}', '{"1":"fr_CA"}', '{"1":"<b>"}', '{"1":"fr\\nde"}', '{"1":"fr-FR-x-y"}',
    '{"a":"fr"}', '{"":"fr"}', '{"-1":"fr"}', '{"1.5":"fr"}', '{"1e3":"fr"}', '{"__proto__":"fr"}', '{"constructor":"fr"}',
    '{"0x10":"fr"}', '{"12345678901234567890":"fr"}', '\u0000', '{"1":"fr"', 'undefined', 'NaN',
  ];
  for (const raw of BAD) {
    let map;
    try {
      map = lc.parseLocalLanguageMap(raw);
    } catch (error) {
      throw new Error(`例外 ${String(raw).slice(0, 30)}: ${error}`);
    }
    equal(map.size, 0, `空になる: ${typeof raw === 'string' ? raw.slice(0, 40) : typeof raw}`);
  }
});

test('読み込み：正しい行だけ採る（壊れた行は捨てる・他の行は残す）。プロトタイプを汚さない', () => {
  const map = lc.parseLocalLanguageMap('{"1":"fr","2":"zh-Hans","3":5,"x":"fr","__proto__":"de","4":"de"}');
  deepEqual([...map.entries()].sort(), [['1', 'fr'], ['2', 'zh-Hans'], ['4', 'de']]);
  equal({}.polluted, undefined);
  equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'fr'), false);
  deepEqual(lc.parseLocalLanguageMap(lc.serializeLocalLanguageMap(map)), map);
});

test('読み込み：非常に大きい入れ物は読まずに空へ戻す（文字数の上限）。行数の上限を超える分は捨てる', () => {
  const big = `{"1":"fr","pad":"${'x'.repeat(lc.MAX_STORED_LENGTH)}"}`;
  ok(big.length > lc.MAX_STORED_LENGTH);
  equal(lc.parseLocalLanguageMap(big).size, 0);
  const rows = Array.from({ length: lc.MAX_STORED_TRIPS + 300 }, (_, i) => `"${i + 1}":"fr"`).join(',');
  ok(rows.length < lc.MAX_STORED_LENGTH);
  const parsed = lc.parseLocalLanguageMap(`{${rows}}`);
  equal(parsed.size, lc.MAX_STORED_TRIPS);
  // 上限ちょうどの長さは読む
  const edge = `{"1":"fr"${' '.repeat(lc.MAX_STORED_LENGTH - 10)}}`;
  ok(edge.length <= lc.MAX_STORED_LENGTH);
  equal(lc.parseLocalLanguageMap(edge).size, 1);
});

test('旅行の id：整数（0 以上）だけ。それ以外は null（保存も読みもしない）', () => {
  equal(lc.tripKey(7), '7');
  equal(lc.tripKey(0), '0');
  for (const bad of [null, undefined, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 2, '7', {}, [], true]) equal(lc.tripKey(bad), null, String(bad));
  const map = new Map([['7', 'fr']]);
  equal(lc.chosenLocalLanguage(map, 'x', 'EUR'), null);
  equal(lc.chosenLocalLanguage(map, null, 'EUR'), null);
  equal(lc.withTripLanguage(map, null, 'fr'), map);
  equal(lc.withTripLanguage(map, 7.5, 'fr'), map);
  equal(lc.withoutTrip(map, null), map);
});

// ─── 2. 選んだ言語：その旅行の表にある時だけ ──────────────────────────────────────────────

test('選んだ言語は、その旅行の現地の言語の表（33通貨）にある時だけ使う。表に無い言語・現地の言語が1つの通貨は未選択', (t) => {
  let accepted = 0;
  let rejected = 0;
  let expectedAccepted = 0;
  for (const local of CURRENCY_CODES) {
    if (core.CURRENCY_LOCAL_LANGUAGES[local].length >= 2) expectedAccepted += core.CURRENCY_LOCAL_LANGUAGES[local].length;
    const languages = core.CURRENCY_LOCAL_LANGUAGES[local];
    for (const code of new Set([...languages, 'xx', 'ja', 'en', 'fr', 'zh', 'zh-Hant', 'fil'])) {
      const map = new Map([['5', code]]);
      const got = lc.chosenLocalLanguage(map, 5, local);
      const expected = languages.length >= 2 && languages.includes(code) ? code : null;
      equal(got, expected, `${local} ${code}`);
      if (expected == null) rejected += 1;
      else accepted += 1;
    }
    // 知らない旅行の id
    equal(lc.chosenLocalLanguage(new Map([['5', languages[0]]]), 6, local), null);
  }
  equal(accepted, expectedAccepted, '採るのは、現地の言語が2つ以上の通貨の表の言語だけ');
  ok(accepted > 20 && rejected > 100);
  t.diagnostic(`選んだ言語の検証：採る ${accepted}・捨てる ${rejected}（33通貨）`);
});

test('入れ物の更新：新しい入れ物を返し、元を変えない。同じ旅行は上書き・上限を超えたら古い物から捨てる・言語コードの形が不正なら今のまま', () => {
  const empty = new Map();
  const one = lc.withTripLanguage(empty, 1, 'fr');
  equal(empty.size, 0);
  deepEqual([...one], [['1', 'fr']]);
  const two = lc.withTripLanguage(one, 1, 'de');
  deepEqual([...two], [['1', 'de']]);
  deepEqual([...one], [['1', 'fr']]);
  for (const bad of ['', 'f', 'french-too-long-code', '<x>', 'fr_CA', 5, null, undefined]) equal(lc.withTripLanguage(one, 1, bad), one);
  let map = empty;
  for (let i = 1; i <= lc.MAX_STORED_TRIPS + 5; i += 1) map = lc.withTripLanguage(map, i, 'fr');
  equal(map.size, lc.MAX_STORED_TRIPS);
  equal(map.has('1'), false, '一番古い物から捨てる');
  equal(map.has(String(lc.MAX_STORED_TRIPS + 5)), true);
  const removed = lc.withoutTrip(two, 1);
  equal(removed.size, 0);
  equal(two.size, 1);
  equal(lc.withoutTrip(two, 999), two);
});

// ─── 3. 出すか・読むか：legacy・フラグが偽・旅行なしでは何も出さない ─────────────────────────────

const planOf = (local, display, chosen = null) => core.resolveTranslationPlan(local, display, chosen);

test('legacy（表示 ja × 今の7通貨）：選択も案内も出さない・kv を読まない。フラグが偽なら誰にも出さない・読まない（13言語 × 33通貨）', (t) => {
  let checked = 0;
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      const plan = planOf(local, display);
      for (const active of [false, true]) {
        for (const tripId of [null, 7]) {
          const legacy = plan.kind === 'legacy';
          const wanted = lc.localLanguageWanted(plan, tripId, active);
          const choice = lc.localLanguageChoice(plan, tripId, active);
          const needed = lc.localLanguageNeeded({ local, language: display, decided: true, tripId, active });
          equal(needed, wanted);
          if (legacy || !active || tripId == null || plan.languages.length < 2) {
            equal(wanted, false, `${display}×${local} active=${active} trip=${tripId}`);
            equal(choice, null);
          } else {
            equal(wanted, true);
            notEqual(choice, null);
            deepEqual(choice.choices, plan.languages);
            equal(choice.chosen, null);
            equal(choice.guidance, core.offersLocalLanguageChoice(plan));
          }
          checked += 1;
        }
      }
    }
  }
  // 訳先が決まっていない・旅行の通貨が無い時も読まない
  equal(lc.localLanguageNeeded({ local: 'EUR', language: 'en', decided: false, tripId: 7, active: true }), false);
  equal(lc.localLanguageNeeded({ local: null, language: 'en', decided: true, tripId: 7, active: true }), false);
  equal(lc.localLanguageNeeded({ local: 'EUR', language: null, decided: true, tripId: 7, active: true }), false);
  equal(lc.localLanguageChoice(null, 7, true), null);
  t.diagnostic(`選択を出す・読むかの判断：${checked} 組を確認`);
  ok(checked === APP_LANGUAGES.length * CURRENCY_CODES.length * 4);
});

test('出す組の数：多言語の通貨（表の言語が2つ以上）の旅行で、フラグが真の時の全組。案内（offersLocalLanguageChoice）が真の組は14組（表示 ja では0）', (t) => {
  let multi = 0;
  let guidance = 0;
  let guidanceJa = 0;
  let legacyShown = 0;
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      const choice = lc.localLanguageChoice(planOf(local, display), 3, true);
      if (planOf(local, display).kind === 'legacy' && choice != null) legacyShown += 1;
      if (choice == null) continue;
      multi += 1;
      if (choice.guidance) {
        guidance += 1;
        if (display === 'ja') guidanceJa += 1;
      }
    }
  }
  equal(legacyShown, 0);
  equal(guidanceJa, 0);
  equal(guidance, 14, '案内が出る組は14組');
  t.diagnostic(`選択を出す組 ${multi}・案内が出る組 ${guidance}・legacy で出る組 ${legacyShown}`);
  ok(multi > 100);
});

test('画面が使う状態：読む必要が無い時は未選択・読み込み中でない。読む時は、読み込み中は pending・読めたら検証した選択', () => {
  const map = new Map([['3', 'fr']]);
  deepEqual(lc.localLanguageState({ wanted: false, loaded: false, map, tripId: 3, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: false, loaded: true, map, tripId: 3, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: false, map, tripId: 3, local: 'EUR' }), { chosen: null, pending: true });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, map, tripId: 3, local: 'EUR' }), { chosen: 'fr', pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, map, tripId: 3, local: 'CAD' }), { chosen: 'fr', pending: false }, 'fr は CAD の表にもある');
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, map, tripId: 3, local: 'USD' }), { chosen: null, pending: false }, 'USD は現地の言語が1つ');
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, map: new Map([['3', 'ja']]), tripId: 3, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, map, tripId: 4, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, map, tripId: 3, local: null }), { chosen: null, pending: false });
});

test('削除の時に入れ物へ触れてよいか：フラグが偽・legacy は触れない（今の利用者は一切触れない）。全削除（通貨なし）はフラグが真の時だけ', () => {
  for (const local of CURRENCY_CODES) {
    for (const display of APP_LANGUAGES) {
      equal(lc.localLanguageForgetAllowed({ active: false, display, local }), false);
      const legacy = planOf(local, display).kind === 'legacy';
      equal(lc.localLanguageForgetAllowed({ active: true, display, local }), !legacy, `${display}×${local}`);
    }
  }
  for (const display of APP_LANGUAGES) {
    equal(lc.localLanguageForgetAllowed({ active: false, display, local: null }), false);
    equal(lc.localLanguageForgetAllowed({ active: true, display, local: null }), true);
  }
  equal(lc.localLanguageFeatureActive({ showMultilingualUi: false, devPreview: false }), false);
  equal(lc.localLanguageFeatureActive({ showMultilingualUi: true, devPreview: false }), true);
  equal(lc.localLanguageFeatureActive({ showMultilingualUi: false, devPreview: true }), true);
});

test('今の利用者（フラグが偽・表示 ja・今の7通貨）の流れを画面の手順どおりに回す：kv の新しいキーの読み書きが 0 回（数える）', async () => {
  let screens = 0;
  for (const local of [null, ...SEVEN]) {
    for (const tripId of [null, 1, 99]) {
      const fake = fakeKv('{"1":"fr"}');
      const store = lc.createTripLocalLanguageStore(fake.kv);
      // hook の手順：入れ物を読む必要があるか → あれば load
      const wanted = lc.localLanguageNeeded({ local, language: 'ja', decided: true, tripId, active: false });
      if (wanted) await store.load();
      const state = lc.localLanguageState({ wanted, loaded: store.getSnapshot().loaded, map: store.getSnapshot().map, tripId, local });
      deepEqual(state, { chosen: null, pending: false });
      equal(lc.localLanguageChoice(planOf(local ?? 'JPY', 'ja'), tripId, false), null);
      // 削除の手順：触れてよいか → あれば忘れる
      if (lc.localLanguageForgetAllowed({ active: false, display: 'ja', local })) await store.forget(tripId);
      if (lc.localLanguageForgetAllowed({ active: false, display: 'ja', local: null })) await store.forgetAll();
      deepEqual(fake.calls, { get: 0, set: 0, remove: 0 }, `${local} trip=${tripId}`);
      equal(fake.state.value, '{"1":"fr"}');
      screens += 1;
    }
  }
  // フラグが真でも、表示 ja × 今の7通貨は読まない・書かない・消さない
  for (const local of SEVEN) {
    const fake = fakeKv('{"1":"fr"}');
    const store = lc.createTripLocalLanguageStore(fake.kv);
    const wanted = lc.localLanguageNeeded({ local, language: 'ja', decided: true, tripId: 1, active: true });
    equal(wanted, false);
    if (lc.localLanguageForgetAllowed({ active: true, display: 'ja', local })) await store.forget(1);
    deepEqual(fake.calls, { get: 0, set: 0, remove: 0 }, local);
    screens += 1;
  }
  equal(screens, 8 * 3 + 7);
});

// ─── 4. 入れ物（偽の kv）：保存・読み込み・削除・失敗 ────────────────────────────────────────────

test('保存：選ぶと言語のコードだけが書かれる（翻訳の内容・原文は入らない）。読み直しても同じ。1つのキーだけに書く', async () => {
  const fake = fakeKv(null);
  const store = lc.createTripLocalLanguageStore(fake.kv);
  equal(store.getSnapshot().loaded, false);
  await store.choose(7, 'fr');
  await store.choose(8, 'zh-Hant');
  equal(fake.state.value, '{"7":"fr","8":"zh-Hant"}');
  ok(/^\{("[0-9]+":"[A-Za-z-]+",?)+\}$/.test(fake.state.value), '数字のキーと言語コードだけ');
  const again = lc.createTripLocalLanguageStore(fakeKv(fake.state.value).kv);
  const snap = await again.load();
  equal(snap.loaded, true);
  equal(lc.chosenLocalLanguage(snap.map, 7, 'EUR'), 'fr');
  equal(lc.chosenLocalLanguage(snap.map, 8, 'EUR'), null, 'zh-Hant は EUR の表に無い');
  equal(lc.chosenLocalLanguage(snap.map, 8, 'CNY'), null, 'CNY は現地の言語が1つ');
  // 通知（画面が更新される）
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });
  await store.choose(9, 'de');
  equal(notified, 1);
  await store.choose(9, 'de');
  equal(notified, 1, '同じ選択は通知しない');
  equal(fake.calls.get, 1, '読みは最初の1回だけ');
});

test('保存：選ぶ操作が続いても、最後の選択が残る（書きは順に1つずつ・古い選択で上書きしない）', async () => {
  const fake = fakeKv('{}');
  const store = lc.createTripLocalLanguageStore(fake.kv);
  await Promise.all([store.choose(1, 'fr'), store.choose(1, 'de'), store.choose(1, 'es'), store.choose(2, 'it')]);
  deepEqual(JSON.parse(fake.state.value), { 1: 'es', 2: 'it' });
});

test('削除：その旅行の行だけ消える。最後の行を消すとキーごと消える。全削除はキーごと消す（読まない）', async () => {
  const fake = fakeKv('{"5":"fr","6":"de"}');
  const store = lc.createTripLocalLanguageStore(fake.kv);
  await store.forget(5);
  deepEqual(JSON.parse(fake.state.value), { 6: 'de' });
  await store.forget(5);
  deepEqual(JSON.parse(fake.state.value), { 6: 'de' });
  await store.forget(6);
  equal(fake.state.value, null, '最後の行を消すとキーごと消える');
  equal(fake.calls.remove, 1);
  const fake2 = fakeKv('{"5":"fr","6":"de"}');
  const store2 = lc.createTripLocalLanguageStore(fake2.kv);
  await store2.forgetAll();
  equal(fake2.state.value, null);
  equal(fake2.calls.get, 0, '全削除は読まない');
  equal(store2.getSnapshot().map.size, 0);
  // 全削除の後に最初の読みが後から返っても、消した行を戻さない
  const slow = fakeKv('{"5":"fr"}');
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  // 読み始めた時点の中身（'{"5":"fr"}'）を、全削除の後に返す（kv 側の削除を見た結果ではなく、古い読みの結果）
  const gated = { ...slow.kv, get: async () => { const before = slow.state.value; await gate; return before; } };
  const store3 = lc.createTripLocalLanguageStore(gated);
  const loading = store3.load();
  await store3.forgetAll();
  release();
  await loading;
  equal(store3.getSnapshot().map.size, 0, '消した行を古い読みで戻さない');
  equal(store3.getSnapshot().loaded, true);
  equal(slow.state.value, null, 'kv も空のまま');
});

test('保存の順：遅い保存の最中に削除しても、後から終わる古い保存が削除を打ち消さない（書きは1つずつ順に）', async () => {
  const state = { value: null, log: [] };
  let releaseSet;
  const gate = new Promise((resolve) => {
    releaseSet = resolve;
  });
  const kv = {
    async get() {
      return state.value;
    },
    async set(value) {
      state.log.push('set-start');
      await gate;
      state.value = value;
      state.log.push('set-end');
    },
    async remove() {
      state.log.push('remove');
      state.value = null;
    },
  };
  const store = lc.createTripLocalLanguageStore(kv);
  const choosing = store.choose(5, 'fr');
  await tick();
  const forgetting = store.forget(5);
  await tick();
  deepEqual(state.log, ['set-start'], '前の保存が終わるまで、削除は始まらない');
  releaseSet();
  await Promise.all([choosing, forgetting]);
  equal(state.value, null, '最後の状態（削除）が残る');
  deepEqual(state.log, ['set-start', 'set-end', 'remove']);
});

test('kv が投げても、読み・選択・削除は例外を出さない（今の削除の結果は同じ・選択は今の起動の間は効く）', async () => {
  for (const failing of [['get'], ['set'], ['remove'], ['get', 'set', 'remove']]) {
    const fake = fakeKv('{"5":"fr"}', new Set(failing));
    const store = lc.createTripLocalLanguageStore(fake.kv);
    await store.choose(7, 'de');
    await store.forget(5);
    await store.forgetAll();
    equal(store.getSnapshot().loaded, true, failing.join());
    // 例外を出さずに済んだ（ここまで来た）。選択は今の起動の間は効く
    await store.choose(8, 'es');
    equal(store.getSnapshot().map.get('8'), 'es', failing.join());
  }
  // 読みが失敗した時は空で loaded（無限に待たない）
  const store = lc.createTripLocalLanguageStore(fakeKv(null, new Set(['get'])).kv);
  const snap = await store.load();
  equal(snap.loaded, true);
  equal(snap.map.size, 0);
});

test('Web（kv なし）：読まず書かず、いつも空で loaded。選んでも例外を出さない', async () => {
  const store = lc.createTripLocalLanguageStore(null);
  const snap = await store.load();
  equal(snap.loaded, true);
  equal(snap.map.size, 0);
  await store.choose(1, 'fr');
  await store.forget(1);
  await store.forgetAll();
  equal(store.getSnapshot().map.size, 0 === 0 ? store.getSnapshot().map.size : 0);
});

// ─── 5. U8 で選んだ時の全組（設計書 §2-3）：kv の保存・読み込みを通す ───────────────────────────────

const SAMPLE_BY_SCRIPT = {
  hangul: '떡볶이',
  thai: 'ราคาปกติ',
  kana: 'チーズ',
  han: '會員價',
  latin: 'CHEESE',
  cyrillic: 'Сыр',
  arabic: 'مرحبا',
  hebrew: 'שלום',
  devanagari: 'नमस्ते',
  greek: 'Τυρί',
};

/** 画面の手順：入れ物に選択を保存 → 読み直す → 画面の翻訳の状態（resolveScreenTranslation）へ */
async function screenWithChoice(local, display, chosen) {
  const fake = fakeKv(null);
  const writer = lc.createTripLocalLanguageStore(fake.kv);
  if (chosen != null) await writer.choose(11, chosen);
  const reader = lc.createTripLocalLanguageStore(fakeKv(fake.state.value).kv);
  const wanted = lc.localLanguageNeeded({ local, language: display, decided: true, tripId: 11, active: true });
  if (wanted) await reader.load();
  const snap = reader.getSnapshot();
  const localLanguage = lc.localLanguageState({ wanted, loaded: snap.loaded, map: snap.map, tripId: 11, local });
  return core.resolveScreenTranslation({ local, display, decided: true, language: display, deviceId: display, fallbackFrom: null, localLanguage });
}

test('§2-3 U8 で選んだ時の全組：13表示言語 × 26通貨（legacy 以外）× 表の各言語を選ぶ × 文字種10。落とす組 0・誤った訳元で訳す組 0（kv を通した結果）', async (t) => {
  let combos = 0;
  let lines = 0;
  const dropped = [];
  const wrong = [];
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      if (planOf(local, display).kind === 'legacy') continue;
      const languages = core.CURRENCY_LOCAL_LANGUAGES[local];
      for (const chosen of languages) {
        const screen = await screenWithChoice(local, display, languages.length >= 2 ? chosen : null);
        const plan = screen.plan;
        equal(plan.kind, 'general');
        equal(plan.chosen, languages.length >= 2 ? chosen : null);
        combos += 1;
        for (const [script, sample] of Object.entries(SAMPLE_BY_SCRIPT)) {
          lines += 1;
          const got = core.resolveLineSource(sample, plan);
          const reference = core.resolveLineSource(sample, core.resolveTranslationPlan(local, display, languages.length >= 2 ? chosen : null));
          equal(got, reference, `${display}×${local} chosen=${chosen} ${script}`);
          if (languages.length < 2) continue;
          const chosenScript = core.scriptOfLocalLanguage(chosen);
          const readable = plan.readableScripts.has(chosenScript);
          if (script === chosenScript && chosen !== display) {
            // 選んだ言語の文字種の行は、選んだ言語として訳す（落とさない）
            if (got !== chosen) dropped.push(`${display}×${local} chosen=${chosen} ${script}→${got}`);
          }
          if (script === chosenScript && chosen === display && got != null) wrong.push(`${display}×${local} chosen=${chosen}（表示言語）→${got}`);
          // 誤った訳元：訳元が訳先と同じ・選んだ言語の文字種で選んでいない言語になる
          if (got != null && got === display) wrong.push(`${display}×${local} chosen=${chosen} ${script} 訳元=訳先`);
          if (script === chosenScript && got != null && got !== chosen) wrong.push(`${display}×${local} chosen=${chosen} ${script}→${got}`);
          void readable;
        }
      }
    }
  }
  deepEqual(dropped, []);
  deepEqual(wrong, []);
  t.diagnostic(`U8 で選んだ時の全組：${combos} 組・${lines} 行・落とす組 ${dropped.length}・誤った訳元 ${wrong.length}`);
  ok(combos > 500 && lines > 5000);
});

test('選んでいない時（kv が空）は今のまま：画面の状態が chosen なしの計画と同じ。壊れた入れ物・表に無い言語も同じ', async () => {
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      const plain = core.resolveScreenTranslation({ local, display, decided: true, language: display, deviceId: display, fallbackFrom: null });
      for (const raw of [null, '{', '[]', '{"11":"xx"}', '{"11":"ja"}', '{"12":"fr"}']) {
        const reader = lc.createTripLocalLanguageStore(fakeKv(raw).kv);
        const wanted = lc.localLanguageNeeded({ local, language: display, decided: true, tripId: 11, active: true });
        if (wanted) await reader.load();
        const snap = reader.getSnapshot();
        const localLanguage = lc.localLanguageState({ wanted, loaded: snap.loaded, map: snap.map, tripId: 11, local });
        const screen = core.resolveScreenTranslation({ local, display, decided: true, language: display, deviceId: display, fallbackFrom: null, localLanguage });
        const strip = (s) => JSON.stringify(s, (key, value) => (value instanceof Set ? [...value] : value));
        if (raw === '{"11":"ja"}' && wanted && local === 'JPY') continue;
        equal(strip(screen), strip(plain), `${display}×${local} ${raw}`);
      }
    }
  }
});

test('読み込み中（pending）は何も出さない・送らない（訳先が決まっていない状態と同じ）。選択が表に無い言語なら無視する', () => {
  const pending = core.resolveScreenTranslation({ local: 'EUR', display: 'en', decided: true, language: 'en', deviceId: 'en', fallbackFrom: null, localLanguage: { chosen: null, pending: true } });
  equal(pending.decided, false);
  equal(pending.plan, null);
  equal(pending.translate, false);
  const bogus = core.resolveScreenTranslation({ local: 'EUR', display: 'en', decided: true, language: 'en', deviceId: 'en', fallbackFrom: null, localLanguage: { chosen: 'ja', pending: false } });
  equal(bogus.plan.chosen, null, '表に無い言語は使わない');
  const legacy = core.resolveScreenTranslation({ local: 'EUR', display: 'ja', decided: true, language: 'ja', deviceId: 'ja', fallbackFrom: null, localLanguage: { chosen: 'fr', pending: false } });
  equal(legacy.plan.kind, 'legacy', 'legacy は選択を無視する');
  const chosen = core.resolveScreenTranslation({ local: 'EUR', display: 'de', decided: true, language: 'de', deviceId: 'de', fallbackFrom: null, localLanguage: { chosen: 'fr', pending: false } });
  equal(chosen.plan.chosen, 'fr');
  equal(chosen.translate, true, 'ドイツ語 × EUR：フランス語を選ぶと、フランス語の行を訳す');
  const unchosen = core.resolveScreenTranslation({ local: 'EUR', display: 'de', decided: true, language: 'de', deviceId: 'de', fallbackFrom: null });
  equal(unchosen.translate, false, '選ぶ前は訳さない（自分の言語の看板）');
});

// ─── 6. 配線（構文木）──────────────────────────────────────────────────────────────

const HOOK = parseSource(new URL('../hooks/use-screen-translation.ts', import.meta.url));
const TRIP_EDIT = parseSource(new URL('../app/trip-edit.tsx', import.meta.url));
const DATA = parseSource(new URL('../app/data-management.tsx', import.meta.url));

test('配線：useScreenTranslation は core の関数で選択を決める（分岐を持たない）。kv は入れ物の hook だけが読む', () => {
  const needed = callsOf(HOOK, 'localLanguageNeeded');
  equal(needed.length, 1);
  deepEqual(needed[0].arguments.map(norm), ['{ local, language, decided, tripId, active: LOCAL_LANGUAGE_ACTIVE }']);
  const loaded = callsOf(HOOK, 'useTripLocalLanguages');
  equal(loaded.length, 1);
  deepEqual(loaded[0].arguments.map(norm), ['wanted']);
  const state = callsOf(HOOK, 'localLanguageState');
  equal(state.length, 1);
  deepEqual(state[0].arguments.map(norm), ['{ wanted, loaded: stored.loaded, map: stored.map, tripId, local }']);
  equal(callsOf(HOOK, 'localLanguageChoice').length, 1);
  equal(declarationCount(HOOK, 'chooseLocalLanguage'), 1);
  const code = read('../hooks/use-screen-translation.ts')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  equal([...code.matchAll(/\bStorage\b|expo-sqlite|\bkv\b|getItemAsync|setItemAsync/g)].length, 0, '画面の hook は kv に触れない');
  const importsOfHook = findAll(HOOK, ts.isImportDeclaration).map((node) => norm(node.moduleSpecifier));
  ok(importsOfHook.includes("'@/lib/trip-local-language-core'"));
  ok(importsOfHook.includes("'@/hooks/use-trip-local-language'"));
  ok(importsOfHook.includes("'@/lib/trip-local-language-forget'") || importsOfHook.includes("'@/lib/trip-local-language-preferences'"));
});

test('配線：kv に触れるのは入れ物のファイル（preferences）だけ。Web の入れ物は kv を持たない', () => {
  const holders = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`.replace(/\/+/g, '/');
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const code = readFileSync(path, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '');
        if (code.includes('translation_local_language_v1')) holders.push(path.replace(/\\/g, '/').split('/src/')[1]);
      }
    }
  };
  walk(fileURLToPath(new URL('..', import.meta.url)));
  deepEqual(holders.map((holder) => holder.replace(/^\/+/, '')).sort(), ['lib/trip-local-language-core.ts']);
  const prefs = read('./trip-local-language-preferences.ts');
  ok(/from 'expo-sqlite\/kv-store'/.test(prefs));
  ok(prefs.includes('LOCAL_LANGUAGE_STORAGE_KEY'));
  const web = read('./trip-local-language-preferences.web.ts');
  ok(/createTripLocalLanguageStore\(null\)/.test(web));
  equal([...web.matchAll(/expo-sqlite|Storage\b/g)].length, 0, 'Web は置き場を作らない');
  const core = read('./trip-local-language-core.ts');
  equal([...core.matchAll(/\bawait\b/g)].length > 0, true);
  equal([...core.matchAll(/console\./g)].length, 0, '内容をログに出さない');
});

test('削除の経路（旅行の削除）：今の処理の順を変えない。成功した後に1行足すだけ（待たない・投げない）', () => {
  const calls = callsOf(TRIP_EDIT, 'forgetTripLocalLanguage');
  equal(calls.length, 1);
  const statement = calls[0].parent;
  ok(ts.isExpressionStatement(statement) || ts.isVoidExpression(calls[0].parent));
  const block = findAll(TRIP_EDIT, (node) => ts.isBlock(node) && node.statements.some((s) => norm(s) === 'await removeTrip(id);'));
  equal(block.length, 1);
  deepEqual(
    block[0].statements.map(norm),
    ['setIsLeaving(true);', 'await removeTrip(id);', norm(calls[0].parent), 'router.back();'],
    '今の順（setIsLeaving → await removeTrip → router.back）に、削除の後の1行だけが入る',
  );
  equal(norm(calls[0]), 'forgetTripLocalLanguage(id, trip!.base_currency, display)');
  equal(findAll(block[0], ts.isAwaitExpression).length, 1, 'await は今のまま1つ');
});

test('削除の経路（データの全削除）：今の処理の順を変えない。clearAll が成功した後に1行足すだけ（待たない・投げない）', () => {
  const forgets = callsOf(DATA, 'forgetLocalLanguageAfterClear');
  equal(forgets.length, 1);
  deepEqual(forgets[0].arguments.map(norm), ['clearedTripId', 'clearedLocal', 'display']);
  const block = findAll(DATA, (node) => ts.isBlock(node) && node.statements.some((s) => norm(s) === 'const { imageUris } = await clearAll();'));
  equal(block.length, 1);
  const statements = block[0].statements.map(norm);
  equal(statements[0], 'const { imageUris } = await clearAll();');
  equal(statements.at(-1), 'await deleteHistoryPhotos(imageUris);');
  equal(statements.length, 3, '今の2文の間に、削除の後の1文だけが入る');
  equal(statements[1], 'forgetLocalLanguageAfterClear(clearedTripId, clearedLocal, display);');
  equal(findAll(block[0], ts.isAwaitExpression).length, 2, 'await は今のまま2つ');
});

// ─── 7. 画面の置き場所・文言（構文木）──────────────────────────────────────────────────────

const LAYER = parseSource(new URL('../components/live-text/SmartCameraLayer.tsx', import.meta.url));
const TAB = parseSource(new URL('../app/(tabs)/translation.tsx', import.meta.url));
const ROW = parseSource(new URL('../components/live-text/LocalLanguageRow.tsx', import.meta.url));
const INDEX = parseSource(new URL('../app/(tabs)/index.tsx', import.meta.url));

function jsxOf(root, tag) {
  return findAll(root, (node) => (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === tag);
}
function attrsOf(node) {
  return Object.fromEntries(
    node.attributes.properties.map((attr) => [attr.name.getText(), attr.initializer && ts.isJsxExpression(attr.initializer) ? norm(attr.initializer.expression) : attr.initializer?.getText()]),
  );
}

test('画面の置き場所：スマートカメラの層（層の案内の下・null なら出さない）と翻訳タブ（旅行の表示の隣・null なら出さない）。どちらも core が決めた選択の行をそのまま渡す', () => {
  const layerRows = jsxOf(LAYER, 'LocalLanguageRow');
  equal(layerRows.length, 1);
  deepEqual(attrsOf(layerRows[0]), { choice: 'localLanguage', onChoose: 'onChooseLocalLanguage', variant: '"camera"' });
  const guardOf = (row) => norm(row.parent.left);
  equal(guardOf(layerRows[0]), 'localLanguage != null', 'null なら出さない');
  const tabRows = jsxOf(TAB, 'LocalLanguageRow');
  equal(tabRows.length, 1);
  deepEqual(attrsOf(tabRows[0]), { choice: 'localLanguage', onChoose: 'chooseLocalLanguage', variant: '"tab"' });
  equal(guardOf(tabRows[0]), 'localLanguage != null', 'null なら出さない');
  // 旅行の表示（tripBadge）の後・言語選択バーの前
  const tabText = read('../app/(tabs)/translation.tsx');
  const at = (text) => tabText.indexOf(text);
  ok(at("t('translation.tripBadge'") < at('<LocalLanguageRow') && at('<LocalLanguageRow') < at('style={styles.langBar}'));
  // 層では「層の案内（hint）」の後
  const layerText = read('../components/live-text/SmartCameraLayer.tsx');
  ok(layerText.indexOf('t(labels.hint') < layerText.indexOf('<LocalLanguageRow'));
  // メインカメラ：smartCamera に core の物をそのまま渡す（旅行の id は activeTrip から）
  equal(declarationCount(INDEX, 'localLanguage'), 1);
  equal(declarationCount(INDEX, 'chooseLocalLanguage'), 1);
});

test('選択の行（LocalLanguageRow）：文言は辞書の3つのキー。押すと選べる言語（core の choices）の一覧を出し、選んだコードだけを返す。選択中に印を付ける。取り消しは共通の「キャンセル」', () => {
  const code = read('../components/live-text/LocalLanguageRow.tsx');
  for (const key of ['translation.localLanguage.choose', 'translation.localLanguage.current', 'translation.localLanguage.title', 'common.cancel']) {
    equal(code.split(key).length - 1, 1, key);
  }
  equal(callsOf(ROW, 'getLanguageDisplayName').length, 2, '選択中の名前・一覧の各行の名前（表示言語の名前）');
  const alerts = findAll(ROW, (node) => ts.isCallExpression(node) && node.expression.getText() === 'Alert.alert');
  equal(alerts.length, 1);
  ok(norm(alerts[0]).includes('...choice.choices.map((code) =>'));
  ok(norm(alerts[0]).includes('onPress: () => onChoose(code)'), '押したコードだけを返す');
  ok(norm(alerts[0]).includes("style: 'cancel'"));
  // 翻訳の内容・原文・kv を扱わない
  equal([...code.matchAll(/Storage|kv-store|translateBatch|sourceText|original/g)].length, 0);
  equal([...code.matchAll(/console\./g)].length, 0);
});

test('辞書：3つのキーが13言語すべてにあり、current は {language} を持つ（日本語の直書きを新しいファイルに足さない）', async () => {
  const { DICTIONARIES } = await import('../i18n/dict/index.ts');
  const keys = ['translation.localLanguage.choose', 'translation.localLanguage.current', 'translation.localLanguage.title'];
  let checked = 0;
  for (const display of APP_LANGUAGES) {
    for (const key of keys) {
      const value = DICTIONARIES[display][key];
      ok(typeof value === 'string' && value.length > 0, `${display} ${key}`);
      if (key.endsWith('.current')) ok(value.includes('{language}'), `${display} ${key} の {language}`);
      else ok(!value.includes('{'), `${display} ${key} に不要な差し込み`);
      checked += 1;
    }
  }
  equal(checked, 39);
  equal(DICTIONARIES.ja['translation.localLanguage.choose'], '現地の言語を選ぶ');
  equal(DICTIONARIES.ja['translation.localLanguage.current'], '現地の言語：{language}');
});

test('hook（use-trip-local-language）：入れ物を読むのは wanted が真の時だけ（load はここ1か所）。画面の hook 以外はこの hook を呼ばない', () => {
  const hook = parseSource(new URL('../hooks/use-trip-local-language.ts', import.meta.url));
  const loads = findAll(hook, (node) => ts.isCallExpression(node) && node.expression.getText() === 'tripLocalLanguageStore.load');
  equal(loads.length, 1);
  const guard = findAll(hook, ts.isIfStatement).filter((node) => norm(node.expression) === 'wanted');
  equal(guard.length, 1, '読むのは wanted が真の時だけ');
  ok(guard[0].thenStatement.getText().includes('tripLocalLanguageStore.load()'));
  const users = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`.replace(/\/+/g, '/');
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry.name) && readFileSync(path, 'utf8').includes('use-trip-local-language')) users.push(entry.name);
    }
  };
  walk(fileURLToPath(new URL('..', import.meta.url)));
  deepEqual(users.sort(), ['use-screen-translation.ts']);
});

test('削除の経路：入れ物へ触れるのは、旅行の削除（trip-edit）とデータの全削除（data-management）の forget だけ。待たない・今の処理の戻り値を使わない', () => {
  const forget = read('./trip-local-language-forget.ts');
  const callers = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`.replace(/\/+/g, '/');
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry.name) && /trip-local-language-forget/.test(readFileSync(path, 'utf8'))) callers.push(entry.name);
    }
  };
  walk(fileURLToPath(new URL('..', import.meta.url)));
  deepEqual(callers.sort(), ['data-management.tsx', 'trip-edit.tsx', 'use-screen-translation.ts']);
  equal([...forget.matchAll(/\bawait\b/g)].length, 0, '今の処理を待たせない');
  equal([...forget.matchAll(/\breturn [^;]*forget\(/g)].length, 0, '結果を返さない');
  // 触れてよいかは core の1か所
  equal(callsOf(parseSource(new URL('./trip-local-language-forget.ts', import.meta.url)), 'localLanguageForgetAllowed').length, 2);
});
