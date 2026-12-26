/**
 * PX-04 案B（A5）：会話の状態遷移（`ai-conversation-core.ts`）。時計と乱数は引数なので、通信も native も使わない。
 *
 * 実行: node --test src/lib/ai/ai-conversation-core.test.mjs
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);

const C = await import('./ai-conversation-core.ts');
const P = await import('./ai-conversation-protocol.ts');
const T = C.CONVERSATION_TIMING;

const GATE = { ok: true, remainingMs: 600_000, periodEnd: '2027-01-01T00:00:00.000Z', region: 'available', service: true };
const SESSION = { type: 'session', session_id: 'sess-1', resume_token: '0123456789abcdef', provisional: false };

/** 状態を持ち、直前の effects を返す */
function machine(start = C.CONVERSATION_IDLE) {
  const m = {
    state: start,
    now: 1_000,
    log: [],
    send(event) {
      const out = C.stepConversation(m.state, { ...event, now: m.now });
      m.state = out.state;
      m.log.push(...out.effects);
      return out.effects;
    },
    wait(ms, step = 250) {
      const fx = [];
      for (let t = 0; t < ms; t += step) {
        m.now += step;
        fx.push(...m.send({ type: 'tick' }));
      }
      return fx;
    },
    open(conn = m.state.conn) {
      return m.send({ type: 'socket_open', conn });
    },
    server(message, conn = m.state.conn) {
      return m.send({ type: 'server', conn, message });
    },
  };
  return m;
}

const types = (fx) => fx.map((e) => e.type);

function toPreparing(m = machine()) {
  m.send({ type: 'start', self: 'ja', partner: 'en', idPrefix: 'abc', enabled: true });
  return m;
}
function toConnecting(m = machine(), gate = GATE) {
  toPreparing(m);
  m.send({ type: 'checked', run: m.state.run, consent: true, gate, self: null, partner: null });
  m.send({ type: 'permission', run: m.state.run, result: 'granted' });
  return m;
}
function toActive(m = machine()) {
  toConnecting(m);
  m.open();
  m.server(SESSION);
  m.server({ type: 'quota', remaining_user_ms: 600_000, session_remaining_ms: 300_000 });
  return m;
}
function toListening(m = toActive(), side = 'self') {
  m.send({ type: 'listen', side });
  m.send({ type: 'mic_started', mic: m.state.mic });
  return m;
}
function toTranslating(m = toListening(), text = 'こんにちは') {
  const mic = m.state.mic;
  m.send({ type: 'mic_text', mic, text, final: true });
  m.send({ type: 'mic_end', mic });
  return m;
}
function toSpeaking(m = toTranslating()) {
  m.server({ type: 'translation', id: m.state.turn.utteranceId, text: 'hello' });
  return m;
}
function toReconnecting(m = toActive()) {
  m.send({ type: 'socket_closed', conn: m.state.conn });
  return m;
}
function toDraining(m = toTranslating()) {
  m.send({ type: 'end' });
  return m;
}

test('1 往復：確認 → 権限 → 接続 → 認識 → 送る 1 回 → 訳 → 読み上げ', () => {
  const m = machine();
  assert.deepEqual(types(m.send({ type: 'start', self: 'ja', partner: 'en', idPrefix: 'abc', enabled: true })), ['check']);
  assert.equal(m.state.link, 'preparing');
  assert.deepEqual(types(m.send({ type: 'checked', run: 1, consent: true, gate: GATE, self: null, partner: null })), ['request_permission']);
  assert.deepEqual(m.send({ type: 'permission', run: 1, result: 'granted' }), [{ type: 'open', conn: 1, resume: null }]);
  m.server(SESSION);
  assert.equal(m.state.link, 'active');
  assert.deepEqual(m.send({ type: 'listen', side: 'partner' }), [{ type: 'mic_start', mic: 1, language: 'en' }]);
  m.send({ type: 'mic_started', mic: 1 });
  assert.deepEqual(types(m.send({ type: 'mic_text', mic: 1, text: 'good', final: false })), ['send_speaking']);
  assert.deepEqual(m.send({ type: 'mic_text', mic: 1, text: 'good morning', final: true }), [], '3 秒以内の印は出さない・確定では送らない');
  m.send({ type: 'mic_text', mic: 1, text: 'good morning everyone', final: true });
  const sent = m.send({ type: 'mic_end', mic: 1 });
  assert.deepEqual(sent, [{ type: 'send_utterance', conn: 1, utterance: { id: 'abc-1-1', text: 'good morning everyone', source: 'en', target: 'ja' } }]);
  assert.deepEqual(m.send({ type: 'mic_end', mic: 1 }), [], '同じ回を 2 回送らない');
  assert.deepEqual(m.server({ type: 'translation', id: 'abc-1-0', text: '別の発話' }), [], '別の id の訳は捨てる');
  assert.equal(m.state.turn.kind, 'translating');
  const speak = m.server({ type: 'translation', id: 'abc-1-1', text: 'おはよう' });
  assert.deepEqual(speak, [{ type: 'speak', token: 1, text: 'おはよう', language: 'ja' }]);
  assert.deepEqual(m.server({ type: 'translation', id: 'abc-1-1', text: 'again' }), []);
  m.send({ type: 'speech_done', token: 1, issue: null });
  assert.equal(m.state.turn.kind, 'none');
  assert.equal(m.state.entries[0].speech, 'spoken');
});

test('区切り：無音・声が無い・最長・上限の手前・手で止める', () => {
  const silent = toListening();
  silent.send({ type: 'mic_text', mic: 1, text: 'abc', final: false });
  assert.deepEqual(types(silent.wait(T.silenceMs)), ['mic_stop']);

  const nothing = toListening();
  assert.deepEqual(types(nothing.wait(T.noSpeechMs)), ['mic_stop']);
  nothing.send({ type: 'mic_end', mic: 1 });
  assert.equal(nothing.state.notice, 'no_speech');

  const long = toListening();
  let fx = [];
  for (let i = 0; i < 40; i += 1) {
    long.now += 1_000;
    fx.push(...long.send({ type: 'mic_text', mic: 1, text: 'a'.repeat(i + 1), final: false }), ...long.send({ type: 'tick' }));
  }
  assert.equal(types(fx).filter((t) => t === 'mic_stop').length, 1);

  const cut = toListening();
  assert.ok(!types(cut.send({ type: 'mic_text', mic: 1, text: 'a'.repeat(149), final: false })).includes('mic_stop'));
  assert.ok(types(cut.send({ type: 'mic_text', mic: 1, text: 'a'.repeat(150), final: false })).includes('mic_stop'));
  assert.equal(cut.state.listenStop, 'length');
  const bytes = toListening();
  assert.ok(!types(bytes.send({ type: 'mic_text', mic: 1, text: '\u{1f600}'.repeat(112), final: false })).includes('mic_stop'));
  assert.ok(types(bytes.send({ type: 'mic_text', mic: 1, text: '\u{1f600}'.repeat(113), final: false })).includes('mic_stop'), '450 バイト');

  const hand = toListening();
  assert.deepEqual(types(hand.send({ type: 'done_talking' })), ['mic_stop']);
  assert.deepEqual(hand.send({ type: 'done_talking' }), []);
  assert.deepEqual(types(hand.wait(T.micStopMs)), ['mic_abort'], '認識の終わりが来なければ捨てる');
  assert.equal(hand.state.notice, 'mic_failed');
});

