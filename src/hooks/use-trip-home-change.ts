/**
 * 旅行の編集画面の「基準通貨の変更」（GX-06 の C2 の画面・設計書 §3-3・gx05 §14）の、画面の中の状態。DB へは書かない（書くのは画面の保存）。
 *
 * - **行を出すのは、旅行を作る画面が基準通貨の行を出す利用者だけ**（`shouldShowHomeChooser`。既存の利用者で何も選んでいない時は出さない）
 * - 別の基準通貨を選んだら、レートと予算の欄を空にする（前の基準通貨の単位の数字を黙って残さない・換算しない）。元を選び直したら戻す
 * - 自動の旅行：新しい組の値が**保存済みの値**から作れれば自動のまま。通信しない。目安から外れる・7日超の値は使わない（手入力を求める）
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

import type { CurrencyCode } from '@/constants/currencies';
import type { AutoRateValue } from '@/lib/fx/fx-snapshot-core';
import { describePicked, pickedFromValue, takeForCreate, type FxPicked } from '@/lib/fx/fx-create-screen-core';
import type { FxCreateValue } from '@/lib/fx/fx-screen-core';
import type { FxText } from '@/lib/fx/fx-trip-screen-core';
import { loadDefaultHome } from '@/lib/home-currency-default-load';
import { shouldShowHomeChooser } from '@/lib/home-currency-default-core';
import { initialRateDrafts, rateTextOnCurrencyChange, type RateDrafts } from '@/utils/trip-rate-input-core';

type Snapshot = { home: CurrencyCode; currency: CurrencyCode; rate: string; drafts: RateDrafts; budget: string };
type AutoState = { status: 'none' } | { status: 'loading'; home: CurrencyCode } | { status: 'value'; picked: FxPicked };

/** 保存の直前の判断。`stop`＝出していた値が使えなくなった（書かない。手入力を求める） */
export type HomeChangeTake = { kind: 'manual' } | { kind: 'auto'; value: AutoRateValue } | { kind: 'stop' };

/** 編集している旅行そのものが「旅行がある」の証拠（`loadDefaultHome` の判断のための DB の読みを足さない） */
const editedTripExists = async (): Promise<boolean> => true;

export function useTripHomeChange(input: {
  /** 編集している旅行の保存済みの値（読む前は null） */
  trip: { base_currency: CurrencyCode; budget_jpy: number } | null;
  savedHome: CurrencyCode;
  autoTrip: boolean;
  currency: CurrencyCode;
  rate: string;
  budget: string;
  setRate: (text: string) => void;
  setBudget: (text: string) => void;
  draftsRef: RefObject<RateDrafts>;
  /** 旅行の保存済みの値（今の基準通貨の単位）の欄の文字列 */
  saved: { rate: string; budget: string };
  /** 保存済みの値から作れる、新しい組の自動の値（通信しない） */
  storedValueForHome: (home: CurrencyCode) => Promise<FxCreateValue | null>;
}) {
  const { trip, savedHome, autoTrip, currency, rate, budget, setRate, setBudget, draftsRef, saved, storedValueForHome } = input;
  const [visible, setVisible] = useState(false);
  const [picked, setPicked] = useState<CurrencyCode | null>(null);
  const [auto, setAuto] = useState<AutoState>({ status: 'none' });
  const [before, setBefore] = useState<Snapshot | null>(null);
  const genRef = useRef(0);

  useEffect(() => {
    let alive = true;
    loadDefaultHome(editedTripExists)
      .then((h) => {
        if (alive) setVisible(shouldShowHomeChooser(h.source));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  /** 選んだ状態を捨てる（欄の文字はそのまま：書けた後に使う） */
  function commit() {
    genRef.current += 1;
    setPicked(null);
    setAuto({ status: 'none' });
    setBefore(null);
  }

  /** 保存済みの基準通貨へ戻す（欄の文字も、選ぶ前へ戻す） */
  function revert() {
    if (before !== null && trip !== null) {
      // 写しは選ぶ前の基準通貨の単位。その後に旅行の基準通貨が変わっていたら（書けた後の読み直し）、写しは使わず保存済みの値を出す
      const source = before.home === savedHome ? before : { currency: trip.base_currency, rate: saved.rate, drafts: initialRateDrafts(trip.base_currency, saved.rate), budget: saved.budget };
      draftsRef.current = source.drafts;
      setRate(rateTextOnCurrencyChange({ drafts: source.drafts, from: source.currency, to: currency, currentText: source.rate }).text);
      setBudget(source.budget);
    }
    commit();
  }

  function pick(code: CurrencyCode) {
    if (code === (picked ?? savedHome)) return;
    if (code === savedHome) {
      revert();
      return;
    }
    if (before === null) setBefore({ home: savedHome, currency, rate, drafts: { ...draftsRef.current }, budget });
    draftsRef.current = {};
    setRate('');
    setBudget('');
    setPicked(code);
    genRef.current += 1;
    const gen = genRef.current;
    // 値の組は（旅行の今の現地通貨・新しい基準通貨）。国内になる時は値が要らない
    if (!autoTrip || trip === null || trip.base_currency === code) {
      setAuto({ status: 'none' });
      return;
    }
    setAuto({ status: 'loading', home: code });
    void storedValueForHome(code).then((value) => {
      if (genRef.current !== gen) return;
      // 「作る画面」で初めから選んだ状態にする値と同じ物だけ（目安の中・7日以内）。確認が要る値は黙って使わない
      const usable = pickedFromValue(value, false);
      setAuto(usable !== null && usable.useAuto ? { status: 'value', picked: usable } : { status: 'none' });
    });
  }

  /** 保存の直前に、出していた値の組と古さをもう一度見る */
  function take(): HomeChangeTake {
    if (auto.status !== 'value' || trip === null || picked === null) return { kind: 'manual' };
    const taken = takeForCreate(auto.picked, trip.base_currency, picked, new Date());
    if (taken.kind === 'auto') return taken;
    setAuto({ status: 'none' });
    return { kind: 'stop' };
  }

  const budgetTyped = before !== null && !['', '0'].includes(before.budget.trim());

  return {
    visible,
    /** 選び直した基準通貨（保存済みのままなら null） */
    picked,
    autoPending: auto.status === 'loading',
    /** 自動のまま書く値の説明（手入力にする時は null） */
    autoLines: auto.status === 'value' ? (describePicked(auto.picked, new Date()) as FxText[]) : null,
    /** 前の単位の予算があった：新しい単位の額を入れるまで保存させない */
    budgetRequired: picked !== null && ((trip?.budget_jpy ?? 0) > 0 || budgetTyped),
    /** 自動の旅行で、新しい組の値が使えない（手入力を求めている） */
    manualNeeded: picked !== null && autoTrip && auto.status === 'none' && currency !== picked,
    pick,
    revert,
    commit,
    take,
  };
}
