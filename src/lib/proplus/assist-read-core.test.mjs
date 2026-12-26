/** PP-09：相談の送る流れの判断（設計書 pp09 §3-7・§5-2・§5-8） */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { bannedIdentifierViolations, importAllowViolations } from './static-ast-rules.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const R = await import('./assist-read-core.ts');
const C = await import('../ai/ai-translation-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const GATE = { access: 'full', available: true, regionAllowed: true, online: true, remaining: 10, consented: true };
const BODY = { use: 'trip_question', lang: 'ja', question: 'q', trip: { start: '', end: '', today: '2026-12-29', tz: 'UTC', currency: '', regions: [] }, events: [], items: [], places: [], note: { title: '', body: '' }, records: [] };
const preflight = (over = {}, gate = {}) => R.assistPreflight({
  entrance: 'ready', sending: false, gate: { ...GATE, ...gate }, use: 'trip_question', resend: false, units: 1, ...over,
});

test('公開フラグは偽', () => {
  assert.match(readFileSync(new URL('../../config/feature-flags.ts', import.meta.url), 'utf8'), /export const SHOW_AI_ASSISTANT = false;/);
});

test('入口：公開フラグか開発・検証。中継の 2 つの欄はどの Build でも見る', () => {
  const base = { showFlag: false, devPreview: false, qa: false, service: true, region: 'available' };
  const at = (over) => R.assistEntrance({ ...base, ...over });
  assert.equal(at({}), 'hidden');
  for (const flag of ['showFlag', 'devPreview', 'qa']) {
    assert.equal(at({ [flag]: true }), 'ready', flag);
    assert.equal(at({ [flag]: true, service: false }), 'unavailable', flag);
    assert.equal(at({ [flag]: true, service: undefined }), 'unavailable', flag);
    assert.equal(at({ [flag]: true, region: undefined }), 'unavailable', flag);
    assert.equal(at({ [flag]: true, region: 'unavailable' }), 'region', flag);
    assert.equal(at({ [flag]: true, region: 'unavailable', service: false }), 'unavailable', flag);
  }
});

test('送る前：権限 → 停止中 → 地域 → 圏外 → 残り → 同意の順', () => {
  assert.deepEqual(preflight(), { action: 'send' });
  assert.deepEqual(preflight({ entrance: 'hidden' }), { action: 'ignore' });
  // 中継が使えない入口は停止中。権限が先
  assert.deepEqual(preflight({ entrance: 'unavailable' }), { action: 'stop', block: 'unavailable' });
  assert.deepEqual(preflight({ entrance: 'unavailable' }, { access: 'read_only' }), { action: 'stop', block: 'entitlement' });
  assert.deepEqual(preflight({ sending: true }), { action: 'ignore' });
  const bad = { access: 'read_only', available: false, regionAllowed: false, online: false, remaining: 0, consented: false };
  const steps = [['entitlement', 'access'], ['unavailable', 'available'], ['region', 'regionAllowed'], ['offline', 'online'], ['quota', 'remaining']];
  const gate = { ...bad };
  for (const [block, field] of steps) {
    assert.deepEqual(preflight({}, gate), { action: 'stop', block }, block);
    gate[field] = GATE[field];
  }
  assert.deepEqual(preflight({}, gate), { action: 'consent' });
  for (const access of ['hidden', 'upsell', 'read_only']) assert.deepEqual(preflight({}, { access }), { action: 'stop', block: 'entitlement' });
  // 入口が地域の外なら、材料が真でも地域で止める。権限が先
  assert.deepEqual(preflight({ entrance: 'region' }), { action: 'stop', block: 'region' });
  assert.deepEqual(preflight({ entrance: 'region' }, { access: 'upsell' }), { action: 'stop', block: 'entitlement' });
});

test('送る前：残りは 1 回の数と比べる。同じキーの送り直しは残りだけを飛ばす', () => {
  assert.deepEqual(preflight({ units: 2 }, { remaining: 1 }), { action: 'stop', block: 'quota' });
  assert.deepEqual(preflight({ units: 2 }, { remaining: 2 }), { action: 'send' });
  for (const remaining of [null, undefined]) assert.deepEqual(preflight({}, { remaining }), { action: 'send' });
  assert.deepEqual(preflight({ resend: true }, { remaining: 0 }), { action: 'send' });
  assert.deepEqual(preflight({ resend: true }, { remaining: 0, online: false }), { action: 'stop', block: 'offline' });
  assert.deepEqual(preflight({ resend: true }, { remaining: 0, consented: false }), { action: 'consent' });
});

test('送る前：1 回の数が未定（約束の units が null）の間は unavailable', () => {
  assert.deepEqual(preflight({ units: undefined }), { action: 'stop', block: 'unavailable' });
  assert.deepEqual(preflight({ units: null }), { action: 'stop', block: 'unavailable' });
});

test('冪等キー：送信中は始めない。本文のどこかが変われば新しいキー', () => {
  let n = 0;
  const key = () => `k${++n}`;
  const first = R.beginAssistRead(R.ASSIST_READ_IDLE, BODY, key);
  assert.equal(first.key, 'k1');
  assert.equal(R.beginAssistRead(first.state, BODY, key), null);
  const lost = R.finishAssistRead(first.state, { ok: false, code: 'offline' });
  assert.equal(R.reusesAssistKey(lost, structuredClone(BODY)), true);
  assert.equal(R.beginAssistRead(lost, structuredClone(BODY), key).key, 'k1');
  for (const other of [{ ...BODY, question: 'r' }, { ...BODY, lang: 'en' }, { ...BODY, use: 'packing_missing' }, { ...BODY, trip: { ...BODY.trip, today: '2026-12-30' } }, { ...BODY, records: [{ n: 1, memo: 'm' }] }]) {
    assert.equal(R.reusesAssistKey(lost, other), false);
    const next = R.beginAssistRead(lost, other, key);
    assert.notEqual(next.key, 'k1');
    assert.equal(next.state.lost, false);
  }
});

/** [答え, 結果を失っていない時にキーを保つ, 失った後にキーを保つ] */
const KEEP = [
  ['offline', true, true], ['busy', true, true],
  ['already_processed', false, false], ['out_of_scope', false, false], ['need_more', false, false], ['translation_rejected', false, false], ['quota_exceeded', false, false],
  ...['no_items', 'rate_limited', 'provider_error', 'budget_stop', 'not_entitled', 'pending_link', 'unknown', 'region_unavailable', 'unconfigured', 'consent_required', 'input_too_long', 'unsupported_language', 'resume_rejected'].map((c) => [c, false, true]),
];

test('冪等キーの表：結果を失う前と後', () => {
  const started = (lost) => ({ sending: true, request: 'x', key: 'k', lost });
  for (const [code, before, after] of KEEP) {
    assert.equal(R.finishAssistRead(started(false), { ok: false, code }).key, before ? 'k' : null, `${code} 前`);
    const s = R.finishAssistRead(started(true), { ok: false, code });
    assert.equal(s.key, after ? 'k' : null, `${code} 後`);
    assert.equal(s.lost, after, `${code} lost`);
    assert.equal(s.sending, false);
  }
  assert.equal(R.finishAssistRead(started(false), null).lost, true);
  assert.deepEqual(R.finishAssistRead(started(true), { ok: true, body: {}, quota: {} }), { sending: false, request: 'x', key: null, lost: false });
});

test('失敗の読み方：知らせ・もう一度・回数', () => {
  const rows = [
    ['region_unavailable', undefined, false, 'region', false, 'unchanged'], ['region_unavailable', undefined, true, 'region', false, 'unsaid'],
    ['consent_required', undefined, false, 'consent', false, 'unsaid'], ['offline', undefined, false, 'offline', true, 'unsaid'],
    ['busy', undefined, false, 'busy', true, 'unsaid'], ['rate_limited', undefined, false, 'rate_limited', true, 'unsaid'],
    ['already_processed', true, false, 'result_lost', true, 'charged'], ['already_processed', false, false, 'not_read', true, 'unchanged'],
    ['already_processed', undefined, false, 'unknown', true, 'unsaid'], ['not_entitled', undefined, false, 'pro_plus', false, 'unsaid'],
    ['pending_link', undefined, false, 'pending_link', true, 'unsaid'], ['quota_exceeded', undefined, false, 'quota_short', false, 'unsaid'],
    ['input_too_long', undefined, false, 'too_long', false, 'unsaid'], ['out_of_scope', false, false, 'out_of_scope', false, 'unchanged'],
    ['out_of_scope', false, true, 'out_of_scope', false, 'unchanged'], ['out_of_scope', undefined, false, 'out_of_scope', false, 'unsaid'],
    ['out_of_scope', true, false, 'out_of_scope', false, 'unsaid'], ['need_more', false, false, 'need_more', false, 'unchanged'],
    ['need_more', undefined, false, 'need_more', false, 'unsaid'], ['need_more', true, true, 'need_more', false, 'unsaid'],
    ['translation_rejected', undefined, false, 'rejected', false, 'unsaid'],
    ['provider_error', undefined, false, 'temporary', true, 'unsaid'], ['budget_stop', undefined, false, 'unavailable', false, 'unsaid'],
    ['unconfigured', undefined, false, 'unavailable', false, 'unsaid'], ['invalid_response', undefined, false, 'result_lost', true, 'charged'],
    ['no_items', undefined, false, 'unknown', true, 'unsaid'], ['unknown', undefined, false, 'unknown', true, 'unsaid'],
  ];
  for (const [failure, counted, lost, notice, retry, quota] of rows) {
    assert.deepEqual(R.judgeAssistFailure(failure, counted, lost), { notice, retry, quota }, `${failure} ${counted} ${lost}`);
  }
});

test('結果を読む：成功は答え、形の合わない成功は受け取れなかった時と同じ', () => {
  const input = { use: 'trip_question', refs: { byNumber: new Map(), noteId: null, links: { urls: new Map(), literal: new Set() } }, state: { events: [], places: [], listItems: [], notes: [] }, tripId: 1, editable: true, t: (k) => k };
  const good = R.readAssistResult({ ok: true, body: { answer: 'a', refs: [], proposals: [], discarded: 0, quota: { text_remaining: null } }, quota: {} }, input, { lost: false });
  assert.deepEqual([good.ok, good.response.answer], [true, 'a']);
  assert.deepEqual(R.readAssistResult({ ok: true, body: { answer: 1 }, quota: {} }, input, { lost: false }), { ok: false, notice: 'result_lost', retry: true, quota: 'charged' });
  assert.deepEqual(R.readAssistResult({ ok: false, code: 'already_processed', counted: false }, input, { lost: true }), { ok: false, notice: 'not_read', retry: true, quota: 'unchanged' });
});

test('文のキーは 13 言語の辞書に在る。同意の文は 3 つ', () => {
  const keys = [
    ...Object.values(R.ASSIST_NOTICE_KEYS), ...Object.values(R.ASSIST_CHARGE_KEYS), ...Object.values(R.ASSIST_CONTEXT_KEYS),
    'proplus.assist.consent.title', 'proplus.assist.consent.body', 'proplus.assist.consent.agree',
  ];
  assert.equal(Object.keys(DICTIONARIES).length, 13);
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const key of keys) assert.ok(dict[key], `${lang} ${key}`);
    const body = dict['proplus.assist.consent.body'];
    for (const word of ['{app}', 'Anthropic', 'Claude', '18']) assert.ok(body.includes(word), `${lang} ${word}`);
  }
  assert.equal(Object.keys(R.ASSIST_NOTICE_KEYS).length, 18);
  assert.equal(C.normalizeErrorCode('out_of_scope'), 'out_of_scope');
});

