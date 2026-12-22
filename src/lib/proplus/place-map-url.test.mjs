/**
 * PP-09-B B2：場所の地図のリンク（`Place.mapUrl`）の保存。設計書 pp09 §3-2〜§3-5・§10「データ」（INV-PP09-01〜07）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { clock, deepFreeze, Reminders, seeded, Store, V2 } from './proplus-v2-fixtures.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const Q = await import('./proplus-search-core.ts');
const Places = await import('./places-core.ts');
const Ev = await import('./trip-events-core.ts');
const N = await import('./proplus-notifications-core.ts');
const W = await import('./proplus-projection-core.ts');
const A = await import('./apple-projection-core.ts');
const { parseMapLink } = await import('./map-link-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { oldUpdatePlace } = await import('./proplus-old-place-04a071f.mjs');
const S = await import('./search-screen-core.ts');
const Screen = await import('./events-screen-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const ops = E.proPlusOps;

const G = 'https://www.google.com/maps/place/zzbakery/@48.85,2.35,17z';
const APPLE = 'https://maps.apple.com/?q=zzapple&ll=48.85,2.35';
/** 許可の表に無い値（将来の Build のリンクの代わり） */
const OUTSIDE = 'https://future.example/zzfuture';

const ctx = () => ({ ...clock('2026-12-10T00:00:00.000Z'), t: tJa });
/** 変わり得る欄を全部埋めた場所 */
const FULL = {
  id: 'pl1', name: 'Bakery', lat: 48.85, lng: 2.35, coordSource: 'device_gps', applePlaceId: 'I123', memo: 'memo-x', tripId: 1,
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z', deletedAt: null,
};
function state(place = {}) {
  const { s } = seeded();
  return { ...s, places: [{ ...FULL, ...place }], events: [{ ...s.events[0], placeId: 'pl1' }] };
}
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.errors)); return r; };
const input = (extra = {}) => ({ name: 'Bakery 2', lat: 48.85, lng: 2.35, coordSource: 'device_gps', memo: 'memo-x', ...extra });

test('検査：欄が無い・undefined なら返す値にも欄が無い。null・空・空白は null。文字列は正規化した URL', () => {
  const v = (extra) => Places.validatePlaceInput({ name: 'A', ...extra }, tJa, parseMapLink);
  assert.equal('mapUrl' in v({}).value, false);
  assert.equal('mapUrl' in v({ mapUrl: undefined }).value, false);
  for (const empty of [null, '', '   ', '\n']) assert.equal(v({ mapUrl: empty }).value.mapUrl, null, JSON.stringify(empty));
  assert.equal(v({ mapUrl: 'https://WWW.GOOGLE.COM/maps?q=1' }).value.mapUrl, 'https://www.google.com/maps?q=1');
  assert.equal(v({ mapUrl: ` \u3000${G}\n ` }).value.mapUrl, G, '前後の空白は除く');
  assert.equal(v({ mapUrl: 'https://www.google.com/maps/a b' }).ok, false, '途中の空白は断る');
  for (const bad of [OUTSIDE, 'http://maps.google.com/maps', 'zz', 5, {}]) {
    assert.deepEqual(v({ mapUrl: bad }), { ok: false, errors: [tJa('proplus.place.error.mapUrlInvalid')] }, String(bad));
  }
  // 検査の関数が無い時に文字列は素通ししない。消す（null）のは通る
  assert.equal(Places.validatePlaceInput({ name: 'A', mapUrl: G }, tJa).ok, false);
  assert.equal(Places.validatePlaceInput({ name: 'A', mapUrl: null }, tJa).ok, true);
  assert.equal(Places.validatePlaceInput({ name: 'A' }, tJa).ok, true);
});

