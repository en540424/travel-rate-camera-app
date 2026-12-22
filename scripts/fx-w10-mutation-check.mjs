/**
 * W-10a の変異検査：W-10a で足した規則（画面の状態の純粋関数・通信しない反映・画面の操作・静的規則）を1か所ずつ壊し、
 * W-10a の試験が落ちる（＝その規則を見張っている）ことを確かめる。W-09 の150件は `fx-w09-mutation-check.mjs` が別に持つ。
 *   node scripts/fx-w10-mutation-check.mjs            全部
 *   node scripts/fx-w10-mutation-check.mjs 3 12       番号を指定
 *   node scripts/fx-w10-mutation-check.mjs --check    from が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた。「時間切れ」「試験が走らなかった」は止まった数に入れず別に数える（W-10b2・U5：時間切れ・走らなかった物は、試験が変異を見張った証拠にならない。終了コードは、すり抜けがあれば 1・無くて未確認があれば 3）。「すり抜け」＝試験が通った。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す（CLAUDE.md の「規則を変えたら」と同じ考え方）。
 * - 動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。
 */
import './lib/mutation-cli-guard.mjs';
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = [
  'src/lib/fx/fx-stored-w10a.test.mjs',
  'src/lib/fx/fx-actions-w10a.test.mjs',
  'src/lib/fx/fx-actions-w10a2.test.mjs',
  'src/lib/fx/fx-screen-core-w10a.test.mjs',
  'src/lib/fx/fx-service-gates-w09.test.mjs',
  'src/lib/fx/fx-static-w09.test.mjs',
  'src/lib/fx/manual-rate-readers-w07.test.mjs',
  'src/hooks/use-fx-w09.test.mjs',
  'src/lib/fx/fx-storage-w10a.test.mjs',
  'src/lib/fx/fx-classify-memo-w10a.test.mjs',
  'src/lib/fx/fx-storage-w09.test.mjs',
  'src/lib/fx/fx-review-w09.test.mjs',
  'src/lib/fx/fx-service-w09.test.mjs',
  'src/lib/fx/fx-actions-w10a3.test.mjs',
  'src/hooks/use-fx-actions-w10a3.test.mjs',
];
const TIMEOUT_MS = 120_000;

const SVC = 'src/lib/fx/fx-service.ts';
const APPLY = 'src/lib/fx/fx-apply-core.ts';
const STORE = 'src/stores/fx-store.ts';
const USEFX = 'src/hooks/use-fx.ts';
const USEACT = 'src/hooks/use-fx-actions.ts';
const SCORE = 'src/lib/fx/fx-storage-core.ts';
const ACT = 'src/lib/fx/fx-actions-core.ts';
const SCREEN = 'src/lib/fx/fx-screen-core.ts';
const KIT = 'src/lib/fx/fx-static-kit.test.mjs';

/**
 * [番号の見出し, ファイル, [[from, to], …]]
 * 等しい変異（振る舞いが変わらない）と判断して入れなかった物：
 *  - Q10（メモの `lastError` を別の種類にする）：メモを使う箇所は `stateAfterFailure`（`lastError` を上書き）か `stateAfterSuccess`（`null` に戻す）だけで、メモの `lastError` は外へ見えない
 *  - Q08（メモが無い時に `attemptMs(undefined)` で比べる）：`attemptMs(undefined)` は -Infinity で、`-Infinity > x` はいつも偽＝置き場の状態が選ばれる（元と同じ）
 *  - 新中-C「前の書き込みが失敗すると列が止まる」：列に載る処理（`readRawSettings`・`write`）は内側で例外を握りつぶして boolean を返す＝列に載る Promise は拒否されない
 */
