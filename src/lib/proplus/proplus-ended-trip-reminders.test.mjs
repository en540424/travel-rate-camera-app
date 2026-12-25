/**
 * H-X25 の 5-A：終了した（アーカイブ済み）旅行のリマインダーは鳴らさない。呼び手の結線（store・engine・画面・旅行の読み取り）の試験。
 * 計画の核の規則そのものは `proplus-notifications-core.test.mjs`、射影は `proplus-projection-core.test.mjs`・`apple-projection-core.test.mjs`、
 * 画面の「次に鳴る」は `reminders-screen-view.test.mjs`。ここは次を固定する：
 * - store の配線は `endedTripIds` を、呼び手が渡した物のままエンジンへ渡す（ここで空の集合を作らない・落とさない）
 * - engine は計画（通知）と射影の両方へ集合を渡す。終了した旅行のリマインダーは、予約もウィジェットの射影もされない・予約済みなら取り消す・行は残る
 * - **必須の引数のまま**：製品のソース（`.ts`・`.tsx`）に、省略可能（`?:`）・`?.`・`??` の既定・空の集合の直書きが無い（空の集合は、状態が空の削除の手順だけが名前つきの定数で渡す）
 * - 旅行の読み取り（`useTripReader`）は、終了の印（`archived_at` が null でない）を返す。画面は読み込み中・読めない間は集合を作らない
 * 型（渡し忘れ）は `tsc` が止める。ここは `tsc` の外（JS の呼び手・実行時）と、文字の形の決まり。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

import { stripComments } from './proplus-static-sources.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const A = await import('./proplus-store-actions-core.ts');
const O = await import('./reminders-ops-core.ts');
const S = await import('./reminders-screen-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DEFAULTS = { todayYmd: '2026-12-01', deviceTz: 'Asia/Tokyo' };

// ─── store の配線 ─────────────────────────────────────────────────────────────────────

test('store の配線：planNotifications・planProjection は、終了した旅行の集合を呼び手のままエンジンへ渡す（空の集合を作らない・落とさない）', () => {
  const calls = [];
  const fake = new Proxy({}, { get: (_t, name) => (...args) => { calls.push([name, args]); return { kind: 'keep' }; } });
  const actions = A.makeProPlusActions(fake);
  const sched = { r1: { osId: 'o1', fireAt: '2026-12-10T00:00:00.000Z' } };
  const ended = new Set([2, 5]);
  actions.planNotifications(sched, ended);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'planNotifications');
  assert.equal(calls[0][1][0], sched, '予約済みの控えはそのまま');
  assert.equal(calls[0][1][1], ended, '終了した旅行の集合は、呼び手の物そのまま（同じ参照）');
  const input = { trip: { id: 1, name: 't' }, tz: 'UTC', endedTripIds: ended };
  actions.planProjection(input);
  assert.equal(calls[1][0], 'planProjection');
  assert.equal(calls[1][1][0], input, '射影の入力（endedTripIds を含む）はそのまま');
  assert.equal(actions.planNotifications.length, 2, '引数は2つ（予約済みの控え・終了した旅行の集合）');
});

// ─── engine ──────────────────────────────────────────────────────────────────────────

async function engineWithTwoTrips() {
  const env = createFakeEnv();
  const L = C.makeNativeLayout('file:///doc/');
  let n = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `id-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  await engine.load();
  engine.setAccess('full');
  const t0 = env.ctl.nowMs;
  const ymd = (days) => new Date(t0 + days * 86_400_000).toISOString().slice(0, 10);
  // 旅行1：今日の夜（UTC 23:00）・旅行2：今日の夜（UTC 22:00）。どちらも今より後・今日
  const day = ymd(0);
  for (const [tripId, title, time] of [[1, 'A', '23:00'], [2, 'B', '22:00']]) {
    const r = await engine.apply(O.buildSaveReminderOp({ reminderId: null, tripId, draft: { ...S.newReminderDraft({ state: engine.getState().data, tripId, defaults: DEFAULTS }), title, targetId: '', trigger: 'absolute', date: day, time, tz: 'UTC' } }));
    assert.equal(r.ok, true, JSON.stringify(r));
  }
  return { engine, env };
}

test('engine：終了した旅行のリマインダーは、通知の予約にもウィジェットの射影にも出ない。予約済みなら取り消す・行は残る・再開（集合から外す）と戻る', async () => {
  const { engine } = await engineWithTwoTrips();
  const titles = (p) => p.desired.map((d) => d.title).sort();
  assert.deepEqual(titles(engine.planNotifications({}, new Set())), ['A', 'B']);
  assert.deepEqual(titles(engine.planNotifications({}, new Set([2]))), ['A'], '旅行2が終了');
  assert.deepEqual(titles(engine.planNotifications({}, new Set([1, 2]))), []);
  // 予約済み → 終了 → 取り消し → 再開 → 再び予約
  const first = engine.planNotifications({}, new Set());
  const sched = Object.fromEntries(first.desired.map((d, i) => [d.reminderId, { osId: `os${i}`, fireAt: d.fireAt, sig: d.sig }]));
  const bId = first.desired.find((d) => d.title === 'B').reminderId;
  const ended = engine.planNotifications(sched, new Set([2]));
  assert.deepEqual(ended.cancel, [{ reminderId: bId, osId: sched[bId].osId }]);
  assert.deepEqual(ended.schedule, []);
  const afterEnded = Object.fromEntries(Object.entries(sched).filter(([id]) => id !== bId));
  assert.deepEqual(engine.planNotifications(afterEnded, new Set()).schedule.map((d) => d.title), ['B'], '再開すると予約される');
  assert.equal(engine.getState().data.reminders.length, 2, '行（データ）は消さない');
  // ウィジェットの射影（旅行ごと）
  const shown = (trip, endedTripIds) => {
    const w = engine.planProjection({ trip, tz: 'UTC', endedTripIds });
    assert.equal(w.write, true);
    return w.snapshot.reminders.map((r) => r.title);
  };
  assert.deepEqual(shown({ id: 1, name: 'one' }, new Set()), ['A']);
  assert.deepEqual(shown({ id: 1, name: 'one' }, new Set([1])), []);
  assert.deepEqual(shown({ id: 2, name: 'two' }, new Set([1])), ['B'], '別の旅行が終了していても影響しない');
  assert.deepEqual(shown({ id: 2, name: 'two' }, new Set([2])), []);
});

test('engine：full でない時の全部取り消し・読み込みが ok でない時の keep は、終了した旅行の集合に依らない（INV-18・INV-23 は今まで通り）', async () => {
  const { engine } = await engineWithTwoTrips();
  const sched = { r1: { osId: 'o1', fireAt: '2026-12-10T00:00:00.000Z' } };
  for (const ended of [new Set(), new Set([1, 2])]) {
    engine.setAccess('read_only');
    assert.deepEqual(engine.planNotifications(sched, ended), { kind: 'cancel_all', cancel: [{ reminderId: 'r1', osId: 'o1' }] });
  }
});

// ─── 必須の引数のまま（文字の形） ─────────────────────────────────────────────────────

function productionSources(dir = 'src') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.posix.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...productionSources(p));
    else if (/\.(ts|tsx)$/.test(ent.name) && !/\.d\.ts$/.test(ent.name)) out.push(p);
  }
  return out;
}
const codeOf = (p) => stripComments(fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));

test('必須の引数のまま：製品のソースに、endedTripIds の省略可（?:）・?.・?? の既定・空の集合の直書きが無い（空の集合は、状態が空の削除の手順だけが名前つきの定数で渡す）', () => {
  const files = productionSources().filter((p) => /\bendedTripIds\b/.test(codeOf(p)));
  // 結線の全部がこの検査に入っている（ほかのファイルが endedTripIds を使い始めても落とさない：その時は下の禁止の検査が、そのファイルにも掛かる）
  for (const required of [
    'src/app/proplus/reminders.tsx',
    'src/lib/proplus/apple-projection-core.ts',
    'src/lib/proplus/proplus-engine-core.ts',
    'src/lib/proplus/proplus-notifications-core.ts',
    'src/lib/proplus/proplus-projection-core.ts',
    'src/lib/proplus/proplus-storage-core.ts',
    'src/lib/proplus/proplus-store-actions-core.ts',
    'src/lib/proplus/reminders-screen-core.ts',
    'src/stores/proplus-store.ts',
  ]) assert.ok(files.includes(required), `${required}: endedTripIds を使う結線が見つからない`);
  for (const p of files) {
    const code = codeOf(p);
    assert.equal(/\bendedTripIds\s*\?\s*:/.test(code), false, `${p}: 省略可（?:）にしない`);
    assert.equal(/\bendedTripIds\s*\?\./.test(code), false, `${p}: ?. で読まない（渡し忘れを黙って通さない）`);
    assert.equal(/\bendedTripIds\s*\?\?/.test(code), false, `${p}: ?? の既定を置かない`);
    assert.equal(/\bendedTripIds\s*=\s*new\s+Set/.test(code), false, `${p}: 既定値を置かない`);
    assert.equal(/\bendedTripIds\s*:\s*(new\s+Set|\[|undefined)/.test(code), false, `${p}: 空の集合・配列・undefined を直書きで渡さない`);
  }
  // 削除の手順（状態が空・旅行が無い）だけが、名前つきの定数で渡す
  const storage = codeOf('src/lib/proplus/proplus-storage-core.ts');
  assert.match(storage, /const NO_ENDED_TRIPS: ReadonlySet<number> = new Set<number>\(\);/);
  assert.equal((storage.match(/endedTripIds: NO_ENDED_TRIPS/g) ?? []).length, 2, '計画（hidden・空の状態）と射影（旅行なし・空の状態）の2か所');
});

test('必須の引数のまま：核・engine・store の型は ReadonlySet<number>（必須）。画面だけ、読めるまでの null を許す（読めない間は計画を作らない）', () => {
  const notif = codeOf('src/lib/proplus/proplus-notifications-core.ts');
  assert.match(notif, /desiredNotifications\(state: ProPlusStateV2, now: Date, endedTripIds: ReadonlySet<number>\): DesiredNotification\[\]/);
  assert.match(notif, /\n {2}endedTripIds: ReadonlySet<number>;\n\}\): NotificationPlan \{/);
  assert.match(codeOf('src/lib/proplus/proplus-projection-core.ts'), /\n {2}endedTripIds: ReadonlySet<number>;\n\};/);
  assert.match(codeOf('src/lib/proplus/apple-projection-core.ts'), /\n {2}endedTripIds: ReadonlySet<number>;\n {2}lang: AppLanguage;/);
  const store = codeOf('src/stores/proplus-store.ts');
  assert.match(store, /planNotifications: \(scheduled: ScheduledMap, endedTripIds: ReadonlySet<number>\) => NotificationPlan;/);
  assert.match(store, /endedTripIds: ReadonlySet<number> \}\) => WidgetSnapshotResult;/);
  const engine = codeOf('src/lib/proplus/proplus-engine-core.ts');
  assert.match(engine, /planNotifications\(scheduled: ScheduledMap, endedTripIds: ReadonlySet<number>\): NotificationPlan \{/);
  assert.match(engine, /scheduled, endedTripIds \}\);/);
  assert.match(engine, /endedTripIds: ReadonlySet<number> \}\): WidgetSnapshotResult \{/);
  const actions = codeOf('src/lib/proplus/proplus-store-actions-core.ts');
  assert.match(actions, /engine\.planNotifications\(scheduled, endedTripIds\)/);
  const screen = codeOf('src/lib/proplus/reminders-screen-core.ts');
  assert.match(screen, /endedTripIds: ReadonlySet<number>;\n\}\): NotificationPlan \{/, 'planForScreen は必須（null を許さない）');
  assert.match(screen, /endedTripIds: ReadonlySet<number> \| null;\n\}\): NextRings \{/);
  // null の間も、集合が要らない道（full でない・keep）は今まで通り：計画の種類は核の決め（notificationPlanKind）から取る（別に書き写さない）
  assert.match(screen, /if \(i\.endedTripIds === null\) \{\n\s+return \{ kind: 'hidden', ringsOff: notificationPlanKind\(i\.access, screenLoadStatus\(i\)\) === 'cancel_all' \};\n\s+\}/);
  assert.match(screen, /import \{ notificationPlanKind, planNotifications, upcomingNotifications, type NotificationPlan \} from '\.\/proplus-notifications-core';/);
  assert.match(notif, /const kind = notificationPlanKind\(access, loadStatus\);\n\s+if \(kind === 'cancel_all'\) return \{ kind: 'cancel_all', cancel: cancelAll\(scheduled\) \};\n\s+if \(kind === 'keep'\) return \{ kind: 'keep' \};/);
  assert.match(screen, /scheduled: \{\}, endedTripIds: i\.endedTripIds \}\)/);
  // 画面の計画の呼び手は、集合をそのまま渡す（planForScreen へ null を渡さない）
  assert.match(screen, /planForScreen\(\{ \.\.\.i, endedTripIds: i\.endedTripIds \}\)/);
  // 射影の核・Watch・計画の核は、受け取った集合を読む
  assert.match(codeOf('src/lib/proplus/proplus-projection-core.ts'), /\.filter\(\(r\) => !input\.endedTripIds\.has\(r\.tripId\)\)/);
  assert.match(codeOf('src/lib/proplus/apple-projection-core.ts'), /endedTripIds: input\.endedTripIds,/);
  assert.match(codeOf('src/lib/proplus/apple-projection-core.ts'), /if \(input\.endedTripIds\.has\(r\.tripId\)\) continue;/);
  assert.match(notif, /if \(endedTripIds\.has\(r\.tripId\)\) continue;/);
});

// ─── 旅行の読み取りと画面の結線 ───────────────────────────────────────────────────────

test('旅行の読み取り：終了の印（ended）の決めは純粋関数（trip-names-core.ts の tripNameRowOfDb・tripNameRowOfStored。振る舞いは trip-names-core.test.mjs）。2つの hook はそれを使うだけで、判断を書かない', () => {
  const native = codeOf('src/hooks/use-trip-reader.native.ts');
  assert.match(native, /import \{ tripNameRowOfDb, type TripNameRow \} from '@\/lib\/proplus\/trip-names-core';/);
  assert.match(native, /\(await getAllTrips\(db\)\)\.map\(tripNameRowOfDb\)/, '終了した旅行も含めて読む（既存の getAllTrips）。行の写し替えは純粋関数');
  const web = codeOf('src/hooks/use-trip-reader.ts');
  assert.match(web, /import \{ tripNameRowOfStored, type StoredTripRow, type TripNameRow \} from '@\/lib\/proplus\/trip-names-core';/);
  assert.match(web, /JSON\.parse\(raw\) as StoredTripRow\[\]/);
  assert.match(web, /return rows\.map\(tripNameRowOfStored\);/);
  for (const [p, src] of [['native', native], ['web', web]]) {
    assert.match(src, /export type \{ TripNameRow \};/, `${p}: 型は純粋関数の側のものをそのまま出す（既存の import 先を変えない）`);
    assert.equal(/\bended\b|archived_at|\bnull\b|undefined|!==|===/.test(src), false, `${p}: hook に終了の判断（ended・archived_at・null の比べ）を書かない（trip-names-core.ts の純粋関数だけ）`);
  }
  // 純粋関数の側：2つの写し替えは、共通の isEndedTrip を通す
  const core = codeOf('src/lib/proplus/trip-names-core.ts');
  assert.match(core, /export type TripNameRow = \{ id: number; name: string; ended: boolean \};/);
  assert.equal((core.match(/ended: isEndedTrip\(r\.archived_at\)/g) ?? []).length, 2, 'native・web の写し替えの2つとも、共通の isEndedTrip を通す');
  assert.match(core, /export function isEndedTrip\(archivedAt: unknown\): boolean \{\n\s+return archivedAt !== null && archivedAt !== undefined;\n\}/);
});

test('画面（reminders.tsx）：終了した旅行の集合は旅行の一覧の読み込み（useAllTripNames）から core の endedTripIdsOf で作る。一覧を出す時だけ読む・画面で作り直さない', () => {
  const src = codeOf('src/app/proplus/reminders.tsx');
  assert.match(src, /import \{ useAllTripNames \} from '@\/hooks\/use-all-trip-names';/);
  assert.match(src, /const endedTripIds = endedTripIdsOf\(useAllTripNames\(screen\.kind === 'ready'\)\);/);
  assert.equal(src.split('endedTripIds').length - 1, 4, 'import の endedTripIdsOf・宣言（endedTripIdsOf の呼び出しを含む）・buildNextRingsView への受け渡しだけ');
  assert.equal(/\.ended\b|new Set\(|\.filter\(/.test(src), false, '画面は集合を作らない・旅行の一覧を絞らない（core の仕事）');
  // hook は、旅行の表を読むだけ（既存の決まり）：終了の印を足しても、書かない・SQL を書かない
  const hookSrc = codeOf('src/hooks/use-trip-reader.native.ts');
  assert.equal(/\.runAsync|execAsync|INSERT|UPDATE |DELETE |\bSELECT\b/.test(hookSrc), false);
});

// ─── H-X25 5-B（B2a）：終了した旅行への追加の通し（経路 → 画面の状態 → 保存の操作 → engine → 予約の計画） ────────────────────────
// 画面（reminders-edit.tsx）が組む通りに、経路の引数 → 固定 → 見え方 → 状態の決め → 下書き → 操作 を純粋関数だけでつなぐ（描画はしない）。
// 守ること：追加は、開いている旅行（終了していても）へ保存される・使用中の旅行ではない・終了した旅行のものは予約の計画に入らない（鳴りません）・終了していない旅行のものは入る。
const OT = await import('./opened-trip-core.ts');

test('B2a-E1 通し：終了した旅行（経路 9）へリマインダーを追加 → 行は旅行 9 に付く（使用中の 5 ではない）・予約の計画には入らない。終了していない旅行（経路 11）・経路なし（使用中の 5）へ追加したものは入る', async () => {
  const { engine, env } = await engineWithTwoTrips(); // 旅行 1・2 の A・B が先にある（予約される側の比較に使う）
  const active = { id: 5, name: '使用中の旅' };
  const names = { status: 'ready', trips: [{ id: 5, name: '使用中の旅', ended: false }, { id: 9, name: 'ローマ', ended: true }, { id: 11, name: 'パリ', ended: false }] };
  const loadedOf = (id) => ({ status: 'ready', trip: names.trips.find((t) => t.id === id) ?? null });
  const day = new Date(env.ctl.nowMs).toISOString().slice(0, 10); // engine の偽の時計（env.ctl.nowMs）の今日。実際の日付に依らない（その日の 12:00 UTC は、偽の今〈0:00 UTC〉より後）

  /** 画面と同じ道で追加する。返り：状態の決め・保存の結果 */
  async function addVia(raw, title) {
    const route = OT.parseRouteTripId(raw);
    const pin = OT.settleOpenedPin(OT.initialOpenedPin(active.id, route), active.id, route);
    const view = OT.openedTripView({ route, activeTrip: active, loaded: route.kind === 'id' ? loadedOf(route.id) : { status: 'idle', trip: null } });
    const state = S.resolveReminderEdit({
      access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: pin.tripId, openedGate: view.gate,
      reminderId: null, reminders: engine.getState().data.reminders, deleting: false,
    });
    if (state.kind !== 'form') return { state, view };
    const draft = { ...S.newReminderDraft({ state: engine.getState().data, tripId: state.tripId, defaults: DEFAULTS }), title, targetId: '', trigger: 'absolute', date: day, time: '12:00', tz: 'UTC' };
    const result = await engine.apply(O.buildSaveReminderOp({ reminderId: null, tripId: state.tripId, draft }));
    return { state, view, result };
  }
  const rowOf = (title) => engine.getState().data.reminders.find((r) => r.title === title);
  const scheduled = (ended) => engine.planNotifications({}, ended).desired.map((d) => d.title);

  // 終了した旅行（経路 9）：保存先は 9。案内は「終了している」。画面の「鳴りません」の案内も出る
  const e = await addVia('9', 'ENDED');
  assert.equal(e.state.kind, 'form');
  assert.equal(e.state.tripId, 9, '保存先は経路の旅行（固定の値）');
  assert.equal(e.view.banner.kind, 'ended');
  assert.equal(e.result.ok, true, JSON.stringify(e.result));
  assert.equal(rowOf('ENDED').tripId, 9, '行は旅行 9 に付く（使用中の 5 ではない）');
  assert.equal(S.reminderTripEnded({ formTripId: e.state.tripId, names }), true, '「鳴りません」の案内が出る');

  // 終了していない別の旅行（経路 11）・経路なし（使用中の旅行 5）
  const o = await addVia('11', 'OPEN');
  assert.equal(o.state.tripId, 11);
  assert.equal(o.result.ok, true);
  assert.equal(S.reminderTripEnded({ formTripId: o.state.tripId, names }), false, '終了していない旅行には案内を出さない');
  const a = await addVia(undefined, 'ACTIVE');
  assert.equal(a.state.tripId, 5, '経路なしは使用中の旅行（今まで通り）');
  assert.equal(a.result.ok, true);
  assert.equal(rowOf('ACTIVE').tripId, 5);

  // 予約の計画：終了した旅行（9）の集合を渡すと ENDED だけが入らない（行は残る）。5-A と同じ判定（旅行の一覧 → endedTripIdsOf）
  const endedSet = S.endedTripIdsOf(names);
  assert.deepEqual([...endedSet], [9]);
  assert.deepEqual(scheduled(endedSet).filter((t) => ['ENDED', 'OPEN', 'ACTIVE'].includes(t)).sort(), ['ACTIVE', 'OPEN'], '終了した旅行のものは予約の計画に入らない');
  assert.ok(engine.getState().data.reminders.some((r) => r.title === 'ENDED'), '行は残る（消さない）');
  // 対照：集合に旅行 9 が無ければ（再開した・まだ読めていない扱いを呼び手が空の集合で渡した場合）入る＝追加の下書きは、実際に予約できる形だった
  assert.ok(scheduled(new Set()).includes('ENDED'), '終了していなければ予約される（この試験の追加が、そもそも予約できる形である証拠）');
  // 旅行の一覧が読めていない間は、集合が作れない（null）：画面は予約の計画を作らない（読めない間は鳴らす側へ倒さない）
  assert.equal(S.endedTripIdsOf({ status: 'loading', trips: names.trips }), null);
  assert.equal(S.reminderTripEnded({ formTripId: 9, names: { status: 'loading', trips: names.trips } }), false);
});

