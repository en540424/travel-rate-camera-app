/**
 * 「記録として保存」で渡す名前（品名）の受け口の判断（純粋関数。React・store・DB に依らない。`node --test` で検証）。
 * 設計書 §5-2：Pro+ の買い物リストの項目から、換算のタブ（カメラのタブ）を**名前を入れた状態で開く**。
 *
 * 決めごと（カメラのタブは、この関数の結果を `setMemo` へ渡すだけ）：
 * - **渡すのは名前（メモ）だけ**。金額・数量・レート・場所・項目の id は渡さない（リストの項目に価格の欄は無い）
 * - **メモリだけ**（`stores/record-name-handoff.ts` のモジュール変数）。kv・DB・ファイルへ書かない。アプリを閉じれば消える
 * - **1回で読み捨てる**：カメラのタブが前面に来た時に1回取り出して、置き場を空にする。タブを離れて戻った時・次に開いた時に、古い名前は入らない
 * - **古い値は捨てる**：置いてから `HANDOFF_TTL_MS` を過ぎた値は入れない（開く操作が途中で止まった時に、後で別の機会に入らないように）
 * - **利用者が入力している時は上書きしない**（メモが空白だけでなければ、名前は捨てて今の入力を残す）
 * - 名前の形は、メモの欄（1行の入力・上限 `MEMO_MAX_LENGTH`・UTF-16 の長さ）に合わせる：改行・制御文字は空白にして畳み、前後を除き、
 *   上限で切る（絵文字などの対の文字の途中では切らない）。方向を変える制御文字は取り除く。空になる名前は渡さなかったことにする
 * - `=` 始まりなどはそのまま入れる（メモの欄が手入力で受ける値と同じ。CSV に書き出す時の式の無害化は `csv-export-core.ts` の仕事）
 */
import { MEMO_MAX_LENGTH } from './memo-text';

/** 置いてから入れてよい時間（ms）。リストの画面で押してからカメラのタブが前面に来るまでは、ふつう1秒もかからない */
export const HANDOFF_TTL_MS = 30_000;

export type PendingRecordName = { name: string; at: number };

/** 方向を変える制御文字（RLO など）。名前の見た目をだます用途があるので取り除く（コード番号で書く：見えない文字をソースに直接書かない） */
function isBidiControl(c: number): boolean {
  return c === 0x200e || c === 0x200f || c === 0x061c || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
}

/** 改行・タブ・その他の制御文字・行区切り・段落区切り（空白にする） */
function isControl(c: number): boolean {
  return c <= 0x1f || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029;
}

/** 幅の無い文字（U+200B・U+200C・U+200D・U+2060・U+FEFF）。名前の中にある分（絵文字の ZWJ の並びなど）は残し、見える文字が1つも無い名前の判定と、先頭・末尾の整理にだけ使う */
function isZeroWidth(c: number): boolean {
  return c === 0x200b || c === 0x200c || c === 0x200d || c === 0x2060 || c === 0xfeff;
}

function isSpaceChar(ch: string): boolean {
  return /\s/.test(ch);
}

/** 先頭と末尾の、空白・幅の無い文字を落とす（途中は触らない） */
function trimEdges(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && (isZeroWidth(s.charCodeAt(a)) || isSpaceChar(s[a]))) a += 1;
  while (b > a && (isZeroWidth(s.charCodeAt(b - 1)) || isSpaceChar(s[b - 1]))) b -= 1;
  return s.slice(a, b);
}

/** 見える文字が1つでもあるか（空白・幅の無い文字だけなら false） */
export function hasVisibleChar(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    if (!isZeroWidth(s.charCodeAt(i)) && !isSpaceChar(s[i])) return true;
  }
  return false;
}

/** UTF-16 の長さで `max` までに切る。対の文字（サロゲートペア）の途中では切らない（入力は対になっていない物を含まない前提） */
function cutUtf16(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = max;
  const last = s.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1; // 上位だけで終わる → 下位の前で切る
  return s.slice(0, end);
}

/**
 * 受け取った値を、メモの欄へ入れてよい名前にする。**送る側（リストの「記録として保存」）と受け口が同じこの関数を使う**（整え方を二重に持たない）。
 * 文字列でない・整えた結果に見える文字が1つも無い時は null。順：方向の制御文字を除く・制御文字は空白・対になっていないサロゲートは落とす →
 * 空白を畳む → 前後の空白と幅の無い文字を落とす → UTF-16 で上限まで切る（対の途中では切らない）→ 前後を落とす → 見える文字があるか
 */
export function sanitizeHandoffName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let mapped = '';
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if (isBidiControl(c)) continue;
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = raw.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        mapped += raw[i] + raw[i + 1];
        i += 1;
      }
      continue; // 対になっていない上位は落とす
    }
    if (c >= 0xdc00 && c <= 0xdfff) continue; // 対になっていない下位は落とす
    mapped += isControl(c) ? ' ' : raw[i];
  }
  const flat = trimEdges(mapped.replace(/\s+/g, ' '));
  const cut = trimEdges(cutUtf16(flat, MEMO_MAX_LENGTH));
  return hasVisibleChar(cut) ? cut : null;
}

/** 置き場へ入れる値を作る（名前が空になるなら null＝何も置かない）。`now`：置いた時刻（ms） */
export function makePendingRecordName(raw: unknown, now: number): PendingRecordName | null {
  const name = sanitizeHandoffName(raw);
  return name === null ? null : { name, at: now };
}

/** 置き場から取り出した値が、今入れてよいか（古い・時計が戻った値は捨てる）。入れてよい名前、または null */
export function freshRecordName(pending: PendingRecordName | null, now: number): string | null {
  if (pending === null) return null;
  const age = now - pending.at;
  return age >= 0 && age <= HANDOFF_TTL_MS ? pending.name : null;
}

/** メモの欄の今の値へ名前を入れた結果。利用者が入力している時（見える文字がある時）は今の値のまま（上書きしない）。空白・幅の無い文字だけのメモは「空」とみなす（手入力のメモの保存の規則は変えない） */
export function applyHandoffToMemo(currentMemo: string, name: string): string {
  return hasVisibleChar(currentMemo) ? currentMemo : name;
}
