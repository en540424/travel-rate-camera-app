/**
 * PX-04 案B（A1）：厳格な端末内の音声認識の入口（`ai-voice-recognition.ts`）を、**偽の native** で実際に動かす。
 *
 * 実行: node --test src/lib/ai/ai-voice-recognition.test.mjs
 * 偽の部品：`react-native`（`Platform.OS`）と `modules/on-device-speech`（`start`・`addListener` など）を `ai-voice-recognition-test-hook.mjs` が差し替える。
 *   - 「実際のファイル」（REAL）：`onDeviceLocaleProbe` は、偽の native の `canRecognizeOnDevice` に聞く。
 *   - 「確認つき」（WIRED）：URL に `?probe=delegate` を付けて読み、確認の差し込み口だけを試験の関数へ替える（A2 が入った後の動きの想定）。
 *   - 「native 無し」（MISSING・NO_NATIVE）：`native=missing` を付けて読み、native の読み込みが失敗する Build を再現する（NO_NATIVE は確認も実際のファイルのまま）。
 *   - 待ち時間（確認の時間切れ・`abort` の `end` 待ち・`stop` の見張り）の時計は、どの読み込みでも偽の時計（`ai-voice-recognition-test-clock.mjs`）。時間は試験が進める。
 * 偽の native は、`abort()`・`stop()` の後に `error: aborted`・`end` を**後から**送る（本物の `ExpoSpeechRecognitionModule.swift` の `abort` と同じ。送る時機は試験が選ぶ：
 *   `auto`＝次の周回で／`manual`＝試験が `release()` するまで／`sync`＝呼び出しの中で／`never`＝送らない）。`abort()` は、保留中の `stop()` の `end` を打ち切る（Swift の `reset` の読み。実機は未確認）。
 * 守るもの：確認が true の時だけ native の `start` を呼ぶ（呼ぶ前に購読を付ける）・いつも `requiresOnDeviceRecognition: true`・error の後に始め直さない・
 * 始めない時は native に一切触れない・離脱の競合で遅れて始まらない・終わりに AVAudioSession を解放する・
 * **古い `abort` の `end` が新しいセッションを閉じない**・断られた開始でも前のセッションを畳む・`stop` の後に `end` が来なくても畳む・確認が返らなくても止まらない。
 * 範囲：**実機の端末内の認識・locale ごとの確認の native（A2）は検証していない**。偽の native は、本物の `expo-speech-recognition` 56.0.3 の動きの写しではない
 * （イベントの形と、`abort` の後に `end` が遅れて届く順だけ合わせた）。上限を超えて遅れた `end`・`stop` と `abort` が重なる `end` の2回は、防げない（入口の冒頭に書いた）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { makeFakeClock } from './ai-voice-recognition-test-clock.mjs';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./ai-voice-recognition-test-hook.mjs', import.meta.url);

const C = await import('./ai-translation-core.ts');
const S = await import('../../config/speech-locales.ts');
const K = await import('./ai-voice-recognition-core.ts');
const REAL = await import('./ai-voice-recognition.ts');
const WIRED = await import(new URL('./ai-voice-recognition.ts?probe=delegate', import.meta.url).href);
const MISSING = await import(new URL('./ai-voice-recognition.ts?probe=delegate&native=missing', import.meta.url).href);
const NO_NATIVE = await import(new URL('./ai-voice-recognition.ts?native=missing', import.meta.url).href);

const ALL_LANGUAGES = [...C.AI_RELAY_LANGUAGES];
/**
 * 試験ごとの時間切れ。本物の待ちは使わないので、普通は数ミリ秒で終わる。入口が `end` を待ったまま固まる変異・不具合では、試験の中の `await` が戻らなくなる。
 * 時間切れが無いと、そのファイルの後の試験も同じ入口の状態（`closing`）を引きずって、全部が止まる（変異検査の時間切れ〈300秒〉になり、「止まった」と数えられない）。
 */
const HANG_GUARD = { timeout: 8000 };
const settle = () => new Promise((resolve) => setImmediate(resolve));
const settleTimes = async (times) => {
  for (let i = 0; i < times; i += 1) await settle();
};
/** 1つのセッションの callback と、届いた順の記録 */
function makeCallbacks() {
  const events = [];
  const callbacks = {
    onInterim: (text) => events.push(['interim', text]),
    onFinal: (text) => events.push(['final', text]),
    onEnd: () => events.push(['end']),
    onError: (code) => events.push(['error', code]),
  };
  return { events, callbacks };
}
/** 約束の様子を見る（変異で終わらなくなっても、時間切れまで待たずに「終わっていない」と分かる） */
function track(promise) {
  const state = { done: false, value: undefined, error: undefined };
  promise.then(
    (value) => {
      state.done = true;
      state.value = value;
    },
    (error) => {
      state.done = true;
      state.error = error;
    },
  );
  return state;
}
const count = (log, entry) => log.filter((e) => e === entry).length;

/** 偽の native：呼ばれた順の記録（log）と、`start` に渡されたオプション（starts）を持つ */
function makeNative({ canRecognizeOnDevice = async () => true, onStart, onStop, abortDelivery = 'auto', stopDelivery = 'auto', abortKeepsStop = false, leakyRemove = false } = {}) {
  const log = [];
  const starts = [];
  const sessionCalls = [];
  const handlers = new Map();
  const held = [];
  let stopHandle = null;
  const deliver = (events) => {
    for (const [name, event] of events) native.emit(name, event);
  };
  const schedule = (mode, events) => {
    if (mode === 'auto') return setImmediate(() => deliver(events));
    if (mode === 'manual') held.push(events);
    if (mode === 'sync') deliver(events); // 呼び出しの中で届く（`abort()` が返る前に `end` が来る）
    return null; // never（何も送らない）／manual・sync は上で済ませた
  };
  const native = {
    log,
    starts,
    sessionCalls,
    canRecognizeOnDevice,
    start(options) {
      log.push('start');
      starts.push(options);
      if (onStart) onStart(options);
    },
    stop() {
      log.push('stop');
      if (onStop) onStop();
      stopHandle = schedule(stopDelivery, [['end']]);
    },
    abort() {
      log.push('abort');
      if (stopHandle !== null && !abortKeepsStop) {
        clearImmediate(stopHandle);
        stopHandle = null;
      }
      schedule(abortDelivery, [['error', { error: 'aborted', message: 'Speech recognition aborted.' }], ['end']]);
    },
    addListener(name, handler) {
      log.push(`add:${name}`);
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(handler);
      return {
        remove() {
          if (leakyRemove) return; // 外れない購読（`isCurrent()` の見張りだけが、古いイベントを止める）
          log.push(`remove:${name}`);
          handlers.set(name, handlers.get(name).filter((h) => h !== handler));
        },
      };
    },
    setAudioSessionActiveIOS(value, options) {
      log.push(`session:${value}`);
      sessionCalls.push([value, options]);
    },
    emit(name, event) {
      for (const handler of [...(handlers.get(name) ?? [])]) handler(event);
    },
    /** `manual` で保留した `abort`・`stop` の後のイベントを、今送る */
    release() {
      while (held.length > 0) deliver(held.shift());
    },
    /** 付いている購読の数（名前を渡せばその名前だけ） */
    listenerCount(name) {
      return name === undefined ? [...handlers.values()].reduce((sum, list) => sum + list.length, 0) : (handlers.get(name) ?? []).length;
    },
  };
  return native;
}

