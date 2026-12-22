/**
 * 性質テスト：版 2 の全部の公開している操作について、「成功を返した状態は必ず保存して読み直せる
 * （`assertSerializableV2` を通る＝JSON にして `parseProPlusStateV2` に通すと ok で、読んだ結果が元と同じ値）」を、
 * 乱数の入力（NaN・Infinity・-0・2^60・空文字・巨大な文字列・型違いの値を含む）で固定する（W-12 の検品 A-3）。
 * 直す前は、`NaN` の旅行の id・文字でない `sourceItemId`・`mime`・`enabled` などで、成功した状態が保存の後に読めなくなった。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Attachments, deepFreeze, Lists, Notes, Reminders, rng, seeded, Store, V2 } from './proplus-v2-fixtures.mjs';

const W = await import('./proplus-watch-ops-core.ts');
const { setPlaceMapUrl } = await import('./place-map-url-core.ts');
const { parseMapLink } = await import('./map-link-core.ts');

const MAP_URLS = ['https://maps.apple/p/x', ' https://WWW.GOOGLE.COM/maps?q=1\n', 'https://x.example/a', 'https://www.google.com/maps/a b'];

const NUMS = [NaN, Infinity, -Infinity, -0, 0, 1, 2, -1, 1.5, 2 ** 60, 2 ** 53, 1e308, 5e-324, 80, 9999, 10080, 10081, 1024 * 1024 * 11];
const STRS = [
  '', ' ', 'a', 'Café', '😀', '😀'.repeat(41), 'x'.repeat(200), 'x'.repeat(100_000), '\ud800', '__proto__', 'constructor', 'ev1', 'pl1', 'nope',
  'attachments/a.pdf', 'attachments/../x', 'https://x.example/a', 'http://x.example', 'Europe/Paris', 'UTC', 'Mars/Base', '2026-12-21T09:00', '2026-13-01T09:00',
];
const OTHERS = [null, undefined, true, false, {}, [], () => 1, { type: 'event', eventId: 'ev1' }, { type: 'trip' }, { kind: 'x' }];

function makeGen(seed) {
  const rand = rng(seed);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const junk = () => { const r = rand(); return r < 0.4 ? pick(NUMS) : r < 0.8 ? pick(STRS) : pick(OTHERS); };
  /** 確率 p で良い値・そうでなければ乱数の値 */
  const good = (p, g) => (rand() < p ? g() : junk());
  return { rand, pick, junk, good };
}

/** 状態の中に -0 が無いか（`JSON.stringify(-0)` は "0"。操作が作らないことを確かめる） */
function hasNegZero(v) {
  if (typeof v === 'number') return Object.is(v, -0);
  if (Array.isArray(v)) return v.some(hasNegZero);
  if (v && typeof v === 'object') return Object.values(v).some(hasNegZero);
  return false;
}

const BASE = () => {
  const { s } = seeded();
  return { ...s, places: [...s.places, { ...s.places[0], id: 'pl2', name: 'Shop' }] };
};

