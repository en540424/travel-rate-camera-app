/**
 * iOS の権限の理由の文（13 言語）の試験（GX-17p・2026-12-04）。
 * 中身の検査は `scripts/i18n/permission-strings-core.mjs`（①〜⑨）と `scripts/i18n/permission-uses-core.mjs`（⑩〜⑫。コードの用途）（純粋な関数）。ここでは次を固定する。
 *   (A) 実際の `locales/ios/*.json` と `app.json` とアプリのコード（`src/`・`modules/`）が、検査を全部通る（検査の CLI も終了コード 0）。ja は app.json の文と1字も違わない
 *   (B) 検査の各項目①〜⑫が、対応する壊し方（ファイルを消す・キーを消す・ja を1字変える・fr に仮名・zh-Hant に簡体字・en に yen・
 *       写真を使うファイルを足す・読むカレンダーの API を足す・常時の位置情報を足す …）で落ちる
 *   (C) app.json の引数が増えた・false になった・文が変わった・`ios.infoPlist` に直に NS…UsageDescription を足した時に落ちる（キーの集合は app.json から導く）
 *   (D) 引数→キーの対応表が、入っている plugin の実装（node_modules）と合っている
 *   (E) 文に書いた用途が、実際のコードに在る（用途が消えたら文を見直す）。コードが使う権限の API が、用途の表（どのファイルがどの権限を使うか）に全部載り、
 *       その用途の語が13言語の文に書いてある。文に書いていない権限の API を、コードが使っていない
 * 実機の表示（言語ごとの権限の確認）は Build で確かめる（TEST_CHECKLIST #149）。訳の確認は母語の人（H-X08）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { checkGlossary } from '../../scripts/i18n/glossary-core.mjs';
import { collectSources } from '../../scripts/i18n/permission-sources.mjs';
import {
  checkPermissionStrings,
  deriveExpectedStrings,
  IOS_LOCALE_DIR,
  LENGTH_LIMITS,
  permissionKeysFor,
  SIMPLIFIED_ONLY,
  TRADITIONAL_ONLY,
} from '../../scripts/i18n/permission-strings-core.mjs';
import {
  ALWAYS_LOCATION_KEYS,
  BACKGROUND_LOCATION_APIS,
  CALENDAR_DIRECT_WRITE_APIS,
  CALENDAR_FULL_ACCESS_KEY,
  CALENDAR_READ_APIS,
  checkPermissionUses,
  CONCEPTS,
  PERMISSION_USES,
  REMINDER_APIS,
  scanApiUses,
  stripComments,
} from '../../scripts/i18n/permission-uses-core.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { APP_LANGUAGES } = await import('./i18n-core.ts');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const LANGS = [...APP_LANGUAGES];
const clone = (x) => JSON.parse(JSON.stringify(x));

const APP_JSON = JSON.parse(read('app.json'));
const FILES = Object.fromEntries(
  LANGS.map((l) => [l, { exists: true, json: JSON.parse(read(...IOS_LOCALE_DIR.split('/'), `${l}.json`)) }]),
);
const GLOSSARIES = {};
for (const l of LANGS) {
  const f = path.join(ROOT, 'src', 'i18n', 'glossary', `${l}.mjs`);
  if (fs.existsSync(f)) GLOSSARIES[l] = (await import(pathToFileURL(f).href)).default;
}

/** アプリのコード（`src/`・`modules/`）。⑩〜⑫の入力 */
const SOURCES = collectSources(ROOT);

const run = (over = {}) =>
  checkPermissionStrings({ langs: LANGS, files: FILES, appJson: APP_JSON, extraFiles: [], glossaries: GLOSSARIES, checkGlossary, sources: SOURCES, ...over });
const codes = (problems) => [...new Set(problems.map((p) => p.code))].sort();
/** 文のファイルを書き換えた版（元は変えない）で検査し、問題の一覧を返す */
function withFile(lang, mutate, over = {}) {
  const files = clone(FILES);
  mutate(files[lang]);
  return run({ files, ...over });
}
/** コードを書き換えた版（元は変えない）で検査する */
function withSources(mutate, over = {}) {
  const sources = { ...SOURCES };
  mutate(sources);
  return run({ sources, ...over });
}
/** コードの1か所を書き換える。find はそのファイルにちょうど1回ある時だけ当てる（当たらない壊し方で「落ちた」と誤認しない） */
function editSource(sources, file, find, replace) {
  ok(Object.hasOwn(sources, file), `${file} が無い`);
  equal(sources[file].split(find).length - 1, 1, `${file}: find が1回でない：${find}`);
  sources[file] = sources[file].replace(find, () => replace);
}
const EXPECTED_KEYS = Object.keys(deriveExpectedStrings(APP_JSON).strings);
const STRINGS = Object.fromEntries(LANGS.map((l) => [l, FILES[l].json.ios]));
/** ⑩〜⑫だけを、入力を差し替えて呼ぶ */
const usesCheck = (over = {}) =>
  checkPermissionUses({ appJson: APP_JSON, expectedKeys: EXPECTED_KEYS, strings: STRINGS, langs: LANGS, sources: SOURCES, ...over });
const DEVICE_SERVICES = 'src/lib/proplus/device-services.ts';
const CONVERTER = 'src/app/(tabs)/converter.tsx';
const ATTACH_HOOK = 'src/hooks/use-attachment-image-add.ts';
const PHOTO_KEY = 'NSPhotoLibraryUsageDescription';

// ─── (A) 実際のファイル ──────────────────────────────────────────────────

test('(A) 13 言語・7 キー：実際の文のファイルと app.json とアプリのコードが、検査の全項目（①〜⑫）を通る', (t) => {
  deepEqual(LANGS, ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it']);
  const problems = run();
  deepEqual(problems, [], JSON.stringify(problems, null, 1));
  const { strings, problems: dp } = deriveExpectedStrings(APP_JSON);
  deepEqual(dp, []);
  // 今の app.json から導いたキー（app.json の権限の引数が変わったら、ここと文のファイルを一緒に直す）
  deepEqual(Object.keys(strings).sort(), [
    'NSCalendarsUsageDescription',
    'NSCalendarsWriteOnlyAccessUsageDescription',
    'NSCameraUsageDescription',
    'NSLocationWhenInUseUsageDescription',
    'NSMicrophoneUsageDescription',
    'NSPhotoLibraryUsageDescription',
    'NSSpeechRecognitionUsageDescription',
  ]);
  for (const l of LANGS) deepEqual(Object.keys(FILES[l].json), ['ios'], `${l}: 最上位は ios だけ`);
  for (const l of LANGS) deepEqual(Object.keys(FILES[l].json.ios).sort(), Object.keys(strings).sort(), l);
  t.diagnostic(`言語 ${LANGS.length}・キー ${Object.keys(strings).length}・文 ${LANGS.length * Object.keys(strings).length}・用語表 ${Object.keys(GLOSSARIES).length}言語・コード ${Object.keys(SOURCES).length}ファイル`);
  ok(Object.keys(SOURCES).length > 300, `コードの走査が空に近い：${Object.keys(SOURCES).length}`);
});

test('(A) ja は app.json の日本語の文と1字も違わない（今の利用者に見える文を変えない）', () => {
  const { strings } = deriveExpectedStrings(APP_JSON);
  equal(FILES.ja.json.ios.NSCameraUsageDescription, 'カメラで値札やメニューを読み取り、円換算や翻訳に使用します');
  for (const [key, ja] of Object.entries(strings)) equal(FILES.ja.json.ios[key], ja, key);
  // app.json 側の文そのものも固定（「円換算」を変える時は Human の決定（H-GX17p-1）。変える時はここも）
  equal(APP_JSON.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-camera')[1].cameraPermission, 'カメラで値札やメニューを読み取り、円換算や翻訳に使用します');
  // 写真の文は GX-17p 中② で、Pro+ の添付・記録の写真・写真の翻訳（写真ライブラリで選ぶ用途の全部）に合わせて直した（2026-12-05。今の Build に出る文が変わる）
  const photo = '写真ライブラリで選んだ画像を、記録の写真や旅行の添付として追加したり、写真の文章を翻訳したりするために使用します';
  equal(APP_JSON.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-image-picker')[1].photosPermission, photo);
  equal(FILES.ja.json.ios.NSPhotoLibraryUsageDescription, photo);
});

test('(A) 検査の CLI（scripts/i18n/check-permission-strings.mjs）が終了コード 0', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'i18n', 'check-permission-strings.mjs')], { cwd: ROOT, encoding: 'utf8' });
  equal(r.status, 0, r.stdout + r.stderr);
  ok(/合格（①〜⑫）/.test(r.stdout), r.stdout);
});

