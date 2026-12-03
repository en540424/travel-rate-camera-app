/**
 * W-09：通信しない契機（INV-09・合格の線 2）。設計書 §4-9 の表の全組を、`fx-service` の経由で（偽の `fetch` の回数で）確かめる。
 * 期待は、`shouldFetch` を呼ばず、ここに**独立に書いた表**（§4-9）から作る：
 *   create・manual … Pro 以上・同意あり・キャッシュ（`receivedAt`）から1時間以上・最後の試みから60秒以上
 *   launch・foreground … Pro+・同意あり・定期更新 on・使用中の旅行が自動・最後の成功から12時間以上・`nextAutoAttemptAt` を過ぎた
 *   換算・保存・OCR・表示・カメラ … 契機が無い（`fx-service` に渡せる契機の型に入れず、`shouldFetch` も偽）
 * プラン 3 × 同意 6 × 契機 4 × 定期更新 2 × 使用中の旅行 3 × 間隔の境目 12 の全組。通信しない組では kv への書き込みも DB への書き込みも0。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import { HOUR, NOW, SCH, SVC, autoTrip, autoVal, countWrites, fakeFetch, iso, makeDeps, manualTrip, memoryKv, newV8, settingsJson } from './fx-w09-kit.test.mjs';

const TIERS = ['free', 'pro', 'pro_plus'];
const TRIGGERS = ['create', 'manual', 'launch', 'foreground'];
const MIN = 60_000;
const ms = NOW.getTime();

const CONSENTS = [
  ['同意なし（設定なし）', null, false],
  ['同意なし（consent: null）', JSON.stringify({ consent: null, periodicUpdate: true }), false],
  ['同意の版が 0', JSON.stringify({ consent: { version: 0, acceptedAt: '2026-12-01T00:00:00.000Z' }, periodicUpdate: true }), false],
  ['同意の形が壊れている（acceptedAt）', JSON.stringify({ consent: { version: 1, acceptedAt: 'x' }, periodicUpdate: true }), false],
  ['設定が壊れた JSON', '{', false],
  ['同意あり', settingsJson({ periodicUpdate: true }), true],
];

/** 間隔の境目（最後の試み・最後の成功・キャッシュの receivedAt・次の自動の試み）。ちょうどは通す側（`elapsedAtLeast` は以上） */
const TIMINGS = [
  ['何も無い（初回）', {}],
  ['キャッシュ 59分59.999秒前', { cacheAgo: HOUR - 1 }],
  ['キャッシュ ちょうど1時間前', { cacheAgo: HOUR }],
  ['最後の試み 59.999秒前', { attemptAgo: MIN - 1 }],
  ['最後の試み ちょうど60秒前', { attemptAgo: MIN }],
  ['最後の成功 11時間59分59.999秒前', { successAgo: 12 * HOUR - 1 }],
  ['最後の成功 ちょうど12時間前', { successAgo: 12 * HOUR }],
  ['次の自動 1ミリ秒後（バックオフの内側）', { nextIn: 1, successAgo: 20 * HOUR }],
  ['次の自動 ちょうど今', { nextIn: 0, successAgo: 20 * HOUR }],
  ['次の自動 1時間後・成功 20時間前', { nextIn: HOUR, successAgo: 20 * HOUR }],
  ['全部 十分前', { cacheAgo: 30 * HOUR, attemptAgo: 30 * HOUR, successAgo: 30 * HOUR }],
  ['全部 直前（1秒前）', { cacheAgo: 1000, attemptAgo: 1000, successAgo: 1000 }],
];

function kvFor(settingsRaw, t) {
  const init = {};
  if (settingsRaw !== null) init.fx_settings_v1 = settingsRaw;
  const state = {
    lastAttemptAt: t.attemptAgo === undefined ? null : iso(ms - t.attemptAgo),
    lastSuccessAt: t.successAgo === undefined ? null : iso(ms - t.successAgo),
    lastError: null,
    consecutiveFailures: t.nextIn === undefined ? 0 : 1,
    nextAutoAttemptAt: t.nextIn === undefined ? null : iso(ms + t.nextIn),
  };
  if (Object.values(state).some((v) => v !== null && v !== 0)) init.fx_state_v1 = JSON.stringify(state);
  if (t.cacheAgo !== undefined) {
    init.fx_snapshot_v1 = JSON.stringify({
      schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(ms - t.cacheAgo), receivedAt: iso(ms - t.cacheAgo),
      rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' } }, suspect: [],
    });
  }
  return memoryKv(init);
}

/** §4-9 の表（`shouldFetch` に依らない独立の書き下し） */
function expected({ tier, consentOk, trigger, periodic, tripAuto, t }) {
  if (tier === 'free') return false;
  if (!consentOk) return false;
  const old = (ago, min) => ago === undefined || ago >= min;
  if (trigger === 'create' || trigger === 'manual') return old(t.cacheAgo, HOUR) && old(t.attemptAgo, MIN);
  // launch・foreground
  if (tier !== 'pro_plus') return false;
  if (!periodic) return false;
  if (!tripAuto) return false;
  if (!old(t.successAgo, 12 * HOUR)) return false;
  return t.nextIn === undefined || t.nextIn <= 0;
}

