/**
 * Pro+ の保存・削除・起動の守り（W-13 の検品の指摘 M-1〜M-4）の「変異テスト」。守りを1つずつ壊した版を作り、対応するテストが**落ちる**ことを確かめる
 * （落ちなければ、そのテストは守りを止めていない）。実行：`node scripts/proplus-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 変異を入れたファイルは、成功・失敗・中断のどれでも元の中身へ戻す（戻した後に中身が同じかも確かめる）。git は使わない。
 *   M24        id の先頭で絞る    ／ 3 12   番号（1 から）を指定    ／ --check   `find` が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { guardCli, refuse } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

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
const GATE = `${T}/proplus-state-gate.test.mjs`;
// W-16a の検品の書き換え M24〜M27・静的な検査の抜け道（M01〜M16）の変異
const FLOW = `${T}/screen-flow-core.ts`;
const FLOWT = `${T}/screen-flow-core.test.mjs`;
const FHOOK = 'src/hooks/use-apply-flow.ts';
const STATIC = `${T}/proplus-static-sources.mjs`;
const STATICT = `${T}/proplus-screens-static.test.mjs`;
// 単位3：予定・場所の編集の画面（流れの型へ）の変異
const U3C = `${T}/edit-screen-common-core.ts`;
const U3E = `${T}/events-screen-core.ts`;
const U3EO = `${T}/events-ops-core.ts`;
const U3P = `${T}/places-screen-core.ts`;
const U3PO = `${T}/places-ops-core.ts`;
const U3EDIT = 'src/app/proplus/event-edit.tsx';
const U3PEDIT = 'src/app/proplus/place-edit.tsx';
const U3ET = `${T}/events-screen-core.test.mjs`;
const U3PT = `${T}/places-screen-core.test.mjs`;
const U3AT = `${T}/attachments-screen-core.test.mjs`;
const ENTRYT = `${T}/proplus-entry.test.mjs`;
const GX18G3B = 'src/utils/format-g3b.test.mjs';

// W-18 横断検索（PP-08）の変異
const SEARCHC = `${T}/proplus-search-core.ts`;
const SCOREC = `${T}/search-screen-core.ts`;
const SEARCHT = `${T}/proplus-search-core.test.mjs`;
const SCORET = `${T}/search-screen-core.test.mjs`;
const HISTC = 'src/db/queries/history-search.ts';
const HISTT = 'src/db/queries/history-search.test.mjs';
const SEARCHS = 'src/app/proplus/search.tsx';
const HISTH = 'src/hooks/use-history-memo-search.ts';
const SEARCHV = 'src/hooks/use-search-view.ts';

// 独立検品（リマインダーの画面・共通の型の直し）の指摘 A〜D：使用中の旅行の読み込み・hook の本文の固定・リマインダーの試験の穴
const ABOOT = `${T}/active-trip-boot-core.ts`;
const ABOOTT = `${T}/active-trip-boot-core.test.mjs`;
const BOOTHOOK = 'src/hooks/use-trip-boot.ts';
const READER = 'src/hooks/use-active-trip-reader.native.ts';
const READERWEB = 'src/hooks/use-active-trip-reader.ts';
const GATE_C = 'src/components/proplus/proplus-trip-gate.tsx';
const PLAYOUT = 'src/app/proplus/_layout.tsx';
const FREEZE = `${T}/hook-freeze.mjs`;
const REMC = `${T}/reminders-screen-core.ts`;
const REMOPS = `${T}/reminders-ops-core.ts`;
const REMEDIT = 'src/app/proplus/reminders-edit.tsx';
const REMV = `${T}/reminders-screen-view.test.mjs`;
const TNC = `${T}/trip-names-core.ts`;
const TNH = 'src/hooks/use-all-trip-names.ts';
const TNT = `${T}/trip-names-core.test.mjs`;
// 独立検品 F（横断検索の検品）：記録のメモの hook の db・上限の並び・許可リスト・正規化の癖・見出しの件数
const ASTRULES = `${T}/static-ast-rules.mjs`;
const HISTHW = 'src/hooks/use-history-memo-search.web.ts';
// H-X25（5-A）：終了した旅行のリマインダーは鳴らさない（endedTripIds）
const NOTIF = `${T}/proplus-notifications-core.ts`;
const NOTIFT = `${T}/proplus-notifications-core.test.mjs`;
const PROJC = `${T}/proplus-projection-core.ts`;
const PROJT = `${T}/proplus-projection-core.test.mjs`;
const APPLEC = `${T}/apple-projection-core.ts`;
const APPLET = `${T}/apple-projection-core.test.mjs`;
const ENDEDT = `${T}/proplus-ended-trip-reminders.test.mjs`;
const REMSCREEN = 'src/app/proplus/reminders.tsx';
const TRREAD = 'src/hooks/use-trip-reader.native.ts';
const TRREADWEB = 'src/hooks/use-trip-reader.ts';

// H-X28（3-A）：進行中の旅行が無い時の Pro+ の案内と道（no-trip-guide）
const NTG = `${T}/no-trip-guide-core.ts`;
const NTGT = `${T}/no-trip-guide-core.test.mjs`;
const NTGC = 'src/components/proplus/no-trip-guide.tsx';
const PHOME = 'src/app/proplus/index.tsx';
const NOTESS = 'src/app/proplus/notes.tsx';
const ATTSCREEN = 'src/app/proplus/attachments.tsx';
const SCHEDS = 'src/app/proplus/schedule.tsx';
const LISTSEDIT = 'src/app/proplus/lists-edit.tsx';
const NOTESC = `${T}/notes-screen-core.ts`;
const LISTSC = `${T}/lists-screen-core.ts`;
const ATTC = `${T}/attachments-screen-core.ts`;
const NOTESV = `${T}/notes-screen-view.test.mjs`;
const DICTJA = 'src/i18n/dict/ja.ts';
const DICTEN = 'src/i18n/dict/en.ts';
const DICTDE = 'src/i18n/dict/de.ts';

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
  { id: 'S5-b 読み直しの間に status を loading にする（書き込みは止まるが入口が揺れる）', file: ENGINE, find: "      if (state.status === 'idle') set({ status: 'loading' });\n      else if ((!reload && !state.saveUnknown) || reloading) return;", replace: "      const wasIdle = state.status === 'idle';\n      if (!wasIdle && ((!reload && !state.saveUnknown) || reloading)) return;\n      set({ status: 'loading' });", tests: [BOOTT] },
  { id: 'S6 更新日時 0 を有効とみなす', file: STORAGE, find: "Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null", replace: "Number.isFinite(seconds) ? seconds * 1000 : null", tests: [SETTLE] },
  { id: 'S6-b 実体が modificationTimeToMs を通さない', file: NATIVE, find: "modifiedAtMs: modificationTimeToMs(info.modificationTime),", replace: "modifiedAtMs: typeof info.modificationTime === 'number' ? info.modificationTime * 1000 : null,", tests: [`${T}/proplus-engine-core.test.mjs`] },
  { id: 'S9 移動が成功したのに例外でも失敗にする', file: ATTF, find: "if (!(await placedFileMatches(io, abs, byteSize))) {", replace: "if (true) {", tests: [SETTLE] },
  // 第2.4版（再検品の N-1〜N-4・upsell）
  { id: 'N1 Watch の取り込みが saveUnknown を見ない', file: ENGINE, find: "if (state.deleteIncomplete || state.saveUnknown || !canDrainWatchOps(state.access, state.loadStatus)) return { drained: false as const };", replace: "if (state.deleteIncomplete || !canDrainWatchOps(state.access, state.loadStatus)) return { drained: false as const };", tests: [GATE] },
  { id: 'N1-b Watch の取り込みが deleteIncomplete を見ない', file: ENGINE, find: "if (state.deleteIncomplete || state.saveUnknown || !canDrainWatchOps(state.access, state.loadStatus)) return { drained: false as const };", replace: "if (state.saveUnknown || !canDrainWatchOps(state.access, state.loadStatus)) return { drained: false as const };", tests: [GATE] },
  { id: 'N1-c 通知の計画に生の読み込みの状態を渡す（saveUnknown でも同期し直す）', file: ENGINE, find: "return planNotifications({ state: state.data, access: state.access, loadStatus: effectiveLoadStatus(),", replace: "return planNotifications({ state: state.data, access: state.access, loadStatus: state.loadStatus,", tests: [GATE] },
  { id: 'N1-d 射影の計画に生の読み込みの状態を渡す', file: ENGINE, find: "return buildWidgetSnapshot({ state: state.data, access: state.access, loadStatus: effectiveLoadStatus(),", replace: "return buildWidgetSnapshot({ state: state.data, access: state.access, loadStatus: state.loadStatus,", tests: [GATE] },
  { id: 'N1-e saveUnknown だけを信用できない状態にする（削除の途中を含めない）', file: ENGINE, find: "return state.deleteIncomplete || state.saveUnknown ? LOAD_BLOCKED.read_error : state.loadStatus;", replace: "return state.saveUnknown ? LOAD_BLOCKED.read_error : state.loadStatus;", tests: [GATE] },
  { id: 'N2 画面を開いた時に saveUnknown を読み直さない', file: BOOT, find: "|| (input.saveUnknown === true && input.status === 'ready');", replace: ";", tests: [GATE] },
  { id: 'N2-b hook が saveUnknown を判定に渡さない', file: HOOK, find: "shouldLoadOnScreenOpen({ flagEnabled: FLAGS.flagEnabled, status, blockedReason, saveUnknown })", replace: "shouldLoadOnScreenOpen({ flagEnabled: FLAGS.flagEnabled, status, blockedReason })", tests: [BOOTT] },
  { id: 'N3 確認つきの削除が新しい版の検査をしない', file: ENGINE, find: "if ((await scanForNewerVersionFile(io, layout)) === 'newer') return { ok: false, reason: 'newer_version' }; // 何も書かない・消さない", replace: "", tests: [GATE] },
  { id: 'N3-b 新しい版の検査が印を書いた後（先の検査は外す）', file: ENGINE, find: "        if ((await scanForNewerVersionFile(io, layout)) === 'newer') return { ok: false, reason: 'newer_version' }; // 何も書かない・消さない\n        const marker = await writeDeleteMarker(deleteDeps());", replace: "        const marker = await writeDeleteMarker(deleteDeps());\n        if ((await scanForNewerVersionFile(io, layout)) === 'newer') return { ok: false, reason: 'newer_version' };", tests: [GATE] },
  { id: 'U1 upsell の削除を通さない（engine）', file: BOOT, find: "return access === 'upsell' && residual && canDeleteAllProPlusData('read_only', loadStatus);", replace: "return false;", tests: [GATE, BOOTT] },
  { id: 'U2 upsell を残っているファイルが無くても通す', file: BOOT, find: "return access === 'upsell' && residual && canDeleteAllProPlusData('read_only', loadStatus);", replace: "return access === 'upsell' && canDeleteAllProPlusData('read_only', loadStatus);", tests: [GATE, BOOTT] },
  { id: 'U3 hidden でもファイルが残っていれば通す', file: BOOT, find: "return access === 'upsell' && residual && canDeleteAllProPlusData('read_only', loadStatus);", replace: "return (access === 'upsell' || access === 'hidden') && residual && canDeleteAllProPlusData('read_only', loadStatus);", tests: [GATE, BOOTT] },
  { id: 'U4 削除の行：upsell を出さない', file: BOOT, find: "|| (access === 'upsell' && deletable));", replace: ");", tests: [GATE, BOOTT] },
  { id: 'U5 削除の行：upsell は読み込みの状態を見ずファイルが残っていれば出す（新しい版でも出す）', file: BOOT, find: "|| (access === 'upsell' && deletable));", replace: "|| (access === 'upsell' && input.filesPresent));", tests: [GATE, BOOTT] },
  { id: 'X7 確かめ：6つとも無い（empty）を「前の状態」と決めつける', file: STORAGE, find: "    const disk = stateFingerprint(r.state);", replace: "    if (r.status === 'empty') return 'prev';\n    const disk = stateFingerprint(r.state);", tests: [GATE] },
  { id: 'X19 印の書き込み：前の印の読み取りの例外を「前の印なし」にする', file: STORAGE, find: "  } catch {\n    hadMarker = true;\n  }", replace: "  } catch {\n    hadMarker = false;\n  }", tests: [GATE] },
  // ── 操作の流れの判断（純粋関数。W-16a の検品 M24〜M27）──
  { id: 'M24 成功で常に離れる（leaveOnSuccess を true に固定）', file: FLOW, find: "leaveOnSuccess: opts.leaveOnSuccess === true,", replace: "leaveOnSuccess: true,", tests: [FLOWT] },
  { id: 'M24b leaveOnSuccess を省いても離れる', file: FLOW, find: "leaveOnSuccess: opts.leaveOnSuccess === true,", replace: "leaveOnSuccess: opts.leaveOnSuccess !== false,", tests: [FLOWT] },
  { id: 'M24c 成功しても離れない（leaveOnSuccess を false に固定）', file: FLOW, find: "leaveOnSuccess: opts.leaveOnSuccess === true,", replace: "leaveOnSuccess: false,", tests: [FLOWT] },
  { id: 'M25 戻る動きが常に back（直接開かれた画面で戻り先が無い）', file: FLOW, find: "  if (t.getStackIndex() === 0) t.replace(t.getFallback());\n  else t.back();", replace: "  t.back();", tests: [FLOWT] },
  { id: 'M25b 戻る動きが常に fallback へ置き換え', file: FLOW, find: "  if (t.getStackIndex() === 0) t.replace(t.getFallback());\n  else t.back();", replace: "  t.replace(t.getFallback());", tests: [FLOWT] },
  { id: 'M25c 戻り先の位置の判定を 1 にする', file: FLOW, find: "if (t.getStackIndex() === 0) t.replace", replace: "if (t.getStackIndex() === 1) t.replace", tests: [FLOWT] },
  { id: 'M25d 離れる動きが位置を見ず back（opts → onLeave）', file: FLOW, find: "onLeave: () => leaveFlow(tools),", replace: "onLeave: () => tools.back(),", tests: [FLOWT] },
  { id: 'M25e 前面に来た時の戻る動きが位置を見ず back', file: FLOW, find: "    leave: () => leaveFlow(tools),\n    release:", replace: "    leave: () => tools.back(),\n    release:", tests: [FLOWT] },
  { id: 'M26 戻れない時に門を戻さない', file: FLOW, find: "      tools.gate.exit();\n      tools.setBusy(false);", replace: "      tools.setBusy(false);", tests: [FLOWT] },
  { id: 'M26b 戻れない時に忙しい印を戻さない', file: FLOW, find: "      tools.setBusy(false);\n      tools.setDeleting(false);\n    },", replace: "      tools.setDeleting(false);\n    },", tests: [FLOWT] },
  { id: 'M26c 戻れない時に削除中の印を戻さない', file: FLOW, find: "      tools.setBusy(false);\n      tools.setDeleting(false);\n    },", replace: "      tools.setBusy(false);\n    },", tests: [FLOWT] },
  { id: 'M27 旅行の確かめが常に通る', file: FLOW, find: "return (await readTrips()).some((trip) => trip.id === tripId);", replace: "return (await readTrips()).some((trip) => trip.id === tripId) || true;", tests: [FLOWT] },
  { id: 'M27b 旅行の確かめが常に落ちる', file: FLOW, find: "return (await readTrips()).some((trip) => trip.id === tripId);", replace: "return (await readTrips()).some((trip) => trip.id === tripId) && false;", tests: [FLOWT] },
  { id: 'M27c アーカイブ済みの旅行を「無い」と扱う', file: FLOW, find: "return (await readTrips()).some((trip) => trip.id === tripId);", replace: "return (await readTrips()).some((trip) => trip.id === tripId && (trip as { archived_at?: string | null }).archived_at == null);", tests: [FLOWT] },
  { id: 'M27d 旅行の確かめをしない（requireTripId を見ない）', file: FLOW, find: "precheck: tripId === null ? undefined : () => tripStillExists(tripId, tools.readTrips),", replace: "precheck: undefined,", tests: [FLOWT] },
  { id: 'M27e 旅行の確かめを常にする（null でも）', file: FLOW, find: "precheck: tripId === null ? undefined : () => tripStillExists(tripId, tools.readTrips),", replace: "precheck: () => tripStillExists(tripId ?? 0, tools.readTrips),", tests: [FLOWT] },
  { id: 'M28 削除中の印を常に立てる（intent を見ない）', file: FLOW, find: "const deleting = opts.intent === 'delete';", replace: "const deleting = true;", tests: [FLOWT] },
  { id: 'M28b 削除中の印を外さない', file: FLOW, find: "onStay: deleting ? () => tools.setDeleting(false) : undefined,", replace: "onStay: undefined,", tests: [FLOWT] },
  { id: 'M28c 削除中の印を立てない', file: FLOW, find: "onStart: deleting ? () => tools.setDeleting(true) : undefined,", replace: "onStart: undefined,", tests: [FLOWT] },
  { id: 'M29 前面かの確かめが常に真', file: FLOW, find: "isFocused: tools.isFocused,", replace: "isFocused: () => true,", tests: [FLOWT] },
  { id: 'M30 「旅行が見つかりません」の文を一般の失敗の文にする', file: FLOW, find: "unavailableError: tools.unavailableError,", replace: "unavailableError: tools.fallbackError,", tests: [FLOWT] },
  { id: 'M31 失敗の理由を画面へ渡さない', file: FLOW, find: "onErrors: tools.setErrors,", replace: "onErrors: () => undefined,", tests: [FLOWT] },
  { id: 'M32 忙しい印を画面へ渡さない', file: FLOW, find: "onBusy: tools.setBusy,", replace: "onBusy: () => undefined,", tests: [FLOWT] },
  { id: 'M33 一般の失敗の文を渡さない', file: FLOW, find: "fallbackError: tools.fallbackError,", replace: "fallbackError: '',", tests: [FLOWT] },
  // ── hook（構造の検査。判断を hook へ戻す・結線を変える書き換え）──
  { id: 'H-M24 hook で leaveOnSuccess を true に固定する', file: FHOOK, find: "buildApplyFlowDeps(tools(), () => apply(op), opts)", replace: "buildApplyFlowDeps(tools(), () => apply(op), { ...opts, leaveOnSuccess: true })", tests: [STATICT] },
  { id: 'H-M25 hook の戻る動きを常に router.back() にする', file: FHOOK, find: "replace: (href) => router.replace(href),", replace: "replace: () => router.back(),", tests: [STATICT] },
  { id: 'H-M25b hook の戻れるかの位置を固定する', file: FHOOK, find: "getStackIndex: () => navigation.getState()?.index,", replace: "getStackIndex: () => 1,", tests: [STATICT] },
  { id: 'H-M26 hook の後始末から純粋関数を外す', file: FHOOK, find: "resumeDeferredLeave(tools());", replace: "deferral.current.resume({ leave: () => router.back(), release: () => undefined });", tests: [STATICT] },
  { id: 'H-M27 hook の旅行の読み取りを偽物にする', file: FHOOK, find: "readTrips: readAllTrips,", replace: "readTrips: async () => [{ id: 1 }],", tests: [STATICT] },
  { id: 'H-M27b hook の前面の確かめを常に真にする', file: FHOOK, find: "isFocused: () => navigation.isFocused(),", replace: "isFocused: () => navigation.isFocused() || true,", tests: [STATICT] },
  { id: 'H-M28 hook が useTrips を持ち込む（使用中の旅行を選ぶ副作用）', file: FHOOK, find: "import { useTripReader } from '@/hooks/use-trip-reader';", replace: "import { useTripReader } from '@/hooks/use-trip-reader';\nimport { useTrips } from '@/hooks/use-trips';\nvoid useTrips;", tests: [STATICT] },
  { id: 'H-M29 hook の戻り先の更新を外す（作り直した値を使えない）', file: FHOOK, find: "    fallback.current = args.fallback ?? '/proplus';", replace: "", tests: [STATICT] },
  // ── 静的な検査そのもの（M01〜M16 の抜け道を塞ぐ規則を1つずつ壊す）──
  { id: 'S-M05 import の別名の規則を外す', file: STATIC, find: "if (GUARDED_IMPORT.test(m[2]) && /\\bas\\b/.test(m[1])) add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'S-M15 setDraft を数える規則を外す', file: STATIC, find: "if (setDraftAll !== setDraftDecl + setDraftViaCore) add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'S-M01 flow.run を囲む処理の範囲を一番内側だけにする', file: STATIC, find: "const handlers = chain.length > 1 ? chain.slice(0, -1) : chain;", replace: "const handlers = chain.slice(0, 1);", tests: [STATICT] },
  { id: 'S-M01b flow.run を囲む処理の範囲を部品の本体まで広げる（正しい画面が落ちる）', file: STATIC, find: "const handlers = chain.length > 1 ? chain.slice(0, -1) : chain;", replace: "const handlers = chain;", tests: [STATICT] },
  { id: 'S-M13 状態を決める関数へ渡す値の規則（値を渡す形）を外す', file: STATIC, find: "for (const m of body.matchAll(/\\b(access|saveUnknown|deleteIncomplete|loadStatus)\\s*:/g)) add(", replace: "for (const m of body.matchAll(/\\b(access)\\s*:/g)) add(", tests: [STATICT] },
  { id: 'S-M14 省略形の検査を外す（別の変数へ移した値）', file: STATIC, find: "if (!('{,'.includes(before) && ',}'.includes(after))) add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'S-M09 フォームへ渡す旅行の規則を外す', file: STATIC, find: "if (!/^\\s*(?:state\\.tripId|openedTripId)\\s*$/.test(m[1])) add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'S-M10 状態を決める関数の旅行の規則を外す', file: STATIC, find: "if (x[1].trim() !== 'openedTripId') add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'S-M12 toTripId の規則を外す', file: STATIC, find: "if (m[1].trim() !== 'tripId') add('tripPin', m[0]);", replace: "", tests: [STATICT] },
  { id: 'S-pin pinOpenedTripId を使う規則を外す', file: STATIC, find: "if (!usesPin) add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'S-hook hook の構造の検査から結線を外す', file: STATIC, find: "for (const [name, expected] of WIRING) if (!text.includes(expected)) add(", replace: "for (const [name, expected] of WIRING) if (false) add(", tests: [STATICT] },
  { id: 'S-hook2 hook の構造の検査から分岐を外す', file: STATIC, find: "else if (k !== ts.SyntaxKind.EqualsToken) add('branch', n.getText(sf));", replace: "", tests: [STATICT] },
  // ── W-18 横断検索（PP-08）：検索の本体・記録のメモの検索・画面の判断・読むだけの画面の規則 ──
  { id: 'W18-01 NFKC の正規化を外す（小文字だけ）', file: SEARCHC, find: "return s.normalize('NFKC').toLowerCase().replace(", replace: "return s.toLowerCase().replace(", tests: [SEARCHT, SCORET, HISTT] },
  { id: 'W18-02 小文字にしない（NFKC だけ）', file: SEARCHC, find: "return s.normalize('NFKC').toLowerCase().replace(/\\u03C2/g, '\\u03C3').replace(/i\\u0307/g, 'i');", replace: "return s.normalize('NFKC');", tests: [SEARCHT, SCORET, HISTT] },
  { id: 'W18-03 片方だけ正規化する（対象の文字は正規化せず、語だけ）', file: SEARCHC, find: "normalizeForSearch(f).includes(needle))", replace: 'f.includes(needle))', tests: [SEARCHT, SCORET] },
  { id: 'W18-04 片方だけ正規化する（語は正規化せず、対象の文字だけ）', file: SEARCHC, find: "return normalizeForSearch(typeof query === 'string' ? query : '').trim();", replace: "return (typeof query === 'string' ? query : '').trim();", tests: [SEARCHT, SCORET, HISTT] },
  { id: 'W18-05 上限（各 50 件）を外す', file: SEARCHC, find: 'const items = hits.slice(0, PROPLUS_LIMITS.searchPerKindMax);', replace: 'const items = hits;', tests: [SEARCHT, SCORET] },
  { id: 'W18-06 削除済みを出す', file: SEARCHC, find: '.filter((r) => r.deletedAt === null)', replace: '.filter(() => true)', tests: [SEARCHT, SCORET] },
  { id: 'W18-07 LIKE の逃がしを外す（escapeLike が何もしない）', file: HISTC, find: 'return s.replace(/[\\\\%_]/g, (c) => `\\\\${c}`);', replace: 'return s;', tests: [HISTT] },
  { id: 'W18-08 ESCAPE 句を外す', file: HISTC, find: "memo LIKE ? ESCAPE '\\\\' AND", replace: 'memo LIKE ? AND', tests: [HISTT] },
  { id: 'W18-09 ASCII の外のメモを読まない（日本語のメモが探せない）', file: HISTC, find: 'const otherRows = await db.getAllAsync<HistoryMemoHit>(HISTORY_MEMO_SCAN_SQL, HISTORY_MEMO_SCAN_MAX + 1);', replace: 'const otherRows: HistoryMemoHit[] = [];', tests: [HISTT] },
  { id: 'W18-10 JS の側の絞りを外す（読んだ行を全部返す）', file: HISTC, find: 'if (!normalizeForSearch(r.memo).includes(needle)) continue;', replace: '', tests: [HISTT] },
  { id: 'W18-11 記録のメモを正規化せずに比べる', file: HISTC, find: 'normalizeForSearch(r.memo).includes(needle)', replace: 'r.memo.toLowerCase().includes(needle)', tests: [HISTT] },
  { id: 'W18-12 「ほか」の有無を ちょうど上限でも真にする', file: HISTC, find: 'hasMore: hits.length > limit', replace: 'hasMore: hits.length >= limit', tests: [HISTT] },
  { id: 'W18-13 記録のメモの上限（limit 件）を外す', file: HISTC, find: 'rows: hits.slice(0, limit)', replace: 'rows: hits', tests: [HISTT] },
  { id: 'W18-14 読む件数の上限に達しても scanCapped を立てない', file: HISTC, find: 'const scanCapped = otherRowsRead.length > scanMax;', replace: 'const scanCapped = false;', tests: [HISTT] },
  { id: 'W18-15 空の語でも DB を読む', file: HISTC, find: "  const needle = searchNeedle(query);\n  if (needle === '') return { rows: [], hasMore: false, scanCapped: false };\n  const max", replace: '  const needle = searchNeedle(query);\n  const max', tests: [HISTT] },
  { id: 'W18-16 SQL の読む件数を limit + 1 から limit へ（「ほか」が分からない）', file: HISTC, find: '`%${escapeLike(needle)}%`, max + 1)', replace: '`%${escapeLike(needle)}%`, max)', tests: [HISTT] },
  { id: 'W18-17 新しい順を古い順にする', file: HISTC, find: "const ORDER = 'ORDER BY created_at DESC, id DESC';", replace: "const ORDER = 'ORDER BY created_at ASC, id ASC';", tests: [HISTT] },
  { id: 'W18-18 upsell でも画面を出す（権限の確かめを外す）', file: SCOREC, find: "if (!proPlusCapability(i.access, 'search').view) return { kind: 'upsell' };", replace: '', tests: [SCORET] },
  { id: 'W18-19 read_only では検索できなくする（編集の権限を見る）', file: SCOREC, find: "proPlusCapability(i.access, 'search').view", replace: "proPlusCapability(i.access, 'search').edit", tests: [SCORET] },
  { id: 'W18-20 別の旅行の名前を出す（先頭の旅行の名前）', file: SCOREC, find: 'const trip = names.trips.find((x) => x.id === tripId);', replace: 'const trip = names.trips[0];', tests: [SCORET] },
  { id: 'W18-21 メモの行き先をリストの編集にする', file: SCOREC, find: "case 'notes': return { kind: 'route', pathname: '/proplus/notes-edit', params: { id: key } };", replace: "case 'notes': return { kind: 'route', pathname: '/proplus/lists-edit', params: { id: key } };", tests: [SCORET] },
  { id: 'W18-22 リマインダーの行き先をメモの編集にする', file: SCOREC, find: "case 'reminders': return { kind: 'route', pathname: '/proplus/reminders-edit', params: { id: key } };", replace: "case 'reminders': return { kind: 'route', pathname: '/proplus/notes-edit', params: { id: key } };", tests: [SCORET] },
  { id: 'W18-23 記録のメモの行き先に、記録でなく旅行の id を渡す', file: SCOREC, find: "target: searchTargetFor('history', h.id),", replace: "target: searchTargetFor('history', h.trip_id ?? 0),", tests: [SCORET] },
  { id: 'W18-24 遅れて届いた古い結果を捨てない（門が常に最新）', file: SCOREC, find: 'isLatest: (ticket) => ticket === current,', replace: 'isLatest: () => true,', tests: [SCORET] },
  { id: 'W18-25 今の語と違う語の結果を出す', file: SCOREC, find: "if (i.done === null || i.done.term !== i.term) return { status: 'loading' };", replace: "if (i.done === null) return { status: 'loading' };", tests: [SCORET] },
  { id: 'W18-26 空の語を消しても前の結果が残る（間引きの語をそのまま使う）', file: SCOREC, find: "return searchNeedle(typed) === '' ? '' : settled;", replace: 'return settled;', tests: [SCORET] },
  { id: 'W18-27 画面が ready でなくても記録のメモを読む', file: SCOREC, find: "return i.enabled && searchNeedle(i.term) !== '';", replace: "return searchNeedle(i.term) !== '';", tests: [SCORET] },
  { id: 'W18-28 抜粋の位置を、正規化した文字列の位置のまま使う', file: SCOREC, find: 'const startCp = Math.max(0, smallest((len) => len > at) - 1);', replace: 'const startCp = at;', tests: [SCORET] },
  { id: 'W18-29 1つの旅行だけを検索する（全部の旅行を横断しない）', file: SCOREC, find: 'const r = searchProPlus(i.state, i.term);', replace: 'const r = searchProPlus(i.state, i.term, { tripId: 1 });', tests: [SCORET] },
  { id: 'W18-30 日常の買い物の所属を出さない', file: SCOREC, find: "if (tripId === null) return kind === 'listItems' ? { kind: 'daily' } : { kind: 'none' };", replace: "if (tripId === null) return { kind: 'none' };", tests: [SCORET] },
  { id: 'W18-31 「ほか n 件」の数を返さない', file: SCOREC, find: "more: rest > 0 ? { kind: 'count', count: rest } : { kind: 'none' }", replace: "more: { kind: 'none' }", tests: [SCORET] },
  { id: 'W18-32 空の語を「語を入れてください」にせず検索する', file: SCOREC, find: "if (needle === '') return { kind: 'prompt' };", replace: '', tests: [SCORET] },
  { id: 'W18-33 画面：upsell でも旅行の名前を読む（ready を渡さない）', file: SEARCHS, find: 'const names = useAllTripNames(ready);', replace: 'const names = useAllTripNames(true);', tests: [STATICT] },
  { id: 'W18-34 画面：upsell でも記録のメモを読む（ready を渡さない）', file: SEARCHS, find: 'const history = useHistoryMemoSearch(term, ready);', replace: 'const history = useHistoryMemoSearch(term, true);', tests: [STATICT] },
  { id: 'W18-35 画面：行き先が無い種類（予定・場所・添付）も押せる行にする', file: SEARCHS, find: "onPress={row.target.kind === 'route' ? () => open(row) : undefined}", replace: 'onPress={() => open(row)}', tests: [STATICT] },
  { id: 'W18-36 hook：古い結果を捨てる確かめを外す', file: HISTH, find: 'if (g.isLatest(ticket)) setDone({ term, ok: true,', replace: 'if (true) setDone({ term, ok: true,', tests: [STATICT] },
  { id: 'W18-37 hook：ready でなくても検索の本体を走らせる', file: SEARCHV, find: '(ready ? buildSearchView({ state, term, names, history }) : null)', replace: '(buildSearchView({ state, term, names, history }))', tests: [STATICT] },
  { id: 'W18-38 静的な規則：読むだけの規則の flow を外す', file: STATIC, find: "for (const m of code.matchAll(/\\buseApplyFlow\\b|use-apply-flow|\\bflow\\.run\\b|\\bflow\\b\\s*=/g)) add('flow', m);", replace: '', tests: [STATICT] },
  { id: 'W18-39 静的な規則：読むだけの規則の import の許可リストを外す', file: STATIC, find: "return [...importAllowViolations(code, SEARCH_IMPORT_ALLOW[path] ?? {}, path), ...bannedIdentifierViolations(code, path)];", replace: "return [...bannedIdentifierViolations(code, path)];", tests: [STATICT] },
  { id: 'W18-40 hook：記録のメモの状態を memo しない（打つたびに検索の本体が全件を走査し直す）', file: HISTH, find: 'return useMemo(() => resolveHistorySearch({ enabled, term, done }), [enabled, term, done]);', replace: 'return resolveHistorySearch({ enabled, term, done });', tests: [STATICT] },
  // ── 指摘 A：使用中の旅行の読み込み（Pro+ の layout の門・読むだけ）──
  { id: 'A1 boot が既にある store を上書きする（最初の確かめを外す）', file: ABOOT, find: "    if (tools.getStored() !== null) return 'skipped';\n    const rows", replace: "    const rows", tests: [ABOOTT] },
  { id: 'A2 boot が読む間に決まった store を上書きする（読んだ後の確かめを外す）', file: ABOOT, find: "const plan = planBoot(tools.getStored(), rows);", replace: "const plan = planBoot(null, rows);", tests: [ABOOTT] },
  { id: 'A3 boot が使用中の旅行が無い時に先頭の旅行を勝手に選ぶ', file: ABOOT, find: "rows.find((r) => r.is_active === 1 && r.archived_at === null) ?? null", replace: "rows.find((r) => r.is_active === 1 && r.archived_at === null) ?? rows[0] ?? null", tests: [ABOOTT] },
  { id: 'A4 boot が is_active を見ず、アーカイブでない最初の旅行を選ぶ', file: ABOOT, find: "r.is_active === 1 && r.archived_at === null", replace: "r.archived_at === null", tests: [ABOOTT] },
  { id: 'A5 boot がアーカイブ済みの使用中の旅行も選ぶ', file: ABOOT, find: "r.is_active === 1 && r.archived_at === null", replace: "r.is_active === 1", tests: [ABOOTT] },
  { id: 'A6 boot が読み取りの失敗で止まる（握らず投げる）', file: ABOOT, find: "  } catch {\n    return 'failed';\n  }", replace: "  } catch (e) {\n    throw e;\n  }", tests: [ABOOTT] },
  { id: 'A7 boot が読み取りの失敗を「使用中の旅行が無い」にする', file: ABOOT, find: "  } catch {\n    return 'failed';\n  }", replace: "  } catch {\n    return 'none';\n  }", tests: [ABOOTT] },
  { id: 'A8 失敗の状態でも画面を出す（読めなかったを出さない）', file: ABOOT, find: "return outcome === 'failed' ? 'failed' : 'ready';", replace: "return 'ready';", tests: [ABOOTT] },
  { id: 'A9 使用中の旅行が無い時に読み込み中のまま止まる', file: ABOOT, find: "return outcome === 'failed' ? 'failed' : 'ready';", replace: "return outcome === 'failed' ? 'failed' : outcome === 'none' ? 'loading' : 'ready';", tests: [ABOOTT] },
  { id: 'A10 store にあっても最初は読み込み中にする（タブから来ても一瞬出る）', file: ABOOT, find: "return stored === null ? 'loading' : 'ready';", replace: "return 'loading';", tests: [ABOOTT] },
  { id: 'A11 store が空でも最初から画面を出す（読み込み中を出さず「旅行がありません」になる）', file: ABOOT, find: "return stored === null ? 'loading' : 'ready';", replace: "return 'ready';", tests: [ABOOTT] },
  { id: 'A12 読み込み中の間も画面を出す（「旅行がありません」と区別しない）', file: ABOOT, find: "  if (status === 'loading') return 'loading';", replace: "  if (status === 'loading') return 'content';", tests: [ABOOTT] },
  { id: 'A13 読めなかった時に読み込み中のまま止める', file: ABOOT, find: "return status === 'failed' ? 'failed' : 'content';", replace: "return status === 'failed' ? 'loading' : 'content';", tests: [ABOOTT] },
  { id: 'A14 見つけた旅行を store へ入れない', file: ABOOT, find: "    tools.setStored(plan.trip, plan.currency);\n    return 'set';", replace: "    return 'set';", tests: [ABOOTT] },
  { id: 'A-H1 boot の hook が通貨に、core の決めた値でなく旅行の別の欄を入れる', file: BOOTHOOK, find: "setSelectedCurrency(currency);", replace: "setSelectedCurrency(trip.target_currency);", tests: [STATICT] },
  // ── 単位 G：旅行を入れる時だけ、その旅行の通貨を組で入れる（入れない時は通貨に触れない）──
  { id: 'G1 hook：旅行だけ入れる（通貨を入れない。単位 G の前の版）', file: BOOTHOOK, find: "        useSettingsStore.getState().setSelectedCurrency(currency);\n", replace: "", tests: [STATICT] },
  { id: 'G2 hook：通貨だけ入れる（旅行を入れない）', file: BOOTHOOK, find: "        useTripStore.getState().setActiveTrip(trip);\n", replace: "", tests: [STATICT] },
  { id: 'G3 hook：順を逆にする（通貨を先に入れる）', file: BOOTHOOK, find: "        useTripStore.getState().setActiveTrip(trip);\n        useSettingsStore.getState().setSelectedCurrency(currency);\n", replace: "        useSettingsStore.getState().setSelectedCurrency(currency);\n        useTripStore.getState().setActiveTrip(trip);\n", tests: [STATICT] },
  { id: 'G4 hook：通貨に USD を固定で入れる', file: BOOTHOOK, find: "setSelectedCurrency(currency);", replace: "setSelectedCurrency('USD');", tests: [STATICT] },
  { id: 'G5 hook：旅行を入れない時（store を読む所）でも通貨を入れる', file: BOOTHOOK, find: "getStored: () => useTripStore.getState().activeTrip,", replace: "getStored: () => { useSettingsStore.getState().setSelectedCurrency('USD'); return useTripStore.getState().activeTrip; },", tests: [STATICT] },
  { id: 'G6 core：既に store にある時（skipped）でも旅行と通貨を入れ直す', file: ABOOT, find: "if (stored !== null) return { kind: 'skipped' };", replace: "if (stored !== null) return { kind: 'set', trip: stored, currency: stored.base_currency };", tests: [ABOOTT] },
  { id: 'G7 core：使用中の旅行が無い時（none）に USD を入れる', file: ABOOT, find: "    if (plan.kind !== 'set') return plan.kind;", replace: "    if (plan.kind === 'none') { tools.setStored(null as never, 'USD' as never); return 'none'; }\n    if (plan.kind !== 'set') return plan.kind;", tests: [ABOOTT] },
  { id: 'G8 core：別の旅行（先頭の行）の通貨を入れる', file: ABOOT, find: "return { kind: 'set', trip, currency: trip.base_currency };", replace: "return { kind: 'set', trip, currency: rows[0].base_currency };", tests: [ABOOTT, STATICT] },
  { id: 'G10 core：読み取りの失敗でも通貨を入れる', file: ABOOT, find: "  } catch {\n    return 'failed';\n  }", replace: "  } catch {\n    tools.setStored(null as never, 'USD' as never);\n    return 'failed';\n  }", tests: [ABOOTT] },
  { id: 'G11 core：通貨に、旅行の基準通貨でなく目的の通貨を入れる', file: ABOOT, find: "return { kind: 'set', trip, currency: trip.base_currency };", replace: "return { kind: 'set', trip, currency: (trip as never as { target_currency: string }).target_currency as never };", tests: [ABOOTT] },
  { id: 'G12 静的な規則：通貨の呼び出しの数（ちょうど1回）を見ない', file: ASTRULES, find: "if (calls !== 1) add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'A-H2 boot の hook が store の今の値を見ない（既にあっても上書き）', file: BOOTHOOK, find: "getStored: () => useTripStore.getState().activeTrip,", replace: "getStored: () => null,", tests: [STATICT] },
  { id: 'A-H3 boot の hook が読んだ旅行を全部使用中にして、先頭を選ばせる', file: BOOTHOOK, find: "readTrips: readActiveTrips,", replace: "readTrips: async () => (await readActiveTrips()).map((r) => ({ ...r, is_active: 1 as const })),", tests: [STATICT] },
  { id: 'A-H4 boot の hook が失敗でも ready にする', file: BOOTHOOK, find: "if (alive) setStatus(bootStatusOf(outcome));", replace: "if (alive) setStatus('ready');", tests: [STATICT] },
  { id: 'A-H5 boot の読み取りが旅行の表を書き換える（使用中の旅行を付け替える）', file: READER, find: "(): Promise<TripRow[]> => getActiveTrips(db), [db]);", replace: "(): Promise<TripRow[]> => getActiveTrips(db).then(async (r) => { if (r[0]) await setActiveTrip(db, r[0].id); return r; }), [db]);", tests: [STATICT] },
  { id: 'A-H6 boot の読み取りがアーカイブ済みも読む', file: READER, find: "getActiveTrips(db), [db]);", replace: "getAllTrips(db), [db]);", tests: [STATICT] },
  { id: 'A-H7 Web の読み取りが保存する', file: READERWEB, find: "const rows = parseWebTripRows(", replace: "localStorage.setItem('travelrate:trips', '[]');\n    const rows = parseWebTripRows(", tests: [STATICT] },
  { id: 'A-H8 門が読み込み中でも画面を出す', file: GATE_C, find: "if (view === 'content') return <>{children}</>;", replace: "if (view !== 'failed') return <>{children}</>;", tests: [STATICT] },
  { id: 'A-H9 門が読めなかった時にやり直しを出さない', file: GATE_C, find: "<PrimaryButton title={t('proplus.ui.tripLoadRetry')} onPress={retry} />", replace: "", tests: [STATICT] },
  { id: 'A-H10 layout が公開フラグの確かめを外す（偽の利用者の旅行の表も読む）', file: PLAYOUT, find: "  if (access === 'hidden') return <Redirect href=\"/\" />;\n  return (\n    <ProPlusTripGate>", replace: "  return (\n    <ProPlusTripGate>", tests: [STATICT] },
  { id: 'A-H11 layout 自身が boot の hook を、公開フラグの確かめより前に呼ぶ', file: PLAYOUT, find: "  const t = useT();\n  if (access === 'hidden')", replace: "  const t = useT();\n  useTripBoot();\n  if (access === 'hidden')", tests: [STATICT] },
  { id: 'A-H12 やり直しが読み直さない（世代を進めない）', file: BOOTHOOK, find: "setAttempt((n) => n + 1);", replace: "", tests: [STATICT] },
  // ── 指摘 B：hook の本文の固定（検品者の書き換え B1〜B4 と、すり替え）──
  { id: 'B-1 hook：setDeleting を何もしない包みにすり替える（削除の間 deleting が立たない）', file: FHOOK, find: "const [deleting, setDeleting] = useState(false);", replace: "const [deleting, setDeletingRaw] = useState(false);\n  const setDeleting = (_v: boolean): void => { void setDeletingRaw; };", tests: [STATICT] },
  { id: 'B-2 hook：setErrors を常に空にする包み（失敗の理由が画面に出ない）', file: FHOOK, find: "const [errors, setErrors] = useState<string[]>([]);", replace: "const [errors, setErrorsRaw] = useState<string[]>([]);\n  const setErrors = (_e: string[]): void => setErrorsRaw([]);", tests: [STATICT] },
  { id: 'B-3 hook：clearErrors が何もしない', file: FHOOK, find: "const clearErrors = useCallback((): void => setErrors([]), []);", replace: "const clearErrors = useCallback((): void => undefined, []);", tests: [STATICT] },
  { id: 'B-4 hook：setBusy が何もしない', file: FHOOK, find: "const [busy, setBusy] = useState(false);", replace: "const [busy, setBusyRaw] = useState(false);\n  const setBusy = (_b: boolean): void => { void setBusyRaw; };", tests: [STATICT] },
  { id: 'B-5 hook：readAllTrips を偽物にすり替える（旅行の確かめが常に通る）', file: FHOOK, find: "const { readAllTrips } = useTripReader();", replace: "const readAllTrips = async () => [{ id: 1, name: '' }];", tests: [STATICT] },
  { id: 'B-6 hook：readAllTrips を包んで1件足す', file: FHOOK, find: "const { readAllTrips } = useTripReader();", replace: "const { readAllTrips: realRead } = useTripReader();\n  const readAllTrips = async () => (await realRead()).concat([{ id: 1, name: '' }]);", tests: [STATICT] },
  { id: 'B-7 hook：navigation を作り直して前面の確かめを常に真にする', file: FHOOK, find: "const navigation = useNavigation();", replace: "const realNavigation = useNavigation();\n  const navigation = { isFocused: () => true, getState: () => realNavigation.getState() };", tests: [STATICT] },
  { id: 'B-8 hook：一般の失敗の文を空にする', file: FHOOK, find: "const fallbackError = t('proplus.error.saveFailed');", replace: "const fallbackError = '';", tests: [STATICT] },
  { id: 'B-9 hook：gate を偽物にする（二重の押下を止めない）', file: FHOOK, find: "const gate = useRef(createBusyGate());", replace: "const gate = useRef({ enter: () => true, exit: () => undefined });", tests: [STATICT] },
  { id: 'B-10 固定の検査：比べを外す', file: FREEZE, find: "if (actual[i] !== expected[i]) out.push(", replace: "if (false) out.push(", tests: [STATICT] },
  { id: 'B-11 固定の検査：文の数の差を見ない（足した・消した文を見落とす）', file: FREEZE, find: "const n = Math.max(actual.length, expected.length);", replace: "const n = Math.min(actual.length, expected.length);", tests: [STATICT] },
  { id: 'B-12 固定の検査：コメントを残して比べる', file: FREEZE, find: "removeComments: true", replace: "removeComments: false", tests: [STATICT] },
  { id: 'B-13 固定の検査：固定する hook の一覧から boot の hook を外す', file: FREEZE, find: "  'src/hooks/use-trip-boot.ts',\n", replace: "", tests: [STATICT] },
  // ── 指摘 D：リマインダーの試験の穴・案内・useAllTripNames ──
  { id: 'INS-D1 プレビューの「過ぎた」の境目 <= を < にする', file: REMC, find: "past: Date.parse(fire.iso) <= args.now.getTime()", replace: "past: Date.parse(fire.iso) < args.now.getTime()", tests: [REMV] },
  { id: 'INS-D2 localYmd の月を -1 にする', file: REMC, find: "String(d.getMonth() + 1).padStart(2, '0')", replace: "String(d.getMonth()).padStart(2, '0')", tests: [REMV] },
  { id: 'INS-D2b localYmd の日の桁を揃えない', file: REMC, find: "String(d.getDate()).padStart(2, '0')}`;", replace: "String(d.getDate())}`;", tests: [REMV] },
  { id: 'INS-D3 行の「終日なので 0:00 基準」の印が、別の予定（どれかが終日）を見る', file: REMC, find: "const allDayBase = r.trigger.kind === 'relative' && ev !== null && ev.allDay;", replace: "const allDayBase = r.trigger.kind === 'relative' && state.events.some((e) => e.allDay);", tests: [REMV] },
  { id: 'INS-D3b 行の印が絶対の時刻でも出る', file: REMC, find: "const allDayBase = r.trigger.kind === 'relative' && ev !== null && ev.allDay;", replace: "const allDayBase = ev !== null && ev.allDay;", tests: [REMV] },
  { id: 'INS-D4 終日の相対の案内が、編集でも短い理由だけ', file: REMC, find: "return args.mode === 'edit' ? 'proplus.reminders.edit.allDayExisting' : 'proplus.reminders.error.allDayRelative';", replace: "return 'proplus.reminders.error.allDayRelative';", tests: [REMV] },
  { id: 'INS-D5 終日の相対の案内が、該当しなくても出る', file: REMC, find: "  if (!args.allDayRelative) return null;\n", replace: "", tests: [REMV] },
  { id: 'INS-D6 画面が案内の関数を使わず、直書きの条件にする', file: REMEDIT, find: "const allDayKey = allDayRelativeMessageKey({ allDayRelative: check.allDayRelative, mode });", replace: "const allDayKey = check.allDayRelative ? 'proplus.reminders.error.allDayRelative' as const : null;", tests: [REMV] },
  { id: 'INS-D7 量の上限の文へ日数を渡さない（保存の失敗に生の {days} が出る）', file: REMOPS, find: "{ ...issue.params, days: offsetUnitMax('day') }", replace: "issue.params", tests: [REMV] },
  { id: 'INS-D8 useAllTripNames：切り替えても前の結果が残る（世代を見ない）', file: TNC, find: "if (args.result.epoch !== args.epoch || args.result.status === 'loading') return LOADING;", replace: "if (args.result.status === 'loading') return LOADING;", tests: [TNT] },
  { id: 'INS-D9 useAllTripNames：世代を進めない', file: TNC, find: "return !args.prevEnabled && args.enabled ? args.epoch + 1 : args.epoch;", replace: "return args.epoch;", tests: [TNT] },
  { id: 'INS-D10 useAllTripNames：無効の間も結果を出す', file: TNC, find: "  if (!args.enabled) return IDLE;\n", replace: "", tests: [TNT] },
  { id: 'INS-D11 useAllTripNames：hook が今の世代を渡さず結果の世代を使う', file: TNH, find: "return resolveTripNames({ enabled, epoch, result });", replace: "return resolveTripNames({ enabled, epoch: result.epoch, result });", tests: [TNT] },
  // ── 独立検品 F：横断検索（記録のメモの hook の db・上限の並び・許可リスト・正規化・見出しの件数）──
  { id: 'F-1a hook：db.withTransactionAsync を呼ぶ', file: HISTH, find: 'searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT)', replace: 'db.withTransactionAsync(async () => {}).then(() => searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT))', tests: [STATICT] },
  { id: 'F-1b hook：db.prepareAsync を呼ぶ', file: HISTH, find: 'const g = gate.current;', replace: "const g = gate.current;\n    void db.prepareAsync('DELETE FROM conversion_history');", tests: [STATICT] },
  { id: 'F-1c hook：db.runSync を呼ぶ', file: HISTH, find: 'const g = gate.current;', replace: "const g = gate.current;\n    db.runSync('DELETE FROM conversion_history');", tests: [STATICT] },
  { id: 'F-1d hook：db を別名に入れる', file: HISTH, find: 'const g = gate.current;', replace: 'const g = gate.current;\n    const d2 = db;', tests: [STATICT] },
  { id: 'F-1e hook：db を別の関数へ渡す', file: HISTH, find: 'const g = gate.current;', replace: 'const g = gate.current;\n    void String(db);', tests: [STATICT] },
  { id: 'F-1f hook：検索の関数へ db を包んで渡す', file: HISTH, find: 'searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT)', replace: 'searchHistoryMemo({ ...db }, term, HISTORY_MEMO_LIMIT_DEFAULT)', tests: [STATICT] },
  { id: 'F-1g 静的な規則：db の使い方の検査（宣言・第1引数・依存配列の数え）を外す', file: ASTRULES, find: "add(`db use: ${p.getText(sf).replace(/\\s+/g, ' ').slice(0, 60)}`);", replace: '', tests: [STATICT] },
  { id: 'F-2a 並び：②で読んだ一番古い行より古い ① を捨てない', file: HISTC, find: 'rows: [...asciiRows.filter((r) => !isOlderHistoryRow(r, oldest)), ...other], scanCapped', replace: 'rows: [...asciiRows, ...other], scanCapped', tests: [HISTT] },
  { id: 'F-2b 並び：古さの比べで、同じ時刻の id の向きを逆にする', file: HISTC, find: 'a.created_at === b.created_at && a.id < b.id', replace: 'a.created_at === b.created_at && a.id > b.id', tests: [HISTT] },
  { id: 'F-3a 上限：ちょうど上限でも注意を出す（>= にする）', file: HISTC, find: 'const scanCapped = otherRowsRead.length > scanMax;', replace: 'const scanCapped = otherRowsRead.length >= scanMax;', tests: [HISTT] },
  { id: 'F-3b 上限：上限 + 1 件を読まない（上限ちょうどで判定する）', file: HISTC, find: 'HISTORY_MEMO_SCAN_SQL, HISTORY_MEMO_SCAN_MAX + 1)', replace: 'HISTORY_MEMO_SCAN_SQL, HISTORY_MEMO_SCAN_MAX)', tests: [HISTT] },
  { id: 'F-3c 上限：上限を超えても切らない', file: HISTC, find: 'const other = scanCapped ? otherRowsRead.slice(0, scanMax) : [...otherRowsRead];', replace: 'const other = [...otherRowsRead];', tests: [HISTT] },
  { id: 'F-4a 許可リスト：react-native から Linking も許す', file: STATIC, find: "react: ['useRef', 'useState'],\n    'react-native': ['ScrollView', 'View'],", replace: "react: ['useRef', 'useState'],\n    'react-native': ['ScrollView', 'View', 'Linking'],", tests: [STATICT] },
  { id: 'F-4b 許可リスト：名前の確かめを外す（モジュールだけ見る）', file: ASTRULES, find: 'if (!ok.includes(name)) out.push({ rule:', replace: 'if (false) out.push({ rule:', tests: [STATICT] },
  { id: 'F-4c 許可リスト：副作用だけの import を数えない（取り出す名前が無い扱い）', file: ASTRULES, find: "if (!c) names.push('(side-effect)');", replace: "if (!c) { /* 数えない */ }", tests: [STATICT] },
  { id: 'F-4d 識別子の規則：globalThis を外す', file: ASTRULES, find: "  'globalThis', 'fetch', 'XMLHttpRequest', 'WebSocket',", replace: "  'fetch', 'XMLHttpRequest', 'WebSocket',", tests: [STATICT] },
  { id: 'F-4e 識別子の規則：WebSocket を外す', file: ASTRULES, find: "  'globalThis', 'fetch', 'XMLHttpRequest', 'WebSocket',", replace: "  'globalThis', 'fetch', 'XMLHttpRequest',", tests: [STATICT] },
  { id: 'F-4f 許可リスト：Web の hook の許可を外して expo-web-browser を許す', file: STATIC, find: "'@/lib/proplus/proplus-search-core': ['searchNeedle'],", replace: "'@/lib/proplus/proplus-search-core': ['searchNeedle'],\n    'expo-web-browser': ['openBrowserAsync'],", tests: [STATICT] },
  { id: 'F-5a 順序：同じ秒の記録で id の小さい方を先にする', file: HISTC, find: ': b.id - a.id));', replace: ': a.id - b.id));', tests: [HISTT] },
  { id: 'F-5b hook：依存配列から term を外す', file: HISTH, find: '[db, term, active]', replace: '[db, active]', tests: [STATICT] },
  { id: 'F-5c Web の hook：依存配列から term を外す', file: HISTHW, find: '[term, active]', replace: '[active]', tests: [STATICT] },
  { id: 'F-5d 分け方：②の条件を狭くする（ASCII の外の一部の文字だけ）', file: HISTC, find: "WHERE memo GLOB '*[^ -~]*' ${ORDER} LIMIT ?`", replace: "WHERE memo GLOB '*[^ -~À-ÿ]*' ${ORDER} LIMIT ?`", tests: [HISTT] },
  { id: 'F-5e 分け方：①に ASCII の絞りが無い（分けない）', file: HISTC, find: " AND memo NOT GLOB '*[^ -~]*' ${ORDER} LIMIT ?`", replace: " ${ORDER} LIMIT ?`", tests: [HISTT] },
  { id: 'F-5f 分け方：②が ASCII のメモも読む（分けない）', file: HISTC, find: "WHERE memo GLOB '*[^ -~]*' ${ORDER} LIMIT ?`", replace: "WHERE memo IS NOT NULL ${ORDER} LIMIT ?`", tests: [HISTT] },
  { id: 'F-6a 正規化：語末のシグマを揃えない', file: SEARCHC, find: ".replace(/\\u03C2/g, '\\u03C3')", replace: '', tests: [SEARCHT, HISTT] },
  { id: 'F-6b 正規化：İ の結合ドットを外さない', file: SEARCHC, find: ".replace(/i\\u0307/g, 'i')", replace: '', tests: [SEARCHT, HISTT] },
  { id: 'F-6c 正規化：結合ドットを i の後だけでなく全部外す', file: SEARCHC, find: ".replace(/i\\u0307/g, 'i')", replace: ".replace(/\\u0307/g, '')", tests: [SEARCHT] },
  { id: 'F-6d 正規化：ß を ss にそろえてしまう（設計に決めの無い点を変える）', file: SEARCHC, find: ".replace(/i\\u0307/g, 'i')", replace: ".replace(/i\\u0307/g, 'i').replace(/\\u00DF/g, 'ss')", tests: [SEARCHT, HISTT] },
  { id: 'F-8a 見出し：「ほか」があっても「以上」にしない', file: SCOREC, find: 'countIsLowerBound: i.history.hasMore,', replace: 'countIsLowerBound: false,', tests: [SCORET] },
  { id: 'F-8b 見出し：常に「以上」にする', file: SCOREC, find: "return g.countIsLowerBound ? 'proplus.search.group.countMore' : 'proplus.search.group.count';", replace: "return 'proplus.search.group.countMore';", tests: [SCORET] },
  { id: 'F-8c 画面：見出しが「以上」の鍵を使わず常に同じ文', file: SEARCHS, find: "t(groupHeadingCountKey(g), { label:", replace: "t('proplus.search.group.count', { label:", tests: [STATICT] },
  // W-17 添付の画面（PP-07）・独立検品の追加（de の完了ボタン・静的な規則の抜け道 P2b・P4b）・掃除と追加の直列（更新日時に頼らない）
  { id: "W17-A1 de：完了のボタンが「完了済み」と同じ文字に戻る（done = undo）", file: "src/i18n/dict/de.ts", find: "'proplus.reminders.action.done': 'Als erledigt markieren',", replace: "'proplus.reminders.action.done': 'Erledigt',", tests: ["src/lib/proplus/reminders-screen-view.test.mjs"] },
  { id: "W17-B1 識別子の規則：eval を外す（(0, eval)('this')）", file: "src/lib/proplus/static-ast-rules.mjs", find: "'eval', 'Function', 'global', 'window', 'self',", replace: "'Function', 'global', 'window', 'self',", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B2 識別子の規則：Function を外す（new Function）", file: "src/lib/proplus/static-ast-rules.mjs", find: "'eval', 'Function', 'global', 'window', 'self',", replace: "'eval', 'global', 'window', 'self',", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B3 識別子の規則：global を外す", file: "src/lib/proplus/static-ast-rules.mjs", find: "'eval', 'Function', 'global', 'window', 'self',", replace: "'eval', 'Function', 'window', 'self',", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B4 識別子の規則：window を外す", file: "src/lib/proplus/static-ast-rules.mjs", find: "'eval', 'Function', 'global', 'window', 'self',", replace: "'eval', 'Function', 'global', 'self',", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B5 router の規則：navigate を対象から外す", file: "src/lib/proplus/static-ast-rules.mjs", find: "const ROUTER_NAV = ['push', 'replace', 'navigate'];", replace: "const ROUTER_NAV = ['push', 'replace'];", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B6 router の規則：//host を内部のパスとして通す", file: "src/lib/proplus/static-ast-rules.mjs", find: "const INTERNAL_PATH = /^\\/(?!\\/)[A-Za-z0-9_\\-/\\[\\]()]*$/;", replace: "const INTERNAL_PATH = /^\\/[A-Za-z0-9_\\-/\\[\\]()]*$/;", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B7 router の規則：オブジェクトの pathname・params 以外の欄も通す", file: "src/lib/proplus/static-ast-rules.mjs", find: "else if (key !== 'params') return false;", replace: "else if (false) return false;", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B8 router の規則：pathname の無いオブジェクトも通す", file: "src/lib/proplus/static-ast-rules.mjs", find: "return pathnameOk;", replace: "return true;", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B9 router の規則：internalHref の引数の数を見ない", file: "src/lib/proplus/static-ast-rules.mjs", find: "a.expression.text === 'internalHref' && a.arguments.length === 1;", replace: "a.expression.text === 'internalHref';", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B10 router の規則：internalHref が import したものでなくても通す", file: "src/lib/proplus/static-ast-rules.mjs", find: "return internalHrefImported && ts.isCallExpression(a)", replace: "return ts.isCallExpression(a)", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B11 router の規則：引数が2つ以上でも最初だけ見る", file: "src/lib/proplus/static-ast-rules.mjs", find: "call.arguments.length === 1 && okArg(call.arguments[0])", replace: "call.arguments.length >= 1 && okArg(call.arguments[0])", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B12 router の規則：back に引数があっても通す", file: "src/lib/proplus/static-ast-rules.mjs", find: "if (call && ROUTER_FREE.includes(name) && call.arguments.length === 0) return;", replace: "if (call && ROUTER_FREE.includes(name)) return;", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B13 router の規則：別名の import を見ない", file: "src/lib/proplus/static-ast-rules.mjs", find: "if (p.propertyName) add(`import alias: ${p.getText(sf)}`);", replace: "if (p.propertyName) { /* 見ない */ }", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-B14 internalHref：文字列の行き先を検べずそのまま通す", file: "src/lib/proplus/screen-flow-core.ts", find: "if (typeof href === 'string') return isInternalPath(href) ? href : INTERNAL_HREF_FALLBACK;", replace: "if (typeof href === 'string') return href;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-B15 internalHref：オブジェクトの pathname を検べずそのまま通す", file: "src/lib/proplus/screen-flow-core.ts", find: "return typeof href === 'object' && href !== null && isInternalPath(href.pathname) ? href : INTERNAL_HREF_FALLBACK;", replace: "return href;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-B16 isInternalPath：//host を通す", file: "src/lib/proplus/screen-flow-core.ts", find: "/^\\/(?!\\/)[A-Za-z0-9_\\-/\\[\\]()]*$/.test(p)", replace: "/^\\/[A-Za-z0-9_\\-/\\[\\]()]*$/.test(p)", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-B17 検索の画面：行き先を internalHref に通さない", file: "src/app/proplus/search.tsx", find: "router.push(internalHref({ pathname: row.target.pathname, params: row.target.params }))", replace: "router.push({ pathname: row.target.pathname, params: row.target.params } as never)", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-C1 流れ：取り消し（stay）でも離れる", file: "src/lib/proplus/screen-flow-core.ts", find: "if (!ctx.leaveOnSuccess || result.stay === true) return { action: 'done', errors: [] };", replace: "if (!ctx.leaveOnSuccess) return { action: 'done', errors: [] };", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-C2 流れ：stay を結果から落とす", file: "src/lib/proplus/screen-flow-core.ts", find: "return (o as { stay?: unknown }).stay === true ? { ...base, stay: true } : base;", replace: "return base;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-C3 流れ：true でない値の stay も通す", file: "src/lib/proplus/screen-flow-core.ts", find: "return (o as { stay?: unknown }).stay === true ? { ...base, stay: true } : base;", replace: "return (o as { stay?: unknown }).stay ? { ...base, stay: true } : base;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-D1 掃除が直列の列に載らない（追加の途中のファイルを消す）", file: "src/lib/proplus/proplus-engine-core.ts", find: "return enqueue(async () => {\n        const nowMs = deps.now().getTime();", replace: "return ((fn: () => Promise<{ ran: boolean; removed: string[] }>) => fn())(async () => {\n        const nowMs = deps.now().getTime();", tests: ["src/lib/proplus/attachments-engine-flow.test.mjs"] },
  { id: "W17-D2 追加が直列の列に載らない", file: "src/lib/proplus/proplus-engine-core.ts", find: "addAttachmentFile(req: AddAttachmentRequest): Promise<AttachmentResult> {\n      return enqueue(async (): Promise<AttachmentResult> => {", replace: "addAttachmentFile(req: AddAttachmentRequest): Promise<AttachmentResult> {\n      return ((fn: () => Promise<AttachmentResult>) => fn())(async (): Promise<AttachmentResult> => {", tests: ["src/lib/proplus/attachments-engine-flow.test.mjs"] },
  { id: "W17-E1 書ける条件：保存の結果が分からない間も書ける", file: "src/lib/proplus/attachments-screen-core.ts", find: "return !deleteIncomplete && !saveUnknown && proPlusCapability(access, 'attachment').edit && canApplyProPlusOp(access, loadStatus);", replace: "return !deleteIncomplete && proPlusCapability(access, 'attachment').edit && canApplyProPlusOp(access, loadStatus);", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E2 書ける条件：削除の途中でも書ける", file: "src/lib/proplus/attachments-screen-core.ts", find: "return !deleteIncomplete && !saveUnknown && proPlusCapability(access, 'attachment').edit && canApplyProPlusOp(access, loadStatus);", replace: "return !saveUnknown && proPlusCapability(access, 'attachment').edit && canApplyProPlusOp(access, loadStatus);", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E3 書ける条件：読み込みの状態を見ない", file: "src/lib/proplus/attachments-screen-core.ts", find: "proPlusCapability(access, 'attachment').edit && canApplyProPlusOp(access, loadStatus);", replace: "proPlusCapability(access, 'attachment').edit;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E4 書ける条件：権利を見ない（見るだけも書ける）", file: "src/lib/proplus/attachments-screen-core.ts", find: "proPlusCapability(access, 'attachment').edit && canApplyProPlusOp(access, loadStatus);", replace: "canApplyProPlusOp(access, loadStatus) || access === 'read_only';", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E5 状態：upsell を ready として扱う（中身を出す）", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (i.access === 'upsell') return { kind: 'upsell' };", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E6 状態：削除の途中を blocked にしない", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E7 追加の画面：見るだけを denied にしない", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (!canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, false)) return { kind: 'denied' };", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E8 詳細：削除済みの添付も開く（notFound にしない）", file: "src/lib/proplus/attachments-screen-core.ts", find: "(isLive(a) || i.deleting)", replace: "true", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-E9 別の旅行の案内：同じ旅行でも出す", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (args.activeTripId === args.formTripId) return null;", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-F1 上限の見立て：数より合計を先に言う", file: "src/lib/proplus/attachments-screen-core.ts", find: "codes.includes('attachment.tooManyForOwner') ? 'count' : codes.includes('attachment.tripTotalTooLarge') ? 'total' : null;", replace: "codes.includes('attachment.tripTotalTooLarge') ? 'total' : codes.includes('attachment.tooManyForOwner') ? 'count' : null;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-F2 上限の見立て：足す大きさを0にする（合計がちょうど上限の時に止めない）", file: "src/lib/proplus/attachments-screen-core.ts", find: "kind: 'image', byteSize: 1 });", replace: "kind: 'image', byteSize: 0 });", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-F3 上限の表示の数：旅行以外の持ち主も数える", file: "src/lib/proplus/attachments-screen-core.ts", find: "isLive(a) && a.owner.type === 'trip' && a.tripId === tripId).length", replace: "isLive(a) && a.tripId === tripId).length", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-F4 一覧：別の旅行の添付も出す", file: "src/lib/proplus/attachments-screen-core.ts", find: "isLive(a) && a.tripId === tripId)\n    .sort", replace: "isLive(a))\n    .sort", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-F5 大きさの表示：切り捨てにする（切り上げでなく）", file: "src/lib/proplus/attachments-screen-core.ts", find: "Math.ceil((bytes / BYTES_PER_MIB) * 10) / 10", replace: "Math.floor((bytes / BYTES_PER_MIB) * 10) / 10", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-F6 一覧の並び：新しい順にする", file: "src/lib/proplus/attachments-screen-core.ts", find: "(a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id))", replace: "(a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id.localeCompare(b.id))", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G1 URL を開く：https の検査をしない", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (href === null) return 'invalid';", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G2 詳細：https でない URL も開く先にする", file: "src/lib/proplus/attachments-screen-core.ts", find: "const openUrl = attachment.kind === 'url' ? normalizeHttpsUrl(attachment.url) : null;", replace: "const openUrl = attachment.kind === 'url' ? attachment.url : null;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G3 ホスト：https でなくても出す", file: "src/lib/proplus/attachments-screen-core.ts", find: "  return httpsUrlHost(url);", replace: "  return url === null ? null : new URL(url).host;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G4 URL の入力：画像でも URL を検べる", file: "src/lib/proplus/attachments-screen-core.ts", find: "  if (mode === 'url') {", replace: "  if (true) {", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G5 URL の入力：空でも「不正」と出す", file: "src/lib/proplus/attachments-screen-core.ts", find: "urlInvalid = url !== '';", replace: "urlInvalid = true;", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G6 追加の部品：上限で止まっていても押せる", file: "src/lib/proplus/attachments-screen-core.ts", find: "a.editable && !a.busy && a.block === null && checkAttachmentDraft", replace: "a.editable && !a.busy && checkAttachmentDraft", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G7 失敗の文：URL の長さの上限を文に入れない", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (issue.code === 'attachment.urlInvalid') params.max = PROPLUS_LIMITS.attachmentUrlMax;", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G8 URL の追加：前後の空白を除かずに保存する", file: "src/lib/proplus/attachments-ops-core.ts", find: "url: trimmed(draft.url) }", replace: "url: draft.url }", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-G9 削除：消すファイルのパスを返さない", file: "src/lib/proplus/attachments-ops-core.ts", find: "removedAttachmentPaths: r.value.relPath === null ? [] : [r.value.relPath] }", replace: "removedAttachmentPaths: [] }", tests: ["src/lib/proplus/attachments-screen-core.test.mjs", "src/lib/proplus/attachments-engine-flow.test.mjs"] },
  { id: "W17-H1 画像：選ぶのを取り消しても追加へ進む", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (picked.canceled === true) return { kind: 'canceled' };", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-H2 画像：取り消しを画面に残さない（stay を付けない）", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (plan.kind === 'canceled') return { ok: true, stay: true };", replace: "if (plan.kind === 'canceled') return { ok: true };", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-H3 画像：題名を検べずに選ぶ", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (!check.canSave) return { ok: false, errors: check.issues.map((i) => attachmentIssueMessage(i, t)) };", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-H4 画像：大きさ0を大きさとして渡す", file: "src/lib/proplus/attachments-screen-core.ts", find: "Number.isInteger(asset.fileSize) && asset.fileSize > 0", replace: "Number.isInteger(asset.fileSize) && asset.fileSize >= 0", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-H5 画像：jpeg の拡張子を許さない", file: "src/lib/proplus/attachments-screen-core.ts", find: "const IMAGE_EXTS: readonly string[] = ['jpg', 'jpeg', 'png',", replace: "const IMAGE_EXTS: readonly string[] = ['jpg', 'png',", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-H6 画像：画像でない形式（MIME）も拡張子の無い扱いで通す", file: "src/lib/proplus/attachments-screen-core.ts", find: "return null; // 画像でない・知らない形式", replace: "return { ext: 'jpg', mime: m }; // 画像でない・知らない形式", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-H7 画像の hook：縮める（quality を下げる）", file: "src/hooks/use-attachment-image-add.ts", find: "allowsEditing: false, quality: 1 }", replace: "allowsEditing: false, quality: 0.5 }", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-H8 画像の hook：複数選べる", file: "src/hooks/use-attachment-image-add.ts", find: "allowsMultipleSelection: false", replace: "allowsMultipleSelection: true", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-H9 URL を開く hook：canOpenURL を確かめずに開く", file: "src/hooks/use-open-attachment-url.ts", find: "canOpen: (u) => Linking.canOpenURL(u)", replace: "canOpen: async () => true", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-H10 hook の固定：新しい hook を固定の対象から外す", file: "src/lib/proplus/hook-freeze.mjs", find: "  'src/hooks/use-attachment-image-add.ts',\n", replace: "", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-I1 検索：添付の行を押せない行にする", file: "src/lib/proplus/search-screen-core.ts", find: "case 'attachments': return { kind: 'route', pathname: '/proplus/attachments-detail', params: { id: key } };", replace: "case 'attachments': return { kind: 'none' };", tests: ["src/lib/proplus/search-screen-core.test.mjs", "src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-I2 検索：添付の行き先を別の画面にする", file: "src/lib/proplus/search-screen-core.ts", find: "pathname: '/proplus/attachments-detail', params: { id: key } };", replace: "pathname: '/proplus/attachments', params: { id: key } };", tests: ["src/lib/proplus/search-screen-core.test.mjs", "src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-I3 見出し：添付の件数も「以上」にする（ほかがある時）", file: "src/lib/proplus/search-screen-core.ts", find: "return { kind, count: g.total, countIsLowerBound: false, rows,", replace: "return { kind, count: g.total, countIsLowerBound: rest > 0, rows,", tests: ["src/lib/proplus/search-screen-core.test.mjs"] },
  { id: "W17-I4 見出し：添付の見出しの件数を切った後の数にする", file: "src/lib/proplus/search-screen-core.ts", find: "return { kind, count: g.total, countIsLowerBound: false, rows,", replace: "return { kind, count: rows.length, countIsLowerBound: false, rows,", tests: ["src/lib/proplus/search-screen-core.test.mjs"] },
  { id: "W17-J1 画面の登録：添付の詳細を layout から外す", file: "src/app/proplus/_layout.tsx", find: "        <Stack.Screen name=\"attachments-detail\" options={{ title: t('proplus.attachments.detail.title') }} />\n", replace: "", tests: ["src/lib/proplus/attachments-screen-core.test.mjs"] },
  { id: "W17-J2 許可リスト：添付の詳細の画面に expo-clipboard を許す", file: "src/lib/proplus/proplus-static-sources.mjs", find: "    'expo-image': ['Image'],\n    'expo-router': ['useLocalSearchParams'],\n    react: ['useState'],\n    'react-native': ['Alert', 'ScrollView', 'View'],", replace: "    'expo-image': ['Image'],\n    'expo-clipboard': ['setStringAsync'],\n    'expo-router': ['useLocalSearchParams'],\n    react: ['useState'],\n    'react-native': ['Alert', 'ScrollView', 'View'],", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "W17-J3 flow の画面の対象から添付を外す", file: "src/lib/proplus/proplus-static-sources.mjs", find: "'reminders', 'attachments', 'event-edit', 'place-edit'];", replace: "'reminders', 'event-edit', 'place-edit'];", tests: ["src/lib/proplus/proplus-screens-static.test.mjs", "src/lib/proplus/reminders-screen-view.test.mjs"] },
  // ── 単位 1：添付の URL の規則（保存する値＝開く値＝href・一覧のホスト＝開く先のホスト）と、検品の指摘の残り ──
  { id: "U1-01 URL：https:// で始まる検査を https: だけにする（https:example.com が通る）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "if (!/^https:\\/\\//i.test(s)", replace: "if (!/^https:/i.test(s)", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-02 URL：スキームの大文字を断る（i を外す）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "if (!/^https:\\/\\//i.test(s)", replace: "if (!/^https:\\/\\//.test(s)", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-03 URL：禁止の文字の検査を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: " || URL_FORBIDDEN_CHARS.test(s)) return false;", replace: ") return false;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-04 URL：禁止の文字から \\ を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u206F\\\\]/;", replace: "\\u206F]/;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-05 URL：禁止の文字から空白（\\s）を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "/[\\s\\u0000-\\u001F", replace: "/[\\u0000-\\u001F", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-06 URL：禁止の文字の制御文字の範囲から NUL を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u0000-\\u001F", replace: "\\u0001-\\u001F", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-07 URL：禁止の文字から DEL・C1 制御文字を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u007F-\\u009F", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-08 URL：禁止の文字から幅の無い文字・方向の印（U+200B〜U+200F）を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u200B-\\u200F", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-09 URL：禁止の文字から U+2028〜U+202F（行の区切り・方向の上書き）を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u2028-\\u202F", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-10 URL：禁止の文字から U+2060〜U+206F（単語の結合子・方向の孤立）を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u2060-\\u206F", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-11 URL：禁止の文字からソフトハイフン U+00AD を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u00AD", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-13 URL：禁止の文字から U+061C・U+180E を外す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "\\u061C\\u180E", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-14 URL：ホストの名前に @ を通す（見せかけのホスト・userinfo）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "const URL_HOST_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;", replace: "const URL_HOST_LABEL = /^[A-Za-z0-9@](?:[A-Za-z0-9@-]*[A-Za-z0-9@])?$/;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-15 URL：ホストの名前に % を通す（%65xample）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "const URL_HOST_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;", replace: "const URL_HOST_LABEL = /^[A-Za-z0-9%](?:[A-Za-z0-9%-]*[A-Za-z0-9%])?$/;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-16 URL：ホストの名前に ASCII 以外を通す（キリル文字・国際化ドメイン）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "const URL_HOST_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;", replace: "const URL_HOST_LABEL = /^[^\\s.-](?:[^\\s.]*[^\\s.-])?$/;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-17 URL：ホストの名前の先頭・末尾の - を通す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "const URL_HOST_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;", replace: "const URL_HOST_LABEL = /^[A-Za-z0-9-]+$/;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-18 URL：末尾のドットを断る", file: "src/lib/proplus/proplus-attachments-core.ts", find: "  if (labels[labels.length - 1] === '') labels.pop();\n", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-19 URL：ポートの数字を0桁から通す（空のポート）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "(?::([0-9]{1,5}))?$/;", replace: "(?::([0-9]{0,5}))?$/;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-20 URL：ポートの桁数の上限を外す（0 を並べた6桁）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "(?::([0-9]{1,5}))?$/;", replace: "(?::([0-9]+))?$/;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-22 URL：長さを直した後の href でなく元の文字列で数える", file: "src/lib/proplus/proplus-attachments-core.ts", find: "exceedsMaxChars(href, PROPLUS_LIMITS.attachmentUrlMax)", replace: "exceedsMaxChars(u, PROPLUS_LIMITS.attachmentUrlMax)", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-23 URL：直した値でなく元の文字列を返す（保存する値＝開く値が href でなくなる）", file: "src/lib/proplus/proplus-attachments-core.ts", find: "const href = new URL(u).href;\n    return exceedsMaxChars(href, PROPLUS_LIMITS.attachmentUrlMax) ? null : href;", replace: "const href = new URL(u).href;\n    return exceedsMaxChars(href, PROPLUS_LIMITS.attachmentUrlMax) ? null : u;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-24 core の追加：href でなく入力のまま保存する", file: "src/lib/proplus/proplus-attachments-core.ts", find: "else url = href; // 保存する値＝開く値（href）", replace: "else url = input.url as string;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-25 core の追加：URL の検査を isHttpsUrl の元の甘い形（プロトコルだけ）に戻す", file: "src/lib/proplus/proplus-attachments-core.ts", find: "const href = normalizeHttpsUrl(input.url);", replace: "const href = typeof input.url === 'string' && new URL(input.url).protocol === 'https:' ? input.url : null;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-26 操作：前後の空白を除かずに core へ渡す", file: "src/lib/proplus/attachments-ops-core.ts", find: "url: trimmed(draft.url) }", replace: "url: draft.url }", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-27 開く直前：href でなく入力のまま canOpen に渡す", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (!(await deps.canOpen(href))) return 'unavailable';", replace: "if (!(await deps.canOpen(url as string))) return 'unavailable';", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-28 開く直前：href でなく入力のまま open に渡す", file: "src/lib/proplus/attachments-screen-core.ts", find: "await deps.open(href);", replace: "await deps.open(url as string);", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-29 開く直前：検査を外す（通らない値も開く）", file: "src/lib/proplus/attachments-screen-core.ts", find: "if (href === null) return 'invalid';", replace: "if (href === null && false) return 'invalid';", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-30 一覧のホスト名（検品の U4）：url.split('/')[2] で取る", file: "src/lib/proplus/attachments-screen-core.ts", find: "  return httpsUrlHost(url);", replace: "  return isHttpsUrl(url) ? (url as string).split('/')[2] : null;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-31 一覧のホスト名：入力のまま new URL の host を出す（href ではなく）", file: "src/lib/proplus/attachments-screen-core.ts", find: "  return httpsUrlHost(url);", replace: "  return isHttpsUrl(url) ? new URL(url as string).hostname : null;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-32 詳細：開く先を href でなく保存してある文字のままにする", file: "src/lib/proplus/attachments-screen-core.ts", find: "const openUrl = attachment.kind === 'url' ? normalizeHttpsUrl(attachment.url) : null;", replace: "const openUrl = attachment.kind === 'url' && isHttpsUrl(attachment.url) ? attachment.url : null;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-33 詳細：古い値の文字を出さない（urlText を null にする）", file: "src/lib/proplus/attachments-screen-core.ts", find: "urlText: attachment.kind !== 'url' ? null : openUrl ?? (typeof attachment.url === 'string' ? attachment.url : null),", replace: "urlText: attachment.kind !== 'url' ? null : openUrl,", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-34 詳細：古い値でも「開けない」の印を付けない", file: "src/lib/proplus/attachments-screen-core.ts", find: "openRefused: attachment.kind === 'url' && openUrl === null,", replace: "openRefused: false,", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-35 下書きの検査：前後の空白を除かない", file: "src/lib/proplus/attachments-screen-core.ts", find: "  const url = trimmed(d.url);\n  let urlInvalid = false;", replace: "  const url = d.url;\n  let urlInvalid = false;", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-36 画面：古い値の「開けない」の理由を出さない", file: "src/app/proplus/attachments-detail.tsx", find: "{detail.openRefused && <Notice tone=\"danger\">{t('proplus.attachments.error.openRefused')}</Notice>}", replace: "", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-37 文言：ko の URL の欄の名前が「링크」に戻る", file: "src/i18n/dict/ko.ts", find: "'proplus.attachments.field.url': 'URL',", replace: "'proplus.attachments.field.url': '링크',", tests: ["src/lib/proplus/attachments-url-strict.test.mjs", "src/i18n/i18n-glossary.test.mjs"] },
  { id: "U1-38 文言：zh-Hans の URL の種類の名前が「链接」に戻る", file: "src/i18n/dict/zh-Hans.ts", find: "'proplus.attachments.kind.url': 'URL',", replace: "'proplus.attachments.kind.url': '链接',", tests: ["src/lib/proplus/attachments-url-strict.test.mjs", "src/i18n/i18n-glossary.test.mjs"] },
  { id: "U1-39 文言：zh-Hant の URL の欄の名前が「連結」に戻る", file: "src/i18n/dict/zh-Hant.ts", find: "'proplus.attachments.field.url': 'URL',", replace: "'proplus.attachments.field.url': '連結',", tests: ["src/lib/proplus/attachments-url-strict.test.mjs", "src/i18n/i18n-glossary.test.mjs"] },
  { id: "U1-40 文言：en の上限の文が元の言い方に戻る", file: "src/i18n/dict/en.ts", find: "'proplus.attachments.error.tooManyForOwner': 'Up to {max} attachments per item',", replace: "'proplus.attachments.error.tooManyForOwner': 'You can attach up to {max} items to one item',", tests: ["src/lib/proplus/attachments-url-strict.test.mjs"] },
  { id: "U1-41 部品：plan-compare の router.push が internalHref を通らない", file: "src/components/proplus/plan-compare.tsx", find: "router.push(internalHref(route))", replace: "router.push(route)", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "U1-42 部品：戻るボタンの router.replace が internalHref を通らない", file: "src/components/proplus/proplus-back-button.tsx", find: "router.replace(internalHref(proPlusExitFallback(routeName)))", replace: "router.replace(proPlusExitFallback(routeName))", tests: ["src/lib/proplus/proplus-screens-static.test.mjs"] },
  { id: "U1-44 大きさ（検品の 1-5 a）：一覧が sizeMb を formatDisplayNumberText を通さずに出す", file: "src/app/proplus/attachments.tsx", find: "{ mb: formatDisplayNumberText(row.sizeMb) }", replace: "{ mb: row.sizeMb }", tests: ["src/utils/format-g3b.test.mjs"] },
  { id: "U1-45 大きさ（検品の 1-5 b）：詳細が sizeMb を formatDisplayNumberText を通さずに出す", file: "src/app/proplus/attachments-detail.tsx", find: "{ mb: formatDisplayNumberText(detail.sizeMb) }", replace: "{ mb: detail.sizeMb }", tests: ["src/utils/format-g3b.test.mjs"] },
  { id: "U1-46 大きさ（検品の 1-5 c）：画面が formatMegabytes を直に呼ぶ", file: "src/app/proplus/attachments.tsx", find: "{ mb: formatDisplayNumberText(row.sizeMb) }", replace: "{ mb: formatMegabytes(row.attachment.byteSize ?? 0) }", tests: ["src/utils/format-g3b.test.mjs"] },
  // 単位3：予定・場所の編集の画面を「操作の流れ」の型へ（共通の状態・予定・場所・検索の行き先・画面の配線・静的な規則）
  { id: "U3-01 共通の状態：hidden を返さない（公開しない時も画面を出す）", file: U3C, find: "if (i.access === 'hidden') return { kind: 'hidden' };", replace: "", tests: [U3ET, U3PT] },
  { id: "U3-02 共通の状態：読み込み中を見ない（失効した利用者が一時的に upsell に見える）", file: U3C, find: "if (i.loadStatus.status === 'loading') return { kind: 'loading' };", replace: "", tests: [U3ET, U3PT] },
  { id: "U3-03 共通の状態：読み込めない理由を固定の値にする", file: U3C, find: "return { kind: 'blocked', reason: i.loadStatus.reason };", replace: "return { kind: 'blocked', reason: 'invalid' };", tests: [U3ET, U3PT] },
  { id: "U3-04 共通の状態：削除の途中（PX-06）で止めない", file: U3C, find: "if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };", replace: "", tests: [U3ET, U3PT] },
  { id: "U3-05 共通の状態：削除の途中の理由を別の値にする", file: U3C, find: "if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };", replace: "if (i.deleteIncomplete) return { kind: 'blocked', reason: 'invalid' };", tests: [U3ET, U3PT] },
  { id: "U3-06 共通の状態：upsell を見ない（Pro+ でない人にフォームの入口を渡す）", file: U3C, find: "if (i.access === 'upsell') return { kind: 'upsell' };", replace: "", tests: [U3ET, U3PT] },
  { id: "U3-07 共通の状態：見るだけの人も書けることにする", file: U3C, find: "proPlusCapability(i.access, kind).edit && canApplyProPlusOp(i.access, i.loadStatus)", replace: "true", tests: [U3ET, U3PT] },
  { id: "U3-08 共通の状態：保存の結果が分からない間も編集できる", file: U3C, find: "editable: canWrite && !i.saveUnknown,", replace: "editable: canWrite,", tests: [U3ET, U3PT] },
  { id: "U3-09 共通の状態：見るだけの人にも「保存の結果が分からない」の案内を出す", file: U3C, find: "notice: canWrite && i.saveUnknown ? 'saveUnknown' : null", replace: "notice: i.saveUnknown ? 'saveUnknown' : null", tests: [U3ET, U3PT] },
  { id: "U3-10 共通の状態：理由の案内の文を別のキーにする", file: U3C, find: "{ saveUnknown: 'proplus.notes.saveUnknown' }", replace: "{ saveUnknown: 'proplus.notes.saveUnknownGone' as MessageKey }", tests: [U3ET] },
  { id: "U3-11 共通：開いた時の旅行でなく、今の使用中の旅行を使う（H-X25 5-B：定義は opened-trip-core.ts の1つ）", file: `${T}/opened-trip-core.ts`, find: "return pinned ?? activeTripId;", replace: "return activeTripId ?? pinned;", tests: [U3ET] },
  { id: "U3-12 共通：旅行を持たない項目にも他の旅行の案内を出す", file: U3C, find: "if (args.formTripId === null || args.activeTripId === args.formTripId) return null;", replace: "if (args.activeTripId === args.formTripId) return null;", tests: [U3ET, U3PT] },
  { id: "U3-13 共通：使用中の旅行と同じでも他の旅行の案内を出す", file: U3C, find: "args.formTripId === null || args.activeTripId === args.formTripId", replace: "args.formTripId === null", tests: [U3ET, U3PT] },
  { id: "U3-14 共通：名前が空白だけでも名前を出す", file: U3C, find: "name !== null && name.trim() !== '' ? name : null", replace: "name", tests: [U3ET] },
  { id: "U3-15 予定の状態：削除の保存の間に予定が消えたらフォームを外す（失敗の理由が消える）", file: U3E, find: "(isLive(e) || i.deleting)", replace: "isLive(e)", tests: [U3ET] },
  { id: "U3-16 予定の状態：消えた id を空の追加フォームにする（元の不具合）", file: U3E, find: "if (!cur) return { kind: 'notFound' };", replace: "if (!cur) return { kind: 'form', mode: 'create', tripId: i.tripId ?? 0, editable: true, notice: null };", tests: [U3ET] },
  { id: "U3-17 予定の状態：他の旅行の予定を使用中の旅行で開く", file: U3E, find: "tripId: cur.tripId, editable: gate.editable", replace: "tripId: i.tripId ?? cur.tripId, editable: gate.editable", tests: [U3ET] },
  { id: "U3-18 予定の状態：見るだけの人の追加の入口を denied にしない", file: U3E, find: "if (!gate.canWrite) return { kind: 'denied' };", replace: "", tests: [U3ET] },
  { id: "U3-19 予定の状態：保存の結果が分からない間の追加の入口を止めない", file: U3E, find: "if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };", replace: "", tests: [U3ET] },
  { id: "U3-20 予定の状態：旅行が無い時の追加を noTrip で止めない（旅行 null で保存へ進む）", file: U3E, find: "if (i.tripId === null) return { kind: 'noTrip' };", replace: "", tests: [U3ET] },
  { id: "U3-21 予定の入力：終日でも終了の時刻を入れる", file: U3E, find: "if (draft.allDay) endsLocal = endDate || null;", replace: "if (draft.allDay && !endTime) endsLocal = endDate || null;", tests: [U3ET] },
  { id: "U3-22 予定の入力：時間帯の前後の空白を除かない", file: U3E, find: "tz: draft.tz.trim(),", replace: "tz: draft.tz,", tests: [U3ET] },
  { id: "U3-23 予定の入力：日付の前後の空白を除かない", file: U3E, find: "draft.allDay ? date : `${date}T${draft.time.trim()}`", replace: "draft.allDay ? date : `${draft.date}T${draft.time.trim()}`", tests: [U3ET] },
  { id: "U3-24 旅行の期間：使用中でない旅行の予定にも使用中の旅行の期間を当てる", file: U3E, find: "trip && trip.id === args.formTripId", replace: "trip", tests: [U3ET] },
  { id: "U3-25 旅行の期間：開始の日付を時刻つきのまま渡す", file: U3E, find: "startDate: trip.started_at?.slice(0, 10) ?? null", replace: "startDate: trip.started_at ?? null", tests: [U3ET] },
  { id: "U3-26 重複の確認：編集中の予定自身を除かない", file: U3E, find: "eventFormInput(args.draft, args.tripId), args.eventId ?? undefined)", replace: "eventFormInput(args.draft, args.tripId), undefined)", tests: [U3ET] },
  { id: "U3-27 警告：保存の core の警告を返さない", file: U3E, find: "return v.ok ? v.warnings : [];", replace: "return [];", tests: [U3ET] },
  { id: "U3-28 部品：保存中でも保存を押せる", file: U3E, find: "saveEnabled: a.editable && !a.busy,", replace: "saveEnabled: a.editable,", tests: [U3ET] },
  { id: "U3-29 部品：追加の画面にも削除を出す", file: U3E, find: "showDelete: a.mode === 'edit' && a.editable,", replace: "showDelete: a.mode === 'edit',", tests: [U3ET] },
  { id: "U3-30 部品：追加の画面にもカレンダーへの追加を出す", file: U3E, find: "showCalendar: a.mode === 'edit',", replace: "showCalendar: true,", tests: [U3ET] },
  { id: "U3-31 場所のチップ：選んでいる別の旅行の場所を出さない", file: U3E, find: "(p.tripId === tripId || p.id === selectedPlaceId)", replace: "(p.tripId === tripId)", tests: [U3ET] },
  { id: "U3-32 カレンダー：使えない・失敗の案内を出さない（error だけ）", file: U3E, find: "if (status === 'unavailable' || status === 'error') return", replace: "if (status === 'error') return", tests: [U3ET] },
  { id: "U3-33 下書き：日付の引数を既存の予定にも使う", file: U3E, find: "return eventId === null && dateParam && DATE_PARAM.test(dateParam) ? dateParam : null;", replace: "return dateParam && DATE_PARAM.test(dateParam) ? dateParam : null;", tests: [U3ET] },
  { id: "U3-34 下書き：見るだけの時も入力で値が変わる", file: U3E, find: "return fieldsEditable ? { ...draft, ...patch } : draft;", replace: "return { ...draft, ...patch };", tests: [U3ET] },
  { id: "U3-35 操作：予定の更新を追加として保存する", file: U3EO, find: "eventId === null ? proPlusOps.addEvent(s, input, c, tripRange) : proPlusOps.updateEvent(s, eventId, input, c, tripRange)", replace: "proPlusOps.addEvent(s, input, c, tripRange)", tests: [U3ET] },
  { id: "U3-36 操作：旅行の期間（警告）を core へ渡さない", file: U3EO, find: "proPlusOps.addEvent(s, input, c, tripRange) :", replace: "proPlusOps.addEvent(s, input, c) :", tests: [U3ET] },
  { id: "U3-37 操作：削除が添付のファイルの一覧を落とす", file: U3EO, find: "return (s: ProPlusStateV2, c: OpContext) => proPlusOps.deleteEvent(s, eventId, c);", replace: "return (s: ProPlusStateV2, c: OpContext) => { const r = proPlusOps.deleteEvent(s, eventId, c); return r.ok ? { ...r, removedAttachmentPaths: [] } : r; };", tests: [U3ET] },
  { id: "U3-38 場所の状態：追加の旅行を、固定した旅行（経路の旅行が先）でなく旅行なし（null）にする", file: U3P, find: "return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };", replace: "return { kind: 'form', mode: 'create', tripId: null, editable: true, notice: null };", tests: [U3PT] },
  { id: "U3-39 場所の状態：削除の保存の間に場所が消えたらフォームを外す", file: U3P, find: "(isLive(p) || i.deleting)", replace: "isLive(p)", tests: [U3PT] },
  { id: "U3-40 場所の状態：消えた id を空の追加フォームにする（元の不具合）", file: U3P, find: "if (!cur) return { kind: 'notFound' };", replace: "if (!cur) return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };", tests: [U3PT] },
  { id: "U3-41 場所の状態：他の旅行の場所を使用中の旅行で開く（旅行の無い場所も付け替える）", file: U3P, find: "tripId: cur.tripId, editable: gate.editable", replace: "tripId: cur.tripId ?? i.tripId, editable: gate.editable", tests: [U3PT] },
  { id: "U3-42 場所の状態：見るだけの人の追加の入口を denied にしない", file: U3P, find: "if (!gate.canWrite) return { kind: 'denied' };", replace: "", tests: [U3PT] },
  { id: "U3-43 場所の入口：既存の場所の入口でも旅行の引数（tripParam）を読む", file: U3P, find: "tripParam: isNew ? params.tripId ?? undefined : undefined,", replace: "tripParam: params.tripId ?? undefined,", tests: [U3PT] },
  { id: "U3-44 場所の座標：地図で選んだ座標の種類を device_gps にする", file: U3P, find: "return { lat: coordText(c.lat), lng: coordText(c.lng), coordSource: 'manual' };", replace: "return { lat: coordText(c.lat), lng: coordText(c.lng), coordSource: 'device_gps' };", tests: [U3PT] },
  { id: "U3-45 場所の入力：座標の種類が無ければ null のまま保存する", file: U3P, find: "coordSource: draft.coordSource ?? 'manual', tripId", replace: "coordSource: draft.coordSource, tripId", tests: [U3PT] },
  { id: "U3-46 場所の下書き：地図で選んだ地点を既存の場所の座標へ上書きする", file: U3P, find: "lat: place?.lat != null ? String(place.lat) : picked ? coordText(picked.lat) : '',", replace: "lat: picked ? coordText(picked.lat) : place?.lat != null ? String(place.lat) : '',", tests: [U3PT] },
  { id: "U3-47 場所の地図：ほかの旅行の場所のピンも出す", file: U3P, find: "p.id !== excludeId && p.tripId === tripId && hasCoordinate(p)", replace: "p.id !== excludeId && hasCoordinate(p)", tests: [U3PT] },
  { id: "U3-48 場所の下書き：触れない時も入力で値が変わる", file: U3P, find: "return fieldsEditable ? { ...draft, ...patch } : draft;", replace: "return { ...draft, ...patch };", tests: [U3PT] },
  { id: "U3-49 現在地：許可されなかった時の題を取れなかった時と同じにする", file: U3P, find: "title: r.status === 'denied' ? 'proplus.ui.location.denied.title' : 'proplus.ui.location.failed.title',", replace: "title: 'proplus.ui.location.failed.title',", tests: [U3PT] },
  { id: "U3-50 部品：追加の画面にも記録の紐付けの欄を出す", file: U3P, find: "showRecords: a.mode === 'edit',", replace: "showRecords: true,", tests: [U3PT] },
  { id: "U3-51 場所の操作：記録の紐付けの成功の値を紐付けの結果にする（追加した場所の id を失う）", file: U3PO, find: "{ ok: true as const, state: link.state, value: added.value }", replace: "{ ok: true as const, state: link.state, value: link.value as never }", tests: [U3PT] },
  { id: "U3-52 場所の操作：追加の保存に記録の紐付けを含めない", file: U3PO, find: "{ ok: true as const, state: link.state, value: added.value }", replace: "{ ok: true as const, state: added.state, value: added.value }", tests: [U3PT] },
  { id: "U3-53 場所の操作：記録を紐付けない追加でも紐付けを呼ぶ", file: U3PO, find: "if (!added.ok || linkHistoryId === null) return added;", replace: "if (!added.ok) return added;", tests: [U3PT] },
  { id: "U3-54 場所の操作：紐付けの付け外しを逆にする", file: U3PO, find: "linkedIds.has(historyId) ? null : placeId", replace: "linkedIds.has(historyId) ? placeId : null", tests: [U3PT] },
  { id: "U3-55 場所の操作：場所の削除が予定の削除を呼ぶ", file: U3PO, find: "proPlusOps.deletePlace(s, placeId, c)", replace: "proPlusOps.deleteEvent(s, placeId, c)", tests: [U3PT] },
  { id: "U3-56 検索：予定の行を押せない行に戻す", file: SCOREC, find: "case 'events': return { kind: 'route', pathname: '/proplus/event-edit', params: { id: key } };", replace: "case 'events': return { kind: 'none' };", tests: [SCORET, U3AT] },
  { id: "U3-57 検索：場所の行を押せない行に戻す", file: SCOREC, find: "case 'places': return { kind: 'route', pathname: '/proplus/place-edit', params: { id: key } };", replace: "case 'places': return { kind: 'none' };", tests: [SCORET, U3AT] },
  { id: "U3-58 検索：予定の行き先を予定の一覧にする", file: SCOREC, find: "pathname: '/proplus/event-edit', params: { id: key }", replace: "pathname: '/proplus/schedule', params: { id: key }", tests: [SCORET, U3AT] },
  { id: "U3-59 検索：場所の行き先に id を渡さない", file: SCOREC, find: "pathname: '/proplus/place-edit', params: { id: key }", replace: "pathname: '/proplus/place-edit', params: {}", tests: [SCORET, U3AT] },
  { id: "U3-60 画面（予定）：保存の入口の確かめ（saveEnabled）を外す", file: U3EDIT, find: "function commit() {\n    if (!controls.saveEnabled) return;\n", replace: "function commit() {\n", tests: [STATICT, U3ET] },
  { id: "U3-61 画面（予定）：追加の旅行の確かめ（requireTripId）を外す", file: U3EDIT, find: "{ leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null }", replace: "{ leaveOnSuccess: true, requireTripId: null }", tests: [U3ET] },
  { id: "U3-62 画面（予定）：削除を intent: 'delete' で流さない", file: U3EDIT, find: "{ leaveOnSuccess: true, intent: 'delete' }", replace: "{ leaveOnSuccess: true }", tests: [U3ET, STATICT] },
  { id: "U3-63 画面（予定）：戻り先を地図にする", file: U3EDIT, find: "const flow = useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } });", replace: "const flow = useApplyFlow({ fallback: { pathname: '/proplus/map', params: routeTripParams(route) } });", tests: [U3ET] },
  { id: "U3-64 画面（予定）：見つかりませんの案内を出さない", file: U3EDIT, find: "<Notice tone=\"danger\">{t('proplus.event.error.notFound')}</Notice>", replace: "", tests: [U3ET] },
  { id: "U3-65 画面（予定）：開いた時の旅行に固定しない（使用中の旅行が変わると別の旅行へ保存する）", file: U3EDIT, find: "if (settledPin !== pin) setPin(settledPin);", replace: "", tests: [STATICT, U3ET] },
  { id: "U3-66 画面（予定）：警告の案内を押すたびに出す", file: U3EDIT, find: "warnings.length > 0 && warnGate.current.tap()", replace: "warnings.length > 0", tests: [U3ET] },
  { id: "U3-67 画面（予定）：他の旅行の予定の名前の案内を出さない", file: U3EDIT, find: "otherTrip.name !== null ? t('proplus.event.edit.otherTrip', { name: otherTrip.name }) : t('proplus.event.edit.otherTripUnknown')", replace: "t('proplus.event.edit.otherTripUnknown')", tests: [U3ET] },
  { id: "U3-68 画面（予定）：予定を開き直してもフォームを作り直さない", file: U3EDIT, find: "key={`${id ?? 'new'}:${settledPin.key}`}", replace: "", tests: [U3ET] },
  { id: "U3-69 画面（場所）：保存の入口の確かめ（saveEnabled）を外す", file: U3PEDIT, find: "function save() {\n    if (!controls.saveEnabled) return;\n", replace: "function save() {\n", tests: [STATICT, U3PT] },
  { id: "U3-70 画面（場所）：追加の旅行の確かめ（requireTripId）を外す", file: U3PEDIT, find: "{ leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null }", replace: "{ leaveOnSuccess: true, requireTripId: null }", tests: [U3PT] },
  { id: "U3-71 画面（場所）：削除を intent: 'delete' で流さない", file: U3PEDIT, find: "{ leaveOnSuccess: true, intent: 'delete' }", replace: "{ leaveOnSuccess: true }", tests: [U3PT, STATICT] },
  { id: "U3-72 画面（場所）：戻り先を予定の一覧にする", file: U3PEDIT, find: "const flow = useApplyFlow({ fallback: { pathname: '/proplus/map', params: routeTripParams(route) } });", replace: "const flow = useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } });", tests: [U3PT] },
  { id: "U3-73 画面（場所）：見つかりませんの案内を出さない", file: U3PEDIT, find: "<Notice tone=\"danger\">{t('proplus.place.error.notFound')}</Notice>", replace: "", tests: [U3PT] },
  { id: "U3-74 画面（場所）：地図の長押しを見るだけの人にも受け付ける", file: U3PEDIT, find: "onLongPress={controls.fieldsEditable ? pickOnMap : undefined}", replace: "onLongPress={pickOnMap}", tests: [U3PT, ENTRYT] },
  { id: "U3-75 画面（場所）：現在地の座標の桁を変える（GX-18 の許可の1行）", file: U3PEDIT, find: "lat: outcome.lat.toFixed(6), lng: outcome.lng.toFixed(6)", replace: "lat: outcome.lat.toFixed(5), lng: outcome.lng.toFixed(6)", tests: [U3PT, GX18G3B] },
  { id: "U3-76 画面（場所）：現在地の座標の種類を manual にする", file: U3PEDIT, find: "coordSource: 'device_gps' });", replace: "coordSource: 'manual' });", tests: [U3PT] },
  { id: "U3-77 画面（場所）：開いた時の旅行に固定しない", file: U3PEDIT, find: "if (settledPin !== pin) setPin(settledPin);", replace: "", tests: [STATICT, U3PT] },
  { id: "U3-78 画面（場所）：追加の画面にも他の旅行の案内を出す", file: U3PEDIT, find: "formTripId: mode === 'edit' ? tripId : null", replace: "formTripId: tripId", tests: [U3PT] },
  { id: "U3-79 hook（現在地）：結果を core の判断（locationOutcome）を通さず渡す", file: "src/hooks/use-place-location.ts", find: "void getCurrentLocation().then((r) => done(locationOutcome(r)));", replace: "void getCurrentLocation().then((r) => done(r as never));", tests: [STATICT] },
  { id: "U3-80 hook（カレンダー）：外へ出る関数を足す（hook の本文の固定）", file: "src/hooks/use-event-calendar.ts", find: "import { addToDeviceCalendar, openExternalUrl } from '@/lib/proplus/device-services';", replace: "import { addToDeviceCalendar, openExternalUrl, getCurrentLocation } from '@/lib/proplus/device-services';", tests: [STATICT] },
  { id: "U3-81 静的な規則：予定の画面を操作の流れの規則の対象から外す", file: STATIC, find: "'attachments', 'event-edit', 'place-edit']", replace: "'attachments', 'place-edit']", tests: [STATICT, REMV] },
  { id: "U3-82 静的な規則：場所の画面を操作の流れの規則の対象から外す", file: STATIC, find: "'attachments', 'event-edit', 'place-edit']", replace: "'attachments', 'event-edit']", tests: [STATICT, REMV] },
  // 単位 4：独立検品の指摘（E17・P9・P8）
  { id: "U4-01 画面（予定）：戻り先を Pro+ のホームにする（検品 E17）", file: U3EDIT, find: "const flow = useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } });", replace: "const flow = useApplyFlow({ fallback: { pathname: '/proplus', params: routeTripParams(route) } });", tests: [U3ET] },
  { id: "U4-02 画面（場所）：戻り先を Pro+ のホームにする（検品 P9）", file: U3PEDIT, find: "const flow = useApplyFlow({ fallback: { pathname: '/proplus/map', params: routeTripParams(route) } });", replace: "const flow = useApplyFlow({ fallback: { pathname: '/proplus', params: routeTripParams(route) } });", tests: [U3PT] },
  { id: "U4-03 画面（場所）：記録の付け外しの確かめを外す（検品 P8）", file: U3PEDIT, find: "if (placeId === null || !controls.toggleLinkEnabled) return;", replace: "if (placeId === null) return;", tests: [U3PT] },
  { id: "U4-04 部品（場所）：記録の付け外しを閲覧のみの人にも呼ぶ", file: U3P, find: "toggleLinkEnabled: a.mode === 'edit' && a.editable,", replace: "toggleLinkEnabled: a.mode === 'edit',", tests: [U3PT] },
  { id: "U4-05 部品（場所）：記録の付け外しを追加の画面でも呼ぶ", file: U3P, find: "toggleLinkEnabled: a.mode === 'edit' && a.editable,", replace: "toggleLinkEnabled: a.editable,", tests: [U3PT] },
  { id: "U4-06 標準出力の規則：process の別名を見ない", file: "src/lib/test-raw-stdout-ast.test.mjs", find: "if (!isName && !isMember) add(n, 'process を値として使う（別名）');", replace: "", tests: ["src/lib/test-raw-stdout-ast.test.mjs"] },
  { id: "U4-07 標準出力の規則：process を値として使う形を process.<名前> と同じ扱いにする", file: "src/lib/test-raw-stdout-ast.test.mjs", find: "const isMember = isAccess(p) && p.expression === n;", replace: "const isMember = true;", tests: ["src/lib/test-raw-stdout-ast.test.mjs"] },
  { id: "U4-08 標準出力の規則：console を値として使う形を見ない", file: "src/lib/test-raw-stdout-ast.test.mjs", find: "add(n, 'console を値として使う');", replace: "", tests: ["src/lib/test-raw-stdout-ast.test.mjs"] },
  // 単位 5：「記録として保存」で渡す名前の受け口（PP-06）
  { id: "U5-01 受け口の核：文字列でない値も受ける", file: "src/utils/record-name-handoff-core.ts", find: "if (typeof raw !== 'string') return null;", replace: "if (typeof raw !== 'string') raw = String(raw);", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-02 受け口の核：改行・制御文字を空白にせず取り除く", file: "src/utils/record-name-handoff-core.ts", find: "mapped += isControl(c) ? ' ' : raw[i];", replace: "mapped += isControl(c) ? '' : raw[i];", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-03 受け口の核：制御文字を残す", file: "src/utils/record-name-handoff-core.ts", find: "mapped += isControl(c) ? ' ' : raw[i];", replace: "mapped += raw[i];", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-04 受け口の核：方向の制御文字を取り除かない", file: "src/utils/record-name-handoff-core.ts", find: "if (isBidiControl(c)) continue;", replace: "", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-05 受け口の核：連続した空白を畳まない", file: "src/utils/record-name-handoff-core.ts", find: "const flat = trimEdges(mapped.replace(/\\s+/g, ' '));", replace: "const flat = trimEdges(mapped);", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-06 受け口の核：前後の空白を除かない", file: "src/utils/record-name-handoff-core.ts", find: "const flat = trimEdges(mapped.replace(/\\s+/g, ' '));", replace: "const flat = mapped.replace(/\\s+/g, ' ');", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-07 受け口の核：上限で切らない", file: "src/utils/record-name-handoff-core.ts", find: "const cut = trimEdges(cutUtf16(flat, MEMO_MAX_LENGTH));", replace: "const cut = trimEdges(flat);", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-08 受け口の核：上限を1つ大きくする", file: "src/utils/record-name-handoff-core.ts", find: "cutUtf16(flat, MEMO_MAX_LENGTH)", replace: "cutUtf16(flat, MEMO_MAX_LENGTH + 1)", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-09 受け口の核：対の文字の途中で切る", file: "src/utils/record-name-handoff-core.ts", find: "if (last >= 0xd800 && last <= 0xdbff) end -= 1;", replace: "if (false) end -= 1;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-10 受け口の核：切った後の末尾の空白を除かない", file: "src/utils/record-name-handoff-core.ts", find: "const cut = trimEdges(cutUtf16(flat, MEMO_MAX_LENGTH));", replace: "const cut = cutUtf16(flat, MEMO_MAX_LENGTH);", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-11 受け口の核：空になる名前を空文字で返す", file: "src/utils/record-name-handoff-core.ts", find: "return hasVisibleChar(cut) ? cut : null;", replace: "return cut;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-12 受け口の核：制御文字の範囲の上端を1つ下げる", file: "src/utils/record-name-handoff-core.ts", find: "c <= 0x1f ||", replace: "c <= 0x1e ||", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-13 受け口の核：C1 制御文字の範囲を狭める", file: "src/utils/record-name-handoff-core.ts", find: "(c >= 0x7f && c <= 0x9f)", replace: "(c >= 0x7f && c <= 0x9e)", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-14 受け口の核：DEL（0x7f）を制御文字にしない", file: "src/utils/record-name-handoff-core.ts", find: "(c >= 0x7f && c <= 0x9f)", replace: "(c >= 0x80 && c <= 0x9f)", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-15 受け口の核：置く物を作る時に空の名前も置く", file: "src/utils/record-name-handoff-core.ts", find: "return name === null ? null : { name, at: now };", replace: "return { name: name ?? '', at: now };", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-16 受け口の核：古い値も入れる", file: "src/utils/record-name-handoff-core.ts", find: "return age >= 0 && age <= HANDOFF_TTL_MS ? pending.name : null;", replace: "return pending.name;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-17 受け口の核：ちょうどの時間を捨てる", file: "src/utils/record-name-handoff-core.ts", find: "age <= HANDOFF_TTL_MS", replace: "age < HANDOFF_TTL_MS", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-18 受け口の核：時計が戻った値も入れる", file: "src/utils/record-name-handoff-core.ts", find: "return age >= 0 && age <= HANDOFF_TTL_MS", replace: "return age <= HANDOFF_TTL_MS", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-19 受け口の核：有効な時間を長くする", file: "src/utils/record-name-handoff-core.ts", find: "export const HANDOFF_TTL_MS = 30_000;", replace: "export const HANDOFF_TTL_MS = 3_000_000;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-20 受け口の核：入力済みのメモを上書きする", file: "src/utils/record-name-handoff-core.ts", find: "return hasVisibleChar(currentMemo) ? currentMemo : name;", replace: "return name;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-21 受け口の核：空白だけのメモを入力済みとみなす", file: "src/utils/record-name-handoff-core.ts", find: "return hasVisibleChar(currentMemo) ? currentMemo : name;", replace: "return currentMemo !== '' ? currentMemo : name;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-22 置き場：取り出しても空にしない（読み捨てない）", file: "src/stores/record-name-handoff.ts", find: "  pending = null;\n  return freshRecordName", replace: "  return freshRecordName", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-23 置き場：古い値の確かめを外す", file: "src/stores/record-name-handoff.ts", find: "return freshRecordName(taken, now);", replace: "return taken === null ? null : taken.name;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-24 置き場：空の名前を置いても前の物を消さない（小-A・N31）", file: "src/stores/record-name-handoff.ts", find: "  pending = next;", replace: "  if (next !== null) pending = next;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-25 置き場：名前の形を整えずに置く", file: "src/stores/record-name-handoff.ts", find: "const next = makePendingRecordName(raw, now);", replace: "const next = typeof raw === 'string' ? { name: raw, at: now } : null;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-26 置き場：置く時刻を固定にする", file: "src/stores/record-name-handoff.ts", find: "const next = makePendingRecordName(raw, now);", replace: "const next = makePendingRecordName(raw, 0);", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-27 カメラのタブ：入力済みでも名前で置き換える", file: "src/app/(tabs)/index.tsx", find: "setMemo((cur) => applyHandoffToMemo(cur, handoffName));", replace: "setMemo(handoffName);", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-28 カメラのタブ：取り出した結果が無い時もメモを更新する", file: "src/app/(tabs)/index.tsx", find: "if (handoffName !== null) setMemo(", replace: "setMemo(", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-29 カメラのタブ：時計を固定にする（古い値の判定が効かない）", file: "src/app/(tabs)/index.tsx", find: "takeRecordName()", replace: "takeRecordName(0)", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-30 カメラのタブ：置く入口も import する", file: "src/app/(tabs)/index.tsx", find: "import { takeRecordName } from '@/stores/record-name-handoff';", replace: "import { putRecordName, takeRecordName } from '@/stores/record-name-handoff';", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-31 リストの画面：名前を置かずに開く", file: "src/app/proplus/lists.tsx", find: "    putRecordName(h.params.memo); // 名前だけをメモリへ置く（1回で読み捨て。カメラのタブが取り出す）\n", replace: "", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-32 リストの画面：移動の後で置く", file: "src/app/proplus/lists.tsx", find: "    putRecordName(h.params.memo); // 名前だけをメモリへ置く（1回で読み捨て。カメラのタブが取り出す）\n    router.navigate(internalHref(h));\n", replace: "    router.navigate(internalHref(h));\n    putRecordName(h.params.memo);\n", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-33 リストの画面：タップの門を通る前に置く", file: "src/app/proplus/lists.tsx", find: "    if (!tapGate.current.tap()) return;\n    putRecordName(", replace: "    putRecordName(", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-34 リストの画面：核が作った名前でなく項目の題名をそのまま置く", file: "src/app/proplus/lists.tsx", find: "putRecordName(h.params.memo);", replace: "putRecordName(JSON.stringify(h));", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U5-35 置き場：永続の置き場（kv）を読み込む", file: "src/stores/record-name-handoff.ts", find: "let pending: PendingRecordName | null = null;", replace: "import { kv } from '@/lib/kv';\nlet pending: PendingRecordName | null = null;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-01 受け口の核：先頭の幅の無い文字を落とさない", file: "src/utils/record-name-handoff-core.ts", find: "while (a < b && (isZeroWidth(s.charCodeAt(a)) || isSpaceChar(s[a]))) a += 1;", replace: "while (a < b && isSpaceChar(s[a])) a += 1;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-02 受け口の核：末尾の幅の無い文字を落とさない", file: "src/utils/record-name-handoff-core.ts", find: "while (b > a && (isZeroWidth(s.charCodeAt(b - 1)) || isSpaceChar(s[b - 1]))) b -= 1;", replace: "while (b > a && isSpaceChar(s[b - 1])) b -= 1;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-03 受け口の核：幅の無い文字だけの名前を見える文字ありとみなす", file: "src/utils/record-name-handoff-core.ts", find: "if (!isZeroWidth(s.charCodeAt(i)) && !isSpaceChar(s[i])) return true;", replace: "if (!isSpaceChar(s[i])) return true;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-04 受け口の核：U+200B を幅の無い文字にしない", file: "src/utils/record-name-handoff-core.ts", find: "c === 0x200b || ", replace: "", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-05 受け口の核：U+200C を幅の無い文字にしない", file: "src/utils/record-name-handoff-core.ts", find: "c === 0x200c || ", replace: "", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-06 受け口の核：U+200D（ZWJ）を幅の無い文字にしない", file: "src/utils/record-name-handoff-core.ts", find: "c === 0x200d || ", replace: "", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-07 受け口の核：U+2060 を幅の無い文字にしない", file: "src/utils/record-name-handoff-core.ts", find: "c === 0x2060 || ", replace: "", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-08 受け口の核：空白だけの名前を見える文字ありとみなす", file: "src/utils/record-name-handoff-core.ts", find: "if (!isZeroWidth(s.charCodeAt(i)) && !isSpaceChar(s[i])) return true;", replace: "if (!isZeroWidth(s.charCodeAt(i))) return true;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-09 受け口の核：名前の中の ZWJ も消す（絵文字の並びが壊れる）", file: "src/utils/record-name-handoff-core.ts", find: "if (isBidiControl(c)) continue;", replace: "if (isBidiControl(c) || c === 0x200d) continue;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-10 受け口の核：対になっていない上位サロゲートを残す", file: "src/utils/record-name-handoff-core.ts", find: "continue; // 対になっていない上位は落とす", replace: "mapped += raw[i]; continue;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-11 受け口の核：対になっていない下位サロゲートを残す", file: "src/utils/record-name-handoff-core.ts", find: "if (c >= 0xdc00 && c <= 0xdfff) continue; // 対になっていない下位は落とす", replace: "if (false) continue;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-12 受け口の核：上位の次が下位かを確かめずに対とみなす", file: "src/utils/record-name-handoff-core.ts", find: "if (next >= 0xdc00 && next <= 0xdfff) {", replace: "if (true) {", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-13 受け口の核：対になっているサロゲートも落とす", file: "src/utils/record-name-handoff-core.ts", find: "mapped += raw[i] + raw[i + 1];", replace: "mapped += '';", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-14 受け口の核：幅の無い文字だけのメモを入力済みとみなす（手入力の空白の規則へ戻す）", file: "src/utils/record-name-handoff-core.ts", find: "return hasVisibleChar(currentMemo) ? currentMemo : name;", replace: "return currentMemo.trim() !== '' ? currentMemo : name;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-15 置き場：取り出した値が新しい時だけ置き場を空にする（N30）", file: "src/stores/record-name-handoff.ts", find: "  const taken = pending;\n  pending = null;\n  return freshRecordName(taken, now);", replace: "  const taken = pending;\n  const fresh = freshRecordName(taken, now);\n  if (fresh !== null) pending = null;\n  return fresh;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-16 置き場：置く時に空の名前なら置き場を触らない（小-A）", file: "src/stores/record-name-handoff.ts", find: "  pending = next;", replace: "  if (next === null) return;\n  pending = next;", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-17 送り側：整えた結果が空でも導線を出す", file: "src/lib/proplus/lists-screen-core.ts", find: "if (memo === null) return null;", replace: "if (memo === null) return { pathname: RECORD_SAVE_PATHNAME, params: { memo: trimmed(item.title) } };", tests: ["src/lib/proplus/lists-screen-view.test.mjs","src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-18 送り側：受け口と別の整え方（題名の前後の空白だけ除く）", file: "src/lib/proplus/lists-screen-core.ts", find: "const memo = sanitizeHandoffName(item.title);", replace: "const memo = trimmed(item.title) === '' ? null : trimmed(item.title);", tests: ["src/lib/proplus/lists-screen-view.test.mjs","src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-19 送り側：上限を1つ小さくする", file: "src/lib/proplus/lists-screen-core.ts", find: "const memo = sanitizeHandoffName(item.title);", replace: "const sn = sanitizeHandoffName(item.title);\n  const memo = sn === null ? null : sn.slice(0, 99);", tests: ["src/lib/proplus/lists-screen-view.test.mjs","src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-20 静的：置き場に setTimeout を足す（N35）", file: "src/stores/record-name-handoff.ts", find: "let pending: PendingRecordName | null = null;", replace: "let pending: PendingRecordName | null = null;\nsetTimeout(() => {}, 0);", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-21 静的：置き場に setInterval を足す（N35）", file: "src/stores/record-name-handoff.ts", find: "let pending: PendingRecordName | null = null;", replace: "let pending: PendingRecordName | null = null;\nsetInterval(() => {}, 1000).unref();", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-22 静的：核に setImmediate を足す（N35）", file: "src/utils/record-name-handoff-core.ts", find: "export const HANDOFF_TTL_MS = 30_000;", replace: "export const HANDOFF_TTL_MS = 30_000;\nsetImmediate(() => {});", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-23 静的：核に requestAnimationFrame を足す（N35）", file: "src/utils/record-name-handoff-core.ts", find: "export const HANDOFF_TTL_MS = 30_000;", replace: "export const HANDOFF_TTL_MS = 30_000;\nif (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => {});", tests: ["src/utils/record-name-handoff.test.mjs"] },
  { id: "U6-24 標準出力の規則：process[式] を見つけない（N60）", file: "src/lib/test-raw-stdout-ast.test.mjs", find: "if (ts.isElementAccessExpression(n) && isId(n.expression, 'process') && nameOf(n) === null) add(n, 'process[式]');", replace: "", tests: ["src/lib/test-raw-stdout-ast.test.mjs"] },
  { id: "U6-25 標準出力の規則：{ process: p } = obj を誤検出する", file: "src/lib/test-raw-stdout-ast.test.mjs", find: "(p.name === n || p.propertyName === n)", replace: "p.name === n", tests: ["src/lib/test-raw-stdout-ast.test.mjs"] },
  { id: "U7-01 日の見出し：月を 1 ずらす（m - 1 を m に）", file: "src/lib/proplus/schedule-nav-core.ts", find: "new Date(Date.UTC(y, m - 1, d)).getUTCDay();", replace: "new Date(Date.UTC(y, m, d)).getUTCDay();", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-02 日の見出し：曜日の添字を 0 に固定", file: "src/lib/proplus/schedule-nav-core.ts", find: "weekday: t(WEEKDAY_SHORT_KEYS[w]) });\n}\n\n// ─── 外から来る値", replace: "weekday: t(WEEKDAY_SHORT_KEYS[0]) });\n}\n\n// ─── 外から来る値", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-03 日の見出し：端末の時刻帯で曜日を求める（getUTCDay を getDay に）", file: "src/lib/proplus/schedule-nav-core.ts", find: ").getUTCDay();\n  return t(", replace: ").getDay();\n  return t(", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-04 date：最小の年を 1 年広げる（<）", file: "src/lib/proplus/schedule-nav-core.ts", find: "y < DATE_PARAM_MIN_YEAR", replace: "y < DATE_PARAM_MIN_YEAR - 1", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-05 date：最小の年を含めない（<=）", file: "src/lib/proplus/schedule-nav-core.ts", find: "y < DATE_PARAM_MIN_YEAR", replace: "y <= DATE_PARAM_MIN_YEAR", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-06 date：最大の年を含めない（>=）", file: "src/lib/proplus/schedule-nav-core.ts", find: "y > DATE_PARAM_MAX_YEAR", replace: "y >= DATE_PARAM_MAX_YEAR", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-07 date：最大の年を 1 年広げる", file: "src/lib/proplus/schedule-nav-core.ts", find: "y > DATE_PARAM_MAX_YEAR", replace: "y > DATE_PARAM_MAX_YEAR + 1", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-08 date：13 月を通す", file: "src/lib/proplus/schedule-nav-core.ts", find: "mo < 1 || mo > 12 || d < 1) return false;", replace: "mo < 1 || mo > 13 || d < 1) return false;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-09 date：0 日を通す", file: "src/lib/proplus/schedule-nav-core.ts", find: "mo < 1 || mo > 12 || d < 1) return false;", replace: "mo < 1 || mo > 12 || d < 0) return false;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-10 date：月末の日を通さない（<）", file: "src/lib/proplus/schedule-nav-core.ts", find: "return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();\n}\n\n/** `date` の検査", replace: "return d < new Date(Date.UTC(y, mo, 0)).getUTCDate();\n}\n\n/** `date` の検査", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-11 date：月ごとの日数を見ない（31 日まで通す）", file: "src/lib/proplus/schedule-nav-core.ts", find: "return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();\n}\n\n/** `date` の検査", replace: "return d <= 31;\n}\n\n/** `date` の検査", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-12 date：末尾の固定をやめる（$ を外す）", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (typeof s !== 'string') return false;\n  const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(s);", replace: "if (typeof s !== 'string') return false;\n  const m = /^(\\d{4})-(\\d{2})-(\\d{2})/.exec(s);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-13 date：先頭の固定をやめる（^ を外す）", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (typeof s !== 'string') return false;\n  const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(s);", replace: "if (typeof s !== 'string') return false;\n  const m = /(\\d{4})-(\\d{2})-(\\d{2})$/.exec(s);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-14 date：日を 1 桁も通す", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (typeof s !== 'string') return false;\n  const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(s);", replace: "if (typeof s !== 'string') return false;\n  const m = /^(\\d{4})-(\\d{2})-(\\d{1,2})$/.exec(s);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-15 date：文字列かの検査をやめる（配列を通す）", file: "src/lib/proplus/schedule-nav-core.ts", find: "export function isRealDate(s: unknown): s is string {\n  if (typeof s !== 'string') return false;", replace: "export function isRealDate(s: unknown): s is string {\n  if (false) return false;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-16 date：検査せずそのまま返す", file: "src/lib/proplus/schedule-nav-core.ts", find: "return isRealDate(raw) ? raw : null;", replace: "return typeof raw === 'string' ? raw : null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-17 event：別の旅行の予定を通す", file: "src/lib/proplus/schedule-nav-core.ts", find: "e.id === raw && e.tripId === tripId && isLive(e)", replace: "e.id === raw && isLive(e)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-18 event：消された予定を通す", file: "src/lib/proplus/schedule-nav-core.ts", find: "e.id === raw && e.tripId === tripId && isLive(e)", replace: "e.id === raw && e.tripId === tripId", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-19 event：大文字小文字を区別しない", file: "src/lib/proplus/schedule-nav-core.ts", find: "events.find((e) => e.id === raw &&", replace: "events.find((e) => e.id.toLowerCase() === raw.toLowerCase() &&", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-20 event：前後の空白を捨てて比べる", file: "src/lib/proplus/schedule-nav-core.ts", find: "events.find((e) => e.id === raw &&", replace: "events.find((e) => e.id === raw.trim() &&", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-21 place：別の旅行の場所を通す", file: "src/lib/proplus/schedule-nav-core.ts", find: "p.id === raw && p.tripId === activeTripId && isLive(p)", replace: "p.id === raw && isLive(p)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-22 place：消された場所を通す", file: "src/lib/proplus/schedule-nav-core.ts", find: "p.id === raw && p.tripId === activeTripId && isLive(p)", replace: "p.id === raw && p.tripId === activeTripId", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-23 place：旅行が決まっていなくても通す（旅行なしの場所）", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (typeof raw !== 'string' || raw === '' || activeTripId === null) return null;\n  return places.find", replace: "if (typeof raw !== 'string' || raw === '') return null;\n  return places.find", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-24 門：読み込みが止まっていても開く", file: "src/lib/proplus/schedule-nav-core.ts", find: "return { open: canViewProPlusData(access) && !blockedReason };", replace: "return { open: canViewProPlusData(access) };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-25 門：閲覧のみ（read_only）を閉じる", file: "src/lib/proplus/schedule-nav-core.ts", find: "return { open: canViewProPlusData(access) && !blockedReason };", replace: "return { open: access === 'full' && !blockedReason };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-26 門：常に開く", file: "src/lib/proplus/schedule-nav-core.ts", find: "return { open: canViewProPlusData(access) && !blockedReason };", replace: "return { open: true };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-27 日の並び：上限を 1 日増やす（61）", file: "src/lib/proplus/schedule-nav-core.ts", find: "export const TRIP_RANGE_MAX_DAYS = 60;", replace: "export const TRIP_RANGE_MAX_DAYS = 61;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-28 日の並び：上限ちょうどの日数を除く（>=）", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (out.length > TRIP_RANGE_MAX_DAYS) return [];", replace: "if (out.length >= TRIP_RANGE_MAX_DAYS) return [];", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-29 日の並び：上限を超えても切り詰めて返す", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (out.length > TRIP_RANGE_MAX_DAYS) return [];", replace: "if (out.length > TRIP_RANGE_MAX_DAYS) return out;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-30 日の並び：1 日だけの日程を除く（>=）", file: "src/lib/proplus/schedule-nav-core.ts", find: "range.startDate > range.endDate) return [];", replace: "range.startDate >= range.endDate) return [];", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-31 日の並び：日程の最後の日を落とす（<）", file: "src/lib/proplus/schedule-nav-core.ts", find: "d <= range.endDate; d = addDays(d, 1)", replace: "d < range.endDate; d = addDays(d, 1)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-32 日の並び：昇順に並べない", file: "src/lib/proplus/schedule-nav-core.ts", find: "return [...set].sort();", replace: "return [...set];", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-33 日の並び：実在しない日の予定も入れる", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (isRealDateAnyYear(d.date)) set.add(d.date);", replace: "set.add(d.date);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-34 日の並び：日程の日を足さない", file: "src/lib/proplus/schedule-nav-core.ts", find: "const set = new Set<string>(tripRangeDays(range));", replace: "const set = new Set<string>();", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-35 日の並び：予定の日を足さない", file: "src/lib/proplus/schedule-nav-core.ts", find: "for (const d of days) if (isRealDateAnyYear(d.date)) set.add(d.date);", replace: "", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-36 今日：読めない時刻帯の代わりを東京にする", file: "src/lib/proplus/schedule-nav-core.ts", find: ": 'UTC');\n}", replace: ": 'Asia/Tokyo');\n}", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-37 今日：旅行の時刻帯を使わず UTC に固定", file: "src/lib/proplus/schedule-nav-core.ts", find: "return localDateIn(nowMs, typeof tz === 'string' && isValidTimeZone(tz) ? tz : 'UTC');", replace: "return localDateIn(nowMs, 'UTC');", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-38 今日：読めない時刻帯を検査しない", file: "src/lib/proplus/schedule-nav-core.ts", find: "typeof tz === 'string' && isValidTimeZone(tz) ? tz : 'UTC'", replace: "typeof tz === 'string' ? tz : 'UTC'", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-39 最初の日：date を予定より先に見る", file: "src/lib/proplus/schedule-nav-core.ts", find: "for (const d of [args.eventDay, args.dateParam]) {", replace: "for (const d of [args.dateParam, args.eventDay]) {", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-40 最初の日：今日を date より先に見る", file: "src/lib/proplus/schedule-nav-core.ts", find: "for (const d of [args.eventDay, args.dateParam]) {", replace: "for (const d of [args.eventDay, args.today, args.dateParam]) {", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-41 最初の日：並びに無い日も選ぶ", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (d !== null && dayList.includes(d))", replace: "if (d !== null)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-42 最初の日：今日を見ない", file: "src/lib/proplus/schedule-nav-core.ts", find: "  if (args.today !== null && args.dayList.includes(args.today) && args.eventDays.includes(args.today)) return { kind: 'day', date: args.today };\n", replace: "", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-43 前後：すべてから前の日へ動ける", file: "src/lib/proplus/schedule-nav-core.ts", find: "return dir === 1 ? { kind: 'day', date: dayList[0] } : null;", replace: "return { kind: 'day', date: dayList[0] };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-44 前後：先頭の前を末尾へ回す", file: "src/lib/proplus/schedule-nav-core.ts", find: "return j >= 0 && j < dayList.length ? { kind: 'day', date: dayList[j] } : null;", replace: "return { kind: 'day', date: dayList[(j + dayList.length) % dayList.length] };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-45 前後：先頭の前から動ける（下限を見ない）", file: "src/lib/proplus/schedule-nav-core.ts", find: "return j >= 0 && j < dayList.length ?", replace: "return j < dayList.length ?", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-46 前後：末尾の次から動ける（上限を含める）", file: "src/lib/proplus/schedule-nav-core.ts", find: "return j >= 0 && j < dayList.length ?", replace: "return j >= 0 && j <= dayList.length ?", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-47 前後：並びに無い日の前を先頭の日にする（reverse を外す）", file: "src/lib/proplus/schedule-nav-core.ts", find: "[...dayList].reverse().find((d) => d < sel.date)", replace: "dayList.find((d) => d < sel.date)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-48 表示：門が閉じていても日の並びを出す", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (!args.open) {", replace: "if (false) {", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-49 表示：門が閉じている時の一覧を空にする", file: "src/lib/proplus/schedule-nav-core.ts", find: "visibleDays: args.days, emptyDay: null, targetEventId: null, prev: null, next: null, source: 'closed'", replace: "visibleDays: [], emptyDay: null, targetEventId: null, prev: null, next: null, source: 'closed'", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-50 表示：並びに無い日の選びを使う", file: "src/lib/proplus/schedule-nav-core.ts", find: "(args.picked.kind === 'all' || dayList.includes(args.picked.date))", replace: "(args.picked.kind === 'all' || true)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-51 表示：すべてでも一覧を複製する（今の一覧と同一でなくなる）", file: "src/lib/proplus/schedule-nav-core.ts", find: "const visibleDays = selection.kind === 'all' ? args.days :", replace: "const visibleDays = selection.kind === 'all' ? args.days.map((d) => d) :", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-52 表示：選んだ日以外を出す", file: "src/lib/proplus/schedule-nav-core.ts", find: "args.days.filter((d) => d.date === selection.date);", replace: "args.days.filter((d) => d.date !== selection.date);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-53 表示：予定の無い日の判定をずらす", file: "src/lib/proplus/schedule-nav-core.ts", find: "selection.kind === 'day' && visibleDays.length === 0 ? selection.date : null", replace: "selection.kind === 'day' && visibleDays.length === 1 ? selection.date : null", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-54 表示：目立たせる予定を出さない", file: "src/lib/proplus/schedule-nav-core.ts", find: "targetEventId: target ? target.id : null,", replace: "targetEventId: null,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-55 表示：予定の日を求める切り出しをずらす", file: "src/lib/proplus/schedule-nav-core.ts", find: "const eventDay = target ? target.startsLocal.slice(0, 10) : null;", replace: "const eventDay = target ? target.startsLocal.slice(0, 9) : null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-56 表示：前の日の向きを逆にする", file: "src/lib/proplus/schedule-nav-core.ts", find: "prev: stepSelection(dayList, selection, -1),", replace: "prev: stepSelection(dayList, selection, 1),", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-57 表示：外から来た date を使わない", file: "src/lib/proplus/schedule-nav-core.ts", find: "const dateParam = parseDateParam(args.rawDate);", replace: "const dateParam = null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-58 表示：外から来た event を検査せずに id で拾う", file: "src/lib/proplus/schedule-nav-core.ts", find: "const target = parseEventParam(args.rawEvent, args.events, args.tripId);", replace: "const target = args.events.find((e) => e.id === args.rawEvent) ?? null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-59 印：型の違う値を同じ印にする（文字列を区別しない）", file: "src/lib/proplus/schedule-nav-core.ts", find: "(typeof v === 'string' ? `s:${v}` : v === undefined ? 'u' : 'x')", replace: "(typeof v === 'string' ? 's' : v === undefined ? 'u' : 'x')", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-60 行き先：日付の切り出しをずらす", file: "src/lib/proplus/schedule-nav-core.ts", find: "params: { date: e.startsLocal.slice(0, 10), event: e.id } };", replace: "params: { date: e.startsLocal.slice(0, 7), event: e.id } };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-61 行き先：予定の id を落とす", file: "src/lib/proplus/schedule-nav-core.ts", find: "params: { date: e.startsLocal.slice(0, 10), event: e.id } };", replace: "params: { date: e.startsLocal.slice(0, 10), event: '' } };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-62 行き先：予定の画面の経路をずらす", file: "src/lib/proplus/schedule-nav-core.ts", find: "export const SCHEDULE_PATHNAME = '/proplus/schedule' as const;", replace: "export const SCHEDULE_PATHNAME = '/proplus/schedules' as const;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-63 行き先：座標の無い場所にも導線を出す", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (p === null || !hasCoordinate(p)) return null;", replace: "if (p === null) return null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-64 行き先：他の旅行の場所にも導線を出す", file: "src/lib/proplus/schedule-nav-core.ts", find: "const p = parsePlaceParam(placeId, places, tripId);", replace: "const p = places.find((x) => x.id === placeId) ?? null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-65 場所の予定：最大の件数を 6 件に増やす", file: "src/lib/proplus/schedule-nav-core.ts", find: "export const PLACE_EVENTS_MAX = 5;", replace: "export const PLACE_EVENTS_MAX = 6;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-66 場所の予定：最大の件数を 4 件に減らす", file: "src/lib/proplus/schedule-nav-core.ts", find: "export const PLACE_EVENTS_MAX = 5;", replace: "export const PLACE_EVENTS_MAX = 4;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-67 場所の予定：別の旅行の予定を数える", file: "src/lib/proplus/schedule-nav-core.ts", find: "tripId).flatMap((d) => d.events);", replace: "undefined).flatMap((d) => d.events);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-68 場所の予定：別の場所の予定を数える", file: "src/lib/proplus/schedule-nav-core.ts", find: "groupEventsByDay(args.events.filter((e) => e.placeId === args.placeId), tripId)", replace: "groupEventsByDay([...args.events], tripId)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-69 場所の予定：groupEventsByDay を使わず入力順のまま（消された予定も数える）", file: "src/lib/proplus/schedule-nav-core.ts", find: "groupEventsByDay(args.events.filter((e) => e.placeId === args.placeId), tripId).flatMap((d) => d.events);", replace: "args.events.filter((e) => e.placeId === args.placeId && e.tripId === tripId);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-70 場所の予定：日の並びを逆にする", file: "src/lib/proplus/schedule-nav-core.ts", find: "tripId).flatMap((d) => d.events);", replace: "tripId).reverse().flatMap((d) => d.events);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-71 場所の予定：同じ日の中の並びを逆にする", file: "src/lib/proplus/schedule-nav-core.ts", find: "tripId).flatMap((d) => d.events);", replace: "tripId).flatMap((d) => [...d.events].reverse());", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-72 場所の予定：残りの件数を数え違える", file: "src/lib/proplus/schedule-nav-core.ts", find: "more: list.length - rows.length };", replace: "more: list.length - PLACE_EVENTS_MAX };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-73 場所の予定：合計を行の数にする", file: "src/lib/proplus/schedule-nav-core.ts", find: "return { total: list.length, rows, more", replace: "return { total: rows.length, rows, more", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-74 場所の予定：行の副を日付でなく題にする", file: "src/lib/proplus/schedule-nav-core.ts", find: "sub: formatDayLabel(e.startsLocal.slice(0, 10), args.t),", replace: "sub: e.title,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-75 静的：核に Date.now を足す", file: "src/lib/proplus/schedule-nav-core.ts", find: "export const ALL_DAYS: DaySelection = { kind: 'all' };", replace: "export const ALL_DAYS: DaySelection = { kind: 'all' };\nexport const _clock = Date.now();", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-76 静的：核に localeCompare を足す", file: "src/lib/proplus/schedule-nav-core.ts", find: "tripId).flatMap((d) => d.events);", replace: "tripId).flatMap((d) => d.events).sort((a, b) => a.id.localeCompare(b.id));", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U7-77 画面：門の結果を使わず常に開く", file: "src/app/proplus/schedule.tsx", find: "open: gate.open,\n    days,", replace: "open: true,\n    days,", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-78 画面：門に外から来る値を混ぜる", file: "src/app/proplus/schedule.tsx", find: "const gate = navGate(access, blockedReason);", replace: "const gate = navGate(access, params.date ? null : blockedReason);", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-79 画面：外から来る値を検査せず文字にして渡す", file: "src/app/proplus/schedule.tsx", find: "rawDate: params.date,", replace: "rawDate: String(params.date),", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-80 画面：地図への導線を門に関わらず出す", file: "src/app/proplus/schedule.tsx", find: "const mapHref = gate.open && shownTripId !== null ? routeMapHref(", replace: "const mapHref = shownTripId !== null ? routeMapHref(", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-81 画面：一覧を core でなく days から出す", file: "src/app/proplus/schedule.tsx", find: "view.visibleDays.map((d) => (", replace: "days.map((d) => (", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-82 画面：前の操作の選びを入り直しでも使う", file: "src/app/proplus/schedule.tsx", find: "picked !== null && picked.key === key ? picked.selection : null", replace: "picked !== null ? picked.selection : null", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-83 画面：目立たせる行を取り違える", file: "src/app/proplus/schedule.tsx", find: "const isTarget = e.id === view.targetEventId;", replace: "const isTarget = e.id !== view.targetEventId;", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-84 画面：読み上げに印を足さない", file: "src/app/proplus/schedule.tsx", find: "accessibilityLabel={isTarget ? joinSubParts([title, sub, note, t('proplus.schedule.target')], t) : undefined}", replace: "accessibilityLabel={undefined}", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-85 画面：端でも前の日を押せる", file: "src/app/proplus/schedule.tsx", find: "disabled={view.prev === null}", replace: "disabled={false}", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-86 画面：今日を端末の時刻帯で決める", file: "src/app/proplus/schedule.tsx", find: "todayInTimeZone(nowMs, tripTimeZone({ events: data.events, tripId: shownTripId, nowMs, deviceTz: tz }))", replace: "todayInTimeZone(nowMs, tz)", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-87 画面：行の題の式を変える", file: "src/app/proplus/schedule.tsx", find: "title: e.title })", replace: "title: e.title + '!' })", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-88 画面：地図への導線を URL の連結で作る", file: "src/app/proplus/schedule.tsx", find: "onPress: () => router.push(internalHref(mapHref)),", replace: "onPress: () => router.push('/proplus/map?place=' + e.placeId),", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-89 地図：門を見ずに外から来た場所を選ぶ", file: "src/app/proplus/map.tsx", find: "gate.open ? parsePlaceParam(", replace: "true ? parsePlaceParam(", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-90 地図：外から来た場所を検査せずに選ぶ", file: "src/app/proplus/map.tsx", find: "parsePlaceParam(params.place, data.places, shownTripId)", replace: "data.places.find((p) => p.id === params.place) ?? null", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-91 予定の編集：座標の無い場所にも地図の導線を出す", file: "src/app/proplus/event-edit.tsx", find: "{mapHref !== null && <GhostButton", replace: "{true && <GhostButton", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-92 場所の画面：0 件でも節を出す", file: "src/app/proplus/place-edit.tsx", find: "placeEvents.total > 0 &&", replace: "true &&", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-93 場所の画面：「さらに n 件」を常に出す", file: "src/app/proplus/place-edit.tsx", find: "placeEvents.more > 0 &&", replace: "true &&", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-94 部品：本体の押せる部品に地図のリンクを入れ子にする", file: "src/components/proplus/proplus-ui.tsx", find: "      {highlighted && badge ? <ThemedText style={styles.rowBadge}>{badge}</ThemedText> : null}\n    </Pressable>", replace: "      {highlighted && badge ? <ThemedText style={styles.rowBadge}>{badge}</ThemedText> : null}\n      {action ? <Pressable onPress={action.onPress}><ThemedText>{action.label}</ThemedText></Pressable> : null}\n    </Pressable>", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-95 部品：目立たせる行の選択の状態を伝えない", file: "src/components/proplus/proplus-ui.tsx", find: "accessibilityState={highlighted ? { selected: true } : undefined}", replace: "accessibilityState={undefined}", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-96 部品：端の矢印が disabled を伝えない", file: "src/components/proplus/proplus-ui.tsx", find: "accessibilityState={{ disabled }}", replace: "accessibilityState={{}}", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-97 辞書：ko から新しいキーを消す（名前を変える）", file: "src/i18n/dict/ko.ts", find: "'proplus.schedule.day.all': ", replace: "'proplus.schedule.day.allX': ", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-98 辞書：de の差し込みの名前を変える", file: "src/i18n/dict/de.ts", find: "'proplus.place.events.title': { one: '{count} Termin an diesem Ort'", replace: "'proplus.place.events.title': { one: '{num} Termin an diesem Ort'", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U7-99 辞書：ja の「すべて」を空にする", file: "src/i18n/dict/ja.ts", find: "'proplus.schedule.day.all': 'すべて'", replace: "'proplus.schedule.day.all': ''", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U8-01 今日の時刻帯：距離に符号を付ける（前の予定ほど近い扱い）", file: "src/lib/proplus/schedule-nav-core.ts", find: "Math.abs(start.getTime() - args.nowMs)", replace: "start.getTime() - args.nowMs", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-02 今日の時刻帯：一番遠い予定を選ぶ", file: "src/lib/proplus/schedule-nav-core.ts", find: "dist < best.dist ||", replace: "dist > best.dist ||", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-03 今日の時刻帯：同じ距離は id の大きい方", file: "src/lib/proplus/schedule-nav-core.ts", find: "(dist === best.dist && e.id < best.id)", replace: "(dist === best.dist && e.id > best.id)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-04 今日の時刻帯：同じ距離の決め方をやめる（先に見た方）", file: "src/lib/proplus/schedule-nav-core.ts", find: "(dist === best.dist && e.id < best.id)", replace: "false", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-05 今日の時刻帯：消された予定を比べる", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (e.tripId !== args.tripId || !isLive(e)) continue;", replace: "if (e.tripId !== args.tripId) continue;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-06 今日の時刻帯：別の旅行の予定を比べる", file: "src/lib/proplus/schedule-nav-core.ts", find: "if (e.tripId !== args.tripId || !isLive(e)) continue;", replace: "if (!isLive(e)) continue;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-07 今日の時刻帯：不正な時刻帯をそのまま返す", file: "src/lib/proplus/schedule-nav-core.ts", find: "best = { tz: valid ? e.tz : args.deviceTz, id: e.id, dist };", replace: "best = { tz: e.tz, id: e.id, dist };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-08 今日の時刻帯：不正な予定の開始を UTC で求める", file: "src/lib/proplus/schedule-nav-core.ts", find: "localToDate(e.startsLocal, valid ? e.tz : args.deviceTz, e.allDay);", replace: "localToDate(e.startsLocal, valid ? e.tz : 'UTC', e.allDay);", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-09 今日の時刻帯：開始が読めない予定を飛ばさない", file: "src/lib/proplus/schedule-nav-core.ts", find: "  if (start === null) continue;\n", replace: "", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-10 今日の時刻帯：予定が無い時に UTC へ落とす", file: "src/lib/proplus/schedule-nav-core.ts", find: "return best === null ? args.deviceTz : best.tz;", replace: "return best === null ? 'UTC' : best.tz;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-11 今日の時刻帯：予定の時刻帯を使わない", file: "src/lib/proplus/schedule-nav-core.ts", find: "return best === null ? args.deviceTz : best.tz;", replace: "return best === null ? args.deviceTz : args.deviceTz;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-12 最初の日：今日に予定が無くても今日を選ぶ", file: "src/lib/proplus/schedule-nav-core.ts", find: " && args.eventDays.includes(args.today)) return", replace: ") return", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-13 最初の日：今日の予定の有無を逆にする", file: "src/lib/proplus/schedule-nav-core.ts", find: " && args.eventDays.includes(args.today)) return", replace: " && !args.eventDays.includes(args.today)) return", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-14 表示：日程の日も「予定のある日」として数える", file: "src/lib/proplus/schedule-nav-core.ts", find: "const eventDays = args.days.map((d) => d.date);", replace: "const eventDays = dayList;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-15 地図：範囲の広さを倍にする", file: "src/lib/proplus/places-core.ts", find: "export const FOCUS_REGION_DELTA = 0.01;", replace: "export const FOCUS_REGION_DELTA = 0.02;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-16 地図：緯度の端を寄せない", file: "src/lib/proplus/places-core.ts", find: "latitude: Math.min(90 - half, Math.max(-90 + half, p.lat)),", replace: "latitude: p.lat,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-17 地図：経度の端を寄せない", file: "src/lib/proplus/places-core.ts", find: "longitude: Math.min(180 - half, Math.max(-180 + half, p.lng)),", replace: "longitude: p.lng,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-18 地図：経度の範囲外を通す", file: "src/lib/proplus/places-core.ts", find: "Math.abs(p.lng) > 180) return null;", replace: "Math.abs(p.lng) > 181) return null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-19 地図：緯度の範囲外を通す", file: "src/lib/proplus/places-core.ts", find: "Math.abs(p.lat) > 90 ||", replace: "Math.abs(p.lat) > 91 ||", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-20 地図：有限でない座標を通す", file: "src/lib/proplus/places-core.ts", find: "!Number.isFinite(p.lat) || !Number.isFinite(p.lng) ||", replace: "", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-21 地図：ピンがあれば場所の指定を使わない", file: "src/lib/proplus/places-core.ts", find: "return around ?? regionForPoints(points) ?? DEFAULT_MAP_REGION;", replace: "return regionForPoints(points) ?? around ?? DEFAULT_MAP_REGION;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-22 地図：場所の指定が無い時の既定の範囲を変える", file: "src/lib/proplus/places-core.ts", find: "export const DEFAULT_MAP_REGION: MapRegion = { latitude: 35.6812,", replace: "export const DEFAULT_MAP_REGION: MapRegion = { latitude: 35.7812,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-23 地図：場所の指定が無い時もピンの範囲に余白を足す", file: "src/lib/proplus/places-core.ts", find: "return around ?? regionForPoints(points) ?? DEFAULT_MAP_REGION;", replace: "return around ?? regionForPoints(points, 0.6) ?? DEFAULT_MAP_REGION;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8-24 地図の部品：場所の指定（center）を使わない", file: "src/components/proplus/map-canvas.native.tsx", find: "const region = mapCanvasRegion({ pins, here, focus, center });", replace: "const region = mapCanvasRegion({ pins, here, focus });", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs", "src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-25 地図の部品：center が変わっても作り直さない", file: "src/components/proplus/map-canvas.native.tsx", find: "|${center ? `${center.lat.toFixed(5)},${center.lng.toFixed(5)}` : 'no-center'}`}", replace: "|no-center`}", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U8-26 地図：場所の指定を点を足すだけの focus にする", file: "src/app/proplus/map.tsx", find: "center={linkedPlace && hasCoordinate(linkedPlace)", replace: "focus={linkedPlace && hasCoordinate(linkedPlace)", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U8-27 画面：戻って来た時に時計を読み直さない", file: "src/app/proplus/schedule.tsx", find: "useCallback(() => { setNowMs(Date.now()); }", replace: "useCallback(() => { setNowMs(nowMs); }", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-28 画面：戻って来た時の読み直しをやめる", file: "src/app/proplus/schedule.tsx", find: "  useFocusEffect(useCallback(() => { setNowMs(Date.now()); }, []));\n", replace: "", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-29 画面：日の並びを旅行があるだけで出す（検品者 B06）", file: "src/app/proplus/schedule.tsx", find: "{view.dayList.length > 0 && (", replace: "{activeTrip && (", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-30 画面：日の並びを日程の有無に関わらず出す", file: "src/app/proplus/schedule.tsx", find: "{view.dayList.length > 0 && (", replace: "{true && (", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-31 画面：旅行の日程を core へ渡さない（検品者 B11）", file: "src/app/proplus/schedule.tsx", find: "range: span.range,", replace: "range: null,", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-32 画面：別の旅行の日程を core へ渡す", file: "src/app/proplus/schedule.tsx", find: "range: span.range,", replace: "range: shownTripId !== null ? { startDate: '2026-01-01', endDate: '2026-01-03' } : null,", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-33 画面：旅行の予定でなく全部の予定を core へ渡す（旅行の絞り込みを外す）", file: "src/app/proplus/schedule.tsx", find: "tripId: shownTripId,\n    range:", replace: "tripId: null,\n    range:", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-34 画面：今日を端末の時刻帯で決める（今に近い予定の時刻帯を使わない）", file: "src/app/proplus/schedule.tsx", find: "deviceTz: tz }))", replace: "deviceTz: tz }) && tz)", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-35 画面：params を core へ渡さない（date）", file: "src/app/proplus/schedule.tsx", find: "rawDate: params.date,", replace: "rawDate: undefined,", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-36 画面：params を core へ渡さない（event）", file: "src/app/proplus/schedule.tsx", find: "rawEvent: params.event,", replace: "rawEvent: undefined,", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-37 画面：門を core へ渡さない", file: "src/app/proplus/schedule.tsx", find: "open: gate.open,\n    days,", replace: "open: true,\n    days,", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-38 画面：選びを入り直しでも使う", file: "src/app/proplus/schedule.tsx", find: "picked !== null && picked.key === key ? picked.selection : null", replace: "picked !== null ? picked.selection : null", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-39 画面：日を選んでも覚えない", file: "src/app/proplus/schedule.tsx", find: "setPicked({ key, selection });", replace: "", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-40 画面：目立たせる行を出さない", file: "src/app/proplus/schedule.tsx", find: "highlighted={isTarget}", replace: "highlighted={false}", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-41 画面：地図への導線を出さない", file: "src/app/proplus/schedule.tsx", find: "const mapHref = gate.open && shownTripId !== null ? routeMapHref(", replace: "const mapHref = false ? routeMapHref(", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8-42 訳：fr を元の言い回しに戻す", file: "src/i18n/dict/fr.ts", find: "{ one: '{count} événement dans ce lieu'", replace: "{ one: '{count} événement à ce lieu'", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  { id: "U8-43 訳：pt を元の言い回しに戻す", file: "src/i18n/dict/pt.ts", find: "'proplus.place.events.more': { one: 'mais {count}'", replace: "'proplus.place.events.more': { one: '{count} a mais'", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs"] },
  // H-X25（5-A）：終了した（アーカイブ済み）旅行のリマインダーは鳴らさない。計画の核・射影・Watch・engine・store の配線・画面の「次に鳴る」・旅行の読み取り
  { id: "H25-1 通知の計画：終了した旅行の除外を外す", file: NOTIF, find: "if (endedTripIds.has(r.tripId)) continue;", replace: "", tests: [NOTIFT, ENDEDT] },
  { id: "H25-2 通知の計画：終了していない旅行を除く（向きを逆にする）", file: NOTIF, find: "if (endedTripIds.has(r.tripId)) continue;", replace: "if (!endedTripIds.has(r.tripId)) continue;", tests: [NOTIFT] },
  { id: "H25-3 通知の計画：集合を核へ渡さない（空の集合にする）", file: NOTIF, find: "const desired = desiredNotifications(state, now, endedTripIds);", replace: "const desired = desiredNotifications(state, now, new Set<number>());", tests: [NOTIFT, ENDEDT] },
  { id: "H25-4 通知の計画：枠（50件）に数えた後で除く（終了した旅行が枠を使う）", file: NOTIF, find: "const desired = desiredNotifications(state, now, endedTripIds);", replace: "const desired = desiredNotifications(state, now, new Set<number>()).filter((d) => !state.reminders.some((r) => r.id === d.reminderId && endedTripIds.has(r.tripId)));", tests: [NOTIFT] },
  { id: "H25-5 射影：ウィジェットだけ、終了した旅行のリマインダーの除外を外す", file: PROJC, find: ".filter((r) => !input.endedTripIds.has(r.tripId))", replace: ".filter(() => true)", tests: [PROJT, APPLET, ENDEDT] },
  { id: "H25-6 Apple の射影：ウィジェットの射影へ集合を渡さない（空の集合にする）", file: APPLEC, find: "endedTripIds: input.endedTripIds,", replace: "endedTripIds: new Set<number>(),", tests: [APPLET] },
  { id: "H25-7 Watch：鳴る物の除外を外す", file: APPLEC, find: "if (input.endedTripIds.has(r.tripId)) continue;", replace: "", tests: [APPLET] },
  { id: "H25-8 Watch：今日完了した物も、終了した旅行なら除く（除外を枝の前へ移す）", file: APPLEC, find: "if (!isLive(r) || !r.enabled || r.tripId !== trip.id || !validId(r.id)) continue;", replace: "if (!isLive(r) || !r.enabled || r.tripId !== trip.id || !validId(r.id) || input.endedTripIds.has(r.tripId)) continue;", tests: [APPLET] },
  { id: "H25-9 engine：通知の計画へ空の集合を渡す（呼び手の集合を使わない）", file: ENGINE, find: "scheduled, endedTripIds });", replace: "scheduled, endedTripIds: new Set<number>() });", tests: [ENDEDT] },
  { id: "H25-10 engine：射影の計画の集合を空にする", file: ENGINE, find: "now: deps.now(), ...input });", replace: "now: deps.now(), ...input, endedTripIds: new Set<number>() });", tests: [ENDEDT] },
  { id: "H25-11 store の配線：集合を空にして渡す", file: ACTIONS, find: "engine.planNotifications(scheduled, endedTripIds)", replace: "engine.planNotifications(scheduled, new Set<number>())", tests: [ENDEDT] },
  { id: "H25-12 store の配線：集合を落とす（第2引数を渡さない）", file: ACTIONS, find: "engine.planNotifications(scheduled, endedTripIds)", replace: "engine.planNotifications(scheduled, undefined as never)", tests: [ENDEDT] },
  { id: "H25-13 画面の core：計画を空の集合で作る（エンジンと集合が割れる）", file: REMC, find: "const plan = planForScreen({ ...i, endedTripIds: i.endedTripIds });", replace: "const plan = planForScreen({ ...i, endedTripIds: new Set<number>() });", tests: [REMV] },
  { id: "H25-14 画面の core：集合が分からない（null）時も、空の集合として計画を作る", file: REMC, find: "if (i.endedTripIds === null) {\n    return { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };\n  }", replace: "i = { ...i, endedTripIds: i.endedTripIds ?? new Set<number>() };", tests: [REMV] },
  { id: "H25-15 画面の core：旅行の一覧が読めていなくても集合を作る", file: REMC, find: "if (names.status !== 'ready') return null;", replace: "if (names.status === 'idle') return null;", tests: [REMV] },
  { id: "H25-16 画面の core：終了の印（ended）を見ず、全部の旅行を終了とする", file: REMC, find: "names.trips.filter((t) => t.ended).map((t) => t.id)", replace: "names.trips.map((t) => t.id)", tests: [REMV] },
  { id: "H25-17 画面：「次に鳴る」へ空の集合を渡す", file: REMSCREEN, find: "saveUnknown, now, endedTripIds });", replace: "saveUnknown, now, endedTripIds: new Set<number>() });", tests: [REMV, ENDEDT] },
  { id: "H25-18 画面：旅行の一覧を、一覧を出さない時にも読む", file: REMSCREEN, find: "useAllTripNames(screen.kind === 'ready')", replace: "useAllTripNames(true)", tests: [REMV, ENDEDT] },
  { id: "H25-19 旅行の読み取り（native）：行の写し替えを純粋関数でなく、終了の印が常に偽の直書きにする", file: TRREAD, find: "(await getAllTrips(db)).map(tripNameRowOfDb)", replace: "(await getAllTrips(db)).map((r) => ({ id: r.id, name: r.name, ended: false }))", tests: [ENDEDT] },
  { id: "H25-20 旅行の読み取り（web）：写し替えの後で終了の印を常に偽にする", file: TRREADWEB, find: "return rows.map(tripNameRowOfStored);", replace: "return rows.map((r) => ({ ...tripNameRowOfStored(r), ended: false }));", tests: [ENDEDT] },
  { id: "H25-21 削除の手順（計画）：終了した旅行の集合を、名前つきの定数でなく直書きの空の集合にする", file: STORAGE, find: "scheduled, endedTripIds: NO_ENDED_TRIPS });", replace: "scheduled, endedTripIds: new Set<number>() });", tests: [ENDEDT] },
  // H-X25（5-A）独立検品の直し：中1（集合が分からない間も、鳴らない案内 ringsOff は今まで通り＝計画の種類を先に決め、集合が要る sync の道だけ hidden にする）
  { id: "H25-22 画面の core：集合が分からない（null）時、権限を見ずに常に ringsOff なしにする（read_only の鳴らない案内が消える）", file: REMC, find: "return { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };", replace: "return { kind: 'hidden', ringsOff: false };", tests: [REMV] },
  { id: "H25-23 画面の core：集合が分からない（null）時、常に ringsOff ありにする（full で読み込み中でも鳴らない案内を出す）", file: REMC, find: "return { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };", replace: "return { kind: 'hidden', ringsOff: true };", tests: [REMV] },
  { id: "H25-24 画面の core：集合が分からない（null）時、sync の道（full で読み込めている）では、何も出さない（hidden）でなく「予定なし」（none）を出す", file: REMC, find: "return { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };", replace: "return notificationPlanKind(i.access, screenLoadStatus(i)) === 'sync' ? { kind: 'none' } : { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };", tests: [REMV] },
  { id: "H25-25 計画の種類：full でなければ取り消す、を hidden だけにする（upsell・read_only が sync へ進む）", file: NOTIF, find: "if (access !== 'full') return 'cancel_all';", replace: "if (access === 'hidden') return 'cancel_all';", tests: [NOTIFT, REMV] },
  { id: "H25-26 計画の種類：読み込みが ok でなくても keep にしない（sync へ進む）", file: NOTIF, find: "if (loadStatus.status !== 'ok') return 'keep';", replace: "", tests: [NOTIFT, REMV] },
  // 中2（旅行の読み取りの終了の印を、行から一覧の行への純粋関数 `trip-names-core.ts` に出した。振る舞いは trip-names-core.test.mjs、hook が使うことは静的な検査）
  { id: "H25-27 終了の印（純粋関数）：常に偽", file: TNC, find: "return archivedAt !== null && archivedAt !== undefined;", replace: "return false;", tests: [TNT] },
  { id: "H25-28 終了の印（純粋関数）：常に真", file: TNC, find: "return archivedAt !== null && archivedAt !== undefined;", replace: "return true;", tests: [TNT] },
  { id: "H25-29 終了の印（純粋関数）：null の扱いを逆にする（null が終了・文字が使用中）", file: TNC, find: "return archivedAt !== null && archivedAt !== undefined;", replace: "return archivedAt === null || archivedAt === undefined;", tests: [TNT] },
  { id: "H25-30 終了の印（純粋関数）：欠けた（undefined）も終了とする（web の行が欠けていると終了になる）", file: TNC, find: "return archivedAt !== null && archivedAt !== undefined;", replace: "return archivedAt !== null;", tests: [TNT] },
  { id: "H25-31 終了の印（純粋関数）：null を終了とする（undefined だけ使用中）", file: TNC, find: "return archivedAt !== null && archivedAt !== undefined;", replace: "return archivedAt !== undefined;", tests: [TNT] },
  { id: "H25-32 終了の印（純粋関数）：空文字は使用中とする（SQL の IS NOT NULL と割れる）", file: TNC, find: "return archivedAt !== null && archivedAt !== undefined;", replace: "return archivedAt !== null && archivedAt !== undefined && archivedAt !== '';", tests: [TNT] },
  { id: "H25-33 写し替え（native）：終了の印を常に偽にする", file: TNC, find: "return { id: r.id, name: r.name, ended: isEndedTrip(r.archived_at) };", replace: "return { id: r.id, name: r.name, ended: false };", tests: [TNT, ENDEDT] },
  { id: "H25-34 写し替え（native）：終了の印を逆にする", file: TNC, find: "return { id: r.id, name: r.name, ended: isEndedTrip(r.archived_at) };", replace: "return { id: r.id, name: r.name, ended: !isEndedTrip(r.archived_at) };", tests: [TNT] },
  { id: "H25-35 写し替え（web）：終了の印を常に偽にする", file: TNC, find: "name: typeof r.name === 'string' ? r.name : '', ended: isEndedTrip(r.archived_at) };", replace: "name: typeof r.name === 'string' ? r.name : '', ended: false };", tests: [TNT, ENDEDT] },
  { id: "H25-36 写し替え（web）：archived_at でなく id を見て終了を決める", file: TNC, find: "name: typeof r.name === 'string' ? r.name : '', ended: isEndedTrip(r.archived_at) };", replace: "name: typeof r.name === 'string' ? r.name : '', ended: isEndedTrip(r.id) };", tests: [TNT, ENDEDT] },
  // H-X28（3-A）：進行中の旅行が無い時の案内と道。純粋関数・ホームの出し分け・門・部品・各画面・各 core の文のキー・辞書（13言語）
  { id: "HX28-1 案内の文のキーを別のキー（作るボタンの文）にする", file: NTG, find: "export const NO_TRIP_MESSAGE_KEY: MessageKey = 'proplus.ui.noTrip.message';", replace: "export const NO_TRIP_MESSAGE_KEY: MessageKey = 'proplus.ui.noTrip.create';", tests: [NTGT] },
  { id: "HX28-2 道：作る道の行き先を一覧にする", file: NTG, find: "href: '/trip-create' } as const),", replace: "href: '/trip-list' } as const),", tests: [NTGT] },
  { id: "HX28-3 道：作る道を出さない", file: NTG, find: "  Object.freeze({ id: 'create', labelKey: 'proplus.ui.noTrip.create', href: '/trip-create' } as const),\n", replace: "", tests: [NTGT] },
  { id: "HX28-4 道：旅行の一覧への道を出さない", file: NTG, find: "  Object.freeze({ id: 'list', labelKey: 'proplus.ui.noTrip.list', href: '/trip-list' } as const),\n", replace: "", tests: [NTGT] },
  { id: "HX28-5 道：2つの道の順を逆にする（一覧が先）", file: NTG, find: "  Object.freeze({ id: 'create', labelKey: 'proplus.ui.noTrip.create', href: '/trip-create' } as const),\n  Object.freeze({ id: 'list', labelKey: 'proplus.ui.noTrip.list', href: '/trip-list' } as const),\n", replace: "  Object.freeze({ id: 'list', labelKey: 'proplus.ui.noTrip.list', href: '/trip-list' } as const),\n  Object.freeze({ id: 'create', labelKey: 'proplus.ui.noTrip.create', href: '/trip-create' } as const),\n", tests: [NTGT] },
  { id: "HX28-6 道：一覧のボタンの文を作るボタンの文にする", file: NTG, find: "labelKey: 'proplus.ui.noTrip.list', href: '/trip-list'", replace: "labelKey: 'proplus.ui.noTrip.create', href: '/trip-list'", tests: [NTGT] },
  { id: "HX28-7 道の表を凍らせない（書き換えられる）", file: NTG, find: "export const NO_TRIP_ACTIONS: readonly NoTripAction[] = Object.freeze([", replace: "export const NO_TRIP_ACTIONS: readonly NoTripAction[] = ([", tests: [NTGT] },
  { id: "HX28-8 ホーム：旅行があっても案内を出す", file: NTG, find: "return activeTripId === null;", replace: "return true;", tests: [NTGT] },
  { id: "HX28-9 ホーム：旅行が無い時に案内を出さない（向きを逆にする）", file: NTG, find: "return activeTripId === null;", replace: "return activeTripId !== null;", tests: [NTGT] },
  { id: "HX28-10 ホーム：id が 0 の旅行を「無い」とする（偽の値の取り違え）", file: NTG, find: "return activeTripId === null;", replace: "return !activeTripId;", tests: [NTGT] },
  { id: "HX28-11 ホーム：案内の条件を外して常に出す", file: PHOME, find: "{showHomeNoTripGuide(activeTrip?.id ?? null) && <NoTripGuide />}", replace: "{<NoTripGuide />}", tests: [NTGT] },
  { id: "HX28-12 ホーム：旅行を見ず、常に「旅行なし」として判定する", file: PHOME, find: "showHomeNoTripGuide(activeTrip?.id ?? null)", replace: "showHomeNoTripGuide(null)", tests: [NTGT] },
  { id: "HX28-13 ホーム：案内を機能の一覧より下へ出す", file: PHOME, find: "      {showHomeNoTripGuide(activeTrip?.id ?? null) && <NoTripGuide />}\n      {/* Pro+ の機能（説明と状態つき。押すとその画面へ）。状態は共通の hook から（2026-12-02 Pro+ の総点検） */}\n      <ThemedText style={pp.h2}>{t('proplusHome.section.features')}</ThemedText>\n      <ThemedText style={pp.muted}>{t('proplusHome.intro')}</ThemedText>\n      <ProPlusFeatureList features={features} routes={PRO_PLUS_FEATURE_ROUTES} />\n", replace: "      {/* Pro+ の機能（説明と状態つき。押すとその画面へ）。状態は共通の hook から（2026-12-02 Pro+ の総点検） */}\n      <ThemedText style={pp.h2}>{t('proplusHome.section.features')}</ThemedText>\n      <ThemedText style={pp.muted}>{t('proplusHome.intro')}</ThemedText>\n      <ProPlusFeatureList features={features} routes={PRO_PLUS_FEATURE_ROUTES} />\n      {showHomeNoTripGuide(activeTrip?.id ?? null) && <NoTripGuide />}\n", tests: [NTGT] },
  { id: "HX28-14 ホーム：使用中の旅行を読むだけでなく、旅行を選ぶ hook（useTrips）を呼ぶ", file: PHOME, find: "  const activeTrip = useTripStore((s) => s.activeTrip);\n", replace: "  const activeTrip = useTripStore((s) => s.activeTrip);\n  useTrips();\n", tests: [NTGT] },
  { id: "HX28-15 ホーム：使用中の旅行を store へ書く（旅行を選ぶ）", file: PHOME, find: "  const activeTrip = useTripStore((s) => s.activeTrip);\n", replace: "  const activeTrip = useTripStore((s) => s.activeTrip);\n  useTripStore.getState().setActiveTrip(activeTrip);\n", tests: [NTGT] },
  { id: "HX28-16 門：読み込み中でも画面（ホーム）を描く（読み込み中に案内が出る）", file: GATE_C, find: "if (view === 'content') return <>{children}</>;", replace: "if (view !== 'failed') return <>{children}</>;", tests: [NTGT, STATICT] },
  { id: "HX28-17 門の判定：読み込み中を content とする", file: ABOOT, find: "if (status === 'loading') return 'loading';", replace: "if (status === 'loading') return 'content';", tests: [NTGT, ABOOTT] },
  { id: "HX28-18 起動の結果：使用中の旅行が無い時に先頭の旅行を選ぶ（勝手に選ぶ）", file: ABOOT, find: "const trip = pickActiveTrip(rows);\n  if (trip === null) return { kind: 'none' };", replace: "const trip = pickActiveTrip(rows) ?? rows[0] ?? null;\n  if (trip === null) return { kind: 'none' };", tests: [NTGT, ABOOTT] },
  { id: "HX28-19 部品：案内の文を出さない", file: NTGC, find: "      <Notice>{t(messageKey ?? guide.messageKey)}</Notice>\n", replace: "", tests: [NTGT] },
  { id: "HX28-20 部品：画面が渡した文のキーを使わない", file: NTGC, find: "t(messageKey ?? guide.messageKey)", replace: "t(guide.messageKey)", tests: [NTGT] },
  { id: "HX28-21 部品：ボタンを最初の1つだけにする", file: NTGC, find: "{guide.actions.map((action) => (", replace: "{guide.actions.slice(0, 1).map((action) => (", tests: [NTGT] },
  { id: "HX28-22 部品：押した道を internalHref に通さない", file: NTGC, find: "router.push(internalHref(action.href))", replace: "router.push(action.href)", tests: [NTGT, STATICT] },
  { id: "HX28-23 部品：押した道を一覧へ固定する（行き先を直書き）", file: NTGC, find: "router.push(internalHref(action.href))", replace: "router.push('/trip-list')", tests: [NTGT] },
  { id: "HX28-24 部品：ボタンの文を道の文（labelKey）でなく案内の文にする", file: NTGC, find: "title={t(action.labelKey)}", replace: "title={t(guide.messageKey)}", tests: [NTGT] },
  { id: "HX28-25 部品：押すと使用中の旅行を書く（旅行を選ぶ）", file: NTGC, find: "  const guide = noTripGuide();\n", replace: "  const guide = noTripGuide();\n  useTripStore.getState().setActiveTrip(null);\n", tests: [NTGT] },
  { id: "HX28-26 メモの一覧：案内を出さない", file: NOTESS, find: "        <NoTripGuide messageKey={noTripMessageKey(screen.editable)} />\n", replace: "", tests: [NTGT] },
  { id: "HX28-27 メモの一覧：古い文のキーへ戻す", file: NOTESS, find: "<NoTripGuide messageKey={noTripMessageKey(screen.editable)} />", replace: "<NoTripGuide messageKey={'proplus.notes.pickTrip'} />", tests: [NTGT, NOTESV] },
  { id: "HX28-28 リマインダーの一覧：画面が core の文のキーを使わない（messageKey を渡さない）", file: REMSCREEN, find: "<NoTripGuide messageKey={noTripMessageKey(screen.editable)} />", replace: "<NoTripGuide />", tests: [NTGT] },
  { id: "HX28-29 添付の一覧：案内でなく古い1ボタンの道（/trip-list へ）に戻す", file: ATTSCREEN, find: "<NoTripGuide messageKey={attachmentsNoTripMessageKey(screen.editable)} />", replace: "<SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />", tests: [NTGT, STATICT] },
  { id: "HX28-30 予定の画面：旅行があっても案内を出す", file: SCHEDS, find: "screen.kind === 'noTrip' ? (", replace: "true ? (", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "HX28-31 予定の画面：旅行が無くても案内を出さない", file: SCHEDS, find: "screen.kind === 'noTrip' ? (", replace: "false ? (", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "HX28-32 予定の編集：案内の部品でなく古い文のキーを直書きする", file: U3EDIT, find: "<NoTripGuide />", replace: "<Notice>{t('proplus.event.needTrip')}</Notice>", tests: [NTGT] },
  { id: "HX28-33 リマインダーの一覧：画面が使用中の旅行を store へ書く", file: REMSCREEN, find: "  const activeTrip = useTripStore((s) => s.activeTrip);\n", replace: "  const activeTrip = useTripStore((s) => s.activeTrip);\n  useTripStore.getState().setActiveTrip(activeTrip);\n", tests: [NTGT] },
  { id: "HX28-34 リストの追加の画面：案内の部品を出さない", file: LISTSEDIT, find: "          <NoTripGuide messageKey={noTripMessageKey(true)} />\n", replace: "", tests: [NTGT] },
  { id: "HX28-35 メモの core：見るだけの人には別の文のキーを返す", file: NOTESC, find: "return NO_TRIP_MESSAGE_KEY;", replace: "return _editable ? NO_TRIP_MESSAGE_KEY : 'proplus.ui.noTrip.create';", tests: [NTGT, NOTESV] },
  { id: "HX28-36 リマインダーの core：見るだけの人には別の文のキーを返す", file: REMC, find: "return NO_TRIP_MESSAGE_KEY;", replace: "return _editable ? NO_TRIP_MESSAGE_KEY : 'proplus.ui.noTrip.create';", tests: [NTGT, REMV] },
  { id: "HX28-37 リストの core：見るだけの人には別の文のキーを返す", file: LISTSC, find: "return NO_TRIP_MESSAGE_KEY;", replace: "return _editable ? NO_TRIP_MESSAGE_KEY : 'proplus.ui.noTrip.create';", tests: [NTGT, "src/lib/proplus/lists-screen-core.test.mjs"] },
  { id: "HX28-38 添付の core：書ける人には別の文のキーを返す", file: ATTC, find: "return NO_TRIP_MESSAGE_KEY;", replace: "return _editable ? 'proplus.ui.noTrip.create' : NO_TRIP_MESSAGE_KEY;", tests: [NTGT, U3AT] },
  { id: "HX28-39 辞書（ja）：案内の文を「旅行がありません。」に縮める", file: DICTJA, find: "'proplus.ui.noTrip.message': '進行中（使用中）の旅行がありません。',", replace: "'proplus.ui.noTrip.message': '旅行がありません。',", tests: [NTGT] },
  { id: "HX28-40 辞書（en）：一覧のボタンから「終了した旅行を含む」を落とす", file: DICTEN, find: "'proplus.ui.noTrip.list': 'Trip list (including ended trips)',", replace: "'proplus.ui.noTrip.list': 'Trip list',", tests: [NTGT] },
  { id: "HX28-41 辞書（de）：案内の文を消す（13言語のうち1言語だけ欠ける）", file: DICTDE, find: "  'proplus.ui.noTrip.message': 'Es gibt keine laufende (verwendete) Reise.',\n", replace: "", tests: [NTGT, "src/i18n/i18n-dict.test.mjs"] },
  { id: "HX28-42 辞書（ja）：消したはずの旧い文を戻す（使われない文が残る）", file: DICTJA, find: "  'proplus.ui.noTrip.list': '旅行の一覧（終了した旅行を含む）',\n", replace: "  'proplus.ui.noTrip.list': '旅行の一覧（終了した旅行を含む）',\n  'proplus.notes.pickTrip': '旅行を選ぶと、その旅行のメモを書けます。',\n", tests: [NTGT, "src/i18n/i18n-dict.test.mjs"] },
  // H-X28（3-A）独立検品の小：ホームは門の中（門を素通しにしない）・道の行き先の一覧の画面は終了した旅行も出す・辞書の「終了」の語は一覧のボタンの文だけ
  { id: "HX28-43 layout：門を素通しの部品に置き換える（ホームが門の外で描かれる）", file: PLAYOUT, find: "import { ProPlusTripGate } from '@/components/proplus/proplus-trip-gate';", replace: "const ProPlusTripGate = ({ children }: { children: React.ReactNode }) => <>{children}</>;", tests: [NTGT] },
  { id: "HX28-44 一覧の画面：並びに終了した旅行を入れない", file: 'src/app/trip-list.tsx', find: "    return [...live, ...archived];", replace: "    return [...live];", tests: [NTGT] },
  { id: "HX28-45 一覧の画面：ほかの旅行の表示から終了した旅行を外す", file: 'src/app/trip-list.tsx', find: "const others = trips.filter((t) => t.id !== active?.id);", replace: "const others = trips.filter((t) => t.id !== active?.id && t.archived_at == null);", tests: [NTGT] },
  { id: "HX28-46 一覧の旅行の読み込み：終了した旅行を読まない（getActiveTrips にする）", file: 'src/hooks/use-all-history.ts', find: "      getAllTrips(db),", replace: "      getActiveTrips(db),", tests: [NTGT] },
  { id: "HX28-47 一覧の画面：終了した旅行に終了の印を付けない", file: 'src/app/trip-list.tsx', find: "{archived && <View style={styles.endBadge}><ThemedText style={styles.endBadgeText}>{tr('trip.badge.ended')}</ThemedText></View>}", replace: "", tests: [NTGT] },
  { id: "HX28-48 一覧の画面：終了した旅行を押すと記録の一覧でなく編集の画面へ行く", file: 'src/app/trip-list.tsx', find: "if (t.archived_at != null || isReadOnlyTrip(t.id)) {", replace: "if (isReadOnlyTrip(t.id)) {", tests: [NTGT] },
  { id: "HX28-49 辞書（de）：案内の文に「終了（Beendete）」の語が混ざる", file: 'src/i18n/dict/de.ts', find: "'proplus.ui.noTrip.message': 'Es gibt keine laufende (verwendete) Reise.',", replace: "'proplus.ui.noTrip.message': 'Es gibt keine laufende (verwendete) Reise. Beendete Reisen zählen nicht.',", tests: [NTGT] },
  { id: "HX28-50 辞書（it）：一覧のボタンの文から「終了した（terminati）を含む」を落とす", file: 'src/i18n/dict/it.ts', find: "'proplus.ui.noTrip.list': 'Elenco viaggi (inclusi quelli terminati)',", replace: "'proplus.ui.noTrip.list': 'Elenco viaggi',", tests: [NTGT] },
  { id: "HX28-51 辞書（vi）：一覧のボタンの文から「終了した（đã kết thúc）を含む」を落とす", file: 'src/i18n/dict/vi.ts', find: "'proplus.ui.noTrip.list': 'Danh sách chuyến đi (gồm cả chuyến đã kết thúc)',", replace: "'proplus.ui.noTrip.list': 'Danh sách chuyến đi',", tests: [NTGT] },
  { id: "HX28-52 layout：ホームの画面を門の外へ出す（門を通さない Stack を、門より前で返す）", file: PLAYOUT, find: "  if (access === 'hidden') return <Redirect href=\"/\" />;", replace: "  if (access === 'hidden') return <Redirect href=\"/\" />;\n  return <Stack><Stack.Screen name=\"index\" options={{ title: 'Pro+' }} /></Stack>;", tests: [NTGT] },
  // ─── 単位 8 の検品の直し（2026-12-06）：中1 地図／中2 今日の memo／小1 自動の選び／小2 AppState／小3 並び・上限 ───
  { id: "U8F-01 地図の部品：現在地を範囲の決めへ渡さない（場所の指定だけが範囲になり、現在地が外に残る）", file: "src/components/proplus/map-canvas.native.tsx", find: "const region = mapCanvasRegion({ pins, here, focus, center });", replace: "const region = mapCanvasRegion({ pins, here: null, focus, center });", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-02 地図の core：場所と現在地の両方が入る枝を使わない", file: "src/lib/proplus/places-core.ts", find: "if (center && here && regionAround(center) !== null && regionAround(here) !== null) {", replace: "if (false && center && here && regionAround(center) !== null && regionAround(here) !== null) {", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-03 地図の core：2 点の範囲の緯度の幅に上限（180）を掛けない（極と極で 234 度になる）", file: "src/lib/proplus/places-core.ts", find: "Math.min(MAX_LAT_DELTA, Math.max(FOCUS_REGION_DELTA, Math.abs(a.lat - b.lat) * PAIR_PADDING))", replace: "Math.max(FOCUS_REGION_DELTA, Math.abs(a.lat - b.lat) * PAIR_PADDING)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-04 地図の core：現在地の座標を検査せず使う", file: "src/lib/proplus/places-core.ts", find: " && regionAround(here) !== null) {", replace: ") {", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-05 地図の core：場所の指定の座標を検査せず使う", file: "src/lib/proplus/places-core.ts", find: "if (center && here && regionAround(center) !== null && ", replace: "if (center && here && ", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-06 regionAround：広さ 0 を有効にする（<= 0 → < 0）", file: "src/lib/proplus/places-core.ts", find: "|| delta <= 0 ||", replace: "|| delta < 0 ||", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-07 regionAround：広さの上限を 181 にする（> 180 → > 181）", file: "src/lib/proplus/places-core.ts", find: "|| delta > 180) return null;", replace: "|| delta > 181) return null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-08 regionAround：広さが有限かを見ない", file: "src/lib/proplus/places-core.ts", find: "!Number.isFinite(delta) || delta <= 0", replace: "delta <= 0", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-09 regionAround：緯度を端で寄せない", file: "src/lib/proplus/places-core.ts", find: "latitude: Math.min(90 - half, Math.max(-90 + half, p.lat)),", replace: "latitude: p.lat,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-10 regionAround：経度を端で寄せない", file: "src/lib/proplus/places-core.ts", find: "longitude: Math.min(180 - half, Math.max(-180 + half, p.lng)),", replace: "longitude: p.lng,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-11 今日：memo にしない（毎回の描画で時刻帯を調べる）", file: "src/app/proplus/schedule.tsx", find: "const today = useMemo(\n    () => (shownTripId !== null && !span.ended ? todayInTimeZone(nowMs, tripTimeZone({ events: data.events, tripId: shownTripId, nowMs, deviceTz: tz })) : null),\n    [data.events, shownTripId, span.ended, nowMs, tz],\n  );", replace: "const today = shownTripId !== null && !span.ended ? todayInTimeZone(nowMs, tripTimeZone({ events: data.events, tripId: shownTripId, nowMs, deviceTz: tz })) : null;", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-12 今日の memo：依存を持たない（毎回求め直す）", file: "src/app/proplus/schedule.tsx", find: "\n    [data.events, shownTripId, span.ended, nowMs, tz],\n  );\n  const autoKey", replace: "\n  );\n  const autoKey", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-13 今日の memo：依存から予定を落とす", file: "src/app/proplus/schedule.tsx", find: "[data.events, shownTripId, span.ended, nowMs, tz]", replace: "[shownTripId, span.ended, nowMs, tz]", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-14 今日の memo：依存から旅行を落とす", file: "src/app/proplus/schedule.tsx", find: "[data.events, shownTripId, span.ended, nowMs, tz]", replace: "[data.events, span.ended, nowMs, tz]", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-15 今日の memo：依存から時計を落とす", file: "src/app/proplus/schedule.tsx", find: "[data.events, shownTripId, span.ended, nowMs, tz]", replace: "[data.events, shownTripId, span.ended, tz]", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-16 今日の memo：依存から端末の時刻帯を落とす", file: "src/app/proplus/schedule.tsx", find: "[data.events, shownTripId, span.ended, nowMs, tz]", replace: "[data.events, shownTripId, span.ended, nowMs]", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-17 AppState：前面に戻った時以外（background・inactive）でも時計を読む", file: "src/app/proplus/schedule.tsx", find: "if (next === 'active') setNowMs(Date.now());", replace: "setNowMs(Date.now());", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-18 AppState：前面に戻っても時計を読まない", file: "src/app/proplus/schedule.tsx", find: "{ if (next === 'active') setNowMs(Date.now()); }", replace: "{ }", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-19 AppState：購読を外さない", file: "src/app/proplus/schedule.tsx", find: "return () => sub.remove();", replace: "return undefined;", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-20 AppState：前面に戻った時に古い時計を使う", file: "src/app/proplus/schedule.tsx", find: "if (next === 'active') setNowMs(Date.now());", replace: "if (next === 'active') setNowMs(nowMs);", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-21 自動の選び：読み込みが済む前でも覚える", file: "src/app/proplus/schedule.tsx", find: "loaded: status === 'ready',", replace: "loaded: true,", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-22 自動の選び：覚えた選びを core へ渡さない（予定の増減で動く）", file: "src/app/proplus/schedule.tsx", find: "auto: auto !== null && auto.key === autoKey ? auto.selection : null,", replace: "auto: null,", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-23 自動の選び：旅行と今日の組が変わっても古い選びを使う", file: "src/app/proplus/schedule.tsx", find: "auto: auto !== null && auto.key === autoKey ? auto.selection : null,", replace: "auto: auto !== null ? auto.selection : null,", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-24 自動の選び：自動で選ばれた日をチップへ送らない（params だけ送る）", file: "src/app/proplus/schedule.tsx", find: "view.source === 'params' || view.source === 'auto' ?", replace: "view.source === 'params' ?", tests: ["src/lib/proplus/schedule-nav-screens.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-25 自動の選び：送った印（組と位置）を残さない（呼ばれるたびに送る）", file: "src/app/proplus/schedule.tsx", find: "revealedAt.current = { key: revealFor, x };", replace: "", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-26 自動の選び：同じ組なら位置が変わっても送り直さない（古い位置で送りっぱなし）", file: "src/app/proplus/schedule.tsx", find: "if (done !== null && done.key === revealFor && done.x === x) return;", replace: "if (done !== null && done.key === revealFor) return;", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-27 自動の選び（core）：読み込みを見ずに覚えてよいとする", file: "src/lib/proplus/schedule-nav-core.ts", find: "settle: args.loaded === true && args.tripId !== null && !storedOk,", replace: "settle: args.tripId !== null && !storedOk,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-28 自動の選び（core）：旅行が無くても覚えてよいとする", file: "src/lib/proplus/schedule-nav-core.ts", find: "settle: args.loaded === true && args.tripId !== null && !storedOk,", replace: "settle: args.loaded === true && !storedOk,", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-29 自動の選び（core）：日の並びから消えた日の選びも使い続ける", file: "src/lib/proplus/schedule-nav-core.ts", find: "const storedOk = stored !== null && (stored.kind === 'all' || dayList.includes(stored.date));", replace: "const storedOk = stored !== null;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-30 自動の選び（core）：組の鍵に今日を入れない", file: "src/lib/proplus/schedule-nav-core.ts", find: "|today:${today === null ? '-' : today}", replace: "", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-31 自動の選び（core）：自動で選ぶ日が今日でなく日の並びの先頭", file: "src/lib/proplus/schedule-nav-core.ts", find: "args.eventDays.includes(args.today)) return { kind: 'day', date: args.today };", replace: "args.eventDays.includes(args.today)) return { kind: 'day', date: args.dayList[0] };", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-32 この場所の予定：予定の画面と別の式（id の順）で並べ直す", file: "src/lib/proplus/schedule-nav-core.ts", find: "tripId).flatMap((d) => d.events);", replace: "tripId).flatMap((d) => d.events).sort((a, b) => (a.id < b.id ? -1 : 1));", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-33 予定の画面（groupEventsByDay）：同じ開始の中の題の順を逆にする（予定の画面の見える順は変えない）", file: "src/lib/proplus/trip-events-core.ts", find: "a.title.localeCompare(b.title)),", replace: "b.title.localeCompare(a.title)),", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-34 予定の画面（groupEventsByDay）：終日を後ろに回す", file: "src/lib/proplus/trip-events-core.ts", find: "Number(b.allDay) - Number(a.allDay) ||", replace: "Number(a.allDay) - Number(b.allDay) ||", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-35 予定の画面（groupEventsByDay）：開始の並びを逆にする", file: "src/lib/proplus/trip-events-core.ts", find: "a.startsLocal.localeCompare(b.startsLocal)", replace: "b.startsLocal.localeCompare(a.startsLocal)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-36 この場所の予定：行を並びの後ろから取る", file: "src/lib/proplus/schedule-nav-core.ts", find: "list.slice(0, PLACE_EVENTS_MAX)", replace: "[...list].reverse().slice(0, PLACE_EVENTS_MAX)", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-37 自動の選び：同じ組・同じ位置でも毎回送る（利用者が自分でスクロールした後に引き戻す）", file: "src/app/proplus/schedule.tsx", find: "if (done !== null && done.key === revealFor && done.x === x) return;", replace: "", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-38 自動の選び：チップの位置を知らされても送り直さない（effect の古い位置のまま）", file: "src/app/proplus/schedule.tsx", find: "if (on && revealKey !== null) revealAuto(k, revealKey);", replace: "", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-39 自動の選び：effect で送らない（位置を知らされるまで送らない）", file: "src/app/proplus/schedule.tsx", find: "if (revealKey !== null) revealAuto(shownChip, revealKey);", replace: "", tests: ["src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-40 地図の core：日付変更線を回る短い方でなく、反対側（差をそのまま）で範囲を作る（東京とホノルルで世界全体）", file: "src/lib/proplus/places-core.ts", find: "const wraps = rawLngSpan > 180;", replace: "const wraps = false;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-41 地図の core：日付変更線を回る組の中心を -180〜180 に直さない", file: "src/lib/proplus/places-core.ts", find: "if (longitude > 180) longitude -= 360;", replace: "", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-42 地図の core：緯度の中心を ±90 の内側へ寄せない（極の近くで範囲がはみ出す）", file: "src/lib/proplus/places-core.ts", find: "const latitude = Math.min(90 - halfLat, Math.max(-90 + halfLat, (a.lat + b.lat) / 2));", replace: "const latitude = (a.lat + b.lat) / 2;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-43 地図の core：経度の中心を ±180 の内側へ寄せない（端の近くで範囲がはみ出す）", file: "src/lib/proplus/places-core.ts", find: "longitude = Math.min(180 - halfLng, Math.max(-180 + halfLng, longitude));", replace: "", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
  { id: "U8F-44 地図の core：経度の差が 180 度を超える境を 90 度にする", file: "src/lib/proplus/places-core.ts", find: "const wraps = rawLngSpan > 180;", replace: "const wraps = rawLngSpan > 90;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs","src/lib/proplus/schedule-screen-run.test.mjs"] },
  { id: "U8F-45 地図の core：2 点の余白をなくす", file: "src/lib/proplus/places-core.ts", find: "const PAIR_PADDING = 1.3;", replace: "const PAIR_PADDING = 1;", tests: ["src/lib/proplus/schedule-nav-core.test.mjs"] },
];

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const words = args.filter((a) => a !== '--check');
const hit = (w, n, m) => (/^\d+$/.test(w) ? Number(w) === n : m.id.startsWith(w));
const noHit = words.filter((w) => !MUTANTS.some((m, i) => hit(w, i + 1, m)));
if (noHit.length > 0) refuse(`当たる変異が無い指定：${noHit.join(' ')}`);
const targets = MUTANTS.map((m, i) => [i + 1, m]).filter(([n, m]) => words.length === 0 || words.some((w) => hit(w, n, m)));
let survived = 0;
for (const [n, m] of targets) {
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
  if (find === replace) {
    console.log(`ERROR  ${m.id}: 置き換えが同じ（変異になっていない）`);
    survived++;
    continue;
  }
  if (checkOnly) continue;
  let failed = false;
  let invalid = false;
  try {
    fs.writeFileSync(p, orig.replace(find, () => replace));
    // 変異を入れた後も、構文として正しいこと（構文エラーで「落ちた」ことにしない＝見逃しを防ぐ）。型の検査は tsc の仕事
    if (/\.tsx?$/.test(m.file)) {
      const out = ts.transpileModule(fs.readFileSync(p, 'utf8'), { fileName: m.file, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 } });
      if ((out.diagnostics ?? []).length > 0) invalid = true;
    }
    if (!invalid) {
      const r = spawnSync(process.execPath, ['--test', ...m.tests], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
      if (r.status === null) throw new Error(`試験が終わらなかった（${r.error?.code ?? r.signal}）。落ちた事にしない：${m.id}`);
      failed = r.status !== 0 && !/SyntaxError/.test(`${r.stderr}${r.stdout}`);
    }
  } finally {
    fs.writeFileSync(p, orig);
  }
  if (fs.readFileSync(p, 'utf8') !== orig) throw new Error(`restore failed: ${m.file}`);
  if (invalid) { survived++; console.log(`INVALID  ${m.id}（変異を入れると構文エラー：変異の書き方を直す）`); continue; }
  if (!failed) survived++;
  console.log(`${failed ? 'killed ' : 'SURVIVED'} ${n} ${m.id}`);
}
if (checkOnly) console.log(`\n--check：変異 ${targets.length} 件・元の文字列が決まらない・同じ置き換え ${survived} 件`);
else console.log(`\n変異 ${targets.length} 件・生き残り ${survived} 件`);
process.exit(survived === 0 ? 0 : 1);
