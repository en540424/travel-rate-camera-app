/**
 * W-10a 項目1：`fx-screen-core.ts`（画面の状態の純粋関数）。
 *
 * 1. 入力の直積の全組（プラン × 同意 × 環境 × 旅行の種類・古さ × 確かめたか × 取得中 × 確認待ち × 反映の失敗 × 取得の失敗の記録）で、
 *    例外 0・返したキーが定数の表にある・不変条件を守る。結果の読みは（結果の種類 × 画面が要求した契機 × プラン × 同意 × 環境）の全組
 * 2. 設計書 §4-10 の表の各行を、1つずつの試験で固定する（同意・同意の取り消し・注意の文・出所の行・出典の表示・失敗とオフライン・
 *    同意の読み方・通信の最中の同意の読み直し・設定の書き方・急変・手動→自動の確認・R3）
 * 3. 設定（N09）のプラン別・旅行の編集（自動の旅行の保存の列・canSave・L の変更・結果の文）・作成の流れ
 */
import { deepEqual, equal, notEqual, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';

import { DAY, HOUR, NOW, ST, iso, memoryKv, settingsJson, CUR, SNAP } from './fx-w09-kit.test.mjs';

const S = await import('./fx-screen-core.ts');
const ACT = await import('./fx-actions-core.ts');
const RC = await import('./trip-rate-core.ts');

const PLANS = ['free', 'pro', 'pro_plus'];
const CONSENTS = ['none', 'present', 'old_version'];
const DEVICES = ['native', 'web_production', 'web_dev'];
const KEY_SET = new Set(S.FX_KEY_LIST);
const FAILURE = new Set(S.FX_FAILURE_KEYS);

/* ───────────── 入力の生成 ───────────── */

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

/** 旅行の行：種類 × 古さ */
function trip(kind, id = 1) {
  const base = { id, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 };
  const auto = (ageMs) => ({
    ...base,
    manual_rate: 0,
    rate_mode: 'auto',
    auto_rate: 150,
    auto_rate_local: 'USD',
    auto_rate_home: 'JPY',
    auto_rate_date: ymd(NOW.getTime() - ageMs),
    auto_rate_provider: 'frankfurter',
    auto_rate_fetched_at: iso(NOW.getTime() - ageMs),
  });
  switch (kind) {
    case 'manual': return { ...base, rate_mode: 'manual' };
    case 'domestic': return { ...base, base_currency: 'JPY', rate_mode: 'manual', manual_rate: 1 };
    case 'auto-fresh': return auto(HOUR);
    case 'auto-stale': return auto(2 * DAY);
    case 'auto-needs': return auto(8 * DAY);
    case 'auto-unavailable': return auto(15 * DAY);
    case 'auto-none': return { ...base, manual_rate: 0, rate_mode: 'auto' };
    case 'auto-r3': return { ...auto(HOUR), manual_rate: 148 };
    case 'auto-ecb': return { ...auto(HOUR), auto_rate_provider: 'ecb' };
    default: throw new Error(kind);
  }
}
const TRIP_KINDS = ['manual', 'domestic', 'auto-fresh', 'auto-stale', 'auto-needs', 'auto-unavailable', 'auto-none', 'auto-r3', 'auto-ecb'];

const AUTO_VALUE = { rate: 5000, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: iso(NOW.getTime() - HOUR) };
const PENDINGS = [
  null,
  { kind: 'confirm', tripId: 1, value: AUTO_VALUE, previousRate: 100, reason: 'surge', guideRate: null },
  { kind: 'confirm', tripId: 1, value: AUTO_VALUE, previousRate: null, reason: 'implausible', guideRate: 150 },
];
const FAILURES = [null, { at: iso(NOW.getTime()), tripId: 1, reason: 'not_applied' }, { at: iso(NOW.getTime()), tripId: 2, reason: 'write_error' }, { at: iso(NOW.getTime()), tripId: null, reason: 'write_error' }];
const LAST_FAILURES = [null, { error: 'network', at: iso(NOW.getTime()) }];

/** オブジェクトの中の `fx.` で始まる文字列をすべて集める（辞書のキー） */
function collectKeys(value, out = []) {
  if (typeof value === 'string') {
    if (value.startsWith('fx.')) out.push(value);
  } else if (Array.isArray(value)) value.forEach((v) => collectKeys(v, out));
  else if (value !== null && typeof value === 'object') Object.values(value).forEach((v) => collectKeys(v, out));
  return out;
}
function assertKeysInTable(view, label) {
  for (const k of collectKeys(view)) ok(KEY_SET.has(k), `${label}: キー ${k} が定数の表に無い`);
}

const SNAPSHOT_INFO = { provider: 'frankfurter', fetchedAt: iso(NOW.getTime() - 3 * HOUR), receivedAt: iso(NOW.getTime() - 3 * HOUR) };
const storedState = (over = {}) => ({ lastAttemptAt: iso(NOW.getTime() - 3 * HOUR), lastSuccessAt: iso(NOW.getTime() - 3 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null, ...over });

/* ───────────── 1. 全組：状態 → 表示 ───────────── */

test('全組（状態）：プラン3 × 同意3 × 環境3 × 旅行9 × 確かめた2 × 取得中2 × 確認待ち3 × 反映の失敗4 × 取得の失敗の記録2 = 11,664 組。例外0・キーは表にある・不変条件', (t) => {
  let combos = 0;
  for (const plan of PLANS) for (const consent of CONSENTS) for (const device of DEVICES) {
    const access = S.fxAccess(plan, consent, device);
    for (const kind of TRIP_KINDS) for (const staleConfirmed of [false, true]) {
      const row = trip(kind);
      const { resolved } = S.describeTripProvenance(row, { now: NOW, staleConfirmed, lastFailure: null });
      for (const fetching of [false, true]) for (const pending of PENDINGS) for (const failure of FAILURES) for (const lastFailure of LAST_FAILURES) {
        const label = `${plan}/${consent}/${device}/${kind}/確かめ${staleConfirmed}/取得中${fetching}/${pending?.reason ?? '確認なし'}/失敗${failure?.tripId ?? 'なし'}/${lastFailure ? '前回失敗' : '前回成功'}`;
        const provenance = S.describeProvenance(resolved, { now: NOW, staleConfirmed, lastFailure });
        const consentPrompt = S.describeConsentPrompt(plan, consent, device);
        const refetch = S.describeRefetch({ plan, consent, device, fetching, snapshot: SNAPSHOT_INFO, state: storedState(), now: NOW });
        const settings = S.describeSettings({ plan, consent, device, periodicUpdate: true, state: storedState(), snapshot: SNAPSHOT_INFO, fetching, now: NOW });
        const banner = S.describeMixedBanner(resolved, { plan, consent, device });
        const confirm = pending === null ? null : S.describeConfirm(pending, { plan, consent, device, now: NOW, activeTripId: 1 });
        const failureView = S.describeTripUpdateFailure(failure, row);
        const switchAuto = S.describeSwitchToAuto(row, { plan, consent, device, manualRate: row.manual_rate, local: row.base_currency, home: row.target_currency });
        const views = { provenance, consentPrompt, refetch, settings, banner, confirm, failureView, switchAuto };
        assertKeysInTable(views, label);

        // 不変条件
        // ① 取得のボタンは、Pro 以上・同意あり・Web の本番でない・取得中でない・間隔を過ぎた時だけ押せる（無料版・同意なしには取得のボタンが無い）
        if (refetch.fetchEnabled) {
          ok(plan !== 'free' && consent === 'present' && device !== 'web_production' && !fetching, `${label}: 取得のボタンが押せる条件`);
          equal(refetch.kind, 'ready', label);
        }
        if (plan === 'free' || consent !== 'present') equal(refetch.fetchEnabled, false, `${label}: 無料版・同意なしは取得のボタンを押せない`);
        if (plan === 'free') equal(refetch.consentEnabled, false, `${label}: 無料版は同意の説明も出さない`);
        // ② Web の本番では為替の操作が一切無い
        if (device === 'web_production') {
          equal(refetch.shown, false, label);
          equal(refetch.fetchEnabled || refetch.consentEnabled, false, label);
          equal(consentPrompt.show, false, label);
          equal(settings.visible, false, label);
          equal(settings.autoFetch.shown || settings.periodic.shown || settings.lastFetch.shown, false, label);
          equal(confirm?.buttons.useNew.enabled ?? false, false, label);
          equal(banner.buttons?.backToAuto.enabled ?? false, false, label);
          equal(switchAuto.shown, false, label);
        }
        // ③ 14日を超える値・値なしを「使える」と見せない。確かめていない7日超も使える扱いにしない
        if (provenance.kind === 'auto') {
          if (provenance.staleness === 'unavailable') equal(provenance.usable, false, `${label}: 14日超は使えない`);
          if (provenance.staleness === 'needs_confirmation' && !staleConfirmed) equal(provenance.usable, false, `${label}: 確かめるまで使わない`);
          if (provenance.usable) ok(['fresh', 'stale', 'needs_confirmation'].includes(provenance.staleness), label);
          equal(provenance.usable, resolved.rate > 0, `${label}: 使えるか＝resolveTripRate の rate が 0 でない（画面と換算が食い違わない）`);
          equal(provenance.needsConfirmation && provenance.confirmedStale, false, label);
        } else {
          equal(provenance.usable, false, label);
        }
        // ④ 確認の最中に「新しい値を使っている」と見せない
        if (confirm !== null) {
          equal(confirm.newValueInUse, false, label);
          equal(confirm.writesVia, 'setTripAutoRate', label);
          ok(!collectKeys(confirm).includes(S.FX_KEYS.confirmDone) && !collectKeys(confirm).includes(S.FX_KEYS.resultUpdated), label);
          ok(confirm.buttons.manual.enabled && confirm.buttons.keep.enabled, `${label}: 手動で入れる道・今のまま`);
          equal(confirm.buttons.useNew.enabled, access.canFetch, `${label}: 新しい値を使うは取得できる時だけ`);
        }
        // ⑤ 手動で入れる道は、どの状態にもある
        equal(provenance.actions.enterManually, true, label);
        // ⑥ 反映の失敗の記録は、記録の tripId が今の使用中の自動の旅行の時だけ出す
        if (failureView !== null) {
          equal(failure.tripId, row.id, label);
          equal(RC.rateModeOf(row.rate_mode), 'auto', label);
        } else if (failure !== null && failure.tripId === row.id && RC.rateModeOf(row.rate_mode) === 'auto') {
          ok(false, `${label}: 出すべき記録が出ていない`);
        }
        // ⑦ R3：バナーは manualEnteredWhileAuto の時だけ。「手動のまま使う」はいつでも押せる
        equal(banner.show, resolved.manualEnteredWhileAuto, label);
        if (banner.show) equal(banner.buttons.keepManual.enabled, true, label);
        // ⑧ 自動の失敗の後は「前回の値」の注だけ（失敗の文のキーを出さない）
        if (lastFailure !== null) for (const k of collectKeys(provenance)) ok(!FAILURE.has(k), `${label}: 自動の失敗は文にしない`);
        combos += 1;
      }
    }
  }
  equal(combos, 3 * 3 * 3 * 9 * 2 * 2 * 3 * 4 * 2);
  t.diagnostic(`状態の全組：${combos}`);
});

/* ───────────── 1. 全組：結果の読み ───────────── */

const SNAP_STUB = { schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(NOW.getTime()), receivedAt: iso(NOW.getTime()), rates: { USD: { rate: 1, date: '2026-12-03' } }, suspect: [] };
const STATE_STUB = storedState();
const fetched = (tripUpdate) => ({ status: 'fetched', snapshot: SNAP_STUB, snapshotSaved: true, snapshotOutdated: false, state: STATE_STUB, stateSaved: true, tripUpdate, updatedTripIds: tripUpdate.kind === 'applied' ? [tripUpdate.tripId] : [] });
const storedSkip = (tripUpdate) => ({ status: 'skipped', reason: 'not_due', stored: { snapshot: SNAP_STUB, tripUpdate, updatedTripIds: tripUpdate.kind === 'applied' ? [tripUpdate.tripId] : [] } });
const CONFIRM = { kind: 'confirm', tripId: 1, value: AUTO_VALUE, previousRate: null, reason: 'implausible', guideRate: 150 };

/** 結果の種類（名前・結果・期待） */
const RESULTS = [
  ['fetched/applied', fetched({ kind: 'applied', tripId: 1 }), { outcome: 'updated', failure: false }],
  ['fetched/not_newer', fetched({ kind: 'skipped', reason: 'not_newer', tripId: 1 }), { outcome: 'no_update', failure: false }],
  ['fetched/trip_changed', fetched({ kind: 'skipped', reason: 'trip_changed', tripId: 1 }), { outcome: 'interrupted', failure: false }],
  ['fetched/no_active_trip', fetched({ kind: 'skipped', reason: 'no_active_trip', tripId: null }), { outcome: 'no_update', failure: false }],
  ['fetched/not_auto', fetched({ kind: 'skipped', reason: 'not_auto', tripId: 1 }), { outcome: 'no_update', failure: false }],
  ['fetched/no_pair', fetched({ kind: 'skipped', reason: 'no_pair', tripId: 1 }), { outcome: 'no_update', failure: false }],
  ['fetched/invalid_value', fetched({ kind: 'skipped', reason: 'invalid_value', tripId: 1 }), { outcome: 'no_update', failure: false }],
  ['fetched/snapshot_unusable', fetched({ kind: 'skipped', reason: 'snapshot_unusable', tripId: 1 }), { outcome: 'no_update', failure: false }],
  ['fetched/confirm', fetched(CONFIRM), { outcome: 'confirm', failure: false }],
  ['fetched/failed/not_applied', fetched({ kind: 'failed', tripId: 1, reason: 'not_applied' }), { outcome: 'apply_failed', failure: true }],
  ['fetched/failed/write_error', fetched({ kind: 'failed', tripId: 1, reason: 'write_error' }), { outcome: 'apply_failed', failure: true }],
  ['fetched/failed/invalid_auto_rate', fetched({ kind: 'failed', tripId: 1, reason: 'invalid_auto_rate' }), { outcome: 'apply_failed', failure: true }],
  ...['network', 'timeout', 'http', 'invalid', 'unconfigured'].map((e) => [`failed/${e}`, { status: 'failed', error: e, state: STATE_STUB, stateSaved: true }, { outcome: 'fetch_failed', failure: true }]),
  ['error', { status: 'error' }, { outcome: 'fetch_failed', failure: true }],
  ['skipped/consent', { status: 'skipped', reason: 'consent' }, { outcome: 'not_run', failure: false }],
  ['skipped/tier', { status: 'skipped', reason: 'tier' }, { outcome: 'not_run', failure: false }],
  ['skipped/not_due', { status: 'skipped', reason: 'not_due' }, { outcome: 'not_run', failure: false }],
  ['skipped/platform', { status: 'skipped', reason: 'platform' }, { outcome: 'silent', failure: false }],
  ['skipped/storage', { status: 'skipped', reason: 'storage' }, { outcome: 'silent', failure: false }],
  ['stored/applied', storedSkip({ kind: 'applied', tripId: 1 }), { outcome: 'restored', failure: false }],
  ['stored/confirm', storedSkip(CONFIRM), { outcome: 'confirm', failure: false }],
  ['stored/failed', storedSkip({ kind: 'failed', tripId: 1, reason: 'write_error' }), { outcome: 'apply_failed', failure: true }],
];
const TRIGGERS = ['create', 'manual', 'launch', 'foreground', 'stored'];
const NOTIFYING = new Set(['create', 'manual']);

test('全組（結果の読み）：結果25種 × 要求した契機5 = 125 の読み。例外0・キーは表にある・失敗でない結果に失敗の文は付かない・自動の契機の失敗は知らせない', (t) => {
  let combos = 0;
  for (const [name, result, want] of RESULTS) {
    for (const trigger of TRIGGERS) {
      const label = `${name} × ${trigger}`;
      const v = S.readRefreshResult(trigger, result);
      assertKeysInTable(v, label);
      equal(v.outcome, want.outcome, label);
      // 失敗の文が付くのは、手動の契機（manual・create）が要求した失敗の結果だけ
      if (v.noticeKey !== null && FAILURE.has(v.noticeKey)) {
        ok(NOTIFYING.has(trigger) && want.failure, `${label}: 失敗の文は手動の契機の失敗にだけ`);
      }
      if (!want.failure) {
        equal(v.failure, false, label);
        ok(v.noticeKey === null || !FAILURE.has(v.noticeKey), `${label}: 失敗でない結果に失敗の文は付かない`);
      }
      // 自動の契機（launch・foreground）と通信しない反映（stored）の失敗は知らせない
      if (!NOTIFYING.has(trigger)) {
        equal(v.noticeKey, null, `${label}: 手動の契機でなければ文を出さない`);
        equal(v.failure, false, label);
        equal(v.askConsent, false, label);
      } else {
        equal(v.failure, want.failure, label);
      }
      // 確認：新しい値を使った文（更新した・確認を終えた）を出さない。確認の画面へ進むのは、起動・前面復帰の契機以外
      if (want.outcome === 'confirm') {
        ok(v.noticeKey === null || v.noticeKey === S.FX_KEYS.resultNeedsConfirm, label);
        equal(v.goConfirm, trigger !== 'launch' && trigger !== 'foreground', label);
      } else {
        equal(v.goConfirm, false, label);
      }
      combos += 1;
    }
  }
  equal(combos, RESULTS.length * TRIGGERS.length);
  t.diagnostic(`結果の読みの全組：${combos}（結果 ${RESULTS.length} × 契機 ${TRIGGERS.length}）`);
});

test('結果の読み：手動の再取得が動いている自動の取得の結果（skipped）を受け取った時は「今は取得しなかった」で、失敗にしない（契機は画面が要求した物で決める）', () => {
  const notDue = { status: 'skipped', reason: 'not_due' };
  const manual = S.readRefreshResult('manual', notDue);
  deepEqual([manual.outcome, manual.noticeKey, manual.failure], ['not_run', S.FX_KEYS.resultNotRunRetry, false]);
  // 動いていた自動の取得が失敗した場合：要求したのは手動なので、失敗を1回知らせる
  const joinedFail = S.readRefreshResult('manual', { status: 'failed', error: 'network', state: STATE_STUB, stateSaved: true });
  deepEqual([joinedFail.outcome, joinedFail.noticeKey, joinedFail.failure], ['fetch_failed', S.FX_KEYS.resultFetchFailed, true]);
  // 自動の契機として要求したなら、同じ結果でも知らせない
  const auto = S.readRefreshResult('foreground', { status: 'failed', error: 'network', state: STATE_STUB, stateSaved: true });
  deepEqual([auto.outcome, auto.noticeKey, auto.failure], ['fetch_failed', null, false]);
  // 同意なしで終わった手動の契機は、同意の説明を出す（自動の契機は出さない）
  equal(S.readRefreshResult('manual', { status: 'skipped', reason: 'consent' }).askConsent, true);
  equal(S.readRefreshResult('launch', { status: 'skipped', reason: 'consent' }).askConsent, false);
  // 取得できたが書かなかった2つは、失敗の文を使わない（not_newer＝新しい値が無い・trip_changed＝旅行が切り替わった）
  for (const reason of ['not_newer', 'trip_changed']) {
    const v = S.readRefreshResult('manual', fetched({ kind: 'skipped', reason, tripId: 1 }));
    equal(v.failure, false);
    ok(!FAILURE.has(v.noticeKey));
  }
});

/* ───────────── 1. 全組：設定・作成 ───────────── */

test('全組（設定・作成の流れ）：設定 1,296 組（プラン × 同意 × 環境 × 定期更新2 × 状態4 × スナップショット3 × 取得中2）＋作成の流れ 540 組（取得の状態4 × 値5）。例外0・キーは表にある・Web の本番は何も出さない・手動の道はいつもある', (t) => {
  let combos = 0;
  const states = [null, storedState(), storedState({ lastError: 'network', consecutiveFailures: 2, nextAutoAttemptAt: iso(NOW.getTime() + HOUR) }), storedState({ lastSuccessAt: null, lastAttemptAt: null })];
  const snaps = [null, SNAPSHOT_INFO, { ...SNAPSHOT_INFO, receivedAt: iso(NOW.getTime() - 10 * 60_000) }];
  for (const plan of PLANS) for (const consent of CONSENTS) for (const device of DEVICES) {
    for (const periodicUpdate of [false, true]) for (const state of states) for (const snapshot of snaps) for (const fetching of [false, true]) {
      const label = `${plan}/${consent}/${device}/定期${periodicUpdate}`;
      const s = S.describeSettings({ plan, consent, device, periodicUpdate, state, snapshot, fetching, now: NOW });
      assertKeysInTable(s, label);
      equal(s.visible, device !== 'web_production', label);
      if (device === 'web_production') equal(s.mode, 'hidden', label);
      combos += 1;
    }
    for (const fetch of ['none', 'fetching', 'value', 'failed']) {
      for (const value of [null, { status: 'ok' }, { status: 'confirm', guideRate: 150 }, { status: 'no_pair' }, { status: 'unusable' }]) {
        const v = S.describeCreateFlow({ plan, consent, device, fetch, value });
        const label = `${plan}/${consent}/${device}/${fetch}/${value?.status ?? '値なし'}`;
        assertKeysInTable(v, label);
        equal(v.manualEntry.available, true, `${label}: 手動で入力する道はいつもある`);
        if (device === 'web_production' || plan === 'free') {
          equal(v.phase, 'manual_only', label);
          equal(v.fetchButton.shown || v.useValue.shown, false, `${label}: 取得の入口を出さない`);
        }
        // 取得のボタンが押せるのは、取得できる（または同意を取れる）時だけ
        if (v.fetchButton.enabled) ok(plan !== 'free' && device !== 'web_production', label);
        // 値の確認：目安から外れる値は「使う」の前に確認の文
        if (v.phase === 'confirm') equal(v.noticeKey, S.FX_KEYS.createConfirmFirst, label);
        combos += 1;
      }
    }
  }
  t.diagnostic(`設定・作成の全組：${combos}`);
  equal(combos, 27 * (2 * 4 * 3 * 2 + 4 * 5), '設定 27×48 と 作成の流れ 27×20');
});

/* ───────────── 2. 設計書 §4-10 の表の各行 ───────────── */

test('§4-10「同意」：初めて押した時に説明を出す（通信先・送る物・参考値・止められる・税務等に使わない）。Pro+ は「旅行中は自動で更新する」を選べる（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：既定の on は無い）。断っても何も保存しない', async () => {
  const p = S.describeConsentPrompt('pro', 'none', 'native');
  equal(p.show, true);
  equal(p.reconsent, false);
  deepEqual(p.periodicChoice, { shown: false });
  for (const k of [S.FX_KEYS.consentTitle, S.FX_KEYS.consentBody, S.FX_KEYS.noticeReference, S.FX_KEYS.noticeUsage, S.FX_KEYS.consentAccept, S.FX_KEYS.consentDecline]) ok(p.keys.includes(k), k);
  const plus = S.describeConsentPrompt('pro_plus', 'none', 'native');
  deepEqual(plus.periodicChoice, { shown: true }, '選びを出す。既定の on を持たない');
  ok(plus.keys.includes(S.FX_KEYS.consentPeriodic));
  // 同意の値の形：{ version: 1, acceptedAt: 端末の今（ISO） }
  deepEqual(S.consentRecordFor(NOW), { version: 1, acceptedAt: NOW.toISOString() });
  // 断る＝何も呼ばない：kv への書き込み 0（画面は saveConsent を呼ばない。describe* は読むだけ）
  const kv = memoryKv();
  S.describeConsentPrompt('pro', 'none', 'native');
  equal(kv.sets, 0);
  // 押して使うと保存（核の同意の書き込み：版と時刻）
  const actions = ACT.createFxActions({ storage: ST.createFxStorage(kv.io, { now: () => NOW }), tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: (v) => v, setTripAutoRate: async () => true, pending: { get: () => null, clear: () => {} } });
  deepEqual(await actions.saveConsent({ periodicUpdate: true }), { ok: true });
  deepEqual(JSON.parse(kv.data.get('fx_settings_v1')), { consent: { version: 1, acceptedAt: NOW.toISOString() }, periodicUpdate: true });
});

test('§4-10「同意の取り消し」：設定の自動取得を off → consent = null。以後通信しない（取得のボタンが無い）。自動の旅行は最後の値を古さの規則で使い、手動へ切り替えられる。説明の版が上がったら再同意', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const actions = ACT.createFxActions({ storage: ST.createFxStorage(kv.io, { now: () => NOW }), tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: (v) => v, setTripAutoRate: async () => true, pending: { get: () => null, clear: () => {} } });
  deepEqual(await actions.revokeConsent(), { ok: true });
  equal(JSON.parse(kv.data.get('fx_settings_v1')).consent, null);
  // 取り消し後：取得のボタンは押せない・同意の説明の入口になる
  const refetch = S.describeRefetch({ plan: 'pro_plus', consent: 'none', device: 'native', fetching: false, snapshot: SNAPSHOT_INFO, state: storedState(), now: NOW });
  deepEqual([refetch.kind, refetch.fetchEnabled, refetch.consentEnabled], ['ask_consent', false, true]);
  // 自動の旅行の最後の値は、古さの規則でそのまま使える（fresh）。手動へ切り替えられる
  const { view } = S.describeTripProvenance(trip('auto-fresh'), { now: NOW, staleConfirmed: false });
  equal(view.usable, true);
  equal(view.actions.switchToManual, true);
  // 版が上がった（古い版の同意）：再同意の説明
  const re = S.describeConsentPrompt('pro', 'old_version', 'native');
  deepEqual([re.show, re.reconsent], [true, true]);
  ok(re.keys.includes(S.FX_KEYS.consentUpdated));
});

test('§4-10「注意の文」：レートの近く（自動の出所の行）・同意の画面・設定に「参考値」（fx.notice.reference）。同意の画面と設定に「税務・会計・投資に使わない」（fx.notice.usage）', () => {
  equal(S.FX_KEYS.noticeReference, 'fx.notice.reference');
  equal(S.FX_KEYS.noticeUsage, 'fx.notice.usage');
  const { view } = S.describeTripProvenance(trip('auto-fresh'), { now: NOW, staleConfirmed: false });
  equal(view.referenceNoticeKey, 'fx.notice.reference');
  ok(S.describeConsentPrompt('pro', 'none', 'native').keys.includes('fx.notice.usage'));
  const settings = S.describeSettings({ plan: 'pro', consent: 'present', device: 'native', periodicUpdate: false, state: storedState(), snapshot: SNAPSHOT_INFO, fetching: false, now: NOW });
  deepEqual([...settings.noticeKeys], ['fx.notice.reference', 'fx.notice.usage']);
});

test('§4-10「出所の行」：自動＝レート日付・取得日時・出典・状態（生の値と辞書のキー。出典の名前は中継の文字列でなくキー）。手動＝「手動」。キー fx.provenance.*・fx.provider.*・fx.state.*', () => {
  const auto = S.describeTripProvenance(trip('auto-fresh'), { now: NOW, staleConfirmed: false }).view;
  deepEqual([auto.kind, auto.rowKey, auto.providerKey, auto.stateKey], ['auto', 'fx.provenance.auto', 'fx.provider.frankfurter', 'fx.state.fresh']);
  equal(auto.date, ymd(NOW.getTime() - HOUR));
  equal(auto.fetchedAt, iso(NOW.getTime() - HOUR));
  equal(S.describeTripProvenance(trip('auto-ecb'), { now: NOW, staleConfirmed: false }).view.providerKey, 'fx.provider.ecb');
  const states = { 'auto-fresh': 'fx.state.fresh', 'auto-stale': 'fx.state.stale', 'auto-needs': 'fx.state.needsConfirmation', 'auto-unavailable': 'fx.state.unavailable' };
  for (const [kind, key] of Object.entries(states)) equal(S.describeTripProvenance(trip(kind), { now: NOW, staleConfirmed: false }).view.stateKey, key, kind);
  const manual = S.describeTripProvenance(trip('manual'), { now: NOW, staleConfirmed: false }).view;
  deepEqual([manual.kind, manual.rowKey, manual.date, manual.providerKey], ['manual', 'fx.provenance.manual', null, null]);
  // 値の無い自動：行は「取得していません」・再取得と手動の道
  const none = S.describeTripProvenance(trip('auto-none'), { now: NOW, staleConfirmed: false }).view;
  deepEqual([none.rowKey, none.unavailable, none.usable], ['fx.provenance.autoMissing', true, false]);
  // 出所の名前の知らない値は「出典なし」のキー（中継の文字列をそのまま出さない）
  equal(S.providerKeyOf('somethingelse'), 'fx.provider.unknown');
  equal(S.providerKeyOf(null), 'fx.provider.unknown');
  // 古さの注意：3日（stale）・8日（要確認）・15日（使えない）
  const notice = (kind, confirmed = false) => S.describeTripProvenance(trip(kind), { now: NOW, staleConfirmed: confirmed }).view;
  equal(notice('auto-fresh').noticeKey, null);
  equal(notice('auto-stale').noticeKey, 'fx.staleNotice.stale');
  equal(notice('auto-needs').noticeKey, 'fx.staleNotice.needsConfirmation');
  equal(notice('auto-needs').daysAgo, 8);
  equal(notice('auto-needs').actions.confirmStale, true);
  equal(notice('auto-needs', true).noticeKey, 'fx.staleNotice.stale');
  equal(notice('auto-needs', true).usable, true);
  equal(notice('auto-unavailable').noticeKey, 'fx.staleNotice.unavailable');
  equal(notice('auto-unavailable', true).usable, false, '確かめても14日超は使えない');
});

test('§4-10「出典の表示（帰属）」：設定の「為替レートについて」に Frankfurter と ECB の帰属の文のキー', () => {
  const s = S.describeSettings({ plan: 'pro', consent: 'present', device: 'native', periodicUpdate: false, state: null, snapshot: null, fetching: false, now: NOW });
  deepEqual([...s.attributionKeys], ['fx.attribution.frankfurter', 'fx.attribution.ecb']);
  equal(S.describeSettings({ plan: 'free', consent: 'none', device: 'native', periodicUpdate: false, state: null, snapshot: null, fetching: false, now: NOW }).attributionKeys.length, 2);
});

test('§4-10「失敗・オフライン」：自動の契機の失敗は黙って記録し、出所の行に「前回の値」だけ。手動の再取得の失敗は1回知らせる。使える値があれば保存を止めない', () => {
  const lastFailure = { error: 'network', at: iso(NOW.getTime()) };
  const v = S.describeTripProvenance(trip('auto-fresh'), { now: NOW, staleConfirmed: false, lastFailure }).view;
  equal(v.previousValueKey, 'fx.provenance.previousValue');
  equal(v.fetchedAt, iso(NOW.getTime() - HOUR), '前回の値の取得日時（生の値）');
  equal(v.usable, true, '失敗があっても、使える値は使える（保存を止めない）');
  equal(S.describeTripProvenance(trip('auto-fresh'), { now: NOW, staleConfirmed: false }).view.previousValueKey, null);
  const failedResult = { status: 'failed', error: 'timeout', state: STATE_STUB, stateSaved: true };
  for (const trigger of ['launch', 'foreground']) deepEqual([S.readRefreshResult(trigger, failedResult).noticeKey, S.readRefreshResult(trigger, failedResult).failure], [null, false]);
  for (const trigger of ['manual', 'create']) deepEqual([S.readRefreshResult(trigger, failedResult).noticeKey, S.readRefreshResult(trigger, failedResult).failure], ['fx.result.fetchFailed', true]);
  equal(S.readRefreshResult('manual', failedResult).fetchError, 'timeout');
});

test('§4-10「同意の読み方」：版が今と一致する時だけ有効（古い版・新しい版・整数でない値は同意なし／古い版は再同意の入口）。acceptedAt は端末の今 + 6 時間まで（ちょうどは通す）', () => {
  const at = (consent) => ST.consentStatusOf(JSON.stringify({ consent }), NOW);
  equal(at({ version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' }), 'present');
  equal(at({ version: 0, acceptedAt: '2026-12-01T00:00:00.000Z' }), 'outdated');
  equal(at({ version: 2, acceptedAt: '2026-12-01T00:00:00.000Z' }), 'outdated');
  equal(at({ version: 1.5, acceptedAt: '2026-12-01T00:00:00.000Z' }), 'none');
  equal(at({ version: '1', acceptedAt: '2026-12-01T00:00:00.000Z' }), 'none');
  equal(at({ version: 1, acceptedAt: iso(NOW.getTime() + 6 * HOUR) }), 'present', 'ちょうど許容は通す');
  equal(at({ version: 1, acceptedAt: iso(NOW.getTime() + 6 * HOUR + 1) }), 'none');
  equal(at(null), 'none');
  deepEqual(['present', 'outdated', 'none', 'unreadable'].map(S.consentStateOf), ['present', 'old_version', 'none', 'none']);
  equal(S.describeConsentPrompt('pro', S.consentStateOf('outdated'), 'native').reconsent, true);
});

test('§4-10「通信の最中の同意の読み直し」：skipped／consent は手動の契機では同意の説明・自動の契機では黙る。skipped／storage（置き場が読めない）は失敗として出さない', () => {
  const consent = S.readRefreshResult('manual', { status: 'skipped', reason: 'consent' });
  deepEqual([consent.askConsent, consent.noticeKey, consent.failure], [true, 'fx.result.needsConsent', false]);
  deepEqual([S.readRefreshResult('foreground', { status: 'skipped', reason: 'consent' }).noticeKey], [null]);
  for (const trigger of TRIGGERS) {
    const v = S.readRefreshResult(trigger, { status: 'skipped', reason: 'storage' });
    deepEqual([v.noticeKey, v.failure, v.outcome], [null, false, 'silent'], trigger);
  }
});

test('§4-10「設定の書き方」：定期更新の欄だけ書く時は同意の欄の生の値を残す。選びの無い同意を書く時は定期更新の欄を消し、知らない欄は残す（2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す）。置き場が読めない時は書かない（核の操作）', async () => {
  const raw = { consent: { version: 1, acceptedAt: iso(NOW.getTime() + 3 * DAY) }, periodicUpdate: true, extra: 1 };
  const kv = memoryKv({ fx_settings_v1: JSON.stringify(raw) });
  const mk = (kvx) => ACT.createFxActions({ storage: ST.createFxStorage(kvx.io, { now: () => NOW }), tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: (v) => v, setTripAutoRate: async () => true, pending: { get: () => null, clear: () => {} } });
  await mk(kv).setPeriodicUpdate(false);
  deepEqual(JSON.parse(kv.data.get('fx_settings_v1')), { ...raw, periodicUpdate: false });
  const kv2 = memoryKv({ fx_settings_v1: JSON.stringify({ periodicUpdate: true, extra: 1 }) });
  await mk(kv2).saveConsent();
  const saved = JSON.parse(kv2.data.get('fx_settings_v1'));
  equal(saved.periodicUpdate, undefined, '2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す');
  equal(saved.extra, 1);
  const kv3 = memoryKv({ fx_settings_v1: JSON.stringify(raw) });
  kv3.failGet = true;
  deepEqual(await mk(kv3).setPeriodicUpdate(true), { ok: false, reason: 'write_failed' });
  equal(kv3.sets, 0);
});

test('§4-10「急変」：確認の文は理由ごと（急変＝前の値と新しい値・目安＝新しい値と目安）。「新しい値を使う」「今の値のまま」「手動で入れる」。「新しい値を使っている」と見せない', () => {
  const ctx = { plan: 'pro', consent: 'present', device: 'native', now: NOW, activeTripId: 1 };
  const surge = S.describeConfirm(PENDINGS[1], ctx);
  equal(surge.sentenceKey, 'fx.confirm.surge');
  deepEqual([surge.values.previous, surge.values.next, surge.values.guide], [100, 5000, null]);
  deepEqual([surge.buttons.useNew.labelKey, surge.buttons.keep.labelKey, surge.buttons.manual.labelKey], ['fx.confirm.useNew', 'fx.confirm.keep', 'fx.confirm.manual']);
  const guide = S.describeConfirm(PENDINGS[2], ctx);
  equal(guide.sentenceKey, 'fx.confirm.implausible');
  deepEqual([guide.values.previous, guide.values.next, guide.values.guide], [null, 5000, 150]);
  equal(guide.buttons.keep.labelKey, 'fx.confirm.dismiss', '今の値が無い時の「そのまま」は「あとで」');
  equal(guide.values.providerKey, 'fx.provider.frankfurter');
  equal(surge.newValueInUse, false);
  // 14日を超える値は、確認しても使えない（使うボタンを押せない）
  const old = { ...PENDINGS[1], value: { ...AUTO_VALUE, fetchedAt: iso(NOW.getTime() - 20 * DAY), date: ymd(NOW.getTime() - 20 * DAY) } };
  equal(S.describeConfirm(old, ctx).buttons.useNew.enabled, false);
  // 結果の文：書けた＝確認を終えた・false（組・方式が変わった）＝失敗でなく「閉じた」
  deepEqual(S.describeConfirmOutcome({ ok: true, applied: true }), { noticeKey: 'fx.confirm.done', failure: false, closeConfirm: true, refreshStored: false });
  deepEqual(S.describeConfirmOutcome({ ok: true, applied: false }), { noticeKey: null, failure: false, closeConfirm: true, refreshStored: false });
  for (const reason of ['no_pending', 'not_allowed', 'invalid_value', 'unusable', 'changed', 'write_error']) equal(S.describeConfirmOutcome({ ok: false, reason }).closeConfirm, true, reason);
});

test('§4-10「手動→自動の確認」：「前に入力したレート（◯◯）は使わなくなります」（fx.switch.toAutoConfirm・前に入力したレートの生の値）。無料版・Web の本番には出さない', () => {
  const ctx = (over = {}) => ({ plan: 'pro', consent: 'present', device: 'native', manualRate: 150, local: 'USD', home: 'JPY', ...over });
  const v = S.describeSwitchToAuto(trip('manual'), ctx());
  deepEqual([v.shown, v.enabled, v.needsConsent, v.confirmKey, v.previousManualRate], [true, true, false, 'fx.switch.toAutoConfirm', 150]);
  equal(S.describeSwitchToAuto(trip('manual'), ctx({ consent: 'none' })).needsConsent, true);
  equal(S.describeSwitchToAuto(trip('manual'), ctx({ plan: 'free' })).shown, false);
  equal(S.describeSwitchToAuto(trip('manual'), ctx({ device: 'web_production' })).shown, false);
  equal(S.describeSwitchToAuto(trip('auto-fresh'), ctx()).shown, false, '自動の旅行には出さない');
  equal(S.describeSwitchToAuto(trip('manual'), ctx({ manualRate: 0 })).previousManualRate, null);
  equal(S.describeSwitchToAuto(trip('manual'), ctx({ manualRate: undefined })).previousManualRate, null);
});

test('§4-10「R3」：自動の行に手入力の値＝バナー（fx.mixed.*）・「自動に戻す」（確認 fx.switch.toAutoConfirm）・「手動のまま使う」。押すまで毎回出す。手動・国内・値の無い自動には出さない', () => {
  const resolved = (kind) => RC.resolveTripRate(trip(kind), NOW, false);
  for (const kind of TRIP_KINDS) {
    const b = S.describeMixedBanner(resolved(kind), { plan: 'pro', consent: 'present', device: 'native' });
    equal(b.show, kind === 'auto-r3', kind);
  }
  const b = S.describeMixedBanner(resolved('auto-r3'), { plan: 'pro', consent: 'present', device: 'native' });
  deepEqual([b.titleKey, b.buttons.backToAuto.labelKey, b.buttons.backToAuto.confirmKey, b.buttons.keepManual.labelKey], ['fx.mixed.title', 'fx.mixed.backToAuto', 'fx.switch.toAutoConfirm', 'fx.mixed.keepManual']);
  equal(b.buttons.backToAuto.enabled, true);
  // 無料版・同意なし・Web の本番でも出す（押せるのは「手動のまま使う」だけ）
  for (const [plan, consent, device] of [['free', 'present', 'native'], ['pro', 'none', 'native'], ['pro', 'present', 'web_production']]) {
    const x = S.describeMixedBanner(resolved('auto-r3'), { plan, consent, device });
    equal(x.show, true);
    equal(x.buttons.backToAuto.enabled, false, `${plan}/${consent}/${device}`);
    equal(x.buttons.keepManual.enabled, true);
  }
  // R3 の旅行は mode が manual でも、自動の旅行として扱う（編集で base_currency・manual_rate を送らない）
  equal(S.isAutoTrip(trip('auto-r3')), true);
  equal(resolved('auto-r3').mode, 'manual');
});

/* ───────────── 3. 設定・編集・作成の個別の試験 ───────────── */

test('設定（N09）：無料版＝手動のみ＋案内／Pro＝取得・再取得・手動へ切り替え／Pro+＝定期更新の切り替え・最終取得・出典・状態', () => {
  const mk = (plan, over = {}) => S.describeSettings({ plan, consent: 'present', device: 'native', periodicUpdate: true, state: storedState(), snapshot: SNAPSHOT_INFO, fetching: false, now: NOW, ...over });
  const free = S.describeSettings({ plan: 'free', consent: 'none', device: 'native', periodicUpdate: false, state: null, snapshot: null, fetching: false, now: NOW });
  deepEqual([free.mode, free.guideKey, free.autoFetch.shown, free.periodic.shown, free.refetch.kind, free.refetch.fetchEnabled], ['free', 'fx.settings.freeGuide', false, false, 'free', false]);
  const pro = mk('pro');
  deepEqual([pro.mode, pro.guideKey, pro.autoFetch.on, pro.autoFetch.enabled, pro.periodic.shown, pro.periodic.enabled, pro.periodic.hintKey, pro.lastFetch.shown], ['pro', null, true, true, true, false, 'fx.settings.periodicProPlusOnly', false]);
  equal(pro.periodic.on, false, 'Pro では定期更新は動かない（設定値が残っていても on と見せない）');
  const plus = mk('pro_plus');
  deepEqual([plus.mode, plus.periodic.on, plus.periodic.enabled, plus.lastFetch.shown, plus.lastFetch.providerKey, plus.lastFetch.statusKey], ['pro_plus', true, true, true, 'fx.provider.frankfurter', 'fx.settings.status.ok']);
  equal(plus.lastFetch.lastSuccessAt, STATE_STUB.lastSuccessAt);
  const failed = mk('pro_plus', { state: storedState({ lastError: 'http', consecutiveFailures: 2, nextAutoAttemptAt: iso(NOW.getTime() + 3 * HOUR) }) });
  deepEqual([failed.lastFetch.statusKey, failed.lastFetch.lastError, failed.lastFetch.nextAutoAttemptAt], ['fx.settings.status.failed', 'http', iso(NOW.getTime() + 3 * HOUR)]);
  equal(mk('pro_plus', { periodicUpdate: false }).lastFetch.nextAutoAttemptAt, null);
  // 同意なし：自動取得は off・押すと同意の説明。定期更新は切り替えられない
  const noConsent = mk('pro_plus', { consent: 'none' });
  deepEqual([noConsent.autoFetch.on, noConsent.autoFetch.turnsOnWith, noConsent.periodic.enabled, noConsent.lastFetch.shown], [false, 'consent', false, false]);
});

test('プランが下がった時（§4-5）：無料版で同意が残る・Pro で定期更新の設定が残る時の注。DB・kv を書く関数は無い（読むだけ）。最後の値は古さの規則で使える', () => {
  const free = S.describeSettings({ plan: 'free', consent: 'present', device: 'native', periodicUpdate: true, state: storedState(), snapshot: SNAPSHOT_INFO, fetching: false, now: NOW });
  equal(free.planNoticeKey, 'fx.settings.planDropped');
  equal(free.refetch.fetchEnabled, false);
  equal(free.autoFetch.enabled, true, '同意を取り消すことはできる');
  const pro = S.describeSettings({ plan: 'pro', consent: 'present', device: 'native', periodicUpdate: true, state: storedState(), snapshot: SNAPSHOT_INFO, fetching: false, now: NOW });
  equal(pro.planNoticeKey, 'fx.settings.periodicStopped');
  equal(pro.periodic.enabled, false);
  // 最後の値：無料版でも fresh/stale は使え、7日超は確認の後・14日超は使えない
  const use = (kind, confirmed) => S.describeTripProvenance(trip(kind), { now: NOW, staleConfirmed: confirmed }).view.usable;
  deepEqual([use('auto-fresh', false), use('auto-stale', false), use('auto-needs', false), use('auto-needs', true), use('auto-unavailable', true)], [true, true, false, true, false]);
  // 手動への切り替えは無料版でも出す
  equal(S.describeTripProvenance(trip('auto-unavailable'), { now: NOW, staleConfirmed: false }).view.actions.switchToManual, true);
  // ソース：screen-core は DB・kv を書く関数を import しない
});

test('再取得のボタン：押せる・取得中・間隔の内側（次に押せる時刻）・同意なし・無料版・Web の本番', () => {
  const base = { plan: 'pro', consent: 'present', device: 'native', fetching: false, snapshot: SNAPSHOT_INFO, state: storedState(), now: NOW };
  deepEqual([S.describeRefetch(base).kind, S.describeRefetch(base).fetchEnabled], ['ready', true]);
  deepEqual([S.describeRefetch({ ...base, fetching: true }).kind, S.describeRefetch({ ...base, fetching: true }).fetchEnabled], ['fetching', false]);
  // 間隔の内側：キャッシュ10分前（1時間まで）・最後の試み10分前
  const recent = iso(NOW.getTime() - 10 * 60_000);
  const inner = S.describeRefetch({ ...base, snapshot: { ...SNAPSHOT_INFO, receivedAt: recent }, state: storedState({ lastAttemptAt: recent }) });
  deepEqual([inner.kind, inner.fetchEnabled, inner.nextPressableAt], ['wait', false, iso(NOW.getTime() - 10 * 60_000 + HOUR)]);
  // キャッシュは古いが、最後の試みが30秒前：次に押せるのは最後の試みの60秒後
  const attempt = iso(NOW.getTime() - 30_000);
  const gap = S.describeRefetch({ ...base, state: storedState({ lastAttemptAt: attempt }) });
  deepEqual([gap.kind, gap.nextPressableAt], ['wait', iso(NOW.getTime() - 30_000 + 60_000)]);
  deepEqual([S.describeRefetch({ ...base, consent: 'none' }).kind, S.describeRefetch({ ...base, consent: 'old_version' }).kind], ['ask_consent', 'ask_consent']);
  equal(S.describeRefetch({ ...base, plan: 'free' }).kind, 'free');
  equal(S.describeRefetch({ ...base, device: 'web_production' }).kind, 'hidden');
  equal(S.describeRefetch({ ...base, device: 'web_dev' }).kind, 'ready');
  // サービスの判定（shouldFetch）と同じ：境目ちょうど（1時間・60秒）は押せる
  const edge = iso(NOW.getTime() - HOUR);
  equal(S.describeRefetch({ ...base, snapshot: { ...SNAPSHOT_INFO, receivedAt: edge }, state: storedState({ lastAttemptAt: iso(NOW.getTime() - 60_000) }) }).fetchEnabled, true);
});

test('自動の旅行の編集（trip-edit）：レートの欄を出さない・canSave にレートの条件が無い・名前だけの変更で送る列に manual_rate・base_currency が無い', () => {
  equal(S.describeTripEditRate(trip('manual')).field, 'manual_input');
  const auto = S.describeTripEditRate(trip('auto-fresh'));
  deepEqual([auto.field, auto.summaryKey, auto.toRateSetupKey, auto.canSwitchToManual], ['auto_summary', 'fx.edit.autoSummary', 'fx.edit.toRateSetup', true]);
  equal(S.describeTripEditRate(trip('auto-r3')).field, 'auto_summary', 'R3 も自動の旅行として扱う');
  // canSave
  equal(S.canSaveTripEdit({ auto: true, name: '旅', budgetOk: true, domestic: false, rateOk: false }), true, '自動はレートの条件なし');
  equal(S.canSaveTripEdit({ auto: true, name: '  ', budgetOk: true, domestic: false, rateOk: true }), false);
  equal(S.canSaveTripEdit({ auto: true, name: '旅', budgetOk: false, domestic: false, rateOk: true }), false);
  equal(S.canSaveTripEdit({ auto: false, name: '旅', budgetOk: true, domestic: false, rateOk: false }), false, '手動は今のまま');
  equal(S.canSaveTripEdit({ auto: false, name: '旅', budgetOk: true, domestic: true, rateOk: false }), true);
  equal(S.canSaveTripEdit({ auto: false, name: '旅', budgetOk: true, domestic: false, rateOk: true }), true);
  // 送る列
  const input = { name: '新しい名前', budget: 5000, currency: 'USD', manualRate: 150, startedAt: '2026-12-01', endedAt: null };
  const autoFields = S.buildTripEditFields({ ...input, auto: true });
  deepEqual(Object.keys(autoFields).sort(), ['budget_jpy', 'ended_at', 'name', 'started_at']);
  ok(!('manual_rate' in autoFields) && !('base_currency' in autoFields));
  const manualFields = S.buildTripEditFields({ ...input, auto: false });
  deepEqual(Object.keys(manualFields).sort(), ['base_currency', 'budget_jpy', 'ended_at', 'manual_rate', 'name', 'started_at']);
  deepEqual(manualFields, { name: '新しい名前', budget_jpy: 5000, base_currency: 'USD', manual_rate: 150, started_at: '2026-12-01', ended_at: null });
});

test('自動の旅行の編集：送る列を実際の保存（editTrip の許可リスト・自動の行の拒否）に通すと、名前だけの変更が保存でき、手動の列を付けると auto_trip_rate_locked', async () => {
  const { newV8, autoTrip, tripRow, A, T } = await import('./fx-w09-kit.test.mjs');
  const db = await newV8();
  const id = await autoTrip(db);
  const fields = S.buildTripEditFields({ auto: true, name: '変えた名前', budget: 7000, currency: 'USD', manualRate: 150, startedAt: null, endedAt: null });
  const row0 = await tripRow(db, id);
  const changes = await T.updateTrip(db, id, fields);
  ok(changes > 0, '名前・予算・期間だけの更新は保存できる');
  const row = await tripRow(db, id);
  equal(row.name, '変えた名前');
  equal(row.budget_jpy, 7000);
  equal(row.rate_mode, 'auto');
  equal(row.auto_rate, row0.auto_rate, '自動の値は動かない');
  equal(row.manual_rate, 0);
  // 手動の列（manual_rate・base_currency）を付けると、自動の行は拒否される（0 件）
  const locked = await T.updateTrip(db, id, { ...fields, manual_rate: 150, base_currency: 'USD' });
  equal(locked, 0);
  deepEqual(A.classifyTripEdit(await tripRow(db, id), { manual_rate: 1 }, 0), { ok: false, reason: 'auto_trip_rate_locked' });
});

test('L の変更：自動の値を消す（value は常に null）。通貨が H と同じなら国内になる。再取得の注・変更の後に refresh(stored)', () => {
  const toAuto = S.describeLocalChange({ newLocal: 'EUR', home: 'JPY' });
  deepEqual([toAuto.kind, toAuto.value, toAuto.confirmKey, toAuto.noticeKey, toAuto.refreshStored], ['auto_erase', null, 'fx.edit.localChangeConfirm', 'fx.edit.localChangeRefetch', true]);
  const toDomestic = S.describeLocalChange({ newLocal: 'JPY', home: 'JPY' });
  deepEqual([toDomestic.kind, toDomestic.value, toDomestic.noticeKey, toDomestic.refreshStored], ['to_domestic', null, 'fx.edit.toDomestic', false]);
});

test('保存の結果の文：not_found・auto_trip_rate_locked・not_applied・invalid_auto_rate。保存の関数が null の時は、既存の saveFailed と別のキー', () => {
  const o = (x) => S.describeEditOutcome(x);
  deepEqual(o({ ok: true }), { noticeKey: null, failure: false });
  equal(o({ ok: false, reason: 'not_found' }).noticeKey, 'fx.edit.notFound');
  equal(o({ ok: false, reason: 'auto_trip_rate_locked' }).noticeKey, 'fx.edit.rateLocked');
  equal(o({ ok: false, reason: 'not_applied' }).noticeKey, 'fx.edit.notApplied');
  equal(o({ ok: false, reason: 'invalid_auto_rate' }).noticeKey, 'fx.edit.invalidAutoRate');
  const broken = o(null);
  equal(broken.noticeKey, 'fx.edit.brokenValue');
  equal(broken.failure, true);
  // 既存の保存失敗の文のキーと違う（trip-edit は tripEdit.alert.saveFailed.body・rate-setup は rateSetup.alert.saveFailed.body）
  notEqual(broken.noticeKey, 'tripEdit.alert.saveFailed.body');
  notEqual(broken.noticeKey, 'rateSetup.alert.saveFailed.body');
  const all = ['not_found', 'auto_trip_rate_locked', 'not_applied', 'invalid_auto_rate'].map((r) => o({ ok: false, reason: r }).noticeKey);
  equal(new Set([...all, broken.noticeKey]).size, 5, '5つとも別のキー');
  for (const k of all) ok(KEY_SET.has(k));
  // rate-setup：手動に切り替える時の提案の値（使えない値・自動でない時は null）
  equal(S.suggestedManualRate(RC.resolveTripRate(trip('auto-fresh'), NOW, false)), 150);
  equal(S.suggestedManualRate(RC.resolveTripRate(trip('auto-unavailable'), NOW, false)), null);
  equal(S.suggestedManualRate(RC.resolveTripRate(trip('manual'), NOW, false)), null);
});

test('作成の流れ：同意 → 取得 → 値を見せる／確認／失敗。「手動で入力」の道はどの段階にもある', () => {
  const flow = (over) => S.describeCreateFlow({ plan: 'pro', consent: 'present', device: 'native', fetch: 'none', value: null, ...over });
  deepEqual([flow({}).phase, flow({}).fetchButton.enabled], ['idle', true]);
  deepEqual([flow({ consent: 'none' }).phase, flow({ consent: 'none' }).fetchButton.enabled], ['need_consent', true]);
  equal(flow({ consent: 'old_version' }).phase, 'need_consent');
  deepEqual([flow({ fetch: 'fetching' }).phase, flow({ fetch: 'fetching' }).fetchButton.enabled], ['fetching', false]);
  const ok1 = flow({ fetch: 'value', value: { status: 'ok' } });
  deepEqual([ok1.phase, ok1.useValue.shown, ok1.useValue.enabled], ['value_ready', true, true]);
  const conf = flow({ fetch: 'value', value: { status: 'confirm', guideRate: 150 } });
  deepEqual([conf.phase, conf.noticeKey], ['confirm', 'fx.create.confirmFirst']);
  deepEqual([flow({ fetch: 'failed' }).phase, flow({ fetch: 'failed' }).noticeKey], ['failed', 'fx.create.failed']);
  equal(flow({ fetch: 'value', value: { status: 'no_pair' } }).phase, 'no_pair');
  equal(flow({ fetch: 'value', value: { status: 'unusable' } }).phase, 'unusable');
  deepEqual([flow({ plan: 'free' }).phase, flow({ plan: 'free' }).noticeKey], ['manual_only', 'fx.create.freeGuide']);
  equal(flow({ device: 'web_production' }).phase, 'manual_only');
  for (const over of [{}, { consent: 'none' }, { fetch: 'fetching' }, { fetch: 'failed' }, { plan: 'free' }, { device: 'web_production' }, { fetch: 'value', value: { status: 'ok' } }]) {
    equal(flow(over).manualEntry.available, true);
    equal(flow(over).manualEntry.labelKey, 'fx.create.enterManually');
  }
});

test('作成の値：保存してあるスナップショットから組を作る（INV-11）。目安から外れる値は確認・14日超は使えない・組が無ければ no_pair', () => {
  const snap = (jpy, fetchedAtMs = NOW.getTime() - HOUR) => SNAP.parseStoredSnapshot({
    schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(fetchedAtMs), receivedAt: iso(fetchedAtMs),
    rates: { USD: { rate: 1, date: ymd(fetchedAtMs) }, JPY: { rate: jpy, date: ymd(fetchedAtMs) }, EUR: { rate: 0.92, date: ymd(fetchedAtMs) } }, suspect: [],
  }, { isKnownCurrency: CUR.isCurrencyCode });
  const okv = S.pairValueForCreate(snap(150), 'USD', 'JPY', NOW);
  equal(okv.status, 'ok');
  equal(okv.value.rate, 150);
  equal(S.pairValueForCreate(snap(5000), 'USD', 'JPY', NOW).status, 'confirm');
  equal(S.pairValueForCreate(snap(150, NOW.getTime() - 20 * DAY), 'USD', 'JPY', NOW).status, 'unusable');
  equal(S.pairValueForCreate(snap(150), 'USD', 'KRW', NOW).status, 'no_pair');
  equal(S.pairValueForCreate(null, 'USD', 'JPY', NOW).status, 'no_pair');
  // クロスレート：EUR→JPY = JPY/EUR
  const eur = S.pairValueForCreate(snap(150), 'EUR', 'JPY', NOW);
  ok(Math.abs(eur.value.rate - 150 / 0.92) < 1e-9);
});

test('device・キーの表：Web の判定・キーは重複せず fx. で始まる・「失敗」のキーは表に含まれる・日本語の文を持たない', async () => {
  deepEqual([S.deviceOf('ios', false), S.deviceOf('android', true), S.deviceOf('web', false), S.deviceOf('web', true)], ['native', 'native', 'web_production', 'web_dev']);
  const list = S.FX_KEY_LIST;
  equal(new Set(list).size, list.length, 'キーに重複が無い');
  for (const k of list) ok(/^fx\.[A-Za-z0-9.]+$/.test(k), k);
  for (const k of S.FX_FAILURE_KEYS) ok(KEY_SET.has(k), k);
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./fx-screen-core.ts', import.meta.url), 'utf8');
  ok(!/[぀-ヿ一-鿿]/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'コメント以外に日本語の文字列を持たない（ja-literals を増やさない）');
  // 純粋：react・DB・kv・辞書を取り込まない
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '');
  ok(!/from '(react|react-native|expo[^']*|@\/[^']*)'/.test(code));
  ok(!/db\/queries|stores\/|i18n/.test(code));
  throws(() => S.describeTripProvenance(null, { now: NOW, staleConfirmed: false }), undefined, '旅行が無い入力は呼び手の責任（画面は旅行がある時だけ呼ぶ）');
});

/* ───────────── 設定の書き込みの結果（W-10a の追加：新小-9・W-10 の線 4・5） ───────────── */

test('書き込みの結果：false は「書けていない」。同意を書けなかったら「同意済み」と、取り消しを書けなかったら「同意なし」と見せない', () => {
  const good = { ok: true };
  const fail = { ok: false, reason: 'write_failed' };
  // 書けた
  deepEqual(S.describeWriteOutcome('consent', good), { noticeKey: null, failure: false, consentAfter: 'given' });
  deepEqual(S.describeWriteOutcome('revoke', good), { noticeKey: null, failure: false, consentAfter: 'none' });
  deepEqual(S.describeWriteOutcome('periodic', good), { noticeKey: null, failure: false, consentAfter: 'unchanged' });
  // 書けていない（write_failed）
  const c = S.describeWriteOutcome('consent', fail);
  const r = S.describeWriteOutcome('revoke', fail);
  const p = S.describeWriteOutcome('periodic', fail);
  // 小-16（W-10a3）：取り消しが書けなかった時は、メモリの印が通信を止めている（実際の読みは同意なし）ので `none_until_restart`。「前の表示のまま（同意済み）」にしない
  equal(r.consentAfter, 'none_until_restart');
  equal(c.consentAfter, 'unchanged');
  equal(p.consentAfter, 'unchanged');
  for (const v of [c, r, p]) {
    equal(v.failure, true);
    ok(S.FX_FAILURE_KEYS.includes(v.noticeKey), `失敗の文のキーは失敗のキーの表にある：${v.noticeKey}`);
    ok(S.FX_KEY_LIST.includes(v.noticeKey));
  }
  equal(new Set([c.noticeKey, r.noticeKey]).size, 2, '同意と取り消しは別の文');
  // 同意と選択は 1 回で書く（W-10a3）ので、「同意は書けたが選択だけ書けていない」の結果は無い（`periodic_write_failed` は外した）：知らない理由は、書けていない（失敗・前の表示のまま）
  const pf = S.describeWriteOutcome('consent', { ok: false, reason: 'periodic_write_failed' });
  deepEqual(pf, { noticeKey: 'fx.consent.saveFailed', failure: true, consentAfter: 'unchanged' });
  // 使えない（プラン・Web の本番）：失敗ではない（失敗の文は出さない）・状態は変えない
  for (const kind of ['consent', 'revoke', 'periodic']) {
    const na = S.describeWriteOutcome(kind, { ok: false, reason: 'not_allowed' });
    equal(na.failure, false, kind);
    equal(na.consentAfter, 'unchanged', kind);
    ok(!S.FX_FAILURE_KEYS.includes(na.noticeKey), kind);
  }
});

test('同意の画面（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：Pro+ は初めての同意・再同意・取り消しの後の再同意のどれでも定期更新の選びを出し、既定の on を持たない（保存してある値を初めの選びにしない）。Pro は選べない', () => {
  for (const consent of ['none', 'old_version']) {
    const p = S.describeConsentPrompt('pro_plus', consent, 'native');
    deepEqual(p.periodicChoice, { shown: true }, consent);
    ok(p.keys.includes(S.FX_KEYS.consentPeriodic), consent);
    // 保存してある値を渡しても（旧い呼び方の4つ目の引数）、選びの形は変わらない
    for (const cur of [true, false, null]) deepEqual(S.describeConsentPrompt('pro_plus', consent, 'native', cur).periodicChoice, { shown: true }, `${consent}/${cur}`);
  }
  for (const consent of ['none', 'old_version']) deepEqual(S.describeConsentPrompt('pro', consent, 'native').periodicChoice, { shown: false }, `pro/${consent}`);
  equal('periodicExplicit' in S.describeConsentPrompt('pro_plus', 'none', 'native'), false, '「明示かどうか」の分岐は無い（Pro+ は常に明示）');
});
