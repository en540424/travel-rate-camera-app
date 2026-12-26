/**
 * ウィジェットの射影（W-12。設計書 §5-5・INV-19・INV-23。pp12-16 §3-2〜§3-4 の範囲まで）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const J = await import('./proplus-projection-core.ts');
const { APPLE_COMPANION } = await import('../../config/apple-companion.ts');
const { Attachments, clock, Lists, Notes, Reminders, seeded } = await import('./proplus-v2-fixtures.mjs');

const NOW = new Date('2026-12-20T12:00:00.000Z'); // Paris では 13:00・2026-12-20
const TRIP = { id: 1, name: 'パリ 2026冬' };
const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }, { status: 'blocked', reason: 'newer_version' },
];
const SECRET = 'ZZ-SECRET-9f3a';

/** 秘密の文字列（SECRET）を、射影に入れてはいけない場所へ全部入れた状態。入れてよい題名は別の文字 */
function rich() {
  const c = clock('2026-12-01T00:00:00.000Z');
  let { s } = seeded(c);
  s = { ...s, places: [{ ...s.places[0], name: `Place ${SECRET}`, memo: SECRET, lat: 48.8566123, lng: 2.3522123, applePlaceId: SECRET }] };
  s = { ...s, events: [{ ...s.events[0], title: 'Dinner', memo: `memo ${SECRET}`, placeId: 'pl1' }] };
  s = Notes.addNote(s, { tripId: 1, title: `note ${SECRET}`, body: `body ${SECRET}` }, c).state;
  s = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'Charger', memo: `m ${SECRET}`, category: 'electronics', quantity: 777 }, c).state;
  s = Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: 'Milk', memo: `m ${SECRET}` }, c).state;
  s = Reminders.addReminder(s, { tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: 'Go', trigger: { kind: 'relative', offsetMinutes: 30 } }, c).state;
  s = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'trip' }, kind: 'url', title: `att ${SECRET}`, url: `https://example.com/${SECRET}`, relPath: null }, c).state;
  s = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'trip' }, kind: 'image', title: `img ${SECRET}`, relPath: `attachments/${SECRET}.jpg`, mime: 'image/jpeg', byteSize: 5555555 }, c).state;
  return s;
}
const NO_ENDED = new Set(); // 終了した旅行の id（H-X25）は必須の入力。既存の試験は「終了した旅行が無い」ので空の集合を明示する
const build = (o) => J.buildWidgetSnapshot({ state: rich(), access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: TRIP, tz: 'Europe/Paris', endedTripIds: NO_ENDED, ...o });

test('書く・書かないの規則：full 以外は読み込みに依らず locked を書く／full で ok だけ中身／full で empty は空の unlocked／full で blocked・読み込み中は書かない（4 × 6 の全組）', () => {
  for (const access of ACCESS) {
    for (const loadStatus of LOADS) {
      const r = build({ access, loadStatus });
      const label = `${access} × ${loadStatus.status}:${loadStatus.reason ?? ''}`;
      if (access !== 'full') {
        assert.equal(r.write, true, label);
        assert.equal(r.snapshot.locked, true, label);
        assert.equal(J.projectionWriteMode(access, loadStatus), 'locked');
      } else if (loadStatus.status === 'ok') {
        assert.equal(r.write, true, label);
        assert.equal(r.snapshot.locked, false, label);
        assert.equal(J.projectionWriteMode(access, loadStatus), 'content');
      } else if (loadStatus.status === 'empty') {
        assert.equal(r.write, true, label);
        assert.equal(r.snapshot.locked, false, label);
        assert.equal(J.projectionWriteMode(access, loadStatus), 'empty');
      } else {
        assert.deepEqual(r, { write: false, reason: 'load_not_ok' }, label);
        assert.equal(J.projectionWriteMode(access, loadStatus), 'skip');
      }
    }
  }
});

