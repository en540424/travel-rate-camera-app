/**
 * GX-02 の Build なしの準備（2026-12-01）：
 *   1. 端末の地域情報（`getLocales()` の結果）から言語の一覧と小数点を取り出す純粋関数（パッケージは import しない）
 *   2. アプリ内の言語の切り替えを出す条件（H-GX02：開発のプレビューと、多言語を有効にした後の Web だけ。本番の iPhone は出さない）
 *   3. Web はマウントの後にブラウザの言語へ切り替える（初回の描画は ja のまま・多言語が無効なら何もしない）
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const L = await import('./device-locale-core.ts');
const C = await import('./i18n-core.ts');
const { DICTIONARIES } = await import('./dict/index.ts');

test('言語の一覧：好みの順のまま・空や文字列以外は除く', () => {
  deepEqual(L.preferredTagsFromLocales([{ languageTag: 'ko-KR' }, { languageTag: 'en-US' }]), ['ko-KR', 'en-US']);
  deepEqual(L.preferredTagsFromLocales([{ languageTag: ' zh-Hant-TW ' }, { languageTag: '' }, { languageTag: null }, null, {}, { languageTag: 3 }]), ['zh-Hant-TW']);
  deepEqual(L.preferredTagsFromLocales(null), []);
  deepEqual(L.preferredTagsFromLocales(undefined), []);
  deepEqual(L.preferredTagsFromLocales('ja-JP'), []);
  // resolveAppLanguage へ渡すと今の規則で決まる（13言語化：簡体字は zh-Hans。未対応の言語は飛ばして次の候補）
  equal(C.resolveAppLanguage(L.preferredTagsFromLocales([{ languageTag: 'zh-Hans-CN' }, { languageTag: 'ko-KR' }])), 'zh-Hans');
  equal(C.resolveAppLanguage(L.preferredTagsFromLocales([{ languageTag: 'ru-RU' }, { languageTag: 'ko-KR' }])), 'ko');
  equal(C.resolveAppLanguage(L.preferredTagsFromLocales([])), C.resolveAppLanguage([])); // 何も無い時は今の既定の言語
});

test('小数点：先頭の地域の「.」「,」だけ。null・空・別の記号・空の一覧は null（今の「.」とみなす扱い）', () => {
  equal(L.decimalSeparatorFromLocales([{ decimalSeparator: ',' }, { decimalSeparator: '.' }]), ',');
  equal(L.decimalSeparatorFromLocales([{ decimalSeparator: '.' }]), '.');
  for (const v of [null, undefined, '', ' ', '٫', '·', ',,']) equal(L.decimalSeparatorFromLocales([{ decimalSeparator: v }]), null, String(v));
  equal(L.decimalSeparatorFromLocales([]), null);
  equal(L.decimalSeparatorFromLocales(null), null);
  equal(L.decimalSeparatorFromLocales([null, { decimalSeparator: ',' }]), null); // 先頭だけを見る
});

test('アプリ内の言語の切り替え：開発のプレビューか、多言語を有効にした後の Web だけ', () => {
  const cases = [
    [{ devPreview: false, multilingualUi: false, isWeb: false }, false], // 本番の今（iPhone）
    [{ devPreview: false, multilingualUi: false, isWeb: true }, false], // 本番の今（Web）
    [{ devPreview: false, multilingualUi: true, isWeb: false }, false], // 多言語を有効にした後の iPhone は iOS の設定に従う
    [{ devPreview: false, multilingualUi: true, isWeb: true }, true],
    [{ devPreview: true, multilingualUi: false, isWeb: false }, true],
    [{ devPreview: true, multilingualUi: false, isWeb: true }, true],
  ];
  for (const [input, want] of cases) equal(C.canSwitchLanguageInApp(input), want, JSON.stringify(input));
});

test('画面の配線：Web だけマウントの後に端末の言語へ・設定の表示言語は条件つき（2026-12-27：多言語を出す iPhone は iOS の設定を開く行になったので、形は languageSettingMode で分ける）・各言語の名前はその言語で', () => {
  const layout = readFileSync('src/app/_layout.tsx', 'utf8');
  ok(/useEffect\(\(\) => \{\s*if \(Platform\.OS === 'web'\) applyDeviceLanguage\(\);\s*\}, \[\]\);/.test(layout), 'Web でマウントの後に1回だけ呼ぶ');
  const index = readFileSync('src/i18n/index.ts', 'utf8');
  ok(/export function applyDeviceLanguage\(\): void \{\s*if \(!MULTILINGUAL\) return;/.test(index), '多言語が無効なら何もしない');
  ok(/return decideLanguageSetting\(\{ devPreview: DEV_MULTILINGUAL_PREVIEW, multilingualUi: SHOW_MULTILINGUAL_UI, isWeb: isWebRuntime\(\), isIos \}\);/.test(index), '区画の形は、開発のプレビュー・多言語の公開・Web・iOS の本物の値で決める');
  const section = readFileSync('src/components/domain/LanguagePreviewSection.tsx', 'utf8');
  ok(/const mode = languageSettingMode\(Platform\.OS === 'ios'\);\s*if \(mode === 'none'\) return null;/.test(section), '条件を満たさなければ出さない');
  ok(readFileSync('src/app/settings.tsx', 'utf8').includes('<LanguagePreviewSection />'));
  // 各言語の名前（その言語の辞書の自分の名前）が揃っていて、別の言語の文字で書かれていない（13言語）
  const endonyms = Object.fromEntries(C.APP_LANGUAGES.map((l) => [l, DICTIONARIES[l][`language.name.${l}`]]));
  deepEqual(Object.keys(endonyms), [...C.APP_LANGUAGES]);
  equal(Object.keys(endonyms).length, 13);
  ok(/^[A-Za-z ]+$/.test(endonyms.en), endonyms.en);
  ok(/[가-힣]/.test(endonyms.ko), endonyms.ko);
  ok(!/[぀-ヿ]/.test(endonyms['zh-Hant']), endonyms['zh-Hant']);
  ok(!/[぀-ヿ]/.test(endonyms['zh-Hans']), endonyms['zh-Hans']);
  ok(/[฀-๿]/.test(endonyms.th), endonyms.th);
  for (const l of ['es', 'fr', 'de', 'pt', 'id', 'vi', 'it']) ok(/^[A-Za-zÀ-ỹ ]+$/.test(endonyms[l]), `${l}: ${endonyms[l]}`);
});

test('GX-02 のネイティブ（2026-12-01）：iOS の言語のメニューは development のプロファイルだけ・権限の説明文の他言語と小数点は入れない', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const app = JSON.parse(readFileSync('app.json', 'utf8')).expo;
  // app.json（本番・preview の土台）は plugin を足すだけで設定なし＝Build 9 と同じく iOS の対応言語を宣言しない
  ok(app.plugins.includes('expo-localization'), 'expo-localization の plugin（設定なし）');
  equal(app.ios.infoPlist.CFBundleLocalizations, undefined);
  // 権限の説明文の他言語（`locales`）：app.json には書かない（意味は変えていない。2026-12-06・H-X41）。入れる時は app.config.js が、多言語の公開フラグ（SHOW_MULTILINGUAL_UI）が
  // 真か開発の版の時だけ足す＝本番の条件（フラグが偽・開発の印が無い）では宣言しない。その解決の試験は src/i18n/permission-strings-wiring.test.mjs（W3・W4）。
  // アプリ名の他言語は今も入れない（Human の決め）
  equal(app.locales, undefined, 'locales は app.json に書かない（本番に出ないよう、app.config.js が条件つきで足す）');
  equal(app.ios.infoPlist.CFBundleAllowMixedLocalizations, undefined);
  equal(app.ios.bundleIdentifier, 'com.estep.travelratecamera', 'Bundle ID は変えない');
  // eas.json：development だけが言語のメニューの印を持つ（production・preview・Pro+ の検証用は持たない）
  const eas = JSON.parse(readFileSync('eas.json', 'utf8')).build;
  // （QA の2つの変数は中立の値で固定してある。ai-gateway-qa-url.test.mjs）
  deepEqual(eas.development.env, { TABIRATE_IOS_LANGUAGE_MENU: '1', EXPO_PUBLIC_PRO_PLUS_QA: '0', EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'off' });
  for (const name of ['production', 'preview', 'testflight-proplus-qa']) equal(eas[name].env?.TABIRATE_IOS_LANGUAGE_MENU, undefined, name);
  // app.config.js：印がある時だけ expo-localization に13言語（アプリの表示言語と同じ並び）。無ければ設定をそのまま返す
  const dynamic = require('../../app.config.js');
  const saved = process.env.TABIRATE_IOS_LANGUAGE_MENU;
  try {
    delete process.env.TABIRATE_IOS_LANGUAGE_MENU;
    const base = { plugins: ['expo-router', 'expo-localization'] };
    // 印が無い（本番の条件）時：多言語の公開フラグが偽の間は同じもの＝何も足さない・locales も宣言しない（GX-02 の守り）。
    // フラグが真になったら locales だけを足す（H-X41。フラグの写しは src/config/multilingual-ui-flag.json・解決の試験は permission-strings-wiring.test.mjs）
    const flagOn = JSON.parse(readFileSync('src/config/multilingual-ui-flag.json', 'utf8')).SHOW_MULTILINGUAL_UI;
    const unmarked = dynamic({ config: base });
    // 全部の設定に足す、プッシュ通知の印を外す plugin（H-X04）。それ以外は同じ
    const same = { ...base, plugins: [...base.plugins, './modules/local-notifications/with-local-notifications-only.js'] };
    if (flagOn) deepEqual(unmarked, { ...same, locales: Object.fromEntries(C.APP_LANGUAGES.map((l) => [l, `./locales/ios/${l}.json`])), ios: { infoPlist: { CFBundleAllowMixedLocalizations: true } } });
    else deepEqual(unmarked, same, '印が無ければ、外す plugin のほかは同じもの');
    process.env.TABIRATE_IOS_LANGUAGE_MENU = '1';
    // 開発の版（言語のメニューの印）では、権限の文の13言語（locales）も同時に足す（H-X41）
    deepEqual(Object.keys(dynamic({ config: base }).locales), [...C.APP_LANGUAGES], '開発の版は locales も13言語');
    // 末尾は、全部の設定に足す、プッシュ通知の印を外す plugin（H-X04）
    deepEqual(dynamic({ config: base }).plugins, ['expo-router', ['expo-localization', { supportedLocales: { ios: [...C.APP_LANGUAGES] } }], './modules/local-notifications/with-local-notifications-only.js']);
    deepEqual(dynamic({ config: base }).plugins[1][1].supportedLocales.ios, ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'], '13言語を Human の決定の順で');
    deepEqual(base.plugins, ['expo-router', 'expo-localization'], '元の設定を書き換えない');
    // plugin が無い・設定つきで置かれている時は黙って続けない（宣言の無い Build・設定の上書きを防ぐ）
    throws(() => dynamic({ config: { plugins: ['expo-router'] } }), /expo-localization が1つ要る/);
    throws(() => dynamic({ config: { plugins: [['expo-localization', { supportsRTL: true }]] } }), /設定なしの文字列/);
  } finally {
    if (saved === undefined) delete process.env.TABIRATE_IOS_LANGUAGE_MENU;
    else process.env.TABIRATE_IOS_LANGUAGE_MENU = saved;
  }
  // 端末の小数点は #114 の着手条件（0桁の通貨の `1,980`）を決めるまで null のまま
  // （GX-18 G1 commit B で書き換え）#114 の着手条件は D16 で決めた（commit A）。端末の小数点は公開フラグの後ろに置く：
  // フラグが偽（今の本番）なら `getLocales()` を呼ばずに null・真の時だけ端末の値。Web・Node は常に null（`device-number-format.test.mjs` が実行して確かめる）
  const nativeFormat = readFileSync('src/i18n/device-number-format.native.ts', 'utf8').replace(/\r\n/g, '\n');
  ok(nativeFormat.includes('inputDecimalSeparatorOf(MULTILINGUAL, MULTILINGUAL ? readLocalesSafely() : [])'), 'フラグが偽なら getLocales() を呼ばない');
  ok(/export function deviceDecimalSeparator\(\): DecimalSeparator \| null \{\s*return null;\s*\}/.test(readFileSync('src/i18n/device-number-format.ts', 'utf8')), 'Web・Node は null');
  ok(!/deviceDecimalSeparator/.test(readFileSync('src/utils/decimal-input.ts', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')), '純粋の decimal-input.ts は端末の値を読まない');
  equal(L.inputDecimalSeparatorOf(false, [{ decimalSeparator: ',' }]), null);
  equal(L.inputDecimalSeparatorOf(true, [{ decimalSeparator: ',' }]), ',');
  // 端末の言語は多言語が有効な時（今は開発の Build だけ）しか読まない。Web・Node は空を返す方の実装
  const index = readFileSync('src/i18n/index.ts', 'utf8');
  ok(index.includes('const native = MULTILINGUAL ? nativePreferredTags() : [];'), '多言語が無効なら getLocales() を呼ばない');
  const web = await import('./device-locales.ts');
  deepEqual(web.nativePreferredTags(), []);
  const native = readFileSync('src/i18n/device-locales.native.ts', 'utf8');
  ok(native.includes("import { getLocales } from 'expo-localization';"));
  ok(/try \{\s*return preferredTagsFromLocales\(getLocales\(\)\);\s*\} catch \{\s*return \[\];\s*\}/.test(native), '読めない時は空（Intl へ戻す）');
});
