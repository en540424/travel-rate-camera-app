/**
 * Pro+ のデータ（版 2）の保存の実体（Web）：localStorage の `travelrate:proplus_v2`（＋`.tmp`・`.bak`）。設計書 §5-3・§7-2。
 * 手順（読み込みの順・保存の3段・PX-06）は iOS と同じ `proplus-storage-core.ts`。**読めない・壊れた・新しい版の値は `blocked`**（空で上書きしない）。
 *
 * - Web には版 1 が無い（今までは Web で Pro+ を保存できなかった）ので、版 1 のキーは置くだけで、読んでも常に「無い」
 * - ファイルの添付は Web では使わない（`url` の添付だけ）。`attachmentsEnabled: false`
 * - localStorage が使えない・読めない・容量が足りない時は、入出力が投げる：読み込みは `blocked: read_error`（`empty` にしない）、保存は失敗として扱う
 * - kv（`proplus_delete_pending_v1` など）は `travelrate:` を前に付けた localStorage
 */
import type { ProPlusIoPort, ProPlusKvPort, ProPlusLayout, ProPlusPlatform } from './proplus-storage-core';

const PREFIX = 'travelrate:';

function ls(): Storage {
  // `localStorage` の参照そのものが投げる環境（プライベートモードなど）では、ここで投げて読み込みを `blocked: read_error` にする
  const s = globalThis.localStorage;
  if (!s) throw new Error('localStorage unavailable');
  return s;
}

const io: ProPlusIoPort = {
  async exists(path) {
    return ls().getItem(path) !== null;
  },
  async readText(path) {
    const v = ls().getItem(path);
    if (v === null) throw new Error('missing');
    return v;
  },
  async writeText(path, text) {
    ls().setItem(path, text);
  },
  async move(from, to) {
    const v = ls().getItem(from);
    if (v === null) throw new Error('missing');
    ls().setItem(to, v); // 先に移動先へ書く：途中で落ちても、両方に残る（どちらも読める）
    ls().removeItem(from);
  },
  async copy(from, to) {
    const v = ls().getItem(from);
    if (v === null) throw new Error('missing');
    ls().setItem(to, v);
  },
  async remove(path) {
    ls().removeItem(path);
  },
  async makeDir() {
    // フォルダは無い
  },
  async listDir() {
    return [];
  },
  async stat(path) {
    const v = ls().getItem(path);
    return v === null ? null : { isDirectory: false, size: v.length, modifiedAtMs: null };
  },
};

const kv: ProPlusKvPort = {
  async get(key) {
    return ls().getItem(`${PREFIX}${key}`);
  },
  async set(key, value) {
    ls().setItem(`${PREFIX}${key}`, value);
  },
  async remove(key) {
    ls().removeItem(`${PREFIX}${key}`);
  },
};

const layout: ProPlusLayout = {
  dir: '',
  attachmentsDir: '',
  v1: { main: `${PREFIX}proplus_v1`, tmp: `${PREFIX}proplus_v1.tmp`, bak: `${PREFIX}proplus_v1.bak` },
  v2: { main: `${PREFIX}proplus_v2`, tmp: `${PREFIX}proplus_v2.tmp`, bak: `${PREFIX}proplus_v2.bak` },
};

export const proPlusPlatform = { io, kv, layout, attachmentsEnabled: false } satisfies ProPlusPlatform;
