/**
 * Watch・ウィジェットの操作の反映（W-12。設計書 §5-5 の競合の規則・テスト①〜⑥・INV-18・INV-24）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const W = await import('./proplus-watch-ops-core.ts');
const N = await import('./proplus-notifications-core.ts');
const { clock, deepFreeze, Lists, Reminders, rng, seeded, V2 } = await import('./proplus-v2-fixtures.mjs');

const NOW = '2026-12-20T12:00:00.000Z';
const op = (kind, targetId, at, o = {}) => ({ opId: `op-${kind}-${at}`, kind, targetId, at, deviceId: 'watch-1', ...o });

/** 持ち物1件（作成 10:00・チェックの欄の時刻 10:30）とリマインダー1件（作成 10:00・完了の欄の時刻なし）を持つ状態 */
function fixture() {
  const c = clock('2026-12-20T10:00:00.000Z');
  const { s } = seeded(c);
  const item = Lists.addListItem(s, { listKind: 'packing', tripId: 1, title: '充電器' }, c);
  const rem = Reminders.addReminder(item.state, { tripId: 1, target: { type: 'event', eventId: 'ev1' }, title: '集合', trigger: { kind: 'relative', offsetMinutes: 30 } }, c);
  return { c, s: rem.state, itemId: item.value.id, remId: rem.value.id, item: item.value, rem: rem.value };
}

test('①iPhone で題名を直した（updatedAt が新しく checkChangedAt は古い）後に、その間の時刻の check_list_item は applied', () => {
  const { c, s, itemId, item } = fixture();
  // チェックの欄の時刻：10:30（iPhone で一度チェックした）
  const checked = { ...s, listItems: s.listItems.map((i) => ({ ...i, checked: true, checkedAt: '2026-12-20T10:30:00.000Z', checkChangedAt: '2026-12-20T10:30:00.000Z' })) };
  // その後 11:00 に題名だけを直す（欄の時刻は 10:30 のまま・updatedAt は新しい）
  const edited = Lists.updateListItem(checked, itemId, { title: '充電器（USB-C）' }, { ...c, now: () => '2026-12-20T11:00:00.000Z' });
  assert.equal(edited.value.updatedAt, '2026-12-20T11:00:00.000Z');
  assert.equal(edited.value.checkChangedAt, '2026-12-20T10:30:00.000Z');
  // Watch で 10:45（題名を直す前）に外した操作が、題名を直した後に届く
  const r = W.applyWatchOps(edited.state, [op('uncheck_list_item', itemId, '2026-12-20T10:45:00.000Z')], 'full', NOW);
  assert.deepEqual(r.results.map((x) => x.result), ['applied'], '行の updatedAt（11:00）より古いが、欄の時刻（10:30）より新しいので反映');
  const after = r.state.listItems[0];
  assert.equal(after.checked, false);
  assert.equal(after.checkedAt, null);
  assert.equal(after.checkChangedAt, '2026-12-20T10:45:00.000Z');
  assert.equal(after.updatedAt, NOW);
  assert.equal(after.title, '充電器（USB-C）', '題名は変わらない');
  void item;
});

test('②欄の時刻と同じ at は stale・古い at も stale・新しければ applied（4種類すべて）', () => {
  const { s, itemId, remId, rem } = fixture();
  const T = '2026-12-20T10:30:00.000Z';
  const base = {
    ...s,
    listItems: s.listItems.map((i) => ({ ...i, checkChangedAt: T })),
    reminders: s.reminders.map((r) => ({ ...r, doneChangedAt: T })),
  };
  const cases = [
    ['check_list_item', itemId], ['uncheck_list_item', itemId], ['complete_reminder', remId], ['uncomplete_reminder', remId],
  ];
  for (const [kind, id] of cases) {
    const same = W.applyWatchOps(base, [op(kind, id, T)], 'full', NOW);
    assert.equal(same.results[0].result, 'stale', `${kind} 同じ時刻`);
    assert.equal(same.state, base, `${kind}：stale は状態を変えない（同じ参照）`);
    assert.equal(W.applyWatchOps(base, [op(kind, id, '2026-12-20T10:29:59.999Z')], 'full', NOW).results[0].result, 'stale', `${kind} 古い`);
    assert.equal(W.applyWatchOps(base, [op(kind, id, '2026-12-20T10:30:00.001Z')], 'full', NOW).results[0].result, 'applied', `${kind} 新しい`);
  }
  // 桁の違う同じ時刻（文字列で比べると食い違う）も同じ時刻として stale
  assert.equal(W.applyWatchOps(base, [op('check_list_item', itemId, '2026-12-20T10:30:00Z')], 'full', NOW).results[0].result, 'stale');
  void rem;
});

