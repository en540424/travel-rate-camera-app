/**
 * Pro+ 版 2 の検査・移行・データの有無・削除の整え（W-12。設計書 §5-2・INV-14・INV-15・INV-16・J-5）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, deepFreeze, rng, seeded, Store, V2 } from './proplus-v2-fixtures.mjs';

const T0 = '2026-11-21T10:00:00.000Z';
const place = (o = {}) => ({ id: 'p', name: 'x', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: 1, createdAt: T0, updatedAt: T0, deletedAt: null, ...o });
const event = (o = {}) => ({ id: 'e', tripId: 1, kind: 'other', title: 't', startsLocal: '2026-11-22T08:00', endsLocal: null, tz: 'UTC', allDay: false, placeId: null, memo: '', createdAt: T0, updatedAt: T0, deletedAt: null, ...o });

// ─── 版 1 の関数は今のまま ─────────────────────────────────────────────────────────

test('版 1：parseProPlusState・EMPTY_PROPLUS_STATE・版の定数は変わらない（今の保存を壊さない）', () => {
  assert.equal(Store.PROPLUS_STATE_VERSION, 1);
  assert.deepEqual(Store.EMPTY_PROPLUS_STATE, { version: 1, places: [], links: [], events: [] });
  assert.deepEqual(Store.parseProPlusState({ version: 2, places: [], links: [], events: [] }), { ok: false, reason: 'newer_version' });
  const ok = Store.parseProPlusState({ version: 1, places: [place()], links: [], events: [event()], extra: 1 });
  assert.equal(ok.ok, true);
  assert.deepEqual(Object.keys(ok.state).sort(), ['events', 'links', 'places', 'version']);
});

// ─── hasAnyProPlusData（INV-14） ─────────────────────────────────────────────────────

test('hasAnyProPlusData：版 1 の状態は今までと同じ結果（場所と予定の生きている行だけ）', () => {
  assert.equal(Store.hasAnyProPlusData(Store.EMPTY_PROPLUS_STATE), false);
  assert.equal(Store.hasAnyProPlusData({ ...Store.EMPTY_PROPLUS_STATE, places: [place()] }), true);
  assert.equal(Store.hasAnyProPlusData({ ...Store.EMPTY_PROPLUS_STATE, events: [event()] }), true);
  assert.equal(Store.hasAnyProPlusData({ ...Store.EMPTY_PROPLUS_STATE, places: [place({ deletedAt: T0 })], events: [event({ deletedAt: T0 })] }), false);
  // links は数えない（場所が要る）
  assert.equal(Store.hasAnyProPlusData({ ...Store.EMPTY_PROPLUS_STATE, links: [{ historyId: 1, placeId: 'p' }] }), false);
});

test('hasAnyProPlusData：版 2 の全種類（メモ・持ち物・買い物・リマインダー・添付）の生きている行で true、削除済みだけなら false', () => {
  const base = (o) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, ...o });
  const row = (extra = {}) => ({ id: 'r', createdAt: T0, updatedAt: T0, deletedAt: null, ...extra });
  for (const key of ['notes', 'listItems', 'reminders', 'attachments']) {
    assert.equal(Store.hasAnyProPlusData(base({ [key]: [row()] })), true, `${key} の生きている行`);
    assert.equal(Store.hasAnyProPlusData(base({ [key]: [row({ deletedAt: T0 })] })), false, `${key} の削除済みだけ`);
  }
  assert.equal(Store.hasAnyProPlusData(V2.EMPTY_PROPLUS_STATE_V2), false);
  // 持ち物だけを持つ人が失効しても 'upsell' にならない（getProPlusAccess の入力が true になる）
  assert.equal(Store.hasAnyProPlusData(base({ listItems: [row({ listKind: 'packing', tripId: 1 })] })), true);
});

// ─── 版 2 の検査 ────────────────────────────────────────────────────────────────────

test('parseProPlusStateV2：版の扱い（新しい版は newer_version・版 1 の中身と非数は invalid）', () => {
  assert.deepEqual(V2.parseProPlusStateV2({ version: 3, places: [], links: [], events: [] }), { ok: false, reason: 'newer_version' });
  assert.deepEqual(V2.parseProPlusStateV2({ version: 1, places: [], links: [], events: [] }), { ok: false, reason: 'invalid' });
  assert.deepEqual(V2.parseProPlusStateV2({ version: '2' }), { ok: false, reason: 'invalid' });
  assert.deepEqual(V2.parseProPlusStateV2(null), { ok: false, reason: 'invalid' });
  assert.deepEqual(V2.parseProPlusStateV2([]), { ok: false, reason: 'invalid' });
});

test('parseProPlusStateV2：版 1 から来た3配列の検査は版 1 と同じ強さ（同じ入力で同じ判定）', () => {
  const cases = [
    { places: 'x', links: [], events: [] },
    { places: [{ id: 1 }], links: [], events: [] },
    { places: [], links: [{ historyId: '1', placeId: 'p' }], events: [] },
    { places: [], links: [], events: [{ id: 'e', tripId: '1', startsLocal: 'x' }] },
    { places: [null], links: [], events: [] },
    { places: [{ id: 'p', name: 'n' }], links: [{ historyId: 1, placeId: 'p' }], events: [{ id: 'e', tripId: 1, startsLocal: '' }] },
    { places: [], links: [], events: [] },
    // 版 1 が見ない欄の欠け（updatedAt・deletedAt・kind・tz など）は通る＝v2 で厳しくしない
    { places: [{ id: 'p', name: 'n' }], links: [], events: [{ id: 'e', tripId: 1, startsLocal: 's' }] },
  ];
  for (const c of cases) {
    const v1 = Store.parseProPlusState({ version: 1, ...c }).ok;
    const v2 = V2.parseProPlusStateV2({ version: 2, ...c }).ok;
    assert.equal(v2, v1, JSON.stringify(c));
  }
});

test('parseProPlusStateV2：新しい4配列は無ければ空・配列でなければ invalid', () => {
  const r = V2.parseProPlusStateV2({ version: 2, places: [], links: [], events: [] });
  assert.equal(r.ok, true);
  assert.deepEqual([r.state.notes, r.state.listItems, r.state.reminders, r.state.attachments], [[], [], [], []]);
  for (const k of ['notes', 'listItems', 'reminders', 'attachments']) {
    assert.deepEqual(V2.parseProPlusStateV2({ version: 2, places: [], links: [], events: [], [k]: {} }), { ok: false, reason: 'invalid' }, k);
  }
});

test('parseProPlusStateV2：新しい4配列の行は必須の欄が欠けたら捨てずに invalid（1行でも）', () => {
  const note = { id: 'n', tripId: 1, title: 't', body: '', createdAt: T0 };
  const item = { id: 'i', listKind: 'packing', tripId: 1, title: 't', createdAt: T0 };
  const rem = { id: 'r', tripId: 1, title: 't', target: { type: 'none' }, trigger: { kind: 'absolute', atLocal: '2026-12-01T09:00', tz: 'UTC' }, createdAt: T0 };
  const att = { id: 'a', tripId: 1, owner: { type: 'trip' }, kind: 'url', title: 't', url: 'https://x.example', createdAt: T0 };
  const base = { version: 2, places: [], links: [], events: [] };
  const good = { notes: [note], listItems: [item], reminders: [rem], attachments: [att] };
  assert.equal(V2.parseProPlusStateV2({ ...base, ...good }).ok, true);
  const bad = {
    notes: [{ ...note, tripId: undefined }, { ...note, title: undefined }, { ...note, id: undefined }],
    listItems: [{ ...item, listKind: 'x' }, { ...item, tripId: null }, { ...item, title: 1 }],
    reminders: [{ ...rem, target: undefined }, { ...rem, trigger: { kind: 'relative' } }, { ...rem, tripId: 'a' }],
    attachments: [{ ...att, owner: { type: 'event' } }, { ...att, kind: 'zip' }, { ...att, tripId: null }],
  };
  for (const [k, rows] of Object.entries(bad)) {
    for (const row of rows) {
      assert.deepEqual(V2.parseProPlusStateV2({ ...base, ...good, [k]: [good[k][0], row] }), { ok: false, reason: 'invalid' }, `${k}: ${JSON.stringify(row)}`);
    }
  }
  // 買い物だけ tripId が null でよい
  assert.equal(V2.parseProPlusStateV2({ ...base, listItems: [{ ...item, listKind: 'shopping', tripId: null }] }).ok, true);
});

test('parseProPlusStateV2：欄の時刻（checkChangedAt・doneChangedAt）は必須にせず、読む時に補わない', () => {
  const r = V2.parseProPlusStateV2({
    version: 2, places: [], links: [], events: [],
    listItems: [{ id: 'i', listKind: 'packing', tripId: 1, title: 't', createdAt: T0 }],
    reminders: [{ id: 'r', tripId: 1, title: 't', target: { type: 'none' }, trigger: { kind: 'absolute', atLocal: '2026-12-01T09:00', tz: 'UTC' }, createdAt: T0 }],
  });
  assert.equal(r.ok, true);
  assert.equal('checkChangedAt' in r.state.listItems[0], false);
  assert.equal('doneChangedAt' in r.state.reminders[0], false);
  // 他の欄は既定値で補う
  assert.equal(r.state.listItems[0].checked, false);
  assert.equal(r.state.listItems[0].deletedAt, null);
  assert.equal(r.state.listItems[0].updatedAt, T0);
});

test('書いたものを読み直すと同じ（版 2 の全種類・欄の時刻つき）', () => {
  const c = clock();
  const { s } = seeded(c);
  let st = s;
  st = { ...st, notes: [{ id: 'n', tripId: 1, eventId: 'ev1', title: 't', body: 'b', pinned: true, sortKey: 2.5, createdAt: T0, updatedAt: T0, deletedAt: null }] };
  st = { ...st, listItems: [{ id: 'i', listKind: 'shopping', tripId: null, title: 'milk', quantity: 2, category: 'food', phase: null, checked: true, checkedAt: T0, checkChangedAt: T0, placeId: 'pl1', memo: 'm', sortKey: 1, sourceItemId: null, createdAt: T0, updatedAt: T0, deletedAt: null }] };
  st = { ...st, reminders: [{ id: 'r', tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: 'go', trigger: { kind: 'relative', offsetMinutes: 30 }, enabled: true, doneAt: null, doneChangedAt: null, createdAt: T0, updatedAt: T0, deletedAt: null }] };
  st = { ...st, attachments: [{ id: 'a', tripId: 1, owner: { type: 'note', id: 'n' }, kind: 'pdf', title: 'p', relPath: 'attachments/a.pdf', url: null, mime: 'application/pdf', byteSize: 10, createdAt: T0, updatedAt: T0, deletedAt: null }] };
  const back = V2.parseProPlusStateV2(JSON.parse(JSON.stringify(st)));
  assert.equal(back.ok, true);
  assert.deepEqual(back.state, st);
});

// ─── migrateV1toV2 と J-5 の往復 ─────────────────────────────────────────────────────

test('migrateV1toV2：3配列はそのまま・新しい4配列は空・入力は書き換えない', () => {
  const v1 = deepFreeze({ version: 1, places: [place()], links: [{ historyId: 3, placeId: 'p' }], events: [event()] });
  const v2 = V2.migrateV1toV2(v1);
  assert.equal(v2.version, 2);
  assert.deepEqual(v2.places, v1.places);
  assert.deepEqual(v2.links, v1.links);
  assert.deepEqual(v2.events, v1.events);
  assert.deepEqual([v2.notes, v2.listItems, v2.reminders, v2.attachments], [[], [], [], []]);
  assert.equal(Store.hasAnyProPlusData(v2), true);
  assert.equal(Store.hasAnyProPlusData(V2.migrateV1toV2(Store.EMPTY_PROPLUS_STATE)), false);
});

/** v1 の検査を通る状態を乱数で作る：余分な欄・任意の欄の欠け・検査が見ない欄の型違い・空の配列 */
function randomV1(rand) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const junk = () => pick([null, 'x', 7, true, { a: [1, { b: null }] }, [1, 2], '']);
  const n = (max) => Math.floor(rand() * (max + 1));
  const places = Array.from({ length: n(4) }, (_, i) => {
    const p = { id: `p${i}`, name: pick(['', 'パン屋', 'Café ☕', 'a'.repeat(5)]) };
    for (const k of ['lat', 'lng', 'memo', 'tripId', 'createdAt', 'updatedAt', 'deletedAt', 'coordSource', 'applePlaceId']) if (rand() < 0.5) p[k] = junk();
    if (rand() < 0.4) p.extraKey = junk();
    return p;
  });
  const links = Array.from({ length: n(4) }, (_, i) => {
    const l = { historyId: Math.floor(rand() * 1000) - 5, placeId: `p${i}` };
    if (rand() < 0.4) l.extra = junk();
    return l;
  });
  const events = Array.from({ length: n(4) }, (_, i) => {
    const e = { id: `e${i}`, tripId: Math.floor(rand() * 5), startsLocal: pick(['', '2026-01-01', 'zzz', '2026-12-20T09:00']) };
    for (const k of ['kind', 'title', 'endsLocal', 'tz', 'allDay', 'placeId', 'memo', 'createdAt', 'updatedAt', 'deletedAt']) if (rand() < 0.5) e[k] = junk();
    if (rand() < 0.4) e.extraKey = junk();
    return e;
  });
  return { version: 1, places, links, events };
}