test('full × empty：中身の配列が空で locked: false の射影を書く。validUntil は ok の時と同じ決め方・渡された state は使わない（W-12 の検品の直し）', () => {
  const ok = build({}).snapshot;
  const r = build({ loadStatus: { status: 'empty' } });
  assert.equal(r.write, true);
  const sn = r.snapshot;
  assert.equal(sn.locked, false);
  assert.equal(sn.lockedReason, 'none');
  assert.equal(sn.access, 'full');
  assert.deepEqual([sn.events, sn.reminders, sn.packing.items, sn.shopping.items], [[], [], [], []], 'rich() の状態を渡しても中身は出ない');
  assert.deepEqual([sn.packing.total, sn.packing.unchecked, sn.shopping.total, sn.shopping.unchecked], [0, 0, 0, 0]);
  assert.equal(sn.validUntil, ok.validUntil);
  assert.equal(sn.validUntil, '2026-12-27T12:00:00.000Z');
  assert.equal(build({ loadStatus: { status: 'empty' }, entitlementExpiresAt: '2026-12-22T00:00:00.000Z' }).snapshot.validUntil, '2026-12-22T00:00:00.000Z');
  assert.deepEqual([sn.trip, sn.today, sn.quickLaunch, sn.version, sn.kind], [ok.trip, ok.today, true, 1, 'widget']);
  assert.deepEqual(Object.keys(sn).sort(), Object.keys(ok).sort(), '欄は ok の射影と同じ');
  const text = JSON.stringify(sn);
  for (const word of ['Dinner', 'Charger', 'Milk', 'Go', 'ev1', SECRET]) assert.ok(!text.includes(word), `empty の射影に ${word} が入っている`);
  // loading・blocked は今どおり書かない
  for (const loadStatus of LOADS.filter((l) => l.status === 'loading' || l.status === 'blocked')) assert.deepEqual(build({ loadStatus }), { write: false, reason: 'load_not_ok' });
});

test('INV-19：full 以外は項目の配列が空・trip と today が null・題名が1つも無い・validUntil は null・quickLaunch は true', () => {
  const reasons = { hidden: 'hidden', upsell: 'not_proplus', read_only: 'expired_view_only' };
  for (const access of ['hidden', 'upsell', 'read_only']) {
    for (const loadStatus of LOADS) {
      const { snapshot: sn } = build({ access, loadStatus });
      assert.equal(sn.locked, true);
      assert.equal(sn.lockedReason, reasons[access]);
      assert.equal(sn.access, access);
      assert.equal(sn.quickLaunch, true, 'クイック起動は全プラン');
      assert.equal(sn.validUntil, null);
      assert.equal(sn.trip, null);
      assert.equal(sn.today, null);
      assert.deepEqual([sn.events, sn.reminders, sn.packing.items, sn.shopping.items], [[], [], [], []]);
      assert.deepEqual([sn.packing.total, sn.packing.unchecked, sn.shopping.total, sn.shopping.unchecked], [0, 0, 0, 0]);
      const text = JSON.stringify(sn);
      for (const word of ['パリ', 'Dinner', 'Charger', 'Milk', 'Go', 'pl1', 'ev1', SECRET]) assert.ok(!text.includes(word), `locked の射影に ${word} が入っている`);
    }
  }
});

