/**
 * H-X25 5-B（B6）：終了した旅行へ、手入力で記録を1件足す画面（`app/trip-record-add.tsx`）の核（純粋関数。React・expo・DB・辞書の値に依らない。`node --test` で検証）。
 *
 * 終了した旅行でも、Pro・Pro+ は「終了」を解かず、その旅行へ記録を足せる。**旅行を勝手に選ばない**（使用中の旅行を変えない・旅行の行を書かない）。
 * 保存の流れは `db/queries/history-save-flow.ts` の `saveHistoryEntryToTrip` だけ（呼ぶのは `hooks/use-trip-record-add.ts` の1か所）。この核は、その前後の判断を持つ：
 * 1. **門**（`resolveAddGate`）：経路の `tripId` が正しい旅行（`parseRouteTripId` の `id`）で、旅行が読めて、手入力の追加を出してよい旅行（`trip-records-entry-core.ts` の `canAddRecord`＝Pro 以上で終了した旅行）の時だけ入力の欄を出す。
 *    引数が無い・形が違う・旅行が無いは「旅行が見つかりません」（**使用中の旅行へ落とさない**。この画面は使用中の旅行を知らない）。無料版（D1）・生きている旅行は「ここから追加できません」
 * 2. **記録日**（`recordDateRange`・`defaultRecordDate`・`checkRecordDate`・`stepRecordDate`）：既定は旅行の終了日。選べるのは旅行の期間の中だけ（終了日が無い旅行は今日まで）。
 *    書くのは利用者の決める日だけ（`entry_date`・`YYYY-MM-DD`）。時刻は保存した瞬間の端末の時刻のまま（H-X18）なので、この画面は時分を聞かない
 * 3. **レート**（`planAddRate`・`resolvedWithEnteredRate`）：その旅行の使うレート（`resolveTripRate` の結果＝`resolved`）が使えれば（手動・国内・使える自動）それを使う。
 *    自動の旅行で値が古く使えない（`resolved.rate` が 0）時は、**この記録だけに使うレート**を手入力させる（初期値は旅行の最後の自動の値と日付。別の通貨の組の値は入れない）。
 *    出所は手入力（manual）。**旅行の行は書かない**
 * 4. **欄の検査と保存する値**（`evaluateAddForm`）：金額（通貨の桁・0 より大きい）・レート・記録日を検査し、4つの値と出所は既存の `converterSaveValuesResolved` で作る（INV-12：画面が描画で作った1つの `resolved` から）
 * 5. **断られた時の文**（`addOutcomeMessageKey`）：止めた理由 3 つ（`readOnly`・`unreadable`・`limit`）・旅行が見つからない（`missing`）・基準通貨の食い違い（`changed`）・別の保存が実行中（`busy`）・その他
 *
 * 守ること：この核は、使用中の旅行・store・DB・為替の取得・旅行の行の書き込みを知らない（import しない）。
 */
import type { CategoryId } from '@/config/categories';
import type { CurrencyCode } from '@/constants/currencies';
import { normalizeEntryDate } from '@/db/queries/history-entry-date-core';
import type { HistorySaveToTripInput, HistorySaveToTripResult } from '@/db/queries/history-save-flow';
import { isTripReadOnly } from '@/config/limits';
import type { MessageKey } from '@/i18n';
import { readAutoRate, type ResolvedTripRate, type TripRateInput } from '@/lib/fx/trip-rate-core';
import type { RouteTripId } from '@/lib/proplus/opened-trip-core';
import { isEndedTrip } from '@/lib/proplus/trip-names-core';
import { tripRecordsEntry } from '@/lib/trip-records-entry-core';
import { parseNumberInput, type DecimalSeparator, type NumberInputResult } from '@/utils/decimal-input';
import { amountInputDecimals } from '@/utils/format';
import { converterAmounts, converterSaveValuesResolved, isSavableRate } from '@/utils/save-values-core';

// ─── 旅行の読み込みと門 ─────────────────────────────────────────────────────────

/** 画面が使う旅行の行の欄（`TripRow` の部分。レートを決める欄と、期間・終了の印・名前） */
export type AddTrip = TripRateInput & {
  name: string;
  base_currency: CurrencyCode;
  target_currency: string;
  started_at: string | null;
  ended_at: string | null;
  archived_at: string | null;
};

/** hook が返す旅行の読み込みの状態（`ready` で `trip` が null なら行が無い） */
export type TripLoad = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; trip: AddTrip | null };

/** hook が覚える読み込みの結果：どの旅行 id を読んだ結果か（今の id と違う結果は使わない） */
export type TripLoadResult = { id: number; status: 'ready' | 'failed'; trip: AddTrip | null };