test('J-5：v1 の検査を通る状態は、移行 → 保存の文字列 → v2 の検査で必ず ok・3配列が deepEqual（乱数 500 件）', () => {
  const rand = rng(20261203);
  let nonEmpty = 0;
  for (let i = 0; i < 500; i++) {
    const raw = randomV1(rand);
    const parsed = Store.parseProPlusState(raw);
    assert.equal(parsed.ok, true, `生成した状態は v1 の検査を通る：${JSON.stringify(raw)}`);
    deepFreeze(parsed.state);
    const v2 = V2.migrateV1toV2(parsed.state);
    const text = JSON.stringify(v2);
    const back = V2.parseProPlusStateV2(JSON.parse(text));
    assert.equal(back.ok, true, text);
    // JSON を通ると undefined は消え NaN は null になる。比べる相手は「移行前を JSON に通した値」
    const orig = JSON.parse(JSON.stringify(parsed.state));
    assert.deepEqual(back.state.places, orig.places);
    assert.deepEqual(back.state.links, orig.links);
    assert.deepEqual(back.state.events, orig.events);
    assert.deepEqual([back.state.notes, back.state.listItems, back.state.reminders, back.state.attachments], [[], [], [], []]);
    if (raw.places.length + raw.events.length) nonEmpty++;
  }
  assert.ok(nonEmpty > 100, '空でない状態も十分に試している');
});

