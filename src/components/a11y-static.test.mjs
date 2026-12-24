/**
 * UX-03：読み上げの付け忘れを、画面の構文木で数える（規則と限界は `tools/test-helpers/a11y-scan.mjs`）。
 * 基準値は「直していない残り」（単位 2 で減らす）。増えたら落ちる。減ったら基準値も下げる（下げ忘れると、その分だけ付け忘れが通る）
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { scan } from '../../tools/test-helpers/a11y-scan.mjs';

/** 見ないファイル（理由つき） */
const SKIP = {
  'app/translation-poc.tsx': '開発用の画面（入口は設定の開発用の行だけ）',
  'components/domain/ActiveTripBanner.tsx': '画面のどこからも描かれていない部品',
  'components/domain/ConversionSummaryCard.tsx': '画面のどこからも描かれていない部品',
  'components/domain/ItemCard.tsx': '画面のどこからも描かれていない部品',
  'components/domain/PriceResultCard.tsx': '画面のどこからも描かれていない部品',
  'components/domain/RateInfoRow.tsx': '画面のどこからも描かれていない部品',
  'components/domain/TripListItem.tsx': '画面のどこからも描かれていない部品',
  'components/ui/FixedFooter.tsx': '画面のどこからも描かれていない部品',
  'components/ui/collapsible.tsx': '画面のどこからも描かれていない部品',
};
/** 数えない違反（ファイル・規則・件数・理由） */
const EXCEPTIONS = {
  'components/domain/CurrentPlanCard.tsx': { nested: 1 }, // 再試行が在る時は、外側を accessible={false} にしている（構文の上では入れ子）
};
const BASELINE = {
  'app/(tabs)/calendar/index.tsx': { role: 7, name: 3, nested: 3 },
  'app/(tabs)/converter.tsx': { role: 8, input: 1 },
  'app/(tabs)/history/index.tsx': { role: 5 },
  'app/(tabs)/history/item-detail.tsx': { role: 3, name: 2 },
  'app/(tabs)/history/item-edit.tsx': { role: 6, name: 1, input: 2 },
  'app/(tabs)/index.tsx': { role: 43, name: 3, input: 2 },
  'app/(tabs)/settings.tsx': { role: 3 },
  'app/(tabs)/translation.tsx': { role: 4, input: 1 },
  'app/currency-select.tsx': { role: 1, input: 1 },
  'app/data-management.tsx': { role: 1 },
  'app/help.tsx': { role: 1 },
  'app/proplus/event-edit.tsx': { input: 1 },
  'app/proplus/plans.tsx': { role: 3 },
  'app/proplus/reminders-edit.tsx': { input: 1 },
  'app/purchase-confirm.tsx': { role: 3 },
  'app/rate-setup.tsx': { role: 1, input: 1 },
  'app/translation-language-select.tsx': { role: 1, input: 1 },
  'app/trip-create.tsx': { role: 3, input: 5 },
  'app/trip-edit.tsx': { role: 8, input: 5 },
  'app/trip-list.tsx': { role: 5, nested: 1 },
  'app/trip-record-add.tsx': { role: 4, name: 1, input: 3 },
  'app/trip-records.tsx': { role: 5 },
  'components/camera/CameraPreview.native.tsx': { role: 4 },
  'components/domain/ActiveTripSwitchSheet.tsx': { role: 2 },
  'components/domain/PhotoChangeSheet.tsx': { role: 4 },
  'components/domain/VoiceSelectSheet.tsx': { role: 4 },
  'components/live-text/LiveTranslationCamera.tsx': { role: 2 },
  'components/live-text/PhotoTranslationPanel.tsx': { role: 2 },
};

const SRC = new URL('../', import.meta.url);
const files = readdirSync(SRC, { recursive: true }).map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /^(app|components)\/.*\.tsx$/.test(f) && !f.endsWith('.web.tsx') && !(f in SKIP));

function countOf(file) {
  const count = {};
  for (const v of scan(file, readFileSync(new URL(file, SRC), 'utf8'))) count[v.rule] = (count[v.rule] ?? 0) + 1;
  for (const [rule, n] of Object.entries(EXCEPTIONS[file] ?? {})) {
    count[rule] = (count[rule] ?? 0) - n;
    if (count[rule] === 0) delete count[rule];
  }
  return count;
}

test('読み上げの付け忘れ（役・名前・入力欄の名前・入れ子）が、基準値と同じ（新しいファイルは 0）', () => {
  assert.ok(files.length > 100, '画面のファイルを読めている');
  const now = Object.fromEntries(files.map((f) => [f, countOf(f)]).filter(([, c]) => Object.keys(c).length > 0));
  assert.deepEqual(now, BASELINE);
});

test('見ないファイル・例外は、在るファイルだけ', () => {
  for (const f of [...Object.keys(SKIP), ...Object.keys(EXCEPTIONS)]) assert.ok(existsSync(new URL(f, SRC)), f);
});

const rules = (body) => scan('x.tsx', `export const X = () => (<View>${body}</View>);`).map((v) => v.rule);

test('規則ごとに、悪い見本は数え、良い見本は数えない', () => {
  const cases = [
    ['role', '<Pressable onPress={f}><Text>保存</Text></Pressable>', '<Pressable accessibilityRole="button" onPress={f}><Text>保存</Text></Pressable>'],
    ['role', '<Text onPress={f}>規約</Text>', '<Text accessibilityRole="link" onPress={f}>規約</Text>'],
    ['name', '<Pressable accessibilityRole="button"><Text>✕</Text></Pressable>', '<Pressable accessibilityRole="button" accessibilityLabel={t("a")}><Text>✕</Text></Pressable>'],
    ['name', '<TouchableOpacity accessibilityRole="button"><Icon name="x" /></TouchableOpacity>', '<TouchableOpacity accessibilityRole="button"><Icon name="x" /><Text>{t("a")}</Text></TouchableOpacity>'],
    ['name', '<Pressable accessibilityRole="button">{on ? <Text>‹</Text> : null}</Pressable>', '<Pressable accessibilityRole="button"><Text>{label}</Text></Pressable>'],
    ['name', '<FitPhoto uri={u} onPress={f} />', '<FitPhoto uri={u} onPress={f} accessibilityLabel={t("a")} />'],
    ['input', '<TextInput value={v} />', '<TextInput value={v} accessibilityLabel={t("a")} />'],
    ['input', '<FormInput value={v} />', '<FormInput value={v} label={t("a")} />'],
    ['input', '<Switch value={v} />', '<Switch value={v} accessibilityLabel={t("a")} />'],
    ['nested', '<Pressable accessibilityRole="button" accessibilityLabel="a"><Pressable accessibilityRole="button" accessibilityLabel="b" /></Pressable>', '<View><Pressable accessibilityRole="button" accessibilityLabel="a" /><Pressable accessibilityRole="button" accessibilityLabel="b" /></View>'],
    ['nested', '<TouchableOpacity accessibilityRole="button" accessibilityLabel="a"><Chip label="b" /></TouchableOpacity>', '<View><Chip label="b" /></View>'],
  ];
  for (const [rule, bad, good] of cases) {
    assert.deepEqual(rules(bad), [rule], bad);
    assert.deepEqual(rules(good), [], good);
  }
});