test('上限を超えた分は切って送り、notice で知らせる。語の境目・字の単位・結合文字を割らない', () => {
  const sentence = 'word '.repeat(50).trim();
  const m = toListening();
  m.send({ type: 'mic_text', mic: 1, text: sentence, final: true });
  const sent = m.send({ type: 'mic_end', mic: 1 }).find((e) => e.type === 'send_utterance');
  assert.equal(m.state.notice, 'input_trimmed');
  assert.ok(sent.utterance.text.length <= 200 && sent.utterance.text.endsWith('word'));
  assert.equal(m.state.entries[0].text, sent.utterance.text);

  const trim = P.trimUtteranceText;
  assert.equal(trim('短い', 'ja'), '短い');
  // 空白の無い言語は、後ろに空白があっても字の単位
  assert.equal([...trim('あ'.repeat(120) + ' ' + 'い'.repeat(200), 'ja')].length, 200);
  assert.equal([...trim('あ'.repeat(300), 'ja')].length, 200);
  assert.equal([...trim('😀'.repeat(300), 'en')].length, 150, '600 バイトまで');
  assert.equal(trim('ก'.repeat(150) + ' ' + 'ก'.repeat(200), 'th').length, 200);
  assert.equal(trim('a'.repeat(199) + '😀😀', 'en'), 'a'.repeat(199) + '😀');
  // 前半にしか空白が無ければ字の単位
  assert.equal([...trim('hi ' + 'a'.repeat(300), 'en')].length, 200);
  for (const [head, cluster, lang] of [
    ['a'.repeat(199), 'e\u0301\u0301', 'en'],
    ['a'.repeat(199), 'x\u200d\u2764', 'en'],
    ['a'.repeat(199), '\u{1f44d}\u{1f3fd}', 'en'],
    ['a'.repeat(199), '\u{1f1ef}\u{1f1f5}', 'en'],
    ['a'.repeat(199), '\u2764\ufe0f', 'en'],
    ['a'.repeat(199), '\u0e40\u0e01', 'th'],
    ['a'.repeat(199), '\u0e01\u0e34', 'th'],
    ['a'.repeat(199), '\u0e01\u0e48', 'th'],
    ['a'.repeat(199), '\u0e01\u0e33', 'th'],
  ]) {
    assert.equal(trim(head + cluster + 'zz', lang), head, JSON.stringify(cluster));
  }
  // ZWJ の後ろでは切らない
  assert.equal(trim('a'.repeat(198) + 'x\u200d\u2764zz', 'en'), 'a'.repeat(198));
  // 国旗 2 つ分：1 つ目は残る
  assert.equal(trim('a'.repeat(198) + '\u{1f1ef}\u{1f1f5}\u{1f1fa}\u{1f1f8}', 'en'), 'a'.repeat(198) + '\u{1f1ef}\u{1f1f5}');
});

test('認識の失敗：その回は送らない。権限・通信は会話を終える。使えない言語はその側だけ止める', () => {
  for (const code of ['no_speech', 'audio_capture', 'interrupted', 'failed']) {
    const m = toListening();
    if (code !== 'no_speech') m.send({ type: 'mic_text', mic: 1, text: 'half', final: false });
    m.send({ type: 'mic_error', mic: 1, code });
    m.send({ type: 'mic_text', mic: 1, text: 'half', final: true });
    assert.ok(!types(m.send({ type: 'mic_end', mic: 1 })).includes('send_utterance'), code);
    assert.equal(m.state.link, 'active');
    assert.notEqual(m.state.notice, null);
  }
  for (const [code, issue] of [['permission_denied', 'mic_denied'], ['service_unavailable', 'speech_unavailable'], ['network', 'recognition_network']]) {
    const m = toListening();
    const fx = m.send({ type: 'mic_error', mic: 1, code });
    assert.deepEqual(types(fx), ['mic_abort', 'send_stop', 'close']);
    assert.equal(m.state.end.issue, issue);
  }
  const m = toListening(toActive(), 'partner');
  m.send({ type: 'mic_error', mic: 1, code: 'language_not_supported' });
  m.send({ type: 'mic_end', mic: 1 });
  assert.deepEqual(m.send({ type: 'listen', side: 'partner' }), []);
  assert.equal(types(m.send({ type: 'listen', side: 'self' }))[0], 'mic_start');
});

test('始められない答え：使えない言語は黙って別の方式へ行かない', () => {
  for (const reason of ['platform_unsupported', 'language_not_defined', 'on_device_unsupported', 'on_device_unverified', 'native_unavailable']) {
    const m = toActive();
    m.send({ type: 'listen', side: 'self' });
    assert.deepEqual(m.send({ type: 'mic_refused', mic: 1, reason }), []);
    assert.equal(m.state.unavailable.self, reason);
    assert.equal(m.state.link, 'active');
    m.send({ type: 'listen', side: 'partner' });
    const fx = m.send({ type: 'mic_refused', mic: 2, reason });
    assert.deepEqual(types(fx), ['send_stop', 'close']);
    assert.equal(m.state.end.issue, 'languages_lost');
  }
  const m = toActive();
  m.send({ type: 'listen', side: 'self' });
  m.send({ type: 'mic_refused', mic: 1, reason: 'start_failed' });
  assert.equal(m.state.unavailable.self, null);
  assert.equal(m.state.notice, 'mic_failed');
});

test('確認：同意・中継の答え・地域・提供・残り・言語・権限の順に断り、接続しない', () => {
  const run = (over) => {
    const m = toPreparing();
    m.send({ type: 'checked', run: 1, consent: true, gate: GATE, self: null, partner: null, ...over });
    assert.ok(!types(m.log).includes('request_permission') && !types(m.log).includes('open'));
    return m.state.end;
  };
  const denied = run({ consent: false, gate: null });
  // 端末の未同意には、アプリの更新の印を付けない
  assert.deepEqual([denied.code, denied.issue], ['consent_required', null]);
  assert.equal(run({ gate: { ok: false, code: 'offline' } }).code, 'offline');
  assert.equal(run({ gate: { ...GATE, region: 'unavailable' } }).code, 'region_unavailable');
  assert.equal(run({ gate: { ...GATE, service: false } }).code, 'unconfigured');
  assert.equal(run({ gate: { ...GATE, service: undefined } }).code, 'unconfigured');
  assert.equal(run({ gate: { ...GATE, remainingMs: 0 } }).code, 'quota_exceeded');
  assert.equal(run({ self: 'on_device_unsupported', partner: 'on_device_unverified' }).issue, 'no_language_available');

  const one = toPreparing();
  one.send({ type: 'checked', run: 1, consent: true, gate: GATE, self: 'on_device_unsupported', partner: null });
  one.send({ type: 'permission', run: 1, result: 'granted' });
  one.server(SESSION);
  assert.deepEqual(one.send({ type: 'listen', side: 'self' }), [], '片側だけ使える時は片方向');
  assert.equal(types(one.send({ type: 'listen', side: 'partner' }))[0], 'mic_start');

  for (const [result, issue] of [['denied', 'mic_denied'], ['unavailable', 'audio_unavailable']]) {
    const m = toPreparing();
    m.send({ type: 'checked', run: 1, consent: true, gate: GATE, self: null, partner: null });
    assert.deepEqual(m.send({ type: 'permission', run: 1, result }), []);
    assert.equal(m.state.end.issue, issue);
  }
  for (const [self, partner, enabled, issue] of [['ja', 'ja', true, 'language_pair'], ['ja', 'xx', true, 'language_pair'], ['ja', 'en', false, 'disabled']]) {
    const m = machine();
    assert.deepEqual(m.send({ type: 'start', self, partner, idPrefix: 'a', enabled }), []);
    assert.equal(m.state.end.issue, issue);
  }
});