test('③操作の列の並べ替えの全部で結果が同じ（(at, deviceId, opId) の順に並べてから当てる）', () => {
  const { s, itemId, remId } = fixture();
  const ops = [
    op('check_list_item', itemId, '2026-12-20T11:00:00.000Z', { opId: 'a', deviceId: 'watch-1' }),
    op('uncheck_list_item', itemId, '2026-12-20T11:00:00.000Z', { opId: 'b', deviceId: 'widget-9' }), // 同じ at：deviceId で順が決まる
    op('check_list_item', itemId, '2026-12-20T11:00:00.000Z', { opId: 'c', deviceId: 'watch-1' }),   // 同じ at・同じ device：opId
    op('complete_reminder', remId, '2026-12-20T11:05:00.000Z', { opId: 'd' }),
    op('uncomplete_reminder', remId, '2026-12-20T11:06:00.000Z', { opId: 'e' }),
    op('complete_reminder', remId, '2026-12-20T11:04:00.000Z', { opId: 'f' }),
    op('check_list_item', 'nope', '2026-12-20T11:00:00.000Z', { opId: 'g' }),
    op('check_list_item', itemId, 'not-a-time', { opId: 'h' }),
  ];
  const permutations = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])));
  const key = (r) => JSON.stringify({ s: r.state, res: Object.fromEntries(r.results.map((x) => [x.opId, x.result])) });
  const expected = key(W.applyWatchOps(s, ops, 'full', NOW));
  // 8! = 40320 通りのうち、決まった乱数で 400 通りと、全部の逆順
  const rand = rng(42);
  for (let i = 0; i < 400; i++) {
    const shuffled = [...ops].sort(() => rand() - 0.5);
    assert.equal(key(W.applyWatchOps(s, shuffled, 'full', NOW)), expected);
  }
  assert.equal(key(W.applyWatchOps(s, [...ops].reverse(), 'full', NOW)), expected);
  // 少ない列は全順列
  const small = ops.slice(0, 4);
  const exp4 = key(W.applyWatchOps(s, small, 'full', NOW));
  for (const p of permutations(small)) assert.equal(key(W.applyWatchOps(s, p, 'full', NOW)), exp4);
  // 結果の中身：同じ at の 3件は (deviceId, opId) の順 a(watch-1) → c(watch-1) → b(widget-9)。最後の uncheck が残る
  const r = W.applyWatchOps(s, small, 'full', NOW);
  assert.deepEqual(r.results.map((x) => `${x.opId}:${x.result}`), ['a:applied', 'c:stale', 'b:stale', 'd:applied']);
  assert.equal(r.state.listItems[0].checked, true, '同じ時刻の2件目以降は stale（先に並んだ操作が残る）');
});

