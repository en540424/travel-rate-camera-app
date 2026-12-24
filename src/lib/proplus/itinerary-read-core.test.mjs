/** PP-09-A：送る流れの判断（設計書 pp09 §5-6〜§5-8・§7） */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

register('./ts-resolve-hook.mjs', import.meta.url);
const R = await import('./itinerary-read-core.ts');
const C = await import('../ai/ai-translation-core.ts');

test('公開フラグは偽', () => {
  assert.match(readFileSync(new URL('../../config/feature-flags.ts', import.meta.url), 'utf8'), /export const SHOW_ITINERARY_IMPORT = false;/);
});

test('入口：公開フラグか開発・検証。中継の 2 つの欄はどの Build でも見る', () => {
  const base = { showFlag: false, devPreview: false, qa: false, service: true, region: 'available' };
  const at = (over) => R.itineraryEntrance({ ...base, ...over });
  assert.equal(at({}), 'hidden');
  for (const flag of ['showFlag', 'devPreview', 'qa']) {
    assert.equal(at({ [flag]: true }), 'ready', flag);
    assert.equal(at({ [flag]: true, service: false }), 'hidden', flag);
    assert.equal(at({ [flag]: true, service: undefined }), 'hidden', flag);
    assert.equal(at({ [flag]: true, region: undefined }), 'hidden', flag);
    assert.equal(at({ [flag]: true, region: 'unavailable' }), 'region', flag);
    assert.equal(at({ [flag]: true, region: 'unavailable', service: false }), 'hidden', flag);
  }
});

test('送る前：二重押し・地域・文・残り・同意の順', () => {
  const base = { entrance: 'ready', sending: false, text: '1月5日\n10:00 羽田\n', remaining: 2, consented: true, resend: false };
  const at = (over) => R.itineraryPreflight({ ...base, ...over });
  assert.deepEqual(at({}), { action: 'send', lines: ['1月5日', '10:00 羽田'] });
  assert.deepEqual(at({ entrance: 'hidden' }), { action: 'ignore' });
  assert.deepEqual(at({ sending: true }), { action: 'ignore' });
  assert.deepEqual(at({ entrance: 'region', consented: false }), { action: 'stop', notice: 'region' });
  assert.deepEqual(at({ text: ' \n ' }), { action: 'stop', notice: 'empty' });
  assert.deepEqual(at({ text: 'a'.repeat(2001), consented: false }), { action: 'stop', notice: 'too_long', issues: ['tooManyChars'], chars: 2001, maxChars: 2000 });
  assert.equal(at({ text: 'a\n'.repeat(121) }).notice, 'too_long');
  for (const remaining of [1, 0]) assert.deepEqual(at({ remaining, consented: false }), { action: 'stop', notice: 'quota_short' }, String(remaining));
  for (const remaining of [2, 3, null, undefined]) assert.equal(at({ remaining }).action, 'send', String(remaining));
  assert.deepEqual(at({ consented: false }), { action: 'consent' });
  assert.equal(C.ITINERARY_TEXT_UNITS, 2);
});

test('結果を失った後の同じ本文は、残りが 0 でも送れる。文や旅行の日付を変えたら止める', () => {
  const text = '10:00 a';
  const trip = { start: '2027-01-05', end: '2027-01-09' };
  const build = (t, dates = trip) => R.buildItineraryRequest(t.split('\n'), 'ja', dates);
  const first = R.beginItineraryRead(R.ITINERARY_READ_IDLE, build(text), keys());
  const after = R.finishItineraryRead(first.state, offline);
  const at = (t, state, dates, over) => R.itineraryPreflight({
    entrance: 'ready', sending: false, text: t, remaining: 0, consented: true, resend: R.reusesItineraryKey(state, build(t, dates)), ...over,
  });
  assert.equal(at(text, after).action, 'send');
  assert.equal(at('10:00 b', after).notice, 'quota_short');
  assert.equal(at(text, after, { ...trip, end: '2027-01-10' }).notice, 'quota_short');
  assert.equal(at(text, R.ITINERARY_READ_IDLE).notice, 'quota_short');
  assert.equal(at(text, R.finishItineraryRead(first.state, success)).notice, 'quota_short');
  // 飛ばすのは残りの検査だけ
  assert.equal(at(text, after, trip, { consented: false }).action, 'consent');
  assert.equal(at(text, after, trip, { sending: true }).action, 'ignore');
  assert.equal(at(text, after, trip, { entrance: 'region' }).notice, 'region');
  assert.equal(at('a'.repeat(2001), after, trip, { resend: true }).notice, 'too_long');
});

