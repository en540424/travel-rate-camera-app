/**
 * 翻訳の言語の選択から戻る道。**本物の expo-router・本物の `translation.tsx`・本物の `use-photo-translation.ts`** を描く。
 * 代役は、端末の口・翻訳と音声の service・末端の部品。以前は `router.navigate` で `(tabs)` がもう 1 枚でき、翻訳の画面が新しく始まっていた。
 * 今は同じ画面へ戻るので、残る物（入力・写真・入力方法）と、残してはいけない物（前の訳・前の言語の音声の失敗）を見る。
 *
 * **native のホストが付くまでの時間は代役**（実物は画面に載った時＝`didMoveToWindow` で登録され、描いた後になりうる。代役は `HOST_ATTACH_MS` 後に付き、
 * 付いていない間の翻訳は `host_unavailable`）。本当の長さは実機で確かめる。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

import { React, device, h, Host, load, mounted, require, startApp } from '../../tools/test-helpers/expo-router-app.mjs';
import { currentRoutes, page, selectable } from '../../tools/test-helpers/expo-router-routes.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const [liveCore, photoCore, textCore, speechLocales, languageNames] = await Promise.all(
  ['../lib/live-text-core.ts', '../lib/photo-translation-core.ts', '../lib/text-translation-core.ts', '../config/speech-locales.ts', '../config/translation-language-names.ts'].map((path) => import(path)),
);

/** 画面の外の世界（試験ごとに作り直す） */
let world;
const freshWorld = () => ({
  host: 0,
  hostNeverAttaches: false,
  sceneError: null,
  text: [],
  holdText: false,
  scene: [],
  speech: { sessions: [], aborts: 0, permission: { status: 'granted' } },
  input: null,
  buttons: {},
  photo: null,
  camera: [],
  cameraMounted: 0,
});

/** 写真翻訳の呼び先の代役：ホストが付いていない間は、本物と同じ `host_unavailable` */
const sceneService = {
  getCachedSceneTranslation: () => undefined,
  getScenePairAvailability: async () => 'installed',
  translateSceneTexts: async ({ texts, sourceLanguage, targetLanguage }) => {
    const attached = world.host > 0;
    world.scene.push({ pair: `${sourceLanguage}>${targetLanguage}`, attached });
    if (world.holdScene) await new Promise((resolve) => (world.releaseScene = resolve));
    if (world.sceneError) return { status: 'failed', translations: new Map(), errorCode: world.sceneError };
    if (!attached) return { status: 'failed', translations: new Map(), errorCode: 'host_unavailable' };
    return { status: 'done', translations: new Map(texts.map((text) => [text, `${targetLanguage}:${text}`])) };
  },
};

