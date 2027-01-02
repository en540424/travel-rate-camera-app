/**
 * PX-04 案B（A6）：会話の画面に出す物（`ai-conversation-screen-core.ts`）・見本の認識・画面の配線。
 *
 * 実行: node --test src/lib/ai/ai-conversation-screen.test.mjs
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);

const require = createRequire(import.meta.url);
const ts = require('typescript');
const S = await import('./ai-conversation-screen-core.ts');
const C = await import('./ai-conversation-core.ts');
const D = await import('./ai-conversation-dev-recognition.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const t = createTranslator(DICTIONARIES, 'ja');
const QUOTA = { textRemaining: 90, textLimit: 100, voiceRemainingMs: 600_000, voiceLimitMs: 900_000, periodEnd: '2027-01-15T00:00:00.000Z', trial: false };
const OK = { self: null, partner: null };
const make = (patch = {}) => ({ ...C.CONVERSATION_IDLE, languages: { self: 'ja', partner: 'en' }, ...patch });
const view = (state, patch = {}) => S.buildConversationView({
  state, availability: OK, self: 'ja', partner: 'en', ready: true, usable: true, offered: true, blocked: false, consent: true, quota: QUOTA, devSample: false, ...patch,
}, t);
const active = (patch = {}) => make({ link: 'active', ...patch });
const ended = (end, patch = {}) => make({ link: 'ended', end: { reason: 'stopped', code: null, issue: null, limit: null, ...end }, ...patch });
const entry = (patch) => ({ id: 'u-1', side: 'self', source: 'ja', target: 'en', text: 'こんにちは', translation: null, status: 'done', error: null, speech: 'spoken', ...patch });
const src = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** 型の宣言から、文字列の合併の値を読む（型は実行時に無いので、ソースの構文木から） */
function unionOf(path, name) {
  const file = ts.createSourceFile(path, src(path), ts.ScriptTarget.Latest, true);
  const values = [];
  const read = (node) => {
    if (ts.isUnionTypeNode(node)) return node.types.forEach(read);
    if (ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal)) return values.push(node.literal.text);
    if (ts.isTypeReferenceNode(node)) return values.push(...unionOf(path, node.typeName.getText(file)));
    throw new Error(`読めない型: ${node.getText(file)}`);
  };
  const decl = file.statements.find((n) => ts.isTypeAliasDeclaration(n) && n.name.text === name);
  assert.ok(decl, name);
  read(decl.type);
  return values;
}

test('S-1 理由・知らせ・断り・開始の失敗の全部の値に、13言語の文がある', () => {
  const core = 'lib/ai/ai-conversation-core.ts';
  const tables = [
    [S.END_REASON_KEYS, unionOf(core, 'ConversationEndReason'), 13],
    [S.ISSUE_KEYS, unionOf(core, 'ConversationIssue'), 13],
    [S.NOTICE_KEYS, unionOf(core, 'ConversationNotice'), 8],
    [S.REFUSAL_KEYS, unionOf(core, 'ConversationListenRefusal'), 5],
    [S.START_FAILURE_KEYS, unionOf('lib/ai/ai-voice-recognition-core.ts', 'StrictStartFailure'), 7],
  ];
  for (const [table, values, n] of tables) {
    assert.equal(values.length, n, values.join());
    assert.deepEqual(Object.keys(table).sort(), [...values].sort());
    for (const key of Object.values(table)) for (const lang of Object.keys(DICTIONARIES)) assert.ok(DICTIONARIES[lang][key], `${lang} ${key}`);
  }
  for (const reason of unionOf(core, 'ConversationEndReason')) {
    const v = view(ended({ reason }));
    assert.ok(v.error, reason);
    // 自分で終えた時だけ、失敗の色にしない
    assert.equal(v.endedByUser, reason === 'stopped' || reason === 'left', reason);
  }
  assert.match(src('components/proplus/conversation-panel.tsx'), /style=\{view\.endedByUser \? pp\.muted : pp\.error\}/);
});