test('追加：渡した時だけ欄を持つ。不正は断る', () => {
  const s = state();
  const none = ok(ops.addPlace(s, { name: 'N' }, ctx()));
  assert.equal('mapUrl' in none.value, false);
  assert.equal(ok(ops.addPlace(s, { name: 'N', mapUrl: APPLE }, ctx())).value.mapUrl, APPLE);
  const { lat, lng, coordSource, applePlaceId } = ok(ops.addPlace(s, { name: 'N', mapUrl: G }, ctx())).value;
  assert.deepEqual([lat, lng, coordSource, applePlaceId], [null, null, null, null], 'リンクの中の座標は取り出さない');
  assert.equal(ok(ops.addPlace(s, { name: 'N', mapUrl: '' }, ctx())).value.mapUrl, null);
  assert.equal(ops.addPlace(s, { name: 'N', mapUrl: OUTSIDE }, ctx()).ok, false);
});

test('INV-PP09-01：渡さない更新はリンクを残す（許可の表に無い値も）・null で消える・不正は状態を変えない', () => {
  for (const mapUrl of [G, OUTSIDE]) {
    const s = deepFreeze(state({ mapUrl }));
    for (const extra of [{}, { mapUrl: undefined }]) {
      const r = ok(ops.updatePlace(s, 'pl1', input(extra), ctx()));
      assert.equal(r.value.name, 'Bakery 2');
      assert.equal(r.value.mapUrl, mapUrl);
    }
    assert.equal(ok(ops.updatePlace(s, 'pl1', input({ mapUrl: null }), ctx())).value.mapUrl, null);
    assert.equal(ok(ops.updatePlace(s, 'pl1', input({ mapUrl: APPLE }), ctx())).value.mapUrl, APPLE);
    const bad = ops.updatePlace(s, 'pl1', input({ mapUrl: OUTSIDE }), ctx());
    assert.deepEqual(bad, { ok: false, errors: [tJa('proplus.place.error.mapUrlInvalid')] });
    assert.equal(s.places[0].mapUrl, mapUrl);
  }
});

test('INV-PP09-02：欄の無いデータは読み書きでバイトが一致し、更新しても欄が増えない', () => {
  const text = JSON.stringify(state());
  const parsed = V2.parseProPlusStateV2(JSON.parse(text));
  assert.equal(parsed.ok, true);
  assert.equal(JSON.stringify(parsed.state), text);
  assert.equal(JSON.stringify(parsed.state.places), JSON.stringify(state().places));
  assert.equal(JSON.stringify(V2.mergeV1(parsed.state, V2.toV1(parsed.state))), JSON.stringify(parsed.state));
  const r = ok(ops.updatePlace(parsed.state, 'pl1', input(), ctx()));
  assert.equal('mapUrl' in r.state.places[0], false);
  assert.deepEqual(Object.keys(r.state.places[0]).sort(), Object.keys(FULL).sort());
});

test('古い Build の代わり：04a071f の updatePlace で更新 → 保存 → 新しい版で読む、を通してリンクが残る', () => {
  const s = ok(ops.updatePlace(state(), 'pl1', input({ mapUrl: G }), ctx())).state;
  const old = ok(V2.liftV1Op(s, (v1) => oldUpdatePlace(v1, 'pl1', input({ name: 'old' }), ctx())));
  assert.equal(old.value.name, 'old');
  const read = V2.parseProPlusStateV2(JSON.parse(JSON.stringify(old.state)));
  assert.equal(read.ok, true);
  assert.deepEqual([read.state.places[0].name, read.state.places[0].mapUrl], ['old', G]);
});

test('setPlaceMapUrl：リンクの無い場所（欄なし・null）にだけ付け、mapUrl と updatedAt だけが変わる', () => {
  for (const before of [{}, { mapUrl: null }, { mapUrl: undefined }]) {
    const s = deepFreeze(state(before));
    const r = ok(ops.setPlaceMapUrl(s, 'pl1', `${G}`, ctx()));
    assert.equal(r.value.added, true);
    assert.deepEqual(r.state.places[0], { ...s.places[0], mapUrl: G, updatedAt: '2026-12-10T00:00:00.000Z' });
    assert.equal(r.value.place, r.state.places[0]);
    for (const k of ['links', 'events', 'notes', 'listItems', 'reminders', 'attachments']) assert.equal(r.state[k], s[k], k);
  }
});

