/**
 * PX-08 の確認の語の比べ方（HD-01。設計書 §6-3）。純粋関数。
 * 正解の語は呼び手が今の表示言語の `t(CONFIRM_WORD_KEY)` で渡す（ここには語の表を持たない）。
 * 比べるだけで、入力欄の値を直して書き戻さない（変換の途中の文字が壊れる）。
 */

/** 正解の語の辞書のキー。`t()` は欠けたキーでキーそのものを返すので、その値は正解にしない */
export const CONFIRM_WORD_KEY = 'hardDelete.all.word';

// 前後から除く文字：空白（全角を含む）と、幅の無い空白（U+180E・U+200B〜U+200D・U+2060・U+FEFF）
const EDGE = '[\\s\\u180e\\u200b-\\u200d\\u2060\\ufeff]+';
const EDGES = new RegExp(`^${EDGE}|${EDGE}$`, 'g');

/** ベトナム語の声調の位置の 2 通り（`xóa`・`xoá`） */
const VI_WORD = 'x\u00f3a';
const VI_VARIANT = 'xo\u00e1';

/** NFKC → 前後の空白を除く → 小文字（端末の地域に依らない）→ NFC */
function normalizeConfirmWord(text: string): string {
  return text.normalize('NFKC').replace(EDGES, '').toLowerCase().normalize('NFC');
}

/** 完全に一致した時だけ true。空の入力・空や欠けた正解は、どれも通さない */
export function matchesConfirmWord(input: unknown, word: unknown): boolean {
  if (typeof input !== 'string' || typeof word !== 'string' || word === CONFIRM_WORD_KEY) return false;
  const expected = normalizeConfirmWord(word);
  if (expected === '') return false;
  const typed = normalizeConfirmWord(input);
  return typed === expected || (expected === VI_WORD && typed === VI_VARIANT);
}