test('本文：行の数と順を変えず、中継が改行とみなす文字を空白に', () => {
  const req = R.buildItineraryRequest(['a\vb', 'c\fd\u0085e', '', 'f\tg\u0001', 'x\ud800y\udc00', '\u{1F600}'], 'ja', { start: '2027-01-05', end: null });
  assert.deepEqual(req, { lines: ['a b', 'c d e', '', 'f g ', 'x\uFFFDy\uFFFD', '\u{1F600}'], lang: 'ja', trip: { start: '2027-01-05', end: '' } });
  assert.ok(!('trip' in R.buildItineraryRequest(['a'], 'en')));
});

const offline = { ok: false, code: 'offline' };
const fail = (code, extra) => ({ ok: false, code, ...extra });
const success = { ok: true, body: {}, quota: {} };
const sent = { lost: false };

function keys() {
  let n = 0;
  return () => `key-${++n}`;
}
const REQUEST = R.buildItineraryRequest(['10:00 a'], 'ja', { start: '2027-01-05', end: '2027-01-09' });
/** 答えを順に返し、毎回の送信で使ったキーと最後の状態を返す */
function run(results, request = REQUEST) {
  const newKey = keys();
  let state = R.ITINERARY_READ_IDLE;
  const used = [];
  for (const result of results) {
    const b = R.beginItineraryRead(state, request, newKey);
    used.push(b.key);
    state = R.finishItineraryRead(b.state, result);
  }
  return { used, state, next: R.beginItineraryRead(state, request, newKey).key };
}

test('冪等キー：送信中は始めない。本文が変われば新しいキー', () => {
  const newKey = keys();
  const first = R.beginItineraryRead(R.ITINERARY_READ_IDLE, REQUEST, newKey);
  assert.equal(first.key, 'key-1');
  assert.equal(R.beginItineraryRead(first.state, REQUEST, newKey), null, '二重押し');
  const kept = R.finishItineraryRead(first.state, offline);
  assert.equal(R.beginItineraryRead(kept, REQUEST, newKey).key, 'key-1');
  for (const changed of [
    { ...REQUEST, lines: ['10:00 b'] }, { ...REQUEST, lang: 'en' },
    { ...REQUEST, trip: { start: '2027-01-06', end: '2027-01-09' } }, { ...REQUEST, trip: { start: '2027-01-05', end: '2027-01-10' } },
  ]) {
    const b = R.beginItineraryRead(kept, changed, newKey);
    assert.notEqual(b.key, 'key-1');
    // 前の本文で失った事は引き継がない
    assert.equal(b.state.lost, false);
    assert.equal(R.finishItineraryRead(b.state, fail('rate_limited')).key, null);
  }
});

/** [答え, 結果を失っていない時にキーを保つ, 失った後にキーを保つ]（中継の順は itinerary-read-core の SETTLES の注釈） */
const KEY_TABLE = [
  ['already_processed', false, false], ['no_items', false, false], ['translation_rejected', false, false], ['quota_exceeded', false, false],
  ['busy', true, true], ['offline', true, true],
  ['rate_limited', false, true], ['provider_error', false, true], ['budget_stop', false, true], ['not_entitled', false, true],
  ['pending_link', false, true], ['unknown', false, true], ['region_unavailable', false, true], ['unconfigured', false, true],
  ['consent_required', false, true], ['input_too_long', false, true], ['unsupported_language', false, true], ['resume_rejected', false, true],
];

test('冪等キーの表：結果を失う前と後', () => {
  assert.equal(KEY_TABLE.length, 18);
  for (const [code, plain, afterLost] of KEY_TABLE) {
    assert.equal(run([fail(code)]).next === 'key-1', plain, `${code}（失っていない）`);
    assert.equal(run([offline, fail(code)]).next === 'key-1', afterLost, `${code}（失った後）`);
  }
});

