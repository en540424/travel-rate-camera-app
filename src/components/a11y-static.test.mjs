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
  // カードの中のボタン（写真・切り替え・削除／この旅行を使う）は、外側の accessibilityActions から押せる（下の試験が対を見る）
  'app/(tabs)/(records)/calendar/index.tsx': { nested: 3 },
  'app/trip-list.tsx': { nested: 1 },
  'components/domain/CurrentPlanCard.tsx': { nested: 1 }, // 再試行が在る時は、外側を accessible={false} にしている（構文の上では入れ子）
};
const BASELINE = {};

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

test('カードの中のボタンは、カードの読み上げの操作からも同じ動きを呼べる', () => {
  const read = (f) => readFileSync(new URL(f, SRC), 'utf8').replace(/\r\n/g, '\n');
  const cases = [
    ['app/(tabs)/(records)/calendar/index.tsx', [['photo', 'setPhotoModalUri(item.image_uri!)'], ['status', 'togglePurchased(item.id, item.is_purchased ?? 0)'], ['delete', 'handleDeleteItem(item)']]],
    ['app/trip-list.tsx', [['use', 'void handleSwitchTrip(t.id)']]],
  ];
  for (const [file, actions] of cases) {
    const text = read(file);
    const handler = text.slice(text.indexOf('onAccessibilityAction='), text.indexOf('}}>', text.indexOf('onAccessibilityAction=')));
    for (const [name, call] of actions) {
      assert.match(text, new RegExp(`name: '${name}', label: `), `${file} ${name}`);
      assert.ok(handler.includes(`actionName === '${name}'`) && handler.includes(call), `${file} ${name} の動き`);
    }
  }
});

test('選択中・スイッチの状態は、画面の見え方と同じ値を読み上げへ渡す', () => {
  const cases = [
    ['app/trip-record-add.tsx', 'onPress={() => setIsPurchased(false)} accessibilityRole="button" accessibilityState={{ selected: !isPurchased }}>'],
    ['app/trip-record-add.tsx', 'onPress={() => setIsPurchased(true)} accessibilityRole="button" accessibilityState={{ selected: isPurchased }}>'],
    ['app/trip-create.tsx', 'const selected = currency === code;'],
    ['app/trip-create.tsx', 'accessibilityState={{ selected }}>'],
    ['app/trip-edit.tsx', 'const selected = currency === code;'],
    ['app/trip-edit.tsx', 'accessibilityState={{ selected }}>'],
    ['app/(tabs)/(records)/calendar/index.tsx', 'accessibilityState={{ selected: isSelected }}>'],
    ['app/trip-edit.tsx', 'accessibilityRole="switch"\n            accessibilityState={{ checked: makeActive || isAlreadyActive, disabled: isAlreadyActive }}>'],
  ];
  for (const [file, part] of cases) {
    const text = readFileSync(new URL(file, SRC), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(text.includes(part), `${file}: ${part}`);
  }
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
    ['textslop', '<ThemedText accessibilityRole="button" onPress={f} hitSlop={6}>戻る</ThemedText>', '<Pressable accessibilityRole="button" onPress={f} hitSlop={6}><ThemedText>戻る</ThemedText></Pressable>'],
    ['nested', '<Pressable accessibilityRole="button" accessibilityLabel="a"><Pressable accessibilityRole="button" accessibilityLabel="b" /></Pressable>', '<View><Pressable accessibilityRole="button" accessibilityLabel="a" /><Pressable accessibilityRole="button" accessibilityLabel="b" /></View>'],
    ['nested', '<TouchableOpacity accessibilityRole="button" accessibilityLabel="a"><Chip label="b" /></TouchableOpacity>', '<View><Chip label="b" /></View>'],
  ];
  for (const [rule, bad, good] of cases) {
    assert.deepEqual(rules(bad), [rule], bad);
    assert.deepEqual(rules(good), [], good);
  }
});

