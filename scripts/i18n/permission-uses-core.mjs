/**
 * 権限の API を使うコードと、権限の文・app.json の対応の検査の中身（GX-17p 中②・中④・2026-12-05）。
 * React・RN・ファイル・設定の読み込みに依存しない純粋な関数と表だけを置く（ファイルを読むのは `permission-sources.mjs`）。
 * 使い手：`permission-strings-core.mjs` の `checkPermissionStrings`（`sources` を渡された時だけ呼ぶ）・`src/i18n/permission-strings.test.mjs`。
 *
 * 検査の項目（番号は `permission-strings-core.mjs` の ①〜⑨ の続き）：
 *   ⑩ 用途の表（`PERMISSION_USES`）：
 *       a. 表の各行のコード（`file` に `needle`）が実際にある・表の権限のキーが app.json から導いた集合にある・導いたキーごとに行がある
 *       b. **コードの走査**：権限の API（カメラ・写真・マイク・音声認識・位置情報・カレンダー）を使うファイルは、その権限の行が表にある
 *          （表が手書きなので、足した用途が表から漏れる穴＝`converter.tsx`・Pro+ の添付が漏れていた穴を塞ぐ）
 *       c. 表の各行の「用途の語」（`concept`）が、13 言語の文に書いてある（言語ごとの語は `CONCEPTS`）
 *       d. 写真ライブラリを選ぶ呼び出しは、編集（`allowsEditing: true`）・動画・ライブフォトを使わない（使うと PHPicker でなくなる／動画を選ぶと iOS が写真の許可を求める）
 *       e. 自作のネイティブ（`modules/`）が権限の API を直に使わない
 *   ⑪ カレンダー：読む API（`getEventsAsync` など）・直に書く API を使うなら `NSCalendarsFullAccessUsageDescription` が要る／使わないなら要らない。
 *       リマインダーの API も同じ（`NSReminders…`）。`expo-calendar` は `legacy` だけ（新しい形の API は一覧に無い）。
 *       iOS 17 以降の `requestCalendarPermissionsAsync` はフルアクセスを求める（`requestFullAccessToEvents`）ので、`< 17` の条件の中だけで呼ぶ
 *   ⑫ 常時の位置情報：キー（`NSLocationAlways…`）・plugin の引数・`UIBackgroundModes`・Android の権限・API・ファイルのどれにも無い
 * 限界：コードの走査は、名前（API・import）の文字列を見る（コメントは除く）。動的に作った名前・別名の import は見えない。
 *   用途の語は、文に入っているかだけを見る（意味・訳の良し悪しは見ない＝母語の確認 H-X08）。
 *   「読む API はフルアクセスが要る」は、expo-calendar の実装（`CalendarPermissionsRequester.swift`：iOS 17 以降は `requestFullAccessToEvents`・
 *   キー `NSCalendarsFullAccessUsageDescription`）の読みで、実機では確かめていない。直に書く API（`createEventAsync` など）を同じ扱いにするのは安全側の置き方。
 */

const CAMERA = 'NSCameraUsageDescription';
const PHOTO = 'NSPhotoLibraryUsageDescription';
const MIC = 'NSMicrophoneUsageDescription';
const SPEECH = 'NSSpeechRecognitionUsageDescription';
const LOCATION = 'NSLocationWhenInUseUsageDescription';
const CAL_WRITE_ONLY = 'NSCalendarsWriteOnlyAccessUsageDescription';
const CAL = 'NSCalendarsUsageDescription';

export const CALENDAR_FULL_ACCESS_KEY = 'NSCalendarsFullAccessUsageDescription';
export const REMINDER_KEYS = ['NSRemindersUsageDescription', 'NSRemindersFullAccessUsageDescription'];
export const ALWAYS_LOCATION_KEYS = ['NSLocationAlwaysAndWhenInUseUsageDescription', 'NSLocationAlwaysUsageDescription'];

