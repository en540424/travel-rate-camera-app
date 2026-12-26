/**
 * PP-09 相談の流れ（W2）と件数の保存（W3）：本物の hook を、模擬の中継・偽の時計・偽の保存の口で端から端まで動かす（通信しない）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const { loadExports, mountScreen, readSource } = await import('./schedule-screen-harness.mjs');
const { clock } = await import('./proplus-v2-fixtures.mjs');
const { stripComments } = await import('./proplus-static-sources.mjs');
const real = {};
for (const [name, path] of Object.entries({
  Flow: './assist-flow-core.ts', Read: './assist-read-core.ts', Route: './ask-route-core.ts', Answer: './assist-answer-core.ts', Apply: './assist-apply-core.ts',
  Context: './assist-context-core.ts', Store: './proplus-store-core.ts', Screen: './screen-flow-core.ts', Counts: './ask-count-events-core.ts',
  Hub: './trip-hub-core.ts', V2: './proplus-v2-core.ts', Mock: '../ai/ai-gateway-mock.ts', Registry: '../hard-delete/storage-registry-core.ts',
  Contract: './assist-contract-core.ts', Records: './assist-records-core.ts',
})) real[name] = await import(path);
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const tick = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setImmediate(r)); };

const HOOK = readSource(new URL('../../hooks/use-assistant.ts', import.meta.url));
const SEARCH_HOOK = readSource(new URL('../../hooks/use-ask-search-count.ts', import.meta.url));
const STORAGE = readSource(new URL('./ask-count-storage.ts', import.meta.url));
const GATE = readSource(new URL('../../config/assist-gate.ts', import.meta.url));
const PROBE = `import { useProbe } from 'probe';
export default function Screen() { return useProbe(); }
`;

// ─── データ ──────────────────────────────────────────────────────────────────
const AT = '2026-11-01T00:00:00.000Z';
const base = (id, tripId = 1) => ({ id, tripId, createdAt: AT, updatedAt: AT, deletedAt: null });
const event = (id, title, startsLocal, o = {}) => ({
  ...base(id), kind: 'sightseeing', title, startsLocal, endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', ...o,
});
const item = (id, title, o = {}) => ({
  ...base(id), listKind: 'packing', title, quantity: null, category: null, phase: null, checked: false, checkedAt: null,
  checkChangedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...o,
});
const place = (id, name) => ({ ...base(id), name, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '' });
const seed = () => ({
  ...real.V2.EMPTY_PROPLUS_STATE_V2,
  places: [place('pl1', 'ルーブル'), place('pl2', '市場')],
  events: [event('e1', 'ルーブル見学', '2026-12-29T10:00'), event('e2', '朝食', '2026-12-30T08:00')],
  listItems: [item('i1', '充電器')],
  notes: [{ ...base('n1'), eventId: null, title: 'メモ', body: 'パン屋へ行く', pinned: false, sortKey: 1 }],
});
const TRIP = { startDate: '2026-12-28', endDate: '2027-01-03', tz: 'Europe/Paris', currency: 'EUR', regions: ['Paris'] };
const RECORDS = [{ id: 7, tripId: 1, memo: 'クレープ', category: null }];
const NOW = new Date('2026-12-28T06:00:00Z');

function hubOf(data) {
  const row = {
    id: 1, name: 'trip-1', base_currency: 'EUR', target_currency: 'JPY', manual_rate: 160, budget_jpy: 50000,
    started_at: '2026-12-28', ended_at: '2027-01-03', archived_at: null,
  };
  const load = { status: 'ready', tripId: 1, row };
  const today = { date: '2026-12-28', tz: 'Europe/Paris' };
  const plusIn = {
    access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, state: data, tripId: 1, trip: load, today, now: NOW,
    endedTrips: { status: 'ready', ids: new Set() },
  };
  return {
    base: real.Hub.buildTripHubBase({
      tripId: 1, trip: load, totals: { status: 'ready', tripId: 1, totals: { candidateCount: 0, candidateTotalJpy: 0, purchasedCount: 1, purchasedTotalJpy: 3000 } },
      activeTripId: 1, recordable: true, today: today.date, now: NOW, staleConfirmed: false,
    }),
    plus: real.Hub.buildTripHubPlus(plusIn), categories: { state: 'idle' }, dayDigest: (date) => real.Hub.buildDayDigest({ ...plusIn, date }),
  };
}

// ─── 道具 ────────────────────────────────────────────────────────────────────
/** `Date.now()` も引数の無い `new Date()` も偽の時計（見本の旅行の日付が、流す日で変わらないように） */
const fakeDate = (state) => class extends Date {
  constructor(...a) { if (a.length === 0) super(state.nowMs); else super(...a); }
  static now() { return state.nowMs; }
};
function world(o = {}) {
  const counts = { quota: 0, consentRead: 0, consentSave: 0, gateway: 0, context: 0 };
  const sent = [];
  const runs = [];
  const kv = new Map();
  const mock = real.Mock.createMockGateway(o.mock ?? {});
  const env = { consented: o.consented ?? false, saveFails: false, commitFails: false, quota: null, ask: null, deferSave: null };
  const gateway = {
    async getQuota() { counts.quota += 1; return env.quota ? env.quota(mock) : mock.getQuota(); },
    async askAssistant(req, key) { sent.push({ req, key }); return env.ask ? env.ask(req, key, mock) : mock.askAssistant(req, key); },
  };
  const kvStore = {
    Storage: {
      getItemAsync: async (k) => kv.get(k) ?? null,
      setItemAsync: async (k, v) => { if (o.kvFails) throw new Error('kv'); kv.set(k, v); },
    },
  };
  const storage = loadExports(STORAGE, { 'expo-sqlite/kv-store': kvStore, './ask-count-events-core': real.Counts, './ask-route-core': real.Route });
  const c = clock();
  const args = {
    access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, data: seed(), tripId: 1, trip: TRIP, tripEnded: false, editable: true,
    records: RECORDS, history: { status: 'idle' }, online: true, saving: false,
  };
  const apply = (op, opts) => {
    const run = () => {
      const r = op(args.data, { ...c, t });
      if (r.ok && !env.commitFails) args.data = r.state;
      runs.push({ opts, ok: r.ok, errors: r.errors });
    };
    if (env.deferSave) env.deferSave.push(run);
    else run();
  };
  const flags = { SHOW_AI_ASSISTANT: false, DEV_PRO_PLUS_PREVIEW: true, PRO_PLUS_QA: false, ...o.flags };
  const deleted = { ids: new Set() };
  let api = null;
  const state = { nowMs: NOW.getTime() };
  state.extendRequire = (map) => ({
    probe: { useProbe: () => { api = hook.useAssistant({ ...args, hub: hubOf(args.data), save: apply }, o.recordStore); return null; } },
  });
  let hook = null;
  const extend = state.extendRequire;
  state.extendRequire = (map) => {
    hook = loadExports(HOOK, {
      ...map,
      '@/config/feature-flags': flags,
      '@/config/assist-gate': loadExports(GATE, { './feature-flags': flags, '@/lib/proplus/ask-route-core': real.Route }),
      '@/hooks/use-now': { useNow: () => NOW },
      '@/lib/ai/ai-assistant-consent': {
        hasAiAssistantConsent: async () => { counts.consentRead += 1; return env.consented; },
        saveAiAssistantConsent: async () => { counts.consentSave += 1; if (env.saveFails) return false; env.consented = true; return true; },
      },
      '@/lib/ai/ai-gateway-client': { getAiGateway: () => { counts.gateway += 1; return gateway; } },
      '@/lib/proplus/ask-count-storage': storage,
      '@/lib/proplus/ask-route-core': real.Route,
      '@/lib/proplus/assist-answer-core': real.Answer,
      '@/lib/proplus/assist-apply-core': real.Apply,
      '@/lib/proplus/assist-context-core': { ...real.Context, buildAssistContext: (i) => { counts.context += 1; return real.Context.buildAssistContext(i); } },
      '@/lib/proplus/assist-records-core': real.Records,
      '@/lib/proplus/assist-flow-core': real.Flow,
      '@/lib/proplus/assist-read-core': real.Read,
      '@/lib/proplus/proplus-store-core': real.Store,
      '@/lib/proplus/screen-flow-core': real.Screen,
      '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel(deleted) },
    }, { Date: fakeDate(state) });
    return extend(map);
  };
  const m = mountScreen(PROBE, state);
  const view = () => { m.render(); return api; };
  const settle = async () => { for (let i = 0; i < 4; i += 1) { m.render(); await tick(); } m.render(); };
  const w = {
    args, env, counts, sent, runs, kv, mock, deleted, state, m, view, settle,
    async do(fn) { const r = await fn(view()); await settle(); return r; },
    tally: () => Object.values(JSON.parse(kv.get('ask_route_counts_v1') ?? '{}')).reduce((a, month) => Object.assign(a, month), {}),
    /** 保存を確認して追加する */
    async save(...keys) {
      for (const key of keys) await w.do((a) => a.toggle(key));
      await w.do((a) => a.askSave());
      w.state.nowMs += 1000;
      await w.do((a) => a.confirmSave());
    },
  };
  m.render();
  return w;
}
/** 同意済みで、答えが出た所まで */
async function answered(use = 'packing_missing', o = {}, startArgs) {
  const w = world({ consented: true, ...o });
  await w.do((a) => a.start(use, startArgs));
  await w.do((a) => a.send());
  assert.equal(w.view().stage.at, 'answer', JSON.stringify(w.view().notice));
  return w;
}
const reply = (code, extra = {}) => async () => ({ ok: false, code, ...extra });

