/**
 * 翻訳の案内の文と、切り替えの文言のキー（GX-09 U4 の残り・設計書 §2-5 の 1・6・7・§5-1）。
 *
 * 見ること：
 * - 英語へ切り替えた時の1行（⑤）・「対応していません」の原因ごとの分け方（⑥）・換算だけの形の専用の文言（convertOnly）が、
 *   13の表示言語 × 33通貨 × 端末の状態の全部で「決めた条件の時だけ・決めたキーで」出て、辞書の13言語すべてにそのキーがあり、補間の名前が過不足なく渡る
 * - **表示 ja × 今の7通貨は変更前と1文字も違わない**：変更前の画面の式（`7dc844c`）を実行して突き合わせる
 * 試験の出力は t.diagnostic だけ（標準出力へ直接書かない）。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);

const core = await import('./translation-plan-core.ts');
const notices = await import('./translation-notice-core.ts');
const { CURRENCY_CODES, LEGACY_CURRENCY_CODES } = await import('../constants/currencies.ts');
const { APP_LANGUAGES, createTranslator, placeholdersOf, translate } = await import('../i18n/i18n-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { getLanguageDisplayName } = await import('../config/translation-language-names.ts');
const { planConversionDisplay, shownConversion, smartCameraToggleLabels } = await import('../utils/conversion-display-core.ts');
const before = await import('./translation-wiring-before.fixture.mjs');

const { fromDeviceIdentifier, resolveScreenTranslation, resolveSmartCameraWiring, translationTargetState } = core;
const { fallbackNotice, noTargetNotice, noticeText, tabFallbackNotice, unsupportedNotice } = notices;

const SEVEN = [...LEGACY_CURRENCY_CODES];
const tOf = (language) => createTranslator(DICTIONARIES, language);
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ─── 端末の状態の見本（読み込み後） ──────────────────────────────────────────────────
const FULL = ['ar', 'zh', 'zh-TW', 'nl', 'en', 'en-GB', 'fr', 'de', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'es', 'th', 'tr', 'uk', 'vi'];
const ENVS = [
  ['環境なし（読み取りの失敗）', null],
  ['OS 非対応', { osSupported: false, supportedLanguages: [] }],
  ['一覧が空', { osSupported: true, supportedLanguages: [] }],
  ['全部', { osSupported: true, supportedLanguages: FULL }],
  ['英語だけ', { osSupported: true, supportedLanguages: ['en'] }],
  ['英語（地域つき）だけ', { osSupported: true, supportedLanguages: ['en-US', 'en-GB'] }],
  ['ja・ko（英語も表示言語も無い）', { osSupported: true, supportedLanguages: ['ja', 'ko'] }],
  ['地域つき', { osSupported: true, supportedLanguages: ['zh-Hans', 'zh-Hant', 'en-US', 'ja', 'pt-BR', 'fr-CA', 'es-MX'] }],
  ['英語が無く表示言語がある', { osSupported: true, supportedLanguages: ['ko', 'ja', 'fr', 'de'] }],
];

function screenState(local, display, env, ready = true) {
  const snapshot = ready ? { ready: true, supported: core.supportedFromEnvironment(env), environment: env } : { ready: false, supported: null, environment: null };
  const state = translationTargetState(display, snapshot);
  const screen = resolveScreenTranslation({
    local,
    display: state.display,
    decided: state.decided,
    language: state.target?.language ?? null,
    deviceId: state.target?.deviceId ?? null,
    fallbackFrom: state.target?.fallbackFrom ?? null,
  });
  return { screen, supported: state.supported, target: state.target };
}

const makeConversion = (local, home, rate) => shownConversion(planConversionDisplay({ local, homeRaw: home, rate, rateAxis: 'trip' }, local));

// ─── 1. 辞書：7つのキーが13言語すべてにあり、補間の名前が過不足ない ─────────────────────────────

const NEW_KEYS = {
  'smartCamera.toggle.a11y.convertOnly': ['currency'],
  'smartCamera.toggle.on.convertOnly': ['currency'],
  'smartCamera.toggle.off.convertOnly': ['currency'],
  'smartCamera.hint.convertOnly': ['currency'],
  'liveTranslation.notice.unsupportedTarget': ['language'],
  'liveTranslation.notice.unsupportedPair': ['source', 'target'],
  'translation.target.fallback': ['fallback', 'language'],
};

test('辞書：新しい7つのキーが13言語すべてにあり、補間の名前は決めた物だけ（過不足なし）。ja の値は設計書 §5-1 のとおり', () => {
  equal(APP_LANGUAGES.length, 13);
  const JA = {
    'smartCamera.toggle.a11y.convertOnly': 'かざして{currency}換算',
    'smartCamera.toggle.on.convertOnly': '{currency}換算 ON',
    'smartCamera.toggle.off.convertOnly': '{currency}換算 OFF',
    'smartCamera.hint.convertOnly': '値札にかざすと、{currency}換算を表示します',
    'liveTranslation.notice.unsupportedTarget': '{language}への翻訳には対応していません',
    'liveTranslation.notice.unsupportedPair': '{source}から{target}への翻訳には対応していません',
    'translation.target.fallback': '{language}への翻訳にこの端末が対応していないため、{fallback}で表示します',
  };
  for (const [key, ja] of Object.entries(JA)) equal(DICTIONARIES.ja[key], ja, key);
  for (const language of APP_LANGUAGES) {
    for (const [key, names] of Object.entries(NEW_KEYS)) {
      const value = DICTIONARIES[language][key];
      ok(typeof value === 'string' && value.length > 0, `${language} ${key}`);
      deepEqual(placeholdersOf(value), names, `${language} ${key}`);
      // 補間すると波括弧が残らない
      const params = Object.fromEntries(names.map((name) => [name, `<${name}>`]));
      const text = translate(DICTIONARIES, language, key, params);
      ok(!/[{}]/.test(text), `${language} ${key}`);
      for (const name of names) ok(text.includes(`<${name}>`), `${language} ${key} は {${name}} を使う`);
    }
  }
  // 既存のキーの ja の値は変えていない（今の文言）
  equal(DICTIONARIES.ja['liveTranslation.notice.unsupported'], '{language}の翻訳には対応していません');
  equal(DICTIONARIES.ja['smartCamera.toggle.on'], '翻訳・円換算 ON');
});

// ─── 2. 案内の文の決め方（表） ───────────────────────────────────────────────────────

const lang = (code) => /** @type {any} */ (code);
const generalPlan = (local, target, chosen = null) => core.resolveTranslationPlan(local, lang(target), chosen == null ? null : lang(chosen));

