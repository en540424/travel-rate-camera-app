/**
 * 画面に出た知らせ（結果・失敗・待ち）を VoiceOver に読ませる（UX-03 A3）。
 *
 * iOS だけで呼ぶ：`accessibilityLiveRegion` は iOS に実装が無い。Android は指定が読むので、ここで呼ぶと二重になる。Web は何もしない。
 * 読むのは文が変わった時の 1 回だけ。空になった後は、同じ文でも次にまた読む。
 * 効果の中で同期で呼ぶので、画面が閉じた後に呼ぶ物は残らない。文は利用者の中身を含み得るので、ログへ出さない
 */
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

export type AnnounceOptions = {
  /** 今は読まず、外れた後に 1 回読む（マイクや声が開いている間の、失敗・止まった・許可が無い） */
  hold?: boolean;
  /** 読まずに済ませる。外れても同じ文は読まない（マイクや声が開いている間の、結果や状態） */
  quiet?: boolean;
  /** 空から文が出た時だけ読む（出たままの間に文が変わっても読み直さない＝入力の誤り） */
  onAppear?: boolean;
  /** この部品が在る間に 1 回だけ読む */
  once?: boolean;
  /** この部品が在る間、同じ文は 1 回だけ読む（文が消えてまた出ても読まない。文が違えば読む） */
  onceEach?: boolean;
  /** `onceEach` の覚えを捨てる（画面を離れた。戻った時はまた 1 回読む） */
  forget?: boolean;
  /** 失敗の回ごとに替わる値（回数・誤りの配列など）。替われば、同じ文でもまた読む */
  token?: unknown;
  /** 文に含まれる物の種類。前に無かった種類が増えた時だけ読む（減った・文の中身が替わっただけでは読まない） */
  kinds?: readonly string[];
};

export function useAnnounce(message: string | null | undefined, { hold = false, quiet = false, onAppear = false, once = false, onceEach = false, forget = false, token, kinds }: AnnounceOptions = {}): void {
  const last = useRef('');
  const spoken = useRef(false);
  const heard = useRef(new Set<string>());
  const lastToken = useRef(token);
  const known = useRef<readonly string[]>([]);
  useEffect(() => {
    if (forget) heard.current.clear();
    if (lastToken.current !== token) {
      lastToken.current = token;
      last.current = '';
    }
    const text = message?.trim() ?? '';
    if (text === '') {
      last.current = '';
      known.current = [];
      return;
    }
    if (hold) return;
    if (kinds !== undefined) {
      const grew = kinds.some((k) => !known.current.includes(k));
      known.current = kinds;
      if (!grew) {
        last.current = text;
        return;
      }
      last.current = '';
    }
    if (text === last.current) return;
    const shown = last.current !== '';
    last.current = text;
    if (quiet || (onAppear && shown) || (once && spoken.current) || (onceEach && heard.current.has(text)) || Platform.OS !== 'ios') return;
    spoken.current = true;
    heard.current.add(text);
    try {
      AccessibilityInfo.announceForAccessibility(text);
    } catch {
      // 読み上げに失敗しても、画面の動きは止めない
    }
  }, [message, hold, quiet, onAppear, once, onceEach, forget, token, kinds]);
}

/** 条件つきで描く所に置く形（何も描かない）。描かれた時と、文が変わった時に読む */
export function Announce({ message, ...options }: AnnounceOptions & { message: string | null | undefined }) {
  useAnnounce(message, options);
  return null;
}
