/**
 * iOS の権限の理由の文（13 言語）の試験（GX-17p・2026-12-04）。
 * 中身の検査は `scripts/i18n/permission-strings-core.mjs`（純粋な関数）。ここでは次を固定する。
 *   (A) 実際の `locales/ios/*.json` と `app.json` が、検査を全部通る（検査の CLI も終了コード 0）。ja は app.json の文と1字も違わない
 *   (B) 検査の各項目①〜⑨が、対応する壊し方（ファイルを消す・キーを消す・ja を1字変える・fr に仮名・zh-Hant に簡体字・en に yen …）で落ちる
 *   (C) app.json の引数が増えた・false になった・文が変わった時に落ちる（キーの集合は app.json から導く）
 *   (D) 引数→キーの対応表が、入っている plugin の実装（node_modules）と合っている
 *   (E) 文に書いた用途が、実際のコードに在る（用途が消えたら文を見直す）。文に書いていない権限の API を、コードが使っていない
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
import {
  checkPermissionStrings,
  deriveExpectedStrings,
  IOS_LOCALE_DIR,
  LENGTH_LIMITS,
  permissionKeysFor,
  SIMPLIFIED_ONLY,
  TRADITIONAL_ONLY,
} from '../../scripts/i18n/permission-strings-core.mjs';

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

const run = (over = {}) =>
  checkPermissionStrings({ langs: LANGS, files: FILES, appJson: APP_JSON, extraFiles: [], glossaries: GLOSSARIES, checkGlossary, ...over });
const codes = (problems) => [...new Set(problems.map((p) => p.code))].sort();
/** 文のファイルを書き換えた版（元は変えない）で検査し、問題の一覧を返す */
function withFile(lang, mutate, over = {}) {
  const files = clone(FILES);
  mutate(files[lang]);
  return run({ files, ...over });
}

// ─── (A) 実際のファイル ──────────────────────────────────────────────────

test('(A) 13 言語・7 キー：実際の文のファイルと app.json が、検査の全項目（①〜⑨）を通る', (t) => {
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
  t.diagnostic(`言語 ${LANGS.length}・キー ${Object.keys(strings).length}・文 ${LANGS.length * Object.keys(strings).length}・用語表 ${Object.keys(GLOSSARIES).length}言語`);
});

test('(A) ja は app.json の日本語の文と1字も違わない（今の利用者に見える文を変えない）', () => {
  const { strings } = deriveExpectedStrings(APP_JSON);
  equal(FILES.ja.json.ios.NSCameraUsageDescription, 'カメラで値札やメニューを読み取り、円換算や翻訳に使用します');
  for (const [key, ja] of Object.entries(strings)) equal(FILES.ja.json.ios[key], ja, key);
  // app.json 側の文そのものも固定（「円換算」を変える時は Human の決定（H-GX17p-1）。変える時はここも）
  equal(APP_JSON.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-camera')[1].cameraPermission, 'カメラで値札やメニューを読み取り、円換算や翻訳に使用します');
});

test('(A) 検査の CLI（scripts/i18n/check-permission-strings.mjs）が終了コード 0', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'i18n', 'check-permission-strings.mjs')], { cwd: ROOT, encoding: 'utf8' });
  equal(r.status, 0, r.stdout + r.stderr);
  ok(/合格（①〜⑨）/.test(r.stdout), r.stdout);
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

// ─── (E) 文に書いた用途が、実際のコードに在る ─────────────────────────────────

/** [キー, 文に書いた用途, コードのファイル, そのファイルにある呼び出し] */
const USES = [
  ['NSCameraUsageDescription', '値札・メニューを読み取る（ライブのカメラ）', 'src/components/camera/CameraPreview.native.tsx', 'CameraView'],
  ['NSCameraUsageDescription', '翻訳（ライブ翻訳のカメラ）', 'src/components/live-text/LiveTranslationCamera.tsx', 'CameraView'],
  ['NSCameraUsageDescription', '商品の写真を撮る（撮影）', 'src/app/(tabs)/index.tsx', 'launchCameraAsync'],
  ['NSCameraUsageDescription', '商品の写真を撮る（記録の編集）', 'src/app/(tabs)/history/item-edit.tsx', 'launchCameraAsync'],
  ['NSCameraUsageDescription', '写真の文章を翻訳（撮影）', 'src/app/(tabs)/translation.tsx', 'launchCameraAsync'],
  ['NSPhotoLibraryUsageDescription', '写真の画像を買い物候補に紐付ける', 'src/app/(tabs)/index.tsx', 'launchImageLibraryAsync'],
  ['NSPhotoLibraryUsageDescription', '記録に写真を付ける', 'src/app/(tabs)/history/item-edit.tsx', 'launchImageLibraryAsync'],
  ['NSPhotoLibraryUsageDescription', '写真の文章を翻訳', 'src/app/(tabs)/translation.tsx', 'launchImageLibraryAsync'],
  ['NSMicrophoneUsageDescription', '話した内容を翻訳（音声入力）', 'src/lib/speech-recognition-service.ts', 'requestPermissionsAsync'],
  ['NSMicrophoneUsageDescription', '話した内容を翻訳（リアルタイム音声の取り込み）', 'src/lib/ai/voice-audio.native.ts', 'AudioRecorder'],
  ['NSSpeechRecognitionUsageDescription', '話した内容を文字にして翻訳', 'src/lib/speech-recognition-service.ts', 'requestPermissionsAsync'],
  ['NSLocationWhenInUseUsageDescription', '買い物マップで今の場所からの距離・買った場所の記録', 'src/lib/proplus/device-services.ts', 'requestForegroundPermissionsAsync'],
  ['NSLocationWhenInUseUsageDescription', '現在地を出す画面（買い物マップ）', 'src/app/proplus/map.tsx', 'getCurrentLocation'],
  ['NSLocationWhenInUseUsageDescription', '買った場所を記録する画面', 'src/hooks/use-place-location.ts', 'getCurrentLocation'],
  ['NSCalendarsWriteOnlyAccessUsageDescription', '旅行の予定をカレンダーへ追加', 'src/lib/proplus/device-services.ts', 'createEventInCalendarAsync'],
  ['NSCalendarsUsageDescription', '旅行の予定をカレンダーへ追加（iOS 16 は権限の確認）', 'src/lib/proplus/device-services.ts', 'requestCalendarPermissionsAsync'],
];

test('(E) 文に書いた用途のコードが実際にある（用途が消えたら、文を見直す）', () => {
  const { strings } = deriveExpectedStrings(APP_JSON);
  for (const key of Object.keys(strings)) ok(USES.some((u) => u[0] === key), `${key}: 用途の表に無い`);
  for (const [key, use, file, needle] of USES) {
    ok(read(...file.split('/')).includes(needle), `${key}「${use}」: ${file} に ${needle} が無い`);
  }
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
