/**
 * 場所の追加・編集・削除と、記録（買い物候補・購入済み）との紐付け。
 * 座標は「地図を長押しして選ぶ」（2026-12-02）・「現在地を入れる」（端末GPS）・手入力（折りたたみ・任意）。地図の検索結果・地名は保存しない。
 * - 地図で選んだ座標は `coordSource: 'manual'`（利用者が選んだ値。値の種類は増やさない＝保存の JSON・DB v8 の下書きに波及させない）
 * - 買い物マップの長押しから来た時は `lat`・`lng`、記録の詳細の「場所を登録」から来た時は `linkHistoryId`・`tripId` を受け取る
 * - 保存は「追加」「保存」を押した時だけ（長押しだけでは保存しない）
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { MapCanvas } from '@/components/proplus/map-canvas';
import type { MapPin } from '@/components/proplus/map-canvas.types';
import { AccessNotice, Chip, pp } from '@/components/proplus/proplus-ui';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useTripRecords } from '@/hooks/use-trip-records';
import { useT } from '@/i18n';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { getCurrentLocation } from '@/lib/proplus/device-services';
import { hasCoordinate, type CoordSource } from '@/lib/proplus/places-core';
import { coordText, parsePickedCoord } from '@/lib/proplus/proplus-nav-core';
import { proPlusOps } from '@/stores/proplus-store';
import { useTripStore } from '@/stores/trip-store';
import { formatHomeAmount } from '@/utils/format';

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function PlaceEditScreen() {
  const t = useT();
  const { status } = useProPlusData();
  if (status === 'idle' || status === 'loading') return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  return <PlaceEditForm />;
}

const KEYBOARD_BAR_ID = 'proplus-place-edit';

function PlaceEditForm() {
  const t = useT();
  const params = useLocalSearchParams<{ id?: string; lat?: string; lng?: string; linkHistoryId?: string; tripId?: string }>();
  const id = params.id;
  // 新しい場所だけ：地図で選んだ地点・紐付ける記録・その記録の旅行（既存の場所の座標・旅行は上書きしない）
  const picked = id ? null : parsePickedCoord(params.lat, params.lng);
  const linkHistoryId = !id && params.linkHistoryId != null && /^\d+$/.test(params.linkHistoryId) ? Number(params.linkHistoryId) : null;
  const paramTripId = !id && params.tripId != null && /^\d+$/.test(params.tripId) ? Number(params.tripId) : null;
  const access = useProPlusAccess();
  const { data, apply, blockedReason } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const current = id ? data.places.find((p) => p.id === id && p.deletedAt === null) ?? null : null;
  const editable = canEditProPlusData(access) && !blockedReason;

  const [name, setName] = useState(current?.name ?? '');
  const [memo, setMemo] = useState(current?.memo ?? '');
  const [lat, setLat] = useState(current?.lat != null ? String(current.lat) : picked ? coordText(picked.lat) : '');
  const [lng, setLng] = useState(current?.lng != null ? String(current.lng) : picked ? coordText(picked.lng) : '');
  const [coordSource, setCoordSource] = useState<CoordSource | null>(current?.coordSource ?? (picked ? 'manual' : null));
  const [pickedOnMap, setPickedOnMap] = useState(picked != null);
  const [showManual, setShowManual] = useState(false);
  // 「現在地を入れる」の後に地図の表示範囲を作り直す（地図の initialRegion は最初の1回しか効かない）
  const [mapEpoch, setMapEpoch] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // 紐付けの候補：この場所の旅行（新規なら使用中の旅行）の記録
  // 既存の場所は登録時の旅行のまま（旅行の無い場所を、編集で使用中の旅行へ付け替えない）
  // 記録の詳細から来た時は、その記録の旅行（使用中の旅行と違うことがある）
  const tripId = current ? current.tripId : paramTripId ?? activeTrip?.id ?? null;
  const records = useTripRecords(tripId != null ? [tripId] : []);
  const linked = new Set(data.links.filter((l) => l.placeId === current?.id).map((l) => l.historyId));
  const linkRecord = linkHistoryId != null ? records.find((h) => h.id === linkHistoryId) ?? null : null;

  // 地図：今の座標（入力の文字列から読めた時だけ）と、同じ旅行のほかの場所（位置の目安）
  const chosen = parsePickedCoord(lat, lng);
  const otherPins: MapPin[] = data.places
    .filter((p) => p.deletedAt === null && p.id !== current?.id && p.tripId === tripId && hasCoordinate(p))
    .map((p) => ({ id: p.id, lat: p.lat as number, lng: p.lng as number, title: p.name, kind: 'place' }));

  function pickOnMap(c: { lat: number; lng: number }) {
    setLat(coordText(c.lat));
    setLng(coordText(c.lng));
    setCoordSource('manual');
    setPickedOnMap(true);
  }

  async function fillHere() {
    const r = await getCurrentLocation();
    if (r.status === 'ok') {
      setLat(r.lat.toFixed(6));
      setLng(r.lng.toFixed(6));
      setCoordSource('device_gps');
      setPickedOnMap(false);
      setMapEpoch((n) => n + 1);
    } else {
      Alert.alert(r.status === 'denied' ? t('proplus.ui.location.denied.title') : t('proplus.ui.location.failed.title'), t('proplus.place.locationFailed.body'));
    }
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    const input = { name, memo, lat, lng, coordSource: coordSource ?? 'manual', tripId };
    const r = current
      ? await apply((s, c) => proPlusOps.updatePlace(s, current.id, input, c))
      : await apply((s, c) => {
          // 追加と記録の紐付けは1回の保存で（片方だけ残らないように）
          const added = proPlusOps.addPlace(s, input, c);
          if (!added.ok || linkHistoryId == null) return added;
          const link = proPlusOps.setRecordPlace(added.state, linkHistoryId, added.value.id, c);
          return link.ok ? { ok: true as const, state: link.state, value: added.value } : link;
        });
    setSaving(false);
    if (!r.ok) { setErrors(r.errors); return; }
    router.back();
  }

  function remove() {
    if (!current) return;
    Alert.alert(t('proplus.place.delete.title'), t('proplus.place.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'), style: 'destructive', onPress: async () => {
          const r = await apply((s, c) => proPlusOps.deletePlace(s, current.id, c));
          if (r.ok) router.back(); else setErrors(r.errors);
        },
      },
    ]);
  }

  async function toggleLink(historyId: number) {
    if (!current) return;
    const r = await apply((s, c) => proPlusOps.setRecordPlace(s, historyId, linked.has(historyId) ? null : current.id, c));
    if (!r.ok) setErrors(r.errors);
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
      <AccessNotice access={access} blocked={blockedReason} />
      {linkRecord && (
        <ThemedText style={pp.muted}>
          {t('proplus.place.linkFromRecord', { memo: linkRecord.memo || t('proplus.place.record.noMemo'), amount: formatHomeAmount(linkRecord.jpy_amount, linkRecord.home_currency) })}
        </ThemedText>
      )}
      <FormInput label={t('proplus.place.name.label')} value={name} onChangeText={setName} editable={editable} placeholder={t('proplus.place.name.placeholder')} maxLength={60} returnKeyType="done" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      <FormInput label={t('proplus.place.memo.label')} value={memo} onChangeText={setMemo} editable={editable} placeholder={t('proplus.place.memo.placeholder')} multiline inputAccessoryViewID={KEYBOARD_BAR_ID} />
      <ThemedText style={pp.h2}>{t('proplus.place.coord.heading')}</ThemedText>
      {/* 地図を長押しして位置を選ぶ（選んだ地点は青いピン）。保存は下の「追加」「保存」を押した時だけ */}
      <MapCanvas
        key={mapEpoch}
        pins={otherPins}
        here={null}
        height={220}
        focus={chosen}
        draftPin={chosen ? { ...chosen, title: name.trim() || t('proplus.map.draft.pin') } : null}
        onLongPress={editable ? pickOnMap : undefined}
      />
      <ThemedText style={pp.muted}>
        {chosen
          ? pickedOnMap
            ? t('proplus.place.coord.fromMap')
            : coordSource === 'device_gps'
              ? t('proplus.place.coordFromDevice')
              : t('proplus.place.coord.set')
          : editable
            ? t('proplus.place.coord.none')
            : t('proplus.place.coord.noneReadOnly')}
      </ThemedText>
      {editable && <SecondaryButton title={t('proplus.place.fillHere')} onPress={fillHere} />}
      {/* 緯度・経度の手入力は任意（通常は地図の長押しか現在地）。開いた時だけ出す */}
      {editable && (
        <GhostButton
          title={showManual ? t('proplus.place.manual.hide') : t('proplus.place.manual.show')}
          tone="primary"
          onPress={() => setShowManual((v) => !v)}
        />
      )}
      {showManual && editable && (
        <View style={pp.rowButtons}>
          <FormInput label={t('proplus.place.lat.label')} value={lat} onChangeText={(v) => { setLat(v); setCoordSource('manual'); setPickedOnMap(false); }} editable={editable} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
          <FormInput label={t('proplus.place.lng.label')} value={lng} onChangeText={(v) => { setLng(v); setCoordSource('manual'); setPickedOnMap(false); }} editable={editable} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
        </View>
      )}
      {errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {editable && <PrimaryButton title={current ? t('common.save') : t('proplus.ui.add')} onPress={save} loading={saving} />}

      {current && (
        <>
          <ThemedText style={pp.h2}>{t('proplus.place.records.heading')}</ThemedText>
          <ThemedText style={pp.muted}>{t('proplus.place.records.help')}</ThemedText>
          {records.length === 0 ? (
            <ThemedText style={pp.muted}>{t('proplus.place.records.empty')}</ThemedText>
          ) : (
            <View style={pp.chips}>
              {records.slice(0, 60).map((h) => (
                <Chip
                  key={h.id}
                  label={t('proplus.place.record.label', {
                    status: h.is_purchased ? t('proplus.place.record.purchased') : t('converter.status.candidate'),
                    memo: h.memo || t('proplus.place.record.noMemo'),
                    amount: formatHomeAmount(h.jpy_amount, h.home_currency),
                  })}
                  selected={linked.has(h.id)}
                  onPress={() => editable && toggleLink(h.id)}
                />
              ))}
            </View>
          )}
          {editable && <GhostButton title={t('proplus.place.delete.button')} tone="danger" onPress={remove} />}
        </>
      )}
    </ScrollView>
    <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
