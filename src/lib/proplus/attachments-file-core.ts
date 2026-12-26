/**
 * PP-07：添付の「PDF・ファイル」の判断（純粋関数。`expo-*` を import しない。入出力は `DocumentPort` で受ける）。
 *
 * ■ 種類は**中身の頭**で決める（申告の MIME・拡張子より実際）。先頭の 5 バイトが `%PDF-` なら `pdf`、ほかは全部 `file`。
 *   先頭の 1024 バイトまで探さない：途中に `%PDF-` の文字がある別の形式（HTML など）を PDF と呼ばないため（ISO 32000 の見出しは 0 バイト目）。
 *   頭が読めない時は `file` にせず断る。`file` の中身はアプリの中で描かない（描くのは種類が画像の添付だけ）。
 * ■ 部品が `cache` に作る写しは、ここの `createCopyKeeper` だけが消す。消してよいのは `<cacheDirectory>DocumentPicker/` の直下の 1 つだけ
 *   （`documentCopyPath`。人の元のファイルは、どの道でも消さない）。
 * ■ 大きさ：部品の申告が上限を超える・写しの実際の大きさが上限を超える物は選んだ時に断る。保存する前後の判定は engine（`addAttachmentFile`）が行う。
 * 題名・URI・中身をログへ出さない。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { MessageKey } from '@/i18n';

import { attachmentIssueMessage, checkAttachmentDraft, type ImageAddResult, type Translate } from './attachments-screen-core';
import type { AddAttachmentRequest, AttachmentResult } from './proplus-engine-core';
import type { AttachmentOwner } from './proplus-v2-core';
import { trimmed } from './proplus-v2-core';

/** 部品が `cache` の下に作るフォルダー（iOS・Android とも同じ名前） */
export const DOCUMENT_COPY_DIR = 'DocumentPicker/';

/** `%PDF-`（5 バイト）の base64 */
export const PDF_HEAD_BASE64 = 'JVBERi0=';
export const PDF_HEAD_LENGTH = 5;

export type PickedDocumentAsset = { uri?: unknown; name?: unknown; size?: unknown; mimeType?: unknown };
export type PickDocumentResult = { canceled?: unknown; assets?: readonly PickedDocumentAsset[] | null };

export type DocumentPort = {
  /** 1 つだけ選ぶ（`cache` へ写す） */
  pick(): Promise<PickDocumentResult>;
  /** 無ければ null */
  stat(uri: string): Promise<{ isDirectory: boolean; size: number | null } | null>;
  /** 先頭の `PDF_HEAD_LENGTH` バイトの base64 */
  readHeadBase64(uri: string): Promise<string>;
  /** 無ければ何もしない */
  remove(uri: string): Promise<void>;
  /** フォルダーの中の名前。フォルダーが無ければ空 */
  list(dir: string): Promise<string[]>;
  cacheDirectory: string | null;
};

/** 部品が作った写し（`<cacheDirectory>DocumentPicker/<1 つの名前>`）ならその URI、それ以外は null（消さない） */
export function documentCopyPath(cacheDirectory: unknown, uri: unknown): string | null {
  if (typeof cacheDirectory !== 'string' || !cacheDirectory.startsWith('file:///') || !cacheDirectory.endsWith('/')) return null;
  const base = `${cacheDirectory}${DOCUMENT_COPY_DIR}`;
  if (typeof uri !== 'string' || !uri.startsWith(base)) return null;
  const name = uri.slice(base.length);
  // 名前は 1 段だけ。`%2F`（区切り）と `.`・`..`（`%2E` で書いた物を含む）は通さない
  if (name === '' || /[/\\]|%2f|%5c|%00/i.test(name)) return null;
  const dots = name.replace(/%2e/gi, '.');
  return dots === '.' || dots === '..' ? null : uri;
}

export type CopyKeeper = {
  /** 画面が持っている写し（掃かない） */
  hold(uri: string): void;
  /** 要らなくなった写しを消す。追加で使っている間なら、使い終わってから消す */
  release(uri: string): Promise<void>;
  /** 追加の間、写しを消させない */
  use<T>(uri: string, job: () => Promise<T>): Promise<T>;
  /** 持っている物の無い写しを消す（途中で失敗した選択・アプリが落ちた後の残り） */
  sweep(): Promise<void>;
};