const empty = () => null;
const HOST_ATTACH_MS = 80;
const wait = (ms) => app.act(() => new Promise((resolve) => setTimeout(resolve, ms)));
/** 決まった時間でなく、形になるまで待つ（PC が重い時に、待つ時間どうしの前後が入れ替わらないように） */
async function until(done, max = 10_000) {
  for (const end = Date.now() + max; !done(); ) {
    ok(Date.now() < end, '待っていた形にならない');
    await wait(5);
  }
}
/** 翻訳の画面の `text` の版。`aiEntry` を渡すと、「AI 翻訳」の行をその部品で描く */
function translationScreen({ text, aiEntry = empty } = {}) {
  const rn = require('react-native');
  const usePhotoTranslation = load('hooks/use-photo-translation.ts', {
    '@/lib/live-text-core': liveCore,
    '@/lib/photo-translation-core': photoCore,
    '@/lib/photo-text-recognition': { recognizePhotoText: async (_, source) => ({ status: 'recognized', lines: [{ text: source === 'th' ? 'ทางออก' : 'exit', box: { x: 0.1, y: 0.1, width: 0.2, height: 0.05 } }] }) },
    '@/lib/scene-translation-service': sceneService,
    '@/utils/extract-prices': { extractPriceCandidates: () => [] },
    'expo-file-system/legacy': { cacheDirectory: null },
  });
  const button = ({ title, onPress, disabled }) => {
    world.buttons[title] = { onPress, disabled };
    return h('v', null, title);
  };
  return load('app/(tabs)/translation.tsx', {
    'expo-image-picker': { launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///cache/menu.jpg' }] }) },
    'expo-router': require('expo-router/build/index.js'),
    'expo-symbols': { SymbolView: empty },
    'react-native': {
      ActivityIndicator: Host, Alert: rn.Alert, Linking: rn.Linking, Platform: rn.Platform, Pressable: rn.Pressable, ScrollView: Host, StyleSheet: rn.StyleSheet, View: Host,
      TextInput: (props) => ((world.input = props), h('v', null, props.value)),
    },
    'react-native-safe-area-context': require('react-native-safe-area-context'),
    '@/lib/open-app-settings': { openAppSettings: async () => {} },
    '@/components/themed-text': { ThemedText: Host }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/live-text/LiveTextScanner': { isLiveTextPlatformSupported: true },
    '@/components/live-text/LiveTranslationCamera': {
      LiveTranslationCamera: ({ sourceLanguage, targetLanguage }) => {
        world.camera.push(`${sourceLanguage}>${targetLanguage}`);
        React.useEffect(() => {
          world.cameraMounted += 1;
          return () => void (world.cameraMounted -= 1);
        }, []);
        return null;
      },
    },
    '@/components/live-text/LocalLanguageRow': { LocalLanguageRow: empty },
    '@/components/live-text/PhotoTranslationPanel': { PhotoTranslationPanel: (props) => ((world.photo = props), null) },
    '@/components/live-text/PhotoZoomViewer': { PhotoZoomViewer: empty },
    // native のホストは、描いた少し後に付き、外した時に外れる
    '@/components/translation-host': {
      isTranslationPlatformSupported: true,
      TranslationHost: ({ active }) => {
        React.useLayoutEffect(() => {
          if (!active) return undefined;
          const owner = world;
          let attached = false;
          const timer = setTimeout(() => {
            if (owner.hostNeverAttaches) return;
            attached = true;
            owner.host += 1;
          }, HOST_ATTACH_MS);
          return () => {
            clearTimeout(timer);
            if (attached) owner.host -= 1;
          };
        }, [active]);
        return null;
      },
    },
    '@/components/ui': { LineIcon: () => null, EmptyState: ({ title }) => h('v', null, title), ErrorMessage: ({ message }) => h('v', null, message), GhostButton: button, PrimaryButton: button, SectionCard: Host, Toast: empty },
    '@/components/domain/VoiceSelectSheet': { VoiceSelectSheet: empty },
    '@/components/domain/AiTranslateEntry': { AiTranslateEntry: aiEntry },
    '@/components/domain/ColorIcon': { ColorIcon: empty },
    '@/components/domain/TripTag': { TripTag: empty },
    '@/hooks/use-announce': { Announce: empty },
    '@/lib/photo-translation-core': photoCore,
    '@/config/speech-locales': speechLocales,
    '@/config/translation-language-names': languageNames,
    '@/hooks/use-photo-translation': usePhotoTranslation,
    // `world.rerender` は、訳先の状態が後から決まった形を作るための口
    '@/hooks/use-screen-translation': {
      useScreenTranslation: () => {
        const [, force] = React.useState(0);
        world.rerender = () => force((n) => n + 1);
        return world.screen ?? SCREEN;
      },
    },
    '@/lib/translation-notice-core': { noticeText: () => '', tabFallbackNotice: () => null },
    '@/lib/translation-plan-core': { resolveTabInitialLanguages: (input) => (world.core ? world.core.resolveTabInitialLanguages(input) : INITIAL), tabEnvironmentView: (environment) => environment },
    '@/utils/conversion-display-core': { planConversionDisplay: () => null, shownConversion: () => null },
    '@/lib/photo-zoom-core': { openPhotoViewerUri: () => null, shouldReopenPhotoViewer: () => false },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: null }) },
    '@/lib/speech-recognition-service': {
      abortRecognition: async () => void (world.speech.aborts += 1),
      getSpeechRecognitionEnvironment: async () => ({ available: true, supportedLocales: ['en-US', 'th-TH', 'ko-KR', 'ja-JP'], supportsOnDevice: false }),
      requestSpeechPermissions: async () => world.speech.permission,
      startRecognition: async (params, callbacks) => (world.speech.sessions.push({ locale: params.locale, callbacks }), true),
      stopRecognition: async () => {},
    },
    '@/lib/speech-synthesis-service': { getSpeechSynthesisEnvironment: async () => ({ voices: world.voices ?? [] }), speakText: async (_request, callbacks) => (callbacks.onStart(), 'started'), stopSpeaking: async () => { world.stops = (world.stops ?? 0) + 1; } },
    '@/lib/text-translation-core': textCore,
    '@/lib/text-translation-service': {
      translateFreeText: ({ text, sourceLanguage, targetLanguage, generation }) => {
        const result = { generation, status: 'done', translatedText: `訳(${sourceLanguage}>${targetLanguage}):${text}` };
        return world.holdText ? new Promise((resolve) => (world.releaseText = () => resolve(result))) : Promise.resolve(result);
      },
    },
    '@/lib/tts-voice-preferences': { getVoicePreferences: async () => ({}), setVoicePreference: async () => {} },
    '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': load('theme/tokens.ts'),
  }, text).default;
}
const INITIAL = { source: 'en', target: 'ja' };
const SCREEN = { screen: { decided: true, target: { language: 'ja' }, plan: null }, environment: { osSupported: true, supportedLanguages: ['en', 'ja', 'th', 'ko'] }, reloadSupportedLanguages: () => {}, localLanguage: null, chooseLocalLanguage: () => {} };

let app;
beforeEach(() => {
  world = freshWorld();
  selectable.languages = ['th', 'ko', 'en', 'ja'];
});
afterEach(async () => {
  const closing = app;
  app = undefined;
  await closing?.close();
});
const start = async (options) => {
  app = await startApp({ ...currentRoutes(), '(tabs)/translation': page('(tabs)/translation', translationScreen()) }, options);
  if (!options) await app.press('tabs.translation');
  return app;
};