function runFuzz(seed, steps) {
  const g = makeGen(seed);
  const { rand, pick, junk, good } = g;
  let n = 0;
  let uniq = 0;
  const ids = [];
  // 時計：ふつうは新しい id・たまに既にある id を返す（重複の拒否も試す）
  const c = {
    now: () => `2026-12-${String(1 + (n % 20)).padStart(2, '0')}T00:00:${String(n % 60).padStart(2, '0')}.000Z`,
    newId: () => { n++; const id = rand() < 0.04 && ids.length ? pick(ids) : `id-${n}`; ids.push(id); return id; },
    t: (k) => k,
  };
  let state = BASE();
  const stats = {};
  const liveIds = (key) => state[key].filter((r) => r.deletedAt === null).map((r) => r.id);
  const idOf = (key) => (rand() < 0.75 && liveIds(key).length ? pick(liveIds(key)) : good(0.1, () => 'zz'));
  const tripOf = () => good(0.85, () => pick([1, 1, 1, 2]));
  const ownerOf = () => {
    const t = rand();
    if (t < 0.3) return { type: 'trip', ...(rand() < 0.2 ? { extra: junk() } : {}) };
    if (t < 0.45) return { type: 'event', id: 'ev1', extra: junk() };
    if (t < 0.65) return { type: 'note', id: idOf('notes') };
    if (t < 0.85) return { type: 'listItem', id: idOf('listItems') };
    return junk();
  };
  const targetOf = () => {
    const t = rand();
    if (t < 0.3) return { type: 'none', extra: junk() };
    if (t < 0.6) return { type: 'event', eventId: 'ev1', extra: junk() };
    if (t < 0.85) return { type: 'listItem', listItemId: idOf('listItems') };
    return junk();
  };
  const triggerOf = () => {
    const t = rand();
    if (t < 0.4) return { kind: 'relative', offsetMinutes: good(0.8, () => pick([0, 30, 10080, -0])), extra: junk() };
    if (t < 0.9) return { kind: 'absolute', atLocal: good(0.8, () => '2026-12-21T09:00'), tz: good(0.8, () => pick(['UTC', 'Europe/Paris'])), extra: junk() };
    return junk();
  };
  const ops = {
    addNote: () => Notes.addNote(state, { tripId: tripOf(), eventId: good(0.5, () => pick([null, 'ev1'])), title: good(0.9, () => pick(['メモ', '😀', 'a'])), body: good(0.8, () => pick(['', '本文'])), pinned: good(0.7, () => rand() < 0.5) }, c),
    updateNote: () => Notes.updateNote(state, idOf('notes'), {
      ...(rand() < 0.5 ? { title: good(0.8, () => 'new') } : {}), ...(rand() < 0.5 ? { body: good(0.8, () => 'b') } : {}),
      ...(rand() < 0.3 ? { eventId: good(0.7, () => pick([null, 'ev1'])) } : {}), ...(rand() < 0.3 ? { pinned: good(0.7, () => true) } : {}),
    }, c),
    moveNote: () => Notes.moveNote(state, idOf('notes'), rand() < 0.3 ? null : good(0.2, () => idOf('notes')), c),
    deleteNote: () => Notes.deleteNote(state, idOf('notes'), c),
    addListItem: () => {
      const listKind = good(0.95, () => pick(['packing', 'shopping']));
      return Lists.addListItem(state, {
        listKind, tripId: good(0.93, () => (listKind === 'packing' ? pick([1, 2]) : pick([1, null]))), title: good(0.93, () => pick(['充電器', 'Milk'])),
        quantity: good(0.9, () => pick([null, 1, 5])), category: good(0.9, () => (listKind === 'packing' ? pick([null, 'clothes']) : pick([null, 'お菓子']))),
        phase: good(0.9, () => (listKind === 'packing' ? pick([null, 'before_departure']) : null)),
        placeId: good(0.9, () => pick([null, 'pl1', 'pl2'])), memo: good(0.9, () => pick(['', 'm'])), sourceItemId: good(0.85, () => pick([null, 'src'])),
      }, c);
    },
    updateListItem: () => Lists.updateListItem(state, idOf('listItems'), {
      ...(rand() < 0.5 ? { title: good(0.9, () => pick(['x', '😀'])) } : {}), ...(rand() < 0.4 ? { quantity: good(0.9, () => pick([null, 3])) } : {}),
      ...(rand() < 0.3 ? { placeId: good(0.9, () => pick([null, 'pl1'])) } : {}), ...(rand() < 0.3 ? { memo: good(0.9, () => 'm') } : {}),
      ...(rand() < 0.3 ? { category: good(0.9, () => null) } : {}), ...(rand() < 0.2 ? { phase: good(0.9, () => null) } : {}),
    }, c),
    setListItemChecked: () => Lists.setListItemChecked(state, idOf('listItems'), good(0.7, () => rand() < 0.5), c),
    moveListItem: () => Lists.moveListItem(state, idOf('listItems'), rand() < 0.3 ? null : good(0.2, () => idOf('listItems')), c),
    deleteListItem: () => Lists.deleteListItem(state, idOf('listItems'), c),
    copyPackingFromTrip: () => Lists.copyPackingFromTrip(state, good(0.7, () => pick([1, 2, 3])), good(0.7, () => pick([1, 2, 3])), c),
    addReminder: () => Reminders.addReminder(state, { tripId: tripOf(), target: targetOf(), title: good(0.9, () => pick(['集合', '😀'])), trigger: triggerOf(), ...(rand() < 0.4 ? { enabled: junk() } : {}) }, c),
    updateReminder: () => Reminders.updateReminder(state, idOf('reminders'), {
      ...(rand() < 0.4 ? { title: good(0.8, () => 'new') } : {}), ...(rand() < 0.3 ? { target: { type: 'none', extra: junk() } } : {}),
      ...(rand() < 0.3 ? { trigger: { kind: 'absolute', atLocal: good(0.8, () => '2026-12-22T09:00'), tz: 'UTC', extra: junk() } } : {}), ...(rand() < 0.3 ? { enabled: junk() } : {}),
    }, c),
    setReminderDone: () => Reminders.setReminderDone(state, idOf('reminders'), good(0.7, () => rand() < 0.5), c),
    deleteReminder: () => Reminders.deleteReminder(state, idOf('reminders'), c),
    addAttachment: () => {
      const kind = good(0.92, () => pick(['image', 'pdf', 'file', 'url']));
      const id = rand() < 0.3 ? good(0.85, () => `att-${n}`) : undefined;
      return Attachments.addAttachment(state, {
        ...(id !== undefined ? { id } : {}), tripId: good(0.92, () => 1), owner: rand() < 0.9 ? { type: 'trip', ...(rand() < 0.2 ? { extra: junk() } : {}) } : ownerOf(), kind,
        title: good(0.92, () => pick(['チケット', '😀'])),
        relPath: kind === 'url' ? good(0.1, () => null) : good(0.9, () => `attachments/${id ?? `f${++uniq}`}.pdf`),
        url: kind === 'url' ? good(0.9, () => 'https://x.example/a') : good(0.1, () => null),
        mime: good(0.3, () => pick([null, 'image/jpeg'])), byteSize: kind === 'url' ? null : good(0.9, () => pick([1, 1000, 2 ** 20])),
      }, c);
    },
    deleteAttachment: () => Attachments.deleteAttachment(state, idOf('attachments'), c),
    deleteEventV2: () => V2.deleteEventV2(state, rand() < 0.7 ? 'ev1' : junk(), c),
    deletePlaceV2: () => V2.deletePlaceV2(state, rand() < 0.5 ? pick(['pl1', 'pl2']) : junk(), c),
    reconcileWithRecordsV2: () => {
      const links = rand() < 0.5 ? [{ historyId: 1, placeId: 'pl1' }, { historyId: 2, placeId: 'pl2' }] : state.links;
      const r = V2.reconcileWithRecordsV2({ ...state, links }, new Set(rand() < 0.5 ? [1] : []), c);
      return { ok: true, state: r };
    },
    setPlaceMapUrl: () => setPlaceMapUrl(state, rand() < 0.75 ? pick(['pl1', 'pl2']) : junk(), rand() < 0.7 ? pick(MAP_URLS) : junk(), c),
    applyWatchOps: () => {
      const items = liveIds('listItems');
      const rems = liveIds('reminders');
      const mk = (i) => ({
        opId: `op${i}-${n}`, kind: good(0.9, () => pick(['check_list_item', 'uncheck_list_item', 'complete_reminder', 'uncomplete_reminder'])),
        targetId: rand() < 0.8 ? pick([...items, ...rems, 'x']) : junk(),
        at: good(0.7, () => pick(['2026-12-25T00:00:00Z', '2027-12-25T00:00:00.123+09:00', '2026-12-02T00:00:00.000Z', '2026-12-20T23:59:59-05:00'])), deviceId: pick(['watch-1', 'widget-2', junk()]),
      });
      return { ok: true, state: W.applyWatchOps(state, Array.from({ length: 1 + Math.floor(rand() * 4) }, (_, i) => mk(i)), 'full', '2026-12-10T00:00:00.000Z').state };
    },
  };
  const names = Object.keys(ops);
  for (let step = 0; step < steps; step++) {
    if (rand() < 0.02) state = BASE();
    const name = pick(names);
    deepFreeze(state); // 入力を書き換える実装は TypeError になる
    const before = JSON.stringify(state);
    let r;
    try {
      r = ops[name]();
    } catch (e) {
      assert.fail(`${name} が投げた（seed ${seed}・step ${step}）：${e && e.stack}`);
    }
    assert.equal(JSON.stringify(state), before, `${name} が入力の状態を変えた`);
    stats[name] ??= { ok: 0, ng: 0 };
    if (!r.ok) { stats[name].ng++; assert.ok(Array.isArray(r.issues) || Array.isArray(r.errors), name); continue; }
    stats[name].ok++;
    const check = V2.assertSerializableV2(r.state);
    const back = V2.parseProPlusStateV2(JSON.parse(JSON.stringify(r.state)));
    assert.ok(check.ok && back.ok, `${name} が保存して読み直せない状態を返した（seed ${seed}・step ${step}）：${JSON.stringify(check)}`);
    assert.ok(!hasNegZero(r.state.notes) && !hasNegZero(r.state.listItems) && !hasNegZero(r.state.reminders) && !hasNegZero(r.state.attachments), `${name}：-0 が状態に入った`);
    state = r.state;
  }
  return stats;
}

