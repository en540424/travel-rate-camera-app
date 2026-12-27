/**
 * リマインダーの画面の、通知の許可の案内（W-16b）。通知の部品が無い Build では何も出さない・OS の口を呼ばない。
 * OS の確認の窓は、利用者がボタンを押した時だけ出す
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { Notice } from '@/components/proplus/proplus-ui';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { useT } from '@/i18n';
import { openAppSettings } from '@/lib/open-app-settings';
import { notificationBridge } from '@/lib/proplus/notification-bridge';
import type { NotificationPermission, NotificationScheduler } from '@/lib/proplus/notification-scheduler';

/** `onPermission`：読めた許可を画面へ伝える（許可が無い間は、予約の上限の文と行の印を出さない） */
type Props = { onPermission?: (permission: NotificationPermission) => void };

export function NotificationPermissionNotice({ onPermission }: Props) {
  const bridge = notificationBridge();
  return bridge ? <Asking bridge={bridge} onPermission={onPermission} /> : null;
}

function Asking({ bridge, onPermission }: Props & { bridge: NotificationScheduler }) {
  const t = useT();
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  useEffect(() => {
    let alive = true;
    const read = () => void bridge.permission().then((p) => {
      if (alive) setPermission(p);
    });
    read();
    // 設定アプリから戻った時に読み直す
    const app = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    return () => {
      alive = false;
      app.remove();
    };
  }, [bridge]);

  useEffect(() => {
    if (permission !== null) onPermission?.(permission);
  }, [permission, onPermission]);

  if (permission === null || permission === 'granted') return null;
  const denied = permission === 'denied';
  const press = () => {
    if (denied) void openAppSettings();
    else void bridge.requestPermission().then((p) => setPermission(p));
  };
  return (
    <>
      <Notice>{t(denied ? 'proplus.notificationPermission.denied' : 'proplus.notificationPermission.ask')}</Notice>
      <PrimaryButton title={t(denied ? 'proplus.notificationPermission.openSettings' : 'proplus.notificationPermission.allow')} onPress={press} />
    </>
  );
}
