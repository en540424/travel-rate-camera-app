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
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { loadModuleText, readSrc } from '../../tools/test-helpers/screen-harness-w10b.mjs';
import { callsOf, declarationCount, findAll, norm, parseSource, variableInitializer } from './ts-source-helpers.mjs';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);
// 試験の中だけ、feature-flags の値を差し替える（本物のフラグの値は変えない）。`?flags=off|show|dev` 付きで読んだ flag モジュールだけが対象
const FLAG_HOOK = [
  'export async function resolve(specifier, context, nextResolve) {',
  "  const parent = context.parentURL ?? '';",
  "  if (specifier === '@/config/feature-flags' && parent.includes('?flags=')) {",
  "    const mode = new URL(parent).searchParams.get('flags');",
  "    const source = 'export const SHOW_MULTILINGUAL_UI = ' + mode.startsWith('show') + '; export const DEV_MULTILINGUAL_PREVIEW = ' + mode.startsWith('dev') + ';';",
  "    return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };",
  '  }',
  '  return nextResolve(specifier, context);',
  '}',
].join(String.fromCharCode(10));
register('data:text/javascript,' + encodeURIComponent(FLAG_HOOK), import.meta.url);

const lc = await import('./trip-local-language-core.ts');
const core = await import('./translation-plan-core.ts');
const { CURRENCY_CODES, LEGACY_CURRENCY_CODES } = await import('../constants/currencies.ts');
const { APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const SEVEN = [...LEGACY_CURRENCY_CODES];
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = async () => {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** 偽の kv。呼ばれた回数を数える。fail に 'get'/'set' を入れるとその操作が投げる（消す操作は無い：選択は消さない） */
function fakeKv(initial = null, fail = new Set()) {
  const calls = { get: 0, set: 0 };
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

test('読み込み：非常に大きい入れ物は読まずに空へ戻す（文字数の上限）。行数の上限を超える分は、旅行の id が小さい物から捨てる', () => {
  const big = `{"1":"fr","pad":"${'x'.repeat(lc.MAX_STORED_LENGTH)}"}`;
  ok(big.length > lc.MAX_STORED_LENGTH);
  equal(lc.parseLocalLanguageMap(big).size, 0);
  const rows = Array.from({ length: lc.MAX_STORED_TRIPS + 300 }, (_, i) => `"${i + 1}":"fr"`).join(',');
  ok(rows.length < lc.MAX_STORED_LENGTH);
  const parsed = lc.parseLocalLanguageMap(`{${rows}}`);
  equal(parsed.size, lc.MAX_STORED_TRIPS);
  deepEqual([...parsed.keys()].map(Number).sort((a, b) => a - b), Array.from({ length: lc.MAX_STORED_TRIPS }, (_, i) => i + 301), '残るのは id が大きい（新しい）500件');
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
  equal(map.has('1'), false, '一番古い（id が小さい）物から捨てる');
  equal(map.has(String(lc.MAX_STORED_TRIPS + 5)), true);
  // 上限を超えた時は、今選んだ旅行は捨てない。ほかの旅行を id の小さい物から捨てる（id が小さい旅行を選んでも効く）
  let full = new Map();
  for (let i = 1001; i < 1001 + lc.MAX_STORED_TRIPS; i += 1) full = lc.withTripLanguage(full, i, 'fr');
  const withSmall = lc.withTripLanguage(full, 5, 'de');
  equal(withSmall.size, lc.MAX_STORED_TRIPS);
  equal(withSmall.get('5'), 'de', '今選んだ旅行（id が一番小さい）は残る');
  equal(withSmall.has('1001'), false, '代わりに、ほかの旅行の一番小さい id を捨てる');
  equal(withSmall.has('1002'), true);
  equal(lc.chosenLocalLanguage(withSmall, 5, 'EUR'), 'de');
  const withLarge = lc.withTripLanguage(full, 9999, 'de');
  equal(withLarge.get('9999'), 'de');
  equal(withLarge.has('1001'), false, '一番小さい id を捨てる');
  // 同じ旅行を選び直しても上限は増えない
  equal(lc.withTripLanguage(withSmall, 5, 'fr').size, lc.MAX_STORED_TRIPS);
});

test('上限：書く側で500行に収める。書いた500行を読み戻すと同じ500行（今選んだ旅行は捨てない・ほかは id の小さい物から）', () => {
  const ids = Array.from({ length: lc.MAX_STORED_TRIPS + 5 }, (_, i) => i + 1);
  const shuffled = [...ids].sort((a, b) => ((a * 7919) % 1009) - ((b * 7919) % 1009));
  let written = new Map();
  for (const id of shuffled) written = lc.withTripLanguage(written, id, 'fr');
  equal(written.size, lc.MAX_STORED_TRIPS);
  const reread = lc.parseLocalLanguageMap(lc.serializeLocalLanguageMap(written));
  deepEqual([...reread.entries()].sort(), [...written.entries()].sort(), '書いた物と読み戻した物が同じ（行も言語も）');
  // id が小さい旅行を、上限いっぱいの状態で選ぶ：選んだ行は書いた物にも読み戻した物にも残る
  const chosen = lc.withTripLanguage(reread, 2, 'de');
  equal(chosen.size, lc.MAX_STORED_TRIPS);
  const again = lc.parseLocalLanguageMap(lc.serializeLocalLanguageMap(chosen));
  equal(again.get('2'), 'de', '書いて読み戻しても、選んだ行は残る');
  deepEqual([...again.entries()].sort(), [...chosen.entries()].sort());
  // 読み戻す時（上限を超えた入れ物）は、id の小さい物から捨てる
  const rows = ids.map((id) => `"${id}":"fr"`).join(',');
  const big = lc.parseLocalLanguageMap(`{${rows}}`);
  equal(big.size, lc.MAX_STORED_TRIPS);
  equal(big.has('5'), false);
  equal(big.has('6'), true);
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
  deepEqual(lc.localLanguageState({ wanted: false, loaded: false, stalled: false, map, tripId: 3, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: false, loaded: true, stalled: false, map, tripId: 3, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: false, stalled: false, map, tripId: 3, local: 'EUR' }), { chosen: null, pending: true });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, stalled: false, map, tripId: 3, local: 'EUR' }), { chosen: 'fr', pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, stalled: false, map, tripId: 3, local: 'CAD' }), { chosen: 'fr', pending: false }, 'fr は CAD の表にもある');
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, stalled: false, map, tripId: 3, local: 'USD' }), { chosen: null, pending: false }, 'USD は現地の言語が1つ');
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, stalled: false, map: new Map([['3', 'ja']]), tripId: 3, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, stalled: false, map, tripId: 4, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: true, stalled: false, map, tripId: 3, local: null }), { chosen: null, pending: false });
  // 読みが返らない（stalled）：選んだ物（map にある物）だけで進める。待たない（pending でない）
  deepEqual(lc.localLanguageState({ wanted: true, loaded: false, stalled: true, map: new Map(), tripId: 3, local: 'EUR' }), { chosen: null, pending: false });
  deepEqual(lc.localLanguageState({ wanted: true, loaded: false, stalled: true, map, tripId: 3, local: 'EUR' }), { chosen: 'fr', pending: false });
  deepEqual(lc.localLanguageState({ wanted: false, loaded: false, stalled: true, map, tripId: 3, local: 'EUR' }), { chosen: null, pending: false }, '読まない画面は stalled でも未選択');
});