test('残りは中継の値だけ。接続中の 0 はリースを引いた値なので、話せて・つなぎ直す。止めるのは中継', () => {
  const m = toActive();
  m.wait(5_000);
  assert.equal(m.state.remainingMs, 600_000, '端末の時計で減らさない');
  m.server({ type: 'quota', remaining_user_ms: 0, session_remaining_ms: 1 });
  toListening(m);
  m.send({ type: 'mic_text', mic: m.state.mic, text: 'last words', final: true });
  assert.ok(types(m.send({ type: 'mic_end', mic: m.state.mic })).includes('send_utterance'), '最後のリースの間の発話を捨てない');
  m.send({ type: 'socket_closed', conn: m.state.conn });
  assert.ok(m.wait(500).some((e) => e.type === 'open'));
  m.open();
  m.server({ type: 'error', code: 'quota_exceeded' });
  assert.equal(m.state.end.code, 'quota_exceeded');
});

test('確定の後に続く途中の文：落とさず、合わせた長さで区切る', () => {
  for (const [final, interim, want] of [
    ['I would like', 'two tickets', 'I would like two tickets'],
    ['I would like', 'I would like two tickets', 'I would like two tickets'],
  ]) {
    const m = toListening();
    m.send({ type: 'mic_text', mic: 1, text: final, final: true });
    m.send({ type: 'mic_text', mic: 1, text: interim, final: false });
    const sent = m.send({ type: 'mic_end', mic: 1 }).find((e) => e.type === 'send_utterance');
    assert.equal(sent.utterance.text, want);
  }
  const m = toListening();
  assert.ok(!types(m.send({ type: 'mic_text', mic: 1, text: 'a'.repeat(100), final: true })).includes('mic_stop'));
  assert.ok(types(m.send({ type: 'mic_text', mic: 1, text: 'b'.repeat(55), final: false })).includes('mic_stop'));
});

test('warn と utterance_error：会話は続き、送り直さない', () => {
  const m = toTranslating();
  m.server({ type: 'warn', remaining_user_ms: 50_000 });
  assert.equal(m.state.warnRemainingMs, 50_000);
  assert.deepEqual(m.server({ type: 'utterance_error', id: m.state.turn.utteranceId, code: 'rate_limited' }), []);
  assert.equal(m.state.entries[0].error, 'rate_limited');
  assert.equal(m.state.link, 'active');
  const n = toTranslating();
  n.server({ type: 'utterance_error', id: n.state.turn.utteranceId, code: 'no_such_word' });
  assert.equal(n.state.entries[0].error, 'unknown');
});

test('訳の待ちが切れたら、stop を送らず閉じて再開する（送り直さない）。送れなかった発話は失敗', () => {
  const m = toTranslating();
  assert.deepEqual(types(m.wait(T.replyMs - 250)), []);
  assert.deepEqual(types(m.wait(250)), ['close']);
  assert.equal(m.state.entries[0].status, 'lost');
  assert.equal(m.state.link, 'reconnecting');
  const fx = m.wait(500);
  assert.deepEqual(types(fx), ['open']);
  m.open();
  assert.ok(!types(m.server(SESSION)).includes('send_utterance'));
  assert.equal(m.state.link, 'active');
  // 終了中の待ち切れは、そのまま終える
  const d = toDraining();
  d.now += T.replyMs;
  assert.deepEqual(types(d.send({ type: 'tick' })), ['send_stop', 'close']);
  assert.deepEqual([d.state.link, d.state.end.reason], ['ended', 'timeout']);
  const n = toTranslating();
  n.send({ type: 'send_failed', conn: 1, utteranceId: n.state.turn.utteranceId });
  assert.equal(n.state.entries[0].status, 'failed');
  assert.equal(n.state.turn.kind, 'none');
});

test('半二重：読み上げ中に話すと先に止める。聞いた文が無ければ側を替えられる', () => {
  const m = toSpeaking();
  assert.deepEqual(types(m.send({ type: 'listen', side: 'partner' })), ['speech_stop', 'mic_start']);
  assert.deepEqual(types(m.send({ type: 'listen', side: 'self' })), ['mic_abort', 'mic_start']);
  assert.deepEqual(m.send({ type: 'listen', side: 'self' }), []);
  assert.deepEqual(toTranslating().send({ type: 'listen', side: 'partner' }), [], '訳の待ちの間は次を始めない');
});

test('終了：訳の途中なら訳を受けて表示し、読まない。closed で終わる', () => {
  const m = toTranslating();
  const id = m.state.turn.utteranceId;
  assert.deepEqual(types(m.send({ type: 'end' })), ['send_stop']);
  assert.equal(m.state.link, 'draining');
  assert.deepEqual(m.server({ type: 'draining' }), []);
  assert.deepEqual(m.server({ type: 'translation', id, text: 'late' }), []);
  assert.equal(m.state.entries[0].translation, 'late');
  assert.deepEqual(types(m.server({ type: 'closed', reason: 'normal' })), ['close']);
  assert.deepEqual(m.state.end, { reason: 'stopped', code: null, issue: null, limit: null });
  const slow = toDraining();
  slow.wait(T.drainMs);
  assert.equal(slow.state.link, 'ended');
});

test('中継からの終わり：理由の語・知らない理由・error', () => {
  for (const [reason, want] of [['limit', 'limit'], ['idle', 'idle'], ['kill_switch', 'kill_switch'], ['budget', 'budget'], ['superseded', 'superseded'], ['normal', 'relay_closed'], ['drained', 'relay_closed'], ['whatever', 'relay_closed'], [null, 'relay_closed']]) {
    const m = toListening();
    const fx = m.server({ type: 'closed', reason });
    assert.deepEqual(types(fx), ['mic_abort', 'close'], String(reason));
    assert.equal(m.state.end.reason, want);
  }
  const m = toSpeaking();
  assert.deepEqual(types(m.server({ type: 'error', code: 'provider_error' })), ['speech_stop', 'close']);
  assert.equal(m.state.end.code, 'provider_error');
  const d = toActive();
  d.server({ type: 'draining' });
  assert.equal(d.state.link, 'draining');
  assert.deepEqual(d.send({ type: 'listen', side: 'self' }), []);
});

test('終わった後・古い番号の答えは何もしない', () => {
  const m = toTranslating();
  const id = m.state.turn.utteranceId;
  m.send({ type: 'leave' });
  const before = m.state;
  for (const e of [
    { type: 'server', conn: 1, message: { type: 'translation', id, text: 'x' } },
    { type: 'server', conn: 1, message: SESSION },
    { type: 'mic_text', mic: 1, text: 'x', final: true },
    { type: 'mic_end', mic: 1 },
    { type: 'speech_done', token: 1, issue: null },
    { type: 'permission', run: 1, result: 'granted' },
    { type: 'socket_closed', conn: 1 },
    { type: 'open_failed', conn: 1, code: 'offline' },
    { type: 'listen', side: 'self' },
    { type: 'end' },
    { type: 'tick' },
  ]) assert.deepEqual(m.send(e), [], e.type);
  assert.equal(m.state, before);
  toPreparing(m);
  assert.deepEqual(m.send({ type: 'checked', run: 1, consent: true, gate: GATE, self: null, partner: null }), [], '前の会話の確認の答え');
  assert.deepEqual(m.send({ type: 'server', conn: 1, message: SESSION }), []);
});