const textOf = (node) => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(textOf).join('|') : textOf(node?.props?.children ?? ''));
/** 中の文字で、押せる所を 1 つ選ぶ */
function pressable(label) {
  const found = device.pressables.filter((p) => {
    const words = !p['aria-label'] && textOf(p.children).split('|');
    // 翻訳の画面の言語の欄は、下に符号（`th`）も出る。言語の選択の行と取り違えない
    return words && words.includes(label) && (label.startsWith('translation.') || !words.some((word) => word.startsWith('translation.lang.')));
  });
  equal(found.length, 1, `「${label}」を押せる所が ${found.length} 個`);
  return found[0];
}
const tap = (label) => app.act(() => pressable(label).onPress());
const openSelect = (field) => tap(`translation.lang.${field}`);
const pick = async (field, code) => {
  await openSelect(field);
  await tap(code);
};
/** 画面の言語の欄の下の符号 */
const languages = () => ['source', 'target'].map((field) => textOf(pressable(`translation.lang.${field}`).children).split('|').at(-1));
const type = (value) => app.act(() => world.input.onChangeText(value));
// 結果を待たせる組があるので、押した後の約束は待たない
const translate = () => app.act(() => void world.buttons['translation.translate'].onPress());
/** `(tabs)`・翻訳の画面が 1 枚のまま、翻訳の画面が前 */
function single(label = '') {
  equal(app.tabs().length, 1, `${label}(tabs)：${app.stack().join(' > ')}`);
  equal(mounted.get('(tabs)/translation'), 1, `${label}翻訳の画面の数`);
  equal(app.focused(), '(tabs)/translation', label);
}

test('① 選んで戻ると同じ画面：入力中の文は残り、前の訳は消える。次の訳は新しい言語', async () => {
  await start();
  await type('hello');
  await translate();
  ok(app.text().includes('訳(en>ja):hello'));
  await pick('target', 'th');
  single();
  equal(world.input.value, 'hello');
  ok(!app.text().includes('訳(en>ja)'), '⑤ 前の言語の訳が残っている');
  await translate();
  ok(app.text().includes('訳(en>th):hello'));
});

test('②③ 元と先を続けて選ぶ・同じ言語をもう一度選ぶ：届き、触っていない側は残る', async () => {
  await start();
  await type('hello');
  await pick('source', 'th');
  deepEqual(languages(), ['th', 'ja']);
  await pick('target', 'ko');
  deepEqual(languages(), ['th', 'ko']);
  await translate();
  // 同じ言語をもう一度：届いた事は、訳が消える事で分かる
  await pick('target', 'ko');
  deepEqual(languages(), ['th', 'ko']);
  ok(!app.text().includes('訳(th>ko)'), '2 回目の同じ選択が届いていない');
  await pick('target', 'en');
  await pick('target', 'ko');
  deepEqual(languages(), ['th', 'ko']);
  equal(world.input.value, 'hello');
  single();
});

test('② 選ばずに戻る：言語も訳もそのまま', async () => {
  await start();
  await type('hello');
  await translate();
  await openSelect('target');
  await app.router('back');
  single();
  deepEqual(languages(), ['en', 'ja']);
  ok(app.text().includes('訳(en>ja):hello'));
});

test('③ 選んだ後の入れ替え・タブの行き来・root の画面の開け閉めで、前の選択は当て直されない', async () => {
  await start();
  await pick('target', 'th');
  await app.act(() => device.pressables.find((p) => p.accessibilityLabel === 'translation.lang.swap').onPress());
  deepEqual(languages(), ['th', 'en']);
  await app.press('tabs.camera');
  await app.press('tabs.translation');
  deepEqual(languages(), ['th', 'en']);
  await app.router('push', '/help');
  await app.router('back');
  deepEqual(languages(), ['th', 'en']);
  single();
});

test('④ 離れる前の翻訳の結果は、戻った後に出ない', async () => {
  await start();
  await type('hello');
  world.holdText = true;
  await translate();
  await pick('target', 'th');
  await app.act(() => world.releaseText());
  ok(!app.text().includes('訳(en>ja)'));
});

test('④ 音声認識中に言語を選ぶ：破棄され、戻った画面は止まった形。次の開始は新しい言語で 1 回', async () => {
  await start();
  await tap('translation.mic.start');
  equal(world.speech.sessions.length, 1);
  const aborts = world.speech.aborts;
  await pick('source', 'th');
  ok(world.speech.aborts > aborts, '離れる時に破棄していない');
  equal(world.speech.sessions.length, 1, '勝手に始め直している');
  await tap('translation.mic.start');
  equal(world.speech.sessions.length, 2);
  equal(world.speech.sessions[1].locale.slice(0, 2), 'th');
});

test('④ カメラの入力方法：選んでいる間はカメラが外れ、戻ると 1 つだけ、新しい言語で付く', async () => {
  await start();
  await tap('translation.mode.camera');
  equal(world.cameraMounted, 1);
  await openSelect('target');
  equal(world.cameraMounted, 0, '言語の選択の間もカメラが動いている');
  await tap('th');
  equal(world.cameraMounted, 1);
  equal(world.camera.at(-1), 'en>th');
});

/** 写真の入力方法で写真を 1 枚訳した所まで進む */
async function photoReady() {
  await start();
  await tap('translation.mode.photo');
  await wait(HOST_ATTACH_MS * 2);
  await app.act(() => world.photo.onPickPhoto());
  equal(world.photo.state.phase, 'done');
  equal(world.photo.state.blocks[0].translated, 'ja:exit');
  world.scene = [];
}

for (const [field, pair, translated] of [['target', 'en>th', 'th:exit'], ['source', 'th>ja', 'ja:ทางออก']]) {
  test(`①⑤ 写真の入力方法で ${field} を替える：同じ写真のまま新しい言語で訳し直す（戻った直後はホストが付いていなくても、失敗の形にならない）`, async () => {
    await photoReady();
    await pick(field, 'th');
    await wait(700);
    equal(world.photo.state.uri, 'file:///cache/menu.jpg');
    equal(world.photo.state.phase, 'done');
    equal(world.photo.state.errorCode, null, `失敗の形：${JSON.stringify(world.scene)}`);
    equal(world.photo.state.blocks[0].translated, translated);
    deepEqual(world.scene.map((call) => [call.pair, call.attached]), [[pair, false], [pair, true]], '送り直しは 1 回だけ');
  });
}

