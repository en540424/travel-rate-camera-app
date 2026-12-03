/**
 * ウィジェット・Watch の射影の「形の広げ」（AW-01・pp12-16 §3-2〜§3-5・§6-1・world-data §5-5・INV-19・INV-23）。
 * 時刻帯は、関数の引数（`tz`）で渡す（`process.env.TZ` に頼らない）。標準出力へ直接書かない（出す時は `t.diagnostic`）。
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

import { pureCoreImportViolations, pureCoreViolations } from './apple-pure-rules.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const P = await import('./apple-projection-core.ts');
const W12 = await import('./proplus-projection-core.ts');
const Access = await import('./proplus-access-core.ts');
const Perm = await import('./proplus-permissions-core.ts');
const { APPLE_COMPANION, APPLE_EXTERNAL_LINK } = await import('../../config/apple-companion.ts');
const { Attachments, clock, Lists, Notes, Reminders, rng, seeded } = await import('./proplus-v2-fixtures.mjs');

const require = createRequire(import.meta.url);
const ROOT = new URL('../../../', import.meta.url);
const NOW = new Date('2026-12-20T12:00:00.000Z'); // Paris では 13:00・2026-12-20
const TRIP = { id: 1, name: 'MK-TRIP-Paris', startDate: '2026-12-18', endDate: '2026-12-22' };
const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }, { status: 'blocked', reason: 'newer_version' },
];
/** 入力に入れた目印は全部 `MK-` で始まる。locked の射影には `MK-` が1文字も出てはいけない */
const MK = (s) => `MK-${s}`;
/** 引数ごと文字に出す訳（label・timeText の引数から中身が漏れる道を見つけるため） */
const echo = (key, params) => (params ? `${key}|${JSON.stringify(params)}` : key);
const fmtTime = (e) => `T[${e.startsLocal}~${e.endsLocal ?? ''}~${e.allDay}]`;

function rich() {
  const c = clock('2026-12-01T00:00:00.000Z');
  let { s } = seeded(c);
  s = { ...s, places: [{ ...s.places[0], name: MK('PLACE'), memo: MK('PLACEMEMO'), lat: 48.8566123, lng: 2.3522123, applePlaceId: MK('APPLEID') }] };
  s = { ...s, events: [{ ...s.events[0], title: MK('EVT'), memo: MK('EVMEMO'), placeId: 'pl1' }] };
  s = Notes.addNote(s, { tripId: 1, title: MK('NOTETITLE'), body: MK('NOTEBODY') }, c).state;
  s = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: MK('PACK'), memo: MK('LISTMEMO'), category: 'electronics', quantity: 777 }, c).state;
  s = Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: MK('SHOP'), memo: MK('LISTMEMO2'), category: MK('SHOPCAT') }, c).state;
  s = Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: MK('REM'), trigger: { kind: 'relative', offsetMinutes: 30 } }, c).state;
  s = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'trip' }, kind: 'url', title: MK('ATT'), url: `https://example.com/${MK('ATTURL')}`, relPath: null }, c).state;
  s = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'trip' }, kind: 'image', title: MK('IMG'), relPath: `attachments/${MK('IMGPATH')}.jpg`, mime: 'image/jpeg', byteSize: 5555555 }, c).state;
  return s;
}

const input = (o = {}) => ({
  state: rich(), access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: TRIP, tz: 'Europe/Paris', lang: 'ja', variant: 'prod',
  labels: echo, formatEventTime: fmtTime, categoryLabel: (k) => `CAT:${k}`, formatDayLabel: (d) => `D:${d}`, ...o,
});
const widget = (o) => P.buildAppleWidgetSnapshot(input(o));
const watch = (o) => P.buildWatchContext(input(o));
const keysOf = (v, acc = new Set()) => {
  if (Array.isArray(v)) for (const x of v) keysOf(x, acc);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.add(k); if (k !== 'labels' && k !== 'links') keysOf(x, acc); } // labels・links は名前の表（キーは別に検査する）
  return acc;
};

// 乱数でない、中身のある大きな状態の部品
const T0 = '2026-11-01T00:00:00.000Z';
const row = { createdAt: T0, updatedAt: T0, deletedAt: null };
const mkEvent = (i, o = {}) => ({
  id: `e${i}`, tripId: 1, kind: 'other', title: `E${i}`, startsLocal: '2026-12-20T10:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', ...row, ...o,
});
const mkItem = (i, kind, o = {}) => ({
  id: `${kind[0]}${i}`, listKind: kind, tripId: kind === 'packing' ? 1 : null, title: `${kind} ${i}`, quantity: null, category: null,
  phase: kind === 'packing' ? 'before_departure' : null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: i, sourceItemId: null, ...row, ...o,
});
const mkRem = (i, o = {}) => ({
  id: `r${i}`, tripId: 1, target: { type: 'none' }, title: `R${i}`, trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' }, enabled: true, doneAt: null, ...row, ...o,
});
const stateOf = (parts) => ({ version: 2, places: [], links: [], events: [], notes: [], listItems: [], reminders: [], attachments: [], ...parts });

// ─── 1. 権限：プラン × 公開フラグ × データ × 読み込みの状態（pp12-16 §4-4・INV-19・INV-23） ───────────────────────────

const PLANS = [
  { name: 'free', hasProPlus: false, hasData: false },
  { name: 'pro', hasProPlus: false, hasData: false },
  { name: 'pro_plus', hasProPlus: true, hasData: true },
  { name: 'expired_with_data', hasProPlus: false, hasData: true },
  { name: 'expired_no_data', hasProPlus: false, hasData: false },
];

test('権限の全組（5プラン × 公開フラグ2 × 読み込み6）：§4-4 の表のとおり。Pro+ でない・フラグ off は中身が1文字も入らない（INV-19）。ウィジェットと Watch の両方', () => {
  let cases = 0;
  for (const plan of PLANS) {
    for (const flagEnabled of [false, true]) {
      for (const loadStatus of LOADS) {
        const access = Perm.resolveProPlusAccess({ flagEnabled, hasProPlus: plan.hasProPlus, hasData: plan.hasData, loadStatus });
        // 期待のアクセスは、プランから別の式で求める（blocked は「データあり」とみなす）
        const expected = !flagEnabled ? 'hidden' : plan.hasProPlus ? 'full' : plan.hasData || loadStatus.status === 'blocked' ? 'read_only' : 'upsell';
        const label = `${plan.name} flag=${flagEnabled} ${loadStatus.status}:${loadStatus.reason ?? ''}`;
        assert.equal(access, expected, label);
        for (const [kind, r] of [['widget', widget({ access, loadStatus })], ['watch', watch({ access, loadStatus })]]) {
          cases++;
          if (access !== 'full') {
            // hidden・upsell・read_only：読み込みの状態に依らず locked の射影を書く
            assert.equal(r.write, true, `${kind} ${label}`);
            const sn = r.snapshot;
            const text = JSON.stringify(r);
            assert.ok(!text.includes('MK-'), `${kind} ${label}：中身（目印）が射影に入っている`);
            for (const w of ['Dinner', '777', '48.85', 'example.com', 'attachments/']) assert.ok(!text.includes(w), `${kind} ${label}：${w}`);
            assert.equal(sn.locked, true);
            assert.equal(sn.access, access);
            assert.equal(sn.lockedReason, { hidden: 'hidden', upsell: 'not_proplus', read_only: 'expired_view_only' }[access]);
            assert.equal(sn.validUntil, null, 'locked の validUntil は null');
            assert.equal(sn.trip, null);
            assert.deepEqual([sn.events, sn.reminders], [[], []]);
            if (kind === 'widget') {
              assert.equal(sn.today, null);
              assert.deepEqual([sn.packing, sn.shopping], [{ items: [], total: 0, unchecked: 0 }, { items: [], total: 0, unchecked: 0 }]);
              assert.deepEqual(sn.timelineHints, []);
              assert.equal(sn.quickLaunch, true, 'クイック起動は全プラン');
            } else {
              assert.deepEqual([sn.packing, sn.shopping, sn.days], [[], [], []]);
            }
            // labels は案内の文だけ（許可のキー・引数なし）。リンクは残る
            const allowed = P.allowedLabelKeys(kind, true, sn.lockedReason);
            const own = Object.keys(sn.labels).filter((k) => k.startsWith('locked.'));
            assert.deepEqual(own, [{ hidden: 'locked.hidden', upsell: 'locked.upsell', read_only: 'locked.expired' }[access]], '案内の文のキーは状態ごとに1つ');
            for (const [k, v] of Object.entries(sn.labels)) {
              assert.ok(allowed.includes(k), `${kind} ${label}：locked の labels に許可の無いキー ${k}`);
              assert.equal(v, k, 'locked の文は引数なし');
            }
            assert.deepEqual(Object.keys(sn.links).sort(), [...P.DEEP_LINK_KEYS].sort());
          } else if (loadStatus.status === 'ok' || loadStatus.status === 'empty') {
            assert.equal(r.write, true, `${kind} ${label}`);
            assert.equal(r.snapshot.locked, false);
            assert.equal(r.snapshot.lockedReason, 'none');
            assert.ok(typeof r.snapshot.validUntil === 'string');
            const text = JSON.stringify(r.snapshot);
            if (loadStatus.status === 'empty') {
              // 渡した state の中身は出ない。旅行の名前は、W-12 の widget の empty は ok と同じ決め方で残り、Watch は trip: null
              assert.ok(!text.replaceAll(MK('TRIP-Paris'), '').includes('MK-'), `${kind} ${label}：empty の射影に渡した state の中身が出ている`);
              if (kind === 'watch') assert.equal(r.snapshot.trip, null, 'Watch の empty は trip: null（pp12-16 §3-7）');
              assert.deepEqual([r.snapshot.events, r.snapshot.reminders], [[], []]);
            } else assert.ok(text.includes(MK('TRIP-Paris')), 'ok では中身が出る');
          } else {
            assert.deepEqual(r, { write: false, reason: 'load_not_ok' }, `${kind} ${label}：blocked・読み込み中は書かない`);
          }
        }
      }
    }
  }
  assert.equal(cases, 5 * 2 * 6 * 2);
});