/** 試験ごとの環境（OS・native・確認・偽の時計）。確認は「確認つき」の入口だけが読む */
function setup({ os = 'ios', probe, ...nativeOptions } = {}) {
  const native = makeNative(nativeOptions);
  const clock = makeFakeClock();
  globalThis.__px04aPlatformOS = os;
  globalThis.__px04aNative = native;
  globalThis.__px04aProbeImpl = probe ?? (() => true);
  globalThis.__px04aClock = clock;
  const { events, callbacks } = makeCallbacks();
  return { native, callbacks, events, clock };
}

/** 動いているセッション・`end` 待ちを片付ける（`abort` は `end` か上限まで戻らないので、時計を進めながら待つ）。試験の終わりに必ず呼ぶ */
async function teardown() {
  const finished = Promise.all([REAL.abortStrictRecognition(), NO_NATIVE.abortStrictRecognition(), WIRED.abortStrictRecognition(), MISSING.abortStrictRecognition()]);
  const state = track(finished);
  for (let i = 0; i < 12 && !state.done; i += 1) {
    await settle();
    // 待ちの購読が残っていても、ここで解く（上限の時計が無い・外れている不具合でも、次の試験が前の試験の待ちを引きずらない）
    globalThis.__px04aNative.emit('end');
    globalThis.__px04aClock.advance(K.STRICT_END_WAIT_MS);
  }
  assert.ok(state.done, '後片付けが終わらない（`end` の待ちが上限でも戻らない）');
  await settle();
}

test('R-20 native の無い Build（実際のファイル）：13言語のどれも始めない。native に一切触れない・コールバックも呼ばない・時計は外れる', HANG_GUARD, async () => {
  const { native, callbacks, events, clock } = setup();
  try {
    for (const code of ALL_LANGUAGES) {
      assert.deepEqual(await NO_NATIVE.startStrictRecognition(code, callbacks), { ok: false, reason: 'on_device_unverified' }, code);
      assert.deepEqual(await NO_NATIVE.checkStrictRecognitionAvailability(code), { ok: false, reason: 'on_device_unverified' }, code);
    }
    // OS・言語の断りは、確認より先
    globalThis.__px04aPlatformOS = 'android';
    assert.deepEqual(await NO_NATIVE.startStrictRecognition('ja', callbacks), { ok: false, reason: 'platform_unsupported' });
    globalThis.__px04aPlatformOS = 'ios';
    assert.deepEqual(await NO_NATIVE.startStrictRecognition('pt-PT', callbacks), { ok: false, reason: 'language_not_defined' });
    assert.deepEqual(await NO_NATIVE.startStrictRecognition('', callbacks), { ok: false, reason: 'language_not_defined' });
    // 停止・破棄は、始めていなければ何もしない（native の stop・abort も呼ばない）
    await NO_NATIVE.stopStrictRecognition();
    await NO_NATIVE.abortStrictRecognition();
    assert.deepEqual(native.log, [], 'native の呼び出しが1つも無い（購読・start・stop・abort・AVAudioSession）');
    assert.deepEqual(events, []);
    assert.equal(clock.pending, 0, '確認が投げたら、確認の時間切れの時計は外れている');
  } finally {
    await teardown();
  }
});

test('R-20b 実際のファイルの確認：native の canRecognizeOnDevice に、表の locale で1回だけ聞く。true の時だけ始める（13言語）・false なら on_device_unsupported・投げたら on_device_unverified', HANG_GUARD, async () => {
  for (const code of ALL_LANGUAGES) {
    const locale = S.resolveConversationSpeechLocale(code);
    for (const [answer, expected] of [
      [async () => true, { ok: true, locale }],
      [async () => false, { ok: false, reason: 'on_device_unsupported' }],
      [async () => { throw new Error('boom'); }, { ok: false, reason: 'on_device_unverified' }],
    ]) {
      const asked = [];
      const { native, callbacks } = setup({ canRecognizeOnDevice: (l) => (asked.push(l), answer()) });
      try {
        assert.deepEqual(await REAL.startStrictRecognition(code, callbacks), expected, code);
        assert.deepEqual(asked, [locale]);
        assert.equal(native.starts.length, expected.ok ? 1 : 0);
      } finally {
        await teardown();
      }
    }
  }
});

test('R-21 確認が true：購読を付けてから start を1回・オプションは requiresOnDeviceRecognition: true・locale は表のもの（13言語）', HANG_GUARD, async () => {
  for (const code of ALL_LANGUAGES) {
    const asked = [];
    const { native, callbacks, clock } = setup({ probe: (locale) => (asked.push(locale), true) });
    try {
      const locale = S.resolveConversationSpeechLocale(code);
      assert.deepEqual(await WIRED.startStrictRecognition(code, callbacks), { ok: true, locale }, code);
      assert.deepEqual(asked, [locale], '確認は表の locale で1回');
      assert.deepEqual(native.log, ['add:result', 'add:error', 'add:end', 'start'], '購読が先・start は1回（前のセッションが無いので abort の待ちも無い）');
      assert.equal(native.starts.length, 1);
      assert.deepEqual(
        { ...native.starts[0] },
        { lang: locale, requiresOnDeviceRecognition: true, interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1 },
      );
      assert.equal(clock.pending, 0, '確認が返ったら、確認の時間切れの時計は外れている');
    } finally {
      await teardown();
    }
  }
});

test('R-22 確認が false・確認できない・投げた・拒否・true 以外の値：start も購読もしない（native に触れない・別の方式へ行かない）', HANG_GUARD, async () => {
  const cases = [
    ['false', () => false, 'on_device_unsupported'],
    ['false（非同期）', async () => false, 'on_device_unsupported'],
    ['undefined', () => undefined, 'on_device_unverified'],
    ['null', () => null, 'on_device_unverified'],
    ["'true'", () => 'true', 'on_device_unverified'],
    ['同期で投げる', () => { throw new Error('boom'); }, 'on_device_unverified'],
    ['非同期で拒否', async () => { throw new Error('boom'); }, 'on_device_unverified'],
  ];
  for (const [name, probe, reason] of cases) {
    for (const code of ALL_LANGUAGES) {
      const { native, callbacks, events, clock } = setup({ probe });
      try {
        assert.deepEqual(await WIRED.startStrictRecognition(code, callbacks), { ok: false, reason }, `${name} ${code}`);
        assert.deepEqual(native.log, [], `${name} ${code}: native の呼び出しが無い`);
        assert.deepEqual(events, []);
        assert.equal(clock.pending, 0);
      } finally {
        await teardown();
      }
    }
  }
});

