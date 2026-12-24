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
 *   `migrateV1toV2` → v2 として保存（3段）→ 使う。**v1 のファイルは読むだけで、書き換え・改名・削除をしない**（消すのは PX-06 と、本体を確かめた後の PX-07 だけ）。
 *   **`empty` は「v1・v2 の本体・`.tmp`・`.bak` が全部無い時」だけ**。読めない・壊れている・新しい版のファイルが1つでもあれば、どの組み合わせでも `blocked`
 *   （今の v1 の読み込みが「壊れた `.tmp`・`.bak` だけ」を `empty` に丸めていたのを、`blocked`（`invalid`）に直した）
 *
 * ■ 保存（`saveProPlusStateV2`・3段）
 *   ⓪ `assertSerializableV2` が `ok` でなければ**何も書かずに**投げる ①`.tmp` に書く ②読み直して検査（書いた文字列と同じ・`parseProPlusStateV2` が `ok`）
 *   ③本体があれば `.bak` へ移す ④`.tmp` を本体へ移す。本体が無く `.tmp` が読める時（`.tmp` から復旧した後）は、①の前に `.tmp` を本体へ移す
 *   （①が `.tmp` を書き潰すと、唯一の写しが壊れるため）。①②が投げた時は、書いた `.tmp` を消す（消せなくても本体は無傷）
 *   **保存が投げた時の確かめ（`settleProPlusSave`・M-1）**：③④は try の外で、失敗しても一時ファイルを残す（唯一の写しを消さない）。そのため、投げた後に
 *   「次の起動が読む状態」を**読み取りだけ**で確かめる（読み込みと同じ規則：`readProPlusStateV2`）。新しい状態なら成功・前の状態なら失敗・確かめられないなら
 *   「保存の結果が分からない」（呼び手は以後の書き込みを止める）。返り値・メモリ・ファイルを一致させるための部品で、呼び手は `proplus-engine-core.ts` だけ
 *
 * ■ PX-06（`runProPlusDeleteSteps`・`deleteAllProPlusFiles`・`resumeProPlusDelete`）
 *   手順 1（kv の印）→ 2（v1：`.tmp`・`.bak`・本体）→ 3（v2：`.tmp`・`.bak`・本体）→ 4（`attachments/`）→ 5（通知の取り消しの計画・kv）→ 6（射影・Watch の控え・kv）→
 *   7（印を消す）。どの手順も「無ければ何もしない」。起動の時に印があれば、読み込みの前に 2〜7 を流す。印を書けなければ**何も消さない**。
 *   通知の取り消し・射影・Watch の差し込み口は `ProPlusDeleteHooks`（実際の呼び出しは W-16b・W-19）
 *
 * ■ PX-07（旅行 1 件の完全削除。`removeProPlusCopiesAfterPurge`。`design/px07-08-hard-delete-design-2026-12.md` §3-3 の 6・7）
 *   ほかの旅行のデータは残すので、**v2 の本体を読み直して、保存した状態と同じと確かめた後だけ**、控え（v2 の `.tmp`・`.bak`）と版 1 を消す（PX-06 と順が逆）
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

/**
 * §5-3 の表の順に**読むだけ**（書かない）。版 1 から移行する時は、移行した状態を `source: 'v1'`・`migrationSaved: false` で返す（保存は呼び手）。
 * `loadProPlusStateV2`・`settleProPlusSave`（保存が投げた後の確かめ）が使う。投げない
 */
export async function readProPlusStateV2(io: ProPlusIoPort, layout: ProPlusLayout): Promise<ProPlusLoadResult> {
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
    return { status: 'ok', state: migrateV1toV2(v1.state), source: 'v1', migrationSaved: false };
  } catch {
    return blocked('read_error');
  }
}