const M = [
  /* ── 通信しない反映（fx-service・fx-apply-core）：新中-A ── */
  ['契機 stored：同意を見ない', SVC, [["if (!hasFxConsent(read.settings)) return { status: 'skipped', reason: 'consent' };", "if (false) return { status: 'skipped', reason: 'consent' };"]]],
  ['契機 stored：プランを見ない', SVC, [["if (!isTierAtLeast(req.tier, 'pro')) return { status: 'skipped', reason: 'tier' };", "if (false) return { status: 'skipped', reason: 'tier' };"]]],
  ['契機 stored：Web の本番を見ない', SVC, [["async function executeStored(deps: FxServiceDeps, req: { tier: FxRunRequest['tier'] }): Promise<FxRunResult> {\n  if (deps.available !== undefined && !deps.available()) return { status: 'skipped', reason: 'platform' };", "async function executeStored(deps: FxServiceDeps, req: { tier: FxRunRequest['tier'] }): Promise<FxRunResult> {\n  if (false) return { status: 'skipped', reason: 'platform' };"]]],
  ['契機 stored：置き場が読めない時を同意なしと混ぜる', SVC, [["if (!read.ok) return { status: 'skipped', reason: 'storage' };", "if (false) return { status: 'skipped', reason: 'storage' };"]]],
  ['間隔の内側（2つ目の not_due）で反映しない', SVC, [["    // 間隔の内側（ここまで来たのは、設定・プランが契機に合い、同意もある時だけ）。通信せず、端末のスナップショットを旅行へ反映する（W-10a）\n    return notDueWithStored(deps);", "    return { status: 'skipped', reason: 'not_due' };"]]],
  ['先の not_due（Pro の起動・前面復帰・定期更新 off）でも反映する', SVC, [["activeTripAuto: true })) {\n    return { status: 'skipped', reason: 'not_due' };", "activeTripAuto: true })) {\n    return notDueWithStored(deps);"]]],
  ['反映の判断に値の古さを入れない（planStoredApply → planTripAutoApply）', SVC, [['const applied = await applyToTrips(deps, snapshot, now, consentChecker(deps), planStoredApply);', 'const applied = await applyToTrips(deps, snapshot, now, consentChecker(deps), planTripAutoApply);']]],
  ['書く直前の同意の取り消し（abort）を無視する', SVC, [["  if ('abort' in applied) return null;\n  if (applied.kind === 'skipped') return null;", "  if (applied.kind === 'skipped') return null;"]]],
  ['skipped の反映を stored として返す（付けない規則を外す）', SVC, [["  if ('abort' in applied) return null;\n  if (applied.kind === 'skipped') return null;\n", "  if ('abort' in applied) return null;\n"]]],
  ['反映で状態（fx_state_v1）を書く', SVC, [['    const stored = await applyStoredToTrips(deps, deps.now());\n', '    const stored = await applyStoredToTrips(deps, deps.now());\n    await deps.storage.writeState(await deps.storage.readState());\n']]],
  ['反映でスナップショットを書き直す', SVC, [["  if (!isAllowedSnapshot(snapshot, deps.source.id === 'mock')) return null;\n  const applied = await applyToTrips(deps, snapshot, now, consentChecker(deps), planStoredApply);", "  if (!isAllowedSnapshot(snapshot, deps.source.id === 'mock')) return null;\n  await deps.storage.writeSnapshot(snapshot);\n  const applied = await applyToTrips(deps, snapshot, now, consentChecker(deps), planStoredApply);"]]],
  ['stored が動いている取得を待たない', SVC, [['  if (storedInflight !== null) return storedInflight;\n  const waitFor = inflight;', '  if (storedInflight !== null) return storedInflight;\n  const waitFor = null;']]],
  ['通信するのを許す：stored の門のあとで shouldFetch を呼ばず取得へ進む（stored を取得の契機に混ぜる）', SVC, [["export function runFxStored(deps: FxServiceDeps, req: { tier: FxRunRequest['tier'] }): Promise<FxRunResult> {\n  if (storedInflight !== null) return storedInflight;", "export function runFxStored(deps: FxServiceDeps, req: { tier: FxRunRequest['tier'] }): Promise<FxRunResult> {\n  if (storedInflight !== null) return runFxRefresh(deps, { trigger: 'manual', tier: req.tier });"]]],
  ['stored の結果を not_due の外に漏らす（例外を結果にしない）', SVC, [["    return stored === null ? { status: 'skipped', reason: 'not_due' } : { status: 'skipped', reason: 'not_due', stored };\n  } catch {\n    return { status: 'skipped', reason: 'not_due' };", "    return stored === null ? { status: 'skipped', reason: 'not_due' } : { status: 'skipped', reason: 'not_due', stored };\n  } catch {\n    return { status: 'error' };"]]],
  ['値が14日超でも反映する（planStoredApply の古さの検査）', APPLY, [["if (fxStaleness(plan.value.fetchedAt, plan.value.date, now) === 'unavailable') {", "if (fxStaleness(plan.value.fetchedAt, plan.value.date, now) === 'never') {"]]],
  ['7日超（要確認）の値を反映しない', APPLY, [["if (fxStaleness(plan.value.fetchedAt, plan.value.date, now) === 'unavailable') {", "if (fxStaleness(plan.value.fetchedAt, plan.value.date, now) !== 'fresh') {"]]],

  /* ── store・use-fx ── */
  ['store：stored 付きの skipped を写さない', STORE, [["      if (result.stored === undefined) return data;", "      return data;"]]],
  ['store：stored で取得の失敗の記録を消す', STORE, [["        snapshot: summarizeSnapshot(result.stored.snapshot),\n        pendingSurge:", "        snapshot: summarizeSnapshot(result.stored.snapshot),\n        lastFailure: null,\n        pendingSurge:"]]],
  ['store：stored の確認待ちを写さない', STORE, [["pendingSurge: nextPendingSurge(data.pendingSurge, result.stored.tripUpdate),", "pendingSurge: data.pendingSurge,"]]],
  ['use-fx：stored が付いた skipped を store へ写さない', USEFX, [["if ((result.status === 'skipped' && result.stored === undefined) || result.status === 'error') return result;", "if (result.status === 'skipped' || result.status === 'error') return result;"]]],
  ['use-fx：stored で書いた旅行を読み直さない', USEFX, [["result.status === 'skipped' ? (result.stored?.updatedTripIds ?? []) : []", "[]"]]],
  ['use-fx：契機 stored を取得の経路（runFxRefresh）へ渡す', USEFX, [["request.trigger === 'stored'\n        ?", "false\n        ?"]]],

  /* ── 端末の同意の状態（fx-storage-core） ── */
  ['同意の状態：版が違う同意を outdated と分けない', SCORE, [["    return 'outdated';\n", "    return 'none';\n"]]],
  ['同意の状態：版の比べを逆にする', SCORE, [["consentRaw.version !== FX_CONSENT_VERSION) {\n    return 'outdated';", "consentRaw.version === FX_CONSENT_VERSION) {\n    return 'outdated';"]]],
  ['同意の状態：置き場が読めない時を none にする', SCORE, [['      } catch {\n        return \'unreadable\';\n      }\n      const lane = laneOf(io);\n      if (isRevoked(lane) || lane.revoked) return \'none\';\n      return consentStatusOf(', '      } catch {\n        return \'none\';\n      }\n      const lane = laneOf(io);\n      if (isRevoked(lane) || lane.revoked) return \'none\';\n      return consentStatusOf(']]],

  /* ── 画面の操作（fx-actions-core・use-fx-actions） ── */
  ['同意：版を書かない（0）', ACT, [['storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt }, periodic)', 'storage.writeConsent({ version: 0, acceptedAt }, periodic)']]],
  ['同意：時刻が端末の今でない', ACT, [["const acceptedAt = deps.now().toISOString();", "const acceptedAt = new Date(0).toISOString();"]]],
  ['同意：無料版・Web の本番でも書く', ACT, [["      if (!allowedToFetch()) return { ok: false, reason: 'not_allowed' };\n      const acceptedAt", "      const acceptedAt"]]],
  ['同意の取り消しが何も消さない', ACT, [["storage.writeConsent(null)", "storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt: deps.now().toISOString() })"]]],
  ['定期更新：Pro でも切り替えられる', ACT, [["if (!deps.available() || !isTierAtLeast(deps.tier, 'pro_plus')) return { ok: false, reason: 'not_allowed' };", "if (false) return { ok: false, reason: 'not_allowed' };"]]],
  ['確認の決め：失敗しても確認待ちを消さない', ACT, [["      deps.pending.clear();\n      if (decision !== 'use') return", "      if (decision !== 'use') return"]]],
  ['確認の決め：同意を見ない', ACT, [["if (consent !== 'present') return { ok: false, reason: 'not_allowed' };", "if (false) return { ok: false, reason: 'not_allowed' };"]]],
  ['確認の決め：14日超の値を書く', ACT, [["if (fxStaleness(value.fetchedAt, value.date, deps.now()) === 'unavailable') return { ok: false, reason: 'unusable' };", "if (false) return { ok: false, reason: 'unusable' };"]]],
  ['確認の決め：0件（false）を成功にする', ACT, [["return changed ? { ok: true, applied: true } : { ok: false, reason: 'changed' };", "return { ok: true, applied: true };"]]],
  ['確認の決め：「手動で入れる」でも書く', ACT, [["if (decision !== 'use') return { ok: true, applied: false };", "if (decision === 'keep') return { ok: true, applied: false };"]]],
  ['確認の決め：書く前の検査（parseValue）を通さない', ACT, [["      const value = deps.parseValue(pending.value);\n      if (value === null) return { ok: false, reason: 'invalid_value' };", "      const value = pending.value;"]]],
  ['確認の決め：取得の経路（setActiveTripAutoRate）へ渡す（hook の配線）', USEACT, [['const { confirmTripAutoRate } = useTrips();', 'const confirmTripAutoRate = (id: number, value: Parameters<typeof deps.trips.setTripAutoRate>[1]) => deps.trips.setTripAutoRate(id, value);']]],

  /* ── 画面の状態の純粋関数（fx-screen-core） ── */
  ['入口：Web の本番でも出す', SCREEN, [["if (device === 'web_production') return { available: false, canFetch: false, mustAskConsent: false, blocked: 'web_production' };", "if (false) return { available: false, canFetch: false, mustAskConsent: false, blocked: 'web_production' };"]]],
  ['入口：無料版でも取得できる', SCREEN, [["if (!isTierAtLeast(plan, 'pro')) return { available: true, canFetch: false, mustAskConsent: false, blocked: 'free' };", "if (false) return { available: true, canFetch: false, mustAskConsent: false, blocked: 'free' };"]]],
  ['入口：同意が無くても取得できる', SCREEN, [["return { available: true, canFetch: present, mustAskConsent: !present, blocked: null };", "return { available: true, canFetch: true, mustAskConsent: !present, blocked: null };"]]],
  ['出所の行：14日超でも使えると見せる', SCREEN, [["const usable = hasValue && (staleness === 'fresh' || staleness === 'stale' || confirmed);", "const usable = hasValue;"]]],
  ['出所の行：確かめていない7日超を使えると見せる', SCREEN, [["const confirmed = staleness === 'needs_confirmation' && ctx.staleConfirmed === true;", "const confirmed = ctx.staleConfirmed === true || staleness === 'needs_confirmation';"]]],
  ['出所の行：14日超でも確かめれば使えると見せる', SCREEN, [["const confirmed = staleness === 'needs_confirmation' && ctx.staleConfirmed === true;", "const confirmed = ctx.staleConfirmed === true;"]]],
  ['出所の行：手動へ切り替える道を出さない', SCREEN, [["actions: { confirmStale: needsConfirmation, switchToManual: true, enterManually: true },", "actions: { confirmStale: needsConfirmation, switchToManual: false, enterManually: true },"]]],
  ['再取得：取得中でも押せる', SCREEN, [["  if (input.fetching) return off('fetching', { labelKey: FX_KEYS.refetchFetching });\n", ""]]],
  ['再取得：間隔の内側でも押せる', SCREEN, [["  if (ready) return { ...off('ready'), fetchEnabled: true, labelKey: FX_KEYS.refetchButton };\n  return off('wait',", "  if (true) return { ...off('ready'), fetchEnabled: true, labelKey: FX_KEYS.refetchButton };\n  return off('wait',"]]],
  ['結果の読み：自動の契機の失敗も知らせる', SCREEN, [["return trigger === 'manual' || trigger === 'create';", "return true;"]]],
  ['結果の読み：not_newer を失敗として見せる', SCREEN, [["if (update.reason === 'not_newer') return { outcome: 'no_update', noticeKey: FX_KEYS.resultNoUpdate, failure: false,", "if (update.reason === 'not_newer') return { outcome: 'no_update', noticeKey: FX_KEYS.resultFetchFailed, failure: true,"]]],
  ['結果の読み：trip_changed（割り込み）を失敗として見せる', SCREEN, [["if (update.reason === 'trip_changed') return { outcome: 'interrupted', noticeKey: FX_KEYS.resultInterrupted, failure: false,", "if (update.reason === 'trip_changed') return { outcome: 'interrupted', noticeKey: FX_KEYS.resultApplyFailed, failure: true,"]]],
  ['結果の読み：確認が要るのに「更新した」と見せる', SCREEN, [["return { outcome: 'confirm', noticeKey: FX_KEYS.resultNeedsConfirm, failure: false, goConfirm: true, askConsent: false };", "return { outcome: 'updated', noticeKey: FX_KEYS.resultUpdated, failure: false, goConfirm: true, askConsent: false };"]]],
  ['結果の読み：起動・前面復帰でも確認の画面へ進める', SCREEN, [["goConfirm: v.goConfirm && trigger === 'stored',", "goConfirm: v.goConfirm,"]]],
  ['結果の読み：置き場が読めない（storage）を失敗にする', SCREEN, [["        case 'storage':\n        case 'platform':\n          return SILENT;", "        case 'platform':\n          return SILENT;\n        case 'storage':\n          return { ...SILENT, outcome: 'fetch_failed', noticeKey: FX_KEYS.resultFetchFailed, failure: true };"]]],
  ['確認：「新しい値を使っている」と見せる', SCREEN, [["    newValueInUse: false,\n    buttons: {", "    newValueInUse: true as unknown as false,\n    buttons: {"]]],
  ['確認：Web の本番でも「新しい値を使う」を押せる', SCREEN, [["const useEnabled = access.canFetch && !unusable;", "const useEnabled = !unusable;"]]],
  ['確認：14日超の値の「使う」を押せる', SCREEN, [["const useEnabled = access.canFetch && !unusable;", "const useEnabled = access.canFetch;"]]],
  ['確認：手動で入れる道を無効にする', SCREEN, [["manual: { labelKey: FX_KEYS.confirmManual, enabled: true },", "manual: { labelKey: FX_KEYS.confirmManual, enabled: false },"]]],
  ['確認の結果：false（changed）を失敗として見せる', SCREEN, [["return { noticeKey: FX_KEYS.confirmChanged, failure: false, closeConfirm: true, refreshStored: true };", "return { noticeKey: FX_KEYS.confirmChanged, failure: true, closeConfirm: true, refreshStored: true };"]]],
  ['反映の失敗の記録：別の旅行の記録も出す', SCREEN, [["if (typeof failure.tripId !== 'number' || failure.tripId !== activeTrip.id) return null;", "if (typeof failure.tripId !== 'number') return null;"]]],
  ['R3 のバナー：出さない', SCREEN, [["if (resolved.manualEnteredWhileAuto !== true) return { show: false, titleKey: null, buttons: null };", "if (true) return { show: false, titleKey: null, buttons: null };"]]],
  ['R3 のバナー：「自動に戻す」を無料版でも押せる', SCREEN, [["backToAuto: { labelKey: FX_KEYS.mixedBackToAuto, enabled: access.canFetch, confirmKey: FX_KEYS.switchToAutoConfirm },", "backToAuto: { labelKey: FX_KEYS.mixedBackToAuto, enabled: true, confirmKey: FX_KEYS.switchToAutoConfirm },"]]],
  ['設定：Pro でも定期更新を切り替えられる', SCREEN, [["enabled: isProPlus && consentOn,\n      labelKey: isPro ? FX_KEYS.settingsPeriodic : null,", "enabled: isPro && consentOn,\n      labelKey: isPro ? FX_KEYS.settingsPeriodic : null,"]]],
  ['設定：Web の本番でも節を出す', SCREEN, [["  if (!access.available) {\n    return {\n      visible: false,", "  if (false) {\n    return {\n      visible: false,"]]],
  ['同意：版が上がった再同意を出さない', SCREEN, [["const reconsent = consent === 'old_version';", "const reconsent = false;"]]],
  ['同意：Pro が定期更新を選べる', SCREEN, [["const periodic = isTierAtLeast(plan, 'pro_plus');\n  return {\n    show: true,", "const periodic = isTierAtLeast(plan, 'pro');\n  return {\n    show: true,"]]],
  ['自動の旅行の編集：手動の列（manual_rate・base_currency）を送る', SCREEN, [["  if (input.auto) return common;\n  return { ...common, base_currency", "  if (false) return common;\n  return { ...common, base_currency"]]],
  ['自動の旅行の編集：canSave にレートの条件を残す', SCREEN, [["if (input.auto) return named && input.budgetOk;", "if (input.auto) return named && input.budgetOk && (input.domestic || input.rateOk);"]]],
  ['自動の旅行の編集：保存の関数が null の文を既存の保存失敗と同じキーにする', SCREEN, [["if (outcome === null) return { noticeKey: FX_KEYS.editBrokenValue, failure: true };", "if (outcome === null) return { noticeKey: FX_KEYS.editNotApplied, failure: true };"]]],
  ['自動の旅行の編集：L の変更の後に保存してあるスナップショットから入れ直さない', SCREEN, [["return { kind: 'auto_erase', value: null, confirmKey: FX_KEYS.editLocalChangeConfirm, noticeKey: FX_KEYS.editLocalChangeRefetch, refreshStored: true };", "return { kind: 'auto_erase', value: null, confirmKey: FX_KEYS.editLocalChangeConfirm, noticeKey: FX_KEYS.editLocalChangeRefetch, refreshStored: false };"]]],
  ['自動の旅行の編集：R3 を自動の旅行として扱わない', SCREEN, [["export function isAutoTrip(trip: Pick<TripRateInput, 'rate_mode'>): boolean {\n  return rateModeOf(trip.rate_mode) === 'auto';", "export function isAutoTrip(trip: Pick<TripRateInput, 'rate_mode'>): boolean {\n  return rateModeOf(trip.rate_mode) === 'auto' && (trip as { manual_rate?: number }).manual_rate !== 148;"]]],
  ['作成：14日超の値を見せて作らせる', SCREEN, [["  if (staleness === 'unavailable') return { status: 'unusable' };\n", ""]]],
  ['作成：目安から外れる値を確認なしで通す', SCREEN, [["  if (isImplausible(value.rate, guide)) return { status: 'confirm', value, guideRate: guide, staleness };\n", ""]]],
  ['作成：手動で入力する道を消す（取得の失敗の時）', SCREEN, [["  const manualEntry = { available: true as const, labelKey: FX_KEYS.createEnterManually };", "  const manualEntry = { available: (input.fetch !== 'failed') as true, labelKey: FX_KEYS.createEnterManually };"]]],
  ['手動→自動：自動の旅行にも「自動にする」を出す', SCREEN, [["  if (isAutoTrip(trip)) return hidden;\n", ""]]],

  /* ── 静的規則（fx-static-kit） ── */
  ['静的：use-fx-actions を画面でないファイルも取り込める', KIT, [["(/^(app|components)\\//.test(file) && !/^components\\/(camera|live-text)\\//.test(file)) || SCREEN_HOOKS.includes(moduleKey(file));", "true;"]]],
  ['静的：use-fx-actions から取り込める名前を限らない', KIT, [["export const USE_FX_ACTIONS_NAMES = ['useFxActions', 'useFxEntryVisible'];", "export const USE_FX_ACTIONS_NAMES = ['useFxActions', 'useFxEntryVisible', 'createFxActions'];"]]],
  ['静的：画面が fx-actions-core を取り込める', KIT, [["'db/queries/fx-trip-access', 'lib/fx/fx-actions-core'];", "'db/queries/fx-trip-access'];"]]],
  ['静的：use-fx-deps を取り込める所に別の hook を足す', KIT, [["  'hooks/use-fx-deps': ['hooks/use-fx', 'hooks/use-fx-actions'],", "  'hooks/use-fx-deps': ['hooks/use-fx', 'hooks/use-fx-actions', 'hooks/use-evil'],"]]],
  /* ── 確認の検品（W-09 d523764）の生き残り（Q06〜Q39）と新中-C・新小-9・新小-12 の規則 ── */
  ['Q32 読み直しで確認待ちになる行を「書ける」と数える', SVC, [["again.action === 'write' && again.value.local", "again.action !== 'skip' && again.value.local"]]],
  ['Q35 読み直しの計画を別の時刻で立てる', SVC, [['const again = planTripAutoApply([row], snapshot, now);', 'const again = planTripAutoApply([row], snapshot, new Date(now.getTime() + 20 * 86_400_000));']]],
  ['Q36 読み直した行でなく使用中の一覧で判定する', SVC, [['const again = planTripAutoApply([row], snapshot, now);', 'const again = planTripAutoApply(await deps.trips.listTrips(), snapshot, now);']]],
  ['Q39 skipped/storage を store へ写す', STORE, [["      if (result.stored === undefined) return data;", "      if (result.stored === undefined) return result.reason === 'storage' ? { ...data, lastFailure: { error: 'network', at: '' } } : data;"]]],
  ['Q06 設定が無い時を「読めなかった」にする', SCORE, [['      if (isRevoked(lane)) return { ok: true, settings: null };\n      const settings = parseStoredSettings(typeof raw', '      if (isRevoked(lane)) return { ok: true, settings: null };\n      if (raw === null || raw === undefined) return { ok: false };\n      const settings = parseStoredSettings(typeof raw']]],
  ['Q09 設定が壊れている時を「読めなかった」にする', SCORE, [['      if (isRevoked(lane)) return { ok: true, settings: null };\n      const settings = parseStoredSettings(typeof raw', '      if (isRevoked(lane)) return { ok: true, settings: null };\n      if (typeof raw === \'string\' && parseStoredSettings(raw, options.now?.() ?? new Date()) === null) return { ok: false };\n      const settings = parseStoredSettings(typeof raw']]],
  ['Q07 読み直しに渡された時計を使わない', SCORE, [['const settings = parseStoredSettings(typeof raw === \'string\' ? raw : null, options.now?.() ?? new Date());', 'const settings = parseStoredSettings(typeof raw === \'string\' ? raw : null, new Date());']]],
  ['Q11 メモが旅行への反映の失敗の記録を引き継がない', SVC, [["stateAfterFailure(prevState, 'network', after), tripUpdateFailure: prevState.tripUpdateFailure });\n      return { status: 'skipped', reason: 'storage' };", "stateAfterFailure(prevState, 'network', after), tripUpdateFailure: null });\n      return { status: 'skipped', reason: 'storage' };"]]],
  ['Q14 メモの時刻を取得の後の時刻にしない', SVC, [["stateAfterFailure(prevState, 'network', after), tripUpdateFailure: prevState.tripUpdateFailure });\n      return { status: 'skipped', reason: 'storage' };", "stateAfterFailure(prevState, 'network', new Date(after.getTime() - 3 * 3_600_000)), tripUpdateFailure: prevState.tripUpdateFailure });\n      return { status: 'skipped', reason: 'storage' };"]]],
  ['Q17 状態を書けた後もメモを消さない', SVC, [['if (saved) unsavedStates.delete(memoKey(storage));', 'if (saved) void saved;']]],
  ['Q16 メモと保存済みが同じ時刻の時にメモを使う（> を >= にする）', SVC, [['memo !== undefined && attemptMs(memo) > attemptMs(stored) ? memo : stored', 'memo !== undefined && attemptMs(memo) >= attemptMs(stored) ? memo : stored']]],
  ['新中-C 設定の書き込みを列に並べない（同意）', SCORE, [["    const run = lane.queue.then(guarded);\n    lane.queue = run.then(settled, settled);\n    return run;", "    const run = guarded();\n    lane.queue = run.then(settled, settled);\n    return run;"]]],
  ['新中-C 定期更新の書き込みを列に並べない', SCORE, [["    writePeriodicUpdate: (periodicUpdate) => enqueueSettingsWrite((current) => ({ ...current, periodicUpdate })),", "    writePeriodicUpdate: async (periodicUpdate) => {\n      const current = await readRawSettings();\n      return current === null ? false : write(FX_KV_KEYS.settings, { ...current, periodicUpdate });\n    },"]]],
  ['新中-C 列を置き場（io）でなく storage ごとにする', SCORE, [['    const lane = laneOf(io);\n    lane.gen += 1;', '    const lane = ownLane;\n    lane.gen += 1;'], ['  async function read(key: string)', '  const ownLane = laneOf({});\n  async function read(key: string)']]],
  ['新中-C 列が前の書き込みを待たない（待たずに読む）', SCORE, [['    const run = lane.queue.then(guarded);', '    const run = Promise.resolve().then(guarded);']]],
  ['新小-9 取り消しを書けなかった時のメモリの印を立てない', SCORE, [["      if (consent === null) lane.revokeUnconfirmed = !written || (lane.pendingRevokes > 0 && lane.revokeUnconfirmed);", "      if (consent === null) lane.revokeUnconfirmed = (lane.pendingRevokes > 0 && lane.revokeUnconfirmed);"]]],
  ['新小-9 同意の欄の書き込みが成功しても印を消さない', SCORE, [['      else if (written && lane.pendingRevokes === 0) {\n        lane.revokeUnconfirmed = false;', '      else if (written && lane.pendingRevokes === 0) {\n        lane.revokeUnconfirmed = lane.revokeUnconfirmed;']]],
  ['新小-9 印の間も readSettings が置き場の同意を返す', SCORE, [['      if (isRevoked(laneOf(io))) return null;\n', '']]],
  ['新小-9 印の間も readSettingsChecked が置き場の同意を返す', SCORE, [['      if (isRevoked(lane)) return { ok: true, settings: null };\n', '']]],
  ['新小-9 印の間も readConsentStatus が置き場の同意を返す', SCORE, [['      if (isRevoked(lane) || lane.revoked) return \'none\';\n', '']]],
  ['新小-9 定期更新の書き込みが印を消す', SCORE, [["    writePeriodicUpdate: (periodicUpdate) => enqueueSettingsWrite((current) => ({ ...current, periodicUpdate })),", "    writePeriodicUpdate: async (periodicUpdate) => {\n      const written = await enqueueSettingsWrite((current) => ({ ...current, periodicUpdate }));\n      if (written) laneOf(io).revokeUnconfirmed = false;\n      return written;\n    },"]]],
  ['新小-9 画面：取り消しの書き込みの失敗で「同意なし」と見せる', SCREEN, [['consentAfter: kind === \'revoke\' ? \'none_until_restart\' : \'unchanged\' };', 'consentAfter: kind === \'revoke\' ? \'none\' : \'unchanged\' };']]],
  ['新小-9 画面：同意の書き込みの失敗で「同意済み」と見せる', SCREEN, [['consentAfter: kind === \'revoke\' ? \'none_until_restart\' : \'unchanged\' };', 'consentAfter: kind === \'consent\' ? \'given\' : kind === \'revoke\' ? \'none_until_restart\' : \'unchanged\' };']]],
  ['新小-9 画面：書けた同意を「同意済み」と見せない', SCREEN, [["consentAfter: kind === 'consent' ? 'given' : kind === 'revoke' ? 'none' : 'unchanged' };", "consentAfter: kind === 'revoke' ? 'none' : 'unchanged' };"]]],
  ['新小-9 画面：同意の書き込みの失敗（知らない理由を含む）を「同意済み」と見せる', SCREEN, [["consentAfter: kind === 'revoke' ? 'none_until_restart' : 'unchanged' };", "consentAfter: kind === 'revoke' ? 'none_until_restart' : 'given' };"]]],
  ['小-14 actions：同意と一緒に定期更新の選択を書かない（選択を渡さない）', ACT, [['storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt }, periodic)', 'storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt })']]],
  ['W-10の線5 画面：同意の画面の文のキー（keys）に、Pro+ の定期更新の選びの題を足さない（2026-12-06：Pro+ の同意は常に明示の選び。旧「保存してある定期更新の値を見せる」は、保存してある値を初めの選びにしない形に変わった。`periodicChoice` を出さない変異は fx-w10a2 の S14 が持つ）', SCREEN, [['keys: periodic ? [...keys, FX_KEYS.consentPeriodic] : keys,', 'keys,']]],
];

