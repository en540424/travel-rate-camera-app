/**
 * GX-17p（iOS の権限の理由の文・13 言語）の変異テスト。実行：`node scripts/gx17p-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 *
 * 実ファイル（文のファイル・app.json・検査の中身）を1か所ずつ壊し、試験が**落ちる**ことを確かめる。壊した物は成功・失敗・中断のどれでも元へ戻す
 * （戻した後に中身が同じかも確かめる）。git は使わない。1本ずつ流す（同じ木で2本を同時に流さない）。
 * 壊し方の種類：edit＝文字列を1か所だけ置き換える（find がちょうど1回なければ当てない＝終了コード 3）／remove＝ファイルを消す／create＝余分なファイルを足す。
 * 他の gx18-* の変異テストとは別の走らせ方（ファイルを消す・足す壊し方が要るため。`scripts/lib/gx18-mutation-runner.mjs` は置き換えだけ）。
 * 終了コード：0＝全部落ちた／1＝生き残りあり／2＝壊す前の試験が通らない／3＝変異が当たらない。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const L = (lang) => `locales/ios/${lang}.json`;
const CORE = 'scripts/i18n/permission-strings-core.mjs';
const APP = 'app.json';

const TESTS = ['src/i18n/permission-strings.test.mjs', 'src/i18n/permission-strings-wiring.test.mjs'].filter((t) => fs.existsSync(path.join(ROOT, t)));

const longMic = `Uses the microphone ${'so that what you say can be translated, '.repeat(6)}ok.`;
const enCamera = 'Uses the camera to scan price tags and menus, convert prices into your own currency, translate text, and take photos of products.';
const esCamera = 'Usa la cámara para escanear etiquetas de precio y menús, convertir los precios a tu moneda, traducir textos y fotografiar productos.';
const thMic = 'ใช้ไมโครโฟนสำหรับป้อนด้วยเสียง เพื่อแปลสิ่งที่คุณพูด';
const hansMic = '使用麦克风进行语音输入，以便翻译您所说的内容。';
const hantMic = '使用麥克風進行語音輸入，以便翻譯您所說的內容。';

const MUTANTS = [
  // ① ファイル・JSON・形
  { id: 'P-01 ① fr.json を消す', op: 'remove', file: L('fr') },
  { id: 'P-02 ① ja.json を消す', op: 'remove', file: L('ja') },
  { id: 'P-03 ① zh-Hant.json を消す', op: 'remove', file: L('zh-Hant') },
  { id: 'P-04 ① 13言語以外のファイル（ru.json）を足す', op: 'create', file: L('ru'), content: '{ "ios": {} }\n' },
  { id: 'P-05 ① en.json の最上位に ios 以外のキー（Android へ漏れる）', op: 'edit', file: L('en'), find: '{\n  "ios": {', replace: '{\n  "NSCameraUsageDescription": "x",\n  "ios": {' },
  { id: 'P-06 ① ko.json の JSON が壊れる（閉じ括弧が無い）', op: 'edit', file: L('ko'), find: '  }\n}\n', replace: '  }\n' },
  // ② キーの集合
  { id: 'P-07 ② de.json からキー（NSCalendarsUsageDescription）を1つ消す', op: 'edit', file: L('de'), find: ',\n    "NSCalendarsUsageDescription": "Wird verwendet, um deinen Reiseplan dem von dir gewählten Kalender hinzuzufügen."\n  }', replace: '\n  }' },
  { id: 'P-08 ② es.json に余分なキー（NSContactsUsageDescription）', op: 'edit', file: L('es'), find: '    "NSMicrophoneUsageDescription":', replace: '    "NSContactsUsageDescription": "Usa los contactos para elegir a quién enviar un mensaje.",\n    "NSMicrophoneUsageDescription":' },
  // ④ ja
  { id: 'P-09 ④ ja の「円換算」を1字変える（円測算）', op: 'edit', file: L('ja'), find: '円換算や翻訳に使用します', replace: '円測算や翻訳に使用します' },
  { id: 'P-10 ④ ja のカレンダーの文の末尾の1字を落とす', op: 'edit', file: L('ja'), find: '選んだカレンダーへ追加するために使用します"\n  }', replace: '選んだカレンダーへ追加するために使用し"\n  }' },
  // ⑤ 文字
  { id: 'P-11 ⑤ fr に仮名を入れる', op: 'edit', file: L('fr'), find: 'étiquettes de prix', replace: 'étiquettes あ de prix' },
  { id: 'P-12 ⑤ ko に漢字を入れる', op: 'edit', file: L('ko'), find: '카메라로 가격표와 메뉴를', replace: '카메라로 價格표와 메뉴를' },
  { id: 'P-13 ⑤ zh-Hant に簡体字（價格標籤→价格标签）', op: 'edit', file: L('zh-Hant'), find: '價格標籤', replace: '价格标签' },
  { id: 'P-14 ⑤ zh-Hans に繁体字（价签→價籤）', op: 'edit', file: L('zh-Hans'), find: '价签', replace: '價籤' },
  { id: 'P-15 ⑤ zh-Hant の文を zh-Hans の文へ取り違える（簡体字）', op: 'edit', file: L('zh-Hant'), find: hantMic, replace: hansMic },
  // ⑥ 通貨の言い切り
  { id: 'P-16 ⑥ en に yen', op: 'edit', file: L('en'), find: 'into your own currency', replace: 'into yen' },
  { id: 'P-17 ⑥ de に JPY', op: 'edit', file: L('de'), find: 'Preise in deine Währung', replace: 'Preise in JPY' },
  { id: 'P-18 ⑥ zh-Hans に日元', op: 'edit', file: L('zh-Hans'), find: '换算成您自己的货币', replace: '换算成日元' },
  // ③ 値の形
  { id: 'P-19 ③ th に差し込みの残り {currency}', op: 'edit', file: L('th'), find: 'ใช้กล้องสแกน', replace: 'ใช้กล้อง{currency}สแกน' },
  { id: 'P-20 ③ pt の文の先頭に空白', op: 'edit', file: L('pt'), find: '"Usa a câmera para ler', replace: '" Usa a câmera para ler' },
  { id: 'P-21 ③ vi のマイクの文が空', op: 'edit', file: L('vi'), find: '"Dùng micrô để nhập bằng giọng nói, giúp dịch những gì bạn nói."', replace: '""' },
  { id: 'P-22 ③ it に制御文字（\\u0007）', op: 'edit', file: L('it'), find: 'Usa il microfono per', replace: 'Usa il\\u0007microfono per' },
  { id: 'P-23 ③ id に二重引用符', op: 'edit', file: L('id'), find: 'memindai label harga', replace: 'memindai \\"label harga\\"' },
  // ⑦ 長さ・1文
  { id: 'P-24 ⑦ en の文が長すぎる', op: 'edit', file: L('en'), find: 'Uses the microphone for voice input, so that what you say can be translated.', replace: longMic },
  { id: 'P-25 ⑦ fr の文が2文', op: 'edit', file: L('fr'), find: 'photographier des produits."', replace: 'photographier des produits. Autre phrase."' },
  // ⑧ 用語表・⑨ 取り違え
  { id: 'P-26 ⑧ de の「Preisschild」を別の語へ', op: 'edit', file: L('de'), find: 'Scannen von Preisschildern', replace: 'Scannen von Etiketten' },
  { id: 'P-27 ⑨ es のカメラの文が en と同じ', op: 'edit', file: L('es'), find: esCamera, replace: enCamera },
  { id: 'P-28 ⑨ th のマイクの文がラテン文字だけ', op: 'edit', file: L('th'), find: thMic, replace: 'Uses the microphone so that what you say can be translated.' },
  // app.json の引数から導く（壊した app.json は元へ戻す）
  { id: 'P-29 ② app.json の位置情報の文が false になる', op: 'edit', file: APP, find: '"locationWhenInUsePermission": "買い物マップで、今いる場所から保存した店までの距離を出したり、買った場所を記録したりするために位置情報を使用します"', replace: '"locationWhenInUsePermission": false' },
  { id: 'P-30 ② app.json の expo-camera に microphonePermission の文を足す', op: 'edit', file: APP, find: '"cameraPermission": "カメラで値札やメニューを読み取り、円換算や翻訳に使用します"', replace: '"cameraPermission": "カメラで値札やメニューを読み取り、円換算や翻訳に使用します",\n          "microphonePermission": "別の文"' },
  { id: 'P-31 ④ app.json のマイクの日本語の文を1字変える', op: 'edit', file: APP, find: '音声入力で話した内容を翻訳するためにマイクを使用します', replace: '音声入力で話した内容を翻訳するためにマイクを利用します' },
  { id: 'P-32 ② app.json の expo-calendar が writeOnlyAccess:false', op: 'edit', file: APP, find: '"writeOnlyAccess": true', replace: '"writeOnlyAccess": false' },
  { id: 'P-33 ② app.json の expo-camera に対応表に無い引数（barcodePermission）', op: 'edit', file: APP, find: '"cameraPermission": "カメラで値札やメニューを読み取り、円換算や翻訳に使用します"', replace: '"cameraPermission": "カメラで値札やメニューを読み取り、円換算や翻訳に使用します",\n          "barcodePermission": "別の文"' },
  // 検査の中身そのもの（検査が黙って緩まない）
  { id: 'P-34 core ④ の ja の比較を外す', op: 'edit', file: CORE, find: "if (lang === 'ja' && Object.hasOwn(expected, key) && v !== expected[key]) {", replace: "if (false && lang === 'ja' && Object.hasOwn(expected, key) && v !== expected[key]) {" },
  { id: 'P-35 core ⑥ の通貨の言い切りを見ない（yen）', op: 'edit', file: CORE, find: '|\\byen\\b|', replace: '|' },
  { id: 'P-36 core ① の余分なファイルを見ない', op: 'edit', file: CORE, find: 'for (const name of extraFiles) {', replace: 'for (const name of []) {' },
  { id: 'P-37 core ⑨ の同じ文の検査を外す', op: 'edit', file: CORE, find: "if (seen.has(v)) pushProblem(problems, '⑨'", replace: "if (false) pushProblem(problems, '⑨'" },
  { id: 'P-38 core ③ の前後の空白を見ない', op: 'edit', file: CORE, find: "if (v !== v.trim()) pushProblem", replace: "if (false) pushProblem" },
  { id: 'P-39 core 導出：文字列でない引数（false）も集合に入れる', op: 'edit', file: CORE, find: "if (typeof value !== 'string' || !/Permission$/.test(argName)) continue;", replace: "if (!/Permission$/.test(argName)) continue;" },
  { id: 'P-40 core ⑤ の zh-Hant の簡体字の検査を外す', op: 'edit', file: CORE, find: "if (lang === 'zh-Hant') {", replace: "if (false) {" },
];

const CONFIG = 'app.config.js';
// 配線（expo.locales）：commit ② で足した試験（permission-strings-wiring.test.mjs）が止める
const WIRING = [
  { id: 'W-01 配線：app.json から fr の行を消す', op: 'edit', file: APP, find: '      "fr": "./locales/ios/fr.json",\n', replace: '' },
  { id: 'W-02 配線：de の参照先のパスを間違える', op: 'edit', file: APP, find: '"de": "./locales/ios/de.json"', replace: '"de": "./locales/de.json"' },
  { id: 'W-03 配線：pt が id のファイルを指す（取り違え）', op: 'edit', file: APP, find: '"pt": "./locales/ios/pt.json"', replace: '"pt": "./locales/ios/id.json"' },
  { id: 'W-04 配線：13言語以外（ru）を足す', op: 'edit', file: APP, find: '      "it": "./locales/ios/it.json"\n', replace: '      "it": "./locales/ios/it.json",\n      "ru": "./locales/ios/ru.json"\n' },
  { id: 'W-05 配線：locales のキーの名前を変える（Expo が読まない）', op: 'edit', file: APP, find: '"locales": {', replace: '"localesX": {' },
  { id: 'W-06 配線：開発専用アプリの設定（app.config.js）が locales を落とす', op: 'edit', file: CONFIG, find: '  return {\n    ...config,\n    scheme: variant.scheme,', replace: '  return {\n    scheme: variant.scheme,' },
  { id: 'W-07 配線：言語メニューの設定（app.config.js）が locales を落とす', op: 'edit', file: CONFIG, find: 'return { ...config, plugins };', replace: 'return { plugins };' },
  { id: 'W-08 配線：ko の文のファイルの最上位に ios の外のキー（Android へ漏れる）', op: 'edit', file: L('ko'), find: '{\n  "ios": {', replace: '{\n  "NSCameraUsageDescription": "x",\n  "ios": {' },
  { id: 'W-09 配線：ja の文のファイルの ios を android に変える（iOS に何も出ない）', op: 'edit', file: L('ja'), find: '"ios": {', replace: '"android": {' },
];
MUTANTS.push(...WIRING);

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  const failedFiles = [...(r.stdout + r.stderr).matchAll(/^(?:test at |✖ )(src[\\/][^\s:]+\.test\.mjs)/gm)].map((m) => m[1].replace(/\\/g, '/'));
  return { ok: r.status === 0, failedFiles: [...new Set(failedFiles)] };
}

const base = runTests();
if (!base.ok) {
  console.error('変異を入れる前の試験が通らない：', base.failedFiles.join(', '));
  process.exit(2);
}

const results = [];
let survivors = 0;
for (const m of MUTANTS) {
  const file = path.join(ROOT, m.file);
  let restore = () => {};
  if (m.op === 'edit') {
    const original = fs.readFileSync(file, 'utf8');
    // 作業ツリーの改行が CRLF のファイル（app.json など）は、find・replace の \n を CRLF にして当てる
    const crlf = original.includes('\r\n');
    const find = crlf ? m.find.replace(/\n/g, '\r\n') : m.find;
    const replace = crlf ? m.replace.replace(/\n/g, '\r\n') : m.replace;
    const count = original.split(find).length - 1;
    if (count !== 1) {
      console.error(`変異「${m.id}」の find が ${count} か所（1か所でなければ当てられない）`);
      process.exit(3);
    }
    fs.writeFileSync(file, original.replace(find, () => replace));
    restore = () => {
      fs.writeFileSync(file, original);
      if (fs.readFileSync(file, 'utf8') !== original) throw new Error(`${m.file} を元へ戻せなかった`);
    };
  } else if (m.op === 'remove') {
    const original = fs.readFileSync(file);
    fs.unlinkSync(file);
    restore = () => {
      fs.writeFileSync(file, original);
      if (!fs.readFileSync(file).equals(original)) throw new Error(`${m.file} を元へ戻せなかった`);
    };
  } else if (m.op === 'create') {
    if (fs.existsSync(file)) {
      console.error(`変異「${m.id}」: ${m.file} が既にある`);
      process.exit(3);
    }
    fs.writeFileSync(file, m.content);
    restore = () => {
      fs.unlinkSync(file);
    };
  } else {
    throw new Error(`知らない op: ${m.op}`);
  }
  try {
    const r = runTests();
    results.push({ id: m.id, killed: !r.ok, by: r.failedFiles });
    if (r.ok) survivors++;
  } finally {
    restore();
  }
}
for (const r of results) console.log(`${r.killed ? '止まった' : '抜けた  '}  ${r.id}${r.killed ? `  ← ${r.by.map((f) => path.basename(f)).join('・')}` : ''}`);
console.log(`\n変異 ${results.length} 件・生き残り ${survivors} 件`);
process.exit(survivors === 0 ? 0 : 1);