/** 送る本文は、確認に出した文字だけでできている */
function assertPreviewMatches(preview, body) {
  const fields = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'n'));
  const rows = (section) => (preview.find((s) => s.section === section)?.rows ?? []).map((r) => Object.fromEntries(r.map((f) => [f.field, f.value])));
  assert.deepEqual(rows('request'), [{ use: body.use, lang: body.lang }]);
  assert.equal(rows('question')[0]?.question ?? '', body.question);
  for (const s of ['events', 'items', 'places', 'records']) assert.deepEqual(rows(s), body[s].map(fields), s);
  assert.deepEqual(rows('note')[0] ?? { title: '', body: '' }, body.note);
  const [head, ...regions] = rows('trip');
  const { regions: sentRegions, ...trip } = body.trip;
  assert.deepEqual(head ?? { start: '', end: '', today: '', tz: '', currency: '' }, trip);
  assert.deepEqual(regions.map((r) => r.regions), sentRegions);
}

// ─── 端から端まで ────────────────────────────────────────────────────────────

const CASES = [
  ['packing_missing', undefined, (d) => d.listItems.filter((x) => !x.deletedAt).length],
  ['packing_destination', { question: 'ローマ' }, (d) => d.listItems.filter((x) => !x.deletedAt).length],
  ['schedule_improve', undefined, (d) => d.events.map((e) => e.startsLocal).join()],
  ['note_tidy', { note: { id: 'n1' } }, (d) => d.notes.filter((x) => !x.deletedAt).length],
];
for (const [use, startArgs, probe] of CASES) {
  test(`端から端まで ${use}：確認 → 同意 → 確認 → 送る → 選ぶ → 保存 → 取り消す`, async () => {
    const w = world();
    await w.do((a) => a.start(use, startArgs));
    assert.equal(w.view().stage.at, 'confirm');
    assert.equal(w.view().block, 'consent');
    await w.do((a) => a.send());
    assert.equal(w.view().consentOpen, true);
    assert.deepEqual([w.counts.quota, w.sent.length, w.counts.gateway], [0, 0, 0], '同意の前は通信しない');
    await w.do((a) => a.agree());
    assert.deepEqual([w.view().stage.at, w.counts.quota, w.sent.length], ['confirm', 1, 0], '同意しただけでは送らない');
    assert.deepEqual(w.view().quota, { units: real.Mock.MOCK_ASSISTANT_UNITS, remaining: 100, periodEnd: '2026-12-01T00:00:00.000Z' });
    assert.equal(w.view().block, null);
    const { plan } = w.view().stage;
    await w.do((a) => a.send());
    assert.equal(w.sent.length, 1);
    assert.deepEqual(w.sent[0].req, plan.body);
    assertPreviewMatches(plan.preview, w.sent[0].req);
    assert.equal(w.view().stage.at, 'answer');
    assert.equal(w.view().needsLeaveConfirm, true);
    assert.equal(w.view().quota.remaining, 99);
    assert.equal(w.runs.length, 0, '自動では保存しない');
    const before = probe(w.args.data);
    const [row] = w.view().drafts;
    assert.equal(row.draft.selected, false);
    assert.equal(w.view().canSave, false);
    await w.do((a) => a.confirmSave());
    assert.equal(w.runs.length, 0);
    await w.do((a) => a.toggle(row.draft.key));
    await w.do((a) => a.confirmSave());
    assert.equal(w.runs.length, 0, '確認を開く前は保存しない');
    await w.do((a) => a.askSave());
    assert.equal(w.view().saveConfirm, true);
    await w.do((a) => { a.confirmSave(); a.confirmSave(); });
    assert.deepEqual(w.runs.map((r) => [r.opts, r.ok]), [[{ requireTripId: 1 }, true]], '二度押しでも 1 回');
    assert.notDeepEqual(probe(w.args.data), before);
    assert.deepEqual([w.view().savedCount, w.view().canUndo, w.view().canSave, w.view().saveConfirm], [1, true, false, false]);
    w.state.nowMs += 1000;
    await w.do((a) => a.confirmSave());
    assert.equal(w.runs.length, 1);
    await w.do((a) => a.undo());
    assert.deepEqual(probe(w.args.data), before);
    assert.deepEqual([w.view().savedCount, w.view().canUndo, w.view().undone.undone, w.view().saveConfirm], [0, false, 1, false], '取り消しで確認は開き直さない');
    // 保存した案の選びは外れている。取り消した後は、選び直せばまた保存できる
    assert.deepEqual([w.view().drafts[0].draft.selected, w.view().canSave], [false, false]);
    await w.do((a) => a.toggle(row.draft.key));
    assert.equal(w.view().canSave, true);
    w.state.nowMs += 1000;
    await w.do((a) => a.askSave());
    await w.do((a) => a.confirmSave());
    assert.equal(w.view().savedCount, 1, JSON.stringify(w.runs.at(-1)));
    assert.equal(w.view().undone, null, '保存し直したら、前の取り消しは出さない');
    assert.equal(w.sent.length, 1);
    assert.deepEqual(w.tally(), { [`button|4|${use}|offered`]: 1, [`button|4|${use}|sent`]: 1 });
  });
}