// ─── 4. 入れ物（偽の kv）：保存・読み込み・削除・失敗 ────────────────────────────────────────────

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
  const localLanguage = lc.localLanguageState({ wanted, loaded: snap.loaded, stalled: snap.stalled, map: snap.map, tripId: 11, local });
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
        const localLanguage = lc.localLanguageState({ wanted, loaded: snap.loaded, stalled: snap.stalled, map: snap.map, tripId: 11, local });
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

test('配線：useScreenTranslation は core の関数で選択を決める（分岐を持たない）。kv は入れ物の hook だけが読む', () => {
  const needed = callsOf(HOOK, 'localLanguageNeeded');
  equal(needed.length, 1);
  deepEqual(needed[0].arguments.map(norm), ['{ local, language, decided, tripId, active: LOCAL_LANGUAGE_ACTIVE }']);
  const loaded = callsOf(HOOK, 'useTripLocalLanguages');
  equal(loaded.length, 1);
  deepEqual(loaded[0].arguments.map(norm), ['wanted']);
  const state = callsOf(HOOK, 'localLanguageState');
  equal(state.length, 1);
  deepEqual(state[0].arguments.map(norm), ['{ wanted, loaded: stored.loaded, stalled: stored.stalled, map: stored.map, tripId, local }']);
  equal(callsOf(HOOK, 'localLanguageChoice').length, 1);
  equal(declarationCount(HOOK, 'chooseLocalLanguage'), 1);
  const code = read('../hooks/use-screen-translation.ts')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  equal([...code.matchAll(/\bStorage\b|expo-sqlite|\bkv\b|getItemAsync|setItemAsync/g)].length, 0, '画面の hook は kv に触れない');
  const importsOfHook = findAll(HOOK, ts.isImportDeclaration).map((node) => norm(node.moduleSpecifier));
  ok(importsOfHook.includes("'@/lib/trip-local-language-core'"));
  ok(importsOfHook.includes("'@/hooks/use-trip-local-language'"));
  ok(importsOfHook.includes("'@/lib/trip-local-language-preferences'"));
  ok(importsOfHook.includes("'@/lib/trip-local-language-flag'"));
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

test('選択の行（LocalLanguageRow）：文言は辞書の3つのキー（＋国・地域からの候補の印のキー・2026-12-27 GX-09）。押すと選べる言語（core の choices）の一覧を出し、選んだコードだけを返す。選択中に印を付ける。取り消しは共通の「キャンセル」', () => {
  const code = read('../components/live-text/LocalLanguageRow.tsx');
  for (const key of ['translation.localLanguage.choose', 'translation.localLanguage.current', 'translation.localLanguage.fromRegion', 'translation.localLanguage.title', 'common.cancel']) {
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

// ─── 8. フラグ（フラグを見る場所は1か所）：偽の間は読まない・書かない・出さない ─────────────────────────────

/** フラグの値を差し替えた flag モジュール（`feature-flags` の値だけを、試験の中で差し替える。本物のフラグの値は変えない） */
const flagWith = async (mode) => (await import(`./trip-local-language-flag.ts?flags=${mode}`)).LOCAL_LANGUAGE_ACTIVE;
const FLAG_OFF = await flagWith('off');
const FLAG_SHOW = await flagWith('show');
const FLAG_DEV = await flagWith('dev');

/** 画面の hook の手順を node で回す：読む必要があるか → あれば load → 計画 → 選択の行。kv の操作と、読みの時間切れの予約を数える */
async function runScreen({ active, local, display, tripId, decided = true, language = display, stored = '{"1":"fr","99":"de"}' }) {
  const fake = fakeKv(stored);
  const sched = fakeScheduler();
  const store = lc.createTripLocalLanguageStore(fake.kv, sched.schedule);
  const wanted = lc.localLanguageNeeded({ local, language, decided, tripId, active });
  if (wanted) await store.load();
  const snap = store.getSnapshot();
  const localLanguage = lc.localLanguageState({ wanted, loaded: snap.loaded, stalled: snap.stalled, map: snap.map, tripId, local });
  const screen = core.resolveScreenTranslation({ local, display, decided, language, deviceId: display, fallbackFrom: null, localLanguage });
  const choice = lc.localLanguageChoice(screen.plan, tripId, active);
  return { fake, sched, wanted, localLanguage, screen, choice, store };
}

test('フラグ（LOCAL_LANGUAGE_ACTIVE）：両方のフラグが偽なら偽・どちらかが真なら真。偽の読み込みはフラグの値そのものを見る（本物の値と一致）', async () => {
  equal(FLAG_OFF, false, '両方が偽');
  equal(FLAG_SHOW, true, 'SHOW_MULTILINGUAL_UI だけが真');
  equal(FLAG_DEV, true, 'DEV_MULTILINGUAL_PREVIEW だけが真');
  const real = (await import('./trip-local-language-flag.ts')).LOCAL_LANGUAGE_ACTIVE;
  const flags = await import('../config/feature-flags.ts');
  equal(real, flags.SHOW_MULTILINGUAL_UI || flags.DEV_MULTILINGUAL_PREVIEW, '本物のフラグの値のまま（この試験は値を変えない）');
});

test('両方のフラグが偽：13表示言語 × 33通貨 × 旅行3通り × 端末の状態3通り（訳先が決まった・決まっていない・言語なし）で、読む必要 0・選択の行 0・kv の操作 0・読みの予約 0', async (t) => {
  let screens = 0;
  let wantedCount = 0;
  let rows = 0;
  let ops = 0;
  let timers = 0;
  for (const display of APP_LANGUAGES) {
    for (const local of [null, ...CURRENCY_CODES]) {
      for (const tripId of [null, 1, 99]) {
        for (const device of [{ decided: true }, { decided: false }, { decided: true, language: null }]) {
          const run = await runScreen({ active: FLAG_OFF, local, display, tripId, ...device });
          if (run.wanted) wantedCount += 1;
          if (run.choice != null) rows += 1;
          ops += run.fake.calls.get + run.fake.calls.set;
          timers += run.sched.timers.length;
          deepEqual(run.localLanguage, { chosen: null, pending: false });
          equal(run.fake.state.value, '{"1":"fr","99":"de"}', '入れ物は変わらない');
          screens += 1;
        }
      }
    }
  }
  equal(wantedCount, 0, '読む必要 0');
  equal(rows, 0, '選択の行 0');
  equal(ops, 0, 'kv の get・set 0');
  equal(timers, 0, '読みの予約 0');
  equal(screens, APP_LANGUAGES.length * 34 * 3 * 3);
  t.diagnostic(`フラグが偽の格子：${screens} 画面・読む ${wantedCount}・行 ${rows}・kv の操作 ${ops}・予約 ${timers}`);
});

test('フラグが真でも、表示 ja × 今の7通貨は、読む必要 0・選択の行 0・kv の操作 0・読みの予約 0。ほかの多言語の旅行は読む（対照）', async () => {
  for (const active of [FLAG_SHOW, FLAG_DEV]) {
    equal(active, true);
    for (const local of SEVEN) {
      for (const tripId of [null, 1, 99]) {
        const run = await runScreen({ active, local, display: 'ja', tripId });
        equal(run.wanted, false, local);
        equal(run.choice, null);
        equal(run.fake.calls.get + run.fake.calls.set, 0);
        equal(run.sched.timers.length, 0);
        equal(run.screen.plan.kind, 'legacy');
      }
    }
    // 対照：表示 en × EUR・旅行あり → 読む（読みは1回・予約は1つ）・行が出る
    const run = await runScreen({ active, local: 'EUR', display: 'en', tripId: 1 });
    equal(run.wanted, true);
    equal(run.fake.calls.get, 1);
    equal(run.sched.timers.length, 1);
    notEqual(run.choice, null);
    equal(run.localLanguage.chosen, 'fr');
  }
});

// ─── 9. 入れ物：保存・読み込み・失敗・Web ─────────────────────────────────────────────────────

/** 読みを手で終わらせられる偽の kv（読みが返らない・後から返る・失敗する） */
function manualKv(initial = null) {
  const state = { value: initial, sets: [], gets: 0 };
  let resolveGet;
  let rejectGet;
  const gate = new Promise((resolve, reject) => {
    resolveGet = resolve;
    rejectGet = reject;
  });
  const kv = {
    async get() {
      state.gets += 1;
      return gate;
    },
    async set(value) {
      state.sets.push(value);
      state.value = value;
    },
  };
  return { kv, state, resolveGet: (value) => resolveGet(value), rejectGet: (error) => rejectGet(error) };
}

function fakeScheduler() {
  const timers = [];
  const schedule = (callback, ms) => {
    const timer = { callback, ms, cancelled: false };
    timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  };
  return { schedule, timers, fire: (index = 0) => timers[index].callback() };
}

const stateFor = (store, tripId, local = 'EUR') => {
  const snap = store.getSnapshot();
  return lc.localLanguageState({ wanted: true, loaded: snap.loaded, stalled: snap.stalled, map: snap.map, tripId, local });
};
const screenFor = (store, tripId, local = 'EUR', display = 'en') =>
  core.resolveScreenTranslation({ local, display, decided: true, language: display, deviceId: display, fallbackFrom: null, localLanguage: stateFor(store, tripId, local) });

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
  equal(snap.stalled, false);
  equal(lc.chosenLocalLanguage(snap.map, 7, 'EUR'), 'fr');
  equal(lc.chosenLocalLanguage(snap.map, 8, 'EUR'), null, 'zh-Hant は EUR の表に無い');
  equal(lc.chosenLocalLanguage(snap.map, 8, 'CNY'), null, 'CNY は現地の言語が1つ');
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });
  await store.choose(9, 'de');
  equal(notified, 1);
  await store.choose(9, 'de');
  equal(notified, 1, '同じ選択は通知しない');
  equal(fake.calls.get, 1, '読みは最初の1回だけ');
  // 他の旅行の行を残して書く
  const keep = fakeKv('{"5":"fr","6":"de"}');
  const store2 = lc.createTripLocalLanguageStore(keep.kv);
  await store2.choose(7, 'it');
  deepEqual(JSON.parse(keep.state.value), { 5: 'fr', 6: 'de', 7: 'it' });
});

test('保存：選ぶ操作が続いても、最後の選択が残る（書きは順に1つずつ・古い選択で上書きしない）', async () => {
  const fake = fakeKv('{}');
  const store = lc.createTripLocalLanguageStore(fake.kv);
  await Promise.all([store.choose(1, 'fr'), store.choose(1, 'de'), store.choose(1, 'es'), store.choose(2, 'it')]);
  deepEqual(JSON.parse(fake.state.value), { 1: 'es', 2: 'it' });
});

test('保存の順：遅い保存の最中にもう1つ選んでも、後から終わる古い保存が新しい保存を打ち消さない（書きは1つずつ順に）', async () => {
  const state = { value: null, log: [] };
  let releaseSet;
  const gate = new Promise((resolve) => {
    releaseSet = resolve;
  });
  let first = true;
  const kv = {
    async get() {
      return state.value;
    },
    async set(value) {
      state.log.push('start:' + value);
      if (first) {
        first = false;
        await gate;
      }
      state.value = value;
      state.log.push('end:' + value);
    },
  };
  const store = lc.createTripLocalLanguageStore(kv);
  const one = store.choose(5, 'fr');
  await tick();
  const two = store.choose(5, 'de');
  await tick();
  deepEqual(state.log, ['start:{"5":"fr"}'], '前の保存が終わるまで、次は始まらない');
  releaseSet();
  await Promise.all([one, two]);
  equal(state.value, '{"5":"de"}', '最後の選択が残る');
});

test('kv が投げても、読み・選択は例外を出さない（選択は今の起動の間は効く）。読み・選択の失敗は行を消さない', async () => {
  for (const failing of [['get'], ['set'], ['get', 'set']]) {
    const fake = fakeKv('{"5":"fr"}', new Set(failing));
    const store = lc.createTripLocalLanguageStore(fake.kv);
    await store.choose(7, 'de');
    equal(store.getSnapshot().loaded, true, failing.join());
    equal(store.getSnapshot().stalled, false);
    await store.choose(8, 'es');
    equal(store.getSnapshot().map.get('8'), 'es', failing.join());
    equal(store.getSnapshot().map.get('7'), 'de', failing.join());
  }
  const store = lc.createTripLocalLanguageStore(fakeKv(null, new Set(['get'])).kv);
  const snap = await store.load();
  equal(snap.loaded, true, '読みが失敗した時は空で loaded（無限に待たない）');
  equal(snap.map.size, 0);
  deepEqual(Object.keys(store).sort(), ['choose', 'getSnapshot', 'load', 'remove', 'subscribe'], '消す操作は 1 行の remove だけ（旅行の完全削除）');
});

test('Web（kv なし）：読まず書かず、いつも空で loaded。選んでも例外を出さない（今の起動の間は効く）。読みの予約もしない', async () => {
  const sched = fakeScheduler();
  const store = lc.createTripLocalLanguageStore(null, sched.schedule);
  const snap = await store.load();
  equal(snap.loaded, true);
  equal(snap.map.size, 0);
  await store.choose(1, 'fr');
  equal(store.getSnapshot().map.get('1'), 'fr');
  equal(sched.timers.length, 0);
});

// ─── 10. 入れ物の読みが返らない時（時間切れ）──────────────────────────────────────────────────

test('読みが返らない：時間の前は pending（翻訳しない）・時間が来たら「選択なし」として翻訳する。後から返った読みは採る', async () => {
  const m = manualKv('{"5":"fr","6":"de"}');
  const sched = fakeScheduler();
  const store = lc.createTripLocalLanguageStore(m.kv, sched.schedule);
  const loading = store.load();
  await tick();
  equal(lc.LOCAL_LANGUAGE_READ_STALL_MS, 10_000);
  equal(sched.timers.length, 1, '読みの時間切れの予約は1つ');
  equal(sched.timers[0].ms, lc.LOCAL_LANGUAGE_READ_STALL_MS);
  // 時間の前
  deepEqual(stateFor(store, 5), { chosen: null, pending: true });
  equal(screenFor(store, 5).decided, false, '時間の前は何も出さない・送らない');
  equal(screenFor(store, 5).translate, false);
  // 時間が来た
  sched.fire();
  equal(store.getSnapshot().stalled, true);
  equal(store.getSnapshot().loaded, false);
  deepEqual(stateFor(store, 5), { chosen: null, pending: false });
  const stalled = screenFor(store, 5);
  equal(stalled.decided, true, '時間が来たら翻訳の判断をする');
  equal(stalled.plan.kind, 'general');
  equal(stalled.plan.chosen, null, '選ぶ前と同じ計画');
  deepEqual(stalled.plan, core.resolveScreenTranslation({ local: 'EUR', display: 'en', decided: true, language: 'en', deviceId: 'en', fallbackFrom: null }).plan);
  // 後から読みが返る
  m.resolveGet('{"5":"fr","6":"de"}');
  await loading;
  equal(store.getSnapshot().loaded, true);
  equal(store.getSnapshot().stalled, false);
  deepEqual(stateFor(store, 5), { chosen: 'fr', pending: false }, '後から返った読みを採る');
  deepEqual(stateFor(store, 6), { chosen: 'de', pending: false });
  equal(screenFor(store, 5).plan.chosen, 'fr');
});

test('読みが時間の前に返った時：時間切れの予約を取り消す。取り消しの後に予約が呼ばれても何も変わらない', async () => {
  const m = manualKv(null);
  const sched = fakeScheduler();
  const store = lc.createTripLocalLanguageStore(m.kv, sched.schedule);
  const loading = store.load();
  await tick();
  m.resolveGet('{"5":"fr"}');
  await loading;
  equal(sched.timers[0].cancelled, true, '予約を取り消す');
  const before = store.getSnapshot();
  sched.fire();
  equal(store.getSnapshot(), before, '読みが終わった後の時間切れは何もしない（参照も同じ）');
  equal(store.getSnapshot().stalled, false);
});

test('旅行を切り替えた後に返った古い読み：別の旅行の選択を採らない（旅行ごとに決まる）。読んでいる間に見ていた旅行の行は採る', async () => {
  const m = manualKv('{"5":"fr"}');
  const sched = fakeScheduler();
  const store = lc.createTripLocalLanguageStore(m.kv, sched.schedule);
  const loading = store.load();
  await tick();
  sched.fire();
  // 旅行 A（5）から旅行 B（6）へ切り替え：どちらも選択なしで進む
  deepEqual(stateFor(store, 5), { chosen: null, pending: false });
  deepEqual(stateFor(store, 6), { chosen: null, pending: false });
  m.resolveGet('{"5":"fr"}');
  await loading;
  deepEqual(stateFor(store, 6), { chosen: null, pending: false }, '旅行 B に、旅行 A の選択が移らない');
  deepEqual(stateFor(store, 5), { chosen: 'fr', pending: false }, '旅行 A の行は採る');
  // 通貨が違う旅行（CNY）は現地の言語が1つ：選択を使わない
  deepEqual(stateFor(store, 5, 'CNY'), { chosen: null, pending: false });
});

test('読みが返らない間に選ぶ：選択がすぐ画面に反映され、読みが返っても消えない。書き込みは読みの終わりを待ち、読めた他の旅行の行に重ねて書く', async () => {
  for (const stallFirst of [false, true]) {
    const m = manualKv('{"5":"fr","6":"de"}');
    const sched = fakeScheduler();
    const store = lc.createTripLocalLanguageStore(m.kv, sched.schedule);
    const loading = store.load();
    await tick();
    if (stallFirst) sched.fire();
    const choosing = store.choose(7, 'it');
    await tick();
    if (stallFirst) {
      deepEqual(stateFor(store, 7), { chosen: 'it', pending: false }, 'すぐ反映される');
      equal(screenFor(store, 7).plan.chosen, 'it');
    } else {
      // 時間の前は行が出ていない（pending）ので、利用者は選べない。それでも入れ物の中の選択は消えない
      deepEqual(stateFor(store, 7), { chosen: null, pending: true });
    }
    equal(m.state.sets.length, 0, '読みの終わりまで書かない（他の旅行の行を消さない）');
    m.resolveGet('{"5":"fr","6":"de"}');
    await loading;
    await choosing;
    deepEqual(stateFor(store, 7), { chosen: 'it', pending: false }, '読みが返っても選択は消えない');
    deepEqual(stateFor(store, 5), { chosen: 'fr', pending: false });
    equal(m.state.sets.length, 1);
    deepEqual(JSON.parse(m.state.value), { 5: 'fr', 6: 'de', 7: 'it' }, '読めた物に重ねて書く');
  }
});

test('読みが返らない間に、同じ旅行を続けて選ぶ：最後の選択が残る。読みが失敗しても選択は消えず、読めなかった分は空として書く', async () => {
  const m = manualKv('{"5":"fr"}');
  const sched = fakeScheduler();
  const store = lc.createTripLocalLanguageStore(m.kv, sched.schedule);
  const loading = store.load();
  await tick();
  sched.fire();
  const a = store.choose(7, 'it');
  const b = store.choose(7, 'de');
  deepEqual(stateFor(store, 7), { chosen: 'de', pending: false });
  m.resolveGet('{"5":"fr"}');
  await Promise.all([loading, a, b]);
  deepEqual(stateFor(store, 7), { chosen: 'de', pending: false });
  for (const written of m.state.sets) deepEqual(JSON.parse(written), { 5: 'fr', 7: 'de' }, '書くのは、そのとき一番新しい入れ物');
  // 読みが失敗する場合（書き直しの読みも失敗：選択は画面に効くが、kv へは書かない）
  const bad = manualKv('{"5":"fr"}');
  const sched2 = fakeScheduler();
  const store2 = lc.createTripLocalLanguageStore(bad.kv, sched2.schedule);
  const loading2 = store2.load();
  await tick();
  sched2.fire();
  const chosen = store2.choose(7, 'it');
  bad.rejectGet(new Error('read failed'));
  await Promise.all([loading2, chosen]);
  equal(store2.getSnapshot().loaded, true);
  equal(store2.getSnapshot().stalled, false);
  deepEqual(stateFor(store2, 7), { chosen: 'it', pending: false }, '読みが失敗しても選んだ物は残る');
  equal(bad.state.sets.length, 0, '書き直しの読みも失敗した：kv へ書かない（ほかの旅行の行を消さない）');
  equal(bad.state.value, '{"5":"fr"}');
});

/** 読みの結果を順に決める偽の kv：'fail'＝投げる・文字列/null＝その値・'hang'＝返らない（手で終わらせる）。set は記録 */
function scriptedKv(script, initial = null) {
  const state = { value: initial, sets: [], gets: 0, hangs: [] };
  const kv = {
    async get() {
      const step = script[Math.min(state.gets, script.length - 1)];
      state.gets += 1;
      if (step === 'fail') throw new Error('get failed');
      if (step === 'hang') return new Promise((resolve, reject) => state.hangs.push({ resolve, reject }));
      return step;
    },
    async set(value) {
      state.sets.push(value);
      state.value = value;
    },
  };
  return { kv, state };
}
const SAVED = '{"1":"fr","2":"de","3":"nl"}';

test('読みの失敗 → 選ぶ → 書き直しの読みが成功：ほかの旅行の行が残り、選んだ行が入る（画面も読めた物を採る）', async () => {
  const s = scriptedKv(['fail', SAVED], SAVED);
  const store = lc.createTripLocalLanguageStore(s.kv, fakeScheduler().schedule);
  await store.load();
  equal(store.getSnapshot().loaded, true);
  equal(store.getSnapshot().map.size, 0, '最初の読みは失敗：空');
  await store.choose(1, 'de');
  equal(s.state.gets, 2, '書く前にもう一度読む');
  equal(s.state.sets.length, 1);
  deepEqual(JSON.parse(s.state.value), { 1: 'de', 2: 'de', 3: 'nl' }, 'ほかの旅行の行が残る（{"1":"de"} だけにならない）');
  deepEqual(stateFor(store, 2), { chosen: 'de', pending: false }, '読めた他の旅行の選択を画面も採る');
  deepEqual(stateFor(store, 1), { chosen: 'de', pending: false });
  // 読めた後は、いつもの書き方（もう読み直さない）
  await store.choose(3, 'fr');
  equal(s.state.gets, 2);
  deepEqual(JSON.parse(s.state.value), { 1: 'de', 2: 'de', 3: 'fr' });
});

test('読みの失敗 → 選ぶ → 書き直しの読みも失敗：kv への set は 0 回・選択は画面に効く。次の選択でまた読み直し、読めたらたまった選択をまとめて書く', async () => {
  const s = scriptedKv(['fail', 'fail', SAVED], SAVED);
  const store = lc.createTripLocalLanguageStore(s.kv, fakeScheduler().schedule);
  await store.load();
  await store.choose(1, 'de');
  equal(s.state.sets.length, 0, 'set は 0 回');
  equal(s.state.value, SAVED, 'kv は変わらない');
  deepEqual(stateFor(store, 1), { chosen: 'de', pending: false }, '選択は画面に効く');
  // 次の選択の時に読み直す：読めたので、たまった選択（旅行 1 と 4）を読めた物に重ねて書く
  await store.choose(4, 'es');
  equal(s.state.gets, 3);
  equal(s.state.sets.length, 1);
  deepEqual(JSON.parse(s.state.value), { 1: 'de', 2: 'de', 3: 'nl', 4: 'es' });
});

test('読みの失敗 → 続けて2回選ぶ：最後の選択が残る（同じ旅行・別の旅行）', async () => {
  const s = scriptedKv(['fail', SAVED], SAVED);
  const store = lc.createTripLocalLanguageStore(s.kv, fakeScheduler().schedule);
  await store.load();
  await Promise.all([store.choose(1, 'es'), store.choose(1, 'it'), store.choose(2, 'pt')]);
  deepEqual(JSON.parse(s.state.value), { 1: 'it', 2: 'pt', 3: 'nl' });
  deepEqual(stateFor(store, 1), { chosen: 'it', pending: false });
  for (const written of s.state.sets) ok(JSON.parse(written)['3'] === 'nl', 'どの書き込みも、ほかの旅行の行を残す');
});

test('書き直しの読みが遅い・返らない時：選択の反映（画面）は待たされない。読みが返るまで書かない。返ったらまとめて書く', async () => {
  const s = scriptedKv(['fail', 'hang'], SAVED);
  const store = lc.createTripLocalLanguageStore(s.kv, fakeScheduler().schedule);
  await store.load();
  const choosing = store.choose(1, 'de');
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });
  await tick();
  deepEqual(stateFor(store, 1), { chosen: 'de', pending: false }, '書き直しの読みを待たずに反映済み');
  equal(s.state.sets.length, 0);
  equal(s.state.gets, 2);
  const second = store.choose(2, 'es');
  deepEqual(stateFor(store, 2), { chosen: 'es', pending: false }, '2回目の選択も待たされない');
  s.state.hangs[0].resolve(SAVED);
  await Promise.all([choosing, second]);
  deepEqual(JSON.parse(s.state.value), { 1: 'de', 2: 'es', 3: 'nl' });
  ok(notified >= 1);
});