/**
 * 用途の表：どのファイルがどの権限（Info.plist のキー）を使うか。
 * `use`＝用途（日本語の説明）・`file`＝コードのファイル・`needle`＝そのファイルにある呼び出し・
 * `concept`＝文に書かれているべき用途の語（`CONCEPTS` の名前。`null`＝この表では文との対応を見ない）。
 * 足す時：権限の API を使うファイルを足したら、ここに行を足し、`concept` の語を13言語の文に入れる（コードの走査が、足し忘れを ⑩ で止める）。
 */
export const PERMISSION_USES = [
  { key: CAMERA, use: '値札・メニューを読み取る（ライブのカメラ）', file: 'src/components/camera/CameraPreview.native.tsx', needle: 'CameraView', concept: 'scan-price' },
  { key: CAMERA, use: '翻訳（ライブ翻訳のカメラ）', file: 'src/components/live-text/LiveTranslationCamera.tsx', needle: 'CameraView', concept: 'translate' },
  { key: CAMERA, use: '商品の写真を撮る（ホームの撮影）', file: 'src/app/(tabs)/index.tsx', needle: 'launchCameraAsync', concept: 'product-photo' },
  { key: CAMERA, use: '商品の写真を撮る（記録の編集）', file: 'src/app/(tabs)/history/item-edit.tsx', needle: 'launchCameraAsync', concept: 'product-photo' },
  { key: CAMERA, use: '写真の文章を翻訳（撮影）', file: 'src/app/(tabs)/translation.tsx', needle: 'launchCameraAsync', concept: 'translate' },
  { key: PHOTO, use: '写真を記録に付ける（ホーム：写真ライブラリから選ぶ）', file: 'src/app/(tabs)/index.tsx', needle: 'launchImageLibraryAsync', concept: 'record-photo' },
  { key: PHOTO, use: '記録の写真を選び直す（記録の編集）', file: 'src/app/(tabs)/history/item-edit.tsx', needle: 'launchImageLibraryAsync', concept: 'record-photo' },
  { key: PHOTO, use: '手入力の記録に写真を付ける（換算の画面）', file: 'src/app/(tabs)/converter.tsx', needle: 'launchImageLibraryAsync', concept: 'record-photo' },
  { key: PHOTO, use: '写真の文章を翻訳（写真ライブラリから選ぶ）', file: 'src/app/(tabs)/translation.tsx', needle: 'launchImageLibraryAsync', concept: 'photo-translate' },
  { key: PHOTO, use: 'Pro+ の旅行の添付に画像を追加', file: 'src/hooks/use-attachment-image-add.ts', needle: 'launchImageLibraryAsync', concept: 'attachment' },
  { key: MIC, use: '話した内容を翻訳（音声入力）', file: 'src/lib/speech-recognition-service.ts', needle: 'requestPermissionsAsync', concept: null },
  { key: MIC, use: '話した内容を翻訳（リアルタイム音声の取り込み）', file: 'src/lib/ai/voice-audio.native.ts', needle: 'AudioRecorder', concept: null },
  { key: SPEECH, use: '話した内容を文字にして翻訳', file: 'src/lib/speech-recognition-service.ts', needle: 'requestPermissionsAsync', concept: null },
  { key: LOCATION, use: '買い物マップで今の場所からの距離・買った場所の記録', file: 'src/lib/proplus/device-services.ts', needle: 'requestForegroundPermissionsAsync', concept: null },
  { key: LOCATION, use: '現在地を出す画面（買い物マップ）', file: 'src/app/proplus/map.tsx', needle: 'getCurrentLocation', concept: null },
  { key: LOCATION, use: '買った場所を記録する画面', file: 'src/hooks/use-place-location.ts', needle: 'getCurrentLocation', concept: null },
  { key: CAL_WRITE_ONLY, use: '旅行の予定をカレンダーへ追加', file: 'src/lib/proplus/device-services.ts', needle: 'createEventInCalendarAsync', concept: null },
  { key: CAL, use: '旅行の予定をカレンダーへ追加（iOS 16 は権限の確認）', file: 'src/lib/proplus/device-services.ts', needle: 'requestCalendarPermissionsAsync', concept: null },
];

