/**
 * iOS の権限の理由の文（13 言語）の検査の中身（GX-17p・2026-12-04）。React・RN・ファイル・設定の読み込みに依存しない純粋な関数だけを置く。
 * 使い手：`scripts/i18n/check-permission-strings.mjs`（実ファイルの検査）・`src/i18n/permission-strings.test.mjs`（検査の各項目が壊し方で落ちる事）。
 * （GX-17p の ② で足す `src/i18n/permission-strings-wiring.test.mjs`（`expo.locales` の配線）も使う。① には無い。配線は H-X41 の判断待ち）
 *
 * 文のファイル：`locales/ios/<言語コード>.json`。形は `{ "ios": { "NSCameraUsageDescription": "…", … } }`。
 *   - 値を `ios` の下に置く理由：最上位に置くと Android の `strings.xml` にも同じ名前の文字列が出る
 *     （`node_modules/@expo/config-plugins/build/utils/locales.js` の `getResolvedLocalesAsync`：最上位＝両方・`ios`＝iOS だけ）
 *   - Build の時、`ios` の中身が `<言語コード>.lproj/InfoPlist.strings` になる（`build/ios/Locales.js` の `writeStringsFile`）。
 *     その書き込みは `${キー} = "${値}";` を**エスケープなしで**並べるだけなので、値に `"`・`\`・改行を入れない（③で止める）
 *
 * 言語別のアプリの名前（`ios.CFBundleDisplayName`・H-W7）は権限の文ではないので、①で取り分けて「在る・値の形」だけを見る（②〜⑨は見ない）。
 * 辞書の `app.name` との一致は `src/config/app-display-name.test.mjs`。
 * 検査の項目（番号は納品の指示書の①〜⑦。⑧⑨は足した物）：
 *   ① 13 言語のファイルが在る（読める JSON・最上位は `ios` だけ・`locales/ios` に13言語以外のファイルが無い）
 *   ② キーの集合が、`app.json` の権限の引数（文字列の物）から導いた集合と一致（引数が増えた・false になった・文が変わらず別のキーへ移った時に落ちる）
 *   ③ 値：文字列・空でない・前後の空白なし・制御文字なし・差し込みの残り（`{…}`・`$(…)`・`%`）なし・`"`・`\` なし
 *   ④ ja の値が `app.json` の日本語の文と1字も違わない
 *   ⑤ 文字：ja 以外に仮名が無い・ko に漢字が無い・ラテン文字の言語に漢字・ハングル・タイ文字が無い・zh-Hans に繁体字・zh-Hant に簡体字が無い
 *   ⑥ 文に通貨の言い切り（円・JPY・yen・通貨記号・通貨コード）が無い（ja を含む13言語。ja の「円換算」は H-X41 ①の承認に含まれるとして（H-GX17p-1。番号での個別の承認ではない）「通貨の換算」にした）
 *   ⑦ 長さの目安（案）：言語ごとの上限と下限・1 文（文の途中に句点・感嘆符・疑問符・ピリオド＋空白が無い）
 *   ⑧ 用語表（`src/i18n/glossary/<言語>.mjs`）：ja の文が含む語（値札・換算・翻訳・写真・場所・買い物マップ・旅行の予定・カレンダー…）の訳語を含む
 *   ⑨ 言語の取り違え：文字の種類がその言語に合う（ko にハングル・th にタイ文字・zh に漢字・ラテン文字の言語にラテン文字）・同じキーで他の言語と同じ文が無い
 *   ⑩〜⑫（GX-17p 中②・中④。`sources`＝アプリのコードを渡された時だけ。中身は `permission-uses-core.mjs`）：
 *   ⑩ 用途の表（どのファイルがどの権限を使うか）とコードの走査・用途の語が13言語の文にある・写真の選択が PHPicker のまま・自作のネイティブが権限の API を使わない
 *   ⑪ カレンダー：読む API・直に書く API を使うなら `NSCalendarsFullAccessUsageDescription` が要る（使わないなら要らない）
 *   ⑫ 常時・バックグラウンドの位置情報が無い（キー・plugin の引数・UIBackgroundModes・Android の権限・API・文のファイル）
 * 文のキーの集合（②）は、`app.json` の plugin の引数（文字列の物）と、`expo.ios.infoPlist` に直に書いた `NS…UsageDescription`（文字列）から導く。
 *   優先順位は plugin の実装（`@expo/config-plugins/build/ios/Permissions.js` の `permissions[key] || infoPlist[key] || 既定`）に合わせる：
 *   plugin の文字列が勝つ・plugin の引数が false のキーは消される（infoPlist にあっても効かない）。違う文が同じキーに当たる・効かない文は、②の問題として挙げる。
 *   plugin の `false` と別の plugin の文字列が同じキーに当たる時は「矛盾する指定」として問題にする（どちらが残るかは Build では確かめていない＝推測しない）
 * 限界：訳の良し悪し・意味・文法は見ない（母語の確認は H-X08）。
 */
