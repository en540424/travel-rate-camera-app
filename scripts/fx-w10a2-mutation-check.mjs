/**
 * W-10a2 の変異検査：W-10a2（レビュー d7bed2a の指摘への対応：新中-D・新中-E・小-4〜小-12）で足した規則を1か所ずつ壊し、
 * W-10a2 の試験が落ちる（＝その規則を見張っている）ことを確かめる。W-09 の150件・W-10a の104件は `fx-w09-mutation-check.mjs`・`fx-w10-mutation-check.mjs` が別に持つ。
 *   node scripts/fx-w10a2-mutation-check.mjs            全部
 *   node scripts/fx-w10a2-mutation-check.mjs 3 12       番号を指定
 *   node scripts/fx-w10a2-mutation-check.mjs --check    from が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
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
  'src/lib/fx/fx-storage-w10a2.test.mjs',
  'src/lib/fx/fx-actions-w10a2.test.mjs',
  'src/lib/fx/fx-stored-w10a2.test.mjs',
  'src/lib/fx/fx-stored-full-w10a2.test.mjs',
  'src/hooks/use-fx-actions-w10a2.test.mjs',
  'src/lib/fx/fx-static-w09.test.mjs',
  'src/lib/fx/fx-actions-w10a.test.mjs',
  'src/lib/fx/fx-screen-core-w10a.test.mjs',
  'src/lib/fx/fx-storage-w10a.test.mjs',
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
const STATIC = 'src/lib/fx/fx-static-w09.test.mjs';
const CONFIG = 'src/config/fx.ts';
const SNAPC = 'src/lib/fx/fx-snapshot-core.ts';

/**
 * [番号の見出し, ファイル, [[from, to], …]]
 * 等しい変異（振る舞いが変わらない）と判断して入れなかった物：
 *  - 「同意の書き込みが成功した時、取り消しが並んでいても印を消す」（`lane.pendingRevokes === 0` の条件を外す）：取り消しが並んでいる間は `pendingRevokes > 0` が印を保つので、
 *    消えるのは `revokeUnconfirmed` だけで、並んでいる取り消しの結果がその後に `revokeUnconfirmed` を決め直す＝外から見える振る舞いが同じ
 *  - 「describeConfirm の shown から `activeTripId !== null` を外す」：確認待ちの `tripId` は数で null にならない＝`null` との比べは必ず偽で同じ
 *  - 「検査が toLowerCase をたどらない」：キーの形の検査は大文字小文字を区別しない（`/i`）ので、`'FX_SETTINGS_V1'.toLowerCase()` は `toLowerCase` をたどらなくても、中の文字列そのもので見つかる＝振る舞いが同じ
 *  - レビューの Q08（読み直しの `raw as string | null`）・Q10（メモの `lastError`）・Q39（hook が `storage` の skipped も写す）：W-10a の一覧に理由つきで書いた等しい変異（`parseJson` は文字列以外を弾く・
 *    メモの `lastError` は `stateAfterFailure`/`stateAfterSuccess` が必ず上書きする・`reduceRunResult` は `stored` の無い skipped を変えない）
 */
