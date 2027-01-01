/**
 * GX-17p（iOS の権限の理由の文・13 言語）の変異テスト。
 *   node scripts/gx17p-mutation-check.mjs            全部（終了コード 0＝全部の変異が落ちた）
 *   node scripts/gx17p-mutation-check.mjs 5 12 P-30  番号（1始まりの並び順）か id の先頭の語（`P-05` など）で指定した変異だけ
 *   node scripts/gx17p-mutation-check.mjs --check    find が各ちょうど1回あるか（remove は消す対象がある・create は足す先が空）だけ確かめる（試験は走らせない・ファイルは書かない。番号・id の指定と併用できる）
 *
 * 実ファイル（文のファイル・app.json・検査の中身）を1か所ずつ壊し、試験が**落ちる**ことを確かめる。壊した物は成功・失敗・中断のどれでも
 * **元のバイト列**へ戻す（戻した後にバイト列が同じかも確かめる）。git は使わない。1本ずつ流す（同じ木で2本を同時に流さない）。
 * 壊し方の種類：edit＝文字列を1か所だけ置き換える（find がちょうど1回なければ当てない＝終了コード 3）／remove＝ファイルを消す／create＝余分なファイルを足す。
 * 改行：作業フォルダーが CRLF でも LF でも同じ変異が当たるよう、edit は読んだ中身の `\r\n` を `\n` に直してから find・replace を当て、元が CRLF なら CRLF に戻して書く
 * （find・replace は `\n` で書く）。remove・create・戻す時は改行を直さず、元のバイト列のまま扱う。
 * 他の gx18-* の変異テストとは別の走らせ方（ファイルを消す・足す壊し方が要るため。`scripts/lib/gx18-mutation-runner.mjs` は置き換えだけ）。
 * 終了コード：0＝全部落ちた／1＝生き残りあり／2＝壊す前の試験が通らない／3＝変異が当たらない（find が1回でない・消す対象が無い・足す先が既にある。壊す前に全部確かめるので、何も書かずに止まる）／4＝番号・id の指定が当たらない。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const L = (lang) => `locales/ios/${lang}.json`;
const CORE = 'scripts/i18n/permission-strings-core.mjs';
const APP = 'app.json';
const USES_CORE = 'scripts/i18n/permission-uses-core.mjs'; // ⑩〜⑫（コードの用途・カレンダー・常時の位置情報）の中身
const DEVICE = 'src/lib/proplus/device-services.ts';
const CONVERTER = 'src/app/(tabs)/converter.tsx';
const ATTACH = 'src/hooks/use-attachment-image-add.ts';

const TESTS = ['src/i18n/permission-strings.test.mjs', 'src/i18n/permission-strings-wiring.test.mjs'].filter((t) => fs.existsSync(path.join(ROOT, t)));

const longMic = `Uses the microphone ${'so that what you say can be translated, '.repeat(6)}ok.`;
const enCamera = 'Uses the camera to scan price tags and menus, convert prices into your own currency, translate text, and take photos of products and photos to attach to a trip.';
const esCamera = 'Usa la cámara para leer etiquetas de precio y menús, convertir precios a tu moneda, traducir textos, fotografiar productos y tomar fotos para adjuntarlas al viaje.';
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
  { id: 'P-09 ④ ja の「通貨の換算」を1字変える（通貨の測算）', op: 'edit', file: L('ja'), find: '通貨の換算や翻訳、商品', replace: '通貨の測算や翻訳、商品' },
  { id: 'P-10 ④ ja のカレンダーの文の末尾の1字を落とす', op: 'edit', file: L('ja'), find: '選んだカレンダーへ追加するために使用します"\n  }', replace: '選んだカレンダーへ追加するために使用し"\n  }' },
  // ⑤ 文字
  { id: 'P-11 ⑤ fr に仮名を入れる', op: 'edit', file: L('fr'), find: 'étiquettes de prix', replace: 'étiquettes あ de prix' },
  { id: 'P-12 ⑤ ko に漢字を入れる', op: 'edit', file: L('ko'), find: '카메라로 가격표와 메뉴를', replace: '카메라로 價格표와 메뉴를' },
  { id: 'P-13 ⑤ zh-Hant に簡体字（價格標籤→价格标签）', op: 'edit', file: L('zh-Hant'), find: '價格標籤', replace: '价格标签' },
  { id: 'P-14 ⑤ zh-Hans に繁体字（价签→價籤）', op: 'edit', file: L('zh-Hans'), find: '价签', replace: '價籤' },
  { id: 'P-15 ⑤ zh-Hant の文を zh-Hans の文へ取り違える（簡体字）', op: 'edit', file: L('zh-Hant'), find: hantMic, replace: hansMic },
  // ⑥ 通貨の言い切り
  { id: 'P-16 ⑥ en に yen', op: 'edit', file: L('en'), find: 'into your own currency', replace: 'into yen' },
  { id: 'P-17 ⑥ de に JPY', op: 'edit', file: L('de'), find: 'Umrechnen in deine Währung', replace: 'Umrechnen in JPY' },
  { id: 'P-18 ⑥ zh-Hans に日元', op: 'edit', file: L('zh-Hans'), find: '换算成您自己的货币', replace: '换算成日元' },
  // ③ 値の形
  { id: 'P-19 ③ th に差し込みの残り {currency}', op: 'edit', file: L('th'), find: 'ใช้กล้องสแกน', replace: 'ใช้กล้อง{currency}สแกน' },
  { id: 'P-20 ③ pt の文の先頭に空白', op: 'edit', file: L('pt'), find: '"Usa a câmera para ler', replace: '" Usa a câmera para ler' },
  { id: 'P-21 ③ vi のマイクの文が空', op: 'edit', file: L('vi'), find: '"Dùng micrô để nhập bằng giọng nói, giúp dịch những gì bạn nói."', replace: '""' },
  { id: 'P-22 ③ it に制御文字（\\u0007）', op: 'edit', file: L('it'), find: 'Usa il microfono per', replace: 'Usa il\\u0007microfono per' },
  { id: 'P-23 ③ id に二重引用符', op: 'edit', file: L('id'), find: 'memindai label harga', replace: 'memindai \\"label harga\\"' },
  // ⑦ 長さ・1文
  { id: 'P-24 ⑦ en の文が長すぎる', op: 'edit', file: L('en'), find: 'Uses the microphone for voice input, so that what you say can be translated.', replace: longMic },
  { id: 'P-25 ⑦ fr の文が2文', op: 'edit', file: L('fr'), find: 'joindre à un voyage."', replace: 'joindre à un voyage. Autre phrase."' },
  // ⑧ 用語表・⑨ 取り違え
  { id: 'P-26 ⑧ de の「Preisschild」を別の語へ', op: 'edit', file: L('de'), find: 'Scannen von Preisschildern', replace: 'Scannen von Etiketten' },
  { id: 'P-27 ⑨ es のカメラの文が en と同じ', op: 'edit', file: L('es'), find: esCamera, replace: enCamera },
  { id: 'P-28 ⑨ th のマイクの文がラテン文字だけ', op: 'edit', file: L('th'), find: thMic, replace: 'Uses the microphone so that what you say can be translated.' },
  // app.json の引数から導く（壊した app.json は元へ戻す）
  { id: 'P-29 ② app.json の位置情報の文が false になる', op: 'edit', file: APP, find: '"locationWhenInUsePermission": "買い物マップで、今いる場所から保存した店までの距離を出したり、買った場所を記録したりするために位置情報を使用します"', replace: '"locationWhenInUsePermission": false' },
  { id: 'P-30 ② app.json の expo-camera に microphonePermission の文を足す', op: 'edit', file: APP, find: '"cameraPermission": "カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影、旅行の添付の撮影に使用します"', replace: '"cameraPermission": "カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影、旅行の添付の撮影に使用します",\n          "microphonePermission": "別の文"' },
  { id: 'P-31 ④ app.json のマイクの日本語の文を1字変える', op: 'edit', file: APP, find: '音声入力で話した内容を翻訳するためにマイクを使用します', replace: '音声入力で話した内容を翻訳するためにマイクを利用します' },
  { id: 'P-32 ② app.json の expo-calendar が writeOnlyAccess:false', op: 'edit', file: APP, find: '"writeOnlyAccess": true', replace: '"writeOnlyAccess": false' },
  { id: 'P-33 ② app.json の expo-camera に対応表に無い引数（barcodePermission）', op: 'edit', file: APP, find: '"cameraPermission": "カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影、旅行の添付の撮影に使用します"', replace: '"cameraPermission": "カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影、旅行の添付の撮影に使用します",\n          "barcodePermission": "別の文"' },
  // 検査の中身そのもの（検査が黙って緩まない）
  { id: 'P-34 core ④ の ja の比較を外す', op: 'edit', file: CORE, find: "if (lang === 'ja' && Object.hasOwn(expected, key) && v !== expected[key]) {", replace: "if (false && lang === 'ja' && Object.hasOwn(expected, key) && v !== expected[key]) {" },
  { id: 'P-35 core ⑥ の通貨の言い切りを見ない（yen）', op: 'edit', file: CORE, find: '|\\byen\\b|', replace: '|' },
  { id: 'P-36 core ① の余分なファイルを見ない', op: 'edit', file: CORE, find: 'for (const name of extraFiles) {', replace: 'for (const name of []) {' },
  { id: 'P-37 core ⑨ の同じ文の検査を外す', op: 'edit', file: CORE, find: "if (seen.has(v)) pushProblem(problems, '⑨'", replace: "if (false) pushProblem(problems, '⑨'" },
  { id: 'P-38 core ③ の前後の空白を見ない', op: 'edit', file: CORE, find: "if (v !== v.trim()) pushProblem", replace: "if (false) pushProblem" },
  { id: 'P-39 core 導出：文字列でない引数（false）も集合に入れる', op: 'edit', file: CORE, find: "if (typeof value !== 'string' || !/Permission$/.test(argName)) continue;", replace: "if (!/Permission$/.test(argName)) continue;" },
  { id: 'P-40 core ⑤ の zh-Hant の簡体字の検査を外す', op: 'edit', file: CORE, find: "if (lang === 'zh-Hant') {", replace: "if (false) {" },

  // ─── GX-17p 中②・中④（2026-12-05）：写真の文の用途・用途の表とコードの走査（⑩）・カレンダー（⑪）・常時の位置情報（⑫）・infoPlist の直書き ───
  // ⑩ 写真・カメラの文から、コードが使っている用途の語を外す（ja は app.json と一緒に直す物なので、ここは他の言語。他の項目で止まらない外し方にしてある）
  { id: 'P-41 ⑩ en の写真の文から「添付（attachments）」の語を外す', op: 'edit', file: L('en'), find: 'or trip attachments, and to translate', replace: 'or trip items, and to translate' },
  { id: 'P-42 ⑩ de の写真の文から「Anhang」を外す', op: 'edit', file: L('de'), find: 'Titelbild oder Anhang hinzuzufügen', replace: 'Titelbild oder Datei hinzuzufügen' },
  { id: 'P-43 ⑩ ko の写真の文から「기록（記録）」を外す', op: 'edit', file: L('ko'), find: '이미지를 기록의 사진, 여행의', replace: '이미지를 사진, 여행의' },
  { id: 'P-44 ⑩ zh-Hant の写真の文から「翻譯照片中的文字」を外す', op: 'edit', file: L('zh-Hant'), find: '，並翻譯照片中的文字。', replace: '。' },
  { id: 'P-45 ⑩ th の写真の文から「ไฟล์แนบ（添付）」を外す', op: 'edit', file: L('th'), find: 'ภาพปกหรือไฟล์แนบของทริป', replace: 'ภาพปกหรือเอกสารของทริป' },
  { id: 'P-46 ⑩ en のカメラの文から「商品の写真」を外す', op: 'edit', file: L('en'), find: ', translate text, and take photos of products and photos to attach to a trip.', replace: ', translate text, and take photos to attach to a trip.' },
  // ⑩ 用途の表・コードの走査
  { id: 'P-47 ⑩ 用途の表から converter.tsx の行を外す（旧い表＝漏れていた用途）', op: 'edit', file: USES_CORE, find: "  { key: PHOTO, use: '手入力の記録に写真を付ける（換算の画面）', file: 'src/app/(tabs)/converter.tsx', needle: 'launchImageLibraryAsync', concept: 'record-photo' },\n", replace: '' },
  { id: 'P-48 ⑩ 用途の表から Pro+ の添付の行を外す', op: 'edit', file: USES_CORE, find: "  { key: PHOTO, use: 'Pro+ の旅行の添付に画像を追加', file: 'src/hooks/use-attachment-image-add.ts', needle: 'launchImageLibraryAsync', concept: 'attachment' },\n", replace: '' },
  { id: 'P-49 ⑩ 表に無いファイルが写真ライブラリを使う（src/hooks に足す）', op: 'create', file: 'src/hooks/use-zz-gx17p-mutant.ts', content: "import { launchImageLibraryAsync } from 'expo-image-picker';\n\nexport const pickZz = () => launchImageLibraryAsync({ mediaTypes: ['images'] });\n" },
  { id: 'P-50 ⑩ converter.tsx から写真ライブラリの呼び出しが消える（行のコードが無い）', op: 'edit', file: CONVERTER, find: 'ImagePicker.launchImageLibraryAsync', replace: 'ImagePicker.somethingElse' },
  { id: 'P-51 ⑩ 添付の hook が allowsEditing: true になる（PHPicker でなくなる）', op: 'edit', file: ATTACH, find: 'allowsEditing: false, quality: 1', replace: 'allowsEditing: true, quality: 1' },
  { id: 'P-52 ⑩ converter.tsx の写真の選択が動画も選べる', op: 'edit', file: CONVERTER, find: "mediaTypes: ['images'],", replace: "mediaTypes: ['images', 'videos']," },
  { id: 'P-53 core ⑩ の PHPicker の確認（allowsEditing）を外す', op: 'edit', file: USES_CORE, find: 'if (/\\ballowsEditing\\s*(?::(?!\\s*false\\b)|[,}])/.test(text)) push(', replace: 'if (false) push(' },
  { id: 'P-54 core ⑩ のコードの走査（表に行があるか）を外す', op: 'edit', file: USES_CORE, find: 'if (!uses.some((u) => u.key === key && u.file === file)) {', replace: 'if (false) {' },
  { id: 'P-55 core ⑩ の用途の語の検査を外す', op: 'edit', file: USES_CORE, find: 'if (!stems.some((s) => body.includes(nfc(s)))) {', replace: 'if (false) {' },
  { id: 'P-56 core ⑩ の表の行のコード（needle）の確認を外す', op: 'edit', file: USES_CORE, find: '} else if (!stripped[u.file].includes(u.needle)) {', replace: '} else if (false) {' },
  { id: 'P-57 core ⑩ の走査の規則から launchImageLibraryAsync を外す', op: 'edit', file: USES_CORE, find: "names: ['launchImageLibraryAsync', 'requestMediaLibraryPermissionsAsync',", replace: "names: ['requestMediaLibraryPermissionsAsync'," },
  { id: 'P-58 core ⑩ のコメントを除く処理をやめる（コメントの名前も使いと数える）', op: 'edit', file: USES_CORE, find: "const out = text.replace(/\\/\\*[\\s\\S]*?\\*\\//g, '').replace(/^\\s*\\/\\/.*$/gm, '');", replace: 'const out = text;' },
  // ② 中④ (a)：app.json の ios.infoPlist に直に書いた NS…UsageDescription
  { id: 'P-59 ② app.json の ios.infoPlist に NSContactsUsageDescription を直に足す', op: 'edit', file: APP, find: '"ITSAppUsesNonExemptEncryption": false', replace: '"ITSAppUsesNonExemptEncryption": false,\n        "NSContactsUsageDescription": "連絡先を使います"' },
  { id: 'P-60 core ② の導出が ios.infoPlist を見ない', op: 'edit', file: CORE, find: 'if (!INFO_PLIST_USAGE_KEY.test(key)) continue;', replace: 'continue;' },
  { id: 'P-61 core ② の導出：plugin の false で消されるキーの確認を外す', op: 'edit', file: CORE, find: 'if (removed.has(key)) {', replace: 'if (false) {' },
  { id: 'P-62 core ② の導出：plugin の引数と infoPlist の別の文の確認を外す', op: 'edit', file: CORE, find: 'if (strings[key] !== value) problems.push(', replace: 'if (false) problems.push(' },
  { id: 'P-63 core ② の導出：infoPlist の文字列でない値の確認を外す', op: 'edit', file: CORE, find: "if (typeof value !== 'string' || value.trim() === '') {", replace: 'if (false) {' },
  { id: 'P-64 ② app.config.js に NS…UsageDescription の文字列が入る', op: 'edit', file: 'app.config.js', find: "const QA_PROFILE = 'testflight-proplus-qa';", replace: "const QA_PROFILE = 'testflight-proplus-qa';\nconst ZZ_PLIST_KEY = 'NSFaceIDUsageDescription';" },
  // ⑪ 中④ (b)：読むだけのカレンダーの API・iOS 17 の権限の要求
  { id: 'P-65 ⑪ device-services.ts が getEventsAsync を使う（読むだけの API）', op: 'edit', file: DEVICE, find: 'const r = await Calendar.createEventInCalendarAsync({', replace: 'await Calendar.getEventsAsync([], new Date(), new Date());\n    const r = await Calendar.createEventInCalendarAsync({' },
  { id: 'P-66 ⑪ device-services.ts が直に書く API（createEventAsync）を使う', op: 'edit', file: DEVICE, find: 'const r = await Calendar.createEventInCalendarAsync({', replace: "await Calendar.createEventAsync('x', {});\n    const r = await Calendar.createEventInCalendarAsync({" },
  { id: 'P-67 ⑪ device-services.ts の権限の要求が iOS 16 に限らなくなる', op: 'edit', file: DEVICE, find: "if (Platform.OS === 'ios' && iosMajor() < 17) {", replace: "if (Platform.OS === 'ios') {" },
  { id: 'P-68 core ⑪ の読む API の一覧から getEventsAsync などの7つを外す', op: 'edit', file: USES_CORE, find: "  'getEventsAsync', 'getEventAsync', 'getCalendarsAsync', 'getDefaultCalendarAsync', 'getAttendeesForEventAsync', 'getSourcesAsync', 'getSourceAsync',\n", replace: '' },
  { id: 'P-69 core ⑪ の「要らないフルアクセスの文」の検査を外す', op: 'edit', file: USES_CORE, find: 'if (!needFull && hasFull) {', replace: 'if (false) {' },
  { id: 'P-70 core ⑪ の「フルアクセスの文が無い」の検査を外す', op: 'edit', file: USES_CORE, find: 'if (needFull && !hasFull) {', replace: 'if (false) {' },
  { id: 'P-71 core ⑪ の legacy でない import の検査を外す', op: 'edit', file: USES_CORE, find: "if (im[1] === 'expo-calendar/legacy' || im[1].startsWith('expo-calendar/build/legacy')) continue;", replace: 'if (true) continue;' },
  { id: 'P-72 core ⑪ の iOS 17 の条件の確認を外す', op: 'edit', file: USES_CORE, find: 'if (!insideIosBelow17Block(text, m.index)) unguarded.push(', replace: 'if (false) unguarded.push(' },
  { id: 'P-73 core ⑪ のリマインダーの「無いのに使う」の検査を外す', op: 'edit', file: USES_CORE, find: 'if (reminderHits.length > 0 && !hasReminder) {', replace: 'if (false) {' },
  { id: 'P-74 core ⑪ の直に書く API の一覧から createEventAsync を外す', op: 'edit', file: USES_CORE, find: "'createEventAsync', 'updateEventAsync',", replace: "'updateEventAsync'," },
  // ⑫ 中④ (c)：常時・バックグラウンドの位置情報
  { id: 'P-75 ⑫ app.json の expo-location から locationAlwaysPermission の行が消える（plugin の英語の既定のキーが入る）', op: 'edit', file: APP, find: '          "locationAlwaysPermission": false,\n', replace: '' },
  { id: 'P-76 ⑫ app.json の isIosBackgroundLocationEnabled が true', op: 'edit', file: APP, find: '"isIosBackgroundLocationEnabled": false', replace: '"isIosBackgroundLocationEnabled": true' },
  { id: 'P-77 ⑫ app.json の ios.infoPlist に UIBackgroundModes: location', op: 'edit', file: APP, find: '"ITSAppUsesNonExemptEncryption": false', replace: '"ITSAppUsesNonExemptEncryption": false,\n        "UIBackgroundModes": ["location"]' },
  { id: 'P-78 ⑫ app.json の android.permissions に ACCESS_BACKGROUND_LOCATION', op: 'edit', file: APP, find: '"android.permission.CAMERA"', replace: '"android.permission.CAMERA",\n        "android.permission.ACCESS_BACKGROUND_LOCATION"' },
  { id: 'P-79 ⑫ device-services.ts が requestBackgroundPermissionsAsync を使う', op: 'edit', file: DEVICE, find: 'const perm = await Location.requestForegroundPermissionsAsync();', replace: 'const perm = await Location.requestForegroundPermissionsAsync();\n    await Location.requestBackgroundPermissionsAsync();' },
  { id: 'P-80 ⑫ expo-task-manager を読み込むファイルを足す', op: 'create', file: 'src/lib/zz-gx17p-mutant-task.ts', content: "import * as TaskManager from 'expo-task-manager';\n\nexport const zzTask = TaskManager;\n" },
  { id: 'P-81 ⑫ de.json に常時の位置情報の文（NSLocationAlwaysUsageDescription）', op: 'edit', file: L('de'), find: '    "NSMicrophoneUsageDescription":', replace: '    "NSLocationAlwaysUsageDescription": "Verwendet den Standort auch im Hintergrund.",\n    "NSMicrophoneUsageDescription":' },
  { id: 'P-82 core ⑫ の plugin の引数の「未指定」の検査を外す', op: 'edit', file: USES_CORE, find: 'if (args[name] === undefined) push(', replace: 'if (false) push(' },
  { id: 'P-83 core ⑫ の plugin の isIosBackgroundLocationEnabled の検査を外す', op: 'edit', file: USES_CORE, find: 'if (args[name] === true) push(', replace: 'if (false) push(' },
  { id: 'P-84 core ⑫ の UIBackgroundModes の検査を外す', op: 'edit', file: USES_CORE, find: "if (Array.isArray(modes) && modes.includes('location')) push(", replace: 'if (false) push(' },
  { id: 'P-85 core ⑫ の Android の ACCESS_BACKGROUND_LOCATION の検査を外す', op: 'edit', file: USES_CORE, find: 'if (/ACCESS_BACKGROUND_LOCATION/.test(String(p))) push(', replace: 'if (false) push(' },
  { id: 'P-86 core ⑫ の背景の API の一覧から requestBackgroundPermissionsAsync を外す', op: 'edit', file: USES_CORE, find: "'requestBackgroundPermissionsAsync', 'getBackgroundPermissionsAsync',", replace: "'getBackgroundPermissionsAsync'," },
  { id: 'P-87 core ⑫ の文のファイルの常時のキーの検査を外す', op: 'edit', file: USES_CORE, find: "if (/^NSLocationAlways/.test(key)) push(problems, '⑫', lang, key,", replace: "if (false) push(problems, '⑫', lang, key," },
  { id: 'P-88 core ⑫ の app.json から導かれる常時のキーの検査を外す', op: 'edit', file: USES_CORE, find: "if (expectedKeys.includes(key)) push(problems, '⑫', null, key,", replace: "if (false) push(problems, '⑫', null, key," },
  { id: 'P-89 core ⑫ の expo-task-manager の検査を外す', op: 'edit', file: USES_CORE, find: 'if (hasModule(text, BACKGROUND_LOCATION_MODULES)) push(', replace: 'if (false) push(' },

  // ─── 検品（cbfc4b9）の直し（2026-12-05）：中-1 カレンダーの API の分け方・小-1 限界の穴・小-2 試験の穴・小-3 写真の許可の要求・小-4 plugin の false の矛盾 ───
  // 中-1：画面を開く・直す API（checkCalendarPermissions を通る）・権限の要求の hook・リマインダーの hook
  { id: 'P-90 ⑪ device-services.ts が openEventInCalendarAsync を使う（検品の再現①）', op: 'edit', file: DEVICE, find: 'const r = await Calendar.createEventInCalendarAsync({', replace: "await Calendar.openEventInCalendarAsync({ id: 'x' });\n    const r = await Calendar.createEventInCalendarAsync({" },
  { id: 'P-91 ⑪ device-services.ts が editEventInCalendarAsync を使う（検品の再現②）', op: 'edit', file: DEVICE, find: 'const r = await Calendar.createEventInCalendarAsync({', replace: "await Calendar.editEventInCalendarAsync({ id: 'x' });\n    const r = await Calendar.createEventInCalendarAsync({" },
  { id: 'P-92 ⑪ device-services.ts が useCalendarPermissions を使う（検品の再現③）', op: 'edit', file: DEVICE, find: 'const r = await Calendar.createEventInCalendarAsync({', replace: 'const [, req] = Calendar.useCalendarPermissions(); await req();\n    const r = await Calendar.createEventInCalendarAsync({' },
  { id: 'P-93 ⑪ device-services.ts が useRemindersPermissions を使う（検品の再現④）', op: 'edit', file: DEVICE, find: 'const r = await Calendar.createEventInCalendarAsync({', replace: 'Calendar.useRemindersPermissions();\n    const r = await Calendar.createEventInCalendarAsync({' },
  { id: 'P-94 core ⑪ の読む API の一覧から editEventInCalendarAsync・openEventInCalendarAsync を外す（旧い分け方）', op: 'edit', file: USES_CORE, find: "  'editEventInCalendarAsync', 'openEventInCalendarAsync',\n", replace: '' },
  { id: 'P-95 core ⑪ の権限の要求の一覧から useCalendarPermissions（hook）を外す', op: 'edit', file: USES_CORE, find: "export const CALENDAR_PERMISSION_REQUEST_APIS = ['requestCalendarPermissionsAsync', 'requestPermissionsAsync', 'useCalendarPermissions'];", replace: "export const CALENDAR_PERMISSION_REQUEST_APIS = ['requestCalendarPermissionsAsync', 'requestPermissionsAsync'];" },
  { id: 'P-96 core ⑪ のリマインダーの一覧から useRemindersPermissions（hook）を外す', op: 'edit', file: USES_CORE, find: "  'useRemindersPermissions', // hook（", replace: '  // hook（' },
  // 小-1：ios.infoPlist の NS で始まらないキー・深い import・iOS 16 の条件の範囲・写真の選択の書き方
  { id: 'P-97 ② app.json の ios.infoPlist に NFCReaderUsageDescription（NS で始まらない）を直に足す', op: 'edit', file: APP, find: '"ITSAppUsesNonExemptEncryption": false', replace: '"ITSAppUsesNonExemptEncryption": false,\n        "NFCReaderUsageDescription": "NFC を使います"' },
  { id: 'P-98 core ② の導出が NS で始まるキーだけを見る（旧い正規表現）', op: 'edit', file: CORE, find: 'export const INFO_PLIST_USAGE_KEY = /^[A-Za-z]\\w*UsageDescription$/;', replace: 'export const INFO_PLIST_USAGE_KEY = /^NS.+UsageDescription$/;' },
  { id: 'P-99 ⑩⑪ 深い import（expo-calendar/build/legacy/…）で読む API を使うファイルを足す', op: 'create', file: 'src/lib/zz-gx17p-deep-cal.ts', content: "import * as C from 'expo-calendar/build/legacy/Calendar';\n\nexport const zzRead = () => C.getEventsAsync([], new Date(), new Date());\n" },
  { id: 'P-100 core の module の import がサブパス1段までに戻る（深い import が見えない）', op: 'edit', file: USES_CORE, find: "${mod}(?:/[\\\\w./-]+)?['\"]", replace: "${mod}(?:/[\\\\w.-]+)?['\"]" },
  { id: 'P-101 core ⑪ の iOS 16 の条件の判定が「ファイルの手前のどこかに < 17」に戻る', op: 'edit', file: USES_CORE, find: 'if (!insideIosBelow17Block(text, m.index)) unguarded.push(', replace: 'if (!/<\\s*17\\b/.test(text.slice(0, m.index))) unguarded.push(' },
  { id: 'P-102 ⑪ device-services.ts の権限の要求が iOS 16 の条件のブロックの直後（外）へ動く', op: 'edit', file: DEVICE, find: "if (Platform.OS === 'ios' && iosMajor() < 17) {", replace: "if (Platform.OS === 'ios' && iosMajor() < 17) {}\n    if (Platform.OS === 'ios') {" },
  { id: 'P-103 core insideIosBelow17Block が外側のブロックをさかのぼらない', op: 'edit', file: USES_CORE, find: 'if (/\\bif\\s*\\([^{}]*<\\s*17\\b[^{}]*\\)\\s*$/.test(text.slice(Math.max(0, i - 200), i))) return true;', replace: 'if (/\\bif\\s*\\([^{}]*<\\s*17\\b[^{}]*\\)\\s*$/.test(text.slice(Math.max(0, i - 200), i))) return true;\n      return false;' },
  { id: 'P-104 core insideIosBelow17Block が閉じたブロックの深さを数えない', op: 'edit', file: USES_CORE, find: "if (c === '}') depth++;", replace: "if (c === '}') depth += 0;" },
  { id: 'P-105 ⑩ converter.tsx の写真の選択が MediaTypeOptions.All（動画も選べる）', op: 'edit', file: CONVERTER, find: "mediaTypes: ['images'],", replace: 'mediaTypes: ImagePicker.MediaTypeOptions.All,' },
  { id: 'P-106 ⑩ 添付の hook の allowsEditing が変数になる', op: 'edit', file: ATTACH, find: 'allowsEditing: false,', replace: 'allowsEditing: ALLOW_EDITING,' },
  { id: 'P-107 ⑩ converter.tsx の mediaTypes が変数になる（画像だけと読めない）', op: 'edit', file: CONVERTER, find: "mediaTypes: ['images'],", replace: 'mediaTypes: TYPES,' },
  { id: 'P-108 core ⑩d の編集の確認が allowsEditing: true の字面だけに戻る', op: 'edit', file: USES_CORE, find: '/\\ballowsEditing\\s*(?::(?!\\s*false\\b)|[,}])/', replace: '/allowsEditing\\s*:\\s*true/' },
  { id: 'P-109 core ⑩d の mediaTypes（画像だけと読めるか）の確認を外す', op: 'edit', file: USES_CORE, find: 'if (/\\bmediaTypes\\s*(?::(?!', replace: 'if (false && /\\bmediaTypes\\s*(?::(?!' },
  { id: 'P-110 core ⑩d の MediaTypeOptions.All/Videos の確認を外す', op: 'edit', file: USES_CORE, find: '|| /\\bMediaTypeOptions\\s*\\.\\s*(?:All|Videos)\\b/.test(text)', replace: '' },
  { id: 'P-111 core ⑩d の \'videos\'・\'livePhotos\' の確認を外す', op: 'edit', file: USES_CORE, find: "/['\"](?:videos|livePhotos)['\"]/.test(text) || ", replace: '' },
  // 小-3：写真の許可を求める呼び出し
  { id: 'P-112 core ⑩d の写真の許可を求める呼び出しの一覧から requestMediaLibraryPermissionsAsync を外す', op: 'edit', file: USES_CORE, find: "export const PHOTO_PERMISSION_REQUEST_APIS = ['requestMediaLibraryPermissionsAsync', 'useMediaLibraryPermissions'];", replace: "export const PHOTO_PERMISSION_REQUEST_APIS = ['useMediaLibraryPermissions'];" },
  { id: 'P-113 core ⑩d の写真の許可を求める呼び出しの確認を外す', op: 'edit', file: USES_CORE, find: "if (req) push(problems, '⑩', null, PHOTO,", replace: "if (false) push(problems, '⑩', null, PHOTO," },
  { id: 'P-114 ⑩ converter.tsx が requestMediaLibraryPermissionsAsync を使う（写真の確認が出る）', op: 'edit', file: CONVERTER, find: 'ImagePicker.launchImageLibraryAsync', replace: 'ImagePicker.requestMediaLibraryPermissionsAsync() && ImagePicker.launchImageLibraryAsync' },
  // 小-2：独自の変異で生き残った10件
  { id: 'P-115 core ⑩d の launchImageLibraryAsync の無いファイルを飛ばす行を外す', op: 'edit', file: USES_CORE, find: 'if (!/\\blaunchImageLibraryAsync\\b/.test(text)) continue;', replace: '' },
  { id: 'P-116 core の権限の要求の一覧から requestPermissionsAsync（旧い名前）を外す', op: 'edit', file: USES_CORE, find: "['requestCalendarPermissionsAsync', 'requestPermissionsAsync', 'useCalendarPermissions']", replace: "['requestCalendarPermissionsAsync', 'useCalendarPermissions']" },
  { id: 'P-117 core の写真の規則の名前から request・get・use の権限の API を外す', op: 'edit', file: USES_CORE, find: "'launchImageLibraryAsync', 'requestMediaLibraryPermissionsAsync', 'getMediaLibraryPermissionsAsync', 'useMediaLibraryPermissions'], modules: []", replace: "'launchImageLibraryAsync'], modules: []" },
  { id: 'P-118 core のカメラの規則の名前から request・get・use の権限の API を外す', op: 'edit', file: USES_CORE, find: "'launchCameraAsync', 'requestCameraPermissionsAsync', 'getCameraPermissionsAsync', 'useCameraPermissions', 'CameraView'], modules: ['expo-camera']", replace: "'launchCameraAsync', 'CameraView'], modules: ['expo-camera']" },
  { id: 'P-119 core のネイティブの権限の API の2行目（録音・連絡先・通知など）を外す', op: 'edit', file: USES_CORE, find: "  'requestRecordPermission', 'AVAudioSession', 'CNContactStore', 'requestWhenInUseAuthorization', 'UNUserNotificationCenter',\n", replace: '' },
  { id: 'P-120 core ⑩c の「用途の語が CONCEPTS に無い」の分岐を外す', op: 'edit', file: USES_CORE, find: 'if (!table) {', replace: 'if (false) {' },
  { id: 'P-121 core ⑩c の「言語の目印が無い・空」の分岐を外す', op: 'edit', file: USES_CORE, find: 'if (!Array.isArray(stems) || stems.length === 0) {', replace: 'if (false) {' },
  { id: 'P-122 core ⑩c の「その言語の文が文字列でない」の分岐を外す', op: 'edit', file: USES_CORE, find: "if (typeof sentence !== 'string') continue;", replace: '' },
  { id: 'P-123 core ⑩e の modules/ の外を飛ばす条件を外す', op: 'edit', file: USES_CORE, find: "if (!file.startsWith('modules/') || !/\\.(swift|kt|m|mm|java)$/.test(file)) continue;", replace: "if (!/\\.(swift|kt|m|mm|java)$/.test(file)) continue;" },
  { id: 'P-124 core ⑩e のネイティブの拡張子の条件を外す', op: 'edit', file: USES_CORE, find: "if (!file.startsWith('modules/') || !/\\.(swift|kt|m|mm|java)$/.test(file)) continue;", replace: "if (!file.startsWith('modules/')) continue;" },
  // 小-4：plugin の false と、別の plugin の文字列が同じキーに当たる
  { id: 'P-125 ② app.json の expo-camera に microphonePermission: false（expo-speech-recognition の文字列と矛盾）', op: 'edit', file: APP, find: '"cameraPermission": "カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影、旅行の添付の撮影に使用します"', replace: '"cameraPermission": "カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影、旅行の添付の撮影に使用します",\n          "microphonePermission": false' },
  { id: 'P-126 core ② の導出の「矛盾する指定」の検査を外す', op: 'edit', file: CORE, find: 'for (const key of removed) {\n    if (Object.hasOwn(strings, key)) problems.push(', replace: 'for (const key of removed) {\n    if (false) problems.push(' },
  // 観察 7：引数なしの "expo-location"
  { id: 'P-127 core ⑫ の plugins の引数なしの "expo-location"（文字列）の検査を外す', op: 'edit', file: USES_CORE, find: "if (plugin === 'expo-location') {", replace: 'if (false) {' },
  // ─── H-GX17p-4（Human 承認 2026-12-05）：カメラの文に「商品の写真の撮影」（ja を足した。他の12言語は元から在る）───
  { id: 'P-128 ④⑩ app.json の ja のカメラの文が、商品の写真の撮影の無い旧い文に戻る（ja.json と食い違う）', op: 'edit', file: APP, find: '通貨の換算や翻訳、商品の写真の撮影、', replace: '通貨の換算や翻訳、' },
  { id: 'P-129 ④⑩ ja.json のカメラの文から「商品の写真の撮影」を外す（app.json と食い違う）', op: 'edit', file: L('ja'), find: '通貨の換算や翻訳、商品の写真の撮影、', replace: '通貨の換算や翻訳、' },
  { id: 'P-130 core の用途の語（商品の写真）の ja が null（既知の差）に戻る', op: 'edit', file: USES_CORE, find: "ja: ['商品の写真'], en: ['photos of products'],", replace: "ja: null, en: ['photos of products']," },
  { id: 'P-131 ⑧ id のカメラの文から「foto」を外す（用語表：写真＝foto。ja の文に「写真」が入ったので要る）', op: 'edit', file: L('id'), find: 'mengambil foto produk dan foto untuk', replace: 'memotret produk, dan memotret untuk' },
  // ─── H-GX17p-1（H-X41 ①の承認〈2026-12-05〉に含まれる。番号での個別の承認ではない）：ja のカメラの文の「円換算」→「通貨の換算」。円の言い切りが戻ったら落ちる ───
  { id: 'P-132 ④⑥ ja.json のカメラの文に「円換算」が戻る（app.json と食い違い・通貨の言い切り）', op: 'edit', file: L('ja'), find: '通貨の換算や翻訳、商品の写真の撮影、', replace: '円換算や翻訳、商品の写真の撮影、' },
  { id: 'P-133 ④ app.json のカメラの文に「円換算」が戻る（ja.json と食い違う）', op: 'edit', file: APP, find: '通貨の換算や翻訳、商品の写真の撮影、', replace: '円換算や翻訳、商品の写真の撮影、' },
  { id: 'P-134 core ⑥ の通貨の言い切りの検査を ja 以外だけに戻す（ja の「円換算」を見逃す）', op: 'edit', file: CORE, find: 'if (CURRENCY_WORDS.test(v) || CURRENCY_SYMBOLS.test(v) || CURRENCY_CODE.test(v)) {', replace: "if (lang !== 'ja' && (CURRENCY_WORDS.test(v) || CURRENCY_SYMBOLS.test(v) || CURRENCY_CODE.test(v))) {" },
  { id: 'P-135 core ⑥ の通貨の言い切りの検査（円・日圓・日元）の語を見ない', op: 'edit', file: CORE, find: 'const CURRENCY_WORDS = /円|日元|日圓|日币|日幣|', replace: 'const CURRENCY_WORDS = /日币|日幣|' },
];

const CONFIG = 'app.config.js';
const FLAG_COPY = 'src/config/multilingual-ui-flag.json'; // 多言語の公開フラグ（feature-flags.ts の SHOW_MULTILINGUAL_UI）の写し。app.config.js が読む
const FLAGS_TS = 'src/config/feature-flags.ts';
const EAS = 'eas.json';
const ADD_LOCALES_LINE = 'if (shouldAddPermissionLocales({ env: process.env, showMultilingualUi: MULTILINGUAL_UI_FLAG })) out = withPermissionLocales(out);';
const LOCALE_PATH_LINE = 'locales[lang] = `./locales/ios/${lang}.json`;';
// 配線（権限の文の locales。H-X41・2026-12-06）：app.json には書かず、app.config.js が「多言語の公開フラグが真」か「開発の版の環境」の時だけ足す。
// 止めるのは src/i18n/permission-strings-wiring.test.mjs（W1〜W8）。W-06 は言語のメニューの印だけが開発の版の印になる profile（development）、W-07 は開発専用アプリの印だけの env で止まる
const WIRING = [
  // 足す条件
  { id: 'W-01 配線：条件を外して本番でも足す', op: 'edit', file: CONFIG, find: ADD_LOCALES_LINE, replace: 'if (true) out = withPermissionLocales(out);' },
  { id: 'W-02 配線：どの Build でも足さない', op: 'edit', file: CONFIG, find: ADD_LOCALES_LINE, replace: 'if (false) out = withPermissionLocales(out);' },
  { id: 'W-03 配線：判定から開発の版の条件を外す（公開フラグだけ）', op: 'edit', file: CONFIG, find: 'return showMultilingualUi === true || isDevelopmentBuild(env);', replace: 'return showMultilingualUi === true;' },
  { id: 'W-04 配線：判定から公開フラグの条件を外す（開発の版だけ）', op: 'edit', file: CONFIG, find: 'return showMultilingualUi === true || isDevelopmentBuild(env);', replace: 'return isDevelopmentBuild(env);' },
  { id: 'W-05 配線：公開フラグが真偽値でなくても止めない', op: 'edit', file: CONFIG, find: "if (typeof showMultilingualUi !== 'boolean') throw new Error(", replace: 'if (false) throw new Error(' },
  { id: 'W-06 配線：開発の版の条件から言語のメニューの印（TABIRATE_IOS_LANGUAGE_MENU）を外す', op: 'edit', file: CONFIG, find: "return env.TABIRATE_IOS_LANGUAGE_MENU === '1' || (", replace: 'return (' },
  { id: 'W-07 配線：開発の版の条件から開発専用アプリの印（TABIRATE_APP_VARIANT）を外す', op: 'edit', file: CONFIG, find: "|| (env.TABIRATE_APP_VARIANT !== undefined && env.TABIRATE_APP_VARIANT !== '');", replace: ';' },
  { id: 'W-08 配線：開発専用アプリの印が空の値でも開発の版とみなす', op: 'edit', file: CONFIG, find: "env.TABIRATE_APP_VARIANT !== undefined && env.TABIRATE_APP_VARIANT !== '')", replace: 'env.TABIRATE_APP_VARIANT !== undefined)' },
  // フラグの写し
  { id: 'W-09 配線：app.config.js が写しを読まず false を直書きする', op: 'edit', file: CONFIG, find: "const MULTILINGUAL_UI_FLAG = require('./src/config/multilingual-ui-flag.json').SHOW_MULTILINGUAL_UI;", replace: 'const MULTILINGUAL_UI_FLAG = false;' },
  { id: 'W-10 配線：app.config.js が写しを読まず true を直書きする（本番にも入る）', op: 'edit', file: CONFIG, find: "const MULTILINGUAL_UI_FLAG = require('./src/config/multilingual-ui-flag.json').SHOW_MULTILINGUAL_UI;", replace: 'const MULTILINGUAL_UI_FLAG = true;' },
  { id: 'W-11 配線：写しだけ true（TS の定数は false のまま）', op: 'edit', file: FLAG_COPY, find: '"SHOW_MULTILINGUAL_UI": false', replace: '"SHOW_MULTILINGUAL_UI": true' },
  { id: 'W-12 配線：TS の定数だけ true（写しは false のまま）', op: 'edit', file: FLAGS_TS, find: 'export const SHOW_MULTILINGUAL_UI = false;', replace: 'export const SHOW_MULTILINGUAL_UI = true;' },
  { id: 'W-13 配線：写しに余分なキーがある', op: 'edit', file: FLAG_COPY, find: '"SHOW_MULTILINGUAL_UI": false', replace: '"SHOW_MULTILINGUAL_UI": false,\n  "SHOW_REGIONAL_FORMATS": false' },
  { id: 'W-14 配線：写しの値が文字列 "false"（真偽値でない）', op: 'edit', file: FLAG_COPY, find: '"SHOW_MULTILINGUAL_UI": false', replace: '"SHOW_MULTILINGUAL_UI": "false"' },
  // 足す中身
  { id: 'W-15 配線：locales の参照先のパスを間違える（ios/ が無い）', op: 'edit', file: CONFIG, find: LOCALE_PATH_LINE, replace: 'locales[lang] = `./locales/${lang}.json`;' },
  { id: 'W-16 配線：locales に13言語以外（ru）が入る', op: 'edit', file: CONFIG, find: 'return { ...config, locales, ios: { ...config.ios, infoPlist: { ...config.ios?.infoPlist, CFBundleAllowMixedLocalizations: true } } };', replace: "locales.ru = './locales/ios/ru.json';\n  return { ...config, locales, ios: { ...config.ios, infoPlist: { ...config.ios?.infoPlist, CFBundleAllowMixedLocalizations: true } } };" },
  { id: 'W-17 配線：locales から fr が落ちる', op: 'edit', file: CONFIG, find: 'for (const lang of IOS_APP_LANGUAGES) locales[lang] =', replace: "for (const lang of IOS_APP_LANGUAGES.filter((l) => l !== 'fr')) locales[lang] =" },
  { id: 'W-18 配線：pt が id の文のファイルを指す（取り違え）', op: 'edit', file: CONFIG, find: LOCALE_PATH_LINE, replace: "locales[lang] = `./locales/ios/${lang === 'pt' ? 'id' : lang}.json`;" },
  { id: 'W-19 配線：足す関数が元の設定を書き換える', op: 'edit', file: CONFIG, find: 'return { ...config, locales, ios: { ...config.ios, infoPlist: { ...config.ios?.infoPlist, CFBundleAllowMixedLocalizations: true } } };', replace: 'config.locales = locales;\n  return config;' },
  { id: 'W-20 配線：locales と一緒に CFBundleAllowMixedLocalizations を足さない', op: 'edit', file: CONFIG, find: 'return { ...config, locales, ios: { ...config.ios, infoPlist: { ...config.ios?.infoPlist, CFBundleAllowMixedLocalizations: true } } };', replace: 'return { ...config, locales };' },
  { id: 'W-21 配線：app.json に locales があっても止めない（上書きして足す）', op: 'edit', file: CONFIG, find: 'if (config.locales !== undefined) throw new Error(', replace: 'if (false) throw new Error(' },
  // app.json・eas.json
  { id: 'W-22 配線：app.json に locales を直に書く（本番にも出る）', op: 'edit', file: APP, find: '"orientation": "portrait",', replace: '"orientation": "portrait",\n    "locales": { "ja": "./locales/ios/ja.json" },' },
  { id: 'W-23 配線：app.json に CFBundleAllowMixedLocalizations を足す', op: 'edit', file: APP, find: '"ITSAppUsesNonExemptEncryption": false', replace: '"ITSAppUsesNonExemptEncryption": false,\n        "CFBundleAllowMixedLocalizations": true' },
  { id: 'W-24 配線：eas.json の production に言語のメニューの印（開発の版の印）が入る', op: 'edit', file: EAS, find: '"autoIncrement": true,\n      "env": {', replace: '"autoIncrement": true,\n      "env": {\n        "TABIRATE_IOS_LANGUAGE_MENU": "1",' },
  { id: 'W-25 配線：eas.json の development から言語のメニューの印が消える', op: 'edit', file: EAS, find: '"TABIRATE_IOS_LANGUAGE_MENU": "1",\n        "EXPO_PUBLIC_PRO_PLUS_QA": "0",', replace: '"EXPO_PUBLIC_PRO_PLUS_QA": "0",' },
  // 文のファイルの形（Expo の読み取りで Android に漏れる・iOS に出ない）
  { id: 'W-26 配線：ko の文のファイルの最上位に ios の外のキー（Android へ漏れる）', op: 'edit', file: L('ko'), find: '{\n  "ios": {', replace: '{\n  "NSCameraUsageDescription": "x",\n  "ios": {' },
  { id: 'W-27 配線：ja の文のファイルの ios を android に変える（iOS に何も出ない）', op: 'edit', file: L('ja'), find: '"ios": {', replace: '"android": {' },
  // 本番相当の profile に開発の版の印が入ったら Build を止める守り（expo.dev の環境変数の誤設定。W8）
  { id: 'W-28 配線：開発の印の守りを設定の関数が呼ばない', op: 'edit', file: CONFIG, find: 'assertNoDevelopmentMarkInReleaseProfile(process.env);', replace: '' },
  { id: 'W-29 配線：開発の印の守りが何も止めない', op: 'edit', file: CONFIG, find: 'if (isDevelopmentBuild(env)) {', replace: 'if (false) {' },
  { id: 'W-30 配線：開発の印の守りの対象から testflight-proplus-qa を外す', op: 'edit', file: CONFIG, find: "const RELEASE_PROFILES = ['production', 'preview', QA_PROFILE];", replace: "const RELEASE_PROFILES = ['production', 'preview'];" },
  { id: 'W-31 配線：開発の印の守りの対象から preview を外す', op: 'edit', file: CONFIG, find: "const RELEASE_PROFILES = ['production', 'preview', QA_PROFILE];", replace: "const RELEASE_PROFILES = ['production', QA_PROFILE];" },
  { id: 'W-32 配線：開発の印の守りの対象から production を外す', op: 'edit', file: CONFIG, find: "const RELEASE_PROFILES = ['production', 'preview', QA_PROFILE];", replace: "const RELEASE_PROFILES = ['preview', QA_PROFILE];" },
  { id: 'W-33 配線：開発の印の守りが開発の profile でも止める（対象の絞りを外す）', op: 'edit', file: CONFIG, find: 'if (!RELEASE_PROFILES.includes(profile)) return;', replace: 'if (false) return;' },
  { id: 'W-34 配線：開発の印の守りが EAS の Build でない時（EAS_BUILD_PROFILE が無い・空）も止める', op: 'edit', file: CONFIG, find: 'if (!RELEASE_PROFILES.includes(profile)) return;', replace: "if (profile !== undefined && profile !== '' && !RELEASE_PROFILES.includes(profile)) return;" },
  { id: 'W-35 配線：開発の印の守りが言語のメニューの印だけを見る（開発専用アプリの印を見ない）', op: 'edit', file: CONFIG, find: 'if (isDevelopmentBuild(env)) {', replace: "if (env.TABIRATE_IOS_LANGUAGE_MENU === '1') {" },
  { id: 'W-36 配線：開発の印の守りが開発専用アプリの印だけを見る（言語のメニューの印を見ない）', op: 'edit', file: CONFIG, find: 'if (isDevelopmentBuild(env)) {', replace: "if (env.TABIRATE_APP_VARIANT !== undefined && env.TABIRATE_APP_VARIANT !== '') {" },
];
MUTANTS.push(...WIRING);

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  const failedFiles = [...(r.stdout + r.stderr).matchAll(/^(?:test at |✖ )(src[\\/][^\s:]+\.test\.mjs)/gm)].map((m) => m[1].replace(/\\/g, '/'));
  return { ok: r.status === 0, failedFiles: [...new Set(failedFiles)] };
}

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const picks = args.filter((a) => a !== '--check');
const unknownFlag = picks.find((a) => a.startsWith('--'));
if (unknownFlag) {
  console.error(`知らない引数: ${unknownFlag}（使えるのは --check と、変異の番号・id）`);
  process.exit(4);
}

// 番号は 1 始まりの並び順、id は先頭の語（`P-05`）の完全一致（大文字小文字は区別しない）。何も指定しなければ全部。
const idKey = (m) => m.id.split(/\s/)[0].toLowerCase();
const wanted = new Set();
for (const a of picks) {
  const index = /^\d+$/.test(a) ? Number(a) - 1 : MUTANTS.findIndex((m) => idKey(m) === a.toLowerCase());
  if (!(index >= 0 && index < MUTANTS.length)) {
    console.error(`指定「${a}」に当たる変異が無い（番号は 1〜${MUTANTS.length}・id は ${MUTANTS[0].id.split(/\s/)[0]} のような先頭の語）`);
    process.exit(4);
  }
  wanted.add(index);
}
const targets = MUTANTS.filter((_, i) => wanted.size === 0 || wanted.has(i));

const toLf = (s) => s.replace(/\r\n/g, '\n');

/**
 * 変異を書く前に、元のバイト列と壊した後のバイト列を作る（ファイルは書かない）。当てられなければ { problem }。
 * original＝戻す時に書くバイト列（create は null＝戻す時に消す）／mutated＝壊した後のバイト列（remove は null＝消す）。
 */
