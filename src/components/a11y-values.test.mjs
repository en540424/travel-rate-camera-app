/** UX-03 単位 1・2 の独立検品の穴：読み上げの保留・黙る条件と文、選択中の状態を、値まで固定する */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import ts from 'typescript';

const SRC = new URL('../', import.meta.url);
const norm = (s) => s.replace(/\s+/g, ' ');
/** ファイルの中の `<タグ 属性>` を書いてある順に集める */
function values(file, tags, names) {
  const sf = ts.createSourceFile(file, readFileSync(new URL(file, SRC), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  const visit = (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && (tags === null || tags.includes(n.tagName.getText()))) {
      const attrs = n.attributes.properties.filter((a) => ts.isJsxAttribute(a) && names.includes(a.name.getText())).map((a) => norm(a.getText()));
      if (attrs.length > 0) out.push(`${n.tagName.getText()} ${attrs.join(' ')}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const SPOKEN = ['Announce', 'ErrorMessage', 'Toast'];
const WHEN = ['key', 'message', 'hold', 'quiet', 'once', 'onceEach', 'forget'];
const NAMES = ['accessibilityLabel', 'accessibilityActions', 'onAccessibilityAction'];
const read = (file) => norm(readFileSync(new URL(file, SRC), 'utf8'));
const EXPECTED = JSON.parse(readFileSync(new URL('./a11y-values.expected.json', import.meta.url), 'utf8'));

for (const [file, expected] of Object.entries(EXPECTED.spoken)) {
  test(`知らせの文・保留・黙る条件：${file}`, () => assert.deepEqual(values(file, SPOKEN, WHEN), expected));
}
// 名前と操作：カードの操作の名前と出す条件（終了した旅行に「使う」は出ない）・日付の候補／購入済み・記録一覧のボタン・入力欄の名前
for (const [file, expected] of Object.entries(EXPECTED.names)) {
  test(`読み上げの名前と操作：${file}`, () => assert.deepEqual(values(file, null, NAMES), expected));
}

test('記録一覧のボタンに足す名前は、メモ（無ければ金額）', () => {
  const text = read('app/trip-records.tsx');
  assert.ok(text.includes('const recordName = hasMemo ? item.memo!.trim() : formatHomeAmount(item.jpy_amount, item.home_currency);'));
  assert.ok(text.includes("const actionFor = (action: string) => t('common.actionFor', { action, name: recordName });"));
});

test('翻訳タブ：離れたら away を立て、戻ったら下ろし、写真の翻訳にも渡す', () => {
  assert.ok(read('app/(tabs)/translation.tsx').includes('useFocusEffect( useCallback(() => { setAway(false); return () => setAway(true); }, []), );'));
  assert.deepEqual(values('app/(tabs)/translation.tsx', ['PhotoTranslationPanel'], ['away']), ['PhotoTranslationPanel away={away}']);
});

test('かざして翻訳：知らせを押してやり直すたびに、読んだ覚えを新しくする（押せない知らせでは数えない）', () => {
  for (const file of ['components/live-text/SmartCameraLayer.tsx', 'components/live-text/LiveTranslationCamera.tsx']) {
    assert.ok(read(file).includes("if (notice.status === 'unsupported') return; setNoticeRetries((n) => n + 1); activate(notice.sourceLanguage);"), file);
  }
});

for (const [file, expected] of Object.entries(EXPECTED.state)) {
  test(`読み上げの状態の値：${file}`, () => assert.deepEqual(values(file, null, ['accessibilityState', 'selected']), expected));
}
