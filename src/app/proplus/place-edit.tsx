/**
 * 場所の追加・編集・削除と、記録（買い物候補・購入済み）との紐付け。
 * 座標は「地図を長押しして選ぶ」（2026-12-02）・「現在地を入れる」（端末GPS）・手入力（折りたたみ・任意）。地図の検索結果・地名は保存しない。
 * - 地図で選んだ座標は `coordSource: 'manual'`（利用者が選んだ値。値の種類は増やさない＝保存の JSON・DB v8 の下書きに波及させない）
 * - 買い物マップの長押しから来た時は `lat`・`lng`、記録の詳細の「場所を登録」から来た時は `linkHistoryId`・`tripId` を受け取る
 * - 保存は「追加」「保存」を押した時だけ（長押しだけでは保存しない）
 * - 地図のリンク（PP-09-B）：入力欄か公式の貼り付けボタンで受ける（開いただけではクリップボードを読まない）。保存へ渡すのは欄を変えた時だけ（`placeFormInput`）。閲覧のみでは「地図で開く」だけ
 *
 * 状態の決め・下書き・保存の入力は `lib/proplus/places-screen-core.ts`・`places-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下・
 * 「前面にある時だけ戻る」は `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数（メモ・リマインダー・添付と同じ型）。
 * この画面は描くだけで、`access` は案内の部品へ渡すだけ・`apply` の結果（`.ok`）は読まない（静的テストで固定）。
 * - 消えた場所の id を開くと「見つかりません」（追加フォームにしない）。他の旅行の場所を開いた時は、その旅行の名前を出す
 * - 追加は、**開いた時の旅行**（記録の詳細から来た時は、その記録の旅行）へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）
 * - 一覧（買い物マップ）を経ずに直接開かれた時（記録の詳細から）は、保存・削除の後に買い物マップへ置き換える（`useApplyFlow({ fallback: '/proplus/map' })`）。
 *   買い物マップから開いた時は今までどおり戻る
 * - H-X25 5-B：入口の引数 `tripId`（新しい場所だけ。記録の詳細から来た時はその記録の旅行）は、**場所を追加する旅行の1つの引数**で、核の `parseRouteTripId` で厳密に読む
 *   （終了した旅行でもよい。使用中の旅行・「終了」は変えない）。形が違う・消えた旅行は「旅行が見つかりません」（使用中の旅行へも、旅行なしの場所へも落とさない＝D11）。
 *   使用中と違う旅行へ追加する時は、上に「旅行『…』を開いています」。旅行の行は読むだけ（`useOpenedTrip`）。旅行が無くても場所を追加できるのは、引数が無い時だけ
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { FeatureCard } from '@/components/domain/FeatureHead';
import { MapCanvas } from '@/components/proplus/map-canvas';
import { MapLinkPasteButton } from '@/components/proplus/map-link-paste-button';
import { AccessNotice, Chip, Notice, pp, ProPlusError, Row } from '@/components/proplus/proplus-ui';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useOpenMapLink } from '@/hooks/use-open-map-link';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { usePlaceLocation } from '@/hooks/use-place-location';
import { useContractLapsed, useNoContract, useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useTripRecords } from '@/hooks/use-trip-records';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { notAddedShown } from '@/lib/proplus/draft-notice-core';
import { editOtherTripNotice, EDIT_WRITE_NOTICE_KEYS, reloadedDraft, type EditWriteNotice } from '@/lib/proplus/edit-screen-common-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin, type OpenedTripBanner,
} from '@/lib/proplus/opened-trip-core';
import { buildRemovePlaceOp, buildSavePlaceOp, buildToggleLinkOp } from '@/lib/proplus/places-ops-core';
import {
  applyPlaceDraftPatch, applyPlaceReloadPatch, blurredLinkPatch, chosenCoord, clearedLinkPatch, coordNoteKey, linkRecordOf, livePlaceById, manualCoordPatch, openPlaceDraft, parsePlaceEntryParams, pickedCoordPatch,
  pastedLinkPatch, placeDraftPin, placeFormControls, placeLinkedHistoryIds, placeLinkView, placeOtherPins, resolvePlaceEdit, buildPlaceRecordsView,
  type PlaceDraft,
  samePlaceDraft, samePlaceSaved,
} from '@/lib/proplus/places-screen-core';
import { placeForRecord } from '@/lib/proplus/places-core';
import { placeEventsSection } from '@/lib/proplus/schedule-nav-core';
import { createTapGate, internalHref } from '@/lib/proplus/screen-flow-core';
import { useTripStore } from '@/stores/trip-store';
import { featureColor } from '@/theme/tokens';
import { formatHomeAmount } from '@/utils/format';
import { formatEventTimeLocal } from '@/utils/locale-date-core';

const KEYBOARD_BAR_ID = 'proplus-place-edit';
const HEADING = { color: featureColor.map.onSoft };

/** 貼り付けを受けた時刻（ボタンが項目ごとに続けて呼ぶ分を、1 回の押しとして扱うため） */
function receivedAt(): number {
  return Date.now();
}

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function PlaceEditScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const params = useLocalSearchParams<{ id?: string; lat?: string; lng?: string; linkHistoryId?: string; tripId?: string | string[] }>();
  const entry = parsePlaceEntryParams(params);
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B。新しい場所だけ・記録の詳細から来た時はその記録の旅行）：追加の旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へも、旅行なしの場所へも落とさない）。旅行の行は読むだけ
  const tripParam = entry.tripParam;
  const route = parseRouteTripId(tripParam);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。起動の直後で未決定なら、最初に決まった旅行。
  // 固定は経路の引数と組で持ち（`OpenedPin`）、開いたままで経路の引数が変わったら固定を捨てて作り直す（`settleOpenedPin`。案内・題は旅行B・保存先は最初の旅行A、にならない）。
  // 保存先 `openedTripId` は、毎回この描画の経路の引数から得た値。フォームの `key` にも同じ鍵を使い、未保存の下書きも捨てる。形は notes-edit.tsx と同じ
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  // 追加の欄に何か入れた時の固定（契約が切れても、入力のあるフォームは畳まない）
  const [typedPin, setTypedPin] = useState<OpenedPin | null>(null);
  // 経路が別の旅行へ替わったら、入力の印も消す（元の経路へ戻っても、空のフォームを出し直さない）
  if (typedPin !== null && typedPin.key !== settledPin.key) setTypedPin(null);
  // 流れ（門・忙しい印・理由・削除中の印）は、フォームを畳む側（この親）が持つ。削除を保存している間は場所が一度「無い」状態になるが、
  // `flow.deleting` を状態の決めへ渡してフォームを畳まず、失敗の理由を残す。戻り先（一覧を経ずに直接開かれた時だけ使う）にも経路の旅行を持たせる
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/map', params: routeTripParams(route) } });
  const state = resolvePlaceEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, openedGate: opened.gate, placeId: entry.id, places: data.places, deleting: flow.deleting,
    keepDraft: typedPin?.key === settledPin.key,
  });
  // 追加のフォームでなくなった（外れた・編集へ替わった）ら、下書きは無いので印も消す
  if (typedPin !== null && !(state.kind === 'form' && state.mode === 'create')) setTypedPin(null);

  switch (state.kind) {
    case 'hidden':
      return null;
    case 'loading':
      return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
    case 'blocked':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} blocked={state.reason} /></ScrollView>;
    case 'upsell':
    case 'denied':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
    case 'writeBlocked':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS[state.notice])}</Notice>
        </ScrollView>
      );
    case 'tripNotFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
        </ScrollView>
      );
    case 'notFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.place.error.notFound')}</Notice>
        </ScrollView>
      );
    case 'form':
      return (
        <PlaceEditForm
          key={`${entry.id ?? 'new'}:${settledPin.key}`}
          placeId={entry.id}
          mode={state.mode}
          tripId={state.tripId}
          activeTripId={activeTripId}
          picked={entry.picked}
          linkHistoryId={entry.linkHistoryId}
          editable={state.editable}
          notice={state.notice}
          banner={opened.banner}
          flow={flow}
          onTyped={(dirty) => setTypedPin(dirty ? settledPin : null)}
        />
      );
  }
}

