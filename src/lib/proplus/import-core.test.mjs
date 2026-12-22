/**
 * PP-09-B B4：取り込みの下書きと 1 回の保存（`import-core.ts`）。設計書 pp09 §3-4・§4-1・§5-5・§10「保存」。
 * 期待はこのテストの中に独立に書く。「変わらない」の見本は、変わり得る欄を全部埋める。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, deepFreeze, seeded, V2 } from './proplus-v2-fixtures.mjs';

const I = await import('./import-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const F = await import('./screen-flow-core.ts');
const Screen = await import('./events-screen-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const ctx = () => ({ ...clock('2026-12-10T00:00:00.000Z'), t: tJa });

const G = 'https://www.google.com/maps/place/zzbakery/@48.85,2.35,17z';
const G2 = 'https://maps.app.goo.gl/AbC123';
const COORD = 'https://maps.apple.com/?q=zz&ll=48.85,2.35&place-id=I999';
const OUTSIDE = 'https://future.example/zz';

const FULL = {
  id: 'pl1', name: 'Bakery', lat: 48.85, lng: 2.35, coordSource: 'device_gps', applePlaceId: 'I123', memo: 'memo-x', tripId: 1,
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z', deletedAt: null,
};
function state(places = [FULL]) {
  return { ...V2.EMPTY_PROPLUS_STATE_V2, places, events: seeded().s.events };
}

const BASE = {
  title: '', kind: 'sightseeing', allDay: false, date: '2027-01-05', time: '10:00', endTime: '11:00', tz: 'Asia/Tokyo', placeId: 'stale', memo: 'stale',
};
const event = (over = {}) => ({ ...BASE, title: 'Lunch', allDay: true, time: '', endTime: '', placeId: null, memo: '', ...over });
const spot = (over = {}) => ({ mode: 'new', name: 'Cafe', mapUrl: G2, memo: '', ...over });
const draft = (key, over = {}) => ({ key, selected: true, place: spot(), event: event(), flags: [], lines: null, ...over });
const op = (drafts, tripRange) => I.buildImportOp({ tripId: 1, drafts, tripRange });
const run = (s, drafts, tripRange) => op(drafts, tripRange)(deepFreeze(s), ctx());
const problems = (d, over = {}) => I.importDraftProblems({ draft: d, otherDrafts: [], tripId: 1, events: [], tripRange: undefined, t: tJa, ...over });

// ─── 保存 ────────────────────────────────────────────────────────────────────────

test('20 件を 1 回で足す。予定の場所は place から決め、下書きの event.placeId は使わない', () => {
  const drafts = Array.from({ length: 20 }, (_, i) => draft(`k${i}`, {
    place: spot({ name: `S${i}` }), event: event({ title: `E${i}`, placeId: 'pl1' }),
  }));
  const r = run(state(), drafts);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { places: 20, events: 20, linksAdded: 0, linksKept: 0 });
  const added = r.state.places.slice(1);
  assert.equal(added.length, 20);
  const events = r.state.events.slice(1);
  assert.deepEqual(events.map((e) => e.placeId), added.map((p) => p.id));
  assert.deepEqual(events.map((e) => e.title), drafts.map((d) => d.event.title));
  assert.ok(events.every((e) => e.tripId === 1 && e.allDay && e.startsLocal === '2027-01-05' && e.endsLocal === null));
});

test('場所なしの予定は placeId が null・スポットだけは予定を足さない・選んでいない下書きは足さない', () => {
  const r = run(state(), [
    draft('a', { place: { mode: 'none' }, event: event({ placeId: 'pl1' }) }),
    draft('b', { event: null }),
    draft('c', { selected: false, place: spot({ name: 'no' }) }),
  ]);
  assert.deepEqual(r.value, { places: 1, events: 1, linksAdded: 0, linksKept: 0 });
  assert.equal(r.state.events.at(-1).placeId, null);
  assert.deepEqual(r.state.places.map((p) => p.name), ['Bakery', 'Cafe']);
});

test('選びが 0 件は失敗（保存しない）', () => {
  for (const drafts of [[], [draft('a', { selected: false })]]) {
    assert.deepEqual(run(state(), drafts), { ok: false, errors: [tJa('proplus.error.saveFailed')] });
  }
});

test('新しいスポットは座標・coordSource・applePlaceId が全部 null（座標入りの URL でも）。メモと旅行は入る', () => {
  const r = run(state([]), [draft('a', { place: spot({ mapUrl: COORD, memo: ' m ' }), event: null })]);
  const p = r.state.places[0];
  assert.deepEqual([p.lat, p.lng, p.coordSource, p.applePlaceId, p.memo, p.tripId, p.mapUrl], [null, null, null, null, 'm', 1, COORD]);
});

test('同じ名前とリンクの new は 1 つのスポットを共有する。名前かリンクが違えば別', () => {
  const r = run(state([]), [
    draft('a', { place: spot() }),
    draft('b', { place: spot({ name: ' Cafe ', mapUrl: ` ${G2} `, memo: 'later' }) }),
    draft('c', { place: spot({ mapUrl: G }) }),
    draft('d', { place: spot({ name: 'Other' }) }),
    draft('e', { place: spot({ mapUrl: null }) }),
    draft('f', { place: spot({ mapUrl: null }) }),
  ]);
  assert.equal(r.value.places, 4);
  const ids = r.state.events.slice(1).map((e) => e.placeId);
  assert.equal(ids[0], ids[1]);
  assert.equal(ids[4], ids[5]);
  assert.equal(new Set(ids).size, 4);
  assert.equal(r.state.places[0].memo, 'later');
});

test('形の違うリンクは、リンクなしのスポットと共有せずに失敗する', () => {
  const r = run(state([]), [draft('a', { place: spot({ mapUrl: null }) }), draft('b', { place: spot({ mapUrl: OUTSIDE }) })]);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.place.error.mapUrlInvalid')] });
});

test('今ある場所へリンクを足す：mapUrl と updatedAt だけが変わる', () => {
  const r = run(state(), [draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: G } })]);
  assert.deepEqual(r.value, { places: 0, events: 1, linksAdded: 1, linksKept: 0 });
  const p = r.state.places[0];
  assert.deepEqual(p, { ...FULL, mapUrl: G, updatedAt: p.updatedAt });
  assert.notEqual(p.updatedAt, FULL.updatedAt);
  assert.equal(r.state.events.at(-1).placeId, 'pl1');
});

test('別のリンク（開けない値でも）があれば変えず、数える。addMapUrl が null なら場所に触らない', () => {
  for (const mapUrl of [G2, OUTSIDE]) {
    const s = state([{ ...FULL, mapUrl }]);
    const r = run(s, [draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: G } })]);
    assert.deepEqual(r.value, { places: 0, events: 1, linksAdded: 0, linksKept: 1 });
    assert.equal(r.state.places[0], s.places[0]);
  }
  const s = state();
  const r = run(s, [draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: null } })]);
  assert.deepEqual(r.value, { places: 0, events: 1, linksAdded: 0, linksKept: 0 });
  assert.equal(r.state.places[0], s.places[0]);
});

test('2 つの下書きが同じ場所に当たる：先の 1 つだけが付き、予定は両方その場所', () => {
  const r = run(state(), [
    draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: G } }),
    draft('b', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: G2 }, event: event({ title: 'B' }) }),
  ]);
  assert.deepEqual(r.value, { places: 0, events: 2, linksAdded: 1, linksKept: 1 });
  assert.equal(r.state.places[0].mapUrl, G);
  assert.deepEqual(r.state.events.slice(1).map((e) => e.placeId), ['pl1', 'pl1']);
});

test('今ある場所が、違う旅行・旅行なし・削除済み・無い時は失敗（予定もリンクも無い下書きでも）', () => {
  const cases = [
    [{ ...FULL, tripId: 2 }], [{ ...FULL, tripId: null }], [{ ...FULL, deletedAt: '2026-11-03T00:00:00.000Z' }], [],
  ];
  for (const places of cases) {
    for (const over of [{ event: null }, {}]) {
      for (const addMapUrl of [null, G]) {
        const r = run(state(places), [draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl }, ...over })]);
        assert.deepEqual(r, { ok: false, errors: [tJa('proplus.error.placeNotFound')] });
      }
    }
  }
});

test('tripRange は予定の追加へ渡る（期間の外でも保存でき、同じ警告は 1 つ）', () => {
  const r = run(state([]), [draft('a'), draft('b')], { startDate: '2027-02-01', endDate: '2027-02-03' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, [tJa('proplus.event.warning.beforeTrip')]);
  assert.deepEqual(run(state([]), [draft('a')]).warnings, []);
});

// ─── engine を通す ────────────────────────────────────────────────────────────────

const L = C.makeNativeLayout('file:///doc/');
const NOW = Date.parse('2026-12-10T00:00:00.000Z');
function mkEngine(e) {
  let n = 0;
  return E.createProPlusEngine({
    io: e.io, kv: e.kv, layout: L, attachmentsEnabled: true, now: () => new Date(NOW), newId: () => `new-${++n}`, getT: () => tJa, hooks: {},
  });
}
async function loaded(access = 'full', setup = (e) => e.put(L.v2.main, JSON.stringify(state())), load = true) {
  const e = createFakeEnv();
  e.ctl.nowMs = NOW;
  setup(e);
  const engine = mkEngine(e);
  if (load) await engine.load();
  engine.setAccess(access);
  e.resetCount();
  return { e, engine };
}

const GOOD = () => [
  draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: G } }),
  draft('b'),
  draft('c', { place: spot({ name: 'Second' }) }),
];

test('途中の 1 件が失敗したら、engine の状態は同じ参照のまま・ファイルへ 1 回も書かない', async () => {
  const bad = [
    { place: spot({ name: '' }) },
    { event: event({ date: '' }) },
    { place: spot({ name: 'x'.repeat(61) }) },
    { place: { mode: 'existing', placeId: 'gone', addMapUrl: null } },
    { place: { mode: 'existing', placeId: 'pl1', addMapUrl: OUTSIDE } },
  ];
  for (const over of bad) {
    const { e, engine } = await loaded();
    const before = engine.getState().data;
    const drafts = GOOD();
    drafts.splice(2, 0, draft('x', over));
    const r = await engine.apply(op(drafts));
    assert.equal(r.ok, false, JSON.stringify(over));
    assert.ok(r.errors.length > 0);
    assert.equal(engine.getState().data, before);
    assert.equal(e.ctl.mut, 0);
  }
  const { e, engine } = await loaded();
  assert.equal((await engine.apply(op(GOOD()))).ok, true);
  assert.ok(e.ctl.mut > 0);
  assert.equal(engine.getState().data.events.length, 4);
});

const putMain = (e) => e.put(L.v2.main, JSON.stringify(state()));
const KINDS = {
  ok: () => loaded('full', putMain),
  empty: () => loaded('full', () => {}),
  invalid: () => loaded('full', (e) => e.put(L.v2.main, '{broken')),
  newer_version: () => loaded('full', (e) => e.put(L.v2.main, JSON.stringify({ ...state(), version: 9 }))),
  read_error: () => loaded('full', (e) => { putMain(e); e.ctl.failRead.add(L.v2.main); }),
  loading: () => loaded('full', putMain, false),
  saveUnknown: async () => {
    const h = await loaded('full', putMain);
    h.e.ctl.crashAt = { n: 1, mode: 'throw' };
    for (const p of [L.v2.main, L.v2.tmp, L.v2.bak]) h.e.ctl.failRead.add(p);
    await h.engine.apply(op([draft('z')]));
    assert.equal(h.engine.getState().saveUnknown, true);
    h.e.resetCount();
    return h;
  },
  deleteIncomplete: async () => {
    const h = await loaded('full', putMain);
    h.e.ctl.crashAt = { n: 2, mode: 'throw' };
    await h.engine.deleteAll({ confirmed: true });
    assert.equal(h.engine.getState().deleteIncomplete, true);
    h.e.resetCount();
    return h;
  },
};

test('権限 4 種 × 状態 8 種：書けるのは full × ok・empty だけ', async () => {
  let cells = 0;
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const [kind, make] of Object.entries(KINDS)) {
      const { e, engine } = await make();
      engine.setAccess(access);
      const before = engine.getState().data;
      const r = await engine.apply(op([draft('a')]));
      const allowed = access === 'full' && (kind === 'ok' || kind === 'empty');
      assert.equal(r.ok, allowed, `${access} × ${kind}`);
      if (!allowed) {
        assert.equal(engine.getState().data, before);
        assert.equal(e.ctl.mut, 0);
      }
      cells++;
    }
  }
  assert.equal(cells, 32);
});

test('旅行が消えていたら、requireTripId の確かめで保存の操作を呼ばない', async () => {
  for (const [trips, calls] of [[[{ id: 2 }], 0], [[{ id: 1 }], 1]]) {
    let applied = 0;
    const tools = {
      gate: F.createBusyGate(), deferral: F.createLeaveDeferral(), readTrips: async () => trips, isFocused: () => true,
      getStackIndex: () => 1, getFallback: () => '/proplus', back: () => {}, replace: () => {},
      fallbackError: 'f', unavailableError: 'u', setBusy: () => {}, setErrors: () => {}, setDeleting: () => {},
    };
    await F.runApplyFlow(F.buildApplyFlowDeps(tools, async () => { applied++; return { ok: true }; }, { leaveOnSuccess: true, requireTripId: 1 }));
    assert.equal(applied, calls);
  }
});

// ─── 検査 ────────────────────────────────────────────────────────────────────────

test('検査の文は、予定・場所の今の検査と同じ', () => {
  const r = problems(draft('a', { place: spot({ name: ' ', memo: 'm'.repeat(501), mapUrl: OUTSIDE }), event: event({ title: '', date: 'x' }) }));
  assert.deepEqual(r.errors, [
    tJa('proplus.place.error.nameRequired'), tJa('proplus.place.error.memoTooLong', { max: 500 }), tJa('proplus.place.error.mapUrlInvalid'),
    tJa('proplus.event.error.titleRequired'), tJa('proplus.event.error.dateFormat'),
  ]);
  assert.deepEqual(problems(draft('a')), { errors: [], warnings: [] });
  assert.deepEqual(problems(draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: OUTSIDE } })).errors, [tJa('proplus.place.error.mapUrlInvalid')]);
  assert.deepEqual(problems(draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: G } })).errors, []);
});

test('期間の外の警告', () => {
  const r = problems(draft('a'), { tripRange: { startDate: '2027-01-06', endDate: null } });
  assert.deepEqual(r, { errors: [], warnings: [tJa('proplus.event.warning.beforeTrip')] });
});

test('同じ予定：保存済みと、先にある選ばれた下書きとだけ。自分と後の下書きとは比べない', () => {
  const dup = [tJa('proplus.event.duplicate.title')];
  const saved = [{ ...seeded().s.events[0], tripId: 1, title: 'ＬＵＮＣＨ', startsLocal: '2027-01-05', tz: 'Asia/Tokyo', allDay: true }];
  const a = draft('a');
  const b = draft('b');
  assert.deepEqual(problems(a, { events: saved }).warnings, dup);
  assert.deepEqual(problems(a, { events: [{ ...saved[0], tripId: 2 }] }).warnings, []);
  assert.deepEqual(problems(a, { events: [{ ...saved[0], deletedAt: 'x' }] }).warnings, []);
  assert.deepEqual(problems(a, { otherDrafts: [a, b] }).warnings, []);
  assert.deepEqual(problems(b, { otherDrafts: [a, b] }).warnings, dup);
  assert.deepEqual(problems(b, { otherDrafts: [a] }).warnings, dup);
  assert.deepEqual(problems(b, { otherDrafts: [{ ...a, selected: false }, b] }).warnings, []);
  assert.deepEqual(problems(b, { otherDrafts: [{ ...a, event: null }, b] }).warnings, []);
  // 誤りのある下書きどうし（日付が空で題が同じ）は、同じ予定にしない
  const x = draft('x', { event: event({ date: '' }) });
  const y = draft('y', { event: event({ date: '' }) });
  assert.deepEqual(problems(y, { otherDrafts: [x, y] }).warnings, []);
  // 先の下書きに誤りがある間は、比べる相手にしない
  const long = draft('l', { event: event({ memo: 'm'.repeat(1001) }) });
  assert.deepEqual(problems(b, { otherDrafts: [long, b] }).warnings, []);
});

// ─── 下書き ──────────────────────────────────────────────────────────────────────

const link = { app: 'google', url: G2 };
const make = (entry, places = []) => I.linkDraft({ key: 'k', link, entry, eventBase: BASE, tripId: 1, places });

test('linkDraft：名前は空・予定はスケジュールから来た時だけ・時刻は空で終日', () => {
  assert.deepEqual(make('map'), { key: 'k', selected: true, place: { mode: 'new', name: '', mapUrl: G2, memo: '' }, event: null, flags: [], lines: null });
  assert.deepEqual(make('schedule').event, { ...BASE, title: '', memo: '', allDay: true, time: '', endTime: '', placeId: null });
  assert.equal(Screen.eventFormInput(make('schedule').event, 1).startsLocal, '2027-01-05');
});

test('linkDraft：同じリンクの場所があれば使う（違う旅行・削除済みは使わない）', () => {
  const same = { ...FULL, mapUrl: G2 };
  const d = make('schedule', [{ ...same, id: 'o', tripId: 2 }, { ...same, id: 'd', deletedAt: 'x' }, same]);
  assert.deepEqual(d.place, { mode: 'existing', placeId: 'pl1', addMapUrl: null });
  assert.equal(d.event.title, 'Bakery');
});

test('placesWithSameLink：形の違う URL では、リンクの無い場所に当たらない', () => {
  const places = [FULL, { ...FULL, id: 'n', mapUrl: null }, { ...FULL, id: 'o', mapUrl: OUTSIDE }, { ...FULL, id: 'g', mapUrl: G2 }];
  assert.deepEqual(I.placesWithSameLink(places, 1, OUTSIDE), []);
  assert.deepEqual(I.placesWithSameLink(places, 1, G2).map((p) => p.id), ['g']);
});

test('canOfferAddMapUrl は null と undefined だけ', () => {
  assert.deepEqual([undefined, null, '', OUTSIDE, G].map((mapUrl) => I.canOfferAddMapUrl({ mapUrl })), [true, true, false, false, false]);
});

test('名前は題へ追い掛ける（直した題は変えない）。時刻で終日が切り替わる', () => {
  let d = I.setImportName(make('schedule'), 'A');
  assert.equal(d.event.title, 'A');
  d = I.setImportName(d, 'AB');
  assert.equal(d.event.title, 'AB');
  d = I.setImportName({ ...d, event: { ...d.event, title: 'mine' } }, 'ABC');
  assert.deepEqual([d.place.name, d.event.title], ['ABC', 'mine']);
  d = I.setImportTime(d, '12:30');
  assert.deepEqual([d.event.time, d.event.allDay], ['12:30', false]);
  d = I.setImportTime(d, '');
  assert.deepEqual([d.event.time, d.event.allDay], ['', true]);
});

test('メモは予定がある時は予定へ、無ければスポットへ移る', () => {
  let d = I.setImportMemo(I.setImportName(make('map'), 'A'), 'm');
  assert.equal(d.place.memo, 'm');
  d = I.setImportEvent(d, BASE);
  assert.deepEqual([d.event.title, d.event.memo, d.place.memo, d.event.allDay, I.importMemo(d)], ['A', 'm', '', true, 'm']);
  d = I.setImportMemo(d, 'n');
  d = I.setImportEvent(d, null);
  assert.deepEqual([d.event, d.place.memo, I.importMemo(d)], [null, 'n', 'n']);
  const ex = make('map', [{ ...FULL, mapUrl: G2 }]);
  assert.equal(I.importMemo(ex), null);
  assert.equal(I.setImportEvent(ex, BASE, 'Bakery').event.title, 'Bakery');
});

test('今ある場所と新しいスポットの切り替え・保存する物があるか', () => {
  const places = [{ ...FULL, mapUrl: G2 }, { ...FULL, id: 'pl2', name: 'NoLink' }];
  const ex = make('schedule', places);
  const n = I.chooseImportPlace(ex, { kind: 'new' }, G2, places);
  assert.deepEqual([n.place, n.event.title], [{ mode: 'new', name: '', mapUrl: G2, memo: '' }, '']);
  const other = I.chooseImportPlace(ex, { kind: 'existing', place: places[1] }, G2, places);
  assert.deepEqual([other.place, other.event.title], [{ mode: 'existing', placeId: 'pl2', addMapUrl: G2 }, 'NoLink']);
  const typed = I.setImportMemo(I.setImportName(make('schedule'), 'A'), 'm');
  assert.equal(I.chooseImportPlace(typed, { kind: 'new' }, G2, places), typed);
  assert.equal(I.chooseImportPlace(ex, { kind: 'existing', place: places[0] }, G2, places), ex);
  assert.equal(I.importHasWork([make('map', places)]), false);
  assert.equal(I.importHasWork([I.chooseImportPlace(make('map', places), { kind: 'existing', place: places[1] }, G2, places)]), true);
  assert.equal(I.importHasWork([make('map')]), true);
  assert.equal(I.importHasWork([ex]), true);
  assert.equal(I.importHasWork([{ ...ex, selected: false }]), false);
});

// ─── 名前の候補 ───────────────────────────────────────────────────────────────────

test('nameCandidate：URL 以外の最初の行。URL の中と後ろは候補にしない', () => {
  const cases = [
    [`\n  店の名前  \n住所\n${G2}`, '店の名前'],
    [`${G2}\n店B`, '店B'],
    [`店C ${G}`, '店C'],
    [`店D（${G}）`, '店D'],
    [`場所: ${G2}日本語が続く`, '場所'],
    [`maps.app.goo.gl/abc\n店E`, '店E'],
    [`www.google.com/maps/place/zz\n（${G2}）\n---\n・`, null],
    [G, null],
    ['', null],
  ];
  for (const [text, want] of cases) assert.equal(I.nameCandidate(text), want, JSON.stringify(text));
});

test('nameCandidate：.length で 60 まで・絵文字の途中で切らない', () => {
  assert.equal(I.nameCandidate('あ'.repeat(70)), 'あ'.repeat(60));
  assert.equal(I.nameCandidate(`a${'😀'.repeat(40)}`), `a${'😀'.repeat(29)}`);
  const family = '👨‍👩‍👧';
  assert.equal(I.nameCandidate(`${'x'.repeat(57)}${family}`), 'x'.repeat(57));
  assert.equal(I.nameCandidate(`${'x'.repeat(57)}🇯🇵`), 'x'.repeat(57));
});

test('nameCandidate：長い入力でも遅くならない', () => {
  const started = Date.now();
  assert.equal(I.nameCandidate('a'.repeat(100_000)), 'a'.repeat(60));
  assert.equal(I.nameCandidate(`${' ('.repeat(50_000)}x ${G}`), `${' ('.repeat(50_000)}x`.trim().slice(0, 60).trim());
  assert.ok(Date.now() - started < 3000);
});

// ─── 静的 ────────────────────────────────────────────────────────────────────────

test('import-core は通信とログを持たない', () => {
  const src = fs.readFileSync(new URL('./import-core.ts', import.meta.url), 'utf8');
  for (const word of ['fetch', 'XMLHttpRequest', 'WebBrowser', 'getResolvedSharedPayloads', 'useIncomingShare', 'console.']) {
    assert.ok(!src.includes(word), word);
  }
});