test('full・ok：中身が入り、validUntil は generatedAt + 7日（権利の期限の規則つき）', () => {
  const { snapshot: sn } = build({});
  assert.equal(sn.version, 1);
  assert.equal(sn.kind, 'widget');
  assert.equal(sn.locked, false);
  assert.equal(sn.lockedReason, 'none');
  assert.equal(sn.generatedAt, '2026-12-20T12:00:00.000Z');
  assert.equal(sn.validUntil, '2026-12-27T12:00:00.000Z');
  assert.equal(APPLE_COMPANION.projectionMaxAgeDays, 7);
  assert.deepEqual(sn.trip, { id: 1, name: 'パリ 2026冬' });
  assert.deepEqual(sn.today, { dateLocal: '2026-12-20', tz: 'Europe/Paris' });
  assert.deepEqual(sn.events.map((e) => e.title), ['Dinner']);
  assert.equal(sn.events[0].startsAt, '2026-12-20T18:00:00.000Z');
  assert.equal(sn.events[0].dateLocal, '2026-12-20');
  assert.deepEqual(sn.reminders.map((r) => [r.title, r.fireAt, r.done, r.eventId]), [['Go', '2026-12-20T17:30:00.000Z', false, 'ev1']]);
  assert.deepEqual(sn.packing.items.map((i) => i.title), ['Charger']);
  assert.deepEqual(sn.shopping.items.map((i) => i.title), ['Milk'], '日常の買い物も出る');
  // validUntil：権利の期限が今より後なら min(期限, +7日)。過去・無い・読めない時は +7日
  const vu = (e) => build({ entitlementExpiresAt: e }).snapshot.validUntil;
  assert.equal(vu('2026-12-22T00:00:00.000Z'), '2026-12-22T00:00:00.000Z');
  assert.equal(vu('2027-06-01T00:00:00.000Z'), '2026-12-27T12:00:00.000Z');
  for (const e of ['2026-12-01T00:00:00.000Z', '2026-12-20T12:00:00.000Z', null, undefined, 'x']) assert.equal(vu(e), '2026-12-27T12:00:00.000Z', String(e));
  // 権利が有効（full）なら期限が過去でも locked にしない
  assert.equal(build({ entitlementExpiresAt: '2026-12-01T00:00:00.000Z' }).snapshot.locked, false);
});

test('INV-19：入れないもの。秘密の文字列を場所のメモ・座標・予定のメモ・旅行メモ・添付・持ち物のメモへ入れても射影に出ない', () => {
  const { snapshot: sn } = build({});
  const text = JSON.stringify(sn);
  assert.ok(!text.includes(SECRET), '秘密の文字列が射影に入っている');
  for (const w of ['48.8566', '2.3522', 'lat', 'lng', 'body', 'memo', 'attachments', 'relPath', 'url', '777', 'quantity', '5555555', 'Place ', 'note ']) {
    assert.ok(!text.toLowerCase().includes(w.toLowerCase()), `射影に ${w} が入っている`);
  }
  // 欄の許可リスト：ここに無い欄が足されたら、このテストで気づく（足すなら INV-19 を確かめてから）
  assert.deepEqual(Object.keys(sn).sort(), ['access', 'events', 'generatedAt', 'kind', 'locked', 'lockedReason', 'packing', 'quickLaunch', 'reminders', 'shopping', 'today', 'trip', 'validUntil', 'version']);
  assert.deepEqual(Object.keys(sn.events[0]).sort(), ['allDay', 'dateLocal', 'endsAt', 'id', 'startsAt', 'title', 'tz']);
  assert.deepEqual(Object.keys(sn.reminders[0]).sort(), ['done', 'eventId', 'fireAt', 'id', 'title']);
  assert.deepEqual(Object.keys(sn.packing.items[0]).sort(), ['category', 'checked', 'id', 'listKind', 'phase', 'title', 'tripId']);
  assert.deepEqual(Object.keys(sn.packing).sort(), ['items', 'total', 'unchecked']);
});