test('B2a-E2 通し：見つからない・形が違う・読み込み中の経路では、追加の状態が form にならない（何も保存されない）。見るだけ・書けない時も保存しない', async () => {
  const { engine } = await engineWithTwoTrips();
  const before = engine.getState().data.reminders.length;
  const active = { id: 5, name: '使用中の旅' };
  const attempt = (raw, loaded, access = 'full') => {
    const route = OT.parseRouteTripId(raw);
    const pin = OT.settleOpenedPin(OT.initialOpenedPin(active.id, route), active.id, route);
    const view = OT.openedTripView({ route, activeTrip: active, loaded });
    return S.resolveReminderEdit({
      access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: pin.tripId, openedGate: view.gate,
      reminderId: null, reminders: engine.getState().data.reminders, deleting: false,
    }).kind;
  };
  assert.equal(attempt('9', { status: 'ready', trip: null }), 'tripNotFound', '消えた旅行');
  assert.equal(attempt('9', { status: 'failed', trip: null }), 'tripNotFound', '読めない');
  assert.equal(attempt('9', { status: 'loading', trip: null }), 'loading');
  assert.equal(attempt('x', { status: 'idle', trip: null }), 'tripNotFound', '形が違う（使用中の旅行 5 へ落とさない）');
  assert.equal(attempt('9', { status: 'ready', trip: { id: 9, name: 'ローマ', ended: true } }, 'read_only'), 'denied', '見るだけは追加できない（終了した旅行でも）');
  assert.equal(engine.getState().data.reminders.length, before, '状態の決めが form を返さない道では、保存の操作が作られない');
});
