/**
 * 買い物マップ：保存した場所（店・地点）を地図と一覧で見る。現在地から近い順・外部地図アプリで経路案内。
 * 位置情報は「現在地」を押した時だけ求める。許可しなくても一覧・手入力・経路案内は使える。
 * 地図を長押しすると、その地点を仮のピンで示し、確かめてから場所の追加へ進む（長押しだけでは保存しない・2026-12-02）。
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { MapCanvas } from '@/components/proplus/map-canvas';
import type { MapPin } from '@/components/proplus/map-canvas.types';
import { AccessNotice, Chip, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useTripRecords } from '@/hooks/use-trip-records';
import { useT } from '@/i18n';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { getCurrentLocation, openExternalUrl } from '@/lib/proplus/device-services';
import { externalNavigationUrl, formatDistance, hasCoordinate, sortPlaces, type Place } from '@/lib/proplus/places-core';
import { coordText } from '@/lib/proplus/proplus-nav-core';
import { useTripStore } from '@/stores/trip-store';

export default function ShoppingMapScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { data, blockedReason } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [onlyThisTrip, setOnlyThisTrip] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 長押しで選んだ、まだ保存していない地点
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const editable = canEditProPlusData(access) && !blockedReason;

  const tripFilter = onlyThisTrip && activeTrip ? activeTrip.id : null;
  const places = useMemo(() => sortPlaces(data.places, here, tripFilter), [data.places, here, tripFilter]);
  // ピンの色のため、表示中の場所が属する旅行の記録を読む
  const history = useTripRecords(places.map((p) => p.tripId).filter((id): id is number => id != null));

  // ピンの色：購入済みの記録がある場所／候補だけの場所／記録の無い場所
  const pins: MapPin[] = useMemo(() => {
    const byId = new Map(history.map((h) => [h.id, h]));
    return places.filter(hasCoordinate).map((p) => {
      const recs = data.links.filter((l) => l.placeId === p.id).map((l) => byId.get(l.historyId)).filter((h) => h != null);
      const kind: MapPin['kind'] = recs.some((h) => h!.is_purchased === 1) ? 'purchased' : recs.length ? 'candidate' : 'place';
      return { id: p.id, lat: p.lat as number, lng: p.lng as number, title: p.name, subtitle: recs.length ? t('proplus.map.pin.records', { count: recs.length }) : p.memo, kind };
    });
  }, [places, data.links, history, t]);

  async function locate() {
    setLocating(true);
    const r = await getCurrentLocation();
    setLocating(false);
    if (r.status === 'ok') setHere({ lat: r.lat, lng: r.lng });
    else if (r.status === 'denied') Alert.alert(t('proplus.ui.location.denied.title'), t('proplus.map.locationDenied.body'));
    else Alert.alert(t('proplus.ui.location.failed.title'), t('proplus.map.locationFailed.body'));
  }

  function registerDraft() {
    if (!draft) return;
    const d = draft;
    setDraft(null);
    router.push({ pathname: '/proplus/place-edit', params: { lat: coordText(d.lat), lng: coordText(d.lng) } });
  }

  async function navigate(p: Place, app: 'apple' | 'google') {
    const ok = await openExternalUrl(externalNavigationUrl(p, app));
    if (!ok) Alert.alert(t('proplus.map.openFailed'));
  }

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} blocked={blockedReason} />
      <MapCanvas
        pins={pins}
        here={here}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onLongPress={editable ? setDraft : undefined}
        draftPin={draft ? { ...draft, title: t('proplus.map.draft.pin') } : null}
      />
      {draft ? (
        <SectionCard>
          <ThemedText style={pp.h2}>{t('proplus.map.draft.title')}</ThemedText>
          <ThemedText style={pp.muted}>{t('proplus.map.draft.body', { lat: coordText(draft.lat), lng: coordText(draft.lng) })}</ThemedText>
          <View style={pp.rowButtons}>
            <SecondaryButton title={t('proplus.map.draft.cancel')} onPress={() => setDraft(null)} style={{ flex: 1 }} />
            <PrimaryButton title={t('proplus.map.draft.use')} onPress={registerDraft} style={{ flex: 1 }} />
          </View>
        </SectionCard>
      ) : (
        editable && <ThemedText style={pp.muted}>{t('proplus.map.longPressHint')}</ThemedText>
      )}
      <View style={pp.rowButtons}>
        <SecondaryButton title={locating ? t('proplus.map.locating') : t('proplus.map.here')} onPress={locate} disabled={locating} style={{ flex: 1 }} />
        {editable && <PrimaryButton title={t('proplus.map.add')} onPress={() => router.push('/proplus/place-edit')} style={{ flex: 1 }} />}
      </View>
      <View style={pp.chips}>
        <Chip label={activeTrip ? t('proplus.map.filter.thisTripNamed', { name: activeTrip.name }) : t('proplus.map.filter.thisTrip')} selected={onlyThisTrip} onPress={() => setOnlyThisTrip(true)} />
        <Chip label={t('proplus.map.filter.allTrips')} selected={!onlyThisTrip} onPress={() => setOnlyThisTrip(false)} />
      </View>
      {here && <ThemedText style={pp.muted}>{t('proplus.map.sortedByDistance')}</ThemedText>}
      {places.length === 0 ? (
        <EmptyState
          title={t('proplus.map.empty.title')}
          body={t('proplus.map.empty.body')}
          primary={editable ? { title: t('proplus.map.add'), onPress: () => router.push('/proplus/place-edit') } : undefined}
        />
      ) : (
        <View>
          {places.map((p) => (
            <View key={p.id}>
              <Row
                title={p.name}
                sub={joinSubParts([p.distanceM != null ? formatDistance(p.distanceM) : null, hasCoordinate(p) ? null : t('proplus.map.noCoord'), p.memo || null], t)}
                onPress={() => router.push({ pathname: '/proplus/place-edit', params: { id: p.id } })}
              />
              <View style={pp.rowButtons}>
                <GhostButton title={t('proplus.map.navApple')} tone="primary" onPress={() => navigate(p, 'apple')} />
                <GhostButton title={t('proplus.map.navGoogle')} onPress={() => navigate(p, 'google')} />
              </View>
            </View>
          ))}
        </View>
      )}
      <Notice>{t('proplus.map.notice')}</Notice>
    </ScrollView>
  );
}