test('S-2 段ごとのボタンと状態の文', () => {
  const idle = view(make());
  assert.deepEqual([idle.start, idle.end, idle.talk, idle.status], [{ label: '音声で通訳を始める', disabled: false }, null, [], null]);
  assert.ok(idle.intro && idle.usage.some((l) => l.includes('10分')) && !idle.usage.some((l) => l.includes('90回')));
  for (const [link, word] of [['preparing', '準備中'], ['connecting', '接続中']]) {
    const v = view(make({ link }));
    assert.ok(v.status.includes(word), v.status);
    assert.deepEqual([v.start, v.end, v.talk], [null, { label: '終了', disabled: false }, []], link);
  }
  const a = view(active({ sessionRemainingMs: 245_000 }));
  assert.ok(a.status.includes('この回の残り 4分05秒'), a.status);
  assert.deepEqual(a.talk.map((b) => [b.side, b.disabled]), [['self', false], ['partner', false]]);
  assert.deepEqual([a.doneTalking, a.stopSpeech, a.end.disabled], [null, null, false]);
  const mic = { kind: 'mic', mic: 1, side: 'self', phase: 'listening', deadline: 0, silenceAt: null, maxAt: 0, final: 'こんにちは', interim: '世界', failed: false };
  const listening = view(active({ turn: mic }));
  assert.ok(listening.doneTalking && listening.activity && listening.heard.includes('世界'));
  assert.equal(view(active({ turn: { ...mic, phase: 'stopping' } })).doneTalking, null);
  assert.ok(view(active({ turn: { kind: 'translating', utteranceId: 'u', deadline: 0 } })).activity);
  const speaking = view(active({ turn: { kind: 'speaking', token: 1, utteranceId: 'u', deadline: 0 } }));
  assert.ok(speaking.stopSpeech && speaking.activity);
  const re = view(make({ link: 'reconnecting' }));
  assert.ok(re.status.includes('再接続中'));
  assert.deepEqual(re.talk.map((b) => b.disabled), [true, true]);
  const draining = view(make({ link: 'draining' }));
  assert.deepEqual([draining.end.disabled, draining.talk], [true, []]);
  const closing = view(make({ link: 'draining', closing: { reason: 'limit', code: null, issue: null, limit: 'session' }, turn: { kind: 'speaking', token: 1, utteranceId: 'u', deadline: 0 } }));
  assert.deepEqual([closing.end.disabled, Boolean(closing.stopSpeech)], [false, true]);
});

test('UX-03 読み上げ：マイクと声の間は黙る印・読み上げる失敗の知らせ', () => {
  const mic = { kind: 'mic', mic: 1, side: 'self', phase: 'listening', final: '', interim: '' };
  const speaking = { kind: 'speaking', token: 1, utteranceId: 'u', deadline: 0 };
  assert.equal(view(active({ turn: mic })).voiceBusy, true);
  assert.equal(view(active({ turn: speaking })).voiceBusy, true);
  assert.equal(view(active()).voiceBusy, false);
  assert.ok(view(active({ notice: 'mic_failed' })).failureSpoken);
  assert.equal(view(active({ notice: 'input_trimmed' })).failureSpoken, null);
  // 画面に出していない知らせは読まない（終わった後の「もう一度押して」）・終わった理由がある時は理由だけ
  assert.equal(view(ended({ reason: 'limit' }, { notice: 'mic_failed' })).failureSpoken, null);
  const none = view(ended({ reason: 'limit' }), { availability: { self: 'permission_denied', partner: 'permission_denied' } });
  assert.ok(none.error);
  assert.equal(none.failureSpoken, null);
  assert.ok(view(make(), { availability: { self: 'permission_denied', partner: 'permission_denied' } }).failureSpoken);
});

test('S-3 片側が使えない：その側だけ止める。両側なら始められず、理由と端末内の翻訳への案内を出す', () => {
  const one = { self: null, partner: 'on_device_unsupported' };
  const idle = view(make(), { availability: one });
  assert.equal(idle.start.disabled, false);
  assert.ok(idle.languages.some((l) => l.includes('英語') && l.includes('できません')), idle.languages.join());
  assert.ok(idle.languages.some((l) => l.includes('日本語') && l.includes('使えます')));
  assert.equal(idle.recovery.kind, 'translation');
  const talking = view(active({ unavailable: one }));
  assert.deepEqual(talking.talk.map((b) => [b.side, b.disabled]), [['self', false], ['partner', true]]);
  const unverified = view(make(), { availability: { self: 'on_device_unverified', partner: 'native_unavailable' } });
  assert.equal(unverified.start.disabled, true);
  assert.ok(unverified.languages.every((l) => l.includes('確かめられませんでした')), unverified.languages.join());
  assert.ok(unverified.notes.includes(t('aiTranslate.conv.issue.noLanguage')));
  assert.equal(unverified.recovery.kind, 'translation');
  const checking = view(make(), { availability: null });
  assert.deepEqual([checking.start.disabled, checking.languages], [true, [t('aiTranslate.conv.language.checking')]]);
});

