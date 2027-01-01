/**
 * 端末の保存物の登録簿（HD-01。設計書 §2-1・§3-10）。純粋なデータ。
 * 保存物・保存先を使うファイルを足したら、ここにも足す。`storage-registry.test.mjs` がコードと比べ、違えば落ちる。
 * `Storage.clearAsync()`・`localStorage.clear()` は使わない（印と開発の設定まで消えるため）。
 *
 * 持ち主の外にキーの文字列を出さない静的な試験が在る：
 * - 現地の言語のキーは、持ち主の定数を取り込む
 * - 為替の 3 キーは、文字列でも値の import でも持てない（`fx-storage-core` を値で取り込めるのは `fx-storage` と、消す口だけの `fx-storage-erase`）。
 *   行は `fxKey`（`FX_KV_KEYS` の欄の名前。型だけを取り込む）で持ち、実際のキーは呼び手が `FxKvKeyNames` で渡す
 */
import type { FX_KV_KEYS } from '../fx/fx-storage-core';
import { LOCAL_LANGUAGE_STORAGE_KEY } from '../trip-local-language-core';
import { TRIP_REGIONS_STORAGE_KEY } from '../trip-regions-core';

type FxKeyField = keyof typeof FX_KV_KEYS;
/** 為替の kv のキーの実際の値（`FX_KV_KEYS` と同じ形） */
export type FxKvKeyNames = Readonly<Record<FxKeyField, string>>;

export type StorageStore = 'kv' | 'web' | 'db' | 'document' | 'cache' | 'os';

/**
 * 全データの削除（PX-08）で誰が消すか。
 * `gate`：起動の門（§3-7 の手順 3・5〜8）／`gate_last`：門が一番最後に（手順 10）／`px06`：PX-06 の手順（門は触れない）／`never`：消さない
 */
export type StorageDeletedBy = 'gate' | 'gate_last' | 'px06' | 'never';

export type StorageEntry = {
  store: StorageStore;
  /** kv のキー・表の名前・`documentDirectory` からの相対パス・Web のキー・そのほかの呼び名 */
  name: string;
  /** Web 版で同じ物を持つ localStorage のキー（`kv`・`document` の行で、キーの名前が違う時だけ） */
  webKeys?: readonly string[];
  deletedBy: StorageDeletedBy;
  /** 為替の kv の行だけ：`FX_KV_KEYS` の欄の名前（`name` は表示用で、実際のキーではない） */
  fxKey?: FxKeyField;
  /** 理由（英字の短い文。画面には出さない） */
  reason: string;
};

const kv = (name: string, deletedBy: StorageDeletedBy, reason: string, webKeys?: readonly string[]): StorageEntry =>
  ({ store: 'kv', name, deletedBy, reason, ...(webKeys ? { webKeys } : {}) });
const entry = (store: StorageStore, name: string, deletedBy: StorageDeletedBy, reason: string, webKeys?: readonly string[]): StorageEntry =>
  ({ store, name, deletedBy, reason, ...(webKeys ? { webKeys } : {}) });
/** 為替の 3 キー。Web も同じキーに `travelrate:` を付ける */
const fx = (fxKey: FxKeyField, reason: string): StorageEntry =>
  ({ store: 'kv', name: `FX_KV_KEYS.${fxKey}`, fxKey, deletedBy: 'gate', reason });
const web = (key: string) => [`travelrate:${key}`] as const;