/**
 * hook の読み込みの状態の決め：読む旅行が無ければ `failed`（門が「見つかりません」にする）、結果が今の旅行 id のものでなければ（切り替えた直後・まだ届かない）`loading`、届いていればその結果。
 * 判断は hook に書かず、ここへ置く
 */
export function resolveAddLoad(args: { id: number | null; result: TripLoadResult | null }): TripLoad {
  if (args.id === null) return { status: 'failed' };
  if (args.result === null || args.result.id !== args.id) return { status: 'loading' };
  return args.result.status === 'ready' ? { status: 'ready', trip: args.result.trip } : { status: 'failed' };
}

/** 画面の入口の決め：読み込み中・旅行が見つからない・ここから追加できない・入力の欄を出す */
export type AddGate = { kind: 'loading' } | { kind: 'notFound' } | { kind: 'notAllowed' } | { kind: 'ready'; trip: AddTrip };

/**
 * 画面の入口の決め。経路の引数が `id` でない（無い・形が違う）時は、旅行を読む前から「見つかりません」（**使用中の旅行を使わない**）。
 * 出してよい旅行かは `tripRecordsEntry` の `canAddRecord`（旅行の記録の画面のボタンと同じ判断。Pro 以上で終了した旅行だけ。無料版は常に出さない＝D1）。
 * `canAddRecord` は Pro+ の見え方（`access`）に依らない（B4-2 が固定）ので、見え方は渡さない値（`hidden`）にする。無料版の閲覧のみは、記録対象を知らない第3引数 `null` で判定する
 * （無料版は常に閲覧のみ・Pro は常に偽。無料版は `isPro` が偽で、どのみち出さない）
 */
export function resolveAddGate(args: { route: RouteTripId; load: TripLoad; isPro: boolean }): AddGate {
  if (args.route.kind !== 'id') return { kind: 'notFound' };
  if (args.load.status === 'loading') return { kind: 'loading' };
  if (args.load.status === 'failed' || args.load.trip === null) return { kind: 'notFound' };
  const trip = args.load.trip;
  if (trip.id !== args.route.id) return { kind: 'loading' };
  const readOnly = isTripReadOnly(args.isPro, trip.id, null);
  const entry = tripRecordsEntry({ access: 'hidden', tripId: trip.id, ended: isEndedTrip(trip.archived_at), readOnly, isPro: args.isPro });
  return entry.canAddRecord ? { kind: 'ready', trip } : { kind: 'notAllowed' };
}

// ─── 記録日 ──────────────────────────────────────────────────────────────────────

/** 選べる記録日の範囲（`YYYY-MM-DD`・両端を含む）。`null`＝その側は決まっていない */
export type RecordDateRange = { min: string | null; max: string | null };

/**
 * 選べる記録日の範囲。旅行の期間（開始日〜終了日。`YYYY-MM-DD` として読めるものだけ）の中。
 * - 開始日・終了日がそろう：その期間（終了日は今日より先でもよい）
 * - 終了日が無い（または読めない）：開始日〜今日（開始日が今日より先なら開始日の1日）。開始日も無ければ今日まで（下は決まらない）
 * - 開始日が終了日より後（壊れた期間）：期間を使わない（終了日が無い時と同じ）
 * @param todayKey 端末の今日（`YYYY-MM-DD`）。読めなければ上の側は決まらない
 */
export function recordDateRange(trip: { started_at?: unknown; ended_at?: unknown }, todayKey: string): RecordDateRange {
  let start = normalizeEntryDate(trip.started_at);
  let end = normalizeEntryDate(trip.ended_at);
  if (start !== null && end !== null && start > end) {
    start = null;
    end = null;
  }
  if (end !== null) return { min: start, max: end };
  let max = normalizeEntryDate(todayKey);
  if (max !== null && start !== null && max < start) max = start;
  return { min: start, max };
}

/** 開いた時の記録日：旅行の終了日（終了日が無ければ範囲の上の端＝今日。上も決まらなければ下の端。どれも無ければ null） */
export function defaultRecordDate(trip: { started_at?: unknown; ended_at?: unknown }, todayKey: string): string | null {
  const range = recordDateRange(trip, todayKey);
  return range.max ?? range.min;
}

/** 記録日の検査の結果：書いてよい日（正規の形）・暦に無い／形が違う・期間より前・期間より後 */
export type RecordDateCheck = { ok: true; date: string } | { ok: false; reason: 'invalid' | 'beforeMin' | 'afterMax' };