test('権限の表との一致：中身を出すのは proPlusCapability の deliver が真のアクセス（full）だけ。知らない access は hidden として扱う', () => {
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const kind of ['widget', 'watch']) assert.equal(Perm.proPlusCapability(access, kind).deliver, access === 'full');
  }
  for (const bad of ['', 'FULL', 'full ', null, undefined, 1, {}, [], 'admin']) {
    const w = widget({ access: bad });
    assert.equal(w.write, true);
    assert.equal(w.snapshot.locked, true, String(bad));
    assert.equal(w.snapshot.access, 'hidden');
    assert.ok(!JSON.stringify(w).includes('MK-'));
    const t = watch({ access: bad });
    assert.equal(t.snapshot.locked, true);
    assert.ok(!JSON.stringify(t).includes('MK-'));
  }
});

test('locked の射影は state・trip・labels の引数を読まない（Proxy で触れたら落とす）。labels の関数が呼ばれるのは許可のキーだけ', () => {
  const boom = () => { throw new Error('touched'); };
  const trap = new Proxy({}, { get: boom, ownKeys: boom, has: boom, getOwnPropertyDescriptor: boom });
  for (const access of ['hidden', 'upsell', 'read_only']) {
    for (const loadStatus of LOADS) {
      const seen = [];
      const labels = (key, params) => { seen.push([key, params]); return key; };
      for (const [kind, fn] of [['widget', P.buildAppleWidgetSnapshot], ['watch', P.buildWatchContext]]) {
        seen.length = 0;
        const r = fn({ ...input({ access, loadStatus, labels }), state: trap, trip: trap });
        assert.equal(r.write, true);
        const allowed = P.allowedLabelKeys(kind, true, r.snapshot.lockedReason);
        for (const [k, p] of seen) {
          assert.ok(allowed.includes(k), `${kind} ${access}: ${k}`);
          assert.equal(p, undefined, 'locked の文に引数を渡さない');
        }
      }
    }
  }
});

// ─── 2. 入れない物・欄の許可リスト（world-data §5-5・pp12-16 §3-2） ───────────────────────────────────────────────

const WIDGET_KEYS = ['access', 'allDay', 'category', 'checked', 'dateLocal', 'done', 'endsAt', 'eventId', 'events', 'fireAt', 'generatedAt', 'id', 'items', 'kind', 'labels', 'lang',
  'link', 'links', 'listKind', 'locked', 'lockedReason', 'name', 'packing', 'phase', 'quickLaunch', 'reminders', 'shopping', 'startsAt', 'timeText', 'timelineHints', 'title',
  'today', 'total', 'trip', 'tripId', 'tz', 'unchecked', 'validUntil', 'variant', 'version'];

test('入れないもの：ウィジェット。場所・予定のメモ・メモ・本文・添付・座標・数量・金額の欄も文字も入らない（欄の許可リスト）', () => {
  const r = widget();
  assert.equal(r.write, true);
  const text = JSON.stringify(r.snapshot);
  for (const m of ['PLACE', 'PLACEMEMO', 'APPLEID', 'EVMEMO', 'NOTETITLE', 'NOTEBODY', 'LISTMEMO', 'LISTMEMO2', 'ATT', 'ATTURL', 'IMG', 'IMGPATH']) assert.ok(!text.includes(MK(m)), `ウィジェットに ${m} が入っている`);
  for (const w of ['48.85', '2.352', '777', '5555555', 'example.com']) assert.ok(!text.includes(w), w);
  // 入ってよい中身
  for (const m of ['TRIP-Paris', 'EVT', 'PACK', 'SHOP', 'REM', 'SHOPCAT']) assert.ok(text.includes(MK(m)), `${m} が無い`);
  assert.deepEqual([...keysOf(r.snapshot)].sort(), [...WIDGET_KEYS].sort(), '欄の許可リスト：増やすなら INV-19 を確かめてから');
  for (const w of ['amount', 'rate', 'currency', 'price', 'lat', 'lng', 'memo', 'body', 'url', 'relPath', 'quantity', 'userId', 'placeName']) assert.ok(!keysOf(r.snapshot).has(w), `欄 ${w}`);
});

const WATCH_KEYS = ['access', 'ack', 'allDay', 'category', 'checked', 'dateLocal', 'days', 'done', 'endDate', 'endsAt', 'eventId', 'events', 'fireAt', 'generatedAt', 'id', 'kind',
  'label', 'labels', 'lang', 'link', 'links', 'listKind', 'locked', 'lockedReason', 'memo', 'name', 'opId', 'packing', 'phase', 'placeName', 'reminderIds', 'reminders', 'result',
  'shopping', 'startDate', 'startsAt', 'timeText', 'title', 'trip', 'tripId', 'tz', 'validUntil', 'variant', 'version'];

test('入れないもの：Watch。予定のメモ（先頭300文字）と場所の名前だけが加わる。座標・場所のメモ・メモ・本文・添付・数量は入らない', () => {
  const r = watch({ ack: [{ opId: 'op1', result: 'applied' }] });
  assert.equal(r.write, true);
  const text = JSON.stringify(r.snapshot);
  for (const m of ['PLACEMEMO', 'APPLEID', 'NOTETITLE', 'NOTEBODY', 'LISTMEMO', 'LISTMEMO2', 'ATT', 'ATTURL', 'IMG', 'IMGPATH']) assert.ok(!text.includes(MK(m)), `Watch に ${m} が入っている`);
  for (const w of ['48.85', '2.352', '777', '5555555', 'example.com']) assert.ok(!text.includes(w), w);
  assert.ok(text.includes(MK('EVMEMO')) && text.includes(MK('PLACE')), '予定のメモと場所の名前は Watch にだけ入る');
  assert.deepEqual([...keysOf(r.snapshot)].sort(), [...WATCH_KEYS].sort());
  for (const w of ['amount', 'rate', 'currency', 'price', 'lat', 'lng', 'body', 'url', 'relPath', 'quantity', 'userId', 'placeId', 'applePlaceId']) assert.ok(!keysOf(r.snapshot).has(w), `欄 ${w}`);
  const ev = r.snapshot.events[0];
  assert.equal(ev.placeName, MK('PLACE'));
  assert.equal(ev.memo, MK('EVMEMO'));
  assert.deepEqual(ev.reminderIds.length, 1);
});

test('予定のメモは先頭300文字（コードポイント）。絵文字を途中で切らない・場所が消えていれば placeName は null', () => {
  const memo = '😀'.repeat(400);
  const s = stateOf({ events: [mkEvent(1, { memo, placeId: 'gone' })] });
  const r = watch({ state: s });
  assert.equal([...r.snapshot.events[0].memo].length, 300);
  assert.equal(r.snapshot.events[0].memo, '😀'.repeat(300));
  assert.equal(r.snapshot.events[0].placeName, null);
  const del = stateOf({ events: [mkEvent(1, { placeId: 'pl' })], places: [{ id: 'pl', name: 'Deleted-place', memo: '', lat: null, lng: null, coordSource: null, applePlaceId: null, tripId: 1, ...row, deletedAt: 'x' }] });
  assert.equal(watch({ state: del }).snapshot.events[0].placeName, null, '論理削除の場所の名前は出さない');
});

test('金額・レート・記録の欄が射影の型にも出力にも無い（静的：ソースに amount・rate・currency の欄が無い）', () => {
  const src = fs.readFileSync(new URL('src/lib/proplus/apple-projection-core.ts', ROOT), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const w of [/\bamount\b/i, /\brate\b/i, /\bcurrency\b/i, /\bprice\b/i, /conversion_history/, /\blat\b/, /\blng\b/, /\bapplePlaceId\b/]) assert.ok(!w.test(code), `ソースに ${w}`);
});

// ─── 3. 中身（W-12 の結果を壊さず広げる） ──────────────────────────────────────────────────────────────────────

test('ウィジェット（full × ok）：W-12 の buildWidgetSnapshot の値はそのまま、広げた欄が付く（lang・variant・links・labels・timeText・link・分類の訳・timelineHints）', () => {
  const { snapshot: sn, trimmed } = widget();
  assert.equal(trimmed, false);
  const base = W12.buildWidgetSnapshot({ state: rich(), access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: { id: 1, name: TRIP.name }, tz: 'Europe/Paris' }).snapshot;
  for (const k of ['version', 'kind', 'generatedAt', 'validUntil', 'access', 'locked', 'lockedReason', 'quickLaunch', 'trip', 'today']) assert.deepEqual(sn[k], base[k], k);
  assert.deepEqual(sn.events.map((e) => [e.id, e.title, e.startsAt, e.endsAt, e.allDay, e.dateLocal, e.tz]), base.events.map((e) => [e.id, e.title, e.startsAt, e.endsAt, e.allDay, e.dateLocal, e.tz]));
  assert.deepEqual(sn.reminders.map((r) => [r.id, r.title, r.fireAt, r.done, r.eventId]), base.reminders.map((r) => [r.id, r.title, r.fireAt, r.done, r.eventId]));
  assert.deepEqual([sn.packing.total, sn.packing.unchecked, sn.shopping.total, sn.shopping.unchecked], [1, 1, 1, 1]);
  assert.equal(sn.lang, 'ja');
  assert.equal(sn.variant, 'prod');
  assert.equal(sn.events[0].timeText, 'T[2026-12-20T19:00~~false]');
  assert.equal(sn.events[0].link, 'travelratecameraapp://x/trip/schedule?date=2026-12-20&event=ev1');
  assert.equal(sn.reminders[0].timeText, '18:30', '旅行先（Paris）の HH:mm。19:00 の30分前');
  assert.equal(sn.packing.items[0].category, 'CAT:electronics', '持ち物の分類は訳す');
  assert.equal(sn.shopping.items[0].category, MK('SHOPCAT'), '買い物の分類は自由な文字のまま');
  assert.deepEqual(Object.keys(sn.labels).sort(), [...P.allowedLabelKeys('widget', false)].filter((k) => k !== 'trimmed.partial').sort());
  assert.equal(sn.labels['list.uncheckedCount'], 'list.uncheckedCount|{"count":2}');
  assert.equal(sn.labels['quick.camera'], 'quick.camera');
});