test('(A) 文のファイルの置き場には13言語のファイルだけがある（余りは参照されない）', () => {
  const names = fs.readdirSync(path.join(ROOT, ...IOS_LOCALE_DIR.split('/'))).sort();
  deepEqual(names, LANGS.map((l) => `${l}.json`).sort());
});

// ─── (B) 検査の各項目が、壊し方で落ちる ─────────────────────────────────────

test('(B)① ファイルを1つ消す・JSON が壊れる・最上位に ios 以外がある・余分なファイル', () => {
  for (const lang of ['ja', 'fr', 'zh-Hant']) {
    const p = withFile(lang, (f) => { f.exists = false; delete f.json; });
    ok(codes(p).includes('①') && p.some((x) => x.lang === lang && x.code === '①'), `${lang} を消す`);
  }
  ok(codes(withFile('ko', (f) => { delete f.json; f.parseError = 'Unexpected token'; })).includes('①'));
  ok(codes(withFile('en', (f) => { f.json.NSCameraUsageDescription = 'x'.repeat(20); })).includes('①'), '最上位にキー（Android へ漏れる）');
  ok(codes(withFile('en', (f) => { f.json = { ios: [] }; })).includes('①'));
  ok(codes(run({ extraFiles: ['ru.json'] })).includes('①'));
});

test('(B)② キーを1つ消す・余分なキー・別のキーへ移る', () => {
  const p = withFile('de', (f) => { delete f.json.ios.NSCalendarsUsageDescription; });
  deepEqual(p.map((x) => [x.code, x.lang, x.key]), [['②', 'de', 'NSCalendarsUsageDescription']]);
  ok(codes(withFile('es', (f) => { f.json.ios.NSContactsUsageDescription = 'Usa los contactos para elegir a quién enviar un mensaje.'; })).includes('②'));
  const moved = withFile('it', (f) => { f.json.ios.NSCameraUsageDescriptionX = f.json.ios.NSCameraUsageDescription; delete f.json.ios.NSCameraUsageDescription; });
  equal(moved.filter((x) => x.code === '②').length, 2);
});

test('(B)③ 空・前後の空白・制御文字・差し込みの残り・" や \\・文字列でない', () => {
  const cases = [
    ['vi', ''],
    ['pt', ' Usa a câmera para ler etiquetas de preço.'],
    ['it', 'Usa il microfono per tradurre ciò che dici. '],
    ['th', `ใช้กล้อง\u0007สแกนป้ายราคาและเมนู`],
    ['fr', 'Utilise l’appareil photo pour {currency} les prix'],
    ['de', 'Verwendet die Kamera für $(PRODUCT_NAME) und mehr'],
    ['es', 'Usa la cámara al 100% para escanear etiquetas'],
    ['id', 'Menggunakan kamera untuk memindai "label harga" produk'],
    ['en', 'Uses the camera to scan price tags\\and menus here'],
    ['ko', '카메라로 가격표를\n인식합니다 여러 줄'],
    ['zh-Hans', 123],
  ];
  for (const [lang, v] of cases) {
    const p = withFile(lang, (f) => { f.json.ios.NSCameraUsageDescription = v; });
    ok(p.some((x) => x.code === '③' && x.lang === lang && x.key === 'NSCameraUsageDescription'), `${lang}: ${JSON.stringify(v)}`);
  }
});

test('(B)④ ja を1字変える（「円換算」→「円測算」・末尾の「す」を落とす）', () => {
  const p = withFile('ja', (f) => { f.json.ios.NSCameraUsageDescription = f.json.ios.NSCameraUsageDescription.replace('円換算', '円測算'); });
  deepEqual(p.map((x) => [x.code, x.lang, x.key]), [['④', 'ja', 'NSCameraUsageDescription']]);
  ok(codes(withFile('ja', (f) => { f.json.ios.NSCalendarsUsageDescription = f.json.ios.NSCalendarsUsageDescription.slice(0, -1); })).includes('④'));
  // ja の文を英語にしても落ちる（ja の取り違え）
  ok(codes(withFile('ja', (f) => { f.json.ios.NSMicrophoneUsageDescription = FILES.en.json.ios.NSMicrophoneUsageDescription; })).includes('④'));
});

test('(B)⑤ 文字：fr に仮名・ko に漢字・en に漢字・zh-Hant に簡体字・zh-Hans に繁体字・th にハングル', () => {
  const add = (lang, suffix) => withFile(lang, (f) => { f.json.ios.NSMicrophoneUsageDescription += suffix; });
  for (const [lang, s] of [['fr', ' あ'], ['de', ' カ'], ['ko', ' 價'], ['en', ' 日'], ['es', ' 한'], ['id', ' ก'], ['th', ' 한'], ['zh-Hans', ' あ'], ['zh-Hant', ' 한']]) {
    ok(add(lang, s).some((x) => x.code === '⑤' && x.lang === lang), `${lang} + ${s}`);
  }
  // zh-Hant に簡体字（「價格標籤」→「价格标签」）・zh-Hans に繁体字（「价签」→「價籤」）
  const hant = withFile('zh-Hant', (f) => { f.json.ios.NSCameraUsageDescription = f.json.ios.NSCameraUsageDescription.replace('價格標籤', '价格标签'); });
  ok(hant.some((x) => x.code === '⑤' && x.lang === 'zh-Hant' && /价|标|签/.test(x.message)), JSON.stringify(hant));
  const hans = withFile('zh-Hans', (f) => { f.json.ios.NSCameraUsageDescription = f.json.ios.NSCameraUsageDescription.replace('价签', '價籤'); });
  ok(hans.some((x) => x.code === '⑤' && x.lang === 'zh-Hans'), JSON.stringify(hans));
  // 字の表そのもの：重ならない・実際の zh の文は表の字を逆に含まない
  deepEqual(SIMPLIFIED_ONLY.filter((c) => TRADITIONAL_ONLY.includes(c)), []);
  ok(SIMPLIFIED_ONLY.length >= 80 && TRADITIONAL_ONLY.length >= 80);
  // ja は仮名があってよい（⑤で落とさない）・zh は漢字があってよい
  deepEqual(run().filter((x) => x.code === '⑤'), []);
});