test('J-5：今のテストの見本（場所・紐付け・予定）も往復で ok', () => {
  const c = clock();
  const ctx = { ...c, t: (k) => k };
  let s = Store.EMPTY_PROPLUS_STATE;
  s = Store.addPlace(s, { name: 'パン屋', lat: 48.85, lng: 2.35, coordSource: 'device_gps', tripId: 1 }, ctx).state;
  s = Store.setRecordPlace(s, 10, s.places[0].id, ctx).state;
  s = Store.addEvent(s, { tripId: 1, title: '朝食', startsLocal: '2026-11-22T08:00', tz: 'Europe/Paris', placeId: s.places[0].id }, ctx).state;
  const back = V2.parseProPlusStateV2(JSON.parse(JSON.stringify(V2.migrateV1toV2(s))));
  assert.equal(back.ok, true);
  assert.deepEqual([back.state.places, back.state.links, back.state.events], [s.places, s.links, s.events]);
});

// ─── 版 1 の操作を版 2 の状態に掛ける・削除の整え ─────────────────────────────────────────

test('liftV1Op：場所・予定の追加は版 1 の操作のまま動き、新しい4配列を保つ', () => {
  const { s, c } = seeded();
  const withNote = { ...s, notes: [{ id: 'n', tripId: 1, eventId: null, title: 't', body: '', pinned: false, sortKey: 1, createdAt: T0, updatedAt: T0, deletedAt: null }] };
  const ctx = { ...c, t: (k) => k };
  const r = V2.liftV1Op(withNote, (v1) => Store.addPlace(v1, { name: 'Shop', tripId: 1 }, ctx));
  assert.equal(r.ok, true);
  assert.equal(r.state.version, 2);
  assert.equal(r.state.places.length, 2);
  assert.deepEqual(r.state.notes, withNote.notes);
  const bad = V2.liftV1Op(withNote, (v1) => Store.addPlace(v1, { name: '' }, ctx));
  assert.equal(bad.ok, false);
});