test('件数の上限（予定・リマインダー・持ち物・買い物 各 10）・未チェックを先に・total と unchecked は全件', () => {
  const c = clock('2026-12-01T00:00:00.000Z');
  let { s } = seeded(c);
  assert.deepEqual([APPLE_COMPANION.widgetMaxEvents, APPLE_COMPANION.widgetMaxReminders, APPLE_COMPANION.widgetMaxListItems], [10, 10, 10]);
  s = { ...s, events: [] };
  const evs = [];
  for (let i = 0; i < 14; i++) evs.push({ ...seeded().s.events[0], id: `e${i}`, title: `E${i}`, startsLocal: `2026-12-${String(20 + (i % 5)).padStart(2, '0')}T${String(10 + (i % 7)).padStart(2, '0')}:00` });
  s = { ...s, events: evs };
  for (let i = 0; i < 14; i++) s = Reminders.addReminder(s, { tripId: 1, target: { type: 'none' }, title: `R${i}`, trigger: { kind: 'absolute', atLocal: `2026-12-20T${String(8 + (i % 14)).padStart(2, '0')}:00`, tz: 'Europe/Paris' } }, c).state;
  const ids = [];
  for (let i = 0; i < 15; i++) {
    const r = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: `P${i}` }, c);
    s = r.state;
    ids.push(r.value.id);
  }
  for (const id of ids.slice(0, 5)) s = Lists.setListItemChecked(s, id, true, c).state; // 先頭の5件をチェック済み
  for (let i = 0; i < 12; i++) s = Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: `S${i}` }, c).state;
  const { snapshot: sn } = build({ state: s });
  assert.equal(sn.events.length, 10);
  assert.deepEqual(sn.events.map((e) => e.startsAt), [...sn.events.map((e) => e.startsAt)].sort(), '開始の順');
  assert.equal(sn.reminders.length, 10);
  assert.equal(sn.packing.items.length, 10);
  assert.deepEqual([sn.packing.total, sn.packing.unchecked], [15, 10]);
  assert.ok(sn.packing.items.every((i) => !i.checked), '未チェックを先に');
  assert.equal(sn.shopping.items.length, 10);
  assert.deepEqual([sn.shopping.total, sn.shopping.unchecked], [12, 12]);
  // チェック済みは未チェックの後ろ（未チェックが10未満なら入る）
  const s2 = { ...s, listItems: s.listItems.map((i) => (i.listKind === 'packing' && !ids.slice(0, 5).includes(i.id) && i.title >= 'P6' ? { ...i, deletedAt: 'x' } : i)) };
  const { snapshot: sn2 } = build({ state: s2 });
  assert.ok(sn2.packing.items.some((i) => i.checked));
  assert.ok(sn2.packing.items.findIndex((i) => i.checked) >= sn2.packing.unchecked);
});

test('今日の判定：旅行先の時刻帯で日付が決まる（過去の予定・他の旅行・削除済み・完了・無効は出ない）', () => {
  const c = clock('2026-12-01T00:00:00.000Z');
  const base = seeded().s.events[0];
  let { s } = seeded(c);
  s = {
    ...s,
    events: [
      { ...base, id: 'past', title: 'Yesterday', startsLocal: '2026-12-19T19:00' },
      { ...base, id: 'today', title: 'Today', startsLocal: '2026-12-20T00:30' },
      { ...base, id: 'future', title: 'Later', startsLocal: '2026-12-25T10:00' },
      { ...base, id: 'otherTrip', title: 'Other', tripId: 2, startsLocal: '2026-12-21T10:00' },
      { ...base, id: 'del', title: 'Deleted', startsLocal: '2026-12-21T10:00', deletedAt: 'x' },
      { ...base, id: 'allday', title: 'AllDay', startsLocal: '2026-12-20', allDay: true },
    ],
  };
  const titles = (o) => build({ state: s, ...o }).snapshot.events.map((e) => e.title);
  assert.deepEqual(titles({}), ['AllDay', 'Today', 'Later']);
  // 2026-12-20T12:00Z は Tokyo では 21:00（同じ日）・Honolulu では 02:00（同じ日）・Kiritimati(+14) では翌日 02:00 になる
  assert.equal(build({ state: s, tz: 'Pacific/Kiritimati' }).snapshot.today.dateLocal, '2026-12-21');
  assert.equal(build({ state: s, tz: 'Pacific/Honolulu' }).snapshot.today.dateLocal, '2026-12-20');
  // 時刻帯が読めない・無い時は UTC
  assert.deepEqual(build({ state: s, tz: 'Mars/Base' }).snapshot.today, { dateLocal: '2026-12-20', tz: 'UTC' });
  assert.deepEqual(build({ state: s, tz: null }).snapshot.today, { dateLocal: '2026-12-20', tz: 'UTC' });
  // 旅行が無い時：予定・リマインダー・持ち物は空・日常の買い物だけ
  const noTrip = build({ state: rich(), trip: null }).snapshot;
  assert.equal(noTrip.trip, null);
  assert.deepEqual([noTrip.events, noTrip.reminders, noTrip.packing.items.length], [[], [], 0]);
  assert.deepEqual(noTrip.shopping.items.map((i) => i.title), ['Milk']);
  // リマインダー：今日の未完了・有効だけ
  const c2 = clock('2026-12-01T00:00:00.000Z');
  let r = seeded(c2).s;
  const add = (title, at, extra = {}) => { const x = Reminders.addReminder(r, { tripId: 1, target: { type: 'none' }, title, trigger: { kind: 'absolute', atLocal: at, tz: 'Europe/Paris' }, ...extra }, c2); r = x.state; return x.value.id; };
  add('today-1', '2026-12-20T09:00');
  add('yesterday', '2026-12-19T23:59');
  add('tomorrow', '2026-12-21T00:00');
  add('disabled', '2026-12-20T10:00', { enabled: false });
  const doneId = add('done', '2026-12-20T11:00');
  r = Reminders.setReminderDone(r, doneId, true, c2).state;
  const delId = add('deleted', '2026-12-20T12:00');
  r = Reminders.deleteReminder(r, delId, c2).state;
  assert.deepEqual(build({ state: r }).snapshot.reminders.map((x) => x.title), ['today-1']);
});

