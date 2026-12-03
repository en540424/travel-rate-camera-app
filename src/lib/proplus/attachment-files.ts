/**
 * Pro+ の添付のファイルの操作（`documentDirectory/proplus/attachments/` の下）。設計書 §5-3（添付の追加・削除・掃除）・INV-17・「W-13 が守ること」。
 *
 * 入出力は `ProPlusIoPort`（`proplus-storage-core.ts`）を受け取る純粋な手順で、`expo-*` を import しない（偽の層で `node --test` で確かめる）。
 * **画像を選ぶ画面・添付の画面は後の単位（W-17）**。ここはファイルを置く・消す・一覧する関数と、消してよいパスの検査まで。
 *
 * ■ 守ること
 * - 絶対パスは `resolveAttachmentAbsPath` だけが作る：`isValidAttachmentRelPath`（`attachments/<名前>` の1段）を通り、**`..`・`.`・`//` を畳んだ結果が
 *   `<layout.attachmentsDir><名前>` の直下の1つのファイル**である時だけ。外れたら null（消さない・置かない）
 * - 消すのは `removeAttachmentFile` だけ（フォルダごとの削除は PX-06 の手順 4 だけ）。ファイルの削除に失敗しても投げない（次の掃除で消える）
 * - 置く時は `<名前>.part` へ写してから本体の名前へ移す（途中のファイルは掃除が24時間後に消す）
 * - 一覧は `attachments/` の直下のファイルだけ（`proplus-v2.json`・`.tmp`・`.bak`・v1 の控えは入らない）
 * - 更新日時は**ミリ秒**で渡す（`getInfoAsync().modificationTime` は秒なので、実体の層が1000倍する）
 */
import { ATTACHMENT_DIR, isValidAttachmentRelPath } from './proplus-v2-core';
import type { ProPlusIoPort, ProPlusLayout } from './proplus-storage-core';

/** URI・パスを畳む（`.`・`..`・連続する `/`）。`\`・`%`・制御文字を含む・`..` で根より上へ出る時は null */
export function normalizeUriPath(uri: string): string | null {
  if (typeof uri !== 'string' || uri === '') return null;
  if (/[\\%\u0000-\u001f]/.test(uri)) return null;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)?(.*)$/.exec(uri);
  if (!m) return null;
  const scheme = m[1] ?? '';
  const rest = m[2];
  const absolute = rest.startsWith('/');
  const out: string[] = [];
  for (const seg of rest.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length === 0) return null;
      out.pop();
      continue;
    }
    out.push(seg);
  }
  const body = out.join('/');
  return `${scheme}${absolute ? '/' : ''}${body}${uri.endsWith('/') && body !== '' ? '/' : ''}`;
}

/** `layout.attachmentsDir` が `.../proplus/attachments/` か（添付の操作をしてよい環境か。Web は空文字で false） */
export function attachmentsAvailable(layout: ProPlusLayout): boolean {
  const base = layout.attachmentsDir === '' ? null : normalizeUriPath(layout.attachmentsDir);
  return base !== null && base.endsWith('/proplus/attachments/');
}

/**
 * 添付の相対パス（`attachments/<名前>`）→ 絶対パス。外れる時は null。**組み立てた絶対パスを畳み直して**、`proplus/attachments/` の直下の
 * 1つのファイルに収まるかを確かめる（`isValidAttachmentRelPath` を通っても、基準のフォルダが別の場所を指していれば null）
 */
export function resolveAttachmentAbsPath(layout: ProPlusLayout, relPath: unknown): string | null {
  if (!attachmentsAvailable(layout) || !isValidAttachmentRelPath(relPath)) return null;
  const base = normalizeUriPath(layout.attachmentsDir) as string;
  const abs = `${layout.attachmentsDir}${relPath.slice(ATTACHMENT_DIR.length)}`;
  const norm = normalizeUriPath(abs);
  if (norm === null || !norm.startsWith(base)) return null;
  const name = norm.slice(base.length);
  if (name === '' || name.includes('/') || name === '.' || name === '..') return null;
  return abs;
}