test('「対応していません」の原因ごとの文：訳元が無い・一覧が読めない→今のキー（訳元の名前）／訳先が無い→訳先の名前／両方ある→組', () => {
  const plan = generalPlan('USD', 'ko'); // 表示 ko × USD
  equal(plan.kind, 'general');
  // 一覧が読めていない（null・空）→ 今のキー・訳元の名前
  for (const supported of [null, []]) {
    deepEqual(unsupportedNotice(plan, 'en', supported), { key: 'liveTranslation.notice.unsupported', languages: { language: 'en' } });
  }
  // 訳元が一覧に無い
  deepEqual(unsupportedNotice(plan, 'th', ['ko', 'en']), { key: 'liveTranslation.notice.unsupported', languages: { language: 'th' } });
  // 訳先が一覧に無い（訳元はある）
  deepEqual(unsupportedNotice(plan, 'en', ['en', 'ja']), { key: 'liveTranslation.notice.unsupportedTarget', languages: { language: 'ko' } });
  // 両方ある（組が不可）
  deepEqual(unsupportedNotice(plan, 'en', ['en', 'ko']), { key: 'liveTranslation.notice.unsupportedPair', languages: { source: 'en', target: 'ko' } });
  // 訳元・訳先がともに無い → 訳元が先（今のキー）
  deepEqual(unsupportedNotice(plan, 'th', ['en', 'ja']), { key: 'liveTranslation.notice.unsupported', languages: { language: 'th' } });
  // 端末の識別子（地域つき）は、アプリの言語コードに写して比べ・名前にもコードで引く
  deepEqual(unsupportedNotice(plan, 'pt-BR', ['ko', 'pt-BR']), { key: 'liveTranslation.notice.unsupportedPair', languages: { source: 'pt', target: 'ko' } });
  deepEqual(unsupportedNotice(plan, 'zh-TW', ['en', 'zh-TW']), { key: 'liveTranslation.notice.unsupportedTarget', languages: { language: 'ko' } });
});

