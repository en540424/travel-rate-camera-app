/**
 * W-10c の変異検査：W-10c（為替の同意の画面・為替の設定の画面・同意への道・W-10b2 の小の直し・辞書）で足した規則を1か所ずつ壊し、W-10c の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * **W-10c の検品（d3dee1b）への対応で、96〜148 を足した**（中-1・中-2・中-4〜中-6・小-1〜小-8。すり抜けた 20 S07・38 V07・56 K15 は、書き込み中の試験・出典の2行それぞれの試験・核の試験を足して止める）。
 * **Human の決定（2026-12-05）への対応で、170〜185（H01〜H16）を足した**（2段の門・無料版でも同意を取り消せる・再同意で定期更新を明示的に選ぶ）。この時、同じ決定で `from` が変わった 13 件（S01・S02・S05・U06・K06〜K08・A01・S13・K41・K42・K44・S18）も直した。
 * **2026-12-06（Pro+ の同意は常に明示の選び＝H-X42 §3 の同意の管理）への対応で、U05・U06・U11・K06・K07・K40・H05・H06・H08・H09 の `from`／意味を直した**（既定の on のスイッチと `defaultOn`・`periodicExplicit` を無くした。K06 が「既定の on に戻る」を見張る）。
 * **b8b9d4b の独立検品（直してから可）への対応で、186〜193（H17〜H24）を足した**（中-1：取り消し・Pro の同意が定期更新の欄を消さない＝Pro+ → 取り消し → Pro → Pro+ で選ばないまま定期取得が再開する・小-3：同意の hook の `accept` の守り・「使わない」のボタン・設定タブの hook の読みの掃除・設定の画面の門の available と sourceReady）。C13 の見出しを今の意味に直した。
 * **確認の検品（b40ec7f）への対応で、149〜169 を足した**（小-A〜小-E：置き場が読めない時の文・次の自動更新の条件・ECB の出典の文の言語ごとの見張り・「定期更新を設定する」の門・定期更新の設定の画面・取り消しの出し直し）。
 *  この時、検品（中-A）が見つけた旧い道具3本の壊れた `from` 6件（`fx-w10b` の A01〜A03・`fx-w10a2` の H01・H02・`fx-w10` の #75）も直した。
 * W-09 の150件・W-10a の104件・W-10a2 の85件・W-10a3 の94件・W-10b の185件は `fx-w09-`・`fx-w10-`・`fx-w10a2-`・`fx-w10a3-`・`fx-w10b-mutation-check.mjs` が別に持つ。
 *   node scripts/fx-w10c-mutation-check.mjs            全部
 *   node scripts/fx-w10c-mutation-check.mjs 3 12       番号を指定
 *   node scripts/fx-w10c-mutation-check.mjs --check    from が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた。「時間切れ」「試験が走らなかった」は止まった数に入れず別に数える（試験が変異を見張った証拠にならない）。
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
  'src/hooks/use-fx-w10c.test.mjs',
  'src/hooks/use-fx-w10c-review.test.mjs',
  'src/lib/fx/fx-settings-screen-core.test.mjs',
  'src/lib/fx/fx-consent-approval-core.test.mjs',
  'src/lib/fx/fx-static-w10c.test.mjs',
  'src/hooks/settings-tab-equivalence-w10c.test.mjs',
  // UX-02 U7a：為替の行は旅行タブに在る（G01〜G03・G07 を見張る）
  'src/hooks/trip-tab-equivalence-ux02.test.mjs',
  'src/components/trip-tab-render.test.mjs',
  'src/hooks/use-fx-trip-screen-w10b.test.mjs',
  'src/hooks/use-fx-trip-screen-w10b2.test.mjs',
  'src/lib/fx/fx-static-w10b.test.mjs',
  'src/lib/fx/fx-static-w09.test.mjs',
  'src/i18n/i18n-dict.test.mjs',
  'src/hooks/use-fx-wiring-w10b.test.mjs',
  'src/lib/fx/fx-screen-core-w10a.test.mjs',
  'src/utils/screen-wiring-w07.test.mjs',
  'src/lib/fx/manual-rate-readers-w07.test.mjs',
  'src/utils/locale-date-g6.test.mjs',
];
/** 旅行の画面（rate-setup）の入口に触れる変異だけが追加で流す重い試験（旧い版との全組の比べ） */
const EQUIVALENCE = ['src/hooks/trip-screens-equivalence-w10b.test.mjs'];
const TIMEOUT_MS = 240_000;

const CH = 'src/hooks/use-fx-consent-screen.ts';
const SH = 'src/hooks/use-fx-settings-screen.ts';
const CS = 'src/app/fx-consent.tsx';
const SS = 'src/app/fx-settings.tsx';
const CORE = 'src/lib/fx/fx-settings-screen-core.ts';
const TCORE = 'src/lib/fx/fx-trip-screen-core.ts';
const HOOK = 'src/hooks/use-fx-trip-screen.ts';
const RS = 'src/app/rate-setup.tsx';
const TAB = 'src/app/(tabs)/trip.tsx';
const LAYOUT = 'src/app/_layout.tsx';
const KIT = 'src/lib/fx/fx-static-kit.test.mjs';
const FXTEXT = 'src/i18n/fx-text.ts';
const INSTANT = 'src/utils/instant-text-core.ts';
const SCREENCORE = 'src/lib/fx/fx-screen-core.ts';
const SCHED = 'src/lib/fx/fx-schedule-core.ts';
const USEFXLINE = 'src/i18n/use-fx-line.ts';
const ACT = 'src/hooks/use-fx-actions.ts';
const ACTCORE = 'src/lib/fx/fx-actions-core.ts';
const SCORE = 'src/lib/fx/fx-storage-core.ts';
const dict = (lang) => `src/i18n/dict/${lang}.ts`;
const J = (...lines) => lines.join('\n');

/**
 * [番号の見出し, ファイル, [[from, to], …], { eq?: true }]
 * 等しい変異と判断して入れなかった物：
 *  - 画面の `if (!view.available) return <View … />`：核が「出さない」を返す時の画面は、文も押せる物も出さない（外した版も見える違いが無い）
 *  - `loaded: enabled && stored.loaded` の `loaded` を常に真にする：読み終えた後の見え方は同じ（読む前の一瞬の差で、終わった状態の試験には出ない）
 *  - `aliveRef` の確認（画面が閉じた後の state の書き込み）：偽の React の実行系は、閉じた後の state の書き込みを検知しない。
 *    **独立検品の C1（同意の hook が閉じた後も文を state へ書く）・H2（旅行の hook の `reloadStored` が閉じた後も state へ書く）は、同じ理由で検知できない物として受け入れる**
 *    （閉じた後に返す `done` は C14 で止める＝二重の `router.back()` は防いでいる）
 *  - 独立検品（W-10c・d3dee1b）の独立変異のうち、A5（`setPeriodic` が `control !== 'switch'` を見ない）は A04（hook を直に呼ぶ試験）、C2（同意の画面の定期更新のスイッチが書き込み中も動く）は U11（disabled を見る試験）で止める（検品では「害なし」と見ていたが、止められる形にした）。
 *  - **C3（同意の hook の `accept` が `v.show` を見ない）は等しい変異**：`accept.enabled` は `show` が真の時だけ真（`describeConsentScreen` が隠す時は `HIDDEN_CONSENT` の `enabled: false`）なので、`!v.accept.enabled` が重ねて守る。変異にして流すと「すり抜け」になる事を確かめて外した（試験 `use-fx-w10c-review.test.mjs` の「中-4 C3」は、その挙動〈同意済みの時に accept() を直に呼んでも書かない〉を固定する）
 *  - 旧い「`describeSettingsScreen` の `known && …nextAutoAttemptAt`」の等しい変異は、次の自動更新の目安を核（`nextPeriodicAttemptAtMs`）で作るようにしたので無くなった（K39 が止める）
 *  - 同意の画面・設定の画面の hook で `enabled` だけを常に真にする：読み直しの門（`reload` の `canShowFxUi()`）が重ねて守るので、読み込みは起きず見える違いが無い（最初の版が「すり抜け」で見つかった。C01・S01 は、両方の門を外す版にした）
 */
