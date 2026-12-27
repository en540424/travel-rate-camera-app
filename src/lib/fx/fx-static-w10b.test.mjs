/**
 * W-10b：旅行の画面（`trip-edit.tsx`・`rate-setup.tsx`）と、その為替の入口の hook（`use-fx-trip-screen.ts`）の静的な検査（検品の線 5・辞書）。
 *
 *  1. 画面・hook は `fx-storage-core`・`fx-service`・`fx-storage`・`use-fx-deps*`・`fx-trip-access`・`fx-actions-core` を**型でも**取り込まない（`SCREEN_FORBIDDEN`）。
 *     検査は合成の違反（型だけの import・再 export を含む）でも見つけられることを確かめる（感度）。実際のソースには違反が無い
 *  2. 画面・hook が `io`・`KvIo`・`createFxStorage`・`createDeviceFxStorage` を作らない。置き場は `useFxActions()`・`useFx()` の中（`useFxDeps()`）だけ
 *  3. 画面は旅行の為替の書き込み（`setTripAutoRate`・`confirmTripAutoRate`・`setActiveTripAutoRate`）を持たない。hook は `manual_rate` を読まない（INV-12）
 *  4. 画面・hook が取り込む `@/lib/fx/` は、純粋な核の 2 つ（`fx-screen-core`・`fx-trip-screen-core`）と型だけの `fx-snapshot-core`・`trip-rate-core`
 *  5. 辞書：画面が出す為替の文のキー（`FX_TRIP_SCREEN_KEYS`）は、13 言語に同じ形で入っている。為替の設定・同意の画面の文は含まない（W-10c）
 *  W-10b2（検品の指摘）の追加：
 *  6. `use-fx-trip-screen` を取り込めるのは `app/trip-edit.tsx`・`app/rate-setup.tsx` だけ（経由で `use-fx`・`use-fx-actions` の守りを抜けない：中-4・U1）
 *  7. 辞書の同じ言語の中で、別の操作の文が同じ訳にならない（N57）
 *  8. `use-trips.native.ts`・`use-trips.ts` が確認の「使う」に条件つきの書き込み（`confirmTripAutoRate`）を渡す（N58・N59）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import * as KIT from './fx-static-kit.test.mjs';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);

const SRC = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FILES = { 'app/trip-edit.tsx': SRC('app/trip-edit.tsx'), 'app/rate-setup.tsx': SRC('app/rate-setup.tsx'), 'hooks/use-fx-trip-screen.ts': SRC('hooks/use-fx-trip-screen.ts') };
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const CODE = Object.fromEntries(Object.entries(FILES).map(([k, v]) => [k, stripComments(v)]));

test('1 SCREEN_FORBIDDEN は2つの画面と hook に効く（合成の違反：値・型だけ・再 export のどれも見つける）', () => {
  const targets = ['lib/fx/fx-storage-core', 'lib/fx/fx-service', 'lib/fx/fx-storage', 'hooks/use-fx-deps', 'db/queries/fx-trip-access', 'lib/fx/fx-actions-core'];
  equal(KIT.SCREEN_FORBIDDEN.length, targets.length);
  for (const t of targets) ok(KIT.SCREEN_FORBIDDEN.includes(t), t);
  let checked = 0;
  for (const file of Object.keys(FILES)) {
    for (const t of targets) {
      for (const stmt of [`import { a } from '@/${t}';`, `import type { A } from '@/${t}';`, `export type { A } from '@/${t}';`]) {
        const out = KIT.analyze(new Map([[file, stmt], [`${t}.ts`, 'export const a = 1;']]));
        ok(out.some((m) => m.includes('画面：') && m.includes(t)), `${file} が ${t}（${stmt}）を取り込んでも見つからない：${JSON.stringify(out)}`);
        checked += 1;
      }
    }
  }
  ok(checked === 3 * 6 * 3);
});

test('1b 実際のソースに違反が無い：画面2つ・hook を含む src 全体を検査して、画面・hook の行が出ない', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const { join, relative, sep } = await import('node:path');
  const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const map = new Map();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { if (name !== 'node_modules') walk(full); } else if (/\.(ts|tsx|mjs|js|jsx|cjs)$/.test(name)) map.set(relative(root, full).split(sep).join('/'), readFileSync(full, 'utf8'));
    }
  };
  walk(root);
  for (const f of Object.keys(FILES)) ok(map.has(f), f);
  const out = KIT.analyze(map);
  deepEqual(out.filter((m) => Object.keys(FILES).some((f) => m.includes(f))), []);
  deepEqual(out, [], '全体にも違反は無い');
});

test('2 画面・hook は io・KvIo・createFxStorage・createDeviceFxStorage を作らない・名前に出さない', () => {
  for (const [f, code] of Object.entries(CODE)) {
    ok(!/\bcreateFxStorage\b|\bcreateDeviceFxStorage\b|\bKvIo\b|\bkvIo\b|\bFxStorage\b|\bnew\s+KvIo\b|\buseFxDeps\b|\bcreateFxServiceDeps\b/.test(code), `${f}：置き場・依存を作らない`);
    ok(!/\bio\s*[:=]|\bio\./.test(code.replace(/\bpositio\w*|\bradio\w*/g, '')), `${f}：io を持たない`);
    ok(!/(^|[^\w.])fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(code), `${f}：通信しない（fetch の呼び出しは無い）`);
  }
});