test('背面・割り込み：background は終える。inactive は聞く・読むだけ止める', () => {
  const b = toListening();
  assert.deepEqual(types(b.send({ type: 'app', app: 'background' })), ['mic_abort', 'send_stop', 'close']);
  assert.equal(b.state.end.reason, 'background');
  assert.deepEqual(b.send({ type: 'app', app: 'active' }), [], '戻っても自動で再開しない');
  assert.equal(b.state.link, 'ended');

  const i = toSpeaking();
  assert.deepEqual(types(i.send({ type: 'app', app: 'inactive' })), ['speech_stop']);
  assert.equal(i.state.link, 'active');
  assert.deepEqual(i.send({ type: 'listen', side: 'self' }), []);
  i.send({ type: 'app', app: 'active' });
  assert.equal(types(i.send({ type: 'listen', side: 'self' }))[0], 'mic_start');

  const t = toTranslating();
  t.send({ type: 'app', app: 'inactive' });
  assert.deepEqual(t.server({ type: 'translation', id: t.state.turn.utteranceId, text: 'x' }), [], '前面でない時は読まない');

  const bg = machine();
  bg.send({ type: 'app', app: 'background' });
  assert.deepEqual(bg.send({ type: 'start', self: 'ja', partner: 'en', idPrefix: 'a', enabled: true }), []);
});

test('切断と再開：最新のトークン・間隔・回数・期限。訳の途中の発話は送り直さない', () => {
  const m = toTranslating();
  assert.deepEqual(types(m.send({ type: 'socket_closed', conn: 1 })), []);
  assert.equal(m.state.link, 'reconnecting');
  assert.equal(m.state.entries[0].status, 'lost');
  assert.deepEqual(m.wait(250), []);
  assert.deepEqual(m.wait(250), [{ type: 'open', conn: 2, resume: { sessionId: 'sess-1', resumeToken: '0123456789abcdef' } }]);
  m.open();
  const fx = m.server({ ...SESSION, resume_token: 'ffffffffffffffff' });
  assert.ok(!types(fx).includes('send_utterance'));
  assert.equal(m.state.link, 'active');

  // 開かない接続は、期限（25 秒）の中で間を置いて試し続ける。再開の回数には数えない
  m.send({ type: 'socket_closed', conn: 2 });
  const delays = [];
  const at = [];
  const started = m.now;
  const counted = m.state.resumeCount;
  let lost = m.now;
  while (m.state.link === 'reconnecting') {
    m.now += 250;
    const out = m.send({ type: 'tick' });
    const open = out.find((e) => e.type === 'open');
    if (open) {
      delays.push(m.now - lost);
      at.push(m.now - started);
      assert.equal(open.resume.resumeToken, 'ffffffffffffffff');
      m.send({ type: 'socket_closed', conn: open.conn });
      lost = m.now;
    }
  }
  assert.deepEqual(delays.slice(0, 4), [500, 1_000, 2_000, 4_000]);
  assert.deepEqual(at, [500, 1_500, 3_500, 7_500, 11_500, 15_500, 19_500, 23_500]);
  assert.ok(at.at(-1) <= C.CONVERSATION_RESUME_WINDOW_MS - 1_000);
  assert.equal(m.state.resumeCount, counted);
  assert.deepEqual([m.state.end.reason, m.state.end.code], ['error', 'offline']);
});

test('再開の回数は会話全体で 6 回。成功しても戻さない', () => {
  const m = toActive();
  let opens = 0;
  for (let i = 0; i < 20 && m.state.link !== 'ended'; i += 1) {
    m.send({ type: 'socket_closed', conn: m.state.conn });
    if (m.wait(500).some((e) => e.type === 'open')) {
      opens += 1;
      m.open();
      m.open();
      m.server(SESSION);
    }
  }
  assert.equal(opens, C.CONVERSATION_MAX_RESUMES);
  assert.equal(m.state.end.code, 'offline');
});

test('再開：答えが無ければ期限で諦める・断られたら終える・client_disconnected は切断', () => {
  const hang = toReconnecting();
  const opens = hang.wait(C.CONVERSATION_RESUME_WINDOW_MS).filter((e) => e.type === 'open').length;
  assert.equal(hang.state.link, 'ended');
  assert.ok(opens >= 2 && opens <= 3, String(opens));
  assert.equal(hang.state.end.code, 'offline');
  for (const code of ['resume_rejected', 'busy', 'quota_exceeded']) {
    const m = toReconnecting();
    m.wait(500);
    m.server({ type: 'error', code });
    assert.equal(m.state.end.code, code);
    assert.ok(!m.wait(10_000).length, '自分で新しく始めない');
  }
  const failed = toReconnecting();
  failed.wait(500);
  failed.send({ type: 'open_failed', conn: failed.state.conn, code: 'offline' });
  assert.equal(failed.state.link, 'reconnecting');
  const c = toActive();
  c.server({ type: 'closed', reason: 'client_disconnected' });
  assert.equal(c.state.link, 'reconnecting');
  const first = toConnecting();
  first.send({ type: 'socket_closed', conn: 1 });
  assert.equal(first.state.end.issue, 'cannot_connect', '最初の接続は自動でやり直さない');
  assert.equal(first.state.end.code, null, '通信の断と言い切らない');
});

test('C-1 つなぎ直しの接続の一時的な失敗は、再開の材料を残して窓の中で試し直す。期限が切れたら、その失敗の理由で終える', () => {
  for (const code of ['offline', 'busy', 'rate_limited', 'budget_stop']) {
    const m = toReconnecting();
    const lost = m.now;
    const opens = [];
    while (m.state.link === 'reconnecting') {
      m.now += 250;
      const open = m.send({ type: 'tick' }).find((e) => e.type === 'open');
      if (!open) continue;
      opens.push(open);
      m.send({ type: 'open_failed', conn: open.conn, code });
    }
    assert.ok(opens.length >= 4, `${code} ${opens.length}`);
    assert.ok(opens.every((o) => o.resume.resumeToken === '0123456789abcdef'), code);
    assert.ok(m.now - lost <= C.CONVERSATION_RESUME_WINDOW_MS, code);
    assert.deepEqual([m.state.end.reason, m.state.end.code], ['error', code]);
  }
  const back = toReconnecting();
  back.wait(500);
  back.send({ type: 'open_failed', conn: back.state.conn, code: 'rate_limited' });
  back.wait(2_000);
  back.open();
  back.server(SESSION);
  assert.deepEqual([back.state.link, back.state.resumeError], ['active', null]);
});

test('C-2 つなぎ直しの接続の決まった失敗（権利・地域・同意・未設定・不明）は、試し直さずに終える', () => {
  for (const code of ['not_entitled', 'region_unavailable', 'consent_required', 'unconfigured', 'quota_exceeded', 'pending_link', 'unknown']) {
    const m = toReconnecting();
    m.wait(500);
    m.send({ type: 'open_failed', conn: m.state.conn, code });
    assert.deepEqual([m.state.link, m.state.end.code], ['ended', code]);
  }
  const first = toConnecting();
  first.send({ type: 'open_failed', conn: 1, code: 'busy' });
  assert.equal(first.state.link, 'ended', '最初の接続は今までどおり');
});