test('場所の関連付け：名前の一致は端末（通信 0）で保存でき、残りだけを AI へ送る', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.start('place_link'));
  assert.equal(w.view().stage.at, 'matches');
  assert.deepEqual([w.counts.gateway, w.counts.context, w.view().needsLeaveConfirm], [0, 0, false]);
  const [match] = w.view().drafts;
  assert.deepEqual([match.draft.change.eventId, match.draft.change.placeId], ['e1', 'pl1']);
  await w.save(match.draft.key);
  assert.equal(w.args.data.events[0].placeId, 'pl1');
  assert.equal(w.view().canUndo, true);
  await w.do((a) => a.escalate());
  assert.equal(w.view().stage.at, 'confirm');
  assert.deepEqual(w.view().stage.plan.body.events.map((e) => e.title), ['朝食']);
  await w.do((a) => a.send());
  assert.equal(w.view().stage.at, 'answer');
  const [ai] = w.view().drafts;
  await w.save(ai.draft.key);
  assert.equal(w.args.data.events[1].placeId !== null, true);
  w.state.nowMs += 1000;
  await w.do((a) => a.undo());
  assert.equal(w.args.data.events[1].placeId, null);
  assert.deepEqual(w.tally(), { 'button|2|place_link|answered': 1, 'button|4|place_link|sent': 1 });
});

test('場所の関連付け：保存していなくても、名前が一致した予定は送らない。保存した案は次の保存に混ぜない', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.start('place_link'));
  await w.do((a) => a.escalate());
  assert.deepEqual(w.view().stage.plan.body.events.map((e) => e.title), ['朝食']);

  const two = world({ consented: true });
  two.args.data = { ...two.args.data, events: [two.args.data.events[0], event('e2', '市場で朝食', '2026-12-30T08:00')] };
  await two.do((a) => a.start('place_link'));
  const [first, second] = two.view().drafts.map((d) => d.draft.key);
  await two.save(first);
  two.state.nowMs += 1000;
  await two.save(second);
  assert.deepEqual(two.runs.map((r) => r.ok), [true, true], JSON.stringify(two.runs));
  assert.deepEqual(two.args.data.events.map((e) => e.placeId), ['pl1', 'pl2']);
});

test('流れの core：送っている最中は、後から届いた振り分け・一致・確認で段を替えない', () => {
  const F = real.Flow;
  const sending = { ...F.ASSIST_FLOW_START, context: { tripId: 1, open: true }, stage: { at: 'sending', plan: {} } };
  assert.equal(F.submitQuestion(sending, { kind: 'prompt' }, '').state, sending);
  assert.equal(F.showMatches(sending, [{}]).state, sending);
  assert.equal(F.showConfirm(sending, { tripId: 1, entry: 'button' }, true).state, sending);
  assert.equal(F.resetAssist(sending), sending);
});

test('記録の分類：確認を通して記録の口へだけ渡し、Pro+ のデータの保存には流さない', async () => {
  const writes = [];
  const recordStore = {
    status: 'ready', rows: [{ id: 7, trip_id: 1, memo: 'クレープ', category: null }], readOnly: false,
    write: async (kind, items) => { writes.push({ kind, items }); return items.map((x) => ({ id: x.id, category: x.category, status: 'done', stamp: '' })); },
    settle: async (_kind, outcomes) => outcomes,
  };
  const w = await answered('record_category', { recordStore });
  const [row] = w.view().drafts;
  assert.deepEqual([row.draft.change.kind, row.savable, row.saved, row.draft.selected], ['set_category', true, false, false]);
  await w.do((a) => a.confirmSave());
  assert.equal(writes.length, 0, '選んでいない・確認を開いていない');
  await w.do((a) => a.toggle(row.draft.key));
  await w.do((a) => a.confirmSave());
  assert.equal(writes.length, 0, '確認を開いていない');
  await w.do((a) => a.askSave());
  w.state.nowMs += 1000;
  await w.do((a) => a.confirmSave());
  assert.deepEqual(writes, [{ kind: 'add', items: [{ id: 7, category: row.draft.change.after, key: row.draft.key }] }]);
  assert.equal(w.runs.length, 0);
});

test('簡易相談：端末の答え → AI で提案 → 答え（案は無い）。問いは確認に出した通り', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.submit('残り予算は？'));
  assert.equal(w.view().stage.at, 'local');
  assert.deepEqual([w.counts.gateway, w.counts.quota, w.sent.length, w.view().block], [0, 0, 0, null], '端末の答えは通信しない');
  assert.equal(w.view().stage.route.answer.facts[0].kind, 'budget');
  await w.do((a) => a.escalate());
  assert.equal(w.view().stage.at, 'confirm');
  await w.do((a) => a.send());
  assert.equal(w.sent[0].req.question, '残り予算は？');
  assert.deepEqual([w.view().stage.at, w.view().drafts.length], ['answer', 0]);
  assert.deepEqual(w.tally(), { 'consult|2|budget_left|answered': 1, 'consult|4|trip_question|sent': 1 });
});

test('端末に無い問いは提案まで。空・長すぎる文は断る。前の問いと答えを次の要求に入れない', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.submit('   '));
  assert.deepEqual(w.view().notice, { kind: 'prompt' });
  await w.do((a) => a.submit('あ'.repeat(501)));
  assert.deepEqual(w.view().notice, { kind: 'too_long', max: 500 });
  await w.do((a) => a.submit('おすすめを教えて'));
  assert.deepEqual([w.view().stage.at, w.view().stage.route.kind, w.counts.gateway], ['local', 'offer', 0]);
  await w.do((a) => a.escalate());
  await w.do((a) => a.send());
  await w.do((a) => a.submit('雨の日はどうする'));
  await w.do((a) => a.escalate());
  await w.do((a) => a.send());
  assert.equal(w.sent[1].req.question, '雨の日はどうする');
  assert.equal(JSON.stringify(w.sent[1].req).includes('おすすめ'), false);
  assert.equal(JSON.stringify(w.sent[1].req).includes('[mock]'), false);
  assert.notEqual(w.sent[0].key, w.sent[1].key);
  assert.equal(w.tally()['consult|4|trip_question|offered'], 2);
  assert.equal([...w.kv.values()].join().includes('おすすめ'), false, '打った文は残さない');
});

test('圏外・停止中・地域の外・回数が足りない・1 回分が分からない：送らない。端末の答えは使える', async () => {
  const offline = world({ consented: true });
  offline.args.online = false;
  offline.env.quota = reply('offline');
  await offline.do((a) => a.start('packing_missing'));
  assert.equal(offline.view().block, 'offline');
  await offline.do((a) => a.send());
  assert.equal(offline.sent.length, 0);
  assert.equal(offline.view().quotaFailure.notice, 'offline');

  const quota = (over) => async (mock) => {
    const r = await mock.getQuota();
    return { ...r, ...over, services: { ...r.services, ...over.services } };
  };
  for (const [name, over, block] of [
    ['停止中', { services: { assistant: false } }, 'unavailable'],
    ['欄が無い', { services: { assistant: undefined } }, 'unavailable'],
    ['1 回分が無い', { services: { assistantUnits: undefined } }, 'unavailable'],
    ['地域の外', { region: { assistant: 'unavailable' } }, 'region'],
    ['地域の欄が無い', { region: {} }, 'unavailable'],
    ['回数が足りない', { services: { assistantUnits: 3 }, quota: { textRemaining: 2 } }, 'quota'],
  ]) {
    const w = world({ consented: true });
    w.env.quota = quota(over);
    await w.do((a) => a.start('packing_missing'));
    assert.equal(w.view().block, block, name);
    await w.do((a) => a.send());
    assert.deepEqual([w.sent.length, w.view().notice], [0, { kind: 'block', block }], name);
    assert.equal(w.view().offered, true, `${name}: 画面は消さない`);
    await w.do((a) => a.submit('残り予算は？'));
    assert.equal(w.view().stage.at, 'local', name);
  }
});