test('links：variant ごとの scheme・外の道の固定の一覧・予定の link は date と event を形の合う時だけ付ける', () => {
  const prod = P.buildDeepLinks('prod');
  const dev = P.buildDeepLinks('dev-isolated');
  assert.deepEqual(prod, {
    camera: 'travelratecameraapp://x/camera', translate: 'travelratecameraapp://x/translate', history: 'travelratecameraapp://x/history', calendar: 'travelratecameraapp://x/calendar',
    plans: 'travelratecameraapp://x/plans', schedule: 'travelratecameraapp://x/trip/schedule', reminders: 'travelratecameraapp://x/trip/reminders',
    packing: 'travelratecameraapp://x/trip/packing', shopping: 'travelratecameraapp://x/trip/shopping',
  });
  assert.deepEqual(dev, Object.fromEntries(Object.entries(prod).map(([k, v]) => [k, v.replace('travelratecameraapp://', 'travelratecameraappdev://')])));
  assert.deepEqual(P.buildDeepLinks('weird'), prod, '知らない variant は正式の scheme（dev へ流さない）');
  assert.equal(P.buildEventLink('prod', '2026-12-20', 'ev1'), 'travelratecameraapp://x/trip/schedule?date=2026-12-20&event=ev1');
  assert.equal(P.buildEventLink('dev-isolated', '2026-12-20', 'a-B_9'), 'travelratecameraappdev://x/trip/schedule?date=2026-12-20&event=a-B_9');
  assert.equal(P.buildEventLink('prod', '2026-02-30', 'ev1'), 'travelratecameraapp://x/trip/schedule?event=ev1', '暦に無い日付は入れない');
  assert.equal(P.buildEventLink('prod', '2026-12-20', 'a&b=c'), 'travelratecameraapp://x/trip/schedule?date=2026-12-20', '形の合わない id は入れない（クエリへ流さない）');
  assert.equal(P.buildEventLink('prod', 'x', `${'a'.repeat(65)}`), 'travelratecameraapp://x/trip/schedule');
  assert.equal(widget({ variant: 'dev-isolated' }).snapshot.links.camera, 'travelratecameraappdev://x/camera');
  assert.equal(watch({ variant: 'dev-isolated' }).snapshot.events[0].link, 'travelratecameraappdev://x/trip/schedule?date=2026-12-20&event=ev1');
});

test('scheme の定数は app.json と app.config.js の値と同じ（正式・dev-isolated）', () => {
  const appJson = JSON.parse(fs.readFileSync(new URL('app.json', ROOT), 'utf8')).expo;
  assert.equal(APPLE_EXTERNAL_LINK.schemes.prod, appJson.scheme);
  const dynamic = require('../../../app.config.js');
  const saved = process.env.TABIRATE_APP_VARIANT;
  try {
    process.env.TABIRATE_APP_VARIANT = 'dev-isolated';
    assert.equal(dynamic({ config: structuredClone(appJson) }).scheme, APPLE_EXTERNAL_LINK.schemes['dev-isolated']);
  } finally {
    if (saved === undefined) delete process.env.TABIRATE_APP_VARIANT;
    else process.env.TABIRATE_APP_VARIANT = saved;
  }
});

test('labels：関数でも表でも受ける。表は {count} を置き換え、無いキー・空・文字でない値はキーのまま。長い文は切る', () => {
  const table = { 'quick.camera': 'Camera', 'list.uncheckedCount': 'Unchecked {count}', 'today.title': '', 'list.packing': 42, 'list.shopping': 'あ'.repeat(500) };
  const sn = widget({ labels: table }).snapshot;
  assert.equal(sn.labels['quick.camera'], 'Camera');
  assert.equal(sn.labels['list.uncheckedCount'], 'Unchecked 2');
  assert.equal(sn.labels['today.title'], 'today.title');
  assert.equal(sn.labels['list.packing'], 'list.packing');
  assert.equal(sn.labels['quick.translate'], 'quick.translate');
  assert.equal([...sn.labels['list.shopping']].length, APPLE_COMPANION.labelMaxChars);
  const proto = widget({ labels: Object.create({ 'quick.camera': 'inherited' }) }).snapshot;
  assert.equal(proto.labels['quick.camera'], 'quick.camera', '継承した値は使わない');
  assert.equal(widget({ labels: () => 123 }).snapshot.labels['quick.camera'], 'quick.camera');
});

test('題名・場所の名前・分類は上限の文字数（80・30）で切る。id が長すぎる行は入れない', () => {
  const s = stateOf({
    events: [mkEvent(1, { title: 'あ'.repeat(200), placeId: 'pl' }), mkEvent(2, { id: 'x'.repeat(129) })],
    places: [{ id: 'pl', name: 'い'.repeat(200), memo: '', lat: null, lng: null, coordSource: null, applePlaceId: null, tripId: 1, ...row }],
    listItems: [mkItem(1, 'shopping', { title: 'う'.repeat(200), category: 'え'.repeat(100) }), mkItem(2, 'packing', { title: 'お', id: 'y'.repeat(129) })],
  });
  const w = widget({ state: s, trip: { id: 1, name: 'か'.repeat(200) } }).snapshot;
  assert.equal([...w.events[0].title].length, 80);
  assert.deepEqual(w.events.map((e) => e.id), ['e1'], '長すぎる id の予定は入れない');
  assert.equal([...w.trip.name].length, 80);
  assert.equal([...w.shopping.items[0].title].length, 80);
  assert.equal([...w.shopping.items[0].category].length, 30);
  assert.equal(w.packing.items.length, 0);
  const t = watch({ state: s }).snapshot;
  assert.equal([...t.events[0].placeName].length, 80);
});

test('入力を書き換えない（凍らせた入力でも動く）・同じ入力で同じ出力', () => {
  const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) freeze(o[k]); } return o; };
  const inp = freeze(input({ ack: [{ opId: 'a', result: 'applied' }] }));
  assert.deepEqual(P.buildAppleWidgetSnapshot(inp), P.buildAppleWidgetSnapshot(inp));
  assert.deepEqual(P.buildWatchContext(inp), P.buildWatchContext(inp));
});

// ─── 4. Watch の中身 ──────────────────────────────────────────────────────────────────────────────────────────

test('Watch：旅行の期間の日付の一覧（最大60日）・期間が無い時は予定の日付・期間の外の予定は入れない・ラベルは引数', () => {
  const s = stateOf({ events: [
    mkEvent(1, { startsLocal: '2026-12-17T10:00' }), mkEvent(2, { startsLocal: '2026-12-19T10:00' }), mkEvent(3, { startsLocal: '2026-12-22T09:00' }), mkEvent(4, { startsLocal: '2026-12-23T09:00' }),
    mkEvent(5, { startsLocal: '2026-12-19T08:00', tripId: 2 }), mkEvent(6, { startsLocal: '2026-12-19T07:00', deletedAt: 'x' }), mkEvent(7, { startsLocal: 'garbage' }),
  ] });
  const r = watch({ state: s }).snapshot;
  assert.deepEqual(r.days, ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((d) => ({ dateLocal: d, label: `D:${d}` })));
  assert.deepEqual(r.events.map((e) => e.id), ['e2', 'e3'], '期間の中の・この旅行の・生きていて・読める予定だけ');
  assert.deepEqual(r.trip, { id: 1, name: TRIP.name, startDate: '2026-12-18', endDate: '2026-12-22' });
  // 期間が無い・片方だけ・逆順・暦に無い日付：予定のある日付
  for (const trip of [{ id: 1, name: 'T' }, { id: 1, name: 'T', startDate: '2026-12-18' }, { id: 1, name: 'T', startDate: '2026-12-22', endDate: '2026-12-18' }, { id: 1, name: 'T', startDate: '2026-02-30', endDate: '2026-03-01' }]) {
    const x = watch({ state: s, trip }).snapshot;
    assert.deepEqual(x.days.map((d) => d.dateLocal), ['2026-12-17', '2026-12-19', '2026-12-22', '2026-12-23']);
    assert.deepEqual(x.events.map((e) => e.id), ['e1', 'e2', 'e3', 'e4']);
  }
  // 期間の日付は、1つずつ形を確かめて入れる（逆順は両方 null）
  assert.deepEqual(['T0', 'T1', 'T2', 'T3'].map((_, i) => {
    const t = [{ id: 1, name: 'T' }, { id: 1, name: 'T', startDate: '2026-12-18' }, { id: 1, name: 'T', startDate: '2026-12-22', endDate: '2026-12-18' }, { id: 1, name: 'T', startDate: '2026-02-30', endDate: '2026-03-01' }][i];
    const x = watch({ state: s, trip: t }).snapshot.trip;
    return [x.startDate, x.endDate];
  }), [[null, null], ['2026-12-18', null], [null, null], [null, '2026-03-01']]);
  // 60日で切る・日付の表示の関数が無ければ YYYY-MM-DD
  const long = watch({ trip: { id: 1, name: 'T', startDate: '2026-12-01', endDate: '2027-12-01' }, formatDayLabel: undefined, state: s }).snapshot;
  assert.equal(long.days.length, APPLE_COMPANION.watchMaxDays);
  assert.deepEqual(long.days[0], { dateLocal: '2026-12-01', label: '2026-12-01' });
  assert.equal(long.days[59].dateLocal, '2027-01-29');
  // 旅行が無い時
  const none = watch({ trip: null }).snapshot;
  assert.deepEqual([none.trip, none.days, none.events, none.reminders, none.packing], [null, [], [], [], []]);
  assert.deepEqual(none.shopping.map((i) => i.title), [MK('SHOP')], '日常の買い物だけ');
});