test('(B)⑥ 通貨の言い切り：en に yen・de に JPY・es に yenes・ko に엔・th にเยน・vi に yên・zh に日元・円・通貨記号・コード', () => {
  const put = (lang, text) => withFile(lang, (f) => { f.json.ios.NSCameraUsageDescription = text; });
  const cases = [
    ['en', 'Uses the camera to scan price tags and menus, convert prices into yen, translate text, and take photos of products.'],
    ['de', 'Verwendet die Kamera zum Scannen von Preisschildern, zur Umrechnung in JPY und zum Fotografieren von Produkten.'],
    ['es', 'Usa la cámara para escanear etiquetas de precio y convertir los precios a yenes y traducir textos.'],
    ['ko', '카메라로 가격표를 인식하고 엔으로 환산하거나 번역하며 상품 사진을 찍는 데 사용합니다.'],
    ['th', 'ใช้กล้องสแกนป้ายราคาและเมนู แปลงราคาเป็นเยน แปลข้อความ และถ่ายรูปสินค้า'],
    ['vi', 'Dùng camera để quét nhãn giá và thực đơn, quy đổi giá sang yên Nhật, dịch văn bản và chụp ảnh sản phẩm.'],
    ['zh-Hans', '使用相机识别价签和菜单，换算成日元并进行翻译，也用于拍摄商品照片。'],
    ['zh-Hant', '使用相機掃描價格標籤與菜單，換算成日圓並進行翻譯，也可拍攝商品照片。'],
    ['fr', 'Utilise l’appareil photo pour scanner les étiquettes de prix, convertir les prix en € et traduire des textes.'],
    ['pt', 'Usa a câmera para ler etiquetas de preço e cardápios, converter os preços para USD e traduzir textos.'],
    ['it', 'Usa la fotocamera per leggere cartellini dei prezzi e menu, convertire i prezzi in ¥ e tradurre testi.'],
    ['id', 'Menggunakan kamera untuk memindai label harga dan menu, mengonversi harga ke rupiah dolar, menerjemahkan teks.'],
  ];
  for (const [lang, text] of cases) {
    ok(put(lang, text).some((x) => x.code === '⑥' && x.lang === lang), `${lang}: ${text}`);
  }
  // ja には通貨（円）があってよい（⑥は ja を見ない）
  deepEqual(run().filter((x) => x.code === '⑥'), []);
});

test('(B)⑦ 長さ・1文：長すぎる・短すぎる・2文', () => {
  const p = (lang, text) => withFile(lang, (f) => { f.json.ios.NSMicrophoneUsageDescription = text; });
  ok(p('en', 'Uses the microphone so that what you say can be translated. '.repeat(4).trim().replace(/\. /g, ', ').slice(0, 400)).some((x) => x.code === '⑦' && /長い/.test(x.message)));
  ok(p('ja', 'マイクを使用します'.repeat(12)).some((x) => x.code === '⑦' && /長い/.test(x.message)));
  ok(p('th', 'ใช้ไมโครโฟนเพื่อแปลสิ่งที่คุณพูด'.repeat(5)).some((x) => x.code === '⑦' && /長い/.test(x.message)));
  ok(p('fr', 'Micro.').some((x) => x.code === '⑦' && /短い/.test(x.message)));
  ok(p('fr', 'Utilise le micro pour traduire. Il sert aussi à autre chose.').some((x) => x.code === '⑦' && /1 文でない/.test(x.message)));
  ok(p('ko', '마이크를 사용합니다! 번역에 씁니다 여러 문장입니다').some((x) => x.code === '⑦' && /1 文でない/.test(x.message)));
  ok(p('zh-Hans', '使用麦克风。用于翻译您所说的内容').some((x) => x.code === '⑦' && /1 文でない/.test(x.message)));
  // 上限は実際の最長より大きく、2 倍未満（案）
  const longest = (l) => Math.max(...Object.values(FILES[l].json.ios).map((s) => [...s].length));
  for (const l of LANGS) {
    const max = LENGTH_LIMITS[l] ?? LENGTH_LIMITS.default;
    ok(longest(l) <= max && max < longest(l) * 2.5, `${l}: 最長 ${longest(l)}・上限 ${max}`);
  }
});

test('(B)⑧ 用語表：de の「値札」の訳（Preisschild）を外す・pt の「換算」の訳を外す', () => {
  const p = withFile('de', (f) => { f.json.ios.NSCameraUsageDescription = f.json.ios.NSCameraUsageDescription.replaceAll('Preisschildern', 'Etiketten'); });
  ok(p.some((x) => x.code === '⑧' && x.lang === 'de' && /値札/.test(x.message)), JSON.stringify(p));
  const q = withFile('pt', (f) => { f.json.ios.NSCameraUsageDescription = f.json.ios.NSCameraUsageDescription.replace('converter', 'trocar'); });
  ok(q.some((x) => x.code === '⑧' && x.lang === 'pt' && /換算/.test(x.message)), JSON.stringify(q));
  // 用語表を渡さなければ見ない（en・ko・zh-Hant は用語表のファイルが無い）
  deepEqual(run({ glossaries: {} }).filter((x) => x.code === '⑧'), []);
});

test('(B)⑨ 言語の取り違え：th に Latin だけ・ko に Latin だけ・zh に仮名だけ・別の言語と同じ文', () => {
  ok(codes(withFile('th', (f) => { f.json.ios.NSMicrophoneUsageDescription = 'Uses the microphone so that what you say can be translated.'; })).includes('⑨'));
  ok(codes(withFile('ko', (f) => { f.json.ios.NSMicrophoneUsageDescription = 'Uses the microphone so that what you say can be translated.'; })).includes('⑨'));
  ok(codes(withFile('zh-Hant', (f) => { f.json.ios.NSMicrophoneUsageDescription = 'Uses the microphone so that what you say can be translated.'; })).includes('⑨'));
  ok(codes(withFile('de', (f) => { f.json.ios.NSMicrophoneUsageDescription = 'Usa el micrófono para la entrada de voz, de modo que lo que dices pueda traducirse.'; })).includes('⑨'));
  // es の文を en の文にコピー
  const dup = withFile('es', (f) => { f.json.ios.NSCameraUsageDescription = FILES.en.json.ios.NSCameraUsageDescription; });
  ok(dup.some((x) => x.code === '⑨' && x.lang === 'es' && /en と同じ文/.test(x.message)), JSON.stringify(dup));
  // zh-Hans と zh-Hant の文が同じ（簡体字のコピー）
  const same = withFile('zh-Hant', (f) => { f.json.ios.NSMicrophoneUsageDescription = FILES['zh-Hans'].json.ios.NSMicrophoneUsageDescription; });
  ok(same.some((x) => x.code === '⑨' || x.code === '⑤'));
});

// ─── (C) app.json の引数から導く ────────────────────────────────────────────

function appWith(mutate) {
  const a = clone(APP_JSON);
  mutate(a.expo.plugins);
  return a;
}
const pluginArgs = (plugins, name) => plugins.find((p) => Array.isArray(p) && p[0] === name)[1];
/** app.json 全体を書き換えた版（元は変えない） */
function appWhole(mutate) {
  const a = clone(APP_JSON);
  mutate(a.expo);
  return a;
}

// ─── (B)⑩〜⑫ コードの用途・カレンダー・常時の位置情報（GX-17p 中②・中④） ────────────

