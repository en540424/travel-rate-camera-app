/**
 * H-X67（記録の追加・記録の編集で、使っている写真を消さない）の変異テスト。
 * 実行：`node scripts/hx67-mutation-check.mjs`（番号の指定・`--check` も可。終了コード 0＝全部の変異が落ちた）。共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 * 使用中の確かめの中身（核）の変異は `hx66-mutation-check.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADD = 'src/app/trip-record-add.tsx';
const EDIT = 'src/app/(tabs)/(records)/history/item-edit.tsx';

const TESTS = ['src/components/photo-in-use-render.test.mjs'];

const remove = (uri) => `await FileSystem.deleteAsync(${uri}, { idempotent: true });`;
const LOOP = 'for (const uri of files) await discardRef.current(uri);';
const STABLE = `${LOOP}\n  }, []);`;
const UNSTABLE = 'for (const uri of files) await discardUnsavedPhoto(uri);\n  }, [discardUnsavedPhoto]);';
const REF_UPDATE = 'discardRef.current = discardUnsavedPhoto;\n';
const ENTRY = 'if (add.saving || saveRunningRef.current) return;';
const OLD = 'for (const old of previous) await discardUnsavedPhoto(old);';
const LATE = 'await discardUnsavedPhoto(destUri);';
const AFTER_SAVE = 'if (photoChanged && previousPhotoUri) await discardUnsavedPhoto(previousPhotoUri);';
const RECORD = 'if (item.image_uri) await discardUnsavedPhoto(item.image_uri);';
const ADD_GUARD = 'if (saveRunningRef.current || savedRef.current || leftRef.current) {';
const EDIT_GUARD = 'if (savingRef.current || closedRef.current || recordIdRef.current !== startId || discardCountRef.current !== startDiscards) {';

const MUTANTS = [
  { id: '追加：閉じる時の片付けが関数の替わりで走る', file: ADD, find: STABLE, replace: UNSTABLE },

  { id: '追加：台帳の片付けが使用中を確かめない', file: ADD, find: LOOP, replace: `for (const uri of files) ${remove('uri')}` },
  { id: '追加：台帳の片付けを外す', file: ADD, find: LOOP, replace: '' },
  { id: '追加：差し替えの古い下書きが使用中を確かめない', file: ADD, find: OLD, replace: `for (const old of previous) ${remove('old')}` },
  { id: '追加：差し替えの古い下書きを消さない', file: ADD, find: OLD, replace: '' },
  { id: '追加：遅れた写しを消さない', file: ADD, find: LATE, replace: '' },
  { id: '追加：保存中に写し終わった物を採る', file: ADD, find: ADD_GUARD, replace: 'if (savedRef.current || leftRef.current) {' },
  { id: '追加：保存した後に写し終わった物を採る', file: ADD, find: ADD_GUARD, replace: 'if (saveRunningRef.current || leftRef.current) {' },
  { id: '追加：閉じた後に写し終わった物を採る', file: ADD, find: ADD_GUARD, replace: 'if (saveRunningRef.current || savedRef.current) {' },
  {
    id: '追加：差し替えの順を戻す（古い方を片付けてから替える）',
    file: ADD,
    find: `createdFilesRef.current = [destUri];\n    setPhotoUri(destUri);\n    ${OLD}`,
    replace: `${OLD}\n    createdFilesRef.current = [destUri];\n    setPhotoUri(destUri);`,
  },
  { id: '追加：書く前に台帳から外さない', file: ADD, find: 'createdFilesRef.current = [];\n    const outcome = await add.save(input);', replace: 'const outcome = await add.save(input);' },
  { id: '追加：失敗しても台帳へ戻さない', file: ADD, find: 'createdFilesRef.current = photo !== null ? [photo] : [];\n', replace: '' },
  { id: '追加：閉じた後の失敗で片付けない', file: ADD, find: 'if (leftRef.current && !savedRef.current) void removeCreatedFiles();', replace: '' },

  { id: '追加：保存の写真を描いた時の state から決める', file: ADD, find: 'const photo = createdFilesRef.current[0] ?? null;', replace: 'const photo = photoUri;' },
  { id: '編集：保存の写真を描いた時の state から決める', file: EDIT, find: 'const draft = draftPhotoRef.current;', replace: 'const draft = draftPhotoUri;' },
  { id: '編集：同期の値を一緒に替えない', file: EDIT, find: 'draftPhotoRef.current = uri;\n', replace: '' },

  { id: '編集：台帳の片付けが使用中を確かめない', file: EDIT, find: LOOP, replace: `for (const uri of files) ${remove('uri')}` },
  { id: '編集：台帳の片付けを外す', file: EDIT, find: LOOP, replace: '' },
  { id: '編集：差し替えの古い下書きが使用中を確かめない', file: EDIT, find: OLD, replace: `for (const old of previous) ${remove('old')}` },
  { id: '編集：差し替えの古い下書きを消さない', file: EDIT, find: OLD, replace: '' },
  { id: '編集：遅れた写しを消さない', file: EDIT, find: LATE, replace: '' },
  { id: '編集：保存中に写し終わった物を採る', file: EDIT, find: EDIT_GUARD, replace: 'if (closedRef.current || recordIdRef.current !== startId || discardCountRef.current !== startDiscards) {' },
  { id: '編集：閉じた後に写し終わった物を採る', file: EDIT, find: EDIT_GUARD, replace: 'if (savingRef.current || recordIdRef.current !== startId || discardCountRef.current !== startDiscards) {' },
  {
    id: '編集：差し替えの順を戻す（古い方を片付けてから替える）',
    file: EDIT,
    find: `createdFilesRef.current = [destUri];\n    setDraftPhoto(destUri);\n    ${OLD}`,
    replace: `${OLD}\n    createdFilesRef.current = [destUri];\n    setDraftPhoto(destUri);`,
  },
  { id: '編集：書く前に台帳から外さない', file: EDIT, find: 'createdFilesRef.current = [];\n        try {', replace: 'try {' },
  { id: '編集：失敗しても台帳へ戻さない', file: EDIT, find: 'createdFilesRef.current = pending;\n', replace: '' },
  { id: '編集：閉じた後の失敗で片付けない', file: EDIT, find: 'if (closedRef.current) void cleanupCreatedFiles();\n', replace: '' },
  { id: '編集：閉じた印を立てない', file: EDIT, find: 'closedRef.current = true;', replace: '' },
  { id: '編集：写真の書き込みの失敗を握って先へ進む', file: EDIT, find: '          throw err;\n', replace: '' },
  { id: '編集：保存の後の古い写真が使用中を確かめない', file: EDIT, find: AFTER_SAVE, replace: `if (photoChanged && previousPhotoUri) ${remove('previousPhotoUri')}` },
  { id: '編集：保存の後の古い写真を消さない', file: EDIT, find: AFTER_SAVE, replace: '' },
  { id: '編集：記録の削除の写真が使用中を確かめない', file: EDIT, find: RECORD, replace: `if (item.image_uri) ${remove('item.image_uri')}` },
  { id: '編集：記録の削除の写真を消さない', file: EDIT, find: RECORD, replace: '' },
  { id: '編集：閉じる時の片付けが関数の替わりで走る', file: EDIT, find: STABLE, replace: UNSTABLE },
  { id: '追加：片付けの関数の ref を替えない', file: ADD, find: REF_UPDATE, replace: '' },
  { id: '編集：片付けの関数の ref を替えない', file: EDIT, find: REF_UPDATE, replace: '' },
  { id: '追加：写真を選ぶ入口が同期の印を見ない', file: ADD, find: `async function pickPhoto() {\n    ${ENTRY}`, replace: 'async function pickPhoto() {\n    if (add.saving) return;' },
  { id: '追加：写真を撮る入口が同期の印を見ない', file: ADD, find: `async function takePhoto() {\n    ${ENTRY}`, replace: 'async function takePhoto() {\n    if (add.saving) return;' },
  { id: '追加：写真を削除する入口が同期の印を見ない', file: ADD, find: `async function deletePhoto() {\n    ${ENTRY}`, replace: 'async function deletePhoto() {\n    if (add.saving) return;' },
  { id: '編集：保存中の破棄を通す', file: EDIT, find: 'if (savingRef.current) return;\n    discardCountRef.current += 1;', replace: 'discardCountRef.current += 1;' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
