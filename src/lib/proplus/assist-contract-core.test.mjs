/**
 * AI 相談の約束（PP-09 の U0）と見本の JSON の検証。
 * 実行：node --test src/lib/proplus/assist-contract-core.test.mjs（npm test に含まれる）
 *
 * `problems()` は見本の組を型・用途の表・上限と突き合わせる、試験の中だけの検査（本番の答えの検査は U6）。
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const c = await import('./assist-contract-core.ts');
const { CATEGORIES, isCategoryId } = await import('../../config/categories.ts');
const { PACKING_CATEGORIES, PROPLUS_LIMITS } = await import('../../config/proplus-limits.ts');
const { EVENT_KINDS } = await import('./trip-events-core.ts');
const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const sample = JSON.parse(fs.readFileSync(new URL('./assist-contract-sample.json', import.meta.url), 'utf8'));

const camel = (k) => k.replace(/_([a-z0-9])/g, (_, x) => x.toUpperCase());
const fromJsonRule = (rule) => Object.fromEntries(Object.entries(rule).map(([k, v]) => [camel(k), v]));

const S = 'string';
const N = 'number';
const B = 'boolean';
const ROW_SHAPES = {
  events: { n: N, title: S, kind: S, start: S, end: S, all_day: B, tz: S, place: S },
  items: { n: N, list: S, title: S, category: S, checked: B },
  places: { n: N, name: S },
  records: { n: N, memo: S },
};
const PROPOSAL_SHAPE = { kind: S, ref: N, ref2: N, title: S, date: S, start: S, end: S, category: S, text: S, reason: S };
/** 提案の種類ごとの、空であってはならない欄（使ってよい欄は約束の `ASSIST_PROPOSAL_FIELDS`） */
const PROPOSAL_REQUIRED = {
  add_item: ['title'], move_event: [], add_note: ['title', 'text'], link_place: [], set_category: ['category'],
};

const sameShape = (value, shape) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join() === Object.keys(shape).sort().join()
  && Object.entries(shape).every(([k, type]) => typeof value[k] === type);