test('写真：ホストが付かないままなら、1 回だけ送り直して失敗の形になる', async () => {
  await photoReady();
  world.hostNeverAttaches = true;
  await pick('target', 'th');
  await wait(700);
  equal(world.photo.state.phase, 'done');
  equal(world.photo.state.errorCode, 'host_unavailable');
  equal(world.scene.length, 2);
});

test('写真：ホスト以外の失敗は、送り直さない', async () => {
  await photoReady();
  world.sceneError = 'translation_failed';
  await pick('target', 'th');
  await wait(700);
  equal(world.photo.state.errorCode, 'translation_failed');
  equal(world.scene.length, 1);
});

test('写真：送り直しを待つ間にもう一度言語を替えたら、古い言語では送り直さない', async () => {
  await photoReady();
  await pick('target', 'th');
  // 1 回目の失敗を見たらすぐ替える（送り直しまでの待ちが終わる前に）
  await until(() => world.scene.some((call) => call.pair === 'en>th'));
  await app.act(() => device.pressables.find((p) => p.accessibilityLabel === 'translation.lang.swap').onPress());
  await until(() => world.photo.state.phase === 'done');
  await wait(700);
  equal(world.scene.filter((call) => call.pair === 'en>th').length, 1, JSON.stringify(world.scene));
  equal(world.photo.state.errorCode, null);
});

test('⑤ 前の言語の音声の失敗は、言語を選ぶと消える。権限の知らせは残る', async () => {
  await start();
  await tap('translation.mic.start');
  await app.act(() => world.speech.sessions[0].callbacks.onError('language_not_supported'));
  ok(app.text().includes('translation.speechError.languageNotSupported'));
  await pick('source', 'th');
  ok(!app.text().includes('translation.speechError.languageNotSupported'), '前の言語の失敗が残っている');

  world.speech.permission = { status: 'denied', canAskAgain: false };
  await tap('translation.mic.start');
  await pick('source', 'ko');
  ok(app.text().includes('translation.speechError.permissionDenied'), '権限の知らせは言語に関係ないので残る');
});

test('端末の音声入力が使えない（`service-not-allowed`）は、許可の文にせず、使えない文を出し「設定を開く」は出さない', async () => {
  const { normalizeRecognitionError } = load('lib/speech-recognition-service.ts', { 'react-native': { Platform: { OS: 'ios' } }, './speech-transcript-accumulator': {} });
  equal(normalizeRecognitionError('service-not-allowed'), 'service_unavailable');
  equal(normalizeRecognitionError('not-allowed'), 'permission_denied');
  await start();
  await tap('translation.mic.start');
  await app.act(() => world.speech.sessions[0].callbacks.onError(normalizeRecognitionError('service-not-allowed')));
  ok(app.text().includes('translation.speechError.serviceUnavailable'), app.text());
  ok(!app.text().includes('translation.speechError.permissionDenied'));
  // 開くのはこの app の設定で、音声入力の切り替えはそこに無い
  ok(!app.text().includes('translation.openSettings'));
});

test('許可が止められている時は「設定を開く」を出す', async () => {
  world.speech.permission = { status: 'denied', canAskAgain: false };
  await start();
  await tap('translation.mic.start');
  ok(app.text().includes('translation.speechError.permissionDenied'), app.text());
  ok(app.text().includes('translation.openSettings'));
});

/**
 * 本物の `speech-recognition-service.ts` を、依存の代役で流す。`starts` は `start` のたびの「端末内だけ」の指定、`langs` はその言語。
 * `send` は native のイベントを購読の全部へ届けて、後始末（非同期）が済むまで待つ。`throwAt` の回の `start` は投げる
 */
async function recognition({ preferOnDevice = true, throwAt = 0 } = {}) {
  const listeners = new Map();
  const starts = [];
  const langs = [];
  const errors = [];
  let ended = 0;
  let aborts = 0;
  let releases = 0;
  let stops = 0;
  const ExpoSpeechRecognitionModule = {
    addListener: (name, handler) => {
      const set = listeners.get(name) ?? new Set();
      listeners.set(name, set.add(handler));
      return { remove: () => set.delete(handler) };
    },
    start: (options) => {
      starts.push(options.requiresOnDeviceRecognition);
      langs.push(options.lang);
      if (starts.length === throwAt) throw new Error('start');
    },
    abort: () => { aborts += 1; },
    stop: () => { stops += 1; },
    setAudioSessionActiveIOS: () => { releases += 1; },
  };
  const service = load('lib/speech-recognition-service.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    './speech-transcript-accumulator': { EMPTY_TRANSCRIPT_ACCUMULATOR: {} },
    'expo-speech-recognition': { ExpoSpeechRecognitionModule },
  });
  const callbacks = { onError: (code) => errors.push(code), onInterim: () => {}, onFinal: () => {}, onEnd: () => { ended += 1; } };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  const begin = async () => equal(await service.startRecognition({ locale: 'th-TH', preferOnDevice }, callbacks), true);
  const send = async (name, event) => {
    for (const handler of [...(listeners.get(name) ?? [])]) handler(event);
    await settle();
  };
  await begin();
  return {
    service, starts, langs, errors, settle, begin, send,
    ended: () => ended,
    aborts: () => aborts,
    releases: () => releases,
    stops: () => stops,
    /** 失敗と、続けて届く `end`（native は `start` の準備の失敗を、この順で送る） */
    fail: async (error) => { await send('error', { error }); await send('end'); },
  };
}
const RETRY = 'language-not-supported';

