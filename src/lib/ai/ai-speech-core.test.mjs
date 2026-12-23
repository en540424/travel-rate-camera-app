/**
 * Pro+ AI翻訳の訳文の読み上げ：即時の停止・連打・古い通知・画面を離れる操作（2026-12-02 Human 依頼）。
 * 実際の音は iPhone の実機でしか確かめられない（TEST_CHECKLIST #128）。ここは状態の決め方と、画面の配線をソースで固定する。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./ai-speech-core.ts');
const C = await import('./ai-translation-core.ts');
const run = (events, from = S.AI_SPEECH_IDLE) => events.reduce((s, e) => S.aiSpeechReducer(s, e), from);

test('読み上げ：押すと即「停止」の状態になり、もう一度押すと（開始待ちでも）止まる', () => {
  const a = run([{ type: 'press' }]);
  assert.equal(a.status, 'starting');
  assert.equal(S.isAiSpeechActive(a), true, '押した瞬間にボタンは「停止」');
  assert.equal(S.aiSpeechPressAction(a), 'stop');
  const b = run([{ type: 'press' }], a);
  assert.equal(b.status, 'idle', 'OS の開始を待たずに止められる');
  assert.equal(S.aiSpeechPressAction(b), 'speak');
  // 読み上げ中に押しても止まる
  const c = run([{ type: 'press' }, { type: 'started', token: 1 }]);
  assert.equal(c.status, 'speaking');
  assert.equal(run([{ type: 'press' }], c).status, 'idle');
});

test('読み上げ：連打（読む→止める→読む）で、古い読み上げの通知は新しい読み上げの表示を変えない', () => {
  const first = run([{ type: 'press' }]); // token 1
  const second = run([{ type: 'press' }, { type: 'press' }], first); // 止める（token 2）→ 読む（token 3）
  assert.equal(second.status, 'starting');
  assert.equal(second.token, 3);
  // 止めた前の読み上げの onStopped・onStart が遅れて届いても無視
  assert.deepEqual(run([{ type: 'finished', token: 1 }, { type: 'started', token: 1 }, { type: 'failed', token: 1, issue: 'failed' }], second), second);
  // 新しい読み上げの通知は効く
  const playing = run([{ type: 'started', token: 3 }], second);
  assert.equal(playing.status, 'speaking');
  assert.equal(run([{ type: 'finished', token: 3 }], playing).status, 'idle', '読み終わると「読み上げ」に戻る（再生し直せる）');
});

test('読み上げ：画面を離れる・新しい訳文・音声の開始（stop）で止まり、止めた後の通知で再び「停止」にならない', () => {
  const playing = run([{ type: 'press' }, { type: 'started', token: 1 }]);
  const stopped = run([{ type: 'stop' }], playing);
  assert.equal(stopped.status, 'idle');
  assert.notEqual(stopped.token, playing.token);
  assert.deepEqual(run([{ type: 'started', token: 1 }, { type: 'finished', token: 1 }], stopped), stopped);
  // 何も読んでいない時の stop は状態を変えない（失敗の案内も残す）
  const failed = run([{ type: 'press' }, { type: 'failed', token: 1, issue: 'unsupported' }]);
  assert.equal(failed.issue, 'unsupported');
  assert.deepEqual(run([{ type: 'stop' }], failed), failed);
});

test('読み上げ：声が無い・失敗は理由を残して「読み上げ」に戻り、次に押すと消える。開始前の取り消しは失敗にしない', () => {
  const failed = run([{ type: 'press' }, { type: 'failed', token: 1, issue: 'unsupported' }]);
  assert.equal(failed.status, 'idle');
  assert.equal(failed.issue, 'unsupported');
  const retry = run([{ type: 'press' }], failed);
  assert.equal(retry.issue, null);
  const cancelled = run([{ type: 'press' }, { type: 'cancelled', token: 1 }]);
  assert.equal(cancelled.status, 'idle');
  assert.equal(cancelled.issue, null);
});

test('読み上げの声の言語：表示の言語・訳文の言語と同じ（本物＝訳した先・模擬＝入力の言語）。中国語は簡体・繁体のコードのまま声の解決へ渡す', () => {
  for (const partnerLang of ['en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'fr', 'de', 'es', 'it']) {
    const fromJa = { direction: 'from_ja', partnerLang };
    const toJa = { direction: 'to_ja', partnerLang };
    assert.equal(C.speechVoiceCode(fromJa, false), partnerLang);
    assert.equal(C.speechVoiceCode(toJa, false), 'ja');
    assert.equal(C.speechVoiceCode(fromJa, true), 'ja');
    assert.equal(C.speechVoiceCode(toJa, true), partnerLang);
    // 結果の見出しの「訳した先」と同じ言語
    assert.equal(C.speechVoiceCode(fromJa, false), C.languagePair(fromJa).target);
  }
});

test('AI翻訳の画面：読み上げ中は「読み上げを停止」、離れる時・新しい訳文・音声の開始で止める（ソースの配線）', () => {
  const src = readFileSync(new URL('../../app/proplus/ai-translate.tsx', import.meta.url), 'utf8');
  assert.match(src, /useFocusEffect\(useCallback\(\(\) => \(\) => stopSpeech\(\), \[stopSpeech\]\)\)/, '画面がフォーカスを失う・閉じる時に止める');
  assert.match(src, /stopSpeech\(\);\s*setBusy\(true\);/, '新しい訳文を取りに行く前に止める');
  assert.match(src, /function startVoice\(\) \{[\s\S]*?stopSpeech\(\);[\s\S]*?conversation\.start\(/, 'リアルタイム音声（会話）を始める前に止める');
  assert.match(src, /disabled=\{voiceActive\}/, '会話の間は訳文の読み上げを始めない');
  assert.match(src, /t\('translation\.speak\.stopLabel'\)/, '読み上げ中は停止のボタン');
  assert.match(src, /resolveVoiceSelection\(code,/, '声は翻訳タブと同じ入口で選ぶ（zh-Hans → zh-CN 等）');
  assert.doesNotMatch(src, /onStart: \(\) => \{\}/, '通知を捨てない（停止の表示が戻らなくなる）');
});

test('AI翻訳の画面：中継が未設定（release）の間は入力・同意・翻訳・音声を押せない（準備中・非操作）', () => {
  const src = readFileSync(new URL('../../app/proplus/ai-translate.tsx', import.meta.url), 'utf8');
  assert.match(src, /const offered = gateway\.kind !== 'unconfigured';/);
  assert.match(src, /consent === false && offered &&/, '存在しない送信先への同意を求めない');
  assert.match(src, /editable=\{usable && offered\}/);
  assert.match(src, /disabled=\{!usable \|\| !textOffered \|\| busy \|\| n === 0 \|\| aiBlocked\}/, '翻訳ボタン（GX-09 U7：自分の言語が使えない時も押せない）');
  assert.match(src, /const textGate = textAvailability\(\{ offered, service: textService, region: textRegion \}\);\s*const textOffered = textGate\.canSend;/, '翻訳ボタンの textOffered は offered（中継の設定）・停止中・地域の外を含む（規則は core の textAvailability）');
  assert.match(src, /usable, offered, blocked: aiBlocked, consent, quota: shownQuota,/, '会話の開始の可否の材料（出し分けは ai-conversation-screen の試験 S-7）');
});

test('AI翻訳の画面：二重送信の防止・前の訳文を消す・待ってから送り直す・停止の後の取り直し（2026-12-02 独立監査 N-4・SF-3・N-5）', () => {
  const src = readFileSync(new URL('../../app/proplus/ai-translate.tsx', import.meta.url), 'utf8');
  assert.match(src, /if \(inFlightRef\.current\) return;\s*inFlightRef\.current = true;/, '送信中は次の要求を送らない（押した瞬間に ref で止める）');
  assert.match(src, /\} finally \{\s*inFlightRef\.current = false;\s*setBusy\(false\);/, '例外でも送信中の印を戻す');
  assert.match(src, /setError\(null\);\s*\/\/[^\n]*\n\s*setResult\(null\);/, '新しい翻訳の前に前の訳文を消す（失敗と取り違えない）');
  assert.match(src, /await new Promise\(\(resolve\) => setTimeout\(resolve, textRetryDelayMs\(attempt\)\)\);/, '待ってから送り直す');
  assert.match(src, /if \(shouldRecheckService\(r\.code\)\) refreshQuota\(\);/, '停止・予算・未設定の後に提供の可否を取り直す');
});
