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

// endedTripIds：終了した旅行の id（H-X25）は必須の入力。既存の試験は「終了した旅行が無い」ので空の集合を明示する
const NO_ENDED = new Set();
const input = (o = {}) => ({
  state: rich(), access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: TRIP, tz: 'Europe/Paris', endedTripIds: NO_ENDED, lang: 'ja', variant: 'prod',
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
  'link', 'links', 'listKind', 'locked', 'laterReminderAt', 'lockedReason', 'name', 'packing', 'phase', 'quickLaunch', 'reminders', 'shopping', 'startsAt', 'timeText', 'timelineHints', 'title',
  'today', 'total', 'trimmed', 'trip', 'tripId', 'upcoming', 'tz', 'unchecked', 'validUntil', 'variant', 'version'];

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
  'shopping', 'startDate', 'startsAt', 'timeText', 'title', 'total', 'totals', 'trimmed', 'trip', 'tripId', 'upcoming', 'tz', 'unchecked', 'validUntil', 'variant', 'version'];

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
  const base = W12.buildWidgetSnapshot({ state: rich(), access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: { id: 1, name: TRIP.name }, tz: 'Europe/Paris', endedTripIds: NO_ENDED }).snapshot;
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
  assert.equal(sn.labels['list.packing.unchecked'], 'list.packing.unchecked|{"count":1}', 'リストごとの件数（2つの合計は渡さない）');
  assert.equal(sn.labels['list.shopping.unchecked'], 'list.shopping.unchecked|{"count":1}');
  assert.equal('list.uncheckedCount' in sn.labels, false, '合計の鍵は無い');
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
  const table = { 'quick.camera': 'Camera', 'list.packing.unchecked': 'Unchecked {count}', 'list.shopping.unchecked': 'Shop {count}', 'today.title': '', 'list.packing': 42, 'list.shopping': 'あ'.repeat(500) };
  const sn = widget({ labels: table }).snapshot;
  assert.equal(sn.labels['quick.camera'], 'Camera');
  assert.equal(sn.labels['list.packing.unchecked'], 'Unchecked 1');
  assert.equal(sn.labels['list.shopping.unchecked'], 'Shop 1');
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
  assert.deepEqual(r.days.map((d) => d.dateLocal), ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'], '窓は「期間 ∪ 予定の日の最小〜最大」（期間の外の予定の日を含む）');
  assert.ok(r.days.every((d) => d.label === `D:${d.dateLocal}`));
  assert.deepEqual(r.events.map((e) => e.id), ['e1', 'e2', 'e3', 'e4'], 'この旅行の・生きていて・読める予定（期間の外に置いた予定も）。他の旅行・消した・読めない予定は入れない');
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
  assert.deepEqual(long.days[0], { dateLocal: '2026-12-20', label: '2026-12-20' }, '60日の窓は今日（12-20）を含む：今日から先へ60日');
  assert.equal(long.days[59].dateLocal, '2027-02-17');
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

test('H-X25：終了した旅行のリマインダーは、ウィジェットの次のリマインダーにも Watch の鳴る物にも出さない（今日完了した物は残す）。終了していない旅行・関係の無い id は今と同じ', () => {
  const doneToday = '2026-12-20T09:00:00.000Z';
  const s = stateOf({ events: [mkEvent(1)], reminders: [
    mkRem(1), mkRem(2, { trigger: { kind: 'absolute', atLocal: '2026-12-25T09:00', tz: 'Europe/Paris' } }),
    mkRem(3, { doneAt: doneToday, trigger: { kind: 'absolute', atLocal: '2026-12-20T08:00', tz: 'Europe/Paris' } }),
    mkRem(4, { tripId: 2 }),
  ] });
  const ids = (r) => r.snapshot.reminders.map((x) => x.id);
  // 終了した旅行が無い時（今まで）
  assert.deepEqual(ids(widget({ state: s })), ['r1']);
  assert.deepEqual(ids(watch({ state: s })), ['r3', 'r1', 'r2']);
  // 表示する旅行（1）が終了している：鳴る物（r1・r2）は出さない。今日完了した r3 は鳴る物ではないので Watch に残す（件数 totals も鳴る物を数えない）
  const ended = new Set([1]);
  assert.deepEqual(ids(widget({ state: s, endedTripIds: ended })), []);
  const w = watch({ state: s, endedTripIds: ended }).snapshot;
  assert.deepEqual(w.reminders.map((x) => [x.id, x.done]), [['r3', true]]);
  assert.equal(w.totals.reminders, 1);
  // 別の旅行が終了していても、関係の無い id だけでも、今まで（空の集合）と全体が同じ
  for (const other of [new Set([2]), new Set([99, 100])]) {
    assert.deepEqual(widget({ state: s, endedTripIds: other }), widget({ state: s }));
    assert.deepEqual(watch({ state: s, endedTripIds: other }), watch({ state: s }));
  }
  // 再開（集合から外す）と戻る・行は残る
  assert.deepEqual(ids(widget({ state: s, endedTripIds: new Set() })), ['r1']);
  assert.equal(s.reminders.length, 4);
  // 表示する旅行が別（2）で、その旅行が終了している
  assert.deepEqual(ids(widget({ state: s, trip: { id: 2, name: 'MK-TRIP-2' }, endedTripIds: new Set([2]) })), []);
  assert.deepEqual(ids(widget({ state: s, trip: { id: 2, name: 'MK-TRIP-2' } })), ['r4']);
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
  assert.deepEqual(h.slice(0, 22), starts.slice(0, 22), '予定は早い方から22個');
  assert.equal(h[22], '2026-12-20T23:00:00.000Z', '次の日付の変わり目（Paris の 0:00）は予定が多くても残る');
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
  // 5段目：後ろから。持ち物と買い物を同じ割合で → リマインダー → 予定の順に、収まる最大の件数を残す
  const r5 = at(B4 - 1);
  const st5 = stage(r5);
  const st4 = stage(r4);
  assert.ok(st5.shopping + st5.packing < st4.shopping + st4.packing, '持ち物と買い物から削る');
  assert.ok(st5.shopping < st4.shopping || st5.packing < st4.packing);
  assert.ok(Math.abs(st5.shopping - st5.packing) <= 1, `同じ長さのリストは同じ割合で削る：${st5.packing} / ${st5.shopping}`);
  assert.deepEqual([st5.reminders, st5.events], [st4.reminders, st4.events]);
  assert.ok(P.projectionBytes(r5.snapshot) <= B4 - 1);
  assert.equal(P.projectionBytes(at(P.projectionBytes(r5.snapshot)).snapshot) <= P.projectionBytes(r5.snapshot), true);
  // 持ち物と買い物を空にしても足りない時はリマインダー・さらに予定へ進む
  const emptied = (extra) => P.projectionBytes({ ...r4.snapshot, ...extra, trimmed: { ...r4.snapshot.trimmed, packing: true, shopping: true } }); // 旗の true/false は1バイト違う：削った状態と同じ旗で数える
  const noPack = at(emptied({ shopping: [], packing: [] }) - 1);
  assert.deepEqual([noPack.snapshot.shopping.length, noPack.snapshot.packing.length], [0, 0]);
  assert.ok(noPack.snapshot.reminders.length < st4.reminders);
  const noRem = at(emptied({ shopping: [], packing: [], reminders: [] }) - 1);
  assert.deepEqual([noRem.snapshot.shopping.length, noRem.snapshot.packing.length, noRem.snapshot.reminders.length], [0, 0, 0]);
  assert.ok(noRem.snapshot.events.length < st4.events);
  for (const r of [r1, r2, r3, r4, r5, noPack, noRem]) assert.deepEqual(JSON.parse(JSON.stringify(r.snapshot)), r.snapshot);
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
  const tiny = at(P.projectionBytes({ ...r1.snapshot, shopping: { ...r1.snapshot.shopping, items: [] }, packing: { ...r1.snapshot.packing, items: [] }, reminders: [], trimmed: { ...r1.snapshot.trimmed, reminders: true } }) - 1);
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
    '@/i18n/i18n-core': ['AppLanguage', 'DEFAULT_LANGUAGE', 'isAppLanguage'],
    './proplus-permissions-core': ['proPlusCapability'],
    './proplus-access-core': ['ProPlusAccess'],
    './proplus-projection-core': ['buildWidgetSnapshot', 'lockedReasonOf', 'projectionValidUntil', 'projectionWriteMode', 'PROJECTION_VERSION', 'ProjectionLocked'],
    './proplus-reminders-core': ['isReminderActive', 'reminderFireAt'],
    './proplus-watch-ops-core': ['WatchOpAck', 'WatchOpResult'],
    './trip-events-core': ['endZone', 'eventRange', 'hasUsableEnd', 'isValidTimeZone', 'localToDate', 'parseLocal', 'EventTimes', 'TripEvent'],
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
  // ack の opId は、さらに狭い形（長さ1〜64・英数字と `_ . : -`）。64は入る・65は入らない
  const op64 = 'a'.repeat(64);
  assert.deepEqual(watch({ ack: [{ opId: op64, result: 'applied' }, { opId: 'a'.repeat(65), result: 'applied' }] }).snapshot.ack, [{ opId: op64, result: 'applied' }]);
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

// ─── 11. AW-01b：独立検品の指摘の直し（中-1 件数と大きさ／中-2 60日の窓／中-3 locked の全域）と小さな直し ───────────────────

const bytes = (v) => P.projectionBytes(v);
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NO_TRIM = { events: false, reminders: false, packing: false, shopping: false, memo: false, upcoming: false };

/** 独立検品の再現の入力（`realistic.mjs`）。id は UUID と同じ長さ（36文字）で、乱数を使わず決まった値にする */
function realistic(nEv, nPack, nShop, nRem, titleLen, memoLen, remAt = '2026-12-21T09:00') {
  return stateOf({
    events: Array.from({ length: nEv }, (_, i) => mkEvent(i, {
      id: uid(1000 + i), title: '観光の予定'.repeat(10).slice(0, titleLen), startsLocal: `2026-12-${20 + (i % 3)}T${String(8 + (i % 12)).padStart(2, '0')}:00`, memo: 'メモ'.repeat(200).slice(0, memoLen),
    })),
    reminders: Array.from({ length: nRem }, (_, i) => mkRem(i, {
      id: uid(2000 + i), title: 'リマインダー'.slice(0, titleLen), trigger: { kind: 'absolute', atLocal: remAt, tz: 'Europe/Paris' },
    })),
    listItems: [
      ...Array.from({ length: nPack }, (_, i) => mkItem(i, 'packing', { id: uid(3000 + i), title: '持ち物の名前です'.repeat(5).slice(0, titleLen), category: 'electronics' })),
      ...Array.from({ length: nShop }, (_, i) => mkItem(i, 'shopping', { id: uid(4000 + i), tripId: i % 2 ? 1 : null, title: '買い物の名前です'.repeat(5).slice(0, titleLen), category: 'おみやげ' })),
    ],
  });
}
const REAL_TRIP = { id: 1, name: 'パリ', startDate: '2026-12-18', endDate: '2026-12-24' };
const realIn = (state, o = {}) => input({ state, trip: REAL_TRIP, labels: (k) => `ラベルの文${k}`, formatEventTime: () => '09:30–11:00', categoryLabel: () => '電子機器', formatDayLabel: undefined, ...o });
const realWatch = (state, o) => P.buildWatchContext(realIn(state, o));
const BIG = 100_000_000;

test('AW-01b 中-1（検品の再現 60/300/300/20）：上限を超えても、全件数 totals と削った種類 trimmed が残る。持ち物と買い物は同じ割合で削る（買い物だけが先に消えない）', () => {
  const s = realistic(60, 300, 300, 20, 8, 30);
  const unlimited = realWatch(s, { limits: { watchMaxBytes: BIG } });
  assert.ok(bytes(unlimited.snapshot) > APPLE_COMPANION.watchMaxBytes, '再現：件数の上限の中でも、128KB を超える');
  assert.deepEqual(unlimited.snapshot.trimmed, NO_TRIM);
  const r = realWatch(s);
  assert.equal(r.write, true);
  assert.equal(r.trimmed, true);
  const sn = r.snapshot;
  assert.ok(bytes(sn) <= APPLE_COMPANION.watchMaxBytes);
  assert.deepEqual(sn.totals, { events: 60, reminders: 20, packing: { total: 300, unchecked: 300 }, shopping: { total: 300, unchecked: 300 } }, '全件数は削っても残る');
  assert.deepEqual(sn.trimmed, { ...NO_TRIM, packing: true, shopping: true });
  assert.ok(sn.packing.length > 0 && sn.shopping.length > 0, '片方（買い物）だけが空にならない');
  assert.ok(Math.abs(sn.packing.length - sn.shopping.length) <= 1, `同じ長さのリストは同じ割合で削る：${sn.packing.length} / ${sn.shopping.length}`);
  assert.ok(sn.packing.length + sn.shopping.length < 600);
  assert.equal(sn.events.length, 60);
  assert.equal(sn.reminders.length, 20);
  assert.equal(sn.labels['trimmed.partial'], 'ラベルの文trimmed.partial');
});

test('AW-01b 中-1（検品の再現 100/300/300/50）：持ち物と買い物が同じ割合で減り、予定とリマインダーは残る', () => {
  const r = realWatch(realistic(100, 300, 300, 50, 12, 60));
  assert.equal(r.trimmed, true);
  const sn = r.snapshot;
  assert.deepEqual(sn.totals, { events: 100, reminders: 50, packing: { total: 300, unchecked: 300 }, shopping: { total: 300, unchecked: 300 } });
  assert.deepEqual(sn.trimmed, { ...NO_TRIM, packing: true, shopping: true });
  assert.ok(sn.packing.length > 100 && sn.shopping.length > 100);
  assert.ok(Math.abs(sn.packing.length - sn.shopping.length) <= 1, `${sn.packing.length} / ${sn.shopping.length}`);
  assert.equal(sn.events.length, 100);
  assert.equal(sn.reminders.length, 50);
});

test('AW-01b 中-1（検品の再現 200/300/300/100 ＝ 件数の上限いっぱい）：リストとリマインダーが 0 件になっても、全件数と trimmed で「空」と「削られた」を見分けられる', () => {
  const r = realWatch(realistic(200, 300, 300, 100, 20, 100));
  assert.equal(r.write, true);
  assert.equal(r.trimmed, true);
  const sn = r.snapshot;
  assert.deepEqual([sn.packing.length, sn.shopping.length, sn.reminders.length], [0, 0, 0], '予定が先に大きさを使う（最後の手段の順は H-AW11 で Human が決める）');
  assert.deepEqual(sn.totals, { events: 200, reminders: 100, packing: { total: 300, unchecked: 300 }, shopping: { total: 300, unchecked: 300 } });
  assert.equal(sn.trimmed.packing && sn.trimmed.shopping && sn.trimmed.reminders, true);
  assert.ok(sn.totals.packing.total > sn.packing.length, '「空」ではなく「削られた」');
  assert.ok(bytes(sn) <= APPLE_COMPANION.watchMaxBytes);
});

test('AW-01b 中-1：長さの違うリスト（持ち物300・買い物30）でも、どの上限でも「片方だけ空」にならず、割合がそろう。ウィジェットも同じ', () => {
  const s = realistic(20, 300, 30, 5, 8, 30);
  const unl = realWatch(s, { limits: { watchMaxBytes: BIG } }).snapshot;
  const base = bytes(unl);
  let cut = 0;
  let fine = 0;
  for (let f = 1; f > 0.04; f -= 0.02) {
    const r = realWatch(s, { limits: { watchMaxBytes: Math.floor(base * f) } });
    if (!r.write) continue;
    const [p, h] = [r.snapshot.packing.length, r.snapshot.shopping.length];
    assert.equal(p > 0, h > 0, `${f}：持ち物 ${p} 買い物 ${h}（片方だけが空）`);
    assert.ok(Math.abs(p / 300 - h / 30) <= 2 / 30 + 1e-9, `${f}：割合が違う ${p}/300 ${h}/30`);
    if (p < 300 && r.snapshot.reminders.length === 5 && r.snapshot.events.length === 20) {
      // 割合の次の段（それぞれ1件ずつ足す）が収まらない：長い方の刻みを粗くしていない
      const more = { ...r.snapshot, packing: unl.packing.slice(0, p + 1), shopping: unl.shopping.slice(0, h + 1) };
      assert.ok(bytes(more) > Math.floor(base * f), `${f}：持ち物 ${p}・買い物 ${h} の次の段が収まる`);
      fine++;
    }
    if (p < 300) cut++;
  }
  assert.ok(cut > 10 && fine > 5, `削った回数 ${cut}・次の段を確かめた回数 ${fine}`);
  // ウィジェット（各10件）
  const w = realistic(10, 10, 10, 10, 20, 0, '2026-12-20T15:00');
  const wbase = bytes(P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: BIG } })).snapshot);
  let wcut = 0;
  for (let f = 1; f > 0.1; f -= 0.01) {
    const r = P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: Math.floor(wbase * f) } }));
    if (!r.write) continue;
    const [p, h] = [r.snapshot.packing.items.length, r.snapshot.shopping.items.length];
    assert.equal(p > 0, h > 0, `widget ${f}：持ち物 ${p} 買い物 ${h}`);
    assert.ok(Math.abs(p - h) <= 1, `widget ${f}：${p} / ${h}`);
    if (p < 10) wcut++;
  }
  assert.ok(wcut > 3, `widget 削った回数 ${wcut}`);
});

test('AW-01b 中-1：削った後も「未チェックが先」。チェック済みが残る時は、未チェックを1件も削っていない（チェック済みの項目から先に削る）', () => {
  const items = [];
  for (let i = 0; i < 300; i++) {
    items.push(mkItem(i, 'packing', { id: uid(3000 + i), checked: i % 2 === 0, title: '持ち物の名前です'.repeat(5).slice(0, 12) }));
    items.push(mkItem(i, 'shopping', { id: uid(4000 + i), checked: i % 3 === 0, title: '買い物の名前です'.repeat(5).slice(0, 12) }));
  }
  const s = stateOf({ listItems: items });
  const base = bytes(realWatch(s, { limits: { watchMaxBytes: BIG } }).snapshot);
  let withChecked = 0;
  let uncheckedOnly = 0;
  for (let f = 1; f > 0.1; f -= 0.02) {
    const r = realWatch(s, { limits: { watchMaxBytes: Math.floor(base * f) } });
    if (!r.write) continue;
    for (const [name, list] of [['packing', r.snapshot.packing], ['shopping', r.snapshot.shopping]]) {
      const firstChecked = list.findIndex((i) => i.checked);
      assert.ok(firstChecked === -1 || list.slice(firstChecked).every((i) => i.checked), `${f} ${name}：未チェックが先`);
      if (firstChecked !== -1) {
        withChecked++;
        assert.equal(list.filter((i) => !i.checked).length, r.snapshot.totals[name].unchecked, `${f} ${name}：チェック済みが残るのに未チェックを削っている`);
      } else uncheckedOnly++;
    }
  }
  assert.ok(withChecked > 0 && uncheckedOnly > 0, `${withChecked} / ${uncheckedOnly}`);
});

test('AW-01b 中-1：totals と trimmed の欄。locked は totals: null・trimmed は全部 false。empty は件数 0。ウィジェットの trimmed も種類ごと。件数の上限で切れた分は totals と比べる（予定だけは trimmed も true）', () => {
  for (const access of ['hidden', 'upsell', 'read_only']) {
    const t = watch({ access }).snapshot;
    assert.equal(t.totals, null, `${access}：件数も Pro+ の中身`);
    assert.deepEqual(t.trimmed, NO_TRIM);
    assert.ok(!JSON.stringify(t).includes('MK-'));
    assert.deepEqual(widget({ access }).snapshot.trimmed, { upcoming: false, events: false, reminders: false, packing: false, shopping: false });
  }
  const empty = watch({ loadStatus: { status: 'empty' } }).snapshot;
  assert.deepEqual(empty.totals, { events: 0, reminders: 0, packing: { total: 0, unchecked: 0 }, shopping: { total: 0, unchecked: 0 } });
  assert.deepEqual(empty.trimmed, NO_TRIM);
  const ok = watch().snapshot;
  assert.deepEqual(ok.totals, { events: 1, reminders: 1, packing: { total: 1, unchecked: 1 }, shopping: { total: 1, unchecked: 1 } });
  // 件数の上限（予定200・リマインダー100・リスト300）で切れた分：totals は全件。trimmed は予定だけ true（受け手が後の日の一覧を「全部」と言わないため）
  const many = realWatch(realistic(210, 310, 320, 110, 4, 0), { limits: { watchMaxBytes: BIG } });
  assert.deepEqual(many.snapshot.totals, { events: 210, reminders: 110, packing: { total: 310, unchecked: 310 }, shopping: { total: 320, unchecked: 320 } });
  assert.deepEqual([many.snapshot.events.length, many.snapshot.reminders.length, many.snapshot.packing.length, many.snapshot.shopping.length], [200, 100, 300, 300]);
  assert.deepEqual(many.snapshot.trimmed, { ...NO_TRIM, events: true, upcoming: true });
  assert.equal(many.trimmed, false); // 戻り値の `trimmed` は大きさで削った時だけ
  assert.ok(many.snapshot.labels['trimmed.partial']);
  // 論理削除・他の旅行の物は全件数に入れない
  const s = stateOf({ listItems: [mkItem(1, 'packing'), mkItem(2, 'packing', { deletedAt: 'x' }), mkItem(3, 'packing', { tripId: 2 }), mkItem(4, 'packing', { checked: true }), mkItem(5, 'shopping', { tripId: 2 })] });
  assert.deepEqual(watch({ state: s }).snapshot.totals.packing, { total: 2, unchecked: 1 });
  assert.deepEqual(watch({ state: s }).snapshot.totals.shopping, { total: 0, unchecked: 0 });
});

