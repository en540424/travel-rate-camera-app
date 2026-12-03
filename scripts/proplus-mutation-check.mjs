/**
 * Pro+ の保存・削除・起動の守り（W-13 の検品の指摘 M-1〜M-4）の「変異テスト」。守りを1つずつ壊した版を作り、対応するテストが**落ちる**ことを確かめる
 * （落ちなければ、そのテストは守りを止めていない）。実行：`node scripts/proplus-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 変異を入れたファイルは、成功・失敗・中断のどれでも元の中身へ戻す（戻した後に中身が同じかも確かめる）。git は使わない。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = 'src/lib/proplus';
const ENGINE = `${T}/proplus-engine-core.ts`;
const STORAGE = `${T}/proplus-storage-core.ts`;
const HOOK = 'src/hooks/use-proplus.ts';
const STORE = 'src/stores/proplus-store.ts';
const ACTIONS = `${T}/proplus-store-actions-core.ts`;
const BOOT = `${T}/proplus-boot-core.ts`;
const ATTF = `${T}/attachment-files.ts`;
const NATIVE = `${T}/proplus-storage.ts`;
const SETTLE = `${T}/proplus-save-settle.test.mjs`;
const DELETE = `${T}/proplus-delete-safety.test.mjs`;
const BOOTT = `${T}/proplus-boot-core.test.mjs`;

/** @type {{ id: string, file: string, find: string, replace: string, tests: string[] }[]} */
const MUTANTS = [
  // M-1
  { id: 'M1-a 保存が投げたら必ず失敗として戻す（確かめない）', file: ENGINE, find: "const settled = await settleProPlusSave(io, layout, prev, next);", replace: "const settled: 'prev' | 'new' | 'unknown' = 'prev';", tests: [SETTLE] },
  { id: 'M1-b 保存が投げたら必ず成功として扱う', file: ENGINE, find: "const settled = await settleProPlusSave(io, layout, prev, next);", replace: "const settled: 'prev' | 'new' | 'unknown' = 'new';", tests: [SETTLE] },
  { id: 'M1-c 確かめられない時も前の状態として戻す（書き込みを止めない）', file: ENGINE, find: "else if (settled === 'unknown') outcome = 'unknown';", replace: "else if (settled === 'unknown') outcome = 'save_failed';", tests: [SETTLE] },
  { id: 'M1-d 結果が分からない時も添付のファイルを消す', file: ENGINE, find: "if (saved !== 'unknown') await removeAttachmentFile(io, layout, relPath);", replace: "await removeAttachmentFile(io, layout, relPath);", tests: [SETTLE] },
  { id: 'M1-e 結果が分からない間も書き込みを通す', file: ENGINE, find: "state.deleteIncomplete || state.saveUnknown || ls.status === 'loading'", replace: "state.deleteIncomplete || ls.status === 'loading'", tests: [SETTLE] },
  { id: 'M1-f 確かめが前の状態と新しい状態を取り違える', file: STORAGE, find: "if (disk === stateFingerprint(next)) return 'new';", replace: "if (disk === stateFingerprint(prev)) return 'new';", tests: [SETTLE] },
  { id: 'M1-g 本体が壊れていても一時を消す', file: STORAGE, find: "if (r.status === 'ok' && r.source === 'v2') {", replace: "if (true) {", tests: [SETTLE] },
  // M-2
  { id: 'M2 掃除が出所を見ない', file: ENGINE, find: " || state.source !== 'v2') return { ran: false, removed: [] };", replace: ") return { ran: false, removed: [] };", tests: [SETTLE] },
  { id: 'M2-h フックの掃除の判定が出所を見ない', file: BOOT, find: "return input.loadStatus === 'ok' && input.source === 'v2';", replace: "return input.loadStatus === 'ok';", tests: [BOOTT] },
  // M-3
  { id: 'M3a 印の書き込みが失敗しても確かめない（通常に戻す）', file: STORAGE, find: "return parseDeleteMarker(await kv.get(PROPLUS_KV_KEYS.deletePending)) === null ? 'not_written' : 'unsettled';", replace: "return 'not_written';", tests: [DELETE] },
  { id: 'M3a 印を消し直さない', file: STORAGE, find: "    await kv.remove(PROPLUS_KV_KEYS.deletePending);\n  } catch {\n    // 消せなくても、読み直して確かめる", replace: "    // (mutant) 消し直さない\n  } catch {\n    // 消せなくても、読み直して確かめる", tests: [DELETE] },
  { id: 'M3a 前の印があっても消す', file: STORAGE, find: "if (hadMarker) return 'unsettled';", replace: "", tests: [DELETE] },
  { id: 'M3b 印の読み取りの例外を「印なし」にする', file: STORAGE, find: "  } catch {\n    return 'unreadable';\n  }\n}\n\n/** v1・v2 の6つ", replace: "  } catch {\n    return 'none';\n  }\n}\n\n/** v1・v2 の6つ", tests: [DELETE] },
  { id: 'S4 新しい版のファイルがあっても続きを流す', file: STORAGE, find: "if (scan === 'newer') return 'newer_version';", replace: "", tests: [DELETE] },
  { id: 'S11 空文字の startedAt も印とみなす', file: STORAGE, find: "if (typeof at === 'string' && at.trim() !== '' && Number.isFinite(Date.parse(at))) return { startedAt: at };", replace: "if (typeof at === 'string') return { startedAt: at };", tests: [DELETE] },
  // M-4
  { id: 'H1 ProPlusBoot の読み込みからフラグの条件を外す', file: HOOK, find: "if (shouldLoadProPlusOnBoot({ flagEnabled: FLAGS.flagEnabled })) void load().catch(() => undefined);", replace: "void load().catch(() => undefined);", tests: [BOOTT] },
  { id: 'H1-b フラグの判定関数が常に真', file: BOOT, find: "return input.flagEnabled === true;", replace: "return true;", tests: [BOOTT] },
  { id: 'H5 store が確認の引数を渡さず常に { confirmed: true }（store の直書き）', file: STORE, find: "...makeProPlusActions(engine),", replace: "...makeProPlusActions(engine),\n    deleteAllData: () => engine.deleteAll({ confirmed: true }),", tests: [DELETE] },
  { id: 'H5-b 配線が常に { confirmed: true }', file: ACTIONS, find: "deleteAllData: (confirm: { confirmed: true }) => engine.deleteAll(confirm),", replace: "deleteAllData: (_confirm: { confirmed: true }) => engine.deleteAll({ confirmed: true }),", tests: [DELETE] },
  { id: 'H6 削除の行を常に出す', file: HOOK, find: "return { visible: row.visible, run };", replace: "return { visible: true, run };", tests: [BOOTT] },
  { id: 'H6-b 行の判定が生きた行しか見ない（S-1）', file: BOOT, find: "const hasSomething = input.hasLiveData || loadStatus.status === 'blocked' || input.filesPresent || input.deleteIncomplete;", replace: "const hasSomething = input.hasLiveData || loadStatus.status === 'blocked';", tests: [BOOTT] },
  { id: 'D6 isSafeAttachmentsDir を外す', file: STORAGE, find: "if (isSafeAttachmentsDir(layout)) await io.remove(layout.attachmentsDir);", replace: "await io.remove(layout.attachmentsDir);", tests: [DELETE] },
  // S
  { id: 'S2 失敗の文を1つにまとめる', file: BOOT, find: "      return 'proplus.dataDelete.notStarted';", replace: "      return 'proplus.dataDelete.failed';", tests: [BOOTT] },
  { id: 'S3 deleteAll を画面から呼べる（hook が engine の削除を直接 import）', file: HOOK, find: "import { resolveProPlusAccess }", replace: "import { runProPlusDeleteSteps } from '@/lib/proplus/proplus-storage-core';\nvoid runProPlusDeleteSteps;\nimport { resolveProPlusAccess }", tests: [DELETE] },
  { id: 'S5 read_error の呼び直しを許さない', file: ENGINE, find: "const reload = state.status === 'blocked' && state.blockedReason === 'read_error';", replace: "const reload = false;", tests: [BOOTT] },
  { id: 'S5-b 読み直しの間に status を loading にする（書き込みは止まるが入口が揺れる）', file: ENGINE, find: "      if (state.status === 'idle') set({ status: 'loading' });", replace: "      set({ status: 'loading' });", tests: [BOOTT] },
  { id: 'S6 更新日時 0 を有効とみなす', file: STORAGE, find: "Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null", replace: "Number.isFinite(seconds) ? seconds * 1000 : null", tests: [SETTLE] },
  { id: 'S6-b 実体が modificationTimeToMs を通さない', file: NATIVE, find: "modifiedAtMs: modificationTimeToMs(info.modificationTime),", replace: "modifiedAtMs: typeof info.modificationTime === 'number' ? info.modificationTime * 1000 : null,", tests: [`${T}/proplus-engine-core.test.mjs`] },
  { id: 'S9 移動が成功したのに例外でも失敗にする', file: ATTF, find: "if (!(await placedFileMatches(io, abs, byteSize))) {", replace: "if (true) {", tests: [SETTLE] },
];

