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
  title: '', kind: 'sightseeing', allDay: false, date: '2027-01-05', time: '10:00', endTime: '11:00', endDate: '', endsTz: '', tz: 'Asia/Tokyo', placeId: 'stale', memo: 'stale',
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
  assert.deepEqual(r.value, { places: 20, events: 20, linksAdded: 0 });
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
  assert.deepEqual(r.value, { places: 1, events: 1, linksAdded: 0 });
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
  assert.deepEqual(r.value, { places: 0, events: 1, linksAdded: 1 });
  const p = r.state.places[0];
  assert.deepEqual(p, { ...FULL, mapUrl: G, updatedAt: p.updatedAt });
  assert.notEqual(p.updatedAt, FULL.updatedAt);
  assert.equal(r.state.events.at(-1).placeId, 'pl1');
});

test('足そうとした場所に別のリンク（開けない値でも）があれば、全体が失敗。同じ URL なら成功で数えない。addMapUrl が null なら場所に触らない', () => {
  const add = (addMapUrl) => [draft('b'), draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl } })];
  for (const mapUrl of [G2, OUTSIDE]) {
    assert.deepEqual(run(state([{ ...FULL, mapUrl }]), add(G)), { ok: false, errors: [tJa('proplus.mapLink.kept')] });
  }
  for (const addMapUrl of [G, ` ${G} `]) {
    const s = state([{ ...FULL, mapUrl: G }]);
    const r = run(s, add(addMapUrl));
    assert.deepEqual(r.value, { places: 1, events: 2, linksAdded: 0 });
    assert.equal(r.state.places[0], s.places[0]);
  }
  const s = state([{ ...FULL, mapUrl: G2 }]);
  const r = run(s, add(null));
  assert.deepEqual(r.value, { places: 1, events: 2, linksAdded: 0 });
  assert.equal(r.state.places[0], s.places[0]);
});

test('2 つの下書きが同じ場所へ：同じリンクなら付くのは 1 回、違うリンクなら全体が失敗', () => {
  const two = (second) => [
    draft('a', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: G } }),
    draft('b', { place: { mode: 'existing', placeId: 'pl1', addMapUrl: second }, event: event({ title: 'B' }) }),
  ];
  const r = run(state(), two(G));
  assert.deepEqual(r.value, { places: 0, events: 2, linksAdded: 1 });
  assert.deepEqual(r.state.events.slice(1).map((e) => e.placeId), ['pl1', 'pl1']);
  assert.deepEqual(run(state(), two(G2)), { ok: false, errors: [tJa('proplus.mapLink.kept')] });
});