test('性質：全部の公開している操作で、成功を返した状態は必ず assertSerializableV2 を通り、保存して読み直せる（乱数 30 本 × 400 手）', () => {
  const total = {};
  for (let seed = 1; seed <= 30; seed++) {
    const stats = runFuzz(seed * 7919, 400);
    for (const [k, v] of Object.entries(stats)) { total[k] ??= { ok: 0, ng: 0 }; total[k].ok += v.ok; total[k].ng += v.ng; }
  }
  // 試した操作が空振りでないこと（どの操作も成功を十分な回数、失敗も試している）
  for (const [name, v] of Object.entries(total)) {
    assert.ok(v.ok >= 20, `${name} の成功が少ない：${JSON.stringify(v)}`);
    if (!['reconcileWithRecordsV2', 'applyWatchOps'].includes(name)) assert.ok(v.ng >= 20, `${name} の失敗が少ない：${JSON.stringify(v)}`);
  }
  assert.equal(Object.keys(total).length, 21, '試した操作の数');
});

test('性質：版 1 の操作（liftV1Op の addPlace・updatePlace・addEvent・updateEvent・setRecordPlace）の成功した状態も保存の直前の検査を通る（乱数）', () => {
  const g = makeGen(99);
  const { rand, pick } = g;
  // 版 1 の操作は入力の型を見ない（型違いは下の別のテストで、保存の直前の検査が止めることを確かめる）。ここは型の合った（文字列・数・null）入力の乱数\n  const junk = () => pick(STRS.filter((x) => x.length < 1000));
  const c = { now: () => '2026-12-02T00:00:00.000Z', newId: (() => { let n = 0; return () => `v1-${++n}`; })(), t: (k) => k };
  let state = BASE();
  let okCount = 0;
  let threw = 0;
  const str = () => pick(['', 'a', 'Café', '😀', 'x'.repeat(30), 'x'.repeat(300), '__proto__']);
  const placeIn = () => ({
    name: rand() < 0.8 ? pick(['Café', '😀', 'Shop']) : str(), lat: pick([null, 48.85, undefined, -0]), lng: pick([null, 2.35, undefined]),
    coordSource: pick([null, 'device_gps', undefined]), tripId: rand() < 0.8 ? 1 : pick([null, 2]), memo: pick(['', 'm', undefined, str()]),
    ...pick([{}, { mapUrl: null }, { mapUrl: MAP_URLS[0] }, { mapUrl: MAP_URLS[1] }, { mapUrl: MAP_URLS[2] }]),
  });
  const eventIn = () => ({ tripId: 1, title: rand() < 0.8 ? 'Lunch' : str(), startsLocal: rand() < 0.8 ? '2026-12-21T12:00' : str(), tz: rand() < 0.8 ? 'UTC' : str(), placeId: pick([null, 'pl1', undefined, 'nope']), memo: pick(['', 'm', undefined, str()]) });
  for (let step = 0; step < 1500; step++) {
    deepFreeze(state);
    const k = Math.floor(rand() * 5);
    let r;
    try {
      r = V2.liftV1Op(state, (v1) => (k === 0 ? Store.addPlace(v1, placeIn(), c, parseMapLink)
        : k === 1 ? Store.updatePlace(v1, rand() < 0.8 ? 'pl1' : 'nope', placeIn(), c, parseMapLink)
          : k === 2 ? Store.addEvent(v1, eventIn(), c)
            : k === 3 ? Store.updateEvent(v1, rand() < 0.8 ? 'ev1' : 'nope', eventIn(), c)
              : Store.setRecordPlace(v1, rand() < 0.8 ? 1 : Math.floor(rand() * 1000), rand() < 0.7 ? 'pl1' : 'nope', c)));
    } catch {
      // 版 1 の操作（`validatePlaceInput`・`validateEventInput`）は、文字列でない `memo` などの型違いの入力で投げる。版 1 は変えない（W-13 の store は、画面の型付きの入力だけを渡す）。
      // 投げた操作は状態を返さないので、保存の検査の対象にならない
      threw++;
      continue;
    }
    if (!r.ok) continue;
    okCount++;
    const check = V2.assertSerializableV2(r.state);
    assert.ok(check.ok, `版 1 の操作 ${k} の成功した状態が保存の検査を通らない（step ${step}）：${JSON.stringify(check)}`);
    state = r.state;
  }
  assert.ok(okCount > 300, `成功した版 1 の操作：${okCount}（投げたもの ${threw}）`);
});