export function createCopyKeeper(port: Pick<DocumentPort, 'remove' | 'list' | 'cacheDirectory'>): CopyKeeper {
  const held = new Set<string>();
  const using = new Map<string, number>();
  const pending = new Set<string>();

  async function discard(uri: string): Promise<void> {
    held.delete(uri);
    pending.delete(uri);
    const path = documentCopyPath(port.cacheDirectory, uri);
    if (path === null) return;
    try {
      await port.remove(path);
    } catch {
      // 次の選択の前の掃除で消える（OS が `cache` を片付ける事もある）
    }
  }

  return {
    hold(uri) {
      held.add(uri);
    },
    async release(uri) {
      if (using.has(uri)) {
        pending.add(uri);
        return;
      }
      await discard(uri);
    },
    async use(uri, job) {
      held.add(uri);
      using.set(uri, (using.get(uri) ?? 0) + 1);
      try {
        return await job();
      } finally {
        const rest = (using.get(uri) as number) - 1;
        if (rest > 0) using.set(uri, rest);
        else {
          using.delete(uri);
          if (pending.has(uri)) await discard(uri);
        }
      }
    },
    async sweep() {
      const cache = port.cacheDirectory;
      if (typeof cache !== 'string') return;
      let names: string[];
      try {
        names = await port.list(`${cache}${DOCUMENT_COPY_DIR}`);
      } catch {
        return;
      }
      // 一覧の名前は素の文字。持っている URI は % で書かれていることがあるので、戻して比べる
      const keep = new Set([...held].map((u) => decodeName(u.slice(u.lastIndexOf('/') + 1))));
      for (const name of names) {
        if (keep.has(name)) continue;
        const path = documentCopyPath(cache, `${cache}${DOCUMENT_COPY_DIR}${encodeURIComponent(name)}`);
        if (path === null) continue;
        try {
          await port.remove(path);
        } catch {
          // 次の掃除で消える
        }
      }
    },
  };
}

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

// 題名に入れない字：制御文字と、文字の向きを変える制御文字（拡張子を偽って見せられるため）。幅の無い結合の字（絵文字）は残す
const TITLE_STRIP = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/g;

/** 元のファイル名から題名の初めの値を作る（拡張子は残す。長い時は拡張子を残して切る。空なら `fallback`） */
export function documentTitle(name: unknown, fallback: string): string {
  const clean = typeof name === 'string' ? trimmed(name.normalize('NFC').replace(TITLE_STRIP, '')) : '';
  if (clean === '') return fallback;
  const chars = Array.from(clean);
  const max = PROPLUS_LIMITS.attachmentTitleMax;
  if (chars.length <= max) return clean;
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(clean)?.[0] ?? '';
  return trimmed(`${chars.slice(0, max - ext.length).join('')}${ext}`);
}

/** 中身の頭と名前・申告から、種類・拡張子・MIME を決める */
export function documentKind(headBase64: string, name: unknown, mimeType: unknown): { kind: 'pdf' | 'file'; ext: string; mime: string | null } {
  if (headBase64.replace(/\s/g, '') === PDF_HEAD_BASE64) return { kind: 'pdf', ext: 'pdf', mime: 'application/pdf' };
  const n = typeof name === 'string' ? name : '';
  const dot = n.lastIndexOf('.');
  const declared = typeof mimeType === 'string' && mimeType !== '' ? mimeType.toLowerCase() : null;
  return { kind: 'file', ext: dot >= 0 ? n.slice(dot + 1) : '', mime: declared === 'application/pdf' ? null : declared };
}

export type PickedDocument = {
  uri: string;
  /** 題名の初めの値 */
  title: string;
  kind: 'pdf' | 'file';
  ext: string;
  mime: string | null;
  /** 写しの実際の大きさ */
  byteSize: number;
};

export type FilePickOutcome =
  | { kind: 'canceled' }
  | { kind: 'rejected'; message: string }
  | { kind: 'picked'; file: PickedDocument };

/**
 * 選ぶ → 確かめる。断る時は写しを消してから返す。通った写しは `keeper` が持つ（呼ぶ側が `release` するまで）。
 * 選ぶ前と失敗した後に、持ち主の無い写しを掃く
 */