// 端末内の資産が無い時（102）も `service-not-allowed` で届くが、native は音声入力が切（201）と同じコード・同じ文で返すので分けられない。
// 再試行すると、音声入力を切っている人の声が Apple のサーバーへ行き得るので、人の決定が無い間は再試行しない
test('`service-not-allowed` はサーバー認識で再試行しない（音声入力が切の場合と分けられない）', async () => {
  const r = await recognition();
  await r.fail('service-not-allowed');
  deepEqual([r.starts, r.errors, r.ended()], [[true], ['service_unavailable'], 1]);
});

test('言語の部品が無い時は、同じ言語のまま、サーバー認識で 1 回だけ再試行する', async () => {
  const r = await recognition();
  await r.fail(RETRY);
  deepEqual([r.starts, r.langs, r.errors, r.ended()], [[true, false], ['th-TH', 'th-TH'], [], 0]);
  await r.fail(RETRY);
  deepEqual([r.starts, r.errors, r.ended()], [[true, false], ['language_not_supported'], 1]);
});

test('再試行しない：許可の拒否・結果を受け取った後・初めからサーバー認識', async () => {
  const denied = await recognition();
  await denied.fail('not-allowed');
  deepEqual([denied.starts, denied.errors, denied.ended()], [[true], ['permission_denied'], 1]);

  const heard = await recognition();
  await heard.send('result', { isFinal: false, results: [{ transcript: 'a' }] });
  await heard.send('error', { error: RETRY });
  deepEqual([heard.starts, heard.errors], [[true], ['language_not_supported']]);

  const server = await recognition({ preferOnDevice: false });
  await server.fail(RETRY);
  deepEqual([server.starts, server.errors, server.ended()], [[false], ['language_not_supported'], 1]);
});

// 停止の後に変わるのは「再試行しない」だけ。失敗の文は、停止の前と同じに出す（話して停止した後に届く通信の失敗を、無言にしない）
test('停止の後は再試行せず、失敗の文は停止の前と同じに出す', async () => {
  const table = [
    ['network', 'network'], ['audio-capture', 'audio_capture'], ['service-not-allowed', 'service_unavailable'],
    ['no-speech', 'no_speech'], ['not-allowed', 'permission_denied'], [RETRY, 'language_not_supported'],
  ];
  for (const [code, shown] of table) {
    const before = await recognition();
    await before.send('start');
    await before.fail(code);
    deepEqual([before.starts, before.errors], code === RETRY ? [[true, false], []] : [[true], [shown]], `停止の前 ${code}`);

    const after = await recognition();
    await after.send('start');
    await after.service.stopRecognition();
    await after.fail(code);
    deepEqual([after.starts, after.errors, after.ended()], [[true], [shown], 1], `停止の後 ${code}`);
  }
  // 失敗が先で、停止が `end` より先：再試行せず、静かに終わる
  const early = await recognition();
  await early.send('error', { error: RETRY });
  await early.service.stopRecognition();
  await early.send('end');
  deepEqual([early.starts, early.errors, early.ended(), early.stops()], [[true], [], 1, 1]);
});

test('画面を離れて破棄した後は、遅れて届く `end` で聞き取りを始めない', async () => {
  const r = await recognition();
  await r.send('error', { error: RETRY });
  await r.service.abortRecognition();
  await r.send('end');
  deepEqual([r.starts, r.errors, r.ended()], [[true], [], 0]);
});

test('`start` の準備中に停止すると、後から始まった認識をその場で破棄して、音の設定を解放する（初回・再試行）', async () => {
  for (const retried of [false, true]) {
    const r = await recognition();
    if (retried) await r.fail(RETRY);
    await r.service.stopRecognition();
    await r.send('end');
    const before = r.releases();
    equal(r.aborts(), 0);
    await r.send('start');
    deepEqual([r.aborts(), r.releases() - before], [1, 1], `再試行=${retried}`);
    await r.send('error', { error: 'aborted' });
    await r.send('end');
    deepEqual([r.errors, r.ended(), r.releases() - before], [[], 1, 2]);
  }
});

test('`start` の準備中に画面を離れた時も同じ。停止の `end` より先に始まった時も破棄する', async () => {
  for (const retried of [false, true]) {
    const r = await recognition();
    if (retried) await r.fail(RETRY);
    await r.service.abortRecognition();
    equal(r.aborts(), 1);
    await r.send('error', { error: 'aborted' });
    await r.send('end');
    await r.send('start');
    equal(r.aborts(), 2, `再試行=${retried}`);
  }
  const early = await recognition();
  await early.service.stopRecognition();
  await early.send('start');
  equal(early.aborts(), 1);
});

test('自分の出した `start` でない始まり（AI 会話の認識）は破棄しない', async () => {
  const done = await recognition();
  await done.send('start');
  await done.service.stopRecognition();
  await done.send('end');
  await done.send('start');
  equal(done.aborts(), 0);

  const failed = await recognition();
  await failed.fail('not-allowed');
  await failed.send('start');
  equal(failed.aborts(), 0);
});