/**
 * 用途の語（`concept`）の、言語ごとの目印（小文字・NFC。文に1つでも含まれればよい）。`null`＝その言語の文には、まだ書いていない（既知の差）。
 * 既知の差：ja のカメラの文に「商品の写真を撮る」が無い（12 言語には在る）。ja の文は `app.json` と1字も違わない（検査④）ので、直す時は
 * `app.json`・`locales/ios/ja.json` を一緒に変える。カメラの ja の文は「円換算」の言い方（H-GX17p-1）と同じ Human の判断で変える（試験が差の数を固定している）。
 */
export const CONCEPTS = {
  'record-photo': {
    ja: ['記録'], en: ['record'], ko: ['기록'], 'zh-Hans': ['记录'], 'zh-Hant': ['記錄'], th: ['รายการ'], es: ['registro'], fr: ['enregistrement'],
    de: ['eintr'], pt: ['registro'], id: ['catatan'], vi: ['bản ghi'], it: ['registrazion'],
  },
  attachment: {
    ja: ['添付'], en: ['attachment'], ko: ['첨부'], 'zh-Hans': ['附件'], 'zh-Hant': ['附件'], th: ['ไฟล์แนบ'], es: ['adjunto'], fr: ['pièce'],
    de: ['anhang'], pt: ['anexo'], id: ['lampiran'], vi: ['đính kèm'], it: ['allegat'],
  },
  translate: {
    ja: ['翻訳'], en: ['translat'], ko: ['번역'], 'zh-Hans': ['翻译'], 'zh-Hant': ['翻譯'], th: ['แปลข้อความ'], es: ['traduc'], fr: ['traduire'],
    de: ['übersetz'], pt: ['traduz'], id: ['erjemah'], vi: ['dịch'], it: ['tradur'],
  },
  'photo-translate': {
    ja: ['写真の文章を翻訳'], en: ['translate text in photos'], ko: ['사진 속 글을 번역'], 'zh-Hans': ['翻译照片中的文字'], 'zh-Hant': ['翻譯照片中的文字'], th: ['แปลข้อความในรูปภาพ'],
    es: ['traducir el texto de las fotos'], fr: ['traduire le texte des photos'], de: ['text in fotos zu übersetzen'], pt: ['traduzir o texto das fotos'],
    id: ['menerjemahkan teks dalam foto'], vi: ['dịch văn bản trong ảnh'], it: ['tradurre il testo nelle foto'],
  },
  'scan-price': {
    ja: ['値札'], en: ['price tag'], ko: ['가격표'], 'zh-Hans': ['价签'], 'zh-Hant': ['價格標籤'], th: ['ป้ายราคา'], es: ['etiquetas de precio'], fr: ['étiquettes de prix'],
    de: ['preisschild'], pt: ['etiquetas de preço'], id: ['label harga'], vi: ['nhãn giá'], it: ['cartellini'],
  },
  'product-photo': {
    ja: null, en: ['photos of products'], ko: ['상품 사진'], 'zh-Hans': ['商品照片'], 'zh-Hant': ['商品照片'], th: ['ถ่ายรูปสินค้า'], es: ['fotografiar productos'],
    fr: ['photographier des produits'], de: ['fotografieren von produkten'], pt: ['fotografar produtos'], id: ['memotret produk'], vi: ['chụp ảnh sản phẩm'], it: ['fotografare prodotti'],
  },
};

/** コードの走査の規則：この API の名前・この module の import があるファイルは、`keys` の権限の行が表に要る */
export const API_RULES = [
  { label: 'カメラ（expo-camera・撮影）', keys: [CAMERA], names: ['launchCameraAsync', 'requestCameraPermissionsAsync', 'getCameraPermissionsAsync', 'useCameraPermissions', 'CameraView'], modules: ['expo-camera'] },
  { label: '写真ライブラリ（expo-image-picker）', keys: [PHOTO], names: ['launchImageLibraryAsync', 'requestMediaLibraryPermissionsAsync', 'getMediaLibraryPermissionsAsync', 'useMediaLibraryPermissions'], modules: [] },
  { label: 'マイク（react-native-audio-api）', keys: [MIC], names: [], modules: ['react-native-audio-api'] },
  { label: 'マイク・音声認識（expo-speech-recognition）', keys: [MIC, SPEECH], names: [], modules: ['expo-speech-recognition'] },
  { label: '位置情報（expo-location）', keys: [LOCATION], names: [], modules: ['expo-location'] },
  { label: 'カレンダー（expo-calendar）', keys: [CAL_WRITE_ONLY, CAL], names: [], modules: ['expo-calendar'] },
];