test('3 画面は旅行の為替の書き込み（setTripAutoRate・confirmTripAutoRate・setActiveTripAutoRate）を持たず、hook は manual_rate を読まない。画面の manual_rate は渡すための1文だけ', () => {
  for (const f of ['app/trip-edit.tsx', 'app/rate-setup.tsx']) {
    ok(!/setTripAutoRate|confirmTripAutoRate|setActiveTripAutoRate|saveConsent|revokeConsent/.test(CODE[f]), f);
  }
  ok(!/manual_rate|manualRate\s*\./.test(CODE['hooks/use-fx-trip-screen.ts'].replace(/manualRate/g, 'MR')), 'hook は manual_rate を読まない（画面が manualRate として渡す）');
  ok(!/setTripAutoRate|confirmTripAutoRate\b|setActiveTripAutoRate/.test(CODE['hooks/use-fx-trip-screen.ts'].replace(/ops\.|decideConfirm/g, '')), 'hook は書き込みの関数を呼ばない（確認は actions.decideConfirm）');
});

test('4 画面・hook が取り込む @/lib/fx/ は純粋な核（fx-screen-core・fx-trip-screen-core）と型だけの部品に限る', () => {
  const allowedValue = new Set(['@/lib/fx/fx-screen-core', '@/lib/fx/fx-trip-screen-core']);
  const allowedType = new Set(['@/lib/fx/fx-snapshot-core', '@/lib/fx/trip-rate-core']);
  for (const [f, text] of Object.entries(FILES)) {
    for (const m of text.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'(@\/lib\/fx\/[^']+)';/gms)) {
      const isType = m[1] !== undefined;
      ok(allowedValue.has(m[2]) || (isType && allowedType.has(m[2])), `${f}：${m[2]}${isType ? '（型）' : ''}`);
    }
  }
  const hookImports = [...FILES['hooks/use-fx-trip-screen.ts'].matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  for (const spec of hookImports) {
    ok(['react', 'react-native', '@/constants/currencies', '@/hooks/use-fx', '@/hooks/use-fx-actions', '@/lib/fx/fx-screen-core', '@/lib/fx/fx-trip-screen-core', '@/lib/fx/fx-snapshot-core', '@/lib/fx/trip-rate-core', '@/utils/home-currency-core', '@/stores/fx-store'].includes(spec), `hook の import ${spec}`);
  }
});