function plan(m) {
  const file = path.join(ROOT, m.file);
  if (m.op === 'edit') {
    if (!fs.existsSync(file)) return { m, problem: `${m.file} が無い` };
    const original = fs.readFileSync(file);
    const crlf = original.includes('\r\n');
    const text = toLf(original.toString('utf8'));
    const count = text.split(m.find).length - 1;
    if (count !== 1) return { m, problem: `find が ${count} か所（1か所でなければ当てられない）` };
    const mutated = text.replace(m.find, () => m.replace);
    return { m, file, original, mutated: Buffer.from(crlf ? mutated.replace(/\n/g, '\r\n') : mutated, 'utf8') };
  }
  if (m.op === 'remove') {
    if (!fs.existsSync(file)) return { m, problem: `消す対象 ${m.file} が無い` };
    return { m, file, original: fs.readFileSync(file), mutated: null };
  }
  if (m.op === 'create') {
    if (fs.existsSync(file)) return { m, problem: `${m.file} が既にある` };
    return { m, file, original: null, mutated: Buffer.from(m.content, 'utf8') };
  }
  throw new Error(`知らない op: ${m.op}`);
}

function applyMutation(p) {
  if (p.mutated === null) fs.unlinkSync(p.file);
  else fs.writeFileSync(p.file, p.mutated);
}

