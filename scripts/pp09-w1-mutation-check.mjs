/**
 * PP-09 の W1・W4（相談の通信・同意・フラグ・権限・送る流れの判断）と W2・W3（流れの結線・件数の保存。ASKF-）の変異テスト。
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
const FLOW = 'src/lib/proplus/assist-flow-core.ts';
const HOOK = 'src/hooks/use-assistant.ts';
const COUNTS = 'src/lib/proplus/ask-count-events-core.ts';
const COUNT_STORE = 'src/lib/proplus/ask-count-storage.ts';
const SEARCH_COUNT = 'src/hooks/use-ask-search-count.ts';

const TESTS = [
  'src/lib/ai/ai-assistant-gateway.test.mjs',
  'src/lib/ai/ai-assistant-unconfigured.test.mjs',
  'src/lib/proplus/assist-read-core.test.mjs',
  'src/lib/proplus/proplus-permissions-core.test.mjs',
  'src/lib/hard-delete/storage-registry.test.mjs',
  'src/lib/proplus/assist-flow.test.mjs',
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
  { id: 'ASKW-12 中継の service を見ずに入口を出す', file: READ, find: "if (args.service !== true) return 'unavailable';", replace: '' },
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
  { id: "ASKF-01 同意の前に照会する", file: HOOK, find: "    if (agreed && flowRef.current.stage.at === 'confirm') await refreshQuota();", replace: "    if (flowRef.current.stage.at === 'confirm') await refreshQuota();" },
  { id: "ASKF-02 同意なしで送る", file: HOOK, find: "      if (!agreed) {\n        update(openConsent);", replace: "      if (!agreed && quotaRef.current.loaded) {\n        update(openConsent);" },
  { id: "ASKF-03 同意したらそのまま送る", file: HOOK, find: "    await refreshQuota();\n    return true;", replace: "    await refreshQuota();\n    await send();\n    return true;" },
  { id: "ASKF-04 中継の 1 回分を読まない", file: HOOK, find: "units: r.services?.assistantUnits ?? null,", replace: "units: 1," },
  { id: "ASKF-05 送る直前の判断で 1 回分を渡さない", file: HOOK, find: "use: plan.use, units, resend", replace: "use: plan.use, resend" },
  { id: "ASKF-06 切り替えても段を捨てない", file: FLOW, find: "if (s.context.tripId === context.tripId && s.context.open === context.open) return s;", replace: "if (s.context.open === context.open && s.context.tripId !== null) return s;" },
  { id: "ASKF-07 古い答えを別の旅行に出す", file: FLOW, find: "if (sent.epoch !== s.epoch || s.stage.at !== 'sending') {", replace: "if (s.stage.at !== 'sending' && sent.epoch !== s.epoch && s.stage.at === 'start' && s.notice === null) {" },
  { id: "ASKF-08 捨てた成功を数えていないと言う", file: FLOW, find: "result?.ok ? 'charged' :", replace: "result?.ok ? 'unchanged' :" },
  { id: "ASKF-09 削除した旅行を開いたまま", file: HOOK, find: " && !(tripId !== null && deleted.has(tripId));", replace: ";" },
  { id: "ASKF-10 同じキーで送れない「もう一度」をそのまま送る", file: FLOW, find: "return s.stage.at === 'failed' && s.stage.judgement.retry && !reusesAssistKey(s.read, s.stage.plan.body);", replace: "return false;" },
  { id: "ASKF-11 「もう一度」を出さない失敗も送る", file: FLOW, find: "s.stage.at === 'failed' && s.stage.judgement.retry ? s.stage.plan : null", replace: "s.stage.at === 'failed' ? s.stage.plan : null" },
  { id: "ASKF-12 同じキーの送り直しも数える", file: FLOW, find: "count: resend ? null : {", replace: "count: {" },
  { id: "ASKF-13 送っている最中に別の操作を受ける", file: FLOW, find: "const usable = (s: AssistFlow): boolean => s.context.open && !busy(s);", replace: "const usable = (s: AssistFlow): boolean => s.context.open;" },
  { id: "ASKF-14 名前が一致した予定も AI へ送る", file: HOOK, find: "events: data.events.filter((e) => !matched.has(e.id)) };", replace: "events: data.events };" },
  { id: "ASKF-15 記録の分類を保存できる", file: FLOW, find: "d.change.kind !== 'set_category';", replace: "d.change.kind.length > 0;" },
  { id: "ASKF-16 押した後の変化を見ない", file: HOOK, find: "if (still.epoch !== epoch || still.stage !== stage || ", replace: "if (" },
  { id: "ASKF-17 二度押しの門が無い", file: HOOK, find: "if (!saveGate.current.tap()) return;\n    setUndone(null);", replace: "setUndone(null);" },
  { id: "ASKF-18 旅行の指定なしで保存する", file: HOOK, find: "    }, { requireTripId: tripId });", replace: "    }, {} as { requireTripId: number });" },
  { id: "ASKF-19 保存した案をもう一度対象にする", file: FLOW, find: "isSavableDraft(d) && !saved.has(d.key));", replace: "isSavableDraft(d));" },
  { id: "ASKF-20 取り消した案の版を入れ直さない", file: FLOW, find: "return restored ? { ...d, change: { ...change, baseUpdatedAt: next } } : d;", replace: "return d;" },
  { id: "ASKF-21 答えがあっても確かめずに離れる", file: FLOW, find: "return s.stage.at === 'sending' || s.stage.at === 'answer';", replace: "return s.stage.at === 'sending';" },
  { id: "ASKF-22 同意の前を停止中にする", file: FLOW, find: "if (i.consented === false) return 'consent';", replace: "if (i.consented === false) return 'unavailable';" },
  { id: "ASKF-23 読めないだけの答えも数える", file: COUNTS, find: "const read = facts.filter((f) => f.kind !== 'unreadable');", replace: "const read = facts;" },
  { id: "ASKF-24 件数を並べて書いて失う", file: COUNT_STORE, find: "tail = tail.then(() => add(count, month));", replace: "tail = add(count, month);" },
  { id: "ASKF-25 検索の同じ語を何度も数える", file: SEARCH_COUNT, find: " || counted.current === term) return;", replace: ") return;" },
  { id: "ASKF-26 端末の答えの後も照会する", file: HOOK, find: "    update(() => next.state);\n    count(next.count);\n  }\n\n  /** 用途のボタン */", replace: "    update(() => next.state);\n    count(next.count);\n    void refreshQuota();\n  }\n\n  /** 用途のボタン */" },
  { id: "ASKF-27 閲覧のみでも進める", file: HOOK, find: "askEntrances(access, args.loadStatus, args.deleteIncomplete).consult &&", replace: "askEntrances(access, args.loadStatus, args.deleteIncomplete).search &&" },
  { id: 'ASKF-28 取り消しで保存の確認が開き直す', file: HOOK, find: "    update(closeSaveConfirm);\n    const op = buildAssistUndoOp", replace: "    const op = buildAssistUndoOp" },
  { id: 'ASKF-29 書けていない取り消しを出す', file: HOOK, find: "\n      && !stillSaved(undone.applied, data, undone.result.kept.map((k) => k.id)) ? undone.result", replace: " ? undone.result" },
  { id: 'ASKF-30 前の答えの取り消しを出す', file: HOOK, find: " && undone.answerNo === current.answerNo", replace: "" },
  { id: 'ASKF-31 保存し直しても取り消しを出す', file: HOOK, find: "    setUndone(null);\n", replace: "" },
  { id: 'ASKF-32 中継の 1 回分の 0 と負を通す', file: CLIENT, find: " && units > 0 ?", replace: " ?" },
  { id: 'ASKF-33 一致の後の「AI で提案」を押しに数える', file: HOOK, find: "{ entry: 'button', layer: 4, pressed: false }", replace: "{ entry: 'button', layer: 4, pressed: true }" },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