test('対象外・情報不足：「減っていない」は中継が確かめた時だけ。確かめられなければ残りを取り直す。「もう一度」は出さない', async () => {
  for (const code of ['out_of_scope', 'need_more']) {
    for (const [counted, quota, asked] of [[false, 'unchanged', 1], [undefined, 'unsaid', 2], [true, 'unsaid', 2]]) {
      const w = world({ consented: true });
      w.env.ask = reply(code, counted === undefined ? {} : { counted });
      await w.do((a) => a.start('packing_missing'));
      await w.do((a) => a.send());
      assert.deepEqual(w.view().stage.judgement, { notice: code, retry: false, quota }, `${code} ${counted}`);
      assert.equal(w.counts.quota, asked, `${code} ${counted}`);
      await w.do((a) => a.send());
      assert.equal(w.sent.length, 1);
      assert.equal(w.view().needsLeaveConfirm, false);
    }
  }
});

test('形の合わない成功：回数は使ったと言い、残りを取り直す', async () => {
  const w = world({ consented: true });
  w.env.ask = async () => ({ ok: true, body: { answer: 1 }, quota: {} });
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.deepEqual(w.view().stage.judgement, { notice: 'result_lost', retry: true, quota: 'charged' });
  assert.equal(w.counts.quota, 2);
});

test('結果を失った後の「もう一度」：同じ本文を同じキーで。データや旅行の値が変わっても作り直さない', async () => {
  const w = world({ consented: true });
  w.env.ask = async (req, key, mock) => { await mock.askAssistant(req, key); w.env.ask = null; return { ok: false, code: 'offline' }; };
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.deepEqual(w.view().stage.judgement, { notice: 'offline', retry: true, quota: 'unsaid' });
  assert.equal(w.counts.quota, 2, '残りを取り直す');
  w.args.data = { ...w.args.data, listItems: [...w.args.data.listItems, item('i9', '傘')] };
  w.args.trip = { ...TRIP, regions: ['Rome'] };
  await w.do((a) => a.send());
  assert.equal(w.sent.length, 2);
  assert.equal(w.sent[1].key, w.sent[0].key);
  assert.equal(JSON.stringify(w.sent[1].req), JSON.stringify(w.sent[0].req));
  assert.equal(w.counts.context, 1);
  assert.equal(w.mock.state.textUsed, 1, '二重に数えない');
  assert.deepEqual(w.view().stage.judgement, { notice: 'result_lost', retry: true, quota: 'charged' });
  assert.equal(w.tally()['button|4|packing_missing|sent'], 1, '同じキーの送り直しは数えない');
  // キーを捨てた後の「もう一度」は、確認へ戻るだけ（回数を見せてから送る）
  await w.do((a) => a.send());
  assert.deepEqual([w.view().stage.at, w.sent.length], ['confirm', 2]);
  await w.do((a) => a.send());
  assert.notEqual(w.sent[2].key, w.sent[1].key);
});

test('口が例外を投げても、同じキーで送り直せる', async () => {
  const w = world({ consented: true });
  w.env.ask = async () => { w.env.ask = null; throw new Error('boom'); };
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.equal(w.view().stage.judgement.notice, 'offline');
  await w.do((a) => a.send());
  assert.equal(w.sent[1].key, w.sent[0].key);
});

test('「送る」の二度押し・送っている最中の別の操作：要求は 1 つ', async () => {
  const w = world({ consented: true });
  let release;
  w.env.ask = (req, key, mock) => new Promise((resolve) => { release = () => resolve(mock.askAssistant(req, key)); });
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => { void a.send(); void a.send(); });
  assert.deepEqual([w.sent.length, w.view().stage.at, w.view().needsLeaveConfirm], [1, 'sending', true]);
  await w.do((a) => a.start('schedule_improve'));
  await w.do((a) => a.reset());
  await w.do((a) => a.submit('残り予算は？'));
  await w.do((a) => a.send());
  assert.deepEqual([w.sent.length, w.view().stage.at], [1, 'sending']);
  release();
  await w.settle();
  assert.equal(w.view().stage.at, 'answer');
});

for (const [name, change] of [
  ['旅行の切り替え', (w) => { w.args.tripId = 2; }],
  ['旅行の完全削除', (w) => { w.deleted.ids = new Set([1]); }],
  ['権利が無くなった', (w) => { w.args.access = 'read_only'; }],
  ['削除の途中', (w) => { w.args.deleteIncomplete = true; }],
  ['「やめる」', (w) => { w.view().release(); }],
]) {
  test(`送っている間の${name}：遅れた答えは捨てる（回数は使ったと言う）`, async () => {
    const w = world({ consented: true });
    let release;
    w.env.ask = (req, key, mock) => new Promise((resolve) => { release = () => resolve(mock.askAssistant(req, key)); });
    await w.do((a) => a.start('packing_missing'));
    await w.do((a) => { void a.send(); });
    change(w);
    await w.settle();
    assert.deepEqual([w.view().stage.at, w.view().notice], ['start', { kind: 'discarded', quota: 'unsaid' }]);
    release();
    await w.settle();
    assert.deepEqual([w.view().stage.at, w.view().notice, w.view().drafts.length], ['start', { kind: 'discarded', quota: 'charged' }, 0]);
  });
}

test('「やめる」の後：前の要求が終わるまで次を送れず、終われば新しいキーで送れる。失敗は「減っていない」と言わない', async () => {
  const w = world({ consented: true });
  let release;
  w.env.ask = () => new Promise((resolve) => { release = () => resolve({ ok: false, code: 'out_of_scope', counted: false }); });
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => { void a.send(); });
  await w.do((a) => a.release());
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.deepEqual([w.sent.length, w.view().stage.at, w.view().waitingPrevious, w.view().needsLeaveConfirm], [1, 'confirm', true, false]);
  release();
  await w.settle();
  assert.deepEqual([w.view().stage.at, w.view().waitingPrevious, w.view().notice], ['confirm', false, { kind: 'discarded', quota: 'unsaid' }]);
  w.env.ask = null;
  await w.do((a) => a.send());
  assert.deepEqual([w.sent.length, w.view().stage.at], [2, 'answer']);
  assert.notEqual(w.sent[0].key, w.sent[1].key);
});

test('「やめる」は送っている間だけ。確認・答えの段では何も変えない', async () => {
  const w = await answered();
  const before = w.view().stage;
  await w.do((a) => a.release());
  assert.equal(w.view().stage, before);
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.release());
  assert.equal(w.view().stage.at, 'confirm');
});

test('中継が同意の版で断った：アプリの更新を言い、同意し直す道も「もう一度」も出さない', async () => {
  const w = world({ consented: true });
  w.env.ask = reply('consent_required');
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.deepEqual([w.view().stage.at, w.view().stage.judgement, w.view().consentOpen], ['failed', { notice: 'consent', retry: false, quota: 'unsaid' }, false]);
  assert.equal(real.Read.ASSIST_NOTICE_KEYS.consent, 'proplus.assist.error.update');
});

test('切り替えて戻っても、前の答えは出さない。失敗は「減っていない」と言わない', async () => {
  const w = world({ consented: true });
  let release;
  w.env.ask = () => new Promise((resolve) => { release = () => resolve({ ok: false, code: 'out_of_scope', counted: false }); });
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => { void a.send(); });
  w.args.tripId = 2;
  await w.settle();
  w.args.tripId = 1;
  await w.settle();
  assert.equal(w.view().waitingPrevious, true);
  release();
  await w.settle();
  assert.deepEqual([w.view().stage.at, w.view().notice], ['start', { kind: 'discarded', quota: 'unsaid' }]);
});