test('Watch：予定は開始の順・200件まで（多い時は今日以降を先に残す）・reminderIds は最終のリマインダーの一覧から', () => {
  const evs = [];
  for (let i = 0; i < 230; i++) evs.push(mkEvent(i, { startsLocal: `2026-12-${String(18 + (i % 5)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:${String(Math.floor(i / 24)).padStart(2, '0')}` }));
  const r = watch({ state: stateOf({ events: evs }), limits: { watchMaxBytes: 10_000_000 } }).snapshot;
  assert.equal(r.events.length, APPLE_COMPANION.watchMaxEvents);
  assert.deepEqual(r.events.map((e) => e.startsAt), [...r.events.map((e) => e.startsAt)].sort());
  const upcoming = evs.filter((e) => e.startsLocal.slice(0, 10) >= '2026-12-20').length;
  assert.equal(r.events.filter((e) => e.dateLocal >= '2026-12-20').length, Math.min(200, upcoming), '今日以降を先に残す');
  // reminderIds
  const s = stateOf({ events: [mkEvent(1), mkEvent(2)], reminders: [
    mkRem(1, { target: { type: 'event', eventId: 'e1' }, trigger: { kind: 'relative', offsetMinutes: 10 } }),
    mkRem(2, { target: { type: 'event', eventId: 'e1' }, trigger: { kind: 'relative', offsetMinutes: 60 } }),
    mkRem(3, { target: { type: 'event', eventId: 'e2' }, trigger: { kind: 'relative', offsetMinutes: 5 } }),
    mkRem(4),
  ] });
  const x = watch({ state: s }).snapshot;
  assert.deepEqual(x.events.find((e) => e.id === 'e1').reminderIds.sort(), ['r1', 'r2']);
  assert.deepEqual(x.events.find((e) => e.id === 'e2').reminderIds, ['r3']);
  assert.deepEqual(x.reminders.find((r) => r.id === 'r4').eventId, null);
});

test('Watch：リマインダーは今日以降の鳴るものと今日完了したもの（無効・削除・昨日以前・昨日完了・対象が消えた物は出さない）。最大100', () => {
  const doneToday = '2026-12-20T09:00:00.000Z';
  const s = stateOf({ events: [mkEvent(1)], reminders: [
    mkRem(1, { trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' } }),
    mkRem(2, { trigger: { kind: 'absolute', atLocal: '2026-12-25T09:00', tz: 'Europe/Paris' } }),
    mkRem(3, { trigger: { kind: 'absolute', atLocal: '2026-12-19T23:59', tz: 'Europe/Paris' } }),
    mkRem(4, { enabled: false }),
    mkRem(5, { deletedAt: 'x' }),
    mkRem(6, { doneAt: doneToday, trigger: { kind: 'absolute', atLocal: '2026-12-20T08:00', tz: 'Europe/Paris' } }),
    mkRem(7, { doneAt: '2026-12-19T09:00:00.000Z' }),
    mkRem(8, { target: { type: 'event', eventId: 'gone' }, trigger: { kind: 'relative', offsetMinutes: 5 } }),
    mkRem(9, { tripId: 2 }),
    mkRem(10, { doneAt: 'garbage' }),
  ] });
  const r = watch({ state: s }).snapshot;
  assert.deepEqual(r.reminders.map((x) => [x.id, x.done, x.timeText]), [['r6', true, '08:00'], ['r1', false, '15:00'], ['r2', false, '09:00']]);
  const many = stateOf({ reminders: Array.from({ length: 130 }, (_, i) => mkRem(i, { trigger: { kind: 'absolute', atLocal: `2026-12-21T${String(i % 24).padStart(2, '0')}:${String(Math.floor(i / 24)).padStart(2, '0')}`, tz: 'Europe/Paris' } })) });
  assert.equal(watch({ state: many, limits: { watchMaxBytes: 10_000_000 } }).snapshot.reminders.length, 100);
});

test('Watch：持ち物は旅行の分・買い物は旅行と日常の分。未チェックを先に・各300件・total は ack と別（件数の上限）', () => {
  const items = [];
  for (let i = 0; i < 320; i++) { items.push(mkItem(i, 'packing', { checked: i % 4 === 0 })); items.push(mkItem(i, 'shopping', { checked: i % 5 === 0, tripId: i % 2 === 0 ? 1 : null })); }
  items.push(mkItem(900, 'packing', { tripId: 2 }), mkItem(901, 'shopping', { tripId: 2 }), mkItem(902, 'packing', { deletedAt: 'x' }));
  const r = watch({ state: stateOf({ items: [], listItems: items }), limits: { watchMaxBytes: 10_000_000 } }).snapshot;
  assert.equal(r.packing.length, 300);
  assert.equal(r.shopping.length, 300);
  assert.ok(r.packing.every((i) => i.tripId === 1 && !i.id.endsWith('900')));
  assert.ok(r.shopping.every((i) => i.id !== 's901'));
  const firstChecked = r.packing.findIndex((i) => i.checked);
  assert.ok(firstChecked === -1 || r.packing.slice(firstChecked).every((i) => i.checked), '未チェックが先');
});

test('ack：直近100件・形の合う物だけ・locked の context にも残す（中身を含まない）', () => {
  const ack = [];
  for (let i = 0; i < 130; i++) ack.push({ opId: `op${i}`, result: ['applied', 'stale', 'rejected_locked', 'missing'][i % 4] });
  const junk = [{ opId: 'bad', result: 'weird' }, { opId: '', result: 'applied' }, null, { opId: 7, result: 'applied' }, { opId: 'x'.repeat(200), result: 'applied' }];
  ack.splice(5, 0, ...junk);
  ack.push(...junk); // 末尾（直近の100件に入る位置）にも置く
  const r = watch({ ack }).snapshot;
  assert.equal(r.ack.length, 100);
  assert.equal(r.ack.at(-1).opId, 'op129');
  assert.equal(r.ack[0].opId, 'op30');
  assert.ok(r.ack.every((a) => Object.keys(a).sort().join() === 'opId,result'));
  const locked = watch({ access: 'read_only', ack: [{ opId: 'op1', result: 'rejected_locked' }] }).snapshot;
  assert.deepEqual(locked.ack, [{ opId: 'op1', result: 'rejected_locked' }]);
  assert.deepEqual(watch({ ack: 'nope' }).snapshot.ack, []);
});

// ─── 5. validUntil ─────────────────────────────────────────────────────────────────────────────────────────────

test('validUntil：権利の期限が今より後なら min(期限, +7日)・それ以外は +7日・locked は null。権利が有効なら期限が過去でも locked にしない', () => {
  const day = 86_400_000;
  for (const now of ['2026-12-20T12:00:00.000Z', '2026-03-28T23:30:15.123Z', '2027-02-28T23:59:59.999Z']) {
    const n = new Date(now);
    const plus7 = new Date(n.getTime() + 7 * day).toISOString();
    const cases = [
      [undefined, plus7], [null, plus7], ['garbage', plus7], [new Date(n.getTime() - 1).toISOString(), plus7], [n.toISOString(), plus7],
      [new Date(n.getTime() + 1).toISOString(), new Date(n.getTime() + 1).toISOString()],
      [new Date(n.getTime() + 3 * day).toISOString(), new Date(n.getTime() + 3 * day).toISOString()],
      [new Date(n.getTime() + 7 * day).toISOString(), plus7], [new Date(n.getTime() + 30 * day).toISOString(), plus7],
    ];
    for (const [e, want] of cases) {
      for (const [kind, build] of [['widget', P.buildAppleWidgetSnapshot], ['watch', P.buildWatchContext]]) {
        const r = build(input({ now: n, entitlementExpiresAt: e }));
        assert.equal(r.snapshot.validUntil, want, `${kind} ${now} ${e}`);
        assert.equal(r.snapshot.locked, false, '権利が有効なら期限が過去でも locked にしない');
        assert.equal(r.snapshot.validUntil, W12.projectionValidUntil(n, e), 'W-12 の式と同じ');
      }
    }
  }
  assert.equal(widget({ access: 'read_only', entitlementExpiresAt: '2027-01-01T00:00:00.000Z' }).snapshot.validUntil, null);
  assert.equal(widget({ loadStatus: { status: 'empty' } }).snapshot.validUntil, '2026-12-27T12:00:00.000Z', 'empty は ok と同じ決め方');
});

// ─── 6. timelineHints と時刻（時刻帯は引数） ──────────────────────────────────────────────────────────────

const hints = (now, until, starts, tz) => P.buildTimelineHints(new Date(now), until, starts, tz);

test('timelineHints：設計の例（予定の開始・Paris の次の 0:00・validUntil）と、除外・重複・昇順', () => {
  assert.deepEqual(hints('2026-12-20T00:10:00.000Z', '2026-12-27T00:10:00.000Z', ['2026-12-20T08:30:00.000Z'], 'Europe/Paris'),
    ['2026-12-20T08:30:00.000Z', '2026-12-20T23:00:00.000Z', '2026-12-27T00:10:00.000Z']);
  // 過去の開始・ちょうど今・validUntil 以降・読めない値・重複は入れない。昇順
  assert.deepEqual(hints('2026-12-20T12:00:00.000Z', '2026-12-22T00:00:00.000Z',
    ['2026-12-21T10:00:00.000Z', '2026-12-20T11:59:59.999Z', '2026-12-20T12:00:00.000Z', '2026-12-22T00:00:00.000Z', '2026-12-30T00:00:00.000Z', 'garbage', '2026-12-21T10:00:00.000Z', '2026-12-20T13:00:00.000Z'], 'Europe/Paris'),
  ['2026-12-20T13:00:00.000Z', '2026-12-20T23:00:00.000Z', '2026-12-21T10:00:00.000Z', '2026-12-22T00:00:00.000Z']);
  // 日付の変わり目が validUntil より後なら入れない
  assert.deepEqual(hints('2026-12-20T12:00:00.000Z', '2026-12-20T20:00:00.000Z', [], 'Europe/Paris'), ['2026-12-20T20:00:00.000Z']);
  // 時刻帯が読めなくても落ちない（UTC として扱う）
  assert.deepEqual(hints('2026-12-20T12:00:00.000Z', '2026-12-27T12:00:00.000Z', [], 'Mars/Base').at(0), '2026-12-21T00:00:00.000Z');
});

test('timelineHints：最大24個。切る時は早い方を残し、validUntil は必ず最後に残す（受け手が locked へ切り替える時刻）', () => {
  const starts = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 11, 20, 13, i)).toISOString());
  const until = '2026-12-27T12:00:00.000Z';
  const h = hints('2026-12-20T12:00:00.000Z', until, starts, 'Europe/Paris');
  assert.equal(h.length, APPLE_COMPANION.timelineHintsMax);
  assert.equal(h.at(-1), until);
  assert.deepEqual(h.slice(0, 23), starts.slice(0, 23));
  assert.deepEqual([...h].sort(), h);
  assert.equal(new Set(h).size, h.length);
  // 日付の変わり目が早ければ、それも早い方に入る
  const early = hints('2026-12-20T22:30:00.000Z', until, starts.map((_, i) => new Date(Date.UTC(2026, 11, 20, 22, 31 + i)).toISOString()), 'Europe/Paris');
  assert.equal(early.length, 24);
  assert.equal(early.at(-1), until);
});