// ── 状態 × 出来事の総当たりと、無作為の列 ──

const STATES = {
  idle: () => machine(),
  'preparing/check': () => toPreparing(),
  'preparing/permission': () => { const m = toPreparing(); m.send({ type: 'checked', run: 1, consent: true, gate: GATE, self: null, partner: null }); return m; },
  connecting: () => toConnecting(),
  'active/none': () => toActive(),
  'active/mic-starting': () => { const m = toActive(); m.send({ type: 'listen', side: 'self' }); return m; },
  'active/mic-listening': () => toListening(),
  'active/mic-stopping': () => { const m = toListening(); m.send({ type: 'done_talking' }); return m; },
  'active/translating': () => toTranslating(),
  'active/speaking': () => toSpeaking(),
  reconnecting: () => toReconnecting(),
  'reconnecting/opened': () => { const m = toReconnecting(); m.wait(500); m.open(); return m; },
  'connecting/busy-wait': () => { const m = toConnecting(); m.server({ type: 'error', code: 'busy' }); return m; },
  'draining/closing': () => { const m = toSpeaking(); m.server({ type: 'closed', reason: 'limit' }); return m; },
  'reconnecting/attempt': () => { const m = toReconnecting(); m.wait(500); return m; },
  'reconnecting/speaking': () => toReconnecting(toSpeaking()),
  'draining/none': () => toDraining(toActive()),
  'draining/translating': () => toDraining(),
  ended: () => { const m = toActive(); m.send({ type: 'leave' }); return m; },
};

function eventsFor(s, rnd = () => 0) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const stale = (n) => (rnd() < 0.15 ? n - 1 : n);
  const conn = stale(s.conn);
  const mic = stale(s.mic);
  const uid = s.turn.kind === 'translating' && rnd() < 0.9 ? s.turn.utteranceId : 'other';
  const server = (message) => ({ type: 'server', conn, message });
  return [
    { type: 'start', self: 'ja', partner: 'en', idPrefix: 'p', enabled: true },
    { type: 'checked', run: stale(s.run), consent: rnd() < 0.95, gate: { ...GATE, remainingMs: pick([600_000, 600_000, 0]) }, self: null, partner: pick([null, 'on_device_unsupported']) },
    { type: 'permission', run: stale(s.run), result: pick(['granted', 'granted', 'denied']) },
    { type: 'open_failed', conn, code: pick(['offline', 'unknown']) },
    server({ ...SESSION }),
    server({ type: 'quota', remaining_user_ms: pick([600_000, 600_000, 0]), session_remaining_ms: 1_000 }),
    server({ type: 'translation', id: uid, text: 'x' }),
    server({ type: 'utterance_error', id: uid, code: 'busy' }),
    server({ type: 'warn', remaining_user_ms: 1_000 }),
    server({ type: 'draining' }),
    server({ type: 'closed', reason: pick(['normal', 'limit', 'client_disconnected']) }),
    server({ type: 'error', code: pick(['provider_error', 'busy', 'resume_rejected']) }),
    { type: 'socket_open', conn },
    { type: 'socket_closed', conn },
    { type: 'send_failed', conn, utteranceId: uid },
    { type: 'listen', side: pick(['self', 'partner']) },
    { type: 'done_talking' },
    { type: 'mic_started', mic },
    { type: 'mic_refused', mic, reason: pick(['start_failed', 'cancelled', 'on_device_unsupported']) },
    { type: 'mic_text', mic, text: pick(['', 'hello', 'a'.repeat(195), 'b'.repeat(250)]), final: rnd() < 0.5 },
    { type: 'mic_error', mic, code: pick(['no_speech', 'interrupted', 'failed', 'network']) },
    { type: 'mic_end', mic },
    { type: 'speech_done', token: stale(s.speech), issue: pick([null, 'unsupported']) },
    { type: 'stop_speech' },
    { type: 'end' },
    { type: 'leave' },
    { type: 'app', app: pick(['active', 'active', 'inactive', 'background']) },
    { type: 'tick' },
    { type: 'reset' },
  ];
}

/** 会話が先へ進む出来事の名前（無作為の列が深い状態まで届くように、多めに選ぶ） */
function forward(s) {
  if (s.link === 'idle' || s.link === 'ended') return ['start'];
  if (s.link === 'preparing') return [s.step === 'check' ? 'checked' : 'permission'];
  if (s.link === 'connecting') return s.socket ? ['session', 'socket_open'] : ['tick'];
  if (s.link === 'reconnecting') return s.socket ? ['session', 'socket_open'] : ['tick'];
  if (s.turn.kind === 'mic') return ['mic_text', 'mic_end', 'mic_started'];
  if (s.turn.kind === 'translating') return ['translation'];
  if (s.turn.kind === 'speaking') return ['speech_done', 'listen'];
  return ['listen'];
}

/** effects から端末の様子を組み立てて、守りを確かめる */
function watcher(m) {
  const w = { mic: m.state.turn.kind === 'mic', speaking: m.state.turn.kind === 'speaking', sent: new Set() };
  return (event) => {
    const before = m.state;
    const fx = m.send(event);
    const after = m.state;
    const where = `${before.link}/${before.turn.kind} + ${JSON.stringify(event).slice(0, 120)}`;
    // 出来事そのもので終わった認識・読み上げ
    if (before.turn.kind === 'mic' && (event.type === 'mic_end' || event.type === 'mic_refused') && event.mic === before.turn.mic) w.mic = false;
    if (before.turn.kind === 'speaking' && event.type === 'speech_done' && event.token === before.turn.token) w.speaking = false;
    for (const e of fx) {
      if (e.type === 'mic_abort') w.mic = false;
      if (e.type === 'speech_stop') w.speaking = false;
      if (e.type === 'mic_start') {
        assert.equal(after.link, 'active', where);
        assert.ok(!w.speaking, `読み上げ中に認識を始めない: ${where}`);
        w.mic = true;
      }
      if (e.type === 'speak') {
        assert.ok(!w.mic, `認識中に読まない: ${where}`);
        assert.equal(after.link, 'active', where);
        w.speaking = true;
      }
      if (e.type === 'send_utterance') {
        assert.equal(before.link, 'active', where);
        assert.equal(event.type, 'mic_end', where);
        assert.ok(!w.sent.has(e.utterance.id), `2 回送らない: ${where}`);
        w.sent.add(e.utterance.id);
      }
      if (e.type === 'open') {
        assert.ok(after.link === 'connecting' || after.link === 'reconnecting', where);
        if (e.resume === null) assert.notEqual(after.remainingMs, 0, `残りが無いのに始めない: ${where}`);
      }
      if (before.link === 'ended' || before.link === 'idle') assert.equal(e.type, 'check', `終わった後に送らない: ${where}`);
    }
    assert.equal(w.mic, after.turn.kind === 'mic', `認識の様子と状態: ${where}`);
    assert.equal(w.speaking, after.turn.kind === 'speaking', `読み上げの様子と状態: ${where}`);
    if (after.link === 'ended' || after.link === 'idle') assert.ok(after.turn.kind === 'none' && !after.socket, where);
    assert.ok(after.resumeCount <= C.CONVERSATION_MAX_RESUMES, where);
    return fx;
  };
}

