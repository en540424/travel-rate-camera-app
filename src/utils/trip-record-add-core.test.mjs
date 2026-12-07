/**
 * H-X25 5-B・B6：「記録の追加」の画面の核 `utils/trip-record-add-core.ts` の表の試験（純粋関数。偽の物は使わず、本物の `resolveTripRate`・`converterSaveValuesResolved`・`parseNumberInput` をそのまま通す）。
 * 題の先頭の `B6-N` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 *   B6-1  記録日の範囲（旅行の期間・終了日が無い・開始日が今日より先・壊れた期間・読めない日付）
 *   B6-2  記録日の既定（旅行の終了日。終了日が無ければ今日〈範囲の上の端〉）
 *   B6-3  記録日の検査（両端を含む・形・暦に実在しない日・範囲の外）
 *   B6-4  記録日を1日ずつ動かす（月・年・うるう日をまたぐ。範囲の端・読めない日は動かない）
 *   B6-5  画面の入口（門）：経路の引数が正しい旅行でなければ旅行を読む前から見つからない（使用中の旅行へ落ちない）・Pro で終了した旅行だけ入力の欄を出す
 *   B6-6  レートの決め方の3経路（国内・旅行のレート・この記録だけのレート）と、自動の最後の値の初期値
 *   B6-7  欄の検査と保存する値：国内・手動・自動・この記録だけのレート（出所は手入力）
 *   B6-8  欄の検査：金額・レート・記録日の不正は保存する値を作らない
 *   B6-9  保存の結果と、断られた時の文のキー（止めた理由 3 つ・旅行が見つからない・基準通貨の食い違い）
 *   B6-10 書き込み後の再読み込みの失敗は握る（投げない）
 *   B6-12 入力したまま戻る時の確認：開いた時の状態と比べ、何か変えた時だけ確認する（金額・メモ・カテゴリー・購入済み・写真・記録日・この記録だけのレート）
 *   B6-11 核は使用中の旅行・store・DB・為替・旅行の行の書き込みを知らない（静的）
 * 確かめない範囲：画面の描画（react-native を `node --test` で描けない）・hook の結線（`use-trip-record-add-hx25.test.mjs`・`b6-trip-record-add.test.mjs`）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

// 本番相当（開発用の上限の迂回が効かない状態）で `config/limits.ts` を読む
globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);

const C = await import('./trip-record-add-core.ts');
const { resolveTripRate } = await import('../lib/fx/trip-rate-core.ts');
const { parseRouteTripId } = await import('../lib/proplus/opened-trip-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

const CORE_SRC = fs.readFileSync(new URL('./trip-record-add-core.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const TODAY = '2026-12-07';
const NOW = new Date('2026-12-07T03:00:00.000Z');
const FETCHED = '2026-12-06T06:00:00.000Z';
const AUTO_COLS = { rate_mode: 'auto', auto_rate: 152.5, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-06', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: FETCHED };

/** 終了した旅行の行（`AddTrip`）。既定は USD → JPY の手動（レート 150）・期間 5/1〜5/10 */
const trip = (over = {}) => ({
  id: 7, name: '旅', base_currency: 'USD', target_currency: 'JPY', manual_rate: 150,
  started_at: '2026-05-01', ended_at: '2026-05-10', archived_at: '2026-05-11 00:00:00', ...over,
});
const planOf = (t, now = NOW, confirmed = false) => C.planAddRate(t, resolveTripRate(t, now, confirmed));
const RANGE = { min: '2026-05-01', max: '2026-05-10' };
const fields = (over = {}) => ({ amountText: '12.5', rateText: '', memo: '', category: null, isPurchased: false, date: '2026-05-10', decimalSeparator: '.', ...over });
const evalOf = (t, over = {}, range = RANGE, now = NOW) => C.evaluateAddForm({ trip: t, plan: planOf(t, now), range, fields: fields(over) });

// ─── 記録日 ──────────────────────────────────────────────────────────────────

