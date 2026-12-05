/**
 * W-10a3 の変異検査：W-10a3（W-10a2 の確認の検品への対応：中-F・小-13〜小-23）で足した規則を1か所ずつ壊し、W-10a3 の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * W-09 の150件・W-10a の104件・W-10a2 の85件は `fx-w09-`・`fx-w10-`・`fx-w10a2-mutation-check.mjs` が別に持つ（W-10a3 で移った `from` の文字列は直してある）。
 *   node scripts/fx-w10a3-mutation-check.mjs            全部
 *   node scripts/fx-w10a3-mutation-check.mjs 3 12       番号を指定
 *   node scripts/fx-w10a3-mutation-check.mjs --check    from が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた。「時間切れ」「試験が走らなかった」は止まった数に入れず別に数える（W-10b2・U5：時間切れ・走らなかった物は、試験が変異を見張った証拠にならない。終了コードは、すり抜けがあれば 1・無くて未確認があれば 3）。「すり抜け」＝試験が通った。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す（CLAUDE.md の「規則を変えたら」と同じ考え方）。
 * - 動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。
 * - 全部の順の格子のうち、書き直しを 1 本まで含む格子（`fx-storage-lattice-full-w10a3.test.mjs`・約 90 秒）は、変異ごとには流さない（短い格子 `fx-storage-lattice-w10a3.test.mjs` は流す）。
 */
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = [
  'src/db/queries/trip-write-flow-w10a3.test.mjs',
  'src/lib/fx/fx-storage-lattice-w10a3.test.mjs',
  'src/lib/fx/fx-actions-w10a3.test.mjs',
  'src/hooks/use-fx-actions-w10a3.test.mjs',
  'src/lib/fx/fx-storage-w10a2.test.mjs',
  'src/lib/fx/fx-storage-w10a.test.mjs',
  'src/lib/fx/fx-actions-w10a2.test.mjs',
  'src/lib/fx/fx-actions-w10a.test.mjs',
  'src/lib/fx/fx-screen-core-w10a.test.mjs',
  'src/hooks/use-fx-actions-w10a2.test.mjs',
  'src/lib/fx/fx-static-w09.test.mjs',
];
const TIMEOUT_MS = 180_000;

const APPLY = 'src/lib/fx/fx-apply-core.ts';
const USEACT = 'src/hooks/use-fx-actions.ts';
const SCORE = 'src/lib/fx/fx-storage-core.ts';
const ACT = 'src/lib/fx/fx-actions-core.ts';
const SCREEN = 'src/lib/fx/fx-screen-core.ts';
const STATIC = 'src/lib/fx/fx-static-w09.test.mjs';
const CONFIG = 'src/config/fx.ts';
const AUTORATE = 'src/db/queries/trip-auto-rate.ts';
const FLOW = 'src/db/queries/trip-write-flow.ts';

/**
 * [番号の見出し, ファイル, [[from, to], …]]
 * 等しい変異と判断して入れなかった物：
 *  - `isRevoked` の `lane.confirmed.consent` の比べ・`outstanding` の番号の比べの細部：W-10a2 の D16〜D18 が持つ
 *  - hook の `now: deps.now` の `useMemo` の依存：`now` は `deps` の一部で、`deps` が変われば作り直す
 *  - 「同意が書けた時、最後が取り消しでも印（`revoked`）を下ろす」（`if (lane.intent === 'consent')` の条件を外す）：`written && lane.pendingRevokes === 0` の時に `intent` が取り消しになる道が無い。
 *    列は 1 本で、取り消しを呼んだ後の同意の完了は、その取り消しの完了の前（`pendingRevokes > 0`）に必ず来る。全部の順の格子（S の節 79 万・書き直し 2 本まで 416 万）でも、この条件で印が下りる節は 0
 *    （条件は、将来の変更で順が崩れた時の防御として残してある）
 *  - 「SQL の `COALESCE(…, 0)` の既定を 1 にする」：条件の式は、`strftime` が読める取得日時（`assertAutoRateValue` が通した値）では NULL にならない（`IS`・`IS NOT NULL` は常に 0/1・
 *    比べは両辺が非 NULL）。NULL にならない式の既定は効かない（読めない取得日時は `assertAutoRateValue` が弾く）
 */