test('版 1 の操作が通してしまう型違いの入力（記録の id・予定の旅行の id が NaN など）は、保存の直前の検査 assertSerializableV2 が止める（版 1 は変えない：W-13 の store が保存の前に通す）', () => {
  const c = { now: () => '2026-12-02T00:00:00.000Z', newId: () => 'x', t: (k) => k };
  const r = V2.liftV1Op(BASE(), (v1) => Store.setRecordPlace(v1, NaN, 'pl1', c));
  assert.equal(r.ok, true, '版 1 の setRecordPlace は historyId の型を見ない');
  assert.equal(V2.assertSerializableV2(r.state).ok, false, '成功した状態が、保存の検査で止まる');
  // 版 1 の addEvent は tripId の型を見ない（NaN・文字・null が通り、保存すると版 1 の検査 `typeof tripId === 'number'` で読めなくなる）
  for (const tripId of [NaN, Infinity, '1', null]) {
    const e = V2.liftV1Op(BASE(), (v1) => Store.addEvent(v1, { tripId, title: 'L', startsLocal: '2026-12-21T12:00', tz: 'UTC' }, c));
    assert.equal(e.ok, true, `版 1 の addEvent は tripId=${String(tripId)} を通す`);
    assert.equal(V2.assertSerializableV2(e.state).ok, false, `tripId=${String(tripId)} の状態は保存の検査で止まる`);
  }
});