/** 見つけた問題の名前の一覧。空なら合っている */
function problems(pair) {
  const found = new Set();
  const bad = (name) => found.add(name);
  const { request: q, answer: a, bytes } = pair;
  const strings = (list) => Array.isArray(list) && list.every((x) => typeof x === S);

  const top = ['use', 'lang', 'question', 'trip', 'events', 'items', 'places', 'note', 'records'];
  if (Object.keys(q).sort().join() !== [...top].sort().join()) return ['request.shape'];
  if (!c.ASSIST_USES.includes(q.use)) return ['request.use'];
  const limits = c.ASSIST_LIMITS[q.use];
  const rule = c.ASSIST_USE_RULES[q.use];
  if (!APP_LANGUAGES.includes(q.lang)) bad('request.lang');
  if (typeof q.question !== S) return ['request.shape'];
  const { regions, ...tripText } = q.trip;
  if (!sameShape(tripText, { start: S, end: S, today: S, tz: S, currency: S }) || !strings(regions)) return ['request.shape'];
  if (!sameShape(q.note, { title: S, body: S })) return ['request.shape'];
  for (const [section, shape] of Object.entries(ROW_SHAPES)) {
    if (!Array.isArray(q[section]) || !q[section].every((row) => sameShape(row, shape))) return ['request.shape'];
  }

  const filled = {
    question: q.question !== '',
    trip: Object.values(tripText).some((v) => v !== '') || regions.length > 0,
    events: q.events.length > 0,
    items: q.items.length > 0,
    places: q.places.length > 0,
    note: q.note.title !== '' || q.note.body !== '',
    records: q.records.length > 0,
  };
  for (const [section, has] of Object.entries(filled)) if (has && !rule.sections.includes(section)) bad('section.notAllowed');

  if (q.items.some((i) => !rule.itemLists.includes(i.list))) bad('row.list');
  if (rule.eventRows === 'without_place' && q.events.some((e) => e.place !== '')) bad('row.hasPlace');
  if (q.items.some((i) => !(i.category === '' || (i.list === 'packing' && PACKING_CATEGORIES.includes(i.category))))) bad('row.category');
  if (q.events.some((e) => !EVENT_KINDS.includes(e.kind))) bad('row.kind');
  const when = (allDay) => (allDay ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  if (q.events.some((e) => !when(e.all_day).test(e.start) || (e.end !== '' && !when(e.all_day).test(e.end)))) bad('row.time');

  const has = {
    question: filled.question,
    trip_dates: q.trip.start !== '' || q.trip.end !== '',
    regions: regions.length > 0,
    events: filled.events,
    places: filled.places,
    note_body: q.note.body !== '',
    records: filled.records,
  };
  if (!rule.needs.every((group) => group.some((need) => has[need]))) bad('needs');

  // 番号は区画をまたいで 1 からの通し
  const kindOf = new Map();
  let next = 1;
  for (const [section, kind] of [['events', 'event'], ['items', 'listItem'], ['places', 'place'], ['records', 'record']]) {
    for (const row of q[section]) {
      if (row.n !== next) bad('number.sequence');
      kindOf.set(row.n, kind);
      next += 1;
    }
  }

  const over = (value, max) => c.assistCharCount(value) > max;
  if (rule.sections.includes('trip') ? !/^\d{4}-\d{2}-\d{2}$/.test(q.trip.today) : q.trip.today !== '') bad('trip.today');
  if (![q.trip.tz, ...q.events.map((e) => e.tz)].every(c.assistIsTz)) bad('format.tz');
  if (!c.assistIsCurrency(q.trip.currency)) bad('format.currency');
  if (regions.length > limits.regions_max) bad('limit.regions');
  const sent = [q.question, ...Object.values(tripText), ...regions, q.note.title, q.note.body,
    ...Object.keys(ROW_SHAPES).flatMap((section) => q[section].flatMap((row) => Object.values(row).filter((v) => typeof v === S)))];
  if (sent.some((v) => c.assistStripInvisible(v) !== v)) bad('text.invisible');
  if (sent.some((v) => v !== '' && !c.assistHasVisible(v))) bad('text.blank');
  if (over(q.question, limits.question_max_chars)) bad('limit.question');
  for (const section of Object.keys(ROW_SHAPES)) if (q[section].length > limits[`${section}_max`]) bad('limit.count');
  const titles = [
    ...q.events.flatMap((e) => [e.title, e.place]), ...q.items.map((i) => i.title), ...q.places.map((p) => p.name),
    ...q.records.map((r) => r.memo), ...regions, q.note.title,
  ];
  if (titles.some((t) => over(t, limits.title_max_chars))) bad('limit.title');
  if (over(q.note.body, limits.note_max_chars)) bad('limit.note');
  if ([q.question, q.note.body, ...titles].some(c.assistHasUrl)) bad('request.url');
  const oneLine = [q.question, ...titles];
  if (oneLine.some((v) => /[\u0000-\u001f\u007f]/.test(v) || !v.isWellFormed())) bad('text.control');
  // メモの本文だけは改行（\n）を許す
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(q.note.body) || !q.note.body.isWellFormed()) bad('text.body');
  if (bytes !== c.assistBodyBytes(q)) bad('bytes.mismatch');
  if (c.assistBodyBytes(q) > limits.max_bytes) bad('limit.bytes');
  if (Buffer.byteLength(JSON.stringify(q)) > limits.body_max_bytes) bad('limit.body');

  // 答え
  if (!sameShape({ ...a, refs: 0, proposals: 0, quota: 0 }, { answer: S, refs: N, proposals: N, discarded: N, quota: N })) return ['answer.shape'];
  if (!Array.isArray(a.refs) || !Array.isArray(a.proposals)) return ['answer.shape'];
  if (Object.keys(a.quota).join() !== 'text_remaining') bad('answer.shape');
  if (a.quota.text_remaining !== null && !Number.isInteger(a.quota.text_remaining)) bad('answer.shape');
  if (!a.proposals.every((p) => sameShape(p, PROPOSAL_SHAPE))) return ['answer.shape'];
  if (!Number.isInteger(a.discarded) || a.discarded < 0) bad('answer.shape');
  if (over(a.answer, limits.answer_max_chars)) bad('limit.answer');
  if (a.refs.some((n) => !kindOf.has(n))) bad('number.outside');
  if (a.proposals.length > limits.proposals_max) bad('limit.proposals');
  const texts = [a.answer, ...a.proposals.flatMap((p) => [p.title, p.text, p.reason])];
  if (texts.some(c.assistHasUrl)) bad('answer.url');
  for (const p of a.proposals) {
    if (!rule.proposals.includes(p.kind)) {
      bad('proposal.kind');
      continue;
    }
    for (const [field, refKind] of [['ref', rule.ref], ['ref2', rule.ref2]]) {
      if (refKind === null ? p[field] !== 0 : kindOf.get(p[field]) !== refKind) bad('number.outside');
    }
    const categoryOk = p.category === '' ? rule.categoryMayBeEmpty : rule.proposalCategories.includes(p.category);
    if (!categoryOk) bad('proposal.category');
    if (PROPOSAL_REQUIRED[p.kind].some((f) => p[f] === '')) bad('proposal.empty');
    if (p.kind === 'move_event' && p.date === '' && p.start === '' && p.end === '') bad('proposal.empty');
    if (over(p.title, limits.proposal_title_max_chars)) bad('limit.proposalTitle');
    const used = c.ASSIST_PROPOSAL_FIELDS[p.kind];
    if (Object.keys(PROPOSAL_SHAPE).some((f) => f !== 'kind' && !used.includes(f) && p[f] !== '' && p[f] !== 0)) bad('proposal.extra');
    if (over(p.text, limits.text_max_chars)) bad('limit.text');
    if (over(p.reason, limits.reason_max_chars)) bad('limit.reason');
  }
  return [...found];
}