test('B6-1 記録日の範囲：旅行の期間・終了日が無い（今日まで）・開始日が今日より先・壊れた期間・読めない日付', () => {
  const cases = [
    // [旅行の開始・終了, 今日, 期待]
    [['2026-05-01', '2026-05-10'], TODAY, { min: '2026-05-01', max: '2026-05-10' }],
    // 終了日は今日より先でもよい（期間の中）
    [['2026-12-01', '2026-12-20'], TODAY, { min: '2026-12-01', max: '2026-12-20' }],
    // 終了日が無い：開始日〜今日
    [['2026-05-01', null], TODAY, { min: '2026-05-01', max: TODAY }],
    // 開始日が今日より先で終了日が無い：その1日
    [['2026-12-20', null], TODAY, { min: '2026-12-20', max: '2026-12-20' }],
    // 開始日も終了日も無い：今日まで（下は決まらない）
    [[null, null], TODAY, { min: null, max: TODAY }],
    // 開始日が無く終了日だけ：終了日まで
    [[null, '2026-05-10'], TODAY, { min: null, max: '2026-05-10' }],
    // 壊れた期間（開始日が終了日より後）：期間を使わない
    [['2026-05-10', '2026-05-01'], TODAY, { min: null, max: TODAY }],
    // 読めない日付（暦に無い日・形が違う・日時・文字でない値）は無いものとして扱う
    [['2026-02-30', '2026-05-10'], TODAY, { min: null, max: '2026-05-10' }],
    [['2026-05-01', '2026/05/10'], TODAY, { min: '2026-05-01', max: TODAY }],
    [['2026-05-01T00:00:00Z', '2026-05-10T00:00:00Z'], TODAY, { min: null, max: TODAY }],
    [[20260501, {}], TODAY, { min: null, max: TODAY }],
    // 1日だけの旅行
    [['2026-05-03', '2026-05-03'], TODAY, { min: '2026-05-03', max: '2026-05-03' }],
    // 今日が読めない（呼び手の誤り）：上の端は決まらない
    [['2026-05-01', null], 'x', { min: '2026-05-01', max: null }],
  ];
  for (const [[started_at, ended_at], today, want] of cases) {
    assert.deepEqual(C.recordDateRange({ started_at, ended_at }, today), want, `${started_at} / ${ended_at} / ${today}`);
  }
});

test('B6-2 記録日の既定：旅行の終了日（終了日が無ければ範囲の上の端＝今日。何も決まらなければ null）', () => {
  assert.equal(C.defaultRecordDate({ started_at: '2026-05-01', ended_at: '2026-05-10' }, TODAY), '2026-05-10');
  assert.equal(C.defaultRecordDate({ started_at: '2026-05-01', ended_at: null }, TODAY), TODAY);
  assert.equal(C.defaultRecordDate({ started_at: null, ended_at: null }, TODAY), TODAY);
  // 開始日が今日より先で終了日が無い：範囲の上の端（開始日）
  assert.equal(C.defaultRecordDate({ started_at: '2026-12-20', ended_at: null }, TODAY), '2026-12-20');
  // 壊れた期間：期間を使わず今日
  assert.equal(C.defaultRecordDate({ started_at: '2026-05-10', ended_at: '2026-05-01' }, TODAY), TODAY);
  // 既定は必ず範囲の中（検査を通る）
  for (const t of [{ started_at: '2026-05-01', ended_at: '2026-05-10' }, { started_at: '2026-05-01', ended_at: null }, { started_at: '2026-12-20', ended_at: null }]) {
    const d = C.defaultRecordDate(t, TODAY);
    assert.equal(C.checkRecordDate(d, C.recordDateRange(t, TODAY)).ok, true, JSON.stringify(t));
  }
  // 今日も読めず期間も無い：決まらない
  assert.equal(C.defaultRecordDate({ started_at: null, ended_at: null }, 'x'), null);
});

test('B6-3 記録日の検査：両端を含む・期間より前／後・形が違う・暦に無い日', () => {
  assert.deepEqual(C.checkRecordDate('2026-05-01', RANGE), { ok: true, date: '2026-05-01' });
  assert.deepEqual(C.checkRecordDate('2026-05-10', RANGE), { ok: true, date: '2026-05-10' });
  assert.deepEqual(C.checkRecordDate('2026-05-05', RANGE), { ok: true, date: '2026-05-05' });
  assert.deepEqual(C.checkRecordDate('2026-04-30', RANGE), { ok: false, reason: 'beforeMin' });
  assert.deepEqual(C.checkRecordDate('2026-05-11', RANGE), { ok: false, reason: 'afterMax' });
  assert.deepEqual(C.checkRecordDate('2025-05-05', RANGE), { ok: false, reason: 'beforeMin' });
  assert.deepEqual(C.checkRecordDate('2027-05-05', RANGE), { ok: false, reason: 'afterMax' });
  for (const bad of ['', '2026-5-5', '2026-02-30', '2026-13-01', '2026-00-10', '2026/05/05', '2026-05-05T00:00', ' 2026-05-05', '20260505', null, undefined, 20260505, {}]) {
    assert.deepEqual(C.checkRecordDate(bad, RANGE), { ok: false, reason: 'invalid' }, String(bad));
  }
  // 片側だけ決まっている範囲
  assert.deepEqual(C.checkRecordDate('2001-01-01', { min: null, max: TODAY }), { ok: true, date: '2001-01-01' });
  assert.deepEqual(C.checkRecordDate('2026-12-08', { min: null, max: TODAY }), { ok: false, reason: 'afterMax' });
  assert.deepEqual(C.checkRecordDate('2999-01-01', { min: '2026-05-01', max: null }), { ok: true, date: '2999-01-01' });
  assert.deepEqual(C.checkRecordDate('2026-04-30', { min: '2026-05-01', max: null }), { ok: false, reason: 'beforeMin' });
});

