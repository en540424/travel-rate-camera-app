// 多言語化（言語の登録・文の辞書・書体・文字数の上限・撮影用の bundle・公開前の機能）の純粋関数のテスト。
// 実行：npm run test:store-assets（アプリの npm test には入っていない）。アプリ固有の確認（アプリの言語一覧との一致など）は apps/tabirate/fixture.test.mjs。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { applyReplacements, bundleId } from './drivers/web-preview.mjs';
import { allowedLocales, ascCodesFor, charLimit, loadCopies, mergeCopy, reviewStatus, selectLocales, typographyFor, validateI18n } from './i18n.mjs';
import { planOutputs } from './pipeline.mjs';
import { loadProfile, nativeScreens } from './profile.mjs';
import { checkClaims, unreleasedFeatures } from './provenance.mjs';
import { DEFAULT_FONT_STACK, DEFAULT_TEXT_WRAP } from './templates.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TABIRATE = path.join(HERE, '..', 'apps', 'tabirate', 'profile.json');

/** 小さな設定（ja が正本・de が訳）。validateI18n が通る最小の形。 */
function mini() {
  return {
    locales: ['ja'],
    localeTags: { ja: 'ja-JP', de: 'de-DE' },
    app: { name: { ja: 'アプリ' } },
    disclaimer: { ja: '※表示例です' },
    shots: [{ id: 's1', screen: 'a', features: ['f'], caption: { ja: { label: 'ラベル', title: '見出し', sub: '補足' } } }],
    ads: [{
      id: 'a1', headline: { ja: '見出し' }, sub: { ja: '補足' }, badge: { ja: 'Pro' },
      points: [{ text: { ja: '点1' }, features: ['f'] }], steps: [{ shot: 's1', text: { ja: '手順1' }, features: ['f'] }],
    }],
    capture: { screens: [{ id: 'a', route: '/a', waitForText: 'ア' }, { id: 'b', route: '/b' }] },
    i18n: {
      sourceLocale: 'ja', supported: ['ja', 'de'], copyDir: 'copy',
      asc: { status: '確認できた範囲', map: { ja: { codes: ['ja'], appleName: 'Japanese' }, de: { codes: ['de-DE'], appleName: 'German' } } },
      fonts: { default: '"Segoe UI",sans-serif', ja: '"Noto Sans JP",sans-serif' },
      wrap: { default: 'overflow-wrap:break-word' },
      charLimits: { disclaimer: { default: 10, perLocale: {} }, stepText: { default: 8, perLocale: {} } },
      forbiddenClaims: ['no\\.?\\s*1'],
    },
  };
}
function miniCopy() {
  return {
    locale: 'de', review: { translation: 'ai', nativeReview: 'pending', reviewer: null }, appName: 'App',
    disclaimer: '*Beispiel', capture: { waitForText: { a: 'Hallo' } },
    shots: { s1: { label: 'Label', title: 'Titel', sub: 'Text' } },
    ads: { a1: { headline: 'Titel', sub: 'Text', badge: 'Pro', points: ['Punkt'], steps: ['Schritt'] } },
  };
}
const merged = (mut) => {
  const c = miniCopy();
  mut?.(c);
  return mergeCopy(mini(), { de: c });
};

test('selectLocales: 指定が無ければ設定の locales、all で登録した全て、a,b で指定した言語（重複は除く・未登録は拒否）', () => {
  const p = mini();
  assert.deepEqual(selectLocales(p, undefined), ['ja']);
  assert.deepEqual(selectLocales(p, 'all'), ['ja', 'de']);
  assert.deepEqual(selectLocales(p, 'de, ja,de'), ['de', 'ja']);
  assert.throws(() => selectLocales(p, 'xx'), /登録に無い/);
  assert.throws(() => selectLocales(p, true), /--locale/);
  assert.throws(() => selectLocales(p, ','), /空/);
  assert.deepEqual(allowedLocales(p), ['ja', 'de']);
});

