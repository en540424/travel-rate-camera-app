/**
 * 商品の写真を撮る時に、カメラが許可されていない場合の案内（ホーム・記録の編集・記録の追加が同じ物を通る）。
 * 権限を求める呼び出しは各画面に残す（権限の用途の表の走査がファイル単位のため）。
 */
import { Alert } from 'react-native';

import type { TypedTranslator } from '@/i18n';
import { openAppSettings } from '@/lib/open-app-settings';

/** もう一度聞けない時（`canAskAgain` が偽）は、設定アプリへの道を出す */
export function showCameraDeniedAlert(t: TypedTranslator, canAskAgain: boolean): void {
  Alert.alert(
    t('home.alert.cameraDenied.title'),
    t('home.alert.cameraDenied.body'),
    canAskAgain
      ? [{ text: t('common.ok') }]
      : [{ text: t('home.alert.cameraDenied.later'), style: 'cancel' }, { text: t('home.alert.cameraDenied.openSettings'), onPress: () => { void openAppSettings(); } }],
  );
}