test('deleteEventV2：メモは残して eventId だけ外す・その予定の添付は論理削除・リマインダーは残す・他の種類は変わらない', () => {
  const { s, c } = seeded();
  const st = {
    ...s,
    notes: [{ id: 'n', tripId: 1, eventId: 'ev1', title: 't', body: '', pinned: false, sortKey: 1, createdAt: T0, updatedAt: T0, deletedAt: null }],
    reminders: [{ id: 'r', tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: 'go', trigger: { kind: 'relative', offsetMinutes: 5 }, enabled: true, doneAt: null, createdAt: T0, updatedAt: T0, deletedAt: null }],
    attachments: [
      { id: 'a1', tripId: 1, owner: { type: 'event', id: 'ev1' }, kind: 'pdf', title: 'p', relPath: 'attachments/a1.pdf', url: null, mime: null, byteSize: 5, createdAt: T0, updatedAt: T0, deletedAt: null },
      { id: 'a2', tripId: 1, owner: { type: 'note', id: 'n' }, kind: 'url', title: 'u', relPath: null, url: 'https://x.example', mime: null, byteSize: null, createdAt: T0, updatedAt: T0, deletedAt: null },
    ],
  };
  deepFreeze(st);
  const r = V2.deleteEventV2(st, 'ev1', c);
  assert.equal(r.ok, true);
  assert.ok(r.state.events[0].deletedAt, '論理削除（行は残る）');
  assert.equal(r.state.events.length, 1);
  assert.equal(r.state.notes[0].eventId, null);
  assert.equal(r.state.notes[0].deletedAt, null, 'メモは残る');
  assert.equal(r.state.reminders[0].deletedAt, null, 'リマインダーの行は残る');
  assert.ok(r.state.attachments.find((a) => a.id === 'a1').deletedAt, '予定の添付は論理削除');
  assert.equal(r.state.attachments.find((a) => a.id === 'a2').deletedAt, null, 'メモの添付は残る');
  assert.deepEqual(r.value.removedAttachmentPaths, ['attachments/a1.pdf']);
  assert.equal(V2.deleteEventV2(r.state, 'ev1', c).ok, false, '二重削除は不可');
});

