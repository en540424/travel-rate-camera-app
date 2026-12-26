/**
 * 要求元の国・地域による制御（中継 T48・2026-12-03）のアプリ側：451 `region_unavailable`・quota の `region`・事前の抑止・音声の規則・辞書。
 * 本物の HTTP の口（`ai-gateway-client.ts`）を、偽の fetch で通しで確かめる（本物の中継・事業者へは通信しない）。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./gateway-client-test-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const C = await import('./ai-translation-core.ts');
const { getAiGateway } = await import('./ai-gateway-client.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const tJa = createTranslator(DICTIONARIES, 'ja');
const src = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** 偽の fetch：要求を記録し、順に決めた応答を返す */
function fakeFetch(...responses) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, headers: init?.headers });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    return { status: r.status, json: async () => r.body };
  };
  return calls;
}
const REQ = { text: 'こんにちは', direction: 'from_ja', partnerLang: 'en' };
const QUOTA = { text_remaining: 98, text_limit: 100, voice_remaining_ms: 600_000, voice_limit_ms: 600_000, period_end: '2026-12-31T15:00:00.000Z', trial: false };
const SERVICES = { text: { available: true }, voice: { available: true } };
const REFUSED = { status: 451, body: { error: 'region_unavailable', detail: 'region_unavailable:country_unsupported:KP' } };