test('訳先が ja の時は原因に関係なく今のキーだけ（legacy は識別子をそのまま・general は言語のコードで名前を引く）', () => {
  for (const local of SEVEN) {
    const legacy = generalPlan(local, 'ja');
    equal(legacy.kind, 'legacy');
    for (const supported of [null, [], ['ko'], ['ja', 'ko'], ['en', 'ko']]) {
      for (const id of ['ko', 'en', 'zh-Hans', 'th', 'pt-BR', 'xx']) {
        deepEqual(unsupportedNotice(legacy, id, supported), { key: 'liveTranslation.notice.unsupported', languages: { language: id } });
      }
    }
  }
  // 計画なし（換算だけの形）も今のキー
  deepEqual(unsupportedNotice(null, 'ko', ['en']), { key: 'liveTranslation.notice.unsupported', languages: { language: 'ko' } });
  // 表示 ja × 26通貨（general・訳先 ja）：原因は分けず、言語のコードで名前を引く
  const general = generalPlan('CHF', 'ja');
  equal(general.kind, 'general');
  for (const supported of [null, ['ko'], ['ja', 'de'], ['de']]) {
    deepEqual(unsupportedNotice(general, 'de', supported), { key: 'liveTranslation.notice.unsupported', languages: { language: 'de' } });
    deepEqual(unsupportedNotice(general, 'pt-BR', supported), { key: 'liveTranslation.notice.unsupported', languages: { language: 'pt' } });
  }
});

test('訳先が無い（端末が表示言語も英語も持たない）案内は、訳先の名前を入れた専用のキー。英語への切り替えの案内の条件', () => {
  deepEqual(noTargetNotice('id'), { key: 'liveTranslation.notice.unsupportedTarget', languages: { language: 'id' } });
  const plan = generalPlan('USD', 'en');
  deepEqual(fallbackNotice(plan, 'ko'), { key: 'translation.target.fallback', languages: { language: 'ko', fallback: 'en' } });
  equal(fallbackNotice(plan, null), null);
  equal(fallbackNotice(null, 'ko'), null, '翻訳しない形（計画なし）には出さない');
  // 翻訳タブ：切り替えた訳先のままの時だけ
  const target = { language: 'en', deviceId: 'en-US', fallbackFrom: 'ko' };
  deepEqual(tabFallbackNotice(target, 'en-US'), { key: 'translation.target.fallback', languages: { language: 'ko', fallback: 'en' } });
  equal(tabFallbackNotice(target, 'fr'), null, '別の訳先を選んだら出さない');
  equal(tabFallbackNotice(target, null), null);
  equal(tabFallbackNotice({ ...target, fallbackFrom: null }, 'en-US'), null);
  equal(tabFallbackNotice(null, 'en-US'), null);
});

test('案内の文の組み立て：名前は表示言語での名前（コードの置き換えだけ）。13言語で波括弧が残らない', () => {
  for (const language of APP_LANGUAGES) {
    const t = tOf(language);
    const spec = { key: 'liveTranslation.notice.unsupportedPair', languages: { source: 'en', target: 'ko' } };
    const text = noticeText(spec, t);
    ok(text.includes(getLanguageDisplayName('en', t)) && text.includes(getLanguageDisplayName('ko', t)), language);
    ok(!/[{}]/.test(text), language);
    const fb = noticeText({ key: 'translation.target.fallback', languages: { language: 'ko', fallback: 'en' } }, t);
    ok(fb.includes(getLanguageDisplayName('ko', t)) && fb.includes(getLanguageDisplayName('en', t)), language);
    notEqual(text, fb);
  }
  // ja の文（設計書 §5-1 の例）
  const ja = tOf('ja');
  equal(noticeText({ key: 'liveTranslation.notice.unsupportedPair', languages: { source: 'en', target: 'ko' } }, ja), '英語から韓国語への翻訳には対応していません');
  equal(noticeText({ key: 'liveTranslation.notice.unsupportedTarget', languages: { language: 'ko' } }, ja), '韓国語への翻訳には対応していません');
  equal(noticeText({ key: 'translation.target.fallback', languages: { language: 'ko', fallback: 'en' } }, ja), '韓国語への翻訳にこの端末が対応していないため、英語で表示します');
});

