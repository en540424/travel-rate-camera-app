import { useEffect, useState } from 'react';

/**
 * 値の変化を `ms` ミリ秒だけ待ってから返す（入力の間引き。Pro+ の横断検索の検索欄：打つたびに全件を走査しない）。
 * 待つ間に値がまた変わったら、前の待ちは捨てる。最初の値はすぐ返す。何を待たずに通すか（空の語など）の判断は呼び手の純粋関数（`pickSearchTerm`）
 */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState<T>(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}