test('R-23 error の後に始め直さない：native のどのエラーでも start は1回のまま・理由を渡す・aborted は失敗にしない・end で畳む', HANG_GUARD, async () => {
  // 翻訳タブの旧い層は、この5つ（language-not-supported・bad-grammar・client・unknown・service-not-allowed）でサーバーの認識へ落とす。この入口は落とさない
  const codes = [
    ['language-not-supported', 'language_not_supported'],
    ['dictation-disabled', 'language_not_supported'],
    ['bad-grammar', 'failed'],
    ['client', 'failed'],
    ['unknown', 'failed'],
    ['network', 'network'],
    ['not-allowed', 'permission_denied'],
    ['service-not-allowed', 'service_unavailable'],
    ['no-speech', 'no_speech'],
    ['audio-capture', 'audio_capture'],
    ['interrupted', 'interrupted'],
  ];
  for (const [nativeCode, expected] of codes) {
    const { native, callbacks, events } = setup();
    try {
      assert.equal((await WIRED.startStrictRecognition('ja', callbacks)).ok, true);
      native.emit('error', { error: nativeCode, message: 'x' });
      await settle();
      assert.deepEqual(events, [['error', expected]], nativeCode);
      native.emit('end');
      await settle();
      assert.deepEqual(events, [['error', expected], ['end']], `${nativeCode}: end は1回`);
      assert.equal(native.starts.length, 1, `${nativeCode}: start し直さない`);
      assert.ok(native.starts.every((o) => o.requiresOnDeviceRecognition === true));
      assert.deepEqual(native.sessionCalls, [[false, { notifyOthersOnDeactivation: true }]], `${nativeCode}: AVAudioSession を解放`);
    } finally {
      await teardown();
    }
  }
  // 利用者の停止（aborted）は失敗として見せない
  const { native, callbacks, events } = setup();
  try {
    await WIRED.startStrictRecognition('ja', callbacks);
    native.emit('error', { error: 'aborted', message: 'x' });
    await settle();
    assert.deepEqual(events, []);
  } finally {
    await teardown();
  }
});

test('R-24 認識の結果：途中の文字・確定の文字を渡す／確定の断片は全文へ組み立てて渡す／final が来ないまま終わったら最後の途中の文字を確定として渡す／end の後の古いイベントは無視', HANG_GUARD, async () => {
  const { native, callbacks, events } = setup();
  try {
    await WIRED.startStrictRecognition('ja', callbacks);
    native.emit('result', { isFinal: false, results: [{ transcript: 'こんに' }] });
    native.emit('result', { isFinal: true, results: [{ transcript: 'こんにちは' }] });
    assert.deepEqual(events, [['interim', 'こんに'], ['final', 'こんにちは']]);
    native.emit('end');
    await settle();
    assert.deepEqual(events.at(-1), ['end']);
    native.emit('result', { isFinal: true, results: [{ transcript: '遅れて届く' }] });
    assert.equal(events.filter(([kind]) => kind === 'final').length, 1, '終わった後のイベントは無視');
  } finally {
    await teardown();
  }
  const second = setup();
  try {
    await WIRED.startStrictRecognition('ja', second.callbacks);
    second.native.emit('result', { isFinal: false, results: [{ transcript: '話した途中' }] });
    second.native.emit('end');
    await settle();
    assert.deepEqual(second.events, [['interim', '話した途中'], ['final', '話した途中'], ['end']]);
  } finally {
    await teardown();
  }
  // iOS 18 の「疑似 final」：final が断片で複数回届く。続きでない断片（新しい区切り）は全文へ足して渡す／続き（前の断片で始まる）は置き換える
  const pieces = setup();
  try {
    await WIRED.startStrictRecognition('ja', pieces.callbacks);
    pieces.native.emit('result', { isFinal: true, results: [{ transcript: 'こんにちは' }] });
    pieces.native.emit('result', { isFinal: true, results: [{ transcript: ' 世界' }] });
    pieces.native.emit('result', { isFinal: true, results: [{ transcript: '世界です' }] });
    assert.deepEqual(pieces.events, [['final', 'こんにちは'], ['final', 'こんにちは 世界'], ['final', 'こんにちは 世界です']], '断片のまま渡さず、累積した全文を渡す');
    pieces.native.emit('end');
    await settle();
    assert.deepEqual(pieces.events.at(-1), ['end']);
    assert.equal(pieces.events.filter(([kind]) => kind === 'final').length, 3, 'final が来ていたので、救済の確定は足さない');
  } finally {
    await teardown();
  }
});

test('R-25 開始の競合：確認の途中で abort されたら start しない（cancelled・遅れて始まらない）／同じ呼び出しの二重で古い方が始まらない', HANG_GUARD, async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { native, callbacks, events } = setup({ probe: () => gate });
  try {
    const pending = WIRED.startStrictRecognition('ja', callbacks);
    await settle();
    await WIRED.abortStrictRecognition();
    release(true);
    assert.deepEqual(await pending, { ok: false, reason: 'cancelled' });
    assert.deepEqual(native.starts, []);
    assert.ok(!native.log.includes('start'));
    assert.deepEqual(events, []);
  } finally {
    await teardown();
  }
  // 二重：先の呼び出しが確認を待つ間に次の呼び出しが入ったら、先の呼び出しは始まらない
  let releaseFirst;
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let n = 0;
  const second = setup({ probe: () => ((n += 1) === 1 ? firstGate : true) });
  try {
    const first = WIRED.startStrictRecognition('ja', second.callbacks);
    await settle();
    const next = await WIRED.startStrictRecognition('en', second.callbacks);
    assert.equal(next.ok, true);
    const logBefore = second.native.log.length;
    releaseFirst(true);
    assert.deepEqual(await first, { ok: false, reason: 'cancelled' });
    assert.equal(second.native.starts.length, 1);
    assert.equal(second.native.starts[0].lang, 'en-US');
    // 古い呼び出しが、後から始めた生きているセッションを壊さない（abort・購読の解除をしない）：結果は届き、終わりは onEnd になる
    assert.deepEqual(second.native.log.slice(logBefore), [], '遅れて確認が終わった古い呼び出しは、native に何もしない');
    second.native.emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });
    assert.deepEqual(second.events, [['final', 'hello']], '新しいセッションは生きている');
    second.native.emit('end');
    await settle();
    assert.deepEqual(second.events, [['final', 'hello'], ['end']]);
  } finally {
    await teardown();
  }
  // 前のセッションを畳む間（native の abort の最中）に離脱が入った：その開始は始めない
  const third = setup();
  try {
    assert.equal((await WIRED.startStrictRecognition('ja', third.callbacks)).ok, true);
    const nativeAbort = third.native.abort.bind(third.native);
    third.native.abort = () => {
      nativeAbort();
      void WIRED.abortStrictRecognition();
    };
    assert.deepEqual(await WIRED.startStrictRecognition('en', third.callbacks), { ok: false, reason: 'cancelled' });
    assert.deepEqual(third.native.starts.map((o) => o.lang), ['ja-JP'], '離脱の後に en が始まらない');
  } finally {
    await teardown();
  }
});