/** 添付のファイルを置く：`<名前>.part` へ写す → 本体の名前へ移す。置いたファイルの大きさ（バイト）を返す。失敗したら `.part` を消して投げる */
export async function placeAttachmentFile(
  io: ProPlusIoPort, layout: ProPlusLayout, sourceUri: string, relPath: string,
): Promise<{ byteSize: number }> {
  const abs = resolveAttachmentAbsPath(layout, relPath);
  const part = resolveAttachmentAbsPath(layout, `${relPath}.part`);
  if (abs === null || part === null) throw new Error('attachment path rejected');
  await io.makeDir(layout.attachmentsDir);
  if (await io.exists(abs)) throw new Error('attachment file already exists');
  let byteSize: number;
  try {
    await io.copy(sourceUri, part);
    const st = await io.stat(part);
    byteSize = st && typeof st.size === 'number' ? st.size : NaN;
    if (!Number.isInteger(byteSize) || byteSize <= 0) throw new Error('attachment file empty or unreadable');
  } catch (e) {
    await removeQuietly(io, part);
    throw e;
  }
  try {
    await io.move(part, abs);
  } catch (e) {
    // 移動が「成功したのに例外」のことがある：本体の名前のファイルが同じ大きさであれば成功として続ける（S-9）。確かめられなければ失敗
    if (!(await placedFileMatches(io, abs, byteSize))) {
      await removeQuietly(io, part);
      throw e;
    }
    await removeQuietly(io, part); // 残っていれば消す（無ければ何もしない）
  }
  return { byteSize };
}

async function removeQuietly(io: ProPlusIoPort, path: string): Promise<void> {
  try {
    await io.remove(path);
  } catch {
    // 何もしない（掃除が24時間後に消す）
  }
}

/** 本体の名前のファイルがあり、写した時の大きさと同じか（確かめられなければ false） */
async function placedFileMatches(io: ProPlusIoPort, abs: string, byteSize: number): Promise<boolean> {
  try {
    const st = await io.stat(abs);
    return st !== null && !st.isDirectory && st.size === byteSize;
  } catch {
    return false;
  }
}

/**
 * 添付のファイル1つを消す。**消す直前に、絶対パスにした結果が `proplus/attachments/` の下の1つのファイルかを確かめる**（外のパスは消さない）。
 * 消した（または既に無い）時は `removed`、パスが外れる時は `rejected`（何も消さない）、削除に失敗した時は `failed`（投げない：次の掃除で消える）
 */
export async function removeAttachmentFile(io: ProPlusIoPort, layout: ProPlusLayout, relPath: unknown): Promise<'removed' | 'rejected' | 'failed'> {
  const abs = resolveAttachmentAbsPath(layout, relPath);
  if (abs === null) return 'rejected';
  try {
    await io.remove(abs);
    return 'removed';
  } catch {
    return 'failed';
  }
}

/** 掃除に渡すファイルの一覧：`attachments/` の直下のファイルだけ（フォルダ・読めないものは入れない）。更新日時はミリ秒（読めなければ null） */
export async function listAttachmentFiles(io: ProPlusIoPort, layout: ProPlusLayout): Promise<{ relPath: string; modifiedAtMs: number | null }[]> {
  if (!attachmentsAvailable(layout)) return [];
  const names = await io.listDir(layout.attachmentsDir);
  const out: { relPath: string; modifiedAtMs: number | null }[] = [];
  for (const name of names) {
    const relPath = `${ATTACHMENT_DIR}${name}`;
    const abs = resolveAttachmentAbsPath(layout, relPath);
    if (abs === null) continue;
    const st = await io.stat(abs);
    if (!st || st.isDirectory) continue;
    out.push({ relPath, modifiedAtMs: typeof st.modifiedAtMs === 'number' && Number.isFinite(st.modifiedAtMs) ? st.modifiedAtMs : null });
  }
  return out;
}