test('S-4 会話の行：新しい物が上。lost は話した文ごと「届いたか分からない」。失敗・声が無い・読み上げの失敗', () => {
  const v = view(active({ entries: [
    entry({ id: 'a', status: 'lost', speech: 'skipped' }),
    entry({ id: 'b', status: 'failed', error: 'offline' }),
    entry({ id: 'c', translation: 'hello', speech: 'no_voice' }),
    entry({ id: 'd', translation: 'hello', speech: 'failed' }),
    entry({ id: 'e', status: 'translating' }),
  ] }));
  assert.deepEqual(v.rows.map((r) => r.id), ['e', 'd', 'c', 'b', 'a']);
  const [e, d, c, b, a] = v.rows;
  assert.equal(a.status, '届いたか分からないため、訳を表示できません。');
  assert.equal(a.text, 'こんにちは');
  assert.notEqual(a.status, b.status);
  assert.equal(b.status, t('aiTranslation.error.offline'));
  assert.equal(c.speech, 'この言語の声が端末にありません');
  assert.equal(d.speech, t('translation.tts.failed'));
  assert.deepEqual([c.pair, c.translation, e.status], ['日本語 → 英語', 'hello', t('aiTranslate.text.translating')]);
});

test('S-5 接続中は今月の残りを出さない（中継の残りは予約を引いた値）', () => {
  for (const link of ['preparing', 'connecting', 'active', 'reconnecting', 'draining']) {
    const line = S.conversationQuotaLine(QUOTA, link, t);
    assert.ok(line.includes('90回') && !line.includes('10分'), `${link} ${line}`);
    const v = view(make({ link, remainingMs: 0, warnRemainingMs: 60_000 }));
    assert.ok(!JSON.stringify(v).includes('今月の残り'), link);
    assert.ok(!v.notes.some((n) => n.includes('1分00秒')), link);
    assert.deepEqual(v.usage, []);
  }
  assert.ok(S.conversationQuotaLine(QUOTA, 'ended', t).includes('10分'));
  assert.ok(S.conversationQuotaLine(QUOTA, 'idle', t).includes('10分'));
  assert.equal(S.conversationQuotaLine({ ...QUOTA, textRemaining: null }, 'active', t), null);
  const warned = view(active({ warnRemainingMs: 60_000, sessionEndingSoon: true, provisional: true }));
  for (const key of ['aiTranslate.conv.monthLow', 'aiTranslate.conv.sessionSoon', 'aiTranslate.voice.provisional']) assert.ok(warned.notes.includes(t(key)), key);
});

test('S-6 上限の文は「使い切った」と書かない（原価の上限でも同じ）。更新日を出し、購入の画面へ移さない', () => {
  const day = new Date(QUOTA.periodEnd);
  for (const end of [{ reason: 'limit', limit: 'month' }, { reason: 'error', code: 'quota_exceeded' }]) {
    const v = view(ended(end));
    assert.ok(v.error.includes('上限に達しました') && !v.error.includes('使い切'), v.error);
    assert.ok(v.error.includes(`${day.getMonth() + 1}月${day.getDate()}日`), v.error);
    assert.equal(v.recovery.kind, 'translation');
  }
  const failedRow = view(active({ entries: [entry({ status: 'failed', error: 'quota_exceeded' })] })).rows[0];
  assert.ok(failedRow.status.includes('上限') && !failedRow.status.includes('使い切'));
  assert.equal(view(ended({ reason: 'limit', limit: 'session' })).error, t('aiTranslation.closed.sessionLimit'));
  assert.equal(view(ended({ reason: 'limit', limit: 'other' })).error, t('aiTranslation.closed.limit'));
  assert.ok(view(ended({ reason: 'error', issue: 'busy_wait', code: 'busy' })).error.includes('1分ほど'));
  const lost = entry({ id: 'u-1-1', status: 'lost' });
  assert.equal(view(ended({ reason: 'resume_lost', code: 'offline' }, { idPrefix: 'u-1', entries: [lost] })).error, t('aiTranslate.conv.end.resumeLost'));
  assert.equal(view(ended({ reason: 'error', code: 'region_unavailable' })).error, t('aiTranslation.error.regionUnavailable'));
  assert.equal(view(ended({ reason: 'error', code: 'not_entitled' })).recovery.kind, 'restore');
  assert.equal(view(ended({ reason: 'error', code: 'provider_error' })).recovery.kind, 'retry');
  assert.equal(view(ended({ reason: 'unavailable', issue: 'mic_denied' })).recovery.kind, 'settings');
  assert.equal(view(ended({ reason: 'unavailable', issue: 'mic_denied' })).error, 'マイクと音声認識の使用が許可されていません。設定から許可してください。');
  const off = view(ended({ reason: 'unavailable', issue: 'speech_unavailable' }));
  // 「設定を開く」はこの app の設定で、音声入力の切り替えは無い：端末の翻訳の側を出す
  assert.equal(off.recovery.kind, 'translation');
  assert.ok(off.error.includes('音声入力') && off.error.includes('通信'), off.error);
  assert.ok(!off.error.includes('許可'), off.error);
});

