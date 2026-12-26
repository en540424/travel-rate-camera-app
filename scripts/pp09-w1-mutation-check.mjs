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
const RECORD_SQL = 'src/db/queries/history-category-suggest.ts';
const RECORD_CORE = 'src/lib/proplus/assist-records-core.ts';
const RECORD_HOOK = 'src/hooks/use-assist-records-shared.ts';
const CONTEXT = 'src/lib/proplus/assist-context-core.ts';
const APPLY = 'src/lib/proplus/assist-apply-core.ts';

const TESTS = [
  'src/lib/ai/ai-assistant-gateway.test.mjs',
  'src/lib/ai/ai-assistant-unconfigured.test.mjs',
  'src/lib/proplus/assist-read-core.test.mjs',
  'src/lib/proplus/proplus-permissions-core.test.mjs',
  'src/lib/hard-delete/storage-registry.test.mjs',
  'src/lib/proplus/assist-flow.test.mjs',
  'src/lib/proplus/assist-apply-core.test.mjs',
  'src/db/queries/history-category-suggest.test.mjs',
  'src/lib/proplus/assist-screen-run.test.mjs',
];

const MUTANTS = [
  { id: 'ASKW-01 呼ぶ側の本文をそのまま送る', file: CLIENT, find: 'body: JSON.stringify(assistRequestOf(req)),', replace: 'body: JSON.stringify(req),' },
  { id: 'ASKW-02 同意の版に取り込みの版を付ける', file: CLIENT, find: "'x-ai-assistant-consent-version': String(AI_ASSISTANT_CONSENT_VERSION)", replace: "'x-ai-assistant-consent-version': String(AI_ITINERARY_CONSENT_VERSION)" },
  { id: 'ASKW-03 時間切れを翻訳と同じ 20 秒にする', file: CLIENT, find: '      }, ASSISTANT_TIMEOUT_MS, hasAiAssistantConsent);', replace: '      }, undefined, hasAiAssistantConsent);' },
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
  { id: 'ASKW-20 情報不足で回数のことを言わない', file: READ, find: "return say('need_more', false, counted === false ? 'unchanged' : 'unsaid');", replace: "return say('need_more', false);" },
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
  { id: "ASKF-14 名前が一致した予定も AI へ送る", file: HOOK, find: "const state = use === 'place_link' ? withoutMatchedEvents(data, tripId) : data;", replace: "const state = data;" },
  { id: "ASKF-15 記録の分類の答えを Pro+ の保存へ流す", file: HOOK, find: "if (unknownRef.current === answerId) return;\n      // 記録の分類の答えは", replace: "return;\n      // 記録の分類の答えは" },
  { id: "ASKF-16 押した後の変化を見ない", file: HOOK, find: "if (still.epoch !== epoch || still.stage !== stage || ", replace: "if (" },
  { id: "ASKF-17 二度押しの門が無い", file: HOOK, find: "if (!saveGate.current.tap()) return;\n    setHeld(args.data);", replace: "setHeld(args.data);" },
  { id: "ASKF-18 旅行の指定なしで保存する", file: HOOK, find: "    }, { requireTripId: tripId });", replace: "    }, {} as { requireTripId: number });" },
  { id: "ASKF-19 保存した案をもう一度保存できる", file: APPLY, find: "if (chosen.some((d) => done.has(d.key))) return", replace: "if (chosen.length < 0) return" },
  { id: "ASKF-20 取り消した案の版を入れ直さない", file: FLOW, find: "return restored ? { ...d, change: { ...change, baseUpdatedAt: next } } : d;", replace: "return d;" },
  { id: "ASKF-21 答えがあっても確かめずに離れる", file: FLOW, find: "return s.stage.at === 'sending' || s.stage.at === 'answer';", replace: "return s.stage.at === 'sending';" },
  { id: "ASKF-22 同意の前を停止中にする", file: FLOW, find: "if (i.consented === false) return 'consent';", replace: "if (i.consented === false) return 'unavailable';" },
  { id: "ASKF-23 読めないだけの答えも数える", file: COUNTS, find: "const read = facts.filter((f) => f.kind !== 'unreadable');", replace: "const read = facts;" },
  { id: "ASKF-24 件数を並べて書いて失う", file: COUNT_STORE, find: "tail = tail.then(() => add(count, month));", replace: "tail = add(count, month);" },
  { id: "ASKF-25 検索の同じ語を何度も数える", file: SEARCH_COUNT, find: " || counted.current === term) return;", replace: ") return;" },
  { id: "ASKF-26 端末の答えの後も照会する", file: HOOK, find: "    update(() => next.state);\n    count(next.count);\n  }\n\n  /** 用途のボタン */", replace: "    update(() => next.state);\n    count(next.count);\n    void refreshQuota();\n  }\n\n  /** 用途のボタン */" },
  { id: "ASKF-27 閲覧のみでも進める", file: HOOK, find: "canConsult(access, args.loadStatus, args.deleteIncomplete) &&", replace: "canConsult('full', args.loadStatus, args.deleteIncomplete) &&" },
  { id: 'ASKF-28 取り消しで保存の確認が開き直す', file: HOOK, find: "    update(closeSaveConfirm);\n    setLastWrite(null);", replace: "    setLastWrite(null);" },
  { id: 'ASKF-29 書けていない取り消しを出す', file: HOOK, find: " && lastWrite.landed && ", replace: " && " },
  { id: 'ASKF-30 前の答えの取り消しを出す', file: HOOK, find: " && lastWrite.answerNo === current.answerNo", replace: "" },
  { id: 'ASKF-31 保存し直しても取り消しを出す', file: HOOK, find: "        setLastWrite({ kind: 'add', applied: r.value, landed: null });\n", replace: "" },
  { id: 'ASKF-32 中継の 1 回分の 0 と負を通す', file: CLIENT, find: " && units > 0 ?", replace: " ?" },
  { id: 'ASKF-33 一致の後の「AI で提案」を押しに数える', file: HOOK, find: "{ entry: 'button', layer: 4, pressed: false }", replace: "{ entry: 'button', layer: 4, pressed: true }" },
  { id: "ASKF-34 照会を待つ間に段が変わっても送る", file: HOOK, find: "if (!aliveRef.current || flowRef.current.stage !== stage || plan === null || !quotaRef.current.loaded) return;", replace: "if (!aliveRef.current || plan === null || !quotaRef.current.loaded) return;" },
  { id: "ASKF-35 書けない状態でも保存の確認へ進める", file: HOOK, find: "const writable = open && writeBlock === null;", replace: "const writable = open;" },
  { id: "ASKF-36 選び直しても保存の確認を閉じない", file: FLOW, find: "drafts: toggleAssistDraft(stage.drafts, key) }, saveConfirm: false };", replace: "drafts: toggleAssistDraft(stage.drafts, key) } };" },
  { id: "ASKF-37 段を替えても取り消しの元を残す", file: FLOW, find: "consentOpen: false, saveConfirm: false, applied: [], written: new Set(), rebased: new Map() };", replace: "consentOpen: false, saveConfirm: false, written: new Set(), rebased: new Map() };" },
  { id: "ASKF-38 振り分けの後に旅行が変わっても答えを出す", file: HOOK, find: "if (!aliveRef.current || flowRef.current.epoch !== epoch) return;", replace: "if (!aliveRef.current) return;" },
  { id: "ASKF-39 切り替えで epoch を進めない", file: FLOW, find: "context, epoch: s.epoch + 1 };", replace: "context, epoch: s.epoch };" },
  { id: "ASKF-40 数える用意の前に検索を数える", file: SEARCH_COUNT, find: "if (!ready || counted.current === term) return;", replace: "if (counted.current === term) return;" },
  { id: "ASKF-41 照会のやり直しで同意を読み直さない", file: HOOK, find: "async function requery(stage: AssistFlow['stage'] | null) {\n    const agreed = await hasAiAssistantConsent();", replace: "async function requery(stage: AssistFlow['stage'] | null) {\n    const agreed = consented === true;" },
  { id: "ASKF-42 照会のやり直しで同意を見ない", file: HOOK, find: "if (agreed) await refreshQuota();\n  }", replace: "await refreshQuota();\n  }" },
  { id: "ASKF-43 送る直前の同意を画面の状態で済ませる", file: HOOK, find: "const agreed = await hasAiAssistantConsent();\n      if (!aliveRef.current || flowRef.current.stage !== stage) return;", replace: "const agreed = consented === true || await hasAiAssistantConsent();\n      if (!aliveRef.current || flowRef.current.stage !== stage) return;" },
  { id: "ASKF-44 書く直前に書ける状態を見ない", file: HOOK, find: "    if (block !== null) return say(ASSIST_WRITE_BLOCK_KEYS[block]);\n", replace: "" },
  { id: "ASKF-45 対象外は確かめなくても減っていないと言う", file: READ, find: "return say('out_of_scope', false, counted === false ? 'unchanged' : 'unsaid');", replace: "return say('out_of_scope', false, 'unchanged');" },
  { id: "ASKF-46 情報不足は確かめなくても減っていないと言う", file: READ, find: "return say('need_more', false, counted === false ? 'unchanged' : 'unsaid');", replace: "return say('need_more', false, 'unchanged');" },
  { id: "ASKF-47 確かめられない対象外の後に残りを取り直さない", file: HOOK, find: "\n          || ((result.code === 'out_of_scope' || result.code === 'need_more') && result.counted !== false));", replace: ");" },
  { id: "ASKF-48 形の合わない成功の後に残りを取り直さない", file: HOOK, find: "result.ok ? flowRef.current.stage.at === 'failed'", replace: "result.ok ? false" },
  { id: "ASKF-49 模擬が counted を付けない", file: MOCK, find: "? { counted: false } : {}), quota: quota() };", replace: "? {} : {}), quota: quota() };" },
  { id: "ASKF-50 照会の前に画面を離れた事を見ない", file: HOOK, find: "if (!aliveRef.current || !latest.current.open || (stage", replace: "if (!latest.current.open || (stage" },
  { id: "ASKF-51 照会の前に段の切り替えを見ない", file: HOOK, find: " || (stage !== null && flowRef.current.stage !== stage)) return;", replace: ") return;" },
  { id: "ASKF-52 形の合う成功の後も照会する", file: HOOK, find: "result.ok ? flowRef.current.stage.at === 'failed'", replace: "result.ok ? true" },
  { id: "ASKF-53 照会の前に門を見ない", file: HOOK, find: " || !latest.current.open || (stage", replace: " || (stage" },
  { id: "ASKF-54 答えの後の取り直しが同意と門を見ない", file: HOOK, find: "if (failed) void requery(null);", replace: "if (failed) void refreshQuota();" },
  { id: "ASKF-55 書けないで断った後も保存の確認を残す", file: HOOK, find: "  useEffect(() => { if (flow.saveConfirm && !confirmShown) update(closeSaveConfirm); }, [flow.saveConfirm, confirmShown, update]);\n", replace: "" },
  { id: "ASKF-56 書けない時の文を内容の変化にする", file: HOOK, find: "if (block !== null) return say(ASSIST_WRITE_BLOCK_KEYS[block]);", replace: "if (block !== null) return say('proplus.assist.error.changed');" },
  { id: "ASKC-01 分類がある記録にも付ける", file: RECORD_SQL, find: " AND (category IS NULL OR category = '')", replace: "" },
  { id: "ASKC-02 別の旅行の記録にも付ける", file: RECORD_SQL, find: "AND trip_id = ? AND (category IS NULL", replace: "AND ? IS NOT NULL AND (category IS NULL" },
  { id: "ASKC-03 直された分類も空へ戻す", file: RECORD_SQL, find: "AND trip_id = ? AND category = ?", replace: "AND trip_id = ? AND ? IS NOT NULL" },
  { id: "ASKC-04 権利を見ずに記録を書く", file: RECORD_HOOK, find: "plus.access === 'full' && ", replace: "" },
  { id: "ASKC-05 読めない Pro+ のデータのまま記録を書く", file: RECORD_HOOK, find: " && (plus.loadStatus.status === 'ok' || plus.loadStatus.status === 'empty')", replace: "" },
  { id: "ASKC-06 完全削除の途中でも記録を書く", file: RECORD_HOOK, find: " && !plus.deleteIncomplete", replace: "" },
  { id: "ASKC-07 保存の結果が不明の間も記録を書く", file: RECORD_HOOK, find: "!plus.saveUnknown && ", replace: "" },
  { id: "ASKC-08 削除した旅行の記録を書く", file: RECORD_HOOK, find: " && !useDeletedTripsStore.getState().ids.has(tripId)", replace: "" },
  { id: "ASKC-09 閲覧のみの旅行の記録を書く", file: RECORD_HOOK, find: "&& !isTripReadOnly(isProRef.current, tripId,", replace: "&& !void (isProRef.current, tripId," },
  { id: "ASKC-10 書く直前の確かめをしない", file: RECORD_CORE, find: "if (!mayWrite()) status = 'blocked';", replace: "if (false) status = 'blocked';" },
  { id: "ASKC-11 不明の間も確認を開ける・付けられる", file: HOOK, find: "!saving && !recordUnknown && chosen.length > 0", replace: "!saving && chosen.length > 0" },
  { id: "ASKC-12 不明の間も取り消せる", file: HOOK, find: "!saving && !recordUnknown && (", replace: "!saving && (" },
  { id: "ASKC-13 前に描いた時のボタンで取り消しを受ける", file: HOOK, find: "if (unknownRef.current === answerId) return;\n      const items", replace: "const items" },
  { id: "ASKC-14 決め直しで分かった物を別の 1 回分にする", file: RECORD_CORE, find: "const own = last.outcomes.some", replace: "const own = false && last.outcomes.some" },
  { id: "ASKC-15 例外を「書けていない」にする", file: RECORD_CORE, find: "status = await settleRecord(io, kind, tripId, item, stamp, true);\n      }", replace: "status = 'failed';\n      }" },
  { id: "ASKC-16 時刻を見ずに理由を決める", file: RECORD_CORE, find: "if (row.updated_at !== stamp) return 'unsure';", replace: "" },
  { id: "ASKC-17 読み直せないのを「書けていない」にする", file: RECORD_CORE, find: "return threw ? 'unknown' : 'failed';", replace: "return 'failed';" },
  { id: "ASKC-18 メモの全部の行を送る", file: CONTEXT, find: ".map((r) => ({ r, memo: firstLine(r.memo) }))", replace: ".map((r) => ({ r, memo: String(r.memo ?? '').trim() }))" },
  { id: "ASKC-19 決め直しで分かった物を前の保存へ混ぜる", file: RECORD_CORE, find: "const own = last.outcomes.some", replace: "const own = true || last.outcomes.some" },
  { id: "ASKC-20 前に入れた物も入れ直す", file: RECORD_CORE, find: "outcomes.filter((_, n) => last.outcomes[n].status === 'unknown')", replace: "outcomes.filter(() => true)" },
  { id: "ASKC-22 書けていない物も確かめられないと言う", file: RECORD_CORE, find: "if (kind === 'add' ? empty(row.category) : row.category === item.category) return 'failed';", replace: "if (!threw && (kind === 'add' ? empty(row.category) : row.category === item.category)) return 'failed';" },
  { id: "ASKC-23 確かめられない物を取り消しの控えに残す", file: RECORD_CORE, find: " || o.status === 'unsure')", replace: ")" },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