test('deletePlaceV2：記録の紐付け・予定の場所・持ち物/買い物の場所を外す', () => {
  const { s, c } = seeded();
  const st = {
    ...s,
    links: [{ historyId: 1, placeId: 'pl1' }, { historyId: 2, placeId: 'other' }],
    events: [{ ...s.events[0], placeId: 'pl1' }],
    listItems: [{ id: 'i', listKind: 'shopping', tripId: null, title: 'm', quantity: null, category: null, phase: null, checked: false, checkedAt: null, checkChangedAt: null, placeId: 'pl1', memo: '', sortKey: 1, sourceItemId: null, createdAt: T0, updatedAt: T0, deletedAt: null }],
  };
  const r = V2.deletePlaceV2(st, 'pl1', c);
  assert.equal(r.ok, true);
  assert.ok(r.state.places[0].deletedAt);
  assert.deepEqual(r.state.links, [{ historyId: 2, placeId: 'other' }]);
  assert.equal(r.state.events[0].placeId, null);
  assert.equal(r.state.listItems[0].placeId, null);
  assert.equal(r.state.listItems[0].checkChangedAt, null, '欄の時刻は変えない');
});

test('reconcileWithRecordsV2：変わらない時は同じ参照・記録が消えて誰からも使われない場所は論理削除（買い物リストが使う場所は残す：W-12 の検品の直し）', () => {
  const { s, c } = seeded();
  assert.equal(V2.reconcileWithRecordsV2(s, new Set([1]), c), s);
  const item = { id: 'i', listKind: 'shopping', tripId: null, title: 'm', quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: 'pl1', memo: '', sortKey: 1, sourceItemId: null, createdAt: T0, updatedAt: T0, deletedAt: null };
  // 誰からも使われない場所（生きている買い物の項目が無い）：論理削除
  const unused = V2.reconcileWithRecordsV2({ ...s, links: [{ historyId: 1, placeId: 'pl1' }] }, new Set(), c);
  assert.ok(unused.places[0].deletedAt, '誰からも使われない場所は論理削除');
  assert.deepEqual(unused.links, []);
  // 生きている買い物の項目が使う場所：残す（項目の placeId も外さない）。紐付けだけ外す
  const used = V2.reconcileWithRecordsV2({ ...s, links: [{ historyId: 1, placeId: 'pl1' }], listItems: [item] }, new Set(), c);
  assert.equal(used.places[0].deletedAt, null, '買い物リストが使う場所は残る');
  assert.equal(used.listItems[0].placeId, 'pl1');
  assert.deepEqual(used.links, []);
  assert.equal(used.listItems[0].updatedAt, T0, '項目は書き換えない');
  // 削除済みの項目は使っていない扱い
  const usedByDeleted = V2.reconcileWithRecordsV2({ ...s, links: [{ historyId: 1, placeId: 'pl1' }], listItems: [{ ...item, deletedAt: T0 }] }, new Set(), c);
  assert.ok(usedByDeleted.places[0].deletedAt);
  assert.equal(usedByDeleted.listItems[0].placeId, 'pl1', '削除済みの項目の placeId は書き換えない');
});

