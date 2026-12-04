/**
 * W-10b の変異検査：W-10b（旅行の画面 trip-edit・rate-setup の為替の入口）で足した規則を1か所ずつ壊し、W-10b の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * W-09 の150件・W-10a の104件・W-10a2 の85件・W-10a3 の94件は `fx-w09-`・`fx-w10-`・`fx-w10a2-`・`fx-w10a3-mutation-check.mjs` が別に持つ。
 *   node scripts/fx-w10b-mutation-check.mjs            全部
 *   node scripts/fx-w10b-mutation-check.mjs 3 12       番号を指定
 *   node scripts/fx-w10b-mutation-check.mjs --check    from が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた（時間切れも止まった扱い）。「すり抜け」＝試験が通った。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す（CLAUDE.md の「規則を変えたら」と同じ考え方）。
 * - 動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。1件ずつ流す（並べて流さない）。
 */
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = [
  'src/hooks/use-fx-trip-screen-w10b.test.mjs',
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

/**
 * [番号の見出し, ファイル, [[from, to], …]]
 * 等しい変異と判断して入れなかった物：
 *  - 取得の経路の確認・反映の細部（`setActiveTripAutoRate` ほか）：W-09・W-10a・W-10a2・W-10a3 の変異検査が持つ
 *  - `FxSource.configured` を `env.relayUrl` だけにする：既定（URL なし）はどちらも偽で、見える違いが無い
 *  - rate-setup の保存の関数の `|| backOnly`（保存の条件から外す）：手入力の欄が無い間は入力の文字列が空で、`!validRate` が先に戻るので、外しても見える違いが無い（防御として残してある）
 *  - 画面の `busy` の立て下げ：連打の試験を持たない（W-10c で同意の画面と合わせて見直す）
 */
const M = [
  // ── hook（use-fx-trip-screen） ──
  ['H01 入口の可否を常に真にする（無料版・出所なしでも出す）', HOOK, [['  const enabled = actions.canShowFxUi();', '  const enabled = true;']]],
  ['H02 開いた時に stored を呼ばない', HOOK, [["        await refreshRef.current('stored');\n      } catch {\n        // 読めなくても", "      } catch {\n        // 読めなくても"]]],
  ['H03 使用中の旅行が変わっても読み直さない（effect の依存から旅行を外す）', HOOK, [['  }, [enabled, tripId]);', '  }, [enabled]);']]],
  ['H04 入口が出せない間も端末の状態を読む・stored を呼ぶ', HOOK, [['    if (!enabled) return undefined;\n    let alive = true;', '    let alive = true;']]],
  ['H05 refreshStored が入口の可否を見ない', HOOK, [['    if (!actionsRef.current.canShowFxUi()) return;\n', '']]],
  ['H06 refreshStored が取得の契機に manual を渡す', HOOK, [["      await refreshRef.current('stored');\n    } catch {\n      // 投げない", "      await refreshRef.current('manual');\n    } catch {\n      // 投げない"]]],
  ['H07 allowMock を真の直書きにする', HOOK, [['      const allowMock = actions.allowMock();', '      const allowMock = true;']]],
  ['H08 pairValueForCreate へ急変の印を落とした値を渡す', HOOK, [['pairValueForCreate(snapshot, local, home, now(), { allowMock });', 'pairValueForCreate(snapshot === null ? null : { ...snapshot, suspect: [] }, local, home, now(), { allowMock });']]],
  ['H09 保存済みの値が使えても手動の取得を呼ぶ', HOOK, [["      if (value === null || value.status === 'unusable') {", '      if (true) {']]],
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
  ['H23 7日超の確かめを入口が出せない間も渡す', HOOK, [['  const staleConfirmed = enabled && confirmedStale;', '  const staleConfirmed = confirmedStale;']]],
  ['H24 読み終える前から「自動にする」を出す', HOOK, [['  const loaded = enabled && stored.loaded;', '  const loaded = enabled;']]],
  ['H25 R3 の「自動に戻す」を出さない', HOOK, [['    allowAutoRow: trip !== null && isAutoTrip(trip) && typeof manualRate === \'number\' && Number.isFinite(manualRate) && manualRate > 0,', '    allowAutoRow: false,']]],
  ['H26 「古いことを承知で使う」が別の旅行の確かめを記録する', HOOK, [['      useFxStore.getState().confirmStale(trip.id, fetchedAt);', '      useFxStore.getState().confirmStale(0, fetchedAt);']]],
  ['H27 同意が要る時の取得で「同意が要る」を止めない（askConsent を無視）', HOOK, [["        if (read.askConsent) return { kind: 'blocked', notice: fxText(FX_KEYS.switchNeedsConsent) };\n", '']]],
  ['H28 通信しない反映の失敗を外へ投げる（refreshStored の try を外す）', HOOK, [["    try {\n      await refreshRef.current('stored');\n    } catch {\n      // 投げない\n    }", "    await refreshRef.current('stored');"]]],

  // ── 核（fx-trip-screen-core） ──
  ['T01 アーカイブした旅行にも「自動にする」を出す', TCORE, [['  if ((trip.archived_at ?? null) !== null) return hidden;\n', '']]],
  ['T02 入口が出せない・読み終えていない時も出す', TCORE, [['  if (!input.enabled || !input.loaded || trip === null) return hidden;', '  if (trip === null) return hidden;']]],
  ['T03 国内の旅行に出す（L を基準通貨と別にして渡す）', TCORE, [['    local: trip.base_currency,\n    home,\n  });', "    local: 'ZZZ',\n    home,\n  });"]]],
  ['T04 同意が無くても押せる', TCORE, [['    enabled: !view.needsConsent && !input.busy,', '    enabled: !input.busy,']]],
  ['T05 押せない理由の文を出さない', TCORE, [['    reason: view.needsConsent ? fxText(FX_KEYS.switchNeedsConsent) : null,', '    reason: null,']]],
  ['T06 need_consent を押せない状態として止めない', TCORE, [["    case 'need_consent':\n", '']]],
  ['T07 取得の失敗を失敗として出さない', TCORE, [['fxText(flow.noticeKey ?? FX_KEYS.createFailed), failure: true }', 'fxText(flow.noticeKey ?? FX_KEYS.createFailed), failure: false }']]],
  ['T08 組が無いだけの時に失敗として出す', TCORE, [['fxText(flow.noticeKey ?? FX_KEYS.createNoPair), failure: false }', 'fxText(flow.noticeKey ?? FX_KEYS.createNoPair), failure: true }']]],
  ['T09 確認の文に取得したレートの行を出さない', TCORE, [['      lines.push(fxText(FX_KEYS.switchToAutoValue, { local: v.local, rate: v.rate, home: v.home, date: v.date }));\n', '']]],
  ['T10 前に入力したレートの行を出さない', TCORE, [['      if (input.previousManualRate !== null) {', '      if (false) {']]],
  ['T11 目安から外れる値の「確認が先」の行を出さない', TCORE, [["      if (flow.phase === 'confirm' && flow.noticeKey !== null) lines.push(fxText(flow.noticeKey));\n", '']]],
  ['T12 手動の取得の失敗を value として扱う', TCORE, [["  if (status === 'failed' || status === 'error') return 'failed';\n", '']]],
  ['T13 値が1つも無くても value として扱う', TCORE, [["  return hasSnapshot ? 'value' : 'failed';", "  return 'value';"]]],
  ['T14 自動でない旅行にも出所の行を出す', TCORE, [["  if (view.kind !== 'auto') return { view, lines: [], showStaleUse: false, showSwitchToManual: false };\n", '']]],
  ['T15 出所の行の古さの日数を渡さない', TCORE, [['    lines.push(view.daysAgo !== null ? fxText(view.noticeKey, { count: view.daysAgo }) : fxText(view.noticeKey));', '    lines.push(fxText(view.noticeKey));']]],
  ['T16 入口が出せない間も自動の旅行として扱う（編集）', TCORE, [['  const auto = input.enabled && isAutoTrip(input.trip);', '  const auto = isAutoTrip(input.trip);']]],
  ['T17 「レートの設定へ」を使用中でない旅行にも出す', TCORE, [['    toRateSetup: input.isActive ? fxText(FX_KEYS.editToRateSetup) : null,', '    toRateSetup: fxText(FX_KEYS.editToRateSetup),']]],
  ['T18 自動の値の1行の通貨を取り違える', TCORE, [['{ local: input.trip.base_currency, home })', '{ local: home, home })']]],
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
  ['A01 入口の可否が出所の設定を見ない', ACT, [['        return allowedToFetch() && (deps.sourceReady === undefined || deps.sourceReady() === true);', '        return allowedToFetch();']]],
  ['A02 入口の可否がプラン・環境を見ない', ACT, [['        return allowedToFetch() && (deps.sourceReady === undefined || deps.sourceReady() === true);', '        return deps.sourceReady === undefined || deps.sourceReady() === true;']]],
  ['A03 出所の判定が投げたら入口を出す', ACT, [["        return allowedToFetch() && (deps.sourceReady === undefined || deps.sourceReady() === true);\n      } catch {\n        return false;", "        return allowedToFetch() && (deps.sourceReady === undefined || deps.sourceReady() === true);\n      } catch {\n        return true;"]]],
  ['A04 allowMock を常に真にする', ACT, [['        return deps.allowMock?.() === true;', '        return true;']]],
  ['U01 hook が出所の設定を渡さない（sourceReady を常に真）', USEACT, [['        sourceReady: () => deps.source.configured === undefined || deps.source.configured(),', '        sourceReady: () => true,']]],
  ['U02 hook が出所の設定を取り違える', USEACT, [['        sourceReady: () => deps.source.configured === undefined || deps.source.configured(),', '        sourceReady: () => deps.source.configured === undefined || !deps.source.configured(),']]],
  ['U03 hook の allowMock を常に真にする', USEACT, [["        allowMock: () => deps.source.id === 'mock',", '        allowMock: () => true,']]],
  ['U04 hook の allowMock を模擬でない時に真にする', USEACT, [["        allowMock: () => deps.source.id === 'mock',", "        allowMock: () => deps.source.id !== 'mock',"]]],
  ['R01 中継の出所を常に設定済みにする（本番の Build でも入口が出る）', RELAY, [['    configured: () => isConfiguredHttpsUrl(env.relayUrl ?? FX_RELAY_URL),', '    configured: () => true,']]],
  ['R02 模擬の出所を未設定にする', MOCK, [['    configured: () => true,', '    configured: () => false,']]],

  // ── 画面：rate-setup ──
  ['P01 入口が出せない間も自動の旅行として扱う', RS, [['  const autoTrip = fxs.enabled && activeTrip != null && isAutoTrip(activeTrip);', '  const autoTrip = activeTrip != null && isAutoTrip(activeTrip);']]],
  ['P02 R3 でも手入力の欄を隠す', RS, [["  const showManualInput = !autoTrip || resolvedRate?.mode === 'manual' || manualMode;", '  const showManualInput = !autoTrip || manualMode;']]],
  ['P03 自動の旅行で手入力の欄を出さない時も保存に進む（backOnly を偽にする）', RS, [['  const backOnly = isJpy || (autoTrip && !showManualInput);', '  const backOnly = isJpy;']]],
  ['P04 7日超の確かめを常に渡す', RS, [['useResolvedTripRate(activeTrip, fxs.staleConfirmed)', 'useResolvedTripRate(activeTrip, true)']]],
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
  ['E01 自動の旅行として扱わない（編集の入口が出ない）', TE, [['  const autoTrip = fxs.editPlan.auto;', '  const autoTrip = false;']]],
  ['E02 旅行を切り替えた後に stored を呼ばない', TE, [['        void fxs.refreshStored();\n', '']]],
  ['E03 L を変えても自動の値を消さない（changeLocal を呼ばない）', TE, [['        if (cur !== origCurrencyRef.current) {\n          const local = await fxs.changeLocal(cur);', '        if (false) {\n          const local = await fxs.changeLocal(cur);']]],
  ['E04 自動の旅行にもレートの入力欄を出す', TE, [['        {!isJpy && !autoTrip && (', '        {!isJpy && (']]],
  ['E05 「レートの設定へ」の行き先を取り違える', TE, [["router.push('/rate-setup')", "router.push('/')"]]],
  ['E06 自動の旅行の保存の結果の文を出さない', TE, [['        if (edited.noticeKey !== null) {', '        if (false) {']]],
  ['E07 自動の旅行の L の変更の確認が手動の文のまま', TE, [["autoTrip && fxs.editPlan.summary !== null ? fxLine({ key: FX_KEYS.editLocalChangeConfirm }) : t('tripEdit.alert.currencyChange.body')", "t('tripEdit.alert.currencyChange.body')"]]],
  ['E08 自動の旅行も保存の列を手動と同じにする', TE, [['buildTripEditFields({ auto: autoTrip, name: nm,', 'buildTripEditFields({ auto: false, name: nm,']]],
  ['E09 自動の旅行でも保存のレートの条件を求める', TE, [['    if (!autoTrip && cur !== homeCurrency && r <= 0) return;', '    if (cur !== homeCurrency && r <= 0) return;']]],

  // ── 文の組み立て・辞書 ──
  ['X01 レートを端末の小数点で書かない', FXTEXT, [["    params[name] = name === 'rate' ? localizeNumberText(String(value), decimalSeparator) : value;", '    params[name] = value;']]],
  ['X02 出所の名前を訳さずにキーのまま差し込む', FXTEXT, [['  for (const [name, key] of Object.entries(text.keyParams ?? {})) params[name] = t(key as MessageKey);', '  for (const [name, key] of Object.entries(text.keyParams ?? {})) params[name] = key;']]],
  ['D01 ja の辞書から「自動にする」を外す', 'src/i18n/dict/ja.ts', [["  'fx.switch.toAutoButton': '自動にする',\n", '']]],
  ['D02 en の辞書の確認の「使う」のキーが欠ける', 'src/i18n/dict/en.ts', [["  'fx.confirm.useNew':", "  'fx.confirm.useNewX':"]]],
  ['D03 de の辞書の「取得したレート」のキーが欠ける', 'src/i18n/dict/de.ts', [["  'fx.switch.toAutoValue':", "  'fx.switch.toAutoValueX':"]]],
  ['D04 ko の辞書の「壊れた値」の文のキーが欠ける', 'src/i18n/dict/ko.ts', [["  'fx.edit.brokenValue':", "  'fx.edit.brokenValueX':"]]],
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
