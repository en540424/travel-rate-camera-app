import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import type { CurrencyCode } from '@/constants/currencies';
import { CURRENCIES, getRateInputExample } from '@/constants/currencies';
import { popularCurrencyCodes, pushRecentCurrency, requestCurrencyPick } from '@/lib/currency-picker-core';
import { getRecentCurrencies } from '@/lib/currency-recent';
import { useTrips } from '@/hooks/use-trips';
import { useSettingsStore } from '@/stores/settings-store';
import { color, radius, shadow } from '@/theme/tokens';
import { formatJpy } from '@/utils/format';
import { joinSymbolAndAmount } from '@/utils/money-core';
import { deviceDecimalSeparator, parseBudgetInput, parseNumberInput } from '@/utils/decimal-input';
import { rateTextOnCurrencyChange, type RateDrafts } from '@/utils/trip-rate-input-core';
import { hasNumberInputError, NumberInputError } from '@/components/number-input-error';
import { useT } from '@/i18n';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD（ローカル日付。UTC変換によるズレを避けるため手組みする） */
function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function TripCreateScreen() {
  const { activeTrip, createTrip, endCurrentAndCreateTrip, editTrip } = useTrips();
  const t = useT();
  const selectedCurrency = useSettingsStore((s) => s.selectedCurrency);

  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(selectedCurrency);
  const [rate, setRate] = useState('');
  // 通貨ごとのレートの入力欄（通貨を切り替えても前の通貨の数値を新しい通貨のレートとして残さない・2026-12-02）
  const rateDraftsRef = useRef<RateDrafts>({});
  const [budget, setBudget] = useState('');
  const [startDate, setStartDate] = useState(todayStr());
  const [endDate, setEndDate] = useState('');
  const [showTripLimitSheet, setShowTripLimitSheet] = useState(false);
  // 作成処理中。createTrip内の「件数確認→INSERT」を連打で並行させない（refで即時に弾き、stateでボタンを止める）
  const [isCreating, setIsCreating] = useState(false);
  const creatingRef = useRef(false);

  // 最近使った通貨（kv の `currency_recent_v1`）。「よく使う通貨」の並びに使う（既存の7通貨は常に先頭に今の順で並ぶ）
  const [recentCurrencies, setRecentCurrencies] = useState<CurrencyCode[]>([]);
  const cancelPickRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    let alive = true;
    void getRecentCurrencies().then((list) => {
      if (alive) setRecentCurrencies((prev) => (prev.length > 0 ? prev : list));
    });
    return () => {
      alive = false;
      cancelPickRef.current?.();
    };
  }, []);
  const popularCodes = popularCurrencyCodes({
    selected: currency,
    pinned: [activeTrip?.base_currency, activeTrip?.target_currency],
    recent: recentCurrencies,
  });

  const isJpy = currency === 'JPY';
  // 入力の全体を検査して読む（H-GX10：曖昧・不正な入力は保存しない。欄の下に理由を出す）
  const decimalSeparator = deviceDecimalSeparator();
  const rateParse = parseNumberInput(rate, { kind: 'rate', decimalSeparator });
  const rateNum = rateParse.ok ? rateParse.value : NaN;
  const budgetInput = parseBudgetInput(budget, decimalSeparator);
  const budgetParse = budgetInput.parsed;
  // 予算は空欄なら 0（今までどおり）。読めない入力の時は作成・保存できない（黙って 0 や途中の値にしない）
  const budgetOk = budgetInput.ok;
  const canCreate = name.trim() !== '' && (isJpy || rateNum > 0) && budgetOk;

  const previewJpy = !isJpy && rateNum > 0 ? Math.round(10 * rateNum) : null;

  /** 通貨の切り替え：前の通貨の入力を覚え、切り替え先の通貨の入力（無ければ空欄＝入力例）を出す */
  function handleCurrencyChange(code: CurrencyCode) {
    const next = rateTextOnCurrencyChange({ drafts: rateDraftsRef.current, from: currency, to: code, currentText: rate });
    rateDraftsRef.current = next.drafts;
    setCurrency(code);
    setRate(next.text);
  }

  /** 「他の通貨」：検索つきの通貨の選択の画面を開き、選んだ通貨をこの画面の通貨にする（全体の設定の通貨は変えない） */
  function openCurrencyPicker() {
    cancelPickRef.current?.();
    cancelPickRef.current = requestCurrencyPick((code) => {
      setRecentCurrencies((prev) => pushRecentCurrency(prev, code));
      handleCurrencyChange(code);
    });
    router.push({ pathname: '/currency-select', params: { mode: 'pick', current: currency } });
  }

  /** 期間の入力チェック。問題があればAlertを出してnullを返す（保存はしない） */
  function validateDates(): { started_at: string | null; ended_at: string | null } | null {
    const s = startDate.trim();
    const e = endDate.trim();
    if (s !== '' && !DATE_RE.test(s)) {
      Alert.alert(t('trip.form.alert.date.title'), t('trip.form.alert.startDate.format'), [{ text: t('common.ok') }]);
      return null;
    }
    if (e !== '' && !DATE_RE.test(e)) {
      Alert.alert(t('trip.form.alert.date.title'), t('trip.form.alert.endDate.format'), [{ text: t('common.ok') }]);
      return null;
    }
    if (e !== '' && s === '') {
      Alert.alert(t('trip.form.alert.startRequired.title'), t('trip.form.alert.startRequired.body'), [{ text: t('common.ok') }]);
      return null;
    }
    if (s !== '' && e !== '' && e < s) {
      Alert.alert(t('trip.form.alert.endBeforeStart.title'), t('trip.form.alert.endBeforeStart.body'), [{ text: t('common.ok') }]);
      return null;
    }
    return { started_at: s === '' ? null : s, ended_at: e === '' ? null : e };
  }

  /**
   * 旅行を作成する。`endCurrent`がtrueなら、無料版の「記録中の旅行は1件まで」シートで終了を確認した後の経路で、
   * 今の記録中の旅行を終了（アーカイブ）してから作成する（入力した内容はそのまま使う）。
   */
  async function handleCreate(endCurrent = false) {
    if (creatingRef.current) return; // 連打：2回目以降は何もしない
    const nm = name.trim();
    if (!nm) return;
    const cur = currency;
    const r = cur === 'JPY' ? 0 : rateParse.ok ? rateParse.value : 0;
    if (cur !== 'JPY' && r <= 0) return;
    if (!budgetOk) return;
    const bud = budgetInput.value;

    const dates = validateDates();
    if (dates == null) return;

    creatingRef.current = true;
    setIsCreating(true);
    // 保存失敗時に何も表示されない箇所があったため try/catch + Alert を追加（P0-08）。
    // 保存ロジック本体（createTrip/editTrip）は変更しない。
    try {
      const trip = endCurrent
        ? await endCurrentAndCreateTrip(nm, bud, cur, r)
        : await createTrip(nm, bud, cur, r);
      if (trip == null) {
        setShowTripLimitSheet(true);
        return;
      }

      // 開始日 / 終了日 は既存 editTrip で設定（任意・スキーマ変更なし）
      if (dates.started_at != null || dates.ended_at != null) {
        await editTrip(trip.id, { started_at: dates.started_at, ended_at: dates.ended_at });
      }

      router.replace('/trip-created');
    } catch (err) {
      console.warn('[trip-create save error]', err);
      Alert.alert(
        t('trip.alert.saveFailed.title'),
        t('tripCreate.alert.saveFailed.body'),
        [{ text: t('common.ok') }],
      );
    } finally {
      creatingRef.current = false;
      setIsCreating(false);
    }
  }

  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* 旅行名 */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.name.label')}</ThemedText>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder={t('tripCreate.name.placeholder')}
            placeholderTextColor={color.faint2}
          />
        </View>

        {/* 通貨 */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.currency.label')}</ThemedText>
          <View style={styles.chips}>
            {popularCodes.map((code) => {
              const selected = currency === code;
              return (
                <Pressable
                  key={code}
                  style={[styles.chip, styles.chipRow, selected && styles.chipSelected]}
                  onPress={() => handleCurrencyChange(code)}>
                  <CurrencyFlagImage currency={code} size={14} outlined />
                  <ThemedText style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {code}
                  </ThemedText>
                </Pressable>
              );
            })}
            <Pressable style={[styles.chip, styles.chipRow]} onPress={openCurrencyPicker} accessibilityRole="button">
              <ThemedText style={styles.chipText}>{t('currency.picker.more')}</ThemedText>
            </Pressable>
          </View>
        </View>

        {/* 為替レート＋換算プレビュー */}
        {!isJpy && (
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('trip.form.rate.label')}</ThemedText>
            <View style={styles.rateRow}>
              <ThemedText style={styles.ratePrefix}>1 {currency} =</ThemedText>
              <TextInput
                style={styles.rateInput}
                value={rate}
                onChangeText={setRate}
                // 通貨ごとの桁感に合わせた入力例。実勢レートではないため「例」と明示する
                placeholder={t('trip.form.rate.example', { example: getRateInputExample(currency) })}
                placeholderTextColor={color.faint2}
                keyboardType="decimal-pad"
              />
              <ThemedText style={styles.rateSuffix}>{t('trip.form.rate.suffix.jpy')}</ThemedText>
            </View>
            <NumberInputError result={rateParse} text={rate} />
            <View style={styles.preview}>
              <ThemedText style={styles.previewLabel}>{t('trip.form.preview.title')}</ThemedText>
              <ThemedText style={styles.previewValue}>
                {previewJpy != null
                  ? `${joinSymbolAndAmount(CURRENCIES[currency], '10')} = ${formatJpy(previewJpy)}`
                  : t('tripCreate.preview.empty')}
              </ThemedText>
            </View>
          </View>
        )}

        {/* 買い物予算 */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.budget.label')}</ThemedText>
          <View style={styles.budgetRow}>
            <ThemedText style={styles.budgetPrefix}>¥</ThemedText>
            <TextInput
              style={styles.budgetInput}
              value={budget}
              onChangeText={setBudget}
              placeholder="60000"
              placeholderTextColor={color.faint2}
              keyboardType="number-pad"
            />
          </View>
          <NumberInputError result={budgetParse} text={budget} integerOnly />
          <ThemedText style={styles.hint}>{t('tripCreate.hint.budget')}</ThemedText>
        </View>

        {/* 期間（任意） */}
        <View style={styles.field}>
          <ThemedText style={styles.label}>{t('trip.form.period.label')}</ThemedText>
          <View style={styles.dateRow}>
            <TextInput
              style={[styles.input, styles.dateInput]}
              value={startDate}
              onChangeText={setStartDate}
              placeholder={t('trip.form.startDate.placeholder')}
              placeholderTextColor={color.faint2}
              autoCapitalize="none"
            />
            <TextInput
              style={[styles.input, styles.dateInput]}
              value={endDate}
              onChangeText={setEndDate}
              placeholder={t('trip.form.endDate.placeholder')}
              placeholderTextColor={color.faint2}
              autoCapitalize="none"
            />
          </View>
          {endDate.trim() !== '' && (
            <Pressable onPress={() => setEndDate('')} style={styles.clearDateBtn}>
              <ThemedText style={styles.clearDateText}>{t('trip.form.endDate.clear')}</ThemedText>
            </Pressable>
          )}
          <ThemedText style={styles.hint}>{t('tripCreate.hint.endDate')}</ThemedText>
        </View>
      </ScrollView>

      {/* 固定フッター */}
      <View style={styles.footer}>
        <Pressable
          onPress={() => { void handleCreate(); }}
          disabled={!canCreate || isCreating}
          style={({ pressed }) => [
            styles.createBtn,
            (!canCreate || isCreating) && styles.createBtnDisabled,
            pressed && canCreate && !isCreating && styles.pressed,
          ]}>
          <ThemedText style={[styles.createBtnText, (!canCreate || isCreating) && styles.createBtnTextDisabled]}>
            {isCreating ? t('tripCreate.button.creating') : t('tripCreate.button.create')}
          </ThemedText>
        </Pressable>
        {!canCreate && (
          <ThemedText style={styles.footerHint}>
            {/* 読めない入力がある時は「未入力」と言わない（ui 審査 S2） */}
            {(!isJpy && hasNumberInputError(rateParse)) || hasNumberInputError(budgetParse)
              ? t('form.checkInput')
              : t('tripCreate.footer.missing')}
          </ThemedText>
        )}
      </View>
      </KeyboardAvoidingView>

      <TripLimitSheet
        visible={showTripLimitSheet}
        onClose={() => setShowTripLimitSheet(false)}
        onUpgrade={() => { setShowTripLimitSheet(false); router.push('/pro'); }}
        currentTripName={activeTrip?.name}
        onEndCurrent={() => { setShowTripLimitSheet(false); void handleCreate(true); }}
        endCurrentLabel={t('tripCreate.limit.endCurrent')}
        confirmEndLabel={t('tripCreate.limit.confirmEnd')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  flex: { flex: 1 },
  scroll: {
    padding: 18,
    paddingBottom: 40,
    gap: 18,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: color.body },
  input: {
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    color: color.text,
    backgroundColor: color.card,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    backgroundColor: color.card,
  },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipSelected: { borderColor: color.primary, backgroundColor: color.primarySoft },
  chipText: { fontSize: 13, fontWeight: '600', color: color.body },
  chipTextSelected: { color: color.primaryDark, fontWeight: '700' },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    backgroundColor: color.card,
  },
  ratePrefix: { fontSize: 15, fontWeight: '600', color: color.body },
  rateInput: { flex: 1, fontSize: 18, fontWeight: '700', color: color.text, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  rateSuffix: { fontSize: 15, fontWeight: '600', color: color.body },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: color.primarySoft,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  previewLabel: { fontSize: 12.5, fontWeight: '700', color: color.primaryDark },
  previewValue: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: color.primaryDark, fontVariant: ['tabular-nums'] },
  budgetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    borderRadius: radius.chip,
    paddingHorizontal: 14,
    backgroundColor: color.card,
  },
  budgetPrefix: { fontSize: 18, fontWeight: '700', color: color.body },
  budgetInput: { flex: 1, fontSize: 16, fontWeight: '600', color: color.text, paddingVertical: 13, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12, fontWeight: '500', color: color.muted },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateInput: { flex: 1, fontSize: 13 },
  clearDateBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  clearDateText: { fontSize: 12.5, fontWeight: '600', color: color.primaryDark },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line2,
    backgroundColor: color.card,
    gap: 6,
  },
  createBtn: {
    height: 52,
    borderRadius: radius.button,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.cta,
  },
  createBtnDisabled: { backgroundColor: '#EEF1F0', shadowOpacity: 0, elevation: 0 },
  createBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  createBtnTextDisabled: { color: '#A6AEAB' },
  footerHint: { fontSize: 12, fontWeight: '500', color: color.muted, textAlign: 'center' },
  pressed: { opacity: 0.85 },
});