// ─── INV-16：記録と混ぜない（静的） ─────────────────────────────────────────────────────

test('INV-16・規約：engine が値を借りる印の部品は、何も import しない', () => {
  assert.equal(/^\s*(import|export)\b[^;]*?\bfrom\s+'/m.test(fs.readFileSync(new URL('../hard-delete/marker-core.ts', import.meta.url), 'utf8')), false);
});

test('INV-16・規約：版 2 の core は記録（db）・react-native・expo・辞書の値を import しない', () => {
  const dir = new URL('.', import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => /^proplus-.*-core\.ts$/.test(f) && !['proplus-access-core.ts', 'proplus-nav-core.ts', 'proplus-purchase-core.ts', 'proplus-store-core.ts'].includes(f));
  assert.ok(files.length >= 10, `対象のファイル：${files.join(', ')}`);
  for (const f of files) {
    const src = fs.readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gms)) {
      const spec = m[1];
      // 例外は 1 つ：engine は PX-08 の印の読み取り（何も import しない純粋な部品）を使う（`design/px07-08-hard-delete-design-2026-12.md` §3-6）
      const marker = f === 'proplus-engine-core.ts' && spec === '../hard-delete/marker-core';
      assert.ok(marker || spec.startsWith('./') || spec.startsWith('@/config/'), `${f} が値を import している：${spec}`);
      assert.ok(!/db|history|react|expo|i18n/.test(spec.replace('@/config/', '')), `${f}：${spec}`);
    }
    // 保存・読み込み・PX-06 の手順（W-13）は入出力の口（ProPlusIoPort）を await で呼ぶ非同期の手順。import の検査は同じに受ける（expo・react-native を import しない）
    if (['proplus-storage-core.ts', 'proplus-engine-core.ts'].includes(f)) continue;
    assert.ok(!/\basync\b|\bawait\b|\bfetch\(/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), `${f} は同期の純粋関数だけ`);
  }
});