test('S-7 始められない：公開フラグが偽・Pro+ が無い・中継が未設定・使えない組・同意の前', () => {
  const off = view(make(), { ready: false });
  assert.deepEqual([off.start.disabled, off.notes, off.languages, off.intro, off.talk], [true, [t('aiTranslate.voice.notReady')], [], null, []]);
  for (const patch of [{ usable: false }, { offered: false }, { blocked: true }, { consent: false }, { consent: null }]) {
    assert.equal(view(make(), patch).start.disabled, true, JSON.stringify(patch));
  }
  assert.deepEqual(view(make(), { blocked: true }).languages, []);
  assert.ok(view(make(), { devSample: true }).notes.includes(t('aiTranslate.conv.devSample')));
});

test('S-8 断った理由は、当てはまる間だけ出す。知らせは出す', () => {
  const translating = { kind: 'translating', utteranceId: 'u', deadline: 0 };
  const has = (state, key) => view(state).notes.includes(t(key));
  assert.ok(has(active({ listenRefused: 'translating', turn: translating }), 'aiTranslate.conv.refused.translating'));
  assert.ok(!has(active({ listenRefused: 'translating' }), 'aiTranslate.conv.refused.translating'));
  assert.ok(!has(active({ listenRefused: 'not_active' }), 'aiTranslate.conv.refused.notActive'));
  assert.ok(has(active({ notice: 'input_trimmed' }), 'aiTranslate.conv.notice.inputTrimmed'));
  assert.ok(has(ended({}, { notice: 'not_sent' }), 'aiTranslate.conv.notice.notSent'));
});

test('S-9 表示言語が変わった・使えない組：準備中を含めて、動いている会話を終える（終了中・終わった後は何もしない）', () => {
  for (const link of ['preparing', 'connecting', 'active', 'reconnecting']) {
    assert.equal(S.isConversationLive(link), true);
    const ask = (patch) => S.shouldEndConversationOnLanguageChange({ link, startedSelf: 'ja', self: 'ja', blocked: false, ...patch });
    assert.deepEqual([ask({}), ask({ self: 'en' }), ask({ blocked: true })], [false, true, true], link);
  }
  for (const link of ['idle', 'ended', 'draining']) assert.equal(S.shouldEndConversationOnLanguageChange({ link, startedSelf: 'ja', self: 'en', blocked: true }), false, link);
  assert.equal(S.isConversationLive('draining'), true, 'チップと読み上げは終了中も止めておく');
});

test('D-1 見本の認識は、開発の Build の模擬の中継だけ', () => {
  const real = {};
  const sample = {};
  for (const [dev, gatewayKind, want] of [[true, 'mock', true], [false, 'mock', false], [true, 'http', false], [false, 'http', false], [true, 'unconfigured', false], [undefined, 'mock', false]]) {
    const out = D.selectConversationRecognition({ dev, gatewayKind }, real, () => sample);
    assert.equal(out.sample, want, `${dev} ${gatewayKind}`);
    assert.equal(out.parts, want ? sample : real);
  }
  const hook = src('hooks/use-conversation-session.ts');
  assert.match(hook, /selectConversationRecognition\(\{ dev: __DEV__ \|\| STANDALONE_DEV, gatewayKind: gateway\.kind \}, DEVICE_RECOGNITION, createSampleRecognition\)/);
  assert.equal(hook.split('createSampleRecognition').length, 3, 'import と、選ぶ関数への受け渡しだけ');
  const imports = [...src('lib/ai/ai-conversation-dev-recognition.ts').matchAll(/^import (type )?.* from '(.+)';$/gm)].filter((m) => !m[1]).map((m) => m[2]);
  assert.deepEqual(imports, ['./ai-voice-recognition-core'], '端末の部品・通信を読み込まない');
});