/** expo-calendar の legacy の API（`node_modules/expo-calendar/build/legacy/Calendar.d.ts` の関数名）の分け方 */
export const CALENDAR_READ_APIS = ['getEventsAsync', 'getEventAsync', 'getCalendarsAsync', 'getDefaultCalendarAsync', 'getAttendeesForEventAsync', 'getSourcesAsync', 'getSourceAsync'];
export const CALENDAR_DIRECT_WRITE_APIS = [
  'createEventAsync', 'updateEventAsync', 'deleteEventAsync', 'createCalendarAsync', 'updateCalendarAsync', 'deleteCalendarAsync',
  'createAttendeeAsync', 'updateAttendeeAsync', 'deleteAttendeeAsync',
];
export const REMINDER_APIS = [
  'getRemindersAsync', 'getReminderAsync', 'createReminderAsync', 'updateReminderAsync', 'deleteReminderAsync', 'requestRemindersPermissionsAsync', 'getRemindersPermissionsAsync',
];
/** iOS 17 以降は「フルアクセス」を求める。`< 17` の条件の中だけで呼ぶ（device-services.ts の iosMajor() < 17） */
export const CALENDAR_PERMISSION_REQUEST_APIS = ['requestCalendarPermissionsAsync', 'requestPermissionsAsync'];

/** 常時・バックグラウンドの位置情報の API（expo-location・expo-task-manager・ネイティブ） */
export const BACKGROUND_LOCATION_APIS = [
  'requestBackgroundPermissionsAsync', 'getBackgroundPermissionsAsync', 'useBackgroundPermissions', 'isBackgroundLocationAvailableAsync',
  'startLocationUpdatesAsync', 'stopLocationUpdatesAsync', 'hasStartedLocationUpdatesAsync',
  'startGeofencingAsync', 'stopGeofencingAsync', 'hasStartedGeofencingAsync', 'allowsBackgroundLocationUpdates', 'requestAlwaysAuthorization', 'showsBackgroundLocationIndicator',
];
export const BACKGROUND_LOCATION_MODULES = ['expo-task-manager'];

/** 自作のネイティブ（`modules/`）が直に使うと権限が要る iOS の API（今は無い） */
export const NATIVE_PERMISSION_APIS = [
  'AVCaptureDevice\\.requestAccess', 'PHPhotoLibrary', 'PHPickerViewController', 'CLLocationManager', 'EKEventStore', 'SFSpeechRecognizer',
  'requestRecordPermission', 'AVAudioSession', 'CNContactStore', 'requestWhenInUseAuthorization', 'UNUserNotificationCenter',
];

/** コメントを除く（`/* … *\/` と、行の頭の `//`）。文字列の中の `/*` までは見ない（簡易） */
export function stripComments(text) {
  const hit = STRIP_CACHE.get(text);
  if (hit !== undefined) return hit;
  const out = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  if (STRIP_CACHE.size > 4000) STRIP_CACHE.clear();
  STRIP_CACHE.set(text, out);
  return out;
}
/** 同じ中身を何度も読む試験（言語×用途の総当たり）のための記憶。キーは中身そのものなので、中身が違えば別の項目＝結果は変わらない */
const STRIP_CACHE = new Map();

/** 正規表現は作り直さない（`g` なしなので使い回して安全） */
const RX_CACHE = new Map();
const cachedRx = (key, make) => {
  let rx = RX_CACHE.get(key);
  if (rx === undefined) {
    rx = make();
    RX_CACHE.set(key, rx);
  }
  return rx;
};
const wordRx = (names) => cachedRx(`w:${names.join('|')}`, () => new RegExp(`\\b(?:${names.join('|')})\\b`));
/** `from 'x'`・`require('x')`・`import('x')`（`x/サブパス` も） */
const moduleRx = (mod) => cachedRx(`m:${mod}`, () => new RegExp(`(?:from\\s+|require\\(\\s*|import\\(\\s*)['"]${mod}(?:/[\\w.-]+)?['"]`));
const hasWord = (text, names) => names.length > 0 && wordRx(names).test(text);
const hasModule = (text, mods) => mods.some((m) => moduleRx(m).test(text));

