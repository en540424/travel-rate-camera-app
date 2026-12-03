/**
 * W-09 の変異検査：実装の規則を1か所ずつ壊し、W-09 の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 *   node scripts/fx-w09-mutation-check.mjs            全部
 *   node scripts/fx-w09-mutation-check.mjs 3 12       番号を指定
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた（時間切れも止まった扱い：打ち切りを外すと返らない `fetch` が止まらないため）。「すり抜け」＝試験が通った。
 * - 規則を変えたら、この一覧と `test/` の不変条件を見直す（CLAUDE.md の「正本連動」と同じ考え方）。
 */
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = [
  'src/lib/fx/fx-service-w09.test.mjs',
  'src/lib/fx/fx-service-gates-w09.test.mjs',
  'src/lib/fx/fx-source-w09.test.mjs',
  'src/lib/fx/fx-storage-w09.test.mjs',
  'src/lib/fx/fx-apply-w09.test.mjs',
  'src/lib/fx/fx-static-w09.test.mjs',
  'src/lib/fx/fx-review-w09.test.mjs',
  'src/hooks/use-fx-w09.test.mjs',
  'src/hooks/use-resolved-trip-rate-w07.test.mjs',
];
const TIMEOUT_MS = 90_000;

const SVC = 'src/lib/fx/fx-service.ts';
const APPLY = 'src/lib/fx/fx-apply-core.ts';
const HTTP = 'src/lib/fx/fx-source-http.ts';
const RESP = 'src/lib/fx/fx-response-core.ts';
const STORE = 'src/stores/fx-store.ts';
const USEFX = 'src/hooks/use-fx.ts';
const AUTO = 'src/hooks/use-fx-auto-refresh.ts';
const CLOCK = 'src/lib/fx/trip-rate-clock-core.ts';
const HOOK = 'src/hooks/use-resolved-trip-rate.ts';
const SCORE = 'src/lib/fx/fx-storage-core.ts';
const ACC = 'src/db/queries/fx-trip-access.ts';
const AUTORATE = 'src/db/queries/trip-auto-rate.ts';
const DEPS = 'src/hooks/use-fx-deps.native.ts';
const DEPSWEB = 'src/hooks/use-fx-deps.ts';

