/**
 * PC の配信が要らない DEV旅レート（standalone-isolated）の変異テスト：検証用の入口が公開用へ漏れない・同じアプリの更新になる・出来た物の確かめ。
 * 実行：`node scripts/standalone-mutation-check.mjs`（番号の指定・`--check` も可。終了コード 0＝全部の変異が落ちた）。共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = 'app.config.js';
const EAS = 'eas.json';
const FLAGS = 'src/config/feature-flags.ts';
const FX = 'src/config/fx.ts';
const PLAN = 'src/lib/dev-plan-override.ts';
const SECTION = 'src/components/domain/DevPlanSection.tsx';
const SCOPE = 'scripts/build-prep/build-scope.json';
const RELEASE = 'scripts/release/release-lib.mjs';
const CHECK = 'tools/native-check/standalone-app.mjs';
const LAUNCH = 'tools/native-check/standalone-launch.sh';
const FLOW = '.github/workflows/apple-companion-compile.yml';

const TESTS = [
  'src/config/standalone-dev.test.mjs', 'src/config/app-variant.test.mjs', 'src/config/apple-targets-config.test.mjs', 'src/config/build-prep.test.mjs',
  'src/config/release-check.test.mjs', 'src/lib/dev-plan-override.test.mjs', 'src/i18n/region-format.test.mjs', 'src/config/standalone-app.test.mjs', 'src/config/standalone-launch.test.mjs', 'src/config/apple-compile-workflow.test.mjs',
];

const MUTANTS = [
  // 印が公開用へ漏れない
  { id: 'S-01 開発専用アプリの印が無くても通す', file: APP, find: "if (env.TABIRATE_APP_VARIANT !== 'dev-isolated' || (profile !== '' && profile !== STANDALONE_PROFILE)) {", replace: "if (profile !== '' && profile !== STANDALONE_PROFILE) {" },
  { id: 'S-02 ほかの profile でも通す', file: APP, find: "if (env.TABIRATE_APP_VARIANT !== 'dev-isolated' || (profile !== '' && profile !== STANDALONE_PROFILE)) {", replace: "if (env.TABIRATE_APP_VARIANT !== 'dev-isolated') {" },
  { id: 'S-03 印が無い standalone-isolated を通す', file: APP, find: 'if (profile === STANDALONE_PROFILE) throw', replace: 'if (false) throw' },
  { id: 'S-04 知らない値を通す', file: APP, find: "if (!['', '0', '1'].includes(value)) throw new Error('EXPO_PUBLIC_TABIRATE_STANDALONE", replace: "if (false) throw new Error('EXPO_PUBLIC_TABIRATE_STANDALONE" },
  { id: 'S-05 守りを呼ばない', file: APP, find: '  assertStandaloneOnlyInDevApp(process.env);\n', replace: '' },
  { id: 'S-06 フラグが、印が無い時も開く', file: FLAGS, find: "process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1'", replace: "process.env.EXPO_PUBLIC_TABIRATE_STANDALONE !== '0'" },
  { id: 'S-07 フラグが、空でなければ開く', file: FLAGS, find: "process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1'", replace: 'Boolean(process.env.EXPO_PUBLIC_TABIRATE_STANDALONE)' },
  { id: 'S-08 為替の見本が、公開用で出る', file: FX, find: "process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1'", replace: "process.env.EXPO_PUBLIC_TABIRATE_STANDALONE !== '1'" },
  { id: 'S-09 production に印が入る', file: EAS, find: '"distribution": "store",\n      "autoIncrement": true,\n      "env": {', replace: '"distribution": "store",\n      "autoIncrement": true,\n      "env": {\n        "EXPO_PUBLIC_TABIRATE_STANDALONE": "1",' },
  { id: 'S-10 expo.dev に印が在っても、組み立ての前の検査が見ない', file: SCOPE, find: '"neverOnExpoDev": ["EXPO_PUBLIC_TABIRATE_STANDALONE", ', replace: '"neverOnExpoDev": [' },
  { id: 'S-11 公開用の検査が、印の式を見ない', file: RELEASE, find: "  ['STANDALONE_DEV', FLAGS, \"process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1'\"],\n", replace: '' },
  // 開く物
  { id: 'S-12 この組み立てで Pro+ の入口が閉じる', file: FLAGS, find: 'DEV_PRO_PLUS_PREVIEW = __DEV__ || STANDALONE_DEV', replace: 'DEV_PRO_PLUS_PREVIEW = __DEV__' },
  { id: 'S-13 この組み立てで言語が日本語だけ', file: FLAGS, find: 'DEV_MULTILINGUAL_PREVIEW = __DEV__ || STANDALONE_DEV', replace: 'DEV_MULTILINGUAL_PREVIEW = __DEV__' },
  { id: 'S-14 プランの切り替えが閉じる', file: PLAN, find: 'const IS_DEV_BUILD: boolean = __DEV__ || STANDALONE_DEV;', replace: 'const IS_DEV_BUILD: boolean = __DEV__;' },
  { id: 'S-15 切り替えが、Bundle ID を読まずに開発の版と答える', file: PLAN, find: '  if (!IS_DEV_BUILD) return null;', replace: '' },
  { id: 'S-16 設定の欄が、公開用でも理由の行を出す', file: SECTION, find: 'if (!__DEV__ && !STANDALONE_DEV) return null;', replace: '' },
  // 同じアプリの更新・歯車
  { id: 'S-17 Bundle ID の印が無い（正式のアプリに上書き）', file: EAS, find: '"TABIRATE_APPLE_COMPANION": "1",\n        "EXPO_PUBLIC_TABIRATE_STANDALONE": "1",', replace: '"EXPO_PUBLIC_TABIRATE_STANDALONE": "1",' },
  { id: 'S-18 開発用クライアントにする（PC の配信が要る）', file: EAS, find: '"environment": "development",\n      "env": {', replace: '"environment": "development",\n      "developmentClient": true,\n      "env": {' },
  { id: 'S-19 歯車のボタンを出す', file: APP, find: 'EXDevMenuShowFloatingActionButton: false', replace: 'EXDevMenuShowFloatingActionButton: true' },
  { id: 'S-20 歯車の設定が、公開用の設定にも入る', file: APP, find: 'if (isDevelopmentBuild(process.env)) out = withDevMenuButtonHidden(out);', replace: 'out = withDevMenuButtonHidden(out);' },
  // 出来た物の確かめ
  { id: 'S-21 画面の中身が無くても合格', file: CHECK, find: 'if (!existsSync(js) || statSync(js).size < 1_000_000)', replace: 'if (false)' },
  { id: 'S-22 版 8 の鍵（appVariant）が無くても合格', file: CHECK, find: 'if (config?.extra?.appVariant !== VARIANT)', replace: 'if (false)' },
  { id: 'S-23 版 8 の鍵（Bundle ID）が違っても合格', file: CHECK, find: 'if (config?.ios?.bundleIdentifier !== BUNDLE_ID)', replace: 'if (false)' },
  { id: 'S-24 開発の部品が入っていても合格', file: CHECK, find: 'EXDevMenu|EXDevLauncher|expo-dev-', replace: 'NoSuchPart' },
  { id: 'S-25 中の束の Bundle ID が違っても合格', file: CHECK, find: 'if (Object.keys(ids).sort().join() !== wanted.sort().join())', replace: 'if (false)' },
  { id: 'S-26 Build 番号がそろっていなくても合格', file: CHECK, find: 'if (new Set(Object.values(ids)).size > 1)', replace: 'if (false)' },
  { id: 'S-27 本体の App Group を見ない', file: CHECK, find: "if (path === 'Info.plist' && plist.TabirateAppGroup !== `group.${BUNDLE_ID}`)", replace: 'if (false)' },
  { id: 'S-28 組み立て番号が上がらない', file: EAS, find: '"distribution": "internal",\n      "autoIncrement": true,', replace: '"distribution": "internal",' },
  // シミュレーターで開く台本
  { id: 'S-29 DB の版を見ない', file: LAUNCH, find: 'same "DB が版 8" "$(sqlite3 "${DB}" \'PRAGMA user_version\')" 8\n', replace: '' },
  { id: 'S-30 上から入れ直さない', file: LAUNCH, find: 'xcrun simctl install "${DEV}" "${APP}"\nopen_and_wait 上から入れ直した後', replace: 'open_and_wait 上から入れ直した後' },
  { id: 'S-31 違っても止まらない', file: LAUNCH, find: '[ "${2}" = "${3}" ] || { echo "失敗：${1}（${2}）"; exit 1; }', replace: '[ "${2}" = "${3}" ] || { echo "失敗：${1}（${2}）"; return 0; }' },
  { id: 'S-32 開いた後に終了しても失敗にしない', file: LAUNCH, find: "| tail -n 60\n      exit 1", replace: '| tail -n 60\n      return 0' },
  { id: 'S-33 旅行の欄の名前が古い', file: LAUNCH, find: 'INSERT INTO trips (name, budget_jpy, base_currency,', replace: 'INSERT INTO trips (name, budget_jpy, currency,' },
  { id: 'S-34 シミュレーターでも開かない', file: FLOW, find: 'else bash tools/native-check/standalone-launch.sh "$APP"; fi', replace: 'else echo "開かない"; fi' },
  { id: 'S-35 出来た物の中身を見ない', file: FLOW, find: '          node tools/native-check/standalone-app.mjs "$APP"\n', replace: '' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