test('typographyFor: 言語ごとの書体と改行・無い言語は既定・設定が無ければ今までの日本語向けの値のまま', () => {
  const p = mini();
  assert.equal(typographyFor(p, 'ja').fontFamily, '"Noto Sans JP",sans-serif');
  assert.equal(typographyFor(p, 'de').fontFamily, '"Segoe UI",sans-serif');
  assert.equal(typographyFor(p, 'de').textWrap, 'overflow-wrap:break-word');
  assert.equal(typographyFor(p, 'ja').textWrap, 'overflow-wrap:break-word', 'ja に wrap が無ければ default');
  const none = typographyFor({}, 'ja');
  assert.equal(none.fontFamily, DEFAULT_FONT_STACK);
  assert.equal(none.textWrap, DEFAULT_TEXT_WRAP);
});

test('charLimit / ascCodesFor: 言語ごとの上書き・既定・fallback、ASC の対応（無い言語は null）', () => {
  const p = mini();
  assert.equal(charLimit(p, 'disclaimer', 'de', 40), 10);
  p.i18n.charLimits.disclaimer.perLocale.de = 30;
  assert.equal(charLimit(p, 'disclaimer', 'de', 40), 30);
  assert.equal(charLimit(p, 'disclaimer', 'ja', 40), 10);
  assert.equal(charLimit({}, 'disclaimer', 'ja', 40), 40);
  assert.deepEqual(ascCodesFor(p, 'de'), ['de-DE']);
  assert.equal(ascCodesFor(p, 'fr'), null);
});

test('mergeCopy: 辞書の文を設定の言語ごとの文へ入れる（正本は変えない）', () => {
  const r = merged();
  assert.deepEqual(r.errors, []);
  assert.equal(r.profile.shots[0].caption.de.title, 'Titel');
  assert.equal(r.profile.shots[0].caption.ja.title, '見出し');
  assert.equal(r.profile.ads[0].headline.de, 'Titel');
  assert.equal(r.profile.ads[0].points[0].text.de, 'Punkt');
  assert.equal(r.profile.ads[0].steps[0].text.de, 'Schritt');
  assert.equal(r.profile.app.name.de, 'App');
  assert.equal(r.profile.disclaimer.de, '*Beispiel');
  assert.deepEqual(r.profile.capture.screens[0].waitForText, { ja: 'ア', de: 'Hallo' });
  assert.equal(mini().shots[0].caption.de, undefined, '元の設定は変えない');
  assert.deepEqual(validateI18n(r.profile), []);
});

test('mergeCopy: 辞書が無い言語・形の不備（未知の項目・件数違い・設定に無い ID・locale 違い）はエラー', () => {
  assert.ok(mergeCopy(mini(), { de: null }).errors.some((e) => e.includes('辞書が無い')));
  assert.ok(merged((c) => { c.extra = 1; }).errors.some((e) => e.includes('未知の項目 extra')));
  assert.ok(merged((c) => { c.locale = 'fr'; }).errors.some((e) => e.includes('locale は de')));
  assert.ok(merged((c) => { c.ads.a1.points = ['a', 'b']; }).errors.some((e) => e.includes('points は正本と同じ 1 件')));
  assert.ok(merged((c) => { c.shots.zz = { title: 'x' }; }).errors.some((e) => e.includes('shots.zz')));
  assert.ok(merged((c) => { c.ads.zz = { headline: 'x' }; }).errors.some((e) => e.includes('ads.zz')));
  assert.ok(merged((c) => { c.capture.waitForText.zz = 'x'; }).errors.some((e) => e.includes('waitForText.zz')));
  assert.ok(merged((c) => { delete c.appName; }).errors.some((e) => e.includes('appName')));
  assert.ok(merged((c) => { delete c.disclaimer; }).errors.some((e) => e.includes('disclaimer')));
});

