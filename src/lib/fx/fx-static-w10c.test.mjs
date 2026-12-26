/**
 * W-10c（静的）：同意・設定の画面の守りを、実際のソースの文字の検査で固定する。実機・描画に頼らない。
 *
 *  1 同意を書く道は1つ：`saveConsent` を呼ぶのは `hooks/use-fx-consent-screen.ts` だけ。取り消し・定期更新を書くのは `hooks/use-fx-settings-screen.ts` だけ。画面（app/**）は呼ばない
 *  2 スナップショットの値で換算しない：新しい画面・hook・核は `.rates`・`pairFromSnapshot` を使わない
 *  3 `periodic_write_failed` の枝を src に持たない（コメントと「知らない理由」の試験だけ）
 *  4 新しい画面・hook・核の import は決めた一覧の中だけ（hook は画面の2つだけが取り込む。画面は為替の核・DB・置き場を取り込まない）。核は `fx-storage-core` を型だけで取り込む
 *  5 旅行タブ（`(tabs)/trip.tsx`。UX-02 U7a で設定から移った）は為替から `useFxEntryVisible` だけを取る（`useFxActions` を取らない＝`useTrips()` を持ち込まない。W-10c 検品・小-1）。読み書きしない
 *  6 `_layout.tsx` に2つの画面を足し、同意の画面は modal
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC_DIR = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel) => readFileSync(join(SRC_DIR, rel), 'utf8').replace(/\r\n/g, '\n');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const ALL = walk(SRC_DIR)
  .map((p) => p.slice(SRC_DIR.length).replace(/\\/g, '/'))
  .filter((rel) => /\.(ts|tsx)$/.test(rel) && !/\.test\./.test(rel) && !/\.d\.ts$/.test(rel));

const importsOf = (code) => [...code.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'([^']+)';/gms)].map((m) => ({ type: m[1] !== undefined, spec: m[2] }));

const NEW_SCREENS = ['app/fx-consent.tsx', 'app/fx-settings.tsx'];
const NEW_HOOKS = ['hooks/use-fx-consent-screen.ts', 'hooks/use-fx-settings-screen.ts'];
const NEW_CORES = ['lib/fx/fx-settings-screen-core.ts', 'utils/instant-text-core.ts', 'i18n/use-fx-line.ts'];
const NEW_ALL = [...NEW_SCREENS, ...NEW_HOOKS, ...NEW_CORES];

test('1 同意を書く道は1つ：saveConsent の呼び出しは use-fx-consent-screen だけ。revokeConsent・setPeriodicUpdate は use-fx-settings-screen だけ。画面（app/**）は呼ばず、名前も出さない', () => {
  const callers = (name) => ALL.filter((rel) => new RegExp(`\\b${name}\\s*\\(`).test(strip(read(rel)))).filter((rel) => rel !== 'lib/fx/fx-actions-core.ts');
  deepEqual(callers('saveConsent'), ['hooks/use-fx-consent-screen.ts']);
  deepEqual(callers('revokeConsent'), ['hooks/use-fx-settings-screen.ts']);
  deepEqual(callers('setPeriodicUpdate'), ['hooks/use-fx-settings-screen.ts']);
  for (const rel of ALL.filter((r) => r.startsWith('app/') || r.startsWith('components/'))) {
    const code = strip(read(rel));
    for (const name of ['saveConsent', 'revokeConsent', 'setPeriodicUpdate', 'writeConsent', 'writePeriodicUpdate']) ok(!code.includes(name), `${rel} が ${name} に触れている`);
  }
  // 同意の画面の hook では、saveConsent は accept() の中の1か所
  const consent = strip(read('hooks/use-fx-consent-screen.ts'));
  equal(consent.split('saveConsent(').length - 1, 1, 'saveConsent の呼び出しは1か所');
  ok(consent.indexOf('saveConsent(') > consent.indexOf('async function accept'), 'accept の中');
  // 設定の画面の hook は同意を書かない
  ok(!/saveConsent/.test(strip(read('hooks/use-fx-settings-screen.ts'))));
});

test('2 スナップショットの値で換算しない：新しい画面・hook・核は .rates・pairFromSnapshot・snapshot の値を取り出す名前を使わない', () => {
  for (const rel of NEW_ALL) {
    const code = strip(read(rel));
    ok(!/\.rates\b/.test(code), `${rel}：.rates`);
    ok(!/pairFromSnapshot|pairValueForCreate|lookupRate|convertAmount/.test(code), `${rel}：スナップショットから値を作る関数`);
  }
});

test('3 periodic_write_failed の枝を src（コメント・試験を除く）に持たない', () => {
  for (const rel of ALL) ok(!strip(read(rel)).includes('periodic_write_failed'), `${rel} に periodic_write_failed の枝がある`);
});

test('4 import の一覧：画面は hook・i18n・部品・表の値だけ（為替の核・DB・置き場・通信を取り込まない）。hook は為替の hook と画面の核だけ。核は react-native・expo を取り込まず、fx-storage-core は型だけ', () => {
  const SCREEN_OK = new Set(['expo-router', 'react', 'react-native', '@/components/themed-text', '@/hooks/use-fx-consent-screen', '@/hooks/use-fx-settings-screen', '@/i18n', '@/i18n/use-fx-line', '@/theme/tokens']);
  for (const rel of NEW_SCREENS) for (const { spec } of importsOf(strip(read(rel)))) ok(SCREEN_OK.has(spec), `${rel} の import ${spec}`);
  const HOOK_OK = new Set(['react', 'react-native', '@/config/feature-flags', '@/hooks/use-fx', '@/hooks/use-fx-actions', '@/hooks/use-trips', '@/lib/fx/fx-screen-core', '@/lib/fx/fx-settings-screen-core', '@/lib/fx/fx-trip-screen-core']);
  for (const rel of NEW_HOOKS) for (const { spec } of importsOf(strip(read(rel)))) ok(HOOK_OK.has(spec), `${rel} の import ${spec}`);
  const CORE_OK = {
    'lib/fx/fx-settings-screen-core.ts': new Set(['../plan-tier-core', './fx-screen-core', './fx-storage-core', './fx-trip-screen-core']),
    'utils/instant-text-core.ts': new Set(['@/i18n', './history-date-core', './locale-date-core']),
    'i18n/use-fx-line.ts': new Set(['react', '@/i18n', './fx-text', './region-format', './device-number-format', '@/utils/instant-text-core', '@/utils/history-date-core', '@/utils/region-format-core']),
  };
  for (const [rel, allowed] of Object.entries(CORE_OK)) {
    for (const { spec } of importsOf(strip(read(rel)))) {
      ok(allowed.has(spec) || /^\.\.?\//.test(spec) || spec.startsWith('@/'), `${rel} の import ${spec}`);
      ok(spec !== 'react-native' && !spec.startsWith('expo'), `${rel} が ${spec} を取り込む`);
    }
  }
  // 画面の核は fx-storage-core を型だけで取り込む（値の import なし）
  for (const { spec, type } of importsOf(strip(read('lib/fx/fx-settings-screen-core.ts')))) if (spec === './fx-storage-core') ok(type, 'fx-storage-core は import type');
  // use-fx-actions・use-fx は hook だけが取り込む（画面は取り込まない）
  for (const rel of NEW_SCREENS) for (const { spec } of importsOf(strip(read(rel)))) ok(!/^@\/(lib\/fx|db|stores)\//.test(spec) && !/use-fx(-actions)?$/.test(spec), `${rel} が ${spec} を取り込む`);
});

test('5 旅行タブ：為替から取り込むのは useFxEntryVisible だけ（useFxActions は取らない）。読み書きの関数を呼ばない。行を出すのは入口の門が真の時だけ', () => {
  const code = strip(read('app/(tabs)/trip.tsx'));
  // 行を移した後の設定の画面は、為替を取り込まない
  const settings = strip(read('app/settings.tsx'));
  ok(settings.length > 500);
  deepEqual(importsOf(settings).filter(({ spec }) => /fx/.test(spec)), []);
  ok(!/\/fx-|useFx|fx\.settings/.test(settings), '設定の画面が為替に触れている');
  const fxImports = importsOf(code).filter(({ spec }) => /fx/.test(spec));
  deepEqual(fxImports.map((i) => i.spec), ['@/hooks/use-fx-actions']);
  ok(/import \{ useFxEntryVisible \} from '@\/hooks\/use-fx-actions';/.test(code), 'useFxEntryVisible だけを取り込む');
  ok(/const fxEntryVisible = useFxEntryVisible\(\);/.test(code), '入口の門は useFxEntryVisible()');
  ok(!code.includes('useFxActions'), '設定タブは useFxActions を呼ばない（中で useTrips() を呼ぶ＝設定タブの DB の読みが増える）');
  for (const name of ['readView', 'saveConsent', 'revokeConsent', 'setPeriodicUpdate', 'decideConfirm', 'refresh(', 'useFx(']) ok(!code.includes(name), `設定タブが ${name} に触れている`);
  const rows = [...code.matchAll(/t\('fx\.settings\.title'\)/g)];
  equal(rows.length, 1, '為替の行は1つ');
  ok(/\{fxEntryVisible && <SettingRow label=\{t\('fx\.settings\.title'\)\}/.test(code), '門の外へは出さない');
  ok(code.includes("router.push('/fx-settings')"), '設定の画面へ進む（同意の画面ではない）');
  // 設定タブから分けた部品（UX-02 U3：現在の旅行のカードと切り替え）も、為替を取り込まない・`useTrips()` を呼ばない
  for (const rel of ['components/domain/CurrentTripCard.tsx', 'components/domain/ActiveTripSwitchSheets.tsx', 'hooks/use-active-trip-switch.ts']) {
    const part = strip(read(rel));
    ok(part.length > 500, `${rel} が空でない`);
    deepEqual(importsOf(part).filter(({ spec }) => /fx/.test(spec)), [], `${rel} が為替を取り込む`);
    ok(!/useFxActions|useFx\(|useTrips\(/.test(part.replace(/typeof useTrips/g, '')), `${rel} が useTrips・useFx を呼ぶ`);
  }
});

test('6 _layout.tsx：fx-settings・fx-consent の2画面を足した。同意の画面は modal', () => {
  const code = strip(read('app/_layout.tsx'));
  ok(/<Stack\.Screen name="fx-settings" options=\{\{ headerShown: true, title: t\('fx\.settings\.title'\) \}\} \/>/.test(code));
  ok(/<Stack\.Screen name="fx-consent" options=\{\{ presentation: 'modal', headerShown: true, title: t\('fx\.consent\.title'\) \}\} \/>/.test(code));
});

test('7 rate-setup：同意の画面へ進むのは「同意の画面を開く」の経路だけ（push は /fx-consent）。同意を書く名前を持たない。戻った時の読み直しは useFocusEffect の1つ', () => {
  const code = strip(read('app/rate-setup.tsx'));
  const pushes = [...code.matchAll(/router\.push\(([^)]*)\)/g)].map((m) => m[1]);
  ok(pushes.some((p) => p.includes("'/fx-consent'")));
  equal([...code.matchAll(/useFocusEffect\(/g)].length, 1);
  ok(code.includes('reloadStored'));
  ok(!/saveConsent|writeConsent/.test(code));
});

test('8 静的な守り：use-fx-consent-screen は app/fx-consent だけ・use-fx-settings-screen は app/fx-settings だけが取り込める。ほかの画面・カメラ・ライブ文字・utils・再 export からは守りが出る。2つの hook は use-fx・use-fx-actions を取り込める（画面と同じ扱い）', async () => {
  const KIT = await import('./fx-static-kit.test.mjs');
  const base = [
    ['hooks/use-fx.ts', 'export const useFx = 1;'],
    ['hooks/use-fx-actions.ts', 'export const useFxActions = 1;'],
    ['hooks/use-fx-consent-screen.ts', "import { useFx } from '@/hooks/use-fx';\nimport { useFxActions } from '@/hooks/use-fx-actions';\nexport const useFxConsentScreen = 1;"],
    ['hooks/use-fx-settings-screen.ts', "import { useFx } from '@/hooks/use-fx';\nimport { useFxActions } from '@/hooks/use-fx-actions';\nexport const useFxSettingsScreen = 1;"],
  ];
  const cases = [
    ['hooks/use-fx-consent-screen', 'useFxConsentScreen', 'app/fx-consent.tsx'],
    ['hooks/use-fx-settings-screen', 'useFxSettingsScreen', 'app/fx-settings.tsx'],
  ];
  for (const [mod, name, owner] of cases) {
    const IMPORT = `import { ${name} } from '@/${mod}';`;
    deepEqual(KIT.analyze(new Map([...base, [owner, IMPORT]])), [], `${owner} は取り込める`);
    for (const file of ['app/trip-edit.tsx', 'app/rate-setup.tsx', 'app/fx-settings.tsx', 'app/fx-consent.tsx', 'app/(tabs)/trip.tsx', 'app/settings.tsx', 'components/camera/x.tsx', 'components/live-text/x.tsx', 'utils/x.ts', 'lib/x.ts'].filter((f) => f !== owner)) {
      const out = KIT.analyze(new Map([...base, [file, IMPORT]]));
      ok(out.some((l) => l.startsWith('守り：') && l.includes(file) && l.includes(mod)), `${file} が ${mod} を取り込むと守りが出る：${JSON.stringify(out)}`);
    }
    // 再 export で経由させない
    const re = KIT.analyze(new Map([...base, ['hooks/use-other.ts', `export { ${name} } from '@/${mod}';`]]));
    ok(re.some((l) => l.startsWith('守り：') && l.includes('hooks/use-other.ts')), JSON.stringify(re));
    // 型だけの取り込みは守りの対象外
    deepEqual(KIT.analyze(new Map([...base, ['utils/x.ts', `import type { X } from '@/${mod}';`]])), []);
    deepEqual(KIT.GUARDS[mod], [owner.replace(/\.tsx$/, '')]);
  }
  // 2つの hook は取得・保存の核を型でも取り込めない（画面と同じ扱い）
  const bad = KIT.analyze(new Map([['lib/fx/fx-actions-core.ts', 'export const x = 1;'], ...base.filter(([f]) => f !== 'hooks/use-fx-consent-screen.ts'), ['hooks/use-fx-consent-screen.ts', "import { x } from '@/lib/fx/fx-actions-core';\nexport const useFxConsentScreen = 1;"]]));
  ok(bad.some((l) => l.startsWith('画面：') && l.includes('fx-actions-core')), JSON.stringify(bad));
  // 旅行タブは useFxActions だけ取り込める（use-fx は取り込めない＝値で取るのは画面のうち use-fx の守りの範囲）
  deepEqual(KIT.analyze(new Map([...base, ['app/(tabs)/trip.tsx', "import { useFxActions } from '@/hooks/use-fx-actions';"]])), []);
});