const pairOf = (use) => sample.pairs.find((p) => p.request.use === use);

// 組を足す時は末尾に足す（下の `pairOf` は用途ごとの最初の 1 組を壊して使う）
test('見本は 7 用途を全部持ち、型・用途の表・上限・bytes に合う', () => {
  assert.deepEqual([...new Set(sample.pairs.map((p) => p.request.use))].sort(), [...c.ASSIST_USES].sort());
  for (const pair of sample.pairs) assert.deepEqual(problems(pair), [], pair.request.use);
});

test('見本の limits・uses・categories・row_bytes はコードと一致する（両方向）', () => {
  assert.deepEqual(sample.limits, c.ASSIST_LIMITS);
  assert.deepEqual(Object.fromEntries(Object.entries(sample.uses).map(([u, r]) => [u, fromJsonRule(r)])), c.ASSIST_USE_RULES);
  assert.deepEqual(sample.categories, {
    packing: [...c.ASSIST_PACKING_CATEGORIES], record: [...c.ASSIST_RECORD_CATEGORIES], event_kinds: [...c.ASSIST_EVENT_KINDS],
  });
  assert.equal(sample.row_bytes, c.ASSIST_ROW_BYTES);
  assert.deepEqual(sample.proposal_fields, c.ASSIST_PROPOSAL_FIELDS);
  assert.deepEqual(sample.formats, {
    tz_max_chars: c.ASSIST_TZ_MAX_CHARS, tz_pattern: c.ASSIST_TZ_PATTERN, currency_pattern: c.ASSIST_CURRENCY_PATTERN,
    url_pattern: c.ASSIST_URL_PATTERN, link_mark_pattern: c.ASSIST_LINK_MARK_PATTERN,
  });
  assert.deepEqual(sample.invisible, { remove: c.ASSIST_REMOVE_RANGES, joiner: c.ASSIST_JOINER_RANGES, blank: c.ASSIST_BLANK_RANGES });
  assert.deepEqual(sample.output_estimate, {
    tokens_per_char: c.ASSIST_TOKENS_PER_CHAR, ascii_chars_per_token: c.ASSIST_ASCII_CHARS_PER_TOKEN,
    worst: Object.fromEntries(c.ASSIST_USES.map((u) => [u, c.assistWorstOutputTokens(u)])),
  });
});