test('前の回の `start` が後から届いても、次の回は残し、次の回を止めた後の始まりは破棄する', async () => {
  const r = await recognition();
  await r.service.abortRecognition();
  await r.begin();
  await r.send('start');
  equal(r.aborts(), 1, '次の回の間は破棄しない');
  await r.service.stopRecognition();
  await r.send('end');
  await r.send('start');
  equal(r.aborts(), 2);
});

test('再試行の `start` が投げた時は、失敗を 1 回知らせて、終わりを知らせ、音の設定を解放する', async () => {
  const r = await recognition({ throwAt: 2 });
  await r.fail(RETRY);
  deepEqual([r.errors, r.ended(), r.releases()], [['failed'], 1, 1]);
  await r.send('start');
  equal(r.aborts(), 0);
});

test('終わりと破棄は、音の設定を 1 回ずつ解放する', async () => {
  const ended = await recognition();
  await ended.send('end');
  deepEqual([ended.releases(), ended.ended()], [1, 1]);
  const left = await recognition();
  await left.service.abortRecognition();
  equal(left.releases(), 1);
});

test('持ち主の無い認識を破棄した後の解放は、次の `end` の 1 回だけ。ふつうの `end` では増えない', async () => {
  const normal = await recognition();
  await normal.send('start');
  await normal.send('end');
  await normal.send('end');
  equal(normal.releases(), 1);

  const orphan = await recognition();
  await orphan.service.stopRecognition();
  await orphan.send('end');
  await orphan.send('start');
  const before = orphan.releases();
  await orphan.send('end');
  equal(orphan.releases() - before, 1);
  await orphan.send('end');
  equal(orphan.releases() - before, 1, '印を下げる');
});

test('破棄した認識の `end` の前に次の回が生きていれば、その `end` では解放しない', async () => {
  const r = await recognition();
  await r.service.stopRecognition();
  await r.send('end');
  await r.send('start');
  await r.begin();
  await r.send('error', { error: RETRY });
  const before = r.releases();
  await r.send('end');
  deepEqual([r.releases() - before, r.starts], [0, [true, true, false]]);
});

test('再試行した回が、結果も失敗も無く終わった時は「失敗」を出す。初回の無音は今のまま', async () => {
  const second = await recognition();
  await second.fail(RETRY);
  await second.send('end');
  deepEqual([second.errors, second.ended()], [['failed'], 1]);

  const heard = await recognition();
  await heard.fail(RETRY);
  await heard.send('result', { isFinal: false, results: [{ transcript: 'a' }] });
  await heard.send('end');
  deepEqual(heard.errors, []);

  const stopped = await recognition();
  await stopped.fail(RETRY);
  await stopped.service.stopRecognition();
  await stopped.send('end');
  deepEqual(stopped.errors, []);

  const first = await recognition();
  await first.send('end');
  deepEqual(first.errors, []);
});

const swapWhileWaiting = () => app.act(() => device.pressables.find((p) => p.accessibilityLabel === 'translation.lang.swap').onPress());

test('言語を入れ替えると、聞き取りを止め、前の認識の失敗を下げる', async () => {
  await start();
  await tap('translation.mic.start');
  await app.act(() => world.speech.sessions[0].callbacks.onError('failed'));
  const before = world.speech.aborts;
  await swapWhileWaiting();
  equal(world.speech.aborts, before + 1);
  ok(app.text().includes('translation.mic.start'), app.text());
  ok(!app.text().includes('translation.speechError.'), app.text());
});

test('言語を入れ替えても、許可の知らせは残る', async () => {
  world.speech.permission = { status: 'denied', canAskAgain: false };
  await start();
  await tap('translation.mic.start');
  await swapWhileWaiting();
  ok(app.text().includes('translation.speechError.permissionDenied'), app.text());
});

test('許可の確認を待つ間に入れ替えたら、前の言語では始めない', async () => {
  let grant;
  world.speech.permission = new Promise((resolve) => (grant = resolve));
  await start();
  await tap('translation.mic.start');
  await swapWhileWaiting();
  await app.act(async () => grant({ status: 'granted' }));
  deepEqual(world.speech.sessions, []);
});

test('直に開かれて下に `(tabs)` が無い：選ぶと翻訳の画面が 1 枚で開き、言語が入る', async () => {
  await start({ url: 'travelratecameraapp:///translation-language-select?field=source&current=en&other=ja' });
  deepEqual(app.stack(), ['translation-language-select']);
  await tap('th');
  deepEqual(app.stack(), ['(tabs)']);
  single();
  deepEqual(languages(), ['th', 'ja']);
});

test('行を続けて 2 回押しても、画面は 1 枚で、何も落ちない', async () => {
  await start();
  await openSelect('target');
  const row = pressable('th');
  await app.act(() => (row.onPress(), row.onPress()));
  single();
  deepEqual(languages(), ['en', 'th']);
});

// ─── UX-02 U9a：公開の門が閉の時、翻訳タブの見え方は直前の版と同じ（本物の `AiTranslateEntry` と本物の `use-proplus.ts`） ───

const BEFORE_U9A = execFileSync('git', ['show', '1a5d44f4:src/app/(tabs)/translation.tsx'], { encoding: 'utf8' });
const accessCore = await import('../lib/proplus/proplus-access-core.ts');
const permissions = await import('../lib/proplus/proplus-permissions-core.ts');
const purchase = await import('../lib/proplus/proplus-purchase-core.ts');
const boot = await import('../lib/proplus/proplus-boot-core.ts');
const { FREE_LIMITS } = await import('../config/limits.ts');

