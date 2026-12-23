/**
 * PP-09 の W1・W4（相談の通信・同意・フラグ・権限・送る流れの判断）の変異テスト。
 * 実行：`node scripts/pp09-w1-mutation-check.mjs`（番号の指定・`--check` も可。終了コード 0＝全部の変異が落ちた）。共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = 'src/lib/ai/ai-gateway-client.ts';
const MOCK = 'src/lib/ai/ai-gateway-mock.ts';
const CONSENT = 'src/lib/ai/ai-assistant-consent.ts';
const WORDS = 'src/lib/ai/ai-translation-core.ts';
const READ = 'src/lib/proplus/assist-read-core.ts';
const PERM = 'src/lib/proplus/proplus-permissions-core.ts';
const REGISTRY = 'src/lib/hard-delete/storage-registry-core.ts';

const TESTS = [
  'src/lib/ai/ai-assistant-gateway.test.mjs',
  'src/lib/ai/ai-assistant-unconfigured.test.mjs',
  'src/lib/proplus/assist-read-core.test.mjs',
  'src/lib/proplus/proplus-permissions-core.test.mjs',
  'src/lib/hard-delete/storage-registry.test.mjs',
];

const MUTANTS = [
  { id: 'ASKW-01 呼ぶ側の本文をそのまま送る', file: CLIENT, find: 'body: JSON.stringify(assistRequestOf(req)),', replace: 'body: JSON.stringify(req),' },
  { id: 'ASKW-02 同意の版に取り込みの版を付ける', file: CLIENT, find: "'x-ai-assistant-consent-version': String(AI_ASSISTANT_CONSENT_VERSION)", replace: "'x-ai-assistant-consent-version': String(AI_ITINERARY_CONSENT_VERSION)" },
  { id: 'ASKW-03 時間切れを翻訳と同じ 20 秒にする', file: CLIENT, find: '      }, ASSISTANT_TIMEOUT_MS);', replace: '      });' },
  { id: 'ASKW-04 本文を読めない応答を成功や語にする', file: CLIENT, find: 'if (!r || r.unreadable) return', replace: 'if (!r) return' },
  { id: 'ASKW-05 翻訳の口に相談の語を通す', file: WORDS, find: " || c === 'out_of_scope' || c === 'need_more' ? 'unknown'", replace: " ? 'unknown'" },
  { id: 'ASKW-06 services.assistant を読まない', file: CLIENT, find: '...(assistant === undefined ? {} : { assistant }),', replace: '' },
  { id: 'ASKW-07 region.assistant を読まない', file: WORDS, find: '...(assistant ? { assistant } : {}) };', replace: '};' },
  { id: 'ASKW-08 模擬が同じキーを 2 回数える', file: MOCK, find: '      asked.add(key);\n', replace: '' },
  { id: 'ASKW-09 同意の版が違っても有効', file: CONSENT, find: 'return raw.version === AI_ASSISTANT_CONSENT_VERSION;', replace: 'return raw.version !== undefined;' },
  { id: 'ASKW-10 完全削除の登録簿に同意の記録が無い', file: REGISTRY, find: "  entry('document', 'proplus/ai-assistant-consent-v1.json', 'gate', 'device consent'),\n", replace: '' },
  { id: 'ASKW-11 閲覧のみにも相談を出す', file: PERM, find: "return access === 'full' ? { ...NONE, entry: 'open', view: true } : NONE;", replace: "return access === 'upsell' ? NONE : { ...NONE, entry: 'open', view: true };" },
  { id: 'ASKW-12 中継の service を見ずに入口を出す', file: READ, find: ' || args.service !== true) return', replace: ') return' },
  { id: 'ASKW-13 入口の地域の外を見ない', file: READ, find: "regionAllowed: args.gate.regionAllowed && args.entrance !== 'region',", replace: 'regionAllowed: args.gate.regionAllowed,' },
  { id: 'ASKW-14 送り直しでも残りで止める', file: READ, find: 'remaining: args.resend ? null : args.gate.remaining,', replace: 'remaining: args.gate.remaining,' },
  { id: 'ASKW-15 未定の回数を 1 回と決めつける', file: READ, find: 'ASSIST_LIMITS[args.use].units : args.units', replace: '1 : args.units' },
  { id: 'ASKW-16 送っている最中にもう 1 回始める', file: READ, find: '  if (state.sending) return null;\n', replace: '' },
  { id: 'ASKW-17 本文が違っても同じキー', file: READ, find: 'state.key !== null && state.request === requestSignature(body)', replace: 'state.key !== null' },
  { id: 'ASKW-18 失った後の不確かな断りでキーを捨てる', file: READ, find: '(lost || keepIdempotencyKey(code))', replace: 'keepIdempotencyKey(code)' },
  { id: 'ASKW-19 対象外を不確かな答えにする', file: READ, find: 'already_processed: true, out_of_scope: true,', replace: 'already_processed: true, out_of_scope: false,' },
  { id: 'ASKW-20 情報不足で回数のことを言わない', file: READ, find: "return say('need_more', false, 'unchanged');", replace: "return say('need_more', false);" },
  { id: 'ASKW-21 形の合わない成功を数えていないとする', file: READ, find: "case 'invalid_response': return say('result_lost', true, 'charged');", replace: "case 'invalid_response': return say('result_lost', true, 'unchanged');" },
  { id: 'ASKW-22 未設定の口が成功を返す', file: CLIENT, find: "async askAssistant() { return { ok: false, code: 'unconfigured' }; },", replace: 'async askAssistant() { return { ok: true, body: {}, quota: {} }; },' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