test('分類の一覧は今のコードと一致する', () => {
  assert.deepEqual([...c.ASSIST_PACKING_CATEGORIES], [...PACKING_CATEGORIES]);
  assert.deepEqual([...c.ASSIST_RECORD_CATEGORIES], CATEGORIES.map((x) => x.id));
  assert.ok(c.ASSIST_RECORD_CATEGORIES.every(isCategoryId));
  assert.deepEqual([...c.ASSIST_EVENT_KINDS], [...EVENT_KINDS]);
});

test('上限どうしの関係', () => {
  assert.deepEqual(Object.keys(c.ASSIST_LIMITS), [...c.ASSIST_USES]);
  assert.deepEqual(Object.keys(c.ASSIST_USE_RULES), [...c.ASSIST_USES]);
  for (const use of c.ASSIST_USES) {
    const l = c.ASSIST_LIMITS[use];
    const rule = c.ASSIST_USE_RULES[use];
    assert.equal(l.max_input_tokens, l.prompt_reserve_tokens + l.max_bytes, use);
    assert.equal(l.units, null, use);
    assert.ok(l.timeout_ms < l.deadline_ms && l.min_remaining_ms < l.timeout_ms, use);
    for (const [section, key] of [['question', 'question_max_chars'], ['events', 'events_max'], ['items', 'items_max'],
      ['places', 'places_max'], ['records', 'records_max'], ['note', 'note_max_chars'], ['trip', 'regions_max']]) {
      assert.equal(l[key] > 0, rule.sections.includes(section), `${use}.${key}`);
    }
    assert.equal(l.proposals_max > 0, rule.proposals.length > 0, use);
    assert.equal(l.text_max_chars > 0, rule.proposals.includes('add_note'), use);
    assert.equal(l.proposal_title_max_chars > 0, rule.proposals.some((k) => c.ASSIST_PROPOSAL_FIELDS[k].includes('title')), use);
    assert.ok(l.proposal_title_max_chars <= PROPLUS_LIMITS.listItemTitleMax, use);
    assert.ok(rule.proposals.every((k) => c.ASSIST_PROPOSAL_KINDS.includes(k)), use);
    assert.ok(l.title_max_chars <= PROPLUS_LIMITS.listItemTitleMax && l.title_max_chars <= PROPLUS_LIMITS.noteTitleMax, use);
  }
  for (const [use, key] of [['record_category', 'records_max'], ['place_link', 'events_max']]) {
    assert.equal(c.ASSIST_LIMITS[use][key], 15);
    assert.equal(c.ASSIST_LIMITS[use].proposals_max, 15);
  }
});

test('出力の見積もり：1 文字 2.0 トークンで、どの用途も出力の上限に収まる', () => {
  assert.equal(c.ASSIST_TOKENS_PER_CHAR, 2);
  assert.equal(c.ASSIST_ASCII_CHARS_PER_TOKEN, 2);
  assert.deepEqual([c.ASSIST_LIMITS.packing_missing.proposals_max, c.ASSIST_LIMITS.packing_destination.proposals_max, c.ASSIST_LIMITS.schedule_improve.proposals_max], [7, 7, 8]);
  for (const use of c.ASSIST_USES) {
    assert.ok(c.assistWorstOutputTokens(use) <= c.ASSIST_LIMITS[use].max_output_tokens, `${use}: ${c.assistWorstOutputTokens(use)}`);
  }
  // 式は件数・字数・行の数の全部で増える
  const base = c.ASSIST_LIMITS.packing_missing;
  const worst = (patch) => c.assistWorstOutputTokens('packing_missing', { ...base, ...patch });
  assert.equal(worst({ answer_max_chars: base.answer_max_chars + 1 }) - worst({}), 2);
  assert.equal(worst({ proposal_title_max_chars: base.proposal_title_max_chars + 1 }) - worst({}), 2 * base.proposals_max);
  assert.equal(worst({ reason_max_chars: base.reason_max_chars + 1 }) - worst({}), 2 * base.proposals_max);
  assert.ok(worst({ proposals_max: 10 }) > base.max_output_tokens);
  assert.equal(worst({ items_max: base.items_max + 2 }) - worst({}), 3);
  const note = c.ASSIST_LIMITS.note_tidy;
  assert.equal(c.assistWorstOutputTokens('note_tidy', { ...note, text_max_chars: 1001 }) - c.assistWorstOutputTokens('note_tidy'), 2);
});

