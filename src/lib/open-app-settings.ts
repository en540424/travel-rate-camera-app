/**
 * iPhone の設定のこのアプリの画面を開く道は、ここだけ。
 * `Linking.openSettings()` は開けない時に断るので、受けて 1 回知らせる（黙らない・投げない）。
 */
import { Alert, Linking } from 'react-native';

import { getT } from '@/i18n';

export async function openAppSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    const t = getT();
    Alert.alert(t('plan.alert.openFailed.title'), undefined, [{ text: t('common.ok') }]);
  }
}