function applyEdits(text, edits, label) {
  let out = text;
  for (const [from, to] of edits) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`「${label}」：from が ${n} 回ある（1回でなければならない）：${from.slice(0, 70)}`);
    out = out.replace(from, () => to);
  }
  return out;
}

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') return { stopped: false, unknown: 'timeout', why: '時間切れ', failed: [] };
  const out = `${r.stdout}\n${r.stderr}`;
  const failed = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const fail = Number((/^ℹ fail (\d+)/m.exec(out) ?? [])[1] ?? NaN);
  if (Number.isNaN(fail)) return { stopped: false, unknown: 'not_run', why: '試験が走らなかった', failed };
  return { stopped: fail > 0 || r.status !== 0, why: fail > 0 ? `${fail}件が落ちた` : '', failed };
}

if (process.argv.includes('--check')) {
  let bad = 0;
  M.forEach(([label, file, edits], i) => {
    try {
      applyEdits(readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n'), edits, label);
    } catch (e) {
      bad += 1;
      console.log(`BROKEN ${i + 1} ${e.message}`);
    }
  });
  console.log(`変異 ${M.length} 件の from を確認：壊れている ${bad} 件`);
  process.exit(bad === 0 ? 0 : 1);
}

const picks = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n));
const targets = M.map((m, i) => [i + 1, m]).filter(([n]) => picks.length === 0 || picks.includes(n));