test('setPlaceMapUrl：値が入っていれば（開けない値・空文字でも）上書きせず、状態は同じ参照', () => {
  for (const mapUrl of [APPLE, OUTSIDE, '']) {
    const s = deepFreeze(state({ mapUrl }));
    const r = ok(ops.setPlaceMapUrl(s, 'pl1', G, ctx()));
    assert.equal(r.state, s);
    assert.deepEqual([r.value.added, r.value.place.mapUrl], [false, mapUrl]);
  }
  // 2 つの下書きが同じ場所に当たる：先の 1 つだけが付く
  const first = ok(ops.setPlaceMapUrl(state(), 'pl1', G, ctx()));
  const second = ok(ops.setPlaceMapUrl(first.state, 'pl1', APPLE, ctx()));
  assert.equal(second.state, first.state);
  assert.equal(second.state.places[0].mapUrl, G);
});

test('setPlaceMapUrl：場所が無い・削除済み・リンクが不正は失敗', () => {
  const notFound = { ok: false, errors: [tJa('proplus.error.placeNotFound')] };
  assert.deepEqual(ops.setPlaceMapUrl(state(), 'nope', G, ctx()), notFound);
  assert.deepEqual(ops.setPlaceMapUrl(state({ deletedAt: '2026-11-03T00:00:00.000Z' }), 'pl1', G, ctx()), notFound);
  for (const bad of [OUTSIDE, 'https://www.google.com/maps/a b', '', '  ', null, undefined]) {
    for (const before of [{}, { mapUrl: APPLE }]) {
      assert.deepEqual(ops.setPlaceMapUrl(state(before), 'pl1', bad, ctx()), { ok: false, errors: [tJa('proplus.place.error.mapUrlInvalid')] }, String(bad));
    }
  }
});

test('apply：full だけが保存できる。閲覧のみ・無料／Pro（hidden・upsell）は断り、何も書かない', async () => {
  const L = C.makeNativeLayout('file:///doc/');
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    const e = createFakeEnv();
    e.put(L.v2.main, JSON.stringify(state()));
    const engine = E.createProPlusEngine({
      io: e.io, kv: e.kv, layout: L, attachmentsEnabled: false, now: () => new Date(e.ctl.nowMs), newId: () => 'n1', getT: () => tJa,
      hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
    });
    await engine.load();
    engine.setAccess(access);
    e.resetCount();
    const r = await engine.apply((s, c) => ops.setPlaceMapUrl(s, 'pl1', G, c));
    assert.equal(r.ok, access === 'full', access);
    assert.equal(e.ctl.mut > 0, access === 'full', access);
    assert.equal(engine.getState().data.places[0].mapUrl, access === 'full' ? G : undefined, access);
  }
});

test('場所を消すと予定の placeId が外れる（リンクは行に残る）', () => {
  const s = state({ mapUrl: G });
  assert.equal(s.events[0].placeId, 'pl1');
  const r = ok(ops.deletePlace(s, 'pl1', ctx()));
  assert.equal(r.state.events[0].placeId, null);
  assert.equal(r.state.places[0].mapUrl, G);
});

test('INV-PP09-05：書き出しに map_url。欄の無い行は null', () => {
  const rows = (place) => Store.exportForMigration(V2.toV1(state(place))).places[0];
  assert.equal(rows({ mapUrl: G }).map_url, G);
  assert.equal(rows({}).map_url, null);
});

test('INV-PP09-07：横断検索は開けるリンクの一部で場所が出る。許可の表に無い値では出ない', () => {
  const found = (mapUrl, q) => Q.searchProPlus(state({ mapUrl }), q).places.total;
  assert.equal(found(G, 'zzbakery'), 1);
  assert.equal(found(APPLE, 'ZZAPPLE'), 1);
  assert.equal(found(OUTSIDE, 'zzfuture'), 0);
  assert.equal(found(null, 'zzbakery'), 0);
});