test('画面を離れた後の答えは捨てる', async () => {
  const w = world({ consented: true });
  let release;
  w.env.ask = (req, key, mock) => new Promise((resolve) => { release = () => resolve(mock.askAssistant(req, key)); });
  await w.do((a) => a.start('packing_missing'));
  const api = w.view();
  void api.send();
  await tick();
  const before = w.view().stage.at;
  w.m.unmount();
  release();
  await tick();
  assert.deepEqual([before, w.view().stage.at], ['sending', 'sending']);
});

test('閲覧のみ・権利なし・公開の門が閉じている：通信も読み取りも数えもしない', async () => {
  for (const [name, make] of [
    ['閲覧のみ', () => { const w = world({ consented: true }); w.args.access = 'read_only'; return w; }],
    ['権利なし', () => { const w = world({ consented: true }); w.args.access = 'upsell'; return w; }],
    ['門が閉じている', () => world({ consented: true, flags: { DEV_PRO_PLUS_PREVIEW: false } })],
  ]) {
    const w = make();
    await w.settle();
    await w.do((a) => a.submit('残り予算は？'));
    await w.do((a) => a.start('packing_missing'));
    await w.do((a) => a.send());
    await w.do((a) => a.agree());
    await w.do((a) => a.retryQuota());
    assert.deepEqual([w.view().offered, w.view().stage.at], [false, 'start'], name);
    assert.deepEqual([w.counts.consentRead, w.counts.consentSave, w.counts.gateway, w.counts.context, w.kv.size], [0, 0, 0, 0, 0], name);
  }
});

test('同意を記録できなければ false。通信しない', async () => {
  const w = world();
  w.env.saveFails = true;
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.equal(await w.do((a) => a.agree()), false);
  assert.deepEqual([w.counts.quota, w.sent.length, w.view().consentOpen], [0, 0, true]);
  await w.do((a) => a.closeConsent());
  assert.equal(w.view().consentOpen, false);
});

test('送る物が無ければ、今の段に残って理由を出す。通信しない', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.start('note_tidy'));
  assert.deepEqual([w.view().stage.at, w.view().notice, w.counts.gateway], ['start', { kind: 'context', reason: 'nothing_to_send' }, 0]);
});

test('保存：ファイルに書けなければ「保存した」にしない。もう一度保存できる', async () => {
  const w = await answered();
  w.env.commitFails = true;
  await w.save(w.view().drafts[0].draft.key);
  assert.deepEqual([w.view().savedCount, w.view().canUndo, w.view().canSave], [0, false, true]);
  w.env.commitFails = false;
  w.state.nowMs += 1000;
  await w.do((a) => a.confirmSave());
  assert.equal(w.view().savedCount, 1);
});

test('保存：押した後に旅行や選びが変わっていれば書かない', async () => {
  for (const [name, change] of [
    ['旅行の切り替え', async (w) => { w.args.tripId = 2; await w.settle(); }],
    ['選び直し', async (w) => { await w.do((a) => a.toggle(a.drafts[0].draft.key)); }],
  ]) {
    const w = await answered();
    await w.do((a) => a.toggle(a.drafts[0].draft.key));
    await w.do((a) => a.askSave());
    w.env.deferSave = [];
    await w.do((a) => a.confirmSave());
    await change(w);
    const before = w.args.data;
    w.env.deferSave[0]();
    assert.equal(w.args.data, before, name);
    assert.deepEqual([w.runs[0].ok, w.runs[0].errors], [false, [t('proplus.assist.error.changed')]], name);
  }
});

test('保存：相手が変わった案は保存できない。保存の途中は押せない', async () => {
  const w = await answered('schedule_improve');
  await w.do((a) => a.toggle(a.drafts[0].draft.key));
  w.args.saving = true;
  await w.settle();
  assert.equal(w.view().canSave, false);
  w.args.saving = false;
  await w.do((a) => a.askSave());
  w.args.data = { ...w.args.data, events: w.args.data.events.map((e) => ({ ...e, updatedAt: '2026-12-01T00:00:00.000Z' })) };
  await w.do((a) => a.confirmSave());
  // 単位 B：確認の画面は開いたままにして、行のエラーを見せる（直すための画面なので、エラーでは閉じない）。追加は押せず、書かない
  assert.deepEqual([w.view().canSave, w.view().saveConfirm, w.runs.length], [false, true, 0]);
  assert.deepEqual(w.view().drafts[0].check.errors, [t('proplus.assist.error.changed')]);
});

test('取り消し：端末に書けなければ「取り消した」と出さない。次の答えには前の結果を出さない', async () => {
  const w = await answered();
  await w.save(w.view().drafts[0].draft.key);
  w.env.commitFails = true;
  w.state.nowMs += 1000;
  await w.do((a) => a.undo());
  assert.deepEqual([w.view().undone, w.view().canUndo, w.view().savedCount], [null, true, 1]);
  w.env.commitFails = false;
  w.state.nowMs += 1000;
  await w.do((a) => a.undo());
  assert.equal(w.view().undone.undone, 1);
  await w.do((a) => a.start('schedule_improve'));
  assert.equal(w.view().undone, null);
});

test('件数：一致の画面から別の用途のボタンを押した時も 1 押しを数える', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.start('place_link'));
  await w.do((a) => a.start('packing_missing'));
  assert.equal(w.tally()['button|4|packing_missing|offered'], 1);
});

test('件数の保存が失敗しても、画面は動く', async () => {
  const w = world({ consented: true, kvFails: true });
  await w.do((a) => a.submit('残り予算は？'));
  assert.equal(w.view().stage.at, 'local');
});

// ─── 件数の保存（W3） ─────────────────────────────────────────────────────────

test('件数：並べて呼んでも消えない・壊れていれば 0 から・全データの削除で消すキー', async () => {
  const kv = new Map([['ask_route_counts_v1', '{broken']]);
  const storage = loadExports(STORAGE, {
    'expo-sqlite/kv-store': { Storage: { getItemAsync: async (k) => { const v = kv.get(k) ?? null; await tick(); return v; }, setItemAsync: async (k, v) => { kv.set(k, v); } } },
    './ask-count-events-core': real.Counts, './ask-route-core': real.Route,
  });
  const one = { entry: 'button', layer: 4, id: 'note_tidy', result: 'offered' };
  await Promise.all([1, 2, 3].map(() => storage.recordAskCount(one, new Date(2026, 11, 31, 23))));
  assert.deepEqual(JSON.parse(kv.get(storage.ASK_COUNTS_KEY)), { '2026-12': { 'button|4|note_tidy|offered': 3 } });
  assert.ok(real.Registry.gateKvKeys({ snapshot: 's', state: 't', settings: 'u' }).includes(storage.ASK_COUNTS_KEY));
});

test('件数：端末の答えの 0 件・読めないだけ・検索の振り分け', () => {
  const local = (facts) => real.Counts.consultCount({ kind: 'local', layer: 2, answer: { rule: 'packing_left', facts } });
  assert.equal(local([{ kind: 'count', value: 0 }, { kind: 'not_registered' }]).result, 'empty');
  assert.equal(local([{ kind: 'count', value: 1 }]).result, 'answered');
  assert.equal(local([{ kind: 'unreadable' }]), null);
  assert.equal(local([{ kind: 'unreadable' }, { kind: 'none_upcoming' }]).result, 'empty');
  assert.deepEqual(real.Counts.searchCount({ kind: 'none' }), { entry: 'search', layer: 1, id: null, result: 'empty' });
  assert.equal(real.Counts.searchCount({ kind: 'prompt' }), null);
  assert.equal(real.Counts.searchCount({ kind: 'local', layer: 1, answer: { rule: null, hits: null, facts: [] } }), null);
  assert.equal(real.Counts.searchCount({ kind: 'local', layer: 2, answer: { rule: 'event_time', hits: {}, facts: [] } }).id, 'event_time');
});

