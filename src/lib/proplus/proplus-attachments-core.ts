/**
 * PP-07 添付の操作と上限の判定（純粋関数）。設計書 §5-2 の `Attachment`・§5-3（添付の追加・削除の順）・§5-7（上限）・INV-17。
 *
 * - ここは JSON の中の行だけを扱う。**ファイルの操作は保存の層（W-13）**：
 *   追加 = ①`checkAttachmentLimits` ②ファイルを `.part` へ写して置く ③`addAttachment` で JSON を保存 ④③が失敗したら②のファイルを消す。
 *   削除 = `deleteAttachment` で JSON を保存 → **保存できた後で**返された `relPath` のファイルを消す（データを先に、ファイルを後に）
 * - 添付のパスは `attachments/<id>.<ext>` の**相対パス**だけ（絶対パス・`..`・別の場所を指す形は拒む）
 * - 数値の上限は `src/config/proplus-limits.ts` の1か所
 * - 文言を作らない（失敗は `ProPlusIssue`）
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

import {
  ATTACHMENT_DIR, canonOwner, exceedsMaxChars, fail, hasRowId, isLive, isValidAttachmentRelPath, noNegZero, trimmed,
  type Attachment, type AttachmentKind, type AttachmentOwner, type ProPlusIssue, type ProPlusLoadStatus, type ProPlusStateV2, type V2Result,
} from './proplus-v2-core';
import type { Clock } from './proplus-store-core';

// 相対パスの検査は `proplus-v2-core.ts`（`removedPaths` が使う）に置き、ここから再公開する（公開の名前は変えない）
export { ATTACHMENT_DIR, isValidAttachmentRelPath };

const KINDS: readonly AttachmentKind[] = ['image', 'pdf', 'file', 'url'];

/** `attachments/<id>.<ext>` を作る。拡張子は英数字だけ（小文字）にして残す。無ければ `bin`。長さの上限は `PROPLUS_LIMITS.attachmentExtMaxLength` */
export function attachmentRelPath(id: string, ext: string): string {
  const e = ext.replace(/^\./, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, PROPLUS_LIMITS.attachmentExtMaxLength);
  return `${ATTACHMENT_DIR}${id}.${e || 'bin'}`;
}

/**
 * URL の検査の「形」：元の文字列そのものを見る（`new URL` の解釈に任せない。ブラウザーと端末の URL の部品で解釈が違い得る・一覧に出すホスト名と開く先が食い違い得るため）。
 * - `https://` で始まる（大文字小文字は問わない）。`https:example.com`・`https:/x`・`https:///x`・`https:\host` は断る
 * - 空白（タブ・改行・全角の空白を含む）・制御文字・幅の無い文字・方向の制御文字・`\` を含まない
 * - 権限部（`https://` の後ろから最初の `/`・`?`・`#` の前まで）は `ホスト名` か `ホスト名:ポート` だけ。ホスト名は `.` で区切った名前の並びで、各名前は ASCII の英数字と `-` だけ
 *   （先頭と末尾は英数字）。**ユーザー情報（`@`）・IPv6（`[`）・`%`・ASCII でない文字は、この形に入らないので断る**（国際化ドメインは punycode にしてから入れる）。末尾の `.` は許す
 * - ポートは数字1〜5桁（65535 を超える値は `new URL` が断る）
 * 権限部が `new URL` の見る権限部（`/`・`?`・`#` と `\` で終わる）と同じになるので、出すホスト名と開く先のホスト名は同じになる。
 */
const URL_FORBIDDEN_CHARS = /[\s\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202F\u2060-\u206F\\]/;
const URL_AUTHORITY = /^([^:]+)(?::([0-9]{1,5}))?$/;
const URL_HOST_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;

