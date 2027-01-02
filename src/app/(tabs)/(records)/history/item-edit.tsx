import { router, useFocusEffect, useLocalSearchParams, useNavigation, usePathname } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';

import { FitPhoto } from '@/components/fit-photo';
import { PhotoModal } from '@/components/photo-modal';
import { PhotoChangeSheet } from '@/components/domain/PhotoChangeSheet';
import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { CategorySelector } from '@/components/domain';
import { CategoryTile } from '@/components/domain/CategoryTile';
import { normalizeCategoryId, type CategoryId } from '@/config/categories';
import { CURRENCIES } from '@/constants/currencies';
import type { HistoryRow } from '@/db/queries/history';
import { getHistoryById } from '@/db/queries/history';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useHistory } from '@/hooks/use-history';
import { recountUnsaved, useUnsavedScreen } from '@/hooks/use-unsaved-screen';
import { useDeletedTripsStore } from '@/stores/deleted-trips-store';
import { showCameraDeniedAlert } from '@/lib/camera-denied-alert';
import { confirmDiscard } from '@/lib/discard-confirm';
import { categoryColor, color, radius, shadow } from '@/theme/tokens';
import { initialAmountText, previewHomeAmount, resolveEditedAmount } from '@/utils/edit-amount-core';
import { editHomeContextFor, isDomesticRecord, normalizeHomeCurrency } from '@/utils/home-currency-core';
import { itemExitPathFor } from '@/utils/item-route-core';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { amountInputDecimals, amountKeyboard, formatHomeAmount, formatManualRate } from '@/utils/format';
import { useT } from '@/i18n';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { acceptAmountTextChange, localizeNumberText, parseEditAmountText } from '@/utils/decimal-input';
import { useAmountInputGuard } from '@/hooks/use-amount-input-guard';
import { NumberInputError, numberInputErrorMessage } from '@/components/number-input-error';

/**
 * 金額欄の入力を、全体を検査して読む（H-GX10・`utils/decimal-input.ts` の `parseEditAmountText`）。
 * 小数の桁（記録の通貨の桁）は、欄を元の文字列から変えた時だけ検査する（2026-12-02）。触っていない保存済みの値
 * （桁を超えて保存された過去の記録〈例 12.345 USD〉）で、メモ・状態の保存を止めない（金額は「変更なし」で書き換えない）
 */
function parseEditAmount(amount: string, originalAmount: string, maxFractionDigits: number) {
  return parseEditAmountText(amount, deviceDecimalSeparator(), amount === originalAmount ? undefined : maxFractionDigits);
}

/** 記録の金額欄に入れる通貨の桁（国内の記録は基準通貨、外貨の記録は記録の通貨） */
function editAmountDecimals(item: HistoryRow): number {
  return amountInputDecimals(isDomesticRecord(item), item.home_currency, item.currency);
}

