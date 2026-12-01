/**
 * GX-02 の Build なしの準備（2026-12-01）：
 *   1. 端末の地域情報（`getLocales()` の結果）から言語の一覧と小数点を取り出す純粋関数（パッケージは import しない）
 *   2. アプリ内の言語の切り替えを出す条件（H-GX02：開発のプレビューと、多言語を有効にした後の Web だけ。本番の iPhone は出さない）
 *   3. Web はマウントの後にブラウザの言語へ切り替える（初回の描画は ja のまま・多言語が無効なら何もしない）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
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
  // resolveAppLanguage へ渡すと今の規則で決まる（簡体字は飛ばして次の候補）
  equal(C.resolveAppLanguage(L.preferredTagsFromLocales([{ languageTag: 'zh-Hans-CN' }, { languageTag: 'ko-KR' }])), 'ko');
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

test('画面の配線：Web だけマウントの後に端末の言語へ・設定の表示言語は条件つき・各言語の名前はその言語で', () => {
  const layout = readFileSync('src/app/_layout.tsx', 'utf8');
  ok(/useEffect\(\(\) => \{\s*if \(Platform\.OS === 'web'\) applyDeviceLanguage\(\);\s*\}, \[\]\);/.test(layout), 'Web でマウントの後に1回だけ呼ぶ');
  const index = readFileSync('src/i18n/index.ts', 'utf8');
  ok(/export function applyDeviceLanguage\(\): void \{\s*if \(!MULTILINGUAL\) return;/.test(index), '多言語が無効なら何もしない');
  const section = readFileSync('src/components/domain/LanguagePreviewSection.tsx', 'utf8');
  ok(/if \(!canSwitchLanguageInApp\(\)\) return null;/.test(section), '条件を満たさなければ出さない');
  ok(readFileSync('src/app/(tabs)/settings.tsx', 'utf8').includes('<LanguagePreviewSection />'));
  // 各言語の名前（その言語の辞書の自分の名前）が揃っていて、別の言語の文字で書かれていない
  const endonyms = Object.fromEntries(C.APP_LANGUAGES.map((l) => [l, DICTIONARIES[l][`language.name.${l}`]]));
  deepEqual(Object.keys(endonyms), ['ja', 'en', 'ko', 'zh-Hant']);
  ok(/^[A-Za-z ]+$/.test(endonyms.en), endonyms.en);
  ok(/[가-힣]/.test(endonyms.ko), endonyms.ko);
  ok(!/[぀-ヿ]/.test(endonyms['zh-Hant']), endonyms['zh-Hant']);
});