test('validateI18n: 登録した言語の文が1つでも欠ければ失敗する（正本が持つ項目は全言語が持つ）', () => {
  const ok = merged().profile;
  assert.deepEqual(validateI18n(ok), []);
  const cases = {
    'shot の title': (p) => { delete p.shots[0].caption.de.title; },
    'shot の label（正本にある項目）': (p) => { delete p.shots[0].caption.de.label; },
    'shot の caption ごと': (p) => { delete p.shots[0].caption.de; },
    'ad の headline': (p) => { delete p.ads[0].headline.de; },
    'ad の sub': (p) => { delete p.ads[0].sub.de; },
    'ad の badge': (p) => { delete p.ads[0].badge.de; },
    'ad の points': (p) => { delete p.ads[0].points[0].text.de; },
    'ad の steps': (p) => { delete p.ads[0].steps[0].text.de; },
    'disclaimer': (p) => { delete p.disclaimer.de; },
    'app.name': (p) => { delete p.app.name.de; },
    'waitForText': (p) => { delete p.capture.screens[0].waitForText.de; },
  };
  for (const [name, mut] of Object.entries(cases)) {
    const p = structuredClone(ok);
    mut(p);
    assert.ok(validateI18n(p).some((e) => e.includes('de') || e.includes('app.name')), `${name} が欠けたのに通った`);
  }
  // 正本に無い項目を訳だけが持つのも不整合
  const extra = structuredClone(ok);
  delete extra.shots[0].caption.ja.sub;
  assert.ok(validateI18n(extra).some((e) => e.includes('正本に無い項目')));
});

test('validateI18n: disclaimer・手順の文字数の上限（言語ごとに上書きできる）', () => {
  const p = merged().profile;
  p.disclaimer.de = '*' + 'x'.repeat(10);
  assert.ok(validateI18n(p).some((e) => e.includes('disclaimer は 10 文字以内（今 11）')));
  p.i18n.charLimits.disclaimer.perLocale.de = 11;
  assert.deepEqual(validateI18n(p), []);
  p.ads[0].steps[0].text.de = 'x'.repeat(9);
  assert.ok(validateI18n(p).some((e) => e.includes('steps[0] は 8 文字以内（今 9）')));
  // 文字数は符号位置で数える（サロゲートペアを2文字にしない）
  p.ads[0].steps[0].text.de = '😀'.repeat(8);
  assert.deepEqual(validateI18n(p), []);
});

test('validateI18n: 書体は OS のフォントの並び（末尾 sans-serif・CSS に入れても安全な文字だけ）で、言語タグが要る', () => {
  const base = merged().profile;
  const bad = (mut) => { const p = structuredClone(base); mut(p); return validateI18n(p); };
  assert.ok(bad((p) => { p.i18n.fonts.de = '"Segoe UI",serif'; }).some((e) => e.includes('fonts.de') && e.includes('sans-serif')));
  assert.ok(bad((p) => { p.i18n.fonts.de = '"Segoe UI";background:red;sans-serif'; }).some((e) => e.includes('fonts.de')));
  assert.ok(bad((p) => { p.i18n.fonts.xx = '"Segoe UI",sans-serif'; }).some((e) => e.includes('fonts.xx は supported に無い')));
  assert.ok(bad((p) => { p.i18n.fonts.default = 'url(http://x/y.woff),sans-serif'; }).some((e) => e.includes('fonts.default')));
  assert.ok(bad((p) => { delete p.localeTags.de; }).some((e) => e.includes('localeTags.de')));
  assert.ok(bad((p) => { p.i18n.wrap.default = 'color:red}body{x'; }).some((e) => e.includes('wrap.default')));
});

test('validateI18n: ASC の対応表（言語ごとのコード・Apple の言語名・コードの重複・status）', () => {
  const base = merged().profile;
  const bad = (mut) => { const p = structuredClone(base); mut(p); return validateI18n(p); };
  assert.ok(bad((p) => { delete p.i18n.asc.map.de; }).some((e) => e.includes('asc.map.de')));
  assert.ok(bad((p) => { p.i18n.asc.map.de.codes = []; }).some((e) => e.includes('asc.map.de.codes')));
  assert.ok(bad((p) => { delete p.i18n.asc.map.de.appleName; }).some((e) => e.includes('appleName')));
  assert.ok(bad((p) => { p.i18n.asc.map.de.codes = ['ja']; }).some((e) => e.includes('重複')));
  assert.ok(bad((p) => { p.i18n.asc.status = ''; }).some((e) => e.includes('asc.status')));
  assert.ok(bad((p) => { p.i18n.asc.map.zz = { codes: ['zz'], appleName: 'Z' }; }).some((e) => e.includes('asc.map.zz は supported に無い')));
  assert.ok(bad((p) => { p.i18n.asc.map.de.codes = ['de DE']; }).some((e) => e.includes('asc.map.de.codes')));
  // 1言語に複数のコード（es → es-ES・es-MX のような場合）は許す
  assert.deepEqual(bad((p) => { p.i18n.asc.map.de.codes = ['de-DE', 'de-AT']; }), []);
});

