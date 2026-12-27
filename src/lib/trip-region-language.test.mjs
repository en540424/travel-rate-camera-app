/**
 * 行く国・地域 → 現地の言語の候補（GX-09・H-X22）。決める順は ①利用者の選択 ②国・地域から 1 つに決まる候補 ③通貨の推定（今の動き）。
 * 候補は保存せず、毎回計算する。画面の hook は実物を、偽の kv と偽の React で動かす。
 *
 * 実行: node --test src/lib/trip-region-language.test.mjs
 */
import { deepStrictEqual as deepEqual, strictEqual as equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { loadModuleText, makeRuntime, readSrc } from '../../tools/test-helpers/screen-harness-w10b.mjs';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);

const L = await import('./trip-region-language-core.ts');
const lc = await import('./trip-local-language-core.ts');
const plan = await import('./translation-plan-core.ts');
const R = await import('./trip-regions-core.ts');
const { CURRENCY_CODES } = await import('../constants/currencies.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('../i18n/i18n-core.ts');

test('表は公用語が 1 つと確かめた国だけ。スイス・ベルギー・カナダ・シンガポール・ルクセンブルクほかは無い', () => {
  deepEqual({ ...L.REGION_LOCAL_LANGUAGE }, { AT: 'de', DE: 'de', ES: 'es', FR: 'fr', IT: 'it', NL: 'nl', PT: 'pt' });
  for (const code of ['CH', 'BE', 'CA', 'SG', 'LU', 'IE', 'FI', 'CY', 'MT', 'HK', 'IN', 'MY', 'PH', 'ZA', 'AE']) equal(L.REGION_LOCAL_LANGUAGE[code], undefined, code);
  for (const code of Object.keys(L.REGION_LOCAL_LANGUAGE)) ok(R.isRegionCode(code), code);
});

test('候補：全部の国が同じ 1 つの言語で、その通貨の表にある時だけ', () => {
  const of = (codes, local = 'EUR') => L.regionLanguageCandidate(codes, local);
  equal(of(['FR']), 'fr');
  equal(of(['ES']), 'es');
  equal(of(['DE', 'AT']), 'de');
  for (const codes of [[], ['FR', 'DE'], ['FR', 'BE'], ['BE'], ['CH'], ['FR', 'JP'], ['US']]) equal(of(codes), null, codes.join());
  equal(of(['DE'], 'CHF'), 'de');
  equal(of(['ES'], 'CHF'), null, '通貨の表に無い言語は候補にしない');
  equal(of(['DE'], 'USD'), null);
  for (const local of CURRENCY_CODES) {
    for (const code of Object.keys(L.REGION_LOCAL_LANGUAGE)) {
      const got = of([code], local);
      ok(got === null || plan.CURRENCY_LOCAL_LANGUAGES[local].includes(got), `${local} ${code}`);
    }
  }
});

const NONE = { chosen: null, pending: false };
const merge = (picked, over) => L.withRegionLanguage(picked, { active: true, pending: false, codes: ['ES'], local: 'EUR', ...over });

test('順：利用者の選択 > 国・地域 > 通貨の推定。読み込み中は待つ（選択が在れば待たない）。門が閉じていれば何も変えない', () => {
  deepEqual(merge(NONE, {}), { chosen: 'es', pending: false, fromRegions: true });
  deepEqual(merge({ chosen: 'it', pending: false }, {}), { chosen: 'it', pending: false });
  deepEqual(merge({ chosen: 'it', pending: false }, { pending: true }), { chosen: 'it', pending: false });
  deepEqual(merge(NONE, { pending: true, codes: [] }), { chosen: null, pending: true });
  deepEqual(merge({ chosen: null, pending: true }, {}), { chosen: null, pending: true });
  deepEqual(merge(NONE, { codes: ['FR', 'DE'] }), NONE);
  deepEqual(merge(NONE, { local: null }), NONE);
  for (const picked of [NONE, { chosen: null, pending: true }, { chosen: 'fr', pending: false }]) equal(merge(picked, { active: false, pending: true }), picked);
});

test('国を読むのは、現地の言語の選択を使う旅行（wanted）で、国の門が開いている時だけ', () => {
  for (const [wanted, active, want] of [[false, false, false], [false, true, false], [true, false, false], [true, true, true]]) {
    equal(L.regionLanguageNeeded(wanted, active), want, `${wanted}/${active}`);
  }
});

test('印：国・地域からの候補の時だけ行に fromRegions が付く。行が無ければ無いまま', () => {
  const choice = { choices: ['fr', 'es'], chosen: 'es', guidance: false };
  deepEqual(L.markRegionChoice(choice, true), { ...choice, fromRegions: true });
  equal(L.markRegionChoice(choice, undefined), choice);
  equal(L.markRegionChoice(null, true), null);
});

// ─── 本物の hook（4 通りの門） ──────────────────────────────────────────────

const tick = async () => { for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const load = (path, requires) => loadModuleText(readSrc(path), path.split('/').at(-1), requires, {});

function mount({ localActive, regionsActive, local = 'EUR', display = 'en', tripId = 1, chosen = null, regions = { 1: ['ES'] } }) {
  const rt = makeRuntime();
  const calls = { language: 0, regions: 0 };
  const fail = { regions: false };
  const hold = { regions: null };
  let stored = chosen === null ? null : JSON.stringify({ [tripId]: chosen });
  const languageStore = lc.createTripLocalLanguageStore({ get: async () => { calls.language += 1; return stored; }, set: async (v) => { stored = v; }, remove: async () => {} }, () => () => {});
  let regionsRaw = JSON.stringify(regions);
  const regionsStore = R.createTripRegionsStore({
    get: async () => { calls.regions += 1; if (hold.regions) await hold.regions; if (fail.regions) throw new Error('x'); return regionsRaw; },
    set: async (v) => { regionsRaw = v; },
    remove: async () => {},
  }, () => () => {});
  const react = { useCallback: rt.R.useCallback, useMemo: rt.R.useMemo, useEffect: rt.R.useEffect, useSyncExternalStore: (_s, snapshot) => snapshot() };
  const focus = { run: null };
  const regionsHook = load('hooks/use-trip-regions.ts', {
    react,
    'expo-router': { useFocusEffect: (run) => { focus.run = run; rt.R.useEffect(run, [run]); } },
    '@/lib/trip-regions-core': R,
    '@/lib/trip-regions-preferences': { tripRegionsStore: regionsStore },
  });
  const state = { target: { language: display, deviceId: display, fallbackFrom: null }, decided: true, display, supported: null, environment: null };
  const hook = load('hooks/use-screen-translation.ts', {
    react,
    '@/hooks/use-trip-local-language': {
      alertUnsavedLocalLanguage: () => {},
      useTripLocalLanguages: (wanted) => { rt.R.useEffect(() => { if (wanted) void languageStore.load(); }, [wanted]); return languageStore.getSnapshot(); },
    },
    '@/hooks/use-translation-target': { useTranslationTarget: () => state, useReloadSupportedLanguages: () => () => {} },
    '@/hooks/use-trip-regions': regionsHook,
    '@/lib/trip-local-language-core': lc,
    '@/lib/trip-local-language-flag': { LOCAL_LANGUAGE_ACTIVE: localActive },
    '@/lib/trip-local-language-preferences': { tripLocalLanguageStore: languageStore },
    '@/lib/trip-region-language-core': L,
    '@/lib/trip-regions-flag': { TRIP_REGIONS_ACTIVE: regionsActive },
    '@/lib/translation-plan-core': plan,
  });
  rt.setComponent(() => hook.useScreenTranslation(local, tripId));
  const first = rt.render();
  const settle = async () => { await tick(); rt.render(); await tick(); return rt.render(); };
  return { first, settle, render: () => rt.render(), calls, fail, hold, focus, regionsStore, stored: () => stored };
}

const chosenOf = (state) => (state.screen.plan?.kind === 'general' ? state.screen.plan.chosen : undefined);

test('門の 4 通り：両方が開いている時だけ国を読んで候補を出す。片方でも閉じていれば、国の kv を読まず今の動き', async () => {
  for (const localActive of [false, true]) {
    for (const regionsActive of [false, true]) {
      const app = mount({ localActive, regionsActive });
      const state = await app.settle();
      const both = localActive && regionsActive;
      equal(chosenOf(state), both ? 'es' : null, `${localActive}/${regionsActive}`);
      equal(app.calls.regions > 0, both, `国の kv ${localActive}/${regionsActive}`);
      equal(app.calls.language > 0, localActive);
      equal(state.localLanguage?.fromRegions, both ? true : undefined);
      equal(state.localLanguage === null, !localActive);
    }
  }
});

test('読み込みの間は決まらない（何も送らない）。利用者の選択が在れば国を待たず、選択が勝つ。候補は保存しない', async () => {
  let release;
  const app = mount({ localActive: true, regionsActive: true });
  app.hold.regions = new Promise((resolve) => { release = resolve; });
  equal((await app.settle()).screen.decided, false);
  release();
  app.hold.regions = null;
  equal(chosenOf(await app.settle()), 'es');
  equal(app.stored(), null, '候補は保存しない');

  const picked = mount({ localActive: true, regionsActive: true, chosen: 'it' });
  picked.hold.regions = new Promise(() => {});
  const state = await picked.settle();
  equal(state.screen.decided, true);
  equal(chosenOf(state), 'it');
  equal(state.localLanguage.fromRegions, undefined);
});

test('利用者が行で選ぶと、候補より優先して保存され、印が消える', async () => {
  const app = mount({ localActive: true, regionsActive: true });
  (await app.settle()).chooseLocalLanguage('de');
  const state = await app.settle();
  equal(chosenOf(state), 'de');
  equal(state.localLanguage.fromRegions, undefined);
  deepEqual(JSON.parse(app.stored()), { 1: 'de' });
});

test('読めた後の読み直しが失敗しても、候補は変わらない。最初の読みが失敗した時は通貨の推定', async () => {
  const app = mount({ localActive: true, regionsActive: true });
  equal(chosenOf(await app.settle()), 'es');
  app.fail.regions = true;
  app.focus.run();
  equal(chosenOf(await app.settle()), 'es');

  const broken = mount({ localActive: true, regionsActive: true });
  broken.fail.regions = true;
  const state = await broken.settle();
  equal(state.screen.decided, true);
  equal(chosenOf(state), null);
});

test('日本の利用者：ja × ユーロは国を入れても今の訳元のまま（kv を読まない）。旅行なしは候補が無い', async () => {
  const ja = mount({ localActive: true, regionsActive: true, display: 'ja' });
  const state = await ja.settle();
  deepEqual(state.screen.plan, { kind: 'legacy', local: 'EUR', primary: 'en', target: 'ja' });
  equal(ja.calls.regions + ja.calls.language, 0);
  const none = mount({ localActive: true, regionsActive: true, tripId: null });
  equal(chosenOf(await none.settle()), null);
  equal(none.calls.regions, 0);
});

test('訳す結果：独語の利用者がフランスへ行くと fr から訳す（未選択の今は訳さない）。自分の言語の国なら訳さない', async () => {
  const trip = async (display, codes) => (await mount({ localActive: true, regionsActive: true, display, regions: { 1: codes } }).settle()).screen.plan;
  equal(plan.primarySource(await trip('de', ['FR'])), 'fr');
  equal(plan.primarySource(await trip('de', [])), null);
  equal(plan.primarySource(await trip('es', ['ES'])), null);
  equal(plan.primarySource(await trip('en', ['IT'])), 'it');
});

test('行の印の文は 13 言語に在り、{language} を持つ', () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    const marked = t('translation.localLanguage.fromRegion', { language: 'X' });
    ok(marked.includes('X') && marked !== t('translation.localLanguage.current', { language: 'X' }), lang);
  }
});

