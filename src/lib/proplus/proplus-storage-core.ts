/**
 * Pro+ のデータ 版 2 の保存の手順（純粋な手順・入出力は引数で受ける）。設計書 §5-3（読み込みの順・保存の3段・PX-06）・§7-3・§7-6（J-1〜J-4・J-7）・INV-15・INV-23。
 *
 * ここはファイルと kv の**実体を持たない**。差し替えられる入出力の層（`ProPlusIoPort`・`ProPlusKvPort`）を受け取り、手順だけを書く。
 * 実体は `proplus-storage.ts`（iOS・`expo-file-system/legacy` と `expo-sqlite/kv-store`）と `proplus-storage.web.ts`（localStorage）。
 * テストは偽の層（落とす場所を選べる）でこの手順を総当たりする（`proplus-storage-core.test.mjs`）。
 *
 * ■ 読み込み（`loadProPlusStateV2`・§5-3 の表の1〜7）
 *   v2 の本体 → `.tmp` → `.bak` の順に、最初に決まったものを使う。本体が壊れている・版が新しい・読み取りの失敗は **`blocked`**（v1 へ戻らない）。
 *   v2 が全部無い（または `.tmp` だけが壊れている）時だけ v1 を読む（今の `loadProPlusState` と同じ順：本体 → `.tmp` → `.bak`）。v1 が読めたら
 *   `migrateV1toV2` → v2 として保存（3段）→ 使う。**v1 のファイルは読むだけで、書き換え・改名・削除をしない**（消すのは PX-06 だけ）。
 *   **`empty` は「v1・v2 の本体・`.tmp`・`.bak` が全部無い時」だけ**。読めない・壊れている・新しい版のファイルが1つでもあれば、どの組み合わせでも `blocked`
 *   （今の v1 の読み込みが「壊れた `.tmp`・`.bak` だけ」を `empty` に丸めていたのを、`blocked`（`invalid`）に直した）
 *
 * ■ 保存（`saveProPlusStateV2`・3段）
 *   ⓪ `assertSerializableV2` が `ok` でなければ**何も書かずに**投げる ①`.tmp` に書く ②読み直して検査（書いた文字列と同じ・`parseProPlusStateV2` が `ok`）
 *   ③本体があれば `.bak` へ移す ④`.tmp` を本体へ移す。本体が無く `.tmp` が読める時（`.tmp` から復旧した後）は、①の前に `.tmp` を本体へ移す
 *   （①が `.tmp` を書き潰すと、唯一の写しが壊れるため）。①②が投げた時は、書いた `.tmp` を消す（消せなくても本体は無傷）
 *
 * ■ PX-06（`runProPlusDeleteSteps`・`deleteAllProPlusFiles`・`resumeProPlusDelete`）
 *   手順 1（kv の印）→ 2（v1：`.tmp`・`.bak`・本体）→ 3（v2：`.tmp`・`.bak`・本体）→ 4（`attachments/`）→ 5（通知の取り消しの計画・kv）→ 6（射影・Watch の控え・kv）→
 *   7（印を消す）。どの手順も「無ければ何もしない」。起動の時に印があれば、読み込みの前に 2〜7 を流す。印を書けなければ**何も消さない**。
 *   通知の取り消し・射影・Watch の差し込み口は `ProPlusDeleteHooks`（実際の呼び出しは W-16b・W-19）
 */
import { planNotifications, type NotificationCancel, type ScheduledMap } from './proplus-notifications-core';
import type { ProPlusAccess } from './proplus-access-core';
import { buildWidgetSnapshot, projectionWriteMode, type WidgetSnapshotV1 } from './proplus-projection-core';
import { parseProPlusState, type ProPlusState } from './proplus-store-core';
import {
  assertSerializableV2, EMPTY_PROPLUS_STATE_V2, migrateV1toV2, parseProPlusStateV2,
  type ProPlusBlockedReason, type ProPlusStateV2,
} from './proplus-v2-core';

// ─── 入出力の層（差し替えられる） ────────────────────────────────────────────────────────

export type ProPlusFileStat = { isDirectory: boolean; size: number | null; modifiedAtMs: number | null };

/**
 * ファイルの層。パスは呼び出し側が `ProPlusLayout` で作った文字列をそのまま渡す。
 * `exists`・`readText`・`stat`・`listDir` の失敗は投げる（読み込みは `blocked: read_error` にする）。`remove` は無くてもエラーにしない（何度流してもよい）。
 */