test('検索：打つたびには数えない。行を開く時と離れる時で 1 回', async () => {
  const recorded = [];
  const args = { ready: true, state: seed(), term: '', history: { status: 'idle' } };
  let open = null;
  let hook = null;
  const state = { nowMs: NOW.getTime() };
  state.extendRequire = (map) => {
    hook = loadExports(SEARCH_HOOK, {
      ...map,
      '@/lib/proplus/ask-count-events-core': real.Counts,
      '@/lib/proplus/ask-count-storage': { recordAskCount: async (c) => { recorded.push(c.result); } },
      '@/lib/proplus/ask-route-core': real.Route,
    }, { Date: fakeDate(state) });
    return { probe: { useProbe: () => { open = hook.useAskSearchCount(args); return null; } } };
  };
  const m = mountScreen(PROBE, state);
  m.render();
  for (const term of ['ル', 'ルー', 'ルーブル']) { args.term = term; m.render(); }
  assert.deepEqual(recorded, []);
  open();
  open();
  m.focus();
  assert.deepEqual(recorded, ['answered']);
  args.term = 'zzzz';
  m.render();
  m.unmount();
  assert.deepEqual(recorded, ['answered', 'empty']);
});

test('検索：数える用意ができていない間は数えない', async () => {
  const recorded = [];
  const args = { ready: false, state: seed(), term: 'ルーブル', history: { status: 'idle' } };
  let open = null;
  let hook = null;
  const state = { nowMs: NOW.getTime() };
  state.extendRequire = (map) => {
    hook = loadExports(SEARCH_HOOK, {
      ...map,
      '@/lib/proplus/ask-count-events-core': real.Counts,
      '@/lib/proplus/ask-count-storage': { recordAskCount: async (c) => { recorded.push(c.result); } },
      '@/lib/proplus/ask-route-core': real.Route,
    }, { Date: fakeDate(state) });
    return { probe: { useProbe: () => { open = hook.useAskSearchCount(args); return null; } } };
  };
  const m = mountScreen(PROBE, state);
  m.render();
  open();
  m.unmount();
  assert.deepEqual(recorded, []);
});

// ─── 守り（監査の後） ────────────────────────────────────────────────────────

/** 照会などを途中で止めて、後から進める */
const hold = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };
/** 持ち物の案が 2 件の答え。どちらも選んでいない状態 */
async function twoRows() {
  const w = world({ consented: true });
  w.env.ask = async (req, key, mock) => {
    const r = await mock.askAssistant(req, key);
    const [first] = r.body.proposals;
    return { ...r, body: { ...r.body, proposals: [first, { ...first, title: `${first.title} 2` }] } };
  };
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  for (const row of w.view().drafts) if (row.draft.selected) await w.do((a) => a.toggle(row.draft.key));
  assert.equal(w.view().drafts.length, 2);
  return w;
}

test('「送る」の照会を待つ間に別の用途の確認へ移ったら、どちらも送らない', async () => {
  const w = world({ consented: true });
  const h = hold();
  w.env.quota = async (mock) => { await h.p; return mock.getQuota(); };
  await w.do((a) => a.start('packing_missing'));
  void w.view().send();
  await w.settle();
  await w.do((a) => a.reset());
  await w.do((a) => a.start('schedule_improve'));
  h.release();
  await w.settle();
  assert.deepEqual([w.sent.length, w.view().stage.at, w.view().stage.plan.use], [0, 'confirm', 'schedule_improve']);
});

test('振り分けを待つ間に旅行が変わったら、前の旅行の答えを出さない', async () => {
  const w = world({ consented: true });
  const pending = w.view().submit('残り予算は？');
  w.args.tripId = 2;
  w.m.render();
  await pending;
  await w.settle();
  assert.equal(w.view().stage.at, 'start');
});

test('書けない状態では保存の確認も保存もしない', async () => {
  const w = await answered();
  w.args.editable = false;
  await w.settle();
  await w.save(w.view().drafts[0].draft.key);
  assert.deepEqual([w.view().canSave, w.view().saveConfirm, w.runs.length], [false, false, 0]);
});

test('保存：押した後、書く前に書けない状態になったら書かない', async () => {
  const w = await answered();
  await w.do((a) => a.toggle(a.drafts[0].draft.key));
  await w.do((a) => a.askSave());
  w.env.deferSave = [];
  await w.do((a) => a.confirmSave());
  w.args.editable = false;
  await w.settle();
  const before = w.args.data;
  w.env.deferSave[0]();
  assert.equal(w.args.data, before);
  // 権利が在って書けないのは、保存の結果が不明の時。「契約が有効でない」と言わない
  assert.deepEqual([w.runs[0].ok, w.runs[0].errors], [false, [t('proplus.notes.saveUnknown')]]);
  w.args.editable = true;
  await w.settle();
  assert.deepEqual([w.view().canSave, w.view().saveConfirm], [true, false], '確認は閉じたまま');
});

test('保存の確認を開いた後に案を選び足したら、確認を閉じて保存しない', async () => {
  const w = await twoRows();
  await w.do((a) => a.toggle(a.drafts[0].draft.key));
  await w.do((a) => a.askSave());
  assert.equal(w.view().saveConfirm, true);
  await w.do((a) => a.toggle(a.drafts[1].draft.key));
  assert.equal(w.view().saveConfirm, false);
  w.state.nowMs += 1000;
  await w.do((a) => a.confirmSave());
  assert.equal(w.runs.length, 0);
});

test('保存の後に段や旅行を替えたら、前の答えの取り消しを出さない', async () => {
  for (const [name, change] of [
    ['最初へ戻る', async (w) => { await w.do((a) => a.reset()); }],
    ['旅行の切り替え', async (w) => { w.args.tripId = 2; await w.settle(); }],
  ]) {
    const w = await answered();
    await w.save(w.view().drafts[0].draft.key);
    assert.equal(w.view().canUndo, true, name);
    await change(w);
    assert.equal(w.view().canUndo, false, name);
    w.state.nowMs += 1000;
    await w.do((a) => a.undo());
    assert.equal(w.runs.length, 1, name);
  }
});

test('照会のやり直し：同意のファイルを読み直し、無ければ照会しない', async () => {
  const w = world({ consented: true });
  w.env.quota = reply('offline');
  await w.do((a) => a.start('packing_missing'));
  assert.equal(w.counts.quota, 1);
  await w.do((a) => a.retryQuota());
  assert.equal(w.counts.quota, 2, '同意があれば照会する');
  w.env.consented = false;
  await w.do((a) => a.retryQuota());
  assert.equal(w.counts.quota, 2);
  assert.equal(w.view().block, 'consent');
});

test('「送る」の直前にも同意のファイルを読み直す。無くなっていれば送らず、同意の画面を出す', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.start('packing_missing'));
  w.env.consented = false;
  await w.do((a) => a.send());
  assert.deepEqual([w.sent.length, w.view().consentOpen], [0, true]);
});

for (const [name, leave] of [
  ['画面を離れた', (w) => { w.m.unmount(); }],
  ['旅行が変わった', (w) => { w.args.tripId = 2; w.m.render(); }],
]) {
  test(`照会のやり直し：同意の読み取りを待つ間に${name}ら照会しない`, async () => {
    const w = world({ consented: true });
    w.env.quota = reply('offline');
    await w.do((a) => a.start('packing_missing'));
    const pending = w.view().retryQuota();
    leave(w);
    await pending;
    await tick();
    assert.equal(w.counts.quota, 1);
  });
}

test('形の合う成功の後は照会しない', async () => {
  const w = await answered();
  assert.equal(w.counts.quota, 1);
});