test('状態 × 出来事の全部の組で守りが成り立つ', () => {
  let n = 0;
  const kinds = eventsFor(C.CONVERSATION_IDLE).length;
  for (const [name, make] of Object.entries(STATES)) {
    for (let i = 0; i < kinds; i += 1) {
      // 乱数の引きを替えて、引数の種類（番号の新旧・語）も回す
      for (const r of [0, 0.1, 0.5, 0.92, 0.999]) {
        const m = make();
        const want = name.split('/')[0];
        assert.equal(m.state.link, want, name);
        watcher(m)(eventsFor(m.state, () => r)[i]);
        n += 1;
      }
    }
  }
  assert.equal(n, Object.keys(STATES).length * kinds * 5);
});

test('無作為の列：守りが成り立ち、時計だけが進めば必ず ended に着く', () => {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  const seen = new Set();
  let sends = 0;
  let speaks = 0;
  let resumes = 0;
  const names = Object.keys(STATES);
  for (let run = 0; run < 3_000; run += 1) {
    const m = STATES[names[run % names.length]]();
    const step = watcher(m);
    for (let i = 0; i < 60; i += 1) {
      m.now += Math.floor(rnd() * 900);
      let list = eventsFor(m.state, rnd);
      // 会話が続くように、終わらせる出来事は時々だけ
      if (rnd() < 0.9) list = list.filter((e) => !['leave', 'end', 'reset'].includes(e.type) && !(e.type === 'server' && ['closed', 'error'].includes(e.message.type)) && !(e.type === 'app' && e.app === 'background'));
      const next = forward(m.state);
      const likely = list.filter((e) => next.includes(e.type === 'server' ? e.message.type : e.type));
      const from = likely.length && rnd() < 0.7 ? likely : list;
      for (const e of step(from[Math.floor(rnd() * from.length)])) {
        if (e.type === 'send_utterance') sends += 1;
        if (e.type === 'speak') speaks += 1;
        if (e.type === 'open' && e.resume) resumes += 1;
      }
      seen.add(`${m.state.link}/${m.state.turn.kind}`);
    }
    for (let t = 0; t < 200_000 && m.state.link !== 'ended' && m.state.link !== 'idle'; t += 500) {
      m.now += 500;
      step({ type: 'tick' });
    }
    assert.ok(m.state.link === 'ended' || m.state.link === 'idle', `run ${run}: ${m.state.link}`);
  }
  assert.ok(sends > 100 && speaks > 50 && resumes > 50, `${sends}/${speaks}/${resumes}`);
  for (const want of ['active/mic', 'active/translating', 'active/speaking', 'reconnecting/none', 'draining/translating', 'ended/none']) assert.ok(seen.has(want), want);
});

// ── 独立検品（2026-12-23）の直し ──

test('開いた再開：返事は切断から 25 秒まで待つ。受け取れなければ resume_lost', () => {
  const slow = toReconnecting();
  slow.wait(500);
  slow.open();
  assert.equal(slow.state.resumeCount, 1);
  assert.deepEqual(types(slow.wait(T.resumeAttemptMs + 8_000)), [], '開いた後は 8 秒で切らない');
  slow.server(SESSION);
  assert.equal(slow.state.link, 'active');

  const lost = toReconnecting();
  lost.wait(500);
  lost.open();
  lost.wait(C.CONVERSATION_RESUME_WINDOW_MS);
  assert.deepEqual([lost.state.link, lost.state.end.reason, lost.state.end.code], ['ended', 'resume_lost', 'offline']);

  // 前の試行が開いたのに返事が無いまま、次が断られた
  const rejected = toReconnecting();
  rejected.wait(500);
  rejected.open();
  rejected.send({ type: 'socket_closed', conn: rejected.state.conn });
  rejected.wait(1_000);
  rejected.server({ type: 'error', code: 'resume_rejected' });
  assert.deepEqual([rejected.state.end.reason, rejected.state.end.code], ['resume_lost', 'resume_rejected']);
  const plain = toReconnecting();
  plain.wait(500);
  plain.open();
  plain.server({ type: 'error', code: 'resume_rejected' });
  assert.equal(plain.state.end.reason, 'error');

  // 返事を受け取れた後の次の切断では、前の回を持ち越さない
  const again = toReconnecting();
  again.wait(500);
  again.open();
  again.send({ type: 'socket_closed', conn: again.state.conn });
  again.wait(1_000);
  again.open();
  again.server(SESSION);
  again.send({ type: 'socket_closed', conn: again.state.conn });
  again.wait(C.CONVERSATION_RESUME_WINDOW_MS);
  assert.deepEqual([again.state.end.reason, again.state.end.code], ['error', 'offline']);
});

test('busy：最初の開始だけ 5 秒後に 1 回試し直す。2 回目と再開の busy は busy_wait', () => {
  const m = toConnecting();
  m.open();
  assert.deepEqual(types(m.server({ type: 'error', code: 'busy' })), ['close']);
  assert.equal(m.state.link, 'connecting');
  assert.deepEqual(m.wait(C.CONVERSATION_BUSY_RETRY_MS - 250), []);
  assert.deepEqual(m.wait(250), [{ type: 'open', conn: 2, resume: null }]);
  assert.deepEqual(m.wait(10_000), [], '重ねて開かない');
  m.open();
  m.server({ type: 'error', code: 'busy' });
  assert.deepEqual([m.state.end.reason, m.state.end.code, m.state.end.issue], ['error', 'busy', 'busy_wait']);

  const ok = toConnecting();
  ok.server({ type: 'error', code: 'busy' });
  ok.wait(C.CONVERSATION_BUSY_RETRY_MS);
  ok.open();
  ok.server(SESSION);
  assert.equal(ok.state.link, 'active');

  for (const event of [{ type: 'end' }, { type: 'leave' }, { type: 'app', app: 'background' }]) {
    const w = toConnecting();
    w.server({ type: 'error', code: 'busy' });
    w.send(event);
    assert.equal(w.state.link, 'ended', event.type);
    assert.deepEqual(w.wait(20_000), []);
  }
  const resume = toReconnecting();
  resume.wait(500);
  resume.server({ type: 'error', code: 'busy' });
  assert.equal(resume.state.end.issue, 'busy_wait');
});

test('上限で読み上げ中：接続だけ閉じ、読み終えてから ended。利用者の操作ではすぐ終える', () => {
  const closing = () => {
    const m = toSpeaking();
    assert.deepEqual(types(m.server({ type: 'closed', reason: 'limit' })), ['close']);
    assert.equal(m.state.link, 'draining');
    assert.equal(m.state.closing.reason, 'limit');
    return m;
  };
  const read = closing();
  assert.deepEqual(read.wait(T.drainMs + 5_000), [], '排出の期限では切らない');
  assert.deepEqual(read.send({ type: 'listen', side: 'self' }), []);
  assert.deepEqual(read.send({ type: 'speech_done', token: read.state.speech, issue: null }), []);
  assert.deepEqual([read.state.link, read.state.end.reason, read.state.entries[0].speech], ['ended', 'limit', 'spoken']);
  const stuck = closing();
  assert.deepEqual(types(stuck.wait(T.speechMs)), ['speech_stop']);
  assert.equal(stuck.state.end.reason, 'limit');
  for (const [event, reason] of [[{ type: 'stop_speech' }, 'limit'], [{ type: 'end' }, 'limit'], [{ type: 'app', app: 'inactive' }, 'limit'], [{ type: 'leave' }, 'left'], [{ type: 'app', app: 'background' }, 'background']]) {
    const m = closing();
    assert.deepEqual(types(m.send(event)), ['speech_stop'], reason);
    assert.equal(m.state.end.reason, reason, event.type);
  }
  // 上限でない終わりは、すぐ止める
  const kill = toSpeaking();
  assert.deepEqual(types(kill.server({ type: 'closed', reason: 'kill_switch' })), ['speech_stop', 'close']);
});