test('5 辞書（GX-14 で作成画面の 4 キー＋独立検品の直しの 2 キーで旅行の画面は 74）：FX_TRIP_SCREEN_KEYS（旅行の画面）と FX_SETTINGS_SCREEN_KEYS（同意・設定の画面。W-10c）は13言語に同じ形で入っていて、2つを合わせた物が ja の fx.* と一致する（重なりなし）', async () => {
  const { FX_TRIP_SCREEN_KEYS } = await import('./fx-trip-screen-core.ts');
  const { FX_SETTINGS_SCREEN_KEYS } = await import('./fx-settings-screen-core.ts');
  const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
  const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
  equal(new Set(FX_TRIP_SCREEN_KEYS).size, FX_TRIP_SCREEN_KEYS.length, '重複なし');
  // 54（W-10b）＋7（W-10b2：自動の旅行の「再取得」5・L の変更の注 2）＋4（W-10c：再取得の間隔の時刻なしの文・反映できなかった本文・取り直せなかった古い値の1行・同意の画面への入口）＋2（PX-05 の検品の小：入口が出せない時の古い値の文・旅行の内容は書けてレートだけ書けなかった文）
  // ＋1（H-X87：返ってきた値が古い時の文）
  equal(FX_TRIP_SCREEN_KEYS.length, 74);
  // W-10c：同意の画面・為替の設定の画面の文（同意 11・使い方の限り 1・設定 17・プランの文 1・定期更新を明示的に選ばせる文 3）
  equal(new Set(FX_SETTINGS_SCREEN_KEYS).size, FX_SETTINGS_SCREEN_KEYS.length, '重複なし');
  equal(FX_SETTINGS_SCREEN_KEYS.length, 35);
  const all = [...FX_TRIP_SCREEN_KEYS, ...FX_SETTINGS_SCREEN_KEYS];
  equal(new Set(all).size, all.length, '2つの一覧に重なりが無い');
  const jaFx = Object.keys(DICTIONARIES.ja).filter((k) => k.startsWith('fx.')).sort();
  deepEqual(jaFx, [...all].sort(), 'ja の fx.* は画面が出す文のキーだけ');
  equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) {
    for (const k of all) {
      ok(k in DICTIONARIES[lang], `${lang} に ${k} が無い`);
      equal(typeof DICTIONARIES[lang][k], typeof DICTIONARIES.ja[k], `${lang} ${k}：形`);
    }
  }
  // 旅行の画面の一覧に、同意・設定の画面の文を混ぜない（`fx.consent.open` は旅行の画面から同意の画面へ進む入口なので旅行の画面の側）
  ok(!FX_TRIP_SCREEN_KEYS.some((k) => /^fx\.(consent|settings)\./.test(k) && k !== 'fx.consent.open'), '旅行の画面の一覧に同意・設定の文を混ぜない');
});

test('5b 画面が出す文のキーは、FX_TRIP_SCREEN_KEYS の中だけ（画面・hook の FX_KEYS の使い方が辞書の外へ出ない）', async () => {
  const { FX_TRIP_SCREEN_KEYS } = await import('./fx-trip-screen-core.ts');
  const { FX_KEYS } = await import('./fx-screen-core.ts');
  const keyByName = FX_KEYS;
  const used = new Set();
  for (const code of Object.values(CODE)) for (const m of code.matchAll(/FX_KEYS\.(\w+)/g)) used.add(m[1]);
  ok(used.size > 5, '使っている');
  for (const name of used) {
    ok(name in keyByName, `FX_KEYS.${name} が無い`);
    ok(FX_TRIP_SCREEN_KEYS.includes(keyByName[name]), `FX_KEYS.${name}（${keyByName[name]}）が辞書の対象に入っていない`);
  }
});

