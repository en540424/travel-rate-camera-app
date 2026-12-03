/**
 * Pro+ の保存・削除・起動の守り（W-13 の検品の指摘 M-1〜M-4）の「変異テスト」。守りを1つずつ壊した版を作り、対応するテストが**落ちる**ことを確かめる
 * （落ちなければ、そのテストは守りを止めていない）。実行：`node scripts/proplus-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 変異を入れたファイルは、成功・失敗・中断のどれでも元の中身へ戻す（戻した後に中身が同じかも確かめる）。git は使わない。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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
  { id: 'S-pin pinOpenedTripId を使う規則を外す', file: STATIC, find: "if (!/\\bpinOpenedTripId\\s*\\(/.test(body)) add(", replace: "if (false) add(", tests: [STATICT] },
  { id: 'S-hook hook の構造の検査から結線を外す', file: STATIC, find: "for (const [name, expected] of WIRING) if (!text.includes(expected)) add(", replace: "for (const [name, expected] of WIRING) if (false) add(", tests: [STATICT] },
  { id: 'S-hook2 hook の構造の検査から分岐を外す', file: STATIC, find: "else if (k !== ts.SyntaxKind.EqualsToken) add('branch', n.getText(sf));", replace: "", tests: [STATICT] },
  // ── W-18 横断検索（PP-08）：検索の本体・記録のメモの検索・画面の判断・読むだけの画面の規則 ──
  { id: 'W18-01 NFKC の正規化を外す（小文字だけ）', file: SEARCHC, find: "return s.normalize('NFKC').toLowerCase();", replace: 'return s.toLowerCase();', tests: [SEARCHT, SCORET, HISTT] },
  { id: 'W18-02 小文字にしない（NFKC だけ）', file: SEARCHC, find: "return s.normalize('NFKC').toLowerCase();", replace: "return s.normalize('NFKC');", tests: [SEARCHT, SCORET, HISTT] },
  { id: 'W18-03 片方だけ正規化する（対象の文字は正規化せず、語だけ）', file: SEARCHC, find: "normalizeForSearch(f).includes(needle))", replace: 'f.includes(needle))', tests: [SEARCHT, SCORET] },
  { id: 'W18-04 片方だけ正規化する（語は正規化せず、対象の文字だけ）', file: SEARCHC, find: "return normalizeForSearch(typeof query === 'string' ? query : '').trim();", replace: "return (typeof query === 'string' ? query : '').trim();", tests: [SEARCHT, SCORET, HISTT] },
  { id: 'W18-05 上限（各 50 件）を外す', file: SEARCHC, find: 'const items = hits.slice(0, PROPLUS_LIMITS.searchPerKindMax);', replace: 'const items = hits;', tests: [SEARCHT, SCORET] },
  { id: 'W18-06 削除済みを出す', file: SEARCHC, find: '.filter((r) => r.deletedAt === null)', replace: '.filter(() => true)', tests: [SEARCHT, SCORET] },
  { id: 'W18-07 LIKE の逃がしを外す（escapeLike が何もしない）', file: HISTC, find: 'return s.replace(/[\\\\%_]/g, (c) => `\\\\${c}`);', replace: 'return s;', tests: [HISTT] },
  { id: 'W18-08 ESCAPE 句を外す', file: HISTC, find: "memo LIKE ? ESCAPE '\\\\' AND", replace: 'memo LIKE ? AND', tests: [HISTT] },
  { id: 'W18-09 ASCII の外のメモを読まない（日本語のメモが探せない）', file: HISTC, find: 'const otherRows = await db.getAllAsync<HistoryMemoHit>(HISTORY_MEMO_SCAN_SQL, HISTORY_MEMO_SCAN_MAX);', replace: 'const otherRows: HistoryMemoHit[] = [];', tests: [HISTT] },
  { id: 'W18-10 JS の側の絞りを外す（読んだ行を全部返す）', file: HISTC, find: 'if (!normalizeForSearch(r.memo).includes(needle)) continue;', replace: '', tests: [HISTT] },
  { id: 'W18-11 記録のメモを正規化せずに比べる', file: HISTC, find: 'normalizeForSearch(r.memo).includes(needle)', replace: 'r.memo.toLowerCase().includes(needle)', tests: [HISTT] },
  { id: 'W18-12 「ほか」の有無を ちょうど上限でも真にする', file: HISTC, find: 'hasMore: hits.length > limit', replace: 'hasMore: hits.length >= limit', tests: [HISTT] },
  { id: 'W18-13 記録のメモの上限（limit 件）を外す', file: HISTC, find: 'rows: hits.slice(0, limit)', replace: 'rows: hits', tests: [HISTT] },
  { id: 'W18-14 読む件数の上限に達しても scanCapped を立てない', file: HISTC, find: 'otherRows.length >= HISTORY_MEMO_SCAN_MAX', replace: 'false', tests: [HISTT] },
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
  { id: 'W18-39 静的な規則：読むだけの規則の DB の直接 import を外す', file: STATIC, find: "for (const m of code.matchAll(/from\\s+'(?:@\\/db\\/|@\\/db'|expo-sqlite|", replace: "for (const m of code.matchAll(/from\\s+'(?:@\\/dbZ\\/|@\\/dbZ'|expo-sqliteZ|", tests: [STATICT] },
  { id: 'W18-40 hook：記録のメモの状態を memo しない（打つたびに検索の本体が全件を走査し直す）', file: HISTH, find: 'return useMemo(() => resolveHistorySearch({ enabled, term, done }), [enabled, term, done]);', replace: 'return resolveHistorySearch({ enabled, term, done });', tests: [STATICT] },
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
  let invalid = false;
  try {
    fs.writeFileSync(p, orig.replace(find, () => replace));
    // 変異を入れた後も、構文として正しいこと（構文エラーで「落ちた」ことにしない＝見逃しを防ぐ）。型の検査は tsc の仕事
    if (/\.tsx?$/.test(m.file)) {
      const out = ts.transpileModule(fs.readFileSync(p, 'utf8'), { fileName: m.file, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 } });
      if ((out.diagnostics ?? []).length > 0) invalid = true;
    }
    if (!invalid) {
      const r = spawnSync(process.execPath, ['--test', ...m.tests], { cwd: ROOT, encoding: 'utf8' });
      failed = r.status !== 0 && !/SyntaxError/.test(`${r.stderr}${r.stdout}`);
    }
  } finally {
    fs.writeFileSync(p, orig);
  }
  if (fs.readFileSync(p, 'utf8') !== orig) throw new Error(`restore failed: ${m.file}`);
  if (invalid) { survived++; console.log(`INVALID  ${m.id}（変異を入れると構文エラー：変異の書き方を直す）`); continue; }
  if (!failed) survived++;
  console.log(`${failed ? 'killed ' : 'SURVIVED'} ${m.id}`);
}
console.log(`\n変異 ${MUTANTS.length} 件・生き残り ${survived} 件`);
process.exit(survived === 0 ? 0 : 1);