test('④complete_reminder → uncomplete_reminder で doneAt が null に戻り、planNotifications に戻る', () => {
  const { s, remId } = fixture();
  const now = new Date('2026-12-20T12:00:00.000Z'); // 鳴る時刻は 2026-12-20T17:30Z
  const plan = (st) => N.planNotifications({ state: st, access: 'full', loadStatus: { status: 'ok' }, now, scheduled: {}, endedTripIds: new Set() }); // 終了した旅行の id（H-X25）は必須。ここは「終了した旅行が無い」
  assert.deepEqual(plan(s).desired.map((d) => d.reminderId), [remId]);
  // 反映した時刻 NOW は op.at の頭を押さえる（min(op.at, now)）ので、ここでは op.at より後の時刻で反映する
  const NOW = '2026-12-20T13:00:00.000Z';
  const done = W.applyWatchOps(s, [op('complete_reminder', remId, '2026-12-20T12:01:00.000Z')], 'full', NOW);
  assert.equal(done.results[0].result, 'applied');
  assert.equal(done.state.reminders[0].doneAt, '2026-12-20T12:01:00.000Z');
  assert.equal(done.state.reminders[0].doneChangedAt, '2026-12-20T12:01:00.000Z');
  assert.deepEqual(plan(done.state).desired, [], '完了すると予約の対象から外れる');
  const back = W.applyWatchOps(done.state, [op('uncomplete_reminder', remId, '2026-12-20T12:02:00.000Z')], 'full', NOW);
  assert.equal(back.results[0].result, 'applied');
  assert.equal(back.state.reminders[0].doneAt, null);
  assert.equal(back.state.reminders[0].doneChangedAt, '2026-12-20T12:02:00.000Z');
  assert.deepEqual(plan(back.state).desired.map((d) => d.reminderId), [remId], '戻すと予約の対象に戻る');
  // 同じ回に届いた完了→戻すも順に当たる
  const both = W.applyWatchOps(s, [op('uncomplete_reminder', remId, '2026-12-20T12:02:00.000Z'), op('complete_reminder', remId, '2026-12-20T12:01:00.000Z')], 'full', NOW);
  assert.deepEqual(both.results.map((x) => x.result), ['applied', 'applied']);
  assert.equal(both.state.reminders[0].doneAt, null);
});

test('⑤full 以外（read_only・upsell・hidden）で全部 rejected_locked・状態は同じ参照', () => {
  const { s, itemId, remId } = fixture();
  deepFreeze(s);
  const ops = [op('check_list_item', itemId, '2026-12-20T12:00:00.000Z', { opId: 'a' }), op('complete_reminder', remId, '2026-12-20T12:00:00.000Z', { opId: 'b' }), op('check_list_item', 'nope', '2026-12-20T12:00:00.000Z', { opId: 'c' })];
  for (const access of ['read_only', 'upsell', 'hidden']) {
    const r = W.applyWatchOps(s, ops, access, NOW);
    assert.equal(r.state, s, access);
    assert.deepEqual(r.results.map((x) => x.result), ['rejected_locked', 'rejected_locked', 'rejected_locked'], access);
  }
  assert.deepEqual(W.applyWatchOps(s, [], 'read_only', NOW).results, []);
});

test('⑥欄の時刻が無い行は createdAt で比べる（checkChangedAt・doneChangedAt の欠け・null の両方）', () => {
  const { s, itemId, remId } = fixture();
  // fixture の作成時刻：持ち物 10:00:01・リマインダー 10:00:02（時計が1秒ずつ進む。seeded では使わない）
  const created = (rows, id) => rows.find((r) => r.id === id).createdAt;
  const item = s.listItems[0];
  const rem = s.reminders[0];
  const strip = (st, mode) => ({
    ...st,
    listItems: st.listItems.map((i) => { const { checkChangedAt: _a, ...rest } = i; return mode === 'absent' ? rest : { ...i, checkChangedAt: null }; }),
    reminders: st.reminders.map((r) => { const { doneChangedAt: _b, ...rest } = r; return mode === 'absent' ? rest : { ...r, doneChangedAt: null }; }),
  });
  for (const mode of ['absent', 'null']) {
    const st = strip(s, mode);
    const ci = Date.parse(created(st.listItems, itemId));
    const cr = Date.parse(created(st.reminders, remId));
    const iso = (ms) => new Date(ms).toISOString();
    assert.equal(W.applyWatchOps(st, [op('check_list_item', itemId, iso(ci))], 'full', NOW).results[0].result, 'stale', `${mode}：createdAt と同じ`);
    assert.equal(W.applyWatchOps(st, [op('check_list_item', itemId, iso(ci - 1))], 'full', NOW).results[0].result, 'stale', `${mode}：createdAt より古い`);
    assert.equal(W.applyWatchOps(st, [op('check_list_item', itemId, iso(ci + 1))], 'full', NOW).results[0].result, 'applied', `${mode}：新しい`);
    assert.equal(W.applyWatchOps(st, [op('complete_reminder', remId, iso(cr))], 'full', NOW).results[0].result, 'stale');
    assert.equal(W.applyWatchOps(st, [op('complete_reminder', remId, iso(cr + 1))], 'full', NOW).results[0].result, 'applied');
  }
  void item; void rem;
});