test('R-26 start が投げた：start_failed を返し、やり直さない・購読を外す・AVAudioSession を解放する・onEnd は呼ばない', HANG_GUARD, async () => {
  const { native, callbacks, events } = setup({
    onStart: () => {
      throw new Error('start failed');
    },
  });
  try {
    assert.deepEqual(await WIRED.startStrictRecognition('ja', callbacks), { ok: false, reason: 'start_failed' });
    assert.equal(native.starts.length, 1, '1回だけ');
    assert.ok(native.starts.every((o) => o.requiresOnDeviceRecognition === true));
    assert.deepEqual(native.log, ['add:result', 'add:error', 'add:end', 'start', 'remove:result', 'remove:error', 'remove:end', 'session:false']);
    assert.equal(native.listenerCount(), 0);
    assert.deepEqual(events, []);
    await WIRED.stopStrictRecognition();
    assert.ok(!native.log.includes('stop'), '動いていないので stop を呼ばない');
  } finally {
    await teardown();
  }
});

test('R-27 停止・破棄・二重の開始：stop は native の stop を1回だけ呼ぶ（end で畳む）／abort は onEnd を呼ばず解放する／二重の開始は前を破棄してから1回', HANG_GUARD, async () => {
  const stopping = setup();
  try {
    await WIRED.startStrictRecognition('ko', stopping.callbacks);
    await WIRED.stopStrictRecognition();
    await WIRED.stopStrictRecognition(); // 止めている最中の二重の停止は、native へ渡さない
    assert.equal(count(stopping.native.log, 'stop'), 1);
    assert.equal(stopping.clock.pending, 1, '`end` が来ない時の見張りが1つ動いている');
    await settle(); // native が `end` を送る
    assert.deepEqual(stopping.events, [['end']]);
    assert.equal(stopping.clock.pending, 0, '`end` が来たら、見張りは外れている');
    assert.equal(stopping.native.listenerCount(), 0, '終わったら購読を全部外す');
    assert.deepEqual(stopping.native.sessionCalls, [[false, { notifyOthersOnDeactivation: true }]]);
    await WIRED.stopStrictRecognition(); // 終わった後は何も起きない
    assert.equal(count(stopping.native.log, 'stop'), 1);
    // 自分で終えたセッションは、次の開始で abort しない（現在のセッションから外れている）
    assert.equal((await WIRED.startStrictRecognition('en', makeCallbacks().callbacks)).ok, true);
    assert.equal(count(stopping.native.log, 'abort'), 0);
  } finally {
    await teardown();
  }
  const aborting = setup();
  try {
    await WIRED.startStrictRecognition('ko', aborting.callbacks);
    await WIRED.abortStrictRecognition();
    await WIRED.abortStrictRecognition(); // 冪等
    assert.deepEqual(aborting.events, [], 'abort は onEnd を呼ばない');
    assert.equal(count(aborting.native.log, 'abort'), 1);
    assert.ok(aborting.native.log.indexOf('abort') < aborting.native.log.indexOf('session:false'), '解放は、abort を出した後');
    assert.equal(aborting.native.listenerCount(), 0, '破棄したら購読を全部外す（`end` 待ちの1回きりの購読も）');
    assert.equal(aborting.clock.pending, 0);
  } finally {
    await teardown();
  }
  const twice = setup();
  const firstSession = makeCallbacks();
  const secondSession = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', firstSession.callbacks);
    await WIRED.startStrictRecognition('en', secondSession.callbacks);
    assert.equal(twice.native.starts.length, 2);
    assert.deepEqual(twice.native.starts.map((o) => o.lang), ['ja-JP', 'en-US']);
    assert.ok(twice.native.starts.every((o) => o.requiresOnDeviceRecognition === true));
    const secondStart = twice.native.log.lastIndexOf('start');
    assert.ok(twice.native.log.indexOf('abort') > twice.native.log.indexOf('start') && twice.native.log.indexOf('abort') < secondStart, '前のセッションを破棄してから2回目の start');
    // 前のセッションの callback へは、何も届かない（`onEnd` も）。結果は新しいセッションへ届き、新しいセッションは閉じていない
    await settleTimes(3);
    twice.native.emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });
    assert.deepEqual(firstSession.events, []);
    assert.deepEqual(secondSession.events, [['final', 'hello']]);
  } finally {
    await teardown();
  }
});