import { checkPermissionUses } from './permission-uses-core.mjs';

export const IOS_LOCALE_DIR = 'locales/ios';
const DISPLAY_NAME_KEY = 'CFBundleDisplayName';

/** `app.json` の `expo.locales` に書く、言語の文のファイルのパス（`getLocales` が projectRoot に結ぶ。先頭の `./` つき） */
export const localeFilePath = (lang) => `./${IOS_LOCALE_DIR}/${lang}.json`;

/**
 * plugin の引数（文字列の物）→ Info.plist のキー。読んだ実装：
 *   expo-camera/plugin/build/withCamera.js・expo-image-picker/plugin/build/withImagePicker.js・expo-location/plugin/build/withLocation.js・
 *   expo-calendar/plugin/build/withCalendar.js・expo-speech-recognition/app.plugin.js
 * 引数が文字列の時だけキーになる（false＝キーを消す・無指定＝plugin の英語の既定）。expo-calendar だけ writeOnlyAccess で変わる（下の `permissionKeysFor`）
 */
const PLUGIN_ARG_KEYS = {
  'expo-camera': {
    cameraPermission: ['NSCameraUsageDescription'],
    microphonePermission: ['NSMicrophoneUsageDescription'],
  },
  'expo-image-picker': {
    photosPermission: ['NSPhotoLibraryUsageDescription'],
    cameraPermission: ['NSCameraUsageDescription'],
    microphonePermission: ['NSMicrophoneUsageDescription'],
  },
  'expo-speech-recognition': {
    microphonePermission: ['NSMicrophoneUsageDescription'],
    speechRecognitionPermission: ['NSSpeechRecognitionUsageDescription'],
  },
  'expo-location': {
    locationWhenInUsePermission: ['NSLocationWhenInUseUsageDescription'],
    locationAlwaysAndWhenInUsePermission: ['NSLocationAlwaysAndWhenInUseUsageDescription'],
    locationAlwaysPermission: ['NSLocationAlwaysUsageDescription'],
    motionUsagePermission: ['NSMotionUsageDescription'],
  },
};

/**
 * `ios.infoPlist` に直に書かれたら権限の文として扱うキー（`NSCameraUsageDescription`・`NSCalendarsFullAccessUsageDescription` など）。
 * `NS` で始まらない物（`NFCReaderUsageDescription`）も拾う。`NSLocationTemporaryUsageDescriptionDictionary` のように `UsageDescription` で終わらない形は見ない
 */
export const INFO_PLIST_USAGE_KEY = /^[A-Za-z]\w*UsageDescription$/;

