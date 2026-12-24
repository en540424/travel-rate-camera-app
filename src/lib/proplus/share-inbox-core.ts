/**
 * PP-09-C の C1：共有メニューの受け箱（App Group の `share-inbox/`）の判断（設計書 pp09 §6-3・§6-4）。純粋関数だけ。
 *
 * ■ 1 件の形（C2 の共有拡張との約束）：ファイル名 `<UUID>.json`（大文字・小文字とも可）・UTF-8 で 4,096 バイトまで・
 *   `{ "v": 1, "url": 文字 | null, "text": 文字 | null, "at": 受け取った時刻（1970 年からのミリ秒の数） }`。`url` と `text` の少なくとも片方に文字がある
 *   C2 は `url` と `text` の**片方だけ**を書く（同じ店の違う形のリンクが 2 つと数えられないように）
 * ■ 中身は外から来る：自分の欄だけを読む・例外を投げない・ログに出さない
 * ■ アプリが消すのは 3 つだけ（保存が成功した後・利用者の「捨てる」・14 日の期限）と、利用者の全データ／Pro+ のデータの削除。
 *   形の違うファイルは出さず・数えず、見つけた時には消さない（期限で消える）。読み取りに失敗したファイルは期限でも消さない
 * ■ 期限は端末の時計で見る：時計が 14 日より先へ進んだ状態で起動すると消える（設計どおりの決まり・§6-4）
 */
import { findMapLinks } from './map-link-core';
import { canApplyProPlusOp } from './proplus-permissions-core';
import type { ProPlusAccess } from './proplus-access-core';
import type { ProPlusLoadStatus } from './proplus-v2-core';

export const SHARE_INBOX_DIR = 'share-inbox';
export const SHARE_INBOX_MAX_BYTES = 4096;
export const SHARE_INBOX_TTL_MS = 14 * 86_400_000;
/** これより前の `at` は形の違い（秒で書いた値などを「古い」と読んで、すぐ消さないため） */
export const SHARE_INBOX_MIN_AT = Date.UTC(2020, 0, 1);
/** 暦の時刻として扱える最大の値 */
const MAX_AT = 8.64e15;

const NAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/i;

/** ディスクの 1 ファイル。`mtime`：更新時刻（ミリ秒。分からなければ null） */
export type InboxFile = {
  name: string;
  mtime: number | null;
  body: { kind: 'read'; raw: string } | { kind: 'tooLarge' } | { kind: 'ioError' };
};

export type InboxItem = {
  /** ファイル名 */
  id: string;
  url: string | null;
  text: string | null;
  /** 並びに使う時刻。null＝受け取った順が分からない（最後に並べる） */
  order: number | null;
};

type Parsed = { url: string | null; text: string | null; at: number };

function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/** 文字・null・欄なし以外は undefined（形の違い）。空白だけの文字は null */
function optionalText(v: unknown): string | null | undefined {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return undefined;
  return v.trim() === '' ? null : v;
}

/** 名前と中身の形が合う時だけ値を返す */
function parseFile(file: InboxFile): Parsed | null {
  if (!NAME_RE.test(file.name) || file.body.kind !== 'read') return null;
  const { raw } = file.body;
  if (raw.length > SHARE_INBOX_MAX_BYTES || utf8Length(raw) > SHARE_INBOX_MAX_BYTES) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const own = (key: string): unknown => (Object.prototype.hasOwnProperty.call(v, key) ? (v as Record<string, unknown>)[key] : undefined);
  const at = own('at');
  if (own('v') !== 1 || typeof at !== 'number' || !Number.isFinite(at) || at < SHARE_INBOX_MIN_AT || at > MAX_AT) return null;
  const url = optionalText(own('url'));
  const text = optionalText(own('text'));
  if (url === undefined || text === undefined || (url === null && text === null)) return null;
  return { url, text, at };
}

/** `now` より後でない時刻だけを返す */
function past(time: number | null, now: number): number | null {
  return time !== null && Number.isFinite(time) && time <= now ? time : null;
}

/** 出せる物を古い順に（件数で切らない。21 件目以降も残して出す） */
export function inboxItems(files: readonly InboxFile[], now: number): InboxItem[] {
  const out: InboxItem[] = [];
  for (const file of files) {
    const p = parseFile(file);
    if (p) out.push({ id: file.name, url: p.url, text: p.text, order: past(p.at, now) ?? past(file.mtime, now) });
  }
  return out.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * 14 日を過ぎて消すファイルの名前。形の合う物は `at` で決める（未来の `at` は消さない）。形の違う物は更新時刻で決め、分からなければ残す。
 * 読めなかった物は消さない
 */
export function expiredInboxNames(files: readonly InboxFile[], now: number): string[] {
  return files.filter((file) => {
    if (file.body.kind === 'ioError') return false;
    const time = parseFile(file)?.at ?? file.mtime;
    return time !== null && Number.isFinite(time) && now - time > SHARE_INBOX_TTL_MS;
  }).map((file) => file.name);
}

/**
 * 利用者の削除の**続きの回**で消すか：削除を始めた時刻より前に受け取った物だけ（後から共有した物は残す）。
 * 時刻が分からない物は消す（削除の約束を優先）
 */
export function inboxDeletedBy(file: InboxFile, startedAt: number): boolean {
  const time = parseFile(file)?.at ?? file.mtime;
  return time === null || !Number.isFinite(time) || time < startedAt;
}

/** 確認の画面へ入れる文：URL が先、無ければ文 */
export function inboxInputText(item: InboxItem): string {
  return item.url ?? item.text ?? '';
}

/** この 1 件に入っている地図のリンク（`url` と `text` の両方。同じ物は 1 つ） */
export function inboxItemLinks(item: InboxItem): string[] {
  return [...new Set([item.url, item.text].flatMap((t) => (t === null ? [] : findMapLinks(t).map((l) => l.url))))];
}

/**
 * このリンクを保存すると、1 件のリンクが全部そろうか（`saved`＝この起動で保存した分）。1 つでも残る時と、
 * この 1 件に無いリンク（貼り替えた保存）では、受け箱を消さない
 */
export function inboxLinkCompletes(item: InboxItem, url: string, saved: ReadonlySet<string> | undefined): boolean {
  const links = inboxItemLinks(item);
  return links.includes(url) && links.every((l) => l === url || saved?.has(l) === true);
}

/** 経路の引数 `from` が、受け箱から入る固定の値か */
export function isShareEntry(from: unknown): boolean {
  return from === 'share';
}

/** 受け箱の中身を読んでよいか：権利の確認が済み、Pro+ が使えて、データを信用できる時だけ */
export function canReadInbox(i: { isInitialized: boolean; access: ProPlusAccess; loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean; saveUnknown: boolean }): boolean {
  return i.isInitialized === true && !i.deleteIncomplete && !i.saveUnknown && canApplyProPlusOp(i.access, i.loadStatus);
}