test('R-28 古い abort の end が新しいセッションを閉じない：end（または上限）を待ってから新しい購読を付ける・待つ間は start しない・購読は1回きり', HANG_GUARD, async () => {
  // 1) abort の error:aborted・end が後から届く（偽の native の既定）：新しいセッションは、その後に始まるので閉じない
  const auto = setup();
  const oldAuto = makeCallbacks();
  const newAuto = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', oldAuto.callbacks);
    assert.equal((await WIRED.startStrictRecognition('en', newAuto.callbacks)).ok, true);
    await settleTimes(3);
    auto.native.emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });
    assert.deepEqual(newAuto.events, [['final', 'hello']], '古い end が来ても、新しいセッションは生きている（結果が届き、onEnd は来ない）');
    assert.deepEqual(oldAuto.events, []);
    auto.native.emit('end');
    await settle();
    assert.deepEqual(newAuto.events, [['final', 'hello'], ['end']], '新しいセッション自身の end で、1回だけ終わる');
  } finally {
    await teardown();
  }

  // 2) 送る時機を試験が決める：end が届くまで、新しい開始は購読も start もしない。届いたら、解放してから始める
  const held = setup({ abortDelivery: 'manual' });
  const oldHeld = makeCallbacks();
  const newHeld = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', oldHeld.callbacks);
    const pending = track(WIRED.startStrictRecognition('en', newHeld.callbacks));
    await settleTimes(4);
    assert.equal(pending.done, false, '古い end を待っている間は、開始が終わらない');
    assert.equal(held.native.starts.length, 1, '待つ間に新しい start を呼ばない');
    assert.equal(count(held.native.log, 'abort'), 1);
    assert.equal(count(held.native.log, 'add:result'), 1, '待つ間に新しい購読を付けない');
    held.native.release(); // error: aborted と end が、後から届く
    await settleTimes(3);
    assert.equal(pending.done, true);
    assert.equal(pending.value.ok, true);
    assert.deepEqual(
      held.native.log.slice(4),
      [
        // 前のセッションの購読を外す → end 待ちの購読（1回きり）→ abort → end が届いて外れる → 解放 → 新しい購読 → start
        'remove:result', 'remove:error', 'remove:end', 'add:end', 'abort', 'remove:end', 'session:false',
        'add:result', 'add:error', 'add:end', 'start',
      ],
    );
    assert.equal(held.native.listenerCount(), 3, '残る購読は新しいセッションの3つだけ（end 待ちの購読は外れている）');
    assert.equal(held.clock.pending, 0, 'end が来たので、上限の時計は外れている');
    held.native.emit('result', { isFinal: true, results: [{ transcript: 'hi' }] });
    assert.deepEqual(newHeld.events, [['final', 'hi']]);
    assert.deepEqual(oldHeld.events, []);
  } finally {
    await teardown();
  }

  // 3) end が来ない：上限（STRICT_END_WAIT_MS）で見切って始める。上限の手前では始めない
  const never = setup({ abortDelivery: 'never' });
  const oldNever = makeCallbacks();
  const newNever = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', oldNever.callbacks);
    const pending = track(WIRED.startStrictRecognition('en', newNever.callbacks));
    await settleTimes(4);
    assert.equal(pending.done, false);
    never.clock.advance(K.STRICT_END_WAIT_MS - 1);
    await settleTimes(4);
    assert.equal(pending.done, false, '上限の手前では待つ');
    assert.equal(never.native.starts.length, 1);
    never.clock.advance(1);
    await settleTimes(4);
    assert.equal(pending.done, true, '上限で見切って始める（固まらない）');
    assert.equal(pending.value.ok, true);
    assert.equal(never.native.starts.length, 2);
    assert.equal(never.native.listenerCount(), 3, '見切った時も、end 待ちの購読を外す');
    assert.equal(never.clock.pending, 0);
    assert.ok(never.native.log.indexOf('session:false') < never.native.log.lastIndexOf('add:result'), '解放してから新しい購読');
    never.native.emit('result', { isFinal: true, results: [{ transcript: 'hi' }] });
    assert.deepEqual(newNever.events, [['final', 'hi']]);
  } finally {
    await teardown();
  }

  // 4) abort が投げた（既に止まっている）：end は来ないので待たない
  const throwing = setup();
  const oldThrowing = makeCallbacks();
  const newThrowing = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', oldThrowing.callbacks);
    throwing.native.abort = () => {
      throwing.native.log.push('abort');
      throw new Error('already stopped');
    };
    const pending = track(WIRED.startStrictRecognition('en', newThrowing.callbacks));
    await settleTimes(4);
    assert.equal(pending.done, true, 'abort が投げたら待たずに進む（時計を進めなくても終わる）');
    assert.equal(pending.value.ok, true);
    assert.equal(throwing.native.listenerCount(), 3);
    assert.equal(throwing.clock.pending, 0);
  } finally {
    await teardown();
  }

  // 5) end が abort() の呼び出しの中で届く：取りこぼさない（end 待ちの購読は、abort を呼ぶ前に付けてある）
  const sync = setup({ abortDelivery: 'sync' });
  const oldSync = makeCallbacks();
  const newSync = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', oldSync.callbacks);
    const pending = track(WIRED.startStrictRecognition('en', newSync.callbacks));
    await settleTimes(4);
    assert.equal(pending.done, true, 'abort の中で end が届いても、上限まで待たない');
    assert.equal(pending.value.ok, true);
    assert.equal(sync.native.listenerCount(), 3);
    assert.equal(sync.clock.pending, 0);
    sync.native.emit('result', { isFinal: true, results: [{ transcript: 'hi' }] });
    assert.deepEqual(newSync.events, [['final', 'hi']]);
  } finally {
    await teardown();
  }
});

test('R-29 続けて来た開始は、前の end 待ちが済むまで待つ：待っている開始に別の開始が重なっても、古い end は新しいセッションへ届かない', HANG_GUARD, async () => {
  const { native } = setup({ abortDelivery: 'manual' });
  const a = makeCallbacks();
  const b = makeCallbacks();
  const c = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', a.callbacks);
    const pendingB = track(WIRED.startStrictRecognition('en', b.callbacks));
    await settleTimes(3);
    // B は A の end を待っている。ここへ C が来る：動いているセッションは無い（A は畳み始めている）が、A の end の前に始めてはいけない
    const pendingC = track(WIRED.startStrictRecognition('ko', c.callbacks));
    await settleTimes(4);
    assert.equal(native.starts.length, 1, '古い end が来るまで、B も C も start しない');
    assert.equal(pendingB.done, false);
    assert.equal(pendingC.done, false);
    native.release();
    await settleTimes(4);
    assert.deepEqual(pendingB.value, { ok: false, reason: 'cancelled' }, 'C が後から来たので B は始まらない');
    assert.equal(pendingC.value.ok, true);
    assert.deepEqual(native.starts.map((o) => o.lang), ['ja-JP', 'ko-KR']);
    assert.equal(count(native.log, 'abort'), 1, 'abort は A の1回だけ');
    native.emit('result', { isFinal: true, results: [{ transcript: '안녕' }] });
    assert.deepEqual(c.events, [['final', '안녕']], 'C は古い end で閉じていない');
    assert.deepEqual([a.events, b.events], [[], []]);
  } finally {
    await teardown();
  }
});