/** plugin の引数 → Info.plist のキーの配列。対応表に無ければ null */
export function permissionKeysFor(pluginName, argName, args) {
  if (pluginName === 'expo-calendar') {
    const writeOnly = args?.writeOnlyAccess === true;
    if (argName === 'calendarPermission') return writeOnly ? ['NSCalendarsUsageDescription'] : ['NSCalendarsUsageDescription', 'NSCalendarsFullAccessUsageDescription'];
    // writeOnlyAccess が真でない時、plugin はこの引数を使わない（キーを作らない）
    if (argName === 'writeOnlyCalendarPermission') return writeOnly ? ['NSCalendarsWriteOnlyAccessUsageDescription'] : [];
    if (argName === 'remindersPermission') return ['NSRemindersUsageDescription', 'NSRemindersFullAccessUsageDescription'];
    return null;
  }
  const keys = PLUGIN_ARG_KEYS[pluginName]?.[argName];
  return keys ?? null;
}

/**
 * `app.json`（またはその `expo` の中身）の plugins から、日本語の権限の文の集合 `{ キー: 文 }` を導く。
 * 返り値の problems：対応表に無い「…Permission」の文字列の引数（足された権限を黙って見逃さない）・同じキーに別の文が当たる衝突・
 * `ios.infoPlist` の NS…UsageDescription が文字列でない／plugin の false で消される／plugin の引数と別の文
 */
export function deriveExpectedStrings(appJson) {
  const expo = appJson?.expo ?? appJson ?? {};
  const strings = {};
  const problems = [];
  const removed = new Set(); // plugin の引数が false のキー（plugin が Info.plist から消す）
  for (const plugin of expo.plugins ?? []) {
    if (!Array.isArray(plugin)) continue;
    const [name, args] = plugin;
    if (!args || typeof args !== 'object' || Array.isArray(args)) continue;
    for (const [argName, value] of Object.entries(args)) {
      if (value === false && /Permission$/.test(argName)) for (const key of permissionKeysFor(name, argName, args) ?? []) removed.add(key);
      if (typeof value !== 'string' || !/Permission$/.test(argName)) continue;
      const keys = permissionKeysFor(name, argName, args);
      if (keys === null) {
        problems.push(`${name} の ${argName}（文字列）が、Info.plist のキーの対応表に無い（permission-strings-core.mjs の PLUGIN_ARG_KEYS に足す）`);
        continue;
      }
      for (const key of keys) {
        if (Object.hasOwn(strings, key) && strings[key] !== value) {
          problems.push(`${key} に別の文が当たる（${name} の ${argName}）`);
          continue;
        }
        strings[key] = value;
      }
    }
  }
  // 矛盾する指定：ある plugin の引数 false が消すキーに、別の plugin の文字列も当たる（例：expo-camera の microphonePermission: false と
  // expo-speech-recognition の microphonePermission: "…"）。どちらが残るかは plugin の mod の実行の順（後から登録した物が先に走る）で決まる見込みだが、
  // Build では確かめていない。残る側を検査が推測しないよう、矛盾そのものを問題にする
  for (const key of removed) {
    if (Object.hasOwn(strings, key)) problems.push(`${key} が、ある plugin の引数 false で消される指定と、別の plugin の文字列の指定の両方に当たる（矛盾する指定。どちらが Build に残るかは plugin の実行の順で、Build では確かめていない。片方にそろえる）`);
  }
  // `expo.ios.infoPlist` に直に書いた …UsageDescription（plugin の引数に無いキーの文。plugin の文字列があればそちらが勝つ）
  const infoPlist = expo.ios?.infoPlist;
  if (infoPlist && typeof infoPlist === 'object' && !Array.isArray(infoPlist)) {
    for (const [key, value] of Object.entries(infoPlist)) {
      if (!INFO_PLIST_USAGE_KEY.test(key)) continue;
      if (typeof value !== 'string' || value.trim() === '') {
        problems.push(`ios.infoPlist の ${key} が文字列でない（空・文字列以外）`);
        continue;
      }
      if (removed.has(key)) {
        problems.push(`ios.infoPlist の ${key} は、plugin の引数 false で Info.plist から消される（効かない文。infoPlist から外すか plugin の false を外す）`);
        continue;
      }
      if (Object.hasOwn(strings, key)) {
        if (strings[key] !== value) problems.push(`${key} が plugin の引数と ios.infoPlist で別の文（plugin の引数が勝つ。1か所にそろえる）`);
        continue;
      }
      strings[key] = value;
    }
  }
  return { strings, problems };
}