test('時刻：日付の変わり目が、時刻帯・夏時間・日付変更線で設計どおり（時刻帯は引数。process.env.TZ に頼らない）', () => {
  const U = '2030-01-01T00:00:00.000Z';
  const next = (now, tz) => hints(now, U, [], tz)[0];
  // Paris：通常の日
  assert.equal(next('2026-12-20T12:00:00.000Z', 'Europe/Paris'), '2026-12-20T23:00:00.000Z');
  // Paris：春の夏時間（2026-03-29 は23時間の日。0:00 が +01:00 → 翌日の 0:00 が +02:00）
  assert.equal(next('2026-03-28T12:00:00.000Z', 'Europe/Paris'), '2026-03-28T23:00:00.000Z');
  assert.equal(next('2026-03-29T12:00:00.000Z', 'Europe/Paris'), '2026-03-29T22:00:00.000Z');
  // Paris：秋（2026-10-25 は25時間の日）
  assert.equal(next('2026-10-24T12:00:00.000Z', 'Europe/Paris'), '2026-10-24T22:00:00.000Z');
  assert.equal(next('2026-10-25T10:00:00.000Z', 'Europe/Paris'), '2026-10-25T23:00:00.000Z');
  // 今がちょうど 0:00 の直前・直後
  assert.equal(next('2026-12-20T22:59:59.999Z', 'Europe/Paris'), '2026-12-20T23:00:00.000Z');
  assert.equal(next('2026-12-20T23:00:00.000Z', 'Europe/Paris'), '2026-12-21T23:00:00.000Z');
  // 日付変更線の両側（+14 と -11）
  assert.equal(next('2026-12-20T12:00:00.000Z', 'Pacific/Kiritimati'), '2026-12-21T10:00:00.000Z');
  assert.equal(next('2026-12-20T12:00:00.000Z', 'Pacific/Pago_Pago'), '2026-12-21T11:00:00.000Z');
  // 30分の夏時間（Lord Howe：2026-10-04 2:00 に +10:30 → +11）
  assert.equal(next('2026-10-03T12:00:00.000Z', 'Australia/Lord_Howe'), '2026-10-03T13:30:00.000Z');
  assert.equal(next('2026-10-04T00:00:00.000Z', 'Australia/Lord_Howe'), '2026-10-04T13:00:00.000Z');
  // 日付が飛んだ日（Samoa 2011-12-30 は存在しない日：0:00 は切り替えの瞬間）
  assert.equal(next('2011-12-29T12:00:00.000Z', 'Pacific/Apia'), '2011-12-30T10:00:00.000Z');
  // 0:00 が存在しない夏時間（America/Sao_Paulo の2018-11-04 は 0:00→1:00）
  assert.equal(next('2018-11-03T12:00:00.000Z', 'America/Sao_Paulo'), '2018-11-04T03:00:00.000Z');
  // 射影を通しても同じ（today.dateLocal と hints）
  for (const [now, tz, date, hint] of [
    ['2026-12-20T12:00:00.000Z', 'Pacific/Kiritimati', '2026-12-21', '2026-12-21T10:00:00.000Z'],
    ['2026-12-20T12:00:00.000Z', 'Pacific/Pago_Pago', '2026-12-20', '2026-12-21T11:00:00.000Z'],
    ['2026-03-29T12:00:00.000Z', 'Europe/Paris', '2026-03-29', '2026-03-29T22:00:00.000Z'],
  ]) {
    const sn = widget({ now: new Date(now), tz, state: stateOf({}) }).snapshot;
    assert.equal(sn.today.dateLocal, date, `${tz} ${now}`);
    assert.equal(sn.timelineHints[0], hint, `${tz} ${now}`);
    assert.equal(sn.timelineHints.at(-1), sn.validUntil);
  }
});

test('時刻：予定の startsAt と dateLocal は旅行先の時刻帯での値（夏時間の切り替え・日付変更線をまたぐ旅行）。reminder の timeText も旅行先の HH:mm', () => {
  const s = stateOf({ events: [
    mkEvent(1, { startsLocal: '2026-03-29T01:30', tz: 'Europe/Paris' }),
    mkEvent(2, { startsLocal: '2026-03-29T02:30', tz: 'Europe/Paris' }), // 存在しない時刻：直後の 03:30+02:00 ではなく 03:30 の有効な時刻へ進む
    mkEvent(3, { startsLocal: '2026-03-29T03:30', tz: 'Europe/Paris' }),
    mkEvent(4, { startsLocal: '2026-03-30', tz: 'Pacific/Kiritimati', allDay: true }),
    mkEvent(5, { startsLocal: '2026-03-29T23:00', tz: 'Pacific/Pago_Pago' }),
  ] });
  const now = new Date('2026-03-29T00:30:00.000Z');
  const r = watch({ state: s, now, tz: 'Europe/Paris', trip: { id: 1, name: 'T', startDate: '2026-03-28', endDate: '2026-03-31' } }).snapshot;
  const byId = Object.fromEntries(r.events.map((e) => [e.id, e]));
  assert.equal(byId.e1.startsAt, '2026-03-29T00:30:00.000Z');
  assert.equal(byId.e2.startsAt, '2026-03-29T01:30:00.000Z', '存在しない 02:30 は 03:30+02:00（=01:30Z）');
  assert.equal(byId.e3.startsAt, '2026-03-29T01:30:00.000Z');
  assert.equal(byId.e4.startsAt, '2026-03-29T10:00:00.000Z', '終日は旅行先のその日の 0:00（+14）');
  assert.equal(byId.e5.startsAt, '2026-03-30T10:00:00.000Z', 'Pago_Pago（-11）');
  for (const e of r.events) assert.equal(e.dateLocal, e.id === 'e4' ? '2026-03-30' : e.id === 'e5' ? '2026-03-29' : '2026-03-29');
  // 同じ入力を別の tz 引数にしても、予定の値は予定自身の tz で決まる（旅行先の時刻帯 tz は「今日」だけを決める）
  const r2 = watch({ state: s, now, tz: 'Asia/Tokyo', trip: { id: 1, name: 'T', startDate: '2026-03-28', endDate: '2026-03-31' } }).snapshot;
  assert.deepEqual(r2.events.map((e) => e.startsAt), r.events.map((e) => e.startsAt));
});

// ─── 7. 大きさ（pp12-16 §3-4） ───────────────────────────────────────────────────────────────────────────────

/** 最大の量の見本：予定200（メモ1000文字）・持ち物と買い物 各300（4バイトの文字の80文字の題名）・リマインダー100。Watch の上限（128KB）を超える */
function huge() {
  const evs = [];
  for (let i = 0; i < 200; i++) evs.push(mkEvent(i, { title: '😀'.repeat(80), memo: 'あ'.repeat(1000), startsLocal: `2026-12-${String(18 + (i % 5)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:${String(Math.floor(i / 24)).padStart(2, '0')}` }));
  const items = [];
  for (let i = 0; i < 300; i++) { items.push(mkItem(i, 'packing', { title: '😀'.repeat(80), category: 'other' })); items.push(mkItem(i, 'shopping', { title: '😀'.repeat(80), category: 'う'.repeat(30) })); }
  const rems = Array.from({ length: 100 }, (_, i) => mkRem(i, { title: '😀'.repeat(80), trigger: { kind: 'absolute', atLocal: `2026-12-21T${String(i % 24).padStart(2, '0')}:${String(Math.floor(i / 24)).padStart(2, '0')}`, tz: 'Europe/Paris' } }));
  return stateOf({ events: evs, listItems: items, reminders: rems });
}