export const STORAGE_REGISTRY: readonly StorageEntry[] = [
  // DB（travelrate.db）
  entry('db', 'trips', 'gate', 'main data'),
  entry('db', 'conversion_history', 'gate', 'main data'),
  entry('db', 'exchange_rates', 'gate', 'shared fallback rates'),
  entry('db', 'sqlite_sequence', 'never', 'ids must not be reused'),
  entry('db', 'travelrate.db', 'never', 'ids must not be reused'),
  entry('web', 'travelrate:trips', 'gate', 'main data on web'),
  entry('web', 'travelrate:history', 'gate', 'main data on web'),
  entry('web', 'travelrate:rates', 'gate', 'shared fallback rates on web'),

  // documentDirectory
  entry('document', 'photos/', 'gate', 'record photos and trip covers; only files no remaining record or trip uses'),
  entry('document', 'proplus/proplus-v2.json', 'px06', 'Pro+ data', web('proplus_v2')),
  entry('document', 'proplus/proplus-v2.json.tmp', 'px06', 'Pro+ previous state', web('proplus_v2.tmp')),
  entry('document', 'proplus/proplus-v2.json.bak', 'px06', 'Pro+ previous state', web('proplus_v2.bak')),
  entry('document', 'proplus/proplus-v1.json', 'px06', 'Pro+ data before migration', web('proplus_v1')),
  entry('document', 'proplus/proplus-v1.json.tmp', 'px06', 'Pro+ data before migration', web('proplus_v1.tmp')),
  entry('document', 'proplus/proplus-v1.json.bak', 'px06', 'Pro+ data before migration', web('proplus_v1.bak')),
  entry('document', 'proplus/attachments/', 'px06', 'Pro+ attachments'),
  entry('document', 'proplus/ai-consent-v1.json', 'gate', 'device consent'),
  entry('document', 'proplus/ai-itinerary-consent-v1.json', 'gate', 'device consent'),
  entry('document', 'proplus/ai-assistant-consent-v1.json', 'gate', 'device consent'),

  // Caches
  entry('cache', '*.csv', 'gate', 'exported CSV copies directly under the cache directory'),
  entry('cache', 'expo-image', 'gate', 'image display cache holds photo copies'),
  entry('cache', 'Camera', 'gate', 'captured photo copies'),
  entry('cache', 'ImagePicker', 'gate', 'picked photo copies'),
  entry('cache', 'DocumentPicker', 'gate', 'picked file copies'),
  entry('cache', 'AttachmentShare', 'gate', 'attachment copies handed to the share sheet'),
  entry('cache', 'ImageManipulator', 'gate', 'shrunken attachment photo copies'),

  // OS
  entry('os', 'scheduled notifications', 'px06', 'reminders'),
  entry('os', 'app group and watch copies', 'px06', 'widget and watch data'),
  entry('os', 'widget-snapshot-v1.json', 'px06', 'widget copy in the app group'),
  entry('os', 'share-inbox', 'px06', 'shared map links waiting in the app group'),

  // kv（expo-sqlite/kv-store）
  fx('snapshot', 'shared rates'),
  fx('state', 'rate fetch state'),
  fx('settings', 'consent and periodic update'),
  kv('currency_recent_v1', 'gate', 'device setting'),
  kv('home_currency_v1', 'gate', 'device setting', web('home_currency_v1')),
  kv('csv_format_v1', 'gate', 'device setting'),
  kv('smart_camera_enabled_v1', 'gate', 'device setting'),
  kv('tts_voice_preferences_v1', 'gate', 'device setting'),
  kv('ask_route_counts_v1', 'gate', 'on-device usage counts, no trip data'),
  kv('proplus_intro_closed_v1', 'gate', 'trip ids whose Pro+ intro was closed'),
  kv('proplus_welcome_seen_v1', 'gate', 'Pro+ welcome screen was shown'),
  kv(LOCAL_LANGUAGE_STORAGE_KEY, 'gate', 'trip id to language'),
  kv(TRIP_REGIONS_STORAGE_KEY, 'gate', 'trip id to country codes', web(TRIP_REGIONS_STORAGE_KEY)),
  kv('trip_delete_pending_v1', 'gate', 'PX-07 marker', web('trip_delete_pending_v1')),
  kv('all_data_delete_pending_v1', 'gate_last', 'PX-08 marker'),
  // 通知の対応表を門が先に消すと、取り消す通知の番号が分からなくなる
  kv('proplus_delete_pending_v1', 'px06', 'PX-06 marker', web('proplus_delete_pending_v1')),
  kv('proplus_notifications_v1', 'px06', 'notification ids needed to cancel', web('proplus_notifications_v1')),
  kv('proplus_watch_ops_v1', 'px06', 'watch operation ids', web('proplus_watch_ops_v1')),
  kv('dev_plan_override_v1', 'never', 'development builds only, not user data'),
];

/** 行の実際の kv のキー */
export function kvKeyOf(e: StorageEntry, fxKeys: FxKvKeyNames): string {
  return e.fxKey ? fxKeys[e.fxKey] : e.name;
}

/** 門が手順 8 で消す kv のキー（PX-08 の印は入らない） */
export function gateKvKeys(fxKeys: FxKvKeyNames): string[] {
  return STORAGE_REGISTRY.filter((e) => e.store === 'kv' && e.deletedBy === 'gate').map((e) => kvKeyOf(e, fxKeys));
}