test('D-2 見本の認識：少しずつ返す。止めると確定と終わり、破棄すると何も返さない', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const parts = D.createSampleRecognition();
  const log = [];
  const callbacks = { onInterim: (x) => log.push(['interim', x]), onFinal: (x) => log.push(['final', x]), onEnd: () => log.push(['end']), onError: () => log.push(['error']) };
  assert.equal((await parts.checkRecognition('zh-Hant')).ok, true);
  assert.equal((await parts.checkRecognition('xx')).ok, false);
  assert.equal(await parts.requestMicPermission(), 'granted');
  assert.equal((await parts.recognition.start('en', callbacks)).ok, true);
  ctx.mock.timers.tick(D.SAMPLE_STEP_MS * 2);
  assert.deepEqual(log.map((l) => l[0]), ['interim', 'interim']);
  await parts.recognition.stop();
  assert.deepEqual(log.slice(2), [['final', log[1][1]], ['end']]);
  log.length = 0;
  await parts.recognition.start('en', callbacks);
  await parts.recognition.abort();
  ctx.mock.timers.tick(D.SAMPLE_STEP_MS * 20);
  await parts.recognition.stop();
  assert.deepEqual(log, []);
});

test('W-1 画面の配線：開始は画面の選択の組・始めた言語の記録・読み上げの停止・終わった後の残りの取り直し', () => {
  const screen = src('app/proplus/ai-translate.tsx');
  assert.match(screen, /if \(aiBlocked\) return;\s*if \(!consent\) \{ setError\('consent_required'\); return; \}\s*stopSpeech\(\);[\s\S]{0,160}?startedSelfRef\.current = self;\s*(\/\/.*\n\s*)?conversation\.start\(self, uiPartner\);/);
  assert.match(screen, /useConversationSession\(\{ gateway, onQuota: onVoiceQuota, self, partner: uiPartner \}\)/);
  assert.match(screen, /if \(link === 'ended'\) refreshQuota\(\);/);
  assert.match(screen, /const voiceActive = isConversationLive\(link\);/);
  // 会話の間に文章を翻訳しても、会話の訳の読み上げを止めない
  assert.match(screen, /if \(!voiceActive\) stopSpeech\(\);\s*setBusy\(true\);/);
  assert.match(screen, /conversationQuotaLine\(shownQuota, link, t\)/);
  assert.doesNotMatch(screen, /formatQuota/);
});