/** 記録日の検査（形・暦に実在する日・範囲の中）。範囲の両端は含む */
export function checkRecordDate(value: unknown, range: RecordDateRange): RecordDateCheck {
  const date = normalizeEntryDate(value);
  if (date === null) return { ok: false, reason: 'invalid' };
  if (range.min !== null && date < range.min) return { ok: false, reason: 'beforeMin' };
  if (range.max !== null && date > range.max) return { ok: false, reason: 'afterMax' };
  return { ok: true, date };
}

/** `YYYY-MM-DD` の日に `delta` 日を足した日（暦どおり。月・年をまたぐ）。読めない日・年が 1〜9999 を出る時は null */
function shiftDate(date: string, delta: number): string | null {
  const base = normalizeEntryDate(date);
  if (base === null) return null;
  const d = new Date(Date.UTC(2000, 0, 1));
  d.setUTCFullYear(Number(base.slice(0, 4)), Number(base.slice(5, 7)) - 1, Number(base.slice(8, 10)) + delta);
  const next = `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return normalizeEntryDate(next);
}

/** 1日進む（`1`）・戻る（`-1`）。範囲の外へ出る日・読めない日は今の日のまま（期間の外へ動かさない） */
export function stepRecordDate(date: string, delta: 1 | -1, range: RecordDateRange): string {
  const next = shiftDate(date, delta);
  return next !== null && checkRecordDate(next, range).ok ? next : date;
}

/** 日付の部品（画面の表示用：年・月・日・曜日〈日曜が 0〉）。読めない日は null */
export function recordDateParts(date: string): { year: number; month: number; day: number; weekday: number } | null {
  const d = normalizeEntryDate(date);
  if (d === null) return null;
  const year = Number(d.slice(0, 4));
  const month = Number(d.slice(5, 7));
  const day = Number(d.slice(8, 10));
  const probe = new Date(Date.UTC(2000, 0, 1));
  probe.setUTCFullYear(year, month - 1, day);
  return { year, month, day, weekday: probe.getUTCDay() };
}

// ─── レート ──────────────────────────────────────────────────────────────────────

/**
 * この記録に使うレートの決め方：
 * - `domestic`：国内（現地通貨＝基準通貨）。レートは 1・出所なし
 * - `trip`：その旅行の使うレートが使える（手動・使える自動）。旅行の `resolved` をそのまま使う
 * - `perRecord`：旅行のレートが使えない（自動で古い・値が無い・手動でレートが無い）。この記録だけのレートを手入力させる。
 *   `initial`＝旅行の最後の自動の値と日付（自動の旅行で、値が今の通貨の組と同じ時だけ。無ければ null＝空欄）
 */
export type AddRatePlan =
  | { kind: 'domestic'; resolved: ResolvedTripRate }
  | { kind: 'trip'; resolved: ResolvedTripRate }
  | { kind: 'perRecord'; resolved: ResolvedTripRate; initial: { rate: number; date: string } | null };

/**
 * レートの決め方。`resolved` は画面が描画で作った `resolveTripRate` の結果（旅行の行から。保存の時に作り直さない）。
 * `initial` は、自動の旅行で旅行の行に書かれた自動の値が**今の通貨の組（現地・基準）と同じ**時だけ（別の組の値は単位が違うので入れない：INV-22）
 */
export function planAddRate(trip: TripRateInput, resolved: ResolvedTripRate): AddRatePlan {
  if (resolved.mode === 'domestic') return { kind: 'domestic', resolved };
  if (isSavableRate(resolved.rate)) return { kind: 'trip', resolved };
  const stored = resolved.mode === 'auto' ? readAutoRate(trip) : null;
  const initial = stored !== null && stored.local === resolved.basis.local && stored.home === resolved.basis.home ? { rate: stored.rate, date: stored.date } : null;
  return { kind: 'perRecord', resolved, initial };
}

/** 手入力のレートを使う `resolved`（出所は manual・古さは無し）。通貨の組（`basis`）は旅行のまま。旅行の行へは何も書かない */
export function resolvedWithEnteredRate(resolved: ResolvedTripRate, rate: number): ResolvedTripRate {
  return {
    rate,
    provenance: { source: 'manual', date: null, provider: null, fetchedAt: null },
    mode: 'manual',
    staleness: null,
    manualEnteredWhileAuto: false,
    basis: resolved.basis,
  };
}

// ─── 欄の検査と保存する値 ─────────────────────────────────────────────────────────

/** 金額の欄で許す小数の桁（入れる通貨の桁。国内は基準通貨・外貨は旅行の現地通貨。欄の入力の止め方と検査で同じ値を使う） */
export function addAmountDecimals(trip: Pick<AddTrip, 'base_currency'>, plan: AddRatePlan): number {
  return amountInputDecimals(plan.kind === 'domestic', plan.resolved.basis.home, trip.base_currency);
}

/** 画面の欄の値 */
export type AddFormFields = {
  amountText: string;
  /** この記録だけのレートの欄（`perRecord` の時だけ読む） */
  rateText: string;
  memo: string;
  category: CategoryId | null;
  isPurchased: boolean;
  /** 記録日（`YYYY-MM-DD`） */
  date: string;
  decimalSeparator: DecimalSeparator | null;
};

export type AddFormEvaluation = {
  /** 金額の読み取り（欄の下の理由に使う） */
  amountParse: NumberInputResult;
  /** レートの読み取り（`perRecord` の時だけ。それ以外は null） */
  rateParse: NumberInputResult | null;
  dateCheck: RecordDateCheck;
  /** 基準通貨での金額の見込み（換算できない時は null） */
  preview: number | null;
  /** 保存してよい時だけ、`saveHistoryEntryToTrip` に渡す値（写真の `imageUri` は hook が足す）。そうでなければ null */
  input: HistorySaveToTripInput | null;
};

/**
 * 欄を検査して、保存する値を作る。金額は入れる通貨の桁まで（0 より大きい・円など0桁の通貨は丸めて 0 になる値も不可）。レートは `perRecord` の時だけ（0 より大きい）。記録日は範囲の中。
 * 4つの値と出所は `converterSaveValuesResolved`（換算タブと同じ。`resolved` から作る：INV-12）。**保存してよくなければ `input` は null**。
 * `expectedHome`（保存の直前の基準通貨の確認）には、画面が換算に使った基準通貨（`resolved.basis.home`）を渡す
 */
export function evaluateAddForm(args: { trip: AddTrip; plan: AddRatePlan; range: RecordDateRange; fields: AddFormFields }): AddFormEvaluation {
  const { trip, plan, range, fields } = args;
  const domestic = plan.kind === 'domestic';
  const home = plan.resolved.basis.home;
  const amountParse = parseNumberInput(fields.amountText, {
    kind: 'amount',
    decimalSeparator: fields.decimalSeparator,
    maxFractionDigits: addAmountDecimals(trip, plan),
  });
  const amount = amountParse.ok ? amountParse.value : 0;
  let resolved = plan.resolved;
  let rateParse: NumberInputResult | null = null;
  if (plan.kind === 'perRecord') {
    rateParse = parseNumberInput(fields.rateText, { kind: 'rate', decimalSeparator: fields.decimalSeparator });
    if (rateParse.ok && isSavableRate(rateParse.value)) resolved = resolvedWithEnteredRate(plan.resolved, rateParse.value);
  }
  // 換算タブと同じ式（旅行のレートが 0 で予備のレートに落ちない：fallbackRate は渡さない）
  const { effectiveRate, result } = converterAmounts({
    hasTrip: true,
    isJpyMode: domestic,
    tripRate: resolved.rate,
    fallbackRate: undefined,
    amount,
    direction: 'TO_JPY',
    homeCurrency: home,
  });
  const hasRate = domestic || effectiveRate > 0;
  const amountOk = amount > 0 && (!domestic || result > 0) && hasRate && Number.isFinite(result);
  const dateCheck = checkRecordDate(fields.date, range);
  let input: HistorySaveToTripInput | null = null;
  if (amountOk && dateCheck.ok) {
    const values = converterSaveValuesResolved({ resolved, tripCurrency: trip.base_currency, amount, result, effectiveRate });
    if (values !== null) {
      const memo = fields.memo.trim();
      input = {
        currency: values.currency,
        foreignAmount: values.foreignAmount,
        jpyAmount: values.jpyAmount,
        rateUsed: values.rate,
        memo: memo === '' ? undefined : memo,
        isPurchased: fields.isPurchased,
        category: fields.category,
        expectedHome: resolved.basis.home,
        provenance: values.provenance,
        entryDate: dateCheck.date,
      };
    }
  }
  return { amountParse, rateParse, dateCheck, preview: amountOk ? result : null, input };
}

/**
 * 入力したまま戻ると捨てられる内容があるか（画面を開いた時の状態と比べる）。何も入力していない時は戻る時の確認を出さない。
 * 金額・メモ・カテゴリー・購入済み・写真・記録日（開いた時の既定と違う）・この記録だけのレート（開いた時の初期値と違う）のどれかが違えば真。
 * 比べるのは文字そのまま（空白だけのメモも入力と数える：`item-edit` の未保存の判定と同じ厳しさ）
 */
export function hasAddDraft(args: {
  fields: Pick<AddFormFields, 'amountText' | 'rateText' | 'memo' | 'category' | 'isPurchased' | 'date'>;
  photoUri: string | null;
  initial: { rateText: string; date: string };
}): boolean {
  const { fields, photoUri, initial } = args;
  return fields.amountText !== '' || fields.memo !== '' || fields.category !== null || fields.isPurchased || photoUri !== null || fields.date !== initial.date || fields.rateText !== initial.rateText;
}

// ─── 保存の結果と、断られた時の文 ─────────────────────────────────────────────────

/** 保存の結果：保存した・実行中の別の保存があった・流れが止めた（記録は増えていない）・失敗した（記録は増えていない） */
export type AddOutcome =
  | { kind: 'saved' }
  | { kind: 'busy' }
  | { kind: 'refused'; reason: 'readOnly' | 'unreadable' | 'limit' }
  | { kind: 'failed'; reason: 'missing' | 'changed' | 'other' };

/** `saveHistoryEntryToTrip` の返り値を結果へ */
export function outcomeOfSaveResult(result: HistorySaveToTripResult): AddOutcome {
  if (result.blocked) return { kind: 'refused', reason: result.reason };
  return result.busy === true ? { kind: 'busy' } : { kind: 'saved' };
}

/**
 * `saveHistoryEntryToTrip` が投げたものを結果へ。`TripHomeCurrencyChangedError`（`code === 'trip_home_changed'`）は理由（`changed`＝基準通貨の食い違い・`missing`＝旅行が読めない）。
 * クラスを import しない（モジュールをまたいでも `code`・`reason` で見分ける）。それ以外は `other`
 */
export function outcomeOfSaveError(error: unknown): AddOutcome {
  if (typeof error === 'object' && error !== null) {
    const e = error as { code?: unknown; reason?: unknown };
    if (e.code === 'trip_home_changed' && e.reason === 'changed') return { kind: 'failed', reason: 'changed' };
    if (e.code === 'trip_home_changed' && e.reason === 'missing') return { kind: 'failed', reason: 'missing' };
  }
  return { kind: 'failed', reason: 'other' };
}

/** 保存できなかった時の見出し（辞書のキー。既存の「保存できませんでした」） */
export const ADD_FAILED_TITLE_KEY: MessageKey = 'converter.alert.saveFailed.title';

/**
 * 断られた・失敗した・実行中だった時の本文の辞書のキー。保存した（`saved`）時だけ文を出さないので null。
 * 実行中（`busy`）：別の保存がまだ終わっていないため保存しなかった（保存の直列化の印はモジュールに1つ。保存が返らないまま画面を離れると、次の保存が無言で効かなくなるので、知らせる。
 * H-X25 5-B の通しの独立監査 小-1）。**この画面が保存を終えた後の2回目**（閉じるまでの連打）の `busy` は、記録が入っているので画面が知らせない（画面の `handleSave`）。
 * - `readOnly`：終了していて無料版では足せない／`unreadable`：旅行の状態を確かめられなかった／`limit`：件数の上限／`missing`：旅行が見つからない・もう足せない状態／
 *   `changed`：基準通貨の食い違い（既存の文）／`other`：その他（既存の文）
 */
export function addOutcomeMessageKey(outcome: AddOutcome): MessageKey | null {
  if (outcome.kind === 'refused') {
    if (outcome.reason === 'readOnly') return 'tripRecordAdd.blocked.readOnly';
    if (outcome.reason === 'unreadable') return 'tripRecordAdd.blocked.unreadable';
    return 'saveLimit.title';
  }
  if (outcome.kind === 'busy') return 'tripRecordAdd.blocked.busy';
  if (outcome.kind === 'failed') {
    if (outcome.reason === 'missing') return 'tripRecordAdd.blocked.missing';
    if (outcome.reason === 'changed') return 'homeCurrency.saveBlocked';
    return 'converter.alert.saveFailed.body';
  }
  return null;
}

/**
 * 書き込みが成功した**後**の再読み込み。失敗は握って記録だけする（投げない）。
 * 投げると「記録は入っているのに保存失敗の扱い」になり、利用者がもう一度保存して二重に入る
 */
export async function reloadQuietly(reload: () => Promise<void>, warn: (message: string) => void): Promise<void> {
  try {
    await reload();
  } catch {
    warn('[trip-record-add: reload after write failed]');
  }
}