function hasSafeHttpsShape(s: string): boolean {
  if (!/^https:\/\//i.test(s) || URL_FORBIDDEN_CHARS.test(s)) return false;
  const rest = s.slice('https://'.length);
  const end = rest.search(/[/?#]/);
  const m = URL_AUTHORITY.exec(end === -1 ? rest : rest.slice(0, end));
  if (m === null) return false;
  const labels = m[1].split('.');
  if (labels[labels.length - 1] === '') labels.pop();
  return labels.every((label) => URL_HOST_LABEL.test(label));
}

/**
 * 保存する値＝開く値の `href`。形の検査（上）を通った物だけ `new URL(u).href` を返す（通らなければ null）。
 * **長さの上限（`attachmentUrlMax`・コードポイント）は直した後の `href` で見る**。
 * 保存の時（`addAttachment`）・開く直前・一覧と詳細の表示は、全部この1つの関数を通す
 */
export function normalizeHttpsUrl(u: unknown): string | null {
  if (typeof u !== 'string' || !hasSafeHttpsShape(u)) return null;
  try {
    const href = new URL(u).href;
    return exceedsMaxChars(href, PROPLUS_LIMITS.attachmentUrlMax) ? null : href;
  } catch {
    return null;
  }
}

/** `https:` の URL として通るか（`normalizeHttpsUrl` が値を返す時） */
export function isHttpsUrl(u: unknown): u is string {
  return normalizeHttpsUrl(u) !== null;
}

/** 一覧・詳細に出すホスト名（ポートがあれば `host:port`）。**開く先の `href` のホスト名**（出すホスト名＝開く先のホスト名）。通らない URL は null */
export function httpsUrlHost(u: unknown): string | null {
  const href = normalizeHttpsUrl(u);
  if (href === null) return null;
  try {
    return new URL(href).host;
  } catch {
    return null;
  }
}

/** 生きている添付の、旅行ごとの合計バイト数 */
export function tripAttachmentBytes(attachments: readonly Attachment[], tripId: number): number {
  let sum = 0;
  for (const a of attachments) if (isLive(a) && a.tripId === tripId && typeof a.byteSize === 'number') sum += a.byteSize;
  return sum;
}

/** 上限の判定（追加の前にファイルを写すか決めるために単独でも呼べる）。問題の一覧を返す（空なら追加できる） */
export function checkAttachmentLimits(
  s: Pick<ProPlusStateV2, 'attachments'>,
  q: { tripId: number; owner: AttachmentOwner; kind: AttachmentKind; byteSize: number | null },
): ProPlusIssue[] {
  const issues: ProPlusIssue[] = [];
  const q0 = q.owner;
  const sameOwnerRow = (a: Attachment): boolean => {
    if (q0.type === 'trip') return a.owner.type === 'trip' && a.tripId === q.tripId;
    return a.owner.type !== 'trip' && a.owner.type === q0.type && a.owner.id === q0.id;
  };
  const count = s.attachments.filter((a) => isLive(a) && sameOwnerRow(a)).length;
  if (count >= PROPLUS_LIMITS.attachmentsPerOwner) issues.push({ code: 'attachment.tooManyForOwner', params: { max: PROPLUS_LIMITS.attachmentsPerOwner } });
  if (q.kind !== 'url' && typeof q.byteSize === 'number') {
    const max = q.kind === 'image' ? PROPLUS_LIMITS.imageMaxBytes : PROPLUS_LIMITS.fileMaxBytes;
    if (q.byteSize > max) issues.push({ code: 'attachment.fileTooLarge', params: { maxBytes: max } });
    if (tripAttachmentBytes(s.attachments, q.tripId) + q.byteSize > PROPLUS_LIMITS.attachmentsPerTripMaxBytes) {
      issues.push({ code: 'attachment.tripTotalTooLarge', params: { maxBytes: PROPLUS_LIMITS.attachmentsPerTripMaxBytes } });
    }
  }
  return issues;
}

export type AttachmentInput = {
  /** 先にファイルを `attachments/<id>.<ext>` へ置く時は、その id を渡す（`relPath` が `attachments/<id>.` で始まる必要がある） */
  id?: string;
  tripId: number;
  owner: AttachmentOwner;
  kind: AttachmentKind;
  title: string;
  relPath?: string | null;
  url?: string | null;
  mime?: string | null;
  byteSize?: number | null;
};

export function addAttachment(s: ProPlusStateV2, input: AttachmentInput, clock: Clock): V2Result<Attachment> {
  if (typeof input.tripId !== 'number' || !Number.isFinite(input.tripId)) return fail('attachment.tripInvalid');
  if (!KINDS.includes(input.kind)) return fail('attachment.kindInvalid');
  const tripId = noNegZero(input.tripId);
  const issues: ProPlusIssue[] = [];

  const o = input.owner;
  if (o?.type === 'event') {
    const ev = s.events.find((e) => e.id === o.id && isLive(e));
    if (!ev) issues.push({ code: 'attachment.ownerNotFound' });
    else if (ev.tripId !== tripId) issues.push({ code: 'attachment.ownerTripMismatch' });
  } else if (o?.type === 'note') {
    const n = s.notes.find((x) => x.id === o.id && isLive(x));
    if (!n) issues.push({ code: 'attachment.ownerNotFound' });
    else if (n.tripId !== tripId) issues.push({ code: 'attachment.ownerTripMismatch' });
  } else if (o?.type === 'listItem') {
    const i = s.listItems.find((x) => x.id === o.id && isLive(x));
    if (!i) issues.push({ code: 'attachment.ownerNotFound' });
    else if (i.tripId !== null && i.tripId !== tripId) issues.push({ code: 'attachment.ownerTripMismatch' });
  } else if (o?.type !== 'trip') {
    issues.push({ code: 'attachment.ownerNotFound' });
  }

  const title = trimmed(input.title);
  if (title === '') issues.push({ code: 'attachment.titleRequired' });
  else if (exceedsMaxChars(title, PROPLUS_LIMITS.attachmentTitleMax)) issues.push({ code: 'attachment.titleTooLong', params: { max: PROPLUS_LIMITS.attachmentTitleMax } });

  // 先に決める id は空でない文字列だけ（文字列でない値を入れると、保存した後に読み直せない）。同じ id の行（削除済みを含む）があれば拒む
  let id = '';
  if (input.id !== undefined && (typeof input.id !== 'string' || input.id === '')) {
    issues.push({ code: 'attachment.pathInvalid' });
  } else {
    id = input.id ?? clock.newId();
    if (typeof id !== 'string' || hasRowId(s.attachments, id)) return fail('attachment.idDuplicate');
  }
  let relPath: string | null = null;
  let url: string | null = null;
  let byteSize: number | null = null;
  if (input.kind === 'url') {
    const href = normalizeHttpsUrl(input.url); // 前後の空白は断る（画面側の下書きの検査・保存の入力が先に trim する）
    if (href === null) issues.push({ code: 'attachment.urlInvalid' });
    else url = href; // 保存する値＝開く値（href）
    if (input.relPath) issues.push({ code: 'attachment.pathInvalid' });
  } else {
    const p = input.relPath;
    const live = s.attachments.some((a) => isLive(a) && a.relPath === p);
    if (!isValidAttachmentRelPath(p) || live || (input.id !== undefined && !p.startsWith(`${ATTACHMENT_DIR}${id}.`))) issues.push({ code: 'attachment.pathInvalid' });
    else relPath = p;
    if (input.url) issues.push({ code: 'attachment.urlInvalid' });
    if (typeof input.byteSize !== 'number' || !Number.isInteger(input.byteSize) || input.byteSize <= 0) issues.push({ code: 'attachment.sizeInvalid' });
    else byteSize = input.byteSize;
  }
  issues.push(...checkAttachmentLimits(s, { tripId, owner: input.owner, kind: input.kind, byteSize }));
  if (issues.length) return fail(...issues);

  const now = clock.now();
  const a: Attachment = {
    id, createdAt: now, updatedAt: now, deletedAt: null,
    tripId, owner: canonOwner(input.owner), kind: input.kind, title, relPath, url,
    mime: typeof input.mime === 'string' ? input.mime : null, byteSize,
  };
  return { ok: true, state: { ...s, attachments: [...s.attachments, a] }, value: a };
}

/**
 * 論理削除。値は、保存できた後で消すファイルの相対パス（`url` なら null）。**JSON を保存できた後で**ファイルを消す（INV-17）。
 * **`isValidAttachmentRelPath` を通るパスだけ返す**（通らない行は論理削除だけして、パスは null。アプリの外のパスを返さない）
 */
export function deleteAttachment(s: ProPlusStateV2, id: string, clock: Clock): V2Result<{ relPath: string | null }> {
  const cur = s.attachments.find((a) => a.id === id && isLive(a));
  if (!cur) return fail('attachment.notFound');
  const now = clock.now();
  return {
    ok: true,
    state: { ...s, attachments: s.attachments.map((a) => (a === cur ? { ...a, deletedAt: now, updatedAt: now } : a)) },
    value: { relPath: isValidAttachmentRelPath(cur.relPath) ? cur.relPath : null },
  };
}

/** 掃除で、消さずに待つ時間（追加の途中のファイルを消さないため）。ミリ秒。値は `src/config/proplus-limits.ts` の1か所 */
export const ATTACHMENT_CLEANUP_GRACE_MS: number = PROPLUS_LIMITS.attachmentCleanupGraceMs;

/**
 * 掃除の対象：`attachments/` の中で、生きている添付の `relPath` に無く、更新日時が24時間より前のファイル（設計書 §5-3）。
 * **読み込みが `ok` の時だけ**動かす（`empty`・`blocked`・読み込み中は空を返す。空の状態を正として全部のファイルを消さないため：INV-23）。
 * 更新日時を読めないファイル（null）は消さない。**`isValidAttachmentRelPath` を通らないパスは返さない**。ファイルの列挙と削除は保存の層（W-13）。
 */
export function planAttachmentCleanup(
  s: Pick<ProPlusStateV2, 'attachments'>,
  loadStatus: ProPlusLoadStatus,
  files: readonly { relPath: string; modifiedAtMs: number | null }[],
  nowMs: number,
): string[] {
  if (loadStatus.status !== 'ok') return [];
  const used = new Set(s.attachments.filter(isLive).map((a) => a.relPath).filter((p): p is string => p !== null));
  return files
    .filter((f) => isValidAttachmentRelPath(f.relPath) && !used.has(f.relPath) && f.modifiedAtMs !== null && nowMs - f.modifiedAtMs > PROPLUS_LIMITS.attachmentCleanupGraceMs)
    .map((f) => f.relPath);
}