test('validateI18n: 訳に正本に無い省略記号・宣伝の言い回し（No.1・保証など）・見えない文字があれば失敗する', () => {
  const base = merged().profile;
  const bad = (mut) => { const p = structuredClone(base); mut(p); return validateI18n(p); };
  assert.ok(bad((p) => { p.shots[0].caption.de.title = 'Titel…'; }).some((e) => e.includes('省略記号')));
  assert.ok(bad((p) => { p.ads[0].headline.de = 'No. 1 App'; }).some((e) => e.includes('宣伝の言い回し')));
  assert.ok(bad((p) => { p.ads[0].headline.ja = 'NO.1'; }).some((e) => e.includes('宣伝の言い回し')), '正本（ja）にも当てる');
  assert.ok(bad((p) => { p.shots[0].caption.de.sub = 'a​b'; }).some((e) => e.includes('見えない文字')));
  const withEllipsisInSource = structuredClone(base);
  withEllipsisInSource.shots[0].caption.ja.title = '見出し…';
  withEllipsisInSource.shots[0].caption.de.title = 'Titel…';
  assert.deepEqual(validateI18n(withEllipsisInSource), [], '正本にも有る省略記号は許す');
});

test('validateI18n: 登録の形（supported の重複・正本が無い・locales が未登録）', () => {
  const base = merged().profile;
  const bad = (mut) => { const p = structuredClone(base); mut(p); return validateI18n(p); };
  assert.ok(bad((p) => { p.i18n.supported = ['ja', 'ja']; }).length > 0);
  assert.ok(bad((p) => { p.i18n.supported = ['de']; }).some((e) => e.includes('正本の言語 ja')));
  assert.ok(bad((p) => { p.locales = ['fr']; }).some((e) => e.includes('locales の fr')));
  assert.ok(bad((p) => { p.i18n.supported = ['ja', 'DE_de']; }).some((e) => e.includes('言語コード')));
  assert.deepEqual(validateI18n({}), [], 'i18n を使わない設定は対象外');
});

test('validateI18n: 文字の収まりの設定の形（行数・縮小の下限）', () => {
  const base = merged().profile;
  const bad = (mut) => { const p = structuredClone(base); mut(p); return validateI18n(p); };
  assert.ok(bad((p) => { p.i18n.layoutCheck = { maxLines: { title: 0 } }; }).some((e) => e.includes('maxLines.title')));
  assert.ok(bad((p) => { p.i18n.layoutCheck = { shrink: { title: { minScale: 1.5 } } }; }).some((e) => e.includes('shrink.title')));
  assert.deepEqual(bad((p) => { p.i18n.layoutCheck = { maxLines: { title: 4 }, shrink: { title: { minScale: 0.8, step: 0.05 }, sub: null } }; }), []);
});

test('loadCopies / reviewStatus: 言語ごとの辞書を読み（無ければ null）、AI 訳・母語話者の確認の状態を出す', () => {
  const p = mini();
  const files = { [path.join('/x', 'copy', 'de.json')]: JSON.stringify(miniCopy()) };
  const copies = loadCopies(p, '/x', (f) => files[f], (f) => f in files);
  assert.equal(copies.de.locale, 'de');
  assert.equal(copies.ja, undefined, '正本は辞書に持たない');
  assert.deepEqual(loadCopies(p, '/x', (f) => files[f], () => false), { de: null });
  assert.deepEqual(reviewStatus(copies), [{ locale: 'de', translation: 'ai', nativeReview: 'pending' }]);
  assert.deepEqual(reviewStatus({ fr: null }), [{ locale: 'fr', translation: null, nativeReview: null }]);
});

