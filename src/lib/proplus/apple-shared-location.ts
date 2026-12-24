/**
 * App Group（アプリとネイティブの部品の共有の場所）を使える条件（AW-04・PP-09-C で同じ判定を使う）：iOS・native の module・共有の場所。
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { APPLE_COMPANION_NATIVE } from '@/config/apple-companion';

/** iOS で native の module が在る時だけ返す。iOS 以外では探さない。探すのに失敗したら投げる */
export function appleSharedNative<T>(): T | null {
  if (Platform.OS !== 'ios') return null;
  return requireOptionalNativeModule<T>(APPLE_COMPANION_NATIVE.moduleName) ?? null;
}

/** 共有の場所の一覧から、このアプリの App Group を選ぶ（公開版が先） */
export function findAppGroup<T>(containers: Record<string, T>): { root: T; variant: 'prod' | 'dev-isolated' } | null {
  for (const variant of ['prod', 'dev-isolated'] as const) {
    const root = containers[APPLE_COMPANION_NATIVE.appGroups[variant]];
    if (root) return { root, variant };
  }
  return null;
}