/** 本物の「AI 翻訳」の行。`gate`＝公開の門。`loads` は Pro+ の保存の読み */
function realAiEntry(gate) {
  const { create } = require('zustand');
  const log = { loads: 0 };
  const store = create(() => ({ data: {}, loadStatus: { status: 'ok' }, load: async () => void (log.loads += 1) }));
  const useProplus = load('hooks/use-proplus.ts', {
    'expo-router': { useFocusEffect: () => {} },
    'react-native': { Alert: {} },
    '@/config/ai-gateway': { AI_CONVERSATION_READY: false },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: 'https://gateway.invalid' },
    '@/config/feature-flags': { SHOW_PRO_PLUS: gate, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
    '@/config/limits': { FREE_LIMITS },
    '@/i18n': { useT: () => (key) => key },
    '@/hooks/use-purchases': { useHasTier: () => true, usePurchases: () => ({}) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': accessCore,
    '@/lib/proplus/proplus-boot-core': boot,
    '@/lib/proplus/proplus-permissions-core': permissions,
    '@/lib/proplus/proplus-purchase-core': purchase,
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => false },
    '@/lib/rights-settled-core': {},
    '@/stores/proplus-store': { useProPlusStore: store },
    '@/stores/purchases-store': {},
  });
  const { AiTranslateEntry } = load('components/domain/AiTranslateEntry.tsx', {
    'expo-router': require('expo-router/build/index.js'),
    'react-native': { View: Host },
    '@/components/proplus/plan-compare': { useFeatureStatusLabel: () => (status) => status },
    '@/components/ui/SettingRow': { SettingRow: ({ label }) => h('v', null, label) },
    '@/components/ui/SettingSection': { SettingSection: Host },
    '@/hooks/use-proplus': useProplus,
    '@/i18n': { useT: () => (key) => key },
  });
  return { AiTranslateEntry, log };
}

for (const [form, osSupported] of [['通常の形', true], ['端末の翻訳が使えない形', false]]) {
  test(`UX-02 U9a（${form}）：門が閉なら直前の版と同じ見え方・保存を読まない。開なら「AI 翻訳」の行が足される`, async () => {
    const draw = async (options) => {
      world = freshWorld();
      world.screen = { ...SCREEN, environment: { ...SCREEN.environment, osSupported } };
      app = await startApp({ ...currentRoutes(), '(tabs)/translation': page('(tabs)/translation', translationScreen(options)) });
      await app.press('tabs.translation');
      await wait(20);
      const drawn = app.text();
      await app.close();
      app = undefined;
      return drawn;
    };
    const before = await draw({ text: BEFORE_U9A });
    ok(before.includes(osSupported ? 'translation.title' : 'translation.unavailable.title'), before);
    const closed = realAiEntry(false);
    equal(await draw({ aiEntry: closed.AiTranslateEntry }), before);
    equal(closed.log.loads, 0);
    const open = await draw({ aiEntry: realAiEntry(true).AiTranslateEntry });
    ok(open !== before && open.includes('proplus.feature.aiText.title'), open);
  });
}

// ─── 訳先が決まるまで（現地の言語の選択・行く国の読み込み中）。初期の言語は本物の core で決める（2026-12-27 検品の中1・低2） ───────

const planCore = await import('../lib/translation-plan-core.ts');
const SUPPORTED = ['en', 'ja', 'es', 'fr', 'it', 'th', 'ko'];
/** 表示言語 × ユーロの旅行の、訳先の状態。`chosen` が undefined の間は読み込み中 */
const screenOf = (display, chosen, currency = 'EUR') => ({
  ...SCREEN,
  environment: { osSupported: true, supportedLanguages: SUPPORTED },
  screen: planCore.resolveScreenTranslation({
    local: currency, display, decided: true, language: display, deviceId: display, fallbackFrom: null,
    localLanguage: { chosen: chosen ?? null, pending: chosen === undefined },
  }),
});
const becomes = (screen) => app.act(() => { world.screen = screen; world.rerender(); });
const waiting = async (display = 'en') => {
  world.core = planCore;
  selectable.languages = SUPPORTED;
  world.screen = screenOf(display, undefined);
  await start();
};
const codes = () => ['source', 'target'].map((field) => textOf(pressable(`translation.lang.${field}`).children));
const swapBeforeDecided = () => app.act(() => device.pressables.find((p) => p.accessibilityLabel === 'translation.lang.swap').onPress());

test('待つ間①：翻訳は押せず、押しても送らない。決まった後は候補の言語', async () => {
  await waiting();
  await type('hola');
  equal(world.buttons['translation.translate'].disabled, true);
  await translate();
  ok(!app.text().includes('訳('), '待つ間に送った');
  ok(codes().every((text) => !/\|(en|ja)$/.test(text)), codes().join(' / '));
  await becomes(screenOf('en', 'es'));
  deepEqual(languages(), ['es', 'en']);
  await translate();
  ok(app.text().includes('訳(es>en):hola'));
});

test('待つ間②：写真は送らずに待ち、決まった言語で 1 回だけ訳す', async () => {
  await waiting('fr');
  await tap('translation.mode.photo');
  await app.act(() => void world.photo.onPickPhoto());
  await wait(HOST_ATTACH_MS * 4);
  deepEqual(world.scene, [], '待つ間に送った');
  await becomes(screenOf('fr', 'es'));
  await until(() => world.scene.some((s) => s.attached));
  await wait(HOST_ATTACH_MS * 4);
  deepEqual([...new Set(world.scene.map((s) => s.pair))], ['es>fr']);
});

