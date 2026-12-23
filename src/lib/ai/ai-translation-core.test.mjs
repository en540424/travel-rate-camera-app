/**
 * Pro+ AI翻訳のアプリ側ロジック（入力検査・残量表示・エラー案内・音声セッションの状態）と、開発用の模擬の中継の検証。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./ai-translation-core.ts');
const { createMockGateway } = await import('./ai-gateway-mock.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
// 表示の文は呼び出し側が渡す翻訳関数で作る（GX-07）。ja は置き換え前と同じ文
const tJa = createTranslator(DICTIONARIES, 'ja');
const tEn = createTranslator(DICTIONARIES, 'en');
const JA = /[぀-ヿ一-鿿]/;

test('テキスト：空・長すぎ・相手の言語の不正を拒否し、文字数は合成文字を1文字と数える', () => {
  const ok = { text: 'こんにちは', direction: 'from_ja', partnerLang: 'fr' };
  assert.deepEqual(C.validateTextRequest(ok, tJa), []);
  assert.equal(C.validateTextRequest({ ...ok, text: '   ' }, tJa).length, 1);
  assert.equal(C.validateTextRequest({ ...ok, text: 'あ'.repeat(501) }, tJa).length, 1);
  assert.deepEqual(C.validateTextRequest({ ...ok, text: 'あ'.repeat(500) }, tJa), []);
  assert.equal(C.validateTextRequest({ ...ok, text: 'a'.repeat(101) }, tJa, 100).length, 1, 'サーバーの上限で上書きできる');
  assert.equal(C.validateTextRequest({ ...ok, partnerLang: 'ja' }, tJa).length, 1);
  assert.equal(C.validateTextRequest({ ...ok, partnerLang: 'zh-Hans' }, tJa).length, 0);
  // 文面（ja は置き換え前と同じ）と、en には日本語が出ないこと
  assert.deepEqual(C.validateTextRequest({ ...ok, text: '   ' }, tJa), ['翻訳する文章を入力してください']);
  assert.deepEqual(C.validateTextRequest({ ...ok, text: 'あ'.repeat(501) }, tJa), ['1回に翻訳できるのは500文字までです（今は501文字）。分けて翻訳してください']);
  assert.deepEqual(C.validateTextRequest({ ...ok, text: 'a'.repeat(101) }, tJa, 100), ['1回に翻訳できるのは100文字までです（今は101文字）。分けて翻訳してください']);
  assert.deepEqual(C.validateTextRequest({ ...ok, partnerLang: 'ja' }, tJa), ['相手の言語を選んでください']);
  assert.deepEqual(C.validateTextRequest({ text: '', direction: 'from_ja', partnerLang: 'xx1' }, tJa), ['翻訳する文章を入力してください', '相手の言語を選んでください']);
  for (const m of C.validateTextRequest({ text: 'a'.repeat(501), direction: 'from_ja', partnerLang: 'ja' }, tEn)) assert.ok(!JA.test(m), `en に日本語: ${m}`);
  // 件数の判定（模擬の中継が使う）は文に依存しない
  assert.deepEqual(C.textRequestIssues({ ...ok, text: '   ' }).map((i) => i.key), ['aiTranslation.validate.empty']);
  assert.equal(C.countChars('が'.normalize('NFD')), 1);
  assert.deepEqual(C.languagePair({ direction: 'to_ja', partnerLang: 'ko' }), { source: 'ko', target: 'ja' });
});

test('残量：サーバーの値を表示し、無ければ「確認中」。欠けた項目は前の値を残す', () => {
  assert.equal(C.formatQuota(C.UNKNOWN_QUOTA, tJa), '今月の残り：確認中');
  const q = C.mergeQuota(C.UNKNOWN_QUOTA, { textRemaining: 180, voiceRemainingMs: 750_000, periodEnd: '2026-12-01T00:00:00+09:00' });
  assert.equal(C.formatQuota(q, tJa), '今月の残り：テキスト 180回・音声 12分30秒（12月1日に更新）');
  assert.equal(C.mergeQuota(q, { textRemaining: 179 }).voiceRemainingMs, 750_000);
  assert.equal(C.formatQuota({ ...q, trial: true }, tJa).startsWith('無料体験の残り'), true);
  assert.equal(C.formatQuota({ ...q, trial: true }, tJa), '無料体験の残り：テキスト 180回・音声 12分30秒', '体験中は更新日を付けない');
  assert.equal(C.formatQuota({ ...q, voiceRemainingMs: null }, tJa), '今月の残り：テキスト 180回（12月1日に更新）');
  assert.equal(C.formatQuota({ ...q, textRemaining: null, periodEnd: null }, tJa), '今月の残り：音声 12分30秒');
  assert.equal(C.formatQuota({ ...q, periodEnd: 'not a date' }, tJa), '今月の残り：テキスト 180回・音声 12分30秒', '日付が読めなければ更新日を付けない');
  assert.equal(C.formatDurationMs(59_999, tJa), '59秒');
  assert.equal(C.formatDurationMs(60_000, tJa), '1分00秒');
  assert.equal(C.formatDurationMs(-5, tJa), '0秒');
  assert.ok(!JA.test(C.formatQuota(q, tEn)), 'en に日本語');
  assert.ok(!JA.test(C.formatQuota({ ...q, trial: true }, tEn)), 'en に日本語（体験）');
  assert.ok(!JA.test(C.formatDurationMs(750_000, tEn)), 'en に日本語（時間）');
});

const KNOWN = ['not_entitled', 'quota_exceeded', 'busy', 'budget_stop', 'provider_error', 'pending_link', 'resume_rejected', 'rate_limited', 'input_too_long', 'offline', 'unconfigured', 'consent_required', 'unsupported_language', 'translation_rejected', 'region_unavailable'];

test('相手の言語：画面で選べる10言語だけを受け、完全一致で照合する（中継 src/api/languages.mjs と同じ一覧・2026-12-02）', () => {
  assert.deepEqual([...C.AI_PARTNER_LANGS], ['en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'fr', 'de', 'es', 'it']);
  const base = { text: 'こんにちは', direction: 'from_ja' };
  for (const l of C.AI_PARTNER_LANGS) {
    for (const direction of ['from_ja', 'to_ja']) assert.deepEqual(C.textRequestIssues({ ...base, direction, partnerLang: l }), [], `${direction} ${l}`);
  }
  // 形は正しいが一覧の外（以前は通っていた pt）・大文字小文字の違い・日本語どうしは送る前に止める
  for (const l of ['pt', 'ZH-HANS', 'zh-hans', 'zh', 'ja', 'en-US', '']) {
    assert.deepEqual(C.textRequestIssues({ ...base, partnerLang: l }).map((i) => i.key), ['aiTranslation.validate.partner'], l);
  }
  // 向きと相手の言語から、送る元・先と読み上げの声の言語が決まる（読み上げは訳した先＝結果の言語）
  assert.deepEqual(C.languagePair({ direction: 'from_ja', partnerLang: 'th' }), { source: 'ja', target: 'th' });
  assert.deepEqual(C.languagePair({ direction: 'to_ja', partnerLang: 'vi' }), { source: 'vi', target: 'ja' });
  assert.equal(C.speechVoiceCode({ direction: 'from_ja', partnerLang: 'zh-Hant' }, false), 'zh-Hant');
  assert.equal(C.speechVoiceCode({ direction: 'to_ja', partnerLang: 'zh-Hans' }, false), 'ja');
});

test('エラー：対応していない言語・訳せない文・地域の外は分かる案内で、送り直さない（有料の呼び出しを繰り返さない・2026-12-02・地域は 2026-12-03）', () => {
  for (const code of ['unsupported_language', 'translation_rejected', 'region_unavailable']) {
    assert.equal(C.normalizeErrorCode(code), code);
    assert.equal(C.shouldRetryText(code, 0), false, `${code} は再試行しない`);
    assert.equal(C.keepIdempotencyKey(code), false, `${code} の後は新しいキー`);
    assert.equal(C.isAiErrorResumable(code), false);
    assert.equal(C.describeAiError(code, tJa).recovery, 'use_device_translation');
    assert.notEqual(C.describeAiError(code, tJa).message, C.describeAiError('unknown', tJa).message, `${code} は汎用の文ではない`);
  }
  assert.equal(C.describeAiError('unsupported_language', tJa).message, 'この言語の組み合わせはAI翻訳に対応していません。通常の翻訳（端末内）をお使いください。');
  // 送り直すのは通信の揺れだけ。中継の連打・同時の制限（rate_limited・busy）は自動で送り直さない
  assert.equal(C.shouldRetryText('rate_limited', 0), false);
  assert.equal(C.shouldRetryText('busy', 0), false);
  assert.equal(C.shouldRetryText('budget_stop', 0), false);
  assert.equal(C.shouldRetryText('provider_error', 1), true);
  // 再試行の前の待ち（SF-3）：1秒・2秒。停止・予算・未設定の後は提供の可否を取り直す（N-5）
  assert.deepEqual([C.textRetryDelayMs(0), C.textRetryDelayMs(1)], [1_000, 2_000]);
  assert.deepEqual(KNOWN.filter((c) => C.shouldRecheckService(c)), ['budget_stop', 'unconfigured']);
});

test('模擬の中継：一覧の外の言語は unsupported_language（成功したふりをしない）・既定の枠は100回（候補値）・services を返す', async () => {
  const gw = createMockGateway();
  const r = await gw.translateText({ text: 'olá', direction: 'to_ja', partnerLang: 'pt' }, 'k-unsup-1');
  assert.deepEqual({ ok: r.ok, code: r.ok ? null : r.code }, { ok: false, code: 'unsupported_language' });
  assert.equal(gw.state.textUsed, 0, '断った要求は数えない');
  const q = await gw.getQuota();
  assert.ok(q.ok);
  assert.equal(q.quota.textLimit, 100);
  assert.deepEqual(q.services, { text: true, voice: true, itinerary: true, assistant: true, assistantUnits: 1 });
  const small = createMockGateway({ textLimit: 1 });
  assert.ok((await small.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, 'k-q-1')).ok);
  const over = await small.translateText({ text: 'b', direction: 'from_ja', partnerLang: 'en' }, 'k-q-2');
  assert.equal(over.ok ? null : over.code, 'quota_exceeded', '枠を使い切ったら quota_exceeded');
});

test('エラー：設計書§6-11の種類はすべて案内を持ち、未知の値はunknown。枠切れは通常翻訳へ案内', () => {
  for (const code of ['not_entitled', 'quota_exceeded', 'busy', 'budget_stop', 'provider_error', 'pending_link', 'resume_rejected']) {
    assert.equal(C.normalizeErrorCode(code), code);
    assert.ok(C.describeAiError(code, tJa).message.length > 0);
  }
  assert.equal(C.normalizeErrorCode('entitlement_stale'), 'unknown', '中継と台帳の間だけの種類は端末へ来ない');
  assert.equal(C.normalizeErrorCode(42), 'unknown');
  assert.equal(C.describeAiError('quota_exceeded', tJa).recovery, 'use_device_translation');
  assert.equal(C.describeAiError('not_entitled', tJa).recovery, 'restore_purchase');
  assert.equal(C.describeAiError('not_entitled', tJa).message, 'AI翻訳はPro+の機能です。契約中の場合は購入の復元をお試しください。');
  assert.equal(C.describeAiError('zzz', tJa).message, 'AI翻訳でエラーが起きました。もう一度お試しください。', '知らない値は unknown の案内');
  for (const code of [...KNOWN, 'unknown']) assert.ok(!JA.test(C.describeAiError(code, tEn).message), `en に日本語: ${code}`);
  // 再開できる種類は provider_error と offline だけ（状態遷移が使う判定）
  assert.deepEqual(KNOWN.filter((c) => C.isAiErrorResumable(c)), ['provider_error', 'offline']);
  assert.equal(C.shouldRetryText('offline', 0), true);
  assert.equal(C.shouldRetryText('offline', 2), false);
  assert.equal(C.shouldRetryText('quota_exceeded', 0), false, '枠切れは再試行しない');
});

test('音声：開始→session→quota→warn→stop→closed。残量はサーバーの値だけで更新する', () => {
  let s = C.voiceReducer(C.VOICE_IDLE, { type: 'start' });
  assert.equal(s.phase, 'connecting');
  assert.equal(C.canSendAudio(s), false);
  s = C.voiceReducer(s, { type: 'server', msg: { type: 'session', session_id: 'a', resume_token: 't' } });
  assert.equal(s.phase, 'active');
  assert.equal(C.canSendAudio(s), true);
  s = C.voiceReducer(s, { type: 'server', msg: { type: 'quota', remaining_user_ms: 600_000, session_remaining_ms: 290_000 } });
  assert.equal(s.remainingUserMs, 600_000);
  s = C.voiceReducer(s, { type: 'server', msg: { type: 'warn', remaining_user_ms: 60_000 } });
  assert.equal(s.warningRemainingMs, 60_000);
  assert.equal(tJa('aiTranslation.voice.warn', { remaining: C.formatDurationMs(s.warningRemainingMs, tJa) }), '今月の音声の残りが1分00秒です');
  // 知らせは quota の更新で変わらない（届いた時の値のまま）
  assert.equal(C.voiceReducer(s, { type: 'server', msg: { type: 'quota', remaining_user_ms: 30_000, session_remaining_ms: 10_000 } }).warningRemainingMs, 60_000);
  assert.equal(C.voiceReducer(s, { type: 'start' }).warningRemainingMs, s.warningRemainingMs, '動いている間の start は状態を変えない');
  assert.equal(C.voiceReducer(C.voiceReducer(s, { type: 'reset' }), { type: 'start' }).warningRemainingMs, null, '始め直すと消える');
  s = C.voiceReducer(s, { type: 'stop' });
  assert.equal(s.phase, 'draining');
  assert.equal(C.canSendAudio(s), false, '排出中は送らない');
  s = C.voiceReducer(s, { type: 'server', msg: { type: 'closed', reason: 'stopped' } });
  assert.equal(s.phase, 'closed');
  assert.equal(s.resumeToken, null);
});

test('音声：切断は再開トークンがあれば上限まで再開、無ければエラー。枠切れのエラーは再開しない', () => {
  let s = C.voiceReducer(C.voiceReducer(C.VOICE_IDLE, { type: 'start' }), { type: 'server', msg: { type: 'session', session_id: 'a', resume_token: 't' } });
  for (let i = 0; i < C.MAX_RESUMES; i++) {
    s = C.voiceReducer(s, { type: 'socket_lost' });
    assert.equal(s.phase, 'reconnecting');
    s = C.voiceReducer(s, { type: 'server', msg: { type: 'session', session_id: 'a', resume_token: `t${i}` } });
  }
  s = C.voiceReducer(s, { type: 'socket_lost' });
  assert.equal(s.phase, 'error', '上限を超えたら再開しない');
  const lost = C.voiceReducer(C.voiceReducer(C.voiceReducer(C.VOICE_IDLE, { type: 'start' }), { type: 'server', msg: { type: 'session', session_id: 'a', resume_token: 't' } }), { type: 'socket_lost' });
  assert.equal(C.voiceReducer(lost, { type: 'stop' }).phase, 'closed', '再接続中の終了は排出を待たない');
  const noToken = C.voiceReducer(C.voiceReducer(C.VOICE_IDLE, { type: 'start' }), { type: 'socket_lost' });
  assert.equal(noToken.phase, 'error');
  let q = C.voiceReducer(C.voiceReducer(C.VOICE_IDLE, { type: 'start' }), { type: 'server', msg: { type: 'session', session_id: 'a', resume_token: 't' } });
  q = C.voiceReducer(q, { type: 'server', msg: { type: 'error', code: 'quota_exceeded' } });
  assert.equal(q.resumeToken, null);
  assert.equal(C.voiceReducer(q, { type: 'start' }).phase, 'connecting', 'エラー後は新しく始められる');
});

test('模擬の中継：同じキーの再送は二重に数えず、別の本文に同じキーは拒否。枠切れでquota_exceeded', async () => {
  const g = createMockGateway({ textLimit: 2 });
  const req = { text: 'hello', direction: 'to_ja', partnerLang: 'en' };
  const a = await g.translateText(req, 'k1');
  const again = await g.translateText(req, 'k1');
  assert.equal(a.ok, true);
  assert.match(a.translation, /^［模擬・ja］/, '模擬であることが訳文に出る');
  assert.deepEqual(again, a);
  assert.equal(g.state.textUsed, 1);
  assert.equal((await g.translateText({ ...req, text: 'other' }, 'k1')).ok, false);
  await g.translateText({ ...req, text: 'b' }, 'k2');
  const over = await g.translateText({ ...req, text: 'c' }, 'k3');
  assert.deepEqual([over.ok, over.code, over.quota.textRemaining], [false, 'quota_exceeded', 0]);
});

test('模擬の中継：音声は1秒ごとに残量を送り、停止でdraining→closed。枠が無ければ開始しない', async () => {
  const ticks = [];
  const g = createMockGateway({ voiceLimitMs: 3000, setTimer: (fn) => { ticks.push(fn); return 1; }, clearTimer: () => {} });
  const msgs = [];
  const conn = await g.openVoice({ direction: 'from_ja', partnerLang: 'en' }, { onMessage: (m) => msgs.push(m), onSocketLost: () => {} });
  ticks[0]();
  ticks[0]();
  assert.deepEqual(msgs.map((m) => m.type), ['session', 'quota', 'quota']);
  ticks[0]();
  assert.deepEqual(msgs.slice(-2).map((m) => m.type), ['draining', 'closed']);
  assert.equal(msgs.at(-1).reason, 'quota_exceeded');
  conn.stop();
  assert.deepEqual(await g.openVoice({ direction: 'from_ja', partnerLang: 'en' }, { onMessage: () => {}, onSocketLost: () => {} }), { error: 'quota_exceeded' });
});

test('冪等キー：届いたか分からない時（offline）だけ同じキーを使い、答えが返った後は新しいキー（2026-11-25 検収 B2）', () => {
  assert.equal(C.keepIdempotencyKey('offline'), true);
  assert.equal(C.keepIdempotencyKey('busy'), true, '中継でまだ処理中の同じキーは使い続ける（2回目を予約しない）');
  for (const outcome of ['success', 'provider_error', 'unknown', 'quota_exceeded', 'budget_stop', 'not_entitled']) {
    assert.equal(C.keepIdempotencyKey(outcome), false, outcome);
  }
  // provider_error は再試行するが新しいキーで送る（中継は同じキーの再送に 409 を返す）
  assert.equal(C.shouldRetryText('provider_error', 0), true);
});

test('code → ja の案内・回復の手段・再開できるかを全 code で固定（Fable 5.2 の監査 S2：辞書キーへの間接参照の取り違えを止める）', () => {
  const expected = {
  "not_entitled": {
    "message": "AI翻訳はPro+の機能です。契約中の場合は購入の復元をお試しください。",
    "recovery": "restore_purchase",
    "resumable": false
  },
  "quota_exceeded": {
    "message": "今月のAI翻訳の利用枠を使い切りました。通常の翻訳（端末内・無料）は引き続き使えます。",
    "recovery": "use_device_translation",
    "resumable": false
  },
  "busy": {
    "message": "混み合っています。少し待ってからもう一度お試しください。",
    "recovery": "retry_later",
    "resumable": false
  },
  "budget_stop": {
    "message": "AI翻訳を一時停止しています。通常の翻訳（端末内）をお使いください。",
    "recovery": "use_device_translation",
    "resumable": false
  },
  "provider_error": {
    "message": "翻訳サービスで問題が起きました。もう一度お試しください。",
    "recovery": "retry",
    "resumable": true
  },
  "pending_link": {
    "message": "契約の確認に少し時間がかかっています。しばらくしてからお試しください（体験の範囲で使えます）。",
    "recovery": "retry_later",
    "resumable": false
  },
  "resume_rejected": {
    "message": "接続を続けられませんでした。新しく始めてください。",
    "recovery": "reconnect",
    "resumable": false
  },
  "rate_limited": {
    "message": "短い間に続けて使われています。少し待ってからお試しください。",
    "recovery": "retry_later",
    "resumable": false
  },
  "input_too_long": {
    "message": "文章が長すぎます。分けて翻訳してください。",
    "recovery": "shorten",
    "resumable": false
  },
  "offline": {
    "message": "インターネットに接続できません。AI翻訳は通信が必要です。通常の翻訳（端末内）は使えます。",
    "recovery": "use_device_translation",
    "resumable": true
  },
  "unconfigured": {
    "message": "AI翻訳は提供開始の準備中です。通常の翻訳（端末内・無料）をお使いください。",
    "recovery": "use_device_translation",
    "resumable": false
  },
  "unsupported_language": {
    "message": "この言語の組み合わせはAI翻訳に対応していません。通常の翻訳（端末内）をお使いください。",
    "recovery": "use_device_translation",
    "resumable": false
  },
  "translation_rejected": {
    "message": "この文章はAI翻訳で訳せませんでした。言い換えるか短くして試すか、通常の翻訳（端末内）をお使いください。",
    "recovery": "use_device_translation",
    "resumable": false
  },
  "region_unavailable": {
    "message": "今いる国・地域では、AI翻訳を使えません（AIの提供元が対応していない地域のため）。通常の翻訳（端末内・無料）はそのまま使えます。利用回数は減っていません。",
    "recovery": "use_device_translation",
    "resumable": false
  },
  "consent_required": {
    "message": "AI翻訳を使う前に、送信する内容の確認が必要です。",
    "recovery": "consent",
    "resumable": false
  },
  "unknown": {
    "message": "AI翻訳でエラーが起きました。もう一度お試しください。",
    "recovery": "retry",
    "resumable": false
  },
  "no_such_code": {
    "message": "AI翻訳でエラーが起きました。もう一度お試しください。",
    "recovery": "retry",
    "resumable": false
  }
};
  for (const [code, want] of Object.entries(expected)) {
    const d = C.describeAiError(code, tJa);
    assert.deepEqual({ message: d.message, recovery: d.recovery, resumable: d.resumable }, want, code);
    assert.equal(C.isAiErrorResumable(code), want.resumable, code);
  }
  // 未知の code は再開しない（resumeToken を残さない）
  assert.equal(C.isAiErrorResumable('unknown'), false);
  assert.equal(C.isAiErrorResumable('no_such_code'), false);
  // マイクの拒否の文はアプリ名を補間する（直書きに戻すと崩れる）
  assert.equal(C.describeVoiceIssue('mic_denied', tJa).message, "マイクの使用が許可されていません。設定アプリで旅レートカメラのマイクを許可してから、もう一度お試しください。");
});

test('読み上げ：模擬の結果は印を除いた本文を入力の言語の声で、本物の訳文は訳した先の言語の声で（2026-12-02 実機）', async () => {
  const gw = createMockGateway();
  const fromJa = { text: 'こんにちは', direction: 'from_ja', partnerLang: 'en' };
  const r = await gw.translateText(fromJa, 'k-speech-1');
  assert.ok(r.ok);
  // 模擬：日本語の入力を英語の声で読まない・印（［模擬・en］・（5文字））を読まない
  assert.deepEqual(C.speechForResult(r.translation, fromJa, true), { text: 'こんにちは', language: 'ja-JP' });
  const toJa = { text: 'Good morning', direction: 'to_ja', partnerLang: 'fr' };
  const r2 = await gw.translateText(toJa, 'k-speech-2');
  assert.ok(r2.ok);
  assert.deepEqual(C.speechForResult(r2.translation, toJa, true), { text: 'Good morning', language: 'fr' });
  // 本物：訳文そのものを訳した先の言語の声で（今までどおり）
  assert.deepEqual(C.speechForResult('Hello', fromJa, false), { text: 'Hello', language: 'en' });
  assert.deepEqual(C.speechForResult('こんにちは（挨拶）', toJa, false), { text: 'こんにちは（挨拶）', language: 'ja-JP' });
});