// ─── 静的 ────────────────────────────────────────────────────────────────

const source = readFileSync(new URL('./assist-read-core.ts', import.meta.url), 'utf8');

test('静的：直接読むのは、型・翻訳の語彙・約束・答えの検査・使えない理由の判断だけ', () => {
  const allow = {
    '@/i18n': ['MessageKey'],
    '@/lib/ai/ai-gateway-types': ['AssistAskResult'],
    '@/lib/ai/ai-translation-core': ['keepIdempotencyKey', 'AiErrorCode', 'AiRegionStatus'],
    './assist-answer-core': ['readAssistAnswer', 'AssistReadInput', 'AssistReadResult'],
    './assist-context-core': ['AssistContextResult'],
    './assist-contract-core': ['ASSIST_LIMITS', 'AssistRequestBody', 'AssistUse'],
    './ask-route-core': ['aiBlockOf', 'AiBlock', 'AiGate'],
  };
  assert.deepEqual(importAllowViolations(source, allow, 'assist-read-core.ts'), []);
  assert.deepEqual(bannedIdentifierViolations(source, 'assist-read-core.ts'), []);
});

const SRC = new URL('../../', import.meta.url);
/** 値を持ち込む import をたどる（`import type` は除く） */
function reachable(start) {
  const seen = new Set();
  const visit = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const file = ts.createSourceFile('x.ts', readFileSync(url, 'utf8'), ts.ScriptTarget.Latest, true);
    for (const s of file.statements) {
      if (!(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) || !s.moduleSpecifier) continue;
      if (ts.isImportDeclaration(s) ? s.importClause?.isTypeOnly : s.isTypeOnly) continue;
      const spec = s.moduleSpecifier.text;
      const base = spec.startsWith('@/') ? new URL(spec.slice(2), SRC) : spec.startsWith('.') ? new URL(spec, url) : null;
      if (!base) continue;
      const next = ['.ts', '.tsx', '/index.ts'].map((e) => new URL(base.href + e)).find((u) => existsSync(fileURLToPath(u)));
      if (next) visit(next);
    }
  };
  visit(new URL(start, SRC));
  return [...seen].map((h) => h.slice(SRC.href.length));
}