test('B6-4 記録日を1日ずつ動かす：月・年・うるう日をまたぐ。範囲の端と読めない日は動かない', () => {
  const wide = { min: '2020-01-01', max: '2030-12-31' };
  assert.equal(C.stepRecordDate('2026-05-05', 1, RANGE), '2026-05-06');
  assert.equal(C.stepRecordDate('2026-05-05', -1, RANGE), '2026-05-04');
  assert.equal(C.stepRecordDate('2026-05-31', 1, { min: null, max: null }), '2026-06-01');
  assert.equal(C.stepRecordDate('2026-06-01', -1, { min: null, max: null }), '2026-05-31');
  assert.equal(C.stepRecordDate('2026-12-31', 1, wide), '2027-01-01');
  assert.equal(C.stepRecordDate('2027-01-01', -1, wide), '2026-12-31');
  assert.equal(C.stepRecordDate('2028-02-28', 1, wide), '2028-02-29');
  assert.equal(C.stepRecordDate('2028-02-29', 1, wide), '2028-03-01');
  assert.equal(C.stepRecordDate('2027-02-28', 1, wide), '2027-03-01');
  // 範囲の端：動かない（期間の外へ出さない）
  assert.equal(C.stepRecordDate('2026-05-10', 1, RANGE), '2026-05-10');
  assert.equal(C.stepRecordDate('2026-05-01', -1, RANGE), '2026-05-01');
  assert.equal(C.stepRecordDate('2026-05-09', 1, RANGE), '2026-05-10');
  assert.equal(C.stepRecordDate('2026-05-02', -1, RANGE), '2026-05-01');
  // 読めない日・年の端は動かない
  assert.equal(C.stepRecordDate('', 1, RANGE), '');
  assert.equal(C.stepRecordDate('2026-02-30', 1, RANGE), '2026-02-30');
  assert.equal(C.stepRecordDate('9999-12-31', 1, { min: null, max: null }), '9999-12-31');
  assert.equal(C.stepRecordDate('0001-01-01', -1, { min: null, max: null }), '0001-01-01');
  // 画面の表示用の部品（曜日は日曜が 0）
  assert.deepEqual(C.recordDateParts('2026-12-07'), { year: 2026, month: 12, day: 7, weekday: 1 });
  assert.deepEqual(C.recordDateParts('2026-05-10'), { year: 2026, month: 5, day: 10, weekday: 0 });
  assert.deepEqual(C.recordDateParts('2028-02-29'), { year: 2028, month: 2, day: 29, weekday: 2 });
  assert.equal(C.recordDateParts('2026-02-30'), null);
  assert.equal(C.recordDateParts(''), null);
});

// ─── 画面の入口（門） ─────────────────────────────────────────────────────────

const ID7 = parseRouteTripId('7');

test('B6-5 門：経路の引数が正しい旅行でなければ（無い・形が違う）旅行を読む前から見つからない。使用中の旅行へ落ちない', () => {
  const ready = { status: 'ready', trip: trip() };
  const loads = [{ status: 'loading' }, { status: 'failed' }, ready, { status: 'ready', trip: null }];
  for (const raw of [undefined, '', '0', '-1', '1.5', 'abc', ['7'], null, '07', ' 7']) {
    const route = parseRouteTripId(raw);
    assert.notEqual(route.kind, 'id', String(raw));
    for (const load of loads) for (const isPro of [true, false]) {
      assert.deepEqual(C.resolveAddGate({ route, load, isPro }), { kind: 'notFound' }, `${String(raw)}/${load.status}/${isPro}`);
    }
  }
  // 引数が正しい時：読み込み中・読めない・行が無い
  assert.deepEqual(C.resolveAddGate({ route: ID7, load: { status: 'loading' }, isPro: true }), { kind: 'loading' });
  assert.deepEqual(C.resolveAddGate({ route: ID7, load: { status: 'failed' }, isPro: true }), { kind: 'notFound' });
  assert.deepEqual(C.resolveAddGate({ route: ID7, load: { status: 'ready', trip: null }, isPro: true }), { kind: 'notFound' });
  // 引数の旅行と違う行（読み直しの途中の古い結果）は使わない
  assert.deepEqual(C.resolveAddGate({ route: parseRouteTripId('8'), load: ready, isPro: true }), { kind: 'loading' });
  // Pro で終了した旅行だけ入力の欄を出す（終了していない旅行・無料版は、ここから追加できない）
  const t = trip();
  assert.deepEqual(C.resolveAddGate({ route: ID7, load: ready, isPro: true }), { kind: 'ready', trip: t });
  assert.deepEqual(C.resolveAddGate({ route: ID7, load: ready, isPro: false }), { kind: 'notAllowed' }, '無料版（D1）');
  const live = { status: 'ready', trip: trip({ archived_at: null }) };
  assert.deepEqual(C.resolveAddGate({ route: ID7, load: live, isPro: true }), { kind: 'notAllowed' }, '終了していない旅行');
  assert.deepEqual(C.resolveAddGate({ route: ID7, load: live, isPro: false }), { kind: 'notAllowed' });
  // 読み込みの状態（hook の決め）：旅行が無ければ失敗・結果が別の旅行 id なら読み込み中
  assert.deepEqual(C.resolveAddLoad({ id: null, result: null }), { status: 'failed' });
  assert.deepEqual(C.resolveAddLoad({ id: 7, result: null }), { status: 'loading' });
  assert.deepEqual(C.resolveAddLoad({ id: 7, result: { id: 8, status: 'ready', trip: t } }), { status: 'loading' });
  assert.deepEqual(C.resolveAddLoad({ id: 7, result: { id: 7, status: 'ready', trip: t } }), { status: 'ready', trip: t });
  assert.deepEqual(C.resolveAddLoad({ id: 7, result: { id: 7, status: 'failed', trip: null } }), { status: 'failed' });
});