function push(problems, code, lang, key, message) {
  problems.push({ code, lang, key: key ?? null, message });
}

const nfc = (s) => String(s).normalize('NFC').toLowerCase();

/**
 * 権限の API を使うコードの走査：規則ごとに、使っているファイルの一覧を返す。
 * @param {Record<string, string>} sources 相対パス → 中身
 * @returns {{ rule: object, file: string }[]}
 */
export function scanApiUses(sources) {
  const found = [];
  for (const [file, raw] of Object.entries(sources)) {
    const text = stripComments(raw);
    for (const rule of API_RULES) {
      if (hasWord(text, rule.names) || hasModule(text, rule.modules)) found.push({ rule, file });
    }
  }
  return found;
}

/**
 * @param {{
 *   appJson: unknown,
 *   expectedKeys: string[],                                  // app.json から導いた Info.plist のキー（deriveExpectedStrings）
 *   strings: Record<string, Record<string, unknown>>,        // 言語 → { キー: 文 }（読めた言語だけ）
 *   langs: string[],
 *   sources: Record<string, string>,                         // collectSources の結果
 *   uses?: typeof PERMISSION_USES,                           // 試験が表を差し替える時だけ
 *   concepts?: typeof CONCEPTS,
 * }} input
 * @returns {{ code: string, lang: string | null, key: string | null, message: string }[]}
 */