// 仮名・漢字の範囲は scripts/i18n/check-dict.mjs と同じ
const KANA = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/u;
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/u;
const THAI = /[\u0e00-\u0e7f]/u;
const LATIN_LETTER = /[A-Za-z]/u;
/** ラテン文字の言語に許す文字：基本ラテン〜ラテン拡張（ベトナム語の追加を含む）・一般の句読点（’ など） */
const OUTSIDE_LATIN = /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]/u;

/** 簡体字だけの字（繁体字では別の字）。zh-Hant に混ざったら取り違え。代表の字の表（全字の判定ではない） */
export const SIMPLIFIED_ONLY = [...'们这对个来时会说为国现发过后经学动开关体门还进头问见贝车长东书买卖产亲华单区园图场声处备样专业严两爱觉点显内删将电话获项态预览机识换译货币标签价记录语设选择够仅与从启决确认库错误请给让优质级别务线续随摄测统联轻补购辑据']
/** 繁体字だけの字（簡体字では別の字）。zh-Hans に混ざったら取り違え */
export const TRADITIONAL_ONLY = [...'們這對個來時會說為國現發過後經學動開關體門還進頭問見貝車長東書買賣產親華單區園圖場聲處備樣專業嚴兩愛覺點顯內刪將電話獲項態預覽機識換譯貨幣標籤價記錄語設選擇夠僅與從啟決確認庫錯誤請給讓優質級別務線續隨攝測統聯輕補購輯據']

/** 通貨の言い切り（ja を含む13言語の文に入れない）：通貨の名前・記号・コード。基準通貨は利用者が選べるので、文では通貨を決めない */
const CURRENCY_WORDS = /円|日元|日圓|日币|日幣|엔화|(?<![가-힣])엔(?:으로|을|은|이|의|에|과|와|\s|[.,]|$)|เยน|\byên\b|\byen\b|\byenes\b|\biene\b|\bienes\b|\bjpy\b|\busd\b|\beur\b|\bdollar|\bdólar|\bdollars\b|\bdolar\b|\beuro\b/iu;
const CURRENCY_SYMBOLS = /[¥￥$€£₩]/u;
const CURRENCY_CODE = /\b[A-Z]{3}\b/u;

/** 長さの目安（案）：言語ごとの文字数の上限。下限は一律 10。基は、実際の最長（ja 57・zh 38・ko 65・th 113・ラテン文字 169＝fr の写真の文）に余裕を足した値 */
export const LENGTH_LIMITS = { ja: 80, 'zh-Hans': 80, 'zh-Hant': 80, ko: 90, th: 130, default: 170 };
export const LENGTH_MIN = 10;