test('R-30 断られた開始でも、動いている前のセッションを畳む（別の言語の認識が動いたままにならない）／古い断りは、後から始まった生きているセッションを壊さない', HANG_GUARD, async () => {
  const refusals = [
    ['言語の表に無い', 'pt-PT', 'ok', 'ios', 'language_not_defined'],
    ['端末内で認識できない（確認が false）', 'en', 'unsupported', 'ios', 'on_device_unsupported'],
    ['確認が投げた', 'en', 'throws', 'ios', 'on_device_unverified'],
    ['iOS 以外', 'en', 'ok', 'android', 'platform_unsupported'],
  ];
  for (const [name, code, mode, os, reason] of refusals) {
    let probeMode = 'ok';
    const { native, callbacks, clock } = setup({
      probe: () => {
        if (probeMode === 'throws') throw new Error('boom');
        return probeMode !== 'unsupported';
      },
    });
    const previous = makeCallbacks();
    try {
      assert.equal((await WIRED.startStrictRecognition('ja', previous.callbacks)).ok, true);
      probeMode = mode;
      globalThis.__px04aPlatformOS = os;
      assert.deepEqual(await WIRED.startStrictRecognition(code, callbacks), { ok: false, reason }, name);
      assert.equal(count(native.log, 'abort'), 1, `${name}: 前のセッションを畳む（abort）`);
      // OS を途中で替えた行（iOS 以外）では、解放は iOS の時だけ行うので見ない（実際には OS は変わらない）
      if (os === 'ios') assert.ok(native.log.includes('session:false'), `${name}: AVAudioSession を解放`);
      assert.equal(native.listenerCount(), 0, `${name}: 購読が残らない`);
      assert.equal(native.starts.length, 1, `${name}: 新しく start しない`);
      native.emit('result', { isFinal: true, results: [{ transcript: 'まだ聞いている？' }] });
      assert.deepEqual(previous.events, [], `${name}: 前のセッションへ、もう結果が届かない`);
      assert.equal(clock.pending, 0);
    } finally {
      await teardown();
    }
  }

  // 古い断り：確認が遅れて false を返した呼び出しが、その間に始まった新しいセッションを畳まない
  let releaseSlow;
  const slowProbe = new Promise((resolve) => {
    releaseSlow = resolve;
  });
  const { native } = setup({ probe: (locale) => (locale === 'ko-KR' ? slowProbe : true) });
  const live = makeCallbacks();
  const slowCallbacks = makeCallbacks();
  try {
    assert.equal((await WIRED.startStrictRecognition('ja', makeCallbacks().callbacks)).ok, true);
    const slow = track(WIRED.startStrictRecognition('ko', slowCallbacks.callbacks));
    await settleTimes(3);
    assert.equal((await WIRED.startStrictRecognition('en', live.callbacks)).ok, true);
    assert.equal(count(native.log, 'abort'), 1, 'ja を畳んだ1回');
    releaseSlow(false);
    await settleTimes(4);
    assert.deepEqual(slow.value, { ok: false, reason: 'on_device_unsupported' });
    assert.equal(count(native.log, 'abort'), 1, '古い断りは、生きている en のセッションを畳まない');
    native.emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });
    assert.deepEqual(live.events, [['final', 'hello']]);
    assert.deepEqual(slowCallbacks.events, []);
  } finally {
    await teardown();
  }
});

test('R-31 確認が返らない：時間切れで始めない（on_device_unverified）。手前では待つ・時計は外れる・遅れて true が返っても始めない・可否の確認も同じ', HANG_GUARD, async () => {
  let resolveProbe;
  const { native, callbacks, events, clock } = setup({
    probe: () =>
      new Promise((resolve) => {
        resolveProbe = resolve;
      }),
  });
  try {
    const start = track(WIRED.startStrictRecognition('ja', callbacks));
    const check = track(WIRED.checkStrictRecognitionAvailability('ja'));
    await settleTimes(4);
    assert.equal(start.done, false);
    assert.equal(check.done, false);
    assert.equal(clock.pending, 2, '確認の時間切れの時計が、開始と可否の確認で1つずつ');
    clock.advance(K.STRICT_PROBE_TIMEOUT_MS - 1);
    await settleTimes(4);
    assert.equal(start.done, false, '上限の手前では待つ');
    assert.equal(check.done, false);
    clock.advance(1);
    await settleTimes(4);
    assert.deepEqual(start.value, { ok: false, reason: 'on_device_unverified' });
    assert.deepEqual(check.value, { ok: false, reason: 'on_device_unverified' });
    assert.equal(clock.pending, 0);
    resolveProbe(true); // 遅れて返った true は使わない
    await settleTimes(4);
    assert.deepEqual(native.log, [], 'native に触れない');
    assert.deepEqual(events, []);
  } finally {
    await teardown();
  }
});

test('R-32 stop の後に end が来ない：見張りの上限で畳む（abort・解放・onEnd・最後の途中の文字は確定として渡す）／stop が投げたら、すぐ畳む', HANG_GUARD, async () => {
  const silent = setup({ stopDelivery: 'never' });
  const { events, callbacks } = silent;
  try {
    await WIRED.startStrictRecognition('ja', callbacks);
    silent.native.emit('result', { isFinal: false, results: [{ transcript: '話した途中' }] });
    await WIRED.stopStrictRecognition();
    assert.equal(count(silent.native.log, 'stop'), 1);
    silent.clock.advance(K.STRICT_STOP_WATCHDOG_MS - 1);
    await settleTimes(4);
    assert.deepEqual(events, [['interim', '話した途中']], '上限の手前では待つ');
    assert.equal(count(silent.native.log, 'abort'), 0);
    silent.clock.advance(1);
    await settleTimes(4);
    assert.deepEqual(events, [['interim', '話した途中'], ['final', '話した途中'], ['end']], '見切って、救済の確定と onEnd を1回ずつ');
    assert.equal(count(silent.native.log, 'abort'), 1, 'native が動いたままにならないよう abort する');
    assert.ok(silent.native.log.lastIndexOf('abort') < silent.native.log.indexOf('session:false'), '解放は、abort の end（または上限）の後');
    assert.equal(silent.native.listenerCount(), 0);
    assert.equal(silent.clock.pending, 0);
    // 次の開始は普通に始まり、abort の end で閉じない
    const next = makeCallbacks();
    assert.equal((await WIRED.startStrictRecognition('en', next.callbacks)).ok, true);
    await settleTimes(3);
    silent.native.emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });
    assert.deepEqual(next.events, [['final', 'hello']]);
  } finally {
    await teardown();
  }
  // 見張りの最中に新しい開始が来たら、見張りは外れる（古い見張りが、新しいセッションを畳まない）
  const replaced = setup({ stopDelivery: 'never' });
  const replacedNew = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', replaced.callbacks);
    await WIRED.stopStrictRecognition();
    assert.equal((await WIRED.startStrictRecognition('en', replacedNew.callbacks)).ok, true);
    assert.equal(replaced.clock.pending, 0, '前のセッションの見張りは外れている');
    replaced.clock.advance(K.STRICT_STOP_WATCHDOG_MS * 2);
    await settleTimes(4);
    assert.equal(count(replaced.native.log, 'abort'), 1, '古い見張りは何もしない（新しいセッションを畳まない）');
    replaced.native.emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });
    assert.deepEqual(replacedNew.events, [['final', 'hello']]);
  } finally {
    await teardown();
  }
  // stop() が投げた：end は来ない。その場で畳む
  const throwing = setup({
    onStop: () => {
      throw new Error('stop failed');
    },
  });
  try {
    await WIRED.startStrictRecognition('ja', throwing.callbacks);
    await WIRED.stopStrictRecognition();
    assert.deepEqual(throwing.events, [['end']], '投げたらその場で onEnd');
    assert.ok(throwing.native.log.includes('session:false'));
    assert.equal(throwing.native.listenerCount(), 0);
    assert.equal(throwing.clock.pending, 0, '見張りも外れている');
  } finally {
    await teardown();
  }
});

