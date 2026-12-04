/**
 * 結ぶだけの hook の本文の期待値（`hook-freeze.mjs` が構文木から作り直した、トップレベルの文ごとの1行。コメント・空白・改行の違いは無視される）。
 *
 * **hook を直す時は、ここも一緒に直す**（わざと止めている：同じ名前を別に定義し直す書き換えを、文字列の照合では見つけられないため）。
 * 手順：hook を直す → `node src/lib/proplus/hook-freeze.mjs` の出力を見て、意図した変更だけであることを確かめる → この表を貼り替える。
 * 試験（`proplus-screens-static.test.mjs`）は、本文（コメント・空白を除く）がこの表と違えば落ちる。
 */
export const FROZEN_HOOK_BODIES = {
  "src/hooks/use-apply-flow.ts": [
    "import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';",
    "import { useCallback, useEffect, useRef, useState } from 'react';",
    "import { useTripReader } from '@/hooks/use-trip-reader';",
    "import { useT } from '@/i18n';",
    "import type { OpResultV2 } from '@/lib/proplus/proplus-engine-core';",
    "import type { OpContext } from '@/lib/proplus/proplus-store-core';",
    "import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';",
    "import { buildApplyFlowDeps, createBusyGate, createLeaveDeferral, resumeDeferredLeave, runApplyFlow, type ApplyFlowOptions, type FlowTools, } from '@/lib/proplus/screen-flow-core';",
    "import { useProPlusStore } from '@/stores/proplus-store';",
    "export type { ApplyFlowOptions };",
    "export type ProPlusOp = (s: ProPlusStateV2, c: OpContext) => OpResultV2<unknown>;",
    "export function useApplyFlow(args: { fallback?: Href; } = {}) { const t = useT(); const navigation = useNavigation(); const apply = useProPlusStore((s) => s.apply); const { readAllTrips } = useTripReader(); const gate = useRef(createBusyGate()); const deferral = useRef(createLeaveDeferral()); const fallback = useRef<Href>('/proplus'); useEffect(() => { fallback.current = args.fallback ?? '/proplus'; }); const [busy, setBusy] = useState(false); const [errors, setErrors] = useState<string[]>([]); const [deleting, setDeleting] = useState(false); const fallbackError = t('proplus.error.saveFailed'); const unavailableError = t('proplus.error.tripGone'); const tools = useCallback((): FlowTools<Href> => ({ gate: gate.current, deferral: deferral.current, readTrips: readAllTrips, isFocused: () => navigation.isFocused(), getStackIndex: () => navigation.getState()?.index, getFallback: () => fallback.current, back: () => router.back(), replace: (href) => router.replace(href), fallbackError, unavailableError, setBusy, setErrors, setDeleting, }), [readAllTrips, navigation, fallbackError, unavailableError]); useFocusEffect(useCallback(() => { resumeDeferredLeave(tools()); }, [tools])); const run = useCallback((op: ProPlusOp, opts: ApplyFlowOptions = {}): void => { void runApplyFlow(buildApplyFlowDeps(tools(), () => apply(op), opts)); }, [apply, tools]); const clearErrors = useCallback((): void => setErrors([]), []); return { busy, errors, deleting, run, clearErrors }; }",
    "export type ApplyFlow = ReturnType<typeof useApplyFlow>;",
  ],
  "src/hooks/use-trip-boot.ts": [
    "import { useCallback, useEffect, useState } from 'react';",
    "import { useActiveTripReader } from '@/hooks/use-active-trip-reader';",
    "import { bootActiveTrip, bootStatusOf, initialBootStatus, type TripBootStatus } from '@/lib/proplus/active-trip-boot-core';",
    "import { useSettingsStore } from '@/stores/settings-store';",
    "import { useTripStore } from '@/stores/trip-store';",
    "export function useTripBoot() { const { readActiveTrips } = useActiveTripReader(); const [status, setStatus] = useState<TripBootStatus>(() => initialBootStatus(useTripStore.getState().activeTrip)); const [attempt, setAttempt] = useState(0); useEffect(() => { let alive = true; void bootActiveTrip({ getStored: () => useTripStore.getState().activeTrip, readTrips: readActiveTrips, setStored: (trip, currency) => { useTripStore.getState().setActiveTrip(trip); useSettingsStore.getState().setSelectedCurrency(currency); }, }).then((outcome) => { if (alive) setStatus(bootStatusOf(outcome)); }); return () => { alive = false; }; }, [readActiveTrips, attempt]); const retry = useCallback((): void => { setStatus('loading'); setAttempt((n) => n + 1); }, []); return { status, retry }; }",
  ],
  "src/hooks/use-active-trip-reader.native.ts": [
    "import { useSQLiteContext } from 'expo-sqlite';",
    "import { useCallback } from 'react';",
    "import { getActiveTrips, type TripRow } from '@/db/queries/trips';",
    "export function useActiveTripReader(): { readActiveTrips: () => Promise<TripRow[]>; } { const db = useSQLiteContext(); const readActiveTrips = useCallback((): Promise<TripRow[]> => getActiveTrips(db), [db]); return { readActiveTrips }; }",
  ],
  "src/hooks/use-active-trip-reader.ts": [
    "import { useCallback } from 'react';",
    "import type { CurrencyCode } from '@/constants/currencies';",
    "import type { TripRow } from '@/db/queries/trips';",
    "import { parseWebTripRows } from '@/lib/proplus/active-trip-boot-core';",
    "const TRIPS_KEY = 'travelrate:trips';",
    "function toTripRow(t: Record<string, unknown>): TripRow { const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d); const num = (v: unknown, d: number): number => (typeof v === 'number' ? v : d); const orNull = (v: unknown): string | null => (typeof v === 'string' ? v : null); return { id: num(t.id, 0), name: str(t.name, ''), base_currency: (t.base_currency ?? t.currency ?? 'USD') as CurrencyCode, target_currency: str(t.target_currency, 'JPY'), manual_rate: num(t.manual_rate ?? t.rate, 0), budget_jpy: num(t.budget_jpy, 0), started_at: orNull(t.started_at), ended_at: orNull(t.ended_at), is_active: t.is_active === 1 ? 1 : 0, created_at: str(t.created_at, ''), updated_at: str(t.updated_at ?? t.created_at, ''), archived_at: orNull(t.archived_at), rate_mode: orNull(t.rate_mode), auto_rate: typeof t.auto_rate === 'number' ? t.auto_rate : null, auto_rate_local: orNull(t.auto_rate_local), auto_rate_home: orNull(t.auto_rate_home), auto_rate_date: orNull(t.auto_rate_date), auto_rate_provider: orNull(t.auto_rate_provider), auto_rate_fetched_at: orNull(t.auto_rate_fetched_at), }; }",
    "export function useActiveTripReader(): { readActiveTrips: () => Promise<TripRow[]>; } { const readActiveTrips = useCallback(async (): Promise<TripRow[]> => { const rows = parseWebTripRows(localStorage.getItem(TRIPS_KEY), toTripRow).filter((r) => r.archived_at === null); return rows.sort((a, b) => b.is_active - a.is_active); }, []); return { readActiveTrips }; }",
  ],
  "src/components/proplus/proplus-trip-gate.tsx": [
    "import { router } from 'expo-router';",
    "import type { ReactNode } from 'react';",
    "import { View } from 'react-native';",
    "import { SafeAreaView } from 'react-native-safe-area-context';",
    "import { Notice, pp } from '@/components/proplus/proplus-ui';",
    "import { ThemedText } from '@/components/themed-text';",
    "import { PrimaryButton } from '@/components/ui/PrimaryButton';",
    "import { SecondaryButton } from '@/components/ui/SecondaryButton';",
    "import { useTripBoot } from '@/hooks/use-trip-boot';",
    "import { useT } from '@/i18n';",
    "import { tripGateView } from '@/lib/proplus/active-trip-boot-core';",
    "export function ProPlusTripGate({ children }: { children: ReactNode; }) { const t = useT(); const { status, retry } = useTripBoot(); const view = tripGateView(status); if (view === 'content') return <>{children}</>; if (view === 'loading') { return <SafeAreaView style={pp.screen}><View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View></SafeAreaView>; } return (<SafeAreaView style={pp.screen}> <View style={pp.content}> <Notice tone=\"danger\">{t('proplus.ui.tripLoadFailed')}</Notice> <PrimaryButton title={t('proplus.ui.tripLoadRetry')} onPress={retry}/> <SecondaryButton title={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}/> </View> </SafeAreaView>); }",
  ],
  "src/hooks/use-attachment-image-add.ts": [
    "import { launchImageLibraryAsync, type ImagePickerOptions } from 'expo-image-picker';",
    "import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';",
    "import { useCallback, useEffect, useRef, useState } from 'react';",
    "import { useTripReader } from '@/hooks/use-trip-reader';",
    "import { useT } from '@/i18n';",
    "import { runImageAdd } from '@/lib/proplus/attachments-screen-core';",
    "import { buildApplyFlowDeps, createBusyGate, createLeaveDeferral, resumeDeferredLeave, runApplyFlow, type FlowTools } from '@/lib/proplus/screen-flow-core';",
    "import { useProPlusStore } from '@/stores/proplus-store';",
    "const PICKER_OPTIONS: ImagePickerOptions = { mediaTypes: ['images'], allowsMultipleSelection: false, allowsEditing: false, quality: 1 };",
    "export function useAttachmentImageAdd(args: { fallback?: Href; } = {}) { const t = useT(); const navigation = useNavigation(); const addAttachmentFile = useProPlusStore((s) => s.addAttachmentFile); const { readAllTrips } = useTripReader(); const gate = useRef(createBusyGate()); const deferral = useRef(createLeaveDeferral()); const fallback = useRef<Href>('/proplus/attachments'); useEffect(() => { fallback.current = args.fallback ?? '/proplus/attachments'; }); const [busy, setBusy] = useState(false); const [errors, setErrors] = useState<string[]>([]); const [, setDeleting] = useState(false); const fallbackError = t('proplus.error.saveFailed'); const unavailableError = t('proplus.error.tripGone'); const tools = useCallback((): FlowTools<Href> => ({ gate: gate.current, deferral: deferral.current, readTrips: readAllTrips, isFocused: () => navigation.isFocused(), getStackIndex: () => navigation.getState()?.index, getFallback: () => fallback.current, back: () => router.back(), replace: (href) => router.replace(href), fallbackError, unavailableError, setBusy, setErrors, setDeleting, }), [readAllTrips, navigation, fallbackError, unavailableError]); useFocusEffect(useCallback(() => { resumeDeferredLeave(tools()); }, [tools])); const add = useCallback((req: { tripId: number; title: string; }): void => { void runApplyFlow(buildApplyFlowDeps(tools(), () => runImageAdd({ pick: () => launchImageLibraryAsync(PICKER_OPTIONS), add: addAttachmentFile }, req, t), { leaveOnSuccess: true, requireTripId: req.tripId })); }, [addAttachmentFile, tools, t]); return { busy, errors, add }; }",
  ],
  "src/hooks/use-open-attachment-url.ts": [
    "import { useCallback, useState } from 'react';",
    "import { Linking } from 'react-native';",
    "import { useT } from '@/i18n';",
    "import { openHttpsUrl, openOutcomeMessage } from '@/lib/proplus/attachments-screen-core';",
    "export function useOpenAttachmentUrl() { const t = useT(); const [error, setError] = useState<string | null>(null); const open = useCallback((url: string): void => { void openHttpsUrl({ canOpen: (u) => Linking.canOpenURL(u), open: (u) => Linking.openURL(u) }, url).then((outcome) => { setError(openOutcomeMessage(outcome, t)); }); }, [t]); return { error, open }; }",
  ],
  "src/hooks/attachment-file-uri.ts": [
    "import { resolveAttachmentAbsPath } from '@/lib/proplus/attachment-files';",
    "import { proPlusPlatform } from '@/lib/proplus/proplus-storage';",
    "export function attachmentFileUri(relPath: string | null): string | null { return proPlusPlatform.attachmentsEnabled ? resolveAttachmentAbsPath(proPlusPlatform.layout, relPath) : null; }",
  ],
  "src/hooks/use-event-calendar.ts": [
    "import { useCallback } from 'react';",
    "import { addToDeviceCalendar, openExternalUrl } from '@/lib/proplus/device-services';",
    "import type { CalendarOutcomeStatus } from '@/lib/proplus/events-screen-core';",
    "import type { CalendarPayload } from '@/lib/proplus/trip-events-core';",
    "export function useEventCalendar() { const addToDevice = useCallback((payload: CalendarPayload, done: (status: CalendarOutcomeStatus) => void): void => { void addToDeviceCalendar(payload).then((r) => done(r.status)); }, []); const addToGoogle = useCallback((url: string, done: (opened: boolean) => void): void => { void openExternalUrl(url).then((opened) => done(opened)); }, []); return { addToDevice, addToGoogle }; }",
  ],
  "src/hooks/use-place-location.ts": [
    "import { useCallback } from 'react';",
    "import { getCurrentLocation } from '@/lib/proplus/device-services';",
    "import { locationOutcome, type LocationOutcome } from '@/lib/proplus/places-screen-core';",
    "export function usePlaceLocation() { const locate = useCallback((done: (outcome: LocationOutcome) => void): void => { void getCurrentLocation().then((r) => done(locationOutcome(r))); }, []); return { locate }; }",
  ],
};