const M = [
  /* ── 新中-D：設定の書き込みの列・打ち切り・取り消しの印（fx-storage-core・config/fx） ── */
  ['D01 打ち切りを置かない（返らない書き込みで列が止まる）', SCORE, [['        }, writeTimeoutMs);', '        }, 3_000);']]],
  ['D02 打ち切った書き込みを「書けた（true）」にする', SCORE, [['          lane.outstanding.add(gen);\n          resolve(false);', '          lane.outstanding.add(gen);\n          resolve(true);']]],
  ['D03 打ち切りの値を渡された値でなく 0 にする（options.writeTimeoutMs を無視）', SCORE, [['const writeTimeoutMs = options.writeTimeoutMs ?? FX_STORAGE.settingsWriteTimeoutMs;', 'const writeTimeoutMs = options.writeTimeoutMs ?? 0;']]],
  ['D04 打ち切りの既定を config の値でなく別の値にする', SCORE, [['const writeTimeoutMs = options.writeTimeoutMs ?? FX_STORAGE.settingsWriteTimeoutMs;', 'const writeTimeoutMs = options.writeTimeoutMs ?? 100;']]],
  ['D05 config：打ち切りを長すぎる値にする（画面の待ちを固める）', CONFIG, [['settingsWriteTimeoutMs: 5 * 1000,', 'settingsWriteTimeoutMs: 31 * 1000,']]],
  ['D06 取り消しの印を列に並ぶ前に立てない', SCORE, [['        lane.pendingRevokes += 1;\n', '        lane.pendingRevokes += 0;\n']]],
  ['D07 取り消しの印を、結果が出た後も下ろさない（pendingRevokes を戻さない）', SCORE, [['        if (consent === null) lane.pendingRevokes -= 1;\n', '']]],
  ['D08 取り消しが書けなかった後の印（unconfirmed）を立てない', SCORE, [['      if (consent === null) lane.revokeUnconfirmed = !written || (lane.pendingRevokes > 0 && lane.revokeUnconfirmed);', '      if (consent === null) lane.revokeUnconfirmed = false;']]],
  ['D09 取り消しが書けた後も印（unconfirmed）を残す', SCORE, [['      if (consent === null) lane.revokeUnconfirmed = !written || (lane.pendingRevokes > 0 && lane.revokeUnconfirmed);', '      if (consent === null) lane.revokeUnconfirmed = true;']]],
  ['D10 書けた同意でも印を消さない', SCORE, [['      else if (written && lane.pendingRevokes === 0) {\n        lane.revokeUnconfirmed = false;', '      else if (false) {\n        lane.revokeUnconfirmed = false;']]],
  ['D11 書けていない同意（打ち切り・失敗）でも印を消す（同意として扱う）', SCORE, [['      else if (written && lane.pendingRevokes === 0) {\n        lane.revokeUnconfirmed = false;', '      else if (lane.pendingRevokes === 0) {\n        lane.revokeUnconfirmed = false;']]],
  ['D12 順の逆転の書き直しをしない', SCORE, [['            if (written && (newer || staleConsent)) {', '            if (false) {']]],
  ['D13 書き直しの条件を「同じ番号以上」にする（新しい書き込みが無くても書き直す）', SCORE, [['const newer = lane.confirmedGen > gen && lane.confirmed !== null;', 'const newer = lane.confirmedGen >= gen && lane.confirmed !== null;']]],
  ['D14 確かめた中身を、古い番号の書き込みでも上書きする（確かめた番号の比べを外す）', SCORE, [['      if (written && gen > lane.confirmedGen) {', '      if (written) {']]],
  ['D15 書き直す間の印を立てない', SCORE, [['const holdMark = newer && (lane.confirmed?.consent ?? null) === null;', 'const holdMark = false;']]],
  ['D16 返っていない打ち切りの書き込みがある間の印を使わない', SCORE, [['  for (const gen of lane.outstanding) if (gen < lane.confirmedGen) return true;', '  void lane.outstanding;']]],
  ['D17 打ち切った書き込みを返っていない物として覚えない', SCORE, [['          lane.outstanding.add(gen);\n', '']]],
  ['D18 返っていない物の印を、確かめた中身が同意ありでも効かせる', SCORE, [['  if (lane.confirmed === null || (lane.confirmed.consent ?? null) !== null) return false;\n', '  if (lane.confirmed === null) return false;\n']]],
  ['D19 同じ置き場の別の FxStorage が同じ列・印を使わない（identity を渡さない）', SCORE, [['    identity: io,\n', '']]],
  ['D20 保存してある定期更新が無い時を false にする', SCORE, [['      if (!isRecord(parsed)) return null;\n      return typeof parsed.periodicUpdate', '      if (!isRecord(parsed)) return false;\n      return typeof parsed.periodicUpdate']]],
  ['D21 保存してある定期更新の欄が無い・形が違う時を false にする', SCORE, [["parsed.periodicUpdate === 'boolean' ? parsed.periodicUpdate : null", "parsed.periodicUpdate === 'boolean' ? parsed.periodicUpdate : false"]]],
  ['D22 定期更新の書き込みが失敗した時にも取り消しの印を立てる', SCORE, [['    writePeriodicUpdate: (periodicUpdate) => enqueueSettingsWrite((current) => ({ ...current, periodicUpdate })),', "    writePeriodicUpdate: async (periodicUpdate) => {\n      const written = await enqueueSettingsWrite((current) => ({ ...current, periodicUpdate }));\n      if (!written) laneOf(io).revokeUnconfirmed = true;\n      return written;\n    },"]]],
  ['D23 同意の書き込みが失敗した時にも取り消しの印を立てる', SCORE, [['      else if (written && lane.pendingRevokes === 0) {\n        lane.revokeUnconfirmed = false;', '      else if (!written) lane.revokeUnconfirmed = true;\n      else if (written && lane.pendingRevokes === 0) {\n        lane.revokeUnconfirmed = false;']]],

  /* ── 新中-E・小-11：確認の決め（fx-actions-core） ── */
  ['E01 書く直前に旅行を読み直さない', ACT, [['        const row = await deps.readTrip(pending.tripId);\n        if (!isWritableTarget(row, value, now)) return { ok: false, reason: \'changed\' };\n', '']]],
  ['E02 削除済み（null）の旅行へも書く', ACT, [['  if (row === null) return false;\n  if ((row.archived_at', '  if (row === null) return true;\n  if ((row.archived_at']]],
  ['E03 アーカイブ済みの旅行へも書く', ACT, [['  if ((row.archived_at ?? null) !== null) return false;\n', '']]],
  ['E04 手動へ切り替え済みの旅行へも書く', ACT, [["  if (rateModeOf(row.rate_mode) !== 'auto') return false;\n", '']]],
  ['E05 L が変わった旅行へも書く', ACT, [['  if (row.base_currency !== value.local || row.target_currency !== value.home) return false;', '  if (row.target_currency !== value.home) return false;']]],
  ['E06 H が変わった旅行へも書く', ACT, [['  if (row.base_currency !== value.local || row.target_currency !== value.home) return false;', '  if (row.base_currency !== value.local) return false;']]],
  ['E07 確認待ちの値より新しい値が入っている旅行へも書く', ACT, [['  return isNewerForTrip(row, value, now);\n}', '  return true;\n}']]],
  ['E08 同じ取得日時の旅行には書かない（比べを >= にする）', APPLY, [['  return newMs > storedMs;', '  return newMs >= storedMs;']]],
  ['E09 新しさの比べを逆にする（古い値の旅行へ書かない）', APPLY, [['  return newMs > storedMs;', '  return newMs < storedMs;']]],
  ['E10 確認待ちを書く前でなく後に消す（二重に押した 2 回目も書く）', ACT, [['      deps.pending.clear();\n      if (decision !== \'use\') return { ok: true, applied: false };', '      if (decision !== \'use\') {\n        deps.pending.clear();\n        return { ok: true, applied: false };\n      }'], ['        const changed = await deps.confirmTripAutoRate(pending.tripId, value, now);\n', '        const changed = await deps.confirmTripAutoRate(pending.tripId, value, now);\n        deps.pending.clear();\n']]],
  ['E11 読み直しが投げた時に書く', ACT, [["        const row = await deps.readTrip(pending.tripId);", "        const row = await deps.readTrip(pending.tripId).catch(() => null as never);"]]],
  ['E12 読み直しの結果が「変わった」でも changed でなく成功を返す', ACT, [['        if (!isWritableTarget(row, value, now)) return { ok: false, reason: \'changed\' };', '        if (!isWritableTarget(row, value, now)) return { ok: true, applied: false };']]],
  ['E13 同意の状態を読む呼び出しが投げた時に書く（A13）', ACT, [["        consent = 'unreadable';", "        consent = 'present';"]]],
  ['E14 readView：定期更新の読みが投げた時に false にする', ACT, [['storage.readPeriodicUpdate().catch((): boolean | null => null)', 'storage.readPeriodicUpdate().catch((): boolean | null => false)']]],
  ['E15 結果の文：write_error で保存済みの値を組み直さない', SCREEN, [["return { noticeKey: FX_KEYS.confirmWriteError, failure: true, closeConfirm: true, refreshStored: true };", "return { noticeKey: FX_KEYS.confirmWriteError, failure: true, closeConfirm: true, refreshStored: false };"]]],
  ['E16 結果の文：changed で保存済みの値を組み直さない', SCREEN, [["return { noticeKey: FX_KEYS.confirmChanged, failure: false, closeConfirm: true, refreshStored: true };", "return { noticeKey: FX_KEYS.confirmChanged, failure: false, closeConfirm: true, refreshStored: false };"]]],
  ['E17 結果の文：成功でも保存済みの値を組み直す', SCREEN, [["  if (outcome.ok) return { noticeKey: outcome.applied ? FX_KEYS.confirmDone : null, failure: false, closeConfirm: true, refreshStored: false };", "  if (outcome.ok) return { noticeKey: outcome.applied ? FX_KEYS.confirmDone : null, failure: false, closeConfirm: true, refreshStored: true };"]]],
  ['E18 確認を、確認待ちの旅行が今の旅行でなくても見せる', SCREEN, [['    shown: ctx.activeTripId !== null && pending.tripId === ctx.activeTripId,', '    shown: true,']]],
  ['E19 確認を、確認待ちの旅行が今の旅行の時に見せない（逆）', SCREEN, [['    shown: ctx.activeTripId !== null && pending.tripId === ctx.activeTripId,', '    shown: ctx.activeTripId !== null && pending.tripId !== ctx.activeTripId,']]],

  /* ── 小-4・小-5・小-6・小-7・小-8：模擬の門・急変の印・国内・既定・先の取得日時 ── */
  ['S01 通信しない反映で、模擬の値を旅行へ入れる（門を外す）', SVC, [["  if (!isAllowedSnapshot(snapshot, deps.source.id === 'mock')) return null;\n", '']]],
  ['S02 通信しない反映で、模擬の門をいつも「模擬を許す」にする', SVC, [["isAllowedSnapshot(snapshot, deps.source.id === 'mock')", 'isAllowedSnapshot(snapshot, true)']]],
  ['S03 通信しない反映で、模擬の門をいつも「模擬を許さない」にする', SVC, [["isAllowedSnapshot(snapshot, deps.source.id === 'mock')", 'isAllowedSnapshot(snapshot, false)']]],
  ['S04 模擬の判定を provider だけにする（via を見ない）', SNAPC, [["  return allowMock === true || (snapshot.provider !== 'mock' && snapshot.via !== 'mock');", "  return allowMock === true || snapshot.provider !== 'mock';"]]],
  ['S05 模擬の判定を via だけにする（provider を見ない）', SNAPC, [["  return allowMock === true || (snapshot.provider !== 'mock' && snapshot.via !== 'mock');", "  return allowMock === true || snapshot.via !== 'mock';"]]],
  ['S06 作成の値：模擬の値にも ok を返す（門を外す）', SCREEN, [["  if (!isAllowedSnapshot(snapshot, options.allowMock === true)) return { status: 'no_pair' };\n", '']]],
  ['S07 作成の値：模擬を許す指定を無視していつも許す', SCREEN, [['isAllowedSnapshot(snapshot, options.allowMock === true)', 'isAllowedSnapshot(snapshot, true)']]],
  ['S08 作成の値：模擬を許す指定を無視していつも許さない', SCREEN, [['isAllowedSnapshot(snapshot, options.allowMock === true)', 'isAllowedSnapshot(snapshot, false)']]],
  ['S09 作成の値：急変の印（suspect）を見ない', SCREEN, [["  if (decideTripAutoUpdate(null, value, snapshot.suspect) === 'confirm') return { status: 'confirm', value, guideRate: guide, staleness };\n", '']]],
  ['S10 作成の値：急変の印を L だけ見る', SCREEN, [['decideTripAutoUpdate(null, value, snapshot.suspect)', "decideTripAutoUpdate(null, { ...value, home: value.local }, snapshot.suspect)"]]],
  ['S11 作成の値：急変の印を H だけ見る', SCREEN, [['decideTripAutoUpdate(null, value, snapshot.suspect)', "decideTripAutoUpdate(null, { ...value, local: value.home }, snapshot.suspect)"]]],
  ['S12 手動→自動：国内の旅行にも入口を出す', SCREEN, [['  if (ctx.local === ctx.home) return hidden;\n', '']]],
  ['S13 手動→自動：外貨の旅行の入口を出さない（比べを逆にする）', SCREEN, [['  if (ctx.local === ctx.home) return hidden;', '  if (ctx.local !== ctx.home) return hidden;']]],
  ['S14 同意の画面：Pro+ にも定期更新の選びを出さない（2026-12-06：Pro+ の同意は常に明示の選び。既定の on の `defaultOn` は無くした）', SCREEN, [['periodicChoice: { shown: periodic },', 'periodicChoice: { shown: false },']]],
  ['S15 同意の画面：Pro にも定期更新の選びを出す（2026-12-06：選びを出すのは Pro+ だけ）', SCREEN, [['periodicChoice: { shown: periodic },', 'periodicChoice: { shown: true },']]],
  ['S16 同意の画面：無料版にも説明を出す（C15）', SCREEN, [["  if (access.blocked === 'free') return none('free');\n  if (consent === 'present') return none('already');", "  if (consent === 'present') return none('already');"]]],
  ['S17 先の取得日時を先と見ない（0 日前と見せる）', SCREEN, [['const fetchedInFuture = fetchedMs !== null && Number.isFinite(ctx.now.getTime()) && fetchedMs > ctx.now.getTime() + FX_DISPLAY.futureNoticeToleranceMs;', 'const fetchedInFuture = false;']]],
  ['S18 先の取得日時の日数を出す（null にしない）', SCREEN, [['const days = hasValue && !fetchedInFuture ? daysAgo(p.fetchedAt, ctx.now) : null;', 'const days = hasValue ? daysAgo(p.fetchedAt, ctx.now) : null;']]],
  ['S19 先の取得日時の文を出さない', SCREEN, [['const noticeKey = ageNoticeKey ?? (fetchedInFuture ? FX_KEYS.noticeFutureFetched : null);', 'const noticeKey = ageNoticeKey;']]],
  ['S20 今ちょうどの取得日時も先と見る（>= にする）', SCREEN, [['fetchedMs > ctx.now.getTime() + FX_DISPLAY.futureNoticeToleranceMs;', 'fetchedMs >= ctx.now.getTime() + FX_DISPLAY.futureNoticeToleranceMs;']]],
  ['S21 先の取得日時の文が古さの注意を隠す', SCREEN, [['const noticeKey = ageNoticeKey ?? (fetchedInFuture ? FX_KEYS.noticeFutureFetched : null);', 'const noticeKey = fetchedInFuture ? FX_KEYS.noticeFutureFetched : ageNoticeKey;']]],

  /* ── 小-9・小-12：メモ・取得・反映（fx-service・fx-apply-core） ── */
  ['M01 読めなかった試みのメモを保存先でなく FxStorage ごとにする', SVC, [['const memoKey = (storage: FxStorage): object => storage.identity ?? storage;', 'const memoKey = (storage: FxStorage): object => storage;']]],
  ['M02 メモの鍵がいつも同じ（別の置き場のメモが見える）', SVC, [['const memoKey = (storage: FxStorage): object => storage.identity ?? storage;', 'const memoKey = (_storage: FxStorage): object => SHARED_MEMO_KEY;\nconst SHARED_MEMO_KEY = {};']]],
  ['M03 Q12：2 回目からの読めなかった試みを数えない', SVC, [['      unsavedStates.set(memoKey(deps.storage), {', '      if (!unsavedStates.has(memoKey(deps.storage))) unsavedStates.set(memoKey(deps.storage), {']]],
  ['M04 Q14：読めなかった試みの時刻に取得の前の時刻を使う', SVC, [["unsavedStates.set(memoKey(deps.storage), { ...stateAfterFailure(prevState, 'network', after),", "unsavedStates.set(memoKey(deps.storage), { ...stateAfterFailure(prevState, 'network', now),"]]],
  ['M05 Q15：取り消しで捨てた取得の試みもメモに残す', SVC, [["    return { status: 'skipped', reason: 'consent' };\n  };", "    unsavedStates.set(memoKey(deps.storage), { ...stateAfterFailure(prevState, 'network', after), tripUpdateFailure: prevState.tripUpdateFailure });\n    return { status: 'skipped', reason: 'consent' };\n  };"]]],
  ['M06 Q35：0 件の後の読み直しの計画を 1970 年で立てる', SVC, [['    const again = planTripAutoApply([row], snapshot, now);', '    const again = planTripAutoApply([row], snapshot, new Date(0));']]],
  ['M07 R13：取得が、動いている通信しない反映を待たない', SVC, [['  const waitFor = storedInflight;', '  const waitFor = null as Promise<FxRunResult> | null;']]],
  ['M08 P02：確認が要る値は古さを見ない（14 日超で確認を立てる）', APPLY, [["  if (plan.action === 'skip') return plan;\n  if (fxStaleness(", "  if (plan.action !== 'write') return plan;\n  if (fxStaleness("]]],

  /* ── 小-12：hook の結線（use-fx・use-fx-actions） ── */
  ['H01 F01：操作の hook がプランをいつも pro_plus にする', USEACT, [["  const tier: PlanTier = hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';\n  const { confirmTripAutoRate } = useTrips();", "  const tier: PlanTier = 'pro_plus';\n  const { confirmTripAutoRate } = useTrips();"]]],
  ['H02 F01：操作の hook が Pro を pro_plus にする', USEACT, [["  const tier: PlanTier = hasProPlus ? 'pro_plus' : hasPro ? 'pro' : 'free';\n  const { confirmTripAutoRate } = useTrips();", "  const tier: PlanTier = hasPro ? 'pro_plus' : 'free';\n  const { confirmTripAutoRate } = useTrips();"]]],
  ['H03 F02：操作の hook が Web の本番でも使えると返す', USEACT, [['        available: () => (deps.available === undefined ? true : deps.available()),', '        available: () => true,']]],
  ['H04 F02：操作の hook が省略を使えないと返す', USEACT, [['        available: () => (deps.available === undefined ? true : deps.available()),', '        available: () => (deps.available === undefined ? false : deps.available()),']]],
  ['H05 F04：操作の hook が確認待ちを消さない', USEACT, [['          clear: () => useFxStore.getState().clearPendingSurge(),', '          clear: () => undefined,']]],
  ['H06 操作の hook が書く直前の読み直しをしない（いつも書ける旅行を返す）', USEACT, [['        readTrip: (id) => deps.trips.getTrip(id),', "        readTrip: async () => ({ rate_mode: 'auto', base_currency: 'USD', target_currency: 'JPY', archived_at: null, auto_rate_fetched_at: null }),"]]],
  ['H07 E03：use-fx が stored にいつも pro_plus を渡す', USEFX, [['        ? await runFxStored(deps, { tier: request.tier })', "        ? await runFxStored(deps, { tier: 'pro_plus' })"]]],

  /* ── 小-10：置き場のキーの検査そのもの（fx-static-w09.test.mjs の検査と感度の試験） ── */
  ['K-A 検査が .js・.mjs を見ない', STATIC, [['const isKeyScanned = (f) => /\\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(f)', 'const isKeyScanned = (f) => /\\.(ts|tsx)$/.test(f)']]],
  ['K-B 検査が lib/fx の中をすべて免除する', STATIC, [['const isKeyScanned = (f) => /\\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(f) && !isTest(f) && f !== STORAGE_KEY_OWNER;', 'const isKeyScanned = (f) => /\\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(f) && !isTest(f) && !/^lib\\/fx\\//.test(f);']]],
  ['K-C 検査が join をたどらない', STATIC, [["        if (method === 'join') {", "        if (method === 'joinX') {"]]],
  ['K-D 検査が + の連結をたどらない', STATIC, [['      if (k === tsMod.SyntaxKind.PlusToken) {\n        const l = ev(node.left, depth + 1);', '      if (false) {\n        const l = ev(node.left, depth + 1);']]],
  ['K-E 検査が const の名前をたどらない', STATIC, [['    if (tsMod.isIdentifier(node)) {\n      if (env.has(node.text)) return env.get(node.text);\n      const init = consts.get(node.text);\n      return init === undefined || init === null ? null : ev(init, depth + 1);\n    }\n', '']]],
  ['K-G 検査が 3 つのキーのうち state を見ない', STATIC, [['const STORAGE_KEY_PATTERN = /^(?:[a-z0-9_-]+:)?fx_(?:settings|snapshot|state)_v\\d+$/i;', 'const STORAGE_KEY_PATTERN = /^(?:[a-z0-9_-]+:)?fx_(?:settings|snapshot)_v\\d+$/i;']]],
  ['K-H 検査がキーの形でなく fx_settings の語だけで見つける（誤検出）', STATIC, [['const STORAGE_KEY_PATTERN = /^(?:[a-z0-9_-]+:)?fx_(?:settings|snapshot|state)_v\\d+$/i;', 'const STORAGE_KEY_PATTERN = /fx_(?:settings|snapshot|state)/i;']]],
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