test('待つ間③④：訳元を選んでも訳先は固まらず、入れ替えは何もしない', async () => {
  await waiting();
  await pick('source', 'th');
  await becomes(screenOf('en', 'es'));
  deepEqual(languages(), ['th', 'en']);

  await app.close();
  app = undefined;
  world = freshWorld();
  await waiting();
  await swapBeforeDecided();
  await becomes(screenOf('en', 'es'));
  deepEqual(languages(), ['es', 'en']);
});

test('待つ間：音声入力は始まらない', async () => {
  await waiting();
  const mic = device.pressables.find((p) => p.accessibilityLabel === 'translation.mic.startLabel');
  if (mic) {
    equal(mic.disabled, true);
    await app.act(() => mic.onPress());
  }
  equal(world.speech.sessions.length, 0);
});

test('訳元・訳先の実効値が変わったら、前の訳を消し、途中の結果も捨てる。原文は残る。変わらなければ訳は残る', async () => {
  world.core = planCore;
  selectable.languages = SUPPORTED;
  world.screen = screenOf('en', 'it');
  await start();
  await type('ciao');
  await translate();
  ok(app.text().includes('訳(it>en):ciao'));
  await becomes(screenOf('en', 'it'));
  ok(app.text().includes('訳(it>en):ciao'), '言語が同じなら残る');
  await becomes(screenOf('en', 'es'));
  ok(!app.text().includes('訳('), '前の言語の訳が残っている');
  equal(world.input.value, 'ciao');

  world.holdText = true;
  await translate();
  await becomes(screenOf('en', 'fr'));
  await app.act(() => world.releaseText());
  ok(!app.text().includes('訳('), '途中の結果が後から出た');
  equal(world.buttons['translation.translate'].disabled, false, '回ったまま');
});

test('写真：訳先が決まるまでの間は前の言語の訳を下げ、途中の結果も捨てる。決まったら、その言語だけで訳す', async () => {
  world.core = planCore;
  selectable.languages = SUPPORTED;
  world.screen = screenOf('en', 'it');
  await start();
  await tap('translation.mode.photo');
  await wait(HOST_ATTACH_MS * 2);
  await app.act(() => world.photo.onPickPhoto());
  equal(world.photo.state.phase, 'done');
  await becomes(screenOf('en', undefined));
  equal(world.photo.state.phase, 'recognizing', '前の言語の訳が残っている');
  await wait(HOST_ATTACH_MS * 2);
  world.scene = [];
  await becomes(screenOf('en', 'es'));
  await until(() => world.photo.state.phase === 'done');
  deepEqual([...new Set(world.scene.map((call) => call.pair))], ['es>en']);

  // 途中の翻訳が、待つ状態になった後に返っても出さない
  world.holdScene = true;
  await becomes(screenOf('en', 'fr'));
  await until(() => world.releaseScene != null);
  await becomes(screenOf('en', undefined));
  await app.act(() => world.releaseScene());
  await wait(HOST_ATTACH_MS);
  equal(world.photo.state.phase, 'recognizing', '捨てた翻訳の結果が後から出た');
});

test('待つ間の印だけが変わった時も、初期の言語を決め直す（計画・訳先・対応言語が同じでも）', async () => {
  world.core = planCore;
  const environment = { osSupported: true, supportedLanguages: SUPPORTED };
  const state = (decided) => ({ ...SCREEN, environment, screen: { decided, target: null, plan: null } });
  world.screen = state(false);
  await start();
  ok(codes().every((text) => !/\|(en|ja)$/.test(text)), codes().join(' / '));
  await becomes(state(true));
  deepEqual(languages(), ['en', 'ja']);
});

test('訳先だけが変わった時も、前の訳を消す', async () => {
  world.core = planCore;
  selectable.languages = SUPPORTED;
  world.screen = screenOf('en', 'es');
  await start();
  await type('hola');
  await translate();
  ok(app.text().includes('訳(es>en):hola'));
  await becomes(screenOf('fr', 'es'));
  deepEqual(languages(), ['es', 'fr']);
  ok(!app.text().includes('訳('), '前の訳先の訳が残っている');
});

test('言語の組が変わった時の読み上げの停止は、この画面が読み上げ中の時だけ（ほかの画面の読み上げは止めない）', async () => {
  world.core = planCore;
  selectable.languages = SUPPORTED;
  world.voices = [{ identifier: 'v', language: 'en-US', name: 'v', quality: 'Default' }];
  world.screen = screenOf('en', 'es');
  await start();
  await type('hola');
  await translate();
  const before = world.stops ?? 0;
  await becomes(screenOf('en', 'it'));
  equal(world.stops ?? 0, before, '読み上げていないのに止めた');

  await translate();
  // 訳の開始の後片付けの停止は数えない
  await app.act(() => device.pressables.findLast((p) => p.accessibilityLabel === 'translation.speak.startLabel').onPress());
  const speaking = world.stops;
  await becomes(screenOf('en', 'fr'));
  equal(world.stops, speaking + 1, '読み上げ中なのに止めていない');
});

test('写真が無い間は、訳先を待つ状態になっても回転を出さない', async () => {
  world.core = planCore;
  selectable.languages = SUPPORTED;
  world.screen = screenOf('en', 'es');
  await start();
  await tap('translation.mode.photo');
  await becomes(screenOf('en', undefined));
  equal(world.photo.state.phase, 'idle');
});