test('(B)⑩ 用途の表：表から行を外す（converter.tsx・Pro+ の添付）と、コードの走査が名指しで落ちる（中②の穴：手書きの表から用途が漏れていた）', () => {
  // 旧い表（converter.tsx と添付の hook の行が無かった）を再現：コードの走査が、2つのファイルを指摘する
  const old = PERMISSION_USES.filter((u) => u.file !== CONVERTER && u.file !== ATTACH_HOOK);
  const p = usesCheck({ uses: old });
  ok(p.some((x) => x.code === '⑩' && x.key === PHOTO_KEY && x.message.includes(CONVERTER)), JSON.stringify(p));
  ok(p.some((x) => x.code === '⑩' && x.key === PHOTO_KEY && x.message.includes(ATTACH_HOOK)), JSON.stringify(p));
  deepEqual(usesCheck(), []);
  // 走査が見つけるファイルは、今のコードで写真・カメラを使う全部（表とは別に固定する）
  const filesOf = (label) => scanApiUses(SOURCES).filter((x) => x.rule.label.startsWith(label)).map((x) => x.file).sort();
  deepEqual(filesOf('写真ライブラリ'), [ATTACH_HOOK, CONVERTER, 'src/app/(tabs)/history/item-edit.tsx', 'src/app/(tabs)/index.tsx', 'src/app/(tabs)/translation.tsx'].sort());
  deepEqual(filesOf('カメラ'), [
    'src/app/(tabs)/history/item-edit.tsx',
    'src/app/(tabs)/index.tsx',
    'src/app/(tabs)/translation.tsx',
    'src/components/camera/CameraPreview.native.tsx',
    'src/components/live-text/LiveTranslationCamera.tsx',
  ].sort());
});

test('(B)⑩ 権限の API を使うファイルを足すと、表に無ければ落ちる（写真・カメラ・位置情報・マイク・音声認識・カレンダー）。コメントの中の名前は使いではない', () => {
  const add = (code) => withSources((s) => { s['src/hooks/use-zz-new.ts'] = code; });
  const cases = [
    ["import { launchImageLibraryAsync } from 'expo-image-picker';\nexport const f = () => launchImageLibraryAsync({});", PHOTO_KEY],
    ["import * as P from 'expo-image-picker';\nexport const f = () => P.launchCameraAsync({});", 'NSCameraUsageDescription'],
    ["import { CameraView } from 'expo-camera';\nexport const C = CameraView;", 'NSCameraUsageDescription'],
    ["export const f = async () => (await import('expo-location')).getCurrentPositionAsync();", 'NSLocationWhenInUseUsageDescription'],
    ["export const f = () => require('react-native-audio-api');", 'NSMicrophoneUsageDescription'],
    ["export const f = () => import('expo-speech-recognition');", 'NSSpeechRecognitionUsageDescription'],
    ["export const f = () => import('expo-calendar/legacy');", 'NSCalendarsUsageDescription'],
  ];
  for (const [code, key] of cases) {
    const p = add(code);
    ok(p.some((x) => x.code === '⑩' && x.key === key && x.message.includes('use-zz-new.ts')), `${key}: ${JSON.stringify(p)}`);
  }
  deepEqual(add("// launchImageLibraryAsync と launchCameraAsync と expo-camera\n/* launchImageLibraryAsync */\nexport const x = 1;"), []);
  deepEqual(stripComments("a // not removed mid-line\n// removed\n/* removed */b"), 'a // not removed mid-line\n\nb');
});

test('(B)⑩ 表の行のコードが消える・ファイルが動く・表の権限が app.json から消える・導いたキーに行が無い', () => {
  const gone = withSources((s) => editSource(s, CONVERTER, 'ImagePicker.launchImageLibraryAsync', 'ImagePicker.somethingElseAsync'));
  ok(gone.some((x) => x.code === '⑩' && x.message.includes(CONVERTER) && /launchImageLibraryAsync が無い/.test(x.message)), JSON.stringify(gone));
  const commentOnly = withSources((s) => editSource(s, CONVERTER, 'ImagePicker.launchImageLibraryAsync', '/* ImagePicker.launchImageLibraryAsync */ ImagePicker.somethingElseAsync'));
  ok(commentOnly.some((x) => x.code === '⑩' && x.message.includes(CONVERTER)), 'コメントの中だけの名前は、用途が残っているとは数えない');
  const moved = withSources((s) => { delete s[ATTACH_HOOK]; });
  ok(moved.some((x) => x.code === '⑩' && x.message.includes(`${ATTACH_HOOK} が無い`)), JSON.stringify(moved));
  const stale = usesCheck({ expectedKeys: EXPECTED_KEYS.filter((k) => k !== PHOTO_KEY) });
  ok(stale.some((x) => x.code === '⑩' && x.key === PHOTO_KEY && /導いた集合に無い/.test(x.message)), JSON.stringify(stale));
  const noRow = usesCheck({ uses: PERMISSION_USES.filter((u) => u.key !== 'NSMicrophoneUsageDescription') });
  ok(noRow.some((x) => x.code === '⑩' && x.key === 'NSMicrophoneUsageDescription' && /行が無い/.test(x.message)), JSON.stringify(noRow));
});