export async function runFilePick(port: DocumentPort, keeper: CopyKeeper, t: Translate): Promise<FilePickOutcome> {
  await keeper.sweep();
  let picked: PickDocumentResult;
  try {
    picked = await port.pick();
  } catch {
    await keeper.sweep();
    return { kind: 'rejected', message: t('proplus.attachments.error.filePickFailed') };
  }
  if (picked.canceled === true) return { kind: 'canceled' };
  const assets = Array.isArray(picked.assets) ? picked.assets : [];
  // 1 つだけ選ぶ指定。それより多く返っても使わずに消す
  for (const extra of assets.slice(1)) if (typeof extra?.uri === 'string') await keeper.release(extra.uri);
  const asset = assets[0];
  if (!asset || typeof asset.uri !== 'string' || asset.uri === '') {
    await keeper.sweep();
    return { kind: 'rejected', message: t('proplus.attachments.error.filePickFailed') };
  }
  const uri = asset.uri;
  const reject = async (message: string): Promise<FilePickOutcome> => {
    await keeper.release(uri);
    return { kind: 'rejected', message };
  };
  const tooLarge = () => reject(attachmentIssueMessage({ code: 'attachment.fileTooLarge', params: { maxBytes: PROPLUS_LIMITS.fileMaxBytes } }, t));
  if (typeof asset.size === 'number' && asset.size > PROPLUS_LIMITS.fileMaxBytes) return tooLarge();
  let head: string;
  let byteSize: number;
  try {
    const st = await port.stat(uri);
    if (st === null) return reject(t('proplus.attachments.error.fileUnreadable'));
    // iOS の書類には、実体がフォルダーの形がある。写すと掃除の一覧に入らないので受けない
    if (st.isDirectory) return reject(t('proplus.attachments.error.fileFolder'));
    if (st.size === 0) return reject(t('proplus.attachments.error.fileEmpty'));
    if (typeof st.size !== 'number') return reject(t('proplus.attachments.error.fileUnreadable'));
    if (st.size > PROPLUS_LIMITS.fileMaxBytes) return tooLarge();
    byteSize = st.size;
    head = await port.readHeadBase64(uri);
  } catch {
    return reject(t('proplus.attachments.error.fileUnreadable'));
  }
  keeper.hold(uri);
  const title = documentTitle(asset.name, t('proplus.attachments.kind.file'));
  return { kind: 'picked', file: { uri, title, byteSize, ...documentKind(head, asset.name, asset.mimeType) } };
}

/** 追加の結果。`discard`：この写しはもう使えない（成功した・消えた・大きさで通らない） */
export type FileAddResult = ImageAddResult & { discard?: true };

const UNUSABLE_ISSUES: readonly string[] = ['attachment.fileTooLarge', 'attachment.tripTotalTooLarge'];

export async function runFileAdd(
  deps: { stat: DocumentPort['stat']; add: (request: AddAttachmentRequest) => Promise<AttachmentResult> },
  file: PickedDocument,
  args: { tripId: number; owner: AttachmentOwner; title: string },
  t: Translate,
): Promise<FileAddResult> {
  const check = checkAttachmentDraft({ title: args.title, url: '' }, 'file');
  if (!check.canSave) return { ok: false, errors: check.issues.map((i) => attachmentIssueMessage(i, t)) };
  const present = async (): Promise<boolean> => {
    try {
      const st = await deps.stat(file.uri);
      return st !== null && !st.isDirectory;
    } catch {
      return false;
    }
  };
  const gone = (): FileAddResult => ({ ok: false, errors: [t('proplus.attachments.error.fileGone')], discard: true });
  if (!(await present())) return gone();
  let result: AttachmentResult;
  try {
    result = await deps.add({
      kind: file.kind, tripId: args.tripId, owner: args.owner, title: trimmed(args.title),
      sourceUri: file.uri, ext: file.ext, mime: file.mime, byteSize: file.byteSize,
    });
  } catch {
    return { ok: false, errors: [t('proplus.error.saveFailed')] };
  }
  if (result.ok) return { ok: true, discard: true };
  if (result.reason === 'file' && !(await present())) return gone();
  const issues = result.issues ?? [];
  const lines = issues.length > 0 ? issues.map((i) => attachmentIssueMessage(i, t)) : result.errors;
  return issues.some((i) => UNUSABLE_ISSUES.includes(i.code)) ? { ok: false, errors: lines, discard: true } : { ok: false, errors: lines };
}

// ─── 開く（共有の窓） ──────────────────────────────────────────────────────────────

export type ShareFileDeps = {
  exists: (uri: string) => Promise<boolean>;
  isAvailable: () => Promise<boolean>;
  share: (uri: string, dialogTitle: string) => Promise<void>;
};

export type ShareFileOutcome = 'shared' | 'missing' | 'failed';

/** 保存してあるファイルを共有の窓へ渡す（窓を閉じただけでも `shared`）。投げない */
export async function shareAttachmentFile(deps: ShareFileDeps, uri: string, dialogTitle: string): Promise<ShareFileOutcome> {
  try {
    if (!(await deps.exists(uri))) return 'missing';
    if (!(await deps.isAvailable())) return 'failed';
    await deps.share(uri, dialogTitle);
    return 'shared';
  } catch {
    return 'failed';
  }
}

export const SHARE_FILE_ERROR_KEYS: Record<Exclude<ShareFileOutcome, 'shared'>, MessageKey> = {
  missing: 'proplus.attachments.error.fileMissing',
  failed: 'proplus.attachments.error.openFileFailed',
};