test('full で blocked・読み込み中の時は書かない関数の形：結果は「書かない」であって、空の unlocked の射影ではない', () => {
  for (const loadStatus of LOADS.filter((l) => l.status !== 'ok' && l.status !== 'empty')) {
    const r = build({ loadStatus });
    assert.equal(r.write, false);
    assert.equal('snapshot' in r, false);
  }
});

test('リマインダー：対象の予定・持ち物が消えた時・対象の項目がチェック済みの時は、絶対の時刻でも出さない（行は残り、戻ると出る）', () => {
  const c = clock('2026-12-01T00:00:00.000Z');
  let { s } = seeded(c);
  const item = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: 'Passport' }, c);
  s = item.state;
  const abs = { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' }; // 14:00Z・NOW(12:00Z) より後・今日
  const add = (target) => { const r = Reminders.addReminder(s, { tripId: 1, target, title: `R-${target.type}`, trigger: abs }, c); s = r.state; return r.value.id; };
  add({ type: 'none' });
  add({ type: 'event', eventId: 'ev1' });
  add({ type: 'listItem', listItemId: item.value.id });
  const titles = (st) => build({ state: st }).snapshot.reminders.map((r) => r.title).sort();
  assert.deepEqual(titles(s), ['R-event', 'R-listItem', 'R-none']);
  const evGone = { ...s, events: s.events.map((e) => ({ ...e, deletedAt: 'x' })) };
  assert.deepEqual(titles(evGone), ['R-listItem', 'R-none'], '予定が消えた：絶対の時刻でも出さない');
  const itemGone = Lists.deleteListItem(s, item.value.id, c).state;
  assert.deepEqual(titles(itemGone), ['R-event', 'R-none'], '持ち物が消えた');
  const checked = Lists.setListItemChecked(s, item.value.id, true, c).state;
  assert.deepEqual(titles(checked), ['R-event', 'R-none'], '対象の項目がチェック済み');
  assert.equal(checked.reminders.length, 3, '行は残る');
  assert.deepEqual(titles(Lists.setListItemChecked(checked, item.value.id, false, c).state), ['R-event', 'R-listItem', 'R-none'], 'チェックを外すと戻る');
  assert.deepEqual(titles({ ...evGone, events: s.events }), ['R-event', 'R-listItem', 'R-none'], '予定が生き返ると戻る');
});

// ─── H-X25：終了した（アーカイブ済み）旅行のリマインダーは「次のリマインダー」に出さない（endedTripIds。通知の予約 planNotifications と同じ除外） ───────