// ─── レート ──────────────────────────────────────────────────────────────────

test('B6-6 レートの3経路：国内は1・旅行のレートが使えればそれ・使えない時だけこの記録だけのレート（初期値は旅行の最後の自動の値と日付）', () => {
  // 国内（現地通貨＝基準通貨）
  const domestic = planOf(trip({ base_currency: 'JPY', manual_rate: 0 }));
  assert.equal(domestic.kind, 'domestic');
  // 手動：旅行のレートをそのまま使う
  const manual = planOf(trip());
  assert.equal(manual.kind, 'trip');
  assert.equal(manual.resolved.rate, 150);
  // 自動で新しい値：旅行のレート（出所は自動）
  const fresh = planOf(trip({ manual_rate: 0, ...AUTO_COLS }));
  assert.equal(fresh.kind, 'trip');
  assert.equal(fresh.resolved.rate, 152.5);
  assert.equal(fresh.resolved.provenance.source, 'auto');
  // 自動で、手入力の値が入っている行（R3）：その値
  const r3 = planOf(trip({ manual_rate: 148, ...AUTO_COLS }));
  assert.equal(r3.kind, 'trip');
  assert.equal(r3.resolved.rate, 148);
  // 自動で値が古い（7日超・要確認）：旅行のレートは 0 ＝ この記録だけのレート。初期値は最後の自動の値と日付
  const stale = planOf(trip({ manual_rate: 0, ...AUTO_COLS }), new Date('2026-12-16T06:00:00.000Z'));
  assert.equal(stale.kind, 'perRecord');
  assert.equal(stale.resolved.rate, 0);
  assert.deepEqual(stale.initial, { rate: 152.5, date: '2026-12-06' });
  // 14日超（使えない）でも、初期値は最後の自動の値
  const gone = planOf(trip({ manual_rate: 0, ...AUTO_COLS }), new Date('2026-12-30T06:00:00.000Z'));
  assert.equal(gone.kind, 'perRecord');
  assert.deepEqual(gone.initial, { rate: 152.5, date: '2026-12-06' });
  // 7日超でも、利用者が確かめた（staleConfirmed）なら旅行のレート。この画面は確かめを持たない（false）ので、上の `stale` は常に perRecord
  const confirmed = planOf(trip({ manual_rate: 0, ...AUTO_COLS }), new Date('2026-12-16T06:00:00.000Z'), true);
  assert.equal(confirmed.kind, 'trip');
  // 自動で値が無い：この記録だけのレート（初期値なし）
  const none = planOf(trip({ manual_rate: 0, rate_mode: 'auto' }));
  assert.equal(none.kind, 'perRecord');
  assert.equal(none.initial, null);
  // 別の通貨の組の自動の値（EUR→JPY の値を USD→JPY の旅行へ入れない：INV-22）
  const otherPair = planOf(trip({ manual_rate: 0, ...AUTO_COLS, auto_rate_local: 'EUR' }));
  assert.equal(otherPair.kind, 'perRecord');
  assert.equal(otherPair.initial, null);
  const otherHome = planOf(trip({ manual_rate: 0, ...AUTO_COLS, auto_rate_home: 'KRW' }));
  assert.equal(otherHome.kind, 'perRecord');
  assert.equal(otherHome.initial, null);
  // 手動の旅行に、前の自動の値の列が残っている（方式を自動から手動へ戻した行）：初期値は出さない（最後の自動の値は自動の旅行だけ）
  const leftover = planOf(trip({ manual_rate: 0, ...AUTO_COLS, rate_mode: 'manual' }));
  assert.equal(leftover.kind, 'perRecord');
  assert.equal(leftover.initial, null);
  // 手動でレートが無い旅行：この記録だけのレート（自動の値は無いので初期値なし）
  const noRate = planOf(trip({ manual_rate: 0 }));
  assert.equal(noRate.kind, 'perRecord');
  assert.equal(noRate.initial, null);
  assert.equal(planOf(trip({ manual_rate: null })).kind, 'perRecord');
  // この記録だけのレートを使う `resolved`：出所は手入力・通貨の組は旅行のまま・旅行の行へは何も書かない（入力の旅行は凍結して確かめる）
  const frozen = Object.freeze(trip({ manual_rate: 0, ...AUTO_COLS }));
  const plan = C.planAddRate(frozen, resolveTripRate(frozen, new Date('2026-12-16T06:00:00.000Z'), false));
  const entered = C.resolvedWithEnteredRate(plan.resolved, 151.5);
  assert.equal(entered.rate, 151.5);
  assert.deepEqual(entered.provenance, { source: 'manual', date: null, provider: null, fetchedAt: null });
  assert.equal(entered.mode, 'manual');
  assert.equal(entered.manualEnteredWhileAuto, false);
  assert.deepEqual(entered.basis, plan.resolved.basis);
  assert.equal(entered.staleness, null);
});