test('AW-01b 中-1：trimmed は削った段ごとに、その種類だけが true（memo → 今日より前の予定 → 完了したリマインダー → チェック済み）', () => {
  const evs = [];
  for (let i = 0; i < 45; i++) evs.push(mkEvent(i, { memo: 'あ'.repeat(300), startsLocal: `2026-12-${i < 15 ? '18' : i < 30 ? '20' : '21'}T${String(i % 15).padStart(2, '0')}:00` }));
  const items = [];
  for (let i = 0; i < 30; i++) { items.push(mkItem(i, 'packing', { checked: i % 3 === 0 })); items.push(mkItem(i, 'shopping', { checked: i % 3 === 0 })); }
  const rems = [];
  for (let i = 0; i < 20; i++) rems.push(mkRem(i, i % 2 === 0 ? { doneAt: '2026-12-20T09:00:00.000Z' } : {}));
  const s = stateOf({ events: evs, listItems: items, reminders: rems });
  const at = (limit) => watch({ state: s, limits: { watchMaxBytes: limit } });
  const full = at(BIG);
  assert.deepEqual(full.snapshot.trimmed, NO_TRIM);
  const r1 = at(bytes(full.snapshot) - 1);
  assert.deepEqual(r1.snapshot.trimmed, { ...NO_TRIM, memo: true });
  const r2 = at(bytes(r1.snapshot) - 1);
  assert.deepEqual(r2.snapshot.trimmed, { ...NO_TRIM, memo: true, events: true });
  const r3 = at(bytes(r2.snapshot) - 1);
  assert.deepEqual(r3.snapshot.trimmed, { ...NO_TRIM, memo: true, events: true, reminders: true });
  const r4 = at(bytes(r3.snapshot) - 1);
  assert.deepEqual(r4.snapshot.trimmed, { ...NO_TRIM, memo: true, events: true, reminders: true, packing: true, shopping: true });
  // 件数と trimmed が食い違わない：trimmed = 全件数（上限内）より少ない
  for (const r of [r1, r2, r3, r4]) {
    const sn = r.snapshot;
    assert.equal(sn.trimmed.events, sn.events.length < sn.totals.events);
    assert.equal(sn.trimmed.reminders, sn.reminders.length < sn.totals.reminders);
    assert.equal(sn.trimmed.packing, sn.packing.length < sn.totals.packing.total);
    assert.equal(sn.trimmed.shopping, sn.shopping.length < sn.totals.shopping.total);
  }
  // ウィジェット：種類ごと
  const wl = realistic(10, 10, 10, 10, 30, 0, '2026-12-20T15:00');
  const wfull = P.buildAppleWidgetSnapshot(realIn(wl, { limits: { widgetMaxBytes: BIG } }));
  assert.deepEqual(wfull.snapshot.trimmed, { upcoming: false, events: false, reminders: false, packing: false, shopping: false });
  const wcut = P.buildAppleWidgetSnapshot(realIn(wl, { limits: { widgetMaxBytes: bytes(wfull.snapshot) - 200 } }));
  assert.equal(wcut.trimmed, true);
  assert.equal(wcut.snapshot.trimmed.packing && wcut.snapshot.trimmed.shopping, true);
  assert.equal(wcut.snapshot.trimmed.events || wcut.snapshot.trimmed.reminders, false);
});

test('AW-01b：残す件数は「収まる最大」。持ち物と買い物（同じ割合の次の段）・リマインダー・予定の全部で、1件足すと上限を超える。ウィジェットも', () => {
  const s = realistic(60, 300, 300, 20, 8, 30);
  const full = realWatch(s, { limits: { watchMaxBytes: BIG } }).snapshot;
  const base = bytes(full);
  let group = 0;
  for (const f of [0.9, 0.7, 0.5, 0.3, 0.2, 0.12, 0.08, 0.06]) {
    const limit = Math.floor(base * f);
    const r = realWatch(s, { limits: { watchMaxBytes: limit } });
    if (!r.write) continue;
    const sn = r.snapshot;
    assert.ok(bytes(sn) <= limit);
    const upstream = sn.reminders.length === full.reminders.length && sn.events.length === full.events.length;
    if (upstream && (sn.packing.length < full.packing.length || sn.shopping.length < full.shopping.length)) {
      // 持ち物と買い物は一緒に動く：それぞれ1件ずつ足すと超える（同じ割合の次の段が収まらない）
      const more = { ...sn, packing: full.packing.slice(0, sn.packing.length + 1), shopping: full.shopping.slice(0, sn.shopping.length + 1) };
      assert.ok(bytes(more) > limit, `${f}：持ち物 ${sn.packing.length}・買い物 ${sn.shopping.length} の次の段が収まる`);
      group++;
    }
    // リマインダーは、予定がまだ削られていない時だけ「収まる最大」（予定まで削る時は、リマインダーを空にしても足りなかった）
    for (const kind of ['reminders', 'events']) {
      if (sn[kind].length >= full[kind].length || (kind === 'reminders' && sn.events.length < full.events.length)) continue;
      assert.ok(bytes({ ...sn, [kind]: full[kind].slice(0, sn[kind].length + 1) }) > limit, `${f} ${kind}：${sn[kind].length} 件で止まっているが1件足しても収まる`);
    }
  }
  assert.ok(group >= 3, `確かめた段 ${group}`);
  // 上限を細かく動かして、予定まで削る範囲を確かめる（リマインダー・予定の最大）
  const tight = realistic(60, 0, 0, 20, 8, 30);
  const tfull = realWatch(tight, { limits: { watchMaxBytes: BIG } }).snapshot;
  let single = 0;
  for (let limit = bytes(tfull) - 1; limit > bytes(tfull) * 0.1; limit -= Math.floor(bytes(tfull) / 37)) {
    const r = realWatch(tight, { limits: { watchMaxBytes: limit } });
    if (!r.write) continue;
    for (const kind of ['reminders', 'events']) {
      if (r.snapshot[kind].length >= tfull[kind].length || (kind === 'reminders' && r.snapshot.events.length < tfull.events.length)) continue;
      assert.ok(bytes({ ...r.snapshot, [kind]: tfull[kind].slice(0, r.snapshot[kind].length + 1) }) > limit, `${limit} ${kind}`);
      single++;
    }
  }
  assert.ok(single >= 10, `単独の段 ${single}`);
  // ウィジェット（各10件）
  const w = realistic(10, 10, 10, 10, 30, 0, '2026-12-20T15:00');
  const wfull = P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: BIG } })).snapshot;
  const wb = bytes(wfull);
  let wchecked = 0;
  for (let limit = wb - 1; limit > wb * 0.1; limit -= Math.floor(wb / 41)) {
    const r = P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: limit } }));
    if (!r.write) continue;
    const sn = r.snapshot;
    assert.ok(bytes(sn) <= limit);
    if (sn.reminders.length === wfull.reminders.length && sn.events.length === wfull.events.length && (sn.packing.items.length < 10 || sn.shopping.items.length < 10)) {
      const more = {
        ...sn, packing: { ...sn.packing, items: wfull.packing.items.slice(0, sn.packing.items.length + 1) },
        shopping: { ...sn.shopping, items: wfull.shopping.items.slice(0, sn.shopping.items.length + 1) },
      };
      assert.ok(bytes(more) > limit, `widget ${limit}：持ち物 ${sn.packing.items.length} 買い物 ${sn.shopping.items.length}`);
      wchecked++;
    }
    for (const kind of ['reminders', 'events']) {
      if (sn[kind].length >= wfull[kind].length || (kind === 'reminders' && sn.events.length < wfull.events.length)) continue;
      const rows = wfull[kind].slice(0, sn[kind].length + 1);
      const timelineHints = kind === 'events' ? P.buildTimelineHints(NOW, sn.validUntil, rows.map((e) => e.startsAt), 'Europe/Paris') : sn.timelineHints;
      assert.ok(bytes({ ...sn, [kind]: rows, timelineHints }) > limit, `widget ${limit} ${kind}`);
      wchecked++;
    }
  }
  assert.ok(wchecked >= 10, `widget 確かめた数 ${wchecked}`);
});

test('AW-01b：ウィジェットの最後の手段は、持ち物と買い物を同じ割合で → リマインダー → 予定の順（買い物だけ・持ち物だけが先に空にならない）', () => {
  const w = realistic(10, 10, 10, 10, 30, 0, '2026-12-20T15:00');
  const full = P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: BIG } })).snapshot;
  const at = (n) => P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: n } }));
  const partial = { 'trimmed.partial': 'ラベルの文trimmed.partial' };
  const shape = (p, h, r, e, flags) => ({
    ...full, labels: { ...full.labels, ...partial }, packing: { ...full.packing, items: full.packing.items.slice(0, p) }, shopping: { ...full.shopping, items: full.shopping.items.slice(0, h) },
    reminders: full.reminders.slice(0, r), events: full.events.slice(0, e), trimmed: { upcoming: false, events: false, reminders: false, packing: true, shopping: true, ...flags },
  });
  // リストを空にした大きさの1バイト下：リマインダーへ進む（リストは空のまま・予定はそのまま）
  const noLists = at(bytes(shape(0, 0, 10, 10, {})) - 1);
  assert.deepEqual([noLists.snapshot.packing.items.length, noLists.snapshot.shopping.items.length], [0, 0]);
  assert.ok(noLists.snapshot.reminders.length < 10);
  assert.equal(noLists.snapshot.events.length, 10);
  // リマインダーも空にした大きさの1バイト下：予定へ進む
  const noRem = at(bytes(shape(0, 0, 0, 10, { reminders: true })) - 1);
  assert.deepEqual([noRem.snapshot.packing.items.length, noRem.snapshot.shopping.items.length, noRem.snapshot.reminders.length], [0, 0, 0]);
  assert.ok(noRem.snapshot.events.length < 10);
  // 持ち物と買い物を1件ずつ残した大きさの1バイト下（リストを少し削る段）：両方が同じだけ減り、リマインダーと予定はそのまま
  const some = at(bytes(full) - 1);
  const [p, h] = [some.snapshot.packing.items.length, some.snapshot.shopping.items.length];
  assert.ok(p >= 1 && h >= 1 && Math.abs(p - h) <= 1 && p + h < 20, `${p} / ${h}`);
  assert.equal(some.snapshot.reminders.length, 10);
  assert.equal(some.snapshot.events.length, 10);
});

// ── 中-2：60日の窓 ──

const dayAdd = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test('AW-01b 中-2（検品の再現）：2026-10-01〜12-31 の旅行で、今日 12-20 の予定が Watch に入る（窓は今日を含む）', () => {
  const trip = { id: 1, name: 'T', startDate: '2026-10-01', endDate: '2026-12-31' };
  const s = stateOf({ events: [mkEvent(1, { startsLocal: '2026-10-02T10:00' }), mkEvent(2, { startsLocal: '2026-12-20T10:00' }), mkEvent(3, { startsLocal: '2026-12-21T10:00' })] });
  const sn = watch({ state: s, trip }).snapshot;
  assert.equal(sn.days.length, 60);
  assert.equal(sn.days[0].dateLocal, '2026-11-02', '今日から先（〜12-31）を取り、足りない分を今日の前から足す');
  assert.equal(sn.days[59].dateLocal, '2026-12-31');
  assert.ok(sn.days.some((d) => d.dateLocal === '2026-12-20'));
  assert.deepEqual(sn.events.map((e) => e.id), ['e2', 'e3'], '今日と明日の予定が入る（窓の外の 10-02 は入らない）');
  assert.equal(sn.totals.events, 2, '全件数は窓の中の予定');
});

test('AW-01b 中-2：窓の全ケース（旅行の途中・終わった後・始まる前・60日ちょうど・61日・期間なし・予定の日だけが60日を超える）', () => {
  const W = P.watchWindowDays;
  const range = (a, n) => Array.from({ length: n }, (_, i) => dayAdd(a, i));
  // 途中（今日の前後）
  assert.deepEqual(W('2026-12-20', '2026-10-01', '2026-12-31', [], 60), range('2026-11-02', 60));
  assert.deepEqual(W('2026-10-05', '2026-10-01', '2027-03-31', [], 60), range('2026-10-05', 60), '始まって間もない：今日から先の60日（今日の先が足りていれば、前は足さない）');
  assert.deepEqual(W('2026-11-15', '2026-10-01', '2027-03-31', [], 60), range('2026-11-15', 60), '今日の先が60日以上ある：今日から先の60日');
  // 終わった後・始まる前
  assert.deepEqual(W('2027-01-15', '2026-10-01', '2026-12-31', [], 60), range('2026-11-02', 60), '終わった後：最後の60日');
  assert.deepEqual(W('2026-09-01', '2026-10-01', '2026-12-31', [], 60), range('2026-10-01', 60), '始まる前：最初の60日');
  // 短い旅行：全部
  assert.deepEqual(W('2026-12-20', '2026-12-18', '2026-12-22', [], 60), range('2026-12-18', 5));
  assert.deepEqual(W('2027-05-01', '2026-12-18', '2026-12-22', [], 60), range('2026-12-18', 5));
  // 60日ちょうど・61日
  assert.deepEqual(W('2026-12-20', '2026-12-01', '2027-01-29', [], 60), range('2026-12-01', 60));
  assert.deepEqual(W('2026-12-01', '2026-12-01', '2027-01-30', [], 60), range('2026-12-01', 60), '61日の旅行で今日が初日：最初の60日');
  assert.deepEqual(W('2027-01-30', '2026-12-01', '2027-01-30', [], 60), range('2026-12-02', 60), '61日の旅行で今日が最終日：最後の60日');
  assert.deepEqual(W('2026-12-31', '2026-12-01', '2027-01-30', [], 60), [...range('2026-12-02', 29), ...range('2026-12-31', 31)], '途中：今日から先の31日 + 前の29日');
  // 期間なし：予定のある日（今日以降を先に・足りない分を今日より前の新しい方から）
  const dates = range('2026-10-01', 150); // 10-01〜2027-02-27
  assert.deepEqual(W('2026-12-20', null, null, dates, 60), range('2026-12-20', 60), '期間なし：今日以降の先頭60日');
  assert.deepEqual(W('2027-02-10', null, null, dates, 60), [...range('2026-12-30', 42), ...range('2027-02-10', 18)], '今日以降が18日しかない：足りない42日を前の新しい方から');
  assert.deepEqual(W('2027-06-01', null, null, dates, 60), range(dayAdd('2027-02-27', -59), 60), '全部過去：最後の60日');
  assert.deepEqual(W('2026-01-01', null, null, dates, 60), range('2026-10-01', 60), '全部先：最初の60日');
  assert.deepEqual(W('2026-12-20', null, null, ['2026-12-25', '2026-12-25', '2026-12-10'], 60), ['2026-12-10', '2026-12-25'], '重複なし・昇順');
  assert.deepEqual(W('2026-12-20', null, null, [], 60), []);
  // 片方だけの期間（呼び手が null にする）は期間なしと同じ
  assert.deepEqual(W('2026-12-20', '2026-12-18', null, ['2026-12-19'], 60), ['2026-12-19']);
  assert.deepEqual(W('2026-12-20', '2026-12-18', '2026-12-22', [], 0), []);
});

test('AW-01b 中-2（性質）：窓は最大60日・連続・昇順・期間の中・今日（期間の外なら今日に一番近い端）を含む', () => {
  const rnd = rng(20261204);
  for (let n = 0; n < 400; n++) {
    const start = dayAdd('2026-01-01', Math.floor(rnd() * 400));
    const len = 1 + Math.floor(rnd() * 200);
    const end = dayAdd(start, len - 1);
    const today = dayAdd(start, Math.floor(rnd() * (len + 240)) - 120);
    const days = P.watchWindowDays(today, start, end, [], 60);
    const label = `${start}〜${end} 今日 ${today}`;
    assert.equal(days.length, Math.min(len, 60), label);
    for (let i = 1; i < days.length; i++) assert.equal(days[i], dayAdd(days[i - 1], 1), `${label}：連続`);
    assert.ok(days[0] >= start && days.at(-1) <= end, label);
    const anchor = today < start ? start : today > end ? end : today;
    assert.ok(days.includes(anchor), `${label}：今日（に一番近い日）を含む`);
    if (today <= start) assert.equal(days[0], start, label);
    if (today >= end) assert.equal(days.at(-1), end, label);
    // 期間なし
    const ev = Array.from({ length: Math.floor(rnd() * 100) }, () => dayAdd(start, Math.floor(rnd() * 300)));
    const free = P.watchWindowDays(today, null, null, ev, 60);
    assert.deepEqual(free, [...free].sort(), label);
    assert.ok(free.length <= 60 && new Set(free).size === free.length, label);
    assert.ok(free.every((d) => ev.includes(d)), label);
    const future = [...new Set(ev)].filter((d) => d >= today).sort();
    assert.deepEqual(free.filter((d) => d >= today), future.slice(0, 60), `${label}：今日以降を先に残す`);
  }
});

test('AW-01b 中-2：ウィジェットとの一貫（ウィジェットの今日・直近の予定は、旅行の長さ・今日の位置に依らず Watch にも入る）', () => {
  const trip = { id: 1, name: 'T', startDate: '2026-09-01', endDate: '2027-02-28' };
  const events = Array.from({ length: 180 }, (_, i) => mkEvent(i, { startsLocal: `${dayAdd('2026-09-01', i)}T10:00` }));
  const s = stateOf({ events });
  let nonEmpty = 0;
  for (let k = -20; k <= 200; k += 5) {
    const now = new Date(Date.parse(`${dayAdd('2026-09-01', k)}T12:00:00Z`));
    const w = widget({ state: s, trip, now }).snapshot;
    const t = watch({ state: s, trip, now }).snapshot;
    const wid = w.events.map((e) => e.id);
    if (wid.length > 0) nonEmpty++;
    for (const id of wid) assert.ok(t.events.some((e) => e.id === id), `今日 ${dayAdd('2026-09-01', k)}：ウィジェットの予定 ${id} が Watch に無い`);
    if (k >= 0 && k < 180) assert.ok(t.events.some((e) => e.dateLocal === dayAdd('2026-09-01', k)), `今日の予定が Watch に無い（${k}）`);
  }
  assert.ok(nonEmpty > 30, `${nonEmpty}`);
});

// ── 中-3：locked の全域（投げない・必ず locked の形・中身なし） ──

const BOOM = () => { throw new Error('touched'); };
const TRAP = () => new Proxy({}, { get: BOOM, ownKeys: BOOM, has: BOOM, getOwnPropertyDescriptor: BOOM, getPrototypeOf: BOOM });
const TRAP_FN = () => new Proxy(function trap() { return 1; }, { apply: BOOM, get: BOOM, construct: BOOM, has: BOOM, ownKeys: BOOM });

function assertLockedShape(r, kind, label) {
  assert.equal(r.write, true, label);
  const sn = r.snapshot;
  assert.equal(sn.kind, kind, label);
  assert.equal(sn.locked, true, label);
  assert.equal(sn.validUntil, null, label);
  assert.equal(typeof sn.generatedAt, 'string', label);
  assert.ok(!Number.isNaN(Date.parse(sn.generatedAt)), `${label}：generatedAt が日時でない ${sn.generatedAt}`);
  assert.deepEqual([sn.trip, sn.events, sn.reminders], [null, [], []], label);
  assert.ok(P.allowedLabelKeys(kind, true, sn.lockedReason).length > 0);
  for (const [k, v] of Object.entries(sn.labels)) assert.ok(P.allowedLabelKeys(kind, true, sn.lockedReason).includes(k) && typeof v === 'string', `${label}：${k}`);
  assert.ok(!JSON.stringify(r).includes('MK-'), label);
  assert.deepEqual(JSON.parse(JSON.stringify(sn)), sn, label);
}

test('AW-01b 中-3：locked は labels が投げても・labels が null/undefined でも・now が不正でも、投げずに locked の形を返す（前の full の射影が外に残らない）', () => {
  const cases = {
    'labels が投げる': { labels: () => { throw new Error('boom'); } },
    'labels が null': { labels: null },
    'labels が undefined': { labels: undefined },
    'labels が文字': { labels: 'x' },
    'labels の getter が投げる': { labels: Object.defineProperty({}, 'quick.camera', { get: BOOM, enumerable: true }) },
    'labels が Proxy': { labels: TRAP() },
    'labels が関数の Proxy': { labels: TRAP_FN() },
    'now が Invalid Date': { now: new Date(NaN) },
    'now が null': { now: null },
    'now が文字': { now: '2026-12-20' },
    'now が Date でない物': { now: { toISOString: BOOM, getTime: () => 1 } },
    'now が Proxy': { now: TRAP() },
    'lang が一覧に無い': { lang: 'xx' },
    'lang が数': { lang: 5 },
    'variant が一覧に無い': { variant: 'staging' },
    'loadStatus が null': { loadStatus: null },
    'loadStatus が数': { loadStatus: 7 },
    'loadStatus が Proxy': { loadStatus: TRAP() },
    'ack が Proxy': { ack: TRAP() },
    'ack の要素が Proxy': { ack: [TRAP(), { opId: 'a', result: 'applied' }] },
    'ack が巨大': { ack: Array.from({ length: 200_000 }, () => ({ opId: 'a', result: 'applied' })) },
    'state が null': { state: null },
    'state が Proxy': { state: TRAP() },
    'trip が Proxy': { trip: TRAP() },
    'tz が数': { tz: 5 },
  };
  for (const access of ['hidden', 'upsell', 'read_only']) {
    for (const [name, o] of Object.entries(cases)) {
      const label = `${access}：${name}`;
      assertLockedShape(P.buildAppleWidgetSnapshot(input({ access, ...o })), 'widget', `widget ${label}`);
      assertLockedShape(P.buildWatchContext(input({ access, ...o })), 'watch', `watch ${label}`);
    }
  }
  // 入力そのものが壊れている：locked（access が読めない＝hidden）
  for (const bad of [null, undefined, 0, 'x', [], TRAP(), TRAP_FN(), () => 1, Symbol('s'), 10n]) {
    assertLockedShape(P.buildAppleWidgetSnapshot(bad), 'widget', `widget 入力 ${String(typeof bad)}`);
    assertLockedShape(P.buildWatchContext(bad), 'watch', `watch 入力 ${String(typeof bad)}`);
    assert.equal(P.buildWatchContext(bad).snapshot.access, 'hidden');
  }
  // labels が投げる時は、文はキーの名前になる
  const t = P.buildWatchContext(input({ access: 'read_only', labels: BOOM })).snapshot;
  assert.deepEqual(t.labels, { 'locked.expired': 'locked.expired' });
  const w = P.buildAppleWidgetSnapshot(input({ access: 'upsell', labels: null })).snapshot;
  assert.equal(w.labels['locked.upsell'], 'locked.upsell');
  assert.equal(w.labels['quick.camera'], 'quick.camera');
});