/** 元のバイト列へ戻し、戻ったかを確かめる（create は消す）。 */
function restoreOriginal(p) {
  if (p.original === null) {
    fs.rmSync(p.file, { force: true });
    if (fs.existsSync(p.file)) throw new Error(`${p.m.file} を消せなかった`);
    return;
  }
  fs.writeFileSync(p.file, p.original);
  if (!fs.readFileSync(p.file).equals(p.original)) throw new Error(`${p.m.file} を元へ戻せなかった`);
}

const plans = targets.map((m) => plan(m));
const broken = plans.filter((p) => p.problem);

if (checkOnly) {
  for (const p of broken) console.log(`BROKEN ${p.m.id}：${p.problem}`);
  console.log(`変異 ${plans.length} 件を確認（試験は走らせない・ファイルは書かない）：当たらない ${broken.length} 件`);
  process.exit(broken.length === 0 ? 0 : 3);
}

// 壊す前に全部確かめる（1件でも当たらなければ、何も書かずに止まる）
if (broken.length > 0) {
  for (const p of broken) console.error(`変異「${p.m.id}」：${p.problem}`);
  process.exit(3);
}

const base = runTests();
if (!base.ok) {
  console.error('変異を入れる前の試験が通らない：', base.failedFiles.join(', '));
  process.exit(2);
}

// 書き換え中の変異（途中で異常終了・中断しても、終了時に元のバイト列へ戻す）
let active = null;
const restoreActive = () => {
  if (active === null) return;
  restoreOriginal(active);
  active = null;
};
process.on('exit', restoreActive);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const results = [];
let survivors = 0;
for (const p of plans) {
  active = p;
  try {
    applyMutation(p);
    const r = runTests();
    results.push({ id: p.m.id, killed: !r.ok, by: r.failedFiles });
    if (r.ok) survivors++;
  } finally {
    restoreActive();
  }
}
for (const r of results) console.log(`${r.killed ? '止まった' : '抜けた  '}  ${r.id}${r.killed ? `  ← ${r.by.map((f) => path.basename(f)).join('・')}` : ''}`);
console.log(`\n変異 ${results.length} 件・生き残り ${survivors} 件`);
process.exit(survivors === 0 ? 0 : 1);