const only = process.argv[2];
let survived = 0;
for (const m of MUTANTS) {
  if (only && !m.id.startsWith(only)) continue;
  const p = path.join(ROOT, m.file);
  const orig = fs.readFileSync(p, 'utf8');
  const eol = orig.includes('\r\n') ? '\r\n' : '\n'; // 改行の形をファイルに合わせる
  const find = m.find.replace(/\n/g, eol);
  const replace = m.replace.replace(/\n/g, eol);
  if (orig.split(find).length !== 2) {
    console.log(`ERROR  ${m.id}: 変異の元の文字列が1か所に決まらない（${orig.split(find).length - 1}）`);
    survived++;
    continue;
  }
  let failed = false;
  try {
    fs.writeFileSync(p, orig.replace(find, () => replace));
    const r = spawnSync(process.execPath, ['--test', ...m.tests], { cwd: ROOT, encoding: 'utf8' });
    failed = r.status !== 0;
  } finally {
    fs.writeFileSync(p, orig);
  }
  if (fs.readFileSync(p, 'utf8') !== orig) throw new Error(`restore failed: ${m.file}`);
  if (!failed) survived++;
  console.log(`${failed ? 'killed ' : 'SURVIVED'} ${m.id}`);
}
console.log(`\n変異 ${MUTANTS.length} 件・生き残り ${survived} 件`);
process.exit(survived === 0 ? 0 : 1);