test('missing：対象が無い・論理削除・種類が違う・操作の種類が不明。at が読めない時は stale', () => {
  const { s, itemId, remId } = fixture();
  const deleted = { ...s, listItems: s.listItems.map((i) => ({ ...i, deletedAt: 'x' })), reminders: s.reminders.map((r) => ({ ...r, deletedAt: 'x' })) };
  const T = '2026-12-20T12:00:00.000Z';
  const res = (st, o) => W.applyWatchOps(st, [o], 'full', NOW).results[0].result;
  assert.equal(res(s, op('check_list_item', 'nope', T)), 'missing');
  assert.equal(res(deleted, op('check_list_item', itemId, T)), 'missing');
  assert.equal(res(deleted, op('complete_reminder', remId, T)), 'missing');
  assert.equal(res(s, op('check_list_item', remId, T)), 'missing', 'リマインダーの id へのチェックは対象違い');
  assert.equal(res(s, op('complete_reminder', itemId, T)), 'missing');
  assert.equal(res(s, op('delete_everything', itemId, T)), 'missing');
  for (const bad of ['', 'x', null, undefined, 5]) assert.equal(res(s, op('check_list_item', itemId, bad)), 'stale', String(bad));
  const bak = W.applyWatchOps(s, [op('check_list_item', itemId, 'x'), op('delete_everything', itemId, T)], 'full', NOW);
  assert.equal(bak.state, s, '捨てた操作では状態は変わらない（同じ参照）');
});

test('操作が変えるのは対象の行の2つの欄だけ（題名・並び・他の行・他の配列は変わらない）', () => {
  const { s, itemId, remId } = fixture();
  deepFreeze(s);
  const r = W.applyWatchOps(s, [op('check_list_item', itemId, '2026-12-21T00:00:00.000Z'), op('complete_reminder', remId, '2026-12-21T00:00:00.000Z', { opId: 'z' })], 'full', NOW);
  const { checked: _c, checkedAt: _ca, checkChangedAt: _cc, updatedAt: _u, ...restItem } = r.state.listItems[0];
  const { checked: _c2, checkedAt: _ca2, checkChangedAt: _cc2, updatedAt: _u2, ...origItem } = s.listItems[0];
  assert.deepEqual(restItem, origItem);
  assert.equal(r.state.places, s.places);
  assert.equal(r.state.events, s.events);
  assert.equal(r.state.notes, s.notes);
  assert.equal(r.state.attachments, s.attachments);
  assert.equal(r.state.links, s.links);
  assert.equal(V2.parseProPlusStateV2(JSON.parse(JSON.stringify(r.state))).ok, true, '反映後の状態も読み直せる');
});

// ─── W-12 の検品 B-7：at の形・未来の at の扱い・全順列の決定性 ─────────────────────────────────────────

test('B-7：at は「Z か ±hh:mm 付きの ISO 8601」だけ受ける。時刻帯の無い文字列・日付だけ・暦に無い日付・数・null は stale（状態は同じ参照）', () => {
  const { s, itemId } = fixture();
  const bad = [
    '2026-12-20T11:00:00', '2026-12-20T11:00', '2026-12-20', '2026-12-20 11:00:00Z', '2026-12-20T11:00:00+0900', '2026-12-20T11:00:00+09',
    '2026-02-30T11:00:00Z', '2026-13-01T11:00:00Z', '2026-12-20T24:00:00Z', '2026-12-20T11:60:00Z', '2026-12-20T11:00:60Z', '2026-12-20T11:00:00+24:00',
    '0999-12-20T11:00:00Z', 'Dec 20 2026 11:00 GMT', '', 'not-a-time', ' 2026-12-20T11:00:00Z', '2026-12-20T11:00:00Z ',
    1766228400000, null, undefined, {}, NaN,
  ];
  for (const at of bad) {
    const r = W.applyWatchOps(s, [op('check_list_item', itemId, at, { opId: 'x' })], 'full', NOW);
    assert.equal(r.results[0].result, 'stale', `at=${String(at)}`);
    assert.equal(r.state, s, `at=${String(at)}：状態は同じ参照`);
  }
  const good = ['2026-12-20T11:00:00Z', '2026-12-20T11:00:00.000Z', '2026-12-20T11:00Z', '2026-12-20T11:00:00.5Z', '2026-12-20T20:00:00+09:00', '2026-12-20T06:00:00-05:00', '2026-12-20T20:00+09:00', '2028-02-29T00:00:00Z'];
  for (const at of good) assert.notEqual(W.parseOpAt(at), null, at);
  assert.equal(W.parseOpAt('2026-12-20T20:00:00+09:00'), Date.parse('2026-12-20T11:00:00.000Z'));
  assert.equal(W.parseOpAt('2026-12-20T06:00:00-05:00'), Date.parse('2026-12-20T11:00:00.000Z'));
  assert.equal(W.parseOpAt('2026-12-20T11:00:00.5Z'), Date.parse('2026-12-20T11:00:00.500Z'));
  assert.equal(W.parseOpAt('2027-02-29T00:00:00Z'), null, '2027 は閏年でない');
  // ±hh:mm の at は UTC に直して比べ、書く
  const r = W.applyWatchOps(s, [op('check_list_item', itemId, '2026-12-20T20:30:00+09:00', { opId: 'x' })], 'full', NOW);
  assert.equal(r.results[0].result, 'applied');
  assert.equal(r.state.listItems[0].checkChangedAt, '2026-12-20T11:30:00.000Z');
  assert.equal(r.state.listItems[0].checkedAt, '2026-12-20T11:30:00.000Z');
});