test('結果を失った後：確かでない断りを何度はさんでも同じキー。確かになったら新しいキーで、失った事も消える', () => {
  const chain = [offline, fail('rate_limited'), fail('pending_link'), fail('provider_error'), fail('budget_stop'), fail('not_entitled'), fail('unknown')];
  const lost = run(chain);
  assert.deepEqual([...new Set(lost.used)], ['key-1']);
  assert.equal(lost.next, 'key-1');
  for (const settled of [success, fail('already_processed', { counted: true }), fail('no_items'), fail('translation_rejected')]) {
    const r = run([...chain, settled]);
    assert.equal(r.used.at(-1), 'key-1');
    assert.equal(r.next, 'key-2');
    assert.equal(r.state.lost, false);
    assert.equal(run([offline, settled, fail('rate_limited')]).next, 'key-3');
  }
  // 成功・失っていない時の断りは今までどおり
  assert.equal(run([success]).next, 'key-2');
  assert.equal(run([fail('provider_error')]).next, 'key-2');
  // 通信が例外で終わった（結果が無い）時も、失ったとみなす
  assert.equal(run([null, fail('rate_limited')]).next, 'key-1');
  // busy は失った事にはしない
  assert.equal(run([fail('busy'), fail('rate_limited')]).next, 'key-2');
});

test('結果を失った後に同じキーで already_processed（数えた）：受け取れなかった知らせが出る', () => {
  const answer = fail('already_processed', { counted: true });
  assert.equal(run([offline, fail('rate_limited'), answer]).used.at(-1), 'key-1');
  assert.deepEqual(R.readItineraryResult(answer, 1, sent), { ok: false, notice: 'result_lost', retry: true, quota: 'charged' });
});

test('本文：中継が断る日付は送らない', () => {
  const trip = (start, end) => R.buildItineraryRequest(['a'], 'ja', { start, end }).trip;
  assert.deepEqual(trip('2027-02-30', '2027-03-05'), { start: '', end: '2027-03-05' });
  assert.deepEqual(trip('2027-01-05', '2027-13-01'), { start: '2027-01-05', end: '' });
  assert.deepEqual(trip('2027/01/05', '2027-1-9'), { start: '', end: '' });
  assert.deepEqual(trip('2027-01-09', '2027-01-05'), { start: '', end: '' });
  assert.deepEqual(trip('2027-01-05', '2027-01-05'), { start: '2027-01-05', end: '2027-01-05' });
  assert.deepEqual(trip('2028-02-29', ''), { start: '2028-02-29', end: '' });
});

test('送る前：制御文字だけの文は空', () => {
  const at = (text) => R.itineraryPreflight({ entrance: 'ready', sending: false, text, remaining: 2, consented: true, resend: false });
  for (const text of ['\u0085', '\u0001\n\u0002', ' \u009f\v\f']) assert.deepEqual(at(text), { action: 'stop', notice: 'empty' }, JSON.stringify(text));
  assert.equal(at('\u0001a').action, 'send');
});

test('§5-8 の表：知らせ・もう一度・枠', () => {
  const table = [
    ['region_unavailable', undefined, 'region', false, 'unchanged'],
    ['consent_required', undefined, 'consent', false, 'unsaid'],
    ['offline', undefined, 'offline', true, 'unsaid'],
    ['busy', undefined, 'busy', true, 'unsaid'],
    ['rate_limited', undefined, 'rate_limited', true, 'unsaid'],
    ['already_processed', true, 'result_lost', true, 'charged'],
    ['already_processed', false, 'not_read', true, 'unchanged'],
    ['already_processed', undefined, 'unknown', true, 'unsaid'],
    ['not_entitled', undefined, 'pro_plus', false, 'unsaid'],
    ['pending_link', undefined, 'pending_link', true, 'unsaid'],
    ['quota_exceeded', undefined, 'quota_short', false, 'unsaid'],
    ['input_too_long', undefined, 'too_long', false, 'unsaid'],
    ['no_items', undefined, 'no_items', false, 'unchanged'],
    ['translation_rejected', undefined, 'rejected', false, 'unsaid'],
    ['provider_error', undefined, 'temporary', true, 'unsaid'],
    ['budget_stop', undefined, 'unavailable', false, 'unsaid'],
    ['unconfigured', undefined, 'unavailable', false, 'unsaid'],
    ['unknown', undefined, 'unknown', true, 'unsaid'],
    ['resume_rejected', undefined, 'unknown', true, 'unsaid'],
    ['unsupported_language', undefined, 'unknown', true, 'unsaid'],
    ['invalid_response', undefined, 'result_lost', true, 'charged'],
  ];
  for (const [failure, counted, notice, retry, quota] of table) {
    assert.deepEqual(R.judgeItineraryFailure(failure, counted, false), { notice, retry, quota }, `${failure} ${counted}`);
    // 結果を失った後に変わるのは、台帳より前の断りが「減っていない」と言わない事だけ
    const after = failure === 'region_unavailable' ? 'unsaid' : quota;
    assert.deepEqual(R.judgeItineraryFailure(failure, counted, true), { notice, retry, quota: after }, `${failure} ${counted} lost`);
  }
});