test('時刻帯と通貨の形', () => {
  for (const ok of ['', 'UTC', 'Europe/Paris', 'America/Argentina/Buenos_Aires', 'Etc/GMT+9']) assert.ok(c.assistIsTz(ok), ok);
  for (const ng of ['Europe/', '/Paris', 'Europe Paris', '+09:00', 'a'.repeat(65), 'Europe/Paris\n']) assert.equal(c.assistIsTz(ng), false, ng);
  assert.ok(c.assistIsTz('a'.repeat(64)));
  for (const ok of ['', 'JPY']) assert.ok(c.assistIsCurrency(ok), ok);
  for (const ng of ['jpy', 'JP', 'JPYY', 'JPY ']) assert.equal(c.assistIsCurrency(ng), false, ng);
});

test('見えない文字：除く物・残す物・見える文字があるか', () => {
  const removed = ['\u00ad', '\u061c', '\u200b', '\u200c', '\u200e', '\u200f', '\u202a', '\u202e', '\u2060', '\u2066', '\u2069', '\ufeff',
    '\u{e0001}', '\u{e0069}', '\u{e007f}'];
  for (const ch of removed) {
    assert.equal(c.assistStripInvisible(`a${ch}b`), 'ab', ch.codePointAt(0).toString(16));
    assert.equal(c.assistHasVisible(ch), false);
  }
  // 絵文字に要る ZWJ と異体字セレクタは残す
  for (const kept of ['👨\u200d👩\u200d👧', '❤\ufe0f', '葛\u{e0100}', 'a\nb c']) assert.equal(c.assistStripInvisible(kept), kept);
  for (const blank of ['', ' \u3000\n', '\u200d\ufe0f', '\u0301', '\u3164', '\u2800', '\u{e0100}']) assert.equal(c.assistHasVisible(blank), false, JSON.stringify(blank));
  for (const seen of ['a', 'あ', '🧤', ' . ']) assert.ok(c.assistHasVisible(seen), seen);
  for (const table of [c.ASSIST_REMOVE_RANGES, c.ASSIST_JOINER_RANGES, c.ASSIST_BLANK_RANGES]) {
    table.forEach(([from, to], i) => assert.ok(from <= to && (i === 0 || table[i - 1][1] < from), `${from}`));
  }
});

test('URL の判定：全角・間の見えない文字も当てる', () => {
  for (const url of ['http://a', 'HTTPS://a', 'ftp://a', 'www.example.com', 'ｗｗｗ．example', 'ｈｔｔｐ', 'a：／／b',
    'ht\u200btp', 'ww\u200dw.a', 'w\ufe0fww.a', 'ht\u{e0069}tp']) assert.ok(c.assistHasUrl(url), JSON.stringify(url));
  for (const text of ['', 'example.com', 'www', 'ht tp', '[link1]', '03-1234-5678']) assert.equal(c.assistHasUrl(text), false, text);
});

test('URL の印：作る形と読む形が合う', () => {
  const pattern = new RegExp(c.ASSIST_LINK_MARK_PATTERN, 'g');
  assert.deepEqual([...`a ${c.assistLinkMark(1)} b ${c.assistLinkMark(12)} [link0] [link]`.matchAll(pattern)].map((m) => Number(m[1])), [1, 12]);
  assert.equal(c.assistHasUrl(c.assistLinkMark(1)), false);
});

const emptyBody = () => ({
  use: 'trip_question', lang: 'ja', question: '', trip: { start: '', end: '', today: '', tz: '', currency: '', regions: [] },
  events: [], items: [], places: [], note: { title: '', body: '' }, records: [],
});