const M = [
  // ── 同意の画面の hook（use-fx-consent-screen） ──
  ['C01 同意の画面の hook が入口の可否を見ない（無料版・出所なしでも読み・出す。画面の可否 `enabled` と読み直しの門の両方を外す）', CH, [['  const enabled = actions.canShowFxUi();', '  const enabled = true;'], [J('      if (!actionsRef.current.canShowFxUi()) return;', ''), '']]],
  ['C02 入口が出せない間も端末の状態を読む', CH, [
    [J('      if (!actionsRef.current.canShowFxUi()) return;', '      genRef.current += 1;'), '      genRef.current += 1;'],
    [J('    if (!enabled) return;', '    void reload();'), '    void reload();'],
  ]],
  ['C03 「同意する」を押した時に入口の門を見直さない（出所が外れた後でも書く）', CH, [['    if (!a.canShowFxUi() || v === null || !v.show || !v.accept.enabled) return { done: false };', '    if (v === null || !v.show || !v.accept.enabled) return { done: false };']]],
  ['C04 「同意する」の同じ tick の2度押しを止めない', CH, [[J('    if (busyRef.current) return { done: false };', '    const a = actionsRef.current;'), '    const a = actionsRef.current;']]],
  ['C05 同意を書いた後に状態を読み直さない', CH, [[J('      await reload();', ''), '']]],
  ['C06 同意を書いた後に読み直すのは書けた時だけ（失敗の後に遅れて届いた同意を拾わない）', CH, [['      await reload();', '      if (w.done) await reload();']]],
  ['C07 読み直した結果が同意済みでも、失敗の文を出し続ける（文と状態が食い違う）', CH, [['    notice: view.already ? NO_NOTICE : notice,', '    notice,']]],
  ['C08 同意を書く時に定期更新の選びを渡さない', CH, [['        outcome = await a.saveConsent(consentSaveOptions(v));', '        outcome = await a.saveConsent();']]],
  ['C09 同意の保存が投げても握らない', CH, [[J('      try {', '        outcome = await a.saveConsent(consentSaveOptions(v));', '      } catch {', "        outcome = { ok: false, reason: 'write_failed' };", '      }'), '      outcome = await a.saveConsent(consentSaveOptions(v));']]],
  ['C10 定期更新のスイッチを動かしただけで書く（同意する前に書く）', CH, [['      if (enabled) setChosen(on === true);', '      if (enabled) { void actionsRef.current.setPeriodicUpdate(on === true); setChosen(on === true); }']]],
  ['C11 同意が書けなかった時も「書けた」と返す（画面が閉じる）', CH, [['      return { done: w.done && aliveRef.current };', '      return { done: true };']]],
  ['C12 同意の保存の失敗の文を出さない', CH, [['      if (aliveRef.current) setNotice({ lines: w.lines, failure: w.failure });', '']]],
  ['C13 読み直した定期更新の値を捨てる（同意済みで設定済みの Pro+ を、値が無い「定期更新を設定する」と見誤る。2026-12-06：保存してある値は初めの選びでなく、「設定済みか」の判断にだけ使う）', CH, [['periodicUpdate: view.periodicUpdate })', 'periodicUpdate: null })']]],

  // ── 為替の設定の画面の hook（use-fx-settings-screen） ──
  ['S01 設定の画面の hook が入口の可否を見ない（画面の可否 `enabled` と読み直しの門の両方を外す）', SH, [['  const enabled = actions.canShowFxSettings();', '  const enabled = true;'], [J('      if (!actionsRef.current.canShowFxSettings()) return;', ''), '']]],
  ['S02 「自動で取得する」を on にする操作が同意を書く', SH, [["    if (next) return a.canShowFxUi() && v.autoFetch.shown && v.autoFetch.enabled ? 'consent' : 'blocked';", "    if (next) return runWrite('revoke', () => a.saveConsent());"]]],
  ['S03 設定の書き込みの後に読み直さない', SH, [[J('      await reload();', ''), '']]],
  ['S04 設定の書き込みの後に読み直すのは書けた時だけ（失敗の後に遅れて届いた書き込みを拾わない）', SH, [['      await reload();', '      if (w.done) await reload();']]],
  ['S05 取り消しの同じ tick の2度押しを止めない', SH, [["    if (busyRef.current || !a.canShowFxSettings() || v === null || !v.available) return 'blocked';", "    if (!a.canShowFxSettings() || v === null || !v.available) return 'blocked';"]]],
  ['S06 設定の書き込みが投げても握らない', SH, [[J('      try {', '        outcome = await write();', '      } catch {', "        outcome = { ok: false, reason: 'write_failed' };", '      }'), '      outcome = await write();']]],
  ['S07 書き込みの始めに前の結果の文を消さない', SH, [[J('      if (aliveRef.current) setNotice(NO_NOTICE);', '      let outcome: FxSettingsWriteOutcome;'), '      let outcome: FxSettingsWriteOutcome;']]],
  ['S08 取り消しが書けなかった時も「書けた」と扱う', SH, [["    return runWrite('revoke', () => a.revokeConsent());", "    return runWrite('revoke', () => a.revokeConsent().then(() => ({ ok: true })));"]]],
  ['S09 定期更新の切り替えの値を反対にして書く', SH, [['a.setPeriodicUpdate(on === true)', 'a.setPeriodicUpdate(on !== true)']]],
  ['S10 読み直した定期更新の値を捨てる（保存してある値が出ない）', SH, [[J('        periodicUpdate: view.periodicUpdate,', '        state: view.state,'), J('        periodicUpdate: null,', '        state: view.state,')]]],

  // ── 同意の画面（fx-consent.tsx） ──
  ['U01 書けなかった時も画面を閉じる', CS, [['    if (r.done) router.back();', '    router.back();']]],
  ['U02 「同意する」を書き込みの間も押せる', CS, [[J('              onPress={() => { void handleAccept(); }}', '              disabled={!view.accept.enabled}'), '              onPress={() => { void handleAccept(); }}']]],
  ['U03 「同意しない」が同意を書く', CS, [[J('            <Pressable onPress={() => router.back()} disabled={fxc.busy} accessibilityRole="button" style={[styles.secondary, fxc.busy && styles.disabled]}>', '              <ThemedText style={styles.secondaryText}>{fxLine(view.decline.label)}</ThemedText>'), J('            <Pressable onPress={() => { void handleAccept(); }} accessibilityRole="button" style={styles.secondary}>', '              <ThemedText style={styles.secondaryText}>{fxLine(view.decline.label)}</ThemedText>')]]],
  ['U04 保存の失敗の文の欄を出さない', CS, [['        {fxc.notice.lines.length > 0 && (', '        {false && (']]],
  ['U05 定期更新の選びの「使う」ボタンが動かない', CS, [['onPress={() => fxc.setPeriodic(true)}', 'onPress={() => undefined}']]],
  ['U06 定期更新の選び（使う・使わない）を出さない', CS, [['        {view.show && view.periodic.shown && view.periodic.label !== null && view.explicitPeriodic !== null && (', '        {false && (']]],
  ['U07 「同意済みです」の画面の閉じるを出さない', CS, [['        {view.already && (', '        {false && (']]],
  ['U08 同意の説明の文を出さない', CS, [['          {view.lines.map((line, i) => (', '          {[].map((line, i) => (']]],

  // ── 為替の設定の画面（fx-settings.tsx） ──
  ['V01 「自動で取得する」を on にしても同意の画面へ進まない', SS, [["    if (r === 'consent') router.push('/fx-consent');", '']]],
  ['V02 「同意を取り消す」のボタンが取り消さない（on にする側を呼ぶ）', SS, [['                onPress={() => { void handleAutoFetch(false); }}', '                onPress={() => { void handleAutoFetch(true); }}']]],
  ['V03 定期更新のスイッチの値を反対にして渡す', SS, [['onValueChange={(next) => { void fxs.setPeriodic(next); }}', 'onValueChange={(next) => { void fxs.setPeriodic(!next); }}']]],
  ['V04 同意の画面から戻っても読み直さない', SS, [[J('      if (firstFocus.current) {', '        firstFocus.current = false;', '        return;', '      }', '      void reload();'), J('      if (firstFocus.current) {', '        firstFocus.current = false;', '        return;', '      }')]]],
  ['V05 開いた最初のフォーカスでも読み直す（読みが重なる）', SS, [[J('      if (firstFocus.current) {', '        firstFocus.current = false;', '        return;', '      }', ''), '']]],
  ['V06 参考値・使い道・使い方の限りを出さない', SS, [['          {view.notices.map((line, i) => (', '          {[].map((line, i) => (']]],
  ['V07 出典を出さない', SS, [['          {view.attribution.map((line, i) => (', '          {[].map((line, i) => (']]],
  ['V08 取り消しのボタンを出さない', SS, [['            {view.revoke.shown && (', '            {false && (']]],
  ['V09 自動取得のスイッチが常に on', SS, [['                value={view.autoFetch.on}', '                value={true}']]],
  ['V10 定期更新が読めない時もスイッチを出す', SS, [["            {view.periodic.control === 'switch' ? (", '            {true ? (']]],

  // ── 画面の核（fx-settings-screen-core） ──
  ['K01 同意の画面の核が入口の可否を見ない', CORE, [['  if (!input.enabled || !input.loaded) return HIDDEN_CONSENT;', '  if (!input.loaded) return HIDDEN_CONSENT;']]],
  ['K02 同意の画面の核が読み終えたかを見ない', CORE, [['  if (!input.enabled || !input.loaded) return HIDDEN_CONSENT;', '  if (!input.enabled) return HIDDEN_CONSENT;']]],
  ['K03 同意が既にある時も説明を出す', CORE, [["  if (input.consent === 'present' && !periodicSetup) {", '  if (false) {']]],
  ['K04 同意の説明から「使い方の限り」を落とす', CORE, [['fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice));', 'fxText(FX_KEYS.noticeUsage));']]],
  ['K05 版が古い時の再同意の一言を落とす', CORE, [['  if (prompt.reconsent) lines.push(fxText(FX_KEYS.consentUpdated));', '']]],
  ['K06 定期更新の既定を on に戻す（2026-12-06：Pro+ の同意は、初めての同意も含め常に未選択から。既定の on の経路を作らない）', CORE, [['const periodicOn = input.chosenPeriodic ?? false;', 'const periodicOn = input.chosenPeriodic ?? true;']]],
  ['K07 利用者が選んだ定期更新の値を無視する', CORE, [['const periodicOn = input.chosenPeriodic ?? false;', 'const periodicOn = false;']]],
  ['K08 書き込み中も「同意する」を押せる', CORE, [['const acceptEnabled = !input.busy && (explicitPeriodic', 'const acceptEnabled = true && (explicitPeriodic']]],
  ['K09 Pro にも定期更新の選びを渡す', CORE, [['  return view.periodic.shown ? { periodicUpdate: view.periodic.on } : {};', '  return { periodicUpdate: view.periodic.on };']]],
  ['K10 「遅れて反映される」の一言を同意以外の失敗にも足す', CORE, [["  const mayApplyLater = !outcome.ok && outcome.reason === 'write_failed' && kind === 'consent';", "  const mayApplyLater = !outcome.ok && outcome.reason === 'write_failed';"]]],
  ['K11 同意の失敗に「遅れて反映される」の一言を足さない', CORE, [['  if (mayApplyLater) lines.push(fxText(FX_KEYS.consentMayApplyLater));', '']]],
  ['K12 失敗も「書けた」と返す', CORE, [['  return { lines, failure: v.failure, done: outcome.ok, mayApplyLater, consentAfter: v.consentAfter };', '  return { lines, failure: v.failure, done: true, mayApplyLater, consentAfter: v.consentAfter };']]],
  ['K13 定期更新の値が読めなくても分かっている扱いにする', CORE, [['  const known = input.periodicUpdate !== null;', '  const known = true;']]],
  ['K14 値が読めなくてもスイッチを出す（操作できる）', CORE, [['  const switchable = view.periodic.shown && proPlus && consentOn && known;', '  const switchable = view.periodic.shown && proPlus && consentOn;']]],
  ['K15 スイッチが無い時も定期更新を on と見せる', CORE, [['      on: switchable && view.periodic.on,', '      on: view.periodic.on,']]],
  ['K16 同意が無い時も取り消しのボタンを出す', CORE, [['    revoke: { shown: consentOn || input.revokeRetry, label: fxText(FX_KEYS.settingsRevoke) },', '    revoke: { shown: true, label: fxText(FX_KEYS.settingsRevoke) },']]],
  ['K17 同意が無い時も取り消しの説明を出す', CORE, [['    revokeBody: consentOn ? fxText(FX_KEYS.settingsRevokeBody) : null,', '    revokeBody: fxText(FX_KEYS.settingsRevokeBody),']]],
  ['K18 設定の画面の「使い方の限り」を落とす', CORE, [['    notices: [fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice)],', '    notices: [fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage)],']]],
  ['K19 辞書の対象の一覧から「遅れて反映」の一言を落とす', CORE, [[J('  FX_KEYS.consentMayApplyLater,', '  FX_KEYS.noticeNoAdvice,'), '  FX_KEYS.noticeNoAdvice,']]],
  ['K20 値が読めない時の理由の一言を出さない', CORE, [[': unset ? fxText(FX_KEYS.settingsPeriodicUnset) : null;', ': null;']]],

  // ── 旅行の画面の hook・核・画面（W-10b2 の小の直し・同意への道） ──
  ['T01 「自動にする」で取得した後に、画面の保存済みの値を読み直さない（小-1）', HOOK, [[J('        setStored(storedFrom(view));', '        consent = consentStateOf(view.consent);'), '        consent = consentStateOf(view.consent);']], { eq: true }],
  ['T02 取得の後の同意を読み直さない（取得の最中に取り消された同意で進む：小-1）', HOOK, [[J('        consent = consentStateOf(view.consent);', '        value = view.snapshot === null ? null : makeValue(view.snapshot);'), '        value = view.snapshot === null ? null : makeValue(view.snapshot);']]],
  ['T03 取り直せなかった古い値の確認に古さの一言を足さない（小-3）', HOOK, [['          staleDays = staleDaysOfValue(before, now());', '']]],
  ['T04 stored の鎖で canShowFxUi が投げると鎖が壊れる（小-4）', HOOK, [[J('      try {', '        // `canShowFxUi()` も try の中（投げても列を止めない・呼び手へ漏らさない：W-10c・小-4）', '        if (!actionsRef.current.canShowFxUi()) return;', "        await refreshRef.current('stored');", '      } catch {', '        // 投げない', '      }'), J('      if (!actionsRef.current.canShowFxUi()) return;', '      try {', "        await refreshRef.current('stored');", '      } catch {', '        // 投げない', '      }')]]],
  ['T05 R3「手動のまま使う」の同じ tick の2度押しを止めない（小-5）', RS, [[J('    if (keepManualBusy.current) return;', '    keepManualBusy.current = true;'), '    keepManualBusy.current = true;']]],
  ['T06 再取得の待ちの文が常に時刻なし（小-2）', TCORE, [['  return nextPressableAt === null ? fxText(FX_KEYS.refetchWaitGeneric) : fxText(FX_KEYS.refetchWait, { time: nextPressableAt });', '  return fxText(FX_KEYS.refetchWaitGeneric);']]],
  ['T07 再取得の待ちの文が時刻なしの時も時刻を差し込む（小-2）', TCORE, [['  return nextPressableAt === null ? fxText(FX_KEYS.refetchWaitGeneric) : fxText(FX_KEYS.refetchWait, { time: nextPressableAt });', '  return fxText(FX_KEYS.refetchWait, { time: nextPressableAt });']]],
  ['T08 反映できなかった時の題と本文が同じ文になる（小-7）', TCORE, [['      return { notice: fxText(FX_KEYS.resultApplyFailed), failure: true };', '      return { notice: fxText(FX_KEYS.editNotApplied), failure: true };']]],
  ['T09 同意が要る時に同意の画面へのリンクを付けない（行き止まり：必須 11）', TCORE, [['    consentLink: view.needsConsent ? fxText(FX_KEYS.consentOpen) : null,', '    consentLink: null,']], { eq: true }],
  ['T10 「同意が要る」の文に同意の画面へ進むボタンを付けない（必須 11）', RS, [['    if (notice.key === FX_KEYS.switchNeedsConsent) {', '    if (false) {']]],
  ['T11 同意の画面から戻っても旅行の画面が同意を読み直さない（必須 11）', RS, [['      void reloadStored();', '']]],
  ['T12 開いた最初のフォーカスでも読み直す（読みが重なる）', RS, [[J('      if (firstFocus.current) {', '        firstFocus.current = false;', '        return;', '      }', ''), '']]],
  ['T13 手動の入力に切り替えた後も「再取得」を出す（小-8）', RS, [['{!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.label !== null && (', '{fxs.refetchEntry.shown && fxs.refetchEntry.label !== null && (']], { eq: true }],
  ['T14 同意の画面へのリンクが別の画面へ進む', RS, [["    router.push('/fx-consent');", "    router.push('/fx-settings');"]]],
  ['T15 戻った時の読み直しが保存済みの値を写さない', HOOK, [['      if (aliveRef.current) setStored(storedFrom(view));\n    } catch {\n      // 読めなくても今の表示のまま', '    } catch {\n      // 読めなくても今の表示のまま']]],
  ['T16 戻った時の読み直しが入口の門を見ない（出せない組でも置き場を読む）', HOOK, [[J('    try {', '      if (!actionsRef.current.canShowFxUi()) return;', '      const view = await actionsRef.current.readView();', '      if (aliveRef.current) setStored(storedFrom(view));'), J('    try {', '      const view = await actionsRef.current.readView();', '      if (aliveRef.current) setStored(storedFrom(view));')]], { eq: true }],

  // ── 設定タブ・画面の登録・静的な守り ──
  ['G01 旅行タブが為替の行を常に出す（無料版・出所なしにも出す）', TAB, [['{fxEntryVisible && <SettingRow', '{true && <SettingRow']]],
  ['G02 旅行タブの為替の行が設定の画面でなく同意の画面へ進む', TAB, [["router.push('/fx-settings')", "router.push('/fx-consent')"]]],
  ['G03 旅行タブの入口の門が常に真', TAB, [['  const fxEntryVisible = useFxEntryVisible();', '  const fxEntryVisible = true;']]],
  ['G04 同意の画面が modal でなくなる', LAYOUT, [["<Stack.Screen name=\"fx-consent\" options={{ presentation: 'modal', headerShown: true,", '<Stack.Screen name="fx-consent" options={{ headerShown: true,']]],
  ['G05 静的な守り：同意の画面の hook を旅行の画面も取り込める', KIT, [["  'hooks/use-fx-consent-screen': ['app/fx-consent'],", "  'hooks/use-fx-consent-screen': ['app/fx-consent', 'app/trip-edit'],"]]],
  ['G06 静的な守り：設定の画面の hook をカメラの部品も取り込める（守りの一覧に入っていない）', KIT, [["  'hooks/use-fx-settings-screen': ['app/fx-settings'],\n", '']]],

  // ── 文の差し込み・辞書 ──
  ['X01 {time} を端末の書き方にせずそのまま差し込む', FXTEXT, [[J("        : name === 'time' && formatInstant !== undefined && typeof value === 'string'", '          ? formatInstant(value)', '          : value;'), '        : value;']]],
  ['X02 読めない日時でも文を作る（そのまま返さない）', INSTANT, [['  if (!Number.isFinite(ms) || !Number.isFinite(nowMs)) return iso;', '']]],
  ['D01 en の辞書の「同意する」のキーが欠ける', dict('en'), [["  'fx.consent.accept':", "  'fx.consent.acceptX':"]]],
  ['D02 ja の「再取得できます」の文から {time} を落とす', dict('ja'), [["  'fx.refetch.wait': '{time}以降に再取得できます',", "  'fx.refetch.wait': '少し時間をおいてから、もう一度お試しください',"]]],
  ['D03 de の「N 日前のレート」の文が複数形の one を持たない', dict('de'), [["  'fx.switch.toAutoStale': { one:", "  'fx.switch.toAutoStale': { oneX:"]]],
  ['D04 ko の「同意しない」を「同意する」と同じ訳にする', dict('ko'), [["  'fx.consent.decline': '동의하지 않음',", "  'fx.consent.decline': '동의하기',"]]],
  ['D05 th の「遅れて反映される」のキーが欠ける', dict('th'), [["  'fx.consent.mayApplyLater':", "  'fx.consent.mayApplyLaterX':"]]],
  ['D06 zh-Hans の「上次获取」の文から {time} を落とす', dict('zh-Hans'), [["  'fx.settings.lastFetch': '上次获取：{time}',", "  'fx.settings.lastFetch': '上次获取',"]]],
  ['D07 fr の「使い方の限り」の文を ja のままにする', dict('fr'), [["  'fx.notice.noAdvice': 'Ne l’utilisez pas pour des décisions fiscales, comptables ou d’investissement.',", "  'fx.notice.noAdvice': '税務・会計・投資の判断には使用しないでください。',"]]],
  ['D08 en の「N 日前のレート」の文から {count} を落とす', dict('en'), [["  'fx.switch.toAutoStale': { one: 'The rate couldn’t be fetched again, so this is the rate from {count} day ago.'", "  'fx.switch.toAutoStale': { one: 'The rate couldn’t be fetched again, so this is the rate from a day ago.'"]]],
  ['K21 同意の説明から「使い道」を落とす（W-10c の検品後に足した守り）', CORE, [['fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice));', 'fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeNoAdvice));']]],
  ['K22 設定の画面の「使い道」を落とす（W-10c の検品後に足した守り）', CORE, [['    notices: [fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeUsage), fxText(FX_KEYS.noticeNoAdvice)],', '    notices: [fxText(FX_KEYS.noticeReference), fxText(FX_KEYS.noticeNoAdvice)],']]],

  // ── W-10c 独立検品への対応で足した変異（96〜）：中-1・中-2・中-4〜中-6・小-1〜小-8 ──
  ['K23 設定の画面の核が「最後の取得」の行を出さない（中-4 K1）', CORE, [['    if (view.lastFetch.lastSuccessAt !== null) statusLines.push(fxText(FX_KEYS.settingsLastFetch, { time: view.lastFetch.lastSuccessAt }));', '']]],
  ['K24 設定の画面の核が「取得元」の行を出さない（中-4 K2）', CORE, [['    if (view.lastFetch.providerKey !== null) statusLines.push(fxText(FX_KEYS.settingsProvider, undefined, { provider: view.lastFetch.providerKey }));', '']]],
  ['K25 設定の画面の核が「状態」の行を出さない（中-4 K3）', CORE, [['    if (view.lastFetch.statusKey !== null) statusLines.push(fxText(view.lastFetch.statusKey));', '']]],
  ['K26 設定の画面の核がプランの注を出さない（中-4 K4）', CORE, [['    planNotice: view.planNoticeKey === null ? null : fxText(view.planNoticeKey),', '    planNotice: null,']]],
  ['K27 出典の行から ECB を落とす（中-4 K6）', SCREENCORE, [['    attributionKeys: [FX_KEYS.attributionFrankfurter, FX_KEYS.attributionEcb],', '    attributionKeys: [FX_KEYS.attributionFrankfurter],']]],
  ['V11 設定の画面が出典の最初の1行だけ出す（中-4 B7）', SS, [['          {view.attribution.map((line, i) => (', '          {view.attribution.slice(0, 1).map((line, i) => (']]],
  ['V12 設定の画面が最後の取得・取得元・状態の行を描かない（中-4 B3）', SS, [['            {view.statusLines.map((line, i) => (', '            {[].map((line, i) => (']]],
  ['V13 設定の画面が取り消しの説明を描かない（中-4 B5）', SS, [['            {view.revokeBody !== null && <ThemedText style={styles.line}>{fxLine(view.revokeBody)}</ThemedText>}', '']]],
  ['U09 同意の画面が出典を描かない（中-5 a）', CS, [['        {view.show && view.attribution.length > 0 && (', '        {false && (']]],
  ['K28 同意の画面の核が出典を返さない（中-5 a）', CORE, [['    attribution: [fxText(FX_KEYS.attributionFrankfurter), fxText(FX_KEYS.attributionEcb)],', '    attribution: [],']]],
  ['T17 自動の旅行の「再取得」の「同意が要る」に同意へのリンクを付けない（中-4 R2）', TCORE, [["consentLink: fxText(FX_KEYS.consentOpen), kind: 'ask_consent'", "consentLink: null, kind: 'ask_consent'"]], { eq: true }],
  ['T18 自動の旅行の「再取得」の同意へのリンクを描かない（中-4 R1）', RS, [['              {!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.consentLink !== null && (', '              {false && (']], { eq: true }],
  ['T19 R3 のバナーが「同意が要る」の理由を描かない（中-4 R3）', RS, [[J('              </Pressable>', '              {fxs.switchEntry.reason !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.switchEntry.reason)}</ThemedText>}'), '              </Pressable>']], { eq: true }],
  ['T20 R3 のバナーが同意へのリンクを描かない（中-4 R3）', RS, [[J('              {fxs.switchEntry.reason !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.switchEntry.reason)}</ThemedText>}', '              {fxs.switchEntry.consentLink !== null && ('), J('              {fxs.switchEntry.reason !== null && <ThemedText style={styles.fxLine}>{fxLine(fxs.switchEntry.reason)}</ThemedText>}', '              {false && (')]], { eq: true }],
  ['T21 手動の入力に切り替えた後も「再取得」の理由の一言を出す（中-4 R4）', RS, [['              {!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.hint !== null && <ThemedText', '              {fxs.refetchEntry.shown && fxs.refetchEntry.hint !== null && <ThemedText']], { eq: true }],
  ['T22 手動の入力に切り替えた後も「再取得」の同意へのリンクを出す（中-4 R4）', RS, [['              {!manualMode && fxs.refetchEntry.shown && fxs.refetchEntry.consentLink !== null && (', '              {fxs.refetchEntry.shown && fxs.refetchEntry.consentLink !== null && (']], { eq: true }],
  ['L01 本物の use-fx-line が {time} を端末の書き方にしない（formatInstant を渡さない。中-4 L1）', USEFXLINE, [[J('      fxTextToString(t, text, deviceDecimalSeparator(), (iso) =>', '        formatInstantText(iso, { now: new Date(), t, clock: REGION_FORMAT.clock, language, offsetAt: deviceOffsetMinutesAt }),', '      ),'), '      fxTextToString(t, text, deviceDecimalSeparator()),']]],
  ['L02 本物の use-fx-line が端末の時差を使わない（時差 0 に固定。中-4 L2）', USEFXLINE, [['language, offsetAt: deviceOffsetMinutesAt }),', 'language, offsetAt: () => 0 }),']]],
  ['A01 設定の hook：取り消しが押した時の入口の門を見ない（中-4 A1）', SH, [["    if (busyRef.current || !a.canShowFxSettings() || v === null || !v.available) return 'blocked';", "    if (busyRef.current || v === null || !v.available) return 'blocked';"]]],
  ['A02 設定の hook：定期更新が押した時の入口の門を見ない（中-4 A2）', SH, [["    if (busyRef.current || !a.canShowFxUi() || v === null || v.periodic.control !== 'switch') return 'blocked';", "    if (busyRef.current || v === null || v.periodic.control !== 'switch') return 'blocked';"]]],
  ['A03 設定の hook：定期更新の同じ tick の2度押しを止めない（中-4 A3）', SH, [["    if (busyRef.current || !a.canShowFxUi() || v === null || v.periodic.control !== 'switch') return 'blocked';", "    if (!a.canShowFxUi() || v === null || v.periodic.control !== 'switch') return 'blocked';"]]],
  ['A04 設定の hook：スイッチが無い時（値が読めない）も定期更新を書く（中-4 A5。hook を直に呼ぶ試験）', SH, [["    if (busyRef.current || !a.canShowFxUi() || v === null || v.periodic.control !== 'switch') return 'blocked';", "    if (busyRef.current || !a.canShowFxUi() || v === null) return 'blocked';"]]],
  ['B01 設定の画面：取り消しのボタンが書き込み中も押せる（中-4 B1）', SS, [[J('                onPress={() => { void handleAutoFetch(false); }}', '                disabled={fxs.busy}'), '                onPress={() => { void handleAutoFetch(false); }}']]],
  ['B02 設定の画面：自動取得のスイッチが書き込み中も動く（中-4 B2）', SS, [['                disabled={!view.autoFetch.enabled || fxs.busy}', '                disabled={!view.autoFetch.enabled}']]],
  ['C14 同意の hook：閉じた後に書けても done を返す（中-1）', CH, [['      return { done: w.done && aliveRef.current };', '      return { done: w.done };']]],
  ['U10 同意の画面：「同意しない」が書き込み中も押せる（中-1）', CS, [['            <Pressable onPress={() => router.back()} disabled={fxc.busy} accessibilityRole="button" style={[styles.secondary, fxc.busy && styles.disabled]}>', '            <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.secondary}>']]],
  ['U11 同意の画面：定期更新の選びが書き込み中も動く（中-4 C2）', CS, [[J('                onPress={() => fxc.setPeriodic(true)}', '                disabled={fxc.busy}'), '                onPress={() => fxc.setPeriodic(true)}']]],
  ['S11 設定の画面の文を、読み直した状態と食い違っても出し続ける（中-2・小-3）', SH, [['  const noticeStale =\n    notice.base !== null &&\n    isSettingsNoticeStale(', '  const noticeStale =\n    false &&\n    notice.base !== null &&\n    isSettingsNoticeStale(']]],
  ['K29 食い違いの規則：取り消しの失敗の文を、同意し直しても消さない（中-2）', CORE, [["  if (base.kind === 'revoke') return base.failure && now.consent === 'present';", "  if (base.kind === 'revoke') return false;"]]],
  ['K30 食い違いの規則：定期更新の失敗の文を、値が変わっても消さない（小-3）', CORE, [['  return now.periodicUpdate !== base.periodicBefore;', '  return false;']]],
  ['K31 食い違いの規則：同意が無くなっても定期更新の文を消さない', CORE, [["  if (now.consent !== 'present') return true;", '']]],
  ['K32 食い違いの規則：「定期更新は Pro+ だけ」の文を、Pro+ に戻っても消さない', CORE, [["  if (base.proPlusOnly) return now.periodicControl === 'switch';", '']]],
  ['S12 設定の hook：古い読みの結果を捨てない（小-2）', SH, [['      if (!aliveRef.current || gen !== genRef.current) return;', '      if (!aliveRef.current) return;']]],
  ['C15 同意の hook：古い読みの結果を捨てない（小-2）', CH, [['      if (aliveRef.current && gen === genRef.current) setStored(', '      if (aliveRef.current) setStored(']]],
  ['S13 設定の hook：同意が無い時の off も取り消しを書く（小-4）', SH, [[J("    if (!v.revoke.shown) return 'blocked';", ''), '']]],
  ['K33 設定の画面の核が、過ぎた時刻も「次の自動更新」に出す（小-6）', CORE, [['      if (at !== null && at > nowMs) statusLines.push(', '      if (at !== null) statusLines.push(']]],
  ['K34 次の自動の試みの目安が、最後の成功から12時間を足さない（小-6）', SCHED, [['  if (okMs !== null && okMs <= nowMs) at = okMs + FX_SCHEDULE.periodicMinAgeMs;', '  if (okMs !== null && okMs <= nowMs) at = okMs;']]],
  ['K35 次の自動の試みの目安が、時計が戻った跡の間隔も使う（小-6）', SCHED, [['  if (nextMs !== null && nextMs - nowMs <= longestBackoffMs) at = ', '  if (nextMs !== null) at = ']]],
  ['K36 定期更新の not_allowed に「自動取得は Pro 以上」を出す（小-8）', CORE, [["  const noticeKey = kind === 'periodic' && !outcome.ok && outcome.reason === 'not_allowed' ? (proPlusOpen ? FX_KEYS.settingsPeriodicProPlusOnly : null) : v.noticeKey;", '  const noticeKey = v.noticeKey;']]],
  ['K37 同意済みで定期更新が未設定の Pro+ にも「同意済みです」を出す（中-6 H-2）', CORE, [["  const periodicSetup = input.consent === 'present' && isTierAtLeast(input.plan, 'pro_plus') && input.periodicUpdate === null;", '  const periodicSetup = false;']]],
  ['K38 定期更新が未設定の時の「定期更新を設定する」を出さない（中-6 H-2）', CORE, [['      setup: { shown: unset, label: unset ? fxText(FX_KEYS.settingsPeriodicSetup) : null },', '      setup: { shown: false, label: null },']]],
  ['V14 「定期更新を設定する」が同意の画面へ進まない（中-6 H-2）', SS, [["    if (fxs.openPeriodicSetup() === 'consent') router.push('/fx-consent');", '']]],
  ['S14 設定の hook：「定期更新を設定する」の門が、出しているかを見ない（中-6 H-2）', SH, [["    if (busyRef.current || !actionsRef.current.canShowFxUi() || v === null || !v.available || !v.periodic.setup.shown) return 'blocked';", "    if (busyRef.current || !actionsRef.current.canShowFxUi() || v === null || !v.available) return 'blocked';"]]],
  ['K39 設定の画面の核が、定期更新が off・未設定でも「次の自動更新」を出す（小-6）', CORE, [['    if (known && input.periodicUpdate === true && input.state !== null && activeTripAuto) {', '    if (input.state !== null && activeTripAuto) {']]],
  ['K40 同意の画面の核が、同意済みで未設定の Pro+ にも「同意済み」の説明を渡す（中-6 H-2）', CORE, [["describeConsentPrompt(input.plan, periodicSetup ? 'none' : input.consent, input.device);", 'describeConsentPrompt(input.plan, input.consent, input.device);']]],
  ['G07 旅行タブが useFxActions() の形で入口を見る（useTrips() が増える。小-1）', TAB, [["import { useFxEntryVisible } from '@/hooks/use-fx-actions';", "import { useFxActions } from '@/hooks/use-fx-actions';"], ['  const fxEntryVisible = useFxEntryVisible();', '  const fxEntryVisible = useFxActions().canShowFxUi();']]],
  ['G08 useFxEntryVisible が出所を見ない（出所が無い Build にも行を出す。小-1）', ACT, [[J('    tier,', '    sourceReady: () => deps.source.configured === undefined || deps.source.configured(),', '  });'), J('    tier,', '    sourceReady: () => true,', '  });')]]],
  ['D09 ja の ECB の出典の文を、GX-14 §3 案1 の前の短い形に戻す（中-5 b）', dict('ja'), [["  'fx.attribution.ecb': '為替レート：欧州中央銀行（ECB）の参照レートをもとに、本アプリが計算した参考レートです。ECB の参照レートは ECB のウェブサイトで無料で入手できます。',", "  'fx.attribution.ecb': '為替データ：欧州中央銀行（ECB）の参照レート',"]]],
  ['D10 ja の同意の本文から IP アドレスが届く事を落とす（中-5 c）', dict('ja'), [['ただし、通信の性質上、あなたの IP アドレスは接続先に届きます。', '']]],
  ['D11 en の「次の自動更新」を「after {time}」の形に戻す（小-5）', dict('en'), [["  'fx.settings.nextAuto': 'Next automatic update: {time} or later',", "  'fx.settings.nextAuto': 'Next automatic update: after {time}',"]]],
  ['D12 de の再取得の待ちの文を「ab {time}」の形に戻す（小-5）', dict('de'), [["  'fx.refetch.wait': 'Nächster Abruf möglich: {time} oder später',", "  'fx.refetch.wait': 'Erneuter Abruf möglich ab {time}',"]]],
  ['D13 fr の「設定されていません」のキーが欠ける（中-6）', dict('fr'), [["  'fx.settings.periodicUnset':", "  'fx.settings.periodicUnsetX':"]]],
  ['D14 th の「定期更新を設定する」のキーが欠ける（中-6）', dict('th'), [["  'fx.settings.periodicSetup':", "  'fx.settings.periodicSetupX':"]]],
  // ── W-10c 検品（b40ec7f）の確認の対応で足した変異（小-A〜小-E）──
  ['K41 定期更新の設定の画面（同意済み）で、未選択の時の選びを on にする（小-D。Human の決定 2026-12-05：未選択から始める。設定の画面の枝だけ。再同意の枝は H09）', CORE, [['\n        on: periodicOn,', '\n        on: input.chosenPeriodic ?? true,']]],
  ['K42 定期更新の設定の画面（同意済み）で、利用者が選んだ値を無視する（小-D）', CORE, [['\n        on: periodicOn,', '\n        on: false,']]],
  ['K43 定期更新の設定の画面（同意済み）が、「同意しない」を出す（小-D）', CORE, [['      decline: { label: fxText(COMMON_CANCEL_KEY) },', '      decline: { label: fxText(FX_KEYS.consentDecline) },']]],
  ['K44 定期更新の設定の画面（同意済み）が、「同意する」を出す（小-D）', CORE, [['      accept: { label: fxText(FX_KEYS.settingsPeriodicSetup), enabled: acceptEnabled },', '      accept: { label: fxText(FX_KEYS.consentAccept), enabled: acceptEnabled },']]],
  ['K45 定期更新の設定の画面（同意済み）が、同意の題・説明をそのまま出す（小-D）', CORE, [['      lines: [fxText(FX_KEYS.consentPeriodicTitle), fxText(FX_KEYS.consentPeriodicBody)],', '      lines: [fxText(FX_KEYS.consentTitle), fxText(FX_KEYS.consentBody)],']]],
  ['K46 定期更新の設定の画面（同意済み）に、出典を出す（小-D。同意の説明ではないので出さない）', CORE, [['\n      attribution: [],\n      accept: { label: fxText(FX_KEYS.settingsPeriodicSetup)', '\n      attribution: [fxText(FX_KEYS.attributionFrankfurter), fxText(FX_KEYS.attributionEcb)],\n      accept: { label: fxText(FX_KEYS.settingsPeriodicSetup)']]],
  ['D15 en の定期更新の設定の説明のキーが欠ける（小-D）', dict('en'), [["  'fx.consent.periodicBody':", "  'fx.consent.periodicBodyX':"]]],
  ['D16 ko の定期更新の設定の題のキーが欠ける（小-D）', dict('ko'), [["  'fx.consent.periodicTitle':", "  'fx.consent.periodicTitleX':"]]],
  ['D17 en の ECB の出典の文を、前の短い形に戻す（小-C）', dict('en'), [["  'fx.attribution.ecb': 'Exchange rates: reference rates calculated by this app based on the reference rates of the European Central Bank (ECB). The ECB reference rates are available free of charge on the ECB website.',", "  'fx.attribution.ecb': 'Exchange rate data: European Central Bank (ECB) reference rates',"]]],
  ['D18 de の ECB の出典の文を、前の短い形に戻す（小-C）', dict('de'), [["  'fx.attribution.ecb': 'Wechselkurse: Referenzkurse, die diese App auf Grundlage der Referenzkurse der Europäischen Zentralbank (EZB) berechnet hat. Die Referenzkurse der EZB sind auf der Website der EZB kostenlos erhältlich.',", "  'fx.attribution.ecb': 'Wechselkursdaten: Referenzkurse der Europäischen Zentralbank (EZB)',"]]],
  ['D19 ko の ECB の出典の文を、前の短い形に戻す（小-C）', dict('ko'), [["  'fx.attribution.ecb': '환율: 유럽중앙은행(ECB)의 참조 환율을 바탕으로 이 앱이 계산한 참고 환율입니다. ECB의 참조 환율은 ECB 웹사이트에서 무료로 확인할 수 있습니다.',", "  'fx.attribution.ecb': '환율 데이터: 유럽중앙은행(ECB) 참조 환율',"]]],
  ['S15 設定の hook：「定期更新を設定する」の門が、書き込み中かを見ない（小-C）', SH, [["    if (busyRef.current || !actionsRef.current.canShowFxUi() || v === null || !v.available || !v.periodic.setup.shown) return 'blocked';", "    if (!actionsRef.current.canShowFxUi() || v === null || !v.available || !v.periodic.setup.shown) return 'blocked';"]]],
  ['K47 次の自動更新を、使用中の旅行が自動かを見ずに出す（小-B）', CORE, [['    if (known && input.periodicUpdate === true && input.state !== null && activeTripAuto) {', '    if (known && input.periodicUpdate === true && input.state !== null) {']]],
  ['K48 使用中の旅行が自動かを、常に真とする（小-B）', CORE, [["  const activeTripAuto = input.activeTrip !== null && resolveTripRate(input.activeTrip, input.now, false).mode === 'auto';", '  const activeTripAuto = true;']]],
  ['S16 設定の hook：使用中の旅行を渡さない（小-B。次の自動更新が出なくなる）', SH, [['    activeTrip,\n    revokeRetry,\n    proPlusOpen: PRO_PLUS_OPEN,\n  });', '    activeTrip: null,\n    revokeRetry,\n    proPlusOpen: PRO_PLUS_OPEN,\n  });']]],
  ['K49 置き場が読めない時も、文を読み直した状態と食い違うとして消す（小-A）', CORE, [['  if (now.consentUnreadable) return false;\n', '']]],
  ['S17 設定の hook：置き場が読めなかった事を控えない（小-A）', SH, [["        consentUnreadable: view.consent === 'unreadable',", '        consentUnreadable: false,']]],
  ['K50 取り消しの失敗の文を出している間も、取り消しの操作を出し直さない（小-E）', CORE, [['    revoke: { shown: consentOn || input.revokeRetry, label: fxText(FX_KEYS.settingsRevoke) },', '    revoke: { shown: consentOn, label: fxText(FX_KEYS.settingsRevoke) },']]],
  ['S18 設定の hook：取り消しの失敗の文を出している間も、取り消しを書かせない（小-E）', SH, [["    if (!v.revoke.shown) return 'blocked';", "    if (!v.autoFetch.on) return 'blocked';"]]],
  ['S19 設定の hook：取り消しの失敗の文を出している印を立てない（小-E）', SH, [['  const revokeRetry =\n    notice.base !== null &&', '  const revokeRetry =\n    false &&\n    notice.base !== null &&']]],
  ['S20 設定の hook：取り消しの出し直しの印を核へ渡さない（小-E）', SH, [['    activeTrip,\n    revokeRetry,\n    proPlusOpen: PRO_PLUS_OPEN,\n  });', '    activeTrip,\n    revokeRetry: false,\n    proPlusOpen: PRO_PLUS_OPEN,\n  });']]],
  // ── Human の決定（2026-12-05）：2段の門・再同意で定期更新を明示的に選ぶ・無料版でも同意を取り消せる ──
  ['H01 無料版の行の門が同意を見ない（同意が無い・版が古い・読めない無料版にも行を出す）', ACTCORE, [["  return gate === 'open' || (gate === 'needs_consent_read' && consent === 'present');", "  return gate === 'open' || gate === 'needs_consent_read';"]]],
  ['H02 出所が設定されていない Build・Web の本番でも、無料版が同意を読みに行く（門の評価の順 available → sourceReady → Pro 以上 を崩す）', ACTCORE, [["    if (!canShowFxSettings(deps)) return 'closed';\n    return isTierAtLeast(deps.tier, 'pro')", "    return isTierAtLeast(deps.tier, 'pro')"]]],
  ['H03 為替の設定の画面の門が、プランを見る（無料版が撤回に届かない・旧い `canShowFxUi()` へ戻す）', SH, [['  const enabled = actions.canShowFxSettings();', '  const enabled = actions.canShowFxUi();'], ['      if (!actionsRef.current.canShowFxSettings()) return;', '      if (!actionsRef.current.canShowFxUi()) return;']]],
  ['H04 為替の設定の画面の門に「同意がある」を入れる（撤回の直後に画面が空になる・撤回の失敗の再試行に届かない）', SH, [['  const enabled = actions.canShowFxSettings();\n', ''], ['  const [stored, setStored] = useState<SettingsStored>(INITIAL);\n', "  const [stored, setStored] = useState<SettingsStored>(INITIAL);\n  const enabled = actions.canShowFxSettings() && (!stored.loaded || stored.consent === 'present');\n"]]],
  ['H05 初めての同意（保存してある値が無い）を、明示の選びにしない（選びの無いまま押せる。2026-12-06：Pro+ の同意は常に明示の選び）', CORE, [['prompt.periodicChoice.shown ? explicitPeriodicView(input.chosenPeriodic) : null', "prompt.periodicChoice.shown && (periodicSetup || input.consent === 'old_version' || input.periodicUpdate !== null) ? explicitPeriodicView(input.chosenPeriodic) : null"]]],
  ['H06 取り消しの後の再同意（保存してある値が残っている）を、明示の選びにしない', CORE, [['prompt.periodicChoice.shown ? explicitPeriodicView(input.chosenPeriodic) : null', "prompt.periodicChoice.shown && (periodicSetup || input.consent === 'old_version' || input.periodicUpdate === null) ? explicitPeriodicView(input.chosenPeriodic) : null"]]],
  ['H07 明示の選びで、選ぶ前でも「同意する」を押せる', CORE, [['const acceptEnabled = !input.busy && (explicitPeriodic === null || explicitPeriodic.chosen);', 'const acceptEnabled = !input.busy;']]],
  ['H08 「定期更新を設定する」（同意済みで未設定の Pro+）を明示の選びにしない', CORE, [['prompt.periodicChoice.shown ? explicitPeriodicView(input.chosenPeriodic) : null', 'prompt.periodicChoice.shown && !periodicSetup ? explicitPeriodicView(input.chosenPeriodic) : null']]],
  ['H09 初めての同意・再同意の画面（設定の画面の枝でない方）で、未選択を on と見せる', CORE, [['\n      on: periodicOn,', '\n      on: input.chosenPeriodic ?? true,']]],
  ['H10 無料版で取り消しの保存に失敗した間、取り消しを載せる枠を出さない（再試行に届かない）', CORE, [['      shown: view.autoFetch.shown || input.revokeRetry,', '      shown: view.autoFetch.shown,']]],
  ['H11 設定タブの hook が、Pro 以上でも同意を読む（読まずに出す、を崩す）', ACT, [['    if (!needsConsentRead) return;\n', '']]],
  ['H12 設定タブの hook が、読んだ同意の状態を使わない（無料版の行が出ない）', ACT, [['        if (alive) setConsent(status);', '        if (alive) setConsent(null);']]],
  ['H13 設定タブの hook が、読めなかった時に「同意あり」とみなす', ACT, [["        if (alive) setConsent('unreadable');", "        if (alive) setConsent('present');"]]],
  ['H14 設定タブの hook が、門・置き場が変わっても読み直さない（Pro から無料版へ下がった時に読み直さない）', ACT, [['  }, [needsConsentRead, deps]);', '  }, []);']]],
  ['H15 無料版の設定の hook が、「自動で取得する」を on にする操作でも同意の画面へ進ませる（Free は新たに同意しない）', SH, [["    if (next) return a.canShowFxUi() && v.autoFetch.shown && v.autoFetch.enabled ? 'consent' : 'blocked';", "    if (next) return v.autoFetch.shown ? 'consent' : 'blocked';"]]],
  ['H16 無料版の設定の hook の「自動で取得する」を on にする操作が、入口の門（`canShowFxUi()`＝Pro 以上）を見ない', SH, [["    if (next) return a.canShowFxUi() && v.autoFetch.shown && v.autoFetch.enabled ? 'consent' : 'blocked';", "    if (next) return v.autoFetch.shown && v.autoFetch.enabled ? 'consent' : 'blocked';"]]],
  ['H17 取り消しが定期更新の欄を消さない（取り消しても値が残り、Pro で同意し直して Pro+ に上がった時に、選ばないまま定期取得が再開する。2026-12-06・検品の中-1）', SCORE, [["...(consent === null || periodicUpdate === null ? withoutPeriodic(current) : current),", '...(periodicUpdate === null ? withoutPeriodic(current) : current),']]],
  ['H18 選びの無い同意（Pro の同意）が定期更新の欄を消さない（取り消しを挟まない Pro+ → Pro の再同意 → Pro+ で、前の値が残り、選ばないまま再開する。2026-12-06・検品の中-1）', SCORE, [["...(consent === null || periodicUpdate === null ? withoutPeriodic(current) : current),", '...(consent === null ? withoutPeriodic(current) : current),']]],
  ['H19 同意を保存する時、選びの無い同意（Pro・選びを渡さない呼び方）が「定期更新の欄を消す」（null）でなく「そのまま」（undefined）を渡す（2026-12-06・検品の中-1）', ACTCORE, [['? options.periodicUpdate === true : null;', '? options.periodicUpdate === true : undefined;']]],
  ['H20 同意の hook の accept が、「同意する」が押せる状態か（選びを選んだか）を見ない（直に呼ぶと、未選択のまま同意を書く。2026-12-06：Pro+ の同意は常に明示の選び）', CH, [['|| !v.show || !v.accept.enabled) return { done: false };', '|| !v.show) return { done: false };']]],
  ['H21 同意の画面の「使わない」のボタンが、「使う」を選ぶ（2026-12-06：Pro+ の同意は常に明示の選び）', CS, [['onPress={() => fxc.setPeriodic(false)}', 'onPress={() => fxc.setPeriodic(true)}']]],
  ['H22 設定タブの hook が、無料版へ戻った時に前の読み（present）を捨てない（Pro 以上の間に残った present で、読み直す前に行が出る）', ACT, [['      // 門が閉じた・Pro 以上になった後に無料版へ戻った時、前の読みを残さない（読み直すまで出さない）\n      setConsent(null);\n', '']]],
  ['H23 設定の画面の門（canShowFxSettings）が、この環境で取得を使えるか（available）を見ない（Web の本番でも画面・行を出す）', ACTCORE, [['return deps.available() && (deps.sourceReady === undefined || deps.sourceReady() === true);', 'return deps.sourceReady === undefined || deps.sourceReady() === true;']]],
  ['H24 設定の画面の門（canShowFxSettings）が、出所が設定されているか（sourceReady）を見ない（出所が設定されていない本番の Build でも画面・行を出す）', ACTCORE, [['return deps.available() && (deps.sourceReady === undefined || deps.sourceReady() === true);', 'return deps.available();']]],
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

function runTests(extra = []) {
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.FX_MUT_CONCURRENCY ?? '2'}`, ...TESTS, ...extra], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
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
const base = runTests(EQUIVALENCE);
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
process.on('SIGTERM', () => process.exit(143));

const rows = [];
for (const [n, [label, file, edits, opts]] of targets) {
  const path = join(ROOT, file);
  const buf = readFileSync(path);
  originals.set(file, buf);
  let row;
  try {
    const crlf = buf.includes(Buffer.from('\r\n'));
    const text = buf.toString('utf8').replace(/\r\n/g, '\n');
    const mutated = applyEdits(text, edits, label);
    writeFileSync(path, Buffer.from(crlf ? mutated.replace(/\n/g, '\r\n') : mutated, 'utf8'));
    const r = runTests(opts?.eq ? EQUIVALENCE : []);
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

// 「時間切れ」「試験が走らなかった」は、試験が変異を見張った証拠にならない：「止まった」に入れず別に数える
const timedOut = rows.filter((r) => r.unknown === 'timeout');
const notRun = rows.filter((r) => r.unknown === 'not_run');
const escaped = rows.filter((r) => !r.stopped && !r.unknown);
console.log(`\n変異 ${rows.length} 件：止まった ${rows.filter((r) => r.stopped).length}・時間切れ ${timedOut.length}・試験が走らなかった ${notRun.length}・すり抜け ${escaped.length}`);
if (timedOut.length + notRun.length > 0) console.log('時間切れ・試験が走らなかった変異は「止まった」に数えていない（個別に確認する）');
process.exit(escaped.length > 0 ? 1 : timedOut.length + notRun.length > 0 ? 3 : 0);
