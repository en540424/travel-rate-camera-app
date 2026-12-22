/** PP-09-A：取り込みの画面の判断（設計書 pp09 §5-1・§5-5・§5-8・§10）。期待の値はこのテストの中に独立に書く */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const S = await import('./itinerary-screen-core.ts');
const R = await import('./itinerary-read-core.ts');
const D = await import('./itinerary-draft-core.ts');
const I = await import('./import-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const t = createTranslator(DICTIONARIES, 'ja');
const G = 'https://maps.app.goo.gl/AbC123';
const A = 'https://maps.apple.com/place?id=1';
const TRIP = { startDate: '2026-12-08', endDate: '2026-12-31' };
const DUP = t('proplus.event.duplicate.title');

const place = (id, o = {}) => ({
  id, name: o.name ?? `場所${id}`, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: o.tripId ?? 1,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null, mapUrl: o.mapUrl ?? null,
});
const ctxOf = (o = {}) => {
  const events = o.events ?? [];
  const places = o.places ?? [];
  return {
    tripId: 1, events, places, trip: TRIP, today: '2026-12-08',
    problemsOf: (draft, otherDrafts) => I.importDraftProblems({ draft, otherDrafts, tripId: 1, events, tripRange: TRIP, t }),
  };
};
/** 「12/10 10:00 羽田」の形の行を予定にした、中継の答え（模擬の中継と同じ形） */
const itemsOf = (lines, over = {}) => lines.flatMap((line, i) => {
  const m = /^(\d+)\/(\d+) (\d\d:\d\d) (.+)$/.exec(line);
  if (!m) return [];
  return [{ kind: 'other', title: m[4], year: 0, month: Number(m[1]), day: Number(m[2]), day_number: 0, date_line: i + 1, start: m[3], end: '', zone_text: '', zone_line: 0, zone: '', place: '', memo_from: 0, memo_to: 0, from: i + 1, to: i + 1, ...over }];
});
const answerOf = (lines, o = {}) => R.readItineraryResult({
  ok: true, body: { items: o.items ?? itemsOf(lines, o.over), more: o.more ?? false, last_line: o.lastLine === undefined ? lines.length : o.lastLine, quota: { text_remaining: 10 } }, quota: {},
}, lines.length, { lost: false });
const read = (screen, text, ctx, o = {}) => {
  const lines = D.splitItineraryText(text).lines;
  return S.receiveItineraryAnswer(screen, { answer: answerOf(lines, o), sentText: text, lines, deviceTz: 'Asia/Tokyo' }, ctx);
};
const TEXT = '12/10 10:00 羽田空港に集合\n12/10 12:30 寿司を食べる';
const held = (text = TEXT) => S.routeItineraryInput(S.ITINERARY_SCREEN_EMPTY, { kind: 'paste', text }, true).screen;
const reviewed = (text = TEXT, ctx = ctxOf(), o = {}) => read(held(text), text, ctx, o);
const viewOf = (screen, ctx = ctxOf()) => S.itineraryReviewView(screen, ctx, DUP);
const rows = (screen, ctx) => viewOf(screen, ctx).groups.flatMap((g) => g.rows);

test('対象の文：リンクが 1 つだけの短い文は今までどおり。旅程は対象', () => {
  for (const v of ['', '  ', 'https://example.com/a', G, `寿司A\n${G}`, `寿司A\n東京都中央区1-1\n${G}`, 'http://maps.google.com/?q=1 ここ']) {
    assert.equal(S.isItineraryText(v), false, JSON.stringify(v));
  }
  for (const v of [TEXT, '駅前で集合', `寿司A\n${G}\nそば\n${A}`, `${'行\n'.repeat(6)}${G}`, `${'あ'.repeat(300)}${G}`]) assert.equal(S.isItineraryText(v), true, JSON.stringify(v));
  assert.equal(S.isItineraryText(`${'行\n'.repeat(5)}${G}`), false, '6 行まで');
});

test('入力の行き先：入口を出し得ない時は全部そのまま「貼り付けて追加」へ', () => {
  for (const kind of ['type', 'paste']) {
    const out = S.routeItineraryInput(S.ITINERARY_SCREEN_EMPTY, { kind, text: TEXT }, false);
    assert.equal(out.screen, S.ITINERARY_SCREEN_EMPTY);
    assert.deepEqual(out.forward, { kind, text: TEXT });
  }
});

test('入力の行き先：対象の文は画面が持ち、「貼り付けて追加」の欄は空にする。対象でない文に替わったら返す', () => {
  const taken = S.routeItineraryInput(S.ITINERARY_SCREEN_EMPTY, { kind: 'paste', text: TEXT }, true);
  assert.equal(taken.screen.held, TEXT);
  assert.deepEqual(taken.forward, { kind: 'type', text: '' });
  const back = S.routeItineraryInput(taken.screen, { kind: 'type', text: '駅' }, false);
  assert.equal(back.screen.held, null);
  assert.deepEqual(back.forward, { kind: 'type', text: '駅' });
});

test('入力の行き先：持っている文の中のリンクだけの貼り付けは捨てる（1 回の貼り付けが分かれて届く）', () => {
  const s = held(`寿司A\n${G}\nそば\n${A}`);
  const out = S.routeItineraryInput(s, { kind: 'paste', text: G }, true);
  assert.equal(out.screen, s);
  assert.equal(out.forward, null);
});

test('リンクだけ登録する・使えないと分かった時は、持っている文を返す', () => {
  const s = held();
  assert.deepEqual(S.releaseItineraryText(s, 'link').forward, { kind: 'paste', text: TEXT });
  const typed = S.routeItineraryInput(S.ITINERARY_SCREEN_EMPTY, { kind: 'type', text: TEXT }, true).screen;
  assert.deepEqual(S.releaseItineraryText(typed, 'unavailable').forward, { kind: 'type', text: TEXT });
  assert.equal(S.releaseItineraryText(reviewed(), 'link').forward, null);
});

test('読み取りの欄：入口・権利・文の 3 つがそろう時だけ出す。押せるのは旅行を読めて送っていない時', () => {
  const base = { screen: held(), source: TEXT, entrance: 'ready', writable: true, reading: false, tripReady: true, remaining: 5, saving: false };
  const at = (o) => S.itineraryReadView({ ...base, ...o });
  assert.deepEqual([at({}).show, at({}).enabled, at({}).units], [true, true, 2]);
  for (const o of [{ writable: false }, { entrance: 'hidden' }, { source: null }]) assert.equal(at(o).show, false, JSON.stringify(o));
  assert.equal(at({ entrance: 'region' }).show, true, '地域は押すと理由を出す');
  for (const o of [{ reading: true }, { tripReady: false }, { saving: true }]) assert.deepEqual([at(o).show, at(o).enabled], [true, false], JSON.stringify(o));
  assert.equal(at({}).linksOnly, false);
  assert.equal(at({ screen: held(`店\n${G}\n${A}`) }).linksOnly, true);
  assert.equal(at({ screen: held(`店\n${G}\n${A}`), reading: true }).linksOnly, false);
});

test('§5-8 の表：中継の失敗と送る前の判断が、行ごとの文になる', () => {
  const failures = {
    consent_required: 'proplus.itinerary.error.update',
    offline: 'proplus.itinerary.error.offline',
    busy: 'proplus.itinerary.error.busy',
    rate_limited: 'proplus.itinerary.error.rateLimited',
    not_entitled: 'proplus.itinerary.error.proPlus',
    pending_link: 'proplus.itinerary.error.pendingLink',
    quota_exceeded: 'proplus.itinerary.error.quotaShort',
    input_too_long: 'proplus.itinerary.error.tooLongServer',
    no_items: 'proplus.itinerary.error.noItems',
    region_unavailable: 'proplus.itinerary.error.region',
    translation_rejected: 'proplus.itinerary.error.rejected',
    provider_error: 'proplus.itinerary.error.temporary',
    budget_stop: 'proplus.itinerary.error.unavailable',
    unconfigured: 'proplus.itinerary.error.unavailable',
    invalid_response: 'proplus.itinerary.error.resultLost',
    unknown: 'proplus.itinerary.error.unknown',
  };
  for (const [code, key] of Object.entries(failures)) {
    const j = R.judgeItineraryFailure(code, undefined, false);
    const view = S.itineraryNoticeView(j, { remaining: null, periodEnd: null });
    assert.equal(view.key, key, `${code} → ${j.notice}`);
  }
  // 処理済みのキーは、数えたかで分ける
  for (const [counted, key] of [[true, 'proplus.itinerary.error.resultLost'], [false, 'proplus.itinerary.error.notRead']]) {
    assert.equal(S.itineraryNoticeView(R.judgeItineraryFailure('already_processed', counted, false), { remaining: null, periodEnd: null }).key, key);
  }
  // 知らせの全部の種類に、13 言語の文がある
  for (const key of Object.values(S.ITINERARY_NOTICE_KEYS)) for (const lang of APP_LANGUAGES) assert.ok(DICTIONARIES[lang][key], `${lang} ${key}`);
});

test('知らせ：数字と道（やり直し・手で足す・復元）', () => {
  const view = (m, q = { remaining: 1, periodEnd: null }) => S.itineraryNoticeView({ retry: false, quota: 'unsaid', ...m }, q);
  assert.deepEqual(view({ notice: 'result_lost', retry: true }).params, { units: 2 });
  assert.equal(view({ notice: 'result_lost', retry: true }).retry, true);
  const short = view({ notice: 'quota_short' }, { remaining: 1, periodEnd: '2027-01-15T12:00:00.000Z' });
  assert.deepEqual([short.key, short.params], ['proplus.itinerary.error.quotaShortDate', { units: 2, month: 1, day: 15 }]);
  assert.equal(view({ notice: 'quota_short' }, { remaining: 1, periodEnd: 'x' }).key, 'proplus.itinerary.error.quotaShort');
  assert.deepEqual(view({ notice: 'too_long', chars: 2001, maxChars: 2000, issues: ['tooManyChars'] }).params, { count: 2001, max: 2000 });
  assert.equal(view({ notice: 'too_long', chars: 5, maxChars: 2000, issues: ['tooManyLines'] }).key, 'proplus.itinerary.error.tooManyLines');
  assert.equal(view({ notice: 'too_long' }).key, 'proplus.itinerary.error.tooLongServer');
  assert.equal(view({ notice: 'empty' }).manual, false);
  assert.equal(view({ notice: 'unavailable' }).manual, true);
  assert.equal(view({ notice: 'pro_plus' }).restore, true);
  assert.equal(view({ notice: 'offline' }).restore, false);
});

test('送る前：同意は欄を開く。止める時は理由。送る・何もしないは変えない', () => {
  const s = held();
  assert.equal(S.stopItineraryRead(s, { action: 'consent' }).consentOpen, true);
  assert.equal(S.stopItineraryRead(s, { action: 'send', lines: [] }), s);
  assert.equal(S.stopItineraryRead(s, { action: 'ignore' }), s);
  assert.equal(S.stopItineraryRead(s, { action: 'stop', notice: 'region' }).message.notice, 'region');
  assert.deepEqual(S.stopItineraryRead(s, { action: 'stop', notice: 'too_long', chars: 1, maxChars: 0, issues: ['tooManyChars'] }).message.issues, ['tooManyChars']);
});

test('答え：失敗は知らせだけ（文も下書きも残す）', () => {
  const s = reviewed();
  const typed = { ...s, held: '続き' };
  const out = S.receiveItineraryAnswer(typed, { answer: { ok: false, ...R.judgeItineraryFailure('offline', undefined, false) }, sentText: '続き', lines: ['続き'], deviceTz: 'Asia/Tokyo' }, ctxOf());
  assert.equal(out.held, '続き');
  assert.equal(out.review, s.review);
  assert.equal(out.message.notice, 'offline');
});

test('答え：成功したら送った文は欄から消す。送っている間に打ち替えた文は残す', () => {
  const s = reviewed();
  assert.equal(s.held, null);
  assert.equal(viewOf(s).count, 2);
  const lines = D.splitItineraryText(TEXT).lines;
  const changed = S.receiveItineraryAnswer({ ...held(), held: '打ち替えた文' }, { answer: answerOf(lines), sentText: TEXT, lines, deviceTz: 'Asia/Tokyo' }, ctxOf());
  assert.equal(changed.held, '打ち替えた文');
  // 下書きは送った行に対して作る
  assert.deepEqual(rows(changed).map((r) => r.title), ['羽田空港に集合', '寿司を食べる']);
});

test('一覧：日付ごと。時刻帯は行に持ち、元の行を全部持つ', () => {
  const v = viewOf(reviewed('12/11 09:00 朝食\n12/10 10:00 羽田'));
  assert.deepEqual(v.groups.map((g) => g.date), ['2026-12-10', '2026-12-11']);
  const [row] = v.groups[0].rows;
  assert.deepEqual([row.time, row.tz, row.sharedZone, row.selected], ['10:00', 'Asia/Tokyo', true, true]);
  assert.deepEqual(row.source, [{ line: 2, text: '12/10 10:00 羽田' }]);
});

test('追加：時刻帯を確かめるまで押せない。確かめると押せる。押すと下書きを返す', () => {
  const ctx = ctxOf();
  const s = reviewed();
  assert.deepEqual(viewOf(s).add.blocks, ['timeZoneUnconfirmed']);
  assert.equal(S.pressItineraryAdd(s, ctx).drafts, null);
  const ok = S.pressItineraryZoneOk(s, ctx);
  assert.equal(viewOf(ok).add.canAdd, true);
  assert.equal(S.pressItineraryAdd(ok, ctx).drafts.length, 2);
});

test('追加を押せる条件：書ける・送っていない・通るか直している途中', () => {
  const base = { writable: true, busy: false, reading: false, canAdd: true, editing: false };
  assert.equal(S.itineraryAddEnabled({ ...base, reading: true, editing: true }), false);
  assert.equal(S.itineraryAddEnabled(base), true);
  assert.equal(S.itineraryAddEnabled({ ...base, writable: false, editing: true }), false);
  assert.equal(S.itineraryAddEnabled({ ...base, busy: true }), false);
  assert.equal(S.itineraryAddEnabled({ ...base, canAdd: false }), false);
  assert.equal(S.itineraryAddEnabled({ ...base, canAdd: false, editing: true }), true);
});

test('選ぶ・外す：全部外すと追加は止まる', () => {
  const ctx = ctxOf();
  let s = S.pressItineraryZoneOk(reviewed(), ctx);
  for (const r of rows(s)) s = S.pressItinerarySelect(s, r.key, ctx);
  assert.deepEqual(viewOf(s).add.blocks, ['nothingSelected']);
  assert.equal(S.pressItineraryAdd(s, ctx).drafts, null);
});

test('直す：打っている間は下書きを変えない。追加を押すと反映してから確かめる', () => {
  const ctx = ctxOf();
  let s = S.pressItineraryZoneOk(reviewed(), ctx);
  const [first] = rows(s);
  s = S.toggleItineraryRow(s, first.key, ctx);
  const before = s.review;
  s = S.typeItineraryEdit(s, { title: '' });
  assert.equal(s.review, before);
  const pressed = S.pressItineraryAdd(s, ctx);
  assert.equal(pressed.drafts, null, '題が空の行がある');
  assert.equal(pressed.screen.editing, null);
  assert.deepEqual(viewOf(pressed.screen).add.blocks, ['rowErrors']);
  assert.equal(viewOf(pressed.screen).errorTitles.length, 1);
});

test('直す：終日は時刻を消し、時刻を入れると終日でなくなる。取り消しは下書きを変えない', () => {
  const ctx = ctxOf();
  let s = reviewed();
  s = S.toggleItineraryRow(s, rows(s)[0].key, ctx);
  s = S.typeItineraryEdit(s, { allDay: true });
  assert.deepEqual([s.editing.time, s.editing.endTime], ['', '']);
  s = S.typeItineraryEdit(s, { time: '11:00' });
  assert.equal(s.editing.allDay, false);
  const cancelled = S.cancelItineraryEdit(s);
  assert.equal(cancelled.editing, null);
  assert.equal(cancelled.review, s.review);
});

test('時刻帯：使えない名前は欄を残す。使える名前は付いて行く行に入る', () => {
  const ctx = ctxOf();
  let s = S.openItineraryZone(reviewed(), ctx);
  assert.equal(s.zoneInput, 'Asia/Tokyo');
  s = S.applyItineraryZone(S.typeItineraryZone(s, 'xx'), 'xx', ctx);
  assert.deepEqual([s.zoneInvalid, s.zoneInput], [true, 'xx']);
  s = S.applyItineraryZone(s, 'Europe/Paris', ctx);
  assert.deepEqual([s.zoneInvalid, s.zoneInput], [false, null]);
  assert.deepEqual([...new Set(rows(s).map((r) => r.tz))], ['Europe/Paris']);
});

test('保存済みと同じ予定は選ばず、相手を示す。警告の同じ文は重ねない', () => {
  const saved = { id: 'e', tripId: 1, kind: 'other', title: '羽田空港に集合', startsLocal: '2026-12-10T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '', createdAt: '', updatedAt: '', deletedAt: null };
  const ctx = ctxOf({ events: [saved] });
  const s = reviewed(TEXT, ctx);
  const [first] = rows(s, ctx);
  assert.deepEqual([first.selected, first.marks.includes('duplicate')], [false, true]);
  assert.deepEqual(first.partners, [{ title: '羽田空港に集合', start: '2026-12-10 10:00' }]);
  assert.equal(first.warnings.includes(DUP), false);
});

test('場所：消えた場所は外し、リンクが付いた場所へは足さない', () => {
  const draft = (p) => ({ key: 'a', place: p });
  const review = (p) => ({ drafts: [draft(p)] });
  const gone = S.syncItineraryPlaces(review({ mode: 'existing', placeId: 'p1', addMapUrl: G }), [], 1);
  assert.deepEqual(gone.drafts[0].place, { mode: 'none' });
  const linked = S.syncItineraryPlaces(review({ mode: 'existing', placeId: 'p1', addMapUrl: G }), [place('p1', { mapUrl: A })], 1);
  assert.equal(linked.drafts[0].place.addMapUrl, null);
  const other = S.syncItineraryPlaces(review({ mode: 'existing', placeId: 'p1', addMapUrl: G }), [place('p1', { tripId: 2 })], 1);
  assert.equal(other.drafts[0].place.mode, 'none', '別の旅行の場所は使わない');
  const same = review({ mode: 'existing', placeId: 'p1', addMapUrl: G });
  assert.equal(S.syncItineraryPlaces(same, [place('p1')], 1), same);
});

test('場所の選び：リンクが 1 つの時だけ初期値。別のリンクがある場所は知らせる。リンクはもう一度で外れる', () => {
  const buffer = { key: 'a', place: { mode: 'none' } };
  const places = [place('p1'), place('p2', { mapUrl: A })];
  const one = S.chooseItineraryPlace(buffer, { mode: 'existing', placeId: 'p1' }, { links: [G], places });
  assert.equal(one.place.addMapUrl, G);
  assert.equal(S.chooseItineraryPlace(buffer, { mode: 'new' }, { links: [G, A], places }).place.mapUrl, null);
  const linked = S.chooseItineraryPlace(buffer, { mode: 'existing', placeId: 'p2' }, { links: [G], places });
  assert.equal(linked.place.addMapUrl, null);
  assert.equal(S.itineraryPlaceOptions({ buffer: linked, links: [G], places, tripId: 1 }).otherLink, true);
  assert.equal(S.chooseItineraryLink(one, G).place.addMapUrl, null);
});

test('続き：続きの文は押した時だけ欄に入る。予定にしなかった行に、これから読む行は入れない', () => {
  const text = '12/10 10:00 羽田\n持ち物：傘\n12/11 09:00 朝食\n12/11 12:00 昼食';
  const lines = D.splitItineraryText(text).lines;
  const s = read(held(text), text, ctxOf(), { items: itemsOf(lines).slice(0, 2), more: true, lastLine: 3 });
  assert.equal(s.continuation.kind, 'continue');
  assert.equal(s.held, null, '自動では入れない');
  const unused = viewOf(s).unused.map((l) => l.text);
  assert.deepEqual(unused, ['持ち物：傘']);
  const loaded = S.loadItineraryContinuation(s);
  assert.equal(loaded.held, s.continuation.text);
  assert.ok(loaded.held.includes('昼食'));
});

test('続き：続きを作れない時は、残りの元の行を並べる', () => {
  const s = read(held(), TEXT, ctxOf(), { more: true, lastLine: null, items: itemsOf(D.splitItineraryText(TEXT).lines).slice(0, 1) });
  assert.equal(s.continuation.kind, 'unavailable');
  // 最後に読めた予定の行そのものから
  assert.deepEqual(s.remainder.map((l) => [l.line, l.text]), [[1, '12/10 10:00 羽田空港に集合'], [2, '12/10 12:30 寿司を食べる']]);
});

test('続き：欄の文を全部消しても、もう一度入れられる', () => {
  const text = `${TEXT}\n12/11 09:00 朝食`;
  const lines = D.splitItineraryText(text).lines;
  const s = read(held(text), text, ctxOf(), { items: itemsOf(lines).slice(0, 2), more: true, lastLine: 2 });
  assert.equal(S.itineraryCanLoadContinuation(s), true);
  const loaded = S.loadItineraryContinuation(s);
  assert.equal(S.itineraryCanLoadContinuation(loaded), false);
  const cleared = S.routeItineraryInput(loaded, { kind: 'type', text: '' }, true).screen;
  assert.equal(S.itineraryCanLoadContinuation(cleared), true);
  assert.equal(S.loadItineraryContinuation(cleared).held, loaded.held);
});

test('戻る時の確認：下書きがあれば「読み取った内容は残りません」。保存の途中は聞かない', () => {
  const s = reviewed();
  assert.deepEqual(S.itineraryLeaveGuard(s, false, false), { active: true, keys: { title: 'proplus.import.leave.title', body: 'proplus.import.leave.body' } });
  assert.equal(S.itineraryLeaveGuard(s, false, true).active, false);
  assert.equal(S.itineraryLeaveGuard(S.ITINERARY_SCREEN_EMPTY, false, false).active, false);
  assert.equal(S.itineraryLeaveGuard(held(), false, false).active, true);
  assert.equal(S.itineraryLeaveGuard(held(), false, true).active, false);
  assert.equal(S.itineraryLeaveGuard(S.ITINERARY_SCREEN_EMPTY, true, false).keys.title, 'proplus.import.discard.title');
});

test('辞書：取り込みの画面の文は 13 言語にあり、差し込みの名前が同じ', () => {
  const keys = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('proplus.itinerary.') || k === 'proplus.import.save' || k.startsWith('proplus.import.leave.'));
  assert.equal(keys.length, 78);
  const vars = (v) => [...new Set((typeof v === 'string' ? [v] : Object.values(v)).flatMap((x) => x.match(/\{\w+\}/g) ?? []))].sort();
  for (const lang of APP_LANGUAGES) for (const key of keys) {
    assert.ok(DICTIONARIES[lang][key], `${lang}: ${key}`);
    assert.deepEqual(vars(DICTIONARIES[lang][key]), vars(DICTIONARIES.ja[key]), `${lang}: ${key}`);
  }
});
