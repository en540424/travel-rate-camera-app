/**
 * PP-07：添付の「PDF・ファイル」の判断（純粋関数。`expo-*` を import しない。入出力は `DocumentPort` で受ける）。
 *
 * ■ 種類は**中身の頭**で決める（申告の MIME・拡張子より実際）。先頭の 5 バイトが `%PDF-` なら `pdf`、ほかは全部 `file`。
 *   先頭の 1024 バイトまで探さない：途中に `%PDF-` の文字がある別の形式（HTML など）を PDF と呼ばないため（ISO 32000 の見出しは 0 バイト目）。
 *   頭が読めない時は `file` にせず断る。`file` の中身はアプリの中で描かない（描くのは種類が画像の添付と、表示の部品が在る組み立ての `pdf`〈iOS の Quick Look〉だけ）。
 * ■ 部品が `cache` に作る写しは、使い終わった時に `createCopyKeeper` が 1 つずつ消す（消してよいのは `<cache>DocumentPicker/` の直下の 1 つだけ）。残りは `removeAttachmentCacheCopies` がフォルダーごと消す
 *   （`documentCopyPath`。人の元のファイルは、どの道でも消さない）。
 * ■ 共有の窓（と PDF の表示）へ渡すのは、題名の名前を付けた写し `<cache>AttachmentShare/<添付の id>/<名前>.<拡張子>`。前の写しは、同じ添付を次に開く時と全データの削除が消す（両方のフォルダーは「Pro+ のデータを削除」の後と起動の 1 回でも消す）
 *   （窓が閉じた直後は、受け取る側がまだ読んでいる事があるので消さない）。開く時に消すのは、その添付の `<cache>AttachmentShare/<id>` だけ。
 * ■ 大きさ：部品の申告が上限を超える・写しの実際の大きさが上限を超える物は選んだ時に断る。保存する前後の判定は engine（`addAttachmentFile`）が行う。
 * 題名・URI・中身をログへ出さない。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { MessageKey } from '@/i18n';

import { attachmentIssueMessage, checkAttachmentDraft, type ImageAddResult, type Translate } from './attachments-screen-core';
import type { AddAttachmentRequest, AttachmentResult } from './proplus-engine-core';
import type { AttachmentOwner } from './proplus-v2-core';
import { trimmed } from './proplus-v2-core';

/** 部品が `cache` の下に作るフォルダー（iOS・Android とも同じ名前）。全データの削除の登録簿と同じ名前 */
export const DOCUMENT_COPY_DIR = 'DocumentPicker';
/** 共有の窓へ渡す写しを置く `cache` の下のフォルダー。全データの削除の登録簿と同じ名前 */
export const SHARE_COPY_DIR = 'AttachmentShare';
/** 写真を小さくする部品が写しを置く `cache` の下のフォルダー（iOS・Android とも同じ名前）。全データの削除の登録簿と同じ名前 */
export const IMAGE_COPY_DIR = 'ImageManipulator';
/** 相手に届く名前の上限（拡張子を含む UTF-8 のバイト数） */
const SHARE_NAME_MAX_BYTES = 240;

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
  /** `cache` の場所（`/` で終わる） */
  cacheRoot: string | null;
};

function isCacheRoot(root: unknown): root is string {
  return typeof root === 'string' && root.startsWith('file:///') && root.endsWith('/');
}

/** 部品が作った写し（`<cache>DocumentPicker/<1 つの名前>`）ならその URI、それ以外は null（消さない） */
export function documentCopyPath(cacheRoot: unknown, uri: unknown): string | null {
  return directCopyPath(cacheRoot, DOCUMENT_COPY_DIR, uri);
}

/** 写真を小さくする部品が作った写し（`<cache>ImageManipulator/<1 つの名前>`）ならその URI、それ以外は null（消さない） */
export function imageCopyPath(cacheRoot: unknown, uri: unknown): string | null {
  return directCopyPath(cacheRoot, IMAGE_COPY_DIR, uri);
}

/** 写真を選ぶ・撮る部品が作った写し（`<cache>ImagePicker/<1 つの名前>`）ならその URI、それ以外は null（消さない） */
export function pickedImageCopyPath(cacheRoot: unknown, uri: unknown): string | null {
  return directCopyPath(cacheRoot, 'ImagePicker', uri);
}