for (const [name, change] of [
  ['同意が消えた', (w) => { w.env.consented = false; }],
  ['全データの削除の途中', (w) => { w.args.deleteIncomplete = true; }],
  ['開いている旅行が削除の印に入った', (w) => { w.deleted.ids = new Set([1]); }],
  ['閲覧のみになった', (w) => { w.args.access = 'read_only'; }],
  ['権利が無くなった', (w) => { w.args.access = 'upsell'; }],
]) {
  test(`答えを待つ間に${name}ら、残りの取り直しをしない`, async () => {
    for (const result of [{ ok: false, code: 'offline' }, { ok: false, code: 'out_of_scope' }, { ok: false, code: 'need_more' }]) {
      const w = world({ consented: true });
      const h = hold();
      w.env.ask = async () => { await h.p; return result; };
      await w.do((a) => a.start('packing_missing'));
      void w.view().send();
      await w.settle();
      assert.equal(w.sent.length, 1);
      change(w);
      await w.settle();
      h.release();
      await w.settle();
      assert.equal(w.counts.quota, 1, result.code);
    }
  });
}

// ─── 静的 ────────────────────────────────────────────────────────────────────

const importsOf = (url) => [...readSource(url).matchAll(/^(?:import|export)\s+(type\s+)?[^;]*?from '([^']+)';/gms)];

test('静的：流れの core は通信・同意・kv・store・DB・保存の部品を読まない', () => {
  const values = importsOf(new URL('./assist-flow-core.ts', import.meta.url)).filter((m) => !m[1]).map((m) => m[2]).sort();
  assert.deepEqual(values, ['./ask-count-events-core', './ask-route-core', './assist-answer-core', './assist-read-core', './proplus-v2-core']);
  const all = importsOf(new URL('./assist-flow-core.ts', import.meta.url)).map((m) => m[2]);
  assert.equal(all.some((p) => /consent|gateway-client|kv-store|storage|store|\/db\/|apply/.test(p)), false, all.join());
});