// ─── 3. 全組：13の表示言語 × 33通貨 × 基準通貨 × 端末の状態 ─────────────────────────────

const HOMES = (local) => ['JPY', 'USD', 'EUR', local];
const RATES = [150, 0];

/** 文言のキーの族（独立に書いた期待。`smartCameraMode` は使わない）：翻訳する計画があるか × 換算の行があるか */
function expectedLabelKeys(hasPlan, shown, home) {
  if (hasPlan && shown) return home === 'JPY' ? ['smartCamera.toggle.a11y', 'smartCamera.toggle.on', 'smartCamera.toggle.off', 'smartCamera.hint'] : ['smartCamera.toggle.a11y.home', 'smartCamera.toggle.on.home', 'smartCamera.toggle.off.home', 'smartCamera.hint.home'];
  if (hasPlan) return ['smartCamera.toggle.a11y.translateOnly', 'smartCamera.toggle.on.translateOnly', 'smartCamera.toggle.off.translateOnly', 'smartCamera.hint.translateOnly'];
  return ['smartCamera.toggle.a11y.convertOnly', 'smartCamera.toggle.on.convertOnly', 'smartCamera.toggle.off.convertOnly', 'smartCamera.hint.convertOnly'];
}

test('全組：文言のキー・英語への切り替えの案内・「対応していません」の文の種類が、決めた条件のとおり。使うキーは13言語すべてにあり、波括弧が残らない', (t) => {
  let combos = 0;
  let layers = 0;
  let convertOnly = 0;
  let fallbacks = 0;
  let unsupportedChecks = 0;
  const renderedKeys = new Set();
  const translators = Object.fromEntries(APP_LANGUAGES.map((language) => [language, tOf(language)]));
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      for (const [envName, env] of ENVS) {
        const ns = screenState(local, display, env);
        const supported = ns.supported;
        for (const home of HOMES(local)) {
          for (const rate of RATES) {
            const conversion = makeConversion(local, home, rate);
            const wiring = resolveSmartCameraWiring(ns.screen, conversion?.kind ?? null, local);
            combos += 1;
            const label = `${display} ${local} H=${home} rate=${rate} ${envName}`;
            // 英語への切り替え：表示 ja は無い・翻訳する形でだけ・訳先が英語の時だけ
            const target = ns.screen.target;
            const expectFallback = wiring.mode !== 'off' && ns.screen.translate && target != null && target.fallbackFrom != null;
            equal(wiring.fallbackFrom != null, expectFallback, `fallbackFrom ${label}`);
            if (display === 'ja') equal(wiring.fallbackFrom, null, label);
            if (wiring.fallbackFrom != null) {
              equal(wiring.fallbackFrom, display, label);
              equal(wiring.plan.target, 'en', label);
              // 切り替える条件：端末の一覧に表示言語が無く、英語がある
              ok(supported != null && !supported.some((id) => fromDeviceIdentifier(id) === display) && supported.some((id) => fromDeviceIdentifier(id) === 'en'), label);
            }
            // 訳先が無い時の案内は表示言語の名前の専用のキー。表示 ja では起きない
            if (wiring.unsupportedTarget != null) {
              notEqual(display, 'ja', label);
              equal(wiring.plan, null, label);
              equal(wiring.unsupportedTarget, display, label);
            }
            if (wiring.mode === 'off') continue;
            layers += 1;
            // 文言のキー：翻訳する計画があるか × 換算の行があるか
            const shownConversion_ = wiring.showConversion ? conversion : null;
            const labels = smartCameraToggleLabels(shownConversion_, wiring.plan != null);
            const homeOfLabel = shownConversion_?.home ?? 'JPY';
            deepEqual([labels.a11y, labels.on, labels.off, labels.hint], expectedLabelKeys(wiring.plan != null, shownConversion_ != null, homeOfLabel), label);
            if (wiring.plan == null) {
              convertOnly += 1;
              // 換算だけ：換算の行がある時だけ出す形。{currency} は基準通貨の通貨コード
              ok(shownConversion_ != null, label);
              deepEqual(labels.params, { currency: homeOfLabel }, label);
            }
            for (const language of APP_LANGUAGES) {
              for (const key of [labels.a11y, labels.on, labels.off, labels.hint]) {
                const text = translators[language](key, labels.params);
                ok(!/[{}]/.test(text) && text !== key, `${language} ${key} ${label}`);
                renderedKeys.add(key);
              }
            }
            // 案内：英語への切り替え
            if (wiring.fallbackFrom != null) {
              fallbacks += 1;
              const spec = fallbackNotice(wiring.plan, wiring.fallbackFrom);
              deepEqual(spec, { key: 'translation.target.fallback', languages: { language: display, fallback: 'en' } }, label);
              for (const language of APP_LANGUAGES) ok(!/[{}]/.test(noticeText(spec, translators[language])), `${language} ${label}`);
            } else {
              equal(fallbackNotice(wiring.plan, wiring.fallbackFrom), null, label);
            }
            // 案内：訳先が無い
            if (wiring.unsupportedTarget != null) {
              const spec = noTargetNotice(wiring.unsupportedTarget);
              equal(spec.key, 'liveTranslation.notice.unsupportedTarget', label);
              for (const language of APP_LANGUAGES) ok(!/[{}]/.test(noticeText(spec, translators[language])), `${language} ${label}`);
            }
            // 案内：可否の確認が unsupported を返した時（訳元の候補ごと）
            if (wiring.plan != null) {
              const sources = new Set([...(supported ?? []), ...(wiring.plan.kind === 'general' ? wiring.plan.languages : []), 'xx', 'ko', 'en']);
              for (const id of sources) {
                const spec = unsupportedNotice(wiring.plan, id, supported);
                unsupportedChecks += 1;
                // 期待（独立に書く）
                let key = 'liveTranslation.notice.unsupported';
                if (wiring.plan.kind === 'general' && wiring.plan.target !== 'ja' && supported != null && supported.length > 0) {
                  const has = (code) => supported.some((s) => fromDeviceIdentifier(s) === code);
                  const source = fromDeviceIdentifier(id);
                  if (source != null && has(source)) key = has(wiring.plan.target) ? 'liveTranslation.notice.unsupportedPair' : 'liveTranslation.notice.unsupportedTarget';
                }
                equal(spec.key, key, `${label} 訳元=${id}`);
                if (wiring.plan.target === 'ja') equal(spec.key, 'liveTranslation.notice.unsupported', label);
                for (const language of APP_LANGUAGES) ok(!/[{}]/.test(noticeText(spec, translators[language])), `${language} ${label} ${id}`);
              }
            }
          }
        }
      }
    }
  }
  t.diagnostic(`文言と案内の全組：${combos} 組・層を出す ${layers} 組・換算だけ ${convertOnly} 組・英語への切り替え ${fallbacks} 組・「対応していません」の確認 ${unsupportedChecks} 件・使ったキー ${renderedKeys.size} 種`);
  ok(combos === 13 * 33 * ENVS.length * 4 * RATES.length && fallbacks > 100 && convertOnly > 100 && unsupportedChecks > 10000);
  // 4つの族のキーを全部使った（どれかが空振りしていない）
  for (const key of ['smartCamera.toggle.on', 'smartCamera.toggle.on.home', 'smartCamera.toggle.on.translateOnly', 'smartCamera.toggle.on.convertOnly']) ok(renderedKeys.has(key), key);
});