/** [番号の見出し, ファイル, [[from, to], …]] */
const M = [
  ['同意を見ない', SVC, [["if (!hasFxConsent(settings)) return { status: 'skipped', reason: 'consent' };", "if (false) return { status: 'skipped', reason: 'consent' };"]]],
  ['プランを見ない', SVC, [["if (!isTierAtLeast(tier, 'pro')) return { status: 'skipped', reason: 'tier' };", "if (false) return { status: 'skipped', reason: 'tier' };"]]],
  ['間隔を見ない（旅行を読んだ後の判定）', SVC, [['if (!shouldFetch(trigger, { ...base, state: prevState, snapshot: prevSnapshot, activeTripAuto })) {', 'if (false) {']]],
  ['間隔を見ない（先の判定。旅行を読む前）', SVC, [['if (!shouldFetch(trigger, { ...base, state: null, snapshot: null, activeTripAuto: true })) {', 'if (false) {']]],
  ['使用中の旅行が自動かを見ない（自動の契機）', SVC, [['activeTripAuto = isActiveTripAuto(await deps.trips.listTrips(), now);', 'activeTripAuto = true;']]],
  ['URL が空でも fetch を呼ぶ（https の判定を外す）', 'src/lib/fx/fx-source-relay.ts', [["if (!isConfiguredHttpsUrl(url)) return { ok: false, error: 'unconfigured' };", "if (typeof url !== 'string') return { ok: false, error: 'unconfigured' };"]]],
  ['失敗で最後のスナップショットを上書きする', SVC, [['const stateSaved = await saveState(deps.storage, state);\n    return { status: \'failed\'', "await deps.storage.writeSnapshot({} as never);\n    const stateSaved = await saveState(deps.storage, state);\n    return { status: 'failed'"]]],
  ['失敗で最後の成功の時刻を消す', SVC, [['{ ...stateAfterFailure(prevState, error, after), tripUpdateFailure: prevState.tripUpdateFailure }', '{ ...stateAfterFailure(prevState, error, after), lastSuccessAt: null, tripUpdateFailure: prevState.tripUpdateFailure }']]],
  ['失敗の間隔（バックオフ）を進めない', SVC, [['{ ...stateAfterFailure(prevState, error, after), tripUpdateFailure: prevState.tripUpdateFailure }', '{ ...prevState, lastError: error, lastAttemptAt: after.toISOString(), tripUpdateFailure: prevState.tripUpdateFailure }']]],
  ['成功で失敗の回数・間隔を戻さない', SVC, [['{ ...stateAfterSuccess(prevState, after), tripUpdateFailure }', '{ ...prevState, lastSuccessAt: after.toISOString(), tripUpdateFailure }']]],
  ['旅行への反映の失敗で、取得の失敗の間隔を始める', SVC, [['{ ...stateAfterSuccess(prevState, after), tripUpdateFailure }', "{ ...(tripUpdate.kind === 'failed' ? stateAfterFailure(prevState, 'network', after) : stateAfterSuccess(prevState, after)), tripUpdateFailure }"]]],
  ['取得の失敗で、旅行への反映の失敗の記録を捨てる', SVC, [['tripUpdateFailure: prevState.tripUpdateFailure }', 'tripUpdateFailure: null }']]],
  ['旅行への反映の失敗を状態に残さない', SVC, [["if (tripUpdate.kind === 'failed') {", 'if (false) {']]],
  ['同時の契機を1本にしない（実行中でも新しく始める）', SVC, [['if (inflight !== null) return inflight;', '']]],
  ['実行が終わっても実行中の印を外さない', SVC, [['.finally(() => {\n      inflight = null;\n    });', '.finally(() => {\n      void 0;\n    });']]],
  ['検査を通さず保存する', SVC, [["if (!validated.ok) return fail('invalid');", "if (false) return fail('invalid');"]]],
  ['模擬の値を本番の出所から通す（allowMock 常に真）', SVC, [["allowMock: deps.source.id === 'mock',", 'allowMock: true,']]],
  ['書けなかった（0件）を成功にする', SVC, [["return changed ? { kind: 'applied', tripId: plan.tripId } : { kind: 'failed', tripId: plan.tripId, reason: 'not_applied' };", "void changed;\n    return { kind: 'applied', tripId: plan.tripId };"]]],
  ['書き込みの例外を成功にする', SVC, [["return { kind: 'failed', tripId: plan.tripId, reason: 'write_error' };\n  }\n}", "return { kind: 'applied', tripId: plan.tripId };\n  }\n}"]]],
  ['書く直前の検査（parseValue）を外す', SVC, [['const value = deps.trips.parseValue(plan.value);', 'const value = plan.value;']]],
  ['書いた旅行の id を返さない', SVC, [["updatedTripIds: tripUpdate.kind === 'applied' ? [tripUpdate.tripId] : [],", 'updatedTripIds: [],']]],
  ['確認待ち・失敗の旅行も「書いた」として返す', SVC, [["updatedTripIds: tripUpdate.kind === 'applied' ? [tripUpdate.tripId] : [],", "updatedTripIds: tripUpdate.kind !== 'skipped' && tripUpdate.tripId !== null ? [tripUpdate.tripId] : [],"]]],
  ['使用中でない旅行にも書く', APPLY, [['trip.is_active === 1 && (trip.archived_at ?? null) === null', '(trip.is_active === 1 || trip.is_active === 0) && (trip.archived_at ?? null) === null']]],
  ['アーカイブした旅行にも書く', APPLY, [['trip.is_active === 1 && (trip.archived_at ?? null) === null', 'trip.is_active === 1']]],
  ['手動の旅行にも書く', APPLY, [["if (resolved.mode !== 'auto') return { action: 'skip', reason: 'not_auto', tripId: active.id };", 'void 0;']]],
  ['急変を確認なしに書く', APPLY, [["if (decision === 'confirm') {", 'if (false) {']]],
  ['取得日時を揃えずに書く', APPLY, [['const fetchedAt = normalizeFetchedAt(pair.fetchedAt);', 'const fetchedAt: string | null = pair.fetchedAt;']]],
  ['Web の本番でも入口を出す', APPLY, [["return os !== 'web' || isDev === true;", 'return true;']]],
  ['受け取った時刻に応答の値を入れる（端末の今ではない）', RESP, [['receivedAt: received, // 端末の今（応答の値ではない）', 'receivedAt: body.fetched_at,']]],
  ['schema を見ない', RESP, [['if (body.schema !== 1 || body.base !== \'USD\') return null;', "if (body.base !== 'USD') return null;"]]],
  ['打ち切り（10秒）を外す', HTTP, [['const winner = await Promise.race([work, timeoutPromise]);', 'const winner = await work;']]],
  ['平文 http も通す', HTTP, [['/^https:\\/\\/\\S+$/', '/^https?:\\/\\/\\S+$/']]],
  ['見出しに利用者を識別する値を足す', HTTP, [["{ Accept: 'application/json' };", "{ Accept: 'application/json', Cookie: 'id=1' };"]]],
  ['認証情報を送る（credentials: include）', HTTP, [["headers, credentials: 'omit'", "headers, credentials: 'include'"]]],
  ['本文の大きさの上限を外す', HTTP, [['text.length > MAX_BODY_CHARS', 'false']]],
  ['同意の形を緩める（版を見ない）', SCORE, [["    consentRaw.version === FX_CONSENT_VERSION &&\n    isAcceptedAtOk", '    isAcceptedAtOk']]],
  ['定期更新を真偽以外でも通す', SCORE, [['periodicUpdate: value.periodicUpdate === true', 'periodicUpdate: Boolean(value.periodicUpdate)']]],
  ['前面復帰で now を進めない（判定の状態）', CLOCK, [["export const FOREGROUND_APP_STATE = 'active';", "export const FOREGROUND_APP_STATE = 'never';"]]],
  ['前面復帰の購読を外す（旅行のレート）', HOOK, [["    const id = setInterval(() => setTick((n) => n + 1), RATE_CLOCK_MS);\n    const unsubscribe = subscribeForeground(AppState, () => setTick((n) => n + 1));\n    return () => {\n      clearInterval(id);\n      unsubscribe();\n    };\n  }, [auto]);", "    const id = setInterval(() => setTick((n) => n + 1), RATE_CLOCK_MS);\n    return () => {\n      clearInterval(id);\n    };\n  }, [auto]);"]]],
  ['前面復帰の購読を外す（一覧の now）', HOOK, [["    const unsubscribe = subscribeForeground(AppState, () => setTick((n) => n + 1));\n    return () => {\n      clearInterval(id);\n      unsubscribe();\n    };\n  }, [anyAuto]);", "    return () => {\n      clearInterval(id);\n    };\n  }, [anyAuto]);"]]],
  ['前面復帰の購読を外さない（旅行が手動に変わっても残る）', HOOK, [["      clearInterval(id);\n      unsubscribe();\n    };\n  }, [auto]);", "      clearInterval(id);\n    };\n  }, [auto]);"]]],
  ['interval の id を共有の変数に置く（2画面の同時 mount で壊れる。動きの試験でも止まることを確認済み）', HOOK, [["    const id = setInterval(() => setTick((n) => n + 1), RATE_CLOCK_MS);\n    const unsubscribe = subscribeForeground(AppState, () => setTick((n) => n + 1));\n    return () => {\n      clearInterval(id);\n      unsubscribe();\n    };\n  }, [auto]);", "    sharedId = setInterval(() => setTick((n) => n + 1), RATE_CLOCK_MS);\n    const unsubscribe = subscribeForeground(AppState, () => setTick((n) => n + 1));\n    return () => {\n      clearInterval(sharedId);\n      unsubscribe();\n    };\n  }, [auto]);"], ['export function useResolvedTripRate(', 'let sharedId: any;\nexport function useResolvedTripRate(']]],
  ['hook の中で fx-store を読む（条件①）', HOOK, [["import { AppState } from 'react-native';", "import { AppState } from 'react-native';\nimport { useFxStore } from '@/stores/fx-store';"], ['() => resolveForRender(trip, currentTime(), staleConfirmed),', '() => resolveForRender(trip, currentTime(), staleConfirmed || useFxStore.getState().fetching),']]],
  ['換算タブの予備を外す（条件③）', 'src/app/(tabs)/converter.tsx', [['fallbackRate: resolved == null ? undefined : fallbackRateForResolved(resolved, rates[tripCurrency as CurrencyCode]),', 'fallbackRate: rates[tripCurrency as CurrencyCode],']]],
  ['静的 1 を破る：hooks が fx-source を import', USEFX, [["import { useCallback } from 'react';", "import { useCallback } from 'react';\nimport '@/lib/fx/fx-source';"]]],
  ['静的 2 を破る：store が fx-service を import', STORE, [["import { create } from 'zustand';", "import { create } from 'zustand';\nimport '@/lib/fx/fx-service';"]]],
  ['静的 3 を破る：utils が fx-storage を import', 'src/utils/analytics-core.ts', [['/**\n * 分析画面（`analytics.tsx`）の集計・グラフ表示用の純粋関数。', "import '@/lib/fx/fx-storage';\n/**\n * 分析画面（`analytics.tsx`）の集計・グラフ表示用の純粋関数。"]]],
  ['T-FX-2 を破る：fx の入口が記録を書く SQL を持つ', 'src/db/queries/fx-trip-access.ts', [["import type { SQLiteDatabase } from 'expo-sqlite';", "import type { SQLiteDatabase } from 'expo-sqlite';\nexport const BAD = 'UPDATE conversion_history SET rate_used = 1';"]]],
  ['store：skipped でも状態を変える', STORE, [["    case 'failed':\n      return { ...data, lastFailure", "    case 'skipped':\n      return { ...data, fetching: true };\n    case 'failed':\n      return { ...data, lastFailure"]]],
  ['store：確認の取得日時を見ない（古い確認が新しい値に効く）', STORE, [["staleConfirmed[tripId] === fetchedAt;", 'true;']]],
  ['hook：書いた旅行を store へ読み直さない', USEFX, [['await sinks.reloadTrip(id);', 'void id;']]],
  ['hook：前面復帰の購読を外す（取得）', AUTO, [['subscribeForeground(AppState, () => {', 'subscribeForeground(null, () => {']]],
  ['hook：起動の契機を外す', AUTO, [["void refresh('launch').catch(() => undefined);", 'void 0;']]],

  // ───── 検品の指摘（中-1〜中-6・小-1〜小-12）の変異 ─────
  ['Y28 書いた後に選択中の通貨も動かす（syncCurrency: true）', USEFX, [['{ syncCurrency: false }', '{ syncCurrency: true }']]],
  ['Y04 旅行が読めない時に「自動の旅行がある」側へ倒す', SVC, [['activeTripAuto = false; // 旅行が読めなければ通信しない側に倒す', 'activeTripAuto = true;']]],
  ['Y26 error の結果を store へ写す', USEFX, [["if (result.status === 'skipped' || result.status === 'error') return result;", "if (result.status === 'skipped') return result;"]]],
  ['Y36 Web：書けなくても保存して成功を返す', ACC, [['      if (result.changed) io.persist(result.rows);\n      return result.changed;', '      io.persist(result.rows);\n      return true;']]],
  ['Y05 取得の例外を timeout と記録する', SVC, [["fetched = { ok: false, error: 'network' };", "fetched = { ok: false, error: 'timeout' };"]]],
  ['Y16 取得の失敗の時刻に、取得の前の時刻を使う', SVC, [['stateAfterFailure(prevState, error, after)', 'stateAfterFailure(prevState, error, now)']]],
  ['Y17 検査の「今」に、取得の前の時刻を使う', SVC, [['    now: after,\n    previous', '    now,\n    previous']]],
  ['Y18 保存の前に旅行へ書く', SVC, [['const snapshotSaved = snapshotOutdated ? false : await deps.storage.writeSnapshot(snapshot);\n  const tripUpdate = await applyToTrips(deps, snapshot, after, consentStillGiven);', 'const tripUpdate = await applyToTrips(deps, snapshot, after, consentStillGiven);\n  if (tripUpdate === null) return { status: \'skipped\', reason: \'consent\' };\n  const snapshotSaved = snapshotOutdated ? false : await deps.storage.writeSnapshot(snapshot);'], ['  if (tripUpdate === null) return { status: \'skipped\', reason: \'consent\' };\n  let tripUpdateFailure', '  let tripUpdateFailure']]],
  ['Y08 表に無い通貨も残す', SVC, [['isKnownCurrency: isCurrencyCode, available: args.available }', 'isKnownCurrency: () => true, available: args.available }']]],
  ['Y46 中継の応答の via を本文から読む', RESP, [["    via: 'relay',", "    via: (body.via as 'relay') ?? 'relay',"]]],
  ['Y29 前面復帰を「手動の再取得」の契機で呼ぶ', AUTO, [["void refresh('foreground').catch(() => undefined);", "void refresh('manual').catch(() => undefined);"]]],
  ['Y31 User-Agent に端末ごとの値（sessionId）を入れる', DEPS, [['buildUserAgent(FX_USER_AGENT_NAME, Constants.expoConfig?.version)', 'buildUserAgent(FX_USER_AGENT_NAME, String((Constants as { sessionId?: string }).sessionId))']]],
  ['Y33 旅行への書き込みに switchTripToAuto を使う', ACC, [["import { parseAutoRateValue, setActiveTripAutoRate, setActiveTripAutoRateInRows } from './trip-auto-rate';", "import { parseAutoRateValue, switchTripToAuto as setActiveTripAutoRate, setActiveTripAutoRateInRows } from './trip-auto-rate';"]]],
  ['Y34 旅行の一覧にアーカイブ済みも入れる（getAllTrips）', ACC, [["import { getActiveTrips, getTripById, type TripRow } from './trips';", "import { getAllTrips as getActiveTrips, getTripById, type TripRow } from './trips';"]]],
  ['Y35 Web：アーカイブ済みの旅行も一覧に入れる', ACC, [['    listTrips: async () => io.load().filter((t) => (t.archived_at ?? null) === null),', '    listTrips: async () => io.load(),']]],
  ['中-2 書き込みの SQL から rate_mode の条件を外す', AUTORATE, [["        AND rate_mode = 'auto'\n        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND is_active = 1", "        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND is_active = 1"]]],
  ['中-2 書き込みの SQL から manual_rate = 0 の条件を外す', AUTORATE, [["        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND is_active = 1", "        AND base_currency = $local\n        AND target_currency = $home\n        AND is_active = 1"]]],
  ['中-2 書き込みの SQL から L の条件を外す', AUTORATE, [["        AND base_currency = $local\n        AND target_currency = $home\n        AND is_active = 1", "        AND target_currency = $home\n        AND is_active = 1"]]],
  ['中-2 書き込みの SQL から H の条件を外す', AUTORATE, [["        AND target_currency = $home\n        AND is_active = 1", "        AND is_active = 1"]]],
  ['小-1 書き込みの SQL から is_active の条件を外す', AUTORATE, [["        AND is_active = 1\n        AND archived_at IS NULL", "        AND archived_at IS NULL"]]],
  ['小-1 書き込みの SQL から archived_at の条件を外す', AUTORATE, [["        AND is_active = 1\n        AND archived_at IS NULL", "        AND is_active = 1"]]],
  ['小-1 Web の書き込みから使用中の条件を外す', AUTORATE, [["if (r.id !== id || r.is_active !== 1 || (r.archived_at ?? null) !== null) return r;", "if (r.id !== id || (r.archived_at ?? null) !== null) return r;"]]],
  ['小-1 Web の書き込みからアーカイブの条件を外す', AUTORATE, [["if (r.id !== id || r.is_active !== 1 || (r.archived_at ?? null) !== null) return r;", "if (r.id !== id || r.is_active !== 1) return r;"]]],
  ['中-5 妥当性の確認を外す', APPLY, [['if (isImplausible(value.rate, guideRate)) {', 'if (false) {']]],
  ['中-5 別の組・値なしの判定を外す（同じ組の時だけ検査）', APPLY, [['  if (!same) {\n    const guideRate', '  if (same) {\n    const guideRate']]],
  ['中-5 上の境目（ちょうど 10 倍）を確認へ回す', APPLY, [['return rate > guide * factor || rate * factor < guide;', 'return rate >= guide * factor || rate * factor < guide;']]],
  ['中-5 下の境目（ちょうど 1/10）を確認へ回す', APPLY, [['return rate > guide * factor || rate * factor < guide;', 'return rate > guide * factor || rate * factor <= guide;']]],
  ['中-5 上の側を見ない', APPLY, [['return rate > guide * factor || rate * factor < guide;', 'return rate * factor < guide;']]],
  ['中-5 下の側を見ない', APPLY, [['return rate > guide * factor || rate * factor < guide;', 'return rate > guide * factor;']]],
  ['中-5 目安が無い時は通す（安全でない側）', APPLY, [['if (guide === null) return true;', 'if (guide === null) return false;']]],
  ['中-5 急変より妥当性を先に見る（理由が入れ替わる）', APPLY, [["reason: 'surge', guideRate: null }", "reason: 'implausible', guideRate: null }"]]],
  ['中-6 旅行：古い応答でも書く', APPLY, [["if (same && !isNewerThanStored(current, fetchedAt, now)) return { action: 'skip', reason: 'not_newer', tripId: active.id };", 'void 0;']]],
  ['中-6 旅行：同じ取得日時でも書く', APPLY, [['  return newMs > storedMs;', '  return newMs >= storedMs;']]],
  ['中-6 旅行：先の日付の値を根拠にする（時計が戻った跡で止まる）', APPLY, [['  if (storedMs > now.getTime() + FX_VALIDATION.futureToleranceMs) return true;\n  return newMs', '  return newMs']]],
  ['中-6 旅行：別の組の値とも比べる', APPLY, [["if (same && !isNewerThanStored(current, fetchedAt, now))", "if (!isNewerThanStored(current, fetchedAt, now))"]]],
  ['中-6 スナップショット：古い応答も保存する', SVC, [['const snapshotSaved = snapshotOutdated ? false : await deps.storage.writeSnapshot(snapshot);', 'const snapshotSaved = await deps.storage.writeSnapshot(snapshot);']]],
  ['中-6 スナップショット：古さを見ない', SVC, [['const snapshotOutdated = isOlderThanStored(validated.snapshot, prevSnapshot, after);', 'const snapshotOutdated = false;']]],
  ['中-6 スナップショット：同じ取得日時も古いとする', SVC, [['  return inMs < storedMs;', '  return inMs <= storedMs;']]],
  ['中-6 スナップショット：先の日付の保存を根拠にする', SVC, [['  if (storedMs > now.getTime() + FX_VALIDATION.futureToleranceMs) return false;\n  return inMs', '  return inMs']]],
  ['中-6 旅行へ新しい応答の値を使う（保存済みのスナップショットを使わない・INV-11）', SVC, [['const snapshot = snapshotOutdated && prevSnapshot !== null ? prevSnapshot : validated.snapshot;', 'const snapshot = validated.snapshot;']]],
  ['小-5 成功の保存の前に同意を読み直さない', SVC, [["if (!validated.ok) return fail('invalid');\n  if (!(await consentStillGiven())) return { status: 'skipped', reason: 'consent' };", "if (!validated.ok) return fail('invalid');"]]],
  ['小-5 失敗の記録の前に同意を読み直さない', SVC, [["    if (!(await consentStillGiven())) return { status: 'skipped', reason: 'consent' };\n    // 最後の成功", "    // 最後の成功"]]],
  ['小-5 旅行へ書く直前に同意を読み直さない', SVC, [['  if (!(await consentStillGiven())) return null;\n', '']]],
  ['小-6 状態が書けなかった時のメモを持たない', SVC, [['  else unsavedStates.set(storage, state);', '  else void 0;']]],
  ['小-6 メモを使わない', SVC, [['return memo !== undefined && attemptMs(memo) > attemptMs(stored) ? memo : stored;', 'return stored;']]],
  ['小-8 同意の版：今より新しい版も通す', SCORE, [['consentRaw.version === FX_CONSENT_VERSION', 'consentRaw.version >= FX_CONSENT_VERSION']]],
  ['小-8 同意の版：一致でなく「今の版以上」でよい', SCORE, [['    consentRaw.version === FX_CONSENT_VERSION &&\n    isAcceptedAtOk', '    consentRaw.version >= FX_CONSENT_VERSION &&\n    isAcceptedAtOk']]],
  ['小-8 同意の acceptedAt：未来を通す', SCORE, [['return ms !== null && ms <= now.getTime() + FX_VALIDATION.futureToleranceMs;', 'return ms !== null;']]],
  ['小-8 同意の acceptedAt：許容ちょうどを通さない', SCORE, [['ms <= now.getTime() + FX_VALIDATION.futureToleranceMs;', 'ms < now.getTime() + FX_VALIDATION.futureToleranceMs;']]],
  ['小-8 同意の acceptedAt：保存先の時計を渡さない', 'src/lib/fx/fx-storage-core.ts', [['parseStoredSettings(await read(FX_KV_KEYS.settings), options.now?.() ?? new Date())', 'parseStoredSettings(await read(FX_KV_KEYS.settings))']]],
  ['小-9 通信を出す関数で Web の本番を見ない', SVC, [['if (deps.available !== undefined && !deps.available()) return', 'if (false) return']]],
  ['小-9 ネイティブの依存が available を渡さない', DEPS, [['        available: () => fxAvailableOnPlatform(Platform.OS, __DEV__),\n', '']]],
  ['小-9 Web の依存が常に available', DEPSWEB, [['available: () => fxAvailableOnPlatform(Platform.OS, __DEV__),', 'available: () => true,']]],
  ['store：古くて書かなかった応答が確認待ちを外す', STORE, [["  if (update.kind === 'skipped' && update.reason === 'not_newer') return current;\n", '']]],
  ['静的（中-1）画面が use-fx-deps を import する', 'src/utils/analytics-core.ts', [['/**\n * 分析画面（`analytics.tsx`）の集計・グラフ表示用の純粋関数。', "import '@/hooks/use-fx-deps';\n/**\n * 分析画面（`analytics.tsx`）の集計・グラフ表示用の純粋関数。"]]],
  ['静的（中-1）為替の部品が動的 import を使う', USEFX, [["import { useCallback } from 'react';", "import { useCallback } from 'react';\nvoid import('@/lib/fx/fx-' + 'source');"]]],
  ['静的（中-1）fetch の呼び手を増やす', USEFX, [["import { useCallback } from 'react';", "import { useCallback } from 'react';\nvoid fetch('x');"]]],
  ['静的（中-1）use-fx が runFxAndApply 以外の入口を画面へ出す（camera が use-fx を import）', 'src/components/camera/CameraPreview.native.tsx', [["import { CameraView, useCameraPermissions } from 'expo-camera';", "import { CameraView, useCameraPermissions } from 'expo-camera';\nimport { useFx } from '@/hooks/use-fx';\nvoid useFx;"]]],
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
  if (r.error && r.error.code === 'ETIMEDOUT') return { stopped: true, why: '時間切れ', failed: [] };
  const out = `${r.stdout}\n${r.stderr}`;
  const failed = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const fail = Number((/^ℹ fail (\d+)/m.exec(out) ?? [])[1] ?? NaN);
  if (Number.isNaN(fail)) return { stopped: true, why: '試験が走らなかった', failed };
  return { stopped: fail > 0 || r.status !== 0, why: fail > 0 ? `${fail}件が落ちた` : '', failed };
}

const picks = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n));
const targets = M.map((m, i) => [i + 1, m]).filter(([n]) => picks.length === 0 || picks.includes(n));

// 元の試験が通ることを先に確かめる（通らない状態で変異を回すと全部「止まった」に見える）
const base = runTests();
if (base.stopped) {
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
    row = { n, label, file, stopped: r.stopped, why: r.why, by: r.failed.slice(0, 2) };
  } catch (e) {
    row = { n, label, file, stopped: false, why: `検査の失敗：${e.message}`, by: [], broken: true };
  } finally {
    writeFileSync(path, buf);
    originals.delete(file);
  }
  rows.push(row);
  console.log(`${row.broken ? 'BROKEN ' : row.stopped ? 'stopped' : 'ESCAPED'} ${String(n).padStart(2)} ${label}${row.stopped ? `  ← ${row.by[0] ?? row.why}` : `  (${row.why})`}`);
}

const escaped = rows.filter((r) => !r.stopped);
console.log(`\n変異 ${rows.length} 件：止まった ${rows.filter((r) => r.stopped).length}・すり抜け ${escaped.length}`);
process.exit(escaped.length === 0 ? 0 : 1);