/** 門が Web 版で消す localStorage のキー（`travelrate:` の物。PX-06 が消す物は入らない） */
export function gateWebKeys(fxKeys: FxKvKeyNames): string[] {
  return STORAGE_REGISTRY.filter((e) => e.deletedBy === 'gate').flatMap((e) => {
    if (e.fxKey) return [`travelrate:${fxKeys[e.fxKey]}`];
    return e.store === 'web' ? [e.name] : (e.webKeys ?? []);
  });
}

/** 保存先に触れるファイルの一覧（`src/`・`modules/` からの相対パス） */
export const STORAGE_CODE_FILES = {
  /** `expo-sqlite/kv-store` を import する */
  kvStore: [
    'src/lib/csv-format-preference.ts',
    'src/lib/currency-recent.ts',
    'src/lib/dev-plan-override.ts',
    'src/lib/fx/fx-storage-erase.ts',
    'src/lib/fx/fx-storage.ts',
    'src/lib/hard-delete/all-delete.native.ts',
    'src/lib/hard-delete/all-delete.ts',
    'src/lib/hard-delete/trip-delete.native.ts',
    'src/lib/home-currency-default.ts',
    'src/lib/proplus/ask-count-storage.ts',
    'src/lib/proplus/plus-welcome.ts',
    'src/lib/proplus/proplus-storage.ts',
    'src/lib/proplus/trip-intro-closed.ts',
    'src/lib/smart-camera-preferences.ts',
    'src/lib/trip-local-language-preferences.ts',
    'src/lib/trip-regions-preferences.ts',
    'src/lib/tts-voice-preferences.ts',
  ],
  /** `expo-file-system`（`documentDirectory`・キャッシュ）を読み込む */
  fileSystem: [
    'src/app/(tabs)/converter.tsx',
    'src/app/(tabs)/(records)/history/item-edit.tsx',
    'src/app/(tabs)/index.tsx',
    'src/app/trip-record-add.tsx',
    'src/hooks/use-discard-unsaved-photo.ts',
    'src/hooks/use-photo-translation.ts',
    'src/lib/ai/ai-assistant-consent.ts',
    'src/lib/ai/ai-consent.ts',
    'src/lib/ai/ai-consents.ts',
    'src/lib/ai/ai-itinerary-consent.ts',
    'src/lib/csv-export-service.ts',
    'src/lib/hard-delete/all-delete.native.ts',
    'src/lib/hard-delete/temp-files.native.ts',
    'src/lib/hard-delete/trip-delete.native.ts',
    'src/lib/proplus/attachment-share.ts',
    'src/lib/proplus/document-picker-bridge.ts',
    'src/lib/proplus/image-shrink-bridge.ts',
    'src/lib/proplus/proplus-storage.ts',
    'src/lib/proplus/share-inbox.ts',
    'src/lib/proplus/widget-bridge-runtime.ts',
    'src/lib/trip-cover-files.native.ts',
    'src/utils/resolve-image-uri.ts',
  ],
  /** `expo-sqlite` で DB を開く（新しい DB ファイルは `db` の行も足す） */
  sqliteOpen: ['src/components/db-provider.native.tsx'],
  /** `localStorage` に触れる（Web） */
  localStorage: [
    'src/hooks/use-active-trip-reader.ts',
    'src/hooks/use-all-history.web.ts',
    'src/hooks/use-assist-records.web.ts',
    'src/hooks/use-fx-deps.ts',
    'src/hooks/use-hard-delete-db.ts',
    'src/hooks/use-history-memo-search.web.ts',
    'src/hooks/use-history.web.ts',
    'src/hooks/use-opened-trip.ts',
    'src/hooks/use-rates.web.ts',
    'src/hooks/use-trip-reader.ts',
    'src/hooks/use-trip-hub.ts',
    'src/hooks/use-trip-records.web.ts',
    'src/hooks/use-trips.ts',
    'src/lib/fx/fx-storage-erase.web.ts',
    'src/lib/fx/fx-storage.web.ts',
    'src/lib/hard-delete/all-delete.ts',
    'src/lib/hard-delete/trip-delete.ts',
    'src/lib/home-currency-default.web.ts',
    'src/lib/trip-regions-preferences.web.ts',
    'src/lib/proplus/proplus-storage.web.ts',
    'src/utils/trip-stats.ts',
  ],
  /** kv・DB・localStorage を import の時に読む（門より前に古い値を持つ）。開発の Build だけの物に限る */
  importTimeReaders: ['src/lib/dev-plan-override.ts'],
} as const;