export function checkPermissionUses({ appJson, expectedKeys, strings, langs, sources, uses = PERMISSION_USES, concepts = CONCEPTS }) {
  const problems = [];
  const expo = appJson?.expo ?? appJson ?? {};
  const stripped = Object.fromEntries(Object.entries(sources).map(([f, t]) => [f, stripComments(t)]));

  // ⑩a 表の各行：コードがある・キーが app.json から導かれる・導いたキーごとに行がある
  for (const u of uses) {
    if (!Object.hasOwn(stripped, u.file)) {
      push(problems, '⑩', null, u.key, `用途の表の「${u.use}」：${u.file} が無い（動かした・消した。用途が残るか確かめ、表と文を直す）`);
    } else if (!stripped[u.file].includes(u.needle)) {
      push(problems, '⑩', null, u.key, `用途の表の「${u.use}」：${u.file} に ${u.needle} が無い（用途が消えた？ 文を見直す）`);
    }
    if (!expectedKeys.includes(u.key)) push(problems, '⑩', null, u.key, `用途の表の「${u.use}」の権限 ${u.key} が app.json から導いた集合に無い（表の行が古い）`);
  }
  for (const key of expectedKeys) {
    if (!uses.some((u) => u.key === key)) push(problems, '⑩', null, key, '用途の表に、この権限の行が無い');
  }

  // ⑩b コードの走査：権限の API を使うファイルに、その権限の行がある
  for (const { rule, file } of scanApiUses(sources)) {
    for (const key of rule.keys) {
      if (!uses.some((u) => u.key === key && u.file === file)) {
        push(problems, '⑩', null, key, `${file} が ${rule.label} を使うが、用途の表（PERMISSION_USES）に ${key} の行が無い（文に書いていない用途の疑い。表と13言語の文に足す）`);
      }
    }
  }

  // ⑩c 用途の語が、13言語の文に書いてある
  for (const u of uses) {
    if (u.concept === null || u.concept === undefined) continue;
    const table = concepts[u.concept];
    if (!table) {
      push(problems, '⑩', null, u.key, `用途の表の「${u.use}」：用途の語「${u.concept}」が CONCEPTS に無い`);
      continue;
    }
    for (const lang of langs) {
      const stems = table[lang];
      if (stems === null) continue; // 既知の差（CONCEPTS の注）
      if (!Array.isArray(stems) || stems.length === 0) {
        push(problems, '⑩', lang, u.key, `用途の語「${u.concept}」の ${lang} の目印が CONCEPTS に無い`);
        continue;
      }
      const sentence = strings[lang]?.[u.key];
      if (typeof sentence !== 'string') continue; // ファイル・キーが無い／文字列でないのは ①②③ で報告済み
      const body = nfc(sentence);
      if (!stems.some((s) => body.includes(nfc(s)))) {
        push(problems, '⑩', lang, u.key, `用途「${u.use}」（${u.file}）の語（${stems.join(' | ')}）が文に無い（コードが使っている用途を、文に書く）`);
      }
    }
  }

  // ⑩d 写真ライブラリを選ぶ呼び出しは、PHPicker のまま（編集なし・画像だけ）
  for (const [file, text] of Object.entries(stripped)) {
    if (!/\blaunchImageLibraryAsync\b/.test(text)) continue;
    if (/allowsEditing\s*:\s*true/.test(text)) push(problems, '⑩', null, PHOTO, `${file}：写真ライブラリの選択で allowsEditing: true（旧い UIImagePickerController になる。写真の確認が出ない前提が変わる＝TEST_CHECKLIST #149 を見直す）`);
    if (/['"](?:videos|livePhotos)['"]/.test(text)) push(problems, '⑩', null, PHOTO, `${file}：写真ライブラリの選択に動画・ライブフォト（動画を選ぶと iOS が写真の許可を求める。#149 を見直す）`);
  }

  // ⑩e 自作のネイティブが権限の API を直に使わない
  const nativeRx = new RegExp(`\\b(?:${NATIVE_PERMISSION_APIS.join('|')})\\b`);
  for (const [file, text] of Object.entries(stripped)) {
    if (!file.startsWith('modules/') || !/\.(swift|kt|m|mm|java)$/.test(file)) continue;
    const m = nativeRx.exec(text);
    if (m) push(problems, '⑩', null, null, `${file}：自作のネイティブが権限の API（${m[0]}）を直に使う（用途の表・権限の文に足す）`);
  }

  // ⑪ カレンダー
  const calendarFiles = Object.entries(stripped).filter(([, text]) => hasModule(text, ['expo-calendar']));
  const readHits = [];
  const writeHits = [];
  const reminderHits = [];
  const unguarded = [];
  for (const [file, text] of calendarFiles) {
    if (/['"]expo-calendar(?:\/next)?['"]/.test(text)) {
      push(problems, '⑪', null, CALENDAR_FULL_ACCESS_KEY, `${file}：expo-calendar を legacy でなく読み込む（新しい形の API は、読む API の一覧が無い。一覧に足してから使う）`);
    }
    for (const name of CALENDAR_READ_APIS) if (wordRx([name]).test(text)) readHits.push(`${file}:${name}`);
    for (const name of CALENDAR_DIRECT_WRITE_APIS) if (wordRx([name]).test(text)) writeHits.push(`${file}:${name}`);
    for (const name of REMINDER_APIS) if (wordRx([name]).test(text)) reminderHits.push(`${file}:${name}`);
    const requestRx = new RegExp(`\\b(?:${CALENDAR_PERMISSION_REQUEST_APIS.join('|')})\\b`, 'g');
    let m;
    while ((m = requestRx.exec(text)) !== null) {
      if (!/<\s*17\b/.test(text.slice(Math.max(0, m.index - 200), m.index))) unguarded.push(`${file}:${m[0]}`);
    }
  }
  const needFull = readHits.length > 0 || writeHits.length > 0 || unguarded.length > 0;
  const hasFull = expectedKeys.includes(CALENDAR_FULL_ACCESS_KEY);
  if (needFull && !hasFull) {
    const why = [
      readHits.length > 0 && `読む API（${readHits.join('・')}）`,
      writeHits.length > 0 && `直に書く API（${writeHits.join('・')}）`,
      unguarded.length > 0 && `iOS 16 に限らない権限の要求（${unguarded.join('・')}＝iOS 17 以降はフルアクセスを求める）`,
    ].filter(Boolean).join('・');
    push(problems, '⑪', null, CALENDAR_FULL_ACCESS_KEY, `${why} を使うのに、${CALENDAR_FULL_ACCESS_KEY} が app.json から導かれない（expo-calendar の writeOnlyAccess:true では入らない。plugin の calendarPermission の文と13言語の文が要る）`);
  }
  if (!needFull && hasFull) {
    push(problems, '⑪', null, CALENDAR_FULL_ACCESS_KEY, `読む API・直に書く API を使っていないのに、${CALENDAR_FULL_ACCESS_KEY} の文がある（要らない権限の文。plugin の writeOnlyAccess を true にする）`);
  }
  const hasReminder = REMINDER_KEYS.some((k) => expectedKeys.includes(k));
  if (reminderHits.length > 0 && !hasReminder) {
    push(problems, '⑪', null, REMINDER_KEYS[1], `リマインダーの API（${reminderHits.join('・')}）を使うのに、${REMINDER_KEYS.join('・')} が app.json から導かれない（plugin の remindersPermission の文と13言語の文が要る）`);
  }
  if (reminderHits.length === 0 && hasReminder) {
    push(problems, '⑪', null, REMINDER_KEYS[1], `リマインダーの API を使っていないのに、${REMINDER_KEYS.join('・')} の文がある（要らない権限の文。plugin の remindersPermission を false にする）`);
  }

  // ⑫ 常時・バックグラウンドの位置情報
  for (const key of ALWAYS_LOCATION_KEYS) {
    if (expectedKeys.includes(key)) push(problems, '⑫', null, key, '常時の位置情報の文が app.json から導かれる（このアプリは使用中だけ。plugin の引数を false にする）');
  }
  for (const lang of langs) {
    for (const key of Object.keys(strings[lang] ?? {})) {
      if (/^NSLocationAlways/.test(key)) push(problems, '⑫', lang, key, '常時の位置情報の文が文のファイルにある（使っていない権限の文）');
    }
  }
  for (const plugin of expo.plugins ?? []) {
    if (!Array.isArray(plugin) || plugin[0] !== 'expo-location') continue;
    const args = plugin[1] && typeof plugin[1] === 'object' ? plugin[1] : {};
    for (const name of ['locationAlwaysAndWhenInUsePermission', 'locationAlwaysPermission']) {
      if (args[name] === undefined) push(problems, '⑫', null, name, `expo-location の ${name} が未指定（plugin の英語の既定の文で、常時の位置情報のキーが Info.plist に入る。false にする）`);
      else if (args[name] !== false) push(problems, '⑫', null, name, `expo-location の ${name} が false でない（常時の位置情報を使わない）`);
    }
    for (const name of ['isIosBackgroundLocationEnabled', 'isAndroidBackgroundLocationEnabled']) {
      if (args[name] === true) push(problems, '⑫', null, name, `expo-location の ${name} が true（バックグラウンドの位置情報を使う設定）`);
    }
  }
  const infoPlist = expo.ios?.infoPlist && typeof expo.ios.infoPlist === 'object' ? expo.ios.infoPlist : {};
  for (const key of Object.keys(infoPlist)) {
    if (/^NSLocationAlways/.test(key)) push(problems, '⑫', null, key, 'ios.infoPlist に常時の位置情報のキーがある');
  }
  const modes = infoPlist.UIBackgroundModes;
  if (Array.isArray(modes) && modes.includes('location')) push(problems, '⑫', null, 'UIBackgroundModes', 'ios.infoPlist の UIBackgroundModes に location がある');
  for (const p of expo.android?.permissions ?? []) {
    if (/ACCESS_BACKGROUND_LOCATION/.test(String(p))) push(problems, '⑫', null, String(p), 'android.permissions にバックグラウンドの位置情報がある');
  }
  const backgroundRx = wordRx(BACKGROUND_LOCATION_APIS);
  for (const [file, text] of Object.entries(stripped)) {
    const m = backgroundRx.exec(text);
    if (m) push(problems, '⑫', null, null, `${file}：常時・バックグラウンドの位置情報の API（${m[0]}）を使う`);
    if (hasModule(text, BACKGROUND_LOCATION_MODULES)) push(problems, '⑫', null, null, `${file}：expo-task-manager を読み込む（バックグラウンドの位置情報の道具）`);
  }
  return problems;
}