test('静的：hook は保存の操作を作るだけ（store も端末のファイルも持たない・自分で apply しない）・ログに出さない', () => {
  const paths = importsOf(new URL('../../hooks/use-assistant.ts', import.meta.url)).filter((m) => !m[1]).map((m) => m[2]);
  assert.equal(paths.some((p) => /proplus-store'|stores\/proplus|use-apply-flow|use-proplus|expo-file-system|proplus-storage|\/db\//.test(p)), false, paths.join());
  assert.equal(/\.apply\(|flow\.run|useProPlusStore|console\./.test(stripComments(HOOK)), false);
});

test('中3：保存の結果が不明の間に送っても、案は捨てない（保存はできない）。閲覧のみの人には送らない', async () => {
  const w = world({ consented: true });
  w.args.editable = false;
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.equal(w.view().stage.at, 'answer');
  assert.ok(w.view().drafts.length > 0);
  assert.equal(w.view().canSave, false);
  const ro = world({ consented: true });
  ro.args.access = 'read_only';
  ro.args.editable = false;
  await ro.do((a) => a.start('packing_missing'));
  assert.equal(ro.view().offered, false);
  assert.equal(ro.view().stage.at, 'start');
});

// ─── 単位 B：直す・書けない理由・保存の途中・取り消しの直前の確かめ ──────────────

const addDraft = (key, o = {}) => ({ key, selected: true, reason: '', change: { kind: 'add_item', title: '傘', category: null }, ...o });
const noteDraft = { key: 'ai:1', selected: true, reason: '', change: { kind: 'add_note', fromNoteId: 'n1', title: '題', body: '本文' } };
const moveDraft = {
  key: 'ai:2', selected: true, reason: '',
  change: { kind: 'move_event', eventId: 'e1', before: { startsLocal: 'a', endsLocal: null }, after: { startsLocal: 'b', endsLocal: null }, baseUpdatedAt: AT },
};
const editing = (drafts, saveConfirm = true) => ({ ...real.Flow.ASSIST_FLOW_START, saveConfirm, stage: { at: 'answer', drafts } });

test('editDraft：確認が開いている時の、選んだ未保存の持ち物とメモの欄だけ。key と選びは変えない', () => {
  const { editDraft } = real.Flow;
  const s = editing([addDraft('ai:0'), noteDraft, moveDraft, addDraft('ai:3', { selected: false })]);
  const item = editDraft(s, 'ai:0', { title: '', category: '', body: '混ぜない' }).stage.drafts[0];
  assert.deepEqual(item, { key: 'ai:0', selected: true, reason: '', change: { kind: 'add_item', title: '', category: null } });
  assert.equal(editDraft(s, 'ai:0', { category: 'clothes' }).stage.drafts[0].change.category, 'clothes');
  assert.equal(editDraft(s, 'ai:0', { category: 'clothes' }).stage.drafts[0].change.title, '傘');
  const note = editDraft(s, 'ai:1', { body: '直した', category: 'clothes' }).stage.drafts[1];
  assert.deepEqual(note.change, { kind: 'add_note', fromNoteId: 'n1', title: '題', body: '直した' });
  assert.equal(editDraft(s, 'ai:2', { title: 'x' }), s, '予定の案は直せない');
  assert.equal(editDraft(s, 'ai:3', { title: 'x' }), s, '選んでいない案は直せない');
  assert.equal(editDraft(s, 'ai:9', { title: 'x' }), s);
  assert.equal(editDraft(s, 'ai:0', { title: 'x' }, new Set(['ai:0'])), s, '保存した案は直せない');
  const closed = editing([addDraft('ai:0')], false);
  assert.equal(editDraft(closed, 'ai:0', { title: 'x' }), closed, '確認の外では直せない');
});

test('書けない理由は、権利・読めない・旅行が無い・保存の結果が不明の順に 1 つ', () => {
  const { assistWriteBlock } = real.Flow;
  const ok = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, tripGone: false, saveUnknown: false, tripReady: true };
  assert.equal(assistWriteBlock(ok), null);
  const all = { ...ok, access: 'read_only', loadStatus: { status: 'blocked', reason: 'read_error' }, tripGone: true, saveUnknown: true, tripReady: false };
  assert.equal(assistWriteBlock(all), 'entitlement');
  assert.equal(assistWriteBlock({ ...all, access: 'full' }), 'unreadable');
  assert.equal(assistWriteBlock({ ...ok, loadStatus: { status: 'loading' } }), 'unreadable');
  assert.equal(assistWriteBlock({ ...ok, deleteIncomplete: true }), 'unreadable');
  assert.equal(assistWriteBlock({ ...ok, tripGone: true, saveUnknown: true }), 'tripGone');
  assert.equal(assistWriteBlock({ ...ok, saveUnknown: true, tripReady: false }), 'saveUnknown');
  assert.equal(assistWriteBlock({ ...ok, tripReady: false }), 'unreadable');
});

test('保存の確認で直した内容が保存される。題を空にしても確認は残り、直せば追加できる', async () => {
  const w = await answered();
  const key = w.view().drafts[0].draft.key;
  await w.do((a) => a.toggle(key));
  await w.do((a) => a.askSave());
  await w.do((a) => a.edit(key, { title: '' }));
  assert.deepEqual([w.view().saveConfirm, w.view().canSave, w.view().drafts[0].check.errors.length > 0], [true, false, true]);
  await w.do((a) => a.confirmSave());
  assert.equal(w.runs.length, 0, 'エラーが在ると書かない');
  await w.do((a) => a.cancelSave());
  await w.do((a) => a.askSave());
  assert.equal(w.view().saveConfirm, true, 'エラーのままでも開き直して直せる');
  await w.do((a) => a.edit(key, { title: '直した題' }));
  w.state.nowMs += 1000;
  await w.do((a) => { a.edit(key, { title: '直した題 2' }); a.confirmSave(); });
  assert.equal(w.args.data.listItems.at(-1).title, '直した題 2', '描き直す前に押しても、今の内容を保存する');
});

test('答えが替わった後の、前の描画からの直しは捨てる', async () => {
  const w = await answered();
  const key = w.view().drafts[0].draft.key;
  await w.do((a) => a.toggle(key));
  await w.do((a) => a.askSave());
  const old = w.view().edit;
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  await w.do((a) => a.toggle(key));
  await w.do((a) => a.askSave());
  const before = w.view().drafts[0].draft.change.title;
  await w.do(() => old(key, { title: '前の答えの直し' }));
  assert.equal(w.view().drafts[0].draft.change.title, before);
});

test('保存の途中は、案も段も動かさない。書く時に「内容が変わりました」にならない', async () => {
  const w = await answered();
  const key = w.view().drafts[0].draft.key;
  await w.do((a) => a.toggle(key));
  await w.do((a) => a.askSave());
  w.env.deferSave = [];
  await w.do((a) => a.confirmSave());
  w.args.saving = true;
  await w.settle();
  const { stage } = w.view();
  for (const act of [(a) => a.toggle(key), (a) => a.edit(key, { title: 'x' }), (a) => a.cancelSave(), (a) => a.reset(), (a) => a.start('packing_missing'), (a) => a.undo()]) {
    w.state.nowMs += 1000;
    await w.do(act);
  }
  assert.equal(w.view().stage, stage);
  assert.equal(w.view().saveConfirm, true);
  w.env.deferSave[0]();
  assert.deepEqual([w.runs.length, w.runs[0].ok, w.env.deferSave.length], [1, true, 1]);
});

for (const [name, change, key] of [
  ['権利が切れた', (w) => { w.args.access = 'read_only'; }, 'proplus.error.readOnly'],
  ['読み込めない', (w) => { w.args.loadStatus = { status: 'blocked', reason: 'read_error' }; }, 'proplus.ask.unreadable'],
  ['旅行が消えた', (w) => { w.deleted.ids = new Set([1]); }, 'proplus.error.tripGone'],
  ['保存の結果が不明', (w) => { w.args.editable = false; }, 'proplus.notes.saveUnknown'],
  ['旅行が替わった', (w) => { w.args.tripId = 2; }, 'proplus.assist.error.changed'],
]) {
  test(`保存の途中に${name}：書かず、その理由を言う（追加・取り消し）`, async () => {
    for (const undoing of [false, true]) {
      const w = await answered();
      const draft = w.view().drafts[0].draft.key;
      await w.do((a) => a.toggle(draft));
      await w.do((a) => a.askSave());
      if (undoing) {
        await w.do((a) => a.confirmSave());
        w.state.nowMs += 1000;
        w.env.deferSave = [];
        await w.do((a) => a.undo());
      } else {
        w.env.deferSave = [];
        await w.do((a) => a.confirmSave());
      }
      change(w);
      await w.settle();
      const before = w.args.data;
      w.env.deferSave[0]();
      assert.equal(w.args.data, before, String(undoing));
      assert.deepEqual(w.runs.at(-1).errors, [t(key)], String(undoing));
    }
  });
}

test('保存の途中に答えが届き直すことは無い。書けない間は取り消せず、押しても流さない', async () => {
  const w = await answered();
  await w.save(w.view().drafts[0].draft.key);
  w.args.editable = false;
  await w.settle();
  assert.deepEqual([w.view().canUndo, w.view().writeBlock, w.view().canAsk], [false, 'saveUnknown', false]);
  w.state.nowMs += 1000;
  await w.do((a) => a.undo());
  assert.equal(w.runs.length, 1);
});

test('終了した旅行でも、ほかの Pro+ の画面と同じく保存できる（断りの文は出ない）', async () => {
  const w = world({ consented: true });
  w.args.tripEnded = true;
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  await w.save(w.view().drafts[0].draft.key);
  assert.deepEqual([w.view().writeBlock, w.runs[0].ok, w.view().savedCount], [null, true, 1]);
});

test('保存していない選びが在る間は、離れる前に確かめる（名前の一致も）。保存した後の一致は確かめない', async () => {
  const w = world({ consented: true });
  await w.do((a) => a.start('place_link'));
  assert.equal(w.view().needsLeaveConfirm, false);
  const key = w.view().drafts[0].draft.key;
  await w.do((a) => a.toggle(key));
  assert.equal(w.view().needsLeaveConfirm, true);
  await w.do((a) => a.askSave());
  await w.do((a) => a.confirmSave());
  assert.equal(w.view().needsLeaveConfirm, false);
  assert.equal(w.view().drafts[0].draft.selected, false, '保存した案の選びは外す');
  await w.do((a) => a.toggle(key));
  assert.equal(w.view().drafts[0].draft.selected, false, '保存した案は選び直せない');
});

test('別の案の確認を開いたまま取り消したら、確認を閉じる（戻った案を足した一覧で開き直さない）', async () => {
  const w = await twoRows();
  const [first, second] = w.view().drafts.map((r) => r.draft.key);
  await w.do((a) => a.toggle(first));
  await w.do((a) => a.askSave());
  await w.do((a) => a.confirmSave());
  assert.equal(w.view().savedCount, 1);
  await w.do((a) => a.toggle(second));
  await w.do((a) => a.askSave());
  assert.equal(w.view().saveConfirm, true);
  w.state.nowMs += 1000;
  await w.do((a) => a.undo());
  assert.deepEqual([w.view().savedCount, w.view().saveConfirm], [0, false]);
});

test('「やめる」の後に届いた、送っていない失敗は「回数は減っていません」と言う', async () => {
  const w = world({ consented: true });
  let release;
  w.env.ask = () => new Promise((resolve) => { release = () => resolve({ ok: false, code: 'unknown', sent: false }); });
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => { void a.send(); });
  w.view().release();
  await w.settle();
  release();
  await w.settle();
  assert.deepEqual(w.view().notice, { kind: 'discarded', quota: 'unchanged' });
});

test('前の結果を失った後の「やめる」では、送っていない失敗でも「減っていない」と言わない', async () => {
  const w = world({ consented: true });
  w.env.ask = async () => ({ ok: false, code: 'offline' });
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.equal(w.view().stage.at, 'failed');
  let release;
  w.env.ask = () => new Promise((resolve) => { release = () => resolve({ ok: false, code: 'unknown', sent: false }); });
  await w.do((a) => { void a.send(); });
  w.view().release();
  await w.settle();
  release();
  await w.settle();
  assert.deepEqual(w.view().notice, { kind: 'discarded', quota: 'unsaid' });
});

test('H-X87：端末が同意の無さで止めた後の「もう一度」は、確認を経て同意の画面へ進む', async () => {
  const w = world({ consented: true });
  w.env.ask = () => { w.env.consented = false; return Promise.resolve({ ok: false, code: 'consent_required', sent: false }); };
  await w.do((a) => a.start('packing_missing'));
  await w.do((a) => a.send());
  assert.deepEqual([w.view().stage.at, w.view().stage.judgement.notice, w.view().stage.judgement.retry], ['failed', 'consent_missing', true]);
  await w.do((a) => a.send());
  assert.deepEqual([w.view().stage.at, w.view().consentOpen, w.sent.length], ['confirm', false, 1]);
  await w.do((a) => a.send());
  assert.deepEqual([w.view().consentOpen, w.sent.length], [true, 1]);
});