test('英語への切り替えは「表示言語が一覧に無く英語がある」時だけ・訳先が無いのは「どちらも無い」時だけ（13言語 × 端末の状態）', () => {
  for (const display of APP_LANGUAGES.filter((language) => language !== 'ja')) {
    for (const [envName, env] of ENVS) {
      const { target, screen, supported } = screenState('USD', display, env);
      const hasDisplay = supported != null && supported.some((id) => fromDeviceIdentifier(id) === display);
      const hasEnglish = supported != null && supported.some((id) => fromDeviceIdentifier(id) === 'en');
      const label = `${display} ${envName}`;
      if (supported == null || supported.length === 0) {
        // 一覧が読めていない：表示言語のまま（切り替えない・案内なし）
        equal(target?.language, display, label);
        equal(target?.fallbackFrom, null, label);
      } else if (hasDisplay) {
        equal(target?.fallbackFrom, null, label);
      } else if (hasEnglish) {
        equal(target?.language, 'en', label);
        equal(target?.fallbackFrom, display, label);
      } else {
        equal(target, null, label);
        equal(screen.unsupportedTarget, display, label);
      }
    }
  }
});

// ─── 4. 表示 ja × 今の7通貨は、変更前と1文字も違わない ──────────────────────────────────

const LAYER = read('../components/live-text/SmartCameraLayer.tsx');
const run = (names, body, deps) => new Function('deps', `const { ${names.join(', ')} } = deps;\n${body}`)(deps);

