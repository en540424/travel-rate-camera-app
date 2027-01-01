/**
 * H-X66（保存されなかった記録の写真を消す）の変異テスト。
 * 実行：`node scripts/hx66-mutation-check.mjs`（番号の指定・`--check` も可。終了コード 0＝全部の変異が落ちた）。共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE = 'src/utils/unsaved-photo-core.ts';
const HOOK = 'src/hooks/use-discard-unsaved-photo.ts';
const HOME = 'src/app/(tabs)/index.tsx';
const CONVERTER = 'src/app/(tabs)/converter.tsx';

const TESTS = ['src/utils/unsaved-photo-core.test.mjs', 'src/components/unsaved-photo-render.test.mjs'];

const IN_USE = '.filter(({ key }) => !used.has(key))';
const READ_USED = 'const used = photoNamesInUse(await deps.readImageUris());';

/** 2つの画面に同じ形で入れる変異 */
const screen = (label, file, uri, source, success) => [
  { id: `${label}：上限の道で片付けない`, file, find: `await discardUnsavedPhoto(${uri}); // 保存されなかった写しは残さない（H-X66）`, replace: '' },
  {
    id: `${label}：上限のシートより先に片付ける`,
    file,
    find: `setShowSaveLimitSheet(true);\n        await discardUnsavedPhoto(${uri}); // 保存されなかった写しは残さない（H-X66）`,
    replace: `await discardUnsavedPhoto(${uri}); // 保存されなかった写しは残さない（H-X66）\n        setShowSaveLimitSheet(true);`,
  },
  { id: `${label}：busy の道で片付けない`, file, find: `busy) {\n        await discardUnsavedPhoto(${uri});\n`, replace: 'busy) {\n' },
  { id: `${label}：例外の道で片付けない`, file, find: `await discardUnsavedPhoto(${uri}); // 記録が入っていれば消さない（中で確かめる）`, replace: '' },
  { id: `${label}：成功の時も呼ぶ`, file, find: success, replace: `    await discardUnsavedPhoto(${uri});\n${success}` },
  { id: `${label}：写し先でなく写し元を渡す`, file, find: `await discardUnsavedPhoto(${uri}); // 保存されなかった`, replace: `await discardUnsavedPhoto(${source}); // 保存されなかった` },
  { id: `${label}：例外の道で待たずに印を外す`, file, find: `await discardUnsavedPhoto(${uri}); // 記録が`, replace: `void discardUnsavedPhoto(${uri}); // 記録が` },
];

const MUTANTS = [
  { id: '使用中の確かめを外す', file: CORE, find: IN_USE, replace: '' },
  { id: '全体の一致だけで比べる（大小文字・古いコンテナを見落とす）', file: CORE, find: READ_USED, replace: 'const all = await deps.readImageUris();\n    const used = new Set(candidates.filter(({ uri }) => all.includes(uri)).map(({ key }) => key));' },
  { id: 'DB を読めない時に消す', file: CORE, find: 'await deps.readImageUris()', replace: 'await deps.readImageUris().catch(() => [])' },
  { id: '名前の検査を外す（photos/ の外も消す）', file: CORE, find: "photoFileNameInPhotos(uri, deps.docsDir ?? '')", replace: "uri.slice(uri.lastIndexOf('/') + 1)" },
  { id: '例外を外へ出す', file: CORE, find: '  } catch {\n    // 迷う時は残す', replace: '  } catch (e) {\n    throw e;' },
  { id: '写しが無いのに「残した」と返す', file: CORE, find: "if (!uri) return 'none';", replace: "if (!uri) return 'kept';" },
  { id: '旅行の記録だけを読む（旅行なしの記録を見落とす）', file: HOOK, find: 'getPhotosInUse(db)', replace: 'getPhotosInUse(db).then((all) => all.slice(0, 1))' },
  ...screen('ホーム', HOME, 'savedPhotoUri', 'photoToSave ?? undefined', '    // 保存成功トースト'),
  { id: 'ホーム：知らせの前に片付ける', file: HOME, find: "      Alert.alert(\n        t('home.alert.saveFailed.title'),\n        // 保存の直前", replace: "      await discardUnsavedPhoto(savedPhotoUri);\n      Alert.alert(\n        t('home.alert.saveFailed.title'),\n        // 保存の直前" },
  ...screen('換算の画面', CONVERTER, 'savedUri', 'selectedImageUri ?? undefined', "    setAmountText('');\n    setSelectedImageUri(null);\n"),
  { id: '換算の画面：知らせの前に片付ける', file: CONVERTER, find: "      Alert.alert(\n        t('converter.alert.saveFailed.title'),\n        // 保存の直前", replace: "      await discardUnsavedPhoto(savedUri);\n      Alert.alert(\n        t('converter.alert.saveFailed.title'),\n        // 保存の直前" },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