test('保存が失敗しても、例外は外へ出ず、次の選択は書かれる（1回目の set の失敗が、鎖を壊さない）', async () => {
  const state = { sets: [], value: null, failFirst: true };
  const kv = {
    async get() {
      return null;
    },
    async set(value) {
      state.sets.push(value);
      if (state.failFirst) {
        state.failFirst = false;
        throw new Error('set failed');
      }
      state.value = value;
    },
  };
  const store = lc.createTripLocalLanguageStore(kv, fakeScheduler().schedule);
  await store.choose(1, 'fr');
  equal(state.value, null, '1回目は失敗');
  await store.choose(2, 'de');
  deepEqual(JSON.parse(state.value), { 1: 'fr', 2: 'de' }, '次の選択は書かれる（1回目の分も一緒に）');
});

test('選んだ時にまだ読み始めていなければ読み始める（読みは1回だけ・予約は1つ）', async () => {
  const m = manualKv(null);
  const sched = fakeScheduler();
  const store = lc.createTripLocalLanguageStore(m.kv, sched.schedule);
  const a = store.choose(7, 'it');
  const b = store.choose(8, 'de');
  await tick();
  equal(m.state.gets, 1);
  equal(sched.timers.length, 1);
  m.resolveGet(null);
  await Promise.all([a, b]);
  deepEqual(JSON.parse(m.state.value), { 7: 'it', 8: 'de' });
});

