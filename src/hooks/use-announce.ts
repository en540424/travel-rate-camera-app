/**
 * 画面に出た知らせ（結果・失敗・待ち）を VoiceOver に読ませる（UX-03 A3）。
 *
 * iOS だけで呼ぶ：`accessibilityLiveRegion` は iOS に実装が無い。Android は指定が読むので、ここで呼ぶと二重になる。Web は何もしない。
 * 読むのは文が変わった時の 1 回だけ。空になった後は、同じ文でも次にまた読む。
 * 効果の中で同期で呼ぶので、画面が閉じた後に呼ぶ物は残らない。文は利用者の中身を含み得るので、ログへ出さない
 */
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

export function useAnnounce(message: string | null | undefined): void {
  const last = useRef('');
  useEffect(() => {
    const text = message?.trim() ?? '';
    if (text === last.current) return;
    last.current = text;
    if (text === '' || Platform.OS !== 'ios') return;
    try {
      AccessibilityInfo.announceForAccessibility(text);
    } catch {
      // 読み上げに失敗しても、画面の動きは止めない
    }
  }, [message]);
}

/** 条件つきで描く所に置く形（何も描かない）。描かれた時と、文が変わった時に読む */
export function Announce({ message }: { message: string | null | undefined }) {
  useAnnounce(message);
  return null;
}