test('5c 画面が実際に出しうるキー：画面の核（確認・保存の結果・出所の行・「自動にする」の準備・入口・L の変更・R3）を全部の組で動かして、返ったキーが全部 FX_TRIP_SCREEN_KEYS（＝13言語の辞書）の中にある', async () => {
  const { FX_TRIP_SCREEN_KEYS, describeSwitchEntry, planSwitchPrepared, describeProvenanceLines, describeTripEditAuto, fetchStatusAfterRun } = await import('./fx-trip-screen-core.ts');
  const S = await import('./fx-screen-core.ts');
  const CLOCK = await import('./trip-rate-clock-core.ts');
  const { autoTripRow, tripRow, snapshot } = await import('../../../tools/test-helpers/screen-env-w10b.mjs');
  const keys = new Set();
  const collect = (v) => {
    if (typeof v === 'string') { if (v.startsWith('fx.')) keys.add(v); } else if (Array.isArray(v)) v.forEach(collect);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(collect);
  };
  const NOW = new Date();
  // 保存の結果・確認の結果
  for (const o of [null, { ok: true }, ...['not_found', 'auto_trip_rate_locked', 'not_applied', 'invalid_auto_rate'].map((reason) => ({ ok: false, reason }))]) collect(S.describeEditOutcome(o));
  for (const o of [{ ok: true, applied: true }, { ok: true, applied: false }, ...['no_pending', 'changed', 'not_allowed', 'unusable', 'invalid_value', 'write_error'].map((reason) => ({ ok: false, reason }))]) collect(S.describeConfirmOutcome(o));
  for (const reason of ['surge', 'implausible']) {
    for (const plan of ['free', 'pro', 'pro_plus']) {
      for (const consent of ['none', 'present', 'old_version']) {
        collect(S.describeConfirm({ kind: 'confirm', tripId: 1, reason, previousRate: reason === 'surge' ? 150 : null, guideRate: 150, value: { rate: 170, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: NOW.toISOString() } }, { plan, consent, device: 'native', now: NOW, activeTripId: 1 }));
      }
    }
  }
  collect(S.describeLocalChange({ newLocal: 'EUR', home: 'JPY' }));
  collect(S.describeLocalChange({ newLocal: 'JPY', home: 'JPY' }));
  // R3・出所の行
  const DAY = 86400e3;
  for (const ageDays of [0, 1, 6, 8, 13, 15, 40, -1]) {
    for (const provider of ['frankfurter', 'ecb', 'mock', 'unknown-x']) {
      for (const staleConfirmed of [false, true]) {
        for (const over of [{}, { manual_rate: 150 }, { auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }]) {
          const trip = autoTripRow({ auto_rate_provider: provider, auto_rate_fetched_at: new Date(NOW.getTime() - ageDays * DAY).toISOString(), ...over });
          const resolved = CLOCK.resolveForRender(trip, NOW, staleConfirmed);
          for (const lastFailure of [null, { error: 'network', at: NOW.toISOString() }]) collect(describeProvenanceLines(resolved, { now: NOW, staleConfirmed, lastFailure }).lines); // 画面が出すのは lines だけ（view は判断の材料で、描かない）
          for (const plan of ['free', 'pro', 'pro_plus']) for (const consent of ['none', 'present', 'old_version']) collect(S.describeMixedBanner(resolved, { plan, consent, device: 'native' }));
        }
      }
    }
  }
  for (const trip of [tripRow(), autoTripRow(), tripRow({ base_currency: 'JPY' })]) for (const isActive of [true, false]) collect(describeTripEditAuto({ enabled: true, trip, isActive }));
  // 「自動にする」の入口・準備
  for (const trip of [tripRow(), autoTripRow(), tripRow({ base_currency: 'JPY' }), tripRow({ archived_at: '2026-12-02 00:00:00' }), null]) {
    for (const plan of ['free', 'pro', 'pro_plus']) {
      for (const consent of ['none', 'present', 'old_version']) {
        for (const device of ['native', 'web_production', 'web_dev']) for (const allowAutoRow of [false, true]) collect(describeSwitchEntry({ enabled: true, loaded: true, busy: false, trip, plan, consent, device, manualRate: 150, allowAutoRow }));
        for (const device of ['native', 'web_production']) {
          for (const fetch of ['value', 'failed', 'fetching']) {
            for (const value of [null, { status: 'no_pair' }, { status: 'unusable' }, S.pairValueForCreate(snapshot(), 'USD', 'JPY', NOW), S.pairValueForCreate(snapshot({ suspect: ['USD'] }), 'USD', 'JPY', NOW), S.pairValueForCreate(snapshot({ rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 1500, date: '2026-12-03' } } }), 'USD', 'JPY', NOW)]) {
              const flow = S.describeCreateFlow({ plan, consent, device, fetch, value });
              for (const previousManualRate of [null, 150]) collect(planSwitchPrepared({ flow, value, previousManualRate, local: 'USD', home: 'JPY' }));
            }
          }
        }
      }
    }
  }
  for (const st of ['fetched', 'skipped', 'failed', 'error']) collect(fetchStatusAfterRun(st, true));
  // W-10b2：自動の旅行の「再取得」の入口・結果の文・編集の1行・L の変更の注・確認の文
  const T = await import('./fx-trip-screen-core.ts');
  const SNAP = { provider: 'frankfurter', fetchedAt: NOW.toISOString(), receivedAt: NOW.toISOString() };
  for (const trip of [tripRow(), autoTripRow(), autoTripRow({ manual_rate: 150 }), tripRow({ archived_at: '2026-12-02 00:00:00' }), null]) {
    for (const plan of ['free', 'pro', 'pro_plus']) {
      for (const consent of ['none', 'present', 'old_version']) {
        for (const device of ['native', 'web_production', 'web_dev']) {
          for (const busy of [false, true]) {
            for (const snapshotInfo of [null, SNAP, { ...SNAP, receivedAt: new Date(NOW.getTime() - 3 * 3600e3).toISOString() }]) {
              for (const lastAttemptAt of [null, NOW.toISOString(), new Date(NOW.getTime() - 3 * 3600e3).toISOString()]) {
                const e = T.describeRefetchEntry({ enabled: true, loaded: true, busy, trip, plan, consent, device, snapshot: snapshotInfo, lastAttemptAt, now: NOW });
                collect(e.label);
                collect(e.hint);
              }
            }
          }
        }
      }
    }
  }
  const DUMMY_STATE = { lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null };
  const DUMMY_SNAP = { schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: NOW.toISOString(), receivedAt: NOW.toISOString(), rates: { USD: { rate: 1, date: '2026-12-03' } }, suspect: [] };
  const VALUE = { rate: 170, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: NOW.toISOString() };
  const fetchedWith = (tripUpdate) => ({ status: 'fetched', snapshot: DUMMY_SNAP, snapshotSaved: true, snapshotOutdated: false, state: DUMMY_STATE, stateSaved: true, tripUpdate, updatedTripIds: [] });
  const runResults = [
    fetchedWith({ kind: 'applied', tripId: 1 }),
    ...['no_active_trip', 'not_auto', 'no_pair', 'invalid_value', 'not_newer', 'trip_changed', 'snapshot_unusable'].map((reason) => fetchedWith({ kind: 'skipped', reason, tripId: 1 })),
    fetchedWith({ kind: 'confirm', tripId: 1, value: VALUE, previousRate: 150, reason: 'surge', guideRate: null }),
    ...['not_applied', 'write_error', 'invalid_auto_rate'].map((reason) => fetchedWith({ kind: 'failed', tripId: 1, reason })),
    ...['network', 'timeout', 'http', 'invalid', 'unconfigured'].map((error) => ({ status: 'failed', error, state: DUMMY_STATE, stateSaved: true })),
    { status: 'error' },
    ...['consent', 'tier', 'not_due', 'platform', 'storage'].map((reason) => ({ status: 'skipped', reason })),
    { status: 'skipped', reason: 'not_due', stored: { snapshot: DUMMY_SNAP, tripUpdate: { kind: 'applied', tripId: 1 }, updatedTripIds: [1] } },
  ];
  for (const r of runResults) collect(T.describeRefetchNotice(S.readRefreshResult('manual', r)));
  for (const local of ['USD', 'EUR', 'JPY']) for (const mixed of [false, true]) collect(T.describeEditSummary({ local, home: 'JPY', mixed }));
  for (const key of [null, S.FX_KEYS.editLocalChangeRefetch, S.FX_KEYS.editToDomestic]) for (const willBeActive of [false, true]) collect(T.describeLocalChangeNotice(key, willBeActive));
  collect(T.describeConfirmSentence({ sentenceKey: S.FX_KEYS.confirmSurge, values: { local: 'USD', next: 166.66666666666666, home: 'JPY' } }));
  for (const trip of [tripRow(), autoTripRow(), autoTripRow({ manual_rate: 150 })]) for (const isActive of [true, false]) collect(T.describeTripEditAuto({ enabled: true, trip, isActive, manualRate: trip.manual_rate }));
  ok(keys.size > 30, `集めたキー ${keys.size}`);
  const allowed = new Set(FX_TRIP_SCREEN_KEYS);
  const outside = [...keys].filter((k) => !allowed.has(k));
  deepEqual(outside, [], `画面が出しうるのに辞書の対象に入っていないキー：${outside.join(' ')}`);
  const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
  for (const k of keys) ok(k in DICTIONARIES.ja && k in DICTIONARIES.en, k);
});