test('B-7：比べる時刻も欄に書く時刻も min(op.at, now)。未来の at は now に切る（その後の正しい時計の操作が負け続けない）', () => {
  const { s, itemId, remId } = fixture();
  const NOW1 = '2026-12-20T12:00:00.000Z';
  const NOW2 = '2026-12-20T12:05:00.000Z';
  // Watch の時計が1年進んでいる：反映はするが、欄の時刻は now
  const first = W.applyWatchOps(s, [op('check_list_item', itemId, '2027-12-20T12:00:00.000Z', { opId: 'future' }), op('complete_reminder', remId, '2099-01-01T00:00:00Z', { opId: 'future2' })], 'full', NOW1);
  assert.deepEqual(first.results.map((x) => x.result), ['applied', 'applied']);
  assert.equal(first.state.listItems[0].checkChangedAt, NOW1);
  assert.equal(first.state.listItems[0].checkedAt, NOW1);
  assert.equal(first.state.reminders[0].doneChangedAt, NOW1);
  assert.equal(first.state.listItems[0].updatedAt, NOW1);
  // その後の、時計の正しい端末の操作（12:03 の uncheck）は勝つ（直す前は、欄の時刻が 2027 年になり、以後の操作が全部 stale になった）
  const second = W.applyWatchOps(first.state, [op('uncheck_list_item', itemId, '2026-12-20T12:03:00.000Z', { opId: 'real' })], 'full', NOW2);
  assert.equal(second.results[0].result, 'applied');
  assert.equal(second.state.listItems[0].checked, false);
  assert.equal(second.state.listItems[0].checkChangedAt, '2026-12-20T12:03:00.000Z');
  // 欄の時刻が now より未来にならない
  assert.ok(Date.parse(first.state.listItems[0].checkChangedAt) <= Date.parse(NOW1));
  // now ちょうどの at は applied（同じ時刻は欄より新しければ）・now より後の at は now と同じ扱い
  const edge = W.applyWatchOps(s, [op('check_list_item', itemId, NOW1)], 'full', NOW1);
  assert.equal(edge.results[0].result, 'applied');
});