const M = [
  ['A01 最後の同意の操作（intent）を立てない', SCORE, [['      lane.intent = consent === null ? \'revoke\' : \'consent\';\n', '      lane.intent = lane.intent;\n']]],
  ['A02 最後が取り消しでも、列の書き込みが同意を null にしない', SCORE, [['      const next = lane.intent === \'revoke\' ? { ...built, consent: null } : built;', '      const next = built;']]],
  ['A03 列の書き込みがいつも同意を null にする（同意が書けない）', SCORE, [['      const next = lane.intent === \'revoke\' ? { ...built, consent: null } : built;', '      const next = { ...built, consent: null };']]],
  ['A04 列の書き込みが、intent でなく取り消しの印（pendingRevokes）で決める', SCORE, [['      const next = lane.intent === \'revoke\' ? { ...built, consent: null } : built;', '      const next = lane.pendingRevokes > 0 ? { ...built, consent: null } : built;']]],
  ['A05 取り消しの印（revoked）を立てない', SCORE, [['        lane.pendingRevokes += 1;\n        lane.revoked = true;\n', '        lane.pendingRevokes += 1;\n']]],
  ['A06 取り消しが書けた時に印（revoked）を下ろす', SCORE, [['      if (consent === null) lane.revokeUnconfirmed = !written || (lane.pendingRevokes > 0 && lane.revokeUnconfirmed);', '      if (consent === null) {\n        lane.revokeUnconfirmed = !written || (lane.pendingRevokes > 0 && lane.revokeUnconfirmed);\n        if (written) lane.revoked = false;\n      }']]],
  ['A08 同意が書けても印を下ろさない', SCORE, [['        if (lane.intent === \'consent\') lane.revoked = false;', '        void 0;']]],
  ['A09 書けた取り消しの後の読み（readSettings）が同意を外さない', SCORE, [['      return lane.revoked ? stripConsent(settings) : settings;', '      return settings;']]],
  ['A10 書けた取り消しの後の読み（readSettingsChecked）が同意を外さない', SCORE, [['      return { ok: true, settings: lane.revoked ? stripConsent(settings) : settings };', '      return { ok: true, settings };']]],
  ['A11 書けた取り消しの後の readConsentStatus が同意なしにしない', SCORE, [['      if (isRevoked(lane) || lane.revoked) return \'none\';', '      if (isRevoked(lane)) return \'none\';']]],
  ['A12 書けた取り消しの後の読みが、設定でなく null を返す（定期更新の欄も消える）', SCORE, [['  return settings === null ? null : { ...settings, consent: null };', '  return null;']]],
  ['A13 書けた取り消しの後の読みが、同意を外さずに定期更新を消す', SCORE, [['  return settings === null ? null : { ...settings, consent: null };', '  return settings === null ? null : { ...settings, consent: null, periodicUpdate: undefined } as FxSettings;']]],
  ['A14 印が効いている間の readPeriodicUpdate が置き場の値を返す（小-16）', SCORE, [['      if (isRevoked(laneOf(io))) return null;\n      const parsed = parseJson(raw);', '      const parsed = parseJson(raw);']]],
  ['A15 取り消しが書けた後の readPeriodicUpdate が null を返す', SCORE, [['      if (isRevoked(laneOf(io))) return null;\n      const parsed = parseJson(raw);', '      if (isRevoked(laneOf(io)) || laneOf(io).revoked) return null;\n      const parsed = parseJson(raw);']]],
  ['A16 後から届いた時、最後が取り消しでも書き直さない（新しい物が無い時）', SCORE, [['            if (written && (newer || staleConsent)) {', '            if (written && newer) {']]],
  ['A17 後から届いた時、最後が取り消しなら新しい物があっても取り消しの書き直しだけ', SCORE, [['            if (written && (newer || staleConsent)) {', '            if (written && staleConsent) {']]],
  ['A18 書き直しが確かめた中身でなく読み直した中身を書く', SCORE, [['enqueueSettingsWrite((current) => (newer ? { ...lane.confirmed } : { ...current }))', 'enqueueSettingsWrite((current) => ({ ...current }))']]],
  ['A19 書き直す間の印（holds）を数えない', SCORE, [['              if (holdMark) lane.holds += 1;\n', '']]],
  ['A20 isRevoked が書き直しの間（holds）を見ない', SCORE, [['  if (lane.pendingRevokes > 0 || lane.holds > 0 || lane.revokeUnconfirmed) return true;', '  if (lane.pendingRevokes > 0 || lane.revokeUnconfirmed) return true;']]],
  ['A21 書き直しが失敗しても印（unconfirmed）を立てない', SCORE, [["                  if (!(lane.intent === 'consent' && (lane.confirmed?.consent ?? null) !== null)) lane.revokeUnconfirmed = true;\n", '']]],
  ['A22 書き直しが書けても印（unconfirmed）を下ろさない', SCORE, [['                } else if (lane.pendingRevokes === 0) lane.revokeUnconfirmed = false;', '                }']]],
  ['A23 同意と選択を 1 回で書く：選択を落とす（小-14）', SCORE, [['{ ...current, consent, ...(periodicUpdate === undefined ? {} : { periodicUpdate }) }', '{ ...current, consent }']]],
  ['A24 選択を渡さない同意でも定期更新を false に書く', SCORE, [['{ ...current, consent, ...(periodicUpdate === undefined ? {} : { periodicUpdate }) }', '{ ...current, consent, periodicUpdate: periodicUpdate ?? false }']]],
  ['A25 確かめた中身を、同意なしに直す前の物にする', SCORE, [['        lane.confirmed = next;', '        lane.confirmed = built;']]],
  ['A26 書き込みの番号の比べを外す（古い書き込みが確かめた中身を上書きする）', SCORE, [['      if (written && gen > lane.confirmedGen) {', '      if (written) {']]],
  ['A27 定期更新の書き込みが同意の欄を上書きする', SCORE, [['    writePeriodicUpdate: (periodicUpdate) => enqueueSettingsWrite((current) => ({ ...current, periodicUpdate })),', '    writePeriodicUpdate: (periodicUpdate) => enqueueSettingsWrite((current) => ({ ...current, consent: null, periodicUpdate })),']]],
  ['A28 同意の操作の後の取り消しが、最後の操作（intent）を戻さない', SCORE, [['      lane.intent = consent === null ? \'revoke\' : \'consent\';\n', '      lane.intent ??= consent === null ? \'revoke\' : \'consent\';\n']]],
  ['B01 saveConsent が選択を同意と別の書き込みにする（2 回に分ける）', ACT, [['      const saved = await writeSafe(() => storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt }, periodic));', '      let saved = await writeSafe(() => storage.writeConsent({ version: FX_CONSENT_VERSION, acceptedAt }));\n      if (saved && periodic !== undefined) saved = await writeSafe(() => storage.writePeriodicUpdate(periodic));']]],
  ['B02 Pro にも定期更新の選択を書く', ACT, [['options?.periodicUpdate !== undefined && isTierAtLeast(deps.tier, \'pro_plus\')', 'options?.periodicUpdate !== undefined']]],
  ['B03 選択の値を、渡された値でなく true にする', ACT, [['? options.periodicUpdate === true : undefined;', '? true : undefined;']]],
  ['B04 選択を渡されても書かない', ACT, [['? options.periodicUpdate === true : undefined;', '? undefined : undefined;']]],
  ['B05 取り消しの失敗を「前の表示のまま」にする（小-16）', SCREEN, [['consentAfter: kind === \'revoke\' ? \'none_until_restart\' : \'unchanged\' };', 'consentAfter: \'unchanged\' };']]],
  ['B06 同意の失敗を none_until_restart にする', SCREEN, [['consentAfter: kind === \'revoke\' ? \'none_until_restart\' : \'unchanged\' };', 'consentAfter: kind === \'periodic\' ? \'unchanged\' : \'none_until_restart\' };']]],
  ['C01 新しさ：別の組の値とも比べる', APPLY, [['  return !same || isNewerThanStored(stored, value.fetchedAt, now);', '  return stored === null || isNewerThanStored(stored, value.fetchedAt, now);']]],
  ['C02 新しさ：L だけ見る（H の違いを同じ組と見る）', APPLY, [['  const same = stored !== null && stored.local === value.local && stored.home === value.home;\n  return !same ||', '  const same = stored !== null && stored.local === value.local;\n  return !same ||']]],
  ['C03 新しさ：同じ組でも比べない（いつも書く）', APPLY, [['  return !same || isNewerThanStored(stored, value.fetchedAt, now);', '  return true;']]],
  ['C04 新しさ：端末の今を使わず比べる（先の値を根拠にする）', APPLY, [['  if (storedMs > now.getTime() + FX_VALIDATION.futureToleranceMs) return true;\n  return newMs > storedMs;', '  return newMs > storedMs;']]],
  ['C05 確認：読み直しが取得の反映と別の規則（古い値も書ける）', ACT, [['  return isNewerForTrip(row, value, now);\n}', '  return true;\n}']]],
  ['C06 確認：読み直しに端末の今でなく 1970 年を渡す', ACT, [['        if (!isWritableTarget(row, value, now)) return { ok: false, reason: \'changed\' };', '        if (!isWritableTarget(row, value, new Date(0))) return { ok: false, reason: \'changed\' };']]],
  ['C07 確認：書く入口に端末の今でなく 1970 年を渡す', ACT, [['        const changed = await deps.confirmTripAutoRate(pending.tripId, value, now);', '        const changed = await deps.confirmTripAutoRate(pending.tripId, value, new Date(0));']]],
  ['C08 確認：0 件でも成功を返す', ACT, [['        return changed ? { ok: true, applied: true } : { ok: false, reason: \'changed\' };', '        return { ok: true, applied: true };']]],
  ['C09 config：先の取得日時の許容を 0 にする', CONFIG, [['  futureNoticeToleranceMs: 5 * 60 * 1000,', '  futureNoticeToleranceMs: 0,']]],
  ['C10 config：先の取得日時の許容を 1 日にする', CONFIG, [['  futureNoticeToleranceMs: 5 * 60 * 1000,', '  futureNoticeToleranceMs: 24 * 60 * 60 * 1000,']]],
  ['C11 画面：許容の比べを >= にする（ちょうどの先を先と見る）', SCREEN, [['fetchedMs > ctx.now.getTime() + FX_DISPLAY.futureNoticeToleranceMs;', 'fetchedMs >= ctx.now.getTime() + FX_DISPLAY.futureNoticeToleranceMs;']]],
  ['C12 画面：許容を使わない（今より先なら先）', SCREEN, [['fetchedMs > ctx.now.getTime() + FX_DISPLAY.futureNoticeToleranceMs;', 'fetchedMs > ctx.now.getTime();']]],
  ['D01 SQL：自動の行かを見ない', AUTORATE, [['        AND rate_mode = \'auto\'\n        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND archived_at IS NULL', '        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND archived_at IS NULL']]],
  ['D02 SQL：手入力の値（manual_rate）を見ない', AUTORATE, [['        AND rate_mode = \'auto\'\n        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND archived_at IS NULL', '        AND rate_mode = \'auto\'\n        AND base_currency = $local\n        AND target_currency = $home\n        AND archived_at IS NULL']]],
  ['D03 SQL：L の一致を見ない', AUTORATE, [['        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND archived_at IS NULL', '        AND manual_rate = 0\n        AND target_currency = $home\n        AND archived_at IS NULL']]],
  ['D04 SQL：H の一致を見ない', AUTORATE, [['        AND manual_rate = 0\n        AND base_currency = $local\n        AND target_currency = $home\n        AND archived_at IS NULL', '        AND manual_rate = 0\n        AND base_currency = $local\n        AND archived_at IS NULL']]],
  ['D05 SQL：アーカイブ済みを見ない', AUTORATE, [['        AND archived_at IS NULL\n        AND NOT COALESCE(', '        AND NOT COALESCE(']]],
  ['D06 SQL：同じ取得日時でも書く（>= を > にする）', AUTORATE, [['AND strftime(\'%Y-%m-%d %H:%M:%f\', auto_rate_fetched_at) >= strftime(\'%Y-%m-%d %H:%M:%f\', $fetchedAt),', 'AND strftime(\'%Y-%m-%d %H:%M:%f\', auto_rate_fetched_at) > strftime(\'%Y-%m-%d %H:%M:%f\', $fetchedAt),']]],
  ['D07 SQL：新しさの向きを逆にする', AUTORATE, [['AND strftime(\'%Y-%m-%d %H:%M:%f\', auto_rate_fetched_at) >= strftime(\'%Y-%m-%d %H:%M:%f\', $fetchedAt),', 'AND strftime(\'%Y-%m-%d %H:%M:%f\', auto_rate_fetched_at) <= strftime(\'%Y-%m-%d %H:%M:%f\', $fetchedAt),']]],
  ['D08 SQL：先の取得日時（許容を超える）の行も比べる', AUTORATE, [['              AND strftime(\'%Y-%m-%d %H:%M:%f\', auto_rate_fetched_at) <= strftime(\'%Y-%m-%d %H:%M:%f\', $futureLimit)\n', '']]],
  ['D09 SQL：先の取得日時の許容を 0 にする', AUTORATE, [['new Date(now.getTime() + FX_VALIDATION.futureToleranceMs).toISOString();', 'new Date(now.getTime()).toISOString();']]],
  ['D10 SQL：別の組の値とも比べる（H を見ない）', AUTORATE, [['auto_rate_local IS $local AND auto_rate_home IS $home AND auto_rate IS NOT NULL', 'auto_rate_local IS $local AND auto_rate IS NOT NULL']]],
  ['D11 SQL：別の組の値とも比べる（L を見ない）', AUTORATE, [['auto_rate_local IS $local AND auto_rate_home IS $home AND auto_rate IS NOT NULL', 'auto_rate_home IS $home AND auto_rate IS NOT NULL']]],
  ['D12 SQL：比べの結果を逆にする（新しい値だけ書かない）', AUTORATE, [['        AND NOT COALESCE(\n              auto_rate_local IS $local', '        AND COALESCE(\n              auto_rate_local IS $local']]],
  ['D14 SQL：書いた件数を見ない（0 件でも true）', AUTORATE, [['    { ...autoParams(a), $futureLimit: futureLimit, $id: id },\n  );\n  return result.changes === 1;', '    { ...autoParams(a), $futureLimit: futureLimit, $id: id },\n  );\n  void result;\n  return true;']]],
  ['D15 Web：アーカイブ済みの旅行へも書く', AUTORATE, [['    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;', '    if (r.id !== id) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;']]],
  ['D16 Web：新しさを見ない', AUTORATE, [['    if (!isNewerForTrip(r, a, now)) return r;\n    changed = true;\n    return { ...r, ...autoValueColumns(a) };\n  });\n  return { changed, rows: next };\n}\n\n/** `switchTripToAuto`', '    changed = true;\n    return { ...r, ...autoValueColumns(a) };\n  });\n  return { changed, rows: next };\n}\n\n/** `switchTripToAuto`']]],
  ['D17 Web：手入力の値を見ない', AUTORATE, [['    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;', '    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;']]],
  ['D18 Web：H の一致を見ない', AUTORATE, [['    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;', '    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local) return r;\n    if (!isNewerForTrip(r, a, now)) return r;']]],
  ['D19 Web：L の一致を見ない', AUTORATE, [['    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;', '    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;']]],
  ['D20 Web：自動の行かを見ない', AUTORATE, [['    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (!isAutoModeRow(r) || r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;', '    if (r.id !== id || (r.archived_at ?? null) !== null) return r;\n    if (r.manual_rate !== 0 || r.base_currency !== a.local || r.target_currency !== a.home) return r;\n    if (!isNewerForTrip(r, a, now)) return r;']]],
  ['D21 hook：確認の書き込みが取得の経路（setActiveTripAutoRate 相当）の別関数', USEACT, [['        confirmTripAutoRate,\n', '        confirmTripAutoRate: async () => true,\n']]],
  ['E01 hook：プランを依存から外す（H02）', USEACT, [['    [deps, tier, confirmTripAutoRate],', '    [deps, confirmTripAutoRate],']]],
  ['E02 hook：依存を空にする（H03）', USEACT, [['    [deps, tier, confirmTripAutoRate],', '    [],']]],
  ['E03 hook：置き場（deps）を依存から外す', USEACT, [['    [deps, tier, confirmTripAutoRate],', '    [tier, confirmTripAutoRate],']]],
  ['E04 hook：confirmTripAutoRate を依存から外す', USEACT, [['    [deps, tier, confirmTripAutoRate],', '    [deps, tier],']]],
  ['E05 hook：端末の今を 1970 年にする（H04）', USEACT, [['        now: deps.now,', '        now: () => new Date(0),']]],
  ['E06 hook：値の検査を外す（H05）', USEACT, [['        parseValue: (value) => deps.trips.parseValue(value),', '        parseValue: (value) => value as never,']]],
  ['E07 hook：確認待ちを消さない', USEACT, [['          clear: () => useFxStore.getState().clearPendingSurge(),', '          clear: () => undefined,']]],
  ['F01 検査：完全一致でなく含むだけで見つける（誤検出）', STATIC, [['const STORAGE_KEY_PATTERN = /^(?:[a-z0-9_-]+:)?fx_(?:settings|snapshot|state)_v\\d+$/i;', 'const STORAGE_KEY_PATTERN = /fx_(?:settings|snapshot|state)_v\\d+/i;']]],
  ['F02 検査：数の連結を求めない（数のリテラル）', STATIC, [['    if (tsMod.isNumericLiteral(node)) return [Number(node.text)];\n', '']]],
  ['F03 検査：三項を求めない', STATIC, [['    if (tsMod.isConditionalExpression(node)) {\n      const x = ev(node.whenTrue, depth + 1);\n      const y = ev(node.whenFalse, depth + 1);\n      return x === null || y === null ? null : [...x, ...y];\n    }\n', '']]],
  ['F04 検査：let の宣言をたどらない', STATIC, [['      env.set(node.name.text, ev(node.initializer));\n    } else if (tsMod.isPropertyAssignment', '      void 0;\n    } else if (tsMod.isPropertyAssignment']]],
  ['F05 検査：+= をたどらない', STATIC, [['        if (v !== null) compound.add(node);\n        check(v);\n        env.set(node.left.text, v);', '        if (v !== null) compound.add(node);']]],
  ['F06 検査：代入（=）をたどらない', STATIC, [['        env.set(node.left.text, ev(node.right));\n', '']]],
  ['F07 検査：オブジェクトの値の参照（o.a）をたどらない', STATIC, [['    if (tsMod.isPropertyAccessExpression(node) || tsMod.isElementAccessExpression(node)) {\n      const base = unwrap(node.expression);', '    if (false) {\n      const base = unwrap(node.expression);']]],
  ['F08 検査：オブジェクトのキー（識別子）を見ない', STATIC, [['        if (tsMod.isIdentifier(node.name)) check([node.name.text]);\n', '']]],
  ['F09 検査：型の位置も数える（誤検出）', STATIC, [['      if (!inTypePosition(node) && !partOfEvaluableWhole(node, ev, compound)) check(ev(node));', '      if (!partOfEvaluableWhole(node, ev, compound)) check(ev(node));']]],
  ['F10 検査：連結の部品も単独で数える（誤検出）', STATIC, [['      if (!inTypePosition(node) && !partOfEvaluableWhole(node, ev, compound)) check(ev(node));', '      if (!inTypePosition(node)) check(ev(node));']]],
  ['F11 検査：.mts・.cts を見ない', STATIC, [['const isKeyScanned = (f) => /\\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(f)', 'const isKeyScanned = (f) => /\\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f)']]],
  ['F12 検査：|| の右（既定値）を求めない', STATIC, [['        return r === null ? null : l === null ? r : [...l, ...r];', '        return l === null || r === null ? null : [...l, ...r];']]],
  ['F13 検査：数を文字にして連結しない（テンプレートの中の数）', STATIC, [['      return product(parts, (vals) => node.head.text + vals.map((v, i) => String(v) + node.templateSpans[i].literal.text).join(\'\'));', '      return product(parts, (vals) => node.head.text + vals.map((v, i) => (typeof v === \'number\' ? \'\' : String(v)) + node.templateSpans[i].literal.text).join(\'\'));']]],
  // ── 小-24〜小-27（W-10b の前の直し）──
  ['W01 配線：DB の確認の書き込みが条件の少ない setTripAutoRate を呼ぶ（検品者の D14）', FLOW, [['await confirmTripAutoRateInDb(db, id, value, now)', 'await setTripAutoRateInDb(db, id, value)']]],
  ['W02 配線：Web の確認の書き込みが条件の少ない setTripAutoRateInRows を呼ぶ（検品者の D15）', FLOW, [['confirmTripAutoRateInRows(rows, id, value, now)', 'setTripAutoRateInRows(rows, id, value)']]],
  ['V01 書き直しが書けない時、最後が同意で書けたと確かめてあっても印を立てる（小-25）', SCORE, [["if (!(lane.intent === 'consent' && (lane.confirmed?.consent ?? null) !== null)) lane.revokeUnconfirmed = true;", 'lane.revokeUnconfirmed = true;']]],
  ['V02 書き直しが書けない時、最後が同意なら（書けたと確かめていなくても）印を立てない（小-25）', SCORE, [["if (!(lane.intent === 'consent' && (lane.confirmed?.consent ?? null) !== null)) lane.revokeUnconfirmed = true;", "if (lane.intent !== 'consent') lane.revokeUnconfirmed = true;"]]],
  ['V03 書き直しが書けない時、印を決して立てない（小-25 の行き過ぎ）', SCORE, [["if (!(lane.intent === 'consent' && (lane.confirmed?.consent ?? null) !== null)) lane.revokeUnconfirmed = true;", 'void 0;']]],
  ['V04 最後が取り消しなら、届いた中身に同意が無くても書き直す（小-27：止まらない）', SCORE, [["const staleConsent = lane.intent === 'revoke' && delivered !== null && (delivered.consent ?? null) !== null;", "const staleConsent = lane.intent === 'revoke';"]]],
  ['V05 最後が取り消しでも、届いた中身に同意が在っても書き直さない（小-27 の行き過ぎ）', SCORE, [["const staleConsent = lane.intent === 'revoke' && delivered !== null && (delivered.consent ?? null) !== null;", 'const staleConsent = false;']]],
  ['V06 届いた中身の同意の有無を逆にする（小-27）', SCORE, [["(delivered.consent ?? null) !== null;", '(delivered.consent ?? null) === null;']]],
  ['V07 書いた中身（delivered）を覚えない（小-27）', SCORE, [['      if (written) delivered = next;\n', '']]],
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