test('上限の種類：5 分・月の枠・そのほか。区切りの 60 秒前は予告', () => {
  const limit = (setup) => {
    const m = toActive();
    setup(m);
    m.server({ type: 'closed', reason: 'limit' });
    return m.state.end.limit;
  };
  assert.equal(limit((m) => m.server({ type: 'quota', remaining_user_ms: 0, session_remaining_ms: 3_000 })), 'session');
  assert.equal(limit((m) => { m.server({ type: 'quota', remaining_user_ms: 0, session_remaining_ms: 200_000 }); m.server({ type: 'warn', remaining_user_ms: 20_000 }); }), 'month');
  assert.equal(limit((m) => m.server({ type: 'quota', remaining_user_ms: 0, session_remaining_ms: 200_000 })), 'other', '予約を引いた 0 だけでは月の枠と言わない');
  // 区切りの知らせの時刻で分ける（訳の残りを待って closed が遅れても変わらない）
  assert.equal(limit((m) => { m.server({ type: 'quota', remaining_user_ms: 1, session_remaining_ms: 15_000 }); m.server({ type: 'draining' }); m.now += 12_000; }), 'other');

  const m = toActive();
  assert.equal(m.state.sessionEndingSoon, false);
  m.server({ type: 'quota', remaining_user_ms: 600_000, session_remaining_ms: 70_000 });
  assert.equal(m.state.sessionEndingSoon, false);
  m.wait(9_750);
  assert.equal(m.state.sessionEndingSoon, false);
  m.wait(250);
  assert.equal(m.state.sessionEndingSoon, true);
});

test('両方の言語が使えなくなったら、その場で終える（認識の失敗の道でも）', () => {
  const m = toListening();
  m.send({ type: 'mic_error', mic: 1, code: 'language_not_supported' });
  m.send({ type: 'mic_end', mic: 1 });
  m.send({ type: 'listen', side: 'partner' });
  const fx = m.send({ type: 'mic_error', mic: 2, code: 'language_not_supported' });
  assert.deepEqual(types(fx), ['mic_abort', 'send_stop', 'close']);
  assert.equal(m.state.end.issue, 'languages_lost');
});

test('聞き取れた文は、「声が無い」の失敗でも送る。側の切り替えは送信にする。捨てる時は知らせる', () => {
  for (const final of [true, false]) {
    const m = toListening();
    m.send({ type: 'mic_text', mic: 1, text: 'トイレはどこ', final });
    m.send({ type: 'mic_error', mic: 1, code: 'no_speech' });
    assert.equal(m.state.notice, null);
    assert.ok(types(m.send({ type: 'mic_end', mic: 1 })).includes('send_utterance'));
  }
  const s = toListening();
  s.send({ type: 'mic_text', mic: 1, text: 'トイレは', final: true });
  assert.deepEqual(types(s.send({ type: 'listen', side: 'partner' })), ['mic_stop']);
  // まだ送る前は「送りました」と言わない
  assert.deepEqual([s.state.notice, s.state.listenStop, s.state.listenRefused], [null, 'side_switch', 'finishing_previous']);
  assert.ok(types(s.send({ type: 'mic_end', mic: 1 })).includes('send_utterance'));
  assert.deepEqual([s.state.notice, s.state.listenRefused], ['sent_before_switch', null], '送った後に「送りました」');

  for (const event of [{ type: 'server', conn: 1, message: { type: 'draining' } }, { type: 'server', conn: 1, message: { type: 'closed', reason: 'idle' } }]) {
    const d = toListening();
    d.send({ type: 'mic_text', mic: 1, text: 'abc', final: true });
    assert.ok(!types(d.send(event)).includes('send_utterance'));
    assert.equal(d.state.notice, 'not_sent');
    const empty = toListening();
    empty.send(event);
    assert.equal(empty.state.notice, null);
  }
  for (const event of [{ type: 'leave' }, { type: 'end' }]) {
    const u = toListening();
    u.send({ type: 'mic_text', mic: 1, text: 'abc', final: true });
    u.send(event);
    assert.equal(u.state.notice, null, event.type);
  }
});

test('区切った理由と、listen を断った理由', () => {
  const at = (make) => { const m = make(); m.send({ type: 'listen', side: 'self' }); return m.state.listenRefused; };
  assert.equal(at(() => toTranslating()), 'translating');
  assert.equal(at(() => toReconnecting()), 'not_active');
  assert.equal(at(() => { const m = toActive(); m.send({ type: 'app', app: 'inactive' }); return m; }), 'background');
  assert.equal(at(() => { const m = toActive(); m.send({ type: 'listen', side: 'self' }); m.send({ type: 'mic_refused', mic: 1, reason: 'on_device_unsupported' }); return m; }), 'language_unavailable');
  const user = toListening();
  user.send({ type: 'done_talking' });
  assert.equal(user.state.listenStop, 'user');
  const silent = toListening();
  silent.send({ type: 'mic_text', mic: 1, text: 'a', final: false });
  silent.wait(T.silenceMs);
  assert.equal(silent.state.listenStop, 'silence');
  const nothing = toListening();
  nothing.wait(T.noSpeechMs);
  assert.equal(nothing.state.listenStop, 'no_speech');
  const long = toListening();
  for (let i = 0; i < 40; i += 1) { long.now += 1_000; long.send({ type: 'mic_text', mic: 1, text: 'a'.repeat(i + 1), final: false }); long.send({ type: 'tick' }); }
  assert.equal(long.state.listenStop, 'max_time');
  long.send({ type: 'mic_end', mic: 1 });
  long.server({ type: 'translation', id: long.state.turn.utteranceId, text: 'x' });
  long.send({ type: 'listen', side: 'self' });
  assert.deepEqual([long.state.listenStop, long.state.listenRefused], [null, null]);
});

test('日本語を含まない組は、文章翻訳と同じ開け閉め', () => {
  assert.equal(C.conversationPairAllowed('en', 'th'), false);
  assert.equal(C.conversationPairAllowed('en', 'th', 'any_pair'), true);
  assert.equal(C.conversationPairAllowed('ja', 'en'), true);
  assert.equal(C.conversationPairAllowed('en', 'ja'), true);
  assert.equal(C.conversationPairAllowed('ja', 'ja', 'any_pair'), false);
  assert.equal(C.conversationPairAllowed('xx', 'ja'), false);
  const m = machine();
  m.send({ type: 'start', self: 'en', partner: 'th', idPrefix: 'a', enabled: true });
  assert.equal(m.state.end.issue, 'language_pair');
});

test('放置・離れる・背面は stop を送る。終わった後に再開トークンを残さない。active でなければ送らない', () => {
  const idle = toActive();
  assert.deepEqual(types(idle.wait(T.idleMs)), ['send_stop', 'close']);
  assert.equal(idle.state.end.reason, 'idle');
  for (const event of [{ type: 'leave' }, { type: 'app', app: 'background' }]) {
    const m = toActive();
    assert.deepEqual(types(m.send(event)), ['send_stop', 'close']);
    assert.equal(m.state.resume, null);
  }
  const i = toListening();
  assert.deepEqual(types(i.send({ type: 'app', app: 'inactive' })), ['mic_abort']);
  assert.equal(i.state.notice, 'interrupted');
});