test('失敗の文（`pp.error`）は、読み上げる部品 `ProPlusError` の外で直に使わない', () => {
  // 会話の節の 1 行は、利用者が終わらせた時は地の文の色。読むのは同じ部品の `Announce`（終わった理由・失敗）
  const ALLOWED = { 'components/proplus/conversation-panel.tsx': '{view.error && <ThemedText style={view.endedByUser ? pp.muted : pp.error}>{view.error}</ThemedText>}' };
  const used = (file) => {
    let text = readFileSync(new URL(file, SRC), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (ALLOWED[file]) {
      assert.ok(text.includes(ALLOWED[file]), `${file}: 例外の行が替わった`);
      assert.ok(text.includes('<Announce message={view.endedByUser ? null : view.error}'), `${file}: 例外の文を読む所が無い`);
      text = text.replace(ALLOWED[file], '');
    }
    return /\bpp\.error\b/.test(text);
  };
  assert.deepEqual(files.filter((f) => f !== 'components/proplus/proplus-ui.tsx' && used(f)), []);
});

test('保存の結果が分からない知らせを出す画面は、続けて出る保存の失敗の文を読まない（先の知らせを打ち消さない）', () => {
  const screens = files.filter((f) => /WRITE_NOTICE_KEYS\[(screen\.|lock\.)?notice\]/.test(readFileSync(new URL(f, SRC), 'utf8')));
  const withErrors = screens.filter((f) => readFileSync(new URL(f, SRC), 'utf8').includes('{flow.errors}</ProPlusError>'));
  assert.equal(withErrors.length, 11, withErrors.join());
  for (const f of withErrors) assert.ok(!readFileSync(new URL(f, SRC), 'utf8').includes('<ProPlusError>{flow.errors}'), f);
});

// 失敗の文の読み方は、置き場所ごとに決めてある（quiet・onAppear・回の印 token・種類 kinds）。足す・変える時は、二重に読まないか・黙らないかを確かめてから、この表も直す
const SPEECH_TABLE = [
  "app/proplus/ai-translate.tsx | ProPlusError quiet | {err.message}",
  "app/proplus/assist.tsx | Notice tone=\"danger\" quiet | {failure.text}",
  "app/proplus/assist.tsx | Notice tone=\"danger\" quiet | {line}",
  "app/proplus/assist.tsx | ProPlusAnnounce lines={saveLines} token={flow.errors} | ",
  "app/proplus/attachments-add.tsx | ProPlusError token={documentAdd.errors} | {documentAdd.errors}",
  "app/proplus/attachments-add.tsx | ProPlusError token={flow.errors} | {flow.errors}",
  "app/proplus/attachments-add.tsx | ProPlusError token={imageAdd.errors} | {imageAdd.errors}",
  "app/proplus/attachments-detail.tsx | ProPlusError quiet={notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/attachments-detail.tsx | ProPlusError token={fileOpener.failures} | {fileOpener.error}",
  "app/proplus/attachments-detail.tsx | ProPlusError token={urlOpener.failures} | {urlOpener.error}",
  "app/proplus/event-edit.tsx | ProPlusError quiet={notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/import.tsx | ProPlusError onAppear | {submit.errors}",
  "app/proplus/import.tsx | ProPlusError onAppear | {t(placeView.issue)}",
  "app/proplus/import.tsx | ProPlusError onAppear | {textIssues.map((k) => t(k))}",
  "app/proplus/import.tsx | ProPlusError quiet={lock?.kind === 'writeBlocked'} token={flow.errors} | {flow.errors}",
  "app/proplus/import.tsx | ProPlusError quiet={lock?.kind === 'writeBlocked'} token={flow.errors} | {flow.errors}",
  "app/proplus/lists-copy.tsx | ProPlusError quiet={notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/lists-edit.tsx | ProPlusError quiet={notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/lists.tsx | ProPlusError quiet={screen.notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/notes-edit.tsx | ProPlusError quiet={notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/notes.tsx | ProPlusError quiet={screen.notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/place-edit.tsx | ProPlusError onAppear | {t(link.issue)}",
  "app/proplus/place-edit.tsx | ProPlusError quiet={notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/reminders-edit.tsx | ProPlusError onAppear | {t(allDayKey)}",
  "app/proplus/reminders-edit.tsx | ProPlusError quiet={notice !== null} token={flow.errors} | {flow.errors}",
  "app/proplus/reminders.tsx | ProPlusError quiet={screen.notice !== null} token={flow.errors} | {flow.errors}",
  "components/proplus/assist-parts.tsx | ProPlusAnnounce lines={drafts.flatMap((d) => d.errors)} kinds={drafts.flatMap((d) => d.errors.map((text) => `${d.key}:${text}`))} | ",
  "components/proplus/assist-parts.tsx | ProPlusError quiet | {view.errors}",
  "components/proplus/assist-parts.tsx | ProPlusError quiet={reason === t('proplus.ui.loading')} | {reason}",
  "components/proplus/assist-parts.tsx | ProPlusError token={attempt} | {t('proplus.itinerary.consent.saveFailed')}",
  "components/proplus/itinerary-read-panel.tsx | Notice tone=\"danger\" quiet | {t(view.key, view.params)}",
  "components/proplus/itinerary-review.tsx | ProPlusError quiet | {blockers.map((b) => b.text)}",
  "components/proplus/itinerary-review.tsx | ProPlusResultAnnounce result={rejected ? '' : t('proplus.itinerary.result', { count: view.count })} lines={rejected ? [] : blockers.map((b) => b.text)} kinds={blockers.map((b) => b.kind)} | ",
  "components/proplus/itinerary-row.tsx | ProPlusError quiet | {row.errors}",
  "components/proplus/itinerary-row.tsx | ProPlusError quiet | {t('proplus.itinerary.linkConflict')}",
  "components/proplus/proplus-ui.tsx | ProPlusAnnounce lines={lines} {...speech} | ",
];

function speechRows(file, source) {
  const found = [];
  for (const match of source.matchAll(/<(ProPlusError|ProPlusAnnounce|ProPlusResultAnnounce|Notice)(?=[\s>])/g)) {
    let end = match.index + match[0].length;
    const start = end;
    for (let depth = 0; end < source.length && !(source[end] === '>' && depth === 0); end += 1) depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0;
    const attrs = source.slice(start, end).replace(/\/$/, '').trim().replace(/key=\{`[^`]*`\}/, '').trim();
    if (match[1] === 'Notice' && !/\bquiet\b/.test(attrs)) continue; // 案内と普段の失敗の Notice は表に入れない
    const child = source[end - 1] === '/' ? '' : source.slice(end + 1).split('\n')[0].split('</')[0].trim();
    found.push(`${file} | ${match[1]}${attrs ? ` ${attrs}` : ' '} | ${child}`);
  }
  return found;
}

test('失敗の文の置き場所ごとの読み方が、表と同じ', () => {
  const found = files.filter((file) => file.endsWith('.tsx')).flatMap((file) => speechRows(file, readFileSync(new URL(file, SRC), 'utf8')));
  assert.deepEqual(found.sort(), SPEECH_TABLE);
});