test('表示 ja × 今の7通貨：「対応していません」の案内が、変更前の画面の式（7dc844c）と1文字も違わない（7通貨 × 端末の状態9 × 訳元の識別子）', (t) => {
  const NOTICE_EXPRESSION = (() => {
    const start = LAYER.indexOf('noticeText(unsupportedNotice(plan, notice.sourceLanguage, supported), t)');
    ok(start >= 0, '今の画面の案内の式');
    return 'noticeText(unsupportedNotice(plan, notice.sourceLanguage, supported), t)';
  })();
  const ja = tOf('ja');
  let n = 0;
  for (const local of SEVEN) {
    for (const [envName, env] of ENVS) {
      const ns = screenState(local, 'ja', env);
      const wiring = resolveSmartCameraWiring(ns.screen, makeConversion(local, 'JPY', 150)?.kind ?? null, local);
      if (wiring.mode === 'off') continue;
      equal(wiring.fallbackFrom, null);
      equal(wiring.unsupportedTarget, null);
      const ids = new Set(['ko', 'en', 'zh-Hans', 'zh-Hant', 'th', 'pt-BR', 'xx', ...(ns.supported ?? [])]);
      for (const id of ids) {
        const oldText = run(['t', 'getLanguageDisplayName', 'notice'], `return ${before.OLD_LAYER_UNSUPPORTED_NOTICE};`, { t: ja, getLanguageDisplayName, notice: { sourceLanguage: id } });
        const newText = run(['noticeText', 'unsupportedNotice', 'plan', 'supported', 'notice', 't'], `return ${NOTICE_EXPRESSION};`, { noticeText, unsupportedNotice, plan: wiring.plan, supported: ns.supported, notice: { sourceLanguage: id }, t: ja });
        equal(newText, oldText, `${local} ${envName} ${id}`);
        n += 1;
      }
    }
  }
  t.diagnostic(`表示 ja × 7通貨の「対応していません」の案内：変更前の式との比較 ${n} 件・差 0`);
  ok(n > 300);
});

