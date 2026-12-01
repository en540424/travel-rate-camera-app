/**
 * 場所の追加・編集・削除と、記録（買い物候補・購入済み）との紐付け。
 * 座標は「現在地を入れる」（端末GPS）か手入力。地図の検索結果は保存しない。
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { AccessNotice, Chip, pp } from '@/components/proplus/proplus-ui';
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
import type { CoordSource } from '@/lib/proplus/places-core';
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

function PlaceEditForm() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const access = useProPlusAccess();
  const { data, apply, blockedReason } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const current = id ? data.places.find((p) => p.id === id && p.deletedAt === null) ?? null : null;
  const editable = canEditProPlusData(access) && !blockedReason;

  const [name, setName] = useState(current?.name ?? '');
  const [memo, setMemo] = useState(current?.memo ?? '');
  const [lat, setLat] = useState(current?.lat != null ? String(current.lat) : '');
  const [lng, setLng] = useState(current?.lng != null ? String(current.lng) : '');
  const [coordSource, setCoordSource] = useState<CoordSource | null>(current?.coordSource ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // 紐付けの候補：この場所の旅行（新規なら使用中の旅行）の記録
  // 既存の場所は登録時の旅行のまま（旅行の無い場所を、編集で使用中の旅行へ付け替えない）
  const tripId = current ? current.tripId : activeTrip?.id ?? null;
  const records = useTripRecords(tripId != null ? [tripId] : []);
  const linked = new Set(data.links.filter((l) => l.placeId === current?.id).map((l) => l.historyId));

  async function fillHere() {
    const r = await getCurrentLocation();
    if (r.status === 'ok') {
      setLat(r.lat.toFixed(6));
      setLng(r.lng.toFixed(6));
      setCoordSource('device_gps');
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
      : await apply((s, c) => proPlusOps.addPlace(s, input, c));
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
    <ScrollView style={pp.screen} contentContainerStyle={pp.content} keyboardShouldPersistTaps="handled">
      <AccessNotice access={access} blocked={blockedReason} />
      <FormInput label={t('proplus.place.name.label')} value={name} onChangeText={setName} editable={editable} placeholder={t('proplus.place.name.placeholder')} maxLength={60} />
      <FormInput label={t('proplus.place.memo.label')} value={memo} onChangeText={setMemo} editable={editable} placeholder={t('proplus.place.memo.placeholder')} multiline />
      <ThemedText style={pp.h2}>{t('proplus.place.coord.heading')}</ThemedText>
      <View style={pp.rowButtons}>
        <FormInput label={t('proplus.place.lat.label')} value={lat} onChangeText={(v) => { setLat(v); setCoordSource('manual'); }} editable={editable} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} />
        <FormInput label={t('proplus.place.lng.label')} value={lng} onChangeText={(v) => { setLng(v); setCoordSource('manual'); }} editable={editable} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} />
      </View>
      {editable && <SecondaryButton title={t('proplus.place.fillHere')} onPress={fillHere} />}
      {coordSource === 'device_gps' && <ThemedText style={pp.muted}>{t('proplus.place.coordFromDevice')}</ThemedText>}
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
  );
}