type FormProps = {
  placeId: string | null;
  mode: 'create' | 'edit';
  /** このフォームの場所の旅行（追加は経路の旅行〈記録の詳細から来た時はその記録の旅行〉?? 開いた時の旅行・編集はその場所自身の旅行。旅行の無い場所は null） */
  tripId: number | null;
  activeTripId: number | null;
  /** 地図で選んだ地点（新しい場所だけ） */
  picked: { lat: number; lng: number } | null;
  /** 紐付ける記録（記録の詳細の「場所を登録」から来た時。新しい場所だけ） */
  linkHistoryId: number | null;
  editable: boolean;
  notice: EditWriteNotice | null;
  /** 経路で開いた旅行の案内（追加の時だけ出す。編集は、その場所自身の旅行の案内〈`editOtherTripNotice`〉） */
  banner: OpenedTripBanner;
  flow: ApplyFlow;
  /** 欄・札で値を入れた */
  onTyped: (dirty: boolean) => void;
};

function PlaceEditForm({ placeId, mode, tripId, activeTripId, picked, linkHistoryId, editable, notice, banner, flow, onTyped }: FormProps) {
  const t = useT();
  const language = useAppLanguage();
  const access = useProPlusAccess();
  const { data, saveUnknown } = useProPlusData();
  const location = usePlaceLocation();
  const openMapLink = useOpenMapLink();

  // 開いた時の値。以後、場所の有無には依らない（削除の保存の間に一度「無い」になる）
  const [draft, setDraft] = useState<PlaceDraft>(() => openPlaceDraft(livePlaceById(data.places, placeId), picked));
  const [pickedOnMap, setPickedOnMap] = useState(picked !== null);
  const [showManual, setShowManual] = useState(false);
  // 「現在地を入れる」の後に地図の表示範囲を作り直す（地図の initialRegion は最初の1回しか効かない）
  const [mapEpoch, setMapEpoch] = useState(0);
  const controls = placeFormControls({ mode, editable, busy: flow.busy });
  // 契約が切れている間は、欄を文字だけにする（質問票 78-5）。下書きはこの部品が持つので、契約が戻れば同じ値のまま書ける
  const lapsed = useContractLapsed();
  const noContract = useNoContract();
  // 追加の途中で残した下書きは、前のデータが無い人（案内だけの権利）にも文字だけで見せる
  const plain = lapsed || (mode === 'create' && noContract);
  // 開いた時の形（地図で選んだ座標を含む）と、いちばん新しい下書き（描き直しを挟まずに入力が続いても、古い下書きと比べない）。現在地を待っている間は、届く座標があるので残す
  const [blank, setBlank] = useState(draft);
  // 何も直していない間にほかで直されたら、描画の中で保存済みの値へそろえる（古い下書きの保存で、後の直しを上書きしない）
  const livePlace = livePlaceById(data.places, placeId);
  const stored = livePlace === null ? null : openPlaceDraft(livePlace, picked);
  const reloaded = reloadedDraft({ mode, editable, busy: flow.busy, original: blank, draft, stored }, samePlaceSaved);
  if (reloaded !== null) {
    setBlank(reloaded);
    setDraft((d) => applyPlaceReloadPatch(d, blank, reloaded));
    // 地図の表示範囲は最初の1回しか効かないので、下書きの座標が動く時は作り直す
    if (draft.lat !== reloaded.lat || draft.lng !== reloaded.lng) setMapEpoch((n) => n + 1);
  }
  const latest = useRef(draft);
  // 待っている現在地の数（2 回押せる）
  const locating = useRef(0);
  // このフォームが載っている間だけ真。畳まれた後に届いた結果で、今のフォームの印を消さない
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const typed = () => { if (mode === 'create' && controls.fieldsEditable) onTyped(locating.current > 0 || !samePlaceDraft(latest.current, blank)); };
  const set = (patch: Partial<PlaceDraft>) => {
    latest.current = applyPlaceDraftPatch(latest.current, patch, controls.fieldsEditable);
    // 欄を離れた・保存を押した時の印だけの変更は、入力に数えない
    if (Object.keys(patch).some((k) => k !== 'linkChecked')) typed();
    setDraft((d) => applyPlaceDraftPatch(d, patch, controls.fieldsEditable));
  };

  // 紐付けの候補：この場所の旅行（新規なら開いた時の旅行）の記録。既存の場所は登録時の旅行のまま。記録の詳細から来た時は、その記録の旅行
  const records = useTripRecords(tripId !== null ? [tripId] : []);
  const linked = placeLinkedHistoryIds(data.links, placeId);
  // 並びは開いた時の紐付きで固定する。続きは押すごとに 1 区切りずつ出す
  const [pinnedLinks] = useState(() => linked);
  const [recordPages, setRecordPages] = useState(1);
  const shownRecords = buildPlaceRecordsView({ access, records, linked, pinned: pinnedLinks, pages: recordPages });
  const linkRecord = linkRecordOf(records, linkHistoryId);
  // 他の旅行の場所を開いた時（id で直接）は、その旅行の名前を出す（終了した〈アーカイブ済み〉旅行でも名前を出す。旅行が消えていて名前を引けない時は名前なしの案内）
  const otherTrip = editOtherTripNotice({
    formTripId: mode === 'edit' ? tripId : null, activeTripId, trips: useAllTripNames(mode === 'edit' && tripId !== null && tripId !== activeTripId).trips,
  });
  // 経路で旅行を開いた追加の画面（記録の詳細から来た時を含む）は、上の案内（「旅行『…』を開いています」）を出す。編集は上の案内（その場所自身の旅行）
  const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;

  // 地図：今の座標（入力の文字列から読めた時だけ）と、同じ旅行のほかの場所（位置の目安）
  const chosen = chosenCoord(draft);
  const otherPins = placeOtherPins(data.places, placeId, tripId);
  const coordNote = coordNoteKey({ chosen: chosen !== null, pickedOnMap, coordSource: draft.coordSource, editable: controls.fieldsEditable });
  // 地図のリンク：保存済みの値は文字を出さず、種類の名前だけ。入力欄は空から始まる（クリップボードは読まない）
  const storedLink = livePlaceById(data.places, placeId)?.mapUrl;
  const link = placeLinkView(draft, storedLink);
  // この場所の予定（場所自身の旅行の予定だけ〈終了した旅行の場所でも出る。旅行を持たない場所は使用中の旅行〉。件数と日付順の最大 5 件＋「さらに n 件」。0 件なら節を出さない。
  // 場所の旅行が使用中と違う時は、行き先へ tripId を足す。行き先は core が組む）
  const placeEvents = placeEventsSection({ events: data.events, placeId, activeTripId, placeTripId: tripId, t, timeOf: (e) => formatEventTimeLocal(e, t, REGION_FORMAT.clock, language) });

  function pickOnMap(c: { lat: number; lng: number }) {
    set(pickedCoordPatch(c));
    setPickedOnMap(true);
  }

  function fillHere() {
    // 押した時に入力に数える。結果はフォームが畳まれた後に届く事があるので、結果の側は `set`（親へ知らせる）を通さない
    locating.current += 1;
    typed();
    location.locate((outcome) => {
      locating.current -= 1;
      if (outcome.kind === 'found') {
        // 比べる側にも座標が入った事を残す（値は「空でない」事だけを使う）
        latest.current = applyPlaceDraftPatch(latest.current, { coordSource: 'device_gps', lat: String(outcome.lat), lng: String(outcome.lng) }, true);
        setDraft((d) => applyPlaceDraftPatch(d, { lat: outcome.lat.toFixed(6), lng: outcome.lng.toFixed(6), coordSource: 'device_gps' }, controls.fieldsEditable));
        setPickedOnMap(false);
        setMapEpoch((n) => n + 1);
      } else {
        Alert.alert(t(outcome.title), t(outcome.body));
        // 何も打っていなくて、ほかに待つ物も無ければ、残す物は無い
        if (alive.current && locating.current === 0 && samePlaceDraft(latest.current, blank)) onTyped(false);
      }
    });
  }

  function save() {
    if (!controls.saveEnabled) return;
    // 追加は、開いた時の旅行（記録の旅行）が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る）。追加と記録の紐付けは1回の保存で
    flow.run(buildSavePlaceOp({ placeId, tripId, draft, linkHistoryId }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });
    // 地図のリンクの欄の案内は、保存を押した後にも出す
    set({ linkChecked: true });
  }

  function remove() {
    if (placeId === null) return;
    Alert.alert(t('proplus.place.delete.title'), t('proplus.place.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: () => flow.run(buildRemovePlaceOp(placeId), { leaveOnSuccess: true, intent: 'delete' }) },
    ]);
  }

  // 付け替えの確かめは、押しが続けて来ても 1 回だけ出す
  const moveGate = useRef(createTapGate(Date.now));

  /** 記録が今結び付いている、この場所でない場所の名前（どこにも無い・この場所・消えた場所は null） */
  function otherPlaceName(historyId: number): string | null {
    const current = placeForRecord(historyId, data.links, data.places);
    return current === null || current.id === placeId ? null : current.name.trim() || t('proplus.place.record.move.unnamed');
  }

  function recordLabelAt(historyId: number, record: string): string {
    const name = otherPlaceName(historyId);
    return name === null ? record : t('proplus.place.record.labelAt', { record, place: name });
  }

  function toggleLink(historyId: number) {
    if (placeId === null || !controls.toggleLinkEnabled) return;
    const run = () => flow.run(buildToggleLinkOp({ placeId, historyId, linkedIds: linked }));
    const from = linked.has(historyId) ? null : otherPlaceName(historyId);
    if (from === null) {
      run();
      return;
    }
    // 別の場所の記録は、黙って付け替えない（質問票 84-1）
    if (!moveGate.current.tap()) return;
    Alert.alert(t('proplus.place.record.move.title'), t('proplus.place.record.move.body', { place: from }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('proplus.place.record.move.confirm'), onPress: run },
    ]);
  }

  return (
    <>
    <ScrollView
      style={pp.screen}
      contentContainerStyle={pp.content}
      keyboardShouldPersistTaps="handled"
      // キーボードで入力欄・保存のボタンが隠れないように（iOS）。下へ引くとキーボードが閉じる
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive">
      <AccessNotice access={access} />
      {notice !== null && <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS[notice])}</Notice>}
      {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
      {otherTrip !== null && (
        <Notice>{otherTrip.name !== null ? t('proplus.place.edit.otherTrip', { name: otherTrip.name }) : t('proplus.place.edit.otherTripUnknown')}</Notice>
      )}
      {linkRecord && (
        <ThemedText style={pp.muted}>
          {t('proplus.place.linkFromRecord', { memo: linkRecord.memo || t('proplus.place.record.noMemo'), amount: formatHomeAmount(linkRecord.jpy_amount, linkRecord.home_currency) })}
        </ThemedText>
      )}
      {mode === 'create' && notAddedShown({ plain, busy: flow.busy, saveUnknown }) && <Notice>{t('proplus.edit.notAdded')}</Notice>}
      <FeatureCard feature="map" title={t('proplus.place.name.label')}>
        <FormInput plain={plain} accessibilityLabel={t('proplus.place.name.label')} value={draft.name} onChangeText={(v) => set({ name: v })} editable={controls.fieldsEditable} placeholder={t('proplus.place.name.placeholder')} maxLength={60} returnKeyType="done" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      </FeatureCard>
      <FormInput plain={plain} label={t('proplus.place.memo.label')} value={draft.memo} onChangeText={(v) => set({ memo: v })} editable={controls.fieldsEditable} placeholder={t('proplus.place.memo.placeholder')} multiline inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {(controls.fieldsEditable || link.app !== null) && (
        <>
          {controls.fieldsEditable ? (
            <>
              <FormInput plain={plain} label={t('proplus.mapLink.label')} value={draft.linkText ?? ''} accessibilityLabel={t('proplus.mapLink.label')}
                onChangeText={(v) => set({ linkText: v, linkChecked: false, linkNotice: null })}
                // 手で貼った時も、欄を離れたら 1 つのリンクは取り込んで入力欄を空にする（URL の文字を残さない）。打っている途中では畳まない
                onBlur={() => { latest.current = applyPlaceDraftPatch(latest.current, blurredLinkPatch(latest.current), controls.fieldsEditable); setDraft((d) => applyPlaceDraftPatch(d, blurredLinkPatch(d), controls.fieldsEditable)); }}
                multiline autoCapitalize="none" autoCorrect={false} inputAccessoryViewID={KEYBOARD_BAR_ID} />
              <MapLinkPasteButton onPaste={(text) => { const at = receivedAt(); latest.current = applyPlaceDraftPatch(latest.current, pastedLinkPatch(latest.current, text, at, storedLink), controls.fieldsEditable); typed(); setDraft((d) => applyPlaceDraftPatch(d, pastedLinkPatch(d, text, at, storedLink), controls.fieldsEditable)); }} />
            </>
          ) : (
            <ThemedText style={[pp.h2, HEADING]} accessibilityRole="header">{t('proplus.mapLink.label')}</ThemedText>
          )}
          {link.issue !== null && <ProPlusError onAppear>{t(link.issue)}</ProPlusError>}
          {controls.fieldsEditable && draft.linkNotice != null && <ThemedText style={pp.muted}>{t(draft.linkNotice)}</ThemedText>}
          {controls.fieldsEditable && draft.linkNotice === 'proplus.mapLink.pasteKept' && draft.linkBurst?.http === true && <ThemedText style={pp.muted}>{t('proplus.mapLink.http')}</ThemedText>}
          {link.app !== null && <ThemedText>{t(link.app === 'google' ? 'proplus.mapLink.found.google' : 'proplus.mapLink.found.apple')}</ThemedText>}
          {link.openUrl !== null && (
            <GhostButton
              title={t('proplus.mapLink.open')}
              accessibilityLabel={t('proplus.mapLink.open.a11y', { name: draft.name.trim() || t('proplus.map.draft.pin') })}
              tone="primary"
              onPress={() => openMapLink({ mapUrl: link.openUrl })}
            />
          )}
          {controls.fieldsEditable && link.canClear && <GhostButton title={t('proplus.mapLink.clear')} tone="danger" onPress={() => set(clearedLinkPatch(draft, storedLink))} />}
          {controls.fieldsEditable && <ThemedText style={pp.muted}>{t('proplus.mapLink.note.place')}</ThemedText>}
        </>
      )}
      <ThemedText style={[pp.h2, HEADING]} accessibilityRole="header">{t(plain ? 'proplus.place.coord.name' : 'proplus.place.coord.heading')}</ThemedText>
      {/* 地図を長押しして位置を選ぶ（選んだ地点は青いピン）。保存は下の「追加」「保存」を押した時だけ */}
      <MapCanvas
        key={mapEpoch}
        pins={otherPins}
        here={null}
        height={220}
        focus={chosen}
        draftPin={placeDraftPin(chosen, draft.name, t('proplus.map.draft.pin'))}
        onLongPress={controls.fieldsEditable ? pickOnMap : undefined}
      />
      {coordNote !== null && <ThemedText style={pp.muted}>{t(coordNote)}</ThemedText>}
      {controls.showLocationTools && <SecondaryButton title={t('proplus.place.fillHere')} onPress={fillHere} />}
      {/* 緯度・経度の手入力は任意（通常は地図の長押しか現在地）。開いた時だけ出す */}
      {controls.showLocationTools && (
        <GhostButton
          title={showManual ? t('proplus.place.manual.hide') : t('proplus.place.manual.show')}
          tone="primary"
          onPress={() => setShowManual((v) => !v)}
        />
      )}
      {showManual && controls.showLocationTools && (
        <View style={pp.rowButtons}>
          <FormInput plain={plain} label={t('proplus.place.lat.label')} value={draft.lat} onChangeText={(v) => { set(manualCoordPatch('lat', v)); setPickedOnMap(false); }} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
          <FormInput plain={plain} label={t('proplus.place.lng.label')} value={draft.lng} onChangeText={(v) => { set(manualCoordPatch('lng', v)); setPickedOnMap(false); }} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
        </View>
      )}
      {/* 保存・削除・紐付けに失敗した時は、入力を残したまま理由を出す（この部品は削除の保存の間も畳まれない） */}
      <ProPlusError quiet={notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
      {controls.showSave && <PrimaryButton title={t(controls.saveLabel)} onPress={save} loading={flow.busy} disabled={!controls.saveEnabled} />}

      {placeEvents.total > 0 && (
        <>
          <ThemedText style={[pp.h2, HEADING]} accessibilityRole="header">{t('proplus.place.events.title', { count: placeEvents.total })}</ThemedText>
          <View>
            {placeEvents.rows.map((r) => <Row key={r.id} title={r.title} sub={r.sub} onPress={() => router.push(internalHref(r.href))} />)}
          </View>
          {placeEvents.more > 0 && <ThemedText style={pp.muted}>{t('proplus.place.events.more', { count: placeEvents.more })}</ThemedText>}
        </>
      )}

      {controls.showRecords && (
        <>
          <ThemedText style={[pp.h2, HEADING]} accessibilityRole="header">{t('proplus.place.records.heading')}</ThemedText>
          {controls.toggleLinkEnabled && <ThemedText style={pp.muted}>{t('proplus.place.records.help')}</ThemedText>}
          {records.length === 0 ? (
            <ThemedText style={pp.muted}>{t('proplus.place.records.empty')}</ThemedText>
          ) : shownRecords.rows.length === 0 ? (
            // 紐付きが在るのに出せないのは、読む上限（新しい順に 500 件）の外など。「無い」とは言わない
            linked.size > 0 ? null : <ThemedText style={pp.muted}>{t('proplus.map.card.noRecords')}</ThemedText>
          ) : plain ? (
            <View>
              {shownRecords.rows.map((h) => (
                <ThemedText key={h.id}>
                  {t('proplus.place.record.label', {
                    status: h.is_purchased ? t('proplus.place.record.purchased') : t('converter.status.candidate'),
                    memo: h.memo || t('proplus.place.record.noMemo'),
                    amount: formatHomeAmount(h.jpy_amount, h.home_currency),
                  })}
                </ThemedText>
              ))}
            </View>
          ) : (
            <View style={pp.chips}>
              {shownRecords.rows.map((h) => (
                <Chip
                  key={h.id}
                  label={recordLabelAt(h.id, t('proplus.place.record.label', {
                    status: h.is_purchased ? t('proplus.place.record.purchased') : t('converter.status.candidate'),
                    memo: h.memo || t('proplus.place.record.noMemo'),
                    amount: formatHomeAmount(h.jpy_amount, h.home_currency),
                  }))}
                  selected={linked.has(h.id)}
                  onPress={() => toggleLink(h.id)}
                  disabled={!controls.toggleLinkEnabled}
                />
              ))}
            </View>
          )}
          {shownRecords.more > 0 && <GhostButton title={t('proplus.place.events.more', { count: shownRecords.more })} tone="primary" onPress={() => setRecordPages((n) => n + 1)} />}
          {controls.showDelete && <GhostButton title={t('proplus.place.delete.button')} tone="danger" disabled={!controls.deleteEnabled} onPress={remove} />}
        </>
      )}
    </ScrollView>
    <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