test('結果を読む：失った後の地域の断りは、枠のことを言わない', () => {
  const region = fail('region_unavailable');
  assert.equal(R.readItineraryResult(region, 1, { lost: false }).quota, 'unchanged');
  const b = R.beginItineraryRead(R.finishItineraryRead(R.beginItineraryRead(R.ITINERARY_READ_IDLE, REQUEST, keys()).state, offline), REQUEST, keys());
  assert.equal(R.readItineraryResult(region, 1, b.state).quota, 'unsaid');
});

test('結果を読む：成功は項目、失敗は知らせ。形の合わない成功は受け取れなかった時と同じ', () => {
  const item = { kind: 'meal', title: 't', from: 1, to: 1 };
  const ok = R.readItineraryResult({ ok: true, body: { items: [item], more: false, last_line: 1 }, quota: {} }, 1, sent);
  assert.ok(ok.ok);
  assert.equal(ok.response.items[0].title, 't');
  assert.deepEqual(R.readItineraryResult({ ok: true, body: { items: [] }, quota: {} }, 1, sent), { ok: false, notice: 'no_items', retry: false, quota: 'unsaid' });
  assert.deepEqual(R.readItineraryResult({ ok: true, body: null, quota: {} }, 1, sent), { ok: false, notice: 'result_lost', retry: true, quota: 'charged' });
  assert.equal(R.readItineraryResult({ ok: false, code: 'already_processed', counted: true }, 1, sent).quota, 'charged');
});

// ─── 静的 ────────────────────────────────────────────────────────────────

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

test('静的：中継の口と送る流れの判断から、保存の部品へつながらない', () => {
  // 下書きの core の試験と同じ一覧（proplus-store-core は純粋な core で、下書きの core から元々つながる）
  const SAVE = /(screen-flow|^stores\/|^db\/|^hooks\/|proplus-storage|proplus-engine|store-actions|attachment-files|import-core|device-services)/;
  for (const start of ['lib/proplus/itinerary-read-core.ts', 'lib/ai/ai-gateway-mock.ts', 'lib/ai/ai-gateway-types.ts']) {
    assert.deepEqual(reachable(start).filter((f) => SAVE.test(f)), [], start);
  }
  // 中継の口は購入の状態（利用者の ID）だけは読む
  assert.deepEqual(reachable('lib/ai/ai-gateway-client.ts').filter((f) => SAVE.test(f) && !f.startsWith('stores/purchases-store')), []);
  assert.ok(reachable('lib/proplus/itinerary-read-core.ts').includes('lib/proplus/itinerary-draft-core.ts'), 'たどれている');
  // 送る流れの判断が直接読むのは、型・翻訳の語彙・下書きの core だけ
  const direct = [...readFileSync(new URL('./itinerary-read-core.ts', import.meta.url), 'utf8').matchAll(/^import[^;]*from '([^']+)';/gm)].map((m) => m[1]);
  assert.deepEqual(direct, ['@/lib/ai/ai-gateway-types', '@/lib/ai/ai-translation-core', './itinerary-draft-core']);
});

test('送っていないと分かる offline は、結果を失った扱いにしない', async () => {
  const M = await import('./itinerary-read-core.ts');
  const state = M.beginItineraryRead(M.ITINERARY_READ_IDLE, { lines: ['a'], lang: 'ja' }, () => 'k').state;
  assert.equal(M.finishItineraryRead(state, { ok: false, code: 'offline', sent: false }).lost, false);
  assert.equal(M.finishItineraryRead(state, { ok: false, code: 'offline' }).lost, true);
  const kept = M.finishItineraryRead({ ...state, lost: true }, { ok: false, code: 'unknown', sent: false });
  assert.deepEqual([kept.key, kept.lost], ['k', true]);
});
