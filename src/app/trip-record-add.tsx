import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { CategorySelector } from '@/components/domain';
import { PhotoChangeSheet } from '@/components/domain/PhotoChangeSheet';
import { FitPhoto } from '@/components/fit-photo';
import { NumberInputError } from '@/components/number-input-error';
import { PhotoModal } from '@/components/photo-modal';
import { ThemedText } from '@/components/themed-text';
import { PrimaryButton } from '@/components/ui';
import type { CategoryId } from '@/config/categories';
import { CURRENCIES } from '@/constants/currencies';
import { useAmountInputGuard } from '@/hooks/use-amount-input-guard';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useTripRecordAdd } from '@/hooks/use-trip-record-add';
import { useUnsavedScreen } from '@/hooks/use-unsaved-screen';
import { useT } from '@/i18n';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { showCameraDeniedAlert } from '@/lib/camera-denied-alert';
import { confirmDiscard } from '@/lib/discard-confirm';
import { color, radius, shadow } from '@/theme/tokens';
import { acceptAmountTextChange, formatNumberForInput } from '@/utils/decimal-input';
import { amountKeyboard, formatHomeAmount, formatManualRate } from '@/utils/format';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';
import { formatTripPeriod } from '@/utils/trip-period-core';
import {
  ADD_FAILED_TITLE_KEY,
  addAmountDecimals,
  addOutcomeMessageKey,
  hasAddDraft,
  recordDateParts,
  stepRecordDate,
  type AddRatePlan,
  type AddTrip,
} from '@/utils/trip-record-add-core';

/**
 * 記録の追加（H-X25 5-B・B6）：終了した旅行へ、手入力で記録を1件足す（旅行の記録の画面から開く）。**旅行の「終了」を解かない・使用中の旅行を選ばない**。
 * 旅行は経路の引数 `tripId` だけで決める（引数が無い・形が違う・行が無い・読めないは「旅行が見つかりません」。使用中の旅行へ落とさない）。
 * 出す・出さない（Pro 以上で終了した旅行だけ）・記録日の範囲・使うレート・欄の検査・断られた時の文は、すべて `utils/trip-record-add-core.ts`。保存は `hooks/use-trip-record-add.ts` の
 * `saveHistoryEntryToTrip`（B5）だけ：旅行の行・為替・使用中の旅行・設定へは何も書かない。
 * 記録日は「その旅行の期間の中の日」だけ選べる（既定は旅行の終了日）。時刻は聞かない：保存した時の端末の時刻のまま（H-X18。一覧の時刻は「選んだ日＋保存した時刻」になる）。
 * レートは、旅行のレートが使える時（手動・国内・使える自動）はそれを使う。使えない時（自動の値が古い等）だけ、**この記録だけの**レートを入れる（旅行の設定は変わらない）。
 * Web では使えない（`trip-record-add.web.tsx` が案内を出す。D8）。
 */
export default function TripRecordAddScreen() {
  const params = useLocalSearchParams<{ tripId?: string | string[] }>();
  const add = useTripRecordAdd(params.tripId);
  const t = useT();
  const [round, setRound] = useState(0);

  if (add.gate.kind === 'loading') return <View style={styles.screen} />;
  if (add.gate.kind === 'notFound' || add.gate.kind === 'notAllowed') {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>
          {add.gate.kind === 'notFound' ? t('tripEdit.notFound') : t('tripRecordAdd.notAllowed')}
        </ThemedText>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.missingBtn}>
          <ThemedText style={styles.missingBtnText}>{t('common.back')}</ThemedText>
        </Pressable>
      </View>
    );
  }
  if (add.plan === null) return <View style={styles.screen} />;
  // 旅行・経路の引数が変わったらフォームを作り直す（別の旅行へ下書きを持ち越さない）。外からのリンクで「破棄」した時も作り直す
  return <AddForm key={`${add.gate.trip.id}:${round}`} add={add} trip={add.gate.trip} plan={add.plan} onDiscard={() => setRound((n) => n + 1)} />;
}