// ─── 11. 配線（構文木）：フラグを見る所・削除の経路に触れない ───────────────────────────────────

const FLAG_FILE = parseSource(new URL('./trip-local-language-flag.ts', import.meta.url));

test('配線：フラグを見る所は1か所（trip-local-language-flag.ts）。LOCAL_LANGUAGE_ACTIVE の定義の式は SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW だけ', () => {
  equal(declarationCount(FLAG_FILE, 'LOCAL_LANGUAGE_ACTIVE'), 1);
  equal(norm(variableInitializer(FLAG_FILE, 'LOCAL_LANGUAGE_ACTIVE')), 'SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW');
  const imports = findAll(FLAG_FILE, ts.isImportDeclaration);
  equal(imports.length, 1);
  equal(norm(imports[0].moduleSpecifier), "'@/config/feature-flags'");
  deepEqual(imports[0].importClause.namedBindings.elements.map((element) => element.name.text).sort(), ['DEV_MULTILINGUAL_PREVIEW', 'SHOW_MULTILINGUAL_UI']);
  // 画面の hook がこの定義を使う唯一の所。ほかのファイルは LOCAL_LANGUAGE_ACTIVE を持たない・フラグを直接見て選択を決めない
  const users = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`.replace(/\/+/g, '/');
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry.name) && readFileSync(path, 'utf8').includes('LOCAL_LANGUAGE_ACTIVE')) users.push(entry.name);
    }
  };
  walk(fileURLToPath(new URL('..', import.meta.url)));
  deepEqual(users.sort(), ['trip-local-language-flag.ts', 'use-screen-translation.ts']);
});

test('配線：画面の hook は、選択を読むか・行を出すかをフラグ（LOCAL_LANGUAGE_ACTIVE という名前の識別子）で決める。リテラルの true・false を渡さない', () => {
  const importsOfHook = findAll(HOOK, ts.isImportDeclaration).map((node) => norm(node));
  ok(importsOfHook.some((text) => text.includes('LOCAL_LANGUAGE_ACTIVE') && text.includes("'@/lib/trip-local-language-flag'")));
  const choice = callsOf(HOOK, 'localLanguageChoice');
  equal(choice.length, 1);
  equal(choice[0].arguments.length, 3);
  ok(ts.isIdentifier(choice[0].arguments[2]), '第3引数は識別子');
  equal(choice[0].arguments[2].text, 'LOCAL_LANGUAGE_ACTIVE');
  const needed = callsOf(HOOK, 'localLanguageNeeded');
  equal(needed.length, 1);
  const active = needed[0].arguments[0].properties.find((property) => property.name.getText() === 'active');
  ok(ts.isPropertyAssignment(active));
  ok(ts.isIdentifier(active.initializer));
  equal(active.initializer.text, 'LOCAL_LANGUAGE_ACTIVE');
  // 真偽のリテラルを、選択の判断へ渡さない
  const literals = findAll(HOOK, (node) => node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword);
  equal(literals.length, 0);
});

test('旅行のアーカイブ・記録の全削除は、選択（translation_local_language_v1）に触れない。1 行を消すのは旅行の完全削除（lib/hard-delete）だけ・キーごと消すのは壊れた入れ物の完全削除だけ', () => {
  for (const rel of ['../app/trip-edit.tsx', '../app/data-management.tsx']) {
    const code = read(rel);
    equal(/trip-local-language|tripLocalLanguage|forget|LocalLanguage|translation_local_language/.test(code), false, rel);
  }
  equal(existsSync(new URL('./trip-local-language-forget.ts', import.meta.url)), false, '削除用のファイルは無い');
  const core = read('./trip-local-language-core.ts');
  equal(/withoutTrip|localLanguageForgetAllowed|localLanguageFeatureActive|removeItem/.test(core), false);
  for (const rel of ['../hooks/use-trips.ts', '../hooks/use-trips.native.ts']) equal(/LocalLanguage/.test(read(rel)), false, rel);
  const prefs = read('./trip-local-language-preferences.ts');
  equal(prefs.split('removeItemAsync').length - 1, 1, 'キーごと消す口は remove の 1 つだけ');
  equal(core.split('kv.remove()').length - 1, 1, '使うのは、壊れた入れ物の完全削除の 1 か所だけ');
});

test('配線：読みの時間切れの予約は入れ物（core）の1か所。画面の hook・入れ物の hook は時計を持たない', () => {
  const core = read('./trip-local-language-core.ts');
  equal(core.split('LOCAL_LANGUAGE_READ_STALL_MS').length - 1 >= 3, true);
  equal([...core.matchAll(/10_000|10000/g)].length, 1, '定数は1か所');
  equal([...core.matchAll(/\bsetTimeout\(/g)].length, 1, '既定の予約は setTimeout の1か所');
  for (const rel of ['../hooks/use-trip-local-language.ts', '../hooks/use-screen-translation.ts']) {
    equal(/setTimeout|setInterval|Date\.now|performance\.now/.test(read(rel)), false, rel);
  }
});

// ─── 12. 本番の時間切れの配線（既定の予約・preferences の呼び方）─────────────────────────────────

test('既定の予約：第2引数なしで作った store は、setTimeout で10秒の時間切れを予約し、時間切れで stalled になる。読みが終われば clearTimeout で取り消す', async () => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const timers = [];
  const cleared = [];
  globalThis.setTimeout = (callback, ms) => {
    timers.push({ callback, ms });
    return timers.length;
  };
  globalThis.clearTimeout = (id) => {
    cleared.push(id);
  };
  try {
    const stalledKv = manualKv(null);
    const store = lc.createTripLocalLanguageStore(stalledKv.kv);
    const loading = store.load();
    await tick();
    const mine = timers.filter((timer) => timer.ms === 10_000);
    equal(mine.length, 1, '10秒の予約は1つ');
    equal(mine[0].ms, lc.LOCAL_LANGUAGE_READ_STALL_MS);
    equal(store.getSnapshot().stalled, false);
    mine[0].callback();
    equal(store.getSnapshot().stalled, true, '予約が呼ばれると stalled');
    stalledKv.resolveGet(null);
    await loading;
    ok(cleared.includes(timers.indexOf(mine[0]) + 1), '読みが終われば予約を取り消す');
    equal(store.getSnapshot().stalled, false);
    // 時間の前に読めた store：予約は取り消され、呼ばれても何も起きない
    const quick = manualKv(null);
    const store2 = lc.createTripLocalLanguageStore(quick.kv);
    const loading2 = store2.load();
    await tick();
    quick.resolveGet('{"5":"fr"}');
    await loading2;
    const before = store2.getSnapshot();
    const second = timers.filter((timer) => timer.ms === 10_000)[1];
    ok(second != null);
    second.callback();
    equal(store2.getSnapshot(), before);
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});

test('配線：本番の store（preferences・Web）は予約の引数を渡さず、既定の予約（setTimeout）を使う。引数は kv だけ', () => {
  const prefs = parseSource(new URL('./trip-local-language-preferences.ts', import.meta.url));
  const calls = callsOf(prefs, 'createTripLocalLanguageStore');
  equal(calls.length, 1);
  deepEqual(calls[0].arguments.map(norm), ['kv']);
  const web = parseSource(new URL('./trip-local-language-preferences.web.ts', import.meta.url));
  const webCalls = callsOf(web, 'createTripLocalLanguageStore');
  equal(webCalls.length, 1);
  deepEqual(webCalls[0].arguments.map(norm), ['null']);
  // 既定の引数は core の1か所：setTimeout の予約を返す
  const core = parseSource(new URL('./trip-local-language-core.ts', import.meta.url));
  const fn = findAll(core, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'createTripLocalLanguageStore')[0];
  equal(norm(fn.parameters[1]), 'schedule: StallScheduler = timeoutScheduler');
  equal(norm(variableInitializer(core, 'timeoutScheduler')).includes('setTimeout(callback, ms)'), true);
  equal(norm(variableInitializer(core, 'timeoutScheduler')).includes('clearTimeout(id)'), true);
});

// ─── 9. 壊れた入れ物・壊れた行（2026-12-26・`c48901ac` の検品の残り）──────────────────────────

/** キーごと消せる偽の kv。`fail` に入れた口は投げる */
function box(initial) {
  const b = { value: initial, removed: 0, sets: 0, fail: new Set() };
  const must = (name) => { if (b.fail.has(name)) throw new Error(name); };
  b.kv = {
    get: async () => { must('get'); return b.value; },
    set: async (next) => { must('set'); b.sets += 1; b.value = next; },
    remove: async () => { must('remove'); b.removed += 1; b.value = null; },
  };
  return b;
}
const BROKEN = ['{"1":"de","2":"fr"', '[1]', 'null', '1', '"x"', `{"2":"fr","9":"${'x'.repeat(lc.MAX_STORED_LENGTH)}"}`];
const made = (b) => lc.createTripLocalLanguageStore(b.kv, fakeScheduler().schedule);

test('壊れた入れ物：選ばない限り触らず、選んで保存したら作り直す。写しは broken', async () => {
  for (const broken of BROKEN) {
    const b = box(broken);
    const store = made(b);
    await store.load();
    deepEqual([store.getSnapshot().problem, b.value], ['broken', broken], broken.slice(0, 20));
    equal(await store.choose(3, 'fr'), true);
    deepEqual(JSON.parse(b.value), { 3: 'fr' });
    equal(store.getSnapshot().problem, null);
  }
});

test('読み取りそのものの失敗：上書きせず、choose は false・写しは read。読めるようになったら同じ言語の選び直しで保存する', async () => {
  const b = box('{"2":"de"}');
  b.fail.add('get');
  const store = made(b);
  await store.load();
  equal(store.getSnapshot().problem, 'read');
  equal(await store.choose(1, 'fr'), false);
  deepEqual([b.sets, store.getSnapshot().problem], [0, 'read']);
  b.fail.clear();
  equal(await store.choose(1, 'fr'), true);
  deepEqual(JSON.parse(b.value), { 1: 'fr', 2: 'de' });
});

test('書けなかった選択は、同じ言語の選び直しで書き直す。書けている選び直しは書かない', async () => {
  const b = box(null);
  const store = made(b);
  await store.load();
  b.fail.add('set');
  equal(await store.choose(1, 'fr'), false);
  b.fail.clear();
  equal(await store.choose(1, 'fr'), true);
  deepEqual(JSON.parse(b.value), { 1: 'fr' });
  equal(await store.choose(1, 'fr'), true);
  equal(b.sets, 1);
});

test('壊れた状態で旅行 2 を選ぶ → 旅行 1 を完全削除 → 起動し直しても旅行 2 の選択が残る', async () => {
  const b = box('{broken');
  const store = made(b);
  await store.load();
  await store.choose(2, 'de');
  equal(await store.remove(1), true);
  const next = made(b);
  await next.load();
  equal(next.getSnapshot().map.get('2'), 'de');
});

test('良い読みの後に壊れた時の完全削除：良い写しから書き戻し、ほかの旅行の分を失わない。書けない時は失敗', async () => {
  const b = box('{"1":"fr","2":"de"}');
  const store = made(b);
  await store.load();
  b.value = '{broken';
  b.fail.add('set');
  equal(await store.remove(1), false);
  deepEqual([b.value, b.removed], ['{broken', 0]);
  b.fail.clear();
  equal(await store.remove(1), true);
  deepEqual([JSON.parse(b.value), b.removed], [{ 2: 'de' }, 0]);
});

test('完全削除した旅行の選択は、後から選んでも戻らない（壊れた入れ物・普通の入れ物）', async () => {
  for (const initial of ['{broken', '{"1":"fr","2":"de"}']) {
    const b = box(initial);
    const store = made(b);
    const removing = store.remove(1);
    const choosing = store.choose(1, 'it');
    equal(await removing, true, initial);
    await choosing;
    await store.choose(1, 'es');
    await store.choose(3, 'pt');
    equal(JSON.parse(b.value)['1'], undefined, b.value);
    equal(store.getSnapshot().map.has('1'), false);
  }
});

test('形の違う行の旅行の完全削除：JSON のままのキーで見る', async () => {
  for (const row of ['7', '["fr"]', 'null', '""', '"french_long"']) {
    const b = box(`{"1":${row},"2":"de"}`);
    equal(await made(b).remove(1), true, row);
    deepEqual(JSON.parse(b.value), { 2: 'de' }, row);
    const stuck = box(`{"1":${row}}`);
    stuck.kv.set = async () => {};
    equal(await made(stuck).remove(1), false, `効かない書き込み ${row}`);
  }
});

test('形の違う行は、別の旅行の選択・削除で消えない。その旅行を選べば置き換わる', async () => {
  const b = box('{"1":7,"2":"de","3":["fr"]}');
  const store = made(b);
  await store.load();
  await store.choose(2, 'it');
  equal(await store.remove(2), true);
  deepEqual(JSON.parse(b.value), { 1: 7, 3: ['fr'] });
  await store.choose(1, 'pt');
  deepEqual(JSON.parse(b.value), { 1: 'pt', 3: ['fr'] });
});

test('形の違う行を残すと上限の長さを超える時は、形の違う行を捨てる（入れ物ごと壊さない）', async () => {
  const b = box(`{"9":"${'x'.repeat(lc.MAX_STORED_LENGTH - 10)}"}`);
  equal(await made(b).choose(1, 'fr'), true);
  deepEqual(JSON.parse(b.value), { 1: 'fr' });
});

test('壊れた入れ物の完全削除：消す口が効いたのに投げても成功', async () => {
  const b = box('{broken');
  b.kv.remove = async () => { b.value = null; throw new Error('after'); };
  equal(await made(b).remove(1), true);
});

test('配線：端末の置き場の読む・書く・消すは、どれも決まったキー。ほかのキーは残る', async () => {
  const data = new Map([['other', '1']]);
  const keys = new Set();
  const Storage = {
    getItemAsync: async (key) => { keys.add(key); return data.get(key) ?? null; },
    setItemAsync: async (key, value) => { keys.add(key); data.set(key, value); },
    removeItemAsync: async (key) => { keys.add(key); return data.delete(key); },
  };
  const { tripLocalLanguageStore } = loadModuleText(readSrc('lib/trip-local-language-preferences.ts'), 'trip-local-language-preferences.ts',
    { 'expo-sqlite/kv-store': { Storage }, '@/lib/trip-local-language-core': lc }, {});
  equal(await tripLocalLanguageStore.choose(5, 'fr'), true);
  deepEqual(JSON.parse(data.get('translation_local_language_v1')), { 5: 'fr' });
  data.set('translation_local_language_v1', '{broken');
  equal(await tripLocalLanguageStore.remove(5), true);
  // 良い写しは消した旅行だけなので、キーごと消える
  deepEqual([[...data.keys()], [...keys]], [['other'], ['translation_local_language_v1']]);
});

test('写し：形の違う行の旅行は「まだ入れていない」と分かれる。選んで置き換えるか、完全削除で外れる', async () => {
  const b = box('{"1":7,"2":"de","3":["fr"]}');
  const store = made(b);
  await store.load();
  deepEqual([...store.getSnapshot().brokenTrips], ['1', '3']);
  await store.choose(1, 'fr');
  deepEqual([...store.getSnapshot().brokenTrips], ['3']);
  await store.remove(3);
  deepEqual([...store.getSnapshot().brokenTrips], []);
});

test('書き込みが効いたのに投げる時は、保存できた扱い', async () => {
  const b = box(null);
  b.kv.set = async (next) => { b.value = next; throw new Error('after'); };
  equal(await made(b).choose(1, 'fr'), true);
});

test('保存できなかった時だけ知らせる。画面の hook は choose の結果をその知らせへつなぐ', async () => {
  const alerts = [];
  const hook = loadModuleText(readSrc('hooks/use-trip-local-language.ts'), 'use-trip-local-language.ts', {
    react: {}, 'react-native': { Alert: { alert: (title) => alerts.push(title) } }, '@/i18n': { getT: () => (key) => key },
    '@/lib/trip-local-language-preferences': {}, '@/lib/trip-local-language-core': lc,
  }, {});
  hook.alertUnsavedLocalLanguage(Promise.resolve(true));
  await tick();
  deepEqual(alerts, []);
  hook.alertUnsavedLocalLanguage(Promise.resolve(false));
  await tick();
  deepEqual(alerts, ['trip.alert.saveFailed.title']);
  ok(read('../hooks/use-screen-translation.ts').includes('alertUnsavedLocalLanguage(tripLocalLanguageStore.choose(tripId, code))'));
});

test('完全削除の書き込みが失敗した後は、同じ言語の選び直しで書き直す。消した旅行は戻らない', async () => {
  for (const failing of ['set', 'get']) {
    const b = box('{"1":"fr","2":"de"}');
    const store = made(b);
    await store.load();
    b.value = '{broken';
    b.fail.add(failing);
    equal(await store.remove(1), false, failing);
    b.fail.clear();
    equal(await store.choose(2, 'de'), true);
    deepEqual(JSON.parse(b.value), { 2: 'de' }, failing);
  }
});

test('完全削除の最中の選び直しは、その削除が失敗したら、保存できたと答えない。次の選び直しで書き直す', async () => {
  const b = box('{"1":"fr","2":"de"}');
  const store = made(b);
  await store.load();
  b.value = '{broken';
  b.fail.add('set');
  const [removed, chosen] = await Promise.all([store.remove(1), store.choose(2, 'de')]);
  deepEqual([removed, chosen], [false, false]);
  b.fail.clear();
  equal(await store.choose(2, 'de'), true);
  deepEqual(JSON.parse(b.value), { 2: 'de' });
});

test('保存が失敗した後は、行の無い旅行の完全削除が済んでも、同じ言語の選び直しで書き直す', async () => {
  const b = box(null);
  const store = made(b);
  await store.load();
  b.fail.add('set');
  equal(await store.choose(2, 'de'), false);
  b.fail.clear();
  equal(await store.remove(1), true);
  equal(await store.choose(2, 'de'), true);
  deepEqual(JSON.parse(b.value), { 2: 'de' });
});

test('続けて選んだ時は、最後の選択の結果だけを知らせる', async () => {
  const alerts = [];
  const hook = loadModuleText(readSrc('hooks/use-trip-local-language.ts'), 'use-trip-local-language.ts', {
    react: {}, 'react-native': { Alert: { alert: (title) => alerts.push(title) } }, '@/i18n': { getT: () => (key) => key },
    '@/lib/trip-local-language-preferences': {}, '@/lib/trip-local-language-core': lc,
  }, {});
  const run = async (results, codes) => {
    alerts.length = 0;
    const b = box(null);
    const store = made(b);
    await store.load();
    let n = 0;
    b.kv.set = async (next) => { if (!results[n++]) throw new Error('set'); b.value = next; };
    for (const code of codes) hook.alertUnsavedLocalLanguage(store.choose(1, code));
    await tick();
    return alerts.length;
  };
  equal(await run([false, false, false], ['fr', 'de', 'it']), 1, '全部失敗でも 1 つ');
  equal(await run([false, true], ['fr', 'de']), 0, '最後が保存できた');
  alerts.length = 0;
  hook.alertUnsavedLocalLanguage(Promise.resolve(true));
  hook.alertUnsavedLocalLanguage(Promise.resolve(false));
  await tick();
  equal(alerts.length, 1, '最後が失敗');
  equal(await run([false], ['fr', 'fr']), 1, '書いている最中の同じ言語の選び直しは、その書き込みの結果');
  equal(await run([true], ['fr', 'fr']), 0);
});

test('読みが例外の間に完全削除が失敗した旅行の、形の違う行は、復旧の後の別の旅行の選択で書き戻さない', async () => {
  const b = box('{"1":7,"3":"de"}');
  b.fail.add('get');
  const store = made(b);
  await store.load();
  equal(await store.remove(1), false);
  b.fail.clear();
  equal(await store.choose(2, 'fr'), true);
  deepEqual(JSON.parse(b.value), { 2: 'fr', 3: 'de' });
});

test('壊れた入れ物で、選択と完全削除を待たずに続けても、消した旅行の値は一度も書かない', async () => {
  const b = box('{broken');
  const written = [];
  b.kv.set = async (next) => { written.push(next); b.value = next; };
  const store = made(b);
  await Promise.all([store.choose(1, 'fr'), store.remove(1)]);
  for (const value of written) equal(JSON.parse(value)['1'], undefined, value);
});

test('壊れた時の完全削除：ほかの旅行が形の違う行だけでも、キーごと消さずに残す', async () => {
  const b = box('{"1":"fr","2":7}');
  const store = made(b);
  await store.load();
  b.value = '{broken';
  equal(await store.remove(1), true);
  deepEqual([JSON.parse(b.value), b.removed], [{ 2: 7 }, 0]);
});