test('W-2 PCM の音声の道・Apple のサーバーの認識の道を、どの画面も部品も使わない', () => {
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(new URL(`../../${dir}/`, import.meta.url), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${dir}/${e.name}`);
      else if (/\.tsx?$/.test(e.name)) files.push(`${dir}/${e.name}`);
    }
  };
  walk('app');
  walk('components');
  assert.ok(files.length > 20);
  // 注釈は見ない
  const code = (file) => src(file).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  for (const file of files) assert.doesNotMatch(code(file), /use-voice-session|useVoiceSession|voice-audio|openVoice/, file);
  for (const file of ['lib/ai/ai-conversation-screen-core.ts', 'lib/ai/ai-conversation-dev-recognition.ts', 'hooks/use-conversation-session.ts', 'components/proplus/conversation-panel.tsx']) {
    assert.doesNotMatch(code(file), /use-voice-session|voice-audio|openVoice|speech-recognition-service|requiresOnDeviceRecognition: false/, file);
  }
});

// ── 独立検品の直し ──

test('V-1 知らせ・終わりの理由の文は取り違えない', () => {
  const same = (state, key) => assert.ok(view(state).notes.includes(t(key)), key);
  same(active({ notice: 'sent_before_switch' }), 'aiTranslate.conv.notice.sentBeforeSwitch');
  same(active({ notice: 'language_unverified' }), 'aiTranslate.conv.notice.languageUnverified');
  assert.equal(view(ended({ reason: 'superseded' })).error, t('aiTranslation.closed.superseded'));
  assert.equal(view(ended({ reason: 'error', issue: 'cannot_connect' })).error, t('aiTranslate.conv.issue.cannotConnect'));
  assert.equal(view(ended({ reason: 'timeout' })).error, t('aiTranslation.closed.default'));
  for (const [issue, key] of [['permission_timeout', 'permissionTimeout'], ['last_reply_missing', 'lastReplyMissing'], ['languages_lost', 'languagesLost']]) {
    assert.equal(view(ended({ reason: 'timeout', issue })).error, t(`aiTranslate.conv.issue.${key}`));
  }
  for (const reason of ['kill_switch', 'budget']) assert.equal(view(ended({ reason })).recovery.kind, 'translation', reason);
});

test('V-2 ボタン：終わった理由の案内を片側の案内で上書きしない。「もう一度」は始められる時だけ。聞いている側は押せない', () => {
  const oneSide = { self: 'on_device_unsupported', partner: null };
  assert.equal(view(ended({ reason: 'error', code: 'not_entitled' }), { availability: oneSide }).recovery.kind, 'restore');
  const retry = ended({ reason: 'error', code: 'provider_error' });
  assert.equal(view(retry).recovery.kind, 'retry');
  for (const patch of [{ consent: false }, { usable: false }, { blocked: true }, { availability: null }]) assert.notEqual(view(retry, patch).recovery?.kind, 'retry', JSON.stringify(patch));
  for (const phase of ['starting', 'listening', 'stopping']) {
    const v = view(active({ turn: { kind: 'mic', mic: 1, side: 'partner', phase, final: '', interim: '' } }));
    assert.deepEqual(v.talk.map((b) => b.disabled), [false, true], phase);
  }
});

test('V-3 表示：使う枠の説明・この回の残り・言語の可否・断りは、当てはまる段だけ', () => {
  assert.ok(view(make()).usage.includes(t('aiTranslate.conv.usage')));
  for (const link of ['preparing', 'connecting']) assert.ok(!view(make({ link, sessionRemainingMs: 60_000 })).status.includes('残り'), link);
  assert.ok(view(active({ sessionRemainingMs: 60_000 })).status.includes('残り'));
  const lost = view(active({ unavailable: { self: null, partner: 'on_device_unsupported' } }));
  assert.equal(lost.languages.length, 1, '会話中は使えない側だけを出す');
  assert.ok(lost.languages[0].includes('英語'), lost.languages[0]);
  const refused = t('aiTranslate.conv.refused.finishingPrevious');
  assert.ok(view(active({ listenRefused: 'finishing_previous', turn: { kind: 'translating' } })).notes.includes(refused));
  assert.ok(!view(active({ listenRefused: 'finishing_previous' })).notes.includes(refused));
});

test('V-4 もう一度押す知らせは、話すボタンが押せる段だけ。送った事の知らせは終わった後も出す', () => {
  for (const notice of ['no_speech', 'mic_failed', 'interrupted', 'sent_before_switch']) {
    const text = t(S.NOTICE_KEYS[notice]);
    assert.ok(view(active({ notice })).notes.includes(text), notice);
    for (const state of [ended({}, { notice }), make({ link: 'reconnecting', notice }), make({ link: 'draining', notice })]) assert.ok(!view(state).notes.includes(text), `${notice} ${state.link}`);
  }
  assert.ok(view(ended({}, { notice: 'not_sent' })).notes.includes(t('aiTranslate.conv.notice.notSent')));
});

test('V-5 体験の人の上限は無料体験の言い方。resume_lost は届いたか分からない発話がある時だけそう言う', () => {
  const trial = { quota: { ...QUOTA, trial: true } };
  for (const end of [{ reason: 'limit', limit: 'month' }, { reason: 'error', code: 'quota_exceeded' }]) assert.equal(view(ended(end), trial).error, t('aiTranslate.conv.limit.trial'));
  assert.equal(view(active({ entries: [entry({ status: 'failed', error: 'quota_exceeded' })] }), trial).rows[0].status, t('aiTranslate.conv.limit.trial'));
  const gone = (entries) => view(ended({ reason: 'resume_lost', code: 'offline' }, { idPrefix: 'u-2', entries })).error;
  for (const entries of [[], [entry({ id: 'u-2-1' })], [entry({ id: 'u-1-1', status: 'lost' })], [entry({ id: 'u-2-1', status: 'lost' }), entry({ id: 'u-2-2' })]]) {
    assert.equal(gone(entries), t('aiTranslation.error.resumeRejected'), JSON.stringify(entries.map((e) => [e.id, e.status])));
  }
  assert.equal(gone([entry({ id: 'u-2-1', status: 'lost' })]), t('aiTranslate.conv.end.resumeLost'));
});

test('V-6 終わった後も同じ組の間は使えない側を重ねる。確かめ直した後と、別の組には重ねない', () => {
  const state = ended({}, { unavailable: { self: null, partner: 'on_device_unsupported' } });
  const pair = { self: 'ja', partner: 'en' };
  assert.deepEqual(S.availabilityAfterEnd(OK, state, pair, false), { self: null, partner: 'on_device_unsupported' });
  assert.deepEqual(S.availabilityAfterEnd(OK, state, pair, true), OK);
  assert.deepEqual(S.availabilityAfterEnd(OK, state, { self: 'ja', partner: 'ko' }, false), OK);
  const both = ended({ reason: 'unavailable', issue: 'languages_lost' }, { unavailable: { self: 'on_device_unsupported', partner: 'on_device_unsupported' } });
  const v = view(both, { availability: S.availabilityAfterEnd(OK, both, pair, false) });
  assert.equal(v.start.disabled, true);
  assert.ok(!v.notes.includes(t('aiTranslate.conv.issue.noLanguage')), '「始められません」は出さない');
});

test('G-3 確かめ直しで使えると分かった側の「文字にできません」は出さない', () => {
  for (const notice of ['language_unavailable', 'language_unverified']) {
    const state = ended({}, { notice, unavailable: { self: null, partner: 'on_device_unsupported' } });
    const text = t(S.NOTICE_KEYS[notice]);
    assert.ok(!view(state).notes.includes(text), notice);
    for (const availability of [{ self: null, partner: 'on_device_unsupported' }, null]) assert.ok(view(state, { availability }).notes.includes(text), notice);
    assert.ok(view(active({ notice, unavailable: state.unavailable })).notes.includes(text), '会話中は出す');
  }
});

test('G-4 体験の人には「今月の」残り少ないの文を出さない', () => {
  const text = t('aiTranslate.conv.monthLow');
  assert.ok(view(active({ warnRemainingMs: 50_000 })).notes.includes(text));
  assert.ok(!view(active({ warnRemainingMs: 50_000 }), { quota: { ...QUOTA, trial: true } }).notes.includes(text));
});

test('中継が古い同意の版を断った時は、同意の確認ではなくアプリの更新を案内する（端末の未同意は今までどおり）', () => {
  const update = t('apple.newerVersion');
  const consentText = t('aiTranslation.error.consentRequired');
  const serverError = (link) => {
    let state = make({ link, conn: 1, socket: true });
    state = C.stepConversation(state, { type: 'server', conn: 1, now: 1, message: { type: 'error', code: 'consent_required' } }).state;
    return state;
  };
  for (const link of ['connecting', 'active', 'reconnecting']) {
    const state = serverError(link);
    assert.deepEqual([state.link, state.end.code, state.end.issue], ['ended', 'consent_required', 'update_required'], link);
    const v = view(state);
    assert.deepEqual([v.error, v.recovery?.kind], [update, 'translation'], link);
  }
  // 端末の中の検査（未同意）の終わりは、同意の文のまま
  assert.equal(view(ended({ reason: 'error', code: 'consent_required' }), { consent: false }).error, consentText);
  // 発話ごとの断りは中継からだけ来る
  const rows = view(active({ entries: [entry({ status: 'failed', error: 'consent_required', speech: 'skipped' })] })).rows;
  assert.equal(rows[0].status, update);
});

test('テキストの翻訳：中継の consent_required はアプリの更新の文にし、端末の未同意の印とは分ける', () => {
  const screen = src('app/proplus/ai-translate.tsx');
  assert.match(screen, /setError\(r\.code\);\n[\s\S]{0,200}?if \(r\.code === 'consent_required'\) setError\('update_required'\);/);
  assert.match(screen, /error === 'update_required' \? \{ message: t\('apple\.newerVersion'\), recovery: 'use_device_translation' as const \}/);
  assert.equal(screen.split("setError('consent_required')").length - 1, 2, '端末の検査の 2 か所は今までどおり');
});

test('S-10 端末の中で文字にできない言語がある時は、音声入力の設定の案内を 1 回だけ足す（始める前・片側・両側・会話中・終わった後。質問票 77）', () => {
  const HINT = t('aiTranslate.conv.language.dictationHint');
  // 切かどうかは分からないので、言い切らない
  assert.match(HINT, /が切の時は、入れると使える事があります。$/);
  const count = (v) => v.notes.filter((n) => n === HINT).length;
  const one = { self: null, partner: 'on_device_unsupported' };
  const two = { self: 'on_device_unsupported', partner: 'on_device_unsupported' };
  for (const availability of [one, two]) {
    const v = view(make(), { availability });
    assert.equal(count(v), 1);
  }
  // 両側とも使えない時は、言語の行の読み上げに続けて読む
  assert.ok(view(make(), { availability: two }).failureSpoken.includes(HINT));
  const lost = view(active({ unavailable: one, notice: 'language_unavailable' }));
  assert.equal(count(lost), 1);
  assert.ok(lost.failureSpoken.includes(HINT) && lost.failureSpoken.includes(t('aiTranslate.conv.notice.languageUnavailable')));
  assert.equal(count(view(ended({}, { unavailable: one }), { availability: one })), 1);
});

test('S-11 設定を直しても使えない理由・確かめられない理由では、案内を足さない', () => {
  const HINT = t('aiTranslate.conv.language.dictationHint');
  for (const why of ['platform_unsupported', 'language_not_defined', 'on_device_unverified', 'native_unavailable']) {
    const v = view(make(), { availability: { self: why, partner: why } });
    assert.ok(!v.notes.includes(HINT) && !(v.failureSpoken ?? '').includes(HINT), why);
  }
  for (const v of [view(make()), view(make(), { availability: null }), view(make(), { ready: false }), view(make(), { availability: { self: null, partner: 'on_device_unsupported' }, blocked: true })]) {
    assert.ok(!v.notes.includes(HINT));
  }
});

test('S-13 音声入力を使えない時の文は 13 言語で、通信の事と、設定の場所（案内と同じ言い方）を言う', () => {
  const WORDS = {
    ja: ['通信', '一般', 'キーボード'], en: ['connection', 'General', 'Keyboard'], ko: ['인터넷', '일반', '키보드'],
    'zh-Hans': ['网络', '通用', '键盘'], 'zh-Hant': ['網路', '一般', '鍵盤'], th: ['อินเทอร์เน็ต', 'ทั่วไป', 'แป้นพิมพ์'],
    es: ['conexión', 'General', 'Teclado'], fr: ['connexion', 'Général', 'Clavier'], de: ['Internetverbindung', 'Allgemein', 'Tastatur'],
    pt: ['conexão', 'Geral', 'Teclado'], id: ['koneksi', 'Umum', 'Papan Ketik'], vi: ['kết nối', 'Cài đặt chung', 'Bàn phím'], it: ['connessione', 'Generali', 'Tastiera'],
  };
  assert.deepEqual(Object.keys(WORDS).sort(), Object.keys(DICTIONARIES).sort());
  for (const [lang, words] of Object.entries(WORDS)) {
    for (const word of words) assert.ok(DICTIONARIES[lang]['translation.speechError.serviceUnavailable'].includes(word), `${lang} ${word}`);
  }
});

test('S-12 案内は 13 言語にある。設定の場所は iOS の表示の名前', () => {
  const PLACE = {
    ja: ['一般', 'キーボード', '音声入力を有効にする'], en: ['General', 'Keyboard', 'Enable Dictation'], ko: ['일반', '키보드', '받아쓰기 활성화'],
    'zh-Hans': ['通用', '键盘', '启用听写'], 'zh-Hant': ['一般', '鍵盤', '啟用聽寫'], th: ['ทั่วไป', 'แป้นพิมพ์', 'เปิดใช้งานการป้อนตามคำบอก'],
    es: ['General', 'Teclado', 'Activar Dictado'], fr: ['Général', 'Clavier', 'Activer Dictée'], de: ['Allgemein', 'Tastatur', 'Diktierfunktion aktivieren'],
    pt: ['Geral', 'Teclado', 'Ativar Ditado'], id: ['Umum', 'Papan Ketik', 'Aktifkan Dikte'], vi: ['Cài đặt chung', 'Bàn phím', 'Bật Đọc chính tả'], it: ['Generali', 'Tastiera', 'Abilita dettatura'],
  };
  assert.deepEqual(Object.keys(PLACE).sort(), Object.keys(DICTIONARIES).sort());
  for (const [lang, words] of Object.entries(PLACE)) {
    for (const word of words) assert.ok(DICTIONARIES[lang]['aiTranslate.conv.language.dictationHint'].includes(word), `${lang} ${word}`);
  }
});