test('進んだ時計：同じ回に同じ欄を変えた操作は、now に切られて同時刻になっても元の at が後の方が勝ち、両方 applied（全順列）', () => {
  const { s, itemId, remId } = fixture();
  const NOW1 = '2026-12-20T12:00:00.000Z';
  const ops = [
    op('check_list_item', itemId, '2030-01-01T00:00:00Z', { opId: 'a' }), op('uncheck_list_item', itemId, '2031-01-01T00:00:00Z', { opId: 'b' }),
    op('complete_reminder', remId, '2030-01-01T00:00:00Z', { opId: 'c' }), op('uncomplete_reminder', remId, '2031-01-01T00:00:00Z', { opId: 'd' }),
  ];
  for (const list of [ops, [...ops].reverse()]) {
    const r = W.applyWatchOps(s, list, 'full', NOW1);
    assert.deepEqual(r.results.map((x) => x.result), ['applied', 'applied', 'applied', 'applied']);
    assert.equal(r.state.listItems[0].checked, false);
    assert.equal(r.state.listItems[0].checkChangedAt, NOW1);
    assert.equal(r.state.reminders[0].doneAt, null);
  }
  // 同じ元の at の 2 件は、2 件目が stale（同じ操作を 2 度反映しない）
  const same = W.applyWatchOps(s, [ops[0], ops[0]], 'full', NOW1);
  assert.deepEqual(same.results.map((x) => x.result), ['applied', 'stale']);
  // 切られない時刻は今までどおり
  const past = W.applyWatchOps(s, [op('check_list_item', itemId, '2026-12-20T11:00:00Z', { opId: 'p' }), op('uncheck_list_item', itemId, '2026-12-20T11:00:00Z', { opId: 'q' })], 'full', NOW1);
  assert.deepEqual(past.results.map((x) => x.result), ['applied', 'stale']);
});

test('進んだ時計：iPhone で変えた値（欄の時刻が now 以後）には、未来の at の操作が何件あっても勝たない', () => {
  const { s, itemId } = fixture();
  const NOW1 = '2026-12-20T12:00:00.000Z';
  const phone = { ...s, listItems: s.listItems.map((i) => (i.id === itemId ? { ...i, checked: false, checkChangedAt: NOW1 } : i)) };
  const r = W.applyWatchOps(phone, [op('check_list_item', itemId, '2030-01-01T00:00:00Z', { opId: 'a' }), op('check_list_item', itemId, '2031-01-01T00:00:00Z', { opId: 'b' })], 'full', NOW1);
  assert.deepEqual(r.results.map((x) => x.result), ['stale', 'stale']);
  assert.equal(r.state, phone);
});

test('B-7：同じ (at, deviceId, opId) で中身が違う操作は、種類 → 対象の id の順で決まり、全順列で結果が同じ', () => {
  const { s, itemId, remId } = fixture();
  const T = '2026-12-20T11:00:00.000Z';
  const same = { opId: 'same', deviceId: 'watch-1' };
  const ops = [
    op('uncheck_list_item', itemId, T, same), op('check_list_item', itemId, T, same), op('complete_reminder', remId, T, same),
    op('uncomplete_reminder', remId, T, same), op('check_list_item', 'zzz', T, same), op('check_list_item', 'aaa', T, same),
  ];
  const permutations = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])));
  const key = (r) => JSON.stringify({ s: r.state, res: r.results.map((x) => `${x.opId}:${x.result}`) });
  const expected = key(W.applyWatchOps(s, ops, 'full', NOW));
  let n = 0;
  for (const p of permutations(ops)) { n++; assert.equal(key(W.applyWatchOps(s, p, 'full', NOW)), expected); } // 6! = 720
  assert.equal(n, 720);
  // 並びは 種類（文字列順）→ 対象の id：check(aaa) check(itemId) check(zzz) complete uncheck uncomplete
  const sorted = W.sortWatchOps(ops).map((o) => `${o.kind}:${o.targetId}`);
  assert.equal(sorted[0], 'check_list_item:aaa');
  assert.deepEqual(sorted.slice(3), ['complete_reminder:' + remId, 'uncheck_list_item:' + itemId, 'uncomplete_reminder:' + remId]);
  // 同じ at の check と uncheck（同じ対象・同じ opId・同じ device）：種類の順で check が先 → uncheck は同じ時刻で stale、チェックが残る
  const r = W.applyWatchOps(s, [op('uncheck_list_item', itemId, T, same), op('check_list_item', itemId, T, same)], 'full', NOW);
  assert.deepEqual(r.results.map((x) => x.result), ['applied', 'stale']);
  assert.equal(r.state.listItems[0].checked, true);
  // 読めない at が混ざっても全順列で同じ
  const withBad = [op('check_list_item', itemId, 'bad', { opId: 'b1' }), op('check_list_item', itemId, T, { opId: 'b2' }), op('check_list_item', itemId, '2026-12-20T20:00:00+09:00', { opId: 'b3' })];
  const e2 = key(W.applyWatchOps(s, withBad, 'full', NOW));
  for (const p of permutations(withBad)) assert.equal(key(W.applyWatchOps(s, p, 'full', NOW)), e2);
});