test('プラン × 同意 × 契機 × 定期更新 × 使用中の旅行 × 間隔の境目の全組：fetch の回数が §4-9 の表と一致する。通信しない組では kv・DB への書き込みが0', async () => {
  const dbs = {};
  const logs = {};
  for (const kind of ['auto', 'manual', 'none']) {
    const db = await newV8();
    if (kind === 'auto') await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' }));
    if (kind === 'manual') await manualTrip(db, 'USD', 'JPY', 150);
    dbs[kind] = db;
    logs[kind] = countWrites(db); // 1回だけ包む（毎回包むと入れ子が深くなる）
  }
  let combos = 0;
  let fetched = 0;
  for (const tier of TIERS) {
    for (const [consentLabel, settingsRaw, consentOk] of CONSENTS) {
      for (const trigger of TRIGGERS) {
        // 定期更新の on/off は、同意ありの設定にだけ意味がある
        for (const periodic of consentOk ? [true, false] : [true]) {
          const raw = consentOk ? settingsJson({ periodicUpdate: periodic }) : settingsRaw;
          for (const tripKind of ['auto', 'manual', 'none']) {
            for (const [timingLabel, t] of TIMINGS) {
              const label = `${tier} / ${consentLabel} / ${trigger} / 定期=${periodic} / 旅行=${tripKind} / ${timingLabel}`;
              const kv = kvFor(raw, t);
              const f = fakeFetch();
              const db = dbs[tripKind];
              const log = logs[tripKind];
              log.writes.length = 0;
              log.reads = 0;
              const deps = makeDeps({ db, kv, fetch: f });
              const before = [...kv.data.entries()];
              const r = await SVC.runFxRefresh(deps, { trigger, tier });
              const want = expected({ tier, consentOk, trigger, periodic, tripAuto: tripKind === 'auto', t });
              equal(f.calls.length, want ? 1 : 0, label);
              equal(r.status === 'fetched' || r.status === 'failed', want, label);
              if (!want) {
                // W-10a：間隔の内側（not_due）で終わった時は、通信せず端末のスナップショットを旅行へ反映してよい（`stored`）。
                // 変わったのはこの1点だけ（通信の回数・status・reason・kv の書き込み0・記録の表の書き込み0は変わらない）。
                // 旅行が書かれるのは、`stored` が付き、`applied` の時だけ（1文だけ）。それ以外の組は、今までどおり DB の書き込み0
                const { stored, ...rest } = r;
                deepEqual(rest, { status: 'skipped', reason: tier === 'free' ? 'tier' : !consentOk ? 'consent' : 'not_due' }, label);
                if (stored !== undefined) {
                  equal(r.reason, 'not_due', `${label}: stored は not_due にだけ付く`);
                  equal(tier === 'free' || !consentOk, false, `${label}: 無料版・同意なしは反映しない`);
                }
                equal(kv.sets, 0, `${label}: kv への書き込みは0`);
                deepEqual([...kv.data.entries()], before, label);
                equal(log.writes.length, stored?.tripUpdate.kind === 'applied' ? 1 : 0, `${label}: DB への書き込みは、stored が applied の時だけ1`);
                if (stored?.tripUpdate.kind === 'applied') equal(/UPDATE\s+trips/i.test(String(log.writes[0])), true, `${label}: 書くのは trips だけ`);
              }
              // 設定・プランだけで通信しないと決まる契機は、旅行（DB）を読まない
              if (consentOk && (trigger === 'launch' || trigger === 'foreground') && (tier !== 'pro_plus' || !periodic)) equal(log.reads, 0, `${label}: 旅行を読まない`);
              if (tier === 'free') equal(kv.gets, 0, `${label}: 無料版は kv も読まない`);
              combos += 1;
              if (want) fetched += 1;
            }
          }
        }
      }
    }
  }
  equal(combos > 3000, true, `全組を回した（${combos}）`);
  equal(fetched > 0, true, '通信する組も確かめた');
});

test('換算・保存・OCR・表示・カメラの契機は無い：知らない契機を渡しても通信しない（shouldFetch は偽・fx-service も通信しない）', async () => {
  for (const trigger of ['convert', 'save', 'ocr', 'display', 'camera', '', undefined, null, 'LAUNCH', 'manual ']) {
    const kv = memoryKv({ fx_settings_v1: settingsJson() });
    const f = fakeFetch();
    const db = await newV8();
    await autoTrip(db);
    const r = await SVC.runFxRefresh(makeDeps({ db, kv, fetch: f }), { trigger, tier: 'pro_plus' });
    equal(f.calls.length, 0, String(trigger));
    equal(r.status, 'skipped', String(trigger));
    equal(kv.sets, 0);
    equal(SCH.shouldFetch(trigger, { tier: 'pro_plus', settings: { consent: { version: 1, acceptedAt: iso(ms) }, periodicUpdate: true }, state: null, snapshot: null, activeTripAuto: true, now: NOW }), false);
  }
  // 契機の型は4つだけ
  deepEqual(TRIGGERS, ['create', 'manual', 'launch', 'foreground']);
});

test('プランの値が想定外（未知・null・undefined）でも通信しない（権利を与える側に倒さない）', async () => {
  for (const tier of ['enterprise', '', null, undefined, 'PRO', 'pro ']) {
    const kv = memoryKv({ fx_settings_v1: settingsJson() });
    const f = fakeFetch();
    const db = await newV8();
    await autoTrip(db);
    const r = await SVC.runFxRefresh(makeDeps({ db, kv, fetch: f }), { trigger: 'manual', tier });
    equal(f.calls.length, 0, String(tier));
    equal(r.status, 'skipped');
    equal(kv.gets + kv.sets, 0);
  }
});