// ─── 欄の検査と保存する値 ─────────────────────────────────────────────────────────

const MANUAL_PROV = { source: 'manual', date: null, provider: null, fetchedAt: null };
const NONE_PROV = { source: 'none', date: null, provider: null, fetchedAt: null };

test('B6-7 保存する値：国内（レート 1・出所なし）・手動（旅行のレート）・自動（出所つき）・この記録だけのレート（出所は手入力）', () => {
  // 手動：12.5 USD × 150 ＝ 1875 JPY
  const m = evalOf(trip(), { memo: '  お土産  ', category: 'souvenir', isPurchased: true });
  assert.deepEqual(m.input, {
    currency: 'USD', foreignAmount: 12.5, jpyAmount: 1875, rateUsed: 150, memo: 'お土産', isPurchased: true, category: 'souvenir',
    expectedHome: 'JPY', provenance: MANUAL_PROV, entryDate: '2026-05-10',
  });
  assert.equal(m.preview, 1875);
  // メモが空・空白だけなら書かない（undefined）
  assert.equal(evalOf(trip(), { memo: '   ' }).input.memo, undefined);
  assert.equal(evalOf(trip(), { memo: '' }).input.memo, undefined);
  // 国内：レート 1・出所なし・金額は基準通貨の桁で
  const d = evalOf(trip({ base_currency: 'JPY', manual_rate: 0 }), { amountText: '1200' });
  assert.deepEqual(d.input, {
    currency: 'JPY', foreignAmount: 1200, jpyAmount: 1200, rateUsed: 1, memo: undefined, isPurchased: false, category: null,
    expectedHome: 'JPY', provenance: NONE_PROV, entryDate: '2026-05-10',
  });
  // 基準通貨が円以外の国内（USD の旅行・基準通貨 USD）：小数 2 桁まで
  const du = evalOf(trip({ base_currency: 'USD', target_currency: 'USD', manual_rate: 0 }), { amountText: '9.99' });
  assert.equal(du.input.currency, 'USD');
  assert.equal(du.input.jpyAmount, 9.99);
  assert.equal(du.input.rateUsed, 1);
  assert.equal(du.input.expectedHome, 'USD');
  assert.deepEqual(du.input.provenance, NONE_PROV);
  // 自動で新しい値：レートは旅行の自動の値・出所は自動（日付・出所・取得日時つき）
  const a = evalOf(trip({ manual_rate: 0, ...AUTO_COLS }), { amountText: '10' });
  assert.equal(a.input.rateUsed, 152.5);
  assert.equal(a.input.jpyAmount, 1525);
  assert.deepEqual(a.input.provenance, { source: 'auto', date: '2026-12-06', provider: 'frankfurter', fetchedAt: FETCHED });
  // 自動で値が古い：この記録だけのレート（出所は手入力・旅行の行は書かない）
  const stale = new Date('2026-12-16T06:00:00.000Z');
  const sTrip = trip({ manual_rate: 0, ...AUTO_COLS });
  const p = evalOf(sTrip, { amountText: '10', rateText: '151.5' }, RANGE, stale);
  assert.equal(p.input.rateUsed, 151.5);
  assert.equal(p.input.jpyAmount, 1515);
  assert.deepEqual(p.input.provenance, MANUAL_PROV);
  assert.equal(p.input.expectedHome, 'JPY');
  assert.equal(p.rateParse.ok, true);
  // 手動でレートが無い旅行：この記録だけのレート
  const q = evalOf(trip({ manual_rate: 0 }), { amountText: '2', rateText: '100' });
  assert.equal(q.input.rateUsed, 100);
  assert.equal(q.input.jpyAmount, 200);
  assert.deepEqual(q.input.provenance, MANUAL_PROV);
  // 旅行のレートが使える時は、レートの欄の文字を読まない（読んでも使わない）
  const ignored = evalOf(trip(), { rateText: '999' });
  assert.equal(ignored.input.rateUsed, 150);
  assert.equal(ignored.rateParse, null);
  // 小数の点が「,」の端末（decimalSeparator ','）：「12,5」を 12.5 と読む
  assert.equal(evalOf(trip(), { amountText: '12,5', decimalSeparator: ',' }).input.foreignAmount, 12.5);
  // 日付：選んだ日がそのまま入る
  assert.equal(evalOf(trip(), { date: '2026-05-01' }).input.entryDate, '2026-05-01');
  // 1つの `resolved` から出ている（4つの値の組が食い違わない）：外貨の金額 × レート ＝ 基準通貨の額
  assert.equal(m.input.foreignAmount * m.input.rateUsed, m.input.jpyAmount);
});

