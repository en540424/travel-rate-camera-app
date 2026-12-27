/**
 * W-10b の変異検査：W-10b（旅行の画面 trip-edit・rate-setup の為替の入口）で足した規則を1か所ずつ壊し、W-10b の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * W-09 の150件・W-10a の104件・W-10a2 の85件・W-10a3 の94件は `fx-w09-`・`fx-w10-`・`fx-w10a2-`・`fx-w10a3-mutation-check.mjs` が別に持つ。
 *   node scripts/fx-w10b-mutation-check.mjs            全部
 *   node scripts/fx-w10b-mutation-check.mjs 3 12       番号を指定
 *   node scripts/fx-w10b-mutation-check.mjs --check    from が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた。「時間切れ」「試験が走らなかった」は止まった数に入れず別に数える（W-10b2・U5：時間切れ・走らなかった物は、試験が変異を見張った証拠にならない。終了コードは、すり抜けがあれば 1・無くて未確認があれば 3）。「すり抜け」＝試験が通った。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す（CLAUDE.md の「規則を変えたら」と同じ考え方）。
 * - 動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。1件ずつ流す（並べて流さない）。
 */
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardCli, pickTargets } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = [
  'src/hooks/use-fx-trip-screen-w10b.test.mjs',
  'src/hooks/use-fx-trip-screen-w10b2.test.mjs',
  'src/hooks/use-fx-wiring-w10b.test.mjs',
  'src/lib/fx/fx-static-w10b.test.mjs',
  'src/hooks/trip-screens-equivalence-w10b.test.mjs',
  'src/lib/fx/fx-static-w09.test.mjs',
  'src/lib/fx/fx-screen-core-w10a.test.mjs',
  'src/lib/fx/fx-actions-w10a3.test.mjs',
  'src/utils/rate-check-core.test.mjs',
  'src/utils/screen-wiring-w07.test.mjs',
  'src/utils/save-values-home.test.mjs',
  'src/lib/fx/manual-rate-readers-w07.test.mjs',
  // W-10b2：辞書（13言語の形・{} の対応）・旅行の書き込み（確認つきの条件つき書き込み）の試験も、変異を止める側に入れる
  'src/i18n/i18n-dict.test.mjs',
  'src/db/queries/trips-w05.test.mjs',
  'src/db/queries/trip-write-flow-w10a3.test.mjs',
  // PX-05：無料・出所なしの手入力と確かめた古い値・送る直前の権利（下の X 系と、当て直した H23・P01・P04 を止める側）
  'src/hooks/use-fx-lapse-px05.test.mjs',
  'src/lib/ai/ai-conversation-render.test.mjs',
  'src/lib/proplus/itinerary-screen.test.mjs',
];
const TIMEOUT_MS = 240_000;

const HOOK = 'src/hooks/use-fx-trip-screen.ts';
const TCORE = 'src/lib/fx/fx-trip-screen-core.ts';
const SCORE = 'src/lib/fx/fx-screen-core.ts';
const ACT = 'src/lib/fx/fx-actions-core.ts';
const USEACT = 'src/hooks/use-fx-actions.ts';
const RELAY = 'src/lib/fx/fx-source-relay.ts';
const MOCK = 'src/lib/fx/fx-source-mock.ts';
const RS = 'src/app/rate-setup.tsx';
const TE = 'src/app/trip-edit.tsx';
const FXTEXT = 'src/i18n/fx-text.ts';
const ACTIVE = 'src/hooks/use-active-trip-rate.ts';
const AITR = 'src/app/proplus/ai-translate.tsx';
const ITIN = 'src/hooks/use-itinerary-import.ts';

/**
 * [番号の見出し, ファイル, [[from, to], …]]
 * 等しい変異と判断して入れなかった物：
 *  - 取得の経路の確認・反映の細部（`setActiveTripAutoRate` ほか）：W-09・W-10a・W-10a2・W-10a3 の変異検査が持つ
 *  - `FxSource.configured` を `env.relayUrl` だけにする：既定（URL なし）はどちらも偽で、見える違いが無い
 *  - 準備の途中の `aliveRef` の1つ目の確認（取得の後の `if (!aliveRef.current) return closed();`）：2つ目の確認（`describeCreateFlow` の前）が同じ結果を返すので、1つ目だけ外しても見える違いが無い（2つ目だけ W19 で外す）
 *  - `if (aliveRef.current) setBusy(false);` の条件：偽の React の実行系は、閉じた後の state の書き込みを検知しないので見える違いが無い（実機の警告を防ぐだけ）
 * W-10b2（検品 `w10b-review.md` の N01〜N59・U1〜U5）で足した変異は 96 番から：旧い 95 件の `rate-setup` の `|| backOnly`（P15）・画面の `busy`（W05・W17・W18・W22・W23）は、等しい変異でなく試験で止める物になった
 */