function directCopyPath(cacheRoot: unknown, dir: string, uri: unknown): string | null {
  if (!isCacheRoot(cacheRoot)) return null;
  const base = `${cacheRoot}${dir}/`;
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

export function createCopyKeeper(port: Pick<DocumentPort, 'remove' | 'list' | 'cacheRoot'>): CopyKeeper {
  const held = new Set<string>();
  const using = new Map<string, number>();
  const pending = new Set<string>();

  async function discard(uri: string): Promise<void> {
    held.delete(uri);
    pending.delete(uri);
    const path = documentCopyPath(port.cacheRoot, uri);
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
      const cache = port.cacheRoot;
      if (typeof cache !== 'string') return;
      let names: string[];
      try {
        names = await port.list(`${cache}${DOCUMENT_COPY_DIR}/`);
      } catch {
        return;
      }
      // 一覧の名前は素の文字。持っている URI は % で書かれていることがあるので、戻して比べる（端末により字の組み方が違うので NFC にそろえる）
      const keep = new Set([...held].map((u) => decodeName(u.slice(u.lastIndexOf('/') + 1)).normalize('NFC')));
      for (const name of names) {
        if (keep.has(name.normalize('NFC'))) continue;
        try {
          // 消す URI は、一覧の名前のままから作る。壊れた字の名前は URI にできないので飛ばす
          const path = documentCopyPath(cache, `${cache}${DOCUMENT_COPY_DIR}/${encodeURIComponent(name)}`);
          if (path !== null) await port.remove(path);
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

/** 画面に出す元のファイル名（制御文字と向きの制御文字を除く）。無ければ空 */
export function documentName(name: unknown): string {
  return typeof name === 'string' ? trimmed(name.normalize('NFC').replace(TITLE_STRIP, '')) : '';
}

/** 元のファイル名から題名の初めの値を作る（拡張子は残す。長い時は拡張子を残して切る。空なら `fallback`） */
export function documentTitle(name: unknown, fallback: string): string {
  const clean = documentName(name);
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
  /** 元のファイル名（画面に出す。無ければ空） */
  name: string;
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
  return { kind: 'picked', file: { uri, name: documentName(asset.name), title, byteSize, ...documentKind(head, asset.name, asset.mimeType) } };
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
  /** `cache` の場所 */
  cacheRoot: () => Promise<string | null>;
  /** 中身ごと消す。無ければ何もしない */
  remove: (uri: string) => Promise<void>;
  /** 途中のフォルダーも作る */
  makeDirectory: (uri: string) => Promise<void>;
  copy: (from: string, to: string) => Promise<void>;
};

export type ShareTarget = {
  id: string;
  /** 保存してある相対パス（拡張子はここから） */
  relPath: unknown;
  title: string;
  /** 題名から名前が作れない時の名前（種類の名前） */
  fallbackName: string;
};

// 相手に届く名前に入れない字（`TITLE_STRIP` の制御文字と向きの制御文字に加えて）
const NAME_FORBIDDEN = /[/\\:*?"<>|]/g;
// 名前の端から除く字：点・空白・見えない字（幅の無い空白と結合子・ソフトハイフン等）。中の結合子（絵文字の ZWJ）は残す
const EDGE_TRIM = /^[.\s\u00AD\u180E\u200B-\u200D\u2060-\u2064]+|[.\s\u00AD\u180E\u200B-\u200D\u2060-\u2064]+$/g;
const TAIL_TRIM = /[.\s\u00AD\u180E\u200B-\u200D\u2060-\u2064]+$/;

// 単独では何も見えない字だけの名前か（異体字の指定などは字の後ろでは意味があるので、端からは除かない）
const NOTHING_VISIBLE = /^[.\s\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200D\u2060-\u2064\u3164\uFE00-\uFE0F\uFFA0]*$/;

function utf8Bytes(char: string): number {
  const code = char.codePointAt(0) as number;
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

function cleanBaseName(value: string, suffix: string): string {
  let base = value.normalize('NFC').replace(TITLE_STRIP, '').replace(NAME_FORBIDDEN, '').replace(TAIL_TRIM, '');
  // 題名が同じ拡張子で終わる時は、重ねない
  while (suffix !== '' && base.toLowerCase().endsWith(suffix.toLowerCase())) base = base.slice(0, -suffix.length).replace(TAIL_TRIM, '');
  base = base.replace(EDGE_TRIM, '');
  let out = '';
  let size = suffix.length;
  for (const char of base) {
    // 端末のファイルの仕組みは NFD（字を分けた形）で数える事があるので、その長さで測る。渡す名前は NFC のまま
    for (const part of char.normalize('NFD')) size += utf8Bytes(part);
    if (size > SHARE_NAME_MAX_BYTES) break;
    out += char;
  }
  return out.replace(TAIL_TRIM, '');
}

/** 共有の窓の相手に届くファイル名：題名から作り、拡張子は保存してある物 */
export function shareFileName(title: string, relPath: unknown, fallbackName: string): string {
  const ext = typeof relPath === 'string' ? /\.[A-Za-z0-9]{1,8}$/.exec(relPath)?.[0] ?? '' : '';
  const visible = (value: string): string => {
    const name = cleanBaseName(value, ext);
    return NOTHING_VISIBLE.test(name) ? '' : name;
  };
  return `${visible(title) || visible(fallbackName) || 'file'}${ext}`;
}

/** 題名の名前を付けた写しを作る。作れない時は元の URI（開けないより、内部の名前で届く方がよい） */
async function shareCopy(deps: Pick<ShareFileDeps, 'cacheRoot' | 'remove' | 'makeDirectory' | 'copy'>, uri: string, target: ShareTarget): Promise<string> {
  let dir: string | null = null;
  try {
    const root = await deps.cacheRoot();
    // id はフォルダー名にするので、1 段の安全な形だけ
    if (!isCacheRoot(root) || !/^[A-Za-z0-9_-]+$/.test(target.id)) return uri;
    // 消すのはこの添付のフォルダーだけ。ほかの添付の写しは、受け取る側がまだ読んでいる事がある
    dir = `${root}${SHARE_COPY_DIR}/${target.id}`;
    await deps.remove(dir);
    await deps.makeDirectory(dir);
    const to = `${dir}/${encodeURIComponent(shareFileName(target.title, target.relPath, target.fallbackName))}`;
    await deps.copy(uri, to);
    return to;
  } catch {
    // 書きかけを残さない
    if (dir !== null) await deps.remove(dir).catch(() => undefined);
    return uri;
  }
}

export type ShareFileOutcome = 'shared' | 'missing' | 'failed';

/**
 * `cache` の添付の写しのフォルダー 3 つ（`DocumentPicker`・`AttachmentShare`・`ImageManipulator`）を中身ごと消す。ほかは消さない。投げない（残った物は次の片付けで消える）。
 * 呼ぶ所は「Pro+ のデータを削除」の後（`stores/proplus-store.ts`）と起動の 1 回（`ProPlusBoot`）。engine の削除の手順には入れない
 */
export async function removeAttachmentCacheCopies(deps: Pick<ShareFileDeps, 'cacheRoot' | 'remove'>): Promise<void> {
  let root: string | null;
  try {
    root = await deps.cacheRoot();
  } catch {
    return;
  }
  // Web は `cache` の場所が無いので何もしない
  if (!isCacheRoot(root)) return;
  for (const dir of [DOCUMENT_COPY_DIR, SHARE_COPY_DIR, IMAGE_COPY_DIR]) {
    try {
      await deps.remove(`${root}${dir}`);
    } catch {
      // 1 つが消せなくても、残りは試す
    }
  }
}

/** 保存してあるファイルを共有の窓へ渡す（窓を閉じただけでも `shared`）。投げない */
export async function shareAttachmentFile(deps: ShareFileDeps, uri: string, target: ShareTarget): Promise<ShareFileOutcome> {
  try {
    if (!(await deps.exists(uri))) return 'missing';
    if (!(await deps.isAvailable())) return 'failed';
    await deps.share(await shareCopy(deps, uri, target), target.title);
    return 'shared';
  } catch {
    return 'failed';
  }
}

export type PreviewPdfDeps = Pick<ShareFileDeps, 'exists' | 'cacheRoot' | 'remove' | 'makeDirectory' | 'copy'> & {
  /** アプリの中の表示（iOS の Quick Look）。出し終わった時に返る */
  preview: (uri: string, title: string) => Promise<void>;
};

export type PreviewPdfOutcome = 'previewed' | 'missing' | 'failed';

/** 保存してある PDF をアプリの中で出す。渡すのは共有と同じ写し（窓の中の共有でも、相手に読める名前で届く）。投げない */
export async function previewAttachmentPdf(deps: PreviewPdfDeps, uri: string, target: ShareTarget): Promise<PreviewPdfOutcome> {
  try {
    if (!(await deps.exists(uri))) return 'missing';
    await deps.preview(await shareCopy(deps, uri, target), target.title);
    return 'previewed';
  } catch {
    return 'failed';
  }
}

export const SHARE_FILE_ERROR_KEYS: Record<Exclude<ShareFileOutcome, 'shared'>, MessageKey> = {
  missing: 'proplus.attachments.error.fileMissing',
  failed: 'proplus.attachments.error.openFileFailed',
};
