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

/** UTF-16 の長さで `max` までに切る。対の文字（サロゲートペア）の途中では切らない */
function cutUtf16(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = max;
  const last = s.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1; // 上位だけで終わる → 下位の前で切る
  return s.slice(0, end);
}

/** 受け取った値を、メモの欄へ入れてよい名前にする。文字列でない・空になる時は null */
export function sanitizeHandoffName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let mapped = '';
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if (isBidiControl(c)) continue;
    mapped += isControl(c) ? ' ' : raw[i];
  }
  const flat = mapped.replace(/\s+/g, ' ').trim();
  const cut = cutUtf16(flat, MEMO_MAX_LENGTH).trim();
  return cut === '' ? null : cut;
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

/** メモの欄の今の値へ名前を入れた結果。利用者が入力している時（空白だけでない時）は今の値のまま（上書きしない） */
export function applyHandoffToMemo(currentMemo: string, name: string): string {
  return currentMemo.trim() !== '' ? currentMemo : name;
}