test('applyReplacements: 置き換え元がちょうど 1 回だけある時だけ置き換える（無い・複数なら黙って効かないのを防ぐため例外）', () => {
  assert.equal(applyReplacements('a = false;\nb = 1;', [{ from: 'a = false', to: 'a = true' }]), 'a = true;\nb = 1;');
  assert.equal(applyReplacements('x y', [{ from: 'x', to: 'y' }, { from: 'y y', to: 'z' }]), 'z', '順に当てる');
  assert.throws(() => applyReplacements('a = true', [{ from: 'a = false', to: 'a = true' }], 'f.ts'), /0 回/);
  assert.throws(() => applyReplacements('a a', [{ from: 'a', to: 'b' }]), /2 回/);
  // $& などの特別な書き方は文字として扱う
  assert.equal(applyReplacements('v', [{ from: 'v', to: '$&$&' }]), '$&$&');
});

test('bundleId: bundle の名前の組から、順序・重複に依らない同じ印を作る（空はアプリのそのままの bundle）', () => {
  assert.equal(bundleId([]), '');
  assert.equal(bundleId(['b', 'a', 'b']), 'a+b');
  assert.equal(bundleId(['a', 'b']), bundleId(['b', 'a']));
});

test('checkClaims: 公開前（flagged）の機能は pending の時だけ根拠に使える。planned・未定義は常に不可', () => {
  const features = { a: { status: 'released' }, f: { status: 'flagged' }, p: { status: 'planned' } };
  assert.deepEqual(checkClaims(['a'], features), []);
  assert.equal(checkClaims(['f'], features).length, 1);
  assert.deepEqual(checkClaims(['f'], features, { pending: true }), []);
  assert.equal(checkClaims(['p'], features, { pending: true }).length, 1);
  assert.equal(checkClaims(['zzz'], features, { pending: true }).length, 1);
  assert.deepEqual(unreleasedFeatures(['a', 'f', 'p'], features), ['f', 'p']);
  assert.deepEqual(unreleasedFeatures(undefined, features), []);
});

test('nativeScreens: 公開前の画面は deepLinkWhenReleased の機能が全て released になるまで実機の手順に入れない', () => {
  const p = {
    features: { x: { status: 'flagged' }, y: { status: 'released' } },
    capture: { screens: [
      { id: 'a', deepLink: 'app://a' },
      { id: 'b', deepLinkWhenReleased: 'app://b', requiresFeatures: ['x'] },
      { id: 'c', deepLinkWhenReleased: 'app://c', requiresFeatures: ['y'] },
      { id: 'd', route: '/d' },
    ] },
  };
  assert.deepEqual(nativeScreens(p).map((s) => s.id), ['a', 'c']);
  assert.equal(nativeScreens(p).find((s) => s.id === 'c').deepLink, 'app://c');
  p.features.x.status = 'released';
  assert.deepEqual(nativeScreens(p).map((s) => s.id), ['a', 'b', 'c']);
});

test('planOutputs: 公開前の機能の shot は draft では透かし付きで作り、final では作らない（理由を残す）', () => {
  const p = loadProfile(TABIRATE);
  const caps = [{ screen: 'proplus-map', locale: 'ja', source: 'web-preview', file: 'm.png' }];
  const draft = planOutputs(p, caps, { mode: 'draft' });
  const job = draft.jobs.find((j) => j.shot === '10-proplus-map');
  assert.ok(job, 'draft は作る');
  assert.ok(job.watermark.includes('公開前の機能'));
  assert.deepEqual(job.pendingFeatures, ['proplus-map']);
  const final = planOutputs(p, [{ ...caps[0], source: 'ios-simulator' }], { mode: 'final' });
  assert.ok(!final.jobs.some((j) => j.shot === '10-proplus-map'), 'final は作らない');
  const sk = final.skipped.find((s) => s.shot === '10-proplus-map');
  assert.ok(sk && sk.pending === true && sk.reason.includes('released'));
});

test('planOutputs: 公開したら（features の status を released にしたら）pendingRelease の shot も final に入り、透かしは付かない', () => {
  const p = loadProfile(TABIRATE);
  for (const id of ['proplus-map']) p.features[id].status = 'released';
  const caps = [{ screen: 'proplus-map', locale: 'ja', source: 'ios-simulator', file: 'm.png', verified: true }];
  const final = planOutputs(p, caps, { mode: 'final' });
  const job = final.jobs.find((j) => j.shot === '10-proplus-map');
  assert.ok(job, '公開済みなら final に入る');
  assert.equal(job.pendingFeatures, undefined);
  assert.equal(job.watermark, null);
});