export type ProPlusIoPort = {
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  /** 移動先がある時は置き換える（iOS の `moveAsync` は移動先を消してから移す） */
  move(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  /** ファイル・フォルダ（中ごと）を消す。無ければ何もしない */
  remove(path: string): Promise<void>;
  /** 途中のフォルダも作る。あれば何もしない */
  makeDir(path: string): Promise<void>;
  /** フォルダの中の名前の一覧。フォルダが無ければ空 */
  listDir(path: string): Promise<string[]>;
  /** 無ければ null */
  stat(path: string): Promise<ProPlusFileStat | null>;
};

/** kv の層（`expo-sqlite/kv-store`・Web は localStorage）。キーは `PROPLUS_KV_KEYS`（Web の `travelrate:` の前置きは実体が足す） */
export type ProPlusKvPort = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

export type ProPlusFileSet = { main: string; tmp: string; bak: string };

export type ProPlusLayout = {
  /** `proplus/`（末尾の `/` つき）。Web では使わない */
  dir: string;
  /** `proplus/attachments/`（末尾の `/` つき）。添付のファイルを持たない環境（Web）では空文字 */
  attachmentsDir: string;
  v1: ProPlusFileSet;
  v2: ProPlusFileSet;
};

/** iOS の置き場：`<documentDirectory>proplus/`（`documentDirectory` は末尾が `/`） */
export function makeNativeLayout(documentDirectory: string): ProPlusLayout {
  const dir = `${documentDirectory}proplus/`;
  return {
    dir,
    attachmentsDir: `${dir}attachments/`,
    v1: { main: `${dir}proplus-v1.json`, tmp: `${dir}proplus-v1.json.tmp`, bak: `${dir}proplus-v1.json.bak` },
    v2: { main: `${dir}proplus-v2.json`, tmp: `${dir}proplus-v2.json.tmp`, bak: `${dir}proplus-v2.json.bak` },
  };
}

/** 実体（`proplus-storage.ts`・`.web.ts`）が両方とも満たす形 */
export type ProPlusPlatform = {
  io: ProPlusIoPort;
  kv: ProPlusKvPort;
  layout: ProPlusLayout;
  /** 添付のファイルを置ける環境か（Web は false。`url` の添付だけ） */
  attachmentsEnabled: boolean;
};

export const PROPLUS_KV_KEYS = {
  /** PX-06 の途中の印（`{ startedAt }`）。あれば起動の時、読み込みの前に削除を最後まで流す（§5-3・§7-3） */
  deletePending: 'proplus_delete_pending_v1',
  /** リマインダーの ID → OS の通知の ID と鳴る時刻（端末ごと。§5-4） */
  notifications: 'proplus_notifications_v1',
  /** Watch の操作の重複除け（直近500件の `opId`。§5-5） */
  watchOps: 'proplus_watch_ops_v1',
} as const;

// ─── 読み込み ──────────────────────────────────────────────────────────────────────

export type ProPlusLoadResult =
  | {
    status: 'ok';
    state: ProPlusStateV2;
    /** どこから読んだか。`v1` は版 1 から移行した（`migrationSaved` は v2 へ保存できたか。できなければ次の保存で書く） */
    source: 'v2' | 'v2_tmp' | 'v2_bak' | 'v1';
    migrationSaved?: boolean;
  }
  | { status: 'empty'; state: ProPlusStateV2 }
  | { status: 'blocked'; reason: ProPlusBlockedReason; state: ProPlusStateV2 };

type ReadV2 = { kind: 'missing' } | { kind: 'ok'; state: ProPlusStateV2 } | { kind: 'bad'; reason: 'newer_version' | 'invalid' };

/** 1つの v2 のファイルを読む。入出力の失敗は投げる（呼び手が `read_error` にする） */
async function readV2(io: ProPlusIoPort, path: string): Promise<ReadV2> {
  if (!(await io.exists(path))) return { kind: 'missing' };
  const text = await io.readText(path);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'bad', reason: 'invalid' };
  }
  const parsed = parseProPlusStateV2(raw);
  return parsed.ok ? { kind: 'ok', state: parsed.state } : { kind: 'bad', reason: parsed.reason };
}

type ReadV1 =
  | { kind: 'none' }
  | { kind: 'ok'; state: ProPlusState }
  | { kind: 'blocked'; reason: 'newer_version' | 'invalid' };