/** §5-3 の表の順に読む。**書くのは、v1 から移行した時の v2 の保存だけ**（`blocked`・`empty` では何も書かない。保存の直前に v2 の本体・`.bak`・`.tmp` を見直す）。投げない */
export async function loadProPlusStateV2(io: ProPlusIoPort, layout: ProPlusLayout): Promise<ProPlusLoadResult> {
  const r = await readProPlusStateV2(io, layout);
  if (r.status !== 'ok' || r.source !== 'v1') return r;
  // 移行の保存の前に、v2 の本体・`.bak` が無い事をもう一度見る。`exists` が 1 回だけ「無い」と答えると、ここで新しい v2 を `.bak` へ退けて古い版 1 を
  // 本体に書いてしまう。在る・確かめられないなら、何も書かずに読めない扱いにする（読み直せば本体が読める）。`.tmp` は、正しい版・新しい版なら
  // 同じく止める（移行の保存が上書きする）。壊れた `.tmp` だけでは止めない（表の 7：v2 の最初の保存が落ちた端末は版 1 から移行する）
  try {
    if ((await io.exists(layout.v2.main)) || (await io.exists(layout.v2.bak))) return blocked('read_error');
    const tmp = await readV2(io, layout.v2.tmp);
    if (tmp.kind === 'ok' || (tmp.kind === 'bad' && tmp.reason === 'newer_version')) return blocked('read_error');
  } catch {
    return blocked('read_error');
  }
  let migrationSaved = false;
  try {
    await saveProPlusStateV2(io, layout, r.state);
    migrationSaved = true;
  } catch {
    // 保存に失敗：移行した状態をメモリで使い、次の保存の時に v2 へ書く。次の起動では同じ v1 から同じ v2 ができる
  }
  return { status: 'ok', state: r.state, source: 'v1', migrationSaved };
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

/** 順序に依らない文字列（キーを並べ替えて JSON にする）。状態の同じ・違うを比べるため */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** 状態を「ファイルに書いて読み直した形」にして比べる印にする。読み直せない状態は null */
function stateFingerprint(state: ProPlusStateV2): string | null {
  try {
    const parsed = parseProPlusStateV2(JSON.parse(JSON.stringify(state)));
    return parsed.ok ? stableJson(parsed.state) : null;
  } catch {
    return null;
  }
}

/**
 * 保存が投げた後の確かめ（M-1）。**読み取りだけ**で、次の起動が読む状態（読み込みと同じ規則）が `next`（新しい状態）か `prev`（前の状態）かを返す。
 * どちらでもない・読めない・`blocked` なら `unknown`（呼び手は失敗として扱い、以後の書き込みを止める。データは消さない）。
 * 例外：次の起動が本体から `prev` を読む時に限り、残った一時ファイルを消してよい（本体が読めて前の状態と同じと確かめた後だけ。消せなくても結果は変わらない）。
 * 投げない。呼び出しは `proplus-engine-core.ts` の `commit` だけ（静的テストで固定）
 */
export async function settleProPlusSave(
  io: ProPlusIoPort, layout: ProPlusLayout, prev: ProPlusStateV2, next: ProPlusStateV2,
): Promise<'new' | 'prev' | 'unknown'> {
  try {
    const r = await readProPlusStateV2(io, layout);
    if (r.status === 'blocked') return 'unknown';
    const disk = stateFingerprint(r.state);
    if (disk === null) return 'unknown';
    if (disk === stateFingerprint(next)) return 'new';
    if (disk === stateFingerprint(prev)) {
      if (r.status === 'ok' && r.source === 'v2') {
        try {
          await io.remove(layout.v2.tmp);
        } catch {
          // 消せなくても、次の起動は本体を読む
        }
      }
      return 'prev';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

// ─── PX-06（Pro+ のデータを全部消す） ──────────────────────────────────────────────

/** 通知・射影・Watch の差し込み口（実際の予約・App Group・WatchConnectivity の呼び出しは W-16b・W-19）。付けない時は何もしない */
export type ProPlusDeleteHooks = {
  /** 手順 5：予約済みの通知の取り消し（`planNotifications` の `cancel_all` の結果） */
  cancelNotifications?: (cancel: NotificationCancel[]) => Promise<void>;
  /** 手順 5：対応表に頼らず、OS の予約を全部取り消し、表示済みの通知も消す（対応表が壊れていると上の取り消しが 0 件になるため。W-16b がつなぐ） */
  cancelAllNotifications?: () => Promise<void>;
  /** 手順 6：App Group の射影を消して、`projectionWriteMode` に従う射影を書く（`snapshot` は書く中身） */
  replaceProjection?: (snapshot: WidgetSnapshotV1) => Promise<void>;
  /** 手順 6：App Group の `ops/` の中を消す・Watch へ中身の無い context を送り Watch の控えを消させる */
  /** `resume`：途中で止まった削除の続きの回だけ渡す（削除を始めた時刻）。1 回目は渡さない */
  clearWatchData?: (resume?: { startedAt: string }) => Promise<void>;
};

export type ProPlusDeleteDeps = {
  /** 続きの回だけ：削除の印の時刻（手順 6 の口へ渡す） */
  resumedSince?: string;
  io: ProPlusIoPort;
  kv: ProPlusKvPort;
  layout: ProPlusLayout;
  /** 射影の種類を決めるアクセス（PX-06 の後の `locked` か空かを `projectionWriteMode` で決める） */
  access: ProPlusAccess;
  now: () => Date;
  hooks?: ProPlusDeleteHooks;
};

/**
 * 印の中身。`startedAt` が**日付として読める空でない文字列**の `{ startedAt }` だけを印とみなす（空文字・日付でない文字列・それ以外・読めない値は
 * 「印ではない」＝削除を走らせない：S-11）。注意：**kv の読み取りの例外は、ここの「印ではない」とは別**（`readDeleteMarker` が「分からない」にする：§7-3）
 */
export function parseDeleteMarker(raw: string | null): { startedAt: string } | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const at = (v as { startedAt?: unknown }).startedAt;
      if (typeof at === 'string' && at.trim() !== '' && Number.isFinite(Date.parse(at))) return { startedAt: at };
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

/** 削除の手順の計画・射影は状態が空（リマインダーも旅行も無い）なので、終了した旅行の集合（H-X25）は空。型が必須としている引数の「空である」ことを、ここで名前にして示す */
const NO_ENDED_TRIPS: ReadonlySet<number> = new Set<number>();

/** 手順の中で「済んだ」と確かめた所。途中で投げた時に、呼び手（`resetAll`）が残った物を言うために渡す */
export type ProPlusDeletePart = 'notifications' | 'projection' | 'watch';

/**
 * `not_attached`：OS の予約の全取り消しの口（`cancelAllNotifications`）が付いていない＝対応表に無い予約が残っていないとは言えない。
 * 口の時間切れ・例外は、ここでは返さず投げる（印と対応表が残る）
 */
export type ProPlusDeleteReport = { osReservations: 'cancelled' | 'not_attached' };

/**
 * 手順 2〜7（印はもう書いてある）。**どの手順も無ければ何もしない**ので、何度流してもよい。途中で投げたら、そこで止まる（印は残る）。
 * 旅行・記録・写真（`documentDirectory/photos/`）・`travelrate.db` には触れない
 */
export async function runProPlusDeleteSteps(deps: ProPlusDeleteDeps, done?: Set<ProPlusDeletePart>): Promise<ProPlusDeleteReport> {
  const { io, kv, layout, hooks } = deps;
  // 2：v1（v1 を先に消す：v2 を先に消して落ちると、次の起動で v1 から移行し直して戻るため）
  for (const p of [layout.v1.tmp, layout.v1.bak, layout.v1.main]) await io.remove(p);
  // 3：v2（本体を最後に消す：本体を先に消して落ちると、`.tmp`・`.bak` から戻るため）
  for (const p of [layout.v2.tmp, layout.v2.bak, layout.v2.main]) await io.remove(p);
  // 4：添付
  if (isSafeAttachmentsDir(layout)) await io.remove(layout.attachmentsDir);
  // 5：予約済みの通知を全部取り消す・kv を消す
  const scheduled = parseScheduledMap(await kv.get(PROPLUS_KV_KEYS.notifications));
  // 終了した旅行の集合（H-X25）：`hidden` は旅行の状態を見ずに全部取り消す・状態は空でリマインダーが無いので、型のために空の集合を渡すだけ（振る舞いは変えない）
  const plan = planNotifications({ state: EMPTY_PROPLUS_STATE_V2, access: 'hidden', loadStatus: { status: 'empty' }, now: deps.now(), scheduled, endedTripIds: NO_ENDED_TRIPS });
  const cancelAll = hooks?.cancelAllNotifications;
  if (plan.kind === 'cancel_all' && plan.cancel.length > 0) {
    try {
      await hooks?.cancelNotifications?.(plan.cancel);
    } catch (e) {
      // 1件ずつが失敗し続けても削除は止めない（下の全部の取り消しが消す）。全部の取り消しが無い時は、ここで未完了に残す
      if (!cancelAll) throw e;
    }
  }
  // 対応表を消す前に呼ぶ（失敗した時、次の回が対応表を使える）
  if (cancelAll) await cancelAll();
  await kv.remove(PROPLUS_KV_KEYS.notifications);
  done?.add('notifications');
  // 6：射影（データは無い。`full` なら空で `locked: false`、それ以外は `locked`）・Watch の控え
  const mode = projectionWriteMode(deps.access, { status: 'empty' });
  if (mode === 'locked' || mode === 'empty') {
    const r = buildWidgetSnapshot({
      state: EMPTY_PROPLUS_STATE_V2, access: deps.access, loadStatus: { status: 'empty' }, now: deps.now(), trip: null, tz: null, endedTripIds: NO_ENDED_TRIPS, // 状態は空・旅行は無い（型のためだけ）
    });
    if (r.write) await hooks?.replaceProjection?.(r.snapshot);
  }
  done?.add('projection');
  if (deps.resumedSince === undefined) await hooks?.clearWatchData?.();
  else await hooks?.clearWatchData?.({ startedAt: deps.resumedSince });
  await kv.remove(PROPLUS_KV_KEYS.watchOps);
  done?.add('watch');
  // 印を消す前に、2〜4 が本当に効いた事を確かめる（削除が黙って効かないと、印の無いまま本文が残る）。残る・確かめられないなら投げる＝印が残り、続きが流れる
  const attachmentsLeft = isSafeAttachmentsDir(layout) && (await io.listDir(layout.attachmentsDir)).length > 0;
  if (attachmentsLeft || (await anyProPlusDataFileExists(io, layout))) throw new Error('proplus files left');
  // 7：印を消す
  await kv.remove(PROPLUS_KV_KEYS.deletePending);
  return { osReservations: cancelAll ? 'cancelled' : 'not_attached' };
}

/**
 * 手順 1：印を書く。**書けなかった**（`not_written`）：印は無いと確かめた＝何も消していない。
 * **書けたのに例外かもしれない**ので、失敗したら印を消し直し、読み直して確かめる（M-3 の a）。印が**残っている・読めない**なら `unsettled`
 * （削除の途中として扱う：呼び手は書き込みを止め、次の起動の `resumeProPlusDelete` が続きを流す）。印の値が印の形でなければ「印は無い」
 */
export async function writeDeleteMarker(deps: Pick<ProPlusDeleteDeps, 'kv' | 'now'>): Promise<'written' | 'not_written' | 'unsettled'> {
  const { kv } = deps;
  // 前の（途中で止まった）削除の印があるか。あれば、書き直しに失敗しても**消さない**（前の印が続きを流す）。読めなければ「あるかもしれない」
  let hadMarker = false;
  try {
    hadMarker = parseDeleteMarker(await kv.get(PROPLUS_KV_KEYS.deletePending)) !== null;
  } catch {
    hadMarker = true;
  }
  try {
    await kv.set(PROPLUS_KV_KEYS.deletePending, JSON.stringify({ startedAt: deps.now().toISOString() }));
    return 'written';
  } catch {
    // 書けたかもしれない：消し直して、無いと確かめる
  }
  if (hadMarker) return 'unsettled';
  try {
    await kv.remove(PROPLUS_KV_KEYS.deletePending);
  } catch {
    // 消せなくても、読み直して確かめる
  }
  try {
    return parseDeleteMarker(await kv.get(PROPLUS_KV_KEYS.deletePending)) === null ? 'not_written' : 'unsettled';
  } catch {
    return 'unsettled';
  }
}

/**
 * PX-06 の全体（手順 1〜7）。**利用者が確認した後の操作からだけ呼ぶ**（`proplus-engine-core.ts` の `deleteAll`。静的テストで固定）。
 * 手順 1（印）を書けなければ何も消さずに投げる。2〜7 で投げたら、印が残るので次の起動の `resumeProPlusDelete` が続きを流す
 */
export async function deleteAllProPlusFiles(deps: ProPlusDeleteDeps): Promise<void> {
  const marker = await writeDeleteMarker(deps);
  if (marker !== 'written') throw new Error(`delete marker ${marker}`);
  await runProPlusDeleteSteps(deps);
}

async function readDeleteMarkerAt(kv: ProPlusKvPort): Promise<{ startedAt: string } | 'none' | 'unreadable'> {
  try {
    return parseDeleteMarker(await kv.get(PROPLUS_KV_KEYS.deletePending)) ?? 'none';
  } catch {
    return 'unreadable';
  }
}

/** 起動の時の印の読み取り。`marker`：印がある。`none`：無い・値が印の形でない（削除を走らせない）。`unreadable`：kv の読み取りが例外（**分からない**：データを使わせない） */
export async function readDeleteMarker(kv: ProPlusKvPort): Promise<'marker' | 'none' | 'unreadable'> {
  const m = await readDeleteMarkerAt(kv);
  return typeof m === 'string' ? m : 'marker';
}

/** v1・v2 の6つのファイルに、この Build が知らない版（新しい版）のものがあるか。読めないファイルがあれば `unreadable`（新しい版でないと言い切れない） */
export async function scanForNewerVersionFile(io: ProPlusIoPort, layout: ProPlusLayout): Promise<'newer' | 'clear' | 'unreadable'> {
  try {
    let newer = false;
    for (const p of [layout.v2.main, layout.v2.tmp, layout.v2.bak]) {
      const r = await readV2(io, p);
      if (r.kind === 'bad' && r.reason === 'newer_version') newer = true;
    }
    for (const p of [layout.v1.main, layout.v1.tmp, layout.v1.bak]) {
      const r = await readOneV1(io, p);
      if (r.kind === 'bad' && r.reason === 'newer_version') newer = true;
    }
    return newer ? 'newer' : 'clear';
  } catch {
    return 'unreadable';
  }
}

export type ResumeResult = 'none' | 'resumed' | 'failed' | 'unreadable' | 'newer_version';

/**
 * 起動の時、読み込みの**前に**呼ぶ。印があれば 2〜7 をもう一度流す（`resumed`）。投げない：
 * - 印が無い・値が印の形でない → `none`（何も書かない・消さない）
 * - **印の読み取りが例外** → `unreadable`（M-3 の b：「分からない」。何も書かない・消さない。呼び手はデータを使わせない）
 * - 印があるが **新しい版のファイルがある**（S-4）→ `newer_version`（流さない・印は残す。この Build が知らない版のデータを消さない）。ファイルを読めない時は `unreadable`
 * - 流している途中で失敗 → `failed`（印は残る。呼び手はデータを使わない）
 */
export async function resumeProPlusDelete(deps: ProPlusDeleteDeps): Promise<ResumeResult> {
  const m = await readDeleteMarkerAt(deps.kv);
  if (m === 'none') return 'none';
  if (m === 'unreadable') return 'unreadable';
  const scan = await scanForNewerVersionFile(deps.io, deps.layout);
  if (scan === 'newer') return 'newer_version';
  if (scan === 'unreadable') return 'unreadable';
  try {
    await runProPlusDeleteSteps({ ...deps, resumedSince: m.startedAt });
    return 'resumed';
  } catch {
    return 'failed';
  }
}

/**
 * 新しい版のファイルが 1 つでも在るか（`deleteAll`・`resetAll` 用）。`scanForNewerVersionFile` は 1 つ読めないと `unreadable` で打ち切るので、
 * 「読めないだけなら進む」呼び手が使うと、後ろにある新しい版を消してしまう。こちらは読めないファイルを飛ばして 6 つ全部を見る
 */
export async function anyNewerVersionFile(io: ProPlusIoPort, layout: ProPlusLayout): Promise<boolean> {
  const reads = [
    ...[layout.v2.main, layout.v2.tmp, layout.v2.bak].map((p) => () => readV2(io, p)),
    ...[layout.v1.main, layout.v1.tmp, layout.v1.bak].map((p) => () => readOneV1(io, p)),
  ];
  for (const read of reads) {
    try {
      const r = await read();
      if (r.kind === 'bad' && r.reason === 'newer_version') return true;
    } catch {
      // 読めないファイルは「新しい版」と数えない
    }
  }
  return false;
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

// ─── PX-07（旅行 1 件の完全削除の後の片付け） ───────────────────────────────────────

/**
 * `clean`：本体が `expected` で、控え・版 1 の 5 つが無いと確かめた。`main_unverified`：本体が無い・読めない・壊れている・違う（**何も消していない**）。
 * `copies_left`：本体は確かめたが、5 つのどれかが残っている（か、無いと確かめられない）
 */
export type ProPlusPurgeCleanupResult = { status: 'clean' } | { status: 'main_unverified' | 'copies_left'; error?: unknown };

/**
 * PX-07 の始めの確かめ（**読み取りだけ**）：次の起動が読む状態（読み込みと同じ順）が、メモリの `expected` と同じか。
 * 違う＝起動の読み込みが古い控えを読んでいた等。そのまま保存して控えを消すと、新しい方が永久に消える。投げない
 */
export async function compareProPlusDisk(io: ProPlusIoPort, layout: ProPlusLayout, expected: ProPlusStateV2): Promise<'same' | 'different' | 'unreadable'> {
  const r = await readProPlusStateV2(io, layout);
  if (r.status === 'blocked') return 'unreadable';
  const disk = stateFingerprint(r.state);
  return disk !== null && disk === stateFingerprint(expected) ? 'same' : 'different';
}

/**
 * **v2 の本体だけ**を読み直して `expected` と同じ事を確かめてから、v2 の `.tmp` → v1 の `.tmp`・`.bak`・本体 → v2 の `.bak` の順に消す。投げない。
 * `readProPlusStateV2`（`.tmp`・`.bak`・v1 へ落ちる）で確かめてはいけない：保存の④が失敗すると本体が無いまま「新しい状態を読める」ので、
 * そこで控えを消すと全部の旅行のデータが消える。消えたかは、削除が投げたかでなく、後の `exists` で決める（1 つ失敗しても残りは試す）。
 * 呼び出しは `proplus-engine-core.ts` の `purgeTrip` だけ（静的テストで固定）
 */
export async function removeProPlusCopiesAfterPurge(io: ProPlusIoPort, layout: ProPlusLayout, expected: ProPlusStateV2): Promise<ProPlusPurgeCleanupResult> {
  try {
    const main = await readV2(io, layout.v2.main);
    const disk = main.kind === 'ok' ? stateFingerprint(main.state) : null;
    if (disk === null || disk !== stateFingerprint(expected)) return { status: 'main_unverified' };
  } catch (error) {
    return { status: 'main_unverified', error };
  }
  // v2 の `.bak` は最後：読み込みの順は 本体 → `.tmp` → `.bak` → v1 なので、`.bak` が在る間は、本体が見えなくても古い版 1 を読まない。
  // そのため、版 1 の 3 つ（と `.tmp`）が無いと確かめられるまで `.bak` に触れない
  return (await removeAndConfirm(io, [layout.v2.tmp, layout.v1.tmp, layout.v1.bak, layout.v1.main])) ?? (await removeAndConfirm(io, [layout.v2.bak])) ?? { status: 'clean' };
}

/** 全部の削除を試してから、無い事を確かめる。全部無ければ null */
async function removeAndConfirm(io: ProPlusIoPort, paths: readonly string[]): Promise<ProPlusPurgeCleanupResult | null> {
  let failure: unknown;
  for (const p of paths) {
    try {
      await io.remove(p);
    } catch (e) {
      failure = e;
    }
  }
  try {
    for (const p of paths) if (await io.exists(p)) return { status: 'copies_left', error: failure };
  } catch (error) {
    return { status: 'copies_left', error };
  }
  return null;
}

/**
 * `getInfoAsync().modificationTime`（エポックからの**秒**）→ ミリ秒。0 以下・数でない・有限でない時は null（更新日時が「分からない」＝掃除の対象にしない：S-6）。
 * `proplus-storage.ts`（iOS の実体）が使う
 */
export function modificationTimeToMs(seconds: unknown): number | null {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}