test('静的：通信・同意・kv・store・保存の部品へつながらない', () => {
  const FORBIDDEN = /(ai-gateway-client|ai-gateway-mock|ai-auth-client|consent|^stores\/|^db\/|^hooks\/|screen-flow|proplus-storage|proplus-engine|store-actions|attachment-files|device-services|assist-apply-core)/;
  const found = reachable('lib/proplus/assist-read-core.ts');
  assert.ok(found.includes('lib/proplus/assist-answer-core.ts'), 'たどれている');
  assert.deepEqual(found.filter((f) => FORBIDDEN.test(f)), []);
  for (const start of ['lib/ai/ai-gateway-mock.ts', 'lib/ai/ai-gateway-types.ts']) {
    assert.deepEqual(reachable(start).filter((f) => /(^stores\/|^db\/|^hooks\/|proplus-storage|proplus-engine|store-actions|assist-apply-core)/.test(f)), [], start);
  }
});

test('送っていないと分かる失敗：回数が減ったか分からないとは言わず、結果を失った扱いにもしない', () => {
  const body = { use: 'trip_question' };
  for (const [code, notice] of [['unknown', 'unknown'], ['offline', 'offline'], ['busy', 'busy'], ['provider_error', 'temporary']]) {
    const began = R.beginAssistRead(R.ASSIST_READ_IDLE, body, () => 'k');
    const result = { ok: false, code, sent: false };
    assert.equal(R.finishAssistRead(began.state, result).lost, false, code);
    const a = R.readAssistResult(result, {}, { lost: false });
    assert.deepEqual([a.notice, a.quota], [notice, 'unchanged'], code);
    // 前の結果を失っていれば、言い切らない
    assert.equal(R.readAssistResult(result, {}, { lost: true }).quota, 'unsaid', code);
  }
  const lost = { ...R.beginAssistRead(R.ASSIST_READ_IDLE, body, () => 'k').state, lost: true };
  const kept = R.finishAssistRead(lost, { ok: false, code: 'unknown', sent: false });
  assert.deepEqual([kept.key, kept.lost], ['k', true]);
  assert.equal(R.readAssistResult({ ok: false, code: 'offline' }, {}, { lost: false }).quota, 'unsaid', '送ったかもしれない offline は今までどおり');
});

test('H-X87：端末が同意の無さで送るのを止めた時（sent: false）は「同意が必要」。中継の断りはアプリの更新のまま', () => {
  for (const [sent, key] of [[false, 'proplus.ask.blocked.consent'], [undefined, 'proplus.assist.error.update']]) {
    const answer = R.readAssistResult({ ok: false, code: 'consent_required', ...(sent === false ? { sent } : {}) }, {}, { lost: false });
    assert.equal(R.ASSIST_NOTICE_KEYS[answer.notice], key);
    assert.equal(answer.retry, sent === false);
  }
});
