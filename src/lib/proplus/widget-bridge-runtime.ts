/**
 * ウィジェット・Watch との橋渡しの本体（JS の側。単位 W-19・AW-04）。pp12-16 §3-4・§3-5・§3-7・world-data §5-3 の手順 6・§5-5・INV-19・INV-23。
 * 中身の形は `apple-projection-core.ts`、操作の反映は engine の `drainWatchOps`。ここは共有の場所のファイルと native の口だけを扱う。
 * **`widget-bridge.ts` が、iOS で部品が在ると分かった後にだけ読み込む**（ほかの環境の起動では、このファイルも `expo-file-system` も読まない）。ほかから値を import しない
 *
 * ■ 守ること
 * - 射影は `.tmp` に書いてから置き換える。iOS の置き換えは「消してから移す」なので、途中で落ちると本体が無くなり得る（壊れた本体は残らない）。次の契機で書き直す
 * - locked の本体を書けない時は、古い本体を消して読み直しを頼む（題名を残さない側）
 * - 中身が同じなら書かない。比べる相手はディスクの本体（Watch は、この起動で届けられた物）
 * - 中身の組み立てから書き込みまでは同期（await を挟まない＝削除の口と混ざらない）
 * - 削除の口は、この橋の列を待たない（列は engine の列を待つ事があり、互いに待ち合う）
 * - 題名・メモ・操作の中身はログに出さない
 */
import { Directory, File, Paths } from 'expo-file-system';

import { APPLE_COMPANION, APPLE_COMPANION_NATIVE } from '@/config/apple-companion';
import { PACKING_CATEGORIES } from '@/config/proplus-limits';
import { getAppLanguage, getT, type MessageKey } from '@/i18n';

import { buildAppleLabels } from './apple-labels-core';
import {
  buildAppleWidgetSnapshot, buildWatchContext, type AppleProjectionInput, type AppleProjectionTrip, type ProjectionVariant,
} from './apple-projection-core';
import { findAppGroup } from './apple-shared-location';
import { formatDayLabel } from './schedule-nav-core';
import { formatEventTime } from './trip-events-core';
import type { ProPlusAccess } from './proplus-access-core';
import { PROPLUS_KV_KEYS, type ProPlusKvPort } from './proplus-storage-core';
import { hasAnyProPlusData } from './proplus-store-core';
import { EMPTY_PROPLUS_STATE_V2, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';
import type { WatchOp, WatchOpAck } from './proplus-watch-ops-core';

/** native の口（pp12-16 §3-8 の型のうち、使う物） */
export type AppleCompanionNative = {
  reloadWidgets?: (kinds?: string[]) => void;
  updateWatchContext?: (json: string) => Promise<string>;
  addListener?: (event: string, cb: () => void) => { remove(): void };
};

/** 書く時点の材料。`trip`・`tz`・`endedTripIds` は中身を書く時だけ使う */
export type CompanionFacts = {
  access: ProPlusAccess;
  /** 削除の途中・保存の結果が分からない間は、呼び手が `blocked` にして渡す */
  loadStatus: ProPlusLoadStatus;
  state: ProPlusStateV2;
  trip: AppleProjectionTrip | null;
  tz: string | null;
  endedTripIds: ReadonlySet<number>;
  entitlementExpiresAt: string | null;
};

export type CompanionDrainDeps = {
  kv: ProPlusKvPort;
  /** 今、取り込んでよいか（`canDrainWatchOps`）。偽の間はファイルを読まない・消さない */
  canDrain: () => boolean;
  drain: (ops: readonly WatchOp[]) => Promise<{ drained: false } | { drained: true; results: WatchOpAck[] }>;
};

export type AppleCompanion = NonNullable<ReturnType<typeof createCompanion>>;

/** 削除の手順（状態が空・旅行が無い）で使う、終了した旅行の集合（H-X25） */
const NO_ENDED_TRIPS: ReadonlySet<number> = new Set<number>();

/** 共有の場所（App Group）が在れば橋を作る。無ければ null */
export function createAppleCompanion(native: AppleCompanionNative): AppleCompanion | null {
  const group = findAppGroup(Paths.appleSharedContainers);
  return group ? createCompanion(native, group.root, group.variant) : null;
}

// ─── 同じ中身かの比較 ────────────────────────────────────────────────────────────────

type Envelope = { generatedAt?: unknown; validUntil?: unknown; timelineHints?: unknown };

/**
 * 比べる形。`generatedAt` は除く。`validUntil` が「作った時刻 + 日数」で決まった時は、値の代わりに**作った日**（端末の日付）で比べる
 * （そのまま比べると毎回違い、除くと毎日開いていても期限が延びない）。権利の期限で決まった時は値のまま比べる
 */
function comparable(s: Envelope): string {
  const { generatedAt, validUntil, timelineHints, ...rest } = s;
  const made = Date.parse(String(generatedAt));
  const capped = Date.parse(String(validUntil)) - made === APPLE_COMPANION.projectionMaxAgeDays * 86_400_000;
  const until = capped ? `made ${new Date(made).toDateString()}` : validUntil;
  const hints = Array.isArray(timelineHints) ? timelineHints.map((h) => (h === validUntil ? until : h)) : null;
  return JSON.stringify([rest, until, hints]);
}

function unchanged(prev: Envelope | null, json: string): boolean {
  return prev !== null && comparable(prev) === comparable(JSON.parse(json) as Envelope);
}

function presentation() {
  const t = getT();
  return {
    lang: getAppLanguage(),
    labels: buildAppleLabels((key, params) => t(key as MessageKey, params)),
    formatEventTime: (e: Parameters<typeof formatEventTime>[0]) => formatEventTime(e, t),
    categoryLabel: (key: string) => ((PACKING_CATEGORIES as readonly string[]).includes(key) ? t(`proplus.lists.category.${key}` as MessageKey) : key),
    formatDayLabel: (date: string) => formatDayLabel(date, t),
  };
}

/** `.tmp` に書いてから置き換える。`File` は移動で場所が書き換わるので、毎回作り直す */
function replaceFile(root: Directory, name: string, text: string): void {
  const tmp = new File(root, `${name}.tmp`);
  if (tmp.exists) tmp.delete();
  tmp.write(text);
  tmp.moveSync(new File(root, name), { overwrite: true });
}

function removeFile(file: File): void {
  if (file.exists) file.delete();
}

function readJson(file: File): unknown {
  try {
    return file.exists ? JSON.parse(file.textSync()) : null;
  } catch {
    return null;
  }
}

/** kv `proplus_watch_ops_v1`：`[{ opId, result }]`（古い順）。読めない形は空。kv の読み取りの例外は投げる */
async function readOpsLog(kv: ProPlusKvPort): Promise<WatchOpAck[]> {
  const raw = await kv.get(PROPLUS_KV_KEYS.watchOps);
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((a): a is WatchOpAck => typeof a?.opId === 'string' && typeof a?.result === 'string') : [];
  } catch {
    return [];
  }
}