test('AW-01b 中-3：full でも、入力の形が不正なら投げずに write: false（前の射影を残す）。コールバックが投げても書ける', () => {
  for (const [name, o] of Object.entries({
    'now が Invalid Date': { now: new Date(NaN) }, 'now が null': { now: null }, 'state が null': { state: null }, 'state が Proxy': { state: TRAP() },
    'state の events が無い': { state: { version: 2 } }, 'trip が Proxy': { trip: TRAP() }, 'formatEventTime が無い（widget）': {},
  })) {
    for (const [kind, fn] of [['widget', P.buildAppleWidgetSnapshot], ['watch', P.buildWatchContext]]) {
      const r = fn(input(o));
      if (name === 'formatEventTime が無い（widget）') continue;
      assert.equal(r.write, false, `${kind} ${name}`);
      assert.ok(['invalid_input', 'load_not_ok'].includes(r.reason), `${kind} ${name} ${r.reason}`);
    }
  }
  // loadStatus が読めない full：書かない（前の射影を残す）
  for (const loadStatus of [null, undefined, 7, 'ok', {}, TRAP()]) {
    assert.deepEqual(P.buildAppleWidgetSnapshot(input({ loadStatus })), { write: false, reason: 'load_not_ok' });
    assert.deepEqual(P.buildWatchContext(input({ loadStatus })), { write: false, reason: 'load_not_ok' });
  }
  assert.deepEqual(P.buildAppleWidgetSnapshot(input({ now: new Date(NaN) })), { write: false, reason: 'invalid_input' });
  assert.deepEqual(P.buildWatchContext(input({ now: new Date(NaN) })), { write: false, reason: 'invalid_input' });
  // 表示のコールバックが投げる・文字でない：文字は代わりの値（予定の timeText は空・日付の label は日付）
  const bad = { formatEventTime: BOOM, formatDayLabel: BOOM, categoryLabel: undefined };
  assert.equal(widget(bad).snapshot.events[0].timeText, '');
  const t = watch(bad).snapshot;
  assert.equal(t.events[0].timeText, '');
  assert.deepEqual(t.days.map((d) => d.label), t.days.map((d) => d.dateLocal));
  assert.equal(watch({ formatEventTime: () => 123 }).snapshot.events[0].timeText, '');
});

test('AW-01b 中-3（性質・種 20261204・1500件）：敵対的な入力（投げる getter・Proxy・循環・巨大な文字）でも、例外 0。locked は中身 0 で locked の形', () => {
  const rnd = rng(20261204);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const cyc = () => { const o = {}; o.self = o; o.list = [o]; return o; };
  const hostile = [
    () => undefined, () => null, () => 0, () => -1, () => NaN, () => 1e308, () => '', () => 'x'.repeat(2_000_000), () => '\u0000\u0001"\\'.repeat(20_000), () => '😀'.repeat(200_000),
    cyc, () => [cyc()], () => [], () => ({}), () => true, () => 10n, () => Symbol('s'), TRAP, TRAP_FN, () => new Date(NaN), () => new Date(0), () => () => { throw new Error('x'); }, () => () => 7,
    () => Object.defineProperty({}, 'status', { get: BOOM, enumerable: true }), () => new Array(300_000).fill({ opId: 'a', result: 'applied' }),
    () => Object.create(null), () => ({ toString: BOOM, valueOf: BOOM }),
  ];
  const FIELDS = ['state', 'access', 'loadStatus', 'now', 'trip', 'tz', 'entitlementExpiresAt', 'lang', 'variant', 'labels', 'formatEventTime', 'categoryLabel', 'formatDayLabel', 'limits', 'ack'];
  let locked = 0;
  let full = 0;
  for (let n = 0; n < 1500; n++) {
    const baseAccess = pick(['hidden', 'upsell', 'read_only', 'full']);
    let inp = input({ access: baseAccess, ack: [{ opId: 'op1', result: 'applied' }] });
    let corrupted = false;
    let accessBroken = false;
    const mode = rnd();
    if (mode < 0.08) {
      inp = pick(hostile)();
      corrupted = true;
      accessBroken = true;
    } else if (mode < 0.2) {
      const keys = new Set();
      inp = new Proxy(inp, { get: (t, k) => { if (typeof k === 'string' && (keys.has(k) || rnd() < 0.2)) { keys.add(k); throw new Error('getter'); } return t[k]; } });
      corrupted = true;
      accessBroken = true; // どの欄が投げるか分からない：locked とは限らない（full かもしれない）
      accessBroken = false;
    } else {
      for (let i = 0, k = 1 + Math.floor(rnd() * 4); i < k; i++) {
        const f = pick(FIELDS);
        inp[f] = pick(hostile)();
        corrupted = true;
        if (f === 'access') accessBroken = true;
      }
    }
    const mustLock = baseAccess !== 'full' || accessBroken;
    for (const [kind, fn] of [['widget', P.buildAppleWidgetSnapshot], ['watch', P.buildWatchContext]]) {
      let r;
      try {
        r = fn(inp);
      } catch (e) {
        assert.fail(`#${n} ${kind} ${baseAccess} corrupted=${corrupted}：例外 ${e && e.message}`);
      }
      assert.ok(r && typeof r === 'object' && typeof r.write === 'boolean', `#${n}`);
      if (r.write) {
        assert.doesNotThrow(() => JSON.stringify(r.snapshot), `#${n} ${kind}：JSON にできない`);
        if (mustLock) {
          locked++;
          assertLockedShape(r, kind, `#${n} ${kind} ${baseAccess}`);
        } else full++;
      } else assert.ok(!mustLock || baseAccess === 'full' && false, `#${n} ${kind}：locked のはずなのに書かない`);
    }
  }
  assert.ok(locked > 800 && full > 100, `locked ${locked} full ${full}`);
});

test('AW-01b：locked は大きさの上限に依らず必ず書く（上限 0 でも too_large にしない）。full は上限を超えれば書かない', () => {
  for (const access of ['hidden', 'upsell', 'read_only']) {
    for (const limits of [{ widgetMaxBytes: 0, watchMaxBytes: 0 }, { widgetMaxBytes: 1, watchMaxBytes: 1 }, { widgetMaxBytes: 50, watchMaxBytes: 50 }]) {
      const w = widget({ access, limits });
      const t = watch({ access, limits });
      assert.equal(w.write, true, `${access} ${JSON.stringify(limits)}`);
      assert.equal(t.write, true, `${access} ${JSON.stringify(limits)}`);
      assert.equal(w.snapshot.locked && t.snapshot.locked, true);
    }
  }
  assert.deepEqual(widget({ limits: { widgetMaxBytes: 0 } }), { write: false, reason: 'too_large' });
  assert.deepEqual(watch({ limits: { watchMaxBytes: 0 } }), { write: false, reason: 'too_large' });
});

// ── 小さな直し ──

test('AW-01b：locked の lang・variant は入力のまま（一覧に無い値は既定 en・prod）。links の scheme も同じ variant', () => {
  for (const lang of ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it']) {
    for (const variant of ['prod', 'dev-isolated']) {
      for (const access of ['hidden', 'read_only']) {
        for (const sn of [widget({ access, lang, variant }).snapshot, watch({ access, lang, variant }).snapshot]) {
          assert.equal(sn.lang, lang);
          assert.equal(sn.variant, variant);
          assert.ok(sn.links.camera.startsWith(variant === 'prod' ? 'travelratecameraapp://' : 'travelratecameraappdev://'));
        }
      }
    }
  }
  for (const bad of ['xx', 'JA', 'ja ', '', null, undefined, 5, {}, ['ja'], 'zh', '__proto__']) {
    for (const access of ['hidden', 'full']) {
      const sn = widget({ access, lang: bad }).snapshot;
      assert.equal(sn.lang, 'en', `${String(bad)} ${access}`);
      assert.equal(watch({ access, lang: bad }).snapshot.lang, 'en');
    }
  }
  for (const bad of ['staging', 'DEV-ISOLATED', '', null, undefined, 1, {}, 'dev']) {
    for (const access of ['hidden', 'full']) {
      const sn = widget({ access, variant: bad }).snapshot;
      assert.equal(sn.variant, 'prod', `${String(bad)} ${access}`);
      assert.ok(sn.links.camera.startsWith('travelratecameraapp://'));
      assert.equal(watch({ access, variant: bad }).snapshot.variant, 'prod');
    }
  }
  // 予定の link も同じ（full）
  assert.ok(watch({ variant: 'weird' }).snapshot.events[0].link.startsWith('travelratecameraapp://'));
});

test('AW-01b：ack の opId は形（長さ1〜64・英数字と _ . : -）が合う物だけ。制御文字の128文字 × 100件でも too_large にならない', () => {
  const ctrl = '\u0001'.repeat(128);
  const ack = Array.from({ length: 100 }, (_, i) => ({ opId: ctrl.slice(0, 127) + String.fromCharCode(1 + (i % 30)), result: 'applied' }));
  // 検品の再現：最大の量の Watch に、制御文字の opId 100件（JSON で 6 バイト × 128 × 100 = 76,800 バイト）を渡す
  const r = watch({ state: huge(), ack });
  assert.equal(r.write, true, `${JSON.stringify(r).slice(0, 80)}`);
  assert.deepEqual(r.snapshot.ack, [], '形の合わない opId の結果は入れない');
  assert.ok(bytes(r.snapshot) <= APPLE_COMPANION.watchMaxBytes);
  for (const ok of ['a', 'op-1', 'A_b.c:d-9', '0'.repeat(64), '123e4567-e89b-12d3-a456-426614174000']) assert.deepEqual(watch({ ack: [{ opId: ok, result: 'stale' }] }).snapshot.ack, [{ opId: ok, result: 'stale' }], ok);
  for (const bad of ['', ' ', 'a b', 'a/b', 'あ', '😀', 'a\n', 'a\u0000', '0'.repeat(65), 'a"b', 'a\\b', 'a,b', 'a;b']) assert.deepEqual(watch({ ack: [{ opId: bad, result: 'stale' }] }).snapshot.ack, [], JSON.stringify(bad));
  // locked の ack も同じ形だけ
  assert.deepEqual(watch({ access: 'read_only', ack: [{ opId: ctrl, result: 'rejected_locked' }, { opId: 'ok', result: 'rejected_locked' }] }).snapshot.ack, [{ opId: 'ok', result: 'rejected_locked' }]);
  assert.equal(APPLE_COMPANION.ackOpIdPattern, '^[A-Za-z0-9_.:-]{1,64}$');
});

test('AW-01b：文字を切る時、絵文字・国旗・keycap・肌色・結合記号の連なりを途中で切らない（末尾に ZWJ・半端な国旗・半端な連なりを残さない）', () => {
  const FAM = '👨‍👩‍👧'; // 👨 ZWJ 👩 ZWJ 👧
  const JP = '🇯🇵';
  const US = '🇺🇸';
  const KEY = '1️⃣'; // 1 + FE0F + 20E3
  const THUMB = '👍🏽';
  const cp = (str, n) => [...str].slice(0, n).join(''); // 連なりが上限より長い時は、連なりを割ってコードポイントで切る（空にしない）
  const table = [
    ['ab' + FAM, 3, 'ab'], ['ab' + FAM, 4, 'ab'], ['ab' + FAM, 5, 'ab'], ['ab' + FAM, 6, 'ab'], ['ab' + FAM, 7, 'ab' + FAM],
    ['ab' + JP + US, 3, 'ab'], ['ab' + JP + US, 4, 'ab' + JP], ['ab' + JP + US, 5, 'ab' + JP], ['ab' + JP + US, 6, 'ab' + JP + US],
    ['a' + KEY + 'b', 2, 'a'], ['a' + KEY + 'b', 3, 'a'], ['a' + KEY + 'b', 4, 'a' + KEY],
    ['a' + THUMB + 'b', 2, 'a'], ['a' + THUMB + 'b', 3, 'a' + THUMB],
    ['xéy', 2, 'x'], ['xéy', 3, 'xé'], ['éx', 1, cp('éx', 1)],
    ['あ゙い', 1, cp('あ゙い', 1)], ['がき', 2, 'が'],
    ['a‍b', 1, cp('a‍b', 1)], ['a‍b', 2, 'a'], ['a‍b', 3, 'a‍b'], // 末尾が ZWJ になる切り方はしない（AW-01d）
    ['abc', 3, 'abc'], ['abc', 2, 'ab'], ['abc', 0, ''], ['', 5, ''],
    ['กิx', 1, cp('กิx', 1)], ['กิx', 2, 'กิ'], // タイ文字
    ['가x', 1, cp('가x', 1)], ['가x', 2, '가'], // ハングル（NFD）
    ['किx', 1, cp('किx', 1)], ['किx', 2, 'कि'], // デーヴァナーガリー
  ];
  for (const [s, max, want] of table) assert.equal(P.clipChars(s, max), want, `${JSON.stringify(s)} ${max}`);
  // 1つの連なりが上限より長い時は空にせず、コードポイントで切る（小-4）。上限が無限なら何も切らない
  assert.equal(P.clipChars('a' + '́'.repeat(200), 5), 'á́́́');
  assert.equal(P.clipChars(FAM, 2), '👨', '連なりを割る時も、末尾が ZWJ（続きの絵文字が無い）の形は返さない（AW-01d 小-5）');
  assert.equal(P.clipChars(FAM, 3), '👨‍👩');
  assert.equal(P.clipChars('ab' + FAM, Infinity), 'ab' + FAM);
  assert.equal(P.clipChars('x'.repeat(1000), Infinity), 'x'.repeat(1000));
  assert.equal(P.clipChars('abc', NaN), '');
  assert.equal(P.clipChars('abc', -1), '');
  // 全体が収まる時は入力のまま（末尾が ZWJ でも切らない）
  assert.equal(P.clipChars('a‍', 2), 'a‍');
  // 落とし切れない形（注釈の「落とし切れない形」）：表に無い結合文字。切れる事がある（JSON は壊れない）
  assert.equal(P.clipChars('ab' + 'क्ष' + 'x', 3), 'ab', 'ヴィラーマの後の子音は前の子音と1つの連なり（AW-01d 小-5）：途中で切らない');
  assert.equal(P.clipChars('क्ष', 2), 'क्', '1つの連なりが上限より長い時は、割ってでも上限まで（ヴィラーマで終わるのは、落とすと空になるので許す）');
  // Watch の予定のメモ・題名
  const memo = 'a'.repeat(299) + FAM;
  const w = watch({ state: stateOf({ events: [mkEvent(1, { memo, title: 'b'.repeat(79) + FAM })] }) }).snapshot.events[0];
  assert.equal(w.memo, 'a'.repeat(299), 'メモ：300文字の境目が絵文字の連なりの途中なら、その連なりごと手前へ');
  assert.equal(w.title, 'b'.repeat(79));
  assert.ok(!w.memo.endsWith('‍'));
  // 性質：どの長さで切っても、前の部分・長さ・末尾
  const rnd = rng(20261204);
  const alphabet = ['a', 'あ', '😀', '‍', '🇯', '🇵', '️', '⃣', '🏽', 'e', '́', '1', '゙'];
  const EXT = /^[‍️⃣̀-゙゚ͯ\u{1f3fb}-\u{1f3ff}]/u;
  const RI = /[\u{1f1e6}-\u{1f1ff}]/u;
  for (let n = 0; n < 600; n++) {
    let s = '';
    for (let i = 0, len = Math.floor(rnd() * 14); i < len; i++) s += alphabet[Math.floor(rnd() * alphabet.length)];
    const total = [...s].length;
    for (let max = 0; max <= total + 1; max++) {
      const out = P.clipChars(s, max);
      const label = `${JSON.stringify(s)} ${max} → ${JSON.stringify(out)}`;
      assert.ok(s.startsWith(out), label);
      assert.ok([...out].length <= max, label);
      if (max >= total) assert.equal(out, s, label);
      else {
        // 参照：境目が安全な最大の位置まで戻る。1つも無ければ（1つの連なりが上限より長い）コードポイントで切る
        const cps = [...s];
        const safe = (k) => {
          if (k >= cps.length) return true;
          if (EXT.test(cps[k]) || cps[k - 1] === '‍') return false;
          if (RI.test(cps[k - 1]) && RI.test(cps[k])) {
            let run = 0;
            for (let i = k - 1; i >= 0 && RI.test(cps[i]); i--) run++;
            if (run % 2 === 1) return false;
          }
          return true;
        };
        let want = max;
        while (want > 0 && !safe(want)) want--;
        let expected;
        if (want === 0) {
          // 1つの連なりが上限より長い時：コードポイントで切り、末尾の ZWJ と対の片方だけの国旗は落とす（AW-01d 小-5）
          const head = cps.slice(0, max);
          for (;;) { // 国旗の片方を落とした後に、手前の ZWJ が末尾に残るので、落とせる物が無くなるまで繰り返す（AW-01e 新-4）
            while (head.length > 0 && head[head.length - 1] === '‍') head.pop();
            let run = 0;
            for (let i = head.length - 1; i >= 0 && RI.test(head[i]); i--) run++;
            if (run % 2 === 1) head.pop(); else break;
          }
          expected = head.join('');
        } else expected = cps.slice(0, want).join('');
        assert.equal(out, expected, label);
        if (max >= 1 && out === '') assert.ok(cps.slice(0, max).every((c) => c === '‍' || RI.test(c)) , `空になるのは、収まる形が無い時だけ（先頭が ZWJ・国旗の文字だけ）：${label}`);
      }
    }
  }
});