test('バイト数：use と lang を除く全部の文字の値＋行 1 件につき 16', () => {
  assert.equal(c.assistBodyBytes(emptyBody()), 0);
  assert.equal(c.assistBodyBytes({ ...emptyBody(), use: 'record_category', lang: 'zh-Hans' }), 0);
  // 欄を 1 つずつ埋める
  const one = (patch) => c.assistBodyBytes({ ...emptyBody(), ...patch });
  const trip = (patch) => one({ trip: { ...emptyBody().trip, ...patch } });
  assert.equal(one({ question: 'aé' }), 3);
  for (const key of ['start', 'end', 'today', 'tz', 'currency']) assert.equal(trip({ [key]: 'ab' }), 2, key);
  assert.equal(trip({ regions: ['ab', 'あ'] }), 5);
  assert.equal(one({ note: { title: 'ab', body: '' } }), 2);
  assert.equal(one({ note: { title: '', body: 'a\nb' } }), 3);
  const event = { n: 1, title: '', kind: '', start: '', end: '', all_day: true, tz: '', place: '' };
  assert.equal(one({ events: [event] }), 16);
  for (const key of ['title', 'kind', 'start', 'end', 'tz', 'place']) assert.equal(one({ events: [{ ...event, [key]: 'ab' }] }), 18, key);
  const item = { n: 1, list: '', title: '', category: '', checked: true };
  for (const key of ['list', 'title', 'category']) assert.equal(one({ items: [{ ...item, [key]: 'ab' }] }), 18, key);
  assert.equal(one({ places: [{ n: 1, name: 'ab' }] }), 18);
  assert.equal(one({ records: [{ n: 1, memo: 'ab' }, { n: 2, memo: '' }] }), 34);
});

test('バイト数：文字の幅は Buffer.byteLength と同じ（境目・絵文字・対でないサロゲート）', () => {
  const values = ['', 'A', '\u007f', '\u0080', '\u07ff', '\u0800', 'あ', '한', 'é', 'e\u0301', '🧤', '👨‍👩‍👧', '\ud800', '\udc00x', 'a\ud83d'];
  for (const v of values) assert.equal(c.assistBodyBytes({ ...emptyBody(), question: v }), Buffer.byteLength(v, 'utf8'), JSON.stringify(v));
});

test('文字数は NFC にした後のコードポイント', () => {
  assert.equal(c.assistCharCount('e\u0301'), 1);
  assert.equal(c.assistCharCount('🧤'), 1);
  assert.equal(c.assistCharCount('か\u3099き'), 2);
});

/** 見本を写して 1 か所だけ壊す。`bytes` は、bytes 自体を壊す時を除いて数え直す */
function broken(use, mutate, { keepBytes = false } = {}) {
  const pair = structuredClone(pairOf(use));
  mutate(pair.request, pair.answer, pair);
  if (!keepBytes) pair.bytes = c.assistBodyBytes(pair.request);
  return problems(pair);
}
const rows = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const proposalsOf = (answer, n) => { answer.proposals = rows(n, () => ({ ...answer.proposals[0] })); };