/* ───────────── W-10b2（検品の指摘） ───────────── */

test('6 use-fx-trip-screen を取り込めるのは app/trip-edit.tsx・app/rate-setup.tsx だけ（W-10b2・中-4）：カメラ・ライブ文字・utils・ほかの hook・再 export から経由しても守りが出る。2つの画面は通る', () => {
  const base = [
    ['hooks/use-fx.ts', 'export const useFx = 1;'],
    ['hooks/use-fx-actions.ts', 'export const useFxActions = 1;'],
    ['hooks/use-fx-trip-screen.ts', "import { useFx } from '@/hooks/use-fx';\nimport { useFxActions } from '@/hooks/use-fx-actions';\nexport const useFxTripScreen = 1;"],
  ];
  const IMPORT = "import { useFxTripScreen } from '@/hooks/use-fx-trip-screen';";
  for (const [file, stmt] of [
    ['components/camera/x.tsx', IMPORT],
    ['components/live-text/x.tsx', IMPORT],
    ['components/domain/x.tsx', IMPORT],
    ['utils/x.ts', IMPORT],
    ['hooks/use-other.ts', "export { useFxTripScreen } from '@/hooks/use-fx-trip-screen';"],
    ['app/trip-list.tsx', IMPORT],
    ['lib/x.ts', IMPORT],
  ]) {
    const out = KIT.analyze(new Map([...base, [file, stmt]]));
    ok(out.some((l) => l.startsWith('守り：') && l.includes(file) && l.includes('hooks/use-fx-trip-screen')), `${file}：守りが出る ${JSON.stringify(out)}`);
  }
  for (const file of ['app/trip-edit.tsx', 'app/rate-setup.tsx']) deepEqual(KIT.analyze(new Map([...base, [file, IMPORT]])), [], `${file} は取り込める`);
  // 型だけの取り込みは値の取り込みではない（守りの対象外）
  deepEqual(KIT.analyze(new Map([...base, ['utils/x.ts', "import type { FxTripScreen } from '@/hooks/use-fx-trip-screen';"]])), []);
  // 一覧の固定（許すのは2つの画面だけ）
  deepEqual(KIT.GUARDS['hooks/use-fx-trip-screen'], ['app/trip-edit', 'app/rate-setup']);
});