test('R-33 callback が投げても、AVAudioSession の解放と onEnd は行う（end の時に救済の onFinal が投げた場合）', HANG_GUARD, async () => {
  const { native, events } = setup();
  const callbacks = {
    onInterim: (text) => events.push(['interim', text]),
    onFinal: () => {
      throw new Error('callback failed');
    },
    onEnd: () => events.push(['end']),
    onError: (code) => events.push(['error', code]),
  };
  try {
    await WIRED.startStrictRecognition('ja', callbacks);
    native.emit('result', { isFinal: false, results: [{ transcript: '話した途中' }] });
    assert.throws(() => native.emit('end'), /callback failed/, '呼び出し側の例外は、握りつぶさず投げ直す');
    assert.equal(count(native.log, 'session:false'), 1, '解放は行う');
    assert.deepEqual(events, [['interim', '話した途中'], ['end']], 'onEnd も呼ぶ');
    assert.equal(native.listenerCount(), 0);
  } finally {
    await teardown();
  }
});

test('R-34 古いイベントを止める見張り（isCurrent）：購読が外れなくても、終わった・破棄したセッションへ結果・エラー・end が届かない', HANG_GUARD, async () => {
  const ended = setup({ leakyRemove: true });
  try {
    await WIRED.startStrictRecognition('ja', ended.callbacks);
    ended.native.emit('end');
    await settle();
    assert.deepEqual(ended.events, [['end']]);
    ended.native.emit('result', { isFinal: true, results: [{ transcript: '遅れて届く' }] });
    ended.native.emit('result', { isFinal: false, results: [{ transcript: '遅れて届く途中' }] });
    ended.native.emit('error', { error: 'no-speech', message: 'x' });
    ended.native.emit('end');
    await settle();
    assert.deepEqual(ended.events, [['end']], '終わった後のイベントは、何も届かず、onEnd も二重にならない');
    assert.equal(count(ended.native.log, 'session:false'), 1, '解放も二重にならない');
  } finally {
    await teardown();
  }
  const aborted = setup({ leakyRemove: true });
  try {
    await WIRED.startStrictRecognition('ja', aborted.callbacks);
    await WIRED.abortStrictRecognition();
    aborted.native.emit('result', { isFinal: true, results: [{ transcript: '遅れて届く' }] });
    aborted.native.emit('error', { error: 'no-speech', message: 'x' });
    aborted.native.emit('end');
    await settle();
    assert.deepEqual(aborted.events, [], '破棄した後のイベントは、何も届かない');
  } finally {
    await teardown();
  }
});

test('R-35 入口の可否の確認（checkStrictRecognitionAvailability）と native が無い Build：iOS 以外は断る・確認が true なら ok と locale・オプション・native が無ければ native_unavailable', HANG_GUARD, async () => {
  const asked = [];
  const android = setup({ os: 'android', probe: (locale) => (asked.push(locale), true) });
  try {
    assert.deepEqual(await WIRED.checkStrictRecognitionAvailability('ja'), { ok: false, reason: 'platform_unsupported' });
    assert.deepEqual(asked, [], 'OS を断る時は、確認を呼ばない');
    assert.deepEqual(android.native.log, []);
  } finally {
    await teardown();
  }
  for (const code of ALL_LANGUAGES) {
    const { native } = setup({ probe: () => true });
    try {
      const locale = S.resolveConversationSpeechLocale(code);
      const result = await WIRED.checkStrictRecognitionAvailability(code);
      assert.equal(result.ok, true, code);
      assert.equal(result.locale, locale);
      assert.deepEqual({ ...result.options }, { lang: locale, requiresOnDeviceRecognition: true, interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1 });
      assert.deepEqual(native.log, [], '可否の確認は、native に触れない');
    } finally {
      await teardown();
    }
  }
  const refusing = setup({ probe: () => false });
  try {
    assert.deepEqual(await WIRED.checkStrictRecognitionAvailability('ja'), { ok: false, reason: 'on_device_unsupported' });
    assert.deepEqual(await WIRED.checkStrictRecognitionAvailability('pt-PT'), { ok: false, reason: 'language_not_defined' });
    assert.deepEqual(refusing.native.log, [], '断られる確認（確認が false・言語が表に無い）も、native に触れない');
  } finally {
    await teardown();
  }
  // native の読み込みが失敗する Build：始めない（購読も start もしない）。停止・破棄は何もしない
  const missing = setup({ probe: () => true });
  try {
    assert.deepEqual(await MISSING.startStrictRecognition('ja', missing.callbacks), { ok: false, reason: 'native_unavailable' });
    assert.deepEqual(missing.native.log, []);
    assert.deepEqual(missing.events, []);
    await MISSING.stopStrictRecognition();
    await MISSING.abortStrictRecognition();
    assert.deepEqual(missing.native.log, []);
    assert.equal(missing.clock.pending, 0);
  } finally {
    await teardown();
  }
});

