/**
 * PX-04 案B（A1）：厳格な端末内の音声認識の入口（`ai-voice-recognition.ts`）を、**偽の native** で実際に動かす。
 *
 * 実行: node --test src/lib/ai/ai-voice-recognition.test.mjs
 * 偽の部品：`react-native`（`Platform.OS`）と `expo-speech-recognition`（`start`・`addListener` など）を `ai-voice-recognition-test-hook.mjs` が差し替える。
 *   - 「実際のファイル」：`onDeviceLocaleProbe` は `null` のまま＝**今の Build と同じ**（locale ごとの確認が無い）。
 *   - 「確認つき」：URL に `?probe=delegate` を付けて読み、確認の差し込み口だけを試験の関数へ替える（A2 が入った後の動きの想定）。
 * 守るもの：確認が true の時だけ native の `start` を呼ぶ（呼ぶ前に購読を付ける）・いつも `requiresOnDeviceRecognition: true`・error の後に始め直さない・
 * 始めない時は native に一切触れない・離脱の競合で遅れて始まらない・終わりに AVAudioSession を解放する。
 * 範囲：**実機の端末内の認識・locale ごとの確認の native（A2）は検証していない**。偽の native は、本物の `expo-speech-recognition` 56.0.3 の動きの写しではない（イベントの形だけ合わせた）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./ai-voice-recognition-test-hook.mjs', import.meta.url);

const C = await import('./ai-translation-core.ts');
const S = await import('../../config/speech-locales.ts');
const REAL = await import('./ai-voice-recognition.ts');
const WIRED = await import(new URL('./ai-voice-recognition.ts?probe=delegate', import.meta.url).href);

const ALL_LANGUAGES = [...C.AI_RELAY_LANGUAGES];
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** 偽の native：呼ばれた順の記録（log）と、`start` に渡されたオプション（starts）を持つ */
function makeNative({ onStart } = {}) {
  const log = [];
  const starts = [];
  const sessionCalls = [];
  const handlers = new Map();
  const native = {
    log,
    starts,
    sessionCalls,
    start(options) {
      log.push('start');
      starts.push(options);
      if (onStart) onStart(options);
    },
    stop() {
      log.push('stop');
    },
    abort() {
      log.push('abort');
    },
    addListener(name, handler) {
      log.push(`add:${name}`);
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(handler);
      return {
        remove() {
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
  };
  return native;
}

/** 試験ごとの環境（OS・native・確認）。確認は「確認つき」の入口だけが読む */
function setup({ os = 'ios', probe, onStart } = {}) {
  const native = makeNative({ onStart });
  globalThis.__px04aPlatformOS = os;
  globalThis.__px04aNative = native;
  globalThis.__px04aProbeImpl = probe ?? (() => true);
  const events = [];
  const callbacks = {
    onInterim: (text) => events.push(['interim', text]),
    onFinal: (text) => events.push(['final', text]),
    onEnd: () => events.push(['end']),
    onError: (code) => events.push(['error', code]),
  };
  return { native, callbacks, events };
}

async function teardown() {
  await REAL.abortStrictRecognition();
  await WIRED.abortStrictRecognition();
  await settle();
}

test('R-20 今の Build（実際のファイル・確認が null）：13言語のどれも始めない。native に一切触れない・コールバックも呼ばない', async () => {
  const { native, callbacks, events } = setup();
  try {
    assert.equal(REAL.onDeviceLocaleProbe, null, '今の依存（56.0.3）に locale ごとの確認が無い＝確認できない');
    for (const code of ALL_LANGUAGES) {
      assert.deepEqual(await REAL.startStrictRecognition(code, callbacks), { ok: false, reason: 'on_device_unverified' }, code);
      assert.deepEqual(await REAL.checkStrictRecognitionAvailability(code), { ok: false, reason: 'on_device_unverified' }, code);
    }
    // OS・言語の断りは、確認より先
    globalThis.__px04aPlatformOS = 'android';
    assert.deepEqual(await REAL.startStrictRecognition('ja', callbacks), { ok: false, reason: 'platform_unsupported' });
    globalThis.__px04aPlatformOS = 'ios';
    assert.deepEqual(await REAL.startStrictRecognition('pt-PT', callbacks), { ok: false, reason: 'language_not_defined' });
    assert.deepEqual(await REAL.startStrictRecognition('', callbacks), { ok: false, reason: 'language_not_defined' });
    // 停止・破棄は、始めていなければ何もしない（native の stop・abort も呼ばない）
    await REAL.stopStrictRecognition();
    await REAL.abortStrictRecognition();
    assert.deepEqual(native.log, [], 'native の呼び出しが1つも無い（購読・start・stop・abort・AVAudioSession）');
    assert.deepEqual(events, []);
  } finally {
    await teardown();
  }
});

test('R-21 確認が true：購読を付けてから start を1回・オプションは requiresOnDeviceRecognition: true・locale は表のもの（13言語）', async () => {
  for (const code of ALL_LANGUAGES) {
    const asked = [];
    const { native, callbacks } = setup({ probe: (locale) => (asked.push(locale), true) });
    try {
      const locale = S.resolveConversationSpeechLocale(code);
      assert.deepEqual(await WIRED.startStrictRecognition(code, callbacks), { ok: true, locale }, code);
      assert.deepEqual(asked, [locale], '確認は表の locale で1回');
      assert.deepEqual(native.log, ['add:result', 'add:error', 'add:end', 'start'], '購読が先・start は1回');
      assert.equal(native.starts.length, 1);
      assert.deepEqual(
        { ...native.starts[0] },
        { lang: locale, requiresOnDeviceRecognition: true, interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1 },
      );
    } finally {
      await teardown();
    }
  }
});

test('R-22 確認が false・確認できない・投げた・拒否・true 以外の値：start も購読もしない（native に触れない・別の方式へ行かない）', async () => {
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
      const { native, callbacks, events } = setup({ probe });
      try {
        assert.deepEqual(await WIRED.startStrictRecognition(code, callbacks), { ok: false, reason }, `${name} ${code}`);
        assert.deepEqual(native.log, [], `${name} ${code}: native の呼び出しが無い`);
        assert.deepEqual(events, []);
      } finally {
        await teardown();
      }
    }
  }
});

test('R-23 error の後に始め直さない：native のどのエラーでも start は1回のまま・理由を渡す・aborted は失敗にしない・end で畳む', async () => {
  // 翻訳タブの旧い層は、この4つ（language-not-supported・bad-grammar・client・unknown）でサーバーの認識へ落とす。この入口は落とさない
  const codes = [
    ['language-not-supported', 'language_not_supported'],
    ['bad-grammar', 'failed'],
    ['client', 'failed'],
    ['unknown', 'failed'],
    ['network', 'network'],
    ['not-allowed', 'permission_denied'],
    ['service-not-allowed', 'permission_denied'],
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

test('R-24 認識の結果：途中の文字・確定の文字を渡す／final が来ないまま終わったら最後の途中の文字を確定として渡す／end の後の古いイベントは無視', async () => {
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
});

test('R-25 開始の競合：確認の途中で abort されたら start しない（cancelled・遅れて始まらない）／同じ呼び出しの二重で古い方が始まらない', async () => {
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
  const second = setup({ probe: () => (n += 1) === 1 ? firstGate : true });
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
    third.native.abort = () => {
      third.native.log.push('abort');
      void WIRED.abortStrictRecognition();
    };
    assert.deepEqual(await WIRED.startStrictRecognition('en', third.callbacks), { ok: false, reason: 'cancelled' });
    assert.deepEqual(third.native.starts.map((o) => o.lang), ['ja-JP'], '離脱の後に en が始まらない');
  } finally {
    await teardown();
  }
});

test('R-26 start が投げた：start_failed を返し、やり直さない・購読を外す・AVAudioSession を解放する・onEnd は呼ばない', async () => {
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
    assert.deepEqual(events, []);
    await WIRED.stopStrictRecognition();
    assert.ok(!native.log.includes('stop'), '動いていないので stop を呼ばない');
  } finally {
    await teardown();
  }
});

test('R-27 停止・破棄・二重の開始：stop は native の stop を呼ぶだけ（end で畳む）／abort は onEnd を呼ばず解放する／二重の開始は前を破棄してから1回', async () => {
  const stopping = setup();
  try {
    await WIRED.startStrictRecognition('ko', stopping.callbacks);
    await WIRED.stopStrictRecognition();
    assert.equal(stopping.native.log.filter((entry) => entry === 'stop').length, 1);
    stopping.native.emit('end');
    await settle();
    assert.deepEqual(stopping.events, [['end']]);
    await WIRED.stopStrictRecognition(); // 終わった後は何も起きない
    assert.equal(stopping.native.log.filter((entry) => entry === 'stop').length, 1);
  } finally {
    await teardown();
  }
  const aborting = setup();
  try {
    await WIRED.startStrictRecognition('ko', aborting.callbacks);
    await WIRED.abortStrictRecognition();
    await WIRED.abortStrictRecognition(); // 冪等
    assert.deepEqual(aborting.events, [], 'abort は onEnd を呼ばない');
    assert.equal(aborting.native.log.filter((entry) => entry === 'abort').length, 1);
    assert.ok(aborting.native.log.includes('session:false'));
  } finally {
    await teardown();
  }
  const twice = setup();
  try {
    await WIRED.startStrictRecognition('ja', twice.callbacks);
    await WIRED.startStrictRecognition('en', twice.callbacks);
    assert.equal(twice.native.starts.length, 2);
    assert.deepEqual(twice.native.starts.map((o) => o.lang), ['ja-JP', 'en-US']);
    assert.ok(twice.native.starts.every((o) => o.requiresOnDeviceRecognition === true));
    const secondStart = twice.native.log.lastIndexOf('start');
    assert.ok(twice.native.log.indexOf('abort') > twice.native.log.indexOf('start') && twice.native.log.indexOf('abort') < secondStart, '前のセッションを破棄してから2回目の start');
  } finally {
    await teardown();
  }
});