test('H-X25：終了した旅行のリマインダーはウィジェットに出ない。終了していない旅行のは今と同じ・行は残る・集合から外す（再開）と戻る', () => {
  const c = clock('2026-12-01T00:00:00.000Z');
  let { s } = seeded(c);
  const abs = { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' }; // 14:00Z・NOW(12:00Z) より後・今日
  for (const [tripId, title] of [[1, 'T1-a'], [1, 'T1-b'], [2, 'T2-a']]) s = Reminders.addReminder(s, { tripId, target: { type: 'none' }, title, trigger: abs }, c).state;
  const titles = (o) => build({ state: s, ...o }).snapshot.reminders.map((r) => r.title).sort();
  assert.deepEqual(titles({ trip: { id: 1, name: 'one' } }), ['T1-a', 'T1-b'], '終了した旅行が無い時（今まで）');
  assert.deepEqual(titles({ trip: { id: 2, name: 'two' } }), ['T2-a']);
  // 表示する旅行が終了している：その旅行の鳴らないリマインダーは出さない（旅行の他の中身は変えない）
  const endedOne = build({ state: s, trip: { id: 1, name: 'one' }, endedTripIds: new Set([1]) }).snapshot;
  assert.deepEqual(endedOne.reminders, []);
  assert.deepEqual({ ...endedOne, reminders: [] }, { ...build({ state: s, trip: { id: 1, name: 'one' } }).snapshot, reminders: [] }, 'リマインダー以外は同じ');
  assert.deepEqual(titles({ trip: { id: 2, name: 'two' }, endedTripIds: new Set([1]) }), ['T2-a'], '別の旅行が終了していても影響しない');
  assert.deepEqual(titles({ trip: { id: 2, name: 'two' }, endedTripIds: new Set([2]) }), []);
  assert.equal(s.reminders.length, 3, '行は消さない');
  // 再開（集合から外す）と、また出る
  assert.deepEqual(titles({ trip: { id: 1, name: 'one' }, endedTripIds: new Set() }), ['T1-a', 'T1-b']);
  // 関係の無い id だけの集合は、空の集合と同じ（射影全体が deepEqual）
  assert.deepEqual(build({ state: s, endedTripIds: new Set([99, 100]) }), build({ state: s }));
});

test('H-X25：ウィジェットと通知の予約は同じ除外（同じ状態・同じ集合で、出るリマインダーの集合が一致する）', async () => {
  const N = await import('./proplus-notifications-core.ts');
  const c = clock('2026-12-01T00:00:00.000Z');
  let { s } = seeded(c);
  const abs = { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' };
  for (const [tripId, title] of [[1, 'a'], [1, 'b'], [2, 'c'], [3, 'd']]) s = Reminders.addReminder(s, { tripId, target: { type: 'none' }, title, trigger: abs }, c).state;
  for (const ended of [new Set(), new Set([1]), new Set([2]), new Set([1, 2, 3])]) {
    const planned = new Set(N.planNotifications({ state: s, access: 'full', loadStatus: { status: 'ok' }, now: NOW, scheduled: {}, endedTripIds: ended }).desired.map((d) => d.title));
    for (const tripId of [1, 2, 3]) {
      const shown = build({ state: s, trip: { id: tripId, name: 't' }, endedTripIds: ended }).snapshot.reminders.map((r) => r.title);
      for (const title of shown) assert.ok(planned.has(title), `${[...ended]}/${tripId}: ウィジェットに出るものは予約もされる（${title}）`);
      const mine = s.reminders.filter((r) => r.tripId === tripId).map((r) => r.title);
      assert.deepEqual(shown.sort(), mine.filter((t) => planned.has(t)).sort(), `${[...ended]}/${tripId}: その旅行の予約されるものと同じ`);
    }
  }
});

test('ちょうど今始まる予定は「次」ではない：先頭の上限に入っていても、後の予定を足す', () => {
  const base = seeded().s.events[0];
  const at = (id, hhmm) => ({ ...base, id, title: id, startsLocal: '2026-12-20T' + hhmm, endsLocal: null, tz: 'UTC', allDay: false });
  const done = Array.from({ length: APPLE_COMPANION.widgetMaxEvents - 1 }, (_, i) => at('done' + i, '0' + i + ':00'));
  const s = { ...seeded().s, events: [...done, at('now', '12:00'), at('later', '15:00')] };
  const ids = build({ state: s, tz: 'UTC' }).snapshot.events.map((e) => e.id);
  assert.ok(ids.includes('later') && ids.includes('now'), ids.join());
});