test('R-36 離脱の abort は、動いているセッションが無くても native を止める（古い・別の認識の end で JS だけが閉じた時）。end を確かめた後の2回目からは native を呼ばない', HANG_GUARD, async () => {
  // 1) 別の認識の end が、動いているセッションを JS の上だけで閉じた（native は動いたまま）。その後、stop は何もできないが、離脱の abort は native を止める
  const s = setup();
  const session = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', session.callbacks);
    s.native.emit('end');
    await settle();
    assert.deepEqual(session.events, [['end']]);
    assert.equal(count(s.native.log, 'abort'), 0);
    await WIRED.stopStrictRecognition();
    assert.equal(count(s.native.log, 'stop'), 0, '動いているセッションが無いので、stop は native を呼べない');
    await WIRED.abortStrictRecognition();
    assert.equal(count(s.native.log, 'abort'), 1, '離脱の abort は、セッションが無くても native を止める');
    assert.ok(s.native.log.lastIndexOf('session:false') > s.native.log.indexOf('abort'), 'abort の end の後に AVAudioSession を解放する');
    assert.equal(s.native.listenerCount(), 0, 'end を待つ1回きりの購読が残らない');
    assert.equal(s.clock.pending, 0);
    await WIRED.abortStrictRecognition();
    assert.equal(count(s.native.log, 'abort'), 1, 'abort の end を確かめた後は、native を呼ばない（冪等）');
  } finally {
    await teardown();
  }

  // 2) abort の end が来なかった（時間切れ）：止まったと確かめていないので、次の離脱の abort がもう一度 native へ出す
  const silent = setup({ abortDelivery: 'never' });
  try {
    await WIRED.startStrictRecognition('ja', makeCallbacks().callbacks);
    silent.native.emit('end');
    await settle();
    const first = track(WIRED.abortStrictRecognition());
    await settleTimes(3);
    assert.equal(first.done, false);
    silent.clock.advance(K.STRICT_END_WAIT_MS);
    await settleTimes(3);
    assert.equal(first.done, true);
    assert.equal(count(silent.native.log, 'abort'), 1);
    const second = track(WIRED.abortStrictRecognition());
    await settleTimes(3);
    silent.clock.advance(K.STRICT_END_WAIT_MS);
    await settleTimes(3);
    assert.equal(second.done, true);
    assert.equal(count(silent.native.log, 'abort'), 2, 'end を確かめていないので、もう一度 native へ出す');
  } finally {
    await teardown();
  }

  // 3) 別の abort の end を待っている最中は、native の abort を重ねない（重ねると、待ちが済んだ後に遅れた end が届く）
  const held = setup({ abortDelivery: 'manual' });
  try {
    await WIRED.startStrictRecognition('ja', makeCallbacks().callbacks);
    held.native.emit('end');
    await settle();
    const a = track(WIRED.abortStrictRecognition());
    await settleTimes(3);
    const b = track(WIRED.abortStrictRecognition());
    await settleTimes(3);
    assert.equal(count(held.native.log, 'abort'), 1, '待っている間の2回目は、native へ重ねて出さない');
    assert.equal(a.done || b.done, false);
    held.native.release();
    await settleTimes(4);
    assert.equal(a.done && b.done, true, 'どちらも、1回の end で済む');
    assert.equal(count(held.native.log, 'abort'), 1);
  } finally {
    await teardown();
  }

  // 4) stop の end が JS へ届く前に次の開始が入った（abort の end と2回届く窓。防げない既知の窓。偽の native は、stop の end を abort の後も届ける）。
  //    JS の上で新しいセッションが閉じても閉じなくても、離れた時の abort で native が止まる（abort はこの開始の前の1回と、離脱の1回）
  const overlap = setup({ abortKeepsStop: true });
  try {
    await WIRED.startStrictRecognition('ja', makeCallbacks().callbacks);
    await WIRED.stopStrictRecognition();
    const next = track(WIRED.startStrictRecognition('en', makeCallbacks().callbacks));
    await settleTimes(5);
    assert.equal(next.done, true);
    assert.equal(count(overlap.native.log, 'abort'), 1, '次の開始が、止めている最中の前のセッションを abort する');
    await WIRED.abortStrictRecognition();
    assert.equal(count(overlap.native.log, 'abort'), 2, '離れた時に、もう一度 native を止める');
    assert.equal(overlap.native.listenerCount(), 0);
  } finally {
    await teardown();
  }

  // 5) start を出していない（今の Build）：離脱の abort は native に触れない
  const never = setup();
  try {
    await REAL.abortStrictRecognition();
    await WIRED.abortStrictRecognition();
    assert.deepEqual(never.native.log, []);
  } finally {
    await teardown();
  }
});

test('R-37 stop の見張りが切れた後の end 待ちの間に、離脱・次の開始が入ったら onFinal・onEnd を呼ばない（解放だけ）／callback が投げたら、握りつぶさず記録する', HANG_GUARD, async () => {
  // 1) 離脱（abortStrictRecognition）
  const leave = setup({ stopDelivery: 'never', abortDelivery: 'manual' });
  try {
    await WIRED.startStrictRecognition('ja', leave.callbacks);
    leave.native.emit('result', { isFinal: false, results: [{ transcript: '話した途中' }] });
    await WIRED.stopStrictRecognition();
    leave.clock.advance(K.STRICT_STOP_WATCHDOG_MS); // 見張りが切れた：abort を出して、その end を待つ
    await settleTimes(3);
    assert.equal(count(leave.native.log, 'abort'), 1);
    assert.deepEqual(leave.events, [['interim', '話した途中']], '待っている間は、まだ何も渡さない');
    const leaving = track(WIRED.abortStrictRecognition());
    await settleTimes(3);
    assert.equal(count(leave.native.log, 'abort'), 1, '待っている最中の離脱は、native の abort を重ねない');
    leave.native.release();
    await settleTimes(4);
    assert.equal(leaving.done, true);
    assert.deepEqual(leave.events, [['interim', '話した途中']], '離脱の後に、救済の onFinal も onEnd も呼ばない（確定の文字が中継へ送られない）');
    assert.equal(count(leave.native.log, 'session:false'), 1, '解放だけは行う');
    assert.equal(leave.native.listenerCount(), 0);
    assert.equal(leave.clock.pending, 0);
  } finally {
    await teardown();
  }

  // 2) 次の開始
  const restart = setup({ stopDelivery: 'never', abortDelivery: 'manual' });
  const fresh = makeCallbacks();
  try {
    await WIRED.startStrictRecognition('ja', restart.callbacks);
    restart.native.emit('result', { isFinal: false, results: [{ transcript: '話した途中' }] });
    await WIRED.stopStrictRecognition();
    restart.clock.advance(K.STRICT_STOP_WATCHDOG_MS);
    await settleTimes(3);
    const starting = track(WIRED.startStrictRecognition('en', fresh.callbacks));
    await settleTimes(3);
    assert.equal(starting.done, false, '古い end を待っている間は、次の開始も待つ');
    restart.native.release();
    await settleTimes(4);
    assert.equal(starting.done, true);
    assert.equal(starting.value.ok, true);
    assert.deepEqual(restart.events, [['interim', '話した途中']], '次の開始の後に、前のセッションの onFinal・onEnd を呼ばない');
    assert.equal(count(restart.native.log, 'abort'), 1);
    assert.ok(restart.native.log.indexOf('session:false') < restart.native.log.lastIndexOf('start'), '解放は、次の start より前');
    restart.native.emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });
    assert.deepEqual(fresh.events, [['final', 'hello']]);
  } finally {
    await teardown();
  }

  // 3) callback が投げた：解放と onEnd は済ませ、タイマーの中の未処理の拒否にせず、console.warn で記録する
  const warned = [];
  const originalWarn = console.warn;
  console.warn = (...args) => {
    warned.push(args);
  };
  const throwing = setup({ stopDelivery: 'never' });
  const calls = [];
  try {
    const callbacks = {
      onInterim: () => calls.push('interim'),
      onFinal: () => {
        throw new Error('final failed');
      },
      onEnd: () => calls.push('end'),
      onError: () => calls.push('error'),
    };
    await WIRED.startStrictRecognition('ja', callbacks);
    throwing.native.emit('result', { isFinal: false, results: [{ transcript: '話した途中' }] });
    await WIRED.stopStrictRecognition();
    throwing.clock.advance(K.STRICT_STOP_WATCHDOG_MS);
    await settleTimes(5);
    assert.equal(warned.length, 1, '握りつぶさず記録する（1回）');
    assert.match(String(warned[0][0]), /StrictRecognition/);
    assert.equal(warned[0][1]?.message, 'final failed');
    assert.deepEqual(calls, ['interim', 'end'], 'onFinal が投げても onEnd は呼ぶ');
    assert.equal(count(throwing.native.log, 'session:false'), 1);
  } finally {
    console.warn = originalWarn;
    await teardown();
  }
});