const LATIN_LANGS = new Set(['en', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it']);

function pushProblem(problems, code, lang, key, message) {
  problems.push({ code, lang, key: key ?? null, message });
}

/**
 * 13 言語のファイルの検査。
 * @param {{
 *   langs: string[],                               // 13 言語（APP_LANGUAGES）
 *   files: Record<string, { exists: boolean, json?: unknown, parseError?: string }>,
 *   appJson: unknown,
 *   extraFiles?: string[],                         // locales/ios の中の、13言語に当たらないファイル名
 *   glossaries?: Record<string, { terms: unknown }>,   // 用語表（言語コード → 用語表）。無い言語は ⑧ を見ない
 *   checkGlossary?: Function,                      // glossary-core.mjs の checkGlossary（呼び出し側が渡す）
 *   sources?: Record<string, string>,              // アプリのコード（permission-sources.mjs の collectSources）。渡された時だけ ⑩〜⑫ を見る
 * }} input
 * @returns {{ code: string, lang: string | null, key: string | null, message: string }[]} 問題の一覧（空なら合格）
 */
export function checkPermissionStrings({ langs, files, appJson, extraFiles = [], glossaries = {}, checkGlossary, sources }) {
  const problems = [];
  const derived = deriveExpectedStrings(appJson);
  for (const message of derived.problems) pushProblem(problems, '②', null, null, message);
  const expected = derived.strings;
  const expectedKeys = Object.keys(expected);

  // ① ファイルの有無・JSON・形・余分なファイル
  const strings = {};
  for (const lang of langs) {
    const f = files[lang];
    if (!f || f.exists !== true) {
      pushProblem(problems, '①', lang, null, `${IOS_LOCALE_DIR}/${lang}.json が無い`);
      continue;
    }
    if (f.parseError) {
      pushProblem(problems, '①', lang, null, `JSON として読めない（${f.parseError}）`);
      continue;
    }
    const json = f.json;
    if (json === null || typeof json !== 'object' || Array.isArray(json)) {
      pushProblem(problems, '①', lang, null, '最上位がオブジェクトでない');
      continue;
    }
    const top = Object.keys(json);
    if (top.length !== 1 || top[0] !== 'ios') {
      pushProblem(problems, '①', lang, null, `最上位は "ios" だけにする（Android の strings.xml へ漏れるため）。今：${top.join(', ') || '（空）'}`);
      continue;
    }
    if (json.ios === null || typeof json.ios !== 'object' || Array.isArray(json.ios)) {
      pushProblem(problems, '①', lang, null, '"ios" がオブジェクトでない');
      continue;
    }
    const { [DISPLAY_NAME_KEY]: displayName, ...permissions } = json.ios;
    if (displayName === undefined) pushProblem(problems, '①', lang, DISPLAY_NAME_KEY, `言語別のアプリの名前（${DISPLAY_NAME_KEY}）が無い`);
    else if (typeof displayName !== 'string' || displayName === '' || displayName !== displayName.trim() || /["\\\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(displayName)) {
      pushProblem(problems, '③', lang, DISPLAY_NAME_KEY, 'アプリの名前の形が違う（空でない文字列・前後の空白なし・" と \\ と制御文字なし）');
    }
    strings[lang] = permissions;
  }
  for (const name of extraFiles) {
    pushProblem(problems, '①', null, null, `${IOS_LOCALE_DIR} に13言語以外のファイルがある：${name}（参照されず、言語の取り違えの元になる）`);
  }

  for (const lang of langs) {
    const ios = strings[lang];
    if (!ios) continue;
    // ② キーの集合
    const have = Object.keys(ios);
    for (const key of expectedKeys) if (!have.includes(key)) pushProblem(problems, '②', lang, key, 'app.json の権限の引数から導いたキーがファイルに無い');
    for (const key of have) if (!expectedKeys.includes(key)) pushProblem(problems, '②', lang, key, 'app.json の権限の引数から導いた集合に無いキーがファイルにある');

    for (const key of have) {
      const v = ios[key];
      // ③ 値の形
      if (typeof v !== 'string') {
        pushProblem(problems, '③', lang, key, '文字列でない');
        continue;
      }
      if (v === '') pushProblem(problems, '③', lang, key, '空');
      if (v !== v.trim()) pushProblem(problems, '③', lang, key, '前後に空白がある');
      if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(v)) pushProblem(problems, '③', lang, key, '制御文字（改行・タブを含む）がある');
      if (/[{}]|\$\(|%/u.test(v)) pushProblem(problems, '③', lang, key, '差し込みの残り（{…}・$(…)・%）がある');
      if (/["\\]/u.test(v)) pushProblem(problems, '③', lang, key, '" か \\ がある（InfoPlist.strings はエスケープなしで書かれるため壊れる）');
      if (v.trim() === '') continue;

      // ④ ja は app.json の文と同じ
      if (lang === 'ja' && Object.hasOwn(expected, key) && v !== expected[key]) {
        pushProblem(problems, '④', lang, key, `app.json の日本語の文と違う（今の利用者に見える文を変えない）。app.json：${expected[key]}`);
      }

      // ⑤ 文字
      if (lang !== 'ja' && KANA.test(v)) pushProblem(problems, '⑤', lang, key, 'ja 以外に仮名がある');
      if (lang === 'ko' && HAN.test(v)) pushProblem(problems, '⑤', lang, key, 'ko に漢字がある');
      if (lang === 'zh-Hans') {
        const bad = [...v].filter((c) => TRADITIONAL_ONLY.includes(c));
        if (bad.length > 0) pushProblem(problems, '⑤', lang, key, `zh-Hans に繁体字がある：${[...new Set(bad)].join('')}`);
      }
      if (lang === 'zh-Hant') {
        const bad = [...v].filter((c) => SIMPLIFIED_ONLY.includes(c));
        if (bad.length > 0) pushProblem(problems, '⑤', lang, key, `zh-Hant に簡体字がある：${[...new Set(bad)].join('')}`);
      }
      if (LATIN_LANGS.has(lang) && OUTSIDE_LATIN.test(v)) pushProblem(problems, '⑤', lang, key, `${lang} にラテン文字以外の文字がある（漢字・仮名・ハングル・タイ文字など）`);
      if (lang === 'th' && (HAN.test(v) || HANGUL.test(v))) pushProblem(problems, '⑤', lang, key, 'th に漢字・ハングルがある');
      if (lang === 'ko' && THAI.test(v)) pushProblem(problems, '⑤', lang, key, 'ko にタイ文字がある');
      if ((lang === 'zh-Hans' || lang === 'zh-Hant') && (HANGUL.test(v) || THAI.test(v))) pushProblem(problems, '⑤', lang, key, 'zh にハングル・タイ文字がある');

      // ⑥ 通貨の言い切り（ja を含む13言語。ja も「円換算」を戻さない：基準通貨は利用者が選ぶ＝H-GX17p-1。H-X41 ①の承認に含まれる・2026-12-05）
      if (CURRENCY_WORDS.test(v) || CURRENCY_SYMBOLS.test(v) || CURRENCY_CODE.test(v)) {
        pushProblem(problems, '⑥', lang, key, '通貨の言い切りがある（円・JPY・yen・通貨記号・通貨コード。基準通貨は利用者が選べる）');
      }

      // ⑦ 長さ・1文
      const len = [...v].length;
      const max = LENGTH_LIMITS[lang] ?? LENGTH_LIMITS.default;
      if (len > max) pushProblem(problems, '⑦', lang, key, `長い（${len} 字 > 目安 ${max}）`);
      if (len < LENGTH_MIN) pushProblem(problems, '⑦', lang, key, `短い（${len} 字 < 目安 ${LENGTH_MIN}）`);
      if (/[。！？!?](?=\S)|\.\s+(?=\S)|[。！？!?]\s+(?=\S)/u.test(v)) pushProblem(problems, '⑦', lang, key, '1 文でない（文の途中に句点・感嘆符・疑問符・ピリオドがある）');

      // ⑨ その言語の文字が使われている
      if (lang === 'ko' && !HANGUL.test(v)) pushProblem(problems, '⑨', lang, key, 'ko にハングルが無い（別の言語の文の疑い）');
      if (lang === 'th' && !THAI.test(v)) pushProblem(problems, '⑨', lang, key, 'th にタイ文字が無い（別の言語の文の疑い）');
      if ((lang === 'zh-Hans' || lang === 'zh-Hant') && !HAN.test(v)) pushProblem(problems, '⑨', lang, key, 'zh に漢字が無い（別の言語の文の疑い）');
      if (LATIN_LANGS.has(lang) && !LATIN_LETTER.test(v)) pushProblem(problems, '⑨', lang, key, 'ラテン文字が無い（別の言語の文の疑い）');
    }
  }

  // ⑨ 同じキーで、別の言語と同じ文が無い（コピーしたままの取り違え。ja との一致も含む）
  for (const key of expectedKeys) {
    const seen = new Map();
    for (const lang of langs) {
      const v = strings[lang]?.[key];
      if (typeof v !== 'string' || v === '') continue;
      if (seen.has(v)) pushProblem(problems, '⑨', lang, key, `${seen.get(v)} と同じ文（コピーのまま・言語の取り違えの疑い）`);
      else seen.set(v, lang);
    }
  }

  // ⑧ 用語表（ja の文が含む語の訳語を、訳が含む）
  if (typeof checkGlossary === 'function' && strings.ja) {
    for (const lang of langs) {
      const glossary = glossaries[lang];
      if (lang === 'ja' || !glossary || !strings[lang]) continue;
      // except は渡さない（辞書のキー用の例外は、権限の文のキーに当てはまらない）。キーが無い言語は②で報告済みなので、ここでは二重に数えない
      const keysHere = Object.keys(strings.ja).filter((k) => Object.hasOwn(strings[lang], k));
      const jaHere = Object.fromEntries(keysHere.map((k) => [k, strings.ja[k]]));
      const result = checkGlossary({ ja: jaHere, dict: strings[lang], glossary: { terms: glossary.terms, except: {} } });
      for (const p of result.problems) pushProblem(problems, '⑧', lang, null, `用語表の形：${p}`);
      for (const v of result.violations) {
        pushProblem(problems, '⑧', lang, v.key, `用語「${v.term}」の訳語（${v.allow.join(' | ')}）が文に無い`);
      }
    }
  }
  // ⑩〜⑫ コードの用途・カレンダー・常時の位置情報（アプリのコードを渡された時だけ）
  if (sources) problems.push(...checkPermissionUses({ appJson, expectedKeys, strings, langs, sources }));
  return problems;
}

/**
 * `expo.locales` の配線の検査（GX-17p の ② 用。① の検査・試験は呼ばない＝① では `app.json` に `expo.locales` が無く、この関数は使われない。配線は H-X41 の判断待ち）。
 * @param {{ appJson: unknown, langs: string[], fileExists: (relPath: string) => boolean }} input
 * @returns {string[]} 問題の文（空なら合格）
 */
export function checkLocalesWiring({ appJson, langs, fileExists }) {
  const problems = [];
  const expo = appJson?.expo ?? appJson ?? {};
  const locales = expo.locales;
  if (!locales || typeof locales !== 'object' || Array.isArray(locales)) return ['expo.locales が無い（言語ごとの文のファイルを参照するオブジェクト）'];
  const keys = Object.keys(locales);
  for (const lang of langs) if (!keys.includes(lang)) problems.push(`expo.locales に ${lang} が無い`);
  for (const k of keys) if (!langs.includes(k)) problems.push(`expo.locales に13言語以外がある：${k}`);
  for (const lang of langs) {
    if (!Object.hasOwn(locales, lang)) continue;
    const ref = locales[lang];
    if (ref !== localeFilePath(lang)) problems.push(`expo.locales.${lang} が ${localeFilePath(lang)} でない（今：${JSON.stringify(ref)}）`);
    else if (!fileExists(ref)) problems.push(`expo.locales.${lang} の参照先のファイルが無い：${ref}`);
  }
  return problems;
}

/** 結果を人が読む行へ */
export function formatProblems(problems) {
  return problems.map((p) => `[${p.lang ?? '全体'}] ${p.code} ${p.key ? `${p.key}: ` : ''}${p.message}`);
}