test('INV-PP09-04：リンクは射影・通知・カレンダーへの受け渡しに出ない', () => {
  const c = clock('2026-12-01T00:00:00.000Z');
  let s = state({ mapUrl: G });
  s = { ...s, events: [{ ...s.events[0], title: 'MK-EVT' }] };
  s = Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: 'MK-REM', trigger: { kind: 'relative', offsetMinutes: 30 } }, c).state;
  const NOW = new Date('2026-12-20T12:00:00.000Z');
  const trip = { id: 1, name: 'trip', startDate: '2026-12-18', endDate: '2026-12-22' };
  const base = { state: s, access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip, tz: 'Europe/Paris', endedTripIds: new Set() };
  const apple = { ...base, lang: 'ja', variant: 'prod', labels: (k, p) => `${k}${p ? JSON.stringify(p) : ''}`, formatEventTime: (e) => e.startsLocal };
  const widget = W.buildWidgetSnapshot(base);
  const appleWidget = A.buildAppleWidgetSnapshot(apple);
  const watch = A.buildWatchContext(apple);
  const notes = N.planNotifications({ state: s, access: 'full', loadStatus: { status: 'ok' }, now: NOW, scheduled: {}, endedTripIds: new Set() });
  const calendar = Ev.toCalendarPayload(s.events[0], s.places[0].name, tJa);
  const google = Ev.googleCalendarUrl(s.events[0], s.places[0].name);
  // 空振りでない事：予定・リマインダーが出力に載っている
  for (const [label, out, mark] of [
    ['widget', widget, 'MK-EVT'], ['appleWidget', appleWidget, 'MK-EVT'], ['watch', watch, 'MK-EVT'], ['notifications', notes, 'MK-REM'],
    ['calendar', calendar, 'MK-EVT'], ['google', google, 'MK-EVT'],
  ]) {
    const text = JSON.stringify(out);
    assert.ok(text.includes(mark), `${label} に ${mark}`);
    assert.equal(/zzbakery|mapUrl|google\.com\/maps/.test(text), false, label);
  }
});

test('INV-PP09-07：検索の画面の行は、題名が場所の名前・抜粋なし・URL を出さない', () => {
  const view = S.buildSearchView({
    state: state({ mapUrl: G }), term: 'zzbakery', names: { status: 'ready', trips: [{ id: 1, name: 'trip' }] },
    history: { status: 'ready', rows: [], hasMore: false, scanCapped: false },
  });
  assert.deepEqual(view.groups.map((g) => [g.kind, g.rows.map((r) => [r.title, r.excerpt])]), [['places', [['Bakery', null]]]]);
  assert.equal(/zzbakery|google\.com/.test(JSON.stringify(view)), false);
});

test('INV-PP09-04：画面のカレンダーの依頼（eventCalendarRequest）の payload と googleUrl にリンクが出ない', () => {
  const s = state({ mapUrl: G });
  const r = Screen.eventCalendarRequest({ eventId: 'ev1', events: s.events, places: s.places, t: tJa });
  assert.equal(r.payload.location, 'Bakery');
  assert.equal(new URL(r.googleUrl).searchParams.get('location'), 'Bakery');
  assert.equal(/zzbakery|mapUrl|google\.com\/maps/.test(JSON.stringify(r.payload) + decodeURIComponent(r.googleUrl)), false);
});

test('INV-PP09-06：静的：場所の core と地図のリンクを足す core にログと通信が無い', () => {
  for (const f of ['./places-core.ts', './place-map-url-core.ts']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /fetch|XMLHttpRequest|WebSocket|WebBrowser|Linking|getResolvedSharedPayloads|useIncomingShare|console\b|\bdbg\b/, f);
  }
});

test('正規化：大文字のホストは、足す・追加・更新のどれでも正規化した URL で保存する', () => {
  const raw = 'https://WWW.GOOGLE.COM/maps?q=1';
  const want = 'https://www.google.com/maps?q=1';
  assert.equal(ok(ops.setPlaceMapUrl(state(), 'pl1', ` ${raw}\n`, ctx())).state.places[0].mapUrl, want);
  assert.equal(ok(ops.addPlace(state(), { name: 'N', mapUrl: raw }, ctx())).value.mapUrl, want);
  assert.equal(ok(ops.updatePlace(state(), 'pl1', input({ mapUrl: raw }), ctx())).value.mapUrl, want);
});
