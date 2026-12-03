/**
 * 日本語の直書きの数え方（`scripts/i18n/ja-literals.mjs` の `countFile`・`isSkipped`）を見本で固定する（GX-13 の独立監査 S6・2026-12-01）。
 * 基準値のあるファイルに現れない書き方の検出が壊れても気づけるように、書き方・拡張子・対象外の規則ごとに件数を決めておく。
 */
import { equal } from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { countFile, isSkipped, listTargets } from '../../scripts/i18n/ja-literals.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ja-literals-'));
let seq = 0;
function count(code, ext = '.tsx') {
  const file = path.join(dir, `sample${seq++}${ext}`);
  fs.writeFileSync(file, code);
  return countFile(file);
}

test('数える書き方：JSX のテキスト・属性・文字列・テンプレート・Alert・オブジェクト・Error', () => {
  equal(count('export const A = () => <Text>保存する</Text>;'), 1);
  equal(count('export const A = () => <TextInput placeholder="メモ" accessibilityLabel="金額" />;'), 2);
  equal(count("export const A = () => <Text>{'閉じる'}</Text>;"), 1);
  equal(count("const a = '候補'; const b = \"購入済み\";", '.ts'), 2);
  equal(count('const a = `合計 ${n} 件`;', '.ts'), 1);
  equal(count("const a = `${x ? '購入済み' : '候補'}`;", '.ts'), 2);
  equal(count("Alert.alert('削除しますか？', '元に戻せません', [{ text: 'キャンセル' }]);", '.ts'), 3);
  equal(count("const o = { label: '食べ物' }; throw new Error('読めません');", '.ts'), 2);
  equal(count("const a = '\\u4FDD\\u5B58';", '.ts'), 1); // エスケープで書いても数える
});

test('数える文字の種類：かな・漢字・全角の記号・半角カナ', () => {
  for (const s of ['ひらがな', 'カタカナ', '漢字', '「」', '（）', '、。', '￥', 'ｶﾅ']) equal(count(`const a = '${s}';`, '.ts'), 1, s);
  equal(count("const a = 'Save'; const b = '→';", '.ts'), 0); // 英字・記号だけは対象外（限界：AGENTS.md）
});

test('数えないもの：コメント・console の引数・正規表現', () => {
  equal(count('// 保存する\n/* 候補 */\n/** 購入済み */\nexport const A = () => <View>{/* メモ */}</View>;'), 0);
  equal(count("console.log('読み込み中', { step: `段階 ${n}` }); console.warn('警告');", '.ts'), 0);
  equal(count('const re = /[ぁ-ん]+/;', '.ts'), 0);
});

test('拡張子：JavaScript の画面（.js・.jsx・.mjs・.cjs）も JSX として数える', () => {
  equal(count('export default () => <Text>保存</Text>;', '.js'), 1);
  equal(count('export default () => <Text>保存</Text>;', '.jsx'), 1);
  equal(count("export const a = '候補';", '.mjs'), 1);
  equal(count("module.exports = { a: '候補' };", '.cjs'), 1);
  equal(count("export const a: string = '候補';", '.mts'), 1);
});

test('対象外は辞書（dict 直下の全部の言語の .ts と index.ts）・用語表（glossary 直下の .mjs）・*.test.mjs だけ', () => {
  // 13言語の辞書と index.ts。言語を足してもスクリプトの SKIP は直さない（登録表 APP_LANGUAGES から読む）
  const dicts = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it', 'index'].map((n) => `i18n/dict/${n}.ts`);
  const glossaries = ['zh-Hans', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'].map((n) => `i18n/glossary/${n}.mjs`);
  for (const rel of [...dicts, ...glossaries, 'utils/a.test.mjs']) equal(isSkipped(rel), true, rel);
  // 登録されていない名前（言語に似た ui・fmt・helper・地域つき pt-BR・未対応の ru）・dict の中でも .tsx・下のフォルダー・別の拡張子は数える。*.test.ts・*.test.tsx は対象外ではない
  for (const rel of ['i18n/dict/ui.ts', 'i18n/dict/fmt.ts', 'i18n/dict/helper.ts', 'i18n/dict/pt-BR.ts', 'i18n/dict/ru.ts', 'i18n/dict/Screen.tsx', 'i18n/dict/sub/x.ts', 'i18n/dict/x.mts', 'i18n/dict/th.js', 'i18n/dict.ts', 'i18n/glossary/th.ts', 'i18n/glossary/sub/th.mjs', 'i18n/glossary.mjs', 'lib/glossary/th.mjs', 'i18n/i18n-core.ts', 'app/x.test.tsx', 'components/A.test.ts', 'app/proplus/new.tsx', '../modules/translation/src/Host.tsx']) {
    equal(isSkipped(rel), false, rel);
  }
});

test('探すファイル：src/ と modules/*/src/ の8種の拡張子（型宣言の .d.ts・.d.mts・.d.cts と modules の src の外は探さない）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ja-literals-root-'));
  const files = [
    'src/app/a.tsx', 'src/app/b.ts', 'src/app/c.js', 'src/app/d.jsx', 'src/lib/e.mjs', 'src/lib/f.cjs', 'src/lib/g.mts', 'src/lib/h.cts',
    'modules/m/src/i.tsx', 'modules/m/src/deep/j.js',
    'src/x.d.ts', 'src/y.d.mts', 'src/z.d.cts', 'src/k.json', 'src/l.md', 'modules/m/index.ts', 'modules/m/ios/n.swift', 'tools/o.tsx',
  ];
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '');
  }
  try {
    const got = listTargets(root).map((f) => path.relative(root, f).split(path.sep).join('/')).sort();
    equal(JSON.stringify(got), JSON.stringify(files.slice(0, 10).sort()));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