/** `ops/` の1ファイル。操作の形でなければ null（反映せず、消さずに残す） */
function parseOp(file: File): WatchOp | null {
  const v = readJson(file) as Partial<Record<keyof WatchOp, unknown>> | null;
  const fields = ['opId', 'kind', 'targetId', 'at', 'deviceId'] as const;
  if (!v || fields.some((k) => typeof v[k] !== 'string') || v.opId === '') return null;
  return { opId: v.opId, kind: v.kind, targetId: v.targetId, at: v.at, deviceId: v.deviceId } as WatchOp;
}

function createCompanion(native: AppleCompanionNative, root: Directory, variant: ProjectionVariant) {
  /** この起動で Watch へ渡した context（`sent` でなければ忘れて、次の契機でまた送る） */
  let lastWatch: Envelope | null = null;
  /** 削除の口が呼ばれた時の古いデータ。store が空になるまで、これを中身として書き戻さない */
  let purged: ProPlusStateV2 | null = null;
  let clearedAccess: ProPlusAccess = 'hidden';
  let publishing: Promise<unknown> = Promise.resolve();
  let draining: Promise<unknown> = Promise.resolve();
  /** 操作を取り込んで `ops/` を消した後、ウィジェットの読み直しをまだ頼んでいない（射影が同じでも頼む：拡張は `ops/` を重ねて表示している） */
  let reloadOwed = false;
  /** 反映は済んだが、控え（kv）へ書けていない結果。書けるまで操作のファイルは消さない */
  const unsaved = new Map<string, WatchOpAck>();
  const knownOps = async (kv: ProPlusKvPort): Promise<WatchOpAck[]> => [...(await readOpsLog(kv)).filter((a) => !unsaved.has(a.opId)), ...unsaved.values()];

  const input = (f: CompanionFacts): AppleProjectionInput => ({
    state: f.state, access: f.access, loadStatus: f.loadStatus, now: new Date(), trip: f.trip, tz: f.tz,
    endedTripIds: f.endedTripIds, entitlementExpiresAt: f.entitlementExpiresAt, variant, ...presentation(),
  });
  const emptyFacts = (access: ProPlusAccess): CompanionFacts => ({
    access, loadStatus: { status: 'empty' }, state: EMPTY_PROPLUS_STATE_V2, trip: null, tz: null, endedTripIds: NO_ENDED_TRIPS, entitlementExpiresAt: null,
  });

  function reload(prev: { lang?: unknown; access?: unknown } | null, next: { lang: unknown; access: unknown }): void {
    try {
      const all = prev === null || prev.lang !== next.lang || prev.access !== next.access;
      native.reloadWidgets?.(all ? undefined : [...APPLE_COMPANION_NATIVE.contentWidgetKinds]);
    } catch {
      // 読み直しを頼めなくても、ファイルは書けている
    }
  }

  /** `deleting`：削除の口から（本体は消した後）。書けない時も読み直しを頼む */
  function writeWidget(f: CompanionFacts, deleting = false): void {
    const r = buildAppleWidgetSnapshot(input(f));
    if (!r.write) return; // 前の射影を残す（INV-23）
    const prev = readJson(new File(root, APPLE_COMPANION_NATIVE.widgetFile)) as (Envelope & { lang?: unknown; access?: unknown }) | null;
    const json = JSON.stringify(r.snapshot);
    if (unchanged(prev, json)) {
      // 前の回が置き換えの前に落ちていれば、`.tmp` に題名が残り得る
      if (r.snapshot.locked) removeFile(new File(root, `${APPLE_COMPANION_NATIVE.widgetFile}.tmp`));
      if (reloadOwed) {
        reloadOwed = false;
        reload(prev, r.snapshot);
      }
      return;
    }
    try {
      replaceFile(root, APPLE_COMPANION_NATIVE.widgetFile, json);
    } catch (e) {
      // locked を書けない時は、題名の残る古い本体を消す。消せなければ、次の契機でまた比べて書く所からやり直す
      if (r.snapshot.locked || deleting) {
        removeFile(new File(root, APPLE_COMPANION_NATIVE.widgetFile));
        reload(prev, r.snapshot);
      }
      throw e;
    }
    reloadOwed = false;
    reload(prev, r.snapshot);
  }

  /** 送り始めたら `sent` の扱いにし、届かなかった時だけ忘れる（返事を待って列を止めない） */
  function sendWatch(f: CompanionFacts, ack: WatchOpAck[]): void {
    const r = buildWatchContext({ ...input(f), ack });
    if (!r.write || !native.updateWatchContext) return;
    const json = JSON.stringify(r.snapshot);
    if (unchanged(lastWatch, json)) return;
    const sent = JSON.parse(json) as Envelope;
    const forget = () => {
      if (lastWatch === sent) lastWatch = null;
    };
    lastWatch = sent;
    new Promise<string>((resolve) => resolve(native.updateWatchContext!(json))).then((status) => {
      if (status !== 'sent') forget();
    }, forget);
  }

  /** 上限の時間まで待つ。投げない（engine の上限 10 秒より短くする） */
  async function sendWithin(json: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        new Promise((resolve) => resolve(native.updateWatchContext?.(json))),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, APPLE_COMPANION_NATIVE.watchSendTimeoutMs);
        }),
      ]);
    } catch {
      // 次の契機で送り直す
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** 射影を作り直して書く・送る。`facts` は呼ぶ時点の材料（分からない時は null＝何もしない）。投げない */
    publish(kv: ProPlusKvPort, facts: () => Promise<CompanionFacts | null>): Promise<void> {
      const job = publishing.then(async () => {
        // 控えが読めなくても、書けていない結果は返す
        const ack = await knownOps(kv).catch(() => [...unsaved.values()]);
        const f = await facts();
        if (!f) return;
        if (purged && f.access === 'full' && f.state === purged && hasAnyProPlusData(f.state)) return;
        purged = null;
        // 片方の失敗で、もう片方を止めない
        for (const step of [() => writeWidget(f), () => sendWatch(f, ack)]) {
          try {
            step();
          } catch {
            // 次の契機で作り直す
          }
        }
      }).catch(() => undefined);
      publishing = job;
      return job;
    },

    /** `ops/` の操作を反映する。反映して保存できた後でだけファイルを消す。何か取り込んだら true。投げない */
    drainOps(deps: CompanionDrainDeps): Promise<boolean> {
      const job = draining.then(async () => {
        if (!deps.canDrain()) return false;
        const dir = new Directory(root, APPLE_COMPANION_NATIVE.opsDir);
        if (!dir.exists) return false;
        const found: { file: File; op: WatchOp }[] = [];
        for (const file of dir.list()) {
          if (!(file instanceof File) || !file.name.endsWith('.json')) continue;
          const op = parseOp(file);
          if (op) found.push({ file, op });
        }
        if (found.length === 0) return false;
        const log = new Map((await knownOps(deps.kv)).map((a) => [a.opId, a]));
        const fresh = new Map<string, WatchOp>();
        // 書けていない結果は忘れない（忘れると、残したファイルが2回反映される）。覚える上限に届く分の新しい操作は受け取らず、ファイルを残す
        const room = APPLE_COMPANION_NATIVE.watchOpsLogMax - unsaved.size;
        const deferred = new Set<string>();
        for (const { op } of found) {
          if (log.has(op.opId)) continue;
          if (fresh.has(op.opId) || fresh.size < room) fresh.set(op.opId, op);
          else deferred.add(op.opId);
        }
        const res = fresh.size > 0 ? await deps.drain([...fresh.values()]) : { drained: true as const, results: [] };
        if (!res.drained) return false;
        // 今回届いた物（反映済みの再送を含む）を末尾へ：`ack` は末尾から入る
        for (const { op } of found) {
          const before = log.get(op.opId);
          if (before) {
            log.delete(op.opId);
            log.set(op.opId, before);
          }
        }
        for (const a of res.results) log.set(a.opId, a);
        try {
          await deps.kv.set(PROPLUS_KV_KEYS.watchOps, JSON.stringify([...log.values()].slice(-APPLE_COMPANION_NATIVE.watchOpsLogMax)));
          unsaved.clear();
        } catch {
          // 控えを書けない間はファイルを消さず、結果を覚えておく（同じ `opId` は反映せず結果だけ返す）。
          // 残る動き：書ける前にアプリが終わると、次の起動でもう1回反映の口へ渡る。Watch の時計が進んでいると、その間の iPhone の変更を戻し得る
          for (const a of res.results) unsaved.set(a.opId, a);
          return true;
        }
        for (const { file, op } of found) {
          if (deferred.has(op.opId)) continue;
          reloadOwed = true; // 読み直しは、次の書き直し（`publish`）で頼む。ここで頼むと古い射影を読む
          try {
            removeFile(file);
          } catch {
            // 残ったファイルは、次の回に控えで分かる
          }
        }
        return true;
      }).catch(() => false);
      draining = job;
      return job;
    },

    addOpsListener(cb: () => void): () => void {
      try {
        // 開発の Build でだけ気付けるようにする（中身は出さない）
        if (!native.addListener && typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[companion] native module has no addListener');
        const sub = native.addListener?.(APPLE_COMPANION_NATIVE.opsEvent, cb);
        return () => sub?.remove();
      } catch {
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[companion] addListener failed');
        return () => undefined;
      }
    },

    /**
     * PX-06・PX-08 の手順 6：射影を消して、空の状態の射影を書く（残った `.tmp` は書く時に消える）。`access` は削除の手順が決めた値。`before` は削除の時点の store のデータ。
     * ファイルの失敗は投げる（印が残り、続きが流れる）
     */
    async replaceProjection(access: ProPlusAccess, before: ProPlusStateV2): Promise<void> {
      purged = before;
      clearedAccess = access;
      removeFile(new File(root, APPLE_COMPANION_NATIVE.widgetFile));
      writeWidget(emptyFacts(access), true);
    },

    /**
     * PX-06・PX-08 の手順 6：`ops/` の中を消し、Watch へ中身の無い context を送る。失敗にするのはファイルを消せない時だけ。
     * Watch への送りは、失敗しても返らなくても削除を止めない（`lastWatch` が null なので次の契機で送り直す）
     */
    async clearWatchData(): Promise<void> {
      const dir = new Directory(root, APPLE_COMPANION_NATIVE.opsDir);
      if (dir.exists) for (const file of dir.list()) file.delete();
      unsaved.clear();
      lastWatch = null;
      const r = buildWatchContext({ ...input(emptyFacts(clearedAccess)), ack: [] });
      if (r.write) await sendWithin(JSON.stringify(r.snapshot));
    },
  };
}