test('AW-01b：削った後に、リマインダーの eventId が載っていない予定を指さない（Watch・ウィジェット）。載っている予定を指す時は残す', () => {
  // e1（今日より前）・e2（今日）を指す2つのリマインダー。今日より前の予定が削られると、e1 を指す eventId は null になる
  const evs = [mkEvent(1, { startsLocal: '2026-12-19T10:00', memo: 'あ'.repeat(300) }), mkEvent(2, { startsLocal: '2026-12-20T10:00', memo: 'あ'.repeat(300) })];
  const rems = [
    mkRem(1, { target: { type: 'event', eventId: 'e1' }, trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' } }),
    mkRem(2, { target: { type: 'event', eventId: 'e2' }, trigger: { kind: 'absolute', atLocal: '2026-12-20T16:00', tz: 'Europe/Paris' } }),
    mkRem(3, { target: { type: 'event', eventId: 'e2' }, trigger: { kind: 'absolute', atLocal: '2026-12-20T17:00', tz: 'Europe/Paris' } }),
  ];
  const s = stateOf({ events: evs, reminders: rems });
  const full = watch({ state: s, limits: { watchMaxBytes: BIG } }).snapshot;
  assert.deepEqual(full.reminders.map((r) => [r.id, r.eventId]), [['r1', 'e1'], ['r2', 'e2'], ['r3', 'e2']], '載っている予定を指す eventId は残す');
  const base = bytes(full);
  let dropped = 0;
  for (let limit = base; limit > base * 0.4; limit -= 25) {
    const r = watch({ state: s, limits: { watchMaxBytes: limit } });
    if (!r.write) break;
    const ids = new Set(r.snapshot.events.map((e) => e.id));
    for (const rem of r.snapshot.reminders) {
      assert.ok(rem.eventId === null || ids.has(rem.eventId), `${limit}：${rem.id} の eventId ${rem.eventId} が載っていない予定を指す`);
      if (rem.id === 'r1' && !ids.has('e1') && rem.eventId === null) dropped++;
    }
    for (const e of r.snapshot.events) assert.deepEqual(e.reminderIds.every((id) => r.snapshot.reminders.some((x) => x.id === id && x.eventId === e.id)), true);
  }
  assert.ok(dropped > 0, '予定が削られた状態を確かめている');
  // 長さが128を超える id の予定を指すリマインダーは、eventId が null（予定の側も入らない）
  const long = 'z'.repeat(129);
  const t = watch({ state: stateOf({ events: [mkEvent(1, { id: long })], reminders: [mkRem(1, { target: { type: 'event', eventId: long }, trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' } })] }) }).snapshot;
  assert.deepEqual([t.events.length, t.reminders.map((r) => r.eventId)], [0, [null]]);
  const w = widget({ state: stateOf({ events: [mkEvent(1, { id: long })], reminders: [mkRem(1, { target: { type: 'event', eventId: long }, trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' } })] }) }).snapshot;
  assert.deepEqual([w.events.length, w.reminders.map((r) => r.eventId)], [0, [null]]);
  // ウィジェット：予定が10件を超えて載らない時、載っていない予定を指す eventId は null
  const many = Array.from({ length: 12 }, (_, i) => mkEvent(i, { startsLocal: `2026-12-2${i < 6 ? 0 : 1}T${String(13 + (i % 6)).padStart(2, '0')}:00` }));
  const wr = widget({ state: stateOf({ events: many, reminders: [
    mkRem(1, { target: { type: 'event', eventId: 'e0' }, trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' } }),
    mkRem(2, { target: { type: 'event', eventId: 'e11' }, trigger: { kind: 'absolute', atLocal: '2026-12-20T16:00', tz: 'Europe/Paris' } }),
  ] }) }).snapshot;
  assert.equal(wr.events.length, 10);
  assert.deepEqual(wr.reminders.map((r) => [r.id, r.eventId]), [['r1', 'e0'], ['r2', null]]);
});

test('AW-01b：buildTimelineHints を直接呼んでも、23個以上の予定でも次の日付の変わり目と validUntil を残す。不正な validUntil・now でも投げない', () => {
  const NOW_ISO = '2026-12-20T12:00:00.000Z';
  const until = '2026-12-27T12:00:00.000Z';
  const rollover = '2026-12-20T23:00:00.000Z';
  for (const n of [21, 22, 23, 24, 30, 100, 1000]) {
    const starts = Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 20, 12, 1 + (i % 600), 0, i)).toISOString());
    const h = hints(NOW_ISO, until, starts, 'Europe/Paris');
    assert.ok(h.includes(rollover), `${n}件：次の日付の変わり目が無い`);
    assert.equal(h.at(-1), until, `${n}件：validUntil が最後に無い`);
    assert.equal(h.length, Math.min(24, new Set(starts).size + 2), `${n}件`);
    assert.deepEqual([...h].sort(), h);
    assert.equal(new Set(h).size, h.length);
  }
  // 日付の変わり目より前に予定が24個以上：変わり目が予定の間に入る位置で残る
  const early = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 20, 13, i)).toISOString());
  const h2 = hints(NOW_ISO, until, early, 'Europe/Paris');
  assert.deepEqual(h2.slice(0, 22), early.slice(0, 22));
  assert.deepEqual(h2.slice(22), [rollover, until]);
  // 日付の変わり目が validUntil より後なら入れない（その分の枠は予定が使う）
  const h3 = hints(NOW_ISO, '2026-12-20T20:00:00.000Z', Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 20, 12, 1 + i)).toISOString()), 'Europe/Paris');
  assert.equal(h3.length, 24);
  assert.equal(h3.at(-1), '2026-12-20T20:00:00.000Z');
  assert.ok(!h3.includes(rollover));
  assert.deepEqual(h3.slice(0, 23), Array.from({ length: 23 }, (_, i) => new Date(Date.UTC(2026, 11, 20, 12, 1 + i)).toISOString()));
  // 変わり目と同じ時刻の予定は二重に入れない
  assert.deepEqual(hints(NOW_ISO, until, [rollover, '2026-12-20T13:00:00.000Z'], 'Europe/Paris'), ['2026-12-20T13:00:00.000Z', rollover, until]);
  // 不正な入力でも投げない
  for (const badUntil of ['garbage', '', null, undefined, 5, {}, 'Infinity']) assert.deepEqual(P.buildTimelineHints(new Date(NOW_ISO), badUntil, ['2026-12-21T10:00:00.000Z'], 'Europe/Paris'), [], String(badUntil));
  for (const badNow of [new Date(NaN), null, undefined, '2026-12-20', 5, {}]) assert.deepEqual(P.buildTimelineHints(badNow, until, [], 'Europe/Paris'), [], String(badNow));
  assert.deepEqual(P.buildTimelineHints(new Date(NOW_ISO), until, null, 'Europe/Paris').at(-1), until);
  assert.deepEqual(P.buildTimelineHints(new Date(NOW_ISO), until, [5, null, undefined, {}, '2026-12-21T10:00:00.000Z'], 5).slice(-2), ['2026-12-21T10:00:00.000Z', until]);
});

// ── 検品で見つかった試験の穴（生き残った変異）を塞ぐ ──

test('AW-01b 穴（R01-24）：論理削除された持ち物・買い物は、件数の上限（300）の手前に並んでいても Watch に入らない', () => {
  const items = [];
  items.push(mkItem(900, 'packing', { id: 'dp', deletedAt: 'x', sortKey: -5 }), mkItem(901, 'shopping', { id: 'ds', deletedAt: 'x', sortKey: -5 }));
  for (let i = 0; i < 300; i++) { items.push(mkItem(i, 'packing')); items.push(mkItem(i, 'shopping')); }
  const r = watch({ state: stateOf({ listItems: items }), limits: { watchMaxBytes: BIG } }).snapshot;
  assert.equal(r.packing.length, 300);
  assert.equal(r.shopping.length, 300);
  assert.ok(![...r.packing, ...r.shopping].some((i) => i.id === 'dp' || i.id === 'ds'));
  assert.ok(r.packing.some((i) => i.id === 'p299') && r.shopping.some((i) => i.id === 's299'), '生きている物が上限の分だけ入る');
  assert.deepEqual([r.totals.packing.total, r.totals.shopping.total], [300, 300]);
});

test('AW-01b 穴（R01-21・R01-22）：今日完了した物でも、無効にした・論理削除したリマインダーは Watch に入らない', () => {
  const done = '2026-12-20T09:00:00.000Z';
  const abs = { kind: 'absolute', atLocal: '2026-12-20T08:00', tz: 'Europe/Paris' };
  const s = stateOf({ events: [mkEvent(1)], reminders: [
    mkRem(1, { doneAt: done, trigger: abs }),
    mkRem(2, { doneAt: done, trigger: abs, enabled: false }),
    mkRem(3, { doneAt: done, trigger: abs, deletedAt: 'x' }),
    mkRem(4, { doneAt: done, trigger: abs, tripId: 2 }),
    mkRem(5, { doneAt: done, trigger: abs, id: 'y'.repeat(129) }),
  ] });
  assert.deepEqual(watch({ state: s }).snapshot.reminders.map((r) => r.id), ['r1']);
  assert.equal(watch({ state: s }).snapshot.totals.reminders, 1);
});

test('AW-01b 穴（R01-35）：対象の項目がチェック済み・消えた・対象の予定が消えたリマインダーは、鳴る時刻が未来でも Watch に入らない', () => {
  const abs = { kind: 'absolute', atLocal: '2026-12-20T18:00', tz: 'Europe/Paris' };
  const s = stateOf({
    events: [mkEvent(1), mkEvent(2, { deletedAt: 'x' })],
    listItems: [mkItem(1, 'packing', { checked: true }), mkItem(2, 'packing'), mkItem(3, 'packing', { deletedAt: 'x' })],
    reminders: [
      mkRem(1, { target: { type: 'listItem', listItemId: 'p1' }, trigger: abs }), // チェック済み
      mkRem(2, { target: { type: 'listItem', listItemId: 'p2' }, trigger: abs }), // 生きている：入る
      mkRem(3, { target: { type: 'listItem', listItemId: 'p3' }, trigger: abs }), // 項目が消えた
      mkRem(4, { target: { type: 'listItem', listItemId: 'none' }, trigger: abs }), // 項目が無い
      mkRem(5, { target: { type: 'event', eventId: 'e2' }, trigger: abs }), // 予定が消えた
      mkRem(6, { target: { type: 'event', eventId: 'e1' }, trigger: abs }), // 生きている：入る
      mkRem(7, { target: { type: 'event', eventId: 'e1' }, trigger: { kind: 'relative', offsetMinutes: 5 } }), // 相対：入る（鳴る 09:55）
    ],
  });
  const ids = watch({ state: s }).snapshot.reminders.map((r) => r.id).sort();
  assert.deepEqual(ids, ['r2', 'r6', 'r7']);
  const wids = widget({ state: s }).snapshot.reminders.map((r) => r.id);
  for (const gone of ['r1', 'r3', 'r4', 'r5']) assert.ok(!wids.includes(gone), `ウィジェット ${gone}`);
  assert.ok(wids.includes('r2') && wids.includes('r6'));
});

test('AW-01b 穴（R01-32）：大きさの既定の上限は Watch が 128KB・ウィジェットが 32KB（入れ替えない）', () => {
  // Watch：46KB の中身は既定の上限（128KB）では削らない（ウィジェットの値と入れ替えると削る）
  const s = realistic(30, 100, 100, 10, 8, 20);
  const r = realWatch(s);
  assert.ok(bytes(r.snapshot) > APPLE_COMPANION.widgetMaxBytes && bytes(r.snapshot) < APPLE_COMPANION.watchMaxBytes, `${bytes(r.snapshot)}`);
  assert.equal(r.trimmed, false);
  assert.equal(r.snapshot.packing.length, 100);
  // ウィジェット：最大の見た目（4バイトの文字だらけ）が既定の 32KB を超えない・超える量は 32KB 以下へ削る
  const emoji = '😀'.repeat(80);
  const items = [];
  for (let i = 0; i < 10; i++) { items.push(mkItem(i, 'packing', { title: emoji, category: 'other' })); items.push(mkItem(i, 'shopping', { title: emoji, category: '😀'.repeat(30) })); }
  const big = stateOf({
    events: Array.from({ length: 10 }, (_, i) => mkEvent(i, { title: emoji, startsLocal: `2026-12-20T${String(13 + i).padStart(2, '0')}:00` })),
    listItems: items,
    reminders: Array.from({ length: 10 }, (_, i) => mkRem(i, { title: emoji, trigger: { kind: 'absolute', atLocal: `2026-12-20T${String(14 + i).padStart(2, '0')}:00`, tz: 'Europe/Paris' } })),
  });
  const wl = '😀'.repeat(120);
  const w = P.buildAppleWidgetSnapshot(input({ state: big, trip: { id: 1, name: emoji }, labels: () => wl, formatEventTime: () => wl, categoryLabel: () => '😀'.repeat(30) }));
  assert.equal(w.write, true);
  assert.ok(bytes(w.snapshot) <= APPLE_COMPANION.widgetMaxBytes, `${bytes(w.snapshot)}`);
  // 既定の値そのもの
  assert.equal(P.buildAppleWidgetSnapshot(input({ limits: { widgetMaxBytes: APPLE_COMPANION.widgetMaxBytes } })).trimmed, false);
  assert.equal(realWatch(s, { limits: { watchMaxBytes: APPLE_COMPANION.watchMaxBytes } }).trimmed, false);
  assert.equal(realWatch(s, { limits: { watchMaxBytes: APPLE_COMPANION.widgetMaxBytes } }).trimmed, true, 'Watch の上限をウィジェットの値にすると削る（既定が入れ替わっていない事の裏）');
});

test('AW-01b 静的：純粋の規則が、別名・分割代入・引数渡し・new (Date)()・動的 import()・Temporal・時刻帯なしの Intl.DateTimeFormat・複数引数の new Date を止める。使ってよい書き方は止めない', () => {
  const bad = {
    'const D = Date': 'const D = Date; const a = D.now();',
    'const { now } = Date': 'const { now } = Date; const a = now();',
    'const { random } = Math': 'const { random } = Math; const a = random();',
    'const M = Math': 'const M = Math; const a = M.random();',
    'new (Date)()': 'const a = new (Date)();',
    'new (Date as any)()': 'const a = new (Date as any)();',
    'Reflect.construct(Date, [])': 'const a = Reflect.construct(Date, []);',
    '[Date]': 'const a = [Date];',
    'f(Date)': 'declare function f(x: unknown): void; f(Date);',
    'new Date(...[])': 'const a = new Date(...([] as []));',
    'new Date(y, m, d)': 'const a = new Date(2026, 0, 1).getTime();',
    "Date[x]": "declare const k: string; const a = (Date as any)[k];",
    "Math[x]": "declare const k: string; const a = (Math as any)[k];",
    'Temporal.Now': 'declare const Temporal: any; const a = Temporal.Now.instant();',
    'import()': "const a = import('react-native');",
    'Intl.DateTimeFormat 時刻帯なし': "const a = new Intl.DateTimeFormat('en-CA').format(new Date(0));",
    'Intl.DateTimeFormat 地域 undefined': "const a = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC' }).format(new Date(0));",
    'Intl.DateTimeFormat 時刻帯が undefined 以外の欄だけ': "const a = new Intl.DateTimeFormat('en-CA', { year: 'numeric' }).format(new Date(0));",
    'Intl.DateTimeFormat 展開だけ': "declare const o: object; const a = new Intl.DateTimeFormat('en-CA', { ...o }).format(new Date(0));",
    'Intl の別名': 'const I = Intl; const a = I;',
    'console': "console.log('x');",
    'navigator': 'declare const navigator: any; const a = navigator.language;',
    'Math.random': 'const a = Math.random();',
    'Date.now': 'const a = Date.now();',
  };
  for (const [name, src] of Object.entries(bad)) assert.ok(pureCoreViolations(src, 'x.ts').length > 0, name);
  const ok = [
    'const a = new Date(5).getTime();', 'const a = Date.UTC(2026, 0, 1);', "const a = Date.parse('2026-01-01T00:00:00Z');", 'const a = (x: unknown) => x instanceof Date;',
    'const a = (d: Date): Date => d;', 'const a = Date.prototype.getTime.call(new Date(0));', 'const a = Math.floor(1.5) + Math.max(1, 2);',
    "const a = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric' }).format(new Date(0));",
    "declare const tz: string; const a = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23' }).formatToParts(new Date(0));",
    "const o = { Date: 1, Math: 2 }; const a = o.Date + o.Math;", 'const a = new Date(0).getUTCHours();',
  ];
  for (const src of ok) assert.deepEqual(pureCoreViolations(src, 'x.ts'), [], src);
  // 守れない範囲は、規則の注釈に書いてある（構文木で追えない形）
  const rules = fs.readFileSync(new URL('src/lib/proplus/apple-pure-rules.mjs', ROOT), 'utf8');
  assert.ok(rules.includes('守れない範囲'));
  for (const untracked of ["`${new Date(0)}`", "Date.parse('2026-01-01T00:00')", 'constructor.constructor', 'localeCompare']) assert.ok(rules.includes(untracked), `注釈に ${untracked}`);
});

test('AW-01b：同じ割合でそろえた後の余りは、1件ずつ（持ち物が先）足せるだけ足す。ちょうど収まる上限では持ち物が1件多く、1バイト下げると持ち物の余りは入らない', () => {
  const s = realistic(60, 300, 300, 20, 8, 30);
  const unl = realWatch(s, { limits: { watchMaxBytes: BIG } }).snapshot;
  const partial = { 'trimmed.partial': 'ラベルの文trimmed.partial' };
  const shape = (p, h) => ({ ...unl, labels: { ...unl.labels, ...partial }, packing: unl.packing.slice(0, p), shopping: unl.shopping.slice(0, h), trimmed: { ...unl.trimmed, packing: true, shopping: true } });
  const limit = bytes(shape(101, 100));
  assert.ok(bytes(shape(101, 101)) > limit && bytes(shape(100, 100)) < limit, '持ち物と買い物は同じ大きさの項目');
  const at = realWatch(s, { limits: { watchMaxBytes: limit } }).snapshot;
  assert.deepEqual([at.packing.length, at.shopping.length], [101, 100], '余りの1件は持ち物へ');
  const below = realWatch(s, { limits: { watchMaxBytes: limit - 1 } }).snapshot;
  assert.deepEqual([below.packing.length, below.shopping.length], [100, 101], '持ち物の余りが入らない時は、買い物（少し小さい）に入る');
  // 全部空の時（1件ずつも残せない上限）は、片方だけを残さない
  const one = bytes(shape(1, 1));
  const none = realWatch(s, { limits: { watchMaxBytes: one - 1 } });
  assert.equal(none.write, true);
  assert.ok(none.snapshot.packing.length === 0 && none.snapshot.shopping.length === 0 || none.snapshot.events.length < 60 || none.snapshot.reminders.length < 20, '1件ずつも残せない：両方空（予定・リマインダーへ進む）');
  assert.ok(!(none.snapshot.packing.length === 1 && none.snapshot.shopping.length === 0), '片方だけ残さない');
});

// ─── 12. AW-01c：確認の検品の指摘の直し ───────────────────────────────────────────────────

const REL_REM = (id, eventId) => mkRem(id, { target: { type: 'event', eventId }, trigger: { kind: 'relative', offsetMinutes: 30 } });

test('AW-01c 中-A：旅行の期間の外に置いた予定（出発前・帰国後）も Watch に入る（検品者の再現）。リマインダーの eventId も切れない', () => {
  const trip = { id: 1, name: 'T', startDate: '2026-12-18', endDate: '2026-12-22' };
  // 旅行 12-18〜12-22・予定「空港への移動」12-17 18:00・今 12-17（Paris 13:00）
  const before = stateOf({
    events: [mkEvent(1, { title: '空港への移動', startsLocal: '2026-12-17T18:00' }), mkEvent(2, { title: '美術館', startsLocal: '2026-12-18T10:00' })],
    reminders: [REL_REM(1, 'e1')],
  });
  const now = new Date('2026-12-17T12:00:00.000Z');
  const wi = widget({ state: before, trip, now }).snapshot;
  assert.deepEqual(wi.events.map((e) => e.id), ['e1', 'e2'], 'ウィジェットは今日 12-17 に「移動・美術館」');
  const wa = watch({ state: before, trip, now }).snapshot;
  assert.deepEqual(wa.events.map((e) => e.id), ['e1', 'e2']);
  assert.deepEqual(wa.days.map((d) => d.dateLocal), ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']);
  assert.deepEqual(wa.reminders.map((r) => [r.id, r.eventId]), [['r1', 'e1']], 'リマインダーの eventId が null にならない');
  assert.deepEqual(wa.events[0].reminderIds, ['r1']);
  assert.deepEqual(wa.totals.events, 2);
  // 帰国の翌日（12-23）の予定
  const after = stateOf({ events: [mkEvent(1, { title: '美術館', startsLocal: '2026-12-22T10:00' }), mkEvent(2, { title: '帰りの空港', startsLocal: '2026-12-23T09:00' })], reminders: [REL_REM(1, 'e2')] });
  const nowAfter = new Date('2026-12-23T07:00:00.000Z');
  assert.deepEqual(widget({ state: after, trip, now: nowAfter }).snapshot.events.map((e) => e.id), ['e2']);
  const wb = watch({ state: after, trip, now: nowAfter }).snapshot;
  assert.deepEqual(wb.events.map((e) => e.id), ['e1', 'e2'], '期間の外（帰国の翌日）の予定も入る');
  assert.equal(wb.days.at(-1).dateLocal, '2026-12-23');
  assert.deepEqual(wb.reminders.map((r) => [r.id, r.eventId]), [['r1', 'e2']]);
  // 期間の外の予定が遠くにあっても、今日を含む60日の窓は変わらない・日付は60日まで
  const far = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-20T10:00' }), mkEvent(2, { startsLocal: '2030-01-01T10:00' }), mkEvent(3, { startsLocal: '2020-01-01T10:00' })] });
  const wf = watch({ state: far, trip }).snapshot;
  assert.ok(wf.days.length <= APPLE_COMPANION.watchMaxDays && wf.days.some((d) => d.dateLocal === '2026-12-20'));
  // AW-01d：日の候補は「期間の日 ∪ 期間の外の予定の日」の集合なので、遠い予定も1日分として入る（間の空の日で窓が埋まらない）
  assert.deepEqual(wf.events.map((e) => e.id), ['e3', 'e1', 'e2']);
  assert.deepEqual(wf.days.map((d) => d.dateLocal), ['2020-01-01', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2030-01-01']);
});

test('AW-01c 中-A（格子）：ウィジェットにある「今日の予定」「次の予定」は Watch にもある（旅行の期間 × 予定の日・時刻 × 今日の位置 × 端末の時刻帯 × 予定の時刻帯）', () => {
  const tzs = ['Europe/Paris', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Etc/GMT+12'];
  const nows = ['2026-12-16T12:00:00.000Z', '2026-12-18T01:00:00.000Z', '2026-12-20T12:00:00.000Z', '2026-12-22T23:30:00.000Z', '2026-12-25T12:00:00.000Z', '2026-12-31T20:00:00.000Z'];
  const starts = ['2026-12-16T10:00', '2026-12-17T23:30', '2026-12-18T00:30', '2026-12-20T20:00', '2026-12-22T23:59', '2026-12-23T00:10', '2026-12-30T09:00', '2027-01-01T00:00'];
  const trips = [{ id: 1, name: 'T', startDate: '2026-12-18', endDate: '2026-12-22' }, { id: 1, name: 'T' }, { id: 1, name: 'T', startDate: '2026-10-01', endDate: '2027-03-31' }];
  let cases = 0;
  let nonEmpty = 0;
  for (const trip of trips) {
    for (const tz of tzs) {
      for (const nowIso of nows) {
        for (const evTz of tzs) {
          const s = stateOf({ events: starts.map((startsLocal, i) => mkEvent(i, { startsLocal, tz: evTz })) });
          const w = widget({ state: s, trip, tz, now: new Date(nowIso) }).snapshot;
          const a = watch({ state: s, trip, tz, now: new Date(nowIso) }).snapshot;
          const ids = new Set(a.events.map((e) => e.id));
          const label = `${JSON.stringify(trip)} ${tz} ${nowIso} ${evTz}`;
          for (const e of w.events) assert.ok(ids.has(e.id), `${label}：ウィジェットの予定 ${e.id}（${e.dateLocal} ${e.startsAt}）が Watch に無い`);
          assert.ok(a.days.length <= APPLE_COMPANION.watchMaxDays, label);
          const inPeriod = trip.startDate !== undefined && w.today.dateLocal >= trip.startDate && w.today.dateLocal <= trip.endDate;
          const hasEventToday = s.events.some((e) => e.startsLocal.slice(0, 10) === w.today.dateLocal);
          if (inPeriod || hasEventToday) assert.ok(a.days.some((d) => d.dateLocal === w.today.dateLocal), `${label}：今日（期間の中・予定のある日）が窓に無い`);
          if (w.events.length > 0) nonEmpty++;
          cases++;
        }
      }
    }
  }
  assert.ok(cases >= 400 && nonEmpty > 200, `${cases} / ${nonEmpty}`);
});

test('AW-01c 小-1：別の時刻帯で入れた予定も、ウィジェットと同じ「日の決め方」で Watch に入る（今日が Tokyo の 12-21・LA 時間 12-20 20:00 の便）', () => {
  const trip = { id: 1, name: 'T', startDate: '2026-10-01', endDate: '2027-03-31' };
  const s = stateOf({ events: [mkEvent(1, { title: '便', startsLocal: '2026-12-20T20:00', tz: 'America/Los_Angeles' }), mkEvent(2, { title: '前の日', startsLocal: '2026-12-20T05:00', tz: 'America/Los_Angeles' })] });
  const now = new Date('2026-12-21T03:00:00.000Z'); // Tokyo 12:00・12-21
  const w = widget({ state: s, trip, tz: 'Asia/Tokyo', now }).snapshot;
  assert.deepEqual(w.events.map((e) => e.id), ['e1'], 'ウィジェットには在る（開始の時刻が今日の始まり以降）');
  const a = watch({ state: s, trip, tz: 'Asia/Tokyo', now }).snapshot;
  assert.deepEqual(a.events.map((e) => e.id), ['e1'], 'Watch にも在る。今日より前の予定（e2）は入らない');
  assert.equal(a.events[0].dateLocal, '2026-12-20', '予定の日付は予定の時刻帯のまま');
  assert.equal(a.totals.events, 1);
  // 大きさの削りでも、ウィジェットが今日として出す予定は「今日より前」として先に捨てない（段2は「開始が今日の始まり以降か」で決める）
  const trip2 = { id: 1, name: 'T', startDate: '2026-12-18', endDate: '2026-12-31' };
  const s2 = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-20T20:00', tz: 'America/Los_Angeles', title: 'a'.repeat(60) }), mkEvent(2, { startsLocal: '2026-12-19T10:00', tz: 'Asia/Tokyo', title: 'b'.repeat(60) })] });
  const full2 = realWatch(s2, { trip: trip2, tz: 'Asia/Tokyo', now, limits: { watchMaxBytes: BIG } }).snapshot;
  assert.deepEqual(full2.events.map((e) => e.id), ['e2', 'e1'], '前の日（Tokyo 12-19）の予定も窓の中');
  const r = realWatch(s2, { trip: trip2, tz: 'Asia/Tokyo', now, limits: { watchMaxBytes: bytes(full2) - 1 } });
  assert.equal(r.write, true);
  assert.deepEqual(r.snapshot.events.map((e) => e.id), ['e1'], '今日より前の予定（e2）だけを捨てる。LA の日付では 12-20 の便（e1）は今日の予定');
  assert.deepEqual(r.snapshot.trimmed, { ...NO_TRIM, events: true });
  // 200件を超える時の「今日以降を先に」も同じ決め方
  const many = stateOf({ events: [
    ...Array.from({ length: APPLE_COMPANION.watchMaxEvents }, (_, i) => mkEvent(100 + i, { startsLocal: '2026-12-19T10:00', tz: 'Asia/Tokyo' })),
    mkEvent(1, { startsLocal: '2026-12-20T20:00', tz: 'America/Los_Angeles' }),
  ] });
  const cap = realWatch(many, { trip: trip2, tz: 'Asia/Tokyo', now, limits: { watchMaxBytes: BIG } }).snapshot;
  assert.equal(cap.events.length, APPLE_COMPANION.watchMaxEvents);
  assert.ok(cap.events.some((e) => e.id === 'e1'), '200件を超えても、今日の予定（LA の 12-20 の便）は残る');
  assert.equal(cap.totals.events, APPLE_COMPANION.watchMaxEvents + 1);
  // ウィジェット：段2では何も捨てない（開始が今日の始まり以降の予定だけが載る）。リストを先に削り、予定は残る
  const ws = stateOf({ events: [s2.events[0]], listItems: Array.from({ length: 10 }, (_, i) => mkItem(i, 'packing', { id: uid(3000 + i), title: '持ち物の名前です'.repeat(3) })) });
  const wfull = P.buildAppleWidgetSnapshot(realIn(ws, { trip: trip2, tz: 'Asia/Tokyo', now, limits: { widgetMaxBytes: BIG } })).snapshot;
  const wr = P.buildAppleWidgetSnapshot(realIn(ws, { trip: trip2, tz: 'Asia/Tokyo', now, limits: { widgetMaxBytes: bytes(wfull) - 1 } }));
  assert.equal(wr.write, true);
  assert.deepEqual(wr.snapshot.events.map((e) => e.id), ['e1'], 'ウィジェット：予定は残す（先に削るのは持ち物）');
  assert.ok(wr.snapshot.packing.items.length < 10);
});

test('AW-01c 小-2：categoryLabel が投げても full の射影は書かれる（ほかの label と同じ包み方。キーの名前へ倒す）。ウィジェットと Watch', () => {
  const s = rich();
  for (const bad of [() => { throw new Error('x'); }, () => 42, () => null]) {
    const w = widget({ state: s, categoryLabel: bad });
    const a = watch({ state: s, categoryLabel: bad });
    assert.equal(w.write, true);
    assert.equal(a.write, true);
    assert.deepEqual(w.snapshot.packing.items.map((i) => i.category), ['electronics'], 'キーの名前');
    assert.deepEqual(a.snapshot.packing.map((i) => i.category), ['electronics']);
  }
  const long = { ...s, listItems: s.listItems.map((i) => (i.listKind === 'packing' ? { ...i, category: 'k'.repeat(100) } : i)) };
  assert.equal(watch({ state: long, categoryLabel: () => { throw new Error('x'); } }).snapshot.packing[0].category.length, APPLE_COMPANION.projCategoryMaxChars);
});

test('AW-01c 小-7：ack の入力は、後ろから見る行数に上限がある（形の合わない行が続く巨大な配列を最後まで見ない）。locked でも full でも', () => {
  const arr = new Array(500_000); // 空きだらけ
  arr[0] = { opId: 'front-op', result: 'applied' }; // 上限の外（前の方）
  arr[arr.length - 5] = { opId: 'near-op', result: 'stale' };
  arr[arr.length - APPLE_COMPANION.watchAckScanMax] = { opId: 'edge-op', result: 'missing' }; // 見る範囲の一番前（最後に見る行）
  arr[arr.length - APPLE_COMPANION.watchAckScanMax - 1] = { opId: 'out-op', result: 'missing' }; // 範囲の1つ外
  assert.ok(APPLE_COMPANION.watchAckScanMax >= APPLE_COMPANION.watchMaxAck && APPLE_COMPANION.watchAckScanMax <= 10 * APPLE_COMPANION.watchMaxAck, '見る行数の上限は、返す件数以上で、その10倍まで');
  for (const access of ['upsell', 'full']) {
    let reads = 0;
    const px = new Proxy(arr, { get(t, k, r) { if (typeof k === 'string' && /^\d+$/.test(k)) reads++; return Reflect.get(t, k, r); } });
    const r = watch({ access, ack: px });
    assert.equal(r.write, true);
    assert.deepEqual(r.snapshot.ack.map((a) => a.opId), ['edge-op', 'near-op'], `${access}：上限の内側だけ（前の方・範囲の外は見ない）`);
    assert.ok(reads <= APPLE_COMPANION.watchAckScanMax + 5, `${access}：読んだ行数 ${reads}`);
  }
  // 普通の長さ（100件）は今までどおり全部
  const normal = Array.from({ length: 150 }, (_, i) => ({ opId: `op-${i}`, result: 'applied' }));
  assert.deepEqual(watch({ access: 'upsell', ack: normal }).snapshot.ack.map((a) => a.opId), normal.slice(50).map((a) => a.opId));
});

test('AW-01c：lock の generatedAt は Date.prototype の時刻を使う（上書きされた getTime・Date でない物は信じない）', () => {
  const fake = { getTime: () => 5 };
  assert.equal(watch({ access: 'upsell', now: fake }).snapshot.generatedAt, '1970-01-01T00:00:00.000Z');
  const d = new Date(NOW);
  d.getTime = () => NaN;
  assert.equal(watch({ access: 'upsell', now: d }).snapshot.generatedAt, NOW.toISOString());
  assert.equal(widget({ access: 'hidden', now: d }).snapshot.generatedAt, NOW.toISOString());
});

test('AW-01c：full で入力の形が不正なら、ウィジェットも Watch も invalid_input（読み込みの失敗 load_not_ok と区別する）', () => {
  assert.deepEqual(P.buildAppleWidgetSnapshot(input({ state: null })), { write: false, reason: 'invalid_input' });
  assert.deepEqual(P.buildWatchContext(input({ state: null })), { write: false, reason: 'invalid_input' });
  assert.deepEqual(P.buildAppleWidgetSnapshot(input({ loadStatus: { status: 'loading' } })), { write: false, reason: 'load_not_ok' });
});

test('AW-01c：射影の link の date の年の範囲（1970〜2100）の境。入口 /x/ が落とす date を link に入れない', () => {
  const dates = { '1969-12-31': false, '1970-01-01': true, '2100-12-31': true, '2101-01-01': false, '0001-01-01': false, '9999-12-31': false, '2026-02-30': false };
  for (const [d, ok] of Object.entries(dates)) {
    const link = P.buildEventLink('prod', d, 'e1');
    assert.equal(link.includes(`date=${d}`), ok, `${d} → ${link}`);
    assert.ok(link.includes('event=e1'));
    assert.ok(link.startsWith(`${APPLE_EXTERNAL_LINK.schemes.prod}://x/trip/schedule`));
  }
});

test('AW-01c：大きさの削りの段4（チェック済みの項目）では、削った種類の trimmed だけが true（持ち物だけ・買い物だけ。Watch・ウィジェット）', () => {
  const mk = (packChecked, shopChecked) => stateOf({
    listItems: [
      ...Array.from({ length: 20 }, (_, i) => mkItem(i, 'packing', { id: uid(3000 + i), title: '持ち物の名前です'.repeat(3), checked: i < packChecked })),
      ...Array.from({ length: 20 }, (_, i) => mkItem(i, 'shopping', { id: uid(4000 + i), title: '買い物の名前です'.repeat(3), checked: i < shopChecked })),
    ],
  });
  for (const [pc, sc] of [[10, 0], [0, 10]]) {
    const s = mk(pc, sc);
    const full = realWatch(s, { limits: { watchMaxBytes: BIG } }).snapshot;
    const r = realWatch(s, { limits: { watchMaxBytes: bytes(full) - 1 } });
    assert.equal(r.write, true);
    assert.equal(r.trimmed, true);
    assert.deepEqual(r.snapshot.trimmed, { ...NO_TRIM, packing: pc > 0, shopping: sc > 0 }, `Watch ${pc}/${sc}`);
    assert.deepEqual([r.snapshot.packing.length, r.snapshot.shopping.length], [20 - pc, 20 - sc]);
    // ウィジェット（各10件・チェック済みを5件）
    const ws = stateOf({ listItems: [
      ...Array.from({ length: 10 }, (_, i) => mkItem(i, 'packing', { id: uid(3000 + i), title: '持ち物の名前です'.repeat(3), checked: pc > 0 && i < 5 })),
      ...Array.from({ length: 10 }, (_, i) => mkItem(i, 'shopping', { id: uid(4000 + i), title: '買い物の名前です'.repeat(3), checked: sc > 0 && i < 5 })),
    ] });
    const wfull = P.buildAppleWidgetSnapshot(realIn(ws, { limits: { widgetMaxBytes: BIG } })).snapshot;
    const wr = P.buildAppleWidgetSnapshot(realIn(ws, { limits: { widgetMaxBytes: bytes(wfull) - 1 } }));
    assert.equal(wr.write, true);
    assert.deepEqual(wr.snapshot.trimmed, { upcoming: false, events: false, reminders: false, packing: pc > 0, shopping: sc > 0 }, `widget ${pc}/${sc}`);
  }
});

test('AW-01c：ウィジェットの最後の手段：余りは持ち物から足す・trimmed のフラグ（リマインダー・予定・リスト）が段ごとに立つ', () => {
  const w = realistic(10, 10, 10, 10, 30, 0, '2026-12-20T15:00'); // ウィジェットのリマインダーは今日の分だけ
  const full = P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: BIG } })).snapshot;
  const at = (n) => P.buildAppleWidgetSnapshot(realIn(w, { limits: { widgetMaxBytes: n } }));
  const partial = { 'trimmed.partial': 'ラベルの文trimmed.partial' };
  const shape = (p, h, r, e, flags) => ({
    ...full, labels: { ...full.labels, ...partial }, packing: { ...full.packing, items: full.packing.items.slice(0, p) }, shopping: { ...full.shopping, items: full.shopping.items.slice(0, h) },
    reminders: full.reminders.slice(0, r), events: full.events.slice(0, e), trimmed: { upcoming: false, events: false, reminders: false, packing: true, shopping: true, ...flags },
  });
  // 余り：持ち物が先に1件多くなる（4・3）。1バイト下げると持ち物の余りは入らない
  const limit = bytes(shape(4, 3, 10, 10, {}));
  assert.ok(bytes(shape(4, 4, 10, 10, {})) > limit && bytes(shape(3, 4, 10, 10, {})) <= limit, '買い物から足す形の方が小さいか同じ（変異の区別）');
  const r = at(limit);
  assert.deepEqual([r.snapshot.packing.items.length, r.snapshot.shopping.items.length], [4, 3]);
  assert.deepEqual(r.snapshot.trimmed, { upcoming: false, events: false, reminders: false, packing: true, shopping: true });
  // リマインダーまで削る段・予定まで削る段のフラグ
  const noLists = at(bytes(shape(0, 0, 10, 10, {})) - 1).snapshot;
  assert.deepEqual(noLists.trimmed, { upcoming: false, events: false, reminders: noLists.reminders.length < 10, packing: true, shopping: true });
  assert.ok(noLists.reminders.length < 10 && noLists.trimmed.reminders === true);
  const noRem = at(bytes(shape(0, 0, 0, 10, { reminders: true })) - 1).snapshot;
  assert.deepEqual(noRem.trimmed, { upcoming: true, events: true, reminders: true, packing: true, shopping: true });
  assert.equal(noRem.events.length < 10, true);
});

test('AW-01c：キーボードの連なりの切り方：keycap（FE0F なし）・肌色の一番薄い色・旗のタグの途中で切らない', () => {
  const KEYCAP = '1⃣';
  const LIGHT = '👍\u{1f3fb}';
  const ENG = '🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}';
  for (const [s, max, want] of [
    ['a' + KEYCAP + 'b', 2, 'a'], ['a' + KEYCAP + 'b', 3, 'a' + KEYCAP],
    ['a' + LIGHT + 'b', 2, 'a'], ['a' + LIGHT + 'b', 3, 'a' + LIGHT],
    ['a' + ENG + 'b', 2, 'a'], ['a' + ENG + 'b', 5, 'a'], ['a' + ENG + 'b', 8, 'a' + ENG],
    ['a' + '\u{1f3fa}' + 'b', 2, 'a\u{1f3fa}'], // 肌色の1つ手前（壺）は連なりではない
  ]) assert.equal(P.clipChars(s, max), want, `${JSON.stringify(s)} ${max}`);
});

test('AW-01c：切り方：連なりの続きの範囲を端ごとに固定する（範囲の両端は続き・その1つ外は続きでない：結合記号・タイ文字・ハングル・デーヴァナーガリー・肌色・タグ・異体字選択子）', () => {
  // [下端, 上端]。下端・上端そのものは連なりの続き（手前の1文字ごと戻す）。1つ外側は続きでない（そのまま切れる）
  const RANGES = [
    [0x200d, 0x200d], [0xfe00, 0xfe0f], [0x20e3, 0x20e3], [0x1f3fb, 0x1f3ff], [0xe0020, 0xe007f], [0xe0100, 0xe01ef],
    [0x0300, 0x036f], [0x1ab0, 0x1aff], [0x1dc0, 0x1dff], [0x20d0, 0x20ff], [0xfe20, 0xfe2f],
    [0x3099, 0x309a], [0x302a, 0x302f], [0x1160, 0x11ff],
    [0x0e31, 0x0e31], [0x0e34, 0x0e3a], [0x0e47, 0x0e4e],
    [0x0900, 0x0903], [0x093a, 0x094f],
    // AW-01d 小-5：範囲を広げた分
    [0x0951, 0x0957], [0x0962, 0x0963], [0x0e33, 0x0e33], [0x0eb1, 0x0eb1], [0x0eb3, 0x0ebc], [0x0ec8, 0x0ecd],
    [0x064b, 0x065f], [0x0670, 0x0670], [0x06d6, 0x06dc], [0x06df, 0x06e4], [0x06e7, 0x06e8], [0x06ea, 0x06ed],
    [0x0591, 0x05bd], [0x05bf, 0x05bf], [0x05c1, 0x05c2], [0x05c4, 0x05c5], [0x05c7, 0x05c7],
    [0x0981, 0x0983], [0x09bc, 0x09bc], [0x09be, 0x09cd], [0x09d7, 0x09d7], [0x09e2, 0x09e3],
    [0x0b82, 0x0b82], [0x0bbe, 0x0bcd], [0x0bd7, 0x0bd7],
  ];
  const isExt = (cp) => RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);
  let checked = 0;
  for (const [lo, hi] of RANGES) {
    for (const cp of [lo, hi, Math.floor((lo + hi) / 2)]) {
      assert.equal(P.clipChars('ab' + String.fromCodePoint(cp), 2), 'a', `U+${cp.toString(16)} は連なりの続き（手前の b ごと戻す）`);
      checked++;
    }
    for (const cp of [lo - 1, hi + 1]) {
      if (isExt(cp)) continue; // 隣の範囲に入る時は、その範囲の検査が見る
      assert.equal(P.clipChars('ab' + String.fromCodePoint(cp), 2), 'ab', `U+${cp.toString(16)} は連なりの続きではない（そのまま切る）`);
      checked++;
    }
  }
  assert.ok(checked > 150, `検査 ${checked} 件`);
  // ヴィラーマ（子音の母音を消す記号）の直後の子音は、前の子音と1つの連なり。8つのヴィラーマの全部で、その間では切らない
  for (const v of [0x094d, 0x09cd, 0x0a4d, 0x0acd, 0x0b4d, 0x0c4d, 0x0ccd, 0x0d4d].map((c) => String.fromCodePoint(c))) {
    const out = P.clipChars('ab' + 'क' + v + 'ष' + 'x', 4);
    assert.ok(!out.endsWith(v), `U+${v.codePointAt(0).toString(16)} の直後で切らない：${JSON.stringify(out)}`);
    // 直後がインド系の文字の範囲（U+0900〜0DFF）の外なら、連なりと見ない
    assert.ok(P.clipChars('ab' + 'क' + v + 'ࣿ' + 'x', 4).endsWith(v), `U+08FF は連なりと見ない U+${v.codePointAt(0).toString(16)}`);
    assert.ok(P.clipChars('ab' + 'क' + v + '฀' + 'x', 4).endsWith(v), `U+0E00 は連なりと見ない U+${v.codePointAt(0).toString(16)}`);
  }
  // 実際の連なり：タイ文字・デーヴァナーガリー・ハングル（NFD）・濁点（結合）を途中で切らない
  assert.equal(P.clipChars('กำ' + 'ก' + 'ั' + 'x', 3), 'กำ', 'ก + ั（結合）の間では切らない');
  assert.equal(P.clipChars('ab' + 'क' + 'ि' + 'x', 3), 'ab', 'क + ि の間では切らない');
  assert.equal(P.clipChars('ab' + '한' + 'x', 3), 'ab', 'ハングル NFD の初声・中声・終声の間では切らない');
  assert.equal(P.clipChars('ab' + 'が' + 'x', 3), 'ab', 'か + 濁点（結合）の間では切らない');
});

// ─── 13. AW-01d 中-1：Watch の窓は「期間の日 ∪ 期間の外で予定のある日」の集合（1件の遠い予定に引っ張られない） ─────────────────────────

const dateIn = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const NOW_D = new Date('2026-12-20T12:00:00.000Z'); // Tokyo 21:00・2026-12-20
const daysOf = (r) => r.snapshot.days.map((d) => d.dateLocal);
const range = (a, b) => { const out = []; for (let d = a; d <= b; d = dayAdd(d, 1)) out.push(d); return out; };
const evAt = (i, date, o = {}) => mkEvent(i, { startsLocal: `${date}T10:00`, ...o });
/** 受け手（Swift）の並べ方（設計 §3-4「例外の規則」）：dateLocal が days に在ればその日、無い時だけ startsAt の端末の日付の日。どちらにも無ければ null */
const placeDay = (e, dset, tz) => {
  if (dset.has(e.dateLocal)) return e.dateLocal;
  const d = dateIn(Date.parse(e.startsAt), tz);
  return dset.has(d) ? d : null;
};
const isAscUnique = (days) => days.every((d, i) => i === 0 || days[i - 1] < d);

test('AW-01d 中-1：検品の再現 R1〜R3（遠い準備の予定・終わった旅行と先の予定・年を間違えた予定）。窓が1件の予定に引っ張られない', () => {
  const w = (events, trip, o = {}) => watch({ state: stateOf({ events }), trip, tz: 'Asia/Tokyo', now: NOW_D, ...o });
  const trip = { id: 1, name: 'T', startDate: '2027-03-01', endDate: '2027-03-07' };
  // R1：旅行 2027-03-01〜03-07＋準備の予定 12-10（今日 12-20）。`38248db` は旅行の7日・予定3件
  const trips3 = [evAt(1, '2027-03-01'), evAt(2, '2027-03-03'), evAt(3, '2027-03-07')];
  const r1 = w([...trips3, evAt(4, '2026-12-10')], trip);
  assert.deepEqual(daysOf(r1), ['2026-12-10', ...range('2027-03-01', '2027-03-07')], '12-10 と旅行の7日の8日だけ（間の空の日は入らない）');
  assert.deepEqual(r1.snapshot.events.map((e) => e.id), ['e4', 'e1', 'e2', 'e3'], '予定は4件とも入る');
  assert.equal(r1.snapshot.totals.events, 4);
  // R1b：準備の予定が今日 → 旅行の予定が消えない
  const r1b = w([...trips3, evAt(4, '2026-12-20')], trip);
  assert.deepEqual(daysOf(r1b), ['2026-12-20', ...range('2027-03-01', '2027-03-07')]);
  assert.deepEqual(r1b.snapshot.events.map((e) => e.id), ['e4', 'e1', 'e2', 'e3']);
  // R2：終わった旅行（11-20〜11-30）＋ずっと先の予定 2027-06-01
  const trip2 = { id: 1, name: 'T', startDate: '2026-11-20', endDate: '2026-11-30' };
  const r2 = w([evAt(1, '2026-11-21'), evAt(2, '2026-11-29'), evAt(3, '2027-06-01')], trip2);
  assert.deepEqual(daysOf(r2), [...range('2026-11-20', '2026-11-30'), '2027-06-01'], '12日：先の予定の日が先頭の側に1日、旅行の11日');
  assert.equal(r2.snapshot.days.length, 12);
  assert.deepEqual(r2.snapshot.events.map((e) => e.id), ['e1', 'e2', 'e3']);
  // R3：5日の旅行の途中（12-20）＋年を間違えた予定（2028）。昨日の予定が落ちない
  const trip3 = { id: 1, name: 'T', startDate: '2026-12-18', endDate: '2026-12-22' };
  const r3 = w([evAt(1, '2026-12-19'), evAt(2, '2026-12-20'), evAt(3, '2028-12-20')], trip3);
  assert.deepEqual(daysOf(r3), [...range('2026-12-18', '2026-12-22'), '2028-12-20'], '6日（55日の空は入らない）');
  assert.deepEqual(r3.snapshot.events.map((e) => e.id), ['e1', 'e2', 'e3'], '昨日の予定（e1）が落ちない');
  // 長い旅行の途中は今までと同じ「今日から60日」。先の予定・前の予定は窓の外なので落ちる（窓は60日まで）
  const long = { id: 1, name: 'T', startDate: '2026-12-01', endDate: '2027-03-31' };
  const r4 = w([evAt(1, '2026-12-25'), evAt(2, '2026-11-15'), evAt(3, '2027-06-01')], long);
  assert.deepEqual(daysOf(r4), range('2026-12-20', '2027-02-17'), '今日から60日');
  assert.deepEqual(r4.snapshot.events.map((e) => e.id), ['e1']);
  // 期間が無い旅行は今までと同じ（予定のある日：今日以降を先に・足りない分は今日より前の新しい方から）
  const r5 = w([evAt(1, '2026-12-10'), evAt(2, '2026-12-20'), evAt(3, '2027-03-01')], { id: 1, name: 'T' });
  assert.deepEqual(daysOf(r5), ['2026-12-10', '2026-12-20', '2027-03-01']);
});

test('AW-01d 中-1（格子）：期間の位置 × 長さ × 期間の外の予定の置き方 2,208 件。窓は「期間の日 ∪ 予定のある日」から今日以降を先に60日（独立に作った参照と一致）。旧（38248db）で出ていた予定・AW-01c で入るようになった予定は、60日の上限で落ちる物のほかは出る', (t) => {
  const today = '2026-12-20';
  const offsets = [-200, -120, -90, -61, -60, -59, -30, -10, -7, -3, -1, 0, 1, 3, 7, 30, 59, 60, 61, 90, 120, 200, 400];
  const lengths = [1, 2, 5, 7, 30, 59, 60, 100];
  const outside = [
    () => [], (s) => [dayAdd(s, -1)], (s) => [dayAdd(s, -10)], (s) => [dayAdd(s, -100)],
    (s, e) => [dayAdd(e, 1)], (s, e) => [dayAdd(e, 10)], (s, e) => [dayAdd(e, 100)], (s, e) => [dayAdd(e, 400)],
    () => ['2028-12-20'], (s, e) => [dayAdd(s, -1), dayAdd(e, 1)],
    (s, e) => [dayAdd(s, -5), dayAdd(s, -4), dayAdd(s, -3), dayAdd(e, 3), dayAdd(e, 4)],
    (s, e) => (today < s || today > e ? [today] : [dayAdd(e, 2)]),
  ];
  // 旧（38248db）の窓：旅行の期間だけ（今日を期間へ寄せた日から先 → 足りない分を前から）。独立に写した参照
  const oldDays = (s, e) => {
    const anchor = today < s ? s : today > e ? e : today;
    const fwd = []; for (let d = anchor; d <= e && fwd.length < 60; d = dayAdd(d, 1)) fwd.push(d);
    const back = []; for (let d = dayAdd(anchor, -1); d >= s && back.length < 60 - fwd.length; d = dayAdd(d, -1)) back.unshift(d);
    return [...back, ...fwd];
  };
  let cases = 0; let oldDropped = 0; let outDropped = 0; let oldVisibleTotal = 0; let outsideTotal = 0; let oneRisk = 0;
  for (const off of offsets) {
    for (const len of lengths) {
      const start = dayAdd(today, off); const end = dayAdd(start, len - 1);
      const inside = [start, dayAdd(start, Math.floor((len - 1) / 2)), end];
      for (const make of outside) {
        const outsideDates = make(start, end);
        const events = [...inside, ...outsideDates].map((d, i) => evAt(i + 1, d));
        const trip = { id: 1, name: 'T', startDate: start, endDate: end };
        const r = watch({ state: stateOf({ events }), trip, tz: 'Asia/Tokyo', now: NOW_D });
        const days = daysOf(r);
        const label = `${off}/${len}/${outsideDates.join(',')}`;
        // 参照：全部の候補（期間の全日＋予定の日）を数え上げ、今日以降を先に60・足りない分は今日より前の新しい方から
        const cand = [...new Set([...range(start, end), ...events.map((e) => e.startsLocal.slice(0, 10))])].sort();
        const up = cand.filter((d) => d >= today).slice(0, 60);
        const back = cand.filter((d) => d < today).slice(-(60 - up.length));
        assert.deepEqual(days, [...(60 - up.length > 0 ? back : []), ...up], label);
        assert.ok(days.length > 0 && days.length <= 60, `④窓が空にならない・60日まで ${label}`);                                  // ④
        if ((today >= start && today <= end) || events.some((e) => e.startsLocal.startsWith(today))) assert.ok(days.includes(today), `③今日が窓に在る ${label}`); // ③
        const ids = new Set(r.snapshot.events.map((e) => e.id));
        const dset = new Set(days);
        assert.ok(isAscUnique(days), `昇順・重複なし ${label}`);
        for (const e of r.snapshot.events) assert.ok(placeDay(e, dset, 'Asia/Tokyo') !== null, `${label}：予定 ${e.id}（${e.dateLocal}）は dateLocal も端末の日付も days に無い`);
        // ①旧で出ていた予定は今も出る（60日の上限で窓から外れた物は除く：その日が窓に無く、窓が60日いっぱい）
        const od = new Set(oldDays(start, end));
        for (const e of events) {
          const d = e.startsLocal.slice(0, 10);
          const wasVisible = od.has(d) && d >= start && d <= end;
          const isOutside = d < start || d > end;
          if (wasVisible) oldVisibleTotal++;
          if (isOutside) outsideTotal++;
          if (ids.has(e.id)) continue;
          assert.ok(!dset.has(d) && days.length === 60, `${label}：予定 ${e.id}（${d}）が窓の外でないのに落ちた`);
          if (wasVisible) oldDropped++;       // ①の落ちた数
          if (isOutside) outDropped++;        // ②（AW-01c で入るようになった物）の落ちた数
        }
        // ②窓に入った日の予定は全部出る
        for (const e of events) if (dset.has(e.startsLocal.slice(0, 10))) assert.ok(ids.has(e.id), `②${label}：窓の中の日の予定 ${e.id} が無い`);
        assert.equal(r.snapshot.totals.events, ids.size);
        cases++;
        if (days.length === 60) oneRisk++;
      }
    }
  }
  assert.equal(cases, 2208);
  t.diagnostic(`格子 ${cases} 件：旧で出ていた予定 ${oldVisibleTotal} 件のうち上限で落ちた ${oldDropped} 件・期間の外の予定 ${outsideTotal} 件のうち上限で落ちた ${outDropped} 件（窓が60日いっぱいの格子 ${oneRisk} 件）`);
  assert.ok(oldVisibleTotal > 3000 && outsideTotal > 2500);
});

test('AW-01d 小-1：dateLocal が days に無い予定は、startsAt を端末の時刻帯の日付に直した日に出る（その日は必ず days に在る）。乱択', (t) => {
  const rnd = rng(20261205);
  const tzs = ['Europe/Paris', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Etc/GMT+12', 'UTC'];
  let events = 0; let exceptional = 0; let scenarios = 0;
  for (let n = 0; n < 700; n++) {
    const deviceTz = tzs[Math.floor(rnd() * tzs.length)];
    const nowMs = Date.parse('2026-12-20T00:00:00Z') + Math.floor(rnd() * 5 * 86_400_000) - 2 * 86_400_000;
    const todayD = dateIn(nowMs, deviceTz);
    const hasPeriod = rnd() < 0.7;
    const sOff = Math.floor(rnd() * 120) - 60; const len = 1 + Math.floor(rnd() * 150);
    const trip = hasPeriod ? { id: 1, name: 'T', startDate: dayAdd(todayD, sOff), endDate: dayAdd(todayD, sOff + len - 1) } : { id: 1, name: 'T' };
    const evs = [];
    for (let i = 0; i < 1 + Math.floor(rnd() * 8); i++) {
      // 半分は今日の前後2日（別の時刻帯で入れた予定の日付が、今日の前後でずれる所）、半分は広く
      const date = dayAdd(todayD, rnd() < 0.5 ? Math.floor(rnd() * 5) - 2 : Math.floor(rnd() * 160) - 80);
      const hh = String(Math.floor(rnd() * 24)).padStart(2, '0');
      evs.push(mkEvent(i + 1, { startsLocal: `${date}T${hh}:${rnd() < 0.5 ? '00' : '30'}`, tz: tzs[Math.floor(rnd() * tzs.length)] }));
    }
    const r = watch({ state: stateOf({ events: evs }), trip, tz: deviceTz, now: new Date(nowMs) });
    const dset = new Set(daysOf(r));
    assert.ok(isAscUnique(daysOf(r)), `${n}：days は昇順・重複なし`);
    scenarios++;
    for (const e of r.snapshot.events) {
      events++;
      if (dset.has(e.dateLocal)) continue;
      exceptional++;
      const deviceDate = dateIn(Date.parse(e.startsAt), deviceTz);
      assert.ok(dset.has(deviceDate), `${n}：${e.id} dateLocal ${e.dateLocal} は days に無く、端末の日付 ${deviceDate} も無い`);
    }
  }
  t.diagnostic(`乱択 ${scenarios} 件・予定 ${events} 件のうち dateLocal が days に無い物 ${exceptional} 件：全部、startsAt の端末の日付が days に在る`);
  assert.ok(events > 1500 && exceptional > 5, `${events} / ${exceptional}`);
  // 具体例：LA の 12-20 20:00 の便・今日が Tokyo の 12-21。dateLocal 12-20 は days に無く、端末の日付 12-21 が days に在る
  const trip = { id: 1, name: 'T', startDate: '2026-10-01', endDate: '2027-03-31' };
  const r = watch({ state: stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-20T20:00', tz: 'America/Los_Angeles' })] }), trip, tz: 'Asia/Tokyo', now: new Date('2026-12-21T03:00:00Z') });
  assert.equal(r.snapshot.events.length, 1);
  assert.equal(r.snapshot.events[0].dateLocal, '2026-12-20');
  assert.ok(!daysOf(r).includes('2026-12-20'), '予定の日付（12-20）は期間の中だが、窓（今日 12-21 から60日）の外。端末の日付 12-21 の側で入る');
  assert.ok(daysOf(r).includes('2026-12-21'));
});

// ─── 14. AW-01d 小-7：試験の穴 8 件のうち射影の側（W11・W12・W13・W16・A05） ───────────────────────────────

test('AW-01d 穴 W11・W12・W13：200件を超える時の「今日以降を先に・足りない分は今日より前の新しい方から」は、開始の時刻（今日の始まりちょうど・同じ日付でも前の時刻・今の時刻ではない）で決まる', () => {
  // 端末 Tokyo・今日 12-20（Tokyo の今日の始まり＝ UTC 12-19 15:00）。Kiritimati（UTC+14）の 12-20 05:00 は、ちょうど今日の始まり
  const trip = { id: 1, name: 'T', startDate: '2026-12-15', endDate: '2027-01-19' };
  const future = Array.from({ length: APPLE_COMPANION.watchMaxEvents - 2 }, (_, i) => mkEvent(10 + i, { startsLocal: '2026-12-21T10:00', tz: 'Asia/Tokyo' }));
  const A = mkEvent(1, { startsLocal: '2026-12-20T05:00', tz: 'Pacific/Kiritimati' });  // 開始＝今日の始まりちょうど（今日以降）
  const B = mkEvent(2, { startsLocal: '2026-12-20T04:00', tz: 'Pacific/Kiritimati' });  // 日付は今日だが、開始は今日の始まりの1時間前（今日より前）
  const C = mkEvent(3, { startsLocal: '2026-12-19T10:00', tz: 'Asia/Tokyo' });          // 昨日（今日より前で、B より古い）
  const r = watch({ state: stateOf({ events: [...future, A, B, C] }), trip, tz: 'Asia/Tokyo', now: NOW_D, limits: { watchMaxBytes: BIG }, categoryLabel: undefined });
  const ids = r.snapshot.events.map((e) => e.id);
  assert.equal(ids.length, APPLE_COMPANION.watchMaxEvents);
  assert.equal(r.snapshot.totals.events, APPLE_COMPANION.watchMaxEvents + 1);
  assert.ok(ids.includes('e1'), '今日の始まりちょうどの予定（A）は「今日以降」');
  assert.ok(ids.includes('e2'), '日付が今日でも開始が今日の始まりより前の予定（B）は「今日より前」の側で、足りない1件に選ばれる（C より新しい）');
  assert.ok(!ids.includes('e3'), '足りない分は今日より前の新しい方から：C は落ちる');
  assert.equal(new Set(ids).size, ids.length, '同じ予定が2回入らない');
  assert.deepEqual(ids.slice(0, 2), ['e2', 'e1'], '開始の順（B → A → 先の予定）');
});

test('AW-01d 穴 W16：ウィジェットの大きさの削り（段1）は、今日の始まりちょうどの予定を捨てない', () => {
  const trip = { id: 1, name: 'T', startDate: '2026-12-15', endDate: '2027-01-19' };
  const A = mkEvent(1, { startsLocal: '2026-12-20T05:00', tz: 'Pacific/Kiritimati', title: 'a'.repeat(60) }); // Tokyo の今日の始まりちょうど
  const ws = stateOf({ events: [A], listItems: Array.from({ length: 10 }, (_, i) => mkItem(i, 'packing', { id: uid(4000 + i), title: '持ち物の名前です'.repeat(3) })) });
  const wfull = P.buildAppleWidgetSnapshot(realIn(ws, { trip, tz: 'Asia/Tokyo', now: NOW_D, limits: { widgetMaxBytes: BIG } })).snapshot;
  assert.deepEqual(wfull.events.map((e) => e.id), ['e1'], '今日の始まりちょうどの予定は、ウィジェットの予定（今日以降）に入る');
  const wr = P.buildAppleWidgetSnapshot(realIn(ws, { trip, tz: 'Asia/Tokyo', now: NOW_D, limits: { widgetMaxBytes: bytes(wfull) - 1 } }));
  assert.equal(wr.write, true);
  assert.deepEqual(wr.snapshot.events.map((e) => e.id), ['e1'], '予定は残し、先に削るのは持ち物');
  assert.ok(wr.snapshot.packing.items.length < 10);
  assert.equal(wr.snapshot.trimmed.events, false);
});

test('AW-01d 穴 A05：ack を見る行数の上限は 1000 行（後ろから数えて 1000 行目は見る・1001 行目は見ない）。定数の値も固定する', () => {
  assert.equal(APPLE_COMPANION.watchAckScanMax, 1000);
  const rows = Array.from({ length: 1500 }, () => ({ opId: '!!', result: 'applied' })); // 形の合わない行が続く
  rows[500] = { opId: 'edge-1000th', result: 'applied' }; // 後ろから数えて 1000 行目
  rows[499] = { opId: 'edge-1001st', result: 'applied' };
  for (const kind of [watch, (o) => watch({ ...o, access: 'upsell' })]) {
    assert.deepEqual(kind({ ack: rows }).snapshot.ack.map((a) => a.opId), ['edge-1000th']);
  }
});

test('AW-01d 中-1：窓を集合にしても、大きさの釣り合い（60/300/300/20）は悪くならない', () => {
  const sn = realWatch(realistic(60, 300, 300, 20, 8, 30)).snapshot;
  assert.deepEqual([sn.packing.length, sn.shopping.length, sn.events.length, sn.reminders.length], [279, 279, 60, 20], '以前（38248db・de17ecb）と同じ：持ち物・買い物 279 件ずつ・予定 60・リマインダー 20');
  assert.ok(bytes(sn) <= APPLE_COMPANION.watchMaxBytes);
});

// ─── 15. AW-01d：変異で見つけた穴（リストごとの件数・期間の向き・分類の空・ヴィラーマの範囲） ─────────────────────

test('AW-01d 中-2：未チェックの件数は持ち物と買い物で別の鍵。それぞれのリストの件数だけを渡す（合計・取り違えを渡さない）', () => {
  const items = [
    ...Array.from({ length: 4 }, (_, i) => mkItem(i, 'packing')),
    ...Array.from({ length: 2 }, (_, i) => mkItem(10 + i, 'packing', { checked: true, checkedAt: '2026-12-20T00:00:00Z' })),
    ...Array.from({ length: 7 }, (_, i) => mkItem(20 + i, 'shopping')),
    ...Array.from({ length: 3 }, (_, i) => mkItem(30 + i, 'shopping', { checked: true, checkedAt: '2026-12-20T00:00:00Z' })), // 買い物にもチェック済みを混ぜる（全件数を渡す変異を見分ける。AW-01e N-K02）
  ];
  const state = stateOf({ listItems: items });
  assert.ok(!P.LABEL_KEYS.includes('list.uncheckedCount'));
  assert.ok(P.LABEL_KEYS.includes('list.packing.unchecked') && P.LABEL_KEYS.includes('list.shopping.unchecked'));
  for (const [kind, fn] of [['widget', P.buildAppleWidgetSnapshot], ['watch', P.buildWatchContext]]) {
    const seen = {};
    const labels = (key, params) => { seen[key] = params; return key; };
    const r = fn(input({ state, labels }));
    assert.equal(r.write, true, kind);
    assert.deepEqual(seen['list.packing.unchecked'], { count: 4 }, `${kind}：持ち物だけ`);
    assert.deepEqual(seen['list.shopping.unchecked'], { count: 7 }, `${kind}：買い物だけ（持ち物との合計 11 でも、チェック済みを含む全件数 10 でもない）`);
    assert.equal(r.snapshot.labels['list.packing.unchecked'], 'list.packing.unchecked');
    assert.equal(r.snapshot.labels['list.shopping.unchecked'], 'list.shopping.unchecked');
    assert.ok(P.allowedLabelKeys(kind, false).includes('list.shopping.unchecked'));
  }
});

test('AW-01d 中-2：locked の labels に許す鍵は、見出し・案内・「一部だけ表示」だけ（件数の鍵は入らない）', () => {
  for (const reason of ['hidden', 'upsell', 'read_only', 'expired', 'nosnap', 'newer']) {
    for (const kind of ['widget', 'watch']) {
      const allowed = P.allowedLabelKeys(kind, true, reason);
      assert.ok(!allowed.includes('list.packing.unchecked') && !allowed.includes('list.shopping.unchecked'), `${kind} ${reason}`);
      assert.ok(allowed.length <= 3 + 4, `${kind} ${reason}：${allowed.join()}`);
    }
  }
});

test('AW-01d 中-1：向きの逆の期間（開始が終了より後）は期間なしとして扱う（旅行の日を作らない）', () => {
  const ev = [evAt(1, '2026-12-22'), evAt(2, '2026-12-24')];
  const w = (trip) => watch({ state: stateOf({ events: ev }), trip, tz: 'Asia/Tokyo', now: NOW_D });
  const base = w({ id: 1, name: 'T', startDate: null, endDate: null });
  const rev = w({ id: 1, name: 'T', startDate: '2026-12-28', endDate: '2026-12-18' });
  assert.deepEqual(daysOf(rev), daysOf(base), '期間なしと同じ窓');
  assert.deepEqual(daysOf(rev), ['2026-12-22', '2026-12-24']);
});

test('AW-01d 小-2：分類の訳が空の文字を返したら、分類はキーの名前（空にしない）', () => {
  const state = stateOf({ listItems: [mkItem(1, 'packing', { category: 'electronics' })] });
  for (const bad of ['', undefined, null, 5]) {
    const r = watch({ state, categoryLabel: () => bad }).snapshot;
    assert.equal(r.packing[0].category, 'electronics', String(bad));
  }
  assert.equal(watch({ state, categoryLabel: () => 'X' }).snapshot.packing[0].category, 'X');
});

test('AW-01d 小-5：ヴィラーマの直後が U+0DFF（範囲の上端）の時も、連なりとして途中で切らない', () => {
  for (const v of [0x094d, 0x09cd, 0x0a4d, 0x0acd, 0x0b4d, 0x0c4d, 0x0ccd, 0x0d4d].map((c) => String.fromCodePoint(c))) {
    const out = P.clipChars('ab' + 'क' + v + '෿' + 'x', 4);
    assert.ok(!out.endsWith(v), `U+${v.codePointAt(0).toString(16)} の直後の U+0DFF で切らない：${JSON.stringify(out)}`);
  }
});

// ─── 16. AW-01e：AW-01d 確認の検品の指摘（新-1〜新-4・試験の穴 W12・W13・N-K02・N-K08） ──────────────────────────────

test('AW-01e 新-1：予定は「dateLocal が days に在ればその日・無い時だけ端末の日付の日」に並べる。全部を端末の日付で並べると消える予定が在る（検品の2例）', () => {
  const tz = 'Asia/Tokyo';
  const trip = { id: 1, name: 'T', startDate: '2027-03-01', endDate: '2027-03-07' };
  const dinner = mkEvent(1, { startsLocal: '2027-03-07T20:00', tz: 'Europe/Paris' });          // 最終日の夕食（Tokyo では 3/8 04:00）
  const la = mkEvent(2, { startsLocal: '2027-01-15T19:00', tz: 'America/Los_Angeles' });        // 期間の外の予定（Tokyo では 1/16 12:00）
  const r = watch({ state: stateOf({ events: [dinner, la] }), trip, tz, now: NOW_D });
  const dset = new Set(daysOf(r));
  assert.deepEqual(daysOf(r), ['2027-01-15', ...range('2027-03-01', '2027-03-07')]);
  assert.deepEqual(r.snapshot.events.map((e) => e.id), ['e2', 'e1']);
  assert.deepEqual(r.snapshot.events.map((e) => dateIn(Date.parse(e.startsAt), tz)), ['2027-01-16', '2027-03-08'], '端末の日付は dateLocal の翌日');
  for (const e of r.snapshot.events) {
    assert.ok(dset.has(e.dateLocal), `${e.id}：dateLocal ${e.dateLocal} は days に在る`);
    assert.ok(!dset.has(dateIn(Date.parse(e.startsAt), tz)), `${e.id}：端末の日付は days に無い（全部を端末の日付で並べると、この予定はどの日にも出ない）`);
    assert.equal(placeDay(e, dset, tz), e.dateLocal, `${e.id}：dateLocal の日に出す`);
  }
});

test('AW-01e 新-2（検品の再現）：今日が期間の外で今日以降の候補が60日を埋めても、ウィジェットが今日の予定として出す予定（予定の日付は昨日・端末では今日）は Watch に在る', () => {
  // 端末 Tokyo・今 12-20 12:00（＝03:00Z）・旅行 12-22〜03-31・予定 12-19 22:00 America/Los_Angeles（＝ Tokyo 12-20 15:00）
  const trip = { id: 1, name: 'T', startDate: '2026-12-22', endDate: '2027-03-31' };
  const now = new Date('2026-12-20T03:00:00.000Z');
  const s = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-19T22:00', tz: 'America/Los_Angeles' })] });
  const w = widget({ state: s, trip, tz: 'Asia/Tokyo', now }).snapshot;
  assert.deepEqual(w.events.map((e) => e.id), ['e1'], 'ウィジェットは「今日の予定」として出す');
  const a = watch({ state: s, trip, tz: 'Asia/Tokyo', now });
  assert.deepEqual(a.snapshot.events.map((e) => e.id), ['e1'], 'Watch にも在る');
  assert.equal(a.snapshot.totals.events, 1);
  const days = daysOf(a);
  assert.equal(days.length, APPLE_COMPANION.watchMaxDays, '窓は60日のまま');
  assert.deepEqual([days[0], days[1], days[59]], ['2026-12-20', '2026-12-22', '2027-02-18'], '今日（予定の端末の日付）が先頭に足され、期間の日が1日押し出される');
  assert.ok(isAscUnique(days));
  const e = a.snapshot.events[0];
  assert.equal(e.dateLocal, '2026-12-19');
  assert.equal(placeDay(e, new Set(days), 'Asia/Tokyo'), '2026-12-20', 'dateLocal（12-19）は days に無いので、端末の日付（12-20）の日に出す');
});

test('AW-01e 新-2（境）：足す日は「予定の日付が今日より前で、開始が今日の始まり以降」の予定の端末の日付。今の時刻では決めない・今日の始まりちょうどは入る・1分前は入らない・予定の日付が今日以降なら足さない・端末の日付が明日以降ならその日', () => {
  const trip = { id: 1, name: 'T', startDate: '2026-12-22', endDate: '2027-03-31' };
  const dOf = (snap) => snap.days.map((d) => d.dateLocal);
  const run = (events, o = {}) => {
    const a = watch({ state: stateOf({ events }), trip, tz: 'Asia/Tokyo', now: NOW_D, ...o });
    const w = widget({ state: stateOf({ events }), trip, tz: 'Asia/Tokyo', now: NOW_D, ...o });
    return { a: a.snapshot, w: w.snapshot };
  };
  // ① 今（Tokyo 21:00）より前の今日の予定：LA 12-19 10:00 ＝ Tokyo 12-20 03:00
  const early = run([mkEvent(1, { startsLocal: '2026-12-19T10:00', tz: 'America/Los_Angeles' })]);
  assert.deepEqual(early.w.events.map((e) => e.id), ['e1']);
  assert.deepEqual(early.a.events.map((e) => e.id), ['e1'], '今の時刻より前でも、今日の始まり以降なら Watch に在る');
  assert.equal(dOf(early.a)[0], '2026-12-20');
  // ② 今日の始まりちょうど（Tokyo 12-20 00:00 ＝ LA 12-19 07:00）は入る。1分前（LA 06:59）は入らない
  const edge = run([mkEvent(1, { startsLocal: '2026-12-19T07:00', tz: 'America/Los_Angeles' })]);
  assert.deepEqual(edge.w.events.map((e) => e.id), ['e1']);
  assert.deepEqual(edge.a.events.map((e) => e.id), ['e1'], '今日の始まりちょうどは「今日以降」');
  const before = run([mkEvent(1, { startsLocal: '2026-12-19T06:59', tz: 'America/Los_Angeles' })]);
  assert.deepEqual(before.w.events.map((e) => e.id), [], 'ウィジェットは出さない');
  assert.deepEqual(before.a.events.map((e) => e.id), [], '今日の始まりの1分前は今日の予定でない（Watch も出さない）');
  assert.ok(!dOf(before.a).includes('2026-12-20') && !dOf(before.a).includes('2026-12-19'), '足す日は無い（今日は days に無い）');
  assert.equal(dOf(before.a)[0], '2026-12-22');
  // ③ 予定の日付が今日以降の予定は、端末の日付を足さない（Kiritimati 12-22 02:00 ＝ Tokyo 12-21 21:00。予定の日付 12-22 は期間の最初）
  const ahead = run([mkEvent(1, { startsLocal: '2026-12-22T02:00', tz: 'Pacific/Kiritimati' })]);
  assert.deepEqual(ahead.a.events.map((e) => e.id), ['e1']);
  assert.equal(dOf(ahead.a)[0], '2026-12-22', '12-21 は足さない');
  assert.equal(dOf(ahead.a).length, APPLE_COMPANION.watchMaxDays);
  // ④ 端末の日付が明日になる予定：端末 Kiritimati（UTC+14）・今 12-20 14:00・予定 Etc/GMT+12 の 12-19 23:00（＝ Kiritimati 12-21 01:00）
  const trip4 = { id: 1, name: 'T', startDate: '2027-01-10', endDate: '2027-04-30' };
  const now4 = new Date('2026-12-20T00:00:00.000Z');
  const s4 = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-19T23:00', tz: 'Etc/GMT+12' })] });
  const w4 = widget({ state: s4, trip: trip4, tz: 'Pacific/Kiritimati', now: now4 }).snapshot;
  assert.equal(w4.today.dateLocal, '2026-12-20');
  assert.deepEqual(w4.events.map((e) => e.id), ['e1'], 'ウィジェットには「次の予定」として在る');
  const a4 = watch({ state: s4, trip: trip4, tz: 'Pacific/Kiritimati', now: now4 });
  assert.deepEqual(a4.snapshot.events.map((e) => e.id), ['e1']);
  assert.deepEqual([daysOf(a4)[0], daysOf(a4)[1]], ['2026-12-21', '2027-01-10'], '足すのは予定の端末の日付（12-21）で、今日（12-20）ではない');
  assert.equal(daysOf(a4).length, APPLE_COMPANION.watchMaxDays);
});

test('AW-01f 小〜中-1（検品の再現）：予定の日付が窓に残る予定には、端末の日付を足さない（足した日が空の日にならず、古い日・古い予定を押し出さない）', () => {
  // 端末 Tokyo・今 12-20 12:00・終わった旅行 10-01〜12-15・予定 call 12-19 22:00 LA（＝ Tokyo 12-20 15:00。予定の日付 12-19 は窓に残る）と first 10-18 10:00 Tokyo（窓の一番古い日）
  const tz = 'Asia/Tokyo';
  const now = new Date('2026-12-20T03:00:00.000Z');
  const trip = { id: 1, name: 'T', startDate: '2026-10-01', endDate: '2026-12-15' };
  const s = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-19T22:00', tz: 'America/Los_Angeles' }), mkEvent(2, { startsLocal: '2026-10-18T10:00', tz })] });
  const w = widget({ state: s, trip, tz, now }).snapshot;
  assert.deepEqual(w.events.map((e) => e.id), ['e1'], 'ウィジェットは call を「今日の予定」に出す');
  const a = watch({ state: s, trip, tz, now });
  const days = daysOf(a);
  assert.deepEqual(days, [...range('2026-10-18', '2026-12-15'), '2026-12-19'], '今日（12-20）は足さない。一番古い日（10-18）も残る');
  assert.equal(days.length, APPLE_COMPANION.watchMaxDays);
  assert.deepEqual(a.snapshot.events.map((e) => e.id), ['e2', 'e1'], 'call も first も Watch に在る');
  const dset = new Set(days);
  for (const e of a.snapshot.events) assert.equal(placeDay(e, dset, tz), e.dateLocal, `${e.id}：予定の日付の日に出す`);
  assert.ok(isAscUnique(days));
});

test('AW-01f 小-2（境）：予定の日付が今日ちょうど・端末の日付が明日・窓が60日いっぱいでも、明日（空の日）を足さず、一番遠い日を押し出さない', () => {
  // 端末 Tokyo・今 12-20 12:00・旅行 12-22〜03-31・予定 12-20 22:00 LA（＝ Tokyo 12-21 15:00）と 02-18 10:00 Tokyo
  const tz = 'Asia/Tokyo';
  const now = new Date('2026-12-20T03:00:00.000Z');
  const trip = { id: 1, name: 'T', startDate: '2026-12-22', endDate: '2027-03-31' };
  const s = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-20T22:00', tz: 'America/Los_Angeles' }), mkEvent(2, { startsLocal: '2027-02-18T10:00', tz })] });
  const a = watch({ state: s, trip, tz, now });
  const days = daysOf(a);
  assert.deepEqual(days, ['2026-12-20', ...range('2026-12-22', '2027-02-18')], '予定の日付（今日 12-20）が候補に入るので、12-21 は足さない');
  assert.equal(days.length, APPLE_COMPANION.watchMaxDays);
  assert.deepEqual(a.snapshot.events.map((e) => e.id), ['e1', 'e2'], '2/18 の予定も Watch に在る');
  assert.equal(placeDay(a.snapshot.events[0], new Set(days), tz), '2026-12-20');
});

test('AW-01f 小-2・小-3：足す日は今日か明日だけ。予定の日付が今日より前の予定が2件とも窓に残らない時は2日足され、一番遠い2日が押し出される（足した日には予定が並ぶ）。遠い先の予定の端末の日付は足さない', () => {
  // ① 端末 Pacific/Kiritimati・今 12-20 14:30Z（今日 12-21）・旅行 12-24〜2027-04-01・予定 12-20 23:00 と 12-19 23:00（どちらも Pacific/Pago_Pago。端末の日付は 12-22 と 12-21）
  const tzK = 'Pacific/Kiritimati';
  const nowK = new Date('2026-12-20T14:30:00.000Z');
  const tripK = { id: 1, name: 'T', startDate: '2026-12-24', endDate: '2027-04-01' };
  const sK = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-20T23:00', tz: 'Pacific/Pago_Pago' }), mkEvent(2, { startsLocal: '2026-12-19T23:00', tz: 'Pacific/Pago_Pago' })] });
  assert.deepEqual(widget({ state: sK, trip: tripK, tz: tzK, now: nowK }).snapshot.events.map((e) => e.id).sort(), ['e1', 'e2'], 'ウィジェットには2件とも在る');
  const aK = watch({ state: sK, trip: tripK, tz: tzK, now: nowK });
  const dK = daysOf(aK);
  assert.deepEqual(dK, ['2026-12-21', '2026-12-22', ...range('2026-12-24', '2027-02-19')], '12-21 と 12-22 が足され、期間の一番遠い2日（2/20・2/21）が押し出される');
  assert.equal(dK.length, APPLE_COMPANION.watchMaxDays);
  assert.deepEqual(aK.snapshot.events.map((e) => [e.id, placeDay(e, new Set(dK), tzK)]), [['e2', '2026-12-21'], ['e1', '2026-12-22']], '足した2日には、それぞれ予定が並ぶ（空の日ではない）');
  // ② 遠い先の予定は足さない：端末 Etc/GMT+12・今 12-20（08:00）・旅行 12-20〜02-16（59日）・予定 A 02-19 12:00 UTC（端末の日付 02-19）と X 02-20 00:30 Pacific/Kiritimati（端末の日付 02-18）
  //   予定の日付（02-20）が今日より前でないので足さない。足すと 02-18 が入り、A の日（02-19）が押し出される
  const tzG = 'Etc/GMT+12';
  const nowG = new Date('2026-12-20T20:00:00.000Z');
  const tripG = { id: 1, name: 'T', startDate: '2026-12-20', endDate: '2027-02-16' };
  const sG = stateOf({ events: [mkEvent(1, { startsLocal: '2027-02-19T12:00', tz: 'UTC' }), mkEvent(2, { startsLocal: '2027-02-20T00:30', tz: 'Pacific/Kiritimati' })] });
  assert.equal(dateIn(Date.parse('2027-02-19T10:30:00.000Z'), tzG), '2027-02-18', '前提：X の端末の日付は予定の日付の2日前');
  const aG = watch({ state: sG, trip: tripG, tz: tzG, now: nowG });
  assert.deepEqual(daysOf(aG), [...range('2026-12-20', '2027-02-16'), '2027-02-19'], '02-18 は足さない');
  assert.deepEqual(aG.snapshot.events.map((e) => e.id), ['e1'], 'A は Watch に在る（X は窓の外）');
});

test('AW-01f 小〜中-1（求め直し）：足す日が在って窓を求め直す時も、期間の外の予定の日を残す（先の予定を 1 件だけ残す救済に頼らない）', () => {
  // 端末 Pacific/Kiritimati・今 12-20 14:30Z（今日 12-21）・旅行 12-23〜02-17（57日）・X 12-19 23:30 Pago_Pago（端末の日付は 12-21・もう始まっている）・期間の後の予定 3 件
  const tz = 'Pacific/Kiritimati';
  const now = new Date('2026-12-20T14:30:00.000Z');
  const trip = { id: 1, name: 'T', startDate: '2026-12-23', endDate: '2027-02-17' };
  const after = ['2027-02-19', '2027-02-20', '2027-02-21'].map((d, i) => mkEvent(i + 2, { startsLocal: `${d}T12:00`, tz }));
  const s = stateOf({ events: [mkEvent(1, { startsLocal: '2026-12-19T23:30', tz: 'Pacific/Pago_Pago' }), ...after] });
  assert.equal(range('2026-12-23', '2027-02-17').length, 57, '前提：期間は57日');
  const a = watch({ state: s, trip, tz, now });
  assert.deepEqual(daysOf(a), ['2026-12-21', ...range('2026-12-23', '2027-02-17'), '2027-02-19', '2027-02-20'], '12-21 が足され、押し出されるのは一番遠い 2/21 だけ');
  assert.deepEqual(a.snapshot.events.map((e) => e.id), ['e1', 'e2', 'e3'], '期間の後の予定も 2 件とも在る');
});

test('AW-01g A（検品の再現）：足した日で窓が変わり、別の予定の予定の日付の日が押し出される時は、その予定の端末の日付も足す。ウィジェットの予定で窓の最後の日以前の物は Watch に在る', () => {
  // 端末 Pacific/Kiritimati・今 12-20 14:30Z（今日 12-21）・旅行 12-23〜02-19（59日）・予定 X 12-19 23:30 と Y 12-20 23:30（どちらも Pago_Pago。端末の日付は 12-21 と 12-22）
  const tz = 'Pacific/Kiritimati';
  const now = new Date('2026-12-20T14:30:00.000Z');
  const trip = { id: 1, name: 'T', startDate: '2026-12-23', endDate: '2027-02-19' };
  const X = mkEvent(1, { startsLocal: '2026-12-19T23:30', tz: 'Pacific/Pago_Pago' });
  const Y = mkEvent(2, { startsLocal: '2026-12-20T23:30', tz: 'Pacific/Pago_Pago' });
  assert.equal(range('2026-12-23', '2027-02-19').length, 59, '前提：期間は59日');
  for (const events of [[X, Y], [Y, X]]) { // 入力の並びに依らない
    const s = stateOf({ events });
    const w = widget({ state: s, trip, tz, now }).snapshot;
    assert.deepEqual(w.events.map((e) => e.id).sort(), ['e1', 'e2'], 'ウィジェットは X も Y も出す');
    const a = watch({ state: s, trip, tz, now });
    const days = daysOf(a);
    // 一度目の窓は 12-20・12-23〜（X の 12-19 が窓に無いので 12-21 を足す）。二度目の窓では 12-20 が押し出され、Y も窓に無くなるので、12-22 も足す
    assert.deepEqual(days, ['2026-12-21', '2026-12-22', ...range('2026-12-23', '2027-02-18')], '12-21 と 12-22 が足され、一番遠い日（2/19）が押し出される');
    assert.equal(days.length, APPLE_COMPANION.watchMaxDays);
    assert.deepEqual(a.snapshot.events.map((e) => [e.id, placeDay(e, new Set(days), tz)]), [['e1', '2026-12-21'], ['e2', '2026-12-22']], 'Y も Watch に在り、足した日に並ぶ');
    const lastDay = days[days.length - 1];
    for (const e of w.events) {
      const dev = dateIn(Date.parse(e.startsAt), tz);
      if (dev >= '2026-12-21' && dev <= lastDay) assert.ok(a.snapshot.events.some((x) => x.id === e.id), `ウィジェットの予定 ${e.id} が Watch に在る`);
    }
  }
});

test('AW-01g A（格子）：端末が東・予定が西の時刻帯で、予定の日付が一昨日と昨日の予定 X・Y と、期間が57〜61日の旅行。足して窓が変わっても、ウィジェットの予定で窓の最後の日以前の物は全部 Watch に在り、足した日は今日か明日で予定が並ぶ', (t) => {
  const devTzs = ['Pacific/Kiritimati', 'Asia/Tokyo', 'Pacific/Auckland'];
  const evTzs = ['Pacific/Pago_Pago', 'Etc/GMT+12', 'America/Los_Angeles', 'Pacific/Honolulu'];
  let scenarios = 0; let events = 0; let inWin = 0; let both = 0; let pushed = 0;
  for (const deviceTz of devTzs) for (const evTz of evTzs) for (const len of [57, 58, 59, 60, 61]) for (const time of ['22:00', '23:30']) for (const shiftH of [0, 10]) {
    const nowMs = Date.parse('2026-12-20T14:30:00Z') + shiftH * 3_600_000;
    const todayD = dateIn(nowMs, deviceTz);
    const start = dayAdd(todayD, 2);
    const trip = { id: 1, name: 'T', startDate: start, endDate: dayAdd(start, len - 1) }; // 今日は期間の前（今日・明日は期間の日でない）
    const evs = [mkEvent(1, { startsLocal: `${dayAdd(todayD, -2)}T${time}`, tz: evTz }), mkEvent(2, { startsLocal: `${dayAdd(todayD, -1)}T${time}`, tz: evTz })];
    const state = stateOf({ events: evs });
    const a = watch({ state, trip, tz: deviceTz, now: new Date(nowMs) }).snapshot;
    const w = widget({ state, trip, tz: deviceTz, now: new Date(nowMs) }).snapshot;
    const days = a.days.map((d) => d.dateLocal);
    const dset = new Set(days);
    const ids = new Set(a.events.map((e) => e.id));
    const label = `${deviceTz} ${evTz} len=${len} ${time} ${new Date(nowMs).toISOString()} ${JSON.stringify(evs.map((e) => e.startsLocal))} days=${days[0]}..${days[days.length - 1]}(${days.length})`;
    assert.ok(isAscUnique(days) && days.length <= APPLE_COMPANION.watchMaxDays, `昇順・重複なし・60日まで ${label}`);
    const lastDay = days[days.length - 1] ?? '';
    for (const e of w.events) {
      const deviceDate = dateIn(Date.parse(e.startsAt), deviceTz);
      if (deviceDate >= todayD && deviceDate <= lastDay) { assert.ok(ids.has(e.id), `ウィジェットの予定 ${e.id}（${e.dateLocal}・端末の日付 ${deviceDate}）が Watch に無い ${label}`); inWin++; }
    }
    for (const e of a.events) { assert.ok(placeDay(e, dset, deviceTz) !== null, `${e.id} が dateLocal も端末の日付も days に無い ${label}`); events++; }
    const periodSet = new Set(range(trip.startDate, trip.endDate));
    const dateLocalSet = new Set(evs.map((e) => e.startsLocal.slice(0, 10)));
    let nAdded = 0;
    for (const d of days) {
      if (periodSet.has(d) || dateLocalSet.has(d)) continue;
      nAdded++;
      assert.ok(d === todayD || d === dayAdd(todayD, 1), `足した日 ${d} は今日か明日 ${label}`);
      assert.ok(a.events.some((e) => placeDay(e, dset, deviceTz) === d), `足した日 ${d} に並ぶ予定が無い（空の日） ${label}`);
    }
    if (nAdded === 2) both++;
    if (evs.some((e) => !dset.has(e.startsLocal.slice(0, 10)) && ids.has(e.id))) pushed++; // 予定の日付が窓に無く、端末の日付の日で Watch に在る
    scenarios++;
  }
  t.diagnostic(`格子 ${scenarios} 件・予定 ${events} 件・窓の中のウィジェットの予定 ${inWin} 件・2日足した物 ${both} 件・予定の日付が窓に無く端末の日付の日に並ぶ予定が在る物 ${pushed} 件`);
  assert.ok(events > 150 && inWin > 150 && both >= 10 && pushed >= 20, `${events} / ${inWin} / ${both} / ${pushed}`);
});

test('AW-01e 新-1・新-2（性質）：窓が60日いっぱいになる旅行を含む乱択。ウィジェットの予定は全部 Watch に在り、Watch の全部の予定は「dateLocal か端末の日付」の日に並べられ、days は昇順・重複なし・60日まで', (t) => {
  const rnd = rng(20261206);
  const tzs = ['Europe/Paris', 'Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Etc/GMT+12', 'UTC'];
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  let scenarios = 0; let events = 0; let viaDevice = 0; let needAdd = 0; let full = 0; let inWin = 0; let added = 0;
  for (let n = 0; n < 480; n++) {
    const deviceTz = pick(tzs);
    const nowMs = Date.parse('2026-12-20T00:00:00Z') + Math.floor(rnd() * 5 * 86_400_000) - 2 * 86_400_000;
    const todayD = dateIn(nowMs, deviceTz);
    const kind = n % 4;
    let trip;
    if (kind === 0) trip = { id: 1, name: 'T', startDate: dayAdd(todayD, 2 + Math.floor(rnd() * 20)), endDate: dayAdd(todayD, 90 + Math.floor(rnd() * 90)) }; // 今日が期間の前で、期間が60日を超える
    else if (kind === 1) trip = { id: 1, name: 'T', startDate: dayAdd(todayD, -20 + Math.floor(rnd() * 20)), endDate: dayAdd(todayD, 70 + Math.floor(rnd() * 60)) }; // 今日が期間の中で、先が60日を超える
    else if (kind === 2) trip = { id: 1, name: 'T', startDate: dayAdd(todayD, Math.floor(rnd() * 30) - 10), endDate: dayAdd(todayD, 30 + Math.floor(rnd() * 20)) }; // 短い旅行
    else trip = { id: 1, name: 'T' };                                                                                                                              // 期間なし
    const evs = [];
    for (let i = 0, len = 1 + Math.floor(rnd() * 6); i < len; i++) {
      const date = dayAdd(todayD, rnd() < 0.7 ? Math.floor(rnd() * 5) - 3 : Math.floor(rnd() * 200) - 40); // 7割は今日の前後（時刻帯で日付がずれる所）
      evs.push(mkEvent(i + 1, { startsLocal: `${date}T${String(Math.floor(rnd() * 24)).padStart(2, '0')}:${rnd() < 0.5 ? '00' : '30'}`, tz: pick(tzs) }));
    }
    const state = stateOf({ events: evs });
    const a = watch({ state, trip, tz: deviceTz, now: new Date(nowMs) }).snapshot;
    const w = widget({ state, trip, tz: deviceTz, now: new Date(nowMs) }).snapshot;
    const days = a.days.map((d) => d.dateLocal);
    const dset = new Set(days);
    const ids = new Set(a.events.map((e) => e.id));
    const label = `${n} ${deviceTz} ${new Date(nowMs).toISOString()} ${JSON.stringify(trip)} ${JSON.stringify(evs.map((e) => [e.startsLocal, e.tz]))}`;
    assert.ok(isAscUnique(days) && days.length <= APPLE_COMPANION.watchMaxDays, `昇順・重複なし・60日まで ${label}`);
    // AW-01f 小〜中-1：期間の日でも予定の日付でもない日（＝足した日）は、今日か明日で、その日に並ぶ予定が在る（空の日にならない）
    const periodSet = trip.startDate ? new Set(range(trip.startDate, trip.endDate)) : new Set();
    const dateLocalSet = new Set(evs.map((e) => e.startsLocal.slice(0, 10)));
    for (const d of days) {
      if (periodSet.has(d) || dateLocalSet.has(d)) continue;
      added++;
      assert.ok(d === todayD || d === dayAdd(todayD, 1), `足した日 ${d} は今日か明日 ${label}`);
      assert.ok(a.events.some((e) => placeDay(e, dset, deviceTz) === d), `足した日 ${d} に並ぶ予定が無い（空の日） ${label}`);
    }
    // ウィジェットの予定のうち、端末の日付が今日〜窓の最後の日の物は Watch に在る（窓より先の「次の予定」は Watch に無い：設計どおり）
    const lastDay = days[days.length - 1] ?? '';
    for (const e of w.events) {
      const deviceDate = dateIn(Date.parse(e.startsAt), deviceTz);
      if (deviceDate >= todayD && deviceDate <= lastDay) { assert.ok(ids.has(e.id), `ウィジェットの予定 ${e.id}（${e.dateLocal} ${e.startsAt}）が Watch に無い ${label}`); inWin++; }
    }
    for (const e of a.events) {
      const day = placeDay(e, dset, deviceTz);
      assert.ok(day !== null, `${e.id}：dateLocal ${e.dateLocal} も端末の日付も days に無い ${label}`);
      events++;
      if (!dset.has(e.dateLocal)) viaDevice++;
    }
    // 直す前に漏れていた形：予定の日付は今日より前・開始は今日の始まり以降
    for (const e of w.events) if (e.dateLocal < todayD) needAdd++;
    if (days.length === APPLE_COMPANION.watchMaxDays) full++;
    scenarios++;
  }
  t.diagnostic(`乱択 ${scenarios} 件・予定 ${events} 件（dateLocal が days に無く端末の日付で並べる物 ${viaDevice} 件・予定の日付が今日より前でウィジェットに在る物 ${needAdd} 件・窓が60日いっぱいの物 ${full} 件・窓の中のウィジェットの予定 ${inWin} 件・足した日 ${added} 日）`);
  assert.ok(events > 1000 && viaDevice > 5 && needAdd > 20 && full > 100 && inWin > 500 && added >= 3, `${events} / ${viaDevice} / ${needAdd} / ${full} / ${inWin} / ${added}`);
});

test('AW-01e 穴 W12・W13：今日以降だけで200件を超える時、今日の始まりちょうどの予定と今の時刻より前の今日の予定が残り、一番遠い予定が落ちる（「今日以降」と「今日より前」の判定を両方同じ向きに変える・今の時刻で決める変異）', () => {
  // 端末 Tokyo・今 12-20 21:00（Tokyo の今日の始まり＝ UTC 12-19 15:00）
  const trip = { id: 1, name: 'T', startDate: '2026-12-15', endDate: '2027-01-31' };
  const MAXE = APPLE_COMPANION.watchMaxEvents;
  const A = mkEvent(1, { startsLocal: '2026-12-20T05:00', tz: 'Pacific/Kiritimati' }); // 今日の始まりちょうど
  const M = mkEvent(2, { startsLocal: '2026-12-20T10:00', tz: 'Asia/Tokyo' });         // 今日・今より前
  const P = mkEvent(3, { startsLocal: '2026-12-19T23:59', tz: 'Asia/Tokyo' });         // 昨日（今日の始まりの1分前）
  const two = (n) => String(n).padStart(2, '0');
  const future = Array.from({ length: MAXE - 1 }, (_, i) => mkEvent(100 + i, { startsLocal: `2026-12-21T${two(Math.floor(i / 60))}:${two(i % 60)}`, tz: 'Asia/Tokyo' }));
  const r = watch({ state: stateOf({ events: [...future, P, M, A] }), trip, tz: 'Asia/Tokyo', now: NOW_D, limits: { watchMaxBytes: BIG } });
  const ids = r.snapshot.events.map((e) => e.id);
  assert.equal(future.length + 2, MAXE + 1, '今日以降は 201 件（A・M・先の予定 199 件）');
  assert.equal(r.snapshot.totals.events, MAXE + 2, '窓の中は 202 件（昨日の P も入る）');
  assert.equal(ids.length, MAXE);
  assert.deepEqual(ids.slice(0, 3), ['e1', 'e2', 'e100'], '開始の順：今日の始まりちょうどの A → M → 先の予定');
  assert.ok(ids.includes('e1'), '今日の始まりちょうどの予定は「今日以降」');
  assert.ok(ids.includes('e2'), '今の時刻より前の今日の予定も「今日以降」（今の時刻では決めない）');
  assert.ok(!ids.includes('e3'), '昨日の予定は、今日以降で枠が埋まるので入らない');
  assert.ok(!ids.includes(future[MAXE - 2].id), '一番遠い予定（201 件目）が落ちる');
  assert.ok(ids.includes(future[MAXE - 3].id) && ids.length === new Set(ids).size);
  // 今日以降が200件ちょうどなら、昨日の予定は入らない・199件なら昨日の予定が1件入る（枠の数え方）
  const exact = watch({ state: stateOf({ events: [...future.slice(1), P, M, A] }), trip, tz: 'Asia/Tokyo', now: NOW_D, limits: { watchMaxBytes: BIG } }).snapshot.events.map((e) => e.id);
  assert.equal(exact.length, MAXE);
  assert.ok(exact.includes('e1') && exact.includes('e2') && !exact.includes('e3'), '今日以降が 200 件ちょうど');
  const less = watch({ state: stateOf({ events: [...future.slice(2), P, M, A] }), trip, tz: 'Asia/Tokyo', now: NOW_D, limits: { watchMaxBytes: BIG } }).snapshot.events.map((e) => e.id);
  assert.equal(less.length, MAXE);
  assert.ok(less.includes('e3') && less.includes('e1') && less.includes('e2'), '今日以降が 199 件なら、昨日の予定が1件入る');
});

test('AW-01e 穴 N-K08：未チェックの件数の文は、件数の上限（Watch の各リスト300・ウィジェットの10）や 250 を超えた全件数を渡す（持ち物 340・買い物 320 の全部が未チェック）', () => {
  const state = stateOf({ listItems: [
    ...Array.from({ length: 340 }, (_, i) => mkItem(i, 'packing')),
    ...Array.from({ length: 320 }, (_, i) => mkItem(1000 + i, 'shopping')),
  ] });
  for (const [kind, fn] of [['widget', P.buildAppleWidgetSnapshot], ['watch', P.buildWatchContext]]) {
    const seen = {};
    const labels = (key, params) => { seen[key] = params; return key; };
    const r = fn(input({ state, labels, limits: { watchMaxBytes: BIG, widgetMaxBytes: BIG } }));
    assert.equal(r.write, true, kind);
    assert.deepEqual(seen['list.packing.unchecked'], { count: 340 }, `${kind}：持ち物の全件数（250・300・10 で頭打ちにしない）`);
    assert.deepEqual(seen['list.shopping.unchecked'], { count: 320 }, `${kind}：買い物の全件数`);
  }
  const w = watch({ state, limits: { watchMaxBytes: BIG } }).snapshot;
  assert.deepEqual([w.packing.length, w.shopping.length], [APPLE_COMPANION.watchMaxListItems, APPLE_COMPANION.watchMaxListItems], '配列は上限で切れる');
  assert.deepEqual([w.totals.packing, w.totals.shopping], [{ total: 340, unchecked: 340 }, { total: 320, unchecked: 320 }], '件数 totals は上限の前の数');
});

test('AW-01e 新-4：clipChars の全列挙（7種類の字・長さ6まで）。先頭の一部・上限以下・孤立サロゲートなし・切った時は末尾が ZWJ でない・国旗の対を割らない・空になるのは先頭の上限ぶんが ZWJ と国旗の字だけの時', (t) => {
  // 検品の再現：国旗の片方を落とした後に、手前の ZWJ が末尾に残っていた
  assert.equal(P.clipChars('a‍🇯🇵', 3), 'a');
  assert.equal(P.clipChars('a🇯‍🇵', 3), 'a', '国旗の片方 → ZWJ → 国旗の片方：落とせる物が無くなるまで繰り返す');
  const ALPHA = ['a', '‍', '🇯', '🇵', '️', '́', '🏽'];
  const ZWJ = '‍';
  const isRI = (c) => c !== undefined && c >= '\u{1f1e6}' && c <= '\u{1f1ff}';
  const MAXLEN = 6;
  // 独立の参照：境目が安全な最大の位置まで戻る（連なりの続き・ZWJ の直後・国旗の対の途中は安全でない）。1つも無ければコードポイントで切り、落とせる物（末尾の ZWJ・対の片方の国旗）が無くなるまで落とす
  const EXT = /[‍️⃣̀-゙゚ͯ🏻-🏿]/u;
  const refClip = (s, max) => {
    const cps = [...s];
    if (cps.length <= max) return s;
    const safe = (k) => {
      if (EXT.test(cps[k]) || cps[k - 1] === ZWJ) return false;
      if (isRI(cps[k - 1]) && isRI(cps[k])) { let run = 0; for (let i = k - 1; i >= 0 && isRI(cps[i]); i--) run++; if (run % 2 === 1) return false; }
      return true;
    };
    let want = max;
    while (want > 0 && !safe(want)) want--;
    if (want > 0) return cps.slice(0, want).join('');
    const head = cps.slice(0, max);
    for (;;) {
      while (head.length > 0 && head[head.length - 1] === ZWJ) head.pop();
      let run = 0;
      for (let i = head.length - 1; i >= 0 && isRI(head[i]); i--) run++;
      if (run % 2 === 1) head.pop(); else break;
    }
    return head.join('');
  };
  let calls = 0; let clipped = 0; let empties = 0;
  const strings = [''];
  let level = [''];
  for (let len = 1; len <= MAXLEN; len++) {
    const next = [];
    for (const s of level) for (const c of ALPHA) next.push(s + c);
    strings.push(...next);
    level = next;
  }
  for (const s of strings) {
    const cps = [...s];
    for (let max = 0; max <= cps.length + 1; max++) {
      const out = P.clipChars(s, max);
      calls++;
      const label = () => `${JSON.stringify(s)} ${max} → ${JSON.stringify(out)}`;
      const ok = (cond, what) => { if (!cond) assert.fail(`${what} ${label()}`); };
      ok(s.startsWith(out), '先頭の一部');
      const outCps = [...out];
      ok(outCps.length <= max, '上限以下');
      ok(out.isWellFormed(), '孤立サロゲートなし');
      if (cps.length <= max) { ok(out === s, '収まる時は入力のまま'); continue; }
      clipped++;
      ok(out === refClip(s, max), '独立の参照と一致');
      ok(!out.endsWith(ZWJ), '切った時は末尾が ZWJ でない');
      const k = outCps.length;
      if (isRI(cps[k - 1]) && isRI(cps[k])) {
        let run = 0;
        for (let i = k - 1; i >= 0 && isRI(cps[i]); i--) run++;
        ok(run % 2 === 0, '国旗の対を割らない');
      }
      if (out === '') {
        empties++;
        if (max >= 1) ok(cps.slice(0, max).every((c) => c === ZWJ || isRI(c)), '空になるのは、先頭の上限ぶんが ZWJ と国旗の字だけの時');
      }
    }
  }
  t.diagnostic(`全列挙：文字 ${ALPHA.length} 種・長さ ${MAXLEN} まで・文字列 ${strings.length} 本・呼び出し ${calls} 回（切った物 ${clipped} 回・空 ${empties} 回）`);
  assert.ok(calls > 800_000 && clipped > 500_000 && empties > 100, `${calls} / ${clipped} / ${empties}`);
});

// ─── 件数の上限で落ちた予定の印・半端なサロゲート（AW-10 の検品の直し） ────────────────────────────

const wTrip = (state, o = {}) => P.buildAppleWidgetSnapshot(input({ trip: { id: 1, name: 't' }, state, ...o })).snapshot;
const cutEv = (i, startsLocal, o = {}) => mkEvent(i, { startsLocal, ...o });
const cutTen = (startsLocal) => Array.from({ length: 10 }, (_, i) => cutEv(i, startsLocal));

test('eventsCut：作った日より前の予定・ほかの旅行・削除した予定は数えない。期限の日の境目は today.tz の 0:00', () => {
  const ten = cutTen('2026-12-20T20:00');
  const extra = (e) => wTrip(stateOf({ events: [...ten, e] })).trimmed;
  assert.equal(extra(cutEv(10, '2026-12-19T23:00')).events, false);
  assert.equal(extra(cutEv(10, '2026-12-21T10:00', { tripId: 2 })).events, false);
  assert.equal(extra(cutEv(10, '2026-12-21T10:00', { deletedAt: 'x' })).events, false);
  const until = wTrip(stateOf({ events: ten })).validUntil;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(until));
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  // パリの次の日 0:30 は UTC ではまだ期限の日。today.tz で見るので「後」
  assert.equal(extra(cutEv(10, `${next}T00:30`)).events, false);
  assert.equal(extra(cutEv(10, `${day}T23:30`)).events, true);
});

test('upcoming：作った時刻より後に始まる予定が載っていない時だけ true（期限より後も数える。過去だけなら false）', () => {
  const run = (events) => wTrip(stateOf({ events })).trimmed.upcoming;
  assert.equal(run(cutTen('2026-12-20T20:00')), false);
  assert.equal(run([...cutTen('2026-12-20T20:00'), cutEv(10, '2027-01-10T10:00')]), true);
  assert.equal(run([...cutTen('2026-12-20T00:10'), cutEv(10, '2026-12-20T00:20')]), false);
  // Watch：件数の上限で過去だけが落ちる・日付の窓の外に先の予定が在る
  const many = Array.from({ length: 201 }, (_, i) => cutEv(i, '2026-12-19T10:00'));
  const past = P.buildWatchContext(input({ trip: { id: 1, name: 't', startDate: '2026-12-18', endDate: '2026-12-25' }, state: stateOf({ events: many }) })).snapshot;
  assert.deepEqual([past.trimmed.events, past.trimmed.upcoming], [true, false]);
  const long = P.buildWatchContext(input({ trip: { id: 1, name: 't', startDate: '2026-12-18', endDate: '2027-06-30' }, state: stateOf({ events: [cutEv(1, '2027-06-01T10:00')] }) })).snapshot;
  // H-X82 ⑧：窓の中に先の予定が無ければ、いちばん近い 1 件の日を窓の最後の日と替えて渡す
  assert.deepEqual([long.events.length, long.days.at(-1).dateLocal], [1, '2027-06-01']);
  assert.deepEqual([long.trimmed.events, long.trimmed.upcoming], [false, false]);
});

test('境目の日付は today.tz で求める（UTC の日付ではない）：パリの 0:30 に作ると、期限の日は UTC より 1 日後', () => {
  const now = new Date('2026-12-20T23:30:00.000Z');
  const events = [...cutTen('2026-12-21T20:00'), cutEv(10, '2026-12-28T10:00')];
  const s = wTrip(stateOf({ events }), { now });
  assert.equal(s.validUntil, '2026-12-27T23:30:00.000Z');
  assert.equal(s.trimmed.events, true);
});

test('大きさの上限でリマインダーが全部削られた Watch の context：件数は残り、一覧は空（予定 200 件・題 30 字・メモ 150 字・リマインダー 5 件）', () => {
  const events = Array.from({ length: 200 }, (_, i) => cutEv(i, '2026-12-20T20:00', { title: '題'.repeat(30), memo: 'メ'.repeat(150) }));
  const reminders = Array.from({ length: 5 }, (_, i) => mkRem(i));
  const c = P.buildWatchContext(input({ trip: { id: 1, name: 't' }, state: stateOf({ events, reminders }) })).snapshot;
  assert.equal(c.reminders.length, 0);
  assert.equal(c.totals.reminders, 5);
  assert.equal(c.trimmed.reminders, true);
});

test('laterReminderAt：鳴らない物（無効・完了）とほかの旅行の物は数えない', () => {
  const at = (i, o = {}) => mkRem(i, { trigger: { kind: 'absolute', atLocal: '2026-12-22T15:00', tz: 'Europe/Paris' }, ...o });
  const run = (r) => wTrip(stateOf({ reminders: [r] })).laterReminderAt;
  assert.equal(run(at(1)), '2026-12-22T14:00:00.000Z');
  assert.equal(run(at(1, { enabled: false })), null);
  assert.equal(run(at(1, { doneAt: '2026-12-20T05:00:00.000Z' })), null);
  assert.equal(run(at(1, { tripId: 2 })), null);
});

test('laterReminderAt：作った日より後で最初に鳴る物。今日の分・期限の日より後・終了した旅行・旅行なしは null', () => {
  const at = (i, atLocal) => mkRem(i, { trigger: { kind: 'absolute', atLocal, tz: 'Europe/Paris' } });
  const run = (reminders, o) => wTrip(stateOf({ reminders }), o).laterReminderAt;
  assert.equal(run([at(1, '2026-12-20T15:00')]), null);
  assert.equal(run([at(1, '2026-12-24T15:00'), at(2, '2026-12-22T15:00')]), '2026-12-22T14:00:00.000Z');
  assert.equal(run([at(1, '2027-01-20T15:00')]), null);
  assert.equal(run([at(1, '2026-12-22T15:00')], { endedTripIds: new Set([1]) }), null);
  assert.equal(run([at(1, '2026-12-22T15:00')], { trip: null }), null);
});

test('ウィジェット：件数の上限で、期限の日の終わりより前に始まる予定が落ちたら trimmed.events が true。落ちたのがそれより後だけなら false', () => {
  const at = (i, startsLocal) => mkEvent(i, { startsLocal });
  const ten = Array.from({ length: 10 }, (_, i) => at(i, '2026-12-20T20:00'));
  const run = (events) => P.buildAppleWidgetSnapshot(input({ trip: { id: 1, name: 't' }, state: stateOf({ events }) }));
  const until = Date.parse(run(ten).snapshot.validUntil);
  assert.equal(run(ten).snapshot.trimmed.events, false);
  assert.ok(!('trimmed.partial' in run(ten).snapshot.labels));
  const inside = run([...ten, at(10, '2026-12-22T09:00')]);
  assert.equal(inside.snapshot.events.length, 10);
  assert.equal(inside.snapshot.trimmed.events, true);
  assert.ok('trimmed.partial' in inside.snapshot.labels);
  assert.equal(inside.trimmed, false);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(until));
  assert.equal(run([...ten, at(10, `${day}T23:59`)]).snapshot.trimmed.events, true);
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  assert.equal(run([...ten, at(10, `${next}T00:00`)]).snapshot.trimmed.events, false);
});

test('clipChars：半端なサロゲートは、切る・切らないに依らず U+FFFD にする。対になった物はそのまま', () => {
  assert.equal(P.clipChars('a\ud800b', 10), 'a\ufffdb');
  assert.equal(P.clipChars('a\udc00', 10), 'a\ufffd');
  assert.equal(P.clipChars('\ude00\ud83d', 10), '\ufffd\ufffd');
  assert.equal(P.clipChars('a\ud800bcdef', 3), 'a\ufffdb');
  assert.equal(P.clipChars('\u{1F600}x', 10), '\u{1F600}x');
  const r = P.buildAppleWidgetSnapshot(input({ trip: { id: 1, name: 'n\ud800' }, state: stateOf({ events: [mkEvent(1, { title: 't\udfff' })] }) }));
  assert.doesNotMatch(JSON.stringify(r.snapshot), /\\ud[89a-f]/i);
});