test('大きさ：最大の量の Watch の context は 128KB 以下に削られる。JSON として読め、必須の欄が残り、「一部だけ表示」の文が入る', () => {
  const r = watch({ state: huge() });
  assert.equal(r.write, true);
  assert.equal(r.trimmed, true);
  const text = JSON.stringify(r.snapshot);
  assert.ok(Buffer.byteLength(text) <= APPLE_COMPANION.watchMaxBytes, `${Buffer.byteLength(text)} バイト`);
  assert.ok(P.projectionBytes(r.snapshot) <= APPLE_COMPANION.watchMaxBytes);
  assert.deepEqual(JSON.parse(text), r.snapshot, 'JSON として読める');
  for (const k of ['version', 'kind', 'generatedAt', 'validUntil', 'access', 'locked', 'lockedReason', 'lang', 'variant', 'links', 'labels', 'trip', 'days', 'events', 'reminders', 'packing', 'shopping', 'ack']) assert.ok(k in r.snapshot, k);
  assert.equal(r.snapshot.labels['trimmed.partial'], 'trimmed.partial');
  assert.equal(r.snapshot.locked, false);
  // 削られる前（上限なし）は上限より大きい（見本が上限を超えている）
  const full = watch({ state: huge(), limits: { watchMaxBytes: 100_000_000 } });
  assert.ok(P.projectionBytes(full.snapshot) > APPLE_COMPANION.watchMaxBytes);
  assert.equal(full.trimmed, false);
  assert.equal('trimmed.partial' in full.snapshot.labels, false);
});

test('大きさ：設計の削る順（memo を100文字へ → 今日より前の予定 → 完了したリマインダー → チェック済みの項目 → 後ろから）。1段ずつ上限を下げて確かめる', () => {
  const evs = [];
  for (let i = 0; i < 45; i++) evs.push(mkEvent(i, { memo: 'あ'.repeat(300), startsLocal: `2026-12-${i < 15 ? '18' : i < 30 ? '20' : '21'}T${String(i % 15).padStart(2, '0')}:00` }));
  const items = [];
  for (let i = 0; i < 30; i++) { items.push(mkItem(i, 'packing', { checked: i % 3 === 0 })); items.push(mkItem(i, 'shopping', { checked: i % 3 === 0 })); }
  const rems = [];
  for (let i = 0; i < 20; i++) rems.push(mkRem(i, i % 2 === 0 ? { doneAt: '2026-12-20T09:00:00.000Z' } : {}));
  const s = stateOf({ events: evs, listItems: items, reminders: rems });
  const at = (limit) => watch({ state: s, limits: { watchMaxBytes: limit } });
  const full = at(100_000_000);
  const S0 = P.projectionBytes(full.snapshot);
  const stage = (r) => ({
    memoMax: Math.max(...r.snapshot.events.map((e) => [...e.memo].length)),
    past: r.snapshot.events.filter((e) => e.dateLocal < '2026-12-20').length,
    done: r.snapshot.reminders.filter((x) => x.done).length,
    checked: r.snapshot.packing.filter((i) => i.checked).length + r.snapshot.shopping.filter((i) => i.checked).length,
    packing: r.snapshot.packing.length, shopping: r.snapshot.shopping.length, reminders: r.snapshot.reminders.length, events: r.snapshot.events.length,
  });
  const s0 = stage(full);
  assert.deepEqual([s0.memoMax, s0.past > 0, s0.done > 0, s0.checked > 0], [300, true, true, true]);
  const r1 = at(S0 - 1);
  assert.equal(r1.trimmed, true);
  assert.deepEqual(stage(r1), { ...s0, memoMax: 100 }, '1段目：memo だけが縮む');
  const B1 = P.projectionBytes(r1.snapshot);
  const r2 = at(B1 - 1);
  assert.deepEqual(stage(r2), { ...s0, memoMax: 100, past: 0, events: s0.events - s0.past }, '2段目：今日より前の予定');
  const B2 = P.projectionBytes(r2.snapshot);
  const r3 = at(B2 - 1);
  assert.deepEqual(stage(r3), { ...stage(r2), done: 0, reminders: s0.reminders - s0.done }, '3段目：完了したリマインダー');
  const B3 = P.projectionBytes(r3.snapshot);
  const r4 = at(B3 - 1);
  assert.deepEqual(stage(r4), { ...stage(r3), checked: 0, packing: s0.packing - s0.checked / 2, shopping: s0.shopping - s0.checked / 2 }, '4段目：チェック済みの項目');
  const B4 = P.projectionBytes(r4.snapshot);
  // 5段目：後ろから。買い物 → 持ち物 → リマインダー → 予定の順に、収まる最大の件数を残す
  const r5 = at(B4 - 1);
  const st5 = stage(r5);
  assert.ok(st5.shopping < stage(r4).shopping, '買い物から削る');
  assert.deepEqual([st5.packing, st5.reminders, st5.events], [stage(r4).packing, stage(r4).reminders, stage(r4).events]);
  assert.ok(P.projectionBytes(r5.snapshot) <= B4 - 1);
  assert.equal(P.projectionBytes(at(P.projectionBytes(r5.snapshot)).snapshot) <= P.projectionBytes(r5.snapshot), true);
  // 買い物を空にしても足りない時は持ち物へ・さらにリマインダー・予定へ進む
  const noShop = at(P.projectionBytes({ ...r4.snapshot, shopping: [] }) - 1);
  assert.equal(noShop.snapshot.shopping.length, 0);
  assert.ok(noShop.snapshot.packing.length < stage(r4).packing);
  const noPack = at(P.projectionBytes({ ...r4.snapshot, shopping: [], packing: [] }) - 1);
  assert.deepEqual([noPack.snapshot.shopping.length, noPack.snapshot.packing.length], [0, 0]);
  assert.ok(noPack.snapshot.reminders.length < stage(r4).reminders);
  const noRem = at(P.projectionBytes({ ...r4.snapshot, shopping: [], packing: [], reminders: [] }) - 1);
  assert.deepEqual([noRem.snapshot.shopping.length, noRem.snapshot.packing.length, noRem.snapshot.reminders.length], [0, 0, 0]);
  assert.ok(noRem.snapshot.events.length < stage(r4).events);
  for (const r of [r1, r2, r3, r4, r5, noShop, noPack, noRem]) assert.deepEqual(JSON.parse(JSON.stringify(r.snapshot)), r.snapshot);
});

test('大きさ：残す件数は「収まる最大」。1件足すと上限を超える', () => {
  const items = Array.from({ length: 300 }, (_, i) => mkItem(i, 'shopping', { title: '😀'.repeat(80) }));
  const s = stateOf({ listItems: items });
  const limit = 20_000;
  const r = watch({ state: s, limits: { watchMaxBytes: limit } });
  assert.ok(P.projectionBytes(r.snapshot) <= limit);
  const n = r.snapshot.shopping.length;
  assert.ok(n > 0 && n < 300);
  const plusOne = { ...r.snapshot, shopping: watch({ state: s, limits: { watchMaxBytes: 100_000_000 } }).snapshot.shopping.slice(0, n + 1) };
  assert.ok(P.projectionBytes(plusOne) > limit, '1件足すと超える');
});

test('大きさ：ウィジェット（32KB）。小さい上限で削る順を確かめる・「一部だけ表示」の文は上限の中に入る・収まらない時は書かない', () => {
  const evs = Array.from({ length: 10 }, (_, i) => mkEvent(i, { title: 'あ'.repeat(80), startsLocal: `2026-12-2${i < 5 ? 0 : 1}T${String(13 + (i % 5)).padStart(2, '0')}:00` }));
  const items = [];
  for (let i = 0; i < 10; i++) { items.push(mkItem(i, 'packing', { title: 'い'.repeat(80), checked: i >= 6 })); items.push(mkItem(i, 'shopping', { title: 'う'.repeat(80), checked: i >= 6 })); }
  const rems = Array.from({ length: 10 }, (_, i) => mkRem(i, { title: 'え'.repeat(80), trigger: { kind: 'absolute', atLocal: `2026-12-20T${String(14 + (i % 8)).padStart(2, '0')}:00`, tz: 'Europe/Paris' } }));
  const s = stateOf({ events: evs, listItems: items, reminders: rems });
  const at = (limit) => widget({ state: s, limits: { widgetMaxBytes: limit } });
  const full = at(100_000_000);
  const S0 = P.projectionBytes(full.snapshot);
  assert.ok(S0 < APPLE_COMPANION.widgetMaxBytes, '上限の既定の中に収まる量');
  assert.equal(full.trimmed, false);
  const r1 = at(S0 - 1);
  assert.equal(r1.trimmed, true);
  assert.ok(P.projectionBytes(r1.snapshot) <= S0 - 1);
  assert.equal(r1.snapshot.packing.items.filter((i) => i.checked).length + r1.snapshot.shopping.items.filter((i) => i.checked).length, 0, 'チェック済みの項目から削る');
  assert.equal(r1.snapshot.events.length, full.snapshot.events.length);
  assert.equal(r1.snapshot.packing.total, full.snapshot.packing.total, 'total は全件のまま');
  assert.equal(r1.snapshot.labels['trimmed.partial'], 'trimmed.partial');
  const tiny = at(P.projectionBytes({ ...r1.snapshot, shopping: { ...r1.snapshot.shopping, items: [] }, packing: { ...r1.snapshot.packing, items: [] }, reminders: [] }) - 1);
  assert.equal(tiny.snapshot.events.length < full.snapshot.events.length, true);
  assert.deepEqual(tiny.snapshot.timelineHints.at(-1), tiny.snapshot.validUntil, '削っても validUntil の hint は残る');
  assert.deepEqual(at(10), { write: false, reason: 'too_large' });
  assert.deepEqual(watch({ limits: { watchMaxBytes: 10 } }), { write: false, reason: 'too_large' });
});