test('(B)⑩ 用途の語：13言語の写真・カメラの文から「記録」「添付」「写真の翻訳」「値札」「翻訳」「商品の写真」の語を外すと、その言語（だけ）で、その用途の数だけ落ちる', () => {
  const dropWord = (lang, key, concept) => {
    const stem = CONCEPTS[concept][lang][0];
    const sentence = STRINGS[lang][key].normalize('NFC');
    const re = new RegExp(stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
    ok(re.test(sentence), `${lang}/${concept}: 元の文に目印「${stem}」が無い`);
    return sentence.replace(re, '');
  };
  const plan = [
    [PHOTO_KEY, [['record-photo', 3], ['attachment', 1], ['photo-translate', 1]]],
    ['NSCameraUsageDescription', [['scan-price', 1], ['translate', 2], ['product-photo', 2]]],
  ];
  for (const lang of LANGS) {
    for (const [key, concepts] of plan) {
      for (const [concept, rows] of concepts) {
        if (CONCEPTS[concept][lang] === null) continue; // 既知の差（下の試験）
        const strings = { ...STRINGS, [lang]: { ...STRINGS[lang], [key]: dropWord(lang, key, concept) } };
        const p = usesCheck({ strings }).filter((x) => x.code === '⑩');
        equal(p.length, rows, `${lang}/${key}/${concept}: ${JSON.stringify(p)}`);
        ok(p.every((x) => x.lang === lang && x.key === key));
      }
    }
  }
});

test('(B)⑩ 用途の語の既知の差は1つだけ：ja のカメラの文に「商品の写真を撮る」が無い（12 言語には在る。直すのは Human の判断＝H-GX17p-1 と同じ）', () => {
  const gaps = Object.entries(CONCEPTS).flatMap(([c, t]) => Object.entries(t).filter(([, v]) => v === null).map(([l]) => `${c}/${l}`));
  deepEqual(gaps, ['product-photo/ja']);
  // 差のまま（ja に入ったら、CONCEPTS の null を外して目印を書く）
  ok(!/写真|撮/.test(FILES.ja.json.ios.NSCameraUsageDescription), 'ja のカメラの文に写真・撮影の語が入った：CONCEPTS の product-photo の ja を null から目印に替える');
  // 表に載る用途の語は全部 CONCEPTS にあり、全言語の目印がある（null は上の1つだけ）
  for (const u of PERMISSION_USES.filter((x) => x.concept)) {
    ok(CONCEPTS[u.concept], u.concept);
    for (const l of LANGS) ok(CONCEPTS[u.concept][l] === null || CONCEPTS[u.concept][l]?.length > 0, `${u.concept}/${l}`);
  }
});

test('(B)⑩ 写真ライブラリの選択は PHPicker のまま（編集・動画・ライブフォトを足すと落ちる）。自作のネイティブが権限の API を直に使うと落ちる', () => {
  const picker = (file, find, replace) => withSources((s) => editSource(s, file, find, replace));
  const a = picker(ATTACH_HOOK, 'allowsEditing: false', 'allowsEditing: true');
  ok(a.some((x) => x.code === '⑩' && x.message.includes(ATTACH_HOOK) && /allowsEditing: true/.test(x.message)), JSON.stringify(a));
  for (const kind of ["'videos'", "'livePhotos'"]) {
    const v = picker(CONVERTER, "mediaTypes: ['images']", `mediaTypes: ['images', ${kind}]`);
    ok(v.some((x) => x.code === '⑩' && x.message.includes(CONVERTER) && /動画・ライブフォト/.test(x.message)), `${kind}: ${JSON.stringify(v)}`);
  }
  // 今のコードは、写真ライブラリを選ぶ全部が画像だけと書いている（#149 の「確認が出ない」見込みの前提）
  for (const { file } of scanApiUses(SOURCES).filter((x) => x.rule.keys.includes(PHOTO_KEY))) {
    ok(stripComments(SOURCES[file]).includes("mediaTypes: ['images']"), `${file}: mediaTypes: ['images'] と書いていない`);
  }
  const native = (code) => withSources((s) => { s['modules/live-text/ios/ZzNew.swift'] = code; });
  for (const api of ['PHPhotoLibrary.shared()', 'CLLocationManager()', 'EKEventStore()', 'AVCaptureDevice.requestAccess(for: .video) { _ in }', 'SFSpeechRecognizer()']) {
    const p = native(`import Foundation\nfunc f() { _ = ${api} }\n`);
    ok(p.some((x) => x.code === '⑩' && x.message.includes('ZzNew.swift') && /自作のネイティブ/.test(x.message)), `${api}: ${JSON.stringify(p)}`);
  }
  deepEqual(native('// PHPhotoLibrary CLLocationManager\nfunc f() {}\n'), []);
});

test('(B)⑪ カレンダー：読む API・直に書く API・リマインダーの API・iOS 16 に限らない権限の要求を足すと、フルアクセスの文が無いので落ちる', () => {
  const addCall = (name, over = {}) => withSources((s) => editSource(s, DEVICE_SERVICES, 'const r = await Calendar.createEventInCalendarAsync({', `await Calendar.${name}([]);\n    const r = await Calendar.createEventInCalendarAsync({`), over);
  // 名前は一覧の定数でなくここに書く（定数から名前を外す壊し方でも落ちるように。定数が含むことも確かめる）
  const READ = ['getEventsAsync', 'getEventAsync', 'getCalendarsAsync', 'getDefaultCalendarAsync', 'getAttendeesForEventAsync', 'getSourcesAsync', 'getSourceAsync'];
  const WRITE = ['createEventAsync', 'updateEventAsync', 'deleteEventAsync', 'createCalendarAsync', 'updateCalendarAsync', 'deleteCalendarAsync', 'createAttendeeAsync', 'updateAttendeeAsync', 'deleteAttendeeAsync'];
  const REMINDER = ['getRemindersAsync', 'getReminderAsync', 'createReminderAsync', 'updateReminderAsync', 'deleteReminderAsync', 'requestRemindersPermissionsAsync', 'getRemindersPermissionsAsync'];
  for (const name of READ) ok(CALENDAR_READ_APIS.includes(name), `CALENDAR_READ_APIS に ${name} が無い`);
  for (const name of WRITE) ok(CALENDAR_DIRECT_WRITE_APIS.includes(name), `CALENDAR_DIRECT_WRITE_APIS に ${name} が無い`);
  for (const name of REMINDER) ok(REMINDER_APIS.includes(name), `REMINDER_APIS に ${name} が無い`);
  for (const name of [...READ, ...WRITE]) {
    const p = addCall(name);
    ok(p.some((x) => x.code === '⑪' && x.key === CALENDAR_FULL_ACCESS_KEY && x.message.includes(name)), `${name}: ${JSON.stringify(p)}`);
  }
  for (const name of REMINDER) {
    const p = addCall(name);
    ok(p.some((x) => x.code === '⑪' && /リマインダー/.test(x.message) && x.message.includes(name)), `${name}: ${JSON.stringify(p)}`);
  }
  // iOS 16 に限らない要求（iOS 17 以降の requestCalendarPermissionsAsync は requestFullAccessToEvents＝フルアクセス）
  const unguarded = withSources((s) => editSource(s, DEVICE_SERVICES, "if (Platform.OS === 'ios' && iosMajor() < 17) {", "if (Platform.OS === 'ios') {"));
  ok(unguarded.some((x) => x.code === '⑪' && /iOS 16 に限らない/.test(x.message)), JSON.stringify(unguarded));
  // 新しい形の API（legacy でない）は、読む API の一覧が無いので止める
  const next = withSources((s) => editSource(s, DEVICE_SERVICES, "await import('expo-calendar/legacy')", "await import('expo-calendar/next')"));
  ok(next.some((x) => x.code === '⑪' && /legacy でなく/.test(x.message)), JSON.stringify(next));
  const root = withSources((s) => editSource(s, DEVICE_SERVICES, "await import('expo-calendar/legacy')", "await import('expo-calendar')"));
  ok(root.some((x) => x.code === '⑪' && /legacy でなく/.test(x.message)), JSON.stringify(root));
});

test('(B)⑪ カレンダー：フルアクセスの文が導かれる設定（writeOnlyAccess:false）は、読む API を使う時だけ正しい。使わないのに有ると「要らない権限の文」で落ちる', () => {
  const fullApp = appWhole((expo) => { pluginArgs(expo.plugins, 'expo-calendar').writeOnlyAccess = false; });
  // 読まないのにフルアクセスの文がある
  const unneeded = run({ appJson: fullApp });
  ok(unneeded.some((x) => x.code === '⑪' && /要らない権限の文/.test(x.message)), JSON.stringify(unneeded));
  // 読む API を使い、フルアクセスの文が導かれる：⑪ は落ちない（②は文のファイルにキーが無いので落ちる＝文を足す）
  const used = withSources((s) => editSource(s, DEVICE_SERVICES, 'const r = await Calendar.createEventInCalendarAsync({', 'await Calendar.getEventsAsync([], new Date(), new Date());\n    const r = await Calendar.createEventInCalendarAsync({'), { appJson: fullApp });
  deepEqual(used.filter((x) => x.code === '⑪'), []);
  ok(used.some((x) => x.code === '②' && x.key === CALENDAR_FULL_ACCESS_KEY));
  // リマインダー：文字列にすると、使っていないのに「要らない」で落ちる
  const reminders = run({ appJson: appWhole((expo) => { pluginArgs(expo.plugins, 'expo-calendar').remindersPermission = 'リマインダーを使います'; }) });
  ok(reminders.some((x) => x.code === '⑪' && /リマインダーの API を使っていない/.test(x.message)), JSON.stringify(reminders));
  // 今の組み合わせ（書き込み専用・読む API なし）は通る
  deepEqual(run().filter((x) => x.code === '⑪'), []);
});

test('(B)⑫ 常時の位置情報：キー・plugin の引数・UIBackgroundModes・Android の権限・API・文のファイルのどれかに入ると落ちる（使っていなければ、文も無い）', () => {
  const loc = (mutate) => run({ appJson: appWhole((expo) => mutate(pluginArgs(expo.plugins, 'expo-location'), expo)) });
  const has = (p, re) => p.some((x) => x.code === '⑫' && re.test(x.message));
  // plugin の引数：文字列にする（常時の文を足す）・未指定にする（plugin の英語の既定のキーが Info.plist に入る）・true にする
  for (const name of ['locationAlwaysAndWhenInUsePermission', 'locationAlwaysPermission']) {
    ok(has(loc((a) => { a[name] = '常時、位置情報を使います'; }), /false でない/), `${name} 文字列`);
    ok(has(loc((a) => { delete a[name]; }), /未指定/), `${name} 未指定`);
  }
  ok(has(loc((a) => { a.isIosBackgroundLocationEnabled = true; }), /isIosBackgroundLocationEnabled が true/));
  ok(has(loc((a) => { a.isAndroidBackgroundLocationEnabled = true; }), /isAndroidBackgroundLocationEnabled が true/));
  // ios.infoPlist・android.permissions
  for (const key of ALWAYS_LOCATION_KEYS) {
    // plugin の引数が false のままなら、infoPlist の文は消される（効かない文）として②・infoPlist にあること自体を⑫で止める
    const dead = run({ appJson: appWhole((expo) => { expo.ios.infoPlist[key] = '常時、位置情報を使います'; }) });
    ok(has(dead, /ios.infoPlist に常時の位置情報のキーがある/) && dead.some((x) => x.code === '②' && /false で Info.plist から消される/.test(x.message)), `${key}: ${JSON.stringify(dead)}`);
    // plugin の引数を未指定にして infoPlist にだけ書く → 導いた集合に入る（⑫）
    const derived = run({ appJson: appWhole((expo) => {
      const args = pluginArgs(expo.plugins, 'expo-location');
      delete args.locationAlwaysAndWhenInUsePermission;
      delete args.locationAlwaysPermission;
      expo.ios.infoPlist[key] = '常時、位置情報を使います';
    }) });
    ok(has(derived, /app.json から導かれる/), `${key}: ${JSON.stringify(derived)}`);
  }
  ok(has(run({ appJson: appWhole((expo) => { expo.ios.infoPlist.UIBackgroundModes = ['location']; }) }), /UIBackgroundModes/));
  deepEqual(run({ appJson: appWhole((expo) => { expo.ios.infoPlist.UIBackgroundModes = ['audio']; }) }).filter((x) => x.code === '⑫'), []);
  ok(has(run({ appJson: appWhole((expo) => { expo.android.permissions.push('android.permission.ACCESS_BACKGROUND_LOCATION'); }) }), /バックグラウンドの位置情報/));
  // 文のファイルに常時のキーがある
  for (const key of ALWAYS_LOCATION_KEYS) {
    const p = withFile('de', (f) => { f.json.ios[key] = 'Verwendet den Standort auch im Hintergrund.'; });
    ok(p.some((x) => x.code === '⑫' && x.lang === 'de' && x.key === key), `${key}: ${JSON.stringify(p)}`);
  }
  // コードの API・expo-task-manager・ネイティブ
  const BACKGROUND = [
    'requestBackgroundPermissionsAsync', 'getBackgroundPermissionsAsync', 'useBackgroundPermissions', 'isBackgroundLocationAvailableAsync', 'startLocationUpdatesAsync',
    'stopLocationUpdatesAsync', 'hasStartedLocationUpdatesAsync', 'startGeofencingAsync', 'stopGeofencingAsync', 'hasStartedGeofencingAsync',
    'allowsBackgroundLocationUpdates', 'requestAlwaysAuthorization', 'showsBackgroundLocationIndicator',
  ];
  for (const api of BACKGROUND) ok(BACKGROUND_LOCATION_APIS.includes(api), `BACKGROUND_LOCATION_APIS に ${api} が無い`);
  for (const api of BACKGROUND) {
    const p = withSources((s) => editSource(s, DEVICE_SERVICES, 'const perm = await Location.requestForegroundPermissionsAsync();', `const perm = await Location.requestForegroundPermissionsAsync();\n    await Location.${api}();`));
    ok(has(p, new RegExp(api)), `${api}: ${JSON.stringify(p)}`);
  }
  ok(has(withSources((s) => { s['src/lib/zz-task.ts'] = "import * as TaskManager from 'expo-task-manager';\nexport const t = TaskManager;"; }), /expo-task-manager/));
  ok(has(withSources((s) => { s['modules/live-text/ios/ZzNew.swift'] = 'func f() { manager.allowsBackgroundLocationUpdates = true }\n'; }), /allowsBackgroundLocationUpdates/));
  // 今は、どれも無い
  deepEqual(run().filter((x) => x.code === '⑫'), []);
});

test('(C) app.json の権限の引数が false になる・増える・文が変わる・知らない引数が足される時に落ちる', () => {
  // false になった（locationWhenInUsePermission）→ キーが集合から消え、文のファイルのキーが余る
  const off = run({ appJson: appWith((pl) => { pluginArgs(pl, 'expo-location').locationWhenInUsePermission = false; }) });
  ok(off.some((x) => x.code === '②' && x.key === 'NSLocationWhenInUseUsageDescription'), JSON.stringify(off));
  // 引数が増えた（expo-camera に microphonePermission の文字列）→ NSMicrophoneUsageDescription に別の文が当たる
  const add = run({ appJson: appWith((pl) => { pluginArgs(pl, 'expo-camera').microphonePermission = 'x'.repeat(30); }) });
  ok(add.some((x) => x.code === '②' && /NSMicrophoneUsageDescription/.test(x.message)), JSON.stringify(add));
  // 新しい権限（expo-contacts など）→ 文のファイルに無いキー
  const newPlugin = run({ appJson: appWith((pl) => { pl.push(['expo-contacts', { contactsPermission: '連絡先を使います' }]); }) });
  ok(newPlugin.some((x) => x.code === '②' && /expo-contacts/.test(x.message)), JSON.stringify(newPlugin));
  // 日本語の文が変わった（app.json だけ変えて ja.json を直し忘れ）→ ④
  const changed = run({ appJson: appWith((pl) => { pluginArgs(pl, 'expo-speech-recognition').microphonePermission += '。'; }) });
  deepEqual(changed.map((x) => [x.code, x.lang, x.key]), [['④', 'ja', 'NSMicrophoneUsageDescription']]);
  // calendar：writeOnlyAccess が false になると、WriteOnly のキーは消え、FullAccess のキーが増える
  const full = run({ appJson: appWith((pl) => { pluginArgs(pl, 'expo-calendar').writeOnlyAccess = false; }) });
  ok(full.some((x) => x.code === '②' && x.key === 'NSCalendarsWriteOnlyAccessUsageDescription'));
  ok(full.some((x) => x.code === '②' && x.key === 'NSCalendarsFullAccessUsageDescription'));
  // 文字列でない引数（false・配列）は見ない（audio-api の androidPermissions は配列）
  deepEqual(deriveExpectedStrings(APP_JSON).problems, []);
});

test('(C) ios.infoPlist に直に NS…UsageDescription を足すと、キーの集合に入り、文のファイルに無ければ落ちる（中④ (a)：plugin の引数だけを見ていた穴）', () => {
  const withPlist = (mutate) => appWhole((expo) => mutate(expo.ios.infoPlist, expo));
  // 連絡先の文を infoPlist に直に書く → 導いた集合に入り、13言語の文のファイルに無い（②）・用途の表にも無い（⑩）
  const contacts = run({ appJson: withPlist((p) => { p.NSContactsUsageDescription = '連絡先を使います'; }) });
  equal(contacts.filter((x) => x.code === '②' && x.key === 'NSContactsUsageDescription').length, LANGS.length, JSON.stringify(contacts));
  ok(contacts.some((x) => x.code === '⑩' && x.key === 'NSContactsUsageDescription'));
  // 導く関数：plugin の引数に無いキーが入る・NS…UsageDescription でないキーは見ない（ITSAppUsesNonExemptEncryption など）
  const derived = deriveExpectedStrings(withPlist((p) => { p.NSContactsUsageDescription = '連絡先を使います'; p.NSFaceIDUsageDescription = '顔認証を使います'; p.CFBundleDisplayName = 'x'; }));
  equal(derived.strings.NSContactsUsageDescription, '連絡先を使います');
  equal(derived.strings.NSFaceIDUsageDescription, '顔認証を使います');
  equal(Object.hasOwn(derived.strings, 'CFBundleDisplayName'), false);
  equal(Object.hasOwn(derived.strings, 'ITSAppUsesNonExemptEncryption'), false);
  deepEqual(derived.problems, []);
  // 文字列でない・空
  for (const v of [false, 1, '', '  ', null, ['a']]) {
    const d = deriveExpectedStrings(withPlist((p) => { p.NSContactsUsageDescription = v; }));
    ok(d.problems.some((m) => /NSContactsUsageDescription が文字列でない/.test(m)), JSON.stringify(v));
    equal(Object.hasOwn(d.strings, 'NSContactsUsageDescription'), false);
  }
  // plugin の引数と同じキー：同じ文なら問題なし・別の文なら（plugin が勝つので infoPlist の文は効かない）問題
  const same = deriveExpectedStrings(withPlist((p) => { p.NSCameraUsageDescription = APP_JSON.expo.plugins.find((x) => Array.isArray(x) && x[0] === 'expo-camera')[1].cameraPermission; }));
  deepEqual(same.problems, []);
  const diff = deriveExpectedStrings(withPlist((p) => { p.NSCameraUsageDescription = '別の文'; }));
  ok(diff.problems.some((m) => /NSCameraUsageDescription が plugin の引数と ios.infoPlist で別の文/.test(m)), JSON.stringify(diff));
  equal(diff.strings.NSCameraUsageDescription, 'カメラで値札やメニューを読み取り、円換算や翻訳に使用します', 'plugin の引数が勝つ');
  // plugin の引数が false のキーは Info.plist から消される → infoPlist に書いても効かない
  const dead = deriveExpectedStrings(appWhole((expo) => {
    pluginArgs(expo.plugins, 'expo-location').locationWhenInUsePermission = false;
    expo.ios.infoPlist.NSLocationWhenInUseUsageDescription = '位置情報を使います';
  }));
  ok(dead.problems.some((m) => /NSLocationWhenInUseUsageDescription は、plugin の引数 false で Info.plist から消される/.test(m)), JSON.stringify(dead));
  equal(Object.hasOwn(dead.strings, 'NSLocationWhenInUseUsageDescription'), false);
  // 検査の全体でも落ちる（導く時の問題は②で報告する）
  ok(codes(run({ appJson: withPlist((p) => { p.NSCameraUsageDescription = '別の文'; }) })).includes('②'));
  // 今の app.json の infoPlist には、権限の文が無い（plugin の引数だけ）
  deepEqual(Object.keys(APP_JSON.expo.ios.infoPlist).filter((k) => /^NS.+UsageDescription$/.test(k)), []);
});

test('(C) app.config.js は ios.infoPlist に権限の文を足さない（足すと、app.json だけを見る検査の外になる）。plugin の引数も足さない', () => {
  const cfg = read('app.config.js');
  ok(!/NS[A-Za-z]+UsageDescription/.test(cfg), 'app.config.js に NS…UsageDescription がある：検査の入力（app.json）に入れるか、解決後の設定を検査に入れる');
  ok(!/\b(?:camera|photos|microphone|speechRecognition|locationWhenInUse|calendar)Permission\b/.test(cfg));
});

// ─── (D) 引数→キーの対応表が、入っている plugin の実装と合っている ─────────────────

test('(D) 引数→キーの対応表は、node_modules の plugin の実装に書いてある対応と同じ', () => {
  const src = {
    'expo-camera': read('node_modules', 'expo-camera', 'plugin', 'build', 'withCamera.js'),
    'expo-image-picker': read('node_modules', 'expo-image-picker', 'plugin', 'build', 'withImagePicker.js'),
    'expo-location': read('node_modules', 'expo-location', 'plugin', 'build', 'withLocation.js'),
    'expo-calendar': read('node_modules', 'expo-calendar', 'plugin', 'build', 'withCalendar.js'),
    'expo-speech-recognition': read('node_modules', 'expo-speech-recognition', 'app.plugin.js'),
  };
  const pairs = [
    ['expo-camera', 'cameraPermission', 'NSCameraUsageDescription'],
    ['expo-camera', 'microphonePermission', 'NSMicrophoneUsageDescription'],
    ['expo-image-picker', 'photosPermission', 'NSPhotoLibraryUsageDescription'],
    ['expo-image-picker', 'cameraPermission', 'NSCameraUsageDescription'],
    ['expo-image-picker', 'microphonePermission', 'NSMicrophoneUsageDescription'],
    ['expo-location', 'locationWhenInUsePermission', 'NSLocationWhenInUseUsageDescription'],
    ['expo-location', 'locationAlwaysAndWhenInUsePermission', 'NSLocationAlwaysAndWhenInUseUsageDescription'],
    ['expo-location', 'locationAlwaysPermission', 'NSLocationAlwaysUsageDescription'],
    ['expo-location', 'motionUsagePermission', 'NSMotionUsageDescription'],
    ['expo-calendar', 'calendarPermission', 'NSCalendarsUsageDescription'],
    ['expo-calendar', 'writeOnlyCalendarPermission', 'NSCalendarsWriteOnlyAccessUsageDescription'],
    ['expo-speech-recognition', 'microphonePermission', 'NSMicrophoneUsageDescription'],
    ['expo-speech-recognition', 'speechRecognitionPermission', 'NSSpeechRecognitionUsageDescription'],
  ];
  const wo = { writeOnlyAccess: true };
  for (const [plugin, arg, key] of pairs) {
    ok(permissionKeysFor(plugin, arg, wo)?.includes(key), `${plugin}.${arg} → ${key}（対応表）`);
    // 実装：「<キー>: <引数>」（createPermissionsPlugin の対）か、speech-recognition の「<キー> =\n props?.<引数>」
    const direct = new RegExp(`${key}:\\s*${arg}\\b`).test(src[plugin]);
    const speech = new RegExp(`${key}\\s*=\\s*props\\?\\.${arg}\\b`).test(src[plugin]);
    ok(direct || speech, `${plugin}: 実装に ${key} ← ${arg} が無い`);
  }
  // 知らない引数は null（対応表に無い）・calendar は writeOnlyAccess で変わる
  equal(permissionKeysFor('expo-camera', 'barcodePermission', {}), null);
  deepEqual(permissionKeysFor('expo-calendar', 'calendarPermission', { writeOnlyAccess: false }), ['NSCalendarsUsageDescription', 'NSCalendarsFullAccessUsageDescription']);
  deepEqual(permissionKeysFor('expo-calendar', 'writeOnlyCalendarPermission', { writeOnlyAccess: false }), []);
  // calendar の実装の分岐（writeOnlyAccess）が、この対応と同じ
  ok(/writeOnlyAccess\s*\?\s*\{\s*NSCalendarsWriteOnlyAccessUsageDescription/.test(src['expo-calendar']));
  ok(/NSCalendarsFullAccessUsageDescription:\s*calendarPermission/.test(src['expo-calendar']));
});

test('(D) expo-calendar（legacy）の関数は全部、読む・直に書く・リマインダー・権限・画面を開く のどれかに分けてある（足された関数を黙って見逃さない）', () => {
  const dts = read('node_modules', 'expo-calendar', 'build', 'legacy', 'Calendar.d.ts');
  const fns = [...dts.matchAll(/export declare function (\w+)/g)].map((m) => m[1]).sort();
  ok(fns.length >= 25, `関数が読めていない：${fns.length}`);
  const UI = ['createEventInCalendarAsync', 'editEventInCalendarAsync', 'openEventInCalendarAsync', 'openEventInCalendar']; // OS の画面を開く（読む・書くは利用者が画面で行う）
  const PERMISSION = ['getCalendarPermissionsAsync', 'requestCalendarPermissionsAsync', 'requestPermissionsAsync', 'isAvailableAsync'];
  const known = new Set([...CALENDAR_READ_APIS, ...CALENDAR_DIRECT_WRITE_APIS, ...REMINDER_APIS, ...UI, ...PERMISSION]);
  deepEqual(fns.filter((f) => !known.has(f)), [], '分類に無い関数：permission-uses-core.mjs の一覧に足す（読む＝フルアクセスが要る側へ）');
  // 逆：一覧にある名前は実在する（綴りの間違いで、検査が空振りしない）
  deepEqual([...known].filter((f) => !fns.includes(f)).sort(), [], '一覧にあって実在しない関数');
  // iOS 17 以降の権限の要求は「フルアクセス」＝キー NSCalendarsFullAccessUsageDescription（実装の読み）
  const req = read('node_modules', 'expo-calendar', 'ios', 'Requesters', 'CalendarPermissionsRequester.swift');
  ok(/requestFullAccessToEvents/.test(req) && /NSCalendarsFullAccessUsageDescription/.test(req));
});

test('(D) expo-location の「バックグラウンド・常時」の関数は、全部、常時の位置情報の API の一覧に入っている', () => {
  const dts = read('node_modules', 'expo-location', 'build', 'Location.d.ts');
  const fns = [...dts.matchAll(/export declare (?:function|const) (\w+)/g)].map((m) => m[1]);
  ok(fns.length >= 20, `関数が読めていない：${fns.length}`);
  const background = fns.filter((f) => /Background|LocationUpdates|Geofencing/.test(f));
  ok(background.length >= 8, background.join(','));
  deepEqual(background.filter((f) => !BACKGROUND_LOCATION_APIS.includes(f)), [], '一覧に足す');
  // plugin：引数が未指定だと英語の既定のキーが入る・isIosBackgroundLocationEnabled が UIBackgroundModes に location を足す（実装の読み）
  const plugin = read('node_modules', 'expo-location', 'plugin', 'build', 'withLocation.js');
  ok(/NSLocationAlwaysAndWhenInUseUsageDescription: LOCATION_USAGE/.test(plugin) && /NSLocationAlwaysUsageDescription: LOCATION_USAGE/.test(plugin));
  ok(/UIBackgroundModes/.test(plugin) && /isIosBackgroundLocationEnabled/.test(plugin) && /ACCESS_BACKGROUND_LOCATION/.test(plugin));
});

// ─── (E) 文に書いた用途が、実際のコードに在る ─────────────────────────────────

/** 用途の表は `scripts/i18n/permission-uses-core.mjs` の PERMISSION_USES（検査の CLI と同じ表）。コードの走査・用途の語の対応は (B)⑩ が固定する */

test('(E) 文に書いた用途のコードが実際にある（用途が消えたら、文を見直す）。導いたキーごとに用途がある', () => {
  const { strings } = deriveExpectedStrings(APP_JSON);
  for (const key of Object.keys(strings)) ok(PERMISSION_USES.some((u) => u.key === key), `${key}: 用途の表に無い`);
  for (const { key, use, file, needle } of PERMISSION_USES) {
    ok(read(...file.split('/')).includes(needle), `${key}「${use}」: ${file} に ${needle} が無い`);
  }
  // 表の行は重複しない（同じキー・ファイル・用途）
  const ids = PERMISSION_USES.map((u) => `${u.key}|${u.file}|${u.use}`);
  equal(new Set(ids).size, ids.length);
});

test('(E) 写真・カメラの用途は、文に書いた用途の全部（写真：記録の写真×3・写真の翻訳・Pro+ の添付／カメラ：値札・翻訳×2・商品の写真×2）', () => {
  const rows = (key) => PERMISSION_USES.filter((u) => u.key === key).map((u) => `${u.concept}:${u.file}`).sort();
  deepEqual(rows(PHOTO_KEY), [
    'attachment:src/hooks/use-attachment-image-add.ts',
    'photo-translate:src/app/(tabs)/translation.tsx',
    'record-photo:src/app/(tabs)/converter.tsx',
    'record-photo:src/app/(tabs)/history/item-edit.tsx',
    'record-photo:src/app/(tabs)/index.tsx',
  ]);
  deepEqual(rows('NSCameraUsageDescription'), [
    'product-photo:src/app/(tabs)/history/item-edit.tsx',
    'product-photo:src/app/(tabs)/index.tsx',
    'scan-price:src/components/camera/CameraPreview.native.tsx',
    'translate:src/app/(tabs)/translation.tsx',
    'translate:src/components/live-text/LiveTranslationCamera.tsx',
  ]);
});

test('(E) 文に書いていない権限の API を、アプリのコードが使っていない（連絡先・メディアライブラリへの保存・通知・生体認証・センサー・追跡）', () => {
  const FORBIDDEN = [
    'expo-contacts', 'expo-media-library', 'expo-notifications', 'expo-local-authentication', 'expo-sensors', 'expo-tracking-transparency',
    'expo-av', 'expo-audio', 'expo-video', 'expo-brightness', 'expo-battery', 'react-native-health', 'react-native-ble-plx', 'react-native-nfc-manager',
  ];
  const walk = (dir, out = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, out);
      else if (/\.(ts|tsx)$/.test(e.name)) out.push(full);
    }
    return out;
  };
  const hits = [];
  for (const f of walk(path.join(ROOT, 'src'))) {
    const text = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const name of FORBIDDEN) if (new RegExp(`from '${name}'|require\\('${name}'\\)|import\\('${name}'\\)`).test(text)) hits.push(`${path.relative(ROOT, f)}: ${name}`);
  }
  deepEqual(hits, []);
  // 依存に、この文のファイルが扱わない権限の packages が足されていない
  const deps = Object.keys(JSON.parse(read('package.json')).dependencies);
  for (const name of FORBIDDEN) ok(!deps.includes(name), `${name} が dependencies にある（権限の文を足す）`);
});
