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
  const base = { entrance: 'ready', sending: false, text: '1月5日\n10:00 羽田\n', remaining: 2, consented: true };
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

test('本文：行の数と順を変えず、中継が改行とみなす文字を空白に', () => {
  const req = R.buildItineraryRequest(['a\vb', 'c\fd\u0085e', '', 'f\tg'], 'ja', { start: '2027-01-05', end: null });
  assert.deepEqual(req, { lines: ['a b', 'c d e', '', 'f\tg'], lang: 'ja', trip: { start: '2027-01-05', end: '' } });
  assert.ok(!('trip' in R.buildItineraryRequest(['a'], 'en')));
});

test('冪等キー：送信中は始めない。同じキーは「残す」の後の同じ本文だけ', () => {
  let n = 0;
  const newKey = () => `key-${++n}`;
  const req = R.buildItineraryRequest(['10:00 a'], 'ja', { start: '2027-01-05', end: '2027-01-09' });
  const first = R.beginItineraryRead(R.ITINERARY_READ_IDLE, req, newKey);
  assert.equal(first.key, 'key-1');
  assert.equal(R.beginItineraryRead(first.state, req, newKey), null, '二重押し');
  assert.equal(n, 1);
  const kept = R.finishItineraryRead(first.state, true);
  assert.equal(R.beginItineraryRead(kept, req, newKey).key, 'key-1');
  for (const changed of [
    { ...req, lines: ['10:00 b'] }, { ...req, lang: 'en' },
    { ...req, trip: { start: '2027-01-06', end: '2027-01-09' } }, { ...req, trip: { start: '2027-01-05', end: '2027-01-10' } },
  ]) assert.notEqual(R.beginItineraryRead(kept, changed, newKey).key, 'key-1');
  const dropped = R.finishItineraryRead(first.state, false);
  assert.notEqual(R.beginItineraryRead(dropped, req, newKey).key, 'key-1');
});

test('§5-8 の表：知らせ・もう一度・キー・枠', () => {
  const table = [
    ['region_unavailable', undefined, 'region', false, 'new', 'unchanged'],
    ['consent_required', undefined, 'consent', false, 'new', 'unsaid'],
    ['offline', undefined, 'offline', true, 'same', 'unsaid'],
    ['busy', undefined, 'busy', true, 'same', 'unsaid'],
    ['rate_limited', undefined, 'rate_limited', true, 'new', 'unsaid'],
    ['already_processed', true, 'result_lost', true, 'new', 'charged'],
    ['already_processed', false, 'not_read', true, 'new', 'unchanged'],
    ['already_processed', undefined, 'unknown', true, 'new', 'unsaid'],
    ['not_entitled', undefined, 'pro_plus', false, 'new', 'unsaid'],
    ['pending_link', undefined, 'pending_link', true, 'new', 'unsaid'],
    ['quota_exceeded', undefined, 'quota_short', false, 'new', 'unsaid'],
    ['input_too_long', undefined, 'too_long', false, 'new', 'unsaid'],
    ['no_items', undefined, 'no_items', false, 'new', 'unchanged'],
    ['translation_rejected', undefined, 'rejected', false, 'new', 'unsaid'],
    ['provider_error', undefined, 'temporary', true, 'new', 'unsaid'],
    ['budget_stop', undefined, 'unavailable', false, 'new', 'unsaid'],
    ['unconfigured', undefined, 'unavailable', false, 'new', 'unsaid'],
    ['unknown', undefined, 'unknown', true, 'new', 'unsaid'],
    ['resume_rejected', undefined, 'unknown', true, 'new', 'unsaid'],
    ['unsupported_language', undefined, 'unknown', true, 'new', 'unsaid'],
    ['invalid_response', undefined, 'unknown', true, 'new', 'unsaid'],
  ];
  for (const [failure, counted, notice, retry, key, quota] of table) {
    assert.deepEqual(R.judgeItineraryFailure(failure, counted), { notice, retry, key, quota }, `${failure} ${counted}`);
  }
});

test('結果を読む：成功は項目、失敗は知らせ。形の合わない成功で「枠は減っていない」と言わない', () => {
  const item = { kind: 'meal', title: 't', from: 1, to: 1 };
  const ok = R.readItineraryResult({ ok: true, body: { items: [item], more: false, last_line: 1 }, quota: {} }, 1);
  assert.ok(ok.ok);
  assert.equal(ok.response.items[0].title, 't');
  assert.deepEqual(R.readItineraryResult({ ok: true, body: { items: [] }, quota: {} }, 1), { ok: false, notice: 'no_items', retry: false, key: 'new', quota: 'unsaid' });
  assert.deepEqual(R.readItineraryResult({ ok: true, body: null, quota: {} }, 1), { ok: false, notice: 'unknown', retry: true, key: 'new', quota: 'unsaid' });
  assert.equal(R.readItineraryResult({ ok: false, code: 'already_processed', counted: true }, 1).quota, 'charged');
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