test('大きさ：JSON の逃げ字（制御文字・引用符・半端なサロゲート・4バイトの文字）を数え間違えない。utf8Length は Buffer と一致する', () => {
  const rnd = rng(20261204);
  const alphabet = ['a', 'あ', '😀', '\u0001', '\n', '"', '\\', '\ud800', '\udc00', ' ', 'é', '\u0000', '€'];
  for (let n = 0; n < 500; n++) {
    let s = '';
    for (let i = 0, len = Math.floor(rnd() * 40); i < len; i++) s += alphabet[Math.floor(rnd() * alphabet.length)];
    assert.equal(P.utf8Length(JSON.stringify(s)), Buffer.byteLength(JSON.stringify(s), 'utf8'), JSON.stringify(s));
    assert.equal(P.projectionBytes({ s }), Buffer.byteLength(JSON.stringify({ s }), 'utf8'));
  }
  // 制御文字・半端なサロゲートだらけの題名でも上限以下
  const nasty = ['\u0001', '\ud800', '"', '😀'];
  const items = Array.from({ length: 300 }, (_, i) => mkItem(i, 'shopping', { title: nasty[i % 4].repeat(80) }));
  const r = watch({ state: stateOf({ listItems: items }) });
  assert.equal(r.write, true);
  assert.ok(Buffer.byteLength(JSON.stringify(r.snapshot)) <= APPLE_COMPANION.watchMaxBytes);
  assert.deepEqual(JSON.parse(JSON.stringify(r.snapshot)), r.snapshot);
  // 直接：1・2・3・4バイトの文字。半端なサロゲートは JSON の逃げ字（6文字）を見越して6と数える（Buffer は3）
  const HI = String.fromCharCode(0xd800);
  const LO = String.fromCharCode(0xdc00);
  assert.deepEqual(['a', 'é', '€', '😀', HI, LO, `a${HI}b`, `${LO}${HI}`].map((x) => P.utf8Length(x)), [1, 2, 3, 4, 6, 6, 8, 12]);
  assert.equal(P.utf8Length(''), 0);
  // clipChars は絵文字の対を切らない
  assert.equal(P.clipChars('😀😀😀', 2), '😀😀');
  assert.equal(P.clipChars(123, 5), '');
  assert.equal(P.clipChars('abc', 0), '');
});

// ─── 8. 乱数ではなく決めた種からの性質の試験（全組で上限・読める JSON・locked の無漏れ） ───────────────────────