test('表示 ja × 今の7通貨：切り替え・案内の文言のキーは、変更前の式（換算あり→円のキー・無し→翻訳だけ）と同じ。convertOnly・案内の新しいキーは出ない', () => {
  let n = 0;
  for (const local of SEVEN) {
    for (const home of ['JPY', 'USD', 'EUR']) {
      for (const rate of RATES) {
        const conversion = makeConversion(local, home, rate);
        for (const [envName, env] of ENVS) {
          const ns = screenState(local, 'ja', env);
          const wiring = resolveSmartCameraWiring(ns.screen, conversion?.kind ?? null, local);
          if (wiring.mode === 'off') continue;
          equal(wiring.plan != null, true, `ja の7通貨は翻訳する形 ${local} ${envName}`);
          const labels = smartCameraToggleLabels(wiring.showConversion ? conversion : null, true);
          ok(!labels.on.endsWith('convertOnly'), `${local} ${home} ${envName}`);
          // 変更前の式：換算がある（show・no_rate）→ 翻訳と換算（円は今のキー）／無し→翻訳だけ
          const convertible = wiring.showConversion && conversion != null && (conversion.kind === 'show' || conversion.kind === 'no_rate');
          const expected = convertible ? (home === 'JPY' ? 'smartCamera.toggle.on' : 'smartCamera.toggle.on.home') : 'smartCamera.toggle.on.translateOnly';
          equal(labels.on, expected, `${local} ${home} ${envName}`);
          n += 1;
        }
      }
    }
  }
  ok(n > 300);
});

// ─── 5. 画面の結線（構造）：案内は core の関数を通す。画面に `unsupported` のキーを直書きしない ────────────

test('画面：「対応していません」「英語への切り替え」のキーを画面に書かず、core（translation-notice-core）の関数を通す', () => {
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const layer = strip(LAYER);
  ok(!layer.includes("'liveTranslation.notice.unsupported'"), 'SmartCameraLayer は unsupported のキーを直書きしない');
  ok(!layer.includes("'translation.target.fallback'"));
  ok(layer.includes('unsupportedNotice(plan, notice.sourceLanguage, supported)'));
  ok(layer.includes('noTargetNotice(unsupportedTarget)'));
  ok(layer.includes('fallbackNotice(plan, fallbackFrom)'));
  const tab = strip(read('../app/(tabs)/translation.tsx'));
  ok(!tab.includes("'translation.target.fallback'"));
  ok(tab.includes('tabFallbackNotice(translationScreen.target, target)'));
});

// ─── 6. U6 の確認：訳先が表示言語になった時の読み上げ（resolveTtsVoiceLanguage）─────────────────────

test('U6 の確認：13の表示言語の訳先（端末の一覧の識別子）で、その言語の読み上げの声が見つかる（pt→pt-BR・zh-Hans→zh-CN・zh-Hant→zh-TW を含む）', async () => {
  const { resolveTtsVoiceLanguage } = await import('../config/speech-locales.ts');
  const VOICE = { ja: 'ja-JP', en: 'en-US', ko: 'ko-KR', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', th: 'th-TH', vi: 'vi-VN', id: 'id-ID', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', it: 'it-IT', pt: 'pt-BR' };
  const voices = Object.values(VOICE).map((language) => ({ identifier: `v-${language}`, language }));
  const LISTS = [
    FULL,
    ['zh-Hans', 'zh-Hant', 'en-US', 'ja', 'pt-BR', 'fr-CA', 'es-MX', 'ko', 'de', 'it', 'th', 'vi', 'id'],
    // 地域つきの識別子だけの端末（pt-PT・en-GB・zh-CN・zh-TW・es-MX・fr-CA）：声は言語の部分で見つかる
    ['zh-CN', 'zh-TW', 'en-GB', 'pt-PT', 'es-MX', 'fr-CA', 'de', 'it', 'ko', 'ja', 'th', 'vi', 'id'],
    // 地域のない zh（簡体とみなす・§8）と、pt だけの端末
    ['zh', 'zh-TW', 'en', 'pt', 'es', 'fr', 'de', 'it', 'ko', 'ja', 'th', 'vi', 'id'],
  ];
  equal(Object.keys(VOICE).length, APP_LANGUAGES.length);
  for (const supported of LISTS) {
    for (const display of APP_LANGUAGES) {
      const target = core.resolveTranslationTarget(display, supported);
      ok(target != null && target.fallbackFrom == null, `${display}：端末の一覧に表示言語がある`);
      const initial = core.resolveTabInitialLanguages({ supported, plan: null, targetLanguage: target.language });
      const resolved = resolveTtsVoiceLanguage(initial.target, voices);
      notEqual(resolved.status, 'unsupported', `${display} → ${initial.target}`);
      equal(resolved.language, VOICE[display], `${display} → ${initial.target}`);
    }
  }
});