// 元の試験が通ることを先に確かめる（通らない状態で変異を回すと全部「止まった」に見える）
const base = runTests();
if (base.stopped || base.unknown) {
  console.error(`元の状態で試験が通らない：${base.why}\n${base.failed.join('\n')}`);
  process.exit(2);
}

const originals = new Map();
const restoreAll = () => {
  for (const [file, buf] of originals) writeFileSync(join(ROOT, file), buf);
};
process.on('exit', restoreAll);
process.on('SIGINT', () => process.exit(130));

const rows = [];
for (const [n, [label, file, edits]] of targets) {
  const path = join(ROOT, file);
  const buf = readFileSync(path);
  originals.set(file, buf);
  let row;
  try {
    const crlf = buf.includes(Buffer.from('\r\n'));
    const text = buf.toString('utf8').replace(/\r\n/g, '\n');
    const mutated = applyEdits(text, edits, label);
    writeFileSync(path, Buffer.from(crlf ? mutated.replace(/\n/g, '\r\n') : mutated, 'utf8'));
    const r = runTests();
    row = { n, label, file, stopped: r.stopped, unknown: r.unknown ?? null, why: r.why, by: r.failed.slice(0, 2) };
  } catch (e) {
    row = { n, label, file, stopped: false, why: `検査の失敗：${e.message}`, by: [], broken: true };
  } finally {
    writeFileSync(path, buf);
    originals.delete(file);
  }
  rows.push(row);
  console.log(`${row.broken ? 'BROKEN ' : row.stopped ? 'stopped' : row.unknown === 'timeout' ? 'TIMEOUT' : row.unknown === 'not_run' ? 'NOTRUN ' : 'ESCAPED'} ${String(n).padStart(2)} ${label}${row.stopped ? `  ← ${row.by[0] ?? row.why}` : `  (${row.why})`}`);
}

// 「時間切れ」「試験が走らなかった」は、試験が変異を見張った証拠にならない：「止まった」に入れず別に数える（W-10b2・U5）
const timedOut = rows.filter((r) => r.unknown === 'timeout');
const notRun = rows.filter((r) => r.unknown === 'not_run');
const escaped = rows.filter((r) => !r.stopped && !r.unknown);
console.log(`\n変異 ${rows.length} 件：止まった ${rows.filter((r) => r.stopped).length}・時間切れ ${timedOut.length}・試験が走らなかった ${notRun.length}・すり抜け ${escaped.length}`);
if (timedOut.length + notRun.length > 0) console.log('時間切れ・試験が走らなかった変異は「止まった」に数えていない（個別に確認する）');
process.exit(escaped.length > 0 ? 1 : timedOut.length + notRun.length > 0 ? 3 : 0);