async function readOneV1(io: ProPlusIoPort, path: string): Promise<{ kind: 'missing' } | { kind: 'ok'; state: ProPlusState } | { kind: 'bad'; reason: 'newer_version' | 'invalid' }> {
  if (!(await io.exists(path))) return { kind: 'missing' };
  const text = await io.readText(path);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'bad', reason: 'invalid' };
  }
  const parsed = parseProPlusState(raw);
  return parsed.ok ? { kind: 'ok', state: parsed.state } : { kind: 'bad', reason: parsed.reason };
}

/**
 * v1 を読む（今の `loadProPlusState` と同じ順：本体 → `.tmp` → `.bak`）。**今の関数との違い**：本体が無く、`.tmp`・`.bak` に壊れたファイルしか無い時は
 * `empty` ではなく `blocked`（`invalid`）。読めないものを「無い」と見ない（INV-23）
 */
async function readV1(io: ProPlusIoPort, f: ProPlusFileSet): Promise<ReadV1> {
  const main = await readOneV1(io, f.main);
  if (main.kind === 'ok') return main;
  if (main.kind === 'bad') return { kind: 'blocked', reason: main.reason };
  let anyBad = false;
  for (const path of [f.tmp, f.bak]) {
    const r = await readOneV1(io, path);
    if (r.kind === 'ok') return r;
    if (r.kind === 'bad') {
      if (r.reason === 'newer_version') return { kind: 'blocked', reason: 'newer_version' };
      anyBad = true;
    }
  }
  return anyBad ? { kind: 'blocked', reason: 'invalid' } : { kind: 'none' };
}

const blocked = (reason: ProPlusBlockedReason): ProPlusLoadResult => ({ status: 'blocked', reason, state: EMPTY_PROPLUS_STATE_V2 });

/** §5-3 の表の順に読む。**書くのは、v1 から移行した時の v2 の保存だけ**（`blocked`・`empty` では何も書かない）。投げない */
export async function loadProPlusStateV2(io: ProPlusIoPort, layout: ProPlusLayout): Promise<ProPlusLoadResult> {
  try {
    const main = await readV2(io, layout.v2.main);
    if (main.kind === 'ok') return { status: 'ok', state: main.state, source: 'v2' };
    if (main.kind === 'bad') return blocked(main.reason); // 表の 2：v1 へ戻らない

    let tmpBroken = false;
    const tmp = await readV2(io, layout.v2.tmp);
    if (tmp.kind === 'ok') return { status: 'ok', state: tmp.state, source: 'v2_tmp' }; // 表の 3
    if (tmp.kind === 'bad') {
      if (tmp.reason === 'newer_version') return blocked('newer_version'); // 表の 4
      tmpBroken = true; // 壊れた `.tmp` だけ：v2 の最初の保存が落ちた（表の 7 へ）
    }
    const bak = await readV2(io, layout.v2.bak);
    if (bak.kind === 'ok') return { status: 'ok', state: bak.state, source: 'v2_bak' }; // 表の 5
    if (bak.kind === 'bad') return blocked(bak.reason); // 表の 6：`.bak` があるのは v2 を一度でも保存した印

    // 表の 7：v1 を読む
    const v1 = await readV1(io, layout.v1);
    if (v1.kind === 'blocked') return blocked(v1.reason);
    if (v1.kind === 'none') {
      // v1・v2 の本体・`.bak` は全部無い。壊れた `.tmp` が残っている時は「無い」と言い切れない（INV-23）
      return tmpBroken ? blocked('invalid') : { status: 'empty', state: EMPTY_PROPLUS_STATE_V2 };
    }
    const migrated = migrateV1toV2(v1.state);
    let migrationSaved = false;
    try {
      await saveProPlusStateV2(io, layout, migrated);
      migrationSaved = true;
    } catch {
      // 保存に失敗：移行した状態をメモリで使い、次の保存の時に v2 へ書く。次の起動では同じ v1 から同じ v2 ができる
    }
    return { status: 'ok', state: migrated, source: 'v1', migrationSaved };
  } catch {
    return blocked('read_error');
  }
}

// ─── 保存（3段） ───────────────────────────────────────────────────────────────────

export type ProPlusSaveErrorKind = 'not_serializable' | 'verify_failed' | 'tmp_unsafe';

export class ProPlusSaveError extends Error {
  kind: ProPlusSaveErrorKind;
  constructor(kind: ProPlusSaveErrorKind, detail?: string) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'ProPlusSaveError';
    this.kind = kind;
  }
}