const M = [
  // ── hook（use-fx-trip-screen） ──
  ['H01 入口の可否を常に真にする（無料版・出所なしでも出す）', HOOK, [['  const enabled = actions.canShowFxUi();', '  const enabled = true;']]],
  ['H02 開いた時に stored を呼ばない', HOOK, [["        await runStored();\n      } catch {\n        // 読めなくても", "      } catch {\n        // 読めなくても"]]],
  ['H03 使用中の旅行が変わっても読み直さない（effect の依存から旅行を外す）', HOOK, [['  }, [enabled, tripId, runStored]);', '  }, [enabled, runStored]);']]],
  ['H04 入口が出せない間も端末の状態を読む・stored を呼ぶ', HOOK, [['    if (!enabled) return undefined;\n    let alive = true;', '    let alive = true;']]],
  ['H05 refreshStored が入口の可否を見ない', HOOK, [['        if (!actionsRef.current.canShowFxUi()) return;\n        await refreshRef.current(\'stored\');', '        await refreshRef.current(\'stored\');']]],
  ['H06 refreshStored が取得の契機に manual を渡す', HOOK, [["        await refreshRef.current('stored');\n      } catch {\n        // 投げない", "        await refreshRef.current('manual');\n      } catch {\n        // 投げない"]]],
  ['H07 allowMock を真の直書きにする', HOOK, [['      const allowMock = actions.allowMock();', '      const allowMock = true;']]],
  ['H08 pairValueForCreate へ急変の印を落とした値を渡す', HOOK, [['pairValueForCreate(snapshot, local, home, now(), { allowMock });', 'pairValueForCreate(snapshot === null ? null : { ...snapshot, suspect: [] }, local, home, now(), { allowMock });']]],
  ['H09 保存済みの値が使えても手動の取得を呼ぶ', HOOK, [["      if (needsFetchForSwitch(value)) {", '      if (true) {']]],
  ['H10 手動の取得が失敗しても失敗にしない（fetch の状態を常に value）', HOOK, [['        fetchStatus = fetchStatusAfterRun(result.status, view.snapshot !== null);', "        fetchStatus = 'value';"]]],
  ['H11 準備の結果を使わず、確認の文を作らない（flow を idle に固定）', HOOK, [['      const flow = describeCreateFlow({ plan: fx.tier, consent, device, fetch: fetchStatus, value });', "      const flow = describeCreateFlow({ plan: fx.tier, consent, device, fetch: 'fetching', value });"]]],
  ['H12 「自動にする」を押しても旅行へ書かない（switchTripToAuto を呼ばない）', HOOK, [['      const changed = await ops.switchTripToAuto(trip.id, value);', '      const changed = true;']]],
  ['H13 手動へ切り替えても旅行へ書かない（switchTripToManual を呼ばない）', HOOK, [['      const changed = await ops.switchTripToManual(trip.id, manualRateValue);', '      const changed = true;']]],
  ['H14 L の変更で自動の値を残す（null でなく別の値を渡す）', HOOK, [['ops.changeAutoTripLocalCurrency(trip.id, newLocal, view.value)', 'ops.changeAutoTripLocalCurrency(trip.id, newLocal, undefined)']]],
  ['H15 L の変更の後に stored を呼ばない', HOOK, [['      if (view.refreshStored) void refreshStored();\n      return { view, changed: true', '      return { view, changed: true']]],
  ['H16 L が国内になる変更でも stored を呼ぶ', HOOK, [['      if (view.refreshStored) void refreshStored();\n      return { view, changed: true', '      void refreshStored();\n      return { view, changed: true']]],
  ['H17 確認を shown に関係なく出す', HOOK, [['          return v.shown ? v : null;', '          return v;']]],
  ['H18 確認を入口が出せない間・読む前も出す', HOOK, [['    enabled && loaded && pending !== null && trip !== null && isAutoTrip(trip)', '    pending !== null && trip !== null && isAutoTrip(trip)']]],
  ['H19 確認を使用中でない旅行にも出す（activeTripId を待ちの旅行にする）', HOOK, [['now: new Date(), activeTripId });', 'now: new Date(), activeTripId: pending.tripId });']]],
  ['H20 確認を手動の旅行にも出す（自動の旅行の条件を外す）', HOOK, [['    enabled && loaded && pending !== null && trip !== null && isAutoTrip(trip)', '    enabled && loaded && pending !== null']]],
  ['H21 確認の決めの結果で stored を呼ばない（changed・write_error）', HOOK, [['    const view = describeConfirmOutcome(outcome);\n    if (view.refreshStored) void refreshStored();', '    const view = describeConfirmOutcome(outcome);']]],
  ['H22 確認の決めのたびに stored を呼ぶ（書けた時も）', HOOK, [['    const view = describeConfirmOutcome(outcome);\n    if (view.refreshStored) void refreshStored();', '    const view = describeConfirmOutcome(outcome);\n    void refreshStored();']]],
  ["H23 7日超の確かめを、読む所がレートの解決へ渡さない（PX-05：プラン・出所に依らず渡すのが今の守り）",ACTIVE,[["useResolvedTripRate(trip, useStaleConfirmed(trip))","useResolvedTripRate(trip)"]]],
  ['H24 読み終える前から「自動にする」を出す', HOOK, [['  const loaded = enabled && stored.loaded;', '  const loaded = enabled;']]],
  ['H25 R3 の「自動に戻す」を出さない', HOOK, [['    allowAutoRow: mixedRow,', '    allowAutoRow: false,']]],
  ['H26 「古いことを承知で使う」が別の旅行の確かめを記録する', HOOK, [['      useFxStore.getState().confirmStale(trip.id, fetchedAt);', '      useFxStore.getState().confirmStale(0, fetchedAt);']]],
  ['H27 同意が要る時の取得で「同意が要る」を止めない（askConsent を無視）', HOOK, [["        if (read.askConsent) return { kind: 'blocked', notice: fxText(FX_KEYS.switchNeedsConsent) };\n", '']]],
  ['H28 通信しない反映の失敗を外へ投げる（refreshStored の try を外す）', HOOK, [["      try {\n        // `canShowFxUi()` も try の中（投げても列を止めない・呼び手へ漏らさない：W-10c・小-4）\n        if (!actionsRef.current.canShowFxUi()) return;\n        await refreshRef.current('stored');\n      } catch {\n        // 投げない\n      }", "      if (!actionsRef.current.canShowFxUi()) return;\n      await refreshRef.current('stored');"]]],

  // ── 核（fx-trip-screen-core） ──
  ['T01 アーカイブした旅行にも「自動にする」を出す', TCORE, [['  if ((trip.archived_at ?? null) !== null) return hidden;\n', '']]],
  ['T02 入口が出せない・読み終えていない時も出す', TCORE, [['  if (!input.enabled || !input.loaded || trip === null) return hidden;', '  if (trip === null) return hidden;']]],
  ['T03 国内の旅行に出す（L を基準通貨と別にして渡す）', TCORE, [['    local: trip.base_currency,\n    home,\n  });', "    local: 'ZZZ',\n    home,\n  });"]]],
  ['T04 同意が無くても押せる', TCORE, [['    enabled: !view.needsConsent && !input.busy,', '    enabled: !input.busy,']]],
  ['T05 押せない理由の文を出さない', TCORE, [['    reason: view.needsConsent ? fxText(FX_KEYS.switchNeedsConsent) : null,', '    reason: null,']]],
  ['T06 need_consent を押せない状態として止めない', TCORE, [["    case 'need_consent':\n      return { kind: 'blocked', notice: fxText(FX_KEYS.switchNeedsConsent) };\n", '']]],
  ['T07 取得の失敗を失敗として出さない', TCORE, [['fxText(flow.noticeKey ?? FX_KEYS.createFailed), failure: true }', 'fxText(flow.noticeKey ?? FX_KEYS.createFailed), failure: false }']]],
  ['T08 組が無いだけの時に失敗として出す', TCORE, [['fxText(flow.noticeKey ?? FX_KEYS.createNoPair), failure: false }', 'fxText(flow.noticeKey ?? FX_KEYS.createNoPair), failure: true }']]],
  ['T09 確認の文に取得したレートの行を出さない', TCORE, [['      lines.push(fxText(FX_KEYS.switchToAutoValue, { local: v.local, rate: roundRateForDisplay(v.rate), home: v.home, date: v.date }));\n', '']]],
  ['T10 前に入力したレートの行を出さない', TCORE, [['      if (input.previousManualRate !== null) {', '      if (false) {']]],
  ['T11 目安から外れる値の「確認が先」の行を出さない', TCORE, [["      if (flow.phase === 'confirm' && flow.noticeKey !== null) lines.push(fxText(flow.noticeKey));\n", '']]],
  ['T12 手動の取得の失敗を value として扱う', TCORE, [["  if (status === 'failed' || status === 'error') return 'failed';\n", '']]],
  ['T13 値が1つも無くても value として扱う', TCORE, [["  return hasSnapshot ? 'value' : 'failed';", "  return 'value';"]]],
  ['T14 自動でない旅行にも出所の行を出す', TCORE, [["  if (view.kind !== 'auto') return { view, lines: [], showStaleUse: false, showSwitchToManual: false };\n", '']]],
  ["T15 出所の行の古さの日数を渡さない", TCORE, [["    lines.push(count !== null ? fxText(key, { count }) : fxText(FX_KEYS.noticeFutureFetched));","    lines.push(fxText(key));"]]],
  ['T16 入口が出せない間も自動の旅行として扱う（編集）', TCORE, [['  const auto = input.enabled && isAutoTrip(input.trip);', '  const auto = isAutoTrip(input.trip);']]],
  ['T17 「レートの設定へ」を使用中でない旅行にも出す', TCORE, [['    toRateSetup: input.isActive ? fxText(FX_KEYS.editToRateSetup) : null,', '    toRateSetup: fxText(FX_KEYS.editToRateSetup),']]],
  ['T18 自動の値の1行の通貨を取り違える', TCORE, [['describeEditSummary({ local: input.trip.base_currency, home, mixed })', 'describeEditSummary({ local: home, home, mixed })']]],
  ['T19 画面の辞書の対象から編集の失敗の文を外す', TCORE, [['  FX_KEYS.editInvalidAutoRate,\n  FX_KEYS.editBrokenValue,\n', '']]],

  // ── 画面の核（fx-screen-core）：W-10b の画面が使う部分 ──
  ['S01 自動の旅行の保存で manual_rate・base_currency も送る', SCORE, [['  if (input.auto) return common;\n', '']]],
  ['S02 自動の旅行の保存でレートの条件を求める', SCORE, [['  if (input.auto) return named && input.budgetOk;', '  if (input.auto) return named && input.rateOk && input.budgetOk;']]],
  ['S03 国内になる L の変更でも stored を呼ぶ', SCORE, [['noticeKey: FX_KEYS.editToDomestic, refreshStored: false }', 'noticeKey: FX_KEYS.editToDomestic, refreshStored: true }']]],
  ['S04 L の変更で値を残す（value を null にしない）', SCORE, [["kind: 'auto_erase', value: null,", "kind: 'auto_erase', value: undefined,"]]],
  ['S05 確認が changed の時に stored を呼ばない', SCORE, [["failure: false, closeConfirm: true, refreshStored: true };\n    case 'not_allowed':", "failure: false, closeConfirm: true, refreshStored: false };\n    case 'not_allowed':"]]],
  ['S06 確認が write_error の時に stored を呼ばない', SCORE, [["noticeKey: FX_KEYS.confirmWriteError, failure: true, closeConfirm: true, refreshStored: true }", "noticeKey: FX_KEYS.confirmWriteError, failure: true, closeConfirm: true, refreshStored: false }"]]],
  ['S07 確認の「出す」が旅行に関係なく真', SCORE, [['    shown: ctx.activeTripId !== null && pending.tripId === ctx.activeTripId,', '    shown: true,']]],
  ['S08 模擬の値を門なしで使う（allowMock を見ない）', SCORE, [["  if (!isAllowedSnapshot(snapshot, options.allowMock === true)) return { status: 'no_pair' };\n", '']]],
  ['S09 急変の印を見ない', SCORE, [['decideTripAutoUpdate(null, value, snapshot.suspect) === \'confirm\'', "decideTripAutoUpdate(null, value, []) === 'confirm'"]]],
  ['S10 保存の結果が壊れた値の時の文を出さない', SCORE, [['  if (outcome === null) return { noticeKey: FX_KEYS.editBrokenValue, failure: true };', '  if (outcome === null) return { noticeKey: null, failure: false };']]],

  // ── 入口の可否・配線 ──
  ['A01 入口の可否が出所の設定を見ない', ACT, [["    return deps.available() && isTierAtLeast(deps.tier, 'pro') && (deps.sourceReady === undefined || deps.sourceReady() === true);", "    return deps.available() && isTierAtLeast(deps.tier, 'pro');"]]],
  ['A02 入口の可否がプラン・環境を見ない', ACT, [["    return deps.available() && isTierAtLeast(deps.tier, 'pro') && (deps.sourceReady === undefined || deps.sourceReady() === true);", '    return deps.sourceReady === undefined || deps.sourceReady() === true;']]],
  ['A03 出所の判定が投げたら入口を出す', ACT, [["    return deps.available() && isTierAtLeast(deps.tier, 'pro') && (deps.sourceReady === undefined || deps.sourceReady() === true);\n  } catch {\n    return false;", "    return deps.available() && isTierAtLeast(deps.tier, 'pro') && (deps.sourceReady === undefined || deps.sourceReady() === true);\n  } catch {\n    return true;"]]],
  ['A04 allowMock を常に真にする', ACT, [['        return deps.allowMock?.() === true;', '        return true;']]],
  ['U01 hook が出所の設定を渡さない（sourceReady を常に真）', USEACT, [['    sourceReady: () => deps.source.configured === undefined || deps.source.configured(),\n    allowMock:', '    sourceReady: () => true,\n    allowMock:']]],
  ['U02 hook が出所の設定を取り違える', USEACT, [['    sourceReady: () => deps.source.configured === undefined || deps.source.configured(),\n    allowMock:', '    sourceReady: () => deps.source.configured === undefined || !deps.source.configured(),\n    allowMock:']]],
  ['U03 hook の allowMock を常に真にする', USEACT, [["    allowMock: () => deps.source.id === 'mock',", '    allowMock: () => true,']]],
  ['U04 hook の allowMock を模擬でない時に真にする', USEACT, [["    allowMock: () => deps.source.id === 'mock',", "    allowMock: () => deps.source.id !== 'mock',"]]],
  ['R01 中継の出所を常に設定済みにする（本番の Build でも入口が出る）', RELAY, [['    configured: () => isConfiguredHttpsUrl(env.relayUrl ?? FX_RELAY_URL),', '    configured: () => true,']]],
  ['R02 模擬の出所を未設定にする', MOCK, [['    configured: () => true,', '    configured: () => false,']]],

  // ── 画面：rate-setup ──
  ["P01 入口が出せない間は自動の旅行として扱わない（PX-05：自動かは旅行の行だけで決めるのが今の守り）", RS, [["  const autoTrip = activeTrip != null && isAutoTrip(activeTrip);","  const autoTrip = fxs.enabled && activeTrip != null && isAutoTrip(activeTrip);"]]],
  ["P02 R3 でも手入力の欄を隠す", RS, [["resolvedRate?.mode === 'manual' || manualMode || openedClosedAuto;","manualMode || openedClosedAuto;"]]],
  ['P03 自動の旅行で手入力の欄を出さない時も保存に進む（backOnly を偽にする）', RS, [['  const backOnly = isJpy || (autoTrip && !showManualInput);', '  const backOnly = isJpy;']]],
  ["P04 7日超の確かめを常に渡す", ACTIVE, [["useResolvedTripRate(trip, useStaleConfirmed(trip))","useResolvedTripRate(trip, true)"]]],
  ['P06 自動の旅行の手入力を editTrip の manual_rate で書く', RS, [['      if (autoTrip) {\n        // 自動の旅行・R3', '      if (false) {\n        // 自動の旅行・R3']]],
  ['P07 「自動にする」の確認を押しても書かない', RS, [['          void fxs.confirmSwitchToAuto(prepared.value).then((r) => showNotice(r.notice, r.failure));', '          void 0;']]],
  ['P08 確認の「手動で入力」で欄を出さない', RS, [["    if (decision === 'manual') {\n      setManualMode(true);\n      setRate('');", "    if (decision === 'manual') {\n      setRate('');"]]],
  ['P09 R3 の行にも通常の「自動にする」を出す', RS, [['              {!autoTrip && fxs.switchEntry.shown && (', '              {fxs.switchEntry.shown && (']]],
  ['P10 同意が無くても「自動にする」を押せる', RS, [['                    disabled={!fxs.switchEntry.enabled}\n                    accessibilityRole="button"\n                    style={[styles.fxButton,', '                    disabled={false}\n                    accessibilityRole="button"\n                    style={[styles.fxButton,']]],
  ['P11 押せない理由の1行を出さない', RS, [['                  {fxs.switchEntry.reason !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.switchEntry.reason)}</ThemedText>}\n', '']]],
  ['P12 同意が無くても「自動に戻す」を押せる', RS, [['                disabled={!fxs.switchEntry.enabled || mixed.buttons === null || !mixed.buttons.backToAuto.enabled}', '                disabled={false}']]],
  ['P13 「古いことを承知で使う」が取得日時を渡さない', RS, [['fxs.confirmStale(resolvedRate?.provenance.fetchedAt ?? null)', 'fxs.confirmStale(null)']]],
  ['P14 確認の「使う」を hook でなく画面が直に書く（decideConfirm を呼ばない）', RS, [["    const r = await fxs.decideConfirm(decision);", "    const r = { notice: null, failure: false };"]]],

  // ── 画面：trip-edit ──
  ["E01 自動の旅行として扱わない（編集の入口が出ない）", TE, [["  const autoTrip = isAutoTrip(trip);","  const autoTrip = false;"],["  const autoSummary = fxs.editPlan.auto && !openedClosed && !homeChanged;","  const autoSummary = false;"]]],
  ['E02 旅行を切り替えた後に stored を呼ばない', TE, [['        void fxs.refreshStored();\n', '']]],
  ['E03 L を変えても自動の値を消さない（changeLocal を呼ばない）', TE, [['        if (cur !== origCurrencyRef.current) {\n          const local = await fxs.changeLocal(', '        if (false) {\n          const local = await fxs.changeLocal(']]],
  ["E04 入口が出せる自動の旅行にもレートの入力欄を出す", TE, [["        {!isJpy && !autoSummary && !autoKeep && !autoPending && (","        {!isJpy && !autoKeep && !autoPending && ("]]],
  ['E05 「レートの設定へ」の行き先を取り違える', TE, [["router.push('/rate-setup')", "router.push('/')"]]],
  ["E06 旅行の保存の結果の文を出さない（自動・手動とも）", TE, [["      if (edited.noticeKey !== null) {","      if (false) {"]]],
  ["E07 自動の旅行の L の変更の確認が手動の文のまま", TE, [["autoSummary && fxs.editPlan.summary !== null ? fxLine({ key: FX_KEYS.editLocalChangeConfirm }) : t('tripEdit.alert.currencyChange.body')","t('tripEdit.alert.currencyChange.body')"]]],
  ['E08 自動の旅行も保存の列を手動と同じにする', TE, [['buildTripEditFields({ auto: homeChanged ? autoKeep : autoTrip, name: nm,', 'buildTripEditFields({ auto: false, name: nm,']]],
  ['E09 自動の旅行でも保存のレートの条件を求める', TE, [['    if ((!autoTrip || homeChanged) && !autoKeep && cur !== homeCurrency && r <= 0) return;', '    if (!autoKeep && cur !== homeCurrency && r <= 0) return;']]],

  // ── 文の組み立て・辞書 ──
  ['X01 レートを端末の小数点で書かない', FXTEXT, [["        ? localizeNumberText(String(value), decimalSeparator)", '        ? String(value)']]],
  ['X02 出所の名前を訳さずにキーのまま差し込む', FXTEXT, [['  for (const [name, key] of Object.entries(text.keyParams ?? {})) params[name] = t(key as MessageKey);', '  for (const [name, key] of Object.entries(text.keyParams ?? {})) params[name] = key;']]],
  ['D01 ja の辞書から「自動にする」を外す', 'src/i18n/dict/ja.ts', [["  'fx.switch.toAutoButton': '自動にする',\n", '']]],
  ['D02 en の辞書の確認の「使う」のキーが欠ける', 'src/i18n/dict/en.ts', [["  'fx.confirm.useNew':", "  'fx.confirm.useNewX':"]]],
  ['D03 de の辞書の「取得したレート」のキーが欠ける', 'src/i18n/dict/de.ts', [["  'fx.switch.toAutoValue':", "  'fx.switch.toAutoValueX':"]]],
  ['D04 ko の辞書の「壊れた値」の文のキーが欠ける', 'src/i18n/dict/ko.ts', [["  'fx.edit.brokenValue':", "  'fx.edit.brokenValueX':"]]],
  // ════════ W-10b2（検品の指摘の直し）で足した変異。番号は 96 から（足すだけ・並べ替えない） ════════
  // ── hook：準備・再入・閉じた画面・stored の直列（小-3・小-10・小-13・検品の N01〜N17） ──
  ['W01 stored の呼び出しを直列にしない（前の呼び出しを待たない：小-13）', HOOK, [['    const next = storedChain.current.then(async () => {', '    const next = Promise.resolve().then(async () => {']]],
  ['W02 端末の状態の読みが遅れて旅行が替わった後も、古い読みで同意の表示を上書きする（N01）', HOOK, [['        if (alive) setStored(storedFrom(view));', '        setStored(storedFrom(view));']]],
  ['W03 「自動にする」の準備が、押せない間（同意が無い）も進む（N02）', HOOK, [["    if (!enabled || trip === null || !switchEntry.enabled) return { kind: 'blocked', notice: switchEntry.reason };", "    if (!enabled || trip === null) return { kind: 'blocked', notice: switchEntry.reason };"]]],
  ['W04 押せない時に理由の文を返さない（N03）', HOOK, [["    if (!enabled || trip === null || !switchEntry.enabled) return { kind: 'blocked', notice: switchEntry.reason };", "    if (!enabled || trip === null || !switchEntry.enabled) return { kind: 'blocked', notice: null };"]]],
  ['W05 準備の間も押せる（busy を立てない：N04）', HOOK, [['    setBusy(true);\n    const closed', '    const closed']]],
  ['W06 準備が、開いた時の同意のまま進む（押した時に読み直した同意を見ない：N05）', HOOK, [['      let consent = consentStateOf(view.consent);', '      let consent = stored.consent;']]],
  ['W07 手動の取得の後に値を読み直さない（取得した値で確認を出さない：N06）', HOOK, [['        view = await actions.readView();\n        if (!aliveRef.current) return closed();\n        // 取得の後の端末の状態を、この画面の状態へ写す（同意が取り消された・保存済みの値が入れ替わった後も、入口の表示が古いままにならない：W-10c・小-1）\n        setStored(storedFrom(view));\n        consent = consentStateOf(view.consent);\n        value = view.snapshot === null ? null : makeValue(view.snapshot);\n        fetchStatus', '        if (!aliveRef.current) return closed();\n        fetchStatus']]],
  ['W08 「自動にする」が書けなかった（false）時に文を出さない（N07）', HOOK, [['      const changed = await ops.switchTripToAuto(trip.id, value);\n      if (changed) return NONE;', '      const changed = await ops.switchTripToAuto(trip.id, value);\n      return NONE;']]],
  ['W09 「自動にする」の書き込みが投げた時に文を出さない（N08）', HOOK, [['      return { notice: v.noticeKey === null ? null : fxText(v.noticeKey), failure: true };\n    }\n  }\n\n  async function changeLocal', '      void v;\n      return NONE;\n    }\n  }\n\n  async function changeLocal']]],
  ['W10 L の変更が書けなかった時も成功として進む（N09）', HOOK, [['      if (!changed) {\n        // 名前・予算・日付は先に保存済み', '      if (false) {\n        // 名前・予算・日付は先に保存済み']]],
  ['W11 L が国内になる判定を円固定にする（N10）', HOOK, [["    const home = trip === null ? 'JPY' : normalizeHomeCurrency(trip.target_currency);\n    const view = describeLocalChange", "    const home = 'JPY';\n    const view = describeLocalChange"]]],
  ['W12 手動への切り替えが書けなかった時に文を出さない（N11）', HOOK, [['      const changed = await ops.switchTripToManual(trip.id, manualRateValue);\n      if (changed) return NONE;', '      const changed = await ops.switchTripToManual(trip.id, manualRateValue);\n      return NONE;']]],
  ["W13 出所の行へ「確かめて使う」を渡さない（N13）", HOOK, [["describeProvenanceLines(resolved, { now: new Date(), staleConfirmed, canFetch: enabled })","describeProvenanceLines(resolved, { now: new Date(), staleConfirmed: false, canFetch: enabled })"]]],
  ['W14 actions を最新にしない（決めの後に古い入口の可否を見る：N14）', HOOK, [['    refreshRef.current = fx.refresh;\n    actionsRef.current = actions;\n', '    refreshRef.current = fx.refresh;\n']]],
  ['W15 refresh を最新にしない（N15）', HOOK, [['    refreshRef.current = fx.refresh;\n    actionsRef.current = actions;\n', '    actionsRef.current = actions;\n']]],
  ['W16 確認の決めが入口の可否を見ない（N17）', HOOK, [['    if (!enabled) return NONE;\n    const outcome = await actions.decideConfirm(decision);', '    const outcome = await actions.decideConfirm(decision);']]],
  ['W17 準備の再入を止めない（同じ tick の2度押し：小-3）', HOOK, [["    if (busyRef.current) return { kind: 'blocked', notice: null };\n", '']]],
  ['W18 準備が終わっても再入の印を下ろさない', HOOK, [['    } finally {\n      busyRef.current = false;\n      if (aliveRef.current) setBusy(false);\n    }\n  }\n\n  async function confirmSwitchToAuto', '    } finally {\n      if (aliveRef.current) setBusy(false);\n    }\n  }\n\n  async function confirmSwitchToAuto']]],
  ['W19 画面が閉じた後も準備の結果（確認の文）を返す（小-10）', HOOK, [['      if (!aliveRef.current) return closed();\n      const flow = describeCreateFlow(', '      const flow = describeCreateFlow(']]],
  ['W20 画面が閉じた印を立てない（後始末で下ろさない：小-10）', HOOK, [['    return () => {\n      aliveRef.current = false;\n    };', '    return () => {\n      void 0;\n    };']]],
  // ── hook：「再取得」（中-5）・8〜13日前の値の扱い（中-3・U3） ──
  ['W21 「再取得」が、押せない状態でも通信する', HOOK, [['    if (!enabled || trip === null || !refetchEntry.enabled || busyRef.current) return NONE;', '    if (!enabled || trip === null || busyRef.current) return NONE;']]],
  ['W22 「再取得」の再入を止めない（再入の印を立てない）', HOOK, [['busyRef.current) return NONE;\n    busyRef.current = true;', 'busyRef.current) return NONE;']]],
  ['W23 「再取得」が終わっても再入の印を下ろさない', HOOK, [['    } finally {\n      busyRef.current = false;\n      if (aliveRef.current) setBusy(false);\n    }\n  }\n\n  const confirmShown', '    } finally {\n      if (aliveRef.current) setBusy(false);\n    }\n  }\n\n  const confirmShown']]],
  ['W24 「再取得」の後に端末の状態を読み直さない', HOOK, [['      setStored(storedFrom(view));\n      // 間隔の内側で通信しなかった時の', '      // 間隔の内側で通信しなかった時の']]],
  ['W25 「再取得」の結果の文を返さない', HOOK, [['      return { notice: n.notice, failure: n.failure };', '      return NONE;']]],
  ['W26 「再取得」が手動でなく stored の契機を呼ぶ', HOOK, [["      const result = await fx.refresh('manual');\n      const read = readRefreshResult('manual', result);\n      const view = await actions.readView();", "      const result = await fx.refresh('stored');\n      const read = readRefreshResult('manual', result);\n      const view = await actions.readView();"]]],
  ['W27 8〜13日前の値で取得が失敗した時に、保存済みの値を捨てて失敗にする（中-3）', HOOK, [["        if (fetchStatus === 'failed' && keepsStoredValueOnFetchFailure(before)) {", '        if (false) {']]],
  ['W28 8〜13日前の値では取得しない（W-10b の動きへ戻す：U3）', HOOK, [['      if (needsFetchForSwitch(value)) {', "      if (value === null || value.status === 'unusable') {"]]],

  // ── 核：出所の行・確認の文・丸め・編集の1行・再取得の入口と結果（検品の N19〜N29・小-1・5・6・7・8） ──
  ['T20 同意が途中で無くなった時に理由の文を出さない（U4：小-4）', TCORE, [["    case 'need_consent':\n      return { kind: 'blocked', notice: fxText(FX_KEYS.switchNeedsConsent) };", "    case 'need_consent':\n      return { kind: 'blocked', notice: null };"]]],
  ['T21 準備の間（busy）も「自動にする」を押せる（N19）', TCORE, [['    enabled: !view.needsConsent && !input.busy,', '    enabled: !view.needsConsent,']]],
  ['T22 出所の行から「参考値です」を外す（N21）', TCORE, [['  if (view.referenceNoticeKey !== null) lines.push(fxText(view.referenceNoticeKey));\n', '']]],
  ['T23 出所の行から使い道の注を外す（N22）', TCORE, [['  lines.push(fxText(FX_KEYS.noticeUsage));\n', '']]],
  ['T24 Frankfurter の帰属を外す（N23）', TCORE, [['  if (view.providerKey === FX_KEYS.providerFrankfurter) lines.push(fxText(FX_KEYS.attributionFrankfurter));\n', '']]],
  ['T25 ECB の帰属を外す（N24）', TCORE, [['  if (view.providerKey === FX_KEYS.providerEcb) lines.push(fxText(FX_KEYS.attributionEcb));\n', '']]],
  ['T26 古さの状態の行を外す（N25）', TCORE, [['  if (view.stateKey !== null) lines.push(fxText(view.stateKey));\n', '']]],
  ['T27 出所の行に日付と出所の名前を差し込まない（N26）', TCORE, [['lines.push(fxText(view.rowKey, { date: view.date }, { provider: view.providerKey }));', 'lines.push(fxText(view.rowKey));']]],
  ['T28 前の値が無い時の文を出さない（N29）', TCORE, [['        lines.push(fxText(FX_KEYS.switchToAutoConfirmNoPrevious));\n', '']]],
  ['T29 確認の文に新しい値でなく前の値を出す（N40）', TCORE, [['rate: roundRateForDisplay(view.values.next)', 'rate: roundRateForDisplay(view.values.previous ?? 0)']]],
  ['T30 レートを丸めない（roundRateForDisplay が何もしない：小-1）', TCORE, [["  const shown = Number(formatRateNumber(rate, { decimal: '.', grouping: '' }));\n  return Number.isFinite(shown) && shown > 0 ? shown : rate;", '  return rate;']]],
  ['T31 確認の文のレートを丸めない（小-1）', TCORE, [['rate: roundRateForDisplay(view.values.next)', 'rate: view.values.next']]],
  ['T32 「自動にする」の確認の取得したレートを丸めない（小-1）', TCORE, [['rate: roundRateForDisplay(v.rate), home: v.home, date: v.date }));', 'rate: v.rate, home: v.home, date: v.date }));']]],
  ['T33 旅行へ渡す値まで丸める（小-1：書く値は丸めない）', TCORE, [["      return { kind: 'confirm', value: v, lines };", "      return { kind: 'confirm', value: { ...v, rate: roundRateForDisplay(v.rate) }, lines };"]]],
  ['T34 1〜7日前（stale）の値でも取得する（中-3）', TCORE, [["value.staleness === 'needs_confirmation';", "value.staleness !== 'fresh';"]]],
  ['T35 取得が失敗したら使える保存済みの値があっても捨てる（中-3）', TCORE, [["  return before !== null && (before.status === 'ok' || before.status === 'confirm');", '  return false;']]],
  ['T36 古さの日数をレート日付と比べない（「0日前」：小-8）', TCORE, [['  return rateDateDays === null ? view.daysAgo : Math.max(view.daysAgo, rateDateDays);', '  return view.daysAgo;']]],
  ['T37 R3 の1行が手入力の値を使っている事を言わない（小-7）', TCORE, [['  if (input.mixed) return fxText(FX_KEYS.mixedTitle);\n', '']]],
  ['T38 国内になる通貨を選んだ時の1行を出さない（小-5）', TCORE, [['  if (input.local === input.home) return fxText(FX_KEYS.editToDomestic);\n', '']]],
  ['T39 使用中でない旅行にも「入れ直します」と言う（小-6）', TCORE, [['  if (noticeKey === FX_KEYS.editLocalChangeRefetch && !willBeActive) return fxText(FX_KEYS.editLocalChangeLater);\n', '']]],
  ['T40 手入力の値が 0 の自動の行も R3 とする', TCORE, [['Number.isFinite(manualRate) && manualRate > 0;', 'Number.isFinite(manualRate) && manualRate >= 0;']]],
  ['T41 間隔の内側でも「再取得」を押せる', TCORE, [['enabled: false, label: fxText(FX_KEYS.refetchButton), hint: describeRefetchWaitText(view.nextPressableAt)', 'enabled: true, label: fxText(FX_KEYS.refetchButton), hint: describeRefetchWaitText(view.nextPressableAt)']]],
  ['T42 同意が無くても「再取得」を押せる', TCORE, [['enabled: false, label: fxText(FX_KEYS.refetchButton), hint: fxText(FX_KEYS.switchNeedsConsent)', 'enabled: true, label: fxText(FX_KEYS.refetchButton), hint: fxText(FX_KEYS.switchNeedsConsent)']]],
  ['T43 手動の旅行にも「再取得」を出す', TCORE, [['trip === null || !isAutoTrip(trip) || (trip.archived_at', 'trip === null || (trip.archived_at']]],
  ['T44 読み終える前から「再取得」を出す', TCORE, [['!input.loaded || trip === null || !isAutoTrip(trip)', 'trip === null || !isAutoTrip(trip)']]],
  ['T45 再取得で更新できた時を失敗として出す', TCORE, [['      return { notice: fxText(FX_KEYS.resultUpdated), failure: false };', '      return { notice: fxText(FX_KEYS.resultUpdated), failure: true };']]],
  ['T46 再取得で同意が無かった時の文を出さない', TCORE, [['      if (result.askConsent) return { notice: fxText(FX_KEYS.switchNeedsConsent), failure: false };\n', '']]],
  ['T47 再取得の通信の失敗を失敗として出さない', TCORE, [["      return { notice: fxText(FX_KEYS.createFailed), failure: true };\n    case 'not_run':", "      return { notice: fxText(FX_KEYS.createFailed), failure: false };\n    case 'not_run':"]]],

  // ── 画面：rate-setup（中-1・中-2・中-5・小-2・検品の N35〜N42） ──
  ['P15 保存の関数が backOnly を見ない（切り替えた後の「戻る」で手入力の値を書く：N35・中-2）', RS, [['    if (!activeTrip || isJpy || !validRate || backOnly) {', '    if (!activeTrip || isJpy || !validRate) {']]],
  ['P16 保存のボタンが backOnly を見ない（手入力の欄が無い間も桁違いの確認を出す：U2・小-15）', RS, [['    if (activeTrip && !isJpy && !backOnly && validRate && shouldCheckRate({', '    if (activeTrip && !isJpy && validRate && shouldCheckRate({']]],
  ['P17 「手動のまま使う」を押しても書かない（N36・中-1）', RS, [['    const r = await fxs.switchToManual(current);', '    const r = { notice: null, failure: false };']]],
  ['P18 「手動のまま使う」が今の manual_rate でなく欄の値を書く（中-1）', RS, [['    const r = await fxs.switchToManual(current);', '    const r = await fxs.switchToManual(rateNum);']]],
  ['P19 R3 の「自動に戻す」を押しても何もしない（N37）', RS, [['                onPress={() => { void handleSwitchToAuto(); }}\n                disabled={!fxs.switchEntry.enabled || mixed.buttons', '                onPress={() => undefined}\n                disabled={!fxs.switchEntry.enabled || mixed.buttons']]],
  ['P20 確認の「今のまま使う」が「使う」を実行する（N39）', RS, [["onPress={() => { void handleDecide('keep'); }}", "onPress={() => { void handleDecide('use'); }}"]]],
  ['P21 手動への切り替えが書けなくても閉じる（N41）', RS, [['          showNotice(switched.notice, switched.failure);\n          return;\n', '          showNotice(switched.notice, switched.failure);\n']]],
  ['P22 「手動に切り替える」で提案値を欄へ入れない（N42）', RS, [["    setRate(suggested === null ? '' : formatNumberForInput(roundRateForDisplay(suggested), deviceDecimalSeparator()));", "    setRate('');"]]],
  ['P23 提案値を丸めない（小-2）', RS, [['formatNumberForInput(roundRateForDisplay(suggested), deviceDecimalSeparator())', 'formatNumberForInput(suggested, deviceDecimalSeparator())']]],
  ['P24 自動の旅行に「再取得」を出さない（中-5）', RS, [['{!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.label !== null && (', '{false && (']]],
  ['P25 「再取得」の押せない理由の1行を出さない（中-5）', RS, [['              {!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.hint !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.refetchEntry.hint)}</ThemedText>}\n', '']]],
  ['P26 押せない間も「再取得」を押せる（中-5）', RS, [['                  disabled={!fxs.refetchEntry.enabled}\n', '                  disabled={false}\n']]],
  ['P27 「再取得」の結果の文を出さない（中-5）', RS, [['    const r = await fxs.refetch();\n    showNotice(r.notice, r.failure);', '    await fxs.refetch();']]],

  // ── 画面：trip-edit（検品の N49〜N51・小-5・小-6・小-12） ──
  ['E10 名前だけの保存でも L の変更を呼ぶ（自動の値が消える：N49）', TE, [['        if (cur !== origCurrencyRef.current) {\n          const local = await fxs.changeLocal(', '        if (true) {\n          const local = await fxs.changeLocal(']]],
  ['E11 L の変更が書けなくても閉じる・切り替える（N50）', TE, [["            else Alert.alert(fxLine(local.notice), undefined, [{ text: t('common.ok') }]);\n            return;\n", "            else Alert.alert(fxLine(local.notice), undefined, [{ text: t('common.ok') }]);\n"]]],
  ["E12 L を変えた後の注（入れ直し・国内）を出さない（N51）", TE, [["          if (local.notice !== null && !manualEntry) Alert.alert(t('tripEdit.alert.currencyChange.title'), fxLine(local.notice), [{ text: t('common.ok') }]);\n",""]]],
  ['E13 この保存で使用中にする旅行の L の変更の注を、使用中でない扱いにする（小-6）', TE, [['fxs.changeLocal(cur, makeActive && activeTrip?.id !== id)', 'fxs.changeLocal(cur)']]],
  ['E14 自動の旅行の1行を、選び直した通貨でなく保存済みの L で出す（小-5）', TE, [['fxs.editSummaryFor(initedTripId === trip.id ? currency : trip.base_currency) ?? fxs.editPlan.summary', 'fxs.editPlan.summary']]],
  ['E15 自動の旅行の1行のラベルが「（手入力）」になる（小-5）', TE, [["小-5・小-7） */}\n            <ThemedText style={styles.label}>{t('tripCreated.summary.rate')}", "小-5・小-7） */}\n            <ThemedText style={styles.label}>{t('trip.form.rate.label')}"]]],
  ['E16 L の変更だけが書けなかった時も「保存できませんでした」と言い切る（小-12）', TE, [["            else Alert.alert(fxLine(local.notice), undefined, [{ text: t('common.ok') }]);\n            return;", "            else Alert.alert(t('trip.alert.saveFailed.title'), fxLine(local.notice), [{ text: t('common.ok') }]);\n            return;"]]],
  ['E17 trip-edit が R3 の判定に手入力の値を渡さない（小-7）', TE, [['    manualRate: fxManualRate,\n    ops:', '    manualRate: undefined,\n    ops:']]],

  // ── 出所・辞書・配線（検品の N34・N55〜N59・U1） ──
  ['R03 直接取得の出所を常に設定済みにする（N34）', 'src/lib/fx/fx-source-direct.ts', [['    configured: () => buildFrankfurterUrl(env) !== null,', '    configured: () => true,']]],
  ['D05 th の「取得したレート」の文から {rate} を落とす（N55）', 'src/i18n/dict/th.ts', [["'อัตราที่ดึงมา: 1 {local} = {rate} {home} ({date})'", "'อัตราที่ดึงมา: 1 {local} = {home} ({date})'"]]],
  ['D06 zh-Hans の「古いレート」の文の {count} を別の名前にする（N56）', 'src/i18n/dict/zh-Hans.ts', [["'fx.staleNotice.stale': { other: '此汇率为 {count} 天前的数据。' },", "'fx.staleNotice.stale': { other: '此汇率为 {days} 天前的数据。' },"]]],
  ['D07 es の確認の「今のまま」を「新しい値を使う」と同じ訳にする（N57）', 'src/i18n/dict/es.ts', [["  'fx.confirm.keep': 'Mantener el cambio actual',", "  'fx.confirm.keep': 'Usar el nuevo cambio',"]]],
  ['D08 en の辞書の「再取得」のキーが欠ける（中-5）', 'src/i18n/dict/en.ts', [["  'fx.refetch.fetching':", "  'fx.refetch.fetchingX':"]]],
  ['D09 zh-Hant の辞書の「通貨の変更だけ書けなかった」のキーが欠ける（小-12）', 'src/i18n/dict/zh-Hant.ts', [["  'fx.edit.localNotApplied':", "  'fx.edit.localNotAppliedX':"]]],
  ['D10 de の辞書の「しばらくしてから」のキーが欠ける（中-5）', 'src/i18n/dict/de.ts', [["  'fx.refetch.wait':", "  'fx.refetch.waitX':"]]],
  ['K01 画面の辞書のキー「使用中でない旅行の注」の文字列を取り違える（小-6）', SCORE, [["  editLocalChangeLater: 'fx.edit.localChangeLater',", "  editLocalChangeLater: 'fx.edit.localChangeLaterX',"]]],
  ['K02 use-trips（ネイティブ）が確認の「使う」に条件なしの書き込みを渡す（N58）', 'src/hooks/use-trips.native.ts', [['    confirmTripAutoRate: tripOps.confirmTripAutoRate,', '    confirmTripAutoRate: tripOps.setTripAutoRate,']]],
  ['K03 use-trips（Web）が確認の「使う」に条件なしの書き込みを渡す（N59）', 'src/hooks/use-trips.ts', [['    confirmTripAutoRate: tripOps.confirmTripAutoRate,', '    confirmTripAutoRate: tripOps.setTripAutoRate,']]],
  ['G01 カメラの部品が use-fx-trip-screen を取り込む（U1：中-4）', 'src/components/camera/CameraPreview.tsx', [["import { StyleSheet, View } from 'react-native';\n", "import { StyleSheet, View } from 'react-native';\nimport { useFxTripScreen as fxsProbe } from '@/hooks/use-fx-trip-screen';\n"]]],
  ['G02 ライブ文字の部品が use-fx-trip-screen を取り込む（U1：中-4）', 'src/components/live-text/LocalLanguageRow.tsx', [["import { Alert, Pressable, StyleSheet } from 'react-native';\n", "import { Alert, Pressable, StyleSheet } from 'react-native';\nimport { useFxTripScreen as fxsProbe } from '@/hooks/use-fx-trip-screen';\n"]]],
  ['G03 ほかの hook が use-fx-trip-screen を経由して再 export する（U1：中-4）', 'src/hooks/use-fx-auto-refresh.ts', [["import { useEffect } from 'react';\n", "import { useEffect } from 'react';\nexport { useFxTripScreen } from '@/hooks/use-fx-trip-screen';\n"]]],
  // ── PX-05（解約の後の手入力・送る直前の権利） ──
  ["X01 旅行の編集：通貨を変えて前と同じ文字を入れた時に、手で入れた値と見ない", TE, [["currencyChanged || rate !== openedRateText","rate !== openedRateText"]]],
  ["X02 レートの設定：開いている間に入口が出せなくなっても欄を出さない", RS, [["!autoTrip || !fxs.enabled ||","!autoTrip ||"]]],
  ["X03 AI 翻訳の送り直しで権利を引き直さない", AITR, [["if (!usableRef.current) {","if (false) {"]]],
  ["X04 AI 翻訳の権利の印が一度切れたら戻らない", AITR, [["usableRef.current = usable;","if (!usable) usableRef.current = false;"]]],
  ["X05 旅程の読み取りで送る直前に権利を引き直さない", ITIN, [["if (!openRef.current) {","if (false) {"]]],
  ["X06 旅程の権利の印が一度切れたら戻らない", ITIN, [["openRef.current = open;","if (!open) openRef.current = false;"]]],
  ["X07 入口が出せない時も「再取得するか」と言う（canFetch を見ない）", TCORE, [["ctx.canFetch === false ?","false ?"]]],
  ["X08 切り替えだけ落ちた時に「保存できませんでした」と言う", TE, [["Alert.alert(fxLine({ key: FX_KEYS.editRateNotApplied }), undefined,","Alert.alert(t('trip.alert.saveFailed.title'), fxLine(switched.notice),"]]],
  ["X09 入口が閉じている時は、確かめた印を出所の行へ渡さない（押してもボタンが残る）", HOOK, [["const staleConfirmed = useStaleConfirmed(trip);","const staleConfirmed = useStaleConfirmed(trip) && enabled;"]]],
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
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.FX_MUT_CONCURRENCY ?? '2'}`, ...TESTS], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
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

const targets = pickTargets(M);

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