test('別のリンクで失敗した時は何も書かれず、今の場所の一覧から作り直した下書きで 2 回目が通る', async () => {
  const { e, engine } = await loaded('full', (env) => env.put(L.v2.main, JSON.stringify(state())));
  const eventBase = { title: '', kind: 'sightseeing', allDay: false, date: '2027-01-05', time: '10:00', endTime: '', endDate: '', endsTz: '', tz: 'Asia/Tokyo', placeId: null, memo: '' };
  const form = {
    ...I.openLinkForm({ link: { app: 'google', url: G2 }, entry: 'schedule', eventBase, tripId: 1, places: engine.getState().data.places }),
    placeChoice: { kind: 'existing', placeId: 'pl1' }, memo: 'keep',
  };
  const stale = I.linkFormDraft(form, { key: 'k', places: engine.getState().data.places });
  assert.equal(stale.place.addMapUrl, G2);
  // 画面が下書きを作った後で、場所に別のリンクが付く
  assert.equal((await engine.apply((s, c) => E.proPlusOps.setPlaceMapUrl(s, 'pl1', G, c))).ok, true);
  e.resetCount();
  const before = engine.getState().data;
  assert.deepEqual(await engine.apply(op([draft('n'), stale])), { ok: false, errors: [tJa('proplus.mapLink.kept')] });
  assert.equal(engine.getState().data, before);
  assert.equal(e.ctl.mut, 0);
  const fresh = I.linkFormDraft(form, { key: 'k', places: engine.getState().data.places });
  const r = await engine.apply(op([draft('n'), fresh]));
  assert.equal(r.ok, true);
  assert.equal(engine.getState().data.places[0].mapUrl, G);
  assert.deepEqual(engine.getState().data.events.at(-1).memo, 'keep');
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

// ─── 画面の入力（フォーム） ────────────────────────────────────────────────────────

const link = { app: 'google', url: G2 };
const PLACES = [{ ...FULL, mapUrl: G2 }, { ...FULL, id: 'pl2', name: 'NoLink' }, { ...FULL, id: 'pl3', name: 'Other', mapUrl: OUTSIDE }];
const open = (entry, places = []) => I.openLinkForm({ link, entry, eventBase: BASE, tripId: 1, places });
const toDraft = (form, places = PLACES) => I.linkFormDraft(form, { key: 'k', places });
const NEW = { kind: 'new' };
const existing = (placeId) => ({ kind: 'existing', placeId });

test('openLinkForm：入力は空・予定はスケジュールから来た時だけ・時刻は空', () => {
  const want = {
    link, useEvent: false, placeChoice: NEW, name: '', memo: '', title: null,
    date: '2027-01-05', time: '', endTime: '', endDate: '', endsTz: '', kind: 'sightseeing', tz: 'Asia/Tokyo',
  };
  assert.deepEqual(open('map'), want);
  assert.deepEqual(open('schedule'), { ...want, useEvent: true });
  assert.deepEqual(toDraft(open('map'), []), {
    key: 'k', selected: true, place: { mode: 'new', name: '', mapUrl: G2, memo: '' }, event: null, flags: [], lines: null,
  });
  assert.deepEqual(toDraft(open('schedule'), []).event, {
    title: '', kind: 'sightseeing', allDay: true, date: '2027-01-05', time: '', endTime: '', endDate: '', endsTz: '', tz: 'Asia/Tokyo', placeId: null, memo: '',
  });
});

test('openLinkForm：同じリンクの場所があれば選ぶ（違う旅行・削除済みは選ばない）', () => {
  const same = { ...FULL, mapUrl: G2 };
  const places = [{ ...same, id: 'o', tripId: 2 }, { ...same, id: 'd', deletedAt: 'x' }, same];
  const f = open('schedule', places);
  assert.deepEqual(f.placeChoice, existing('pl1'));
  assert.equal(I.linkFormTitle(f, places), 'Bakery');
  assert.equal(toDraft(f, places).event.title, 'Bakery');
});

test('placesWithSameLink：形の違う URL では、リンクの無い場所に当たらない', () => {
  const places = [FULL, { ...FULL, id: 'n', mapUrl: null }, { ...FULL, id: 'o', mapUrl: OUTSIDE }, { ...FULL, id: 'g', mapUrl: G2 }];
  assert.deepEqual(I.placesWithSameLink(places, 1, OUTSIDE), []);
  assert.deepEqual(I.placesWithSameLink(places, 1, G2).map((p) => p.id), ['g']);
});

test('canOfferAddMapUrl は null と undefined だけ。リンクのある場所・無い場所には addMapUrl を付けない', () => {
  assert.deepEqual([undefined, null, '', OUTSIDE, G].map((mapUrl) => I.canOfferAddMapUrl({ mapUrl })), [true, true, false, false, false]);
  const add = (placeId) => toDraft({ ...open('map'), placeChoice: existing(placeId) }).place.addMapUrl;
  assert.deepEqual(['pl1', 'pl2', 'pl3', 'gone'].map(add), [null, G2, null, null]);
});

test('題：直すまで名前に付いて行く。直した後は、名前が途中で同じになっても変わらない。空にしても名前は入り直さない', () => {
  let f = open('schedule');
  f = { ...f, name: '鮨' };
  assert.equal(I.linkFormTitle(f, []), '鮨');
  f = { ...f, title: '寿司' };
  for (const name of ['寿', '寿司', '寿司屋']) {
    f = { ...f, name };
    assert.equal(toDraft(f, []).event.title, '寿司');
  }
  f = { ...f, title: '' };
  assert.equal(I.linkFormTitle(f, []), '');
  assert.deepEqual(problems(toDraft(f, [])).errors, [tJa('proplus.event.error.titleRequired')]);
});

test('切り替えを何度行き来しても、入力は全部残る', () => {
  const typed = {
    ...open('schedule', PLACES), placeChoice: NEW, name: '寿司屋', memo: '予約', title: '昼の寿司',
    date: '2027-01-09', time: '12:00', endTime: '13:00', endDate: '', endsTz: '', kind: 'meal', tz: 'Europe/Paris',
  };
  const first = toDraft(typed);
  let f = typed;
  for (let i = 0; i < 3; i++) {
    for (const patch of [{ useEvent: false }, { placeChoice: existing('pl2') }, { useEvent: true }, { placeChoice: NEW }]) {
      f = { ...f, ...patch };
      toDraft(f);
    }
  }
  assert.deepEqual(f, typed);
  assert.deepEqual(toDraft(f), first);
  assert.deepEqual(first.event, {
    title: '昼の寿司', kind: 'meal', allDay: false, date: '2027-01-09', time: '12:00', endTime: '13:00', endDate: '', endsTz: '', tz: 'Europe/Paris', placeId: null, memo: '予約',
  });
  assert.deepEqual(first.place, { mode: 'new', name: '寿司屋', mapUrl: G2, memo: '' });
  assert.equal(toDraft({ ...typed, useEvent: false }).place.memo, '予約');
});

test('メモの欄は、今ある場所で予定なしの時だけ隠す', () => {
  const cases = [[true, NEW, true], [false, NEW, true], [true, existing('pl2'), true], [false, existing('pl2'), false]];
  for (const [useEvent, placeChoice, want] of cases) assert.equal(I.linkFormHasMemo({ ...open('map'), useEvent, placeChoice }), want);
});

test('開始と終了の時刻が両方空白だけなら終日。終了の時刻だけがある時は、時刻ありのまま渡す（黙って捨てない。H-X56）', () => {
  const e = toDraft({ ...open('schedule'), time: '  ', endTime: '  ' }, []).event;
  assert.deepEqual([e.allDay, e.time, e.endTime], [true, '', '']);
  assert.equal(Screen.eventFormInput(e, 1).startsLocal, '2027-01-05');
  const half = toDraft({ ...open('schedule'), time: '  ', endTime: '13:00' }, []).event;
  assert.deepEqual([half.allDay, half.time, half.endTime], [false, '', '13:00']);
  const timed = toDraft({ ...open('schedule'), time: ' 12:00 ', endTime: '13:00' }, []).event;
  assert.deepEqual([timed.allDay, timed.time, timed.endTime], [false, '12:00', '13:00']);
});

test('linkFormDirty：利用者の入力の 1 つずつで true、元へ戻せば false', () => {
  const initial = open('schedule', PLACES);
  assert.equal(I.linkFormDirty({ ...initial }, initial), false);
  const patches = {
    useEvent: false, placeChoice: NEW, name: 'a', memo: 'm', title: '', date: '2027-02-01', time: '10:00', endTime: '11:00', endDate: '2027-02-02', endsTz: 'Asia/Bangkok', kind: 'meal', tz: 'Europe/Paris',
  };
  for (const [k, v] of Object.entries(patches)) assert.equal(I.linkFormDirty({ ...initial, [k]: v }, initial), true, k);
  assert.equal(I.linkFormDirty({ ...initial, placeChoice: existing('pl2') }, initial), true);
  assert.equal(I.linkFormDirty({ ...initial, placeChoice: existing('pl1') }, initial), false);
  assert.equal(I.linkFormDirty({ ...initial, link: { app: 'google', url: G } }, initial), false);
});

test('保存する物があるか', () => {
  const none = open('map', PLACES);
  assert.equal(I.importHasWork([toDraft(none)]), false);
  assert.equal(I.importHasWork([toDraft({ ...none, placeChoice: existing('pl2') })]), true);
  assert.equal(I.importHasWork([toDraft({ ...none, placeChoice: NEW })]), true);
  assert.equal(I.importHasWork([toDraft({ ...none, useEvent: true })]), true);
  assert.equal(I.importHasWork([{ ...toDraft({ ...none, useEvent: true }), selected: false }]), false);
});

// ─── 共有・誤りの文・保存の知らせ ─────────────────────────────────────────────────

test('共有するスポットのメモは改行でつなぐ（同じ文は 1 回）。上限を超えたら失敗', () => {
  const d = (key, memo) => draft(key, { place: spot({ memo }) });
  const r = run(state([]), [d('a', ''), d('b', ' 一 '), d('c', '二'), d('e', '一')]);
  assert.equal(r.value.places, 1);
  assert.equal(r.state.places[0].memo, '一\n二');
  assert.deepEqual(run(state([]), [d('a', 'x'.repeat(300)), d('b', 'y'.repeat(300))]), {
    ok: false, errors: [tJa('proplus.place.error.memoTooLong', { max: 500 })],
  });
});

test('つないだメモの超過は、保存の前の検査で出る（選ばれた同じスポットの下書きだけ）', () => {
  const d = (key, memo, over = {}) => draft(key, { place: spot({ memo }), event: null, ...over });
  const long = [tJa('proplus.place.error.memoTooLong', { max: 500 })];
  const a = d('a', 'x'.repeat(300));
  const b = d('b', 'y'.repeat(300));
  for (const x of [a, b]) assert.deepEqual(problems(x, { otherDrafts: [a, b] }).errors, long);
  assert.deepEqual(problems(a, { otherDrafts: [a, { ...b, selected: false }] }).errors, []);
  assert.deepEqual(problems({ ...a, selected: false }, { otherDrafts: [b] }).errors, []);
  assert.deepEqual(problems(a, { otherDrafts: [a, d('c', 'y'.repeat(300), { place: spot({ name: 'Z', memo: 'y'.repeat(300) }) })] }).errors, []);
  assert.deepEqual(problems(a, { otherDrafts: [a, d('e', 'x'.repeat(300))] }).errors, []);
});

test('同じリンクは書き方が違っても 1 つのスポット', () => {
  const r = run(state([]), [draft('a'), draft('b', { place: spot({ mapUrl: 'HTTPS://MAPS.APP.GOO.GL/AbC123' }) })]);
  assert.equal(r.value.places, 1);
});

test('同じ誤りの文は 1 つにまとめる', () => {
  const r = problems(draft('a', { place: spot({ name: '' }), event: event({ title: '' }) }), { t: () => 'x' });
  assert.deepEqual(r.errors, ['x']);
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
    [`Cafe${G2}`, 'Cafe'],
    [`CafeHTTP://x.example/a`, 'Cafe'],
    [`comgooglemaps://?q=a\n店F`, '店F'],
    [`店G www.example.com ${G2}`, '店G'],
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