/**
 * 状態を v2 の本体として保存する（⓪検査 ①`.tmp` ②読み直し ③本体→`.bak` ④`.tmp`→本体）。失敗は投げる（呼び手が状態を戻す）。
 * `assertSerializableV2` が `ok` でない状態は、**`.tmp` も書かずに**投げる。呼び出しは1本ずつに揃えること（`proplus-engine-core.ts` の列）
 */
export async function saveProPlusStateV2(io: ProPlusIoPort, layout: ProPlusLayout, state: ProPlusStateV2): Promise<void> {
  const check = assertSerializableV2(state);
  if (!check.ok) throw new ProPlusSaveError('not_serializable', check.reason);
  const text = JSON.stringify(state);
  const f = layout.v2;

  await io.makeDir(layout.dir);
  // `.tmp` から復旧した後（本体が無い）は、①が唯一の写しの `.tmp` を書き潰す前に、`.tmp` を本体へ移す
  if (!(await io.exists(f.main)) && (await io.exists(f.tmp))) {
    const r = await readV2(io, f.tmp);
    if (r.kind === 'ok') await io.move(f.tmp, f.main);
    else if (r.kind === 'bad' && r.reason === 'newer_version') throw new ProPlusSaveError('tmp_unsafe', 'newer_version');
  }

  try {
    await io.writeText(f.tmp, text); // ①
    const back = await io.readText(f.tmp); // ②
    const parsed = back === text ? parseProPlusStateV2(JSON.parse(back)) : null;
    if (!parsed || !parsed.ok) throw new ProPlusSaveError('verify_failed');
  } catch (e) {
    // 書いた（または書きかけの）`.tmp` を残さない。本体・`.bak` には触れていない。消せなくても次の保存が上書きする
    try {
      await io.remove(f.tmp);
    } catch {
      // 何もしない
    }
    throw e;
  }
  if (await io.exists(f.main)) await io.move(f.main, f.bak); // ③
  await io.move(f.tmp, f.main); // ④
}

// ─── PX-06（Pro+ のデータを全部消す） ──────────────────────────────────────────────

/** 通知・射影・Watch の差し込み口（実際の予約・App Group・WatchConnectivity の呼び出しは W-16b・W-19）。付けない時は何もしない */
export type ProPlusDeleteHooks = {
  /** 手順 5：予約済みの通知の取り消し（`planNotifications` の `cancel_all` の結果） */
  cancelNotifications?: (cancel: NotificationCancel[]) => Promise<void>;
  /** 手順 6：App Group の射影を消して、`projectionWriteMode` に従う射影を書く（`snapshot` は書く中身） */
  replaceProjection?: (snapshot: WidgetSnapshotV1) => Promise<void>;
  /** 手順 6：App Group の `ops/` の中を消す・Watch へ中身の無い context を送り Watch の控えを消させる */
  clearWatchData?: () => Promise<void>;
};

export type ProPlusDeleteDeps = {
  io: ProPlusIoPort;
  kv: ProPlusKvPort;
  layout: ProPlusLayout;
  /** 射影の種類を決めるアクセス（PX-06 の後の `locked` か空かを `projectionWriteMode` で決める） */
  access: ProPlusAccess;
  now: () => Date;
  hooks?: ProPlusDeleteHooks;
};

/** 印の中身。`startedAt` が文字列の `{ startedAt }` だけを印とみなす（それ以外・読めない値は「無い」＝何も消さない：§7-3） */
export function parseDeleteMarker(raw: string | null): { startedAt: string } | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { startedAt?: unknown }).startedAt === 'string') {
      return { startedAt: (v as { startedAt: string }).startedAt };
    }
  } catch {
    // 読めない
  }
  return null;
}