test('通しの確認①：451 region_unavailable → unknown ではなく専用の語。再試行しない・利用枠は減らない・専用の案内', async () => {
  const gw = getAiGateway();
  assert.equal(gw.kind, 'http');
  const calls = fakeFetch(REFUSED);
  const r = await gw.translateText(REQ, 'key-1');
  assert.deepEqual({ ok: r.ok, code: r.code }, { ok: false, code: 'region_unavailable' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://relay.test/v1/text/translate');
  // 画面の再試行の規則（ai-translate.tsx の for ループと同じ判定）：最初の失敗でやめる＝送るのは1回だけ
  assert.equal(C.shouldRetryText(r.code, 0), false);
  assert.equal(C.shouldRetryText(r.code, 1), false);
  assert.equal(C.keepIdempotencyKey(r.code), false);
  assert.equal(C.shouldRecheckService(r.code), false, '新しい通信（quota の取り直し）を足さない');
  assert.equal(C.isAiErrorResumable(r.code), false);
  const d = C.describeAiError(r.code, tJa);
  assert.equal(d.recovery, 'use_device_translation', '通常の翻訳へ案内する');
  assert.notEqual(d.message, C.describeAiError('unknown', tJa).message);
  assert.ok(d.message.includes('利用回数は減っていません'));
  // 451 でも中継の本文が region_unavailable でなければ（別の仕組みの 451）、作り話の理由を付けない（error の無い答えは「届いたか分からない」）
  fakeFetch({ status: 451, body: {} });
  assert.equal((await gw.translateText(REQ, 'key-2')).code, 'offline');
  // 成功は今までどおり
  fakeFetch({ status: 200, body: { translation: 'Hello', quota: QUOTA } });
  const ok = await gw.translateText(REQ, 'key-3');
  assert.deepEqual({ ok: ok.ok, translation: ok.translation, left: ok.quota.textRemaining }, { ok: true, translation: 'Hello', left: 98 });
});

test('通しの確認②：quota の region が unavailable → 抑止（ボタンを止めて理由）。音声は始めない。戻れば直る', async () => {
  const gw = getAiGateway();
  fakeFetch({ status: 200, body: { quota: QUOTA, services: SERVICES, region: { text: 'unavailable', voice: 'unavailable' } } });
  const blocked = await gw.getQuota();
  assert.ok(blocked.ok);
  assert.deepEqual(blocked.region, { text: 'unavailable', voice: 'unavailable' });
  assert.equal(blocked.quota.textRemaining, 98, '残量の読み取りは今までどおり');
  assert.deepEqual(blocked.services, { text: true, voice: true });
  const gate = C.textAvailability({ offered: true, service: blocked.services?.text, region: blocked.region?.text });
  assert.deepEqual(gate, { canSend: false, notice: 'region' });
  assert.equal(C.voiceStartBlock(blocked.region?.voice), 'region_unavailable');
  // 旅行先から戻った：次に quota を読んだ時の値で上書きされ、止めが外れる（画面は読むたびに set する）
  fakeFetch({ status: 200, body: { quota: QUOTA, services: SERVICES, region: { text: 'available', voice: 'available' } } });
  const back = await gw.getQuota();
  assert.deepEqual(C.textAvailability({ offered: true, service: back.services?.text, region: back.region?.text }), { canSend: true, notice: null });
  assert.equal(C.voiceStartBlock(back.region?.voice), null);
});

test('通しの確認③：region の欄が無い（古い中継）・形が違う → 「分からない」で今までどおり（止めない・理由を出さない）', async () => {
  const gw = getAiGateway();
  for (const region of [undefined, null, 'unavailable', 42, true, [], ['unavailable'], {}, { text: 'UNAVAILABLE', voice: 1 }, { text: null }, { text: { available: false } }]) {
    const body = { quota: QUOTA, services: SERVICES, ...(region === undefined ? {} : { region }) };
    fakeFetch({ status: 200, body });
    const q = await gw.getQuota();
    assert.ok(q.ok);
    assert.deepEqual(q.region, { text: undefined, voice: undefined }, JSON.stringify(region));
    assert.deepEqual(C.textAvailability({ offered: true, service: q.services?.text, region: q.region?.text }), { canSend: true, notice: null });
    assert.equal(C.voiceStartBlock(q.region?.voice), null);
  }
  // 片方だけ読める：読めた機能だけ効く
  fakeFetch({ status: 200, body: { quota: QUOTA, services: SERVICES, region: { text: 'available', voice: 'unavailable' } } });
  const half = await gw.getQuota();
  assert.deepEqual(half.region, { text: 'available', voice: 'unavailable' });
  // quota 自体が読めない時は、region も作らない（画面は前の値を残す）
  fakeFetch({ status: 503, body: { error: 'service_unavailable' } });
  assert.equal((await gw.getQuota()).ok, false);
});

test('抑止の規則（純粋関数）：unavailable の時だけ止める。停止中（services）は今までどおり。地域の理由が先', () => {
  const g = (offered, service, region) => C.textAvailability({ offered, service, region });
  // 今までの組み合わせ（region が available・分からない）は、変更前の `offered && service !== false` と同じ
  for (const region of ['available', undefined]) {
    for (const offered of [true, false]) {
      for (const service of [true, false, undefined]) {
        assert.equal(g(offered, service, region).canSend, offered && service !== false, `${offered} ${service} ${region}`);
        assert.equal(g(offered, service, region).notice, offered && service === false ? 'service' : null);
      }
    }
  }
  assert.deepEqual(g(true, true, 'unavailable'), { canSend: false, notice: 'region' });
  assert.deepEqual(g(true, undefined, 'unavailable'), { canSend: false, notice: 'region' });
  assert.deepEqual(g(true, false, 'unavailable'), { canSend: false, notice: 'region' }, '両方の時は地域の理由');
  assert.deepEqual(g(false, true, 'unavailable'), { canSend: false, notice: null }, '中継が未設定（準備中）の間は理由を出さない');
  assert.equal(C.voiceStartBlock('available'), null);
  assert.equal(C.voiceStartBlock(undefined), null);
  assert.equal(C.voiceStartBlock('unavailable'), 'region_unavailable');
  // 語彙：中継の文字列そのもの
  assert.equal(C.normalizeErrorCode('region_unavailable'), 'region_unavailable');
});

test('音声：始める前の規則（トークンの交換・マイク・接続をしない）と、upgrade の 451 を RN の WebSocket が専用の欄で渡さない根拠（自由な文言は読まない）', () => {
  // 状態：始める→エラー（region_unavailable）。再開のトークンは持たない・新しく始め直せる
  let s = C.voiceReducer(C.VOICE_IDLE, { type: 'start' });
  s = C.voiceReducer(s, { type: 'server', msg: { type: 'error', code: C.voiceStartBlock('unavailable') } });
  assert.deepEqual({ phase: s.phase, error: s.error, resumeToken: s.resumeToken, sessionId: s.sessionId }, { phase: 'error', error: 'region_unavailable', resumeToken: null, sessionId: null });
  assert.equal(C.voiceReducer(s, { type: 'start' }).phase, 'connecting');
  assert.equal(C.describeAiError(s.error, tJa).recovery, 'use_device_translation');
  // 配線：start() の先頭（マイクの許可・createVoiceAudio・open〈＝トークンの交換〉より前）で止める。見た目（画面の音声の部分）は変えない
  const hook = src('../../hooks/use-voice-session.ts');
  const start = hook.slice(hook.indexOf('const start = useCallback'));
  const guard = start.indexOf('voiceStartBlock(voiceRegionRef.current)');
  assert.ok(guard > 0);
  for (const later of ['starting.current = true', 'createVoiceAudio()', 'requestPermission()', 'await open(null)']) assert.ok(guard < start.indexOf(later), `${later} より前`);
  // 画面は会話に入れ替えた（PX-04 A6）：地域の外は会話の核が `getQuota` の region を見て、マイクの許可の前に止める
  const core = src('../../lib/ai/ai-conversation-core.ts');
  assert.match(core, /if \(g\.region === 'unavailable'\) return fail\(d, 'region_unavailable'\);[\s\S]*request_permission/);
  // 根拠：RN の WebSocket は upgrade の失敗の HTTP の状態を専用の欄で JS へ渡さない（JS とネイティブの橋のソースがあれば確かめる。SocketRocket の文言の中身は確かめていない）
  const wsJs = new URL('../../../node_modules/react-native/Libraries/WebSocket/WebSocket.js', import.meta.url);
  const wsMm = new URL('../../../node_modules/react-native/React/CoreModules/RCTWebSocketModule.mm', import.meta.url);
  if (existsSync(wsJs) && existsSync(wsMm)) {
    const js = readFileSync(wsJs, 'utf8');
    const failed = js.slice(js.indexOf("addListener('websocketFailed'"), js.indexOf("addListener('websocketFailed'") + 500);
    assert.match(failed, /new Event\('error'\)/, 'error の事象には欄が無い');
    assert.match(failed, /code: CLOSE_ABNORMAL,\s*reason: ev\.message/, 'close は code=1006 と文言だけ');
    assert.doesNotMatch(failed, /status|statusCode|httpStatus/i, 'HTTP の状態の欄が無い');
    const mm = readFileSync(wsMm, 'utf8');
    const body = mm.slice(mm.indexOf('didFailWithError'), mm.indexOf('didFailWithError') + 700);
    assert.match(body, /@"message" : error\.localizedDescription/, 'ネイティブが渡すのは message と id だけ');
    assert.doesNotMatch(body, /status|HTTPResponse/i);
  }
});

test('辞書：地域の4つのキーが13言語にあり、ja は「使えません」「利用回数は減っていません」・事業者の名前を出さない・既存の同意の文は変えない', () => {
  const KEYS = ['aiTranslation.error.regionUnavailable', 'aiTranslate.text.regionUnavailable', 'proplusPlans.features.regionNote', 'proplusPlans.features.regionNoteAll'];
  const langs = Object.keys(DICTIONARIES);
  assert.equal(langs.length, 13);
  for (const lang of langs) {
    for (const key of KEYS) {
      const v = DICTIONARIES[lang][key];
      assert.equal(typeof v, 'string', `${lang} ${key}`);
      assert.ok(v.length > 10, `${lang} ${key}`);
      assert.ok(!/Anthropic|Claude/i.test(v), `${lang} ${key}: 事業者の名前を出さない`);
      if (lang !== 'ja') assert.notEqual(v, DICTIONARIES.ja[key], `${lang} ${key}: ja のまま残さない`);
    }
    // 補間なしの文（値を差し込む名前が無い）
    for (const key of KEYS) assert.ok(!/\{\w+\}/.test(DICTIONARIES[lang][key]), `${lang} ${key}`);
  }
  const ja = DICTIONARIES.ja;
  assert.equal(ja['aiTranslation.error.regionUnavailable'], '今いる国・地域では、AI翻訳を使えません（AIの提供元が対応していない地域のため）。通常の翻訳（端末内・無料）はそのまま使えます。利用回数は減っていません。');
  assert.equal(ja['aiTranslate.text.regionUnavailable'], '今いる国・地域では、AI翻訳を使えません（AIの提供元が対応していない地域のため）。通常の翻訳（端末内・無料）をお使いください。');
  assert.equal(ja['proplusPlans.features.regionNote'], 'AI翻訳は、AIの提供元が対応している国・地域でのみ使えます（旅行先によっては使えません）。');
  assert.equal(ja['proplusPlans.features.regionNoteAll'], 'AIの機能は、AIの提供元が対応している国・地域でのみ使えます（旅行先によっては使えません）。');
  assert.equal(ja['proplus.ask.blocked.region'], '今いる国・地域では、AIを使えません');
  assert.equal(ja['proplus.itinerary.error.region'], '今いる国・地域では、旅程の読み取りを使えません');
  // 既存の文は変えない（同意の文・既存の注記）
  assert.equal(ja['proplusPlans.features.note'], '「準備中」の機能は、提供を開始するまで使えません。AI翻訳の毎月の利用枠は、提供開始時にAI翻訳の画面で表示します。');
  assert.match(ja['aiTranslate.consent.body'], /^AI翻訳では、入力した文章を/);
  // 画面の配線：購入前の注記は既存の注記と同じ見た目（styles.note）で、既存の注記の直後
  const plans = src('../../app/proplus/plans.tsx');
  assert.match(plans, /<ThemedText style=\{styles\.note\}>\{featuresNote\}<\/ThemedText>\}\s*\{regionNote != null && <ThemedText style=\{styles\.note\}>\{regionNote\}<\/ThemedText>\}/);
  // 旅程の読み取りか相談を出す Build だけ、AI の機能全体の文。どちらも出さない時（公開用）は今のまま
  assert.match(plans, /const showsAiBeyondTranslation = DEV_PRO_PLUS_PREVIEW \|\| PRO_PLUS_QA \|\| \(hasAi && \(SHOW_ITINERARY_IMPORT \|\| SHOW_AI_ASSISTANT\)\);/);
  assert.match(plans, /const regionNote = showsAiBeyondTranslation \? t\('proplusPlans\.features\.regionNoteAll'\) : hasAi \? t\('proplusPlans\.features\.regionNote'\) : null;/);
  // 既存の注記は、AI を出さない時・使えない行が無い時に替わる（T09）。使えない行がある時は今の文
  assert.match(plans, /const featuresNote = hasPreparing \? t\('proplusPlans\.features\.note'\) : hasAi \? t\('proplusPlans\.features\.quotaNote'\) : null;/);
  // 画面の配線：地域の案内は textAvailability の結果で出し、translate の再試行の規則は変えない
  const screen = src('../../app/proplus/ai-translate.tsx');
  assert.match(screen, /textGate\.notice === 'region' && <Notice>\{t\('aiTranslate\.text\.regionUnavailable'\)\}<\/Notice>/);
  assert.match(screen, /textGate\.notice === 'service' && <Notice>\{t\('aiTranslate\.text\.serviceUnavailable'\)\}<\/Notice>/);
});