test('翻訳タブで手で選んだ訳元は、候補が後から決まっても残る（上書きを消す所が無く、手の選択が初期値より先）', () => {
  const tab = readSrc('app/(tabs)/translation.tsx');
  equal(tab.split('setLanguageOverride(').length - 1, 2, '言語を選んで戻った時と、入れ替えの 2 か所だけ');
  ok(!/setLanguageOverride\(\s*null/.test(tab));
  ok(tab.includes('const source = languageOverride?.source ?? initialLanguages?.source ?? null;'));
});

test('旅行が 2 つ：それぞれの旅行の国から候補を出す（旅行の id を取り違えない）', async () => {
  const regions = { 1: ['ES'], 2: ['IT'] };
  for (const [tripId, want] of [[1, 'es'], [2, 'it']]) {
    equal(chosenOf(await mount({ localActive: true, regionsActive: true, tripId, regions }).settle()), want, String(tripId));
  }
});

test('スマートカメラ：訳先が決まるまでは換算だけ（訳は出さない・送らない）。換算が無ければ出さない', () => {
  const screen = plan.resolveScreenTranslation({ local: 'EUR', display: 'en', decided: true, language: 'en', deviceId: 'en', fallbackFrom: null, localLanguage: { chosen: null, pending: true } });
  for (const kind of ['show', 'no_rate']) {
    deepEqual(plan.resolveSmartCameraWiring(screen, kind, 'EUR'), { mode: 'convert', plan: null, targetLanguage: null, unsupportedTarget: null, fallbackFrom: null, showConversion: true }, kind);
  }
  equal(plan.resolveSmartCameraWiring(screen, null, 'EUR').mode, 'off');
  // 値札を読めない通貨（CHF）では、旅行の換算があっても出さない
  for (const kind of ['show', 'no_rate']) equal(plan.resolveSmartCameraWiring(screen, kind, 'CHF').mode, 'off', kind);
});

test('日本語 × 7 通貨：国と選択の読みが終わらなくても、初回の描画から決まっている（待たない・kv を読まない）', async () => {
  for (const local of ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY']) {
    const app = mount({ localActive: true, regionsActive: true, display: 'ja', local });
    app.hold.regions = new Promise(() => {});
    equal(app.first.screen.decided, true, local);
    const state = await app.settle();
    equal(state.screen.decided, true, local);
    equal(app.calls.regions + app.calls.language, 0, local);
  }
});