test('性質（種 20261204・600件）：どの入力でも 上限以下・JSON として読める・locked は目印なし・件数の上限・hints は昇順で validUntil で終わる', () => {
  const rnd = rng(20261204);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const TZS = ['Europe/Paris', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Australia/Lord_Howe', 'America/Sao_Paulo', 'UTC', 'Pacific/Apia', 'Nope/Zone', null];
  const TITLES = ['MK-plain', 'MK-' + 'あ'.repeat(120), 'MK-😀😀😀', 'MK-\u0001\u0002', 'MK-\ud800x', 'MK-"quote"\\', ''];
  let wrote = 0;
  for (let n = 0; n < 600; n++) {
    const events = Array.from({ length: Math.floor(rnd() * 30) }, (_, i) => mkEvent(i, {
      title: pick(TITLES), memo: pick(TITLES).repeat(Math.floor(rnd() * 400)), startsLocal: `2026-12-${String(15 + Math.floor(rnd() * 12)).padStart(2, '0')}T${String(Math.floor(rnd() * 24)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`,
      allDay: rnd() < 0.1 ? false : false, tz: pick(['Europe/Paris', 'Asia/Tokyo']),
    }));
    const listItems = Array.from({ length: Math.floor(rnd() * 60) }, (_, i) => mkItem(i, pick(['packing', 'shopping']), { title: pick(TITLES), checked: rnd() < 0.4, category: rnd() < 0.5 ? null : pick(TITLES) }));
    const reminders = Array.from({ length: Math.floor(rnd() * 30) }, (_, i) => mkRem(i, { title: pick(TITLES), doneAt: rnd() < 0.3 ? '2026-12-20T09:00:00.000Z' : null, trigger: { kind: 'absolute', atLocal: `2026-12-${String(18 + Math.floor(rnd() * 8)).padStart(2, '0')}T10:00`, tz: 'Europe/Paris' } }));
    const access = pick(['hidden', 'upsell', 'read_only', 'full', 'full', 'full']);
    const loadStatus = pick(LOADS);
    const limits = { widgetMaxBytes: pick([200, 1500, 4000, 32768]), watchMaxBytes: pick([300, 3000, 20000, 131072]) };
    const common = input({
      state: stateOf({ events, listItems, reminders }), access, loadStatus, limits, tz: pick(TZS),
      now: new Date(Date.UTC(2026, 11, 14 + Math.floor(rnd() * 14), Math.floor(rnd() * 24), Math.floor(rnd() * 60), Math.floor(rnd() * 60), Math.floor(rnd() * 1000))),
      trip: rnd() < 0.15 ? null : { id: 1, name: pick(TITLES), startDate: rnd() < 0.5 ? '2026-12-18' : null, endDate: rnd() < 0.5 ? '2026-12-24' : null },
      entitlementExpiresAt: pick([null, undefined, '2026-12-22T00:00:00.000Z', '2025-01-01T00:00:00.000Z', 'x']),
      variant: pick(['prod', 'dev-isolated']),
    });
    for (const [kind, r, limit] of [['widget', P.buildAppleWidgetSnapshot(common), limits.widgetMaxBytes], ['watch', P.buildWatchContext(common), limits.watchMaxBytes]]) {
      const label = `#${n} ${kind} ${access} ${loadStatus.status}`;
      if (!r.write) {
        assert.ok(r.reason === 'too_large' || (access === 'full' && ['loading', 'blocked'].includes(loadStatus.status)), label);
        continue;
      }
      wrote++;
      const text = JSON.stringify(r.snapshot);
      assert.ok(Buffer.byteLength(text) <= limit || (r.snapshot.locked && limit < 400), `${label}：${Buffer.byteLength(text)} > ${limit}`);
      assert.deepEqual(JSON.parse(text), r.snapshot, label);
      if (access !== 'full') assert.ok(!text.includes('MK-'), `${label}：漏れ`);
      assert.equal(r.snapshot.locked, access !== 'full', label);
      if (!r.snapshot.locked) {
        const cap = kind === 'widget' ? APPLE_COMPANION.widgetMaxEvents : APPLE_COMPANION.watchMaxEvents;
        assert.ok(r.snapshot.events.length <= cap, label);
        if (kind === 'widget') {
          assert.ok(r.snapshot.reminders.length <= 10 && r.snapshot.packing.items.length <= 10 && r.snapshot.shopping.items.length <= 10, label);
          const h = r.snapshot.timelineHints;
          assert.ok(h.length >= 1 && h.length <= 24, label);
          assert.deepEqual([...h].sort(), h, label);
          assert.equal(h.at(-1), r.snapshot.validUntil, label);
          assert.ok(h.every((x) => x > r.snapshot.generatedAt), label);
        } else {
          assert.ok(r.snapshot.reminders.length <= 100 && r.snapshot.packing.length <= 300 && r.snapshot.shopping.length <= 300 && r.snapshot.days.length <= 60, label);
        }
      }
    }
  }
  assert.ok(wrote > 600, `書いた件数 ${wrote}`);
});

// ─── 9. 静的な規則（純粋な core） ───────────────────────────────────────────────────────────────────────────

test('静的：apple-projection-core.ts は純粋（async・await・通信・時計の直読み・乱数・実行環境の時刻帯・react-native・expo を使わない）。取り込みは許可リストだけ', () => {
  const source = fs.readFileSync(new URL('src/lib/proplus/apple-projection-core.ts', ROOT), 'utf8');
  assert.deepEqual(pureCoreViolations(source, 'apple-projection-core.ts'), []);
  assert.deepEqual(pureCoreImportViolations(source, {
    '@/config/apple-companion': ['APPLE_COMPANION', 'APPLE_EXTERNAL_LINK'],
    '@/i18n/i18n-core': ['AppLanguage'],
    './proplus-permissions-core': ['proPlusCapability'],
    './proplus-access-core': ['ProPlusAccess'],
    './proplus-projection-core': ['buildWidgetSnapshot', 'lockedReasonOf', 'projectionValidUntil', 'projectionWriteMode', 'PROJECTION_VERSION', 'ProjectionLocked'],
    './proplus-reminders-core': ['isReminderActive', 'reminderFireAt'],
    './proplus-watch-ops-core': ['WatchOpAck', 'WatchOpResult'],
    './trip-events-core': ['eventRange', 'isValidTimeZone', 'localToDate', 'parseLocal', 'TripEvent'],
    './proplus-v2-core': ['EMPTY_PROPLUS_STATE_V2', 'isLive', 'ListItem', 'ProPlusLoadStatus', 'ProPlusStateV2'],
  }, 'apple-projection-core.ts'), []);
  // 検査そのものが働く（悪い例を止める）
  for (const bad of ['const x = Date.now();', 'const x = new Date();', 'const x = Math.random();', 'async function f() {}', 'const f = async () => 1;', 'async function g() { await 1; }',
    'const x = new Date(1).getHours();', 'const s = new Date(1).toLocaleString();', 'const t = process.env.TZ;', 'fetch("u");', 'const p = Promise.resolve(1);', 'const x = Date();', 'const x = (Date as any)["now"]();']) {
    assert.ok(pureCoreViolations(bad).length > 0, bad);
  }
  assert.deepEqual(pureCoreViolations('const x = new Date(5).getTime(); const y = Date.UTC(2020, 1, 1);'), []);
});

test('静的：既存の W-12 の core・設定の既存の値を変えていない（既存の定数・関数の形）', () => {
  assert.deepEqual([APPLE_COMPANION.widgetMaxEvents, APPLE_COMPANION.widgetMaxReminders, APPLE_COMPANION.widgetMaxListItems, APPLE_COMPANION.projectionMaxAgeDays], [10, 10, 10, 7]);
  assert.deepEqual([APPLE_COMPANION.widgetMaxBytes, APPLE_COMPANION.watchMaxBytes], [32768, 131072]);
  assert.deepEqual(
    [APPLE_COMPANION.watchMaxEvents, APPLE_COMPANION.watchMaxReminders, APPLE_COMPANION.watchMaxListItems, APPLE_COMPANION.watchMaxDays, APPLE_COMPANION.watchMemoMaxChars, APPLE_COMPANION.watchMemoTrimmedChars, APPLE_COMPANION.watchMaxAck, APPLE_COMPANION.timelineHintsMax],
    [200, 100, 300, 60, 300, 100, 100, 24],
  );
  assert.equal(W12.PROJECTION_VERSION, 1);
  assert.equal(P.PROJECTION_VERSION, 1);
  assert.equal(Access.getProPlusAccess({ flagEnabled: true, hasProPlus: true, hasExistingData: false }), 'full');
});

// ─── 10. 境界（上限ちょうど・id の長さ・日付の境・HH:mm の形） ─────────────────────────────────────────────────

test('境界：上限ちょうどは削らない・1バイト下げると削る（ウィジェット・Watch）', () => {
  const evs = Array.from({ length: 6 }, (_, i) => mkEvent(i, { title: 'あ'.repeat(80), memo: 'い'.repeat(300), startsLocal: `2026-12-2${i % 2}T1${i}:00` }));
  const items = Array.from({ length: 12 }, (_, i) => mkItem(i, i % 2 ? 'packing' : 'shopping', { title: 'う'.repeat(80), checked: i % 3 === 0 }));
  const s = stateOf({ events: evs, listItems: items });
  for (const [kind, build, key] of [['widget', P.buildAppleWidgetSnapshot, 'widgetMaxBytes'], ['watch', P.buildWatchContext, 'watchMaxBytes']]) {
    const S0 = P.projectionBytes(build(input({ state: s, limits: { [key]: 100_000_000 } })).snapshot);
    const exact = build(input({ state: s, limits: { [key]: S0 } }));
    assert.equal(exact.trimmed, false, `${kind}：上限ちょうどは削らない`);
    assert.equal(P.projectionBytes(exact.snapshot), S0);
    const below = build(input({ state: s, limits: { [key]: S0 - 1 } }));
    assert.equal(below.trimmed, true, `${kind}：1バイト下げると削る`);
    // 削った結果ちょうどの大きさを上限にしても、同じ結果（収まる最大）
    const B = P.projectionBytes(below.snapshot);
    assert.deepEqual(build(input({ state: s, limits: { [key]: B } })).snapshot, below.snapshot, `${kind}：削った結果の大きさちょうど`);
  }
});

test('境界：id は128文字ちょうどまで入る（129は入らない）。予定・リマインダー・持ち物・買い物・ack の全部', () => {
  const id128 = 'a'.repeat(128);
  const id129 = 'a'.repeat(129);
  const s = stateOf({
    events: [mkEvent(1, { id: id128 }), mkEvent(2, { id: id129 })],
    reminders: [mkRem(1, { id: id128 }), mkRem(2, { id: id129 }), mkRem(3, { target: { type: 'event', eventId: id128 }, trigger: { kind: 'relative', offsetMinutes: 5 } })],
    listItems: [mkItem(1, 'packing', { id: id128 }), mkItem(2, 'packing', { id: id129 }), mkItem(3, 'shopping', { id: id128 }), mkItem(4, 'shopping', { id: id129 })],
  });
  for (const r of [widget({ state: s }).snapshot, watch({ state: s }).snapshot]) {
    const ids = (a) => (Array.isArray(a) ? a : a.items).map((x) => x.id);
    assert.deepEqual(ids(r.events), [id128]);
    assert.deepEqual(ids(r.reminders).sort(), [id128, 'r3'].sort());
    assert.deepEqual(ids(r.packing), [id128]);
    assert.deepEqual(ids(r.shopping), [id128]);
  }
  assert.deepEqual(watch({ ack: [{ opId: id128, result: 'applied' }, { opId: id129, result: 'applied' }] }).snapshot.ack, [{ opId: id128, result: 'applied' }]);
});

test('境界：1日の旅行（開始=終了）の日付の一覧・今日の始まりちょうどのリマインダー・翌日に完了した物・0:05 の HH:mm', () => {
  const s = stateOf({ events: [mkEvent(1)], reminders: [
    mkRem(1, { trigger: { kind: 'absolute', atLocal: '2026-12-20T00:00', tz: 'Europe/Paris' } }),
    mkRem(2, { trigger: { kind: 'absolute', atLocal: '2026-12-19T23:59', tz: 'Europe/Paris' } }),
    mkRem(3, { trigger: { kind: 'absolute', atLocal: '2026-12-20T00:05', tz: 'Europe/Paris' } }),
    mkRem(4, { doneAt: '2026-12-21T09:00:00.000Z' }),
    mkRem(5, { doneAt: '2026-12-19T23:00:00.000Z', trigger: { kind: 'absolute', atLocal: '2026-12-20T10:00', tz: 'Europe/Paris' } }),
    mkRem(6, { doneAt: '2026-12-20T23:00:00.000Z', trigger: { kind: 'absolute', atLocal: '2026-12-20T10:00', tz: 'Europe/Paris' } }),
  ] });
  const r = watch({ state: s, trip: { id: 1, name: 'T', startDate: '2026-12-20', endDate: '2026-12-20' } }).snapshot;
  assert.deepEqual(r.days.map((d) => d.dateLocal), ['2026-12-20'], '開始=終了は1日');
  assert.deepEqual(r.trip.startDate, '2026-12-20');
  // 今日（Paris 12-20）の始まりちょうど（12-19T23:00Z）は入る・1分前は入らない。昨日 23:00Z の完了は今日の完了。今日の終わり（12-20T23:00Z）ちょうどの完了は入らない
  assert.deepEqual(r.reminders.map((x) => [x.id, x.timeText, x.done]), [['r1', '00:00', false], ['r3', '00:05', false], ['r5', '10:00', true]]);
  // 旅行先の時刻帯での HH:mm（実行環境の時刻帯でない）
  const k = widget({ state: stateOf({ events: [mkEvent(1)], reminders: [mkRem(1, { trigger: { kind: 'absolute', atLocal: '2026-12-21T09:07', tz: 'Pacific/Kiritimati' } })] }), tz: 'Pacific/Kiritimati', now: new Date('2026-12-20T12:00:00.000Z') }).snapshot;
  assert.deepEqual(k.reminders.map((x) => [x.fireAt, x.timeText]), [['2026-12-20T19:07:00.000Z', '09:07']]);
  const p = widget({ state: stateOf({ events: [mkEvent(1)], reminders: [mkRem(1, { trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' } })] }) }).snapshot;
  assert.equal(p.reminders[0].timeText, '15:00');
});

test('境界：今日は旅行先の時刻帯で決まる（UTC の日付と違う時刻。Paris 12-21 0:30 = 12-20T23:30Z）。Watch のリマインダー・予定の「今日より前」・ウィジェットの今日', () => {
  const now = new Date('2026-12-20T23:30:00.000Z');
  const s = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-20T20:00' }), mkEvent(2, { startsLocal: '2026-12-21T09:00' })], reminders: [
    mkRem(1, { trigger: { kind: 'absolute', atLocal: '2026-12-20T23:00', tz: 'Europe/Paris' } }), // Paris では昨日（12-20T22:00Z）
    mkRem(2, { trigger: { kind: 'absolute', atLocal: '2026-12-21T00:10', tz: 'Europe/Paris' } }), // Paris では今日の 0:10（12-20T23:10Z）
    mkRem(3, { doneAt: '2026-12-20T22:30:00.000Z', trigger: { kind: 'absolute', atLocal: '2026-12-21T08:00', tz: 'Europe/Paris' } }), // 昨日（Paris）に完了
    mkRem(4, { doneAt: '2026-12-20T23:15:00.000Z', trigger: { kind: 'absolute', atLocal: '2026-12-21T08:00', tz: 'Europe/Paris' } }), // 今日（Paris）に完了
  ] });
  const r = watch({ state: s, now, tz: 'Europe/Paris' }).snapshot;
  assert.deepEqual(r.reminders.map((x) => [x.id, x.done]), [['r2', false], ['r4', true]]);
  const w = widget({ state: s, now, tz: 'Europe/Paris' }).snapshot;
  assert.equal(w.today.dateLocal, '2026-12-21');
  assert.deepEqual(w.events.map((e) => e.id), ['e2'], '今日（Paris 12-21）より前の予定は入れない');
  // 削る時の「今日より前」も旅行先の今日（12-20 の予定は削る・12-21 は残す）
  const tight = (limit) => watch({ state: s, now, tz: 'Europe/Paris', limits: { watchMaxBytes: limit } });
  const S0 = P.projectionBytes(tight(100_000_000).snapshot);
  const cut = tight(S0 - 1);
  assert.equal(cut.trimmed, true);
  assert.deepEqual(cut.snapshot.events.map((e) => e.id), ['e2']);
  assert.deepEqual(tight(S0).snapshot.events.map((e) => e.id), ['e1', 'e2']);
});