test('B6-8 欄の検査：金額・レート・記録日の不正は保存する値を作らない（理由は欄ごとに返る）', () => {
  const t = trip();
  // 金額：空・0・負・文字・通貨の桁を超える（USD は 2 桁）・曖昧
  for (const amountText of ['', '0', '0.00', '-1', 'abc', '12.345', '1e3', '１２.５.３']) {
    const e = evalOf(t, { amountText });
    assert.equal(e.input, null, `金額「${amountText}」`);
    assert.equal(e.preview, null, `金額「${amountText}」`);
  }
  // 円の旅行（国内）は 0 桁：小数は保存しない・丸めて 0 になる値も保存しない
  const jp = trip({ base_currency: 'JPY', manual_rate: 0 });
  assert.equal(evalOf(jp, { amountText: '1200.5' }).input, null);
  assert.equal(evalOf(jp, { amountText: '0' }).input, null);
  assert.equal(evalOf(jp, { amountText: '1200' }).input.foreignAmount, 1200);
  // レート（この記録だけのレートが要る旅行）：空・0・負・文字は保存しない
  const stale = new Date('2026-12-16T06:00:00.000Z');
  const sTrip = trip({ manual_rate: 0, ...AUTO_COLS });
  for (const rateText of ['', '0', '-3', 'abc', '1e999']) {
    const e = evalOf(sTrip, { amountText: '10', rateText }, RANGE, stale);
    assert.equal(e.input, null, `レート「${rateText}」`);
    assert.equal(e.preview, null, `レート「${rateText}」：換算の見込みも出さない（レートが無いのに 0 円と見せない）`);
    assert.notEqual(e.rateParse, null);
  }
  assert.equal(evalOf(sTrip, { amountText: '10', rateText: '0.0001' }, RANGE, stale).input.rateUsed, 0.0001);
  // 記録日：期間の外・暦に無い・空は保存しない。理由が返る
  assert.equal(evalOf(t, { date: '2026-05-11' }).input, null);
  assert.deepEqual(evalOf(t, { date: '2026-05-11' }).dateCheck, { ok: false, reason: 'afterMax' });
  assert.deepEqual(evalOf(t, { date: '2026-04-30' }).dateCheck, { ok: false, reason: 'beforeMin' });
  assert.deepEqual(evalOf(t, { date: '2026-02-30' }).dateCheck, { ok: false, reason: 'invalid' });
  assert.equal(evalOf(t, { date: '' }).input, null);
  // 金額が正しくても、日付が不正なら換算の見込みだけ返る（画面の表示用。保存する値は無い）
  assert.equal(evalOf(t, { date: '2026-05-11' }).preview, 1875);
  // 金額の入力の止め方と検査で、小数の桁が同じ値（欄の入力の止め方）
  assert.equal(C.addAmountDecimals(t, planOf(t)), 2);
  assert.equal(C.addAmountDecimals(jp, planOf(jp)), 0);
  assert.equal(C.addAmountDecimals(trip({ base_currency: 'KRW' }), planOf(trip({ base_currency: 'KRW' }))), 0);
  // 通貨の組（basis）が違う `resolved` では保存する値を作らない（INV-22。別の旅行の `resolved` を渡す誤り）
  const other = trip({ base_currency: 'EUR' });
  const e = C.evaluateAddForm({ trip: other, plan: planOf(t), range: RANGE, fields: fields() });
  assert.equal(e.input, null);
});

// ─── 保存の結果と、断られた時の文 ─────────────────────────────────────────────────

class FakeHomeChanged extends Error {
  constructor(reason) {
    super(`trip home currency check failed: ${reason}`);
    this.code = 'trip_home_changed';
    this.reason = reason;
  }
}