export default function ItemEditScreen() {
  const t = useT();
  const rateLabels = useRateLabels();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id != null ? parseInt(params.id, 10) : NaN;
  // 今の記録の番号（写真を選んでいる間に、同じ画面が別の記録へ替わる事がある）
  const recordIdRef = useRef(params.id);
  useEffect(() => {
    recordIdRef.current = params.id;
  }, [params.id]);
  const { history, reload, updateAmount, updateMemo, togglePurchased, updateImageUri, updateCategory, removeEntry } = useHistory();
  const navigation = useNavigation();
  // 戻れない時（直接開いた等）の戻り先。履歴・カレンダーどちらのStackでも、そのタブの一覧へ戻す
  const pathname = usePathname();
  const db = useSQLiteContext();
  /**
   * activeTrip外の旅行の記録用fallback。`item-detail.tsx`と同じ理由・同じ規律
   * （見つからなかった時だけの単発クエリ、historyの変化に追随して再評価）。
   * カレンダーの記録詳細から「編集する」で来た場合にここが必要になる
   * （詳細側だけfallbackしても編集側が無ければ「表示だけ拾えたが編集が壊れる」半端な修正になるため）。
   */
  const [fallbackItem, setFallbackItem] = useState<HistoryRow | null>(null);
  // 取得済みidを覚えておき、`history`の参照が変わる（reload毎）たびに再クエリしない
  // （見つからなかった場合もnullを結果として記録済み扱いにし、無駄な再取得を防ぐ）。
  const fetchedFallbackIdRef = useRef<number | null>(null);

  // React Compiler のメモ化で古いクロージャにならないよう ref 経由で参照
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [isPurchased, setIsPurchased] = useState(false);
  /** 選択中カテゴリー。`null`は未分類（同じチップをもう一度押すと未分類へ戻せる） */
  const [category, setCategory] = useState<CategoryId | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [showPhotoSheet, setShowPhotoSheet] = useState(false);
  const initedRef = useRef<number | null>(null);
  // 読み込み時点の値（未保存変更の判定基準）。amount/memo/isPurchasedの初期化と同時に確定する。
  const originalAmountRef = useRef('');
  // 描画で使う元の金額の文字列（ref は描画中に読まない。小数の桁の検査を「欄を触った時だけ」にするため・2026-12-02）
  const [originalAmountText, setOriginalAmountText] = useState('');
  const originalMemoRef = useRef('');
  const originalIsPurchasedRef = useRef<boolean>(false);
  /**
   * 読み込み時点のカテゴリー（カテゴリー版の未保存判定の基準）。amount等の基準はrefだが、
   * こちらは`originalPhotoUri`と同じ理由でstateで持つ（refをレンダー中に読むとReactの規約違反になる）。
   */
  const [originalCategory, setOriginalCategory] = useState<CategoryId | null>(null);
  /**
   * 写真も金額・メモと同じ「保存するまで下書き」に揃える。**画面が表示する写真の正はこれ**で、
   * `item.image_uri`（＝DBの確定値）ではない。DBへ書くのは`handleSave`だけ。
   */
  const [draftPhotoUri, setDraftPhotoUri] = useState<string | null>(null);
  /**
   * 下書きの写真の同期の値。保存はこちらから決める：選び直し・削除・破棄の直後、描き直す前に古い「保存」が動いても、今の下書きを保存する（H-X67）。
   * 2つは必ず `setDraftPhoto` で一緒に替える
   */
  const draftPhotoRef = useRef<string | null>(null);
  const setDraftPhoto = useCallback((uri: string | null) => {
    draftPhotoRef.current = uri;
    setDraftPhotoUri(uri);
  }, []);
  /**
   * 読み込み時点の写真（写真版の未保存判定の基準）。amount等の基準はrefだが、こちらは
   * レンダー中の比較に使うためstateで持つ（refをレンダー中に読むとReactの規約違反になる）。
   */
  const [originalPhotoUri, setOriginalPhotoUri] = useState<string | null>(null);
  /**
   * この編集セッション中に作成した、**まだDBから参照されていない**写真file。
   * 破棄・撮り直し・アンマウント時に削除してよい。保存済みのoriginalは決してここへ入れない
   * （入れると「保存する前に元画像が消える」という今回直した不具合そのものに戻る）。
   * 保存成功時は「未保存」ではなくなるので、削除せず台帳から外すだけにする。
   */
  const createdFilesRef = useRef<string[]>([]);
  /** この画面が閉じた印：閉じた後に終わった写し・書き込みの写真は、その場で片付ける */
  const closedRef = useRef(false);
  const discardUnsavedPhoto = useDiscardUnsavedPhoto();
  /** 保存・記録削除・破棄確定など、こちらが意図した離脱では未保存ガードを通さない */
  const allowLeaveRef = useRef(false);
  /**
   * 保存処理中（DB確定〜旧写真削除〜画面を離れるまで）。
   * この間は写真の変更・破棄によるcleanupを走らせない（DBが新URIへ確定した直後に、
   * 下書き台帳経由でその写真fileを消してしまう競合を防ぐ）。refで即時判定、stateでボタンを止める。
   */
  const savingRef = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  /** 記録の削除の途中（外からのリンクを通さない。通すと、削除が終わった後の「戻る」が、移った先の書きかけを閉じる） */
  const deletingRef = useRef(false);
  /** 下書きを戻した回数（写真を選ぶ・写す間に「破棄」された時は、その写真を採らない） */
  const discardCountRef = useRef(0);
  /** 最新の「未保存の変更あり」。フォーカス時の下書きの作り直しを、編集中には行わないための判定 */
  const hasUnsavedChangesRef = useRef(false);
  /** フォーカスで記録を読み直した後、次に届いた記録で下書きを作り直す印（未保存の変更が無い時だけ） */
  const refreshDraftOnNextItemRef = useRef(false);
  // ScrollView自体の表示可能高さとcontentContainerの実測高さを比較し、
  // 本当に収まっている時だけscrollEnabledをfalseにする（item-detailと同じ実測ベースの方式）。
  const [scrollAreaHeight, setScrollAreaHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  // キーボード表示中は実測上「収まっている」判定でも、入力欄を見せるためスクロールを許可する。
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const canScroll = contentHeight > scrollAreaHeight + 1 || keyboardVisible;

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      // 破棄して他タブへ移動した後にこの画面へ戻ってきた場合、画面は生き残っている。
      // ガードの素通し許可を持ち越さない（持ち越すと以後の未保存変更が警告されなくなる）。
      allowLeaveRef.current = false;
      // fallbackの「取得済み」印もフォーカスごとに外し、他旅行の記録を最新で読み直す（item-detailと同じ）
      fetchedFallbackIdRef.current = null;
      // 読み直した記録で下書きを作り直す（未保存の変更が無い時だけ。判定は下の初期化effect）。
      // この画面は履歴・カレンダー・旅行の記録の各Stackに同時に載り得るため、別のStackで同じ記録を
      // 保存してから戻ると古い値の下書きのまま残り、そこで保存すると金額・メモが古い値へ戻っていた
      refreshDraftOnNextItemRef.current = true;
      // 離れている間に保存が失敗して残った下書きを、下タブがまた聞くようにする（保存の途中は、結果が出るまで数えない）
      if (!savingRef.current) recountUnsaved();
      reload();
    }, [reload]),
  );

  useEffect(() => {
    // activeTrip内で見つかる通常経路では取得不要（`??`のショートサーキットでfallbackItemは
    // 使われないため、古い値が残っていても実害はなく、明示的にリセットする必要もない）。
    if (Number.isNaN(id) || history.some((r) => r.id === id)) return;
    // 同じidを既に取得済み（結果がnullだった場合を含む）なら、`history`の参照が
    // reload毎に変わっても再クエリしない（取得済み印はフォーカス時に外す）。
    if (fetchedFallbackIdRef.current === id) return;
    fetchedFallbackIdRef.current = id;
    let cancelled = false;
    void getHistoryById(db, id).then((row) => {
      if (!cancelled) setFallbackItem(row);
    });
    return () => {
      cancelled = true;
      // 完了前に取り消した場合は「取得済み」印を残さない
      if (fetchedFallbackIdRef.current === id) fetchedFallbackIdRef.current = null;
    };
  }, [id, history, db]);

  const deletedTripIds = useDeletedTripsStore((s) => s.ids);
  const found = history.find((r) => r.id === id) ?? fallbackItem ?? undefined;
  /** 下書きを作った記録の旅行。読み直しで記録が一覧から消えた後も、旅行が消えたと分かるように持つ */
  const [draftTripId, setDraftTripId] = useState<number | null>(null);
  const shownTripId = found ? found.trip_id : draftTripId;
  // 完全削除した旅行の記録は「見つかりません」にする（下書きを持ち続けて保存すると、写真だけが残るため。設計書 §6-1）
  const tripGone = shownTripId != null && deletedTripIds.has(shownTripId);
  const item = tripGone ? undefined : found;
  // 桁の上限に達した時は端末側で入力を止める（iOS のちらつき防止・2026-12-02）。早期 return より前で呼ぶ
  const amountGuard = useAmountInputGuard(amount, { decimalSeparator: deviceDecimalSeparator(), maxFractionDigits: item ? editAmountDecimals(item) : 0 });

  useEffect(() => {
    if (!item) return;
    const refresh =
      refreshDraftOnNextItemRef.current && !savingRef.current && !hasUnsavedChangesRef.current;
    if (initedRef.current !== item.id || refresh) {
      initedRef.current = item.id;
      // 別の記録を読み込んだら、前の記録の「破棄」の素通しを持ち越さない
      allowLeaveRef.current = false;
      setDraftTripId(item.trip_id);
      refreshDraftOnNextItemRef.current = false;
      // JPYは整数円で表示・編集する（一覧の`formatJpy`と同じ`Math.round`）。DBに小数JPYが残っている既存記録でも
      // 欄には丸めた値を出し、金額を触らなければ`resolveEditedAmount`が同値と判定してDBの値は書き換えない。
      // 式は `utils/edit-amount-core.ts` の `initialAmountText`（基準通貨が円の記録は今の式のまま・GX-06 段階 c・SF3）
      // 端末の小数点で書く（読み戻すと同じ値。小数点が分からない間は今の文字列のまま・db-guardian S1）
      const initialAmount = localizeNumberText(
        initialAmountText({
          currency: item.currency,
          foreignAmount: item.foreign_amount,
          jpyAmount: item.jpy_amount,
          home: editHomeContextFor(item),
        }),
        deviceDecimalSeparator(),
      );
      const initialMemo = item.memo ?? '';
      const initialIsPurchased = (item.is_purchased ?? 0) === 1;
      const initialPhotoUri = item.image_uri ?? null;
      // 未知の値（将来カテゴリーを減らした場合の残骸）はnull＝未分類へ寄せる
      const initialCategory = normalizeCategoryId(item.category);
      setAmount(initialAmount);
      setMemo(initialMemo);
      setIsPurchased(initialIsPurchased);
      setCategory(initialCategory);
      setDraftPhoto(initialPhotoUri);
      originalAmountRef.current = initialAmount;
      setOriginalAmountText(initialAmount);
      originalMemoRef.current = initialMemo;
      originalIsPurchasedRef.current = initialIsPurchased;
      setOriginalCategory(initialCategory);
      setOriginalPhotoUri(initialPhotoUri);
      createdFilesRef.current = [];
    }
  }, [item, setDraftPhoto]);

  // 金額・メモ・カテゴリー・ステータス・写真のいずれかが読み込み時点と異なれば「未保存の変更あり」。
  // 写真も他項目と同じ「初期値との比較」で判定する（専用フラグは持たない）。そのため
  // 元と同じ状態へ戻せば自然にfalseへ戻る。
  // 下タブ移動の確認Alert判定に使うstoreへ同期し、画面を離れる時は必ず解除する。
  // 旅行が消えた記録の下書きは、守る物が無い（戻る時に確認を出さない）
  const hasUnsavedChanges =
    !tripGone &&
    (amount !== originalAmountRef.current ||
      memo !== originalMemoRef.current ||
      isPurchased !== originalIsPurchasedRef.current ||
      category !== originalCategory ||
      draftPhotoUri !== originalPhotoUri);

  // 依存の配列を使わない：保存の後は、React が 1 回描いて捨てる事があり、その時に依存だけが進むと、効果が走らないまま古い値が残る
  useEffect(() => {
    // 新しい書きかけが出たら、前の「破棄」の素通しは終わり（同じ画面を使い回すリンク等では、フォーカスが動かない）
    if (hasUnsavedChanges && !hasUnsavedChangesRef.current) allowLeaveRef.current = false;
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  });

  // 片付けの関数は ref に持つ：DB の接続の物が替わると関数も替わるので、閉じる時の効果の依存に入れると、画面に出している下書きが消える（H-X67）
  const discardRef = useRef(discardUnsavedPhoto);
  useEffect(() => {
    discardRef.current = discardUnsavedPhoto;
  }, [discardUnsavedPhoto]);

  /**
   * 未保存の下書きfileだけを削除する。保存済みのoriginalは`createdFilesRef`に入らないため対象外。
   * 書き込みが例外でも記録は入っていることがあるので、どの記録も使っていない物だけ消す（H-X67）。例外は出ない。
   */
  const cleanupCreatedFiles = useCallback(async () => {
    const files = createdFilesRef.current;
    createdFilesRef.current = [];
    for (const uri of files) await discardRef.current(uri);
  }, []);

  /**
   * 編集内容を読み込み時点へ戻す。DBには何も書いていないので「戻す」対象はstateと未保存fileだけ。
   * 下タブ移動では画面がアンマウントされないため、明示的に戻さないと破棄したはずの値が残る。
   */
  const discardDraft = useCallback(() => {
    // 保存処理中は下書きcleanupを走らせない（DB確定済みの新写真を消す競合を防ぐ）
    if (savingRef.current) return;
    discardCountRef.current += 1;
    setAmount(originalAmountRef.current);
    setMemo(originalMemoRef.current);
    setIsPurchased(originalIsPurchasedRef.current);
    // カテゴリーも読み込み時点へ戻す（戻さないと破棄したはずの選択が残り、後の保存で確定してしまう）
    setCategory(originalCategory);
    setDraftPhoto(originalPhotoUri);
    void cleanupCreatedFiles();
  }, [cleanupCreatedFiles, originalCategory, originalPhotoUri, setDraftPhoto]);

  // 下タブと外からのリンクの確認（`lib/discard-confirm.ts`）が読む。あちらはこの画面のstateを知らないので、戻す処理をここから預ける。
  // この画面は履歴の面・カレンダーの面・旅行の記録（`trip-record-edit`）の各Stackに同時に載り得るため、画面ごとに、閉じるまで登録する
  const settleUnsaved = useUnsavedScreen(hasUnsavedChanges, {
    tab: true,
    holding: () => savingRef.current || deletingRef.current,
    discard: () => {
      allowLeaveRef.current = true;
      discardDraft();
    },
  });

  /*
   * ヘッダー戻る・iOSスワイプバックのガード。tabPress（下タブ）はタブバー押下でしか発火せず、
   * この経路を一切見ていないため、従来は写真に限らず金額・メモの未保存変更も警告なしで捨てられていた。
   *
   * 二重Alertの防止: 下タブ・リンク経由の破棄では上の`discard`が`allowLeaveRef`を立てるので、
   * その後にスタックが畳まれてbeforeRemoveが走っても素通しする（Alertは1回だけ）。
   */
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (allowLeaveRef.current || !hasUnsavedChangesRef.current) return;
      e.preventDefault();
      // 下タブ・リンクと同じ 1 つの確認（出ている間にリンクが来ても 2 枚にしない）。戻る時に捨てるのは、この画面の下書きだけ
      confirmDiscard(t, () => navigation.dispatch(e.data.action), {
        discard: () => {
          allowLeaveRef.current = true;
          discardDraft();
        },
      });
    });
    return unsubscribe;
  }, [navigation, discardDraft, t]);

  // native-stackのスワイプバックは、ジェスチャが始まってしまうとJS側からの中断が効かない場合がある。
  // 未保存の間はジェスチャ自体を無効化し、ヘッダー戻る（＝上のAlertが確実に出る経路）へ寄せる。
  // ここも依存の配列を使わず、前に渡した値と比べる（上と同じ理由）
  const gestureEnabledRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (gestureEnabledRef.current === !hasUnsavedChanges) return;
    gestureEnabledRef.current = !hasUnsavedChanges;
    navigation.setOptions({ gestureEnabled: !hasUnsavedChanges });
  });

  // 画面が消える時、保存されなかった下書きfileを残さない（案A: 離脱時cleanup）。
  // 保存成功時は台帳を空にしてから離れるので、保存した写真がここで消えることはない。
  // 保存処理中のアンマウントでも、書き込み中の写真は`doSave`が書く前に台帳から外しているため消えない。
  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
      void cleanupCreatedFiles();
    };
  }, [cleanupCreatedFiles]);

  // 旅行が消えた時は、まだどの記録も指していない下書きの写真をここで消す
  useEffect(() => {
    if (tripGone && !savingRef.current) void cleanupCreatedFiles();
  }, [tripGone, cleanupCreatedFiles]);

  if (!item) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>{t('itemEdit.notFound')}</ThemedText>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(itemExitPathFor(pathname)))}
          accessibilityRole="button"
          style={styles.missingBtn}>
          <ThemedText style={styles.missingBtnText}>{t('common.back')}</ThemedText>
        </Pressable>
      </View>
    );
  }

  // 無料版で記録対象以外の旅行（終了済み等）の記録も、保存済みの記録の訂正としてここで編集できる
  // （2026-10-20 Human確定）。新しい記録の追加・旅行の再開はこの画面には無い。

  const isForeign = !isDomesticRecord(item);
  // JPYは`resolveEditedAmount`と同じ規則（parseFloat→Math.round）で見せる。保存される値とプレビューを一致させる。
  // 式は `utils/edit-amount-core.ts` の `previewHomeAmount`（基準通貨が円の記録は今の式のまま・GX-06 段階 c・SF3）
  const amountInput = parseEditAmount(amount, originalAmountText, editAmountDecimals(item));
  const previewJpy = previewHomeAmount({
    currency: item.currency,
    text: amountInput.text,
    currentForeignAmount: item.foreign_amount,
    currentJpyAmount: item.jpy_amount,
    rateUsed: item.rate_used,
    home: editHomeContextFor(item),
  });

  /**
   * 撮影・選択した写真を「未保存の下書き」として採用する。
   * ImagePickerが返す一時URIは揮発性なのでapp管理下へcopyするところまでは従来どおりだが、
   * **DBは更新せず、保存済みの元画像fileにも触れない**。
   */
  async function adoptDraftPhoto(uri: string, startId: string | undefined, startDiscards: number) {
    const docsDir = FileSystem.documentDirectory;
    const photosDir = `${docsDir}photos/`;
    await FileSystem.makeDirectoryAsync(photosDir, { intermediates: true });
    const destUri = `${photosDir}${Date.now()}.jpg`;
    await FileSystem.copyAsync({ from: uri, to: destUri });
    // 写しを待つ間に保存が始まった・画面が閉じた時は採らない（保存の写真は前のままで、閉じた後は台帳を片付ける人がいない）。
    // 選ぶ・撮る・写す間にリンクで別の記録へ替わった時（別の記録の下書きに入ってしまう）・「破棄」された時も採らない
    if (savingRef.current || closedRef.current || recordIdRef.current !== startId || discardCountRef.current !== startDiscards) {
      await discardUnsavedPhoto(destUri);
      return;
    }
    // 同じセッションで撮り直した場合（下書きB→C）、もう参照されないBをここで捨てる。保存済みoriginalは台帳に無い。
    // 先に台帳と表示を替える：片付けは DB を読むので、待つ間の「保存」がBを使わないように
    const previous = createdFilesRef.current;
    createdFilesRef.current = [destUri];
    setDraftPhoto(destUri);
    for (const old of previous) await discardUnsavedPhoto(old);
  }

  async function pickAndSet() {
    if (savingRef.current) return;
    const startDiscards = discardCountRef.current;
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (picked.canceled || !picked.assets[0]) return;
    await adoptDraftPhoto(picked.assets[0].uri, params.id, startDiscards);
  }

  async function takePhoto() {
    if (savingRef.current) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showCameraDeniedAlert(t, perm.canAskAgain);
      return;
    }
    const startDiscards = discardCountRef.current;
    const picked = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (picked.canceled || !picked.assets[0]) return;
    await adoptDraftPhoto(picked.assets[0].uri, params.id, startDiscards);
  }

  /** 削除も下書き上だけ。保存済みfileは「保存する」が成功するまで残す */
  async function deletePhoto() {
    if (savingRef.current) return;
    setDraftPhoto(null);
    await cleanupCreatedFiles();
  }

  function handlePhoto() {
    if (Platform.OS === 'web' || !item || savingRef.current) return;
    setShowPhotoSheet(true);
  }

  async function handleSave() {
    if (!item) return;
    if (savingRef.current) return; // 連打防止
    savingRef.current = true;
    setIsSaving(true);
    try {
      await doSave(item);
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  /**
   * 項目ごとに**順番に**DBへ確定し、成功した項目から未保存判定の基準を進める。
   * 旧実装の`Promise.all`＋一括基準更新では、途中の失敗（やreload失敗）で
   * 「DBには書けたのに全体が保存失敗扱い」になり、特に写真は**DBが新URIへ確定済みなのに
   * 下書き台帳に残ったまま破棄・離脱で削除される**経路があった（Codex S2-4）。
   * 写真を最初に確定し、書く前に台帳から外すことでその経路を塞ぐ。
   */
  async function doSave(current: HistoryRow) {
    // 金額は**何も書き込む前に**判定する。旧実装は不正な金額を途中で黙ってスキップし、
    // それでも最後の未保存フラグ解除と`router.back()`は無条件に走っていたため、
    // 「金額欄を空にして保存 → メモ等だけ保存され、金額は旧値のまま画面が閉じる」という
    // ユーザーへ何も伝えない不整合があった。不正ならDBへ一切触らず、画面に留まって知らせる。
    const editAmount = parseEditAmount(amount, originalAmountRef.current, editAmountDecimals(current));
    const amountResolution = resolveEditedAmount({
      currency: current.currency,
      text: editAmount.text,
      currentForeignAmount: current.foreign_amount,
      currentJpyAmount: current.jpy_amount,
      rateUsed: current.rate_used,
      home: editHomeContextFor(current),
    });
    if (!amountResolution.ok) {
      Alert.alert(
        t('itemEdit.alert.amountCheck.title'),
        // 読めない入力（曖昧・不正・負）はその理由。空欄・0 は今までの文
        numberInputErrorMessage(
          editAmount.parsed,
          t,
          amountKeyboard(isDomesticRecord(current), current.home_currency, current.currency).keyboardType === 'number-pad',
        ) ?? t('itemEdit.alert.amountCheck.body'),
        [{ text: t('common.ok') }],
      );
      return;
    }
    const previousPhotoUri = originalPhotoUri;
    // 描いた時の値でなく同期の値から（最初の await より前に取る）
    const draft = draftPhotoRef.current;
    const photoChanged = draft !== previousPhotoUri;
    try {
      // 1) 写真（最優先で確定し、書く前に下書き台帳から外す）
      if (photoChanged) {
        // 書き込みを待つ間に画面が閉じると、片付けが確定前の DB を読んで消してしまうので、先に外す
        const pending = createdFilesRef.current;
        createdFilesRef.current = [];
        try {
          await updateImageUri(current.id, draft);
        } catch (err) {
          createdFilesRef.current = pending;
          if (closedRef.current) void cleanupCreatedFiles();
          throw err;
        }
        setOriginalPhotoUri(draft);
      }
      // 2) 金額（有効性は上で判定済み。変更があった時だけ書く）
      if (amountResolution.changed) {
        await updateAmount(current.id, amountResolution.foreignAmount, amountResolution.jpyAmount);
        originalAmountRef.current = amount;
        setOriginalAmountText(amount);
      }
      // 3) メモ
      await updateMemo(current.id, memo.trim() || null);
      originalMemoRef.current = memo;
      // 4) ステータス
      if (isPurchased !== ((current.is_purchased ?? 0) === 1)) {
        await togglePurchased(current.id, current.is_purchased ?? 0);
      }
      originalIsPurchasedRef.current = isPurchased;
      // 5) カテゴリー（変更があった時だけ書く。他項目と同じ「変わっていなければDBへ触らない」規律）
      if (category !== normalizeCategoryId(current.category)) {
        await updateCategory(current.id, category);
      }
      setOriginalCategory(category);
    } catch (err) {
      // ここへ来るのはDB書き込み自体の失敗だけ（reload失敗はhook側で投げない）。
      // 確定済みの項目は基準を進めてあるので、画面は「残りの項目だけ未保存」の正しい状態になる。
      console.warn('[item-edit save error]', err);
      // 保存の途中に下タブで「破棄」していても、下書きは残っている（保存の途中は戻さない）ので、下タブがまた聞くようにする
      // 前面の時だけ。離れている間に数え直すと、記録のタブを押しても聞かれ、「続ける」では編集画面へ戻れない（戻った時に、上のフォーカスの効果が数え直す）
      if (navigation.isFocused()) recountUnsaved();
      Alert.alert(
        t('itemEdit.alert.saveFailed.title'),
        t('itemEdit.alert.saveFailed.body'),
        [{ text: t('common.ok') }],
      );
      return;
    }
    // **DB確定に成功した後だけ**、参照されなくなった旧写真を消す。
    // 失敗時にここへ来ないことが重要（DBは旧URIのままなのにfileだけ消える状態を作らない）。
    // ほかの記録が同じ写真を指していれば残す（H-X67）
    if (photoChanged && previousPhotoUri) await discardUnsavedPhoto(previousPhotoUri);
    allowLeaveRef.current = true;
    // 画面が残る時の未保存の印は、ここでは下ろさない。保存の途中も欄は打てるので、打ち足した分は未保存のまま残す。
    // 書けた分の印は、この後の描き直しで下りる（`use-unsaved-screen` が、前に登録した値と比べる）
    router.back();
  }

  function handleDelete() {
    if (!item) return;
    Alert.alert(t('itemEdit.alert.delete.title'), t('itemEdit.alert.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          if (savingRef.current) return;
          deletingRef.current = true;
          try {
            // DB削除が成功してから、未保存の下書きfileと保存済みfileの両方を片付ける
            // （逆順だとDB削除失敗時に記録だけ残り写真が消える）
            try {
              await removeEntry(item.id);
            } catch (err) {
              console.warn('[item-edit delete error]', err);
              Alert.alert(t('itemEdit.alert.deleteFailed.title'), t('itemEdit.alert.deleteFailed.body'), [{ text: t('common.ok') }]);
              return;
            }
            allowLeaveRef.current = true;
            // 消した記録の画面に、写し終わった写真を入れない（入ると、戻れない画面でリンクが 1 回聞く）
            discardCountRef.current += 1;
            settleUnsaved();
            if (Platform.OS !== 'web') {
              await cleanupCreatedFiles();
              // ほかの記録が同じ写真を指していれば残す（H-X67）
              if (item.image_uri) await discardUnsavedPhoto(item.image_uri);
            }
            router.back();
          } finally {
            deletingRef.current = false;
          }
        },
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scroll}
        onLayout={(e) => setScrollAreaHeight(e.nativeEvent.layout.height)}
        onContentSizeChange={(_w, h) => setContentHeight(h)}
        scrollEnabled={canScroll}
        bounces={canScroll}
        overScrollMode={canScroll ? 'auto' : 'never'}
        keyboardShouldPersistTaps="handled">
        {/* 入力項目（写真／金額／メモ／ステータス）。項目同士の間隔はformGroup内のgapで管理する。 */}
        <View style={styles.formGroup}>
          {/* 保存写真 */}
          <View style={styles.photoRow}>
            <View style={styles.thumbSlot}>
              {draftPhotoUri ? (
                // 保存済みURIはアプリコンテナ再割当てで無効化しうるため、詳細画面と同じ
                // ResilientPhoto経由（FitPhotoのsaved）で現在のdocumentDirectory基準へ再解決してから表示する。
                // 詳細画面・保存前と同じく、保存写真全体を写真そのものの縦横比の枠で見せる。タップで拡大。
                <FitPhoto
                  uri={draftPhotoUri}
                  surface="editThumb"
                  saved
                  borderRadius={radius.chip}
                  onPress={() => setPhotoOpen(true)}
                  accessibilityLabel={t('photoTranslation.zoom.a11y')}
                />
              ) : (
                <View style={[styles.thumb, { backgroundColor: categoryColor[category ?? 'none'].soft }]}>
                  <CategoryTile category={category} size={36} />
                  <ThemedText style={[styles.thumbPlaceholderText, { color: categoryColor[category ?? 'none'].onSoft }]}>{t('itemEdit.photo.none')}</ThemedText>
                </View>
              )}
            </View>
            <View style={styles.photoTextWrap}>
              <ThemedText style={styles.photoTitle}>{t('itemEdit.photo.title')}</ThemedText>
              <ThemedText style={styles.photoSub}>{t('itemEdit.photo.subtitle')}</ThemedText>
            </View>
            {Platform.OS !== 'web' && (
              <Pressable
                onPress={handlePhoto}
                accessibilityRole="button"
                hitSlop={{ top: 2, bottom: 2 }}
                disabled={isSaving}
                style={({ pressed }) => [styles.photoBtn, pressed && styles.pressed, isSaving && styles.disabled]}>
                <ThemedText style={styles.photoBtnText}>{draftPhotoUri ? t('itemEdit.photo.change') : t('itemEdit.photo.add')}</ThemedText>
              </Pressable>
            )}
          </View>

          {/* 金額 */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{isForeign ? t('itemEdit.amount.foreign') : t('itemEdit.amount.label')}</ThemedText>
            <View style={styles.amountRow}>
              <TextInput
                style={styles.amountInput}
                value={amount}
                accessibilityLabel={isForeign ? t('itemEdit.amount.foreign') : t('itemEdit.amount.label')}
                onChangeText={(next) =>
                  setAmount((prev) =>
                    acceptAmountTextChange(prev, next, { decimalSeparator: deviceDecimalSeparator(), maxFractionDigits: editAmountDecimals(item) })
                      ? next
                      : prev,
                  )
                }
                keyboardType={amountKeyboard(!isForeign, item.home_currency, item.currency).keyboardType}
                maxLength={amountGuard.maxLength}
                onSelectionChange={amountGuard.onSelectionChange}
                returnKeyType="done"
                selectTextOnFocus
              />
              <ThemedText style={styles.amountSuffix}>
                {isForeign ? `${CURRENCIES[item.currency].symbol} ${item.currency}` : normalizeHomeCurrency(item.home_currency) === 'JPY'
                  ? t('itemEdit.amountSuffix.jpy')
                  : item.home_currency}
              </ThemedText>
            </View>
            <NumberInputError
              result={amountInput.parsed}
              text={amount}
              integerOnly={amountKeyboard(!isForeign, item.home_currency, item.currency).keyboardType === 'number-pad'}
            />
          </View>

          {/* 円換算プレビュー */}
          <View style={styles.preview}>
            <ThemedText style={styles.previewLabel}>
              {normalizeHomeCurrency(item.home_currency) === 'JPY'
                ? t('itemEdit.preview.jpy')
                : `${t('home.convertedLabel', { currency: normalizeHomeCurrency(item.home_currency) })} ≈`}
            </ThemedText>
            <ThemedText style={styles.previewValue}>{previewJpy != null ? formatHomeAmount(previewJpy, item.home_currency) : '—'}</ThemedText>
          </View>
          {isForeign && (
            <ThemedText style={styles.rateHint}>
              {item.rate_used > 0 ? t('itemEdit.rateHint.kept', { rate: formatManualRate(item.rate_used, item.currency, item.home_currency, rateLabels) }) : t('itemEdit.rateHint.unset')}
            </ThemedText>
          )}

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

          {/* カテゴリー（無料版でも選択できる。カメラ画面の保存フローと同じ共通部品を使う） */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('itemEdit.category.label')}</ThemedText>
            <CategorySelector value={category} onChange={setCategory} tinted />
          </View>

          {/* ステータス */}
          <View style={styles.field}>
            <ThemedText style={styles.label}>{t('itemEdit.status.label')}</ThemedText>
            <View style={styles.toggle}>
              <Pressable
                style={[styles.toggleBtn, !isPurchased && styles.toggleBtnCandidate]}
                onPress={() => setIsPurchased(false)}
                accessibilityRole="button"
                accessibilityState={{ selected: !isPurchased }}>
                <ThemedText style={[styles.toggleText, !isPurchased && styles.toggleTextCandidate]}>{t('converter.status.candidate')}</ThemedText>
              </Pressable>
              <Pressable
                style={[styles.toggleBtn, isPurchased && styles.toggleBtnPurchased]}
                onPress={() => setIsPurchased(true)}
                accessibilityRole="button"
                accessibilityState={{ selected: isPurchased }}>
                <ThemedText style={[styles.toggleText, isPurchased && styles.toggleTextPurchased]}>{t('converter.status.purchased')}</ThemedText>
              </Pressable>
            </View>
          </View>
        </View>

      </ScrollView>

      {/* 固定フッター：保存 + 削除（ScrollView外に出すことでタブバーinsetの影響を受けない） */}
      <View style={styles.footer}>
        <Pressable
          onPress={handleSave}
          accessibilityRole="button"
          disabled={isSaving}
          style={({ pressed }) => [styles.saveBtn, pressed && styles.pressed, isSaving && styles.disabled]}>
          <ThemedText style={styles.saveBtnText}>{isSaving ? t('itemEdit.save.saving') : t('itemEdit.save.action')}</ThemedText>
        </Pressable>
        <Pressable onPress={handleDelete} accessibilityRole="button" disabled={isSaving} style={styles.deleteLink} hitSlop={{ top: 4, bottom: 15 }}>
          <LineIcon name={{ ios: 'trash', android: 'delete', web: 'delete' }} color={color.danger} size={15} />
          <ThemedText style={styles.deleteLinkText}>{t('itemEdit.deleteLink')}</ThemedText>
        </Pressable>
      </View>

      <PhotoModal uri={photoOpen ? draftPhotoUri : null} onClose={() => setPhotoOpen(false)} />

      <PhotoChangeSheet
        visible={showPhotoSheet}
        onClose={() => setShowPhotoSheet(false)}
        hasPhoto={!!draftPhotoUri}
        onTakePhoto={() => { void takePhoto(); }}
        onPickLibrary={() => { void pickAndSet(); }}
        onDelete={() => { void deletePhoto(); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  missingText: { fontSize: 15, fontWeight: '600', color: color.muted },
  missingBtn: {
    paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.button,
    borderWidth: 1.5, borderColor: color.inputBorder,
  },
  missingBtnText: { fontSize: 15, fontWeight: '700', color: color.body },
  // ScrollView本体にflex:1を与え、screen内の利用可能高さを正しく確定させる。
  scrollView: { flex: 1 },
  scroll: {
    padding: 18,
    paddingBottom: 8,
    maxWidth: 480, width: '100%', alignSelf: 'center',
  },
  // 入力項目同士の間隔（写真／金額／プレビュー／メモ／ステータス）。
  formGroup: { gap: 14 },
  // 保存ボタン＋削除リンクの固定フッター（ScrollView外）。タブバーのbottom inset影響を受けない。
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line2,
    backgroundColor: color.bgScreen,
  },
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
  // 文字が大きい時はアイコンと文字が 72 を超えるので、下へ伸ばす
  thumb: { width: 72, minHeight: 72, borderRadius: radius.chip, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  // サムネの置き場（72×72）。写真は写真の形の枠（FitPhoto）で中央に置き、右の説明文の位置を揃える
  thumbSlot: { width: 72, minHeight: 72, alignItems: 'center', justifyContent: 'center' },
  thumbPlaceholderText: { fontSize: 11, fontWeight: '600', textAlign: 'center' },
  photoTextWrap: { flex: 1, gap: 2 },
  photoTitle: { fontSize: 14, fontWeight: '700', color: color.text },
  photoSub: { fontSize: 11.5, fontWeight: '500', color: color.muted },
  photoBtn: {
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  photoBtnText: { fontSize: 12.5, fontWeight: '700', color: color.body },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: color.body },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingHorizontal: 16,
  },
  amountInput: {
    flex: 1,
    fontSize: 24,
    fontWeight: '700',
    color: color.text,
    paddingVertical: 12,
    fontVariant: ['tabular-nums'],
  },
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
  previewValue: {
    fontSize: 20,
    fontWeight: '700',
    color: color.primaryDark,
    fontVariant: ['tabular-nums'],
  },
  rateHint: { fontSize: 12, fontWeight: '500', color: color.muted, marginTop: -8 },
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
  toggle: {
    flexDirection: 'row',
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    overflow: 'hidden',
  },
  toggleBtn: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  toggleBtnCandidate: { backgroundColor: color.candidateSoft },
  toggleBtnPurchased: { backgroundColor: color.primarySoft },
  toggleText: { fontSize: 14, fontWeight: '700', color: color.muted },
  toggleTextCandidate: { color: color.candidateTextOnSoft },
  toggleTextPurchased: { color: color.purchasedText, fontWeight: '800' },
  saveBtn: {
    minHeight: 52,
    borderRadius: radius.button,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.cta,
  },
  saveBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  deleteLink: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 4 },
  deleteLinkText: { fontSize: 14, fontWeight: '600', color: color.danger, flexShrink: 1 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
});