const BROKEN = [
  ['番号の外（答えの refs）', 'trip_question', (q, a) => { a.refs = [99]; }, 'number.outside'],
  ['番号の外（提案の ref）', 'schedule_improve', (q, a) => { a.proposals[0].ref = 99; }, 'number.outside'],
  ['種類の違う番号（ref2 が予定）', 'place_link', (q, a) => { a.proposals[0].ref2 = 2; }, 'number.outside'],
  ['使わない番号が 0 でない', 'packing_missing', (q, a) => { a.proposals[0].ref = 1; }, 'number.outside'],
  ['番号が飛ぶ', 'trip_question', (q) => { q.items[1].n = 5; }, 'number.sequence'],
  ['番号が重なる', 'record_category', (q) => { q.records[1].n = 1; }, 'number.sequence'],
  ['用途の外の区画（問い）', 'packing_missing', (q) => { q.question = 'x'; }, 'section.notAllowed'],
  ['用途の外の区画（旅行）', 'note_tidy', (q) => { q.trip.tz = 'Europe/Paris'; }, 'section.notAllowed'],
  ['用途の外の提案', 'trip_question', (q, a) => { a.proposals = [{ ...pairOf('schedule_improve').answer.proposals[0] }]; }, 'proposal.kind'],
  ['知らない用途', 'trip_question', (q) => { q.use = 'write_code'; }, 'request.use'],
  ['持ち物でない行', 'packing_missing', (q) => { q.items[0].list = 'shopping'; q.items[0].category = ''; }, 'row.list'],
  ['場所のある予定', 'place_link', (q) => { q.events[0].place = 'x'; }, 'row.hasPlace'],
  ['分類の外（持ち物の行）', 'trip_question', (q) => { q.items[0].category = 'food'; }, 'row.category'],
  ['分類の外（買い物の行は空だけ）', 'trip_question', (q) => { q.items[1].category = 'other'; }, 'row.category'],
  ['分類の外（add_item）', 'packing_missing', (q, a) => { a.proposals[0].category = 'food'; }, 'proposal.category'],
  ['分類の外（set_category）', 'record_category', (q, a) => { a.proposals[0].category = 'clothes'; }, 'proposal.category'],
  ['分類が空（set_category）', 'record_category', (q, a) => { a.proposals[0].category = ''; }, 'proposal.category'],
  ['予定の種類の外', 'schedule_improve', (q) => { q.events[0].kind = 'party'; }, 'row.kind'],
  ['終日の形の違い', 'trip_question', (q) => { q.events[0].start = '2026-12-28T10:00'; }, 'row.time'],
  ['要る物なし（日程・予定・地域）', 'packing_missing', (q, a) => {
    q.trip.start = ''; q.trip.end = ''; q.trip.regions = []; q.events = []; q.items.forEach((i, k) => { i.n = k + 1; }); a.refs = [];
  }, 'needs'],
  ['要る物なし（スポット）', 'place_link', (q, a) => { q.places = []; a.proposals = []; }, 'needs'],
  ['要る物なし（問い）', 'trip_question', (q) => { q.question = ''; }, 'needs'],
  ['要る物なし（本文）', 'note_tidy', (q) => { q.note.body = ''; }, 'needs'],
  ['件数の超え（予定）', 'schedule_improve', (q) => {
    q.events = rows(31, (n) => ({ ...q.events[1], n, title: 'a', tz: '' }));
  }, 'limit.count'],
  ['件数の超え（記録 16）', 'record_category', (q) => { q.records = rows(16, (n) => ({ n, memo: 'a' })); }, 'limit.count'],
  ['件数の超え（提案）', 'packing_missing', (q, a) => proposalsOf(a, 8), 'limit.proposals'],
  ['件数の超え（相談は提案 0）', 'trip_question', (q, a) => { a.proposals = [{ ...pairOf('packing_missing').answer.proposals[0] }]; }, 'limit.proposals'],
  ['問いが長い', 'trip_question', (q) => { q.question = 'a'.repeat(501); }, 'limit.question'],
  ['題が長い', 'trip_question', (q) => { q.items[0].title = 'a'.repeat(81); }, 'limit.title'],
  ['本文が長い', 'note_tidy', (q) => { q.note.body = 'a'.repeat(901); }, 'limit.note'],
  ['バイトの超え', 'note_tidy', (q) => { q.note.body = '🧤'.repeat(800); }, 'limit.bytes'],
  ['答えが長い', 'packing_missing', (q, a) => { a.answer = 'a'.repeat(201); }, 'limit.answer'],
  ['答えが長い（整理は 60）', 'note_tidy', (q, a) => { a.answer = 'a'.repeat(61); }, 'limit.answer'],
  ['理由が長い', 'packing_missing', (q, a) => { a.proposals[0].reason = 'a'.repeat(21); }, 'limit.reason'],
  ['整えた本文が長い', 'note_tidy', (q, a) => { a.proposals[0].text = 'a'.repeat(1001); }, 'limit.text'],
  ['URL', 'packing_missing', (q, a) => { a.answer = 'see http://example.com'; }, 'answer.url'],
  ['知らない言語', 'trip_question', (q) => { q.lang = 'xx'; }, 'request.lang'],
  ['HTTP の本文が大きい', 'record_category', (q) => { q.records = rows(1000, (n) => ({ n, memo: 'a' })); }, 'limit.body'],
  ['残りの欄の名前', 'trip_question', (q, a) => { a.quota.extra = 1; }, 'answer.shape'],
  ['残りの欄の型', 'trip_question', (q, a) => { a.quota.text_remaining = '1'; }, 'answer.shape'],
  ['提案の題が長い', 'packing_missing', (q, a) => { a.proposals[0].title = 'a'.repeat(c.ASSIST_LIMITS.packing_missing.proposal_title_max_chars + 1); }, 'limit.proposalTitle'],
  ['今日が無い', 'trip_question', (q) => { q.trip.today = ''; }, 'trip.today'],
  ['日付を使わない用途の今日', 'record_category', (q) => { q.trip.today = '2026-12-23'; }, 'trip.today'],
  ['時刻帯の形', 'trip_question', (q) => { q.trip.tz = 'Europe Paris'; }, 'format.tz'],
  ['予定の時刻帯の形', 'trip_question', (q) => { q.events[0].tz = 'a'.repeat(65); }, 'format.tz'],
  ['通貨の形', 'trip_question', (q) => { q.trip.currency = 'euro'; }, 'format.currency'],
  ['地域が多い', 'schedule_improve', (q) => { q.trip.regions = rows(21, () => 'a'); }, 'limit.regions'],
  ['見えない文字', 'trip_question', (q) => { q.items[0].title = 'a\u200bb'; }, 'text.invisible'],
  ['見える文字が無い', 'trip_question', (q) => { q.items[0].title = '\u3000'; }, 'text.blank'],
  ['送る本文の URL', 'note_tidy', (q) => { q.note.body = 'www.example.com'; }, 'request.url'],
  ['予定の題の URL', 'trip_question', (q) => { q.events[0].title = 'http://a'; }, 'request.url'],
  ['記録のメモの URL', 'record_category', (q) => { q.records[0].memo = 'www.a'; }, 'request.url'],
  ['捨てた数の型', 'trip_question', (q, a) => { a.discarded = -1; }, 'answer.shape'],
  ['捨てた数が無い', 'trip_question', (q, a) => { delete a.discarded; }, 'answer.shape'],
  ['題の改行', 'trip_question', (q) => { q.items[0].title = 'a\nb'; }, 'text.control'],
  ['本文の復帰', 'note_tidy', (q) => { q.note.body = 'a\r\nb'; }, 'text.body'],
  ['本文の壊れた文字', 'note_tidy', (q) => { q.note.body = 'a\ud800'; }, 'text.body'],
  ['送らない欄（id）', 'trip_question', (q) => { q.events[0].id = 'x'; }, 'request.shape'],
  ['欄が欠ける', 'trip_question', (q) => { delete q.question; }, 'request.shape'],
  ['提案の欄が欠ける', 'schedule_improve', (q, a) => { delete a.proposals[0].end; }, 'answer.shape'],
  ['使わない欄に値', 'place_link', (q, a) => { a.proposals[0].title = 'x'; }, 'proposal.extra'],
  ['要る欄が空', 'note_tidy', (q, a) => { a.proposals[0].text = ''; }, 'proposal.empty'],
  ['時刻の案が空', 'schedule_improve', (q, a) => { a.proposals[0].date = ''; a.proposals[0].start = ''; }, 'proposal.empty'],
];

test('壊した見本は、期待した問題として見つかる', () => {
  for (const [name, use, mutate, expected] of BROKEN) {
    const found = broken(use, mutate, { keepBytes: expected === 'request.shape' });
    assert.ok(found.includes(expected), `${name}: ${expected} が無い（${found.join(', ')}）`);
  }
});

test('bytes の違いが見つかる', () => {
  assert.deepEqual(broken('trip_question', (q, a, pair) => { pair.bytes += 1; }, { keepBytes: true }), ['bytes.mismatch']);
});