test('7 辞書：同じ言語の中で、別の操作の文が同じ訳にならない（確認の使う・今のまま・手動・閉じる／自動にする・手動に切り替える／自動に戻す・手動のまま使う／再取得・取得中）', async () => {
  const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
  const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
  const GROUPS = [
    ['fx.confirm.useNew', 'fx.confirm.keep', 'fx.confirm.manual', 'fx.confirm.dismiss'],
    ['fx.switch.toAutoButton', 'fx.switch.toManualButton'],
    ['fx.mixed.backToAuto', 'fx.mixed.keepManual'],
    ['fx.refetch.button', 'fx.refetch.fetching'],
    ['fx.result.updated', 'fx.result.noUpdate'],
    ['fx.edit.localChangeRefetch', 'fx.edit.localChangeLater', 'fx.edit.localNotApplied'],
    // W-10c：同意の画面・為替の設定の画面（並んで出る別の操作・別の失敗の文が同じ訳にならない）
    ['fx.consent.accept', 'fx.consent.decline', 'fx.consent.open'],
    ['fx.settings.autoFetch', 'fx.settings.revoke', 'fx.settings.periodic'],
    ['fx.consent.saveFailed', 'fx.consent.revokeFailed', 'fx.consent.periodicSaveFailed'],
    ['fx.consent.already', 'fx.consent.mayApplyLater'],
    ['fx.settings.periodicProPlusOnly', 'fx.settings.periodicUnset'],
    ['fx.settings.status.ok', 'fx.settings.status.failed', 'fx.settings.status.none'],
    ['fx.refetch.wait', 'fx.refetch.waitGeneric'],
    ['fx.settings.lastFetch', 'fx.settings.nextAuto'],
  ];
  for (const lang of APP_LANGUAGES) {
    for (const group of GROUPS) {
      const texts = group.map((k) => JSON.stringify(DICTIONARIES[lang][k]));
      equal(new Set(texts).size, texts.length, `${lang}：${group.join(' / ')} が同じ訳になっている`);
    }
  }
});

test('8 配線：use-trips.native.ts・use-trips.ts は確認の「使う」に条件つきの書き込み（confirmTripAutoRate）を渡す。条件なしの setTripAutoRate を渡さない（W-10b2・中-7）', () => {
  for (const rel of ['hooks/use-trips.native.ts', 'hooks/use-trips.ts']) {
    const code = stripComments(SRC(rel));
    ok(code.includes('confirmTripAutoRate: tripOps.confirmTripAutoRate,'), `${rel}：confirmTripAutoRate の配線`);
    ok(!/confirmTripAutoRate\s*:\s*tripOps\.(?!confirmTripAutoRate\b)/.test(code), `${rel}：別の書き込みを渡さない`);
    ok(!/setTripAutoRate\s*:/.test(code) || /setTripAutoRate\s*:\s*tripOps\.setTripAutoRate/.test(code), `${rel}：setTripAutoRate は自分の名前で渡す`);
  }
});