/** kv `proplus_notifications_v1` の値。形の合う項目だけ（読めない値は空＝取り消す相手が分からない：kv は派生の値） */
export function parseScheduledMap(raw: string | null): ScheduledMap {
  if (raw === null) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, { osId: string; fireAt: string; sig?: string }> = {};
    for (const [k, e] of Object.entries(v as Record<string, unknown>)) {
      if (k === '__proto__') continue;
      const x = e as { osId?: unknown; fireAt?: unknown; sig?: unknown } | null;
      if (x && typeof x.osId === 'string' && typeof x.fireAt === 'string') {
        out[k] = typeof x.sig === 'string' ? { osId: x.osId, fireAt: x.fireAt, sig: x.sig } : { osId: x.osId, fireAt: x.fireAt };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** `attachments/` のフォルダごと消してよい場所か（`.../proplus/attachments/`。`proplus/` 自体・`documentDirectory` を消さない） */
export function isSafeAttachmentsDir(layout: ProPlusLayout): boolean {
  const d = layout.attachmentsDir;
  return d.length > 0 && d.endsWith('/proplus/attachments/') && !d.includes('..') && d === `${layout.dir}attachments/`;
}

/**
 * 手順 2〜7（印はもう書いてある）。**どの手順も無ければ何もしない**ので、何度流してもよい。途中で投げたら、そこで止まる（印は残る）。
 * 旅行・記録・写真（`documentDirectory/photos/`）・`travelrate.db` には触れない
 */
export async function runProPlusDeleteSteps(deps: ProPlusDeleteDeps): Promise<void> {
  const { io, kv, layout, hooks } = deps;
  // 2：v1（v1 を先に消す：v2 を先に消して落ちると、次の起動で v1 から移行し直して戻るため）
  for (const p of [layout.v1.tmp, layout.v1.bak, layout.v1.main]) await io.remove(p);
  // 3：v2（本体を最後に消す：本体を先に消して落ちると、`.tmp`・`.bak` から戻るため）
  for (const p of [layout.v2.tmp, layout.v2.bak, layout.v2.main]) await io.remove(p);
  // 4：添付
  if (isSafeAttachmentsDir(layout)) await io.remove(layout.attachmentsDir);
  // 5：予約済みの通知を全部取り消す・kv を消す
  const scheduled = parseScheduledMap(await kv.get(PROPLUS_KV_KEYS.notifications));
  const plan = planNotifications({ state: EMPTY_PROPLUS_STATE_V2, access: 'hidden', loadStatus: { status: 'empty' }, now: deps.now(), scheduled });
  if (plan.kind === 'cancel_all' && plan.cancel.length > 0) await hooks?.cancelNotifications?.(plan.cancel);
  await kv.remove(PROPLUS_KV_KEYS.notifications);
  // 6：射影（データは無い。`full` なら空で `locked: false`、それ以外は `locked`）・Watch の控え
  const mode = projectionWriteMode(deps.access, { status: 'empty' });
  if (mode === 'locked' || mode === 'empty') {
    const r = buildWidgetSnapshot({
      state: EMPTY_PROPLUS_STATE_V2, access: deps.access, loadStatus: { status: 'empty' }, now: deps.now(), trip: null, tz: null,
    });
    if (r.write) await hooks?.replaceProjection?.(r.snapshot);
  }
  await hooks?.clearWatchData?.();
  await kv.remove(PROPLUS_KV_KEYS.watchOps);
  // 7：印を消す
  await kv.remove(PROPLUS_KV_KEYS.deletePending);
}

/**
 * PX-06 の全体（手順 1〜7）。**利用者が確認した後の操作からだけ呼ぶ**（`proplus-engine-core.ts` の `deleteAll`）。
 * 手順 1（印）を書けなければ何も消さずに投げる。2〜7 で投げたら、印が残るので次の起動の `resumeProPlusDelete` が続きを流す
 */
export async function deleteAllProPlusFiles(deps: ProPlusDeleteDeps): Promise<void> {
  await deps.kv.set(PROPLUS_KV_KEYS.deletePending, JSON.stringify({ startedAt: deps.now().toISOString() }));
  await runProPlusDeleteSteps(deps);
}

/**
 * 起動の時、読み込みの**前に**呼ぶ。印があれば 2〜7 をもう一度流す（`resumed`）。無い・読めない値は何もしない（`none`。書かない）。投げない：
 * 流している途中で失敗したら `failed`（印は残る。呼び手はデータを使わない）
 */
export async function resumeProPlusDelete(deps: ProPlusDeleteDeps): Promise<'none' | 'resumed' | 'failed'> {
  let marker: { startedAt: string } | null;
  try {
    marker = parseDeleteMarker(await deps.kv.get(PROPLUS_KV_KEYS.deletePending));
  } catch {
    return 'none';
  }
  if (!marker) return 'none';
  try {
    await runProPlusDeleteSteps(deps);
    return 'resumed';
  } catch {
    return 'failed';
  }
}

/** v1・v2 のどれか（本体・`.tmp`・`.bak`）が残っているか。読めなければ true（残っているとみなす） */
export async function anyProPlusDataFileExists(io: ProPlusIoPort, layout: ProPlusLayout): Promise<boolean> {
  try {
    for (const p of [layout.v1.main, layout.v1.tmp, layout.v1.bak, layout.v2.main, layout.v2.tmp, layout.v2.bak]) {
      if (await io.exists(p)) return true;
    }
    return false;
  } catch {
    return true;
  }
}