// ── 独立検品の直し ──

test('F-3 終わりの原因：許可の時間切れ・最後の訳が来ない・接続の時間切れを分ける。停止・予算は停止の文', () => {
  const permission = toPreparing();
  permission.send({ type: 'checked', run: 1, consent: true, gate: GATE, self: null, partner: null });
  permission.wait(C.CONVERSATION_TIMING.permissionMs);
  assert.deepEqual([permission.state.end.reason, permission.state.end.issue, permission.state.end.code], ['timeout', 'permission_timeout', null]);

  const connect = toConnecting();
  connect.wait(C.CONVERSATION_TIMING.connectMs);
  assert.equal(connect.state.end.issue, 'cannot_connect');

  for (const [wait, stop] of [[C.CONVERSATION_TIMING.drainMs, true], [C.CONVERSATION_TIMING.replyMs, true], [C.CONVERSATION_TIMING.drainMs, false]]) {
    const m = toTranslating();
    m.send(stop ? { type: 'end' } : { type: 'server', conn: 1, message: { type: 'draining' } });
    m.wait(wait);
    assert.deepEqual([m.state.link, m.state.end.issue, m.state.end.code, m.state.entries[0].status], ['ended', 'last_reply_missing', null, 'lost'], `${wait} ${stop}`);
  }
  const quiet = toActive();
  quiet.send({ type: 'end' });
  quiet.wait(C.CONVERSATION_TIMING.drainMs);
  assert.deepEqual([quiet.state.end.reason, quiet.state.end.issue], ['stopped', null]);

  for (const [reason, code] of [['kill_switch', 'budget_stop'], ['budget', 'budget_stop'], ['unconfigured', 'unconfigured'], ['budget_unset', 'budget_stop'], ['price_unavailable', 'budget_stop'], ['other', 'budget_stop'], [undefined, 'unconfigured']]) {
    const m = toPreparing();
    m.send({ type: 'checked', run: 1, consent: true, gate: { ...GATE, service: false, reason }, self: null, partner: null });
    assert.equal(m.state.end.code, code, String(reason));
  }
});

test('F-3b 中継の失敗の後に通信の断へ戻ったら、期限の理由は通信の失敗', () => {
  const m = toReconnecting();
  m.wait(500);
  m.send({ type: 'open_failed', conn: m.state.conn, code: 'rate_limited' });
  assert.equal(m.state.resumeError, 'rate_limited');
  m.wait(2_000);
  m.send({ type: 'socket_closed', conn: m.state.conn });
  assert.equal(m.state.resumeError, null);
  while (m.state.link === 'reconnecting') {
    m.now += 250;
    const open = m.send({ type: 'tick' }).find((e) => e.type === 'open');
    if (open) m.send({ type: 'socket_closed', conn: open.conn });
  }
  assert.equal(m.state.end.code, 'offline');
});

test('F-8 中継へ届いた交換の失敗は、1 つの窓で 4 回まで。間隔は延ばす', () => {
  for (const code of ['budget_stop', 'rate_limited', 'provider_error', 'busy']) {
    const m = toReconnecting();
    const at = [];
    while (m.state.link === 'reconnecting') {
      m.now += 250;
      const open = m.send({ type: 'tick' }).find((e) => e.type === 'open');
      if (!open) continue;
      at.push(m.now);
      m.send({ type: 'open_failed', conn: open.conn, code });
    }
    assert.deepEqual(at.slice(1).map((x, i) => x - at[i]), [2_000, 4_000, 8_000], code);
    assert.equal(m.state.end.code, code);
  }
  // つなぎ直せたら数え直す
  const back = toReconnecting();
  back.wait(500);
  back.send({ type: 'open_failed', conn: back.state.conn, code: 'busy' });
  assert.equal(back.state.relayFailures, 1);
  back.wait(2_000);
  back.open();
  back.server(SESSION);
  assert.equal(back.state.relayFailures, 0);
});

test('F-4 新しく始めても前の行は残り、id は重ならない。200 行まで。画面を離れたら消える', () => {
  const m = toSpeaking();
  m.send({ type: 'end' });
  m.send({ type: 'server', conn: 1, message: { type: 'closed', reason: 'normal' } });
  assert.equal(m.state.link, 'ended');
  const next = toSpeaking(toTranslating(toListening(toActive(m))));
  assert.equal(next.state.entries.length, 2);
  assert.equal(new Set(next.state.entries.map((e) => e.id)).size, 2);
  const old = Array.from({ length: 200 }, (_, i) => ({ ...next.state.entries[0], id: `old-${i}` }));
  const full = toTranslating(toListening(toActive(machine({ ...C.CONVERSATION_IDLE, entries: old }))));
  assert.equal(full.state.entries.length, 200);
  assert.equal(full.state.entries[0].id, 'old-1', '古い物から消す');
  next.send({ type: 'leave' });
  assert.deepEqual(next.state.entries, []);
});

test('F-13 側を替えた時：送る前は「送りました」と言わず、送った後に知らせる', () => {
  const m = toListening();
  m.send({ type: 'mic_text', mic: 1, text: 'abc', final: true });
  m.send({ type: 'listen', side: 'partner' });
  assert.deepEqual([m.state.notice, m.state.listenRefused], [null, 'finishing_previous']);
  m.send({ type: 'mic_end', mic: 1 });
  assert.deepEqual([m.state.notice, m.state.listenRefused], ['sent_before_switch', null]);
  // 送れなかったら取り下げる
  m.send({ type: 'send_failed', conn: m.state.conn, utteranceId: m.state.turn.utteranceId });
  assert.deepEqual([m.state.notice, m.state.entries.at(-1).status], [null, 'failed']);
});

test('F-14 確かめられない側の知らせ。権利が無くなったら終える', () => {
  for (const reason of ['on_device_unverified', 'native_unavailable']) {
    const m = toActive();
    m.send({ type: 'listen', side: 'self' });
    m.send({ type: 'mic_refused', mic: m.state.mic, reason });
    assert.equal(m.state.notice, 'language_unverified', reason);
  }
  for (const make of [toPreparing, toActive, toTranslating]) {
    const m = make();
    m.send({ type: 'revoke' });
    assert.deepEqual([m.state.link, m.state.end.code], ['ended', 'not_entitled']);
  }
  const idle = machine();
  idle.send({ type: 'revoke' });
  assert.equal(idle.state.link, 'idle');
});

test('G-3b 端末の確認の前に終わった始め直しは、同じ組の時だけ前の回の使えない側を引き継ぐ', () => {
  const lost = () => {
    const m = toActive();
    m.send({ type: 'listen', side: 'self' });
    m.send({ type: 'mic_refused', mic: m.state.mic, reason: 'on_device_unsupported' });
    m.send({ type: 'end' });
    m.send({ type: 'server', conn: 1, message: { type: 'closed', reason: 'normal' } });
    return m;
  };
  for (const [partner, want] of [['en', 'on_device_unsupported'], ['ko', null]]) {
    const m = lost();
    m.send({ type: 'start', self: 'ja', partner, idPrefix: 'x', enabled: true });
    m.send({ type: 'checked', run: m.state.run, consent: true, gate: { ok: false, code: 'offline' }, self: null, partner: null });
    assert.deepEqual([m.state.link, m.state.unavailable.self], ['ended', want], partner);
  }
});