type AddHook = ReturnType<typeof useTripRecordAdd>;

function AddForm({ add, trip, plan, onDiscard }: { add: AddHook; trip: AddTrip; plan: AddRatePlan; onDiscard: () => void }) {
  const t = useT();
  const rateLabels = useRateLabels();
  const decimalSeparator = deviceDecimalSeparator();
  const home = plan.resolved.basis.home;
  const domestic = plan.kind === 'domestic';

  const [amountText, setAmountText] = useState('');
  // 開いた時の欄の値（入力したまま戻る時の確認が、何か変えたかを比べる基準）
  const [initialRateText] = useState(() =>
    plan.kind === 'perRecord' && plan.initial !== null ? formatNumberForInput(plan.initial.rate, decimalSeparator) : '',
  );
  const [initialDate] = useState(add.defaultDate ?? '');
  const [rateText, setRateText] = useState(initialRateText);
  const [memo, setMemo] = useState('');
  const [category, setCategory] = useState<CategoryId | null>(null);
  const [isPurchased, setIsPurchased] = useState(false);
  const [date, setDate] = useState(initialDate);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [showPhotoSheet, setShowPhotoSheet] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  // 写真の下書きfile（このフォームが作った物）。保存できなかったまま画面を閉じたら消す
  const createdFilesRef = useRef<string[]>([]);
  const savedRef = useRef(false);
  // 保存できた後・「破棄して移動」を選んだ後は、戻る時の確認を出さない
  const allowLeaveRef = useRef(false);
  // この画面から離れた印：保存の途中に離れた時、保存が終わっても「戻る」を重ねない（離れるのを許した時に立て、画面が閉じる時にも立てる）
  const leftRef = useRef(false);
  // この画面の保存が実行中の印（同期）。`add.saving` は state で、再描画の前に2回押されると古い値のまま通ってしまう。押した瞬間に立て、保存が終わったら（成功・失敗・実行中・例外のどれでも）戻す
  const saveRunningRef = useRef(false);
  const navigation = useNavigation();
  const discardUnsavedPhoto = useDiscardUnsavedPhoto();

  const amountDecimals = addAmountDecimals(trip, plan);
  const keyboard = amountKeyboard(domestic, home, trip.base_currency);
  const amountGuard = useAmountInputGuard(amountText, { decimalSeparator, maxFractionDigits: amountDecimals });
  const evaluation = add.evaluate({ amountText, rateText, memo, category, isPurchased, date, decimalSeparator });
  const canSave = evaluation !== null && evaluation.input !== null && !add.saving;
  // 入力したまま戻ると捨てられる内容があるか（開いた時の状態と比べる。判断は核）
  const hasDraft = hasAddDraft({ fields: { amountText, rateText, memo, category, isPurchased, date }, photoUri, initial: { rateText: initialRateText, date: initialDate } });
  const parts = recordDateParts(date);
  const dateLabel =
    parts === null
      ? date
      : t('date.yearMonthDayWeekday', { year: parts.year, month: parts.month, day: parts.day, weekday: t(WEEKDAY_SHORT_KEYS[parts.weekday]) });
  const prevDate = date === '' ? date : stepRecordDate(date, -1, add.range);
  const nextDate = date === '' ? date : stepRecordDate(date, 1, add.range);
  const period = formatTripPeriod(trip.started_at, trip.ended_at, t);

  // 片付けの関数は ref に持つ：DB の接続の物が替わると関数も替わるので、閉じる時の効果の依存に入れると、画面に出している下書きが消える（H-X67）
  const discardRef = useRef(discardUnsavedPhoto);
  useEffect(() => {
    discardRef.current = discardUnsavedPhoto;
  }, [discardUnsavedPhoto]);

  /** 下書きの写真fileを消す。保存が例外でも記録は入っていることがあるので、どの記録も使っていない物だけ（H-X67）。消せなくても例外は出ない */
  const removeCreatedFiles = useCallback(async () => {
    const files = createdFilesRef.current;
    createdFilesRef.current = [];
    for (const uri of files) await discardRef.current(uri);
  }, []);

  useEffect(() => {
    return () => {
      if (!savedRef.current) void removeCreatedFiles();
    };
  }, [removeCreatedFiles]);

  // 離れた印の持ち方：画面が出た時に戻し（開発の効果の再実行で立ったままにしない）、閉じる時に立てる
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
    };
  }, []);

  /*
   * ヘッダー戻る・スワイプバック・Android の戻るで、入力したまま離れる時の確認（`item-edit` の `beforeRemove` に倣う。文も同じ `itemEdit.alert.discard.*`）。
   * - 保存できた後（`allowLeaveRef`）・何も入力していない時（`hasDraft` が偽）は確認しない
   * - 保存の途中は確認なしで素通しにする：保存の呼び出しが返らない時にも画面から出られるようにする（戻るを止めない）。保存は止まらず続くので、終わった時には画面が無いことがある。
   *   その時は `leftRef`（離れるのを許した時・画面が閉じる時に立てる。閉じるアニメーションの間はまだ閉じていないので、閉じた時だけでは足りない）を見て、`handleSave` が
   *   戻らない（`router.back()`・`router.replace()` をしない＝二重に戻って前の画面まで閉じない）・保存されなかった下書きの写真はその場で消す。
   *   hook の `setSaving`・再読み込みの `setResult` は、閉じた画面の後に呼ばれても React 19 では何も起きない（警告も出ない）。この画面の state は保存の後に触らない
   * - 保存が始まった直後で聞き手がまだ付け直されていない短い間に確認が出て「破棄して移動」を選んだ時も、同じく離れた印を立てる
   * - 「破棄して移動」で離れると、下書きの写真は画面を閉じる時の後片付け（上）が消す
   * この画面は旅行の記録（ルートの Stack）の上に載り、下タブは見えない。外からのリンクは `beforeRemove` を通らないので、下で別に登録する
   */
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (allowLeaveRef.current) return;
      if (add.saving) {
        leftRef.current = true;
        return;
      }
      if (!hasDraft) return;
      e.preventDefault();
      // リンクの確認と 2 枚にしない。戻る時は画面が閉じるので、入力は戻さない
      confirmDiscard(
        t,
        () => {
          allowLeaveRef.current = true;
          leftRef.current = true;
          navigation.dispatch(e.data.action);
        },
        { discard: () => {} },
      );
    });
    return unsubscribe;
  }, [navigation, hasDraft, add.saving, t]);

  // 外からのリンクの確認。保存の途中のリンクは、聞かずに捨てる。保存できた後のフォームは数えない（`settleUnsaved`）
  const settleUnsaved = useUnsavedScreen(hasDraft, { holding: () => saveRunningRef.current, discard: onDiscard });

  // 入力がある間・保存の途中は、スワイプバックを無効にする（ジェスチャが始まると JS 側から止められない場合があるため、確認の出るヘッダー戻る・Android の戻るへ寄せる。item-edit と同じ。保存の途中も、この2つなら確認なしで離れられる）
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !(hasDraft || add.saving) });
  }, [navigation, hasDraft, add.saving]);

  /** 撮った・選んだ写真を、アプリの管理下へ写して下書きにする（保存するまで DB は変えない）。前の下書きは消す */
  async function adoptDraftPhoto(uri: string) {
    const photosDir = `${FileSystem.documentDirectory}photos/`;
    await FileSystem.makeDirectoryAsync(photosDir, { intermediates: true });
    const destUri = `${photosDir}${Date.now()}.jpg`;
    await FileSystem.copyAsync({ from: uri, to: destUri });
    // 写しを待つ間に保存が始まった・画面が閉じた時は採らない（保存の写真は前のままで、閉じた後は台帳を片付ける人がいない）
    if (saveRunningRef.current || savedRef.current || leftRef.current) {
      await discardUnsavedPhoto(destUri);
      return;
    }
    // 先に台帳と表示を替える：古い方の片付けは DB を読むので、待つ間の「保存」が古い写真を使わないように
    const previous = createdFilesRef.current;
    createdFilesRef.current = [destUri];
    setPhotoUri(destUri);
    for (const old of previous) await discardUnsavedPhoto(old);
  }

  // 写真の3つの入口は同期の印も見る：描き直す前は、前の描画の関数（`add.saving` が古い値）が動く
  async function pickPhoto() {
    if (add.saving || saveRunningRef.current) return;
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (picked.canceled || !picked.assets[0]) return;
    await adoptDraftPhoto(picked.assets[0].uri);
  }

  async function takePhoto() {
    if (add.saving || saveRunningRef.current) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showCameraDeniedAlert(t, perm.canAskAgain);
      return;
    }
    const picked = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (picked.canceled || !picked.assets[0]) return;
    await adoptDraftPhoto(picked.assets[0].uri);
  }

  async function deletePhoto() {
    if (add.saving || saveRunningRef.current) return;
    setPhotoUri(null);
    await removeCreatedFiles();
  }

  /**
   * 保存ボタンの入口。この画面の保存が実行中なら何もしない（同期の印 `saveRunningRef`。再描画の前の2回押しで、2回目が hook の実行中〈busy〉になり「保存しませんでした」と誤って出るのを防ぐ）。
   * 印は保存を待つ前に立て、終わったら（例外でも）戻す。保存の中身は `saveRecord`
   */
  async function handleSave() {
    if (saveRunningRef.current) return;
    saveRunningRef.current = true;
    try {
      await saveRecord();
    } finally {
      saveRunningRef.current = false;
    }
  }

  async function saveRecord() {
    if (evaluation === null || evaluation.input === null || add.saving) return;
    Keyboard.dismiss();
    // 描いた時の state でなく台帳から（保存していない間、台帳の1枚が今の下書き）：選び直し・削除の直後、描き直す前に古い「保存」が動いても、今の下書きを保存する（H-X67）
    const photo = createdFilesRef.current[0] ?? null;
    const input = photo !== null ? { ...evaluation.input, imageUri: photo } : evaluation.input;
    // 保存の途中で画面を閉じても、保存される記録の写真を消さない：保存を待つ前に、写真を下書きの台帳から外す（待つ間に閉じると、後片付けが台帳の写真を消してしまう）
    createdFilesRef.current = [];
    const outcome = await add.save(input);
    if (outcome.kind === 'saved') {
      // 保存できた写真は記録が使うので、閉じる時に消さない
      // フォームが残る事がある（上に画面が載った）ので、未保存の印はここで下ろす
      settleUnsaved();
      savedRef.current = true;
      allowLeaveRef.current = true;
      // 保存の途中で画面から離れていた時は、もう戻らない（戻ると、離れた先の画面まで閉じる）。記録は入っている
      if (leftRef.current) return;
      if (router.canGoBack()) router.back();
      else router.replace({ pathname: '/trip-records', params: { id: String(trip.id) } });
      return;
    }
    // 保存されなかった（実行中・断り・失敗）：写真はまだ下書き。台帳へ戻す（画面を閉じる時に消す）
    createdFilesRef.current = photo !== null ? [photo] : [];
    // 保存の途中で画面から離れた後なら、画面を閉じる時の後片付けは済んでいるので、今消す（前に保存できていた時＝保存した記録が使う写真は消さない）
    if (leftRef.current && !savedRef.current) void removeCreatedFiles();
    // 実行中（別の保存が終わっていない）も知らせる（黙って次の保存が効かないままにしない）。ただし、この画面が保存を終えた後の2回目（閉じるまでの連打）は、記録が入っているので知らせない
    if (outcome.kind === 'busy' && savedRef.current) return;
    // 離れた後でも、保存されなかったことは知らせる（黙って記録が入らないままにしない）
    const key = addOutcomeMessageKey(outcome);
    Alert.alert(t(ADD_FAILED_TITLE_KEY), key !== null ? t(key) : t('converter.alert.saveFailed.body'), [{ text: t('common.ok') }]);
  }

  const homeIsJpy = normalizeHomeCurrency(home) === 'JPY';
  const amountSuffix = domestic ? (homeIsJpy ? t('itemEdit.amountSuffix.jpy') : home) : `${CURRENCIES[trip.base_currency].symbol} ${trip.base_currency}`;

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.formGroup}>
          <View style={styles.tripCard}>
            <ThemedText style={styles.tripName} numberOfLines={1}>{trip.name}</ThemedText>
            {period !== null && <ThemedText style={styles.tripPeriod}>{period}</ThemedText>}
            <ThemedText style={styles.intro}>{t('tripRecordAdd.intro')}</ThemedText>
          </View>

          {/* 記録日：旅行の期間の中だけ（既定は旅行の終了日）。時刻は保存した時の時刻 */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('tripRecordAdd.date.label')}</ThemedText>
            <View style={styles.dateRow}>
              <Pressable
                onPress={() => setDate(prevDate)}
                disabled={prevDate === date}
                accessibilityRole="button"
                accessibilityLabel={t('tripRecordAdd.date.prev')}
                hitSlop={8}
                style={[styles.dateBtn, prevDate === date && styles.disabled]}>
                <ThemedText style={styles.dateBtnText}>‹</ThemedText>
              </Pressable>
              <ThemedText style={styles.dateText}>{dateLabel}</ThemedText>
              <Pressable
                onPress={() => setDate(nextDate)}
                disabled={nextDate === date}
                accessibilityRole="button"
                accessibilityLabel={t('tripRecordAdd.date.next')}
                hitSlop={8}
                style={[styles.dateBtn, nextDate === date && styles.disabled]}>
                <ThemedText style={styles.dateBtnText}>›</ThemedText>
              </Pressable>
            </View>
            <ThemedText style={styles.hint}>{t('tripRecordAdd.date.note')}</ThemedText>
          </View>

          {/* 写真（任意） */}
          <View style={styles.photoRow}>
            <View style={styles.thumbSlot}>
              {photoUri !== null ? (
                <FitPhoto uri={photoUri} surface="editThumb" saved borderRadius={radius.chip} onPress={() => setPhotoOpen(true)} accessibilityLabel={t('photoTranslation.zoom.a11y')} />
              ) : (
                <View style={styles.thumb}>
                  <View style={styles.thumbPlaceholder}>
                    <ThemedText style={styles.thumbPlaceholderText}>{t('itemEdit.photo.none')}</ThemedText>
                  </View>
                </View>
              )}
            </View>
            <View style={styles.photoTextWrap}>
              <ThemedText style={styles.photoTitle}>{t('itemEdit.photo.title')}</ThemedText>
              <ThemedText style={styles.photoSub}>{t('itemEdit.photo.subtitle')}</ThemedText>
            </View>
            <Pressable
              onPress={() => { if (!add.saving) setShowPhotoSheet(true); }}
              accessibilityRole="button"
              hitSlop={{ top: 6, bottom: 6 }}
              disabled={add.saving}
              style={({ pressed }) => [styles.photoBtn, pressed && styles.pressed, add.saving && styles.disabled]}>
              <ThemedText style={styles.photoBtnText}>{photoUri !== null ? t('itemEdit.photo.change') : t('itemEdit.photo.add')}</ThemedText>
            </Pressable>
          </View>

          {/* 金額 */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{domestic ? t('itemEdit.amount.label') : t('itemEdit.amount.foreign')}</ThemedText>
            <View style={styles.amountRow}>
              <TextInput
                testID="trip-record-add-amount"
                style={styles.amountInput}
                value={amountText}
                accessibilityLabel={domestic ? t('itemEdit.amount.label') : t('itemEdit.amount.foreign')}
                onChangeText={(next) =>
                  setAmountText((prev) =>
                    acceptAmountTextChange(prev, next, { decimalSeparator, maxFractionDigits: amountDecimals }) ? next : prev,
                  )
                }
                placeholder="0"
                placeholderTextColor={color.faint2}
                keyboardType={keyboard.keyboardType}
                inputMode={keyboard.inputMode}
                maxLength={amountGuard.maxLength}
                onSelectionChange={amountGuard.onSelectionChange}
                returnKeyType="done"
                selectTextOnFocus
              />
              <ThemedText style={styles.amountSuffix}>{amountSuffix}</ThemedText>
            </View>
            {evaluation !== null && (
              <NumberInputError result={evaluation.amountParse} text={amountText} integerOnly={keyboard.keyboardType === 'number-pad'} />
            )}
          </View>

          {/* この記録だけのレート（旅行のレートが使えない時だけ。旅行の設定は変わらない） */}
          {plan.kind === 'perRecord' && (
            <View style={styles.field}>
              <ThemedText style={styles.label}>{t('tripRecordAdd.rate.label')}</ThemedText>
              <View style={styles.amountRow}>
                <TextInput
                  testID="trip-record-add-rate"
                  style={styles.amountInput}
                  value={rateText}
                  accessibilityLabel={t('tripRecordAdd.rate.label')}
                  onChangeText={setRateText}
                  placeholder="0"
                  placeholderTextColor={color.faint2}
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  returnKeyType="done"
                  selectTextOnFocus
                />
                <ThemedText style={styles.amountSuffix}>{`${trip.base_currency} → ${home}`}</ThemedText>
              </View>
              {evaluation?.rateParse != null && <NumberInputError result={evaluation.rateParse} text={rateText} />}
              <ThemedText style={styles.hint}>
                {plan.initial !== null
                  ? t('tripRecordAdd.rate.hint.last', {
                      rate: formatManualRate(plan.initial.rate, trip.base_currency, home, rateLabels, 'auto'),
                      date: plan.initial.date,
                    })
                  : t('tripRecordAdd.rate.hint.none')}
              </ThemedText>
            </View>
          )}

          {/* 換算プレビュー */}
          <View style={styles.preview}>
            <ThemedText style={styles.previewLabel}>
              {homeIsJpy ? t('itemEdit.preview.jpy') : `${t('home.convertedLabel', { currency: normalizeHomeCurrency(home) })} ≈`}
            </ThemedText>
            <ThemedText style={styles.previewValue}>
              {evaluation !== null && evaluation.preview !== null ? formatHomeAmount(evaluation.preview, home) : '—'}
            </ThemedText>
          </View>

          {/* メモ */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('itemEdit.memo.label')}</ThemedText>
            <TextInput
              style={styles.memoInput}
              value={memo}
              accessibilityLabel={t('itemEdit.memo.label')}
              onChangeText={setMemo}
              placeholder={t('itemEdit.memo.placeholder')}
              placeholderTextColor={color.faint2}
              maxLength={100}
              returnKeyType="done"
            />
          </View>

          {/* カテゴリー */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('itemEdit.category.label')}</ThemedText>
            <CategorySelector value={category} onChange={setCategory} tinted />
          </View>

          {/* 候補／購入済み */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('itemEdit.status.label')}</ThemedText>
            <View style={styles.toggle}>
              <Pressable style={[styles.toggleBtn, !isPurchased && styles.toggleBtnCandidate]} onPress={() => setIsPurchased(false)} accessibilityRole="button" accessibilityState={{ selected: !isPurchased }}>
                <ThemedText style={[styles.toggleText, !isPurchased && styles.toggleTextCandidate]}>{t('converter.status.candidate')}</ThemedText>
              </Pressable>
              <Pressable style={[styles.toggleBtn, isPurchased && styles.toggleBtnPurchased]} onPress={() => setIsPurchased(true)} accessibilityRole="button" accessibilityState={{ selected: isPurchased }}>
                <ThemedText style={[styles.toggleText, isPurchased && styles.toggleTextPurchased]}>{t('converter.status.purchased')}</ThemedText>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <PrimaryButton
          title={add.saving ? t('itemEdit.save.saving') : t('itemEdit.save.action')}
          onPress={() => { void handleSave(); }}
          disabled={!canSave}
          loading={add.saving}
        />
      </View>

      <PhotoModal uri={photoOpen ? photoUri : null} onClose={() => setPhotoOpen(false)} />
      <PhotoChangeSheet
        visible={showPhotoSheet}
        onClose={() => setShowPhotoSheet(false)}
        hasPhoto={photoUri !== null}
        onTakePhoto={() => { void takePhoto(); }}
        onPickLibrary={() => { void pickPhoto(); }}
        onDelete={() => { void deletePhoto(); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  missingText: { fontSize: 15, fontWeight: '600', color: color.muted, textAlign: 'center', lineHeight: 22 },
  missingBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.button, borderWidth: 1.5, borderColor: color.inputBorder },
  missingBtnText: { fontSize: 15, fontWeight: '700', color: color.body },
  scrollView: { flex: 1 },
  scroll: { padding: 18, paddingBottom: 8, maxWidth: 480, width: '100%', alignSelf: 'center' },
  formGroup: { gap: 14 },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line2,
    backgroundColor: color.bgScreen,
  },
  tripCard: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 14, gap: 4, ...shadow.card },
  tripName: { fontSize: 16, fontWeight: '700', color: color.text },
  tripPeriod: { fontSize: 12.5, fontWeight: '500', color: color.muted, fontVariant: ['tabular-nums'] },
  intro: { fontSize: 12, fontWeight: '500', color: color.muted, lineHeight: 18, marginTop: 4 },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: color.body },
  hint: { fontSize: 12, fontWeight: '500', color: color.muted, lineHeight: 17 },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  dateBtn: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  dateBtnText: { fontSize: 26, fontWeight: '600', color: color.body },
  dateText: { fontSize: 16, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    padding: 14,
    ...shadow.card,
  },
  thumb: { width: 72, height: 72, borderRadius: radius.chip, overflow: 'hidden', backgroundColor: color.line2 },
  thumbSlot: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  thumbPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  thumbPlaceholderText: { fontSize: 11, fontWeight: '600', color: color.faint2 },
  photoTextWrap: { flex: 1, gap: 2 },
  photoTitle: { fontSize: 14, fontWeight: '700', color: color.text },
  photoSub: { fontSize: 11.5, fontWeight: '500', color: color.muted },
  photoBtn: { borderRadius: radius.chip, borderWidth: 1.5, borderColor: color.inputBorder, paddingHorizontal: 12, paddingVertical: 8 },
  photoBtnText: { fontSize: 12.5, fontWeight: '700', color: color.body },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingHorizontal: 16,
  },
  amountInput: { flex: 1, fontSize: 24, fontWeight: '700', color: color.text, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  amountSuffix: { fontSize: 14, fontWeight: '600', color: color.muted },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: color.primarySoft,
    borderRadius: radius.chip,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  previewLabel: { fontSize: 13, fontWeight: '600', color: color.primaryDark },
  previewValue: { fontSize: 20, fontWeight: '700', color: color.primaryDark, fontVariant: ['tabular-nums'] },
  memoInput: {
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: color.text,
  },
  toggle: { flexDirection: 'row', borderRadius: radius.chip, borderWidth: 1.5, borderColor: color.inputBorder, overflow: 'hidden' },
  toggleBtn: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  toggleBtnCandidate: { backgroundColor: color.candidateSoft },
  toggleBtnPurchased: { backgroundColor: color.primarySoft },
  toggleText: { fontSize: 14, fontWeight: '700', color: color.muted },
  toggleTextCandidate: { color: color.candidateTextOnSoft },
  toggleTextPurchased: { color: color.purchasedText, fontWeight: '800' },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.4 },
});