test('B6-9 保存の結果：保存した・実行中・止めた理由 3 つ・旅行が見つからない・基準通貨の食い違い・その他。文のキーは辞書にあり、理由ごとに別', () => {
  assert.deepEqual(C.outcomeOfSaveResult({ blocked: false }), { kind: 'saved' });
  assert.deepEqual(C.outcomeOfSaveResult({ blocked: false, busy: false }), { kind: 'saved' });
  assert.deepEqual(C.outcomeOfSaveResult({ blocked: false, busy: true }), { kind: 'busy' });
  for (const reason of ['readOnly', 'unreadable', 'limit']) assert.deepEqual(C.outcomeOfSaveResult({ blocked: true, reason }), { kind: 'refused', reason });
  assert.deepEqual(C.outcomeOfSaveError(new FakeHomeChanged('changed')), { kind: 'failed', reason: 'changed' });
  assert.deepEqual(C.outcomeOfSaveError(new FakeHomeChanged('missing')), { kind: 'failed', reason: 'missing' });
  for (const other of [new Error('x'), null, undefined, 'x', 42, {}, { code: 'trip_home_changed' }, { code: 'trip_home_changed', reason: 'zzz' }, { code: 'other', reason: 'missing' }]) {
    assert.deepEqual(C.outcomeOfSaveError(other), { kind: 'failed', reason: 'other' }, String(other));
  }
  // 文のキー：保存した時だけ文なし。実行中（busy）は知らせる（通しの独立監査 小-1：保存が返らないまま画面を離れると、次の保存が無言で効かなくなる）
  assert.equal(C.addOutcomeMessageKey({ kind: 'saved' }), null);
  assert.equal(C.addOutcomeMessageKey({ kind: 'busy' }), 'tripRecordAdd.blocked.busy');
  const keyOf = (o) => C.addOutcomeMessageKey(o);
  assert.equal(keyOf({ kind: 'refused', reason: 'readOnly' }), 'tripRecordAdd.blocked.readOnly');
  assert.equal(keyOf({ kind: 'refused', reason: 'unreadable' }), 'tripRecordAdd.blocked.unreadable');
  assert.equal(keyOf({ kind: 'refused', reason: 'limit' }), 'saveLimit.title');
  assert.equal(keyOf({ kind: 'failed', reason: 'missing' }), 'tripRecordAdd.blocked.missing');
  assert.equal(keyOf({ kind: 'failed', reason: 'changed' }), 'homeCurrency.saveBlocked');
  assert.equal(keyOf({ kind: 'failed', reason: 'other' }), 'converter.alert.saveFailed.body');
  assert.equal(C.ADD_FAILED_TITLE_KEY, 'converter.alert.saveFailed.title');
  const keys = [
    ['refused', 'readOnly'], ['refused', 'unreadable'], ['refused', 'limit'], ['failed', 'missing'], ['failed', 'changed'], ['failed', 'other'], ['busy', undefined],
  ].map(([kind, reason]) => keyOf({ kind, reason }));
  assert.equal(new Set(keys).size, keys.length, '7つの場合の文のキーは、すべて別');
  // 13言語すべてに、文のキーがあり、空でない（辞書の検査が補間名・形を見る）
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const key of [...keys, C.ADD_FAILED_TITLE_KEY, 'tripRecordAdd.notAllowed', 'tripRecordAdd.button', 'nav.tripRecordAdd']) {
      assert.equal(typeof dict[key] === 'string' && dict[key].length > 0, true, `${lang}: ${key}`);
    }
  }
  // 日本語の文：3つの止めた理由と「見つからない」は、利用者が違いを読み分けられる別の文
  const ja = DICTIONARIES.ja;
  assert.match(ja['tripRecordAdd.blocked.readOnly'], /無料版/);
  assert.match(ja['tripRecordAdd.blocked.unreadable'], /確かめられなかった/);
  assert.match(ja['tripRecordAdd.blocked.missing'], /見つからない/);
  assert.match(ja['tripRecordAdd.blocked.busy'], /別の保存がまだ終わっていない/);
  assert.match(ja['tripRecordAdd.blocked.busy'], /保存しませんでした/);
});

test('B6-10 書き込み後の再読み込みの失敗は握る（投げない）。成功した時は警告を出さない', async () => {
  const warns = [];
  let reloads = 0;
  await C.reloadQuietly(async () => { reloads += 1; }, (m) => warns.push(m));
  assert.equal(reloads, 1);
  assert.deepEqual(warns, []);
  // 失敗（reject）：投げない・警告は1行で、値・旅行の情報を含まない
  await C.reloadQuietly(async () => { throw new Error('secret 12345 トリップ名'); }, (m) => warns.push(m));
  assert.equal(warns.length, 1);
  assert.equal(/12345|secret|トリップ/.test(warns[0]), false);
  // 同期で投げる関数も握る
  await C.reloadQuietly(() => { throw new Error('sync'); }, (m) => warns.push(m));
  assert.equal(warns.length, 2);
});

