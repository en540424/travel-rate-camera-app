// iOS / Android 用: expo-sqlite の SQLiteProvider でラップ
import Constants from 'expo-constants';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import type { ReactNode } from 'react';

import { migrateDatabase } from '@/db/schema';
import { isV8Allowed } from '@/db/v8-guard-core';

// HX-1-GUARD: merge の時に外す。v8（戻せない）へ進めるのは開発専用アプリ（`extra.appVariant === 'dev-isolated'`）だけ。
// 正式の Bundle ID のアプリでは版 7 のまま（設計書 §8-3）。
const ALLOW_V8: boolean = isV8Allowed(Constants.expoConfig?.extra?.appVariant);
const onInit = (db: SQLiteDatabase) => migrateDatabase(db, { allowV8: ALLOW_V8 });

export function DbProvider({ children }: { children: ReactNode }) {
  return (
    <SQLiteProvider databaseName="travelrate.db" onInit={onInit}>
      {children}
    </SQLiteProvider>
  );
}