test('B6-12 入力したまま戻る時の確認：何も入力していなければ確認しない。金額・メモ・カテゴリー・購入済み・写真・記録日・この記録だけのレートのどれかが開いた時と違えば確認する', () => {
  const initial = { rateText: '', date: '2026-05-10' };
  const base = { amountText: '', rateText: '', memo: '', category: null, isPurchased: false, date: '2026-05-10' };
  const draft = (fields = {}, photoUri = null, init = initial) => C.hasAddDraft({ fields: { ...base, ...fields }, photoUri, initial: init });
  assert.equal(draft(), false, '開いた直後（何も入力していない）');
  assert.equal(draft({ amountText: '1' }), true, '金額');
  assert.equal(draft({ amountText: '0' }), true, '金額（0 も入力）');
  assert.equal(draft({ memo: 'a' }), true, 'メモ');
  assert.equal(draft({ memo: ' ' }), true, '空白だけのメモも入力と数える（item-edit の未保存の判定と同じ厳しさ）');
  assert.equal(draft({ category: 'souvenir' }), true, 'カテゴリー');
  assert.equal(draft({ isPurchased: true }), true, '購入済み');
  assert.equal(draft({}, 'file:///photos/1.jpg'), true, '写真');
  assert.equal(draft({ date: '2026-05-09' }), true, '記録日が開いた時の既定と違う');
  assert.equal(draft({ date: '' }), true, '記録日を空にした');
  assert.equal(draft({ rateText: '151.5' }), true, 'この記録だけのレート（初期値が空）');
  // この記録だけのレートに初期値（旅行の最後の自動の値）がある旅行：そのままなら入力なし・変えたら入力あり
  const withInit = { rateText: '152.5', date: '2026-05-10' };
  assert.equal(draft({ rateText: '152.5' }, null, withInit), false, '初期値のまま');
  assert.equal(draft({ rateText: '151' }, null, withInit), true, '初期値から変えた');
  assert.equal(draft({ rateText: '' }, null, withInit), true, '初期値を消した');
  // 開いた時の日付が空（範囲が決まらない旅行）：空のままなら入力なし
  assert.equal(draft({ date: '' }, null, { rateText: '', date: '' }), false);
  // 入力して元の値へ戻せば、入力なしへ戻る（開いた時との比較）
  assert.equal(draft({ amountText: '' }), false);
  // 全部入れても1つの真偽（複数の違いで二重に数えない）
  assert.equal(draft({ amountText: '1', memo: 'a', category: 'souvenir', isPurchased: true, date: '2026-05-01', rateText: '9' }, 'x'), true);
});

test('B6-11 核は使用中の旅行・store・DB・為替・旅行の行の書き込みを知らない（静的）。判断はここに置く', () => {
  const imports = [...CORE_SRC.matchAll(/^import[^;]*from '([^']+)';/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, [
    '@/config/categories', '@/config/limits', '@/constants/currencies', '@/db/queries/history-entry-date-core', '@/db/queries/history-save-flow', '@/i18n', '@/lib/fx/trip-rate-core',
    '@/lib/proplus/opened-trip-core', '@/lib/proplus/trip-names-core', '@/lib/trip-records-entry-core', '@/utils/decimal-input', '@/utils/format', '@/utils/save-values-core',
  ].sort());
  // 値を import するのは純粋な物だけ（保存の流れ・DB の関数は型だけ）
  assert.match(CORE_SRC, /import type \{ HistorySaveToTripInput, HistorySaveToTripResult \} from '@\/db\/queries\/history-save-flow';/);
  // 非同期は reloadQuietly の1か所だけ（保存の流れ・DB へは触れない）
  assert.equal([...CORE_SRC.matchAll(/\bawait\b/g)].length, 1);
  assert.equal([...CORE_SRC.matchAll(/\basync\b/g)].length, 1);
  for (const bad of ['activeTrip', 'setActiveTrip', 'useTrips', 'useTripStore', 'restoreTrip', 'editTrip', 'setTripAutoRate', 'confirmTripAutoRate', 'UPDATE trips', 'db.', 'manual_rate', 'use-fx', 'fx-actions']) {
    assert.equal(CORE_SRC.includes(bad), false, `core: ${bad}`);
  }
  // 出す・出さないの判断は B4 の核の1つ（`tripRecordsEntry`）。ここで Pro・終了を自分で比べない
  assert.equal([...CORE_SRC.matchAll(/\btripRecordsEntry\(/g)].length, 1);
  assert.match(CORE_SRC, /tripRecordsEntry\(\{ access: 'hidden', tripId: trip\.id, ended: isEndedTrip\(trip\.archived_at\), readOnly, isPro: args\.isPro \}\)/);
  assert.match(CORE_SRC, /return entry\.canAddRecord \? \{ kind: 'ready', trip \} : \{ kind: 'notAllowed' \};/);
});
